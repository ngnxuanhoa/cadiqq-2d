//! Đỉnh GPU của đường tròn, cung và đa tuyến có cung: chia cung theo sai số rồi ghi thẳng cặp đỉnh GL_LINES
//! [x, y, quãng đường, thứ tự] × 2 cho mỗi đoạn (số thực 32 bit). Cùng phép tính với `tess` + `push` ở js/gl.js: trùng từng bit.
//!
//! cos / sin / acos phải lấy của JS (để trùng từng bit) và là phần nặng nhất, trong khi bản vẽ thật dùng đi dùng lại vài
//! bán kính và vài góc (đường tròn, góc bo 90°): bước góc theo tol / r và bảng cos, sin của cung (góc đầu, góc quét, số đoạn)
//! được giữ trong bảng băm một ô mỗi khoá.
//!
//! `run`: các việc gộp (dãy đường cong bất kỳ, chữ, mũi tên, đa tuyến rộng nét đứt), xem chú thích ở đó.
use crate::geo::{self, bulge_arc, hypot, norm_ang, p, P, TAU};
use crate::spl::Rd;
use std::f64::consts::PI;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" { fn js_acos(x: f64) -> f64; }
#[cfg(target_arch = "wasm32")]
#[inline] fn acos(x: f64) -> f64 { unsafe { js_acos(x) } }
#[cfg(not(target_arch = "wasm32"))]
fn acos(x: f64) -> f64 { x.acos() }

const STEPS: usize = 512;
const TABS: usize = 1024;
/// Cung nhiều đoạn hơn: tính vào vùng tạm, không giữ (bảng đầy nhất ~1 MB)
const KEEP: usize = 64;

struct Tab { a0: u64, sw: u64, cs: Vec<(f64, f64)> }

pub struct Baker { steps: Vec<(u64, f64)>, tabs: Vec<Tab>, big: Vec<(f64, f64)>, pts: Vec<P>, pub out: Vec<f32>, how: u8, o64: Vec<f64>, flat: Vec<f64> }

/// Gốc toạ độ, thứ tự vẽ, sai số và số đoạn tối đa của một cung
#[derive(Clone, Copy)]
pub struct Env { pub ox: f64, pub oy: f64, pub z: f64, pub tol: f64, pub max: f64 }

#[inline] fn mix(a: u64) -> u64 { let a = a.wrapping_mul(0x9E37_79B9_7F4A_7C15); a ^ (a >> 29) }

impl Baker {
    pub const fn new() -> Baker { Baker { steps: Vec::new(), tabs: Vec::new(), big: Vec::new(), pts: Vec::new(), out: Vec::new(), how: 0, o64: Vec::new(), flat: Vec::new() } }

    /// Số đoạn của cung (nArc)
    fn count(&mut self, r: f64, sweep: f64, e: &Env) -> usize {
        if !(r > 0.0) { return 1; }
        let t = (e.tol / r).min(1.0);
        let step = if t >= 1.0 { PI / 2.0 } else {
            if self.steps.is_empty() { self.steps.resize(STEPS, (f64::NAN.to_bits(), 0.0)); }
            let k = t.to_bits(); let s = &mut self.steps[(mix(k) >> 40) as usize % STEPS];
            if s.0 != k { *s = (k, 2.0 * acos(1.0 - t)); }
            s.1
        };
        let w = sweep.abs();
        2f64.max((w * 4.0 / PI - 1e-9).ceil()).max(e.max.min((w / step.max(1e-4)).ceil())) as usize
    }

