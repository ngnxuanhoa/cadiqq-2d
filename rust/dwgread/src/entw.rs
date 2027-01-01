//! Bung băng ghi DXF 2018 (js/dxf2018.js gửi sang) thành các cặp (mã, giá trị), dùng chung cho văn bản DXF (dxfw.rs) và DWG (dwgw.rs).
//!
//! Băng gồm loại k[i] và giá trị v[i]:
//!   0: mã nhóm; ngay sau là giá trị của mã đó:
//!   1: số thực;  2: số nguyên (đã làm tròn);  3: chữ — chỉ số trong bảng chữ UTF-16
//!   4: bản ghi gọn — v là số hiệu (hằng số O_*), theo sau là các tham số (loại 1 hoặc 3) đúng thứ tự ở hàm tương ứng.
//! Bản ghi gọn thay cho việc JS tự viết từng cặp mã của mỗi đối tượng: phần đầu chung, đoạn thẳng, cung, đa tuyến, chữ, mặt cắt…
//! Kết quả trùng từng byte với bộ ghi JS cũ (backup/js/dxf2018.js).

use crate::ent::m;
use crate::forms::{self, T};
use crate::fx::HashMap;
use std::f64::consts::PI;
const TAU: f64 = PI * 2.0;

/// Giá trị của một cặp mã
pub enum P<'a> {
    /// Số thực
    R(f64),
    /// Số nguyên (Math.round của JS)
    I(f64),
    /// Chữ giữ nguyên
    W(&'a [u16]),
    /// Chữ, ký tự điều khiển đổi thành dấu cách
    C(&'a [u16]),
    A(&'a str),
    /// Handle (thập lục phân, chữ hoa)
    H(f64),
}
pub trait Sink { fn g(&mut self, c: i32, v: P); fn hold(&mut self, _c: i32, _n: f64, _s: Option<&[u16]>) {} }

/// Math.round của JS
fn round(x: f64) -> f64 { let f = x.floor(); if x - f >= 0.5 { f + 1.0 } else { f } }
fn norm_ang(a: f64) -> f64 { let a = a % TAU; if a < 0.0 { a + TAU } else { a } }
fn deg(r: f64) -> f64 { r * 180.0 / PI }
fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }
/// ToInt32 của JS cho số nguyên không âm (NaN → 0)
fn i32of(x: f64) -> i64 { if x.is_finite() { x as i64 & 0xffff_ffff } else { 0 } }

const LW: [f64; 24] = [0., 5., 9., 13., 15., 18., 20., 25., 30., 35., 40., 50., 53., 60., 70., 80., 90., 100., 106., 120., 140., 158., 200., 211.];
fn lw_code(mm: f64) -> f64 { let v = round(mm * 100.0); let mut b = 0.0; for x in LW { if f64::abs(x - v) < f64::abs(b - v) { b = x; } } b }
/// Độ trong suốt (%) → mã 440 như AutoCAD: 255 = đục hẳn
fn tr_code(t: f64) -> f64 { 33554432.0 + (255.0 * (100.0 - t.min(90.0).max(0.0)) / 100.0 + 1e-9).floor() }

const O_HEAD: i32 = 1; const O_LINE: i32 = 2; const O_CIRCLE: i32 = 3; const O_ARC: i32 = 4; const O_LWPOLY: i32 = 5; const O_POINT: i32 = 6; const O_ELLIPSE: i32 = 7;
const O_SPLINE: i32 = 8; const O_SOLID: i32 = 9; const O_TEXT: i32 = 10; const O_MTEXT: i32 = 11; const O_LOOPS: i32 = 12; const O_PATTERN: i32 = 13; const O_INSERT: i32 = 14;
const O_SEQEND: i32 = 15; const O_XDATA: i32 = 16; const O_ACI: i32 = 17; const O_PALETTE: i32 = 18; const O_LW: i32 = 19; const O_TR: i32 = 20; const O_MLTEXT: i32 = 21;
const O_DIM: i32 = 22; const O_DIMGEO: i32 = 23; const O_DIMXD: i32 = 24; const O_FORM: i32 = 25; const O_TEXTAT: i32 = 26; const O_OCS: i32 = 27; const O_HOLD: i32 = 28;

struct Ex<'a, S: Sink> { at: Option<(f64, f64)>, ocs: Option<[f64; 6]>, k: &'a [u8], v: &'a [f64], s16: &'a [u16], off: Vec<usize>, i: usize, o: &'a mut S, pal: Vec<i64>, near: HashMap<u32, u8>, forms: HashMap<u32, std::rc::Rc<Vec<T>>> }

/// Đi hết băng, đưa từng cặp mã vào `o`
pub fn expand<S: Sink>(k: &[u8], v: &[f64], s16: &[u16], slen: &[u32], o: &mut S) {
    let mut h = Hold { o, x: Vec::new() }; expand0(k, v, s16, slen, &mut h); h.flush();
}
/// XDATA của phần mềm khác: chờ đến cuối bản ghi (trước mã 0 kế tiếp) mới ghi
struct Hold<'s, S: Sink> { o: &'s mut S, x: Vec<(i32, Hv)> }
enum Hv { N(f64), S(Vec<u16>) }
impl<S: Sink> Hold<'_, S> { fn flush(&mut self) { for (c, v) in std::mem::take(&mut self.x) { match v { Hv::N(x) => self.o.g(c, if forms::is_int(c) { P::I(x) } else { P::R(x) }), Hv::S(s) => self.o.g(c, P::W(&s)) } } } }
impl<S: Sink> Sink for Hold<'_, S> {
    #[inline] fn g(&mut self, c: i32, v: P) { if c == 0 && !self.x.is_empty() { self.flush(); } self.o.g(c, v); }
    fn hold(&mut self, c: i32, n: f64, s: Option<&[u16]>) { self.x.push((c, match s { Some(s) => Hv::S(s.to_vec()), None => Hv::N(n) })); }
}
fn expand0<S: Sink>(k: &[u8], v: &[f64], s16: &[u16], slen: &[u32], o: &mut S) {
    let mut off = Vec::with_capacity(slen.len() + 1); let mut a = 0usize; for &l in slen { off.push(a.min(s16.len())); a += l as usize; } off.push(a.min(s16.len()));
    let mut e = Ex { at: None, ocs: None, k, v, s16, off, i: 0, o, pal: Vec::new(), near: HashMap::default(), forms: HashMap::default() };
    let n = k.len().min(v.len()); let mut code: Option<i32> = None;
    while e.i < n {
        let (t, x) = (k[e.i], v[e.i]);
        if t == 4 { e.i += 1; e.op(x as i32); continue; }
        e.i += 1;
        if t == 0 { code = Some(x as i32); continue; }
        let Some(c) = code.take() else { continue };
        match t { 1 => e.o.g(c, P::R(x)), 2 => e.o.g(c, P::I(x)), _ => { let s = e.text(x as usize); e.o.g(c, P::W(s)) } }
    }
}

