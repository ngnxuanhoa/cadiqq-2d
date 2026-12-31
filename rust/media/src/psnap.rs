//! Hình của trang PDF cho bắt điểm: đoạn thẳng, cung tròn (nhận ra từ đường Bézier) và đường cong còn lại.
//! Đọc luồng lệnh của pdraw.rs; chữ, ảnh, ô mẫu lặp và mặt nạ không tính.

const MAX: usize = 1_000_000;
type P = [f64; 2];

/// Một đường Bézier bậc ba nằm trên đường tròn → [tâm x, tâm y, bán kính, góc đầu, góc quét]
fn arc(b: &[P; 4]) -> Option<[f64; 5]> {
    let at = |t: f64| { let u = 1.0 - t; let w = [u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t]; [0, 1].map(|i| (0..4).map(|k| w[k] * b[k][i]).sum::<f64>()) };
    let (p, m, q) = (b[0], at(0.5), b[3]); let (a, c) = ([m[0] - p[0], m[1] - p[1]], [q[0] - p[0], q[1] - p[1]]); let d = 2.0 * (a[0] * c[1] - a[1] * c[0]); let (la, lc) = (a[0] * a[0] + a[1] * a[1], c[0] * c[0] + c[1] * c[1]);
    if !(d.abs() > 1e-3 * lc.max(la)) { return None; } // gần thẳng: giữ là đường cong
    let o = [p[0] + (c[1] * la - a[1] * lc) / d, p[1] + (a[0] * lc - c[0] * la) / d]; let r = ((p[0] - o[0]).powi(2) + (p[1] - o[1]).powi(2)).sqrt(); let tol = r * 6e-4 + 2e-4; // số thực 32 bit và cách dựng cung thường gặp
    for i in 1..8 { let v = at(i as f64 / 8.0); if (((v[0] - o[0]).powi(2) + (v[1] - o[1]).powi(2)).sqrt() - r).abs() > tol { return None; } }
    let g = |v: P| (v[1] - o[1]).atan2(v[0] - o[0]); let (a0, a1) = (g(p), g(q)); let t = std::f64::consts::TAU; let s = if d > 0.0 { (a1 - a0).rem_euclid(t) } else { -(a0 - a1).rem_euclid(t) }; Some([o[0], o[1], r, a0, s])
}

/// [đoạn thẳng x1 y1 x2 y2…, cung (tâm, bán kính, góc đầu, góc quét ngược chiều kim đồng hồ)…, đường cong 4 đỉnh…]
pub fn run(f: &[f32]) -> [Vec<f32>; 3] {
    let mut o: [Vec<f32>; 3] = Default::default(); let mut raw: [Vec<f64>; 3] = Default::default(); let mut i = 0; let g = |i: usize| f.get(i).copied().unwrap_or(0.0) as f64; let (mut c, mut s): (P, P) = ([0.0; 2], [0.0; 2]); let mut run: Option<[f64; 5]> = None; let mut use_ = false;
    // đường chỉ tính khi có tô hoặc vẽ nét, không tính đường chỉ dùng để cắt
    fn put(run: &mut Option<[f64; 5]>, r: &mut Vec<f64>) { if let Some(a) = run.take() { r.extend(a); } }
    while i < f.len() && o[0].len() < MAX * 4 && o[1].len() < MAX && o[2].len() < MAX * 2 {
        let k = f[i] as i32; if k != 3 { put(&mut run, &mut raw[1]); }
        match k {
            1 => { c = [g(i + 1), g(i + 2)]; s = c; i += 3; }
            2 | 4 => { let q = if k == 2 { [g(i + 1), g(i + 2)] } else { s }; if q != c { raw[0].extend([c[0], c[1], q[0], q[1]]); } c = q; i += if k == 2 { 3 } else { 1 }; }
            3 => {
                let b = [c, [g(i + 1), g(i + 2)], [g(i + 3), g(i + 4)], [g(i + 5), g(i + 6)]]; c = b[3]; i += 7; if b.iter().all(|p| *p == b[0]) { continue; }
                match arc(&b) {
                    Some(a) => { if let Some(q) = run.as_mut() { let e = 2e-3 * a[2] + 5e-4; if (q[0] - a[0]).abs() < e && (q[1] - a[1]).abs() < e && (q[2] - a[2]).abs() < e && q[4] * a[4] > 0.0 && (q[4] + a[4]).abs() < std::f64::consts::TAU + 0.01 { q[4] += a[4]; continue; } } put(&mut run, &mut raw[1]); run = Some(a); }
                    None => { put(&mut run, &mut raw[1]); let l = [b[1], b[2]].iter().all(|p| { let (d, e) = ([b[3][0] - b[0][0], b[3][1] - b[0][1]], [p[0] - b[0][0], p[1] - b[0][1]]); let n = (d[0] * d[0] + d[1] * d[1]).sqrt(); n > 0.0 && (d[0] * e[1] - d[1] * e[0]).abs() < 1e-3 * n && d[0] * e[0] + d[1] * e[1] > -1e-3 * n && d[0] * e[0] + d[1] * e[1] < n * n + 1e-3 * n }); if l { raw[0].extend([b[0][0], b[0][1], b[3][0], b[3][1]]); } else { raw[2].extend(b.iter().flatten()); } }
                }
            }
            10 => { if use_ {
                    o[0].extend(raw[0].iter().map(|v| *v as f32)); o[2].extend(raw[2].iter().map(|v| *v as f32));
                    for a in raw[1].chunks_exact(5) { let mut a = [a[0], a[1], a[2], a[3], a[4]]; if a[4].abs() > std::f64::consts::TAU - 0.01 { a[4] = std::f64::consts::TAU; } if a[4] < 0.0 { a[3] += a[4]; a[4] = -a[4]; } o[1].extend(a.map(|v| v as f32)); }
                } for r in raw.iter_mut() { r.clear(); } use_ = false; i += 1; }
            11 => { use_ = true; i += 6; } 12 => { use_ = true; i += 11 + f.get(i + 1).map_or(0, |n| *n as usize); }
            13 => i += 2, 14 | 15 | 24 => i += 1, 16 | 17 => i += 14, 18 => i += 9, 19 => i += 2, 20 => i += 18 + g(i + 1) as usize * 4, 21 => i += 10 + g(i + 1) as usize, 22 => i += 3 + g(i + 2) as usize, 23 => i += 6, 25 => i += 22 + g(i + 2) as usize,
            _ => break,
        }
    }
    o
}
