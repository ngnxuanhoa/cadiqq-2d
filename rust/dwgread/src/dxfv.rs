//! Ghi DXF 2000, 2004, 2007, 2010, 2013 từ băng của bộ ghi DXF 2018: bỏ hoặc đổi các mã mà đời cũ chưa có.
//! Danh sách mã lấy từ việc so các đời DXF do ODA File Converter ghi ra từ cùng một bản vẽ.
//! Phần đổi cả cách tính (vùng ACIS, thuộc tính nhiều dòng, điểm đi qua của spline…) do js/dxf2018.js chọn theo đời từ đầu.

use crate::dxfw::{num, int_str};
use crate::entw::{Sink, P};
use std::fmt::Write;

/// Một bản ghi (từ mã 0 tới trước mã 0 kế tiếp) chờ xét; chữ nằm chung trong `s`
struct Old<'a> { v: u32, o: &'a mut Vec<u8>, rec: Vec<(i32, usize, usize)>, s: String }

/// Số chữ dài nhất của một dòng chữ
const MAXL: usize = 250;
/// 2000, 2004 không có Unicode: ký tự ngoài ASCII → \U+XXXX
fn esc(t: &str) -> String {
    let mut o = String::with_capacity(t.len() + 16); let mut b = [0u16; 2];
    for c in t.chars() { if c.is_ascii() { o.push(c); } else { for u in c.encode_utf16(&mut b) { let _ = write!(o, "\\U+{:04X}", u); } } }
    o
}
/// Cắt chữ thành khúc ≤ `MAXL`, không cắt giữa \U+XXXX hay giữa một mã định dạng hai ký tự
fn cut(t: &str) -> Vec<&str> {
    let (b, mut out, mut a) = (t.as_bytes(), Vec::new(), 0);
    while b.len() - a > MAXL {
        let (mut i, mut e) = (a, a);
        while i < b.len() { let n = if b[i] == b'\\' { if b[i + 1..].starts_with(b"U+") { 7 } else { 2 } } else if b[i] == b'^' && i + 1 < b.len() && b[i + 1].is_ascii() { 2 } else { 1 }; if i + n - a > MAXL { break; } i += n; if i >= b.len() || b[i] < 0x80 || b[i] >= 0xc0 { e = i.min(b.len()); } }
        if e <= a || !t.is_char_boundary(e) { e = a + MAXL; while !t.is_char_boundary(e) { e -= 1; } }
        out.push(&t[a..e]); a = e;
    }
    out.push(&t[a..]); out
}

