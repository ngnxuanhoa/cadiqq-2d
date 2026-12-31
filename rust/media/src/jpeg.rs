//! Giải nén JPEG (tuần tự và luỹ tiến, 8 bit). Trả về các thành phần nguyên gốc, chưa đổi hệ màu.

pub struct Img { pub w: usize, pub h: usize, pub n: usize, pub px: Vec<u8>, /** cờ đổi màu của Adobe */ pub adobe: Option<u8>, /** mã số thành phần, để nhận RGB */ pub ids: [u8; 4], pub jfif: bool }

#[derive(Clone)]
struct Huff { fast: Vec<u16>, max: [i32; 18], delta: [i32; 17], val: Vec<u8> }
impl Huff {
    fn new(count: &[u8], val: &[u8]) -> Huff {
        let mut h = Huff { fast: vec![0; 512], max: [0; 18], delta: [0; 17], val: val.to_vec() };
        let (mut code, mut k) = (0i32, 0i32);
        for l in 1..=16usize {
            h.delta[l] = k - code;
            for _ in 0..count[l - 1] {
                if l <= 9 { let a = (code as usize) << (9 - l); for q in a..(a + (1 << (9 - l))).min(512) { h.fast[q] = (k as u16) << 4 | l as u16; } }
                code += 1; k += 1;
            }
            h.max[l] = code << (16 - l); code <<= 1;
        }
        h.max[17] = i32::MAX; h
    }
}
struct In<'a> { d: &'a [u8], i: usize, v: u64, n: u32, stop: bool }
impl In<'_> {
    fn fill(&mut self) {
        while self.n <= 48 {
            let mut b = 0u8;
            if !self.stop {
                match self.d.get(self.i) {
                    None => self.stop = true,
                    Some(0xff) => { if self.d.get(self.i + 1) == Some(&0) { b = 0xff; self.i += 2; } else if self.d.get(self.i + 1) == Some(&0xff) { self.i += 1; continue; } else { self.stop = true; } }
                    Some(&x) => { b = x; self.i += 1; }
                }
            }
            self.v = self.v << 8 | b as u64; self.n += 8;
        }
    }
    #[inline] fn bits(&mut self, k: u32) -> i32 { if k == 0 { return 0; } if self.n < k { self.fill(); } self.n -= k; ((self.v >> self.n) & ((1u64 << k) - 1)) as i32 }
    #[inline] fn ext(&mut self, k: u32) -> i32 { if k == 0 { return 0; } let v = self.bits(k); if v < 1 << (k - 1) { v - (1 << k) + 1 } else { v } }
    #[inline] fn sym(&mut self, h: &Huff) -> u8 {
        if self.n < 16 { self.fill(); }
        let c = ((self.v >> (self.n - 16)) & 0xffff) as i32;
        let f = h.fast[(c >> 7) as usize];
        if f != 0 { self.n -= (f & 15) as u32; return h.val.get((f >> 4) as usize).copied().unwrap_or(0); }
        let mut l = 10; while l < 17 && c >= h.max[l] { l += 1; }
        if l > 16 { self.n -= 16; self.stop = true; return 0; }
        self.n -= l as u32; h.val.get(((c >> (16 - l)) + h.delta[l]) as usize).copied().unwrap_or(0)
    }
    fn reset(&mut self) { self.v = 0; self.n = 0; self.stop = false; }
}
const ZZ: [u8; 64] = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];

