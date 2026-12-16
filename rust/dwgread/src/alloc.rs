//! Bộ cấp phát bộ nhớ cho WebAssembly.
//!
//! Mỗi lần mở rộng bộ nhớ WebAssembly (memory.grow) rất tốn khi vùng nhớ đã lớn (vài ms mỗi lần ở cỡ vài trăm MB).
//! Bộ cấp phát mặc định của Rust mở rộng từng chút một, nên bản vẽ lớn mất hàng chục giây chỉ cho việc này.
//!
//! Ở đây:
//! - khối được chia theo lớp kích thước (mỗi lần gấp đôi chia 4 nấc, phí tối đa 25%);
//! - khối trả lại vào danh sách rỗi của lớp đó (cấp và trả đều O(1));
//! - vùng mới lấy từ cuối vùng nhớ, mỗi lần mở rộng thì mở rộng ít nhất một nửa kích thước hiện có.
//!
//! Mỗi lần đọc file dùng một phiên bản WebAssembly mới rồi bỏ, nên không cần trả bộ nhớ lại cho hệ thống.

use core::alloc::{GlobalAlloc, Layout};
use core::arch::wasm32;

const PAGE: usize = 65536;
const NCLASS: usize = 128;

pub struct Alloc;

static mut FREE: [usize; NCLASS] = [0; NCLASS];
static mut BUMP: usize = 0;
static mut END: usize = 0;

/// (lớp, kích thước khối) cho yêu cầu s byte
#[inline]
fn class_of(s: usize) -> (usize, usize) {
    let s = (s.max(16) + 15) & !15;
    if s <= 64 { return (s / 16 - 1, s); }
    let k = (usize::BITS - 1 - (s - 1).leading_zeros()) as usize; // 2^k < s ≤ 2^(k+1)
    let base = 1usize << k;
    let step = base >> 2;
    let m = (s - base).div_ceil(step); // 1..=4
    (4 + (k - 6) * 4 + (m - 1), base + m * step)
}

unsafe fn grow_to(need_end: usize) -> bool {
    if need_end <= END { return true; }
    let cur = wasm32::memory_size(0) * PAGE;
    let want = (need_end - cur).max(cur / 2).max(16 << 20);
    let pages = want.div_ceil(PAGE);
    if wasm32::memory_grow(0, pages) != usize::MAX {
        END = cur + pages * PAGE;
        return true;
    }
    // không đủ cho cả phần dư: xin vừa đủ
    let pages = (need_end - cur).div_ceil(PAGE);
    if wasm32::memory_grow(0, pages) != usize::MAX {
        END = cur + pages * PAGE;
        return true;
    }
    false
}

unsafe fn bump(size: usize, align: usize) -> *mut u8 {
    if BUMP == 0 {
        BUMP = wasm32::memory_size(0) * PAGE;
        END = BUMP;
    }
    let a = align.max(16);
    let p = (BUMP + a - 1) & !(a - 1);
    let e = match p.checked_add(size) { Some(e) => e, None => return core::ptr::null_mut() };
    if !grow_to(e) { return core::ptr::null_mut(); }
    BUMP = e;
    p as *mut u8
}

unsafe impl GlobalAlloc for Alloc {
    #[inline]
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let (c, sz) = class_of(l.size());
        if c >= NCLASS { return core::ptr::null_mut(); }
        if l.align() <= 16 {
            let f = FREE[c];
            if f != 0 {
                FREE[c] = *(f as *const usize);
                return f as *mut u8;
            }
        }
        bump(sz, l.align())
    }
    #[inline]
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        let (c, sz) = class_of(l.size());
        // khối cuối cùng: lùi con trỏ cấp phát
        if p as usize + sz == BUMP { BUMP = p as usize; return; }
        *(p as *mut usize) = FREE[c];
        FREE[c] = p as usize;
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, new_size: usize) -> *mut u8 {
        let (c0, sz0) = class_of(l.size());
        let (c1, sz1) = class_of(new_size);
        if c0 == c1 { return p; }
        // khối cuối cùng: nới tại chỗ
        if p as usize + sz0 == BUMP && l.align() <= 16 {
            if grow_to(p as usize + sz1) { BUMP = p as usize + sz1; return p; }
            return core::ptr::null_mut();
        }
        let q = self.alloc(Layout::from_size_align_unchecked(new_size, l.align()));
        if !q.is_null() {
            core::ptr::copy_nonoverlapping(p, q, l.size().min(new_size));
            self.dealloc(p, l);
        }
        q
    }
}
