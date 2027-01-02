//! Ghép đối tượng → kết quả giống `CAD.DWG.parse` của js/dwg.js:
//! { layers, blocks, entities, header, unsupported, ltypes, layoutObjs, blockRecords, blockReps, visParams, dwg }.
//! Làm đúng từng bước như parse()/toRec()/hatchRec()/eedPairs()/readHeader() bên JS để kết quả giống hệt.

use crate::dimg::Src;
use crate::ent::{Builder, Cell, Sink};
use crate::keys::K;
use crate::{Bits, Obj, Out, Str, Val, R14, R2000, R2004, R2007, R2010, R2013};
use crate::fx::HashMap;

/* ---------- chữ (UTF-16 như chuỗi JS) ---------- */
pub type U16 = Vec<u16>;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" {
    /// JS giải mã chữ ANSI theo bảng mã (decodeAnsi của dwg.js), ghi UTF-16 vào dst; trả số ký tự
    fn ansi(src: *const u8, len: usize, cp: u32, dst: *mut u16, cap: usize) -> usize;
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn ansi(src: *const u8, len: usize, _cp: u32, dst: *mut u16, cap: usize) -> usize {
    let s = std::slice::from_raw_parts(src, len);
    let n = len.min(cap);
    for (k, &c) in s.iter().take(n).enumerate() { *dst.add(k) = c as u16; }
    n
}

/// \U+XXXX → ký tự (như uesc của dwg.js)
fn uesc(s: &[u16]) -> U16 {
    let hexv = |c: u16| -> Option<u16> {
        match c { 0x30..=0x39 => Some(c - 0x30), 0x41..=0x46 => Some(c - 0x41 + 10), 0x61..=0x66 => Some(c - 0x61 + 10), _ => None }
    };
    let mut out = Vec::with_capacity(s.len());
    let mut i = 0;
    while i < s.len() {
        if s[i] == b'\\' as u16 && i + 6 < s.len() + 0 && s[i + 1] == b'U' as u16 && s[i + 2] == b'+' as u16 {
            if let (Some(a), Some(b), Some(c), Some(d)) = (hexv(s[i + 3]), hexv(s[i + 4]), hexv(s[i + 5]), hexv(s[i + 6])) {
                out.push(a << 12 | b << 8 | c << 4 | d);
                i += 7;
                continue;
            }
        }
        out.push(s[i]);
        i += 1;
    }
    out
}
pub fn decode_ansi(b: &[u8], cp: u32) -> U16 {
    if b.iter().all(|&c| c <= 0x7f) {
        let w: U16 = b.iter().map(|&c| c as u16).collect();
        return if w.windows(3).any(|x| x == [b'\\' as u16, b'U' as u16, b'+' as u16]) { uesc(&w) } else { w };
    }
    let mut dst: U16 = vec![0; b.len() * 2 + 16];
    let n = unsafe { ansi(b.as_ptr(), b.len(), cp, dst.as_mut_ptr(), dst.len()) };
    dst.truncate(n.min(dst.len()));
    dst
}
fn s16(s: &Str, cp: u32) -> U16 {
    match s { Str::A(b) => decode_ansi(b, cp), Str::U(w) => w.clone() }
}
fn lit(s: &str) -> U16 { s.encode_utf16().collect() }
fn upper(s: &[u16]) -> U16 {
    if s.iter().all(|&c| c < 0x80) { return s.iter().map(|&c| if (0x61..=0x7a).contains(&c) { c - 32 } else { c }).collect(); }
    let mut out = Vec::with_capacity(s.len());
    for r in char::decode_utf16(s.iter().cloned()) {
        match r {
            Ok(c) => { for u in c.to_uppercase() { let mut b = [0u16; 2]; out.extend_from_slice(u.encode_utf16(&mut b)); } }
            Err(e) => out.push(e.unpaired_surrogate()),
        }
    }
    out
}
fn eq_ascii_ci(s: &[u16], lit: &str) -> bool {
    s.len() == lit.len() && s.iter().zip(lit.bytes()).all(|(&a, b)| a < 0x80 && (a as u8).to_ascii_lowercase() == b.to_ascii_lowercase())
}
/// /^\*paper_space\d*$/i
fn is_paper(s: &[u16]) -> bool {
    s.len() >= 12 && s[0] == b'*' as u16 && eq_ascii_ci(&s[1..12], "paper_space") && s[12..].iter().all(|&c| (0x30..=0x39).contains(&c))
}
/// handle → chữ hex in hoa (h.toString(16).toUpperCase())
/// Dữ liệu XRECORD (DWG) → (mã, số): chỉ giá trị số / handle; chuỗi, nhị phân bỏ qua. Lỗi → dừng.
fn xrec_pairs(b: &[u8], ver: u32) -> Vec<(i32, f64)> {
    let mut i = 0usize; let mut out = Vec::new();
    let u16at = |i: usize| -> Option<usize> { b.get(i..i + 2).map(|s| u16::from_le_bytes([s[0], s[1]]) as usize) };
    let num = |i: usize, n: usize| -> Option<f64> { let s = b.get(i..i + n)?; Some(match n { 1 => s[0] as f64, 2 => i16::from_le_bytes([s[0], s[1]]) as f64, 4 => i32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f64,
        8 => u64::from_le_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]]) as f64, _ => 0.0 }) };
    while i + 2 <= b.len() {
        let c = match u16at(i) { Some(c) => c as i32, None => break }; i += 2;
        let (n, keep, dbl) = match c {
            0..=9 | 100..=102 | 300..=309 | 410..=419 | 430..=439 | 470..=479 | 999..=1003 | 1006..=1009 => {
                let Some(l) = u16at(i) else { break }; i += 2; if ver >= R2007 { (l * 2, false, false) } else { i += 1; (l, false, false) } }
            10..=17 | 110..=112 | 210 | 1010..=1013 => (24, false, true),
            18..=59 | 140..=149 | 210..=239 | 460..=469 | 1014..=1059 => (8, false, true),
            60..=79 | 170..=179 | 270..=279 | 370..=389 | 400..=409 | 1060..=1070 => (2, true, false),
            90..=99 | 420..=429 | 440..=459 | 1071 => (4, true, false),
            160..=169 => (8, false, false),
            280..=299 => (1, true, false),
            310..=319 | 1004 => { let Some(&l) = b.get(i) else { break }; i += 1; (l as usize, false, false) }
            105 | 320..=369 | 390..=399 | 480..=481 | 1005 => (8, true, false),
            _ => break,
        };
        if keep { match num(i, n) { Some(v) => out.push((c, v)), None => break } }
        let _ = dbl; i += n;
    }
    out
}
/// Dữ liệu XRECORD (DWG) → cặp mã đủ loại (số, chuỗi, điểm tách 10/20/30, handle hex) như DXF. Lỗi → dừng.
fn xrec_g(b: &[u8], ver: u32, cp: u32) -> G {
    let mut i = 0usize; let mut out: G = Vec::new();
    let u16at = |i: usize| -> Option<usize> { b.get(i..i + 2).map(|s| u16::from_le_bytes([s[0], s[1]]) as usize) };
    let f8 = |i: usize| -> Option<f64> { b.get(i..i + 8).map(|s| f64::from_le_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]])) };
    while i + 2 <= b.len() {
        let c = match u16at(i) { Some(c) => c as i32, None => break }; i += 2;
        match c {
            0..=9 | 100..=102 | 300..=309 | 410..=419 | 430..=439 | 470..=479 | 999..=1003 | 1006..=1009 => {
                let Some(l) = u16at(i) else { break }; i += 2;
                if ver >= R2007 { let Some(s) = b.get(i..i + l * 2) else { break }; out.push((c, GV::S(s.chunks(2).map(|q| u16::from_le_bytes([q[0], q[1]])).take_while(|&w| w != 0).collect()))); i += l * 2; }
                else { i += 1; let Some(s) = b.get(i..i + l) else { break }; let mut v = s.to_vec(); while v.last() == Some(&0) { v.pop(); } out.push((c, GV::S(decode_ansi(&v, cp)))); i += l; }
            }
            10..=17 | 110..=112 | 210 | 1010..=1013 => { let (Some(x), Some(y), Some(z)) = (f8(i), f8(i + 8), f8(i + 16)) else { break }; out.push((c, GV::N(x))); out.push((c + 10, GV::N(y))); out.push((c + 20, GV::N(z))); i += 24; }
            18..=59 | 140..=149 | 211..=239 | 460..=469 | 1014..=1059 => { let Some(x) = f8(i) else { break }; out.push((c, GV::N(x))); i += 8; }
            60..=79 | 170..=179 | 270..=279 | 370..=389 | 400..=409 | 1060..=1070 => { let Some(s) = b.get(i..i + 2) else { break }; out.push((c, GV::N(i16::from_le_bytes([s[0], s[1]]) as f64))); i += 2; }
            90..=99 | 420..=429 | 440..=459 | 1071 => { let Some(s) = b.get(i..i + 4) else { break }; out.push((c, GV::N(i32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f64))); i += 4; }
            160..=169 => { let Some(s) = b.get(i..i + 8) else { break }; out.push((c, GV::S(lit(&i64::from_le_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]]).to_string())))); i += 8; }
            280..=299 => { let Some(&v) = b.get(i) else { break }; out.push((c, GV::N(v as f64))); i += 1; }
            310..=319 | 1004 => { let Some(&l) = b.get(i) else { break }; let l = l as usize; if let Some(s) = b.get(i + 1..i + 1 + l) { out.push((c, GV::S(lit(&s.iter().map(|q| format!("{:02X}", q)).collect::<String>())))); } i += 1 + l; }
            105 | 320..=369 | 390..=399 | 480..=481 | 1005 => { let Some(s) = b.get(i..i + 8) else { break }; out.push((c, GV::S(lit(&format!("{:X}", u64::from_le_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]])))))); i += 8; }
            _ => break,
        }
    }
    out
}
/// Chữ s trùng tên t (ASCII, không có \) không? Như s16(s, cp) == lit(t) nhưng không cấp bộ nhớ
fn is_name(s: &Str, t: &str, cp: u32) -> bool {
    match s {
        Str::U(w) => w.len() == t.len() && w.iter().zip(t.bytes()).all(|(a, b)| *a == b as u16),
        Str::A(b) if b.iter().all(|&c| c < 128 && c != b'\\') => b.as_slice() == t.as_bytes(),
        _ => s16(s, cp) == lit(t),
    }
}
fn hex(h: f64) -> U16 {
    if h < 0.0 { let mut v = lit("-"); v.extend(hex(-h)); return v; }
    let mut x = h as u64; if x == 0 { return vec![48]; }
    let n = (67 - x.leading_zeros() as usize) / 4; let mut v = vec![0u16; n];
    for c in v.iter_mut().rev() { let d = (x & 15) as u16; *c = if d < 10 { 48 + d } else { 55 + d }; x >>= 4; }
    v
}
#[inline]
fn truthy(v: Option<&Val>) -> bool {
    match v {
        None | Some(Val::Null) => false,
        Some(Val::N(x)) => *x != 0.0 && !x.is_nan(),
        Some(Val::B(b)) => *b,
        Some(Val::S(Str::A(b))) => !b.is_empty(),
        Some(Val::S(Str::U(w))) => !w.is_empty(),
        Some(Val::L(s)) => !s.is_empty(),
        _ => true,
    }
}
#[inline]
fn tn(x: f64) -> bool { x != 0.0 && !x.is_nan() }
/// JS ToInt32
fn i32of(x: f64) -> i32 {
    if !x.is_finite() { return 0; }
    let t = x.trunc();
    let m = t.rem_euclid(4294967296.0);
    (m as u64 as u32) as i32
}

/* ---------- đọc trường đối tượng (trường gán sau thắng, như JS) ---------- */
#[inline]
fn gv(o: &Obj, k: K) -> Option<&Val> { o.iter().rev().find(|(kk, _)| *kk == k).map(|(_, v)| v) }
#[inline]
fn gn(o: &Obj, k: K) -> Option<f64> { match gv(o, k) { Some(Val::N(x)) => Some(*x), _ => None } }
fn gnum(o: &Obj, k: K) -> f64 { gn(o, k).unwrap_or(f64::NAN) }
fn gstr(o: &Obj, k: K) -> Option<&Str> { match gv(o, k) { Some(Val::S(s)) => Some(s), _ => None } }
fn garr(o: &Obj, k: K) -> Option<&Vec<Val>> { match gv(o, k) { Some(Val::A(a)) => Some(a), _ => None } }
fn gobj(o: &Obj, k: K) -> Option<&Obj> { match gv(o, k) { Some(Val::O(x)) => Some(x), _ => None } }
/// kiểu luôn là trường đầu tiên
#[inline]
fn gtype(o: &Obj) -> &str { match o.first() { Some((K::type_, Val::L(s))) => s, _ => match gv(o, K::type_) { Some(Val::L(s)) => s, _ => "" } } }

/// Bảng giữ thứ tự chèn như đối tượng JS: gán lại một khoá thì giữ chỗ cũ, thay giá trị
struct OMap<V> { list: Vec<(U16, V)>, at: HashMap<U16, usize> }
impl<V> OMap<V> {
    fn new() -> Self { OMap { list: Vec::new(), at: HashMap::default() } }
    fn set(&mut self, k: U16, v: V) {
        if let Some(&i) = self.at.get(&k) { self.list[i].1 = v; } else { self.at.insert(k.clone(), self.list.len()); self.list.push((k, v)); }
    }
}
fn pt(v: &Val) -> (f64, f64) {
    match v {
        Val::P2(x, y) | Val::P3(x, y, _) => (*x, *y),
        Val::O(o) => (gnum(o, K::x), gnum(o, K::y)),
        _ => (f64::NAN, f64::NAN),
    }
}
fn ptz(v: &Val) -> f64 { match v { Val::P3(_, _, z) => *z, Val::O(o) => gnum(o, K::z), _ => f64::NAN } }
fn gpt(o: &Obj, k: K) -> Option<(f64, f64)> { match gv(o, k) { Some(v @ (Val::P2(..) | Val::P3(..) | Val::O(_))) => Some(pt(v)), _ => None } }

