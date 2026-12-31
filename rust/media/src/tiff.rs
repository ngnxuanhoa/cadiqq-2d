//! Đọc TIFF (trang đầu): không nén, CCITT một chiều / nhóm 3 / nhóm 4, LZW, Deflate, PackBits, JPEG;
//! dải hoặc ô vuông, 1–32 bit, xám, bảng màu, RGB, CMYK, YCbCr, các lớp màu chung hoặc rời.
use crate::{ccitt, jpeg, unz};

pub struct Pic { pub w: usize, pub h: usize, pub rgba: Vec<u8>, /** ảnh hai màu 1 bit: rgba là mặt nạ */ pub bi: bool }

struct Tags<'a> { d: &'a [u8], le: bool, t: Vec<(u16, usize, usize, usize)> } // thẻ, kiểu, số phần tử, vị trí
impl Tags<'_> {
    fn rd(&self, i: usize, n: usize) -> usize { let mut v = 0usize; for k in 0..n { v = v << 8 | *self.d.get(if self.le { i + n - 1 - k } else { i + k }).unwrap_or(&0) as usize; } v }
    fn find(&self, k: u16) -> Option<&(u16, usize, usize, usize)> { self.t.iter().find(|q| q.0 == k) }
    fn all(&self, k: u16) -> Vec<usize> { self.find(k).map_or(Vec::new(), |&(_, ty, n, at)| { let z = size(ty); (0..n).map(|i| if ty == 5 { let (a, b) = (self.rd(at + i * 8, 4), self.rd(at + i * 8 + 4, 4)); a / b.max(1) } else { self.rd(at + i * z, z) }).collect() }) }
    fn n(&self, k: u16, d: usize) -> usize { self.find(k).map_or(d, |&(_, ty, _, at)| self.rd(at, size(ty).min(4))) }
    fn raw(&self, k: u16) -> &[u8] { self.find(k).and_then(|&(_, ty, n, at)| self.d.get(at..at + n * size(ty))).unwrap_or(&[]) }
}
fn size(t: usize) -> usize { [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8].get(t).copied().unwrap_or(1).max(1) }

fn tags(d: &[u8]) -> Option<Tags<'_>> {
    let mut t = Tags { d, le: d.first()? == &0x49, t: Vec::new() };
    if t.rd(2, 2) != 42 { return None; }
    let o = t.rd(4, 4); let c = t.rd(o, 2); if o < 8 || o + 2 + c * 12 > d.len() { return None; }
    for i in 0..c { let a = o + 2 + i * 12; let (k, ty, n) = (t.rd(a, 2) as u16, t.rd(a + 2, 2), t.rd(a + 4, 4)); let len = size(ty).checked_mul(n)?; let at = if len <= 4 { a + 8 } else { t.rd(a + 8, 4) }; if at + len <= d.len() { t.t.push((k, ty, n, at)); } }
    Some(t)
}

