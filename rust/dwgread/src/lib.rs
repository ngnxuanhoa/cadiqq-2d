//! CADIQQ 2D - bộ đọc DWG viết bằng Rust, dịch ra WebAssembly.
//!
//! Làm đúng như `js/dwg.js` ở các bước nặng:
//! - vỏ file R13–R2000, R2004+ và R2007;
//! - giải nén;
//! - bản đồ handle;
//! - đọc từng đối tượng.
//!
//! Kết quả là một "băng" nhị phân gọn (xem `Out`) mà `js/dwgrs.js` dựng lại thành đúng các đối tượng JS
//! mà `readObject` của bộ đọc JS tạo ra. Phần ghép thành bản ghi DXF vẫn dùng chung mã JS.
//! Không dùng thư viện ngoài. Mọi lần đọc ngoài vùng dữ liệu trả 0, như JS.

use std::collections::HashMap;

#[cfg(target_arch = "wasm32")]
mod alloc;
mod fx;
#[cfg(target_arch = "wasm32")]
#[global_allocator]
static ALLOC: alloc::Alloc = alloc::Alloc;
mod asm;
mod dxf;
mod ent;
mod dimg;
mod mln; // MLINE
// dùng chung với glkern
#[path = "../../glkern/src/geo.rs"]
#[allow(dead_code, unused_imports)]
mod geo;
#[path = "../../glkern/src/fitc.rs"]
mod fitc;
mod dynblk;
mod mlead;
mod tbl; // FIELD, bảng
mod tbc; mod tbe; mod tbs; mod fle; // bảng: dạng cũ ↔ dạng nội dung; sửa, dàn bảng; tính trường
mod xrk; // XRECORD của phần mềm khác
mod mat; // vật liệu, kiểu hiển thị, thuộc tính tệp
mod dxfw;
mod dxfv; // DXF 2000–2013
mod entw;
mod forms;
mod dwgw;
mod f21; // vỏ tệp DWG 2007 khi ghi
mod keys;
use keys::K;

pub const R13: u32 = 13;
pub const R14: u32 = 14;
pub const R2000: u32 = 15;
pub const R2004: u32 = 18;
pub const R2007: u32 = 21;
pub const R2010: u32 = 24;
pub const R2013: u32 = 27;
pub const R2018: u32 = 32;

/* ================== Đọc byte an toàn ================== */
#[inline(always)]
fn g(u: &[u8], i: i64) -> u32 {
    if i >= 0 && (i as u64) < u.len() as u64 { u[i as usize] as u32 } else { 0 }
}
#[inline(always)]
pub(crate) fn rl(u: &[u8], p: i64) -> u32 {
    g(u, p) | (g(u, p + 1) << 8) | (g(u, p + 2) << 16) | (g(u, p + 3) << 24)
}
#[inline(always)]
fn r64(u: &[u8], p: i64) -> f64 {
    rl(u, p) as f64 + rl(u, p + 4) as f64 * 4294967296.0
}
fn sub(u: &[u8], a: i64, b: i64) -> &[u8] {
    let n = u.len() as i64;
    let a = a.clamp(0, n) as usize;
    let b = b.clamp(0, n) as usize;
    if b <= a { &u[0..0] } else { &u[a..b] }
}

/* ================== Chuỗi ================== */
#[derive(Clone)]
pub enum Str {
    /// byte theo bảng mã của file (JS giải mã bằng decodeAnsi)
    A(Vec<u8>),
    /// UTF-16 (R2007+), đã bỏ ký tự 0
    U(Vec<u16>),
}
impl Str {
    fn to_string(&self) -> String {
        match self {
            Str::A(b) => b.iter().map(|&c| c as char).collect(),
            Str::U(w) => String::from_utf16_lossy(w),
        }
    }
}

/* ================== Giá trị kết quả ================== */
pub enum Val {
    N(f64),
    B(bool),
    Null,
    S(Str),
    /// chữ Latin-1 (tên kiểu)
    L(String),
    Bytes(Vec<u8>),
    P2(f64, f64),
    P3(f64, f64, f64),
    A(Vec<Val>),
    O(Obj),
}
pub type Obj = Vec<(K, Val)>;
#[inline]
fn n<T: Into<f64>>(x: T) -> Val { Val::N(x.into()) }
fn p3(p: [f64; 3]) -> Val { Val::P3(p[0], p[1], p[2]) }
fn p2(p: [f64; 2]) -> Val { Val::P2(p[0], p[1]) }
fn set(o: &mut Obj, k: K, v: Val) { o.push((k, v)); }

/* ================== Đọc theo bit ================== */
pub struct Bits<'a> {
    u: &'a [u8],
    pub pos: i64,
    pub(crate) ver: u32,
    ss: Option<Box<Bits<'a>>>,
    /// cuối phần dữ liệu của đối tượng (bit), để kiểm tra số lượng
    pub lim: i64,
    /// luồng chữ: chỗ bắt đầu (bit)
    start: i64,
}
impl<'a> Bits<'a> {
    /// Chỗ phần dữ liệu phải kết thúc (bit): đầu luồng chữ, hoặc cuối đối tượng
    pub(crate) fn data_end(&self) -> i64 { self.ss.as_ref().map_or(self.lim, |s| s.start) }
    /// Số lượng phải vừa phần dữ liệu còn lại (mỗi phần tử ít nhất bits bit): đọc lệch → số rác khổng lồ → báo lỗi thay vì ngốn bộ nhớ (như JS Bits.need)
    pub fn need(&self, n: i64, bits: i64, what: &str) -> Result<i64, String> {
        if n > 0 && self.lim != i64::MAX && (n as i128) * (bits as i128) > (self.lim - self.pos) as i128 { return Err(format!("{}: số lượng không hợp lệ ({})", what, n)); }
        Ok(n)
    }
    /// Đọc số lượng (BL / BS) rồi kiểm tra như need
    pub fn need_bl(&mut self, bits: i64, what: &str) -> Result<i64, String> { let n = self.bl() as i64; self.need(n, bits, what) }
    pub fn need_bs(&mut self, bits: i64, what: &str) -> Result<i64, String> { let n = self.bs() as i64; self.need(n, bits, what) }
    pub fn new(u: &'a [u8], byte: i64, ver: u32) -> Self { Bits { u, pos: byte * 8, ver, ss: None, lim: i64::MAX, start: 0 } }
    #[inline(always)]
    pub(crate) fn b(&mut self) -> u32 {
        let p = self.pos;
        self.pos += 1;
        (g(self.u, p >> 3) >> (7 - (p & 7))) & 1
    }
    #[inline(always)]
    pub(crate) fn bb(&mut self) -> u32 { let a = self.b(); (a << 1) | self.b() }
    #[inline(always)]
    pub(crate) fn rc(&mut self) -> u32 {
        let p = self.pos;
        let i = p >> 3;
        let s = (p & 7) as u32;
        self.pos += 8;
        if s != 0 { ((g(self.u, i) << s) | (g(self.u, i + 1) >> (8 - s))) & 0xff } else { g(self.u, i) }
    }
    #[inline(always)]
    pub(crate) fn rs(&mut self) -> u32 { let a = self.rc(); a | (self.rc() << 8) }
    #[inline(always)]
    pub(crate) fn rs_s(&mut self) -> i32 { self.rs() as u16 as i16 as i32 }
    #[inline(always)]
    pub(crate) fn rl(&mut self) -> u32 { let a = self.rs(); a.wrapping_add(self.rs().wrapping_mul(65536)) }
    #[inline(always)]
    pub(crate) fn rl_s(&mut self) -> i32 { self.rl() as i32 }
    #[inline(always)]
    pub(crate) fn rd(&mut self) -> f64 {
        let mut b = [0u8; 8];
        if self.pos & 7 == 0 && self.pos >= 0 && ((self.pos >> 3) + 8) as u64 <= self.u.len() as u64 {
            let i = (self.pos >> 3) as usize;
            b.copy_from_slice(&self.u[i..i + 8]);
            self.pos += 64;
        } else {
            for x in b.iter_mut() { *x = self.rc() as u8; }
        }
        f64::from_le_bytes(b)
    }
    pub(crate) fn bytes(&mut self, n: usize) -> Vec<u8> {
        if self.pos & 7 == 0 {
            let i = self.pos >> 3;
            let s = sub(self.u, i, i + n as i64);
            let mut o = vec![0u8; n];
            o[..s.len()].copy_from_slice(s);
            self.pos += n as i64 * 8;
            o
        } else {
            (0..n).map(|_| self.rc() as u8).collect()
        }
    }
    #[inline]
    pub(crate) fn bs(&mut self) -> i32 { match self.bb() { 0 => self.rs_s(), 1 => self.rc() as i32, 2 => 0, _ => 256 } }
    #[inline]
    pub(crate) fn bl(&mut self) -> i32 { match self.bb() { 0 => self.rl_s(), 1 => self.rc() as i32, _ => 0 } }
    pub(crate) fn bll(&mut self) -> f64 {
        let a = self.b();
        let b = self.b();
        let c = self.b();
        let n = (a << 2) | (b << 1) | c;
        let mut v = 0.0;
        for k in 0..n { v += self.rc() as f64 * 2f64.powi(8 * k as i32); }
        v
    }
    #[inline]
    pub(crate) fn bd(&mut self) -> f64 { match self.bb() { 0 => self.rd(), 1 => 1.0, _ => 0.0 } }
    fn dd(&mut self, def: f64) -> f64 {
        let c = self.bb();
        if c == 0 { return def; }
        if c == 3 { return self.rd(); }
        let mut b = def.to_le_bytes();
        if c == 1 {
            for k in 0..4 { b[k] = self.rc() as u8; }
        } else {
            b[4] = self.rc() as u8;
            b[5] = self.rc() as u8;
            for k in 0..4 { b[k] = self.rc() as u8; }
        }
        f64::from_le_bytes(b)
    }
    pub(crate) fn rd2(&mut self) -> [f64; 2] { let x = self.rd(); [x, self.rd()] }
    pub(crate) fn bd2(&mut self) -> [f64; 2] { let x = self.bd(); [x, self.bd()] }
    pub(crate) fn bd3(&mut self) -> [f64; 3] { let x = self.bd(); let y = self.bd(); [x, y, self.bd()] }
    /// Độ dày: R2000+ một bit báo 0
    fn bt(&mut self) -> f64 { if self.ver >= R2000 && self.b() != 0 { return 0.0; } self.bd() }
    /// Pháp tuyến: R2000+ một bit báo (0,0,1)
    fn be(&mut self) -> [f64; 3] {
        if self.ver >= R2000 && self.b() != 0 { return [0.0, 0.0, 1.0]; }
        self.bd3()
    }
    fn mc(&mut self) -> f64 {
        let mut v = 0.0;
        let mut sh = 0;
        for _ in 0..8 {
            let c = self.rc();
            if c & 0x80 != 0 {
                v += (c & 0x7f) as f64 * 2f64.powi(sh);
                sh += 7;
            } else {
                v += (c & 0x3f) as f64 * 2f64.powi(sh);
                return if c & 0x40 != 0 { -v } else { v };
            }
        }
        v
    }
    fn umc(&mut self) -> f64 {
        let mut v = 0.0;
        let mut sh = 0;
        for _ in 0..8 {
            let c = self.rc();
            v += (c & 0x7f) as f64 * 2f64.powi(sh);
            sh += 7;
            if c & 0x80 == 0 { return v; }
        }
        v
    }
    fn ms(&mut self) -> f64 {
        let mut v = 0.0;
        let mut sh = 0;
        for _ in 0..4 {
            let w = self.rs();
            if w & 0x8000 != 0 {
                v += (w & 0x7fff) as f64 * 2f64.powi(sh);
                sh += 15;
            } else {
                v += w as f64 * 2f64.powi(sh);
                return v;
            }
        }
        v
    }
    /// Tham chiếu handle: (mã, giá trị)
    pub(crate) fn h(&mut self) -> (u32, f64) {
        let c = self.rc();
        let n = c & 15;
        let mut v = 0.0;
        for _ in 0..n { v = v * 256.0 + self.rc() as f64; }
        (c >> 4, v)
    }
    /// Chữ: R2007+ đọc từ luồng chữ riêng (UTF-16)
    pub(crate) fn t(&mut self) -> Str {
        if let Some(ss) = self.ss.as_mut() { return ss.tu(); }
        let n = self.bs();
        if n <= 0 { return Str::A(Vec::new()); }
        let mut raw = self.bytes(n as usize);
        while raw.last() == Some(&0) { raw.pop(); }
        Str::A(raw)
    }
    fn tu(&mut self) -> Str {
        let n = self.bs();
        if n <= 0 { return Str::U(Vec::new()); }
        let n = n as usize;
        let p = self.pos;
        let mut w = Vec::with_capacity(n);
        let i0 = p >> 3;
        if p >= 0 && i0 as usize + 2 * n < self.u.len() {
            let u = &self.u[i0 as usize..i0 as usize + 2 * n + 1];
            let s = (p & 7) as u32;
            // 4 chữ một lần: ghép 8 byte lệch bit bằng số 64 bit (thứ tự byte lớn trước), rồi đảo lại từng byte
            let mut k = 0;
            while k + 4 <= n {
                let b: [u8; 9] = u[2 * k..2 * k + 9].try_into().unwrap();
                let h = u64::from_be_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]);
                let x = (if s == 0 { h } else { h << s | (b[8] >> (8 - s)) as u64 }).swap_bytes();
                w.extend_from_slice(&[x as u16, (x >> 16) as u16, (x >> 32) as u16, (x >> 48) as u16]); k += 4;
            }
            let by = |j: usize| ((((u[j] as u32) << 8 | u[j + 1] as u32) >> (8 - s)) & 0xff) as u16;
            while k < n { w.push(by(2 * k) | by(2 * k + 1) << 8); k += 1; }
            if w.contains(&0) { w.retain(|&c| c != 0); }
            self.pos += n as i64 * 16;
        } else {
            for _ in 0..n { let c = self.rs(); if c != 0 { w.push(c as u16); } }
        }
        Str::U(w)
    }
    /// Đặt luồng chữ R2007+ (dùng cho phần Header)
    pub(crate) fn set_ss(&mut self, u: &'a [u8], end_bit: i64) { self.ss = string_stream(u, end_bit, self.ver); }
    /// Màu (CMC) của bảng
    /// Màu CMC dạng số nguyên 32 bit như DXF của MULTILEADER (byte cao: 0xC0 theo lớp, 0xC1 theo khối, 0xC2 màu thật, 0xC3 số màu)
    pub(crate) fn cmc_raw(&mut self) -> i32 {
        let i = self.bs() as i32; if self.ver < R2004 { return (match i { 256 => 0xc000_0000u32, 0 => 0xc100_0000, _ => 0xc300_0000 | (i as u32 & 0xff) }) as i32; }
        let rgb = self.bl() as i32; let fl = self.rc(); if fl & 1 != 0 { self.t(); } if fl & 2 != 0 { self.t(); } rgb
    }
    pub(crate) fn cmc(&mut self) -> Obj {
        let idx = self.bs();
        let mut o: Obj = Vec::with_capacity(4);
        if self.ver < R2004 { set(&mut o, K::idx, n(idx)); return o; }
        let rgb = self.bl() as u32;
        let fl = self.rc();
        let hi = rgb >> 24;
        let mut idx = idx;
        if hi == 0xc3 { idx = (rgb & 0xff) as i32; }
        else if hi == 0xc2 { set(&mut o, K::tc, n(rgb & 0xffffff)); }
        else if hi == 0xc0 { idx = 256; }
        else if hi == 0xc1 { idx = 0; }
        set(&mut o, K::idx, n(idx));
        set(&mut o, K::rgb, n(rgb));
        if fl & 1 != 0 { let s = self.t(); set(&mut o, K::name, Val::S(s)); }
        if fl & 2 != 0 { let s = self.t(); set(&mut o, K::book, Val::S(s)); }
        o
    }
    /// Màu (ENC) của đối tượng hình; trả (đối tượng, cờ)
    fn enc(&mut self) -> (Obj, u32) {
        let mut o: Obj = Vec::with_capacity(4);
        if self.ver < R2004 { set(&mut o, K::idx, n(self.bs())); return (o, 0); }
        let v = (self.bs() as u32) & 0xffff;
        let fl = v >> 8;
        set(&mut o, K::idx, n(v & 0x1ff));
        set(&mut o, K::fl, n(fl));
        // 0x40: màu sổ màu (DBCOLOR) — giá trị ở đối tượng DBCOLOR (handle ở luồng handle), phần dữ liệu không có RGB
        if fl & 0xc0 == 0x80 { set(&mut o, K::rgb, n(self.bl() as u32)); }
        if fl & 0x20 != 0 { set(&mut o, K::alpha, n(self.bl() as u32)); }
        (o, fl)
    }
    /// Kiểu đối tượng: R2010+ mã 2 bit
    fn ot(&mut self) -> i32 {
        if self.ver < R2010 { return self.bs(); }
        match self.bb() { 0 => self.rc() as i32, 1 => self.rc() as i32 + 0x1f0, _ => self.rs() as i32 }
    }
}

