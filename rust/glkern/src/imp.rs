//! Phần kéo dài ngầm của cạnh cắt, cạnh biên (TRIM, EXTEND với Edge = Extend), trước đây dựng bằng JavaScript cho từng đối tượng mỗi lần bấm.
//! Cùng công thức với E.primInt, E.primIntExt (js/entities.js), CV.implied, CV.exact (js/curves.js) → kết quả trùng từng bit; các phép loại nhanh chỉ bỏ phần chắc chắn không chạm.
//!
//! `load`: các phần nối tiếp, mỗi phần: kiểu, id đối tượng, dữ liệu —
//!   0 ax ay bx by: tia đi tiếp từ b theo hướng a→b; 1 cx cy r a1 a2: cung (phần kéo dài là phần còn lại của vòng tròn);
//!   2 cx cy ux uy a b t1 t2: cung elip; 3 spline (như spl.rs): hai đầu kéo dài. Spline kín, vòng đủ đã được bỏ ở đây.
//! `ask`: việc, từ, hạn mức, id bỏ qua, hộp (tia dài đủ đi hết hộp), …; vùng xuất bắt đầu bằng chỗ làm tiếp (-1: xong).
//!   1 ax ay bx by đầu-cuối best: kéo dài đoạn thẳng → tham số gần nhất (NaN: chưa gặp)
//!   2 cx cy r a1 a2 đầu-cuối best góc: kéo dài cung → độ quét, góc
//!   3 hộp-lọc có-đường-cong (cỡ, đường như cur.rs) số-nét nét…: giao điểm với một đối tượng → x y…
//!   4 như 3, cho các cạnh của đa tuyến: → số thứ tự nét, x, y…; không có nét nào thì chỉ dựng sẵn các đường cong kéo dài của hộp
//!   5: khung bao của mọi phần → minx miny maxx maxy
use crate::cur::{exact, refine, tail, El, Item};
use crate::geo::*;
use crate::spl::{eq, Cache, Rd, Sp};
use std::cell::{Cell, OnceCell, RefCell};
use std::rc::Rc;

pub type Bx = [f64; 4];
pub const EMPTY: Bx = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
pub fn grow(b: &mut Bx, q: P) { if q.x < b[0] { b[0] = q.x; } if q.y < b[1] { b[1] = q.y; } if q.x > b[2] { b[2] = q.x; } if q.y > b[3] { b[3] = q.y; } }
pub fn join(a: &mut Bx, b: &Bx) { a[0] = a[0].min(b[0]); a[1] = a[1].min(b[1]); a[2] = a[2].max(b[2]); a[3] = a[3].max(b[3]); }
pub fn hit(a: &Bx, b: &Bx) -> bool { a[0] <= b[2] + 1e-6 && a[2] >= b[0] - 1e-6 && a[1] <= b[3] + 1e-6 && a[3] >= b[1] - 1e-6 }
pub fn hull(c: &[P]) -> Bx { let mut b = EMPTY; for &q in c { grow(&mut b, q); } b }
/// Lề của phép loại nhanh: rộng hơn hẳn sai số làm tròn và dung sai 1e-9 của phép giao
pub fn slack(b: &Bx) -> f64 { 1e-6 * (1.0 + b[2] - b[0] + b[3] - b[1]) + 1e-12 * b.iter().fold(0.0f64, |m, v| m.max(v.abs())) }
fn add(a: P, b: P) -> P { p(a.x + b.x, a.y + b.y) }
fn mul(a: P, s: f64) -> P { p(a.x * s, a.y * s) }
fn ang(a: P, b: P) -> f64 { atan2(b.y - a.y, b.x - a.x) }
pub fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }
fn on_arc(a: f64, a1: f64, a2: f64) -> bool { let t = norm_ang(a - a1); t <= sweep(a1, a2) + 1e-9 || t >= TAU - 1e-9 }

