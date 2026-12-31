//! AUTOCONSTRAIN: dò các ràng buộc mà hình đang gần thoả (js/constraint.js, `auto`). Bộ giải (cons.rs) nhận lần lượt rồi giải.
//!
//! Vào: dung sai khoảng cách, sin của dung sai góc, cờ (1 tiếp tuyến phải chạm, 2 vuông góc phải gặp nhau, 4 bằng nhau, 8 điểm trên nét, 16 xét thẳng hàng trước điểm trên nét, 32 xét tiếp điểm của hai cung);
//! số điểm, (đối tượng, trong khối, x, y)…; số cạnh thẳng, (đối tượng, trong khối, x1, y1, x2, y2)…; số nét cong, (đối tượng, trong khối, loại 0 tròn / 1 cung / 2 elip, tâm, bán kính, góc đầu, cuối, trục lớn, tỉ số)…; số spline, (đối tượng, bậc, nút, đỉnh, trọng số)….
//! Nét trong khối: điểm khác nằm lên; khối là hình cứng nên mỗi cạnh ngoài khối, mỗi khối khác chỉ lấy một ràng buộc phương với nó. Ra: (loại, i, j)… theo thứ tự dò: xem `CO`…`EQK`.
use crate::geo::*;
use crate::hat::Rd;
use crate::spl::Sp;
use std::collections::HashMap;

