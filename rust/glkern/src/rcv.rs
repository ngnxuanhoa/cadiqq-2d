//! Cạnh cong thật (elip, spline) của vùng: REGION, UNION, SUBTRACT, INTERSECT, BOUNDARY, MASSPROP.
//! Vùng có hai lớp: các vòng đỉnh + độ khum (xấp xỉ bằng cung tròn, dùng để vẽ, chọn và xét quan hệ trong / ngoài), và các đường cong thật đi kèm.
//! Phép hợp, trừ, giao tính trên đường cong thật (arr.rs; vùng chỉ có đoạn thẳng, cung tròn: rbool.rs), mỗi mảnh nhớ nó thuộc đường cong nào, từ tham số nào; `finish` ghép các mảnh liền nhau và chỉnh đầu mút.
//!
//! Dạng vùng (vào và ra): [số vòng, từng vòng: n, n × (x y b), m, m × (đỉnh đầu, số cạnh, đường cong)]; đường cong đi theo chiều của vòng.
//! Đường cong: [0, cx cy, ux uy, vx vy, t0, t1] = c + u·cos t + v·sin t (t0 < t1); [1, spline như spl.rs].
use crate::arr;
use crate::geo::*;
use crate::rbool::{solve, Tag};
use crate::reg::V;
use crate::spl::{self, Rd, Sp};

#[derive(Clone)]
pub enum Cv { E { c: P, u: P, v: P, t0: f64, t1: f64 }, S(Sp) }
const G: [(f64, f64); 4] = [(0.1834346424956498, 0.3626837833783620), (0.5255324099163290, 0.3137066458778873), (0.7966664774136267, 0.2223810344533745), (0.9602898564975363, 0.1012285362903763)];

