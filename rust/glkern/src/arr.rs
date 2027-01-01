//! Hợp, trừ, giao các vùng có cạnh elip, spline: cắt, xét trong / ngoài, nối vòng đều tính trên đường cong thật.
//! Hai đường tiếp xúc bậc cao (mật tiếp, uốn qua nhau) gần như trùng nhau một quãng dài, nên giao điểm của lớp cung xấp xỉ (rbool.rs) lệch xa chỗ tiếp xúc thật.
//! Ở đây khoảng cách có dấu từ đường này tới đường kia được dò dọc theo đường: đổi dấu là cắt, chạm 0 rồi quay lại là tiếp xúc, bằng 0 cả quãng là trùng.
use crate::geo::*;
use crate::rbool::{meets, nodes, place, test, tidy, trace, Tag};
use crate::rcv::{grow, has, Cv, Ed, NOBOX};
use crate::reg::V;

enum K { L, A { c: P, r: f64, a0: f64, w: f64 }, C(usize) }
/// Một cạnh: tham số lo…hi (đoạn thẳng, cung: 0…1)
struct Edge<'a> { k: K, p: P, q: P, b: f64, reg: usize, lo: f64, hi: f64, bx: [f64; 4], cv: &'a [Cv] }
impl Edge<'_> {
    fn at(&self, t: f64) -> P { if t == self.lo { return self.p; } if t == self.hi { return self.q; } match &self.k { K::L => lerp(self.p, self.q, t), K::A { c, r, a0, w } => { let a = a0 + w * t; p(c.x + r * cos(a), c.y + r * sin(a)) } K::C(i) => self.cv[*i].at(t) } }
    fn curved(&self) -> bool { matches!(self.k, K::C(_)) }
    /// Tham số của điểm gần q nhất trên cạnh
    fn foot(&self, q: P) -> f64 { match &self.k {
        K::L => { let d = sub(self.q, self.p); (dot(sub(q, self.p), d) / dot(d, d)).max(0.0).min(1.0) }
        K::A { c, a0, w, .. } => { let g = atan2(q.y - c.y, q.x - c.x) - a0; let g = norm_ang(if *w > 0.0 { g } else { -g }); let w = w.abs(); if g <= w { g / w } else if g - w < TAU - g { 1.0 } else { 0.0 } }
        K::C(i) => self.cv[*i].param(q) } }
    fn off(&self, q: P) -> f64 { dist(self.at(self.foot(q)), q) }
    /// Khoảng cách có dấu từ q tới đường mang cạnh (kéo dài qua hai đầu)
    fn side(&self, q: P) -> f64 { match &self.k {
        K::L => { let d = sub(self.q, self.p); cross(d, sub(q, self.p)) / hypot(d.x, d.y) } K::A { c, r, .. } => dist(*c, q) - r,
        K::C(i) => { let t = self.cv[*i].param(q); let (z, d) = (self.cv[*i].at(t), self.cv[*i].d(t)); let l = hypot(d.x, d.y); if l == 0.0 { dist(z, q) } else { cross(d, sub(q, z)) / l } } } }
    fn e2(&self) -> [V; 2] { [(self.p, self.b), (self.q, 0.0)] }
}
/// Nghiệm của f trong (s, t), f(s) và f(t) trái dấu
fn root(f: &dyn Fn(f64) -> f64, mut s: f64, mut t: f64) -> f64 { let up = f(s) > 0.0; for _ in 0..70 { let m = (s + t) / 2.0; if m <= s.min(t) || m >= s.max(t) { break; } if (f(m) > 0.0) == up { s = m; } else { t = m; } } (s + t) / 2.0 }
/// Chỗ |f| nhỏ nhất trong s…t; dừng ngay khi f đổi dấu so với `up`
fn low(f: &dyn Fn(f64) -> f64, mut s: f64, mut t: f64, up: bool) -> (f64, f64) {
    let g = |x: f64| { let v = f(x); if up { v } else { -v } }; let (mut a, mut b) = (s + (t - s) * 0.381966, s + (t - s) * 0.618034); let (mut u, mut v) = (g(a), g(b));
    for _ in 0..44 { if u < 0.0 { return (a, u); } if v < 0.0 { return (b, v); } if u < v { t = b; b = a; v = u; a = s + (t - s) * 0.381966; u = g(a); } else { s = a; a = b; u = v; b = s + (t - s) * 0.618034; v = g(b); } } if u < v { (a, u) } else { (b, v) }
}
/// Các tham số trên đường cong a cần chia vì cạnh b: giao điểm, tiếp điểm, hai đầu khúc trùng
fn hits(a: &Edge, g: &[f64], b: &Edge, tol: f64) -> Vec<f64> {
    let pt: Vec<P> = g.iter().map(|&t| a.at(t)).collect(); let wide = pt.windows(2).map(|w| dist(w[0], w[1])).fold(tol, f64::max); let w = [b.bx[0] - wide, b.bx[1] - wide, b.bx[2] + wide, b.bx[3] + wide];
    let f = |t: f64| b.side(a.at(t)); let on = |t: f64| b.off(a.at(t)) <= tol; let n = g.len(); let mut o = vec![];
    // mỗi điểm chia: None khi xa b; 0 khi nằm trên b; còn lại là dấu
    let v: Vec<Option<(f64, bool)>> = pt.iter().map(|&q| if has(&w, q) { let s = b.side(q); Some((s, s.abs() <= tol && b.off(q) <= tol)) } else { None }).collect(); let mut put = |t: f64| if on(t) { o.push(t); };
    let sgn = |k: usize| v[k].map_or(0, |(s, z)| if z { 0 } else if s > 0.0 { 1 } else { -1 });
    for k in 0..n - 1 { let (x, y) = (sgn(k), sgn(k + 1)); if x * y < 0 { put(root(&f, g[k], g[k + 1])); } }
    // cùng dấu: có thể chạm, hoặc cắt hai lần giữa hai điểm chia
    for k in 0..n { let x = sgn(k); if x == 0 { continue; } let h = v[k].unwrap().0.abs(); if h > wide { continue; } let (l, r) = (k.saturating_sub(1), (k + 1).min(n - 1));
        if [l, r].iter().any(|&j| j != k && (sgn(j) != x || v[j].unwrap().0.abs() < h)) { continue; } let (t, m) = low(&f, g[l], g[r], x > 0); if m < 0.0 { put(root(&f, g[l], t)); put(root(&f, t, g[r])); } else if m <= tol { put(t); } }
    // quãng nằm trong dung sai
    let mut k = 0; while k < n { if v[k].is_none() || sgn(k) != 0 { k += 1; continue; } let i = k; while k < n && v[k].is_some() && sgn(k) == 0 { k += 1; } let j = k - 1;
        let edge = |x: f64, y: f64| { let (mut s, mut t) = (x, y); for _ in 0..50 { let m = (s + t) / 2.0; if on(m) { s = m; } else { t = m; } } s };
        let (s, e) = (if i > 0 { edge(g[i], g[i - 1]) } else { g[0] }, if j + 1 < n { edge(g[j], g[j + 1]) } else { g[n - 1] });
        // ra khỏi quãng rồi cắt qua ngay trước điểm chia kế tiếp
        for (x, z) in [(s, i.wrapping_sub(1)), (e, j + 1)] { if z < n && v[z].is_some() { let y = x + (g[z] - x) * 1e-3; if (f(y) > 0.0) != (v[z].unwrap().0 > 0.0) && !on(y) { put(root(&f, y, g[z])); } } }
        // đỉnh của hai cạnh nằm trong quãng chia nó thành các khúc; khúc trùng thật thì cần cả hai đầu, chỉ tiếp xúc thì một điểm là đủ
        let inn = |t: f64| t >= s && t <= e; let mut c: Vec<f64> = [a.lo, a.hi].into_iter().filter(|&t| inn(t)).collect(); for q in [b.p, b.q] { let t = a.foot(q); if inn(t) && dist(a.at(t), q) <= tol { c.push(t); } }
        let same = |x: f64, y: f64| [0.3, 0.5, 0.7].iter().all(|u| f(y + (x - y) * u).abs() <= tol * 1e-2);
        // hai đường rời nhau từ từ: đầu khúc trùng là chỗ bắt đầu lệch, không phải chỗ vừa ra khỏi dung sai
        let tip = |x: f64, y: f64| { let (mut s, mut t) = (x, y); if f(t).abs() <= tol * 1e-2 { return t; } for _ in 0..50 { let m = (s + t) / 2.0; if f(m).abs() <= tol * 1e-2 { s = m; } else { t = m; } } s };
        if c.is_empty() { let m = (s + e) / 2.0; if same(s, e) && e > s { put(tip(m, s)); put(tip(m, e)); } else if (f(s) > 0.0) != (f(e) > 0.0) { put(root(&f, s, e)); } else { put(low(&f, s, e, f(s) > 0.0).0); } }
        else { c.sort_by(|x, y| cmp(*x, *y)); let (x, y) = (c[0], c[c.len() - 1]); if dist(a.at(s), a.at(x)) > tol * 4.0 && same(s, x) { put(tip(x, s)); } if dist(a.at(e), a.at(y)) > tol * 4.0 && same(e, y) { put(tip(y, e)); } }
    } o
}