const CO: f64 = 0.0; const PCL: f64 = 1.0; const PCK: f64 = 2.0; const COL: f64 = 3.0; const PAR: f64 = 4.0; const PER: f64 = 5.0; const TLK: f64 = 6.0; const TKK: f64 = 7.0; const CONC: f64 = 8.0; const HOR: f64 = 9.0; const VER: f64 = 10.0; const EQL: f64 = 11.0; const EQK: f64 = 12.0; const PCS: f64 = 13.0;
struct Pt { e: usize, kid: bool, q: P }
struct Ln { e: usize, kid: bool, a: P, b: P, l: f64, d: P }
struct Cv { e: usize, kid: bool, t: u8, c: P, r: f64, a1: f64, a2: f64, m: P, k: f64 }
fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }
fn ang(c: P, q: P) -> f64 { atan2(q.y - c.y, q.x - c.x) }
impl Ln {
    fn off(&self, q: P) -> f64 { (self.d.x * (q.y - self.a.y) - self.d.y * (q.x - self.a.x)).abs() }
    fn along(&self, q: P) -> f64 { (q.x - self.a.x) * self.d.x + (q.y - self.a.y) * self.d.y }
    /// Hai đoạn gặp nhau: giao điểm nằm trên cả hai
    fn meets(&self, o: &Ln, tol: f64) -> bool { let (z, w) = (cross(self.d, o.d), sub(o.a, self.a)); let (t, u) = (cross(w, o.d) / z, cross(w, self.d) / z); t >= -tol && t <= self.l + tol && u >= -tol && u <= o.l + tol }
}
impl Cv {
    /// Tiếp điểm q (nằm trên đường tròn chứa cung) thuộc cung
    fn holds(&self, q: P) -> bool { if self.t != 1 { return true; } let s = sweep(self.a1, ang(self.c, q)); !(s > sweep(self.a1, self.a2) + 1e-3 && s < TAU - 1e-3) }
    /// Điểm q nằm trên nét, cách xa hai đầu hơn tol
    fn inner(&self, q: P, tol: f64) -> bool {
        let w = sub(q, self.c);
        if self.t < 2 { if (hypot(w.x, w.y) - self.r).abs() > tol { return false; } if self.t == 0 { return true; } return self.within(ang(self.c, q)) && [self.a1, self.a2].iter().all(|a| dist(q, p(self.c.x + self.r * cos(*a), self.c.y + self.r * sin(*a))) > tol); }
        let a = hypot(self.m.x, self.m.y); let b = a * self.k; if !(a > 0.0 && b > 0.0) { return false; } let (u, v) = (dot(w, self.m) / a, cross(self.m, w) / a); let (x, y) = (u / a, v / b);
        let f = x * x + y * y - 1.0; let g = 2.0 * hypot(x / a, y / b); if !(g > 0.0) || f.abs() / g > tol { return false; } // khoảng cách bậc nhất tới elip
        let s = sweep(self.a1, self.a2); if s > TAU - 1e-9 { return true; } self.within(atan2(y, x)) && [self.a1, self.a2].iter().all(|t| { let (c, n) = (cos(*t), sin(*t) * self.k); dist(q, p(self.c.x + self.m.x * c - self.m.y * n, self.c.y + self.m.y * c + self.m.x * n)) > tol })
    }
    fn within(&self, a: f64) -> bool { norm_ang(a - self.a1) <= sweep(self.a1, self.a2) }
}
/// Các nhóm điểm đã trùng nhau
struct Sets { up: Vec<usize>, own: Vec<Vec<usize>> }
impl Sets { fn root(&self, mut i: usize) -> usize { while self.up[i] != i { i = self.up[i]; } i } }

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); let mut r = Rd { v: inp, i: 0 }; let (tol, sa, fl) = (r.n(), r.n(), r.u()); let on = |b: usize| fl & b != 0; let cap = inp.len();
    let pts: Vec<Pt> = (0..r.u().min(cap)).map(|_| Pt { e: r.u(), kid: r.n() != 0.0, q: r.p() }).collect();
    let ln: Vec<Ln> = (0..r.u().min(cap)).map(|_| { let (e, kid, a, b) = (r.u(), r.n() != 0.0, r.p(), r.p()); let l = dist(a, b); let l = if l == 0.0 || l.is_nan() { 1.0 } else { l }; Ln { e, kid, a, b, l, d: p((b.x - a.x) / l, (b.y - a.y) / l) } }).collect();
    let cv: Vec<Cv> = (0..r.u().min(cap)).map(|_| Cv { e: r.u(), kid: r.n() != 0.0, t: r.u() as u8, c: r.p(), r: r.n(), a1: r.n(), a2: r.n(), m: r.p(), k: r.n() }).collect();
    let sps: Vec<(usize, Sp, [f64; 4], [P; 2])> = (0..r.u().min(cap)).filter_map(|_| {
        let (e, d) = (r.u(), r.u()); let k: Vec<f64> = (0..r.u().min(cap)).map(|_| r.n()).collect(); let c: Vec<P> = (0..r.u().min(cap)).map(|_| r.p()).collect(); let w: Vec<f64> = (0..r.u().min(cap)).map(|_| r.n()).collect();
        if d == 0 || c.len() <= d || k.len() != c.len() + d + 1 { return None; } let w = if w.len() == c.len() { Some(w) } else { None }; let s = Sp::new(d, k, c, w); let (b, u) = (s.bbox(), s.dom()); let z = [s.at(u.0), s.at(u.1)]; Some((e, s, b, z))
    }).collect();
    let mut put = |k: f64, i: usize, j: usize| out.extend([k, i as f64, j as f64]);

    // điểm trùng nhau: chia ô cỡ dung sai, mỗi điểm chỉ hỏi các điểm đứng trước ở 9 ô quanh nó
    let sz = tol.max(1e-9); let cell = |q: P| ((q.x / sz).floor() as i64, (q.y / sz).floor() as i64); let mut grid: HashMap<(i64, i64), Vec<usize>> = HashMap::new(); let mut s = Sets { up: (0..pts.len()).collect(), own: (0..pts.len()).map(|i| vec![i]).collect() };
    let mut near = vec![]; for (i, q) in pts.iter().enumerate() {
        let (x, y) = cell(q.q); near.clear(); for u in -1..=1i64 { for v in -1..=1i64 { if let Some(l) = grid.get(&(x.saturating_add(u), y.saturating_add(v))) { near.extend_from_slice(l); } } } near.sort_unstable(); near.dedup();
        for &j in &near {
            let o = &pts[j]; if o.e == q.e || !(dist(o.q, q.q) <= tol) { continue; } let (a, b) = (s.root(i), s.root(j)); if a == b { continue; }
            if (q.kid || o.kid) && s.own[a].iter().any(|&m| s.own[b].iter().any(|&n| pts[m].e == pts[n].e)) { continue; } // nhóm đã có một điểm của chính khối này
            put(CO, j, i); s.up[a] = b; let m = std::mem::take(&mut s.own[a]); s.own[b].extend(m);
        }
        grid.entry((x, y)).or_default().push(i);
    }

    let (mut col, mut par, mut per, mut hv, mut tn, mut cc, mut eq) = (vec![], vec![], vec![], vec![], vec![], vec![], vec![]); let own: Vec<usize> = (0..ln.len()).filter(|&i| !ln[i].kid).collect(); let crv: Vec<usize> = (0..cv.len()).filter(|&i| !cv[i].kid).collect();
    let flat = |d: &Ln, q: &Ln| cross(d.d, q.d).abs() <= sa && q.off(d.a) <= tol && q.off(d.b) <= tol;
    let most = if own.len() > 600 { 4 } else { usize::MAX }; // rất nhiều cạnh: vài cạnh đứng trước là đủ, các cặp còn lại suy ra từ chúng
    for (n, &i) in own.iter().enumerate() {
        let d = &ln[i]; let (mut a, mut b) = (0, 0);
        for &j in &own[..n] { if a >= most && b >= most { break; } let q = &ln[j]; if cross(d.d, q.d).abs() <= sa { if flat(d, q) { col.push((COL, j, i)); } else if a < most { a += 1; par.push((PAR, j, i)); } } else if dot(d.d, q.d).abs() <= sa && !(on(2) && !d.meets(q, tol)) { if b < most { b += 1; per.push((PER, j, i)); } } }
        if d.d.y.abs() <= sa { hv.push((HOR, i, 0)); } else if d.d.x.abs() <= sa { hv.push((VER, i, 0)); }
        for &j in &crv { let k = &cv[j]; if k.t == 2 || (d.off(k.c) - k.r).abs() > tol { continue; } if on(1) { let t = d.along(k.c); if t < -tol || t > d.l + tol || !k.holds(p(d.a.x + d.d.x * t, d.a.y + d.d.y * t)) { continue; } } tn.push((TLK, i, j)); }
    }
    // cạnh trong khối: các cạnh của một khối đứng liền nhau
    let mut blk: Vec<(usize, Vec<usize>)> = vec![]; for (i, l) in ln.iter().enumerate() { if l.kid { match blk.last_mut() { Some(b) if b.0 == l.e => b.1.push(i), _ => blk.push((l.e, vec![i])) } } }
    let mut turn = |d: &Ln, i: usize, b: &[usize], full: bool| {
        if full { if let Some(&j) = b.iter().find(|&&j| flat(d, &ln[j])) { col.push((COL, j, i)); return; } }
        for &j in b { let q = &ln[j]; if cross(d.d, q.d).abs() <= sa { par.push((PAR, j, i)); return; } if dot(d.d, q.d).abs() <= sa && !(on(2) && !d.meets(q, tol)) { per.push((PER, j, i)); return; } }
    };
    for &i in &own { for b in &blk { turn(&ln[i], i, &b.1, on(16)); } }
    for (n, b) in blk.iter().enumerate() { let i = b.1[0]; for a in &blk[..n] { turn(&ln[i], i, &a.1, false); } }
    for (n, &i) in crv.iter().enumerate() { let k = &cv[i]; for &j in &crv[..n] {
        let (q, d) = (&cv[j], dist(cv[j].c, k.c)); if d <= tol { cc.push((CONC, j, i)); continue; } if q.t == 2 || k.t == 2 || (d - q.r - k.r).abs() > tol { continue; }
        if on(32) { let g = ang(k.c, q.c); let z = p(k.c.x + k.r * cos(g), k.c.y + k.r * sin(g)); if !k.holds(z) || !q.holds(z) { continue; } } tn.push((TKK, j, i));
    } }
    if on(4) {
        let mut same = |k: f64, l: Vec<(usize, f64)>| { let mut h: Vec<(usize, f64)> = vec![]; for (i, v) in l { if let Some(q) = h.iter().find(|q| (q.1 - v).abs() <= tol) { eq.push((k, q.0, i)); } else { h.push((i, v)); } } };
        same(EQL, own.iter().map(|&i| (i, ln[i].l)).collect()); same(EQK, crv.iter().filter(|&&i| cv[i].t != 2).map(|&i| (i, cv[i].r)).collect());
    }
    // điểm nằm giữa một nét khác: mỗi nhóm điểm trùng nhau một lần cho mỗi nét; hai đối tượng gặp nhau nhiều chỗ thì ba chỗ đầu là đủ
    if on(8) && pts.len().saturating_mul(ln.len() + cv.len()) < 400_000_000 { // quá nhiều hình thì bỏ qua việc này
        let mut cnt: HashMap<(usize, usize), u8> = HashMap::new(); let mut by: HashMap<usize, Vec<usize>> = HashMap::new(); for &i in &own { by.entry(ln[i].e).or_default().push(i); }
        for (i, q) in pts.iter().enumerate() {
            if s.up[i] != i { continue; } let g = &s.own[i]; let has = |e: usize| g.iter().any(|&m| pts[m].e == e);
            let mut hit = |k: f64, e: usize, kid: bool, c: usize| { if kid && g.iter().all(|&m| pts[m].kid) && g.len() > 1 { return; } let n = cnt.entry((q.e, e)).or_default(); if *n < 3 { *n += 1; put(k, i, c); } };
            for (c, d) in ln.iter().enumerate() { let t = d.along(q.q); if !(d.off(q.q) <= tol && t > tol && t < d.l - tol) || has(d.e) { continue; } if on(16) && !d.kid && g.iter().any(|&m| !pts[m].kid && by.get(&pts[m].e).is_some_and(|l| l.iter().any(|&z| (dist(ln[z].a, pts[m].q) <= tol || dist(ln[z].b, pts[m].q) <= tol) && (flat(d, &ln[z]) || flat(&ln[z], d))))) { continue; } hit(PCL, d.e, d.kid, c); } // đã thẳng hàng
            for (c, (e, k, b, z)) in sps.iter().enumerate() { if q.q.x < b[0] - tol || q.q.y < b[1] - tol || q.q.x > b[2] + tol || q.q.y > b[3] + tol || has(*e) || z.iter().any(|z| dist(*z, q.q) <= tol) || dist(k.at(k.param(q.q)), q.q) > tol { continue; } hit(PCS, *e, false, c); }
            for (c, k) in cv.iter().enumerate() { if k.inner(q.q, tol) && !has(k.e) { hit(PCK, k.e, k.kid, c); } }
        }
    }
    for (k, i, j) in col.into_iter().chain(par).chain(per).chain(tn).chain(cc).chain(hv).chain(eq) { put(k, i, j); }
}