impl Cv {
    fn read(r: &mut Rd) -> Option<Cv> { if r.n()? == 0.0 { Some(Cv::E { c: r.p()?, u: r.p()?, v: r.p()?, t0: r.n()?, t1: r.n()? }) } else { Some(Cv::S(r.sp()?.plain2()?)) } }
    fn put(&self, o: &mut Vec<f64>) { match self { Cv::E { c, u, v, t0, t1 } => o.extend([0.0, c.x, c.y, u.x, u.y, v.x, v.y, *t0, *t1]), Cv::S(s) => { o.push(1.0); spl::put(o, s); } } }
    pub fn dom(&self) -> (f64, f64) { match self { Cv::E { t0, t1, .. } => (*t0, *t1), Cv::S(s) => s.dom() } }
    pub fn at(&self, t: f64) -> P { match self { Cv::E { c, u, v, .. } => { let (a, b) = (cos(t), sin(t)); p(c.x + u.x * a + v.x * b, c.y + u.y * a + v.y * b) } Cv::S(s) => s.at(t) } }
    pub fn d(&self, t: f64) -> P { match self { Cv::E { u, v, .. } => { let (a, b) = (cos(t), sin(t)); p(v.x * a - u.x * b, v.y * a - u.y * b) } Cv::S(s) => if s.w.is_none() { s.d1(t) } else { s.d012(t).1 } } }
    pub fn rev(&self) -> Cv { match self { Cv::E { c, u, v, t0, t1 } => Cv::E { c: *c, u: *u, v: p(-v.x, -v.y), t0: -t1, t1: -t0 }, Cv::S(s) => Cv::S(s.rev()) } }
    fn sub(&self, a: f64, b: f64) -> Option<Cv> { match self { Cv::E { c, u, v, .. } => Some(Cv::E { c: *c, u: *u, v: *v, t0: a, t1: b }), Cv::S(s) => { let (x, y) = s.dom(); let e = (y - x) * 1e-10; if a <= x + e && b >= y - e { return Some(self.clone()); } Some(Cv::S(s.sub(a.max(x), b.min(y))?.0)) } } }
    fn closed(&self) -> bool { let (a, b) = self.dom(); match self { Cv::E { .. } => b - a >= TAU - 1e-9, _ => { let (s, e) = (self.at(a), self.at(b)); dist(s, e) <= 1e-9 * (1.0 + s.x.abs() + s.y.abs()) } } }
    /// Góc của q trên elip (không xét khoảng t0…t1), đã kéo về điểm gần nhất
    fn turn(&self, q: P) -> f64 {
        let Cv::E { c, u, v, .. } = self else { return 0.0 }; let w = sub(q, *c); let k = cross(*u, *v); let mut t = atan2(cross(*u, w) / k, cross(w, *v) / k);
        for _ in 0..8 { let (f, d) = (sub(self.at(t), q), self.d(t)); let dd = p(c.x - self.at(t).x, c.y - self.at(t).y); let h = dot(d, d) + dot(f, dd); if h <= 0.0 { break; } let s = dot(f, d) / h; t -= s; if s.abs() < 1e-15 { break; } } t
    }
    /// Tham số gần q nhất trong khoảng của đường
    pub fn param(&self, q: P) -> f64 {
        let (a, b) = self.dom(); match self {
            Cv::E { .. } => { let t = a + norm_ang(self.turn(q) - a); if t <= b { t } else if t - b < a + TAU - t { b } else { a } }
            Cv::S(s) => { let mut t = s.param(q); for _ in 0..6 { let (x, d, dd) = s.d012(t); let f = sub(x, q); let h = dot(d, d) + dot(f, dd); if !(h > 0.0) { break; } let n = (t - dot(f, d) / h).max(a).min(b); if dist(s.at(n), q) > dist(x, q) { break; } let k = (n - t).abs(); t = n; if k <= 1e-15 * (1.0 + t.abs()) { break; } } for e in [a, b] { if dist(s.at(e), q) <= dist(s.at(t), q) { t = e; } } t }
        }
    }
    /// Các tham số chia đường (kể cả hai đầu)
    pub fn grid(&self) -> Vec<f64> {
        let (a, b) = self.dom(); let mut g = vec![a]; match self {
            Cv::E { u, v, .. } => { let h = TAU / 128.0; let f = 0.5 * atan2(2.0 * dot(*u, *v), dot(*u, *u) - dot(*v, *v)); let mut k = ((a - f) / h).ceil(); for _ in 0..1 << 14 { let t = f + k * h; if !(t <= b - h * 1e-3) { break; } if t > a + h * 1e-3 { g.push(t); } k += 1.0; } }
            Cv::S(s) => { let k = s.knots_in(a, b); let n = if s.p < 2 { 1 } else if k.len() > 64 { 6 } else { 16 }; for w in k.windows(2) { for j in 1..=n { g.push(w[0] + (w[1] - w[0]) * j as f64 / n as f64); } } g.pop(); }
        } g.push(b); g
    }
    /// Độ khum của cung tròn qua ba điểm của đường tại a, giữa, b
    fn bulge(&self, a: f64, b: f64, q: P, z: P) -> f64 { let m = self.at((a + b) / 2.0); let (d, e) = (sub(m, q), sub(z, m)); let k = tan(atan2(cross(d, e), dot(d, e)) / 2.0); if k.abs() < 1e-10 { 0.0 } else { k } }
    pub fn boxed(&self) -> [f64; 4] { let mut b = NOBOX; for t in self.grid() { grow(&mut b, self.at(t)); } let m = (b[2] - b[0]).max(b[3] - b[1]) * 0.02 + 1e-9; [b[0] - m, b[1] - m, b[2] + m, b[3] + m] }
}
pub const NOBOX: [f64; 4] = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
pub fn grow(b: &mut [f64; 4], q: P) { *b = [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]; }
pub fn has(b: &[f64; 4], q: P) -> bool { q.x >= b[0] && q.x <= b[2] && q.y >= b[1] && q.y <= b[3] }

