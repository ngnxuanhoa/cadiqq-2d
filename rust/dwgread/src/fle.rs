//! Tính trường tự động (FIELD): công thức của ô bảng (AcExpr), định dạng số, ngày, chữ như AutoCAD.
//! Định dạng không hiểu thì trả "" để bên gọi giữ nguyên trường.

fn plain(mut s: String) -> String { if s.starts_with('-') && !s.contains(|c: char| ('1'..='9').contains(&c)) { s.remove(0); } s }
fn fixed(x: f64, p: usize) -> String { // .5 làm tròn ra xa số 0 như AutoCAD
    let k = 10f64.powi(p as i32); let y = x.abs() * k; if y < 9e15 { let r = (y + 0.5 + y * 1e-15).floor(); return plain(format!("{}{:.*}", if x < 0.0 { "-" } else { "" }, p, r / k)); } plain(format!("{:.*}", p, x))
}
fn frac(x: f64, p: usize) -> String { // phân số đến 1/2^p
    let d = 1u64 << p.min(8); let n = (x * d as f64 + 0.5 + 1e-9).floor() as u64; let (w, mut a, mut b) = (n / d, n % d, d); while a > 0 && a % 2 == 0 { a /= 2; b /= 2; } if a == 0 { return w.to_string(); } if w == 0 { return format!("{}/{}", a, b); } format!("{} {}/{}", w, a, b)
}
/// Số theo đơn vị dài: 1 khoa học, 2 thập phân, 3 kỹ thuật, 4 kiến trúc, 5 phân số
fn length(x: f64, u: u32, p: usize) -> Option<String> {
    let sg = if x < 0.0 { "-" } else { "" }; let a = x.abs();
    Some(match u {
        1 => { let s = format!("{:.*E}", p, x); let (m, e) = s.split_once('E')?; let n: i32 = e.parse().ok()?; format!("{}E{}{:02}", m, if n < 0 { '-' } else { '+' }, n.abs()) }
        2 => fixed(x, p),
        3 => { let k = 10f64.powi(p as i32); let t = (a * k + 0.5).floor() / k; let f = (t / 12.0 + 1e-12).floor(); if f == 0.0 { format!("{}{}\"", sg, fixed(t, p)) } else { format!("{}{}'-{}\"", sg, f, fixed((t - f * 12.0).max(0.0), p)) } }
        4 => { let d = (1u64 << p.min(8)) as f64; let t = (a * d + 0.5 + 1e-9).floor() / d; let f = (t / 12.0 + 1e-12).floor(); if f == 0.0 { format!("{}{}\"", sg, frac(t, p)) } else { format!("{}{}'-{}\"", sg, f, frac((t - f * 12.0).max(0.0), p)) } }
        5 => format!("{}{}", sg, frac(a, p)), _ => return None,
    })
}
/// Chuỗi định dạng số: %lu đơn vị, %pr số lẻ, %ct8[hệ số], %ds dấu thập phân, %th dấu hàng nghìn, %zs bỏ số 0, %ps[trước,sau], %au góc
fn number(mut x: f64, f: &str, lu: u32, pr: usize) -> Option<String> {
    let (mut u, mut p, mut ds, mut th, mut zs, mut ps, mut au) = (if f.is_empty() { 2 } else { 0 }, pr, '.', None, 0u32, (String::new(), String::new()), None); let mut s = f.trim();
    while !s.is_empty() {
        let r = s.strip_prefix('%')?; let k = r.get(..2)?; let mut r = &r[2..]; let n = r.find(|c: char| !c.is_ascii_digit()).unwrap_or(r.len()); let v: u32 = r[..n].parse().unwrap_or(0); let has = n > 0; r = &r[n..];
        let arg = if r.starts_with('[') { let e = r.find(']')?; let a = r[1..e].to_string(); r = &r[e + 1..]; Some(a) } else { None };
        match k { "lu" => u = if v == 6 || !has { lu } else { v }, "au" => au = Some(v), "pr" => p = if has { v.min(15) as usize } else { pr }, "ct" => { if v != 8 { return None; } x *= arg?.trim().parse::<f64>().ok()?; } "ds" => ds = char::from_u32(v)?, "th" => th = char::from_u32(v), "zs" => zs = v, "ps" => { let a = arg?; let (b, c) = a.split_once(',').unwrap_or((&a, "")); ps = (b.into(), c.into()); } _ => return None }
        s = r.trim_start();
    }
    if !x.is_finite() { return None; }
    let mut o = match au { Some(0) => fixed(x.to_degrees(), p), Some(2) => fixed(x.to_degrees() / 0.9, p) + "g", Some(3) => fixed(x, p) + "r", Some(_) => return None, None => { if u == 0 { return None; } length(x, u, p)? } };
    if u <= 2 || au.is_some() {
        if zs & 8 != 0 && o.contains('.') && !o.contains('E') { let e = o.find(['g', 'r']).unwrap_or(o.len()); let b = o[..e].trim_end_matches('0').trim_end_matches('.').to_string(); o = b + &o[e..]; }
        if zs & 4 != 0 { if let Some(r) = o.strip_prefix("0.") { o = format!(".{}", r); } else if let Some(r) = o.strip_prefix("-0.") { o = format!("-.{}", r); } }
        if let Some(t) = th.filter(|t| *t != '\0') { let a = o.find(|c: char| c.is_ascii_digit()).unwrap_or(0); let b = o[a..].find(|c: char| !c.is_ascii_digit()).map_or(o.len(), |i| a + i); let d = &o[a..b]; let mut q = String::new(); for (i, c) in d.chars().enumerate() { if i > 0 && (d.len() - i) % 3 == 0 { q.push('\u{1}'); } q.push(c); } o = format!("{}{}{}", &o[..a], q, &o[b..]); if ds != '.' { o = o.replace('.', &ds.to_string()); } o = o.replace('\u{1}', &t.to_string()); } else if ds != '.' { o = o.replace('.', &ds.to_string()); }
    }
    Some(format!("{}{}{}", ps.0, o, ps.1))
}
/// Chữ: %tc1 hoa, %tc2 thường, %tc3 hoa chữ đầu, %tc4 hoa đầu mỗi từ; %fn phần của đường dẫn (1 thư mục, 2 tên, 4 đuôi)
fn string(s: &str, f: &str) -> Option<String> {
    let mut o = s.to_string(); let mut r = f.trim(); let mut tc = 0;
    while !r.is_empty() { let q = r.strip_prefix('%')?; let k = q.get(..2)?; let q = &q[2..]; let n = q.find(|c: char| !c.is_ascii_digit()).unwrap_or(q.len()); let v: u32 = q[..n].parse().ok()?; r = q[n..].trim_start();
        match k { "tc" => tc = v, "fn" => { let i = s.rfind(['\\', '/']).map_or(0, |i| i + 1); let (d, b) = s.split_at(i); let j = b.rfind('.').unwrap_or(b.len()); let d = if v & 6 == 0 { d.trim_end_matches(['\\', '/']) } else { d }; o = format!("{}{}{}", if v & 1 != 0 { d } else { "" }, if v & 2 != 0 { &b[..j] } else { "" }, if v & 4 != 0 { &b[j..] } else { "" }); } _ => return None } }
    Some(match tc { 0 => o, 1 => o.to_uppercase(), 2 => o.to_lowercase(), 3 | 4 => { let mut up = true; let mut q = String::new(); for c in o.chars() { if up && c.is_alphabetic() { q.extend(c.to_uppercase()); up = false; } else { q.push(c); if c.is_alphanumeric() { up = false; } } if tc == 4 && !c.is_alphanumeric() && c != '\'' { up = true; } } q } _ => return None })
}
/// Ngày: a = năm, tháng, ngày, giờ, phút, giây, thứ (0 chủ nhật)
fn date(a: &[u32], f: &str) -> Option<String> {
    const MO: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; const DA: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    if a.len() < 7 || !(1..=12).contains(&a[1]) || a[6] > 6 { return None; } let f = match f.trim() { "" | "%c" => "M/d/yyyy h:mm:ss tt", "%x" => "M/d/yyyy", "%X" => "h:mm:ss tt", "%#x" => "dddd, MMMM d, yyyy", "%#c" => "dddd, MMMM d, yyyy h:mm:ss tt", x => x }; if f.contains('%') { return None; }
    let c: Vec<char> = f.chars().collect(); let mut i = 0; let mut o = String::new(); let h = if a[3] % 12 == 0 { 12 } else { a[3] % 12 };
    while i < c.len() { let k = c[i]; if k == '\'' { i += 1; while i < c.len() && c[i] != '\'' { o.push(c[i]); i += 1; } i += 1; continue; } let mut n = 1; while i + n < c.len() && c[i + n] == k { n += 1; }
        let two = |v: u32| if n > 1 { format!("{:02}", v) } else { v.to_string() };
        match k { 'd' => o += &match n { 1 | 2 => two(a[2]), 3 => DA[a[6] as usize][..3].into(), _ => DA[a[6] as usize].into() }, 'M' => o += &match n { 1 | 2 => two(a[1]), 3 => MO[a[1] as usize - 1][..3].into(), _ => MO[a[1] as usize - 1].into() }, 'y' => o += &if n <= 2 { format!("{:02}", a[0] % 100) } else { format!("{:04}", a[0]) },
            'h' => o += &two(h), 'H' => o += &two(a[3]), 'm' => o += &two(a[4]), 's' => o += &two(a[5]), 't' => { let s = if a[3] < 12 { "AM" } else { "PM" }; o += if n == 1 { &s[..1] } else { s }; } _ => for _ in 0..n { o.push(k); } } i += n; }
    Some(o)
}

