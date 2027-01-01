//! Vỏ tệp DWG 2007 (AC1021) khi ghi: nén riêng, Reed-Solomon, CRC 64 bit, bản đồ trang / phần, đầu tệp có dữ liệu kiểm.
//! Thuật toán theo đặc tả DWG của Open Design Alliance (chương 5), đã đối chiếu từng số với tệp do ODA ghi.
use std::sync::OnceLock;

/* ================== CRC 64 bit, checksum trang ================== */
/// Thứ tự lấy byte trong nhóm 1–8 byte
const ORD: [&[usize]; 9] = [&[], &[0], &[0, 1], &[0, 1, 2], &[2, 3, 0, 1], &[2, 3, 0, 1, 4], &[2, 3, 0, 1, 4, 5], &[2, 3, 0, 1, 4, 5, 6], &[6, 7, 4, 5, 2, 3, 0, 1]];
fn each(a: &[u8], mut f: impl FnMut(u8)) { for c in a.chunks(8) { for &i in ORD[c.len()] { f(c[i]); } } }
fn tabs() -> &'static [[u64; 256]; 2] {
    static T: OnceLock<[[u64; 256]; 2]> = OnceLock::new();
    T.get_or_init(|| {
        let mut t = [[0u64; 256]; 2];
        for i in 0..256u64 {
            let (mut a, mut b) = (i << 56, i);
            for _ in 0..8 { a = if a >> 63 != 0 { (a << 1) ^ 0x42f0e1eba9ea3693 } else { a << 1 }; b = if b & 1 != 0 { (b >> 1) ^ 0x95ac9329ac4bc9b5 } else { b >> 1 }; }
            t[0][i as usize] = a; t[1][i as usize] = b;
        }
        t
    })
}
/// CRC "thường" (đầu tệp)
fn crc_n(a: &[u8], mut c: u64) -> u64 { let t = &tabs()[0]; each(a, |x| c = t[((x as u64 ^ (c >> 56)) & 255) as usize] ^ (c << 8)); !c }
/// CRC "gương" (trang dữ liệu, bản đồ)
fn crc_m(a: &[u8], mut c: u64) -> u64 { let t = &tabs()[1]; each(a, |x| c = t[((c ^ x as u64) & 255) as usize] ^ (c >> 8)); c }
const MA: u64 = 0x343fd; const MC: u64 = 0x269ec3;
fn seed1(s: u64, n: usize) -> u64 { let s = s.wrapping_add(n as u64).wrapping_mul(MA).wrapping_add(MC); !(s | s.wrapping_mul(MA << 32).wrapping_add(MC << 32)) }
fn seed2(s: u64, n: usize) -> u64 { let s = s.wrapping_add(n as u64).wrapping_mul(MA).wrapping_add(MC); !s.wrapping_mul((1 << 32) + MA).wrapping_add(n as u64 + MC) }
fn page_crc(a: &[u8]) -> u64 { crc_m(a, seed1(0, a.len())) }
fn checksum(a: &[u8]) -> u32 {
    let s = (a.len() as u64).wrapping_mul(MA).wrapping_add(MC); let (mut x, mut y) = (s & 0xffff, (s >> 16) & 0xffff);
    for c in a.chunks(0x15b0) { each(c, |b| { x += b as u64; y += x; }); x %= 0xfff1; y %= 0xfff1; }
    ((y << 16) | x) as u32
}

/* ================== Bảng số giả ngẫu nhiên ================== */
struct Rnd { t: Vec<u32>, i: usize, pad: Vec<u8> }
impl Rnd {
    fn new(seed: u64) -> Rnd {
        let f = |x: u64| (x as u32).wrapping_mul(MA as u32).wrapping_add(MC as u32);
        let mut t = vec![f(seed), f(seed >> 32)]; let mut v = t[1];
        for i in 2..0x270u32 { v = ((v >> 30) ^ v).wrapping_mul(0x6c078965).wrapping_add(i); t.push(v); }
        let pad = t[..0x80].iter().flat_map(|x| x.to_le_bytes()).collect();
        Rnd { t, i: 0x80, pad }
    }
    fn next(&mut self) -> u64 { self.i += 2; if self.i >= 0x270 { self.i = 0; } self.t[self.i] as u64 | (self.t[self.i + 1] as u64) << 32 }
    /// Mã hoá số 0 (hạt giống CRC luôn bằng 0): xoá 10 bit dữ liệu
    fn zero(&mut self) -> u64 { self.next() & 0xf7df7df7_df7df7df }
    /// Đệm v tới đúng n byte
    fn fill(&self, v: &mut Vec<u8>, n: usize) { let mut k = 0; while v.len() < n { v.push(self.pad[k % self.pad.len()]); k += 1; } }
}

