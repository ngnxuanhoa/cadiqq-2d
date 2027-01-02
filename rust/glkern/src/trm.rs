//! TRIM, EXTEND, BREAK đa tuyến (trước 1.6.158 ở js/commands.js, js/curves.js): giao điểm với các cạnh, đoạn đang chỉ, các mảnh còn lại, chỗ kéo dài tới.
//! Cùng công thức với bản JS cũ (backup/js/trim-js.js) → kết quả trùng từng bit.
//!
//! Đối tượng (`head`): 0 ax ay bx by | 1 cx cy r | 2 cx cy r a1 a2 | 3 cx cy ux uy a b t1 t2 (elip) | 4 kín spline
//!   | 5 kín có-phần-kéo-dài id hộp(4) n (x y khum rộng-đầu rộng-cuối)… (đa tuyến)
//! Cạnh (`edges`, nối tiếp tới hết): 0–4 như trên | 5 x y: giao điểm đã có | 6 kín n (x y khum)…: đa tuyến
//!
//! `run`: 1 đối tượng: nạp đường để lọc hộp | 2 hộp…: mỗi hộp 1 (có thể chạm) hoặc 0
//!   3 đối tượng, cạnh…: nạp phiên cắt | 4 x y: đoạn đang chỉ → 0 không cắt được | 1 cả đối tượng | 2 …
//!   5 việc (0 phần còn lại, 1 phần bị bỏ) và các số của việc 4: các mảnh của đa tuyến, spline
//!   6 kéo dài đoạn thẳng, cung tới biên gần nhất | 7 kéo dài cung elip, spline | 8 x1 y1 x2 y2: BREAK đa tuyến | 9 k x y: tham số trên cạnh k
use crate::cur::{exact, refine, El};
use crate::geo::*;
use crate::imp::{self, cross_ext, cross_in, hit, hull, join, line_bulge, ring, slack, straddle, sweep, Bx, Crv, Cv, EMPTY, S};
use crate::spl::{eq, put, pts, Cache, Rd, Sp};
use std::collections::HashMap;
use std::rc::Rc;

fn ang(a: P, b: P) -> f64 { atan2(b.y - a.y, b.x - a.x) }
fn polar(c: P, a: f64, r: f64) -> P { p(c.x + cos(a) * r, c.y + sin(a) * r) }
/// Number(x.toFixed(n)): bỏ các giao điểm trùng nhau
fn fixed(l: &mut Vec<f64>, n: usize) { for x in l.iter_mut() { *x = format!("{:.*}", n, x).parse().unwrap_or(*x); } l.sort_by(|a, b| cmp(*a, *b)); l.dedup(); }

