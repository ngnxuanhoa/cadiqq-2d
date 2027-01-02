//! Thuật toán spline (NURBS), trước đây ở js/curves.js: tham số gần nhất, chèn nút, đoạn con, nâng bậc, nối, dựng đường qua điểm, ghép các đường nằm trên nhau (OVERKILL).
//! Cùng thứ tự phép tính với bản JS cũ → kết quả trùng từng bit.
//!
//! Vùng nhập: việc, tham số…; spline: bậc, số nút, nút…, số đỉnh, x y…, số trọng số, w…. Vùng xuất: rỗng nếu không làm được, không thì như ghi ở `run`.
use crate::fitc::{self, Raw};
pub use crate::fitc::{eq, len};
use crate::geo::*;
use crate::ovk::Boxes;
use crate::same::carry;
use std::cell::OnceCell;
use std::rc::Rc;

const MAXDEG: usize = 63;
#[derive(Clone, Default)]
pub struct Sp { pub p: usize, pub k: Vec<f64>, pub c: Vec<P>, pub w: Option<Vec<f64>>, smp: OnceCell<(Vec<f64>, Vec<P>)>, hd: OnceCell<Box<Sp>> }
pub type H3 = [f64; 3];
fn uniq(k: &[f64], ok: impl Fn(f64) -> bool) -> Vec<f64> { let mut o: Vec<f64> = Vec::new(); for &x in k { if ok(x) && o.last() != Some(&x) && !o.contains(&x) { o.push(x); } } o }

