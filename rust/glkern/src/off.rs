//! OFFSET đa tuyến (đoạn thẳng + cung) đúng hình học, nhanh trên đa tuyến dài (trước đây ở js/ploffset.js).
//!  1. Dời từng cạnh (cung co quá tâm → giữ làm đoạn "thô" để bước 3 loại).
//!  2. Nối cạnh kề bằng cung bán kính d quanh đỉnh gốc (đường thô = biên dải rộng d, đầy đủ).
//!  3. Tách đường thô tại điểm tự cắt (quét theo x) và nơi khoảng cách tới đường gốc đi qua d, bỏ phần gần hơn d (lưới băm),
//!     nối phần còn lại; cung nối còn sót giữa hai đoạn thẳng đổi thành góc kéo dài tới giao điểm như AutoCAD (OFFSETGAPTYPE 0).
//!  Kết quả: nhiều đa tuyến (có thể nhiều mảnh, như AutoCAD).
use crate::geo::*;
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;
use std::hash::{BuildHasherDefault, Hasher};

/// Cạnh: đoạn thẳng a → b, hoặc cung tâm c bán kính r từ góc s0 quét sw (có dấu: + ngược kim đồng hồ). j: cung nối
#[derive(Clone, Copy, Default)]
struct Seg { arc: bool, j: bool, c: P, r: f64, s0: f64, sw: f64, a: P, b: P }
type Bb = [f64; 4];

fn line(a: P, b: P) -> Seg { Seg { a, b, ..Default::default() } }
/// Cung tâm c qua a → b theo chiều dir (±1), góc quét gần sw_ref nhất (có thể âm = đi lùi)
fn arc_from(c: P, r: f64, a: P, b: P, dir: f64, sw_ref: f64) -> Seg {
    let (s0, s1) = (atan2(a.y - c.y, a.x - c.x), atan2(b.y - c.y, b.x - c.x));
    let mut u = if dir > 0.0 { norm_ang(s1 - s0) } else { norm_ang(s0 - s1) }; if u > sw_ref.abs() / 2.0 + PI { u -= TAU; }
    Seg { arc: true, j: false, c, r, s0, sw: dir * u, a, b }
}
impl Seg {
    fn at(&self, t: f64) -> P { if !self.arc { lerp(self.a, self.b, t) } else { let a = self.s0 + self.sw * t; p(self.c.x + self.r * cos(a), self.c.y + self.r * sin(a)) } }
    /// Hướng đi tại tham số t (chưa chuẩn hoá)
    fn tan(&self, t: f64) -> P { if !self.arc { sub(self.b, self.a) } else { let a = self.s0 + self.sw * t; let k = if self.sw >= 0.0 { 1.0 } else { -1.0 }; p(-sin(a) * k, cos(a) * k) } }
    fn len(&self) -> f64 { if !self.arc { hypot(self.b.x - self.a.x, self.b.y - self.a.y) } else { self.sw.abs() * self.r } }
    fn rel(&self, ang: f64) -> f64 { if self.sw > 0.0 { norm_ang(ang - self.s0) } else { norm_ang(self.s0 - ang) } }
    /// Góc ang có nằm trên cung (dung sai góc 1e-12)
    fn on_arc(&self, ang: f64) -> bool { let sw = self.sw.abs(); if sw < 1e-15 { return false; } let mut u = self.rel(ang); if u > TAU - 1e-12 { u -= TAU; } !(u < -1e-12 || u > sw + 1e-12) }
    /// Tham số (không giới hạn) của góc trên cung kéo dài: gần khoảng [0, 1] nhất
    fn t_ext(&self, ang: f64) -> f64 { let sw = self.sw.abs(); let mut u = self.rel(ang); if u > sw / 2.0 + PI { u -= TAU; } u / sw }
    fn bbox(&self) -> Bb {
        let mut b = [self.a.x.min(self.b.x), self.a.y.min(self.b.y), self.a.x.max(self.b.x), self.a.y.max(self.b.y)];
        if self.arc { for q in 0..4 { let g = q as f64 * PI / 2.0; if self.on_arc(g) { let (x, y) = (self.c.x + self.r * cos(g), self.c.y + self.r * sin(g)); b[0] = b[0].min(x); b[2] = b[2].max(x); b[1] = b[1].min(y); b[3] = b[3].max(y); } } }
        b
    }
    fn dist(&self, q: P) -> f64 {
        if !self.arc {
            let d = sub(self.b, self.a); let l2 = d.x * d.x + d.y * d.y; let mut t = if l2 > 0.0 { ((q.x - self.a.x) * d.x + (q.y - self.a.y) * d.y) / l2 } else { 0.0 }; t = if t < 0.0 { 0.0 } else if t > 1.0 { 1.0 } else { t };
            return hypot(q.x - self.a.x - d.x * t, q.y - self.a.y - d.y * t);
        }
        if self.on_arc(atan2(q.y - self.c.y, q.x - self.c.x)) { return (hypot(q.x - self.c.x, q.y - self.c.y) - self.r).abs(); }
        hypot(q.x - self.a.x, q.y - self.a.y).min(hypot(q.x - self.b.x, q.y - self.b.y))
    }
}

