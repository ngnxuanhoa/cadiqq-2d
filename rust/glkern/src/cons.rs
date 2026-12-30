//! Bộ giải ràng buộc hình học và kích thước (js/constraint.js): dựng hệ phương trình, đạo hàm, khử LDLᵀ, lặp Newton bước nhỏ nhất và các chiến lược giữ hình như AutoCAD.
//! Cùng thứ tự phép tính với bản JS cũ (backup/js/cons-num.js) → trùng từng bit.
//!
//! Vùng nhập: việc; bảng đối tượng, bảng hình trong tham chiếu khối, bảng ràng buộc (xem `Prob::read`); phần riêng của từng việc (xem `go`).
//! Biến chuẩn hoá: toạ độ trừ tâm, chia nửa cỡ hình; góc và tham số giữ nguyên.
use crate::geo::*;
use crate::hat::Rd;
use crate::spl::Sp;
use std::cell::Cell;
use std::collections::HashMap;
use std::f64::consts::PI;

type V2 = [f64; 2];
type Row = Vec<(usize, f64)>;
fn jmax(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) } }
fn jmin(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) } }
fn jround(x: f64) -> f64 { let r = x.floor(); if x - r >= 0.5 { r + 1.0 } else { r } }
fn or(x: f64, y: f64) -> f64 { if x == 0.0 || x.is_nan() { y } else { x } }
fn nz(x: f64) -> bool { !(x == 0.0 || x.is_nan()) }

/* ---------- Dữ liệu ---------- */
#[derive(Clone, Copy, PartialEq)] enum T { Line, Circle, Arc, Pline, Ell, Spl, Text, Ins }
struct Ent { t: T, v: Vec<f64>, r: Vec<f64>, closed: bool, arc: bool, tl: f64, lock: bool, deg: usize, k: Vec<f64>, w: Vec<f64> }
/// Phần của đối tượng: e đối tượng, k hình trong tham chiếu khối (-1: không), s chữ đầu, i số thứ tự (-1: không), z đầu a / b của cạnh
#[derive(Clone, Copy, PartialEq, Eq, Hash)] struct Ref { e: usize, k: i32, s: u8, i: i32, z: u8 }
#[derive(Clone, Copy, PartialEq)] enum K { Co, Pc, Col, Conc, Fix, Par, Per, Hor, Ver, Tan, Eq, Sym, Smo, Dh, Dv, Da, Dr, Dd, An }
const KS: [K; 19] = [K::Co, K::Pc, K::Col, K::Conc, K::Fix, K::Par, K::Per, K::Hor, K::Ver, K::Tan, K::Eq, K::Sym, K::Smo, K::Dh, K::Dv, K::Da, K::Dr, K::Dd, K::An];
#[derive(Clone)] struct Con { k: K, r: Vec<Ref>, a: f64, v: f64, s: f64, h: bool }
struct Prob { ents: Vec<Ent>, kids: Vec<Ent>, cons: Vec<Con> }
#[derive(Clone, Copy, PartialEq)] enum Kind { Pt, Line, Circ, Ell, Spl, Body }

impl Ent {
    fn read(r: &mut Rd) -> Ent {
        let t = [T::Line, T::Circle, T::Arc, T::Pline, T::Ell, T::Spl, T::Text, T::Ins][r.u().min(7)]; let list = |r: &mut Rd| { let n = r.u().min(r.v.len()); (0..n).map(|_| r.n()).collect::<Vec<f64>>() };
        let v = list(r); let q = list(r); Ent { t, r: if q.len() == v.len() { q } else { v.clone() }, v, closed: r.n() != 0.0, arc: r.n() != 0.0, tl: r.n(), lock: r.n() != 0.0, deg: r.u(), k: list(r), w: list(r) }
    }
    /// Loại biến thứ i: x y toạ độ, u v vectơ, l độ dài, a góc, t tham số elip
    fn lay(&self, i: usize) -> u8 { match self.t { T::Line | T::Pline | T::Spl => b"xy"[i & 1], T::Circle | T::Arc => b"xylaa"[i], T::Ell => b"xyuvltt"[i], T::Text | T::Ins => b"xya"[i] } }
    fn soft(&self, i: usize) -> bool { matches!(self.lay(i), b'l' | b'u' | b'v' | b't') }
}
impl Ref { fn part(&self) -> bool { matches!(self.s, b'a' | b'b' | b'm' | b'o' | b'i' | b'v' | b'k' | b'e') } fn cen(&self) -> Ref { Ref { s: b'o', i: -1, z: 0, ..*self } } }
impl Prob {
    fn read(r: &mut Rd) -> Prob {
        let n = r.u(); let ents = (0..n).map(|_| Ent::read(r)).collect(); let n = r.u(); let kids = (0..n).map(|_| Ent::read(r)).collect(); let n = r.u();
        let cons = (0..n).map(|_| { let k = KS[r.u().min(18)]; let m = r.u(); let q = (0..m).map(|_| Ref { e: r.u(), k: r.n() as i32, s: r.n() as u8, i: r.n() as i32, z: r.n() as u8 }).collect(); Con { k, r: q, a: or(r.n(), 0.0), v: r.n(), s: r.n(), h: r.n() != 0.0 } }).collect();
        Prob { ents, kids, cons }
    }
    fn real(&self, r: &Ref) -> &Ent { if r.k < 0 { &self.ents[r.e] } else { &self.kids[r.k as usize] } }
    fn kind(&self, r: &Ref) -> Kind {
        if r.part() { return Kind::Pt; } match self.real(r).t { T::Line | T::Text if r.s == b'c' => Kind::Line, T::Pline if r.s == b's' => Kind::Line, T::Circle | T::Arc => Kind::Circ, T::Ell => if r.s == b'c' { Kind::Ell } else { Kind::Line }, T::Spl => Kind::Spl, T::Ins => Kind::Body, _ => Kind::Pt }
    }
}

/* ---------- Biểu thức: số, vectơ, điểm, đường, elip, pháp tuyến, đầu nét ---------- */
#[derive(Clone, Copy)] enum Sc { X(usize), C(f64), A(f64, usize) }
#[derive(Clone, Copy)] enum Vc { X(usize), K(usize, V2) }
#[derive(Clone)] enum Pt { X(usize), K(usize, V2), Mid(Box<Pt>, Box<Pt>), Ell(Box<Ell>, Sc), Arc(Box<Pt>, Sc, Sc), Txt(Box<Pt>, Sc, f64), Ax(Box<Ell>, bool, f64), Cen(Box<Ell>), Refl(Box<Pt>, Box<Line>) }
#[derive(Clone)] struct Line { p: Pt, q: Pt }
#[derive(Clone)] struct Ell { c: Pt, u: Option<Vc>, b: Sc }
#[derive(Clone, Copy)] struct E6 { x: f64, y: f64, ux: f64, uy: f64, vx: f64, vy: f64 }
#[derive(Clone)] struct Crv { p: usize, k: Vec<f64>, w: Vec<f64>, c: Vec<Pt> }
enum Nrm { L(Line), C(Pt, Pt), E(Ell, Pt), S(Crv, bool) }
enum Tip { L(Line, f64), A(Sc, Sc, f64), E(Ell, Sc, f64), S(Crv, bool, f64) }

