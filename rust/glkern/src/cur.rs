//! Tính toán trên đường bất kỳ (đoạn thẳng, cung, elip, spline), trước đây ở js/curves.js: điểm gần nhất trên elip, giao điểm chính xác, FILLET / CHAMFER có đường cong,
//! kéo dài spline, nối thành spline, PEDIT Fit / Spline / Join. Cùng thứ tự phép tính với bản JS cũ → kết quả trùng từng bit.
use crate::geo::*;
use crate::spl::{eq, len, pts, put, Cache, Rd, Sp};
use std::f64::consts::PI;
use std::rc::Rc;

fn add(a: P, b: P) -> P { p(a.x + b.x, a.y + b.y) }
fn mul(a: P, s: f64) -> P { p(a.x * s, a.y * s) }
fn norm(a: P) -> P { let l = len(a); if l < 1e-9 { p(0.0, 0.0) } else { p(a.x / l, a.y / l) } }
fn ang(a: P, b: P) -> f64 { atan2(b.y - a.y, b.x - a.x) }
fn polar(c: P, a: f64, r: f64) -> P { p(c.x + cos(a) * r, c.y + sin(a) * r) }
fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }
fn near_p(t: f64, sw: f64) -> f64 { if t <= sw { t } else if t - sw < TAU - t { sw } else { 0.0 } }

/// Elip: tâm, trục đơn vị u, bán trục a, b, tham số đầu o, góc quét, đủ vòng
#[derive(Clone)]
pub struct El { pub c: P, pub u: P, pub a: f64, pub b: f64, pub o: f64, pub sw: f64, pub full: bool }
impl El {
    fn v(&self) -> P { p(-self.u.y, self.u.x) }
    fn at(&self, t: f64) -> P { let (ca, sb, v) = (self.a * cos(t), self.b * sin(t), self.v()); p(self.c.x + self.u.x * ca + v.x * sb, self.c.y + self.u.y * ca + v.y * sb) }
    /// Tham số gần q nhất: dò thô rồi Newton có chặn hai đầu
    pub fn near(&self, q: P) -> f64 {
        let (a, b, t0, sw, full) = (self.a, self.b, self.o, self.sw, self.full); let d = sub(q, self.c); let (x, y) = (dot(d, self.u), dot(d, self.v())); let n = (24.0 * sw / TAU).ceil().max(4.0); let dd = |t: f64| hypot(a * cos(t) - x, b * sin(t) - y); let at = |i: f64| t0 + sw * i / n;
        let (mut bi, mut bd) = (0.0, f64::INFINITY); for i in 0..=n as usize { let v = dd(at(i as f64)); if v < bd { bd = v; bi = i as f64; } }
        let (mut lo, mut hi, mut t) = (at(if full { bi - 1.0 } else { (bi - 1.0).max(0.0) }), at(if full { bi + 1.0 } else { (bi + 1.0).min(n) }), at(bi));
        for _ in 0..60 {
            if !(hi > lo) { break; } let (c, s) = (cos(t), sin(t)); let (ex, ey) = (a * c - x, b * s - y); let f = -a * s * ex + b * c * ey; let df = -a * c * ex + a * a * s * s - b * s * ey + b * b * c * c;
            if f > 0.0 { hi = t; } else { lo = t; } let mut m = if df > 0.0 { t - f / df } else { (lo + hi) / 2.0 }; if !(m >= lo && m <= hi) { m = (lo + hi) / 2.0; } let e = (m - t).abs() < 1e-15 * (1.0 + t.abs()); t = m; if e { break; }
        }
        if !full { for z in [t0, t0 + sw] { if dd(z) <= dd(t) { t = z; } } } norm_ang(t)
    }
}
pub enum Kd { L { a: P, b: P, d: P, l: f64 }, A { c: P, r: f64, o: f64, sw: f64, full: bool }, E(El), S { s: Rc<Sp>, u: (f64, f64), p: [P; 2], d: [P; 2], full: bool } }
/// Một đường: tham số t chạy trên cả phần kéo dài (đường thẳng, cả vòng tròn / elip, spline nối thêm đoạn thẳng theo tiếp tuyến)
pub struct Item { k: Kd, lo: f64, hi: f64 }
impl Item {
    pub fn line(a: P, b: P) -> Item { let l = dist(a, b); Item { k: Kd::L { a, b, d: mul(sub(b, a), 1.0 / l), l }, lo: 0.0, hi: l } }
    pub fn circle(c: P, r: f64) -> Item { Item { k: Kd::A { c, r, o: 0.0, sw: TAU, full: true }, lo: 0.0, hi: TAU } }
    pub fn ellipse(e: El) -> Item { Item { lo: 0.0, hi: e.sw, k: Kd::E(e) } }
    pub fn spline(s: Rc<Sp>, c: bool) -> Item { let u = s.dom(); let q = [s.at(u.0), s.at(u.1)]; Item { k: Kd::S { u, p: q, d: [s.d1(u.0), s.d1(u.1)], full: c || eq(q[0], q[1], 1e-9), s }, lo: u.0, hi: u.1 } }
    pub fn read(r: &mut Rd, cache: &mut Cache) -> Option<Item> {
        Some(match r.n()? as u8 {
            0 => Item::line(r.p()?, r.p()?),
            1 => { let (c, rr, o, sw, full) = (r.p()?, r.n()?, r.n()?, r.n()?, r.n()? != 0.0); Item { k: Kd::A { c, r: rr, o, sw, full }, lo: 0.0, hi: sw } }
            2 => { let e = El { c: r.p()?, u: r.p()?, a: r.n()?, b: r.n()?, o: r.n()?, sw: r.n()?, full: r.n()? != 0.0 }; Item { lo: 0.0, hi: e.sw, k: Kd::E(e) } }
            3 => { let c = r.n()? != 0.0; Item::spline(r.spc(cache)?, c) }
            _ => return None,
        })
    }
    fn full(&self) -> bool { match &self.k { Kd::L { .. } => false, Kd::A { full, .. } | Kd::S { full, .. } => *full, Kd::E(e) => e.full } }
    fn per(&self) -> bool { matches!(self.k, Kd::A { .. } | Kd::E(_)) }
    fn pt(&self, t: f64) -> P {
        match &self.k { Kd::L { a, d, .. } => add(*a, mul(*d, t)), Kd::A { c, r, o, .. } => polar(*c, o + t, *r), Kd::E(e) => e.at(e.o + t),
            Kd::S { s, u, p, d, .. } => if t < u.0 { add(p[0], mul(d[0], t - u.0)) } else if t > u.1 { add(p[1], mul(d[1], t - u.1)) } else { s.at(t) } }
    }
    fn d(&self, t: f64) -> P {
        match &self.k { Kd::L { d, .. } => *d, Kd::A { r, o, .. } => p(-sin(o + t) * r, cos(o + t) * r),
            Kd::E(e) => { let (c, s, v) = (cos(e.o + t), sin(e.o + t), e.v()); p(-e.u.x * e.a * s + v.x * e.b * c, -e.u.y * e.a * s + v.y * e.b * c) }
            Kd::S { s, u, d, .. } => if t <= u.0 { d[0] } else if t >= u.1 { d[1] } else { s.d1(t) } }
    }
    fn near(&self, q: P) -> f64 {
        match &self.k { Kd::L { a, d, l, .. } => { let v = dot(sub(q, *a), *d); if v.is_nan() { v } else { v.min(*l).max(0.0) } } Kd::A { c, o, sw, .. } => near_p(norm_ang(ang(*c, q) - o), *sw), Kd::E(e) => near_p(norm_ang(e.near(q) - e.o), e.sw), Kd::S { s, .. } => s.param(q) }
    }
    /// Điểm gần nhất
    pub fn proj(&self, q: P) -> P { match &self.k { Kd::E(e) => e.at(e.near(q)), Kd::S { s, .. } => s.at(s.param(q)), _ => self.pt(self.near(q)) } }
    /// Các tham số chia đường thành dây cung, kể cả phần kéo dài far
    fn us(&self, far: f64) -> Vec<f64> {
        let ring = |n: usize| (0..=n).map(|i| TAU * i as f64 / n as f64).collect();
        match &self.k { Kd::L { l, .. } => vec![-far, l + far], Kd::A { .. } => ring(256), Kd::E(_) => ring(360),
            Kd::S { s, u, d, full, .. } => { let kn = s.knots_in(u.0, u.1); let m = (3000.0 / kn.len() as f64).ceil().min(48.0).max(4.0); let mut o = Vec::new(); if !full { o.push(u.0 - far / len(d[0]).max(1e-12)); } for w in kn.windows(2) { for j in 0..m as usize { o.push(w[0] + (w[1] - w[0]) * j as f64 / m); } } o.push(u.1); if !full { o.push(u.1 + far / len(d[1]).max(1e-12)); } o } }
    }
}
/// Giao điểm chính xác của đường a với b, xuất phát từ giao điểm dây cung q; không hội tụ gần q thì trả lại q. ent: b là đối tượng (không phải cạnh nguyên thuỷ)
pub fn exact(i: &Item, j: &Item, q: P, sz: f64, ent: bool) -> P {
    let mut t = i.near(q); let mut w = if let Kd::L { .. } = j.k { dot(sub(q, j.pt(0.0)), j.d(0.0)) } else { j.near(q) };
    for _ in 0..40 {
        let (a, b) = (i.pt(t), j.pt(w)); let r = sub(b, a); let (u, v) = (i.d(t), j.d(w)); let dt = u.x * v.y - u.y * v.x; if hypot(r.x, r.y) <= 1e-13 * sz || !(dt.abs() > 1e-14 * len(u) * len(v)) { break; }
        let s = (r.x * v.y - r.y * v.x) / dt; t += s; w += (r.x * u.y - r.y * u.x) / dt; if !t.is_finite() || !w.is_finite() { return q; } if s.abs() * len(u) < 1e-15 * sz { break; }
    }
    let a = i.pt(t); if dist(a, j.pt(w)) < 1e-9 * sz && dist(a, q) < sz * 2e-3 { a } else if ent { q } else { refine(i, j, q, sz) }
}
/// Tinh chỉnh giao điểm gần đúng bằng cách chiếu luân phiên
pub fn refine(i: &Item, j: &Item, q: P, sz: f64) -> P {
    let on = |x: P| match &j.k { Kd::L { a, b, .. } => { let e = sub(*b, *a); let l2 = dot(e, e); lerp(*a, *b, if l2 < 1e-9 { 0.0 } else { dot(sub(x, *a), e) / l2 }) } Kd::A { c, r, .. } => polar(*c, ang(*c, x), *r), _ => j.proj(x) };
    let mut x = q; for _ in 0..60 { let a = i.proj(x); let b = on(a); let m = p((a.x + b.x) / 2.0, (a.y + b.y) / 2.0); if dist(a, b) < 1e-12 || dist(m, x) < 1e-13 { x = a; break; } x = m; } if dist(x, q) < sz * 1e-3 { x } else { q }
}

