//! OFFSET elip, spline như AutoCAD (trước đây ở js/crvoffset.js): đường song song đúng khoảng cách, phần tự giao bị cắt bỏ. Góc lõm giữ nhọn
//! (mỗi phía một spline), góc lồi nối bằng cung tròn; mỗi phần trơn cho ra một spline bậc 3 bám sát đường đúng.
//! JS (js/offset.js) chia đường gốc thành các phần có đạo hàm bậc hai liên tục rồi gửi sang.
use crate::geo::*;
use std::f64::consts::PI;

const MAXDEG: usize = 63;
/// B-spline không hữu tỉ
struct Bs { p: usize, k: Vec<f64>, c: Vec<P> }
impl Bs {
    fn span(&self, u: f64) -> usize {
        let (n, p, k) = (self.c.len(), self.p, &self.k); if u >= k[n] { let mut i = n - 1; while i > p && k[i] >= k[n] { i -= 1; } return i; }
        (p + k[p + 1..n].partition_point(|&x| u >= x)).min(n - 1)
    }
    fn at(&self, u: f64) -> P {
        let (p0, k) = (self.p, &self.k); let i = self.span(u); let mut w = [p(0.0, 0.0); MAXDEG + 1]; w[..=p0].copy_from_slice(&self.c[i - p0..=i]);
        for r in 1..=p0 { for j in (r..=p0).rev() { let i0 = i - p0 + j; let den = k[i0 + p0 - r + 1] - k[i0]; let a = if den == 0.0 { 0.0 } else { (u - k[i0]) / den }; let c = 1.0 - a; w[j] = p(c * w[j - 1].x + a * w[j].x, c * w[j - 1].y + a * w[j].y); } }
        w[p0]
    }
    /// Đường đạo hàm
    fn hodo(&self) -> Bs {
        let c = (1..self.c.len()).map(|i| { let h = self.k[i + self.p] - self.k[i]; let f = if h > 0.0 { self.p as f64 / h } else { 0.0 }; p((self.c[i].x - self.c[i - 1].x) * f, (self.c[i].y - self.c[i - 1].y) * f) }).collect();
        Bs { p: self.p - 1, k: self.k[1..self.k.len() - 1].to_vec(), c }
    }
}
/// Đường cùng đạo hàm bậc 1, 2
struct Chain(Bs, Bs, Option<Bs>);
impl Chain {
    fn new(a: Bs) -> Chain { let b = a.hodo(); let c = if a.p > 1 { Some(b.hodo()) } else { None }; Chain(a, b, c) }
    fn at(&self, u: f64) -> [P; 3] { [self.0.at(u), self.1.at(u), self.2.as_ref().map_or(p(0.0, 0.0), |c| c.at(u))] }
}
enum Fun { El { c: P, a: P, b: P }, Sp(Chain), Rat(Chain, Chain) }
/// Phần trơn của đường gốc trên [a, b]; br: các nút bên trong; us, ps: điểm rời
struct Part { f: Fun, a: f64, b: f64, br: Vec<f64>, us: Vec<f64> }
impl Part {
    /// Điểm, đạo hàm bậc 1, bậc 2
    fn f(&self, t: f64) -> [P; 3] {
        match &self.f {
            Fun::El { c, a, b } => { let (k, s) = (cos(t), sin(t)); let v = |m: f64, n: f64| p(a.x * m + b.x * n, a.y * m + b.y * n); let q = v(k, s); [p(c.x + q.x, c.y + q.y), v(-s, k), p(-q.x, -q.y)] }
            Fun::Sp(c) => c.at(t),
            Fun::Rat(n, w) => { let (n, d) = (n.at(t), w.at(t)); let k = d[0].x; let c = p(n[0].x / k, n[0].y / k); let c1 = p((n[1].x - d[1].x * c.x) / k, (n[1].y - d[1].x * c.y) / k); [c, c1, p((n[2].x - 2.0 * d[1].x * c1.x - d[2].x * c.x) / k, (n[2].y - 2.0 * d[1].x * c1.y - d[2].x * c.y) / k)] }
        }
    }
    fn dir(&self, u: f64) -> P {
        let mut d = self.f(u)[1]; let mut l = hypot(d.x, d.y);
        if !(l > 1e-12) { let h = (self.b - self.a) * 1e-6; d = self.f(u + if u - self.a < self.b - u { h } else { -h })[1]; l = hypot(d.x, d.y); if l == 0.0 || l.is_nan() { l = 1.0; } }
        p(d.x / l, d.y / l)
    }
}
struct Smp { a: P, b: P, i: usize, ua: f64, ub: f64 }
#[derive(Clone, Copy)]
struct Joint { n: usize, a: f64, v: P, sharp: bool }
/// Đường gốc đã chuẩn bị, dùng lại khi xem trước theo con trỏ (cùng đường, khác khoảng cách, phía); off: kết quả theo (phía, khoảng cách)
pub struct Src { key: Vec<f64>, parts: Vec<Part>, closed: bool, s: Vec<Smp>, joint: Vec<Option<Joint>>, sx: Option<bool>, off: Vec<(f64, f64, Vec<f64>)> }