/// Một cạnh của đa tuyến: nét, hai đầu theo chiều đa tuyến, độ khum, bề rộng
struct Sg { s: S, p: P, q: P, b: f64, w: [f64; 2] }
impl Sg {
    fn sw(&self) -> f64 { if let S::L(..) = self.s { 0.0 } else { 4.0 * atan(self.b) } }
    fn t(&self, x: P) -> f64 {
        match self.s { S::L(a, b) => { let d = sub(b, a); dot(sub(x, a), d) / dot(d, d) }
            S::C(c, _) | S::A(c, ..) => { let sw = self.sw(); let mut da = ang(c, x) - ang(c, self.p); if sw < 0.0 { da = -da; } da = norm_ang(da); if da > sw.abs() + (TAU - sw.abs()) / 2.0 { da -= TAU; } da / sw.abs() } }
    }
    fn at(&self, t: f64) -> P { match self.s { S::L(a, b) => lerp(a, b, t), S::C(c, r) | S::A(c, r, ..) => polar(c, ang(c, self.p) + self.sw() * t, r) } }
    fn d(&self, x: P) -> f64 {
        match self.s { S::L(a, b) => dist(x, lerp(a, b, seg_t(x, a, b))),
            S::C(c, r) | S::A(c, r, ..) => { let t = self.t(x); if t >= 0.0 && t <= 1.0 { (dist(c, x) - r).abs() } else { dist(x, self.p).min(dist(x, self.q)) } } }
    }
}
/// E.plineSegs; v: x y khum (rộng-đầu rộng-cuối) cho mỗi đỉnh, m số mỗi đỉnh
fn segs(v: &[f64], m: usize, closed: bool, mut f: impl FnMut(Sg)) {
    let n = v.len() / m; for i in 0..if closed { n } else { n.saturating_sub(1) } {
        let (a, b) = (&v[i * m..], &v[(i + 1) % n * m..]); let (a0, b0) = (p(a[0], a[1]), p(b[0], b[1])); if eq(a0, b0, 1e-12) { continue; }
        let w = if m > 3 { [a[3], a[4]] } else { [0.0; 2] }; f(Sg { s: line_bulge(a0, b0, a[2]), p: a0, q: b0, b: a[2], w });
    }
}
/// Dây cung của đường cong (E.prims); ok nhận khung của từng nhóm, false thì bỏ cả nhóm
fn chords(c: &Crv, mut ok: impl FnMut(&Bx) -> bool, mut f: impl FnMut(P, P)) {
    if let Cv::S(s) = &c.v { let q = &s.samples().1; let mut i = 0; while i + 1 < q.len() { let w = &q[i..(i + 65).min(q.len())]; if ok(&hull(w)) { for z in w.windows(2) { if !eq(z[0], z[1], 1e-12) { f(z[0], z[1]); } } } i += 64; } } else { c.chords(&imp::Left::all(), ok, f); }
}
fn ellipse(r: &mut Rd) -> Option<(El, [f64; 2])> {
    let (c, u, a, b, t1, t2) = (r.p()?, r.p()?, r.n()?, r.n()?, r.n()?, r.n()?); let sw = sweep(t1, t2); let full = sw >= TAU - 1e-9;
    Some((El { c, u, a, b, o: if full { 0.0 } else { t1 }, sw: if full { TAU } else { sw }, full }, [t1, t2]))
}
/// Các nét xếp theo cụm 32 nét, nhóm 32 cụm, để loại nhanh theo khung bao
#[derive(Default)]
struct Pack { s: Vec<S>, b: Vec<Bx>, c: Vec<(Bx, f64)>, g: Vec<(Bx, f64)> }
impl Pack {
    fn new(s: Vec<S>) -> Pack {
        let b: Vec<Bx> = s.iter().map(|s| s.bbox()).collect(); let up = |l: &[Bx]| { let mut o = EMPTY; for b in l { join(&mut o, b); } (o, slack(&o)) };
        let c: Vec<_> = b.chunks(32).map(up).collect(); let g = c.chunks(32).map(|l| { let mut o = EMPTY; for b in l { join(&mut o, &b.0); } (o, slack(&o)) }).collect(); Pack { s, b, c, g }
    }
    fn walk(&self, mut ok: impl FnMut(&Bx, f64) -> bool, mut f: impl FnMut(usize)) {
        for (i, g) in self.g.iter().enumerate() { if !ok(&g.0, g.1) { continue; } for j in i * 32..(i * 32 + 32).min(self.c.len()) { if ok(&self.c[j].0, self.c[j].1) { for k in j * 32..(j * 32 + 32).min(self.s.len()) { f(k); } } } }
    }
    /// Các nét có thể chạm s
    fn touch(&self, s: &S, mut f: impl FnMut(&S)) { self.walk(|b, m| s.near(b, m), |k| f(&self.s[k])); }
    /// Khung bao chạm khung b (như cây R)
    fn lap(&self, b: &Bx, mut f: impl FnMut(usize)) { let on = |a: &Bx| a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]; self.walk(|a, _| on(a), |k| if on(&self.b[k]) { f(k) }); }
    /// Hộp b có thể chạm một nét nào đó (false: chắc chắn không)
    fn near(&self, b: &Bx) -> bool { let m = slack(b); let mut y = false; self.walk(|a, n| hit(&[a[0] - n - m, a[1] - n - m, a[2] + n + m, a[3] + n + m], b), |k| y = y || self.s[k].near(b, m)); y }
}
enum Ed { S(S), C(Crv), P(P) }
/// Đối tượng đang cắt hoặc kéo dài. pk: các nét; cv: chính nó khi là elip, spline
struct Tgt { k: Kind, pk: Pack, cv: Option<Crv> }
enum Kind { L(P, P), C(P), A(P, f64, f64), E(El, f64), S(Rc<Sp>, bool), P }
struct Pl { sg: Vec<Sg>, closed: bool, imp: Option<[f64; 5]>, ext: Pack, of: Vec<u32>, cv: Vec<Crv>, cuts: HashMap<usize, Vec<f64>>, grp: HashMap<usize, Vec<(usize, P)>> }
#[derive(Default)]
pub struct Ses { near: Option<Tgt>, cut: Option<(Tgt, Vec<f64>, Option<Pl>)>, ch: Cache }

