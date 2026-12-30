//! Đồ thị tham số của khối động (js/blocks.js, agRun): thứ tự chạy hành động, giá trị và vị trí các tham số, phép biến đổi của từng hành động.
//! JS áp các phép biến đổi vào đối tượng. Cùng thứ tự phép tính với bản JS cũ (backup/js/agrun.js) → trùng từng bit.
//!
//! Vùng nhập: số tham số, số hành động, có vị trí đã lưu; tham số: loại, p1, có p2, p2, gốc giữa, có giá trị, v0, v1, [đã lưu: có, có p1, p1, có p2, p2, lật];
//!   hành động: loại, tham số, phụ thuộc điểm gốc, tham số của điểm gốc, khoá, điểm gốc, độ lệch, cờ x, cờ y (1 đầu gốc, 2 có trục), hệ số, góc, có khung, khung, bước, bước x, bước y,
//!   số tham số kéo theo…, số điểm kéo theo (tham số, số điểm, điểm…)…, số khoá hành động đi theo…. Tham số không có: -1.
//! Vùng xuất: số việc; việc: [hành động, loại, …]: 0 biến đổi m; 1 kéo giãn dx dy khung; 2 kéo giãn cực m rm khung; 3 mảng số bản (thứ tự, dx, dy)…; 4 dời tất cả m.
//!   Rồi mỗi tham số: p1, p2, loại giá trị (0 không, 1 số, 2 điểm, 3 lật, 4 cực), v0, v1, số trục đối xứng, góc…; độ dời điểm gốc; mỗi hành động: tâm.
use crate::geo::*;
use crate::hat::Rd;
use std::f64::consts::PI;

type M = [f64; 6];
const O: P = p(0.0, 0.0);
fn add(a: P, b: P) -> P { p(a.x + b.x, a.y + b.y) }
fn mul(a: P, k: f64) -> P { p(a.x * k, a.y * k) }
fn norm(a: P) -> P { let l = hypot(a.x, a.y); if l < 1e-9 { O } else { p(a.x / l, a.y / l) } }
fn ang(a: P, b: P) -> f64 { atan2(b.y - a.y, b.x - a.x) }
fn polar(c: P, a: f64, d: f64) -> P { p(c.x + cos(a) * d, c.y + sin(a) * d) }
fn ap(m: &M, q: P) -> P { p(m[0] * q.x + m[2] * q.y + m[4], m[1] * q.x + m[3] * q.y + m[5]) }
fn mm(a: &M, b: &M) -> M { [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]] }
fn shift(x: f64, y: f64) -> M { [1.0, 0.0, 0.0, 1.0, x, y] }
fn rotate(c: P, a: f64) -> M { let (k, s) = (cos(a), sin(a)); [k, s, -s, k, c.x - k * c.x + s * c.y, c.y - s * c.x - k * c.y] }
fn mirror(a: P, b: P) -> M { let d = norm(sub(b, a)); let (xx, xy) = (d.x * d.x - d.y * d.y, 2.0 * d.x * d.y); let mut m = [xx, xy, xy, -xx, 0.0, 0.0]; let q = ap(&m, a); m[4] = a.x - q.x; m[5] = a.y - q.y; m }

#[derive(Clone, Copy, PartialEq)] enum T { Lin, Pt, Xy, Rot, Flip, Pol, Other }
#[derive(Clone, Copy, PartialEq)] enum A { Stretch, Move, Scale, Rot, Flip, PStretch, Array }
#[derive(Clone, Copy)] enum V { None, N(f64), Q(P), F(bool), C(f64, f64) }
#[derive(Clone, Copy)] enum D { None, Eb(P, P), N(f64), F(bool), C(M, M) }
struct St { p1: Option<P>, p2: Option<P>, flip: bool }
struct Par { t: T, p1: P, p2: P, two: bool, mid: bool, v: Option<(f64, f64)>, st: Option<St>, c1: P, c2: P, val: Option<V>, dl: Option<D>, ax: Vec<f64> }
struct Act { t: A, pid: Option<usize>, dep: bool, bpid: Option<usize>, k: i32, bp: P, off: P, px: i32, py: i32, mul: f64, ang: f64, frame: Option<[f64; 4]>, gap: f64, gx: f64, gy: f64, prm: Vec<usize>, pp: Vec<(usize, Vec<i32>)>, ka: Vec<i32>, ran: bool }