/// Nét: đoạn thẳng, tròn, cung
#[derive(Clone, Copy)]
pub enum S { L(P, P), C(P, f64), A(P, f64, f64, f64) }
impl S {
    fn on(&self, q: P) -> bool { if let S::A(c, _, a1, a2) = *self { on_arc(ang(c, q), a1, a2) } else { true } }
    pub fn bbox(&self) -> Bx {
        match *self { S::L(a, b) => hull(&[a, b]), S::C(c, r) => [c.x - r, c.y - r, c.x + r, c.y + r],
            S::A(c, r, a1, a2) => { let mut b = EMPTY; let sw = sweep(a1, a2); for a in [a1, a2] { grow(&mut b, p(c.x + cos(a) * r, c.y + sin(a) * r)); } for k in 0..4 { let a = k as f64 * std::f64::consts::PI / 2.0; let t = norm_ang(a - a1); if t <= sw + 1e-9 || t >= TAU - 1e-9 { grow(&mut b, p(c.x + cos(a) * r, c.y + sin(a) * r)); } } b } }
    }
    /// Có thể chạm hộp b không (false: chắc chắn không)
    pub fn near(&self, b: &Bx, m: f64) -> bool {
        match *self {
            S::L(u, v) => { if u.x.max(v.x) < b[0] - m || u.x.min(v.x) > b[2] + m || u.y.max(v.y) < b[1] - m || u.y.min(v.y) > b[3] + m { return false; } straddle(u, v, b, m) }
            S::C(c, r) | S::A(c, r, ..) => ring(c, r, b, m),
        }
    }
    pub fn item(&self) -> Item { match *self { S::L(a, b) => Item::line(a, b), S::C(c, r) | S::A(c, r, ..) => Item::circle(c, r) } }
}
/// Nét của cạnh đa tuyến a → b có độ khum v (G.bulgeArc)
pub fn line_bulge(a: P, b: P, v: f64) -> S { if !(v.abs() > 1e-9) { return S::L(a, b); } let (c, r) = bulge_arc(a, b, v); let (x, y) = (ang(c, a), ang(c, b)); if v < 0.0 { S::A(c, r, y, x) } else { S::A(c, r, x, y) } }
/// Đường thẳng vô hạn uv có thể đi qua hộp b
pub fn straddle(u: P, v: P, b: &Bx, m: f64) -> bool { let d = sub(v, u); !((d.x * ((b[1] + b[3]) / 2.0 - u.y) - d.y * ((b[0] + b[2]) / 2.0 - u.x)).abs() > (d.x.abs() * (b[3] - b[1]) + d.y.abs() * (b[2] - b[0])) / 2.0 + m * (d.x.abs() + d.y.abs())) }
/// Vòng tròn có thể đi qua hộp b
pub fn ring(c: P, r: f64, b: &Bx, m: f64) -> bool {
    let m = m + 1e-6 * r; let (x, y) = ((b[0] - c.x).max(c.x - b[2]).max(0.0), (b[1] - c.y).max(c.y - b[3]).max(0.0)); if hypot(x, y) > r + m { return false; }
    !(hypot((c.x - b[0]).max(b[2] - c.x), (c.y - b[1]).max(b[3] - c.y)) < r - m)
}
fn line_circle(a: P, b: P, c: P, r: f64, mut f: impl FnMut(P, f64)) {
    let (d, g) = (sub(b, a), sub(a, c)); let (qa, qb, qc) = (dot(d, d), 2.0 * dot(g, d), dot(g, g) - r * r); if qa < 1e-9 { return; }
    let mut disc = qb * qb - 4.0 * qa * qc; if disc < -1e-9 * qa * r * r { return; } if disc < 0.0 { disc = 0.0; } let sq = disc.sqrt();
    let t = (-qb - sq) / (2.0 * qa); f(lerp(a, b, t), t); if sq > 1e-12 { let t = (-qb + sq) / (2.0 * qa); f(lerp(a, b, t), t); }
}
fn circle_circle(c1: P, r1: f64, c2: P, r2: f64, mut f: impl FnMut(P)) {
    let d = dist(c1, c2); if d < 1e-9 || d > r1 + r2 + 1e-9 || d < (r1 - r2).abs() - 1e-9 { return; }
    let a = (r1 * r1 - r2 * r2 + d * d) / (2.0 * d); let h = (r1 * r1 - a * a).max(0.0).sqrt(); let v = sub(c2, c1); let l = hypot(v.x, v.y); let u = if l < 1e-9 { p(0.0, 0.0) } else { p(v.x / l, v.y / l) };
    let m = add(c1, mul(u, a)); if h < 1e-12 { return f(m); } let n = mul(p(-u.y, u.x), h); f(add(m, n)); f(sub(m, n));
}
fn inside(t: f64) -> bool { t > -1e-9 && t < 1.0 + 1e-9 }
/// E.primInt: giao của hai nét
pub fn cross_in(x: &S, y: &S, f: &mut impl FnMut(P)) {
    match (*x, *y) {
        (S::L(a, b), S::L(c, d)) => if let Some((t, u)) = line_line(a, b, c, d) { if inside(t) && inside(u) { f(lerp(a, b, t)); } },
        (S::L(..), _) => cross_in(y, x, f),
        (S::C(c, r) | S::A(c, r, ..), S::L(a, b)) => line_circle(a, b, c, r, |q, t| if inside(t) && x.on(q) { f(q) }),
        (S::C(c, r) | S::A(c, r, ..), S::C(e, s) | S::A(e, s, ..)) => circle_circle(c, r, e, s, |q| if x.on(q) && y.on(q) { f(q) }),
    }
}
/// E.primIntExt: x kéo dài vô hạn (cả đường thẳng, cả vòng tròn) với y
pub fn cross_ext(x: &S, y: &S, f: &mut impl FnMut(P)) {
    match (*x, *y) {
        (S::L(a, b), S::L(c, d)) => if let Some((t, u)) = line_line(a, b, c, d) { if inside(u) { f(lerp(a, b, t)); } },
        (S::L(a, b), S::C(c, r) | S::A(c, r, ..)) => line_circle(a, b, c, r, |q, _| if y.on(q) { f(q) }),
        (S::C(c, r) | S::A(c, r, ..), S::L(a, b)) => line_circle(a, b, c, r, |q, t| if inside(t) { f(q) }),
        (S::C(c, r) | S::A(c, r, ..), S::C(e, s) | S::A(e, s, ..)) => circle_circle(c, r, e, s, |q| if y.on(q) { f(q) }),
    }
}