/// lim: ảnh nhiều điểm hơn thì thu nhỏ theo số nguyên lần, lấy trung bình (bản quét khổ lớn)
pub fn decode(d: &[u8], lim: usize) -> Option<Pic> {
    let t = tags(d)?; let (w, h) = (t.n(256, 0), t.n(257, 0));
    let (bps, spp, cmp, ph) = (t.n(258, 1), t.n(277, 1), t.n(259, 1), t.n(262, 1));
    let (planar, pred, sf, fill) = (t.n(284, 1) == 2 && spp > 1, t.n(317, 1), t.n(339, 1), t.n(266, 1));
    if w == 0 || h == 0 || w > 1 << 20 || h > 1 << 20 || spp == 0 || spp > 16 || ![1, 2, 4, 8, 16, 32].contains(&bps) || !matches!(ph, 0..=3 | 5 | 6) { return None; }
    if (bps == 32 && sf != 3 && sf != 1) || (ph == 3 && bps > 8) || ((ph == 2 || ph == 6) && spp < 3) || (ph == 5 && spp < 4) { return None; }
    let tiled = t.find(322).is_some();
    let (cw, ch) = if tiled { (t.n(322, w), t.n(323, h)) } else { (w, t.n(278, h).min(h)) }; if cw == 0 || ch == 0 || cw > 1 << 20 || ch > 1 << 20 || cw * ch > 1 << 30 { return None; }
    let (off, cnt) = if tiled { (t.all(324), t.all(325)) } else { (t.all(273), t.all(279)) };
    let ojpeg = cmp == 6; let whole = ojpeg && t.find(513).is_some(); // JPEG kiểu cũ: cả ảnh là một tệp JPEG
    if off.is_empty() && !whole { return None; }
    let (nx, ny) = ((w + cw - 1) / cw, (h + ch - 1) / ch);
    let cm: Vec<u8> = t.all(320).iter().map(|v| (v >> 8) as u8).collect(); let cn = cm.len() / 3; if ph == 3 && cn < 1 << bps { return None; }
    let sub = t.all(530); let (hs, vs) = if ph == 6 && cmp != 7 && !ojpeg && !planar { (sub.first().copied().unwrap_or(2).clamp(1, 4), sub.get(1).copied().unwrap_or(2).clamp(1, 4)) } else { (1, 1) };
    let ex = t.n(338, 0); let ca = if ph == 5 { 4 } else if ph == 2 || ph == 6 { 3 } else { 1 }; let alpha = spp > ca && (ex == 1 || ex == 2);
    let mut jt = jpeg::Tables::default(); if cmp == 7 { let r = t.raw(347); if !r.is_empty() { jpeg::decode(r, &mut jt); } }

    let mut f = 1; while (w / f) * (h / f) > lim { f += 1; }
    let (ow, oh) = ((w + f - 1) / f, (h + f - 1) / f);
    let mut rgba = vec![if bps == 1 && spp == 1 && ph < 2 { 0 } else { 255u8 }; ow * oh * 4];
    let mut acc: Vec<u32> = if f > 1 { vec![0; ow * 5] } else { Vec::new() }; // chỉ thu nhỏ khi ảnh theo dải (từ trên xuống)
    if f > 1 && tiled && nx > 1 { acc = vec![0; ow * 5 * ((ch + f - 1) / f + 1)]; }
    let brev: Vec<u8> = if fill == 2 { (0..=255u8).map(|b| b.reverse_bits()).collect() } else { Vec::new() };
    let one = (whole).then(|| { let (a, n) = (t.n(513, 0), t.n(514, 0)); jpeg::decode(d.get(a..).map(|q| if n > 0 { &q[..n.min(q.len())] } else { q })?, &mut jpeg::Tables::default()) }).flatten();
    if whole && one.is_none() { return None; }
    let (ny, ch, nx, cw) = if whole { (1, h, 1, w) } else { (ny, ch, nx, cw) };
    let planes = if planar { spp } else { 1 }; let cs = if planar { 1 } else { spp }; let mut good = false;
    let bi = bps == 1 && spp == 1 && ph < 2; // ảnh hai màu: trả về mặt nạ (đen, độ đục = phần đen)
    let mut cnt_b = if bi && f > 1 { vec![0u16; ow * oh] } else { Vec::new() }; // số điểm đen gom vào mỗi điểm thu nhỏ
    let mut line = vec![0u8; w * 4];
    for cy in 0..ny {
        let y0 = cy * ch; let rows = if tiled { ch } else { ch.min(h - y0) };
        for cx in 0..nx {
            let x0 = cx * cw;
            // mẫu 8 bit (bảng màu: giữ số thứ tự) của mảnh này, spp số mỗi điểm
            let mut s = if bi { Vec::new() } else { vec![0u8; cw * rows * spp] }; let mut jp: Option<jpeg::Img> = None; let mut some = false;
            for p in 0..planes {
                if whole { break; }
                let k = p * nx * ny + cy * nx + cx; let Some(&o) = off.get(k) else { continue }; let n = cnt.get(k).copied().unwrap_or(d.len()); if o >= d.len() || n == 0 { continue; }
                let src = &d[o..(o + n).min(d.len())]; let rev; let src = if fill == 2 && cmp != 7 { rev = src.iter().map(|&b| brev[b as usize]).collect::<Vec<u8>>(); &rev[..] } else { src };
                if cmp == 7 {
                    let Some(j) = jpeg::decode(src, &mut jt.clone()) else { continue };
                    some = true;
                    if planar { for y in 0..rows.min(j.h) { for x in 0..cw.min(j.w) { s[(y * cw + x) * spp + p] = j.px[(y * j.w + x) * j.n]; } } } else { jp = Some(j); }
                    continue;
                }
                let row = if hs * vs > 1 { (cw + hs - 1) / hs * (hs * vs + 2) } else { (cw * cs * bps + 7) / 8 };
                let need = if hs * vs > 1 { row * ((rows + vs - 1) / vs) } else { row * rows };
                let buf; let b: &[u8] = match cmp {
                    1 => src,
                    2 | 3 | 4 => { if bps != 1 || spp != 1 { return None; }
                        let k = if cmp == 4 { -1 } else if cmp == 3 && t.n(292, 0) & 1 > 0 { 1 } else { 0 };
                        buf = ccitt::decode(src, &ccitt::Opt { k, w: cw, h: rows, align: cmp == 2 }).0; &buf }
                    5 => { if src.len() > 1 && src[0] == 0 && src[1] & 1 == 1 { return None; } buf = unz::lzw(src, 1, need); &buf }
                    8 | 32946 => { buf = unz::inflate(src, need); &buf }
                    32773 => { buf = unz::packbits(src, need); &buf }
                    _ => return None,
                };
                some |= !b.is_empty();
                if hs * vs > 1 { // YCbCr lấy thưa: từng cụm hs×vs điểm sáng rồi Cb, Cr
                    for y in 0..rows { for x in 0..cw {
                        let u = y / vs * row + x / hs * (hs * vs + 2); let g = |i: usize, d: u8| b.get(i).copied().unwrap_or(d); let o = (y * cw + x) * spp;
                        s[o] = g(u + y % vs * hs + x % hs, 255); s[o + 1] = g(u + hs * vs, 128); s[o + 2] = g(u + hs * vs + 1, 128);
                    } }
                    continue;
                }
                let mut fix; let b = if pred == 2 && (bps == 8 || bps == 16) {
                    fix = b.to_vec();
                    for r in fix.chunks_mut(row) {
                        if bps == 8 { for i in cs..r.len() { r[i] = r[i].wrapping_add(r[i - cs]); } }
                        else { let g = |r: &[u8], i: usize| if t.le { u16::from_le_bytes([r[i], r[i + 1]]) } else { u16::from_be_bytes([r[i], r[i + 1]]) }; let mut i = cs * 2; while i + 1 < r.len() { let v = g(r, i).wrapping_add(g(r, i - cs * 2)); let q = if t.le { v.to_le_bytes() } else { v.to_be_bytes() }; r[i] = q[0]; r[i + 1] = q[1]; i += 2; } }
                    }
                    &fix[..]
                } else if pred == 3 && bps == 32 && sf == 3 { // dấu phẩy động: các byte cùng bậc xếp liền nhau
                    fix = vec![0u8; b.len()];
                    for (r, o) in b.chunks(row).zip(fix.chunks_mut(row)) { let mut q = r.to_vec(); for i in cs..q.len() { q[i] = q[i].wrapping_add(q[i - cs]); } let m = q.len() / 4; for i in 0..m { for k in 0..4 { o[i * 4 + if t.le { 3 - k } else { k }] = q[k * m + i]; } } }
                    &fix[..]
                } else { b };
                if bi { // ảnh hai màu: đi thẳng từ bit, bỏ qua phần trắng (bản quét khổ lớn gần như toàn trắng)
                    let inv = if ph == 0 { 0u8 } else { 0xff }; good = true;
                    let vis = cw.min(w - x0);
                    for y in 0..rows.min(h - y0) {
                        let yy = y0 + y; let r = b.get(y * row..).unwrap_or(&[]); let o = yy / f * ow * 4;
                        for (i, &q) in r[..row.min(r.len())].iter().enumerate() {
                            let v = q ^ inv; if v == 0 { continue; }
                            for k in 0..8 { let x = i * 8 + k; if v & 0x80 >> k != 0 && x < vis { let t = o + (x0 + x) / f * 4 + 3; if f == 1 { rgba[t] = 255; } else { let c = &mut cnt_b[yy / f * ow + (x0 + x) / f]; *c = c.saturating_add(1); } } }
                        }
                    }
                    some = false; continue;
                }
                let white = if matches!(ph, 0 | 5) { 0 } else { 255 }; // phần thiếu: để trắng
                for y in 0..rows { for i in 0..cw * cs {
                    let at = y * row; let v = match bps {
                        8 => b.get(at + i).copied().unwrap_or(white),
                        16 => b.get(at + i * 2 + t.le as usize).copied().unwrap_or(white),
                        32 => { let r = at + i * 4; if r + 4 > b.len() { white } else { let q = [b[r], b[r + 1], b[r + 2], b[r + 3]]; if sf == 3 { let v = if t.le { f32::from_le_bytes(q) } else { f32::from_be_bytes(q) }; (v * 255.0 + 0.5) as u8 } else if t.le { q[3] } else { q[0] } } }
                        _ => { let bit = i * bps; match b.get(at + bit / 8) { None => white, Some(&q) => { let v = q >> (8 - bps - bit % 8) & ((1 << bps) - 1) as u8; if ph == 3 { v } else { (v as usize * 255 / ((1 << bps) - 1)) as u8 } } } }
                    };
                    s[(y * cw + i / cs) * spp + if planar { p } else { i % cs }] = v;
                } }
            }
            let jp = if whole { one.as_ref() } else { jp.as_ref() };
            if !some && jp.is_none() { continue; } good = true; 
            for y in 0..rows.min(h - y0) {
                let vis = cw.min(w - x0);
                for x in 0..vis {
                    let (q, n): (&[u8], usize) = if let Some(j) = jp { if y >= j.h || x >= j.w { line[x * 4..x * 4 + 4].fill(if bi { 0 } else { 255 }); continue; } (&j.px[(y * j.w + x) * j.n..], j.n) } else { (&s[(y * cw + x) * spp..], spp) };
                    let mut a = 255u8;
                    let (r, g, b) = match if jp.is_some() && n == 1 && ph != 0 { 1 } else if ph == 6 && n < 3 { 1 } else { ph } {
                        0 => (255 - q[0], 255 - q[0], 255 - q[0]),
                        1 => (q[0], q[0], q[0]),
                        3 => { let i = q[0] as usize; (cm[i], cm[cn + i], cm[2 * cn + i]) }
                        5 => cmyk(q[0], q[1], q[2], if n > 3 { q[3] } else { 0 }),
                        6 => ycc(q[0], q[1], q[2]),
                        _ => if n < 3 { (q[0], q[0], q[0]) } else { (q[0], q[1], q[2]) },
                    };
                    let (mut r, mut g, mut b) = (r, g, b);
                    if alpha && jp.is_none() { a = q[ca]; if ex == 1 && a > 0 { let u = |v: u8| (v as u32 * 255 / a as u32).min(255) as u8; r = u(r); g = u(g); b = u(b); } }
                    if bi { a = 255 - r; r = 0; g = 0; b = 0; }
                    line[x * 4] = r; line[x * 4 + 1] = g; line[x * 4 + 2] = b; line[x * 4 + 3] = a;
                }
                let yy = y0 + y;
                if f == 1 { let o = (yy * w + x0) * 4; rgba[o..o + vis * 4].copy_from_slice(&line[..vis * 4]); continue; }
                // cộng dồn; hết nhóm hàng thì chia trung bình
                let base = if acc.len() > ow * 5 { (yy / f - y0 / f) * ow * 5 } else { 0 };
                for x in 0..vis { let c = base + (x0 + x) / f * 5; for k in 0..4 { acc[c + k] += line[x * 4 + k] as u32; } acc[c + 4] += 1; }
                if acc.len() == ow * 5 && ((yy + 1) % f == 0 || yy + 1 == h) { flush(&mut acc[..], &mut rgba[yy / f * ow * 4..]); }
            }
        }
        if acc.len() > ow * 5 { // ô vuông: dồn cả hàng ô; hàng dở dang chuyển lên đầu cho hàng ô sau
            let end = (y0 + ch).min(h); let (a, b) = (y0 / f, end / f); let last = end == h; let m = if last { oh - a } else { b - a };
            for r in 0..m { flush(&mut acc[r * ow * 5..(r + 1) * ow * 5], &mut rgba[(a + r) * ow * 4..]); }
            if !last && end % f != 0 { let (p, q) = acc.split_at_mut(m * ow * 5); if m > 0 { p[..ow * 5].copy_from_slice(&q[..ow * 5]); q[..ow * 5].fill(0); } }
        }
    }
    for (i, &c) in cnt_b.iter().enumerate() { if c > 0 { let (x, y) = (i % ow, i / ow); let n = f.min(w - x * f) * f.min(h - y * f); rgba[i * 4 + 3] = (c as usize * 255 / n).min(255) as u8; } }
    if !good { return None; }
    Some(Pic { w: ow, h: oh, rgba, bi })
}
fn flush(a: &mut [u32], o: &mut [u8]) { for (c, q) in a.chunks_mut(5).zip(o.chunks_mut(4)) { if c[4] > 0 { for k in 0..4 { q[k] = ((c[k] + c[4] / 2) / c[4]) as u8; } } c.fill(0); } }
pub fn cmyk(c: u8, m: u8, y: u8, k: u8) -> (u8, u8, u8) { let f = |v: u8| ((255 - v as u32) * (255 - k as u32) / 255) as u8; (f(c), f(m), f(y)) }
pub fn ycc(y: u8, b: u8, r: u8) -> (u8, u8, u8) {
    let (y, b, r) = ((y as i32) << 16, b as i32 - 128, r as i32 - 128); let c = |v: i32| ((v + 32768) >> 16).clamp(0, 255) as u8;
    (c(y + 91881 * r), c(y - 22554 * b - 46802 * r), c(y + 116130 * b))
}
