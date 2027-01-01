//! Ảnh hai màu JBIG2 (ITU-T T.88) nhúng trong PDF: vùng chung, vùng tinh chỉnh, từ điển ký hiệu, vùng chữ, vùng tông xám;
//! mã số học, Huffman (bảng chuẩn và bảng riêng) và MMR.
use crate::ccitt;
use crate::mq::{Cx, Mq};
use std::collections::HashMap;
use std::rc::Rc;

/// Ảnh hai màu, mỗi điểm một byte (1: đen)
#[derive(Clone, Default)]
pub struct Bm { pub w: usize, pub h: usize, pub d: Vec<u8> }
const LIM: usize = 300_000_000;
impl Bm {
    fn new(w: usize, h: usize, v: u8) -> Option<Bm> { if w.checked_mul(h)? > LIM { return None; } Some(Bm { w, h, d: vec![v; w * h] }) }
    #[inline]
    fn at(&self, x: i32, y: i32) -> u32 { if x < 0 || y < 0 || x as usize >= self.w || y as usize >= self.h { 0 } else { self.d[y as usize * self.w + x as usize] as u32 } }
    fn cut(&self, x0: usize, w: usize) -> Bm { let mut d = Vec::with_capacity(w * self.h); for y in 0..self.h { d.extend_from_slice(&self.d[y * self.w + x0..y * self.w + x0 + w]); } Bm { w, h: self.h, d } }
    /// Chồng s lên tại (x, y); op: 0 hoặc, 1 và, 2 khác, 3 giống, 4 thay
    fn put(&mut self, s: &Bm, x: i64, y: i64, op: u32) {
        let (x0, x1) = (0.max(-x), (s.w as i64).min(self.w as i64 - x)); if x1 <= x0 { return; }
        for r in 0.max(-y)..(s.h as i64).min(self.h as i64 - y) { let a = &s.d[r as usize * s.w + x0 as usize..r as usize * s.w + x1 as usize]; let o = (y + r) as usize * self.w + (x + x0) as usize; let b = &mut self.d[o..o + a.len()];
            match op { 0 => for (p, q) in b.iter_mut().zip(a) { *p |= q; }, 1 => for (p, q) in b.iter_mut().zip(a) { *p &= q; }, 2 => for (p, q) in b.iter_mut().zip(a) { *p ^= q; }, 3 => for (p, q) in b.iter_mut().zip(a) { *p = 1 ^ *p ^ q; }, _ => b.copy_from_slice(a) } }
    }
}

