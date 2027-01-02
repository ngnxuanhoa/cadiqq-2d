//! Đi dọc theo đường (js/along.js: chiều dài chính xác, DIVIDE, MEASURE, LENGTHEN) và các phép trên đầu mút, đường cùng nền (js/curves.js: BLEND, gộp đường cùng nằm trên một đường, nhận ra đường tròn).
//! Cùng thứ tự phép tính với bản JS cũ → kết quả trùng từng bit.
use crate::cur::El;
use crate::geo::*;
use crate::imp::{line_bulge, sweep, S};
use crate::spl::{eq, pts as put_pts, Rd, Sp};
use std::f64::consts::PI;
use std::rc::Rc;

fn mul(a: P, s: f64) -> P { p(a.x * s, a.y * s) }
fn len(a: P) -> f64 { hypot(a.x, a.y) }
fn norm(a: P) -> P { let l = len(a); if l < 1e-9 { p(0.0, 0.0) } else { p(a.x / l, a.y / l) } }
pub fn ang(a: P, b: P) -> f64 { atan2(b.y - a.y, b.x - a.x) }
pub fn polar(c: P, a: f64, r: f64) -> P { p(c.x + cos(a) * r, c.y + sin(a) * r) }
pub fn on_arc(a: f64, a1: f64, a2: f64) -> bool { let t = norm_ang(a - a1); t <= sweep(a1, a2) + 1e-9 || t >= TAU - 1e-9 }

/// Elip như đối tượng JS: tâm, trục lớn, tỉ lệ, tham số hai đầu
#[derive(Clone)]
pub struct Ell { pub c: P, pub maj: P, pub ratio: f64, pub t1: f64, pub t2: f64 }
impl Ell {
    pub fn sweep(&self) -> f64 { sweep(self.t1, self.t2) }
    pub fn full(&self) -> bool { self.sweep() >= TAU - 1e-9 }
    /// Trục đơn vị u, v = vuông góc, bán trục a, b
    pub fn axes(&self) -> (P, P, f64, f64) { let a = len(self.maj); let u = if a > 0.0 { p(self.maj.x / a, self.maj.y / a) } else { p(1.0, 0.0) }; (u, p(-u.y, u.x), a, a * self.ratio) }
    pub fn el(&self) -> El { let (u, _, a, b) = self.axes(); let f = self.full(); El { c: self.c, u, a, b, o: if f { 0.0 } else { self.t1 }, sw: if f { TAU } else { self.sweep() }, full: f } }
    pub fn at(&self, t: f64) -> P { let (u, v, a, b) = self.axes(); let (ca, sb) = (a * cos(t), b * sin(t)); p(self.c.x + u.x * ca + v.x * sb, self.c.y + u.y * ca + v.y * sb) }
    /// u·a·m + v·b·n
    fn lin(&self, m: f64, n: f64) -> P { let (u, v, a, b) = self.axes(); p(u.x * a * m + v.x * b * n, u.y * a * m + v.y * b * n) }
    pub fn param(&self, q: P) -> f64 { let (u, v, a, b) = self.axes(); let d = sub(q, self.c); let z = |x: f64| if x == 0.0 || x.is_nan() { 1e-12 } else { x }; norm_ang(atan2(dot(d, v) / z(b), dot(d, u) / z(a))) }
}
/// Đỉnh đa tuyến
#[derive(Clone, Copy)]
pub struct V { pub p: P, pub b: f64 }
/// Một đối tượng đường (CV.packObj)
pub enum Ob { L(P, P), C(P, f64), A(P, f64, f64, f64), P(Vec<V>, bool), E(Ell), S(Rc<Sp>, bool, bool) }
/// 0 đoạn thẳng (p1, p2) | 1 tròn (c, r) | 2 cung (c, r, a1, a2) | 3 đa tuyến (kín, n, x y b…) | 4 elip (c, trục lớn, tỉ lệ, t1, t2) | 5 spline (kín, tuần hoàn, spline)
pub fn read(r: &mut Rd, ch: &mut Cache) -> Option<Ob> {
    Some(match r.n()? as i32 {
        0 => Ob::L(r.p()?, r.p()?), 1 => Ob::C(r.p()?, r.n()?), 2 => Ob::A(r.p()?, r.n()?, r.n()?, r.n()?),
        3 => { let c = r.n()? != 0.0; Ob::P(r.l(3)?.chunks_exact(3).map(|q| V { p: p(q[0], q[1]), b: q[2] }).collect(), c) }
        4 => Ob::E(Ell { c: r.p()?, maj: r.p()?, ratio: r.n()?, t1: r.n()?, t2: r.n()? }),
        5 => { let (c, pr) = (r.n()? != 0.0, r.n()? != 0.0); Ob::S(r.spc(&mut ch.sp)?, c, pr) }
        _ => return None,
    })
}
/// Cạnh của đa tuyến: nét, số thứ tự đỉnh đầu, hai đỉnh, độ khum (0: thẳng)
pub struct Seg { pub s: S, pub i: usize, pub a: P, pub z: P, pub b: f64 }
impl Seg {
    pub fn arc(&self) -> Option<(P, f64, f64, f64)> { if let S::A(c, r, a1, a2) = self.s { Some((c, r, a1, a2)) } else { None } }
    fn w(&self) -> f64 { match self.arc() { None => dist(self.a, self.z), Some((_, r, ..)) => r * 4.0 * atan(self.b).abs() } }
}
/// E.plineSegs
pub fn segs(v: &[V], closed: bool) -> Vec<Seg> {
    let n = v.len(); (0..if closed { n } else { n.saturating_sub(1) }).filter_map(|i| { let (a, q) = (v[i], v[(i + 1) % n].p); if eq(a.p, q, 1e-12) { return None; } let b = if a.b.abs() > 1e-9 { a.b } else { 0.0 }; Some(Seg { s: line_bulge(a.p, q, b), i, a: a.p, z: q, b }) }).collect()
}
/// E.primClosest
pub fn closest(s: &S, q: P) -> P {
    match *s { S::L(a, b) => lerp(a, b, seg_t(q, a, b)), S::C(c, r) => polar(c, ang(c, q), r),
        S::A(c, r, a1, a2) => { let a = ang(c, q); if on_arc(a, a1, a2) { return polar(c, a, r); } let (s, e) = (polar(c, a1, r), polar(c, a2, r)); if dist(q, s) < dist(q, e) { s } else { e } } }
}
pub fn s_closed(s: &Sp, c: bool) -> bool { let (a, b) = s.dom(); c || eq(s.at(a), s.at(b), 1e-9) }