fn turn(b: usize, l: V2, x: &[f64]) -> V2 { let (c, n) = (cos(x[b + 2]), sin(x[b + 2])); [l[0] * c - l[1] * n, l[0] * n + l[1] * c] }
fn unit(u: f64, v: f64) -> V2 { let n = or(hypot(u, v), 1e-300); [u / n, v / n] }
impl Sc { fn at(&self, x: &[f64]) -> f64 { match *self { Sc::X(i) => x[i], Sc::C(v) => v, Sc::A(v, i) => v + x[i] } } fn vs(&self, o: &mut Vec<usize>) { match *self { Sc::X(i) | Sc::A(_, i) => o.push(i), _ => {} } } }
impl Vc { fn at(&self, x: &[f64]) -> V2 { match *self { Vc::X(i) => [x[i], x[i + 1]], Vc::K(b, l) => turn(b, l, x) } } fn vs(&self, o: &mut Vec<usize>) { match *self { Vc::X(i) => o.extend([i, i + 1]), Vc::K(b, _) => o.push(b + 2) } } }
impl Pt {
    fn at(&self, x: &[f64]) -> V2 {
        match self {
            Pt::X(i) => [x[*i], x[i + 1]],
            Pt::K(b, l) => { let z = turn(*b, *l, x); [x[*b] + z[0], x[b + 1] + z[1]] }
            Pt::Mid(p, q) => { let (a, b) = (p.at(x), q.at(x)); [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0] }
            Pt::Ell(e, t) => { let (q, a) = (e.at(x), t.at(x)); let (c, n) = (cos(a), sin(a)); [q.x + q.ux * c + q.vx * n, q.y + q.uy * c + q.vy * n] }
            Pt::Arc(c, r, a) => { let (c, z, q) = (c.at(x), a.at(x), r.at(x)); [c[0] + q * cos(z), c[1] + q * sin(z)] }
            Pt::Txt(p, a, l) => { let (p, t) = (p.at(x), a.at(x)); [p[0] + l * cos(t), p[1] + l * sin(t)] }
            Pt::Ax(e, minor, k) => { let z = e.at(x); if *minor { [z.x + k * z.vx, z.y + k * z.vy] } else { [z.x + k * z.ux, z.y + k * z.uy] } }
            Pt::Cen(e) => { let q = e.at(x); [q.x, q.y] }
            Pt::Refl(p, l) => { let (d, a) = (l.dir(x), l.p.at(x)); let p = p.at(x); let h = d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0]); [p[0] + 2.0 * h * d[1], p[1] - 2.0 * h * d[0]] }
        }
    }
    fn vs(&self, o: &mut Vec<usize>) { match self { Pt::X(i) => o.extend([*i, i + 1]), Pt::K(b, _) => o.extend([*b, b + 1, b + 2]), Pt::Mid(p, q) => { p.vs(o); q.vs(o); } Pt::Ell(e, t) => { e.vs(o); t.vs(o); } Pt::Arc(c, r, a) => { c.vs(o); r.vs(o); a.vs(o); } Pt::Txt(p, a, _) => { p.vs(o); a.vs(o); } Pt::Ax(e, ..) | Pt::Cen(e) => e.vs(o), Pt::Refl(p, l) => { p.vs(o); l.vs(o); } } }
}
impl Line {
    /// Phương đơn vị và độ dài
    fn dir(&self, x: &[f64]) -> [f64; 3] { let (a, b) = (self.p.at(x), self.q.at(x)); let (u, v) = (b[0] - a[0], b[1] - a[1]); let n = or(hypot(u, v), 1e-300); [u / n, v / n, n] }
    /// Khoảng cách có dấu của điểm tới đường
    fn off(&self, p: &Pt, x: &[f64]) -> f64 { let (d, a, p) = (self.dir(x), self.p.at(x), p.at(x)); d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0]) }
    fn vs(&self, o: &mut Vec<usize>) { self.p.vs(o); self.q.vs(o); }
}
impl Ell {
    fn at(&self, x: &[f64]) -> E6 { let (c, b) = (self.c.at(x), self.b.at(x)); match self.u { None => E6 { x: c[0], y: c[1], ux: b, uy: 0.0, vx: 0.0, vy: b }, Some(u) => { let u = u.at(x); let l = or(hypot(u[0], u[1]), 1e-300); let k = b / l; E6 { x: c[0], y: c[1], ux: u[0], uy: u[1], vx: -u[1] * k, vy: u[0] * k } } } }
    fn vs(&self, o: &mut Vec<usize>) { self.c.vs(o); if let Some(u) = &self.u { u.vs(o); } self.b.vs(o); }
}
impl Crv {
    fn vs(&self, o: &mut Vec<usize>) { for c in &self.c { c.vs(o); } }
    fn sp(&self, x: &[f64]) -> Sp { Sp::new(self.p, self.k.clone(), self.c.iter().map(|c| { let q = c.at(x); p(q[0], q[1]) }).collect(), if self.w.is_empty() { None } else { Some(self.w.clone()) }) }
    /// Đạo hàm bậc nhất, bậc hai của spline kẹp ở đầu hoặc cuối
    fn end(&self, x: &[f64], end: bool) -> (V2, V2) {
        let mut h: Vec<[f64; 3]> = self.c.iter().enumerate().map(|(i, c)| { let (q, z) = (c.at(x), if self.w.is_empty() { 1.0 } else { self.w[i] }); [q[0] * z, q[1] * z, z] }).collect(); let mut k = &self.k[..]; let at = |h: &[[f64; 3]]| if end { h[h.len() - 1] } else { h[0] }; let mut d = [at(&h), [0.0; 3], [0.0; 3]];
        for z in 1..=2 { if self.p + 1 < z + 1 { continue; } let q = self.p + 1 - z; h = (0..h.len() - 1).map(|i| { let g = k[i + q + 1] - k[i + 1]; let f = if g > 0.0 { q as f64 / g } else { 0.0 }; [0, 1, 2].map(|j| f * (h[i + 1][j] - h[i][j])) }).collect(); k = &k[1..k.len() - 1]; d[z] = at(&h); }
        let [a, b, z] = d; let o = [a[0] / a[2], a[1] / a[2]]; let d1 = [0, 1].map(|j| (b[j] - b[2] * o[j]) / a[2]); (d1, [0, 1].map(|j| (z[j] - 2.0 * b[2] * d1[j] - z[2] * o[j]) / a[2]))
    }
}
impl Nrm {
    fn at(&self, x: &[f64]) -> V2 {
        match self {
            Nrm::L(l) => { let d = l.dir(x); [-d[1], d[0]] }
            Nrm::C(c, t) => { let (q, c) = (t.at(x), c.at(x)); unit(q[0] - c[0], q[1] - c[1]) }
            Nrm::E(e, t) => { let (q, z) = (e.at(x), t.at(x)); let (dx, dy, a2, b2) = (z[0] - q.x, z[1] - q.y, q.ux * q.ux + q.uy * q.uy, q.vx * q.vx + q.vy * q.vy); let (u, v) = ((dx * q.ux + dy * q.uy) / (a2 * a2), (dx * q.vx + dy * q.vy) / (b2 * b2)); unit(u * q.ux + v * q.vx, u * q.uy + v * q.vy) }
            Nrm::S(s, e) => { let d = s.end(x, *e).0; unit(-d[1], d[0]) }
        }
    }
    fn vs(&self, o: &mut Vec<usize>) { match self { Nrm::L(l) => l.vs(o), Nrm::C(c, t) => { c.vs(o); t.vs(o); } Nrm::E(e, t) => { e.vs(o); t.vs(o); } Nrm::S(s, _) => s.vs(o) } }
}
impl Tip {
    /// Tiếp tuyến đơn vị hướng vào trong nét, độ cong theo chiều đó
    fn at(&self, x: &[f64]) -> [f64; 3] {
        let cur = |g: f64, d: V2, e: V2| { let n = or(hypot(d[0], d[1]), 1e-300); [g * d[0] / n, g * d[1] / n, g * (d[0] * e[1] - d[1] * e[0]) / (n * n * n)] };
        match self {
            Tip::L(l, g) => { let d = l.dir(x); [g * d[0], g * d[1], 0.0] }
            Tip::A(a, r, g) => { let z = a.at(x); [-g * sin(z), g * cos(z), g / r.at(x)] }
            Tip::E(e, t, g) => { let (q, a) = (e.at(x), t.at(x)); let (c, n) = (cos(a), sin(a)); cur(*g, [-q.ux * n + q.vx * c, -q.uy * n + q.vy * c], [-q.ux * c - q.vx * n, -q.uy * c - q.vy * n]) }
            Tip::S(s, e, g) => { let (a, b) = s.end(x, *e); cur(*g, a, b) }
        }
    }
    fn vs(&self, o: &mut Vec<usize>) { match self { Tip::L(l, _) => l.vs(o), Tip::A(a, r, _) => { a.vs(o); r.vs(o); } Tip::E(e, t, _) => { e.vs(o); t.vs(o); } Tip::S(s, ..) => s.vs(o) } }
}

