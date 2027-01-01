//! Mật mã cho PDF có mã hoá: AES-128/256 CBC, SHA-256/384/512, băm mật khẩu của PDF 2.0 (ISO 32000-2, thuật toán 2.B).
fn x2(b: u8) -> u8 { (b << 1) ^ if b & 128 != 0 { 27 } else { 0 } }
fn boxes() -> ([u8; 256], [u8; 256]) { let mut sb = [0u8; 256]; let mut inv = [0u8; 256]; let (mut p, mut q) = (1u8, 1u8); loop { p ^= x2(p); q ^= q << 1; q ^= q << 2; q ^= q << 4; if q & 128 != 0 { q ^= 9; } sb[p as usize] = q ^ q.rotate_left(1) ^ q.rotate_left(2) ^ q.rotate_left(3) ^ q.rotate_left(4) ^ 0x63; if p == 1 { break; } } sb[0] = 0x63; for i in 0..256 { inv[sb[i] as usize] = i as u8; } (sb, inv) }
/// Khoá vòng cho khoá 16 hoặc 32 byte
fn keys(k: &[u8], sb: &[u8; 256]) -> Vec<[u8; 16]> {
    let n = k.len() / 4; let tot = (n + 7) * 4; let mut w: Vec<[u8; 4]> = k.chunks_exact(4).map(|c| [c[0], c[1], c[2], c[3]]).collect(); let mut rc = 1u8; let s = |t: [u8; 4]| t.map(|b| sb[b as usize]);
    for i in n..tot { let mut t = w[i - 1]; if i % n == 0 { t = s([t[1], t[2], t[3], t[0]]); t[0] ^= rc; rc = x2(rc); } else if n > 6 && i % n == 4 { t = s(t); } for j in 0..4 { t[j] ^= w[i - n][j]; } w.push(t); }
    w.chunks_exact(4).map(|c| std::array::from_fn(|i| c[i / 4][i % 4])).collect()
}
/// Giải mã CBC, không bỏ phần đệm
pub fn aes_dec(k: &[u8], iv: &[u8], d: &[u8]) -> Vec<u8> {
    if k.len() != 16 && k.len() != 32 || iv.len() < 16 { return Vec::new(); } let (sb, inv) = boxes(); let w = keys(k, &sb); let nr = w.len() - 1; let mul = |mut a: u8, mut b: u8| { let mut r = 0; while b > 0 { if b & 1 != 0 { r ^= a; } a = x2(a); b >>= 1; } r };
    let mt: [[u8; 256]; 4] = [14, 11, 13, 9].map(|k| std::array::from_fn(|i| mul(i as u8, k))); let mut o = Vec::with_capacity(d.len()); let mut pv = &iv[..16];
    for c in d.chunks_exact(16) {
        let mut s: [u8; 16] = std::array::from_fn(|i| c[i] ^ w[nr][i]);
        for r in (0..nr).rev() {
            let t = s; for i in 0..4 { for j in 0..4 { s[(j + i) % 4 * 4 + i] = inv[t[j * 4 + i] as usize]; } } for i in 0..16 { s[i] ^= w[r][i]; }
            if r > 0 { for j in 0..4 { let q = [s[j * 4], s[j * 4 + 1], s[j * 4 + 2], s[j * 4 + 3]]; for i in 0..4 { s[j * 4 + i] = mt[0][q[i] as usize] ^ mt[1][q[(i + 1) % 4] as usize] ^ mt[2][q[(i + 2) % 4] as usize] ^ mt[3][q[(i + 3) % 4] as usize]; } } }
        }
        for i in 0..16 { o.push(s[i] ^ pv[i]); } pv = c;
    }
    o
}
/// Dữ liệu PDF: 16 byte đầu là véctơ khởi đầu, cuối có phần đệm
pub fn aes_cbc(k: &[u8], d: &[u8]) -> Vec<u8> { if d.len() < 32 { return Vec::new(); } let mut o = aes_dec(k, &d[..16], &d[16..]); let p = *o.last().unwrap_or(&0) as usize; if (1..=16).contains(&p) && p <= o.len() { o.truncate(o.len() - p); } o }
/// Mã hoá CBC khoá 16 byte, không đệm
fn aes_enc(w: &[[u8; 16]], sb: &[u8; 256], iv: &[u8], d: &mut [u8]) {
    let mut pv: [u8; 16] = iv[..16].try_into().unwrap_or([0; 16]); let nr = w.len() - 1;
    for c in d.chunks_exact_mut(16) {
        let mut s: [u8; 16] = std::array::from_fn(|i| c[i] ^ pv[i] ^ w[0][i]);
        for r in 1..=nr { let t: [u8; 16] = std::array::from_fn(|i| sb[s[(i + i % 4 * 4) % 16] as usize]); s = if r < nr { std::array::from_fn(|i| { let (b, j) = (i / 4 * 4, i % 4); let g = |k: usize| t[b + (j + k) % 4]; x2(g(0)) ^ x2(g(1)) ^ g(1) ^ g(2) ^ g(3) }) } else { t }; for i in 0..16 { s[i] ^= w[r][i]; } }
        c.copy_from_slice(&s); pv = s;
    }
}

