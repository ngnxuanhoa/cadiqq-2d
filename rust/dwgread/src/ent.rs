//! Dựng đối tượng vẽ thẳng từ bản ghi (mã nhóm) — làm đúng như `convert` trong js/dxf.js, dùng chung cho DXF và DWG.
//!
//! Loại đã làm ở đây: LINE, CIRCLE, ARC, LWPOLYLINE, POLYLINE (chưa làm cong), POINT, SOLID, TRACE, 3DFACE, ELLIPSE, TEXT, MTEXT, INSERT, SPLINE, HATCH, DIMENSION, LEADER, ATTDEF, MLINE.
//! Trường hợp đặc biệt (đối tượng ẩn, dữ liệu riêng của CADIQQ, chữ soi gương / kiểu nghiêng, giá trị hỏng…)
//! thì `emit` trả false: bản ghi được ghi nguyên và JS dựng như trước. Mọi phép thử đều chạy trước khi ghi byte đầu tiên.
//!
//! Băng (thẻ 22, js/dwgrs.js dựng lại): u8 loại, u16 cờ, rồi theo cờ: handle, layer, màu, kiểu đường, bề dày, trong suốt, tỉ lệ nét,
//! cao độ, số trong khối động; cuối cùng là hình học của từng loại.

use crate::geo::{self, P};
use crate::fitc;
use crate::dimg::{Geo, Item, Plan, Shape, Src};
use crate::Out;
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

// Lượng giác gọi hàm của JS để trùng từng bit với bản JS (và với phần còn ở JS)
#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" { fn js_atan2(y: f64, x: f64) -> f64; fn js_cos(x: f64) -> f64; fn js_sin(x: f64) -> f64; fn js_tan(x: f64) -> f64; fn js_hypot(x: f64, y: f64) -> f64; fn js_hypot3(x: f64, y: f64, z: f64) -> f64; fn js_atan(x: f64) -> f64; }
#[cfg(target_arch = "wasm32")]
pub(crate) mod m {
    pub fn atan2(y: f64, x: f64) -> f64 { unsafe { super::js_atan2(y, x) } }
    pub fn cos(x: f64) -> f64 { unsafe { super::js_cos(x) } }
    pub fn sin(x: f64) -> f64 { unsafe { super::js_sin(x) } }
    pub fn tan(x: f64) -> f64 { unsafe { super::js_tan(x) } }
    pub fn hypot(x: f64, y: f64) -> f64 { unsafe { super::js_hypot(x, y) } }
    pub fn hypot3(v: [f64; 3]) -> f64 { unsafe { super::js_hypot3(v[0], v[1], v[2]) } }
    pub fn atan(x: f64) -> f64 { unsafe { super::js_atan(x) } }
}
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod m {
    pub fn atan2(y: f64, x: f64) -> f64 { y.atan2(x) }
    pub fn cos(x: f64) -> f64 { x.cos() }
    pub fn sin(x: f64) -> f64 { x.sin() }
    pub fn tan(x: f64) -> f64 { x.tan() }
    pub fn hypot(x: f64, y: f64) -> f64 { x.hypot(y) }
    pub fn hypot3(v: [f64; 3]) -> f64 { v[0].hypot(v[1]).hypot(v[2]) }
    pub fn atan(x: f64) -> f64 { x.atan() }
}

const TAU: f64 = PI * 2.0;
const D2R: f64 = PI / 180.0;

/// Giá trị của một mã nhóm: DXF là chữ UTF-8 (đổi số khi cần), DWG là số hoặc chữ UTF-16
#[derive(Clone, Copy)]
pub enum Cell<'a> { N(f64), A(&'a str), U(&'a [u16]) }
impl<'a> Cell<'a> {
    #[inline]
    pub(crate) fn num(self) -> f64 { match self { Cell::N(x) => x, Cell::A(s) => crate::dxf::parse_float(s), Cell::U(_) => f64::NAN } }
    pub(crate) fn is(self, t: &str) -> bool { match self { Cell::A(s) => s == t, Cell::U(w) => w.iter().copied().eq(t.encode_utf16()), Cell::N(_) => false } }
    pub fn trim(self) -> Cell<'a> {
        match self {
            Cell::A(s) => Cell::A(crate::dxf::tr(s)),
            Cell::U(w) => {
                let sp = |c: u16| char::from_u32(c as u32).is_some_and(|c| c.is_whitespace() || c == '\u{feff}');
                let (mut a, mut e) = (0, w.len());
                while a < e && sp(w[a]) { a += 1; }
                while e > a && sp(w[e - 1]) { e -= 1; }
                Cell::U(&w[a..e])
            }
            n => n,
        }
    }
    pub(crate) fn empty(self) -> bool { match self { Cell::A(s) => s.is_empty(), Cell::U(w) => w.is_empty(), Cell::N(_) => false } }
    /// chữ UTF-16 hợp lệ (đổi hoa thường được như JS)
    fn valid(self) -> bool { match self { Cell::A(_) => true, Cell::U(w) => char::decode_utf16(w.iter().copied()).all(|c| c.is_ok()), Cell::N(_) => false } }
    fn ascii(self) -> bool { match self { Cell::A(s) => s.is_ascii(), Cell::U(w) => w.iter().all(|&c| c < 0x80), Cell::N(_) => false } }
    /// so sánh không kể hoa thường với chữ hoa ASCII
    fn is_ci(self, t: &str) -> bool {
        match self {
            Cell::A(s) => s.eq_ignore_ascii_case(t),
            Cell::U(w) => w.len() == t.len() && w.iter().zip(t.bytes()).all(|(&a, b)| a < 0x80 && (a as u8).eq_ignore_ascii_case(&b)),
            Cell::N(_) => false,
        }
    }
    pub fn units(self) -> Vec<u16> { match self { Cell::A(s) => s.encode_utf16().collect(), Cell::U(w) => w.to_vec(), Cell::N(_) => Vec::new() } }
}

/// Nơi ghi: bộ ghi DXF và DWG có bảng chữ lặp lại riêng
pub trait Sink<'a> {
    fn out(&mut self) -> &mut Out;
    /// chữ lặp lại nhiều (tên layer, kiểu chữ)
    fn name(&mut self, c: Cell<'a>);
    /// như trên, đổi thành chữ hoa
    fn upper(&mut self, c: Cell<'a>);
}

/// Loại trên băng
const LINE: u8 = 0; const CIRCLE: u8 = 1; const ARC: u8 = 2; const PLINE: u8 = 3; const POINT: u8 = 4; const SOLID: u8 = 5; const TEXT: u8 = 6; const ELLIPSE: u8 = 7; const FACE: u8 = 8; const MTEXT: u8 = 9; const INSERT: u8 = 10; const SPLINE: u8 = 11; const HATCH: u8 = 12; const DIM: u8 = 13; const LEADER: u8 = 14; const ATTDEF: u8 = 15; const MLINE: u8 = 16;
/// Cờ
const F_H: u16 = 1; const F_COLOR: u16 = 2; const F_LT: u16 = 4; const F_LW: u16 = 8; const F_TR: u16 = 16; const F_LTS: u16 = 32; const F_Z: u16 = 64; const F_ET: u16 = 128; const F_PAPER: u16 = 256; const F_VID: u16 = 512;
/// riêng của từng loại
const F_X1: u16 = 1024; const F_X2: u16 = 2048; const F_X3: u16 = 4096;
/// đa tuyến: có cao độ từng đỉnh; bản ghi gốc là POLYLINE. HATCH: có màu nền (F_ZV), mẫu Custom (F_OLD)
const F_ZV: u16 = 8192; const F_OLD: u16 = 16384;

/// Các mã cần giá trị gặp đầu tiên → ô trong bảng
#[inline]
fn slot(c: i32) -> usize {
    match c {
        1..=79 => c as usize, 210 => 80, 220 => 81, 230 => 82, 370 => 83, 420 => 84, 440 => 85, 450 => 86, 90 => 87, 211 => 88, 221 => 89, 212 => 90, 222 => 91, 213 => 92, 223 => 93, 340 => 94, 421 => 95, 441 => 96, _ => 0,
    }
}
const NS: usize = 97;
/// Mã lấy ở cả bản ghi MTEXT, kể cả sau "Embedded Object" (101); các mã khác chỉ lấy phần trước đó
fn common_code(c: i32) -> bool { matches!(c, 5 | 6 | 8 | 30 | 38 | 48 | 60 | 62 | 67 | 210 | 220 | 230 | 370 | 420 | 440) }

/// MTEXT nhiều cột: kiểu, số cột, cao, rộng, khe, tự chia, chạy ngược; chiều cao từng cột
#[derive(Default)]
struct Cols { v: [f64; 7], h: Vec<f64> }
impl Cols {
    /// Từ phần "Embedded Object" (DXF, DWG 2018); None: một cột
    fn embedded<'a>(g: impl Iterator<Item = (i32, Cell<'a>)>) -> Option<Cols> {
        const K: [i32; 7] = [71, 72, 41, 44, 45, 73, 74]; let mut r = Cols::default(); let mut seen = [false; 7]; let nz = |x: f64| if x.is_nan() { 0.0 } else { x };
        for (c, v) in g.skip_while(|x| x.0 != 101).skip(1) { if c == 46 { r.h.push(v.num()); } else if let Some(i) = K.iter().position(|k| *k == c) { if !seen[i] { seen[i] = true; r.v[i] = if matches!(i, 2..=4) { v.num() } else { nz(v.num().trunc()) }; } } }
        (r.v[0] != 0.0).then_some(r)
    }
    /// Từ XDATA của cột đầu (tệp trước 2018), kèm handle các cột sau (oldCols của js/dxf.js); None: không hợp lệ
    fn xdata<'a>(g: impl Iterator<Item = (i32, Cell<'a>)>) -> Option<(Cols, Vec<Vec<u16>>)> {
        let mut r = Cols::default(); let mut hs = Vec::new(); let (mut on, mut k, mut nh) = (0u8, None::<f64>, 0.0);
        for (c, v) in g {
            if c == 1000 {
                let t = v.trim(); for (i, n) in ["COLUMN_INFO", "COLUMNS", "DEFINED_HEIGHT"].iter().enumerate() { for (e, b) in [("BEGIN", true), ("END", false)] { if t.is(&format!("ACAD_MTEXT_{n}_{e}")) { on = if b { i as u8 + 1 } else { 0 }; k = None; nh = 0.0; } } }
                continue;
            }
            if on == 0 || c < 1000 { continue; }
            if on == 2 { if c == 1005 { let u = up_full(&v.trim().units()); let z = u.iter().take_while(|&&c| c == 48).count().min(u.len().saturating_sub(1)); hs.push(u[z..].to_vec()); } continue; }
            if nh > 0.0 && c == 1040 { r.h.push(v.num()); nh -= 1.0; continue; }
            let Some(q) = k.take() else { k = Some(v.num().trunc()); continue };
            if q == 50.0 { let x = v.num().trunc(); nh = if x.is_nan() { 0.0 } else { x }; } else if let Some(i) = [75.0, 76.0, 46.0, 48.0, 49.0, 79.0, 78.0].iter().position(|x| *x == q) { let x = v.num(); r.v[i] = if x.is_nan() { 0.0 } else { x }; }
        }
        ((r.v[0] == 1.0 || r.v[0] == 2.0) && r.v[3] > 0.0).then_some((r, hs))
    }
    fn write(&self, o: &mut Out) { for x in self.v { o.f64(x); } o.u32(self.h.len() as u32); for x in &self.h { o.f64(*x); } }
}

