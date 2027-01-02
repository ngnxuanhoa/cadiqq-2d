//! OVERKILL (trước đây ở js/overkill.js): bỏ hình trùng, dọn đa tuyến, gộp đoạn thẳng, cung, cung elip chồng nhau hoặc nối tiếp.
//! JS (js/overkill.js) đánh số khoá thuộc tính (chỉ đối tượng cùng khoá mới được so), gói hình, dựng lại đối tượng từ kết quả.
//!
//! Vùng nhập: dung sai, cờ (1 dọn đa tuyến, 2 chồng một phần, 4 nối tiếp, 8 giữ đa tuyến, 16 chỉ gồm spline: gộp các spline cùng nằm trên một đường thẳng, đường tròn, elip, parabol, hyperbol), số đối tượng; mỗi đối tượng:
//!   loại, khoá so trùng, khoá gộp, cờ (1 đang được liên kết: giữ nguyên, 2 nằm phẳng, 4 đa tuyến đã làm cong), tâm hộp bao x, y (NaN: không có), rồi hình:
//!   0 đoạn: x1 y1 x2 y2 | 1 cung: x y r a1 a2 | 2 tròn: x y r | 3 elip: x y, trục lớn x y, tỉ lệ, t1, t2 | 4 đa tuyến: kín, n, (x y độ khum, bề rộng đầu, cuối)…
//!   | 5 spline: bậc, số nút, nút…, số đỉnh, x y…, số trọng số, w…
//! Vùng xuất: số trùng, số gộp, số bị xoá, chỉ số…, rồi các mục: việc (0 thay hình, 1 thêm đoạn/cung/tròn/elip, 2 thêm đa tuyến), chỉ số nguồn, loại, hình
//!   (0 đoạn, 1 cung, 2 tròn, 3 elip như trên; 4 đa tuyến: kín, n, (đỉnh gốc hoặc -1, x, y, độ khum, bề rộng đầu, cuối, có đổi độ khum/bề rộng)…).
//!   5 spline: như vùng nhập (đoạn parabol, hyperbol).
//!   Loại có thể khác loại của đối tượng nguồn: spline hoặc cung elip gần tròn phải kéo dài theo đường mà nó nằm trên.
use crate::cone::{Cone, Ends};
use crate::geo::*;
use crate::off::Uf;
use crate::spl::{put, Rd, Sp};
use std::cell::OnceCell;
use std::collections::HashMap;
use std::f64::consts::PI;
use std::hash::{BuildHasherDefault, Hash, Hasher};

#[derive(Default)]
struct Fx(u64);
impl Hasher for Fx {
    fn finish(&self) -> u64 { self.0 ^ (self.0 >> 29) }
    fn write(&mut self, b: &[u8]) { for &x in b { self.write_u64(x as u64); } }
    fn write_u64(&mut self, x: u64) { self.0 = (self.0.rotate_left(23) ^ x).wrapping_mul(0x9E37_79B9_7F4A_7C15); }
    fn write_i64(&mut self, x: i64) { self.write_u64(x as u64); }
    fn write_u32(&mut self, x: u32) { self.write_u64(x as u64); }
    fn write_u8(&mut self, x: u8) { self.write_u64(x as u64); }
    fn write_usize(&mut self, x: usize) { self.write_u64(x as u64); }
}
type Map<K, V> = HashMap<K, V, BuildHasherDefault<Fx>>;
/// Nhóm theo khoá, giữ thứ tự gặp lần đầu
fn group<K: Hash + Eq>(it: impl Iterator<Item = (K, usize)>) -> Vec<Vec<usize>> { let (mut m, mut o): (Map<K, usize>, Vec<Vec<usize>>) = Default::default(); for (k, i) in it { let n = o.len(); let j = *m.entry(k).or_insert(n); if j == n { o.push(Vec::new()); } o[j].push(i); } o }

fn near(a: P, b: P, t: f64) -> bool { (a.x - b.x).abs() <= t && (a.y - b.y).abs() <= t && hypot(a.x - b.x, a.y - b.y) <= t }
fn ang_near(a: f64, b: f64, t: f64) -> bool { let d = norm_ang(a - b); d <= t || d >= TAU - t }
fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }

/// Đỉnh đa tuyến; src: đỉnh gốc (-1: mới), ch: đã đổi độ khum hoặc bề rộng
#[derive(Clone, Copy)]
struct V { p: P, b: f64, w0: f64, w1: f64, src: f64, ch: bool }
/// Elip: trục lớn quay về một phía của một hướng lệch hẳn khỏi các góc hay gặp (mf: đã đổi chiều, tham số dời nửa vòng) để so hai elip vẽ ngược trục
#[derive(Clone, Copy, Default)]
struct Ell { c: P, maj: P, q: f64, r: f64, mf: bool, s: f64, w: f64 }
impl Ell {
    fn new(g: &[f64]) -> Ell {
        let (m, w) = (p(g[2], g[3]), sweep(g[5], g[6])); let a = hypot(m.x, m.y); let mf = m.x * 0.7955 + m.y * 0.606 < 0.0; let full = w >= TAU - 1e-9;
        Ell { c: p(g[0], g[1]), maj: if mf { p(-m.x, -m.y) } else { m }, q: a * g[4], r: a, mf, s: if full { 0.0 } else { norm_ang(g[5] + if mf { PI } else { 0.0 }) }, w: if full { TAU } else { w } }
    }
    fn same(&self, b: &Ell, t: f64) -> bool { near(self.c, b.c, t) && near(self.maj, b.maj, t) && (self.q - b.q).abs() <= t }
}
struct Ent<'a> { ty: u8, kt: u32, ks: u32, pin: bool, flat: bool, crv: bool, cx: f64, cy: f64, g: &'a [f64], pl: Vec<V>, closed: bool }

fn rev(pl: &[V], closed: bool) -> Vec<V> { let n = pl.len(); (0..n).rev().map(|i| { let s = pl[(i + n - 1) % n]; let ok = closed || i > 0; V { b: if ok && s.b != 0.0 { -s.b } else { 0.0 }, w0: if ok { s.w1 } else { 0.0 }, w1: if ok { s.w0 } else { 0.0 }, ..pl[i] } }).collect() }
/// Hai đối tượng cùng loại, cùng thuộc tính có trùng hình không (không kể chiều vẽ)
fn twin(a: &Ent, b: &Ent, tol: f64) -> bool {
    let (g, h) = (a.g, b.g); let q = |g: &[f64], i: usize| p(g[i], g[i + 1]); let ok = |x: f64, y: f64, t: f64| x == y || (x - y).abs() <= t;
    match a.ty {
        0 => (near(q(g, 0), q(h, 0), tol) && near(q(g, 2), q(h, 2), tol)) || (near(q(g, 0), q(h, 2), tol) && near(q(g, 2), q(h, 0), tol)),
        1 => near(q(g, 0), q(h, 0), tol) && (g[2] - h[2]).abs() <= tol && ang_near(g[3], h[3], tol / g[2]) && ang_near(g[4], h[4], tol / g[2]),
        2 => near(q(g, 0), q(h, 0), tol) && (g[2] - h[2]).abs() <= tol,
        3 => { let (u, v) = (Ell::new(g), Ell::new(h)); let f = tol / u.r; u.same(&v, tol) && (u.w - v.w).abs() <= 2.0 * f && (u.w >= TAU - f || (ang_near(u.s, v.s, f) && ang_near(u.s + u.w, v.s + v.w, f))) }
        4 => {
            let n = a.pl.len(); if a.closed != b.closed || n != b.pl.len() { return false; }
            let eq = |u: &V, v: &V, last: bool| near(u.p, v.p, tol) && (last || ((u.b - v.b).abs() <= 1e-6 && ok(u.w0, v.w0, tol) && ok(u.w1, v.w1, tol)));
            let fit = |l: &[V]| (0..if a.closed { n } else { 1 }).any(|s| (0..n).all(|i| eq(&a.pl[i], &l[(i + s) % n], !a.closed && i == n - 1))); fit(&b.pl) || fit(&rev(&b.pl, b.closed))
        }
        _ => {
            let f = tol.min(1e-3); if g.len() != h.len() { return false; } let nk = g[1] as usize; let nc = g[2 + nk] as usize; if g[1] != h[1] || g[2 + nk] != h[2 + nk] || !ok(g[0], h[0], f) { return false; }
            let c = 3 + nk; let w = c + nc * 2; if g[w] != h[w] { return false; } if g.iter().zip(h).all(|(x, y)| ok(*x, *y, f)) { return true; } // ngược chiều:
            let s = h[2] + h[1 + nk]; (0..nk).all(|i| ok(g[2 + i], s - h[1 + nk - i], f)) && (0..nc).all(|i| { let j = c + (nc - 1 - i) * 2; ok(g[c + i * 2], h[j], f) && ok(g[c + i * 2 + 1], h[j + 1], f) }) && (0..g[w] as usize).all(|i| ok(g[w + 1 + i], h[h.len() - 1 - i], f))
        }
    }
}

/// Dọn một đa tuyến: bỏ đỉnh trùng, đỉnh thẳng hàng, cung liền trên cùng đường tròn. Bề rộng thuôn chỉ gộp khi nét thuôn liền mạch. Trả về có đổi hay không
fn clean(l: &mut Vec<V>, closed: bool, tol: f64) -> bool {
    let mut cut = false; let mut i = 0;
    while i < l.len() && l.len() > 2 {
        let n = l.len(); let j = (i + 1) % n; if j == 0 && !closed { break; } if !near(l[i].p, l[j].p, tol) { i += 1; continue; } cut = true;
        if j == 0 { l.pop(); } else if j == n - 1 && !closed { l[i] = V { p: l[j].p, b: 0.0, w0: 0.0, w1: 0.0, src: -1.0, ch: true }; l.remove(j); } else { l[j].p = l[i].p; l.remove(i); }
    }
    let mut via: Vec<Vec<P>> = vec![Vec::new(); l.len()]; let mut i = !closed as usize;
    while i < (if closed { l.len() } else { l.len().saturating_sub(1) }) && l.len() > 2 {
        let n = l.len(); let h = (i + n - 1) % n; let (a, m, c) = (l[h], l[i], l[(i + 1) % n]); i += 1; let (la, lm) = (dist(a.p, m.p), dist(m.p, c.p)); if !(la > 0.0) || !(lm > 0.0) { continue; } let (mut b, mut ka, mut km) = (0.0, la, lm);
        if a.b == 0.0 && m.b == 0.0 { // duỗi thẳng rất chặt, tính cả các đỉnh đã bỏ: không làm mòn đường cong nhiều cạnh nhỏ
            let ln = dist(a.p, c.p); let u = sub(c.p, a.p); let lim = tol.min(1e-6 + ln * 1e-9); if !(ln > 0.0) || dot(sub(m.p, a.p), sub(c.p, m.p)) <= 0.0 || !via[h].iter().chain([&m.p]).chain(&via[i - 1]).all(|&v| cross(sub(v, a.p), u).abs() / ln <= lim) { continue; }
        } else {
            if !(a.b * m.b > 0.0) { continue; } let ((ca, ra), (cb, rb)) = (bulge_arc(a.p, m.p, a.b), bulge_arc(m.p, c.p, m.b)); let s = 4.0 * (atan(a.b) + atan(m.b)); if !near(ca, cb, tol) || (ra - rb).abs() > tol || s.abs() >= TAU - 1e-6 || (closed && n < 3) { continue; }
            b = tan(s / 4.0); ka = atan(a.b).abs(); km = atan(m.b).abs();
        }
        if (a.w1 - m.w0).abs() > tol || (a.w0 + (m.w1 - a.w0) * ka / (ka + km) - a.w1).abs() > tol { continue; }
        i -= 1; let mv = std::mem::take(&mut via[i]); via[h].push(m.p); via[h].extend(mv); l[h] = V { b, w1: m.w1, ch: true, ..a }; l.remove(i); via.remove(i); cut = true;
    }
    cut
}

