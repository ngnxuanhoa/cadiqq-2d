//! Dựng spline đi qua các điểm, như AutoCAD. Dùng chung: spl.rs (lệnh vẽ, sửa) và rust/dwgread (đọc tệp), nên chỉ phụ thuộc geo.rs.
//! Cùng thứ tự phép tính với bản JS cũ → kết quả trùng từng bit.
use crate::geo::*;

/// Bậc, nút, đỉnh điều khiển
pub type Raw = (usize, Vec<f64>, Vec<P>);
pub fn eq(a: P, b: P, t: f64) -> bool { (a.x - b.x).abs() <= t && (a.y - b.y).abs() <= t }
pub fn len(a: P) -> f64 { hypot(a.x, a.y) }

/// Giải hệ A·X = B (khử Gauss–Jordan, chọn trụ); chỉ đi qua phần khác 0 của mỗi hàng nên hệ dạng dải rất nhanh
fn solve(mut a: Vec<Vec<f64>>, mut b: Vec<P>) -> Option<Vec<P>> {
    let n = a.len(); let mut hi: Vec<usize> = a.iter().map(|r| r.iter().rposition(|&x| x != 0.0).map_or(0, |i| i + 1)).collect();
    for c in 0..n {
        let mut v = c; for r in c + 1..n { if a[r][c].abs() > a[v][c].abs() { v = r; } } if a[v][c].abs() < 1e-14 { return None; } a.swap(c, v); b.swap(c, v); hi.swap(c, v); let pr = std::mem::take(&mut a[c]); let (h, pb) = (hi[c], b[c]);
        for r in 0..n { if r == c { continue; } let f = a[r][c] / pr[c]; if f == 0.0 || f.is_nan() { continue; } for (x, y) in a[r][c..h].iter_mut().zip(&pr[c..h]) { *x -= f * y; } hi[r] = hi[r].max(h); b[r].x -= f * pb.x; b[r].y -= f * pb.y; }
        a[c] = pr;
    }
    Some(b.iter().enumerate().map(|(i, q)| P { x: q.x / a[i][i], y: q.y / a[i][i] }).collect())
}
/// Hàm cơ sở N_{i,p}(u) với mọi i (Cox–de Boor)
fn basis(k: &[f64], p: usize, n: usize, u: f64) -> Vec<f64> {
    let last = k[n]; let mut c: Vec<f64> = (0..n + p).map(|i| if (u >= k[i] && u < k[i + 1]) || (u == last && k[i] < last && k[i + 1] == last) { 1.0 } else { 0.0 }).collect();
    for q in 1..=p { for i in 0..n + p - q { let (d1, d2) = (k[i + q] - k[i], k[i + q + 1] - k[i + 1]); c[i] = if d1 != 0.0 { (u - k[i]) / d1 * c[i] } else { 0.0 } + if d2 != 0.0 { (k[i + q + 1] - u) / d2 * c[i + 1] } else { 0.0 }; } } c.truncate(n); c
}
fn dedup(f: &[P]) -> Vec<P> { f.iter().enumerate().filter(|&(i, q)| i == 0 || !eq(*q, f[i - 1], 1e-12)).map(|(_, q)| *q).collect() }
/// Spline bậc ≤ 3 đi qua các điểm; closed: tuần hoàn kín (nút đều)
pub fn fit(f: &[P], closed: bool) -> Option<(Raw, Vec<P>)> {
    let mut q = dedup(f); if closed && q.len() > 2 && eq(q[0], q[q.len() - 1], 1e-12) { q.pop(); } let n = q.len(); if n < 2 || q.iter().any(|q| !q.x.is_finite() || !q.y.is_finite()) { return None; }
    if closed && n >= 3 {
        let a = (0..n).map(|i| { let mut r = vec![0.0; n]; r[(i + n - 1) % n] += 1.0 / 6.0; r[i] += 4.0 / 6.0; r[(i + 1) % n] += 1.0 / 6.0; r }).collect(); let x = solve(a, q.clone())?; let mut c = vec![x[n - 1]]; c.extend(&x); c.extend([x[0], x[1]]); return Some(((3, (0..c.len() + 4).map(|i| i as f64).collect(), c), q));
    }
    let p = 3.min(n - 1); let mut dl = vec![0.0]; for i in 1..n { dl.push(dl[i - 1] + dist(q[i], q[i - 1]).sqrt()); } let l = if dl[n - 1] == 0.0 || dl[n - 1].is_nan() { 1.0 } else { dl[n - 1] }; let ub: Vec<f64> = dl.iter().map(|x| x / l).collect(); // tham số "căn dây cung": ít vòng xoắn
    let mut k = vec![0.0; p + 1]; for j in 1..n - p { let mut s = 0.0; for v in &ub[j..j + p] { s += v; } k.push(s / p as f64); } k.extend(vec![1.0; p + 1]); let x = solve(ub.iter().map(|&u| basis(&k, p, n, u)).collect(), q.clone())?; Some(((p, k, x), q))
}
/// Như AutoCAD dựng spline "Fit": nút theo dây cung (kp 1: căn dây cung, 2: đều); đầu có tiếp tuyến thì khớp tiếp tuyến, không thì điều kiện tự nhiên. raw: t là đạo hàm thật
fn tangents(f: &[P], t0: Option<P>, t1: Option<P>, kp: u8, raw: bool) -> Option<(Raw, Vec<P>)> {
    let q = dedup(f); let n = q.len().checked_sub(1)?; if !(1..=600).contains(&n) { return None; } let mut u = vec![0.0]; for i in 1..=n { let d = dist(q[i], q[i - 1]); u.push(u[i - 1] + match kp { 2 => 1.0, 1 => d.sqrt(), _ => d }); } if !(u[n] > 0.0) { return None; }
    let unit = |t: Option<P>| t.and_then(|t| { let l = len(t); if raw { Some(t) } else if l > 1e-12 { Some(P { x: t.x / l, y: t.y / l }) } else { None } }); let (d0, d1) = (unit(t0), unit(t1)); // AutoCAD: đạo hàm ở đầu mút dài đúng 1
    let mut k = vec![0.0; 4]; k.extend(&u[1..n]); k.extend([u[n]; 4]); let m = n + 3; let z = m - 2; let (mut a, mut b) = (Vec::new(), Vec::new()); // ẩn P1 … P(m−2); P0 = q0, P(m−1) = qn
    for i in 1..n { let v = basis(&k, 3, m, u[i]); a.push(v[1..=z].to_vec()); b.push(P { x: q[i].x - v[0] * q[0].x - v[m - 1] * q[n].x, y: q[i].y - v[0] * q[0].y - v[m - 1] * q[n].y }); }
    let (a1, a2, e1, e2) = (k[4] - k[1], k[5] - k[2], k[m + 2] - k[m - 1], k[m + 1] - k[m - 2]);
    let mut r = vec![0.0; z]; if let Some(d) = d0 { r[0] = 1.0; b.push(P { x: q[0].x + a1 / 3.0 * d.x, y: q[0].y + a1 / 3.0 * d.y }); } else { r[0] = -1.0 / a2 - 1.0 / a1; r[1] += 1.0 / a2; b.push(P { x: -q[0].x / a1, y: -q[0].y / a1 }); } a.push(r);
    let mut r = vec![0.0; z]; if let Some(d) = d1 { r[z - 1] = 1.0; b.push(P { x: q[n].x - e1 / 3.0 * d.x, y: q[n].y - e1 / 3.0 * d.y }); } else { r[z - 1] += -1.0 / e1 - 1.0 / e2; r[z - 2] += 1.0 / e2; b.push(P { x: -q[n].x / e1, y: -q[n].y / e1 }); } a.push(r);
    let x = solve(a, b)?; if x.iter().any(|q| !q.x.is_finite() || !q.y.is_finite()) { return None; } let mut c = vec![q[0]]; c.extend(x); c.push(q[n]); Some(((3, k, c), q))
}
/// Tiếp tuyến tại điểm khép của đường cong bậc 3 tuần hoàn qua q (điểm cuối trùng điểm đầu)
fn per_tan(q: &[P], kp: u8) -> Option<P> {
    let n = q.len() - 1; let h: Vec<f64> = (0..n).map(|i| { let d = dist(q[i], q[i + 1]); match kp { 2 => 1.0, 1 => d.sqrt(), _ => d } }).collect(); let (mut m, mut v) = (Vec::new(), Vec::new());
    for i in 0..n { let j = (i + n - 1) % n; let (a, b, e, g) = (h[j], h[i], q[j], q[i + 1]); let mut r = vec![0.0; n]; r[j] += b; r[i] += 2.0 * (a + b); r[(i + 1) % n] += a; m.push(r); let f = |q: f64, e: f64, g: f64| 3.0 * ((q - e) * b / a + (g - q) * a / b); v.push(P { x: f(q[i].x, e.x, g.x), y: f(q[i].y, e.y, g.y) }); } solve(m, v).map(|x| x[0])
}
/// Spline "Fit" như AutoCAD; kín mà không cho tiếp tuyến: lấy hướng của đường cong tuần hoàn. Trả về spline, điểm đi qua, có kín không
pub fn acad(f: &[P], mut t0: Option<P>, mut t1: Option<P>, kp: u8, closed: bool) -> Option<(Raw, Vec<P>, bool)> {
    let mut q = dedup(f); let cl = closed && q.len() >= 3; let own = t0.is_some() || t1.is_some(); if cl { if !eq(q[0], q[q.len() - 1], 1e-12) { q.push(q[0]); } if own { t0 = t0.or(t1); t1 = t0; } else { t0 = per_tan(&q, kp); t1 = t0; } }
    let (s, mut g) = tangents(&q, t0, t1, kp, cl && !own)?; if cl { g = q[..q.len() - 1].to_vec(); } Some((s, g, cl))
}