fn head(r: &mut Rd, ch: &mut Cache) -> Option<(Tgt, Option<Pl>)> {
    let of = |k, s: Vec<S>, cv| Tgt { k, pk: Pack::new(s), cv };
    let curve = |k, c: Crv| { let mut s = Vec::new(); chords(&c, |_| true, |a, b| s.push(S::L(a, b))); of(k, s, Some(c)) };
    Some((match r.n()? as u8 {
        0 => { let (a, b) = (r.p()?, r.p()?); of(Kind::L(a, b), vec![S::L(a, b)], None) }
        1 => { let (c, rr) = (r.p()?, r.n()?); of(Kind::C(c), vec![S::C(c, rr)], None) }
        2 => { let (c, rr, a, b) = (r.p()?, r.n()?, r.n()?, r.n()?); of(Kind::A(c, a, b), vec![S::A(c, rr, a, b)], None) }
        3 => { let (e, t) = ellipse(r)?; curve(Kind::E(e.clone(), t[0]), Crv::new(Cv::E { e, t })) }
        4 => { let c = r.n()? != 0.0; let s = r.spc(ch)?; let u = s.dom(); let full = c || eq(s.at(u.0), s.at(u.1), 1e-9); curve(Kind::S(s.clone(), full), Crv::new(Cv::S(s))) }
        5 => {
            let (closed, im) = (r.n()? != 0.0, r.n()? != 0.0); let b = [r.n()?, r.n()?, r.n()?, r.n()?, r.n()?]; let mut sg = Vec::new(); segs(r.l(5)?, 5, closed, |s| sg.push(s)); let t = of(Kind::P, sg.iter().map(|s| s.s).collect(), None);
            return Some((t, Some(Pl { closed: closed && sg.len() > 1, sg, imp: if im { Some(b) } else { None }, ext: Pack::default(), of: vec![], cv: vec![], cuts: HashMap::new(), grp: HashMap::new() })));
        }
        _ => return None,
    }, None))
}
fn edges(r: &mut Rd, ch: &mut Cache) -> Option<Vec<Ed>> {
    let mut o = Vec::new(); while r.1 < r.0.len() { o.push(match r.n()? as u8 {
        0 => Ed::S(S::L(r.p()?, r.p()?)), 1 => Ed::S(S::C(r.p()?, r.n()?)), 2 => Ed::S(S::A(r.p()?, r.n()?, r.n()?, r.n()?)),
        3 => { let (e, t) = ellipse(r)?; Ed::C(Crv::new(Cv::E { e, t })) } 4 => { r.n()?; Ed::C(Crv::new(Cv::S(r.spc(ch)?))) } 5 => Ed::P(r.p()?),
        6 => { let c = r.n()? != 0.0; segs(r.l(3)?, 3, c, |s| o.push(Ed::S(s.s))); continue; } _ => return None,
    }); } Some(o)
}
/// Giao điểm của t với các cạnh (đường cong: điểm chính xác trên đường, không phải trên dây cung)
fn cut(t: &Tgt, l: &[Ed], mut f: impl FnMut(P)) {
    for e in l { match e {
        Ed::P(q) => f(*q),
        Ed::S(s) => t.pk.touch(s, |q| cross_in(q, s, &mut |x| f(match &t.cv { Some(c) => exact(c.item(), &s.item(), x, c.size(), false), None => x }))),
        Ed::C(c) => chords(c, |b| t.pk.near(b), |u, v| { let s = S::L(u, v); t.pk.touch(&s, |q| cross_in(q, &s, &mut |x| f(match &t.cv { Some(z) => exact(z.item(), c.item(), x, z.size(), true), None => exact(c.item(), &q.item(), x, c.size(), false) }))) }),
    } }
}
/// Vị trí các chỗ cắt trên t, tăng dần
fn places(t: &Tgt, l: &[Ed]) -> Vec<f64> {
    let mut o = Vec::new(); match &t.k {
        Kind::L(a, b) => { let d = sub(*b, *a); let l2 = dot(d, d); cut(t, l, |q| { let t = dot(sub(q, *a), d) / l2; if t > 1e-9 && t < 1.0 - 1e-9 { o.push(t); } }) }
        Kind::C(c) => { cut(t, l, |q| o.push(norm_ang(ang(*c, q)))); fixed(&mut o, 10); }
        Kind::A(c, a1, a2) => { let sw = sweep(*a1, *a2); cut(t, l, |q| { let t = norm_ang(ang(*c, q) - a1); if t > 1e-9 && t < sw - 1e-9 { o.push(t); } }) }
        Kind::E(e, t1) => { let nz = |x: f64| if x == 0.0 || x.is_nan() { 1e-12 } else { x }; cut(t, l, |q| { let d = sub(q, e.c); let t = norm_ang(norm_ang(atan2(dot(d, p(-e.u.y, e.u.x)) / nz(e.b), dot(d, e.u) / nz(e.a))) - t1); if e.full || t > 1e-9 && t < e.sw - 1e-9 { o.push(t); } }); fixed(&mut o, 12); }
        Kind::S(s, full) => { let (a, b) = s.dom(); let z = (b - a) * 1e-9; cut(t, l, |q| { let u = s.param(q); if *full || u > a + z && u < b - z { o.push(u); } }); fixed(&mut o, 12); }
        Kind::P => {}
    } o.sort_by(|a, b| cmp(*a, *b)); o
}
/// Hai chỗ cắt hai bên v trên đường hở [a, b]
fn sides(ts: &[f64], v: f64, a: f64, b: f64) -> (f64, f64) { let (mut lo, mut hi) = (a, b); for &t in ts { if t < v { lo = t; } else { hi = t; break; } } (lo, hi) }
/// Hai chỗ cắt hai bên v trên đường kín: số thứ tự, sau, trước
fn around(ts: &[f64], v: f64) -> (usize, f64, f64) { let i = ts.iter().position(|&a| a > v).unwrap_or(0); (i, ts[i], ts[(i + ts.len() - 1) % ts.len()]) }
fn pick(t: &Tgt, ts: &[f64], x: P, out: &mut Vec<f64>) {
    let ring = |v: f64, f: &dyn Fn(f64) -> f64, out: &mut Vec<f64>| if ts.len() < 2 { out.push(if ts.is_empty() { 1.0 } else { 0.0 }) } else { let (i, nx, pv) = around(ts, v); out.extend([2.0, i as f64, 0.0, 1.0, 1.0, f(pv), f(nx)]) };
    match &t.k {
        Kind::L(a, b) => { let d = sub(*b, *a); let (lo, hi) = sides(ts, dot(sub(x, *a), d) / dot(d, d), 0.0, 1.0); let (u, v) = (lerp(*a, *b, lo), lerp(*a, *b, hi)); out.extend([2.0, lo, hi, (lo > 0.0) as u8 as f64, (hi < 1.0) as u8 as f64, u.x, u.y, v.x, v.y]); }
        Kind::C(c) => ring(norm_ang(ang(*c, x)), &|a| a, out),
        Kind::A(c, a1, a2) => { let sw = sweep(*a1, *a2); let (lo, hi) = sides(ts, norm_ang(ang(*c, x) - a1), 0.0, sw); out.extend([2.0, lo, hi, (lo > 0.0) as u8 as f64, (hi < sw) as u8 as f64, norm_ang(a1 + lo), norm_ang(a1 + hi)]); }
        Kind::E(e, t1) => { let v = norm_ang(e.near(x) - t1); let at = |t: f64| norm_ang(t1 + t); if e.full { ring(v, &at, out) } else { let (lo, hi) = sides(ts, v, 0.0, e.sw); out.extend([2.0, lo, hi, (lo > 0.0) as u8 as f64, (hi < e.sw) as u8 as f64, at(lo), at(hi)]); } }
        Kind::S(s, full) => { let u = s.param(x); if *full { ring(u, &|a| a, out) } else { let (a, b) = s.dom(); let z = (b - a) * 1e-9; let (lo, hi) = sides(ts, u, a, b); out.extend([2.0, lo, hi, (lo > a + z) as u8 as f64, (hi < b - z) as u8 as f64, lo, hi]); } }
        Kind::P => {}
    }
}
/// Các mảnh của spline: số mảnh, (spline, 0, điểm đi qua)…
fn spline_parts(s: &Sp, full: bool, rest: bool, l: bool, h: bool, a: f64, b: f64, out: &mut Vec<f64>) {
    let (u0, u1) = s.dom(); let from = |a: f64, b: f64| if a < b { s.sub(a, b) } else { let (x, y) = (s.sub(a, u1), s.sub(u0, b)); match (x, y) { (Some(x), Some(y)) => Some(Sp::join(&x.0, &y.0).map_or(x, |j| (j, vec![]))), (x, y) => x.or(y) } }; // đường kín: có thể đi qua chỗ nối
    let v = if full { vec![if rest { from(b, a) } else { from(a, b) }] } else if rest { vec![if l { s.sub(u0, a) } else { None }, if h { s.sub(b, u1) } else { None }] } else { vec![s.sub(a, b)] };
    out.push(v.iter().flatten().count() as f64); for (s, f) in v.iter().flatten() { put(out, s); out.push(0.0); pts(out, f); }
}

