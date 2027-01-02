//! Đa tuyến có bề rộng → đường bao: các đa tuyến kín viền đúng phần tô (đoạn thẳng, cung thật), phần chồng nhau được hợp lại (trước đây ở js/widepath.js).
use crate::alo::{ang, polar, segs, Seg};
use crate::geo::*;
use crate::imp::{grow, sweep, Bx, EMPTY};
use crate::ovk::{clean_pts, Boxes};
use crate::wid::{polys, Pl};
use std::collections::HashMap;
use std::f64::consts::PI;

/// Mảnh viền: đoạn, hoặc cung (tâm, bán kính, góc đầu, góc quét có dấu)
#[derive(Clone, Copy)]
struct S { a: P, b: P, arc: Option<(P, f64, f64, f64)> }
fn ln(a: P, b: P) -> S { S { a, b, arc: None } }
fn ar(c: P, r: f64, s: f64, w: f64) -> S { S { a: polar(c, s, r), b: polar(c, s + w, r), arc: Some((c, r, s, w)) } }
fn mul(a: P, k: f64) -> P { p(a.x * k, a.y * k) }
impl S {
    fn at(&self, t: f64) -> P { match self.arc { None => lerp(self.a, self.b, t), Some((c, r, s, w)) => polar(c, s + w * t, r) } }
    fn len(&self) -> f64 { match self.arc { None => dist(self.a, self.b), Some((_, r, _, w)) => r * w.abs() } }
    fn rev(&self) -> S { match self.arc { None => ln(self.b, self.a), Some((c, r, s, w)) => ar(c, r, s + w, -w) } }
    /// Pháp tuyến phía phải: phía ngoài khi mảnh đi ngược kim đồng hồ
    fn out(&self, t: f64) -> P { match self.arc { None => { let v = sub(self.b, self.a); let l = hypot(v.x, v.y); let d = if l > 0.0 { p(v.x / l, v.y / l) } else { p(0.0, 0.0) }; p(d.y, -d.x) } Some((_, _, s, w)) => { let a = s + w * t; let q = if w > 0.0 { 1.0 } else { -1.0 }; p(q * cos(a), q * sin(a)) } } }
    fn dir(&self, t: f64) -> f64 { let n = self.out(t); atan2(n.x, -n.y) }
    fn bx(&self) -> Bx {
        let mut b = EMPTY; match self.arc { Some((c, r, _, w)) if !(w.abs() < 1.6) => return [c.x - r, c.y - r, c.x + r, c.y + r], _ => {} } grow(&mut b, self.a); grow(&mut b, self.b);
        if let Some((_, r, _, w)) = self.arc { grow(&mut b, self.at(0.5)); let g = r * (1.0 - cos(w / 4.0)); b = [b[0] - g, b[1] - g, b[2] + g, b[3] + g]; } b
    }
    /// Điểm nằm trên mảnh (sai số tol)?
    fn on(&self, q: P, tol: f64) -> bool { match self.arc { None => dist(q, lerp(self.a, self.b, seg_t(q, self.a, self.b))) <= tol, Some((c, r, s, w)) => { if (dist(q, c) - r).abs() > tol { return false; } let g = norm_ang((ang(c, q) - s) * sign(w)); let e = tol / r; g <= w.abs() + e || g >= TAU - e } } }
    /// Tham số trên mảnh tại các chỗ cắt, chạm với t
    fn cuts(&self, t: &S, tol: f64, o: &mut Vec<f64>) {
        let l = self.len(); let mut put = |q: P| { let k = match self.arc { None => { let v = sub(self.b, self.a); dot(sub(q, self.a), v) / dot(v, v) } Some((c, _, s, w)) => { let g = norm_ang((ang(c, q) - s) * sign(w)); (if g > w.abs() / 2.0 + PI { g - TAU } else { g }) / w.abs() } }; if k * l > tol && (1.0 - k) * l > tol { o.push(k); } };
        for q in [t.a, t.b] { if self.on(q, tol) { put(q); } }
        let (ln, (c, r, ..), l_s) = match (self.arc, t.arc) {
            (None, None) => { if let Some((x, u)) = line_line(self.a, self.b, t.a, t.b) { if x > 0.0 && x < 1.0 && u > 0.0 && u < 1.0 { put(lerp(self.a, self.b, x)); } } return; }
            (None, Some(c)) => (self, c, t), (Some(c), None) => (t, c, self),
            (Some((c, r, ..)), Some((c2, r2, ..))) => { let d = dist(c, c2); if d < 1e-12 || d > r + r2 + tol || d < (r - r2).abs() - tol { return; } let x = (d * d + r * r - r2 * r2) / (2.0 * d); let h = (r * r - x * x).max(0.0).sqrt(); let u = mul(sub(c2, c), 1.0 / d); for k in [-h, h] { let q = p(c.x + u.x * x - u.y * k, c.y + u.y * x + u.x * k); if self.on(q, tol) && t.on(q, tol) { put(q); } } return; }
        };
        let v = sub(ln.b, ln.a); let n = hypot(v.x, v.y); let u = p(v.x / n, v.y / n); let m = dot(sub(c, ln.a), u); let q = p(ln.a.x + u.x * m, ln.a.y + u.y * m); let h = r * r - (q.x - c.x) * (q.x - c.x) - (q.y - c.y) * (q.y - c.y); if h < -tol * r { return; } let g = h.max(0.0).sqrt();
        for k in [-g, g] { let z = p(q.x + u.x * k, q.y + u.y * k); if ln.on(z, tol) && l_s.on(z, tol) { put(z); } }
    }
}
/// Mảnh tô: các mảnh viền ngược kim đồng hồ; đa giác lồi, hoặc ô thứ i trong n ô dọc cung (mép ngoài, mép trong)
enum In { Poly(Vec<P>), Cell { c: P, a0: f64, w: f64, sg: f64, n: f64, i: f64, o: Option<S>, q: Option<S> } }
struct Z { e: Vec<S>, f: In }
impl Z {
    fn has(&self, x: P) -> bool { match &self.f {
        In::Poly(v) => v.len() > 2 && (0..v.len()).all(|i| { let (a, b) = (v[i], v[(i + 1) % v.len()]); (b.x - a.x) * (x.y - a.y) - (b.y - a.y) * (x.x - a.x) > 0.0 }),
        In::Cell { c, a0, w, sg, n, i, o, q } => { let t = norm_ang(sg * (ang(*c, x) - a0)) / w.abs() * n; t > *i && t < i + 1.0 && side(o, x) * sg > 0.0 && (q.is_none() || side(q, x) * sg < 0.0) }
    } }
}
/// +1: bên trái mép
fn side(s: &Option<S>, q: P) -> f64 { match s { None => 1.0, Some(s) => match s.arc { None => sign(cross(sub(s.b, s.a), sub(q, s.a))), Some((c, r, _, w)) => sign(r - dist(q, c)) * sign(w) } } }
fn arc3(a: P, m: P, b: P) -> Option<S> {
    let d = 2.0 * cross(sub(m, a), sub(b, a)); let l = dist(a, b); if d.abs() < 1e-12 * (l * l) { return None; } let (u, v) = (sub(m, a), sub(b, a)); let (uu, vv) = (dot(u, u), dot(v, v)); let c = p(a.x + (v.y * uu - u.y * vv) / d, a.y + (u.x * vv - v.x * uu) / d); let r = dist(a, c); let s = ang(c, a); let w = norm_ang(ang(c, b) - s); Some(ar(c, r, s, if d > 0.0 { w } else { w - TAU }))
}
/// Dải theo cung: các ô hình quạt. Bề rộng đều: một ô, hai mép là cung đồng tâm; bề rộng thuôn: chia ô 5°, mép là cung qua ba điểm
fn strip(s: &Seg, h0: f64, h1: f64, z: &mut Vec<Z>) {
    let Some((c, r, a1, a2)) = s.arc() else { return }; let sg = if s.b > 0.0 { 1.0 } else { -1.0 }; let w = sweep(a1, a2) * sg; let a0 = if s.b > 0.0 { a1 } else { a2 }; let at = |t: f64, q: f64| polar(c, a0 + w * t, (r + q * (h0 + (h1 - h0) * t)).max(0.0)); let n = if h0 == h1 { 1.0 } else { (w.abs() / (PI / 36.0)).ceil().max(4.0) };
    let edge = |i: f64, q: f64| { if n == 1.0 { return if r + q * h0 > 1e-12 { Some(ar(c, r + q * h0, a0, w)) } else { None }; } let (a, b) = (at(i / n, q), at((i + 1.0) / n, q)); if dist(a, b) < 1e-12 { None } else { Some(arc3(a, at((i + 0.5) / n, q), b).unwrap_or(ln(a, b))) } };
    for i in 0..n as usize {
        let i = i as f64; let (o, q) = (edge(i, 1.0), edge(i, -1.0)); let k = (i + 1.0) / n; let mut e: Vec<S> = [o, Some(ln(at(k, 1.0), at(k, -1.0))), q.map(|q| q.rev()), Some(ln(at(i / n, -1.0), at(i / n, 1.0)))].into_iter().flatten().filter(|x| x.len() > 1e-12).collect(); if sg < 0.0 { e = e.iter().rev().map(|x| x.rev()).collect(); }
        z.push(Z { e, f: In::Cell { c, a0, w, sg, n, i, o, q } });
    }
}
fn cell(q: P, w: f64) -> (i64, i64) { ((q.x / w).floor() as i64, (q.y / w).floor() as i64) }
fn key(q: P, e: f64) -> (i64, i64) { ((q.x / e + 0.5).floor() as i64, (q.y / e + 0.5).floor() as i64) }