/* ================== Reed-Solomon ================== */
struct Rs { k: usize, p: usize, exp: [u8; 510], log: [u8; 256], gen: Vec<u8> }
impl Rs {
    fn new(k: usize, pp: u32) -> Rs {
        let mut exp = [0u8; 510]; let mut log = [0u8; 256]; let mut x = 1u32;
        for i in 0..255 { exp[i] = x as u8; exp[i + 255] = x as u8; log[x as usize] = i as u8; x <<= 1; if x & 256 != 0 { x ^= pp; } }
        let mut r = Rs { k, p: 255 - k, exp, log, gen: vec![1] };
        for q in 1..=r.p { let mut n = vec![0u8; r.gen.len() + 1]; for (i, &c) in r.gen.iter().enumerate() { n[i] ^= c; n[i + 1] ^= r.mul(c, r.exp[q]); } r.gen = n; }
        r
    }
    fn data() -> &'static Rs { static R: OnceLock<Rs> = OnceLock::new(); R.get_or_init(|| Rs::new(251, 0x11d)) }
    fn sys() -> &'static Rs { static R: OnceLock<Rs> = OnceLock::new(); R.get_or_init(|| Rs::new(239, 0x169)) }
    fn mul(&self, a: u8, b: u8) -> u8 { if a == 0 || b == 0 { 0 } else { self.exp[self.log[a as usize] as usize + self.log[b as usize] as usize] } }
    /// Byte kiểm của một khối k byte (bậc thấp đứng trước)
    fn parity(&self, d: &[u8]) -> Vec<u8> {
        let mut r = vec![0u8; self.p];
        for &x in d.iter().rev() { let f = x ^ r[0]; r.rotate_left(1); r[self.p - 1] = 0; if f != 0 { for (q, g) in r.iter_mut().zip(&self.gen[1..]) { *q ^= self.mul(f, *g); } } }
        r.reverse(); r
    }
    /// Xen kẽ: byte j của khối i nằm ở i + j·n
    fn weave(&self, mut d: Vec<u8>, rnd: &Rnd) -> Vec<u8> {
        let n = d.len().div_ceil(self.k); rnd.fill(&mut d, n * self.k); let mut o = vec![0u8; n * 255];
        for (i, b) in d.chunks(self.k).enumerate() { for (j, x) in b.iter().enumerate() { o[i + j * n] = *x; } for (j, x) in self.parity(b).iter().enumerate() { o[i + (self.k + j) * n] = *x; } }
        o
    }
    /// Không xen kẽ: dữ liệu rồi tới byte kiểm của từng khối; phần lấp khối cuối chỉ dùng để tính, không ghi ra
    fn plain(&self, mut d: Vec<u8>, rnd: &Rnd) -> Vec<u8> {
        let len = d.len(); let n = len.div_ceil(self.k); rnd.fill(&mut d, n * self.k);
        let par: Vec<u8> = d.chunks(self.k).flat_map(|b| self.parity(b)).collect(); d.truncate(len); d.extend_from_slice(&par); d
    }
}