/// Luồng chữ R2007+: cờ ở bit cuối, độ dài (RS, có thể 2 từ) phía trước, dữ liệu trước nữa
fn string_stream<'a>(u: &'a [u8], end_bit: i64, ver: u32) -> Option<Box<Bits<'a>>> {
    let mut r = Bits::new(u, 0, ver);
    let mut p = end_bit - 1;
    r.pos = p;
    if r.b() == 0 { return None; }
    p -= 16;
    r.pos = p;
    let mut nn = r.rs() as i32;
    if nn & 0x8000 != 0 {
        p -= 16;
        r.pos = p;
        nn = (nn & 0x7fff) | ((r.rs() as i32) << 15);
    }
    p -= nn as i64;
    let mut s = Bits::new(u, 0, ver);
    s.pos = p; s.start = p;
    Some(Box::new(s))
}

/* ================== Giải nén R2004+ (biến thể LZ77) ================== */
pub fn decompress(src: &[u8], s0: i64, clen: i64, dlen: usize) -> Result<Vec<u8>, String> {
    let mut dst = vec![0u8; dlen];
    let mut i = s0;
    let mut o: usize = 0;
    let mut top: usize = 0;
    let end = s0 + clen;
    let sl = src.len() as i64;
    let bad = || "DWG: dữ liệu nén hỏng".to_string();
    macro_rules! nx { () => {{ let c = g(src, i); i += 1; c }}; }
    // chuỗi chữ: trả (độ dài, mã lệnh)
    macro_rules! lit {
        () => {{
            let c = nx!();
            if (1..=0x0f).contains(&c) { (c as usize + 3, 0u32) }
            else if c == 0 {
                let mut t: usize = 0x0f;
                loop {
                    if i >= sl { return Err(bad()); }
                    let b = nx!();
                    if b != 0 { break (t + b as usize + 3, 0u32); }
                    t += 0xff;
                }
            } else { (0usize, c) }
        }};
    }
    macro_rules! long_off {
        () => {{
            let mut b = nx!();
            let mut t: usize = 0;
            if b == 0 {
                t = 0xff;
                loop {
                    if i >= sl { return Err(bad()); }
                    b = nx!();
                    if b != 0 { break; }
                    t += 0xff;
                }
            }
            t + b as usize
        }};
    }
    macro_rules! two_off { () => {{ let a = nx!(); let b = nx!(); (((a >> 2) | (b << 6)) as usize, (a & 3) as usize) }}; }
    let (n0, _) = lit!();
    for _ in 0..n0.min(dlen) { dst[o] = g(src, i) as u8; o += 1; i += 1; }
    let mut op: u32 = 0;
    while i < end && o < dlen {
        if op == 0 { op = nx!(); }
        let cb: usize;
        let off: usize;
        let ll: usize;
        if op >= 0x40 {
            cb = (((op & 0xf0) >> 4) - 1) as usize;
            let op2 = nx!();
            off = ((op2 << 2) | ((op & 0x0c) >> 2)) as usize;
            if op & 3 != 0 { ll = (op & 3) as usize; op = 0; } else { let (a, b) = lit!(); ll = a; op = b; }
        } else if op >= 0x21 {
            cb = (op - 0x1e) as usize;
            let (a, b) = two_off!();
            off = a;
            if b != 0 { ll = b; op = 0; } else { let (x, y) = lit!(); ll = x; op = y; }
        } else if op == 0x20 {
            cb = long_off!() + 0x21;
            let (a, b) = two_off!();
            off = a;
            if b != 0 { ll = b; op = 0; } else { let (x, y) = lit!(); ll = x; op = y; }
        } else if op == 0x11 {
            break;
        } else if op >= 0x10 {
            // 0x10–0x1F: bit 3 thêm 0x4000 vào khoảng cách; 3 bit thấp = độ dài, 0 → độ dài dài
            cb = if op & 7 != 0 { (op & 7) as usize + 2 } else { long_off!() + 9 };
            let hi = ((op & 8) << 11) as usize;
            let (a, b) = two_off!();
            off = a + 0x3fff + hi;
            if b != 0 { ll = b; op = 0; } else { let (x, y) = lit!(); ll = x; op = y; }
        } else {
            return Err(bad());
        }
        let s = o as i64 - off as i64 - 1;
        let m = cb.min(dlen - o);
        // đoạn ngắn (đa số): chép dư từng 8 byte, khỏi gọi hàm chép khối; phần dư bị ghi đè sau, cuối hàm xoá về 0
        if m <= 16 && s >= 0 && off >= 7 && o + 16 <= dlen {
            let s = s as usize;
            let a: [u8; 8] = dst[s..s + 8].try_into().unwrap(); dst[o..o + 8].copy_from_slice(&a);
            if m > 8 { let a: [u8; 8] = dst[s + 8..s + 16].try_into().unwrap(); dst[o + 8..o + 16].copy_from_slice(&a); }
            o += m; top = top.max(o + 16);
        } else if s >= 0 && off + 1 >= m {
            // không chồng lấn: chép cả khối
            let s = s as usize;
            dst.copy_within(s..s + m, o);
            o += m;
        } else {
            let mut s = s;
            for _ in 0..m { dst[o] = if s >= 0 { dst[s as usize] } else { 0 }; o += 1; s += 1; }
        }
        let m = ll.min(dlen - o);
        if m <= 8 && i >= 0 && i as usize + 8 <= src.len() && o + 8 <= dlen {
            let a: [u8; 8] = src[i as usize..i as usize + 8].try_into().unwrap(); dst[o..o + 8].copy_from_slice(&a);
            o += m; i += m as i64; top = top.max(o + 8);
        } else if i >= 0 && i as usize + m <= src.len() {
            dst[o..o + m].copy_from_slice(&src[i as usize..i as usize + m]);
            o += m; i += m as i64;
        } else {
            for _ in 0..m { dst[o] = g(src, i) as u8; o += 1; i += 1; }
        }
    }
    let top = top.min(dlen); if top > o { dst[o..top].fill(0); } // dữ liệu hết sớm: phần chép dư trả về 0
    Ok(dst)
}

/* ================== Vỏ file ================== */
pub struct Container {
    /// thuộc tính tệp (tên, tác giả…), từ 2004
    pub info: Option<Vec<u8>>,
    pub header: Option<Vec<u8>>,
    pub classes: Option<Vec<u8>>,
    pub handles: Option<Vec<u8>>,
    /// mẫu: mô tả + hệ đo (MEASUREMENT); R2000: 4 byte hệ đo
    pub tmpl: Option<Vec<u8>>,
    /// None = dùng cả file (R13–R2000)
    pub objects: Option<Vec<u8>>,
}
/// Phần AcDb:AcDsPrototype_1b (kho ACIS của REGION, DWG 2013+) của tệp vừa đọc; js/dwgrs.js chép ra
static mut ACDS: Vec<u8> = Vec::new();
#[no_mangle]
pub extern "C" fn acds_ptr() -> *const u8 { unsafe { (*std::ptr::addr_of!(ACDS)).as_ptr() } }
#[no_mangle]
pub extern "C" fn acds_len() -> usize { unsafe { (*std::ptr::addr_of!(ACDS)).len() } }

/// R13–R2000: bảng định vị phần ở đầu file
fn container15(u: &[u8]) -> Container {
    let cnt = rl(u, 0x15) as i64;
    let mut loc: HashMap<u32, (i64, i64)> = HashMap::new();
    let mut k = 0;
    while k < cnt {
        let p = 0x19 + k * 9;
        if p >= u.len() as i64 { break; }
        loc.insert(g(u, p), (rl(u, p + 1) as i64, rl(u, p + 5) as i64));
        k += 1;
    }
    let sec = |k: u32| loc.get(&k).map(|&(at, size)| sub(u, at, at + size).to_vec());
    Container { info: None, header: sec(0), classes: sec(1), handles: sec(2), tmpl: sec(4), objects: None }
}

/// R2004+: đầu file mã hoá → bản đồ trang → bản đồ phần → ghép và giải nén từng phần theo tên
fn container18(u: &[u8]) -> Result<Container, String> {
    let mut hd = [0u8; 0x6c];
    let mut seed: u32 = 1;
    for k in 0..0x6c {
        seed = seed.wrapping_mul(0x343fd).wrapping_add(0x269ec3);
        hd[k] = (g(u, 0x80 + k as i64) ^ ((seed >> 16) & 0xff)) as u8;
    }
    if &hd[0..11] != b"AcFssFcAJMB" { return Err("DWG: đầu file 2004+ không hợp lệ".into()); }
    let page_map_addr = rl(&hd, 0x54) as i64 + rl(&hd, 0x58) as i64 * 4294967296 + 0x100;
    let sec_map_id = rl(&hd, 0x5c) as i32;
    let sys_page = |at: i64| -> Result<Vec<u8>, String> {
        let dl = rl(u, at + 4) as usize;
        let cl = rl(u, at + 8) as i64;
        let ct = rl(u, at + 12);
        if ct == 2 { decompress(u, at + 20, cl, dl) } else { Ok(sub(u, at + 20, at + 20 + dl as i64).to_vec()) }
    };
    // bản đồ trang: (số trang, kích thước) liên tiếp từ 0x100; số âm = khoảng trống
    let pm = sys_page(page_map_addr)?;
    let mut pages: HashMap<i32, i64> = HashMap::new();
    let mut addr: i64 = 0x100;
    let mut p = 0usize;
    while p + 8 <= pm.len() {
        let id = rl(&pm, p as i64) as i32;
        let sz = rl(&pm, p as i64 + 4) as i64;
        p += 8;
        if id < 0 { p += 16; } else { pages.insert(id, addr); }
        addr += sz;
    }
    let sm_at = *pages.get(&sec_map_id).ok_or("DWG: thiếu bản đồ phần")?;
    let sm = sys_page(sm_at)?;
    struct Sec { size: f64, max: usize, comp: u32, pages: Vec<(i32, i64)> }
    let mut secs: HashMap<String, Sec> = HashMap::new();
    let n_desc = rl(&sm, 0) as i64;
    let mut p: i64 = 20;
    let mut d = 0;
    while d < n_desc && p < sm.len() as i64 {
        let size = rl(&sm, p) as f64 + rl(&sm, p + 4) as f64 * 4294967296.0;
        let np = rl(&sm, p + 8) as i64;
        let max = rl(&sm, p + 12) as usize;
        let comp = rl(&sm, p + 20);
        let mut name = String::new();
        for k in 0..64 {
            let c = g(&sm, p + 32 + k);
            if c == 0 { break; }
            name.push(c as u8 as char);
        }
        p += 96;
        let mut list = Vec::new();
        let mut k = 0;
        while k < np && p < sm.len() as i64 {
            list.push((rl(&sm, p) as i32, rl(&sm, p + 8) as i64 + rl(&sm, p + 12) as i64 * 4294967296));
            p += 16;
            k += 1;
        }
        if k < np { p += (np - k) * 16; }
        secs.insert(name, Sec { size, max, comp, pages: list });
        d += 1;
    }
    let read = |name: &str| -> Result<Option<Vec<u8>>, String> {
        let s = match secs.get(name) { Some(s) if !s.pages.is_empty() => s, _ => return Ok(None) };
        let mut total = s.size;
        for pg in &s.pages { total = total.max(pg.1 as f64 + s.max as f64); }
        if !(total <= 2.0e9) { return Err("DWG: kích thước phần vô lý".into()); }
        let mut out = vec![0u8; total as usize];
        for pg in &s.pages {
            let at = match pages.get(&pg.0) { Some(&a) => a, None => continue };
            let mask = 0x4164536bu32 ^ (at as u32);
            let csize = (rl(u, at + 8) ^ mask) as i64;
            let off = (rl(u, at + 16) ^ mask) as usize;
            let data: Vec<u8>;
            let ds: &[u8] = if s.comp == 2 {
                data = decompress(u, at + 32, csize, s.max)?;
                &data
            } else {
                sub(u, at + 32, at + 32 + csize)
            };
            if off > out.len() { return Err("DWG: trang nằm ngoài phần".into()); }
            let m = ds.len().min(out.len() - off);
            out[off..off + m].copy_from_slice(&ds[..m]);
        }
        let sz = (s.size as usize).min(out.len());
        out.truncate(sz);
        Ok(Some(out))
    };
    unsafe { *std::ptr::addr_of_mut!(ACDS) = read("AcDb:AcDsPrototype_1b").ok().flatten().unwrap_or_default(); }
    Ok(Container { info: read("AcDb:SummaryInfo").ok().flatten(), header: read("AcDb:Header")?, classes: read("AcDb:Classes")?, handles: read("AcDb:Handles")?, tmpl: if secs.get("AcDb:Template").map_or(false, |s| s.pages.is_empty()) { Some(vec![0; 4]) } else { read("AcDb:Template").ok().flatten() }, /* phần toàn số 0 (hệ inch): R2004 bỏ trang */ objects: Some(read("AcDb:AcDbObjects")?.ok_or("DWG: thiếu phần dữ liệu đối tượng.")?) })
}