impl<'a, S: Sink> Ex<'a, S> {
    fn text(&self, j: usize) -> &'a [u16] { if j + 1 < self.off.len() { &self.s16[self.off[j]..self.off[j + 1]] } else { &[] } }
    fn n(&mut self) -> f64 { let x = self.v.get(self.i).copied().unwrap_or(0.0); self.i += 1; x }
    /// Số lượng phần tử: không vượt quá phần băng còn lại
    fn cnt(&mut self) -> usize { let x = self.n(); (x.max(0.0) as usize).min(self.v.len().saturating_sub(self.i)) }
    fn bits(&mut self) -> u32 { self.n() as u32 }
    fn s(&mut self) -> &'a [u16] { let j = self.n() as usize; self.text(j) }
    fn r(&mut self, c: i32, x: f64) { self.o.g(c, P::R(x)); }
    fn w(&mut self, c: i32, x: f64) { self.o.g(c, P::I(round(x))); }
    fn a(&mut self, c: i32, x: &str) { self.o.g(c, P::A(x)); }
    fn sub(&mut self, x: &str) { self.o.g(100, P::A(x)); }
    fn p3(&mut self, c: i32, x: f64, y: f64, z: f64) { self.r(c, x); self.r(c + 10, y); self.r(c + 20, if z.is_nan() { 0.0 } else { z }); }

    /// Số màu AutoCAD gần nhất với màu thật
    fn aci(&mut self, rgb: f64) -> f64 {
        let n = i32of(rgb) as u32 & 0xff_ffff;
        if let Some(&b) = self.near.get(&n) { return b as f64; }
        let d1 = |a: i64, s: u32| { let d = (n as i64 >> s & 255) - (a >> s & 255); d * d };
        let (mut best, mut bd) = (7usize, i64::MAX);
        for i in 1..self.pal.len().min(256) { let m = self.pal[i]; let d = d1(m, 16) + d1(m, 8) + d1(m, 0); if d < bd { bd = d; best = i; } }
        self.near.insert(n, best as u8); best as f64
    }
    /// Pháp tuyến đang chờ (O_OCS)
    fn nrm(&mut self) { if let Some(q) = self.ocs.take() { self.p3(210, q[0], q[1], q[2]); } }
    /// Phần 67 / 8 ở cuối SEQEND và phần đầu chung
    fn paper(&mut self, on: bool) { if on { self.w(67, 1.0); } }

