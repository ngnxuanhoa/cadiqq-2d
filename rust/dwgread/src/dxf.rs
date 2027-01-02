//! Bộ đọc DXF (ASCII) — làm đúng như `parse` trong js/dxf.js:
//! tách dòng, ghép cặp (mã, giá trị), gom bản ghi theo từng phần (HEADER, TABLES, BLOCKS, ENTITIES, OBJECTS).
//!
//! Khác bản JS ở một điểm: giá trị của mã số (toạ độ, góc, cờ, màu…) được trả về dạng số, đọc theo đúng luật
//! `parseFloat` của JS. Bộ đọc DWG cũng trả số, và phần chuyển bản ghi → đối tượng (`convert`) xử lý được cả hai.
//! Giá trị mã chữ giữ nguyên, kể cả khoảng trắng, như JS.
//!
//! Kết quả ghi ra cùng dạng "băng" với bộ đọc DWG (xem `Out` trong lib.rs); `js/dwgrs.js` dựng lại.

use crate::dimg::Src;
use crate::ent::{Builder, Cell, Sink};
use crate::keys::K;
use crate::Out;
use std::collections::HashMap;

type Pair<'a> = (i32, &'a str);

/// Bản ghi: mã nhóm là đoạn [s, e) của mảng cặp chung (không chép), cộng phần thêm (kiểu MLINE)
#[derive(Clone)]
struct Rec<'a> {
    ty: &'a str,
    s: usize,
    e: usize,
    extra: Vec<Pair<'a>>,
    vertices: Option<Vec<Rec<'a>>>,
    attribs: Option<Vec<Rec<'a>>>,
}

/// String.prototype.trim của JS (khoảng trắng Unicode và BOM)
#[inline]
pub fn tr(s: &str) -> &str {
    // đường nhanh: chữ ASCII (gần như mọi dòng DXF)
    let b = s.as_bytes(); let (mut a, mut e) = (0, b.len());
    while a < e && matches!(b[a], b' ' | b'\t' | 0x0b | 0x0c) { a += 1; }
    while e > a && matches!(b[e - 1], b' ' | b'\t' | 0x0b | 0x0c) { e -= 1; }
    if (a < e && (b[a] >= 0x80 || b[e - 1] >= 0x80)) || (a == e && !b.is_empty() && b.iter().any(|&c| c >= 0x80)) { return s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}'); }
    &s[a..e]
}
/// Vị trí byte \n hoặc \r đầu tiên từ k (dò 8 byte một lần)
#[inline]
fn eol(b: &[u8], mut k: usize) -> usize {
    const LO: u64 = 0x0101_0101_0101_0101; const HI: u64 = 0x8080_8080_8080_8080;
    while k + 8 <= b.len() {
        let x = u64::from_le_bytes(b[k..k + 8].try_into().unwrap());
        let a = x ^ (LO * b'\n' as u64); let c = x ^ (LO * b'\r' as u64);
        if ((a.wrapping_sub(LO) & !a) | (c.wrapping_sub(LO) & !c)) & HI != 0 { break; }
        k += 8;
    }
    while k < b.len() && b[k] != b'\n' && b[k] != b'\r' { k += 1; }
    k
}
#[inline]
fn tr_start(s: &str) -> &str { s.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}') }

/// parseInt(s, 10) của JS; None = NaN
fn parse_int(s: &str) -> Option<i64> {
    let s = tr_start(s).as_bytes();
    let mut k = 0; let mut neg = false;
    if k < s.len() && (s[k] == b'+' || s[k] == b'-') { neg = s[k] == b'-'; k += 1; }
    let st = k; let mut v: i64 = 0;
    while k < s.len() && s[k].is_ascii_digit() { v = v.saturating_mul(10).saturating_add((s[k] - b'0') as i64); k += 1; }
    if k == st { None } else { Some(if neg { -v } else { v }) }
}

/// parseFloat của JS: tiền tố dài nhất có dạng số thập phân (hoặc Infinity); không có → NaN
pub fn parse_float(s: &str) -> f64 {
    let t = tr_start(s); let b = t.as_bytes();
    let mut k = 0;
    if k < b.len() && (b[k] == b'+' || b[k] == b'-') { k += 1; }
    if t[k..].starts_with("Infinity") { return if b.first() == Some(&b'-') { f64::NEG_INFINITY } else { f64::INFINITY }; }
    let d0 = k; while k < b.len() && b[k].is_ascii_digit() { k += 1; }
    let mut nd = k - d0;
    if k < b.len() && b[k] == b'.' { let f0 = k + 1; let mut q = f0; while q < b.len() && b[q].is_ascii_digit() { q += 1; } nd += q - f0; if nd > 0 { k = q; } }
    if nd == 0 { return f64::NAN; }
    if k < b.len() && (b[k] == b'e' || b[k] == b'E') {
        let mut q = k + 1; if q < b.len() && (b[q] == b'+' || b[q] == b'-') { q += 1; }
        let e0 = q; while q < b.len() && b[q].is_ascii_digit() { q += 1; }
        if q > e0 { k = q; }
    }
    t[..k].parse::<f64>().unwrap_or(f64::NAN)
}

/// Number(s) (toán tử + một ngôi) của JS, đủ cho số thập phân: rỗng → 0; sai dạng → NaN
fn js_number(s: &str) -> f64 {
    let t = tr(s); if t.is_empty() { return 0.0; }
    match t { "Infinity" | "+Infinity" => return f64::INFINITY, "-Infinity" => return f64::NEG_INFINITY, _ => {} }
    if t.bytes().all(|c| c.is_ascii_digit() || matches!(c, b'.' | b'e' | b'E' | b'+' | b'-')) { t.parse::<f64>().unwrap_or(f64::NAN) } else { f64::NAN }
}

/// Mã nhóm có giá trị là số (theo tài liệu DXF): số thực, số nguyên, cờ, màu
#[inline]
pub fn numeric(c: i32) -> bool {
    matches!(c, 10..=99 | 110..=179 | 210..=239 | 270..=299 | 370..=389 | 400..=409 | 420..=429 | 440..=469 | 1010..=1071)
}
/// Mã chữ lặp lại nhiều (tên layer, kiểu, lớp con): ghi một lần, sau đó ghi số thứ tự
#[inline]
fn interned(c: i32) -> bool { matches!(c, 2 | 6 | 7 | 8 | 100 | 102 | 1001) }


struct P<'a> { pairs: Vec<Pair<'a>>, i: usize }
impl<'a> P<'a> {
    #[inline] fn g(&self, r: &Rec<'a>) -> &[Pair<'a>] { &self.pairs[r.s..r.e] }
    #[inline] fn more(&self) -> bool { self.i < self.pairs.len() }
    #[inline] fn peek0(&self) -> bool { self.pairs[self.i].0 == 0 }
    fn record(&mut self) -> Rec<'a> {
        let head = self.pairs[self.i]; self.i += 1;
        let s = self.i; while self.i < self.pairs.len() && self.pairs[self.i].0 != 0 { self.i += 1; }
        Rec { ty: tr(head.1), s, e: self.i, extra: Vec::new(), vertices: None, attribs: None }
    }
}
fn gv<'a>(g: &[Pair<'a>], c: i32) -> Option<&'a str> { g.iter().find(|x| x.0 == c).map(|x| x.1) }

/// XDATA của phần mềm khác trên một bản ghi
fn xd_of<'a>(pairs: &[Pair<'a>], r: &Rec<'a>, l: &mut Vec<Rec<'a>>) {
    let g = &pairs[r.s..r.e]; let Some(i) = g.iter().position(|q| q.0 == 1001) else { return }; if matches!(r.ty, "VERTEX" | "ATTRIB" | "SEQEND") { return; }
    let Some(h) = gv(&g[..i], 5) else { return }; let (mut x, mut on) = (vec![(5, h)], false);
    for &(c, v) in &g[i..] { if c == 1001 { on = crate::mat::foreign(v); } if on && c >= 1000 { x.push((c, v)); } }
    if x.len() > 1 { l.push(Rec { ty: "XD", s: 0, e: 0, extra: x, vertices: None, attribs: None }); }
}

