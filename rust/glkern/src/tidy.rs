//! OVERKILL: dọn một spline mà hình và tham số không đổi: bỏ trọng số đều nhau, nút thừa, hạ bậc thừa (không xuống dưới bậc ba).
use crate::geo::*;
use crate::spl::{Sp, H3};

fn mix(a: H3, b: H3, t: f64) -> H3 { std::array::from_fn(|c| (1.0 - t) * a[c] + t * b[c]) }
/// Dạng cực (blossom) của nhịp [k[i], k[i+1]] tại các tham số v (đủ bậc)
fn polar(h: &[H3], k: &[f64], p: usize, i: usize, v: &[f64]) -> H3 { let mut d = h[i - p..=i].to_vec(); for r in 1..=p { for j in (r..=p).rev() { let m = i - p + j; d[j] = mix(d[j - 1], d[j], (v[r - 1] - k[m]) / (k[m + p - r + 1] - k[m])); } } d[p] }
/// Cùng tham số thì cùng điểm, lệch không quá lim
fn same(a: &Sp, b: &Sp, lim: f64) -> bool { let n = 3 * a.p + 2; let (u, v) = a.dom(); let k = a.knots_in(u, v); k.windows(2).all(|w| (0..=n).all(|j| dist(a.at(w[0] + (w[1] - w[0]) * j as f64 / n as f64), b.at(w[0] + (w[1] - w[0]) * j as f64 / n as f64)) <= lim)) }

/// Hạ một bậc: mỗi nút bớt một lần lặp, đỉnh mới tính từ đa thức từng nhịp
fn lower(s: &Sp) -> Option<Sp> {
    let (p, k, n) = (s.p, &s.k, s.c.len()); let h = s.h(); let q = p - 1; let mut nk = Vec::with_capacity(k.len()); for i in 0..k.len() { if i > 0 && k[i - 1] == k[i] { nk.push(k[i]); } } let m = nk.len().checked_sub(q + 1)?; if m <= q { return None; }
    let mut c = Vec::with_capacity(m);
    for j in 0..m {
        // Nhịp nằm giữa các nút của đỉnh j, gần giữa nhất
        let mid = j + (q + 1) / 2; let z = (j..=j + q).filter(|&z| nk[z] < nk[z + 1]).min_by_key(|&z| (2 * z + 1).abs_diff(2 * mid))?; let (a, b) = (nk[z], nk[z + 1]); let i = (p..n).find(|&i| k[i] == a && k[i + 1] == b)?;
        // Bézier bậc p của nhịp rồi hạ bậc từ hai phía
        let e: Vec<H3> = (0..=p).map(|x| { let v: Vec<f64> = (0..p).map(|r| if r < p - x { a } else { b }).collect(); polar(&h, k, p, i, &v) }).collect(); let mut g = vec![[0.0; 3]; p];
        for x in 0..p.div_ceil(2) { let f = x as f64 / p as f64; g[x] = std::array::from_fn(|c| (e[x][c] - f * if x > 0 { g[x - 1][c] } else { 0.0 }) / (1.0 - f)); } for x in (p.div_ceil(2)..p).rev() { let f = (x + 1) as f64 / p as f64; g[x] = std::array::from_fn(|c| (e[x + 1][c] - (1.0 - f) * if x + 1 < p { g[x + 1][c] } else { 0.0 }) / f); }
        for t in &nk[j + 1..=j + q] { let t = (t - a) / (b - a); for x in 0..g.len() - 1 { g[x] = mix(g[x], g[x + 1], t); } g.pop(); } c.push(g[0]);
    }
    if !c.iter().all(|q| q[2] > 0.0 && (q[0] + q[1] + q[2]).is_finite()) { return None; } let mut r = Sp::from_h(q, nk, &c, s.w.is_some()); let l = r.c.len(); r.c[0] = s.c[0]; r.c[l - 1] = s.c[n - 1]; Some(r)
}

/// None: không có gì để dọn
pub fn run(s: &Sp, tol: f64) -> Option<Sp> {
    let (p, n) = (s.p, s.c.len()); let k = &s.k; if k[0] != k[p] || k[n] != k[n + p] || !(k[p] < k[n]) { return None; } let lim = tol.min(1e-6); let flat = |r: &mut Sp| if r.w.as_ref().is_some_and(|w| w.iter().all(|q| (q / w[0] - 1.0).abs() < 1e-12)) { r.w = None; };
    let mut best = s.clone(); flat(&mut best);
    // Hạ bậc trước: đường đã nâng bậc có nút lặp, hạ xong còn ít nút phải thử
    loop {
        let mut cut = false;
        while best.p > 3 { let Some(r) = lower(&best).filter(|r| same(s, r, lim)) else { break }; best = r; cut = true; }
        for f in [0.1, 1e-3] { let mut r = best.clone(); let (a, b) = r.dom(); for u in r.knots_in(a, b) { if u > a && u < b { r = r.drop_knot(u, lim * f).0; } } if r.c.len() == best.c.len() { break; } if same(s, &r, lim) { best = r; cut = true; break; } }
        if !cut { break; }
    }
    if best.c.len() == n && best.w.is_some() == s.w.is_some() { None } else { flat(&mut best); Some(best) }
}