/// Phần giữ lại: chiều đi vào, miền còn lại, độ kéo dài, phía xa điểm chọn
#[derive(Clone, Copy)]
struct Kp { dir: f64, ab: Option<(f64, f64)>, ext: f64, far: bool }
fn keep(i: &Item, mut t: f64, q: f64) -> Vec<Kp> {
    let k = |dir: f64, a: f64, b: f64, ext: f64| Kp { dir, ab: Some((a, b)), ext, far: false }; let (lo, hi) = (i.lo, i.hi);
    if i.full() { let h = hi - lo; let f = if ((q - t) % h + h) % h <= h / 2.0 { 1.0 } else { -1.0 }; return vec![Kp { dir: f, ab: None, ext: 0.0, far: false }, Kp { dir: -f, ab: None, ext: 0.0, far: true }]; }
    if i.per() { t = (t % TAU + TAU) % TAU; } let e = 1e-9 * (hi - lo);
    if t > hi + e { let mut o = vec![k(-1.0, lo, t, t - hi)]; if i.per() { o.push(k(1.0, t - TAU, hi, TAU - t)); } return o; } if t < lo - e { return vec![k(1.0, t, hi, lo - t)]; }
    let (up, dn) = (k(1.0, t, hi, 0.0), k(-1.0, lo, t, 0.0)); vec![if t >= hi - e { dn } else if t <= lo + e { up } else if q >= t { up } else { dn }]
}
struct Fil { sc: f64, t1: P, t2: P, arc: Option<(P, f64, f64)>, k1: Kp, k2: Kp, t: f64, w: f64 }
/// Tâm cung bo là giao của hai đường song song cách R; phần giữ lại là phía có điểm chọn và cung bo phải nối trơn với cả hai
fn fillet(i: &Item, j: &Item, qa: P, qb: P, r: f64, sz: f64) -> Option<Fil> {
    let far = 2.0 * sz + 4.0 * r; let (pa, pb) = (i.near(qa), j.near(qb)); let mut sols: Vec<(f64, f64, P)> = Vec::new();
    let off = |k: &Item, s: f64, t: f64| { let q = k.pt(t); if s == 0.0 { return q; } let d = k.d(t); let mut l = hypot(d.x, d.y); if l == 0.0 || l.is_nan() { l = 1.0; } p(q.x - s * r * d.y / l, q.y + s * r * d.x / l) };
    let sg: &[f64] = if r > 1e-12 { &[1.0, -1.0] } else { &[0.0] }; let (iu, ju) = (i.us(far), j.us(far)); let (h1, h2) = ((i.hi - i.lo) * 1e-6, (j.hi - j.lo) * 1e-6); let hull = |v: &[P]| v.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, q| [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]);
    let gs: Vec<(Vec<P>, Vec<[f64; 4]>)> = sg.iter().map(|&s| { let b: Vec<P> = ju.iter().map(|&u| off(j, s, u)).collect(); let c = (0..b.len() - 1).step_by(16).map(|k| hull(&b[k..(k + 17).min(b.len())])).collect(); (b, c) }).collect(); // hộp bao từng nhóm 16 dây cung
    for &s1 in sg {
        let a: Vec<P> = iu.iter().map(|&u| off(i, s1, u)).collect();
        for (gi, &s2) in sg.iter().enumerate() {
            let (b, bx) = &gs[gi];
            for m in 0..a.len() - 1 {
                let (q, e) = (a[m], sub(a[m + 1], a[m])); let x = hull(&a[m..m + 2]); let miss = |o: &[f64; 4]| o[0] > x[2] || o[2] < x[0] || o[1] > x[3] || o[3] < x[1];
                for (ci, c) in bx.iter().enumerate() {
                    if miss(c) { continue; }
                    for n in ci * 16..(ci * 16 + 16).min(b.len() - 1) {
                        if miss(&hull(&b[n..n + 2])) { continue; } let f = sub(b[n + 1], b[n]); let den = e.x * f.y - e.y * f.x; if den.abs() < 1e-300 { continue; } let z = sub(b[n], q); let (u, v) = ((z.x * f.y - z.y * f.x) / den, (z.x * e.y - z.y * e.x) / den); if u < -1e-6 || u > 1.0 + 1e-6 || v < -1e-6 || v > 1.0 + 1e-6 { continue; }
                        let (mut t, mut w) = (iu[m] + (iu[m + 1] - iu[m]) * u, ju[n] + (ju[n + 1] - ju[n]) * v); let mut good = false;
                        for _ in 0..30 { // Newton: hai tâm trùng nhau
                            let r = sub(off(j, s2, w), off(i, s1, t)); if hypot(r.x, r.y) < 1e-12 * sz { good = true; break; }
                            let (a1, a0, b1, b0) = (off(i, s1, t + h1), off(i, s1, t - h1), off(j, s2, w + h2), off(j, s2, w - h2)); let (ax, ay, cx, cy) = ((a1.x - a0.x) / (2.0 * h1), (a1.y - a0.y) / (2.0 * h1), (b1.x - b0.x) / (2.0 * h2), (b1.y - b0.y) / (2.0 * h2)); let dt = ax * cy - ay * cx; if dt.abs() < 1e-300 { break; }
                            t += (r.x * cy - r.y * cx) / dt; w += (r.x * ay - r.y * ax) / dt; if !t.is_finite() || !w.is_finite() { break; }
                        }
                        if !good { good = t.is_finite() && w.is_finite() && { let r = sub(off(i, s1, t), off(j, s2, w)); hypot(r.x, r.y) < 1e-8 * sz }; } if good { sols.push((t, w, off(i, s1, t))); }
                    }
                }
            }
        }
    }
    let mut best: Option<Fil> = None; let one = |b: bool| if b { 1.0 } else { 0.0 }; let rel = |k: &Kp, i: &Item| if k.ext != 0.0 { k.ext / (i.hi - i.lo) } else { 0.0 };
    for (t, w, c) in sols { for k1 in keep(i, t, pa) { for k2 in keep(j, w, pb) {
        let (t1, t2) = (i.pt(t), j.pt(w)); let mut sc = dist(t1, qa) + dist(t2, qb) + 1e-3 * sz * (rel(&k1, i) + rel(&k2, j) + one(k1.far) + one(k2.far)); let mut arc = None;
        if r > 1e-12 {
            let (s, z) = (-k1.dir * cross(sub(t1, c), i.d(t)), k2.dir * cross(sub(t2, c), j.d(w))); if !(s * z > 0.0) || eq(t1, t2, 1e-9 * sz) { continue; } // cung phải nối trơn với cả hai phần giữ lại
            let (u, v) = (norm_ang(ang(c, t1)), norm_ang(ang(c, t2))); let (a1, a2) = if s > 0.0 { (u, v) } else { (v, u) }; arc = Some((c, a1, a2)); if sweep(a1, a2) > PI + 1e-9 { sc += 4.0 * r; }
        }
        if best.as_ref().is_none_or(|b| sc < b.sc) { best = Some(Fil { sc, t1, t2, arc, k1, k2, t, w }); }
    } } }
    best
}
const GL5: [(f64, f64); 5] = [(0.0, 128.0 / 225.0), (0.5384693101056831, 0.47862867049936647), (-0.5384693101056831, 0.47862867049936647), (0.906179845938664, 0.23692688505618908), (-0.906179845938664, 0.23692688505618908)];
/// Tham số cách t một đoạn dài d dọc theo đường về phía tham số end; None khi đoạn còn lại không dài hơn d
fn walk(i: &Item, us: &[f64], t: f64, end: f64, d: f64) -> Option<f64> {
    if d <= 1e-12 { return Some(t); } let g = if end > t { 1.0 } else { -1.0 }; let mut b: Vec<f64> = (0..=48).map(|k| t + (end - t) * k as f64 / 48.0).collect(); b.extend(us.iter().filter(|&&u| (u - t) * g > 0.0 && (end - u) * g > 0.0)); b.sort_by(|x, y| cmp(x * g, y * g)); b.dedup();
    let ln = |a: f64, b: f64| { let (m, h) = ((a + b) / 2.0, (b - a) / 2.0); h.abs() * GL5.iter().fold(0.0, |s, (x, w)| s + w * len(i.d(m + h * x))) }; let mut l = 0.0;
    for q in b.windows(2) { let e = ln(q[0], q[1]); if l + e > d { let (mut a, mut b) = (q[0], q[1]); for _ in 0..60 { let m = (a + b) / 2.0; if l + ln(q[0], m) > d { b = m; } else { a = m; } } return Some((a + b) / 2.0); } l += e; } None
}
/// CHAMFER: cắt đường i cách góc một đoạn dài d
fn cut(i: &Item, us: &[f64], t: f64, k: Kp, d: f64) -> Option<(P, Kp)> {
    let h = i.hi - i.lo; Some(match k.ab {
        None => { let u = walk(i, us, t, t + k.dir * h, d)?; (i.pt(i.lo + ((u - i.lo) % h + h) % h), k) }
        Some((a, b)) => { let u = if k.dir > 0.0 { walk(i, us, a, b, d)? } else { walk(i, us, b, a, d)? }; (i.pt(u), Kp { ab: Some(if k.dir > 0.0 { (u, b) } else { (a, u) }), ..k }) }
    })
}