/// DXF trước 2007 của AutoCAD cắt cụt cờ ghi đè của ô (mã 177, trước mã 178): cờ ẩn, hiện cạnh lệch với cờ nét đậm thì AutoCAD không mở được bản DWG ghi lại. Dựng lại theo cờ nét đậm như trong DWG và theo mã 285…289 có mặt.
fn edge_bits(q: &mut [(i32, crate::dwgw::V)]) {
    use crate::dwgw::V; for i in 0..q.len().saturating_sub(1) { if !matches!(q[i].0, 91 | 177) || q[i + 1].0 != 178 { continue; } let V::N(f) = q[i].1 else { continue }; let f = f as i64; if f & 0x3fc00 == 0 { continue; }
        let mut g = (f & 0x43fff) | (f & 0x3c00) << 4; for x in &q[i + 2..] { if matches!(x.0, 171 | 92 | 301) { break; } if let Some(k) = [289, 285, 286, 288].iter().position(|&c| c == x.0) { g |= 0x4000 << k; } } q[i].1 = V::N(g as f64); }
}
/// Trường tự động, bảng → JSON (xem tbc.rs)
#[allow(clippy::too_many_arguments, clippy::type_complexity)]
fn table_json(pairs: &[Pair], tabs: &[(String, usize, usize)], obs: &[Rec], dic: &[Rec], blocks: &[(String, String, f64, f64, Vec<Rec>)], ents: &[Rec], tbl: &[Rec], lt_h: &HashMap<String, String>, brs: &[(String, String)], old: bool) -> String {
    use crate::{dwgw::V, tbc::{Ob, Tb, P}}; let hx = |s: &str| u64::from_str_radix(tr(s), 16).unwrap_or(0);
    let cv = |g: &[Pair]| -> P { g.iter().map(|&(c, v)| (c, if numeric(c) { V::N(parse_float(v)) } else { V::S(v.to_string()) })).collect() };
    let head = |g: &[Pair]| { let (mut h, mut o, mut sk) = (0, 0, false); for &(c, v) in g { if c == 102 { sk = tr(v).starts_with('{'); } else if sk { continue; } else if c == 5 && h == 0 { h = hx(v); } else if c == 330 { o = hx(v); break; } else if c == 100 { break; } } (h, o) };
    let (mut out, mut need, mut seen) = (Vec::new(), Vec::new(), std::collections::HashSet::new());
    for r in obs { let g = &pairs[r.s..r.e]; let (h, o) = head(g); need.push(o); let a = g.iter().position(|x| x.0 == 100).unwrap_or(0); let x = g.iter().position(|x| x.0 == 1001).unwrap_or(g.len()).max(a); let q = cv(&g[a..x]); let q = if r.ty == "TABLESTYLE" { q } else { match crate::tbl::norm(r.ty, &q) { Some(q) => q, None => continue } };
        out.push(Ob { ty: r.ty.into(), h, owner: o, g: q, names: vec![], xd: cv(&g[x..]) }); }
    let dh: HashMap<u64, (u64, &Rec)> = dic.iter().map(|r| { let (h, o) = head(&pairs[r.s..r.e]); (h, (o, r)) }).collect();
    for _ in 0..3 { for h in std::mem::take(&mut need) { if let Some((o, r)) = dh.get(&h) { if !seen.insert(h) { continue; } need.push(*o); let mut names = Vec::new(); let mut n = None; if r.ty == "DICTIONARY" { for &(c, v) in &pairs[r.s..r.e] { if c == 3 { n = Some(v); } else if c == 350 || c == 360 { if let Some(n) = n.take() { names.push((n.to_string(), hx(v))); } } } } out.push(Ob { ty: r.ty.into(), h, owner: *o, g: vec![], names, xd: vec![] }); } } }
    let all = || blocks.iter().flat_map(|b| b.4.iter()).chain(ents.iter()); let mut at: HashMap<(char, u64), String> = HashMap::new();
    for r in all() { if r.ty == "ATTDEF" { let g = &pairs[r.s..r.e]; if let (Some(h), Some(t)) = (gv(g, 5), gv(g, 2)) { at.insert(('a', hx(h)), tr(t).to_string()); } }
        for a in r.attribs.iter().flatten() { let g = &pairs[a.s..a.e]; if let (Some(h), Some(t), Some(i)) = (gv(g, 5), gv(g, 2), gv(&pairs[r.s..r.e], 5)) { at.insert(('i', hx(h)), format!("{:X}/{}", hx(i), tr(t))); } } }
    let sh: HashMap<u64, &str> = tbl.iter().filter(|r| r.ty == "STYLE").filter_map(|r| { let g = &pairs[r.s..r.e]; Some((hx(gv(g, 5)?), tr(gv(g, 2)?))) }).collect(); let lh: HashMap<u64, &String> = lt_h.iter().map(|(h, n)| (hx(h), n)).collect(); let tn: HashMap<&String, &String> = blocks.iter().map(|b| (&b.0, &b.1)).collect(); let bh: HashMap<u64, &String> = brs.iter().map(|(h, n)| (hx(h), *tn.get(n).unwrap_or(&n))).collect();
    let sym = |k: char, h: u64| -> Option<String> { match k { 's' => sh.get(&h).map(|s| s.to_string()), 'l' => lh.get(&h).map(|s| s.to_string()), 'b' => bh.get(&h).map(|s| s.to_string()), _ => at.get(&(k, h)).cloned() } };
    let t = tabs.iter().map(|(h, s, e)| { let g = &pairs[*s..*e]; let x = g.iter().position(|x| x.0 == 1001).unwrap_or(g.len()); Tb { h: hx(h), g: { let mut q = cv(&g[..x]); if old { edge_bits(&mut q); } q }, new: false } }).collect(); crate::tbc::finish(out, t, &sym)
}

/// Từ điển, XRECORD của phần mềm khác → JSON (xem xrk.rs)
fn xrec_json(pairs: &[Pair], dic: &[Rec], root: u64, ents: &[Rec], blocks: &[(String, String, f64, f64, Vec<Rec>)], brs: &[(String, String)], layers: &[u64]) -> String {
    use crate::{dwgw::V, xrk::{is_h, json, mine, Node}}; let hx = |s: &str| u64::from_str_radix(tr(s), 16).unwrap_or(0);
    let head = |g: &[Pair]| { let (mut h, mut o, mut sk) = (0, 0, false); for &(c, v) in g { if c == 102 { sk = tr(v).starts_with('{'); } else if sk { continue; } else if c == 5 && h == 0 { h = hx(v); } else if c == 330 { o = hx(v); break; } else if c == 100 { break; } } (h, o) };
    let mut ix: HashMap<u64, (u64, &Rec)> = HashMap::new(); let mut cand = Vec::new();
    for r in dic { let g = &pairs[r.s..r.e]; let (h, o) = head(g); ix.insert(h, (o, r)); if h != root && r.ty == "DICTIONARY" && g.iter().any(|x| x.0 == 3 && mine(x.1)) { cand.push((o, h)); } }
    let mut own: Vec<(u64, u64)> = Vec::new();
    if !cand.is_empty() {
        let want: std::collections::HashSet<u64> = cand.iter().map(|x| x.0).collect(); let mut ok: std::collections::HashSet<u64> = layers.iter().copied().chain(brs.iter().map(|b| hx(&b.0))).collect();
        for r in blocks.iter().flat_map(|b| b.4.iter()).chain(ents.iter()) { if let Some(h) = gv(&pairs[r.s..r.e], 5) { let h = hx(h); if want.contains(&h) { ok.insert(h); } } }
        own = cand.into_iter().filter(|x| ok.contains(&x.0)).collect();
    }
    let node = |h: u64| -> Option<Node> {
        let &(owner, r) = ix.get(&h)?; let g = &pairs[r.s..r.e]; let a = g.iter().position(|x| x.0 == 100).map_or(g.len(), |i| i + 1); let g = &g[a..]; let g = &g[..g.iter().position(|x| x.0 == 1001).unwrap_or(g.len())];
        if r.ty == "DICTIONARY" {
            let mut items = Vec::new(); let (mut n, mut hard) = (None, false);
            for &(c, v) in g { match c { 3 => n = Some(v), 350 | 360 => if let Some(n) = n.take() { items.push((n.to_string(), hx(v))); if c == 360 { hard = true; } }, 280 => if tr(v) == "1" { hard = true; }, _ => {} } }
            return Some(Node::Dict { owner, hard, items });
        }
        let (clone, g) = match g.first() { Some(x) if x.0 == 280 => (parse_int(tr(x.1)).unwrap_or(1) as i32, &g[1..]), _ => (1, g) };
        Some(Node::Rec { owner, clone, g: g.iter().map(|&(c, v)| (c, if is_h(c) { V::S(format!("{:X}", hx(v))) } else if (160..170).contains(&c) { V::S(tr(v).to_string()) } else if numeric(c) { V::N(parse_float(v)) } else { V::S(v.to_string()) })).collect() })
    };
    json(&own, root, &node)
}

