//! CADIQQ 2D — nhân tính hình cho lớp GPU (js/gl.js), dịch ra WebAssembly.
//!
//! `pat_segs`: cắt các đường mẫu mặt cắt theo vùng chẵn–lẻ của các vòng biên → đoạn [x0,y0,x1,y1,...].
//! Cùng thuật toán và cùng thứ tự phép tính với `patSegs` trong js/gl.js (kết quả trùng từng bit),
//! nhưng không cấp phát đối tượng: giao điểm của mọi đường mẫu nằm trong một mảng, chia ngăn bằng đếm trước.
//!
//! Giao tiếp với JS qua bộ nhớ tuyến tính: JS xin vùng nhập (`glk_inp`), ghi số liệu, gọi hàm, đọc vùng xuất (`glk_out`).
#![allow(static_mut_refs)]

static mut INP: Vec<f64> = Vec::new();
static mut OUT: Vec<f64> = Vec::new();
static mut EDGES: Vec<f64> = Vec::new();
static mut START: Vec<u32> = Vec::new();
static mut US: Vec<f64> = Vec::new();

/// Vùng nhập n số thực (cấp lại nếu thiếu). Con trỏ đổi sau mỗi lần bộ nhớ lớn lên: JS phải tạo lại khung nhìn.
#[no_mangle]
pub extern "C" fn glk_inp(n: usize) -> *mut f64 {
    unsafe {
        INP.clear();
        INP.resize(n, 0.0);
        INP.as_mut_ptr()
    }
}

/// Vùng xuất của lần gọi trước
#[no_mangle]
pub extern "C" fn glk_out() -> *const f64 {
    unsafe { OUT.as_ptr() }
}

/// Bố cục vùng nhập:
///   số họ đường; mỗi họ: ox, oy, ux, uy, nx, ny, dx, dy, số nét, tổng độ dài nét, các nét...;
///   số vòng; mỗi vòng: số điểm, x0, y0, x1, y1, ...
/// Trả về số phần tử đã ghi vào vùng xuất, hoặc -1 nếu quá `max_lines` đường / quá `limit` đoạn (như JS trả null).
#[no_mangle]
pub extern "C" fn glk_pat_segs(max_lines: f64, limit: f64, dot: f64) -> i32 {
    unsafe { pat_segs(&INP, &mut OUT, &mut EDGES, &mut START, &mut US, max_lines, limit, dot) }
}