/* ---------- đọc byte, bit ---------- */
struct Rd<'a> { d: &'a [u8], p: usize, bit: u32 }
impl<'a> Rd<'a> {
    fn new(d: &'a [u8]) -> Self { Rd { d, p: 0, bit: 0 } }
    fn u(&mut self, n: usize) -> Option<u32> { let s = self.d.get(self.p..self.p.checked_add(n)?)?; self.p += n; Some(s.iter().fold(0, |a, b| a << 8 | *b as u32)) }
    fn at(&mut self, n: usize) -> Option<Vec<(i32, i32)>> { (0..n).map(|_| Some((self.u(1)? as u8 as i8 as i32, self.u(1)? as u8 as i8 as i32))).collect() }
    fn rest(&self) -> &'a [u8] { self.d.get(self.p..).unwrap_or(&[]) }
    fn b(&mut self) -> Option<u32> { let v = *self.d.get(self.p)? as u32 >> (7 - self.bit) & 1; self.bit += 1; if self.bit == 8 { self.bit = 0; self.p += 1; } Some(v) }
    fn bits(&mut self, n: u32) -> Option<u32> { let mut v = 0; for _ in 0..n { v = v << 1 | self.b()?; } Some(v) }
    fn align(&mut self) { if self.bit > 0 { self.bit = 0; self.p += 1; } }
}

/* ---------- Huffman ---------- */
/// Dòng: độ dài mã, số bit thêm, trị đầu, kiểu (0 thường, 1 phía dưới, 2 hết dãy)
struct Hl { n: u32, r: u32, v: i32, k: u8, c: u32 }
pub struct Huff(Vec<Hl>);
impl Huff {
    fn new(l: Vec<(u32, u32, i32, u8)>) -> Huff { let mut l: Vec<Hl> = l.into_iter().map(|q| Hl { n: q.0, r: q.1, v: q.2, k: q.3, c: 0 }).collect(); let m = l.iter().map(|q| q.n).max().unwrap_or(0); let mut c = 0u32; for n in 1..=m { c <<= 1; for q in l.iter_mut().filter(|q| q.n == n) { q.c = c; c = c.wrapping_add(1); } } l.retain(|q| q.n > 0); l.sort_by_key(|q| q.n); Huff(l) }
    /// Some(None): hết dãy (OOB)
    fn get(&self, r: &mut Rd) -> Option<Option<i32>> { let (mut c, mut n) = (0, 0); for q in &self.0 { while n < q.n { c = c << 1 | r.b()?; n += 1; } if c == q.c { return Some(match q.k { 2 => None, 1 => Some(q.v.wrapping_sub(r.bits(q.r)? as i32)), _ => Some(q.v.wrapping_add(r.bits(q.r)? as i32)) }); } } None }
    fn std(k: usize) -> Huff {
        const T: [(&[(u32, u32, i32)], (u32, i32), (u32, i32), u32); 15] = [ // dòng; phía dưới (độ dài, trị); phía trên; mã hết dãy
            (&[(1, 4, 0), (2, 8, 16), (3, 16, 272)], (0, 0), (3, 65808), 0), (&[(1, 0, 0), (2, 0, 1), (3, 0, 2), (4, 3, 3), (5, 6, 11)], (0, 0), (6, 75), 6), (&[(8, 8, -256), (1, 0, 0), (2, 0, 1), (3, 0, 2), (4, 3, 3), (5, 6, 11)], (8, -257), (7, 75), 6),
            (&[(1, 0, 1), (2, 0, 2), (3, 0, 3), (4, 3, 4), (5, 6, 12)], (0, 0), (5, 76), 0), (&[(7, 8, -255), (1, 0, 1), (2, 0, 2), (3, 0, 3), (4, 3, 4), (5, 6, 12)], (7, -256), (6, 76), 0),
            (&[(5, 10, -2048), (4, 9, -1024), (4, 8, -512), (4, 7, -256), (5, 6, -128), (5, 5, -64), (4, 5, -32), (2, 7, 0), (3, 7, 128), (3, 8, 256), (4, 9, 512), (4, 10, 1024)], (6, -2049), (6, 2048), 0),
            (&[(4, 9, -1024), (3, 8, -512), (4, 7, -256), (5, 6, -128), (5, 5, -64), (4, 5, -32), (4, 5, 0), (5, 5, 32), (5, 6, 64), (4, 7, 128), (3, 8, 256), (3, 9, 512), (3, 10, 1024)], (5, -1025), (5, 2048), 0),
            (&[(8, 3, -15), (9, 1, -7), (8, 1, -5), (9, 0, -3), (7, 0, -2), (4, 0, -1), (2, 1, 0), (5, 0, 2), (6, 0, 3), (3, 4, 4), (6, 1, 20), (4, 4, 22), (4, 5, 38), (5, 6, 70), (5, 7, 134), (6, 7, 262), (7, 8, 390), (6, 10, 646)], (9, -16), (9, 1670), 2),
            (&[(8, 4, -31), (9, 2, -15), (8, 2, -11), (9, 1, -7), (7, 1, -5), (4, 1, -3), (3, 1, -1), (3, 1, 1), (5, 1, 3), (6, 1, 5), (3, 5, 7), (6, 2, 39), (4, 5, 43), (4, 6, 75), (5, 7, 139), (5, 8, 267), (6, 8, 523), (7, 9, 779), (6, 11, 1291)], (9, -32), (9, 3339), 2),
            (&[(7, 4, -21), (8, 0, -5), (7, 0, -4), (5, 0, -3), (2, 2, -2), (5, 0, 2), (6, 0, 3), (7, 0, 4), (8, 0, 5), (2, 6, 6), (5, 5, 70), (6, 5, 102), (6, 6, 134), (6, 7, 198), (6, 8, 326), (6, 9, 582), (6, 10, 1094), (7, 11, 2118)], (8, -22), (8, 4166), 2),
            (&[(1, 0, 1), (2, 1, 2), (4, 0, 4), (4, 1, 5), (5, 1, 7), (5, 2, 9), (6, 2, 13), (7, 2, 17), (7, 3, 21), (7, 4, 29), (7, 5, 45), (7, 6, 77)], (0, 0), (7, 141), 0), (&[(1, 0, 1), (2, 0, 2), (3, 1, 3), (5, 0, 5), (5, 1, 6), (6, 1, 8), (7, 0, 10), (7, 1, 11), (7, 2, 13), (7, 3, 17), (7, 4, 25), (8, 5, 41)], (0, 0), (8, 73), 0),
            (&[(1, 0, 1), (3, 0, 2), (4, 0, 3), (5, 0, 4), (4, 1, 5), (3, 3, 7), (6, 1, 15), (6, 2, 17), (6, 3, 21), (6, 4, 29), (6, 5, 45), (7, 6, 77)], (0, 0), (7, 141), 0), (&[(3, 0, -2), (3, 0, -1), (1, 0, 0), (3, 0, 1), (3, 0, 2)], (0, 0), (0, 0), 0),
            (&[(7, 4, -24), (6, 2, -8), (5, 1, -4), (4, 0, -2), (3, 0, -1), (1, 0, 0), (3, 0, 1), (4, 0, 2), (5, 1, 3), (6, 2, 5), (7, 4, 9)], (7, -25), (7, 25), 0)];
        let t = &T[k - 1]; let mut l: Vec<_> = t.0.iter().map(|q| (q.0, q.1, q.2, 0)).collect(); l.push((t.1 .0, 32, t.1 .1, 1)); l.push((t.2 .0, 32, t.2 .1, 0)); l.push((t.3, 0, 0, 2)); Huff::new(l)
    }
    /// Bảng riêng (đoạn loại 53)
    fn load(d: &[u8]) -> Option<Huff> { let mut r = Rd::new(d); let f = r.u(1)?; let (lo, hi) = (r.u(4)? as i32, r.u(4)? as i32); let (ps, rs) = ((f >> 1 & 7) + 1, (f >> 4 & 7) + 1); let mut l = vec![]; let mut c = lo as i64; while c < hi as i64 { let (p, n) = (r.bits(ps)?, r.bits(rs)?); l.push((p, n, c as i32, 0)); c += 1i64 << n.min(32); } l.push((r.bits(ps)?, 32, lo.wrapping_sub(1), 1)); l.push((r.bits(ps)?, 32, c as i32, 0)); if f & 1 != 0 { l.push((r.bits(ps)?, 0, 0, 2)); } Some(Huff::new(l)) }
}

/* ---------- số nguyên mã số học ---------- */
struct Int(Vec<Cx>);
impl Int {
    fn new() -> Int { Int(vec![0; 512]) }
    fn get(&mut self, m: &mut Mq) -> Option<i32> {
        let mut p = 1usize; let mut b = |m: &mut Mq, c: &mut Vec<Cx>| { let v = m.bit(&mut c[p]); p = if p < 256 { p << 1 | v as usize } else { (p << 1 | v as usize) & 511 | 256 }; v }; let c = &mut self.0; let s = b(m, c);
        let (mut n, mut o) = (32, 4436u32); for (k, a) in [(2, 0), (4, 4), (6, 20), (8, 84), (12, 340)] { if b(m, c) == 0 { n = k; o = a; break; } } let mut v = 0u32; for _ in 0..n { v = v << 1 | b(m, c); } let v = v.wrapping_add(o) as i32; if s == 0 { Some(v) } else if v == 0 { None } else { Some(v.wrapping_neg()) }
    }
}
fn iaid(c: &mut [Cx], n: u32, m: &mut Mq) -> usize { let mut p = 1usize; for _ in 0..n { p = p << 1 | m.bit(&mut c[p]) as usize; } p - (1 << n) }

/* ---------- vùng chung, vùng tinh chỉnh ---------- */
const CXN: [usize; 4] = [1 << 16, 1 << 13, 1 << 10, 1 << 10];
fn generic(m: &mut Mq, cx: &mut [Cx], w: usize, h: usize, t: usize, tp: bool, at: &[(i32, i32)], skip: Option<&Bm>) -> Option<Bm> {
    let mut o = Bm::new(w, h, 0)?; let mut ltp = 0; if at.len() < if t == 0 { 4 } else { 1 } { return None; } if at.iter().any(|a| a.1 > 0 || a.1 == 0 && a.0 >= 0) { return None; }
    for y in 0..h {
        if m.over() { break; } if tp { ltp ^= m.bit(&mut cx[[0x9b25, 0x0795, 0x00e5, 0x0195][t]]); if ltp == 1 { if y > 0 { o.d.copy_within((y - 1) * w..y * w, y * w); } continue; } }
        let yi = y as i32; let (mut a, mut b, mut c) = (0u32, 0u32, 0u32); // a: hàng trên nữa, b: hàng trên, c: hàng này; mỗi biến là cửa sổ trượt
        let (n2, n1) = match t { 0 => (1, 2), 1 => (2, 2), 2 => (1, 1), _ => (0, 1) }; for x in 0..n2 { a = a << 1 | o.at(x, yi - 2); } for x in 0..n1 { b = b << 1 | o.at(x, yi - 1); }
        for x in 0..w { let xi = x as i32; if n2 > 0 { a = a << 1 | o.at(xi + n2, yi - 2); } b = b << 1 | o.at(xi + n1, yi - 1); let g = |k: usize| o.at(xi + at[k].0, yi + at[k].1);
            let k = match t { 0 => c & 15 | g(0) << 4 | (b & 31) << 5 | g(1) << 10 | g(2) << 11 | (a & 7) << 12 | g(3) << 15, 1 => c & 7 | g(0) << 3 | (b & 31) << 4 | (a & 15) << 9, 2 => c & 3 | g(0) << 2 | (b & 15) << 3 | (a & 7) << 7, _ => c & 15 | g(0) << 4 | (b & 31) << 5 };
            let v = if skip.map_or(false, |s| s.d[y * w + x] == 1) { 0 } else { m.bit(&mut cx[k as usize]) }; o.d[y * w + x] = v as u8; c = c << 1 | v; }
    }
    Some(o)
}
fn refine(m: &mut Mq, cx: &mut [Cx], w: usize, h: usize, t: usize, r: &Bm, dx: i32, dy: i32, tp: bool, at: &[(i32, i32)]) -> Option<Bm> {
    let mut o = Bm::new(w, h, 0)?; let mut ltp = 0; if t == 0 && (at.len() < 2 || at[0].1 > 0 || at[0].1 == 0 && at[0].0 >= 0) { return None; }
    for y in 0..h as i32 { if m.over() { break; } if tp { ltp ^= m.bit(&mut cx[if t == 0 { 0x100 } else { 0x80 }]); }
        for x in 0..w as i32 { let q = |a: i32, b: i32| r.at(x - dx + a, y - dy + b);
            if ltp == 1 { let c = q(0, 0); if (-1..2).all(|b| (-1..2).all(|a| q(a, b) == c)) { o.d[y as usize * w + x as usize] = c as u8; continue; } }
            let k = if t == 0 { o.at(x - 1, y) | o.at(x + 1, y - 1) << 1 | o.at(x, y - 1) << 2 | o.at(x + at[0].0, y + at[0].1) << 3 | q(1, 1) << 4 | q(0, 1) << 5 | q(-1, 1) << 6 | q(1, 0) << 7 | q(0, 0) << 8 | q(-1, 0) << 9 | q(1, -1) << 10 | q(0, -1) << 11 | q(at[1].0, at[1].1) << 12 }
                else { o.at(x - 1, y) | o.at(x + 1, y - 1) << 1 | o.at(x, y - 1) << 2 | o.at(x - 1, y - 1) << 3 | q(1, 1) << 4 | q(0, 1) << 5 | q(1, 0) << 6 | q(0, 0) << 7 | q(-1, 0) << 8 | q(0, -1) << 9 };
            o.d[y as usize * w + x as usize] = m.bit(&mut cx[k as usize]) as u8; } }
    Some(o)
}
/// MMR → (ảnh, số byte đã đọc)
fn mmr(d: &[u8], w: usize, h: usize) -> Option<(Bm, usize)> { let mut o = Bm::new(w, h, 0)?; if w == 0 || h == 0 { return Some((o, 0)); } let (v, _, n) = ccitt::decode_at(d, &ccitt::Opt { k: -1, w, h, align: false }); unpack(&v, &mut o); Some((o, n)) }
fn unpack(v: &[u8], o: &mut Bm) { let st = (o.w + 7) / 8; for y in 0..o.h { for x in 0..o.w { o.d[y * o.w + x] = v.get(y * st + x / 8).copied().unwrap_or(0) >> (7 - x % 8) & 1; } } }

/* ---------- vùng chữ ---------- */
struct TxCx { dt: Int, fs: Int, ds: Int, it: Int, ri: Int, rw: Int, rh: Int, rx: Int, ry: Int, id: Vec<Cx> }
impl TxCx { fn new(n: u32) -> TxCx { let i = Int::new; TxCx { dt: i(), fs: i(), ds: i(), it: i(), ri: i(), rw: i(), rh: i(), rx: i(), ry: i(), id: vec![0; 2 << n] } } }
struct TxHf { fs: Rc<Huff>, ds: Rc<Huff>, dt: Rc<Huff>, rw: Rc<Huff>, rh: Rc<Huff>, rx: Rc<Huff>, ry: Rc<Huff>, sz: Rc<Huff>, id: Huff }
struct Tx<'a> { w: usize, h: usize, n: u32, log: u32, corner: u32, tr: bool, op: u32, def: u8, dso: i32, refi: bool, rt: usize, rat: &'a [(i32, i32)], len: u32 }
/// Nguồn mã: số học hoặc Huffman
enum Src<'a, 'b> { A(&'a mut Mq<'b>, &'a mut TxCx), H(&'a mut Rd<'b>, &'a TxHf) }
fn text(p: &Tx, s: &mut Src, sy: &[Rc<Bm>], gr: &mut [Cx]) -> Option<Bm> {
    let mut o = Bm::new(p.w, p.h, p.def)?; let st = 1i32 << p.log; macro_rules! g { ($a:ident, $h:ident) => { match s { Src::A(m, c) => c.$a.get(m), Src::H(r, h) => h.$h.get(r)? } } }
    let mut t = g!(dt, dt)?.wrapping_mul(st).wrapping_neg(); let mut first = 0i32; let mut n = 0; let mut work = 0usize;
    while n < p.n {
        if let Src::A(m, _) = s { if m.over() { return Some(o); } }
        t = t.wrapping_add(g!(dt, dt)?.wrapping_mul(st)); let mut cs = 0i32; let mut f = true;
        loop {
            if f { first = first.wrapping_add(g!(fs, fs)?); cs = first; f = false; } else { match g!(ds, ds) { None => break, Some(v) => cs = cs.wrapping_add(v).wrapping_add(p.dso) } } if n >= p.n { break; } // tệp hỏng: quá số ký hiệu
            let ct = if p.log == 0 { 0 } else { match s { Src::A(m, c) => c.it.get(m)?, Src::H(r, _) => r.bits(p.log)? as i32 } }; let ti = t.wrapping_add(ct); let id = match s { Src::A(m, c) => iaid(&mut c.id, p.len, m), Src::H(r, h) => h.id.get(r)?? as usize };
            let ri = p.refi && match s { Src::A(m, c) => c.ri.get(m)? != 0, Src::H(r, _) => r.b()? != 0 }; let b = sy.get(id)?.clone();
            let b = if ri { let (rw, rh, rx, ry) = (g!(rw, rw)?, g!(rh, rh)?, g!(rx, rx)?, g!(ry, ry)?); let (w, h) = (b.w as i64 + rw as i64, b.h as i64 + rh as i64); if w < 0 || h < 0 || w > 65535 || h > 65535 { return None; } work += (w * h) as usize * 4; if work > 1 << 28 { return None; } let (dx, dy) = ((rw >> 1).wrapping_add(rx), (rh >> 1).wrapping_add(ry));
                Rc::new(match s { Src::A(m, _) => refine(m, gr, w as usize, h as usize, p.rt, &b, dx, dy, false, p.rat)?, Src::H(r, h2) => { let z = h2.sz.get(r)?? as usize; r.align(); let e = r.p.checked_add(z)?; let q = refine(&mut Mq::new(r.d.get(r.p..e.min(r.d.len()))?), gr, w as usize, h as usize, p.rt, &b, dx, dy, false, p.rat)?; r.p = e; q } }) } else { b };
            work += b.w * b.h; if work > 1 << 28 { return None; } let (w, h) = (b.w as i32, b.h as i32); let (right, bot) = (p.corner >= 2, p.corner & 1 == 0); // 0 trái dưới, 1 trái trên, 2 phải dưới, 3 phải trên
            if !p.tr && right { cs = cs.wrapping_add(w - 1); } else if p.tr && bot { cs = cs.wrapping_add(h - 1); }
            let (mut x, mut y) = if p.tr { (ti as i64, cs as i64) } else { (cs as i64, ti as i64) }; if right { x -= w as i64 - 1; } if bot { y -= h as i64 - 1; } o.put(&b, x, y, p.op);
            if !p.tr && !right { cs = cs.wrapping_add(w - 1); } else if p.tr && !bot { cs = cs.wrapping_add(h - 1); } n += 1; if let Src::A(m, _) = s { if m.over() { return Some(o); } }
        }
    }
    Some(o)
}
fn log2up(n: usize) -> u32 { if n <= 1 { 0 } else { usize::BITS - (n - 1).leading_zeros() } }