/// Đối tượng LAYOUT (như readObjects của JS)
struct Lo { name: String, tab: f64, w: f64, h: f64, rot: f64, br: String, ps: [f64; 23], ctb: String, ss: [String; 4], ns: [f64; 8] }
struct Layer { name: String, color: Result<f64, String>, lt: String, lw: f64, on: bool, frozen: bool, locked: bool, plot: bool, h: Option<String>, xd: Option<String>, tr: Option<f64>, ps: Option<String>, mat: Option<String> }
struct Vis { name: String, all: Vec<String>, states: Vec<(String, Vec<String>)> }

const PS_IX: [(i32, usize); 22] = [(40, 1), (41, 2), (42, 3), (43, 4), (46, 5), (47, 6), (72, 7), (74, 8), (48, 9), (49, 10), (140, 11), (141, 12), (142, 13), (143, 14), (10, 15), (20, 16), (11, 17), (21, 18), (14, 19), (24, 20), (15, 21), (25, 22)];

fn before07(t: &str) -> bool { t.find("$ACADVER").and_then(|i| t[i..].find("AC1").and_then(|j| t.get(i + j + 2..i + j + 6))).and_then(|v| v.parse::<u32>().ok()).map_or(true, |v| v < 1021) }
/// DXF trước 2007 ghi ký tự ngoài bảng mã thành \U+XXXX ở mọi chữ, cả tên layer, khối: đổi về ký tự thật trước khi tách mã.
/// Giữ nguyên ký tự điều khiển, ASCII (đổi thì hỏng dòng), nửa cặp UTF-16 lẻ và chỗ có dấu \ đứng trước.
fn unescape(t: &str) -> std::borrow::Cow<'_, str> {
    let old = before07(t);
    if !old || !t.contains("\\U+") { return t.into(); }
    let hex = |i: usize| t.get(i..i + 7).filter(|q| q.starts_with("\\U+") && q[3..].bytes().all(|c| c.is_ascii_hexdigit())).and_then(|q| u16::from_str_radix(&q[3..], 16).ok());
    let mut o = String::with_capacity(t.len()); let mut a = 0;
    for (i, _) in t.match_indices("\\U+") {
        if i < a || (i > 0 && t.as_bytes()[i - 1] == b'\\') { continue; }
        let Some(u) = hex(i) else { continue }; if u < 0xa0 { continue; }
        let (c, n) = match char::from_u32(u as u32) { Some(c) => (c, 7), None => match hex(i + 7).map(|w| char::decode_utf16([u, w]).next()) { Some(Some(Ok(c))) => (c, 14), _ => continue } };
        o.push_str(&t[a..i]); o.push(c); a = i + n;
    }
    o.push_str(&t[a..]); o.into()
}

