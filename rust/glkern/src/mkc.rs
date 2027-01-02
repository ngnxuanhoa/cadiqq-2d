//! Hình cho các lệnh vẽ, sửa bổ sung (js/cmds.js): REVCLOUD, MLINE, ALIGN, CENTERLINE, CENTERMARK, xếp đường kích thước.
//! Số đầu tiên là việc cần làm; không dựng được thì trả danh sách rỗng.
use crate::geo::*;

fn unit(a: P) -> Option<P> { let l = hypot(a.x, a.y); if l > 1e-12 { Some(p(a.x / l, a.y / l)) } else { None } }
fn add(a: P, b: P, k: f64) -> P { p(a.x + b.x * k, a.y + b.y * k) }
fn perp(a: P) -> P { p(-a.y, a.x) }
fn put(o: &mut Vec<f64>, q: P) { o.push(q.x); o.push(q.y); }

pub fn run(v: &[f64], o: &mut Vec<f64>) { o.clear(); if go(v, o).is_none() { o.clear(); } }
fn go(v: &[f64], o: &mut Vec<f64>) -> Option<()> {
    let op = *v.first()?; let v = &v[1..]; if v.iter().any(|x| !x.is_finite()) { return None; }
    match op as i32 { 1 => align(v, o), 2 => cloud(v, o), 3 => mline(v, o), 4 => center(v, o), 5 => mark(v, o), 6 => stack(v, o), _ => None }
}
fn pts(v: &[f64]) -> Vec<P> { v.chunks_exact(2).map(|c| p(c[0], c[1])).collect() }

