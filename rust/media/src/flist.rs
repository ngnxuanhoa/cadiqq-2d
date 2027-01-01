//! Nhận diện tệp phông để lập danh sách phông của máy (hộp STYLE): họ phông, dáng, đậm, nghiêng của TrueType / OpenType (cả .ttc), loại của tệp SHX.
//! Không đọc trọn tệp: bộ gọi đưa vài đoạn của tệp, hàm này trả về đoạn còn thiếu hoặc kết quả.
//! Vào: các đoạn nối nhau [vị trí u32, độ dài u32, dữ liệu]. Ra: "?vị trí,độ dài" mỗi dòng (cần đọc thêm), hoặc
//! "T\thọ\tdáng\tđậm\tnghiêng\tmã 1071 (chưa kể đậm, nghiêng)\ttên đầy đủ\thọ gốc\tđộ đậm" cho từng phông, "S\tloại" cho SHX; rỗng: không phải phông.

struct Src<'a> { ch: Vec<(usize, &'a [u8])>, need: Vec<(usize, usize)> }
impl<'a> Src<'a> {
    fn new(d: &'a [u8]) -> Src<'a> {
        let mut ch = Vec::new(); let mut i = 0;
        while i + 8 <= d.len() { let r = |k: usize| u32::from_le_bytes([d[k], d[k + 1], d[k + 2], d[k + 3]]) as usize; let (o, n) = (r(i), r(i + 4)); i += 8; let e = i.saturating_add(n).min(d.len()); ch.push((o, &d[i..e])); i = e; }
        Src { ch, need: Vec::new() }
    }
    /// Đoạn [o, o + n) của tệp; chưa có thì ghi vào danh sách cần đọc
    fn get(&mut self, o: usize, n: usize) -> Option<&'a [u8]> {
        for (a, b) in &self.ch { if o >= *a && o - *a <= b.len() && n <= b.len() - (o - *a) { return Some(&b[o - *a..o - *a + n]); } }
        self.need.push((o, n)); None
    }
}
fn u16b(d: &[u8], i: usize) -> usize { if i + 2 <= d.len() { (d[i] as usize) << 8 | d[i + 1] as usize } else { 0 } }
fn u32b(d: &[u8], i: usize) -> usize { u16b(d, i) << 16 | u16b(d, i + 2) }