/* ---------- Phương trình ---------- */
enum F {
    Sub(Pt, Pt, usize), Off(Line, Pt), PcCirc(Pt, Pt, Sc), PcEll(Pt, Ell), OffSpl(Crv, Pt, Cell<Option<f64>>), FixPt(Pt, usize, f64), FixLine(Pt, V2, V2), FixVar(usize, f64), Par(Line, Line), Per(Line, Line), Hv(Pt, Pt, usize, f64, f64),
    TanN(Nrm, Nrm), TanLE(Line, Ell, f64), TanLC(Line, Pt, Sc, f64), TanCC(Pt, Sc, Pt, Sc, Option<f64>), TanEE(Ell, Ell, Cell<f64>, bool), SmoA(Tip, Tip), SmoK(Tip, Tip), EqLen(Line, Line), EqS(Sc, Sc), Dist(Pt, Pt, V2, f64), DaL(Line, Pt, f64, f64), DaP(Pt, Pt, f64), Rad(Sc, f64), Ang(Line, Line, f64),
    Diff(usize, usize, f64), Maj(usize, f64), SegLen(usize, usize, f64), SegDir(usize, usize, V2),
}
struct Eq { vs: Vec<usize>, f: F, c: usize }
/// Hai elip: điểm có tiếp tuyến song song → (độ lệch dọc tiếp tuyến, độ hở theo pháp tuyến)
fn ev(e: &E6, q: &E6, t: f64, b: bool) -> V2 {
    let (c, n) = (cos(t), sin(t)); let (tx, ty) = (-e.ux * n + e.vx * c, -e.uy * n + e.vy * c); let l = or(hypot(tx, ty), 1e-300); let w = atan2(tx * q.vy - ty * q.vx, tx * q.uy - ty * q.ux) + if b { PI } else { 0.0 };
    let dx = e.x + e.ux * c + e.vx * n - q.x - q.ux * cos(w) - q.vx * sin(w); let dy = e.y + e.uy * c + e.vy * n - q.y - q.uy * cos(w) - q.vy * sin(w); [(dx * tx + dy * ty) / l, (dy * tx - dx * ty) / l]
}
fn root(e: &E6, q: &E6, mut t: f64, b: bool) -> f64 { for _ in 0..30 { let h = 1e-6; let f = ev(e, q, t, b)[0]; let g = (ev(e, q, t + h, b)[0] - ev(e, q, t - h, b)[0]) / (2.0 * h); if !nz(g) { break; } let mut d = f / g; if d.abs() > 0.3 { d = 0.3 * sign(d); } t -= d; if d.abs() < 1e-15 { break; } } t }
fn seg(i: usize, j: usize, x: &[f64]) -> [f64; 3] { let (u, v) = (x[j] - x[i], x[j + 1] - x[i + 1]); let n = or(hypot(u, v), 1e-300); [u / n, v / n, n] }
impl F {
    fn at(&self, x: &[f64]) -> f64 {
        match self {
            F::Sub(a, b, i) => a.at(x)[*i] - b.at(x)[*i],
            F::Off(l, q) => l.off(q, x),
            F::PcCirc(q, c, r) => { let (q, c) = (q.at(x), c.at(x)); hypot(q[0] - c[0], q[1] - c[1]) - r.at(x) }
            F::PcEll(q, e) => { let (e, q) = (e.at(x), q.at(x)); let (dx, dy, a2, b2) = (q[0] - e.x, q[1] - e.y, e.ux * e.ux + e.uy * e.uy, e.vx * e.vx + e.vy * e.vy); (hypot((dx * e.ux + dy * e.uy) / a2, (dx * e.vx + dy * e.vy) / b2) - 1.0) * b2.sqrt() }
            F::OffSpl(s, q, u) => {
                // chân đường vuông góc gần nhất, bắt đầu từ chân của lần tính trước
                let s = s.sp(x); let q = q.at(x); let q = p(q[0], q[1]); let (ua, ub) = s.dom(); let h = (ub - ua) * 1e-4; let at3 = |t: f64| { let c = jmax(ua + h, jmin(ub - h, t)); let (a, b, c) = (s.at(c - h), s.at(c), s.at(c + h)); (b, p((c.x - a.x) / (2.0 * h), (c.y - a.y) / (2.0 * h)), p((c.x - 2.0 * b.x + a.x) / (h * h), (c.y - 2.0 * b.y + a.y) / (h * h))) };
                let mut t = u.get().unwrap_or_else(|| s.param(q)); for _ in 0..12 { let (b, d, e) = at3(t); let w = sub(b, q); let (g, k) = (dot(w, d), dot(d, d)); let mut z = k + w.x * e.x + w.y * e.y; if z < k * 0.2 { z = k; } let n = jmax(ua, jmin(ub, t - g / z)); let stop = (n - t).abs() < 1e-13 * (ub - ua); t = n; if stop { break; } }
                u.set(Some(t)); let (b, d) = (s.at(t), at3(t).1); (d.x * (q.y - b.y) - d.y * (q.x - b.x)) / or(hypot(d.x, d.y), 1e-300)
            }
            F::FixPt(q, i, v) => q.at(x)[*i] - v,
            F::FixLine(q, d, a) => { let q = q.at(x); d[0] * (q[1] - a[1]) - d[1] * (q[0] - a[0]) }
            F::FixVar(i, v) => x[*i] - v,
            F::Par(a, b) => { let (u, v) = (a.dir(x), b.dir(x)); u[0] * v[1] - u[1] * v[0] }
            F::Per(a, b) => { let (u, v) = (a.dir(x), b.dir(x)); u[0] * v[0] + u[1] * v[1] }
            F::Hv(a, b, i, sa, ca) => { let (a, b) = (a.at(x), b.at(x)); let (u, v) = (a[0] - b[0], a[1] - b[1]); if *i == 1 { v * ca - u * sa } else { u * ca + v * sa } }
            F::TanN(a, b) => { let (u, v) = (a.at(x), b.at(x)); u[0] * v[1] - u[1] * v[0] }
            F::TanLE(l, e, g) => { let (d, q, a) = (l.dir(x), e.at(x), l.p.at(x)); g * (d[0] * (q.y - a[1]) - d[1] * (q.x - a[0])) - hypot(d[0] * q.uy - d[1] * q.ux, d[0] * q.vy - d[1] * q.vx) }
            F::TanLC(l, c, r, g) => g * l.off(c, x) - r.at(x),
            F::TanCC(a, ra, b, rb, g) => { let (a, b) = (a.at(x), b.at(x)); hypot(a[0] - b[0], a[1] - b[1]) - match g { None => ra.at(x) + rb.at(x), Some(g) => g * (ra.at(x) - rb.at(x)) } }
            F::TanEE(a, b, s, br) => { let (a, b) = (a.at(x), b.at(x)); s.set(root(&a, &b, s.get(), *br)); ev(&a, &b, s.get(), *br)[1] }
            F::SmoA(a, b) => { let (u, w) = (a.at(x), b.at(x)); atan2(u[1] * w[0] - u[0] * w[1], -(u[0] * w[0] + u[1] * w[1])) }
            F::SmoK(a, b) => a.at(x)[2] + b.at(x)[2],
            F::EqLen(a, b) => a.dir(x)[2] - b.dir(x)[2],
            F::EqS(a, b) => a.at(x) - b.at(x),
            F::Dist(a, b, u, v) => { let (a, z) = (a.at(x), b.at(x)); (z[0] - a[0]) * u[0] + (z[1] - a[1]) * u[1] - v }
            F::DaL(l, q, g, v) => g * l.off(q, x) - v,
            F::DaP(a, b, v) => { let (a, z) = (a.at(x), b.at(x)); hypot(a[0] - z[0], a[1] - z[1]) - v }
            F::Rad(r, v) => r.at(x) - v,
            F::Ang(a, b, t) => { let (u, w) = (a.dir(x), b.dir(x)); let z = atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1]) - t; z - TAU * jround(z / TAU) }
            F::Diff(i, j, s) => x[*j] - x[*i] - s,
            F::Maj(b, l) => hypot(x[*b], x[b + 1]) - l,
            F::SegLen(i, j, d) => seg(*i, *j, x)[2] - d,
            F::SegDir(i, j, u) => { let v = seg(*i, *j, x); u[0] * v[1] - u[1] * v[0] }
        }
    }
}

/* ---------- Hệ phương trình của một nhóm ràng buộc ---------- */
struct Sys<'a> { pb: &'a Prob, cons: &'a [Con], l: Vec<usize>, at: Vec<usize>, x: Vec<f64>, rf: Vec<f64>, sc: f64, cx: f64, cy: f64, eqs: Vec<Eq> }
struct Src<'a> { e: &'a Ent, b: usize, sc: f64, par: Option<&'a Ent> }
impl Src<'_> {
    fn loc(&self, dx: f64, dy: f64) -> V2 { let r = self.par.unwrap().v[2]; let (c, s) = (cos(r), sin(r)); [(dx * c + dy * s) / self.sc, (dy * c - dx * s) / self.sc] }
    fn p(&self, k: usize) -> Pt { match self.par { None => Pt::X(self.b + k), Some(q) => Pt::K(self.b, self.loc(self.e.v[k] - q.v[0], self.e.v[k + 1] - q.v[1])) } }
    fn v(&self, k: usize) -> Vc { match self.par { None => Vc::X(self.b + k), Some(_) => Vc::K(self.b, self.loc(self.e.v[k], self.e.v[k + 1])) } }
    fn s(&self, k: usize) -> Sc { if self.par.is_none() { Sc::X(self.b + k) } else { Sc::C(self.e.v[k] / self.sc) } }
    fn a(&self, k: usize) -> Sc { match self.par { None => Sc::X(self.b + k), Some(q) => Sc::A(self.e.v[k] - q.v[2], self.b + 2) } }
    fn t(&self, k: usize) -> Sc { if self.par.is_none() { Sc::X(self.b + k) } else { Sc::C(self.e.v[k]) } }
}
/// Các điểm nối và những nét đi qua từng điểm, để biết hai nét tiếp xúc ngay tại điểm chung
struct Shared { refs: Vec<Ref>, up: Vec<Option<usize>>, on: HashMap<usize, Vec<Ref>> }
impl Shared {
    fn find(&self, mut k: usize) -> usize { while let Some(q) = self.up[k] { k = q; } k }
    fn new(pb: &Prob, cons: &[Con]) -> Shared {
        let mut s = Shared { refs: vec![], up: vec![], on: HashMap::new() }; let mut ix: HashMap<Ref, usize> = HashMap::new(); let mut id = |s: &mut Shared, r: Ref| *ix.entry(r).or_insert_with(|| { s.refs.push(r); s.up.push(None); s.refs.len() - 1 });
        for c in cons { if !matches!(c.k, K::Smo | K::Co | K::Pc) { continue; } for r in &c.r { if c.k == K::Smo || r.part() { id(&mut s, *r); } } if c.k != K::Pc { let (a, b) = (id(&mut s, c.r[0]), id(&mut s, c.r[1])); let (a, b) = (s.find(a), s.find(b)); if a != b { s.up[a] = Some(b); } } }
        for k in 0..s.refs.len() {
            let r = s.refs[k]; let e = pb.real(&r); let side = |i: usize| Ref { s: b's', i: i as i32, z: 0, ..r }; let q = s.find(k);
            if e.t == T::Pline { let n = e.v.len() / 2; let i = r.i as usize; if r.s == b'v' { s.on.entry(q).or_default().extend([side(i), side((i + n - 1) % n)]); } else if r.s == b'e' { s.on.entry(q).or_default().push(side(i)); } } else if matches!(r.s, b'a' | b'b') { s.on.entry(q).or_default().push(Ref { s: b'c', i: -1, z: 0, ..r }); }
        }
        for c in cons { if c.k == K::Pc && c.r[0].part() { let k = id(&mut s, c.r[0]); let q = s.find(k); s.on.entry(q).or_default().push(c.r[1]); } }
        s
    }
    fn get(&self, a: &Ref, b: &Ref) -> Option<Ref> { (0..self.refs.len()).find(|&k| self.on.get(&self.find(k)).is_some_and(|o| o.contains(a) && o.contains(b))).map(|k| self.refs[k]) }
}