/* ---------- giá trị trong bản ghi ---------- */
#[derive(Clone)]
pub enum GV { N(f64), S(U16), I(U16) }
type G = Vec<(i32, GV)>;
pub struct Rec { ty: &'static str, tys: Option<String>, g: G, attribs: Option<Vec<Rec>>, vertices: Option<Vec<G>> }

/// Khoá map của JS (SameValueZero): -0 = 0
#[inline]
fn hk(h: f64) -> u64 { if h == 0.0 { 0 } else { h.to_bits() } }

const R2D: f64 = 180.0 / std::f64::consts::PI;
fn lw_of(i: i32) -> i32 { crate::lw_of(i) }

/* ---------- EED → cặp mã (1000…1071) ---------- */
fn eed_pairs(data: &[u8], ver: u32, cp: u32) -> G { eed_all(data, ver, cp, false) }
/// bin: lấy cả dữ liệu nhị phân (1004) thành chữ số hệ 16
fn eed_all(data: &[u8], ver: u32, cp: u32, bin: bool) -> G {
    let mut r = Bits::new(data, 0, ver);
    let mut out: G = Vec::new();
    while ((r.pos >> 3) as usize) < data.len() {
        let c = r.rc();
        if c == 0 {
            if ver >= R2007 { let n = r.rs(); let s: U16 = (0..n).map(|_| r.rs() as u16).collect(); out.push((1000, GV::S(s))); }
            else { let n = r.rc(); r.rs(); let b = r.bytes(n as usize); out.push((1000, GV::S(decode_ansi(&b, cp)))); }
        } else if c == 2 { out.push((1002, GV::S(lit(if r.rc() != 0 { "}" } else { "{" })))); }
        else if c == 3 || c == 5 {
            let b = r.bytes(8);
            let mut h = String::new();
            for x in b { h.push_str(&format!("{:02x}", x)); }
            let t = h.trim_start_matches('0');
            let t = if t.is_empty() { "0" } else { t };
            out.push((1000 + c as i32, GV::S(lit(&t.to_uppercase()))));
        } else if c == 4 { let n = r.rc(); let b = r.bytes(n as usize); if bin { let h: String = b.iter().map(|q| format!("{:02X}", q)).collect(); out.push((1004, GV::S(lit(&h)))); } }
        else if (10..=13).contains(&c) {
            let x = r.rd(); let y = r.rd(); let z = r.rd();
            out.push((1000 + c as i32, GV::N(x))); out.push((1010 + c as i32, GV::N(y))); out.push((1020 + c as i32, GV::N(z)));
        } else if (40..=42).contains(&c) { out.push((1000 + c as i32, GV::N(r.rd()))); }
        else if c == 70 { out.push((1070, GV::N(r.rs_s() as f64))); }
        else if c == 71 { out.push((1071, GV::N(r.rl_s() as f64))); }
        else if c == 1 { if ver >= R2007 { let n = r.rs(); r.bytes(n as usize * 2); } else { let n = r.rc(); r.rs(); r.bytes(n as usize); } }
        else { break; }
    }
    out
}

/* ---------- biến hệ thống (phần Header) ---------- */
pub enum HVal { N(f64), P(f64, f64), S(Str), U(Box<Ucs>) }
/// Hệ toạ độ người dùng hiện hành: gốc, trục X, trục Y, handle của tên, hướng chuẩn
pub struct Ucs { p: [[f64; 3]; 3], name: f64, v: i32 }
fn read_header(sec: &[u8], ver: u32) -> Vec<(&'static str, HVal)> {
    let days = |d: i32, ms: i32| d as f64 + ms as f64 / 864e5;
    let mut v: Vec<(&'static str, HVal)> = Vec::new();
    let mut r = Bits::new(sec, 16, ver);
    let mut hr_own: Option<Bits> = None;
    if ver >= R2007 {
        r.rl();
        let hs = ver >= R2010 && crate::rl(sec, 20) == 0;
        if hs { r.rl(); }
        let bitsize = r.rl() as i64;
        let end = bitsize + if hs { 192 } else { 160 };
        r.set_ss(sec, end);
        let mut h = Bits::new(sec, 0, ver);
        h.pos = end;
        hr_own = Some(h);
    } else { r.rl(); }
    macro_rules! KN { ($m:ident $($k:literal)+) => {{ $( v.push(($k, HVal::N($m!() as f64))); )+ }}; } // đọc và giữ nguyên các biến theo thứ tự
    macro_rules! H { () => {{ match hr_own.as_mut() { Some(h) => h.h().1, None => r.h().1 } }}; }
    macro_rules! B { () => { r.b() }; }
    macro_rules! BS { () => { r.bs() }; }
    macro_rules! BL { () => { r.bl() }; }
    macro_rules! BD { () => { r.bd() }; }
    macro_rules! T { () => { r.t() }; }
    if ver >= R2013 { r.bll(); }
    BD!(); BD!(); BD!(); BD!(); T!(); T!(); T!(); T!(); BL!(); BL!();
    if ver <= R14 { BS!(); }
    if ver < R2004 { H!(); }
    B!(); B!(); if ver <= R14 { B!(); } KN!(B "PLINEGEN" "ORTHOMODE" "REGENMODE" "FILLMODE" "QTEXTMODE" "PSLTSCALE" "LIMCHECK"); if ver <= R14 { B!(); } if ver >= R2004 { B!(); }
    B!(); KN!(B "SKPOLY" "ANGDIR"); v.push(("SPLFRAME", HVal::N(B!() as f64))); if ver <= R14 { B!(); B!(); }
    v.push(("MIRRTEXT", HVal::N(B!() as f64))); B!(); if ver <= R14 { B!(); }
    v.push(("TILEMODE", HVal::N(B!() as f64))); B!(); KN!(B "VISRETAIN"); if ver <= R14 { B!(); }
    KN!(B "DISPSILH"); B!(); BS!(); if ver <= R14 { BS!(); }
    BS!(); KN!(BS "LUNITS" "LUPREC" "AUNITS" "AUPREC"); if ver <= R14 { BS!(); }
    v.push(("ATTMODE", HVal::N(BS!() as f64))); if ver <= R14 { BS!(); }
    KN!(BS "PDMODE"); if ver <= R14 { BS!(); }
    if ver >= R2004 { BL!(); BL!(); BL!(); }
    KN!(BS "USERI1" "USERI2" "USERI3" "USERI4" "USERI5");
    KN!(BS "SPLINESEGS" "SURFU" "SURFV" "SURFTYPE" "SURFTAB1" "SURFTAB2" "SPLINETYPE" "SHADEDGE" "SHADEDIF" "UNITMODE" "MAXACTVP" "ISOLINES" "CMLJUST"); BS!();
    v.push(("LTSCALE", HVal::N(BD!()))); v.push(("TEXTSIZE", HVal::N(BD!())));
    KN!(BD "TRACEWID" "SKETCHINC" "FILLETRAD" "THICKNESS"); v.push(("ANGBASE", HVal::N(BD!().to_degrees()))); KN!(BD "PDSIZE" "PLINEWID");
    KN!(BD "USERR1" "USERR2" "USERR3" "USERR4" "USERR5");
    KN!(BD "CHAMFERA" "CHAMFERB" "CHAMFERC" "CHAMFERD" "FACETRES" "CMLSCALE" "CELTSCALE");
    T!();
    let (d, ms) = (BL!(), BL!()); v.push(("TDUCREATE", HVal::N(days(d, ms)))); BL!(); BL!(); if ver >= R2004 { BL!(); BL!(); BL!(); }
    let (d, ms) = (BL!(), BL!()); v.push(("TDINDWG", HVal::N(days(d, ms)))); BL!(); BL!();
    { let c = r.cmc(); v.push(("CECOLOR", HVal::N(gn(&c, K::idx).unwrap_or(256.0)))); if let Some(t) = gn(&c, K::tc) { v.push(("CECOLOR#", HVal::N(t))); } } // màu hiện hành; màu thật
    r.h();
    v.push(("CLAYER", HVal::N(H!()))); v.push(("TEXTSTYLE", HVal::N(H!()))); v.push(("CELTYPE", HVal::N(H!()))); if ver >= R2007 { H!(); } v.push(("DIMSTYLE", HVal::N(H!()))); H!();
    if ver >= R2000 { BD!(); }
    r.bd3(); r.bd3(); r.bd3(); r.rd2(); let pm = r.rd2(); v.push(("PLIMMAX", HVal::P(pm[0], pm[1]))); BD!(); let p = [r.bd3(), r.bd3(), r.bd3()]; let nm = H!(); let mut ov = 0;
    if ver >= R2000 { H!(); ov = BS!(); H!(); for _ in 0..6 { r.bd3(); } }
    v.push(("PUCS", HVal::U(Box::new(Ucs { p, name: nm, v: ov }))));
    let ib = r.bd3(); v.push(("INSBASE", HVal::P(ib[0], ib[1]))); r.bd3(); r.bd3(); for k in ["LIMMIN", "LIMMAX"] { let q = r.rd2(); v.push((k, HVal::P(q[0], q[1]))); } KN!(BD "ELEVATION"); let p = [r.bd3(), r.bd3(), r.bd3()]; let nm = H!(); let mut ov = 0;
    if ver >= R2000 { H!(); ov = BS!(); H!(); for _ in 0..6 { r.bd3(); } v.push(("DIMPOST", HVal::S(r.t()))); T!(); }
    v.push(("UCS", HVal::U(Box::new(Ucs { p, name: nm, v: ov }))));
    if ver <= R14 {
        for _ in 0..11 { B!(); }
        r.rc(); r.rc(); B!(); B!(); r.rc(); r.rc(); r.rc(); B!(); r.rc(); r.rc(); r.rc(); r.rc(); BS!(); BS!();
        v.push(("DIMDEC", HVal::N(BS!() as f64))); BS!(); BS!(); BS!(); H!();
    }
    v.push(("DIMSCALE", HVal::N(BD!()))); v.push(("DIMASZ", HVal::N(BD!()))); KN!(BD "DIMEXO"); BD!(); KN!(BD "DIMEXE" "DIMRND" "DIMDLE"); BD!(); BD!();
    macro_rules! KC { ($($k:literal)*) => { $( { let c = r.cmc(); v.push(($k, HVal::N(crate::gnum_obj(&c)))); } )* } } macro_rules! KB { ($($k:literal)*) => { $( v.push(($k, HVal::N(B!() as f64))); )* } }
    if ver >= R2007 { BD!(); BD!(); KN!(BS "DIMTFILL"); KC!("DIMTFILLCLR"); }
    if ver >= R2000 { B!(); B!(); KB!("DIMTIH" "DIMTOH" "DIMSE1" "DIMSE2"); KN!(BS "DIMTAD"); BS!(); BS!(); }
    if ver >= R2007 { BS!(); }
    v.push(("DIMTXT", HVal::N(BD!()))); BD!(); v.push(("DIMTSZ", HVal::N(BD!()))); BD!(); KN!(BD "DIMLFAC"); BD!(); KN!(BD "DIMTFAC" "DIMGAP");
    if ver <= R14 { T!(); T!(); T!(); T!(); T!(); }
    if ver >= R2000 { BD!(); B!(); BS!(); KB!("DIMTOFL" "DIMSAH" "DIMTIX" "DIMSOXD"); }
    KC!("DIMCLRD" "DIMCLRE" "DIMCLRT");
    if ver >= R2000 {
        KN!(BS "DIMADEC" "DIMDEC" "DIMTDEC"); for _ in 0..6 { BS!(); } KN!(BS "DIMTMOVE" "DIMJUST"); KB!("DIMSD1" "DIMSD2"); for _ in 0..4 { BS!(); } B!(); KN!(BS "DIMATFIT");
        if ver >= R2007 { B!(); } if ver >= R2010 { B!(); BD!(); T!(); BD!(); T!(); }
        H!(); H!(); for k in ["DIMBLK", "DIMBLK1", "DIMBLK2"] { v.push((k, HVal::N(H!()))); } // khối mũi tên hiện hành
        if ver >= R2004 { // tới XCLIPFRAME
            if ver >= R2007 { H!(); H!(); H!(); } BS!(); BS!(); for _ in 0..12 { H!(); } BS!(); BS!(); v.push(("HYPERLINKBASE", HVal::S(r.t()))); T!(); for _ in 0..5 { H!(); } if ver >= R2007 { H!(); } if ver >= R2013 { H!(); }
            let fl = BL!(); v.push(("PSTYLEMODE", HVal::N(if fl & 0x2000 != 0 { 1.0 } else { 0.0 }))); v.push(("CELWEIGHT", HVal::N(crate::lw_of(fl & 31) as f64))); v.push(("ENDCAPS", HVal::N((fl >> 5 & 3) as f64))); v.push(("JOINSTYLE", HVal::N((fl >> 7 & 3) as f64))); v.push(("LWDISPLAY", HVal::N(if fl & 0x200 != 0 { 0.0 } else { 1.0 }))); v.push(("INSUNITS", HVal::N(BS!() as f64))); let pt = BS!(); v.push(("CEPSNTYPE", HVal::N(pt as f64))); if pt == 3 { v.push(("CEPSNID", HVal::N(H!()))); } T!(); T!(); v.push(("SORTENTS", HVal::N(r.rc() as f64))); r.rc(); v.push(("HIDETEXT", HVal::N(r.rc() as f64))); v.push(("XCLIPFRAME", HVal::N(r.rc() as f64))); v.push(("DIMASSOC", HVal::N(r.rc() as f64))); r.rc(); BS!(); BS!(); r.rc(); r.rc(); v.push(("PROJECTNAME", HVal::S(r.t())));
        } else { BS!(); BS!(); for _ in 0..13 { H!(); } BS!(); BS!(); v.push(("HYPERLINKBASE", HVal::S(r.t()))); T!(); for _ in 0..3 { H!(); } let fl = BL!(); v.push(("PSTYLEMODE", HVal::N(if fl & 0x2000 != 0 { 1.0 } else { 0.0 }))); v.push(("CELWEIGHT", HVal::N(crate::lw_of(fl & 31) as f64))); v.push(("ENDCAPS", HVal::N((fl >> 5 & 3) as f64))); v.push(("JOINSTYLE", HVal::N((fl >> 7 & 3) as f64))); v.push(("LWDISPLAY", HVal::N(if fl & 0x200 != 0 { 0.0 } else { 1.0 }))); v.push(("INSUNITS", HVal::N(BS!() as f64))); let pt = BS!(); v.push(("CEPSNTYPE", HVal::N(pt as f64))); if pt == 3 { v.push(("CEPSNID", HVal::N(H!()))); } }
    }
    v
}

/* ---------- ghép ---------- */
struct X<'a> {
    objs: &'a [(f64, Obj)],
    vids: &'a HashMap<u64, Vec<f64>>,
    kids: &'a HashMap<Option<u64>, Vec<usize>>,
    layer_name: &'a HashMap<u64, U16>,
    dbc: &'a HashMap<u64, f64>,
    lt_name: &'a HashMap<u64, U16>,
    st_name: &'a HashMap<u64, U16>,
    blk_name: &'a HashMap<u64, U16>,
    app_name: &'a HashMap<u64, U16>,
    /// MLINESTYLE (handle) → mã nhóm ghép vào cuối MLINE
    mls: &'a HashMap<u64, G>,
    /// INSERT của khối động (handle → từ điển mở rộng): ghi 102 {ACAD_XDICTIONARY / 360 như DXF
    dynx: &'a HashMap<u64, f64>,
    /// vật liệu không phải mặc định
    mats: &'a crate::fx::HashSet<u64>,
    ver: u32,
    cp: u32,
    paper: bool,
}
/// bộ đếm "kiểu (lỗi đọc)" theo thứ tự xuất hiện
pub struct Unsup { pub list: Vec<(String, f64)> }
impl Unsup { fn add(&mut self, k: String) { if let Some(e) = self.list.iter_mut().find(|e| e.0 == k) { e.1 += 1.0; } else { self.list.push((k, 1.0)); } } }

fn to_rec(oi: usize, x: &X, uns: &mut Unsup) -> Option<Rec> {
    let o = &x.objs[oi].1;
    let otype = gtype(o);
    if truthy(gv(o, K::err)) { uns.add(format!("{} (lỗi đọc)", otype)); return None; }
    let mut g: G = Vec::with_capacity(16);
    macro_rules! P { ($c:expr, $p:expr) => {{ let (px, py) = $p; g.push(($c, GV::N(px))); g.push(($c + 10, GV::N(py))); }}; }
    let deg = |a: f64| a * R2D;
    let handle = x.objs[oi].0;
    g.push((5, GV::S(hex(handle))));
    if let Some(xd) = x.dynx.get(&hk(handle)) { g.push((102, GV::S(lit("{ACAD_XDICTIONARY")))); g.push((360, GV::S(hex(*xd)))); g.push((102, GV::S(lit("}")))); }
    let ln = gn(o, K::layerH).and_then(|h| x.layer_name.get(&hk(h))).cloned().unwrap_or_else(|| lit("0"));
    g.push((8, GV::I(ln)));
    // màu
    let (mut ci, mut tc) = (256.0f64, None::<f64>);
    if let Some(c) = gobj(o, K::color) {
        ci = gnum(c, K::idx);
        // màu sổ màu: RGB lấy từ đối tượng DBCOLOR
        let rgb = gn(c, K::rgb).or_else(|| gn(o, K::colorH).and_then(|h| x.dbc.get(&hk(h)).cloned()));
        if let Some(rgb) = rgb {
            let rgb = rgb as u32; let hi = rgb >> 24;
            if hi == 0xc2 { tc = Some((rgb & 0xffffff) as f64); } else if hi == 0xc3 { ci = (rgb & 0xff) as f64; } else if hi == 0xc1 { ci = 256.0; } else if hi == 0xc0 { ci = 0.0; }
        }
    }
    if ci != 256.0 { g.push((62, GV::N(ci))); }
    if let Some(t) = tc { g.push((420, GV::N(t))); }
    if let Some(a) = gobj(o, K::color).and_then(|c| gn(c, K::alpha)) { if a > 0.0 { g.push((440, GV::N(a))); } } // độ trong suốt
    let lt_of = |h: Option<f64>| -> U16 { h.and_then(|h| x.lt_name.get(&hk(h))).filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| lit("BYLAYER")) };
    if x.ver <= R14 {
        if !truthy(gv(o, K::bylt)) && gn(o, K::ltH).is_some() { g.push((6, GV::I(lt_of(gn(o, K::ltH))))); }
    } else {
        let ltf = gn(o, K::ltf);
        if ltf == Some(1.0) { g.push((6, GV::I(lit("BYBLOCK")))); }
        else if ltf == Some(2.0) { g.push((6, GV::I(lit("CONTINUOUS")))); }
        else if ltf == Some(3.0) { g.push((6, GV::I(lt_of(gn(o, K::ltH))))); }
    }
    if let Some(lw) = gn(o, K::lw) { let w = lw_of(lw as i32); if w >= 0 { g.push((370, GV::N(w as f64))); } }
    if let Some(h) = gn(o, K::matH) { if x.mats.contains(&hk(h)) { g.push((347, GV::S(hex(h)))); } } // vật liệu riêng
    match gn(o, K::psf) { Some(f) if f == 1.0 || f == 2.0 => g.push((380, GV::N(3.0 - f))), Some(f) if f == 3.0 => if let Some(h) = gn(o, K::psH) { g.push((390, GV::S(hex(h)))); }, _ => {} } // kiểu nét in theo tên
    if let Some(lts) = gn(o, K::lts) { if (lts - 1.0).abs() > 1e-12 { g.push((48, GV::N(lts))); } }
    if i32of(gnum(o, K::invis)) & 1 != 0 { g.push((60, GV::N(1.0))); }
    if x.paper { g.push((67, GV::N(1.0))); }
    macro_rules! ez { () => {{ if let Some(e) = gv(o, K::ex) { let z = ptz(e); if z < 0.0 { g.push((230, GV::N(z))); } } }}; }
    // mặt phẳng nghiêng: ghi đủ véc-tơ pháp tuyến
    macro_rules! ezt { () => {{ if let Some(Val::P3(a, b, c)) = gv(o, K::ex) { if a.abs() > 1e-9 || b.abs() > 1e-9 { g.push((210, GV::N(*a))); g.push((220, GV::N(*b))); g.push((230, GV::N(*c))); } else if *c < 0.0 { g.push((230, GV::N(*c))); } } }}; }
    let mut rec = Rec { ty: "", tys: Some(otype.to_string()), g: Vec::new(), attribs: None, vertices: None };
    let txt = |k: K| -> U16 { match gstr(o, k) { Some(s) => s16(s, x.cp), None => Vec::new() } };
    let orz = |k: K, d: f64| -> f64 { match gn(o, k) { Some(v) if tn(v) => v, _ => d } };
    let pts = |k: K| -> Vec<(f64, f64)> { garr(o, k).map(|a| a.iter().map(pt).collect()).unwrap_or_default() };
    // cao độ khác 0 (mặt cắt trước/sau của XCLIP): 30 (LINE: 30, 31), đa tuyến và chữ: 38
    let zof = |k: K| -> Option<f64> { match gv(o, k) { Some(Val::P3(_, _, z)) if z.is_finite() && z.abs() > 1e-9 => Some(*z), _ => None } };
    match otype {
        "LINE" => { if let Some(z) = zof(K::p1) { g.push((30, GV::N(z))); } if let Some(z) = zof(K::p2) { g.push((31, GV::N(z))); } }
        "CIRCLE" | "ARC" | "ELLIPSE" => { if let Some(z) = zof(K::c) { g.push((30, GV::N(z))); } }
        "XLINE" | "RAY" => { if let Some(z) = zof(K::p1) { g.push((30, GV::N(z))); } }
        "POINT" => { if let Some(z) = zof(K::p) { g.push((30, GV::N(z))); } }
        "HATCH" | "SOLID" | "TRACE" => { if let Some(z) = gn(o, K::elev) { if z.is_finite() && z.abs() > 1e-9 { g.push((30, GV::N(z))); } } }
        "SPLINE" | "LEADER" => { // thấp nhất, cao nhất của các điểm
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
            for k in [K::ctrl, K::fit, K::pts] { for p in garr(o, k).map(|a| a.as_slice()).unwrap_or(&[]) { let z = ptz(p); if z.is_finite() { lo = lo.min(z); hi = hi.max(z); } } }
            if hi > lo && hi - lo > 1e-9 { // nghiêng theo Z: cao độ từng điểm (30: đỉnh điều khiển / đỉnh, 31: điểm đi qua)
                let c = garr(o, K::ctrl).filter(|a| !a.is_empty()); let (code, l) = match c { Some(a) => (30, Some(a)), None => match garr(o, K::pts) { Some(a) => (30, Some(a)), None => (31, garr(o, K::fit)) } };
                for p in l.map(|a| a.as_slice()).unwrap_or(&[]) { g.push((code, GV::N(ptz(p)))); }
            } else if hi >= lo && (lo.abs() > 1e-9 || hi.abs() > 1e-9) { g.push((30, GV::N(lo))); g.push((30, GV::N(hi))); }
        }
        t if t.starts_with("DIMENSION") => { if let Some(z) = zof(K::p10) { g.push((30, GV::N(z))); } }
        "MTEXT" | "INSERT" | "MINSERT" | "ACAD_TABLE" | "TOLERANCE" => { if let Some(z) = zof(K::ip) { g.push((30, GV::N(z))); } if otype == "MTEXT" { if let Some(z) = zof(K::xdir) { g.push((31, GV::N(z))); } } }
        "POLYLINE_2D" => { if let Some(z) = gn(o, K::elev) { if z.is_finite() && z.abs() > 1e-9 { g.push((30, GV::N(z))); } } }
        "LWPOLYLINE" | "TEXT" | "ATTRIB" | "ATTDEF" => { if let Some(z) = gn(o, K::elev) { if z.is_finite() && z.abs() > 1e-9 { g.push((38, GV::N(z))); } } }
        _ => {}
    }
    match otype {
        "XLINE" | "RAY" | "LINE" => { P!(10, gpt(o, K::p1).unwrap_or((f64::NAN, f64::NAN))); P!(11, gpt(o, K::p2).unwrap_or((f64::NAN, f64::NAN))); }
        "CIRCLE" => { P!(10, gpt(o, K::c).unwrap()); g.push((40, GV::N(gnum(o, K::r)))); ezt!(); }
        "ARC" => { P!(10, gpt(o, K::c).unwrap()); g.push((40, GV::N(gnum(o, K::r)))); g.push((50, GV::N(deg(gnum(o, K::a1))))); g.push((51, GV::N(deg(gnum(o, K::a2))))); ezt!(); }
        "POINT" => { P!(10, gpt(o, K::p).unwrap()); }
        "SOLID" | "TRACE" => { for (i, p) in pts(K::pts).into_iter().enumerate() { P!(10 + i as i32, p); } ezt!(); }
        "3DFACE" => { for (i, p) in garr(o, K::pts).map(|a| a.as_slice()).unwrap_or(&[]).iter().enumerate() { let z = ptz(p); if z.is_finite() && z != 0.0 { g.push((30 + i as i32, GV::N(z))); } } for (i, p) in pts(K::pts).into_iter().enumerate() { P!(10 + i as i32, p); } }
        "ELLIPSE" => {
            P!(10, gpt(o, K::c).unwrap()); P!(11, gpt(o, K::maj).unwrap());
            g.push((40, GV::N(gnum(o, K::ratio)))); g.push((41, GV::N(gnum(o, K::t1)))); g.push((42, GV::N(gnum(o, K::t2)))); if let Some(z) = zof(K::maj) { g.push((31, GV::N(z))); } ezt!();
        }
        "LWPOLYLINE" => {
            g.push((70, GV::N(if truthy(gv(o, K::closed)) { 1.0 } else { 0.0 } + if truthy(gv(o, K::plgen)) { 128.0 } else { 0.0 })));
            if let Some(cw) = gn(o, K::cw) { if tn(cw) { g.push((43, GV::N(cw))); } }
            let bl: Vec<f64> = garr(o, K::bulge).map(|a| a.iter().map(|v| if let Val::N(x) = v { *x } else { 0.0 }).collect()).unwrap_or_default();
            let ws: Vec<f64> = garr(o, K::w).map(|a| a.iter().map(|v| if let Val::N(x) = v { *x } else { 0.0 }).collect()).unwrap_or_default();
            for (i, p) in pts(K::pts).into_iter().enumerate() { P!(10, p); if let (Some(&s), Some(&e)) = (ws.get(2 * i), ws.get(2 * i + 1)) { if tn(s) || tn(e) { g.push((40, GV::N(s))); g.push((41, GV::N(e))); } } if let Some(&b) = bl.get(i) { if tn(b) { g.push((42, GV::N(b))); } } if let Some(Val::N(q)) = garr(o, K::vid).and_then(|a| a.get(i)) { g.push((91, GV::N(*q))); } else if let Some(&q) = x.vids.get(&hk(handle)).and_then(|a| a.get(i)) { g.push((91, GV::N(q))); } }
            ezt!();
        }
        "SPLINE" => {
            let mut fl = 8i32; if truthy(gv(o, K::closed)) { fl |= 1; } if truthy(gv(o, K::periodic)) { fl |= 2; } if truthy(gv(o, K::rational)) { fl |= 4; }
            g.push((70, GV::N(fl as f64))); g.push((71, GV::N(gnum(o, K::deg))));
            if let Some(fit) = garr(o, K::fit) {
                // chỉ lưu điểm đi qua: dựng nút, đỉnh điều khiển như AutoCAD (fitc.rs)
                let kp = gn(o, K::kp).unwrap_or(0.0) as i32; if let Some((70, GV::N(v))) = g.iter_mut().find(|x| x.0 == 70) { *v = (fl | match kp { 0 => 32, 1 => 64, 2 => 128, _ => 0 }) as f64; } // cách chia tham số
                let q = |p: (f64, f64)| crate::geo::p(p.0, p.1); let t = [gpt(o, K::t0).map(q), gpt(o, K::t1).map(q)];
                for (c, t) in [12, 13].into_iter().zip(t) { if let Some(t) = t { if crate::fitc::len(t) > 1e-9 { P!(c, (t.x, t.y)); } } }
                let l: Vec<_> = fit.iter().map(|p| q(pt(p))).collect();
                if gnum(o, K::deg) == 3.0 { if let Some(((_, k, c), ..)) = crate::fitc::acad(&l, t[0], t[1], kp.clamp(0, 255) as u8, false) { for k in k { g.push((40, GV::N(k))); } for c in c { P!(10, (c.x, c.y)); } } }
                for p in l { P!(11, (p.x, p.y)); }
            } else {
                for v in garr(o, K::knots).map(|a| a.as_slice()).unwrap_or(&[]) { if let Val::N(k) = v { g.push((40, GV::N(*k))); } }
                let rat = truthy(gv(o, K::rational));
                let ws = garr(o, K::w);
                for (i, p) in garr(o, K::ctrl).map(|a| a.as_slice()).unwrap_or(&[]).iter().enumerate() {
                    P!(10, pt(p));
                    if rat { let w = ws.and_then(|a| a.get(i)).map(|v| if let Val::N(x) = v { *x } else { f64::NAN }).unwrap_or(f64::NAN); g.push((41, GV::N(w))); }
                }
            }
        }
        "TEXT" | "ATTRIB" | "ATTDEF" => {
            P!(10, gpt(o, K::ip).unwrap());
            if let Some(ap) = gpt(o, K::ap) { P!(11, ap); }
            g.push((40, GV::N(gnum(o, K::ht)))); g.push((1, GV::S(txt(K::text)))); g.push((50, GV::N(deg(orz(K::rot, 0.0)))));
            g.push((41, GV::N(gnum(o, K::wf)))); g.push((72, GV::N(gnum(o, K::ha))));
            if let Some(ob) = gn(o, K::obl).filter(|x| x.is_finite() && *x != 0.0) { g.push((51, GV::N(ob.to_degrees()))); }
            if let Some(ge) = gn(o, K::tgen).filter(|x| x.is_finite() && *x != 0.0) { g.push((71, GV::N(ge))); }
            g.push((if otype == "TEXT" { 73 } else { 74 }, GV::N(gnum(o, K::va)))); ezt!();
            if let Some(s) = gn(o, K::styleH).and_then(|h| x.st_name.get(&hk(h))) { g.push((7, GV::S(s.clone()))); }
            if otype != "TEXT" {
                g.push((2, GV::S(txt(K::tag)))); g.push((70, GV::N(orz(K::aflags, 0.0))));
                if otype == "ATTDEF" { g.push((3, GV::S(txt(K::prompt)))); }
                if let Some(ip) = gpt(o, K::mtIp) { // thuộc tính nhiều dòng (DWG 2018+): MTEXT nhúng như DXF
                    g.push((71, GV::N(gnum(o, K::multi)))); g.push((101, GV::S("Embedded Object".encode_utf16().collect())));
                    P!(10, ip); if let Some(xd) = gpt(o, K::xdir) { P!(11, xd); } for (c, k) in [(30, K::mtIp), (31, K::xdir)] { if let Some(z) = zof(k) { g.push((c, GV::N(z))); } }
                    g.push((40, GV::N(gnum(o, K::mtHt)))); g.push((41, GV::N(gnum(o, K::width)))); g.push((71, GV::N(orz(K::attach, 1.0)))); g.push((1, GV::S(txt(K::mtText))));
                }
            }
        }
        "MTEXT" => {
            P!(10, gpt(o, K::ip).unwrap()); P!(11, gpt(o, K::xdir).unwrap());
            g.push((40, GV::N(gnum(o, K::ht)))); g.push((41, GV::N(gnum(o, K::width)))); g.push((71, GV::N(orz(K::attach, 1.0)))); g.push((1, GV::S(txt(K::text)))); ezt!();
            if let Some(s) = gn(o, K::styleH).and_then(|h| x.st_name.get(&hk(h))) { g.push((7, GV::S(s.clone()))); }
            flat(o, &mut g);
        }
        "LEADER" => {
            for p in pts(K::pts) { P!(10, p); } flat(o, &mut g);
            if let Some(nm) = gn(o, K::dimstyleH).and_then(|h| x.st_name.get(&hk(h))) { g.push((3, GV::S(nm.clone()))); }
            if let Some(h) = gn(o, K::first).filter(|h| *h != 0.0) { g.push((340, GV::S(hex(h)))); }
        }
        "IMAGE" | "PDFUNDERLAY" => { flat(o, &mut g); if let Some(h) = gn(o, K::styleH) { g.push((340, GV::S(hex(h)))); } }
        "MULTILEADER" => flat_s(o, &mut g, x.cp),
        "MLINE" | "WIPEOUT" => { // mã nhóm phẳng đã dựng sẵn lúc đọc (như dwg.js)
            flat(o, &mut g);
            if otype == "MLINE" { if let Some(s) = gn(o, K::styleH).and_then(|h| x.mls.get(&hk(h))) { g.extend(s.iter().cloned()); } }
        }
        "REGION" | "OLE2FRAME" => { // như DXF: mã 310 (hex in hoa)
            if otype == "OLE2FRAME" { g.push((70, GV::N(gnum(o, K::flags)))); g.push((71, GV::N(gnum(o, K::status)))); }
            if let Some(Val::Bytes(b)) = gv(o, K::data) { const HX: &[u8; 16] = b"0123456789ABCDEF"; let mut s: U16 = Vec::with_capacity(b.len() * 2); for &c in b { s.push(HX[(c >> 4) as usize] as u16); s.push(HX[(c & 15) as usize] as u16); } g.push((310, GV::S(s))); }
        }
        "TOLERANCE" => { P!(10, gpt(o, K::ip).unwrap()); P!(11, gpt(o, K::xdir).unwrap()); g.push((1, GV::S(txt(K::text)))); ez!(); }
        "INSERT" | "MINSERT" | "ACAD_TABLE" => {
            rec.tys = None; rec.ty = "INSERT";
            let bn = gn(o, K::blockH).and_then(|h| x.blk_name.get(&hk(h))).cloned().unwrap_or_default();
            g.push((2, GV::I(bn))); P!(10, gpt(o, K::ip).unwrap());
            let sc = gv(o, K::sc).unwrap();
            let (sx, sy) = pt(sc);
            g.push((41, GV::N(sx))); g.push((42, GV::N(sy))); g.push((50, GV::N(deg(gnum(o, K::rot))))); ezt!();
            if otype == "MINSERT" { g.push((70, GV::N(gnum(o, K::cols)))); g.push((71, GV::N(gnum(o, K::rows)))); g.push((44, GV::N(gnum(o, K::cs)))); g.push((45, GV::N(gnum(o, K::rs)))); }
            let ats: Vec<usize> = x.kids.get(&Some(hk(handle))).map(|l| l.iter().cloned().filter(|&k| gtype(&x.objs[k].1) == "ATTRIB").collect()).unwrap_or_default();
            if !ats.is_empty() {
                g.push((66, GV::N(1.0)));
                let mut v = Vec::new();
                for a in ats { if let Some(r) = to_rec(a, x, uns) { v.push(r); } }
                rec.attribs = Some(v);
            }
        }
        "POLYLINE_2D" | "POLYLINE_3D" | "POLYLINE_PFACE" | "POLYLINE_MESH" => {
            rec.tys = None; rec.ty = "POLYLINE";
            g.push((66, GV::N(1.0))); g.push((70, GV::N(gnum(o, K::flags)))); if let Some(t) = gn(o, K::kp) { g.push((75, GV::N(t))); } ezt!();
            let mut vs = Vec::new();
            if let Some(l) = x.kids.get(&Some(hk(handle))) {
                for &k in l {
                    let v = &x.objs[k].1;
                    if !gtype(v).starts_with("VERTEX") { continue; }
                    let p = match gpt(v, K::p) { Some(p) => p, None => continue }; // mặt của lưới đa diện: không có toạ độ
                    let b = gn(v, K::bulge).filter(|b| tn(*b)).unwrap_or(0.0);
                    let f = gn(v, K::flags).filter(|f| tn(*f)).unwrap_or(0.0);
                    let mut q = vec![(10, GV::N(p.0)), (20, GV::N(p.1)), (42, GV::N(b)), (70, GV::N(f))]; if gtype(v) == "VERTEX_3D" { let z = gv(v, K::p).map(ptz).unwrap_or(0.0); if z.is_finite() && z != 0.0 { q.push((30, GV::N(z))); } }
                    if let Some([Val::N(s), Val::N(e)]) = garr(v, K::w).map(|a| a.as_slice()) { q.push((40, GV::N(*s))); q.push((41, GV::N(*e))); }
                    if let Some(t) = gn(v, K::ang) { q.push((50, GV::N(t.to_degrees()))); }
                    vs.push(q);
                }
            }
            rec.vertices = Some(vs);
        }
        "VIEWPORT" => {
            P!(10, gpt(o, K::c).unwrap()); g.push((40, GV::N(gnum(o, K::w)))); g.push((41, GV::N(gnum(o, K::ht))));
            if let Some(vc) = gpt(o, K::vc) {
                P!(12, vc); if let Some(t) = gpt(o, K::tgt) { if t.0 != 0.0 || t.1 != 0.0 { P!(17, t); } } g.push((45, GV::N(gnum(o, K::vh)))); g.push((51, GV::N(deg(orz(K::twist, 0.0))))); g.push((90, GV::N(i32of(gnum(o, K::status)) as f64)));
            }
            for v in garr(o, K::frz).map(|a| a.as_slice()).unwrap_or(&[]) { if let Val::N(h) = v { g.push((331, GV::S(hex(*h)))); } }
            if let Some(c) = gn(o, K::clip) { if tn(c) { g.push((340, GV::S(hex(c)))); } } if let Some(c) = gn(o, K::vsH) { if tn(c) { g.push((348, GV::S(hex(c)))); } }
            ucs_codes(o, &mut g);
        }
        "HATCH" => { hatch_rec(o, &mut g, deg, x.cp); ezt!(); }
        "BLOCK" | "ENDBLK" | "SEQEND" | "VERTEX_2D" | "VERTEX_3D" | "VERTEX_MESH" | "VERTEX_PFACE" | "VERTEX_PFACE_FACE" => return None,
        _ => {
            if let Some(dt) = gn(o, K::dt) {
                rec.tys = None; rec.ty = "DIMENSION";
                let bn = gn(o, K::blockH).and_then(|h| x.blk_name.get(&hk(h))).cloned().unwrap_or_default();
                g.push((2, GV::I(bn))); g.push((70, GV::N((i32of(dt) | 32 | i32of(orz(K::flags, 0.0))) as f64))); g.push((1, GV::S(txt(K::text))));
                if let Some(nm) = gn(o, K::dimstyleH).and_then(|h| x.st_name.get(&hk(h))) { g.push((3, GV::S(nm.clone()))); }
                for (k, kk) in [(10, K::p10), (11, K::tm), (12, K::p12), (13, K::p13), (14, K::p14), (15, K::p15), (16, K::p16)] {
                    if let Some(p) = gpt(o, kk) { P!(k, p); }
                }
                g.push((50, GV::N(deg(orz(K::rot, 0.0))))); g.push((53, GV::N(deg(orz(K::trot, 0.0))))); let ob = orz(K::obl, 0.0); if ob != 0.0 { g.push((52, GV::N(deg(ob)))); }
                if let Some(m) = gn(o, K::meas) { g.push((42, GV::N(m))); }
                if let Some(l) = gn(o, K::ll) { g.push((40, GV::N(l))); }
                ez!();
            }
        }
    }
    // XDATA (EED)
    if let Some(eed) = garr(o, K::eed) {
        for e in eed {
            let e = match e { Val::O(e) => e, _ => continue };
            let an = match gn(e, K::app).and_then(|h| x.app_name.get(&hk(h))) { Some(a) if !a.is_empty() => a.clone(), _ => continue };
            let data: &[u8] = match gv(e, K::data) { Some(Val::Bytes(b)) => b, _ => &[] };
            let mut pr = eed_pairs(data, x.ver, x.cp);
            let ds = if an == lit("ACAD") && x.ver <= R2000 { pr.iter().position(|q| matches!(&q.1, GV::S(s) if *s == lit("DSTYLE"))).filter(|&i| i > 0) } else { None };
            let tail = ds.map(|i| pr.split_off(i)); // DWG 2000: biến kích thước ghi đè nối sau màu, bề rộng nét
            if let Some(t) = tail { g.push((1001, GV::I(an.clone()))); g.extend(t); }
            if an == lit("ACAD") && x.ver <= R2000 && pr.len() >= 2 && pr[0].0 == 1000 {
                let s0 = match &pr[0].1 { GV::S(s) => s.clone(), _ => Vec::new() };
                if s0 == lit("RTLwPs") && pr[1].0 == 1070 && !g.iter().any(|q| q.0 == 370) {
                    let v = match pr[1].1 { GV::N(v) => v, _ => f64::NAN };
                    let w = lw_of(i32of(v) & 31);
                    if w >= 0 { g.push((370, GV::N(w as f64))); }
                    continue;
                }
                if s0 == lit("RTTcAl") {
                    if let Some(v) = pr.iter().find(|q| q.0 == 1071) { if let GV::N(v) = v.1 { let i = i32of(v) as u32; if i >> 24 == 0xc2 { g.push((420, GV::N((i & 0xffffff) as f64))); } } }
                    continue;
                }
            }
            g.push((1001, GV::I(an)));
            g.extend(pr);
        }
    }
    rec.g = g;
    Some(rec)
}

