//! Ảnh JPEG 2000 (ITU-T T.800) nhúng trong PDF: hộp JP2 hay dòng mã trần; 5/3 và 9/7, mọi thứ tự gói, nhiều ô, nhiều lớp chất lượng,
//! các kiểu khối mã (bỏ qua mã số học, đặt lại, ngắt từng lượt, nhân quả dọc), vùng quan tâm, bảng màu, kênh độ trong.
use crate::mq::{Cx, Mq};

/// px: trị thô xen kẽ (n kênh, mỗi kênh prec bit, không dấu). cs: mã hệ màu trong tệp (16 sRGB, 17 xám, 18 sYCC, 12 CMYK, 0 không rõ)
pub struct Img { pub w: usize, pub h: usize, pub n: usize, pub prec: Vec<u32>, pub px: Vec<u16>, pub cs: u32, pub alpha: Option<usize>, pub pal: Option<Pal> }
/// Bảng màu: col cột, mỗi mục col trị 8 bit
pub struct Pal { pub col: usize, pub v: Vec<u8> }

#[derive(Clone, Default)]
struct Cod { nl: usize, cbw: u32, cbh: u32, sty: u32, rev: bool, pp: Vec<(u32, u32)> }
#[derive(Clone, Default)]
struct Qnt { sty: u32, guard: i32, st: Vec<(i32, i32)> }
#[derive(Clone, Default)]
struct Par { prog: u32, lay: usize, mct: bool, cod: Vec<Cod>, own: Vec<bool>, q: Vec<Qnt>, qown: Vec<bool>, roi: Vec<u32>, poc: Vec<[usize; 6]> }
#[derive(Clone)]
struct Comp { prec: u32, sg: bool, dx: usize, dy: usize }
struct Siz { x1: usize, y1: usize, x0: usize, y0: usize, tw: usize, th: usize, tx: usize, ty: usize, c: Vec<Comp> }

fn be(d: &[u8], p: usize, n: usize) -> Option<usize> { Some(d.get(p..p.checked_add(n)?)?.iter().fold(0, |a, b| a << 8 | *b as usize)) }
fn up(a: usize, k: usize) -> usize { (a + (1usize << k) - 1) >> k }

/* ---------- đầu gói ---------- */
struct Hb<'a> { d: &'a [u8], p: usize, n: u32, c: u8, bad: bool }
impl<'a> Hb<'a> {
    fn b(&mut self) -> u32 { if self.n == 0 { let st = self.c == 0xff; match self.d.get(self.p) { Some(v) => self.c = *v, None => { self.bad = true; self.c = 0; } } self.p += 1; self.n = if st { 7 } else { 8 }; } self.n -= 1; (self.c >> self.n) as u32 & 1 }
    fn bits(&mut self, n: u32) -> usize { (0..n).fold(0, |a, _| a << 1 | self.b() as usize) }
    fn end(&mut self) { if self.c == 0xff && self.p > 0 { self.p += 1; } self.n = 0; self.c = 0; }
}
/// Cây nhãn
struct Tree { lv: Vec<(usize, usize)>, v: Vec<(u32, u32)> }
impl Tree {
    fn new(w: usize, h: usize) -> Tree { let (mut w, mut h, mut o, mut lv) = (w, h, 0, vec![]); loop { lv.push((o, w)); o += w * h; if w * h <= 1 { break; } w = w.div_ceil(2); h = h.div_ceil(2); } Tree { lv, v: vec![(u32::MAX, 0); o] } }
    /// Trị của lá (x, y) < t?
    fn get(&mut self, b: &mut Hb, x: usize, y: usize, t: u32) -> bool { let mut lo = 0; let mut r = false; for k in (0..self.lv.len()).rev() { let (o, w) = self.lv[k]; let q = &mut self.v[o + (y >> k) * w + (x >> k)]; lo = lo.max(q.1); while lo < t && lo < q.0 { if b.b() == 1 { q.0 = lo; } else { lo += 1; } } q.1 = lo; r = q.0 < t; } r }
}

struct Seg { n: u32, max: u32, d: Vec<(usize, usize)> }
struct Cb { x0: usize, y0: usize, w: usize, h: usize, zp: u32, lb: u32, seg: Vec<Seg> }
/// Phần của một dải trong một phân khu
struct Pb { cw: usize, cb: Vec<Cb>, inc: Tree, msb: Tree }
struct Prec { lay: usize, x: usize, y: usize, b: Vec<Pb> }
/// Dải: gốc toạ độ, chỗ đặt trong bộ đệm ô, hướng (0 LL, 1 HL, 2 LH, 3 HH)
struct Band { x0: usize, y0: usize, ox: usize, oy: usize, o: usize, mb: i32, step: f32 }
struct Res { x0: usize, y0: usize, x1: usize, y1: usize, b: Vec<Band>, p: Vec<Prec> }

