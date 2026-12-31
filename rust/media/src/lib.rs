//! CADIQQ 2D — đọc ảnh gắn ngoài mà trình duyệt không đọc được (TIFF), dịch ra WebAssembly.
//! JS: xin vùng nhập (`md_inp`), chép tệp vào, gọi `tiff_run`, đọc kết quả RGBA ở `md_out`.
#![allow(static_mut_refs)]
pub mod ccitt;
pub mod jpeg;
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