#[inline]
fn one(s: [i32; 8]) -> ([i32; 4], [i32; 4]) {
    const fn f(x: f64) -> i32 { (x * 4096.0 + if x > 0.0 { 0.5 } else { -0.5 }) as i32 }
    let m = |a: i32, b: i32| a.wrapping_mul(b);
    let p1 = m(s[2] + s[6], f(0.5411961)); let (t2, t3) = (p1 + m(s[6], f(-1.847759065)), p1 + m(s[2], f(0.765366865)));
    let (t0, t1) = (m(s[0] + s[4], 4096), m(s[0] - s[4], 4096));
    let x = [t0 + t3, t1 + t2, t1 - t2, t0 - t3];
    let (t0, t1, t2, t3) = (s[7], s[5], s[3], s[1]);
    let (p3, p4, p1, p2) = (t0 + t2, t1 + t3, t0 + t3, t1 + t2);
    let p5 = m(p3 + p4, f(1.175875602));
    let (p1, p2, p3, p4) = (p5 + m(p1, f(-0.899976223)), p5 + m(p2, f(-2.562915447)), m(p3, f(-1.961570560)), m(p4, f(-0.390180644)));
    (x, [m(t3, f(1.501321110)) + p1 + p4, m(t2, f(3.072711026)) + p2 + p3, m(t1, f(2.053119869)) + p2 + p4, m(t0, f(0.298631336)) + p1 + p3])
}
fn idct(c: &[i16], q: &[u16; 64], out: &mut [u8], at: usize, stride: usize) {
    let mut v = [0i32; 64];
    let g = |i: usize| c[i] as i32 * q[i] as i32;
    for i in 0..8 {
        if (1..8).all(|k| c[i + 8 * k] == 0) { let d = g(i) * 4; for k in 0..8 { v[i + 8 * k] = d; } continue; }
        let (x, t) = one([g(i), g(i + 8), g(i + 16), g(i + 24), g(i + 32), g(i + 40), g(i + 48), g(i + 56)]);
        for k in 0..4 { let a = x[k].wrapping_add(512); v[i + 8 * k] = a.wrapping_add(t[k]) >> 10; v[i + 8 * (7 - k)] = a.wrapping_sub(t[k]) >> 10; }
    }
    for j in 0..8 {
        let r: [i32; 8] = v[j * 8..j * 8 + 8].try_into().unwrap();
        let (x, t) = one(r); let o = &mut out[at + j * stride..at + j * stride + 8];
        for k in 0..4 { let a = x[k].wrapping_add(65536 + (128 << 17)); o[k] = (a.wrapping_add(t[k]) >> 17).clamp(0, 255) as u8; o[7 - k] = (a.wrapping_sub(t[k]) >> 17).clamp(0, 255) as u8; }
    }
}

#[derive(Default)]
struct Comp { id: u8, h: usize, v: usize, tq: usize, bw: usize, bh: usize, /** số khối thật (quét riêng) */ cw: usize, ch: usize, px: Vec<u8>, co: Vec<i16>, dc: i32, td: usize, ta: usize }

/// Bảng dùng chung (TIFF để riêng bảng ở thẻ JPEGTables)
#[derive(Clone)]
pub struct Tables { q: [[u16; 64]; 4], dc: [Option<Huff>; 4], ac: [Option<Huff>; 4] }
impl Default for Tables { fn default() -> Self { Tables { q: [[1; 64]; 4], dc: Default::default(), ac: Default::default() } } }