/// Tên số id trong bảng name: ưu tiên tiếng Anh (Windows), rồi Mac, rồi ngôn ngữ khác
fn name(t: &[u8], id: usize) -> String {
    let (n, so) = (u16b(t, 2), u16b(t, 4)); let mut best = (0, String::new());
    for k in 0..n {
        let r = 6 + k * 12; if r + 12 > t.len() { break; } if u16b(t, r + 6) != id { continue; }
        let (pl, lang, len, off) = (u16b(t, r), u16b(t, r + 4), u16b(t, r + 8), so + u16b(t, r + 10)); let Some(s) = t.get(off..off.saturating_add(len)) else { continue };
        let sc = match pl { 3 if lang == 0x409 => 4, 1 if lang == 0 => 3, 0 => 2, 3 => 1, _ => 0 }; if sc <= best.0 { continue; }
        let v: String = if pl == 1 { s.iter().map(|&c| if (32..127).contains(&c) { c as char } else { ' ' }).collect() } else { char::decode_utf16(s.chunks_exact(2).map(|c| (c[0] as u16) << 8 | c[1] as u16)).map(|c| c.unwrap_or('\u{fffd}')).collect() };
        let v: String = v.chars().map(|c| if c.is_control() { ' ' } else { c }).collect(); if !v.trim().is_empty() { best = (sc, v.trim().to_string()); }
    }
    best.1
}
/// Kiểu họ phông và bước chữ của GDI (4 bit cao, 2 bit thấp) suy từ PANOSE; bộ ký tự 2 cho phông ký hiệu (khớp mã 1071 AutoCAD 2026 ghi cho 306 phông)
fn pitch(os: &[u8]) -> usize {
    let p = |k: usize| os.get(32 + k).copied().unwrap_or(0); let fixed = p(0) == 2 && p(3) == 9;
    let fam = match p(0) { 0 => 0, 2 if fixed => 0x30, 3 => 0x40, 4 => 0x50, 2 if (11..=15).contains(&p(1)) => 0x20, _ if p(1) >= 2 => 0x10, _ => 0 };
    fam | if fixed { 1 } else { 2 } | if u16b(os, 64) >= 0xf000 { 2 << 8 } else { 0 }
}
fn sfnt(s: &mut Src) -> String {
    let mut out = String::new(); let Some(h) = s.get(0, 12) else { return out };
    let at: Vec<usize> = if &h[..4] == b"ttcf" { let n = u32b(h, 8).min(64); match s.get(12, n * 4) { Some(t) => (0..n).map(|k| u32b(t, k * 4)).collect(), None => return out } } else { vec![0] };
    for o in at {
        let Some(h) = s.get(o, 12) else { continue }; let n = u16b(h, 4).min(256); let Some(dir) = s.get(o + 12, n * 16) else { continue };
        let tb = |tag: &[u8]| (0..n).find(|k| &dir[k * 16..k * 16 + 4] == tag).map(|k| (u32b(dir, k * 16 + 8), u32b(dir, k * 16 + 12)));
        let Some((no, nl)) = tb(b"name") else { continue }; let nm = s.get(no, nl.min(1 << 18)); let os = match tb(b"OS/2") { Some((a, l)) => s.get(a, l.min(78)), None => Some(&[][..]) }; let hd = match tb(b"head") { Some((a, l)) => s.get(a, l.min(54)), None => Some(&[][..]) };
        let (Some(nm), Some(os), Some(hd)) = (nm, os, hd) else { continue }; let fam = name(nm, 1); if fam.is_empty() { continue; }
        let (fs, ms) = (u16b(os, 62), u16b(hd, 44)); let (b, i) = if os.len() >= 64 { (fs >> 5 & 1, fs & 1) } else { (ms & 1, ms >> 1 & 1) };
        let wt = if os.len() >= 6 { u16b(os, 4) } else { 400 }; let mut root = name(nm, 16); if root.is_empty() { root = fam.clone(); }
        out += &format!("T\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\n", fam, name(nm, 2), b, i, pitch(os), name(nm, 4), root, wt);
    }
    out
}
/// Tệp SHX: shapes (phông nét), unifont, bigfont; form = tệp hình cho kiểu đường, không phải phông (không có mục số 0)
fn shx(s: &mut Src) -> String {
    let Some(h) = s.get(0, 24) else { return String::new() }; let t = String::from_utf8_lossy(h).to_ascii_lowercase();
    let kind = if t.contains(" unifont ") { "unifont" } else if t.contains(" bigfont ") { "bigfont" } else if t.contains(" shapes ") { "shapes" } else { return String::new() };
    if kind == "shapes" {
        let Some(e) = h.iter().position(|&c| c == 0x1a) else { return String::new() }; let le = |d: &[u8], i: usize| d[i] as usize | (d[i + 1] as usize) << 8;
        let Some(q) = s.get(e + 5, 2) else { return String::new() }; let n = le(q, 0); let Some(ix) = s.get(e + 7, n * 4) else { return String::new() };
        if !(0..n).any(|k| le(ix, k * 4) == 0) { return "S\tform\n".into(); }
    }
    format!("S\t{}\n", kind)
}
pub fn run(d: &[u8]) -> String {
    let mut s = Src::new(d); let Some(h) = s.get(0, 12) else { return String::new() };
    let out = if h.starts_with(b"AutoCAD-86") { shx(&mut s) } else if [&b"ttcf"[..], b"OTTO", b"true", &[0, 1, 0, 0]].contains(&&h[..4]) { sfnt(&mut s) } else { String::new() };
    if s.need.is_empty() { out } else { s.need.sort(); s.need.dedup(); s.need.iter().map(|(a, b)| format!("?{},{}\n", a, b)).collect() }
}