    fn op(&mut self, op: i32) {
        match op {
            O_HEAD => self.head(),
            O_LINE => { let (x, y, z) = (self.n(), self.n(), self.n()); let (a, b, c) = (self.n(), self.n(), self.n()); self.sub("AcDbLine"); self.p3(10, x, y, z); self.p3(11, a, b, c); }
            O_CIRCLE => { let (x, y, z, r) = (self.n(), self.n(), self.n(), self.n()); self.sub("AcDbCircle"); self.p3(10, x, y, z); self.r(40, r); }
            O_ARC => {
                let (x, y, z, r) = (self.n(), self.n(), self.n(), self.n()); let (a, b) = (self.n(), self.n());
                self.sub("AcDbCircle"); self.p3(10, x, y, z); self.r(40, r); self.sub("AcDbArc"); self.r(50, deg(norm_ang(a))); self.r(51, deg(norm_ang(b)));
            }
            O_LWPOLY => self.lwpoly(),
            O_POINT => { let (x, y, z) = (self.n(), self.n(), self.n()); self.sub("AcDbPoint"); self.p3(10, x, y, z); }
            O_ELLIPSE => {
                let (x, y, z, a, b, q, t1, t2) = (self.n(), self.n(), self.n(), self.n(), self.n(), self.n(), self.n(), self.n());
                let full = sweep(t1, t2) >= TAU - 1e-9;
                self.sub("AcDbEllipse"); self.p3(10, x, y, z); self.p3(11, a, b, 0.0); self.p3(210, 0.0, 0.0, 1.0); self.r(40, q);
                let u = if full { 0.0 } else { norm_ang(t1) }; let mut w = if full { TAU } else { norm_ang(t2) }; if !full && w <= u { w += TAU; }
                self.r(41, u); self.r(42, w);
            }
            O_SPLINE => self.spline(),
            O_SOLID => { let z = self.n(); self.sub("AcDbTrace"); for c in 10..14 { let (x, y) = (self.n(), self.n()); self.p3(c, x, y, z); } }
            O_TEXT => self.line_text(),
            O_TEXTAT => { let (x, y) = (self.n(), self.n()); self.at = Some((x, y)); } // điểm chèn của chữ có căn lề kế tiếp (DWG)
            O_OCS => { let mut q = [0.0; 6]; for x in q.iter_mut() { *x = self.n(); } self.ocs = Some(q); } // pháp tuyến, hướng X (WCS) của chữ, đa tuyến, khối kế tiếp nằm trên mặt phẳng nghiêng
            O_MTEXT => self.mtext(),
            O_LOOPS => self.loops(),
            O_PATTERN => self.pattern(),
            O_INSERT => {
                let atts = self.n() != 0.0; let name = self.s(); let (x, y, z, sx, sy, sz, rot) = (self.n(), self.n(), self.n(), self.n(), self.n(), self.n(), self.n());
                self.sub("AcDbBlockReference"); if atts { self.w(66, 1.0); } self.o.g(2, P::W(name)); self.p3(10, x, y, z);
                self.r(41, sx); self.r(42, sy); self.r(43, sz); self.r(50, deg(rot)); self.nrm();
            }
            O_SEQEND => { let h = self.n(); let own = self.s(); let pp = self.n() != 0.0; let lay = self.s(); self.a(0, "SEQEND"); self.o.g(5, P::H(h)); self.o.g(330, P::W(own)); self.sub("AcDbEntity"); self.paper(pp); self.o.g(8, P::W(lay)); }
            O_XDATA => { let s = self.s(); self.a(1001, "CADIQQ"); let mut i = 0; while i < s.len() { let e = cut(s, i, 80); self.o.g(1000, P::W(&s[i..e])); i = e; } }
            O_HOLD => { for _ in 0..self.cnt() { let c = self.n() as i32; if self.k.get(self.i) == Some(&3) { let s = self.s(); self.o.hold(c, 0.0, Some(s)); } else { let x = self.n(); self.o.hold(c, x, None); } } }
            O_ACI => { let c = self.n() as i32; let sg = self.n(); let rgb = self.n(); let b = self.aci(rgb); self.w(c, sg * b); }
            O_PALETTE => { let n = self.cnt(); self.pal = (0..n).map(|_| i32of(self.n())).collect(); }
            O_LW => { let c = self.n() as i32; let v = self.n(); self.w(c, lw_code(v)); }
            O_TR => { let c = self.n() as i32; let v = self.n(); self.w(c, tr_code(v)); }
            O_FORM => {
                let j = self.n() as u32; let f = match self.forms.get(&j) { Some(f) => f.clone(), None => { let f = std::rc::Rc::new(forms::parse(&String::from_utf16_lossy(self.text(j as usize)))); self.forms.insert(j, f.clone()); f } };
                self.form(&f);
            }
            O_DIM => self.dim(),
            O_DIMGEO => self.dim_geo(),
            O_DIMXD => self.dim_xd(),
            O_MLTEXT => { let t = self.s(); self.long_text(t, false); }
            _ => {}
        }
    }

    /// Phần đầu chung của mọi đối tượng: loại, handle, chủ, layer, nét, màu, bề dày, trong suốt, tỉ lệ nét
    fn head(&mut self) {
        let f = self.bits(); let ty = self.s(); let h = self.n();
        self.o.g(0, P::W(ty)); self.o.g(5, P::H(h));
        if f & 4 != 0 { self.a(102, "{ACAD_REACTORS"); for _ in 0..self.cnt() { let s = self.s(); self.o.g(330, P::W(s)); } self.a(102, "}"); }
        if f & 8 != 0 { self.a(102, "{ACAD_XDICTIONARY"); let s = self.s(); self.o.g(360, P::W(s)); self.a(102, "}"); }
        let own = self.s(); let lay = self.s(); self.o.g(330, P::W(own)); self.sub("AcDbEntity"); self.paper(f & 1 != 0); self.o.g(8, P::W(lay));
        if f & 16 != 0 { let s = self.s(); self.o.g(6, P::W(s)); }
        if f & 32 != 0 { let c = self.n(); self.w(62, c); }
        if f & 64 != 0 { let c = self.n(); let b = self.aci(c); self.w(62, b); self.w(420, c); }
        if f & 128 != 0 { let l = self.n(); let c = if l == -2.0 { -2.0 } else { lw_code(l) }; self.w(370, c); }
        if f & 256 != 0 { let t = self.n(); self.w(440, tr_code(t)); }
        if f & 1024 != 0 { self.w(440, 16777216.0); } // theo khối
        if f & 512 != 0 { let s = self.n(); self.r(48, s); }
        if f & 2048 != 0 { self.w(380, 1.0); } if f & 4096 != 0 { let s = self.s(); self.o.g(390, P::W(s)); } // kiểu nét in theo tên: theo khối, riêng
        if f & 8192 != 0 { let s = self.s(); self.o.g(347, P::W(s)); } // vật liệu
        if f & 2 != 0 { self.w(60, 1.0); }
    }