/// None: không phải JPEG đọc được
pub fn decode(d: &[u8], tb: &mut Tables) -> Option<Img> {
    let be = |i: usize| (*d.get(i).unwrap_or(&0) as usize) << 8 | *d.get(i + 1).unwrap_or(&0) as usize;
    let (mut w, mut h, mut prog, mut ri) = (0usize, 0usize, false, 0usize);
    let mut cs: Vec<Comp> = Vec::new(); let (mut hm, mut vm) = (1, 1);
    let (mut adobe, mut jfif, mut scans) = (None, false, 0);
    let mut i = 0;
    while i + 3 < d.len() {
        if d[i] != 0xff { i += 1; continue; }
        let m = d[i + 1];
        if m == 0xff { i += 1; continue; }
        if m == 0 || m == 1 || (0xd0..=0xd8).contains(&m) { i += 2; continue; }
        if m == 0xd9 { break; }
        let n = be(i + 2).max(2); let s = d.get(i + 4..(i + 2 + n).min(d.len())).unwrap_or(&[]); i += 2 + n;
        match m {
            0xdb => { let mut p = 0; while p < s.len() { let (k, t) = (s[p] >> 4, (s[p] & 3) as usize); p += 1; for z in ZZ { let v = if k > 0 { (*s.get(p)? as u16) << 8 | *s.get(p + 1)? as u16 } else { *s.get(p)? as u16 }; p += if k > 0 { 2 } else { 1 }; tb.q[t][z as usize] = v; } } }
            0xc4 => { let mut p = 0; while p + 17 <= s.len() { let t = s[p]; let c = &s[p + 1..p + 17]; let k: usize = c.iter().map(|&x| x as usize).sum(); let v = s.get(p + 17..p + 17 + k)?; if k > 256 { return None; } (if t & 16 > 0 { &mut tb.ac } else { &mut tb.dc })[(t & 3) as usize] = Some(Huff::new(c, v)); p += 17 + k; } }
            0xdd => ri = (*s.first()? as usize) << 8 | *s.get(1)? as usize,
            0xe0 => jfif |= s.starts_with(b"JFIF"),
            0xee => if s.starts_with(b"Adobe") && s.len() >= 12 { adobe = Some(s[11]); },
            0xc0 | 0xc1 | 0xc2 => {
                if s.len() < 6 || s[0] != 8 || !cs.is_empty() { return None; }
                prog = m == 0xc2; h = (s[1] as usize) << 8 | s[2] as usize; w = (s[3] as usize) << 8 | s[4] as usize; let n = s[5] as usize;
                if w == 0 || h == 0 || !(1..=4).contains(&n) || s.len() < 6 + n * 3 || w * h > 1 << 28 { return None; }
                for k in 0..n { let q = &s[6 + k * 3..]; let c = Comp { id: q[0], h: (q[1] >> 4) as usize, v: (q[1] & 15) as usize, tq: (q[2] & 3) as usize, ..Default::default() }; if !(1..=4).contains(&c.h) || !(1..=4).contains(&c.v) { return None; } hm = hm.max(c.h); vm = vm.max(c.v); cs.push(c); }
                let (mx, my) = ((w + 8 * hm - 1) / (8 * hm), (h + 8 * vm - 1) / (8 * vm));
                for c in &mut cs { c.bw = mx * c.h; c.bh = my * c.v; c.cw = ((w * c.h + hm - 1) / hm + 7) / 8; c.ch = ((h * c.v + vm - 1) / vm + 7) / 8; c.px = vec![0; c.bw * c.bh * 64]; if prog { c.co = vec![0; c.bw * c.bh * 64]; } }
            }
            0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf => return None, // không mất dữ liệu, mã số học
            0xda => {
                let n = *s.first()? as usize; if cs.is_empty() || n == 0 || n > 4 || s.len() < 4 + n * 2 { return None; }
                let mut ix = Vec::new();
                for k in 0..n { let j = cs.iter().position(|c| c.id == s[1 + k * 2])?; cs[j].td = (s[2 + k * 2] >> 4 & 3) as usize; cs[j].ta = (s[2 + k * 2] & 3) as usize; ix.push(j); }
                let (ss, se, ah, al) = (s[1 + n * 2] as usize, (s[2 + n * 2] as usize).min(63), s[3 + n * 2] >> 4, s[3 + n * 2] & 15);
                let mut r = In { d, i, v: 0, n: 0, stop: false }; let mut eob = 0i32;
                let (mw, mh) = if n == 1 { (cs[ix[0]].cw, cs[ix[0]].ch) } else { ((w + 8 * hm - 1) / (8 * hm), (h + 8 * vm - 1) / (8 * vm)) };
                let mut left = ri; for c in &mut cs { c.dc = 0; }
                let mut mcu = 0;
                'scan: while mcu < mw * mh {
                    let (x, y) = (mcu % mw, mcu / mw);
                    for &j in &ix {
                        let c = &mut cs[j]; let (bh, bv) = if n == 1 { (1, 1) } else { (c.h, c.v) };
                        for v in 0..bv { for u in 0..bh {
                            let (bx, by) = (x * bh + u, y * bv + v); let bi = by * c.bw + bx;
                            if prog { prog_block(&mut r, c, bi, tb, ss, se, ah, al, &mut eob)?; }
                            else {
                                let mut b = [0i16; 64]; let (hd, ha) = (tb.dc[c.td].as_ref()?, tb.ac[c.ta].as_ref()?);
                                let t = r.sym(hd) as u32; if t > 16 { return None; } c.dc = c.dc.wrapping_add(r.ext(t)); b[0] = c.dc as i16; let mut k = 1;
                                while k < 64 { let rs = r.sym(ha); let z = (rs & 15) as u32; if z == 0 { if rs != 0xf0 { break; } k += 16; continue; } k += (rs >> 4) as usize; if k > 63 { break; } b[ZZ[k] as usize] = r.ext(z) as i16; k += 1; }
                                idct(&b, &tb.q[c.tq], &mut c.px, by * 8 * c.bw * 8 + bx * 8, c.bw * 8);
                            }
                        } }
                    }
                    mcu += 1;
                    if ri > 0 { left -= 1; if left == 0 { // dấu bắt đầu lại: bỏ bit thừa, tìm FFD0…FFD7
                        left = ri; eob = 0; for c in &mut cs { c.dc = 0; } let mut p = r.i;
                        while p + 1 < d.len() && !(d[p] == 0xff && d[p + 1] != 0 && d[p + 1] != 0xff) { p += 1; }
                        r.i = p; if p + 1 < d.len() && (0xd0..=0xd7).contains(&d[p + 1]) { r.i = p + 2; r.reset(); } else { break 'scan; }
                    } } else if r.stop && r.n == 0 && r.i >= d.len() { break 'scan; }
                }
                scans += 1; i = r.i;
            }
            _ => {}
        }
    }
    if cs.is_empty() || scans == 0 { return None; }
    if prog { for c in &mut cs { for b in 0..c.bw * c.bh { idct(&c.co[b * 64..b * 64 + 64], &tb.q[c.tq], &mut c.px, b / c.bw * 64 * c.bw + b % c.bw * 8, c.bw * 8); } c.co = Vec::new(); } }
    let n = cs.len(); let mut px = vec![0u8; w * h * n];
    for (k, c) in cs.iter().enumerate() {
        let st = c.bw * 8;
        // màu lấy thưa một nửa: nội suy như bộ giải mã thông dụng; tỉ lệ khác thì lặp lại
        let (sx, sy) = (hm / c.h, vm / c.v); let (cw, chh) = ((w * c.h + hm - 1) / hm, (h * c.v + vm - 1) / vm);
        let fx = sx == 2 && hm % c.h == 0; let fy = sy == 2 && vm % c.v == 0;
        for y in 0..h {
            let y0 = y * c.v / vm; let a = &c.px[y0 * st..];
            let y1 = if fy { if y & 1 == 1 { (y0 + 1).min(chh - 1) } else { y0.saturating_sub(1) } } else { y0 }; let b = &c.px[y1 * st..];
            let o = &mut px[y * w * n..(y + 1) * w * n];
            if !fx && !fy && c.h == hm { for x in 0..w { o[x * n + k] = a[x]; } continue; }
            for x in 0..w {
                let x0 = x * c.h / hm; let v0 = 3 * a[x0] as u32 + b[x0] as u32;
                o[x * n + k] = if fx { let x1 = if x & 1 == 1 { (x0 + 1).min(cw - 1) } else { x0.saturating_sub(1) }; ((3 * v0 + 3 * a[x1] as u32 + b[x1] as u32 + 8) >> 4) as u8 } else { ((v0 + 2) >> 2) as u8 };
            }
        }
    }
    let mut ids = [0u8; 4]; for (k, c) in cs.iter().enumerate() { ids[k] = c.id; }
    Some(Img { w, h, n, px, adobe, ids, jfif })
}

#[allow(clippy::too_many_arguments)]
fn prog_block(r: &mut In, c: &mut Comp, bi: usize, tb: &Tables, ss: usize, se: usize, ah: u8, al: u8, eob: &mut i32) -> Option<()> {
    let b = c.co.get_mut(bi * 64..bi * 64 + 64)?;
    if ss == 0 {
        if ah == 0 { let t = r.sym(tb.dc[c.td].as_ref()?) as u32; if t > 16 { return None; } c.dc = c.dc.wrapping_add(r.ext(t)); b[0] = (c.dc << al) as i16; }
        else if r.bits(1) == 1 { b[0] |= 1 << al; }
        return Some(());
    }
    let ha = tb.ac[c.ta].as_ref()?;
    if ah == 0 {
        if *eob > 0 { *eob -= 1; return Some(()); }
        let mut k = ss;
        while k <= se {
            let rs = r.sym(ha); let (n, s) = ((rs >> 4) as usize, (rs & 15) as u32);
            if s == 0 { if n < 15 { *eob = (1 << n) - 1 + r.bits(n as u32); break; } k += 16; continue; }
            k += n; if k > 63 { break; } b[ZZ[k] as usize] = (r.ext(s) << al) as i16; k += 1;
        }
        return Some(());
    }
    let p1 = 1i16 << al;
    let fix = |r: &mut In, v: &mut i16| if r.bits(1) == 1 && *v & p1 == 0 { *v += if *v > 0 { p1 } else { -p1 }; };
    let mut k = ss;
    if *eob == 0 {
        while k <= se {
            let rs = r.sym(ha); let (mut n, s) = ((rs >> 4) as i32, rs & 15); let mut v = 0i16;
            if s == 0 { if n < 15 { *eob = (1 << n) + r.bits(n as u32); break; } } else { v = if r.bits(1) == 1 { p1 } else { -p1 }; }
            while k <= se {
                let q = &mut b[ZZ[k] as usize]; k += 1;
                if *q != 0 { fix(r, q); } else { if n == 0 { *q = v; break; } n -= 1; }
            }
            if r.stop && r.n == 0 { break; }
        }
    }
    if *eob > 0 { while k <= se { let q = &mut b[ZZ[k] as usize]; k += 1; if *q != 0 { fix(r, q); } } *eob -= 1; }
    Some(())
}