fn order(ps: &[Par], ac: &[Act]) -> Vec<usize> {
    struct S { pin: Vec<i32>, ain: Vec<i32>, op: Vec<Vec<usize>>, oa: Vec<Vec<usize>>, dp: Vec<bool>, da: Vec<bool>, out: Vec<usize> }
    let mut s = S { pin: vec![0; ps.len()], ain: vec![], op: vec![vec![]; ps.len()], oa: vec![], dp: vec![false; ps.len()], da: vec![false; ac.len()], out: vec![] };
    for (i, a) in ac.iter().enumerate() {
        let mut src: Vec<usize> = a.pid.into_iter().collect(); if a.dep && a.bpid != a.pid { src.extend(a.bpid); } s.ain.push(src.len() as i32); for q in src { s.op[q].push(i); }
        let mut d: Vec<usize> = Vec::new(); for q in a.prm.iter().copied().chain(a.pp.iter().map(|q| q.0)) { if Some(q) != a.pid && !d.contains(&q) { d.push(q); s.pin[q] += 1; } } s.oa.push(d);
    }
    fn va(s: &mut S, a: usize) { if s.da[a] { return; } s.da[a] = true; s.out.push(a); for i in 0..s.oa[a].len() { let q = s.oa[a][i]; s.pin[q] -= 1; if s.pin[q] <= 0 { vp(s, q); } } }
    fn vp(s: &mut S, q: usize) { if s.dp[q] { return; } s.dp[q] = true; for i in 0..s.op[q].len() { let a = s.op[q][i]; s.ain[a] -= 1; if s.ain[a] <= 0 { va(s, a); } } }
    for q in 0..ps.len() { if s.pin[q] <= 0 { vp(&mut s, q); } }
    // vòng: theo thứ tự gốc, tham số điểm chạy sau cùng
    let pt = |a: &Act| a.pid.is_some_and(|q| ps[q].t == T::Pt); for last in [false, true] { for (i, a) in ac.iter().enumerate() { if !s.da[i] && pt(a) == last { s.out.push(i); } } }
    s.out
}