    /// Một giá trị, số hay chữ theo loại đã gửi
    fn val(&mut self, c: i32) { if self.k.get(self.i) == Some(&3) { let s = self.s(); self.o.g(c, P::W(s)); } else { let x = self.n(); self.r(c, x); } }
    /// Điền các giá trị trên băng vào khuôn (forms.rs)
    fn form(&mut self, f: &[T]) {
        for t in f { match *t {
            T::Lit(c, s) => self.a(c, s), T::Int(c, x) => self.w(c, x), T::Real(c, x) => self.r(c, x),
            T::V(c) => self.val(c), T::I(c) => { let x = if self.k.get(self.i) == Some(&3) { self.i += 1; f64::NAN } else { self.n() }; self.w(c, x); }
            T::Deg(c) => { let x = self.n(); self.r(c, deg(x)); }
            T::P2(c) => { let (x, y) = (self.n(), self.n()); self.p3(c, x, y, 0.0); }
            T::P3(c) => { let (x, y, z) = (self.n(), self.n(), self.n()); self.p3(c, x, y, z); }
            T::D(c) => { let (x, y) = (self.n(), self.n()); self.r(c, x); self.r(c + 10, y); }
            T::Own => { let s = self.s(); self.a(102, "{ACAD_REACTORS"); self.o.g(330, P::W(s)); self.a(102, "}"); self.o.g(330, P::W(s)); }
            T::Pairs => for _ in 0..self.cnt() { let c = self.n() as i32; if self.k.get(self.i) == Some(&1) && forms::is_int(c) { let x = self.n(); self.w(c, x); } else { self.val(c); } },
            T::Loop(ref l) => for _ in 0..self.cnt() { self.form(l); },
        } }
    }

    /// DIMENSION sau phần đầu chung. Dạng (0 thẳng, 1 nghiêng, 2 góc, 3 đường kính, 4 bán kính, khác: chỉ có tên khối), khối *D, z;
    /// rồi cờ cộng thêm của mã 70, trị đo, chữ thay thế, kiểu, tâm chữ, và số liệu riêng của từng dạng
    fn dim(&mut self) {
        let kind = self.n() as i32; let bn = self.s(); let z = self.n();
        self.sub("AcDbDimension"); self.w(280, 0.0); self.o.g(2, P::W(bn)); if !(0..=4).contains(&kind) { return; }
        let u = self.n(); let val = self.n(); let txt = self.s(); let sty = self.s(); let ta = self.n(); let (tx, ty) = (self.n(), self.n());
        let base = |e: &mut Self, x: f64, y: f64| {
            e.p3(10, x, y, z); e.p3(11, tx, ty, z); e.w(70, kind as f64 + 32.0 + u); e.w(71, 5.0); e.r(42, val); e.o.g(1, P::W(txt)); if ta != 0.0 { e.r(53, deg(ta)); } e.o.g(3, P::W(sty));
        };
        let polar = |c: (f64, f64), a: f64, r: f64| (c.0 + m::cos(a) * r, c.1 + m::sin(a) * r);
        match kind {
            0 | 1 => { // điểm trên đường kích thước, hai chân đường gióng, góc xoay
                let (dx, dy, ax, ay, bx, by, rot, ob) = (self.n(), self.n(), self.n(), self.n(), self.n(), self.n(), self.n(), self.n());
                base(self, dx, dy); self.sub("AcDbAlignedDimension"); self.p3(13, ax, ay, z); self.p3(14, bx, by, z); if ob != 0.0 { self.r(52, deg(ob)); }
                if kind == 0 { self.r(50, deg(rot)); self.sub("AcDbRotatedDimension"); }
            }
            2 => { // tâm, bán kính, góc đầu, góc cuối, có điểm riêng của từng cạnh không, hai điểm ấy
                let c = (self.n(), self.n()); let (r, a1, a2) = (self.n(), self.n(), self.n()); let f = self.bits(); let (q1, q2) = ((self.n(), self.n()), (self.n(), self.n()));
                let q1 = if f & 1 != 0 { q1 } else { polar(c, a1, r) }; let q2 = if f & 2 != 0 { q2 } else { polar(c, a2, r) }; let q = polar(c, a1 + sweep(a1, a2) / 2.0, r);
                base(self, q2.0, q2.1); self.sub("AcDb2LineAngularDimension"); self.p3(13, c.0, c.1, z); self.p3(14, q1.0, q1.1, z); self.p3(15, c.0, c.1, z); self.p3(16, q.0, q.1, z);
            }
            _ => { // tâm, bán kính, điểm đặt chữ, độ dài đường dẫn
                let c = (self.n(), self.n()); let r = self.n(); let (x, y, l) = (self.n(), self.n(), self.n()); let a = m::atan2(y - c.1, x - c.0); let p = polar(c, a, r);
                if kind == 4 { base(self, c.0, c.1); self.sub("AcDbRadialDimension"); } else { let q = polar(c, a + PI, r); base(self, q.0, q.1); self.sub("AcDbDiametricDimension"); }
                self.p3(15, p.0, p.1, z); self.r(40, l);
            }
        }
    }