impl<'a> Sys<'a> {
    /// use_ref: biến trước khi sửa làm mốc chọn phía tiếp xúc, vị trí cố định
    fn new(pb: &'a Prob, cons: &'a [Con], use_ref: bool) -> Option<Sys<'a>> {
        let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY); let mut l = Vec::new(); let mut at = vec![usize::MAX; pb.ents.len()]; let mut n = 0; let mut seen = vec![false; pb.kids.len()];
        let mut grow = |x: f64, y: f64, r: f64| { x0 = jmin(x0, x - r); x1 = jmax(x1, x + r); y0 = jmin(y0, y - r); y1 = jmax(y1, y + r); };
        let mut ext = |e: &Ent| match e.t { T::Circle | T::Arc => grow(e.v[0], e.v[1], e.v[2]), T::Ell => grow(e.v[0], e.v[1], hypot(e.v[2], e.v[3])), T::Text => grow(e.v[0], e.v[1], e.tl), T::Ins => grow(e.v[0], e.v[1], 0.0), _ => for q in e.v.chunks_exact(2) { grow(q[0], q[1], 0.0); } };
        for r in cons.iter().flat_map(|c| &c.r) { if r.k >= 0 && !std::mem::replace(&mut seen[r.k as usize], true) { ext(&pb.kids[r.k as usize]); } if at[r.e] == usize::MAX { at[r.e] = n; let e = &pb.ents[r.e]; n += e.v.len(); l.push(r.e); ext(e); } }
        let mut s = Sys { pb, cons, l, at, x: vec![], rf: vec![], cx: (x0 + x1) / 2.0, cy: (y0 + y1) / 2.0, sc: or(jmax(x1 - x0, y1 - y0) / 2.0, 1.0), eqs: vec![] };
        for i in 0..s.l.len() { let e = &pb.ents[s.l[i]]; let v = s.norm(e, &e.v); s.x.extend(v); let v = s.norm(e, if use_ref { &e.r } else { &e.v }); s.rf.extend(v); }
        let mut sh = None; for c in 0..cons.len() { s.con(c, &mut sh)?; } Some(s)
    }
    fn norm(&self, e: &Ent, v: &[f64]) -> Vec<f64> { v.iter().enumerate().map(|(i, &q)| match e.lay(i) { b'x' => (q - self.cx) / self.sc, b'y' => (q - self.cy) / self.sc, b'u' | b'v' | b'l' => q / self.sc, _ => q }).collect() }
    fn src(&self, r: &Ref) -> Src<'a> { let e = &self.pb.ents[r.e]; Src { e: self.pb.real(r), b: self.at[r.e], sc: self.sc, par: if r.k < 0 { None } else { Some(e) } } }
    fn pt(&self, r: &Ref) -> Pt {
        let g = self.src(r); let i = r.i.max(0) as usize; let n = g.e.v.len(); let mid = |a, b| Pt::Mid(Box::new(a), Box::new(b));
        match g.e.t {
            T::Line => match r.s { b'a' => g.p(0), b'b' => g.p(2), _ => mid(g.p(0), g.p(2)) },
            T::Pline => { let j = (i + 1) % (n / 2); match r.s { b'v' => g.p(2 * i), b'e' => g.p(2 * if r.z == b'b' { j } else { i }), _ => mid(g.p(2 * i), g.p(2 * j)) } }
            T::Spl => g.p(match r.s { b'a' => 0, b'b' => n - 2, _ => 2 * i }),
            _ if matches!(r.s, b'o' | b'i') => g.p(0),
            T::Ell => Pt::Ell(Box::new(self.ell(r)), g.t(if r.s == b'a' { 5 } else { 6 })),
            _ => Pt::Arc(Box::new(g.p(0)), g.s(2), g.a(if r.s == b'a' { 3 } else { 4 })),
        }
    }
    fn line(&self, r: &Ref) -> Line {
        let g = self.src(r); match g.e.t { T::Line => Line { p: g.p(0), q: g.p(2) }, T::Pline => { let i = r.i.max(0) as usize; Line { p: g.p(2 * i), q: g.p(2 * ((i + 1) % (g.e.v.len() / 2))) } } T::Text => Line { p: g.p(0), q: Pt::Txt(Box::new(g.p(0)), g.a(2), g.e.tl / self.sc) }, _ => { let (e, m) = (self.ell(r), r.s == b'q'); Line { p: Pt::Ax(Box::new(e.clone()), m, -1.0), q: Pt::Ax(Box::new(e), m, 1.0) } } }
    }
    fn circ(&self, r: &Ref) -> (Pt, Sc) { let g = self.src(r); (g.p(0), g.s(2)) }
    fn ell(&self, r: &Ref) -> Ell { let g = self.src(r); if g.e.t != T::Ell { Ell { c: g.p(0), u: None, b: g.s(2) } } else { Ell { c: g.p(0), u: Some(g.v(2)), b: g.s(4) } } }
    fn spl(&self, r: &Ref) -> Crv { let g = self.src(r); Crv { p: g.e.deg, k: g.e.k.clone(), w: g.e.w.clone(), c: (0..g.e.v.len() / 2).map(|i| g.p(2 * i)).collect() } }
    fn nrm(&self, r: &Ref, t: &Pt) -> Option<Nrm> {
        Some(match self.pb.kind(r) { Kind::Line => Nrm::L(self.line(r)), Kind::Circ => Nrm::C(self.circ(r).0, t.clone()), Kind::Ell => Nrm::E(self.ell(r), t.clone()), Kind::Spl => { let s = self.spl(r); let (a, z, q) = (s.c[0].at(&self.rf), s.c[s.c.len() - 1].at(&self.rf), t.at(&self.rf)); let e = hypot(q[0] - z[0], q[1] - z[1]) < hypot(q[0] - a[0], q[1] - a[1]); Nrm::S(s, e) } _ => return None })
    }
    fn tip(&self, r: &Ref) -> Tip {
        let g = self.src(r); let end = r.s == b'b' || r.z == b'b'; let sg = if end { -1.0 } else { 1.0 };
        match g.e.t { T::Line | T::Pline => Tip::L(self.line(&Ref { s: b's', z: 0, ..*r }), sg), T::Arc => Tip::A(g.a(if end { 4 } else { 3 }), g.s(2), sg), T::Ell => Tip::E(self.ell(r), g.t(if end { 6 } else { 5 }), sg), _ => Tip::S(self.spl(r), end, sg) }
    }
    fn add(&mut self, c: usize, vs: impl Fn(&mut Vec<usize>), f: F) { let mut o = Vec::new(); vs(&mut o); let mut u: Vec<usize> = Vec::with_capacity(o.len()); for v in o { if !u.contains(&v) { u.push(v); } } self.eqs.push(Eq { vs: u, f, c }); }
    fn same(&mut self, c: usize, a: Pt, b: Pt) { for i in 0..2 { self.add(c, |o| { a.vs(o); b.vs(o); }, F::Sub(a.clone(), b.clone(), i)); } }
    fn con(&mut self, ci: usize, sh: &mut Option<Shared>) -> Option<()> {
        let c = &self.cons[ci]; let r0 = c.r.first()?; let r1 = c.r.get(1); let rf = self.rf.clone(); let sc = self.sc; let side = |x: f64| if x < 0.0 { -1.0 } else { 1.0 };
        match c.k {
            K::Co => { let (a, b) = (self.pt(r0), self.pt(r1?)); self.same(ci, a, b); }
            K::Conc => { let (a, b) = (self.pt(&r0.cen()), self.pt(&r1?.cen())); self.same(ci, a, b); }
            K::Pc => { let q = self.pt(r0); let r1 = r1?; match self.pb.kind(r1) {
                Kind::Line => { let l = self.line(r1); self.add(ci, |o| { q.vs(o); l.vs(o); }, F::Off(l.clone(), q.clone())); }
                Kind::Circ => { let (z, r) = self.circ(r1); self.add(ci, |o| { q.vs(o); z.vs(o); r.vs(o); }, F::PcCirc(q.clone(), z.clone(), r)); }
                Kind::Ell => { let e = self.ell(r1); self.add(ci, |o| { q.vs(o); e.vs(o); }, F::PcEll(q.clone(), e.clone())); }
                Kind::Spl => { let s = self.spl(r1); self.add(ci, |o| { s.vs(o); q.vs(o); }, F::OffSpl(s.clone(), q.clone(), Cell::new(None))); }
                _ => return None,
            } }
            K::Col => { let (a, b) = (self.line(r0), self.line(r1?)); for q in [b.p, b.q] { self.add(ci, |o| { a.vs(o); q.vs(o); }, F::Off(a.clone(), q.clone())); } }
            K::Fix => { let e = &self.pb.ents[r0.e]; match self.pb.kind(r0) {
                Kind::Pt => { let q = self.pt(r0); let v = q.at(&rf); for i in 0..2 { self.add(ci, |o| q.vs(o), F::FixPt(q.clone(), i, v[i])); } } // điểm: đứng yên
                Kind::Line if !(e.t == T::Text && r0.k < 0) => { let l = self.line(r0); let (d, a) = (l.dir(&rf), l.p.at(&rf)); for q in [l.p, l.q] { self.add(ci, |o| q.vs(o), F::FixLine(q.clone(), [d[0], d[1]], a)); } } // đường: giữ phương và vị trí, hai đầu trượt được
                k => { let b = self.at[r0.e]; for i in b..b + if k == Kind::Circ && r0.k < 0 { 3 } else { e.v.len() } { self.add(ci, |o| o.push(i), F::FixVar(i, rf[i])); } } // tròn: tâm, bán kính; còn lại: cả hình
            } }
            K::Par | K::Per => { let (a, b) = (self.line(r0), self.line(r1?)); let vs = |o: &mut Vec<usize>| { a.vs(o); b.vs(o); }; self.add(ci, vs, if c.k == K::Par { F::Par(a.clone(), b.clone()) } else { F::Per(a.clone(), b.clone()) }); }
            K::Hor | K::Ver => { let i = (c.k == K::Hor) as usize; let (a, b) = match r1 { Some(r1) => (self.pt(r0), self.pt(r1)), None => { let l = self.line(r0); (l.p, l.q) } }; self.add(ci, |o| { a.vs(o); b.vs(o); }, if c.a != 0.0 { F::Hv(a.clone(), b.clone(), i, sin(c.a), cos(c.a)) } else { F::Sub(a.clone(), b.clone(), i) }); }
            K::Tan => {
                let r1 = r1?; let t = sh.get_or_insert_with(|| Shared::new(self.pb, self.cons)).get(r0, r1); let (k0, k1) = (self.pb.kind(r0), self.pb.kind(r1));
                if t.is_some() || k0 == Kind::Spl || k1 == Kind::Spl { let z = self.pt(&t.unwrap_or(Ref { s: b'a', i: -1, ..if k0 == Kind::Spl { *r0 } else { *r1 } })); let (a, b) = (self.nrm(r0, &z)?, self.nrm(r1, &z)?); let mut o = vec![]; a.vs(&mut o); b.vs(&mut o); self.add(ci, |q| q.extend(&o), F::TanN(a, b)); }
                else if k0 == Kind::Line || k1 == Kind::Line {
                    let (l, rr) = if k0 == Kind::Line { (self.line(r0), r1) } else { (self.line(r1), r0) };
                    if self.pb.kind(rr) == Kind::Ell { let e = self.ell(rr); let g = side(l.off(&Pt::Cen(Box::new(e.clone())), &rf)); self.add(ci, |o| { l.vs(o); e.vs(o); }, F::TanLE(l.clone(), e.clone(), g)); }
                    else { let (z, r) = self.circ(rr); let g = side(l.off(&z, &rf)); self.add(ci, |o| { l.vs(o); z.vs(o); r.vs(o); }, F::TanLC(l.clone(), z.clone(), r, g)); }
                } else if k0 == Kind::Ell || k1 == Kind::Ell {
                    let (a, b) = (self.ell(r0), self.ell(r1)); let (e, q) = (a.at(&rf), b.at(&rf)); let (mut s, mut br, mut bd) = (0.0, false, f64::INFINITY);
                    for z in [false, true] { for i in 0..180 { let (t0, t1) = (TAU * i as f64 / 180.0, TAU * (i + 1) as f64 / 180.0); let (f0, f1) = (ev(&e, &q, t0, z), ev(&e, &q, t1, z)); if f0[0] * f1[0] > 0.0 || f0[0].abs() + f1[0].abs() > 1.0 { continue; } let t = root(&e, &q, (t0 + t1) / 2.0, z); let g = ev(&e, &q, t, z); if g[0].abs() < 1e-9 && g[1].abs() < bd { bd = g[1].abs(); s = t; br = z; } } }
                    self.add(ci, |o| { a.vs(o); b.vs(o); }, F::TanEE(a.clone(), b.clone(), Cell::new(s), br));
                } else {
                    let ((a, ra), (b, rb)) = (self.circ(r0), self.circ(r1)); let (u, v) = (a.at(&rf), b.at(&rf)); let d = hypot(u[0] - v[0], u[1] - v[1]); let (qa, qb) = (ra.at(&rf), rb.at(&rf)); let out = (d - qa - qb).abs() <= (d - (qa - qb).abs()).abs();
                    self.add(ci, |o| { a.vs(o); ra.vs(o); b.vs(o); rb.vs(o); }, F::TanCC(a.clone(), ra, b.clone(), rb, if out { None } else { Some(if qa >= qb { 1.0 } else { -1.0 }) }));
                }
            }
            K::Smo => { let r1 = r1?; let (a, b) = (self.pt(r0), self.pt(r1)); self.same(ci, a, b); for i in 0..2 { let (a, b) = (self.tip(r0), self.tip(r1)); let mut o = vec![]; a.vs(&mut o); b.vs(&mut o); self.add(ci, |q| q.extend(&o), if i == 0 { F::SmoA(a, b) } else { F::SmoK(a, b) }); } }
            K::Eq => { let r1 = r1?; if self.pb.kind(r0) == Kind::Line { let (a, b) = (self.line(r0), self.line(r1)); self.add(ci, |o| { a.vs(o); b.vs(o); }, F::EqLen(a.clone(), b.clone())); } else { let (a, b) = (self.circ(r0).1, self.circ(r1).1); self.add(ci, |o| { a.vs(o); b.vs(o); }, F::EqS(a, b)); } }
            K::Dh | K::Dv => { let t = c.a + if c.k == K::Dv { PI / 2.0 } else { 0.0 }; let u = [cos(t), sin(t)]; let (a, b) = (self.pt(r0), self.pt(r1?)); let (p, q) = (a.at(&rf), b.at(&rf)); let f = (q[0] - p[0]) * u[0] + (q[1] - p[1]) * u[1]; let v = (if f < -1e-12 { -1.0 } else { 1.0 }) * c.v / sc; self.add(ci, |o| { a.vs(o); b.vs(o); }, F::Dist(a.clone(), b.clone(), u, v)); }
            K::Da => {
                let r1 = r1?; let v = c.v / sc; if r0.part() && r1.part() { let (a, b) = (self.pt(r0), self.pt(r1)); self.add(ci, |o| { a.vs(o); b.vs(o); }, F::DaP(a.clone(), b.clone(), v)); }
                else { let (l, o) = if r0.part() { (self.line(r1), r0) } else { (self.line(r0), r1) }; let q = if o.part() { self.pt(o) } else { self.line(o).p }; let g = side(l.off(&q, &rf)); self.add(ci, |o| { l.vs(o); q.vs(o); }, F::DaL(l.clone(), q.clone(), g, v)); } // điểm – đường, đường – đường
            }
            K::Dr | K::Dd => { let r = self.circ(r0).1; self.add(ci, |o| r.vs(o), F::Rad(r, c.v / sc / if c.k == K::Dd { 2.0 } else { 1.0 })); }
            K::An => { let (a, b) = (self.line(r0), self.line(r1?)); let t = c.s * c.v * PI / 180.0 - if c.h { PI } else { 0.0 }; self.add(ci, |o| { a.vs(o); b.vs(o); }, F::Ang(a.clone(), b.clone(), t)); }
            K::Sym => {
                let r1 = r1?; let l = Box::new(self.line(c.r.get(2)?)); let refl = |q: Pt| Pt::Refl(Box::new(q), l.clone());
                if r0.part() { let (a, b) = (refl(self.pt(r0)), self.pt(r1)); self.same(ci, a, b); }
                else if self.pb.kind(r0) == Kind::Line { let (a, b) = (self.line(r0), self.line(r1)); for q in [a.p, a.q] { let m = refl(q); self.add(ci, |o| { m.vs(o); b.vs(o); }, F::Off(b.clone(), m.clone())); } } // hai đường vô hạn đối xứng nhau
                else { let ((a, ra), (b, rb)) = (self.circ(r0), self.circ(r1)); self.same(ci, refl(a), b); self.add(ci, |o| { ra.vs(o); rb.vs(o); }, F::EqS(ra, rb)); }
            }
        }
        Some(())
    }
    /// Phương trình giữ hình dạng của các đối tượng thoả ok (độ dài, bán kính, góc quét; dirs: cả phương; no_len: chỉ phương và bán kính)
    fn shape(&self, ok: impl Fn(usize) -> bool, dirs: bool, no_len: bool) -> Vec<Eq> {
        let x = &self.x; let mut o = Vec::new(); let mut add = |vs: Vec<usize>, f: F| o.push(Eq { vs, f, c: usize::MAX }); let hold = |i: usize| (vec![i], F::FixVar(i, x[i]));
        for &id in &self.l {
            if !ok(id) { continue; } let e = &self.pb.ents[id]; let b = self.at[id]; let mut h = |i: usize| { let (v, f) = hold(i); add(v, f); };
            match e.t {
                T::Circle => h(b + 2), T::Arc => { h(b + 2); add(vec![b + 3, b + 4], F::Diff(b + 3, b + 4, x[b + 4] - x[b + 3])); if dirs { let (v, f) = hold(b + 3); add(v, f); } } T::Text | T::Ins => if dirs { h(b + 2); },
                T::Ell => { if dirs { h(b + 2); h(b + 3); } else { add(vec![b + 2, b + 3], F::Maj(b + 2, hypot(x[b + 2], x[b + 3]))); } for i in 4..if e.arc { 7 } else { 5 } { let (v, f) = hold(b + i); add(v, f); } }
                _ => {
                    let s = e.t == T::Spl; let n = e.v.len() / 2; let m = if e.t == T::Pline && e.closed { n } else { n.saturating_sub(1) };
                    let mut sg = |i: usize, j: usize| { let (i, j) = (b + 2 * i, b + 2 * j); let d = seg(i, j, x); if s && d[2] < 1e-12 { return; } let mut vs = vec![i, i + 1]; for v in [j, j + 1] { if !vs.contains(&v) { vs.push(v); } } if !no_len || s { add(vs.clone(), F::SegLen(i, j, d[2])); } if dirs { add(vs, F::SegDir(i, j, [d[0], d[1]])); } };
                    for i in 0..m { sg(i, (i + 1) % n); } if !no_len || s { for i in 0..n.saturating_sub(2) { sg(i, i + 2); } }
                }
            }
        }
        o
    }
    /// Hình suy biến sau khi giải → coi như không giải được
    fn sane(&self, x: &[f64]) -> bool {
        self.l.iter().all(|&id| {
            let e = &self.pb.ents[id]; let b = self.at[id]; let r = &self.rf; let turn = |s: f64| s > 1e-6 && s < TAU + 1e-9;
            match e.t {
                T::Text | T::Ins => true,
                T::Ell => { let (l, q) = (hypot(x[b + 2], x[b + 3]), x[b + 4]); l > 1e-6 && l > hypot(r[b + 2], r[b + 3]) * 1e-3 && q > r[b + 4] * 1e-3 && q <= l * (1.0 + 1e-9) && turn(if e.arc { x[b + 6] - x[b + 5] } else { 1.0 }) }
                T::Circle | T::Arc => x[b + 2] > 1e-6 && x[b + 2] > r[b + 2] * 1e-3 && (e.t == T::Circle || turn(x[b + 4] - x[b + 3])),
                _ => (0..(e.v.len() / 2).saturating_sub(1)).all(|i| { let d = |z: &[f64]| hypot(z[b + 2 * i] - z[b + 2 * i + 2], z[b + 2 * i + 1] - z[b + 2 * i + 3]); !(d(r) > 1e-9 && d(x) < d(r) * 1e-3) }),
            }
        })
    }
    /// Độ linh động từng biến: f(đối tượng, biến thứ i)
    fn mob(&self, f: impl Fn(usize, usize) -> f64) -> Vec<f64> { self.l.iter().flat_map(|&id| { let e = &self.pb.ents[id]; let f = &f; (0..e.v.len()).map(move |i| (if e.soft(i) { 0.01 } else { 1.0 }) * f(id, i)) }).collect() }
    fn free(&self) -> Vec<f64> { self.mob(|id, _| if self.pb.ents[id].lock { 0.0 } else { 1.0 }) }
    /// Ghi kết quả: số đối tượng đổi; từng đối tượng: chỉ số, các biến mới
    fn put(&self, x: &[f64], out: &mut Vec<f64>) {
        let at = out.len(); out.push(0.0);
        for &id in &self.l {
            let e = &self.pb.ents[id]; let b = self.at[id]; let w: Vec<f64> = e.v.iter().enumerate().map(|(i, &q)| { let z = x[b + i]; if (z - self.x[b + i]).abs() < 1e-12 { return q; } match e.lay(i) { b'x' => z * self.sc + self.cx, b'y' => z * self.sc + self.cy, b'a' | b't' => z, _ => z * self.sc } }).collect();
            if w.iter().zip(&e.v).any(|(a, b)| a != b) { out[at] += 1.0; out.push(id as f64); out.extend(w); }
        }
    }
    fn all(&self) -> Vec<&Eq> { self.eqs.iter().collect() }
    fn with<'b>(&'b self, e: &'b [Eq]) -> Vec<&'b Eq> { self.eqs.iter().chain(e).collect() }
}

