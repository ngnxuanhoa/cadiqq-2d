//! Đối tượng OLE nhúng (OLE2FRAME): tệp ghép CFB → luồng "\x02OlePres…" → Windows Metafile → nét, vùng tô, chữ trong khung (gốc dưới trái).
//! Chuỗi trả về dạng byte: js/ole.js giải theo bảng mã của phông.
//! Ra (toEnts): 1, x y góc dưới trái, rộng, cao, có ảnh; rồi các đối tượng: 1 vùng tô: màu, số vòng, (n, x y…)… | 2 đa tuyến: kín, màu, n, x y… | 3 đoạn: màu, x1 y1 x2 y2 | 4 chữ: màu, x y, cao, góc, căn, bảng mã, n, tên phông…, n, chữ…
use std::rc::Rc;

/// Đọc số little-endian; None: ra ngoài dữ liệu
#[derive(Clone, Copy)]
struct B<'a>(&'a [u8]);
impl B<'_> {
    fn u16(&self, o: i64) -> Option<u16> { let o = usize::try_from(o).ok()?; self.0.get(o..o.checked_add(2)?).map(|b| u16::from_le_bytes([b[0], b[1]])) }
    fn i16(&self, o: i64) -> Option<f64> { self.u16(o).map(|v| v as i16 as f64) }
    fn u32(&self, o: i64) -> Option<u32> { let o = usize::try_from(o).ok()?; self.0.get(o..o.checked_add(4)?).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]])) }
    fn f64(&self, o: usize) -> Option<f64> { self.0.get(o..o + 8).map(|b| f64::from_le_bytes(b.try_into().unwrap())) }
}
const END: u32 = 0xfffffffa;