    /// Nét của khối *D (một nhóm cùng màu): cờ như O_HEAD (chỉ 32, 64, 128, 256, 1024), handle đầu, chủ, layer, [màu số] [màu thật] [bề dày] [trong suốt];
    /// số đoạn, số cung, số mũi tên; đoạn (x y x y), cung (x y r a1 a2), mũi tên (0 + ba đỉnh, hoặc 1 + tâm, bán kính của chấm tròn). Handle tăng dần theo từng đối tượng
    fn dim_geo(&mut self) {
        let f = self.bits(); let mut h = self.n(); let own = self.s(); let lay = self.s();
        let ci = if f & 32 != 0 { Some(self.n()) } else { None };
        let hex = if f & 64 != 0 { let c = self.n(); Some((self.aci(c), c)) } else { None };
        let lw = if f & 128 != 0 { let l = self.n(); Some(if l == -2.0 { -2.0 } else { lw_code(l) }) } else { None };
        let tr = if f & 256 != 0 { Some(tr_code(self.n())) } else { None }; let ps = if f & 4096 != 0 { Some(self.s()) } else { None }; let mt = if f & 8192 != 0 { Some(self.s()) } else { None };
        let (nl, na, nh) = (self.cnt(), self.cnt(), self.cnt());
        let mut head = |e: &mut Self, ty: &str, sub: &str| {
            e.a(0, ty); e.o.g(5, P::H(h)); h += 1.0; e.o.g(330, P::W(own)); e.sub("AcDbEntity"); e.o.g(8, P::W(lay));
            if let Some(c) = ci { e.w(62, c); } if let Some((b, c)) = hex { e.w(62, b); e.w(420, c); }
            if let Some(l) = lw { e.w(370, l); } if let Some(t) = tr { e.w(440, t); } if f & 1024 != 0 { e.w(440, 16777216.0); } if f & 2048 != 0 { e.w(380, 1.0); } if let Some(s) = ps { e.o.g(390, P::W(s)); } if let Some(s) = mt { e.o.g(347, P::W(s)); }
            e.sub(sub);
        };
        for _ in 0..nl { let (a, b, c, d) = (self.n(), self.n(), self.n(), self.n()); head(self, "LINE", "AcDbLine"); self.p3(10, a, b, 0.0); self.p3(11, c, d, 0.0); }
        for _ in 0..na {
            let (x, y, r, a, b) = (self.n(), self.n(), self.n(), self.n(), self.n()); head(self, "ARC", "AcDbCircle");
            self.p3(10, x, y, 0.0); self.r(40, r); self.sub("AcDbArc"); self.r(50, deg(norm_ang(a))); self.r(51, deg(norm_ang(b)));
        }
        for _ in 0..nh {
            if self.n() == 0.0 {
                let p = [(self.n(), self.n()), (self.n(), self.n()), (self.n(), self.n())]; head(self, "SOLID", "AcDbTrace");
                for (c, i) in [(10, 0), (11, 1), (12, 2), (13, 2)] { self.p3(c, p[i].0, p[i].1, 0.0); }
            } else { // chấm tròn: đa giác 16 cạnh chia thành 7 hình bốn cạnh (dotSolids trong js/entities.js)
                let (x, y, r) = (self.n(), self.n(), self.n()); let v: [(f64, f64); 16] = std::array::from_fn(|i| { let a = (i * 2) as f64 * PI / 16.0; (x + m::cos(a) * r, y + m::sin(a) * r) });
                for i in 0..7 { head(self, "SOLID", "AcDbTrace"); for (c, j) in [(10, i), (11, i + 1), (12, 15 - i), (13, 14 - i)] { self.p3(c, v[j].0, v[j].1, 0.0); } }
            }
        }
    }

    /// Biến ghi đè riêng của kích thước (XDATA ACAD "DSTYLE"): số biến; mỗi biến: mã, mã XDATA, loại (0 số nguyên, 1 số thực, 2 chữ), giá trị. Ghi theo thứ tự mã
    fn dim_xd(&mut self) {
        let n = self.cnt(); let mut l: Vec<(f64, i32, i32, f64)> = (0..n).map(|_| (self.n(), self.n() as i32, self.n() as i32, self.n())).collect(); if l.is_empty() { return; }
        l.sort_by(|a, b| a.0.total_cmp(&b.0));
        self.a(1001, "ACAD"); self.a(1000, "DSTYLE"); self.a(1002, "{");
        for (c, g, t, x) in l { self.w(1070, c); match t { 0 => self.w(g, x), 1 => self.r(g, x), _ => { let s = self.text(x as usize); self.o.g(g, P::W(s)); } } }
        self.a(1002, "}");
    }