impl Sp {
    pub fn new(p: usize, k: Vec<f64>, c: Vec<P>, w: Option<Vec<f64>>) -> Sp { Sp { p, k, c, w, ..Default::default() } }
    pub fn from_h(p: usize, k: Vec<f64>, h: &[H3], w: bool) -> Sp { Sp::new(p, k, h.iter().map(|h| P { x: h[0] / h[2], y: h[1] / h[2] }).collect(), if w { Some(h.iter().map(|h| h[2]).collect()) } else { None }) }
    pub fn h(&self) -> Vec<H3> { self.c.iter().enumerate().map(|(i, q)| { let w = self.wt(i); [q.x * w, q.y * w, w] }).collect() }
    fn wt(&self, i: usize) -> f64 { self.w.as_ref().map_or(1.0, |w| w[i]) }
    pub fn dom(&self) -> (f64, f64) { (self.k[self.p], self.k[self.c.len()]) }
    fn span(&self, u: f64) -> usize { let (n, p, k) = (self.c.len(), self.p, &self.k); if u >= k[n] { let mut i = n - 1; while i > p && k[i] >= k[n] { i -= 1; } return i; } (p + k[p + 1..n].partition_point(|&x| u >= x)).min(n - 1) }
    pub fn at(&self, u: f64) -> P { if self.p < 8 { self.at_n::<8>(u) } else { self.at_n::<{ MAXDEG + 1 }>(u) } }
    fn at_n<const N: usize>(&self, u: f64) -> P {
        let (p, k) = (self.p, &self.k[..]); let i = self.span(u); let mut d = [[0.0; 3]; N]; for j in 0..=p { let q = self.c[i - p + j]; let w = self.wt(i - p + j); d[j] = [q.x * w, q.y * w, w]; }
        for r in 1..=p { for j in (r..=p).rev() { let i0 = i - p + j; let den = k[i0 + p - r + 1] - k[i0]; let a = if den == 0.0 { 0.0 } else { (u - k[i0]) / den }; let c = 1.0 - a; for z in 0..3 { d[j][z] = c * d[j - 1][z] + a * d[j][z]; } } }
        P { x: d[p][0] / d[p][2], y: d[p][1] / d[p][2] }
    }
    /// Điểm rời: 64 điểm mỗi nhịp nút
    pub fn samples(&self) -> &(Vec<f64>, Vec<P>) {
        self.smp.get_or_init(|| {
            let (a, b) = self.dom(); let mut kn: Vec<f64> = self.k.iter().copied().filter(|&x| x >= a && x <= b).collect(); kn.sort_by(|a, b| cmp(*a, *b)); kn.dedup(); let per = if self.p <= 1 { 1 } else { 64 };
            let mut us = Vec::with_capacity(kn.len() * per + 1); for w in kn.windows(2) { for j in 0..per { us.push(w[0] + (w[1] - w[0]) * j as f64 / per as f64); } } us.push(b); let ps = us.iter().map(|&u| self.at(u)).collect(); (us, ps)
        })
    }
    pub fn bbox(&self) -> [f64; 4] { let mut b = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY]; for q in &self.samples().1 { b = [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]; } b }
    /// Tham số gần điểm q nhất: dò theo dây cung rồi tìm kiếm vàng
    pub fn param(&self, q: P) -> f64 {
        let (us, ps) = self.samples(); if us.len() < 2 { return us[0]; } let (mut bi, mut bd) = (0.0, f64::INFINITY); for i in 0..ps.len() - 1 { let t = seg_t(q, ps[i], ps[i + 1]); let d = dist(q, lerp(ps[i], ps[i + 1], t)); if d < bd { bd = d; bi = i as f64 + t; } }
        let i = (bi as usize).min(us.len() - 2); let (mut lo, mut hi) = (us[i.saturating_sub(1)], us[(i + 2).min(us.len() - 1)]); let f = |u: f64| dist(self.at(u), q);
        for _ in 0..40 { if !(hi - lo > 1e-13) { break; } let (a, b) = (lo + (hi - lo) * 0.382, lo + (hi - lo) * 0.618); if f(a) < f(b) { hi = b; } else { lo = a; } } (lo + hi) / 2.0
    }
    /// Chèn nút u (Boehm)
    fn insert(&self, u: f64) -> Sp {
        let (p, k) = (self.p, &self.k); let i = self.span(u); let h = self.h();
        let nh: Vec<H3> = (0..=h.len()).map(|j| if j + p <= i { h[j] } else if j > i { h[j - 1] } else { let den = k[j + p] - k[j]; let a = if den != 0.0 { (u - k[j]) / den } else { 0.0 }; std::array::from_fn(|c| (1.0 - a) * h[j - 1][c] + a * h[j][c]) }).collect();
        let mut nk = k.clone(); nk.insert(i + 1, u); Sp::from_h(p, nk, &nh, self.w.is_some())
    }
    fn sub0(&self, u0: f64, u1: f64) -> Option<Sp> {
        let p = self.p; let same = |x: f64, u: f64| (x - u).abs() < 1e-12; let mut t = self.clone(); for u in [u0, u1] { for _ in t.k.iter().filter(|&&x| same(x, u)).count()..p { t = t.insert(u); } }
        let k = &t.k; let a = (k.iter().rposition(|&x| same(x, u0))? + 1).checked_sub(p)?; let c = k.iter().position(|&x| same(x, u1))?; let a0 = a.checked_sub(1)?;
        let mut nk = vec![u0]; nk.extend(k.get(a..c + p)?); nk.push(u1); let r = Sp::new(p, nk, t.c.get(a0..c)?.to_vec(), match &t.w { Some(w) => Some(w.get(a0..c)?.to_vec()), None => None }); if r.c.len() > p && r.k.len() == r.c.len() + p + 1 { Some(r) } else { None }
    }
    /// Đoạn con [u0, u1], kẹp hai đầu; số nút lệch thì nội suy lại qua điểm mẫu (kèm các điểm đó)
    pub fn sub(&self, u0: f64, u1: f64) -> Option<(Sp, Vec<P>)> {
        if let Some(r) = self.sub0(u0, u1) { if [u0, u1, (u0 + u1) / 2.0].iter().all(|&u| eq(r.at(u), self.at(u), 1e-6)) { return Some((r, Vec::new())); } }
        fit(&(0..=24).map(|i| self.at(u0 + (u1 - u0) * i as f64 / 24.0)).collect::<Vec<_>>(), false)
    }
    /// Nối hai spline kẹp cùng bậc (cuối a = đầu b)
    pub fn join(a: &Sp, b: &Sp) -> Option<Sp> {
        let p = a.p; if b.p != p { return None; } let n = a.k.len(); let sh = a.k[n - 1] - b.k[0]; let mut k = a.k[..n - 1].to_vec(); k.extend(b.k[p + 1..].iter().map(|x| x + sh)); let mut c = a.c.clone(); c.extend(&b.c[1..]);
        let w = if a.w.is_some() || b.w.is_some() { let f = a.wt(a.c.len() - 1) / b.wt(0); let mut w: Vec<f64> = (0..a.c.len()).map(|i| a.wt(i)).collect(); w.extend((1..b.c.len()).map(|i| b.wt(i) * f)); Some(w) } else { None }; Some(Sp::new(p, k, c, w))
    }
    /// Nâng bậc thêm 1 (hình không đổi): đỉnh mới = trung bình dạng cực trên các nhóm nút
    pub fn elevate(&self) -> Option<Sp> {
        let (p, k, n, h) = (self.p, &self.k, self.c.len(), self.h()); if p >= MAXDEG { return None; } let mut t = Vec::new(); for i in 0..k.len() { t.push(k[i]); if i + 1 == k.len() || k[i + 1] != k[i] { t.push(k[i]); } }
        let polar = |j: usize, a: &[f64]| { let mut d = h[j - p..=j].to_vec(); for r in 1..=p { for i in (r..=p).rev() { let m = j - p + i; let e = k[m + p - r + 1] - k[m]; let f = if e != 0.0 { (a[r - 1] - k[m]) / e } else { 0.0 }; d[i] = std::array::from_fn(|c| (1.0 - f) * d[i - 1][c] + f * d[i][c]); } } d[p] };
        let mut x = Vec::new();
        for i in 0..t.len().checked_sub(p + 2)? {
            let (a, m) = (&t[i + 1..i + p + 2], &t[i..(i + p + 3).min(t.len())]); let mut j = None; for q in p..n { if k[q + 1] > k[q] && k[q] >= m[0] && k[q + 1] <= *m.get(p + 2)? { j = Some(q); if k[q + 1] > a[p >> 1] { break; } } } let j = j?;
            let mut s = [0.0; 3]; for l in 0..=p { let b: Vec<f64> = a.iter().enumerate().filter(|&(z, _)| z != l).map(|(_, &x)| x).collect(); let v = polar(j, &b); for c in 0..3 { s[c] += v[c] / (p + 1) as f64; } } x.push(s);
        }
        Some(Sp::from_h(p + 1, t, &x, self.w.is_some()))
    }
    pub fn rev(&self) -> Sp { let s = self.k[0] + self.k[self.k.len() - 1]; Sp::new(self.p, self.k.iter().rev().map(|x| s - x).collect(), self.c.iter().rev().copied().collect(), self.w.as_ref().map(|w| w.iter().rev().copied().collect())) }
    /// Đường đạo hàm (không trọng số)
    pub fn hodo(&self) -> Sp { let (p, k) = (self.p, &self.k); Sp::new(p - 1, k[1..k.len() - 1].to_vec(), (1..self.c.len()).map(|i| { let h = k[i + p] - k[i]; let f = if h > 0.0 { p as f64 / h } else { 0.0 }; P { x: (self.c[i].x - self.c[i - 1].x) * f, y: (self.c[i].y - self.c[i - 1].y) * f } }).collect(), None) }
    /// Điểm, đạo hàm bậc 1, bậc 2 (kể cả có trọng số)
    pub fn d012(&self, u: f64) -> (P, P, P) {
        let of = |c: Vec<P>| Sp::new(self.p, self.k.clone(), c, None); let h = of(self.c.iter().enumerate().map(|(i, q)| { let w = self.wt(i); P { x: q.x * w, y: q.y * w } }).collect()); let v = of((0..self.c.len()).map(|i| P { x: self.wt(i), y: 0.0 }).collect()); let (q, w, h1, v1) = (self.at(u), v.at(u).x, h.hodo(), v.hodo());
        let (a, b) = (h1.at(u), v1.at(u).x); let d = P { x: (a.x - b * q.x) / w, y: (a.y - b * q.y) / w }; let (e, z) = if self.p < 2 { (P::default(), 0.0) } else { (h1.hodo().at(u), v1.hodo().at(u).x) }; (q, d, P { x: (e.x - 2.0 * b * d.x - z * q.x) / w, y: (e.y - 2.0 * b * d.y - z * q.y) / w })
    }
    pub fn knots_in(&self, a: f64, b: f64) -> Vec<f64> { uniq(&self.k, |x| x >= a && x <= b) }
    /// Kẹp hai đầu
    pub fn plain2(self) -> Option<Sp> { let (k, p, n) = (&self.k, self.p, self.c.len()); if k[1] == k[p] && k[n] == k[n + p - 1] { return Some(self); } let (a, b) = self.dom(); self.sub(a, b).map(|r| r.0) }
    /// Đạo hàm bậc nhất theo tham số
    pub fn d1(&self, u: f64) -> P {
        if self.w.is_none() && self.p >= 2 {
            let v = self.hd.get_or_init(|| Box::new(self.hodo())).at(u); if v.x.is_finite() && v.y.is_finite() { return v; }
        }
        let (a, b) = self.dom(); let h = (b - a) * 1e-6; let x = u.max(a).min(b); let (l, r) = ((x - h).max(a), (x + h).min(b));
        if x - a < h || b - x < h { let (e, s) = if x - a < h { (a, 1.0) } else { (b, -1.0) }; let (m, n, o) = (self.at(e + s * h), self.at(e + 2.0 * s * h), self.at(e)); return P { x: s * (4.0 * m.x - 3.0 * o.x - n.x) / (2.0 * h), y: s * (4.0 * m.y - 3.0 * o.y - n.y) / (2.0 * h) }; }
        let (p, q) = (self.at(l), self.at(r)); P { x: (q.x - p.x) / (r - l), y: (q.y - p.y) / (r - l) }
    }
    fn closed(&self) -> bool { let (a, b) = self.dom(); eq(self.at(a), self.at(b), 1e-9) }
    /// Tham số gần q nhất (thêm Newton) và khoảng cách
    fn on(&self, q: P) -> (f64, f64) {
        let (a, b) = self.dom(); let mut u = self.param(q); let mut d = dist(self.at(u), q); for x in [a, b] { let e = dist(self.at(x), q); if e < d { u = x; d = e; } }
        for _ in 0..6 { let (z, t) = (self.at(u), self.d1(u)); let l = dot(t, t); if !(l > 0.0) { break; } let v = (u + dot(sub(q, z), t) / l).max(a).min(b); let e = dist(self.at(v), q); if !(e < d) { break; } u = v; d = e; } (u, d)
    }
    /// Bản hở đầy đủ nút hai đầu
    fn plain(&self) -> Option<Sp> { let (k, p, n) = (&self.k, self.p, self.c.len()); if k[0] == k[p] && k[n] == k[n + p] { return Some(self.clone()); } let (a, b) = self.dom(); self.sub(a, b).map(|r| r.0) }
    /// Bỏ bớt nút u khi hình không đổi quá tol → spline và số lần lặp còn lại của u
    pub fn drop_knot(&self, u: f64, tol: f64) -> (Sp, usize) {
        let p = self.p; let (mut k, mut h) = (self.k.clone(), self.h()); let mut m = k.iter().filter(|&&x| x == u).count();
        while m > 0 {
            let mut nk = k.clone(); nk.remove(nk.iter().rposition(|&x| x == u).unwrap()); let mut i = nk.len() - 1; while i > 0 && nk[i] > u { i -= 1; } if i < p || i + 1 > h.len() || h.len() < 2 { break; }
            let mut q = vec![[f64::NAN; 3]; h.len() - 1]; for j in 0..=(i - p).min(q.len() - 1) { q[j] = h[j]; } for j in i..q.len() { q[j] = h[j + 1]; }
            let (mut lo, mut hi) = (i - p + 1, i); if hi >= q.len() || hi + p >= nk.len() || lo > hi { break; } let a = |j: usize| (u - nk[j]) / (nk[j + p] - nk[j]); // h[j] = (1 − a)·q[j−1] + a·q[j]: giải từ hai phía, phương trình còn lại để kiểm
            while lo < hi && a(lo) >= 0.5 { let a = a(lo); q[lo] = std::array::from_fn(|c| (h[lo][c] - (1.0 - a) * q[lo - 1][c]) / a); lo += 1; } while hi > lo { let a = a(hi); q[hi - 1] = std::array::from_fn(|c| (h[hi][c] - a * q[hi][c]) / (1.0 - a)); hi -= 1; }
            let a = a(lo); let r: H3 = std::array::from_fn(|c| (1.0 - a) * q[lo - 1][c] + a * q[lo][c]); let b = h[lo]; let same = hypot(r[0] / r[2] - b[0] / b[2], r[1] / r[2] - b[1] / b[2]) <= tol && (r[2] / b[2] - 1.0).abs() <= 1e-7; if !q.iter().all(|q| q[2] > 0.0) || !same { break; } k = nk; h = q; m -= 1;
        }
        (Sp::from_h(p, k, &h, self.w.is_some()), m)
    }
}