/* ================== Vỏ file R2007 (AC1021) ================== */
fn de_rs(src: &[u8], s0: i64, n: usize, k: usize) -> Vec<u8> {
    let mut out = vec![0u8; n * k];
    for i in 0..n {
        for j in 0..k { out[i * k + j] = g(src, s0 + i as i64 + (j * n) as i64) as u8; }
    }
    out
}
/// bảng sao chữ (literal) theo nhóm: (đích, nguồn, số byte, đảo)
fn lit_table() -> Vec<Vec<(usize, usize, usize, bool)>> {
    type G = Vec<(usize, usize, usize, bool)>;
    let c1 = |d, s| -> G { vec![(d, s, 1, false)] };
    let c2 = |d, s| -> G { vec![(d, s, 2, true)] };
    let c3 = |d, s| -> G { vec![(d, s, 3, true)] };
    let c4 = |d, s| -> G { vec![(d, s, 4, false)] };
    let c8 = |d, s| -> G { vec![(d, s, 8, false)] };
    let c16 = |d, s: usize| -> G { vec![(d, s + 8, 8, false), (d + 8, s, 8, false)] };
    let j = |v: Vec<G>| -> G { v.into_iter().flatten().collect() };
    let mut t: Vec<G> = vec![Vec::new(); 33];
    t[1] = c1(0, 0); t[2] = c2(0, 0); t[3] = c3(0, 0); t[4] = c4(0, 0);
    t[5] = j(vec![c1(0, 4), c4(1, 0)]); t[6] = j(vec![c1(0, 5), c4(1, 1), c1(5, 0)]); t[7] = j(vec![c2(0, 5), c4(2, 1), c1(6, 0)]);
    t[8] = c8(0, 0); t[9] = j(vec![c1(0, 8), c8(1, 0)]); t[10] = j(vec![c1(0, 9), c8(1, 1), c1(9, 0)]); t[11] = j(vec![c2(0, 9), c8(2, 1), c1(10, 0)]);
    t[12] = j(vec![c4(0, 8), c8(4, 0)]); t[13] = j(vec![c1(0, 12), c4(1, 8), c8(5, 0)]); t[14] = j(vec![c1(0, 13), c4(1, 9), c8(5, 1), c1(13, 0)]);
    t[15] = j(vec![c2(0, 13), c4(2, 9), c8(6, 1), c1(14, 0)]); t[16] = c16(0, 0); t[17] = j(vec![c8(0, 9), c1(8, 8), c8(9, 0)]);
    t[18] = j(vec![c1(0, 17), c16(1, 1), c1(17, 0)]); t[19] = j(vec![c3(0, 16), c16(3, 0)]); t[20] = j(vec![c4(0, 16), c8(4, 8), c8(12, 0)]);
    t[21] = j(vec![c1(0, 20), c4(1, 16), c8(5, 8), c8(13, 0)]); t[22] = j(vec![c2(0, 20), c4(2, 16), c8(6, 8), c8(14, 0)]);
    t[23] = j(vec![c3(0, 20), c4(3, 16), c8(7, 8), c8(15, 0)]); t[24] = j(vec![c8(0, 16), c16(8, 0)]); t[25] = j(vec![c8(0, 17), c1(8, 16), c16(9, 0)]);
    t[26] = j(vec![c1(0, 25), c8(1, 17), c1(9, 16), c16(10, 0)]); t[27] = j(vec![c2(0, 25), c8(2, 17), c1(10, 16), c16(11, 0)]);
    t[28] = j(vec![c4(0, 24), c8(4, 16), c8(12, 8), c8(20, 0)]); t[29] = j(vec![c1(0, 28), c4(1, 24), c8(5, 16), c8(13, 8), c8(21, 0)]);
    t[30] = j(vec![c2(0, 28), c4(2, 24), c8(6, 16), c8(14, 8), c8(22, 0)]); t[31] = j(vec![c1(0, 30), c4(1, 26), c8(5, 18), c8(13, 10), c8(21, 2), c2(29, 0)]);
    t[32] = j(vec![c16(0, 16), c16(16, 0)]);
    t
}
fn lit21(tab: &[Vec<(usize, usize, usize, bool)>], dst: &mut [u8], mut o: i64, src: &[u8], mut i: i64, mut nn: i64) {
    while nn > 0 {
        let m = nn.min(32);
        for &(d, s, k, rev) in &tab[m as usize] {
            for q in 0..k {
                let at = o + (d + q) as i64;
                if at >= 0 && (at as usize) < dst.len() {
                    dst[at as usize] = g(src, i + (s + if rev { k - 1 - q } else { q }) as i64) as u8;
                }
            }
        }
        o += m; i += m; nn -= m;
    }
}
#[allow(unused_assignments)]
pub fn decompress21(tab: &[Vec<(usize, usize, usize, bool)>], src: &[u8], s0: i64, slen: i64, dlen: usize) -> Vec<u8> {
    let mut dst = vec![0u8; dlen];
    let mut i = s0;
    let mut o: i64 = 0;
    let end = s0 + slen;
    macro_rules! nx { () => {{ let c = g(src, i) as i64; i += 1; c }}; }
    let mut op = nx!();
    let mut len: i64 = 0;
    let mut off: i64 = 0;
    if (op & 0xf0) == 0x20 { i += 2; len = nx!() & 7; }
    macro_rules! lit_len {
        ($op:expr) => {{
            let mut n = $op + 8;
            if n == 0x17 {
                let mut b = nx!();
                n += b;
                if b == 0xff {
                    loop { let lo = nx!(); b = lo | (nx!() << 8); n += b; if b != 0xffff { break; } }
                }
            }
            n
        }};
    }
    macro_rules! instr {
        () => {{
            match op >> 4 {
                0 => { len = (op & 0xf) + 0x13; off = nx!(); op = nx!(); len += (op >> 3) & 0x10; off += ((op & 0x78) << 5) + 1; }
                1 => { len = (op & 0xf) + 3; off = nx!(); op = nx!(); off += ((op & 0xf8) << 5) + 1; }
                2 => {
                    off = nx!(); off |= (nx!() << 8) & 0xff00; len = op & 7;
                    if op & 8 == 0 { op = nx!(); len += op & 0xf8; }
                    else { off += 1; len += nx!() << 3; op = nx!(); len += ((op & 0xf8) << 8) + 0x100; }
                }
                _ => { len = op >> 4; off = op & 15; op = nx!(); off += ((op & 0xf8) << 1) + 1; }
            }
        }};
    }
    let dl = dlen as i64;
    while i < end {
        if len == 0 { len = lit_len!(op); }
        lit21(tab, &mut dst, o, src, i, len);
        o += len; i += len; len = 0;
        if i >= end { break; }
        op = nx!();
        instr!();
        loop {
            let mut s = o - off;
            for _ in 0..len.max(0) {
                if o >= 0 && o < dl { dst[o as usize] = if s >= 0 && s < dl { dst[s as usize] } else { 0 }; }
                o += 1; s += 1;
            }
            len = op & 7;
            if len != 0 || i >= end { break; }
            op = nx!();
            if op >> 4 == 0 { break; }
            if op >> 4 == 15 { op &= 15; }
            instr!();
        }
    }
    dst
}
fn container21(u: &[u8]) -> Result<Container, String> {
    let tab = lit_table();
    let hd = de_rs(u, 0x80, 3, 239);
    let cl = rl(&hd, 24) as i32;
    let fh = if cl > 0 { decompress21(&tab, &hd, 32, cl as i64, 0x110) } else { sub(&hd, 32, 32 + 0x110).to_vec() };
    let f = |k: i64| r64(&fh, k * 8);
    // thứ tự trường như F21 của dwg.js
    let (pm_corr, pm_off, pm_size_comp, pm_size_uncomp) = (f(3), f(7), f(10), f(11));
    let (sm_id, sm_size_comp, sm_size_uncomp, sm_corr) = (f(24), f(22), f(25), f(27));
    let sys_page = |at: i64, comp: f64, uncomp: f64, rep: f64| -> Vec<u8> {
        let comp_i = comp as i64;
        let pes = (((comp_i + 7) as i32 & !7) as i64) * rep as i64;
        let nb = ((pes + 238) as f64 / 239.0).floor().max(0.0) as usize;
        let rs = de_rs(u, at, nb, 239);
        if comp < uncomp { decompress21(&tab, &rs, 0, pes.min(comp_i), uncomp as usize) } else { sub(&rs, 0, uncomp as i64).to_vec() }
    };
    if !(pm_size_uncomp < 1e9 && sm_size_uncomp < 1e9) { return Err("DWG: đầu file 2007 hỏng".into()); }
    let pm = sys_page(0x480 + pm_off as i64, pm_size_comp, pm_size_uncomp, pm_corr);
    let mut pages: HashMap<i64, (i64, f64)> = HashMap::new();
    let mut addr: i64 = 0x480;
    let mut p = 0usize;
    while p + 16 <= pm.len() {
        let sz = r64(&pm, p as i64);
        let id = rl(&pm, p as i64 + 8) as i32;
        pages.insert((id as i64).abs(), (addr, sz));
        addr += sz as i64;
        p += 16;
    }
    let smp = *pages.get(&(sm_id as i64)).ok_or("DWG: thiếu bản đồ phần")?;
    let sm = sys_page(smp.0, sm_size_comp, sm_size_uncomp, sm_corr);
    struct Pg { off: f64, id: f64, usize_: f64, csize: f64 }
    struct S { size: f64, pages: Vec<Pg> }
    let mut secs: HashMap<String, S> = HashMap::new();
    let mut p: i64 = 0;
    let sl = sm.len() as i64;
    while p + 64 <= sl {
        let size = r64(&sm, p);
        let nl = r64(&sm, p + 32) as i64;
        let np = r64(&sm, p + 56) as i64;
        p += 64;
        let mut w: Vec<u16> = Vec::new();
        let mut k = 0;
        while k + 1 < nl && p + k < sl {
            let c = g(&sm, p + k) | (g(&sm, p + k + 1) << 8);
            if c != 0 { w.push(c as u16); }
            k += 2;
        }
        p += nl;
        let mut pgs = Vec::new();
        let mut k = 0;
        while k < np && p < sl {
            pgs.push(Pg { off: r64(&sm, p), id: r64(&sm, p + 16), usize_: r64(&sm, p + 24), csize: r64(&sm, p + 32) });
            p += 56;
            k += 1;
        }
        if k < np { p += (np - k) * 56; }
        secs.insert(String::from_utf16_lossy(&w), S { size, pages: pgs });
    }
    let read = |name: &str| -> Result<Option<Vec<u8>>, String> {
        let s = match secs.get(name) { Some(s) if !s.pages.is_empty() => s, _ => return Ok(None) };
        let mut total = s.size;
        for g2 in &s.pages { total = total.max(g2.off + g2.usize_); }
        if !(total <= 2.0e9) { return Err("DWG: kích thước phần vô lý".into()); }
        let mut out = vec![0u8; total as usize];
        for g2 in &s.pages {
            let pg = *pages.get(&(g2.id as i64)).ok_or("DWG: thiếu trang")?;
            let pes = ((g2.csize as i64 + 7) as i32 & !7) as i64;
            let nb = ((pes + 250) as f64 / 251.0).floor().max(0.0) as usize;
            let rs = de_rs(u, pg.0, nb, 251);
            let data = if g2.csize < g2.usize_ { decompress21(&tab, &rs, 0, g2.csize as i64, g2.usize_ as usize) } else { sub(&rs, 0, g2.usize_ as i64).to_vec() };
            let off = g2.off as usize;
            if off + data.len() > out.len() { return Err("DWG: trang nằm ngoài phần".into()); }
            out[off..off + data.len()].copy_from_slice(&data);
        }
        out.truncate((s.size as usize).min(out.len()));
        Ok(Some(out))
    };
    Ok(Container { info: read("AcDb:SummaryInfo").ok().flatten(), header: read("AcDb:Header")?, classes: read("AcDb:Classes")?, handles: read("AcDb:Handles")?, tmpl: if secs.get("AcDb:Template").map_or(false, |s| s.pages.is_empty()) { Some(vec![0; 4]) } else { read("AcDb:Template").ok().flatten() }, /* phần toàn số 0 (hệ inch): R2004 bỏ trang */ objects: Some(read("AcDb:AcDbObjects")?.ok_or("DWG: thiếu phần dữ liệu đối tượng.")?) })
}

/* ================== Lớp (số kiểu ≥ 500) ================== */
fn read_classes(sec: Option<&[u8]>, ver: u32) -> HashMap<i32, String> {
    let mut out = HashMap::new();
    let sec = match sec { Some(s) => s, None => return out };
    let mut r = Bits::new(sec, 16, ver);
    let size = r.rl() as i64;
    let end_bit = (20 + size) * 8;
    if ver >= R2004 {
        let mut hs = false;
        if ver >= R2010 {
            let mut r2 = Bits::new(sec, 20, ver);
            r2.rl(); r2.rl();
            let m = r2.bs();
            hs = (499..5000).contains(&m);
        }
        let mut bitsize: i64 = 0;
        if hs { r.rl(); }
        if ver >= R2007 { bitsize = r.rl() as i64; }
        let max_num = r.bs();
        r.rc(); r.rc(); r.b();
        if ver >= R2007 { r.ss = string_stream(sec, bitsize + if hs { 192 } else { 160 }, ver); }
        let mut k = 0;
        while k < max_num - 499 && r.pos < end_bit {
            let num = r.bs(); r.bs();
            r.t(); r.t();
            let dxf = r.t().to_string().to_uppercase();
            r.b(); r.bs(); r.bl(); r.bl(); r.bl(); r.bl(); r.bl();
            out.insert(num, dxf);
            k += 1;
        }
        return out;
    }
    while r.pos < end_bit - 8 {
        let num = r.bs(); r.bs();
        r.t(); r.t();
        let dxf = r.t().to_string().to_uppercase();
        r.b(); r.bs();
        out.insert(num, dxf);
    }
    out
}

/* ================== Bản đồ handle → vị trí (giữ thứ tự như Map của JS) ================== */
fn read_handles(sec: &[u8]) -> Vec<(f64, f64)> {
    let mut list: Vec<(f64, f64)> = Vec::new();
    let mut at: HashMap<u64, usize> = HashMap::new();
    let mut p: usize = 0;
    while p + 2 <= sec.len() {
        let size = ((sec[p] as usize) << 8) | sec[p + 1] as usize;
        if size <= 2 { break; }
        let mut r = Bits::new(sec, p as i64 + 2, 0);
        let end = ((p + size) * 8) as i64;
        let mut h = 0.0;
        let mut off = 0.0;
        while r.pos < end {
            h += r.umc();
            off += r.mc();
            let key = if h == 0.0 { 0 } else { h.to_bits() };
            match at.get(&key) { Some(&i) => list[i].1 = off, None => { at.insert(key, list.len()); list.push((h, off)); } }
        }
        p += size + 2;
    }
    list
}

/* ================== Đối tượng ================== */
const LW: [i32; 24] = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
pub(crate) fn lw_of(i: i32) -> i32 { if (0..24).contains(&i) { LW[i as usize] } else if i == 29 { -1 } else if i == 30 { -2 } else { -3 } }
fn fixed(t: i32) -> Option<&'static str> {
    Some(match t {
        1 => "TEXT", 2 => "ATTRIB", 3 => "ATTDEF", 4 => "BLOCK", 5 => "ENDBLK", 6 => "SEQEND", 7 => "INSERT", 8 => "MINSERT", 10 => "VERTEX_2D", 11 => "VERTEX_3D",
        12 => "VERTEX_MESH", 13 => "VERTEX_PFACE", 14 => "VERTEX_PFACE_FACE", 15 => "POLYLINE_2D", 16 => "POLYLINE_3D", 17 => "ARC", 18 => "CIRCLE", 19 => "LINE",
        20 => "DIMENSION_ORDINATE", 21 => "DIMENSION_LINEAR", 22 => "DIMENSION_ALIGNED", 23 => "DIMENSION_ANG3PT", 24 => "DIMENSION_ANG2LN", 25 => "DIMENSION_RADIUS",
        26 => "DIMENSION_DIAMETER", 27 => "POINT", 28 => "3DFACE", 29 => "POLYLINE_PFACE", 30 => "POLYLINE_MESH", 31 => "SOLID", 32 => "TRACE", 33 => "SHAPE",
        34 => "VIEWPORT", 35 => "ELLIPSE", 36 => "SPLINE", 37 => "REGION", 38 => "3DSOLID", 39 => "BODY", 40 => "RAY", 41 => "XLINE", 42 => "DICTIONARY",
        43 => "OLEFRAME", 44 => "MTEXT", 45 => "LEADER", 46 => "TOLERANCE", 47 => "MLINE", 48 => "BLOCK_CONTROL", 49 => "BLOCK_HEADER", 50 => "LAYER_CONTROL",
        51 => "LAYER", 52 => "STYLE_CONTROL", 53 => "STYLE", 56 => "LTYPE_CONTROL", 57 => "LTYPE", 60 => "VIEW_CONTROL", 61 => "VIEW", 62 => "UCS_CONTROL",
        63 => "UCS", 64 => "VPORT_CONTROL", 65 => "VPORT", 66 => "APPID_CONTROL", 67 => "APPID", 68 => "DIMSTYLE_CONTROL", 69 => "DIMSTYLE", 70 => "VX_CONTROL",
        71 => "VX", 72 => "GROUP", 73 => "MLINESTYLE", 74 => "OLE2FRAME", 76 => "LONG_TRANSACTION", 77 => "LWPOLYLINE", 78 => "HATCH", 79 => "XRECORD",
        80 => "PLACEHOLDER", 82 => "LAYOUT",
        _ => return None,
    })
}
const ENTS: &[&str] = &["TEXT", "ATTRIB", "ATTDEF", "BLOCK", "ENDBLK", "SEQEND", "INSERT", "MINSERT", "VERTEX_2D", "VERTEX_3D", "VERTEX_MESH", "VERTEX_PFACE",
    "VERTEX_PFACE_FACE", "POLYLINE_2D", "POLYLINE_3D", "ARC", "CIRCLE", "LINE", "DIMENSION_ORDINATE", "DIMENSION_LINEAR", "DIMENSION_ALIGNED", "DIMENSION_ANG3PT",
    "DIMENSION_ANG2LN", "DIMENSION_RADIUS", "DIMENSION_DIAMETER", "POINT", "3DFACE", "POLYLINE_PFACE", "POLYLINE_MESH", "SOLID", "TRACE", "SHAPE", "VIEWPORT",
    "ELLIPSE", "SPLINE", "REGION", "3DSOLID", "BODY", "RAY", "XLINE", "OLEFRAME", "MTEXT", "LEADER", "TOLERANCE", "MLINE", "OLE2FRAME", "LWPOLYLINE", "HATCH",
    "IMAGE", "WIPEOUT", "MULTILEADER", "ARC_DIMENSION", "ACAD_TABLE", "ACAD_PROXY_ENTITY", "LARGE_RADIAL_DIMENSION", "SECTIONOBJECT", "HELIX", "LIGHT", "MESH",
    "SURFACE", "PLANESURFACE", "UNDERLAY", "PDFUNDERLAY", "DWFUNDERLAY", "DGNUNDERLAY", "GEOPOSITIONMARKER", "POINTCLOUD", "POINTCLOUDEX"];
/// Đối tượng không phải hình mà dwg.js dùng tới
const KEEP: &[&str] = &["APPID", "VIEW", "VPORT", "UCS", "LTYPE", "STYLE", "LAYER", "BLOCK_HEADER", "BLOCK_CONTROL", "LTYPE_CONTROL", "LAYOUT", "DBCOLOR", "MLINESTYLE", "WIPEOUTVARIABLES", "DICTIONARY", "XRECORD", "DIMSTYLE", "GROUP", "IMAGEDEF", "PDFDEFINITION", "RASTERVARIABLES", "MLEADERSTYLE", "SORTENTSTABLE", "DICTIONARYVAR", "MATERIAL", "VISUALSTYLE", "PLOTSETTINGS", "ACDBDICTIONARYWDFLT", "FIELD", "TABLECONTENT", "TABLESTYLE", "CELLSTYLEMAP", "DATALINK"];
fn dimt(t: &str) -> Option<i32> {
    Some(match t {
        "DIMENSION_LINEAR" => 0, "DIMENSION_ALIGNED" => 1, "DIMENSION_ANG2LN" => 2, "DIMENSION_DIAMETER" => 3, "DIMENSION_RADIUS" => 4,
        "DIMENSION_ANG3PT" => 5, "DIMENSION_ORDINATE" => 6, _ => return None,
    })
}

