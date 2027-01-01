//! Hợp, trừ, giao các vùng (UNION, SUBTRACT, INTERSECT). Cạnh là đoạn thẳng hoặc cung tròn, cung giữ nguyên là cung.
//! Cách làm: cắt mọi cạnh tại chỗ gặp nhau, gộp cạnh trùng, xét hai bên của từng cạnh thuộc những vùng nào, giữ cạnh có một bên trong một bên ngoài rồi nối thành vòng.
//! Vùng có cạnh elip, spline: arr.rs (dùng chung phần gom nút, nối vòng, bỏ đỉnh thừa ở đây).
use crate::geo::*;
use crate::reg::{leave, V};

type E2 = [V; 2];
/// Nhãn của một cạnh xấp xỉ: đường cong thật mang nó (0: không có), tham số ở hai đầu cạnh
#[derive(Clone, Copy, Default)]
pub struct Tag { pub id: usize, pub a: f64, pub b: f64 }
const FLAT: f64 = 1e-12;
fn arc(s: &E2) -> Option<(P, f64)> { if s[0].1.abs() > FLAT { Some(bulge_arc(s[0].0, s[1].0, s[0].1)) } else { None } }
fn ang(c: P, q: P) -> f64 { atan2(q.y - c.y, q.x - c.x) }
fn on_circle(c: P, r: f64, q: P) -> P { let l = dist(c, q); if l == 0.0 { q } else { p(c.x + (q.x - c.x) * r / l, c.y + (q.y - c.y) * r / l) } }
fn mid(s: &E2) -> P { let (a, b) = (s[0].0, s[1].0); let k = s[0].1 / 2.0; p((a.x + b.x) / 2.0 + (b.y - a.y) * k, (a.y + b.y) / 2.0 - (b.x - a.x) * k) }
/// Vị trí của q dọc theo cạnh (0…1) nếu q nằm trên cạnh, không tính hai đầu
pub fn place(s: &E2, q: P, tol: f64) -> Option<f64> {
    let (a, b) = (s[0].0, s[1].0); if dist(a, q) <= tol || dist(b, q) <= tol { return None; }
    let t = match arc(s) {
        None => { let d = sub(b, a); let l2 = dot(d, d); if cross(d, sub(q, a)).abs() > tol * l2.sqrt() { return None; } dot(sub(q, a), d) / l2 }
        Some((c, r)) => { if (dist(c, q) - r).abs() > tol { return None; } let w = 4.0 * atan(s[0].1.abs()); let g = ang(c, q) - ang(c, a); norm_ang(if s[0].1 > 0.0 { g } else { -g }) / w }
    };
    if t > 0.0 && t < 1.0 { Some(t) } else { None }
}
/// Giao điểm và tiếp điểm của hai đường thẳng / đường tròn mang hai cạnh
pub fn meets(a: &E2, b: &E2, tol: f64) -> Vec<P> {
    let lc = |s: &E2, (c, r): (P, f64)| { let d = sub(s[1].0, s[0].0); let l = hypot(d.x, d.y); let u = p(d.x / l, d.y / l); let w = sub(c, s[0].0); let (h, m) = (cross(u, w).abs(), dot(u, w)); if h > r + tol { return vec![]; } let k = if h > r - tol { 0.0 } else { ((r - h) * (r + h)).sqrt() };
        let at = |t: f64| p(s[0].0.x + u.x * t, s[0].0.y + u.y * t); if k == 0.0 { vec![at(m)] } else { vec![at(m - k), at(m + k)] } };
    match (arc(a), arc(b)) {
        (None, None) => line_line(a[0].0, a[1].0, b[0].0, b[1].0).map(|(t, _)| lerp(a[0].0, a[1].0, t)).into_iter().collect(),
        (None, Some(c)) => lc(a, c), (Some(c), None) => lc(b, c),
        (Some((c, r)), Some((d, s))) => {
            let l = dist(c, d); if l <= tol || l > r + s + tol || l < (r - s).abs() - tol { return vec![]; } let u = p((d.x - c.x) / l, (d.y - c.y) / l);
            if l > r + s - tol || l < (r - s).abs() + tol { let k = if l > r + s - tol || r > s { r } else { -r }; return vec![p(c.x + u.x * k, c.y + u.y * k)]; }
            let x = (l * l + (r - s) * (r + s)) / (2.0 * l); let h = ((r - x) * (r + x)).max(0.0).sqrt(); let m = p(c.x + u.x * x, c.y + u.y * x); vec![p(m.x - u.y * h, m.y + u.x * h), p(m.x + u.y * h, m.y - u.x * h)]
        }
    }
}
/// Các đoạn đơn điệu theo y của biên một vùng, để đếm số lần tia ngang cắt biên
struct Shape { box4: [f64; 4], runs: Vec<(P, P, Option<(P, f64, f64)>)> }
impl Shape {
    fn new(e: &[E2]) -> Shape {
        let mut s = Shape { box4: [f64::MAX, f64::MAX, f64::MIN, f64::MIN], runs: vec![] };
        for x in e { let (a, b) = (x[0].0, x[1].0); match arc(x) {
            None => s.runs.push((a, b, None)),
            Some((c, r)) => {
                let w = 4.0 * atan(x[0].1.abs()); let (f, g) = if x[0].1 > 0.0 { (a, b) } else { (b, a) }; let a0 = ang(c, f);
                let mut cut: Vec<(f64, P)> = [(TAU / 4.0, 1.0), (-TAU / 4.0, -1.0)].iter().map(|&(t, k)| (norm_ang(t - a0), p(c.x, c.y + k * r))).filter(|q| q.0 > 0.0 && q.0 < w).collect(); cut.sort_by(|x, y| cmp(x.0, y.0)); cut.push((w, g));
                let (mut t, mut q) = (0.0, f); for (u, z) in cut { s.runs.push((q, z, Some((c, r, if cos(a0 + (t + u) / 2.0) < 0.0 { -1.0 } else { 1.0 })))); t = u; q = z; }
                for k in [p(c.x - r, c.y - r), p(c.x + r, c.y + r)] { s.grow(k); }
            } } s.grow(a); s.grow(b); }
        s
    }
    fn grow(&mut self, q: P) { let b = &mut self.box4; *b = [b[0].min(q.x), b[1].min(q.y), b[2].max(q.x), b[3].max(q.y)]; }
    fn has(&self, q: P) -> bool {
        let b = &self.box4; if q.x < b[0] || q.x > b[2] || q.y < b[1] || q.y > b[3] { return false; }
        let mut odd = false; for (a, b, c) in &self.runs { if (a.y > q.y) == (b.y > q.y) { continue; }
            let x = match c { None => (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x, Some((c, r, k)) => c.x + k * ((r - (q.y - c.y)) * (r + (q.y - c.y))).max(0.0).sqrt() }; if q.x < x { odd = !odd; } }
        odd
    }
}
fn root(u: &mut [usize], mut a: usize) -> usize { while u[a] != a { u[a] = u[u[a]]; a = u[a]; } a }
/// Gom các điểm cách nhau trong dung sai → số nút của từng điểm, toạ độ nút (điểm có trước)
pub fn nodes(pt: &[P], tol: f64) -> (Vec<usize>, Vec<P>) {
    let mut o: Vec<usize> = (0..pt.len()).collect(); o.sort_by(|&a, &b| cmp(pt[a].x, pt[b].x)); let mut u: Vec<usize> = (0..pt.len()).collect();
    for i in 0..o.len() { for j in i + 1..o.len() { let (a, b) = (pt[o[i]], pt[o[j]]); if b.x - a.x > tol { break; } if (a.y - b.y).abs() <= tol { let (x, y) = (root(&mut u, o[i]), root(&mut u, o[j])); let (x, y) = (x.min(y), x.max(y)); u[y] = x; } } }
    let id = (0..pt.len()).map(|i| root(&mut u, i)).collect(); (id, pt.to_vec())
}
/// Một bên của cạnh có thuộc vùng kết quả không (m: bên đó nằm trong từng vùng)
pub fn test(op: usize, first: usize, m: &[bool]) -> bool { match op { 0 => m.iter().any(|&x| x), 1 => m.iter().all(|&x| x), _ => m[..first].iter().any(|&x| x) && !m[first..].iter().any(|&x| x) } }
struct Piece { a: usize, b: usize, e: E2, t: Tag, own: Vec<(usize, bool)> }

/// Vùng: các vòng có hướng. op: 0 hợp, 1 giao, 2 trừ (`first` vùng đầu trừ các vùng sau)
pub fn solve(rg: &[Vec<Vec<(V, Tag)>>], op: usize, first: usize, tol: f64) -> Option<Vec<Vec<(V, Tag)>>> {
    let mut e: Vec<(E2, usize, [f64; 4], Tag)> = vec![]; let mut shape = vec![];
    for (r, ls) in rg.iter().enumerate() {
        let s: Vec<(E2, Tag)> = ls.iter().flat_map(|l| (0..l.len()).map(move |i| ([l[i].0, l[(i + 1) % l.len()].0], l[i].1))).filter(|(s, _)| dist(s[0].0, s[1].0) > 0.0).collect(); shape.push(Shape::new(&s.iter().map(|s| s.0).collect::<Vec<_>>()));
        for (s, t) in s { let b = Shape::new(&[s]).box4; e.push((s, r, [b[0] - tol, b[1] - tol, b[2] + tol, b[3] + tol], t)); }
    }
    // điểm cắt của từng cạnh
    let mut o: Vec<usize> = (0..e.len()).collect(); o.sort_by(|&a, &b| cmp(e[a].2[0], e[b].2[0])); let mut cut: Vec<Vec<(f64, P)>> = vec![vec![]; e.len()];
    for i in 0..o.len() { for j in i + 1..o.len() {
        let (x, y) = (o[i], o[j]); let (a, b) = (&e[x], &e[y]); if b.2[0] > a.2[2] { break; } if b.2[1] > a.2[3] || a.2[1] > b.2[3] { continue; }
        for q in [b.0[0].0, b.0[1].0] { if let Some(t) = place(&a.0, q, tol) { cut[x].push((t, q)); } } for q in [a.0[0].0, a.0[1].0] { if let Some(t) = place(&b.0, q, tol) { cut[y].push((t, q)); } }
        for q in meets(&a.0, &b.0, tol) {
            let (s, t) = (place(&a.0, q, tol), place(&b.0, q, tol)); let end = |k: &E2| dist(k[0].0, q) <= tol || dist(k[1].0, q) <= tol;
            if (s.is_some() || end(&a.0)) && (t.is_some() || end(&b.0)) { if let Some(s) = s { cut[x].push((s, q)); } if let Some(t) = t { cut[y].push((t, q)); } }
        }
    } }
    // chia cạnh, gom đầu mút thành nút
    let mut raw: Vec<(E2, usize, Tag)> = vec![];
    for (i, (s, r, _, g)) in e.iter().enumerate() {
        let c = &mut cut[i]; c.sort_by(|a, b| cmp(a.0, b.0)); let w = 4.0 * atan(s[0].1.abs()); let ca = arc(s); let (mut t, mut q) = (0.0, s[0].0);
        for (u, z) in c.iter().copied().chain([(1.0, s[1].0)]) { let z = match ca { Some((c, r)) if u < 1.0 => on_circle(c, r, z), _ => z }; if dist(q, z) <= tol && (u - t) * w < 3.0 { continue; } raw.push(([(q, if ca.is_some() { sign(s[0].1) * tan((u - t) * w / 4.0) } else { 0.0 }), (z, 0.0)], *r, Tag { id: g.id, a: g.a + (g.b - g.a) * t, b: if u < 1.0 { g.a + (g.b - g.a) * u } else { g.b } })); t = u; q = z; }
    }
    let pt: Vec<P> = e.iter().map(|x| x.0[0].0).chain(raw.iter().flat_map(|x| [x.0[0].0, x.0[1].0])).collect(); let (id, xy) = nodes(&pt, tol * 2.0); let n0 = e.len();
    // gộp cạnh trùng
    let mut at: Vec<Vec<usize>> = vec![vec![]; pt.len()]; let mut pc: Vec<Piece> = vec![];
    for (i, (s, r, g)) in raw.iter().enumerate() {
        let (a, b) = (id[n0 + 2 * i], id[n0 + 2 * i + 1]); if a == b { continue; } let fw = a < b; let (a, b, k) = if fw { (a, b, s[0].1) } else { (b, a, -s[0].1) }; let x: E2 = [(xy[a], k), (xy[b], 0.0)]; let t = if fw { *g } else { Tag { id: g.id, a: g.b, b: g.a } }; let m = mid(&x);
        if let Some(&j) = at[a].iter().find(|&&j| pc[j].b == b && dist(mid(&pc[j].e), m) <= tol * 8.0) { pc[j].own.push((*r, fw)); if pc[j].t.id == 0 { pc[j].t = t; } } else { at[a].push(pc.len()); pc.push(Piece { a, b, e: x, t, own: vec![(*r, fw)] }); }
    }
    // hai bên của từng cạnh
    let test = |m: &[bool]| test(op, first, m);
    let mut go: Vec<(usize, usize, E2, Tag)> = vec![]; let (mut lm, mut rm) = (vec![false; rg.len()], vec![false; rg.len()]);
    for x in &pc {
        let m = mid(&x.e); for r in 0..rg.len() { let (mut l, mut g, mut any) = (false, false, false); for &(k, fw) in &x.own { if k == r { any = true; if fw { l = true; } else { g = true; } } } if !any { l = shape[r].has(m); g = l; } lm[r] = l; rm[r] = g; }
        match (test(&lm), test(&rm)) { (true, false) => go.push((x.a, x.b, x.e, x.t)), (false, true) => go.push((x.b, x.a, [(x.e[1].0, -x.e[0].1), (x.e[0].0, 0.0)], Tag { id: x.t.id, a: x.t.b, b: x.t.a })), _ => {} }
    }
    let back: Vec<(f64, f64)> = go.iter().map(|g| leave((g.2[1].0, -g.2[0].1), g.2[0].0)).collect(); let dir: Vec<(f64, f64)> = go.iter().map(|g| leave(g.2[0], g.2[1].0)).collect(); let end: Vec<(usize, usize)> = go.iter().map(|g| (g.0, g.1)).collect(); let res = trace(pt.len(), &end, &back, &dir, 1e-6)?;
    Some(res.iter().map(|c| tidy(c.iter().map(|&k| (go[k].2[0], go[k].3)).collect(), tol)).filter(|l| l.len() > 1 && { let (a, s) = crate::reg::area(&l.iter().map(|v| v.0).collect::<Vec<_>>()); a.abs() > tol * s }).collect())
}
/// Nối các cạnh có hướng (nút đầu, nút cuối) thành vòng: tại mỗi nút rẽ trái gắt nhất; đi qua một nút hai lần thì tách vòng. back, dir: (góc, độ cong) lúc đi ngược từ nút cuối, lúc rời nút đầu; góc lệch dưới eps thì xét độ cong
pub fn trace(nodes: usize, go: &[(usize, usize)], back: &[(f64, f64)], dir: &[(f64, f64)], eps: f64) -> Option<Vec<Vec<usize>>> {
    let mut out: Vec<Vec<usize>> = vec![vec![]; nodes]; let mut deg = vec![0i64; nodes]; for (i, g) in go.iter().enumerate() { out[g.0].push(i); deg[g.0] += 1; deg[g.1] -= 1; } if deg.iter().any(|&d| d != 0) { return None; }
    let mut used = vec![false; go.len()]; let mut res = vec![]; let mut pos = vec![usize::MAX; nodes];
    for s in 0..go.len() {
        if used[s] { continue; } let mut path: Vec<usize> = vec![]; let mut i = s;
        loop {
            used[i] = true; pos[go[i].0] = path.len(); path.push(i); let v = go[i].1;
            if pos[v] != usize::MAX { let c = path.split_off(pos[v]); for &k in &c { pos[go[k].0] = usize::MAX; } res.push(c); }
            if path.is_empty() { break; }
            // nhánh kế tiếp theo chiều kim đồng hồ tính từ nhánh vừa đi tới
            let t = back[i]; let key = |k: usize| { let mut a = norm_ang(t.0 - dir[k].0); if a < eps || a > TAU - eps { a = if dir[k].1 < t.1 { 0.0 } else { TAU }; } a };
            i = out[v].iter().copied().filter(|&k| !used[k]).min_by(|&a, &b| cmp(key(a), key(b)))?;
        }
    }
    Some(res)
}
/// Bỏ đỉnh thừa giữa hai đoạn thẳng hàng, hai cung liền của cùng một đường tròn (mỗi cung không quá nửa vòng)
pub fn tidy(mut l: Vec<(V, Tag)>, tol: f64) -> Vec<(V, Tag)> {
    let t = tol * 0.1; let mut i = 0; let mut left = l.len();
    while left > 0 && l.len() > 2 {
        let n = l.len(); let (h, k) = ((i + n - 1) % n, (i + 1) % n); let (a, q, b) = (l[h].0, l[i].0, l[k].0); let d = sub(b.0, a.0); let c = hypot(d.x, d.y);
        let join = if c <= tol || l[h].1.id + l[i].1.id > 0 { None } else if a.1.abs() <= FLAT && q.1.abs() <= FLAT { if cross(d, sub(q.0, a.0)).abs() <= t * c && dot(sub(q.0, a.0), d) > 0.0 && dot(sub(b.0, q.0), d) > 0.0 { Some(0.0) } else { None } }
            else if a.1 * q.1 > 0.0 && a.1.abs() > FLAT && q.1.abs() > FLAT { let w = atan(a.1) + atan(q.1); let b2 = tan(w); if w.abs() > TAU / 8.0 + 1e-9 { None } else { let (o, r) = bulge_arc(a.0, b.0, b2); let (r1, r2) = (bulge_arc(a.0, q.0, a.1).1, bulge_arc(q.0, b.0, q.1).1); if (dist(o, q.0) - r).abs() <= t && (r1 - r).abs() <= 1e-5 * r && (r2 - r).abs() <= 1e-5 * r { Some(b2) } else { None } } } else { None };
        if let Some(b) = join { l[h].0 .1 = b; l.remove(i); i = if i == 0 { 0 } else { i - 1 }; left = l.len().min(left + 1); } else { i = k; left -= 1; } if i >= l.len() { i = 0; }
    }
    l
}