/// Đoạn thẳng, cung hoặc cung elip đang xét; fa, fb: đầu tự do (kéo dài, nối tiếp được); e: chỉ số đối tượng gốc; rec: cạnh của đa tuyến nào
#[derive(Clone, Default)]
struct Sg { k: u8, a: P, b: P, c: P, r: f64, s: f64, w: f64, maj: P, q: f64, mf: bool, fa: bool, fb: bool, e: usize, fix: bool, key: (u32, u64), rec: Option<usize>, w0: f64, w1: f64, off: bool, rv: bool, guest: bool, dead: bool, md: bool, made: bool, circle: bool, t0: f64, t1: f64, fl: bool, fits: bool, via: Vec<P> }
impl Sg {
    fn len(&self) -> f64 { if self.k == 0 { dist(self.a, self.b) } else { self.r * self.w } }
    fn ell_same(&self, t: &Sg, tol: f64) -> bool { near(self.c, t.c, tol) && near(self.maj, t.maj, tol) && (self.q - t.q).abs() <= tol }
    fn vtx(&self) -> [V; 2] {
        let v = |p: P, b: f64| V { p, b, w0: 0.0, w1: 0.0, src: -1.0, ch: true }; if self.k == 0 { return [v(self.a, 0.0), v(self.b, 0.0)]; }
        let at = |a: f64| p(self.c.x + self.r * cos(a), self.c.y + self.r * sin(a)); let (q0, q1, b) = (at(self.s), at(self.s + self.w), tan(self.w / 4.0)); if self.rv { [v(q1, -b), v(q0, 0.0)] } else { [v(q0, b), v(q1, 0.0)] }
    }
}
/// Hộp bao của đoạn, cung (cung elip: cả elip)
fn seg_box(s: &Sg) -> [f64; 4] {
    if s.k == 0 { return [s.a.x.min(s.b.x), s.a.y.min(s.b.y), s.a.x.max(s.b.x), s.a.y.max(s.b.y)]; } let (c, r) = (s.c, s.r); if s.k == 2 || s.w >= TAU { return [c.x - r, c.y - r, c.x + r, c.y + r]; }
    let mut b = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY]; let mut add = |u: f64, v: f64| { let q = p(c.x + r * u, c.y + r * v); b = [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]; };
    for a in [s.s, s.s + s.w] { add(cos(a), sin(a)); } for (i, (u, v)) in [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)].into_iter().enumerate() { if norm_ang(i as f64 * PI / 2.0 - s.s) <= s.w { add(u, v); } } b
}
/// Điểm q so với đường chứa h (đường thẳng, đường tròn, elip) → (khoảng cách, vị trí dọc đường: độ dài hoặc góc)
fn off_line(h: &Sg, q: P) -> (f64, f64) {
    match h.k {
        0 => { let (d, l, v) = (sub(h.b, h.a), h.len(), sub(q, h.a)); (cross(d, v).abs() / l, dot(d, v) / l) }
        1 => ((dist(h.c, q) - h.r).abs(), atan2(q.y - h.c.y, q.x - h.c.x)),
        _ => { let (v, m) = (sub(q, h.c), h.maj); let (x, y) = (dot(v, m) / h.r / h.r, cross(m, v) / h.r / h.q); let f = hypot(x, y); ((f - 1.0).abs() * f / hypot(x / h.r, y / h.q), atan2(y, x)) }
    }
}
/// Đường cong đi qua các điểm q (spline, cung elip gần tròn) nằm hẳn trên đường chứa h, chạy một chiều → (độ lệch lớn nhất, đoạn cùng loại với h)
fn ride(h: &Sg, q: &[P], tol: f64) -> Option<(f64, Sg)> {
    let (mut dev, mut w, mut last, mut dir, e) = (0.0f64, 0.0, 0.0, 0.0, if h.k == 0 { tol } else { tol / h.r });
    for (i, &v) in q.iter().enumerate() {
        let (d, t) = off_line(h, v); if !(d <= tol) { return None; } dev = dev.max(d);
        if i > 0 { let mut s = t - last; if h.k != 0 { if s > PI { s -= TAU; } else if s < -PI { s += TAU; } } if s.abs() > e * 1e-3 { if dir != 0.0 && s * dir < 0.0 { return None; } dir = sign(s); } w += s; } last = t;
    }
    let (a, b) = (*q.first()?, *q.last()?); let g = Sg { k: h.k, guest: true, fa: true, fb: true, ..Default::default() }; if h.k == 0 { return if w.abs() > 4.0 * tol { Some((dev, Sg { a, b, ..g })) } else { None }; }
    if !(w.abs() > 4.0 * e) || w.abs() > TAU + e { return None; } let full = w.abs() >= TAU - e; let s = off_line(h, if w > 0.0 { a } else { b }).1;
    Some((dev, Sg { c: h.c, r: h.r, maj: h.maj, q: h.q, s: if full { 0.0 } else { norm_ang(s) }, w: if full { TAU } else { w.abs() }, fa: !full, fb: !full, ..g }))
}
/// Spline thẳng, chạy một chiều từ đầu tới cuối → đoạn thẳng nối hai đầu (None: không thẳng hoặc có chỗ quay lại)
fn straight(sp: &Sp, tol: f64) -> Option<Sg> {
    let (u, v) = sp.dom(); let h = Sg { a: sp.at(u), b: sp.at(v), ..Default::default() }; if !(h.len() > 4.0 * tol) || ![0.23, 0.5, 0.81].iter().all(|f| off_line(&h, sp.at(u + (v - u) * f)).0 <= tol) { return None; } ride(&h, &sp.samples().1, tol).map(|r| r.1)
}
/// Đường tròn hoặc elip chứa spline (None: không phải). Đường gần thẳng bỏ qua: không xác định chắc được tâm
fn conic(sp: &Sp, tol: f64) -> Option<Sg> {
    if sp.p < 2 { return None; } let (u, v) = sp.dom(); let at = |f: f64| sp.at(u + (v - u) * f); let q = [0.0, 0.2, 0.4, 0.6, 0.8].map(at); let o = p(q.iter().map(|q| q.x).sum::<f64>() / 5.0, q.iter().map(|q| q.y).sum::<f64>() / 5.0);
    let k = q.iter().map(|&a| dist(a, o)).fold(0.0, f64::max); if !(k > 0.0) || !k.is_finite() { return None; } let w = q.map(|a| p((a.x - o.x) / k, (a.y - o.y) / k));
    let bow = (0..5).flat_map(|i| (0..i).map(move |j| (i, j))).map(|(i, j)| { let d = sub(w[i], w[j]); let l = hypot(d.x, d.y); if l > 0.0 { w.iter().map(|&a| cross(d, sub(a, w[j])).abs() / l).fold(0.0, f64::max) } else { 0.0 } }).fold(0.0, f64::max); if !(bow > 1e-3f64.max(20.0 * tol / k)) { return None; }
    let more = [0.1, 0.3, 0.5, 0.7, 0.93, 1.0].map(at); let ok = |h: Sg| if h.r > 0.0 && h.r.is_finite() && q.iter().chain(&more).all(|&a| off_line(&h, a).0 <= tol) { ride(&h, &sp.samples().1, tol).map(|r| r.1) } else { None };
    let (a, b) = (sub(w[2], w[0]), sub(w[4], w[0])); let d = 2.0 * cross(a, b); if d.abs() > 1e-12 { // đường tròn qua ba điểm
        let (m, n) = (dot(a, a), dot(b, b)); let c = p((b.y * m - a.y * n) / d, (a.x * n - b.x * m) / d); if let Some(g) = ok(Sg { k: 1, c: p(o.x + (w[0].x + c.x) * k, o.y + (w[0].y + c.y) * k), r: hypot(c.x, c.y) * k, ..Default::default() }) { return Some(g); }
    }
    // elip qua năm điểm: A x² + B xy + C y² + D x + E y = 1
    let mut m = w.map(|a| [a.x * a.x, a.x * a.y, a.y * a.y, a.x, a.y, 1.0]);
    for i in 0..5 { let j = (i..5).max_by(|&a, &b| cmp(m[a][i].abs(), m[b][i].abs()))?; m.swap(i, j); let r = m[i]; if !(r[i].abs() > 1e-13) { return None; } for (j, x) in m.iter_mut().enumerate() { if j != i { let f = x[i] / r[i]; for z in i..6 { x[z] -= f * r[z]; } } } }
    let [a, b, c, d, e] = std::array::from_fn(|i| m[i][5] / m[i][i]); let t = 4.0 * a * c - b * b; if !(t > 0.0) { return None; } let z = p((b * e - 2.0 * c * d) / t, (b * d - 2.0 * a * e) / t); let f = 1.0 - (d * z.x + e * z.y) / 2.0; if !(f / a > 0.0) { return None; }
    let (h, g) = ((a + c) / 2.0 / f, hypot(a - c, b) / 2.0 / f.abs()); if !(h - g > 0.0) { return None; } let (r, q) = (1.0 / (h - g).sqrt(), 1.0 / (h + g).sqrt()); let th = atan2(-b / f, (c - a) / f) / 2.0; let mut j = p(cos(th) * r * k, sin(th) * r * k); if j.x * 0.7955 + j.y * 0.606 < 0.0 { j = p(-j.x, -j.y); }
    ok(Sg { k: 2, c: p(o.x + z.x * k, o.y + z.y * k), maj: j, r: hypot(j.x, j.y), q: q * k, ..Default::default() })
}
/// Cung thoải viết theo điểm o trên cung, pháp tuyến n, độ cong k (có dấu): tính đúng cả khi bán kính lớn gấp hàng triệu lần chiều dài, lúc tâm và góc không còn đủ chữ số
#[derive(Clone, Copy)]
struct Flat { o: P, n: P, k: f64 }
impl Flat {
    /// Cung qua a, m, b (quay không quá nửa vòng)
    fn new(a: P, m: P, b: P) -> Option<Flat> {
        let (d, v) = (sub(b, a), sub(m, a)); let (l, lv, lw) = (hypot(d.x, d.y), hypot(v.x, v.y), dist(m, b)); if !(l > 0.0 && lv > 0.0 && lw > 0.0) { return None; } let k = 2.0 * cross(v, d) / (l * lv * lw);
        let sn = k * l / 2.0; if !(sn.abs() < 0.9) { return None; } let cs = (1.0 - sn * sn).sqrt(); let (ux, uy) = (d.x / l, d.y / l); let t = p(ux * cs + uy * sn, uy * cs - ux * sn); Some(Flat { o: a, n: p(-t.y, t.x), k })
    }
    /// Khoảng cách tới cung, vị trí dọc cung kể từ o (chiều dài có dấu)
    fn at(&self, q: P) -> (f64, f64) {
        let v = sub(q, self.o); let (h, t) = (dot(v, self.n), cross(v, self.n)); let (x, y) = (1.0 - self.k * h, self.k * t); let g = 1.0 + hypot(x, y); (((2.0 * h - self.k * dot(v, v)) / g).abs(), if y.abs() < 1e-9 && x > 0.0 { t / x } else { atan2(y, x) / self.k })
    }
    /// Độ lệch lớn nhất của các điểm q (quá tol: None)
    fn dev(&self, q: &[P], tol: f64) -> Option<f64> { let mut m = 0.0f64; for &q in q { let d = self.at(q).0; if !(d <= tol) { return None; } m = m.max(d); } Some(m) }
    /// Điểm q chạy một chiều dọc cung → (đầu, cuối); đầu nhỏ hơn cuối
    fn way(&self, q: &[P], tol: f64) -> Option<(f64, f64)> {
        let turn = if self.k == 0.0 { f64::INFINITY } else { TAU / self.k.abs() }; let a = self.at(*q.first()?).1; let (mut t, mut lo, mut hi) = (a, a, a);
        for &q in q { let mut x = self.at(q).1; if x - t > turn / 2.0 { x -= turn; } else if t - x > turn / 2.0 { x += turn; } t = x; if (x - a).abs() < (hi - lo) - tol * 0.01 || (hi - a > tol * 0.01 && a - lo > tol * 0.01) { return None; } lo = lo.min(x); hi = hi.max(x); } // qua phía đối diện o thì vị trí nhảy một vòng
        if t > a { Some((a, t)) } else { Some((t, a)) }
    }
}
/// Bình phương tối thiểu: mỗi hàng là hệ số và vế phải (phép quay Givens, không lập ma trận chuẩn nên không mất nửa số chữ số)
pub fn lsq<const N: usize>(rows: impl Iterator<Item = ([f64; N], f64)>) -> Option<[f64; N]> {
    let (mut r, mut z) = ([[0.0f64; N]; N], [0.0f64; N]);
    for (mut a, mut b) in rows { for i in 0..N {
        if a[i] == 0.0 { continue; } let h = hypot(r[i][i], a[i]); let (c, s) = (r[i][i] / h, a[i] / h);
        for j in i..N { let (x, y) = (r[i][j], a[j]); r[i][j] = c * x + s * y; a[j] = c * y - s * x; } let x = z[i]; z[i] = c * x + s * b; b = c * b - s * x;
    } }
    let top = (0..N).map(|i| r[i][i].abs()).fold(0.0, f64::max); let mut x = [0.0; N];
    for i in (0..N).rev() { if !(r[i][i].abs() > top * 1e-14) { return None; } x[i] = (z[i] - (i + 1..N).map(|j| r[i][j] * x[j]).sum::<f64>()) / r[i][i]; } Some(x)
}
/// Hệ trục theo dây cung của các điểm (điểm, trọng số), co giãn theo chiều dài và độ vồng → gốc, góc quay, hai tỉ lệ, các điểm (x, y, căn trọng số)
pub fn frame(q: &[(P, f64)]) -> Option<(P, f64, f64, f64, Vec<(f64, f64, f64)>)> {
    let sw: f64 = q.iter().map(|q| q.1).sum(); let mean = |f: &dyn Fn(P) -> f64| q.iter().map(|q| f(q.0) * q.1).sum::<f64>() / sw; let o0 = q.first()?.0; let o = p(o0.x + mean(&|v| v.x - o0.x), o0.y + mean(&|v| v.y - o0.y));
    let (xx, xy, yy) = (mean(&|v| (v.x - o.x) * (v.x - o.x)), mean(&|v| (v.x - o.x) * (v.y - o.y)), mean(&|v| (v.y - o.y) * (v.y - o.y))); let t0 = atan2(2.0 * xy, xx - yy) / 2.0; let (u, v) = (cos(t0), sin(t0));
    let lx = |a: P| (a.x - o.x) * u + (a.y - o.y) * v; let ly = |a: P| (a.y - o.y) * u - (a.x - o.x) * v; let (sx, sy) = (mean(&|a| lx(a) * lx(a)).sqrt(), mean(&|a| ly(a) * ly(a)).sqrt()); if !(sx > 0.0 && sy > 0.0) { return None; }
    let l: Vec<(f64, f64, f64)> = q.iter().map(|&(a, w)| (lx(a) / sx, ly(a) / sy, w.sqrt())).collect(); Some((o, t0, sx, sy, l))
}
/// Elip khớp nhất với các điểm (điểm, trọng số). Trục toạ độ quay theo dây cung và co giãn theo độ vồng: cung thoải mấy cũng thành một parabol cân đối, hệ số không bị lẫn vào nhau.
/// free: đủ năm ẩn; không thì ép phần không đo được (hệ số y²) theo elip gần tròn nhất, dùng khi cung thoải tới mức sai số làm nó thành hyperbol
fn oval(q: &[(P, f64)], free: bool) -> Option<Sg> {
    let (o, t0, sx, sy, l) = frame(q)?; let (u, v) = (cos(t0), sin(t0)); let iso = (sy / sx) * (sy / sx); let mut m: Option<[f64; 6]> = None;
    // a x² + b xy + c y² + d x + e y + f = 0; các lượt sau chia cho độ dốc để sai số tính theo khoảng cách thật
    for _ in 0..4 {
        let g = |x: f64, y: f64, w: f64| m.map_or(w, |[a, b, c, d, e, _]| { let h = hypot((2.0 * a * x + b * y + d) / sx, (b * x + 2.0 * c * y + e) / sy); if h > 0.0 { w / (h * sy) } else { 0.0 } });
        m = Some(if free { let [a, b, c, d, e] = lsq(l.iter().map(|&(x, y, w)| { let w = g(x, y, w); ([x * x * w, x * y * w, y * y * w, x * w, y * w], w) }))?; [a, b, c, d, e, -1.0] }
        else { let c = m.map_or(0.0, |m| m[1] * m[1] / 4.0) + iso; let [b, d, e, f] = lsq(l.iter().map(|&(x, y, w)| { let w = g(x, y, w); ([x * y * w, x * w, y * w, w], -(x * x + c * y * y) * w) }))?; [1.0, b, c, d, e, f] });
    }
    let [a, b, c, d, e, f] = m?; let (a, b, c, d, e) = (a / sx / sx, b / sx / sy, c / sy / sy, d / sx, e / sy); let t = 4.0 * a * c - b * b; if !(t > 0.0) { return None; }
    let z = p((b * e - 2.0 * c * d) / t, (b * d - 2.0 * a * e) / t); let k = -(f + (d * z.x + e * z.y) / 2.0); if !(k / a > 0.0) { return None; }
    let n = (a + c).abs() / 2.0 + hypot(a - c, b) / 2.0; let (r, w) = ((k.abs() * 4.0 * n / t).sqrt(), (k.abs() / n).sqrt()); let th = atan2(-b / k, (c - a) / k) / 2.0 + t0; let mut j = p(cos(th) * r, sin(th) * r); if j.x * 0.7955 + j.y * 0.606 < 0.0 { j = p(-j.x, -j.y); }
    if !(w > r * 1e-4 && r.is_finite()) { return None; } Some(Sg { k: 2, c: p(o.x + z.x * u - z.y * v, o.y + z.x * v + z.y * u), maj: j, r: hypot(j.x, j.y), q: w.min(r), ..Default::default() })
}
/// Spline rất thoải (cung quay dưới 0,2 rad: tâm tính từ riêng nó không đủ chính xác để so với đường khác): q điểm mẫu, b hộp bao, bow độ lệch khỏi dây cung, len chiều dài, f: cung tròn chứa nó (None: chỉ có thể nằm trên elip), line: cũng là đoạn thẳng trong dung sai
struct Shal { e: usize, key: (u32, u64), fix: bool, q: Vec<P>, b: [f64; 4], bow: f64, len: f64, f: Option<Flat>, line: Option<Sg>, done: bool }
fn box_of(q: &[P]) -> [f64; 4] { q.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, q| [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]) }
/// Độ vồng nhỏ nhất còn đo được của đường q dài l
fn least(q: &[P], l: f64, tol: f64) -> f64 { (tol * 1e-3).max(64.0 * f64::EPSILON * (q[0].x.abs() + q[0].y.abs() + l)) }
/// Hai đầu dây cung và độ vồng của đường q
fn bow(q: &[P]) -> (f64, f64) { let h = Sg { a: q[0], b: q[q.len() - 1], ..Default::default() }; (h.len(), q.iter().map(|&q| off_line(&h, q).0).fold(0.0, f64::max)) }
/// Spline cong rất ít (không đủ để tìm elip) nhưng đúng là một cung tròn trong dung sai
fn shallow(sp: &Sp, tol: f64) -> Option<(Flat, f64)> {
    if sp.p < 2 { return None; } let (u, v) = sp.dom(); let at = |f: f64| sp.at(u + (v - u) * f); let (a, b) = (at(0.0), at(1.0)); let l = dist(a, b); if !(l > 4.0 * tol) { return None; }
    let h = Sg { a, b, ..Default::default() }; let quick = [0.2, 0.4, 0.6, 0.8].map(at); if !quick.iter().all(|&q| off_line(&h, q).0 <= l * 0.05) { return None; }
    let q = &sp.samples().1; let m = *q.iter().min_by(|&&x, &&y| cmp((dist(x, a) - dist(x, b)).abs(), (dist(y, a) - dist(y, b)).abs()))?; let f = Flat::new(a, m, b)?; f.dev(&quick, tol)?;
    let bow = bow(q).1; if !(bow > least(q, l, tol)) { return None; }
    let d = f.dev(q, tol)?; f.way(q, tol)?; if bow <= tol && d > bow * 0.2 { return None; } Some((f, bow))
}
/// Spline để tìm parabol, hyperbol chung: b hộp bao, a, z hai đầu, len dây cung, bow độ vồng (0: thẳng, kín hoặc không đo được), q điểm mẫu (chỉ tính khi cần)
struct Open { e: usize, key: (u32, u64), fix: bool, b: [f64; 4], a: P, z: P, len: f64, bow: f64, q: OnceCell<Vec<P>>, done: bool }
/// Parabol, hyperbol đã tìm được: các đầu đoạn xếp dọc đường (vị trí: cộng dồn khoảng cách, điểm)
struct Curve { c: Cone, at: Vec<(f64, P)> }
struct Rec { e: usize, pts: Vec<V>, changed: bool, closed: bool, segs: Vec<usize>, cut: bool }