pub struct Builder<'a> {
    gen: u32, seen: [u32; NS], v: [Cell<'a>; NS],
    /// kiểu chữ (tên viết hoa) nghiêng, soi gương hoặc lộn ngược: chữ dùng kiểu này để JS dựng
    pub special: HashSet<Vec<u16>>,
    /// kiểu chữ (tên viết hoa) có hệ số rộng khác 1: MTEXT lấy theo kiểu
    pub widths: HashMap<Vec<u16>, f64>,
    /// kiểu kích thước: tên viết hoa → tên (rỗng khi bản vẽ chỉ có một kiểu)
    dims: HashMap<Vec<u16>, Vec<u16>>,
    pts: Vec<[f64; 5]>, vid: Vec<f64>,
    /// HATCH: mọi cặp mã, các vòng đã dựng
    hg: Vec<(i32, Cell<'a>)>, hat: Hat,
    /// chỉ dựng, không ghi băng: đối tượng trong khối *D (dimg.rs)
    cap: bool, got: Option<Item<'a>>,
    /// hình *D của các kích thước; vị trí bản ghi đang ghi (danh sách, số thứ tự)
    pub plan: Plan<'a>, pub at: (usize, usize),
}
/// Nơi ghi của chế độ `cap`: không ghi gì
struct Nul(Out);
impl<'a> Sink<'a> for Nul { fn out(&mut self) -> &mut Out { &mut self.0 } fn name(&mut self, _: Cell<'a>) {} fn upper(&mut self, _: Cell<'a>) {} }
/// Vòng của mặt cắt: [đầu, cuối) trong pts, vai trò, có đoạn cong
struct Loop { s: usize, e: usize, role: i32, f: bool, bul: bool, ext: bool, src: Vec<Vec<u16>> }
#[derive(Default)]
struct Hat { loops: Vec<Loop>, pat: Vec<u16>, assoc: bool, scale: f64, ang: f64, isl: i32, cst: bool, seeds: Vec<(f64, f64)>, pdef: Vec<Vec<f64>> }

/// Math.round của JS
pub(crate) fn js_round(x: f64) -> f64 { let f = x.floor(); if x - f >= 0.5 { f + 1.0 } else { f } }
/// E.ob180 (js/entities.js)
fn ob180(a: f64) -> f64 {
    let a = js_round((a % 360.0) * 1e9) / 1e9;
    if a > 180.0 { js_round((a - 360.0) * 1e9) / 1e9 } else if a < -180.0 { a + 360.0 } else { a }
}
/// G.normAng (js/geom.js)
pub(crate) fn norm(a: f64) -> f64 { let a = a % TAU; if a < 0.0 { a + TAU } else { a } }
/// parseInt của một mã số, đủ cho cờ và số thứ tự nhỏ; NaN / quá lớn → None
fn small(x: f64) -> Option<i32> { if x.is_finite() && x.abs() < 1e9 { Some(x.trunc() as i32) } else { None } }

/// unescapeText (js/dxf.js): \U+XXXX, %%c %%d %%p %%% %%u %%o — từng lượt như chuỗi replace của JS
pub fn unescape(w: &[u16]) -> Vec<u16> {
    let hexv = |c: u16| char::from_u32(c as u32).and_then(|c| c.to_digit(16)).map(|d| d as u16);
    let mut s: Vec<u16> = Vec::with_capacity(w.len());
    let mut i = 0;
    while i < w.len() {
        if w[i] == b'\\' as u16 && i + 6 < w.len() && w[i + 1] == b'U' as u16 && w[i + 2] == b'+' as u16 {
            if let (Some(a), Some(b), Some(c), Some(d)) = (hexv(w[i + 3]), hexv(w[i + 4]), hexv(w[i + 5]), hexv(w[i + 6])) { s.push(a << 12 | b << 8 | c << 4 | d); i += 7; continue; }
        }
        s.push(w[i]); i += 1;
    }
    const P: u16 = b'%' as u16;
    for (set, to) in [("cC", Some(0xd8u16)), ("dD", Some(0xb0)), ("pP", Some(0xb1)), ("%", Some(P)), ("uUoO", None)] {
        if !s.windows(2).any(|q| q[0] == P && q[1] == P) { break; }
        let mut t = Vec::with_capacity(s.len()); let mut i = 0;
        while i < s.len() {
            if i + 2 < s.len() && s[i] == P && s[i + 1] == P && set.bytes().any(|b| b as u16 == s[i + 2]) { if let Some(c) = to { t.push(c); } i += 3; } else { t.push(s[i]); i += 1; }
        }
        s = t;
    }
    s
}

fn up16(w: &[u16]) -> Vec<u16> { w.iter().map(|&c| if (97..=122).contains(&c) { c - 32 } else { c }).collect() }

/// mtextPlain (js/dxf.js): bỏ mã định dạng của MTEXT, từng lượt như chuỗi replace của JS
pub fn mtext_plain(w: &[u16]) -> Vec<u16> {
    let mut s = unescape(w);
    if !s.iter().any(|&c| matches!(c, 0x5c | 0x7b | 0x7d | 0x5e | 1 | 2 | 3)) { return s; }
    const B: u16 = 0x5c; let semi = b';' as u16;
    let has = |c: u16, set: &str| set.bytes().any(|b| b as u16 == c);
    // một lượt: hàm trả số ký tự đã khớp tại vị trí i (0: không khớp) sau khi đẩy phần thay vào t
    fn pass(s: &[u16], f: impl Fn(&[u16], &mut Vec<u16>) -> usize) -> Vec<u16> {
        let mut t = Vec::with_capacity(s.len()); let mut i = 0;
        while i < s.len() { let n = f(&s[i..], &mut t); if n > 0 { i += n; } else { t.push(s[i]); i += 1; } }
        t
    }
    if s.contains(&B) {
        s = pass(&s, |q, t| if q[0] == B && q.len() > 1 { match q[1] { 0x5c => { t.push(1); 2 } 0x7b => { t.push(2); 2 } 0x7d => { t.push(3); 2 } _ => 0 } } else { 0 });
        s = pass(&s, |q, t| if q[0] == B && q.len() > 1 { if has(q[1], "PN") { t.push(10); 2 } else if q[1] == b'~' as u16 { t.push(32); 2 } else { 0 } } else { 0 });
        s = pass(&s, |q, _| if q[0] == B && q.len() > 1 && has(q[1], "ACcFfHhQqTtWwp") { match q[2..].iter().position(|&c| c == semi || c == B) { Some(k) if q[2 + k] == semi => k + 3, _ => 0 } } else { 0 });
    }
    if s.contains(&0x5e) { s = pass(&s, |q, t| if q[0] == 0x5e && q.len() > 1 { match q[1] { 0x49 => { t.push(9); 2 } 0x4a => { t.push(10); 2 } _ => 0 } } else { 0 }); }
    if s.contains(&B) {
        s = pass(&s, |q, t| {
            if q[0] != B || q.len() < 2 || q[1] != b'S' as u16 { return 0; }
            let Some(a) = q[2..].iter().position(|&c| has(c, ";^#/")).filter(|&a| q[2 + a] != semi) else { return 0 };
            let Some(b) = q[a + 3..].iter().position(|&c| c == semi) else { return 0 };
            t.extend_from_slice(&q[2..2 + a]); t.push(b'/' as u16); t.extend_from_slice(&q[a + 3..a + 3 + b]); a + b + 4
        });
        s = pass(&s, |q, _| if q[0] == B && q.len() > 1 && has(q[1], "LlOoKk") { 2 } else { 0 });
    }
    s.into_iter().filter(|&c| c != 0x7b && c != 0x7d).map(|c| match c { 1 => B, 2 => 0x7b, 3 => 0x7d, c => c }).collect()
}

/// Hệ số rộng ở đầu chuỗi MTEXT: /^(?:\{)?\\W([\d.]+)x?;/i
fn lead_w(s: &[u16]) -> Option<f64> {
    let s = if s.first() == Some(&0x7b) { &s[1..] } else { s };
    if s.len() < 4 || s[0] != 0x5c || !matches!(s[1], 0x57 | 0x77) { return None; }
    let n = s[2..].iter().take_while(|&&c| c == 0x2e || (0x30..=0x39).contains(&c)).count(); if n == 0 { return None; }
    let mut k = 2 + n; if matches!(s.get(k), Some(0x78 | 0x58)) { k += 1; }
    if s.get(k) != Some(&0x3b) { return None; }
    let t: String = s[2..2 + n].iter().map(|&c| c as u8 as char).collect(); t.parse::<f64>().ok().filter(|x| *x > 0.0)
}

/// Spline đi qua điểm: điểm, kín, tuần hoàn, cách chia tham số (chỉ khi dựng như AutoCAD), hướng tiếp tuyến ở hai đầu
struct Thru { fit: Vec<P>, closed: bool, per: bool, kp: Option<u8>, t0: Option<P>, t1: Option<P> }
/// Điểm đi qua của SPLINE → cách dựng để sửa tiếp được; k, c: nút và đỉnh có trong tệp (rỗng: dựng từ điểm). None: để JS làm
fn through(f: Vec<P>, fl: i32, deg: &mut usize, k: &mut Vec<f64>, c: &mut Vec<(f64, f64)>, rat: bool, t0: (f64, f64), t1: (f64, f64)) -> Option<Thru> {
    let own = !c.is_empty(); let kp = if fl & 128 != 0 { 2 } else if fl & 64 != 0 { 1 } else { 0 }; let n = f.len(); if n < 2 && !own { return None; }
    let tg = |t: (f64, f64)| (geo::hypot(t.0, t.1) > 1e-9).then(|| geo::p(t.0, t.1)); let (t0, t1) = (tg(t0), tg(t1)); let un = |t: Option<P>| t.map(|t| { let l = fitc::len(t); geo::p(t.x / l, t.y / l) });
    if n >= 2 && *deg == 3 && n <= 600 && !rat {
        let cl = fl & 1 != 0 && n > 3 && fitc::eq(f[0], f[n - 1], 1e-9); let pts = if cl { &f[..n - 1] } else { &f[..] };
        for (a, b) in if cl { vec![(None, None), (t0, t1)] } else { vec![(t0, t1)] } {
            let Some(((_, rk, rc), rf, closed)) = fitc::acad(pts, a, b, kp, cl) else { continue };
            if own { let tol = (1e-6 * rk[rk.len() - 1].max(1e-9)).max(1e-5 * geo::dist(rf[0], rf[1])); if rc.len() != c.len() || !c.iter().zip(&rc).all(|(q, r)| geo::dist(geo::p(q.0, q.1), *r) < tol) { continue; } }
            else { *k = rk; *c = rc.iter().map(|q| (q.x, q.y)).collect(); }
            return Some(Thru { fit: rf, closed, per: false, kp: Some(kp), t0: un(a), t1: un(b) });
        }
    }
    if own { return Some(Thru { fit: if n >= 2 { f } else { Vec::new() }, closed: false, per: false, kp: None, t0: None, t1: None }); }
    let ((d, rk, rc), rf) = fitc::fit(&f, fl & 1 != 0)?; let closed = fl & 1 != 0 && rf.len() >= 3; *deg = d; *k = rk; *c = rc.iter().map(|q| (q.x, q.y)).collect();
    Some(Thru { fit: rf, closed, per: closed, kp: None, t0: None, t1: None })
}
/// Đường cong B-spline chia đều tham số (bspline của js/dxf.js); None: dữ liệu bất thường
fn bspline(c: &[(f64, f64)], k: &[f64], deg: i32) -> Option<Vec<(f64, f64)>> {
    let n = c.len(); if n < 2 { return Some(c.to_vec()); }
    if k.len() as i64 != n as i64 + deg as i64 + 1 { return Some(c.to_vec()); }
    if deg < 1 || deg as usize >= n { return None; }
    let deg = deg as usize; let (t0, t1) = (k[deg], k[n]); let steps = 32.max(n * 12); let mut out = Vec::with_capacity(steps + 1); let mut d = vec![(0.0, 0.0); deg + 1];
    for s in 0..=steps {
        let t = if s == steps { t1 - 1e-10 } else { t0 + (t1 - t0) * s as f64 / steps as f64 };
        let mut i = deg; while i < n - 1 && t >= k[i + 1] { i += 1; }
        d.copy_from_slice(&c[i - deg..=i]);
        for r in 1..=deg { for j in (r..=deg).rev() {
            let i0 = i - deg + j; let den = k[i0 + deg - r + 1] - k[i0]; let a = if den == 0.0 { 0.0 } else { (t - k[i0]) / den };
            d[j] = ((1.0 - a) * d[j - 1].0 + a * d[j].0, (1.0 - a) * d[j - 1].1 + a * d[j].1);
        } }
        out.push(d[deg]);
    }
    Some(out)
}

/// Con trỏ đọc tuần tự các cặp của HATCH (take / peekCode của JS)
struct Cur<'b, 'a> { g: &'b [(i32, Cell<'a>)], i: usize }
impl<'a> Cur<'_, 'a> {
    fn take(&mut self, c: i32) -> Option<Cell<'a>> { while self.i < self.g.len() && self.g[self.i].0 != c { self.i += 1; } if self.i < self.g.len() { self.i += 1; Some(self.g[self.i - 1].1) } else { None } }
    /// +take(mã)
    fn n(&mut self, c: i32) -> f64 { self.take(c).map_or(f64::NAN, |v| v.num()) }
    /// pi(take(mã) || '0')
    fn int(&mut self, c: i32) -> Option<i32> { let x = self.n(c); if x.is_nan() { Some(0) } else { small(x) } }
    /// số phần tử: phải vừa với phần còn lại của bản ghi
    fn count(&mut self, c: i32) -> Option<usize> { let n = self.int(c)?.max(0) as usize; if n > self.g.len() { None } else { Some(n) } }
    fn pt(&mut self, c: i32) -> (f64, f64) { let x = self.n(c); (x, self.n(c + 10)) }
    fn peek(&self) -> i32 { self.g.get(self.i).map_or(i32::MIN, |x| x.0) }
}
/// G.rad (js/geom.js)
fn rad(d: f64) -> f64 { d * PI / 180.0 }
fn rot(p: (f64, f64), c: (f64, f64), a: f64) -> (f64, f64) { let (s, co) = (m::sin(a), m::cos(a)); let (dx, dy) = (p.0 - c.0, p.1 - c.1); (c.0 + dx * co - dy * s, c.1 + dx * s + dy * co) }