/* ---------- Đại số ---------- */
fn residual(eqs: &[&Eq], x: &[f64]) -> f64 { let mut m = 0.0; for q in eqs { let f = q.f.at(x).abs(); if !(f <= m) { m = f; } } m }
/// Hàng Jacobi (sai phân giữa)
fn row(q: &Eq, x: &mut [f64]) -> Row { q.vs.iter().map(|&v| { let h = 1e-6; let o = x[v]; x[v] = o + h; let a = q.f.at(x); x[v] = o - h; let b = q.f.at(x); x[v] = o; (v, (a - b) / (2.0 * h)) }).collect() }
/// J·P·Jᵀ rồi khử LDLᵀ; hàng phụ thuộc bị bỏ. Trả về hạng và nghiệm (khi có f). Mỗi hàng chỉ tính từ phần tử khác 0 đầu tiên
fn elim(rows: &[Row], p: &[f64], f: Option<&[f64]>, tol: f64) -> (usize, Vec<f64>) {
    let m = rows.len(); let mut by: Vec<Vec<(usize, f64)>> = vec![Vec::new(); p.len()]; let mut a: Vec<Vec<f64>> = Vec::with_capacity(m); let mut fst: Vec<usize> = Vec::with_capacity(m); let mut d = vec![0.0; m]; let mut live = vec![false; m]; let mut rank = 0;
    for (i, r) in rows.iter().enumerate() { let mut ai = vec![0.0; i + 1]; let mut lo = i; for &(v, q) in r { if !nz(q) || !nz(p[v]) { continue; } for &(j, dj) in &by[v] { ai[j] += q * dj * p[v]; lo = lo.min(j); } ai[i] += q * q * p[v]; by[v].push((i, q)); } a.push(ai); fst.push(lo); }
    for i in 0..m {
        let (h, t) = a.split_at_mut(i); let ai = &mut t[0]; let d0 = ai[i]; let lo = fst[i];
        for j in lo..i { if !live[j] { ai[j] = 0.0; continue; } let mut s = ai[j]; let k0 = lo.max(fst[j]); if k0 < j { for (u, v) in ai[k0..j].iter().zip(&h[j][k0..j]) { if *u != 0.0 { s -= u * v; } } } ai[j] = s; }
        let mut q = d0; for j in lo..i { if live[j] && ai[j] != 0.0 { let l = ai[j] / d[j]; q -= l * ai[j]; ai[j] = l; } }
        if q > tol * d0 && d0 > 1e-30 { d[i] = q; live[i] = true; rank += 1; }
    }
    let Some(f) = f else { return (rank, Vec::new()) }; let mut y = f.to_vec();
    for i in 0..m { if !live[i] { y[i] = 0.0; continue; } for j in fst[i]..i { if live[j] { y[i] -= a[i][j] * y[j]; } } }
    for i in 0..m { if live[i] { y[i] /= d[i]; } }
    for i in (0..m).rev() { if live[i] { let z = y[i]; for j in fst[i]..i { if live[j] { y[j] -= a[i][j] * z; } } } }
    (rank, y)
}
fn rank(eqs: &[&Eq], x: &mut [f64], p: &[f64]) -> usize { let r: Vec<Row> = eqs.iter().map(|q| row(q, x)).collect(); elim(&r, p, None, 1e-9).0 }
/// Trừ P·Jᵀ·y
fn back(o: &mut [f64], rows: &[Row], p: &[f64], y: &[f64]) { for (r, &y) in rows.iter().zip(y) { if nz(y) { for &(v, d) in r { o[v] -= p[v] * d * y; } } } }
const EPS: f64 = 1e-10;
/// Newton với bước nhỏ nhất theo độ linh động p, rồi tìm nghiệm gần hình cũ nhất: chiếu lại x0 lên mặt ràng buộc tuyến tính hoá tại nghiệm vừa tìm
fn newton(eqs: &[&Eq], x0: &[f64], p: &[f64]) -> Option<Vec<f64>> {
    let a = newton1(eqs, x0, p)?; if !a.iter().zip(x0).any(|(v, o)| (v - o).abs() > 1e-7) { return Some(a); } let mut x = a.clone();
    for _ in 0..12 {
        let rows: Vec<Row> = eqs.iter().map(|q| row(q, &mut x)).collect(); let f: Vec<f64> = eqs.iter().zip(&rows).map(|(q, r)| { let mut f = q.f.at(&x); for &(v, d) in r { f += d * (x0[v] - x[v]); } f }).collect(); let y = elim(&rows, p, Some(&f), 1e-9).1;
        let mut z = x0.to_vec(); back(&mut z, &rows, p, &y); let mut mx = 0.0; for i in 0..z.len() { mx = jmax(mx, (z[i] - x[i]).abs()); } if !(mx < 1.0) { return Some(a); } x = z; if mx < 1e-11 { break; }
    }
    let Some(z) = newton1(eqs, &x, p) else { return Some(a) }; let cost = |q: &[f64]| { let mut s = 0.0; for i in 0..q.len() { if nz(p[i]) { s += (q[i] - x0[i]) * (q[i] - x0[i]) / p[i]; } } s }; Some(if cost(&z) <= cost(&a) + 1e-12 { z } else { a })
}
fn newton1(eqs: &[&Eq], x0: &[f64], p: &[f64]) -> Option<Vec<f64>> {
    let mut x = x0.to_vec(); let mut best = residual(eqs, &x); let (mut slow, mut fine) = (0, 0); let mut good: Option<Vec<f64>> = None; let mut gr = f64::INFINITY; if best < 1e-13 { return Some(x); }
    for _ in 0..60 {
        if best < EPS { if best < gr { good = Some(x.clone()); gr = best; } if gr < 1e-15 { return good; } fine += 1; if fine > 3 { return good; } } // đã đạt: thêm vài bước cho chính xác tới giới hạn số thực
        let f: Vec<f64> = eqs.iter().map(|q| q.f.at(&x)).collect(); let rows: Vec<Row> = eqs.iter().map(|q| row(q, &mut x)).collect(); let y = elim(&rows, p, Some(&f), 1e-11).1; let mut dx = vec![0.0; x.len()]; back(&mut dx, &rows, p, &y);
        let mut mx = 0.0; for v in &dx { mx = jmax(mx, v.abs()); } if !mx.is_finite() { return None; } let k = if mx > 0.5 { 0.5 / mx } else { 1.0 }; for i in 0..x.len() { x[i] += k * dx[i]; }
        let r = residual(eqs, &x); if !(r < best * 0.9) { slow += 1; if slow > 12 { break; } } else { slow = 0; } if r < best { best = r; } else if !(r < 1e3) { return good; } if r < gr && r < EPS { good = Some(x.clone()); gr = r; }
        if mx < 1e-16 { break; }
    }
    if good.is_some() { return good; } if residual(eqs, &x) < 1e-9 { Some(x) } else { None }
}