/// Mã nhóm phẳng (mã, giá trị, …) dựng sẵn lúc đọc → bản ghi
/// Mã nhóm phẳng có cả chữ (MULTILEADER, MLEADERSTYLE)
fn flat_s(o: &Obj, g: &mut G, cp: u32) { if let Some(a) = garr(o, K::g) { for c in a.chunks(2) { if let [Val::N(k), v] = c { g.push((*k as i32, match v { Val::N(x) => GV::N(*x), Val::S(s) => GV::S(s16(s, cp)), Val::L(s) => GV::S(lit(s)), _ => GV::N(0.0) })); } } } }
fn flat(o: &Obj, g: &mut G) { if let Some(a) = garr(o, K::g) { for c in a.chunks(2) { if let [Val::N(k), Val::N(v)] = c { if *k == 101.0 { g.push((101, GV::I(lit("Embedded Object")))); } else { g.push((*k as i32, GV::N(*v))); } } } } }

/// Các cặp [mã, giá trị] ở K::dv và handle UCS có tên (345): khung nhìn, khung nhìn đặt tên
fn ucs_codes(o: &Obj, g: &mut G) {
    if let Some(a) = garr(o, K::dv) { for c in a.chunks(2) { if let [Val::N(k), Val::N(x)] = c { g.push((*k as i32, GV::N(*x))); } } }
    if let Some(Val::N(h)) = garr(o, K::hs).and_then(|a| a.first()) { if *h != 0.0 && h.is_finite() { g.push((345, GV::S(hex(*h)))); } }
}
fn hatch_rec(o: &Obj, g: &mut G, deg: impl Fn(f64) -> f64, cp: u32) {
    macro_rules! P { ($c:expr, $p:expr) => {{ let (px, py) = $p; g.push(($c, GV::N(px))); g.push(($c + 10, GV::N(py))); }}; }
    let solid = truthy(gv(o, K::solid));
    let pat = match gstr(o, K::pat) { Some(s) if !matches!(s, Str::A(b) if b.is_empty()) && !matches!(s, Str::U(w) if w.is_empty()) => GV::S(s16(s, cp)), _ => GV::S(lit(if solid { "SOLID" } else { "ANSI31" })) };
    let paths: &[Val] = garr(o, K::paths).map(|a| a.as_slice()).unwrap_or(&[]);
    g.push((2, pat)); g.push((70, GV::N(if solid { 1.0 } else { 0.0 }))); g.push((71, GV::N(if truthy(gv(o, K::assoc)) { 1.0 } else { 0.0 }))); g.push((91, GV::N(paths.len() as f64)));
    for p in paths {
        let p = match p { Val::O(p) => p, _ => continue };
        g.push((92, GV::N(gnum(p, K::fl))));
        if let Some(pp) = garr(p, K::pts) {
            let bs: Vec<f64> = pp.iter().map(|q| match q { Val::O(q) => gnum(q, K::b), _ => f64::NAN }).collect();
            let hb = bs.iter().any(|b| tn(*b));
            g.push((72, GV::N(if hb { 1.0 } else { 0.0 }))); g.push((73, GV::N(if truthy(gv(p, K::closed)) { 1.0 } else { 0.0 }))); g.push((93, GV::N(pp.len() as f64)));
            for (q, b) in pp.iter().zip(bs) { P!(10, pt(q)); if hb { g.push((42, GV::N(b))); } }
        } else {
            let edges: &[Val] = garr(p, K::edges).map(|a| a.as_slice()).unwrap_or(&[]);
            g.push((93, GV::N(edges.len() as f64)));
            for e in edges {
                let e = match e { Val::O(e) => e, _ => continue };
                let t = gnum(e, K::t);
                g.push((72, GV::N(t)));
                let ccw = |e: &Obj| if truthy(gv(e, K::ccw)) { 1.0 } else { 0.0 };
                if t == 1.0 { P!(10, gpt(e, K::a).unwrap()); P!(11, gpt(e, K::b).unwrap()); }
                else if t == 2.0 { P!(10, gpt(e, K::c).unwrap()); g.push((40, GV::N(gnum(e, K::r)))); g.push((50, GV::N(deg(gnum(e, K::s))))); g.push((51, GV::N(deg(gnum(e, K::e))))); g.push((73, GV::N(ccw(e)))); }
                else if t == 3.0 { P!(10, gpt(e, K::c).unwrap()); P!(11, gpt(e, K::m).unwrap()); g.push((40, GV::N(gnum(e, K::ratio)))); g.push((50, GV::N(deg(gnum(e, K::s))))); g.push((51, GV::N(deg(gnum(e, K::e))))); g.push((73, GV::N(ccw(e)))); }
                else if t == 4.0 {
                    let knots: &[Val] = garr(e, K::knots).map(|a| a.as_slice()).unwrap_or(&[]);
                    let ctrl: &[Val] = garr(e, K::ctrl).map(|a| a.as_slice()).unwrap_or(&[]);
                    let rat = truthy(gv(e, K::rat));
                    g.push((94, GV::N(gnum(e, K::deg)))); g.push((73, GV::N(if rat { 1.0 } else { 0.0 }))); g.push((74, GV::N(if truthy(gv(e, K::per)) { 1.0 } else { 0.0 })));
                    g.push((95, GV::N(knots.len() as f64))); g.push((96, GV::N(ctrl.len() as f64)));
                    for k in knots { if let Val::N(k) = k { g.push((40, GV::N(*k))); } }
                    for q in ctrl { P!(10, pt(q)); if rat { let w = match q { Val::O(q) => gnum(q, K::w), _ => f64::NAN }; g.push((42, GV::N(w))); } }
                    if let Some(fit) = garr(e, K::fit) { if !fit.is_empty() { g.push((97, GV::N(fit.len() as f64))); for q in fit { P!(11, pt(q)); } } }
                }
            }
        }
        let src: &[Val] = garr(p, K::src).map(|a| a.as_slice()).unwrap_or(&[]);
        g.push((97, GV::N(src.len() as f64)));
        for h in src { if let Val::N(h) = h { g.push((330, GV::S(hex(*h)))); } }
    }
    g.push((75, GV::N(gnum(o, K::style)))); g.push((76, GV::N(gnum(o, K::ptype))));
    if !solid {
        let lines: &[Val] = garr(o, K::lines).map(|a| a.as_slice()).unwrap_or(&[]);
        let or = |k: K, d: f64| match gn(o, k) { Some(v) if tn(v) => v, _ => d };
        g.push((52, GV::N(deg(or(K::ang, 0.0))))); g.push((41, GV::N(or(K::scale, 1.0)))); g.push((77, GV::N(if truthy(gv(o, K::dbl)) { 1.0 } else { 0.0 }))); g.push((78, GV::N(lines.len() as f64)));
        for l in lines {
            let l = match l { Val::O(l) => l, _ => continue };
            let (ox, oy) = gpt(l, K::o).unwrap(); let (dx, dy) = gpt(l, K::d).unwrap();
            let dash: &[Val] = garr(l, K::dash).map(|a| a.as_slice()).unwrap_or(&[]);
            g.push((53, GV::N(deg(gnum(l, K::a))))); g.push((43, GV::N(ox))); g.push((44, GV::N(oy))); g.push((45, GV::N(dx))); g.push((46, GV::N(dy))); g.push((79, GV::N(dash.len() as f64)));
            for d in dash { if let Val::N(d) = d { g.push((49, GV::N(*d))); } }
        }
    }
    let seeds: &[Val] = garr(o, K::seeds).map(|a| a.as_slice()).unwrap_or(&[]);
    g.push((98, GV::N(seeds.len() as f64)));
    for q in seeds { P!(10, pt(q)); }
    if truthy(gv(o, K::grad)) {
        let cols: &[Val] = garr(o, K::gcols).map(|a| a.as_slice()).unwrap_or(&[]);
        let or0 = |k: K| match gn(o, k) { Some(v) if tn(v) => v, _ => 0.0 };
        g.push((450, GV::N(1.0))); g.push((451, GV::N(0.0))); g.push((452, GV::N(if truthy(gv(o, K::gone)) { 1.0 } else { 0.0 }))); g.push((453, GV::N(cols.len() as f64)));
        g.push((460, GV::N(or0(K::gang)))); g.push((461, GV::N(or0(K::gshift)))); g.push((462, GV::N(or0(K::gtint))));
        for c in cols {
            g.push((463, GV::N(0.0)));
            if let Val::O(c) = c { if let Some(t) = gn(c, K::tc) { g.push((421, GV::N(t))); } else { g.push((63, GV::N(gnum(c, K::idx)))); } }
        }
        let gname = match gstr(o, K::gname) { Some(s) => s16(s, cp), None => Vec::new() };
        g.push((470, GV::S(if gname.is_empty() { lit("LINEAR") } else { gname })));
    }
}