#[derive(Clone, Copy)]
struct Hit { p: P, t1: f64, t2: f64 }
/// Giao điểm dạng đầy đủ (đường thẳng vô hạn, đường tròn), nhiều nhất hai; t theo tham số cạnh kéo dài
fn full_ints(a: &Seg, b: &Seg) -> ([Hit; 2], usize) {
    let z = Hit { p: p(0.0, 0.0), t1: 0.0, t2: 0.0 }; let mut o = [z; 2]; let mut n = 0;
    if !a.arc && !b.arc {
        let (r, s) = (sub(a.b, a.a), sub(b.b, b.a)); let den = r.x * s.y - r.y * s.x; let l = hypot(r.x, r.y) * hypot(s.x, s.y); if !(l > 0.0) || den.abs() <= 1e-12 * l { return (o, 0); }
        let q = sub(b.a, a.a); let (t, u) = ((q.x * s.y - q.y * s.x) / den, (q.x * r.y - q.y * r.x) / den); o[0] = Hit { p: p(a.a.x + r.x * t, a.a.y + r.y * t), t1: t, t2: u }; return (o, 1);
    }
    if a.arc && !b.arc { let (mut o, n) = full_ints(b, a); for h in &mut o { std::mem::swap(&mut h.t1, &mut h.t2); } return (o, n); }
    if !a.arc { // đường thẳng – đường tròn
        let (d, f) = (sub(a.b, a.a), sub(a.a, b.c)); let (qa, qb, qc) = (d.x * d.x + d.y * d.y, 2.0 * (f.x * d.x + f.y * d.y), f.x * f.x + f.y * f.y - b.r * b.r); if !(qa > 0.0) { return (o, 0); }
        let mut disc = qb * qb - 4.0 * qa * qc; let scale = (qb * qb).max((4.0 * qa * qc).abs()).max(1e-300); if disc < 0.0 { if disc > -1e-12 * scale { disc = 0.0; } else { return (o, 0); } }
        let sq = disc.sqrt(); let ts = if disc == 0.0 { [-qb / (2.0 * qa), f64::NAN] } else { [(-qb - sq) / (2.0 * qa), (-qb + sq) / (2.0 * qa)] };
        for &t in &ts[..if disc == 0.0 { 1 } else { 2 }] { let q = p(a.a.x + d.x * t, a.a.y + d.y * t); o[n] = Hit { p: q, t1: t, t2: b.t_ext(atan2(q.y - b.c.y, q.x - b.c.x)) }; n += 1; }
        return (o, n);
    }
    let v = sub(b.c, a.c); let d = hypot(v.x, v.y); if !(d > 1e-15 * a.r.max(b.r)) { return (o, 0); }
    let k = (a.r * a.r - b.r * b.r + d * d) / (2.0 * d); let mut h2 = a.r * a.r - k * k; if h2 < 0.0 { if h2 > -1e-12 * a.r * a.r { h2 = 0.0; } else { return (o, 0); } }
    let h = h2.sqrt(); let (mx, my) = (a.c.x + v.x * k / d, a.c.y + v.y * k / d); let ps = [p(mx + h * v.y / d, my - h * v.x / d), p(mx - h * v.y / d, my + h * v.x / d)];
    let ps = if h == 0.0 { [p(mx, my); 2] } else { ps };
    for &q in &ps[..if h == 0.0 { 1 } else { 2 }] { o[n] = Hit { p: q, t1: a.t_ext(atan2(q.y - a.c.y, q.x - a.c.x)), t2: b.t_ext(atan2(q.y - b.c.y, q.x - b.c.x)) }; n += 1; }
    (o, n)
}
const TT: f64 = 1e-9; // dung sai tham số
fn in01(t: f64) -> bool { t >= -TT && t <= 1.0 + TT }