fn abs_h(code: u32, v: f64, r: f64) -> f64 {
    match code { 6 => r + 1.0, 8 => r - 1.0, 10 => r + v, 12 => r - v, _ => v }
}
struct HR<'a> { r: Bits<'a>, handle: f64 }
impl<'a> HR<'a> {
    #[inline]
    fn h(&mut self) -> f64 { let (c, v) = self.r.h(); abs_h(c, v, self.handle) }
    fn list(&mut self, cnt: i64, cap: i64) -> Val {
        let mut a = Vec::new();
        let mut k = 0;
        while k < cnt && k < cap { a.push(n(self.h())); k += 1; }
        Val::A(a)
    }
}

/// Phần handle riêng của từng kiểu (đọc sau phần handle chung)
enum Spec {
    None,
    Style,
    Owned(i64),
    Viewport(i64), View(bool),
    BlockHeader { n_owned: i64, xref: bool, overlaid: bool, n_ins: i64 },
    Layer,
    BlockControl(i64),
    Layout,
    PlotSet,
    Dict(usize),
    Insert { has_att: bool, n_owned: i64 },
    Dim,
    Hatch,
    /// MLINESTYLE (R2018+): handle kiểu đường của từng đường thành phần
    MlStyle(i64),
    /// DIMSTYLE: số handle sau khối xref (340 kiểu chữ, 341–344 mũi tên, 345–347 kiểu đường)
    DimSt(usize),
    /// LEADER: chú thích (340), kiểu kích thước
    Leader,
    /// GROUP: số đối tượng
    Group(i64),
}

fn text_common(r: &mut Bits, o: &mut Obj, ver: u32) {
    if ver <= R14 {
        let el = r.bd(); set(o, K::elev, n(el));
        let ip = r.rd2(); let ap = r.rd2(); let ex = r.bd3();
        r.bd(); let ob = r.bd(); if ob != 0.0 { set(o, K::obl, n(ob)); }
        set(o, K::rot, n(r.bd())); set(o, K::ht, n(r.bd())); set(o, K::wf, n(r.bd()));
        let t = r.t(); set(o, K::text, Val::S(t));
        let ge = r.bs(); if ge != 0 { set(o, K::tgen, n(ge)); }
        set(o, K::ha, n(r.bs())); set(o, K::va, n(r.bs()));
        set(o, K::ip, p2(ip)); set(o, K::ap, p2(ap)); set(o, K::ex, p3(ex));
        return;
    }
    let df = r.rc();
    if df & 1 == 0 { let el = r.rd(); set(o, K::elev, n(el)); }
    let ip = r.rd2();
    set(o, K::ip, p2(ip));
    if df & 2 != 0 { set(o, K::ap, Val::Null); } else { let x = r.dd(ip[0]); let y = r.dd(ip[1]); set(o, K::ap, Val::P2(x, y)); }
    let ex = r.be(); set(o, K::ex, p3(ex));
    r.bt();
    if df & 4 == 0 { let ob = r.rd(); if ob != 0.0 { set(o, K::obl, n(ob)); } }
    set(o, K::rot, n(if df & 8 != 0 { 0.0 } else { r.rd() }));
    set(o, K::ht, n(r.rd()));
    set(o, K::wf, n(if df & 0x10 != 0 { 1.0 } else { r.rd() }));
    let t = r.t(); set(o, K::text, Val::S(t));
    if df & 0x20 == 0 { let ge = r.bs(); if ge != 0 { set(o, K::tgen, n(ge)); } }
    set(o, K::ha, n(if df & 0x40 != 0 { 0 } else { r.bs() }));
    set(o, K::va, n(if df & 0x80 != 0 { 0 } else { r.bs() }));
}
fn att_common(r: &mut Bits, o: &mut Obj, ver: u32) {
    text_common(r, o, ver);
    if ver >= R2010 { r.rc(); }
    if ver >= R2018 { let t = r.rc(); if t > 1 { set(o, K::multi, n(t as f64)); att_mtext(r, o); } }
    let t = r.t(); set(o, K::tag, Val::S(t));
    r.bs();
    set(o, K::aflags, n(r.rc()));
    if ver >= R2007 { r.b(); }
}
/// MTEXT nhúng của thuộc tính nhiều dòng (DWG 2018+, kiểu 2 = ATTRIB, 4 = ATTDEF): phần chung của đối tượng
/// từ entmode (handle nằm ở luồng handle), rồi các trường của MTEXT, rồi dữ liệu chú giải
fn att_mtext(r: &mut Bits, o: &mut Obj) {
    r.bb(); let nr = r.bl(); let _ = nr; r.b(); r.b();
    r.enc(); r.bd(); r.bb(); r.bb(); r.bb(); r.rc(); r.b(); r.b(); r.b(); r.bs(); r.rc();
    let ip = r.bd3(); r.bd3(); let xd = r.bd3();
    let w = r.bd(); r.bd(); let ht = r.bd(); let at = r.bs(); r.bs(); r.bd(); r.bd();
    let t = r.t();
    r.bs(); r.bd(); r.b();
    let bg = r.bl(); if bg & 0x11 != 0 { r.bd(); r.cmc(); r.bl(); }
    if r.b() != 0 { // không chú giải: các trường lặp lại + cột
        r.bs(); r.b(); r.bl(); r.bd3(); r.bd3(); r.bd(); r.bd(); r.bd(); r.bd();
        let ct = r.bs();
        if ct != 0 { let k = r.bl(); r.bd(); r.bd(); let auto = r.b(); r.b(); if auto == 0 && ct == 2 { for _ in 0..k.max(0).min(10000) { r.bd(); } } }
    }
    let ad = r.bs(); if ad > 0 { r.bytes(ad as usize); r.bs(); }
    set(o, K::mtIp, p3(ip)); set(o, K::xdir, p3(xd)); set(o, K::width, n(w)); set(o, K::mtHt, n(ht)); set(o, K::attach, n(at as f64)); set(o, K::mtText, Val::S(t));
}
/// Màu nền che của MTEXT → mã 63 (số màu) và 421 (màu thật)
fn bg_color(c: &Obj, g: &mut Vec<Val>) {
    let i = gnum_obj(c); let mut idx = i; let mut tc = None;
    for (k, v) in c { if *k == K::rgb { if let Val::N(x) = v { let u = *x as u32; match u >> 24 { 0xc2 => tc = Some(u & 0xffffff), 0xc3 => idx = (u & 0xff) as f64, _ => {} } } } }
    g.push(n(63)); g.push(n(idx)); if let Some(t) = tc { g.push(n(421)); g.push(n(t as f64)); }
}
/// Chỉ số màu ACI của một CMC (K::idx)
fn gnum_obj(c: &Obj) -> f64 { for (k, v) in c { if *k == K::idx { if let Val::N(x) = v { return *x; } } } 0.0 }
/// UCS gắn với khung nhìn: gốc, trục X, trục Y, cao độ, hướng chuẩn → (mã DXF, giá trị)
fn ucs_dv(r: &mut Bits) -> Vec<(f64, f64)> {
    let mut u = Vec::with_capacity(11); for i in 0..3 { for (k, x) in r.bd3().iter().enumerate() { u.push(((110 + i + 10 * k) as f64, *x)); } }
    let e = r.bd(); let t = r.bs(); u.push((146.0, e)); u.push((79.0, t as f64)); for q in u.iter_mut() { if !q.1.is_finite() { q.1 = 0.0; } } u
}
fn table_common(r: &mut Bits, o: &mut Obj) {
    let t = r.t(); set(o, K::name, Val::S(t));
    if r.ver >= R2007 { r.b(); r.b(); } else { r.b(); r.bs(); r.b(); }
}
fn owned_pl(r: &mut Bits, o: &mut Obj, v: u32) -> Spec {
    let mut no = 0;
    if v >= R2004 { no = r.bl() as i64; set(o, K::nOwned, n(no as f64)); }
    Spec::Owned(no)
}