/// Đọc văn bản DXF (UTF-8) → băng kết quả như `CAD.DXF.parse`; conv: dựng luôn đối tượng vẽ (ent.rs)
pub fn parse_text(text: &str, conv: bool) -> Vec<u8> {
    let text = unescape(text); let text: &str = &text;
    // ^I, ^J, ^M (ký tự điều khiển), "^ " (dấu ^): đổi riêng từng dòng có chúng, giữ chỗ theo vị trí đầu dòng
    let mut ctl: HashMap<usize, String> = HashMap::new();
    for (i, _) in text.match_indices('^') {
        if !matches!(text.as_bytes().get(i + 1), Some(b'I' | b'J' | b'M' | b' ')) { continue; }
        let st = text[..i].rfind(['\r', '\n']).map_or(0, |k| k + 1); if ctl.contains_key(&st) { continue; }
        let l = &text[st..text[i..].find(['\r', '\n']).map_or(text.len(), |k| i + k)]; let mut o = String::with_capacity(l.len()); let mut it = l.chars().peekable();
        while let Some(c) = it.next() { let r = if c == '^' { match it.peek() { Some('I') => Some('\t'), Some('J') => Some('\n'), Some('M') => Some('\r'), Some(' ') => Some('^'), _ => None } } else { None }; if let Some(r) = r { it.next(); o.push(r); } else { o.push(c); } }
        ctl.insert(st, o);
    }
    // tách dòng như text.split(/\r\n|\r|\n/)
    let t0 = crate::prof::start();
    let b = text.as_bytes();
    // dòng kế tiếp (sau dấu xuống dòng cuối vẫn còn một dòng, có thể rỗng — như split của JS)
    let mut pos = 0usize; let mut done = false;
    let mut line = || -> Option<&str> {
        if done { return None; }
        let st = pos; let k = eol(b, pos);
        let v = match if ctl.is_empty() { None } else { ctl.get(&st) } { Some(s) => s.as_str(), None => &text[st..k] };
        if k >= b.len() { done = true; pos = k; return Some(v); }
        pos = if b[k] == b'\r' && k + 1 < b.len() && b[k + 1] == b'\n' { k + 2 } else { k + 1 };
        Some(v)
    };
    let mut pairs: Vec<Pair> = Vec::with_capacity(b.len() / 20 + 16);
    let mut cur = line();
    while let Some(cl) = cur {
        let nx = line(); let Some(v) = nx else { break };
        match parse_int(tr(cl)) {
            Some(c) => { pairs.push((c.clamp(i32::MIN as i64, i32::MAX as i64) as i32, v)); cur = line(); }
            None => { cur = Some(v); } // dòng mã hỏng: bỏ một dòng
        }
    }

    let t0 = crate::prof::mark(4, t0);
    let mut p = P { pairs, i: 0 };
    let mut header: Vec<(&str, Vec<Pair>)> = Vec::new();
    let mut layers: Vec<Layer> = Vec::new();
    let mut ltypes: Vec<(String, Vec<f64>)> = Vec::new();
    let mut styles: Vec<(String, Vec<f64>)> = Vec::new(); // kiểu chữ: [hệ số rộng, cao cố định, góc nghiêng (rad)]
    let mut block_records: Vec<(String, String)> = Vec::new(); let mut true_names: Vec<(String, String)> = Vec::new(); let mut xrefs: Vec<(String, String)> = Vec::new(); let mut bunits: Vec<(String, String)> = Vec::new();
    let mut block_reps: Vec<(String, String)> = Vec::new();
    let mut blocks: Vec<(String, String, f64, f64, Vec<Rec>)> = Vec::new(); // khoá, tên, gốc x, y, đối tượng
    let mut entities: Vec<Rec> = Vec::new();
    let mut layouts: Vec<Lo> = Vec::new();
    let mut vis: Vec<Vis> = Vec::new();
    let mut ml_styles: HashMap<String, Vec<Pair>> = HashMap::new();
    let mut ps_names: Vec<(String, String)> = Vec::new(); let mut wipe: Option<String> = None; let mut var_h: Vec<(&'static str, String)> = Vec::new(); let mut dvars: Vec<(String, &str)> = Vec::new();
    let mut lt_h: HashMap<String, String> = HashMap::new(); // handle kiểu đường → tên
    let mut dicts: HashMap<String, Vec<(String, String)>> = HashMap::new(); // từ điển (chỉ của layer có ghi đè theo khung nhìn cần)
    let mut xrecs: HashMap<String, Vec<(i32, String)>> = HashMap::new();
    // khối động AutoCAD: đồ thị đánh giá, tham số / hành động, từ điển và XRECORD giá trị theo tham chiếu (đưa nguyên cho JS ánh xạ)
    let mut dyn_recs: Vec<Rec> = Vec::new(); let mut has_graph = false;
    let mut mvs: Vec<Rec> = Vec::new(); let mut inf = Vec::new(); // vật liệu, kiểu hiển thị; thuộc tính tệp đời 2000
    let mut tbl_recs: Vec<Rec> = Vec::new(); let mut grp_dicts: Vec<Rec> = Vec::new(); let mut grp_h: std::collections::HashSet<String> = std::collections::HashSet::new(); // STYLE, DIMSTYLE, GROUP + từ điển nhóm

    let mut tabs: Vec<(String, usize, usize)> = Vec::new(); let mut tobs: Vec<Rec> = Vec::new(); let mut tdic: Vec<Rec> = Vec::new(); let mut root_d = 0u64; // bảng trên bản vẽ; trường, kiểu bảng, nội dung bảng; từ điển, XRECORD có thể dẫn tới chúng
    fn read_entities<'a>(p: &mut P<'a>, end: &str, tabs: &mut Vec<(String, usize, usize)>) -> Vec<Rec<'a>> {
        let mut list = Vec::new();
        while p.more() {
            if !p.peek0() { p.i += 1; continue; }
            let mut r = p.record();
            if r.ty == "ACAD_TABLE" { if let Some(k) = p.g(&r).iter().position(|x| x.0 == 100 && tr(x.1) == "AcDbTable") { tabs.push((gv(p.g(&r), 5).unwrap_or("0").to_string(), r.s + k + 1, r.e)); r.ty = "INSERT"; r.e = r.s + k; } } // bảng: vẽ như khối, phần bảng giữ riêng
            if r.ty == end || r.ty == "ENDSEC" { return list; }
            if r.ty == "POLYLINE" {
                let mut vs = Vec::new();
                while p.more() { let v = p.record(); if v.ty == "VERTEX" { vs.push(v); } else { break; } }
                r.vertices = Some(vs);
            } else if r.ty == "INSERT" && parse_int(gv(p.g(&r), 66).unwrap_or("0")) == Some(1) {
                let mut at = Vec::new();
                while p.more() && p.peek0() && tr(p.pairs[p.i].1) == "ATTRIB" { at.push(p.record()); }
                if p.more() && p.peek0() && tr(p.pairs[p.i].1) == "SEQEND" { p.record(); }
                r.attribs = Some(at);
            }
            list.push(r);
        }
        list
    }

    let mut apps = false; let mut xd_tab: Vec<Rec> = Vec::new(); // có phần mềm khác đăng ký XDATA; layer, khối có XDATA
    while p.more() {
        let q = p.pairs[p.i]; p.i += 1;
        if !(q.0 == 0 && tr(q.1) == "SECTION") { continue; }
        if !p.more() { break; }
        let nm = tr(p.pairs[p.i].1); p.i += 1;
        match nm {
            "HEADER" => {
                let mut cur: Option<usize> = None;
                while p.more() {
                    let q = p.pairs[p.i]; p.i += 1;
                    if q.0 == 0 && tr(q.1) == "ENDSEC" { break; }
                    if q.0 == 9 {
                        let v = tr(q.1);
                        // gán lại biến đã có: giữ chỗ cũ, xoá giá trị (như res.header[v] = {})
                        let k = if let Some(k) = header.iter().position(|h| h.0 == v) { if !v.starts_with("$CUSTOMPROPERTY") { header[k].1.clear(); } k } else { header.push((v, Vec::new())); header.len() - 1 };
                        cur = if v.is_empty() { None } else { Some(k) }; // tên rỗng: JS bỏ các giá trị theo sau
                    } else if let Some(k) = cur { let c = if header[k].0.starts_with("$CUSTOMPROPERTY") { header[k].1.len() as i32 } else { q.0 }; header[k].1.push((c, tr(q.1))); } // thuộc tính riêng của tệp lặp lại cùng tên: đánh số 0, 1, 2…
                }
            }
            "TABLES" => {
                while p.more() {
                    if !p.peek0() { p.i += 1; continue; }
                    let r = p.record();
                    if r.ty == "ENDSEC" { break; }
                    if r.ty == "APPID" { apps = apps || gv(p.g(&r), 2).is_some_and(crate::mat::foreign); }
                    if (r.ty == "LAYER" || r.ty == "BLOCK_RECORD") && p.g(&r).iter().any(|x| x.0 == 1001) { xd_tab.push(Rec { ty: r.ty, s: r.s, e: r.e, extra: Vec::new(), vertices: None, attribs: None }); }
                    if r.ty == "STYLE" || r.ty == "DIMSTYLE" || r.ty == "VIEW" || r.ty == "UCS" || r.ty == "VPORT" { tbl_recs.push(Rec { ty: r.ty, s: r.s, e: r.e, extra: Vec::new(), vertices: None, attribs: None }); }
                    if r.ty == "BLOCK_RECORD" {
                        let (mut hh, mut nm2, mut app, mut rep, mut tn) = (String::new(), String::new(), String::new(), String::new(), String::new());
                        let mut un = 0u32; // đơn vị của khối
                        for &(c, v) in p.g(&r) {
                            if c == 70 && app.is_empty() { un = tr(v).parse().unwrap_or(0); } if c == 5 { hh = tr(v).to_uppercase(); } else if c == 2 && app.is_empty() { nm2 = tr(v).to_string(); } else if c == 1001 { app = tr(v).to_string(); } else if c == 1005 && app == "AcDbBlockRepBTag" { rep = tr(v).to_uppercase(); }
                            else if c == 1000 && (app == "AcDbDynamicBlockTrueName" || app == "AcDbDynamicBlockTrueName2" && nm2.starts_with('*')) && tn.is_empty() { tn = tr(v).to_string(); }
                        }
                        // DWG/DXF ≤ 2007: định nghĩa khối động lưu thành khối vô danh *U…, tên thật nằm ở EED
                        if !tn.is_empty() && nm2.starts_with('*') { true_names.push((nm2.to_uppercase(), tn)); }
                        if !hh.is_empty() { block_records.push((hh, nm2.to_uppercase())); }
                        if un > 0 && un <= 24 { bunits.push((nm2.to_uppercase(), un.to_string())); }
                        if !rep.is_empty() { block_reps.push((nm2.to_uppercase(), rep)); }
                    }
                    if r.ty == "LAYER" {
                        let mut l = Layer { name: "0".into(), color: Ok(7.0), lt: "CONTINUOUS".into(), lw: -3.0, on: true, frozen: false, locked: false, plot: true, h: None, xd: None, tr: None, ps: None, mat: None };
                        let mut inx = false; let mut intr = false; // XDATA AcCmTransparency: độ trong suốt của layer
                        for &(c, v) in p.g(&r) {
                            match c {
                                102 => inx = tr(v).eq_ignore_ascii_case("{ACAD_XDICTIONARY"),
                                1001 => intr = tr(v) == "AcCmTransparency",
                                1071 if intr => l.tr = parse_int(v).and_then(|n| { let u = n as i64 as u32; if u >> 24 == 2 { Some(((1.0 - (u & 0xff) as f64 / 255.0) * 100.0).round().min(90.0)) } else { None } }).filter(|t| *t > 0.0),
                                360 if inx => l.xd = Some(tr(v).to_uppercase()),
                                5 => l.h = Some(tr(v).to_uppercase()),
                                390 => l.ps = Some(tr(v).to_uppercase()),
                                347 => l.mat = Some(tr(v).to_uppercase()),
                                2 => l.name = tr(v).to_string(),
                                62 => { let n = parse_int(v); l.color = Ok(match n { Some(n) if n != 0 => (n.abs()) as f64, _ => 7.0 }); l.on = matches!(n, Some(n) if n >= 0); }
                                6 => l.lt = tr(v).to_uppercase(),
                                70 => { let f = parse_int(v).unwrap_or(0); l.frozen = f & 1 != 0; l.locked = f & 4 != 0; }
                                370 => { l.lw = match parse_int(v) { Some(w) if w >= 0 => w as f64 / 100.0, _ => -3.0 }; }
                                290 => l.plot = tr(v) != "0",
                                420 => { if let Some(n) = parse_int(v) { let h = if n < 0 { format!("-{:x}", n.unsigned_abs()) } else { format!("{:x}", n) }; l.color = Err(format!("#{:0>6}", h)); } else { l.color = Err("#000NaN".into()); } }
                                _ => {}
                            }
                        }
                        layers.push(l);
                    } else if r.ty == "LTYPE" {
                        let mut name: Option<String> = None; let mut pat = Vec::new();
                        let mut hh: Option<String> = None;
                        for &(c, v) in p.g(&r) { if c == 2 { name = Some(tr(v).to_uppercase()); } else if c == 49 { pat.push(parse_float(v)); } else if c == 5 { hh = Some(tr(v).to_uppercase()); } }
                        if let Some(n) = name { if !n.is_empty() { if let Some(h) = hh { lt_h.insert(h, n.clone()); } ltypes.push((n, pat)); } }
                    } else if r.ty == "STYLE" {
                        let mut name: Option<String> = None; let (mut w, mut h, mut ob) = (1.0, 0.0, 0.0);
                        for &(c, v) in p.g(&r) { match c { 2 => name = Some(tr(v).to_uppercase()), 41 => w = parse_float(v), 40 => h = parse_float(v), 50 => ob = parse_float(v).to_radians(), _ => {} } }
                        if let Some(n) = name { if !n.is_empty() { styles.push((n, vec![w, h, ob])); } }
                    }
                }
            }
            "BLOCKS" => {
                while p.more() {
                    if !p.peek0() { p.i += 1; continue; }
                    let r = p.record();
                    if r.ty == "ENDSEC" { break; }
                    if r.ty == "BLOCK" {
                        let (mut name, mut bx, mut by) = (String::new(), 0.0, 0.0); let (mut fl, mut xp, mut off) = (0i64, String::new(), false);
                        for &(c, v) in p.g(&r) { if c == 2 { name = tr(v).to_string(); } else if c == 10 { bx = js_number(v); } else if c == 20 { by = js_number(v); } else if c == 70 { fl = parse_int(tr(v)).unwrap_or(0); } else if c == 71 { off = tr(v) == "1"; } else if c == 1 { xp = tr(v).to_string(); } }
                        if fl & 12 != 0 { xrefs.push((name.to_uppercase(), format!("{}|{}", match (fl & 8 != 0, off) { (true, false) => "O", (true, true) => "o", (false, false) => "A", _ => "a" }, xp))); }
                        let es = read_entities(&mut p, "ENDBLK", &mut tabs);
                        blocks.push((name.to_uppercase(), name, bx, by, es));
                    }
                }
            }
            "ENTITIES" => { entities = read_entities(&mut p, "ENDSEC", &mut tabs); }
            "OBJECTS" => {
                while p.more() {
                    if !p.peek0() { p.i += 1; continue; }
                    let r = p.record();
                    if r.ty == "ENDSEC" { break; }
                    {
                        let t = r.ty;
                        let keep = if t == "ACAD_EVALUATION_GRAPH" || t == "ACDBASSOC2DCONSTRAINTGROUP" || t == "ACDBASSOCVARIABLE" || t == "SPATIAL_FILTER" { has_graph = true; true }
                            else if t.starts_with("BLOCK") || t.starts_with("ACDBASSOC") || t.ends_with("DEPENDENCYBODY") || t == "ACDB_DYNAMICBLOCKPROXYNODE" || t == "ACDB_BLOCKREPRESENTATION_DATA" { true } // nút đồ thị, mạng ràng buộc, biến
                            else if t == "DICTIONARY" { p.g(&r).iter().any(|x| x.0 == 3) }
                            else if t == "XRECORD" { let g = p.g(&r); (g.iter().any(|x| x.0 == 1071) && g.iter().filter(|x| x.0 == 70).count() >= 2) || g.iter().any(|x| x.0 == 1070 || (x.0 == 102 && matches!(tr(x.1), "ACAD_INVERTEDCLIP_ROUNDTRIP" | "CADIQQ_PARGROUPS"))) } // giá trị tham số khối động: 1071 ×2, 70 = 25, 70 = phiên bản (104, 71…)
                            else { false };
                        if keep { dyn_recs.push(Rec { ty: r.ty, s: r.s, e: r.e, extra: Vec::new(), vertices: None, attribs: None }); }
                        if t == "RASTERVARIABLES" { if let Some(f) = gv(p.g(&r), 70) { header.push(("$IMAGEFRAME_", vec![(70, f)])); } }
                        if crate::tbl::wanted(t) { tobs.push(r.clone()); } else if matches!(t, "DICTIONARY" | "XRECORD") { if root_d == 0 && t == "DICTIONARY" { root_d = gv(p.g(&r), 5).map_or(0, |h| u64::from_str_radix(tr(h), 16).unwrap_or(0)); } tdic.push(r.clone()); }
                        if t == "MATERIAL" || t == "VISUALSTYLE" { mvs.push(Rec { ty: r.ty, s: r.s, e: r.e, extra: Vec::new(), vertices: None, attribs: None }); }
                        if t == "GROUP" || t == "MLEADERSTYLE" || t == "IMAGEDEF" || t == "PDFDEFINITION" || t == "SORTENTSTABLE" || t == "BREAKDATA" { if let Some(h) = gv(p.g(&r), 5) { grp_h.insert(tr(h).to_uppercase()); } tbl_recs.push(Rec { ty: r.ty, s: r.s, e: r.e, extra: Vec::new(), vertices: None, attribs: None }); }
                        else if t == "DICTIONARY" && p.g(&r).iter().any(|x| x.0 == 350 || x.0 == 360) { grp_dicts.push(Rec { ty: r.ty, s: r.s, e: r.e, extra: Vec::new(), vertices: None, attribs: None }); }
                    }
                    match r.ty {
                        "BLOCKVISIBILITYPARAMETER" => {
                            let mut o = Vis { name: String::new(), all: Vec::new(), states: Vec::new() };
                            let (mut phase, mut left) = (0, 0i64); let mut st = false;
                            for &(c, v0) in p.g(&r) {
                                let v = tr(v0);
                                if c == 301 && o.name.is_empty() { o.name = v.to_string(); }
                                else if c == 92 { phase = 2; }
                                else if phase < 2 && c == 93 { phase = 1; left = parse_int(v).unwrap_or(0); }
                                else if phase == 1 && c == 331 && left > 0 { o.all.push(v.to_uppercase()); left -= 1; }
                                else if phase == 2 && c == 303 { o.states.push((v.to_string(), Vec::new())); st = true; left = 0; }
                                else if phase == 2 && st && c == 94 { left = parse_int(v).unwrap_or(0); }
                                else if phase == 2 && st && (c == 331 || c == 332) && left > 0 { o.states.last_mut().unwrap().1.push(v.to_uppercase()); left -= 1; }
                            }
                            vis.push(o);
                        }
                        "MLINESTYLE" => {
                            if let Some(h) = gv(p.g(&r), 5) { if !h.is_empty() { ml_styles.insert(tr(h).to_uppercase(), p.g(&r).iter().filter(|x| !matches!(x.0, 5 | 102 | 330 | 100 | 360)).cloned().collect()); } }
                        }
                        "DICTIONARY" => {
                            { let g = p.g(&r); for (nm, hn) in [("CMLEADERSTYLE", "$CMLEADERSTYLE"), ("CTABLESTYLE", "$CTABLESTYLE"), ("HPORIGIN", "$HPORIGIN"), ("MIRRHATCH", "$MIRRHATCH"), ("PDFFRAME", "$PDFFRAME")] { if let Some(i) = g.iter().position(|x| x.0 == 3 && tr(x.1) == nm) { if let Some(h) = g[i + 1..].iter().take(1).find(|x| x.0 == 350 || x.0 == 360) { var_h.push((hn, tr(h.1).to_uppercase())); } } } }
                            let g = p.g(&r);
                            if g.iter().any(|x| x.0 == 3 && tr(x.1).starts_with("ADSK_XREC_LAYER_")) {
                                let mut items = Vec::new(); let mut k: Option<String> = None;
                                for &(c, v) in g { if c == 3 { k = Some(tr(v).to_string()); } else if (c == 350 || c == 360) && k.is_some() { items.push((k.take().unwrap(), tr(v).to_uppercase())); } }
                                if let Some(h) = gv(g, 5) { dicts.insert(tr(h).to_uppercase(), items); }
                            }
                        }
                        "ACDBDICTIONARYWDFLT" => { // tên kiểu nét in
                            let mut k: Option<String> = None;
                            for &(c, v) in p.g(&r) { if c == 3 { k = Some(tr(v).to_string()); } else if c == 350 || c == 360 { if let Some(k) = k.take() { ps_names.push((tr(v).to_uppercase(), k)); } } }
                        }
                        "XRECORD" => {
                            let g = p.g(&r);
                            if let Some(i) = g.iter().position(|x| x.0 == 1 && tr(x.1) == "DWGPROPS COOKIE") { inf = crate::mat::props(&g[i..].iter().map(|&(c, v)| (c, tr(v).encode_utf16().collect())).collect::<Vec<_>>()); }
                            if g.iter().any(|x| x.0 == 335) { if let Some(h) = gv(g, 5) { xrecs.insert(tr(h).to_uppercase(), g.iter().skip_while(|x| x.0 != 100).map(|&(c, v)| (c, tr(v).to_string())).collect()); } }
                        }
                        "DICTIONARYVAR" => { let g = p.g(&r); if let (Some(h), Some(v)) = (gv(g, 5), gv(g, 1)) { dvars.push((tr(h).to_uppercase(), v)); } }
                        "WIPEOUTVARIABLES" => { wipe = Some(tr(gv(p.g(&r), 70).unwrap_or("0")).to_string()); }
                        "LAYOUT" | "PLOTSETTINGS" => { // PLOTSETTINGS: thiết lập trang có tên → tab = -1
                            let named = r.ty == "PLOTSETTINGS"; let mut o = Lo { name: String::new(), tab: 0.0, w: 0.0, h: 0.0, rot: 0.0, br: String::new(), ps: [0.0; 23], ctb: String::new(), ss: Default::default(), ns: [0.0, 1.0, 0.0, 0.0, 0.0, 2.0, 300.0, -1.0] };
                            let (mut f70, mut f1, mut f76, mut ptr) = (false, false, false, false);
                            for &(c, v) in p.g(&r) {
                                match c {
                                    1 if !f1 => { f1 = true; o.ss[0] = tr(v).to_string(); if !named { o.name = o.ss[0].clone(); } }
                                    2 => o.ss[1] = tr(v).to_string(), 4 => o.ss[2] = tr(v).to_string(), 6 => o.ss[3] = tr(v).to_string(),
                                    75 => o.ns[0] = js_number(v), 147 => o.ns[1] = js_number(v), 148 => o.ns[2] = js_number(v), 149 => o.ns[3] = js_number(v),
                                    76 => { if !f76 { o.ns[4] = js_number(v); f76 = true; } } 77 => o.ns[5] = js_number(v), 78 => o.ns[6] = js_number(v),
                                    1001 => ptr = tr(v) == "PLOTTRANSPARENCY", 1071 => { if ptr { o.ns[7] = js_number(v); } }
                                    1 => o.name = tr(v).to_string(), 71 => o.tab = js_number(v), 44 => o.w = js_number(v), 45 => o.h = js_number(v), 73 => o.rot = js_number(v),
                                    330 => o.br = tr(v).to_uppercase(), 7 => o.ctb = tr(v).to_string(),
                                    70 => { if !f70 { o.ps[0] = js_number(v); f70 = true; } }
                                    _ => { if let Some(&(_, j)) = PS_IX.iter().find(|x| x.0 == c) { o.ps[j] = js_number(v); } }
                                }
                            }
                            if named { o.name = o.ss[0].clone(); o.tab = -1.0; if o.name.is_empty() { continue; } }
                            layouts.push(o);
                        }
                        _ => {}
                    }
                }
            }
            _ => { while p.more() { let q = p.pairs[p.i]; p.i += 1; if q.0 == 0 && tr(q.1) == "ENDSEC" { break; } } }
        }
    }
    // MLINE chỉ trỏ tới kiểu (340): chép kiểu vào cuối bản ghi sau dấu [100, AcDbMlineStyle] (như JS và bộ đọc DWG)
    if !ml_styles.is_empty() {
        fn fix<'a>(l: &mut [Rec<'a>], ml: &HashMap<String, Vec<Pair<'a>>>, pairs: &[Pair<'a>]) {
            for r in l.iter_mut() {
                let g = &pairs[r.s..r.e];
                if r.ty != "MLINE" || g.iter().any(|x| x.0 == 100 && x.1 == "AcDbMlineStyle") { continue; }
                if let Some(st) = ml.get(&tr(gv(g, 340).unwrap_or("")).to_uppercase()) { r.extra.push((100, "AcDbMlineStyle")); r.extra.extend(st.iter().cloned()); }
            }
        }
        fix(&mut entities, &ml_styles, &p.pairs); for b in blocks.iter_mut() { fix(&mut b.4, &ml_styles, &p.pairs); }
    }

    let t0 = crate::prof::mark(5, t0);
    /* ---- ghi băng ---- */
    let mut out = Out::new(text.len() / 2 + 1024);
    let pairs = std::mem::take(&mut p.pairs);
    let mut w = W { out: &mut out, strs: HashMap::with_capacity_and_hasher(4096, Fx), ups: HashMap::with_hasher(Fx), nstr: 0, pairs: &pairs };
    let mut bld = if conv { Some(Builder::new()) } else { None };
    if let Some(b) = bld.as_mut() { // kiểu chữ nghiêng, soi gương, lộn ngược
        for (n, v) in &styles { let k: Vec<u16> = n.encode_utf16().collect(); if v[2] != 0.0 { b.special.insert(k.clone()); } b.widths.insert(k, if v[0] > 0.0 { v[0] } else { 1.0 }); }
        b.widths.retain(|_, w| *w != 1.0);
        b.set_dims(tbl_recs.iter().filter(|r| r.ty == "DIMSTYLE").map(|r| tr(gv(&pairs[r.s..r.e], 2).unwrap_or("")).encode_utf16().collect()).filter(|n: &Vec<u16>| !n.is_empty()).collect());
        for r in tbl_recs.iter().filter(|r| r.ty == "STYLE") { let g = &pairs[r.s..r.e]; if gv(g, 71).and_then(parse_int).unwrap_or(0) & 6 != 0 { b.special.insert(tr(gv(g, 2).unwrap_or("")).to_uppercase().encode_utf16().collect()); } }
    }
    w.out.u8(1);
    w.out.key(K::layers); w.out.u8(3); w.out.u32(layers.len() as u32);
    // vật liệu, kiểu hiển thị: chỉ giữ cái của riêng bản vẽ (và kiểu hiển thị mà khung nhìn đang dùng)
    let used: std::collections::HashSet<String> = if mvs.is_empty() { Default::default() } else { entities.iter().chain(blocks.iter().flat_map(|b| b.4.iter())).filter(|r| r.ty == "VIEWPORT").filter_map(|r| gv(&pairs[r.s..r.e], 348)).map(|h| tr(h).to_uppercase()).collect() };
    mvs.retain(|r| { let g = &pairs[r.s..r.e]; (r.ty == "MATERIAL" || crate::mat::vs_ok(g.iter().map(|x| x.0))) && crate::mat::keep(r.ty, tr(gv(g, if r.ty == "MATERIAL" { 1 } else { 2 }).unwrap_or("")), gv(g, 5).is_some_and(|h| used.contains(&tr(h).to_uppercase())), &|c| gv(g, c).filter(|v| !tr(v).is_empty()).map(|v| if (3..10).contains(&c) { 1.0 } else { parse_float(v) })) });
    for l in &layers {
        w.out.u8(1);
        w.out.key(K::name); w.s(&l.name);
        w.out.key(K::color); match &l.color { Ok(n) => w.n(*n), Err(s) => w.s(s) }
        w.out.key(K::lt); w.s(&l.lt);
        w.out.key(K::lw); w.n(l.lw);
        w.out.key(K::on); w.b(l.on); w.out.key(K::frozen); w.b(l.frozen); w.out.key(K::locked); w.b(l.locked); w.out.key(K::plot); w.b(l.plot);
        if let Some(h) = &l.h { w.out.key(K::_h); w.s(h); }
        if let Some(t) = l.tr { w.out.key(K::tr); w.n(t); }
        if let Some((_, nm)) = l.ps.as_ref().and_then(|h| ps_names.iter().find(|x| x.0 == *h)) { if !nm.eq_ignore_ascii_case("Normal") { w.out.key(K::ps); w.s(nm); } }
        if let Some(m) = l.mat.as_ref().filter(|m| mvs.iter().any(|r| r.ty == "MATERIAL" && gv(&pairs[r.s..r.e], 5).is_some_and(|h| tr(h).eq_ignore_ascii_case(m)))) { w.out.key(K::mat); w.s(m); }
        // ghi đè theo khung nhìn: [loại, handle khung nhìn, giá trị]… (như bộ đọc DWG)
        let mut ov: Vec<(f64, String, Result<f64, String>)> = Vec::new();
        if let Some(items) = l.xd.as_ref().and_then(|x| dicts.get(x)) {
            for (nm, xh) in items {
                let kind = match nm.as_str() { "ADSK_XREC_LAYER_COLOR_OVR" => 1, "ADSK_XREC_LAYER_LINETYPE_OVR" => 2, "ADSK_XREC_LAYER_LINEWT_OVR" => 3, "ADSK_XREC_LAYER_ALPHA_OVR" => 4, _ => 0 };
                let Some(x) = (if kind > 0 { xrecs.get(xh) } else { None }) else { continue };
                let mut vp: Option<String> = None;
                for (c, v) in x {
                    if *c == 335 { vp = Some(v.to_uppercase()); continue; }
                    let Some(vh) = &vp else { continue };
                    let val: Option<Result<f64, String>> = match (kind, *c) {
                        (1, 420) => parse_int(v).and_then(|n| { let u = n as i64 as u32; match u >> 24 { 0xC3 => Some(Ok((u & 0xff) as f64)), 0xC2 => Some(Err(format!("#{:06x}", u & 0xffffff))), _ => None } }),
                        (2, 343) => lt_h.get(&v.to_uppercase()).cloned().map(Err),
                        (3, 91) => parse_int(v).map(|n| Ok(n as f64 / 100.0)),
                        (4, 440) => parse_int(v).and_then(|n| { let u = n as i64 as u32; if u >> 24 == 2 { Some(Ok(((1.0 - (u & 0xff) as f64 / 255.0) * 100.0).round())) } else { None } }),
                        _ => None,
                    };
                    if let Some(val) = val { ov.push((kind as f64, vh.clone(), val)); }
                }
            }
        }
        if !ov.is_empty() {
            w.out.key(K::vpov); w.out.u8(3); w.out.u32(ov.len() as u32 * 3);
            for (k, vh, v) in &ov { w.n(*k); w.s(vh); match v { Ok(n) => w.n(*n), Err(s) => w.s(s) } }
        }
        w.out.u8(255);
    }
    if let Some(b) = bld.as_mut() { b.set_plan(&XSrc { blks: &blocks, ents: &entities, pairs: &pairs }); }
    w.out.key(K::blocks); w.out.u8(18); w.out.u32(blocks.len() as u32);
    for (li, (key, name, bx, by, es)) in blocks.iter().enumerate() {
        w.s(key);
        w.out.u8(1);
        w.out.key(K::name); w.s(name);
        w.out.key(K::base); w.out.u8(1); w.out.key(K::x); w.n(*bx); w.out.key(K::y); w.n(*by); w.out.u8(255);
        let es = if bld.as_ref().is_some_and(|b| b.plan.skip(&key.encode_utf16().collect::<Vec<u16>>())) { &es[..0] } else { &es[..] }; // khối *D: hình đã nằm trong kích thước
        w.out.key(K::entities); w.ents(es, &mut bld, li);
        w.out.u8(255);
    }
    w.out.key(K::entities); w.ents(&entities, &mut bld, blocks.len());
    for (i, (hn, h)) in var_h.iter().enumerate() { if var_h[i + 1..].iter().any(|x| x.0 == *hn) { continue; } if let Some((_, v)) = dvars.iter().find(|x| x.0 == *h) { header.push((*hn, vec![(1, *v)])); } } // biến lưu theo bản vẽ
    w.out.key(K::header); w.out.u8(18); w.out.u32(header.len() as u32 + wipe.is_some() as u32 + inf.len() as u32);
    for (k, l) in &inf { w.s(k); w.out.u8(18); w.out.u32(l.len() as u32); for (c, s) in l { w.s(c); w.out.str16(s); } }
    for (v, fs) in &header {
        w.s(v);
        w.out.u8(18); w.out.u32(fs.len() as u32);
        for &(c, x) in fs { w.s(&c.to_string()); w.s(x); }
    }
    if let Some(wf) = &wipe { w.s("$WIPEOUTFRAME"); w.out.u8(18); w.out.u32(1); w.s("70"); w.s(wf); }
    if ps_names.len() > 1 { w.out.key(K::psNames); w.out.u8(18); w.out.u32(ps_names.len() as u32); for (h, nm) in &ps_names { w.s(h); w.s(nm); } }
    w.out.key(K::unsupported); w.out.u8(18); w.out.u32(0);
    w.out.key(K::ltypes); w.out.u8(18); w.out.u32(ltypes.len() as u32);
    for (k, pat) in &ltypes { w.s(k); w.out.u8(3); w.out.u32(pat.len() as u32); for x in pat { w.n(*x); } }
    w.out.key(K::styles); w.out.u8(18); w.out.u32(styles.len() as u32);
    for (k, v) in &styles { w.s(k); w.out.u8(3); w.out.u32(v.len() as u32); for x in v { w.n(*x); } }
    w.out.key(K::layoutObjs); w.out.u8(3); w.out.u32(layouts.len() as u32);
    for o in &layouts {
        w.out.u8(1);
        w.out.key(K::name); w.s(&o.name);
        w.out.key(K::tab); w.n(o.tab); w.out.key(K::w); w.n(o.w); w.out.key(K::h); w.n(o.h); w.out.key(K::rot); w.n(o.rot);
        w.out.key(K::br); w.s(&o.br);
        w.out.key(K::ps); w.out.u8(3); w.out.u32(23); for x in o.ps { w.n(x); }
        if !o.ctb.is_empty() { w.out.key(K::ctb); w.s(&o.ctb); }
        w.out.key(K::plt); w.out.u8(3); w.out.u32(12); for s in &o.ss { w.s(s); } for x in o.ns { w.n(x); }
        w.out.u8(255);
    }
    w.out.key(K::blockRecords); w.out.u8(18); w.out.u32(block_records.len() as u32);
    for (k, v) in &block_records { w.s(k); w.s(v); }
    w.out.key(K::blockReps); w.out.u8(18); w.out.u32(block_reps.len() as u32);
    for (k, v) in &block_reps { w.s(k); w.s(v); }
    if has_graph { w.out.key(K::dynObjs); w.list(&dyn_recs); }
    if !true_names.is_empty() { w.out.key(K::trueNames); w.out.u8(18); w.out.u32(true_names.len() as u32); for (k, v) in &true_names { w.s(k); w.s(v); } }
    if !bunits.is_empty() { w.out.key(K::bunits); w.out.u8(18); w.out.u32(bunits.len() as u32); for (k, v) in &bunits { w.s(k); w.s(v); } }
    if !xrefs.is_empty() { w.out.key(K::xrefs); w.out.u8(18); w.out.u32(xrefs.len() as u32); for (k, v) in &xrefs { w.s(k); w.s(v); } }
    if !grp_h.is_empty() { for d in grp_dicts { if pairs[d.s..d.e].iter().any(|x| (x.0 == 350 || x.0 == 360) && grp_h.contains(&tr(x.1).to_uppercase())) { tbl_recs.push(d); } } }
    for r in mvs { tbl_recs.push(r); }
    if !tbl_recs.is_empty() { w.out.key(K::tblObjs); w.list(&tbl_recs); }
    if !tabs.is_empty() || !tobs.is_empty() { let s = table_json(&pairs, &tabs, &tobs, &tdic, &blocks, &entities, &tbl_recs, &lt_h, &block_records, before07(text)); if s.len() > 30 { w.out.key(K::tbj); w.out.str16(&s.encode_utf16().collect::<Vec<u16>>()); } }
    if !tdic.is_empty() { let lh: Vec<u64> = layers.iter().filter_map(|l| u64::from_str_radix(l.h.as_deref()?, 16).ok()).collect(); let s = xrec_json(&pairs, &tdic, root_d, &entities, &blocks, &block_records, &lh); if !s.is_empty() { w.out.key(K::xdj); w.out.str16(&s.encode_utf16().collect::<Vec<u16>>()); } }
    if apps { // XDATA của phần mềm khác: (5, handle) rồi 1001 và các giá trị
        let mut l = Vec::new(); for r in xd_tab.iter().chain(blocks.iter().flat_map(|b| b.4.iter())).chain(entities.iter()) { xd_of(&pairs, r, &mut l); }
        if !l.is_empty() { w.out.key(K::fxd); w.list(&l); }
    }
    w.out.key(K::visParams); w.out.u8(3); w.out.u32(vis.len() as u32);
    for o in &vis {
        w.out.u8(18); w.out.u32(3);
        w.s("name"); w.s(&o.name);
        w.s("all"); w.out.u8(3); w.out.u32(o.all.len() as u32); for s in &o.all { w.s(s); }
        w.s("states"); w.out.u8(3); w.out.u32(o.states.len() as u32);
        for (n, vs) in &o.states { w.out.u8(18); w.out.u32(2); w.s("name"); w.s(n); w.s("vis"); w.out.u8(3); w.out.u32(vs.len() as u32); for s in vs { w.s(s); } }
    }
    w.out.u8(255);
    drop(w);
    crate::prof::mark(6, t0);
    out.buf
}