#[derive(Default)]
struct Hx(u64);
impl Hasher for Hx { fn finish(&self) -> u64 { self.0 } fn write(&mut self, _: &[u8]) {} fn write_u64(&mut self, x: u64) { let h = x.wrapping_mul(0x9E37_79B9_7F4A_7C15); self.0 = h ^ (h >> 32); } }
/// Lưới băm các cạnh gốc: hỏi "có cạnh nào gần q hơn lim không". Ô lưới → danh sách nối (nút cuối cùng, nút trước)
struct Near<'a> { segs: &'a [Seg], bb: Vec<Bb>, h: f64, cells: HashMap<u64, u32, BuildHasherDefault<Hx>>, list: Vec<(u32, u32)>, big: Vec<usize>, stamp: Vec<u32>, st: u32 }
const NIL: u32 = u32::MAX;
fn cell(i: i64, j: i64) -> u64 { (i as u64).wrapping_mul(0x1_0000_0001_B3).wrapping_add(j as u64) }
impl<'a> Near<'a> {
    fn new(segs: &'a [Seg], r: f64) -> Self {
        let tot: f64 = segs.iter().map(|s| s.len()).sum(); let h = r.max(tot / segs.len().max(1) as f64).max(1e-12);
        let mut o = Near { segs, bb: segs.iter().map(|s| s.bbox()).collect(), h, cells: HashMap::default(), list: Vec::new(), big: Vec::new(), stamp: vec![0; segs.len()], st: 0 };
        for n in 0..segs.len() {
            let (i0, i1, j0, j1) = o.range(o.bb[n]); if (i1 - i0 + 1) as f64 * (j1 - j0 + 1) as f64 > 4096.0 { o.big.push(n); continue; }
            for i in i0..=i1 { for j in j0..=j1 { let e = o.cells.entry(cell(i, j)).or_insert(NIL); o.list.push((n as u32, *e)); *e = o.list.len() as u32 - 1; } }
        }
        o
    }
    fn range(&self, b: Bb) -> (i64, i64, i64, i64) { let f = |x: f64| (x / self.h).floor() as i64; (f(b[0]), f(b[2]), f(b[1]), f(b[3])) }
    fn near(&mut self, q: P, lim: f64) -> bool {
        for &k in &self.big { if self.segs[k].dist(q) < lim { return true; } }
        let b = [q.x - lim, q.y - lim, q.x + lim, q.y + lim]; let (i0, i1, j0, j1) = self.range(b); self.st += 1;
        for i in i0..=i1 { for j in j0..=j1 {
            let mut e = self.cells.get(&cell(i, j)).copied().unwrap_or(NIL);
            while e != NIL {
                let (k, nx) = self.list[e as usize]; e = nx; let k = k as usize; if self.stamp[k] == self.st { continue; } self.stamp[k] = self.st; let c = self.bb[k];
                if c[0] > b[2] || c[2] < b[0] || c[1] > b[3] || c[3] < b[1] { continue; } if self.segs[k].dist(q) < lim { return true; }
            }
        } }
        false
    }
}

/// Các cặp cạnh có hộp bao chạm nhau (quét theo x) → cb(i, j), i < j
fn pairs(segs: &[Seg], mut cb: impl FnMut(usize, usize)) {
    let bb: Vec<Bb> = segs.iter().map(|s| s.bbox()).collect(); let mut ord: Vec<usize> = (0..segs.len()).collect(); ord.sort_by(|&a, &b| cmp(bb[a][0], bb[b][0]));
    let mut act: Vec<usize> = Vec::new();
    for i in ord { let b = bb[i]; act.retain(|&j| { let c = &bb[j]; if c[2] < b[0] { return false; } if c[1] <= b[3] && c[3] >= b[1] { cb(i.min(j), i.max(j)); } true }); act.push(i); }
}