/// Hộp bao xếp theo dải (STR), mỗi nút 16 con: hỏi các hộp chạm q
pub struct Boxes { ids: Vec<u32>, lv: Vec<Vec<[f64; 4]>> }
impl Boxes {
    pub fn new(bb: &[[f64; 4]]) -> Boxes {
        let mut ids: Vec<u32> = (0..bb.len() as u32).collect(); let mid = |i: u32, k: usize| bb[i as usize][k] + bb[i as usize][k + 2]; ids.sort_unstable_by(|&a, &b| cmp(mid(a, 0), mid(b, 0)));
        let s = (((bb.len() as f64 / 16.0).sqrt().ceil() as usize) * 16).max(16); for c in ids.chunks_mut(s) { c.sort_unstable_by(|&a, &b| cmp(mid(a, 1), mid(b, 1))); }
        let mut lv = vec![ids.iter().map(|&i| bb[i as usize]).collect::<Vec<_>>()];
        while lv[lv.len() - 1].len() > 16 { let n = lv[lv.len() - 1].chunks(16).map(|c| c.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |a, b| [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])])).collect(); lv.push(n); }
        Boxes { ids, lv }
    }
    pub fn query(&self, q: [f64; 4], f: &mut impl FnMut(usize)) { self.go(self.lv.len() - 1, 0, self.lv[self.lv.len() - 1].len(), &q, f) }
    fn go(&self, l: usize, i0: usize, i1: usize, q: &[f64; 4], f: &mut impl FnMut(usize)) { for i in i0..i1.min(self.lv[l].len()) { let b = &self.lv[l][i]; if b[0] <= q[2] && b[2] >= q[0] && b[1] <= q[3] && b[3] >= q[1] { if l == 0 { f(self.ids[i] as usize) } else { self.go(l - 1, i * 16, i * 16 + 16, q, f) } } } }
}