/* ---------- từ điển ký hiệu ---------- */
struct Dict { sy: Vec<Rc<Bm>>, keep: Option<(Vec<Cx>, Vec<Cx>)> }
fn symbols(d: &[u8], inp: Vec<Rc<Bm>>, tabs: &[Rc<Huff>], old: Option<&(Vec<Cx>, Vec<Cx>)>) -> Option<Dict> {
    let mut r = Rd::new(d); let f = r.u(2)?; let (hf, ra) = (f & 1 != 0, f & 2 != 0); let (t, rt) = ((f >> 10 & 3) as usize, (f >> 12 & 1) as usize); let at = if hf { vec![] } else { r.at(if t == 0 { 4 } else { 1 })? }; let rat = if ra && rt == 0 { r.at(2)? } else { vec![] }; let (nex, nnew) = (r.u(4)? as usize, r.u(4)? as usize); if nnew > 1 << 22 { return None; }
    let mut ti = tabs.iter(); let mut pick = |v: u32, s: &[usize]| -> Option<Rc<Huff>> { if let Some(k) = s.get(v as usize) { Some(Rc::new(Huff::std(*k))) } else { ti.next().cloned() } };
    let (hh, hw, hb, ha) = if hf { (pick(f >> 2 & 3, &[4, 5])?, pick(f >> 4 & 3, &[2, 3])?, pick(f >> 6 & 1, &[1])?, pick(f >> 7 & 1, &[1])?) } else { let z = Rc::new(Huff::std(1)); (z.clone(), z.clone(), z.clone(), z) };
    let (mut gb, mut gr) = match old { Some(o) if f >> 8 & 1 != 0 => o.clone(), _ => (vec![0; CXN[t]], vec![0; 1 << 13]) }; if gb.len() < CXN[t] { gb.resize(CXN[t], 0); } let nin = inp.len(); let mut len = log2up(nin + nnew); if hf { len = len.max(1); }
    let body = r.rest(); let mut m = Mq::new(if hf { &[] } else { body }); let mut r = Rd::new(body); let (mut idh, mut idw, mut iai, mut iex) = (Int::new(), Int::new(), Int::new(), Int::new()); let mut tc = TxCx::new(len); let mut sy = inp;
    let th = if hf && ra { let s = |k| Rc::new(Huff::std(k)); let e = s(15); Some(TxHf { fs: s(6), ds: s(8), dt: s(11), rw: e.clone(), rh: e.clone(), rx: e.clone(), ry: e, sz: s(1), id: Huff::new((0..(nin + nnew) as i32).map(|i| (len, 0, i, 0)).collect()) }) } else { None };
    let mut h = 0i32; let mut ws: Vec<usize> = vec![]; let all = nin + nnew; let mut area = 0usize;
    while sy.len() + ws.len() < all {
        h = h.checked_add(if hf { hh.get(&mut r)?? } else { idh.get(&mut m)? })?; if !(0..=65535).contains(&h) { return None; } let mut w = 0i32; let mut tot = 0usize;
        loop {
            let Some(dw) = (if hf { hw.get(&mut r)? } else { idw.get(&mut m) }) else { break }; if sy.len() + ws.len() >= all { break; } w = w.checked_add(dw)?; if !(0..=65535).contains(&w) { return None; } let (wu, hu) = (w as usize, h as usize); area += wu * hu; if area > 1 << 26 { return None; } tot += wu;
            if hf && !ra { ws.push(wu); continue; }
            let b = if !ra { generic(&mut m, &mut gb, wu, hu, t, false, &at, None)? } else {
                let n = if hf { ha.get(&mut r)?? } else { iai.get(&mut m)? }; if n > 1 { let p = Tx { w: wu, h: hu, n: n as u32, log: 0, corner: 1, tr: false, op: 0, def: 0, dso: 0, refi: true, rt, rat: &rat, len }; if hf { text(&p, &mut Src::H(&mut r, th.as_ref()?), &sy, &mut gr)? } else { text(&p, &mut Src::A(&mut m, &mut tc), &sy, &mut gr)? } }
                else if hf { let th = th.as_ref()?; let id = r.bits(len)? as usize; let (x, y) = (th.rx.get(&mut r)??, th.ry.get(&mut r)??); let z = th.sz.get(&mut r)?? as usize; r.align(); let e = r.p.checked_add(z)?; let q = refine(&mut Mq::new(body.get(r.p..e.min(body.len()))?), &mut gr, wu, hu, rt, sy.get(id)?, x, y, false, &rat)?; r.p = e; q }
                else { let id = iaid(&mut tc.id, len, &mut m); let (x, y) = (tc.rx.get(&mut m)?, tc.ry.get(&mut m)?); refine(&mut m, &mut gr, wu, hu, rt, &sy.get(id)?.clone(), x, y, false, &rat)? }
            }; sy.push(Rc::new(b)); if m.over() { return None; }
        }
        if hf && !ra { let z = hb.get(&mut r)?? as usize; r.align(); let mut o = Bm::new(tot, h as usize, 0)?; if z == 0 { let n = (tot + 7) / 8 * h as usize; unpack(body.get(r.p..r.p + n)?, &mut o); r.p += n; } else { o = mmr(body.get(r.p..r.p.checked_add(z)?)?, tot, h as usize)?.0; r.p += z; } let mut x = 0; for w in ws.drain(..) { sy.push(Rc::new(o.cut(x, w))); x += w; } }
    }
    let mut out = vec![]; let (mut i, mut on, mut idle) = (0usize, false, 0); while i < all { let n = if hf { hb1(&mut r)? } else { iex.get(&mut m)? }; if n < 0 || i + n as usize > all { return None; } idle = if n == 0 { idle + 1 } else { 0 }; if idle > 4 { return None; } if on { out.extend_from_slice(&sy[i..i + n as usize]); } i += n as usize; on = !on; }
    let _ = nex; Some(Dict { sy: out, keep: if f >> 9 & 1 != 0 { Some((gb, gr)) } else { None } })
}
fn hb1(r: &mut Rd) -> Option<i32> { thread_local!(static T: Huff = Huff::std(1)); T.with(|t| t.get(r))? }

