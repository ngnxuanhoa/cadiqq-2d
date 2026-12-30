//! FILLET / CHAMFER trên cạnh đa tuyến, thẳng hoặc cong (trước đây plCorner, setEdgeEnd ở js/commands.js, chỉ nhận cạnh thẳng).
//! Hai cạnh luôn được định hướng đi vào góc; cung bo rẽ trái (sg = 1) hay phải (-1) thì tâm nằm trên hai đường song song cách R về phía đó,
//! nên chỗ nối luôn trơn. Cách chọn nghiệm và cách nối theo số liệu đo từ AutoCAD 2027.
use crate::geo::*;
use crate::spl::Rd;
use std::f64::consts::PI;

/// Đỉnh: vị trí, độ khum và bề rộng của cạnh đi ra, chỗ của nó trên đa tuyến gốc (số nguyên: đỉnh cũ, lẻ: giữa cạnh, -1: của đối tượng kia)
#[derive(Clone, Copy)]
struct V { q: P, b: f64, s: f64, w: f64, at: f64 }
fn rev(v: &[V]) -> Vec<V> { let n = v.len(); (0..n).map(|i| { let q = v[n - 1 - i]; if i + 1 == n { V { b: 0.0, s: 0.0, w: 0.0, ..q } } else { let e = v[n - 2 - i]; V { b: -e.b, s: e.w, w: e.s, ..q } } }).collect() }

