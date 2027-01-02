//! Ghi file DWG 2000 (AC1015), 2004 (AC1018), 2010 (AC1024), 2013 (AC1027) và 2018 (AC1032) bằng mã riêng.
//!
//! Chuyển từ bộ ghi JS (backup/js/dwgw-js.js), kết quả trùng từng byte với bản JS.
//! Cách làm: bản vẽ → các dòng DXF R2018 do bộ ghi DXF của CADIQQ tạo (mã, giá trị: số thực giữ đủ độ chính xác hoặc chữ)
//! → mã hoá từng bản ghi thành đối tượng DWG theo bit → vỏ file (2000: một khối; 2004+: chia trang, nén, mã hoá đầu trang).
//! Hình ACIS của REGION (cần bộ đọc/ghi ACIS bằng JS) do JS tính sẵn theo handle và gửi kèm.
//! Theo tài liệu công khai "Open Design Specification for .dwg files" (Open Design Alliance).

use std::cell::{Cell, RefCell};
use std::collections::HashMap;

thread_local! { static VERC: Cell<u32> = const { Cell::new(15) }; }
#[inline]
fn ver() -> u32 { VERC.with(|c| c.get()) }

/* ================== Giá trị DXF và phép đổi kiểu như JS ================== */
#[derive(Clone, Debug)]
pub enum V { N(f64), S(String) }

/// String(x) của JS cho số
pub fn js_str(x: f64) -> String {
    if x.is_nan() { return "NaN".into(); }
    if x.is_infinite() { return if x > 0.0 { "Infinity".into() } else { "-Infinity".into() }; }
    if x == 0.0 { return "0".into(); }
    let a = x.abs();
    if (1e-6..1e21).contains(&a) { return format!("{}", x); }
    let s = format!("{:e}", x); // 1.5e30 → "1.5e+30" như JS
    match s.find('e') { Some(i) if !s[i + 1..].starts_with('-') => format!("{}e+{}", &s[..i], &s[i + 1..]), _ => s }
}
/// parseFloat của JS
pub fn parse_float(s: &str) -> f64 {
    let t = s.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
    let b = t.as_bytes(); let mut i = 0;
    if i < b.len() && (b[i] == b'+' || b[i] == b'-') { i += 1; }
    if t[i..].starts_with("Infinity") { return if b.first() == Some(&b'-') { f64::NEG_INFINITY } else { f64::INFINITY }; }
    let ds = i; while i < b.len() && b[i].is_ascii_digit() { i += 1; }
    let mut nd = i - ds;
    if i < b.len() && b[i] == b'.' { let j = i + 1; let mut k = j; while k < b.len() && b[k].is_ascii_digit() { k += 1; } if nd > 0 || k > j { nd += k - j; i = k; } }
    if nd == 0 { return f64::NAN; }
    if i < b.len() && (b[i] == b'e' || b[i] == b'E') {
        let mut k = i + 1; if k < b.len() && (b[k] == b'+' || b[k] == b'-') { k += 1; }
        let e0 = k; while k < b.len() && b[k].is_ascii_digit() { k += 1; }
        if k > e0 { i = k; }
    }
    let mut num = &t[..i]; if num.ends_with('.') { num = &num[..num.len() - 1]; }
    let num = num.strip_prefix('+').unwrap_or(num);
    let num = if num.starts_with('.') { format!("0{}", num) } else if num.starts_with("-.") { format!("-0{}", &num[1..]) } else { num.to_string() };
    num.parse::<f64>().unwrap_or(f64::NAN)
}
/// parseInt(s, radix) của JS (NaN khi không có chữ số)
pub fn parse_int(s: &str, radix: u32) -> f64 {
    let t = s.trim_start(); let mut it = t.chars().peekable(); let mut neg = false;
    if let Some(&c) = it.peek() { if c == '+' || c == '-' { neg = c == '-'; it.next(); } }
    let mut v = 0f64; let mut n = 0;
    for c in it { match c.to_digit(radix) { Some(d) => { v = v * radix as f64 + d as f64; n += 1; } None => break } }
    if n == 0 { f64::NAN } else if neg { -v } else { v }
}
/// Number(v) của JS
pub fn js_number(v: &V) -> f64 {
    match v { V::N(x) => *x, V::S(s) => { let t = s.trim(); if t.is_empty() { 0.0 } else if t == "Infinity" || t == "+Infinity" { f64::INFINITY } else if t == "-Infinity" { f64::NEG_INFINITY } else { let x = parse_float(t); if x.is_nan() { return x; }
        // Number() đòi cả chuỗi là số
        let ok = t.bytes().all(|c| c.is_ascii_digit() || matches!(c, b'.' | b'e' | b'E' | b'+' | b'-')); if ok { t.parse::<f64>().unwrap_or_else(|_| x) } else { f64::NAN } } } }
}
#[inline] pub(crate) fn pf(v: &V) -> f64 { match v { V::N(x) => *x, V::S(s) => parse_float(s) } }
pub(crate) fn vstr(v: &V) -> String { match v { V::N(x) => js_str(*x), V::S(s) => s.clone() } }
fn pint(v: &V, radix: u32) -> f64 { match v { V::S(s) => parse_int(s, radix), V::N(x) => parse_int(&js_str(*x), radix) } }
/// ToInt32 của JS (x | 0)
#[inline]
pub fn ti32(x: f64) -> i32 {
    if !x.is_finite() { return 0; }
    let t = x.trunc(); if t.abs() < 2147483648.0 { return t as i32; }
    let m = t.rem_euclid(4294967296.0); (m as u64 as u32) as i32
}
#[inline] fn tu32(x: f64) -> u32 { ti32(x) as u32 }
/// Handle từ số (NaN, âm → 0)
#[inline] fn hn(x: f64) -> u64 { if x.is_finite() && x > 0.0 { x.floor() as u64 } else { 0 } }
/// Số vòng của for (k = 0; k < x; k++) trong JS
#[inline] fn cnt(x: f64) -> usize { if x > 0.0 { x.ceil() as usize } else { 0 } }
/// x || 0
#[inline] fn or0(x: f64) -> f64 { if x.is_nan() || x == 0.0 { 0.0 } else { x } }

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct P3 { pub x: f64, pub y: f64, pub z: f64 }
const Z3: P3 = P3 { x: 0.0, y: 0.0, z: 0.0 };
const X3: P3 = P3 { x: 1.0, y: 0.0, z: 0.0 };
const Y3: P3 = P3 { x: 0.0, y: 1.0, z: 0.0 };
const EZ: P3 = P3 { x: 0.0, y: 0.0, z: 1.0 };
const fn p3(x: f64, y: f64, z: f64) -> P3 { P3 { x, y, z } }
const D2R: f64 = std::f64::consts::PI / 180.0;

/* ================== Ghi theo bit ================== */
pub struct BW { u: Vec<u8>, pos: usize, ss: Option<Box<BW>>, at: usize }
impl BW {
    pub fn new() -> BW { BW { u: Vec::with_capacity(64), pos: 0, ss: None, at: 0 } }
    #[inline] fn need(&mut self, bits: usize) { let n = (self.pos + bits + 7) >> 3; if n > self.u.len() { let c = n.max(self.u.len() * 2); self.u.resize(c, 0); } }
    #[inline] pub(crate) fn b(&mut self, v: u32) { self.need(1); if v != 0 { self.u[self.pos >> 3] |= 0x80 >> (self.pos & 7); } self.pos += 1; }
    fn bits(&mut self, v: u32, n: u32) { for k in (0..n).rev() { self.b((v >> k) & 1); } }
    #[inline] fn bb(&mut self, v: u32) { self.bits(v & 3, 2); }
    #[inline] pub(crate) fn rc(&mut self, v: u32) {
        let v = (v & 0xff) as u8; self.need(8); let i = self.pos >> 3; let s = self.pos & 7;
        if s == 0 { self.u[i] |= v; } else { self.u[i] |= v >> s; self.u[i + 1] |= v << (8 - s); }
        self.pos += 8;
    }
    #[inline] fn rs(&mut self, v: u32) { self.rc(v); self.rc(v >> 8); }
    #[inline] fn rl(&mut self, v: u32) { self.rs(v & 0xffff); self.rs(v >> 16); }
    fn rd(&mut self, v: f64) { let v = or0(v); for x in v.to_le_bytes() { self.rc(x as u32); } }
    pub(crate) fn bytes(&mut self, a: &[u8]) {
        if a.is_empty() { return; }
        if self.pos & 7 == 0 { self.need(a.len() * 8); let i = self.pos >> 3; self.u[i..i + a.len()].copy_from_slice(a); self.pos += a.len() * 8; return; }
        for &x in a { self.rc(x as u32); }
    }
    pub(crate) fn bs(&mut self, v: i32) { if v == 0 { self.bb(2); } else if v == 256 { self.bb(3); } else if v > 0 && v < 256 { self.bb(1); self.rc(v as u32); } else { self.bb(0); self.rs((v as u32) & 0xffff); } }
    #[inline] fn bsf(&mut self, v: f64) { self.bs(ti32(v)); }
    pub(crate) fn bl(&mut self, v: i32) { if v == 0 { self.bb(2); } else if v > 0 && v < 256 { self.bb(1); self.rc(v as u32); } else { self.bb(0); self.rl(v as u32); } }
    #[inline] fn blf(&mut self, v: f64) { self.bl(ti32(v)); }
    pub(crate) fn bd(&mut self, v: f64) { let v = or0(v); if v == 0.0 { self.bb(2); } else if v == 1.0 { self.bb(1); } else { self.bb(0); self.rd(v); } }
    fn dd(&mut self, v: f64, def: f64) {
        let v = or0(v); if v == def { self.bb(0); return; }
        let d = def.to_le_bytes(); let a = v.to_le_bytes();
        if a[4..8] == d[4..8] { self.bb(1); for &x in &a[0..4] { self.rc(x as u32); } }
        else if a[6..8] == d[6..8] { self.bb(2); self.rc(a[4] as u32); self.rc(a[5] as u32); for &x in &a[0..4] { self.rc(x as u32); } }
        else { self.bb(3); self.rd(v); }
    }
    fn rd2(&mut self, p: P3) { self.rd(p.x); self.rd(p.y); }
    fn bd2(&mut self, x: f64, y: f64) { self.bd(x); self.bd(y); }
    fn bd3(&mut self, p: P3) { self.bd(p.x); self.bd(p.y); self.bd(p.z); }
    fn bt(&mut self, v: f64) { if v == 0.0 || v.is_nan() { self.b(1); } else { self.b(0); self.bd(v); } }
    fn be(&mut self, e: P3) { if e.x == 0.0 && e.y == 0.0 && e.z == 1.0 { self.b(1); } else { self.b(0); self.bd3(e); } }
    fn mc(&mut self, v: i64) { let neg = v < 0; let mut a = v.unsigned_abs(); loop { if a < 0x40 { self.rc((a as u32) | if neg { 0x40 } else { 0 }); break; } self.rc(0x80 | (a & 0x7f) as u32); a /= 128; } }
    fn umc(&mut self, v: u64) { let mut a = v; loop { let c = (a & 0x7f) as u32; a /= 128; if a != 0 { self.rc(c | 0x80); } else { self.rc(c); break; } } }
    pub(crate) fn h(&mut self, code: u32, v: u64) {
        let mut hb = [0u8; 8]; let mut n = 0; let mut x = v; while x > 0 { hb[n] = (x & 0xff) as u8; n += 1; x >>= 8; }
        self.rc((code << 4) | n as u32); while n > 0 { n -= 1; self.rc(hb[n] as u32); }
    }
    /// Tham chiếu mềm (mã 4) tới handle khác, ghi tương đối như AutoCAD khi gần
    fn rel(&mut self, base: u64, v: u64) {
        if v == 0 { self.h(4, 0); return; }
        if v == base + 1 { self.rc(0x60); } else if base >= 1 && v == base - 1 { self.rc(0x80); }
        else { let (d, pos) = if v > base { (v - base, true) } else { (base - v, false) }; let len = |mut x: u64| { let mut k = 0; while x > 0 { k += 1; x >>= 8; } k };
            if len(d) <= len(v) { self.h(if pos { 10 } else { 12 }, d); } else { self.h(4, v); } }
    }
    /// Chữ: R2007+ ghi UTF-16 vào luồng chữ riêng (ss) nếu có; trước đó ANSI
    pub(crate) fn t(&mut self, s: &str) {
        if ver() >= 21 {
            fn put(o: &mut BW, s: &str) { let u: Vec<u16> = s.encode_utf16().collect(); if u.is_empty() { o.bs(0); return; } o.bs(u.len() as i32); for c in u { o.rs(c as u32); } }
            match self.ss.as_mut() { Some(b) => put(b, s), None => put(self, s) } return;
        }
        let a = enc_ansi(s); self.bs(a.len() as i32); self.bytes(&a);
    }
    /// Chép các bit của một BW khác vào sau
    fn cat(&mut self, w: &BW) {
        let nb = w.pos >> 3; self.need(w.pos);
        if self.pos & 7 == 0 { let i = self.pos >> 3; self.u[i..i + nb].copy_from_slice(&w.u[..nb]); self.pos += nb * 8; } else { for k in 0..nb { self.rc(w.u[k] as u32); } }
        for k in nb * 8..w.pos { self.b(((w.u[k >> 3] >> (7 - (k & 7))) & 1) as u32); }
    }
    /// Màu CMC: R2004+ thêm RGB + cờ
    fn cmc(&mut self, idx: i32, rgb: Option<i32>) {
        let v = ver(); self.bs(if v >= 18 { 0 } else { idx });
        if v >= 18 { match rgb { Some(c) => { self.bl((0xc2000000u32 | c as u32) as i32); self.rc(0); } None => { self.bl(if idx == 256 { 0xc0000000u32 as i32 } else if idx == 0 { 0xc1000000u32 as i32 } else { (0xc3000000u32 | idx as u32) as i32 }); self.rc(0); } } }
    }
    /// Kiểu đối tượng: R2010+ mã OT 2 bit
    fn ot(&mut self, t: u32) { if ver() < 24 { self.bs(t as i32); return; } if t < 256 { self.bb(0); self.rc(t); } else if (0x1f0..0x2f0).contains(&t) { self.bb(1); self.rc(t - 0x1f0); } else { self.bb(2); self.rs(t); } }
    fn msz(&mut self, mut v: usize) { loop { if v < 0x8000 { self.rs(v as u32); return; } self.rs(0x8000 | (v & 0x7fff) as u32); v /= 0x8000; } }
    /// Ghi lại RL bitsize vào chỗ đã chừa (at)
    fn patch_bitsize(&mut self, v: u32) { let at = self.at; let p = self.pos; self.pos = at; for k in 0..32 { let i = (at + k) >> 3; self.u[i] &= !(0x80u8 >> ((at + k) & 7)); } self.rl(v); self.pos = p; }
    pub fn done(&self) -> Vec<u8> { let n = (self.pos + 7) >> 3; let mut v = self.u[..n.min(self.u.len())].to_vec(); v.resize(n, 0); v }
    fn bit(&self, k: usize) -> u32 { ((self.u[k >> 3] >> (7 - (k & 7))) & 1) as u32 }
}
impl Default for BW { fn default() -> Self { BW::new() } }

/// R2007+: đóng luồng chữ vào cuối phần dữ liệu: [chữ][độ dài (RS, 2 từ nếu ≥ 0x8000)][cờ 1]; không có chữ: cờ 0
fn ss_close(d: &mut BW) {
    let ss = d.ss.take();
    match ss { Some(s) if s.pos > 0 => { d.cat(&s); let n = s.pos; if n < 0x8000 { d.rs(n as u32); } else { d.rs((n >> 15) as u32); d.rs(0x8000 | (n & 0x7fff) as u32); } d.b(1); } _ => d.b(0) }
}

/* ================== CRC ================== */
fn crc16(seed: u32, a: &[u8]) -> u32 {
    static T: std::sync::OnceLock<[u16; 256]> = std::sync::OnceLock::new();
    let t = T.get_or_init(|| { let mut t = [0u16; 256]; for (i, e) in t.iter_mut().enumerate() { let mut c = i as u32; for _ in 0..8 { c = if c & 1 != 0 { (c >> 1) ^ 0xa001 } else { c >> 1 }; } *e = c as u16; } t });
    let mut d = seed; for &x in a { d = (d >> 8) ^ t[((x as u32 ^ d) & 0xff) as usize] as u32; } d
}
fn crc32(a: &[u8]) -> u32 {
    let mut t = [0u32; 256]; for (i, e) in t.iter_mut().enumerate() { let mut c = i as u32; for _ in 0..8 { c = if c & 1 != 0 { (c >> 1) ^ 0xedb88320 } else { c >> 1 }; } *e = c; }
    let mut c = 0xffffffffu32; for &x in a { c = (c >> 8) ^ t[((c ^ x as u32) & 0xff) as usize]; } !c
}
/// Checksum trang (kiểu Adler, chia khúc 0x15B0)
fn page_sum(seed: u32, a: &[u8]) -> u32 {
    let mut s1 = (seed & 0xffff) as u64; let mut s2 = (seed >> 16) as u64;
    for ch in a.chunks(0x15b0) { for &x in ch { s1 += x as u64; s2 += s1; } s1 %= 0xfff1; s2 %= 0xfff1; }
    ((s2 << 16) | (s1 & 0xffff)) as u32
}
#[inline] fn u32w(a: &mut [u8], p: usize, v: u32) { a[p..p + 4].copy_from_slice(&v.to_le_bytes()); }

/* ================== Chữ: ANSI 1252, ký tự ngoài bảng mã → \U+XXXX (như AutoCAD) ================== */
fn w1252(c: u32) -> Option<u8> {
    Some(match c { 0x20ac => 0x80, 0x201a => 0x82, 0x0192 => 0x83, 0x201e => 0x84, 0x2026 => 0x85, 0x2020 => 0x86, 0x2021 => 0x87, 0x02c6 => 0x88, 0x2030 => 0x89, 0x0160 => 0x8a, 0x2039 => 0x8b, 0x0152 => 0x8c, 0x017d => 0x8e,
        0x2018 => 0x91, 0x2019 => 0x92, 0x201c => 0x93, 0x201d => 0x94, 0x2022 => 0x95, 0x2013 => 0x96, 0x2014 => 0x97, 0x02dc => 0x98, 0x2122 => 0x99, 0x0161 => 0x9a, 0x203a => 0x9b, 0x0153 => 0x9c, 0x017e => 0x9e, 0x0178 => 0x9f, _ => return None })
}
fn enc_ansi16(u: &[u16]) -> Vec<u8> {
    let mut out = Vec::with_capacity(u.len());
    let mut i = 0;
    while i < u.len() {
        let c0 = u[i] as u32; let (c, n) = if (0xd800..0xdc00).contains(&c0) && i + 1 < u.len() && (0xdc00..0xe000).contains(&(u[i + 1] as u32)) { (0x10000 + ((c0 - 0xd800) << 10) + (u[i + 1] as u32 - 0xdc00), 2) } else { (c0, 1) };
        if c < 0x80 || (0xa0..=0xff).contains(&c) { out.push(c as u8); }
        else if let Some(b) = w1252(c) { out.push(b); }
        else { for k in 0..n { for x in format!("\\U+{:04X}", u[i + k]).bytes() { out.push(x); } } }
        i += n;
    }
    out
}
pub(crate) fn enc_ansi(s: &str) -> Vec<u8> { let u: Vec<u16> = s.encode_utf16().collect(); enc_ansi16(&u) }

/* ================== Bản ghi DXF ================== */
#[derive(Clone, Default)]
struct Xd { app: String, g: Vec<(i32, V)> }
#[derive(Clone, Default)]
struct Rec { ty: String, g: Vec<(i32, V)>, body: Vec<(i32, V)>, emb: Vec<(i32, V)>, h: Option<f64>, owner: Option<u64>, reactors: Vec<u64>, xdict: u64, xdata: Vec<Xd>, prepped: bool }
impl Rec {
    fn new(ty: &str, g: Vec<(i32, V)>) -> Rec { Rec { ty: ty.into(), g, ..Default::default() } }
    /// Tách phần chung: handle, chủ, phản ứng, từ điển mở rộng, XDATA; còn lại là phần riêng (body)
    fn prep(&mut self) {
        if self.prepped { return; } self.prepped = true;
        let mut body = Vec::new(); let mut grp: Option<String> = None; let mut xd: Option<usize> = None;
        let g = std::mem::take(&mut self.g);
        for (c, v) in g.iter() {
            let c = *c;
            if let Some(i) = xd { if c == 1001 { self.xdata.push(Xd { app: vstr(v), g: vec![] }); xd = Some(self.xdata.len() - 1); } else { self.xdata[i].g.push((c, v.clone())); } continue; }
            if c == 1001 { self.xdata.push(Xd { app: vstr(v), g: vec![] }); xd = Some(self.xdata.len() - 1); continue; }
            if c == 102 && (grp.is_some() || matches!(vstr(v).chars().next(), Some('{') | Some('}') | None)) { let s = vstr(v); grp = if s.starts_with('{') { Some(s) } else { None }; continue; }
            if let Some(gn) = &grp { if gn == "{ACAD_REACTORS" && c == 330 { self.reactors.push(hn(pint(v, 16))); } else if gn == "{ACAD_XDICTIONARY" && c == 360 { self.xdict = hn(pint(v, 16)); } continue; }
            if (c == 5 || c == 105) && self.h.is_none() { self.h = Some(pint(v, 16)); continue; }
            if c == 330 && self.owner.is_none() { self.owner = Some(hn(pint(v, 16))); continue; }
            body.push((c, v.clone()));
        }
        // "Embedded Object" (MTEXT nhúng của thuộc tính nhiều dòng): tách riêng, phần chính chỉ đọc trước mã 101
        if let Some(k) = body.iter().position(|x| x.0 == 101) { self.emb = body.split_off(k + 1); body.pop(); }
        if self.ty == "ACAD_TABLE" { if let Some(k) = body.iter().position(|x| x.0 == 100 && vstr(&x.1) == "AcDbTable") { self.emb = body.split_off(k + 1); } } // phần bảng: mã trùng với phần INSERT
        self.g = g; self.body = body;
    }
    fn hh(&self) -> Option<u64> { match self.h { Some(x) if x.is_finite() => Some(if x > 0.0 { x.floor() as u64 } else { 0 }), _ => None } }
    fn h(&self) -> u64 { self.hh().unwrap_or(0) }
    fn fv(&self, c: i32) -> Option<&V> { self.body.iter().find(|x| x.0 == c).map(|x| &x.1) }
    fn n(&self, c: i32, def: f64) -> f64 { match self.fv(c) { None => def, Some(v) => { let x = pf(v); if x.is_finite() { x } else { def } } } }
    fn s(&self, c: i32, def: &str) -> String { match self.fv(c) { None => def.into(), Some(v) => vstr(v) } }
    fn all(&self, c: i32) -> Vec<&V> { self.body.iter().filter(|x| x.0 == c).map(|x| &x.1).collect() }
    fn p(&self, c: i32, def: P3) -> P3 { match self.fv(c) { None => def, Some(v) => P3 { x: or0(pf(v)), y: self.n(c + 10, 0.0), z: self.n(c + 20, 0.0) } } }
    fn has(&self, c: i32) -> bool { self.body.iter().any(|x| x.0 == c) }
    fn ext(&self) -> P3 { self.p(210, EZ) }
    fn axis(&self, c: i32, def: P3) -> P3 { let p = self.p(c, def); if p.x != 0.0 || p.y != 0.0 || p.z != 0.0 { p } else { def } }
    fn hx(&self, c: i32) -> u64 { hn(match self.fv(c) { None => 0.0, Some(v) => pint(v, 16) }) }
}
/// Bản ghi con không phải body (dùng cho phần PlotSettings / Layout của LAYOUT)
fn sub_rec(body: Vec<(i32, V)>) -> Rec { Rec { body, prepped: true, ..Default::default() } }

const LW: [f64; 24] = [0.0, 5.0, 9.0, 13.0, 15.0, 18.0, 20.0, 25.0, 30.0, 35.0, 40.0, 50.0, 53.0, 60.0, 70.0, 80.0, 90.0, 100.0, 106.0, 120.0, 140.0, 158.0, 200.0, 211.0];
fn lw_idx(v: f64) -> u32 { if v == -1.0 { return 29; } if v == -2.0 { return 30; } if v.is_nan() || v < 0.0 { return 31; } let mut b = 0; for (i, x) in LW.iter().enumerate() { if (x - v).abs() < (LW[b] - v).abs() { b = i; } } b as u32 }

/* Số kiểu đối tượng cố định */
fn tnum(t: &str) -> u32 {
    match t { "REGION" => 37, "TEXT" => 1, "ATTRIB" => 2, "ATTDEF" => 3, "BLOCK" => 4, "ENDBLK" => 5, "SEQEND" => 6, "INSERT" => 7, "MINSERT" => 8, "VERTEX_2D" | "VERTEX" => 10, "POLYLINE_2D" | "POLYLINE" => 15, "ARC" => 17, "CIRCLE" => 18, "LINE" => 19, "RAY" => 40, "XLINE" => 41,
        "DIMENSION_ORDINATE" => 20, "DIMENSION_LINEAR" => 21, "DIMENSION_ALIGNED" => 22, "DIMENSION_ANG3PT" => 23, "DIMENSION_ANG2LN" => 24, "DIMENSION_RADIUS" => 25, "DIMENSION_DIAMETER" => 26,
        "POINT" => 27, "SOLID" => 31, "TRACE" => 32, "VIEWPORT" => 34, "ELLIPSE" => 35, "SPLINE" => 36, "DICTIONARY" => 42, "MTEXT" => 44, "LEADER" => 45, "TOLERANCE" => 46, "MLINE" => 47, "OLE2FRAME" => 74,
        "BLOCK_CONTROL" => 48, "BLOCK_HEADER" => 49, "LAYER_CONTROL" => 50, "LAYER" => 51, "STYLE_CONTROL" => 52, "STYLE" => 53, "LTYPE_CONTROL" => 56, "LTYPE" => 57, "VIEW_CONTROL" => 60, "VIEW" => 61, "UCS_CONTROL" => 62, "UCS" => 63,
        "VPORT_CONTROL" => 64, "VPORT" => 65, "APPID_CONTROL" => 66, "APPID" => 67, "DIMSTYLE_CONTROL" => 68, "DIMSTYLE" => 69, "VX_CONTROL" => 70, "VX" => 71, "GROUP" => 72, "MLINESTYLE" => 73, "LWPOLYLINE" => 77, "HATCH" => 78, "XRECORD" => 79, _ => 0 }
}
const DIM_T: [&str; 7] = ["DIMENSION_LINEAR", "DIMENSION_ALIGNED", "DIMENSION_ANG2LN", "DIMENSION_DIAMETER", "DIMENSION_RADIUS", "DIMENSION_ANG3PT", "DIMENSION_ORDINATE"];
/// Bộ mã hoá có cho loại này (như ENT[type] của JS)
fn has_enc(t: &str) -> bool { matches!(t, "LINE" | "RAY" | "XLINE" | "CIRCLE" | "ARC" | "POINT" | "ELLIPSE" | "SOLID" | "TEXT" | "ATTRIB" | "ATTDEF" | "MTEXT" | "LEADER" | "MLINE" | "OLE2FRAME" | "LWPOLYLINE" | "SPLINE" | "INSERT" | "DIMENSION" | "TOLERANCE" | "VIEWPORT" | "HATCH" | "REGION" | "WIPEOUT" | "IMAGE" | "PDFUNDERLAY" | "MULTILEADER" | "ACAD_TABLE" | "BLOCK" | "ENDBLK" | "SEQEND" | "POLYLINE" | "VERTEX") }

struct Cls { dxf: &'static str, cpp: &'static str, app: Option<&'static str>, item: u32, pfl: u32, n: u32 }
const WIPE_APP: &str = "WipeOut|AutoCAD Express Tool|expresstools@autodesk.com";
fn sent(h: &str) -> Vec<u8> { (0..h.len() / 2).map(|i| u8::from_str_radix(&h[i * 2..i * 2 + 2], 16).unwrap_or(0)).collect() }

/* Mặc định kích thước (giống bản ODA ghi cho bản vẽ hệ mét): (tên, mã DXF, giá trị số; DIMPOST/DIMAPOST là chữ) */
const DIMDEF: [(&str, i32, f64); 71] = [("DIMPOST", 3, 0.0), ("DIMAPOST", 4, 0.0), ("DIMSCALE", 40, 1.0), ("DIMASZ", 41, 2.5), ("DIMEXO", 42, 0.625), ("DIMDLI", 43, 3.75), ("DIMEXE", 44, 1.25), ("DIMRND", 45, 0.0), ("DIMDLE", 46, 0.0), ("DIMTP", 47, 0.0), ("DIMTM", 48, 0.0),
    ("DIMTOL", 71, 0.0), ("DIMLIM", 72, 0.0), ("DIMTIH", 73, 0.0), ("DIMTOH", 74, 0.0), ("DIMSE1", 75, 0.0), ("DIMSE2", 76, 0.0), ("DIMTAD", 77, 1.0), ("DIMZIN", 78, 8.0), ("DIMAZIN", 79, 0.0), ("DIMTXT", 140, 2.5), ("DIMCEN", 141, 2.5), ("DIMTSZ", 142, 0.0), ("DIMALTF", 143, 25.4), ("DIMLFAC", 144, 1.0),
    ("DIMTVP", 145, 0.0), ("DIMTFAC", 146, 1.0), ("DIMGAP", 147, 0.625), ("DIMALTRND", 148, 0.0), ("DIMALT", 170, 0.0), ("DIMALTD", 171, 2.0), ("DIMTOFL", 172, 1.0), ("DIMSAH", 173, 0.0), ("DIMTIX", 174, 0.0), ("DIMSOXD", 175, 0.0), ("DIMCLRD", 176, 0.0), ("DIMCLRE", 177, 0.0), ("DIMCLRT", 178, 0.0),
    ("DIMADEC", 179, 0.0), ("DIMDEC", 271, 2.0), ("DIMTDEC", 272, 2.0), ("DIMALTU", 273, 2.0), ("DIMALTTD", 274, 2.0), ("DIMAUNIT", 275, 0.0), ("DIMFRAC", 276, 0.0), ("DIMLUNIT", 277, 2.0), ("DIMDSEP", 278, 44.0), ("DIMTMOVE", 279, 0.0), ("DIMJUST", 280, 0.0), ("DIMSD1", 281, 0.0), ("DIMSD2", 282, 0.0),
    ("DIMTOLJ", 283, 1.0), ("DIMTZIN", 284, 8.0), ("DIMALTZ", 285, 0.0), ("DIMALTTZ", 286, 0.0), ("DIMUPT", 288, 0.0), ("DIMATFIT", 289, 3.0), ("DIMLWD", 371, -2.0), ("DIMLWE", 372, -2.0), ("DIMTFILL", 69, 0.0), ("DIMTFILLCLR", 70, 0.0),
    ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0), ("", 0, 0.0)];
