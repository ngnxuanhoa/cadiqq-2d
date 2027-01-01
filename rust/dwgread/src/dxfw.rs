//! Ghép văn bản DXF (bộ ghi DXF 2018 của CADIQQ, js/dxf2018.js) từ băng dòng có kiểu: thay cho việc JS tạo hàng triệu chuỗi
//! (mỗi số một lần toFixed) rồi join. Kết quả trùng từng byte với `all.join('\r\n') + '\r\n'` của bản JS (mã hoá UTF-8 như
//! Node ghi chuỗi ra file: nửa cặp UTF-16 lẻ → U+FFFD).
//!
//! Dạng băng và các bản ghi gọn: xem entw.rs.

use crate::entw::{Sink, P};
use std::fmt::Write;

/// String(x) của JS cho số nguyên hữu hạn |x| < 1e21 (Display của Rust: chữ số ngắn nhất, không dùng số mũ — như JS)
pub fn int_str(x: f64, o: &mut String) {
    if x == 0.0 { o.push('0'); return; } // cả -0
    let _ = write!(o, "{}", x);
}

/// num() của js/dxf2018.js
pub fn num(v: f64, o: &mut String) {
    if !v.is_finite() { o.push_str("0.0"); return; }
    if v.fract() == 0.0 && v.abs() < 1e21 {
        if v == 0.0 { o.push_str("0.0"); return; }
        int_str(v, o); o.push_str(".0"); return;
    }
    if v.abs() < 1e-12 { o.push_str("0.0"); return; }
    if v.abs() >= 1e21 { // như String(v) của JS: chữ số ngắn nhất, dạng mũ "1.5e+30"
        let s = format!("{:e}", v);
        match s.find('e') { Some(i) if !s[i + 1..].starts_with('-') => { o.push_str(&s[..=i]); o.push('+'); o.push_str(&s[i + 1..]); } _ => o.push_str(&s) }
        return;
    }
    // v.toFixed(10): làm tròn theo giá trị thập phân chính xác; cách đều hai bên thì lấy số có trị tuyệt đối lớn hơn.
    // Cách đều chỉ xảy ra khi |v|·2048 là số nguyên lẻ (|v| có đúng 11 chữ số thập phân, chữ số cuối là 5).
    let neg = v < 0.0; let x = v.abs();
    let start = o.len();
    if neg { o.push('-'); }
    let y = x * 2048.0;
    if y.fract() == 0.0 && y % 2.0 == 1.0 {
        let mut s = format!("{:.11}", x); s.pop(); // bỏ chữ số 5 cuối rồi cộng 1 vào chữ số thứ 10
        let mut b = s.into_bytes(); let mut i = b.len(); let mut carry = true;
        while carry && i > 0 { i -= 1; if b[i] == b'.' { continue; } if b[i] == b'9' { b[i] = b'0'; } else { b[i] += 1; carry = false; } }
        if carry { b.insert(0, b'1'); }
        o.push_str(std::str::from_utf8(&b).unwrap_or("0"));
    } else {
        let _ = write!(o, "{:.10}", x);
    }
    // bỏ số 0 thừa; còn dấu chấm cuối thì thêm một số 0
    while o.len() > start && o.ends_with('0') { o.pop(); }
    if o.ends_with('.') { o.push('0'); }
}

/// Chữ ra DXF: ký tự điều khiển thành ^I, ^J, ^M… như AutoCAD (xuống dòng thật trong MTEXT, XDATA sẽ làm hỏng tệp); dấu ^ đứng trước chữ hoa, dấu cách hay cuối dòng thì thêm dấu cách
pub(crate) fn caret(s: &[u16], o: &mut String) {
    let mut it = char::decode_utf16(s.iter().copied()).map(|c| c.unwrap_or('\u{FFFD}')).peekable();
    while let Some(c) = it.next() { if (c as u32) < 32 { o.push('^'); o.push((c as u8 + 64) as char); } else { o.push(c); if c == '^' && it.peek().map_or(true, |n| matches!(*n, '@'..='_' | ' ')) { o.push(' '); } } }
}

struct Out<'a> { o: &'a mut Vec<u8>, l: String }
impl Out<'_> { fn end(&mut self) { self.o.extend_from_slice(self.l.as_bytes()); self.o.extend_from_slice(b"\r\n"); self.l.clear(); } }
impl Sink for Out<'_> {
    fn g(&mut self, c: i32, v: P) {
        let _ = write!(self.l, "{:>3}", c); self.end();
        match v {
            P::R(x) => num(x, &mut self.l),
            P::I(x) => if x.is_finite() && x.abs() < 1e21 { int_str(x, &mut self.l) } else { self.l.push_str(&crate::dwgw::js_str(x)) },
            P::W(s) => caret(s, &mut self.l),
            P::C(s) => for c in char::decode_utf16(s.iter().copied()) { let c = c.unwrap_or('\u{FFFD}'); self.l.push(if (c as u32) < 32 { ' ' } else { c }); },
            P::A(s) => self.l.push_str(s),
            P::H(h) => { let _ = write!(self.l, "{:X}", h as u64); }
        }
        self.end();
    }
}

/// Ghép văn bản từ băng (xem entw.rs). s16: mọi chữ nối liền (UTF-16), slen: độ dài từng chữ.
pub fn text(k: &[u8], v: &[f64], s16: &[u16], slen: &[u32], out: &mut Vec<u8>) {
    out.reserve(k.len() * 14);
    crate::entw::expand(k, v, s16, slen, &mut Out { o: out, l: String::with_capacity(64) });
}