/// Cạnh có hướng, tham số là độ dài t ∈ [0, l]; t > l: phần kéo dài. r = 0: đoạn thẳng
#[derive(Clone, Copy)]
struct Ed { a: P, u: P, l: f64, c: P, r: f64, a0: f64, sg: f64 }
impl Ed {
    fn new(a: P, z: P, b: f64) -> Option<Ed> {
        let l = dist(a, z); if !(l > 1e-12) { return None; } let u = p((z.x - a.x) / l, (z.y - a.y) / l); if !(b.abs() > 1e-9) { return Some(Ed { a, u, l, c: a, r: 0.0, a0: 0.0, sg: 0.0 }); }
        let (c, r) = bulge_arc(a, z, b); Some(Ed { a, u, l: 4.0 * atan(b.abs()) * r, c, r, a0: atan2(a.y - c.y, a.x - c.x), sg: sign(b) })
    }
    fn of(v: &[V], k: usize) -> Option<Ed> { Ed::new(v[k].q, v[k + 1].q, v[k].b) }
    fn pt(&self, t: f64) -> P { if self.r == 0.0 { p(self.a.x + self.u.x * t, self.a.y + self.u.y * t) } else { let g = self.a0 + self.sg * t / self.r; p(self.c.x + cos(g) * self.r, self.c.y + sin(g) * self.r) } }
    /// Hướng đi tại t
    fn d(&self, t: f64) -> P { if self.r == 0.0 { self.u } else { let g = self.a0 + self.sg * t / self.r; p(-sin(g) * self.sg, cos(g) * self.sg) } }
    /// Độ khum của phần dài t kể từ đầu cạnh
    fn part(&self, t: f64) -> f64 { if self.r == 0.0 { 0.0 } else { self.sg * tan(t / self.r / 4.0) } }
    /// Đường song song cách h về bên trái: bán kính có dấu
    fn rho(&self, h: f64) -> f64 { self.r - self.sg * h }
    fn org(&self, h: f64) -> P { p(self.a.x - self.u.y * h, self.a.y + self.u.x * h) }
    /// Tham số của chân đường vuông góc hạ từ tâm c nằm trên đường song song
    fn foot(&self, c: P, h: f64) -> f64 {
        if self.r == 0.0 { return dot(sub(c, self.a), self.u); } let mut g = atan2(c.y - self.c.y, c.x - self.c.x); if self.rho(h) < 0.0 { g += PI; }
        let g = norm_ang(self.sg * (g - self.a0)); if g > TAU - 1e-9 { 0.0 } else { g * self.r }
    }
    /// Tham số trên cạnh gần q nhất
    fn near(&self, q: P) -> f64 { let t = self.foot(q, 0.0); if self.r == 0.0 { t.max(0.0).min(self.l) } else if t <= self.l { t } else if t - self.l < TAU * self.r - t { self.l } else { 0.0 } }
}
/// Giao của hai đường song song (h1, h2: khoảng cách về bên trái)
fn meet(a: &Ed, h1: f64, b: &Ed, h2: f64) -> Vec<P> {
    let line = |e: &Ed, h: f64, c: P, r: f64| -> Vec<P> { let o = e.org(h); let d = sub(c, o); let (t, n) = (dot(d, e.u), cross(e.u, d)); let q = r * r - n * n; if q < -1e-12 * r * r { return vec![]; } let s = q.max(0.0).sqrt(); [t - s, t + s].iter().map(|t| p(o.x + e.u.x * t, o.y + e.u.y * t)).collect() };
    match (a.r == 0.0, b.r == 0.0) {
        (true, true) => { let (o, z) = (a.org(h1), b.org(h2)); let den = cross(a.u, b.u); if den.abs() < 1e-12 { return vec![]; } let t = cross(sub(z, o), b.u) / den; vec![p(o.x + a.u.x * t, o.y + a.u.y * t)] }
        (true, false) => line(a, h1, b.c, b.rho(h2).abs()), (false, true) => line(b, h2, a.c, a.rho(h1).abs()),
        _ => {
            let (r, s) = (a.rho(h1).abs(), b.rho(h2).abs()); let d = sub(b.c, a.c); let l = hypot(d.x, d.y); if !(l > 1e-12 * (r + s)) { return vec![]; }
            let x = (l * l + r * r - s * s) / (2.0 * l); let q = r * r - x * x; if q < -1e-12 * r * r { return vec![]; } let y = q.max(0.0).sqrt(); let u = p(d.x / l, d.y / l); [y, -y].iter().map(|y| p(a.c.x + u.x * x - u.y * y, a.c.y + u.y * x + u.x * y)).collect()
        }
    }
}
/// Một cách bo: T1, T2 (tham số trên hai cạnh, đều đi vào góc), độ khum của cung bo đi từ T1 sang T2, góc quét
#[derive(Clone, Copy)]
struct So { t1: f64, t2: f64, b: f64, sw: f64 }
fn solve(a: &Ed, b: &Ed, r: f64, sgs: &[f64]) -> Vec<So> {
    let mut o = Vec::new(); if r <= 1e-12 { for c in meet(a, 0.0, b, 0.0) { o.push(So { t1: a.foot(c, 0.0), t2: b.foot(c, 0.0), b: 0.0, sw: 0.0 }); } return o; }
    for &g in sgs { let h = g * r; for c in meet(a, h, b, -h) {
        let (t1, t2) = (a.foot(c, h), b.foot(c, -h)); let (u, v) = (sub(a.pt(t1), c), sub(b.pt(t2), c)); let sw = norm_ang(g * (atan2(v.y, v.x) - atan2(u.y, u.x))); if sw > 1e-9 && sw < TAU - 1e-9 { o.push(So { t1, t2, b: g * tan(sw / 4.0), sw }); }
    } } o
}