/// Một cạnh: điểm đầu, độ khum (đoạn thẳng, cung tròn) hoặc đường cong thật
#[derive(Clone)]
pub struct Ed { pub p: P, pub b: f64, pub cv: Option<Cv> }
pub type Reg = Vec<Vec<Ed>>;
pub fn read(r: &mut Rd) -> Option<Reg> {
    let m = r.n()? as usize; let mut o = vec![];
    for _ in 0..m {
        let v: Vec<Ed> = r.l(3)?.chunks_exact(3).map(|q| Ed { p: p(q[0], q[1]), b: q[2], cv: None }).collect(); let k = r.n()? as usize; let mut at: Vec<Option<(usize, Cv)>> = vec![None; v.len()];
        for _ in 0..k { let (i, n) = (r.n()? as usize, r.n()? as usize); let c = Cv::read(r)?; if n > 0 && i + n <= v.len() { at[i] = Some((n, c)); } }
        let (mut l, mut i) = (vec![], 0); while i < v.len() { if let Some((n, c)) = at[i].take() { l.push(Ed { p: v[i].p, b: 0.0, cv: Some(c) }); i += n; } else { l.push(v[i].clone()); i += 1; } } o.push(l);
    } Some(o)
}
/// Ghi vùng: chia lại từng đường cong thành các cung tròn ngắn
pub fn put(o: &mut Vec<f64>, g: &Reg) {
    o.push(g.len() as f64);
    for l in g {
        let (mut v, mut c, mut m): (Vec<f64>, Vec<f64>, usize) = (vec![], vec![], 0);
        for (i, e) in l.iter().enumerate() {
            let z = l[(i + 1) % l.len()].p; match &e.cv { None => v.extend([e.p.x, e.p.y, e.b]), Some(k) => {
                let g = k.grid(); let n = g.len() - 1; let q: Vec<P> = (0..=n).map(|j| if j == 0 { e.p } else if j == n { z } else { k.at(g[j]) }).collect(); c.extend([(v.len() / 3) as f64, n as f64]); k.put(&mut c); m += 1;
                for j in 0..n { v.extend([q[j].x, q[j].y, k.bulge(g[j], g[j + 1], q[j], q[j + 1])]); }
            } }
        }
        o.push((v.len() / 3) as f64); o.extend(v); o.push(m as f64); o.extend(c);
    }
}

/// Tích phân theo biên: diện tích, ∫x, ∫y, ∫y², ∫x², ∫xy quanh o; chu vi; khung bao
fn sums(g: &[Vec<Ed>], o: P) -> ([f64; 6], f64, [f64; 4]) {
    let (mut m, mut len, mut b) = ([0.0; 6], 0.0, NOBOX);
    let mut add = |x: f64, y: f64, dx: f64, dy: f64| { m[0] += (x * dy - y * dx) / 2.0; m[1] += x * x * dy / 2.0; m[2] -= y * y * dx / 2.0; m[3] -= y * y * y * dx / 3.0; m[4] += x * x * x * dy / 3.0; m[5] += (x * x * y * dy - x * y * y * dx) / 4.0; };
    for l in g { for (i, e) in l.iter().enumerate() {
        let n = l[(i + 1) % l.len()].p; grow(&mut b, e.p); let (q, z) = (sub(e.p, o), sub(n, o));
        if let Some(k) = &e.cv {
            let (a, c) = k.dom(); let s: Vec<f64> = match k { Cv::E { .. } => { let n = ((c - a) / (TAU / 32.0)).ceil().max(1.0); (0..=n as usize).map(|j| a + (c - a) * j as f64 / n).collect() } Cv::S(s) => { let w = s.knots_in(a, c); let mut v = vec![a]; for w in w.windows(2) { for j in 1..=4 { v.push(w[0] + (w[1] - w[0]) * j as f64 / 4.0); } } v } };
            for w in s.windows(2) { let h = (w[1] - w[0]) / 2.0; for (t, g) in G { for t in [-t, t] { let u = w[0] + h * (1.0 + t); let (x, d) = (sub(k.at(u), o), k.d(u)); add(x.x, x.y, d.x * g * h, d.y * g * h); len += hypot(d.x, d.y) * g * h; } } }
            let g = k.grid(); for j in 0..g.len() { grow(&mut b, k.at(g[j])); } // cực trị: tìm kiếm vàng quanh điểm chia ngoài cùng
            for (f, s) in [(1.0, 0), (-1.0, 0), (1.0, 1), (-1.0, 1)] { let v = |t: f64| { let q = k.at(t); f * if s == 0 { q.x } else { q.y } }; let j = (0..g.len()).max_by(|&x, &y| cmp(v(g[x]), v(g[y]))).unwrap_or(0); let (mut x, mut y) = (g[j.saturating_sub(1)], g[(j + 1).min(g.len() - 1)]); for _ in 0..60 { let (p, q) = (x + (y - x) * 0.382, x + (y - x) * 0.618); if v(p) > v(q) { y = q; } else { x = p; } } grow(&mut b, k.at((x + y) / 2.0)); }
        } else if e.b.abs() > 1e-12 && dist(q, z) > 0.0 {
            let (c, r) = bulge_arc(q, z, e.b); let w = 4.0 * atan(e.b); len += r * w.abs(); let a0 = atan2(q.y - c.y, q.x - c.x); let n = (w.abs() / (TAU / 8.0)).ceil().max(1.0); let h = w / n;
            for k in 0..n as usize { for (t, g) in G { for t in [-t, t] { let a = a0 + h * (k as f64 + (1.0 + t) / 2.0); let (sn, cs) = (sin(a), cos(a)); add(c.x + r * cs, c.y + r * sn, -r * sn * g * h / 2.0, r * cs * g * h / 2.0); } } }
            for (t, x) in [(0.0, p(r, 0.0)), (TAU / 4.0, p(0.0, r)), (TAU / 2.0, p(-r, 0.0)), (-TAU / 4.0, p(0.0, -r))] { let g = t - a0; if norm_ang(if w > 0.0 { g } else { -g }) < w.abs() { grow(&mut b, p(c.x + o.x + x.x, c.y + o.y + x.y)); } }
        } else { len += dist(q, z); for (t, w) in G { for t in [-t, t] { let u = (1.0 + t) / 2.0; add(q.x + (z.x - q.x) * u, q.y + (z.y - q.y) * u, (z.x - q.x) * w / 2.0, (z.y - q.y) * w / 2.0); } } }
    } } (m, len, b)
}
/// Đặc trưng hình học. Xuất: [diện tích, chu vi, minx, miny, maxx, maxy, trọng tâm x y, Ix, Iy, Ixy quanh gốc toạ độ, Ix, Iy, Ixy quanh trọng tâm]
pub fn mass(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); let Some(g) = read(&mut Rd(inp, 0)) else { return }; let Some(q) = g.iter().flatten().next().map(|e| e.p) else { return }; let b = sums(&g, q).2; let o = p((b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0); let (m, len, b) = sums(&g, o);
    let a = m[0]; let (gx, gy) = (m[1] / a, m[2] / a); let (ix, iy, xy) = (m[3] - a * gy * gy, m[4] - a * gx * gx, m[5] - a * gx * gy); let (cx, cy) = (gx + o.x, gy + o.y);
    out.extend([a, len, b[0], b[1], b[2], b[3], cx, cy, ix + a * cy * cy, iy + a * cx * cx, xy + a * cx * cy, ix, iy, xy]);
}