/* ---------- Các việc ---------- */
/// Đối tượng đang sửa: s: đổi hay không, whole: dời / xoay cả đối tượng, v: từng biến có đổi
struct Chg { on: bool, whole: bool, v: Vec<bool> }
/// Giải lại sau khi sửa → None: không giải được
fn edit(s: &Sys, ch: &[Chg], part: bool, any_whole: bool) -> Option<Vec<f64>> {
    let ents = &s.pb.ents; let mob = |w: f64| s.mob(|id, i| if ents[id].lock { 0.0 } else if ch[id].on && ch[id].v[i] { w } else { 1.0 }); let p = mob(1e-6); // phần vừa kéo: đứng yên hẳn, không được thì gần như đứng yên
    let (dirs, rigid, lens) = (s.shape(|i| !ch[i].on, true, true), s.shape(|i| !ch[i].on, true, false), s.shape(|i| !ch[i].on, false, false));
    let run = |e: &[Eq], p: &[f64], test: Option<&dyn Fn(&[f64]) -> bool>| newton(&s.with(e), &s.x, p).filter(|z| s.sane(z) && test.is_none_or(|t| t(z)));
    // mỗi nét bị đổi còn ít nhất một đỉnh đứng yên
    let anchored = |z: &[f64]| s.l.iter().all(|&id| { let e = &ents[id]; if ch[id].on || !matches!(e.t, T::Line | T::Pline) { return true; } let b = s.at[id]; (0..e.v.len()).step_by(2).any(|i| (z[b + i] - s.x[b + i]).abs() < 1e-8 && (z[b + i + 1] - s.x[b + i + 1]).abs() < 1e-8) });
    let start = |mut q: Vec<f64>| { for &id in &s.l { if ents[id].t == T::Line && !ch[id].on { let b = s.at[id]; q[b] = 0.0; q[b + 1] = 0.0; } } q };
    // Thứ tự như AutoCAD: nét khác giữ phương và một đầu (chỉ dài ra) → tịnh tiến → xoay, giữ độ dài → đổi độ dài, giữ bán kính → tự do
    for full in if part { &[true, false][..] } else { &[false][..] } {
        let f = |mut q: Vec<f64>| { for &id in &s.l { if if *full { ch[id].on } else { ch[id].whole } { let b = s.at[id]; q[b..b + ents[id].v.len()].fill(0.0); } } q };
        let mut r0 = f(mob(0.0)); let r = run(&dirs, &f(start(mob(0.0))), None).or_else(|| run(&dirs, &r0, Some(&anchored))).or_else(|| run(&rigid, &r0, None)).or_else(|| run(&lens, &f(start(mob(0.0))), None)).or_else(|| run(&lens, &r0, None)); if r.is_some() { return r; }
        for &id in &s.l { let b = s.at[id]; for i in 0..ents[id].v.len() { if matches!(ents[id].lay(i), b'l' | b'u' | b'v') { r0[b + i] = 0.0; } } } if let Some(r) = run(&[], &r0, None) { return Some(r); }
    }
    let whole = || s.shape(|i| ch[i].whole, false, false); let r = run(&[], &mob(0.0), None).or_else(|| { let mut e = s.shape(|i| !ch[i].on, false, false); e.extend(whole()); run(&e, &p, None) }).or_else(|| if any_whole { run(&whole(), &p, None) } else { None }).or_else(|| run(&[], &p, None)); if r.is_some() { return r; }
    // kéo dần từ hình cũ (đã thoả ràng buộc) tới hình mới
    let mut x = s.rf.clone(); let all = s.all(); for k in 1..=16 { let mut y = x.clone(); for &id in &s.l { if ch[id].on { for (i, _) in ch[id].v.iter().enumerate().filter(|q| *q.1) { let b = s.at[id] + i; y[b] = s.rf[b] + (s.x[b] - s.rf[b]) * k as f64 / 16.0; } } } x = newton(&all, &y, &p).filter(|z| s.sane(z))?; } Some(x)
}