/// Phần lẻ của căn bậc k (2, 3) của số nguyên tố p, 64 bit
fn frac(p: u64, k: u32) -> u64 {
    // tìm r lớn nhất có r^k ≤ p·2^(64k); nhân số lớn bằng các chữ số 32 bit
    let pow = |r: u128| -> [u64; 8] { let d = [(r & 0xffff_ffff) as u64, (r >> 32 & 0xffff_ffff) as u64, (r >> 64) as u64]; let mut a = [1u64, 0, 0, 0, 0, 0, 0, 0]; for _ in 0..k { let mut o = [0u64; 8]; for i in 0..8 { let mut c = 0u64; for j in 0..3 { if i + j < 8 { let t = o[i + j] + a[i] * d[j] + c; o[i + j] = t & 0xffff_ffff; c = t >> 32; } } if i + 3 < 8 { o[i + 3] += c; } } a = o; } a };
    let top = 2 * k as usize; let le = |a: &[u64; 8]| { let hi = a[top]; hi < p || hi == p && a[..top].iter().all(|v| *v == 0) }; let mut r = 0u128; for b in (0..70).rev() { let t = r | 1u128 << b; if le(&pow(t)) { r = t; } } r as u64
}
fn primes() -> Vec<u64> { let mut v: Vec<u64> = vec![]; let mut n = 2; while v.len() < 80 { if v.iter().all(|p| n % p != 0) { v.push(n); } n += 1; } v }
/// Hằng số của SHA-2: K (80 số 64 bit; nửa cao của 64 số đầu dùng cho SHA-256), H của 512, H của 384
pub struct Sha { k: Vec<u64>, h5: [u64; 8], h3: [u64; 8] }
impl Sha {
    pub fn new() -> Sha { let p = primes(); Sha { k: p.iter().map(|p| frac(*p, 3)).collect(), h5: std::array::from_fn(|i| frac(p[i], 2)), h3: std::array::from_fn(|i| frac(p[i + 8], 2)) } }
    pub fn s256(&self, d: &[u8]) -> Vec<u8> {
        let mut m = d.to_vec(); m.push(128); while m.len() % 64 != 56 { m.push(0); } m.extend_from_slice(&(d.len() as u64 * 8).to_be_bytes()); let mut h: [u32; 8] = self.h5.map(|v| (v >> 32) as u32);
        for c in m.chunks_exact(64) { let mut w = [0u32; 64]; for i in 0..16 { w[i] = u32::from_be_bytes([c[i * 4], c[i * 4 + 1], c[i * 4 + 2], c[i * 4 + 3]]); } for i in 16..64 { let (a, b) = (w[i - 15], w[i - 2]); w[i] = w[i - 16].wrapping_add(a.rotate_right(7) ^ a.rotate_right(18) ^ a >> 3).wrapping_add(w[i - 7]).wrapping_add(b.rotate_right(17) ^ b.rotate_right(19) ^ b >> 10); }
            let mut s = h; for i in 0..64 { let (a, e) = (s[0], s[4]); let t = s[7].wrapping_add(e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25)).wrapping_add(e & s[5] ^ !e & s[6]).wrapping_add((self.k[i] >> 32) as u32).wrapping_add(w[i]); let u = (a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22)).wrapping_add(a & s[1] ^ a & s[2] ^ s[1] & s[2]); s = [t.wrapping_add(u), a, s[1], s[2], s[3].wrapping_add(t), e, s[5], s[6]]; } for i in 0..8 { h[i] = h[i].wrapping_add(s[i]); } }
        h.iter().flat_map(|v| v.to_be_bytes()).collect()
    }
    /// n: 64 (SHA-512) hoặc 48 (SHA-384)
    pub fn s512(&self, d: &[u8], n: usize) -> Vec<u8> {
        let mut m = d.to_vec(); m.push(128); while m.len() % 128 != 112 { m.push(0); } m.extend_from_slice(&(d.len() as u128 * 8).to_be_bytes()); let mut h = if n == 48 { self.h3 } else { self.h5 };
        for c in m.chunks_exact(128) { let mut w = [0u64; 80]; for i in 0..16 { w[i] = c[i * 8..i * 8 + 8].iter().fold(0, |a, b| a << 8 | *b as u64); } for i in 16..80 { let (a, b) = (w[i - 15], w[i - 2]); w[i] = w[i - 16].wrapping_add(a.rotate_right(1) ^ a.rotate_right(8) ^ a >> 7).wrapping_add(w[i - 7]).wrapping_add(b.rotate_right(19) ^ b.rotate_right(61) ^ b >> 6); }
            let mut s = h; for i in 0..80 { let (a, e) = (s[0], s[4]); let t = s[7].wrapping_add(e.rotate_right(14) ^ e.rotate_right(18) ^ e.rotate_right(41)).wrapping_add(e & s[5] ^ !e & s[6]).wrapping_add(self.k[i]).wrapping_add(w[i]); let u = (a.rotate_right(28) ^ a.rotate_right(34) ^ a.rotate_right(39)).wrapping_add(a & s[1] ^ a & s[2] ^ s[1] & s[2]); s = [t.wrapping_add(u), a, s[1], s[2], s[3].wrapping_add(t), e, s[5], s[6]]; } for i in 0..8 { h[i] = h[i].wrapping_add(s[i]); } }
        h.iter().flat_map(|v| v.to_be_bytes()).take(n).collect()
    }
    /// Băm mật khẩu: bản 5 chỉ SHA-256, bản 6 lặp ít nhất 64 vòng. u: 48 byte đầu của U khi thử mật khẩu chủ
    pub fn pdf(&self, r: i32, pw: &[u8], salt: &[u8], u: &[u8]) -> Vec<u8> {
        let mut k = self.s256(&[pw, salt, u].concat()); if r < 6 { return k; } let (sb, _) = boxes(); let mut i = 0;
        loop { let one = [pw, &k, u].concat(); let mut e = one.repeat(64); aes_enc(&keys(&k[..16], &sb), &sb, &k[16..32], &mut e); k = match e[..16].iter().map(|b| *b as u32).sum::<u32>() % 3 { 0 => self.s256(&e), 1 => self.s512(&e, 48), _ => self.s512(&e, 64) }; i += 1; if i >= 64 && *e.last().unwrap_or(&0) as i32 <= i - 32 { break; } }
        k.truncate(32); k
    }
}