struct Rd<'a>(&'a [f64], usize);
impl Rd<'_> {
    fn n(&mut self) -> Option<f64> { let x = *self.0.get(self.1)?; self.1 += 1; Some(x) }
    fn u(&mut self) -> Option<usize> { let x = self.n()?; if x >= 0.0 && x < 1e8 { Some(x as usize) } else { None } }
    fn l(&mut self) -> Option<Vec<f64>> { let n = self.u()?; let v = self.0.get(self.1..self.1 + n)?.to_vec(); self.1 += n; Some(v) }
    fn p(&mut self) -> Option<P> { Some(p(self.n()?, self.n()?)) }
}
/// Bố cục: kín, số phần; mỗi phần: a, b, số nút, nút…, loại (0 elip: tâm, nửa trục lớn, nửa trục nhỏ; 1 spline: bậc, số nút, nút…, số tọa độ, x, y…, số trọng số, w…)
fn source(key: &[f64]) -> Option<Src> {
    let mut r = Rd(key, 0); let closed = r.n()? != 0.0; let np = r.u()?; let mut parts = Vec::new();
    for _ in 0..np {
        let (a, b, br) = (r.n()?, r.n()?, r.l()?);
        let f = if r.n()? == 0.0 { Fun::El { c: r.p()?, a: r.p()?, b: r.p()? } } else {
            let (d, k, c, w) = (r.u()?, r.l()?, r.l()?, r.l()?); let n = c.len() / 2; if d < 1 || d > MAXDEG || n <= d || k.len() != n + d + 1 || !(w.is_empty() || w.len() == n) { return None; }
            let c = c.chunks_exact(2).map(|q| p(q[0], q[1])); let bs = |k: Vec<f64>, c: Vec<P>| Chain::new(Bs { p: d, k, c });
            if w.is_empty() { Fun::Sp(bs(k, c.collect())) } else { Fun::Rat(bs(k.clone(), c.zip(&w).map(|(q, w)| p(q.x * w, q.y * w)).collect()), bs(k, w.iter().map(|&x| p(x, 0.0)).collect())) }
        };
        parts.push(Part { f, a, b, br, us: Vec::new() });
    }
    if parts.is_empty() { return None; }
    let tot: usize = parts.iter().map(|q| q.br.len() + 1).sum(); let per = (6000 / tot).min(32).max(6); let mut s = Vec::new();
    for (i, q) in parts.iter_mut().enumerate() {
        let mut k = vec![q.a]; k.extend(&q.br); k.push(q.b); for w in k.windows(2) { for j in 0..per { q.us.push(w[0] + (w[1] - w[0]) * j as f64 / per as f64); } } q.us.push(q.b);
        let ps: Vec<P> = q.us.iter().map(|&u| q.f(u)[0]).collect(); for j in 0..ps.len() - 1 { s.push(Smp { a: ps[j], b: ps[j + 1], i, ua: q.us[j], ub: q.us[j + 1] }); }
    }
    let joint = (0..np).map(|i| { let n = if i + 1 < np { i + 1 } else if closed { 0 } else { return None }; let (s, t) = (parts[i].dir(parts[i].b), parts[n].dir(parts[n].a)); let a = atan2(cross(s, t), dot(s, t)); Some(Joint { n, a, v: parts[i].f(parts[i].b)[0], sharp: a.abs() > 1e-5 }) }).collect();
    Some(Src { key: key.to_vec(), parts, closed, s, joint, sx: None, off: Vec::new() })
}