    /// Thêm các điểm của cung vào pts (arcPts)
    fn arc(&mut self, c: P, r: f64, a0: f64, sw: f64, e: &Env, skip: bool) {
        if !sw.is_finite() || e.tol.is_nan() { return; } let n = self.count(r, sw, e); let from = skip as usize;
        let fill = |v: &mut Vec<(f64, f64)>| { v.clear(); v.extend((0..=n).map(|i| { let a = a0 + sw * i as f64 / n as f64; (geo::cos(a), geo::sin(a)) })); };
        let cs = if n > KEEP { fill(&mut self.big); &self.big } else {
            if self.tabs.is_empty() { self.tabs.resize_with(TABS, || Tab { a0: 0, sw: 0, cs: Vec::new() }); }
            let (ka, kw) = (a0.to_bits(), sw.to_bits());
            let t = &mut self.tabs[(mix(mix(ka ^ n as u64) ^ kw) >> 40) as usize % TABS];
            if t.a0 != ka || t.sw != kw || t.cs.len() != n + 1 { t.a0 = ka; t.sw = kw; fill(&mut t.cs); }
            &t.cs
        };
        self.pts.extend(cs[from..].iter().map(|&(co, si)| p(c.x + r * co, c.y + r * si)));
    }

    /// Ghi đường gấp khúc pts theo kiểu how (0: cặp đỉnh 32 bit; 1: số giá trị, x y…; 2: x y quãng đường từng cặp đỉnh, số 64 bit), rồi dọn pts
    fn flush(&mut self, e: &Env) {
        if self.how == 1 { self.o64.push(2.0 * self.pts.len() as f64); for q in &self.pts { self.o64.extend([q.x, q.y]); } self.pts.clear(); return; }
        if self.how == 2 { let q = &self.pts; let mut d = if q.len() == 2 { -hypot(q[1].x - q[0].x, q[1].y - q[0].y) } else { 0.0 }; for w in q.windows(2) { let l = hypot(w[1].x - w[0].x, w[1].y - w[0].y); self.o64.extend([w[0].x, w[0].y, d, w[1].x, w[1].y, d + l]); d += l; } self.pts.clear(); return; }
        let q = &self.pts; if q.len() < 2 { self.pts.clear(); return; }
        // đoạn thẳng đơn: quãng đường −L…0 để bộ vẽ biết độ dài
        let mut d = if q.len() == 2 { -hypot(q[1].x - q[0].x, q[1].y - q[0].y) } else { 0.0 };
        let z = e.z as f32; let (mut x0, mut y0) = (q[0].x - e.ox, q[0].y - e.oy); self.out.reserve(8 * (q.len() - 1));
        for v in &q[1..] {
            let (x1, y1) = (v.x - e.ox, v.y - e.oy); let l = hypot(x1 - x0, y1 - y0); let d1 = d + l;
            self.out.extend_from_slice(&[x0 as f32, y0 as f32, d as f32, z, x1 as f32, y1 as f32, d1 as f32, z]);
            d = d1; x0 = x1; y0 = y1;
        }
        self.pts.clear();
    }

    /// Đường tròn, cung → số số thực đã ghi vào out; -1: số liệu lạ, để JS tính
    pub fn one(&mut self, c: P, r: f64, a0: f64, sw: f64, e: &Env) -> i32 {
        self.out.clear(); if ![c.x, c.y, r, a0, sw, e.tol].iter().all(|v| v.is_finite()) { return -1; }
        self.arc(c, r, a0, sw, e, false); self.flush(e); self.out.len() as i32
    }

