//! Đỉnh GPU của đường tròn, cung và đa tuyến có cung: chia cung theo sai số rồi ghi thẳng cặp đỉnh GL_LINES
//! [x, y, quãng đường, thứ tự] × 2 cho mỗi đoạn (số thực 32 bit). Cùng phép tính với `tess` + `push` ở js/gl.js: trùng từng bit.
//!
//! cos / sin / acos phải lấy của JS (để trùng từng bit) và là phần nặng nhất, trong khi bản vẽ thật dùng đi dùng lại vài
//! bán kính và vài góc (đường tròn, góc bo 90°): bước góc theo tol / r và bảng cos, sin của cung (góc đầu, góc quét, số đoạn)
//! được giữ trong bảng băm một ô mỗi khoá.
use crate::geo::{self, bulge_arc, hypot, norm_ang, p, P, TAU};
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

pub struct Baker { steps: Vec<(u64, f64)>, tabs: Vec<Tab>, big: Vec<(f64, f64)>, pts: Vec<P>, pub out: Vec<f32> }

/// Gốc toạ độ, thứ tự vẽ, sai số và số đoạn tối đa của một cung
#[derive(Clone, Copy)]
pub struct Env { pub ox: f64, pub oy: f64, pub z: f64, pub tol: f64, pub max: f64 }

#[inline] fn mix(a: u64) -> u64 { let a = a.wrapping_mul(0x9E37_79B9_7F4A_7C15); a ^ (a >> 29) }

impl Baker {
    pub const fn new() -> Baker { Baker { steps: Vec::new(), tabs: Vec::new(), big: Vec::new(), pts: Vec::new(), out: Vec::new() } }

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
        let n = self.count(r, sw, e); let from = skip as usize;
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

    /// Ghi đường gấp khúc pts thành các cặp đỉnh, rồi dọn pts
    fn flush(&mut self, e: &Env) {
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
        self.out.clear(); self.pts.clear(); let n = v.len() / 3; if n == 0 || !e.tol.is_finite() || !v.iter().all(|x| x.is_finite()) { return -1; }
        let at = |i: usize| p(v[3 * i], v[3 * i + 1]); let mut any = false;
        for i in 0..if closed { n } else { n - 1 } {
            let (a, b, k) = (at(i), at(if i + 1 == n { 0 } else { i + 1 }), v[3 * i + 2]);
            if (a.x - b.x).abs() <= 1e-12 && (a.y - b.y).abs() <= 1e-12 { continue; }
            any = true;
            let go = gen && self.pts.last().is_some_and(|l| (a.x - l.x).abs() <= 1e-9 && (a.y - l.y).abs() <= 1e-9);
            if !go { self.flush(e); self.pts.push(a); }
            if !(k.abs() > 1e-9) { self.pts.push(b); continue; }
            let (c, r) = bulge_arc(a, b, k); let (a1, a2) = (geo::atan2(a.y - c.y, a.x - c.x), geo::atan2(b.y - c.y, b.x - c.x));
            // góc quét ngược chiều kim đồng hồ (G.sweep), đi từ a tới b
            let s = norm_ang(if k < 0.0 { a1 - a2 } else { a2 - a1 }); let s = if s < 1e-12 { TAU } else { s };
            self.arc(c, r, a1, if k < 0.0 { -s } else { s }, e, true);
        }
        if !any { let a = at(0); self.pts.push(a); self.pts.push(a); }
        self.flush(e); self.out.len() as i32
    }
}