/// Đường có thể đưa về đoạn thẳng, cung mà nó nằm trên: cung elip gần tròn (at: vị trí trong danh sách đoạn, q: điểm mẫu) hoặc spline
struct Guest { at: usize, e: usize, key: (u32, u64), fix: bool, b: [f64; 4], q: Vec<P>, sp: Option<Sp>, done: bool }
impl Guest {
    fn pts(&self) -> &[P] { self.sp.as_ref().map_or(&self.q, |s| &s.samples().1) }
    /// Xét nhanh theo vài điểm, đủ loại gần hết
    fn may(&self, h: &Sg, tol: f64) -> bool { let Some(sp) = &self.sp else { return h.k == 1 }; let (u, v) = sp.dom(); (h.k == 0 || sp.p > 1) && [0.0, 0.37, 0.71, 1.0].iter().all(|f| off_line(h, sp.at(u + (v - u) * f)).0 <= tol) }
    fn put(&mut self, x: &mut Ctx, g: Sg) -> usize { self.done = true; if self.at == usize::MAX { self.at = x.s.len(); x.s.push(g); } else { x.s[self.at] = g; } self.at }
}
struct Ctx { tol: f64, part: bool, end: bool, keep: bool, s: Vec<Sg>, rec: Vec<Rec>, cur: Vec<Curve>, over: f64 }
impl Ctx {
    fn lock(&self, i: usize) -> bool { let s = &self.s[i]; s.fix || (self.keep && s.rec.is_some()) }
    fn drop(&mut self, i: usize) { self.s[i].dead = true; if let Some(r) = self.s[i].rec { self.rec[r].cut = true; } self.over += 1.0; }
    fn touch(&mut self, i: usize) { self.s[i].md = true; if let Some(r) = self.s[i].rec { self.rec[r].cut = true; } }
    /// Đoạn mới, lấy thuộc tính của đoạn i
    fn make(&mut self, i: usize, f: impl FnOnce(&mut Sg)) -> usize { let o = &self.s[i]; let mut n = Sg { k: o.k, a: o.a, b: o.b, maj: o.maj, q: o.q, mf: o.mf, e: o.e, key: o.key, w0: o.w0, w1: o.w1, fa: true, fb: true, made: true, ..Default::default() }; f(&mut n); self.s.push(n); self.s.len() - 1 }
    /// Đoạn thẳng cùng đường và (chồng nhau | nối tiếp: chạm đầu)
    fn line_pair(&self, s: &Sg, t: &Sg, chain: bool) -> bool {
        let tol = self.tol; let (s, t) = if t.len() > s.len() { (t, s) } else { (s, t) }; let u = sub(s.b, s.a); let l = hypot(u.x, u.y); let (ox, oy) = (u.x / l, u.y / l); let f = |q: P| ((q.x - s.a.x) * ox + (q.y - s.a.y) * oy, ((q.y - s.a.y) * ox - (q.x - s.a.x) * oy).abs());
        let a = f(t.a); if a.1 > tol { return false; } let b = f(t.b); if b.1 > tol { return false; } let (m, n) = (a.0.min(b.0), a.0.max(b.0)); let (lo, hi) = (m.max(0.0), n.min(l));
        if chain { (hi - lo).abs() <= tol } else if !self.part { m.abs() <= tol && (n - l).abs() <= tol } else { hi - lo > tol }
    }
    fn arc_pair(&self, s: &Sg, t: &Sg, chain: bool) -> bool {
        let e = self.tol / s.r; let (d, g) = (norm_ang(t.s - s.s), norm_ang(s.s - t.s)); let eq = d <= e || d >= TAU - e;
        if chain { ang_near(s.s + s.w, t.s, e) || ang_near(t.s + t.w, s.s, e) } else if !self.part { (s.w - t.w).abs() <= e && (eq || s.w > TAU - e) } else { eq || d < s.w - e || g < t.w - e }
    }
    /// Đoạn g (nằm trên đường chứa h) chồng lên h, hoặc nối vào một đầu tự do của h
    fn meets(&self, g: &Sg, h: &Sg, end: bool) -> bool {
        let e = if g.k == 0 { self.tol } else { self.tol / h.r }; if g.k == 0 { return self.line_pair(g, h, false) || (end && !g.fix && [(h.fa, h.a), (h.fb, h.b)].iter().any(|&(f, q)| f && (near(q, g.a, self.tol) || near(q, g.b, self.tol)))); }
        self.arc_pair(g, h, false) || (end && !g.fix && g.fa && ((h.fb && ang_near(h.s + h.w, g.s, e)) || (h.fa && ang_near(g.s + g.w, h.s, e))))
    }
    /// Thử đưa g về đường chứa của đoạn j: nằm hẳn trên đường đó và có chạm đoạn j
    fn seat(&self, g: &Guest, j: usize) -> Option<(f64, Sg)> {
        let h = &self.s[j]; let lk = self.lock(j); if h.key != g.key || (g.fix && lk) || !g.may(h, self.tol) { return None; }
        let (d, q) = ride(h, g.pts(), self.tol)?; let q = Sg { e: g.e, key: g.key, fix: g.fix, ..q }; if self.meets(&q, h, !lk && self.end) { Some((d, q)) } else { None }
    }
    /// Cung elip gần tròn, spline chạy đúng theo một đoạn thẳng, cung (kể cả cạnh của đa tuyến) hoặc cung elip: đưa về cùng loại với đường đó để gộp chung.
    /// Đường chỉ chạm qua một spline, cung elip khác cũng được: đường vừa đưa về lại nhận tiếp các đường chạm nó
    fn guests(&mut self, es: &[Ent], gone: &[bool]) {
        let tol = self.tol; let round = |s: &Sg| s.k == 2 && s.r - s.q <= 2.0 * tol && s.q - s.r <= 2.0 * tol; let mut l: Vec<Guest> = Vec::new();
        for (i, s) in self.s.iter().enumerate() {
            if !round(s) { continue; } let f = s.q / s.r; let q: Vec<P> = (0..=64).map(|j| { let a = s.s + s.w * j as f64 / 64.0; let (u, v) = (cos(a), sin(a) * f); p(s.c.x + s.maj.x * u - s.maj.y * v, s.c.y + s.maj.y * u + s.maj.x * v) }).collect();
            l.push(Guest { at: i, e: s.e, key: s.key, fix: s.fix, b: seg_box(s), q, sp: None, done: false });
        }
        let ells = l.len(); for (i, e) in es.iter().enumerate() {
            if e.ty != 5 || !e.flat || gone[i] { continue; } let Some(sp) = Rd(e.g, 0).sp() else { continue }; let b = sp.c.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, q| [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]);
            l.push(Guest { at: usize::MAX, e: i, key: (e.ks, 0), fix: e.pin, b, q: Vec::new(), sp: Some(sp), done: false });
        }
        if l.is_empty() { return; } let wide = |b: [f64; 4]| [b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol]; let gx = Boxes::new(&l.iter().map(|g| g.b).collect::<Vec<_>>()); let mut hit: Vec<usize> = Vec::new();
        // Lượt đầu: đường gốc, trừ cung elip gần tròn (còn có thể về cung tròn); lượt sau: các cung elip gần tròn không về được cung nào
        for late in [false, true] {
            let host: Vec<usize> = if late { l[..ells].iter().filter(|g| !g.done).map(|g| g.at).collect() } else { (0..self.s.len()).filter(|&i| !round(&self.s[i])).collect() };
            let host: Vec<usize> = host.into_iter().filter(|&i| { let s = &self.s[i]; !s.off && s.key.1 == 0 && s.len() > 4.0 * tol }).collect(); if host.is_empty() { continue; }
            let bx = Boxes::new(&host.iter().map(|&i| seg_box(&self.s[i])).collect::<Vec<_>>()); let mut new: Vec<(usize, usize, Sg)> = Vec::new();
            for (i, g) in l.iter().enumerate() {
                if g.done { continue; } hit.clear(); bx.query(wide(g.b), &mut |j| hit.push(host[j])); hit.sort_unstable();
                let mut r: Option<(f64, usize, Sg)> = None; for &j in &hit { if let Some((d, q)) = self.seat(g, j) { if r.as_ref().is_none_or(|r| d < r.0) { r = Some((d, j, q)); } } } if let Some((_, j, q)) = r { new.push((i, j, q)); }
            }
            // Đường gắn vào đoạn phải giữ nguyên thì không gộp được với đoạn đó: không kéo thêm đường khác theo
            let mut todo: Vec<usize> = Vec::new(); for (i, j, q) in new { let go = !self.lock(j) && !q.fix; let at = l[i].put(self, q); if go { todo.push(at); } }
            let mut n = 0; while n < todo.len() {
                let j = todo[n]; n += 1; hit.clear(); gx.query(wide(seg_box(&self.s[j])), &mut |i| if !l[i].done { hit.push(i); }); hit.sort_unstable();
                for &i in &hit { if let Some((_, q)) = self.seat(&l[i], j) { let go = !q.fix; let at = l[i].put(self, q); if go { todo.push(at); } } }
            }
        }
    }
    /// Các spline cùng nằm trên một đường thẳng, đường tròn, elip, parabol, hyperbol (tham số khác nhau nên không ghép được thành một spline): đưa về đoạn thẳng, cung để gộp. Đường dài xét trước, đường sau theo đúng tâm, trục của đường nó chạm
    fn conics(&mut self, es: &[Ent], end: bool) {
        let tol = self.tol; let (mut l, mut sh, mut op): (Vec<(Sg, Sp)>, Vec<Shal>, Vec<Open>) = Default::default(); let s0 = self.s.len();
        for (i, e) in es.iter().enumerate() {
            if e.ty != 5 || !e.flat { continue; } let Some(sp) = Rd(e.g, 0).sp() else { continue }; { let q = &sp.samples().1; let (a, z) = (q[0], q[q.len() - 1]); let (len, mut h) = if dist(a, z) > 4.0 * tol { bow(q) } else { (0.0, 0.0) }; if sp.p < 2 || !(h > least(q, len, tol)) { h = 0.0; } op.push(Open { e: i, key: (e.ks, 0), fix: e.pin, b: box_of(q), a, z, len, bow: h, q: OnceCell::new(), done: false }); }
            let line = straight(&sp, tol); let g = if line.is_some() { None } else { conic(&sp, tol) }; let own = |g: Sg| Sg { e: i, fix: e.pin, key: (e.ks, 0), ..g };
            if g.as_ref().is_none_or(|g| g.k == 1 && g.w < 0.2) { if let Some((f, bow)) = shallow(&sp, tol) { let q = sp.samples().1.clone(); sh.push(Shal { e: i, key: (e.ks, 0), fix: e.pin, b: box_of(&q), bow, len: dist(q[0], q[q.len() - 1]), f: Some(f), line: line.map(own), done: false, q }); continue; } }
            // Cong ít mà không phải cung tròn: mảnh của một elip lớn; elip tính từ riêng nó không đủ chính xác để so với đường khác
            if line.is_none() && sp.p > 1 && g.as_ref().is_none_or(|g| g.k == 2) { let (a, b) = sp.dom(); let far = dist(sp.at(a), sp.at(b)) * 0.05; let h = Sg { a: sp.at(a), b: sp.at(b), ..Default::default() }; if h.len() > 4.0 * tol && [0.3, 0.5, 0.7].iter().all(|f| off_line(&h, sp.at(a + (b - a) * f)).0 <= far) {
                let q = &sp.samples().1; let (len, bow) = bow(q); if bow <= far && bow > least(q, len, tol) { sh.push(Shal { e: i, key: (e.ks, 0), fix: e.pin, b: box_of(q), bow, len, f: None, line: None, done: false, q: q.clone() }); continue; }
            } }
            if let Some(g) = line.or(g) { l.push((own(g), sp)); }
        }
        if op.len() < 2 { return; } l.sort_by(|a, b| cmp(b.0.len(), a.0.len())); let bb: Vec<[f64; 4]> = l.iter().map(|x| seg_box(&x.0)).collect(); let bx = Boxes::new(&bb); let mut hit = Vec::new();
        for (i, (g, sp)) in l.into_iter().enumerate() {
            if g.k == 0 { self.s.push(g); continue; } let b = bb[i]; hit.clear(); bx.query([b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol], &mut |j| if j < i { hit.push(j); }); hit.sort_unstable(); let mut r: Option<(f64, Sg)> = None;
            for &j in &hit { let h = &self.s[s0 + j]; if h.k == 0 || h.key != g.key || (h.fix && g.fix) { continue; } let Some((d, q)) = ride(h, &sp.samples().1, tol) else { continue }; let q = Sg { e: g.e, fix: g.fix, key: g.key, ..q }; if r.as_ref().is_none_or(|r| d < r.0) && self.meets(&q, h, end && !h.fix) { r = Some((d, q)); } }
            self.s.push(r.map_or(g, |r| r.1));
        }
        if !sh.is_empty() { self.shallows(sh, s0, end); } self.opens(op, es, s0, end);
    }
    /// Hai spline đã được xếp vào cùng một đường thẳng, đường tròn, elip và chạm nhau
    fn joined(&self, a: usize, b: usize, end: bool) -> bool {
        if a == usize::MAX || b == usize::MAX { return false; } let (s, t, tol) = (&self.s[a], &self.s[b], self.tol); if s.k != t.k || s.key != t.key { return false; }
        if s.k == 0 { return self.line_pair(s, t, false) || (end && self.line_pair(s, t, true)); } near(s.c, t.c, tol) && (s.r - t.r).abs() <= tol && (s.k == 1 || s.ell_same(t, tol)) && (self.arc_pair(s, t, false) || (end && self.arc_pair(s, t, true)))
    }
    /// Các spline cùng nằm trên một parabol, hyperbol: lan từ chỗ hai spline chạm nhau mà chưa về chung đường nào, tính lại đường qua cả nhóm khi nhóm dài ra (như family).
    /// Chỉ nhận khi gom trọn từ hai nhóm cũ trở lên. Trong solve, mỗi đường mới là một trục số (đoạn thẳng, khoá riêng), vị trí là khoảng cách cộng dồn qua các đầu đoạn
    fn opens(&mut self, mut l: Vec<Open>, es: &[Ent], s0: usize, end: bool) {
        let tol = self.tol; l.sort_by(|a, b| cmp(b.len, a.len)); let bx = Boxes::new(&l.iter().map(|x| x.b).collect::<Vec<_>>()); let wide = |b: [f64; 4]| [b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol]; let mut hit: Vec<usize> = Vec::new();
        let mut own = vec![usize::MAX; es.len()]; for i in s0..self.s.len() { own[self.s[i].e] = i; } let own: Vec<usize> = l.iter().map(|x| own[x.e]).collect();
        fn pts<'a>(x: &'a Open, es: &[Ent]) -> &'a [P] { x.q.get_or_init(|| Rd(es[x.e].g, 0).sp().map_or(Vec::new(), |s| s.samples().1.clone())) }
        let mut uf = Uf((0..l.len()).collect()); let mut seed = vec![false; l.len()];
        for i in 0..l.len() {
            hit.clear(); bx.query(wide(l[i].b), &mut |j| if j > i { hit.push(j); });
            for &j in &hit {
                let (x, y) = (&l[i], &l[j]); if x.key != y.key { continue; } if self.joined(own[i], own[j], end) { uf.join(i, j); continue; } if !(x.bow > 0.0 && y.bow > 0.0) || (x.fix && y.fix) || (seed[i] && seed[j]) { continue; }
                // chạm đầu, hoặc một đầu của đường này nằm gần đường kia
                let on = |q: P, y: &Open| { let b = wide(y.b); if q.x < b[0] || q.x > b[2] || q.y < b[1] || q.y > b[3] { return false; } pts(y, es).windows(2).any(|w| dist(q, lerp(w[0], w[1], seg_t(q, w[0], w[1]))) <= tol + 0.002 * y.len) };
                if [x.a, x.z].iter().any(|&q| near(q, y.a, tol) || near(q, y.z, tol)) || on(y.a, x) || on(y.z, x) || on(x.a, y) || on(x.z, y) { seed[i] = true; seed[j] = true; }
            }
        }
        if !seed.contains(&true) { return; } let mut size = vec![0usize; l.len()]; let root: Vec<usize> = (0..l.len()).map(|i| uf.find(i)).collect(); for &r in &root { size[r] += 1; } let mut seen = vec![0usize; l.len()];
        for i0 in 0..l.len() {
            if l[i0].done || !seed[i0] { continue; } let r = self.open_group(&l, es, i0, &bx, &mut seen, end); l[i0].done = true; let Some((m, r)) = r else { continue }; let Some((c, g)) = r else { for i in m { l[i].done = true; } continue };
            // Chỉ lấy các nhóm cũ nằm trọn trong nhóm mới: không xé nhóm đã gộp được
            let mut n: Map<usize, usize> = Default::default(); for &i in &m { *n.entry(root[i]).or_insert(0) += 1; } n.retain(|&r, k| *k == size[r]); if n.len() < 2 { continue; }
            let m: Vec<(usize, Ends)> = m.into_iter().zip(g).filter(|x| n.contains_key(&root[x.0])).collect(); let mut at: Vec<(f64, P, usize)> = m.iter().enumerate().flat_map(|(k, x)| [(x.1.t0, x.1.p0, k * 2), (x.1.t1, x.1.p1, k * 2 + 1)]).collect(); at.sort_by(|a, b| cmp(a.0, b.0));
            if c.spline(at[0].1, at[at.len() - 1].1, tol).is_none() { continue; } let mut pos = vec![0.0; at.len()]; let (mut w, mut last) = (0.0, at[0].1); for a in &mut at { w += dist(last, a.1); last = a.1; a.0 = w; pos[a.2] = w; }
            self.cur.push(Curve { c, at: at.into_iter().map(|a| (a.0, a.1)).collect() }); let id = self.cur.len() as u64;
            for (k, (i, _)) in m.into_iter().enumerate() { let x = &mut l[i]; x.done = true; if own[i] != usize::MAX { self.s[own[i]].off = true; } self.s.push(Sg { a: p(pos[k * 2], 0.0), b: p(pos[k * 2 + 1], 0.0), guest: true, fa: true, fb: true, e: x.e, fix: x.fix, key: (x.key.0, id), ..Default::default() }); }
        }
    }
    /// Nhóm spline nối thành chuỗi từ i0 cùng nằm trên một conic → (các chỉ số, đường và hai đầu từng spline; None: rõ ràng là elip, để cho conics)
    #[allow(clippy::type_complexity)]
    fn open_group(&self, l: &[Open], es: &[Ent], i0: usize, bx: &Boxes, seen: &mut [usize], end: bool) -> Option<(Vec<usize>, Option<(Cone, Vec<Ends>)>)> {
        let tol = self.tol; let part = self.part; let pts = |i: usize| -> &[P] { l[i].q.get_or_init(|| Rd(es[l[i].e].g, 0).sp().map_or(Vec::new(), |s| s.samples().1.clone())) }; let sit = |c: &Cone, i: usize| c.way(pts(i), tol.min(l[i].bow * 0.05));
        let fit = |m: &[usize]| -> Option<(Cone, Vec<Ends>)> {
            let mut q: Vec<(P, f64)> = Vec::new(); for &i in m { let x = pts(i); let n = x.len() - 1; for j in 0..=16 { q.push((x[n * j / 16], l[i].len)); } }
            Cone::fit(&q).into_iter().flatten().find_map(|c| { let g: Option<Vec<Ends>> = m.iter().map(|&i| sit(&c, i)).collect(); g.map(|g| (c, g)) })
        };
        // Chồng nhau hoặc chạm đầu, xét theo vị trí dọc đường
        let touch = |a: &Ends, b: &Ends, free: bool| { if !part && near(a.p0, b.p0, tol) && near(a.p1, b.p1, tol) { return true; } let (u, v) = (if a.t0 > b.t0 { (a.t0, a.p0) } else { (b.t0, b.p0) }, if a.t1 < b.t1 { (a.t1, a.p1) } else { (b.t1, b.p1) }); if dist(u.1, v.1) <= tol { end && free } else { part && v.0 > u.0 } };
        let round = |c: &Cone, g: &[Ends]| { if !c.ell { return false; } let a = g.iter().min_by(|a, b| cmp(a.t0, b.t0)).unwrap().p0; let b = g.iter().max_by(|a, b| cmp(a.t1, b.t1)).unwrap().p1; c.arc(a, b).is_none_or(|r| r.1 < 0.6) };
        let add = |a: [f64; 4], b: [f64; 4]| [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])]; let diag = |b: [f64; 4]| hypot(b[2] - b[0], b[3] - b[1]); let stamp = i0 + 1; seen[i0] = stamp;
        let mut m = vec![i0]; let (mut c, mut g) = fit(&m)?; if round(&c, &g) { return None; } let mut b = l[i0].b; let mut done = diag(b); let mut hit: Vec<usize> = Vec::new();
        for _ in 0..4 {
            let (n0, mut n, mut left) = (m.len(), 0, false);
            while n < m.len() {
                let j = m[n]; hit.clear(); let w = l[j].b; bx.query([w[0] - tol, w[1] - tol, w[2] + tol, w[3] + tol], &mut |i| if !l[i].done && l[i].bow > 0.0 && seen[i] != stamp { hit.push(i); }); hit.sort_unstable();
                for &i in &hit {
                    let x = &l[i]; if x.key != l[j].key || (x.fix && l[j].fix) { continue; } let free = !x.fix && !l[j].fix; let all = add(b, x.b); let mut r = sit(&c, i).filter(|q| touch(q, &g[n], free)); let far = diag(all);
                    if far > done * if r.is_some() { 1.5 } else { 1.05 } && (r.is_some() || [x.a, x.z].iter().all(|&q| c.at(q).0 <= far * 0.02)) {
                        m.push(i); if let Some((c1, mut g1)) = fit(&m) { let q = g1.pop().unwrap(); if touch(&q, &g1[n], free) { c = c1; g = g1; r = Some(q); done = far; } } m.pop();
                        if r.is_some() && round(&c, &g) { return Some((m, None)); }
                    }
                    if let Some(q) = r { seen[i] = stamp; m.push(i); g.push(q); b = all; } else { left = true; }
                }
                n += 1;
            }
            if m.len() > n0 { if let Some((c1, g1)) = fit(&m) { c = c1; g = g1; done = diag(b); if round(&c, &g) { return Some((m, None)); } } } if !left || m.len() == n0 { break; }
        }
        if m.len() < 2 { None } else { Some((m, Some((c, g)))) }
    }
    /// Các spline thoải nối thành chuỗi từ spline i0 cùng nằm trên một elip → (chỉ số, đoạn trên elip đó). Elip tính lại từ mọi đường của nhóm khi nhóm dài ra hoặc khi đường kế tiếp lệch
    fn family(&self, l: &[Shal], i0: usize, bx: &Boxes, seen: &mut [usize], end: bool) -> Option<Vec<(usize, Sg)>> {
        let tol = self.tol; let sit = |h: &Sg, i: usize| -> Option<Sg> { let x = &l[i]; let (d, q) = ride(h, &x.q, tol)?; if d <= x.bow * 0.05 { Some(Sg { e: x.e, fix: x.fix, key: x.key, ..q }) } else { None } };
        let fit = |m: &[usize]| -> Option<(Sg, Vec<Sg>)> {
            let mut q: Vec<(P, f64)> = Vec::new(); for &i in m { let x = &l[i]; let n = x.q.len() - 1; for j in 0..=16 { q.push((x.q[n * j / 16], x.len)); } }
            [true, false].iter().find_map(|&f| { let h = oval(&q, f)?; if !(h.r <= 1e14 * tol) { return None; } let g: Option<Vec<Sg>> = m.iter().map(|&i| sit(&h, i)).collect(); g.map(|g| (h, g)) })
        };
        let add = |a: [f64; 4], b: [f64; 4]| [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])]; let diag = |b: [f64; 4]| hypot(b[2] - b[0], b[3] - b[1]); let stamp = i0 + 1; seen[i0] = stamp;
        let mut m = vec![i0]; let (mut h, mut g) = fit(&m)?; let mut b = l[i0].b; let mut done = diag(b); let mut hit: Vec<usize> = Vec::new();
        for _ in 0..4 {
            let (n0, mut n, mut left) = (m.len(), 0, false);
            while n < m.len() {
                let j = m[n]; hit.clear(); let w = l[j].b; bx.query([w[0] - tol, w[1] - tol, w[2] + tol, w[3] + tol], &mut |i| if !l[i].done && seen[i] != stamp { hit.push(i); }); hit.sort_unstable();
                for &i in &hit {
                    let x = &l[i]; if x.key != l[j].key || (x.fix && l[j].fix) { continue; } let touch = |q: &Sg, y: &Sg| self.meets(q, y, end && !y.fix);
                    let all = add(b, x.b); let mut r = sit(&h, i).filter(|q| touch(q, &g[n])); let far = diag(all);
                    if far > done * if r.is_some() { 1.5 } else { 1.05 } && (r.is_some() || [0, x.q.len() - 1].iter().all(|&z| off_line(&h, x.q[z]).0 <= far * 0.02)) {
                        m.push(i); if let Some((h1, mut g1)) = fit(&m) { let q = g1.pop().unwrap(); if touch(&q, &g1[n]) { h = h1; g = g1; r = Some(q); done = far; } } m.pop();
                    }
                    if let Some(q) = r { seen[i] = stamp; m.push(i); g.push(q); b = all; } else { left = true; }
                }
                n += 1;
            }
            // Lượt cuối: elip khớp với cả nhóm, rồi xét lại các đường còn lệch
            if m.len() > n0 { if let Some((h1, g1)) = fit(&m) { h = h1; g = g1; done = diag(b); } } if !left || m.len() == n0 { break; }
        }
        // Cả nhóm vẫn thẳng trong dung sai: để gộp như đoạn thẳng
        if m.len() < 2 { return None; } if m.iter().all(|&i| l[i].line.is_some()) { let ends = || m.iter().flat_map(|&i| [l[i].q[0], l[i].q[l[i].q.len() - 1]]); let o = l[i0].q[0]; let far = |o: P| ends().max_by(|&a, &b| cmp(dist(a, o), dist(b, o))).unwrap(); let a = far(o); let s = Sg { a, b: far(a), ..Default::default() }; if m.iter().all(|&i| l[i].q.iter().all(|&q| off_line(&s, q).0 <= tol)) { return None; } }
        Some(m.into_iter().zip(g).collect())
    }
    /// Các spline rất thoải: về cung tròn, elip rõ ràng mà nó chạm trước; còn lại thì lan từ spline dài nhất, tìm một cung chung cho cả nhóm.
    /// Một mình spline thoải không cho bán kính chính xác, nên cung được tính lại qua hai đầu của cả nhóm khi nhóm dài gấp đôi hoặc khi đường kế tiếp lệch
    fn shallows(&mut self, mut l: Vec<Shal>, s0: usize, end: bool) {
        let tol = self.tol; l.sort_by(|a, b| cmp(b.len, a.len)); let bx = Boxes::new(&l.iter().map(|x| x.b).collect::<Vec<_>>()); let wide = |b: [f64; 4]| [b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol]; let mut hit: Vec<usize> = Vec::new();
        // Đường gần như thẳng chỉ theo cung khi cung khớp rõ hơn đoạn thẳng
        let good = |x: &Shal, d: f64| x.line.is_none() || d < x.bow * 0.5;
        let mut n = s0; while n < self.s.len() {
            let j = n; n += 1; if self.s[j].k == 0 { continue; } hit.clear(); bx.query(wide(seg_box(&self.s[j])), &mut |i| if !l[i].done { hit.push(i); }); hit.sort_unstable();
            for &i in &hit {
                let (x, h) = (&l[i], &self.s[j]); if h.key != x.key || (h.fix && x.fix) { continue; } let Some((d, q)) = ride(h, &x.q, tol) else { continue }; let q = Sg { e: x.e, fix: x.fix, key: x.key, ..q };
                if good(x, d) && self.meets(&q, h, end && !h.fix) { l[i].done = true; self.s.push(q); }
            }
        }
        let mut seen = vec![0; l.len()];
        for i0 in 0..l.len() {
            if l[i0].done { continue; } let Some((mut f, (a, b))) = l[i0].f.and_then(|f| Some((f, f.way(&l[i0].q, tol)?))) else {
                if let Some(o) = self.family(&l, i0, &bx, &mut seen, end) { for (i, g) in o { l[i].done = true; self.s.push(g); } } l[i0].done = true; continue;
            };
            l[i0].done = true; let mut lone = false; let mut m: Vec<(usize, f64, f64)> = vec![(i0, a, b)]; let (mut lo, mut hi, mut fit) = (a, b, b - a); let mut n = 0;
            while n < m.len() {
                let j = m[n].0; n += 1; hit.clear(); bx.query(wide(l[j].b), &mut |i| if !l[i].done { hit.push(i); }); hit.sort_unstable();
                for &i in &hit {
                    let (x, y) = (&l[i], &l[j]); if x.key != y.key || (x.fix && y.fix) { continue; }
                    let turn = |f: &Flat, w: f64| if f.k == 0.0 { 0.0 } else { let c = TAU / f.k.abs(); (w / c).round() * c };
                    // Vị trí của x trên cung f, tính tiếp từ y; None: lệch, quay lại, hoặc không chạm y
                    let seat = |f: &Flat, u: f64, v: f64| -> Option<(f64, f64)> {
                        let d = f.dev(&x.q, tol)?; if !good(x, d) { return None; } let (a, b) = f.way(&x.q, tol)?; let z = turn(f, (u + v) / 2.0 - (a + b) / 2.0); let (a, b) = (a + z, b + z); let o = b.min(v) - a.max(u);
                        if if self.part { o > tol } else { (a - u).abs() <= tol && (b - v).abs() <= tol } || (end && !x.fix && !y.fix && o.abs() <= tol) { Some((a, b)) } else { None }
                    };
                    let (_, u, v) = m[n - 1]; let mut r = seat(&f, u, v); let long = hi - lo;
                    // Tính lại cung qua các điểm của cả nhóm (thêm x nếu x đang lệch)
                    let grown = long > fit * if r.is_some() { 2.0 } else { 1.05 }; if (long + x.len) * f.k.abs() < 1.0 && (grown || (r.is_none() && x.len > long * 0.05)) {
                        let with = r.is_none(); let all = || m.iter().map(|z| &l[z.0]).chain(if with { Some(x) } else { None }); let (mut p0, mut p1) = ((f64::INFINITY, l[i0].q[0]), (f64::NEG_INFINITY, l[i0].q[0]));
                        let near_f = !with || f.at(x.q[0]).0.max(f.at(x.q[x.q.len() - 1]).0) <= (x.len + long) * 0.02;
                        if near_f {
                            for z in all() { for q in [z.q[0], z.q[z.q.len() - 1]] { let t = f.at(q).1; if t < p0.0 { p0 = (t, q); } if t > p1.0 { p1 = (t, q); } } }
                            let c = (p0.0 + p1.0) / 2.0; let mut mid = (f64::INFINITY, p0.1); for z in all() { for &q in &z.q { let d = (f.at(q).1 - c).abs(); if d < mid.0 { mid = (d, q); } } }
                            if let Some(g) = Flat::new(p0.1, mid.1, p1.1) {
                                if (!with || g.dev(&x.q, tol).is_some()) && m.iter().all(|z| g.dev(&l[z.0].q, tol).is_some_and(|d| good(&l[z.0], d))) {
                                    let t: Option<Vec<(f64, f64)>> = m.iter().map(|z| g.way(&l[z.0].q, tol)).collect();
                                    if let Some(t) = t { let y = t[n - 1]; let q = seat(&g, y.0, y.1); if q.is_some() || !with { r = q; f = g; for (z, t) in m.iter_mut().zip(&t) { z.1 = t.0; z.2 = t.1; } lo = t.iter().map(|t| t.0).fold(f64::INFINITY, f64::min); hi = t.iter().map(|t| t.1).fold(f64::NEG_INFINITY, f64::max); } }
                                }
                            }
                            fit = fit.max(long);
                        }
                    }
                    if let Some((a, b)) = r { l[i].done = true; m.push((i, a, b)); lo = lo.min(a); hi = hi.max(b); } else { lone = true; }
                }
            }
            // Còn đường chạm nhóm mà không theo cung tròn: thử một elip chung, lấy nếu gom được nhiều đường hơn
            if lone {
                for z in &m { l[z.0].done = false; } let o = self.family(&l, i0, &bx, &mut seen, end).filter(|o| o.len() > m.len()); if let Some(o) = o { for (i, g) in o { l[i].done = true; self.s.push(g); } continue; } for z in &m { l[z.0].done = true; }
            }
            // Nhóm quá gần đường thẳng: gộp như đoạn thẳng. Bán kính quá lớn (tâm không còn đủ chữ số so với dung sai): để nguyên
            let (r, long) = (1.0 / f.k.abs(), hi - lo); let flat = long * long / (8.0 * r) <= tol; if m.len() < 2 || flat || !(r <= 1e14 * tol) { for z in &m { if let Some(g) = l[z.0].line.take() { self.s.push(g); } } continue; }
            let g = sign(f.k); let c = p(f.o.x + f.n.x / f.k, f.o.y + f.n.y / f.k); let base = atan2(-f.n.y * g, -f.n.x * g);
            for &(i, a, b) in &m { let x = &l[i]; let w = (b - a) / r; if w < 1e-11 { continue; } self.s.push(Sg { k: 1, guest: true, fa: true, fb: true, c, r, s: norm_ang(base + if g > 0.0 { a } else { -b } / r), w, e: x.e, fix: x.fix, key: x.key, ..Default::default() }); }
        }
    }
    /// s nằm trọn trong t
    fn inside(&self, s: &Sg, t: &Sg) -> bool {
        let tol = self.tol; if s.len() > t.len() + 2.0 * tol { return false; }
        if s.k == 0 { let l = t.len(); let f = |q: P| ((q.x - t.a.x) * (t.b.x - t.a.x) + (q.y - t.a.y) * (t.b.y - t.a.y)) / l; return [s.a, s.b].iter().all(|&q| f(q) >= -tol && f(q) <= l + tol); }
        let e = tol / t.r; let d = norm_ang(s.s - t.s); t.w >= TAU - e || (if d >= TAU - e { 0.0 } else { d }) + s.w <= t.w + 2.0 * e
    }
    /// Hai đoạn i, j cùng một nét: gộp được thì trả true. Đoạn phải giữ nguyên (đang liên kết, đa tuyến được giữ) chỉ làm mất đoạn nằm trọn trong nó
    fn link(&mut self, i: usize, j: usize, chain: bool) -> bool {
        if self.s[i].dead || self.s[j].dead { return false; } let (a, b) = (self.lock(i), self.lock(j)); if !a && !b { return true; } if a && b { return false; }
        let (x, y) = if a { (j, i) } else { (i, j) }; if !chain && self.inside(&self.s[x], &self.s[y]) { self.drop(x); } false
    }
    fn solve(&mut self, chain: bool) {
        let tol = self.tol; let l: Vec<usize> = (0..self.s.len()).filter(|&i| { let s = &self.s[i]; !s.dead && !s.off && s.len() > 4.0 * tol }).collect(); let mut uf = Uf((0..l.len()).collect());
        for g in group(l.iter().enumerate().map(|(i, &x)| ((self.s[x].k, self.s[x].key), i))) {
            if g.len() < 2 { continue; }
            if self.s[l[g[0]]].k != 0 { // cùng tâm, bán kính: lưới băm
                let c = (tol * 8.0).max(1e-3); let cell = |x: f64| (x / c).floor() as i64; let two = |x: f64| { let (a, b) = (cell(x - tol), cell(x + tol)); [Some(a), if a == b { None } else { Some(b) }] }; let mut m: Map<(i64, i64, i64), Vec<usize>> = Default::default();
                for i in g {
                    let (sc, sr) = (self.s[l[i]].c, self.s[l[i]].r);
                    for u in two(sc.x).into_iter().flatten() { for v in two(sc.y).into_iter().flatten() { for w in two(sr).into_iter().flatten() { if let Some(q) = m.get(&(u, v, w)) { for &j in q {
                        let (s, t) = (&self.s[l[i]], &self.s[l[j]]); if near(s.c, t.c, tol) && (s.r - t.r).abs() <= tol && (s.k == 1 || s.ell_same(t, tol)) && self.arc_pair(s, t, chain) && self.link(l[i], l[j], chain) { uf.join(i, j); }
                    } } } } }
                    m.entry((cell(sc.x), cell(sc.y), cell(sr))).or_default().push(i);
                }
                continue;
            }
            let bb: Vec<[f64; 4]> = g.iter().map(|&i| { let s = &self.s[l[i]]; [s.a.x.min(s.b.x), s.a.y.min(s.b.y), s.a.x.max(s.b.x), s.a.y.max(s.b.y)] }).collect(); let t = Boxes::new(&bb); let mut hit = Vec::new();
            for (n, &i) in g.iter().enumerate() {
                let b = bb[n]; hit.clear(); let s = &self.s[l[i]]; t.query([b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol], &mut |m| if m > n && self.line_pair(s, &self.s[l[g[m]]], chain) { hit.push(m); });
                hit.sort_unstable(); for &m in &hit { if self.link(l[i], l[g[m]], chain) { uf.join(i, g[m]); } }
            }
        }
        let c: Vec<Vec<usize>> = group((0..l.len()).map(|i| (uf.find(i), i)));
        for m in c { let m: Vec<usize> = m.into_iter().map(|i| l[i]).filter(|&i| !self.s[i].dead).collect(); if m.len() < 2 { continue; } if chain { self.chain(m) } else if self.s[m[0]].k == 0 { self.lines(m) } else { self.arcs(m) } }
    }
    /// Người giữ trong nhóm: đoạn phủ trọn; không có thì đoạn kéo dài được, bắt đầu trước; không có nữa: None (tạo mới)
    fn keeper(&self, m: &[usize], cover: impl Fn(&Sg) -> bool) -> Option<usize> {
        let s = &self.s; if let Some(&i) = m.iter().filter(|&&i| cover(&s[i])).min_by(|&&a, &&b| s[b].rec.is_some().cmp(&s[a].rec.is_some()).then(s[a].guest.cmp(&s[b].guest)).then(s[a].e.cmp(&s[b].e))) { return Some(i); }
        m.iter().filter(|&&i| s[i].fits).min_by(|&&a, &&b| s[a].guest.cmp(&s[b].guest).then(cmp(s[a].t0, s[b].t0)).then(s[a].e.cmp(&s[b].e))).copied()
    }
    fn lines(&mut self, mut m: Vec<usize>) {
        let tol = self.tol; let mut rf = m[0]; for &i in &m { if self.s[i].len() > self.s[rf].len() { rf = i; } } let rs = &self.s[rf]; let (d, l, o) = (sub(rs.b, rs.a), rs.len(), rs.a); let sg = if d.x.abs() > tol { sign(d.x) } else { sign(d.y) }; let (ux, uy) = (d.x / l * sg, d.y / l * sg);
        let t = |q: P| (q.x - o.x) * ux + (q.y - o.y) * uy; m.retain(|&i| [self.s[i].a, self.s[i].b].iter().all(|q| ((q.y - o.y) * ux - (q.x - o.x) * uy).abs() <= tol * 1.5)); if m.len() < 2 { return; }
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY); for &i in &m { let s = &mut self.s[i]; let (a, b) = (t(s.a), t(s.b)); s.t0 = a.min(b); s.t1 = a.max(b); s.fl = a > b; lo = lo.min(s.t0); hi = hi.max(s.t1); }
        for &i in &m { let s = &mut self.s[i]; s.fits = ((if s.fl { s.fb } else { s.fa }) || s.t0 <= lo + tol) && ((if s.fl { s.fa } else { s.fb }) || s.t1 >= hi - tol); }
        let cover = |s: &Sg| s.t0 <= lo + tol && s.t1 >= hi - tol; let end = |c: &Ctx, t: f64, e: bool| { let i = m.iter().copied().find(|&i| ((if e { c.s[i].t1 } else { c.s[i].t0 }) - t).abs() <= 1e-12).unwrap_or(rf); let s = &c.s[i]; if s.fl == e { s.a } else { s.b } };
        let (a, b) = (end(self, lo, false), end(self, hi, true));
        let k = match self.keeper(&m, cover) {
            Some(k) => { if !cover(&self.s[k]) { let s = &mut self.s[k]; (s.a, s.b) = if s.fl { (b, a) } else { (a, b) }; self.touch(k); } k }
            None => { let i = *m.iter().min_by(|&&a, &&b| cmp(self.s[a].t0, self.s[b].t0)).unwrap(); self.make(i, |n| { n.a = a; n.b = b; }) }
        };
        for i in m { if i != k { self.drop(i); } }
    }
    /// Phủ liên tục bao xa kể từ góc a
    fn span(&self, m: &[usize], a: f64) -> f64 { let mut r = 0.0; loop { let mut g = r; for &i in m { let x = &self.s[i]; let (d, e) = (norm_ang(x.s - a), self.tol / x.r); let z = if d >= TAU - e { 0.0 } else { d }; if (d <= r + e || d >= TAU - e) && z + x.w > g { g = z + x.w; } } if !(g > r + 1e-12) { return r; } r = g; } }
    fn arcs(&mut self, m: Vec<usize>) {
        let s = &self.s; let first = |s: &[Sg], l: &mut dyn Iterator<Item = usize>| l.min_by_key(|&i| (s[i].guest, s[i].e)); let e = self.tol / s[m[0]].r; let full = first(s, &mut m.iter().copied().filter(|&i| s[i].w >= TAU - e)); let mut t0 = None;
        if full.is_none() { for &i in &m { let a = s[i].s; if !m.iter().any(|&x| { let d = norm_ang(a - s[x].s); x != i && d > e && d < s[x].w - e }) && !(m.iter().any(|&x| x != i && ang_near(s[x].s + s[x].w, a, e)) && self.span(&m, a) >= TAU - e) { t0 = Some(a); break; } } }
        let Some(t0) = t0 else { // phủ kín vòng
            let k = full.unwrap_or_else(|| { let i = first(&self.s, &mut m.iter().copied()).unwrap(); let (c, r) = (self.s[i].c, self.s[i].r); self.make(i, |n| { n.c = c; n.r = r; n.w = TAU; n.circle = true; n.fa = false; n.fb = false; }) }); for i in m { if i != k { self.drop(i); } } return;
        };
        let mut hi = f64::NEG_INFINITY; for &i in &m { let s = &mut self.s[i]; let mut d = norm_ang(s.s - t0); if d > TAU - e { d = 0.0; } s.t0 = d; s.t1 = d + s.w; hi = hi.max(s.t1); } for &i in &m { let s = &mut self.s[i]; s.fits = (s.fa || s.t0 <= e) && (s.fb || s.t1 >= hi - e); }
        let cover = |s: &Sg| s.t0 <= e && s.t1 >= hi - e;
        let k = match self.keeper(&m, cover) {
            Some(k) => { if !cover(&self.s[k]) { self.s[k].s = t0; self.s[k].w = hi; self.touch(k); } k }
            None => { let i = *m.iter().min_by(|&&a, &&b| cmp(self.s[a].t0, self.s[b].t0)).unwrap(); let (c, r) = (self.s[i].c, self.s[i].r); self.make(i, |n| { n.c = c; n.r = r; n.s = t0; n.w = hi; }) }
        };
        for i in m { if i != k { self.drop(i); } }
    }
    /// Nối tiếp: gộp từng cặp chạm đầu, cả hai đầu ở chỗ chạm đều tự do, và ít nhất một bên là đoạn rời (đường, cung, đa tuyến một cạnh)
    fn chain(&mut self, m: Vec<usize>) {
        let mut q: Vec<usize> = m.into_iter().filter(|&i| !self.lock(i)).collect(); q.sort_by_key(|&i| self.s[i].e); while self.chain1(&q) { q.retain(|&i| !self.s[i].dead); }
    }
    fn chain1(&mut self, q: &[usize]) -> bool {
        let tol = self.tol;
        for &i in q { for &j in q {
            let (s, t) = (&self.s[i], &self.s[j]); if i == j || !(t.fa && t.fb) || (s.fa && s.fb && t.rec.is_some() && s.rec.is_none()) || (s.guest && !t.guest) { continue; }
            if s.k == 0 {
                for x in [false, true] { for y in [false, true] {
                    let (g, o) = if y { (t.b, t.a) } else { (t.a, t.b) }; if !(if x { s.fb } else { s.fa }) || !near(if x { s.b } else { s.a }, g, tol) || !self.line_pair(s, t, true) { continue; }
                    let a = if x { s.a } else { s.b }; let l = dist(a, o); let ve = |s: &Sg| if s.via.is_empty() { vec![s.a, s.b] } else { s.via.clone() }; let mut v = ve(s); v.extend(ve(t)); if !v.iter().all(|&v| cross(sub(v, a), sub(o, a)).abs() / l <= tol) { continue; }
                    let s = &mut self.s[i]; s.via = v; if x { s.b = o; } else { s.a = o; } self.touch(i); self.drop(j); return true;
                } }
                continue;
            }
            let e = tol / s.r; let (aft, bef) = (s.fb && ang_near(s.s + s.w, t.s, e), s.fa && ang_near(t.s + t.w, s.s, e)); if !aft && !bef { continue; } let (w, z) = (s.w + t.w, s.s + s.w);
            if w >= TAU - e {
                if !(aft && bef) || !(s.fa && s.fb) { continue; } let (c, r) = (s.c, s.r); self.make(i, |n| { n.c = c; n.r = r; n.w = TAU; n.circle = true; n.fa = false; n.fb = false; }); self.drop(i); self.drop(j); self.over -= 1.0;
            } else { let (ts, tw) = (t.s, t.w); let s = &mut self.s[i]; if aft { s.w = norm_ang(ts + tw - s.s); } else { s.s = ts; s.w = norm_ang(z - ts); } self.touch(i); self.drop(j); }
            return true;
        } }
        false
    }
}