/// Thuộc tính chung của đối tượng; fl: các cờ F_COLOR … F_LTS. Màu: 1 BYBLOCK, 2 số màu, 3 màu thật
struct Com<'a> { fl: u16, layer: Cell<'a>, color: (u8, f64), lt: Option<Cell<'a>>, lw: f64, tr: u8, lts: f64 }
impl<'a> Com<'a> {
    fn w_names<S: Sink<'a>>(&self, k: &mut S) {
        k.name(self.layer);
        if self.color.0 != 0 { let o = k.out(); o.u8(self.color.0); if self.color.0 > 1 { o.f64(self.color.1); } }
        if let Some(l) = self.lt { k.upper(l); }
    }
    fn w_nums(&self, o: &mut Out) { if self.fl & F_LW != 0 { o.f64(self.lw); } if self.fl & F_TR != 0 { o.u8(self.tr); } if self.fl & F_LTS != 0 { o.f64(self.lts); } }
}
struct Att<'a> { p: (f64, f64), h: f64, rot: f64, ha: i32, va: i32, wf: f64, ob: f64, style: Option<Cell<'a>>, tag: Vec<u16>, prompt: Vec<u16>, text: Vec<u16>, flags: u8, com: Com<'a> }
impl<'a> Att<'a> {
    /// cờ: 1 ẩn, 2 cố định, 4 hệ số rộng, 8 góc nghiêng, 16 kiểu chữ
    fn write<S: Sink<'a>>(&self, k: &mut S) {
        let ob = self.ob != 0.0 && !self.ob.is_nan(); let wf = self.wf != 1.0;
        let o = k.out(); o.u8(self.flags | (wf as u8) << 2 | (ob as u8) << 3 | (self.style.is_some() as u8) << 4);
        for x in [self.p.0, self.p.1, self.h, self.rot] { o.f64(x); } o.u32(self.ha as u32); o.u32(self.va as u32);
        if wf { o.f64(self.wf); } if ob { o.f64(self.ob); } if let Some(s) = self.style { k.name(s); } k.out().str16(&self.text);
    }
}
/// String.toUpperCase
pub(crate) fn up_full(w: &[u16]) -> Vec<u16> { if w.iter().all(|&c| c < 0x80) { up16(w) } else { String::from_utf16_lossy(w).to_uppercase().encode_utf16().collect() } }

/// Biến kích thước CADIQQ dùng (E.DIMVARS của js/entities.js): tên, mã, số nguyên
pub const DIMVARS: [(&str, i32, bool); 31] = [("dimscale", 40, false), ("dimasz", 41, false), ("dimexo", 42, false), ("dimexe", 44, false), ("dimtxt", 140, false), ("dimgap", 147, false), ("dimtfac", 146, false),
    ("dimdec", 271, true), ("dimadec", 179, true), ("dimtdec", 272, true), ("dimtad", 77, true), ("dimjust", 280, true), ("dimatfit", 289, true), ("dimtix", 174, true), ("dimtmove", 279, true), ("dimtofl", 172, true),
    ("dimsoxd", 175, true), ("dimtih", 73, true), ("dimtoh", 74, true), ("dimse1", 75, true), ("dimse2", 76, true), ("dimclrd", 176, true), ("dimclre", 177, true), ("dimclrt", 178, true), ("dimlfac", 144, false), ("dimrnd", 45, false), ("dimdle", 46, false),
    ("dimsd1", 281, true), ("dimsd2", 282, true), ("dimtfill", 69, true), ("dimtfillclr", 70, true)];