/// Mảnh của một vòng sau khi gom: đường mang nó, tham số hai đầu (theo chiều đi; r: ngược chiều đường cong)
struct Pc { p: P, q: P, b: f64, id: usize, a: f64, z: f64 }
/// Vòng xấp xỉ có nhãn → vòng cạnh thật
fn finish(l: &[(V, Tag)], cv: &[Cv], tol: f64) -> Option<Vec<Ed>> {
    let n = l.len(); let mut w: Vec<Pc> = (0..n).map(|i| { let ((p, b), t) = l[i]; Pc { p, q: l[(i + 1) % n].0 .0, b, id: t.id, a: t.a, z: t.b } }).collect();
    // nối a → b nếu cùng một đường cong, liền tham số (elip tròn vòng: lệch đúng một vòng)
    let link = |x: &Pc, y: &Pc| -> Option<f64> {
        if x.id == 0 || x.id != y.id || (x.z - x.a) * (y.z - y.a) <= 0.0 { return None; } let c = &cv[x.id - 1]; let (s, e) = c.dom(); let d = x.z - y.a; let k = (e - s) * 1e-7; if d.abs() <= k { return Some(0.0); }
        if matches!(c, Cv::E { .. }) && c.closed() && (d.abs() - TAU).abs() <= k { Some(if d > 0.0 { TAU } else { -TAU }) } else { None } };
    if let Some(s) = (0..n).find(|&i| link(&w[(i + n - 1) % n], &w[i]).is_none()) { w.rotate_left(s); } else { let x = &w[0]; let c = &cv[x.id - 1]; let c = if x.a < x.z { c.clone() } else { c.rev() }; return Some(vec![Ed { p: c.at(c.dom().0), b: 0.0, cv: Some(c) }]); }
    let mut g: Vec<Pc> = vec![]; for x in w { if let Some(t) = g.last_mut() { if let Some(d) = link(t, &x) { t.z = x.z + d; t.q = x.q; continue; } } g.push(x); }
    // đầu mút: điểm chung đúng của hai đường mang hai mảnh kề nhau
    let n = g.len(); enum Ca { L(P, P), A(P, f64), C(usize) } let of = |x: &Pc| if x.id > 0 { Ca::C(x.id - 1) } else if x.b.abs() > 1e-12 { let (c, r) = bulge_arc(x.p, x.q, x.b); Ca::A(c, r) } else { Ca::L(x.p, sub(x.q, x.p)) };
    let ca: Vec<Ca> = g.iter().map(of).collect(); let ev = |c: &Ca, t: f64| match c { Ca::L(a, d) => (p(a.x + d.x * t, a.y + d.y * t), *d), Ca::A(c, r) => (p(c.x + r * cos(t), c.y + r * sin(t)), p(-r * sin(t), r * cos(t))), Ca::C(i) => (cv[*i].at(t), cv[*i].d(t)) };
    let back = |c: &Ca, q: P| match c { Ca::L(a, d) => dot(sub(q, *a), *d) / dot(*d, *d), Ca::A(c, _) => atan2(q.y - c.y, q.x - c.x), Ca::C(i) => cv[*i].param(q) };
    let node: Vec<P> = (0..n).map(|i| {
        let (x, y) = (&ca[(i + n - 1) % n], &ca[i]); let q = g[i].p; if n < 2 || !(matches!(x, Ca::C(_)) || matches!(y, Ca::C(_))) { return q; } let (mut s, mut t) = (back(x, q), back(y, q)); let off = dist(ev(x, s).0, q).max(dist(ev(y, t).0, q)); if off <= 1e-9 { return q; }
        // hai khúc nối tiếp của cùng một đường (từ hai vùng khác nhau): không có giao điểm để tính, giữ đỉnh
        let (da, db) = (ev(x, s).1, ev(y, t).1); if off <= tol * 4.0 && cross(da, db).abs() <= 1e-5 * hypot(da.x, da.y) * hypot(db.x, db.y) { return q; }
        if off > 1e-7 || !matches!((x, y), (Ca::C(i), Ca::C(j)) if i == j) { for _ in 0..40 { let ((a, da), (b, db)) = (ev(x, s), ev(y, t)); let f = sub(a, b); let k = cross(da, db); if f.x.abs() + f.y.abs() <= 1e-13 * (1.0 + a.x.abs() + a.y.abs()) { break; } if k.abs() <= 1e-9 * hypot(da.x, da.y) * hypot(db.x, db.y) { break; } s -= cross(f, db) / k; t -= cross(f, da) / k; }
            let (a, b) = (ev(x, s).0, ev(y, t).0); let inn = |c: &Ca, t: f64| if let Ca::C(i) = c { let (a, b) = cv[*i].dom(); let e = (b - a) * 1e-7; matches!(cv[*i], Cv::E { .. }) || (t >= a - e && t <= b + e) } else { true }; if dist(a, b) <= 1e-9 * (1.0 + a.x.abs() * 1e-3 + a.y.abs() * 1e-3) && dist(a, q) <= off * 50.0 + 1e-6 && inn(x, s) && inn(y, t) { return a; } }
        if off <= tol * 4.0 { return q; } if let Ca::C(_) = x { ev(x, back(x, q)).0 } else { ev(y, back(y, q)).0 }
    }).collect();
    let mut o: Vec<Ed> = vec![];
    for i in 0..n {
        let (a, b) = (node[i], node[(i + 1) % n]); let x = &g[i]; match &ca[i] {
            Ca::L(..) => { if dist(a, b) > tol { o.push(Ed { p: a, b: 0.0, cv: None }); } }
            Ca::A(c, _) => { let h = |q: P| atan2(q.y - c.y, q.x - c.x); let w0 = 4.0 * atan(x.b); let d = (h(b) - h(a)) - w0; let w = w0 + d - TAU * (d / TAU).round(); if dist(a, b) > tol || w.abs() > 1.0 { o.push(Ed { p: a, b: tan(w / 4.0), cv: None }); } }
            Ca::C(k) => {
                let c = &cv[*k]; let (d0, d1) = c.dom(); let snap = |q: P, near: f64| { let t = match c { Cv::E { .. } => { let t = c.turn(q); t + TAU * ((near - t) / TAU).round() } _ => { let t = c.param(q); if c.closed() && (t - near).abs() > (d1 - d0) / 2.0 { if t > near { d0 } else { d1 } } else { t } } }; if (t - near).abs() <= (d1 - d0) * 1e-9 { near } else { t } };
                let (s, t) = (snap(a, x.a), snap(b, x.z)); if (t - s) * (x.z - x.a) <= 0.0 || dist(a, b) <= tol && (t - s).abs() < (d1 - d0) * 1e-3 { continue; } let k = if s < t { c.sub(s, t)? } else { c.sub(t, s)?.rev() }; o.push(Ed { p: a, b: 0.0, cv: Some(k) });
            }
        }
    }
    // hai cung liền nhau của cùng một elip (từ hai vùng khác nhau): một cung
    let mut i = 0; while o.len() > 1 && i < o.len() {
        let j = (i + 1) % o.len(); let m = match (&o[i].cv, &o[j].cv) { (Some(x @ Cv::E { c, u, v, t0, t1 }), Some(y @ Cv::E { t0: s0, t1: s1, .. })) => {
            let d = s1 - s0; let fit = [0.1, 0.35, 0.6, 0.85, 1.0].iter().all(|f| { let q = y.at(s0 + d * f); dist(x.at(x.turn(q)), q) <= tol }); let (a, b) = (x.d(*t1), y.d(*s0));
            if fit && dot(a, b) > 0.0 && cross(a, b).abs() < 1e-6 * hypot(a.x, a.y) * hypot(b.x, b.y) { let e = t1 + norm_ang(x.turn(y.at(*s1)) - t1); let e = if e - t0 > TAU - 1e-7 { t0 + TAU } else { e }; if e > *t1 + 1e-9 { Some(Cv::E { c: *c, u: *u, v: *v, t0: *t0, t1: e }) } else { None } } else { None } } _ => None };
        if let Some(m) = m { o[i].cv = Some(m); o.remove(j); if j < i { i -= 1; } } else { i += 1; }
    }
    if o.len() < 2 && !o.first().is_some_and(|e| e.cv.as_ref().is_some_and(|c| c.closed())) { return Some(vec![]); } Some(o)
}
fn size(g: &[Reg]) -> Option<f64> { let mut m = 1.0f64; for e in g.iter().flatten().flatten() { if !(e.p.x.is_finite() && e.p.y.is_finite() && e.b.is_finite()) { return None; } m = m.max(e.p.x.abs()).max(e.p.y.abs()); } Some(m) }
fn worth(l: &[Ed], tol: f64) -> bool { if l.is_empty() { return false; } let (m, s, _) = sums(&[l.to_vec()], l[0].p); m[0].abs() > tol * s }

