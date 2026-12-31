//! CADIQQ 2D — đọc ảnh TIFF và PDF gắn ngoài, dịch ra WebAssembly.
//! JS: xin vùng nhập (`md_inp`), chép tệp vào, gọi `tiff_run`, đọc kết quả RGBA ở `md_out`.
#![allow(static_mut_refs)]
pub mod ccitt;
pub mod jpeg;
pub mod pdf;
pub mod pdraw;
pub mod pfont;
pub mod pnames;
pub mod tiff;
pub mod unz;

static mut INP: Vec<u8> = Vec::new();
static mut PIC: Option<tiff::Pic> = None;

#[no_mangle]
pub extern "C" fn md_inp(n: usize) -> *mut u8 { unsafe { INP = vec![0; n]; INP.as_mut_ptr() } }
/// 1: đọc được. lim: số điểm ảnh tối đa trước khi thu nhỏ
#[no_mangle]
pub extern "C" fn tiff_run(lim: usize) -> i32 { unsafe { PIC = None; let d = std::mem::take(&mut INP); PIC = tiff::decode(&d, lim.max(1)); PIC.is_some() as i32 } }
#[no_mangle]
pub extern "C" fn md_out() -> *const u8 { unsafe { PIC.as_ref().map_or(std::ptr::null(), |p| p.rgba.as_ptr()) } }
/// 0: rộng, 1: cao, 2: ảnh hai màu 1 bit
#[no_mangle]
pub extern "C" fn md_num(k: i32) -> i32 { unsafe { PIC.as_ref().map_or(0, |p| match k { 0 => p.w as i32, 1 => p.h as i32, _ => p.bi as i32 }) } }

/* PDF: mở tệp ở `md_inp`, hỏi số trang, cỡ trang, rồi dựng danh sách lệnh vẽ của một trang (xem pdraw.rs). */
static mut PDF: Option<(pdf::Doc, Vec<pdf::Dict>)> = None;
static mut OUT: Option<pdraw::Out> = None;
/// Số trang; 0: không đọc được, -1: tệp có mật khẩu
#[no_mangle]
pub extern "C" fn pdf_open() -> i32 { unsafe { OUT = None; PDF = None; match pdf::Doc::open(std::mem::take(&mut INP)) { Ok(d) => { let p = d.pages(); let n = p.len() as i32; PDF = Some((d, p)); n } Err(true) => -1, Err(false) => 0 } } }
/// Cỡ trang k (điểm, đã xoay): 0 rộng, 1 cao
#[no_mangle]
pub extern "C" fn pdf_size(k: usize, w: i32) -> f64 { unsafe { PDF.as_ref().and_then(|(d, p)| p.get(k).map(|p| { let (b, r) = pdraw::size(d, p); let u = d.get(p, "UserUnit").num().filter(|v| *v > 0.0).unwrap_or(1.0); (if (w == 0) == (r % 2 == 0) { b[2] - b[0] } else { b[3] - b[1] }) * u })).unwrap_or(0.0) } }
#[no_mangle]
pub extern "C" fn pdf_page(k: usize) -> i32 { unsafe { OUT = PDF.as_ref().and_then(|(d, p)| p.get(k).map(|p| pdraw::page(d, p))); OUT.is_some() as i32 } }
/// 0: số lệnh (số thực), 1: số ảnh, 2: số ảnh không đọc được
#[no_mangle]
pub extern "C" fn pdf_num(k: i32) -> usize { unsafe { OUT.as_ref().map_or(0, |o| match k { 0 => o.ops.len(), 1 => o.pics.len(), _ => o.bad as usize }) } }
#[no_mangle]
pub extern "C" fn pdf_ops() -> *const f32 { unsafe { OUT.as_ref().map_or(std::ptr::null(), |o| o.ops.as_ptr()) } }
/// Ảnh thứ i: 0 rộng, 1 cao, 2 vị trí điểm ảnh RGBA
#[no_mangle]
pub extern "C" fn pdf_pic(i: usize, k: i32) -> usize { unsafe { OUT.as_ref().and_then(|o| o.pics.get(i)).map_or(0, |p| match k { 0 => p.w, 1 => p.h, _ => p.rgba.as_ptr() as usize }) } }