/// Thêm ràng buộc cuối danh sách. cls: 0 khoá, 1 giữ yên (theo w), 2 tự do; last: đối tượng được đổi; seeds: hình khởi đầu (làm trơn). → 0 được, 1 mâu thuẫn, 2 không cần thêm
fn add_con(s: &Sys, cls: &[Vec<f64>], last: usize, seeds: &[Vec<f64>], out: &mut Vec<f64>) {
    let mob = |w: f64| s.mob(|id, i| match cls[id][i] as i32 { 0 => 0.0, 1 => w, _ => 1.0 }); let run = |e: &[Eq], x0: &[f64], p: &[f64]| newton(&s.with(e), x0, p).filter(|z| s.sane(z)); let ci = s.cons.len() - 1;
    let mut x = None; if !seeds.is_empty() { let keep = s.cons[ci].r[0].e; 'o: for z in seeds { for (w, sh) in [(0.0, s.shape(|i| i != keep, false, false)), (1e-4, vec![]), (1.0, vec![])] { x = run(&sh, z, &mob(w)); if x.is_some() { break 'o; } } } }
    // chỉ tịnh tiến → giữ hình dạng mọi đối tượng → chỉ đối tượng sau được đổi → tự do
    if x.is_none() { let sh = [s.shape(|_| true, true, false), s.shape(|_| true, false, false), s.shape(|i| i != last, false, false), vec![]]; 'p: for w in [0.0, 1e-4] { let p = mob(w); for e in &sh { x = run(e, &s.x, &p); if x.is_some() { break 'p; } } } }
    let Some(mut x) = x else { out.push(1.0); return }; let one: Vec<f64> = s.l.iter().flat_map(|&id| { let e = &s.pb.ents[id]; std::iter::repeat_n(if e.lock { 0.0 } else { 1.0 }, e.v.len()) }).collect();
    // thêm mà hạng không tăng: các ràng buộc đang có đã bảo đảm
    let old: Vec<&Eq> = s.eqs.iter().filter(|q| q.c != ci).collect(); if rank(&s.all(), &mut x, &one) <= rank(&old, &mut x, &one) { out.push(2.0); return; } out.push(0.0); s.put(&x, out);
}