#[derive(Clone, Copy)]
struct Cut { t: f64, id: usize, p: P }
struct Piece { segs: Vec<Seg>, n0: Option<usize>, n1: Option<usize>, ok: bool }
/// Tập rời (union–find): gốc là chỉ số nhỏ nhất
pub struct Uf(pub Vec<usize>);
impl Uf {
    pub fn find(&mut self, mut i: usize) -> usize { while self.0[i] != i { let r = self.0[self.0[i]]; self.0[i] = r; i = r; } i }
    pub fn join(&mut self, a: usize, b: usize) { let (a, b) = (self.find(a), self.find(b)); if a != b { self.0[a.max(b)] = a.min(b); } }
}
/// Gộp các đoạn bị tách mà vẫn thẳng hàng, cùng cung
fn merge(ss: &[Seg], d: f64, eps: f64) -> Vec<Seg> {
    let mut o: Vec<Seg> = Vec::with_capacity(ss.len());
    for x in ss {
        if x.len() <= 1e-6 * d && ss.len() > 1 { continue; } // đoạn tí hon (tách hai lần sát nhau ở chỗ tiếp xúc): bỏ
        if let Some(y) = o.last_mut() {
            if !y.arc && !x.arc { let (u, v) = (sub(y.b, y.a), sub(x.b, x.a)); let l = hypot(u.x, u.y) * hypot(v.x, v.y); if u.x * v.x + u.y * v.y > 0.0 && (u.x * v.y - u.y * v.x).abs() <= 1e-9 * l { *y = line(y.a, x.b); continue; } }
            if y.arc && x.arc && sign(y.sw) == sign(x.sw) && (y.r - x.r).abs() <= eps && hypot(y.c.x - x.c.x, y.c.y - x.c.y) <= eps && (y.sw + x.sw).abs() < TAU - 1e-9 { y.sw += x.sw; y.b = x.b; y.j = y.j && x.j; continue; }
        }
        o.push(*x);
    }
    o
}

