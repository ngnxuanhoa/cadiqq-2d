//! CADIQQ 2D — đọc ảnh TIFF và PDF gắn ngoài, dịch ra WebAssembly.
//! JS: xin vùng nhập (`md_inp`), chép tệp vào, gọi `tiff_run`, đọc kết quả RGBA ở `md_out`.
#![allow(static_mut_refs)]
pub mod ccitt;
pub mod crypt;
pub mod flist;
pub mod jbig2;
pub mod jpeg;
pub mod jpx;
pub mod mq;
pub mod pdf;
pub mod pdraw;
pub mod pfont;
pub mod pnames;
pub mod psnap;
pub mod tiff;
pub mod unz;
pub mod xlsx;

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
static mut PASS: String = String::new();
static mut OUT: Option<pdraw::Out> = None;
static mut LAY: Vec<(String, bool)> = Vec::new();
static mut TXT: Vec<u8> = Vec::new();
static mut SNAP: [Vec<f32>; 3] = [Vec::new(), Vec::new(), Vec::new()];
/// Mật khẩu (UTF-8, ở `md_inp`) dùng cho lần `pdf_open` sau
#[no_mangle]
pub extern "C" fn pdf_pass() { unsafe { PASS = String::from_utf8_lossy(&std::mem::take(&mut INP)).into_owned(); } }
/// Số trang; 0: không đọc được, -1: cần mật khẩu, hoặc mật khẩu sai
#[no_mangle]
pub extern "C" fn pdf_open() -> i32 { unsafe { OUT = None; PDF = None; LAY.clear(); match pdf::Doc::open(std::mem::take(&mut INP), &PASS) { Ok(d) => { let p = d.pages(); let n = p.len() as i32; PDF = Some((d, p)); n } Err(true) => -1, Err(false) => 0 } } }
/// Cỡ trang k (điểm, đã xoay): 0 rộng, 1 cao
#[no_mangle]
pub extern "C" fn pdf_size(k: usize, w: i32) -> f64 { unsafe { PDF.as_ref().and_then(|(d, p)| p.get(k).map(|p| { let (b, r) = pdraw::size(d, p); let u = d.get(p, "UserUnit").num().filter(|v| *v > 0.0).unwrap_or(1.0); (if (w == 0) == (r % 2 == 0) { b[2] - b[0] } else { b[3] - b[1] }) * u })).unwrap_or(0.0) } }
#[no_mangle]
pub extern "C" fn pdf_page(k: usize) -> i32 { unsafe { OUT = PDF.as_ref().and_then(|(d, p)| p.get(k).map(|p| pdraw::page(d, p, &LAY.iter().cloned().collect()))); OUT.is_some() as i32 } }
/// 0: số lệnh (số thực), 1: số ảnh, 2: số ảnh không đọc được
#[no_mangle]
pub extern "C" fn pdf_num(k: i32) -> usize { unsafe { OUT.as_ref().map_or(0, |o| match k { 0 => o.ops.len(), 1 => o.pics.len(), _ => o.bad as usize }) } }
#[no_mangle]
pub extern "C" fn pdf_ops() -> *const f32 { unsafe { OUT.as_ref().map_or(std::ptr::null(), |o| o.ops.as_ptr()) } }
/// Ảnh thứ i: 0 rộng, 1 cao, 2 vị trí điểm ảnh RGBA
#[no_mangle]
pub extern "C" fn pdf_pic(i: usize, k: i32) -> usize { unsafe { OUT.as_ref().and_then(|o| o.pics.get(i)).map_or(0, |p| match k { 0 => p.w, 1 => p.h, _ => p.rgba.as_ptr() as usize }) } }
/// Tên các lớp của tệp, mỗi dòng: '1' | '0' (hiện mặc định) + tên (UTF-8). Trả về số byte, đọc ở `pdf_txt`
#[no_mangle]
pub extern "C" fn pdf_lays() -> usize { unsafe { TXT = PDF.as_ref().map_or(vec![], |(d, _)| pdraw::layers(d).into_iter().map(|q| format!("{}{}\n", q.2 as i32, q.1)).collect::<String>().into_bytes()); TXT.len() } }
#[no_mangle]
pub extern "C" fn pdf_txt() -> *const u8 { unsafe { TXT.as_ptr() } }
/// Đặt lớp hiện, ẩn cho các trang dựng sau: danh sách cùng dạng, ghi vào `md_inp`
#[no_mangle]
pub extern "C" fn pdf_show() { unsafe { LAY = String::from_utf8_lossy(&std::mem::take(&mut INP)).lines().filter(|l| l.len() > 1 && l.is_char_boundary(1)).map(|l| (l[1..].to_string(), l.starts_with('1'))).collect(); } }
/// Hình của trang vừa dựng cho bắt điểm: k = 0 đoạn thẳng (4 số), 1 cung (5 số), 2 đường cong bậc ba (8 số); trả về số lượng số, đọc ở `pdf_geo`
#[no_mangle]
pub extern "C" fn pdf_snap(k: usize) -> usize { unsafe { if k == 0 { SNAP = OUT.as_ref().map_or(Default::default(), |o| psnap::run(&o.ops)); } SNAP[k.min(2)].len() } }
#[no_mangle]
pub extern "C" fn pdf_geo(k: usize) -> *const f32 { unsafe { SNAP[k.min(2)].as_ptr() } }
/// Nhận diện tệp phông từ các đoạn ở `md_inp` (xem flist.rs). Trả về số byte, đọc ở `pdf_txt`
#[no_mangle]
pub extern "C" fn font_run() -> usize { unsafe { TXT = flist::run(&std::mem::take(&mut INP)).into_bytes(); TXT.len() } }
/* Excel: `xl_ask` nhận trang, vùng cần lấy (UTF-8 ở `md_inp`), `xl_run` nhận tệp; kết quả JSON đọc ở `pdf_txt` (xem xlsx.rs). */
static mut ASK: String = String::new();
#[no_mangle]
pub extern "C" fn xl_ask() { unsafe { ASK = String::from_utf8_lossy(&std::mem::take(&mut INP)).into_owned(); } }
#[no_mangle]
pub extern "C" fn xl_run() -> usize { unsafe { TXT = xlsx::run(&std::mem::take(&mut INP), &ASK).into_bytes(); TXT.len() } }
#[no_mangle]
pub extern "C" fn xl_fmt() -> usize { unsafe { TXT = xlsx::fmt(&ASK).into_bytes(); TXT.len() } }