fn sp3(q: Raw) -> Sp { Sp::new(q.0, q.1, q.2, None) }
fn fit(f: &[P], closed: bool) -> Option<(Sp, Vec<P>)> { let (s, f) = fitc::fit(f, closed)?; Some((sp3(s), f)) }
fn acad(f: &[P], t0: Option<P>, t1: Option<P>, kp: u8, closed: bool) -> Option<(Sp, Vec<P>, bool)> { let (s, f, c) = fitc::acad(f, t0, t1, kp, closed)?; Some((sp3(s), f, c)) }

/// Nối y vào cuối x, tốc độ tham số khớp nhau tại chỗ nối, rồi bỏ nút thừa → spline, số lần lặp còn lại của nút ở chỗ nối
pub fn fuse(x: &Sp, y: &Sp, tol: f64) -> Option<(Sp, usize)> {
    let (u, v) = (x.dom().1, y.dom().0); let f = len(y.d1(v)) / len(x.d1(u)); if !(f > 1e-9) || !f.is_finite() { return None; } let mut c = y.c.clone(); c[0] = x.c[x.c.len() - 1];
    let w = if y.w.is_some() || x.w.is_some() { let r = x.wt(x.c.len() - 1) / y.wt(0); Some((0..c.len()).map(|i| y.wt(i) * r).collect()) } else { None }; let z = Sp::new(y.p, y.k.iter().map(|k| u + (k - v) * f).collect(), c, w);
    let (mut s, m) = Sp::join(x, &z)?.drop_knot(u, tol.min(1e-3)); if s.w.as_ref().is_some_and(|w| w.iter().all(|q| (q / w[0] - 1.0).abs() < 1e-12)) { s.w = None; } Some((s, m))
}
enum Un { A, B, Ab, New(Sp) }
/// Hai spline có nằm trên cùng một đường: a (b) nằm trọn trên b (a), trùng nhau, hoặc một spline phủ cả hai
fn unite(a: &Sp, b: &Sp, tol: f64, part: bool, end: bool) -> Option<Un> {
    let (mut a, mut b) = (a.plain()?, b.plain()?);
    let cover = |s: &Sp, u: f64, v: f64, t: &Sp| { let mut l = vec![u]; l.extend(uniq(&s.k, |z| z > u && z < v)); l.push(v); [0.5, 0.21, 0.79, 0.07, 0.35, 0.65, 0.93, 0.0].iter().all(|f| l.windows(2).all(|w| !(t.on(s.at(w[0] + (w[1] - w[0]) * f)).1 > tol))) && t.on(s.at(v)).1 <= tol }; // mọi điểm của s trong [u, v] nằm trên t
    let whole = |s: &Sp, t: &Sp| { let (u, v) = s.dom(); [u, v].iter().all(|&u| t.on(s.at(u)).1 <= tol) && cover(s, u, v, t) }; match (whole(&a, &b), whole(&b, &a)) { (true, true) => return Some(Un::Ab), (true, _) => return Some(Un::A), (_, true) => return Some(Un::B), _ => {} }
    if a.closed() || b.closed() { return None; } while a.p < b.p { a = a.elevate()?; } while b.p < a.p { b = b.elevate()?; }
    let chord = |s: &Sp, u: f64, v: f64| { let (mut l, mut p) = (0.0, s.at(u)); for i in 1..=64 { let q = s.at(u + (v - u) * i as f64 / 64.0); l += dist(p, q); p = q; } l }; let r = b.rev();
    for (x, y) in [(&a, &b), (&a, &r), (&b, &a), (&r, &a)] {
        let ((x0, x1), (y0, y1)) = (x.dom(), y.dom()); let (e1, s0) = (x.at(x1), y.at(y0)); if dist(e1, s0) <= tol { if !end { continue; } if let Some((s, m)) = fuse(x, y, tol) { if m <= (x.p > 2) as usize { return Some(Un::New(s)); } } continue; }
        if !part { continue; } let q = y.on(e1); if q.1 > tol || q.0 <= y0 { continue; } let r = x.on(s0); if r.1 > tol || r.0 >= x1 || !cover(y, y0, q.0, x) { continue; } let (l1, l2) = (chord(y, y0, q.0), chord(x, r.0, x1)); if !(l1 > 2.0 * tol) || (l1 - l2).abs() > 2.0 * tol + 2e-3 * l1 { continue; }
        let mut z = y1; { let c = y.on(x.at(x0)); if c.1 <= tol && c.0 > q.0 && c.0 < y1 && cover(y, c.0, y1, x) { z = c.0; } } // chồng ở cả hai đầu: khép kín
        let Some((t, _)) = y.sub(q.0, z) else { continue }; let Some((mut s, _)) = fuse(x, &t, tol) else { continue }; if z < y1 { let n = s.c.len(); s.c[n - 1] = s.c[0]; } return Some(Un::New(s));
    }
    None
}