/// Vùng nhập: d, side x, side y, kín, số đỉnh, (x, y, độ khum)…; vùng xuất: số đa tuyến, mỗi đa tuyến: kín, số đỉnh, (x, y, độ khum)…
pub fn offset(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); out.push(0.0); if inp.len() < 5 || inp.iter().any(|x| !x.is_finite()) { return; }
    let (d, side, cl, n) = (inp[0], p(inp[1], inp[2]), inp[3] != 0.0, inp[4] as usize); let v = &inp[5..]; if n < 2 || v.len() < n * 3 { return; }
    let mut segs: Vec<Seg> = Vec::with_capacity(n); // bỏ cạnh độ dài 0
    for i in 0..if cl { n } else { n - 1 } {
        let k = (i + 1) % n; let (a, b, bu) = (p(v[i * 3], v[i * 3 + 1]), p(v[k * 3], v[k * 3 + 1]), v[i * 3 + 2]); if a == b { continue; }
        if bu.abs() > 1e-9 { let (c, r) = bulge_arc(a, b, bu); segs.push(Seg { arc: true, j: false, c, r, s0: atan2(a.y - c.y, a.x - c.x), sw: 4.0 * atan(bu), a, b }); } else { segs.push(line(a, b)); }
    }
    if segs.is_empty() || !(d > 0.0) { return; } let closed = cl && segs.len() > 1;
    // phía: theo cạnh gần điểm side nhất (bên trái chiều đi → s > 0)
    let (mut bi, mut bd) = (0, f64::INFINITY); for (i, s) in segs.iter().enumerate() { let x = s.dist(side); if x < bd { bd = x; bi = i; } }
    let g = &segs[bi]; let left = if !g.arc { cross(sub(g.b, g.a), sub(side, g.a)) > 0.0 } else { (hypot(side.x - g.c.x, side.y - g.c.y) < g.r) == (g.sw > 0.0) }; let s = if left { d } else { -d };
    let mut mx = d; for g in &segs { mx = mx.max(g.a.x.abs()).max(g.a.y.abs()).max(g.b.x.abs()).max(g.b.y.abs()); } let eps = 1e-9 * mx; // kích thước bản vẽ → dung sai

    // 1. dời thô từng cạnh
    let mut cur: Vec<Seg> = segs.iter().map(|g| {
        if !g.arc { let w = sub(g.b, g.a); let l = hypot(w.x, w.y); let (nx, ny) = (-w.y / l * s, w.x / l * s); return line(p(g.a.x + nx, g.a.y + ny), p(g.b.x + nx, g.b.y + ny)); }
        let r = g.r - s * sign(g.sw); let (e0, e1) = (g.s0, g.s0 + g.sw); let (a, b) = (p(g.c.x + r * cos(e0), g.c.y + r * sin(e0)), p(g.c.x + r * cos(e1), g.c.y + r * sin(e1)));
        if r <= eps { line(a, b) } else { Seg { arc: true, j: false, c: g.c, r, s0: e0, sw: g.sw, a, b } } // co quá tâm: đoạn thô (bị loại ở bước 3)
    }).collect();

    // 2. nối cạnh kề: mọi góc đều là cung bán kính d quanh đỉnh gốc (biên đúng của dải rộng d), phần nằm trong (góc lõm) bị loại ở bước 3
    let n = segs.len(); let mut joins: Vec<Option<Seg>> = vec![None; n];
    for i in 0..if closed { n } else { n - 1 } {
        let j = (i + 1) % n; let (e1, s2, v) = (cur[i].b, cur[j].a, segs[i].b); if hypot(e1.x - s2.x, e1.y - s2.y) <= eps { cur[j].a = e1; continue; }
        let (t1, t2) = (segs[i].tan(1.0), segs[j].tan(0.0)); let (l1, l2) = (hypot(t1.x, t1.y), hypot(t2.x, t2.y)); let (turn, dt) = ((t1.x * t2.y - t1.y * t2.x) / (l1 * l2), (t1.x * t2.x + t1.y * t2.y) / (l1 * l2));
        if turn.abs() < 1e-12 && dt > 0.0 { joins[i] = Some(line(e1, s2)); continue; } // tiếp tuyến: khe nhỏ
        let mut dir = if turn > 0.0 { 1.0 } else if turn < 0.0 { -1.0 } else { 0.0 };
        if dir == 0.0 { let m = p(v.x + t1.x / l1, v.y + t1.y / l1); dir = if (e1.x - v.x) * (m.y - v.y) - (e1.y - v.y) * (m.x - v.x) > 0.0 { 1.0 } else { -1.0 }; } // quay đầu: đi vòng phía trước
        let mut a = arc_from(v, d, e1, s2, dir, PI); a.j = true; joins[i] = Some(a);
    }
    let mut path: Vec<Seg> = Vec::with_capacity(n * 2);
    for i in 0..n { let x = &cur[i]; let y = if !x.arc { *x } else { arc_from(x.c, x.r, x.a, x.b, if segs[i].sw > 0.0 { 1.0 } else { -1.0 }, segs[i].sw) }; if y.len() > eps { path.push(y); } if let Some(j) = joins[i] { if j.len() > eps { path.push(j); } } }
    if path.is_empty() { return; }

    // 3. tách tại điểm tự cắt, bỏ phần quá gần đường gốc, nối lại
    let m = path.len(); let mut cuts: Vec<Vec<Cut>> = vec![Vec::new(); m]; let mut np: Vec<P> = Vec::new();
    pairs(&path, |i, j| {
        let next = j == i + 1; let adj = next || (closed && i == 0 && j == m - 1); let (h, k) = full_ints(&path[i], &path[j]);
        for x in &h[..k] {
            if !in01(x.t1) || !in01(x.t2) { continue; }
            if adj && if next { x.t1 > 1.0 - 1e-7 && x.t2 < 1e-7 } else { x.t1 < 1e-7 && x.t2 > 1.0 - 1e-7 } { continue; } // điểm nối chung
            let id = np.len(); np.push(x.p); cuts[i].push(Cut { t: x.t1, id, p: x.p }); cuts[j].push(Cut { t: x.t2, id, p: x.p });
        }
    });
    let mut ni = Near::new(&segs, d);
    if !closed { for c in [segs[0].a, segs[n - 1].b] { // đường hở: tách tại giao với đường tròn bán kính d quanh hai đầu gốc (ranh giới phần quá gần đầu mút)
        let e = p(c.x + d, c.y); let ci = Seg { arc: true, j: false, c, r: d, s0: 0.0, sw: TAU, a: e, b: e };
        for i in 0..m { let (h, k) = full_ints(&path[i], &ci); for x in &h[..k] { if x.t1 > 1e-9 && x.t1 < 1.0 - 1e-9 { cuts[i].push(Cut { t: x.t1, id: np.len(), p: x.p }); np.push(x.p); } } }
    } }
    // gộp nút trùng chỗ (giao điểm rơi đúng đỉnh được tìm hai lần với hai cạnh kề); chỉ gộp sai số số học, không gộp hai giao điểm thật gần nhau
    let mut uf = Uf((0..np.len()).collect()); let mut ord: Vec<usize> = (0..np.len()).collect(); ord.sort_by(|&a, &b| cmp(np[a].x, np[b].x)); let tol = (1e-11 * mx).max((10.0 * eps).min(1e-3 * d));
    for a in 0..ord.len() { for b in a + 1..ord.len() { let (u, v) = (np[ord[a]], np[ord[b]]); if !(v.x - u.x <= tol) { break; } if (v.y - u.y).abs() <= tol { uf.join(ord[a], ord[b]); } } }
    // chia cạnh tại các tham số cắt; nút (id) là ranh giới giữa các mảnh
    let piece = |g: &Seg, t0: f64, t1: f64, a: P, b: P| if !g.arc { line(a, b) } else { Seg { s0: g.s0 + g.sw * t0, sw: g.sw * (t1 - t0), a, b, ..*g } };
    let mut pieces: Vec<Piece> = Vec::new(); let mut pc = Piece { segs: Vec::new(), n0: None, n1: None, ok: false };
    for (g, cs) in path.iter().zip(&mut cuts) {
        for c in cs.iter_mut() { c.t = c.t.max(0.0).min(1.0); } cs.sort_by(|a, b| cmp(a.t, b.t)); let (mut t0, mut p0) = (0.0, g.a);
        for c in cs.iter() {
            if c.t - t0 > 1e-12 { let x = piece(g, t0, c.t, p0, c.p); if x.len() > eps { pc.segs.push(x); } t0 = c.t; p0 = c.p; }
            if pc.segs.is_empty() { if let Some(k) = pc.n0 { uf.join(k, c.id); continue; } } // hai điểm tách trùng chỗ: một nút
            pc.n1 = Some(c.id); pieces.push(std::mem::replace(&mut pc, Piece { segs: Vec::new(), n0: Some(c.id), n1: None, ok: false }));
        }
        let x = piece(g, t0, 1.0, p0, g.b); if x.len() > eps { pc.segs.push(x); }
    }
    pieces.push(pc);
    if closed && pieces.len() > 1 { let mut l = pieces.pop().unwrap(); let f = &mut pieces[0]; l.segs.append(&mut f.segs); f.segs = l.segs; f.n0 = l.n0; } // đường kín: mảnh cuối nối vào mảnh đầu
    // hợp lệ: mọi điểm giữa cách đường gốc ≥ d (trừ dung sai)
    let lim = d * (1.0 - 1e-9) - 1e-12 * mx;
    for q in &mut pieces {
        q.n0 = q.n0.map(|k| uf.find(k)); q.n1 = q.n1.map(|k| uf.find(k)); q.ok = !q.segs.is_empty() && q.segs.iter().all(|x| !ni.near(x.at(0.5), lim));
        if q.ok && q.n0.is_some() && q.n0 == q.n1 && q.segs.iter().map(|x| x.len()).sum::<f64>() < 0.01 * d { q.ok = false; } // vòng tí hon ở góc lõm gần thẳng (sai số số học)
    }
    // nối mảnh hợp lệ qua nút: bắt đầu từ mảnh có đầu tự do (đầu đường hở), rồi các mảnh còn lại
    let mut by: HashMap<usize, Vec<usize>> = HashMap::new(); for (i, q) in pieces.iter().enumerate() { if let (true, Some(k)) = (q.ok, q.n0) { by.entry(k).or_default().push(i); } }
    let mut used: HashSet<usize> = HashSet::new(); let mut res: Vec<(Vec<usize>, bool)> = Vec::new();
    for free in [true, false] { for i in 0..pieces.len() {
        if !pieces[i].ok || used.contains(&i) || (free && pieces[i].n0.is_some()) { continue; }
        let mut chain = vec![i]; used.insert(i); let mut at = i;
        while let Some(k) = pieces[at].n1 { let Some(&nx) = by.get(&k).and_then(|l| l.iter().find(|q| !used.contains(q))) else { break }; chain.push(nx); used.insert(nx); at = nx; }
        let c = pieces[at].n1.is_some() && pieces[at].n1 == pieces[i].n0; res.push((chain, c));
    } }
    let whole = closed && pieces.len() == 1 && pieces[0].ok; let mut pl: Vec<(f64, bool, Vec<Seg>)> = Vec::new();
    for (ch, c) in res {
        let cl = whole || c; let all: Vec<Seg> = ch.iter().flat_map(|&i| pieces[i].segs.iter().copied()).collect(); let mut ss = merge(&all, d, eps);
        if cl && ss.len() > 1 { let m2 = merge(&[ss[ss.len() - 1], ss[0]], d, eps); if m2.len() == 1 { ss.pop(); ss[0] = m2[0]; } } // đường kín: nối đầu cuối
        ss = miter(ss, cl, &mut ni, lim); if ss.is_empty() { continue; } let tot = ss.iter().map(|x| x.len()).sum(); pl.push((tot, cl, ss));
    }
    if pl.len() > 1 { pl.retain(|x| x.0 > 0.05 * d); } // mảnh vụn ở chỗ hai nhánh gần tiếp xúc (suy biến số học): bỏ khi còn mảnh khác
    pl.retain(|x| x.0 > eps.max(d * 1e-6)); out[0] = pl.len() as f64;
    for (_, c, ss) in &pl {
        out.push(*c as u8 as f64); out.push((ss.len() + !*c as usize) as f64); for x in ss { out.extend([x.a.x, x.a.y, if x.arc { tan(x.sw / 4.0) } else { 0.0 }]); }
        if !*c { let l = ss[ss.len() - 1]; out.extend([l.b.x, l.b.y, 0.0]); }
    }
}
/// Cung nối giữa hai đoạn thẳng → kéo dài hai đoạn tới giao điểm (OFFSETGAPTYPE 0 của AutoCAD)
fn miter(mut ss: Vec<Seg>, closed: bool, ni: &mut Near, lim: f64) -> Vec<Seg> {
    let n = ss.len(); if n < 3 { return ss; } let mut drop = vec![false; n];
    for i in 0..n {
        if !ss[i].arc || !ss[i].j || (!closed && (i == 0 || i == n - 1)) { continue; } let (a, b) = ((i + n - 1) % n, (i + 1) % n); let (pa, pb) = (ss[a], ss[b]); if pa.arc || pb.arc || drop[a] { continue; }
        let (h, k) = full_ints(&pa, &pb); if k == 0 || h[0].t1 < 1.0 - TT || h[0].t2 > TT { continue; } let x = h[0].p;
        // góc kéo dài không được tiến lại gần đường gốc hơn d (góc rất nhọn cạnh hình khác): giữ cung nối
        if (1..=8).any(|k| { let t = k as f64 / 8.0; ni.near(lerp(pa.b, x, t), lim) || ni.near(lerp(x, pb.a, t), lim) }) { continue; }
        ss[a].b = x; ss[b].a = x; drop[i] = true;
    }
    let mut k = 0; ss.retain(|_| { k += 1; !drop[k - 1] }); ss
}