enum Ox { N(f64), S(Vec<u16>) }
/// Biến ghi đè riêng của kích thước, đường dẫn: XDATA ACAD "DSTYLE" (dimOverrides của js/dxf.js)
#[derive(Default)]
struct Over { ov: Vec<(&'static str, Ox)>, ox: Vec<(i32, i32, Ox)>, h: Vec<(i32, Vec<u16>)>, sah: i32 }
impl Over {
    fn read<'a, I: Iterator<Item = (i32, Cell<'a>)> + Clone>(g: I) -> Option<Over> {
        let mut r = Over::default(); let mut it = g.clone(); if !it.any(|(c, v)| c == 1000 && v.trim().is("DSTYLE")) { return Some(r); }
        let l: Vec<(i32, Cell)> = it.collect(); let mut k = 0;
        let num = |v: Cell| match v { Cell::U(w) => crate::dxf::parse_float(&String::from_utf16_lossy(w)), v => v.num() };
        while k + 1 < l.len() {
            if l[k].0 == 1001 || (l[k].0 == 1002 && l[k].1.trim().is("}")) { break; } if l[k].0 != 1070 { k += 1; continue; }
            let c = small(num(l[k].1))?; let (gc, v) = l[k + 1]; k += 2;
            if gc == 1005 { if (341..=344).contains(&c) { let v = v.trim(); if !v.ascii() { return None; } let u = up16(&v.units()); if let Some(q) = r.h.iter_mut().find(|q| q.0 == c) { q.1 = u; } else { r.h.push((c, u)); } } continue; }
            let mut set = |n: &'static str, x: Ox| if let Some(q) = r.ov.iter_mut().find(|q| q.0 == n) { q.1 = x; } else { r.ov.push((n, x)); };
            if c == 142 { if num(v) > 0.0 { set("dimblk", Ox::S("tick".encode_utf16().collect())); set("dimtsz", Ox::N(num(v))); } }
            else if c == 173 { r.sah = small(num(v)).unwrap_or(0); }
            else if c == 3 {
                if matches!(v, Cell::N(_)) { return None; } let t = v.units(); let sep = |t: &[u16]| t.windows(2).position(|q| q == [60, 62]);
                let t = if let Some(i) = sep(&t) { let u = &t[i + 2..]; u[..sep(u).unwrap_or(u.len())].to_vec() } else { t }; set("dimpost", Ox::S(t));
            } else if let Some(d) = DIMVARS.iter().find(|d| d.1 == c) { let x = num(v); let x = if d.2 { x.trunc() } else { x }; if x.is_finite() { set(d.0, Ox::N(x)); } }
            else { let x = if gc == 1000 { if matches!(v, Cell::N(_)) { return None; } Ox::S(v.units()) } else { Ox::N(num(v)) }; r.ox.push((c, gc, x)); }
        }
        let has = |c: i32| r.h.iter().any(|q| q.0 == c); if !(has(341) || has(342) || (r.sah != 0 && (has(343) || has(344)))) { r.h.clear(); }
        Some(r)
    }
    /// u8 (1 ov, 2 ovx, 4 _ova) rồi giá trị (thẻ của băng thường)
    fn write(&self, o: &mut Out) {
        let w = |o: &mut Out, x: &Ox| match x { Ox::N(x) => { o.u8(6); o.f64(*x); } Ox::S(s) => o.str16(s) };
        let key = |o: &mut Out, s: &str| o.str16(&s.encode_utf16().collect::<Vec<u16>>());
        o.u8((!self.ov.is_empty()) as u8 | ((!self.ox.is_empty()) as u8) << 1 | ((!self.h.is_empty()) as u8) << 2);
        if !self.ov.is_empty() { o.u8(18); o.u32(self.ov.len() as u32); for (n, x) in &self.ov { key(o, n); w(o, x); } }
        if !self.ox.is_empty() { o.u8(3); o.u32(self.ox.len() as u32); for (c, gc, x) in &self.ox { o.u8(3); o.u32(3); w(o, &Ox::N(*c as f64)); w(o, &Ox::N(*gc as f64)); w(o, x); } }
        if !self.h.is_empty() { o.u8(18); o.u32(self.h.len() as u32); for (c, s) in &self.h { key(o, &c.to_string()); o.str16(s); } o.f64(self.sah as f64); }
    }
}
type Pt = (f64, f64);
fn sub(a: Pt, b: Pt) -> Pt { (a.0 - b.0, a.1 - b.1) }
fn cross(a: Pt, b: Pt) -> f64 { a.0 * b.1 - a.1 * b.0 }
fn dist(a: Pt, b: Pt) -> f64 { m::hypot(b.0 - a.0, b.1 - a.1) }
fn ang(a: Pt, b: Pt) -> f64 { m::atan2(b.1 - a.1, b.0 - a.0) }
fn sweep(a1: f64, a2: f64) -> f64 { let s = norm(a2 - a1); if s < 1e-12 { TAU } else { s } }
/// Kích thước góc 2 đường: tâm, bán kính, hai góc, hai điểm gióng (convertDim của js/dxf.js); None: hai đường song song
fn dim_ang(p13: Pt, p14: Pt, p15: Pt, p10: Pt, p16: Pt) -> Option<[f64; 9]> {
    let (r, s) = (sub(p14, p13), sub(p10, p15)); let den = cross(r, s);
    if !den.is_finite() || den.abs() < 1e-12 * (m::hypot(r.0, r.1) * m::hypot(s.0, s.1) + 1e-30) { return None; }
    let t = cross(sub(p15, p13), s) / den; let c = (p13.0 + (p14.0 - p13.0) * t, p13.1 + (p14.1 - p13.1) * t);
    let far = |a: Pt, b: Pt| if dist(c, a) > dist(c, b) { a } else { b }; let (q1, q2) = (far(p13, p14), far(p15, p10));
    let (mut a1, mut a2) = (ang(c, q1), ang(c, q2)); let am = ang(c, p16);
    for (s, e) in [(a1, a2), (a2, a1), (a1 + PI, a2), (a2, a1 + PI), (a1, a2 + PI), (a2 + PI, a1)] {
        let w = norm(am - s); if (w <= sweep(s, e) + 1e-9 || w >= TAU - 1e-9) && sweep(s, e) < PI { a1 = norm(s); a2 = norm(e); break; }
    }
    Some([c.0, c.1, dist(c, p16), a1, a2, q1.0, q1.1, q2.0, q2.1])
}

type V3 = [f64; 3];
fn cr(a: V3, b: V3) -> V3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
/// Hệ trục của mặt phẳng có pháp tuyến n (ocs của js/curves.js): trục x, trục y, pháp tuyến đơn vị
fn ocs(n: V3) -> (V3, V3, V3) {
    let un = |v: V3| { let l = m::hypot3(v); let l = if l == 0.0 { 1.0 } else { l }; [v[0] / l, v[1] / l, v[2] / l] }; let n = un(n);
    let ax = un(cr(if n[0].abs() < 1.0 / 64.0 && n[1].abs() < 1.0 / 64.0 { [0.0, 1.0, 0.0] } else { [0.0, 0.0, 1.0] }, n)); (ax, un(cr(n, ax)), n)
}
fn world(x: V3, y: V3, n: V3, q: V3) -> V3 { let f = |i: usize| x[i] * q[0] + y[i] * q[1] + n[i] * q[2]; [f(0), f(1), f(2)] }

impl<'a> Builder<'a> {
    pub fn new() -> Self { Builder { gen: 0, seen: [0; NS], v: [Cell::N(0.0); NS], special: HashSet::new(), widths: HashMap::new(), dims: HashMap::new(), hg: Vec::new(), hat: Hat::default(), pts: Vec::new(), vid: Vec::new(), cap: false, got: None, plan: Plan::default(), at: (0, 0) } }
    /// Dựng một đối tượng của khối, không ghi băng; None: để JS dựng
    pub fn capture(&mut self, ty: &str, g: &[(i32, Cell<'a>)]) -> Option<Item<'a>> {
        self.cap = true; self.got = None; let ok = self.emit(ty, g.iter().copied(), &[], &mut Nul(Out::new(0))); self.cap = false; if ok { self.got.take() } else { None }
    }
    /// Tính trước hình khối *D của mọi kích thước (dimg.rs)
    pub fn set_plan<R: Src<'a>>(&mut self, src: &R) { self.plan = crate::dimg::plan(self, src); }
    /// Tên các kiểu kích thước của tệp (đã bỏ khoảng trắng hai đầu, bỏ tên rỗng)
    pub fn set_dims(&mut self, l: Vec<Vec<u16>>) { if l.len() > 1 { self.dims = l.into_iter().map(|n| (up_full(&n), n)).collect(); } }
    #[inline] fn get(&self, s: usize) -> Option<Cell<'a>> { if self.seen[s] == self.gen { Some(self.v[s]) } else { None } }
    /// gn(rec, mã, mặc định) của JS
    #[inline] fn n(&self, s: usize, d: f64) -> f64 { match self.get(s) { Some(c) => c.num(), None => d } }
    #[inline] fn p(&self, s: usize) -> (f64, f64) { (self.n(s, 0.0), self.n(s + 10, 0.0)) }

    /// Layer, màu, nét… (common của js/dxf.js) từ các mã đã quét; None: giá trị lạ, để JS dựng
    fn com(&self) -> Option<Com<'a>> {
        let mut c0 = Com { fl: 0, layer: Cell::A("0"), color: (0, 0.0), lt: None, lw: -1.0, tr: 0, lts: 1.0 };
        c0.layer = match self.get(8) { Some(c) if !c.empty() => c.trim(), _ => Cell::A("0") };
        // màu: 1 BYBLOCK, 2 số màu, 3 màu thật
        let mut color = (0u8, 0.0);
        if let Some(c) = self.get(62) { let Some(c) = small(c.num()) else { return None }; if c == 0 { color = (1, 0.0); } else if c != 256 { color = (2, c.abs() as f64); } }
        if let Some(c) = self.get(84) { let x = c.num().trunc(); if !(0.0..9e15).contains(&x) { return None; } color = (3, x); }
        if color.0 != 0 { c0.fl |= F_COLOR; }
        let lt = self.get(6).filter(|c| !c.empty()).map(|c| c.trim()).filter(|c| !c.is_ci("BYLAYER") && !c.is_ci("BYBLOCK"));
        if let Some(l) = lt { if !l.valid() { return None; } c0.fl |= F_LT; }
        let lw = match self.get(83) { Some(c) => { let w = c.num().trunc(); if w >= 0.0 { w / 100.0 } else { -1.0 } } None => -1.0 };
        if lw != -1.0 { c0.fl |= F_LW; }
        let mut tr = 0u8; // 255: BYBLOCK
        if let Some(c) = self.get(85) {
            let x = c.num().trunc(); if !(x.abs() < 9e15) { return None; }
            let u = x as i64 as u32;
            match u >> 24 { 1 => { c0.fl |= F_TR; tr = 255; } 2 | 3 => { c0.fl |= F_TR; tr = js_round((1.0 - (u & 255) as f64 / 255.0) * 100.0).min(90.0) as u8; } _ => {} }
        }
        let lts = self.n(48, 1.0);
        if lts > 0.0 && (lts - 1.0).abs() > 1e-12 { c0.fl |= F_LTS; }
        c0.color = color; c0.lt = lt; c0.lw = lw; c0.tr = tr; c0.lts = lts; Some(c0)
    }
    /// Thuộc tính (ATTRIB, ATTDEF): attGeom + attText + attFlags của js/dxf.js, từ các mã đã quét
    fn att(&self) -> Option<Att<'a>> {
        if self.n(82, 1.0) < 0.0 || small(self.n(71, 0.0))? & 6 != 0 { return None; }
        let (h, v, f) = (small(self.n(72, 0.0))?, small(self.n(74, 0.0))?, small(self.n(70, 0.0))?);
        let mut p = self.p(10); if (h != 0 || v != 0) && self.get(11).is_some() && h != 3 && h != 5 { p = self.p(11); }
        let st = self.get(7).map(|c| c.trim()).filter(|c| !c.empty());
        if !self.special.is_empty() { let u = match st { Some(s) => up_full(&s.units()), None => "STANDARD".encode_utf16().collect() }; if self.special.contains(&u) { return None; } }
        let txt = |s: usize| -> Option<Vec<u16>> { match self.get(s) { Some(Cell::N(_)) => None, Some(c) => Some(unescape(&c.units())), None => Some(Vec::new()) } };
        Some(Att { p, h: self.n(40, 2.5), rot: norm(self.n(50, 0.0) * D2R), ha: if h > 2 { (h == 4) as i32 } else { h }, va: if h == 4 { 2 } else { v }, wf: self.n(41, 1.0), ob: ob180(self.n(51, 0.0)),
            style: st.filter(|s| !s.is_ci("STANDARD")), tag: self.get(2).map_or(Vec::new(), |c| c.trim().units()), prompt: txt(3)?, text: txt(1)?, flags: (f & 3) as u8, com: self.com()? })
    }
    /// Quét một ATTRIB của INSERT
    fn sub_att<I: Iterator<Item = (i32, Cell<'a>)>>(&mut self, g: I) -> Option<Att<'a>> {
        self.gen += 1;
        for (c, v) in g { let s = slot(c); if s != 0 { if self.seen[s] != self.gen { self.seen[s] = self.gen; self.v[s] = v; } } else if c == 101 || c == 380 || c == 390 || c == 347 || (c == 1001 && v.trim().is("CADIQQ")) { return None; } }
        self.att()
    }

    /// Hình khối *D của kích thước đang ghi: 0 không có, 1 để JS lấy từ khối, 2 kèm hình
    fn w_geo<S: Sink<'a>>(&mut self, k: &mut S) { let r: Option<Option<Geo<'a>>> = self.plan.take(self.at); match r { None => k.out().u8(1), Some(None) => k.out().u8(0), Some(Some(g)) => g.write(k) } }
    fn p3(&self, s: usize) -> V3 { [self.n(s, 0.0), self.n(s + 10, 0.0), self.n(s + 20, 0.0)] }
    /// Tròn, cung, elip trên mặt phẳng nghiêng (`tilted` của js/dxf.js, `eFrom3` của js/curves.js) → [tâm, trục lớn, tỉ số, t1, t2], tz, zr
    fn tilt_e(&self, kind: u8) -> Option<([f64; 7], [f64; 3], (f64, f64))> {
        let (ax, ay, n) = ocs([self.n(80, 0.0), self.n(81, 0.0), self.n(82, 1.0)]); let mu = |v: V3, k: f64| [v[0] * k, v[1] * k, v[2] * k];
        let (c, u, v, t1, mut t2) = if kind == ELLIPSE {
            let (u, k) = (self.p3(11), self.n(40, 1.0)); if !(k > 0.0) { return None; }
            (self.p3(10), u, mu(cr(n, u), k), self.n(41, 0.0), self.n(42, TAU))
        } else {
            let r = self.n(40, 0.0); if !(r > 0.0) { return None; } let q = self.p3(10); let c = kind == CIRCLE;
            (world(ax, ay, n, q), mu(ax, r), mu(ay, r), if c { 0.0 } else { self.n(50, 0.0) * D2R }, if c { TAU } else { self.n(51, 0.0) * D2R })
        };
        let t0 = 0.5 * m::atan2(2.0 * (u[0] * v[0] + u[1] * v[1]), u[0] * u[0] + u[1] * u[1] - v[0] * v[0] - v[1] * v[1]); let (co, s) = (m::cos(t0), m::sin(t0));
        let a = [u[0] * co + v[0] * s, u[1] * co + v[1] * s, u[2] * co + v[2] * s]; let b = [v[0] * co - u[0] * s, v[1] * co - u[1] * s, v[2] * co - u[2] * s];
        let sg = if a[0] * b[1] - a[1] * b[0] >= 0.0 { 1.0 } else { -1.0 }; let (la, lb) = (m::hypot(a[0], a[1]), m::hypot(b[0], b[1])); let full = (t2 - t1).abs() >= TAU - 1e-9; if !(la > 1e-12) { return None; } if t2 < t1 { t2 += TAU; }
        let (e1, e2) = if full { (0.0, TAU) } else if sg > 0.0 { (norm(t1 - t0), norm(t2 - t0)) } else { (norm(t0 - t2), norm(t0 - t1)) };
        let q = [c[0], c[1], a[0], a[1], (lb / la).max(1e-6).min(1.0), e1, e2]; let tz = [c[2], a[2], sg * b[2]]; if !q.iter().chain(&tz).all(|x| x.is_finite()) { return None; }
        let f = m::atan2(tz[2], tz[1]); let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY); let mut z = |t: f64| { let z = tz[0] + tz[1] * m::cos(t) + tz[2] * m::sin(t); lo = lo.min(z); hi = hi.max(z); };
        let sw = sweep(e1, e2); let efull = sw >= TAU - 1e-9;
        if efull { z(f); z(f + PI); } else { z(e1); z(e2); for t in [f, f + PI] { if norm(norm(t) - e1) <= sw { z(t); } } }
        Some((q, tz, (lo, hi)))
    }
    /// Đa tuyến thẳng trên mặt phẳng nghiêng (có cung, bề rộng: JS dựng, giữ được bản gốc): trả cao độ từng đỉnh, self.pts thành các đỉnh đã chiếu
    fn tilt_p(&mut self) -> Option<Vec<f64>> {
        let (ax, ay, n) = ocs([self.n(80, 0.0), self.n(81, 0.0), self.n(82, 1.0)]); let el = self.n(38, 0.0); small(self.n(70, 0.0))?;
        if self.pts.len() < 2 || !el.is_finite() || self.pts.iter().any(|p| !(p[0].is_finite() && p[1].is_finite()) || p[2..5].iter().any(|&x| x != 0.0)) { return None; }
        Some(self.pts.iter_mut().map(|p| { let c = world(ax, ay, n, [p[0], p[1], el]); *p = [c[0], c[1], 0.0, 0.0, 0.0]; c[2] }).collect())
    }