/// Lệnh: bo (r) hoặc vát (d1 cạnh chọn trước, d2 cạnh chọn sau)
#[derive(Clone, Copy)]
struct Op { ch: bool, r: f64, d1: f64, d2: f64 }
#[derive(Clone, Copy, PartialEq)]
pub enum No { Same = 1, Apart, Smooth, Big, Long, Zero, End, Bad, Cross }
use No::*;
impl Op {
    fn back(&self, s: So, swap: bool) -> So { if !self.ch { return s; } let (x, y) = if swap { (self.d2, self.d1) } else { (self.d1, self.d2) }; So { t1: s.t1 - x, t2: s.t2 - y, ..s } }
    fn zero(&self) -> bool { if self.ch { self.d1 <= 1e-12 && self.d2 <= 1e-12 } else { self.r <= 1e-12 } }
    fn rad(&self) -> f64 { if self.ch { 0.0 } else { self.r } }
}
/// Góc tại đỉnh k giữa hai cạnh kề nhau. swap: cạnh sau được chọn trước
fn corner(v: &mut Vec<V>, closed: bool, k: usize, op: Op, swap: bool) -> Result<(), No> {
    let n = v.len(); if !closed && (k == 0 || k + 1 >= n) { return Err(End); } let (i, j) = ((k + n - 1) % n, (k + 1) % n); let (x, y, z) = (v[i], v[k], v[j]);
    let (a, b) = (Ed::new(x.q, y.q, x.b).ok_or(Bad)?, Ed::new(z.q, y.q, -y.b).ok_or(Bad)?); let (u, w) = (a.d(a.l), b.d(b.l)); let turn = cross(w, u); // hướng ra khỏi góc ở cạnh sau là -w
    let tol = 1e-9; if turn.abs() < 1e-9 && dot(u, w) < 0.0 { return Err(Smooth); } if op.zero() { return Err(Zero); }
    let s = if op.ch { op.back(So { t1: a.l, t2: b.l, b: 0.0, sw: 0.0 }, swap) } else {
        let g = if turn.abs() < 1e-9 { &[1.0, -1.0][..] } else if turn > 0.0 { &[1.0][..] } else { &[-1.0][..] };
        let sc = |s: &So| (a.l - s.t1) + (b.l - s.t2) + if s.sw > PI + 1e-9 { 4.0 * op.r } else { 0.0 };
        solve(&a, &b, op.r, g).into_iter().filter(|s| s.t1 >= -tol && s.t2 >= -tol && s.t1 <= a.l + tol && s.t2 <= b.l + tol).min_by(|p, q| cmp(sc(p), sc(q))).ok_or(Big)?
    };
    if s.t1 < -tol || s.t2 < -tol { return Err(if op.ch { Long } else { Big }); } let mut nv = Vec::new();
    if s.t1 > tol { v[i].b = a.part(s.t1); nv.push(V { q: a.pt(s.t1), b: s.b, s: x.w, w: y.s, at: i as f64 + (s.t1 / a.l).min(1.0) }); } else { let e = &mut v[i]; e.b = s.b; e.s = x.w; e.w = y.s; } // hết cạnh trước: cung bo đi từ chính đỉnh đó
    if s.t2 > tol { nv.push(V { q: b.pt(s.t2), b: -b.part(s.t2), s: y.s, w: y.w, at: k as f64 + 1.0 - (s.t2 / b.l).min(1.0) }); }
    if k == 0 && s.t1 > tol { v.push(nv.remove(0)); } // đỉnh đầu của đa tuyến kín: vẫn bắt đầu ở cạnh sau, như AutoCAD
    v.splice(k..=k, nv); Ok(())
}
/// Hai cạnh i, i + 2 cách nhau một cạnh: bỏ cạnh ở giữa, kéo dài hoặc cắt hai cạnh tới cung bo (đoạn vát)
fn bridge(v: &mut Vec<V>, i: usize, op: Op, swap: bool) -> Result<(), No> {
    let n = v.len(); let m = |k: usize| (i + k) % n; let (x, y, z, e) = (v[i], v[m(1)], v[m(2)], v[m(3)]); let (a, b) = (Ed::new(x.q, y.q, x.b).ok_or(Bad)?, Ed::new(e.q, z.q, -z.b).ok_or(Bad)?);
    let sc = |s: &So| (s.t1 - a.l).abs() + (s.t2 - b.l).abs() + if s.sw > PI + 1e-9 { 4.0 * op.r } else { 0.0 }; let s = solve(&a, &b, op.rad(), &[1.0, -1.0]).into_iter().filter(|s| s.t1 > 1e-9 && s.t2 > 1e-9 && s.sw < PI + 1e-9).min_by(|p, q| cmp(sc(p), sc(q))).ok_or(Cross)?;
    let s = op.back(s, swap); if !(s.t1 > 1e-9 && s.t2 > 1e-9) { return Err(Long); } let (f, g) = ((s.t1 / a.l).min(1.0), (s.t2 / b.l).min(1.0));
    let (p1, p2) = (V { q: a.pt(s.t1), b: s.b, s: x.w, w: z.s, at: i as f64 + f }, V { q: b.pt(s.t2), b: -b.part(s.t2), at: m(2) as f64 + 1.0 - g, ..z }); v[i].b = a.part(s.t1);
    let one = dist(p1.q, p2.q) <= 1e-9; v[m(1)] = if one { p2 } else { p1 }; if one { v.remove(m(2)); } else { v[m(2)] = p2; } Ok(())
}
/// Mọi góc của đa tuyến. Bo: cung nối trơn giữa hai cạnh thẳng (góc đã bo trước đó) được thay bằng cung mới
fn all(v: &mut Vec<V>, closed: bool, op: Op) -> usize {
    let mut k = 0; if !op.ch { let mut i = 0; while i < v.len() {
        let n = v.len(); let m = |k: usize| v[(i + k) % n]; if n < 4 || (!closed && i + 3 >= n) { break; } let (x, y, z, e) = (m(0), m(1), m(2), m(3));
        let old = y.b.abs() > 1e-9 && y.b.abs() < 1.0 - 1e-6 && x.b.abs() <= 1e-9 && z.b.abs() <= 1e-9 && match (Ed::new(x.q, y.q, 0.0), Ed::new(y.q, z.q, y.b), Ed::new(z.q, e.q, 0.0)) { (Some(a), Some(c), Some(b)) => { let s = |u: P, w: P| cross(u, w).abs() < 1e-6 && dot(u, w) > 0.0; s(a.u, c.d(0.0)) && s(c.d(c.l), b.u) } _ => false };
        if old && bridge(v, i, op, false).is_ok() { k += 1; } i += 1;
    } }
    for i in (0..v.len()).rev() { if i < v.len() && corner(v, closed, i, op, false).is_ok() { k += 1; } } k
}
/// Hai cạnh i, j của cùng một đa tuyến
fn same(v: &mut Vec<V>, closed: bool, i: usize, j: usize, qa: P, qb: P, op: Op) -> Result<(), No> {
    if i == j { return Err(Same); } let n = v.len(); let next = |a: usize, d: usize| if closed { (a + d) % n } else { a + d }; let dv = |k: usize| dist(v[k].q, qa) + dist(v[k].q, qb);
    let mut c: Vec<(usize, bool)> = Vec::new(); if next(i, 1) == j { c.push((j, false)); } if next(j, 1) == i { c.push((i, true)); } // đa tuyến kín hai cạnh: đỉnh gần chỗ chọn hơn
    if let Some(&(k, w)) = c.iter().min_by(|a, b| cmp(dv(a.0), dv(b.0))) { return corner(v, closed, k, op, w); }
    let mut c: Vec<(usize, bool)> = Vec::new(); if next(i, 2) == j { c.push((i, false)); } if next(j, 2) == i { c.push((j, true)); } c.sort_by(|a, b| cmp(dv((a.0 + 1) % n) + dv((a.0 + 2) % n), dv((b.0 + 1) % n) + dv((b.0 + 2) % n)));
    let mut e = Apart; for (k, w) in c { match bridge(v, k, op, w) { Ok(()) => return Ok(()), Err(x) => e = x } } Err(e)
}