/* ---------- Chiều dài elip, spline ---------- */
/// Phần có đạo hàm bậc hai liên tục: điểm và đạo hàm theo tham số
enum Fun { E(Ell), S(Rc<Sp>, Box<Sp>), W(Box<[Sp; 4]>) }
impl Fun {
    fn spline(s: Rc<Sp>) -> Fun {
        let Some(w) = &s.w else { let h = Box::new(s.hodo()); return Fun::S(s, h); };
        let of = |c: Vec<P>| Sp::new(s.p, s.k.clone(), c, None); let n = of(s.c.iter().zip(w).map(|(q, w)| p(q.x * w, q.y * w)).collect()); let d = of(w.iter().map(|&x| p(x, 0.0)).collect()); let (n1, d1) = (n.hodo(), d.hodo()); Fun::W(Box::new([n, n1, d, d1]))
    }
    fn at(&self, u: f64) -> (P, P) {
        match self { Fun::E(e) => { let (c, s) = (cos(u), sin(u)); let q = e.lin(c, s); (p(e.c.x + q.x, e.c.y + q.y), e.lin(-s, c)) } Fun::S(s, h) => (s.at(u), h.at(u)),
            Fun::W(w) => { let (n, n1, k, d1) = (w[0].at(u), w[1].at(u), w[2].at(u).x, w[3].at(u).x); let c = p(n.x / k, n.y / k); (c, p((n1.x - d1 * c.x) / k, (n1.y - d1 * c.y) / k)) } }
    }
    fn v(&self, u: f64) -> f64 { let d = match self { Fun::E(e) => e.lin(-sin(u), cos(u)), Fun::S(_, h) => h.at(u), _ => self.at(u).1 }; len(d) }
}
struct Iv { f: usize, a: f64, b: f64, s: f64, w: f64 }
/// Độ dài dọc theo đường: tổng, từng khoảng nhỏ
pub struct Lg { f: Vec<Fun>, iv: Vec<Iv>, l: f64 }
const GX: [f64; 4] = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363];
const GW: [f64; 4] = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
fn gauss(f: &Fun, a: f64, b: f64) -> f64 { let (m, h) = ((a + b) / 2.0, (b - a) / 2.0); let mut s = 0.0; for i in 0..4 { s += GW[i] * (f.v(m - h * GX[i]) + f.v(m + h * GX[i])); } s * h }
impl Lg {
    fn split(&mut self, f: usize, a: f64, b: f64, w: f64, dep: usize) {
        let m = (a + b) / 2.0; let (l, r) = (gauss(&self.f[f], a, m), gauss(&self.f[f], m, b));
        if dep < 10 && (l + r - w).abs() > 1e-13 * (l + r) + 1e-300 { self.split(f, a, m, l, dep + 1); self.split(f, m, b, r, dep + 1); } else { self.iv.push(Iv { f, a, b, s: self.l, w: l + r }); self.l += l + r; }
    }
    /// CV.partsOf: chia tại nút bội cao
    fn new(o: &Ob) -> Option<Lg> {
        let mut g = Lg { f: Vec::new(), iv: Vec::new(), l: 0.0 }; let mut k: Vec<Vec<f64>> = Vec::new();
        match o {
            Ob::E(e) => { let (a, w) = (e.t1, e.sweep()); let n = (w / (PI / 4.0)).ceil().max(2.0); let mut v = vec![a]; for i in 1..n as usize { v.push(a + w * i as f64 / n); } v.push(a + w); g.f.push(Fun::E(e.clone())); k.push(v); }
            Ob::S(s, _, per) => {
                let (u0, u1) = s.dom(); let mut kn: Vec<f64> = s.k.iter().copied().filter(|&x| x >= u0 && x <= u1).collect(); kn.sort_by(|a, b| cmp(*a, *b)); kn.dedup(); let eps = (u1 - u0) * 1e-12; let m = |x: f64| s.k.iter().filter(|&&y| (y - x).abs() <= eps).count();
                let mut cut = vec![u0]; cut.extend(kn.iter().enumerate().filter(|&(i, &x)| (i == 0 || x - kn[i - 1] > eps) && x > u0 + eps && x < u1 - eps && m(x) >= (s.p.max(2) - 1)).map(|q| *q.1)); cut.push(u1);
                for c in cut.windows(2) { let t = if cut.len() == 2 && !per { s.clone() } else { let Some(t) = s.sub(c[0], c[1]) else { continue }; Rc::new(t.0) }; let (a, b) = t.dom(); let mut v = vec![a]; for &x in &t.k { if x > a + eps && x < b - eps && !v[1..].contains(&x) { v.push(x); } } v.push(b); g.f.push(Fun::spline(t)); k.push(v); }
            }
            _ => return None,
        }
        for (f, v) in k.iter().enumerate() { for w in v.windows(2) { let q = gauss(&g.f[f], w[0], w[1]); g.split(f, w[0], w[1], q, 0); } } if g.iv.is_empty() { None } else { Some(g) }
    }
    fn a(&self) -> f64 { self.iv[0].a }
    fn b(&self) -> f64 { self.iv[self.iv.len() - 1].b }
    /// Từ đầu tới tham số u
    fn len(&self, u: f64) -> f64 { let q = self.iv.iter().find(|x| u <= x.b).unwrap_or(&self.iv[self.iv.len() - 1]); if u <= q.a { q.s } else if u >= q.b { q.s + q.w } else { q.s + gauss(&self.f[q.f], q.a, u) } }
    /// Tham số ở độ dài s: khoảng chứa s rồi Newton trong khoảng
    fn at(&self, s: f64) -> (f64, &Iv) {
        let v = &self.iv; if !(s > 0.0) { return (v[0].a, &v[0]); } let (mut lo, mut hi) = (0, v.len() - 1); while lo < hi { let m = (lo + hi + 1) >> 1; if v[m].s <= s * (1.0 + 1e-14) { lo = m; } else { hi = m - 1; } }
        let q = &v[lo]; let w = s - q.s; if w >= q.w { return (q.b, q); } let (mut l, mut h) = (q.a, q.b); let mut u = l + (h - l) * w / q.w; let f = &self.f[q.f];
        for _ in 0..60 { let g = gauss(f, q.a, u) - w; if g > 0.0 { h = u; } else { l = u; } let v = f.v(u); let mut n = if v > 0.0 { u - g / v } else { (l + h) / 2.0 }; if !(n > l && n < h) { n = (l + h) / 2.0; } if (n - u).abs() < 1e-15 * (1.0 + u.abs()) || h - l < 1e-16 { u = n; break; } u = n; }
        (u, q)
    }
}
#[derive(Default)]
pub struct Cache { pub sp: crate::spl::Cache, lg: Vec<(Vec<f64>, Rc<Lg>)> }
impl Cache {
    /// Độ dài của đường: dùng lại nếu vừa gặp (kéo LENGTHEN, bảng thuộc tính hỏi liên tục)
    fn lg(&mut self, o: &Ob) -> Option<Rc<Lg>> {
        let mut k = Vec::new(); match o { Ob::E(e) => k.extend([0.0, e.c.x, e.c.y, e.maj.x, e.maj.y, e.ratio, e.t1, e.t2]), Ob::S(s, _, per) => { k.push(1.0 + *per as u8 as f64); crate::spl::put(&mut k, s); } _ => return None }
        if let Some(i) = self.lg.iter().position(|c| c.0 == k) { return Some(self.lg[i].1.clone()); } let g = Rc::new(Lg::new(o)?); if self.lg.len() > 31 { self.lg.remove(0); } self.lg.push((k, g.clone())); Some(g)
    }
}