/// Bảng theo thứ tự thêm vào (như Map của JS)
#[derive(Default, Clone)] struct OMap { ix: HashMap<usize, usize>, l: Vec<Option<(usize, f64)>> }
impl OMap {
    fn set(&mut self, k: usize, v: f64) { match self.ix.get(&k) { Some(&i) => self.l[i] = Some((k, v)), None => { self.ix.insert(k, self.l.len()); self.l.push(Some((k, v))); } } }
    fn get(&self, k: usize) -> Option<f64> { self.ix.get(&k).and_then(|&i| self.l[i]).map(|q| q.1) }
    fn del(&mut self, k: usize) { if let Some(i) = self.ix.remove(&k) { self.l[i] = None; } }
    fn iter(&self) -> impl Iterator<Item = (usize, f64)> + '_ { self.l.iter().flatten().copied() }
}
/// AUTOCONSTRAIN: nhận lần lượt ràng buộc làm giảm bậc tự do (ngưỡng rộng vì hình mới gần đúng)
fn auto(s: &Sys, nd: usize, out: &mut Vec<f64>) {
    let mut basis: HashMap<usize, OMap> = HashMap::new(); let mut x = s.x.clone(); let mut by: Vec<Vec<&Eq>> = vec![vec![]; s.cons.len()]; for q in &s.eqs { by[q.c].push(q); }
    for (c, qs) in by.iter().enumerate() {
        let mut n = 0; for q in qs {
            let mut v = OMap::default(); for (k, d) in row(q, &mut x) { v.set(k, d); } let mut n0 = 0.0; for (_, d) in v.iter() { n0 = jmax(n0, d.abs()); }
            let pv = loop {
                let (mut pv, mut pm) = (None, 0.0); for (k, d) in v.iter() { if d.abs() > 0.05 * n0 && !basis.contains_key(&k) && d.abs() > pm { pm = d.abs(); pv = Some(k); } }
                let Some((hit, f)) = v.iter().find(|(k, d)| basis.contains_key(k) && d.abs() > 1e-12 * n0) else { break pv }; for (k, d) in basis[&hit].iter() { if k == hit { v.del(k); } else { let z = or(v.get(k).unwrap_or(0.0), 0.0) - f * d; v.set(k, z); } }
            };
            let Some(pv) = pv else { continue }; let f = v.get(pv).unwrap(); let mut r = OMap::default(); for (k, d) in v.iter() { if nz(d) { r.set(k, d / f); } }
            for b in basis.values_mut() { if let Some(g) = b.get(pv) { for (k, d) in r.iter() { let z = or(b.get(k).unwrap_or(0.0), 0.0) - g * d; b.set(k, z); } b.del(pv); } } basis.insert(pv, r); n += 1;
        }
        if c >= nd { out.push((n > 0) as i32 as f64); }
    }
}

/// Giải theo giá trị kích thước mới → 0: đang đúng, 1: được, 2: không giải được
fn dims(pb: &Prob, bad: bool, out: &mut Vec<f64>) -> Option<()> {
    let s0 = Sys::new(pb, &pb.cons, false)?; if residual(&s0.all(), &s0.x) < 1e-9 { out.push(0.0); return Some(()); } if bad { out.push(2.0); return Some(()); } let p = s0.free();
    // giá trị hiện tại của từng kích thước, để đi dần tới giá trị mới khi đổi nhiều
    let isd = |k: K| matches!(k, K::Dh | K::Dv | K::Da | K::Dr | K::Dd | K::An); let mut now = Vec::new(); for c in &pb.cons { now.push(if isd(c.k) { let z = [Con { v: 0.0, ..c.clone() }]; let s = Sys::new(pb, &z, false)?; let f = s.eqs.last()?.f.at(&s.x); Some(if c.k == K::An { let w = c.s * f * 180.0 / PI; w + 360.0 * jround((c.v - w) / 360.0) } else { f.abs() * s.sc * if c.k == K::Dd { 2.0 } else { 1.0 } }) } else { None }); }
    // như AutoCAD: điểm đầu của các kích thước bị đổi đứng yên; không được thì chỉ giữ điểm đầu tiên, rồi thả tự do
    let mut pins: Vec<Con> = Vec::new(); for (c, w) in pb.cons.iter().zip(&now) { let Some(w) = w else { continue }; if c.k == K::An || !((c.v - w).abs() > 1e-9 * jmax(1.0, c.v)) { continue; } let r = if c.r[0].part() { c.r[0] } else if matches!(c.k, K::Dr | K::Dd) { c.r[0].cen() } else { continue }; if !pins.iter().any(|q| q.r[0] == r) { pins.push(Con { k: K::Fix, r: vec![r], a: 0.0, v: 0.0, s: 0.0, h: false }); } }
    let tries: Vec<&[Con]> = if pins.len() > 1 { vec![&pins, &pins[..1], &[]] } else if !pins.is_empty() { vec![&pins, &[]] } else { vec![&[]] };
    for pn in tries { for n in [1, 4, 16, 64] {
        let mut x = Some(s0.x.clone()); for k in 1..=n { let l: Vec<Con> = pb.cons.iter().zip(&now).map(|(c, w)| match w { Some(w) => Con { v: w + (c.v - w) * k as f64 / n as f64, ..c.clone() }, None => c.clone() }).chain(pn.iter().cloned()).collect(); let s = Sys::new(pb, &l, false)?; x = newton(&s.all(), &x?, &p).filter(|z| s0.sane(z)); if x.is_none() { break; } }
        if let Some(x) = x { out.push(1.0); s0.put(&x, out); return Some(()); }
    } }
    out.push(2.0); Some(())
}

fn go(inp: &[f64], out: &mut Vec<f64>) -> Option<()> {
    let mut r = Rd { v: inp, i: 0 }; let op = r.n() as i32; let pb = Prob::read(&mut r); if op == 6 { return dims(&pb, r.n() != 0.0, out); }
    let s = Sys::new(&pb, &pb.cons, true)?;
    match op {
        0 => { out.push(residual(&s.all(), &s.x)); out.push(s.eqs.last().map_or(0.0, |q| q.f.at(&s.x))); out.push(s.sc); } // sai số lớn nhất, giá trị phương trình cuối, tỉ lệ
        1 => { // giải sau khi sửa: 0 đang đúng, 1 được, 2 không được
            let (part, any) = (r.n() != 0.0, r.n() != 0.0); let ch: Vec<Chg> = pb.ents.iter().map(|e| Chg { on: r.n() != 0.0, whole: r.n() != 0.0, v: e.v.iter().map(|_| r.n() != 0.0).collect() }).collect();
            if residual(&s.all(), &s.x) < 1e-9 { out.push(0.0); } else if let Some(x) = edit(&s, &ch, part, any) { out.push(1.0); s.put(&x, out); } else { out.push(2.0); }
        }
        2 => { let last = r.u(); let cls: Vec<Vec<f64>> = pb.ents.iter().map(|e| e.v.iter().map(|_| r.n()).collect()).collect(); let n = r.u(); let seeds: Vec<Vec<f64>> = (0..n).map(|_| { let v: Vec<Vec<f64>> = pb.ents.iter().map(|e| { let q: Vec<f64> = e.v.iter().map(|_| r.n()).collect(); s.norm(e, &q) }).collect(); s.l.iter().flat_map(|&i| v[i].clone()).collect() }).collect(); add_con(&s, &cls, last, &seeds, out); }
        3 => { let mut x = s.x.clone(); let one = vec![1.0; x.len()]; let ci = s.cons.len().wrapping_sub(1); let old: Vec<&Eq> = s.eqs.iter().filter(|q| q.c != ci).collect(); out.extend([x.len() as f64, rank(&s.all(), &mut x, &one) as f64, rank(&old, &mut x, &one) as f64]); } // số biến, hạng, hạng khi bỏ ràng buộc cuối
        4 => auto(&s, r.u(), out),
        5 => match newton(&s.all(), &s.x, &s.free()).filter(|x| s.sane(x)) { Some(x) => { out.push(1.0); s.put(&x, out); } None => out.push(0.0) },
        7 => { let c = pb.cons.last()?; for q in &c.r[..2] { out.extend(s.tip(q).at(&s.x)); } out.push(s.sc); } // hai đầu nét của ràng buộc cuối
        _ => return None,
    }
    Some(())
}
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if go(inp, out).is_none() { out.clear(); } }