/// Phần dữ liệu riêng của từng kiểu. Lỗi → Err (JS: o.err).
#[allow(unused_assignments)]
fn decode(r: &mut Bits, o: &mut Obj, v: u32, ty: &str, hatch_paths: &mut Vec<(Obj, i64)>) -> Result<Spec, String> {
    Ok(match ty {
        "TEXT" => { text_common(r, o, v); Spec::Style }
        "ATTRIB" => { att_common(r, o, v); Spec::Style }
        "ATTDEF" => { att_common(r, o, v); if v >= R2010 { r.rc(); } let t = r.t(); set(o, K::prompt, Val::S(t)); Spec::Style }
        "BLOCK" => { let t = r.t(); set(o, K::name, Val::S(t)); Spec::None }
        "INSERT" | "MINSERT" | "ACAD_TABLE" => {
            let multi = ty == "MINSERT";
            set(o, K::ip, p3(r.bd3()));
            if v <= R14 { set(o, K::sc, p3(r.bd3())); } else {
                let f = r.bb();
                let sc = if f == 3 { [1.0, 1.0, 1.0] }
                    else if f == 1 { let y = r.dd(1.0); [1.0, y, r.dd(1.0)] }
                    else if f == 2 { let x = r.rd(); [x, x, x] }
                    else { let x = r.rd(); let y = r.dd(x); [x, y, r.dd(x)] };
                set(o, K::sc, p3(sc));
            }
            set(o, K::rot, n(r.bd()));
            set(o, K::ex, p3(r.bd3()));
            let has_att = r.b();
            set(o, K::hasAtt, n(has_att));
            let mut no = 0;
            if v >= R2004 && has_att != 0 { no = r.bl() as i64; set(o, K::nOwned, n(no as f64)); }
            if multi {
                set(o, K::cols, n(r.bs())); set(o, K::rows, n(r.bs()));
                set(o, K::cs, n(r.bd())); set(o, K::rs, n(r.bd()));
            }
            Spec::Insert { has_att: has_att != 0, n_owned: no }
        }
        "VERTEX_2D" => {
            let vfl = r.rc(); set(o, K::flags, n(vfl)); set(o, K::p, p3(r.bd3()));
            let sw = r.bd(); let (sw, ew) = if sw >= 0.0 { (sw, r.bd()) } else { (-sw, -sw) }; // âm: hai đầu bằng nhau
            if sw != 0.0 || ew != 0.0 { set(o, K::w, Val::A(vec![n(sw), n(ew)])); }
            set(o, K::bulge, n(r.bd())); if v >= R2010 { r.bl(); } let t = r.bd(); if (vfl as i64) & 2 != 0 { set(o, K::ang, n(t)); } // hướng tiếp tuyến
            Spec::None
        }
        "VERTEX_3D" | "VERTEX_MESH" | "VERTEX_PFACE" => { set(o, K::flags, n(r.rc())); set(o, K::p, p3(r.bd3())); Spec::None }
        "POLYLINE_2D" => {
            set(o, K::flags, n(r.bs())); let ct = r.bs(); if ct != 0 { set(o, K::kp, n(ct)); } r.bd(); r.bd(); r.bt(); // ct: kiểu đường cong (75)
            set(o, K::elev, n(r.bd())); set(o, K::ex, p3(r.be()));
            owned_pl(r, o, v)
        }
        "POLYLINE_3D" => { r.rc(); set(o, K::flags, n((r.rc() & 1) | 8)); owned_pl(r, o, v) }
        "POLYLINE_PFACE" => { r.bs(); r.bs(); set(o, K::flags, n(64)); owned_pl(r, o, v) }
        "POLYLINE_MESH" => { for _ in 0..6 { r.bs(); } set(o, K::flags, n(16)); owned_pl(r, o, v) }
        "ARC" => {
            set(o, K::c, p3(r.bd3())); set(o, K::r, n(r.bd())); r.bt(); set(o, K::ex, p3(r.be()));
            set(o, K::a1, n(r.bd())); set(o, K::a2, n(r.bd()));
            Spec::None
        }
        "CIRCLE" => { set(o, K::c, p3(r.bd3())); set(o, K::r, n(r.bd())); r.bt(); set(o, K::ex, p3(r.be())); Spec::None }
        "RAY" | "XLINE" => { set(o, K::p1, p3(r.bd3())); set(o, K::p2, p3(r.bd3())); Spec::None }
        "LINE" => {
            if v <= R14 { set(o, K::p1, p3(r.bd3())); set(o, K::p2, p3(r.bd3())); } else {
                let zz = r.b();
                let x1 = r.rd(); let x2 = r.dd(x1); let y1 = r.rd(); let y2 = r.dd(y1);
                let (mut z1, mut z2) = (0.0, 0.0);
                if zz == 0 { z1 = r.rd(); z2 = r.dd(z1); }
                set(o, K::p1, Val::P3(x1, y1, z1)); set(o, K::p2, Val::P3(x2, y2, z2));
            }
            r.bt(); set(o, K::ex, p3(r.be()));
            Spec::None
        }
        "POINT" => { set(o, K::p, p3(r.bd3())); r.bt(); set(o, K::ex, p3(r.be())); Spec::None }
        "3DFACE" => {
            if v <= R14 {
                let pts: Vec<Val> = (0..4).map(|_| p3(r.bd3())).collect();
                set(o, K::pts, Val::A(pts)); r.bs();
                return Ok(Spec::None);
            }
            let nf = r.b(); let zz = r.b();
            let x = r.rd(); let y = r.rd(); let z = if zz != 0 { 0.0 } else { r.rd() };
            let a = [x, y, z];
            let mut nx = |p: [f64; 3]| { let x = r.dd(p[0]); let y = r.dd(p[1]); [x, y, r.dd(p[2])] };
            let b = nx(a); let c = nx(b); let d = nx(c);
            set(o, K::pts, Val::A(vec![p3(a), p3(b), p3(c), p3(d)]));
            if nf == 0 { r.bs(); }
            Spec::None
        }
        "SOLID" | "TRACE" => {
            r.bt(); set(o, K::elev, n(r.bd()));
            let pts: Vec<Val> = (0..4).map(|_| p2(r.rd2())).collect();
            set(o, K::pts, Val::A(pts)); set(o, K::ex, p3(r.be()));
            Spec::None
        }
        "ELLIPSE" => {
            set(o, K::c, p3(r.bd3())); set(o, K::maj, p3(r.bd3())); set(o, K::ex, p3(r.bd3()));
            set(o, K::ratio, n(r.bd())); set(o, K::t1, n(r.bd())); set(o, K::t2, n(r.bd()));
            Spec::None
        }
        "SPLINE" => {
            let mut sc = r.bl();
            if v >= R2013 {
                let fl = r.bl(); let kp = r.bl(); set(o, K::kp, n(kp));
                sc = if fl & 1 != 0 { 2 } else { 1 };
                if kp == 15 { sc = 1; }
            }
            set(o, K::deg, n(r.bl()));
            if sc == 2 { // đi qua điểm: nút, đỉnh điều khiển dựng ở asm.rs
                r.bd(); set(o, K::t0, p3(r.bd3())); set(o, K::t1, p3(r.bd3()));
                let cnt = r.need_bl(6, "SPLINE")?;
                let mut fit = Vec::new();
                let mut k = 0;
                while k < cnt && k < 1_000_000 { fit.push(p3(r.bd3())); k += 1; }
                set(o, K::fit, Val::A(fit));
            } else {
                set(o, K::rational, n(r.b())); set(o, K::closed, n(r.b())); set(o, K::periodic, n(r.b()));
                r.bd(); r.bd();
                let nk = r.bl(); let nc = r.bl(); let w = r.b();
                if nk < 0 || nc < 0 || nk > 1_000_000 || nc > 1_000_000 { return Err("SPLINE: số nút sai".into()); }
                r.need(nk as i64, 2, "SPLINE")?; r.need(nc as i64, 6, "SPLINE")?;
                let knots: Vec<Val> = (0..nk).map(|_| n(r.bd())).collect();
                set(o, K::knots, Val::A(knots));
                let mut ctrl = Vec::with_capacity(nc as usize);
                let mut ws = Vec::with_capacity(nc as usize);
                for _ in 0..nc { ctrl.push(p3(r.bd3())); ws.push(n(if w != 0 { r.bd() } else { 1.0 })); }
                set(o, K::ctrl, Val::A(ctrl)); set(o, K::w, Val::A(ws));
            }
            Spec::None
        }
        "MTEXT" => {
            set(o, K::ip, p3(r.bd3())); set(o, K::ex, p3(r.bd3())); set(o, K::xdir, p3(r.bd3()));
            set(o, K::width, n(r.bd())); let rh = if v >= R2007 { r.bd() } else { 0.0 };
            set(o, K::ht, n(r.bd())); set(o, K::attach, n(r.bs())); let dir = r.bs(); r.bd(); r.bd();
            let t = r.t(); set(o, K::text, Val::S(t));
            // phần còn lại → mã nhóm phẳng (để ghi lại MTEXT nguyên vẹn): cao khung, hướng, giãn dòng, nền che, cột
            let mut g: Vec<Val> = Vec::new(); let gp = |c: i32, x: f64, g: &mut Vec<Val>| { g.push(n(c)); g.push(n(x)); };
            if rh != 0.0 { gp(46, rh, &mut g); } gp(72, dir as f64, &mut g);
            if v >= R2000 {
                let ls = r.bs(); gp(73, ls as f64, &mut g); gp(44, r.bd(), &mut g); r.b();
                if v >= R2004 {
                    let bg = r.bl(); if bg != 0 { gp(90, bg as f64, &mut g); }
                    if bg & 0x11 != 0 { gp(45, r.bd(), &mut g); let c = r.cmc(); bg_color(&c, &mut g); let tr = r.bl(); if tr != 0 { gp(441, tr as f64, &mut g); } }
                }
                if v >= R2018 && r.b() != 0 {
                    r.bs(); r.b(); r.bl(); r.bd3(); r.bd3(); let cw = r.bd(); let ch = r.bd(); r.bd(); r.bd();
                    let ct = r.bs();
                    if ct != 0 {
                        let k = r.bl(); let w = r.bd(); let gu = r.bd(); let auto = r.b(); let fl = r.b();
                        gp(101, 0.0, &mut g); gp(40, cw, &mut g); gp(41, ch, &mut g); gp(71, ct as f64, &mut g); gp(72, k as f64, &mut g); gp(44, w, &mut g); gp(45, gu, &mut g); gp(73, auto as f64, &mut g); gp(74, fl as f64, &mut g);
                        if auto == 0 && ct == 2 { for _ in 0..k.max(0).min(10000) { gp(46, r.bd(), &mut g); } }
                    }
                }
            }
            set(o, K::g, Val::A(g));
            Spec::Style
        }
        "LEADER" => {
            r.b(); let ann = r.bs(); let path = r.bs();
            let cnt = r.bl() as i64;
            let mut pts = Vec::new();
            let mut k = 0;
            while k < cnt && k < 100_000 { pts.push(p3(r.bd3())); k += 1; }
            set(o, K::pts, Val::A(pts));
            if v < R2000 { return Ok(Spec::None); }
            // phần còn lại → mã nhóm phẳng (để ghi lại LEADER nguyên vẹn)
            r.bd3(); let ex = r.bd3(); let xd = r.bd3(); let io = r.bd3(); let ep = r.bd3(); let (mut bh, mut bw) = (0.0, 0.0); if v < R2010 { bh = r.bd(); bw = r.bd(); }
            let hk = r.b(); let arr = r.b();
            let mut g: Vec<Val> = Vec::new(); let gp = |c: i32, x: f64, g: &mut Vec<Val>| { g.push(n(c)); g.push(n(x)); };
            gp(71, arr as f64, &mut g); gp(72, path as f64, &mut g); gp(73, ann as f64, &mut g); gp(74, hk as f64, &mut g); if bh != 0.0 { gp(40, bh, &mut g); } if bw != 0.0 { gp(41, bw, &mut g); }
            if ex[2] < 0.0 { gp(230, ex[2], &mut g); }
            for (c, p) in [(211, xd), (212, io), (213, ep)] { gp(c, p[0], &mut g); gp(c + 10, p[1], &mut g); }
            set(o, K::g, Val::A(g));
            Spec::Leader
        }
        "MLINE" => {
            // như dwg.js: ghi thẳng ra mã nhóm DXF (phẳng: mã, giá trị, …); kiểu (styleH) ghép ở asm.rs
            let sc = r.bd(); let just = r.rc(); let base = r.bd3(); let ex = r.bd3(); let oc = r.bs(); let nl = r.rc();
            let nv = r.need_bs(9 * 2, "MLINE")?;
            let mut g: Vec<Val> = Vec::new();
            let gp = |c: i32, x: f64, g: &mut Vec<Val>| { g.push(n(c)); g.push(n(x)); };
            gp(10, base[0], &mut g); gp(20, base[1], &mut g); gp(40, sc, &mut g); gp(70, just as f64, &mut g); gp(71, oc as f64, &mut g); gp(72, nv as f64, &mut g); gp(73, nl as f64, &mut g);
            if ex[2] < 0.0 { gp(230, ex[2], &mut g); }
            for _ in 0..nv {
                let p = r.bd3(); let d = r.bd3(); let m = r.bd3();
                gp(11, p[0], &mut g); gp(21, p[1], &mut g); gp(12, d[0], &mut g); gp(22, d[1], &mut g); gp(13, m[0], &mut g); gp(23, m[1], &mut g);
                for _ in 0..nl {
                    let k = r.need_bs(2, "MLINE")?; gp(74, k as f64, &mut g);
                    for _ in 0..k { let x = r.bd(); gp(41, x, &mut g); }
                    let m2 = r.need_bs(2, "MLINE")?; for _ in 0..m2 { r.bd(); }
                    gp(75, 0.0, &mut g);
                }
            }
            set(o, K::g, Val::A(g));
            Spec::Style
        }
        "MLINESTYLE" => {
            let t = r.t(); set(o, K::name, Val::S(t)); let ds = r.t(); set(o, K::desc, Val::S(ds));
            set(o, K::flags, n(r.bs())); let f = r.cmc(); set(o, K::color, Val::O(f)); set(o, K::a1, n(r.bd())); set(o, K::a2, n(r.bd()));
            let cnt = r.rc() as i64; let mut els = Vec::new();
            for _ in 0..cnt {
                let off = r.bd(); let c = r.cmc(); let mut e: Obj = vec![(K::o, n(off)), (K::color, Val::O(c))];
                if v < R2018 { e.push((K::idx, n(r.bs()))); }
                els.push(Val::O(e));
            }
            set(o, K::lines, Val::A(els));
            if v >= R2018 { Spec::MlStyle(cnt) } else { Spec::None }
        }
        "WIPEOUT" => {
            // như IMAGE: khung ảnh 1×1 + đường cắt → mã nhóm DXF phẳng
            r.bl(); let ip = r.bd3(); let u = r.bd3(); let vv = r.bd3(); let sz = r.rd2(); let disp = r.bs(); r.b(); r.rc(); r.rc(); r.rc(); if v >= R2010 { r.b(); }
            let ct = r.bs(); let mut cl: Vec<[f64; 2]> = Vec::new();
            if ct == 1 { cl.push(r.rd2()); cl.push(r.rd2()); } else { let k = r.need_bl(128, "WIPEOUT")?; for _ in 0..k { cl.push(r.rd2()); } }
            let mut g: Vec<Val> = Vec::new();
            for (c, x) in [(10, ip[0]), (20, ip[1]), (11, u[0]), (21, u[1]), (12, vv[0]), (22, vv[1]), (13, sz[0]), (23, sz[1]), (70, disp as f64), (71, ct as f64), (91, cl.len() as f64)] { g.push(n(c)); g.push(n(x)); }
            for q in &cl { g.push(n(14)); g.push(n(q[0])); g.push(n(24)); g.push(n(q[1])); }
            set(o, K::g, Val::A(g));
            Spec::None
        }
        "IMAGE" => {
            r.bl(); let ip = r.bd3(); let u = r.bd3(); let vv = r.bd3(); let sz = r.rd2(); let disp = r.bs(); let con = r.b(); let br = r.rc(); let ct0 = r.rc(); let fd = r.rc(); let inv = if v >= R2010 { r.b() } else { 0 };
            let ct = r.bs(); let mut cl: Vec<[f64; 2]> = Vec::new();
            if ct == 1 { cl.push(r.rd2()); cl.push(r.rd2()); } else { let k = r.need_bl(128, "IMAGE")?; for _ in 0..k { cl.push(r.rd2()); } }
            let mut g: Vec<Val> = Vec::new();
            for (c, p) in [(10, ip), (11, u), (12, vv)] { for k in 0..3 { g.push(n(c + 10 * k)); g.push(n(p[k as usize])); } }
            for (c, x) in [(13, sz[0]), (23, sz[1]), (70, disp as f64), (280, con as f64), (281, br as f64), (282, ct0 as f64), (283, fd as f64), (290, inv as f64), (71, ct as f64), (91, cl.len() as f64)] { g.push(n(c)); g.push(n(x)); }
            for q in &cl { g.push(n(14)); g.push(n(q[0])); g.push(n(24)); g.push(n(q[1])); }
            set(o, K::g, Val::A(g));
            Spec::Style
        }
        "PDFUNDERLAY" => { // PDF gắn ngoài
            let nz = r.bd3(); let ip = r.bd3(); let rot = r.bd(); let sc = r.bd3(); let fl = r.rc(); let ct = r.rc(); let fd = r.rc(); let mut g: Vec<Val> = Vec::new();
            for (c, p) in [(210, nz), (10, ip)] { for k in 0..3 { g.push(n(c + 10 * k)); g.push(n(p[k as usize])); } }
            for (c, x) in [(41, sc[0]), (42, sc[1]), (43, sc[2]), (50, rot.to_degrees()), (280, fl as f64), (281, ct as f64), (282, fd as f64)] { g.push(n(c)); g.push(n(x)); }
            let k = r.need_bl(128, "PDFUNDERLAY")?; for _ in 0..k { let q = r.rd2(); g.push(n(11)); g.push(n(q[0])); g.push(n(21)); g.push(n(q[1])); }
            set(o, K::g, Val::A(g)); Spec::Style
        }
        "PDFDEFINITION" => { let p = r.t(); let pg = r.t(); set(o, K::name, Val::S(p)); set(o, K::tag, Val::S(pg)); Spec::None }
        "IMAGEDEF" => {
            r.bl(); let sz = r.rd2(); let p = r.t(); let ld = r.b(); let un = r.rc(); let ps = r.rd2(); set(o, K::name, Val::S(p));
            let mut g: Vec<Val> = Vec::new(); for (c, x) in [(10, sz[0]), (20, sz[1]), (11, ps[0]), (21, ps[1]), (280, ld as f64), (281, un as f64)] { g.push(n(c)); g.push(n(x)); } set(o, K::g, Val::A(g));
            Spec::None
        }
        "SORTENTSTABLE" => { let c = r.need_bl(8, "SORTENTSTABLE")? as i64; let mut a = Vec::new(); for _ in 0..c { a.push(n(r.h().1)); } set(o, K::hs, Val::A(a)); Spec::Group(c + 1) } // thứ tự vẽ (DRAWORDER)
        "RASTERVARIABLES" => { r.bl(); set(o, K::flags, n(r.bs())); Spec::None }
        "DICTIONARYVAR" => { r.rc(); let s = r.t(); set(o, K::name, Val::S(s)); Spec::None } // biến lưu theo bản vẽ (CMLEADERSTYLE…)
        "WIPEOUTVARIABLES" => { set(o, K::flags, n(r.bs())); Spec::None }
        "REGION" => {
            // DWG trước 2013: hình ACIS ngay trong đối tượng (như dwg.js REGION). Bản 1: khối [BL n][SAT mã hoá 159 − c] tới n = 0; bản 2: SAB tới "End-of-ACIS/ASM-data"
            if r.b() != 0 || v >= R2013 { return Ok(Spec::None); }
            r.b(); let ver = r.bs();
            if ver == 1 {
                let mut d: Vec<u8> = Vec::new();
                for _ in 0..100_000 { let n = r.bl() as i64; if n == 0 { break; } let n = r.need(n, 8, "REGION")? as usize; let mut b = r.bytes(n); for c in b.iter_mut() { if *c > 32 { *c = 159 - *c; } } d.extend_from_slice(&b); }
                set(o, K::data, Val::Bytes(d));
            } else if ver == 2 {
                let mut d: Vec<u8> = Vec::new(); const TAIL: [u8; 6] = [0x0d, 0x04, 0x64, 0x61, 0x74, 0x61];
                loop {
                    if r.lim != i64::MAX && r.pos + 8 > r.lim { return Err("REGION: thiếu dấu kết thúc ACIS".into()); }
                    d.push(r.rc() as u8); let l = d.len();
                    if l > 30 && d[l - 6..] == TAIL && (d[l - 7] == 0x4d || d[l - 7] == 0x53) { break; }
                    if l >= 1 << 26 { break; }
                }
                set(o, K::data, Val::Bytes(d));
            }
            Spec::None
        }
        "OLE2FRAME" => {
            // dữ liệu: khung + tệp ghép OLE (js/ole.js dịch ảnh trình bày WMF)
            let f = r.bs(); let m = if v >= R2000 { r.bs() } else { 0 }; set(o, K::flags, n(f)); set(o, K::status, n(m));
            let n = r.need_bl(8, "OLE2FRAME")? as usize; let d = r.bytes(n); set(o, K::data, Val::Bytes(d));
            Spec::None
        }
        "TOLERANCE" => {
            if v <= R14 { r.bs(); r.bd(); r.bd(); }
            set(o, K::ip, p3(r.bd3())); set(o, K::xdir, p3(r.bd3())); set(o, K::ex, p3(r.bd3()));
            let t = r.t(); set(o, K::text, Val::S(t));
            Spec::None
        }
        "VIEWPORT" => {
            set(o, K::c, p3(r.bd3())); set(o, K::w, n(r.bd())); set(o, K::ht, n(r.bd()));
            if v < R2000 { return Ok(Spec::None); }
            set(o, K::tgt, p3(r.bd3())); r.bd3();
            set(o, K::twist, n(r.bd())); set(o, K::vh, n(r.bd()));
            r.bd(); r.bd(); r.bd(); r.bd();
            set(o, K::vc, p2(r.rd2())); r.rd2(); r.rd2(); r.rd2(); r.bs();
            if v >= R2007 { r.bs(); }
            let nfrz = r.bl(); set(o, K::nfrz, n(nfrz));
            set(o, K::status, n(r.bl()));
            r.t(); r.rc(); r.b(); let own = r.b(); let u = ucs_dv(r); // UCS riêng của khung nhìn
            if own == 0 || u[..9].iter().zip([0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]).any(|(a, b)| a.1 != b) { let mut dv = vec![n(71.0), n(own as f64)]; dv.extend(u.iter().flat_map(|&(c, x)| [n(c), n(x)])); set(o, K::dv, Val::A(dv)); }
            Spec::Viewport(nfrz as i64)
        }
        "LWPOLYLINE" => {
            let fl = r.bs();
            set(o, K::closed, Val::B(fl & 512 != 0));
            if fl & 256 != 0 { set(o, K::plgen, Val::B(true)); } // PLINEGEN
            if fl & 4 != 0 { set(o, K::cw, n(r.bd())); }
            if fl & 8 != 0 { set(o, K::elev, n(r.bd())); }
            if fl & 2 != 0 { r.bd(); }
            set(o, K::ex, if fl & 1 != 0 { p3(r.bd3()) } else { Val::P3(0.0, 0.0, 1.0) });
            let np = r.bl() as i64;
            let nb = if fl & 16 != 0 { r.bl() as i64 } else { 0 };
            let ni = if v >= R2010 && fl & 1024 != 0 { r.bl() as i64 } else { 0 };
            let nw = if fl & 32 != 0 { r.bl() as i64 } else { 0 };
            r.need(np, 4, "LWPOLYLINE")?; r.need(nb, 2, "LWPOLYLINE")?; r.need(ni, 2, "LWPOLYLINE")?; r.need(nw, 4, "LWPOLYLINE")?;
            let mut pts = Vec::with_capacity(np.clamp(0, 1 << 16) as usize);
            let mut last: Option<[f64; 2]> = None;
            let mut k = 0;
            while k < np && k < 10_000_000 {
                let p = match last { Some(l) if v > R14 => { let x = r.dd(l[0]); [x, r.dd(l[1])] } _ => r.rd2() };
                pts.push(p2(p)); last = Some(p); k += 1;
            }
            set(o, K::pts, Val::A(pts));
            let mut bl = Vec::new();
            let mut k = 0;
            while k < nb && k < 10_000_000 { bl.push(n(r.bd())); k += 1; }
            set(o, K::bulge, Val::A(bl));
            let mut k = 0;
            let mut ids = Vec::new(); while k < ni && k < 10_000_000 { ids.push(n(r.bl() as f64)); k += 1; }
            if ni == np && ids.iter().any(|x| !matches!(x, Val::N(y) if *y == 0.0)) { set(o, K::vid, Val::A(ids)); } // mã đỉnh (ràng buộc hình học trỏ tới)
            let mut k = 0;
            let mut ws = Vec::new(); while k < nw && k < 10_000_000 { ws.push(n(r.bd())); ws.push(n(r.bd())); k += 1; }
            if ws.iter().any(|x| !matches!(x, Val::N(y) if *y == 0.0)) { set(o, K::w, Val::A(ws)); } // bề rộng đầu / cuối từng cạnh
            Spec::None
        }
        "HATCH" => return hatch(r, o, v, hatch_paths),
        "BLOCK_HEADER" => {
            table_common(r, o);
            let anon = r.b(); let has_att = r.b(); let xref = r.b(); let overlaid = r.b();
            set(o, K::anon, n(anon)); set(o, K::hasAtt, n(has_att)); set(o, K::xref, n(xref)); set(o, K::overlaid, n(overlaid));
            if v >= R2000 { let off = r.b(); if off != 0 && (xref != 0 || overlaid != 0) { set(o, K::flags, n(1)); } } // tham chiếu đang gỡ tạm
            let mut no = 0;
            if v >= R2004 && xref == 0 && overlaid == 0 { no = r.bl() as i64; } // tham chiếu ngoài: không có số đối tượng
            if v >= R2004 { set(o, K::nOwned, n(no as f64)); }
            set(o, K::base, p3(r.bd3()));
            let xp = r.t(); if xref != 0 || overlaid != 0 { set(o, K::xpath, Val::S(xp)); } // tệp tham chiếu ngoài
            let mut n_ins: i64 = 0;
            if v >= R2000 {
                for _ in 0..1_000_000 { if r.rc() == 0 { break; } n_ins += 1; }
                r.t();
                let np = r.bl() as i64;
                r.pos += np * 8;
                if v >= R2007 { set(o, K::bunits, n(r.bs() as f64)); } // đơn vị của khối
            }
            set(o, K::nIns, n(n_ins as f64));
            Spec::BlockHeader { n_owned: no, xref: xref != 0, overlaid: overlaid != 0, n_ins }
        }
        "DBCOLOR" => { let c = r.cmc(); set(o, K::cmc, Val::O(c)); Spec::None }
        "LAYER" => {
            table_common(r, o);
            if v <= R14 {
                set(o, K::frozen, Val::B(r.b() != 0)); set(o, K::on, Val::B(r.b() == 0)); r.b();
                set(o, K::locked, Val::B(r.b() != 0)); set(o, K::lw, n(-3)); set(o, K::plot, Val::B(true));
            } else {
                let f = r.bs();
                set(o, K::frozen, Val::B(f & 1 != 0)); set(o, K::on, Val::B(f & 2 == 0)); set(o, K::locked, Val::B(f & 8 != 0));
                set(o, K::plot, Val::B(f & 16 != 0)); set(o, K::lw, n(lw_of((f >> 5) & 31)));
            }
            let c = r.cmc(); set(o, K::color, Val::O(c));
            Spec::Layer
        }
        "LTYPE" => {
            table_common(r, o);
            let t = r.t(); set(o, K::desc, Val::S(t));
            r.bd(); r.rc();
            let cnt = r.rc();
            let mut dash = Vec::new();
            for _ in 0..cnt { dash.push(n(r.bd())); r.bs(); r.rd(); r.rd(); r.bd(); r.bd(); r.bs(); }
            set(o, K::dash, Val::A(dash));
            Spec::None
        }
        "STYLE" => { // kiểu chữ: tệp hình, dọc (thứ tự bit đối chiếu với AutoCAD 2027), cao cố định, hệ số rộng, góc nghiêng, sinh chữ, cao cuối, phông, phông lớn
            table_common(r, o);
            let shp = r.b(); let vert = r.b(); set(o, K::flags, n((shp | (vert << 2)) as f64));
            let h = r.bd(); set(o, K::ht, n(h)); let w = r.bd(); set(o, K::wf, n(w)); let ob = r.bd(); set(o, K::obl, n(ob));
            let gen = r.rc(); set(o, K::fl, n(gen as f64)); let lh = r.bd(); set(o, K::ph, n(lh)); let f = r.t(); set(o, K::src, Val::S(f)); let bf = r.t(); set(o, K::desc, Val::S(bf));
            Spec::None
        }
        "APPID" => { table_common(r, o); Spec::None }
        "UCS" => { // hệ toạ độ người dùng có tên
            table_common(r, o); let p = [r.bd3(), r.bd3(), r.bd3()]; let mut dv = Vec::new(); for (i, q) in p.iter().enumerate() { for (k, x) in q.iter().enumerate() { dv.push(((10 + i + 10 * k) as f64, *x)); } }
            if v >= R2000 { dv.push((146.0, r.bd())); dv.push((79.0, r.bs() as f64)); let k = r.bs(); for _ in 0..k.clamp(0, 6) { r.bs(); r.bd3(); } }
            set(o, K::dv, Val::A(dv.iter().flat_map(|&(c, x)| [n(c), n(if x.is_finite() { x } else { 0.0 })]).collect())); Spec::None
        }
        "VIEW" => { // khung nhìn đặt tên: K::dv = [mã DXF, giá trị, …] (thứ tự đo trên tệp của AutoCAD 2026)
            table_common(r, o); if v < R2000 { return Ok(Spec::None); }
            let (h, w) = (r.bd(), r.bd()); let c = r.rd2(); let t = r.bd3(); let d = r.bd3(); let tw = r.bd(); let (l, f, b) = (r.bd(), r.bd(), r.bd());
            let m = r.b() | r.b() << 1 | r.b() << 2 | if r.b() == 0 { 16 } else { 0 }; let rm = r.rc();
            if v >= R2007 { r.b(); r.rc(); r.bd(); r.bd(); r.cmc(); } let ps = r.b(); let uc = if r.b() != 0 { ucs_dv(r) } else { Vec::new() }; let has = !uc.is_empty();
            let dv = [(70, ps as f64), (40, h), (10, c[0]), (20, c[1]), (41, w), (11, d[0]), (21, d[1]), (31, d[2]), (12, t[0]), (22, t[1]), (32, t[2]), (42, l), (43, f), (44, b), (50, tw.to_degrees()), (71, m as f64), (281, rm as f64)];
            let mut dv: Vec<Val> = dv.iter().flat_map(|&(c, x)| [n(c as f64), n(if x.is_finite() { x } else { 0.0 })]).collect(); if has { dv.extend([n(72.0), n(1.0)]); dv.extend(uc.iter().flat_map(|&(c, x)| [n(c), n(x)])); }
            set(o, K::dv, Val::A(dv)); Spec::View(has)
        }
        "VPORT" => { // màn hình mô hình: hướng nhìn và góc xoay (lệnh PLAN); thứ tự như bộ ghi dwgw
            table_common(r, o); if v < R2000 { return Ok(Spec::None); }
            r.bd(); r.bd(); r.rd2(); r.bd3(); let d = r.bd3(); let tw = r.bd().to_degrees();
            let dv = [(16, d[0]), (26, d[1]), (36, d[2]), (51, tw)];
            set(o, K::dv, Val::A(dv.iter().flat_map(|&(c, x)| [n(c as f64), n(if x.is_finite() { x } else { 0.0 })]).collect())); Spec::None
        }
        "DIMSTYLE" => { // biến kích thước (R2000+, thứ tự như bộ ghi dwgw::dim_vars): K::dv = [mã DXF, giá trị, …]
            table_common(r, o);
            if v < R2000 { return Ok(Spec::None); }
            let mut dv: Vec<Val> = Vec::with_capacity(140);
            macro_rules! put { ($c:expr, $x:expr) => {{ dv.push(n($c as f64)); dv.push($x); }}; }
            let post = r.t(); put!(3, Val::S(post)); let apost = r.t(); put!(4, Val::S(apost));
            for c in [40, 41, 42, 43, 44, 45, 46, 47, 48] { let x = r.bd(); put!(c, n(x)); }
            if v >= R2007 { let a = r.bd(); put!(49, n(a)); let b = r.bd(); put!(50, n(b)); let f = r.bs(); put!(69, n(f as f64)); let c = r.cmc(); put!(70, n(gnum_obj(&c))); }
            for c in [71, 72, 73, 74, 75, 76] { let x = r.b(); put!(c, n(x as f64)); }
            for c in [77, 78, 79] { let x = r.bs(); put!(c, n(x as f64)); }
            if v >= R2007 { let x = r.bs(); put!(90, n(x as f64)); }
            for c in [140, 141, 142, 143, 144, 145, 146, 147, 148] { let x = r.bd(); put!(c, n(x)); }
            let x = r.b(); put!(170, n(x as f64)); let x = r.bs(); put!(171, n(x as f64));
            for c in [172, 173, 174, 175] { let x = r.b(); put!(c, n(x as f64)); }
            for c in [176, 177, 178] { let k = r.cmc(); put!(c, n(gnum_obj(&k))); }
            for c in [179, 271, 272, 273, 274, 275, 276, 277, 278, 279, 280] { let x = r.bs(); put!(c, n(x as f64)); }
            let x = r.b(); put!(281, n(x as f64)); let x = r.b(); put!(282, n(x as f64));
            for c in [283, 284, 285, 286] { let x = r.bs(); put!(c, n(x as f64)); }
            let x = r.b(); put!(288, n(x as f64)); let x = r.bs(); put!(289, n(x as f64));
            if v >= R2007 { let x = r.b(); put!(290, n(x as f64)); }
            if v >= R2010 { let x = r.b(); put!(295, n(x as f64)); r.bd(); r.t(); r.bd(); r.t(); }
            let x = r.bs(); put!(371, n(x as f64)); let x = r.bs(); put!(372, n(x as f64)); r.b();
            set(o, K::dv, Val::A(dv));
            Spec::DimSt(if v >= R2007 { 8 } else { 5 })
        }
        "GROUP" => { // nhóm: mô tả, không tên, chọn được, các đối tượng
            let d = r.t(); set(o, K::desc, Val::S(d)); let un = r.bs(); set(o, K::flags, n(un as f64)); let sel = r.bs(); set(o, K::on, n(sel as f64));
            let nh = r.bl() as i64; Spec::Group(nh.clamp(0, 10_000_000))
        }
        "BLOCK_CONTROL" => Spec::BlockControl(r.bl() as i64),
        "LTYPE_CONTROL" => Spec::Group(r.bl() as i64), // chỉ cần thứ tự các kiểu nét (MLINESTYLE trước 2018 trỏ theo số thứ tự)
        "LAYOUT" | "PLOTSETTINGS" => { // PLOTSETTINGS: thiết lập trang có tên (từ điển ACAD_PLOTSETTINGS), chỉ có phần thiết lập in
            // thiết lập in (thứ tự như CAD.Layout.sheetFromPlot): cờ, lề, gốc in, đơn vị, loại in, cửa sổ, tỉ lệ; rồi giới hạn, phạm vi
            let mut ps = [0.0f64; 23];
            let (sn, dev) = (r.t(), r.t()); ps[0] = r.bs() as f64; for k in 1..=4 { ps[k] = r.bd(); }
            set(o, K::pw, n(r.bd())); set(o, K::ph, n(r.bd()));
            let med = r.t(); let q = r.bd2(); ps[5] = q[0]; ps[6] = q[1]; ps[7] = r.bs() as f64;
            set(o, K::prot, n(r.bs()));
            ps[8] = r.bs() as f64; let a = r.bd2(); let b = r.bd2(); ps[9] = a[0]; ps[10] = a[1]; ps[11] = b[0]; ps[12] = b[1];
            let vw = if v <= R2000 { Some(r.t()) } else { None };
            ps[13] = r.bd(); ps[14] = r.bd(); let t = r.t(); set(o, K::ctb, Val::S(t)); let (sc, sf, io) = (r.bs(), r.bd(), r.bd2());
            let sh = if v >= R2004 { [r.bs(), r.bs(), r.bs()] } else { [0, 2, 300] };
            // tên thiết lập, máy in, khổ giấy, khung nhìn đặt tên; tỉ lệ chuẩn, hệ số, gốc hình, tô bóng (3 số)
            let mut pl = vec![Val::S(sn), Val::S(dev), Val::S(med)]; pl.push(match vw { Some(t) => Val::S(t), None => Val::Null });
            pl.extend([sc as f64, sf, io[0], io[1], sh[0] as f64, sh[1] as f64, sh[2] as f64].iter().map(|&x| n(if x.is_finite() { x } else { 0.0 }))); set(o, K::plt, Val::A(pl));
            if ty == "PLOTSETTINGS" { set(o, K::pset, Val::A(ps.iter().map(|&x| n(if x.is_finite() { x } else { 0.0 })).collect())); return Ok(if v >= R2004 { Spec::PlotSet } else { Spec::None }); }
            let t = r.t(); set(o, K::name, Val::S(t));
            set(o, K::tab, n(r.bs()));
            r.bs(); r.bd3(); let a = r.rd2(); let b = r.rd2(); ps[15] = a[0]; ps[16] = a[1]; ps[17] = b[0]; ps[18] = b[1];
            r.bd3(); r.bd3(); r.bd3(); r.bd(); r.bs(); let a = r.bd3(); let b = r.bd3(); ps[19] = a[0]; ps[20] = a[1]; ps[21] = b[0]; ps[22] = b[1];
            set(o, K::pset, Val::A(ps.iter().map(|&x| n(if x.is_finite() { x } else { 0.0 })).collect()));
            Spec::Layout
        }
        "XRECORD" => { // dữ liệu thô (mã nhóm + giá trị), giải mã khi cần (ghi đè layer theo khung nhìn)
            let nb = r.bl(); if nb > 0 && (nb as i64) * 8 <= r.lim - r.pos { let b = r.bytes(nb as usize); set(o, K::data, Val::Bytes(b)); }
            if nb >= 0 && v >= R2000 { let c = r.bs(); set(o, K::c, n(c as f64)); } // cờ nhân bản
            Spec::None
        }
        "DICTIONARY" | "ACDBDICTIONARYWDFLT" => { // có mục mặc định: bảng tên kiểu nét in
            let cnt = r.bl() as i64;
            if v == R14 { r.rc(); }
            if v >= R2000 { r.bs(); let hard = r.rc(); if hard != 0 { set(o, K::b, n(1.0)); } }
            let mut names = Vec::new();
            let mut k = 0;
            while k < cnt && k < 1_000_000 { names.push(Val::S(r.t())); k += 1; }
            let m = names.len();
            set(o, K::names, Val::A(names));
            Spec::Dict(m)
        }
        _ => {
            if let Some(dt) = dimt(ty) { return Ok(dim(r, o, v, ty, dt)); }
            Spec::None
        }
    })
}
fn dim(r: &mut Bits, o: &mut Obj, v: u32, ty: &str, dt: i32) -> Spec {
    if v >= R2010 { r.rc(); }
    set(o, K::ex, p3(r.bd3())); set(o, K::tm, p2(r.rd2()));
    r.bd(); let f1 = r.rc(); set(o, K::flags, n(if f1 & 1 == 0 { 128.0 } else { 0.0 })); // bit 0 tắt: chữ do người dùng đặt (mã 70 cờ 128)
    let t = r.t(); set(o, K::text, Val::S(t));
    set(o, K::trot, n(r.bd())); r.bd(); r.bd3(); r.bd();
    if v >= R2000 { r.bs(); r.bs(); r.bd(); set(o, K::meas, n(r.bd())); }
    if v >= R2007 { r.b(); r.b(); r.b(); }
    set(o, K::p12, p2(r.rd2()));
    set(o, K::dt, n(dt));
    match ty {
        "DIMENSION_ORDINATE" => { set(o, K::p10, p3(r.bd3())); set(o, K::p13, p3(r.bd3())); set(o, K::p14, p3(r.bd3())); set(o, K::oflag, n(r.rc())); }
        "DIMENSION_LINEAR" => { set(o, K::p13, p3(r.bd3())); set(o, K::p14, p3(r.bd3())); set(o, K::p10, p3(r.bd3())); set(o, K::obl, n(r.bd())); set(o, K::rot, n(r.bd())); }
        "DIMENSION_ALIGNED" => { set(o, K::p13, p3(r.bd3())); set(o, K::p14, p3(r.bd3())); set(o, K::p10, p3(r.bd3())); set(o, K::obl, n(r.bd())); }
        "DIMENSION_ANG3PT" => { set(o, K::p10, p3(r.bd3())); set(o, K::p13, p3(r.bd3())); set(o, K::p14, p3(r.bd3())); set(o, K::p15, p3(r.bd3())); }
        "DIMENSION_ANG2LN" => { set(o, K::p16, p2(r.rd2())); set(o, K::p13, p3(r.bd3())); set(o, K::p14, p3(r.bd3())); set(o, K::p15, p3(r.bd3())); set(o, K::p10, p3(r.bd3())); }
        "DIMENSION_RADIUS" => { set(o, K::p10, p3(r.bd3())); set(o, K::p15, p3(r.bd3())); set(o, K::ll, n(r.bd())); }
        "DIMENSION_DIAMETER" => { set(o, K::p15, p3(r.bd3())); set(o, K::p10, p3(r.bd3())); set(o, K::ll, n(r.bd())); }
        _ => {}
    }
    Spec::Dim
}
fn hatch(r: &mut Bits, o: &mut Obj, v: u32, paths: &mut Vec<(Obj, i64)>) -> Result<Spec, String> {
    if v >= R2004 {
        set(o, K::grad, n(r.bl())); r.bl();
        set(o, K::gang, n(r.bd())); set(o, K::gshift, n(r.bd())); set(o, K::gone, n(r.bl())); set(o, K::gtint, n(r.bd()));
        let nc = r.bl();
        let mut cols = Vec::new();
        let mut k = 0;
        while k < nc && k < 64 { r.bd(); cols.push(Val::O(r.cmc())); k += 1; }
        set(o, K::gcols, Val::A(cols));
        let t = r.t(); set(o, K::gname, Val::S(t));
    }
    set(o, K::elev, n(r.bd())); set(o, K::ex, p3(r.bd3()));
    let t = r.t(); set(o, K::pat, Val::S(t));
    let solid = r.b();
    set(o, K::solid, n(solid)); set(o, K::assoc, n(r.b()));
    let np = r.need_bl(4, "HATCH")?;
    let mut derived = false;
    let mut pi = 0;
    while pi < np && pi < 100_000 {
        let fl = r.bl();
        let mut pp: Obj = vec![(K::fl, n(fl))];
        if fl & 4 != 0 { derived = true; }
        if fl & 2 == 0 {
            let ne = r.need_bl(8, "HATCH")?;
            let mut edges = Vec::new();
            let mut e = 0;
            while e < ne && e < 1_000_000 {
                let t = r.rc();
                let mut eo: Obj = vec![(K::t, n(t))];
                match t {
                    1 => { set(&mut eo, K::a, p2(r.rd2())); set(&mut eo, K::b, p2(r.rd2())); }
                    2 => { set(&mut eo, K::c, p2(r.rd2())); set(&mut eo, K::r, n(r.bd())); set(&mut eo, K::s, n(r.bd())); set(&mut eo, K::e, n(r.bd())); set(&mut eo, K::ccw, n(r.b())); }
                    3 => {
                        set(&mut eo, K::c, p2(r.rd2())); set(&mut eo, K::m, p2(r.rd2())); set(&mut eo, K::ratio, n(r.bd()));
                        set(&mut eo, K::s, n(r.bd())); set(&mut eo, K::e, n(r.bd())); set(&mut eo, K::ccw, n(r.b()));
                    }
                    4 => {
                        set(&mut eo, K::deg, n(r.bl()));
                        let rat = r.b(); set(&mut eo, K::rat, n(rat)); set(&mut eo, K::per, n(r.b()));
                        let nk = r.need_bl(2, "HATCH")?; let nc = r.need_bl(128, "HATCH")?;
                        let mut kn = Vec::new();
                        let mut q = 0;
                        while q < nk && q < 10_000_000 { kn.push(n(r.bd())); q += 1; }
                        set(&mut eo, K::knots, Val::A(kn));
                        let mut ct = Vec::new();
                        let mut q = 0;
                        while q < nc && q < 10_000_000 {
                            let p = r.rd2();
                            if rat != 0 { let w = r.bd(); ct.push(Val::O(vec![(K::x, n(p[0])), (K::y, n(p[1])), (K::w, n(w))])); } else { ct.push(p2(p)); }
                            q += 1;
                        }
                        set(&mut eo, K::ctrl, Val::A(ct));
                        if v >= R2010 {
                            let nf = r.need_bl(128, "HATCH")?;
                            let mut fit = Vec::new();
                            if nf > 0 {
                                let mut q = 0;
                                while q < nf && q < 10_000_000 { fit.push(p2(r.rd2())); q += 1; }
                                r.rd2(); r.rd2();
                            }
                            set(&mut eo, K::fit, Val::A(fit));
                        }
                    }
                    _ => {
                        set(&mut pp, K::edges, Val::A(edges));
                        return Err(format!("HATCH: cạnh lạ {}", t));
                    }
                }
                edges.push(Val::O(eo));
                e += 1;
            }
            set(&mut pp, K::edges, Val::A(edges));
        } else {
            let hb = r.b();
            set(&mut pp, K::closed, n(r.b()));
            let nv = r.need_bl(128, "HATCH")?;
            let mut pts = Vec::new();
            let mut q = 0;
            while q < nv && q < 10_000_000 {
                let p = r.rd2();
                let b = if hb != 0 { r.bd() } else { 0.0 };
                pts.push(Val::O(vec![(K::x, n(p[0])), (K::y, n(p[1])), (K::b, n(b))]));
                q += 1;
            }
            set(&mut pp, K::pts, Val::A(pts));
        }
        let nsrc = r.bl() as i64;
        set(&mut pp, K::nsrc, n(nsrc as f64));
        paths.push((pp, nsrc));
        pi += 1;
    }
    set(o, K::style, n(r.bs())); set(o, K::ptype, n(r.bs()));
    if solid == 0 {
        set(o, K::ang, n(r.bd())); set(o, K::scale, n(r.bd())); set(o, K::dbl, n(r.b()));
        let nl = r.need_bs(10, "HATCH")? as i32;
        let mut lines = Vec::new();
        let mut k = 0;
        while k < nl && k < 10_000 {
            let a = r.bd(); let oo = r.bd2(); let d = r.bd2();
            let nd = r.need_bs(2, "HATCH")?;
            let dash: Vec<Val> = (0..nd.max(0)).map(|_| n(r.bd())).collect();
            lines.push(Val::O(vec![(K::a, n(a)), (K::o, p2(oo)), (K::d, p2(d)), (K::dash, Val::A(dash))]));
            k += 1;
        }
        set(o, K::lines, Val::A(lines));
    }
    if derived { r.bd(); }
    let ns = r.need_bl(128, "HATCH")?;
    let mut seeds = Vec::new();
    let mut k = 0;
    while k < ns && k < 100_000 { seeds.push(p2(r.rd2())); k += 1; }
    set(o, K::seeds, Val::A(seeds));
    Ok(Spec::Hatch)
}

