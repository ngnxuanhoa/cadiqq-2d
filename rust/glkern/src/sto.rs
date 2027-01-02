//! Kho hình học: hình của mọi đối tượng trong một danh sách, giữ sẵn giữa các lần gọi (js/doc.js, GeoStore).
//! JavaScript vẫn giữ bản gốc; nó chỉ gửi phần thay đổi, mỗi đối tượng có một số thứ tự (ô) không đổi trong suốt đời nó.
//!
//! put: các bản ghi nối tiếp  ô nhãn n (n số hình, mã như ext.rs, không có số 0 kết thúc); nhãn -1: xoá (n = 0).
//!   nhãn = 4 · số layer + 2 (mặt cắt, ẩn khi FILL tắt) + 1 (đang bị HIDEOBJECTS ẩn)
//! ext: góc quay, chỉ xét cái đang hiện (1/0), FILL đang tắt (1/0), rồi mỗi layer một số: 1 hiện, 0 ẩn. Ra: minx, miny, maxx, maxy.

use crate::ext::Acc;

const GONE: u32 = u32::MAX;
#[derive(Clone, Copy)]
struct Slot { at: u32, n: u32, tag: u32 }

#[derive(Default)]
pub struct Store { slots: Vec<Slot>, data: Vec<f64>, dead: usize }

impl Store {
    pub fn put(&mut self, inp: &[f64]) -> bool {
        let mut i = 0;
        while i < inp.len() {
            if i + 3 > inp.len() { return false; }
            let (k, tag, n) = (inp[i] as usize, if inp[i + 1] < 0.0 { GONE } else { inp[i + 1] as u32 }, inp[i + 2] as usize); i += 3;
            if n > inp.len() - i || self.data.len() + n >= u32::MAX as usize { return false; }
            let src = &inp[i..i + n]; i += n;
            if k >= self.slots.len() { if k > self.slots.len() + (1 << 24) { return false; } self.slots.resize(k + 1, Slot { at: 0, n: 0, tag: GONE }); }
            let s = &mut self.slots[k]; s.tag = tag;
            if n <= s.n as usize { let a = s.at as usize; self.data[a..a + n].copy_from_slice(src); self.dead += s.n as usize - n; s.n = n as u32; } // vừa chỗ cũ: ghi đè
            else { self.dead += s.n as usize; s.at = self.data.len() as u32; s.n = n as u32; self.data.extend_from_slice(src); }
        }
        if self.dead > 4096 && self.dead > self.data.len() / 2 { self.pack(); }
        true
    }
    pub fn clear(&mut self) { self.slots.clear(); self.data.clear(); self.dead = 0; }
    /// Dồn lại khi quá nửa là chỗ bỏ
    fn pack(&mut self) {
        let mut d = Vec::with_capacity(self.data.len() - self.dead);
        for s in &mut self.slots { let a = s.at as usize; s.at = d.len() as u32; d.extend_from_slice(&self.data[a..a + s.n as usize]); }
        self.data = d; self.dead = 0;
    }
    pub fn ext(&self, q: &[f64], out: &mut Vec<f64>) {
        if q.len() < 3 { return; } let (vis, nofill, lays) = (q[1] != 0.0, q[2] != 0.0, &q[3..]); let mut a = Acc::new(q[0]);
        for s in &self.slots {
            if s.tag == GONE || (vis && (s.tag & 1 != 0 || (nofill && s.tag & 2 != 0) || lays.get((s.tag >> 2) as usize) == Some(&0.0))) { continue; }
            if !a.feed(&self.data[s.at as usize..(s.at + s.n) as usize]) { return; } a.end();
        }
        out.extend_from_slice(&a.get());
    }
    pub fn bytes(&self) -> usize { self.data.capacity() * 8 + self.slots.capacity() * std::mem::size_of::<Slot>() }
}
