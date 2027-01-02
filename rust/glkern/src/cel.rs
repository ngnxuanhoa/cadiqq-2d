//! Tìm chỗ rộng nhất cho một dòng chữ trong ô khung tên (ô hình bất kỳ, đã xoay về hệ dọc theo dòng chữ).
//! Nhập: px py (điểm đặt), x0 y0 (điểm nằm trong ô), dn up (đáy, đỉnh khối chữ so với điểm đặt), w (bề rộng dòng), fl fr (phần bề rộng nằm trái, phải điểm đặt),
//!   ol or (phần thò ra của chữ nghiêng), minw (hệ số bề rộng chữ nhỏ nhất), h (cao chữ), số cạnh, số chữ khác, cạnh [x1 y1 x2 y2]…, khung chữ khác [minx miny maxx maxy]…
//! Ra: q x y: tỉ lệ bề rộng dòng chữ giữ được (0–1), điểm đặt; rỗng: ô hở hoặc không có chỗ.
//! Cỡ chữ theo q: q ≥ minw chỉ bóp bề rộng; nhỏ hơn thì bề rộng = minw và hạ cao chữ k = q / minw.
struct Job<'a> { px: f64, py: f64, dn: f64, up: f64, w: f64, fl: f64, fr: f64, ol: f64, or: f64, minw: f64, h: f64, q: &'a [f64], t: &'a [f64] }
/// Đoạn thẳng đứng x, lo…hi không cắt cạnh nào: mọi điểm trên đó cùng một ô
struct Col { x: f64, lo: f64, hi: f64 }