/// Một đường trong phép bo giữa hai đối tượng: đa tuyến kín thì đã thêm đỉnh cuối trùng đỉnh đầu
struct Ch { v: Vec<V>, closed: bool, seg: usize, q: P, pl: bool }
struct Hit { sc: f64, ra: bool, rb: bool, i: usize, j: usize, s: So }
/// Nối hai đối tượng thành một đa tuyến: giữ phía có điểm chọn của mỗi đường, phần còn lại bỏ
fn join(a: &Ch, b: &Ch, op: Op) -> Result<(Vec<V>, bool), No> {
    let (da, db) = ([a.v.clone(), rev(&a.v)], [b.v.clone(), rev(&b.v)]); let last = |c: &Ch, i: usize| !c.closed && i + 2 == c.v.len(); let idx = |c: &Ch, r: bool, k: usize| if r { c.v.len() - 2 - k } else { k };
    let pair = |best: &mut Option<Hit>, ra: bool, rb: bool, i: usize, j: usize, ext: bool| -> Option<()> {
        let (va, vb) = (&da[ra as usize], &db[rb as usize]); let (ea, eb) = (Ed::of(va, i)?, Ed::of(vb, j)?); let tol = 1e-9 * (ea.l + eb.l); let x = solve(&ea, &eb, 0.0, &[]);
        let ok = |c: &Ch, r: bool, i: usize, e: &Ed, t: f64, tx: Option<f64>| t > tol && (t <= e.l + tol || (ext && last(c, i))) && { let k = idx(c, r, c.seg); i > k || (i == k && e.near(c.q) <= tx.unwrap_or(t).max(t) + tol) };
        for s in solve(&ea, &eb, op.rad(), &[1.0, -1.0]) {
            let near = |f: fn(&So) -> f64, t: f64| x.iter().map(f).filter(|&z| z >= t - tol).min_by(|p, q| cmp(*p, *q)); // chỗ hai đường cắt nhau: điểm chọn nằm giữa cung bo và góc vẫn thuộc phía này
            if !ok(a, ra, i, &ea, s.t1, near(|s| s.t1, s.t1)) || !ok(b, rb, j, &eb, s.t2, near(|s| s.t2, s.t2)) { continue; }
            let sc = dist(ea.pt(s.t1), a.q) + dist(eb.pt(s.t2), b.q) + if s.sw > PI + 1e-9 { 4.0 * op.r } else { 0.0 }; if best.as_ref().is_none_or(|b| sc < b.sc) { *best = Some(Hit { sc, ra, rb, i, j, s }); }
        } Some(())
    };
    let mut best = None; for st in 0..3 { // hai cạnh đã chọn; rồi cho kéo dài ở đầu hở; rồi cạnh khác của đa tuyến nằm sau điểm chọn
        for (ra, rb) in [(false, false), (false, true), (true, false), (true, true)] {
            let (i, j) = (idx(a, ra, a.seg), idx(b, rb, b.seg)); if st < 2 { pair(&mut best, ra, rb, i, j, st == 1); continue; }
            for k in i + 1..a.v.len() - 1 { pair(&mut best, ra, rb, k, j, true); } for k in j + 1..b.v.len() - 1 { pair(&mut best, ra, rb, i, k, true); }
        } if best.is_some() { break; }
    }
    let Hit { ra, rb, i, j, s, .. } = best.ok_or(Cross)?; let (mut x, mut y) = (da[ra as usize].clone(), db[rb as usize].clone()); let (ea, eb) = (Ed::of(&x, i).ok_or(Bad)?, Ed::of(&y, j).ok_or(Bad)?); let s = op.back(s, false); if !(s.t1 > 1e-9 && s.t2 > 1e-9) { return Err(Long); }
    let trim = |v: &mut Vec<V>, k: usize, e: &Ed, t: f64| { let f = (t / e.l).min(1.0); let (p0, p1) = (v[k], v[k + 1]); v[k].b = e.part(t); v[k].w = p0.s + (p0.w - p0.s) * f; let w = v[k].w; v.truncate(k + 1); v.push(V { q: e.pt(t), b: 0.0, s: 0.0, w: 0.0, at: if p0.at < 0.0 { -1.0 } else { p0.at + (p1.at - p0.at) * f } }); w };
    let (mut wa, mut wb) = (trim(&mut x, i, &ea, s.t1), trim(&mut y, j, &eb, s.t2)); if !a.pl { wa = wb; for q in &mut x { q.s = wb; q.w = wb; } } if !b.pl { wb = wa; for q in &mut y { q.s = wa; q.w = wa; } } // đoạn thẳng, cung: theo bề rộng tại chỗ nối
    let y = rev(&y); if let Some(t) = x.last_mut() { t.b = s.b; t.s = wa; t.w = wb; } if dist(x[x.len() - 1].q, y[0].q) <= 1e-9 { x.pop(); } x.extend(y); if let Some(t) = x.last_mut() { t.s = 0.0; t.w = 0.0; }
    Ok(if if a.pl { ra } else { !rb } { (rev(&x), a.pl) } else { (x, a.pl) }) // giữ chiều của đa tuyến (chọn trước)
}