/* ---------- khối mã ---------- */
const SIG: u16 = 256; const VIS: u16 = 512; const REF: u16 = 1024; const NEG: u16 = 2048;
trait Bits { const RAW: bool; fn bit(&mut self, c: &mut Cx) -> u32; }
impl Bits for Mq<'_> { const RAW: bool = false; #[inline(always)] fn bit(&mut self, c: &mut Cx) -> u32 { Mq::bit(self, c) } }
struct Raw<'a> { d: &'a [u8], p: usize, n: u32, c: u8 }
impl Bits for Raw<'_> { const RAW: bool = true; fn bit(&mut self, _: &mut Cx) -> u32 { if self.n == 0 { let st = self.c == 0xff; self.c = self.d.get(self.p).copied().unwrap_or(0xff); self.p += 1; self.n = if st { 7 } else { 8 }; } self.n -= 1; (self.c >> self.n) as u32 & 1 } }
struct T1 { st: Vec<u16>, mag: Vec<u32>, cx: [Cx; 19], zc: [[u8; 256]; 4], buf: Vec<u8> }
fn zero(f: usize, o: usize) -> u8 {
    let c = |m: usize| (f & m).count_ones(); let (mut h, mut v, d) = (c(3), c(12), c(240)); if o == 1 { std::mem::swap(&mut h, &mut v); }
    if o == 3 { let s = h + v; return match d { 0 => s.min(2) as u8, 1 => 3 + s.min(2) as u8, 2 => 6 + s.min(1) as u8, _ => 8 }; }
    match (h, v) { (2, _) => 8, (1, 0) => 5 + d.min(1) as u8, (1, _) => 7, (_, 2) => 4, (_, 1) => 3, _ => d.min(2) as u8 }
}
impl T1 {
    fn new() -> T1 { let mut zc = [[0; 256]; 4]; for o in 0..4 { for f in 0..256 { zc[o][f] = zero(f, o); } } T1 { st: vec![], mag: vec![], cx: [0; 19], zc, buf: vec![] } }
    fn reset(&mut self) { self.cx = [0; 19]; self.cx[0] = 8; self.cx[17] = 6; self.cx[18] = 92; }
    /// Dấu của mẫu i rồi báo cho các ô kề; f: cờ láng giềng (đã bỏ phía dưới nếu nhân quả)
    #[inline(always)]
    fn sign<B: Bits>(&mut self, m: &mut B, i: usize, s: usize, f: u16, bp: u32, k: usize) {
        let st = &mut self.st[i - s - 1..i + s + 2]; let i = s + 1; let g = |b: u16, j: usize| if f & b == 0 { 0 } else if st[j] & NEG != 0 { -1 } else { 1i32 }; let (h, v) = ((g(1, i - 1) + g(2, i + 1)).clamp(-1, 1), (g(4, i - s) + g(8, i + s)).clamp(-1, 1));
        let ng = if B::RAW { m.bit(&mut 0) } else { let (c, x) = match (h, v) { (1, v) => (12 + v, 0), (0, 0) => (9, 0), (0, v) => (10, (v < 0) as u32), (_, v) => (12 - v, 1) }; m.bit(&mut self.cx[c as usize]) ^ x };
        st[i] |= SIG | if ng == 1 { NEG } else { 0 }; st[i - 1] |= 2; st[i + 1] |= 1; st[i - s] |= 8; st[i + s] |= 4; st[0] |= 128; st[2] |= 64; st[i + s - 1] |= 32; st[i + s + 1] |= 16; self.mag[k] = 3 << bp;
    }
    /// Một lượt qua mặt bit bp; T: 0 lan truyền, 1 tinh chỉnh, 2 dọn
    #[inline(never)]
    fn pass<B: Bits, const T: u32>(&mut self, m: &mut B, w: usize, h: usize, o: usize, bp: u32, vc: bool) {
        let s = w + 2; let zc = self.zc[o];
        for y0 in (0..h).step_by(4) { let n = (h - y0).min(4); let lim = |y: usize| if vc && y == 3 { !(8u16 | 64 | 128) } else { !0 }; for x in 0..w {
            let mut y = 0; let b = (y0 + 1) * s + x + 1;
            if T == 2 && n == 4 { let q = &self.st[b..b + 3 * s + 1]; if (q[0] | q[s] | q[2 * s] | q[3 * s] & lim(3)) & (0xff | SIG | VIS) == 0 {
                if m.bit(&mut self.cx[17]) == 0 { continue; } y = (m.bit(&mut self.cx[18]) << 1 | m.bit(&mut self.cx[18])) as usize; let i = b + y * s; let f = self.st[i] & lim(y); self.sign(m, i, s, f, bp, (y0 + y) * w + x); y += 1;
            } }
            while y < n { let i = b + y * s; let v = self.st[i]; let f = v & lim(y); let k = (y0 + y) * w + x; y += 1;
                if T == 1 { if v & (SIG | VIS) == SIG { let b = m.bit(&mut self.cx[if v & REF != 0 { 16 } else if f & 255 != 0 { 15 } else { 14 }]); self.st[i] |= REF; let g = &mut self.mag[k]; *g = if b == 1 { *g + (1 << bp) } else { *g - (1 << bp) }; } }
                else if v & (SIG | VIS) == 0 && (T == 2 || f & 255 != 0) { if T == 0 { self.st[i] |= VIS; } if m.bit(&mut self.cx[(zc[(f & 255) as usize] & 15) as usize]) == 1 { self.sign(m, i, s, f, bp, k); } } }
        } }
    }
    /// Giải mã một khối; kết quả ở mag (đơn vị 1/2) và cờ NEG trong st
    fn run(&mut self, d: &[u8], c: &Cb, o: usize, mb: i32, sty: u32) -> bool {
        let (w, h) = (c.w, c.h); let s = w + 2; self.st.clear(); self.st.resize(s * (h + 2), 0); self.mag.clear(); self.mag.resize(w * h, 0); self.reset(); let top = mb - 1 - c.zp as i32; if top < 0 || top > 29 { return false; } let mut pass = 0u32; let vc = sty & 8 != 0;
        for sg in &c.seg {
            let mut buf = std::mem::take(&mut self.buf); buf.clear(); for (a, l) in &sg.d { buf.extend_from_slice(d.get(*a..a + l).unwrap_or(&[])); } let ty = (pass + 2) % 3; let raw = sty & 1 != 0 && pass >= 10 && ty < 2;
            let (mut q, mut r) = (Mq::new(&buf), Raw { d: &buf, p: 0, n: 0, c: 0 });
            for _ in 0..sg.n {
                let bp = top - ((pass + 2) / 3) as i32; if bp < 0 { break; } let bp = bp as u32;
                match ((pass + 2) % 3, raw) { (0, false) => self.pass::<_, 0>(&mut q, w, h, o, bp, vc), (0, _) => self.pass::<_, 0>(&mut r, w, h, o, bp, vc), (1, false) => self.pass::<_, 1>(&mut q, w, h, o, bp, vc), (1, _) => self.pass::<_, 1>(&mut r, w, h, o, bp, vc),
                    _ => { self.pass::<_, 2>(&mut q, w, h, o, bp, vc); for v in self.st.iter_mut() { *v &= !VIS; } if sty & 32 != 0 { for _ in 0..4 { q.bit(&mut self.cx[18]); } } } }
                if sty & 2 != 0 { self.reset(); } pass += 1;
            }
            self.buf = buf;
        }
        true
    }
}