/// Khoảng trống quanh u0 của dải lo…hi giữa các cạnh; i = 0: theo ngang, 1: theo đứng
fn gap(q: &[f64], i: usize, u0: f64, lo: f64, hi: f64) -> Option<(f64, f64)> {
    let j = 1 - i; let (mut l, mut r) = (f64::NEG_INFINITY, f64::INFINITY);
    for s in q.chunks_exact(4) {
        let (v0, v1) = (s[j].min(s[2 + j]), s[j].max(s[2 + j])); if v1 <= lo || v0 >= hi { continue; } let (mut a, mut b) = (s[i], s[2 + i]);
        if v1 - v0 > 1e-12 { let at = |v: f64| s[i] + (s[2 + i] - s[i]) * (v - s[j]) / (s[2 + j] - s[j]); let (c, d) = (at(lo.max(v0)), at(hi.min(v1))); a = c; b = d; }
        let (n, m) = (a.min(b), a.max(b)); if m <= u0 { l = l.max(m); } else if n >= u0 { r = r.min(n); } else { return None; }
    }
    if l.is_finite() && r.is_finite() && r > l { Some((l, r)) } else { None }
}
impl Job<'_> {
    fn size(&self, q: f64) -> f64 { (q / self.minw).min(1.0) }
    /// Khối chữ cỡ q, giữa ở độ cao m, trong khoảng trống quanh cột c: điểm đặt gần px nhất
    fn place(&self, c: &Col, m: f64, q: f64) -> Option<f64> {
        let k = self.size(q); let s = ((self.up - self.dn) / 2.0 + 0.2 * self.h) * k; let (lo, hi) = (m - s, m + s); if lo < c.lo - 1e-9 * self.h || hi > c.hi + 1e-9 * self.h { return None; }
        let (l, r) = gap(self.q, 0, c.x, lo, hi)?; let p = (0.3 * self.h).min(0.06 * (r - l)); let (l, r) = (l + p, r - p); let g = 0.05 * self.h * k;
        let mut b: Vec<(f64, f64)> = self.t.chunks_exact(4).filter(|t| t[1] < hi + g && t[3] > lo - g && t[0] < r && t[2] > l).map(|t| (t[0] - 0.3 * self.h, t[2] + 0.3 * self.h)).collect();
        b.sort_by(|a, b| a.0.total_cmp(&b.0)); b.push((r, r)); let (a0, a1) = (self.fl * self.w * q + self.ol * k, self.fr * self.w * q + self.or * k); let (mut at, mut best) = (l, None::<f64>);
        for (u, v) in b { let (x0, x1) = (at + a0, u.min(r) - a1); if x1 >= x0 { let x = self.px.max(x0).min(x1); if best.map_or(true, |z| (x - self.px).abs() < (z - self.px).abs()) { best = Some(x); } } at = at.max(v); }
        best
    }
    /// Cỡ lớn nhất đặt được ở (c, m), biết cỡ q0 đặt được
    fn grow(&self, c: &Col, m: f64, q0: f64) -> f64 { if self.place(c, m, 1.0).is_some() { return 1.0; } let (mut a, mut b) = (q0, 1.0); for _ in 0..26 { let q = (a + b) / 2.0; if self.place(c, m, q).is_some() { a = q; } else { b = q; } } a }
}
/// Các cột phủ vùng kín chứa (x, y): từ mỗi cột đi ngang theo khoảng trống rồi đi đứng tiếp
fn cols(q: &[f64], x: f64, y: f64) -> Vec<Col> {
    let mut v: Vec<Col> = Vec::new(); let add = |v: &mut Vec<Col>, x: f64, y: f64, d: f64| { if v.len() >= 48 || v.iter().any(|c| (c.x - x).abs() <= d && c.lo < y && y < c.hi) { return; } if let Some((lo, hi)) = gap(q, 1, y, x - 1e-9, x + 1e-9) { v.push(Col { x, lo, hi }); } };
    add(&mut v, x, y, 0.0); let mut i = 0;
    while i < v.len() { let (x, lo, hi) = (v[i].x, v[i].lo, v[i].hi); for k in 0..24 { let y = lo + (hi - lo) * (k as f64 + 0.5) / 24.0; if let Some((l, r)) = gap(q, 0, x, y - 1e-9, y + 1e-9) { for f in [0.5, 0.12, 0.88] { add(&mut v, l + (r - l) * f, y, 0.06 * (r - l)); } } else { return Vec::new(); } } i += 1; }
    v
}
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if let Some(r) = find(inp) { out.extend(r); } }
fn find(i: &[f64]) -> Option<[f64; 3]> {
    let (nq, nt) = (*i.get(13)? as usize * 4, *i.get(14)? as usize * 4); let e = i.get(15..15 + nq + nt)?; if i[..15].iter().any(|v| !v.is_finite()) { return None; }
    let mut j = Job { px: i[0], py: i[1], dn: i[4], up: i[5], w: i[6], fl: i[7], fr: i[8], ol: i[9], or: i[10], minw: i[11], h: i[12], q: &e[..nq], t: &e[nq..] }; if !(j.w > 0.0 && j.h > 0.0 && j.up > j.dn) { return None; }
    let cs = cols(j.q, i[2], i[3]); if cs.is_empty() { return None; }
    // chỉ giữ cạnh quanh vùng: mọi khoảng trống đều bị chặn trong khung bao của vùng
    let (mut x0, mut x1) = (f64::INFINITY, f64::NEG_INFINITY); let (y0, y1) = cs.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |a, c| (a.0.min(c.lo), a.1.max(c.hi)));
    for c in &cs { for k in 0..24 { let y = c.lo + (c.hi - c.lo) * (k as f64 + 0.5) / 24.0; if let Some((l, r)) = gap(j.q, 0, c.x, y - 1e-9, y + 1e-9) { x0 = x0.min(l); x1 = x1.max(r); } } } let d = 0.2 * (x1 - x0) + 1e-6;
    let near: Vec<f64> = j.q.chunks_exact(4).filter(|s| s[0].max(s[2]) >= x0 - d && s[0].min(s[2]) <= x1 + d && s[1].max(s[3]) >= y0 - 1e-6 && s[1].min(s[3]) <= y1 + 1e-6).flatten().copied().collect(); j.q = &near;
    let m0 = j.py + (j.dn + j.up) / 2.0; const N: usize = 64; let mid = |c: &Col, k: usize| if k == 0 { m0 } else { c.lo + (c.hi - c.lo) * (k as f64 - 0.5) / N as f64 };
    // 1. cỡ lớn nhất trong cả ô, rồi dò mịn quanh chỗ đó
    let (mut q, mut at) = (0.0, None); let floor = 0.05 * j.minw;
    for (n, c) in cs.iter().enumerate() { for k in 0..=N { let (m, t) = (mid(c, k), if q > 0.0 { q * 1.0001 } else { floor }); if q < 1.0 && j.place(c, m, t.min(1.0)).is_some() { q = j.grow(c, m, t.min(1.0)); at = Some((n, m)); } } }
    let (n, mut m) = at?; let c = &cs[n]; let mut s = (c.hi - c.lo) / N as f64;
    for _ in 0..14 { for y in [m - s, m + s] { let t = (q * 1.00001).min(1.0); if q < 1.0 && j.place(c, y, t).is_some() { q = j.grow(c, y, t); m = y; } } s /= 2.0; }
    // 2. trong các chỗ gần bằng cỡ đó, chọn chỗ gần vị trí cũ nhất, kéo về gần thêm
    let t = if q >= 1.0 { 1.0 } else { q * 0.99 }; let cost = |x: f64, m: f64, k: f64| (x - j.px).hypot(m - (j.dn + j.up) / 2.0 * k - j.py); let k = j.size(t); let mut b = (f64::INFINITY, n, m);
    for (n, c) in cs.iter().enumerate() { for i in 0..=N { let m = mid(c, i); if let Some(x) = j.place(c, m, t) { let d = cost(x, m, k); if d < b.0 { b = (d, n, m); } } } } if let Some(x) = j.place(c, m, t) { let d = cost(x, m, k); if d < b.0 { b = (d, n, m); } }
    let c = &cs[b.1]; let mut s = (c.hi - c.lo) / N as f64; for _ in 0..20 { for y in [b.2 - s, b.2 + s] { if let Some(x) = j.place(c, y, t) { let d = cost(x, y, k); if d < b.0 { b = (d, b.1, y); } } } s /= 2.0; }
    let q = j.grow(c, b.2, t); let x = j.place(c, b.2, q)?; Some([q, x, b.2 - (j.dn + j.up) / 2.0 * j.size(q)])
}