impl Pl {
    fn edges(&mut self, l: Vec<Ed>) {
        let mut s = Vec::new(); for e in l { match e { Ed::S(x) => { s.push(x); self.of.push(u32::MAX); } Ed::C(c) => { let k = self.cv.len() as u32; chords(&c, |_| true, |a, b| { s.push(S::L(a, b)); self.of.push(k); }); self.cv.push(c); } Ed::P(_) => {} } } self.ext = Pack::new(s);
    }
    /// Chỗ cắt trên cạnh k (với cạnh khác, với chính nó, với phần kéo dài ngầm), tính khi cần và nhớ lại
    fn cuts(&mut self, pk: &Pack, k: usize, im: &mut Option<imp::Store>) -> &[f64] {
        if !self.cuts.contains_key(&k) {
            let (s, n) = (&self.sg[k], self.sg.len()); let bx = pk.b[k]; let mut ts = Vec::new(); let mut add = |q: P| { let t = s.t(q); if t > -1e-9 && t < 1.0 + 1e-9 { ts.push(t.max(0.0).min(1.0)); } };
            self.ext.lap(&bx, |j| cross_in(&s.s, &self.ext.s[j], &mut |x| add(match self.cv.get(self.of[j] as usize) { Some(c) => refine(c.item(), &s.s.item(), x, c.size()), None => x })));
            if let (Some(b), Some(st)) = (self.imp, im) { // phần kéo dài ngầm: hỏi theo nhóm 32 cạnh
                let g = k >> 5; let l = self.grp.entry(g).or_insert_with(|| { let h = &self.sg[g * 32..(g * 32 + 32).min(n)]; let mut q = vec![4.0, 0.0, f64::INFINITY, b[0], b[1], b[2], b[3], b[4], b[1], b[2], b[3], b[4], 0.0, h.len() as f64]; for s in h { q.extend(match s.s { S::L(a, b) => [0.0, a.x, a.y, b.x, b.y, 0.0], S::C(c, r) => [1.0, c.x, c.y, r, 0.0, 0.0], S::A(c, r, a, b) => [2.0, c.x, c.y, r, a, b] }); } let mut o = Vec::new(); imp::ask(&q, &mut o, st); o.get(1..).unwrap_or(&[]).chunks_exact(3).map(|v| (g * 32 + v[0] as usize, p(v[1], v[2]))).collect() });
                for (j, x) in l { if *j == k { add(*x); } }
            }
            pk.lap(&bx, |j| {
                if j == k { return; } let prev = j + 1 == k || self.closed && k == 0 && j == n - 1; let next = j == k + 1 || self.closed && k == n - 1 && j == 0; let same = |x: P, v: P| dist(x, v) <= 1e-9 * (1.0 + v.x.abs() + v.y.abs()); // đỉnh chung với cạnh kề
                cross_in(&s.s, &self.sg[j].s, &mut |x| if !(prev && same(x, s.p) || next && same(x, s.q)) { add(x) });
            });
            ts.sort_by(|a, b| cmp(*a, *b)); self.cuts.insert(k, ts);
        } &self.cuts[&k]
    }
    fn nearest(&self, x: P) -> (usize, f64) { let (mut b, mut d) = (0, f64::INFINITY); for (k, s) in self.sg.iter().enumerate() { let v = s.d(x); if v < d { d = v; b = k; } } (b, self.sg[b].t(x).max(0.0).min(1.0)) }
    /// Như AutoCAD: phần giữa hai điểm cắt gần nhất hai bên điểm chọn, đi qua các đỉnh → 2 k t k t có-đầu có-cuối
    fn pick(&mut self, pk: &Pack, x: P, im: &mut Option<imp::Store>, out: &mut Vec<f64>) {
        let n = self.sg.len(); if n == 0 { return out.push(0.0); } let (k0, tp) = self.nearest(x); let c = self.closed; let (mut lo, mut hi) = (None, None);
        for s in 0..=n { if !c && s > k0 { break; } let k = (k0 + 2 * n - s) % n; if let Some(&t) = self.cuts(pk, k, im).iter().rev().find(|&&t| if s == 0 { t < tp } else if s == n { t > tp } else { true }) { lo = Some((k, t)); break; } }
        for s in 0..=n { if !c && k0 + s >= n { break; } let k = (k0 + s) % n; if let Some(&t) = self.cuts(pk, k, im).iter().find(|&&t| if s == 0 { t > tp } else if s == n { t < tp } else { true }) { hi = Some((k, t)); break; } }
        if c { let (Some(l), Some(h)) = (lo, hi) else { return out.push(1.0) }; if l.0 == h.0 && (l.1 - h.1).abs() < 1e-12 { return out.push(0.0); } return out.extend([2.0, l.0 as f64, l.1, h.0 as f64, h.1, 1.0, 1.0]); }
        let l = lo.filter(|l| !(l.0 == 0 && l.1 <= 1e-12)); let h = hi.filter(|h| !(h.0 == n - 1 && h.1 >= 1.0 - 1e-12)); let (a, b) = (l.unwrap_or((0, 0.0)), h.unwrap_or((n - 1, 1.0)));
        out.extend([2.0, a.0 as f64, a.1, b.0 as f64, b.1, l.is_some() as u8 as f64, h.is_some() as u8 as f64]);
    }
    /// Đa tuyến từ vị trí a tới b (đi xuôi, quấn vòng nếu kín) → x y khum rộng-đầu rộng-cuối…
    fn sub(&self, a: (usize, f64), b: (usize, f64)) -> Option<Vec<f64>> {
        let n = self.sg.len(); let m = if a.0 == b.0 { if b.1 > a.1 { 1 } else { n + 1 } } else { (b.0 + n - a.0) % n + 1 }; let q = self.sg[a.0].at(a.1); let mut o = vec![q.x, q.y, 0.0, 0.0, 0.0]; let mut k = a.0;
        for s in 0..m {
            let (t0, t1) = (if s == 0 { a.1 } else { 0.0 }, if s == m - 1 { b.1 } else { 1.0 }); let g = &self.sg[k]; k = (k + 1) % n; if t1 - t0 <= 1e-12 { continue; } let z = o.len() - 3; let [u, v] = g.w;
            o[z] = if let S::L(..) = g.s { 0.0 } else { tan(g.sw() * (t1 - t0) / 4.0) }; if u != 0.0 || v != 0.0 { o[z + 1] = u + (v - u) * t0; o[z + 2] = u + (v - u) * t1; } // bề rộng thuôn: lấy đúng chỗ cắt
            let q = if t1 == 1.0 { g.q } else { g.at(t1) }; o.extend([q.x, q.y, 0.0, 0.0, 0.0]);
        }
        if o.len() > 5 { Some(o) } else { None }
    }
    fn brk(&self, x: P, y: P) -> Vec<Option<Vec<f64>>> { // hở: bỏ phần giữa hai điểm (cùng điểm: tách đôi); kín: bỏ phần từ điểm 1 tới điểm 2 theo chiều đa tuyến
        let n = self.sg.len(); if n == 0 { return vec![]; } let (mut a, mut b) = (self.nearest(x), self.nearest(y)); let same = a.0 == b.0 && (a.1 - b.1).abs() < 1e-12; if self.closed { return vec![self.sub(b, a)]; }
        if a.0 > b.0 || a.0 == b.0 && a.1 > b.1 { std::mem::swap(&mut a, &mut b); } vec![if a.0 > 0 || a.1 > 1e-12 { self.sub((0, 0.0), a) } else { None }, if b.0 < n - 1 || b.1 < 1.0 - 1e-12 { self.sub(if same { a } else { b }, (n - 1, 1.0)) } else { None }]
    }
}
fn pieces(l: &[Option<Vec<f64>>], out: &mut Vec<f64>) { out.push(l.iter().flatten().count() as f64); for v in l.iter().flatten() { out.push((v.len() / 5) as f64); out.extend(v); } }