/* ---------- công thức ---------- */
struct Ex<'a> { s: &'a [u8], i: usize, c: &'a [(usize, usize, Option<f64>, bool)], d: u32 }
impl Ex<'_> {
    fn ws(&mut self) { while self.s.get(self.i).is_some_and(|c| c.is_ascii_whitespace()) { self.i += 1; } }
    fn eat(&mut self, c: u8) -> bool { self.ws(); if self.s.get(self.i) == Some(&c) { self.i += 1; true } else { false } }
    fn sum(&mut self) -> Option<f64> { let mut a = self.mul()?; loop { if self.eat(b'+') { a += self.mul()?; } else if self.eat(b'-') { a -= self.mul()?; } else { return Some(a); } } }
    fn mul(&mut self) -> Option<f64> { let mut a = self.un()?; loop { if self.eat(b'*') { a *= self.un()?; } else if self.eat(b'/') { let b = self.un()?; if b == 0.0 { return None; } a /= b; } else { return Some(a); } } }
    fn un(&mut self) -> Option<f64> { self.d += 1; if self.d > 200 { return None; } let r = if self.eat(b'-') { self.un().map(|x| -x) } else if self.eat(b'+') { self.un() } else { self.pow() }; self.d -= 1; r }
    fn pow(&mut self) -> Option<f64> { let a = self.atom()?; if self.eat(b'^') { return Some(a.powf(self.un()?)); } Some(a) }
    fn word(&mut self) -> &str { self.ws(); let a = self.i; while self.s.get(self.i).is_some_and(|c| c.is_ascii_alphanumeric()) { self.i += 1; } std::str::from_utf8(&self.s[a..self.i]).unwrap_or("") }
    fn cell(w: &str) -> Option<(usize, usize)> { let n = w.find(|c: char| c.is_ascii_digit())?; if n == 0 || n > 3 { return None; } let c = w[..n].bytes().fold(0usize, |a, b| a * 26 + (b.to_ascii_uppercase().wrapping_sub(b'A') as usize + 1)); let r: usize = w[n..].parse().ok()?; if r == 0 { return None; } Some((r - 1, c - 1)) }
    fn atom(&mut self) -> Option<f64> {
        if self.eat(b'(') { let a = self.sum()?; return self.eat(b')').then_some(a); } self.ws(); let c = *self.s.get(self.i)?;
        if c.is_ascii_digit() || c == b'.' { let a = self.i; while self.s.get(self.i).is_some_and(|c| c.is_ascii_digit() || *c == b'.') { self.i += 1; } if matches!(self.s.get(self.i), Some(b'e' | b'E')) { let mut j = self.i + 1; if matches!(self.s.get(j), Some(b'+' | b'-')) { j += 1; } if self.s.get(j).is_some_and(|c| c.is_ascii_digit()) { while self.s.get(j).is_some_and(|c| c.is_ascii_digit()) { j += 1; } self.i = j; } } return std::str::from_utf8(&self.s[a..self.i]).ok()?.parse().ok(); }
        let w = self.word().to_ascii_uppercase(); if w.is_empty() { return None; }
        if !self.eat(b'(') { let q = Self::cell(&w)?; return self.c.iter().find(|x| (x.0, x.1) == q)?.2; }
        if w == "PI" { return self.eat(b')').then_some(std::f64::consts::PI); } if !matches!(w.as_str(), "SUM" | "AVERAGE" | "COUNT") { return None; } let (mut s, mut n, mut k) = (0.0, 0usize, 0usize);
        loop { self.ws(); let at = self.i; let a = Self::cell(self.word());
            match a { Some(a) => { let b = if self.eat(b':') { Self::cell(self.word())? } else { a }; for x in self.c.iter().filter(|x| x.0 >= a.0.min(b.0) && x.0 <= a.0.max(b.0) && x.1 >= a.1.min(b.1) && x.1 <= a.1.max(b.1)) { if x.3 { k += 1; } if let Some(v) = x.2 { s += v; n += 1; } } } None => { self.i = at; s += self.sum()?; n += 1; k += 1; } }
            if self.eat(b')') { break; } if !self.eat(b',') && !self.eat(b';') { return None; } }
        Some(match w.as_str() { "SUM" => s, "COUNT" => k as f64, _ => { if n == 0 { return None; } s / n as f64 } })
    }
}
/// Ô: (hàng, cột, giá trị, có chữ)
pub(crate) fn expr(s: &str, c: &[(usize, usize, Option<f64>, bool)]) -> Option<f64> { let mut e = Ex { s: s.as_bytes(), i: 0, c, d: 0 }; let v = e.sum()?; e.ws(); (e.i == s.len() && v.is_finite()).then_some(v) }
fn num(s: &str) -> Option<f64> { let t = s.trim(); if t.is_empty() || !t.contains(|c: char| c.is_ascii_digit()) || t.contains(|c: char| c.is_ascii_alphabetic() && c != 'e' && c != 'E') { return None; } t.parse().ok().or_else(|| t.replace(',', "").parse().ok()) }