#[allow(clippy::too_many_arguments)]
pub fn pat_segs(inp: &[f64], out: &mut Vec<f64>, edges: &mut Vec<f64>, start: &mut Vec<u32>, us: &mut Vec<f64>, max_lines: f64, limit: f64, dot: f64) -> i32 {
    out.clear();
    if inp.is_empty() {
        return 0;
    }
    let nf = inp[0] as usize;
    let mut p = 1usize;
    let mut fam_at = Vec::with_capacity(nf);
    for _ in 0..nf {
        fam_at.push(p);
        p += 10 + inp[p + 8] as usize;
    }
    let loops_at = p;
    let cap = limit * 4.0;
    let mut n_lines = 0.0f64;
    for &f in &fam_at {
        let (ox, oy, ux, uy, nx, ny, dx, dy) = (inp[f], inp[f + 1], inp[f + 2], inp[f + 3], inp[f + 4], inp[f + 5], inp[f + 6], inp[f + 7]);
        if dy.abs() < 1e-9 {
            continue;
        }
        let nd = inp[f + 8] as usize;
        let tot = inp[f + 9];
        let dashes = &inp[f + 10..f + 10 + nd];
        // cạnh biên trong hệ (u dọc đường mẫu, n = số thứ tự đường)
        edges.clear();
        let (mut kmin, mut kmax) = (f64::INFINITY, f64::NEG_INFINITY);
        let mut q = loops_at;
        let nl = inp[q] as usize;
        q += 1;
        for _ in 0..nl {
            let np = inp[q] as usize;
            q += 1;
            let pts = &inp[q..q + 2 * np];
            q += 2 * np;
            for i in 0..np {
                let j = (i + 1) % np;
                let (px, py, qx, qy) = (pts[2 * i], pts[2 * i + 1], pts[2 * j], pts[2 * j + 1]);
                let pu = (px - ox) * ux + (py - oy) * uy;
                let pn = ((px - ox) * nx + (py - oy) * ny) / dy;
                let qu = (qx - ox) * ux + (qy - oy) * uy;
                let qn = ((qx - ox) * nx + (qy - oy) * ny) / dy;
                if pn == qn {
                    continue;
                }
                edges.extend_from_slice(&[pu, pn, qu, qn]);
                kmin = kmin.min(pn.min(qn).ceil());
                kmax = kmax.max(pn.max(qn).floor());
            }
        }
        if edges.is_empty() || kmax < kmin {
            continue;
        }
        n_lines += kmax - kmin + 1.0;
        if n_lines > max_lines {
            return -1;
        }
        let nk = (kmax - kmin + 1.0) as usize;
        // đếm giao điểm từng đường → vị trí ngăn; rồi ghi giao điểm vào ngăn
        start.clear();
        start.resize(nk + 1, 0);
        for e in edges.chunks_exact(4) {
            let (lo, hi) = (e[1].min(e[3]), e[1].max(e[3]));
            let mut k = lo.ceil();
            while k < hi {
                start[(k - kmin) as usize + 1] += 1;
                k += 1.0;
            }
        }
        for j in 0..nk {
            start[j + 1] += start[j];
        }
        us.clear();
        us.resize(start[nk] as usize, 0.0);
        {
            let mut pos: Vec<u32> = start[..nk].to_vec();
            for e in edges.chunks_exact(4) {
                let (pu, pn, qu, qn) = (e[0], e[1], e[2], e[3]);
                let (lo, hi) = (pn.min(qn), pn.max(qn));
                let mut k = lo.ceil();
                while k < hi {
                    // nửa mở [lo, hi): đỉnh chung hai cạnh chỉ tính một lần
                    let t = (k - pn) / (qn - pn);
                    let u = pu + (qu - pu) * t;
                    let j = (k - kmin) as usize;
                    us[pos[j] as usize] = u;
                    pos[j] += 1;
                    k += 1.0;
                }
            }
        }
        for j in 0..nk {
            let ts = &mut us[start[j] as usize..start[j + 1] as usize];
            if ts.len() < 2 {
                continue;
            }
            ts.sort_unstable_by(|a, b| a.partial_cmp(b).unwrap_or(core::cmp::Ordering::Equal));
            let k = j as f64 + kmin;
            let (bx, by, sh) = (ox + nx * dy * k, oy + ny * dy * k, dx * k); // gốc đường k (dịch theo u: k·dx)
            let mut i = 0;
            while i + 1 < ts.len() {
                let (a0, b0) = (ts[i], ts[i + 1]);
                i += 2;
                if b0 - a0 < 1e-9 {
                    continue;
                }
                if nd == 0 {
                    out.extend_from_slice(&[bx + ux * a0, by + uy * a0, bx + ux * b0, by + uy * b0]);
                } else if tot > 1e-9 {
                    let (a1, b1) = (a0 - sh, b0 - sh);
                    let mut t = (a1 / tot).floor() * tot;
                    while t < b1 {
                        for &dd in dashes {
                            let len = dd.abs();
                            let (s0, s1) = (t, t + len);
                            t = s1;
                            if dd >= 0.0 && s1 >= a1 && s0 <= b1 {
                                let c0 = s0.max(a1);
                                let c1 = (if dd == 0.0 { s0 + dot } else { s1 }).min(b1);
                                if c1 >= c0 {
                                    let (u0, u1) = (c0 + sh, c1 + sh);
                                    out.extend_from_slice(&[bx + ux * u0, by + uy * u0, bx + ux * u1, by + uy * u1]);
                                }
                            }
                            if t >= b1 {
                                break;
                            }
                        }
                        if out.len() as f64 > cap {
                            return -1;
                        }
                    }
                }
                if out.len() as f64 > cap {
                    return -1;
                }
            }
        }
    }
    out.len() as i32
}