    /// Cờ (1 kín, 2 nét liền qua đỉnh, 4 có bề rộng, 8 có cung, 16 có mã đỉnh), cao độ, số đỉnh, từng đỉnh: x y [sw ew] [b] [mã]
    fn lwpoly(&mut self) {
        let f = self.bits(); let z = self.n(); let n = self.cnt(); let (wd, bg, id) = (f & 4 != 0, f & 8 != 0, f & 16 != 0);
        let st = 2 + if wd { 2 } else { 0 } + bg as usize + id as usize;
        let pos = |x: f64| if x > 0.0 { x } else { 0.0 };
        // bề rộng chung của mọi cạnh; có cạnh khác nhau thì ghi riêng từng cạnh
        let gw = if !wd { Some(0.0) } else {
            let m = if f & 1 != 0 { n } else { n.saturating_sub(1) }; let mut g: Option<f64> = None; let mut same = true;
            for i in 0..m {
                let at = self.i + i * st + 2; let (a, b) = (pos(self.v.get(at).copied().unwrap_or(0.0)), pos(self.v.get(at + 1).copied().unwrap_or(0.0)));
                if a != b || g.is_some_and(|q| q != a) { same = false; break; } g = Some(a);
            }
            if same { Some(g.unwrap_or(0.0)) } else { None }
        };
        self.sub("AcDbPolyline"); self.w(90, n as f64); self.w(70, ((f & 1) | if f & 2 != 0 { 128 } else { 0 }) as f64);
        if let Some(g) = gw { self.r(43, g); } if z != 0.0 { self.r(38, z); }
        for _ in 0..n {
            let (x, y) = (self.n(), self.n()); self.r(10, x); self.r(20, y);
            if wd { let (a, b) = (self.n(), self.n()); if gw.is_none() { self.r(40, pos(a)); self.r(41, pos(b)); } }
            if bg { let b = self.n(); if b != 0.0 && !b.is_nan() { self.r(42, b); } }
            if id { let q = self.n(); self.w(91, q); }
        }
        self.nrm();
    }

    /// Cờ (1 nghiêng theo Z, 2 kín, 4 có trọng số, 8 có điểm đi qua, 16 tiếp tuyến đầu, 32 tiếp tuyến cuối, 64 có cao độ), bậc, kiểu tham số,
    /// số nút, số điểm điều khiển, số điểm đi qua; rồi nút, điểm điều khiển (x y [z]), trọng số, điểm đi qua (x y [z]), tiếp tuyến
    fn spline(&mut self) {
        let f = self.bits(); let dg = self.n(); let kp = self.n() as usize; let (nk, nc, nf) = (self.cnt(), self.cnt(), self.cnt()); let (tilt, z3, ff) = (f & 1 != 0, f & 64 != 0, f & 8 != 0);
        self.sub("AcDbSpline"); if !tilt { self.p3(210, 0.0, 0.0, 1.0); }
        let fl = if tilt { 0 } else { 8 } | if f & 4 != 0 { 4 } else { 0 } | if f & 2 != 0 { 1 } else { 0 } | if ff { 1024 | [32, 64, 128][kp.min(2)] } else { 0 };
        self.w(70, fl as f64); self.w(71, dg); self.w(72, nk as f64); self.w(73, nc as f64); self.w(74, if ff { nf as f64 } else { 0.0 });
        self.r(42, if ff { 1e-9 } else { 1e-10 }); self.r(43, 1e-10);
        // các mảng nằm sau trong băng: lấy vị trí rồi ghi theo thứ tự của AutoCAD (tiếp tuyến trước nút)
        let st = if z3 { 3 } else { 2 }; let k0 = self.i; let c0 = k0 + nk; let w0 = c0 + nc * st; let f0 = w0 + if f & 4 != 0 { nc } else { 0 }; let t0 = f0 + nf * st;
        if ff {
            self.r(44, 1e-10); self.i = t0;
            for (b, c) in [(16, 12), (32, 13)] { if f & b != 0 { let (x, y) = (self.n(), self.n()); self.p3(c, x, y, 0.0); } }
        }
        let end = self.i.max(t0);
        self.i = k0; for _ in 0..nk { let x = self.n(); self.r(40, x); }
        if f & 4 != 0 { self.i = w0; for _ in 0..nc { let x = self.n(); self.r(41, x); } }
        for (at, c, n) in [(c0, 10, nc), (f0, 11, nf)] { self.i = at; for _ in 0..n { let (x, y) = (self.n(), self.n()); let z = if z3 { self.n() } else { 0.0 }; self.p3(c, x, y, z); } }
        self.i = end;
    }