/// Parabol ở đầu mút: q(h) = P + D·h + F·h²/2, h ≥ 0 đi ra ngoài: giữ nguyên tiếp tuyến và độ cong (số liệu đo từ AutoCAD 2027)
struct Tail(P, P, P);
impl Tail {
    fn of(s: &Sp, end: bool) -> Option<Tail> { let u = s.dom(); let (q, d, mut f) = s.d012(if end { u.1 } else { u.0 }); if s.p < 2 { f = p(0.0, 0.0); } if !(len(d) > 1e-12) || !(f.x + f.y).is_finite() { return None; } Some(Tail(q, if end { d } else { p(-d.x, -d.y) }, f)) }
    fn b(&self, a: f64, b: f64) -> P { let Tail(q, d, f) = self; p(q.x + d.x * (a + b) / 2.0 + f.x * a * b / 2.0, q.y + d.y * (a + b) / 2.0 + f.y * a * b / 2.0) }
}
/// Phần kéo dài của spline cho tới khi ra xa đầu mút hơn r (spline bậc 2, tham số h)
pub fn tail(s: &Sp, end: bool, r: f64) -> Option<Sp> {
    let t = Tail::of(s, end)?; let mut h = r / len(t.1) / 64.0; let out = |x: f64| { let d = sub(t.b(x, x), t.0); hypot(d.x, d.y) >= r && d.x * (t.1.x + t.2.x * x) + d.y * (t.1.y + t.2.y * x) > 0.0 };
    for _ in 0..200 { if out(h) { break; } h *= 1.5; } let (mut k, mut c, mut a) = (vec![0.0; 3], vec![t.b(0.0, 0.0)], 0.0); for i in (0..8).rev() { let b = h / (1 << i) as f64; c.extend([t.b(a, b), t.b(b, b)]); k.extend([b, b]); a = b; } k.push(h); Some(Sp::new(2, k, c, None))
}
/// Spline kéo dài thêm h (tham số) ở một đầu
fn grow(s: &Sp, end: bool, h: f64) -> Option<Sp> {
    let c = if end { s.clone() } else { s.rev() }.plain2()?; let pd = c.p; let t = Tail::of(&c, true)?; let q = [t.b(0.0, 0.0), t.b(0.0, h), t.b(h, h)];
    let bin = |m: i32, r: i32| if r < 0 || r > m { 0.0 } else { let mut v = 1.0; for i in 1..=r { v = v * (m - r + i) as f64 / i as f64; } v };
    let x = (0..=pd).map(|i| { if pd == 1 { return if i > 0 { q[2] } else { q[0] }; } let mut o = p(0.0, 0.0); for j in 0..=2 { let f = bin(2, j) * bin(pd as i32 - 2, i as i32 - j) / bin(pd as i32, i as i32); o.x += f * q[j as usize].x; o.y += f * q[j as usize].y; } o }).collect();
    let mut k = vec![0.0; pd + 1]; k.resize(2 * pd + 2, h); let j = Sp::join(&c, &Sp::new(pd, k, x, None))?; Some(if end { j } else { j.rev() })
}
/// Kéo dài spline hở thêm một đoạn thẳng tới điểm t
fn extend(s: &Sp, t: P, end: bool) -> Option<Sp> {
    let c = if end { s.clone() } else { s.rev() }; let u = c.k[c.k.len() - 1]; let q = c.c[c.c.len() - 1]; let (v, l) = (len(c.d1(u)), dist(q, t)); let d = if v > 1e-12 { l / v } else { l }; if !(l > 1e-12) { return None; }
    let mut k = vec![u; c.p + 1]; k.resize(2 * c.p + 2, u + d); let j = Sp::join(&c, &Sp::new(c.p, k, (0..=c.p).map(|i| lerp(q, t, i as f64 / c.p as f64)).collect(), None))?; Some(if end { j } else { j.rev() })
}