/// Đọc một đối tượng tại vị trí off của vùng dữ liệu. Trả (handle, đối tượng) hoặc None (kiểu lạ).
#[allow(unused_assignments)]
/// Loại đối tượng theo số: tên, có phải đối tượng hình, đối tượng khối động
#[derive(Clone)]
struct Kind { ty: String, ent: bool, dynobj: bool }
/// None: không cần cho kết quả, bỏ qua ngay
fn kind(classes: &HashMap<i32, String>, tnum: i32) -> Option<Kind> {
    let ty: String = if tnum >= 500 {
        match classes.get(&tnum) { Some(c) => c.clone(), None => format!("CLASS{}", tnum) }
    } else {
        fixed(tnum)?.to_string()
    };
    let ty = if ty == "ACDBPLACEHOLDER" { "PLACEHOLDER".to_string() } else { ty };
    let ent = ENTS.contains(&ty.as_str());
    // Chỉ những gì phần ghép bản ghi (dwg.js: parse, toRec) dùng tới: đối tượng hình và vài bảng.
    // Các đối tượng khác (từ điển, XRECORD, LS*COMPONENT…) không ảnh hưởng kết quả nên bỏ qua ngay.
    let dynobj = !ent && (dynblk::wanted(&ty) || ty == "BREAKDATA");
    if !ent && !dynobj && !KEEP.contains(&ty.as_str()) { return None; }
    Some(Kind { ty, ent, dynobj })
}
/// kinds: bảng tra sẵn cho các số loại nhỏ (so tên một lần cho mỗi loại, không phải cho mỗi đối tượng)
fn read_object(u: &[u8], ver: u32, classes: &HashMap<i32, String>, kinds: &[Option<Kind>], off: i64) -> Option<(f64, Obj)> {
    let mut r = Bits::new(u, off, ver);
    let size = r.ms();
    let mut addr = r.pos;
    let mut bitsize: i64 = 0;
    if ver >= R2010 { let hs = r.umc(); addr = r.pos; bitsize = (size * 8.0 - hs) as i64; }
    let tnum = r.ot();
    let far;
    let kd: &Kind = match kinds.get(tnum as usize) { Some(k) => k.as_ref()?, None => { far = kind(classes, tnum)?; &far } };
    let (ty, ent, dynobj) = (&kd.ty, kd.ent, kd.dynobj);
    if ver >= R2000 && ver < R2010 { bitsize = r.rl() as i64; }
    let handle = r.h().1;
    // EED (chỉ đối tượng hình, BLOCK_HEADER và LAYER cần tới)
    let want_eed = ent || *ty == "PDFDEFINITION" || *ty == "BLOCK_HEADER" || *ty == "LAYER" || *ty == "DIMSTYLE" || *ty == "STYLE" || *ty == "LAYOUT" || *ty == "PLOTSETTINGS";
    let mut eed = Vec::new();
    for _ in 0..4096 {
        let cnt = r.bs();
        if cnt <= 0 { break; }
        let app = r.h().1;
        if want_eed {
            let data = r.bytes(cnt as usize);
            eed.push(Val::O(vec![(K::app, n(app)), (K::data, Val::Bytes(data))]));
        } else {
            r.pos += cnt as i64 * 8;
        }
    }
    let mut o: Obj = Vec::with_capacity(24);
    set(&mut o, K::type_, Val::L(ty.clone()));
    set(&mut o, K::handle, n(handle));
    set(&mut o, K::eed, Val::A(eed));
    set(&mut o, K::ent, Val::B(ent));
    let (mut mode, mut nreact, mut no_xdic, mut bylt, mut nolinks, mut color_fl, mut ltf, mut psf, mut matf) = (0u32, 0i32, 0u32, 0u32, 0u32, 0u32, 0u32, 0u32, 0u32);
    let mut vs = [0u32; 3];
    if ent {
        if r.b() != 0 { let cnt = if ver >= R2010 { r.bll() } else { r.rl() as f64 }; r.pos += (cnt * 8.0) as i64; }
        if ver <= R14 { bitsize = r.rl() as i64; }
        mode = r.bb(); set(&mut o, K::mode, n(mode));
        nreact = r.bl(); set(&mut o, K::nreact, n(nreact));
        if ver <= R14 { bylt = r.b(); set(&mut o, K::bylt, n(bylt)); }
        if ver >= R2004 { no_xdic = r.b(); set(&mut o, K::noXdic, n(no_xdic)); }
        if ver >= R2013 { r.b(); }
        if ver <= R2000 { nolinks = r.b(); set(&mut o, K::nolinks, n(nolinks)); }
        let (c, fl) = r.enc(); color_fl = fl; set(&mut o, K::color, Val::O(c));
        set(&mut o, K::lts, n(r.bd()));
        // kiểu nét in theo tên: 0 theo layer, 1 mặc định, 2 theo khối, 3 riêng; từ 2007 đứng sau vật liệu và bóng đổ (đo trên tệp của AutoCAD 2026)
        if ver >= R2000 { ltf = r.bb(); set(&mut o, K::ltf, n(ltf)); if ver >= R2007 { matf = r.bb(); set(&mut o, K::matf, n(matf)); r.rc(); } psf = r.bb(); set(&mut o, K::psf, n(psf)); }
        if ver >= R2010 {
            let a = r.b(); let b = r.b(); let c = r.b();
            vs = [a, b, c];
            set(&mut o, K::vs, Val::A(vec![n(a), n(b), n(c)]));
        }
        set(&mut o, K::invis, n(r.bs()));
        if ver >= R2000 { set(&mut o, K::lw, n(r.rc())); }
    } else {
        if ver <= R14 { bitsize = r.rl() as i64; }
        nreact = r.bl(); set(&mut o, K::nreact, n(nreact));
        if ver >= R2004 { no_xdic = r.b(); set(&mut o, K::noXdic, n(no_xdic)); }
        if ver >= R2013 { r.b(); }
    }
    let hpos = addr + bitsize; r.lim = hpos;
    if ver >= R2007 { r.ss = string_stream(u, hpos, ver); }
    let mut hr = HR { r: Bits::new(u, 0, ver), handle };
    hr.r.pos = hpos;
    let mut paths: Vec<(Obj, i64)> = Vec::new();
    let spec = match decode(&mut r, &mut o, ver, ty, &mut paths) {
        Ok(s) => Some(s),
        Err(e) => { set(&mut o, K::err, Val::S(Str::U(e.encode_utf16().collect()))); None } // lỗi: UTF-16 (giữ dấu tiếng Việt)
    };
    // luồng handle chung
    if ent {
        if mode == 0 { set(&mut o, K::owner, n(hr.h())); }
        let mut k = 0; while k < nreact && k < 10_000 { hr.h(); k += 1; }
        if no_xdic == 0 { let x = hr.h(); if *ty == "INSERT" || *ty == "MINSERT" || *ty == "ACAD_TABLE" || *ty == "LWPOLYLINE" { set(&mut o, K::xdic, n(x)); } } // khối động: giá trị tham số theo tham chiếu nằm ở từ điển mở rộng
        if ver <= R14 { set(&mut o, K::layerH, n(hr.h())); if bylt == 0 { set(&mut o, K::ltH, n(hr.h())); } }
        if ver <= R2000 && nolinks == 0 { hr.h(); hr.h(); }
        if ver >= R2004 && color_fl & 0x40 != 0 { set(&mut o, K::colorH, n(hr.h())); }
        if ver >= R2000 { set(&mut o, K::layerH, n(hr.h())); if ltf == 3 { set(&mut o, K::ltH, n(hr.h())); } }
        if ver >= R2007 && matf == 3 { set(&mut o, K::matH, n(hr.h())); }
        if ver >= R2000 && psf == 3 { set(&mut o, K::psH, n(hr.h())); }
        if ver >= R2010 { for f in vs { if f != 0 { hr.h(); } } }
    } else {
        set(&mut o, K::owner, n(hr.h()));
        let mut rea: Vec<Val> = Vec::new(); // tác nhân phản ứng của đối tượng khối động (ghi lại nguyên vẹn)
        let mut k = 0; while k < nreact && k < 10_000 { let x = hr.h(); if dynobj { rea.push(n(x)); } k += 1; }
        if dynobj && !rea.is_empty() { set(&mut o, K::react, Val::A(rea)); }
        if no_xdic == 0 { let x = hr.h(); if *ty == "LAYER" { set(&mut o, K::xdic, n(x)); } } // layer: ghi đè thuộc tính theo khung nhìn nằm ở từ điển mở rộng
    }
    if dynobj { if let Some(g) = dynblk::decode(&mut r, &mut || hr.h(), ty) { set(&mut o, K::g, Val::A(g)); } }
    if *ty == "MULTILEADER" || *ty == "MLEADERSTYLE" { match mlead::decode(&mut r, &mut || hr.h(), ty, ver) { Some(g) => set(&mut o, K::g, Val::A(g)), None => if ent { set(&mut o, K::err, Val::S(Str::U("MULTILEADER".encode_utf16().collect()))); } } }
    if tbl::wanted(ty) { if let Some(g) = tbl::decode(&mut r, &mut || hr.h(), ty, ver) { set(&mut o, K::g, Val::A(g)); } }
    if *ty == "MATERIAL" || *ty == "VISUALSTYLE" { if let Some(g) = mat::decode(&mut r, ty, ver) { set(&mut o, K::g, Val::A(g)); } }
    match spec {
        None | Some(Spec::None) => {}
        Some(Spec::Style) => { let h = hr.h(); set(&mut o, K::styleH, n(h)); }
        Some(Spec::Owned(no)) => {
            if ver >= R2004 { let a = hr.list(no, 10_000_000); set(&mut o, K::owned, a); }
            else { let f = hr.h(); set(&mut o, K::first, n(f)); let l = hr.h(); set(&mut o, K::last, n(l)); }
            let s = hr.h(); set(&mut o, K::seqend, n(s));
        }
        Some(Spec::Viewport(nf)) => { let a = hr.list(nf, 10_000); set(&mut o, K::frz, a); let c = hr.h(); set(&mut o, K::clip, n(c)); if ver < R2004 { hr.h(); } let u = hr.h(); if o.iter().any(|q| q.0 == K::dv) { set(&mut o, K::hs, Val::A(vec![n(u)])); } hr.h(); if ver >= R2007 { hr.h(); set(&mut o, K::vsH, n(hr.h())); } }
        Some(Spec::View(has)) => { hr.h(); if ver >= R2007 { hr.h(); hr.h(); hr.h(); } if has { let u = hr.h(); set(&mut o, K::hs, Val::A(vec![n(u)])); } } // khung nhìn đặt tên: UCS có tên rồi UCS gốc (đo trên tệp của AutoCAD 2026)
        Some(Spec::BlockHeader { n_owned, xref, overlaid, n_ins }) => {
            hr.h();
            let b = hr.h(); set(&mut o, K::blockEnt, n(b));
            if ver >= R2004 { let a = hr.list(n_owned, 10_000_000); set(&mut o, K::owned, a); }
            else if !xref && !overlaid { let f = hr.h(); set(&mut o, K::first, n(f)); let l = hr.h(); set(&mut o, K::last, n(l)); }
            let e = hr.h(); set(&mut o, K::endblk, n(e));
            if ver >= R2000 { for _ in 0..n_ins { hr.h(); } let l = hr.h(); set(&mut o, K::layout, n(l)); }
        }
        Some(Spec::Layer) => { hr.h(); if ver >= R2000 { set(&mut o, K::psH, n(hr.h())); } if ver >= R2007 { set(&mut o, K::matH, n(hr.h())); } let l = hr.h(); set(&mut o, K::ltH, n(l)); }
        Some(Spec::BlockControl(cnt)) => {
            let a = hr.list(cnt, 1_000_000); set(&mut o, K::items, a);
            let m = hr.h(); set(&mut o, K::ms, n(m)); let p = hr.h(); set(&mut o, K::ps, n(p));
        }
        Some(Spec::PlotSet) => { let a = hr.list(1, 1); set(&mut o, K::hs, a); } // khung nhìn đặt tên của vùng in
        Some(Spec::Layout) => { let a = hr.list(4, 4); set(&mut o, K::hs, a); }
        Some(Spec::Dict(m)) => { let a = hr.list(m as i64, i64::MAX); set(&mut o, K::items, a); }
        Some(Spec::Insert { has_att, n_owned }) => {
            let b = hr.h(); set(&mut o, K::blockH, n(b));
            if has_att {
                if ver >= R2004 { let a = hr.list(n_owned, 1_000_000); set(&mut o, K::owned, a); }
                else { let f = hr.h(); set(&mut o, K::first, n(f)); let l = hr.h(); set(&mut o, K::last, n(l)); }
                let s = hr.h(); set(&mut o, K::seqend, n(s));
            }
        }
        Some(Spec::Dim) => { let d = hr.h(); set(&mut o, K::dimstyleH, n(d)); let b = hr.h(); set(&mut o, K::blockH, n(b)); }
        Some(Spec::Leader) => { let a = hr.h(); set(&mut o, K::first, n(a)); let d = hr.h(); set(&mut o, K::dimstyleH, n(d)); }
        Some(Spec::MlStyle(c)) => { let a = hr.list(c, 1000); set(&mut o, K::hs, a); }
        Some(Spec::DimSt(c)) => { hr.h(); let a = hr.list(c as i64, 16); set(&mut o, K::hs, a); }
        Some(Spec::Group(c)) => { let a = hr.list(c, 10_000_000); set(&mut o, K::items, a); }
        Some(Spec::Hatch) => {
            for (pp, nsrc) in paths.iter_mut() { let a = hr.list(*nsrc, 1_000_000); pp.push((K::src, a)); }
        }
    }
    if *ty == "ACAD_TABLE" { if let Some(g) = tbl::decode(&mut r, &mut || hr.h(), ty, ver) { set(&mut o, K::g, Val::A(g)); } }
    if *ty == "HATCH" {
        let list: Vec<Val> = paths.into_iter().map(|(pp, _)| Val::O(pp)).collect();
        set(&mut o, K::paths, Val::A(list));
    }
    Some((handle, o))
}

