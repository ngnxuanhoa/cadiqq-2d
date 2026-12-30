//! Hình của khối phóng lệch (tỉ lệ X, Y khác nhau): cung của đa tuyến, mặt cắt, vùng thành cung elip, chia nhỏ thành các cung tròn đi qua đúng elip.
//! Trước đây là bendLoop ở js/curves.js (bản cũ để đối chiếu: backup/js/curves.js).
use crate::geo::*;
use crate::spl::Rd;
use std::f64::consts::PI;

/// Độ khum của cung tròn từ a qua c tới z
fn thru(a: P, c: P, z: P) -> f64 { let (u, v) = (sub(a, c), sub(z, c)); let g = atan2(cross(u, v).abs(), dot(u, v)); let b = tan((PI - g) / 2.0); if cross(sub(z, a), sub(c, a)) > 0.0 { -b } else { b } }
/// Vào: ma trận (6 số), hệ số bề rộng, rồi từng vòng: kín, số đỉnh, (x, y, b, rộng đầu, cuối)…. Ra: từng vòng: số đỉnh, (đỉnh gốc, x, y, b, rộng đầu, cuối)…
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if go(inp, out).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>) -> Option<()> {
    let mut r = Rd(inp, 0); let m: Vec<f64> = (0..6).map(|_| r.n()).collect::<Option<_>>()?; let k = r.n()?; let ap = |q: P| p(m[0] * q.x + m[2] * q.y + m[4], m[1] * q.x + m[3] * q.y + m[5]);
    while let Some(closed) = r.n() {
        let v = r.l(5)?; let n = v.len() / 5; let at = |i: usize| p(v[i * 5], v[i * 5 + 1]); let head = out.len(); out.push(0.0);
        for i in 0..n {
            let (a, z, b, s, w) = (at(i), at((i + 1) % n), v[i * 5 + 2], v[i * 5 + 3], v[i * 5 + 4]); let mut put = |q: P, b: f64, s: f64, w: f64| out.extend([i as f64, q.x, q.y, b, s * k, w * k]);
            if b == 0.0 || (i + 1 == n && closed == 0.0) || dist(a, z) < 1e-12 { put(ap(a), 0.0, s, w); continue; }
            let h = (1.0 - b * b) / (4.0 * b); let c = p((a.x + z.x) / 2.0 - (z.y - a.y) * h, (a.y + z.y) / 2.0 + (z.x - a.x) * h); let (r, a0, sw) = (dist(c, a), atan2(a.y - c.y, a.x - c.x), 4.0 * atan(b)); let m = (sw.abs() / (TAU / 48.0)).ceil().max(2.0);
            let on = |t: f64| ap(if t == 0.0 { a } else if t == 1.0 { z } else { let g = a0 + sw * t; p(c.x + cos(g) * r, c.y + sin(g) * r) }); let mut q = on(0.0);
            for j in 0..m as usize { let j = j as f64; let e = on((j + 1.0) / m); put(q, thru(q, on((j + 0.5) / m), e), s + (w - s) * j / m, s + (w - s) * (j + 1.0) / m); q = e; }
        }
        out[head] = ((out.len() - head - 1) / 6) as f64;
    } Some(())
}
