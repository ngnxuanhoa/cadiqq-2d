//! Hai spline tự do (không phải đường conic) nối tiếp nhau trên cùng một đường nhưng khác tham số: đổi tham số, khác bậc, dựng lại. Dùng cho OVERKILL (spl.rs, `over`).
//! Nhận ra bằng hình: nhịp cuối của đường này kéo dài đúng theo công thức của nó mà đi trùng lên đường kia. Đường kéo dài là đa thức (hữu tỉ) sẵn có nên hình cũ không đổi.
use crate::geo::*;
use crate::spl::{fuse, Sp, H3};

/// Nhịp cuối của một spline kẹp, viết theo t: 0 đầu nhịp, 1 cuối nhịp, lớn hơn 1: phần kéo dài
struct Tail<'a> { s: &'a Sp, u: f64, h: f64, b: Vec<H3> }
impl Tail<'_> {
    fn of(s: &Sp) -> Option<Tail<'_>> {
        let e = s.dom().1; let u = s.k.iter().copied().filter(|&k| k < e).fold(f64::NEG_INFINITY, f64::max); let mut t = Tail { s, u, h: e - u, b: Vec::new() }; if !(t.h > 0.0) || !t.h.is_finite() { return None; }
        let p = s.p; let n = s.c.len(); let h = s.h(); let k = &s.k; let i = (p..n).rev().find(|&i| k[i] < k[i + 1])?;
        t.b = (0..=p).map(|z| { // đỉnh Bézier thứ z = dạng cực tại p - z lần đầu nhịp, z lần cuối nhịp
            let mut d = h[i - p..=i].to_vec(); for r in 1..=p { let v = if r > p - z { e } else { u }; for j in (r..=p).rev() { let m = i - p + j; let a = (v - k[m]) / (k[m + p - r + 1] - k[m]); d[j] = mix(d[j - 1], d[j], a); } } d[p]
        }).collect(); Some(t)
    }
    /// Dạng cực tại các tham số a (theo t)
    fn polar(&self, a: impl Iterator<Item = f64>) -> H3 { let mut d = self.b.clone(); for t in a { for j in 0..d.len() - 1 { d[j] = mix(d[j], d[j + 1], t); } d.pop(); } d[0] }
    /// Điểm, đạo hàm theo t, trọng số
    fn at(&self, t: f64, d: &mut Vec<H3>) -> (P, P, f64) {
        d.clear(); d.extend(&self.b); let p = d.len() - 1; while d.len() > 2 { for j in 0..d.len() - 1 { d[j] = mix(d[j], d[j + 1], t); } d.pop(); }
        let q = mix(d[0], d[1], t); let v: H3 = std::array::from_fn(|c| (d[1][c] - d[0][c]) * p as f64); let o = P { x: q[0] / q[2], y: q[1] / q[2] }; (o, P { x: (v[0] - v[2] * o.x) / q[2], y: (v[1] - v[2] * o.y) / q[2] }, q[2])
    }
    /// Spline với nhịp cuối kéo dài tới t; các nhịp khác, đỉnh điều khiển khác giữ nguyên
    fn grow(&self, t: f64) -> Option<Sp> {
        let (s, p, n) = (self.s, self.s.p, self.s.c.len()); let e = self.u + self.h * t; let mut k = s.k.clone(); for x in &mut k[n..] { *x = e; } let mut h = s.h();
        for i in n - p..n { h[i] = self.polar(k[i + 1..=i + p].iter().map(|x| (x - self.u) / self.h)); } if !h.iter().all(|q| q[2] > 0.0 && (q[0] + q[1] + q[2]).is_finite()) { return None; } Some(Sp::from_h(p, k, &h, s.w.is_some()))
    }
}
fn mix(a: H3, b: H3, t: f64) -> H3 { std::array::from_fn(|c| (1.0 - t) * a[c] + t * b[c]) }