/// Các luồng của tệp ghép: tên, dữ liệu
fn streams(raw: &[u8]) -> Option<Vec<(Vec<u16>, Vec<u8>)>> {
    let b = B(raw); if raw.len() < 512 || raw[..4] != [0xd0, 0xcf, 0x11, 0xe0] { return None; }
    let (sh, msh) = (b.u16(30)? as u32 & 31, b.u16(32)? as u32 & 31); if !(7..=16).contains(&sh) { return None; } let (ss, mss) = (1usize << sh, 1i64 << msh);
    let (nfat, dir0, cutoff, mfat0, mut d, ndif) = (b.u32(44)? as usize, b.u32(48)?, b.u32(56)?, b.u32(60)?, b.u32(68)?, b.u32(72)?); let nsec = (raw.len() - 512) / ss; let nfat = nfat.min(nsec + 109);
    let sec = |i: u32| -> &[u8] { if (i as usize) < nsec { &raw[512 + i as usize * ss..512 + (i as usize + 1) * ss] } else { &[] } };
    let mut fs = Vec::new(); for k in 0..109 { if fs.len() >= nfat { break; } fs.push(b.u32(76 + k * 4)?); }
    let mut n = 0; while d < END && n < ndif && fs.len() < nfat { let x = B(sec(d)); let per = ss / 4 - 1; for k in 0..per { if fs.len() >= nfat { break; } fs.push(x.u32(k as i64 * 4)?); } d = x.u32(per as i64 * 4)?; n += 1; } // FAT dài hơn 109 khu
    let words = |x: &[u8]| -> Vec<u32> { x.chunks_exact(4).map(|q| u32::from_le_bytes([q[0], q[1], q[2], q[3]])).collect() };
    let mut fat = Vec::new(); for &s in &fs { let w = words(sec(s)); fat.extend_from_slice(&w); fat.resize(fat.len() + ss / 4 - w.len(), 0); }
    let chain = |mut s: u32, t: &[u32], lim: f64| -> Vec<u32> { let (mut o, mut seen) = (Vec::new(), vec![false; t.len()]); while s < END && (s as usize) < t.len() && !seen[s as usize] && (o.len() as f64) < lim { seen[s as usize] = true; o.push(s); s = t[s as usize]; } o };
    let read = |s: u32| -> Vec<u8> { let l = chain(s, &fat, nsec as f64); let mut o = vec![0; l.len() * ss]; for (i, &q) in l.iter().enumerate() { let x = sec(q); o[i * ss..i * ss + x.len()].copy_from_slice(x); } o };
    struct En { name: Vec<u16>, ty: u8, start: u32, size: usize }
    let dir = read(dir0); let mut es = Vec::new();
    for q in dir.chunks_exact(128) { let v = B(q); let nl = v.u16(64)?; if !(2..=64).contains(&nl) { continue; } let name = (0..).step_by(2).take_while(|&k| k + 2 < nl as i64).filter_map(|k| v.u16(k)).collect(); es.push(En { name, ty: q[66], start: v.u32(116)?, size: v.u32(120)? as usize }); }
    let mini = es.iter().find(|e| e.ty == 5).map_or(Vec::new(), |e| read(e.start)); let mfat = if mfat0 < END { words(&read(mfat0)) } else { Vec::new() }; let mut out: Vec<(Vec<u16>, Vec<u8>)> = Vec::new();
    for e in es { if e.ty != 2 { continue; }
        let mut data = if e.size >= cutoff as usize { read(e.start) } else { let l = chain(e.start, &mfat, mini.len() as f64 / mss as f64); let mut o = Vec::new(); for (i, &q) in l.iter().enumerate() { if o.len() >= e.size { break; } o.extend_from_slice(cut(&mini, q as i64 * mss, (q as i64 + 1) * mss)); o.resize(((i as i64 + 1) * mss).min(e.size as i64) as usize, 0); } o };
        data.truncate(e.size); match out.iter_mut().find(|q| q.0 == e.name) { Some(q) => q.1 = data, None => out.push((e.name, data)) } }
    Some(out)
}
/// Ảnh trình bày dạng metafile trong luồng OlePres (định dạng clipboard, thiết bị đích, aspect, lindex, advf, dự trữ, rộng, cao, cỡ, dữ liệu)
fn picture(p: &[u8]) -> Option<&[u8]> {
    if p.len() < 40 { return None; } let v = B(p); let mut o = 4i64; let m = v.u32(0)? as i32; if m == -1 || m == -2 { o += 4; } else if m > 0 { o += m as i64; } // định dạng chuẩn / tên định dạng
    let td = v.u32(o)? as i64; o += 4 + (td - 4).max(0) + 24; let n = v.u32(o)? as i64; o += 4; let (o, z) = (usize::try_from(o).ok()?, (o + n).min(p.len() as i64) as usize); let d = p.get(o..z)?;
    ((d.len() > 18 && (d[0] == 1 || d[0] == 2) && d[1] == 0 && d[2] == 9 && d[3] == 0) || (d.len() > 22 && d[..4] == [0xd7, 0xcd, 0xc6, 0x9a])).then_some(d)
}

type Q = (f64, f64);
struct Font<'a> { h: f64, esc: f64, cs: u8, face: &'a [u8] }
#[derive(Clone)]
enum Obj<'a> { Pen(u16, u32), Brush(u16, u32), Font(Rc<Font<'a>>), Other }
/// Trạng thái vẽ: bút (kiểu, màu), chổi, phông, màu chữ, căn chữ, màu nền, gốc và cỡ cửa sổ, vị trí bút
#[derive(Clone, Default)]
struct St<'a> { pen: Option<(u16, u32)>, brush: Option<(u16, u32)>, font: Option<Rc<Font<'a>>>, tc: u32, ta: u16, bk: u32, wo: Q, we: Option<Q>, cp: Q }
enum Pr<'a> { L(Vec<Q>, Option<(u16, u32)>), P(Vec<Vec<Q>>, Option<(u16, u32)>, Option<(u16, u32)>), T(Q, &'a [u8], Option<Rc<Font<'a>>>, u16, u32) }