/// Biên một vùng, chia thành các khúc đơn điệu theo y: (cạnh, tham số hai đầu, điểm hai đầu, hoành độ nhỏ nhất, lớn nhất)
struct Shape { bx: [f64; 4], run: Vec<(usize, f64, f64, P, P, f64, f64)> }
impl Shape {
    fn new(e: &[Edge], r: usize, grid: &[Vec<f64>]) -> Shape {
        let mut s = Shape { bx: NOBOX, run: vec![] };
        for (i, x) in e.iter().enumerate().filter(|(_, x)| x.reg == r) { let mut g = match &x.k { K::L => vec![0.0, 1.0], K::A { a0, w, .. } => { let mut v = vec![0.0, 1.0]; for k in -5..=5 { let t = (TAU / 4.0 + k as f64 * TAU / 2.0 - a0) / w; if t > 0.0 && t < 1.0 { v.push(t); } } v }
                K::C(c) => { let c = &x.cv[*c]; let mut v = grid[i].clone(); let f = |t: f64| c.d(t).y; for w in grid[i].windows(2) { if f(w[0]) * f(w[1]) < 0.0 { v.push(root(&f, w[0], w[1])); } } v } };
            g.sort_by(|a, b| cmp(*a, *b)); g.dedup(); for b in [[x.bx[0], x.bx[1]], [x.bx[2], x.bx[3]]] { grow(&mut s.bx, p(b[0], b[1])); }
            for w in g.windows(2) { let (a, b) = (x.at(w[0]), x.at(w[1])); let m = dist(a, b) + if x.curved() { 0.0 } else { x.b.abs() * dist(x.p, x.q) }; let m = if matches!(x.k, K::L) { 0.0 } else { m }; s.run.push((i, w[0], w[1], a, b, a.x.min(b.x) - m, a.x.max(b.x) + m)); } }
        s
    }
    fn has(&self, e: &[Edge], q: P) -> bool {
        if !has(&self.bx, q) { return false; } let mut odd = false;
        for &(i, s, t, a, b, x0, x1) in &self.run { if (a.y > q.y) == (b.y > q.y) || q.x >= x1 { continue; } if q.x < x0 { odd = !odd; continue; }
            let x = if let K::L = e[i].k { (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x } else { e[i].at(root(&|t| e[i].at(t).y - q.y, s, t)).x }; if q.x < x { odd = !odd; } }
        odd
    }
}
struct Piece { a: usize, b: usize, i: usize, s: f64, t: f64, own: Vec<(usize, bool)> }

/// op: 0 hợp, 1 giao, 2 trừ (`first` vùng đầu trừ các vùng sau). Xuất các vòng như rbool::solve, mỗi khúc của đường cong thật là một phần tử mang nhãn
pub fn solve(rg: &[Vec<Vec<Ed>>], cv: &[Cv], op: usize, first: usize, tol: f64) -> Option<Vec<Vec<(V, Tag)>>> {
    let tc = tol * 10.0; let mut e: Vec<Edge> = vec![]; let mut id = 0;
    for (r, ls) in rg.iter().enumerate() { for l in ls { for (i, x) in l.iter().enumerate() {
        let z = l[(i + 1) % l.len()].p; let mut g = Edge { k: K::L, p: x.p, q: z, b: x.b, reg: r, lo: 0.0, hi: 1.0, bx: NOBOX, cv };
        if x.cv.is_some() { g.k = K::C(id); g.b = 0.0; (g.lo, g.hi) = cv[id].dom(); g.bx = cv[id].boxed(); id += 1; }
        else { if dist(x.p, z) == 0.0 { continue; } if x.b.abs() > 1e-12 { let (c, r) = bulge_arc(x.p, z, x.b); g.k = K::A { c, r, a0: atan2(x.p.y - c.y, x.p.x - c.x), w: 4.0 * atan(x.b) }; for k in 0..=16 { let q = g.at(k as f64 / 16.0); grow(&mut g.bx, q); } let m = r * 0.02; g.bx = [g.bx[0] - m, g.bx[1] - m, g.bx[2] + m, g.bx[3] + m]; } else { g.b = 0.0; grow(&mut g.bx, x.p); grow(&mut g.bx, z); } }
        g.bx = [g.bx[0] - tc, g.bx[1] - tc, g.bx[2] + tc, g.bx[3] + tc]; e.push(g);
    } } }
    let grid: Vec<Vec<f64>> = e.iter().map(|x| if let K::C(c) = x.k { cv[c].grid() } else { vec![] }).collect();
    let mut cut: Vec<Vec<(f64, P)>> = vec![vec![]; e.len()]; let mut pts: Vec<P> = e.iter().map(|x| x.p).collect();
    // đường cong khép kín: thêm một điểm giữa để mỗi khúc có hai đầu khác nhau
    for x in &e { if x.curved() && dist(x.p, x.q) <= tc { pts.push(x.at((x.lo + x.hi) / 2.0)); } }
    // đặt điểm q lên cạnh i nếu nó nằm trên đó và chưa có điểm chia nào ở gần
    let set = |cut: &mut Vec<Vec<(f64, P)>>, i: usize, q: P| { let x = &e[i]; if !has(&x.bx, q) || dist(q, x.p) <= tol || dist(q, x.q) <= tol { return; }
        let t = if x.curved() { let t = x.foot(q); if dist(x.at(t), q) > tc || t <= x.lo || t >= x.hi { return; } t } else if let Some(t) = place(&x.e2(), q, tol) { t } else { return }; if cut[i].iter().all(|c| dist(c.1, q) > tol) { cut[i].push((t, q)); } };
    for &q in &pts { for i in 0..e.len() { set(&mut cut, i, q); } }
    let n0 = pts.len();
    for i in 0..e.len() { for j in 0..e.len() {
        if i == j || e[i].bx[0] > e[j].bx[2] || e[j].bx[0] > e[i].bx[2] || e[i].bx[1] > e[j].bx[3] || e[j].bx[1] > e[i].bx[3] { continue; }
        if e[i].curved() { for t in hits(&e[i], &grid[i], &e[j], tc) {
            // đã có điểm chia mà từ đó tới đây hai cạnh vẫn trùng nhau và không xa: cùng một chỗ tiếp xúc
            let q = e[i].at(t); let (l, far) = (e[i].hi - e[i].lo, dist(p(e[i].bx[0], e[i].bx[1]), p(e[i].bx[2], e[i].bx[3])) * 0.05);
            let old = cut[i].iter().map(|c| c.0).chain([e[i].lo, e[i].hi]).any(|s| { let d = dist(e[i].at(s), q); d <= tc || (s - t).abs() < l * 0.05 && d < far && [0.25, 0.5, 0.75].iter().all(|u| e[j].off(e[i].at(s + (t - s) * u)) <= tc) && (e[j].side(e[i].at((s + t) / 2.0)).abs() > tc * 1e-3 || d <= tc * 1e3) });
            if !old { pts.push(q); set(&mut cut, i, q); set(&mut cut, j, q); }
        } } else if i < j && !e[j].curved() { for q in meets(&e[i].e2(), &e[j].e2(), tol) { if e[i].off(q) <= tol && e[j].off(q) <= tol { pts.push(q); set(&mut cut, i, q); set(&mut cut, j, q); } } }
    } }
    for k in n0..pts.len() { for i in 0..e.len() { set(&mut cut, i, pts[k]); } }
    // chia cạnh, gom đầu mút thành nút
    let mut raw: Vec<(usize, f64, f64, P, P)> = vec![];
    for (i, x) in e.iter().enumerate() { let c = &mut cut[i]; c.sort_by(|a, b| cmp(a.0, b.0)); let (mut t, mut q) = (x.lo, x.p); for (u, z) in c.iter().copied().chain([(x.hi, x.q)]) { raw.push((i, t, u, q, z)); t = u; q = z; } }
    let pt: Vec<P> = pts.iter().copied().chain(raw.iter().flat_map(|x| [x.3, x.4])).collect(); let (id, xy) = nodes(&pt, tol * 2.0); let n0 = pts.len();
    // gộp khúc trùng
    let mut at: Vec<Vec<usize>> = vec![vec![]; pt.len()]; let mut pc: Vec<Piece> = vec![];
    for (k, &(i, s, t, _, _)) in raw.iter().enumerate() {
        let (a, b) = (id[n0 + 2 * k], id[n0 + 2 * k + 1]); if a == b { if dist(e[i].at((s + t) / 2.0), xy[a]) <= tc * 4.0 { continue; } return None; }
        let fw = a < b; let (a, b, s, t) = if fw { (a, b, s, t) } else { (b, a, t, s) }; let r = e[i].reg;
        let twin = at[a].iter().copied().find(|&j| { let y = &pc[j]; y.b == b && [0.25, 0.5, 0.75].iter().all(|u| { let q = e[i].at(s + (t - s) * u); let v = e[y.i].foot(q); v >= y.s.min(y.t) && v <= y.s.max(y.t) && dist(e[y.i].at(v), q) <= tc * 2.0 }) });
        if let Some(j) = twin { pc[j].own.push((r, fw)); if e[i].curved() && !e[pc[j].i].curved() { (pc[j].i, pc[j].s, pc[j].t) = (i, s, t); } } else { at[a].push(pc.len()); pc.push(Piece { a, b, i, s, t, own: vec![(r, fw)] }); }
    }
    // hai bên của từng khúc
    let shape: Vec<Shape> = (0..rg.len()).map(|r| Shape::new(&e, r, &grid)).collect(); let mut go: Vec<(usize, usize, usize, f64, f64)> = vec![]; let (mut lm, mut rm) = (vec![false; rg.len()], vec![false; rg.len()]);
    for x in &pc {
        let m = e[x.i].at((x.s + x.t) / 2.0); for r in 0..rg.len() { let (mut l, mut g, mut any) = (false, false, false); for &(k, fw) in &x.own { if k == r { any = true; if fw { l = true; } else { g = true; } } } if !any { l = shape[r].has(&e, m); g = l; } lm[r] = l; rm[r] = g; }
        match (test(op, first, &lm), test(op, first, &rm)) { (true, false) => go.push((x.a, x.b, x.i, x.s, x.t)), (false, true) => go.push((x.b, x.a, x.i, x.t, x.s)), _ => {} }
    }
    // hướng của các khúc quanh một nút: lấy chỗ chúng cắt một đường tròn nhỏ tâm ở nút, nên đúng cả khi tiếp xúc nhau
    let mut rad = vec![f64::MAX; pt.len()]; for g in &go { let h = dist(xy[g.0], xy[g.1]).min(dist(xy[g.0], e[g.2].at((g.3 + g.4) / 2.0))).min(dist(xy[g.1], e[g.2].at((g.3 + g.4) / 2.0))) * 0.2; for v in [g.0, g.1] { rad[v] = rad[v].min(h); } }
    let aim = |v: usize, i: usize, s: f64, t: f64| { let (mut a, mut b) = (s, (s + t) / 2.0); for _ in 0..50 { let m = (a + b) / 2.0; if dist(e[i].at(m), xy[v]) < rad[v] { a = m; } else { b = m; } } let q = e[i].at(b); (atan2(q.y - xy[v].y, q.x - xy[v].x), 0.0) };
    let back: Vec<(f64, f64)> = go.iter().map(|g| aim(g.1, g.2, g.4, g.3)).collect(); let dir: Vec<(f64, f64)> = go.iter().map(|g| aim(g.0, g.2, g.3, g.4)).collect(); let end: Vec<(usize, usize)> = go.iter().map(|g| (g.0, g.1)).collect();
    Some(trace(pt.len(), &end, &back, &dir, 1e-12)?.iter().map(|c| tidy(c.iter().map(|&k| { let (a, _, i, s, t) = go[k]; match &e[i].k { K::C(c) => ((xy[a], 0.0), Tag { id: c + 1, a: s, b: t }), K::A { w, .. } => ((xy[a], tan(w * (t - s) / 4.0)), Tag::default()), K::L => ((xy[a], 0.0), Tag::default()) } }).collect(), tol)).filter(|l| l.len() > 1).collect())
}