/// Đường hở → NURBS cùng hình, bậc ≥ 3
fn nurbs(i: &Item) -> Option<Sp> {
    match &i.k {
        Kd::L { .. } => None,
        Kd::S { s, .. } => { let (k, n) = (&s.k, s.c.len()); let mut r = if k[1] != k[s.p] || k[k.len() - 2] != k[n] { let u = s.dom(); s.sub(u.0, u.1)?.0 } else { (**s).clone() }; while r.p < 3 { r = r.elevate()?; } Some(r) }
        _ => { // cung: mỗi đoạn không quá 90°, bậc 3 có trọng số, tham số nút theo góc (như AutoCAD)
            let sw = i.hi; let n = (sw / (PI / 2.0) - 1e-9).ceil().max(1.0); let h = sw / n; let c = cos(h / 2.0); let w1 = (1.0 + 2.0 * c) / 3.0; let f = 2.0 * tan(h / 2.0) * c / (3.0 * w1); let (mut k, mut q, mut w) = (vec![0.0], vec![i.pt(0.0)], vec![1.0]);
            for m in 0..n as usize { let (u, v) = (m as f64 * h, (m + 1) as f64 * h); let (a, b, d, e) = (i.pt(u), i.pt(v), i.d(u), i.d(v)); k.extend([u; 3]); q.extend([p(a.x + d.x * f, a.y + d.y * f), p(b.x - e.x * f, b.y - e.y * f), b]); w.extend([w1, w1, 1.0]); } k.extend([sw; 4]); Some(Sp::new(3, k, q, Some(w)))
        }
    }
}
/// Một đường gồm nhiều mảnh nối tiếp (đa tuyến); mảnh là đoạn thẳng thì gửi hai đầu mút
fn whole(r: &mut Rd, cache: &mut Cache) -> Option<Option<Sp>> {
    let mut o: Option<Sp> = None; let mut bad = false; for _ in 0..r.n()? as usize {
        let q = if r.0.get(r.1) == Some(&0.0) { r.1 += 1; let (a, b) = (r.p()?, r.p()?); let f = |i: f64| p(a.x + (b.x - a.x) * i / 3.0, a.y + (b.y - a.y) * i / 3.0); Some(Sp::new(3, vec![0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0], vec![f(0.0), f(1.0), f(2.0), f(3.0)], None)) } else { nurbs(&Item::read(r, cache)?) };
        let (chk, a, t) = (r.n()?, r.p()?, r.n()?); let Some(mut q) = q else { bad = true; continue }; if chk != 0.0 && !eq(q.c[0], a, t) { q = q.rev(); } o = match o { Some(z) => { let j = Sp::join(&z, &q); if j.is_none() { bad = true; } j } None => Some(q) };
    } Some(if bad { None } else { o })
}
/// Nối các đường liền nhau thành một spline
fn to_spline(l: Vec<Sp>) -> Option<Sp> {
    let pm = l.iter().map(|s| s.p).max()?; let mut r: Option<Sp> = None; for mut s in l { while s.p < pm { s = s.elevate()?; } r = Some(match r { Some(z) => Sp::join(&z, &s)?, None => s }); }
    let mut r = r?; let o = r.k[0]; for x in &mut r.k { *x -= o; } if let Some(w) = &mut r.w { let a = w[0]; for x in w.iter_mut() { *x /= a; } if w.iter().all(|x| (x - 1.0).abs() < 1e-12) { r.w = None; } } let z = r.c.len() - 1; if eq(r.c[0], r.c[z], 1e-6) { r.c[z] = r.c[0]; } Some(r)
}