/// Ra: số vòng hỏng, số vòng, (n, x y b…)…, số đa tuyến nét mảnh của các cạnh bề rộng 0, (n, x y b…)…
pub fn outline(e: &Pl, o: &mut Vec<f64>) {
    let mut col = vec![]; let mut z: Vec<Z> = polys(e, &[], false, Some(&mut col)).into_iter().map(|q| { let n = q.len(); let v: Vec<P> = (0..n).filter(|&i| dist(q[i], q[(i + 1) % n]) > 1e-12).map(|i| q[i]).collect(); Z { e: (0..v.len()).map(|i| ln(v[i], v[(i + 1) % v.len()])).collect(), f: In::Poly(v) } }).collect();
    let sg = segs(&e.v, e.closed); for (i, h0, h1) in col { if let Some(s) = sg.iter().find(|s| s.i == i) { strip(s, h0, h1, &mut z); } }
    let s: Vec<S> = z.iter().flat_map(|z| z.e.iter().copied()).collect(); let bb: Vec<Bx> = s.iter().map(|s| s.bx()).collect(); let size = bb.iter().fold(0.0f64, |m, b| m.max(b[2] - b[0]).max(b[3] - b[1])); let mag = e.v.iter().fold(size, |m, v| m.max(v.p.x.abs()).max(v.p.y.abs())); let tol = (size * 1e-11).max(mag * 4e-15);
    let t = Boxes::new(&bb); let zb: Vec<Bx> = z.iter().map(|z| z.e.iter().fold(EMPTY, |a, s| { let b = s.bx(); [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])] })).collect(); let zt = Boxes::new(&zb);
    let eps = tol * 50.0; let mut k: Vec<S> = vec![]; let mut sig: HashMap<(i64, i64), Vec<(P, P)>> = HashMap::new(); let mut c = vec![];
    for (i, x) in s.iter().enumerate() {
        let b = bb[i]; c.clear(); c.extend([0.0, 1.0]); t.query([b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol], &mut |j| if j != i { x.cuts(&s[j], tol, &mut c) }); c.sort_by(|a, b| cmp(*a, *b)); let l = x.len();
        for j in 0..c.len() - 1 {
            if (c[j + 1] - c[j]) * l <= tol * 2.0 { c[j + 1] = c[j]; continue; } let m = (c[j] + c[j + 1]) / 2.0; let (q, n) = (x.at(m), x.out(m)); let u = p(q.x + n.x * eps, q.y + n.y * eps); let mut hit = false; zt.query([u.x, u.y, u.x, u.y], &mut |i| if !hit && z[i].has(u) { hit = true; }); if hit { continue; } // phía ngoài vẫn là phần tô
            let dup = [-1.0, 0.0, 1.0].iter().any(|dx| [-1.0, 0.0, 1.0].iter().any(|dy| sig.get(&key(p(q.x + dx * eps, q.y + dy * eps), eps)).map_or(false, |v| v.iter().any(|v| dist(v.0, q) < eps && dot(v.1, n) > 0.5)))); if dup { continue; } sig.entry(key(q, eps)).or_default().push((q, n)); // hai mép trùng nhau: giữ một
            k.push(match x.arc { None => ln(x.at(c[j]), x.at(c[j + 1])), Some((o, r, s, w)) => ar(o, r, s + w * c[j], w * (c[j + 1] - c[j])) });
        }
    }
    // Nối thành vòng: tại mỗi chỗ rẽ lấy nhánh ngoặt trái gắt nhất (phần tô nằm bên trái) để các phần chỉ chạm nhau một điểm tách rời
    let w = eps * 4.0; let mut h: HashMap<(i64, i64), Vec<usize>> = HashMap::new(); for (i, s) in k.iter().enumerate() { h.entry(cell(s.a, w)).or_default().push(i); } let mut used = vec![false; k.len()]; let (mut bad, mut nl) = (0.0, 0.0); let mut lo: Vec<f64> = vec![];
    let turn = |a: usize, b: usize| { let mut d = k[b].dir(0.0) - k[a].dir(1.0); while d > PI - 1e-9 { d -= TAU; } while d <= -PI - 1e-9 { d += TAU; } d };
    for s0 in 0..k.len() {
        if used[s0] { continue; } let mut c = vec![s0]; used[s0] = true; let (mut cur, mut ok) = (s0, false);
        loop {
            let q = k[cur].b; let (cx, cy) = cell(q, w); let mut n: Vec<usize> = vec![]; for x in -1..=1 { for y in -1..=1 { if let Some(l) = h.get(&(cx + x, cy + y)) { n.extend(l.iter().filter(|&&i| dist(k[i].a, q) < w)); } } }
            if n.is_empty() { let mut f = (f64::INFINITY, usize::MAX); for i in 0..k.len() { if !used[i] || i == s0 { let d = dist(k[i].a, q); if d < f.0 { f = (d, i); } } } if f.1 == usize::MAX || f.0 > size * 1e-3 { break; } n.push(f.1); } // hai mép gần như chạm nhau: nối qua khe rất nhỏ
            let c0 = cur; cur = n.iter().copied().reduce(|x, y| if turn(c0, y) > turn(c0, x) { y } else { x }).unwrap_or(s0); if cur == s0 { ok = true; break; } if used[cur] { break; } used[cur] = true; c.push(cur);
        }
        if !ok { bad += 1.0; continue; } let mut v: Vec<(P, f64)> = c.iter().map(|&i| (k[i].a, k[i].arc.map_or(0.0, |a| tan(a.3 / 4.0)))).collect();
        if v.len() == 1 { let s = &k[c[0]]; let b = tan(s.arc.map_or(f64::NAN, |a| a.3) / 8.0); v[0].1 = b; v.push((s.at(0.5), b)); } if v.len() < 2 { continue; } nl += 1.0; put(&mut lo, &clean_pts(&v, true, size * 1e-9));
    }
    o.extend([bad, nl]); o.extend(lo);
    let mut th: Vec<Vec<(P, f64)>> = vec![]; let n = e.v.len(); let mut cur = false;
    for i in 0..if e.closed { n } else { n.saturating_sub(1) } { if e.w[i][0] > 0.0 || e.w[i][1] > 0.0 { cur = false; continue; } let (a, b) = (e.v[i], e.v[(i + 1) % n].p); if !cur { th.push(vec![(a.p, 0.0)]); cur = true; } if let Some(t) = th.last_mut() { if let Some(l) = t.last_mut() { l.1 = a.b; } t.push((b, 0.0)); } }
    th.retain(|t| t.iter().any(|q| dist(q.0, t[0].0) > 1e-12)); o.push(th.len() as f64); for t in &th { put(o, t); }
}
fn put(o: &mut Vec<f64>, v: &[(P, f64)]) { o.push(v.len() as f64); for (q, b) in v { o.extend([q.x, q.y, *b]); } }