struct G { ps: Vec<Par>, ac: Vec<Act>, ord: Vec<usize>, saved: bool, bmv: Vec<(i32, M)>, frm: Vec<Option<[f64; 4]>>, deep: u32 }
impl G {
    fn default(&self, i: usize) -> V {
        let q = &self.ps[i]; match q.t { T::Lin => V::N(dist(q.p1, q.p2)), T::Pt => V::Q(O), T::Xy => V::Q(sub(q.p2, q.p1)), T::Rot => V::N(norm_ang(ang(q.p1, q.p2))), T::Flip => V::F(false), T::Pol => V::C(dist(q.p1, q.p2), norm_ang(ang(q.p1, q.p2))), T::Other => V::None }
    }
    /// Vị trí đã lưu là vị trí cuối: lật / xoay chưa chạy mà có kéo theo tham số này thì tính ngược lại
    fn undo(&mut self, i: usize, q: Option<P>) -> Option<P> {
        let mut q = q?;
        for o in (0..self.ord.len()).rev() {
            let a = &self.ac[self.ord[o]]; let Some(j) = a.pid else { continue }; if j == i || a.ran || !a.prm.contains(&i) { continue; } let (t, r) = (a.t, &self.ps[j]);
            if t == A::Flip && r.st.as_ref().is_some_and(|s| s.flip) { q = ap(&mirror(r.p1, r.p2), q); }
            else if t == A::Rot && r.t == T::Rot && r.st.is_some() && !(self.ps[i].t == T::Rot && self.ac.iter().any(|b| b.pid == Some(i) && b.prm.contains(&j))) {
                let c = r.p1; let (V::N(d), V::N(v)) = (self.default(j), self.own(j)) else { continue }; q = ap(&rotate(c, d - v), q);
            }
        }
        Some(q)
    }
    fn wv(&self, i: usize, mut q: P) -> P { for &a in &self.ps[i].ax { q = ap(&mirror(O, polar(O, a, 1.0)), q); } q }
    fn lv(&self, i: usize, mut q: P) -> P { for &a in self.ps[i].ax.iter().rev() { q = ap(&mirror(O, polar(O, a, 1.0)), q); } q }
    fn own(&mut self, i: usize) -> V {
        if let Some(v) = self.ps[i].val { return v; } let t = self.ps[i].t; let mut v = V::None;
        if let (true, Some(s)) = (self.saved && self.deep < 200, &self.ps[i].st) {
            let (a, b, f) = (s.p1, s.p2, s.flip); self.deep += 1; let (a, b) = (self.undo(i, a), self.undo(i, b)); self.deep -= 1; let (c1, c2) = (self.ps[i].c1, self.ps[i].c2);
            if t == T::Flip { v = V::F(f); } else if t == T::Pt { if let Some(a) = a { v = V::Q(sub(a, c1)); } }
            else if let (Some(a), Some(b)) = (a, b) { let w = sub(b, a); v = match t { T::Lin => V::N(dot(w, norm(sub(c2, c1)))), T::Xy => V::Q(self.lv(i, w)), T::Rot => V::N(norm_ang(ang(O, self.lv(i, w)))), T::Pol => { let w = self.lv(i, w); V::C(hypot(w.x, w.y), norm_ang(ang(O, w))) } _ => V::None }; }
        } else if let Some((x, y)) = self.ps[i].v { v = match t { T::Lin | T::Rot => V::N(x), T::Pt | T::Xy => V::Q(p(x, y)), T::Flip => V::F(x != 0.0), T::Pol => V::C(x, y), T::Other => V::None }; }
        let ok = match v { V::N(x) => x.is_finite(), V::Q(q) => q.x.is_finite() && q.y.is_finite(), V::C(d, a) => d > 0.0 && d.is_finite() && a.is_finite(), V::F(_) => true, V::None => false };
        let v = if ok { v } else { self.default(i) }; self.ps[i].val = Some(v); v
    }
    /// Độ thay đổi riêng của tham số (tính một lần) và cập nhật vị trí điểm của nó
    fn delta(&mut self, i: usize) -> D {
        if let Some(d) = self.ps[i].dl { return d; } let v = self.own(i); let (c1, c2, mid) = (self.ps[i].c1, self.ps[i].c2, self.ps[i].mid); let (mut n1, mut n2) = (c1, c2);
        let d = match (self.ps[i].t, v) {
            (T::Lin, V::N(v)) => { let u = norm(sub(c2, c1)); let dl = v - dist(c1, c2); let (e, b) = if mid { (mul(u, dl / 2.0), mul(u, -dl / 2.0)) } else { (mul(u, dl), O) }; n1 = add(c1, b); n2 = add(c2, e); D::Eb(e, b) }
            (T::Pt, V::Q(v)) => { n1 = add(c1, v); D::Eb(v, v) }
            (T::Xy, V::Q(v)) => { let e = sub(self.wv(i, v), sub(c2, c1)); n2 = add(c2, e); D::Eb(e, O) }
            (T::Rot, V::N(v)) => { let a = if self.ps[i].ax.is_empty() { v } else { ang(O, self.wv(i, polar(O, v, 1.0))) }; let mut d = norm_ang(a - ang(c1, c2)); if d > PI { d -= 2.0 * PI; } n2 = ap(&rotate(c1, d), c2); D::N(d) }
            (T::Flip, V::F(v)) => D::F(v),
            (T::Pol, V::C(vd, va)) => {
                let w = self.wv(i, polar(O, va, vd)); let (d0, a0, a1) = (dist(c1, c2), ang(c1, c2), ang(O, w)); let rm = rotate(c1, a1 - a0); n2 = add(c1, w);
                if (vd - d0).abs() < 1e-12 && sin((a1 - a0) / 2.0).abs() < 1e-12 { D::None } else { D::C(mm(&shift(cos(a1) * (vd - d0), sin(a1) * (vd - d0)), &rm), rm) }
            }
            _ => D::None,
        };
        let q = &mut self.ps[i]; q.c1 = n1; q.c2 = n2; q.dl = Some(d); d
    }
    /// Điểm gốc của Scale / Rotate
    fn base(&self, a: usize, own: Option<usize>) -> P {
        let a = &self.ac[a]; let q = if a.dep { a.bpid.or(own).map_or(O, |i| self.ps[i].c1) } else { a.bp }; let mut q = add(q, a.off); if !a.dep && a.k >= 0 { for (k, m) in &self.bmv { if *k == a.k { q = ap(m, q); } } } q
    }
    fn move_prm(&mut self, a: usize, m: &M, skip: bool) { let pid = self.ac[a].pid; for n in 0..self.ac[a].prm.len() { let i = self.ac[a].prm[n]; if Some(i) == pid || (skip && self.ac[a].pp.iter().any(|q| q.0 == i)) { continue; } let q = &mut self.ps[i]; q.c1 = ap(m, q.c1); if q.two { q.c2 = ap(m, q.c2); } } }
    fn frame(&self, a: usize) -> Option<[f64; 4]> { self.frm[a].or(self.ac[a].frame) }
    /// Lật / dời nguyên tham số thì khung kéo giãn của tham số đó đi theo
    fn move_frames(&mut self, a: usize, m: &M) {
        for b in 0..self.ac.len() {
            let (x, y) = (&self.ac[a], &self.ac[b]); if b == a || y.t != A::Stretch || y.ran || y.pid == x.pid || !y.pid.is_some_and(|q| x.prm.contains(&q)) { continue; } let Some(f) = self.frame(b) else { continue };
            let q = [p(f[0], f[2]), p(f[1], f[2]), p(f[1], f[3]), p(f[0], f[3])].map(|q| ap(m, q)); self.frm[b] = Some([q.iter().fold(f64::INFINITY, |s, q| s.min(q.x)), q.iter().fold(f64::NEG_INFINITY, |s, q| s.max(q.x)), q.iter().fold(f64::INFINITY, |s, q| s.min(q.y)), q.iter().fold(f64::NEG_INFINITY, |s, q| s.max(q.y))]);
        }
    }
    fn xform(&mut self, a: usize, m: M, out: &mut Vec<f64>) { for n in 0..self.ac[a].ka.len() { self.bmv.push((self.ac[a].ka[n], m)); } out.extend([a as f64, 0.0]); out.extend(m); out[0] += 1.0; self.move_prm(a, &m, false); }
}

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); let mut r = Rd { v: inp, i: 0 }; let (np, na, saved) = (r.u(), r.u(), r.n() != 0.0); if np + na > inp.len() { return; }
    fn ix(r: &mut Rd) -> Option<usize> { let x = r.n(); if x >= 0.0 { Some(x as usize) } else { None } }
    let ps: Vec<Par> = (0..np).map(|_| {
        let t = match r.n() as i32 { 0 => T::Lin, 1 => T::Pt, 2 => T::Xy, 3 => T::Rot, 4 => T::Flip, 5 => T::Pol, _ => T::Other }; let (p1, two, p2, mid, has, v0, v1) = (r.p(), r.n() != 0.0, r.p(), r.n() != 0.0, r.n() != 0.0, r.n(), r.n());
        let st = if saved { let (h, h1, a, h2, b, f) = (r.n() != 0.0, r.n() != 0.0, r.p(), r.n() != 0.0, r.p(), r.n() != 0.0); h.then_some(St { p1: h1.then_some(a), p2: h2.then_some(b), flip: f }) } else { None };
        Par { t, p1, p2, two, mid, v: has.then_some((v0, v1)), st, c1: p1, c2: p2, val: None, dl: None, ax: vec![] }
    }).collect();
    let ac: Vec<Act> = (0..na).map(|_| {
        let t = [A::Stretch, A::Move, A::Scale, A::Rot, A::Flip, A::PStretch, A::Array][r.u().min(6)]; let (pid, dep, bpid, k, bp, off, px, py, mul, ang) = (ix(&mut r), r.n() != 0.0, ix(&mut r), r.n() as i32, r.p(), r.p(), r.n() as i32, r.n() as i32, r.n(), r.n());
        let hf = r.n() != 0.0; let f = [r.n(), r.n(), r.n(), r.n()]; let (gap, gx, gy) = (r.n(), r.n(), r.n()); let n = r.u(); let prm = (0..n).map(|_| r.u()).collect(); let n = r.u(); let pp = (0..n).map(|_| { let q = r.u(); let k = r.u(); (q, (0..k).map(|_| r.n() as i32).collect()) }).collect(); let n = r.u(); let ka = (0..n).map(|_| r.n() as i32).collect();
        Act { t, pid, dep, bpid, k, bp, off, px, py, mul, ang, frame: hf.then_some(f), gap, gx, gy, prm, pp, ka, ran: false }
    }).collect();
    let ord = order(&ps, &ac); let mut g = G { frm: vec![None; ac.len()], ps, ac, ord, saved, bmv: vec![], deep: 0 }; out.push(0.0);
    for o in 0..g.ord.len() {
        let a = g.ord[o]; let Some(i) = g.ac[a].pid else { continue }; let d = g.delta(i); g.ac[a].ran = true;
        match g.ac[a].t {
            t @ (A::Stretch | A::Move) => {
                let D::Eb(e, b) = d else { continue }; let x = &g.ac[a]; let (qx, qy) = (if x.px & 1 != 0 { b } else { e }, if x.py & 1 != 0 { b } else { e }); let mut dd = p(if x.px & 2 != 0 { qx.x } else { 0.0 }, if x.py & 2 != 0 { qy.y } else { 0.0 });
                if x.mul != 1.0 { dd = mul(dd, x.mul); } if x.ang != 0.0 { let (s, c) = (sin(x.ang), cos(x.ang)); dd = p(0.0 + dd.x * c - dd.y * s, 0.0 + dd.x * s + dd.y * c); } if dd.x.abs() < 1e-12 && dd.y.abs() < 1e-12 { continue; } let m = shift(dd.x, dd.y);
                if t == A::Move { g.xform(a, m, out); g.move_frames(a, &m); continue; }
                if let Some(f) = g.frame(a) { out.extend([a as f64, 1.0, dd.x, dd.y]); out.extend(f); out[0] += 1.0; }
                for n in 0..g.ac[a].pp.len() { let q = g.ac[a].pp[n].0; if q == i { continue; } for k in 0..g.ac[a].pp[n].1.len() { let c = &mut g.ps[q]; match g.ac[a].pp[n].1[k] { 0 => c.c1 = add(c.c1, dd), 1 if c.two => c.c2 = add(c.c2, dd), _ => {} } } }
                g.move_prm(a, &m, true);
            }
            A::Scale => {
                let v = g.own(i); let q = &g.ps[i]; let (sx, sy) = match (q.t, v) { (T::Lin, V::N(v)) => { let l = dist(q.p1, q.p2); if !(l > 1e-12) { continue; } (v / l, v / l) } (T::Xy, V::Q(v)) => { let w = sub(q.p2, q.p1); (if w.x.abs() > 1e-12 { v.x / w.x } else { 1.0 }, if w.y.abs() > 1e-12 { v.y / w.y } else { 1.0 }) } _ => continue };
                if (sx - 1.0).abs() < 1e-12 && (sy - 1.0).abs() < 1e-12 { continue; } let b = g.base(a, Some(i)); g.xform(a, [sx, 0.0, 0.0, sy, b.x - sx * b.x, b.y - sy * b.y], out);
            }
            A::Rot => { let D::N(d) = d else { continue }; if d.abs() < 1e-12 { continue; } let b = g.base(a, Some(i)); g.xform(a, rotate(b, d), out); }
            A::Flip => {
                let (c1, c2) = (g.ps[i].c1, g.ps[i].c2); if !matches!(d, D::F(true)) || dist(c1, c2) < 1e-12 { continue; } let (m, f) = (mirror(c1, c2), ang(c1, c2)); g.xform(a, m, out);
                for n in 0..g.ac[a].prm.len() { let q = g.ac[a].prm[n]; if q != i { g.ps[q].ax.push(f); } } g.move_frames(a, &m);
            }
            A::PStretch => { let D::C(m, rm) = d else { continue }; out.extend([a as f64, 2.0]); out.extend(m); out.extend(rm); out.extend(g.frame(a).unwrap_or([0.0; 4])); out[0] += 1.0; g.move_prm(a, &m, false); }
            A::Array => {
                let v = g.own(i); let (gap, gx, gy) = (g.ac[a].gap, g.ac[a].gx, g.ac[a].gy); let at = out.len() + 2; let q = &g.ps[i];
                match (q.t, v) {
                    (T::Lin, V::N(v)) if gap > 1e-12 => { let n = (v.abs() / gap + 1e-9).floor().min(10000.0).max(1.0) as usize; let u = g.wv(i, norm(sub(q.p2, q.p1))); out.extend([a as f64, 3.0, 0.0]); for k in 1..n { let k = k as f64; out.extend([k, u.x * gap * k, u.y * gap * k]); out[at] += 1.0; } }
                    (T::Xy, V::Q(v)) if gx > 1e-12 && gy > 1e-12 => {
                        let f = |l: f64, g: f64| (l.abs() / g + 1e-9).floor().min(1000.0) as usize; let (nx, ny) = (f(v.x, gx), f(v.y, gy)); let (nx, ny) = if nx > 0 && ny > 0 { (nx, ny) } else { (1, 1) }; let (sx, sy) = (if v.x < 0.0 { -1.0 } else { 1.0 }, if v.y < 0.0 { -1.0 } else { 1.0 });
                        out.extend([a as f64, 3.0, 0.0]); for j in 0..ny { for k in 0..nx { if j + k == 0 { continue; } let t = g.wv(i, p(sx * gx * k as f64, sy * gy * j as f64)); out.extend([(j * nx + k) as f64, t.x, t.y]); out[at] += 1.0; } }
                    }
                    _ => continue,
                }
                out[0] += 1.0;
            }
        }
    }
    for i in 0..np { g.own(i); g.delta(i); } // tham số không có hành động: vẫn có giá trị, vị trí điểm nắm
    // điểm gốc nằm trong tập chọn của hành động: hình tính lại sao cho điểm gốc vẫn ở điểm chèn
    let bp = (inp.len() > 3).then(|| bp_of(inp, np, saved)).flatten(); let sh = bp.map_or(O, |i| sub(g.ps[i].c1, g.ps[i].p1));
    if sh.x.abs() > 1e-12 || sh.y.abs() > 1e-12 { let m = shift(-sh.x, -sh.y); out.extend([-1.0, 4.0]); out.extend(m); out[0] += 1.0; for q in g.ps.iter_mut() { q.c1 = ap(&m, q.c1); if q.two { q.c2 = ap(&m, q.c2); } } }
    for q in &g.ps { let (t, a, b) = match q.val.unwrap_or(V::None) { V::None => (0.0, 0.0, 0.0), V::N(x) => (1.0, x, 0.0), V::Q(q) => (2.0, q.x, q.y), V::F(f) => (3.0, f as i32 as f64, 0.0), V::C(d, a) => (4.0, d, a) }; out.extend([q.c1.x, q.c1.y, q.c2.x, q.c2.y, t, a, b, q.ax.len() as f64]); out.extend(&q.ax); }
    out.extend([sh.x, sh.y]); for a in 0..na { let b = sub(if g.ac[a].dep { O } else { g.base(a, None) }, sh); out.extend([b.x, b.y]); }
}
/// Tham số điểm gốc (loại 7) đầu tiên
fn bp_of(inp: &[f64], np: usize, saved: bool) -> Option<usize> { let w = if saved { 18 } else { 10 }; (0..np).find(|i| inp.get(3 + i * w) == Some(&7.0)) }