/// WMF → đối tượng trong khung rộng fw, cao fh. Bỏ vùng tô trắng (giấy trắng), ảnh nhúng. None: dữ liệu hỏng
fn wmf(w: &[u8], fw: f64, fh: f64, out: &mut Vec<f64>) -> Option<()> {
    let b = B(w); let mut p = 0i64; let mut bounds = None; if b.u32(0)? == 0x9ac6cdd7 { bounds = Some((b.i16(6)?, b.i16(8)?, b.i16(10)?, b.i16(12)?)); p = 22; }
    let hdr = b.u16(p + 2)? as i64 * 2; p += if hdr != 0 { hdr } else { 18 }; let mut st = St { bk: 0xffffff, ..Default::default() }; let mut stack: Vec<St> = Vec::new(); let mut objs: Vec<Option<Obj>> = Vec::new(); let mut pr: Vec<Pr> = Vec::new();
    fn slot<'a>(o: &mut Vec<Option<Obj<'a>>>, x: Obj<'a>) { match o.iter().position(|q| q.is_none()) { Some(i) => o[i] = Some(x), None => o.push(Some(x)) } }
    let rect = |x: f64, y: f64, ww: f64, hh: f64| vec![vec![(x, y), (x + ww, y), (x + ww, y + hh), (x, y + hh)]];
    while p + 6 <= w.len() as i64 {
        let (size, f) = (b.u32(p)? as i64 * 2, b.u16(p + 4)?); if size < 6 || p + size > w.len() as i64 { break; } let a = p + 6; let i = |k: i64| b.i16(a + k * 2); let u = |k: i64| b.u16(a + k * 2); let c3 = |k: i64| b.u32(a + k * 2).map(|c| c & 0xffffff); let solid = |s: &St| s.brush.filter(|q| q.0 == 0).map(|q| q.1);
        match f {
            0x0000 => break, // EOF
            0x020b => st.wo = (i(1)?, i(0)?), // SetWindowOrg
            0x020c => st.we = Some((i(1)?, i(0)?)), // SetWindowExt
            0x020f => st.wo = (st.wo.0 + i(1)?, st.wo.1 + i(0)?), // OffsetWindowOrg
            0x0209 => st.tc = c3(0)?, 0x0201 => st.bk = c3(0)?, 0x0102 => { u(0)?; } 0x012e => st.ta = u(0)?, // SetTextColor, SetBkColor, SetBkMode, SetTextAlign
            0x001e => stack.push(st.clone()), // SaveDC
            0x0127 => { let n = i(0)?; for _ in 0..(if n >= 0.0 { 1 } else { -n as usize }) { match stack.pop() { Some(s) => st = s, None => break } } } // RestoreDC
            0x02fa => { i(1)?; slot(&mut objs, Obj::Pen(u(0)? & 15, c3(3)?)) } // CreatePenIndirect
            0x02fc => slot(&mut objs, Obj::Brush(u(0)?, c3(1)?)), // CreateBrushIndirect
            0x02fb => { i(4)?; let q = cut(w, a + 18, (a + size - 6).min(a + 50)); let n = q.iter().position(|&c| c == 0).unwrap_or(q.len()); slot(&mut objs, Obj::Font(Rc::new(Font { h: i(0)?, esc: i(2)?, cs: w.get(a as usize + 13).copied().unwrap_or(0), face: &q[..n] }))) } // CreateFontIndirect: cao, rộng, góc, hướng, đậm, …, bảng mã (13), …, tên phông (18)
            0x00f7 | 0x01f9 | 0x0142 | 0x06ff => slot(&mut objs, Obj::Other), // bảng màu, chổi mẫu, vùng: giữ chỗ trong bảng đối tượng
            0x012d => match objs.get(u(0)? as usize) { Some(Some(Obj::Pen(s, c))) => st.pen = Some((*s, *c)), Some(Some(Obj::Brush(s, c))) => st.brush = Some((*s, *c)), Some(Some(Obj::Font(f))) => st.font = Some(f.clone()), _ => {} }, // SelectObject
            0x01f0 => if let Some(o) = objs.get_mut(u(0)? as usize) { *o = None; }, // DeleteObject
            0x0214 => st.cp = (i(1)?, i(0)?), // MoveTo
            0x0213 => { let q = (i(1)?, i(0)?); pr.push(Pr::L(vec![st.cp, q], st.pen)); st.cp = q; } // LineTo
            0x0325 | 0x0324 => { let n = i(0)?.max(0.0) as i64; let l = (0..n).map(|k| Some((i(1 + k * 2)?, i(2 + k * 2)?))).collect::<Option<Vec<Q>>>()?; pr.push(if f == 0x0324 { Pr::P(vec![l], st.pen, st.brush) } else { Pr::L(l, st.pen) }); } // Polyline / Polygon
            0x0538 => { let n = u(0)? as i64; let mut o = 1 + n; let mut l = Vec::new(); for k in 0..n { let c = u(1 + k)? as i64; l.push((0..c).map(|k| Some((i(o + k * 2)?, i(o + k * 2 + 1)?))).collect::<Option<Vec<Q>>>()?); o += c * 2; } pr.push(Pr::P(l, st.pen, st.brush)); } // PolyPolygon
            0x041b => { let (d, r, t, l) = (i(0)?, i(1)?, i(2)?, i(3)?); pr.push(Pr::P(vec![vec![(l, t), (r, t), (r, d), (l, d)]], st.pen, st.brush)); } // Rectangle
            0x061d => { let rop = b.u32(a)?; let (hh, ww, y, x) = (i(2)?, i(3)?, i(4)?, i(5)?); let c = match rop { 0x00ff0062 => Some(0xffffff), 0x42 => Some(0), _ => solid(&st) }; if let Some(c) = c { pr.push(Pr::P(rect(x, y, ww, hh), None, Some((0, c)))); } } // PatBlt: tô bằng chổi đang chọn (Excel: nền ô, đường lưới mảnh)
            0x0940 | 0x0b41 => { // DIBBitBlt / DIBStretchBlt không kèm ảnh = tô hình chữ nhật bằng chổi
                let k = if f == 0x0940 { 5 } else { 6 }; if size == if f == 0x0940 { 24 } else { 28 } { let rop = b.u32(a)?; let (hh, ww, y, x) = (i(k)?, i(k + 1)?, i(k + 2)?, i(k + 3)?); let c = match rop { 0x00ff0062 => Some(0xffffff), 0x42 => Some(0), 0x00f00021 => solid(&st), _ => None }; if let (Some(c), true) = (c, hh != 0.0 && ww != 0.0) { pr.push(Pr::P(rect(x, y, ww, hh), None, Some((0, c)))); } }
            }
            0x0a32 | 0x0521 => { // ExtTextOut / TextOut
                let (q, s): (Q, &[u8]) = if f == 0x0a32 {
                    let (y, x, n, opt) = (i(0)?, i(1)?, i(2)?, u(3)?); let mut o = a + 8; if opt & 6 != 0 { if opt & 2 != 0 { let (l, t, r, d) = (i(4)?, i(5)?, i(6)?, i(7)?); pr.push(Pr::P(vec![vec![(l, t), (r, t), (r, d), (l, d)]], None, Some((0, st.bk)))); } o += 8; } ((x, y), cut(w, o, o + n.max(0.0) as i64))
                } else { let n = i(0)? as i64; let o = a + 2 + n + (n & 1); ((b.i16(o + 2)?, b.i16(o)?), cut(w, a + 2, a + 2 + n)) };
                pr.push(Pr::T(if st.ta & 1 != 0 { st.cp } else { q }, s, st.font.clone(), st.ta, st.tc)); // TA_UPDATECP
            }
            _ => {} // ảnh nhúng (StretchDIB...), vùng cắt, Escape: bỏ qua
        }
        p += size;
    }
    // khung logic → khung OLE: ưu tiên SetWindowExt, rồi khung của tiêu đề "placeable"
    let (x0, y0, lw, lh) = match (st.we, bounds) { (Some((x, y)), _) if x != 0.0 && y != 0.0 => (st.wo.0, st.wo.1, x, y), (_, Some((l, t, r, d))) => (l, t, r - l, d - t), _ => return Some(()) };
    let (kx, ky) = (fw / lw, -fh / lh); let m = |q: Q| ((q.0 - x0) * kx, fh + (q.1 - y0) * ky); let ks = ky.abs(); // y logic hướng xuống
    let put = |o: &mut Vec<f64>, l: &[Q]| { o.push(l.len() as f64); for &q in l { let q = m(q); o.extend([q.0, q.1]); } };
    for q in &pr {
        match q {
            Pr::P(ls, pen, br) => {
                if let Some((0, c)) = br { if *c != 0xffffff { let g: Vec<&Vec<Q>> = ls.iter().filter(|l| l.len() >= 3).collect(); if !g.is_empty() { out.extend([1.0, *c as f64, g.len() as f64]); for l in g { put(out, l); } } } } // vùng tô (trắng = nền giấy: bỏ)
                if let Some((s, c)) = pen { if *s != 5 { for l in ls { if l.len() >= 2 { out.extend([2.0, 1.0, *c as f64]); put(out, l); } } } }
            }
            Pr::L(l, pen) => { let Some((s, c)) = pen else { continue }; if *s == 5 || l.len() < 2 { continue; } if l.len() == 2 { let (a, b) = (m(l[0]), m(l[1])); out.extend([3.0, *c as f64, a.0, a.1, b.0, b.1]); } else { out.extend([2.0, 0.0, *c as f64]); put(out, l); } }
            Pr::T(q, s, f, ta, c) => {
                let (h, esc, cs, face) = f.as_ref().map_or((-12.0, 0.0, 0, &[][..]), |f| (f.h, f.esc, f.cs, f.face)); let fh = (if h == 0.0 { 12.0 } else { h }).abs() * ks; // chiều cao chữ hoa ≈ 0,72 em
                let mut a = m(*q); match ta & 24 { 0 => a.1 -= (if h < 0.0 { 0.9 } else { 0.75 }) * fh, 8 => a.1 += 0.21 * fh, _ => {} } // 0: đỉnh ô chữ, 8: đáy, 24: đường chân chữ
                out.extend([4.0, *c as f64, a.0, a.1, (if h < 0.0 { 0.72 } else { 0.58 }) * fh, esc * std::f64::consts::PI / 1800.0, if ta & 6 == 6 { 1.0 } else if ta & 6 == 2 { 2.0 } else { 0.0 }, cs as f64]); for s in [face, s] { out.push(s.len() as f64); out.extend(s.iter().map(|&b| b as f64)); }
            }
        }
    }
    Some(())
}
/// Như subarray của JS: ra ngoài thì cắt bớt
fn cut(w: &[u8], a: i64, z: i64) -> &[u8] { let n = w.len() as i64; let (a, z) = (a.clamp(0, n), z.clamp(0, n)); if z <= a { &[] } else { &w[a as usize..z as usize] } }

