//! Phần tính của đọc, ghi DXF / DWG: hình đường đôi (MLINE), đa tuyến nằm nghiêng, cao độ đỉnh điều khiển của spline "Fit", chia điểm spline, ghép nút hai mạng ràng buộc.
use crate::{geo::*, spl::{Rd, Sp}};
use std::collections::HashMap;
use std::f64::consts::PI;

/// 0 đường đôi | 1 đa tuyến nghiêng | 2 cao độ đỉnh điều khiển | 3 chia điểm spline | 4 ghép nút (xem từng hàm). Rỗng: không làm được
pub fn run(inp: &[f64], o: &mut Vec<f64>) { o.clear(); let mut r = Rd(inp, 1); let k = match inp.first() { Some(k) => *k as i32, None => return }; if (match k { 0 => mline(&mut r, o), 1 => tilt(&mut r, o), 2 => zfit(&mut r, o), 3 => bspl(&mut r, o), _ => pair(&mut r, o) }).is_none() { o.clear(); } }

/// Đỉnh của đường đôi: điểm, hướng đoạn, hướng vát, từng đường thành phần: [độ lệch theo hướng vát, các chỗ ngắt…]
struct Vx<'a> { p: P, d: P, m: P, e: Vec<&'a [f64]> }
impl Vx<'_> { fn at(&self, k: usize) -> P { let s = z(self.e.get(k).and_then(|e| e.first()).copied()); p(self.p.x + self.m.x * s, self.p.y + self.m.y * s) } }
fn z(x: Option<f64>) -> f64 { x.filter(|x| !x.is_nan()).unwrap_or(0.0) }
/// Vào: cờ của đối tượng, cờ của kiểu, có màu tô, số đỉnh, từng đỉnh: p d m, số đường, (n, n số)…. Ra: 1 tô: n, x y… | 2 đa tuyến: đường, kín, n, x y… | 3 đoạn: đường, x1 y1 x2 y2 | 4 cung (nắp tròn): đường, tâm, r, a1, a2 (đường −1: không có)
fn mline(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let (fl, sf, fill, n) = (r.n()? as i32, r.n()? as i32, r.n()? != 0.0, r.n()? as usize); let inp = r.0; let mut vs: Vec<Vx> = vec![]; for _ in 0..n { let (q, d, m) = (r.p()?, r.p()?, r.p()?); let k = r.n()? as usize; let mut e = vec![]; for _ in 0..k { let n = r.n()? as usize; e.push(inp.get(r.1..r.1 + n)?); r.1 += n; } vs.push(Vx { p: q, d, m, e }); } if n == 0 { return None; }
    let closed = fl & 2 != 0; let ok = |q: P| q.x.is_finite() && q.y.is_finite(); let nl = vs.iter().map(|v| v.e.len()).max()?; let of: Vec<f64> = vs[0].e.iter().map(|e| z(e.first().copied())).collect();
    let pick = |f: fn(f64, f64) -> bool| { let mut b: Option<usize> = None; for (i, &x) in of.iter().enumerate() { if b.is_none_or(|j| f(x, of[j])) { b = Some(i); } } b }; let (kx, kn) = (pick(|a, b| a > b), pick(|a, b| a < b)); // hai đường ngoài cùng
    if sf & 1 != 0 && fill && kx != kn { let (a, b) = (kx?, kn?); o.extend([1.0, 2.0 * n as f64]); for q in vs.iter().map(|v| v.at(a)).chain(vs.iter().rev().map(|v| v.at(b))) { o.extend([q.x, q.y]); } } // tô nền vẽ trước, nằm dưới
    for k in 0..nl {
        if vs.iter().all(|v| v.e.get(k).is_none_or(|e| e.len() <= 2 && z(e.get(1).copied()).abs() < 1e-9)) { // không ngắt: một đa tuyến liền (mẫu nét chạy liên tục qua các đỉnh)
            let l: Vec<P> = vs.iter().map(|v| v.at(k)).collect(); if l.iter().all(|&q| ok(q)) { o.extend([2.0, k as f64, closed as u8 as f64, n as f64]); for q in l { o.extend([q.x, q.y]); } } continue;
        }
        for j in 0..if closed { n } else { n - 1 } {
            let (v, w) = (&vs[j], &vs[(j + 1) % n]); let e = v.e.get(k).copied().unwrap_or(&[0.0]); let (b, c) = (v.at(k), w.at(k)); let len = (c.x - b.x) * v.d.x + (c.y - b.y) * v.d.y; // độ dài theo hướng đoạn
            let mut q = 1; while q < e.len().max(2) { let last = q + 1 >= e.len(); let (s, t) = (z(e.get(q).copied()), if last { len } else { e[q + 1] }); q += 2; if !(t > s + 1e-12) { continue; } let at = |t: f64| p(b.x + v.d.x * t, b.y + v.d.y * t); let (x, y) = (at(s), if last { c } else { at(t) }); if ok(x) && ok(y) { o.extend([3.0, k as f64, x.x, x.y, y.x, y.y]); } }
        }
    }
    // nét vát ở các đỉnh giữa, nắp đầu / cuối (đoạn nối hai đường ngoài cùng hoặc nửa vòng tròn)
    let (Some(x), Some(y)) = (kx, kn) else { return Some(()) }; if x == y { return Some(()); }
    let mut cap = |v: &Vx, sq: bool, round: bool, out: f64| { let (a, b) = (v.at(x), v.at(y)); if !ok(a) || !ok(b) { return; } if sq { o.extend([3.0, x as f64, a.x, a.y, b.x, b.y]); }
        if round { let c = p((a.x + b.x) / 2.0, (a.y + b.y) / 2.0); let (aa, ab) = (atan2(a.y - c.y, a.x - c.x), atan2(b.y - c.y, b.x - c.x)); let m = aa + PI / 2.0; let fw = (cos(m) * v.d.x + sin(m) * v.d.y) * out > 0.0; let (s, e) = if fw { (aa, ab) } else { (ab, aa) }; o.extend([4.0, x as f64, c.x, c.y, hypot(a.x - b.x, a.y - b.y) / 2.0, s, e]); } }; // giữa cung nằm phía ngoài
    if sf & 2 != 0 { for v in if closed { &vs[..] } else { &vs[1.min(n)..(n - 1).max(1)] } { cap(v, true, false, 1.0); } }
    if !closed { if fl & 4 == 0 { cap(&vs[0], sf & 16 != 0, sf & 64 != 0, -1.0); } if fl & 8 == 0 { cap(&vs[n - 1], sf & 256 != 0, sf & 1024 != 0, 1.0); } } Some(())
}
/// Vào: ba trục của mặt phẳng (ax, ay, n: 9 số), cao độ trong mặt phẳng, kín, đỉnh (n, x y b…). Ra: x y z từng đỉnh; đoạn cung chia nhỏ (hình chiếu không còn là cung tròn)
fn tilt(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let mut a = [0.0; 9]; for x in &mut a { *x = r.n()?; } let (el, cl) = (r.n()?, r.n()? != 0.0); let q = r.l(3)?; let n = q.len() / 3; let mut put = |x: f64, y: f64| { for i in 0..3 { o.push(a[i] * x + a[3 + i] * y + a[6 + i] * el); } };
    for k in 0..n {
        let (s, e) = (&q[k * 3..], &q[(k + 1) % n * 3..]); let b = s[2]; put(s[0], s[1]); if b == 0.0 || b.is_nan() || (k == n - 1 && !cl) { continue; } let h = hypot(e[0] - s[0], e[1] - s[1]); if !(h > 0.0) { continue; }
        let w = 4.0 * atan(b); let m = (w.abs() / (PI / 48.0)).ceil().max(4.0); let r = h / (2.0 * sin(w / 2.0)); let am = atan2(e[1] - s[1], e[0] - s[0]) + PI / 2.0 - w / 2.0; let c = p(s[0] + r * cos(am), s[1] + r * sin(am)); for j in 1..m as usize { let t = am + PI + (w * j as f64) / m; put(c.x + r * cos(t), c.y + r * sin(t)); }
    } Some(())
}
/// Spline chỉ có điểm đi qua: cao độ đỉnh điều khiển sao cho đường cong đi đúng cao độ các điểm. Vào: bậc, nút, cao độ các điểm. Ra: cao độ từng đỉnh
fn zfit(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let dg = r.n()? as usize; let k = r.l(1)?.to_vec(); let h = r.l(1)?.to_vec(); let m = h.len(); let mut us: Vec<f64> = vec![]; for &x in &k { if !us.contains(&x) { us.push(x); } } if us.len() != m || m < 2 || !(1..=60).contains(&dg) || k.len() != m + 2 + dg + 1 || m + 2 <= dg { return None; }
    let mut c = vec![h[0]]; c.extend(&h); c.push(h[m - 1]); c[1] = h[0] + (h[1] - h[0]) / 3.0; c[m] = h[m - 1] - (h[m - 1] - h[m - 2]) / 3.0;
    for _ in 0..80 { let s = Sp::new(dg, k.clone(), c.iter().map(|&z| p(z, 0.0)).collect(), None); let mut w = 0.0f64; for i in 1..m - 1 { let d = h[i] - s.at(us[i]).x; c[i + 1] += d; w = w.max(d.abs()); } if w < 1e-9 { break; } } o.extend(c); Some(())
}
/// Spline → điểm chia đều theo tham số (de Boor). Vào: bậc, nút, đỉnh. Ra: x y…
fn bspl(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    let dg = r.n()? as usize; let t = r.l(1)?.to_vec(); let c = r.pts()?; let n = c.len(); if n < 2 || t.len() != n + dg + 1 { return None; } let g = |i: usize| t.get(i).copied().unwrap_or(f64::NAN); let (t0, t1) = (g(dg), g(n)); let st = (n * 12).max(32); let mut d = vec![P::default(); dg + 1];
    for s in 0..=st { let u = if s == st { t1 - 1e-10 } else { t0 + (t1 - t0) * s as f64 / st as f64 }; let mut k = dg; while k + 1 < n && u >= t[k + 1] { k += 1; } for j in 0..=dg { d[j] = c.get(k - dg + j).copied().unwrap_or(p(f64::NAN, f64::NAN)); }
        for r in 1..=dg { for j in (r..=dg).rev() { let i = k - dg + j; let (ti, tj) = (g(i), g(i + dg - r + 1)); let e = tj - ti; let a = if e == 0.0 { 0.0 } else { (u - ti) / e }; d[j] = p((1.0 - a) * d[j - 1].x + a * d[j].x, (1.0 - a) * d[j - 1].y + a * d[j].y); } } o.extend([d[dg].x, d[dg].y]); } Some(())
}
/// Ghép nút hai mạng theo cấu trúc: nhãn đầu rồi sáu lượt tinh dần theo nhãn các nút nối tới; ghép từ lượt tinh nhất trở về. Vào: hai lần (số nút, từng nút: mã, nhãn, nút chủ, số nối, mã nối…). Ra: với mỗi nút của mạng sau, chỉ số nút mạng trước (−1: không có)
fn pair(r: &mut Rd, o: &mut Vec<f64>) -> Option<()> {
    struct N { id: u64, lab: usize, own: u64, con: Vec<u64> } let mut g: Vec<Vec<N>> = vec![]; for _ in 0..2 { let n = r.n()? as usize; let mut l = vec![]; for _ in 0..n { l.push(N { id: r.n()?.to_bits(), lab: r.n()? as usize, own: r.n()?.to_bits(), con: r.l(1)?.iter().map(|x| x.to_bits()).collect() }); } g.push(l); }
    let mut hist: Vec<[Vec<usize>; 2]> = vec![]; let labs = |g: &[Vec<N>]| [0, 1].map(|i| g[i].iter().map(|n| n.lab).collect::<Vec<_>>());
    for _ in 0..6 { hist.push(labs(&g)); let mut code: HashMap<(usize, Vec<usize>, usize), usize> = HashMap::new(); for l in &mut g { let by: HashMap<u64, usize> = l.iter().map(|n| (n.id, n.lab)).collect(); let of = |i: &u64| by.get(i).copied().unwrap_or(0); for n in l { let mut c: Vec<usize> = n.con.iter().map(of).collect(); c.sort_unstable(); let k = code.len() + 1; n.lab = *code.entry((n.lab, c, of(&n.own))).or_insert(k); } } }
    let mut to = vec![-1.0; g[1].len()]; let mut used = vec![false; g[0].len()];
    for h in hist[1..].iter().rev() { let mut by: HashMap<usize, std::collections::VecDeque<usize>> = HashMap::new(); for (i, &v) in h[0].iter().enumerate() { if !used[i] { by.entry(v).or_default().push_back(i); } } for (j, v) in h[1].iter().enumerate() { if to[j] < 0.0 { if let Some(i) = by.get_mut(v).and_then(|l| l.pop_front()) { to[j] = i as f64; used[i] = true; } } } }
    o.extend(to); Some(())
}