/* ================== Nén ================== */
/// Một cụm chữ 1–32 byte: byte thứ k của cụm gốc nằm ở đâu trong tệp (suy từ bảng sao chữ của bộ giải nén)
fn order() -> &'static Vec<Vec<usize>> {
    static T: OnceLock<Vec<Vec<usize>>> = OnceLock::new();
    T.get_or_init(|| crate::lit_table().iter().enumerate().map(|(n, g)| { let mut o = vec![0; n]; for &(d, s, k, rev) in g { for q in 0..k { o[d + q] = s + if rev { k - 1 - q } else { q }; } } o }).collect())
}
fn lits(out: &mut Vec<u8>, a: &[u8]) { for c in a.chunks(32) { let b = out.len(); out.resize(b + c.len(), 0); for (x, &at) in c.iter().zip(&order()[c.len()]) { out[b + at] = *x; } } }
/// Nén một trang (≤ 0xf800 byte nên khoảng cách luôn vừa 16 bit)
pub fn compress(src: &[u8]) -> Vec<u8> {
    let n = src.len(); let mut out: Vec<u8> = Vec::with_capacity(n / 2 + 16);
    const NO: u32 = u32::MAX; let mut head = vec![NO; 1 << 14]; let mut prev = vec![NO; n];
    let hash = |p: usize| ((src[p] as u32 | (src[p + 1] as u32) << 8 | (src[p + 2] as u32) << 16).wrapping_mul(0x9e37_79b1) >> 18) as usize;
    // (độ dài, khoảng cách) tốt nhất tại p; bớt số byte của lệnh để so lợi
    let find = |p: usize, head: &[u32], prev: &[u32]| -> (usize, usize) {
        if p + 3 > n { return (0, 0); }
        let (mut best, mut off, mut c, mut left) = (0usize, 0usize, head[hash(p)], 24);
        while c != NO && left > 0 {
            let q = c as usize; let d = p - q; if d > 0xffff { break; }
            if best == 0 || (p + best < n && src[q + best] == src[p + best]) {
                let m = (n - p).min(0xffff); let mut l = 0; while l < m && src[q + l] == src[p + l] { l += 1; }
                if l >= 3 && l > best && (l >= 5 || d <= 0x2000) { best = l; off = d; }
            }
            c = prev[q]; left -= 1;
        }
        (best, off)
    };
    // lệnh đang chờ: 3 bit thấp của byte cuối nhận số chữ (1–7) đi sau
    let mut wait = false; let mut lit = 0usize; let mut i = 0usize;
    let flush = |out: &mut Vec<u8>, wait: bool, a: &[u8]| {
        let l = a.len(); if l == 0 { return; }
        if l < 8 { if wait { *out.last_mut().unwrap() |= l as u8; } else { out.extend_from_slice(&[0x20, 0, 0, l as u8]); } }
        else if l < 0x17 { out.push((l - 8) as u8); }
        else { out.push(15); let mut x = l - 0x17; if x < 0xff { out.push(x as u8); } else { out.push(0xff); x -= 0xff; loop { let v = x.min(0xffff); out.extend_from_slice(&(v as u16).to_le_bytes()); x -= v; if v != 0xffff { break; } } } }
        lits(out, a);
    };
    macro_rules! put { ($p:expr) => { if $p + 3 <= n { let h = hash($p); prev[$p] = head[h]; head[h] = $p as u32; } } }
    while i < n {
        let (mut l, mut d) = if i == 0 { (0, 0) } else { find(i, &head, &prev) };
        put!(i);
        if l == 0 { i += 1; continue; }
        if l < 32 && i + 1 < n { let (l2, d2) = find(i + 1, &head, &prev); if l2 > l + 1 { i += 1; l = l2; d = d2; put!(i); } }
        flush(&mut out, wait, &src[lit..i]); let near = lit == i; // liền sau một lệnh khác
        let o = d - 1;
        if l <= 14 && d <= 0x200 { out.push((l << 4 | (o & 15)) as u8); out.push(((o >> 4) << 3) as u8); }
        else if l <= 18 && d <= 0x2000 { out.push((0x10 | (l - 3)) as u8); out.push(o as u8); out.push(((o >> 8) << 3) as u8); }
        else if (0x13..=0x32).contains(&l) && d <= 0x1000 { let k = l - 0x13; out.push((if near { 0xf0 } else { 0 } | (k & 15)) as u8); out.push(o as u8); out.push(((k & 16) << 3 | (o >> 8) << 3) as u8); }
        else if l <= 0xff { out.push((0x20 | (l & 7)) as u8); out.extend_from_slice(&(d as u16).to_le_bytes()); out.push((l & 0xf8) as u8); }
        else { let k = l - 0x100; out.push((0x28 | (k & 7)) as u8); out.extend_from_slice(&(o as u16).to_le_bytes()); out.push((k >> 3) as u8); out.push(((k >> 11) << 3) as u8); }
        wait = true; for p in i + 1..i + l { put!(p); } i += l; lit = i;
    }
    flush(&mut out, wait, &src[lit..]);
    out
}

