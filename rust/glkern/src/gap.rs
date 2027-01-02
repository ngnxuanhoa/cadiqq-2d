//! Nối khe hở của đường bao (HPGAPTOL): từ mỗi đầu nét lơ lửng kéo dài tới nét khác (tới 2·tol như AutoCAD) hoặc tới chỗ gặp phần kéo dài của đầu kia,
//! không được thì nối thẳng sang đầu kia hay sang chỗ gần nhất.
//! Nhập: tol, số nét, mỗi nét 8 số như hb.rs [0 đoạn / 1 cung, -, ax ay bx by | cx cy r a1 a2 đủ vòng]
//! Ra: mỗi nét nối 6 số: 0 x1 y1 x2 y2 0 | 1 cx cy r a1 a2
use crate::hb::*;
use std::collections::HashMap;
type Map<K, V> = HashMap<K, V, core::hash::BuildHasherDefault<Fx>>;

/// Đầu nét: điểm, nét, đầu nào (false: đầu đầu), các nét ở gần
struct End { p: P, i: usize, s: bool, near: Vec<u32> }
fn line(a: P, b: P) -> Prim { Prim { arc: false, src: 0.0, a, b, c: pt(0.0, 0.0), r: 0.0, a1: 0.0, a2: 0.0, full: false } }
fn arc(c: P, r: f64, a1: f64, a2: f64) -> Prim { Prim { arc: true, src: 0.0, a: c, b: c, c, r, a1, a2, full: false } }
fn ends(q: &Prim) -> [P; 2] { if q.arc { [polar(q.c, q.a1, q.r), polar(q.c, q.a2, q.r)] } else { [q.a, q.b] } }
fn unit(a: P, b: P) -> P { norm(sub(a, b)) }
/// Điểm gần p nhất trên nét q
fn closest(q: &Prim, p: P) -> P {
    if !q.arc { let v = sub(q.b, q.a); let t = (dot(sub(p, q.a), v) / dot(v, v)).min(1.0).max(0.0); return lerp(q.a, q.b, t); }
    let a = ang(q.c, p); if q.full || ang_on_arc(a, q.a1, q.a2, 1e-9) { return polar(q.c, a, q.r); }
    let [u, w] = ends(q); if dist(p, u) < dist(p, w) { u } else { w }
}
/// Khoảng cách dọc theo nét từ p tới o
fn along(q: &Prim, p: P, o: P) -> f64 { if q.arc { q.r * (((ang(q.c, p) - ang(q.c, o) + 3.0 * PI) % TAU + TAU) % TAU - PI).abs() } else { dist(p, o) } }
/// Phần kéo dài thêm một đoạn l
fn ext(q: &Prim, d: &End, l: f64) -> Prim {
    if !q.arc { let u = unit(d.p, if d.s { q.a } else { q.b }); return line(d.p, pt(d.p.x + u.x * l, d.p.y + u.y * l)); }
    let w = (l / q.r).min(max0(TAU - sweep(q.a1, q.a2) - 1e-9)); if d.s { arc(q.c, q.r, q.a2, q.a2 + w) } else { arc(q.c, q.r, q.a1 - w, q.a1) }
}
fn dir(q: &Prim, d: &End) -> P { if !q.arc { return unit(d.p, if d.s { q.a } else { q.b }); } let n = unit(d.p, q.c); if d.s { pt(-n.y, n.x) } else { pt(n.y, -n.x) } }
/// Một cách nối: điểm phạt, các đầu dùng tới, đoạn thẳng nối hoặc các phần kéo dài tới điểm x
struct Cand { w: f64, a: usize, b: usize, line: Option<(P, P)>, seg: [(usize, P); 2], ns: usize }
const NO: usize = usize::MAX;

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); let (tol, n) = (inp[0], inp[1] as usize); let mut ps: Vec<Prim> = Vec::with_capacity(n);
    for d in inp[2..2 + 8 * n].chunks_exact(8) { if d[2..8].iter().all(|v| v.is_finite()) { ps.push(if d[0] == 0.0 { line(pt(d[2], d[3]), pt(d[4], d[5])) } else { Prim { full: d[7] != 0.0, ..arc(pt(d[2], d[3]), d[4], d[5], d[6]) } }); } }
    // đầu chỉ thuộc đúng một nét
    let key = |p: P| ((js_round(p.x * 1e5) + 0.0).to_bits(), (js_round(p.y * 1e5) + 0.0).to_bits());
    let mut at: Map<(u64, u64), usize> = Default::default(); let mut v: Vec<Option<End>> = Vec::new();
    for (i, q) in ps.iter().enumerate() { if q.full { continue; } for (s, &p) in ends(q).iter().enumerate() { match at.entry(key(p)) { std::collections::hash_map::Entry::Occupied(k) => v[*k.get()] = None, std::collections::hash_map::Entry::Vacant(e) => { e.insert(v.len()); v.push(Some(End { p, i, s: s == 1, near: Vec::new() })); } } } }
    let mut ds: Vec<End> = v.into_iter().flatten().collect(); if ds.is_empty() { return; } drop(at);
    // nét gần mỗi đầu: lưới ô cho các đầu, từng nét chỉ xét các đầu quanh nó
    let (w, g) = (2.0 * tol, 4.0 * tol); let fl = |x: f64| (x / g).floor() as i64; let mut cell: Map<(i64, i64), Vec<u32>> = Default::default();
    for (k, d) in ds.iter().enumerate() { cell.entry((fl(d.p.x), fl(d.p.y))).or_default().push(k as u32); }
    for (i, q) in ps.iter().enumerate() {
        let (x0, x1, y0, y1) = if q.arc { (q.c.x - q.r, q.c.x + q.r, q.c.y - q.r, q.c.y + q.r) } else { (q.a.x.min(q.b.x), q.a.x.max(q.b.x), q.a.y.min(q.b.y), q.a.y.max(q.b.y)) };
        let (x0, x1, y0, y1) = (x0 - w, x1 + w, y0 - w, y1 + w); let (cx0, cx1, cy0, cy1) = (fl(x0), fl(x1), fl(y0), fl(y1));
        let mut hit = |k: u32| { let d = &mut ds[k as usize]; if d.i != i && d.p.x >= x0 && d.p.x <= x1 && d.p.y >= y0 && d.p.y <= y1 { d.near.push(i as u32); } };
        if (cx1 as f64 - cx0 as f64 + 1.0) * (cy1 as f64 - cy0 as f64 + 1.0) > cell.len() as f64 { for k in 0..cell.values().map(|l| l.len()).sum::<usize>() { hit(k as u32); } }
        else { for x in cx0..=cx1 { for y in cy0..=cy1 { if let Some(l) = cell.get(&(x, y)) { for &k in l { hit(k); } } } } }
    }
    let eps = 1e-6 * tol; let (mut lc, mut cc) = (Vec::new(), Vec::new()); let mut xs: Vec<P> = Vec::new();
    // bỏ đầu nằm trên nét khác, và mẩu thừa ngắn vượt quá chỗ giao
    let keep: Vec<bool> = ds.iter().map(|d| !d.near.iter().any(|&i| { let (q, r) = (&ps[i as usize], &ps[d.i]); if dist(closest(q, d.p), d.p) <= eps.max(1e-7) { return true; } xs.clear(); prim_int(r, q, &mut xs, &mut lc, &mut cc); xs.iter().any(|&x| along(r, d.p, x) <= w && dist(x, d.p) > eps) })).collect();
    let mut by: Vec<[u32; 2]> = vec![[u32::MAX; 2]; ps.len()]; for (k, d) in ds.iter().enumerate() { if keep[k] { let b = &mut by[d.i]; let j = (b[0] != u32::MAX) as usize; b[j] = k as u32; } }
    let e0 = 1e-6 * (tol + 1.0);
    // đầu nét còn lơ lửng nằm ngay tại p
    let at = |p: P| -> usize { for x in fl(p.x - e0)..=fl(p.x + e0) { for y in fl(p.y - e0)..=fl(p.y + e0) { if let Some(l) = cell.get(&(x, y)) { for &f in l { if keep[f as usize] && dist(ds[f as usize].p, p) <= e0 { return f as usize; } } } } } NO };
    let mut cs: Vec<Cand> = Vec::new(); let z = (NO, pt(0.0, 0.0)); let far = tol * (1.0 + 1e-9);
    for (k, d) in ds.iter().enumerate() {
        if !keep[k] { continue; } let q = &ps[d.i]; let (e, u) = (ext(q, d, w), dir(q, d));
        let facing = |f: &End| { let (v, o) = (dir(&ps[f.i], f), sub(f.p, d.p)); dot(u, v) < -1.0 + 1e-9 && (u.x * o.y - u.y * o.x).abs() <= e0 };
        let mut best: Option<(f64, P, usize)> = None; let mut cand = |x: P, f: usize| { let c = along(q, d.p, x); if c > eps && c <= w * (1.0 + 1e-9) && best.map_or(true, |b| c < b.0) { best = Some((c, x, f)); } };
        for &i in &d.near {
            let r = &ps[i as usize]; xs.clear(); prim_int(&e, r, &mut xs, &mut lc, &mut cc); for &x in &xs { cand(x, at(x)); }
            if !r.full { for o in ends(r) { if dist(closest(&e, o), o) <= e0 { cand(o, at(o)); } } }
        }
        if let Some((c, x, f)) = best { if !(f != NO && facing(&ds[f]) && c > far) { cs.push(Cand { w: 0.45 * c, a: k, b: f, line: None, seg: [(k, x), z], ns: 1 }); } }
        for &i in &d.near { for &f in &by[i as usize] { // hai đầu của cùng một cung: để hở, như AutoCAD
            if f == u32::MAX { continue; } let f = f as usize; let o = &ds[f]; if o.i == d.i { continue; }
            let l = dist(d.p, o.p); if l <= far && l > eps { cs.push(Cand { w: l, a: k, b: f, line: Some((d.p, o.p)), seg: [z, z], ns: 0 }); }
            if l <= w * core::f64::consts::SQRT_2 { xs.clear(); prim_int(&ext(q, d, far), &ext(&ps[o.i], o, far), &mut xs, &mut lc, &mut cc); for &x in &xs { let c = along(q, d.p, x) + along(&ps[o.i], o.p, x); if c > eps { cs.push(Cand { w: 0.45 * c, a: k, b: f, line: None, seg: [(k, x), (f, x)], ns: 2 }); } } }
        } }
        for &i in &d.near { let x = closest(&ps[i as usize], d.p); let l = dist(x, d.p); if l > eps && l <= far && at(x) == NO { cs.push(Cand { w: 1.5 * l, a: k, b: NO, line: Some((d.p, x)), seg: [z, z], ns: 0 }); } }
    }
    cs.sort_by(|a, b| js_cmp(a.w, b.w)); let mut used = vec![false; ds.len()];
    for c in &cs {
        if used[c.a] || (c.b != NO && used[c.b]) { continue; } used[c.a] = true; if c.b != NO { used[c.b] = true; }
        if let Some((a, b)) = c.line { out.extend([0.0, a.x, a.y, b.x, b.y, 0.0]); continue; }
        for &(k, x) in &c.seg[..c.ns] {
            let d = &ds[k]; let q = &ps[d.i]; if dist(d.p, x) <= 1e-9 { continue; }
            if !q.arc { out.extend([0.0, d.p.x, d.p.y, x.x, x.y, 0.0]); } else { let t = norm_ang(ang(q.c, x)); out.extend([1.0, q.c.x, q.c.y, q.r, if d.s { q.a2 } else { t }, if d.s { t } else { q.a1 }]); }
        }
    }
}