    /// Đa tuyến v = [x, y, độ khum]…; gen: mẫu nét chạy liền qua các đỉnh (PLINEGEN)
    pub fn pline(&mut self, v: &[f64], closed: bool, gen: bool, e: &Env) -> i32 {
        self.out.clear(); self.pts.clear(); if v.len() < 3 || !e.tol.is_finite() || !v.iter().all(|x| x.is_finite()) { return -1; } self.poly(v, closed, gen, e); self.out.len() as i32
    }
    fn poly(&mut self, v: &[f64], closed: bool, gen: bool, e: &Env) {
        let n = v.len() / 3; if n == 0 { return; } let mut first = true;
        let at = |i: usize| p(v[3 * i], v[3 * i + 1]); let mut any = false;
        for i in 0..if closed { n } else { n - 1 } {
            let (a, b, k) = (at(i), at(if i + 1 == n { 0 } else { i + 1 }), v[3 * i + 2]);
            if (a.x - b.x).abs() <= 1e-12 && (a.y - b.y).abs() <= 1e-12 { continue; }
            any = true;
            let go = gen && self.pts.last().is_some_and(|l| !((a.x - l.x).abs() > 1e-9) && !((a.y - l.y).abs() > 1e-9));
            if !go { if !first { self.flush(e); } first = false; self.pts.push(a); }
            if !(k.abs() > 1e-9) { self.pts.push(b); continue; }
            let (c, r) = bulge_arc(a, b, k); let (a1, a2) = (geo::atan2(a.y - c.y, a.x - c.x), geo::atan2(b.y - c.y, b.x - c.x));
            // góc quét ngược chiều kim đồng hồ (G.sweep), đi từ a tới b
            let s = norm_ang(if k < 0.0 { a1 - a2 } else { a2 - a1 }); let s = if s < 1e-12 { TAU } else { s };
            self.arc(c, r, a1, if k < 0.0 { -s } else { s }, e, true);
        }
        if !any { let a = at(0); self.pts.push(a); self.pts.push(a); }
        self.flush(e);
    }

    /// Một đường cong: 0 gấp khúc (số điểm, x y…) | 1 cung (tâm, bán kính, góc đầu, góc quét) | 2 đa tuyến (cờ: 1 kín, 2 PLINEGEN; số đỉnh, x y độ khum…) | 3 spline (số giá trị, như `spline_pts`) | 4 elip (tâm, trục đơn vị u, hai bán trục, t1, góc quét) | 5 gấp khúc rồi rút gọn
    fn curve(&mut self, r: &mut Rd, e: &Env) -> Option<()> {
        match r.n()? as i32 {
            0 => { self.pts.extend(r.l(2)?.chunks_exact(2).map(|q| p(q[0], q[1]))); self.flush(e); }
            1 => { let (c, q, a, w) = (r.p()?, r.n()?, r.n()?, r.n()?); self.arc(c, q, a, w, e, false); self.flush(e); }
            2 => { let f = r.n()? as i32; let v = r.l(3)?; self.poly(v, f & 1 != 0, f & 2 != 0, e); }
            3 => { let v = r.l(1)?; self.flat.clear(); crate::spline_pts(v, e.tol, &mut self.flat); self.take(e); }
            4 => { let (c, u, a, b, t1, sw) = (r.p()?, r.p()?, r.n()?, r.n()?, r.n()?, r.n()?); self.flat.clear(); crate::hat::ellipse(c, u, a, b, t1, sw, e.tol, &mut self.flat); self.take(e); }
            5 => { let l: Vec<P> = r.l(2)?.chunks_exact(2).map(|q| p(q[0], q[1])).collect(); self.flat.clear(); crate::hat::simplify(&l, e.tol, &mut self.flat); self.take(e); }
            _ => return None,
        } Some(())
    }
    fn take(&mut self, e: &Env) { self.pts.extend(self.flat.chunks_exact(2).map(|q| p(q[0], q[1]))); self.flush(e); }