    /// Dựng các vòng, mẫu của HATCH vào self.hat / self.pts; None: để JS dựng (rỗng, gradient, dữ liệu bất thường)
    fn hatch(&mut self) -> Option<()> {
        let g = std::mem::take(&mut self.hg); let r = self.hatch0(&g); self.hg = g; r
    }
    fn hatch0(&mut self, g: &[(i32, Cell<'a>)]) -> Option<()> {
        if small(self.n(86, 0.0))? == 1 { return None; } // gradient
        let pat = g.iter().find(|x| x.0 == 2).map_or(Cell::A("ANSI31"), |x| if x.1.empty() { Cell::A("ANSI31") } else { x.1 }).trim(); if !pat.ascii() { return None; }
        let solid = small(self.n(70, 0.0))? == 1; let assoc = small(self.n(71, 0.0))? == 1;
        let scale = { let s = self.n(41, 1.0); if s == 0.0 || s.is_nan() { 1.0 } else { s } }; let ang = self.n(52, 0.0) * D2R;
        self.pts.clear(); let pts = &mut self.pts; let mut loops: Vec<Loop> = Vec::new();
        let mut q = Cur { g, i: 0 }; let n = q.count(91)?;
        for _ in 0..n {
            if q.i >= g.len() { break; }
            let flags = q.int(92)?; let s0 = pts.len();
            if flags & 2 != 0 {
                let hb = q.int(72)? != 0; q.take(73); let nv = q.count(93)?;
                for _ in 0..nv { let p = q.pt(10); let mut b = 0.0; if hb && q.peek() == 42 { b = g[q.i].1.num(); q.i += 1; } pts.push([p.0, p.1, b, 0.0, 0.0]); }
            } else {
                let ne = q.count(93)?;
                for _ in 0..ne {
                    match q.int(72)? {
                        1 => { let a = q.pt(10); let b = q.pt(11); pts.push([a.0, a.1, 0.0, 0.0, 0.0]); if ne == 1 { pts.push([b.0, b.1, 0.0, 0.0, 0.0]); } }
                        2 => {
                            let c = q.pt(10); let (r, s, e) = (q.n(40), q.n(50), q.n(51)); let ccw = q.take(73).is_none_or(|v| v.num().trunc() != 0.0);
                            let sg = if ccw { 1.0 } else { -1.0 }; let (st, en) = if ccw { (s, e) } else { (-s, -e) };
                            let mut sw = if ccw { norm(rad(en - st)) } else { norm(rad(st - en)) }; if sw < 1e-9 { sw = TAU; }
                            if !sw.is_finite() { return None; }
                            let ns = (sw / (PI / 2.0)).ceil().max(1.0); let b = m::tan(sw / ns / 4.0) * sg;
                            for k in 0..ns as usize { let a = rad(st) + sg * sw * k as f64 / ns; pts.push([c.0 + m::cos(a) * r, c.1 + m::sin(a) * r, b, 0.0, 0.0]); }
                        }
                        3 => {
                            let c = q.pt(10); let mj = q.pt(11); let (ratio, mut s, mut e) = (q.n(40), q.n(50), q.n(51)); let ccw = q.take(73).is_none_or(|v| v.num().trunc() != 0.0);
                            if !ccw { s = -s; e = -e; }
                            let mut sw = if ccw { norm(rad(e - s)) } else { -norm(rad(s - e)) }; if sw.abs() < 1e-9 { sw = TAU; }
                            let a = m::hypot(mj.0, mj.1); let rt = m::atan2(mj.1, mj.0);
                            for k in 0..32 { let t = rad(s) + sw * k as f64 / 32.0; let p = rot((c.0 + a * m::cos(t), c.1 + a * ratio * m::sin(t)), c, rt); pts.push([p.0, p.1, 0.0, 0.0, 0.0]); }
                        }
                        4 => {
                            let deg = match q.take(94) { Some(v) => small(v.num())?, None => 3 }; let ra = q.int(73)? != 0; q.take(74);
                            let nk = q.count(95)?; let nc = q.count(96)?;
                            let kn: Vec<f64> = (0..nk).map(|_| q.n(40)).collect();
                            let mut ct = Vec::with_capacity(nc); for _ in 0..nc { ct.push(q.pt(10)); if ra && q.peek() == 42 { q.i += 1; } }
                            let mut fit = Vec::new(); if q.peek() == 97 { let nf = q.count(97)?; for _ in 0..nf { fit.push(q.pt(11)); } }
                            let p = if fit.len() >= 2 { fit } else { bspline(&ct, &kn, deg)? };
                            for k in 1..p.len() { pts.push([p[k - 1].0, p[k - 1].1, 0.0, 0.0, 0.0]); }
                        }
                        _ => {}
                    }
                }
            }
            let ns = q.count(97)?; let mut src = Vec::new();
            for _ in 0..ns { if let Some(v) = q.take(330) { let v = v.trim(); if matches!(v, Cell::N(_)) || !v.ascii() { return None; } src.push(up16(&v.units())); } }
            if pts.len() - s0 >= 2 {
                let role = if flags & 8 != 0 { 8 | (flags & 1) } else if flags & 1 != 0 { 1 } else if flags & 16 != 0 { 16 } else { 0 };
                let bul = pts[s0..].iter().any(|p| p[2] != 0.0); loops.push(Loop { s: s0, e: pts.len(), role, f: false, bul, ext: flags & 1 != 0, src });
            } else { pts.truncate(s0); }
        }
        if loops.is_empty() { return None; }
        let i = q.i; let from = |c: i32| (i..g.len()).find(|&k| g[k].0 == c);
        let st = match from(75) { Some(k) => small(g[k].1.num())?, None => 0 }; let isl = if st == 1 || st == 2 { st } else { 0 };
        let known = isl != 0 && loops.iter().any(|l| l.role == 1) && (st == 2 || loops.len() == 1 || loops.iter().any(|l| l.role == 16));
        for l in loops.iter_mut() { l.f = l.role & 8 != 0 || known; }
        let cst = !solid && match from(76) { Some(k) => g[k].1.num().trunc() == 2.0, None => false }; // mẫu Custom (tệp .pat riêng)
        let mut seeds = Vec::new(); let assoc = assoc && loops.iter().any(|l| !l.src.is_empty());
        if assoc { if let Some(k) = from(98) { let ns = small(g[k].1.num())?; let mut q = k + 1; for _ in 0..ns { while q < g.len() && g[q].0 != 10 { q += 1; } if q + 1 >= g.len() { break; } seeds.push((g[q].1.num(), g[q + 1].1.num())); q += 2; } } }
        else { for l in loops.iter_mut() { l.src.clear(); } }
        // định nghĩa mẫu trong tệp (78 đường)
        let mut pdef = Vec::new();
        if !solid { if let Some(k0) = from(78) {
            let nl = small(g[k0].1.num())?; let mut k = k0 + 1;
            let mut nx = |c: i32| -> f64 { while k < g.len() && g[k].0 != c && g[k].0 < 1000 { k += 1; } if k < g.len() && g[k].0 == c { k += 1; g[k - 1].1.num() } else { f64::NAN } };
            for _ in 0..nl {
                let (a, bx, by, ox, oy) = (nx(53), nx(43), nx(44), nx(45), nx(46)); let nd = nx(79);
                if ![a, bx, by, ox, oy].iter().all(|x| x.is_finite()) { break; }
                let nd = if nd.is_nan() { 0.0 } else { nd }; if nd > 1000.0 { return None; }
                let au = a * D2R; let u = (m::cos(au), m::sin(au)); let b = rot((bx, by), (0.0, 0.0), -ang);
                let mut l = vec![a - ang / D2R, b.0 / scale, b.1 / scale, (ox * u.0 + oy * u.1) / scale, (ox * -u.1 + oy * u.0) / scale];
                let mut d = 0.0; while d < nd { l.push(nx(49) / scale); d += 1.0; }
                pdef.push(l);
            }
        } }
        self.hat = Hat { loops, pat: if solid { "SOLID".encode_utf16().collect() } else { up16(&pat.units()) }, assoc, scale, ang, isl, cst, seeds, pdef };
        Some(())
    }

    /// ats: các ATTRIB của INSERT, các VERTEX của POLYLINE.
    /// Ghi đối tượng ra băng; false: chưa ghi gì, bản ghi phải ghi nguyên cho JS dựng
    pub fn emit<I: Iterator<Item = (i32, Cell<'a>)> + Clone, S: Sink<'a>>(&mut self, ty: &str, g: I, ats: &[I], k: &mut S) -> bool {
        let mut kind = match ty {
            "LINE" => LINE, "CIRCLE" => CIRCLE, "ARC" => ARC, "LWPOLYLINE" | "POLYLINE" => PLINE, "POINT" => POINT, "SOLID" | "TRACE" => SOLID, "3DFACE" => FACE, "ELLIPSE" => ELLIPSE, "TEXT" => TEXT,
            "MTEXT" => MTEXT, "INSERT" => INSERT, "SPLINE" => SPLINE, "HATCH" => HATCH, "DIMENSION" => DIM, "LEADER" => LEADER, "ATTDEF" => ATTDEF, "MLINE" if !self.cap => MLINE,
            _ => return false,
        };
        let old = ty == "POLYLINE"; self.gen += 1;
        let (mut paper, mut hid) = (None, None);
        let mut et: Option<f64> = None; let mut et_at = usize::MAX;
        let mut emb = false; // MTEXT: đã qua mã 101 (Embedded Object)
        let mut oldc = false; // MTEXT nhiều cột của tệp trước 2018
        if kind == HATCH { self.hg.clear(); self.hg.extend(g.clone()); }
        let mut bgc: Option<f64> = None; // HATCH: màu nền của mẫu (XDATA HATCHBACKGROUNDCOLOR, 1071 ngay sau 1001)
        if kind == HATCH { if let Some(i) = self.hg.iter().position(|q| q.0 == 1001 && q.1.trim().is("HATCHBACKGROUNDCOLOR")) { if let Some(q) = self.hg.get(i + 1) { if q.0 == 1071 { let v = q.1.num(); if v.is_finite() { bgc = Some(v); } } } } }
        for (i, (c, v)) in g.clone().enumerate() {
            let s = slot(c);
            if kind == MLINE && c == 100 && v.is("AcDbMlineStyle") { break; } // mã của kiểu nối ở cuối, không phải của đối tượng
            if emb && !common_code(c) && c < 1000 { }
            else if s != 0 { if self.seen[s] != self.gen { self.seen[s] = self.gen; self.v[s] = v; if c == 67 { paper = Some(v.num()); } else if c == 60 { hid = Some(v.num()); } } }
            else if c == 380 || c == 390 || c == 347 { return false; } // kiểu nét in riêng (hiếm): JS
            else if c == 101 { if kind == MTEXT { emb = true; } else if kind == ATTDEF { return false; } }
            else if kind == INSERT && c == 360 { return false; } // từ điển mở rộng: khối động, XCLIP
            else if c == 1001 {
                if v.trim().is("CADIQQ") { return false; }
                if et_at == usize::MAX && v.is("AcDbBlockRepETag") { et_at = i; }
            } else if c == 1000 && kind == MTEXT && !emb && v.trim().is("ACAD_MTEXT_COLUMN_INFO_BEGIN") { oldc = true; // JS gộp các cột (dxf.js: joinCols)
            } else if c == 1071 && et.is_none() && et_at != usize::MAX && i <= et_at + 3 { et = Some(v.num().trunc()); }
        }
        if hid.is_some_and(|x| x.trunc() == 1.0) { return false; }
        let nz = self.n(82, 1.0); let flip = nz < 0.0;
        let mut tilt = false;
        if matches!(kind, PLINE | CIRCLE | ARC | ELLIPSE | TEXT | MTEXT | INSERT | ATTDEF | HATCH | SOLID) { // mặt phẳng nghiêng
            let (x, y) = (self.n(80, 0.0), self.n(81, 0.0));
            if x != 0.0 || y != 0.0 { let h = x.hypot(y); let l = h.hypot(nz); tilt = l > 0.0 && !(h <= 1e-7 * l); }
            if tilt && (old && small(self.n(70, 0.0)).is_none_or(|f| f & 8 == 0) || matches!(kind, TEXT | MTEXT | INSERT | ATTDEF | HATCH | SOLID)) { return false; } // JS chiếu (js/curves.js, tilt)
            if old { tilt = false; }
        }

        // ---- thuộc tính chung (common) ----
        let mut fl = 0u16;
        let handle = self.get(5).map(|c| c.trim()).filter(|c| !c.empty());
        if let Some(h) = handle { if !h.ascii() { return false; } fl |= F_H; }
        let Some(com) = self.com() else { return false }; fl |= com.fl;
        if paper.is_some_and(|x| x.trunc() == 1.0) { fl |= F_PAPER; }
        if et.is_some_and(|x| x >= 0.0) { fl |= F_ET; }

        // ---- cao độ (elevOf) ----
        let mut zr = (0.0, 0.0); let mut fz = [0.0f64; 4];
        let mut szv: Vec<f64> = Vec::new(); let mut tz = [0.0f64; 3];
        let f8 = if old { let Some(f) = small(self.n(70, 0.0)) else { return false }; if f & (6 | 16 | 64) != 0 { return false; } f & 8 != 0 } else { false }; // lưới 3D, đường đã làm cong: JS
        if kind == ATTDEF || kind == MLINE || tilt { } else if f8 { // đa tuyến 3D: cao độ từng đỉnh
            for v in ats { szv.push(v.clone().find(|x| x.0 == 30).map_or(0.0, |x| x.1.num())); }
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY); for &z in &szv { if z < lo { lo = z; } if z > hi { hi = z; } }
            if hi >= lo && hi < 1e15 && lo > -1e15 && (lo.abs() > 1e-9 || hi.abs() > 1e-9) { fl |= F_Z; zr = (lo, hi); if lo != hi && szv.iter().all(|z| z.is_finite()) { fl |= F_ZV; } }
        } else if kind == SPLINE || kind == LEADER {
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
            for (c, v) in g.clone() { if c == 30 || (c == 31 && kind == SPLINE) { let z = v.num(); if c == 30 { szv.push(z); } if z < lo { lo = z; } if z > hi { hi = z; } } }
            if hi >= lo && hi < 1e15 && lo > -1e15 && (lo.abs() > 1e-9 || hi.abs() > 1e-9) { fl |= F_Z; zr = (lo, hi); }
        } else if kind == FACE {
            for (i, z) in fz.iter_mut().enumerate() { *z = self.n(30 + i, 0.0); }
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY); for &z in &fz { if z < lo { lo = z; } if z > hi { hi = z; } }
            if hi >= lo && hi < 1e15 && lo > -1e15 && (lo.abs() > 1e-9 || hi.abs() > 1e-9) { fl |= F_Z; zr = (lo, hi); if lo != hi && fz.iter().all(|z| z.is_finite()) { fl |= F_X1; } }
        } else {
            let mut a = match self.get(30) { Some(c) => c.num(), None => self.n(38, 0.0) }; let mut b = if kind == LINE { self.n(31, 0.0) } else { a };
            if a.is_finite() && b.is_finite() && (a.abs() > 1e-9 || b.abs() > 1e-9) && a.abs() < 1e15 && b.abs() < 1e15 {
                if flip && !matches!(kind, LINE | POINT | ELLIPSE | MTEXT | DIM) { a = -a; b = -b; }
                fl |= F_Z; zr = (a, b);
            }
        }

        // ---- hình học ----
        let mut q = [0.0f64; 12]; let mut nq = 0; // các số ghi thẳng
        let mut put = |x: f64| { q[nq] = x; nq += 1; };
        let (mut raw, mut opts): (Vec<u16>, [(f64, bool); 4]) = (Vec::new(), [(0.0, false); 4]); // MTEXT: chuỗi gốc; rh, dir, ls, lsf
        let (mut cols, mut ocol, mut bg, mut mln): (Option<Cols>, Option<(Cols, Vec<Vec<u16>>)>, Option<[Option<f64>; 5]>, Option<crate::mln::Ml>) = Default::default(); // MTEXT: cột, cột đời cũ, nền che
        let (mut sdeg, mut sk, mut sc, mut sw): (usize, Vec<f64>, Vec<(f64, f64)>, Vec<f64>) = Default::default(); let mut thr: Option<Thru> = None; // SPLINE
        let mut text: Vec<u16> = Vec::new(); let mut style: Option<Cell<'a>> = None; let (mut ha, mut va) = (0i32, 0i32);
        let mut al: Vec<Att> = Vec::new(); let mut over = Over::default(); let mut dst: Option<Vec<u16>> = None; let mut sub_ty = 0u8; // ATTRIB; biến ghi đè, tên kiểu, loại của kích thước
        match kind {
            CIRCLE | ARC | ELLIPSE if tilt => { // hình chiếu là elip, kèm cao độ tz
                let Some(e) = self.tilt_e(kind) else { return false }; for x in &e.0 { put(*x); } tz = e.1; zr = e.2; fl |= F_Z | F_X1; kind = ELLIPSE;
            }
            LINE => { let (a, b) = (self.p(10), self.p(11)); put(a.0); put(a.1); put(b.0); put(b.1); }
            POINT => { let a = self.p(10); put(a.0); put(a.1); }
            CIRCLE | ARC => {
                let c = self.p(10); put(if flip { -c.0 } else { c.0 }); put(c.1); put(self.n(40, 0.0));
                if kind == ARC {
                    let (mut a1, mut a2) = (self.n(50, 0.0) * D2R, self.n(51, 0.0) * D2R);
                    if flip { let t = PI - a2; a2 = PI - a1; a1 = t; }
                    put(norm(a1)); put(norm(a2));
                }
            }
            SOLID => for i in 0..4 { let a = self.p(10 + i); put(a.0); put(a.1); },
            FACE => for i in 0..4 { let a = self.p(10 + i); put(a.0); put(a.1); },
            ELLIPSE => {
                let (c, m) = (self.p(10), self.p(11)); let ratio = self.n(40, 1.0);
                if !(ratio > 0.0 && ratio <= 1.0) || !(m.0.hypot(m.1) > 1e-11) { return false; }
                let (t1, t2) = (self.n(41, 0.0), self.n(42, TAU)); let d = (t2 - t1).abs(); let full = d >= TAU - 1e-9 || d < 1e-12;
                let (mut a, mut b) = if full { (0.0, TAU) } else { (norm(t1), norm(t2)) };
                if flip && !full { let a1 = norm(-b); b = norm(-a); a = a1; }
                put(c.0); put(c.1); put(m.0); put(m.1); put(ratio); put(a); put(b);
            }
            PLINE => {
                let Some(f70) = small(self.n(70, 0.0)) else { return false };
                if f70 & 128 != 0 { fl |= F_X2; } if f70 & 1 != 0 { fl |= F_X1; }
                if old {
                    self.pts.clear(); let (w0, w1) = (self.n(40, 0.0), self.n(41, 0.0)); fl |= F_OLD; let mut any = false; // không ghi ở đỉnh: bề rộng mặc định của cả đường
                    for v in ats {
                        let mut q = [None; 6]; for (c, x) in v.clone() { let i = match c { 10 => 0, 20 => 1, 42 => 2, 40 => 3, 41 => 4, 70 => 5, _ => continue }; if q[i].is_none() { q[i] = Some(x.num()); } }
                        let Some(vf) = small(q[5].unwrap_or(0.0)) else { return false }; if vf & (1 | 2 | 16) != 0 { return false; } // đỉnh thêm, tiếp tuyến, khung của đường làm cong: JS
                        let (x, b) = (q[0].unwrap_or(0.0), q[2].unwrap_or(0.0)); let w = |i: usize, d: f64| { let w = q[i].unwrap_or(d); if w > 0.0 { w } else { 0.0 } };
                        let p = [if flip { -x } else { x }, q[1].unwrap_or(0.0), if flip { -b } else { b }, w(3, w0), w(4, w1)]; any |= p[2] != 0.0 || p[3] != 0.0 || p[4] != 0.0; self.pts.push(p);
                    }
                    if any { fl |= F_X3; }
                } else {
                self.pts.clear(); self.vid.clear(); let cw = self.n(43, 0.0); let wide = cw > 0.0;
                let mut any = false; // có đoạn cong hoặc bề rộng: ghi đủ 5 số
                let pts = &mut self.pts;
                for (c, v) in g {
                    match c {
                        10 => { let w = if wide { cw } else { 0.0 }; pts.push([v.num(), 0.0, 0.0, w, w]); }
                        91 => self.vid.push(v.num().trunc()),
                        20 | 40 | 41 | 42 => if let Some(p) = pts.last_mut() {
                            let x = v.num();
                            match c { 20 => p[1] = x, 42 => p[2] = x, 40 => if !wide && x > 0.0 { p[3] = x; }, _ => if !wide && x > 0.0 { p[4] = x; } }
                        },
                        _ => {}
                    }
                }
                if tilt { let Some(z) = self.tilt_p() else { return false }; szv = z; fl = fl & !F_X2 | F_Z; zr = szv.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |a, &z| (a.0.min(z), a.1.max(z))); if zr.1 - zr.0 > 1e-9 { fl |= F_ZV; } }
                let pts = &mut self.pts;
                for p in pts.iter_mut() { if flip && !tilt { p[0] = -p[0]; p[2] = -p[2]; } any |= p[2] != 0.0 || p[3] != 0.0 || p[4] != 0.0; }
                if any { fl |= F_X3; }
                if !self.vid.is_empty() && self.vid.len() == self.pts.len() { fl |= F_VID; }
                }
            }
            INSERT => {
                if self.n(70, 1.0).trunc() > 1.0 || self.n(71, 1.0).trunc() > 1.0 || !self.n(44, 0.0).is_finite() || !self.n(45, 0.0).is_finite() { return false; }
                let Some(nm) = self.get(2).map(|c| c.trim()).filter(|c| !c.empty()) else { return false };
                if match nm { Cell::A(s) => s.starts_with('*'), Cell::U(w) => w[0] == 42, _ => true } { return false; } // khối vô danh: khối động AutoCAD
                style = Some(nm);
                let p = self.p(10); let (sx, sy, r) = (self.n(41, 1.0), self.n(42, 1.0), self.n(50, 0.0) * D2R);
                if !(p.0.is_finite() && p.1.is_finite() && r.is_finite()) { return false; }
                if flip { put(-p.0); put(p.1); put(-sx); put(sy); put(norm(norm(-r))); } else { put(p.0); put(p.1); put(sx); put(sy); put(norm(r)); }
                if !ats.is_empty() { fl |= F_X1; for a in ats { let Some(mut a) = self.sub_att(a.clone()) else { return false }; if a.tag.is_empty() { continue; } a.tag = up_full(&a.tag); al.push(a); } }
            }
            MTEXT => {
                let Some(att) = small(self.n(71, 1.0)) else { return false }; let Some(f) = small(self.n(87, 0.0)) else { return false };
                if f != 0 { // nền che: cờ, hệ số, màu, màu thật, độ trong suốt
                    let Some(c) = small(self.n(63, 256.0)) else { return false }; let mut w = [Some(f as f64), Some(self.n(45, 1.5)), Some(c as f64), None, None];
                    for (i, s) in [(3, 95), (4, 96)] { if let Some(c) = self.get(s) { let x = c.num().trunc(); if !(x.abs() < 1e15) { return false; } if i == 3 { w[i] = Some(((x as i64) & 0xffffff) as f64); } else if x != 0.0 { w[i] = Some(x); } } }
                    bg = Some(w);
                }
                if emb { cols = Cols::embedded(g.clone()); } else if oldc { ocol = Cols::xdata(g.clone()); }
                if self.cap && (bg.is_some() || cols.is_some() || oldc) { return false; }
                let mut r = self.n(50, 0.0) * D2R; if self.get(11).is_some() { r = m::atan2(self.n(21, 0.0), self.n(11, 0.0)); }
                for (c, v) in g { if c == 101 { break; } if c == 3 { if matches!(v, Cell::N(_)) { return false; } raw.extend(v.units()); } }
                if let Some(c) = self.get(1) { if matches!(c, Cell::N(_)) { return false; } raw.extend(c.units()); }
                let st = self.get(7).map(|c| c.trim()).filter(|c| !c.empty());
                let mut wf = 1.0;
                if !self.special.is_empty() || !self.widths.is_empty() { let u = st.map_or_else(|| "STANDARD".encode_utf16().collect(), |s| up_full(&s.units())); if self.special.contains(&u) { return false; } if let Some(w) = self.widths.get(&u) { wf = *w; } }
                if let Some(w) = lead_w(&raw) { wf = w; }
                style = st.filter(|s| !s.is_ci("STANDARD")); if style.is_some() { fl |= F_X1; }
                text = mtext_plain(&raw); ha = (att - 1) % 3; let k = 3 - (att - 1).div_euclid(3); va = if k == 1 { 1 } else { k };
                let p = self.p(10); put(p.0); put(p.1); put(self.n(40, 2.5)); put(if flip { norm(r + PI) } else { r }); put(self.n(41, 0.0));
                if (wf - 1.0f64).abs() > 1e-9 { fl |= F_X2; put(wf); }
                if flip { fl |= F_X3; }
                for (o, (s, d)) in opts.iter_mut().zip([(46, 0.0), (72, 1.0), (73, 1.0), (44, 1.0)]) { let x = self.n(s, d); if (x - d).abs() > 1e-12 { *o = (x, true); } }
                if let Some((c, _)) = &mut ocol { if !(c.v[2] > 0.0) && c.h.is_empty() && opts[0].1 && opts[0].0 > 0.0 { c.v[2] = opts[0].0; } }
            }
            MLINE => { mln = crate::mln::read(g); if mln.is_none() { return false; } }
            ATTDEF => { let Some(a) = self.att() else { return false }; al.push(a); }
            DIM => {
                let Some(f) = small(self.n(70, 0.0)) else { return false }; let t = f & 7; if !(0..=4).contains(&t) || com.layer.is_ci("*ADSK_CONSTRAINTS") { return false; }
                raw = match self.get(1) { Some(Cell::N(_)) => return false, Some(c) => c.units(), None => Vec::new() };
                if raw == [60, 62] { raw.clear(); } text = unescape(&raw); if text.starts_with(&[60, 62]) { return false; } // chữ kèm dung sai: JS nhận dạng
                style = self.get(2).map(|c| c.trim()).filter(|c| !c.empty()); // khối hình *D
                if !self.dims.is_empty() { if let Some(c) = self.get(3) { dst = self.dims.get(&up_full(&c.trim().units())).cloned(); } }
                let Some(v) = Over::read(g) else { return false }; over = v; sub_ty = t as u8;
                let (p10, p11, p15) = (self.p(10), self.p(11), self.p(15)); let has = self.get(11).is_some(); if f & 128 != 0 { fl |= F_X2; }
                match t {
                    0 | 1 => { let (a, b) = (self.p(13), self.p(14)); for x in [a.0, a.1, b.0, b.1, p10.0, p10.1, self.n(50, 0.0) * D2R, self.n(52, 0.0) * D2R] { put(x); } } // 52: góc đường gióng
                    2 => { let Some(q) = dim_ang(self.p(13), self.p(14), p15, p10, self.p(16)) else { return false }; for x in q { put(x); } }
                    _ => {
                        let c = if t == 4 { p10 } else { ((p10.0 + p15.0) / 2.0, (p10.1 + p15.1) / 2.0) }; let r = dist(c, p15); let at = has && dist(c, p11) > 1e-9; let ll = self.n(40, 0.0);
                        let mut tp = if at { p11 } else { p15 }; if ll > 1e-9 && r > 1e-12 { let a = ang(c, p15); tp = (c.0 + m::cos(a) * (r + ll), c.1 + m::sin(a) * (r + ll)); }
                        for x in [c.0, c.1, r, tp.0, tp.1, p15.0, p15.1, ll] { put(x); } if at { fl |= F_X3; }
                    }
                }
                if has { fl |= F_X1; put(p11.0); put(p11.1); }
                let a = self.n(53, 0.0) * D2R; fl &= !F_OLD; if a.abs() > 1e-9 { fl |= F_OLD; put(a); } // góc chữ riêng
            }
            LEADER => {
                let mut ys = Vec::new(); for (c, v) in g.clone() { if c == 10 { sc.push((v.num(), f64::NAN)); } else if c == 20 { ys.push(v.num()); } }
                for (p, y) in sc.iter_mut().zip(&ys) { p.1 = *y; } if sc.len() < 2 { return false; }
                for (s, d) in [(72, 0.0), (73, 3.0), (71, 1.0), (74, 1.0)] { let Some(x) = small(self.n(s, d)) else { return false }; put(x as f64); }
                for (s, d) in [(88, 1.0), (90, 0.0), (92, 0.0)] { put(self.n(s, d)); put(self.n(s + 1, 0.0)); }
                put(self.n(40, 0.0)); put(self.n(41, 0.0)); if flip { fl |= F_X1; }
                if let Some(c) = self.get(3).map(|c| c.trim()).filter(|c| !c.empty()) { let n = c.units(); dst = Some(self.dims.get(&up_full(&n)).cloned().unwrap_or(n)); }
                if let Some(c) = self.get(94).map(|c| c.trim()).filter(|c| !c.empty() && !c.is("0")) { if !c.ascii() { return false; } text = up16(&c.units()); fl |= F_X3; } // chú thích của đường dẫn
                let Some(v) = Over::read(g) else { return false }; over = v;
                if fl & F_Z != 0 && zr.0 != zr.1 && szv.len() == sc.len() && szv.iter().all(|z| z.is_finite()) { fl |= F_X2; }
            }
            SPLINE => {
                let (mut ys, mut ws, mut fx, mut fy) = (Vec::new(), Vec::new(), Vec::new(), Vec::new()); let t0 = (self.n(12, 0.0), self.n(22, 0.0)); let t1 = (self.n(13, 0.0), self.n(23, 0.0));
                for (c, v) in g { match c { 10 => sc.push((v.num(), f64::NAN)), 20 => ys.push(v.num()), 40 => sk.push(v.num()), 41 => ws.push(v.num()), 11 => fx.push(v.num()), 21 => fy.push(v.num()), _ => {} } }
                for (p, y) in sc.iter_mut().zip(&ys) { p.1 = *y; }
                let (Some(d), Some(f)) = (small(self.n(71, 3.0)), small(self.n(70, 0.0))) else { return false };
                let deg = if d == 0 { 3 } else { d.max(1) as usize }; let nc = sc.len();
                if nc > deg && sk.len() == nc + deg + 1 { } else if nc >= 2 && nc >= deg && f & 2 != 0 && sk.len() == nc + 2 * deg + 1 { for k in 0..deg { let p = sc[k]; sc.push(p); } } else if fx.len() >= 2 && !(nc >= 2 && f & 2 != 0 && sk.len() == nc + 2 * deg + 1) { sc.clear(); sk.clear(); } else { return false; }
                if f & 4 != 0 && ws.len() >= nc && ws.iter().any(|x| (x - 1.0).abs() > 1e-12) { sw = (0..sc.len()).map(|k| ws[k % nc]).collect(); if !sw.is_empty() { fl |= F_X1; } }
                sdeg = deg;
                if !fx.is_empty() { // đi qua điểm
                    if fx.len() != fy.len() || !fx.iter().chain(&fy).chain(&sk).chain(sc.iter().flat_map(|q| [&q.0, &q.1])).chain([&t0.0, &t0.1, &t1.0, &t1.1]).all(|x| x.is_finite()) { return false; }
                    let Some(t) = through(fx.iter().zip(&fy).map(|(&x, &y)| geo::p(x, y)).collect(), f, &mut sdeg, &mut sk, &mut sc, !sw.is_empty(), t0, t1) else { return false }; thr = Some(t); fl |= F_X3;
                }
                let n = sc.len();
                if fl & F_Z != 0 && zr.0 != zr.1 { if thr.is_some() && szv.len() != n { return false; } if szv.len() < n && szv.len() + deg == n { for k in 0..deg.min(szv.len()) { let z = szv[k]; szv.push(z); } } if szv.len() == n && szv.iter().all(|z| z.is_finite()) { fl |= F_X2; } }
            }
            HATCH => {
                if flip || self.hatch().is_none() { return false; }
                if self.hat.isl != 0 { fl |= F_X1; } if self.hat.assoc { fl |= F_X2; } if !self.hat.pdef.is_empty() { fl |= F_X3; } fl &= !F_ZV; if bgc.is_some() { fl |= F_ZV; } if self.hat.cst { fl |= F_OLD; }
            }
            _ => { // TEXT
                if flip { return false; }
                let (Some(h), Some(v), Some(g71)) = (small(self.n(72, 0.0)), small(self.n(73, 0.0)), small(self.n(71, 0.0))) else { return false };
                if g71 & 6 != 0 { return false; }
                let mut p = self.p(10); if (h != 0 || v != 0) && self.get(11).is_some() && h != 3 && h != 5 { p = self.p(11); }
                let st = self.get(7).map(|c| c.trim()).filter(|c| !c.empty());
                if !self.special.is_empty() { let u = match st { Some(s) => up_full(&s.units()), None => "STANDARD".encode_utf16().collect::<Vec<u16>>() }; if self.special.contains(&u) { return false; } }
                style = st.filter(|s| !s.is_ci("STANDARD")); if style.is_some() { fl |= F_X1; }
                let ob = ob180(self.n(51, 0.0));
                text = match self.get(1) { Some(Cell::N(_)) => return false, Some(c) => unescape(&c.units()), None => Vec::new() };
                ha = if h > 2 { (h == 4) as i32 } else { h }; va = if h == 4 { 2 } else { v };
                put(p.0); put(p.1); put(self.n(40, 2.5)); put(self.n(50, 0.0) * D2R); put(self.n(41, 1.0));
                if ob != 0.0 && !ob.is_nan() { fl |= F_X2; put(ob); }
            }
        }

        // ---- khối *D: giữ lại, không ghi ----
        if self.cap {
            let k = match kind { LINE => Shape::Line, CIRCLE => Shape::Circle, ARC => Shape::Arc, PLINE | FACE => Shape::Pline, SOLID => Shape::Solid, TEXT => Shape::Text, INSERT => Shape::Insert, LEADER => return false, MTEXT => if fl & F_X3 != 0 { return false } else { Shape::Text }, _ => Shape::Other };
            let pts = if kind == PLINE { self.pts.iter().map(|p| [p[0], p[1], p[2]]).collect() } else if kind == FACE { q[..8].chunks(2).map(|p| [p[0], p[1], 0.0]).collect() } else { Vec::new() };
            if kind == INSERT { text = style.map_or(Vec::new(), |s| s.units()); }
            let wf = if kind == TEXT { Some(q[4]) } else if kind == MTEXT && fl & F_X2 != 0 { Some(q[5]) } else { None };
            self.got = Some(Item { k, color: com.color, q, pts, closed: kind == FACE || fl & F_X1 != 0, text, style, ha, va, wf }); return true;
        }

        // ---- ghi ----
        { let o = k.out(); o.u8(22); o.u8(kind); o.buf.extend_from_slice(&fl.to_le_bytes()); }
        if let Some(h) = handle { let w: Vec<u16> = h.units().iter().map(|&c| if (97..=122).contains(&c) { c - 32 } else { c }).collect(); k.out().str16(&w); }
        com.w_names(k);
        if kind == DIM && style.is_some() { let o = k.out(); o.u8(1); } else if kind == DIM { k.out().u8(0); }
        if let Some(s) = style { k.name(s); }
        let o = k.out();
        com.w_nums(o);
        if fl & F_Z != 0 { o.f64(zr.0); o.f64(zr.1); }
        if fl & F_ET != 0 { o.f64(et.unwrap_or(0.0)); }
        if kind == DIM { o.u8(sub_ty | (dst.is_some() as u8) << 5); }
        for x in &q[..nq] { o.f64(*x); }
        if kind == DIM { o.str16(&text); if let Some(d) = &dst { o.str16(d); } over.write(o); self.w_geo(k); }
        let o = k.out();
        if kind == ELLIPSE && fl & F_X1 != 0 { for x in tz { o.f64(x); } }
        if kind == LEADER {
            o.u32(sc.len() as u32); for p in &sc { o.f64(p.0); o.f64(p.1); } if fl & F_X2 != 0 { for x in &szv { o.f64(*x); } }
            match &dst { Some(d) => o.str16(d), None => o.u8(10) } over.write(o); if fl & F_X3 != 0 { o.str16(&text); }
        }
        if kind == FACE && fl & F_X1 != 0 { for z in fz { o.f64(z); } }
        if kind == ATTDEF { for a in &al { let o = k.out(); o.str16(&a.tag); o.str16(&a.prompt); a.write(k); } return true; }
        if kind == INSERT { if fl & F_X1 != 0 { o.u32(al.len() as u32); for a in &al { let o = k.out(); o.str16(&a.tag); o.buf.extend_from_slice(&a.com.fl.to_le_bytes()); a.com.w_names(k); a.com.w_nums(k.out()); a.write(k); } } return true; }
        if kind == MTEXT {
            o.u32(ha as u32); o.u32(va as u32); let mut b = 0u8; for (i, x) in opts.iter().enumerate() { if x.1 { b |= 1 << i; } } o.u8(b | (cols.is_some() as u8) << 4 | (ocol.is_some() as u8) << 5 | (bg.is_some() as u8) << 6);
            for x in opts { if x.1 { o.f64(x.0); } } o.str16(&text);
            if text == raw { o.u8(10); } else { o.str16(&raw); } // 10: chuỗi gốc trùng chữ hiện
            if let Some(w) = bg { o.u8((w[3].is_some() as u8) | (w[4].is_some() as u8) << 1); for x in w.iter().flatten() { o.f64(*x); } }
            if let Some(c) = &cols { c.write(o); } if let Some((c, hs)) = &ocol { c.write(o); o.u32(hs.len() as u32); for h in hs { o.str16(h); } }
        }
        if let Some(q) = &mln { q.write(o); }
        if kind == SPLINE {
            o.u32(sdeg as u32); o.u32(sk.len() as u32); for x in &sk { o.f64(*x); } o.u32(sc.len() as u32); for p in &sc { o.f64(p.0); o.f64(p.1); }
            for x in &sw { o.f64(*x); } if fl & F_X2 != 0 { for x in &szv { o.f64(*x); } }
            if let Some(t) = &thr {
                o.u8(t.closed as u8 | (t.per as u8) << 1 | (t.kp.is_some() as u8) << 2 | (t.t0.is_some() as u8) << 3 | (t.t1.is_some() as u8) << 4); if let Some(k) = t.kp { o.u8(k); }
                for q in t.t0.iter().chain(&t.t1) { o.f64(q.x); o.f64(q.y); } o.u32(t.fit.len() as u32); for q in &t.fit { o.f64(q.x); o.f64(q.y); }
            }
        }
        if kind == HATCH {
            let h = &self.hat; o.str16(&h.pat); o.f64(h.scale); o.f64(h.ang); if h.isl != 0 { o.u8(h.isl as u8); }
            o.u32(h.loops.len() as u32);
            for l in &h.loops { o.u32((l.e - l.s) as u32); o.u8(l.bul as u8 | (l.f as u8) << 1); if l.f { o.u8(l.role as u8); } for p in &self.pts[l.s..l.e] { o.f64(p[0]); o.f64(p[1]); if l.bul { o.f64(p[2]); } } }
            if h.assoc { for l in &h.loops { o.u8(l.ext as u8); o.u32(l.src.len() as u32); for s in &l.src { o.str16(s); } } o.u32(h.seeds.len() as u32); for p in &h.seeds { o.f64(p.0); o.f64(p.1); } }
            if !h.pdef.is_empty() { o.u32(h.pdef.len() as u32); for l in &h.pdef { o.u32(l.len() as u32); for x in l { o.f64(*x); } } }
            if let Some(v) = bgc { o.f64(v); }
        }
        if kind == TEXT { o.u32(ha as u32); o.u32(va as u32); o.str16(&text); }
        if kind == PLINE {
            o.u32(self.pts.len() as u32);
            for p in &self.pts { for x in &p[..if fl & F_X3 != 0 { 5 } else { 2 }] { o.f64(*x); } }
            if fl & F_VID != 0 { for x in &self.vid { o.f64(*x); } }
            if fl & F_ZV != 0 { for x in &szv { o.f64(*x); } }
        }
        true
    }
}