/* ---------- PEDIT Fit / Spline ---------- */
fn wrap(a: f64) -> f64 { let mut a = (a + PI) % TAU; if a <= 0.0 { a += TAU; } a - PI }
/// Hướng tiếp tuyến tại từng đỉnh khung như AutoCAD: đỉnh giữa lấy theo hai cạnh kề, nặng nhẹ theo độ gãy ở hai đỉnh bên; đầu mút đối xứng qua dây cung
fn dirs(q: &[P], tn: &[f64], closed: bool) -> Vec<f64> {
    type G3 = (f64, f64, f64); let n = q.len(); let seg = |i: usize| -> G3 { let d = sub(q[(i + 1) % n], q[i % n]); let l = hypot(d.x, d.y); (d.x / (l * l), d.y / (l * l), atan2(d.y, d.x)) }; let sn = |s: G3, t: G3| { let v = sin(t.2 - s.2).abs(); if v < 1e-9 { 0.0 } else { v } }; let nil = |a: f64| a == 0.0 || a.is_nan();
    let mix = |s: G3, t: G3, mut a: f64, mut b: f64| { if nil(a) && nil(b) { a = 1.0; b = 1.0; } let (x, y) = (a * s.0 + b * t.0, a * s.1 + b * t.1); if hypot(x, y) < 1e-12 * hypot(s.0, s.1) { s.2 } else { atan2(y, x) } };
    let mut o: Vec<f64> = (0..n).map(|i| { if !closed && (i == 0 || i == n - 1) { return 0.0; } let (s, t) = (seg(i + n - 1), seg(i)); let b = if closed || i > 1 { sn(seg(i + 2 * n - 2), s) } else { 1.0 }; let a = if closed || i + 2 < n { sn(t, seg(i + 1)) } else { 1.0 }; mix(s, t, a, b) }).collect();
    if !closed { if n < 3 { let a = seg(0).2; o[0] = a; o[1] = a; } else { let (a, b, y, z) = (seg(0), seg(1), seg(n - 3), seg(n - 2)); o[0] = 2.0 * a.2 - mix(a, b, 1.0, 1.0); o[n - 1] = 2.0 * z.2 - mix(y, z, 1.0, 1.0); } }
    for (o, t) in o.iter_mut().zip(tn) { if !t.is_nan() { *o = *t; } } o
}
/// Điểm nối của hai cung đi từ a (hướng ta) tới b (hướng tb) và hướng tại đó; None: đi thẳng
fn biarc(pa: P, pb: P, ta: f64, tb: f64) -> Option<(P, f64)> {
    let (l, c) = (dist(pa, pb), ang(pa, pb)); let (a, b) = (wrap(ta - c), wrap(tb - c)); let (sa, sb) = (sin(a), sin(b)); if sa.abs() < 1e-9 || sb.abs() < 1e-9 { return None; } let (x, mut y, mut m);
    if sa * sb < 0.0 { let (tp, tq) = (tan(a.abs() / 2.0), tan(b.abs() / 2.0)); x = l * tq / (tp + tq); y = sign(a) * x * tp; m = 0.0; }
    else { // chữ S: hai bán kính nghịch với sin góc lệch — (L − 2k·sp·sq)² + (k·S)² = (k·U)²
        let (s, u, v) = (sign(a), a.abs(), b.abs()); let (sp, sq, ss) = (sin(u), sin(v), sin(u + v)); let w = sp + sq; let (qa, qb, qc) = (4.0 * sp * sp * sq * sq + ss * ss - w * w, -4.0 * l * sp * sq, l * l);
        let r = if qa.abs() < 1e-14 { [-qc / qb, f64::NAN] } else { let d = (qb * qb - 4.0 * qa * qc).max(0.0).sqrt(); [(-qb - d) / (2.0 * qa), (-qb + d) / (2.0 * qa)] }; let k = r.iter().filter(|v| **v > 0.0).fold(f64::INFINITY, |a, b| a.min(*b)); if !k.is_finite() { return None; }
        let (r1, r2) = (k * sq, k * sp); let (c1, c2) = (p(r1 * sp, -r1 * cos(u)), p(l - r2 * sq, r2 * cos(v))); x = c1.x + (c2.x - c1.x) * r1 / (r1 + r2); y = c1.y + (c2.y - c1.y) * r1 / (r1 + r2); m = atan2(y - c1.y, x - c1.x) - PI / 2.0; y *= s; m *= s;
    }
    let (cc, sc) = (cos(c), sin(c)); Some((p(pa.x + x * cc - y * sc, pa.y + x * sc + y * cc), c + m))
}
/// Fit: mỗi cạnh → 0, hoặc 1 và đỉnh thêm, độ khum hai cung
fn fit(q: &[P], tn: &[f64], closed: bool, out: &mut Vec<f64>) {
    let n = q.len(); let d = dirs(q, tn, closed); let blg = |a: P, b: P, t: f64, mid: bool| { let c = ang(a, b); tan(if mid { wrap(t - c) } else { wrap(c - t) } / 2.0) };
    for i in 0..n { let (a, b) = (q[i], q[(i + 1) % n]); match if closed || i + 1 < n { biarc(a, b, d[i], d[(i + 1) % n]) } else { None } { Some((m, t)) => out.extend([1.0, m.x, m.y, blg(a, m, d[i], false), blg(m, b, t, false)]), None => out.extend([0.0; 5]) } }
}
/// Spline: đường B-spline đều theo khung, chia mỗi nhịp thành n đoạn thẳng
fn spline(q: &[P], closed: bool, deg: usize, n: usize) -> Vec<P> {
    let m = q.len(); let mut o = Vec::new();
    if closed { for i in 0..m { for j in 0..n { let u = j as f64 / n as f64; let v = 1.0 - u; let w: &[f64] = if deg == 2 { &[v * v / 2.0, (1.0 + 2.0 * u - 2.0 * u * u) / 2.0, u * u / 2.0] } else { &[v * v * v / 6.0, (3.0 * u * u * u - 6.0 * u * u + 4.0) / 6.0, (-3.0 * u * u * u + 3.0 * u * u + 3.0 * u + 1.0) / 6.0, u * u * u / 6.0] }; o.push(w.iter().enumerate().fold(p(0.0, 0.0), |s, (k, w)| { let q = q[(i + k) % m]; p(s.x + w * q.x, s.y + w * q.y) })); } } }
    else { let mut q = q.to_vec(); if m == 3 && deg == 3 { q.insert(1, q[1]); } let (l, k) = (q.len(), q.len() - deg); let mut kn = vec![0.0; deg + 1]; for j in 1..k { kn.push(j as f64 / k as f64); } kn.extend(vec![1.0; deg + 1]); let s = Sp::new(deg, kn, q, None); for i in 0..=k * n { o.push(if i == 0 { s.c[0] } else if i == k * n { s.c[l - 1] } else { s.at(i as f64 / (k * n) as f64) }); } }
    o
}