/* ---------- biến đổi sóng con ngược ---------- */
type L = [f32; 8];
#[inline]
fn lift(x: &mut [L], s: usize, f: impl Fn(f32, f32) -> f32) { let n = x.len(); let mut i = s; while i < n { let a = x[if i == 0 { 1 } else { i - 1 }]; let b = x[if i + 1 == n { n - 2 } else { i + 1 }]; let c = &mut x[i]; for k in 0..8 { c[k] = f(c[k], a[k] + b[k]); } i += 2; } }
/// p: 1 nếu mẫu đầu ở toạ độ lẻ (tần cao)
fn synth(x: &mut [L], p: usize, rev: bool) {
    if x.len() == 1 { if p == 1 { for v in &mut x[0] { *v *= 0.5; } } return; } let q = 1 - p; if x.is_empty() { return; }
    if rev { lift(x, p, |c, s| c - ((s + 2.0) * 0.25).floor()); lift(x, q, |c, s| c + (s * 0.5).floor()); return; }
    const K: f32 = 1.230_174_1; for (i, v) in x.iter_mut().enumerate() { let k = if i & 1 == p { K } else { 1.0 / K }; for c in v.iter_mut() { *c *= k; } }
    lift(x, p, |c, s| c - 0.443_506_85 * s); lift(x, q, |c, s| c - 0.882_911_1 * s); lift(x, p, |c, s| c + 0.052_980_12 * s); lift(x, q, |c, s| c + 1.586_134_3 * s);
}
fn idwt(a: &mut [f32], st: usize, lo: &Res, hi: &Res, rev: bool) {
    let (w, h) = (hi.x1 - hi.x0, hi.y1 - hi.y0); let (lw, lh) = (lo.x1 - lo.x0, lo.y1 - lo.y0); if w == 0 || h == 0 { return; } let mut b: Vec<L> = vec![[0.0; 8]; w.max(h)]; let (px, py) = (hi.x0 & 1, hi.y0 & 1);
    let at = |i: usize, l: usize, p: usize| if i < l { i * 2 + p } else { (i - l) * 2 + 1 - p };
    for y in (0..h).step_by(8) { let m = (h - y).min(8); for i in 0..w { let t = &mut b[at(i, lw, px)]; for k in 0..m { t[k] = a[(y + k) * st + i]; } } synth(&mut b[..w], px, rev); for k in 0..m { for (i, t) in a[(y + k) * st..(y + k) * st + w].iter_mut().enumerate() { *t = b[i][k]; } } }
    for x in (0..w).step_by(8) { let m = (w - x).min(8); for i in 0..h { b[at(i, lh, py)][..m].copy_from_slice(&a[i * st + x..i * st + x + m]); } synth(&mut b[..h], py, rev); for i in 0..h { a[i * st + x..i * st + x + m].copy_from_slice(&b[i][..m]); } }
}