/// nguồn 1, đích 1, nguồn 2, đích 2, co giãn (0/1) → ma trận sáu số
fn align(v: &[f64], o: &mut Vec<f64>) -> Option<()> {
    let q = pts(v.get(..8)?); let (s, d) = (sub(q[2], q[0]), sub(q[3], q[1])); let (a, b) = (unit(s)?, unit(d)?);
    let k = if *v.get(8)? != 0.0 { hypot(d.x, d.y) / hypot(s.x, s.y) } else { 1.0 }; let (c, n) = (dot(a, b) * k, cross(a, b) * k);
    o.extend([c, n, -n, c, q[1].x - (c * q[0].x - n * q[0].y), q[1].y - (n * q[0].x + c * q[0].y)]); Some(())
}
/// độ dài cung, kín, đảo chiều, các đỉnh → đỉnh x y độ khum. Mỗi cạnh chia đều nên góc của đường gốc còn nguyên; đường kín: cung phồng ra ngoài
fn cloud(v: &[f64], o: &mut Vec<f64>) -> Option<()> {
    let (len, closed, flip) = (*v.first()?, *v.get(1)? != 0.0, *v.get(2)? != 0.0); if !(len > 0.0) { return None; }
    let mut q: Vec<P> = Vec::new(); for c in pts(&v[3..]) { if q.last().map_or(true, |&l| dist(l, c) > 1e-9) { q.push(c); } }
    if closed && q.len() > 1 && dist(q[0], q[q.len() - 1]) < 1e-9 { q.pop(); } let n = q.len(); if n < 2 || (closed && n < 3) { return None; }
    let area: f64 = if closed { let z = q[0]; (0..n).map(|i| cross(sub(q[i], z), sub(q[(i + 1) % n], z))).sum() } else { 1.0 };
    let b = if (area > 0.0) != flip { 0.5 } else { -0.5 }; let m = if closed { n } else { n - 1 };
    let cnt: Vec<f64> = (0..m).map(|i| (dist(q[i], q[(i + 1) % n]) / len).round().max(1.0)).collect(); if cnt.iter().sum::<f64>() > 20000.0 { return None; }
    for i in 0..m { let (a, z, k) = (q[i], q[(i + 1) % n], cnt[i]); for j in 0..k as usize { put(o, lerp(a, z, j as f64 / k)); o.push(b); } }
    if !closed { put(o, q[n - 1]); o.push(0.0); } Some(())
}
/// kín, căn (0 trên, 1 giữa, 2 dưới), tỉ lệ, số đường, độ lệch từng đường, các đỉnh → mỗi đỉnh: điểm, hướng đoạn, hướng vát, độ lệch theo hướng vát
fn mline(v: &[f64], o: &mut Vec<f64>) -> Option<()> {
    let (closed, just, sc, k) = (*v.first()? != 0.0, *v.get(1)?, *v.get(2)?, *v.get(3)? as usize); let of = v.get(4..4 + k)?; if k == 0 { return None; }
    let r = if just == 0.0 { of.iter().cloned().fold(f64::MIN, f64::max) } else if just == 2.0 { of.iter().cloned().fold(f64::MAX, f64::min) } else { 0.0 };
    let q = pts(&v[4 + k..]); let n = q.len(); if n < 2 || (closed && n < 3) { return None; }
    let dir = |i: usize| unit(sub(q[(i + 1) % n], q[i % n]));
    for i in 0..n {
        let last = !closed && i == n - 1; let d = if last { dir(i - 1)? } else { dir(i)? }; let e = if closed || (i > 0 && !last) { dir((i + n - 1) % n)? } else { d };
        let u = perp(d); let m = unit(add(u, perp(e), 1.0)).filter(|m| dot(*m, u) > 1e-3).unwrap_or(u); let c = dot(m, u); // gập ngược hẳn lại: cắt vuông
        put(o, q[i]); put(o, d); put(o, m); for x in of { o.push((x - r) * sc / c); }
    }
    Some(())
}
/// hai đoạn thẳng, phần vượt ra → hai đầu của đường tâm: đường phân giác hai cạnh, hoặc đường giữa khi song song
fn center(v: &[f64], o: &mut Vec<f64>) -> Option<()> {
    let q = pts(v.get(..8)?); let ex = *v.get(8)?; let d1 = unit(sub(q[1], q[0]))?; let mut d2 = unit(sub(q[3], q[2]))?; if dot(d1, d2) < 0.0 { d2 = p(-d2.x, -d2.y); }
    let u = unit(add(d1, d2, 1.0))?;
    let c = match line_line(q[0], q[1], q[2], q[3]).filter(|_| cross(d1, d2).abs() > 1e-9) { Some((t, _)) => lerp(q[0], q[1], t), None => { let w = sub(q[2], q[0]); let n = perp(u); add(q[0], n, dot(w, n) / 2.0) } };
    let t: Vec<f64> = q.iter().map(|&a| dot(sub(a, c), u)).collect(); let (a, b) = (t.iter().cloned().fold(f64::MAX, f64::min), t.iter().cloned().fold(f64::MIN, f64::max)); if b - a < 1e-9 { return None; }
    put(o, add(c, u, a - ex)); put(o, add(c, u, b + ex)); Some(())
}
/// tâm, bán kính, góc trục, nửa dấu cộng, khe hở, phần vượt ra (âm: chỉ dấu cộng) → các đoạn thẳng
fn mark(v: &[f64], o: &mut Vec<f64>) -> Option<()> {
    let (c, r, a, h, g, ex) = (p(*v.first()?, *v.get(1)?), *v.get(2)?, *v.get(3)?, *v.get(4)?, *v.get(5)?, *v.get(6)?); if !(h > 0.0) { return None; }
    for k in 0..2 {
        let u = if k == 0 { p(cos(a), sin(a)) } else { p(-sin(a), cos(a)) }; put(o, add(c, u, -h)); put(o, add(c, u, h));
        if ex >= 0.0 && r + ex > h + g { for s in [1.0, -1.0] { put(o, add(c, u, s * (h + g))); put(o, add(c, u, s * (r + ex))); } }
    }
    Some(())
}
/// bước, rồi khoảng cách có dấu của từng đường kích thước tới đường gốc → khoảng cách mới (giữ phía, giữ thứ tự; các đường trùng nhau đi cùng)
fn stack(v: &[f64], o: &mut Vec<f64>) -> Option<()> {
    let s = *v.first()?; let d = &v[1..]; let mut r = vec![0.0; d.len()];
    for sg in [1.0, -1.0] {
        let mut ix: Vec<usize> = (0..d.len()).filter(|&i| if sg > 0.0 { d[i] >= 0.0 } else { d[i] < 0.0 }).collect(); ix.sort_by(|&a, &b| cmp(d[a].abs(), d[b].abs()));
        let (mut at, mut k) = (0.0, 0.0); for i in ix { let x = d[i].abs(); if x > 1e-9 && x - at > 1e-9 { k += 1.0; at = x; } r[i] = sg * k * s; }
    }
    o.extend(r); Some(())
}
