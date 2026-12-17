//! Ghép văn bản DXF (bộ ghi DXF 2018 của CADIQQ, js/dxf2018.js) từ băng dòng có kiểu: thay cho việc JS tạo hàng triệu chuỗi
//! (mỗi số một lần toFixed) rồi join. Kết quả trùng từng byte với `all.join('\r\n') + '\r\n'` của bản JS (mã hoá UTF-8 như
//! Node ghi chuỗi ra file: nửa cặp UTF-16 lẻ → U+FFFD).
//!
//! Mỗi dòng: loại k[i] và giá trị v[i]
//!   0: mã nhóm — số nguyên, đệm trái tới 3 ký tự (String(c).padStart(3, ' '))
//!   1: số thực — như num() của dxf2018.js (toFixed(10), bỏ số 0 thừa, luôn có phần thập phân)
//!   2: số nguyên — như String(n) của JS (JS chỉ gửi |n| < 1e21, hữu hạn)
//!   3: chữ — v[i] là chỉ số trong bảng chữ (UTF-16, độ dài từng chữ ở slen)

use std::fmt::Write;

/// String(x) của JS cho số nguyên hữu hạn |x| < 1e21 (Display của Rust: chữ số ngắn nhất, không dùng số mũ — như JS)
fn int_str(x: f64, o: &mut String) {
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

/// Ghép văn bản. s16: mọi chữ nối liền (UTF-16), slen: độ dài từng chữ.
pub fn text(k: &[u8], v: &[f64], s16: &[u16], slen: &[u32], out: &mut Vec<u8>) {
    let mut off: Vec<usize> = Vec::with_capacity(slen.len() + 1); let mut a = 0usize;
    for &l in slen { off.push(a); a += l as usize; } off.push(a);
    let mut line = String::with_capacity(64);
    out.reserve(k.len() * 10);
    for i in 0..k.len() {
        line.clear();
        match k[i] {
            0 => { let _ = write!(line, "{:>3}", v[i] as i64); }
            1 => num(v[i], &mut line),
            2 => int_str(v[i], &mut line),
            _ => {
                let j = v[i] as usize; let (s, e) = if j + 1 < off.len() { (off[j], off[j + 1]) } else { (0, 0) };
                for c in char::decode_utf16(s16[s.min(s16.len())..e.min(s16.len())].iter().copied()) { line.push(c.unwrap_or('\u{FFFD}')); }
            }
        }
        out.extend_from_slice(line.as_bytes()); out.extend_from_slice(b"\r\n");
    }
}