/* ---------- ô ảnh ---------- */
fn plan(z: &Siz, c: usize, p: &Par, t: [usize; 4]) -> Option<Vec<Res>> {
    let (k, q, cm) = (&p.cod[c], &p.q[c], &z.c[c]); let (x0, y0, x1, y1) = (t[0].div_ceil(cm.dx), t[1].div_ceil(cm.dy), t[2].div_ceil(cm.dx), t[3].div_ceil(cm.dy)); let mut out: Vec<Res> = vec![];
    for r in 0..=k.nl {
        let n = k.nl - r; let (rx0, ry0, rx1, ry1) = (up(x0, n), up(y0, n), up(x1, n), up(y1, n)); let (pw, ph) = k.pp.get(r).or(k.pp.last()).copied().unwrap_or((15, 15)); if r > 0 && (pw == 0 || ph == 0) { return None; }
        let (px0, py0) = (rx0 >> pw, ry0 >> ph); let (npx, npy) = (if rx1 > rx0 { up(rx1, pw as usize) - px0 } else { 0 }, if ry1 > ry0 { up(ry1, ph as usize) - py0 } else { 0 }); if npx.checked_mul(npy)? > 1 << 22 { return None; }
        let mut b = vec![]; for o in if r == 0 { 0..1 } else { 1..4 } {
            let nb = if r == 0 { n } else { n + 1 }; let e = |v: usize, h: usize| if nb == 0 { v } else { (v + (1 << nb) - 1).saturating_sub(h << (nb - 1)) >> nb }; let (bx0, by0) = (e(x0, o & 1), e(y0, o >> 1)); let ix = if r == 0 { 0 } else { 3 * (r - 1) + o };
            let (ex, mu) = if q.sty == 1 { let s = q.st.first()?; (s.0 - (k.nl - nb) as i32, s.1) } else { *q.st.get(ix)? }; let gain = [0, 1, 1, 2][o]; let step = if k.rev { 1.0 } else { 2f32.powi(cm.prec as i32 + gain - ex) * (1.0 + mu as f32 / 2048.0) };
            let (ox, oy) = match out.last() { Some(l) => (if o & 1 != 0 { l.x1 - l.x0 } else { 0 }, if o & 2 != 0 { l.y1 - l.y0 } else { 0 }), None => (0, 0) }; b.push((Band { x0: bx0, y0: by0, ox, oy, o, mb: q.guard + ex - 1, step }, e(x1, o & 1), e(y1, o >> 1)));
        }
        let s = (r > 0) as u32; let (cw, ch) = (k.cbw.min(pw - s), k.cbh.min(ph - s)); let mut ps = Vec::with_capacity(npx * npy);
        for j in 0..npy { for i in 0..npx {
            let (ax, ay) = ((px0 + i) << pw >> s, (py0 + j) << ph >> s); let (ex, ey) = ((px0 + i + 1) << pw >> s, (py0 + j + 1) << ph >> s); let mut pb = vec![];
            for (b, bx1, by1) in &b { let (qx0, qy0, qx1, qy1) = (ax.max(b.x0), ay.max(b.y0), ex.min(*bx1), ey.min(*by1)); let mut cb = vec![]; let (mut nw, mut nh) = (0, 0);
                if qx1 > qx0 && qy1 > qy0 { let (gx, gy) = (qx0 >> cw, qy0 >> ch); nw = up(qx1, cw as usize) - gx; nh = up(qy1, ch as usize) - gy; for v in gy..gy + nh { for u in gx..gx + nw { let (a, c) = ((u << cw).max(qx0), (v << ch).max(qy0)); cb.push(Cb { x0: a, y0: c, w: ((u + 1) << cw).min(qx1) - a, h: ((v + 1) << ch).min(qy1) - c, zp: 0, lb: 3, seg: vec![] }); } } }
                pb.push(Pb { cw: nw.max(1), cb, inc: Tree::new(nw, nh), msb: Tree::new(nw, nh) }); }
            ps.push(Prec { lay: 0, x: t[0].max(((px0 + i) << pw << n) * cm.dx), y: t[1].max(((py0 + j) << ph << n) * cm.dy), b: pb });
        } }
        out.push(Res { x0: rx0, y0: ry0, x1: rx1, y1: ry1, b: b.into_iter().map(|q| q.0).collect(), p: ps });
    }
    Some(out)
}
/// Một gói: đầu gói (trong hd nếu tách riêng) rồi dữ liệu. None: hết dữ liệu
fn packet(d: &[u8], p: &mut usize, hd: Option<(&[u8], &mut usize)>, q: &mut Prec, l: usize, sty: u32) -> Option<()> {
    if d.get(*p..*p + 2) == Some(&[0xff, 0x91]) { *p += 6; } let sep = hd.is_some(); let (src, hp): (&[u8], &mut usize) = match hd { Some(h) => h, None => (d, &mut *p) }; if *hp >= src.len() { return None; }
    let mut b = Hb { d: src, p: *hp, n: 0, c: 0, bad: false }; let mut add: Vec<(usize, usize, usize, usize)> = vec![];
    if b.b() == 1 { for (bi, pb) in q.b.iter_mut().enumerate() { for i in 0..pb.cb.len() {
        let (x, y) = (i % pb.cw, i / pb.cw); let c = &mut pb.cb[i]; let first = c.seg.is_empty(); if !(if first { pb.inc.get(&mut b, x, y, l as u32 + 1) } else { b.b() == 1 }) { continue; }
        if first { let mut z = 1; while !pb.msb.get(&mut b, x, y, z) { z += 1; if z > 80 || b.bad { return None; } } c.zp = z - 1; }
        let mut n = if b.b() == 0 { 1 } else if b.b() == 0 { 2 } else { match b.bits(2) { 3 => match b.bits(5) { 31 => 37 + b.bits(7), v => 6 + v }, v => 3 + v } } as u32; while b.b() == 1 { c.lb += 1; if c.lb > 32 || b.bad { return None; } }
        while n > 0 {
            if c.seg.last().map_or(true, |s| s.n >= s.max) { let k = c.seg.len(); let max = if sty & 4 != 0 { 1 } else if sty & 1 != 0 { if k == 0 { 10 } else if k & 1 == 1 { 2 } else { 1 } } else { 1000 }; c.seg.push(Seg { n: 0, max, d: vec![] }); }
            let k = c.seg.len() - 1; let s = &mut c.seg[k]; let t = n.min(s.max - s.n); let len = b.bits(c.lb + t.ilog2()); s.n += t; n -= t; add.push((bi, i, k, len));
        }
        if b.bad { return None; }
    } } }
    b.end(); if b.bad { return None; } let mut e = b.p; if src.get(e..e + 2) == Some(&[0xff, 0x92]) { e += 2; } *hp = e; let mut o = if sep { *p } else { e };
    for (bi, i, k, len) in add { let n = len.min(d.len().saturating_sub(o)); q.b[bi].cb[i].seg[k].d.push((o, n)); o += n; } *p = o; Some(())
}
/// Đọc mọi gói của ô theo thứ tự
fn packets(d: &[u8], hd: Option<&[u8]>, rs: &mut [Vec<Res>], p: &Par) {
    let (mut at, mut ha) = (0, 0); let all = [0, 0, p.lay, 33, rs.len(), p.prog as usize]; let pg: Vec<[usize; 6]> = if p.poc.is_empty() { vec![all] } else { p.poc.clone() };
    for [r0, c0, l1, r1, c1, pr] in pg {
        let mut l: Vec<([usize; 4], usize, usize, usize)> = vec![]; for c in c0..c1.min(rs.len()) { for r in r0..r1.min(rs[c].len()) { for (k, q) in rs[c][r].p.iter().enumerate() { let key = match pr { 0 | 1 => [r, c, 0, 0], 2 => [r, q.y, q.x, c], 3 => [q.y, q.x, c, r], _ => [c, q.y, q.x, r] }; l.push((key, c, r, k)); } } } l.sort_by_key(|q| (q.0, q.3)); let l1 = l1.min(p.lay);
        let mut go = |c: usize, r: usize, k: usize, n: usize| -> bool { let q = &mut rs[c][r].p[k]; if q.lay != n { return true; } q.lay += 1; packet(d, &mut at, hd.map(|h| (h, &mut ha)), q, n, p.cod[c].sty).is_some() };
        match pr {
            0 => for n in 0..l1 { for q in &l { if !go(q.1, q.2, q.3, n) { return; } } },
            1 => { let mut i = 0; while i < l.len() { let j = i + l[i..].iter().take_while(|q| q.2 == l[i].2).count(); for n in 0..l1 { for q in &l[i..j] { if !go(q.1, q.2, q.3, n) { return; } } } i = j; } }
            _ => for q in &l { for n in 0..l1 { if !go(q.1, q.2, q.3, n) { return; } } },
        }
    }
}
/// Giải mã một ô → mỗi thành phần: (x0, y0, rộng, cao, mẫu)
fn tile(z: &Siz, p: &Par, t: [usize; 4], d: &[u8], hd: Option<&[u8]>, red: usize, t1: &mut T1) -> Option<Vec<(usize, usize, usize, usize, Vec<f32>)>> {
    let mut rs: Vec<Vec<Res>> = (0..z.c.len()).map(|c| plan(z, c, p, t)).collect::<Option<_>>()?; packets(d, hd, &mut rs, p); let mut out = vec![];
    for (c, rs) in rs.iter().enumerate() {
        let k = &p.cod[c]; let top = k.nl.checked_sub(red)?; let f = &rs[top]; let (w, h) = (f.x1 - f.x0, f.y1 - f.y0); let mut a = vec![0f32; w * h]; let roi = p.roi[c];
        for r in &rs[..=top] { for q in &r.p { for (b, pb) in r.b.iter().zip(&q.b) { for cb in &pb.cb {
            if cb.seg.is_empty() || !t1.run(d, cb, b.o, b.mb + roi as i32, k.sty) { continue; } let (x, y) = (cb.x0 - b.x0 + b.ox, cb.y0 - b.y0 + b.oy); let hs = b.step * 0.5;
            for j in 0..cb.h { let st = &t1.st[(j + 1) * (cb.w + 2) + 1..]; for (i, v) in a[(y + j) * w + x..(y + j) * w + x + cb.w].iter_mut().enumerate() { let mut m = t1.mag[j * cb.w + i]; if m == 0 { continue; } if roi > 0 && roi < 31 && m >> 1 >= 1 << roi { m >>= roi; } let q = if k.rev { (m >> 1) as f32 } else { m as f32 * hs }; *v = if st[i] & NEG != 0 { -q } else { q }; } }
        } } } }
        for r in 1..=top { idwt(&mut a, w, &rs[r - 1], &rs[r], k.rev); } out.push((f.x0, f.y0, w, h, a));
    }
    if p.mct && out.len() >= 3 && out[0].4.len() == out[1].4.len() && out[0].4.len() == out[2].4.len() {
        let (a, b) = out.split_at_mut(1); let (b, c) = b.split_at_mut(1); let rev = p.cod[0].rev; for ((a, b), c) in a[0].4.iter_mut().zip(b[0].4.iter_mut()).zip(c[0].4.iter_mut()) { let (y, u, v) = (*a, *b, *c); if rev { let g = y - ((u + v) * 0.25).floor(); *a = v + g; *b = g; *c = u + g; } else { *a = y + 1.402 * v; *b = y - 0.344_136 * u - 0.714_136 * v; *c = y + 1.772 * u; } }
    }
    Some(out)
}