/* ---------- Đường đi ---------- */
enum Path<'a> { L(P, P, f64), A(P, f64, f64, f64, bool), P(Vec<Seg>, Vec<(f64, f64)>, f64, usize, bool), C(&'a Ob, Rc<Lg>) }
impl<'a> Path<'a> {
    fn of(o: &'a Ob, ch: &mut Cache) -> Option<Path<'a>> {
        Some(match o {
            Ob::L(a, b) => { let l = dist(*a, *b); if !(l > 0.0) { return None; } Path::L(*a, *b, l) }
            Ob::C(c, r) => { if !(*r > 0.0) { return None; } Path::A(*c, *r, 0.0, TAU, true) }
            Ob::A(c, r, a1, a2) => { if !(*r > 0.0) { return None; } Path::A(*c, *r, *a1, sweep(*a1, *a2), false) }
            Ob::P(v, cl) => { let s = segs(v, *cl); let mut l = 0.0; let w = s.iter().map(|x| { let q = (x.w(), l); l += q.0; q }).collect(); if !(l > 0.0) { return None; } Path::P(s, w, l, v.len(), *cl) }
            _ => { let g = ch.lg(o)?; if !(g.l > 0.0) || !g.l.is_finite() { return None; } Path::C(o, g) }
        })
    }
    fn len(&self) -> f64 { match self { Path::L(_, _, l) | Path::P(_, _, l, ..) => *l, Path::A(_, r, _, w, _) => w * r, Path::C(_, g) => g.l } }
    fn closed(&self) -> bool { match self { Path::L(..) => false, Path::A(.., f) | Path::P(.., f) => *f, Path::C(Ob::E(e), _) => e.full(), Path::C(Ob::S(s, c, _), _) => s_closed(s, *c), _ => false } }
    /// Điểm và góc tiếp tuyến ở độ dài s
    fn at(&self, s: f64) -> (P, f64) {
        match self {
            Path::L(a, b, l) => (lerp(*a, *b, s / l), ang(*a, *b)), Path::A(c, r, a0, ..) => (polar(*c, a0 + s / r, *r), a0 + s / r + PI / 2.0),
            Path::P(q, w, l, ..) => {
                let mut i = 0; while i + 1 < q.len() && w[i + 1].1 <= s + 1e-9 * l { i += 1; } let x = &q[i]; let t = (s - w[i].1).max(0.0); let Some((c, r, ..)) = x.arc() else { return (lerp(x.a, x.z, t / w[i].0), ang(x.a, x.z)) };
                let z = if x.b > 0.0 { 1.0 } else { -1.0 }; let g = ang(c, x.a) + z * t / r; (polar(c, g, r), g + z * PI / 2.0)
            }
            Path::C(_, g) => { let (u, q) = g.at(s); let f = &g.f[q.f]; let (a, d) = f.at(u); let d = if !(len(d) > 1e-12) { f.at(u + if u > (q.a + q.b) / 2.0 { -1.0 } else { 1.0 } * 1e-6 * (q.b - q.a)).1 } else { d }; (a, atan2(d.y, d.x)) }
        }
    }
    /// MEASURE bắt đầu từ cuối?
    fn back(&self, q: P) -> bool {
        match self {
            Path::L(a, b, l) => dot(sub(q, *a), sub(*b, *a)) > l * l / 2.0, Path::A(c, _, a0, w, full) => { if *full { return false; } let r = norm_ang(ang(*c, q) - a0); r > w / 2.0 && r < w / 2.0 + PI }
            Path::P(v, _, _, n, cl) => {
                let (mut bi, mut bd, mut bt) = (0, f64::INFINITY, 0.0);
                for x in v {
                    let (o, t) = match x.arc() { None => { let t = seg_t(q, x.a, x.z); (lerp(x.a, x.z, t), t) }
                        Some((c, r, a1, a2)) => { let w = sweep(a1, a2); let g = norm_ang(ang(c, q) - a1); let t = if g <= w { g / w } else if g - w < TAU - g { 1.0 } else { 0.0 }; (polar(c, a1 + t * w, r), if x.b < 0.0 { 1.0 - t } else { t }) } };
                    let d = dist(o, q); if d < bd { bd = d; bi = x.i; bt = t; }
                }
                bi as f64 + bt > (*n as f64 - if *cl { 0.0 } else { 1.0 }) / 2.0
            }
            Path::C(Ob::E(e), _) => norm_ang(e.el().near(q) - e.t1) >= e.sweep() / 2.0 - 1e-9, Path::C(Ob::S(s, ..), g) => s.param(q) > (g.a() + g.b()) / 2.0, _ => false,
        }
    }
}
/// Độ dài mới khi kéo đầu end tới gần điểm q; None: không được
fn dyn_len(o: &Ob, end: bool, q: P, ch: &mut Cache) -> Option<f64> {
    let path = Path::of(o, ch)?; let l = path.len();
    match o {
        Ob::L(p1, p2) => { let (a, b) = if end { (*p1, *p2) } else { (*p2, *p1) }; let t = dot(sub(q, a), sub(b, a)) / l; return if t > 0.0 { Some(t) } else { None }; }
        Ob::A(c, r, a1, a2) => return Some(r * if end { norm_ang(ang(*c, q) - a1) } else { norm_ang(a2 - ang(*c, q)) }),
        Ob::E(e) => { let f = Ell { t1: 0.0, t2: TAU, ..e.clone() }; let t = f.el().near(q); let w = if end { norm_ang(t - e.t1) } else { norm_ang(e.t2 - t) }; if !(w > 1e-9) { return None; } let g = if end { Ell { t2: norm_ang(e.t1 + w), ..e.clone() } } else { Ell { t1: norm_ang(e.t2 - w), ..e.clone() } }; return Some(ch.lg(&Ob::E(g))?.l); }
        _ => {}
    }
    let (tp, ta) = path.at(if end { l } else { 0.0 }); let out = dot(sub(q, tp), polar(p(0.0, 0.0), ta, if end { 1.0 } else { -1.0 }));
    if let (Ob::S(s, ..), Path::C(_, g)) = (o, &path) { let v = g.len(s.param(q)); let v = if end { v } else { l - v }; if v >= l * (1.0 - 1e-9) && out > 0.0 { return Some(l + out); } return if v > 1e-9 * l { Some(v) } else { None }; }
    let Path::P(s, ..) = &path else { return None }; let x = if end { s.last()? } else { s.first()? };
    let (g, e2) = match x.arc() { None => (Ob::L(x.a, x.z), end), Some((c, r, a1, a2)) => (Ob::A(c, r, a1, a2), end == (x.b > 0.0)) }; let z = dyn_len(&g, e2, q, ch)?; Some(l - Path::of(&g, ch)?.len() + z)
}

/* ---------- BLEND, gộp đường, đường tròn ---------- */
fn ends(o: &Ob) -> Option<[P; 2]> {
    Some(match o { Ob::L(a, b) => [*a, *b], Ob::A(c, r, a1, a2) => [polar(*c, *a1, *r), polar(*c, *a2, *r)], Ob::E(e) => { if e.full() { return None; } [e.at(e.t1), e.at(e.t2)] }
        Ob::P(v, c) => { if *c || v.len() < 2 { return None; } [v[0].p, v[v.len() - 1].p] } Ob::S(s, c, _) => { if s_closed(s, *c) { return None; } let (a, b) = s.dom(); [s.at(a), s.at(b)] } Ob::C(..) => return None })
}
/// Đầu mút gần điểm chọn: điểm, hướng đi ra khỏi đường, véc-tơ độ cong
fn end_info(o: &Ob, pick: P) -> Option<[P; 3]> {
    ends(o)?; let from = |q: P, d1: P, d2: P, last: bool| { let l = len(d1); if !(l > 1e-12) { return None; } let u = p(d1.x / l, d1.y / l); let z = u.x * d2.x + u.y * d2.y; Some([q, if last { u } else { p(-u.x, -u.y) }, p((d2.x - z * u.x) / (l * l), (d2.y - z * u.y) / (l * l))]) };
    let info = |o: &Ob, z: bool| match o {
        Ob::L(a, b) => from(if z { *b } else { *a }, sub(*b, *a), p(0.0, 0.0), z), Ob::A(c, r, a1, a2) => { let a = if z { *a2 } else { *a1 }; let (co, s) = (cos(a) * r, sin(a) * r); from(p(c.x + co, c.y + s), p(-s, co), p(-co, -s), z) }
        Ob::E(e) => { let a = if z { e.t2 } else { e.t1 }; let (c, s) = (cos(a), sin(a)); from(e.at(a), e.lin(-s, c), e.lin(-c, -s), z) } Ob::S(s, ..) => { let d = s.dom(); let u = if z { d.1 } else { d.0 }; let (_, d1, d2) = s.d012(u); from(s.at(u), d1, d2, z) } _ => None,
    };
    let half = |w: f64, r: f64| r > w / 2.0 && r < w / 2.0 + PI;
    let last = match o {
        Ob::L(a, b) => dist(pick, *b) < dist(pick, *a), Ob::A(c, _, a1, a2) => half(sweep(*a1, *a2), norm_ang(ang(*c, pick) - a1)), Ob::E(e) => half(e.sweep(), norm_ang(e.param(pick) - e.t1)), Ob::S(s, ..) => { let (a, b) = s.dom(); s.param(pick) > (a + b) / 2.0 }
        Ob::P(v, _) => {
            let s = segs(v, false); let (mut l, mut at, mut best) = (0.0, 0.0, f64::INFINITY);
            for x in &s { let q = dist(pick, closest(&x.s, pick)); let (w, arc) = match x.arc() { None => (dist(x.a, x.z), false), Some((_, r, a1, a2)) => (r * sweep(a1, a2), true) }; if q < best { best = q; at = if arc { l + w / 2.0 } else { l + w.min(dist(pick, x.a)).max(0.0) }; } l += w; }
            let last = at > l / 2.0; let x = if last { s.last()? } else { s.first()? }; let g = match x.arc() { None => Ob::L(x.a, x.z), Some((c, r, a1, a2)) => Ob::A(c, r, a1, a2) }; let q = if last { v[v.len() - 1].p } else { v[0].p }; return info(&g, dist(ends(&g)?[0], q) > 1e-9 * l.max(1.0));
        }
        Ob::C(..) => return None,
    };
    info(o, last)
}
/// Spline nối trơn hai đầu mút [điểm, hướng, độ cong]: bậc 3; smooth: bậc 5, thêm liền độ cong, phần dọc theo tiếp tuyến chọn sao cho tích phân bình phương đạo hàm bậc ba nhỏ nhất (khớp AutoCAD 2027)
fn blend(a: [P; 3], b: [P; 3], smooth: bool) -> Option<(Vec<f64>, Vec<P>)> {
    let d = dist(a[0], b[0]); if !(d > 1e-9) { return None; } let (u, v) = (a[1], p(-b[1].x, -b[1].y)); let at = |q: P, d: P, l: f64| p(q.x + d.x * l, q.y + d.y * l);
    if !smooth { return Some((vec![0.0, 0.0, 0.0, 0.0, d, d, d, d], vec![a[0], at(a[0], u, d / 3.0), at(b[0], v, -d / 3.0), b[0]])); }
    let (h, c) = (d / 5.0, d * d / 20.0); let mut q = [a[0], at(a[0], u, h), at(at(a[0], u, 2.0 * h), a[2], c), at(at(b[0], v, -2.0 * h), b[2], c), at(b[0], v, -h), b[0]];
    const M: [[f64; 3]; 3] = [[6.0, 3.0, 1.0], [3.0, 4.0, 3.0], [1.0, 3.0, 6.0]]; // tích Bernstein bậc 2 (×30)
    let f = |k: fn(P) -> f64, i: usize| k(q[i + 3]) - 3.0 * k(q[i + 2]) + 3.0 * k(q[i + 1]) - k(q[i]); let g: [P; 3] = std::array::from_fn(|i| p(f(|z| z.x, i), f(|z| z.y, i))); let uu3 = [-3.0, 3.0, -1.0].map(|f| p(f * u.x, f * u.y)); let vv3 = [1.0, -3.0, 3.0].map(|f| p(f * v.x, f * v.y));
    let ig = |x: &[P; 3], y: &[P; 3]| { let mut s = 0.0; for i in 0..3 { for j in 0..3 { s += M[i][j] * (x[i].x * y[j].x + x[i].y * y[j].y); } } s };
    let (uu, uv, vv, ru, rv) = (ig(&uu3, &uu3), ig(&uu3, &vv3), ig(&vv3, &vv3), -ig(&uu3, &g), -ig(&vv3, &g)); let dt = uu * vv - uv * uv; if dt.abs() > 1e-12 { q[2] = at(q[2], u, (ru * vv - rv * uv) / dt); q[3] = at(q[3], v, (rv * uu - ru * uv) / dt); }
    Some((vec![0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], q.to_vec()))
}
/// Các đoạn thẳng trên cùng đường thẳng, các cung (cung elip) của cùng đường tròn (elip) → 0, hai điểm | 1 | 2, góc cuối (giữ góc đầu của đường thứ nhất); 1: khép đủ vòng
fn merge(l: &[Ob], out: &mut Vec<f64>) -> Option<()> {
    let span = |o0: f64, s0: f64, it: &mut dyn Iterator<Item = (f64, f64)>| { let mut m = s0; for (o, s) in it { m = m.max(norm_ang(o - o0) + s); } if l.len() < 2 { TAU } else { m } };
    let (m, a1) = match &l[0] {
        Ob::L(a1, a2) => {
            if l.len() < 2 { return None; } let d = norm(sub(*a2, *a1)); let mut all = Vec::new(); for o in l { let Ob::L(a, b) = o else { return None }; all.extend([*a, *b]); } let sz = all.iter().fold(f64::NEG_INFINITY, |m, q| m.max(dist(*q, *a1)));
            if !all.iter().all(|q| cross(d, sub(*q, *a1)).abs() <= 1e-8 * sz.max(1.0)) { return None; } let u: Vec<f64> = all.iter().map(|q| dot(d, sub(*q, *a1))).collect(); let (mut i, mut j) = (0, 0); for k in 1..u.len() { if u[k] < u[i] { i = k; } if u[k] > u[j] { j = k; } }
            out.extend([0.0, all[i].x, all[i].y, all[j].x, all[j].y]); return Some(());
        }
        Ob::A(c, r, a1, a2) => { let mut v = Vec::new(); for o in l { let Ob::A(d, s, b1, b2) = o else { return None }; if !(eq(*d, *c, 1e-6 * r.max(1.0)) && (s - r).abs() <= 1e-6 * r.max(1.0)) { return None; } v.push((*b1 + 0.0, sweep(*b1, *b2))); } (span(*a1, sweep(*a1, *a2), &mut v.into_iter()), *a1) }
        Ob::E(a) => {
            let tol = 1e-6 * len(a.maj).max(1.0); let mut v = Vec::new();
            for o in l { let Ob::E(e) = o else { return None }; let f = dot(e.maj, a.maj) < 0.0; if e.full() || !(eq(e.c, a.c, tol) && (e.ratio - a.ratio).abs() < 1e-6 && eq(if f { mul(e.maj, -1.0) } else { e.maj }, a.maj, tol)) { return None; } v.push((e.t1 + if f { PI } else { 0.0 }, e.sweep())); } (span(a.t1, a.sweep(), &mut v.into_iter()), a.t1)
        }
        _ => return None,
    };
    if m >= TAU - 1e-9 { out.push(1.0); } else { out.extend([2.0, norm_ang(a1 + m)]); } Some(())
}
/// Spline nằm trên một đường tròn → 1, tâm, bán kính (kín) | 2, tâm, bán kính, hai góc
fn as_circle(s: &Sp, out: &mut Vec<f64>) -> Option<()> {
    let q = &s.samples().1; let n = q.len(); if n <= 4 { return None; } let l: f64 = q.windows(2).fold(0.0, |a, w| a + dist(w[0], w[1])); let closed = dist(q[0], q[n - 1]) < 1e-6 * l; let (a, b, c) = (q[0], q[n / 3], q[if closed { 2 * n / 3 } else { n - 1 }]);
    let (bx, by, cx, cy) = (b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y); let d = 2.0 * (bx * cy - by * cx); let l = dist(a, b).max(dist(a, c)).max(dist(b, c)); if !(d.abs() > 1e-9 * l * l) { return None; }
    let (u, w) = (bx * bx + by * by, cx * cx + cy * cy); let o = p(a.x + (cy * u - by * w) / d, a.y + (bx * w - cx * u) / d); let r = dist(o, a); if !(r < 50.0 * l && q.iter().all(|&z| (dist(z, o) - r).abs() <= 1e-3 * r * (l / r).min(1.0))) { return None; }
    if closed { out.extend([1.0, o.x, o.y, r]); return Some(()); } let (x, z) = (ang(o, a), ang(o, c)); let k = on_arc(norm_ang(ang(o, b)), norm_ang(x), norm_ang(z)); let (x, z) = if k { (x, z) } else { (z, x) }; out.extend([2.0, o.x, o.y, r, norm_ang(x), norm_ang(z)]); Some(())
}

/// 1 đường đi (đường, n, s…) → dài, kín, tham số đầu, cuối (elip, spline), (x, y, góc tiếp tuyến)…
/// | 2 chia đều (đường, n) | 3 chia theo độ dài (đường, d, có điểm chọn, x, y): → (x, y, góc)…; 3 quá nhiều điểm: một số -1
/// | 4 tính từ cuối (đường, x, y) → 0 / 1 | 5 kéo tới điểm (đường, đầu cuối, x, y) → độ dài mới
/// | 6 đổi độ dài (đường, đầu cuối, độ dài): đoạn thẳng → điểm; elip, spline → tham số (spline dài ra: 1, điểm kéo tới); đa tuyến (kéo đầu cuối) → đỉnh, tỉ lệ trên cạnh, điểm cuối mới, độ khum
/// | 7 đầu mút (đường, x, y) → điểm, hướng, độ cong | 8 BLEND (trơn độ cong, hai đầu mút) → số nút, nút…, số đỉnh, đỉnh… | 9 gộp (n, đường…) | 10 đường tròn (spline) | 11 độ dài tới tham số (đường, u)
pub fn run(inp: &[f64], out: &mut Vec<f64>, ch: &mut Cache) { out.clear(); if go(inp, out, ch).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>, ch: &mut Cache) -> Option<()> {
    let mut r = Rd(inp, 0); let op = r.n()? as i32;
    if op == 8 { let sm = r.n()? != 0.0; let (k, c) = blend([r.p()?, r.p()?, r.p()?], [r.p()?, r.p()?, r.p()?], sm)?; out.push(k.len() as f64); out.extend(&k); put_pts(out, &c); return Some(()); }
    if op == 9 { let n = r.n()? as usize; let mut l = Vec::new(); for _ in 0..n { l.push(read(&mut r, ch)?); } return merge(&l, out); }
    let o = read(&mut r, ch)?; if op == 7 { for q in end_info(&o, r.p()?)? { out.extend([q.x, q.y]); } return Some(()); } if op == 10 { return if let Ob::S(s, ..) = &o { as_circle(s, out) } else { None }; }
    if op == 5 { let end = r.n()? != 0.0; out.push(dyn_len(&o, end, r.p()?, ch)?); return Some(()); }
    let q = Path::of(&o, ch)?; let l = q.len(); let put = |out: &mut Vec<f64>, s: f64| { let (a, g) = q.at(s); out.extend([a.x, a.y, g]); };
    match op {
        1 => { let ab = if let Path::C(_, g) = &q { (g.a(), g.b()) } else { (0.0, 0.0) }; out.extend([l, q.closed() as u8 as f64, ab.0, ab.1]); for &s in r.l(1)? { put(out, s); } }
        2 => { let n = r.n()?; for i in if q.closed() { 0 } else { 1 }..n as usize { put(out, l * i as f64 / n); } }
        3 => { let d = r.n()?; let pick = if r.n()? != 0.0 { Some(r.p()?) } else { None }; let n = (l / d * (1.0 + 1e-12) + 1e-9).floor(); if n > 32767.0 { out.push(-1.0); return Some(()); } let bk = pick.map_or(false, |x| q.back(x)); let n = n as usize; for k in 1..=n { let i = if bk { n + 1 - k } else { k } as f64; put(out, if bk { l - i * d } else { l.min(i * d) }.max(0.0)); } }
        4 => out.push(q.back(r.p()?) as u8 as f64),
        6 => {
            let (end, l2) = (r.n()? != 0.0, r.n()?);
            match &o {
                Ob::L(a, b) => { let z = if end { lerp(*a, *b, l2 / l) } else { lerp(*b, *a, l2 / l) }; out.extend([z.x, z.y]); }
                Ob::E(e) => { let f = ch.lg(&Ob::E(Ell { t1: if end { e.t1 } else { e.t2 }, t2: if end { e.t1 } else { e.t2 }, ..e.clone() }))?; if l2 >= f.l * (1.0 - 1e-9) { return None; } out.push(norm_ang(f.at(if end { l2 } else { f.l - l2 }).0)); }
                Ob::S(..) => { if l2 > l { let (z, a) = q.at(if end { l } else { 0.0 }); let t = polar(z, a, if end { 1.0 } else { -1.0 } * (l2 - l)); out.extend([1.0, t.x, t.y]); } else if let Path::C(_, g) = &q { out.extend([0.0, g.at(if end { l2 } else { l - l2 }).0, g.a(), g.b()]); } }
                Ob::P(..) => {
                    let Path::P(s, ..) = &q else { return None }; let (mut c, mut i) = (0.0, 0); while i + 1 < s.len() { let w = s[i].w(); if l2 <= c + w * (1.0 + 1e-12) { break; } c += w; i += 1; } let x = &s[i]; let k = (l2 - c) / x.w();
                    let (z, b) = match x.arc() { None => (lerp(x.a, x.z, k), x.b), Some((c, r, ..)) => { let sw = 4.0 * atan(x.b) * k; if sw.abs() >= TAU - 1e-9 { return None; } (polar(c, ang(c, x.a) + sw, r), tan(sw / 4.0)) } }; out.extend([x.i as f64, k, z.x, z.y, b, x.arc().is_some() as u8 as f64]);
                }
                _ => return None,
            }
        }
        11 => if let Path::C(_, g) = &q { out.push(g.len(r.n()?)); } else { return None; },
        _ => return None,
    }
    Some(())
}