/// Hạn mức còn lại của lát đang chạy (một đơn vị cỡ vài chục ns)
pub struct Left(Cell<f64>);
impl Left { pub fn all() -> Left { Left(Cell::new(f64::INFINITY)) } fn take(&self, v: f64) { self.0.set(self.0.get() - v); } }
/// Đường cong kéo dài đã dựng cho một hộp
pub enum Cv { E { e: El, t: [f64; 2] }, S(Rc<Sp>) }
pub struct Crv { pub v: Cv, sz: OnceCell<f64>, it: OnceCell<Item> }
impl Crv {
    pub fn new(v: Cv) -> Crv { Crv { v, sz: OnceCell::new(), it: OnceCell::new() } }
    pub fn item(&self) -> &Item { self.it.get_or_init(|| match &self.v { Cv::E { e, .. } => Item::ellipse(e.clone()), Cv::S(s) => Item::spline(s.clone(), false) }) }
    fn bbox(&self) -> Bx {
        match &self.v { Cv::S(s) => s.bbox(), Cv::E { e, t } => {
            let v = p(-e.u.y, e.u.x); let at = |t: f64| { let (ca, sb) = (e.a * cos(t), e.b * sin(t)); p(e.c.x + e.u.x * ca + v.x * sb, e.c.y + e.u.y * ca + v.y * sb) }; let mut b = EMPTY;
            if !e.full { grow(&mut b, at(t[0])); grow(&mut b, at(t[1])); }
            for z in [atan2(e.b * v.x, e.a * e.u.x), atan2(e.b * v.y, e.a * e.u.y)] { for z in [norm_ang(z), norm_ang(z + std::f64::consts::PI)] { if e.full || norm_ang(z - t[0]) <= e.sw { grow(&mut b, at(z)); } } } b
        } }
    }
    /// Khung rộng hơn hoặc bằng khung thật, không phải chia điểm
    fn rough(&self) -> Bx { match &self.v { Cv::S(s) => hull(&s.c), Cv::E { e, .. } => { let r = e.a.abs().max(e.b.abs()); [e.c.x - r, e.c.y - r, e.c.x + r, e.c.y + r] } } }
    /// sizeOf
    pub fn size(&self) -> f64 { *self.sz.get_or_init(|| { let b = self.bbox(); (b[2] - b[0]).max(b[3] - b[1]).max(1e-9) }) }
    /// Các dây cung (E.prims); ok nhận khung của từng nhịp, false thì bỏ cả nhịp
    pub fn chords(&self, left: &Left, mut ok: impl FnMut(&Bx) -> bool, mut f: impl FnMut(P, P)) {
        let mut step = |a: P, b: P| if !eq(a, b, 1e-12) { f(a, b) };
        match &self.v {
            Cv::E { e, t } => {
                if !ok(&self.rough()) { return; } left.take(200.0); let v = p(-e.u.y, e.u.x); let sw = e.sw; let n = (720.0 * sw / TAU).ceil().max(16.0); let mut o: Option<P> = None;
                for i in 0..=n as usize { let t = t[0] + sw * i as f64 / n; let (ca, sb) = (e.a * cos(t), e.b * sin(t)); let q = p(e.c.x + e.u.x * ca + v.x * sb, e.c.y + e.u.y * ca + v.y * sb); if let Some(o) = o { step(o, q); } o = Some(q); }
            }
            Cv::S(s) => { // tail(): bậc 2, 8 nhịp, nhịp j có đỉnh dựng 2j … 2j + 2
                for j in 0..s.c.len() / 2 {
                    if !ok(&hull(&s.c[2 * j..2 * j + 3])) { continue; } left.take(60.0); let (a, b) = (s.k[2 * j + 2], s.k[2 * j + 3]); let mut o = s.at(a);
                    for i in 1..=64 { let q = s.at(if i == 64 { b } else { a + (b - a) * i as f64 / 64.0 }); step(o, q); o = q; }
                }
            }
        }
    }
}
enum Part { Ray(P, P), Arc(P, f64, f64, f64), El(Crv), Sp(Rc<Sp>, [P; 2]) }
#[derive(Default)]
pub struct Store { raw: Vec<f64>, simple: Vec<(f64, Part)>, curves: Vec<(f64, Part)>, at: Bx, tails: Vec<Option<[Option<Crv>; 2]>> }

