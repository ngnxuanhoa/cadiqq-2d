//! Dựng đối tượng vẽ thẳng từ bản ghi (mã nhóm) — làm đúng như `convert` trong js/dxf.js, dùng chung cho DXF và DWG.
//!
//! Loại đã làm ở đây: LINE, CIRCLE, ARC, LWPOLYLINE, POINT, SOLID, TRACE, 3DFACE, ELLIPSE, TEXT.
//! Trường hợp đặc biệt (đối tượng ẩn, mặt phẳng nghiêng, dữ liệu riêng của CADIQQ, chữ soi gương / kiểu nghiêng, giá trị hỏng…)
//! thì `emit` trả false: bản ghi được ghi nguyên và JS dựng như trước. Mọi phép thử đều chạy trước khi ghi byte đầu tiên.
//!
//! Băng (thẻ 22, js/dwgrs.js dựng lại): u8 loại, u16 cờ, rồi theo cờ: handle, layer, màu, kiểu đường, bề dày, trong suốt, tỉ lệ nét,
//! cao độ, số trong khối động; cuối cùng là hình học của từng loại.

use crate::Out;
use std::collections::HashSet;
use std::f64::consts::PI;

const TAU: f64 = PI * 2.0;
const D2R: f64 = PI / 180.0;

/// Giá trị của một mã nhóm: DXF là chữ UTF-8 (đổi số khi cần), DWG là số hoặc chữ UTF-16
#[derive(Clone, Copy)]
pub enum Cell<'a> { N(f64), A(&'a str), U(&'a [u16]) }
impl<'a> Cell<'a> {
    #[inline]
    fn num(self) -> f64 { match self { Cell::N(x) => x, Cell::A(s) => crate::dxf::parse_float(s), Cell::U(_) => f64::NAN } }
    fn is(self, t: &str) -> bool { match self { Cell::A(s) => s == t, Cell::U(w) => w.iter().copied().eq(t.encode_utf16()), Cell::N(_) => false } }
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
    fn empty(self) -> bool { match self { Cell::A(s) => s.is_empty(), Cell::U(w) => w.is_empty(), Cell::N(_) => false } }
    fn ascii(self) -> bool { match self { Cell::A(s) => s.is_ascii(), Cell::U(w) => w.iter().all(|&c| c < 0x80), Cell::N(_) => false } }
    /// so sánh không kể hoa thường với chữ hoa ASCII
    fn is_ci(self, t: &str) -> bool {
        match self {
            Cell::A(s) => s.eq_ignore_ascii_case(t),
            Cell::U(w) => w.len() == t.len() && w.iter().zip(t.bytes()).all(|(&a, b)| a < 0x80 && (a as u8).eq_ignore_ascii_case(&b)),
            Cell::N(_) => false,
        }
    }
    fn units(self) -> Vec<u16> { match self { Cell::A(s) => s.encode_utf16().collect(), Cell::U(w) => w.to_vec(), Cell::N(_) => Vec::new() } }
}

/// Nơi ghi: bộ ghi DXF và DWG có bảng chữ lặp lại riêng
pub trait Sink<'a> {
    fn out(&mut self) -> &mut Out;
    /// chữ lặp lại nhiều (tên layer, kiểu chữ)
    fn name(&mut self, c: Cell<'a>);
    /// như trên, đổi thành chữ hoa (chỉ gọi với chữ ASCII)
    fn upper(&mut self, c: Cell<'a>);
}

/// Loại trên băng
const LINE: u8 = 0; const CIRCLE: u8 = 1; const ARC: u8 = 2; const PLINE: u8 = 3; const POINT: u8 = 4; const SOLID: u8 = 5; const TEXT: u8 = 6; const ELLIPSE: u8 = 7; const FACE: u8 = 8;
/// Cờ
const F_H: u16 = 1; const F_COLOR: u16 = 2; const F_LT: u16 = 4; const F_LW: u16 = 8; const F_TR: u16 = 16; const F_LTS: u16 = 32; const F_Z: u16 = 64; const F_ET: u16 = 128; const F_PAPER: u16 = 256; const F_VID: u16 = 512;
/// riêng của từng loại
const F_X1: u16 = 1024; const F_X2: u16 = 2048; const F_X3: u16 = 4096;

/// Các mã cần giá trị gặp đầu tiên → ô trong bảng
#[inline]
fn slot(c: i32) -> usize {
    match c {
        1..=79 => c as usize, 210 => 80, 220 => 81, 230 => 82, 370 => 83, 420 => 84, 440 => 85, _ => 0,
    }
}
const NS: usize = 86;

pub struct Builder<'a> {
    gen: u32, seen: [u32; NS], v: [Cell<'a>; NS],
    /// kiểu chữ (tên viết hoa) nghiêng, soi gương hoặc lộn ngược: chữ dùng kiểu này để JS dựng
    pub special: HashSet<Vec<u16>>,
    pts: Vec<[f64; 5]>, vid: Vec<f64>,
}

/// Math.round của JS
fn js_round(x: f64) -> f64 { let f = x.floor(); if x - f >= 0.5 { f + 1.0 } else { f } }
/// E.ob180 (js/entities.js)
fn ob180(a: f64) -> f64 {
    let a = js_round((a % 360.0) * 1e9) / 1e9;
    if a > 180.0 { js_round((a - 360.0) * 1e9) / 1e9 } else if a < -180.0 { a + 360.0 } else { a }
}
/// G.normAng (js/geom.js)
fn norm(a: f64) -> f64 { let a = a % TAU; if a < 0.0 { a + TAU } else { a } }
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

impl<'a> Builder<'a> {
    pub fn new() -> Self { Builder { gen: 0, seen: [0; NS], v: [Cell::N(0.0); NS], special: HashSet::new(), pts: Vec::new(), vid: Vec::new() } }
    #[inline] fn get(&self, s: usize) -> Option<Cell<'a>> { if self.seen[s] == self.gen { Some(self.v[s]) } else { None } }
    /// gn(rec, mã, mặc định) của JS
    #[inline] fn n(&self, s: usize, d: f64) -> f64 { match self.get(s) { Some(c) => c.num(), None => d } }
    #[inline] fn p(&self, s: usize) -> (f64, f64) { (self.n(s, 0.0), self.n(s + 10, 0.0)) }

    /// Ghi đối tượng ra băng; false: chưa ghi gì, bản ghi phải ghi nguyên cho JS dựng
    pub fn emit<I: Iterator<Item = (i32, Cell<'a>)> + Clone, S: Sink<'a>>(&mut self, ty: &str, g: I, k: &mut S) -> bool {
        let kind = match ty {
            "LINE" => LINE, "CIRCLE" => CIRCLE, "ARC" => ARC, "LWPOLYLINE" => PLINE, "POINT" => POINT, "SOLID" | "TRACE" => SOLID, "3DFACE" => FACE, "ELLIPSE" => ELLIPSE, "TEXT" => TEXT,
            _ => return false,
        };
        self.gen += 1;
        let (mut paper, mut hid) = (None, None);
        let mut et: Option<f64> = None; let mut et_at = usize::MAX;
        for (i, (c, v)) in g.clone().enumerate() {
            let s = slot(c);
            if s != 0 { if self.seen[s] != self.gen { self.seen[s] = self.gen; self.v[s] = v; if c == 67 { paper = Some(v.num()); } else if c == 60 { hid = Some(v.num()); } } }
            else if c == 1001 {
                if v.trim().is("CADIQQ") { return false; }
                if et_at == usize::MAX && v.is("AcDbBlockRepETag") { et_at = i; }
            } else if c == 1071 && et.is_none() && et_at != usize::MAX && i <= et_at + 3 { et = Some(v.num().trunc()); }
        }
        if hid.is_some_and(|x| x.trunc() == 1.0) { return false; }
        let nz = self.n(82, 1.0); let flip = nz < 0.0;
        if matches!(kind, PLINE | CIRCLE | ARC | ELLIPSE) { // mặt phẳng nghiêng
            let (x, y) = (self.n(80, 0.0), self.n(81, 0.0));
            if x != 0.0 || y != 0.0 { let h = x.hypot(y); let l = h.hypot(nz); if l > 0.0 && !(h <= 1e-7 * l) { return false; } }
        }

        // ---- thuộc tính chung (common) ----
        let mut fl = 0u16;
        let handle = self.get(5).map(|c| c.trim()).filter(|c| !c.empty());
        if let Some(h) = handle { if !h.ascii() { return false; } fl |= F_H; }
        let layer = match self.get(8) { Some(c) if !c.empty() => c.trim(), _ => Cell::A("0") };
        // màu: 1 BYBLOCK, 2 số màu, 3 màu thật
        let mut color = (0u8, 0.0);
        if let Some(c) = self.get(62) { let Some(c) = small(c.num()) else { return false }; if c == 0 { color = (1, 0.0); } else if c != 256 { color = (2, c.abs() as f64); } }
        if let Some(c) = self.get(84) { let x = c.num().trunc(); if !(0.0..9e15).contains(&x) { return false; } color = (3, x); }
        if color.0 != 0 { fl |= F_COLOR; }
        let lt = self.get(6).filter(|c| !c.empty()).map(|c| c.trim()).filter(|c| !c.is_ci("BYLAYER") && !c.is_ci("BYBLOCK"));
        if let Some(l) = lt { if !l.ascii() { return false; } fl |= F_LT; }
        let lw = match self.get(83) { Some(c) => { let w = c.num().trunc(); if w >= 0.0 { w / 100.0 } else { -1.0 } } None => -1.0 };
        if lw != -1.0 { fl |= F_LW; }
        let mut tr = 0u8; // 255: BYBLOCK
        if let Some(c) = self.get(85) {
            let x = c.num().trunc(); if !(x.abs() < 9e15) { return false; }
            let u = x as i64 as u32;
            match u >> 24 { 1 => { fl |= F_TR; tr = 255; } 2 | 3 => { fl |= F_TR; tr = js_round((1.0 - (u & 255) as f64 / 255.0) * 100.0).min(90.0) as u8; } _ => {} }
        }
        let lts = self.n(48, 1.0);
        if lts > 0.0 && (lts - 1.0).abs() > 1e-12 { fl |= F_LTS; }
        if paper.is_some_and(|x| x.trunc() == 1.0) { fl |= F_PAPER; }
        if et.is_some_and(|x| x >= 0.0) { fl |= F_ET; }

        // ---- cao độ (elevOf) ----
        let mut zr = (0.0, 0.0); let mut fz = [0.0f64; 4];
        if kind == FACE {
            for (i, z) in fz.iter_mut().enumerate() { *z = self.n(30 + i, 0.0); }
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY); for &z in &fz { if z < lo { lo = z; } if z > hi { hi = z; } }
            if hi >= lo && hi < 1e15 && lo > -1e15 && (lo.abs() > 1e-9 || hi.abs() > 1e-9) { fl |= F_Z; zr = (lo, hi); if lo != hi && fz.iter().all(|z| z.is_finite()) { fl |= F_X1; } }
        } else {
            let mut a = match self.get(30) { Some(c) => c.num(), None => self.n(38, 0.0) }; let mut b = if kind == LINE { self.n(31, 0.0) } else { a };
            if a.is_finite() && b.is_finite() && (a.abs() > 1e-9 || b.abs() > 1e-9) && a.abs() < 1e15 && b.abs() < 1e15 {
                if flip && !matches!(kind, LINE | POINT | ELLIPSE) { a = -a; b = -b; }
                fl |= F_Z; zr = (a, b);
            }
        }

        // ---- hình học ----
        let mut q = [0.0f64; 8]; let mut nq = 0; // các số ghi thẳng
        let mut put = |x: f64| { q[nq] = x; nq += 1; };
        let mut text: Vec<u16> = Vec::new(); let mut style: Option<Cell<'a>> = None; let (mut ha, mut va) = (0i32, 0i32);
        match kind {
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
                for p in pts.iter_mut() { if flip { p[0] = -p[0]; p[2] = -p[2]; } any |= p[2] != 0.0 || p[3] != 0.0 || p[4] != 0.0; }
                if any { fl |= F_X3; }
                if !self.vid.is_empty() && self.vid.len() == self.pts.len() { fl |= F_VID; }
            }
            _ => { // TEXT
                if flip { return false; }
                let (Some(h), Some(v), Some(g71)) = (small(self.n(72, 0.0)), small(self.n(73, 0.0)), small(self.n(71, 0.0))) else { return false };
                if g71 & 6 != 0 { return false; }
                let mut p = self.p(10); if (h != 0 || v != 0) && self.get(11).is_some() && h != 3 && h != 5 { p = self.p(11); }
                let st = self.get(7).map(|c| c.trim()).filter(|c| !c.empty());
                if !self.special.is_empty() { let u = match st { Some(s) => { if !s.ascii() { return false; } s.units().iter().map(|&c| if (97..=122).contains(&c) { c - 32 } else { c }).collect() } None => "STANDARD".encode_utf16().collect::<Vec<u16>>() }; if self.special.contains(&u) { return false; } }
                style = st.filter(|s| !s.is_ci("STANDARD")); if style.is_some() { fl |= F_X1; }
                let ob = ob180(self.n(51, 0.0));
                text = match self.get(1) { Some(Cell::N(_)) => return false, Some(c) => unescape(&c.units()), None => Vec::new() };
                ha = if h > 2 { (h == 4) as i32 } else { h }; va = if h == 4 { 2 } else { v };
                put(p.0); put(p.1); put(self.n(40, 2.5)); put(self.n(50, 0.0) * D2R); put(self.n(41, 1.0));
                if ob != 0.0 && !ob.is_nan() { fl |= F_X2; put(ob); }
            }
        }

        // ---- ghi ----
        { let o = k.out(); o.u8(22); o.u8(kind); o.buf.extend_from_slice(&fl.to_le_bytes()); }
        if let Some(h) = handle { let w: Vec<u16> = h.units().iter().map(|&c| if (97..=122).contains(&c) { c - 32 } else { c }).collect(); k.out().str16(&w); }
        k.name(layer);
        if color.0 != 0 { let o = k.out(); o.u8(color.0); if color.0 > 1 { o.f64(color.1); } }
        if let Some(l) = lt { k.upper(l); }
        if let Some(s) = style { k.name(s); }
        let o = k.out();
        if fl & F_LW != 0 { o.f64(lw); }
        if fl & F_TR != 0 { o.u8(tr); }
        if fl & F_LTS != 0 { o.f64(lts); }
        if fl & F_Z != 0 { o.f64(zr.0); o.f64(zr.1); }
        if fl & F_ET != 0 { o.f64(et.unwrap_or(0.0)); }
        for x in &q[..nq] { o.f64(*x); }
        if kind == FACE && fl & F_X1 != 0 { for z in fz { o.f64(z); } }
        if kind == TEXT { o.u32(ha as u32); o.u32(va as u32); o.str16(&text); }
        if kind == PLINE {
            o.u32(self.pts.len() as u32);
            for p in &self.pts { for x in &p[..if fl & F_X3 != 0 { 5 } else { 2 }] { o.f64(*x); } }
            if fl & F_VID != 0 { for x in &self.vid { o.f64(*x); } }
        }
        true
    }
}