/// Hai spline tự do nối tiếp nhau, khác tham số (same.rs)
fn extend(a: &Sp, b: &Sp, tol: f64) -> Option<Un> { if a.closed() || b.closed() { return None; } carry(&a.plain()?, &b.plain()?, tol).map(Un::New) }

struct It { key: f64, fix: bool, g: Sp, b: [f64; 4], md: bool, dead: bool }
/// OVERKILL: bỏ spline nằm trọn trên spline khác, ghép các spline chồng một phần hoặc nối liền. Chỉ xét các spline cùng khoá
/// free: chỉ ghép các spline tự do nối tiếp nhau mà khác tham số (same.rs), chạy sau khi đã ghép theo đỉnh điều khiển và theo đường conic
fn over(l: &mut [It], tol: f64, part: bool, end: bool, free: bool) -> f64 {
    let mut n = 0.0; let touch = |a: &[f64; 4], b: &[f64; 4]| b[0] - tol <= a[2] && b[2] + tol >= a[0] && b[1] - tol <= a[3] && b[3] + tol >= a[1]; let mut ord: Vec<usize> = (0..l.len()).collect(); ord.sort_by(|&a, &b| cmp(l[a].key, l[b].key));
    let may = |s: &It, t: &It| { // chung đường thì ít nhất hai đầu mút nằm trên đường kia (xét thô theo dây cung; khung lấy từ điểm mẫu nên hụt một chút ở đỉnh đường cong)
        let on = |q: P, s: &It| { let b = &s.b; let m = tol + 0.005 * hypot(b[2] - b[0], b[3] - b[1]); if q.x < b[0] - m || q.x > b[2] + m || q.y < b[1] - m || q.y > b[3] + m { return false; } s.g.samples().1.windows(2).any(|w| dist(q, lerp(w[0], w[1], seg_t(q, w[0], w[1]))) <= m) };
        let ends = |s: &It| { let p = &s.g.samples().1; [p[0], p[p.len() - 1]] }; ends(s).iter().filter(|&&q| on(q, t)).count() + ends(t).iter().filter(|&&q| on(q, s)).count() > 1
    };
    let abut = |s: &It, t: &It| { let ends = |s: &It| { let p = &s.g.samples().1; [p[0], p[p.len() - 1]] }; ends(s).iter().any(|&a| ends(t).iter().any(|&b| dist(a, b) <= tol)) };
    let ks: Vec<f64> = l.iter().map(|s| s.key).collect();
    for q in ord.chunk_by(|&a, &b| ks[a] == ks[b]) {
        if q.len() < 2 { continue; } let bx = Boxes::new(&q.iter().map(|&i| l[i].b).collect::<Vec<_>>()); let mut grown: Vec<usize> = Vec::new(); // hộp đã lớn thêm sau khi ghép
        for &i in q {
            'again: while !l[i].dead {
                let b = l[i].b; let mut c: Vec<usize> = grown.iter().copied().filter(|&j| touch(&l[j].b, &b)).collect(); bx.query([b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol], &mut |j| c.push(q[j])); c.sort_unstable(); c.dedup();
                for j in c {
                    if j == i || l[j].dead || l[i].dead { continue; } let (s, t) = (&l[i], &l[j]); if (s.fix && t.fix) || !(if free { abut(s, t) } else { may(s, t) }) { continue; } let both = !s.fix && !t.fix; let Some(r) = (if free { if both { extend(&s.g, &t.g, tol) } else { None } } else { unite(&s.g, &t.g, tol, part && both, end && both) }) else { continue };
                    let x = match r { Un::A | Un::B if !part => continue, Un::A => i, Un::B => j, Un::Ab => if s.fix { j } else if t.fix { i } else { i.max(j) }, Un::New(g) => { let (k, x) = (i.min(j), i.max(j)); l[x].dead = true; n += 1.0; let s = &mut l[k]; s.b = g.bbox(); s.g = g; s.md = true; if !grown.contains(&k) { grown.push(k); } continue 'again; } };
                    if l[x].fix { continue; } l[x].dead = true; n += 1.0; // đường i không đổi: các cặp đã xét vẫn không ghép được, xét tiếp cặp sau
                }
                break;
            }
        }
    }
    n
}

pub struct Rd<'a>(pub &'a [f64], pub usize);
impl Rd<'_> {
    pub fn n(&mut self) -> Option<f64> { let x = *self.0.get(self.1)?; self.1 += 1; Some(x) }
    pub fn l(&mut self, m: usize) -> Option<&[f64]> { let n = self.n()?; if !(0.0..1e8).contains(&n) { return None; } let n = n as usize * m; let v = self.0.get(self.1..self.1 + n)?; self.1 += n; Some(v) }
    pub fn pts(&mut self) -> Option<Vec<P>> { Some(self.l(2)?.chunks_exact(2).map(|q| P { x: q[0], y: q[1] }).collect()) }
    pub fn p(&mut self) -> Option<P> { Some(P { x: self.n()?, y: self.n()? }) }
    /// Đọc spline, dùng lại bản đã dựng (kèm điểm rời) nếu vừa gặp
    pub fn spc(&mut self, cache: &mut Cache) -> Option<Rc<Sp>> {
        let a = self.1; self.n()?; self.l(1)?; self.l(2)?; self.l(1)?; let key = &self.0[a..self.1]; if let Some(i) = cache.iter().position(|c| c.0 == key) { let c = cache.remove(i); let s = c.1.clone(); cache.push(c); return Some(s); }
        let s = Rc::new(Rd(self.0, a).sp()?); if cache.len() > 7 { cache.remove(0); } cache.push((key.to_vec(), s.clone())); Some(s)
    }
    fn opt(&mut self) -> Option<Option<P>> { let (h, x, y) = (self.n()?, self.n()?, self.n()?); Some(if h != 0.0 { Some(P { x, y }) } else { None }) }
    pub fn sp(&mut self) -> Option<Sp> { let p = self.n()?; let k = self.l(1)?.to_vec(); let c = self.pts()?; let w = self.l(1)?.to_vec(); if !(1.0..=MAXDEG as f64).contains(&p) { return None; } let p = p as usize; if c.len() <= p || k.len() != c.len() + p + 1 || !(w.is_empty() || w.len() == c.len()) { return None; } Some(Sp::new(p, k, c, if w.is_empty() { None } else { Some(w) })) }
}
pub fn put(o: &mut Vec<f64>, s: &Sp) { o.push(s.p as f64); o.push(s.k.len() as f64); o.extend(&s.k); pts(o, &s.c); let w = s.w.as_deref().unwrap_or(&[]); o.push(w.len() as f64); o.extend(w); }
pub fn pts(o: &mut Vec<f64>, c: &[P]) { o.push(c.len() as f64); for q in c { o.extend([q.x, q.y]); } }
/// Các đường vừa hỏi (rê con trỏ, cắt nhiều chỗ: hỏi liên tục trên cùng vài đường), mới nhất ở cuối
pub type Cache = Vec<(Vec<f64>, Rc<Sp>)>;

