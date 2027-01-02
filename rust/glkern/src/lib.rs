//! CADIQQ 2D — nhân tính hình cho lớp GPU (js/gl.js), dịch ra WebAssembly.
//!
//! `pat_segs`: cắt các đường mẫu mặt cắt theo vùng chẵn–lẻ của các vòng biên → đoạn [x0,y0,x1,y1,...].
//! Cùng thuật toán và cùng thứ tự phép tính với `patSegs` trong js/gl.js (kết quả trùng từng bit),
//! nhưng không cấp phát đối tượng: giao điểm của mọi đường mẫu nằm trong một mảng, chia ngăn bằng đếm trước.
//!
//! Giao tiếp với JS qua bộ nhớ tuyến tính: JS xin vùng nhập (`glk_inp`), ghi số liệu, gọi hàm, đọc vùng xuất (`glk_out`).
#![allow(static_mut_refs)]

mod aff;
mod cel;
mod arr;
mod auto;
mod cone;
mod cons;
mod crv;
mod dynb;
mod ext;
mod hat;
mod geo;
mod fitc;
mod gpl;
mod acn;
mod ole;
mod acis;
mod dxg;
mod clp;
mod hb;
mod gap;
mod imp;
mod off;
mod plc;
mod rbool;
mod rcv;
mod reg;
mod ovk;
mod cur;
mod near;
mod spl;
mod sto;
mod same;
mod tidy;
mod trm;
mod shx;
mod alo;
mod dims;
mod snp;
mod wid;
mod wop;
mod mkc;
mod mtx;

