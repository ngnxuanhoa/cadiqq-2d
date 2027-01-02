//! Bắt điểm đối tượng (trước đây là phần tính của find, farPt ở js/snap.js). JS chọn tối đa 60 đối tượng gần con trỏ rồi gửi sang.
//! Cùng thứ tự phép tính với bản JS cũ → kết quả trùng từng bit.
use crate::alo::{ang, closest, on_arc, polar, read, s_closed, segs, Cache, Ob};
use crate::cur::refine;
use crate::geo::*;
use crate::imp::{cross_in, sweep, Crv, Cv, S};
use crate::spl::{eq, Rd};
use std::f64::consts::PI;

const END: usize = 0; const MID: usize = 1; const CEN: usize = 2; const GCE: usize = 3; const QUA: usize = 4; const INT: usize = 5; const PER: usize = 6; const TAN: usize = 7; const NEA: usize = 8; const NODE: usize = 9; const INS: usize = 10;
const PRI: [f64; 11] = [0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 2.0, 2.0, 5.0, 0.0, 1.0];
/// Đối tượng ứng viên: khoảng cách tới con trỏ, các điểm bắt, các nét, đường cong thật (elip, spline), tâm elip, tâm hình học
struct Cand { h: f64, one: bool, pts: Vec<(usize, P)>, prims: Vec<S>, cv: Option<Crv>, c: Option<P>, gc: Option<P> }
fn mid(a: P, b: P) -> P { p((a.x + b.x) / 2.0, (a.y + b.y) / 2.0) }
fn mid_arc(c: P, r: f64, a1: f64, a2: f64) -> P { polar(c, a1 + sweep(a1, a2) / 2.0, r) }
/// h, có tâm hình học, x, y, cỡ (elip), loại: 9 chung (số điểm, (kiểu, x, y)…, số nét, (0 x1 y1 x2 y2 | 1 c r 0 0 | 2 c r a1 a2)…) hoặc đối tượng của alo::read; spline: thêm số dây cung gần con trỏ, x1 y1 x2 y2…, số điểm đi qua, x y…
fn cand(r: &mut Rd, ch: &mut Cache, w: P, tol: f64) -> Option<Cand> {
    let h = r.n()?; let g = r.n()? != 0.0; let gc = r.p()?; let z = r.n()?; let mut k = Cand { h, one: false, pts: Vec::new(), prims: Vec::new(), cv: None, c: None, gc: if g { Some(gc) } else { None } };
    if *r.0.get(r.1)? == 9.0 {
        r.n()?; k.pts = r.l(3)?.chunks_exact(3).map(|q| (q[0] as usize, p(q[1], q[2]))).collect();
        k.prims = r.l(6)?.chunks_exact(6).map(|q| match q[0] as i32 { 0 => S::L(p(q[1], q[2]), p(q[3], q[4])), 1 => S::C(p(q[1], q[2]), q[3]), _ => S::A(p(q[1], q[2]), q[3], q[4], q[5]) }).collect(); return Some(k);
    }
    let o = read(r, ch)?; k.one = true; let t = &mut k.pts;
    match o {
        Ob::L(a, b) => { t.extend([(END, a), (END, b), (MID, mid(a, b))]); k.prims.push(S::L(a, b)); }
        Ob::C(c, rr) => { t.push((CEN, c)); for i in 0..4 { t.push((QUA, polar(c, i as f64 * PI / 2.0, rr))); } k.prims.push(S::C(c, rr)); }
        Ob::A(c, rr, a1, a2) => { t.extend([(END, polar(c, a1, rr)), (END, polar(c, a2, rr)), (MID, mid_arc(c, rr, a1, a2)), (CEN, c)]); for i in 0..4 { let a = i as f64 * PI / 2.0; if on_arc(a, a1, a2) { t.push((QUA, polar(c, a, rr))); } } k.prims.push(S::A(c, rr, a1, a2)); }
        Ob::P(v, cl) => { t.extend(v.iter().map(|q| (END, q.p))); let s = segs(&v, cl); for x in &s { t.push((MID, match x.arc() { None => mid(x.a, x.z), Some((c, r, a1, a2)) => mid_arc(c, r, a1, a2) })); } for x in &s { if let Some(a) = x.arc() { t.push((CEN, a.0)); } } k.prims.extend(s.iter().map(|x| x.s)); }
        Ob::E(e) => {
            k.one = false; k.c = Some(e.c); let f = e.full(); if !f { t.extend([(END, e.at(e.t1)), (END, e.at(e.t2)), (MID, e.at(e.t1 + e.sweep() / 2.0))]); } t.push((CEN, e.c)); for i in 0..4 { let a = i as f64 * PI / 2.0; if f || norm_ang(a - e.t1) <= e.sweep() + 1e-12 { t.push((QUA, e.at(a))); } }
            let sw = e.sweep(); let n = (720.0 * sw / TAU).ceil().max(16.0); let (u, v, a, b) = e.axes(); let mut o: Option<P> = None;
            for i in 0..=n as usize { let t = e.t1 + sw * i as f64 / n; let (ca, sb) = (a * cos(t), b * sin(t)); let q = p(e.c.x + u.x * ca + v.x * sb, e.c.y + u.y * ca + v.y * sb); if let Some(o) = o { if !eq(o, q, 1e-12) { k.prims.push(S::L(o, q)); } } o = Some(q); }
            if z < tol { let (mut bd, mut bi) = (f64::INFINITY, None); for (i, s) in k.prims.iter().enumerate() { let d = dist(closest(s, w), w); if bi.is_none() || d < bd { bd = d; bi = Some(i); } } k.prims = bi.map(|i| k.prims[i]).into_iter().collect(); } // nhỏ hơn ô bắt điểm: một dây cung gần nhất là đủ
            k.cv = Some(Crv::new(Cv::E { e: e.el(), t: [e.t1, e.t2] }));
        }
        Ob::S(s, c, _) => { k.one = false; if !s_closed(&s, c) { let (a, b) = s.dom(); t.extend([(END, s.at(a)), (END, s.at(b))]); } k.prims = r.l(4)?.chunks_exact(4).map(|q| S::L(p(q[0], q[1]), p(q[2], q[3]))).collect(); k.pts.extend(r.pts()?.into_iter().map(|q| (NODE, q))); k.cv = Some(Crv::new(Cv::S(s))); }
    }
    Some(k)
}
struct Best { w: P, tol: f64, b: Option<(P, usize, f64)> }
impl Best { fn add(&mut self, q: P, k: usize) { let d = dist(q, self.w); if d > self.tol { return; } let s = d / self.tol + PRI[k] * 0.15; if self.b.map_or(true, |b| s < b.2) { self.b = Some((q, k, s)); } } }
/// con trỏ, tầm, các kiểu bắt (bit), lấy điểm xa, ghi các tâm, có điểm gốc, x, y, số điểm chèn, x y…, số tâm đã nhớ, (x, y, hình học)…, số ứng viên, ứng viên…
/// → có điểm, x, y, kiểu, điểm số, số điểm xa, (kiểu, x, y, d)… gần trước, số tâm, (x, y, hình học)…
pub fn run(inp: &[f64], out: &mut Vec<f64>, ch: &mut Cache) { out.clear(); if go(inp, out, ch).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>, ch: &mut Cache) -> Option<()> {
    let mut r = Rd(inp, 0); let w = r.p()?; let tol = r.n()?; let m = r.n()? as u32; let on = |k: usize| m >> k & 1 == 1; let (far, want) = (r.n()? != 0.0, r.n()? != 0.0); let base = if r.n()? != 0.0 { Some(r.p()?) } else { r.p()?; None };
    let mut b = Best { w, tol, b: None }; let ins = r.pts()?; if on(INS) { for q in ins { b.add(q, INS); } } for q in r.l(3)?.chunks_exact(3) { let k = if q[2] != 0.0 { GCE } else { CEN }; if on(k) { b.add(p(q[0], q[1]), k); } }
    let n = r.n()? as usize; let mut l = Vec::with_capacity(n); for _ in 0..n { l.push(cand(&mut r, ch, w, tol)?); }
    for e in &l { for k in [END, MID, CEN, QUA, NODE, INS] { if on(k) { for q in &e.pts { if q.0 == k { b.add(q.1, k); } } } } }
    let r2 = tol * 2.0; let off = |s: &S| if let S::L(a, z) = s { a.x.max(z.x) < w.x - r2 || a.x.min(z.x) > w.x + r2 || a.y.max(z.y) < w.y - r2 || a.y.min(z.y) > w.y + r2 } else { false };
    let (mut near, mut hit): (Vec<(usize, S)>, Vec<(usize, S)>) = (Vec::new(), Vec::new()); // hit: phần đang chạm con trỏ
    for (i, e) in l.iter().enumerate() { let cv = e.cv.is_some(); let mut got = false; for s in &e.prims { if cv && off(s) { continue; } near.push((i, *s)); if e.h <= tol && !(cv && got) && dist(closest(s, w), w) <= tol { got = true; hit.push((i, *s)); } } }
    let mut cens: Vec<(P, bool)> = Vec::new(); if want && on(CEN) { for (i, s) in &hit { match *s { S::C(c, _) | S::A(c, ..) => cens.push((c, false)), _ => if let Some(c) = l[*i].c { cens.push((c, false)); } } } }
    let mut gc = Vec::new(); if on(GCE) { let mut o = usize::MAX; for &(i, _) in &hit { if i == o { continue; } o = i; if let Some(q) = l[i].gc { gc.push(q); b.add(q, GCE); if want { cens.push((q, true)); } } } } // tâm hình học của đường kín đang chạm: nhớ lại để bắt khi con trỏ rời vào trong
    if on(INT) {
        let mut v: Vec<(f64, usize, S)> = near.iter().filter(|q| !off(&q.1)).filter_map(|&(i, s)| { let d = dist(closest(&s, w), w); if d <= if l[i].cv.is_some() { r2 } else { tol * 1.0001 } { Some((d, i, s)) } else { None } }).collect(); // giao điểm trong tầm thì cả hai nét đều trong tầm
        if v.len() > 120 { v.sort_by(|a, b| cmp(a.0, b.0)); v.truncate(120); }
        for i in 0..v.len() { for j in i + 1..v.len() {
            let ((_, x, a), (_, y, c)) = (v[i], v[j]); let (cx, cy) = (&l[x].cv, &l[y].cv); if cx.is_some() && x == y { continue; } // dây cung của cùng một elip, spline
            let b = &mut b; cross_in(&a, &c, &mut |q| { if dist(q, w) > r2 { return; } b.add(match (cx, cy) { (Some(k), None) => refine(k.item(), &c.item(), q, k.size()), (None, Some(k)) => refine(k.item(), &a.item(), q, k.size()), _ => q }, INT); }); // giao với elip, spline: tinh chỉnh lên đường cong thật
        } }
    }
    let foot = |s: &S, o: P| match *s { S::L(a, z) => { let d = sub(z, a); let l2 = dot(d, d); lerp(a, z, if l2 < 1e-9 { 0.0 } else { dot(sub(o, a), d) / l2 }) } S::C(c, r) | S::A(c, r, ..) => polar(c, ang(c, o), r) };
    if let Some(o) = base {
        if on(PER) { for (_, s) in &near { b.add(foot(s, o), PER); } }
        if on(TAN) { for (_, s) in &near { let (c, r, arc) = match *s { S::L(..) => continue, S::C(c, r) => (c, r, None), S::A(c, r, a1, a2) => (c, r, Some((a1, a2))) }; let d = dist(o, c); if d <= r { continue; } let (a, da) = (ang(c, o), acos(r / d)); for t in [a + da, a - da] { if arc.map_or(false, |(x, y)| !on_arc(norm_ang(t), x, y)) { continue; } b.add(polar(c, t, r), TAN); } } }
    }
    if b.b.is_none() && on(NEA) { for (i, s) in &near { let q = closest(s, w); b.add(match &l[*i].cv { Some(k) => k.item().proj(q), None => q }, NEA); } }
    let mut f: Vec<(usize, P, f64)> = Vec::new();
    if b.b.is_none() && far { // con trỏ chạm đối tượng ở xa các điểm bắt: điểm gần nhất của phần đang chạm. Góc phần tư, điểm chèn, nút: phải tới gần
        let mut add = |q: P, k: usize| if on(k) { f.push((k, q, dist(q, w))); }; for &q in &gc { add(q, GCE); }
        for &(i, s) in &hit {
            let e = &l[i]; if !e.one { for k in [END, MID, CEN] { for q in &e.pts { if q.0 == k { add(q.1, k); } } } } else { match s { S::L(a, z) => { add(a, END); add(z, END); add(mid(a, z), MID); } S::C(c, _) => add(c, CEN), S::A(c, r, a1, a2) => { add(c, CEN); add(polar(c, a1, r), END); add(polar(c, a2, r), END); add(mid_arc(c, r, a1, a2), MID); } } }
            let Some(o) = base else { continue }; if e.cv.is_some() || !on(PER) { continue; } let q = foot(&s, o); if dist(q, o) > tol && dist(closest(&s, q), q) <= 1e-6 * tol { add(q, PER); } // chân vuông góc nằm trên chính đối tượng
        }
        f.sort_by(|a, b| cmp(a.2, b.2));
    }
    match b.b { Some((q, k, s)) => out.extend([1.0, q.x, q.y, k as f64, s]), None => out.extend([0.0; 5]) } out.push(f.len() as f64); for (k, q, d) in f { out.extend([k as f64, q.x, q.y, d]); } out.push(cens.len() as f64); for (q, g) in cens { out.extend([q.x, q.y, g as u8 as f64]); } Some(())
}
