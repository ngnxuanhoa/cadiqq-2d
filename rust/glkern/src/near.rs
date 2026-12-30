//! Tìm đối tượng nguồn của từng cạnh biên mặt cắt: điểm giữa cạnh nằm trên đối tượng nào (js/hatch.js, sourcesOf).
//!
//! Vùng nhập: số điểm, số đối tượng; từng điểm (x, y, dung sai); từng đối tượng: kiểu, số lượng, dữ liệu.
//!   kiểu 0: nét của khối, 1: đoạn, cung, tròn, đa tuyến — số lượng = số nét, mỗi nét 6 số: 0 ax ay bx by 0 (đoạn), 1 cx cy r 0 0 (tròn), 2 cx cy r a1 a2 (cung)
//!   kiểu 2: khoảng cách JS đã tính sẵn cho từng điểm
//! Vùng xuất: chỉ số đối tượng gần nhất trong dung sai của từng điểm (bằng nhau: lấy đối tượng sau), -1 = không có.

//!
//! `gap`: khoảng cách lớn nhất từ các điểm của một vòng tới nhóm đối tượng biên của vòng đó (gapOf). Cùng dạng vùng nhập, cột thứ ba của điểm là hệ số nhân.

use crate::geo::*;

fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }

/// Khoảng cách từ q tới nét s; xa hơn lim thì chỉ cần trả một số lớn hơn lim
fn stroke(s: &[f64], q: P, block: bool, lim: f64) -> f64 {
    if s[0] == 0.0 { let (a, b) = (p(s[1], s[2]), p(s[3], s[4])); return dist(q, lerp(a, b, seg_t(q, a, b))); }
    let (c, r) = (p(s[1], s[2]), s[3]); let d = (dist(c, q) - r).abs();
    if s[0] == 1.0 || d > lim { return d; } // mọi điểm trên cung đều cách ít nhất d
    let (a1, a2) = (s[4], s[5]); let a = atan2(q.y - c.y, q.x - c.x); let t = norm_ang(a - a1); let sw = sweep(a1, a2);
    if block { return if t <= sw { d } else { f64::INFINITY }; } // khối: chỉ tính phần cung đối diện điểm
    let at = |a: f64| dist(q, p(c.x + cos(a) * r, c.y + sin(a) * r));
    if t <= sw + 1e-9 || t >= TAU - 1e-9 { at(a) } else { at(a1).min(at(a2)) }
}

/// Math.min của JS (NaN thì ra NaN)
fn jmin(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) } }
pub fn gap(inp: &[f64]) -> f64 {
    if inp.len() < 2 { return 0.0; } let (np, ne) = (inp[0] as usize, inp[1] as usize); let Some(pts) = inp.get(2..2 + np * 3) else { return 0.0 };
    let mut d = vec![f64::INFINITY; np]; let mut i = 2 + np * 3;
    for _ in 0..ne {
        let Some(h) = inp.get(i..i + 2) else { return 0.0 }; let (kind, n) = (h[0], h[1] as usize); i += 2;
        let Some(data) = inp.get(i..i + if kind == 2.0 { n } else { n * 6 }) else { return 0.0 }; i += data.len();
        if kind == 2.0 { for (d, &x) in d.iter_mut().zip(data) { *d = jmin(*d, x); } continue; }
        for (d, q) in d.iter_mut().zip(pts.chunks_exact(3)) { for s in data.chunks_exact(6) { *d = jmin(*d, stroke(s, p(q[0], q[1]), kind == 0.0, f64::INFINITY)); } }
    }
    let mut g = 0.0f64; for (d, q) in d.iter().zip(pts.chunks_exact(3)) { let x = d * q[2]; if x.is_nan() { return f64::NAN; } g = g.max(x); } g
}

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); if inp.len() < 2 { return; }
    let (np, ne) = (inp[0] as usize, inp[1] as usize); let Some(pts) = inp.get(2..2 + np * 3) else { return };
    out.resize(np, -1.0); let mut bd: Vec<f64> = pts.chunks_exact(3).map(|q| q[2]).collect();
    let mut i = 2 + np * 3;
    for e in 0..ne {
        let Some(h) = inp.get(i..i + 2) else { return }; let (kind, n) = (h[0], h[1] as usize); i += 2;
        let Some(data) = inp.get(i..i + if kind == 2.0 { n } else { n * 6 }) else { return }; i += data.len();
        if kind == 2.0 { for (k, &d) in data.iter().enumerate().take(np) { if d <= bd[k] { bd[k] = d; out[k] = e as f64; } } continue; }
        // khung bao của đối tượng: điểm ở ngoài xa hơn dung sai thì khỏi xét
        let mut b = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
        for s in data.chunks_exact(6) {
            let (x0, y0, x1, y1) = if s[0] == 0.0 { (s[1].min(s[3]), s[2].min(s[4]), s[1].max(s[3]), s[2].max(s[4])) } else { let r = s[3].abs(); (s[1] - r, s[2] - r, s[1] + r, s[2] + r) };
            b = [b[0].min(x0), b[1].min(y0), b[2].max(x1), b[3].max(y1)];
        }
        let far = 1e-9 * b.iter().fold(0.0f64, |m, v| if v.is_finite() { m.max(v.abs()) } else { m });
        for (k, q) in pts.chunks_exact(3).enumerate() {
            let t = 2.0 * q[2] + far; if q[0] < b[0] - t || q[0] > b[2] + t || q[1] < b[1] - t || q[1] > b[3] + t { continue; }
            let mut d = f64::INFINITY; for s in data.chunks_exact(6) { d = d.min(stroke(s, p(q[0], q[1]), kind == 0.0, t)); }
            if d <= bd[k] { bd[k] = d; out[k] = e as f64; }
        }
    }
}