/// Giao của x kéo dài vô hạn với các cạnh
fn reach(x: &S, l: &[Ed], mut f: impl FnMut(P)) {
    let it = x.item(); for e in l { match e {
        Ed::S(s) => cross_ext(x, s, &mut f), Ed::P(q) => f(*q),
        Ed::C(c) => chords(c, |b| match *x { S::L(u, v) => straddle(u, v, b, slack(b)), S::C(o, r) | S::A(o, r, ..) => ring(o, r, b, slack(b)) }, |u, v| cross_ext(x, &S::L(u, v), &mut |q| f(exact(c.item(), &it, q, c.size(), false)))),
    } }
}
pub fn run(inp: &[f64], out: &mut Vec<f64>, st: &mut Ses, im: &mut Option<imp::Store>) { out.clear(); if go(inp, out, st, im).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>, st: &mut Ses, im: &mut Option<imp::Store>) -> Option<()> {
    let mut r = Rd(inp, 0); let r = &mut r;
    match r.n()? as u8 {
        1 => { st.near = None; st.near = Some(head(r, &mut st.ch)?.0); out.push(1.0); }
        2 => { let t = st.near.as_ref()?; for b in inp[1..].chunks_exact(4) { out.push(t.pk.near(&[b[0], b[1], b[2], b[3]]) as u8 as f64); } }
        3 => { st.cut = None; let (t, mut pl) = head(r, &mut st.ch)?; let l = edges(r, &mut st.ch)?; let ts = if let Some(q) = &mut pl { q.edges(l); vec![] } else { places(&t, &l) }; out.extend([1.0, ts.len() as f64]); st.cut = Some((t, ts, pl)); }
        4 => { let (t, ts, pl) = st.cut.as_mut()?; let x = r.p()?; match pl { Some(q) => q.pick(&t.pk, x, im, out), None => pick(t, ts, x, out) } }
        5 => {
            let (t, _, pl) = st.cut.as_ref()?; let rest = r.n()? == 0.0;
            if let Some(q) = pl { let n = q.sg.len(); let (a, b) = ((r.n()? as usize, r.n()?), (r.n()? as usize, r.n()?)); let (l, h) = (r.n()? != 0.0, r.n()? != 0.0); if a.0 >= n || b.0 >= n { return None; }
                pieces(&if !rest { vec![q.sub(a, b)] } else if q.closed { vec![q.sub(b, a)] } else { vec![if l { q.sub((0, 0.0), a) } else { None }, if h { q.sub(b, (n - 1, 1.0)) } else { None }] }, out);
            } else if let Kind::S(s, full) = &t.k { let (_, _, l, h, a, b) = (r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?); spline_parts(s, *full, rest, l != 0.0, h != 0.0, a, b, out); } else { return None; }
        }
        6 => if r.n()? == 0.0 { // đoạn thẳng → tham số gần nhất (NaN: chưa gặp)
            let (a, b, e2, mut o) = (r.p()?, r.p()?, r.n()? != 0.0, r.n()?); let d = sub(b, a); let l2 = dot(d, d); let l = edges(r, &mut st.ch)?;
            reach(&S::L(a, b), &l, |q| { let t = dot(sub(q, a), d) / l2; if if e2 { t > 1.0 + 1e-9 && (o.is_nan() || t < o) } else { t < -1e-9 && (o.is_nan() || t > o) } { o = t; } }); let q = lerp(a, b, o); out.extend([o, q.x, q.y]);
        } else { // cung → độ quét thêm, góc, độ khum mới của cả cung
            let (c, rr, a1, a2, e2, mut o) = (r.p()?, r.n()?, r.n()?, r.n()?, r.n()? != 0.0, (r.n()?, r.n()?)); let sw = sweep(a1, a2); let l = edges(r, &mut st.ch)?;
            reach(&S::C(c, rr), &l, |q| { let a = ang(c, q); let t = if e2 { norm_ang(a - a2) } else { norm_ang(a1 - a) }; if t > 1e-9 && t < TAU - sw && (o.0.is_nan() || t < o.0) { o = (t, a); } });
            let a = norm_ang(o.1); let q = polar(c, a, rr); out.extend([o.0, o.1, a, tan((if e2 { sweep(a1, a) } else { sweep(a, a2) }) / 4.0), q.x, q.y]);
        },
        7 => { // phần kéo dài của cung elip (phần còn lại của elip), của spline (đường nối thêm) → chỗ gặp biên đầu tiên
            let (x, eps, e2) = (r.p()?, r.n()?, r.n()? != 0.0); let t = head(r, &mut st.ch)?.0; let l = edges(r, &mut st.ch)?; let mut o = f64::NAN;
            cut(&t, &l, |q| if dist(q, x) > eps { let v = match &t.k { Kind::E(e, t1) => { let t = norm_ang(e.near(q) - t1); let s = if e2 { t } else { e.sw - t }; if s < e.sw - 1e-9 { s } else { 0.0 } } Kind::S(s, _) => s.param(q), _ => 0.0 }; if v > 0.0 && (o.is_nan() || v < o) { o = v; } }); out.push(o);
        }
        8 => { let q = st.cut.as_ref()?.2.as_ref()?; pieces(&q.brk(r.p()?, r.p()?), out); }
        9 => { let q = st.cut.as_ref()?.2.as_ref()?; let k = r.n()? as usize; out.push(q.sg.get(k)?.t(r.p()?).max(0.0).min(1.0)); }
        _ => return None,
    }
    Some(())
}