/// 1 tham số gần nhất (x, y, spline) → u | 2 đoạn con (u0, u1, spline) | 3 chèn nút (u, spline) | 4 nâng bậc (spline) | 5 nối (a, b)
/// | 6 qua điểm (kín, điểm…) | 7 qua điểm như AutoCAD (kp, kín, có t0, x, y, có t1, x, y, điểm…): 2–7 → spline, kín, số điểm đi qua, x y…
/// | 8 OVERKILL (tol, chồng một phần, nối tiếp (2: chỉ ghép spline tự do nối tiếp, khác tham số), n, (khoá, giữ nguyên, spline)…) → số đã gộp, n, (chỉ số, 0 xoá | 1 thay bằng spline…)…
/// | 9 dọn nút thừa, bậc thừa (tol, spline) → spline như 2–7, rỗng: không có gì để dọn
pub fn run(inp: &[f64], out: &mut Vec<f64>, last: &mut Cache) { out.clear(); if go(inp, out, last).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>, last: &mut Cache) -> Option<()> {
    let mut r = Rd(inp, 0); let op = r.n()? as u8;
    let (s, f, c) = match op {
        1 => { let q = r.p()?; out.push(r.spc(last)?.param(q)); return Some(()); }
        2 => { let (a, b) = (r.n()?, r.n()?); let (s, f) = r.sp()?.sub(a, b)?; (s, f, false) }
        3 => { let u = r.n()?; (r.sp()?.insert(u), Vec::new(), false) }
        4 => (r.sp()?.elevate()?, Vec::new(), false),
        5 => { let (a, b) = (r.sp()?, r.sp()?); (Sp::join(&a, &b)?, Vec::new(), false) }
        6 => { let c = r.n()? != 0.0; let (s, f) = fit(&r.pts()?, c)?; let c = c && f.len() >= 3; (s, f, c) }
        7 => { let (kp, c, a, b) = (r.n()? as u8, r.n()? != 0.0, r.opt()?, r.opt()?); acad(&r.pts()?, a, b, kp, c)? }
        8 => {
            let (tol, part, end, n) = (r.n()?, r.n()? != 0.0, r.n()?, r.n()? as usize); let mut l = Vec::new(); for _ in 0..n { let (key, fix, g) = (r.n()?, r.n()? != 0.0, r.sp()?); let b = g.bbox(); l.push(It { key, fix, g, b, md: false, dead: false }); }
            out.extend([over(&mut l, tol, part, end != 0.0, end == 2.0), 0.0]); for (i, s) in l.iter().enumerate() { if s.dead { out.extend([i as f64, 0.0]); } else if s.md { out.extend([i as f64, 1.0]); put(out, &s.g); } else { continue; } out[1] += 1.0; } return Some(());
        }
        9 => { let t = r.n()?; (crate::tidy::run(&r.sp()?, t)?, Vec::new(), false) }
        _ => return None,
    };
    put(out, &s); out.push(c as u8 as f64); pts(out, &f); Some(())
}