/* ================== Ghép tệp ================== */
/// Một phần của tệp. rs = mã hoá xen kẽ + nén (4); không thì để nguyên (1). Xếp theo thứ tự ghi vào tệp.
pub struct Part { pub name: &'static str, pub data: Vec<u8>, pub max: usize, pub rs: bool }
/// Mã băm tên phần và trường "encryption"
fn facts(name: &str) -> (u64, u64) {
    match name {
        "AcDb:FileDepList" => (0x6c4205ca, 2), "AcDb:AppInfo" => (0x3fa0043e, 0), "AcDb:Preview" => (0x40aa0473, 0), "AcDb:SummaryInfo" => (0x717a060f, 0), "AcDb:RevHistory" => (0x60a205b3, 0),
        "AcDb:AcDbObjects" => (0x674c05a9, 0), "AcDb:ObjFreeSpace" => (0x77e2061f, 0), "AcDb:Template" => (0x4a1404ce, 0), "AcDb:Handles" => (0x3f6e0450, 0), "AcDb:Classes" => (0x3f54045f, 0),
        "AcDb:AuxHeader" => (0x54f0050a, 0), "AcDb:Header" => (0x32b803d9, 0), _ => (0, 0),
    }
}
/// Thứ tự trong bản đồ phần
const MAP: [&str; 12] = ["AcDb:FileDepList", "AcDb:AppInfo", "AcDb:Preview", "AcDb:SummaryInfo", "AcDb:RevHistory", "AcDb:AcDbObjects", "AcDb:ObjFreeSpace", "AcDb:Template", "AcDb:Handles", "AcDb:Classes", "AcDb:AuxHeader", "AcDb:Header"];
fn w64(o: &mut Vec<u8>, v: u64) { o.extend_from_slice(&v.to_le_bytes()); }
fn up(n: usize, a: usize) -> usize { n.div_ceil(a) * a }
/// Trang hệ thống: trang, cỡ nén, số lần lặp, CRC nén, CRC gốc
struct Sys { page: Vec<u8>, comp: usize, rep: usize, cc: u64, cu: u64 }
fn sys_size(n: usize) -> usize { let p = (up(n, 8) * 2).div_ceil(239) * 255; if p < 0x400 { 0x400 } else { up(p, 0x20) } }
fn sys_page(d: &[u8], rnd: &Rnd) -> Sys {
    let size = sys_size(d.len()); let cu = page_crc(d); let z = compress(d); let c: &[u8] = if z.len() < d.len() { &z } else { d };
    let mut one = c.to_vec(); one.resize(up(c.len(), 8), 0); let rep = size / 255 * 239 / one.len();
    let mut page = Rs::sys().weave(one.repeat(rep), rnd); rnd.fill(&mut page, size);
    Sys { page, comp: c.len(), rep, cc: page_crc(c), cu }
}
fn mix(v: u64, by: u64) -> u64 { v.rotate_left((by & 31) as u32) }
fn bytes8(a: &[u64]) -> Vec<u8> { a.iter().flat_map(|x| x.to_le_bytes()).collect() }

/// parts → tệp; meta(địa chỉ phần) trả 0x80 byte đầu; seed: hạt giống phần đệm
pub fn build(parts: Vec<Part>, seed: u64, meta: impl Fn(&dyn Fn(&str) -> usize) -> Vec<u8>) -> Vec<u8> {
    let mut rnd = Rnd::new(seed);
    struct Pg { id: usize, off: usize, size: usize, comp: usize, ck: u32, crc: u64 }
    struct Done { name: &'static str, len: usize, max: usize, rs: bool, pages: Vec<Pg> }
    let (mut body, mut sizes, mut done) = (Vec::<u8>::new(), Vec::<usize>::new(), Vec::<Done>::new());
    let mut at: Vec<(&str, usize)> = Vec::new(); // vị trí trang đầu của phần, tính từ sau hai bản đồ trang
    let mut id = 2;
    for p in parts {
        let mut pages = Vec::new(); at.push((p.name, body.len()));
        for (k, d) in p.data.chunks(p.max).enumerate() {
            if p.rs && d.iter().all(|&x| x == 0) { continue; } // trang toàn số 0 không ghi
            let z = if p.rs { compress(d) } else { Vec::new() }; let c: &[u8] = if p.rs && z.len() < d.len() { &z } else { d };
            let mut e = c.to_vec(); e.resize(up(c.len(), 8), 0); let mut e = if p.rs { Rs::data().weave(e, &rnd) } else { Rs::data().plain(e, &rnd) }; let size = up(e.len(), 0x20); rnd.fill(&mut e, size);
            id += 1; sizes.push(size); body.extend_from_slice(&e); pages.push(Pg { id, off: k * p.max, size: d.len(), comp: c.len(), ck: checksum(d), crc: page_crc(c) });
        }
        done.push(Done { name: p.name, len: p.data.len(), max: p.max, rs: p.rs, pages });
    }
    // bản đồ phần
    let mut sm: Vec<u8> = Vec::new(); let mut count = 1u64;
    for nm in MAP { if let Some(s) = done.iter().find(|s| s.name == nm) {
        let u: Vec<u8> = nm.encode_utf16().chain([0]).flat_map(|c| c.to_le_bytes()).collect(); let (hash, enc) = facts(nm); count += 1;
        for v in [s.len as u64, s.max as u64, enc, hash, u.len() as u64, 0, if s.rs { 4 } else { 1 }, s.pages.len() as u64] { w64(&mut sm, v); } sm.extend_from_slice(&u);
        for g in &s.pages { for v in [g.off as u64, s.max as u64, g.id as u64, g.size as u64, g.comp as u64, g.ck as u64, g.crc] { w64(&mut sm, v); } }
    } }
    for v in [0, 0xf800, 0, 0, 0, 0, 4, 0] { w64(&mut sm, v); }
    let sp = sys_page(&sm, &rnd); let (sm1, sm2) = (id + 1, id + 2); let (pm1, pm2) = (id + 5, id + 6);
    // bản đồ trang: hai bản đồ trang, các trang dữ liệu, hai bản đồ phần
    let amount = sizes.len() + 4; let psize = sys_size(amount * 16);
    let mut pm = Vec::new(); { let mut e = |s: usize, i: usize| { w64(&mut pm, s as u64); w64(&mut pm, i as u64); }; e(psize, pm1); e(psize, pm2); for (k, s) in sizes.iter().enumerate() { e(*s, k + 3); } e(sp.page.len(), sm1); e(sp.page.len(), sm2); }
    let pp = sys_page(&pm, &rnd);
    let h2 = 2 * psize + body.len() + 2 * sp.page.len(); let total = 0x480 + h2 + 0x400;
    // đầu tệp: thứ tự lấy số ngẫu nhiên phải giữ đúng
    let (sm_seed, pm_seed) = (rnd.zero(), rnd.zero()); let (r1, r2, r3, seed_enc) = (rnd.next(), rnd.next(), rnd.zero(), rnd.zero());
    let mut b = [0u64; 8]; b[0] = mix(r1, r2); for (k, v) in [(1, None), (2, Some(r2)), (3, None), (4, Some(r1)), (5, None), (6, None), (7, None)] { let q = b[k - 1]; b[k] = mix(v.unwrap_or(q), q); }
    let cn = crc_n(&bytes8(&b), !r2);
    b[0] = mix(r1, r2); for (k, v) in [(1, cn), (2, r2), (3, cn), (4, r1), (5, cn), (6, r2)] { b[k] = mix(v, b[k - 1]); } b[7] = mix(b[6], b[6]);
    let cm = crc_m(&bytes8(&b), !r1);
    let n = |x: usize| x as u64;
    let mut fh = bytes8(&[0x70, n(total), pp.cc, n(pp.rep), pm_seed, n(psize), n(pm2), 0, n(pm1), n(h2), n(pp.comp), n(pm.len()), n(amount), n(pm2), 0x20, 0x40, pp.cu, 0xf800, 4, 1, count, sp.cu, n(sp.comp), n(sm2), n(sm1), n(sm.len()), sp.cc, n(sp.rep), sm_seed, 0x60100, 0, seed_enc, seed, 0]);
    let c = crc_n(&fh, seed2(0, 0x110)); fh[0x108..].copy_from_slice(&c.to_le_bytes());
    let z = compress(&fh); let (d, len) = if z.len() < fh.len() { let l = z.len() as i64; (z, l) } else { let l = -(fh.len() as i64); (fh, l) };
    let key = rnd.next(); let sq = bytes8(&[key, mix(key, key)]);
    let mut one = bytes8(&[crc_n(&sq, seed1(0, 16)), key, crc_n(&d, seed2(0, d.len())), len as u32 as u64]); one.extend_from_slice(&d); let m = up(one.len(), 8); rnd.fill(&mut one, m);
    let mut hp = Rs::sys().weave(one.repeat(717 / one.len()).into_iter().chain(rnd.pad.iter().copied()).take(717).collect(), &rnd); rnd.fill(&mut hp, 0x3d8); for v in [cn, cm, r1, r2, r3] { w64(&mut hp, v); }
    let base = 0x480 + 2 * psize; let mut o = meta(&|nm| at.iter().find(|x| x.0 == nm).map_or(0, |x| base + x.1)); o.resize(0x80, 0);
    for p in [&hp, &pp.page, &pp.page, &body, &sp.page, &sp.page, &hp] { o.extend_from_slice(p); }
    o
}
