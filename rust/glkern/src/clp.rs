//! Cắt theo đường cắt của tham chiếu khối (XCLIP): cả lô đối tượng một lượt, đường và tam giác cho bộ vẽ, mặt cắt trước / sau theo cao độ.
//! Vùng cắt: [đảo (1: ẩn phần bên trong), đa giác: n, x y…]
use crate::{geo::*, spl::Rd};

struct Rg { inv: bool, p: Vec<P>, b: [f64; 4], sc: f64 }
fn boxed(l: &[P]) -> [f64; 4] { let mut b = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY]; for q in l { b = [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]; } b }
fn sub_n(l: &[P]) -> impl Iterator<Item = (P, P)> + '_ { (0..l.len()).map(move |i| (l[if i > 0 { i - 1 } else { l.len() - 1 }], l[i])) }
impl Rg {
    fn rd(r: &mut Rd) -> Option<Rg> { let inv = r.n()? != 0.0; let p = r.pts()?; let b = boxed(&p); Some(Rg { inv, sc: (b[2] - b[0]).max(b[3] - b[1]).max(1e-12), p, b }) }
    fn all(r: &mut Rd) -> Option<Vec<Rg>> { let n = r.n()? as usize; (0..n).map(|_| Rg::rd(r)).collect() }
    fn inside(&self, q: P) -> bool { let mut c = false; for (b, a) in sub_n(&self.p) { if (a.y > q.y) != (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x { c = !c; } } c }
    fn edge(&self, q: P, eps: f64) -> bool { sub_n(&self.p).any(|(a, b)| { let (dx, dy) = (b.x - a.x, b.y - a.y); let l = dx * dx + dy * dy; if !(l > 0.0) { return false; } let t = (((q.x - a.x) * dx + (q.y - a.y) * dy) / l).min(1.0).max(0.0); hypot(a.x + t * dx - q.x, a.y + t * dy - q.y) <= eps }) }
    /// Điểm còn hiện sau khi cắt? (nằm đúng trên đường cắt: còn hiện)
    fn keeps(&self, q: P) -> bool { self.edge(q, 1e-9 * self.sc) || self.inside(q) != self.inv }
    /// Quan hệ khung bao với phần còn hiện: 1 hiện cả, −1 ẩn cả, 0 vắt qua
    fn rel(&self, b: &[f64]) -> i32 {
        let q = &self.b; if b[2] < q[0] || b[0] > q[2] || b[3] < q[1] || b[1] > q[3] { return if self.inv { 1 } else { -1 }; } if sub_n(&self.p).any(|(s, e)| seg_box(s, e, b)) { return 0; } if self.inside(p((b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0)) != self.inv { 1 } else { -1 }
    }
    /// Tham số giao của đoạn a–b với các cạnh
    fn segs(&self, a: P, b: P) -> Vec<f64> {
        let mut o = vec![]; let (dx, dy) = (b.x - a.x, b.y - a.y); let l = dx * dx + dy * dy; if !(l > 0.0) { return o; }
        for (c, e) in sub_n(&self.p) { let (ex, ey) = (e.x - c.x, e.y - c.y); let cr = dx * ey - dy * ex; let (wx, wy) = (c.x - a.x, c.y - a.y);
            if cr.abs() <= 1e-14 * l.sqrt() * hypot(ex, ey) { if (wx * dy - wy * dx).abs() <= 1e-9 * l.sqrt() * self.sc { o.push((wx * dx + wy * dy) / l); o.push(((wx + ex) * dx + (wy + ey) * dy) / l); } continue; } // song song: nằm chồng lên cạnh thì chia ở hai đầu cạnh
            let u = (wx * dy - wy * dx) / cr; if u < -1e-12 || u > 1.0 + 1e-12 { continue; } o.push((wx * ey - wy * ex) / cr); } o
    }
    /// Tham số (0…1 theo góc quét) giao của cung với các cạnh; w: góc quét có dấu
    fn arcs(&self, c: P, r: f64, a0: f64, w: f64) -> Vec<f64> {
        let mut o = vec![]; for (s, e) in sub_n(&self.p) { let (ex, ey, fx, fy) = (e.x - s.x, e.y - s.y, s.x - c.x, s.y - c.y); let a = ex * ex + ey * ey; if !(a > 0.0) { continue; } let b = fx * ex + fy * ey; let d = b * b - a * (fx * fx + fy * fy - r * r); if d < 0.0 { continue; } let q = d.sqrt();
            for u in [(-b - q) / a, (-b + q) / a] { if u < -1e-12 || u > 1.0 + 1e-12 { continue; } let an = atan2(fy + u * ey, fx + u * ex); let mut t = (if w >= 0.0 { an - a0 } else { a0 - an }) % TAU; if t < 0.0 { t += TAU; } o.push(t / w.abs()); } } o
    }
    /// Các khoảng [t0, t1] còn hiện
    fn runs(&self, cuts: Vec<f64>, at: impl Fn(f64) -> P) -> Vec<(f64, f64)> {
        let mut t: Vec<f64> = cuts.into_iter().filter(|&t| t > 1e-10 && t < 1.0 - 1e-10).collect(); t.sort_by(|a, b| cmp(*a, *b)); t.insert(0, 0.0); t.push(1.0); let mut o: Vec<(f64, f64)> = vec![];
        for w in t.windows(2) { if w[1] - w[0] <= 1e-10 || !self.keeps(at((w[0] + w[1]) / 2.0)) { continue; } match o.last_mut() { Some(l) if l.1 == w[0] => l.1 = w[1], _ => o.push((w[0], w[1])) } } o
    }
    /// Đa tuyến (x y b…) → các đa tuyến con còn hiện. None: còn nguyên
    fn cut(&self, v: &[[f64; 3]], closed: bool) -> Option<Vec<Vec<[f64; 3]>>> {
        let n = v.len(); let m = if closed { n } else { n.saturating_sub(1) }; let mut o: Vec<Vec<[f64; 3]>> = vec![]; let (mut cur, mut whole, mut f0, mut l1) = (false, true, false, false);
        for i in 0..m {
            let (s, e) = (v[i], v[(i + 1) % n]); let (a, z, b) = (p(s[0], s[1]), p(e[0], e[1]), s[2]); let arc = b.abs() > 1e-12 && dist(a, z) > 0.0;
            let (l, c, r, a0, w) = if arc { let (c, r) = bulge_arc(a, z, b); let (w, a0) = (4.0 * atan(b), atan2(a.y - c.y, a.x - c.x)); (self.runs(self.arcs(c, r, a0, w), |t| on(a, z, c, r, a0, w, t)), c, r, a0, w) } else { (self.runs(self.segs(a, z), |t| lrp(a, z, t)), a, 0.0, 0.0, 0.0) };
            if !(l.len() == 1 && l[0] == (0.0, 1.0)) { whole = false; } if l.is_empty() { cur = false; continue; }
            for (k, &(s, e)) in l.iter().enumerate() {
                let (u, bb, q) = if arc { (on(a, z, c, r, a0, w, s), if s == 0.0 && e == 1.0 { b } else { tan(w * (e - s) / 4.0) }, on(a, z, c, r, a0, w, e)) } else { (lrp(a, z, s), 0.0, lrp(a, z, e)) };
                if k > 0 || s > 0.0 || !cur { o.push(vec![[u.x, u.y, bb]]); cur = true; } else { let t = o.last_mut()?; let j = t.len() - 1; t[j][2] = bb; } o.last_mut()?.push([q.x, q.y, 0.0]);
            }
            let end = l[l.len() - 1].1 == 1.0; if i == 0 { f0 = l[0].0 == 0.0; } if !end { cur = false; } if i == m - 1 { l1 = end; }
        }
        if whole { return None; } if closed && f0 && l1 && o.len() > 1 { let mut z = o.pop()?; z.pop(); z.extend(o.remove(0)); o.push(z); } Some(o) // đoạn cuối nối vào đoạn đầu
    }
    /// Tam giác phủ phần còn hiện quanh khung b (đa giác lõm, vùng đảo đều được), cùng chiều dương
    fn cover(&self, b: &[f64; 4]) -> Vec<[f64; 6]> {
        let m = (b[2] - b[0]).max(b[3] - b[1]).max(self.sc); let q = &self.b; let u = [b[0].min(q[0]), b[1].min(q[1]), b[2].max(q[2]), b[3].max(q[3])]; let mut i = vec![1.0]; if self.inv { i[0] = 2.0; i.extend([4.0, u[0] - m, u[1] - m, u[2] + m, u[1] - m, u[2] + m, u[3] + m, u[0] - m, u[3] + m]); } i.push(self.p.len() as f64); for q in &self.p { i.extend([q.x, q.y]); }
        let mut t = vec![]; crate::fill_tris(&i, &mut t); t.chunks_exact(6).filter_map(|t| { let s = (t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0]); if s == 0.0 { None } else if s > 0.0 { Some([t[0], t[1], t[2], t[3], t[4], t[5]]) } else { Some([t[0], t[1], t[4], t[5], t[2], t[3]]) } }).collect()
    }
}
fn on(a: P, z: P, c: P, r: f64, a0: f64, w: f64, t: f64) -> P { if t <= 0.0 { a } else if t >= 1.0 { z } else { p(c.x + r * cos(a0 + w * t), c.y + r * sin(a0 + w * t)) } }
fn lrp(a: P, b: P, t: f64) -> P { if t <= 0.0 { a } else if t >= 1.0 { b } else { lerp(a, b, t) } }
/// Đoạn a–b chạm hình chữ nhật (kể cả nằm trong)?
fn seg_box(a: P, b: P, r: &[f64]) -> bool {
    let (mut t0, mut t1) = (0.0, 1.0); let (dx, dy) = (b.x - a.x, b.y - a.y);
    for (k, q) in [(-dx, a.x - r[0]), (dx, r[2] - a.x), (-dy, a.y - r[1]), (dy, r[3] - a.y)] { if k == 0.0 { if q < 0.0 { return false; } } else { let t = q / k; if k < 0.0 { if t > t1 { return false; } if t > t0 { t0 = t; } } else { if t < t0 { return false; } if t < t1 { t1 = t; } } } } true
}
fn tri(l: &[[f64; 3]]) -> impl Iterator<Item = f64> + '_ { l.iter().flatten().copied() }

/// 0 lô đối tượng | 1 đoạn rời | 2 đường gấp khúc | 3 tam giác | 4 đa giác khoá lỗ | 5 mặt cắt trước / sau | 6 cao độ dọc đường dẫn. Rỗng: không làm được (hoặc không còn gì)
pub fn run(inp: &[f64], o: &mut Vec<f64>) { o.clear(); let mut r = Rd(inp, 1); let k = match inp.first() { Some(k) => *k as i32, None => return }; if (match k { 0 => batch(&mut r, o), 1 => segs(&mut r, o), 2 => flat(&mut r, o), 3 => tris(&mut r, o), 4 => keyhole(&mut r, o), 5 => depth(&mut r, o), _ => along(&mut r, o) }).is_none() { o.clear(); } }

/// Vào: vùng, rồi từng đối tượng: loại, khung bao (4 số); loại 0: chỉ hỏi quan hệ; 1 đa tuyến: kín, n, x y b…; 2 cung: tâm, r, góc đầu, góc quét; 3: như 1 nhưng luôn cắt (không có khung bao).
/// Ra, từng đối tượng: quan hệ (loại 3: 0); khi 0: loại 1, 3: số đoạn con (−1: còn nguyên), (n, x y b…)…; loại 2: số khoảng, (t0, t1)…
fn batch(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let g = Rg::rd(r)?; while r.1 < r.0.len() {
        let k = r.n()? as i32; let rel = if k == 3 { 0 } else { let b = [r.n()?, r.n()?, r.n()?, r.n()?]; g.rel(&b) }; o.push(rel as f64);
        match k { 1 | 3 => { let cl = r.n()? != 0.0; let l = r.l(3)?; if rel != 0 { continue; } let v: Vec<[f64; 3]> = l.chunks_exact(3).map(|q| [q[0], q[1], q[2]]).collect(); match g.cut(&v, cl) { None => o.push(-1.0), Some(c) => { o.push(c.len() as f64); for c in &c { o.push(c.len() as f64); o.extend(tri(c)); } } } }
            2 => { let (c, q, a0, w) = (r.p()?, r.n()?, r.n()?, r.n()?); if rel != 0 { continue; } let l = g.runs(g.arcs(c, q, a0, w), |t| { let a = a0 + w * t; p(c.x + q * cos(a), c.y + q * sin(a)) }); o.push(l.len() as f64); for (s, e) in l { o.extend([s, e]); } } _ => {} }
    } Some(())
}
/// Vào: các vùng, các đoạn rời x0 y0 x1 y1… → các đoạn còn hiện
fn segs(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> { let g = Rg::all(r)?; o.extend(&r.0[r.1..]); for g in &g { let c = std::mem::take(o); for q in c.chunks_exact(4) { let (a, b) = (p(q[0], q[1]), p(q[2], q[3])); for (s, e) in g.runs(g.segs(a, b), |t| lrp(a, b, t)) { let (u, v) = (lrp(a, b, s), lrp(a, b, e)); o.extend([u.x, u.y, v.x, v.y]); } } } Some(()) }
/// Vào: các vùng, từng đường (số giá trị, x y…) → như vào
fn flat(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let g = Rg::all(r)?; let mut c: Vec<Vec<[f64; 3]>> = vec![]; while r.1 < r.0.len() { c.push(r.l(1)?.chunks_exact(2).map(|q| [q[0], q[1], 0.0]).collect()); }
    for g in &g { let mut n = vec![]; for l in c { if l.len() < 2 { continue; } match g.cut(&l, false) { None => n.push(l), Some(k) => n.extend(k) } } c = n; } for l in &c { o.push(l.len() as f64 * 2.0); for q in l { o.extend([q[0], q[1]]); } } Some(())
}
/// Vào: các vùng, số giá trị mỗi đỉnh (x, y, rồi các giá trị nội suy như toạ độ ảnh chữ), các tam giác → các tam giác đã cắt
fn tris(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let g = Rg::all(r)?; let st = r.n()? as usize; if !(2..=16).contains(&st) { return None; } o.extend(&r.0[r.1..]);
    for g in &g {
        if o.is_empty() { break; } let cur = std::mem::take(o); let b = boxed(&cur.chunks_exact(st).map(|q| p(q[0], q[1])).collect::<Vec<_>>()); let cv: Vec<([f64; 6], [f64; 4])> = g.cover(&b).into_iter().map(|c| (c, boxed(&[p(c[0], c[1]), p(c[2], c[3]), p(c[4], c[5])]))).collect();
        let (mut v, mut w): (Vec<f64>, Vec<f64>) = (vec![], vec![]);
        for t in cur.chunks_exact(3 * st) {
            let k = boxed(&[p(t[0], t[1]), p(t[st], t[st + 1]), p(t[2 * st], t[2 * st + 1])]);
            for (c, cb) in &cv {
                if cb[2] <= k[0] || cb[0] >= k[2] || cb[3] <= k[1] || cb[1] >= k[3] { continue; } v.clear(); v.extend(t);
                for e in 0..3 { // Sutherland–Hodgman: giữ bên trái từng cạnh của tam giác phủ
                    if v.is_empty() { break; } let (ax, ay, bx, by) = (c[2 * e], c[2 * e + 1], c[(2 * e + 2) % 6], c[(2 * e + 3) % 6]); let side = |q: &[f64]| (bx - ax) * (q[1] - ay) - (by - ay) * (q[0] - ax); w.clear(); let n = v.len() / st;
                    for i in 0..n { let j = (i + 1) % n; let (a, d) = (&v[i * st..(i + 1) * st], &v[j * st..(j + 1) * st]); let (sa, sd) = (side(a), side(d)); if sa >= 0.0 { w.extend(a); } if (sa > 0.0 && sd < 0.0) || (sa < 0.0 && sd > 0.0) { let t = sa / (sa - sd); w.extend(a.iter().zip(d).map(|(x, y)| x + (y - x) * t)); } } std::mem::swap(&mut v, &mut w);
                }
                for k in 1..(v.len() / st).saturating_sub(1) { o.extend(&v[..st]); o.extend(&v[k * st..(k + 2) * st]); }
            }
        }
    } Some(())
}
/// Cắt đảo: AutoCAD cất đa giác "khoá lỗ" (khung ngoài nối vào đường cắt qua một khe rất hẹp) để bản cũ cũng hiện đúng. Vào: có khung nội dung, khung (4 số), đa giác → các đỉnh, đi từ đỉnh thấp nhất của đường cắt
fn keyhole(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let has = r.n()? != 0.0; let k = [r.n()?, r.n()?, r.n()?, r.n()?]; let mut v = r.pts()?; if v.is_empty() { return None; } let mut ar = 0.0; for (a, b) in sub_n(&v) { ar += a.x * b.y - b.x * a.y; } if ar < 0.0 { v.reverse(); }
    let mut m = 0; for (i, q) in v.iter().enumerate() { if q.y < v[m].y || (q.y == v[m].y && q.x > v[m].x) { m = i; } } v.rotate_left(m);
    let q = boxed(&v); let b = if has { [q[0].min(k[0]), q[1].min(k[1]), q[2].max(k[2]), q[3].max(k[3])] } else { q }; let m = 0.1 * (b[2] - b[0]).max(b[3] - b[1]).max(1e-6); let g = 1e-6 * (q[2] - q[0]).max(q[3] - q[1]).max(1e-12); let s = v[0]; let (x0, x1, y0, y1) = (b[0] - m, b[2] + m, b[1] - m, b[3] + m);
    for q in &v[1..] { o.extend([q.x, q.y]); } o.extend([s.x - g, s.y, s.x - g, y0, x0, y0, x0, y1, x1, y1, x1, y0, s.x, y0, s.x, s.y]); Some(())
}
/// Cao độ dọc đa tuyến nghiêng: cung chia bốn, cao độ theo mặt phẳng qua ba đỉnh
fn slope(v: &[[f64; 3]], z: &[f64], closed: bool) -> Vec<(P, f64)> {
    let n = v.len(); let q: Vec<P> = v.iter().map(|q| p(q[0], q[1])).collect(); let a = q[0]; let mut o = vec![]; let arcs = v.iter().any(|q| q[2] != 0.0); let (mut i1, mut d1, mut i2, mut d2) = (0, 0.0, 0, 0.0); if arcs { for (i, &k) in q.iter().enumerate() { let d = dist(a, k); if d > d1 { d1 = d; i1 = i; } } }
    let u = sub(q[i1], a); if arcs { for (i, &k) in q.iter().enumerate() { let d = cross(u, sub(k, a)).abs(); if d > d2 { d2 = d; i2 = i; } } } let w = sub(q[i2], a); let dt = cross(u, w); let ok = d2 > 1e-9 * d1 * d1; let f = |k: P| { let t = sub(k, a); z[0] + ((z[i1] - z[0]) * cross(t, w) + (z[i2] - z[0]) * cross(u, t)) / dt };
    for i in 0..n { let j = (i + 1) % n; let (s, b) = (q[i], v[i][2]); o.push((s, z[i])); if b != 0.0 && (closed || i < n - 1) { let h = (1.0 - b * b) / (4.0 * b); let e = q[j]; let c = p((s.x + e.x) / 2.0 - (e.y - s.y) * h, (s.y + e.y) / 2.0 + (e.x - s.x) * h); let (r, a0, w) = (dist(c, s), atan2(s.y - c.y, s.x - c.x), 4.0 * atan(b)); for t in 1..4 { let t = t as f64; let a = a0 + w * t / 4.0; let k = p(c.x + cos(a) * r, c.y + sin(a) * r); o.push((k, if ok { f(k) } else { z[i] + (z[j] - z[i]) * t / 4.0 })); } } }
    if closed { o.push((a, z[0])); } o
}
/// Vào: mặt trước, mặt sau (vô cực: không đặt), cao độ thấp nhất, cao nhất, kín, dạng 1 đa tuyến (x y b…, cao độ từng đỉnh) | 2 spline (xem spl.rs, cao độ từng đỉnh điều khiển). Ra: từng đoạn còn hiện: n, x y z…
fn depth(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let (hi, lo, a, b, closed, kind) = (r.n()?, r.n()?, r.n()?, r.n()?, r.n()? != 0.0, r.n()? as i32);
    let l: Vec<(P, f64)> = if kind == 1 { let v: Vec<[f64; 3]> = r.l(3)?.chunks_exact(3).map(|q| [q[0], q[1], q[2]]).collect(); let z = r.l(1)?; if z.len() != v.len() || z.is_empty() { return None; } slope(&v, z, closed) }
        else { let s = r.sp()?; let z = r.l(1)?; let mut h = s.clone(); if z.len() != h.c.len() { return None; } h = crate::spl::Sp::new(h.p, h.k, z.iter().map(|&z| p(z, 0.0)).collect(), h.w); let (u, q) = s.samples(); u.iter().zip(q).map(|(&u, &q)| (q, h.at(u).x)).collect() };
    let eq = 1e-12 * (1.0 + a.abs() + b.abs()); let mut g: Vec<Vec<(P, f64)>> = vec![]; let mut cur = false;
    for w in l.windows(2) {
        let ((p0, z0), (q, z1)) = (w[0], w[1]); let dz = z1 - z0; let (mut s, mut e) = (0.0f64, 1.0f64); if dz.abs() <= eq { if z0 > hi + eq || z0 < lo - eq { cur = false; continue; } } else { let (t1, t2) = ((lo - z0) / dz, (hi - z0) / dz); s = t1.min(t2).max(0.0); e = t1.max(t2).min(1.0); if !(e > s) { cur = false; continue; } }
        if s > 0.0 || !cur { g.push(vec![(lrp(p0, q, s), z0 + dz * s)]); } g.last_mut()?.push((lrp(p0, q, e), z0 + dz * e)); cur = !(e < 1.0);
    }
    if closed && g.len() > 1 && l[0].1 <= hi && l[0].1 >= lo && cur { let mut z = g.pop()?; z.pop(); z.extend(g.remove(0)); g.push(z); } for l in &g { o.push(l.len() as f64); for (q, z) in l { o.extend([q.x, q.y, *z]); } } Some(())
}
/// Vào: đỉnh đường dẫn, cao độ từng đỉnh, các điểm của nét cần cao độ → cao độ từng điểm (theo độ dài)
fn along(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let v = r.pts()?; let z = r.l(1)?.to_vec(); let q = r.pts()?; if v.len() < 2 || z.len() != v.len() || q.is_empty() { return None; } let mut len = 0.0; let s: Vec<f64> = (0..v.len()).map(|i| { len += if i > 0 { dist(v[i - 1], v[i]) } else { 0.0 }; len }).collect(); let mut l = 0.0; let t: Vec<f64> = (0..q.len()).map(|i| { l += if i > 0 { dist(q[i - 1], q[i]) } else { dist(v[0], q[0]) }; l }).collect(); let k = if l > 0.0 { len / l } else { 1.0 };
    for t in t { let t = t * k; let mut i = 1; while i < s.len() - 1 && t > s[i] { i += 1; } let w = s[i] - s[i - 1]; o.push(z[i - 1] + (z[i] - z[i - 1]) * if w > 0.0 { ((t - s[i - 1]) / w).max(0.0).min(1.0) } else { 0.0 }); } Some(())
}