pub fn load(inp: &[f64], st: &mut Store) -> bool {
    if st.raw.len() == inp.len() && st.raw == inp { return true; }
    *st = Store::default(); match read(inp, st) { Some(()) => { st.raw = inp.to_vec(); true } None => { *st = Store::default(); false } }
}
fn read(inp: &[f64], st: &mut Store) -> Option<()> {
    let mut r = Rd(inp, 0); let mut ch: Cache = Vec::new();
    while r.1 < inp.len() {
        let (k, id) = (r.n()? as i32, r.n()?);
        match k {
            0 => { let (a, b) = (r.p()?, r.p()?); if dist(a, b) > 1e-12 { st.simple.push((id, Part::Ray(a, b))); } }
            1 => { let (c, rr, a1, a2) = (r.p()?, r.n()?, r.n()?, r.n()?); if TAU - sweep(a1, a2) > 1e-9 { st.simple.push((id, Part::Arc(c, rr, a2, a1))); } }
            2 => {
                let (c, u, a, b, t1, t2) = (r.p()?, r.p()?, r.n()?, r.n()?, r.n()?, r.n()?); if sweep(t1, t2) >= TAU - 1e-9 { continue; }
                let sw = sweep(t2, t1); let full = sw >= TAU - 1e-9; let e = El { c, u, a, b, o: if full { 0.0 } else { t2 }, sw: if full { TAU } else { sw }, full }; st.curves.push((id, Part::El(Crv::new(Cv::E { e, t: [t2, t1] }))));
            }
            3 => { let closed = r.n()? != 0.0; ch.clear(); let s = r.spc(&mut ch)?; let u = s.dom(); let q = [s.at(u.0), s.at(u.1)]; if !closed && !eq(q[0], q[1], 1e-9) { st.curves.push((id, Part::Sp(s, q))); } }
            _ => return None,
        }
    }
    st.tails.resize_with(st.curves.len(), || None); Some(())
}

/// Đoạn đủ dài để từ q đi hết hộp b
fn far(q: P, b: &Bx) -> f64 { 1.01 * hypot((b[0] - q.x).abs().max((b[2] - q.x).abs()), (b[1] - q.y).abs().max((b[3] - q.y).abs())) + 1e-9 }
fn simple(x: &Part, b: &Bx) -> Option<S> { match *x { Part::Ray(a, q) => { let d = sub(q, a); Some(S::L(q, add(q, mul(d, far(q, b) / dist(a, q))))) } Part::Arc(c, r, a1, a2) => Some(S::A(c, r, a1, a2)), _ => None } }