/* ---------- ghi băng ---------- */
fn w_g(out: &mut Out, g: &G) {
    out.u8(19); out.u32(g.len() as u32);
    for (c, v) in g {
        out.buf.extend_from_slice(&c.to_le_bytes());
        match v { GV::N(x) => { out.u8(6); out.f64(*x); } GV::S(s) => out.str16(s), GV::I(s) => out.istr(s) }
    }
}
struct DwgSink<'o> { out: &'o mut Out }
impl<'a> Sink<'a> for DwgSink<'_> {
    fn out(&mut self) -> &mut Out { self.out }
    fn name(&mut self, c: Cell<'a>) { match c { Cell::U(w) => self.out.istr(w), Cell::A(s) => self.out.istr(&lit(s)), Cell::N(_) => {} } }
    fn upper(&mut self, c: Cell<'a>) { if let Cell::U(w) = c { if w.iter().any(|c| !(32..97).contains(c)) { self.out.istr(&upper(w)); } else { self.out.istr(w); } } }
}
/// Đối tượng của mô hình / khối: loại Rust dựng được (ent.rs) thì ghi đối tượng hoàn chỉnh, còn lại ghi bản ghi
fn w_ents<'a>(out: &mut Out, l: &'a [Rec], b: &mut Option<Builder<'a>>, li: usize) {
    out.u8(3); out.u32(l.len() as u32);
    for (i, r) in l.iter().enumerate() {
        if let Some(b) = b {
            let it = |g: &'a G| g.iter().map(|(c, v)| (*c, match v { GV::N(x) => Cell::N(*x), GV::S(s) | GV::I(s) => Cell::U(s) }));
            let ats: Vec<_> = r.attribs.iter().flatten().map(|a| &a.g).chain(r.vertices.iter().flatten()).map(it).collect(); b.at = (li, i);
            if b.emit(r.tys.as_deref().unwrap_or(r.ty), it(&r.g), &ats, &mut DwgSink { out }) { continue; }
        }
        w_rec(out, r);
    }
}
/// Khối và mô hình cho dimg.rs
type Blk = (U16, (U16, (f64, f64), Vec<Rec>));
struct DSrc<'a> { blks: &'a [Blk], ents: &'a [Rec] }
impl<'a> DSrc<'a> { fn l(&self, l: usize) -> &'a [Rec] { self.blks.get(l).map_or(self.ents, |b| &b.1 .2) } }
impl<'a> Src<'a> for DSrc<'a> {
    fn lists(&self) -> usize { self.blks.len() + 1 }
    fn len(&self, l: usize) -> usize { self.l(l).len() }
    fn block(&self, l: usize) -> Option<(U16, U16, (f64, f64))> { self.blks.get(l).map(|b| (b.0.clone(), b.1 .0.clone(), b.1 .1)) }
    fn ty(&self, l: usize, i: usize) -> &'a str { let r = &self.l(l)[i]; r.tys.as_deref().unwrap_or(r.ty) }
    fn read(&self, l: usize, i: usize, g: &mut Vec<(i32, Cell<'a>)>) -> bool {
        let r = &self.l(l)[i]; g.extend(r.g.iter().map(|(c, v)| (*c, match v { GV::N(x) => Cell::N(*x), GV::S(s) | GV::I(s) => Cell::U(s) }))); r.vertices.is_none() && r.attribs.as_ref().is_none_or(|a| a.is_empty())
    }
}
fn w_rec(out: &mut Out, r: &Rec) {
    out.u8(1);
    out.key(K::type_);
    match &r.tys { Some(s) => out.istr(&lit(s)), None => out.istr(&lit(r.ty)) }
    out.key(K::g); w_g(out, &r.g);
    if let Some(a) = &r.attribs { out.key(K::attribs); out.u8(3); out.u32(a.len() as u32); for x2 in a { w_rec(out, x2); } }
    if let Some(vs) = &r.vertices {
        out.key(K::vertices); out.u8(3); out.u32(vs.len() as u32);
        for v in vs { out.u8(1); out.key(K::type_); out.istr(&lit("VERTEX")); out.key(K::g); w_g(out, v); out.u8(255); }
    }
    out.u8(255);
}

/// Ghép toàn bộ và ghi kết quả ra băng
/// Tên vật liệu (cặp đầu tiên của bản ghi)
fn gmat(o: &Obj, cp: u32) -> U16 { match garr(o, K::g).and_then(|a| a.get(1)) { Some(Val::S(s)) => s16(s, cp), _ => U16::new() } }
fn hname(k: &'static str) -> &'static str { crate::mat::DNAMES.with(|d| *d.borrow_mut().entry(k).or_insert_with(|| Box::leak(format!("${k}").into_boxed_str()))) }
fn ccode(c: i32) -> &'static str { match c { 70 => "70", 40 => "40", 50 => "50", 280 => "280", 290 => "290", 370 => "370", _ => "1" } }
pub fn assemble(objs: Vec<(f64, Obj)>, header: Option<&[u8]>, info: Option<&[u8]>, ver: u32, cp: u32, vs: &[u8], meas: Option<usize>, conv: bool, out: &mut Out) {
    let objs = std::mem::ManuallyDrop::new(objs); // phiên bản WebAssembly bị bỏ sau mỗi lần đọc: khỏi giải phóng từng giá trị
    let misc: Vec<&(f64, Obj)> = objs.iter().filter(|(_, o)| !matches!(gv(o, K::ent), Some(Val::B(true)))).collect(); // bảng, từ điển, khối động…: phần lớn các vòng quét chỉ cần những đối tượng này
    let mut idx: HashMap<u64, usize> = HashMap::with_capacity_and_hasher(objs.len(), Default::default());
    for (i, (h, _)) in objs.iter().enumerate() { idx.insert(hk(*h), i); }
    let get = |h: Option<f64>| -> Option<usize> { h.and_then(|h| idx.get(&hk(h)).cloned()) };
    let name_of = |o: &Obj| -> U16 { gstr(o, K::name).map(|s| s16(s, cp)).unwrap_or_default() };
    // bảng
    let mut app_name: HashMap<u64, U16> = HashMap::default();
    let mut ltypes: OMap<Vec<f64>> = OMap::new();
    let mut styles: OMap<Vec<f64>> = OMap::new(); // kiểu chữ: [hệ số rộng, cao cố định, góc nghiêng (rad)]
    let mut st_name: HashMap<u64, U16> = HashMap::default();
    for (h, o) in misc.iter().copied() {
        match gtype(o) {
            "APPID" => { app_name.insert(hk(*h), name_of(o)); }
            "DIMSTYLE" => { let nm = name_of(o); if !nm.is_empty() { st_name.insert(hk(*h), nm); } } // tên kiểu kích thước (mã 3 của DIMENSION)
            "STYLE" => {
                let nm = name_of(o);
                if !nm.is_empty() { st_name.insert(hk(*h), nm.clone()); styles.set(upper(&nm), vec![gnum(o, K::wf), gnum(o, K::ht), gnum(o, K::obl)]); }
            }
            "LTYPE" => {
                let nm = name_of(o);
                if !nm.is_empty() {
                    let nm = upper(&nm);
                    if nm != lit("BYLAYER") && nm != lit("BYBLOCK") && nm != lit("CONTINUOUS") {
                        let dash: Vec<f64> = garr(o, K::dash).map(|a| a.iter().map(|v| if let Val::N(x) = v { *x } else { 0.0 }).collect()).unwrap_or_default();
                        ltypes.set(nm, dash);
                    }
                }
            }
            _ => {}
        }
    }
    let mut lt_name: HashMap<u64, U16> = HashMap::default();
    let mut layer_name: HashMap<u64, U16> = HashMap::default();
    for (h, o) in misc.iter().copied() {
        match gtype(o) {
            "LAYER" => { let n = name_of(o); layer_name.insert(hk(*h), if n.is_empty() { lit("0") } else { n }); }
            "LTYPE" => { lt_name.insert(hk(*h), upper(&name_of(o))); }
            _ => {}
        }
    }
    // tên kiểu nét in: từ điển ACAD_PLOTSTYLENAME (handle → tên)
    let mut ps_names: Vec<(f64, U16)> = Vec::new();
    for (_, o) in misc.iter().copied() {
        if gtype(o) != "ACDBDICTIONARYWDFLT" { continue; }
        if let (Some(nm), Some(it)) = (garr(o, K::names), garr(o, K::items)) { for q in nm.iter().zip(it.iter()) { if let (Val::S(t), Val::N(x)) = q { ps_names.push((*x, s16(t, cp))); } } }
    }
    // lớp
    let mats: crate::fx::HashSet<u64> = misc.iter().copied().filter(|(_, o)| gtype(o) == "MATERIAL" && !crate::mat::MAT0.iter().any(|n| eq_ascii_ci(&gmat(o, cp), n))).map(|(h, _)| hk(*h)).collect();
    struct Layer { mat: f64, name: U16, color: Result<f64, U16>, lt: U16, lw: f64, on: bool, frozen: bool, locked: bool, plot: bool, h: U16, ov: Vec<(f64, U16, Result<f64, U16>)>, tr: Option<f64>, ps: U16 }
    let mut layers: Vec<Layer> = Vec::new();
    for (h, o) in misc.iter().copied() {
        if gtype(o) != "LAYER" { continue; }
        let (idxv, tc) = match gobj(o, K::color) { Some(c) => (gnum(c, K::idx), gn(c, K::tc)), None => (7.0, None) };
        let a = idxv.abs();
        let mut color: Result<f64, U16> = Ok(if tn(a) { a } else { 7.0 });
        let on = !matches!(gv(o, K::on), Some(Val::B(false))) && !(idxv < 0.0);
        if let Some(t) = tc { color = Err(lit(&format!("#{:06x}", t as u32))); }
        let ltn = match gn(o, K::ltH).and_then(|lh| get(Some(lh))) { Some(i) if gtype(&objs[i].1) == "LTYPE" => name_of(&objs[i].1), _ => Vec::new() };
        let lt = upper(&if ltn.is_empty() { lit("CONTINUOUS") } else { ltn });
        let lw = match gn(o, K::lw) { Some(w) if !(w < 0.0) => w / 100.0, _ => -3.0 };
        let n = name_of(o);
        // ghi đè theo khung nhìn (VP Color / Linetype / Lineweight / Transparency): từ điển mở rộng → XRECORD (335 khung nhìn, giá trị)
        let mut ov: Vec<(f64, U16, Result<f64, U16>)> = Vec::new();
        if let Some(di) = gn(o, K::xdic).and_then(|x| get(Some(x))).filter(|&i| gtype(&objs[i].1) == "DICTIONARY") {
            let d = &objs[di].1;
            if let (Some(ns), Some(its)) = (garr(d, K::names), garr(d, K::items)) {
                for (nv, iv) in ns.iter().zip(its.iter()) {
                    let (Val::S(ss), Val::N(ih)) = (nv, iv) else { continue };
                    let nm = s16(ss, cp);
                    let kind = if eq_ascii_ci(&nm, "ADSK_XREC_LAYER_COLOR_OVR") { 1.0 } else if eq_ascii_ci(&nm, "ADSK_XREC_LAYER_LINETYPE_OVR") { 2.0 } else if eq_ascii_ci(&nm, "ADSK_XREC_LAYER_LINEWT_OVR") { 3.0 } else if eq_ascii_ci(&nm, "ADSK_XREC_LAYER_ALPHA_OVR") { 4.0 } else { 0.0 };
                    if kind == 0.0 { continue; }
                    let Some(xi) = get(Some(*ih)).filter(|&i| gtype(&objs[i].1) == "XRECORD") else { continue };
                    let Some(Val::Bytes(bb)) = gv(&objs[xi].1, K::data) else { continue };
                    let mut vp: Option<f64> = None;
                    for (c, v) in xrec_pairs(bb, ver) {
                        if c == 335 { vp = Some(v); continue; }
                        let Some(vh) = vp else { continue };
                        let val: Option<Result<f64, U16>> = match (kind as i32, c) {
                            (1, 420) => { let u = (v as i64 as u32) as u32; match u >> 24 { 0xC3 => Some(Ok((u & 0xff) as f64)), 0xC2 => Some(Err(lit(&format!("#{:06x}", u & 0xffffff)))), _ => None } }
                            (2, 343) => lt_name.get(&hk(v)).filter(|s| !s.is_empty()).cloned().map(Err),
                            (3, 91) => Some(Ok(v / 100.0)),
                            (4, 440) => { let u = v as i64 as u32; if u >> 24 == 2 { Some(Ok(((1.0 - (u & 0xff) as f64 / 255.0) * 100.0).round())) } else { None } }
                            _ => None,
                        };
                        if let Some(val) = val { ov.push((kind, hex(vh), val)); }
                    }
                }
            }
        }
        // độ trong suốt: EED AcCmTransparency (1071 = 0x02000000 | độ đục)
        let mut ltr: Option<f64> = None;
        for e in garr(o, K::eed).map(|a| a.as_slice()).unwrap_or(&[]) {
            let Val::O(e) = e else { continue };
            if gn(e, K::app).and_then(|h| app_name.get(&hk(h))).map(|a| *a == lit("AcCmTransparency")) != Some(true) { continue; }
            if let Some(Val::Bytes(b)) = gv(e, K::data) { if let Some((_, GV::N(v))) = eed_pairs(b, ver, cp).into_iter().find(|q| q.0 == 1071) { let u = i32of(v) as u32; if u >> 24 == 2 { let t = ((1.0 - (u & 0xff) as f64 / 255.0) * 100.0).round().min(90.0); if t > 0.0 { ltr = Some(t); } } } }
        }
        layers.push(Layer { mat: gn(o, K::matH).filter(|h| mats.contains(&hk(*h))).unwrap_or(0.0),
            name: if n.is_empty() { lit("0") } else { n }, color, lt, lw, on,
            frozen: truthy(gv(o, K::frozen)), locked: truthy(gv(o, K::locked)), plot: !matches!(gv(o, K::plot), Some(Val::B(false))), h: hex(*h), ov, tr: ltr,
            ps: gn(o, K::psH).and_then(|h| ps_names.iter().find(|q| hk(q.0) == hk(h))).map(|q| q.1.clone()).unwrap_or_default(),
        });
    }
    // khối
    let blocks: Vec<usize> = (0..objs.len()).filter(|&i| gtype(&objs[i].1) == "BLOCK_HEADER").collect();
    let mut bname: HashMap<usize, U16> = blocks.iter().map(|&i| (i, name_of(&objs[i].1))).collect();
    let bc = (0..objs.len()).find(|&i| gtype(&objs[i].1) == "BLOCK_CONTROL");
    let pick = |k: K, re: &dyn Fn(&[u16]) -> bool| -> Option<f64> {
        if let Some(b) = bc { if let Some(h) = gn(&objs[b].1, k) { if get(Some(h)).is_some() { return Some(h); } } }
        blocks.iter().find(|&&i| re(&bname[&i])).map(|&i| objs[i].0)
    };
    let ms_h = pick(K::ms, &|s| s.len() == 12 && s[0] == b'*' as u16 && eq_ascii_ci(&s[1..], "model_space"));
    let ps_h = pick(K::ps, &|s| s.len() == 12 && s[0] == b'*' as u16 && eq_ascii_ci(&s[1..], "paper_space"));
    {
        let mut np = 0;
        let mut cnt: HashMap<u16, u32> = HashMap::default();
        let mut used: crate::fx::HashSet<U16> = blocks.iter().map(|i| upper(&bname[i])).collect();
        let mut sorted = blocks.clone();
        sorted.sort_by(|&a, &b| objs[a].0.partial_cmp(&objs[b].0).unwrap_or(std::cmp::Ordering::Equal));
        for b in sorted {
            let h = objs[b].0;
            let nm = bname[&b].clone();
            if Some(h) == ms_h { bname.insert(b, lit("*Model_Space")); }
            else if Some(h) == ps_h { bname.insert(b, lit("*Paper_Space")); }
            else if is_paper(&nm) {
                let x = loop { let x = lit(&format!("*Paper_Space{}", np)); np += 1; if !used.contains(&upper(&x)) { break x; } };
                used.insert(upper(&x)); bname.insert(b, x);
            } else if nm.len() == 2 && nm[0] == b'*' as u16 && (nm[1] as u8 as char).is_ascii_alphabetic() && nm[1] < 0x80 {
                let l = (nm[1] as u8).to_ascii_uppercase();
                let x = loop { let c = cnt.entry(l as u16).or_insert(0); *c += 1; let x = lit(&format!("*{}{}", l as char, c)); if !used.contains(&x) { break x; } };
                used.insert(x.clone()); bname.insert(b, x);
            }
        }
    }
    let blk_name: HashMap<u64, U16> = blocks.iter().map(|&i| (hk(objs[i].0), bname[&i].clone())).collect();
    let mut block_records: OMap<U16> = OMap::new();
    let mut block_reps: OMap<U16> = OMap::new();
    let mut true_names: OMap<U16> = OMap::new();
    let mut bunits: OMap<U16> = OMap::new(); // đơn vị của khối (R2007+)
    let mut xrefs: OMap<U16> = OMap::new(); // khối tham chiếu ngoài → "A|đường dẫn" (gắn) / "O|đường dẫn" (chồng)
    for &b in &blocks {
        let nmu = upper(&bname[&b]);
        let key = hex(objs[b].0);
        block_records.set(key, nmu.clone()); if let Some(x) = gn(&objs[b].1, K::bunits) { if x > 0.0 && x <= 24.0 { bunits.set(nmu.clone(), lit(&format!("{}", x as u32))); } }
        if let Some(Val::S(p)) = gv(&objs[b].1, K::xpath) { let off = truthy(gv(&objs[b].1, K::flags)); let mut v = lit(match (truthy(gv(&objs[b].1, K::overlaid)), off) { (true, false) => "O|", (true, true) => "o|", (false, false) => "A|", _ => "a|" }); /* chữ thường: đang gỡ tạm */ v.extend_from_slice(&s16(p, cp)); xrefs.set(nmu.clone(), v); }
        if let Some(eed) = garr(&objs[b].1, K::eed) {
            for e in eed {
                let e = match e { Val::O(e) => e, _ => continue };
                let data: &[u8] = match gv(e, K::data) { Some(Val::Bytes(b)) => b, _ => &[] };
                if gn(e, K::app).and_then(|h| app_name.get(&hk(h))).map(|a| *a == lit("AcDbDynamicBlockTrueName") || *a == lit("AcDbDynamicBlockTrueName2")) == Some(true) {
                    // DWG ≤ 2007: định nghĩa khối động lưu thành khối vô danh *U…, tên thật nằm ở EED
                    if nmu.first() == Some(&(b'*' as u16)) { if let Some(GV::S(s) | GV::I(s)) = eed_pairs(data, ver, cp).into_iter().find(|q| q.0 == 1000).map(|q| q.1) { true_names.set(nmu.clone(), s); } }
                    continue;
                }
                if gn(e, K::app).and_then(|h| app_name.get(&hk(h))).map(|a| *a == lit("AcDbBlockRepBTag")) != Some(true) { continue; }
                if let Some(p) = eed_pairs(data, ver, cp).into_iter().find(|q| q.0 == 1005) {
                    let v = match p.1 { GV::S(s) | GV::I(s) => upper(&s), GV::N(n) => lit(&format!("{}", n)) };
                    block_reps.set(nmu.clone(), v);
                }
            }
        }
    }
    // đối tượng của từng khối
    let mut owner_of: HashMap<u64, f64> = HashMap::default();
    for &b in &blocks { for v in garr(&objs[b].1, K::owned).map(|a| a.as_slice()).unwrap_or(&[]) { if let Val::N(h) = v { owner_of.insert(hk(*h), objs[b].0); } } }
    let mut kids: HashMap<Option<u64>, Vec<usize>> = HashMap::default();
    for (i, (h, o)) in objs.iter().enumerate() {
        if !matches!(gv(o, K::ent), Some(Val::B(true))) { continue; }
        let key = if let Some(&ob) = owner_of.get(&hk(*h)) { Some(Some(hk(ob))) }
            else if gn(o, K::mode) == Some(2.0) { Some(ms_h.map(hk)) }
            else if gn(o, K::mode) == Some(1.0) { Some(ps_h.map(hk)) }
            else { gn(o, K::owner).map(|w| Some(hk(w))) };
        if let Some(k) = key { kids.entry(k).or_default().push(i); }
    }
    for l in kids.values_mut() { l.sort_by(|&a, &b| objs[a].0.partial_cmp(&objs[b].0).unwrap_or(std::cmp::Ordering::Equal)); }
    let ordered = |bh: Option<usize>, list: &[usize]| -> Vec<usize> {
        if let Some(b) = bh {
            if let Some(ow) = garr(&objs[b].1, K::owned) {
                if !ow.is_empty() {
                    let set: crate::fx::HashSet<usize> = list.iter().cloned().collect();
                    let mut o2: Vec<usize> = ow.iter().filter_map(|v| if let Val::N(h) = v { idx.get(&hk(*h)).cloned() } else { None }).filter(|i| set.contains(i)).collect();
                    if !o2.is_empty() { if o2.len() < list.len() { let s2: crate::fx::HashSet<usize> = o2.iter().cloned().collect(); o2.extend(list.iter().cloned().filter(|i| !s2.contains(i))); } return o2; } // list còn có bản ghi BLOCK / ENDBLK, không nằm trong danh sách sở hữu
                }
            }
        }
        list.to_vec()
    };
    let empty: Vec<usize> = Vec::new();
    let msb = get(ms_h);
    let psb = get(ps_h);
    let mut uns = Unsup { list: Vec::new() };
    let mut dbc: HashMap<u64, f64> = HashMap::default();
    for (h, o) in misc.iter().copied() { if gtype(o) == "DBCOLOR" { if let Some(rgb) = gobj(o, K::cmc).and_then(|c| gn(c, K::rgb)) { dbc.insert(hk(*h), rgb); } } }
    // kiểu đường đôi → mã nhóm (như dwg.js toRec MLINE): dấu AcDbMlineStyle, tên, cờ, màu tô, số đường, từng đường: lệch, màu, nét
    let lt_ord: Vec<U16> = misc.iter().copied().find(|(_, o)| gtype(o) == "LTYPE_CONTROL").and_then(|(_, o)| garr(o, K::items)).map(|a| a.iter().filter_map(|v| if let Val::N(h) = v { lt_name.get(&hk(*h)).cloned() } else { None }).collect()).unwrap_or_default();
    let mut mls: HashMap<u64, G> = HashMap::default();
    for (h, o) in misc.iter().copied() {
        if gtype(o) != "MLINESTYLE" { continue; }
        let col = |c: Option<&Obj>, g: &mut G| { let i = c.and_then(|c| gn(c, K::idx)).unwrap_or(256.0); g.push((62, GV::N(i))); if let Some(t) = c.and_then(|c| gn(c, K::tc)) { g.push((420, GV::N(t))); } };
        let mut g: G = vec![(100, GV::I(lit("AcDbMlineStyle"))), (2, GV::S(name_of(o)))]; if let Some(s) = gstr(o, K::desc) { let t = s16(s, cp); if !t.is_empty() { g.push((3, GV::S(t))); } } for (c, k) in [(51, K::a1), (52, K::a2)] { if let Some(a) = gn(o, k) { if (a - std::f64::consts::FRAC_PI_2).abs() > 1e-12 { g.push((c, GV::N(a.to_degrees()))); } } }
        let fl = gn(o, K::flags).filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(0.0); g.push((70, GV::N(crate::ml_flags(fl as i64) as f64)));
        col(gobj(o, K::color), &mut g);
        let empty: Vec<Val> = Vec::new(); let els = garr(o, K::lines).unwrap_or(&empty); let hs = garr(o, K::hs);
        g.push((71, GV::N(els.len() as f64)));
        for (i, e) in els.iter().enumerate() {
            let e = if let Val::O(e) = e { e } else { continue };
            g.push((49, GV::N(gnum(e, K::o)))); col(gobj(e, K::color), &mut g);
            let lt = if let Some(hs) = hs { match hs.get(i) { Some(Val::N(lh)) => lt_name.get(&hk(*lh)).filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| lit("BYLAYER")), _ => lit("BYLAYER") } }
                     else { match gn(e, K::idx) { Some(v) if v == 32766.0 => lit("BYBLOCK"), Some(v) if v < 32766.0 && v >= 0.0 => lt_ord.get(v as usize).cloned().unwrap_or_else(|| lit("BYLAYER")), _ => lit("BYLAYER") } };
            g.push((6, GV::I(lt)));
        }
        mls.insert(hk(*h), g);
    }
    // Khối động: có đồ thị đánh giá → INSERT có từ điển mở rộng chứa AcDbBlockRepresentation
    let has_graph = misc.iter().copied().any(|(_, o)| matches!(gtype(o), "ACAD_EVALUATION_GRAPH" | "ACDBASSOC2DCONSTRAINTGROUP" | "ACDBASSOCVARIABLE" | "SPATIAL_FILTER")); // khối động hoặc ràng buộc hình học
    let mut dynx: HashMap<u64, f64> = HashMap::default();
    if has_graph {
        for (h, o) in objs.iter() {
            if gtype(o) != "INSERT" { continue; }
            let Some(xd) = gn(o, K::xdic) else { continue };
            let Some(di) = get(Some(xd)).filter(|&i| gtype(&objs[i].1) == "DICTIONARY") else { continue };
            if garr(&objs[di].1, K::names).map(|a| a.iter().any(|v| matches!(v, Val::S(t) if eq_ascii_ci(&s16(t, cp), "AcDbBlockRepresentation")))) == Some(true) { dynx.insert(hk(*h), xd); }
        }
    }
    // DWG ≤ 2007: mã đỉnh đa tuyến (ràng buộc hình học trỏ tới) cất ở từ điển mở rộng → XRECORD ACAD_XREC_ROUNDTRIP: 102 = VERTEXIDENTIFIER, 310 = [n + 1, mã…]
    let mut vids: HashMap<u64, Vec<f64>> = HashMap::default();
    if has_graph && ver < crate::R2010 {
        for (h, o) in objs.iter() {
            if gtype(o) != "LWPOLYLINE" { continue; }
            let Some(di) = gn(o, K::xdic).and_then(|x| get(Some(x))).filter(|&i| gtype(&objs[i].1) == "DICTIONARY") else { continue };
            let (Some(nm), Some(it)) = (garr(&objs[di].1, K::names), garr(&objs[di].1, K::items)) else { continue };
            for (a, b) in nm.iter().zip(it.iter()) {
                let (Val::S(t), Val::N(xh)) = (a, b) else { continue }; if !eq_ascii_ci(&s16(t, cp), "ACAD_XREC_ROUNDTRIP") { continue; }
                let Some(Val::Bytes(bb)) = get(Some(*xh)).and_then(|i| gv(&objs[i].1, K::data)) else { continue };
                let mut on = false; let mut hx = String::new();
                for (c, v) in xrec_g(bb, ver, cp) { if let GV::S(s) = v { if c == 102 { on = s == lit("VERTEXIDENTIFIER"); } else if c == 310 && on { hx.push_str(&String::from_utf16_lossy(&s)); } } }
                let by: Vec<u8> = (0..hx.len() / 2).filter_map(|i| u8::from_str_radix(&hx[i * 2..i * 2 + 2], 16).ok()).collect();
                let v: Vec<f64> = by.chunks_exact(4).skip(1).map(|q| i32::from_le_bytes([q[0], q[1], q[2], q[3]]) as f64).collect(); if !v.is_empty() { vids.insert(hk(*h), v); }
            }
        }
    }
    let mut xx = X { vids: &vids, objs: &objs, kids: &kids, layer_name: &layer_name, dbc: &dbc, lt_name: &lt_name, st_name: &st_name, blk_name: &blk_name, app_name: &app_name, mls: &mls, dynx: &dynx, mats: &mats, ver, cp, paper: false };
    let ms_l = ordered(msb, kids.get(&ms_h.map(hk)).unwrap_or(&empty));
    let mut ents: Vec<Rec> = Vec::new();
    for o in ms_l { if let Some(r) = to_rec(o, &xx, &mut uns) { ents.push(r); } }
    xx.paper = true;
    let mut vpn = 0.0;
    for o in ordered(psb, kids.get(&ps_h.map(hk)).unwrap_or(&empty)) {
        if let Some(mut r) = to_rec(o, &xx, &mut uns) {
            if r.ty == "VIEWPORT" || r.tys.as_deref() == Some("VIEWPORT") { vpn += 1.0; r.g.push((69, GV::N(vpn))); }
            ents.push(r);
        }
    }
    xx.paper = false;
    let mut blks: OMap<(U16, (f64, f64), Vec<Rec>)> = OMap::new();
    for &b in &blocks {
        let h = objs[b].0;
        if Some(h) == ms_h || Some(h) == ps_h { continue; }
        let nm = bname[&b].clone();
        let list = ordered(Some(b), kids.get(&Some(hk(h))).unwrap_or(&empty));
        let mut es = Vec::new();
        let mut vn = 0.0;
        for o in list {
            let t = gtype(&objs[o].1);
            if t == "BLOCK" || t == "ENDBLK" { continue; }
            if let Some(mut r) = to_rec(o, &xx, &mut uns) {
                if r.tys.as_deref() == Some("VIEWPORT") { vn += 1.0; r.g.push((69, GV::N(vn))); }
                es.push(r);
            }
        }
        let base = gv(&objs[b].1, K::base).map(pt).unwrap_or((0.0, 0.0));
        let key = upper(&nm);
        blks.set(key, (nm, base, es));
    }
    let mut layouts: Vec<(U16, f64, f64, f64, f64, U16, Vec<f64>, U16, Option<(Vec<U16>, Vec<f64>)>)> = Vec::new();
    for (_, o) in misc.iter().copied() {
        let named = gtype(o) == "PLOTSETTINGS"; if gtype(o) != "LAYOUT" && !named { continue; }
        // phần còn lại của thiết lập trang: 4 chuỗi rồi 7 số, sau cùng là in độ trong suốt (dữ liệu mở rộng; -1: không ghi)
        let plt = garr(o, K::plt).map(|a| {
            let ss: Vec<U16> = a.iter().take(4).map(|v| if let Val::S(t) = v { s16(t, cp) } else { Vec::new() }).collect(); let mut ns: Vec<f64> = a.iter().skip(4).map(|v| if let Val::N(x) = v { *x } else { 0.0 }).collect();
            let mut tr = -1.0; if let Some(eed) = garr(o, K::eed) { for e in eed {
                let Val::O(e) = e else { continue }; if gn(e, K::app).and_then(|h| app_name.get(&hk(h))).map(|a| *a == lit("PLOTTRANSPARENCY")) != Some(true) { continue; }
                if let Some(Val::Bytes(b)) = gv(e, K::data) { if let Some(GV::N(x)) = eed_pairs(b, ver, cp).into_iter().find(|q| q.0 == 1071).map(|q| q.1) { tr = x; } }
            } } ns.push(tr);
            let mut ss = ss; if let (true, Some(Val::N(h))) = (ss[3].is_empty(), garr(o, K::hs).and_then(|a| a.first())) { if let Some(i) = get(Some(*h)) { if gtype(&objs[i].1) == "VIEW" { ss[3] = name_of(&objs[i].1); } } } // từ 2004: khung nhìn là handle
            (ss, ns) });
        if named && plt.as_ref().map(|p| p.0[0].is_empty()).unwrap_or(true) { continue; } // bản nháp không tên của AutoCAD
        let br = garr(o, K::hs).and_then(|a| a.iter().find_map(|v| if let Val::N(h) = v { get(Some(*h)).filter(|&i| gtype(&objs[i].1) == "BLOCK_HEADER").map(|_| *h) } else { None }));
        let or0 = |k: K| match gn(o, k) { Some(v) if tn(v) => v, _ => 0.0 };
        let ps: Vec<f64> = garr(o, K::pset).map(|a| a.iter().map(|v| if let Val::N(x) = v { *x } else { 0.0 }).collect()).unwrap_or_default();
        layouts.push((if named { plt.as_ref().unwrap().0[0].clone() } else { name_of(o) }, if named { -1.0 } else { or0(K::tab) }, or0(K::pw), or0(K::ph), or0(K::prot), match br { Some(b) if tn(b) => hex(b), _ => Vec::new() }, ps, gstr(o, K::ctb).map(|s| s16(s, cp)).unwrap_or_default(), plt));
    }
    let hv = header.map(|h| read_header(h, ver));

    /* ---- ghi ---- */
    out.u8(1);
    out.key(K::layers); out.u8(3); out.u32(layers.len() as u32);
    for l in &layers {
        out.u8(1);
        out.key(K::name); out.istr(&l.name);
        out.key(K::color); match &l.color { Ok(n) => { out.u8(6); out.f64(*n); } Err(s) => out.str16(s) }
        out.key(K::lt); out.istr(&l.lt);
        out.key(K::lw); out.u8(6); out.f64(l.lw);
        out.key(K::on); out.u8(if l.on { 8 } else { 9 });
        out.key(K::frozen); out.u8(if l.frozen { 8 } else { 9 });
        out.key(K::locked); out.u8(if l.locked { 8 } else { 9 });
        out.key(K::plot); out.u8(if l.plot { 8 } else { 9 });
        out.key(K::_h); out.str16(&l.h);
        if let Some(t) = l.tr { out.key(K::tr); out.u8(6); out.f64(t); }
        if l.mat != 0.0 { out.key(K::mat); out.str16(&hex(l.mat)); }
        if !l.ps.is_empty() && !eq_ascii_ci(&l.ps, "Normal") { out.key(K::ps); out.str16(&l.ps); }
        if !l.ov.is_empty() { // [loại, handle khung nhìn, giá trị]…  loại: 1 màu, 2 kiểu đường, 3 độ dày, 4 độ trong suốt
            out.key(K::vpov); out.u8(3); out.u32(l.ov.len() as u32 * 3);
            for (k, vh, v) in &l.ov { out.u8(6); out.f64(*k); out.str16(vh); match v { Ok(n) => { out.u8(6); out.f64(*n); } Err(s) => out.str16(s) } }
        }
        out.u8(255);
    }
    let mut bld = if conv { Some(Builder::new()) } else { None };
    if let Some(b) = bld.as_mut() { // kiểu chữ nghiêng, soi gương, lộn ngược
        for (k, v) in &styles.list { if v[0] > 0.0 && v[0] != 1.0 { b.widths.insert(k.clone(), v[0]); } }
        b.set_dims(misc.iter().filter(|(_, o)| gtype(o) == "DIMSTYLE").map(|(_, o)| match Cell::U(&name_of(o)).trim() { Cell::U(t) => t.to_vec(), _ => Vec::new() }).filter(|n| !n.is_empty()).collect());
        for (_, o) in misc.iter().filter(|(_, o)| gtype(o) == "STYLE") {
            if gnum(o, K::obl) != 0.0 || i32of(gnum(o, K::fl)) & 6 != 0 { let n = upper(&name_of(o)); if let Cell::U(t) = Cell::U(&n).trim() { b.special.insert(t.to_vec()); } b.special.insert(n); }
        }
    }
    if let Some(b) = bld.as_mut() { b.set_plan(&DSrc { blks: &blks.list, ents: &ents }); }
    out.key(K::blocks); out.u8(18); out.u32(blks.list.len() as u32);
    for (li, (key, (nm, base, es))) in blks.list.iter().enumerate() {
        out.istr(key);
        out.u8(1);
        out.key(K::name); out.istr(nm);
        out.key(K::base); out.u8(1); out.key(K::x); out.u8(6); out.f64(base.0); out.key(K::y); out.u8(6); out.f64(base.1); out.u8(255);
        let es = if bld.as_ref().is_some_and(|b| b.plan.skip(key)) { &es[..0] } else { &es[..] }; // khối *D: hình đã nằm trong kích thước
        out.key(K::entities); w_ents(out, es, &mut bld, li);
        out.u8(255);
    }
    out.key(K::entities); w_ents(out, &ents, &mut bld, blks.list.len());
    // header
    out.key(K::header);
    let ok = |x: f64| x.is_finite();
    let mut hlb: Option<U16> = None;
    let mut hd: Vec<(&str, Vec<(&str, GV)>)> = vec![("$ACADVER", vec![("1", GV::S(vs.iter().map(|&c| c as u16).collect()))])];
    if let Some(v) = &hv {
        let n = |k: &str| v.iter().rev().find(|e| e.0 == k).and_then(|e| if let HVal::N(x) = e.1 { Some(x) } else { None });
        if let Some(cl) = n("CLAYER") { if let Some(i) = get(Some(cl)) { if gtype(&objs[i].1) == "LAYER" { hd.push(("$CLAYER", vec![("8", GV::S(name_of(&objs[i].1)))])); } } }
        // màu, kiểu đường hiện hành; hệ toạ độ người dùng (UCS) hiện hành của mô hình và giấy
        if let Some(x) = n("CECOLOR") { let t = n("CECOLOR#"); if x != 256.0 || t.is_some() { let mut q = vec![("62", GV::N(if t.is_some() { 7.0 } else { x }))]; if let Some(t) = t { q.push(("420", GV::N(t))); } hd.push(("$CECOLOR", q)); } }
        if let Some(i) = get(n("CELTYPE")) { if gtype(&objs[i].1) == "LTYPE" { let nm = name_of(&objs[i].1); if !nm.is_empty() { hd.push(("$CELTYPE", vec![("6", GV::S(nm))])); } } }
        for (k, nk, nv, np) in [("UCS", "$UCSNAME", "$UCSORTHOVIEW", ["$UCSORG", "$UCSXDIR", "$UCSYDIR"]), ("PUCS", "$PUCSNAME", "$PUCSORTHOVIEW", ["$PUCSORG", "$PUCSXDIR", "$PUCSYDIR"])] {
            let Some((_, HVal::U(u))) = v.iter().find(|e| e.0 == k) else { continue }; let nm = get(Some(u.name)).filter(|&i| gtype(&objs[i].1) == "UCS").map(|i| name_of(&objs[i].1)).unwrap_or_default();
            if (u.p == [[0.0; 3], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]] && nm.is_empty()) || !u.p.iter().flatten().all(|x| ok(*x)) { continue; }
            for (i, c) in np.iter().enumerate() { hd.push((c, vec![("10", GV::N(u.p[i][0])), ("20", GV::N(u.p[i][1])), ("30", GV::N(u.p[i][2]))])); } if !nm.is_empty() { hd.push((nk, vec![("2", GV::S(nm))])); } if u.v != 0 { hd.push((nv, vec![("70", GV::N(u.v as f64))])); }
        }
        for (k, ty, hk2, c) in [("TEXTSTYLE", "STYLE", "$TEXTSTYLE", "7"), ("DIMSTYLE", "DIMSTYLE", "$DIMSTYLE", "2")] {
            if let Some(i) = get(n(k)) { if gtype(&objs[i].1) == ty { let nm = name_of(&objs[i].1); if !nm.is_empty() { hd.push((hk2, vec![(c, GV::S(nm))])); } } }
        }
        if let Some(x) = n("LTSCALE") { if ok(x) && x > 0.0 { hd.push(("$LTSCALE", vec![("40", GV::N(x))])); } }
        if let Some(x) = n("TEXTSIZE") { if ok(x) && x > 0.0 { hd.push(("$TEXTSIZE", vec![("40", GV::N(x))])); } }
        if let Some(x) = n("TILEMODE") { if ok(x) { hd.push(("$TILEMODE", vec![("70", GV::N(x))])); } }
        if let Some(x) = n("ATTMODE") { if ok(x) && (0.0..=2.0).contains(&x) { hd.push(("$ATTMODE", vec![("70", GV::N(x))])); } }
        if let Some(x) = n("FILLMODE") { if x == 0.0 { hd.push(("$FILLMODE", vec![("70", GV::N(x))])); } }
        if let Some(x) = n("SPLFRAME") { if x == 1.0 { hd.push(("$SPLFRAME", vec![("70", GV::N(x))])); } }
        if let Some(x) = n("MIRRTEXT") { if x == 1.0 { hd.push(("$MIRRTEXT", vec![("70", GV::N(x))])); } }
        if let Some(x) = n("INSUNITS") { if (0.0..=24.0).contains(&x) { hd.push(("$INSUNITS", vec![("70", GV::N(x))])); } }
        if meas == Some(0) { hd.push(("$MEASUREMENT", vec![("70", GV::N(0.0))])); }
        if n("PSTYLEMODE") == Some(0.0) { // bản vẽ dùng kiểu nét in theo tên
            hd.push(("$PSTYLEMODE", vec![("290", GV::N(0.0))]));
            if let Some(t) = n("CEPSNTYPE") { if t > 0.0 && t <= 3.0 { hd.push(("$CEPSNTYPE", vec![("380", GV::N(t))])); if let Some(h) = n("CEPSNID") { hd.push(("$CEPSNID", vec![("390", GV::S(hex(h)))])); } } }
        }
        for (k, c, d) in crate::mat::VARS { if let Some(x) = n(k) { if ok(x) && x != d { hd.push((hname(k), vec![(ccode(c), GV::N(x))])); } } } // thiết lập giữ nguyên khi lưu lại
        for (k, hk2, d) in [("LIMMIN", "$LIMMIN", (0.0, 0.0)), ("LIMMAX", "$LIMMAX", (420.0, 297.0))] { if let Some((_, HVal::P(x, y))) = v.iter().find(|e| e.0 == k) { if ok(*x) && ok(*y) && (*x, *y) != d { hd.push((hk2, vec![("10", GV::N(*x)), ("20", GV::N(*y))])); } } }
        hlb = v.iter().find(|e| e.0 == "HYPERLINKBASE").and_then(|e| if let HVal::S(s) = &e.1 { Some(s16(s, cp)) } else { None }).filter(|s| !s.is_empty()); // liên kết gốc nằm ở biến bản vẽ
        if let Some((_, HVal::S(s))) = v.iter().find(|e| e.0 == "PROJECTNAME") { let s = s16(s, cp); if !s.is_empty() { hd.push(("$PROJECTNAME", vec![("1", GV::S(s))])); } }
        if let Some(x) = n("XCLIPFRAME") { if x == 0.0 || x == 1.0 { hd.push(("$XCLIPFRAME", vec![("280", GV::N(x))])); } }
        if let Some((_, HVal::P(x, y))) = v.iter().find(|e| e.0 == "PLIMMAX") { if ok(*x) { hd.push(("$PLIMMAX", vec![("10", GV::N(*x)), ("20", GV::N(*y))])); } }
        if let Some((_, HVal::P(x, y))) = v.iter().find(|e| e.0 == "INSBASE") { if ok(*x) && ok(*y) && (*x != 0.0 || *y != 0.0) { hd.push(("$INSBASE", vec![("10", GV::N(*x)), ("20", GV::N(*y))])); } }
        if let Some(x) = n("DIMSCALE") { if ok(x) && x > 0.0 { hd.push(("$DIMSCALE", vec![("40", GV::N(x))])); } }
        if let Some(x) = n("DIMASZ") { if ok(x) && x > 0.0 { hd.push(("$DIMASZ", vec![("40", GV::N(x))])); } }
        if let Some(x) = n("DIMTXT") { if ok(x) && x > 0.0 { hd.push(("$DIMTXT", vec![("40", GV::N(x))])); } }
        if let Some(x) = n("DIMTSZ") { if ok(x) && x >= 0.0 { hd.push(("$DIMTSZ", vec![("40", GV::N(x))])); } }
        if let Some((_, HVal::S(s))) = v.iter().find(|e| e.0 == "DIMPOST") { hd.push(("$DIMPOST", vec![("1", GV::S(s16(s, cp)))])); }
        for (k, lo, hi) in [("DIMEXO", 0.0, 1e99), ("DIMEXE", 0.0, 1e99), ("DIMGAP", -1e99, 1e99), ("DIMRND", 0.0, 1e99), ("DIMDLE", 0.0, 1e99), ("DIMLFAC", -1e99, 1e99), ("DIMTFAC", 1e-9, 1e99)] { if let Some(x) = n(k) { if ok(x) && x >= lo && x <= hi { hd.push((hname(k), vec![("40", GV::N(x))])); } } }
        for (k, hi) in [("DIMTAD", 4.0), ("DIMTIH", 1.0), ("DIMTOH", 1.0), ("DIMSE1", 1.0), ("DIMSE2", 1.0), ("DIMTOFL", 1.0), ("DIMTIX", 1.0), ("DIMSOXD", 1.0), ("DIMSD1", 1.0), ("DIMSD2", 1.0), ("DIMTMOVE", 2.0), ("DIMJUST", 4.0), ("DIMATFIT", 3.0), ("DIMADEC", 8.0), ("DIMTDEC", 8.0), ("DIMCLRD", 256.0), ("DIMCLRE", 256.0), ("DIMCLRT", 256.0), ("DIMTFILL", 2.0), ("DIMTFILLCLR", 256.0)] { if let Some(x) = n(k) { if x >= 0.0 && x <= hi { hd.push((hname(k), vec![("70", GV::N(x))])); } } }
        if n("DIMBLK").is_some() {
            for (k, hk2) in [("DIMBLK", "$DIMBLK"), ("DIMBLK1", "$DIMBLK1"), ("DIMBLK2", "$DIMBLK2")] {
                let nm = get(n(k)).filter(|&i| gtype(&objs[i].1) == "BLOCK_HEADER").map(|i| name_of(&objs[i].1)).unwrap_or_default(); hd.push((hk2, vec![("1", GV::S(nm))]));
            }
            hd.push(("$DIMSAH", vec![("70", GV::N(n("DIMSAH").unwrap_or(0.0)))]));
        }
        if let Some(x) = n("DIMDEC") { if ok(x) && (0.0..=8.0).contains(&x) { hd.push(("$DIMDEC", vec![("70", GV::N(x))])); } }
    }
    let mut inf = info.map(|b| crate::mat::summary(b, ver, &|s| decode_ansi(s, cp))).unwrap_or_default(); // thuộc tính tệp
    if inf.is_empty() && ver <= R2004 { if let Some(g) = misc.iter().copied().find_map(|(_, o)| { if gtype(o) != "XRECORD" { return None; } let Some(Val::Bytes(b)) = gv(o, K::data) else { return None }; if b.len() < 20 || !b[..b.len().min(24)].windows(8).any(|w| w == b"DWGPROPS") { return None; } Some(xrec_g(b, ver, cp)) }) {
        let g: Vec<(i32, U16)> = g.into_iter().filter_map(|(c, v)| if let GV::S(s) = v { Some((c, s)) } else { None }).collect(); inf = crate::mat::props(&g); } }
    if let Some(f) = misc.iter().copied().find_map(|(_, o)| if gtype(o) == "WIPEOUTVARIABLES" { gn(o, K::flags).filter(|v| v.is_finite()) } else { None }) { hd.push(("$WIPEOUTFRAME", vec![("70", GV::N(f))])); }
    for (nm0, hn) in [("CMLEADERSTYLE", "$CMLEADERSTYLE"), ("CTABLESTYLE", "$CTABLESTYLE"), ("HPORIGIN", "$HPORIGIN"), ("MIRRHATCH", "$MIRRHATCH"), ("PDFFRAME", "$PDFFRAME")] { // biến lưu theo bản vẽ: AcDbVariableDictionary → DICTIONARYVAR
        if let Some(x) = misc.iter().copied().find_map(|(_, o)| {
            if gtype(o) != "DICTIONARY" { return None; } let (nm, it) = (garr(o, K::names)?, garr(o, K::items)?);
            nm.iter().zip(it.iter()).find_map(|(a, b)| match (a, b) { (Val::S(t), Val::N(x)) if is_name(t, nm0, cp) => Some(*x), _ => None })
        }) { if let Some(i) = get(Some(x)).filter(|&i| gtype(&objs[i].1) == "DICTIONARYVAR") { hd.push((hn, vec![("1", GV::S(name_of(&objs[i].1)))])); } }
    }
    if let Some(f) = misc.iter().copied().find_map(|(_, o)| if gtype(o) == "RASTERVARIABLES" { gn(o, K::flags).filter(|v| v.is_finite()) } else { None }) { hd.push(("$IMAGEFRAME_", vec![("70", GV::N(f))])); }
    if !inf.iter().any(|x| x.0 == "$HYPERLINKBASE") { if let Some(s) = hlb { inf.push(("$HYPERLINKBASE", vec![("1".into(), s)])); } }
    out.u8(18); out.u32((hd.len() + inf.len()) as u32);
    for (k, l) in &inf { out.str16(&lit(k)); out.u8(18); out.u32(l.len() as u32); for (c, s) in l { out.str16(&lit(c)); out.str16(s); } }
    for (k, fields) in &hd {
        out.str16(&lit(k));
        out.u8(18); out.u32(fields.len() as u32);
        for (fk, fv) in fields { out.str16(&lit(fk)); match fv { GV::N(x) => { out.u8(6); out.f64(*x); } GV::S(s) | GV::I(s) => out.str16(s) } }
    }
    if ps_names.len() > 1 { out.key(K::psNames); out.u8(18); out.u32(ps_names.len() as u32); for (h, nm) in &ps_names { out.str16(&hex(*h)); out.str16(nm); } }
    out.key(K::unsupported); out.u8(18); out.u32(uns.list.len() as u32);
    for (k, n) in &uns.list { out.str16(&lit(k)); out.u8(6); out.f64(*n); }
    out.key(K::ltypes); out.u8(18); out.u32(ltypes.list.len() as u32);
    for (k, d) in &ltypes.list { out.str16(k); out.u8(3); out.u32(d.len() as u32); for x in d { out.u8(6); out.f64(*x); } }
    out.key(K::styles); out.u8(18); out.u32(styles.list.len() as u32);
    for (k, d) in &styles.list { out.str16(k); out.u8(3); out.u32(d.len() as u32); for x in d { out.u8(6); out.f64(*x); } }
    // Bản ghi thô STYLE / DIMSTYLE / GROUP (+ từ điển ACAD_GROUP) dạng mã DXF để JS giữ nguyên khi ghi lại
    {
        let num = |o: &Obj, k: K| -> f64 { gn(o, k).filter(|x| x.is_finite()).unwrap_or(0.0) };
        let st = |o: &Obj, k: K| -> U16 { gstr(o, k).map(|s| s16(s, cp)).unwrap_or_default() };
        let vp_vs: crate::fx::HashSet<u64> = objs.iter().filter(|q| gtype(&q.1) == "VIEWPORT").filter_map(|q| gn(&q.1, K::vsH)).filter(|h| *h != 0.0).map(hk).collect(); // kiểu hiển thị mà khung nhìn đang dùng
        let mut tbl: Vec<(&'static str, G)> = Vec::new(); let mut grp: crate::fx::HashSet<u64> = crate::fx::HashSet::default();
        for (h, o) in misc.iter().copied() {
            match gtype(o) {
                "STYLE" => { let mut g: G = vec![(5, GV::S(hex(*h))), (2, GV::S(name_of(o))), (70, GV::N(num(o, K::flags))), (40, GV::N(num(o, K::ht))), (41, GV::N(num(o, K::wf))),
                    (50, GV::N(num(o, K::obl).to_degrees())), (71, GV::N(num(o, K::fl))), (42, GV::N(num(o, K::ph))), (3, GV::S(st(o, K::src))), (4, GV::S(st(o, K::desc)))];
                    for e in garr(o, K::eed).map(|a| a.as_slice()).unwrap_or(&[]) { let Val::O(e) = e else { continue }; if gn(e, K::app).and_then(|h| app_name.get(&hk(h))).map(|a| *a == lit("ACAD")) != Some(true) { continue; } if let Some(Val::Bytes(b)) = gv(e, K::data) { g.push((1001, GV::S(lit("ACAD")))); g.extend(eed_all(b, ver, cp, true)); } } // tên họ phông, đậm, nghiêng
                    tbl.push(("STYLE", g)); }
                "VPORT" => { let mut g: G = vec![(2, GV::S(name_of(o)))]; if let Some(a) = garr(o, K::dv) { for c in a.chunks(2) { if let [Val::N(k), Val::N(x)] = c { g.push((*k as i32, GV::N(*x))); } } } if g.len() > 1 { tbl.push(("VPORT", g)); } }
                "UCS" => { let mut g: G = vec![(2, GV::S(name_of(o)))]; if let Some(a) = garr(o, K::dv) { for c in a.chunks(2) { if let [Val::N(k), Val::N(x)] = c { g.push((*k as i32, GV::N(*x))); } } } if g.len() > 1 { g.push((5, GV::S(hex(*h)))); tbl.push(("UCS", g)); } }
                "VIEW" => {
                    let mut g: G = vec![(2, GV::S(name_of(o)))]; ucs_codes(o, &mut g);
                    if g.len() > 1 { tbl.push(("VIEW", g)); }
                }
                "DIMSTYLE" => {
                    let mut g: G = vec![(105, GV::S(hex(*h))), (2, GV::S(name_of(o))), (70, GV::N(0.0))];
                    if let Some(a) = garr(o, K::dv) { for c in a.chunks(2) { match c { [Val::N(k), _] if matches!(*k as i32, 49 | 50 | 90 | 290 | 295) => {} [Val::N(k), Val::N(x)] => g.push((*k as i32, GV::N(*x))), [Val::N(k), Val::S(t)] => g.push((*k as i32, GV::S(s16(t, cp)))), _ => {} } } }
                    if let Some(a) = garr(o, K::hs) { for (i, v) in a.iter().enumerate() { if let Val::N(x) = v { if *x != 0.0 && i < 8 { g.push((340 + i as i32, GV::S(hex(*x)))); } } } }
                    if let Some(eed) = garr(o, K::eed) { for e in eed { // biến không có mã riêng (cỡ khe DIMBREAK…) nằm ở dữ liệu mở rộng
                        let Val::O(e) = e else { continue }; let Some(an) = gn(e, K::app).and_then(|h| app_name.get(&hk(h))).cloned() else { continue }; if an != lit("ACAD_DSTYLE_DIMBREAK") && an != lit("ACAD_DSTYLE_DIMTEXT_FILL") { continue; }
                        if let Some(Val::Bytes(b)) = gv(e, K::data) { g.push((1001, GV::S(an))); g.extend(eed_all(b, ver, cp, true)); }
                    } }
                    tbl.push(("DIMSTYLE", g));
                }
                "PDFDEFINITION" => {
                    let pg = gstr(o, K::tag).map(|s| s16(s, cp)).unwrap_or_default(); let mut g: G = vec![(5, GV::S(hex(*h))), (1, GV::S(name_of(o))), (2, GV::S(pg))];
                    for e in garr(o, K::eed).map(|a| a.as_slice()).unwrap_or(&[]) { let Val::O(e) = e else { continue }; if gn(e, K::app).and_then(|h| app_name.get(&hk(h))).map(|a| *a == lit("ACAD")) != Some(true) { continue; } if let Some(Val::Bytes(b)) = gv(e, K::data) { g.push((1001, GV::S(lit("ACAD")))); g.extend(eed_pairs(b, ver, cp)); } } // NOLOAD: đang gỡ tạm
                    tbl.push(("PDFDEFINITION", g));
                }
                "IMAGEDEF" => { let mut g: G = vec![(5, GV::S(hex(*h))), (1, GV::S(name_of(o)))]; flat(o, &mut g); tbl.push(("IMAGEDEF", g)); }
                "BREAKDATA" => { // khe ngắt (DIMBREAK) của kích thước, đường dẫn
                    let mut g: G = vec![(5, GV::S(hex(*h)))]; if let Some(a) = garr(o, K::g) { for c in a.chunks(2) { if let [Val::N(k), v] = c { g.push((*k as i32, match v { Val::N(x) => GV::N(*x), Val::L(s) => GV::S(lit(s)), _ => GV::N(0.0) })); } } } tbl.push(("BREAKDATA", g)); }
                "SORTENTSTABLE" => { if let (Some(a), Some(b)) = (garr(o, K::items), garr(o, K::hs)) { // items: khối chủ, rồi các đối tượng
                    let mut g: G = vec![(5, GV::S(hex(*h)))]; for (e, s) in a.iter().skip(1).zip(b.iter()) { if let (Val::N(e), Val::N(s)) = (e, s) { g.push((331, GV::S(hex(*e)))); g.push((5, GV::S(hex(*s)))); } } tbl.push(("SORTENTSTABLE", g)); } }
                "MATERIAL" | "VISUALSTYLE" => { let mut g: G = vec![(5, GV::S(hex(*h)))]; flat_s(o, &mut g, cp); if g.len() > 2 && crate::mat::keep(gtype(o), &g.iter().find(|q| q.0 == if gtype(o) == "MATERIAL" { 1 } else { 2 }).map(|q| if let GV::S(s) = &q.1 { String::from_utf16_lossy(s) } else { String::new() }).unwrap_or_default(), vp_vs.contains(&hk(*h)), &|c| g.iter().find(|q| q.0 == c).and_then(|q| match &q.1 { GV::N(x) => Some(*x), GV::S(s) if !s.is_empty() => Some(1.0), _ => None })) { tbl.push((if gtype(o) == "MATERIAL" { "MATERIAL" } else { "VISUALSTYLE" }, g)); } }
                "MLEADERSTYLE" => { grp.insert(hk(*h)); let mut g: G = vec![(5, GV::S(hex(*h)))]; flat_s(o, &mut g, cp); tbl.push(("MLEADERSTYLE", g)); }
                "GROUP" => {
                    grp.insert(hk(*h));
                    let mut g: G = vec![(5, GV::S(hex(*h))), (300, GV::S(st(o, K::desc))), (70, GV::N(num(o, K::flags))), (71, GV::N(num(o, K::on)))];
                    if let Some(a) = garr(o, K::items) { for v in a { if let Val::N(x) = v { if *x != 0.0 { g.push((340, GV::S(hex(*x)))); } } } }
                    tbl.push(("GROUP", g));
                }
                _ => {}
            }
        }
        if !grp.is_empty() {
            for (h, o) in misc.iter().copied() {
                if gtype(o) != "DICTIONARY" { continue; }
                let (Some(nm), Some(it)) = (garr(o, K::names), garr(o, K::items)) else { continue };
                if !it.iter().any(|v| matches!(v, Val::N(x) if grp.contains(&hk(*x)))) { continue; }
                let mut g: G = vec![(5, GV::S(hex(*h)))];
                for (a, b) in nm.iter().zip(it.iter()) { if let (Val::S(t), Val::N(x)) = (a, b) { g.push((3, GV::S(s16(t, cp)))); g.push((350, GV::S(hex(*x)))); } }
                tbl.push(("DICTIONARY", g));
            }
        }
        if !tbl.is_empty() {
            out.key(K::tblObjs); out.u8(3); out.u32(tbl.len() as u32);
            for (ty, g) in &tbl { out.u8(1); out.key(K::type_); out.istr(&lit(ty)); out.key(K::g); w_g(out, g); out.u8(255); }
        }
    }
    // trường tự động, bảng: JSON (xem tbc.rs)
    if objs.iter().any(|(_, o)| matches!(gtype(o), "ACAD_TABLE" | "FIELD" | "TABLESTYLE" | "DATALINK")) {
        use crate::{dwgw::V, tbc::{Ob, Tb, P}}; let st = |s: &U16| String::from_utf16_lossy(s);
        let pairs = |g: G| -> P { g.into_iter().map(|(c, v)| (c, match v { GV::N(x) => V::N(x), GV::S(s) | GV::I(s) => V::S(st(&s)) })).collect() };
        let mut obs: Vec<Ob> = Vec::new(); let mut seen: crate::fx::HashSet<u64> = Default::default(); let mut up: Vec<f64> = Vec::new();
        let mut add = |h: f64, o: &Obj, up: &mut Vec<f64>| { if !seen.insert(hk(h)) { return; } let t = gtype(o); let ow = gnum(o, K::owner); up.push(ow); let mut g: G = Vec::new(); if crate::tbl::wanted(t) { flat_s(o, &mut g, cp); }
            let names = if t == "DICTIONARY" { match (garr(o, K::names), garr(o, K::items)) { (Some(a), Some(b)) => a.iter().zip(b).filter_map(|(a, b)| match (a, b) { (Val::S(t), Val::N(x)) => Some((st(&s16(t, cp)), *x as u64)), _ => None }).collect(), _ => vec![] } } else { vec![] };
            let mut xd: G = Vec::new(); if t == "FIELD" { for e in garr(o, K::eed).map(|a| a.as_slice()).unwrap_or(&[]) { let Val::O(e) = e else { continue }; let Some(an) = gn(e, K::app).and_then(|h| app_name.get(&hk(h))) else { continue }; if let Some(Val::Bytes(b)) = gv(e, K::data) { xd.push((1001, GV::S(an.clone()))); xd.extend(eed_all(b, ver, cp, true)); } } }
            obs.push(Ob { ty: t.to_string(), h: h as u64, owner: ow as u64, g: pairs(g), names, xd: pairs(xd) }); };
        for (h, o) in misc.iter().copied() { if crate::tbl::wanted(gtype(o)) { add(*h, o, &mut up); } }
        for _ in 0..3 { for h in std::mem::take(&mut up) { if let Some(i) = get(Some(h)) { if matches!(gtype(&objs[i].1), "DICTIONARY" | "XRECORD") { add(objs[i].0, &objs[i].1, &mut up); } } } }
        let tabs: Vec<Tb> = objs.iter().filter(|(_, o)| gtype(o) == "ACAD_TABLE" && garr(o, K::g).is_some()).map(|(h, o)| { let mut g: G = Vec::new(); flat_s(o, &mut g, cp); Tb { h: *h as u64, g: pairs(g), new: ver >= 24 } }).collect();
        let sym = |k: char, h: u64| -> Option<String> { let h = h as f64; match k { 's' => st_name.get(&hk(h)).map(&st), 'l' => lt_name.get(&hk(h)).map(&st), 'b' => blk_name.get(&hk(h)).map(&st),
            'a' | 'i' => { let o = &objs[get(Some(h))?].1; let t = gtype(o); if t != if k == 'a' { "ATTDEF" } else { "ATTRIB" } { return None; } let t = st(&s16(gstr(o, K::tag)?, cp)); Some(if k == 'a' { t } else { format!("{:X}/{}", gnum(o, K::owner) as u64, t) }) } _ => None } };
        let s = crate::tbc::finish(obs, tabs, &sym); if s.len() > 30 { out.key(K::tbj); out.str16(&lit(&s)); }
    }
    // XRECORD, từ điển của phần mềm khác: JSON (xem xrk.rs)
    {
        use crate::{dwgw::V, xrk::{json, mine, Node}}; let st = |s: &U16| String::from_utf16_lossy(s); let mut own: Vec<(u64, u64)> = Vec::new(); let mut root = 0u64;
        for (h, o) in misc.iter().copied() {
            if gtype(o) != "DICTIONARY" { continue; } let ow = gnum(o, K::owner);
            if ow == 0.0 { if root == 0 { root = *h as u64; } continue; }
            let Some(i) = get(Some(ow)) else { continue }; let q = &objs[i].1; let t = gtype(q);
            if !(matches!(t, "LAYER" | "BLOCK_HEADER") || matches!(gv(q, K::ent), Some(Val::B(true))) && !t.starts_with("VERTEX") && !matches!(t, "ATTRIB" | "SEQEND" | "BLOCK" | "ENDBLK")) { continue; }
            if garr(o, K::names).is_some_and(|a| a.iter().any(|v| matches!(v, Val::S(s) if mine(&st(&s16(s, cp)))))) { own.push((ow as u64, *h as u64)); }
        }
        let node = |h: u64| -> Option<Node> {
            let o = &objs[get(Some(h as f64))?].1; let owner = gnum(o, K::owner) as u64;
            match gtype(o) {
                "DICTIONARY" => Some(Node::Dict { owner, hard: gv(o, K::b).is_some(), items: match (garr(o, K::names), garr(o, K::items)) { (Some(a), Some(b)) => a.iter().zip(b).filter_map(|(a, b)| match (a, b) { (Val::S(t), Val::N(x)) => Some((st(&s16(t, cp)), *x as u64)), _ => None }).collect(), _ => vec![] } }),
                "XRECORD" => Some(Node::Rec { owner, clone: gn(o, K::c).unwrap_or(1.0) as i32, g: match gv(o, K::data) { Some(Val::Bytes(b)) => xrec_g(b, ver, cp).into_iter().map(|(c, v)| (c, match v { GV::N(x) => V::N(x), GV::S(s) | GV::I(s) => V::S(st(&s)) })).collect(), _ => vec![] } }),
                _ => None,
            }
        };
        let s = json(&own, root, &node); if !s.is_empty() { out.key(K::xdj); out.str16(&s.encode_utf16().collect::<Vec<u16>>()); }
    }
    // XDATA của phần mềm khác trên đối tượng, layer, khối: (5, handle) rồi 1001 và các giá trị
    if app_name.values().any(|n| crate::mat::foreign(&String::from_utf16_lossy(n))) {
        let mut recs: Vec<G> = Vec::new();
        for (h, o) in objs.iter() {
            let Some(eed) = garr(o, K::eed) else { continue }; let t = gtype(o);
            if !(matches!(t, "LAYER" | "BLOCK_HEADER") || matches!(gv(o, K::ent), Some(Val::B(true))) && !t.starts_with("VERTEX") && !matches!(t, "ATTRIB" | "SEQEND" | "BLOCK" | "ENDBLK")) { continue; }
            let mut g: G = vec![(5, GV::S(hex(*h)))];
            for e in eed {
                let Val::O(e) = e else { continue }; let Some(an) = gn(e, K::app).and_then(|h| app_name.get(&hk(h))) else { continue }; if !crate::mat::foreign(&String::from_utf16_lossy(an)) { continue; }
                let Some(Val::Bytes(b)) = gv(e, K::data) else { continue }; g.push((1001, GV::I(an.clone())));
                for (c, v) in eed_all(b, ver, cp, true) { g.push((c, if c == 1003 { match &v { GV::S(s) => GV::S(u64::from_str_radix(&String::from_utf16_lossy(s), 16).ok().and_then(|h| layer_name.get(&hk(h as f64))).cloned().unwrap_or_else(|| lit("0"))), _ => v } } else { v })); }
            }
            if g.len() > 1 { recs.push(g); }
        }
        if !recs.is_empty() { out.key(K::fxd); out.u8(3); out.u32(recs.len() as u32); for g in &recs { out.u8(1); out.key(K::type_); out.istr(&lit("XD")); out.key(K::g); w_g(out, g); out.u8(255); } }
    }
    // Khối động: đồ thị + tham số + hành động (cặp mã như DXF), từ điển có tên, XRECORD giá trị tham số theo tham chiếu (1071, 70 = 25, 70 = phiên bản)
    if has_graph {
        let mut recs: Vec<(U16, G)> = Vec::new();
        // từ điển có tên của bản vẽ (con của từ điển gốc) mà không mục nào là từ điển, XRECORD hay đối tượng khối động: không ai tra tới, có tệp chứa hàng trăm nghìn mục
        let root: Vec<u64> = misc.iter().copied().filter(|(_, o)| gtype(o) == "DICTIONARY" && gnum(o, K::owner) == 0.0).map(|(h, _)| hk(*h)).collect();
        for (h, o) in misc.iter().copied() {
            let t = gtype(o);
            let head = |g: &mut G| { g.push((5, GV::S(hex(*h)))); g.push((330, GV::S(hex(gnum(o, K::owner))))); };
            if crate::dynblk::wanted(t) {
                let mut g: G = Vec::new(); g.push((5, GV::S(hex(*h))));
                if let Some(a) = garr(o, K::react) { g.push((102, GV::S(lit("{ACAD_REACTORS")))); for v in a { if let Val::N(x) = v { g.push((330, GV::S(hex(*x)))); } } g.push((102, GV::S(lit("}")))); }
                g.push((330, GV::S(hex(gnum(o, K::owner)))));
                if let Some(a) = garr(o, K::g) { for c in a.chunks(2) { if let [Val::N(k), v] = c { let k = *k as i32; g.push((k, match v { Val::N(x) => GV::N(*x), Val::S(s) => GV::S(s16(s, cp)), Val::L(s) => GV::S(lit(s)), _ => GV::N(0.0) })); } } }
                recs.push((lit(t), g));
            } else if t == "DICTIONARY" {
                let (Some(nm), Some(it)) = (garr(o, K::names), garr(o, K::items)) else { continue };
                if nm.is_empty() { continue; }
                if root.contains(&hk(gnum(o, K::owner))) && !it.iter().any(|v| matches!(v, Val::N(x) if get(Some(*x)).map_or(false, |i| { let t = gtype(&objs[i].1); t == "DICTIONARY" || t == "XRECORD" || crate::dynblk::wanted(t) }))) { continue; }
                let mut g: G = Vec::new(); head(&mut g);
                for (a, b) in nm.iter().zip(it.iter()) { if let (Val::S(tn), Val::N(x)) = (a, b) { g.push((3, GV::S(s16(tn, cp)))); g.push((350, GV::S(hex(*x)))); } }
                recs.push((lit("DICTIONARY"), g));
            } else if t == "XRECORD" {
                let Some(Val::Bytes(bb)) = gv(o, K::data) else { continue };
                let xg = xrec_g(bb, ver, cp);
                if !(xg.iter().any(|q| q.0 == 1071) && xg.iter().filter(|q| q.0 == 70).count() >= 2) && !xg.iter().any(|q| q.0 == 1070) && !xg.iter().any(|q| q.0 == 102 && matches!(&q.1, GV::S(s) if *s == lit("ACAD_INVERTEDCLIP_ROUNDTRIP") || *s == lit("CADIQQ_PARGROUPS"))) { continue; }
                let mut g: G = Vec::new(); head(&mut g); g.push((100, GV::S(lit("AcDbXrecord")))); g.extend(xg);
                recs.push((lit("XRECORD"), g));
            }
        }
        out.key(K::dynObjs); out.u8(3); out.u32(recs.len() as u32);
        for (ty, g) in &recs { out.u8(1); out.key(K::type_); out.istr(ty); out.key(K::g); w_g(out, g); out.u8(255); }
    }
    out.key(K::layoutObjs); out.u8(3); out.u32(layouts.len() as u32);
    for (name, tab, w, h, rot, br, ps, ctb, plt) in &layouts {
        out.u8(1);
        out.key(K::name); out.str16(name);
        out.key(K::tab); out.u8(6); out.f64(*tab);
        out.key(K::w); out.u8(6); out.f64(*w);
        out.key(K::h); out.u8(6); out.f64(*h);
        out.key(K::rot); out.u8(6); out.f64(*rot);
        out.key(K::br); out.str16(br);
        // thiết lập in → vị trí tờ giấy (cùng dạng ps của bộ đọc JS; thiếu → null)
        out.key(K::ps); if ps.len() == 23 { out.u8(3); out.u32(23); for x in ps { out.u8(6); out.f64(*x); } } else { out.u8(10); }
        if !ctb.is_empty() { out.key(K::ctb); out.str16(ctb); } // bảng kiểu nét in
        if let Some((ss, ns)) = plt { out.key(K::plt); out.u8(3); out.u32((ss.len() + ns.len()) as u32); for s in ss { out.str16(s); } for x in ns { out.u8(6); out.f64(*x); } }
        out.u8(255);
    }
    out.key(K::blockRecords); out.u8(18); out.u32(block_records.list.len() as u32);
    for (k, v) in &block_records.list { out.str16(k); out.istr(v); }
    out.key(K::blockReps); out.u8(18); out.u32(block_reps.list.len() as u32);
    for (k, v) in &block_reps.list { out.str16(k); out.str16(v); }
    if !true_names.list.is_empty() { out.key(K::trueNames); out.u8(18); out.u32(true_names.list.len() as u32); for (k, v) in &true_names.list { out.str16(k); out.str16(v); } }
    if !bunits.list.is_empty() { out.key(K::bunits); out.u8(18); out.u32(bunits.list.len() as u32); for (k, v) in &bunits.list { out.str16(k); out.str16(v); } }
    if !xrefs.list.is_empty() { out.key(K::xrefs); out.u8(18); out.u32(xrefs.list.len() as u32); for (k, v) in &xrefs.list { out.str16(k); out.str16(v); } }
    // Trạng thái hiển thị (BLOCKVISIBILITYPARAMETER) → [{name, all, states:[{name, vis}]}] như bộ đọc DXF
    {
        let mut vps: Vec<(U16, Vec<U16>, Vec<(U16, Vec<U16>)>)> = Vec::new();
        for (_, o) in misc.iter().copied() {
            if gtype(o) != "BLOCKVISIBILITYPARAMETER" { continue; }
            let Some(a) = garr(o, K::g) else { continue };
            let (mut name, mut all, mut states): (U16, Vec<U16>, Vec<(U16, Vec<U16>)>) = (Vec::new(), Vec::new(), Vec::new());
            let mut phase = 0;
            for c in a.chunks(2) {
                let (Val::N(k), v) = (&c[0], &c[1]) else { continue };
                match (*k as i32, v) {
                    (301, Val::S(t)) if phase == 0 => { name = s16(t, cp); phase = 1; }
                    (331, Val::L(hh)) => all.push(lit(hh)),
                    (303, Val::S(t)) => { states.push((s16(t, cp), Vec::new())); }
                    (332, Val::L(hh)) => { if let Some(st) = states.last_mut() { st.1.push(lit(hh)); } }
                    _ => {}
                }
            }
            vps.push((name, all, states));
        }
        out.key(K::visParams); out.u8(3); out.u32(vps.len() as u32);
        for (name, all, states) in &vps {
            out.u8(18); out.u32(3);
            out.str16(&lit("name")); out.str16(name);
            out.str16(&lit("all")); out.u8(3); out.u32(all.len() as u32); for h in all { out.str16(h); }
            out.str16(&lit("states")); out.u8(3); out.u32(states.len() as u32);
            for (n, vs) in states { out.u8(18); out.u32(2); out.str16(&lit("name")); out.str16(n); out.str16(&lit("vis")); out.u8(3); out.u32(vs.len() as u32); for h in vs { out.str16(h); } }
        }
    }
    out.key(K::dwg); out.u8(1);
    out.key(K::version); out.str16(&vs.iter().map(|&c| c as u16).collect::<Vec<u16>>());
    if let Some(v) = &hv {
        out.key(K::hv); out.u8(18);
        // trường gán lại (DIMDEC) giữ vị trí lần gán đầu, giá trị lần sau — như đối tượng JS
        let mut keys: Vec<&str> = Vec::new();
        for (k, _) in v { if !keys.contains(k) { keys.push(k); } }
        out.u32(keys.len() as u32);
        for k in keys {
            out.str16(&lit(k));
            match &v.iter().rev().find(|e| e.0 == k).unwrap().1 {
                HVal::N(x) => { out.u8(6); out.f64(*x); }
                HVal::P(x, y) => { out.u8(14); out.f64(*x); out.f64(*y); }
                HVal::S(s) => out.str16(&s16(s, cp)),
                HVal::U(u) => { out.u8(14); out.f64(u.p[0][0]); out.f64(u.p[0][1]); }
            }
        }
    }
    out.u8(255);
    out.u8(255);
}
