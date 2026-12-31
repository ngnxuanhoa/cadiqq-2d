//! Giải nén Deflate / zlib, LZW (TIFF, PDF), PackBits. Dữ liệu hỏng: trả về phần đã giải được.

/// Bảng Huffman chuẩn tắc: tra thẳng 10 bit, mã dài hơn thì dò từng bit
struct Huff { fast: Vec<u16>, count: [u16; 16], sym: Vec<u16> }
impl Huff {
    fn new(len: &[u8]) -> Huff {
        let mut count = [0u16; 16];
        for &l in len { count[l as usize] += 1; }
        count[0] = 0;
        let mut at = [0u16; 16];
        for i in 1..16 { at[i] = at[i - 1] + count[i - 1]; }
        let mut sym = vec![0u16; len.len()];
        for (s, &l) in len.iter().enumerate() { if l > 0 { sym[at[l as usize] as usize] = s as u16; at[l as usize] += 1; } }
        let mut fast = vec![0u16; 1024];
        let (mut code, mut i) = (0usize, 0usize);
        for l in 1..=10usize {
            for _ in 0..count[l] {
                let r = (code as u32).reverse_bits() as usize >> (32 - l);
                let mut k = r;
                while k < 1024 { fast[k] = sym[i] << 4 | l as u16; k += 1 << l; }
                code += 1; i += 1;
            }
            code <<= 1;
        }
        Huff { fast, count, sym }
    }
}
struct In<'a> { d: &'a [u8], i: usize, v: u64, n: u32, over: u32 }
impl In<'_> {
    #[inline] fn need(&mut self) { while self.n <= 48 { let b = self.d.get(self.i).copied(); if b.is_none() { self.over += 1; } self.v |= (b.unwrap_or(0) as u64) << self.n; self.i += 1; self.n += 8; } }
    #[inline] fn bits(&mut self, k: u32) -> usize { if self.n < k { self.need(); } let r = self.v & ((1u64 << k) - 1); self.v >>= k; self.n -= k; r as usize }
    #[inline] fn sym(&mut self, h: &Huff) -> Option<usize> {
        if self.n < 16 { self.need(); }
        let f = h.fast[(self.v & 1023) as usize];
        if f != 0 { let l = (f & 15) as u32; self.v >>= l; self.n -= l; return Some((f >> 4) as usize); }
        let (mut code, mut first, mut idx) = (0i32, 0i32, 0i32);
        for l in 1..16 {
            code |= (self.v & 1) as i32; self.v >>= 1; self.n -= 1;
            let c = h.count[l] as i32;
            if code - c < first { return Some(h.sym[(idx + code - first) as usize] as usize); }
            idx += c; first = (first + c) << 1; code <<= 1;
        }
        None
    }
}
const LB: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LX: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DB: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DX: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

