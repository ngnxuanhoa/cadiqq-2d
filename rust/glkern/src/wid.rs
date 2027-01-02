//! Đa tuyến có bề rộng (trước đây ở js/entities.js, E.PW): các đa giác phủ phần tô, viền, khung bao, bề rộng theo đường gốc (OFFSET).
//! Cùng thứ tự phép tính với bản JS cũ → kết quả trùng từng bit.
use crate::alo::{ang, closest, polar, segs, Seg, V};
use crate::geo::*;
use crate::imp::{grow, sweep, EMPTY};
use crate::spl::{eq, Rd};
use std::collections::HashMap;

/// Đa tuyến: đỉnh, bề rộng đầu / cuối của cạnh đi từ đỉnh, kín
pub struct Pl { pub v: Vec<V>, pub w: Vec<[f64; 2]>, pub closed: bool }
impl Pl { pub fn read(r: &mut Rd) -> Option<Pl> { let closed = r.n()? != 0.0; let l = r.l(5)?; let g = |x: f64| if x > 0.0 { x } else { 0.0 }; Some(Pl { v: l.chunks_exact(5).map(|q| V { p: p(q[0], q[1]), b: q[2] }).collect(), w: l.chunks_exact(5).map(|q| [g(q[3]), g(q[4])]).collect(), closed }) } }
struct R { s: Seg, h: [f64; 2], len: f64, d: Option<P>, l: [P; 2], r: [P; 2], j: Option<[P; 2]>, k: Option<[P; 2]> }
fn push(out: &mut Vec<Vec<P>>, mut q: Vec<P>) { let mut a = 0.0; let mut j = q.len() - 1; for i in 0..q.len() { a += (q[j].x - q[0].x) * (q[i].y - q[0].y) - (q[i].x - q[0].x) * (q[j].y - q[0].y); j = i; } if a.abs() > 0.0 { if a < 0.0 { q.reverse(); } out.push(q); } }
fn quad(out: &mut Vec<Vec<P>>, l0: P, r0: P, r1: P, l1: P) {
    if let Some((t, u)) = line_line(l0, r0, l1, r1) { if t > 1e-9 && t < 1.0 - 1e-9 && u > 1e-9 && u < 1.0 - 1e-9 { let x = lerp(l0, r0, t); push(out, vec![x, l0, l1]); push(out, vec![x, r0, r1]); return; } } // cạnh rất ngắn ở góc: hai đầu cắt nhau → hai tam giác
    let q = [r0, r1, l1, l0]; let c: [f64; 4] = std::array::from_fn(|i| cross(sub(q[i], q[(i + 3) % 4]), sub(q[(i + 1) % 4], q[i]))); let sg = sign(c.iter().fold(0.0, |s, v| s + v));
    match c.iter().position(|v| v * sg < 0.0) { None => push(out, q.to_vec()), Some(k) => { let [a, b, c, d]: [P; 4] = std::array::from_fn(|i| q[(k + i) % 4]); push(out, vec![a, b, c]); push(out, vec![a, c, d]); } } // góc nối rất nhọn: tứ giác lõm → tách tại đỉnh lõm
}
/// Các đa giác lồi ngược chiều kim đồng hồ phủ phần tô. dash: mẫu nét đứt (gen: chạy liền qua các đỉnh). arcs: nhận riêng các cạnh cung (chỉ số đỉnh, nửa bề rộng hai đầu) thay vì đa giác
pub fn polys(e: &Pl, dash: &[f64], gen: bool, mut arcs: Option<&mut Vec<(usize, f64, f64)>>) -> Vec<Vec<P>> {
    let mut out = Vec::new(); let tot: f64 = dash.iter().fold(0.0, |a, v| a + v); let perp = |a: P| p(-a.y, a.x); let mul = |a: P, s: f64| p(a.x * s, a.y * s); let add = |a: P, b: P| p(a.x + b.x, a.y + b.y); let z = [P::default(); 2];
    let mut v: Vec<R> = segs(&e.v, e.closed).into_iter().map(|s| {
        let w = e.w[s.i]; let h = [w[0] / 2.0, w[1] / 2.0]; if let Some((_, r, a1, a2)) = s.arc() { return R { len: r * sweep(a1, a2), s, h, d: None, l: z, r: z, j: None, k: None }; }
        let len = dist(s.a, s.z); let d = mul(sub(s.z, s.a), 1.0 / len); let m = perp(d); R { l: [add(s.a, mul(m, h[0])), add(s.z, mul(m, h[1]))], r: [sub(s.a, mul(m, h[0])), sub(s.z, mul(m, h[1]))], s, h, len, d: Some(d), j: None, k: None }
    }).collect();
    let n = v.len(); if n == 0 { return out; } let miter = -cos(28.0 * std::f64::consts::PI / 180.0); // góc giữa hai cạnh ≤ 28°: AutoCAD không vát góc nối
    if !(tot != 0.0) { for i in 0..n {
        if i == n - 1 && (!e.closed || n < 3) { break; } let k = (i + 1) % n; let (a, b) = (&v[i], &v[k]); let (Some(da), Some(db)) = (a.d, b.d) else { continue }; if !(a.h[1] > 0.0) || !(b.h[0] > 0.0) || !eq(a.s.z, b.s.a, 1e-9) { continue; }
        if cross(da, db).abs() < 1e-9 || dot(da, db) < miter + 1e-9 { continue; } let (Some(l), Some(r)) = (line_line(a.l[0], a.l[1], b.l[0], b.l[1]), line_line(a.r[0], a.r[1], b.r[0], b.r[1])) else { continue }; let q = [lerp(a.l[0], a.l[1], l.0), lerp(a.r[0], a.r[1], r.0)]; v[i].j = Some(q); v[k].k = Some(q);
    } }
    let mut phase = 0.0;
    for r in &v {
        let wide = r.h[0] > 0.0 || r.h[1] > 0.0; let mut parts = vec![(0.0, 1.0)];
        if tot != 0.0 && (gen || r.len >= tot) && r.len / tot < 20000.0 { parts.clear(); let mut at = if gen { -phase } else { 0.0 }; while at < r.len { for (k, d) in dash.iter().enumerate() { let (a, b) = (at.max(0.0), r.len.min(at + d)); if k & 1 == 0 && b > a { parts.push((a / r.len, b / r.len)); } at += d; if at >= r.len { break; } } } }
        if tot != 0.0 { phase = (phase + r.len) % tot; } if !wide { continue; }
        let Some((c, rr, a1, a2)) = r.s.arc() else {
            if tot == 0.0 { let (k, j) = (r.k.unwrap_or([r.l[0], r.r[0]]), r.j.unwrap_or([r.l[1], r.r[1]])); quad(&mut out, k[0], k[1], j[1], j[0]); continue; }
            for (a, b) in parts { quad(&mut out, lerp(r.l[0], r.l[1], a), lerp(r.r[0], r.r[1], a), lerp(r.r[0], r.r[1], b), lerp(r.l[0], r.l[1], b)); } continue;
        };
        if let Some(o) = &mut arcs { o.push((r.s.i, r.h[0], r.h[1])); continue; } let h = |t: f64| r.h[0] + (r.h[1] - r.h[0]) * t;
        let sg = if r.s.b > 0.0 { 1.0 } else { -1.0 }; let sw = sweep(a1, a2) * sg; let a0 = if r.s.b > 0.0 { a1 } else { a2 };
        for (a, b) in parts { let m = (sw.abs() * (b - a) / (TAU / 192.0)).ceil().min(512.0).max(1.0); let mut o: Option<[P; 2]> = None; for k in 0..=m as usize { let t = a + (b - a) * k as f64 / m; let an = a0 + sw * t; let q = [polar(c, an, (rr - h(t)).max(0.0)), polar(c, an, rr + h(t))]; if let Some(x) = o { push(&mut out, vec![x[0], x[1], q[1], q[0]]); } o = Some(q); } }
    }
    out
}
/// Viền phần tô: bỏ cạnh chung của hai đa giác kề nhau (so tới 10 chữ số có nghĩa)
fn outline(v: &[Vec<P>]) -> Vec<[P; 2]> {
    let mut ids: HashMap<[String; 2], usize> = HashMap::new(); let f = |x: f64| format!("{:.9e}", x + 0.0); let mut m: HashMap<(usize, usize), usize> = HashMap::new(); let mut out: Vec<Option<[P; 2]>> = Vec::new();
    for q in v { let k: Vec<usize> = q.iter().map(|a| { let n = ids.len(); *ids.entry([f(a.x), f(a.y)]).or_insert(n) }).collect(); for i in 0..q.len() { let j = (i + 1) % q.len(); let (a, b) = (k[i], k[j]); if a == b { continue; } if let Some(x) = m.remove(&(b, a)) { out[x] = None; } else if let Some(&x) = m.get(&(a, b)) { out[x] = Some([q[i], q[j]]); } else { m.insert((a, b), out.len()); out.push(Some([q[i], q[j]])); } } }
    out.into_iter().flatten().collect()
}
/// Bề rộng cho các cạnh của đa tuyến o sinh ra từ các đa tuyến src: lấy ở chỗ gần nhất của cạnh gốc gần nhất
fn carry(src: &[Pl], o: &Pl, out: &mut Vec<f64>) -> Option<()> {
    let s: Vec<(Seg, [f64; 2])> = src.iter().flat_map(|x| segs(&x.v, x.closed).into_iter().map(|s| { let w = x.w[s.i]; (s, w) })).collect();
    let near = |q: P| { let (mut b, mut d) = (None, f64::INFINITY); for x in &s { let e = dist(q, closest(&x.0.s, q)); if e < d { d = e; b = Some(x); } } b };
    let at = |x: &(Seg, [f64; 2]), q: P| { let t = match x.0.arc() { None => { let v = sub(x.0.z, x.0.a); dot(sub(q, x.0.a), v) / dot(v, v) } Some((c, _, a1, a2)) => { let w = sweep(a1, a2); let t = w.min(norm_ang(ang(c, closest(&x.0.s, q)) - a1 + 1e-12)) / w; if x.0.b < 0.0 { 1.0 - t } else { t } } }; let v = x.1[0] + (x.1[1] - x.1[0]) * t.min(1.0).max(0.0); if v < 1e-12 { 0.0 } else { v } };
    for g in segs(&o.v, o.closed) { let m = match g.arc() { None => p((g.a.x + g.z.x) / 2.0, (g.a.y + g.z.y) / 2.0), Some((c, r, a1, a2)) => polar(c, a1 + sweep(a1, a2) / 2.0, r) }; let x = near(m)?; out.extend([g.i as f64, at(x, g.a), at(x, g.z)]); }
    Some(())
}
/// 1 đa giác (riêng cạnh cung, mẫu liền, số nét, nét…, đa tuyến) → số đa giác, (số đỉnh, x y…)…, (đỉnh, nửa bề rộng hai đầu)… | 2 viền (đa tuyến) → (x1 y1 x2 y2)… | 3 khung bao (đa tuyến) | 4 bề rộng theo đường gốc (n, đa tuyến gốc…, đa tuyến) → (đỉnh, đầu, cuối)… | 5 đường bao (đa tuyến; xem wop.rs) | 6 tam giác phủ phần tô (đa tuyến) → x y…
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if go(inp, out).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>) -> Option<()> {
    let mut r = Rd(inp, 0);
    match r.n()? as i32 {
        1 => { let (sep, gen) = (r.n()? != 0.0, r.n()? != 0.0); let d = r.l(1)?.to_vec(); let e = Pl::read(&mut r)?; let mut a = Vec::new(); let v = polys(&e, &d, gen, if sep { Some(&mut a) } else { None }); out.push(v.len() as f64); for q in &v { crate::spl::pts(out, q); } for x in a { out.extend([x.0 as f64, x.1, x.2]); } }
        2 => for [a, b] in outline(&polys(&Pl::read(&mut r)?, &[], false, None)) { out.extend([a.x, a.y, b.x, b.y]); },
        3 => { let mut b = EMPTY; for q in polys(&Pl::read(&mut r)?, &[], false, None) { for z in q { grow(&mut b, z); } } out.extend(b); }
        4 => { let n = r.n()? as usize; let mut s = Vec::new(); for _ in 0..n { s.push(Pl::read(&mut r)?); } let o = Pl::read(&mut r)?; carry(&s, &o, out)?; }
        6 => for q in polys(&Pl::read(&mut r)?, &[], false, None) { for i in 2..q.len() { out.extend([q[0].x, q[0].y, q[i - 1].x, q[i - 1].y, q[i].x, q[i].y]); } },
        5 => crate::wop::outline(&Pl::read(&mut r)?, out),
        _ => return None,
    }
    Some(())
}