/// Đổi địa chỉ ô trong công thức khi chèn (n > 0: n hàng, cột trước số a) hay xoá (n < 0: -n hàng, cột từ số a). Ô bị xoá thành '?' (công thức báo ####); vùng ô co lại
fn shift(s: &str, row: bool, a: i64, n: i64) -> String {
    let b = s.as_bytes(); let mut o = String::new(); let mut i = 0;
    let tok = |i: usize| -> Option<(usize, i64, i64)> { if i > 0 && (b[i - 1].is_ascii_alphanumeric() || matches!(b[i - 1], b'.' | b'_' | b'\\')) { return None; } let mut j = i; while j < b.len() && b[j].is_ascii_alphanumeric() { j += 1; } if b.get(j) == Some(&b'(') || b.get(j) == Some(&b'_') { return None; } let (r, c) = Ex::cell(s.get(i..j)?)?; Some((j, r as i64, c as i64)) };
    let name = |r: i64, c: i64| -> String { let mut q = String::new(); let mut k = c + 1; while k > 0 { q.insert(0, (b'A' + ((k - 1) % 26) as u8) as char); k = (k - 1) / 26; } format!("{}{}", q, r + 1) };
    let gone = |v: i64| n < 0 && v >= a && v < a - n; let mv = |v: i64| if v >= a { v + n } else { v };
    while i < b.len() {
        if b[i] == b'%' && b.get(i + 1) == Some(&b'<') { let e = s[i..].find(">%").map_or(b.len(), |k| i + k + 2); o.push_str(&s[i..e]); i = e; continue; }
        let Some((j, r, c)) = tok(i) else { let w = s[i..].chars().next().map_or(1, |c| c.len_utf8()); o.push_str(&s[i..i + w]); i += w; continue };
        let pair = (b.get(j) == Some(&b':')).then(|| tok(j + 1)).flatten(); let put = |r: i64, c: i64, v: i64| if row { name(v, c) } else { name(r, v) };
        if let Some((k, r2, c2)) = pair { let (x, y) = if row { (r, r2) } else { (c, c2) }; let (lo, hi) = (x.min(y), x.max(y)); if gone(lo) && gone(hi) { o.push('?'); } else { let (p, q) = (if gone(lo) { a } else { mv(lo) }, if gone(hi) { a - 1 } else { mv(hi) }); let (x, y) = if x <= y { (p, q) } else { (q, p) }; o.push_str(&format!("{}:{}", put(r, c, x), put(r2, c2, y))); } i = k; }
        else { let v = if row { r } else { c }; if gone(v) { o.push('?'); } else { o.push_str(&put(r, c, mv(v))); } i = j; }
    }
    o
}