/// Hợp, giao, trừ. Nhập: [phép: 0 hợp, 1 giao, 2 trừ; số vùng của nhóm đầu (phép trừ); số vùng; từng vùng]. Vật liệu nằm bên trái chiều đi của mỗi vòng. Xuất: [1, vùng] hoặc [0]
pub fn boolean(inp: &[f64], out: &mut Vec<f64>) { out.clear(); match bool0(inp) { Some(g) => { out.push(1.0); put(out, &g); } None => out.push(0.0) } }
fn bool0(inp: &[f64]) -> Option<Reg> {
    let mut r = Rd(inp, 0); let (op, first, n) = (r.n()? as usize, r.n()? as usize, r.n()? as usize); let rg: Vec<Reg> = (0..n).map(|_| read(&mut r)).collect::<Option<_>>()?; let tol = (size(&rg)? * 1e-12).max(1e-7);
    let cv: Vec<Cv> = rg.iter().flatten().flatten().filter_map(|e| e.cv.clone()).collect(); let flat: Vec<Vec<Vec<(V, Tag)>>> = if cv.is_empty() { rg.iter().map(|g| g.iter().map(|l| l.iter().map(|e| ((e.p, e.b), Tag::default())).collect()).collect()).collect() } else { vec![] };
    for k in [1.0, 10.0, 0.1, 100.0] { let t = tol * k; let r = if cv.is_empty() { solve(&flat, op, first, t) } else { arr::solve(&rg, &cv, op, first, t) }; if let Some(g) = r.and_then(|r| r.iter().map(|l| finish(l, &cv, t)).collect::<Option<Reg>>()) { return Some(g.into_iter().filter(|l| worth(l, t)).collect()); } } None
}
/// Vòng xấp xỉ (chia điểm trên các đường cong đã biết) → vòng cạnh thật. Nhập: [số đường cong, từng đường, vùng, từng vòng: n × (1: cạnh không nằm trên nét nào khác)].
/// Giao điểm dò được nằm trên dây cung chứ không đúng trên đường cong, nên cạnh không thuộc nét khác được nhận với dung sai rộng; đầu mút tính lại sau
fn recover(r: &mut Rd) -> Option<Reg> {
    let n = r.n()? as usize; let cv: Vec<Cv> = (0..n).map(|_| Cv::read(r)).collect::<Option<_>>()?; let g = read(r)?; let free: Vec<Vec<bool>> = g.iter().map(|l| l.iter().map(|_| r.n().unwrap_or(0.0) != 0.0).collect()).collect(); let tol = (size(std::slice::from_ref(&g))? * 1e-12).max(1e-7); let bx: Vec<[f64; 4]> = cv.iter().map(|c| c.boxed()).collect();
    g.iter().zip(&free).map(|(l, free)| {
        let m = l.len(); let mut par: Vec<Vec<Option<(f64, f64, f64)>>> = vec![]; for (c, b) in cv.iter().zip(&bx) { let t = (b[2] - b[0] + b[3] - b[1]) * 2e-5 + 1e-7; par.push(l.iter().map(|e| if has(b, e.p) { let u = c.param(e.p); let d = dist(c.at(u), e.p); if d <= t * 100.0 { Some((u, d, t)) } else { None } } else { None }).collect()); }
        let f: Vec<(V, Tag)> = (0..m).map(|i| { let j = (i + 1) % m; let (q, z) = (l[i].p, l[j].p); let h = dist(q, z); let mut t = Tag::default(); let mut best = f64::MAX;
            for (k, c) in cv.iter().enumerate() { let (Some((mut a, d0, t0)), Some((mut b, d1, _))) = (par[k][i], par[k][j]) else { continue }; if !free[i] && d0.max(d1) > t0 { continue; } let (s, e) = c.dom(); if c.closed() && (b - a).abs() > (e - s) / 2.0 { let w = e - s; if b > a { if b > e - w * 1e-7 { b = s; } else if a < s + w * 1e-7 { a = e; } else { continue; } } else if b < s + w * 1e-7 { b = e; } else if a > e - w * 1e-7 { a = s; } else { continue; } }
                if a == b { continue; } let d = l[i].b / 2.0; let o = p((q.x + z.x) / 2.0 + (z.y - q.y) * d, (q.y + z.y) / 2.0 - (z.x - q.x) * d); let d2 = dist(c.at((a + b) / 2.0), o); if d2 <= h * 0.03 || free[i] && d2 <= t0 * 100.0 { if d0 + d1 + d2 < best { best = d0 + d1 + d2; t = Tag { id: k + 1, a, b }; } } }
            ((q, l[i].b), t) }).collect();
        finish(&f, &cv, tol).filter(|l| !l.is_empty())
    }).collect()
}
/// 0 chia lại đường cong (vùng) → vùng | 1 nhận lại đường cong (xem `recover`) → vùng | 2 đường cong còn khớp các đỉnh (vùng) → 1 hoặc 0. Rỗng: không làm được
/// Phép phóng lệch: cung tròn thành cung elip thật
fn affine(g: Reg, m: &[f64; 6]) -> Reg {
    let ap = |q: P| p(m[0] * q.x + m[2] * q.y + m[4], m[1] * q.x + m[3] * q.y + m[5]); let vc = |q: P| p(m[0] * q.x + m[2] * q.y, m[1] * q.x + m[3] * q.y); let map = |c: &Cv| match c { Cv::E { c, u, v, t0, t1 } => Cv::E { c: ap(*c), u: vc(*u), v: vc(*v), t0: *t0, t1: *t1 }, Cv::S(s) => { let mut s = s.clone(); for q in &mut s.c { *q = ap(*q); } Cv::S(s) } };
    g.iter().map(|l| (0..l.len()).map(|i| { let e = &l[i]; let cv = match &e.cv { Some(c) => Some(map(c)), None if e.b.abs() > 1e-12 => { let (b, q) = (e.b, l[(i + 1) % l.len()].p); let h = (1.0 - b * b) / (4.0 * b); let z = p((e.p.x + q.x) / 2.0 - (q.y - e.p.y) * h, (e.p.y + q.y) / 2.0 + (q.x - e.p.x) * h); let (a, w, r) = (atan2(e.p.y - z.y, e.p.x - z.x), 4.0 * atan(b), dist(z, e.p));
        Some(map(&if w < 0.0 { Cv::E { c: z, u: p(r, 0.0), v: p(0.0, -r), t0: -a, t1: -a - w } } else { Cv::E { c: z, u: p(r, 0.0), v: p(0.0, r), t0: a, t1: a + w } })) } _ => None }; Ed { p: ap(e.p), b: 0.0, cv } }).collect()).collect()
}
/// Diện tích có dấu, độ sâu lồng nhau (0: vòng ngoài, 1: lỗ, 2: đảo trong lỗ…), vòng chứa trực tiếp (−1: không có) của từng vòng. Vào: số vòng, (n, x y b…)…
fn nest(r: &mut Rd, out: &mut Vec<f64>) -> Option<()> {
    let m = r.n()? as usize; let mut l: Vec<Vec<V>> = vec![]; for _ in 0..m { l.push(r.l(3)?.chunks_exact(3).map(|q| (p(q[0], q[1]), q[2])).collect()); } let ar: Vec<f64> = l.iter().map(|l| if l.is_empty() { 0.0 } else { crate::reg::area(l).0 }).collect();
    let a: Vec<Vec<P>> = l.iter().map(|l| { let mut o = vec![]; for (i, &(s, b)) in l.iter().enumerate() { o.push(s); if b.abs() > 1e-9 { let e = l[(i + 1) % l.len()].0; let (c, q) = bulge_arc(s, e, b); let (a0, a1) = (atan2(s.y - c.y, s.x - c.x), atan2(e.y - c.y, e.x - c.x)); let (a1, a2) = if b > 0.0 { (a0, a1) } else { (a1, a0) }; let w = crate::imp::sweep(norm_ang(a1), norm_ang(a2)); let n = o.len(); for k in 1..8 { let t = norm_ang(a1) + w * k as f64 / 8.0; o.push(p(c.x + cos(t) * q, c.y + sin(t) * q)); } if b < 0.0 { o[n..].reverse(); } } } o }).collect();
    let bb: Vec<[f64; 4]> = a.iter().map(|l| { let mut b = crate::imp::EMPTY; for &q in l { crate::imp::grow(&mut b, q); } b }).collect(); let within = |j: usize, q: P| { let b = &bb[j]; if q.x < b[0] || q.x > b[2] || q.y < b[1] || q.y > b[3] { return false; } let v = &a[j]; let mut c = false; let mut k = v.len() - 1; for i in 0..v.len() { let (s, e) = (v[i], v[k]); if (s.y > q.y) != (e.y > q.y) && q.x < (e.x - s.x) * (q.y - s.y) / (e.y - s.y) + s.x { c = !c; } k = i; } c };
    for i in 0..m { // vài cạnh, lấy theo số đông: hai vòng có thể chạm nhau đúng giữa một cạnh
        let (mut d, mut u) = (0.0, usize::MAX); let n = a[i].len(); if n > 0 { let q = [0, n / 3, 2 * n / 3].map(|k| { let (s, e) = (a[i][k], a[i][(k + 1) % n]); p((s.x + e.x) / 2.0 + (e.y - s.y) * 1e-9, (s.y + e.y) / 2.0 - (e.x - s.x) * 1e-9) });
            for j in 0..m { if j != i && ar[j].abs() > ar[i].abs() && { let t = within(j, q[0]); if within(j, q[1]) == t { t } else { within(j, q[2]) } } { d += 1.0; if u == usize::MAX || ar[j].abs() < ar[u].abs() { u = j; } } } }
        out.extend([ar[i], d, if u == usize::MAX { -1.0 } else { u as f64 }]);
    } Some(())
}
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if go(inp, out).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>) -> Option<()> {
    let mut r = Rd(inp, 1); match *inp.first()? as i32 {
        0 => { let g = read(&mut r)?; size(std::slice::from_ref(&g))?; put(out, &g); } 1 => put(out, &recover(&mut r)?), 3 => nest(&mut r, out)?,
        4 => { let m: [f64; 6] = [r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?]; let g = affine(read(&mut r)?, &m); size(std::slice::from_ref(&g))?; put(out, &g); }
        _ => { let m = r.n()? as usize; let mut ok = true; for _ in 0..m { let v: Vec<P> = r.l(3)?.chunks_exact(3).map(|q| p(q[0], q[1])).collect(); let k = r.n()? as usize;
            for _ in 0..k { let (i, n) = (r.n()? as usize, r.n()? as usize); let c = Cv::read(&mut r)?; if n == 0 || i + n > v.len() { ok = false; continue; } let (a, b) = c.dom(); let (q, z) = (v[i], v[(i + n) % v.len()]); let t = 1e-6 * (1.0 + q.x.abs() * 1e-5 + q.y.abs() * 1e-5); if dist(c.at(a), q) > t || dist(c.at(b), z) > t { ok = false; } for &q in &v[i + 1..i + n] { if dist(c.at(c.param(q)), q) > t { ok = false; break; } } } }
            out.push(if ok { 1.0 } else { 0.0 }); }
    } Some(())
}