/// Dữ liệu OLE2FRAME: [2 byte][4 góc × 3 số thực][…][tệp ghép CFB]
pub fn run(b: &[u8], out: &mut Vec<f64>) {
    out.clear(); if b.len() < 98 { return; } let v = B(b); let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for k in 0..4 { let (x, y) = (v.f64(2 + k * 24).unwrap(), v.f64(10 + k * 24).unwrap()); if !x.is_finite() || !y.is_finite() { return; } x0 = x0.min(x); x1 = x1.max(x); y0 = y0.min(y); y1 = y1.max(y); }
    let (w, h) = (x1 - x0, y1 - y0); if !(w > 0.0 && h > 0.0) { return; } let at = b.windows(8).take(4096).position(|q| q[..6] == [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]);
    let s = at.and_then(|k| streams(&b[k..])).unwrap_or_default(); let pic = s.iter().filter(|q| q.0.len() == 11 && q.0[0] == 2 && q.0[1..8].iter().zip(b"OlePres").all(|(a, b)| *a == *b as u16) && q.0[8..].iter().all(|c| (48..58).contains(c))).find_map(|q| picture(&q.1));
    out.extend([1.0, x0, y0, w, h, pic.is_some() as u8 as f64]); if let Some(p) = pic { if wmf(p, w, h, out).is_none() { out.truncate(6); } }
}
/// 8 byte rộng, 8 byte cao, rồi WMF → các đối tượng
pub fn run_wmf(b: &[u8], out: &mut Vec<f64>) { out.clear(); if b.len() > 16 { let v = B(b); let (w, h) = (v.f64(0).unwrap(), v.f64(8).unwrap()); if wmf(&b[16..], w, h, out).is_none() { out.clear(); } } }