/* ---------- đoạn ---------- */
#[derive(Default)]
struct Dec { page: Option<Bm>, grow: bool, def: u8, dic: HashMap<u32, Rc<Dict>>, tab: HashMap<u32, Rc<Huff>>, pat: HashMap<u32, Rc<Vec<Rc<Bm>>>>, mid: HashMap<u32, Bm>, max: usize }
struct Reg { w: usize, h: usize, x: usize, y: usize, op: u32 }
fn region(r: &mut Rd) -> Option<Reg> { let (w, h, x, y, f) = (r.u(4)? as usize, r.u(4)? as usize, r.u(4)? as usize, r.u(4)? as usize, r.u(1)?); if w.checked_mul(h)? > LIM { return None; } Some(Reg { w, h, x, y, op: f & 7 }) }
impl Dec {
    fn show(&mut self, id: u32, ty: u32, g: &Reg, b: Bm) { if ty & 3 == 0 { self.mid.insert(id, b); return; } let Some(p) = &mut self.page else { return }; let e = g.y.saturating_add(b.h); if self.grow && e > p.h && e.saturating_mul(p.w) <= self.max { p.h = e; p.d.resize(p.w * p.h, self.def); } p.put(&b, g.x as i64, g.y as i64, g.op); }
    fn seg(&mut self, id: u32, ty: u32, refs: &[u32], d: &[u8], hh: usize) -> Option<()> {
        let mut r = Rd::new(d); let max = self.max; let region = |r: &mut Rd| region(r).filter(|g| g.w * g.h <= max); let tabs: Vec<Rc<Huff>> = refs.iter().filter_map(|k| self.tab.get(k).cloned()).collect(); let syms = |s: &Dec| -> Vec<Rc<Bm>> { refs.iter().filter_map(|k| s.dic.get(k)).flat_map(|q| q.sy.iter().cloned()).collect() };
        match ty {
            0 => { let old = refs.iter().rev().find_map(|k| self.dic.get(k)).cloned(); let q = symbols(d, syms(self), &tabs, old.as_ref().and_then(|o| o.keep.as_ref()))?; self.dic.insert(id, Rc::new(q)); }
            4 | 6 | 7 => {
                let g = region(&mut r)?; let f = r.u(2)?; let (hf, rf) = (f & 1 != 0, f & 2 != 0); let hfl = if hf { r.u(2)? } else { 0 }; let rt = (f >> 15 & 1) as usize; let rat = if rf && rt == 0 { r.at(2)? } else { vec![] }; let n = r.u(4)?; let sy = syms(self); let len = log2up(sy.len());
                let p = Tx { w: g.w, h: g.h, n, log: f >> 2 & 3, corner: f >> 4 & 3, tr: f >> 6 & 1 != 0, op: f >> 7 & 3, def: (f >> 9 & 1) as u8, dso: ((f >> 10 & 31) as i32) << 27 >> 27, refi: rf, rt, rat: &rat, len }; let mut gr = vec![0; 1 << 13];
                let b = if hf {
                    let mut ti = tabs.iter(); let mut pick = |s: u32, w: u32, k: &[usize]| -> Option<Rc<Huff>> { let v = hfl >> s & w; if let Some(k) = k.get(v as usize) { Some(Rc::new(Huff::std(*k))) } else { ti.next().cloned() } };
                    let (fs, ds, dt, rw, rh, rx, ry, sz) = (pick(0, 3, &[6, 7])?, pick(2, 3, &[8, 9, 10])?, pick(4, 3, &[11, 12, 13])?, pick(6, 3, &[14, 15])?, pick(8, 3, &[14, 15])?, pick(10, 3, &[14, 15])?, pick(12, 3, &[14, 15])?, pick(14, 1, &[1])?);
                    let mut q = Rd::new(r.rest()); let mut l = vec![]; for i in 0..35 { l.push((q.bits(4)?, 0, i, 0)); } let rc = Huff::new(l); let mut l: Vec<u32> = vec![]; while l.len() < sy.len() { let c = rc.get(&mut q)??; let (v, k) = match c { 32 => (*l.last()?, q.bits(2)? + 3), 33 => (0, q.bits(3)? + 3), 34 => (0, q.bits(7)? + 11), c => (c as u32, 1) }; for _ in 0..k { l.push(v); } } l.truncate(sy.len()); q.align();
                    let h = TxHf { fs, ds, dt, rw, rh, rx, ry, sz, id: Huff::new(l.iter().enumerate().map(|(i, n)| (*n, 0, i as i32, 0)).collect()) }; text(&p, &mut Src::H(&mut q, &h), &sy, &mut gr)?
                } else { text(&p, &mut Src::A(&mut Mq::new(r.rest()), &mut TxCx::new(len)), &sy, &mut gr)? }; self.show(id, ty, &g, b);
            }
            16 => { let f = r.u(1)?; let (w, h, n) = (r.u(1)? as usize, r.u(1)? as usize, r.u(4)? as usize + 1); let t = (f >> 1 & 3) as usize; if w == 0 || h == 0 || n > 1 << 20 || n * w * h > 1 << 24 { return None; } let o = if f & 1 != 0 { mmr(r.rest(), n * w, h)?.0 } else { generic(&mut Mq::new(r.rest()), &mut vec![0; CXN[t]], n * w, h, t, false, &[(-(w as i32), 0), (-3, -1), (2, -2), (-2, -2)], None)? }; self.pat.insert(id, Rc::new((0..n).map(|i| Rc::new(o.cut(i * w, w))).collect())); }
            20 | 22 | 23 => {
                let g = region(&mut r)?; let f = r.u(1)?; let (gw, gh) = (r.u(4)? as usize, r.u(4)? as usize); let (gx, gy) = (r.u(4)? as i32 as i64, r.u(4)? as i32 as i64); let (rx, ry) = (r.u(2)? as i64, r.u(2)? as i64); let ps = refs.iter().find_map(|k| self.pat.get(k)).cloned()?; let p0 = ps.first()?.clone(); if gw.checked_mul(gh)?.checked_mul(p0.w * p0.h)? > max.saturating_mul(16) { return None; }
                let at = |m: usize, n: usize| ((gx + m as i64 * ry + n as i64 * rx) >> 8, (gy + m as i64 * rx - n as i64 * ry) >> 8); let t = (f >> 1 & 3) as usize;
                let skip = if f >> 3 & 1 != 0 { let mut s = Bm::new(gw, gh, 0)?; for m in 0..gh { for n in 0..gw { let (x, y) = at(m, n); if x + p0.w as i64 <= 0 || x >= g.w as i64 || y + p0.h as i64 <= 0 || y >= g.h as i64 { s.d[m * gw + n] = 1; } } } Some(s) } else { None };
                let bpp = log2up(ps.len()); let mut v = vec![0u32; gw * gh]; let mut last: Option<Bm> = None; let mut rest = r.rest(); let mut m = Mq::new(if f & 1 != 0 { &[] } else { rest }); let mut cx = vec![0; CXN[t]];
                for _ in 0..bpp { let mut b = if f & 1 != 0 { let (b, n) = mmr(rest, gw, gh)?; rest = rest.get(n..).unwrap_or(&[]); b } else { generic(&mut m, &mut cx, gw, gh, t, false, &[(if t <= 1 { 3 } else { 2 }, -1), (-3, -1), (2, -2), (-2, -2)], skip.as_ref())? }; if let Some(l) = &last { for (p, q) in b.d.iter_mut().zip(&l.d) { *p ^= q; } } for (p, q) in v.iter_mut().zip(&b.d) { *p = *p << 1 | *q as u32; } last = Some(b); }
                let mut o = Bm::new(g.w, g.h, (f >> 7) as u8)?; for m in 0..gh { for n in 0..gw { let (x, y) = at(m, n); o.put(&ps[(v[m * gw + n] as usize).min(ps.len() - 1)], x, y, f >> 4 & 7); } } self.show(id, ty, &g, o);
            }
            36 | 38 | 39 => { let mut g = region(&mut r)?; let f = r.u(1)?; let t = (f >> 1 & 3) as usize; if self.page.as_ref().map_or(false, |p| g.h > 1 << 24 && p.h > 0) { g.h = hh; } let b = if f & 1 != 0 { mmr(r.rest(), g.w, g.h)?.0 } else { if t == 0 && f >> 4 & 1 != 0 { return None; } let at = r.at(if t == 0 { 4 } else { 1 })?; generic(&mut Mq::new(r.rest()), &mut vec![0; CXN[t]], g.w, g.h, t, f >> 3 & 1 != 0, &at, None)? }; self.show(id, ty, &g, b); }
            40 | 42 | 43 => { let g = region(&mut r)?; let f = r.u(1)?; let t = (f & 1) as usize; let at = if t == 0 { r.at(2)? } else { vec![] }; let src = match refs.iter().find_map(|k| self.mid.remove(k)) { Some(b) => b, None => { let p = self.page.as_ref()?; let mut b = Bm::new(g.w, g.h, 0)?; b.put(p, -(g.x as i64), -(g.y as i64), 4); b } }; let b = refine(&mut Mq::new(r.rest()), &mut vec![0; 1 << 13], g.w, g.h, t, &src, 0, 0, f >> 1 & 1 != 0, &at)?; self.show(id, ty, &g, b); }
            48 => { let (w, h) = (r.u(4)? as usize, r.u(4)?); r.u(8)?; let f = r.u(1)?; self.def = (f >> 2 & 1) as u8; self.grow = h == u32::MAX; if w.checked_mul(if self.grow { hh } else { h as usize })? > max { return None; } self.page = Some(Bm::new(w, if self.grow { hh } else { h as usize }, self.def)?); }
            53 => { self.tab.insert(id, Rc::new(Huff::load(d)?)); }
            _ => {}
        }
        Some(())
    }
    /// Đọc các đoạn liền nhau; đoạn hỏng thì bỏ qua, giữ phần đã có
    fn run(&mut self, d: &[u8], hh: usize) -> Option<()> {
        let mut r = Rd::new(d); if d.starts_with(&[0x97, 0x4a, 0x42, 0x32, 13, 10, 26, 10]) { r.p = 8; let f = r.u(1)?; if f & 2 == 0 { r.u(4)?; } }
        while r.p + 11 <= d.len() {
            let id = r.u(4)?; let f = r.u(1)?; let c = r.u(1)?; let mut n = (c >> 5) as usize; if n == 7 { r.p -= 1; n = (r.u(4)? & 0x1fff_ffff) as usize; r.p += (n + 8) / 8; } let z = if id <= 256 { 1 } else if id <= 65536 { 2 } else { 4 }; if n * z > d.len() { return None; } let refs: Vec<u32> = (0..n).map(|_| r.u(z)).collect::<Option<_>>()?; r.u(if f & 64 != 0 { 4 } else { 1 })?; let l = r.u(4)?;
            let e = if l == u32::MAX { d.len() } else { r.p.saturating_add(l as usize).min(d.len()) }; let _ = self.seg(id, f & 63, &refs, &d[r.p..e], hh); r.p = e; if f & 63 == 51 { break; }
        }
        Some(())
    }
}
/// Luồng JBIG2Decode của PDF (glob: JBIG2Globals), w, h: cỡ ảnh khai trong PDF → bit xếp hàng byte, 1 = trắng như PDF quy định, kèm rộng, cao
pub fn decode(d: &[u8], glob: Option<&[u8]>, w: usize, h: usize) -> Option<(Vec<u8>, usize, usize)> {
    let mut s = Dec { max: w * h * 4 + 65536, ..Dec::default() }; if let Some(g) = glob { s.run(g, h); } s.run(d, h); let p = s.page?; let st = (p.w + 7) / 8; let mut o = vec![255u8; st * p.h]; for y in 0..p.h { let r = &mut o[y * st..(y + 1) * st]; for (x, v) in p.d[y * p.w..(y + 1) * p.w].iter().enumerate() { if *v == 1 { r[x / 8] &= !(128 >> (x % 8)); } } } Some((o, p.w, p.h))
}