    /// Chữ một dòng. Loại (0 TEXT, 1 ATTDEF, 2 ATTRIB), điểm, z, cao, góc, hệ số rộng, nghiêng, căn ngang, căn dọc, cờ (1 soi gương, 2 lộn ngược, cờ của kiểu chữ × 4), kiểu, chữ;
    /// ATTDEF thêm lời nhắc; ATTDEF / ATTRIB thêm tên và cờ 70
    fn line_text(&mut self) {
        let kind = self.n() as i32; let (x, y, z, h) = (self.n(), self.n(), self.n(), self.n()); let (rot, wf, ob) = (self.n(), self.n(), self.n()); let (ha, va) = (self.n(), self.n());
        let gf = self.bits(); let sty = self.s(); let txt = self.s(); let on = |x: f64| x != 0.0 && !x.is_nan();
        // cờ 71: soi gương ngang (2), lộn ngược (4). Lộn ngược = soi gương ngang + quay 180°; kiểu chữ có sẵn cờ nào thì chọn cách ghi giữ được cờ ấy
        let (b, sg) = (gf & 1 != 0, gf >> 2); let of = |u: bool| if u { 4 } else { 0 } | if b != u { 2 } else { 0 };
        let mut u = gf & 2 != 0; if of(u) | sg != of(u) && of(!u) | sg == of(!u) { u = !u; }
        let rot = if u { norm_ang(rot + PI) } else { rot };
        let (ix, iy) = self.at.take().unwrap_or((x, y)); self.sub("AcDbText"); self.p3(10, ix, iy, z); self.r(40, h); self.o.g(1, P::C(txt));
        if on(rot) { self.r(50, deg(rot)); } if on(wf) && wf != 1.0 { self.r(41, wf); } if on(ob) { self.r(51, if ob < 0.0 { ob + 360.0 } else { ob }); }
        self.o.g(7, P::W(sty)); if of(u) != 0 { self.w(71, of(u) as f64); }
        if ha != 0.0 { self.w(72, ha); } if ha != 0.0 || va != 0.0 { self.p3(11, x, y, z); } self.nrm();
        if kind == 0 { self.sub("AcDbText"); if va != 0.0 { self.w(73, va); } return; }
        self.sub(if kind == 1 { "AcDbAttributeDefinition" } else { "AcDbAttribute" }); self.w(280, 0.0);
        if kind == 1 { let s = self.s(); self.o.g(3, P::C(s)); }
        let tag = self.s(); let fl = self.n(); self.o.g(2, P::C(tag)); self.w(70, fl); if va != 0.0 { self.w(74, va); } self.w(280, 0.0);
    }

    /// Chữ dài: các đoạn mã 3 tối đa 250 ký tự, đoạn cuối mã 1. nat: đã ở dạng MTEXT; không thì xuống dòng thành \P
    fn long_text(&mut self, txt: &[u16], nat: bool) {
        let own: Vec<u16>; let t: &[u16] = if nat { txt } else {
            let mut q = Vec::with_capacity(txt.len() + 16); for &c in txt { if c == 10 { q.push(b'\\' as u16); q.push(b'P' as u16); } else { q.push(if c < 32 { 32 } else { c }); } } own = q; &own
        };
        let mut i = 0; while t.len() - i > 250 { let e = cut(t, i, 250); self.o.g(3, P::W(&t[i..e])); i = e; } self.o.g(1, P::W(&t[i..]));
    }

    /// Cờ (1 giữ định dạng MTEXT, 2 soi gương), điểm, z, cao, rộng, cao khung, căn ngang, căn dọc, góc, hướng, kiểu giãn dòng, hệ số giãn, kiểu chữ, chữ.
    /// Không có cờ 1: chữ nhiều dòng của CADIQQ (xuống dòng bằng \n)
    fn mtext(&mut self) {
        let f = self.bits(); let (x, y, z, h, wd, rh) = (self.n(), self.n(), self.n(), self.n(), self.n(), self.n()); let (ha, va, rot) = (self.n(), self.n(), self.n());
        let (dir, ls, lsf) = (self.n(), self.n(), self.n()); let sty = self.s(); let txt = self.s(); let (nat, back) = (f & 1 != 0, f & 2 != 0);
        if let Some(q) = self.ocs.take() {
            let row = if va == 3.0 { 0.0 } else if va == 2.0 { 1.0 } else { 2.0 }; self.sub("AcDbMText"); self.p3(10, x, y, z); self.r(40, h); self.r(41, wd); if rh != 0.0 { self.r(46, rh); }
            self.w(71, row * 3.0 + ha.min(2.0) + 1.0); self.w(72, dir); self.long_text(txt, nat); self.o.g(7, P::W(sty)); self.p3(210, q[0], q[1], q[2]); self.p3(11, q[3], q[4], q[5]); if nat { self.w(73, ls); self.r(44, lsf); } return;
        }
        let row = if va == 3.0 { 0.0 } else if va == 2.0 { 1.0 } else { 2.0 }; let bw = if back { -1.0 } else { 1.0 }; let (dx, dy) = (bw * m::cos(rot), bw * m::sin(rot));
        self.sub("AcDbMText"); self.p3(10, x, y, z); self.r(40, h); self.r(41, wd); if rh != 0.0 { self.r(46, rh); }
        self.w(71, row * 3.0 + ha.min(2.0) + 1.0); self.w(72, dir);
        self.long_text(txt, nat);
        if nat { self.o.g(7, P::W(sty)); if back { self.p3(210, 0.0, 0.0, -1.0); } self.p3(11, dx, dy, 0.0); self.w(73, ls); self.r(44, lsf); }
        else { self.p3(11, dx, dy, 0.0); self.o.g(7, P::W(sty)); if back { self.p3(210, 0.0, 0.0, -1.0); } }
    }

