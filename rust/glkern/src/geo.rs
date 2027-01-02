//! Hình học chung cho OFFSET (off.rs, crv.rs): cùng công thức với js/geom.js, js/curves.js → kết quả trùng từng bit với bản JS cũ.
use std::cmp::Ordering;
use std::f64::consts::PI;

pub const TAU: f64 = PI * 2.0;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" { fn js_atan2(y: f64, x: f64) -> f64; fn js_atan(x: f64) -> f64; fn js_cos(x: f64) -> f64; fn js_sin(x: f64) -> f64; fn js_tan(x: f64) -> f64; fn js_asin(x: f64) -> f64; fn js_acos(x: f64) -> f64; }
#[cfg(target_arch = "wasm32")]
mod m {
    #[inline] pub fn atan2(y: f64, x: f64) -> f64 { unsafe { super::js_atan2(y, x) } }
    #[inline] pub fn atan(x: f64) -> f64 { unsafe { super::js_atan(x) } }
    #[inline] pub fn cos(x: f64) -> f64 { unsafe { super::js_cos(x) } }
    #[inline] pub fn sin(x: f64) -> f64 { unsafe { super::js_sin(x) } }
    #[inline] pub fn tan(x: f64) -> f64 { unsafe { super::js_tan(x) } }
    #[inline] pub fn asin(x: f64) -> f64 { unsafe { super::js_asin(x) } }
    #[inline] pub fn acos(x: f64) -> f64 { unsafe { super::js_acos(x) } }
}
#[cfg(not(target_arch = "wasm32"))]
mod m {
    pub fn atan2(y: f64, x: f64) -> f64 { y.atan2(x) }
    pub fn atan(x: f64) -> f64 { x.atan() }
    pub fn cos(x: f64) -> f64 { x.cos() }
    pub fn sin(x: f64) -> f64 { x.sin() }
    pub fn tan(x: f64) -> f64 { x.tan() }
    pub fn asin(x: f64) -> f64 { x.asin() }
    pub fn acos(x: f64) -> f64 { x.acos() }
}
pub use m::*;

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct P { pub x: f64, pub y: f64 }
pub const fn p(x: f64, y: f64) -> P { P { x, y } }
/// Math.hypot của V8 (chia cho số lớn hơn): trùng từng bit, khỏi gọi sang JS
#[inline] pub fn hypot(x: f64, y: f64) -> f64 { let (a, b) = (x.abs(), y.abs()); let m = if a > b { a } else { b }; if m == 0.0 { return if a.is_nan() { a } else { 0.0 }; } let (u, v) = (a / m, b / m); (u * u + v * v).sqrt() * m }
#[inline] pub fn sub(a: P, b: P) -> P { p(a.x - b.x, a.y - b.y) }
#[inline] pub fn dot(a: P, b: P) -> f64 { a.x * b.x + a.y * b.y }
#[inline] pub fn cross(a: P, b: P) -> f64 { a.x * b.y - a.y * b.x }
#[inline] pub fn dist(a: P, b: P) -> f64 { hypot(b.x - a.x, b.y - a.y) }
#[inline] pub fn lerp(a: P, b: P, t: f64) -> P { p(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) }
#[inline] pub fn norm_ang(a: f64) -> f64 { let a = a % TAU; if a < 0.0 { a + TAU } else { a } }
/// Tham số điểm gần nhất trên đoạn ab, kẹp trong [0, 1]
#[inline] pub fn seg_t(q: P, a: P, b: P) -> f64 { let d = sub(b, a); let l2 = dot(d, d); if l2 < 1e-9 { 0.0 } else { (dot(sub(q, a), d) / l2).min(1.0).max(0.0) } }
/// Giao hai đường thẳng → (t, u)
#[inline] pub fn line_line(a1: P, a2: P, b1: P, b2: P) -> Option<(f64, f64)> {
    let (r, s) = (sub(a2, a1), sub(b2, b1)); let den = cross(r, s); if den.abs() < 1e-12 * (hypot(r.x, r.y) * hypot(s.x, s.y) + 1e-30) { return None; }
    let q = sub(b1, a1); Some((cross(q, s) / den, cross(q, r) / den))
}
/// Cung của cạnh đa tuyến có độ khum b → (tâm, bán kính)
pub fn bulge_arc(p1: P, p2: P, b: f64) -> (P, f64) {
    let s = dist(p1, p2) / 2.0; let mid = p((p1.x + p2.x) / 2.0, (p1.y + p2.y) / 2.0); let d = sub(p2, p1); let n = p(-d.y, d.x); let l = hypot(n.x, n.y);
    let n = if l < 1e-9 { p(0.0, 0.0) } else { p(n.x / l, n.y / l) }; let off = s * (1.0 - b * b) / (2.0 * b);
    (p(mid.x + n.x * off, mid.y + n.y * off), s * (1.0 + b * b) / (2.0 * b.abs()))
}
/// So sánh để sắp xếp (NaN xếp cuối: luôn là thứ tự hợp lệ)
#[inline] pub fn cmp(a: f64, b: f64) -> Ordering { if a < b { Ordering::Less } else if a > b { Ordering::Greater } else if a == b { Ordering::Equal } else { a.is_nan().cmp(&b.is_nan()) } }
/// Math.sign
#[inline] pub fn sign(x: f64) -> f64 { if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { x } }