/// Vào (cách nhau bằng U+001E): n | số | định dạng | LUNITS | LUPREC; s | chữ | định dạng; d | năm, tháng, … | định dạng; x | công thức | định dạng | LUNITS | LUPREC | hàng, cột, chữ…; m | công thức | hàng hay cột (r, c) | từ số | thêm (âm: xoá). Ra: "=" + chữ hiện ra, với x thêm U+001E và giá trị; "!" công thức sai; "" không làm được
pub(crate) fn run(s: &str) -> String {
    let p: Vec<&str> = s.split('\u{1e}').collect(); let g = |i: usize| p.get(i).copied().unwrap_or(""); let (lu, pr) = (g(3).parse().unwrap_or(2), g(4).parse().unwrap_or(4)); let out = |x: Option<String>| x.map_or(String::new(), |t| format!("={}", t));
    match g(0) {
        "n" => out(g(1).parse().ok().and_then(|x| number(x, g(2), lu, pr))), "s" => out(string(g(1), g(2))), "d" => out(date(&g(1).split(',').filter_map(|x| x.parse().ok()).collect::<Vec<_>>(), g(2))),
        "x" => { let q: Vec<&str> = g(5).split('\u{1f}').collect(); let c: Vec<_> = q.chunks_exact(3).filter_map(|q| Some((q[0].parse().ok()?, q[1].parse().ok()?, num(q[2]), !q[2].trim().is_empty()))).collect(); match expr(g(1), &c) { None => "!".into(), Some(v) => number(v, g(2), lu, pr).map_or(String::new(), |t| format!("={}\u{1e}{}", t, crate::dwgw::js_str(v))) } }
        "m" => format!("={}", shift(g(1), g(2) == "r", g(3).parse().unwrap_or(0), g(4).parse().unwrap_or(0))),
        _ => String::new(),
    }
}