    /// Các vòng biên của HATCH. Số vòng; mỗi vòng: cờ vai trò, dạng (0 đa tuyến, 1 cạnh), số đối tượng nguồn, số đỉnh, handle nguồn, đỉnh (x y b)
    fn loops(&mut self) {
        for _ in 0..self.cnt() {
            let ext = self.n() as i64; let edges = self.n() != 0.0; let ns = self.cnt(); let n = self.cnt(); let src: Vec<&'a [u16]> = (0..ns).map(|_| self.s()).collect();
            let at = self.i; self.i += n * 3; let v = self.v; let pt = |i: usize| { let j = at + (i % n) * 3; let q = |k: usize| v.get(j + k).copied().unwrap_or(0.0); (q(0), q(1), if q(2).is_nan() { 0.0 } else { q(2) }) };
            if !edges {
                let bg = (0..n).any(|i| pt(i).2 != 0.0);
                self.w(92, (ext | 2 | if ns > 0 { 4 } else { 0 }) as f64); self.w(72, bg as i32 as f64); self.w(73, 1.0); self.w(93, n as f64);
                for i in 0..n { let (x, y, b) = pt(i); self.r(10, x); self.r(20, y); if bg { self.r(42, b); } }
            } else {
                let keep: Vec<usize> = (0..n).filter(|&i| { let (p, q) = (pt(i), pt(i + 1)); !((p.0 - q.0).abs() <= 1e-12 && (p.1 - q.1).abs() <= 1e-12) }).collect();
                self.w(92, (ext | 4) as f64); self.w(93, keep.len() as f64);
                for i in keep {
                    let (p, q) = (pt(i), pt(i + 1)); let b = p.2;
                    if b.abs() < 1e-12 { self.w(72, 1.0); self.r(10, p.0); self.r(20, p.1); self.r(11, q.0); self.r(21, q.1); continue; }
                    let (cx, cy, r, a1, a2) = bulge_arc(p, q, b); let sw = deg(sweep(a1, a2)); let nrm = |d: f64| ((d % 360.0) + 360.0) % 360.0;
                    let s = if b > 0.0 { nrm(deg(a1)) } else { nrm(-deg(a2)) }; // cung ngược: đi từ a2 về a1 theo chiều kim đồng hồ, góc âm như AutoCAD
                    self.w(72, 2.0); self.r(10, cx); self.r(20, cy); self.r(40, r); self.r(50, s); self.r(51, s + sw); self.w(73, if b > 0.0 { 1.0 } else { 0.0 });
                }
            }
            self.w(97, ns as f64); for s in src { self.o.g(330, P::W(s)); }
        }
    }

    /// Họ đường của mẫu tô: tỉ lệ, góc, gốc x y, hai chiều (User defined), số họ; mỗi họ: số phần tử, góc (độ), gốc x y, bước dọc, bước ngang, các đoạn nét
    fn pattern(&mut self) {
        let (s, a, ox, oy) = (self.n(), self.n(), self.n(), self.n()); let dbl = self.n(); let nf = self.cnt();
        self.r(52, deg(a)); self.r(41, s); self.w(77, dbl); self.w(78, nf as f64); let (sa, ca) = (m::sin(a), m::cos(a));
        for _ in 0..nf {
            let l = self.cnt(); let end = self.i + l; let f: Vec<f64> = (0..l.max(5)).map(|i| if i < l { self.v.get(self.i + i).copied().unwrap_or(0.0) } else { f64::NAN }).collect(); self.i = end;
            let g = f[0] * PI / 180.0 + a; let (ux, uy) = (m::cos(g), m::sin(g)); let (nx, ny) = (-uy, ux); let (px, py) = (f[1] * s, f[2] * s);
            self.r(53, deg(g)); self.r(43, ox + (px * ca - py * sa)); self.r(44, oy + (px * sa + py * ca));
            self.r(45, ux * (f[3] * s) + nx * (f[4] * s)); self.r(46, uy * (f[3] * s) + ny * (f[4] * s));
            self.w(79, l.saturating_sub(5) as f64); for d in f.iter().skip(5) { self.r(49, d * s); }
        }
    }
}

/// Điểm cắt một đoạn tối đa n ký tự kể từ i, không cắt giữa một cặp UTF-16
fn cut(s: &[u16], i: usize, n: usize) -> usize { let mut e = (i + n).min(s.len()); if e < s.len() && e > i + 1 && (0xD800..0xDC00).contains(&s[e - 1]) { e -= 1; } e }

/// Độ cong của đoạn → cung (tâm, bán kính, góc đầu, góc cuối ngược chiều kim đồng hồ), như G.bulgeArc
fn bulge_arc(p: (f64, f64, f64), q: (f64, f64, f64), b: f64) -> (f64, f64, f64, f64, f64) {
    let d = m::hypot(q.0 - p.0, q.1 - p.1); let s = d / 2.0; let (mx, my) = ((p.0 + q.0) / 2.0, (p.1 + q.1) / 2.0);
    let (dx, dy) = (q.0 - p.0, q.1 - p.1); let (nx, ny) = (-dy, dx); let l = m::hypot(nx, ny); let (nx, ny) = if l < 1e-9 { (0.0, 0.0) } else { (nx / l, ny / l) };
    let off = s * (1.0 - b * b) / (2.0 * b); let (cx, cy) = (mx + nx * off, my + ny * off); let r = s * (1.0 + b * b) / (2.0 * b.abs());
    let (a, e) = (m::atan2(p.1 - cy, p.0 - cx), m::atan2(q.1 - cy, q.0 - cx));
    if b < 0.0 { (cx, cy, r, e, a) } else { (cx, cy, r, a, e) }
}