/// Hàm băm nhanh (kiểu FxHash) cho bảng chữ lặp lại
#[derive(Default, Clone, Copy)]
struct Fx;
#[derive(Default)]
struct FxH(u64);
impl std::hash::Hasher for FxH {
    #[inline] fn write(&mut self, b: &[u8]) { for &c in b { self.0 = (self.0.rotate_left(5) ^ c as u64).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95); } }
    #[inline] fn finish(&self) -> u64 { self.0 }
}
impl std::hash::BuildHasher for Fx { type Hasher = FxH; fn build_hasher(&self) -> FxH { FxH(0) } }

/// Bộ ghi băng cho DXF: chữ UTF-16 ghi thẳng từ UTF-8 (không qua mảng trung gian), chữ lặp lại ghi một lần (thẻ 20/21)
/// (ups: chữ gốc → số thứ tự của dạng chữ hoa)
struct W<'o, 'a, 'p> { out: &'o mut Out, strs: HashMap<&'a str, u32, Fx>, ups: HashMap<&'a str, u32, Fx>, nstr: u32, pairs: &'p [Pair<'a>] }
impl<'o, 'a, 'p> W<'o, 'a, 'p> {
    fn s(&mut self, s: &str) {
        let o = &mut *self.out; o.u8(12);
        let ascii = s.is_ascii(); let n = if ascii { s.len() } else { s.encode_utf16().count() };
        o.u32(n as u32); if o.buf.len() & 1 == 1 { o.u8(0); }
        o.buf.reserve(n * 2);
        if ascii { for &c in s.as_bytes() { o.buf.push(c); o.buf.push(0); } } else { for c in s.encode_utf16() { let b = c.to_le_bytes(); o.buf.push(b[0]); o.buf.push(b[1]); } }
    }
    fn is(&mut self, s: &'a str) {
        if let Some(&id) = self.strs.get(s) { self.out.u8(21); self.out.u32(id); return; }
        let id = self.nstr; self.nstr += 1; self.strs.insert(s, id); self.out.u8(20); self.s(s);
    }
    #[inline] fn n(&mut self, x: f64) { self.out.u8(6); self.out.f64(x); }
    #[inline] fn b(&mut self, b: bool) { self.out.u8(if b { 8 } else { 9 }); }
    fn g(&mut self, g: &[Pair<'a>], extra: &[Pair<'a>]) {
        self.out.u8(19); self.out.u32((g.len() + extra.len()) as u32);
        for &(c, v) in g.iter().chain(extra.iter()) {
            self.out.buf.extend_from_slice(&c.to_le_bytes());
            if numeric(c) { let x = parse_float(v); self.n(x); } else if interned(c) && v.len() <= 64 { self.is(v); } else { self.s(v); }
        }
    }
    fn rec(&mut self, r: &Rec<'a>) {
        self.out.u8(1);
        self.out.key(K::type_); self.is(r.ty);
        self.out.key(K::g); let pairs = self.pairs; self.g(&pairs[r.s..r.e], &r.extra);
        if let Some(vs) = &r.vertices { self.out.key(K::vertices); self.list(vs); }
        if let Some(a) = &r.attribs { self.out.key(K::attribs); self.list(a); }
        self.out.u8(255);
    }
    /// Đối tượng của mô hình / khối: loại Rust dựng được thì ghi đối tượng hoàn chỉnh, còn lại ghi bản ghi
    fn ents(&mut self, l: &'a [Rec<'a>], b: &mut Option<Builder<'a>>, li: usize) {
        self.out.u8(3); self.out.u32(l.len() as u32); let pairs = self.pairs;
        for (i, r) in l.iter().enumerate() {
            if let Some(b) = b { b.at = (li, i); if { let it = |r: &'a Rec<'a>| pairs[r.s..r.e].iter().chain(r.extra.iter()).map(|&(c, v)| (c, Cell::A(v))); let ats: Vec<_> = r.attribs.iter().flatten().chain(r.vertices.iter().flatten()).map(it).collect(); b.emit(r.ty, it(r), &ats, self) } { continue; } }
            self.rec(r);
        }
    }
    fn list(&mut self, l: &[Rec<'a>]) { self.out.u8(3); self.out.u32(l.len() as u32); for r in l { self.rec(r); } }
}
/// Khối và mô hình cho dimg.rs
struct XSrc<'a, 'p> { blks: &'p [(String, String, f64, f64, Vec<Rec<'a>>)], ents: &'p [Rec<'a>], pairs: &'p [Pair<'a>] }
impl<'a, 'p> XSrc<'a, 'p> { fn l(&self, l: usize) -> &'p [Rec<'a>] { self.blks.get(l).map_or(self.ents, |b| &b.4) } }
impl<'a> Src<'a> for XSrc<'a, '_> {
    fn lists(&self) -> usize { self.blks.len() + 1 }
    fn len(&self, l: usize) -> usize { self.l(l).len() }
    fn block(&self, l: usize) -> Option<(Vec<u16>, Vec<u16>, (f64, f64))> { self.blks.get(l).map(|b| (b.0.encode_utf16().collect(), b.1.encode_utf16().collect(), (b.2, b.3))) }
    fn ty(&self, l: usize, i: usize) -> &'a str { self.l(l)[i].ty }
    fn read(&self, l: usize, i: usize, g: &mut Vec<(i32, Cell<'a>)>) -> bool {
        let r = &self.l(l)[i]; g.extend(self.pairs[r.s..r.e].iter().map(|&(c, v)| (c, Cell::A(v)))); r.extra.is_empty() && r.vertices.is_none() && r.attribs.as_ref().is_none_or(|a| a.is_empty())
    }
}
impl<'o, 'a, 'p> Sink<'a> for W<'o, 'a, 'p> {
    fn out(&mut self) -> &mut Out { self.out }
    fn name(&mut self, c: Cell<'a>) { if let Cell::A(s) = c { self.is(s); } }
    fn upper(&mut self, c: Cell<'a>) {
        let Cell::A(s) = c else { return };
        if !s.bytes().any(|b| b.is_ascii_lowercase() || b >= 0x80) { self.is(s); return; }
        if let Some(&id) = self.ups.get(s) { self.out.u8(21); self.out.u32(id); return; }
        let id = self.nstr; self.nstr += 1; self.ups.insert(s, id); self.out.u8(20); self.s(&s.to_uppercase());
    }
}