struct Cubic { u: Vec<f64>, q: Vec<P>, m: Vec<P>, h: Vec<f64> }
/// Spline bậc 3 liền bậc hai qua các điểm, cho đạo hàm hai đầu (hệ ba đường chéo)
impl Cubic {
    fn new(u: Vec<f64>, q: Vec<P>, d0: P, d1: P) -> Cubic {
        let n = u.len() - 1; let h: Vec<f64> = u.windows(2).map(|w| w[1] - w[0]).collect(); let mut m = vec![p(0.0, 0.0); n + 1]; m[0] = d0; m[n] = d1; let (mut c, mut r) = (vec![0.0], vec![d0]);
        for i in 1..n {
            let (a, b, g) = (h[i], 2.0 * (h[i - 1] + h[i]), h[i - 1]); let k = b - a * c[i - 1]; let rh = |x0: f64, x1: f64, x2: f64| 3.0 * (h[i] * (x1 - x0) / h[i - 1] + h[i - 1] * (x2 - x1) / h[i]);
            c.push(g / k); let v = p((rh(q[i - 1].x, q[i].x, q[i + 1].x) - a * r[i - 1].x) / k, (rh(q[i - 1].y, q[i].y, q[i + 1].y) - a * r[i - 1].y) / k); r.push(v);
        }
        for i in (1..n).rev() { m[i] = p(r[i].x - c[i] * m[i + 1].x, r[i].y - c[i] * m[i + 1].y); }
        Cubic { u, q, m, h }
    }
    fn arms(&self, i: usize) -> (P, P) { let at = |q: P, v: P, k: f64| p(q.x + v.x * k, q.y + v.y * k); (at(self.q[i], self.m[i], self.h[i] / 3.0), at(self.q[i + 1], self.m[i + 1], -self.h[i] / 3.0)) }
    fn mid(&self, i: usize) -> P { let (a, b) = self.arms(i); let (s, e) = (self.q[i], self.q[i + 1]); p((s.x + 3.0 * a.x + 3.0 * b.x + e.x) / 8.0, (s.y + 3.0 * a.y + 3.0 * b.y + e.y) / 8.0) }
    fn spline(&self) -> Bs {
        let n = self.u.len() - 1; let mut c = vec![self.q[0], self.arms(0).0]; for i in 1..n { let (b1, b2) = self.arms(i); c.push(lerp(b1, b2, -self.h[i - 1] / self.h[i])); } c.push(self.arms(n - 1).1); c.push(self.q[n]);
        let mut k = vec![self.u[0]; 3]; k.extend(&self.u); k.extend([self.u[n]; 3]); Bs { p: 3, k, c }
    }
}