/* ================== Băng kết quả ==================
   1 đối tượng: cặp (khoá u8, giá trị) … kết thúc bằng 255
   3 mảng: u32 số phần tử, rồi các giá trị
   6 số f64 · 8 true · 9 false · 10 null
   11 chữ ANSI: u32 độ dài + byte · 12 chữ UTF-16: u32 số ký tự, (đệm tới vị trí chẵn), ký tự
   16 chữ Latin-1 (được đánh số theo thứ tự xuất hiện) · 17 u32: chữ Latin-1 đã gặp
   13 byte: u32 độ dài + byte · 14 điểm {x,y} · 15 điểm {x,y,z}
   22 đối tượng dựng sẵn (xem ent.rs) */
pub struct Out { pub buf: Vec<u8>, types: fx::HashMap<String, u32>, strs: fx::HashMap<Vec<u16>, u32> }
impl Out {
    pub fn new(cap: usize) -> Self { Out { buf: Vec::with_capacity(cap), types: Default::default(), strs: Default::default() } }
    pub(crate) fn u8(&mut self, x: u8) { self.buf.push(x); }
    pub(crate) fn u32(&mut self, x: u32) { self.buf.extend_from_slice(&x.to_le_bytes()); }
    pub(crate) fn f64(&mut self, x: f64) { self.buf.extend_from_slice(&x.to_le_bytes()); }
    pub(crate) fn key(&mut self, k: K) { self.buf.push(k as u8); }
    /// chữ UTF-16 (thẻ 12)
    pub(crate) fn str16(&mut self, w: &[u16]) {
        self.u8(12); self.u32(w.len() as u32);
        if self.buf.len() & 1 == 1 { self.u8(0); }
        self.buf.reserve(w.len() * 2);
        for c in w { let b = c.to_le_bytes(); self.buf.push(b[0]); self.buf.push(b[1]); }
    }
    /// chữ lặp lại nhiều (tên lớp, kiểu…): lần đầu 20 + chữ, sau đó 21 + số thứ tự
    pub(crate) fn istr(&mut self, w: &[u16]) {
        if let Some(&id) = self.strs.get(w) { self.u8(21); self.u32(id); return; }
        let id = self.strs.len() as u32;
        self.strs.insert(w.to_vec(), id);
        self.u8(20); self.str16(w);
    }
    fn bytes(&mut self, tag: u8, b: &[u8]) { self.u8(tag); self.u32(b.len() as u32); self.buf.extend_from_slice(b); }
    pub(crate) fn val(&mut self, v: &Val) {
        match v {
            Val::N(x) => { self.u8(6); self.f64(*x); }
            Val::B(b) => self.u8(if *b { 8 } else { 9 }),
            Val::Null => self.u8(10),
            Val::S(Str::A(b)) => self.bytes(11, b),
            Val::S(Str::U(w)) => {
                self.u8(12); self.u32(w.len() as u32);
                if self.buf.len() & 1 == 1 { self.u8(0); }
                self.buf.reserve(w.len() * 2);
                for c in w { let b = c.to_le_bytes(); self.buf.push(b[0]); self.buf.push(b[1]); }
            }
            Val::L(s) => {
                // lần đầu: 16 + chữ (JS ghi nhớ theo thứ tự); lần sau: 17 + số thứ tự
                if let Some(&id) = self.types.get(s) { self.u8(17); self.u32(id); return; }
                let id = self.types.len() as u32;
                self.types.insert(s.clone(), id);
                let b: Vec<u8> = s.chars().map(|c| c as u32 as u8).collect();
                self.bytes(16, &b);
            }
            Val::Bytes(b) => self.bytes(13, b),
            Val::P2(x, y) => { self.u8(14); self.f64(*x); self.f64(*y); }
            Val::P3(x, y, z) => { self.u8(15); self.f64(*x); self.f64(*y); self.f64(*z); }
            Val::A(a) => { self.u8(3); self.u32(a.len() as u32); for x in a { self.val(x); } }
            Val::O(o) => self.obj(o),
        }
    }
    fn obj(&mut self, o: &Obj) {
        self.u8(1);
        for (k, v) in o { self.u8(*k as u8); self.val(v); }
        self.u8(255);
    }
}