pub fn ask(inp: &[f64], out: &mut Vec<f64>, st: &mut Store) { out.clear(); if go(inp, out, st).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>, st: &mut Store) -> Option<()> {
    let mut r = Rd(inp, 0); let (op, from, left, skip) = (r.n()? as i32, r.n()? as usize, Left(Cell::new(r.n()?)), r.n()?); let bx: Bx = [r.n()?, r.n()?, r.n()?, r.n()?];
    if st.at != bx { st.at = bx; for t in &mut st.tails { *t = None; } }
    let Store { simple: sm, curves, tails, .. } = st; let n = sm.len();
    // chạy qua các phần từ `from`; nét thẳng, cung trước, đường cong sau. Hết hạn mức thì trả về chỗ đang đứng
    macro_rules! walk { ($s:expr, $c:expr) => {{
        let (fs, fc) = ($s, $c); let mut i = from; let mut end = -1.0;
        while i < n + curves.len() {
            if left.0.get() <= 0.0 { end = i as f64; break; }
            if i < n { left.take(1.0); let (id, x) = &sm[i]; if *id != skip { if let Some(s) = simple(x, &bx) { fs(s); } } } else {
                let k = i - n; let (id, x) = &curves[k]; if *id != skip { match x {
                    Part::El(c) => fc(c),
                    Part::Sp(s, q) => { let tl = tails[k].get_or_insert_with(|| { left.take(10.0); [0, 1].map(|e| tail(s, e == 1, far(q[e], &bx)).filter(|t| t.c.iter().all(|q| q.x.is_finite() && q.y.is_finite())).map(|t| Crv::new(Cv::S(Rc::new(t))))) }); for c in tl.iter().flatten() { fc(c); } }
                    _ => {}
                } } left.take(5.0);
            }
            i += 1;
        }
        end
    }}; }
    match op {
        1 => {
            let (a, b, e2, z) = (r.p()?, r.p()?, r.n()? != 0.0, r.n()?); let d = sub(b, a); let l2 = dot(d, d); let l = l2.sqrt(); let ray = S::L(a, b); let it = ray.item(); let best = Cell::new(z);
            let take = |q: P| { let t = dot(sub(q, a), d) / l2; let o = best.get(); if if e2 { t > 1.0 + 1e-9 && (o.is_nan() || t < o) } else { t < -1e-9 && (o.is_nan() || t > o) } { best.set(t); } };
            let end = walk!(|s: S| cross_ext(&ray, &s, &mut |q| take(q)), |c: &Crv| c.chords(&left, |h| straddle(a, b, h, slack(h)), |u, v| cross_ext(&ray, &S::L(u, v), &mut |q| {
                // exact() dời điểm không quá 2e-3 cỡ đường cong: xa hơn kết quả đang có, hoặc nằm hẳn phía sau, thì khỏi tính
                let m = 2.1e-3 * c.size(); let t = dot(sub(q, a), d) / l2; let o = best.get(); if if e2 { t * l + m < l || t * l - m > o * l } else { t * l - m > 0.0 || t * l + m < o * l } { return; }
                left.take(60.0); take(exact(c.item(), &it, q, c.size(), false));
            })));
            out.extend([end, best.get()]);
        }
        2 => {
            let (c0, r0, a1, a2, e2, z) = (r.p()?, r.n()?, r.n()?, r.n()?, r.n()? != 0.0, (r.n()?, r.n()?)); let sw = sweep(a1, a2); let circ = S::C(c0, r0); let it = circ.item(); let best = Cell::new(z);
            let take = |q: P| { let a = ang(c0, q); let t = if e2 { norm_ang(a - a2) } else { norm_ang(a1 - a) }; let o = best.get(); if t > 1e-9 && t < TAU - sw && (o.0.is_nan() || t < o.0) { best.set((t, a)); } };
            let end = walk!(|s: S| cross_ext(&circ, &s, &mut |q| take(q)), |c: &Crv| c.chords(&left, |b| ring(c0, r0, b, slack(b)), |u, v| cross_ext(&circ, &S::L(u, v), &mut |q| { left.take(60.0); take(exact(c.item(), &it, q, c.size(), false)); })));
            let o = best.get(); out.extend([end, o.0, o.1]);
        }
        3 | 4 => {
            let hb: Bx = [r.n()?, r.n()?, r.n()?, r.n()?]; let cv = if r.n()? != 0.0 { let sz = r.n()?; Some((sz, Item::read(&mut r, &mut Vec::new())?)) } else { None };
            let pr: Vec<S> = r.l(6)?.chunks_exact(6).map(|s| match s[0] as i32 { 0 => S::L(p(s[1], s[2]), p(s[3], s[4])), 1 => S::C(p(s[1], s[2]), s[3]), _ => S::A(p(s[1], s[2]), s[3], s[4], s[5]) }).collect();
            // từng cụm 32 nét, từng nhóm 32 cụm: loại cả cụm theo khung bao
            let ch: Vec<(Bx, f64, &[S])> = pr.chunks(32).map(|l| { let mut b = EMPTY; for s in l { join(&mut b, &s.bbox()); } (b, slack(&b), l) }).collect();
            let gr: Vec<(Bx, f64, &[(Bx, f64, &[S])])> = ch.chunks(32).map(|l| { let mut b = EMPTY; for s in l { join(&mut b, &s.0); } (b, slack(&b), l) }).collect();
            let touch = |s: &S, f: &mut dyn FnMut(&S)| { for (b, m, g) in &gr { if s.near(b, *m) { for (b, m, l) in *g { if s.near(b, *m) { for q in *l { f(q); } } } } } };
            // đa tuyến (JS cũ tìm qua cây R): hai nét phải có khung bao chạm nhau
            let pb: Vec<Bx> = if op == 4 { pr.iter().map(|q| q.bbox()).collect() } else { vec![] }; let at = |q: &S| (q as *const S as usize - pr.as_ptr() as usize) / std::mem::size_of::<S>();
            let lap = |k: usize, b: &Bx| { let a = &pb[k]; a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1] };
            out.push(0.0); let o = RefCell::new(std::mem::take(out));
            let end = walk!(|s: S| {
                if !match s { S::C(c, r) | S::A(c, r, ..) => hit(&[c.x - r, c.y - r, c.x + r, c.y + r], &hb), _ => true } { return; } let sb = s.bbox(); if !hit(&sb, &hb) { return; }
                touch(&s, &mut |q| {
                    if op == 4 { let k = at(q); if lap(k, &sb) { cross_in(q, &s, &mut |x| o.borrow_mut().extend([k as f64, x.x, x.y])); } return; }
                    cross_in(q, &s, &mut |x| { let x = match &cv { Some((sz, c)) => exact(c, &s.item(), x, *sz, false), None => x }; o.borrow_mut().extend([x.x, x.y]); })
                });
            }, |c: &Crv| {
                let pre = |b: &Bx| gr.iter().any(|g| hit(&[g.0[0] - g.1, g.0[1] - g.1, g.0[2] + g.1, g.0[3] + g.1], b)); let rb = c.rough();
                if !hit(&rb, &hb) || !pre(&rb) { return; } left.take(20.0); if !hit(&c.bbox(), &hb) { return; }
                c.chords(&left, pre, |u, v| { let s = S::L(u, v); touch(&s, &mut |q| {
                    if op == 4 { let k = at(q); if lap(k, &s.bbox()) { cross_in(q, &s, &mut |x| { left.take(60.0); let x = refine(c.item(), &q.item(), x, c.size()); o.borrow_mut().extend([k as f64, x.x, x.y]); }); } return; }
                    cross_in(q, &s, &mut |x| { left.take(60.0); let x = match &cv { Some((sz, t)) => exact(t, c.item(), x, *sz, true), None => exact(c.item(), &q.item(), x, c.size(), false) }; o.borrow_mut().extend([x.x, x.y]); })
                }); });
            });
            *out = o.into_inner(); out[0] = end;
        }
        5 => {
            let b = Cell::new([r.n()?, r.n()?, r.n()?, r.n()?]); let put = |x: Bx| { let mut o = b.get(); join(&mut o, &x); b.set(o); };
            let end = walk!(|s: S| put(s.bbox()), |c: &Crv| { let (q, o) = (c.rough(), b.get()); if !(q[0] >= o[0] && q[1] >= o[1] && q[2] <= o[2] && q[3] <= o[3]) { left.take(20.0); put(c.bbox()); } });
            out.push(end); out.extend(b.get());
        }
        _ => return None,
    }
    Some(())
}