fn read(r: &mut Rd) -> Option<Vec<V>> { Some(r.l(5)?.chunks_exact(5).enumerate().map(|(i, q)| V { q: p(q[0], q[1]), b: q[2], s: q[3], w: q[4], at: i as f64 }).collect()) }
/// Vào: việc, vát?, R, d1, d2, rồi: 1 mọi góc (kín, đỉnh…) | 2 hai cạnh cùng đa tuyến (kín, i, j, qa, qb, đỉnh…) | 3 hai đối tượng, 2 × (đa tuyến?, kín, cạnh, q, đỉnh…). Đỉnh: số đỉnh, (x, y, b, rộng đầu, cuối)…
/// Ra: 1, số góc, kín, đa tuyến thứ nhất giữ lại?, (gốc, x, y, b, rộng đầu, cuối)… hoặc 0, mã lỗi (No)
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if go(inp, out).is_none() { out.clear(); out.extend([0.0, Bad as i32 as f64]); } }
fn go(inp: &[f64], out: &mut Vec<f64>) -> Option<()> {
    let mut r = Rd(inp, 0); let r = &mut r; let k = r.n()? as u8; let op = Op { ch: r.n()? != 0.0, r: r.n()?, d1: r.n()?, d2: r.n()? };
    let (n, closed, pa, v) = match k {
        1 => { let c = r.n()? != 0.0; let mut v = read(r)?; if v.len() < 2 { return None; } (all(&mut v, c, op), c, true, v) }
        2 => { let c = r.n()? != 0.0; let (i, j, qa, qb) = (r.n()? as usize, r.n()? as usize, r.p()?, r.p()?); let mut v = read(r)?; let m = v.len(); if m < 2 || i.max(j) >= if c { m } else { m - 1 } { return None; } if let Err(e) = same(&mut v, c, i, j, qa, qb, op) { out.extend([0.0, e as i32 as f64]); return Some(()); } (1, c, true, v) }
        3 => {
            let mut ch = || -> Option<Ch> { let (pl, closed, seg, q) = (r.n()? != 0.0, r.n()? != 0.0, r.n()? as usize, r.p()?); let mut v = read(r)?; if closed { let f = *v.first()?; v.push(V { b: 0.0, s: 0.0, w: 0.0, at: v.len() as f64, ..f }); } if seg + 1 >= v.len() { return None; } Some(Ch { v, closed, seg, q, pl }) };
            let (mut a, mut b) = (ch()?, ch()?); for q in &mut (if a.pl { &mut b } else { &mut a }).v { q.at = -1.0; } match join(&a, &b, op) { Ok((v, p)) => (1, false, p, v), Err(e) => { out.extend([0.0, e as i32 as f64]); return Some(()); } }
        }
        _ => return None,
    };
    if v.iter().any(|q| !(q.q.x + q.q.y + q.b).is_finite()) { return None; } out.extend([1.0, n as f64, closed as u8 as f64, pa as u8 as f64]); for q in v { out.extend([q.at, q.q.x, q.q.y, q.b, q.s, q.w]); } Some(())
}