/// zlib (có 2 byte đầu) hoặc Deflate trần; max: dừng khi đủ từng ấy byte
pub fn inflate(d: &[u8], max: usize) -> Vec<u8> {
    let z = d.len() > 2 && d[0] & 15 == 8 && d[0] >> 4 < 8 && (d[0] as u32 * 256 + d[1] as u32) % 31 == 0;
    let mut r = In { d: if z { &d[2..] } else { d }, i: 0, v: 0, n: 0, over: 0 };
    let mut out: Vec<u8> = Vec::with_capacity((d.len() * 4).min(max));
    let mut fixed: Option<(Huff, Huff)> = None;
    loop {
        let last = r.bits(1); let kind = r.bits(2);
        let dynq;
        let (hl, hd) = match kind {
            0 => {
                let k = r.n & 7; r.bits(k); let len = r.bits(16); r.bits(16);
                for _ in 0..len { if r.over > 8 || out.len() >= max { return out; } let b = r.bits(8) as u8; out.push(b); }
                if last == 1 || r.over > 8 { return out; } continue;
            }
            1 => {
                let f = fixed.get_or_insert_with(|| { let mut l = [8u8; 288]; for i in 144..256 { l[i] = 9; } for i in 256..280 { l[i] = 7; } (Huff::new(&l), Huff::new(&[5u8; 30])) });
                (&f.0, &f.1)
            }
            2 => {
                let (nl, nd, nc) = (r.bits(5) + 257, r.bits(5) + 1, r.bits(4) + 4);
                let mut cl = [0u8; 19];
                for i in 0..nc { cl[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = r.bits(3) as u8; }
                let hc = Huff::new(&cl); let mut l = [0u8; 320]; let mut i = 0;
                while i < nl + nd {
                    let Some(s) = r.sym(&hc) else { return out };
                    let (v, n) = match s { 16 => (if i > 0 { l[i - 1] } else { 0 }, 3 + r.bits(2)), 17 => (0, 3 + r.bits(3)), 18 => (0, 11 + r.bits(7)), _ => (s as u8, 1) };
                    if r.over > 8 { return out; }
                    for _ in 0..n { if i < 320 { l[i] = v; i += 1; } }
                }
                dynq = (Huff::new(&l[..nl]), Huff::new(&l[nl..nl + nd]));
                (&dynq.0, &dynq.1)
            }
            _ => return out,
        };
        loop {
            let Some(s) = r.sym(hl) else { return out };
            if s < 256 { out.push(s as u8); }
            else if s == 256 { break; }
            else {
                if s > 285 { return out; }
                let n = LB[s - 257] as usize + r.bits(LX[s - 257] as u32);
                let Some(q) = r.sym(hd) else { return out }; if q > 29 { return out; }
                let dist = DB[q] as usize + r.bits(DX[q] as u32);
                if dist > out.len() { return out; }
                let a = out.len() - dist; for k in 0..n { let b = out[a + k]; out.push(b); }
            }
            if out.len() >= max { out.truncate(max); return out; }
            if r.over > 8 { return out; }
        }
        if last == 1 { return out; }
    }
}

/// LZW ghi bit cao trước. early = 1: tăng số bit sớm một mã (TIFF, mặc định của PDF)
pub fn lzw(d: &[u8], early: usize, max: usize) -> Vec<u8> {
    let mut out: Vec<u8> = Vec::with_capacity((d.len() * 3).min(max));
    let mut at = [(0u32, 0u32); 4097]; // mỗi mã: (vị trí trong kết quả, độ dài)
    let (mut acc, mut nb, mut bits, mut next) = (0u32, 0u32, 9u32, 258usize);
    let mut prev: Option<(usize, usize)> = None;
    for &b in d {
        acc = acc << 8 | b as u32; nb += 8;
        if nb < bits { continue; }
        let c = (acc >> (nb - bits) & ((1 << bits) - 1)) as usize; nb -= bits; acc &= (1 << nb) - 1;
        if c == 257 { break; }
        if c == 256 { bits = 9; next = 258; prev = None; continue; }
        let here = out.len();
        if c < 256 { out.push(c as u8); }
        else if c < next { let (a, n) = at[c]; for k in 0..n as usize { let v = out[a as usize + k]; out.push(v); } }
        else if let Some((a, n)) = prev { for k in 0..n { let v = out[a + k]; out.push(v); } let v = out[a]; out.push(v); }
        else { break; }
        if let Some((a, n)) = prev { if next < 4096 { at[next] = (a as u32, n as u32 + 1); next += 1; } }
        prev = Some((here, out.len() - here));
        if out.len() >= max { out.truncate(max); break; }
        let k = next + early; bits = if k >= 2048 { 12 } else if k >= 1024 { 11 } else if k >= 512 { 10 } else { 9 };
    }
    out
}

pub fn packbits(d: &[u8], max: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(max.min(1 << 24)); let mut i = 0;
    while i < d.len() && out.len() < max {
        let c = d[i] as usize; i += 1;
        if c < 128 { let e = (i + c + 1).min(d.len()); out.extend_from_slice(&d[i..e]); i = e; }
        else if c > 128 { let Some(&v) = d.get(i) else { break }; i += 1; out.resize(out.len() + 257 - c, v); }
    }
    out.truncate(max); out
}