/* ---------- dòng mã ---------- */
fn cod(d: &[u8], prec: bool) -> Option<Cod> { let nl = *d.first()? as usize; if nl > 28 { return None; } let (w, h) = (*d.get(1)? as u32 + 2, *d.get(2)? as u32 + 2); if w > 10 || h > 10 || w + h > 12 { return None; } Some(Cod { nl, cbw: w, cbh: h, sty: *d.get(3)? as u32, rev: *d.get(4)? == 1, pp: if prec { d.get(5..6 + nl)?.iter().map(|v| (*v as u32 & 15, *v as u32 >> 4)).collect() } else { vec![] } }) }
fn qnt(d: &[u8]) -> Option<Qnt> { let s = *d.first()? as u32; let st = if s & 31 == 0 { d[1..].iter().map(|v| (*v as i32 >> 3, 0)).collect() } else { d[1..].chunks_exact(2).map(|v| (v[0] as i32 >> 3, (v[0] as i32 & 7) << 8 | v[1] as i32)).collect() }; Some(Qnt { sty: s & 31, guard: s as i32 >> 5, st }) }
/// Đoạn tham số ở đầu tệp hay đầu ô
fn param(m: u8, s: &[u8], p: &mut Par, n: usize, poc: &mut bool) -> Option<()> {
    let k = if n < 257 { 1 } else { 2 };
    match m {
        0x52 => { let f = *s.first()?; p.prog = *s.get(1)? as u32; p.lay = be(s, 2, 2)?; p.mct = *s.get(4)? == 1; let c = cod(&s[5..], f & 1 != 0)?; for i in 0..n { if !p.own[i] { p.cod[i] = c.clone(); } } }
        0x53 => { let c = be(s, 0, k)?; if c < n { p.cod[c] = cod(&s[k + 1..], s[k] & 1 != 0)?; p.own[c] = true; } }
        0x5c => { let q = qnt(s)?; for i in 0..n { if !p.qown[i] { p.q[i] = q.clone(); } } }
        0x5d => { let c = be(s, 0, k)?; if c < n { p.q[c] = qnt(&s[k..])?; p.qown[c] = true; } }
        0x5e => { let c = be(s, 0, k)?; if c < n { p.roi[c] = *s.get(k + 1)? as u32; } }
        0x5f => { if !*poc { p.poc.clear(); *poc = true; } for q in s.chunks_exact(5 + 2 * k) { let ce = be(q, 4 + k, k)?; p.poc.push([q[0] as usize, be(q, 1, k)?, be(q, 1 + k, 2)?, q[3 + k] as usize, if ce == 0 { 256 } else { ce }, q[4 + 2 * k] as usize]); } }
        _ => {}
    }
    Some(())
}
struct Tl { p: Option<Par>, d: Vec<u8>, hd: Vec<u8>, sep: bool, poc: bool }
fn stream(d: &[u8], pix: usize, max: usize, whole: bool) -> Result<Img, bool> {
    let e = false; if !d.starts_with(&[0xff, 0x4f]) { return Err(e); } let mut at = 2; let mut z: Option<Siz> = None; let mut p = Par::default(); let mut poc = false; let mut ppm: Vec<(u8, &[u8])> = vec![]; let mut pq: Option<(Vec<u8>, usize)> = None; let mut tl: std::collections::BTreeMap<usize, Tl> = Default::default();
    while let (Some(0xff), Some(&m)) = (d.get(at).copied(), d.get(at + 1)) {
        if m == 0xd9 { break; } let n = be(d, at + 2, 2).ok_or(e)?; let Some(s) = d.get(at + 4..at + 2 + n.max(2)) else { break };
        if m != 0x90 { match m {
            0x51 => { let g = |k: usize| be(s, 2 + k * 4, 4).ok_or(e); let c = be(s, 34, 2).ok_or(e)?; let v = Siz { x1: g(0)?, y1: g(1)?, x0: g(2)?, y0: g(3)?, tw: g(4)?, th: g(5)?, tx: g(6)?, ty: g(7)?, c: s.get(36..36 + c * 3).ok_or(e)?.chunks_exact(3).map(|q| Comp { prec: (q[0] as u32 & 127) + 1, sg: q[0] > 127, dx: q[1] as usize, dy: q[2] as usize }).collect() };
                if c == 0 || v.x1 <= v.x0 || v.y1 <= v.y0 || v.tw == 0 || v.th == 0 || v.tx > v.x0 || v.ty > v.y0 || v.tx.saturating_add(v.tw) <= v.x0 || v.ty.saturating_add(v.th) <= v.y0 || v.x1 > 1 << 28 || v.y1 > 1 << 28 || v.c.iter().any(|c| c.dx == 0 || c.dy == 0 || c.prec > 24) || (v.x1 - v.tx).div_ceil(v.tw) * (v.y1 - v.ty).div_ceil(v.th) > 65535 { return Err(e); }
                p = Par { cod: vec![Cod::default(); c], own: vec![false; c], q: vec![Qnt::default(); c], qown: vec![false; c], roi: vec![0; c], ..Par::default() }; z = Some(v); }
            0x60 => if s.len() > 1 { ppm.push((s[0], &s[1..])); },
            _ => if let Some(z) = &z { param(m, s, &mut p, z.c.len(), &mut poc).ok_or(e)?; }
        } at += 2 + n; continue; }
        // phần của ô
        let nc = z.as_ref().ok_or(e)?.c.len(); let (ti, len) = (be(s, 0, 2).ok_or(e)?, be(s, 2, 4).ok_or(e)?); let end = if len == 0 { d.len() } else { at.saturating_add(len).min(d.len()) }; let t = tl.entry(ti).or_insert(Tl { p: None, d: vec![], hd: vec![], sep: false, poc: false }); at += 2 + n; let mut ppt: Vec<(u8, &[u8])> = vec![];
        if !ppm.is_empty() && pq.is_none() { ppm.sort_by_key(|q| q.0); pq = Some((ppm.iter().flat_map(|q| q.1.iter().copied()).collect(), 0)); } if let Some((b, o)) = &mut pq { let l = be(b, *o, 4).unwrap_or(0).min(b.len()); t.hd.extend_from_slice(b.get(*o + 4..o.saturating_add(4 + l)).unwrap_or(&[])); *o = o.saturating_add(4 + l).min(b.len()); t.sep = true; }
        while d.get(at) == Some(&0xff) { let Some(&m) = d.get(at + 1) else { break }; if m == 0x93 { at += 2; break; } let Some(n) = be(d, at + 2, 2) else { break }; let Some(s) = d.get(at + 4..at + 2 + n.max(2)) else { break };
            if m == 0x61 { if s.len() > 1 { ppt.push((s[0], &s[1..])); } } else { let q = t.p.get_or_insert_with(|| { let mut q = p.clone(); if m != 0 { q.own = vec![false; nc]; q.qown = vec![false; nc]; } q }); param(m, s, q, nc, &mut t.poc).ok_or(e)?; } at += 2 + n; }
        if !ppt.is_empty() { ppt.sort_by_key(|q| q.0); t.sep = true; for q in ppt { t.hd.extend_from_slice(q.1); } } if at < end { t.d.extend_from_slice(&d[at..end]); } at = end.max(at);
    }
    let z = z.ok_or(e)?; if p.cod.iter().any(|c| c.cbw == 0) || p.q.iter().any(|q| q.st.is_empty()) { return Err(e); } let (mx, my) = (z.c.iter().map(|c| c.dx).min().unwrap_or(1), z.c.iter().map(|c| c.dy).min().unwrap_or(1)); let nl = p.cod.iter().map(|c| c.nl).min().unwrap_or(0);
    let size = |r: usize| (up(z.x1.div_ceil(mx), r) - up(z.x0.div_ceil(mx), r), up(z.y1.div_ceil(my), r) - up(z.y0.div_ceil(my), r)); let mut red = 0; if !whole { while red < nl && { let (w, h) = size(red + 1); w * h >= pix } { red += 1; } } let (w, h) = size(red); let n = z.c.len().min(8); if w == 0 || h == 0 || w * h > 1 << 28 || { let (w, h) = size(0); w.saturating_mul(h) > max } { return Err(e); }
    let prec: Vec<u32> = z.c[..n].iter().map(|c| c.prec.min(16)).collect(); let mut px = vec![0u16; w * h * n]; let nx = (z.x1 - z.tx).div_ceil(z.tw); let mut t1 = T1::new(); let mut any = false;
    for (ti, t) in &tl {
        let (i, j) = (ti % nx, ti / nx); let b = [(z.tx + i * z.tw).max(z.x0), (z.ty + j * z.th).max(z.y0), (z.tx + i * z.tw).saturating_add(z.tw).min(z.x1), (z.ty + j * z.th).saturating_add(z.th).min(z.y1)]; if b[2] <= b[0] || b[3] <= b[1] { continue; } let q = t.p.as_ref().unwrap_or(&p); if q.cod.iter().any(|c| c.nl < red) { return Err(true); }
        let Some(o) = tile(&z, q, b, &t.d, if t.sep { Some(&t.hd) } else { None }, red, &mut t1) else { continue }; any = true; let (ox, oy) = (up(z.x0.div_ceil(mx), red), up(z.y0.div_ceil(my), red)); let (ax, ay, bx, by) = (up(b[0].div_ceil(mx), red) - ox, up(b[1].div_ceil(my), red) - oy, up(b[2].div_ceil(mx), red) - ox, up(b[3].div_ceil(my), red) - oy);
        for (c, (cx, cy, cw, ch, a)) in o.iter().enumerate().take(n) { if *cw == 0 || *ch == 0 { continue; } let m = &z.c[c]; let (sh, mxv) = ((1u32 << (m.prec - 1)) as f32, ((1u32 << m.prec) - 1) as f32); let dn = m.prec.saturating_sub(16); let _ = m.sg; let (fx, fy) = (m.dx / mx, m.dy / my);
            for y in ay..by { let sy = ((y + oy) / fy).saturating_sub(*cy).min(ch - 1); let r = &a[sy * cw..(sy + 1) * cw]; for x in ax..bx { let v = if fx == 1 { r[(x + ox - cx).min(cw - 1)] } else { r[((x + ox) / fx).saturating_sub(*cx).min(cw - 1)] }; px[(y * w + x) * n + c] = (((v + sh + 0.5).floor().clamp(0.0, mxv)) as u32 >> dn) as u16; } } }
    }
    if !any { return Err(e); } Ok(Img { w, h, n, prec, px, cs: 0, alpha: None, pal: None })
}

