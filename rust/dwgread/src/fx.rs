//! Bảng băm nhanh (phép băm kiểu FxHash): khoá là handle hoặc chữ ngắn lấy từ tệp đang đọc.
//! Bảng băm mặc định của Rust (SipHash) chậm hơn nhiều lần với khoá ngắn.
use std::hash::{BuildHasherDefault, Hasher};

#[derive(Default, Clone, Copy)]
pub struct Fx(u64);
impl Fx {
    #[inline(always)]
    fn add(&mut self, x: u64) { self.0 = (self.0.rotate_left(5) ^ x).wrapping_mul(0x517c_c1b7_2722_0a95); }
}
impl Hasher for Fx {
    #[inline]
    fn write(&mut self, b: &[u8]) {
        let mut c = b.chunks_exact(8);
        for w in &mut c { self.add(u64::from_le_bytes([w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7]])); }
        let mut t = 0u64; for &x in c.remainder() { t = t << 8 | x as u64; }
        self.add(t);
    }
    #[inline] fn write_u8(&mut self, x: u8) { self.add(x as u64); }
    #[inline] fn write_u16(&mut self, x: u16) { self.add(x as u64); }
    #[inline] fn write_u32(&mut self, x: u32) { self.add(x as u64); }
    #[inline] fn write_u64(&mut self, x: u64) { self.add(x); }
    #[inline] fn write_usize(&mut self, x: usize) { self.add(x as u64); }
    // khoá handle là bit của số thực: phần thấp toàn 0, nên trộn bit cao xuống (bảng băm lấy chỗ theo bit thấp)
    #[inline] fn finish(&self) -> u64 { let h = self.0; (h ^ (h >> 32)).wrapping_mul(0x9e37_79b9_7f4a_7c15).rotate_left(29) }
}
pub type HashMap<K, V> = std::collections::HashMap<K, V, BuildHasherDefault<Fx>>;
pub type HashSet<K> = std::collections::HashSet<K, BuildHasherDefault<Fx>>;