/// Phần của đường song song thô: đường dời của phần i, hoặc cung nối ở góc (tâm c, từ góc a0 quay chiều z)
struct El { arc: bool, i: usize, a: f64, b: f64, cusp: Vec<f64>, us: Vec<f64>, corner: bool, c: P, a0: f64, z: f64, far: bool, cut: Vec<f64> }
struct Ctx<'a> { x: &'a Src, d: f64, sg: f64 }
impl Ctx<'_> {
    fn sgof(&self, e: &El) -> f64 { if e.far { -self.sg } else { self.sg } }
    fn fac(q: &Part, u: f64, sd: f64) -> f64 { let [_, a, b] = q.f(u); let l = hypot(a.x, a.y); if l > 1e-12 { 1.0 - sd * cross(a, b) / (l * l * l) } else { 1.0 } }
    fn p(&self, e: &El, u: f64) -> P {
        if e.arc { let a = e.a0 + e.z * u; return p(e.c.x + cos(a) * self.d, e.c.y + sin(a) * self.d); }
        let q = &self.x.parts[e.i]; let (o, t, sd) = (q.f(u)[0], q.dir(u), self.sgof(e) * self.d); p(o.x - sd * t.y, o.y + sd * t.x)
    }
    fn dp(&self, e: &El, u: f64) -> P {
        if e.arc { let a = e.a0 + e.z * u; return p(-sin(a) * self.d * e.z, cos(a) * self.d * e.z); }
        let q = &self.x.parts[e.i]; let (a, k) = (q.f(u)[1], Self::fac(q, u, self.sgof(e) * self.d)); p(a.x * k, a.y * k)
    }
    /// Đường song song thô (far: phía bên kia, khi đường gốc tự cắt)
    fn build(&self, far: bool) -> Vec<El> {
        let sg = if far { -self.sg } else { self.sg }; let sd = sg * self.d; let mut l = Vec::new();
        for (i, q) in self.x.parts.iter().enumerate() {
            let fac = |u: f64| Self::fac(q, u, sd); let us = &q.us; let f: Vec<f64> = us.iter().map(|&u| fac(u)).collect(); let (mut cusp, mut add) = (Vec::new(), Vec::new());
            // điểm lùi (bán kính cong = d): thêm vào các điểm rời, chia mịn quanh đó
            let root = |mut a: f64, mut b: f64| { let fa = fac(a) > 0.0; for _ in 0..60 { let m = (a + b) / 2.0; if (fac(m) > 0.0) == fa { a = m; } else { b = m; } } (a + b) / 2.0 };
            let mut near = |z: f64, l: f64, r: f64| { cusp.push(z); add.push(z); let mut h = 1.0; for _ in 0..8 { h *= 0.5; add.push(z - (z - l) * h); add.push(z + (r - z) * h); } };
            for j in 0..us.len() - 1 { if (f[j] > 0.0) != (f[j + 1] > 0.0) { near(root(us[j], us[j + 1]), us[j], us[j + 1]); } }
            for j in 1..us.len() - 1 { if f[j] > 0.0 && f[j] < 0.5 && f[j] <= f[j - 1] && f[j] <= f[j + 1] && f[j - 1] > 0.0 && f[j + 1] > 0.0 {
                let (mut l, mut r) = (us[j - 1], us[j + 1]); for _ in 0..40 { let (m1, m2) = (l + (r - l) * 0.382, l + (r - l) * 0.618); if fac(m1) < fac(m2) { r = m2; } else { l = m1; } }
                let z = (l + r) / 2.0; if fac(z) < 0.0 { near(root(us[j - 1], z), us[j - 1], z); near(root(z, us[j + 1]), z, us[j + 1]); }
            } }
            let mut us = us.clone(); if !add.is_empty() { us.extend(add); us.sort_by(|a, b| cmp(*a, *b)); us.dedup(); }
            let j = self.x.joint[i].filter(|j| j.sharp); l.push(El { arc: false, i, a: q.a, b: q.b, cusp, us, corner: j.is_some(), c: p(0.0, 0.0), a0: 0.0, z: 0.0, far, cut: Vec::new() });
            if let Some(j) = j { let back = j.a.abs() > PI - 1e-9; if sg * j.a < 0.0 || back {
                let w = if back { -sg * PI } else { j.a }; let t = q.dir(q.b); let n = (w.abs() / 0.1).ceil().max(4.0);
                l.push(El { arc: true, i, a: 0.0, b: w.abs(), cusp: Vec::new(), us: (0..=n as usize).map(|k| w.abs() * k as f64 / n).collect(), corner: false, c: j.v, a0: atan2(sg * t.x, -sg * t.y), z: sign(w), far, cut: Vec::new() });
            } }
        }
        l
    }
    /// Các chỗ cắt: tự giao của phía này, và giao với phía bên kia
    fn crossings(&self, l: &mut [El], size: f64) {
        struct S { e: usize, j: usize, a: P, b: P, x0: f64, x1: f64, y0: f64, y1: f64 }
        let mut s: Vec<S> = Vec::new(); for (e, el) in l.iter_mut().enumerate() { el.cut = el.cusp.clone(); let el = &*el; let ps: Vec<P> = el.us.iter().map(|&u| self.p(el, u)).collect(); for j in 0..ps.len() - 1 { let (a, b) = (ps[j], ps[j + 1]); s.push(S { e, j, a, b, x0: a.x.min(b.x), x1: a.x.max(b.x), y0: a.y.min(b.y), y1: a.y.max(b.y) }); } }
        s.sort_by(|a, b| cmp(a.x0, b.x0)); let tol = 1e-9 * size;
        for i in 0..s.len() { for j in i + 1..s.len() {
            let (a, b) = (&s[i], &s[j]); if !(b.x0 <= a.x1) { break; } let same = a.e == b.e; let (pe, qe) = (&l[a.e], &l[b.e]);
            if a.y0 > b.y1 || b.y0 > a.y1 || (pe.far && qe.far) || (same && a.j.abs_diff(b.j) <= 1) { continue; }
            let Some((t, w)) = line_line(a.a, a.b, b.a, b.b) else { continue }; if t < -1e-6 || t > 1.0 + 1e-6 || w < -1e-6 || w > 1.0 + 1e-6 { continue; }
            if !same && [a.a, a.b].iter().any(|&m| [b.a, b.b].iter().any(|&n| dist(m, n) < tol)) { continue; } // hai phần liền nhau, chung đầu
            let (wu, wv) = (pe.us[a.j + 1] - pe.us[a.j], qe.us[b.j + 1] - qe.us[b.j]); let (u0, v0) = (pe.us[a.j] + wu * t, qe.us[b.j] + wv * w); let (mut u, mut v) = (u0, v0); let mut ok = false; let cl = |e: &El, t: f64| t.min(e.b).max(e.a);
            for _ in 0..25 {
                let f = sub(self.p(pe, u), self.p(qe, v)); if hypot(f.x, f.y) < 1e-12 * size { ok = true; break; } let (a, b) = (self.dp(pe, u), self.dp(qe, v)); let det = -a.x * b.y + a.y * b.x; if det.abs() < 1e-300 { break; }
                u = cl(pe, u - (-f.x * b.y + f.y * b.x) / det); v = cl(qe, v - (a.x * f.y - a.y * f.x) / det);
            }
            if !ok { ok = dist(self.p(pe, u), self.p(qe, v)) < 1e-9 * size; } if !ok || (u - u0).abs() > 3.0 * wu || (v - v0).abs() > 3.0 * wv || (same && (u - v).abs() < 1e-9 * (pe.b - pe.a)) { u = u0; v = v0; }
            let (e, g) = (a.e, b.e); l[e].cut.push(u); l[g].cut.push(v);
        } }
    }
    /// Spline bám đường el trên [a, b], chia thêm điểm tới khi lệch không quá tol
    fn fit(&self, el: &El, a: f64, b: f64, tol: f64) -> Bs {
        let mut k = vec![a]; if !el.arc { k.extend(self.x.parts[el.i].br.iter().filter(|&&x| x > a + 1e-9 * (b - a) && x < b - 1e-9 * (b - a))); } k.push(b); let mut u = Vec::new(); for w in k.windows(2) { u.push(w[0]); u.push((w[0] + w[1]) / 2.0); } u.push(b);
        let (d0, d1) = (self.dp(el, a), self.dp(el, b)); let mut q: Vec<P> = u.iter().map(|&x| self.p(el, x)).collect(); let mut round = 0;
        loop {
            let c = Cubic::new(u, q, d0, d1); let n = c.u.len(); let (mut v, mut w) = (Vec::with_capacity(n * 2), Vec::with_capacity(n * 2));
            for i in 0..n - 1 { v.push(c.u[i]); w.push(c.q[i]); let m = (c.u[i] + c.u[i + 1]) / 2.0; let e = self.p(el, m); if dist(e, c.mid(i)) > tol { v.push(m); w.push(e); } }
            round += 1; if v.len() == n - 1 || n > 1500 || round == 14 { return c.spline(); } v.push(b); w.push(c.q[n - 1]); u = v; q = w;
        }
    }
    fn run(&self) -> Vec<f64> {
        let (x, d, sg) = (self.x, self.d, self.sg); let mut bb = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY]; for s in &x.s { for q in [s.a, s.b] { bb = [bb[0].min(q.x), bb[1].min(q.y), bb[2].max(q.x), bb[3].max(q.y)]; } }
        let size = bb[2] - bb[0] + bb[3] - bb[1] + d; let mut l = self.build(false); let nl = l.len(); if x.sx == Some(true) { l.extend(self.build(true)); } self.crossings(&mut l, size); l.truncate(nl);
        let mut buf = Vec::new(); let mut ok = |el: &El, u: f64| x.nearest(self.p(el, u), 1e-3 * d, &mut buf).0 >= d * (1.0 - 1e-6) - 1e-9 * size; // đủ xa đường gốc, kể cả hai đầu mút hở (như AutoCAD)
        // các phần giữ lại của [a, b]: thường là cả đoạn hoặc không có gì; lẫn lộn (chỗ cắt bị sót) thì chia đôi tìm ranh giới
        let mut keep = |el: &El, a: f64, b: f64| -> Vec<(f64, f64)> {
            let t = [0.03, 0.17, 0.33, 0.5, 0.67, 0.83, 0.97].map(|t| a + (b - a) * t); let v = t.map(|u| ok(el, u)); if v.iter().all(|&v| v) { return vec![(a, b)]; } if !v.iter().any(|&v| v) { return Vec::new(); }
            let mut o = Vec::new(); let mut from = if v[0] { Some(a) } else { None };
            for i in 1..7 { if v[i] == v[i - 1] { continue; } let (mut l, mut r) = (t[i - 1], t[i]); for _ in 0..45 { let m = (l + r) / 2.0; if ok(el, m) == v[i - 1] { l = m; } else { r = m; } } if let Some(f) = from.take() { o.push((f, l)); } else { from = Some(r); } }
            if let Some(f) = from { o.push((f, b)); } o
        };
        struct Run { i: usize, a: f64, b: f64 }
        let mut runs: Vec<Run> = Vec::new();
        for (i, el) in l.iter().enumerate() {
            let w = el.b - el.a; let mut m: Vec<f64> = el.cut.iter().copied().filter(|&u| u > el.a + 1e-10 * w && u < el.b - 1e-10 * w).collect(); m.sort_by(|a, b| cmp(*a, *b)); let mut c = vec![el.a]; c.append(&mut m); c.push(el.b); let mut cur = false; // cur: đang nối tiếp phần cuối của runs
            for k in c.windows(2) {
                if k[1] - k[0] < 1e-9 * w { if cur { runs.last_mut().unwrap().b = k[1]; } continue; } let q = keep(el, k[0], k[1]); if q.is_empty() { cur = false; continue; }
                for q in q { if cur && q.0 == k[0] { runs.last_mut().unwrap().b = q.1; } else { runs.push(Run { i, a: q.0, b: q.1 }); cur = true; } } if runs.last().unwrap().b != k[1] { cur = false; }
            }
        }
        // các phần nối trơn: một spline
        let open = |r: &Run, q: &Run| { let (e, g) = (&l[r.i], &l[q.i]); !e.arc && !g.arc && !e.corner && r.b == e.b && q.a == g.a && q.i == (r.i + 1) % nl && (q.i > r.i || x.closed) };
        let mut g1: Vec<Vec<Run>> = Vec::new(); for r in runs { match g1.last_mut() { Some(g) if open(g.last().unwrap(), &r) => g.push(r), _ => g1.push(vec![r]) } }
        let mut ring = false; if x.closed && !g1.is_empty() && open(g1.last().unwrap().last().unwrap(), &g1[0][0]) { if g1.len() == 1 { ring = true; } else { let mut l = g1.pop().unwrap(); l.append(&mut g1[0]); g1[0] = l; } }
        let mut out = vec![0.0]; let _ = sg;
        for g in &g1 {
            let r = &g[0]; let e = &l[r.i];
            if e.arc { let (a, b) = (e.a0 + e.z * r.a, e.a0 + e.z * r.b); if (r.b - r.a) * d > 1e-7 * size { out[0] += 1.0; out.extend([0.0, e.c.x, e.c.y, norm_ang(if e.z > 0.0 { a } else { b }), norm_ang(if e.z > 0.0 { b } else { a })]); } continue; }
            let mut s = self.fit(e, r.a, r.b, 1e-6 * size);
            for r in &g[1..] { let t = self.fit(&l[r.i], r.a, r.b, 1e-6 * size); let sh = s.k[s.k.len() - 1] - t.k[0]; s.k.pop(); s.k.extend(t.k[4..].iter().map(|x| x + sh)); s.c.extend(&t.c[1..]); }
            let u0 = s.k[0]; for x in &mut s.k { *x -= u0; }
            let len: f64 = s.k.windows(2).filter(|w| w[1] > w[0]).map(|w| { let mut o = s.at(w[0]); (1..=4).map(|i| { let q = s.at(w[0] + (w[1] - w[0]) * i as f64 / 4.0); let v = dist(o, q); o = q; v }).sum::<f64>() }).sum(); if !(len > 1e-7 * size) { continue; }
            if ring { let n = s.c.len(); s.c[n - 1] = s.c[0]; } out[0] += 1.0; out.extend([1.0, ring as u8 as f64, s.k.len() as f64]); out.extend(&s.k); out.push(s.c.len() as f64); for q in &s.c { out.push(q.x); out.push(q.y); }
        }
        out
    }
}
impl Src {
    /// Điểm gần q nhất trên đường gốc → (khoảng cách, phần, tham số)
    fn nearest(&self, q: P, more: f64, dd: &mut Vec<f64>) -> (f64, usize, f64) {
        let mut bd = f64::INFINITY; dd.clear(); for s in &self.s { let v = dist(q, lerp(s.a, s.b, seg_t(q, s.a, s.b))); if v < bd { bd = v; } dd.push(v); }
        let mut best: Option<(f64, usize, f64)> = None; let lim = bd * (1.0 + 1e-3) + more;
        for (j, s) in self.s.iter().enumerate() {
            if dd[j] > lim || (j > 0 && dd[j - 1] < dd[j]) || (j + 1 < dd.len() && dd[j + 1] < dd[j]) { continue; } let c = &self.parts[s.i]; let w = s.ub - s.ua; let mut u = s.ua + w * seg_t(q, s.a, s.b);
            for _ in 0..12 { let [o, a, b] = c.f(u); let r = sub(o, q); let (g, h) = (dot(r, a), dot(a, a) + dot(r, b)); let st = if h > 1e-300 { g / h } else { 0.0 }; let n = (u - st.min(w).max(-w)).min(c.b).max(c.a); if (n - u).abs() <= 1e-14 * (1.0 + u.abs()) { break; } u = n; }
            let v = dist(c.f(u)[0], q); if best.is_none_or(|b| v < b.0) { best = Some((v, s.i, u)); }
        }
        best.unwrap_or((f64::INFINITY, 0, self.parts[0].a))
    }
    /// Phía offset: 1 = bên trái theo chiều đường, -1 = bên phải
    fn side(&self, q: P) -> f64 {
        let (_, i, u) = self.nearest(q, 0.0, &mut Vec::new()); let c = &self.parts[i]; let tol = 1e-7 * (c.b - c.a);
        let j = if u >= c.b - tol { self.joint[i] } else if u <= c.a + tol { self.joint.iter().flatten().find(|j| j.n == i).copied() } else { None };
        if let Some(j) = j { if j.sharp { return if j.a > 0.0 { -1.0 } else { 1.0 }; } } if cross(c.dir(u), sub(q, c.f(u)[0])) > 0.0 { 1.0 } else { -1.0 }
    }
    /// Đường gốc có tự cắt không
    fn self_cross(&self) -> bool {
        let mut s: Vec<(usize, &Smp, [f64; 4])> = self.s.iter().enumerate().map(|(j, s)| (j, s, [s.a.x.min(s.b.x), s.a.y.min(s.b.y), s.a.x.max(s.b.x), s.a.y.max(s.b.y)])).collect(); s.sort_by(|a, b| cmp(a.2[0], b.2[0])); let n = s.len();
        for i in 0..n { for j in i + 1..n { let (a, b) = (&s[i], &s[j]); if !(b.2[0] <= a.2[2]) { break; } let k = a.0.abs_diff(b.0); if a.2[1] > b.2[3] || b.2[1] > a.2[3] || k <= 1 || (self.closed && k == n - 1) { continue; } if let Some((t, u)) = line_line(a.1.a, a.1.b, b.1.a, b.1.b) { if (0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u) { return true; } } } }
        false
    }
}

/// Vùng nhập: d, side x, side y, rồi đường gốc (xem source). Vùng xuất: số đường; mỗi đường: 0, tâm x, y, góc đầu, góc cuối (cung bán kính d)
/// hoặc 1, kín, số nút, nút…, số đỉnh, x, y… (spline bậc 3)
pub fn offset(inp: &[f64], out: &mut Vec<f64>, src: &mut Option<Src>) {
    out.clear(); out.push(0.0); if inp.len() < 5 || inp.iter().any(|x| !x.is_finite()) || !(inp[0] > 0.0) { return; } let (d, q, key) = (inp[0], p(inp[1], inp[2]), &inp[3..]);
    if src.as_ref().is_none_or(|s| s.key != key) { *src = source(key); } let Some(s) = src else { return }; let sg = s.side(q);
    if let Some(o) = s.off.iter().find(|o| o.0 == sg && o.1 == d) { out.clone_from(&o.2); return; }
    if s.sx.is_none() { s.sx = Some(s.self_cross()); } *out = Ctx { x: s, d, sg }.run(); if s.off.len() > 8 { s.off.clear(); } s.off.push((sg, d, out.clone()));
}