/// Biến kích thước: số (giá trị JS sau pf) hoặc chữ (DIMPOST, DIMAPOST giữ nguyên giá trị)
#[derive(Clone)]
struct Dim { n: HashMap<&'static str, f64>, post: V, apost: V }
impl Dim {
    fn def() -> Dim { let mut n = HashMap::new(); for (k, _, v) in DIMDEF.iter() { if !k.is_empty() { n.insert(*k, *v); } } Dim { n, post: V::S(String::new()), apost: V::S(String::new()) } }
    fn g(&self, k: &str) -> f64 { *self.n.get(k).unwrap_or(&f64::NAN) }
    fn set(&mut self, k: &'static str, v: &V) { match k { "DIMPOST" => self.post = v.clone(), "DIMAPOST" => self.apost = v.clone(), _ => { self.n.insert(k, pf(v)); } } }
}
#[inline] fn truthy(x: f64) -> u32 { if x != 0.0 && !x.is_nan() { 1 } else { 0 } }
/// Phần biến kích thước dùng chung cho Header và DIMSTYLE (thứ tự của R2000)
fn dim_vars(w: &mut BW, v: &Dim) {
    let vv = ver();
    w.t(&vstr(&v.post)); w.t(&vstr(&v.apost));
    for k in ["DIMSCALE", "DIMASZ", "DIMEXO", "DIMDLI", "DIMEXE", "DIMRND", "DIMDLE", "DIMTP", "DIMTM"] { w.bd(or0(v.g(k))); }
    if vv >= 21 { w.bd(1.0); w.bd(std::f64::consts::PI / 4.0); w.bsf(v.g("DIMTFILL")); w.cmc(ti32(v.g("DIMTFILLCLR")), None); }
    for k in ["DIMTOL", "DIMLIM", "DIMTIH", "DIMTOH", "DIMSE1", "DIMSE2"] { w.b(truthy(v.g(k))); }
    for k in ["DIMTAD", "DIMZIN", "DIMAZIN"] { w.bsf(v.g(k)); }
    if vv >= 21 { w.bs(0); }
    for k in ["DIMTXT", "DIMCEN", "DIMTSZ", "DIMALTF", "DIMLFAC", "DIMTVP", "DIMTFAC", "DIMGAP", "DIMALTRND"] { w.bd(or0(v.g(k))); }
    w.b(truthy(v.g("DIMALT"))); w.bsf(v.g("DIMALTD")); w.b(truthy(v.g("DIMTOFL"))); w.b(truthy(v.g("DIMSAH"))); w.b(truthy(v.g("DIMTIX"))); w.b(truthy(v.g("DIMSOXD")));
    w.cmc(ti32(v.g("DIMCLRD")), None); w.cmc(ti32(v.g("DIMCLRE")), None); w.cmc(ti32(v.g("DIMCLRT")), None);
    for k in ["DIMADEC", "DIMDEC", "DIMTDEC", "DIMALTU", "DIMALTTD", "DIMAUNIT", "DIMFRAC", "DIMLUNIT", "DIMDSEP", "DIMTMOVE", "DIMJUST"] { w.bsf(v.g(k)); }
    w.b(truthy(v.g("DIMSD1"))); w.b(truthy(v.g("DIMSD2"))); w.bsf(v.g("DIMTOLJ")); w.bsf(v.g("DIMTZIN")); w.bsf(v.g("DIMALTZ")); w.bsf(v.g("DIMALTTZ")); w.b(truthy(v.g("DIMUPT"))); w.bsf(v.g("DIMATFIT"));
    if vv >= 21 { w.b(0); }
    if vv >= 24 { w.b(0); w.bd(100.0); w.t(""); w.bd(100.0); w.t(""); }
}

/// Hình ACIS của một REGION do JS tính sẵn
pub struct Region { pub sab: Vec<u8>, pub inline: Option<Vec<u8>>, pub p0: (f64, f64) }
/// Tuỳ chọn ghi
pub struct Opts { pub ver: u32, pub jday: u32, pub jms: u32, pub guid1: String, pub guid2: String, pub regions: HashMap<u64, Region> }

struct Table { ctl: usize, items: Vec<usize> }
#[derive(Default, Clone)]
struct BlkE { blk: Option<usize>, ents: Vec<usize>, end: Option<usize> }
#[derive(Default)]
struct Sub { sub: Vec<usize>, seq: Option<usize> }
#[derive(Clone, Copy)]
struct Ctx { mode: u32, owner: u64, prev: u64, next: u64 }

/// Danh sách có thứ tự chèn (như Map của JS)
struct OMap<K, T> { keys: Vec<K>, map: HashMap<K, T> }
impl<K: std::hash::Hash + Eq + Clone, T> OMap<K, T> {
    fn new() -> Self { OMap { keys: vec![], map: HashMap::new() } }
    fn get_or(&mut self, k: K, f: impl FnOnce() -> T) -> &mut T { if !self.map.contains_key(&k) { self.keys.push(k.clone()); self.map.insert(k.clone(), f()); } self.map.get_mut(&k).unwrap() }
    fn set(&mut self, k: K, v: T) { if !self.map.contains_key(&k) { self.keys.push(k.clone()); } self.map.insert(k, v); }
    fn get(&self, k: &K) -> Option<&T> { self.map.get(k) }
}

/* ================== Ghi ================== */
/// Băng dòng DXF (mã, giá trị) → DWG
pub fn write(lines: Vec<(i32, V)>, o: &Opts) -> Vec<u8> {
    let vv = match o.ver { 18 | 21 | 24 | 27 | 32 => o.ver, _ => 15 };
    VERC.with(|c| c.set(vv));
    let w = Writer::new(lines, o, vv);
    w.run()
}

struct Writer<'a> {
    o: &'a Opts, vv: u32,
    recs: Vec<Rec>,
    hv: HashMap<String, Vec<(i32, V)>>,
    all: HashMap<u64, usize>,
    tables: HashMap<String, Table>,
    block_ents: OMap<Option<u64>, BlkE>,
    ents: Vec<usize>, objs: Vec<usize>,
    next_h: Cell<u64>,
    cls: Vec<Cls>, class_num: HashMap<&'static str, u32>,
    layer_h: HashMap<String, u64>, ltype_h: HashMap<String, u64>, style_h: HashMap<String, u64>, app_h: HashMap<String, u64>, dim_h: HashMap<String, u64>, br_h: HashMap<String, u64>,
    ms_h: Option<u64>, ps_h: Option<u64>,
    lt_bylayer: Option<u64>, lt_byblock: Option<u64>, lt_cont: Option<u64>,
    vx_ctl: u64, vx: Vec<(u64, u64)>, nod: Option<usize>, // vx: (khung nhìn, bản ghi VX), DWG 2000
    lists: OMap<Option<u64>, Vec<usize>>, sub_of: HashMap<u64, Sub>, inserts_of: HashMap<u64, Vec<u64>>,
    out: RefCell<HashMap<u64, Vec<u8>>>,
}

impl<'a> Writer<'a> {
    fn new(lines: Vec<(i32, V)>, o: &'a Opts, vv: u32) -> Writer<'a> {
        // bản ghi
        let mut recs: Vec<Rec> = Vec::new();
        for (c, v) in lines { if c == 0 { recs.push(Rec::new(vstr(&v).trim(), vec![])); } else if let Some(r) = recs.last_mut() { r.g.push((c, v)); } }
        Writer { o, vv, recs, hv: HashMap::new(), all: HashMap::new(), tables: HashMap::new(), block_ents: OMap::new(), ents: vec![], objs: vec![], next_h: Cell::new(0), cls: vec![], class_num: HashMap::new(),
            layer_h: HashMap::new(), ltype_h: HashMap::new(), style_h: HashMap::new(), app_h: HashMap::new(), dim_h: HashMap::new(), br_h: HashMap::new(), ms_h: None, ps_h: None,
            lt_bylayer: None, lt_byblock: None, lt_cont: None, vx_ctl: 0, vx: vec![], nod: None, lists: OMap::new(), sub_of: HashMap::new(), inserts_of: HashMap::new(), out: RefCell::new(HashMap::new()) }
    }
    fn hv_n(&self, k: &str, c: i32, def: f64) -> f64 { match self.hv.get(k).and_then(|m| m.iter().rev().find(|x| x.0 == c)) { Some((_, v)) => { let x = pf(v); if x.is_finite() { x } else { def } } None => def } }
    fn hv_s(&self, k: &str, c: i32, def: &str) -> String { match self.hv.get(k).and_then(|m| m.iter().rev().find(|x| x.0 == c)) { Some((_, v)) => vstr(v), None => def.into() } }
    fn ctl(&self, n: &str) -> u64 { self.tables.get(n).map(|t| self.recs[t.ctl].h()).unwrap_or(0) }
    fn new_h(&self) -> u64 { let h = self.next_h.get(); self.next_h.set(h + 1); h }
    fn type_num(&self, t: &str) -> u32 { let n = tnum(t); if n != 0 { return n; } if matches!(t, "WIPEOUT" | "IMAGE" | "PDFUNDERLAY" | "MULTILEADER" | "ACAD_TABLE") { return *self.class_num.get(t).unwrap_or(&0); } 0 }
    fn node_item(&self, name: &str) -> u64 {
        let Some(nod) = self.nod else { return 0 }; let mut k: Option<String> = None;
        for (c, v) in &self.recs[nod].body { if *c == 3 { k = Some(vstr(v)); } else if (*c == 350 || *c == 360) && k.as_deref() == Some(name) { return hn(pint(v, 16)); } }
        0
    }
    fn add_r(&mut self, i: usize, maxh: &mut u64) -> bool { self.recs[i].prep(); match self.recs[i].hh() { Some(h) => { self.all.insert(h, i); if h > *maxh { *maxh = h; } true } None => false } }

    fn run(mut self) -> Vec<u8> {
        let vv = self.vv;
        /* --- chia theo phần --- */
        let mut sec: Option<String> = None;
        let mut s: HashMap<&'static str, Vec<usize>> = HashMap::new();
        const SECS: [&str; 7] = ["HEADER", "CLASSES", "TABLES", "BLOCKS", "ENTITIES", "OBJECTS", "ACDSDATA"];
        for (i, r) in self.recs.iter().enumerate() {
            if r.ty == "SECTION" { sec = r.g.iter().find(|x| x.0 == 2).map(|x| vstr(&x.1)); continue; }
            if r.ty == "ENDSEC" || r.ty == "EOF" { sec = None; continue; }
            if let Some(sn) = &sec { if let Some(k) = SECS.iter().find(|k| **k == sn.as_str()) { s.entry(k).or_default().push(i); } }
        }
        // biến Header
        for r in &self.recs { if r.ty == "SECTION" && r.g.first().map(|x| vstr(&x.1) == "HEADER").unwrap_or(false) { let mut cur: Option<String> = None; for (c, v) in r.g.iter().skip(1) { if *c == 9 { let n = vstr(v); if !n.starts_with("$CUSTOMPROPERTY") || !self.hv.contains_key(&n) { self.hv.insert(n.clone(), vec![]); } cur = Some(n); } else if let Some(n) = &cur { self.hv.get_mut(n).unwrap().push((*c, v.clone())); } } } }
        let take = |s: &mut HashMap<&'static str, Vec<usize>>, k: &str| s.remove(k).unwrap_or_default();
        /* --- tập đối tượng theo handle --- */
        let mut maxh = 0u64;
        let mut tb: Option<String> = None;
        for i in take(&mut s, "TABLES") {
            if self.recs[i].ty == "TABLE" { self.recs[i].prep(); let name = self.recs[i].s(2, ""); self.tables.insert(name.clone(), Table { ctl: i, items: vec![] }); tb = Some(name); if let Some(h) = self.recs[i].hh() { self.all.insert(h, i); maxh = maxh.max(h); } continue; }
            if self.recs[i].ty == "ENDTAB" { tb = None; continue; }
            if let Some(n) = &tb { if self.add_r(i, &mut maxh) { self.tables.get_mut(n).unwrap().items.push(i); } }
        }
        let mut cb: Option<Option<u64>> = None; // khối đang đọc (theo chủ)
        for i in take(&mut s, "BLOCKS") {
            if !self.add_r(i, &mut maxh) { continue; }
            let ty = self.recs[i].ty.clone();
            if ty == "BLOCK" { let k = self.recs[i].owner; self.block_ents.set(k, BlkE { blk: Some(i), ents: vec![], end: None }); cb = Some(k); continue; }
            if ty == "ENDBLK" { if let Some(k) = cb { if let Some(b) = self.block_ents.map.get_mut(&k) { b.end = Some(i); } } cb = None; continue; }
            if let Some(k) = cb { if let Some(b) = self.block_ents.map.get_mut(&k) { b.ents.push(i); } }
        }
        for i in take(&mut s, "ENTITIES") { if self.add_r(i, &mut maxh) { self.ents.push(i); } }
        for i in take(&mut s, "OBJECTS") { if self.add_r(i, &mut maxh) { self.objs.push(i); } }
        self.next_h.set((maxh + 1).max(hn(parse_int(&self.hv_s("$HANDSEED", 5, "0"), 16))));
        /* --- lớp (số kiểu ≥ 500) --- */
        let n_wipe = self.all.values().filter(|&&i| self.recs[i].ty == "WIPEOUT").count() as u32;
        self.cls = vec![Cls { dxf: "ACDBDICTIONARYWDFLT", cpp: "AcDbDictionaryWithDefault", app: None, item: 0x1f3, pfl: 0, n: 0 }, Cls { dxf: "ACDBPLACEHOLDER", cpp: "AcDbPlaceHolder", app: None, item: 0x1f3, pfl: 0, n: 0 }, Cls { dxf: "LAYOUT", cpp: "AcDbLayout", app: None, item: 0x1f3, pfl: 0, n: 0 }];
        if n_wipe > 0 { self.cls.push(Cls { dxf: "WIPEOUT", cpp: "AcDbWipeout", app: Some(WIPE_APP), item: 0x1f2, pfl: 127, n: n_wipe }); self.cls.push(Cls { dxf: "WIPEOUTVARIABLES", cpp: "AcDbWipeoutVariables", app: Some(WIPE_APP), item: 0x1f3, pfl: 0, n: 1 }); }
        for (dxf, cpp, app, item, pfl) in [("IMAGEDEF", "AcDbRasterImageDef", "ISM", 0x1f3, 0), ("IMAGEDEF_REACTOR", "AcDbRasterImageDefReactor", "ISM", 0x1f3, 1), ("RASTERVARIABLES", "AcDbRasterVariables", "ISM", 0x1f3, 0), ("IMAGE", "AcDbRasterImage", "ISM", 0x1f2, 2175),
            ("PDFDEFINITION", "AcDbPdfDefinition", "ObjectDBX Classes", 0x1f3, 1153), ("TABLESTYLE", "AcDbTableStyle", "ObjectDBX Classes", 0x1f3, 4095), ("CELLSTYLEMAP", "AcDbCellStyleMap", "ObjectDBX Classes", 0x1f3, 1152), ("DATALINK", "AcDbDataLink", "ObjectDBX Classes", 0x1f3, 1152), ("TABLECONTENT", "AcDbTableContent", "ObjectDBX Classes", 0x1f3, 1152), ("FIELD", "AcDbField", "ObjectDBX Classes", 0x1f3, 1152), ("FIELDLIST", "AcDbFieldList", "ObjectDBX Classes", 0x1f3, 1152), ("ACAD_TABLE", "AcDbTable", "ObjectDBX Classes", 0x1f2, 1025), ("PDFUNDERLAY", "AcDbPdfReference", "ObjectDBX Classes", 0x1f2, 4095), ("DICTIONARYVAR", "AcDbDictionaryVar", "ObjectDBX Classes", 0x1f3, 0), ("MLEADERSTYLE", "AcDbMLeaderStyle", "ACDB_MLEADERSTYLE_CLASS", 0x1f3, 4095), ("MULTILEADER", "AcDbMLeader", "ACDB_MLEADER_CLASS", 0x1f2, 1025), ("MATERIAL", "AcDbMaterial", "ObjectDBX Classes", 0x1f3, 1153), ("VISUALSTYLE", "AcDbVisualStyle", "ObjectDBX Classes", 0x1f3, 4095)] {
            let n = self.all.values().filter(|&&i| self.recs[i].ty == dxf).count() as u32; if n > 0 { self.cls.push(Cls { dxf, cpp, app: Some(app), item, pfl, n }); }
        }
        { let n = self.all.values().filter(|&&i| self.recs[i].ty == "PLOTSETTINGS").count() as u32; if n > 0 { self.cls.push(Cls { dxf: "PLOTSETTINGS", cpp: "AcDbPlotSettings", app: None, item: 0x1f3, pfl: 0, n }); } }
        for (dxf, cpp) in DYN_CLS.iter() { let n = self.all.values().filter(|&&i| self.recs[i].ty == *dxf).count() as u32; if n > 0 { self.cls.push(Cls { dxf, cpp, app: None, item: 0x1f3, pfl: dyn_pfl(dxf), n }); } }
        for (i, c) in self.cls.iter().enumerate() { self.class_num.insert(c.dxf, 500 + i as u32); }
        if vv >= 18 { self.class_num.insert("ACDBPLACEHOLDER", 80); self.class_num.insert("LAYOUT", 82); }
        /* --- tra cứu tên → handle --- */
        let by_name = |w: &Writer, t: &str| -> HashMap<String, u64> { let mut m = HashMap::new(); if let Some(tb) = w.tables.get(t) { for &i in &tb.items { m.insert(w.recs[i].s(2, "").to_uppercase(), w.recs[i].h()); } } m };
        self.layer_h = by_name(&self, "LAYER"); self.ltype_h = by_name(&self, "LTYPE"); self.style_h = by_name(&self, "STYLE"); self.app_h = by_name(&self, "APPID"); self.dim_h = by_name(&self, "DIMSTYLE"); self.br_h = by_name(&self, "BLOCK_RECORD");
        self.ms_h = self.br_h.get("*MODEL_SPACE").copied(); self.ps_h = self.br_h.get("*PAPER_SPACE").copied();
        self.lt_bylayer = self.ltype_h.get("BYLAYER").copied(); self.lt_byblock = self.ltype_h.get("BYBLOCK").copied(); self.lt_cont = self.ltype_h.get("CONTINUOUS").copied();
        self.vx_ctl = self.new_h();
        self.nod = self.objs.iter().copied().find(|&i| self.recs[i].ty == "DICTIONARY" && self.recs[i].owner.unwrap_or(0) == 0).or_else(|| self.objs.iter().copied().find(|&i| self.recs[i].ty == "DICTIONARY"));
        // DWG bắt buộc có *Paper_Space: bản vẽ chưa có layout giấy → tạo "Layout1" rỗng
        if self.ps_h.is_none() && self.tables.contains_key("BLOCK_RECORD") {
            let hx = |h: u64| format!("{:X}", h); let brh = self.new_h(); let loh = self.new_h();
            let lay = self.node_item("ACAD_LAYOUT"); let ld = self.objs.iter().copied().find(|&i| self.recs[i].hh() == Some(lay));
            let sv = |x: &str| V::S(x.into());
            let mut br = Rec::new("BLOCK_RECORD", vec![(5, V::S(hx(brh))), (330, V::S(hx(self.ctl("BLOCK_RECORD")))), (2, sv("*Paper_Space")), (340, V::S(hx(if ld.is_some() { loh } else { 0 }))), (70, sv("0"))]); br.prep();
            self.recs.push(br); let bi = self.recs.len() - 1; self.all.insert(brh, bi); self.tables.get_mut("BLOCK_RECORD").unwrap().items.push(bi); self.br_h.insert("*PAPER_SPACE".into(), brh); self.ps_h = Some(brh);
            if let Some(ld) = ld {
                let ldh = self.recs[ld].h();
                let mut lo = Rec::new("LAYOUT", vec![(5, V::S(hx(loh))), (102, sv("{ACAD_REACTORS")), (330, V::S(hx(ldh))), (102, sv("}")), (330, V::S(hx(ldh))), (100, sv("AcDbPlotSettings")), (2, sv("none_device")), (44, sv("420")), (45, sv("297")), (70, sv("688")), (72, sv("1")),
                    (100, sv("AcDbLayout")), (1, sv("Layout1")), (70, sv("1")), (71, sv("1")), (11, sv("420")), (21, sv("297")), (330, V::S(hx(brh)))]);
                lo.prep(); self.recs.push(lo); let li = self.recs.len() - 1; self.all.insert(loh, li); self.objs.push(li);
                self.recs[ld].body.push((3, sv("Layout1"))); self.recs[ld].body.push((350, V::S(hx(loh))));
            }
        }
        /* --- danh sách đối tượng hình của từng bản ghi khối (gồm ATTRIB/SEQEND con) --- */
        let bes: Vec<(Option<u64>, Vec<usize>)> = self.block_ents.keys.iter().map(|k| (*k, self.block_ents.map[k].ents.clone())).collect();
        for (bh, list) in bes { self.absorb(&list, |_| bh); }
        let ents = self.ents.clone(); let ms = self.ms_h;
        self.absorb(&ents, |r: &Rec| match r.owner { Some(x) if x != 0 => Some(x), _ => ms });
        for k in self.lists.keys.clone() { for &i in &self.lists.map[&k] { let r = &self.recs[i]; if matches!(r.ty.as_str(), "INSERT" | "ACAD_TABLE") { if let Some(&b) = self.br_h.get(&r.s(2, "").to_uppercase()) { self.inserts_of.entry(b).or_default().push(r.h()); } } } }

        // DWG 2000: khung nhìn của *Paper_Space phải có bản ghi VX, thiếu thì AutoCAD coi là đang tắt và thêm một khung tổng; layout khác không cần (đo AutoCAD 2026)
        if vv < 18 { if let Some(l) = self.lists.get(&self.ps_h) {
            let vps: Vec<u64> = l.iter().filter(|&&x| self.recs[x].ty == "VIEWPORT").map(|&x| self.recs[x].h()).collect();
            if !vps.is_empty() { self.vx = std::iter::once(0).chain(vps).map(|v| (v, self.new_h())).collect(); }
        } }

        /* --- khối: BLOCK_HEADER + BLOCK + đối tượng + ENDBLK --- */
        let br_items = self.tables.get("BLOCK_RECORD").map(|t| t.items.clone()).unwrap_or_default();
        for bri in br_items { self.write_block(bri); }
        /* --- bảng --- */
        self.control("VPORT", tnum("VPORT_CONTROL"), false);
        self.control("LTYPE", tnum("LTYPE_CONTROL"), false);
        self.control("LAYER", tnum("LAYER_CONTROL"), false); self.control("STYLE", tnum("STYLE_CONTROL"), false); self.control("VIEW", tnum("VIEW_CONTROL"), false); self.control("UCS", tnum("UCS_CONTROL"), false);
        self.control("APPID", tnum("APPID_CONTROL"), false); self.control("DIMSTYLE", tnum("DIMSTYLE_CONTROL"), false);
        self.control("BLOCK_RECORD", tnum("BLOCK_CONTROL"), false);
        self.write_vx();
        self.write_tables();
        self.write_objects();
        let (hdr, seed) = self.header();
        self.finish(hdr, seed)
    }

    fn absorb(&mut self, arr: &[usize], owner_of: impl Fn(&Rec) -> Option<u64>) {
        let mut parent: Option<u64> = None;
        for &i in arr {
            let ty = self.recs[i].ty.clone();
            if (ty == "ATTRIB" || ty == "VERTEX") && parent.is_some() { self.sub_of.get_mut(&parent.unwrap()).unwrap().sub.push(i); continue; }
            if ty == "SEQEND" && parent.is_some() { self.sub_of.get_mut(&parent.unwrap()).unwrap().seq = Some(i); parent = None; continue; }
            parent = None;
            let ow = owner_of(&self.recs[i]); self.lists.get_or(ow, Vec::new).push(i);
            if (ty == "INSERT" && self.recs[i].n(66, 0.0) == 1.0) || ty == "POLYLINE" { let h = self.recs[i].h(); self.sub_of.insert(h, Sub::default()); parent = Some(h); }
        }
    }

    /* ================== Mã hoá đối tượng ================== */
    fn eed_of(&self, r: &Rec) -> Vec<(u64, Vec<u8>)> {
        let vv = self.vv; let mut list: Vec<(u64, Vec<u8>)> = Vec::new();
        for x in &r.xdata {
            let ah = self.app_h.get(&x.app.to_uppercase()).copied().unwrap_or(0); if ah == 0 { continue; }
            let mut w = BW::new();
            for (c, v) in &x.g {
                let c = *c;
                if c == 1003 { let n = vstr(v).trim().to_uppercase(); let h = self.layer_h.get(&n).or_else(|| self.layer_h.get("0")).copied().unwrap_or(0); w.rc(3); w.bytes(&h.to_be_bytes()); }
                else if c == 1000 && vv >= 21 { let t: Vec<u16> = vstr(v).encode_utf16().collect(); w.rc((c - 1000) as u32); w.rs(t.len() as u32); for u in t { w.rs(u as u32); } }
                else if c == 1000 {
                    let all: Vec<u16> = vstr(v).encode_utf16().collect(); let mut s: &[u16] = &all;
                    while !s.is_empty() { let mut n = s.len(); while enc_ansi16(&s[..n]).len() > 255 { n = (n >> 1).max(1); } let a = enc_ansi16(&s[..n]); w.rc(0); w.rc(a.len() as u32); w.rc(0); w.rc(30); w.bytes(&a); s = &s[n..]; }
                    if all.is_empty() { w.rc(0); w.rc(0); w.rc(0); w.rc(30); }
                } else if c == 1002 { w.rc(2); w.rc(if vstr(v).trim() == "}" { 1 } else { 0 }); }
                else if c == 1004 { let t = vstr(v); let b: Vec<u8> = t.trim().as_bytes().chunks(2).filter_map(|q| std::str::from_utf8(q).ok().and_then(|q| u8::from_str_radix(q, 16).ok())).take(255).collect(); w.rc(4); w.rc(b.len() as u32); w.bytes(&b); }
                else if c == 1005 { w.rc(5); let t = vstr(v); let t = t.trim(); let hv: String = if t.len() < 16 { "0".repeat(16 - t.len()) + t } else { t.to_string() }; let hb: Vec<char> = hv.chars().collect(); for k in 0..8 { let ss: String = hb.iter().skip(k * 2).take(2).collect(); w.rc(tu32(parse_int(&ss, 16))); } }
                else if (1010..=1013).contains(&c) { w.rc((c - 1000) as u32); w.rd(or0(pf(v))); }
                else if (1020..=1023).contains(&c) || (1030..=1033).contains(&c) { w.rd(or0(pf(v))); }
                else if (1040..=1042).contains(&c) { w.rc((c - 1000) as u32); w.rd(or0(pf(v))); }
                else if c == 1070 { w.rc(70); w.rs(tu32(pint(v, 10)) & 0xffff); }
                else if c == 1071 { w.rc(71); w.rl(tu32(pint(v, 10))); }
            }
            list.push((ah, w.done()));
        }
        // màu thật (420) → EED của ACAD "RTTcAl" như ODA ghi cho DWG 2000
        if vv < 18 { if let (Some(tc), Some(&acad)) = (r.fv(420), self.app_h.get("ACAD").filter(|&&x| x != 0)) {
            let mut w = BW::new(); let str_ = |w: &mut BW, t: &str| { let a = enc_ansi(t); w.rc(0); w.rc(a.len() as u32); w.rc(0); w.rc(30); w.bytes(&a); };
            let c62 = r.fv(62).cloned().unwrap_or(V::S("7".into()));
            let aci = (tu32(pint(&c62, 10).abs())) & 0xff; str_(&mut w, "RTTcAl"); w.rc(70); w.rs(0x9200 | aci); w.rc(71); w.rl(0xc2000000 | (tu32(pint(tc, 10)) & 0xffffff)); str_(&mut w, "$$NoName$$");
            let a = w.done();
            if let Some(p) = list.iter().position(|x| x.0 == acad) { let ex = list.remove(p); let mut m = a; m.extend_from_slice(&ex.1); list.insert(0, (acad, m)); } else { list.insert(0, (acad, a)); }
        } }
        // mỗi ứng dụng một khối EED
        let mut i = 0; while i < list.len() { let mut j = list.len() - 1; while j > i { if list[j].0 == list[i].0 { let d = list.remove(j).1; list[i].1.extend_from_slice(&d); } j -= 1; } i += 1; }
        list
    }
    /// Đóng gói: phần dữ liệu + luồng handle → MS kích thước + byte + CRC
    fn pack(&self, h: u64, mut d: BW, hw: BW) {
        let vv = self.vv;
        if vv >= 21 { ss_close(&mut d); }
        let bitsize = d.pos;
        let mut pre: Option<BW> = None;
        if vv >= 24 { let nb = (bitsize + hw.pos + 7) >> 3; let mut p = BW::new(); p.msz(nb); p.umc((nb * 8 - bitsize) as u64); pre = Some(p); } else { d.patch_bitsize(bitsize as u32); }
        d.cat(&hw);
        let dn = (d.pos + 7) >> 3;
        let m = match pre { Some(p) => p, None => { let mut m = BW::new(); m.msz(dn); m } };
        let hn_ = (m.pos + 7) >> 3; let n = hn_ + dn;
        let mut o = Vec::with_capacity(n + 2); o.extend_from_slice(&m.done()[..hn_]); let dd = d.done(); o.extend_from_slice(&dd[..dn]);
        let crc = crc16(0xc0c1, &o); o.push((crc & 0xff) as u8); o.push((crc >> 8) as u8);
        self.out.borrow_mut().insert(h, o);
    }
    /// Bắt đầu một đối tượng: số kiểu, chỗ chừa bitsize, handle, EED
    fn begin(&self, ty: u32, h: u64, r: Option<&Rec>) -> BW {
        let vv = self.vv; let mut d = BW::new(); if vv >= 21 { d.ss = Some(Box::new(BW::new())); }
        d.ot(ty); d.at = d.pos; if vv < 24 { d.rl(0); }
        d.h(0, h);
        if let Some(r) = r { for (ah, data) in self.eed_of(r) { d.bs(data.len() as i32); d.h(5, ah); d.bytes(&data); } }
        d.bs(0);
        d
    }
    fn obj_start(&self, ty: u32, r: Option<&Rec>, h: u64) -> BW {
        let mut d = self.begin(ty, h, r); d.bl(r.map(|r| r.reactors.len()).unwrap_or(0) as i32);
        if self.vv >= 18 { d.b(if r.map(|r| r.xdict != 0).unwrap_or(false) { 0 } else { 1 }); } if self.vv >= 27 { d.b(0); }
        d
    }
    fn obj_handles(&self, r: Option<&Rec>, owner: Option<u64>) -> BW {
        let mut hw = BW::new(); hw.h(4, owner.unwrap_or_else(|| r.and_then(|r| r.owner).unwrap_or(0)));
        if let Some(r) = r { for &x in &r.reactors { hw.h(4, x); } }
        let xd = r.map(|r| r.xdict).unwrap_or(0); if self.vv < 18 || xd != 0 { hw.h(3, xd); }
        hw
    }
    fn ent_start(&self, ty: u32, r: &Rec, ctx: &Ctx) -> (BW, BW) {
        let vv = self.vv; let rh = r.h();
        let mut d = self.begin(ty, rh, Some(r));
        d.b(0);
        let nolinks = vv >= 18 || (ctx.prev == rh.wrapping_sub(1) && ctx.next == rh + 1);
        d.bb(ctx.mode); d.bl(r.reactors.len() as i32);
        if vv < 18 { d.b(if nolinks { 1 } else { 0 }); } else { d.b(if r.xdict != 0 { 0 } else { 1 }); }
        if vv >= 27 { d.b(if r.ty == "REGION" && self.o.regions.contains_key(&rh) { 1 } else { 0 }); }
        let ci = match r.fv(62) { None => 256, Some(v) => ti32(pint(v, 10)) };
        // độ trong suốt (440): cờ 0x2000, giá trị BL sau màu
        let ta = if vv >= 18 { r.fv(440).map(|v| tu32(pint(v, 10))) } else { None }; let tf = if ta.is_some() { 0x2000 } else { 0 };
        if vv >= 18 && r.fv(420).is_some() { d.bs(ti32((0x8000 | tf | (ci & 0xff)) as f64)); d.bl((0xc2000000u32 | (tu32(pint(r.fv(420).unwrap(), 10)) & 0xffffff)) as i32); } else { d.bs(ci | tf); }
        if let Some(t) = ta { d.bl(t as i32); }
        d.bd(r.n(48, 1.0));
        let lt = r.s(6, "BYLAYER").to_uppercase(); let lf = if lt == "BYLAYER" { 0 } else if lt == "BYBLOCK" { 1 } else if lt == "CONTINUOUS" { 2 } else if self.ltype_h.get(&lt).copied().unwrap_or(0) != 0 { 3 } else { 0 };
        let ph = r.hx(390); let pf = if ph != 0 { 3 } else if r.n(380, 0.0) == 1.0 { 2 } else if r.n(380, 0.0) == 2.0 { 1 } else { 0 }; // kiểu nét in theo tên
        let mh = if vv >= 21 { r.hx(347) } else { 0 };
        d.bb(lf); if vv >= 21 { d.bb(if mh != 0 { 3 } else { 0 }); d.rc(0); } d.bb(pf);
        if vv >= 24 { d.b(0); d.b(0); d.b(0); }
        d.bsf(r.n(60, 0.0)); d.rc(lw_idx(if r.has(370) { r.n(370, 0.0) } else { -1.0 }));
        let mut hw = BW::new();
        if ctx.mode == 0 { hw.h(4, ctx.owner); }
        for &x in &r.reactors { hw.h(4, x); }
        if vv < 18 || r.xdict != 0 { hw.h(3, r.xdict); }
        if !nolinks { hw.rel(rh, ctx.prev); hw.rel(rh, ctx.next); }
        hw.h(5, self.layer_h.get(&r.s(8, "0").to_uppercase()).copied().filter(|&x| x != 0).or_else(|| self.layer_h.get("0").copied()).unwrap_or(0));
        if lf == 3 { hw.h(5, self.ltype_h[&lt]); } if mh != 0 { hw.h(5, mh); } if pf == 3 { hw.h(5, ph); }
        (d, hw)
    }
    fn table_start(&self, ty: u32, r: &Rec, name: Option<String>) -> BW {
        let mut d = self.obj_start(ty, Some(r), r.h()); d.t(&name.unwrap_or_else(|| r.s(2, ""))); let x = self.xdep(r) != 0; d.b(1); if self.vv < 21 { d.bs(if x { 256 } else { 0 }); } d.b(x as u32); d // R2007+: hai bit này là BS 0 / 256
    }
    /// Bản ghi thuộc bản vẽ tham chiếu ngoài (tên "Xref|TÊN", mã 70 bit 16): handle BLOCK_HEADER của tham chiếu; 0 = không
    fn xdep(&self, r: &Rec) -> u64 {
        if matches!(r.ty.as_str(), "BLOCK_RECORD" | "VPORT") || ti32(r.n(70, 0.0)) & 16 == 0 { return 0; }
        let n = r.s(2, ""); match n.find('|') { Some(i) => self.br_h.get(&n[..i].to_uppercase()).copied().unwrap_or(0), None => 0 }
    }
    fn style_of(&self, r: &Rec) -> u64 { self.style_h.get(&r.s(7, "Standard").to_uppercase()).copied().filter(|&x| x != 0).or_else(|| self.style_h.get("STANDARD").copied()).unwrap_or(0) }
    fn dim_of(&self, r: &Rec) -> u64 { self.dim_h.get(&r.s(3, "Standard").to_uppercase()).copied().filter(|&x| x != 0).or_else(|| self.dim_h.get("STANDARD").copied()).unwrap_or(0) }

    fn text_data(&self, d: &mut BW, r: &Rec, att: bool) {
        let ip = r.p(10, Z3); let has_al = r.has(11); let ap = r.p(11, ip);
        let rot = r.n(50, 0.0) * D2R; let ht = r.n(40, 2.5); let wf = r.n(41, 1.0); let obl = r.n(51, 0.0) * D2R; let gen = if att && !r.emb.is_empty() { 0.0 } else { r.n(71, 0.0) }; let ha = r.n(72, 0.0); let va = r.n(if att { 74 } else { 73 }, 0.0);
        let z = |x: f64| x == 0.0 || x.is_nan();
        let mut df = 0u32; if z(ip.z) { df |= 1; } if !has_al { df |= 2; } if z(obl) { df |= 4; } if z(rot) { df |= 8; } if wf == 1.0 { df |= 0x10; } if z(gen) { df |= 0x20; } if z(ha) { df |= 0x40; } if z(va) { df |= 0x80; }
        d.rc(df); if df & 1 == 0 { d.rd(ip.z); } d.rd2(ip); if df & 2 == 0 { d.dd(ap.x, ip.x); d.dd(ap.y, ip.y); }
        d.be(r.ext()); d.bt(r.n(39, 0.0));
        if df & 4 == 0 { d.rd(obl); } if df & 8 == 0 { d.rd(rot); } d.rd(ht); if df & 0x10 == 0 { d.rd(wf); }
        d.t(&r.s(1, "")); if df & 0x20 == 0 { d.bsf(gen); } if df & 0x40 == 0 { d.bsf(ha); } if df & 0x80 == 0 { d.bsf(va); }
    }
    fn att_tail(&self, d: &mut BW, r: &Rec, def: bool) {
        let vv = self.vv; if vv >= 24 { d.rc(0); }
        if vv >= 32 {
            if r.emb.is_empty() { d.rc(1); } else { d.rc(if def { 4 } else { 2 }); self.att_mtext(d, r); }
        }
        d.t(&r.s(2, "")); d.bs(0); d.rc(tu32(r.n(70, 0.0))); if vv >= 21 { d.b(truthy(r.n(280, 0.0))); }
    }
    /// MTEXT nhúng (DWG 2018): phần chung từ entmode (chủ = handle 0, layer/nét/kiểu in theo layer), trường MTEXT, không chú giải
    fn att_mtext(&self, d: &mut BW, r: &Rec) {
        let e = Rec { ty: "MTEXT".into(), body: r.emb.clone(), ..Default::default() };
        d.bb(0); d.bl(0); d.b(1); d.b(0); d.bs(256); d.bd(1.0); d.bb(0); d.bb(0); d.bb(0); d.rc(0); d.b(0); d.b(0); d.b(0); d.bs(0); d.rc(29);
        let ip = e.p(10, Z3); d.bd3(ip); d.bd3(e.ext());
        let xd = if e.fv(11).is_some() { e.p(11, Z3) } else { p3(1.0, 0.0, 0.0) }; d.bd3(xd);
        let w = e.n(41, 0.0); let rh = e.n(46, 0.0); let ht = e.n(40, 2.5); let at = e.n(71, 1.0);
        d.bd(w); d.bd(rh); d.bd(ht); d.bsf(at); d.bsf(e.n(72, 5.0)); d.bd(0.0); d.bd(0.0);
        let mut txt: String = e.all(3).iter().map(|v| vstr(v)).collect(); txt.push_str(&e.s(1, "")); d.t(&txt);
        d.bsf(e.n(73, 1.0)); d.bd(e.n(44, 1.0)); d.b(0); d.bl(0);
        d.b(1); d.bs(4); d.b(1); d.bl(at as i32); d.bd3(xd); d.bd3(ip); d.bd(w); d.bd(rh); d.bd(0.0); d.bd(0.0); d.bs(0);
        d.bs(0);
    }

    /// Handle của MTEXT nhúng: chủ (0), layer, kiểu chữ, ứng dụng chú giải (0)
    fn att_mtext_h(&self, hw: &mut BW, r: &Rec) {
        if self.vv < 32 || r.emb.is_empty() { return; }
        hw.h(4, 0); hw.h(5, self.layer_h.get(&r.s(8, "0").to_uppercase()).copied().filter(|&x| x != 0).or_else(|| self.layer_h.get("0").copied()).unwrap_or(0));
        hw.h(5, self.style_of(r)); hw.h(5, 0);
    }
    /// Mã hoá phần riêng của đối tượng hình
    fn enc(&self, kind: &str, d: &mut BW, r: &Rec, hw: &mut BW, minsert: bool) {
        let vv = self.vv;
        match kind {
            "LINE" => { let a = r.p(10, Z3); let b = r.p(11, Z3); let zz = a.z == 0.0 && b.z == 0.0;
                d.b(if zz { 1 } else { 0 }); d.rd(a.x); d.dd(b.x, a.x); d.rd(a.y); d.dd(b.y, a.y); if !zz { d.rd(a.z); d.dd(b.z, a.z); } d.bt(r.n(39, 0.0)); d.be(r.ext()); }
            "RAY" | "XLINE" => { d.bd3(r.p(10, Z3)); d.bd3(r.p(11, Z3)); }
            "CIRCLE" => { d.bd3(r.p(10, Z3)); d.bd(r.n(40, 0.0)); d.bt(r.n(39, 0.0)); d.be(r.ext()); }
            "ARC" => { d.bd3(r.p(10, Z3)); d.bd(r.n(40, 0.0)); d.bt(r.n(39, 0.0)); d.be(r.ext()); d.bd(r.n(50, 0.0) * D2R); d.bd(r.n(51, 0.0) * D2R); }
            "POINT" => { let p = r.p(10, Z3); d.bd(p.x); d.bd(p.y); d.bd(p.z); d.bt(r.n(39, 0.0)); d.be(r.ext()); d.bd(r.n(50, 0.0) * D2R); }
            "ELLIPSE" => { d.bd3(r.p(10, Z3)); d.bd3(r.p(11, Z3)); d.bd3(r.ext()); d.bd(r.n(40, 1.0)); d.bd(r.n(41, 0.0)); d.bd(r.n(42, std::f64::consts::PI * 2.0)); }
            "SOLID" => { let d12 = r.p(12, Z3); let p: Vec<P3> = [10, 11, 12, 13].iter().map(|&c| r.p(c, d12)).collect(); d.bt(r.n(39, 0.0)); d.bd(p[0].z); for q in &p { d.rd2(*q); } d.be(r.ext()); }
            "TEXT" => { self.text_data(d, r, false); hw.h(5, self.style_of(r)); }
            "ATTRIB" => { self.text_data(d, r, true); self.att_tail(d, r, false); hw.h(5, self.style_of(r)); self.att_mtext_h(hw, r); }
            "ATTDEF" => { self.text_data(d, r, true); self.att_tail(d, r, true); if vv >= 24 { d.rc(0); } d.t(&r.s(3, "")); hw.h(5, self.style_of(r)); self.att_mtext_h(hw, r); }
            "MTEXT" => {
                d.bd3(r.p(10, Z3)); d.bd3(r.ext());
                let xd = if r.fv(11).is_some() { r.p(11, Z3) } else { let a = r.n(50, 0.0) * D2R; p3(a.cos(), a.sin(), 0.0) }; d.bd3(xd);
                d.bd(r.n(41, 0.0)); if vv >= 21 { d.bd(r.n(46, 0.0)); } d.bd(r.n(40, 2.5)); d.bsf(r.n(71, 1.0)); d.bsf(r.n(72, 1.0)); d.bd(r.n(42, 0.0)); d.bd(r.n(43, 0.0));
                let mut txt: String = r.all(3).iter().map(|v| vstr(v)).collect(); txt.push_str(&r.s(1, "")); d.t(&txt); d.bsf(r.n(73, 1.0)); d.bd(r.n(44, 1.0)); d.b(0);
                if vv >= 18 { let bg = ti32(r.n(90, 0.0)); d.bl(bg); if bg & 0x11 != 0 { d.bd(r.n(45, 1.5)); d.cmc(ti32(r.n(63, 7.0)), r.fv(421).map(|v| ti32(pint(v, 10)))); d.bl(ti32(r.n(441, 0.0))); } } // nền che
                hw.h(5, self.style_of(r));
                if vv >= 32 { d.b(1); d.bs(4); d.b(1); d.blf(r.n(71, 1.0)); d.bd3(xd); d.bd3(r.p(10, Z3)); d.bd(r.n(41, 0.0));
                    if r.emb.is_empty() { d.bd(r.n(46, 0.0)); d.bd(r.n(42, 0.0)); d.bd(r.n(43, 0.0)); d.bl(0); }
                    else { // chữ chia cột
                        let e = Rec { body: r.emb.clone(), prepped: true, ..Default::default() }; let ct = ti32(e.n(71, 0.0)); d.bd(e.n(41, 0.0)); d.bd(r.n(42, 0.0)); d.bd(r.n(43, 0.0)); d.bs(ct);
                        if ct != 0 { let hs = e.all(46); let k = if ct == 2 && truthy(e.n(73, 0.0)) == 0 { hs.len() as i32 } else { ti32(e.n(72, 0.0)) }; let auto = truthy(e.n(73, 0.0)); d.bl(k); d.bd(e.n(44, 0.0)); d.bd(e.n(45, 0.0)); d.b(auto); d.b(truthy(e.n(74, 0.0))); if auto == 0 && ct == 2 { for h in &hs { d.bd(js_number(h)); } } }
                    }
                    hw.h(5, 0); }
            }
            "LEADER" => {
                let xs = r.all(10); let ys = r.all(20); let zs = r.all(30); let pts: Vec<P3> = xs.iter().enumerate().map(|(i, x)| p3(js_number(x), ys.get(i).map(|y| or0(js_number(y))).unwrap_or(0.0), zs.get(i).map(|z| or0(js_number(z))).unwrap_or(0.0))).collect();
                d.b(0); d.bsf(r.n(73, 3.0)); d.bsf(r.n(72, 0.0)); d.bl(pts.len() as i32); for p in &pts { d.bd3(*p); }
                d.bd3(pts.first().copied().unwrap_or(Z3)); d.bd3(r.ext()); d.bd3(r.p(211, X3)); d.bd3(r.p(212, Z3)); d.bd3(r.p(213, Z3));
                if vv < 24 { d.bd(r.n(40, 0.0)); d.bd(r.n(41, 0.0)); }
                d.b(truthy(r.n(74, 1.0))); d.b(truthy(r.n(71, 1.0))); d.bs(0); d.b(0); d.b(0);
                let an = r.hx(340); hw.h(2, if self.all.contains_key(&an) { an } else { 0 }); hw.h(5, self.dim_of(r));
            }
            "MLINE" => {
                let vs = r.all(11).len(); d.bd(r.n(40, 1.0)); d.rc(tu32(r.n(70, 0.0))); d.bd3(r.p(10, Z3)); d.bd3(r.ext()); d.bsf(r.n(71, 1.0)); d.rc(tu32(r.n(73, 0.0))); d.bs(vs as i32);
                let g = &r.body; let mut i = g.iter().position(|x| x.0 == 11).unwrap_or(g.len());
                while i < g.len() { // 11/21, 12/22, 13/23: điểm, hướng đoạn, hướng vát; 74 + 41…: tham số nét; 75 + 42…: tham số tô
                    let (c, v) = &g[i];
                    match *c {
                        11 | 12 | 13 => { let y = g[i + 1..].iter().take(2).find(|x| x.0 == *c + 10).map(|x| or0(js_number(&x.1))).unwrap_or(0.0); d.bd3(p3(or0(js_number(v)), y, 0.0)); }
                        74 | 75 => d.bs(ti32(js_number(v))), 41 | 42 => d.bd(or0(js_number(v))), _ => {}
                    }
                    i += 1;
                }
                hw.h(5, r.hx(340));
            }
            "OLE2FRAME" => {
                d.bsf(r.n(70, 2.0)); d.bsf(r.n(71, 0.0));
                let hx: Vec<String> = r.all(310).iter().map(|v| vstr(v)).collect(); let n: usize = hx.iter().map(|s| s.trim().len() / 2).sum(); d.bl(n as i32);
                for s in &hx { d.bytes(&sent(s.trim())); }
                d.rc(0);
            }
            "LWPOLYLINE" => {
                let xs = r.all(10); let ys = r.all(20);
                let mut pts: Vec<(f64, f64, f64)> = xs.iter().enumerate().map(|(i, x)| (or0(pf(x)), ys.get(i).map(|y| or0(pf(y))).unwrap_or(0.0), 0.0)).collect();
                let mut ws: Vec<(f64, f64)> = vec![(0.0, 0.0); pts.len()]; // bề rộng đầu / cuối từng cạnh (40 / 41)
                { let mut i: i64 = -1; for (c, v) in &r.body { if *c == 10 { i += 1; } else if i >= 0 && (i as usize) < pts.len() { let k = i as usize; match *c { 42 => pts[k].2 = or0(pf(v)), 40 => ws[k].0 = or0(pf(v)), 41 => ws[k].1 = or0(pf(v)), _ => {} } } } }
                let nw = ws.iter().any(|w| w.0 != 0.0 || w.1 != 0.0);
                let fl70 = ti32(r.n(70, 0.0)); let cw = r.n(43, 0.0); let el = r.n(38, 0.0); let th = r.n(39, 0.0); let ex = r.ext();
                let nb = pts.iter().any(|p| p.2 != 0.0);
                let ids: Vec<i32> = if ver() >= 24 { r.all(91).iter().map(|v| ti32(js_number(v))).collect() } else { Vec::new() }; let ni = ids.len() == pts.len() && !ids.is_empty(); // mã định danh đỉnh (ràng buộc hình học)
                let mut fl = 0; if ni { fl |= 1024; } if fl70 & 1 != 0 { fl |= 512; } if fl70 & 128 != 0 { fl |= 256; } if cw != 0.0 { fl |= 4; } if el != 0.0 { fl |= 8; } if th != 0.0 { fl |= 2; } if !(ex.x == 0.0 && ex.y == 0.0 && ex.z == 1.0) { fl |= 1; } if nb { fl |= 16; } if nw { fl |= 32; }
                d.bs(fl); if fl & 4 != 0 { d.bd(cw); } if fl & 8 != 0 { d.bd(el); } if fl & 2 != 0 { d.bd(th); } if fl & 1 != 0 { d.bd3(ex); }
                d.bl(pts.len() as i32); if nb { d.bl(pts.len() as i32); } if ni { d.bl(ids.len() as i32); } if nw { d.bl(ws.len() as i32); }
                for i in 0..pts.len() { if i == 0 { d.rd2(p3(pts[0].0, pts[0].1, 0.0)); } else { d.dd(pts[i].0, pts[i - 1].0); d.dd(pts[i].1, pts[i - 1].1); } }
                if nb { for p in &pts { d.bd(p.2); } }
                if ni { for &i in &ids { d.bl(i); } }
                if nw { for w in &ws { d.bd(w.0); d.bd(w.1); } }
            }
            "VERTEX" if ti32(r.n(70, 0.0)) & 32 != 0 => { d.rc(tu32(r.n(70, 0.0))); d.bd3(r.p(10, Z3)); } // đỉnh của đa tuyến 3D
            "VERTEX" => {
                d.rc(tu32(r.n(70, 0.0))); let p = r.p(10, Z3); d.bd3(p3(p.x, p.y, 0.0)); let sw = r.n(40, 0.0); let ew = r.n(41, 0.0); if sw == ew && sw > 0.0 { d.bd(-sw); } else { d.bd(sw); d.bd(ew); }
                d.bd(r.n(42, 0.0)); if vv >= 24 { d.bl(0); } d.bd(r.n(50, 0.0) * D2R);
            }
            "POLYLINE" => {
                if ti32(r.n(70, 0.0)) & 8 != 0 { d.rc(0); d.rc(tu32(r.n(70, 0.0)) & 1); } // đa tuyến 3D
                else { d.bsf(r.n(70, 0.0)); d.bsf(r.n(75, 0.0)); d.bd(r.n(40, 0.0)); d.bd(r.n(41, 0.0)); d.bt(r.n(39, 0.0)); d.bd(r.p(10, Z3).z); d.be(r.ext()); }
                let e = Sub::default(); let a = self.sub_of.get(&r.h()).unwrap_or(&e);
                if vv >= 18 { d.bl(a.sub.len() as i32); for &x in &a.sub { hw.h(3, self.recs[x].h()); } } else { hw.h(4, a.sub.first().map(|&x| self.recs[x].h()).unwrap_or(0)); hw.h(4, a.sub.last().map(|&x| self.recs[x].h()).unwrap_or(0)); }
                hw.h(3, a.seq.map(|x| self.recs[x].h()).unwrap_or(0));
            }
            "SPLINE" => {
                let fl = ti32(r.n(70, 0.0)); let deg = r.n(71, 3.0); let knots: Vec<f64> = r.all(40).iter().map(|v| js_number(v)).collect();
                let cx = r.all(10); let cy = r.all(20); let cz = r.all(30); let wts: Vec<f64> = r.all(41).iter().map(|v| js_number(v)).collect();
                let num0 = |v: Option<&&V>| v.map(|x| or0(js_number(x))).unwrap_or(0.0);
                let ctrl: Vec<P3> = cx.iter().enumerate().map(|(i, x)| p3(js_number(x), num0(cy.get(i)), num0(cz.get(i)))).collect();
                let kpb = if fl & 32 != 0 { 0 } else if fl & 64 != 0 { 1 } else if fl & 128 != 0 { 2 } else { -1 };
                let native = fl & 1024 != 0 && fl & 1 == 0 && deg == 3.0 && r.fv(11).is_some() && (kpb == 0 || (kpb > 0 && vv >= 27)); // spline "Fit" hở: ghi điểm đi qua + tiếp tuyến như AutoCAD
                if !ctrl.is_empty() && !native {
                    let rat = fl & 4 != 0 && wts.len() == ctrl.len();
                    d.bl(1); if vv >= 27 { d.bl(if fl & 4 != 0 { 4 } else { 0 }); d.bl(15); } d.blf(deg); d.b(rat as u32); d.b((fl & 1 != 0) as u32); d.b((fl & 2 != 0) as u32); d.bd(r.n(42, 1e-10)); d.bd(r.n(43, 1e-10));
                    d.bl(knots.len() as i32); d.bl(ctrl.len() as i32); d.b(rat as u32);
                    for k in &knots { d.bd(*k); } for (i, p) in ctrl.iter().enumerate() { d.bd3(*p); if rat { d.bd(wts[i]); } }
                } else {
                    let fx = r.all(11); let fy = r.all(21); let fz = r.all(31); let fit: Vec<P3> = fx.iter().enumerate().map(|(i, x)| p3(js_number(x), num0(fy.get(i)), num0(fz.get(i)))).collect();
                    d.bl(if vv >= 27 { 1 } else { 2 }); if vv >= 27 { d.bl(9); /* điểm đi qua (1) + dùng cách chia tham số (8), như AutoCAD ghi */ d.bl(kpb.max(0)); } d.blf(deg); d.bd(r.n(44, 1e-10)); d.bd3(r.p(12, Z3)); d.bd3(r.p(13, Z3)); d.bl(fit.len() as i32); for p in &fit { d.bd3(*p); }
                }
            }
            "INSERT" | "ACAD_TABLE" => {
                let ip = r.p(10, Z3); let sx = r.n(41, 1.0); let sy = r.n(42, 1.0); let sz = r.n(43, 1.0);
                d.bd3(ip);
                if sx == 1.0 && sy == 1.0 && sz == 1.0 { d.bb(3); }
                else if sx == 1.0 { d.bb(1); d.dd(sy, 1.0); d.dd(sz, 1.0); }
                else if sx == sy && sx == sz { d.bb(2); d.rd(sx); }
                else { d.bb(0); d.rd(sx); d.dd(sy, sx); d.dd(sz, sx); }
                d.bd(r.n(50, 0.0) * D2R); d.bd3(r.ext());
                let att = self.sub_of.get(&r.h()).filter(|s| !s.sub.is_empty());
                d.b(att.is_some() as u32); if vv >= 18 { if let Some(a) = att { d.bl(a.sub.len() as i32); } }
                if minsert { d.bsf(r.n(70, 1.0)); d.bsf(r.n(71, 1.0)); d.bd(r.n(44, 0.0)); d.bd(r.n(45, 0.0)); }
                hw.h(5, self.br_h.get(&r.s(2, "").to_uppercase()).copied().unwrap_or(0)); if kind == "ACAD_TABLE" { self.enc_table(d, r, hw); }
                if let Some(a) = att { if vv >= 18 { for &x in &a.sub { hw.h(3, self.recs[x].h()); } } else { hw.h(4, self.recs[a.sub[0]].h()); hw.h(4, self.recs[*a.sub.last().unwrap()].h()); } hw.h(3, a.seq.map(|x| self.recs[x].h()).unwrap_or(0)); }
            }
            "DIMENSION" => {
                let f = ti32(r.n(70, 0.0)); let t = f & 7; let p = |c: i32| r.p(c, Z3);
                if vv >= 24 { d.rc(0); }
                d.bd3(r.ext()); d.rd2(p(11)); d.bd(p(11).z);
                d.rc((if f & 128 != 0 { 0 } else { 1 }) | (if f & 32 != 0 { 2 } else { 0 }) | (if f & 64 != 0 { 4 } else { 0 }) | 8);
                d.t(&r.s(1, "")); d.bd(r.n(53, 0.0) * D2R); d.bd(r.n(51, 0.0) * D2R); d.bd3(p3(1.0, 1.0, 1.0)); d.bd(0.0);
                d.bsf(r.n(71, 5.0)); d.bsf(r.n(72, 1.0)); d.bd(r.n(41, 1.0)); d.bd(r.n(42, 0.0));
                if vv >= 21 { d.b(0); d.b(truthy(r.n(74, 0.0))); d.b(truthy(r.n(75, 0.0))); }
                d.rd2(p(12));
                match t {
                    0 => { d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(10)); d.bd(r.n(52, 0.0) * D2R); d.bd(r.n(50, 0.0) * D2R); }
                    1 => { d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(10)); d.bd(r.n(52, 0.0) * D2R); }
                    2 => { d.rd2(p(16)); d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(15)); d.bd3(p(10)); }
                    4 => { d.bd3(p(10)); d.bd3(p(15)); d.bd(r.n(40, 0.0)); }
                    3 => { d.bd3(p(15)); d.bd3(p(10)); d.bd(r.n(40, 0.0)); }
                    5 => { d.bd3(p(10)); d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(15)); }
                    6 => { d.bd3(p(10)); d.bd3(p(13)); d.bd3(p(14)); d.rc(if f & 64 != 0 { 1 } else { 0 }); }
                    _ => {}
                }
                hw.h(5, self.dim_of(r));
                hw.h(5, self.br_h.get(&r.s(2, "").to_uppercase()).copied().unwrap_or(0));
            }
            "TOLERANCE" => { d.bd3(r.p(10, Z3)); d.bd3(r.p(11, X3)); d.bd3(r.ext()); d.t(&r.s(1, "")); hw.h(5, self.dim_of(r)); }
            "VIEWPORT" => {
                d.bd3(r.p(10, Z3)); d.bd(r.n(40, 0.0)); d.bd(r.n(41, 0.0));
                d.bd3(r.p(17, Z3)); d.bd3(r.p(16, EZ)); d.bd(r.n(51, 0.0) * D2R); d.bd(r.n(45, 0.0)); d.bd(r.n(42, 50.0)); d.bd(r.n(43, 0.0)); d.bd(r.n(44, 0.0)); d.bd(r.n(50, 0.0) * D2R);
                let d10 = p3(10.0, 10.0, 0.0);
                d.rd2(r.p(12, Z3)); d.rd2(r.p(13, Z3)); d.rd2(r.p(14, d10)); d.rd2(r.p(15, d10)); d.bsf(r.n(72, 1000.0));
                if vv >= 21 { d.bsf(r.n(61, 5.0)); }
                let frz: Vec<u64> = r.all(331).iter().map(|v| pint(v, 16)).filter(|x| x.is_finite()).map(hn).filter(|h| self.all.contains_key(h)).collect();
                d.bl(frz.len() as i32); d.blf(r.n(90, 0.0)); d.t(&r.s(1, "")); d.rc(tu32(r.n(281, 0.0))); d.b(truthy(r.n(74, 0.0))); d.b(truthy(r.n(71, 1.0)));
                d.bd3(r.p(110, Z3)); d.bd3(r.axis(111, X3)); d.bd3(r.axis(112, Y3)); d.bd(r.n(146, 0.0)); d.bsf(r.n(79, 0.0));
                if vv >= 18 { d.bsf(r.n(170, 0.0)); }
                if vv >= 21 { d.b(truthy(r.n(292, 1.0))); d.rc(tu32(r.n(282, 1.0))); d.bd(r.n(141, 0.0)); d.bd(r.n(142, 0.0)); d.cmc(if r.fv(63).is_some() { ti32(r.n(63, 0.0)) } else { 256 }, None); }
                for h in &frz { hw.h(5, *h); }
                let clip = r.hx(340); hw.h(5, if self.all.contains_key(&clip) { clip } else { 0 });
                if vv < 18 { hw.h(5, self.vx.iter().find(|x| x.0 == r.h()).map_or(0, |x| x.1)); } hw.h(5, r.hx(345)); hw.h(5, 0);
                if vv >= 21 { hw.h(4, 0); hw.h(5, r.hx(348)); hw.h(4, 0); hw.h(3, 0); }
            }
            "HATCH" => self.hatch(d, r, hw),
            "REGION" => {
                let rg = self.o.regions.get(&r.h());
                let p0 = rg.map(|x| x.p0).unwrap_or((0.0, 0.0));
                if vv < 27 {
                    let data = rg.and_then(|x| x.inline.as_ref());
                    match data {
                        None => d.b(1),
                        Some(data) if vv < 18 => { d.b(0); d.b(1); d.bs(1); for c in data.chunks(4096) { d.bl(c.len() as i32); d.bytes(c); } d.bl(0); }
                        Some(data) => { d.b(0); d.b(0); d.bs(2); d.bytes(data); }
                    }
                }
                d.b(1); d.b(1); d.bd(p0.0); d.bd(p0.1); d.bd(0.0); d.bl(4); d.b(0); d.bl(0); d.b(1);
                if vv >= 21 { d.bl(0); }
                if vv >= 27 { d.b(0); d.bl(0); d.bs(0); d.bs(0); for _ in 0..8 { d.rc(0); } d.bl(0); }
            }
            "MULTILEADER" => enc_mlead(d, hw, &r.body, vv),
            "PDFUNDERLAY" => {
                let nz = p3(r.n(210, 0.0), r.n(220, 0.0), r.n(230, 1.0)); d.bd3(nz); d.bd3(r.p(10, Z3)); d.bd(r.n(50, 0.0).to_radians()); d.bd3(p3(r.n(41, 1.0), r.n(42, 1.0), r.n(43, 1.0)));
                d.rc(tu32(r.n(280, 2.0))); d.rc(tu32(r.n(281, 100.0))); d.rc(tu32(r.n(282, 0.0))); let (xs, ys) = (r.all(11), r.all(21)); d.bl(xs.len() as i32); for k in 0..xs.len() { d.rd2(p3(or0(pf(xs[k])), ys.get(k).map(|y| or0(pf(y))).unwrap_or(0.0), 0.0)); }
                hw.h(5, r.hx(340));
            }
            "WIPEOUT" | "IMAGE" => {
                d.blf(r.n(90, 0.0)); d.bd3(r.p(10, Z3)); d.bd3(r.p(11, X3)); d.bd3(r.p(12, Y3)); d.rd2(r.p(13, p3(1.0, 1.0, 0.0)));
                d.bsf(r.n(70, 7.0)); d.b(truthy(r.n(280, 1.0))); d.rc(tu32(r.n(281, 50.0))); d.rc(tu32(r.n(282, 50.0))); d.rc(tu32(r.n(283, 0.0))); if vv >= 24 { d.b(truthy(r.n(290, 0.0))); }
                let mut xs: Vec<&V> = r.all(14); let mut ys: Vec<&V> = r.all(24);
                if xs.len() > 3 && pf(xs[0]) == pf(xs[xs.len() - 1]) && !ys.is_empty() && pf(ys[0]) == pf(ys[ys.len() - 1]) { xs.pop(); ys.pop(); }
                let ct = if xs.len() == 2 && r.n(71, 2.0) == 1.0 { 1 } else { 2 }; d.bs(ct);
                if ct == 2 { d.bl(xs.len() as i32); } for k in 0..xs.len() { d.rd2(p3(or0(pf(xs[k])), ys.get(k).map(|y| or0(pf(y))).unwrap_or(0.0), 0.0)); }
                if kind == "IMAGE" { hw.h(5, r.hx(340)); hw.h(3, r.hx(360)); } else { hw.h(5, 0); hw.h(3, 0); }
            }
            "BLOCK" => d.t(&r.s(2, "")),
            _ => {}
        }
    }

    fn hatch(&self, d: &mut BW, r: &Rec, hw: &mut BW) {
        let vv = self.vv; let g = &r.body; let mut i: usize;
        let at = |i: usize, c: i32| -> Option<usize> { (i..g.len()).find(|&k| g[k].0 == c) };
        let take = |i: &mut usize, c: i32| -> Option<&V> { let k = at(*i, c)?; *i = k + 1; Some(&g[k].1) };
        let nn = |i: &mut usize, c: i32, def: f64| -> f64 { match take(i, c) { None => def, Some(v) => { let x = pf(v); if x.is_finite() { x } else { def } } } };
        let pt2 = |i: &mut usize, c: i32| -> P3 { let x = nn(i, c, 0.0); let y = nn(i, c + 10, 0.0); p3(x, y, 0.0) };
        if vv >= 18 {
            let gr = r.n(450, 0.0); d.blf(gr); d.blf(r.n(451, 0.0)); d.bd(if gr != 0.0 || r.n(70, 0.0) != 0.0 { r.n(460, 0.0) } else { 0.19999999999971263 }); d.bd(r.n(461, 0.0)); d.blf(if gr != 0.0 { r.n(452, 0.0) } else { 1.0 }); d.bd(r.n(462, 0.0));
            let nc = if gr != 0.0 { r.n(453, 0.0) } else { 0.0 }; d.blf(nc);
            let mut cs: Vec<(f64, i32, Option<i32>)> = Vec::new();
            for (c, v) in &r.body { if *c == 463 { cs.push((or0(pf(v)), 7, None)); } else if *c == 63 { if let Some(l) = cs.last_mut() { l.1 = ti32(pint(v, 10)); } } else if *c == 421 { if let Some(l) = cs.last_mut() { l.2 = Some(ti32(pint(v, 10))); } } }
            for k in 0..cnt(nc) { let c = cs.get(k).cloned().unwrap_or((0.0, 7, None)); d.bd(c.0); d.cmc(c.1, c.2); }
            d.t(&if gr != 0.0 { r.s(470, "") } else { String::new() });
        }
        d.bd(r.p(10, Z3).z); d.bd3(r.ext()); d.t(&r.s(2, "SOLID")); let solid = truthy(r.n(70, 0.0)); d.b(solid); d.b(truthy(r.n(71, 0.0)));
        i = at(0, 91).map(|k| k + 1).unwrap_or(0); let np = if i > 0 { ti32(or0(pint(&g[i - 1].1, 10))) } else { 0 }; d.bl(np);
        let mut derived = false; let mut srcs: Vec<Vec<u64>> = Vec::new();
        for _ in 0..np.max(0) {
            let fl = nn(&mut i, 92, 0.0); let fli = ti32(fl); if fli & 4 != 0 { derived = true; } d.blf(fl);
            if fli & 2 != 0 {
                let hb = nn(&mut i, 72, 0.0); let cl = nn(&mut i, 73, 0.0); let nv = nn(&mut i, 93, 0.0); d.b(truthy(hb)); d.b(truthy(cl)); d.blf(nv);
                for _ in 0..cnt(nv) { let p = pt2(&mut i, 10); d.rd2(p); if truthy(hb) != 0 { let b = nn(&mut i, 42, 0.0); d.bd(b); } }
            } else {
                let ne = nn(&mut i, 93, 0.0); d.blf(ne);
                for _ in 0..cnt(ne) {
                    let t = nn(&mut i, 72, 0.0); d.rc(tu32(t));
                    match if t == 1.0 { 1 } else if t == 2.0 { 2 } else if t == 3.0 { 3 } else if t == 4.0 { 4 } else { 0 } {
                        1 => { let a = pt2(&mut i, 10); d.rd2(a); let b = pt2(&mut i, 11); d.rd2(b); }
                        2 => { let a = pt2(&mut i, 10); d.rd2(a); let x = nn(&mut i, 40, 0.0); d.bd(x); let x = nn(&mut i, 50, 0.0) * D2R; d.bd(x); let x = nn(&mut i, 51, 0.0) * D2R; d.bd(x); let x = nn(&mut i, 73, 0.0); d.b(truthy(x)); }
                        3 => { let a = pt2(&mut i, 10); d.rd2(a); let b = pt2(&mut i, 11); d.rd2(b); let x = nn(&mut i, 40, 0.0); d.bd(x); let x = nn(&mut i, 50, 0.0) * D2R; d.bd(x); let x = nn(&mut i, 51, 0.0) * D2R; d.bd(x); let x = nn(&mut i, 73, 0.0); d.b(truthy(x)); }
                        4 => {
                            let dg = nn(&mut i, 94, 0.0); let rat = nn(&mut i, 73, 0.0); let per = nn(&mut i, 74, 0.0); let nk = nn(&mut i, 95, 0.0); let nc = nn(&mut i, 96, 0.0);
                            d.blf(dg); d.b(truthy(rat)); d.b(truthy(per)); d.blf(nk); d.blf(nc);
                            for _ in 0..cnt(nk) { let x = nn(&mut i, 40, 0.0); d.bd(x); }
                            for _ in 0..cnt(nc) { let p = pt2(&mut i, 10); d.rd2(p); if truthy(rat) != 0 { let x = nn(&mut i, 42, 0.0); d.bd(x); } }
                        }
                        _ => {}
                    }
                }
            }
            let ns = nn(&mut i, 97, 0.0); d.blf(ns); let mut s = Vec::new(); for _ in 0..cnt(ns) { s.push(hn(take(&mut i, 330).map(|v| pint(v, 16)).unwrap_or(0.0))); } srcs.push(s);
        }
        let x = nn(&mut i, 75, 0.0); d.bsf(x); let x = nn(&mut i, 76, 1.0); d.bsf(x);
        if solid == 0 {
            let x = nn(&mut i, 52, 0.0) * D2R; d.bd(x); let x = nn(&mut i, 41, 1.0); d.bd(x); let x = nn(&mut i, 77, 0.0); d.b(truthy(x)); let nl = nn(&mut i, 78, 0.0); d.bsf(nl);
            for _ in 0..cnt(nl) { let x = nn(&mut i, 53, 0.0) * D2R; d.bd(x); for c in [43, 44, 45, 46] { let x = nn(&mut i, c, 0.0); d.bd(x); } let nd = nn(&mut i, 79, 0.0); d.bsf(nd); for _ in 0..cnt(nd) { let x = nn(&mut i, 49, 0.0); d.bd(x); } }
        }
        if derived { d.bd(r.n(47, 1.0)); }
        let k98 = at(i, 98); i = match k98 { None => g.len(), Some(k) => k + 1 }; let ns = match k98 { None => 0, Some(k) => ti32(or0(pint(&g[k].1, 10))) }; d.bl(ns);
        for _ in 0..ns.max(0) { let p = pt2(&mut i, 10); d.rd2(p); }
        for s in &srcs { for h in s { hw.h(4, if self.all.contains_key(h) { *h } else { 0 }); } }
    }

    /// Phần bảng của ACAD_TABLE (sau phần INSERT); đời từ 2010 ghi dạng nội dung
    fn enc_table(&self, d: &mut BW, r: &Rec, hw: &mut BW) {
        let (o, c) = match r.emb.iter().position(|x| x.0 == 100 && vstr(&x.1) == "AcDbLinkedData") { Some(k) => (&r.emb[..k], Some(&r.emb[k..])), None => (&r.emb[..], None) };
        let sh = o.iter().find(|x| x.0 == 342).map_or(0, |x| hn(pint(&x.1, 16))); let st = self.all.get(&sh).map(|&i| { let q = &self.recs[i]; crate::tbc::Sty { up: q.n(70, 0.0) != 0.0, title: q.n(280, 0.0) != 0.0, head: q.n(281, 0.0) != 0.0 } }).unwrap_or_default();
        let Some(t) = crate::tbc::from_old(o, &st) else { return }; let c = c.filter(|c| self.vv >= 24 && crate::tbl::encode("TABLECONTENT", c, self.vv, &mut BW::new(), &mut BW::new())); // nội dung sai cấu trúc: tạo lại từ dạng cũ
        let _ok = if self.vv >= 24 { t.embed(c, &st, self.vv, d, hw) } else { t.bits(self.vv, d, hw) }; debug_assert!(_ok);
    }

    /// Ghi một đối tượng hình (và con của nó)
    fn write_ent(&self, ri: usize, ctx: Ctx) -> bool {
        let r = &self.recs[ri]; let mut ty = r.ty.clone(); let mut dt: Option<&str> = None;
        if ty == "DIMENSION" { let t = DIM_T[(ti32(r.n(70, 0.0)) & 7) as usize]; dt = Some(t); ty = t.into(); }
        if ty == "INSERT" && (r.n(70, 1.0) > 1.0 || r.n(71, 1.0) > 1.0) { ty = "MINSERT".into(); }
        let f70 = ti32(self.recs[ri].n(70, 0.0)); let tn = if ty == "POLYLINE" && f70 & 8 != 0 { 16 } else if ty == "VERTEX" && f70 & 32 != 0 { 11 } else { self.type_num(&ty) }; let kind: String = if dt.is_some() { "DIMENSION".into() } else if ty == "MINSERT" { "INSERT".into() } else { ty.clone() };
        if tn == 0 || !has_enc(&kind) { return false; }
        let (mut d, mut hw) = self.ent_start(tn, r, &ctx);
        self.enc(&kind, &mut d, r, &mut hw, ty == "MINSERT");
        let rh = r.h();
        self.pack(rh, d, hw);
        if let Some(sub) = self.sub_of.get(&rh) {
            if !sub.sub.is_empty() || sub.seq.is_some() {
                let s: Vec<usize> = sub.sub.iter().copied().filter(|&x| self.type_num(&self.recs[x].ty) != 0).collect(); let seq = sub.seq;
                for k in 0..s.len() { let prev = if k > 0 { self.recs[s[k - 1]].h() } else { 0 }; let next = if k + 1 < s.len() { self.recs[s[k + 1]].h() } else { 0 }; self.write_ent(s[k], Ctx { mode: 0, owner: rh, prev, next }); }
                if let Some(q) = seq { self.write_ent(q, Ctx { mode: 0, owner: rh, prev: 0, next: 0 }); }
            }
        }
        true
    }

    fn write_block(&mut self, bri: usize) {
        let vv = self.vv; let brh = self.recs[bri].h();
        let be = self.block_ents.get(&Some(brh)).cloned().unwrap_or_default();
        let mode = if Some(brh) == self.ms_h { 2 } else if Some(brh) == self.ps_h { 1 } else { 0 };
        let list: Vec<usize> = self.lists.get(&Some(brh)).cloned().unwrap_or_default().into_iter().filter(|&x| { let r = &self.recs[x]; let mut t = r.ty.clone(); if t == "DIMENSION" { t = DIM_T[(ti32(r.n(70, 0.0)) & 7) as usize].into(); } self.type_num(&t) != 0 && (has_enc(&r.ty) || t.starts_with("DIMENSION")) }).collect();
        let blk_h = match be.blk { Some(i) => self.recs[i].h(), None => self.new_h() }; let end_h = match be.end { Some(i) => self.recs[i].h(), None => self.new_h() };
        let name = self.recs[bri].s(2, "");
        let blk_i = match be.blk { Some(i) => i, None => { let mut r = Rec::new("BLOCK", vec![(5, V::S(format!("{:x}", blk_h))), (330, V::S(format!("{:x}", brh))), (8, V::S("0".into())), (2, V::S(name.clone()))]); r.prep(); self.recs.push(r); self.recs.len() - 1 } };
        let end_i = match be.end { Some(i) => i, None => { let mut r = Rec::new("ENDBLK", vec![(5, V::S(format!("{:x}", end_h))), (330, V::S(format!("{:x}", brh))), (8, V::S("0".into()))]); r.prep(); self.recs.push(r); self.recs.len() - 1 } };
        self.write_ent(blk_i, Ctx { mode, owner: brh, prev: 0, next: 0 });
        self.write_ent(end_i, Ctx { mode, owner: brh, prev: 0, next: 0 });
        for k in 0..list.len() { let prev = if k > 0 { self.recs[list[k - 1]].h() } else { 0 }; let next = if k + 1 < list.len() { self.recs[list[k + 1]].h() } else { 0 }; self.write_ent(list[k], Ctx { mode, owner: brh, prev, next }); }
        // BLOCK_HEADER
        let bfl = be.blk.map(|i| ti32(self.recs[i].n(70, 0.0))).unwrap_or(0);
        let up = name.to_uppercase(); let anon = name.starts_with('*') && !(up.starts_with("*MODEL_SPACE") || up.starts_with("*PAPER_SPACE"));
        let nm = if anon { name.trim_end_matches(|c: char| c.is_ascii_digit()).to_string() } else { name.clone() };
        let br = &self.recs[bri];
        let mut d = self.table_start(tnum("BLOCK_HEADER"), br, if anon { Some(nm) } else { None });
        d.b((anon || bfl & 1 != 0) as u32); d.b((bfl & 2 != 0) as u32); let (xr, ov) = (bfl & 12 != 0, bfl & 8 != 0); d.b(xr as u32); d.b(ov as u32); d.b((xr && be.blk.map(|i| self.recs[i].n(71, 0.0)).unwrap_or(0.0) == 1.0) as u32);
        if vv >= 18 && !xr { d.bl(list.len() as i32); }
        d.bd3(be.blk.map(|i| self.recs[i].p(10, Z3)).unwrap_or(Z3)); d.t(&if xr { be.blk.map(|i| self.recs[i].s(1, "")).unwrap_or_default() } else { String::new() });
        let ins = self.inserts_of.get(&brh).cloned().unwrap_or_default(); for _ in 0..ins.len() { d.rc(1); } d.rc(0);
        d.t(""); d.bl(0);
        if vv >= 21 { d.bsf(br.n(70, 0.0)); d.b(truthy(br.n(280, 1.0))); d.rc(tu32(br.n(281, 0.0))); }
        let mut hw = self.obj_handles(Some(br), Some(self.ctl("BLOCK_RECORD")));
        hw.h(5, 0); hw.h(3, blk_h);
        if vv >= 18 { if !xr { for &x in &list { hw.h(3, self.recs[x].h()); } } } else if !xr { hw.h(4, list.first().map(|&x| self.recs[x].h()).unwrap_or(0)); hw.h(4, list.last().map(|&x| self.recs[x].h()).unwrap_or(0)); }
        hw.h(3, end_h);
        for h in &ins { hw.h(4, *h); }
        hw.h(5, br.hx(340));
        self.pack(brh, d, hw);
    }

    /// Bảng VX: bản ghi đầu trống, rồi khung tổng (tên "1") và các khung nhìn nối tiếp nhau
    fn write_vx(&self) {
        let c = self.vx_ctl; let mut d = self.obj_start(tnum("VX_CONTROL"), None, c); d.bl(self.vx.len() as i32);
        let mut hw = self.obj_handles(None, Some(0)); for x in &self.vx { hw.h(2, x.1); } self.pack(c, d, hw);
        for (i, &(vp, h)) in self.vx.iter().enumerate() {
            let mut d = self.obj_start(tnum("VX"), None, h); d.t(if i == 1 { "1" } else { "" }); d.b(1); d.bs(0); d.b(0); d.b(1);
            let mut hw = self.obj_handles(None, Some(c)); hw.h(5, 0); hw.h(4, vp); hw.h(5, if i == 0 { 0 } else { self.vx.get(i + 1).map_or(0, |x| x.1) }); self.pack(h, d, hw);
        }
    }
    fn control(&self, tname: &str, ty: u32, _x: bool) -> u64 {
        let t = self.tables.get(tname); let ri = t.map(|t| t.ctl);
        let h = match ri { Some(i) => self.recs[i].h(), None => self.new_h() };
        let mut items: Vec<u64> = self.tables.get(tname).map(|t| t.items.iter().map(|&i| self.recs[i].h()).collect()).unwrap_or_default();
        let mut tail: Option<[Option<u64>; 2]> = None;
        if tname == "LTYPE" { let (a, b) = (self.lt_bylayer, self.lt_byblock); items.retain(|&h| Some(h) != a && Some(h) != b); tail = Some([b, a]); }
        if tname == "BLOCK_RECORD" { let (a, b) = (self.ms_h, self.ps_h); items.retain(|&h| Some(h) != a && Some(h) != b); tail = Some([a, b]); }
        let r = ri.map(|i| &self.recs[i]);
        let mut d = self.obj_start(ty, r, h); d.bl(items.len() as i32);
        if ty == tnum("DIMSTYLE_CONTROL") { d.rc(0); }
        let mut hw = self.obj_handles(r, Some(0));
        for x in &items { hw.h(2, *x); }
        if let Some(tl) = tail { for x in tl { hw.h(3, x.unwrap_or(0)); } }
        self.pack(h, d, hw); h
    }

    fn dim_from(&self, r: Option<&Rec>) -> Dim {
        let mut v = Dim::def();
        if let Some(r) = r { for (k, c, _) in DIMDEF.iter() { if k.is_empty() { continue; } let x = if *c == 70 { r.all(70).get(1).copied() } else { r.fv(*c) }; if let Some(x) = x { v.set(k, x); } } } // 70 lần đầu là cờ của bản ghi, lần hai là DIMTFILLCLR
        v
    }

    fn write_tables(&self) {
        let vv = self.vv;
        let items = |w: &Writer, n: &str| w.tables.get(n).map(|t| t.items.clone()).unwrap_or_default();
        for ri in items(self, "LAYER") {
            let r = &self.recs[ri]; let mut d = self.table_start(tnum("LAYER"), r, None); let f70 = ti32(r.n(70, 0.0)); let mut col = r.n(62, 7.0); let off = col < 0.0; col = col.abs(); if col == 0.0 || col.is_nan() { col = 7.0; }
            let plot = if r.fv(290).is_none() { 1.0 } else { r.n(290, 0.0) };
            d.bs(((f70 & 1 != 0) as i32) | (if off { 2 } else { 0 }) | (if f70 & 2 != 0 { 4 } else { 0 }) | (if f70 & 4 != 0 { 8 } else { 0 }) | (if truthy(plot) != 0 { 16 } else { 0 }) | ((lw_idx(if r.has(370) { r.n(370, 0.0) } else { -3.0 }) as i32) << 5));
            d.cmc(ti32(col), r.fv(420).map(|v| ti32(pint(v, 10)) & 0xffffff));
            let mut hw = self.obj_handles(Some(r), Some(self.ctl("LAYER"))); hw.h(5, self.xdep(r)); hw.h(5, r.hx(390)); if vv >= 21 { hw.h(5, r.hx(347)); }
            hw.h(5, self.ltype_h.get(&r.s(6, "Continuous").to_uppercase()).copied().filter(|&x| x != 0).or(self.lt_cont).unwrap_or(0)); if vv >= 27 { hw.h(5, 0); }
            let h = r.h(); self.pack(h, d, hw);
        }
        for ri in items(self, "LTYPE") {
            let r = &self.recs[ri]; let mut d = self.table_start(tnum("LTYPE"), r, None); let dash: Vec<f64> = r.all(49).iter().map(|v| js_number(v)).collect();
            d.t(&r.s(3, "")); d.bd(r.n(40, 0.0)); d.rc(tu32(r.n(72, 65.0))); d.rc(dash.len() as u32);
            for x in &dash { d.bd(*x); d.bs(0); d.rd(0.0); d.rd(0.0); d.bd(0.0); d.bd(0.0); d.bs(0); }
            if vv < 21 { for _ in 0..256 { d.rc(0); } }
            let mut hw = self.obj_handles(Some(r), Some(self.ctl("LTYPE"))); hw.h(5, self.xdep(r)); for _ in 0..dash.len() { hw.h(5, 0); }
            let h = r.h(); self.pack(h, d, hw);
        }
        for ri in items(self, "STYLE") {
            let r = &self.recs[ri]; let mut d = self.table_start(tnum("STYLE"), r, None); let f = ti32(r.n(70, 0.0));
            d.b((f & 1 != 0) as u32); d.b((f & 4 != 0) as u32); d.bd(r.n(40, 0.0)); d.bd(r.n(41, 1.0)); d.bd(r.n(50, 0.0) * D2R); d.rc(tu32(r.n(71, 0.0)));
            let cur = vv >= 18 && self.hv.contains_key("$TEXTSIZE") && r.s(2, "").to_uppercase() == self.hv_s("$TEXTSTYLE", 7, "Standard").to_uppercase();
            d.bd(if cur { self.hv_n("$TEXTSIZE", 40, 2.5) } else { r.n(42, 2.5) }); d.t(&r.s(3, "")); d.t(&r.s(4, ""));
            let mut hw = self.obj_handles(Some(r), Some(self.ctl("STYLE"))); hw.h(5, self.xdep(r)); let h = r.h(); self.pack(h, d, hw);
        }
        for ri in items(self, "APPID") { let r = &self.recs[ri]; let mut d = self.table_start(tnum("APPID"), r, None); d.rc(0); let mut hw = self.obj_handles(Some(r), Some(self.ctl("APPID"))); hw.h(5, 0); let h = r.h(); self.pack(h, d, hw); }
        for ri in items(self, "DIMSTYLE") {
            let r = &self.recs[ri]; let mut d = self.table_start(tnum("DIMSTYLE"), r, None); let v = self.dim_from(Some(r));
            dim_vars(&mut d, &v); d.bsf(v.g("DIMLWD")); d.bsf(v.g("DIMLWE")); d.b(0);
            let mut hw = self.obj_handles(Some(r), Some(self.ctl("DIMSTYLE"))); hw.h(5, self.xdep(r));
            hw.h(5, { let x = r.hx(340); if x != 0 { x } else { self.style_h.get("STANDARD").copied().unwrap_or(0) } }); for c in [341, 342, 343, 344] { hw.h(5, r.hx(c)); }
            if vv >= 21 { for c in [345, 346, 347] { hw.h(5, r.hx(c)); } }
            let h = r.h(); self.pack(h, d, hw);
        }
        for ri in items(self, "VPORT") {
            let r = &self.recs[ri]; let mut d = self.table_start(tnum("VPORT"), r, None); let vh = r.n(40, 100.0);
            d.bd(vh); d.bd(vh * r.n(41, 1.0)); d.rd2(r.p(12, Z3)); d.bd3(r.p(17, Z3)); d.bd3(r.p(16, EZ)); d.bd(r.n(51, 0.0) * D2R); d.bd(r.n(42, 50.0)); d.bd(r.n(43, 0.0)); d.bd(r.n(44, 0.0));
            { let vm = ti32(r.n(71, 0.0)); d.b((vm & 1 != 0) as u32); d.b((vm & 2 != 0) as u32); d.b((vm & 4 != 0) as u32); d.b(if vm & 16 != 0 { 0 } else { 1 }); } d.rc(tu32(r.n(281, 0.0)));
            if vv >= 21 { d.b(truthy(r.n(292, 1.0))); d.rc(tu32(r.n(282, 1.0))); d.bd(r.n(141, 0.0)); d.bd(r.n(142, 0.0)); d.cmc(if r.fv(63).is_some() { ti32(r.n(63, 0.0)) } else { 256 }, None); }
            let d10 = p3(10.0, 10.0, 0.0);
            d.rd2(r.p(10, Z3)); d.rd2(r.p(11, p3(1.0, 1.0, 0.0))); d.b(0); d.bsf(r.n(72, 1000.0)); d.b(truthy(r.n(73, 1.0))); d.bb((ti32(r.n(74, 3.0)) & 3) as u32);
            d.b(truthy(r.n(76, 0.0))); d.rd2(r.p(15, d10)); d.b(truthy(r.n(75, 0.0))); d.b(truthy(r.n(77, 0.0))); d.bsf(r.n(78, 0.0)); d.bd(r.n(50, 0.0) * D2R); d.rd2(r.p(13, Z3)); d.rd2(r.p(14, d10));
            d.b(0); d.b(truthy(r.n(65, 1.0))); d.bd3(r.p(110, Z3)); d.bd3(r.axis(111, X3)); d.bd3(r.axis(112, Y3)); d.bd(r.n(146, 0.0)); d.bsf(r.n(79, 0.0));
            if vv >= 21 { d.bsf(r.n(60, 3.0)); d.bsf(r.n(61, 5.0)); }
            let mut hw = self.obj_handles(Some(r), Some(self.ctl("VPORT"))); hw.h(5, 0);
            if vv >= 21 { hw.h(4, 0); hw.h(5, 0); hw.h(3, 0); }
            hw.h(5, r.hx(345)); hw.h(5, 0);
            let h = r.h(); self.pack(h, d, hw);
        }
        for ri in items(self, "UCS") { // hệ toạ độ người dùng có tên
            let r = &self.recs[ri]; let mut d = self.table_start(tnum("UCS"), r, None); d.bd3(r.p(10, Z3)); d.bd3(r.axis(11, X3)); d.bd3(r.axis(12, Y3)); d.bd(r.n(146, 0.0)); d.bsf(r.n(79, 0.0)); d.bs(0);
            let mut hw = self.obj_handles(Some(r), Some(self.ctl("UCS"))); hw.h(5, 0); hw.h(5, 0); hw.h(5, 0); let h = r.h(); self.pack(h, d, hw);
        }
        for ri in items(self, "VIEW") { // khung nhìn đặt tên
            let r = &self.recs[ri]; let mut d = self.table_start(tnum("VIEW"), r, None);
            d.bd(r.n(40, 1.0)); d.bd(r.n(41, 1.0)); d.rd2(r.p(10, Z3)); d.bd3(r.p(12, Z3)); d.bd3(r.p(11, EZ)); d.bd(r.n(50, 0.0) * D2R); d.bd(r.n(42, 50.0)); d.bd(r.n(43, 0.0)); d.bd(r.n(44, 0.0));
            { let vm = ti32(r.n(71, 0.0)); d.b((vm & 1 != 0) as u32); d.b((vm & 2 != 0) as u32); d.b((vm & 4 != 0) as u32); d.b(if vm & 16 != 0 { 0 } else { 1 }); } d.rc(tu32(r.n(281, 0.0)));
            if vv >= 21 { d.b(1); d.rc(1); d.bd(0.0); d.bd(0.0); d.cmc(256, None); }
            let uc = r.n(72, 0.0) == 1.0; d.b((ti32(r.n(70, 0.0)) & 1) as u32); d.b(uc as u32); if uc { d.bd3(r.p(110, Z3)); d.bd3(r.axis(111, X3)); d.bd3(r.axis(112, Y3)); d.bd(r.n(146, 0.0)); d.bsf(r.n(79, 0.0)); } if vv >= 21 { d.b(0); } // không vẽ máy quay
            let mut hw = self.obj_handles(Some(r), Some(self.ctl("VIEW"))); hw.h(5, 0);
            if vv >= 21 { hw.h(4, 0); hw.h(5, 0); hw.h(3, 0); } if uc { hw.h(5, r.hx(345)); hw.h(5, 0); } if vv >= 21 { hw.h(4, 0); }
            let h = r.h(); self.pack(h, d, hw);
        }
    }
    /// Khung nhìn đặt tên của vùng in (mã 6 của thiết lập trang): handle, 0 khi không có
    fn view_h(&self, ps: &Rec) -> u64 { let n = ps.s(6, "").to_uppercase(); if n.is_empty() { return 0; } self.tables.get("VIEW").and_then(|t| t.items.iter().find(|&&i| self.recs[i].s(2, "").to_uppercase() == n).map(|&i| self.recs[i].h())).unwrap_or(0) }

    fn write_objects(&self) {
        let vv = self.vv;
        for ri in self.objs.clone() {
            let r = &self.recs[ri]; let ty = r.ty.as_str(); let h = r.h();
            if ty == "DICTIONARY" || ty == "ACDBDICTIONARYWDFLT" {
                let mut names: Vec<String> = vec![]; let mut its: Vec<(i32, u64)> = vec![]; let mut k: Option<String> = None;
                for (c, v) in &r.body { if *c == 3 { k = Some(vstr(v)); } else if (*c == 350 || *c == 360) && k.is_some() { names.push(k.take().unwrap()); its.push((*c, hn(pint(v, 16)))); } }
                let t = if ty == "DICTIONARY" { tnum("DICTIONARY") } else { self.class_num["ACDBDICTIONARYWDFLT"] };
                let mut d = self.obj_start(t, Some(r), h); d.bl(names.len() as i32); d.bsf(r.n(281, 1.0)); d.rc(tu32(r.n(280, 0.0))); for n in &names { d.t(n); }
                let mut hw = self.obj_handles(Some(r), Some(r.owner.unwrap_or(0))); for (c, x) in &its { hw.h(if *c == 360 { 3 } else { 2 }, *x); }
                if ty == "ACDBDICTIONARYWDFLT" { hw.h(5, r.hx(340)); }
                self.pack(h, d, hw);
            } else if ty == "XRECORD" {
                // dữ liệu: RS mã + giá trị nhị phân theo mã (như AutoCAD); 280 đầu tiên sau AcDbXrecord = cờ nhân bản
                let mut raw = BW::new(); let mut clone: Option<f64> = None; let mut seen = false; let mut skip = 0usize;
                for (k, (c, v)) in r.body.iter().enumerate() {
                    let c = *c; if skip > 0 { skip -= 1; continue; } if c == 100 { seen = true; continue; } if !seen { continue; }
                    if matches!(c, 10..=17 | 110..=112 | 210) { // điểm 3 chiều: mã + 3 số thực (y, z ở mã +10, +20 ngay sau)
                        raw.rs(c as u32); raw.rd(js_number(v));
                        for dz in [10, 20] { match r.body.get(k + 1 + skip) { Some((cc, vv2)) if *cc == c + dz => { raw.rd(js_number(vv2)); skip += 1; } _ => raw.rd(0.0) } }
                        continue;
                    }
                    if c == 280 && clone.is_none() { clone = Some(js_number(v)); continue; }
                    let x = js_number(v);
                    match c {
                        0..=9 | 100..=102 | 300..=309 | 410..=419 | 430..=439 | 470..=479 | 999..=1003 | 1006..=1009 => {
                            let st = vstr(v); raw.rs(c as u32);
                            if vv >= 21 { let u: Vec<u16> = st.encode_utf16().collect(); raw.rs(u.len() as u32); for k in u { raw.rs(k as u32); } }
                            else { let a = enc_ansi(&st); raw.rs(a.len() as u32); raw.rc(30); raw.bytes(&a); }
                        }
                        18..=59 | 113..=149 | 211..=239 | 460..=469 | 1014..=1059 => { raw.rs(c as u32); raw.rd(x); }
                        60..=79 | 170..=179 | 270..=279 | 370..=389 | 400..=409 | 1060..=1070 => { raw.rs(c as u32); raw.rs((x as i64 as i32 as u32) & 0xffff); }
                        90..=99 | 420..=429 | 440..=459 | 1071 => { raw.rs(c as u32); raw.rl(x as i64 as i32 as u32); }
                        280..=299 => { raw.rs(c as u32); raw.rc((x as i64 as u32) & 0xff); }
                        310..=319 => { let b = sent(&vstr(v)); if b.len() < 256 { raw.rs(c as u32); raw.rc(b.len() as u32); raw.bytes(&b); } } // khối byte (hex)
                        160..=169 => { let n = vstr(v).trim().parse::<i64>().unwrap_or(x as i64); raw.rs(c as u32); raw.rl(n as u32); raw.rl((n >> 32) as u32); }
                        105 | 320..=369 | 390..=399 | 480..=481 | 1005 => { raw.rs(c as u32); let hv = hn(pint(v, 16)); raw.rl(hv as u32); raw.rl((hv >> 32) as u32); }
                        _ => {} // điểm (10…) và mã khác: chưa cần
                    }
                }
                let nb = raw.pos >> 3;
                let mut d = self.obj_start(tnum("XRECORD"), Some(r), h); d.bl(nb as i32); raw.pos = nb * 8; d.cat(&raw); d.bsf(clone.unwrap_or(1.0));
                let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "GROUP" {
                // nhóm: mô tả, không tên (70), chọn được (71), các đối tượng (con trỏ cứng)
                let ents: Vec<u64> = r.all(340).iter().map(|v| hn(pint(v, 16))).filter(|&x| x != 0 && self.all.contains_key(&x)).collect();
                let mut d = self.obj_start(tnum("GROUP"), Some(r), h); d.t(&r.s(300, "")); d.bsf(r.n(70, 0.0)); d.bsf(r.n(71, 1.0)); d.bl(ents.len() as i32);
                let mut hw = self.obj_handles(Some(r), None); for x in &ents { hw.h(5, *x); }
                self.pack(h, d, hw);
            } else if is_dyn_obj(ty) {
                self.write_dyn(r, h);
            } else if matches!(ty, "FIELD" | "TABLECONTENT" | "CELLSTYLEMAP" | "TABLESTYLE" | "DATALINK") {
                let mut d = self.obj_start(self.class_num[ty], Some(r), h); let mut hw = self.obj_handles(Some(r), None);
                let _ok = if ty == "TABLESTYLE" { let (o, m) = match r.body.iter().position(|x| x.0 == 100 && vstr(&x.1) == "AcDbCellStyleMap") { Some(k) => (&r.body[..k], Some(&r.body[k..])), None => (&r.body[..], None) }; crate::tbc::style_bits(o, m, vv, &mut d, &mut hw) } else { crate::tbl::encode(ty, &r.body, vv, &mut d, &mut hw) };
                debug_assert!(_ok); self.pack(h, d, hw);
            } else if ty == "FIELDLIST" {
                let l = r.all(330); let mut d = self.obj_start(self.class_num["FIELDLIST"], Some(r), h); d.bl(l.len() as i32); d.b(0); let mut hw = self.obj_handles(Some(r), None); for x in l { hw.h(4, hn(pint(x, 16))); } self.pack(h, d, hw);
            } else if ty == "PDFDEFINITION" {
                let mut d = self.obj_start(self.class_num["PDFDEFINITION"], Some(r), h); d.t(&r.s(1, "")); d.t(&r.s(2, "1")); let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "IMAGEDEF" {
                let mut d = self.obj_start(self.class_num["IMAGEDEF"], Some(r), h); d.blf(r.n(90, 0.0)); d.rd2(r.p(10, Z3)); d.t(&r.s(1, "")); d.b(truthy(r.n(280, 1.0))); d.rc(tu32(r.n(281, 0.0))); d.rd2(r.p(11, Z3)); let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "IMAGEDEF_REACTOR" {
                let mut d = self.obj_start(self.class_num["IMAGEDEF_REACTOR"], Some(r), h); d.blf(r.n(90, 2.0)); let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "RASTERVARIABLES" {
                let mut d = self.obj_start(self.class_num["RASTERVARIABLES"], Some(r), h); d.blf(r.n(90, 0.0)); d.bsf(r.n(70, 1.0)); d.bsf(r.n(71, 1.0)); d.bsf(r.n(72, 5.0)); let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "MLEADERSTYLE" {
                let mut d = self.obj_start(self.class_num["MLEADERSTYLE"], Some(r), h); let mut hw = self.obj_handles(Some(r), None); enc_mlstyle(&mut d, &mut hw, r, vv); self.pack(h, d, hw);
            } else if ty == "MATERIAL" || ty == "VISUALSTYLE" {
                let mut d = self.obj_start(self.class_num[if ty == "MATERIAL" { "MATERIAL" } else { "VISUALSTYLE" }], Some(r), h); if ty == "MATERIAL" { enc_material(&mut d, r, vv); } else { enc_vstyle(&mut d, r); } let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "DICTIONARYVAR" {
                let mut d = self.obj_start(self.class_num["DICTIONARYVAR"], Some(r), h); d.rc(tu32(r.n(280, 0.0))); d.t(&r.s(1, "")); let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "WIPEOUTVARIABLES" {
                let mut d = self.obj_start(self.class_num["WIPEOUTVARIABLES"], Some(r), h); d.bsf(r.n(70, 1.0)); let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "ACDBPLACEHOLDER" {
                let d = self.obj_start(self.class_num["ACDBPLACEHOLDER"], Some(r), h); let hw = self.obj_handles(Some(r), None); self.pack(h, d, hw);
            } else if ty == "MLINESTYLE" {
                let mut d = self.obj_start(tnum("MLINESTYLE"), Some(r), h); d.t(&r.s(2, "")); d.t(&r.s(3, "")); d.bsf(crate::ml_flags(r.n(70, 0.0) as i64) as f64);
                let mut fc = (256, None); let mut els: Vec<(f64, i32, Option<i32>, String)> = Vec::new(); // màu tô; từng đường: độ lệch, màu, màu thật, kiểu nét
                for (c, v) in &r.body { match *c {
                    49 => els.push((or0(js_number(v)), 256, None, "BYLAYER".into())),
                    62 => { let x = ti32(pint(v, 10)); match els.last_mut() { Some(l) => l.1 = x, None => fc.0 = x } }
                    420 => { let x = Some(ti32(pint(v, 10))); match els.last_mut() { Some(l) => l.2 = x, None => fc.1 = x } }
                    6 => if let Some(l) = els.last_mut() { l.3 = vstr(v).trim().to_uppercase(); }, _ => {} } }
                d.cmc(fc.0, fc.1); d.bd(r.n(51, 90.0) * D2R); d.bd(r.n(52, 90.0) * D2R);
                let ord: Vec<u64> = self.tables.get("LTYPE").map(|t| t.items.iter().map(|&i| self.recs[i].h()).filter(|&h| Some(h) != self.lt_bylayer && Some(h) != self.lt_byblock).collect()).unwrap_or_default();
                let lt = |s: &str| self.ltype_h.get(s).copied().filter(|&x| x != 0).or(self.lt_bylayer).unwrap_or(0);
                d.rc(els.len() as u32); for e in &els { d.bd(e.0); d.cmc(e.1, e.2); if vv < 32 { let h = lt(&e.3); d.bs(if Some(h) == self.lt_byblock { 32766 } else { ord.iter().position(|&x| x == h).map(|k| k as i32).unwrap_or(32767) }); } }
                let mut hw = self.obj_handles(Some(r), None); if vv >= 32 { for e in &els { hw.h(5, lt(&e.3)); } }
                self.pack(h, d, hw);
            } else if ty == "LAYOUT" || ty == "PLOTSETTINGS" {
                let mut ps = vec![]; let mut lo = vec![]; let mut in_lo = false;
                for (c, v) in &r.body { if *c == 100 && vstr(v) == "AcDbLayout" { in_lo = true; continue; } if *c == 100 { continue; } if in_lo { lo.push((*c, v.clone())); } else { ps.push((*c, v.clone())); } }
                let ps = sub_rec(ps); let lo = sub_rec(lo);
                let mut d = self.obj_start(self.class_num[if ty == "LAYOUT" { "LAYOUT" } else { "PLOTSETTINGS" }], Some(r), h);
                d.t(&ps.s(1, "")); d.t(&ps.s(2, "none_device")); d.bsf(ps.n(70, 688.0)); for c in [40, 41, 42, 43, 44, 45] { d.bd(ps.n(c, 0.0)); }
                d.t(&ps.s(4, "")); d.bd2(ps.n(46, 0.0), ps.n(47, 0.0)); d.bsf(ps.n(72, 1.0)); d.bsf(ps.n(73, 0.0)); d.bsf(ps.n(74, 0.0)); d.bd2(ps.n(48, 0.0), ps.n(49, 0.0)); d.bd2(ps.n(140, 0.0), ps.n(141, 0.0));
                if vv < 18 { d.t(&ps.s(6, "")); } d.bd(ps.n(142, 1.0)); d.bd(ps.n(143, 1.0)); d.t(&ps.s(7, "")); d.bsf(ps.n(75, 0.0)); d.bd(ps.n(147, 1.0)); d.bd2(ps.n(148, 0.0), ps.n(149, 0.0));
                if vv >= 18 { d.bsf(ps.n(76, 0.0)); d.bsf(ps.n(77, 2.0)); d.bsf(ps.n(78, 300.0)); }
                if ty == "PLOTSETTINGS" { let mut hw = self.obj_handles(Some(r), None); if vv >= 18 { hw.h(5, self.view_h(&ps)); } if vv >= 21 { hw.h(4, 0); } self.pack(h, d, hw); continue; }
                d.t(&lo.s(1, "")); d.bsf(lo.n(71, 0.0)); d.bsf(lo.n(70, 0.0)); d.bd3(lo.p(13, Z3)); d.rd2(lo.p(10, Z3)); d.rd2(lo.p(11, p3(420.0, 297.0, 0.0))); d.bd3(lo.p(12, Z3));
                d.bd3(lo.p(16, X3)); d.bd3(lo.p(17, Y3)); d.bd(lo.n(146, 0.0)); d.bsf(lo.n(76, 0.0)); d.bd3(lo.p(14, Z3)); d.bd3(lo.p(15, Z3));
                let lo_br = lo.hx(330);
                let vps: Vec<u64> = if vv >= 18 { self.lists.get(&Some(lo_br)).map(|l| l.iter().filter(|&&x| self.recs[x].ty == "VIEWPORT").map(|&x| self.recs[x].h()).collect()).unwrap_or_default() } else { vec![] };
                if vv >= 18 { d.bl(vps.len() as i32); }
                let mut hw = self.obj_handles(Some(r), None); if vv >= 18 { hw.h(5, self.view_h(&ps)); } if vv >= 21 { hw.h(4, 0); } hw.h(4, lo_br);
                let cv = lo.hx(331); hw.h(4, if cv != 0 { cv } else if vv >= 18 && !vps.is_empty() { vps[0] } else { 0 }); hw.h(5, 0); hw.h(5, 0);
                for x in &vps { hw.h(4, *x); }
                self.pack(h, d, hw);
            }
        }
    }

    /* ================== Header ================== */
    fn header(&self) -> (Vec<u8>, u64) {
        let vv = self.vv;
        let dimst = self.hv_s("$DIMSTYLE", 2, "Standard").to_uppercase();
        let dcur_r = self.tables.get("DIMSTYLE").and_then(|t| t.items.iter().copied().find(|&i| self.recs[i].s(2, "").to_uppercase() == dimst));
        let mut dim_cur = self.dim_from(dcur_r.map(|i| &self.recs[i]));
        // JS: Object.values(HV[$k])[0] = giá trị (cuối cùng) của mã nhỏ nhất
        for (k, _, _) in DIMDEF.iter() { if k.is_empty() { continue; } if let Some(m) = self.hv.get(&format!("${}", k)) { if let Some(c0) = m.iter().map(|x| x.0).min() { let last = m.iter().rev().find(|x| x.0 == c0).unwrap().1.clone(); dim_cur.set(k, &last); } } }
        let p3h = |w: &Writer, k: &str, def: P3| -> P3 { match w.hv.get(k) { Some(_) => P3 { x: or0(w.hv_n2(k, 10)), y: or0(w.hv_n2(k, 20)), z: or0(w.hv_n2(k, 30)) }, None => def } };
        let mut hw = BW::new(); let mut hh: Option<BW> = None;
        macro_rules! H { ($c:expr, $v:expr) => {{ let v: u64 = $v; match hh.as_mut() { Some(x) => x.h($c, v), None => hw.h($c, v) } }} }
        if vv >= 21 { hw.ss = Some(Box::new(BW::new())); hh = Some(BW::new()); }
        hw.rl(0); if vv >= 24 { hw.rl(0); } if vv >= 21 { hw.rl(0); }
        if vv >= 27 { hw.b(0); hw.b(0); hw.b(0); }
        hw.bd(412148564080.0); hw.bd(1.0); hw.bd(1.0); hw.bd(1.0); hw.t("m"); hw.t(""); hw.t(""); hw.t(""); hw.bl(0); hw.bl(0);
        if vv < 18 { H!(5, 0); }
        let tile = self.hv_n("$TILEMODE", 70, 1.0);
        let b70 = |k: &str, v: f64| truthy(self.hv_n(k, 70, v));
        let mut fl: Vec<u32> = vec![1, 1, b70("$PLINEGEN", 0.0), b70("$ORTHOMODE", 0.0), b70("$REGENMODE", 1.0), b70("$FILLMODE", 1.0), b70("$QTEXTMODE", 0.0), b70("$PSLTSCALE", 1.0), b70("$LIMCHECK", 0.0)]; if vv >= 18 { fl.push(0); } fl.extend_from_slice(&[1, b70("$SKPOLY", 0.0), b70("$ANGDIR", 0.0), if self.hv_n("$SPLFRAME", 70, 0.0) != 0.0 { 1 } else { 0 }, if self.hv_n("$MIRRTEXT", 70, 0.0) != 0.0 { 1 } else { 0 }, 1]);
        // PSLTSCALE: JS ghi hw.b(x) với x là số → b() chỉ xét khác 0
        for x in fl { hw.b(x); }
        hw.b(truthy(tile)); hw.b(0); hw.b(b70("$VISRETAIN", 1.0)); hw.b(b70("$DISPSILH", 0.0)); hw.b(0);
        hw.bs(1); hw.bs(3020); hw.bsf(self.hv_n("$LUNITS", 70, 2.0)); hw.bsf(self.hv_n("$LUPREC", 70, 4.0)); hw.bsf(self.hv_n("$AUNITS", 70, 0.0)); hw.bsf(self.hv_n("$AUPREC", 70, 0.0)); hw.bsf(self.hv_n("$ATTMODE", 70, 1.0)); hw.bsf(self.hv_n("$PDMODE", 70, 0.0));
        if vv >= 18 { hw.bl(0); hw.bl(0); hw.bl(0); }
        for (k, v) in [("$USERI1", 0), ("$USERI2", 0), ("$USERI3", 0), ("$USERI4", 0), ("$USERI5", 0), ("$SPLINESEGS", 8), ("$SURFU", 6), ("$SURFV", 6), ("$SURFTYPE", 6), ("$SURFTAB1", 6), ("$SURFTAB2", 6), ("$SPLINETYPE", 6), ("$SHADEDGE", 3), ("$SHADEDIF", 70), ("$UNITMODE", 0), ("$MAXACTVP", 64), ("$ISOLINES", 4), ("$CMLJUST", 0)] { hw.bsf(self.hv_n(k, 70, v as f64)); }
        hw.bs(50);
        hw.bd(self.hv_n("$LTSCALE", 40, 1.0)); hw.bd(self.hv_n("$TEXTSIZE", 40, 2.5)); for (k, v) in [("$TRACEWID", 0.05), ("$SKETCHINC", 0.1), ("$FILLETRAD", 0.0), ("$THICKNESS", 0.0)] { hw.bd(self.hv_n(k, 40, v)); } hw.bd(self.hv_n("$ANGBASE", 50, 0.0) * D2R);
        for (k, v) in [("$PDSIZE", 0.0), ("$PLINEWID", 0.0), ("$USERR1", 0.0), ("$USERR2", 0.0), ("$USERR3", 0.0), ("$USERR4", 0.0), ("$USERR5", 0.0), ("$CHAMFERA", 0.0), ("$CHAMFERB", 0.0), ("$CHAMFERC", 0.0), ("$CHAMFERD", 0.0), ("$FACETRES", 0.5), ("$CMLSCALE", 1.0), ("$CELTSCALE", 1.0)] { hw.bd(self.hv_n(k, 40, v)); } hw.t(".");
        let (jd, jm) = (self.o.jday as i32, self.o.jms as i32);
        let (cd, cm) = self.days("$TDUCREATE").unwrap_or((jd, jm)); let (td, tm) = self.days("$TDINDWG").unwrap_or((0, 0));
        hw.bl(cd); hw.bl(cm); hw.bl(jd); hw.bl(jm); if vv >= 18 { hw.bl(0); hw.bl(0); hw.bl(0); } hw.bl(td); hw.bl(tm); hw.bl(0); hw.bl(0);
        { let t = self.hv_n("$CECOLOR", 420, -1.0); hw.cmc(ti32(self.hv_n("$CECOLOR", 62, 256.0)), if t >= 0.0 { Some(ti32(t)) } else { None }); }
        let seed_at = hw.pos; hw.h(0, 0xffffff);
        let clayer = self.hv_s("$CLAYER", 8, "0").to_uppercase(); let tst = self.hv_s("$TEXTSTYLE", 7, "Standard").to_uppercase(); let cel = self.hv_s("$CELTYPE", 6, "ByLayer").to_uppercase();
        let nz = |o: Option<&u64>| o.copied().filter(|&x| x != 0);
        H!(5, nz(self.layer_h.get(&clayer)).or(nz(self.layer_h.get("0"))).unwrap_or(0));
        H!(5, nz(self.style_h.get(&tst)).or(nz(self.style_h.get("STANDARD"))).unwrap_or(0));
        H!(5, nz(self.ltype_h.get(&cel)).or(self.lt_bylayer.filter(|&x| x != 0)).unwrap_or(0));
        if vv >= 21 { H!(5, 0); }
        H!(5, nz(self.dim_h.get(&dimst)).or(nz(self.dim_h.get("STANDARD"))).unwrap_or(0));
        let ml = if self.node_item("ACAD_MLINESTYLE") != 0 { self.objs.iter().find(|&&i| self.recs[i].ty == "MLINESTYLE").map(|&i| self.recs[i].h()).unwrap_or(0) } else { 0 };
        H!(5, ml);
        hw.bd(0.0);
        // không gian giấy
        let ucs_h = |k: &str| -> u64 { let n = self.hv_s(k, 2, "").to_uppercase(); if n.is_empty() { return 0; } self.tables.get("UCS").and_then(|t| t.items.iter().find(|&&i| self.recs[i].s(2, "").to_uppercase() == n).map(|&i| self.recs[i].h())).unwrap_or(0) };
        macro_rules! ucs { ($n:literal, $o:literal, $x:literal, $y:literal, $v:literal) => {{ hw.bd3(p3h(self, $o, Z3)); hw.bd3(p3h(self, $x, X3)); hw.bd3(p3h(self, $y, Y3)); H!(5, ucs_h($n)); H!(5, 0); hw.bsf(self.hv_n($v, 70, 0.0)); H!(5, 0); for _ in 0..6 { hw.bd3(Z3); } }} }
        let big = p3(1e20, 1e20, 1e20); let nbig = p3(-1e20, -1e20, -1e20); let a3 = p3(420.0, 297.0, 0.0);
        let plmin = p3h(self, "$PLIMMIN", Z3); let plmax = p3h(self, "$PLIMMAX", a3);
        hw.bd3(Z3); hw.bd3(big); hw.bd3(nbig); hw.rd2(plmin); hw.rd2(plmax); hw.bd(0.0);
        ucs!("$PUCSNAME", "$PUCSORG", "$PUCSXDIR", "$PUCSYDIR", "$PUCSORTHOVIEW");
        // không gian mô hình
        let ib = p3h(self, "$INSBASE", Z3); let emin = p3h(self, "$EXTMIN", Z3); let emax = p3h(self, "$EXTMAX", Z3); let lmin = p3h(self, "$LIMMIN", Z3); let lmax = p3h(self, "$LIMMAX", a3);
        hw.bd3(ib); hw.bd3(emin); hw.bd3(emax); hw.rd2(lmin); hw.rd2(lmax); hw.bd(self.hv_n("$ELEVATION", 40, 0.0));
        ucs!("$UCSNAME", "$UCSORG", "$UCSXDIR", "$UCSYDIR", "$UCSORTHOVIEW");
        dim_vars(&mut hw, &dim_cur);
        H!(5, self.style_h.get("STANDARD").copied().unwrap_or(0)); H!(5, dcur_r.map(|i| self.recs[i].hx(341)).unwrap_or(0));
        for k in ["$DIMBLK", "$DIMBLK1", "$DIMBLK2"] { let h = self.br_h.get(&self.hv_s(k, 1, "").to_uppercase()).copied().unwrap_or(0); H!(5, h); } // khối mũi tên hiện hành
        if vv >= 21 { H!(5, 0); H!(5, 0); H!(5, 0); } hw.bsf(dim_cur.g("DIMLWD")); hw.bsf(dim_cur.g("DIMLWE"));
        for t in ["BLOCK_RECORD", "LAYER", "STYLE", "LTYPE", "VIEW", "UCS", "VPORT", "APPID", "DIMSTYLE"] { let c = self.ctl(t); H!(3, c); } if vv < 18 { H!(3, self.vx_ctl); }
        H!(5, self.node_item("ACAD_GROUP")); H!(5, self.node_item("ACAD_MLINESTYLE")); H!(3, self.nod.map(|i| self.recs[i].h()).unwrap_or(0));
        hw.bs(1); hw.bs(70); let hl = self.hv_s("$HYPERLINKBASE", 1, ""); hw.t(&hl); hw.t("");
        H!(5, self.node_item("ACAD_LAYOUT")); H!(5, self.node_item("ACAD_PLOTSETTINGS")); H!(5, self.node_item("ACAD_PLOTSTYLENAME"));
        if vv >= 18 { H!(5, self.node_item("ACAD_MATERIAL")); H!(5, self.node_item("ACAD_COLOR")); }
        if vv >= 21 { H!(5, self.node_item("ACAD_VISUALSTYLE")); } if vv >= 27 { H!(5, 0); }
        let cps = hn(parse_int(&self.hv_s("$CEPSNID", 390, "0"), 16)); let cpt = match self.hv_n("$CEPSNTYPE", 380, 0.0) as i32 { 3 if cps != 0 => 3, 1 => 1, 2 => 2, _ => 0 };
        hw.bl(0x0800 | lw_idx(self.hv_n("$CELWEIGHT", 370, -1.0)) as i32 & 31 | (ti32(self.hv_n("$ENDCAPS", 280, 0.0)) & 3) << 5 | (ti32(self.hv_n("$JOINSTYLE", 280, 0.0)) & 3) << 7 | if self.hv_n("$LWDISPLAY", 290, 0.0) == 0.0 { 0x200 } else { 0 } | if self.hv_n("$PSTYLEMODE", 290, 1.0) == 0.0 { 0 } else { 0x2000 }); hw.bsf(self.hv_n("$INSUNITS", 70, 4.0)); hw.bs(cpt); if cpt == 3 { H!(5, cps); } let (g1, g2) = (self.o.guid1.clone(), self.o.guid2.clone()); hw.t(&g1); hw.t(&g2);
        if vv >= 18 { hw.rc(self.hv_n("$SORTENTS", 280, 127.0) as u32); hw.rc(0); hw.rc(self.hv_n("$HIDETEXT", 280, 1.0) as u32); hw.rc(self.hv_n("$XCLIPFRAME", 280, 0.0) as u32); hw.rc(self.hv_n("$DIMASSOC", 280, 2.0) as u32); hw.rc(0); hw.bs(257); hw.bs(257); hw.rc(0); hw.rc(0); let pn = self.hv_s("$PROJECTNAME", 1, ""); hw.t(&pn); }
        H!(5, self.ps_h.unwrap_or(0)); H!(5, self.ms_h.unwrap_or(0)); H!(5, self.lt_bylayer.unwrap_or(0)); H!(5, self.lt_byblock.unwrap_or(0)); H!(5, self.lt_cont.unwrap_or(0));
        if vv >= 21 {
                hw.b(0); hw.bl(0); hw.bl(10); hw.bd(1.0); hw.bd(2.0); hw.bd(6.0); hw.bd(2.0); hw.bd(50.0); hw.bd(0.0); hw.rc(0); hw.rc(1); hw.bd(0.25); hw.bd(4.0); hw.bd(std::f64::consts::PI / 2.0); hw.bd(std::f64::consts::PI / 2.0); hw.bd(0.0); hw.bd(0.0);
            hw.bs(7); hw.rc(1); hw.bd(37.795); hw.bd(-122.394); hw.bd(0.0); hw.bl(-8000); hw.rc(1); hw.rc(1); hw.rc(2); hw.rc(0); hw.b(1); hw.cmc(1, None); H!(5, 0); H!(5, 0); H!(5, 0); hw.rc(0); hw.bd(0.0);
        }
        for _ in 0..4 { match hh.as_mut() { Some(x) => x.bs(-1), None => hw.bs(-1) } }

        /* --- HANDSEED: ghi lại đúng giá trị --- */
        let seed = self.next_h.get();
        let mut head = BW::new();
        for k in 0..seed_at { head.b(hw.bit(k)); }
        head.h(0, seed);
        for k in (seed_at + 32)..hw.pos { head.b(hw.bit(k)); }
        if vv >= 21 { head.ss = hw.ss.take(); ss_close(&mut head); let at = if vv >= 24 { 8 } else { 4 }; let p = (head.pos - at * 8) as u32; head.need(96); u32w(&mut head.u, at, p); if let Some(h2) = hh.as_ref() { head.cat(h2); } }
        let mut data = head.done();
        if vv >= 24 { let n = data.len() as u32 - 8; u32w(&mut data, 0, n); u32w(&mut data, 4, 0); } else { let n = data.len() as u32 - 4; u32w(&mut data, 0, n); }
        (data, seed)
    }
    /// Biến ngày giờ (số ngày) → ngày, mili giây
    fn days(&self, k: &str) -> Option<(i32, i32)> { let x = self.hv_n(k, 40, -1.0); if !(0.0..1e7).contains(&x) { return None; } let (mut d, mut m) = (x.floor(), ((x - x.floor()) * 864e5).round()); if m >= 864e5 { d += 1.0; m = 0.0; } Some((d as i32, m as i32)) }
    fn hv_n2(&self, k: &str, c: i32) -> f64 { match self.hv.get(k).and_then(|m| m.iter().rev().find(|x| x.0 == c)) { Some((_, v)) => pf(v), None => f64::NAN } }

    /// Phần SummaryInfo: thuộc tính tệp
    fn info(&self, jday: u32, jms: u32) -> Vec<u8> {
        let mut w = BW::new(); let r7 = self.vv >= 21;
        let tu = |w: &mut BW, s: &str| { if r7 { let u: Vec<u16> = s.encode_utf16().collect(); w.rs(u.len() as u32 + 1); for c in u { w.rs(c as u32); } w.rs(0); } else { let a = enc_ansi(s); w.rs(a.len() as u32 + 1); w.bytes(&a); w.rc(0); } };
        for k in crate::mat::INFO { tu(&mut w, &self.hv_s(k, 1, "")); }
        let (td, tm) = self.days("$TDINDWG").unwrap_or((0, 0)); let (cd, cm) = self.days("$TDUCREATE").unwrap_or((jday as i32, jms as i32));
        w.rl(td as u32); w.rl(tm as u32); w.rl(cd as u32); w.rl(cm as u32); w.rl(jday); w.rl(jms);
        let l = |k: &str| -> Vec<String> { self.hv.get(k).map(|v| v.iter().map(|x| vstr(&x.1)).collect()).unwrap_or_default() }; let (a, b) = (l("$CUSTOMPROPERTYTAG"), l("$CUSTOMPROPERTY")); let n = a.len().min(b.len());
        w.rs(n as u32); for k in 0..n { tu(&mut w, &a[k]); tu(&mut w, &b[k]); } w.rl(0); w.rl(0); w.done()
    }

    /* ================== Ghép file ================== */
    fn finish(self, hdr: Vec<u8>, seed: u64) -> Vec<u8> {
        let vv = self.vv; let jday = self.o.jday; let jms = self.o.jms; let measurement = ti32(self.hv_n("$MEASUREMENT", 70, 1.0)) as u32;
        let s_hdr = [sent("cf7b1f23fdde38a95f7c68b84e6d335f"), sent("3084e0dc0221c756a0839747b192cca0")];
        let s_cls = [sent("8da1c4b8c4a9f8c5c0dcf45fe7cfb68a"), sent("725e3b473b56073a3f230ba018304975")];
        let out = self.out.borrow(); let mut keys: Vec<u64> = out.keys().copied().collect(); keys.sort_unstable();
        if vv >= 18 {
            let frame = |s0: &[u8], data: &[u8], s1: &[u8]| -> Vec<u8> { let mut o = s0.to_vec(); o.extend_from_slice(data); let c = crc16(0xc0c1, data); o.push((c & 0xff) as u8); o.push((c >> 8) as u8); o.extend_from_slice(s1); o };
            let mut cw = BW::new(); cw.rl(0); if vv >= 24 { cw.rl(0); } if vv >= 21 { cw.rl(0); cw.ss = Some(Box::new(BW::new())); } cw.bs(499 + self.cls.len() as i32); cw.rc(0); cw.rc(0); cw.b(1);
            for (i, c) in self.cls.iter().enumerate() { cw.bs(500 + i as i32); cw.bs(c.pfl as i32); cw.t(c.app.unwrap_or("ObjectDBX Classes")); cw.t(c.cpp); cw.t(c.dxf); cw.b(0); cw.bs(c.item as i32); cw.bl(c.n as i32); cw.bl(22); cw.bl(42); cw.bl(0); cw.bl(0); }
            if vv >= 21 { ss_close(&mut cw); let at = if vv >= 24 { 8 } else { 4 }; let p = (cw.pos - at * 8) as u32; cw.need(96); u32w(&mut cw.u, at, p); }
            let mut cd = cw.done(); if vv >= 24 { let n = cd.len() as u32 - 8; u32w(&mut cd, 0, n); u32w(&mut cd, 4, 0); } else { let n = cd.len() as u32 - 4; u32w(&mut cd, 0, n); }
            let mut classes = frame(&s_cls[0], &cd, &s_cls[1]); classes.extend_from_slice(&[0u8; 8]);
            let mut acds: Vec<(u64, &Vec<u8>)> = if vv >= 27 { self.o.regions.iter().filter(|(h, _)| self.all.get(h).map(|&i| self.recs[i].ty == "REGION").unwrap_or(false)).map(|(h, r)| (*h, &r.sab)).collect() } else { vec![] };
            acds.sort_by_key(|x| x.0);
            let objs: Vec<(u64, &Vec<u8>)> = keys.iter().map(|k| (*k, &out[k])).collect();
            return file18(vv, &acds, &objs, &frame(&s_hdr[0], &hdr, &s_hdr[1]), &classes, seed, jday, jms, measurement, &self.info(jday, jms));
        }
        // DWG 2000
        let mut f = BW::new(); let at = |f: &BW| f.pos >> 3;
        f.bytes(&[0u8; 0x61]);
        let aux_at = at(&f);
        { let w = &mut f; w.rc(0xff); w.rc(0x77); w.rc(0x01); w.rs(0x17); w.rs(6); w.rl(1); w.rl(0xffffffff); w.rs(1); w.rs(0); w.rl(0); w.rs(0x17); w.rs(6); w.rs(0x17); w.rs(6); w.rs(5); w.rs(0x893); w.rs(5); w.rs(0x893); w.rs(0); w.rs(1);
          for _ in 0..5 { w.rl(0); } w.rl(jday); w.rl(jms); w.rl(jday); w.rl(jms); w.rl(if seed < 0x7fffffff { seed as u32 } else { 0xffffffff }); w.rl(0); w.rs(0); w.rs(1); w.rl(0); w.rl(0); w.rl(0); w.rl(1); for _ in 0..4 { w.rl(0); } }
        let aux_size = at(&f) - aux_at;
        let s_img = [sent("1f256d07d43628289d57ca3f9d44102b"), sent("e0da92f82bc9d7d762a835c062bbefd4")];
        let img_at = at(&f); f.bytes(&s_img[0]); f.rl(1); f.rc(0); f.bytes(&s_img[1]);
        let hdr_at = at(&f); f.bytes(&s_hdr[0]); { let a = at(&f); f.bytes(&hdr); let c = crc16(0xc0c1, &f.u[a..at(&f)]); f.rs(c); } f.bytes(&s_hdr[1]); let hdr_size = at(&f) - hdr_at;
        let cls_at = at(&f); f.bytes(&s_cls[0]);
        { let mut w = BW::new(); w.rl(0); for (i, c) in self.cls.iter().enumerate() { w.bs(500 + i as i32); w.bs(c.pfl as i32); w.t(c.app.unwrap_or("ObjectDBX Classes")); w.t(c.cpp); w.t(c.dxf); w.b(0); w.bs(c.item as i32); }
          let mut data = w.done(); let n = data.len() as u32 - 4; u32w(&mut data, 0, n); let a = at(&f); f.bytes(&data); let c = crc16(0xc0c1, &f.u[a..at(&f)]); f.rs(c); }
        f.bytes(&s_cls[1]); let cls_size = at(&f) - cls_at;
        let obj_at = at(&f); let mut offs: Vec<(u64, usize)> = Vec::new();
        for k in &keys { offs.push((*k, at(&f))); f.bytes(&out[k]); }
        let map_at = at(&f);
        f.bytes(&handle_map(&offs));
        let map_size = at(&f) - map_at;
        let free_at = at(&f); { let w = &mut f; w.rl(0); w.rl(out.len() as u32); w.rl(jday); w.rl(jms); w.rl(obj_at as u32); w.rc(4); w.rl(0x32); w.rl(0); w.rl(0x64); w.rl(0); w.rl(0x200); w.rl(0); w.rl(0xffffffff); w.rl(0); }
        let free_size = at(&f) - free_at;
        let h2_at = at(&f);
        let recs_of = |tpl: usize| -> Vec<(u32, usize, usize)> { vec![(0, hdr_at, hdr_size), (1, cls_at, cls_size), (2, map_at, map_size), (3, free_at, free_size), (4, tpl, 4), (5, aux_at, aux_size)] };
        let s_hdr2 = [sent("d47b21ce28939fbf53244009123caa01"), sent("2b84de31d76c6040acdbbff6edc355fe")];
        let ctl = |n: &str| self.ctl(n);
        let hs: Vec<u64> = vec![seed, ctl("BLOCK_RECORD"), ctl("LAYER"), ctl("STYLE"), ctl("LTYPE"), ctl("VIEW"), ctl("UCS"), ctl("VPORT"), ctl("APPID"), ctl("DIMSTYLE"), self.vx_ctl, self.nod.map(|i| self.recs[i].h()).unwrap_or(0), self.node_item("ACAD_MLINESTYLE"), self.node_item("ACAD_GROUP")];
        let h2 = |tpl: usize| -> Vec<u8> {
            let mut w = BW::new(); w.rl(0); w.bl(h2_at as i32);
            for ch in b"AC1015" { w.rc(*ch as u32); } for _ in 0..5 { w.rc(0); }
            w.bits(0, 4); for x in [0x60, 0x10, 0x5c, 0x18, 0x78, 0x01] { w.rc(x); }
            let rr = recs_of(tpl); w.rc(rr.len() as u32); for (n, a, s) in &rr { w.rc(*n); w.bl(*a as i32); w.bl(*s as i32); }
            w.bs(hs.len() as i32); for (i, &h) in hs.iter().enumerate() { let mut b: Vec<u8> = vec![]; let mut v = h; while v > 0 { b.insert(0, (v & 0xff) as u8); v >>= 8; } if b.is_empty() { b.push(0); } w.rc(b.len() as u32); w.rc(i as u32); for x in b { w.rc(x as u32); } }
            let mut body = w.done(); let size = body.len() as u32 + 2 + 8; u32w(&mut body, 0, size);
            let c2 = crc16(0xc0c1, &body);
            let mut o = s_hdr2[0].clone(); o.extend_from_slice(&body); o.push((c2 & 0xff) as u8); o.push((c2 >> 8) as u8); o.extend_from_slice(&[0u8; 8]); o.extend_from_slice(&s_hdr2[1]);
            o
        };
        let tpl_at = h2_at + h2(h2_at + h2(0).len()).len(); // địa chỉ khác 0 dài hơn 4 byte
        f.bytes(&h2(tpl_at));
        f.rs(0); f.rs(measurement);
        let mut u = f.done();
        { let mut w = BW::new(); for ch in b"AC1015" { w.rc(*ch as u32); } for _ in 0..5 { w.rc(0); } w.rc(6); w.rc(1); w.rl(img_at as u32); w.rc(0x21); w.rc(0x37); w.rs(30);
          let rr = recs_of(tpl_at); w.rl(rr.len() as u32); for (n, a, s) in &rr { w.rc(*n); w.rl(*a as u32); w.rl(*s as u32); }
          let a = w.done(); let xr = match rr.len() { 3 => 0xa598, 4 => 0x8101, 5 => 0x3cc4, 6 => 0x8461, _ => 0 };
          let c = crc16(0, &a) ^ xr; let mut head = vec![0u8; 0x61]; head[..a.len()].copy_from_slice(&a); head[a.len()] = (c & 0xff) as u8; head[a.len() + 1] = (c >> 8) as u8; let sf = sent("95a04e2899821ae55e41e05f9d3a4d00"); head[a.len() + 2..a.len() + 2 + 16].copy_from_slice(&sf);
          u[..0x61].copy_from_slice(&head); }
        u
    }
}

/// Bản đồ handle (từng đoạn ≤ 2032 byte)
fn handle_map(offs: &[(u64, usize)]) -> Vec<u8> {
    let mut out = Vec::new(); let mut i = 0;
    while i < offs.len() {
        let mut w = BW::new(); w.rc(0); w.rc(0); let mut lh = 0u64; let mut lo = 0i64;
        while i < offs.len() { let p = w.pos; let n0 = w.u.len(); w.umc(offs[i].0 - lh); w.mc(offs[i].1 as i64 - lo); if (w.pos >> 3) > 2030 { w.pos = p; for k in (p >> 3)..w.u.len() { w.u[k] = 0; } let _ = n0; break; } lh = offs[i].0; lo = offs[i].1 as i64; i += 1; }
        let mut a = w.done(); let n = a.len(); a[0] = (n >> 8) as u8; a[1] = (n & 0xff) as u8; let c = crc16(0xc0c1, &a); out.extend_from_slice(&a); out.push((c >> 8) as u8); out.push((c & 0xff) as u8);
    }
    let e = [0u8, 2]; out.extend_from_slice(&e); let c = crc16(0xc0c1, &e); out.push((c >> 8) as u8); out.push((c & 0xff) as u8);
    out
}

/// Nén theo định dạng R2004 (LZ77 biến thể): tìm đoạn lặp bằng bảng băm 3 byte
/// Các phần của tệp 2007 theo thứ tự ghi, cùng cỡ trang và cách mã hoá của từng phần
fn file21(mut ss: Vec<Sec>, seed: u64, jday: u32, jms: u32) -> Vec<u8> {
    ss.push(Sec { name: "AcDb:FileDepList", data: vec![0, 0, 0, 0, 0, 0, 0, 0], comp: 1, max: 0x100, id: 0, empty: false, pages: vec![] });
    let mut parts = Vec::new();
    for (nm, max) in [("AcDb:SummaryInfo", 0x80), ("AcDb:Preview", 0x40), ("AcDb:AppInfo", 0x300), ("AcDb:FileDepList", 0x100), ("AcDb:RevHistory", 0x1000), ("AcDb:AcDbObjects", 0xf800), ("AcDb:ObjFreeSpace", 0xf800), ("AcDb:Template", 0x400), ("AcDb:Handles", 0xf800), ("AcDb:Classes", 0xf800), ("AcDb:AuxHeader", 0x800), ("AcDb:Header", 0x800)] {
        if let Some(k) = ss.iter().position(|x| x.name == nm) { let x = ss.swap_remove(k); let max = if x.comp == 1 { max.max((x.data.len() + 0x1f) & !0x1f) } else { max }; parts.push(crate::f21::Part { name: x.name, data: x.data, max, rs: x.comp != 1 }); }
    }
    let rnd = ((jday as u64) << 32 | jms as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ seed;
    crate::f21::build(parts, rnd, |at| {
        let mut u = vec![0u8; 0x80]; u[..6].copy_from_slice(b"AC1021"); u[0x0b] = 0x19; u[0x0c] = 3; u32w(&mut u, 0x0d, at("AcDb:Preview") as u32); u[0x11] = 0x21; u[0x12] = 0x37; u[0x13] = 30;
        u32w(&mut u, 0x20, at("AcDb:SummaryInfo") as u32); u32w(&mut u, 0x28, 0x80); u32w(&mut u, 0x2c, at("AcDb:AppInfo") as u32); u
    })
}

pub fn compress18(src: &[u8]) -> Vec<u8> {
    let n = src.len(); let mut out: Vec<u8> = Vec::with_capacity(n / 2 + 16); let mut ht = vec![-1i64; 1 << 15];
    let hash = |p: usize| -> usize { (((src[p] as usize) << 7) ^ ((src[p + 1] as usize) << 4) ^ src[p + 2] as usize) & 0x7fff };
    fn lit_len(out: &mut Vec<u8>, l: i64) { if l <= 0x12 { out.push((l - 3) as u8); return; } let mut x = l - 3 - 0x0f; out.push(0); while x > 0xff { out.push(0); x -= 0xff; } out.push(x as u8); }
    let mut i = 0usize; let mut lit0 = 0usize; let mut first = true; let mut pend: Option<(Vec<u8>, usize)> = None;
    let flush = |out: &mut Vec<u8>, first: &mut bool, pend: &mut Option<(Vec<u8>, usize)>, l: usize, lit0: usize| {
        if *first { if l > 0 { lit_len(out, l as i64); } *first = false; }
        else if let Some((mut ins, lp)) = pend.take() { if l > 0 && l < 4 { ins[lp] |= l as u8; out.extend_from_slice(&ins); } else { out.extend_from_slice(&ins); if l > 0 { lit_len(out, l as i64); } } }
        out.extend_from_slice(&src[lit0..lit0 + l]);
    };
    while i < n {
        let mut best = 0usize; let mut off = 0usize;
        if i + 3 <= n { let h = hash(i); let c = ht[h]; ht[h] = i as i64;
            if c >= 0 && i - c as usize - 1 <= 0x7ffe { let c = c as usize; let mut l = 0; while i + l < n && src[c + l] == src[i + l] && l < 0x4000 { l += 1; } if l >= 3 { best = l; off = i - c - 1; } if off > 0x3fff && best < 4 { best = 0; } } }
        if best == 0 || (first && i - lit0 < 4 && i > 0) || (first && i == 0) { i += 1; continue; }
        if first && i - lit0 < 4 { i += 1; continue; }
        flush(&mut out, &mut first, &mut pend, i - lit0, lit0);
        let mut ins: Vec<u8> = Vec::with_capacity(8); let lp;
        let long = |ins: &mut Vec<u8>, x: usize| { if x <= 0xff && x > 0 { ins.push(x as u8); } else { ins.push(0); let mut y = x as i64 - 0xff; while y > 0xff { ins.push(0); y -= 0xff; } ins.push(y as u8); } };
        if off <= 0x3ff && (3..=14).contains(&best) { ins.push((((best + 1) << 4) | ((off & 3) << 2)) as u8); ins.push((off >> 2) as u8); lp = 0; }
        else if off <= 0x3fff {
            if best <= 0x21 { ins.push((best + 0x1e) as u8); } else { ins.push(0x20); long(&mut ins, best - 0x21); }
            lp = ins.len(); ins.push(((off & 0x3f) << 2) as u8); ins.push((off >> 6) as u8);
        } else {
            let o2 = off - 0x3fff;
            if best <= 9 { ins.push((0x10 | (best - 2)) as u8); } else { ins.push(0x10); long(&mut ins, best - 9); }
            lp = ins.len(); ins.push(((o2 & 0x3f) << 2) as u8); ins.push(((o2 >> 6) & 0xff) as u8);
        }
        pend = Some((ins, lp));
        let mut k = 1; while k < best && i + k + 3 <= n { ht[hash(i + k)] = (i + k) as i64; k += 1; }
        i += best; lit0 = i;
    }
    if first { lit_len(&mut out, n as i64); out.extend_from_slice(src); } else { flush(&mut out, &mut first, &mut pend, n - lit0, lit0); }
    out.extend_from_slice(&[0x11, 0, 0]);
    out
}

fn b64(s: &str) -> Vec<u8> {
    let val = |c: u8| -> Option<u32> { Some(match c { b'A'..=b'Z' => c - b'A', b'a'..=b'z' => c - b'a' + 26, b'0'..=b'9' => c - b'0' + 52, b'+' => 62, b'/' => 63, _ => return None } as u32) };
    let mut out = Vec::new(); let mut acc = 0u32; let mut nb = 0;
    for &c in s.as_bytes() { if let Some(v) = val(c) { acc = (acc << 6) | v; nb += 6; if nb >= 8 { nb -= 8; out.push((acc >> nb) as u8); acc &= (1 << nb) - 1; } } }
    out
}
const ACDS_SCHIDX: &str = "BgAAAAAAAAAAAAAABQAAAEAAAAABAAAABQAAAIAAAAACAAAABQAAAMAAAAADAAAABQAAANIAAAAEAAAABQAAAOQAAAAFAAAABQAAAPYAAAAM8QoAAAAAAAgAAAAAAAAABQAAAAAAAAAEAAAABQAAAAgAAAACAAAABQAAABAAAAAFAAAABQAAABgAAAADAAAABQAAACAAAAACAAAABQAAACgAAAAEAAAABQAAADAAAAAFAAAABQAAADgAAAADAAAABgAAAEFjRGIzRFNvbGlkX0FTTV9EYXRhAEFjRGJfVGh1bWJuYWlsX1NjaGVtYQBBY0RiRHM6OlRyZWF0ZWRBc09iamVjdERhdGFTY2hlbWEAQWNEYkRzOjpMZWdhY3lTY2hlbWEAQWNEYkRzOjpJbmRleGVkUHJvcGVydHlTY2hlbWEAQWNEYkRzOjpIYW5kbGVBdHRyaWJ1dGVTY2hlbWEA";
const ACDS_SCHDAT: &str = "CAAAAAEAAAAIAAAAAQAAAAgAAAAAAAAACAAAAAEAAAAIAAAAAQAAAAgAAAABAAAACAAAAAAAAAAIAAAAAQAAAAIABAAAAAAAAAAHAAAAAAAAAAIAAAAAAAAAAAAKAAAAAgAFAAAAAAAAAAYAAAAAAAAAAAAAAAEAAAAPAAAAAAACAAEAAAAAAAAAAwAAAAAAAAACAAAAAAACAAAACgAAAAIAAAAAAAAAAAACAAAAAAAAAAAAAAADAAAADwAAAAAAAAABAAAAAAAEAAAAAQAAAAAAAAABAAAAAAAFAAAAAQAAAAAAAAABAAAAAAAGAAAAAQAAAAAAAAABAAgAAAAHAAAABwAAAAEAAAABAABzc3MIAAAAQWNEYkRzOjpJRABBU01fRGF0YQBBY0RiRHM6OklEAFRodW1ibmFpbF9EYXRhAEFjRGJEczo6VHJlYXRlZEFzT2JqZWN0RGF0YQBBY0RiRHM6OkxlZ2FjeQBBY0RzOkluZGV4YWJsZQBBY0RiRHM6OkhhbmRsZUF0dHJpYnV0ZQA=";
/// Mục AcDb:AcDsPrototype_1b (DWG 2013+): kho SAB của REGION theo handle
fn acds_section(list: &[(u64, &Vec<u8>)]) -> Vec<u8> {
    let n = list.len();
    let le32 = |a: &mut Vec<u8>, v: u32| a.extend_from_slice(&v.to_le_bytes()); let le64 = |a: &mut Vec<u8>, v: u64| a.extend_from_slice(&v.to_le_bytes());
    let seg = |name: &str, idx: u32, payload: &[u8], sys: u32, obj: u32| -> Vec<u8> {
        let size = (48 + payload.len() + 0x7f) & !0x7f; let mut o = vec![0x70u8; size];
        o[0] = 0xac; o[1] = 0xd5; for (k, c) in name.bytes().take(6).enumerate() { o[2 + k] = c; }
        for (k, v) in [idx, 0, size as u32, 0, 1, 0, sys, obj].iter().enumerate() { u32w(&mut o, 8 + k * 4, *v); } for x in &mut o[40..48] { *x = 0x55; } o[48..48 + payload.len()].copy_from_slice(payload); o
    };
    let mut di = vec![]; le32(&mut di, n as u32); le32(&mut di, 0); for i in 0..n { le32(&mut di, 3); le32(&mut di, (i * 20) as u32); le32(&mut di, 0); }
    let obj = (48 + 20 * n).div_ceil(16); let mut da = vec![]; let mut off = 0u32;
    for (h, sab) in list { le32(&mut da, 20); le32(&mut da, 1); le64(&mut da, *h); le32(&mut da, off); off += 4 + sab.len() as u32; }
    while 48 + da.len() < obj * 16 { da.push(0x62); }
    for (_, sab) in list { le32(&mut da, sab.len() as u32); da.extend_from_slice(sab); }
    let mut se = vec![]; le32(&mut se, 2); le32(&mut se, 0); le64(&mut se, n as u64); for i in 0..n { le64(&mut se, i as u64); } le32(&mut se, 1); le32(&mut se, 0); le32(&mut se, n as u32);
    for (i, (h, _)) in list.iter().enumerate() { le64(&mut se, *h); le64(&mut se, 1); le64(&mut se, i as u64); } le32(&mut se, 1); le64(&mut se, 0); le32(&mut se, 1); le32(&mut se, 0); le32(&mut se, 0);
    let mut s: Vec<Vec<u8>> = vec![vec![], vec![], seg("datidx", 2, &di, 0, 0), seg("_data_", 3, &da, 0, obj as u32), seg("schidx", 4, &b64(ACDS_SCHIDX), 15, 0), seg("schdat", 5, &b64(ACDS_SCHDAT), 20, 0), seg("search", 6, &se, 0, 0)];
    let segidx_size = (48 + 8 * 12 + 0x7f) & !0x7f; let mut offs = [0usize; 7]; let mut p = 0x80 + segidx_size; offs[1] = 0x80;
    for (i, sg) in s.iter().enumerate().skip(2) { offs[i] = p; p += sg.len(); }
    let mut si = vec![]; for i in 0..8 { if (1..=6).contains(&i) { le64(&mut si, offs[i] as u64); le32(&mut si, if i == 1 { segidx_size as u32 } else { s[i].len() as u32 }); } else { le64(&mut si, 0); le32(&mut si, 0); } }
    s[1] = seg("segidx", 1, &si, 0, 0);
    let mut out = vec![0u8; p]; for (k, v) in [0x6472616au32, 0x80, 8, 2, 0, 1, 0x80, 0, 7, 4, 2, 6, 0, p as u32].iter().enumerate() { u32w(&mut out, k * 4, *v); }
    for i in 1..s.len() { out[offs[i]..offs[i] + s[i].len()].copy_from_slice(&s[i]); }
    out
}

struct Sec { name: &'static str, data: Vec<u8>, comp: u32, max: usize, id: u32, empty: bool, pages: Vec<(u32, u32, usize)> }
/// Ghép các phần thành file 2004+: trang dữ liệu (đầu 32 byte mã hoá), bản đồ phần, bản đồ trang, đầu file mã hoá
#[allow(clippy::too_many_arguments)]
fn file18(vv: u32, acds: &[(u64, &Vec<u8>)], objs: &[(u64, &Vec<u8>)], header: &[u8], classes: &[u8], seed: u64, jday: u32, jms: u32, measurement: u32, info: &[u8]) -> Vec<u8> {
    let v32 = vv >= 32; let r7 = vv >= 21;
    let r10 = vv >= 24; // phần ObjFreeSpace đổi dạng từ 2010
    let vs = match vv { 24 => "AC1024", 27 => "AC1027", 32 => "AC1032", _ => "AC1018" };
    let dv = match vv { 21 => 0x1b, 24 => 0x1d, 27 => 0x1f, 32 => 0x21, _ => 0x19 }; let mv: u32 = match vv { 21 => 0x19, 24 => 6, 27 => 0x69, 32 => 0x37, _ => 0 };
    let tu = |w: &mut BW, s: &str| { if r7 { let u: Vec<u16> = s.encode_utf16().collect(); w.rs(u.len() as u32 + 1); for c in u { w.rs(c as u32); } w.rs(0); } else { let a = enc_ansi(s); w.rs(a.len() as u32 + 1); w.bytes(&a); w.rc(0); } };
    let mut ss: Vec<Sec> = Vec::new();
    let sec = |ss: &mut Vec<Sec>, name: &'static str, data: Vec<u8>, comp: u32| ss.push(Sec { name, data, comp, max: 0x7400, id: 0, empty: false, pages: vec![] });
    sec(&mut ss, "AcDb:SummaryInfo", info.to_vec(), 1);
    { let mut w = BW::new(); w.bytes(&sent("1f256d07d43628289d57ca3f9d44102b")); w.rl(1); w.rc(0); w.bytes(&sent("e0da92f82bc9d7d762a835c062bbefd4")); sec(&mut ss, "AcDb:Preview", w.done(), 1); }
    { let mut w = BW::new(); let xml = "<ProductInformation name =\"CADIQQ 2D\" build_version=\"1.0\" registry_version=\"1.0\" install_id_string=\"CADIQQ\" registry_localeID=\"1033\"/>";
      if r7 { w.rl(2); tu(&mut w, "AppInfoDataList"); w.rl(3); for _ in 0..16 { w.rc(0); } tu(&mut w, "CADIQQ 2D"); for _ in 0..16 { w.rc(0); } tu(&mut w, "This file was last saved by CADIQQ 2D."); for _ in 0..16 { w.rc(0); } tu(&mut w, xml); }
      else { tu(&mut w, "AppInfoDataList"); w.rl(2); tu(&mut w, "4001"); tu(&mut w, xml); tu(&mut w, "CADIQQ 2D"); }
      sec(&mut ss, "AcDb:AppInfo", w.done(), 1); }
    if r7 { let mut w = BW::new(); w.rl(0); w.rl(0); w.rl(1); w.rl(0); sec(&mut ss, "AcDb:RevHistory", w.done(), 2); } else { ss.push(Sec { name: "AcDb:RevHistory", data: vec![0; 12], comp: 2, max: 0x7400, id: 0, empty: true, pages: vec![] }); }
    let mut offs: Vec<(u64, usize)> = Vec::new(); let total: usize = 4 + objs.iter().map(|x| x.1.len()).sum::<usize>();
    let mut ob = Vec::with_capacity(total); ob.extend_from_slice(&0x0dcau32.to_le_bytes()); for (h, d) in objs { offs.push((*h, ob.len())); ob.extend_from_slice(d); }
    sec(&mut ss, "AcDb:AcDbObjects", ob, 2);
    { let mut w = BW::new(); if r10 { w.rl(0); w.rl(0); w.rl(objs.len() as u32); w.rl(0); } else { w.rl(0); w.rl(objs.len() as u32); } w.rl(jday); w.rl(jms); if !r10 { w.rl(0); } w.rc(4);
      for v in [0x32u32, 0x64, 0x200, 0xffffffff] { w.rl(v); if r10 { w.rl(0); } w.rl(0); if r10 { w.rl(0); } } sec(&mut ss, "AcDb:ObjFreeSpace", w.done(), 2); }
    { let mut w = BW::new(); w.rs(0); w.rs(measurement); sec(&mut ss, "AcDb:Template", w.done(), 2); }
    sec(&mut ss, "AcDb:Handles", handle_map(&offs), 2);
    sec(&mut ss, "AcDb:Classes", classes.to_vec(), 2);
    { let mut w = BW::new(); let wv = |w: &mut BW, v: u32| { w.rs(v); if v32 { w.rl(mv); } else { w.rs(mv); } };
      w.rc(0xff); w.rc(0x77); w.rc(0x01); wv(&mut w, dv); w.rl(1); w.rl(0xffffffff); w.rs(1); w.rs(0); w.rl(0); wv(&mut w, dv); wv(&mut w, dv); w.rs(5); w.rs(0x893); w.rs(5); w.rs(0x893); w.rs(0); w.rs(1);
      for _ in 0..5 { w.rl(0); } w.rl(jday); w.rl(jms); w.rl(jday); w.rl(jms); w.rl(if seed < 0x7fffffff { seed as u32 } else { 0xffffffff }); w.rl(0); w.rs(0); w.rs(1); w.rl(0); w.rl(0); w.rl(0); w.rl(1); for _ in 0..4 { w.rl(0); }
      sec(&mut ss, "AcDb:AuxHeader", w.done(), 2); }
    sec(&mut ss, "AcDb:Header", header.to_vec(), 2);
    if vv >= 27 && !acds.is_empty() { sec(&mut ss, "AcDb:AcDsPrototype_1b", acds_section(acds), 2); }
    if vv == 21 { return file21(ss, seed, jday, jms); }
    for x in ss.iter_mut() { x.id = match x.name { "AcDb:Header" => 1, "AcDb:AuxHeader" => 2, "AcDb:Classes" => 3, "AcDb:Handles" => 4, "AcDb:Template" => 5, "AcDb:ObjFreeSpace" => 6, "AcDb:AcDbObjects" => 7, "AcDb:RevHistory" => 8, "AcDb:SummaryInfo" => 9, "AcDb:Preview" => 10, "AcDb:AppInfo" => 11, "AcDb:AcDsPrototype_1b" => 12, _ => 0 }; }
    // trang dữ liệu
    let mut fpages: Vec<Vec<u8>> = Vec::new(); let mut addr: usize = 0x100; let mut pages: Vec<(u32, usize)> = Vec::new(); let mut pid = 0u32; let (mut summary_at, mut preview_at, mut app_at) = (0usize, 0usize, 0usize);
    for x in ss.iter_mut() {
        x.pages.clear(); if x.empty { continue; }
        if x.comp == 1 { x.max = 0x20.max((x.data.len() + 0x1f) & !0x1f); }
        let mut off = 0usize;
        while off < x.data.len().max(1) {
            let part = &x.data[off.min(x.data.len())..(off + x.max).min(x.data.len())];
            let mut full = vec![0u8; x.max]; full[..part.len()].copy_from_slice(part);
            let body = if x.comp == 2 { compress18(&full) } else { full };
            let size = (32 + body.len() + 0x1f) & !0x1f; let mut pg = vec![0u8; size]; pg[32..32 + body.len()].copy_from_slice(&body);
            let dck = page_sum(0, &body); let hv = [0x4163043bu32, x.id, body.len() as u32, size as u32, off as u32, 0, 0, dck];
            let mut hb = [0u8; 32]; for (k, v) in hv.iter().enumerate() { u32w(&mut hb, k * 4, *v); } let hck = page_sum(dck, &hb); u32w(&mut hb, 24, hck); u32w(&mut hb, 28, dck);
            let mask = 0x4164536bu32 ^ addr as u32; for k in 0..8 { let v = u32::from_le_bytes([hb[k * 4], hb[k * 4 + 1], hb[k * 4 + 2], hb[k * 4 + 3]]) ^ mask; u32w(&mut pg, k * 4, v); }
            pid += 1; pages.push((pid, size)); x.pages.push((pid, body.len() as u32, off));
            if x.name == "AcDb:SummaryInfo" { summary_at = addr + 32; } if x.name == "AcDb:Preview" { preview_at = addr + 32; } if x.name == "AcDb:AppInfo" && app_at == 0 { app_at = addr + 32; }
            fpages.push(pg); addr += size; off += x.max;
        }
    }
    let sys_page = |ty: u32, data: &[u8]| -> (Vec<u8>, usize) {
        let c = compress18(data); let size = (0x14 + c.len() + 0x20 + 0x1f) & !0x1f; let mut pg = vec![0u8; size];
        u32w(&mut pg, 0, ty); u32w(&mut pg, 4, data.len() as u32); u32w(&mut pg, 8, c.len() as u32); u32w(&mut pg, 12, 2); u32w(&mut pg, 16, 0); pg[20..20 + c.len()].copy_from_slice(&c);
        let s = page_sum(page_sum(0, &pg[..20]), &c); u32w(&mut pg, 16, s); (pg, 20 + c.len())
    };
    // bản đồ phần
    let has_acds = ss.iter().any(|y| y.name == "AcDb:AcDsPrototype_1b");
    let mut order: Vec<&str> = vec![""]; if has_acds { order.push("AcDb:AcDsPrototype_1b"); }
    order.extend_from_slice(&["AcDb:AppInfo", "AcDb:Preview", "AcDb:SummaryInfo", "AcDb:RevHistory", "AcDb:AcDbObjects", "AcDb:ObjFreeSpace", "AcDb:Template", "AcDb:Handles", "AcDb:Classes", "AcDb:AuxHeader", "AcDb:Header"]);
    let mut sm = BW::new(); sm.rl(order.len() as u32); sm.rl(2); sm.rl(0x7400); sm.rl(0); sm.rl(order.len() as u32);
    for nm in &order {
        let (len, np, max, comp, id, pg): (usize, usize, usize, u32, u32, Vec<(u32, u32, usize)>) = if nm.is_empty() { (0, 0, 0x7400, 2, 0, vec![]) } else { let x = ss.iter().find(|y| y.name == *nm).unwrap(); (x.data.len(), x.pages.len(), x.max, x.comp, x.id, x.pages.clone()) };
        sm.rl(len as u32); sm.rl(0); sm.rl(np as u32); sm.rl(max as u32); sm.rl(1); sm.rl(comp); sm.rl(id); sm.rl(0);
        let nb = nm.as_bytes(); for k in 0..64 { sm.rc(if k < nb.len() { nb[k] as u32 } else { 0 }); }
        for (id, cs, off) in pg { sm.rl(id); sm.rl(cs); sm.rl(off as u32); sm.rl(0); }
    }
    let sm_id = pid + 2; let (sm_pg, _) = sys_page(0x4163003b, &sm.done()); let _sm_at = addr; pages.push((sm_id, sm_pg.len())); addr += sm_pg.len(); fpages.push(sm_pg);
    let pm_id = pid + 4; let pm_at = addr;
    let mut pm: Option<(Vec<u8>, usize)> = None;
    for _ in 0..4 {
        let mut w = BW::new(); for (id, sz) in &pages { w.rl(*id); w.rl(*sz as u32); } w.rl(pm_id); w.rl(pm.as_ref().map(|p| p.0.len() as u32).unwrap_or(0x20));
        let nx = sys_page(0x41630e3b, &w.done()); if let Some(p) = &pm { if nx.0.len() == p.0.len() { pm = Some(nx); break; } } pm = Some(nx);
    }
    let (pm_pg, pm_len) = pm.unwrap();
    let tail_at = pm_at + pm_len + 20; let file_len = tail_at + 0x6c;
    let mut hd = [0u8; 0x6c]; hd[..11].copy_from_slice(b"AcFssFcAJMB");
    for (p, v) in [(0x10, 0x6c), (0x14, 4), (0x24, 1), (0x28, pm_id as usize), (0x2c, pm_at + pm_pg.len() - 0x100), (0x34, tail_at), (0x40, pages.len() + 1), (0x44, 0x20), (0x48, 0x80), (0x4c, 0x40), (0x50, pm_id as usize), (0x54, pm_at - 0x100), (0x5c, sm_id as usize), (0x60, pm_id as usize)] { u32w(&mut hd, p, v as u32); }
    let c = crc32(&hd); u32w(&mut hd, 0x68, c);
    let mut enc = [0u8; 0x6c]; { let mut sd: u32 = 1; for k in 0..0x6c { sd = sd.wrapping_mul(0x343fd).wrapping_add(0x269ec3); enc[k] = hd[k] ^ ((sd >> 16) & 0xff) as u8; } }
    let mut u = vec![0u8; file_len.max(pm_at + pm_pg.len())];
    u[..6].copy_from_slice(vs.as_bytes());
    u[0x0b] = mv as u8; u[0x0c] = 3; u32w(&mut u, 0x0d, preview_at as u32); u[0x11] = 0x21; u[0x12] = 0x37; u[0x13] = 30; u32w(&mut u, 0x20, summary_at as u32); u32w(&mut u, 0x28, 0x80); u32w(&mut u, 0x2c, app_at as u32);
    if v32 { u32w(&mut u, 0x3c, 0x37); u32w(&mut u, 0x40, 0x37); }
    u[0x80..0x80 + 0x6c].copy_from_slice(&enc); let s2 = sent("f8466a0496730ed9162f6768d4f74a4ad0576876"); u[0xec..0xec + s2.len()].copy_from_slice(&s2);
    let mut p = 0x100; for pg in &fpages { u[p..p + pg.len()].copy_from_slice(pg); p += pg.len(); }
    u[pm_at..pm_at + pm_len].copy_from_slice(&pm_pg[..pm_len]);
    { let mut t = [0u8; 20]; u32w(&mut t, 0, 0x41630e3b); u32w(&mut t, 12, 2); u[pm_at + pm_len..pm_at + pm_len + 20].copy_from_slice(&t); }
    u[tail_at..tail_at + 0x6c].copy_from_slice(&enc);
    u.truncate(file_len);
    u
}

/* ================== Giao tiếp ================== */
struct Pairs(Vec<(i32, V)>);
impl crate::entw::Sink for Pairs {
    fn g(&mut self, c: i32, v: crate::entw::P) {
        use crate::entw::P;
        self.0.push((c, match v {
            P::R(x) => V::N(if !x.is_finite() || x.abs() < 1e-12 { 0.0 } else { x }),
            P::I(x) => V::S(js_str(x)),
            P::W(s) => V::S(String::from_utf16_lossy(s)),
            P::C(s) => V::S(char::decode_utf16(s.iter().copied()).map(|c| { let c = c.unwrap_or('\u{FFFD}'); if (c as u32) < 32 { ' ' } else { c } }).collect()),
            P::A(s) => V::S(s.into()),
            P::H(h) => V::S(format!("{:X}", h as u64)),
        }));
    }
}
/// Dựng băng (mã, giá trị) từ dạng gửi qua WebAssembly (xem entw.rs)
pub fn tape(k: &[u8], v: &[f64], s16: &[u16], slen: &[u32]) -> Vec<(i32, V)> {
    let mut o = Pairs(Vec::with_capacity(k.len())); crate::entw::expand(k, v, s16, slen, &mut o); o.0
}
/// Đọc tuỳ chọn: [ver u32][jday u32][jms u32][g1 38 byte][g2 38 byte][số REGION u32] rồi từng REGION:
/// [h f64][p0x f64][p0y f64][cỡ SAB u32][SAB][cỡ dữ liệu trong đối tượng u32 (0xFFFFFFFF: không có)][dữ liệu]
pub fn opts_from(b: &[u8]) -> Option<Opts> {
    let mut p = 0usize;
    let u32r = |p: &mut usize| -> Option<u32> { let x = b.get(*p..*p + 4)?; *p += 4; Some(u32::from_le_bytes([x[0], x[1], x[2], x[3]])) };
    let f64r = |p: &mut usize| -> Option<f64> { let x = b.get(*p..*p + 8)?; *p += 8; Some(f64::from_le_bytes(x.try_into().ok()?)) };
    let ver = u32r(&mut p)?; let jday = u32r(&mut p)?; let jms = u32r(&mut p)?;
    let g1 = String::from_utf8_lossy(b.get(p..p + 38)?).to_string(); p += 38; let g2 = String::from_utf8_lossy(b.get(p..p + 38)?).to_string(); p += 38;
    let n = u32r(&mut p)?; let mut regions = HashMap::new();
    for _ in 0..n {
        let h = f64r(&mut p)?; let x = f64r(&mut p)?; let y = f64r(&mut p)?;
        let sl = u32r(&mut p)? as usize; let sab = b.get(p..p + sl)?.to_vec(); p += sl;
        let il = u32r(&mut p)?; let inline = if il == 0xffffffff { None } else { let v = b.get(p..p + il as usize)?.to_vec(); p += il as usize; Some(v) };
        regions.insert(h as u64, Region { sab, inline, p0: (x, y) });
    }
    Some(Opts { ver, jday, jms, guid1: g1, guid2: g2, regions })
}

/* ================== Khối động: đồ thị ACAD_EVALUATION_GRAPH, tham số / grip / hành động, dữ liệu thể hiện ==================
   Ngược với bộ đọc dynblk.rs: đọc các mã DXF (đúng thứ tự bộ ghi DXF của CADIQQ in ra) và mã hoá theo bit. */
const DYN_CLS: [(&str, &str); 47] = [("BREAKDATA", "AcDbBreakData"), ("SPATIAL_FILTER", "AcDbSpatialFilter"), ("ACAD_EVALUATION_GRAPH", "AcDbEvalGraph"), ("BLOCKGRIPLOCATIONCOMPONENT", "AcDbBlockGripExpr"), ("ACDB_BLOCKREPRESENTATION_DATA", "AcDbBlockRepresentationData"),
    ("BLOCKLINEARPARAMETER", "AcDbBlockLinearParameter"), ("BLOCKXYPARAMETER", "AcDbBlockXYParameter"), ("BLOCKROTATIONPARAMETER", "AcDbBlockRotationParameter"), ("BLOCKFLIPPARAMETER", "AcDbBlockFlipParameter"),
    ("BLOCKPOINTPARAMETER", "AcDbBlockPointParameter"), ("BLOCKVISIBILITYPARAMETER", "AcDbBlockVisibilityParameter"), ("BLOCKLINEARGRIP", "AcDbBlockLinearGrip"), ("BLOCKXYGRIP", "AcDbBlockXYGrip"),
    ("BLOCKROTATIONGRIP", "AcDbBlockRotationGrip"), ("BLOCKFLIPGRIP", "AcDbBlockFlipGrip"), ("BLOCKVISIBILITYGRIP", "AcDbBlockVisibilityGrip"), ("BLOCKSTRETCHACTION", "AcDbBlockStretchAction"),
    ("BLOCKMOVEACTION", "AcDbBlockMoveAction"), ("BLOCKSCALEACTION", "AcDbBlockScaleAction"), ("BLOCKROTATEACTION", "AcDbBlockRotateAction"), ("BLOCKFLIPACTION", "AcDbBlockFlipAction"),
    ("BLOCKARRAYACTION", "AcDbBlockArrayAction"), ("BLOCKALIGNMENTPARAMETER", "AcDbBlockAlignmentParameter"), ("BLOCKBASEPOINTPARAMETER", "AcDbBlockBasepointParameter"),
    ("BLOCKPOLARPARAMETER", "AcDbBlockPolarParameter"), ("BLOCKPOLARGRIP", "AcDbBlockPolarGrip"), ("BLOCKPOLARSTRETCHACTION", "AcDbBlockPolarStretchAction"),
    ("BLOCKLOOKUPPARAMETER", "AcDbBlockLookupParameter"), ("BLOCKLOOKUPGRIP", "AcDbBlockLookupGrip"), ("BLOCKLOOKUPACTION", "AcDbBlockLookupAction"),
    ("ACDBASSOCNETWORK", "AcDbAssocNetwork"), ("ACDBASSOC2DCONSTRAINTGROUP", "AcDbAssoc2dConstraintGroup"), ("ACDBASSOCVARIABLE", "AcDbAssocVariable"), ("ACDBASSOCDEPENDENCY", "AcDbAssocDependency"), ("ACDBASSOCGEOMDEPENDENCY", "AcDbAssocGeomDependency"), ("ACDBASSOCVALUEDEPENDENCY", "AcDbAssocValueDependency"),
    ("ASSOCDIMDEPENDENCYBODY", "AcDbAssocDimDependencyBody"), ("BLOCKPARAMDEPENDENCYBODY", "AcDbBlockParameterDependencyBody"), ("ACDB_DYNAMICBLOCKPROXYNODE", "AcDbDynamicBlockProxyNode"), ("BLOCKUSERPARAMETER", "AcDbBlockUserParameter"), ("BLOCKPROPERTIESTABLE", "AcDbBlockPropertiesTable"),
    ("BLOCKPROPERTIESTABLEGRIP", "AcDbBlockPropertiesTableGrip"), ("BLOCKALIGNMENTGRIP", "AcDbBlockAlignmentGrip"), ("BLOCKHORIZONTALCONSTRAINTPARAMETER", "AcDbBlockHorizontalConstraintParameter"), ("BLOCKVERTICALCONSTRAINTPARAMETER", "AcDbBlockVerticalConstraintParameter"),
    ("BLOCKALIGNEDCONSTRAINTPARAMETER", "AcDbBlockAlignedConstraintParameter"), ("BLOCKRADIALCONSTRAINTPARAMETER", "AcDbBlockRadialConstraintParameter")];
/// cờ proxy của lớp (như AutoCAD ghi)
/// Màu dạng số nguyên 32 bit (MULTILEADER) → CMC
fn cmc_raw(d: &mut BW, v: f64) { let u = v as i64 as u32; if ver() >= 18 { d.bs(0); d.bl(u as i32); d.rc(0); } else { d.bs(match u >> 24 { 0xc0 => 256, 0xc1 => 0, _ => (u & 0xff) as i32 }); } }
/// Vật liệu: thứ tự trường ở mat.rs; mã thiếu lấy giá trị mặc định của AutoCAD
fn enc_material(d: &mut BW, r: &Rec, vv: u32) {
    use crate::mat::{F, MAT};
    for f in MAT { match *f {
        F::T(c) => d.t(&r.s(c, "")),
        F::C([a, b, c]) => { let m = tu32(r.n(a, 0.0)); d.rc(m); d.bd(r.n(b, 1.0)); if m == 1 { d.bl(r.n(c, 0.0) as i64 as i32); } }
        F::M([b, pj, tl, at, mx, src, file]) => {
            d.bd(r.n(b, 1.0)); for c in [pj, tl, at] { d.rc(tu32(r.n(c, 1.0))); } let m = r.all(mx); for k in 0..16 { d.bd(if m.len() == 16 { js_number(m[k]) } else if k % 5 == 0 { 1.0 } else { 0.0 }); }
            let s = tu32(r.n(src, if src == 273 { 0.0 } else { 1.0 })).min(1); d.rc(s); if s == 1 { d.t(&r.s(file, "")); }
        }
        F::D(c, v) => d.bd(if c > 0 { r.n(c, v) } else { let at = r.body.iter().position(|x| x.0 == 148).unwrap_or(r.body.len()); r.body[at..].iter().find(|x| x.0 == -c).map(|x| or0(js_number(&x.1))).unwrap_or(v) }), // mã 90 thứ hai: tự phát sáng
        F::L(c, v) => d.blf(if c > 0 { r.n(c, v) } else { v }),
        F::New => if vv < 21 { return; }
    } }
}
/// Kiểu hiển thị (từ 2013): đi theo thứ tự các cặp mã
fn enc_vstyle(d: &mut BW, r: &Rec) {
    let mut n70 = 0; for (i, (c, v)) in r.body.iter().enumerate() { let x = || or0(js_number(v)); match *c {
        1 | 2 => d.t(&vstr(v)), 70 => { n70 += 1; if n70 == 1 { d.blf(x()); } } 177 => d.bs(2), 176 => d.bsf(x()), 290 | 291 => d.b(truthy(x())), 90 => d.bl(x() as i64 as i32), 40 => d.bd(x()),
        62 => { let t = r.body.get(i + 1).filter(|q| q.0 == 420).map(|q| js_number(&q.1) as i64 as u32 & 0xffffff); let n = ti32(x()); cmc_raw(d, match (t, n) { (Some(t), _) => 0xc2000000u32 | t, (_, 256) => 0xc0000000, (_, 0) => 0xc1000000, (_, 257) => 0xc8000000, _ => 0xc3000000 | (n as u32 & 0xff) } as f64); }
        _ => {}
    } }
}
const CBYB: f64 = -1056964608.0;
/// Kiểu đường dẫn nhiều nhánh: thứ tự trường như bộ đọc ở mlead.rs
fn enc_mlstyle(d: &mut BW, hw: &mut BW, r: &Rec, vv: u32) {
    if vv >= 24 { d.bsf(r.n(179, 2.0)); } for (c, v) in [(170, 2.0), (171, 1.0), (172, 0.0)] { d.bsf(r.n(c, v)); } d.blf(r.n(90, 2.0)); d.bd(r.n(40, 0.0)); d.bd(r.n(41, 0.0)); d.bsf(r.n(173, 1.0)); cmc_raw(d, r.n(91, CBYB)); hw.h(5, r.hx(340)); d.blf(r.n(92, -2.0));
    d.b(truthy(r.n(290, 1.0))); d.bd(r.n(42, 2.0)); d.b(truthy(r.n(291, 1.0))); d.bd(r.n(43, 8.0)); d.t(&r.s(3, "")); hw.h(5, r.hx(341)); d.bd(r.n(44, 4.0)); d.t(&r.s(300, "")); hw.h(5, r.hx(342));
    for (c, v) in [(174, 1.0), (178, 1.0), (175, 1.0), (176, 0.0)] { d.bsf(r.n(c, v)); } cmc_raw(d, r.n(93, CBYB)); d.bd(r.n(45, 4.0)); d.b(truthy(r.n(292, 0.0))); d.b(truthy(r.n(297, 0.0))); d.bd(r.n(46, 4.0)); hw.h(5, r.hx(343)); cmc_raw(d, r.n(94, CBYB));
    for c in [47, 49, 140] { d.bd(r.n(c, 1.0)); } d.b(truthy(r.n(293, 1.0))); d.bd(r.n(141, 0.0)); d.b(truthy(r.n(294, 1.0))); d.bsf(r.n(177, 0.0)); d.bd(r.n(142, 1.0)); d.b(truthy(r.n(295, 0.0))); d.b(truthy(r.n(296, 0.0))); d.bd(r.n(143, 3.75));
    if vv >= 24 { d.bsf(r.n(271, 0.0)); d.bsf(r.n(272, 9.0)); d.bsf(r.n(273, 9.0)); } if vv >= 27 { d.b(truthy(r.n(298, 0.0))); }
}
/// MULTILEADER: các nhánh trước, nội dung sau (DXF ngược lại)
fn enc_mlead(d: &mut BW, hw: &mut BW, b: &[(i32, V)], vv: u32) {
    let find = |a: usize, z: usize, c: i32| (a..z).find(|&i| b[i].0 == c); let cut = |a: usize, z: usize| sub_rec(b[a.min(z)..z].to_vec()); let end = b.len();
    let i0 = find(0, end, 300).map(|i| i + 1).unwrap_or(0); let i1 = find(i0, end, 301).unwrap_or(end); let ver0 = cut(0, i0); let rest = cut((i1 + 1).min(end), end);
    let mut lead: Vec<(usize, usize)> = vec![]; let mut i = i0; while let Some(a) = find(i, i1, 302) { let z = find(a, i1, 303).unwrap_or(i1); lead.push((a + 1, z)); i = z.max(a + 1); }
    let ce = lead.first().map(|x| x.0 - 1).or_else(|| find(i0, i1, 272)).unwrap_or(i1); let c = cut(i0, ce); let tail = cut(lead.last().map(|x| x.1).unwrap_or(ce), i1);
    let pts = |r: &Rec, c: i32| -> Vec<P3> { let (x, y, z) = (r.all(c), r.all(c + 10), r.all(c + 20)); (0..x.len()).map(|i| p3(or0(pf(x[i])), y.get(i).map(|v| or0(pf(v))).unwrap_or(0.0), z.get(i).map(|v| or0(pf(v))).unwrap_or(0.0))).collect() };
    if vv >= 24 { d.bsf(ver0.n(270, 2.0)); } d.bl(lead.len() as i32);
    for &(a, z) in &lead {
        let mut ln: Vec<(usize, usize)> = vec![]; let mut i = a; while let Some(p) = find(i, z, 304) { let q = find(p, z, 305).unwrap_or(z); ln.push((p + 1, q)); i = q.max(p + 1); }
        let h = cut(a, ln.first().map(|x| x.0 - 1).unwrap_or(z)); let t = cut(ln.last().map(|x| x.1).unwrap_or(a), z);
        d.b(truthy(h.n(290, 1.0))); d.b(truthy(h.n(291, 1.0))); d.bd3(h.p(10, Z3)); d.bd3(h.p(11, X3)); let (b1, b2) = (pts(&h, 12), pts(&h, 13)); let k = b1.len().min(b2.len()); d.bl(k as i32); for i in 0..k { d.bd3(b1[i]); d.bd3(b2[i]); }
        d.blf(h.n(90, 0.0)); d.bd(h.n(40, 0.0)); d.bl(ln.len() as i32);
        for &(p, q) in &ln {
            let l = cut(p, q); let v = pts(&l, 10); d.bl(v.len() as i32); for x in &v { d.bd3(*x); }
            let brk: Vec<usize> = (p..q).filter(|&i| b[i].0 == 90).collect(); d.bl(brk.len() as i32);
            for (j, &i) in brk.iter().enumerate() { let s = cut(i, brk.get(j + 1).copied().unwrap_or(q)); d.blf(s.n(90, 0.0)); let (s1, s2) = (pts(&s, 11), pts(&s, 12)); let k = s1.len().min(s2.len()); d.bl(k as i32); for i in 0..k { d.bd3(s1[i]); d.bd3(s2[i]); } }
            d.blf(l.n(91, 0.0)); if vv >= 24 { d.bsf(l.n(170, 1.0)); cmc_raw(d, l.n(92, CBYB)); hw.h(5, l.hx(340)); d.blf(l.n(171, -2.0)); d.bd(l.n(40, 0.0)); hw.h(5, l.hx(341)); d.blf(l.n(93, 0.0)); }
        }
        if vv >= 24 { d.bsf(t.n(271, 0.0)); }
    }
    d.bd(c.n(40, 1.0)); d.bd3(c.p(10, Z3)); for (k, v) in [(41, 4.0), (140, 4.0), (145, 2.0)] { d.bd(c.n(k, v)); } for k in 174..=177 { d.bsf(c.n(k, if k < 176 { 1.0 } else { 0.0 })); }
    let tx = truthy(c.n(290, 0.0)); d.b(tx);
    if tx != 0 {
        d.t(&c.s(304, "")); d.bd3(c.p(11, EZ)); hw.h(5, c.hx(340)); d.bd3(c.p(12, Z3)); d.bd3(c.p(13, X3)); for (k, v) in [(42, 0.0), (43, 0.0), (44, 0.0), (45, 1.0)] { d.bd(c.n(k, v)); } d.bsf(c.n(170, 1.0)); cmc_raw(d, c.n(90, CBYB)); d.bsf(c.n(171, 1.0)); d.bsf(c.n(172, 5.0)); cmc_raw(d, c.n(91, CBYB)); d.bd(c.n(141, 1.5)); d.blf(c.n(92, 0.0));
        d.b(truthy(c.n(291, 0.0))); d.b(truthy(c.n(292, 0.0))); d.bsf(c.n(173, 0.0)); d.b(truthy(c.n(293, 0.0))); d.bd(c.n(142, 0.0)); d.bd(c.n(143, 0.0)); d.b(truthy(c.n(294, 0.0))); let cs = c.all(144); d.bl(cs.len() as i32); for x in &cs { d.bd(or0(pf(x))); } d.b(truthy(c.n(295, 0.0))); d.b(0);
    } else {
        let bk = truthy(c.n(296, 0.0)); d.b(bk);
        if bk != 0 { hw.h(5, c.hx(341)); d.bd3(c.p(14, EZ)); d.bd3(c.p(15, Z3)); d.bd3(c.p(16, p3(1.0, 1.0, 1.0))); d.bd(c.n(46, 0.0)); cmc_raw(d, c.n(93, CBYB)); let m = c.all(47); for i in 0..16 { d.bd(m.get(i).map(|v| or0(pf(v))).unwrap_or(if i % 5 == 0 { 1.0 } else { 0.0 })); } }
    }
    d.bd3(c.p(110, Z3)); d.bd3(c.p(111, X3)); d.bd3(c.p(112, Y3)); d.b(truthy(c.n(297, 0.0))); if vv >= 24 { d.bsf(tail.n(273, 9.0)); d.bsf(tail.n(272, 9.0)); }
    let r = &rest; hw.h(5, r.hx(340)); d.blf(r.n(90, 0.0)); d.bsf(r.n(170, 1.0)); cmc_raw(d, r.n(91, CBYB)); hw.h(5, r.hx(341)); d.blf(r.n(171, -2.0)); d.b(truthy(r.n(290, 1.0))); d.b(truthy(r.n(291, 1.0))); d.bd(r.n(41, 8.0)); hw.h(5, r.hx(342)); d.bd(r.n(42, 4.0)); d.bsf(r.n(172, 2.0)); hw.h(5, r.hx(343));
    d.bsf(r.n(173, 1.0)); d.bsf(r.n(95, 1.0)); d.bsf(r.n(174, 1.0)); d.bsf(r.n(175, 0.0)); cmc_raw(d, r.n(92, CBYB)); d.b(truthy(r.n(292, 0.0))); hw.h(5, r.hx(344)); cmc_raw(d, r.n(93, CBYB)); d.bd3(r.p(10, p3(1.0, 1.0, 1.0))); d.bd(r.n(43, 0.0)); d.bsf(r.n(176, 0.0)); d.b(truthy(r.n(293, 0.0)));
    let (a, ah) = (r.all(94), r.all(345)); let k = if vv < 24 { a.len().min(ah.len()) } else { 0 }; if vv < 24 { d.bl(k as i32); } for i in 0..k { d.blf(pf(a[i])); hw.h(5, hn(pint(ah[i], 16))); }
    let (lh, lt, li, lw) = (r.all(330), r.all(302), r.all(177), r.all(44)); let k = lh.len().min(lt.len()); d.bl(k as i32); for i in 0..k { hw.h(4, hn(pint(lh[i], 16))); d.t(&vstr(lt[i])); d.bsf(li.get(i).map(|v| pf(v)).unwrap_or(0.0)); d.bd(lw.get(i).map(|v| or0(pf(v))).unwrap_or(0.0)); }
    d.b(truthy(r.n(294, 0.0))); d.bsf(r.n(178, 0.0)); d.bsf(r.n(179, 1.0)); d.bd(r.n(45, 1.0)); if vv >= 24 { d.bsf(r.n(271, 0.0)); d.bsf(r.n(272, 9.0)); d.bsf(r.n(273, 9.0)); } if vv >= 27 { d.b(truthy(r.n(295, 0.0))); }
}
fn dyn_pfl(t: &str) -> u32 { if t == "SPATIAL_FILTER" { 0 } else if t == "BREAKDATA" { 1024 } else if t == "BLOCKPARAMDEPENDENCYBODY" { 1 } else if t.starts_with("ACDBASSOC") || t.starts_with("ASSOC") { 1025 } else { 1153 } }
fn is_dyn_obj(t: &str) -> bool { DYN_CLS.iter().any(|x| x.0 == t) }
/// con trỏ đọc tuần tự các mã của bản ghi (tìm mã kế tiếp từ vị trí hiện tại)
struct Cur<'a> { b: &'a [(i32, V)], i: usize }
impl<'a> Cur<'a> {
    fn find(&self, c: i32) -> Option<usize> { (self.i..self.b.len()).find(|&j| self.b[j].0 == c) }
    fn take(&mut self, c: i32) -> Option<&'a V> { let j = self.find(c)?; self.i = j + 1; Some(&self.b[j].1) }
    fn n(&mut self, c: i32) -> f64 { self.take(c).map(|v| { let x = pf(v); if x.is_finite() { x } else { 0.0 } }).unwrap_or(0.0) }
    fn s(&mut self, c: i32) -> String { self.take(c).map(vstr).unwrap_or_default() }
    fn hx(&mut self, c: i32) -> u64 { self.take(c).map(|v| hn(pint(v, 16))).unwrap_or(0) }
    fn p3(&mut self, c: i32) -> P3 { let st = if c == 140 { 1 } else { 10 }; P3 { x: self.n(c), y: self.n(c + st), z: self.n(c + 2 * st) } }
    fn peek(&self, k: usize) -> i32 { self.b.get(self.i + k).map(|x| x.0).unwrap_or(-1) }
    fn count(&self, c: i32) -> usize { self.b[self.i..].iter().filter(|x| x.0 == c).count() }
}
/// AcDbEvalVariant: ck = true → 170 kiểu + 300/140/90, không thì mã gốc của giá trị
fn variant(d: &mut BW, c: &mut Cur, ck: bool) {
    let t = if ck { c.n(170) as i32 } else { match c.peek(0) { x @ (1 | 10 | 40 | 70 | 90) => x, _ => -9999 } };
    match t { 1 | 300 => { d.bs(t); d.t(&c.s(if ck { 300 } else { t })); } 40 => { d.bs(40); d.bd(c.n(if ck { 140 } else { 40 })); } 90 => { d.bs(90); d.blf(c.n(90)); } 70 => { d.bs(70); d.bsf(c.n(if ck { 171 } else { 70 })); } 10 => { d.bs(10); let p = c.p3(10); d.bd3(p); } _ => d.bs(-9999) }
}
/// Mạng ràng buộc (AcDbAssoc*): ngược với dynblk.rs, đọc mã DXF theo đúng thứ tự AutoCAD in
fn write_assoc(ty: &str, c: &mut Cur, d: &mut BW, hw: &mut BW) {
    let v13 = ver() >= 27;
    fn owned(c: &mut Cur, d: &mut BW, hw: &mut BW) { let n = c.n(90) as i32; d.bl(n); for _ in 0..n.max(0) { let o = c.peek(0) == 360; d.b(o as u32); hw.h(if o { 3 } else { 4 }, c.hx(if o { 360 } else { 330 })); } }
    if matches!(ty, "ACDBASSOCNETWORK" | "ACDBASSOCVARIABLE" | "ACDBASSOC2DCONSTRAINTGROUP") {
        c.n(90); d.bs(if v13 { 2 } else { 1 }); d.blf(c.n(90)); hw.h(4, c.hx(330)); hw.h(3, c.hx(360)); d.blf(c.n(90)); d.blf(c.n(90)); owned(c, d, hw);
        let x = [c.n(90), c.n(90), c.n(90), c.n(90)]; if v13 { d.bsf(x[0]); d.blf(x[1]); d.bsf(x[2]); d.blf(x[3]); }
        match ty {
            "ACDBASSOCNETWORK" => { d.bsf(c.n(90)); d.blf(c.n(90)); owned(c, d, hw); d.blf(c.n(90)); }
            "ACDBASSOCVARIABLE" => { d.bsf(c.n(90)); for _ in 0..4 { d.t(&c.s(1)); } variant(d, c, false); d.b(truthy(c.n(290))); d.b(truthy(c.n(290))); let n = c.n(90) as i32; d.bl(n); for _ in 0..n.max(0) { hw.h(3, c.hx(360)); d.blf(c.n(90)); } }
            _ => {
                d.bsf(c.n(90)); d.b(truthy(c.n(70))); for _ in 0..3 { let p = c.p3(10); d.bd3(p); } hw.h(3, c.hx(360)); let n = c.n(90) as i32; d.bl(n); for _ in 0..n.max(0) { hw.h(3, c.hx(360)); }
                d.blf(c.n(90)); let (a, b, f) = (c.n(90), c.n(90), c.n(290)); let m = (c.n(90) as i32).max(0); let hd: Vec<(String, f64)> = (0..m).map(|_| (c.s(1), c.n(90))).collect();
                if v13 {
                    d.blf(a); d.blf(b); d.b(truthy(f)); let mut names: Vec<&str> = Vec::new(); for (s, _) in &hd { if !names.contains(&s.as_str()) { names.push(s); } }
                    d.bl(names.len() as i32); for s in &names { d.t(s); } d.bl(m); for (s, id) in &hd { d.b(0); d.bl(names.iter().position(|x| x == s).unwrap_or(0) as i32 + 1); d.blf(*id); }
                } else { d.bl(m); }
                for (cl, id) in hd {
                    if !v13 { d.t(&cl); } d.blf(id); c.n(90); let k = c.n(90) as i32; let con: Vec<f64> = (0..k.max(0)).map(|_| c.n(90)).collect(); let st = tu32(c.n(70)); if !v13 { d.rc(st); } d.bl(k); for v in con { d.blf(v); } if v13 { d.rc(st); }
                    if cl.starts_with("AcConstrained") {
                        hw.h(4, c.hx(330)); d.blf(c.n(90));
                        match &cl[13..] {
                            "ImplicitPoint" => { d.rc(tu32(c.n(280))); d.blf(c.n(90)); d.blf(c.n(90)); }
                            "Point" => { let p = c.p3(10); d.bd3(p); }
                            "Ellipse" | "BoundedEllipse" => { let p = c.p3(10); d.bd3(p); let p = c.p3(11); d.bd3(p); d.bd(c.n(40)); if cl.ends_with("BoundedEllipse") { let p = c.p3(10); d.bd3(p); let p = c.p3(11); d.bd3(p); } }
                            "Spline" => {
                                d.b(truthy(c.n(70))); d.b(truthy(c.n(70))); d.blf(c.n(90)); d.bd(c.n(40));
                                for k in 0..3 { let n = (c.n(90) as i32).max(0); d.bl(n); d.blf(c.n(90)); d.blf(c.n(90)); for _ in 0..n { if k < 2 { d.bd(c.n(40)); } else { let p = c.p3(10); d.bd3(p); } } }
                                let n = (c.n(90) as i32).max(0); d.bl(n); for _ in 0..n { d.blf(c.n(90)); }
                            }
                            "RigidSet" => { d.b(truthy(c.n(290))); for _ in 0..16 { d.bd(c.n(40)); } let n = (c.n(90) as i32).max(0); d.bl(n); for _ in 0..n { d.blf(c.n(90)); } }
                            "Circle" | "Arc" => { for _ in 0..3 { let p = c.p3(10); d.bd3(p); } for _ in 0..3 { d.bd(c.n(40)); } let x = c.n(40); if v13 { d.bd(x); } if cl.ends_with("Arc") { let p = c.p3(10); d.bd3(p); let p = c.p3(11); d.bd3(p); } }
                            x => { for _ in 0..2 { let p = c.p3(10); d.bd3(p); } if x == "BoundedLine" { d.b(truthy(c.n(290))); let p = c.p3(10); d.bd3(p); let p = c.p3(11); d.bd3(p); } }
                        }
                    } else if cl == "AcHelpParameter" { d.bd(c.n(40)); d.b(truthy(c.n(290))); } else {
                        d.blf(c.n(90)); d.b(truthy(c.n(290))); d.b(truthy(c.n(290)));
                        match cl.as_str() {
                            "AcHorizontalConstraint" | "AcVerticalConstraint" => d.blf(c.n(90)),
                            "AcG2SmoothConstraint" => { let n = (c.n(90) as i32).max(0); d.bl(n); for _ in 0..n { d.blf(c.n(90)); } }
                            "AcDistanceConstraint" | "AcRadiusDiameterConstraint" | "AcAngleConstraint" => { hw.h(5, c.hx(340)); hw.h(5, c.hx(340)); let k = tu32(c.n(280)); d.rc(k); if cl.starts_with("AcD") && k != 0 { let p = c.p3(10); d.bd3(p); } }
                            _ => {}
                        }
                    }
                }
            }
        }
        return;
    }
    if ty.ends_with("DEPENDENCYBODY") { d.bsf(c.n(90)); d.bsf(c.n(90)); d.t(&c.s(1)); d.bsf(c.n(90)); return; }
    d.bsf(c.n(90)); d.blf(c.n(90)); for _ in 0..4 { d.b(truthy(c.n(290))); } d.blf(c.n(90)); hw.h(4, c.hx(330)); let p = truthy(c.n(290)); d.b(p);
    if p != 0 { d.t(&c.s(1)); d.bsf(c.n(90)); let n = (c.n(91) as i32).max(0); d.bl(n); for _ in 0..n { d.rc(tu32(c.n(281))); d.rc(tu32(c.n(280))); hw.h(4, c.hx(332)); } } // đường dẫn tới đối tượng trong tham chiếu khối
    hw.h(4, c.hx(330)); hw.h(4, c.hx(330)); hw.h(3, c.hx(360)); d.blf(c.n(90));
    match ty {
        "ACDBASSOCVALUEDEPENDENCY" => { d.bsf(c.n(90)); d.t(&c.s(1)); variant(d, c, false); }
        "ACDBASSOCGEOMDEPENDENCY" => { d.bsf(c.n(90)); d.b(truthy(c.n(290))); let s = c.s(1); if v13 { d.b(0); d.bl(match s.as_str() { "AcDbAssocEdgePersSubentId" => 3, "AcDbAssocSimplePersSubentId" => 2, _ => 1 }); } else { d.t(&s); } if s == "AcDbAssocEdgePersSubentId" { for _ in 0..3 { d.blf(c.n(90)); } } else if s == "AcDbAssocSimplePersSubentId" { c.n(90); d.bs(if v13 { 1 } else { 0 }); d.blf(c.n(90)); d.blf(c.n(90)); let f = truthy(c.n(290)); if v13 { d.b(f); } } d.b(truthy(c.n(290))); }
        _ => {}
    }
}
impl<'a> Writer<'a> {
    fn write_dyn(&self, r: &Rec, h: u64) {
        let ty = r.ty.as_str(); let Some(&t) = self.class_num.get(ty) else { return };
        let mut d = self.obj_start(t, Some(r), h); let mut hw = self.obj_handles(Some(r), None);
        let mut c = Cur { b: &r.body, i: 0 };
        if ty == "ACAD_EVALUATION_GRAPH" {
            d.blf(c.n(96)); d.blf(c.n(97)); let nn = c.count(360); d.bl(nn as i32);
            for _ in 0..nn { d.blf(c.n(91)); d.blf(c.n(93)); d.blf(c.n(95)); hw.h(3, c.hx(360)); for _ in 0..4 { d.blf(c.n(92)); } }
            let ne = c.count(94); d.bl(ne as i32);
            for _ in 0..ne { d.blf(c.n(92)); d.blf(c.n(93)); d.blf(c.n(94)); d.blf(c.n(91)); d.blf(c.n(91)); for _ in 0..5 { d.blf(c.n(92)); } }
            self.pack(h, d, hw); return;
        }
        if ty == "BREAKDATA" { // khe ngắt (DIMBREAK)
            d.blf(c.n(70)); hw.h(4, c.hx(330)); let k = c.n(90) as i32; d.bl(k);
            for _ in 0..k {
                hw.h(4, 0); d.bl(0); if self.vv >= 18 { d.b(1); } else { hw.h(3, 0); } if self.vv >= 27 { d.b(0); } let kind = c.n(71); d.blf(kind); d.blf(c.n(72)); d.blf(c.n(91)); let p = c.p3(10); d.bd3(p); let p = c.p3(11); d.bd3(p);
                if kind == 0.0 { d.bl(1); hw.h(4, c.hx(331)); d.blf(c.n(73)); d.blf(c.n(92)); } d.bl(0);
            }
            self.pack(h, d, hw); return;
        }
        if ty == "SPATIAL_FILTER" { // đường cắt XCLIP
            let n = c.n(70) as i32; d.bs(n); for _ in 0..n.max(0) { let (x, y) = (c.n(10), c.n(20)); d.rd(x); d.rd(y); }
            let p = c.p3(210); d.bd3(p); let p = c.p3(11); d.bd3(p); d.bsf(c.n(71)); let f = c.n(72); d.bsf(f); if f == 1.0 { d.bd(c.n(40)); } let f = c.n(73); d.bsf(f); if f == 1.0 { d.bd(c.n(41)); }
            for _ in 0..24 { d.bd(c.n(40)); } self.pack(h, d, hw); return;
        }
        if ty == "ACDB_BLOCKREPRESENTATION_DATA" { d.bsf(c.n(70)); hw.h(5, c.hx(340)); self.pack(h, d, hw); return; }
        if ty.starts_with("ACDBASSOC") || ty.ends_with("DEPENDENCYBODY") { write_assoc(ty, &mut c, &mut d, &mut hw); self.pack(h, d, hw); return; }
        // AcDbEvalExpr: -1, phiên bản 33/427, giá trị (-9999 = không có), id nút
        let id = c.n(90); let (va, vb) = (c.n(98), c.n(99)); d.bl(-1); d.blf(if va > 0.0 { va } else { 33.0 }); d.blf(if vb > 0.0 { vb } else { 427.0 });
        if c.peek(0) == 1 && c.peek(1) == 70 { // giá trị tính được của nút: 1 = "", 70 = kiểu, giá trị
            c.s(1); let t = c.n(70) as i32; match t { 40 => { d.bs(40); d.bd(c.n(140)); } 10 | 11 => { d.bs(t); let p = c.p3(t); d.bd3(p); } 1 | 300 => { d.bs(t); d.t(&c.s(t)); } 70 | 170 => { d.bs(t); d.bsf(c.n(t)); } 90 | 91 => { d.bs(t); d.blf(c.n(t)); } _ => d.bs(-9999) }
        } else { d.bs(-9999); }
        d.blf(id);
        if ty == "ACDB_DYNAMICBLOCKPROXYNODE" { self.pack(h, d, hw); return; }
        if ty == "BLOCKGRIPLOCATIONCOMPONENT" { d.blf(c.n(91)); d.t(&c.s(300)); self.pack(h, d, hw); return; }
        // AcDbBlockElement: tên, phiên bản nút 25/104, 1071
        d.t(&c.s(300)); c.n(98); c.n(99); d.bl(25); d.bl(104); d.blf(c.n(1071));
        let list = |d: &mut BW, c: &mut Cur, cc: i32, ic: i32, tc: i32| { let n = c.n(cc) as i32; d.bl(n); for _ in 0..n.max(0) { d.blf(c.n(ic)); d.t(&c.s(tc)); } };
        let vset = |d: &mut BW, c: &mut Cur, fc: i32, c1: i32, nc: i32, lc: i32| { d.blf(c.n(fc)); d.bd(c.n(c1)); d.bd(c.n(c1 + 1)); d.bd(c.n(c1 + 2)); let n = c.n(nc) as i32; d.bl(n); for _ in 0..n.max(0) { d.bd(c.n(lc)); } };
        let is_param = ty.ends_with("PARAMETER"); let is_grip = ty.ends_with("GRIP");
        let is_tab = ty == "BLOCKPROPERTIESTABLE"; let is_con = ty.ends_with("CONSTRAINTPARAMETER");
        if is_param || is_tab {
            d.b(truthy(c.n(280))); d.b(truthy(c.n(281)));
            if matches!(ty, "BLOCKPOINTPARAMETER" | "BLOCKVISIBILITYPARAMETER" | "BLOCKBASEPOINTPARAMETER" | "BLOCKLOOKUPPARAMETER" | "BLOCKUSERPARAMETER" | "BLOCKPROPERTIESTABLE") {
                d.bd3(c.p3(1010)); let g = c.n(93); list(&mut d, &mut c, 170, 91, 301); list(&mut d, &mut c, 171, 92, 302); d.blf(g);
            } else {
                d.bd3(c.p3(1010)); d.bd3(c.p3(1011)); c.n(170); let ids = [c.n(91), c.n(91), c.n(91), c.n(91)];
                for k in 0..4 { list(&mut d, &mut c, 171 + k, 92 + k, 301 + k); } for v in ids { d.blf(v); } d.blf(c.n(177));
            }
            match ty {
                _ if is_con => { hw.h(4, c.hx(330)); d.t(&c.s(305)); d.t(&c.s(306)); d.bd(c.n(140)); c.s(307); vset(&mut d, &mut c, 96, 141, 175, 144); }
                "BLOCKUSERPARAMETER" => { d.bsf(c.n(90)); hw.h(4, c.hx(330)); d.t(&c.s(301)); c.s(309); d.bs(-9999); d.bsf(c.n(170)); }
                "BLOCKPROPERTIESTABLE" => {
                    d.blf(c.n(90)); d.t(&c.s(300)); d.t(&c.s(301)); let nc = c.n(91) as i32; d.bl(nc);
                    for _ in 0..nc.max(0) { hw.h(5, c.hx(340)); d.bsf(c.n(170)); d.bsf(c.n(171)); d.t(&c.s(300)); d.t(&c.s(301)); d.blf(c.n(90)); variant(&mut d, &mut c, true); variant(&mut d, &mut c, true); for k in 0..5 { d.b(truthy(c.n(290 + k))); } d.t(&c.s(302)); hw.h(3, c.hx(340)); }
                    let nr = c.n(92) as i32; d.bl(nr); for _ in 0..nr.max(0) { d.blf(c.n(90)); for _ in 0..nc.max(0) { variant(&mut d, &mut c, true); } }
                    d.blf(c.n(93)); for k in 0..3 { d.b(truthy(c.n(290 + k))); }
                }
                "BLOCKLINEARPARAMETER" => { d.t(&c.s(305)); d.t(&c.s(306)); d.bd(c.n(140)); c.s(307); vset(&mut d, &mut c, 96, 141, 175, 144); }
                "BLOCKROTATIONPARAMETER" => { let at = c.i; c.s(305); c.s(306); let p = c.p3(1011); c.i = at; d.bd3(p); d.t(&c.s(305)); d.t(&c.s(306)); c.p3(1011); d.bd(c.n(140)); c.s(307); vset(&mut d, &mut c, 96, 141, 175, 144); }
                "BLOCKXYPARAMETER" => { for k in 305..=308 { d.t(&c.s(k)); } d.bd(c.n(141)); d.bd(c.n(140)); c.s(309); vset(&mut d, &mut c, 97, 146, 176, 149); c.s(410); vset(&mut d, &mut c, 96, 142, 175, 145); }
                "BLOCKPOLARPARAMETER" => { for k in 305..=308 { d.t(&c.s(k)); } d.bd(c.n(140)); c.s(309); vset(&mut d, &mut c, 96, 141, 175, 144); c.s(410); vset(&mut d, &mut c, 97, 145, 176, 148); }
                "BLOCKLOOKUPPARAMETER" => { let (a, b) = (c.s(303), c.s(304)); d.blf(c.n(94)); d.t(&a); d.t(&b); }
                "BLOCKFLIPPARAMETER" => { for k in 305..=308 { d.t(&c.s(k)); } d.bd3(c.p3(1012)); let t9 = c.s(309); d.blf(c.n(96)); d.t(&t9); }
                "BLOCKPOINTPARAMETER" => { d.t(&c.s(303)); d.t(&c.s(304)); d.bd3(c.p3(1011)); }
                "BLOCKBASEPOINTPARAMETER" => { d.bd3(c.p3(1011)); d.bd3(c.p3(1012)); }
                "BLOCKALIGNMENTPARAMETER" => { d.b(truthy(c.n(280))); }
                "BLOCKVISIBILITYPARAMETER" => {
                    d.b(truthy(c.n(281))); d.t(&c.s(301)); d.t(&c.s(302)); d.b(truthy(c.n(91)));
                    let n = c.n(93) as i32; d.bl(n); for _ in 0..n.max(0) { hw.h(5, c.hx(331)); }
                    let ns = c.n(92) as i32; d.bl(ns);
                    for _ in 0..ns.max(0) { d.t(&c.s(303)); let a = c.n(94) as i32; let hs: Vec<u64> = (0..a.max(0)).map(|_| c.hx(332)).collect(); let b = c.n(95) as i32; let hs2: Vec<u64> = (0..b.max(0)).map(|_| c.hx(333)).collect();
                        d.bl(a); d.bl(b); for x in hs { hw.h(5, x); } for x in hs2 { hw.h(5, x); } }
                }
                _ => {}
            }
        } else if is_grip {
            d.blf(c.n(91)); d.blf(c.n(92)); d.bd3(c.p3(1010)); d.b(truthy(c.n(280))); d.blf(c.n(93));
            if ty == "BLOCKLINEARGRIP" || ty == "BLOCKALIGNMENTGRIP" { d.bd3(c.p3(140)); }
            else if ty == "BLOCKFLIPGRIP" { let p = c.p3(140); d.blf(c.n(93)); d.bd3(p); }
        } else {
            // AcDbBlockAction: DXF 70 + 91…, 71 + 330…, 1010 → DWG điểm, chọn, phụ thuộc
            let n = c.n(70) as i32; let ids: Vec<f64> = (0..n.max(0)).map(|_| c.n(91)).collect(); let m = c.n(71) as i32; let hs: Vec<u64> = (0..m.max(0)).map(|_| c.hx(330)).collect();
            d.bd3(c.p3(1010)); d.bl(m); for x in hs { hw.h(5, x); } d.bl(n); for v in ids { d.blf(v); }
            let with_base = |d: &mut BW, c: &mut Cur| { let a = c.n(92); let b = c.n(93); let t1 = c.s(301); let t2 = c.s(302); let p = c.p3(1011); let f = c.n(280); let q = c.p3(1012); d.bd3(p); d.blf(a); d.t(&t1); d.blf(b); d.t(&t2); d.b(truthy(f)); d.bd3(q); };
            let pairs = |d: &mut BW, c: &mut Cur, k: i32, ic: i32, tc: i32| { let ids: Vec<f64> = (0..k).map(|i| c.n(ic + i)).collect(); let ts: Vec<String> = (0..k).map(|i| c.s(tc + i)).collect(); for i in 0..k as usize { d.blf(ids[i]); d.t(&ts[i]); } };
            match ty {
                "BLOCKMOVEACTION" => { d.blf(c.n(92)); d.t(&c.s(301)); d.blf(c.n(93)); d.t(&c.s(302)); d.bd(c.n(140)); d.bd(c.n(141)); d.rc(tu32(c.n(280))); }
                "BLOCKSTRETCHACTION" => {
                    d.blf(c.n(92)); d.t(&c.s(301)); d.blf(c.n(93)); d.t(&c.s(302));
                    let n = c.n(72) as i32; d.bl(n); for _ in 0..n.max(0) { let x = c.n(1011); let y = c.n(1021); d.rd2(P3 { x, y, z: 0.0 }); }
                    let n = c.n(73) as i32; d.bl(n); for _ in 0..n.max(0) { hw.h(5, c.hx(331)); let k = c.n(74) as i32; d.bl(k); for _ in 0..k.max(0) { d.blf(c.n(94)); } }
                    let n = c.n(75) as i32; d.bl(n); for _ in 0..n.max(0) { d.blf(c.n(95)); let k = c.n(76) as i32; d.bl(k); for _ in 0..k.max(0) { d.blf(c.n(94)); } }
                    d.bd(c.n(140)); d.bd(c.n(141)); d.rc(tu32(c.n(280)));
                }
                "BLOCKPOLARSTRETCHACTION" => {
                    for k in 0..6 { d.blf(c.n(92 + k)); d.t(&c.s(301 + k)); }
                    let n = c.n(73) as i32; d.bl(n); for _ in 0..n.max(0) { let x = c.n(1011); let y = c.n(1021); d.rd2(P3 { x, y, z: 0.0 }); }
                    let n = c.n(72) as i32; d.bl(n); for _ in 0..n.max(0) { hw.h(5, c.hx(331)); }
                    let n = c.n(74) as i32; d.bl(n); for _ in 0..n.max(0) { hw.h(5, c.hx(332)); let k = c.n(75) as i32; d.bl(k); for _ in 0..k.max(0) { d.blf(c.n(76)); } }
                    d.bl(0); // 78: tham số bị kéo theo (chưa dùng)
                    d.bd(c.n(141)); d.bd(c.n(140)); d.blf(c.n(77));
                }
                "BLOCKLOOKUPACTION" => {
                    let nr = c.n(92) as i32; let nc = c.n(93) as i32; d.bl(nr); d.bl(nc); c.s(301);
                    for _ in 0..nr.max(0) * nc.max(0) { d.t(&c.s(302)); }
                    for _ in 0..nc.max(0) { c.s(303); for k in [94, 95, 96] { d.blf(c.n(k)); } d.b(truthy(c.n(282))); d.t(&c.s(305)); d.b(truthy(c.n(281))); d.t(&c.s(304)); }
                    d.b(truthy(c.n(280)));
                }
                "BLOCKSCALEACTION" => { with_base(&mut d, &mut c); pairs(&mut d, &mut c, 3, 94, 303); d.rc(0); }
                "BLOCKROTATEACTION" => { with_base(&mut d, &mut c); d.blf(c.n(94)); d.t(&c.s(303)); }
                "BLOCKFLIPACTION" => { pairs(&mut d, &mut c, 4, 92, 301); }
                "BLOCKARRAYACTION" => { pairs(&mut d, &mut c, 4, 92, 301); d.bd(c.n(140)); d.bd(c.n(141)); }
                _ => {}
            }
        }
        self.pack(h, d, hw);
    }
}