/// Phần kéo dài ngầm của cạnh cắt, cạnh biên (xem imp.rs). imp_load: 1 = nhận được; imp_ask: độ dài vùng xuất
#[no_mangle]
pub extern "C" fn imp_load() -> i32 { unsafe { imp::load(&INP, IMP.get_or_insert_with(Default::default)) as i32 } }
#[no_mangle]
pub extern "C" fn imp_ask() -> i32 { unsafe { match &mut IMP { Some(s) => imp::ask(&INP, &mut OUT, s), None => OUT.clear() } OUT.len() as i32 } }
static mut IMP: Option<imp::Store> = None;
/// TRIM, EXTEND, BREAK (xem trm.rs)
#[no_mangle]
pub extern "C" fn trm_run() -> i32 { unsafe { trm::run(&INP, &mut OUT, TRM.get_or_insert_with(Default::default), &mut IMP); OUT.len() as i32 } }
static mut TRM: Option<trm::Ses> = None;
/// Phông nét SHX (xem shx.rs). shx_load đọc tệp phông ở glk_inp8
#[no_mangle]
pub extern "C" fn shx_load() -> i32 { unsafe { shx::load(&INP8, &mut OUT, SHX.get_or_insert_with(Default::default)); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn shx_run() -> i32 { unsafe { shx::run(&INP, &mut OUT, SHX.get_or_insert_with(Default::default)); OUT.len() as i32 } }
static mut SHX: Option<shx::Lib> = None;
/// MTEXT (xem mtx.rs). mtx_parse: cao, rộng, nghiêng, chuỗi… → tên các phông; mtx_dump: kết quả đọc; mtx_layout: xếp chữ → 1, … | 0 (chữ thường: vẽ như cũ)
#[no_mangle]
pub extern "C" fn mtx_parse() -> i32 { unsafe { OUT.clear(); if INP.len() >= 3 { let s: Vec<u16> = INP[3..].iter().map(|&c| c as u16).collect(); let d = mtx::Doc::parse(&s, INP[0], INP[1], INP[2]); d.names(&mut OUT); MTX = Some(d); } OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn mtx_dump() -> i32 { unsafe { OUT.clear(); if let Some(d) = &MTX { d.dump(&mut OUT); } OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn mtx_layout() -> i32 { unsafe { OUT.clear(); if let Some(d) = &MTX { if mtx::layout(&mut spl::Rd(&INP, 0), d, SHX.get_or_insert_with(Default::default), &mut OUT).is_none() { OUT.clear(); } } OUT.len() as i32 } }
static mut MTX: Option<mtx::Doc> = None;
/// Hình cho các lệnh vẽ, sửa bổ sung (xem mkc.rs)
#[no_mangle]
pub extern "C" fn mkc_run() -> i32 { unsafe { mkc::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Đi dọc theo đường, BLEND, gộp đường (xem alo.rs)
#[no_mangle]
pub extern "C" fn alo_run() -> i32 { unsafe { alo::run(&INP, &mut OUT, ALO.get_or_insert_with(Default::default)); OUT.len() as i32 } }
/// Bắt điểm (xem snp.rs)
#[no_mangle]
pub extern "C" fn snp_run() -> i32 { unsafe { snp::run(&INP, &mut OUT, ALO.get_or_insert_with(Default::default)); OUT.len() as i32 } }
static mut ALO: Option<alo::Cache> = None;
/// Đa tuyến có bề rộng (xem wid.rs)
#[no_mangle]
pub extern "C" fn wid_run() -> i32 { unsafe { wid::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Hình kích thước, khung dung sai (xem dims.rs)
#[no_mangle]
pub extern "C" fn dims_run() -> i32 { unsafe { dims::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Thuật toán spline (xem spl.rs). Vùng nhập/xuất: glk_inp / glk_out
#[no_mangle]
pub extern "C" fn spl_run() -> i32 { unsafe { spl::run(&INP, &mut OUT, &mut SPL_LAST); OUT.len() as i32 } }
static mut SPL_LAST: spl::Cache = Vec::new();
/// Tính toán trên đường bất kỳ (xem cur.rs)
#[no_mangle]
pub extern "C" fn cur_run() -> i32 { unsafe { cur::run(&INP, &mut OUT, &mut SPL_LAST); OUT.len() as i32 } }

/// Dò ràng buộc cho AUTOCONSTRAIN (xem auto.rs)
#[no_mangle]
pub extern "C" fn auto_run() -> i32 { unsafe { auto::run(&INP, &mut OUT); OUT.len() as i32 } }

/// Đối tượng nguồn của từng cạnh biên mặt cắt (xem near.rs)
#[no_mangle]
pub extern "C" fn near_run() -> i32 { unsafe { near::run(&INP, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn near_gap() -> f64 { unsafe { near::gap(&INP) } }

/// Khung bao của cả bản vẽ (xem ext.rs)
#[no_mangle]
pub extern "C" fn ext_run() -> i32 { unsafe { ext::run(&INP, &mut OUT); OUT.len() as i32 } }

/// Kho hình học (xem sto.rs). Số hiệu kho từ 0; sto_new dùng lại chỗ của kho đã bỏ
#[no_mangle]
pub extern "C" fn sto_new() -> usize { unsafe { let k = STO.iter().position(|s| s.is_none()).unwrap_or_else(|| { STO.push(None); STO.len() - 1 }); STO[k] = Some(Default::default()); k } }
#[no_mangle]
pub extern "C" fn sto_free(k: usize) { unsafe { if let Some(s) = STO.get_mut(k) { *s = None; } } }
/// Bỏ hết hình, giữ chỗ nhớ để nạp lại
#[no_mangle]
pub extern "C" fn sto_clear(k: usize) { unsafe { if let Some(Some(s)) = STO.get_mut(k) { s.clear(); } } }
/// Ghi, sửa, xoá đối tượng theo vùng nhập. 1: nhận đủ
#[no_mangle]
pub extern "C" fn sto_put(k: usize) -> i32 { unsafe { match STO.get_mut(k) { Some(Some(s)) => s.put(&INP) as i32, _ => 0 } } }
/// Khung bao; 4: có kết quả ở vùng xuất
#[no_mangle]
pub extern "C" fn sto_ext(k: usize) -> i32 { unsafe { OUT.clear(); if let Some(Some(s)) = STO.get(k) { s.ext(&INP, &mut OUT); } OUT.len() as i32 } }
/// Bộ nhớ kho đang giữ (byte)
#[no_mangle]
pub extern "C" fn sto_bytes(k: usize) -> usize { unsafe { match STO.get(k) { Some(Some(s)) => s.bytes(), _ => 0 } } }
static mut STO: Vec<Option<sto::Store>> = Vec::new();

/// Dọn một đa tuyến (xem ovk.rs)
#[no_mangle]
pub extern "C" fn ovk_clean() -> i32 { unsafe { ovk::clean_one(&INP, &mut OUT); OUT.len() as i32 } }
/// OVERKILL (xem ovk.rs). Vùng nhập/xuất: glk_inp / glk_out
#[no_mangle]
pub extern "C" fn ovk_run() -> i32 { unsafe { ovk::run(&INP, &mut OUT); OUT.len() as i32 } }

/// OFFSET đa tuyến (xem off.rs), OFFSET elip và spline (xem crv.rs). Vùng nhập/xuất: glk_inp / glk_out
#[no_mangle]
pub extern "C" fn off_pline() -> i32 { unsafe { off::offset(&INP, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn off_curve() -> i32 { unsafe { crv::offset(&INP, &mut OUT, &mut OFF_SRC); OUT.len() as i32 } }
static mut OFF_SRC: Option<crv::Src> = None;

/// Mặt cắt, elip (xem hat.rs); đồ thị khối động (xem dynb.rs)
#[no_mangle]
pub extern "C" fn hat_run() -> i32 { unsafe { hat::run(&INP, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn dyn_run() -> i32 { unsafe { dynb::run(&INP, &mut OUT); OUT.len() as i32 } }
/// FILLET / CHAMFER trên đa tuyến (xem plc.rs)
#[no_mangle]
pub extern "C" fn plc_run() -> i32 { unsafe { plc::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Hình của khối phóng lệch (xem aff.rs)
#[no_mangle]
pub extern "C" fn aff_run() -> i32 { unsafe { aff::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Ghép đường hở thành vòng kín cho REGION (xem reg.rs)
#[no_mangle]
pub extern "C" fn reg_run() -> i32 { unsafe { reg::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Hợp, trừ, giao vùng; đặc trưng hình học (xem rbool.rs, rcv.rs)
#[no_mangle]
pub extern "C" fn rbool_run() -> i32 { unsafe { rcv::boolean(&INP, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn rbool_mass() -> i32 { unsafe { rcv::mass(&INP, &mut OUT); OUT.len() as i32 } }
/// Cạnh cong thật của vùng (xem rcv.rs)
#[no_mangle]
pub extern "C" fn rcv_run() -> i32 { unsafe { rcv::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Bộ giải ràng buộc (xem cons.rs)
#[no_mangle]
pub extern "C" fn cons_run() -> i32 { unsafe { cons::run(&INP, &mut OUT); OUT.len() as i32 } }
static mut POLY: Vec<f64> = Vec::new();
/// Các vòng (x y b) ở vùng nhập → chia cung, giữ lại cho hat_tris / hat_pats; trả về tổng số điểm
#[no_mangle]
pub extern "C" fn hat_loops() -> i32 { unsafe { hat::flat(&INP, &mut POLY) as i32 } }
#[no_mangle]
pub extern "C" fn hat_tris() -> i32 { unsafe { OUT.clear(); fill_tris(&POLY, &mut OUT) } }
/// Như glk_pat_segs, vùng nhập chỉ có các họ đường
#[no_mangle]
pub extern "C" fn hat_pats(max_lines: f64, limit: f64, dot: f64) -> i32 { unsafe { INP.extend_from_slice(&POLY); pat_segs(&INP, &mut OUT, &mut EDGES, &mut START, &mut US, max_lines, limit, dot) } }

/// Dò đường bao kín quanh điểm (xem hb.rs). Vùng nhập/xuất: glk_inp / glk_out
#[no_mangle]
pub extern "C" fn hb_find() -> i32 { unsafe { hb::find(&INP, &mut OUT); OUT.len() as i32 } }
static mut GRAPHS: Vec<Option<hb::Graph>> = Vec::new();
/// Dựng và giữ đồ thị của nhóm nét ở vùng nhập (cùng dạng hb_find, bỏ qua điểm và outer) → số thứ tự, -1: dữ liệu lạ
#[no_mangle]
pub extern "C" fn hb_build() -> i32 { unsafe { match hb::build(&INP) { None => -1, g => { GRAPHS.push(g); GRAPHS.len() as i32 - 1 } } } }
/// Dò điểm trên đồ thị đang giữ; vùng nhập: các mã outer. Kết quả như hb_find
#[no_mangle]
pub extern "C" fn hb_ask(k: i32, px: f64, py: f64) -> i32 { unsafe { OUT.clear(); match GRAPHS.get(k as usize) { Some(Some(g)) => hb::ask(g, px, py, &INP, &mut OUT), _ => OUT.push(-1.0) } OUT.len() as i32 } }
/// Bỏ một đồ thị đang giữ; -1: bỏ tất cả
#[no_mangle]
pub extern "C" fn hb_drop(k: i32) { unsafe { if k < 0 { GRAPHS = Vec::new(); } else if let Some(g) = GRAPHS.get_mut(k as usize) { *g = None; } } }

/// Đường bao ngoài của từng cụm nét; vùng nhập như hb_find
#[no_mangle]
pub extern "C" fn hb_outline() -> i32 { unsafe { hb::outline(&INP, &mut OUT); OUT.len() as i32 } }
/// Cắt theo XCLIP (xem clp.rs)
#[no_mangle]
pub extern "C" fn clp_run() -> i32 { unsafe { clp::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Phần tính của đọc, ghi DXF / DWG (xem dxg.rs)
#[no_mangle]
pub extern "C" fn dxg_run() -> i32 { unsafe { dxg::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Hình ACIS của REGION (xem acis.rs): đọc SAB, SAT, kho AcDs ở glk_inp8; dựng từ glk_inp → glk_out8
#[no_mangle]
pub extern "C" fn acis_sab() -> i32 { unsafe { acis::read(&INP8, false, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn acis_sat() -> i32 { unsafe { acis::read(&INP8, true, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn acis_ds() -> i32 { unsafe { acis::acds(&INP8, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn acis_build() -> i32 { unsafe { acis::build(&INP, &mut OUT8); OUT8.len() as i32 } }
/// Vùng xuất dạng byte
#[no_mangle]
pub extern "C" fn glk_out8() -> *const u8 { unsafe { OUT8.as_ptr() } }
/// Đối tượng OLE nhúng, WMF (xem ole.rs); đọc glk_inp8
#[no_mangle]
pub extern "C" fn ole_run() -> i32 { unsafe { ole::run(&INP8, &mut OUT); OUT.len() as i32 } }
#[no_mangle]
pub extern "C" fn ole_wmf() -> i32 { unsafe { ole::run_wmf(&INP8, &mut OUT); OUT.len() as i32 } }
/// Mạng ràng buộc của AutoCAD (xem acn.rs)
#[no_mangle]
pub extern "C" fn acn_run() -> i32 { unsafe { acn::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Chỗ rộng nhất cho chữ trong ô khung tên (xem cel.rs)
#[no_mangle]
pub extern "C" fn cel_run() -> i32 { unsafe { cel::run(&INP, &mut OUT); OUT.len() as i32 } }
/// Nối khe hở của đường bao (xem gap.rs)
#[no_mangle]
pub extern "C" fn gap_run() -> i32 { unsafe { gap::run(&INP, &mut OUT); OUT.len() as i32 } }

/// Đỉnh GPU của cung và đa tuyến có cung (xem gpl.rs): trả về số số thực 32 bit ở gpl_out; -1: JS tự tính
#[no_mangle]
pub extern "C" fn gpl_arc(cx: f64, cy: f64, r: f64, a0: f64, sw: f64, ox: f64, oy: f64, z: f64, tol: f64, max: f64) -> i32 { unsafe { GPL.one(geo::p(cx, cy), r, a0, sw, &gpl::Env { ox, oy, z, tol, max }) } }
/// Vùng nhập: [x, y, độ khum] từng đỉnh; flags: 1 kín, 2 PLINEGEN
#[no_mangle]
pub extern "C" fn gpl_pline(flags: i32, ox: f64, oy: f64, z: f64, tol: f64, max: f64) -> i32 { unsafe { GPL.pline(&INP, flags & 1 != 0, flags & 2 != 0, &gpl::Env { ox, oy, z, tol, max }) } }
/// Các việc gộp (xem gpl.rs, `run`)
#[no_mangle]
pub extern "C" fn gpl_run() -> i32 { unsafe { GPL.run(&INP, &mut OUT) } }
#[no_mangle]
pub extern "C" fn gpl_out() -> *const f32 { unsafe { GPL.out.as_ptr() } }
static mut GPL: gpl::Baker = gpl::Baker::new();

/// Dấu FNV-1a của n byte đầu vùng nhập (hash ở js/hatch.js)
#[no_mangle]
pub extern "C" fn glk_fnv(n: usize) -> u32 { unsafe { let n = n.min(INP.len() * 8); core::slice::from_raw_parts(INP.as_ptr() as *const u8, n).iter().fold(0x811c9dc5u32, |h, &b| (h ^ b as u32).wrapping_mul(16777619)) } }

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

/* ---------- Atlas chữ: trường khoảng cách có dấu (SDF) ----------
   Cùng phép tính, cùng thứ tự với `sdf` / `edt` / `edt1d` trong js/gl.js (kết quả trùng từng byte).
   Vào: ảnh RGBA w×h của một ký tự (lấy kênh alpha). Ra: SDF 0..255 (w×h byte). */
static mut INP8: Vec<u8> = Vec::new();
static mut OUT8: Vec<u8> = Vec::new();
const INF: f64 = 1e20;
const SDF_CUT: f64 = 0.25;
const SDF_RAD: f64 = 8.0;

/// Vùng nhập n byte
#[no_mangle]
pub extern "C" fn glk_inp8(n: usize) -> *mut u8 {
    unsafe {
        INP8.clear();
        INP8.resize(n, 0);
        INP8.as_mut_ptr()
    }
}

/// SDF từ ảnh RGBA (vùng nhập 4·w·h byte) → vùng xuất w·h byte (con trỏ trả về)
#[no_mangle]
pub extern "C" fn glk_sdf(w: usize, h: usize) -> *const u8 {
    unsafe {
        let n = w * h;
        OUT8.clear();
        OUT8.resize(n, 0);
        let a: Vec<f64> = (0..n).map(|i| INP8[i * 4 + 3] as f64 / 255.0).collect();
        sdf(&a, w, h, &mut OUT8);
        OUT8.as_ptr()
    }
}

fn edt1d(g: &mut [f64], off: usize, stride: usize, n: usize, f: &mut [f64], v: &mut [u16], z: &mut [f64]) {
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    f[0] = g[off];
    let mut k: isize = 0;
    let mut s: f64;
    for q in 1..n {
        f[q] = g[off + q * stride];
        let qf = q as f64;
        let q2 = qf * qf;
        loop {
            let r = v[k as usize] as usize;
            let rf = r as f64;
            s = (f[q] - f[r] + q2 - rf * rf) / (qf - rf) / 2.0;
            // do { … } while (s <= z[k] && --k > -1)
            if !(s <= z[k as usize]) {
                break;
            }
            k -= 1;
            if k <= -1 {
                break;
            }
        }
        k += 1;
        v[k as usize] = q as u16;
        z[k as usize] = s;
        z[k as usize + 1] = INF;
    }
    let mut k = 0usize;
    for q in 0..n {
        let qf = q as f64;
        while z[k + 1] < qf {
            k += 1;
        }
        let r = v[k] as usize;
        let d = qf - r as f64;
        g[off + q * stride] = f[r] + d * d;
    }
}

fn edt(g: &mut [f64], w: usize, h: usize) {
    let n = w.max(h);
    let mut f = vec![0.0f64; n];
    let mut v = vec![0u16; n];
    let mut z = vec![0.0f64; n + 1];
    for x in 0..w {
        edt1d(g, x, w, h, &mut f, &mut v, &mut z);
    }
    for y in 0..h {
        edt1d(g, y * w, 1, w, &mut f, &mut v, &mut z);
    }
}

/// Math.round của JS (nửa làm tròn lên phía +∞)
#[inline]
fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

pub fn sdf(alpha: &[f64], w: usize, h: usize, out: &mut [u8]) {
    let n = w * h;
    let mut go = vec![0.0f64; n];
    let mut gi = vec![0.0f64; n];
    for i in 0..n {
        let a = alpha[i];
        go[i] = if a >= 1.0 { 0.0 } else if a <= 0.0 { INF } else { let t = (0.5 - a).max(0.0); t * t };
        gi[i] = if a >= 1.0 { INF } else if a <= 0.0 { 0.0 } else { let t = (a - 0.5).max(0.0); t * t };
    }
    edt(&mut go, w, h);
    edt(&mut gi, w, h);
    for i in 0..n {
        let d = go[i].sqrt() - gi[i].sqrt();
        let r = js_round(255.0 - 255.0 * (d / SDF_RAD + SDF_CUT));
        // Uint8ClampedArray: NaN → 0, kẹp 0..255
        out[i] = if r.is_nan() { 0 } else if r <= 0.0 { 0 } else if r >= 255.0 { 255 } else { r as u8 };
    }
}

/* ---------- Chia nét spline (NURBS) theo sai số dây cung ----------
   Cùng thuật toán, cùng thứ tự phép tính với `splinePts` (js/gl.js) và `sPt` / `span` (js/curves.js): kết quả trùng từng bit.
   Vùng nhập (glk_inp): bậc, số đỉnh n, có trọng số (0/1), số nút m, x0,y0,…(n đỉnh), [w0…(n)], nút…(m).
   Ra (glk_out): x0,y0,x1,y1,…; trả về số phần tử. */
#[no_mangle]
pub extern "C" fn glk_spline(tol: f64) -> i32 {
    unsafe {
        OUT.clear();
        spline_pts(&INP, tol, &mut OUT);
        OUT.len() as i32
    }
}

struct Spl<'a> { p: usize, n: usize, c: &'a [f64], w: Option<&'a [f64]>, k: &'a [f64], d: Vec<[f64; 3]> }

impl<'a> Spl<'a> {
    fn span(&self, u: f64) -> usize {
        let (n, p, k) = (self.n, self.p, self.k);
        if u >= k[n] {
            let mut i = n - 1;
            while i > p && k[i] >= k[n] { i -= 1; }
            return i;
        }
        let mut i = p;
        while i < n - 1 && u >= k[i + 1] { i += 1; }
        i
    }
    fn pt(&mut self, u: f64) -> (f64, f64) {
        let p = self.p; let i = self.span(u); let k = self.k;
        for j in 0..=p {
            let ix = i - p + j; let wj = match self.w { Some(w) => w[ix], None => 1.0 };
            self.d[j] = [self.c[2 * ix] * wj, self.c[2 * ix + 1] * wj, wj];
        }
        for r in 1..=p {
            let mut j = p;
            while j >= r {
                let i0 = i - p + j; let den = k[i0 + p - r + 1] - k[i0]; let a = if den == 0.0 { 0.0 } else { (u - k[i0]) / den };
                let (x, y) = (self.d[j - 1], self.d[j]);
                self.d[j] = [(1.0 - a) * x[0] + a * y[0], (1.0 - a) * x[1] + a * y[1], (1.0 - a) * x[2] + a * y[2]];
                j -= 1;
            }
        }
        let h = self.d[p];
        (h[0] / h[2], h[1] / h[2])
    }
}

/// Math.max(0, Math.min(1, x)) của JS (NaN đi qua)
#[inline]
fn clamp01(x: f64) -> f64 { if x.is_nan() { x } else if x > 1.0 { 1.0 } else if x < 0.0 { 0.0 } else { x } }

fn spline_pts(inp: &[f64], tol: f64, o: &mut Vec<f64>) {
    let p = inp[0] as usize; let n = inp[1] as usize; let hw = inp[2] != 0.0; let m = inp[3] as usize;
    let mut at = 4; let c = &inp[at..at + 2 * n]; at += 2 * n;
    let w = if hw { let w = &inp[at..at + n]; at += n; Some(w) } else { None };
    let k = &inp[at..at + m];
    let mut s = Spl { p, n, c, w, k, d: vec![[0.0; 3]; p + 1] };
    let (u0, u1) = (k[p], k[n]);
    let mut kn: Vec<f64> = Vec::new();
    for &x in k { if x >= u0 && x <= u1 && (kn.is_empty() || x > *kn.last().unwrap()) { kn.push(x); } }
    let (mut px, mut py) = s.pt(kn[0]); o.push(px); o.push(py);
    if p <= 1 { for &x in &kn[1..] { let q = s.pt(x); o.push(q.0); o.push(q.1); } return; }
    let t2 = tol * tol;
    fn seg(s: &mut Spl, o: &mut Vec<f64>, t2: f64, ua: f64, a: (f64, f64), ub: f64, b: (f64, f64), lv: u32) {
        if lv < 4 {
            let um = (ua + ub) / 2.0; let q = s.pt(um);
            let (dx, dy) = (b.0 - a.0, b.1 - a.1); let l = dx * dx + dy * dy;
            let (mut ex, mut ey) = (q.0 - a.0, q.1 - a.1);
            if l > 0.0 { let t = clamp01((ex * dx + ey * dy) / l); ex -= t * dx; ey -= t * dy; }
            if ex * ex + ey * ey > t2 { seg(s, o, t2, ua, a, um, q, lv + 1); seg(s, o, t2, um, q, ub, b, lv + 1); return; }
        }
        o.push(b.0); o.push(b.1);
    }
    for i in 0..kn.len() - 1 {
        let (a, b) = (kn[i], kn[i + 1]);
        for j in 0..4 {
            let jf = j as f64;
            let ua = a + (b - a) * jf / 4.0; let ub = if j == 3 { b } else { a + (b - a) * (jf + 1.0) / 4.0 };
            let bp = s.pt(ub); seg(&mut s, o, t2, ua, (px, py), ub, bp, 0); px = bp.0; py = bp.1;
        }
    }
}

/* ---------- Tam giác hoá vùng chẵn–lẻ (mặt cắt đặc / tô) ----------
   Cùng thuật toán, cùng thứ tự phép tính với `fillTris` (js/gl.js): quét theo dải y giữa các tung độ đỉnh,
   cạnh hoạt động sắp theo hoành độ giữa dải, ghép từng cặp thành hình thang = 2 tam giác. Sắp xếp ổn định
   như Array.prototype.sort của JS → kết quả trùng từng bit.
   Vùng nhập (glk_inp): số vòng; mỗi vòng: số điểm, x0, y0, x1, y1, ...
   Ra (glk_out): x0,y0,x1,y1,… (6 điểm mỗi hình thang); trả về số phần tử, -1 nếu có số không hữu hạn (JS tự làm). */
#[derive(Clone, Copy)]
struct FEdge { y0: f64, y1: f64, x0: f64, k: f64 }

/// So sánh kiểu `(p, q) => p - q` của JS (NaN coi như bằng)
#[inline]
fn js_cmp(a: f64, b: f64) -> core::cmp::Ordering {
    let d = a - b;
    if d < 0.0 { core::cmp::Ordering::Less } else if d > 0.0 { core::cmp::Ordering::Greater } else { core::cmp::Ordering::Equal }
}

#[no_mangle]
pub extern "C" fn glk_fill_tris() -> i32 {
    unsafe {
        OUT.clear();
        fill_tris(&INP, &mut OUT)
    }
}

fn fill_tris(inp: &[f64], out: &mut Vec<f64>) -> i32 {
    let nl = inp[0] as usize; let mut o = 1usize;
    let mut ys: Vec<f64> = Vec::new(); let mut e2: Vec<FEdge> = Vec::new();
    for _ in 0..nl {
        let n = inp[o] as usize; o += 1; let p = &inp[o..o + 2 * n]; o += 2 * n;
        if !p.iter().all(|v| v.is_finite()) { continue; } // vòng hỏng: bỏ
        for i in 0..n {
            let (ax, ay) = (p[2 * i], p[2 * i + 1]); let j = (i + 1) % n; let (bx, by) = (p[2 * j], p[2 * j + 1]);
            ys.push(ay);
            if ay == by { continue; }
            let e = if ay < by { FEdge { y0: ay, y1: by, x0: ax, k: (bx - ax) / (by - ay) } } else { FEdge { y0: by, y1: ay, x0: bx, k: (ax - bx) / (ay - by) } };
            if !e.k.is_finite() { continue; } // gần như nằm ngang
            e2.push(e);
        }
    }
    ys.sort_by(|a, b| js_cmp(*a, *b));
    e2.sort_by(|a, b| js_cmp(a.y0, b.y0));
    let mut act: Vec<FEdge> = Vec::new(); let mut cr: Vec<(f64, FEdge)> = Vec::new(); let mut ei = 0usize;
    let mut i = 0usize;
    while i + 1 < ys.len() {
        let (y0, y1) = (ys[i], ys[i + 1]); i += 1;
        if y1 - y0 < 1e-12 { continue; }
        let ym = (y0 + y1) / 2.0;
        while ei < e2.len() && e2[ei].y0 < ym { act.push(e2[ei]); ei += 1; }
        act.retain(|e| e.y1 > ym);
        cr.clear(); for e in act.iter() { cr.push((e.x0 + e.k * (ym - e.y0), *e)); }
        cr.sort_by(|p, q| js_cmp(p.0, q.0));
        let mut j = 0usize;
        while j + 1 < cr.len() {
            let (a, b) = (cr[j].1, cr[j + 1].1);
            let ax0 = a.x0 + a.k * (y0 - a.y0); let ax1 = a.x0 + a.k * (y1 - a.y0);
            let bx0 = b.x0 + b.k * (y0 - b.y0); let bx1 = b.x0 + b.k * (y1 - b.y0);
            out.extend_from_slice(&[ax0, y0, bx0, y0, bx1, y1, ax0, y0, bx1, y1, ax1, y1]);
            j += 2;
        }
    }
    out.len() as i32
}

/* ---------- Cây R: thứ tự nạp hàng loạt (OMT) ----------
   Cùng thuật toán với `RTree.build` / `multiSelect` / `quickselect` (js/rtree.js): sắp từng phần mảng chỉ số theo minx rồi miny.
   Cấu trúc cây chỉ phụ thuộc số phần tử, nên JS dựng nút theo thứ tự trả về mà không phải so sánh đối tượng.
   log / exp / pow gọi đúng Math.log / Math.exp / Math.pow của JS (nhập từ JS) để mọi biên chọn mẫu trùng tới từng bit.
   Vùng nhập (glk_inp): minx0, miny0, minx1, miny1, ...; ra: n chỉ số u32 (rt_out). */
#[link(wasm_import_module = "env")]
extern "C" {
    fn js_log(x: f64) -> f64;
    fn js_exp(x: f64) -> f64;
    fn js_pow(x: f64, y: f64) -> f64;
}

static mut RT_IDX: Vec<u32> = Vec::new();
static mut RT_IT: Vec<RtIt> = Vec::new();

#[derive(Clone, Copy)]
struct RtIt { k: [f64; 2], i: u32 }

#[no_mangle]
pub extern "C" fn rt_out() -> *const u32 { unsafe { RT_IDX.as_ptr() } }

/// Trả về 0 khi xong
#[no_mangle]
pub extern "C" fn rt_order(n: usize, max_entries: usize) -> i32 {
    unsafe {
        RT_IT.clear(); RT_IT.reserve(n);
        for i in 0..n { RT_IT.push(RtIt { k: [INP[2 * i], INP[2 * i + 1]], i: i as u32 }); }
        if n > 0 { let mut r = Rt { a: &mut RT_IT, me: max_entries as f64 }; r.build(0, n as isize - 1, 0.0); }
        RT_IDX.clear(); RT_IDX.extend(RT_IT.iter().map(|t| t.i));
        0
    }
}

struct Rt<'a> { a: &'a mut Vec<RtIt>, me: f64 }

impl<'a> Rt<'a> {
    #[inline(always)]
    fn k(&self, pos: isize, ax: usize) -> f64 { unsafe { self.a.get_unchecked(pos as usize).k[ax] } }
    #[inline(always)]
    fn sw(&mut self, i: isize, j: isize) { self.a.swap(i as usize, j as usize); }
    fn build(&mut self, left: isize, right: isize, height: f64) {
        let n = (right - left + 1) as f64; let mut m = self.me; let mut height = height;
        if n <= m { return; }
        if height == 0.0 { height = unsafe { (js_log(n) / js_log(m)).ceil() }; m = (n / unsafe { js_pow(m, height - 1.0) }).ceil(); }
        let n2 = (n / m).ceil(); let n1 = n2 * m.sqrt().ceil();
        let (n1i, n2i) = (n1 as isize, n2 as isize);
        self.multi_select(left, right, n1, 0);
        let mut i = left;
        while i <= right {
            let r2 = core::cmp::min(i + n1i - 1, right);
            self.multi_select(i, r2, n2, 1);
            let mut j = i;
            while j <= r2 { self.build(j, core::cmp::min(j + n2i - 1, r2), height - 1.0); j += n2i; }
            i += n1i;
        }
    }
    fn multi_select(&mut self, left: isize, right: isize, n: f64, ax: usize) {
        let mut st: Vec<isize> = vec![left, right];
        while let (Some(r), Some(l)) = (st.pop(), st.pop()) {
            if ((r - l) as f64) <= n { continue; }
            let mid = l + (((r - l) as f64 / n / 2.0).ceil() * n) as isize;
            self.quickselect(mid, l, r, ax);
            st.push(l); st.push(mid); st.push(mid); st.push(r);
        }
    }
    fn quickselect(&mut self, k: isize, left: isize, right: isize, ax: usize) {
        let (mut left, mut right) = (left, right);
        while right > left {
            if right - left > 600 {
                let n = (right - left + 1) as f64; let m = (k - left + 1) as f64;
                let z = unsafe { js_log(n) }; let s = 0.5 * unsafe { js_exp(2.0 * z / 3.0) };
                let sd = 0.5 * (z * s * (n - s) / n).sqrt() * (if m - n / 2.0 < 0.0 { -1.0 } else { 1.0 });
                let nl = (k as f64 - m * s / n + sd).floor(); let nr = (k as f64 + (n - m) * s / n + sd).floor();
                let nl = if (left as f64) >= nl { left } else { nl as isize }; let nr = if (right as f64) <= nr { right } else { nr as isize };
                self.quickselect(k, nl, nr, ax);
            }
            // so sánh như JS: cmp(a, t) = a.key - t.key; < 0, > 0, === 0 (NaN: mọi phép đều sai)
            let t = self.k(k, ax); let (mut i, mut j) = (left, right);
            self.sw(left, k);
            if self.k(right, ax) - t > 0.0 { self.sw(left, right); }
            while i < j {
                self.sw(i, j); i += 1; j -= 1;
                while self.k(i, ax) - t < 0.0 { i += 1; }
                while self.k(j, ax) - t > 0.0 { j -= 1; }
            }
            if self.k(left, ax) - t == 0.0 { self.sw(left, j); } else { j += 1; self.sw(j, right); }
            if j <= k { left = j + 1; }
            if k <= j { right = j - 1; }
        }
    }
}