/* ---------- PEDIT Join ---------- */
#[derive(Clone, Copy)]
struct V { q: P, b: f64, s: f64, w: f64 }
struct Pl { i: usize, v: Vec<V>, closed: bool, from: Vec<usize> }
fn rev(v: &[V]) -> Vec<V> { let n = v.len(); (0..n).map(|i| { let q = v[n - 1 - i].q; if i + 1 < n { let s = v[n - 2 - i]; V { q, b: -s.b, s: s.w, w: s.s } } else { V { q, b: 0.0, s: 0.0, w: 0.0 } } }).collect() }
/// Đoạn cuối: đường thẳng hoặc đường tròn (tâm, bán kính, chiều) chứa nó
struct End { a: P, b: P, bl: f64, c: Option<(P, f64, f64)> }
impl End {
    fn new(v: &[V], tail: bool) -> Option<End> {
        let n = v.len(); if n < 2 { return None; } let (a, b, bl) = if tail { (v[n - 2].q, v[n - 1].q, v[n - 2].b) } else { (v[1].q, v[0].q, -v[0].b) };
        let c = if bl == 0.0 || bl.is_nan() { None } else { let g = (1.0 - bl * bl) / (4.0 * bl); let c = p((a.x + b.x) / 2.0 - (b.y - a.y) * g, (a.y + b.y) / 2.0 + (b.x - a.x) * g); Some((c, dist(c, a), if bl > 0.0 { 1.0 } else { -1.0 })) }; Some(End { a, b, bl, c })
    }
    /// Độ khum mới khi kéo / cắt đoạn cuối tới x
    fn to(&self, x: P) -> Option<f64> {
        if dist(self.a, x) < 1e-9 { return None; } let Some((c, _, s)) = self.c else { return if dot(sub(x, self.a), sub(self.b, self.a)) > 0.0 { Some(0.0) } else { None } };
        let old = 4.0 * atan(self.bl.abs()); let al = ang(c, self.a); let n = if s > 0.0 { norm_ang(ang(c, x) - al) } else { norm_ang(al - ang(c, x)) }; if n < 1e-9 || (n - old).abs() > PI { None } else { Some(s * tan(n / 4.0)) }
    }
}
fn cross_ends(s: &End, t: &End) -> Vec<P> {
    let lin = |l: &End, c: P, r: f64| { let d = norm(sub(l.b, l.a)); let f = sub(c, l.a); let (m, h) = (dot(f, d), cross(d, f)); let z = r * r - h * h; if z < 0.0 { return vec![]; } let q = z.sqrt(); vec![add(l.a, mul(d, m - q)), add(l.a, mul(d, m + q))] };
    match (&s.c, &t.c) {
        (None, None) => { let (d, f) = (sub(s.b, s.a), sub(t.b, t.a)); let dn = cross(d, f); if dn.abs() < 1e-12 * len(d) * len(f) { vec![] } else { vec![add(s.a, mul(d, cross(sub(t.a, s.a), f) / dn))] } }
        (Some(c), None) => lin(t, c.0, c.1), (None, Some(c)) => lin(s, c.0, c.1),
        (Some(a), Some(b)) => { let d = dist(a.0, b.0); if !(d > 1e-12) { return vec![]; } let m = (d * d + a.1 * a.1 - b.1 * b.1) / (2.0 * d); let z = a.1 * a.1 - m * m; if z < 0.0 { return vec![]; } let u = mul(sub(b.0, a.0), 1.0 / d); let o = add(a.0, mul(u, m)); let n = mul(p(-u.y, u.x), z.sqrt()); vec![add(o, n), sub(o, n)] }
    }
}
/// Hai đầu gặp nhau ở đâu: điểm, độ khum mới của hai đoạn cuối
type Meet = Option<(P, f64, f64)>;
struct Jo { ext: bool, add: bool, fz: f64, eps: f64 }
impl Jo {
    fn meet(&self, s: &End, t: &End) -> Meet { let mut b: Option<(f64, P, f64, f64)> = None; for x in cross_ends(s, t) { let m = dist(x, s.b).max(dist(x, t.b)); if m > self.fz + 1e-9 || b.is_some_and(|b| b.0 <= m) { continue; } if let (Some(u), Some(v)) = (s.to(x), t.to(x)) { b = Some((m, x, u, v)); } } b.map(|b| (b.1, b.2, b.3)) }
    /// Nối được không: None không; Some((None, false)) đầu trùng nhau; Some((gặp nhau, _)); Some((None, true)) thêm đoạn nối
    fn link(&self, a: &[V], at: bool, b: &[V], bt: bool, gap: f64) -> Option<(Meet, bool)> {
        if gap <= self.eps { return Some((None, false)); } if self.fz == 0.0 { return None; }
        if self.ext { if let (Some(s), Some(t)) = (End::new(a, at), End::new(b, bt)) { if let Some(m) = self.meet(&s, &t) { return Some((Some(m), false)); } } } if self.add && gap <= self.fz + 1e-9 { Some((None, true)) } else { None }
    }
    /// Cách nối tốt nhất của cặp (a, b): khoảng hở, thứ tự thử
    fn pair(&self, a: &Pl, b: &Pl) -> Option<(f64, usize)> {
        if a.closed || b.closed { return None; } let e = |v: &[V], t: usize| v[if t == 1 { v.len() - 1 } else { 0 }].q; let mut best: Option<(f64, usize)> = None;
        for (c, (ta, tb)) in CB.iter().enumerate() { let g = dist(e(&a.v, *ta), e(&b.v, *tb)); if g.is_nan() || (g > self.eps && g > 2.0 * self.fz + 1e-9) || best.is_some_and(|b| b.0 <= g) { continue; } let ok = if *ta == 1 { self.link(&a.v, true, &b.v, *tb == 1, g) } else { self.link(&b.v, *tb == 1, &a.v, false, g) }; if ok.is_some() { best = Some((g, c)); } } best
    }
    fn run(&self, l: &mut Vec<Pl>) {
        let n = l.len(); let mut dead = vec![false; n]; type B = Option<(f64, usize, usize)>;
        let row = |l: &[Pl], dead: &[bool], i: usize| -> B { let mut b: B = None; for j in i + 1..n { if !dead[j] { if let Some((g, c)) = self.pair(&l[i], &l[j]) { if b.is_none_or(|b| g < b.0) { b = Some((g, j, c)); } } } } b };
        let mut best: Vec<B> = (0..n).map(|i| row(l, &dead, i)).collect(); // cặp tốt nhất của từng đường với các đường sau nó: chỉ tính lại phần vừa đổi
        loop {
            let mut m: Option<(f64, usize)> = None; for i in 0..n { if let (false, Some(b)) = (dead[i], best[i]) { if m.is_none_or(|m| b.0 < m.0) { m = Some((b.0, i)); } } } let Some((gap, i)) = m else { break }; let (_, j, c) = best[i].unwrap(); let (ta, tb) = CB[c];
            let q = if tb == ta { rev(&l[j].v) } else { l[j].v.clone() }; let a = std::mem::take(&mut l[i].v); let (mut x, mut y) = if ta == 1 { (a, q) } else { (q, a) };
            if let Some((mt, mid)) = self.link(&x, true, &y, false, gap) { self.weld(&mut x, &mut y, mt); if mid { let n = x.len(); let w = if n > 1 { x[n - 2].w } else { 0.0 }; x[n - 1].s = w; x[n - 1].w = w; } else { x.pop(); } } x.extend(y); l[i].v = x; let f = std::mem::take(&mut l[j].from); l[i].from.extend(f); dead[j] = true;
            best[i] = row(l, &dead, i); for k in 0..j { if dead[k] || k == i { continue; } match best[k] { Some(b) if b.1 == i || b.1 == j => best[k] = row(l, &dead, k), b if k < i => if let Some((g, c)) = self.pair(&l[k], &l[i]) { if b.is_none_or(|b| g < b.0 || (g == b.0 && i < b.1)) { best[k] = Some((g, i, c)); } }, _ => {} } }
        }
        let mut z = 0; l.retain(|_| { z += 1; !dead[z - 1] });
        for a in l.iter_mut() { // khép kín
            let n = a.v.len(); if n < 3 || (n == 3 && a.v[0].b == 0.0 && a.v[1].b == 0.0) { continue; } let gap = dist(a.v[n - 1].q, a.v[0].q); if gap > self.eps && (a.from.len() < 2 || gap > 2.0 * self.fz + 1e-9) || !(n > 3 || gap <= self.eps) { continue; }
            let Some((mt, mid)) = self.link(&a.v, true, &a.v, false, gap) else { continue }; a.closed = true; if mid { let w = a.v[n - 2].w; a.v[n - 1].s = w; a.v[n - 1].w = w; } else { if let Some((x, b1, b2)) = mt { a.v[n - 2].b = b1; a.v[0].q = x; a.v[0].b = -b2; } a.v.pop(); }
        }
    }
    /// Kéo đuôi x và đầu y tới chỗ gặp nhau
    fn weld(&self, x: &mut [V], y: &mut [V], m: Meet) { if let Some((q, b1, b2)) = m { let n = x.len(); x[n - 2].b = b1; x[n - 1].q = q; y[0].q = q; y[0].b = -b2; if let Some(e) = y.last_mut() { *e = V { q: e.q, b: 0.0, s: 0.0, w: 0.0 }; } } }
}
const CB: [(usize, usize); 4] = [(1, 0), (1, 1), (0, 1), (0, 0)];