/// Đọc cả file → băng kết quả giống CAD.DWG.parse (xem asm.rs) hoặc lỗi
pub fn parse_to(u: &[u8], ver: u32, cp: u32, conv: bool) -> Result<Vec<u8>, String> {
    let t = prof::start();
    let c = if ver == R2007 { container21(u)? } else if ver >= R2004 { container18(u)? } else { container15(u) };
    let t = prof::mark(0, t);
    let objects: &[u8] = match &c.objects { Some(o) => o, None => u };
    let handles = c.handles.as_deref().ok_or("DWG: thiếu phần dữ liệu đối tượng.")?;
    let classes = read_classes(c.classes.as_deref(), ver);
    let hmap = read_handles(handles);
    let t = prof::mark(1, t);
    let len = objects.len() as f64;
    let mut objs: Vec<(f64, Obj)> = Vec::with_capacity(hmap.len() / 2);
    let kinds: Vec<Option<Kind>> = (0..2048).map(|t| kind(&classes, t)).collect();
    for (h, off) in hmap {
        if off < 0.0 || off >= len { continue; }
        if let Some((oh, o)) = read_object(objects, ver, &classes, &kinds, off as i64) {
            if oh == h { objs.push((h, o)); }
        }
    }
    let t = prof::mark(2, t);
    let mut out = Out::new(objects.len() / 8 + 1024);
    let meas = c.tmpl.as_deref().and_then(|t| { let w = |i: usize| t.get(i + 1).map(|&h| t[i] as usize | (h as usize) << 8); if t.len() < 4 { w(0) } else { let k = w(0)?; w(2 + k) } });
    asm::assemble(objs, c.header.as_deref(), c.info.as_deref(), ver, cp, &u[0..6.min(u.len())], meas, conv, &mut out);
    prof::mark(3, t);
    Ok(out.buf)
}

/* ================== Đo thời gian (chỉ khi dịch với --features prof) ================== */
#[cfg(feature = "prof")]
pub(crate) mod prof {
    #[link(wasm_import_module = "env")]
    extern "C" { pub fn now() -> f64; }
    pub static mut T: [f64; 8] = [0.0; 8];
    pub fn mark(i: usize, t0: f64) -> f64 { unsafe { let t = now(); T[i] += t - t0; t } }
    pub fn start() -> f64 { unsafe { now() } }
    #[no_mangle]
    pub extern "C" fn prof_get(i: usize) -> f64 { unsafe { T[i] } }
}
#[cfg(not(feature = "prof"))]
pub(crate) mod prof {
    #[inline(always)] pub fn mark(_i: usize, t0: f64) -> f64 { t0 }
    #[inline(always)] pub fn start() -> f64 { 0.0 }
}

/* ================== Giao tiếp WebAssembly ================== */
static mut OUT: Vec<u8> = Vec::new();

#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    let mut v = vec![0u8; n];
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}
/// # Safety
/// p phải do `alloc(n)` trả về.
#[no_mangle]
pub unsafe extern "C" fn dealloc(p: *mut u8, n: usize) { drop(Vec::from_raw_parts(p, n, n)); }

/// Đọc file DWG đã chép vào bộ nhớ tại p. Trả 0 nếu được; 1 nếu lỗi (băng là { err }).
/// conv khác 0: dựng luôn đối tượng vẽ cho các loại đã có trong ent.rs.
/// # Safety
/// p, n phải là vùng do `alloc(n)` trả về.
#[no_mangle]
pub unsafe extern "C" fn parse(p: *const u8, n: usize, ver: u32, cp: u32, conv: u32) -> u32 {
    let u = std::slice::from_raw_parts(p, n); *std::ptr::addr_of_mut!(ACDS) = Vec::new();
    // Xin trước bộ nhớ một lần rồi trả lại cho bộ cấp phát: tránh hàng nghìn lần mở rộng bộ nhớ WebAssembly
    // (mỗi lần mở rộng tốn kém; bản vẽ lớn cần gấp ~25 lần kích thước file)
    {
        let mut v: Vec<u8> = Vec::new();
        let want = n.saturating_mul(28).min(1 << 30);
        if v.try_reserve_exact(want).is_ok() { drop(v); }
    }
    let (res, code) = match parse_to(u, ver, cp, conv != 0) {
        Ok(b) => (b, 0),
        Err(e) => {
            let mut o = Out::new(256);
            o.obj(&vec![(K::err, Val::S(Str::U(e.encode_utf16().collect())))]);
            (o.buf, 1)
        }
    };
    *std::ptr::addr_of_mut!(OUT) = res;
    code
}
/// Đọc file DXF (ASCII) đã chép vào bộ nhớ tại p. Trả 0 nếu được; 2 nếu không phải UTF-8 (JS giải mã theo bảng mã
/// rồi gọi lại với force = 1).
/// # Safety
/// p, n phải là vùng do `alloc(n)` trả về.
#[no_mangle]
pub unsafe extern "C" fn parse_dxf(p: *const u8, n: usize, force: u32, conv: u32) -> u32 {
    let mut u = std::slice::from_raw_parts(p, n);
    if u.len() >= 3 && u[0] == 0xef && u[1] == 0xbb && u[2] == 0xbf { u = &u[3..]; } // BOM: TextDecoder bỏ đi
    let t = match std::str::from_utf8(u) { Ok(t) => t, Err(_) => return 2 };
    if force == 0 && !t.is_ascii() && t.contains('\u{FFFD}') { return 2; }
    *std::ptr::addr_of_mut!(OUT) = dxf::parse_text(t, conv != 0);
    0
}
/// Ghép văn bản DXF 2018 từ băng dòng (xem dxfw.rs). Các vùng do `alloc` cấp: k (n byte), v (n số f64), s16 (sn chữ UTF-16),
/// slen (ln số u32). Kết quả (UTF-8) ở OUT; trả về độ dài.
/// # Safety
/// Con trỏ và độ dài phải đúng vùng đã cấp, căn lề theo kiểu.
#[no_mangle]
pub unsafe extern "C" fn dxf_text(kp: *const u8, vp: *const f64, n: usize, sp: *const u16, sn: usize, lp: *const u32, ln: usize, ver: u32) -> usize {
    let k = std::slice::from_raw_parts(kp, n); let v = std::slice::from_raw_parts(vp, n);
    let s16 = if sn > 0 { std::slice::from_raw_parts(sp, sn) } else { &[] }; let sl = if ln > 0 { std::slice::from_raw_parts(lp, ln) } else { &[] };
    let mut o = Vec::new(); if (15..32).contains(&ver) { dxfv::text(k, v, s16, sl, ver, &mut o) } else { dxfw::text(k, v, s16, sl, &mut o) }
    *std::ptr::addr_of_mut!(OUT) = o; (*std::ptr::addr_of!(OUT)).len()
}
/// Ghi DWG (xem dwgw.rs) từ băng ghi DXF (k, v, bảng chữ UTF-16 s16/slen; xem entw.rs) và khối tuỳ chọn o.
/// Kết quả (byte DWG) ở OUT; trả về độ dài, 0 khi tuỳ chọn hỏng.
/// # Safety
/// Con trỏ và độ dài phải đúng vùng đã cấp bằng `alloc`, căn lề theo kiểu.
#[no_mangle]
pub unsafe extern "C" fn dwg_write(kp: *const u8, vp: *const f64, n: usize, sp: *const u16, sn: usize, lp: *const u32, ln: usize, op: *const u8, on: usize) -> usize {
    let k = std::slice::from_raw_parts(kp, n); let v = std::slice::from_raw_parts(vp, n);
    let s16 = if sn > 0 { std::slice::from_raw_parts(sp, sn) } else { &[] }; let sl = if ln > 0 { std::slice::from_raw_parts(lp, ln) } else { &[] };
    let ob = std::slice::from_raw_parts(op, on);
    let Some(o) = dwgw::opts_from(ob) else { *std::ptr::addr_of_mut!(OUT) = Vec::new(); return 0 };
    let lines = dwgw::tape(k, v, s16, sl);
    *std::ptr::addr_of_mut!(OUT) = dwgw::write(lines, &o); (*std::ptr::addr_of!(OUT)).len()
}
#[no_mangle]
/// # Safety
/// Chữ UTF-8 dài n ở p (do `alloc` cấp); kết quả UTF-8 ở `out_ptr`, `out_len`. k: 0 sửa, dàn bảng; 1 tính trường; 2 sửa kiểu bảng
pub unsafe extern "C" fn table(p: *const u8, n: usize, k: u32) -> usize { let s = String::from_utf8_lossy(std::slice::from_raw_parts(p, n)); let o = match k { 0 => tbe::run(&s), 1 => fle::run(&s), _ => tbs::run(&s) }; *std::ptr::addr_of_mut!(OUT) = o.into_bytes(); out_len() }
#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 { unsafe { (*std::ptr::addr_of!(OUT)).as_ptr() } }
#[no_mangle]
pub extern "C" fn out_len() -> usize { unsafe { (*std::ptr::addr_of!(OUT)).len() } }
#[no_mangle]
pub extern "C" fn out_free() { unsafe { *std::ptr::addr_of_mut!(OUT) = Vec::new(); } }
/// Tên các khoá (cách nhau dấu phẩy) để JS dựng đối tượng
#[no_mangle]
pub extern "C" fn keys_ptr() -> *const u8 { keys::NAMES_JOINED.as_ptr() }
#[no_mangle]
pub extern "C" fn keys_len() -> usize { keys::NAMES_JOINED.len() }

/// Cờ kiểu đường đôi: DWG và DXF đổi chỗ các bit 1↔2, 32↔64, 512↔1024 (đã đối chiếu với AutoCAD); hai chiều như nhau
pub fn ml_flags(f: i64) -> i64 {
    (f & !(3 | 96 | 1536)) | ((f & 1) << 1) | ((f & 2) >> 1) | ((f & 32) << 1) | ((f & 64) >> 1) | ((f & 512) << 1) | ((f & 1024) >> 1)
}