impl Old<'_> {
    /// Một cặp mã của tệp
    fn line(&mut self, c: i32, t: &str) { let _ = std::io::Write::write_fmt(self.o, format_args!("{:>3}\r\n{}\r\n", c, t)); }
    /// Mã `c` trong phần `sub` của bản ghi `ty` có từ đời nào
    fn since(ty: &str, sub: &str, c: i32) -> u32 {
        match (ty, sub, c) {
            (_, "AcDbEntity", 420 | 430 | 440) | ("LAYER" | "MLINESTYLE", _, 420 | 430 | 440) => 18,
            ("LAYER", _, 347) => 21, ("LAYER", _, 348) => 32,
            ("CLASS", _, 91) => 18, ("MATERIAL", _, 93 | 94 | 148 | 468) => 21,
            (_, "AcDbPlotSettings", 76..=78) => 18,
            ("BLOCK_RECORD", "AcDbBlockTableRecord", 70 | 280 | 281) => 21,
            ("DIMENSION", "AcDbDimension", 280) => 24, ("DIMENSION", "AcDbDimension", 73..=75) => 21,
            ("ATTRIB" | "ATTDEF", "AcDbAttribute" | "AcDbAttributeDefinition", 280) => 21,
            ("HATCH", "AcDbHatch", 63 | 421 | 450..=453 | 460..=463 | 470) => 18,
            ("MTEXT", "AcDbMText", 45 | 63 | 90 | 421 | 441) => 18, ("MTEXT", "AcDbMText", 46) => 21,
            ("LWPOLYLINE", "AcDbPolyline", 91) => 24,
            ("VIEWPORT", "AcDbViewport", 170) => 18, ("VIEWPORT" | "VPORT", _, 61 | 63 | 141 | 142 | 282 | 292 | 348 | 421) => 21,
            ("IMAGE" | "WIPEOUT", _, 290) => 24,
            ("DIMSTYLE", "AcDbDimStyleTableRecord", 49 | 50 | 69 | 90 | 290 | 345..=347) => 21,
            ("MULTILEADER", "AcDbMLeader", 270..=273) | ("MLEADERSTYLE", _, 179 | 271..=273) => 24, ("MLEADERSTYLE", _, 298) => 27,
            _ => 0,
        }
    }
    fn flush(&mut self) {
        if self.rec.is_empty() { return; }
        let (rec, s, v) = (std::mem::take(&mut self.rec), std::mem::take(&mut self.s), self.v);
        let t = |k: usize| &s[rec[k].1..rec[k].2]; let n = rec.len(); let ty = t(0);
        let (mut sub, mut xd, mut nest) = ("", false, false); let mut text = String::new(); // MTEXT: nối các dòng 3 … 1 rồi chia lại
        if v < 24 { if let Some(cls) = match ty { "TABLESTYLE" => Some("AcDbTableStyle"), "ACAD_TABLE" => Some("AcDbTable"), "FIELD" => Some("AcDbField"), "TABLECONTENT" => Some("AcDbLinkedData"), "DATALINK" => Some("AcDbDataLink"), _ => None } {
            if let Some(a) = (0..n).find(|&k| rec[k].0 == 100 && t(k) == cls) {
                for k in 0..a { let c = rec[k].0; if v >= Self::since(ty, "AcDbEntity", c) { self.put(c, t(k)); } }
                let e = (a..n).find(|&k| rec[k].0 == 1001).unwrap_or(n); let p: Vec<(i32, crate::dwgw::V)> = (a..e).map(|k| (rec[k].0, crate::dwgw::V::S(t(k).to_string()))).collect();
                self.put(100, t(a)); for (c, x) in crate::tbc::old_dxf(ty, &p, v) {
                    let x = match x { crate::dwgw::V::S(s) => s, crate::dwgw::V::N(x) => { let mut s = String::new(); if matches!(c, 10..=59 | 110..=149 | 210..=239) { num(x, &mut s) } else { int_str(x, &mut s) } s } };
                    let m = match (ty, c) { (_, 302) => 303, ("FIELD", 2) => 3, ("ACAD_TABLE", 1) => 3, (_, 1) => 2, _ => 0 };
                    if m == 0 || v >= 21 { self.put(c, &x); } else { let s = esc(&x); let p = cut(&s); let z = p.len() - 1; for (i, q) in p.iter().enumerate() { self.line(if i < z { m } else { c }, q); } }
                }
                for k in e..n { self.put(rec[k].0, t(k)); } return;
            }
        } }
        let last295 = if ty == "MULTILEADER" && v < 27 { rec.iter().rposition(|r| r.0 == 295) } else { None };
        let mut k = 0;
        while k < n {
            let (c, x) = (rec[k].0, t(k));
            if c == 9 { // biến đầu tệp: tên rồi các giá trị
                let mut e = k + 1; while e < n && rec[e].0 != 9 { e += 1; }
                match x {
                    "$ACADVER" => { self.line(9, x); self.line(1, match v { 15 => "AC1015", 18 => "AC1018", 21 => "AC1021", 24 => "AC1024", _ => "AC1027" }); }
                    "$ACADMAINTVER" => { self.line(9, x); self.line(70, match v { 15 => "6", 18 => "0", 21 => "25", 24 => "6", _ => "105" }); }
                    "$XCLIPFRAME" | "$SORTENTS" | "$HIDETEXT" | "$DIMASSOC" | "$PROJECTNAME" | "$TITLE" | "$SUBJECT" | "$AUTHOR" | "$KEYWORDS" | "$COMMENTS" | "$REVISIONNUMBER" | "$HYPERLINKBASE" | "$CUSTOMPROPERTYTAG" | "$CUSTOMPROPERTY" if v < 18 => {}
                    "$XCLIPFRAME" if v < 24 => { self.line(9, x); self.line(290, if k + 1 < e && t(k + 1).trim() != "0" { "1" } else { "0" }); }
                    _ => for q in k..e { self.put(rec[q].0, t(q)); }
                }
                k = e; continue;
            }
            k += 1;
            if c == 100 { sub = x; } else if c == 101 && matches!(ty, "MTEXT" | "ATTRIB" | "ATTDEF") { // phần "Embedded Object" chỉ 2018 có
                while k < n && rec[k].0 != 1001 { k += 1; } continue;
            } else if c == 1001 { xd = true; }
            if !xd {
                if ty == "MULTILEADER" && v < 24 { // thuộc tính riêng của từng nhánh
                    if c == 304 && x.starts_with("LEADER_LINE") { nest = true; } else if c == 305 { nest = false; } else if nest && matches!(c, 170 | 92 | 340 | 171 | 40 | 341 | 93) { continue; }
                }
                if Some(k - 1) == last295 || v < Self::since(ty, sub, c) { continue; }
                if v < 21 && ty == "DIMSTYLE" && c == 70 && k >= 2 && rec[k - 2].0 == 69 { continue; } // DIMTFILLCLR
                if ty == "MTEXT" && sub == "AcDbMText" && (c == 3 || c == 1) && v < 21 {
                    text.push_str(x); if c == 3 { continue; }
                    let e = esc(&text); let p = cut(&e); let m = p.len() - 1; for (i, q) in p.iter().enumerate() { self.line(if i < m { 3 } else { 1 }, q); } text.clear(); continue;
                }
            }
            self.put(c, x);
        }
    }
    fn put(&mut self, c: i32, x: &str) {
        if self.v >= 21 || x.is_ascii() { self.line(c, x); return; }
        let e = esc(x); if c == 1000 { for q in cut(&e) { self.line(c, q); } } else { self.line(c, &e); }
    }
}
impl Sink for Old<'_> {
    fn g(&mut self, c: i32, v: P) {
        if c == 0 { self.flush(); }
        let a = self.s.len(); let s = &mut self.s;
        match v {
            P::R(x) => num(x, s),
            P::I(x) => if x.is_finite() && x.abs() < 1e21 { int_str(x, s) } else { s.push_str(&crate::dwgw::js_str(x)) },
            P::W(w) => crate::dxfw::caret(w, s),
            P::C(w) => for c in char::decode_utf16(w.iter().copied()) { let c = c.unwrap_or('\u{FFFD}'); s.push(if (c as u32) < 32 { ' ' } else { c }); },
            P::A(w) => s.push_str(w),
            P::H(h) => { let _ = write!(s, "{:X}", h as u64); }
        }
        self.rec.push((c, a, self.s.len()));
    }
}

/// Như dxfw::text nhưng cho đời `ver` (15, 18, 21, 24, 27)
pub fn text(k: &[u8], v: &[f64], s16: &[u16], slen: &[u32], ver: u32, out: &mut Vec<u8>) {
    out.reserve(k.len() * 14); let mut o = Old { v: ver, o: out, rec: Vec::new(), s: String::new() };
    crate::entw::expand(k, v, s16, slen, &mut o); o.flush();
}