/// pix: số điểm ảnh đủ dùng; ảnh lớn hơn nhiều thì bỏ bớt mức phân giải cao
/// max: quá ngần này điểm ảnh thì coi là tệp hỏng
pub fn decode(d: &[u8], pix: usize, max: usize) -> Option<Img> {
    let (mut cs, mut alpha, mut code, mut pc, mut map): (u32, Option<usize>, Option<&[u8]>, Option<(usize, Vec<u8>)>, Vec<(usize, u8, usize)>) = (0, None, None, None, vec![]);
    if d.starts_with(&[0xff, 0x4f]) { code = Some(d); } else {
        let mut q = vec![(0usize, d.len())]; while let Some((mut a, b)) = q.pop() { while a + 8 <= b { let mut l = be(d, a, 4)?; let ty = &d[a + 4..a + 8]; let mut h = 8; if l == 1 { l = be(d, a + 8, 8)?; h = 16; } let e = if l == 0 { b } else { a.saturating_add(l.max(h)).min(b) }; let s = d.get(a + h..e).unwrap_or(&[]);
            match ty {
                b"jp2h" => q.push((a + h, e)), b"jp2c" => if code.is_none() { code = Some(s); },
                b"colr" => if cs == 0 && s.first() == Some(&1) { cs = be(s, 3, 4).unwrap_or(0) as u32; },
                b"pclr" => if let (Some(n), Some(c)) = (be(s, 0, 2), be(s, 2, 1)) { if let Some(bs) = s.get(3..3 + c) { let mut v = vec![]; let mut o = 3 + c; for _ in 0..n { for b in bs { let k = (*b as usize & 127) + 1; let z = k.div_ceil(8); let t = be(s, o, z).unwrap_or(0); o += z; v.push((t * 255 / ((1usize << k) - 1).max(1)) as u8); } } if c > 0 { pc = Some((c, v)); } } },
                b"cmap" => map = s.chunks_exact(4).map(|q| ((q[0] as usize) << 8 | q[1] as usize, q[2], q[3] as usize)).collect(),
                b"cdef" => for q in s.get(2..).unwrap_or(&[]).chunks_exact(6) { if q[3] == 1 || q[3] == 2 { alpha = Some(q[1] as usize); } },
                _ => {} } a = e; } }
        if code.is_none() { code = d.windows(4).position(|w| w == [0xff, 0x4f, 0xff, 0x51]).map(|i| &d[i..]); }
    }
    let c = code?; let mut o = match stream(c, pix, max, false) { Err(true) => stream(c, pix, max, true).ok()?, r => r.ok()? }; if cs != 0 { o.cs = cs; } o.alpha = alpha.filter(|a| *a < o.n);
    if let Some((col, v)) = pc { let m: Vec<usize> = map.iter().filter(|q| q.1 == 1 && q.0 == 0).map(|q| q.2.min(col - 1)).collect(); let m = if m.is_empty() { (0..col).collect() } else { m }; o.pal = Some(Pal { col: m.len(), v: v.chunks_exact(col).flat_map(|r| m.iter().map(|k| r[*k]).collect::<Vec<_>>()).collect() }); }
    if o.cs == 18 && o.n >= 3 { let s = |v: u16, p: u32| (v as u32 * 255 / ((1 << p) - 1)) as u8; for q in o.px.chunks_exact_mut(o.n) { let c = crate::tiff::ycc(s(q[0], o.prec[0]), s(q[1], o.prec[1]), s(q[2], o.prec[2])); q[0] = c.0 as u16; q[1] = c.1 as u16; q[2] = c.2 as u16; } for k in 0..3 { o.prec[k] = 8; } o.cs = 16; }
    Some(o)
}