/// 1 elip gần q nhất (x, y, đường) → t, x, y | 2 giao điểm chính xác (x, y, cỡ, b là đối tượng, a, b) → x, y | 3 chiếu luân phiên (x, y, cỡ, a, b) → x, y
/// | 4 FILLET, 5 CHAMFER (qa, qb, cỡ, R | d1, d2, a, b) → 1, T1, T2, có cung, tâm, a1, a2, 2 × (dir, có miền, a, b, ext, far); 2: khoảng vát quá dài
/// | 6 phần kéo dài (end, R, spline) | 7 kéo dài theo tham số (end, h, spline) | 8 kéo dài tới điểm (end, x, y, spline) → spline | 9 đạo hàm (u, spline) → d1, d2
/// | 10 nối thành spline (chuẩn hoá, n, (đảo, số mảnh, mảnh…)…) → spline | 11 PEDIT Fit (kín, n, (x, y, tiếp tuyến)…) | 12 PEDIT Spline (kín, bậc, chia, điểm…) → điểm
/// | 13 PEDIT Join (kéo, thêm, fuzz, eps, n, (số đỉnh, (x, y, b, rộng đầu, cuối)…)…) → n, (gốc, kín, số nguồn, nguồn…, số đỉnh, đỉnh…)…. Rỗng: không làm được
pub fn run(inp: &[f64], out: &mut Vec<f64>, cache: &mut Cache) { out.clear(); if go(inp, out, cache).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>, ch: &mut Cache) -> Option<()> {
    let mut r = Rd(inp, 0); let r = &mut r; let op = r.n()? as u8;
    match op {
        1 => { let q = r.p()?; let Kd::E(e) = Item::read(r, ch)?.k else { return None }; let t = e.near(q); let z = e.at(t); out.extend([t, z.x, z.y]); }
        2 | 3 => { let (q, sz) = (r.p()?, r.n()?); let ent = op == 2 && r.n()? != 0.0; let (a, b) = (Item::read(r, ch)?, Item::read(r, ch)?); let z = if op == 2 { exact(&a, &b, q, sz, ent) } else { refine(&a, &b, q, sz) }; out.extend([z.x, z.y]); }
        4 | 5 => {
            let (qa, qb, sz, d1, d2) = (r.p()?, r.p()?, r.n()?, r.n()?, r.n()?); let (a, b) = (Item::read(r, ch)?, Item::read(r, ch)?); let mut f = fillet(&a, &b, qa, qb, if op == 4 { d1 } else { 0.0 }, sz)?;
            if op == 5 { let far = 2.0 * sz; match (cut(&a, &a.us(far), f.t, f.k1, d1), cut(&b, &b.us(far), f.w, f.k2, d2)) { (Some(u), Some(v)) => { f.t1 = u.0; f.k1 = u.1; f.t2 = v.0; f.k2 = v.1; } _ => { out.push(2.0); return Some(()); } } }
            let (c, a1, a2) = f.arc.unwrap_or_default(); out.extend([1.0, f.t1.x, f.t1.y, f.t2.x, f.t2.y, f.arc.is_some() as u8 as f64, c.x, c.y, a1, a2]); for k in [f.k1, f.k2] { let (a, b) = k.ab.unwrap_or_default(); out.extend([k.dir, k.ab.is_some() as u8 as f64, a, b, k.ext, k.far as u8 as f64]); }
        }
        6 => { let (e, d) = (r.n()? != 0.0, r.n()?); put(out, &tail(&*r.spc(ch)?, e, d)?); }
        7 => { let (e, h) = (r.n()? != 0.0, r.n()?); put(out, &grow(&*r.spc(ch)?, e, h)?); }
        8 => { let (e, t) = (r.n()? != 0.0, r.p()?); put(out, &extend(&*r.spc(ch)?, t, e)?); }
        9 => { let u = r.n()?; let (_, d, f) = r.spc(ch)?.d012(u); out.extend([d.x, d.y, f.x, f.y]); }
        10 => { let nm = r.n()? != 0.0; let mut l = Vec::new(); for _ in 0..r.n()? as usize { let v = r.n()? != 0.0; let s = whole(r, ch)??; l.push(if v { s.rev() } else { s }); } put(out, &if nm { to_spline(l)? } else { l.pop()? }); }
        11 => { let c = r.n()? != 0.0; let l = r.l(3)?; let q: Vec<P> = l.chunks_exact(3).map(|q| p(q[0], q[1])).collect(); let t: Vec<f64> = l.chunks_exact(3).map(|q| q[2]).collect(); if q.len() < 2 { return None; } fit(&q, &t, c, out); }
        12 => { let (c, d, n) = (r.n()? != 0.0, r.n()? as usize, r.n()? as usize); let q = r.pts()?; if q.len() < 3 || !(2..=3).contains(&d) || !(1..=1000).contains(&n) { return None; } pts(out, &spline(&q, c, d, n)); }
        13 => {
            let j = Jo { ext: r.n()? != 0.0, add: r.n()? != 0.0, fz: r.n()?, eps: r.n()? }; let mut l = Vec::new(); for i in 0..r.n()? as usize { let v: Vec<V> = r.l(5)?.chunks_exact(5).map(|q| V { q: p(q[0], q[1]), b: q[2], s: q[3], w: q[4] }).collect(); if v.is_empty() { return None; } l.push(Pl { i, v, closed: false, from: vec![i] }); }
            j.run(&mut l); out.push(l.len() as f64); for a in &l { out.extend([a.i as f64, a.closed as u8 as f64, a.from.len() as f64]); out.extend(a.from.iter().map(|&x| x as f64)); out.push(a.v.len() as f64); for v in &a.v { out.extend([v.q.x, v.q.y, v.b, v.s, v.w]); } }
        }
        _ => return None,
    }
    Some(())
}