fn read<'a>(inp: &'a [f64], at: &mut usize) -> Option<Ent<'a>> {
    let h = inp.get(*at..*at + 6)?; let ty = h[0] as u8; let g0 = *at + 6; let n = |i: usize| inp.get(i).filter(|&&x| (0.0..1e8).contains(&x)).map(|&x| x as usize);
    let len = match ty { 0 => 4, 1 => 5, 2 => 3, 3 => 7, 4 => 2 + n(g0 + 1)? * 5, 5 => { let k = n(g0 + 1)?; let c = n(g0 + 2 + k)?; if k < 2 { return None; } 4 + k + c * 2 + n(g0 + 3 + k + c * 2)? } _ => return None };
    let g = inp.get(g0..g0 + len)?; *at = g0 + len; let f = h[3] as u8;
    let pl = if ty == 4 { verts(&g[2..]) } else { Vec::new() };
    Some(Ent { ty, kt: h[1] as u32, ks: h[2] as u32, pin: f & 1 != 0, flat: f & 2 != 0, crv: f & 4 != 0, cx: h[4], cy: h[5], g, pl, closed: ty == 4 && g[0] != 0.0 })
}
fn verts(g: &[f64]) -> Vec<V> { g.chunks_exact(5).enumerate().map(|(i, v)| V { p: p(v[0], v[1]), b: v[2], w0: v[3], w1: v[4], src: i as f64, ch: false }).collect() }
/// Dọn riêng một đa tuyến. Vùng nhập: dung sai, kín, n, đỉnh…; vùng xuất: rỗng nếu không đổi, có đổi thì như mục đa tuyến của run
/// Như clean_one cho vòng, đường không có bề rộng
pub fn clean_pts(v: &[(P, f64)], closed: bool, tol: f64) -> Vec<(P, f64)> { let mut l: Vec<V> = v.iter().enumerate().map(|(i, q)| V { p: q.0, b: q.1, w0: 0.0, w1: 0.0, src: i as f64, ch: false }).collect(); if clean(&mut l, closed, tol) { l.iter().map(|q| (q.p, q.b)).collect() } else { v.to_vec() } }
pub fn clean_one(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if inp.len() < 3 { return; } let mut l = verts(&inp[3..]); let c = inp[1] != 0.0; if clean(&mut l, c, inp[0]) { put_pl(out, 0.0, 0, c, &l); } }
fn put_pl(out: &mut Vec<f64>, op: f64, e: usize, closed: bool, l: &[V]) { out.extend([op, e as f64, 4.0, closed as u8 as f64, l.len() as f64]); for v in l { out.extend([v.src, v.p.x, v.p.y, v.b, v.w0, v.w1, v.ch as u8 as f64]); } }

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); out.extend([0.0; 3]); if inp.len() < 3 { return; } let (tol, fl) = (inp[0], inp[1] as u8); let (mut es, mut at) = (Vec::new(), 3); while es.len() < inp[2] as usize { let Some(e) = read(inp, &mut at) else { break }; es.push(e); }
    // 1. đối tượng trùng hẳn; đối tượng đang được liên kết được giữ trước
    let mut gone = vec![false; es.len()]; let mut list = Vec::new(); let c = (tol * 8.0).max(1e-3); let cell = |x: f64| (x / c).floor() as i64; let mut seen: Map<(u32, i64, i64), Vec<usize>> = Default::default(); let mut ord: Vec<usize> = (0..es.len()).collect(); ord.sort_by_key(|&i| !es[i].pin);
    for i in ord {
        let e = &es[i]; if e.cx.is_nan() || e.cy.is_nan() { continue; } let (x0, x1, y0, y1) = (cell(e.cx - tol), cell(e.cx + tol), cell(e.cy - tol), cell(e.cy + tol));
        if !e.pin && (x0..=x1).any(|x| (y0..=y1).any(|y| seen.get(&(e.kt, x, y)).is_some_and(|l| l.iter().any(|&j| twin(&es[j], e, tol))))) { gone[i] = true; list.push(i); continue; } seen.entry((e.kt, cell(e.cx), cell(e.cy))).or_default().push(i);
    }
    let dup = list.len();
    // 2. dọn từng đa tuyến, tách mọi thứ thành đoạn, cung
    let mut x = Ctx { tol, part: fl & 2 != 0, end: fl & 4 != 0, keep: fl & 8 != 0, s: Vec::new(), rec: Vec::new(), cur: Vec::new(), over: 0.0 }; let mut uniq = 0u64;
    for (i, e) in es.iter().enumerate() {
        if gone[i] || !e.flat { continue; } let g = e.g; let o = Sg { e: i, fix: e.pin, key: (e.ks, 0), fa: true, fb: true, ..Default::default() };
        match e.ty {
            0 => x.s.push(Sg { a: p(g[0], g[1]), b: p(g[2], g[3]), ..o }),
            1 => x.s.push(Sg { k: 1, c: p(g[0], g[1]), r: g[2], s: g[3], w: sweep(g[3], g[4]), ..o }),
            2 => x.s.push(Sg { k: 1, c: p(g[0], g[1]), r: g[2], w: TAU, fa: false, fb: false, ..o }),
            3 => { let mut q = Ell::new(g); if (q.r - q.q).abs() <= tol.min(1e-6) { q.s = if q.w >= TAU { 0.0 } else { norm_ang(q.s + atan2(q.maj.y, q.maj.x)) }; q.maj = p(q.r, 0.0); q.mf = false; } let f = q.w < TAU - 1e-9; if q.r > 0.0 && q.q > 0.0 { x.s.push(Sg { k: 2, c: q.c, maj: q.maj, q: q.q, r: q.r, mf: q.mf, s: q.s, w: q.w, fa: f, fb: f, ..o }); } }
            4 if fl & 1 != 0 && !e.crv && e.pl.len() > 1 => {
                let mut pts = e.pl.clone(); let changed = !e.pin && clean(&mut pts, e.closed, tol); let n = pts.len(); let s0 = x.s.len(); let ri = x.rec.len();
                for j in 0..if e.closed { n } else { n - 1 } {
                    let (u, v) = (pts[j], pts[(j + 1) % n]); if (u.p.x - v.p.x).abs() <= 1e-12 && (u.p.y - v.p.y).abs() <= 1e-12 { continue; } let (w0, w1) = (u.w0, u.w1);
                    let key = if w0 == w1 { w0.to_bits() } else { uniq += 1; uniq | 1 << 63 }; let b = Sg { rec: Some(ri), w0, w1, off: (w0 - w1).abs() > 1e-9, key: (e.ks, key), fa: false, fb: false, ..o.clone() };
                    x.s.push(if u.b.abs() > 1e-9 { let (c, r) = bulge_arc(u.p, v.p, u.b); let an = |q: P| atan2(q.y - c.y, q.x - c.x); let (mut a, mut z) = (an(u.p), an(v.p)); if u.b < 0.0 { std::mem::swap(&mut a, &mut z); } Sg { k: 1, c, r, s: a, w: sweep(a, z), rv: u.b < 0.0, ..b } } else { Sg { a: u.p, b: v.p, ..b } });
                }
                let s1 = x.s.len(); if s1 == s0 { continue; } if !e.closed { for (j, first) in [(s0, true), (s1 - 1, false)] { let s = &mut x.s[j]; if first != s.rv { s.fa = true; } else { s.fb = true; } } }
                if changed { x.over += (e.pl.len() - n) as f64; } x.rec.push(Rec { e: i, pts, changed, closed: e.closed, segs: (s0..s1).collect(), cut: false });
            }
            _ => {}
        }
    }
    if fl & 16 != 0 { x.conics(&es, fl & 4 != 0); } else { x.guests(&es, &gone); }
    // 3. gộp đoạn, cung chồng nhau rồi nối tiếp
    x.solve(false); if fl & 4 != 0 { x.solve(true); }
    // 4. kết quả
    let mut it: Vec<f64> = Vec::new();
    for s in &x.s {
        if s.rec.is_some() { continue; } if s.dead { if !s.made { list.push(s.e); } continue; } if !s.made && !s.md { continue; }
        if s.made && s.w0 > 0.0 && s.w0 == s.w1 { // có bề rộng: giữ là đa tuyến
            let at = |a: f64| V { p: p(s.c.x + s.r * cos(a), s.c.y + s.r * sin(a)), b: 1.0, w0: 0.0, w1: 0.0, src: -1.0, ch: true }; let mut l = if s.circle { [at(0.0), at(PI)] } else { s.vtx() }; for v in &mut l { v.w0 = s.w0; v.w1 = s.w0; } put_pl(&mut it, 1.0, s.e, s.circle, &l); continue;
        }
        if s.k == 0 && fl & 16 != 0 && s.key.1 > 0 { // đoạn parabol, hyperbol
            let c = &x.cur[s.key.1 as usize - 1]; let q = |v: f64| c.at[c.at.partition_point(|a| a.0 < v).min(c.at.len() - 1)].1; if let Some(sp) = c.c.spline(q(s.a.x.min(s.b.x)), q(s.a.x.max(s.b.x)), tol) { it.extend([s.made as u8 as f64, s.e as f64, 5.0]); put(&mut it, &sp); } continue;
        }
        it.extend([s.made as u8 as f64, s.e as f64]); let sh = if s.mf { PI } else { 0.0 };
        match s.k { 0 => it.extend([0.0, s.a.x, s.a.y, s.b.x, s.b.y]), 2 => { let k = if s.mf { -1.0 } else { 1.0 }; it.extend([3.0, s.c.x, s.c.y, s.maj.x * k, s.maj.y * k, s.q / s.r]); it.extend(if s.w >= TAU - 1e-9 { [0.0, TAU] } else { [norm_ang(s.s - sh), norm_ang(s.s + s.w - sh)] }); } _ if s.circle => it.extend([2.0, s.c.x, s.c.y, s.r]), _ => it.extend([1.0, s.c.x, s.c.y, s.r, norm_ang(s.s), norm_ang(s.s + s.w)]) }
    }
    for r in &x.rec {
        if !r.cut { if r.changed { put_pl(&mut it, 0.0, r.e, r.closed, &r.pts); } continue; } let n = r.segs.len(); let mut runs: Vec<Vec<usize>> = Vec::new(); let mut cur = false;
        for &i in &r.segs { if x.s[i].dead { cur = false; continue; } if !cur { runs.push(Vec::new()); cur = true; } runs.last_mut().unwrap().push(i); } if runs.is_empty() { list.push(r.e); continue; }
        let c = runs.len() == 1 && runs[0].len() == n && r.closed; if r.closed && runs.len() > 1 && !x.s[r.segs[0]].dead && !x.s[r.segs[n - 1]].dead { let mut l = runs.pop().unwrap(); l.append(&mut runs[0]); runs[0] = l; }
        let mut pl: Vec<Vec<V>> = runs.iter().map(|g| { let mut l: Vec<V> = Vec::new(); for &i in g { let s = &x.s[i]; let [mut a, b] = s.vtx(); a.w0 = s.w0; a.w1 = s.w1; l.pop(); l.push(a); l.push(b); } if c { l.pop(); } clean(&mut l, c, tol); l }).collect();
        pl.sort_by_key(|l| std::cmp::Reverse(l.len())); for (i, l) in pl.iter().enumerate() { put_pl(&mut it, if i == 0 { 0.0 } else { 2.0 }, r.e, c, l); }
    }
    out[0] = dup as f64; out[1] = x.over; out[2] = list.len() as f64; out.extend(list.iter().map(|&i| i as f64)); out.append(&mut it);
}