/// Phần đầu của y mà nhịp cuối của x kéo dài phủ được → (x đã kéo dài, tham số của y tới đó, đã hết y)
fn cover(x: &Sp, y: &Sp, tol: f64) -> Option<(Sp, f64, bool)> {
    let e = even(x, tol); let x = e.as_ref().unwrap_or(x); let f = Tail::of(x)?; let (us, ps) = y.samples(); let per = if y.p <= 1 { 1 } else { 64 }; let mut buf = Vec::new(); let w1 = f.at(1.0, &mut buf).2;
    let mut t = 1.0; let mut run: Vec<(f64, f64)> = vec![(1.0, 0.0)]; // (t, độ lệch lớn nhất tới đó)
    'go: for &q in &ps[1..] {
        let t0 = t; let (mut o, mut d, _) = f.at(t, &mut buf);
        for _ in 0..20 { let l = dot(d, d); if !(l > 0.0) { break 'go; } let s = dot(sub(q, o), d) / l; t += s; if !t.is_finite() { break 'go; } let w; (o, d, w) = f.at(t, &mut buf); if !(w > w1 * 1e-6) { break 'go; } if s.abs() <= 1e-14 * t.abs() { break; } }
        let e = dist(o, q); if !(e <= tol) || !(t > t0) { break; } run.push((t, run[run.len() - 1].1.max(e)));
    }
    // Hai đường khác nhau tiếp xúc nhau cũng gần trùng ở quãng ngắn: độ lệch phải rất nhỏ so với độ vồng của quãng trùng, quãng càng ngắn càng chặt
    let len = |l: &[P]| l.windows(2).map(|w| dist(w[0], w[1])).sum::<f64>(); let short = len(ps).min(len(&x.samples().1)); let mut n = (run.len() - 1) / per;
    while n > 0 {
        let l = &ps[..=n * per]; let (a, b) = (l[0], l[l.len() - 1]); let c = dist(a, b); let bow = l.iter().map(|&q| if c > 0.0 { cross(sub(q, a), sub(b, a)).abs() / c } else { dist(q, a) }).fold(0.0, f64::max); let (t, e) = run[n * per];
        if bow > tol * 1e-3 && e <= bow * if len(l) >= short * 0.05 { 0.05 } else { 1e-4 } { let mut s = f.grow(t)?; let m = s.c.len(); s.c[m - 1] = b; return Some((s, us[n * per], n * per == ps.len() - 1)); } n /= 2;
    }
    None
}

/// Đổi tham số k → (k - v) / (f + g (k - v)), hình không đổi: chỉ nút và trọng số đổi
fn mobius(y: &Sp, v: f64, f: f64, g: f64) -> Option<Sp> {
    let mut k = Vec::with_capacity(y.k.len()); for &z in &y.k { let r = z - v; let m = f + g * r; if !(m > f * 1e-6) { return None; } k.push(r / m); }
    let h: Vec<H3> = y.h().iter().enumerate().map(|(i, q)| { let m: f64 = k[i + 1..=i + y.p].iter().map(|s| 1.0 - g * s).product(); q.map(|c| c * m) }).collect(); Some(Sp::from_h(y.p, k, &h, true))
}
/// Đường có trọng số: đổi tham số để hai đầu nhịp cuối cùng trọng số, nhờ đó kéo dài được xa (không vướng điểm vô cực của tham số); trọng số đều nhau cả thì bỏ
fn even(s: &Sp, tol: f64) -> Option<Sp> {
    let t = Tail::of(s)?; s.w.as_ref()?; let g = ((t.b[s.p][2] / t.b[0][2]).powf(1.0 / s.p as f64) - 1.0) / t.h; let mut r = mobius(s, t.u, 1.0, g)?; let b = s.bbox(); let e = tol * 0.01 / hypot(b[2] - b[0], b[3] - b[1]);
    if r.w.as_ref().is_some_and(|w| w.iter().all(|q| (q / w[0] - 1.0).abs() <= e.min(1e-8))) { r.w = None; } Some(r)
}

/// Đổi tham số y bằng phép phân tuyến tính (hình không đổi) để đạo hàm bậc nhất, bậc hai khớp với cuối x
fn warp(x: &Sp, y: &Sp) -> Option<Sp> {
    let v = y.dom(); let ((_, a, a2), (_, b, b2)) = (x.d012(x.dom().1), y.d012(v.0)); let l = dot(b, b).sqrt(); let f = dot(a, a).sqrt() / l; let t = P { x: b.x / l, y: b.y / l }; let g = (dot(a2, t) - f * f * dot(b2, t)) / l / (2.0 * f);
    if !(f > 0.0 && f.is_finite() && g.is_finite()) || (g * (v.1 - v.0) / f).abs() < 1e-10 { None } else { mobius(y, v.0, f, g) }
}

/// a, b (kẹp, hở) nối tiếp nhau trên cùng một đường → một spline
pub fn carry(a: &Sp, b: &Sp, tol: f64) -> Option<Sp> {
    let (ar, br) = (a.rev(), b.rev());
    for (x, y, xr, yr) in [(a, b, &ar, &br), (a, &br, &ar, b), (b, a, &br, &ar), (&br, a, b, &ar)] {
        let (u, v) = (x.dom().1, y.dom().0); if dist(x.at(u), y.at(v)) > tol { continue; } let (d, e) = (x.d012(u).1, y.d012(v).1); let l = hypot(d.x, d.y) * hypot(e.x, e.y); if l > 0.0 && (cross(d, e).abs() > l * 1e-3 || dot(d, e) < 0.0) { continue; }
        // Kéo dài đường bậc thấp hơn, có nhịp dài hơn ở chỗ nối trước: chính xác hơn
        let last = |s: &Sp| { let p = &s.samples().1; let n = if s.p <= 1 { 1 } else { 64 }; p[p.len() - 1 - n..].windows(2).map(|w| dist(w[0], w[1])).sum::<f64>() }; let fwd = (x.p, last(yr)) <= (y.p, last(x)); let mut best: Option<(Sp, f64, bool)> = None;
        for f in [fwd, !fwd] { if let Some(r) = if f { cover(x, y, tol) } else { cover(yr, xr, tol) } { if r.2 { return Some(if f { r.0 } else { r.0.rev() }); } if best.is_none() { best = Some((r.0, r.1, f)); } } }
        let up = |mut a: Sp, mut b: Sp| { while a.p < b.p { a = a.elevate()?; } while b.p < a.p { b = b.elevate()?; } Some((a, b)) };
        // Cả đường chỉ khác nhau một phép phân tuyến tính: nối liền, không để lại nút thừa. Chỗ nối đúng tại một nút thì chỉ nhận khi đường vốn đã hữu tỉ
        if let Some((x, y)) = up(x.clone(), y.clone()) { let w = x.w.is_some() || y.w.is_some(); if let Some((s, m)) = warp(&x, &y).and_then(|y| fuse(&x, &y, tol)) { if m <= (x.p > 2 && w) as usize { return Some(s); } } }
        // Trùng tới một nút của đường kia: nối phần còn lại vào
        if let Some((s, u, f)) = best { let y = if f { y } else { xr }; if let Some(r) = y.sub(u, y.dom().1).and_then(|r| up(s, r.0)).and_then(|(s, r)| fuse(&s, &r, tol)) { return Some(if f { r.0 } else { r.0.rev() }); } }
    }
    None
}