    /// Vào: việc, gốc x y, thứ tự vẽ, sai số, số đoạn tối đa của một cung, rồi tuỳ việc:
    /// 0 các đường cong (xem `curve`) → đỉnh nét [x y quãng đường thứ tự] × 32 bit | 1 như 0 → (số giá trị, x y…)… | 2 (số đường cong, đường cong…)… → (số giá trị, x y quãng đường…)… của từng nhóm, toạ độ không trừ gốc
    /// 3 chữ → đỉnh [x y u v thứ tự] × 32 bit | 4 chữ → x y u v… | 5 đa tuyến rộng nét đứt → đỉnh [x y quãng đường chiều dài cạnh, thứ tự] × 32 bit | 6 mũi tên → đỉnh [x y 0 thứ tự] × 32 bit | 7 mũi tên → x y… | 8 đỉnh SOLID → tam giác x y…
    /// Trả số giá trị: việc 0, 3, 5, 6 ở `out` (32 bit), còn lại ở vùng xuất chung
    pub fn run(&mut self, inp: &[f64], o: &mut Vec<f64>) -> i32 {
        o.clear(); self.out.clear(); self.pts.clear(); self.o64.clear(); let mut r = Rd(inp, 0); let _ = self.go(&mut r); self.how = 0; self.pts.clear(); std::mem::swap(o, &mut self.o64); (self.out.len() + o.len()) as i32
    }
    fn go(&mut self, r: &mut Rd) -> Option<()> {
        let k = r.n()? as i32; let e = Env { ox: r.n()?, oy: r.n()?, z: r.n()?, tol: r.n()?, max: r.n()? };
        match k {
            0 | 1 => { self.how = k as u8; while r.1 < r.0.len() { self.curve(r, &e)?; } }
            2 => { self.how = 2; while r.1 < r.0.len() { let n = r.n()? as usize; let at = self.o64.len(); self.o64.push(0.0); for _ in 0..n { self.curve(r, &e)?; } self.o64[at] = (self.o64.len() - at - 1) as f64; } }
            3 | 4 => self.text(r, &e, k == 3)?,
            5 => self.dash(r, &e)?,
            8 => { let mut l = Vec::new(); while r.1 + 1 < r.0.len() { l.push(r.p()?); } solid(&l, &mut self.o64); }
            _ => while r.1 < r.0.len() { if r.n()? != 0.0 { let (c, q) = (r.p()?, r.n()?); let at = |i: usize| { let t = 2.0 * PI * i as f64 / 16.0; p(c.x + q * geo::cos(t), c.y + q * geo::sin(t)) }; for i in 0..16 { self.put(c, k, &e); self.put(at(i), k, &e); self.put(at(i + 1), k, &e); } } else { for _ in 0..3 { let q = r.p()?; self.put(q, k, &e); } } }
        } Some(())
    }
    #[inline] fn put(&mut self, q: P, k: i32, e: &Env) { if k == 7 { self.o64.extend([q.x, q.y]); } else { self.out.extend([(q.x - e.ox) as f32, (q.y - e.oy) as f32, 0.0, e.z as f32]); } }
    /// Điểm đặt, cos, sin góc xoay, cỡ một điểm ảnh, hệ số bề rộng, dời ngang do nghiêng ở mép dưới, mép trên; lề trái ô, mép trên, mép dưới của ô so với chân chữ (điểm ảnh); từng dòng: x, y, số ký tự, (bút, bề rộng ô, u0 v0 u1 v1)…
    fn text(&mut self, r: &mut Rd, e: &Env, small: bool) -> Option<()> {
        let (q, co, si, u, wf, sb, st, pad, up, dn) = (r.p()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?); let z = e.z as f32;
        while r.1 < r.0.len() {
            let (lx, ly) = (r.n()?, r.n()?); for g in r.l(6)?.chunks_exact(6) {
                let x0 = lx + (g[0] - pad) * u * wf; let x1 = x0 + g[1] * u * wf; let (y1, y0) = (ly + up * u, ly - dn * u); let at = |x: f64, y: f64| (q.x + co * x - si * y, q.y + si * x + co * y);
                let (a, b, c, d) = (at(x0 + sb, y0), at(x1 + sb, y0), at(x1 + st, y1), at(x0 + st, y1)); let (u0, v0, u1, v1) = (g[2], g[3], g[4], g[5]); let v = [(a, u0, v1), (b, u1, v1), (c, u1, v0), (a, u0, v1), (c, u1, v0), (d, u0, v0)]; // hai tam giác a b c, a c d
                if small { for (q, u, v) in v { self.out.extend_from_slice(&[(q.0 - e.ox) as f32, (q.1 - e.oy) as f32, u as f32, v as f32, z]); } } else { for (q, u, v) in v { self.o64.extend([q.0, q.1, u, v]); } }
            }
        } Some(())
    }
    /// Mỗi cạnh một dải, đỉnh mang quãng đường dọc tim và chiều dài cạnh (−1: mẫu chạy liền). Vào: PLINEGEN, đa tuyến như wid.rs
    fn dash(&mut self, r: &mut Rd, e: &Env) -> Option<()> {
        let gen = r.n()? != 0.0; let x = crate::wid::Pl::read(r)?; let z = e.z as f32; let mut at = 0.0;
        for q in crate::alo::segs(&x.v, x.closed) {
            let [w0, w1] = x.w[q.i]; let arc = q.arc().map(|(c, r, a1, a2)| (c, r, a1, a2, crate::imp::sweep(a1, a2))); let len = match arc { None => hypot(q.z.x - q.a.x, q.z.y - q.a.y), Some((_, r, .., s)) => r * s }; let (l, o) = if gen { (-1.0, at) } else { (len, 0.0) }; at += len; if !(w0 > 0.0 || w1 > 0.0) { continue; }
            let row = |t: f64| { let h = (w0 + (w1 - w0) * t) / 2.0; match arc {
                None => { let (nx, ny) = (-(q.z.y - q.a.y) / len * h, (q.z.x - q.a.x) / len * h); let (x, y) = (q.a.x + (q.z.x - q.a.x) * t, q.a.y + (q.z.y - q.a.y) * t); [x + nx, y + ny, x - nx, y - ny, o + len * t] }
                Some((c, r, a1, a2, s)) => { let a = (if q.b > 0.0 { a1 } else { a2 }) + s * (if q.b > 0.0 { 1.0 } else { -1.0 }) * t; let (r0, r1) = ((r - h).max(0.0), r + h); let (co, si) = (geo::cos(a), geo::sin(a)); [c.x + r0 * co, c.y + r0 * si, c.x + r1 * co, c.y + r1 * si, o + len * t] } } };
            let n = match arc { None => 1, Some((_, r, .., s)) => self.count(r + w0.max(w1) / 2.0, s, e) }; let mut a = row(0.0);
            for k in 1..=n { let b = row(k as f64 / n as f64); for (f, i) in [(&a, 0), (&a, 2), (&b, 2), (&a, 0), (&b, 2), (&b, 0)] { self.out.extend_from_slice(&[(f[i] - e.ox) as f32, (f[i + 1] - e.oy) as f32, f[4] as f32, l as f32, z]); } a = b; }
        } Some(())
    }
}
/// Tam giác phủ SOLID. Hình lõm: chia từ đỉnh lõm; hai cạnh cắt nhau (hình nơ): hai tam giác, như Canvas2D
fn solid(q: &[P], o: &mut Vec<f64>) {
    let mut tri = |a: P, b: P, c: P| o.extend([a.x, a.y, b.x, b.y, c.x, c.y]); let n = q.len();
    if n == 4 {
        let c: [f64; 4] = std::array::from_fn(|i| { let (v, r, l) = (q[i], q[(i + 1) % 4], q[(i + 3) % 4]); geo::sign((v.x - l.x) * (r.y - v.y) - (v.y - l.y) * (r.x - v.x)) }); let a = c.iter().filter(|v| **v > 0.0).count(); let b = c.iter().filter(|v| **v < 0.0).count();
        if a > 0 && b > 0 {
            if a != b { let w = if a < b { 1.0 } else { -1.0 }; let r = c.iter().position(|v| *v == w).unwrap_or(0); tri(q[r], q[(r + 1) % 4], q[(r + 2) % 4]); tri(q[r], q[(r + 2) % 4], q[(r + 3) % 4]); return; }
            for [i, j, k, l] in [[0, 1, 2, 3], [1, 2, 3, 0]] { let (a, b, c, e) = (q[i], q[j], q[k], q[l]); let w = (b.x - a.x) * (e.y - c.y) - (b.y - a.y) * (e.x - c.x); let t = ((c.x - a.x) * (e.y - c.y) - (c.y - a.y) * (e.x - c.x)) / w; if t > 0.0 && t < 1.0 { let x = p(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t); tri(x, b, c); tri(x, e, a); return; } }
        }
    }
    for i in 2..n { tri(q[0], q[i - 1], q[i]); }
}
