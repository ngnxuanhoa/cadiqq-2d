//! Đọc bảng tính Excel (.xlsx, .xlsm): giá trị đã tính sẵn của các ô, hiện đúng theo định dạng số như Excel.
//! Không tính lại công thức: dùng kết quả Excel lưu trong tệp.
use crate::unz::inflate;
use std::collections::HashMap;

/* ---------- Zip ---------- */
const LIM: usize = 400 << 20;
struct Zip<'a> { d: &'a [u8], f: HashMap<String, (usize, usize, usize, u16)> }
fn le(d: &[u8], i: usize, n: usize) -> usize { (0..n).fold(0, |a, k| a | (d.get(i + k).copied().unwrap_or(0) as usize) << (8 * k)) }
impl<'a> Zip<'a> {
    fn open(d: &'a [u8]) -> Option<Zip<'a>> {
        let lo = d.len().saturating_sub(66000); let e = (lo..d.len().checked_sub(21)?).rev().find(|&i| d[i..].starts_with(b"PK\x05\x06"))?; let (n, mut i) = (le(d, e + 10, 2), le(d, e + 16, 4)); let mut f = HashMap::new();
        for _ in 0..n {
            if !d.get(i..)?.starts_with(b"PK\x01\x02") { break; } let (m, cs, us, nl, xl, cl, at) = (le(d, i + 10, 2), le(d, i + 20, 4), le(d, i + 24, 4), le(d, i + 28, 2), le(d, i + 30, 2), le(d, i + 32, 2), le(d, i + 42, 4));
            let Some(nm) = d.get(i + 46..i + 46 + nl) else { break }; f.insert(String::from_utf8_lossy(nm).replace('\\', "/").to_lowercase(), (at, cs, us, m as u16)); i += 46 + nl + xl + cl;
        }
        Some(Zip { d, f })
    }
    fn get(&self, n: &str) -> Option<String> {
        let &(at, cs, us, m) = self.f.get(&n.trim_start_matches('/').to_lowercase())?; if us > LIM { return None; } let a = at.checked_add(30)?.checked_add(le(self.d, at + 26, 2) + le(self.d, at + 28, 2))?; let b = self.d.get(a..a.checked_add(cs)?)?;
        let v = match m { 0 => b.to_vec(), 8 => { let mut v = inflate(b, us); v.truncate(us); v } _ => return None }; if v.len() < us { return None; }
        Some(if v.starts_with(&[0xff, 0xfe]) { String::from_utf16_lossy(&v[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>()) } else { String::from_utf8_lossy(v.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&v)).into_owned() })
    }
}

/* ---------- XML ---------- */
enum Ev<'a> { Open(&'a str, &'a str, bool), Close(&'a str), Text(&'a str, bool) }
struct Xml<'a> { s: &'a str, i: usize }
fn local(n: &str) -> &str { n.rsplit(':').next().unwrap_or(n) }
impl<'a> Iterator for Xml<'a> {
    type Item = Ev<'a>;
    fn next(&mut self) -> Option<Ev<'a>> {
        loop {
            let r = self.s.get(self.i..)?; if r.is_empty() { return None; }
            if !r.starts_with('<') { let n = r.find('<').unwrap_or(r.len()); self.i += n; return Some(Ev::Text(&r[..n], false)); }
            if let Some(q) = r.strip_prefix("<![CDATA[") { let n = q.find("]]>").unwrap_or(q.len()); self.i += (9 + n + 3).min(r.len()); return Some(Ev::Text(&q[..n], true)); }
            if r.starts_with("<!--") { self.i += r.find("-->").map_or(r.len(), |n| n + 3); continue; } if r.starts_with("<?") || r.starts_with("<!") { self.i += r.find('>').map_or(r.len(), |n| n + 1); continue; }
            let b = r.as_bytes(); let mut q = 0u8; let mut e = 1; while e < b.len() && (q != 0 || b[e] != b'>') { if q != 0 { if b[e] == q { q = 0; } } else if b[e] == b'"' || b[e] == b'\'' { q = b[e]; } e += 1; } self.i += (e + 1).min(r.len()); let t = &r[1..e];
            if let Some(n) = t.strip_prefix('/') { return Some(Ev::Close(local(n.trim()))); } let sc = t.ends_with('/'); let t = t.strip_suffix('/').unwrap_or(t); let n = t.find(|c: char| c.is_ascii_whitespace()).unwrap_or(t.len()); return Some(Ev::Open(local(&t[..n]), &t[n..], sc));
        }
    }
}
fn xml(s: &str) -> Xml<'_> { Xml { s, i: 0 } }
fn unesc(s: &str) -> String {
    if !s.contains('&') { return s.into(); } let mut o = String::with_capacity(s.len()); let mut r = s;
    while let Some(i) = r.find('&') { o.push_str(&r[..i]); r = &r[i..]; let Some(e) = r.find(';').filter(|e| *e < 12) else { o.push('&'); r = &r[1..]; continue }; let k = &r[1..e];
        let c = match k { "lt" => Some('<'), "gt" => Some('>'), "amp" => Some('&'), "quot" => Some('"'), "apos" => Some('\''), _ => k.strip_prefix("#x").and_then(|h| u32::from_str_radix(h, 16).ok()).or_else(|| k.strip_prefix('#').and_then(|h| h.parse().ok())).and_then(char::from_u32) }; match c { Some(c) => o.push(c), None => o.push_str(&r[..=e]) } r = &r[e + 1..]; }
    o.push_str(r); o
}
/// Ký tự điều khiển Excel ghi dạng _x000D_
fn ctl(s: String) -> String { if !s.contains("_x") { return s; } let mut o = String::new(); let mut i = 0; while i < s.len() { if let Some(c) = s.get(i..i + 7).filter(|q| q.starts_with("_x") && q.ends_with('_')).and_then(|q| u32::from_str_radix(&q[2..6], 16).ok()).and_then(char::from_u32) { o.push(c); i += 7; } else { let Some(c) = s[i..].chars().next() else { break }; o.push(c); i += c.len_utf8(); } } o }
fn at(a: &str, k: &str) -> Option<String> {
    let mut r = a; loop { let e = r.find('=')?; let n = r[..e].trim(); let q = r[e + 1..].trim_start(); let c = q.chars().next().filter(|c| *c == '"' || *c == '\'')?; let z = q[1..].find(c)?; if n == k || (!k.contains(':') && local(n) == k) { return Some(unesc(&q[1..1 + z])); } r = &q[z + 2..]; }
}

/* ---------- định dạng số ---------- */
fn builtin(id: u32) -> &'static str {
    match id { 1 => "0", 2 => "0.00", 3 => "#,##0", 4 => "#,##0.00", 5 | 6 => "$#,##0;($#,##0)", 7 | 8 => "$#,##0.00;($#,##0.00)", 9 => "0%", 10 => "0.00%", 11 => "0.00E+00", 12 => "# ?/?", 13 => "# ??/??", 14 => "m/d/yyyy", 15 => "d-mmm-yy", 16 => "d-mmm", 17 => "mmm-yy", 18 => "h:mm AM/PM", 19 => "h:mm:ss AM/PM", 20 => "h:mm", 21 => "h:mm:ss", 22 => "m/d/yyyy h:mm",
        37 | 38 => "#,##0;(#,##0)", 39 | 40 => "#,##0.00;(#,##0.00)", 41 => "_(* #,##0_);_(* (#,##0);_(* \"-\"_);_(@_)", 42 => "_($* #,##0_);_($* (#,##0);_($* \"-\"_);_(@_)", 43 => "_(* #,##0.00_);_(* (#,##0.00);_(* \"-\"??_);_(@_)", 44 => "_($* #,##0.00_);_($* (#,##0.00);_($* \"-\"??_);_(@_)", 45 => "mm:ss", 46 => "[h]:mm:ss", 47 => "mm:ss.0", 48 => "##0.0E+0", 49 => "@", _ => "" }
}
#[derive(Clone, PartialEq, Debug)]
enum Tk { Lit(String), Dig(char), Dot, Comma, Pct, Exp(char), Text, Gen, Slash, Date(char, usize), Span(char, usize), Ap(bool) }
fn sections(f: &str) -> Vec<String> { let mut v = vec![String::new()]; let mut c = f.chars(); let mut q = false; while let Some(x) = c.next() { let l = v.last_mut().unwrap(); if q { l.push(x); if x == '"' { q = false; } } else if x == '"' { q = true; l.push(x); } else if x == '\\' || x == '_' || x == '*' { l.push(x); if let Some(y) = c.next() { l.push(y); } } else if x == ';' { v.push(String::new()); } else { l.push(x); } } v }
/// Một phần của định dạng: điều kiện [<số], các mục
type Cnd = Option<(String, f64)>;
fn lex(f: &str) -> (Cnd, Vec<Tk>) {
    let c: Vec<char> = f.chars().collect(); let mut o: Vec<Tk> = Vec::new(); let mut cd = None; let mut i = 0; let lit = |o: &mut Vec<Tk>, s: &str| if let Some(Tk::Lit(l)) = o.last_mut() { l.push_str(s) } else { o.push(Tk::Lit(s.into())) };
    while i < c.len() { let x = c[i]; let up: String = c[i..(i + 7).min(c.len())].iter().collect::<String>().to_uppercase();
        if up == "GENERAL" { o.push(Tk::Gen); i += 7; continue; } if up.starts_with("AM/PM") { o.push(Tk::Ap(true)); i += 5; continue; } if up.starts_with("A/P") { o.push(Tk::Ap(false)); i += 3; continue; }
        match x {
            '"' => { i += 1; let a = i; while i < c.len() && c[i] != '"' { i += 1; } lit(&mut o, &c[a..i].iter().collect::<String>()); }
            '\\' => { i += 1; if i < c.len() { lit(&mut o, &c[i].to_string()); } } '_' => { i += 1; lit(&mut o, " "); } '*' => i += 1,
            '[' => { let a = i + 1; while i < c.len() && c[i] != ']' { i += 1; } let s: String = c[a.min(i)..i].iter().collect(); let l = s.to_lowercase();
                if let Some(r) = s.strip_prefix('$') { lit(&mut o, r.split('-').next().unwrap_or("")); } else if !l.is_empty() && l.chars().all(|k| k == l.chars().next().unwrap_or(' ')) && l.starts_with(['h', 'm', 's']) { o.push(Tk::Span(l.chars().next().unwrap_or('h'), l.len())); }
                else if l.starts_with(['<', '>', '=']) { let n = l.find(|k: char| !matches!(k, '<' | '>' | '=')).unwrap_or(l.len()); if let Ok(v) = l[n..].trim().parse() { cd = Some((l[..n].to_string(), v)); } } }
            '0' | '#' | '?' => o.push(Tk::Dig(x)), '.' => o.push(Tk::Dot), ',' => o.push(Tk::Comma), '%' => o.push(Tk::Pct), '@' => o.push(Tk::Text), '/' => o.push(Tk::Slash),
            'E' | 'e' if matches!(c.get(i + 1), Some('+' | '-')) => { o.push(Tk::Exp(c[i + 1])); i += 1; }
            _ if matches!(x.to_ascii_lowercase(), 'y' | 'm' | 'd' | 'h' | 's') => { let k = x.to_ascii_lowercase(); let a = i; while i + 1 < c.len() && c[i + 1].to_ascii_lowercase() == k { i += 1; } o.push(Tk::Date(k, i + 1 - a)); }
            _ => lit(&mut o, &x.to_string()),
        } i += 1; }
    (cd, o)
}
/// Số kiểu General: tối đa 11 ký tự có nghĩa như Excel
fn general(x: f64) -> String {
    if x == 0.0 { return "0".into(); } let a = x.abs(); if !(1e-9..1e11).contains(&a) { let s = format!("{:.5E}", x); let (m, e) = s.split_once('E').unwrap_or((&s, "0")); let m = if m.contains('.') { m.trim_end_matches('0').trim_end_matches('.') } else { m }; let n: i32 = e.parse().unwrap_or(0); return format!("{}E{}{:02}", m, if n < 0 { '-' } else { '+' }, n.abs()); }
    let w = a.log10().floor().max(0.0) as usize + 1; let s = round(x, 10usize.saturating_sub(w).min(9)); if s.contains('.') { let s = s.trim_end_matches('0').trim_end_matches('.'); if s == "-0" { "0".into() } else { s.into() } } else { s }
}
/// Làm tròn .5 ra xa số 0 trên giá trị 15 chữ số như Excel
fn round(x: f64, p: usize) -> String { let x: f64 = format!("{:.14e}", x).parse().unwrap_or(x); let k = 10f64.powi(p as i32); let y = x.abs() * k; if y < 1e15 { let r = (y * (1.0 + 4e-16) + 0.5).floor(); let s = format!("{:.*}", p, r / k); return if x < 0.0 && r > 0.0 { format!("-{}", s) } else { s }; } format!("{:.*}", p, x) }
fn ymd(n: i64, d04: bool) -> (i64, i64, i64) { // số ngày của Excel → năm, tháng, ngày
    if !d04 { if n == 60 { return (1900, 2, 29); } if n == 0 { return (1900, 1, 0); } } let z = n + if d04 { 1462 - 25569 } else if n < 60 { -25568 } else { -25569 } + 719468;
    let era = z.div_euclid(146097); let doe = z.rem_euclid(146097); let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153; let m = if mp < 10 { mp + 3 } else { mp - 9 }; (yoe + era * 400 + (m <= 2) as i64, m, doy - (153 * mp + 2) / 5 + 1)
}
fn date(x: f64, t: &[Tk], d04: bool) -> String {
    const MO: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; const DA: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    if x < 0.0 || x > 2958466.0 { return "#####".into(); } let fr = { let mut n = 0; for (i, k) in t.iter().enumerate() { if *k == Tk::Dot && i > 0 && matches!(t[i - 1], Tk::Date('s', _) | Tk::Span('s', _)) { n = t[i + 1..].iter().take_while(|q| matches!(q, Tk::Dig('0'))).count(); } } n.min(6) };
    let u = 10i64.pow(fr as u32); let tot = (x * 86400.0 * u as f64 + 0.5 + 1e-6).floor() as i64; let (day, sub) = (tot.div_euclid(86400 * u), tot.rem_euclid(86400 * u)); let s = sub / u; let (h, mi, se) = (s / 3600, s / 60 % 60, s % 60); let (y, mo, d) = ymd(day, d04); let wd = (day + if d04 { 1462 } else { 0 } + 6).rem_euclid(7) as usize;
    let ap = t.iter().any(|k| matches!(k, Tk::Ap(_))); let mut o = String::new(); let mut i = 0; let p2 = |v: i64, n: usize| if n > 1 { format!("{:02}", v) } else { v.to_string() };
    while i < t.len() { match &t[i] {
        Tk::Lit(l) => o.push_str(l), Tk::Slash => o.push('/'), Tk::Comma => o.push(','), Tk::Ap(w) => o.push_str(match (w, h < 12) { (true, true) => "AM", (true, _) => "PM", (_, true) => "A", _ => "P" }),
        Tk::Date('y', n) => o += &if *n <= 2 { format!("{:02}", y % 100) } else { format!("{:04}", y) }, Tk::Date('d', n) => o += &match n { 1 | 2 => p2(d, *n), 3 => DA[wd][..3].into(), _ => DA[wd].into() },
        Tk::Date('h', n) => o += &p2(if ap { if h % 12 == 0 { 12 } else { h % 12 } } else { h }, *n), Tk::Date('s', n) => o += &p2(se, *n),
        Tk::Date('m', n) => { // tháng, hay phút khi đứng sau giờ hoặc trước giây
            let near = |k: &Tk| match k { Tk::Date(c, _) | Tk::Span(c, _) => Some(*c), _ => None }; let min = t[..i].iter().rev().find_map(near) == Some('h') || t[i + 1..].iter().find_map(near) == Some('s');
            o += &if min && *n <= 2 { p2(mi, *n) } else { let m = MO[(mo - 1).clamp(0, 11) as usize]; match n { 1 | 2 => p2(mo, *n), 3 => m[..3].into(), 5 => m[..1].into(), _ => m.into() } } }
        Tk::Span(c, n) => { let v = match c { 'h' => tot / u / 3600, 'm' => tot / u / 60, _ => tot / u }; o += &format!("{:0w$}", v, w = *n); }
        Tk::Dot => { if fr > 0 && matches!(t.get(i + 1), Some(Tk::Dig('0'))) { o += &format!(".{:0w$}", sub % u, w = fr); i += fr; } else { o.push('.'); } } Tk::Dig(c) => o.push(*c), _ => {}
    } i += 1; } o
}
/// Số theo một phần định dạng (x đã bỏ dấu nếu phần đó tự ghi dấu âm)
fn number(x: f64, t: &[Tk]) -> String {
    let neg = x < 0.0; let mut a = x.abs(); let first = t.iter().position(|k| matches!(k, Tk::Dig(_))); let Some(f) = first else { let mut o = String::new(); if neg { o.push('-'); } for k in t { match k { Tk::Lit(l) => o.push_str(l), Tk::Gen => o += &general(a), Tk::Text => o += &general(x), Tk::Pct => o.push('%'), Tk::Comma => o.push(','), Tk::Dot => o.push('.'), Tk::Slash => o.push('/'), _ => {} } } return o };
    for k in t { if *k == Tk::Pct { a *= 100.0; } } let last = t.iter().rposition(|k| matches!(k, Tk::Dig(_))).unwrap_or(f);
    if let Some(s) = t.iter().position(|k| *k == Tk::Slash).filter(|s| *s > f && !t.contains(&Tk::Dot)) { // phân số: phần nguyên (nếu có) cách bằng chữ
        let mut b = s; while b > 0 && matches!(t[b - 1], Tk::Dig(_)) { b -= 1; } let whole = t[..b].iter().any(|k| matches!(k, Tk::Dig(_))); let den: String = t[s + 1..].iter().map_while(|k| match k { Tk::Dig(c) => Some(*c), Tk::Lit(l) if l.chars().all(|c| c.is_ascii_digit()) => l.chars().next(), _ => None }).collect(); let fixed = match t.get(s + 1) { Some(Tk::Lit(l)) => l.trim().parse::<u64>().ok(), _ => None };
        let w = if whole { a.floor() } else { 0.0 }; let r = a - w; let mx = 10u64.pow(den.len().clamp(1, 4) as u32) - 1; let (mut n, mut d, mut e) = (0u64, 1u64, f64::INFINITY); for q in fixed.map_or(1..=mx, |q| q.max(1)..=q.max(1)) { let p = (r * q as f64).round(); let z = (r - p / q as f64).abs(); if z < e - 1e-12 { (n, d, e) = (p as u64, q, z); } }
        let (w, n) = if whole && n == d { (w + 1.0, 0) } else { (w, n) }; let s = if whole { if n == 0 { format!("{}", w) } else if w == 0.0 { format!("{}/{}", n, d) } else { format!("{} {}/{}", w, n, d) } } else { format!("{}/{}", n, d) }; return format!("{}{}", if neg { "-" } else { "" }, s);
    }
    let ex = t.iter().position(|k| matches!(k, Tk::Exp(_))); let mend = ex.unwrap_or(t.len()); let dot = t[..mend].iter().position(|k| *k == Tk::Dot); let ie = dot.unwrap_or(mend);
    let ilast = t[..ie].iter().rposition(|k| matches!(k, Tk::Dig(_))); let th = ilast.is_some_and(|l| t[f.min(l)..l].contains(&Tk::Comma)); let scale = { let e = t[..mend].iter().rposition(|k| matches!(k, Tk::Dig(_))).unwrap_or(last); t[e + 1..mend].iter().take_while(|k| **k == Tk::Comma).count() }; for _ in 0..scale { a /= 1000.0; }
    let digs = |r: &[Tk]| r.iter().filter_map(|k| if let Tk::Dig(c) = k { Some(*c) } else { None }).collect::<Vec<char>>(); let (id, fd) = (digs(&t[..ie]), dot.map_or(vec![], |d| digs(&t[d..mend]))); let mut e10 = 0i32;
    if ex.is_some() && a > 0.0 { let n = id.len().max(1) as i32; e10 = a.log10().floor() as i32; let st = if n > 1 { e10.div_euclid(n) * n } else { e10 }; let m = a / 10f64.powi(st); let lim = 10f64.powi(if n > 1 { n } else { 1 }); let r: f64 = round(m, fd.len()).parse().unwrap_or(m); if r >= lim { e10 = st + n; } else { e10 = st; } a /= 10f64.powi(e10); }
    let s = round(a, fd.len()); let (ip, fp) = s.split_once('.').unwrap_or((&s, "")); let zero = s.chars().all(|c| c == '0' || c == '.'); let ip = ip.trim_start_matches('0'); let min = id.iter().position(|c| *c == '0').map_or(0, |i| id.len() - i); let mut it: Vec<char> = ip.chars().collect(); while it.len() < min { it.insert(0, '0'); }
    let mut fr: Vec<char> = fp.chars().collect(); while let (Some('0'), Some(c)) = (fr.last(), fd.get(fr.len().wrapping_sub(1))) { if *c == '0' { break; } fr.pop(); }
    let sep = |k: usize| th && k > 0 && k % 3 == 0; let mut o = String::new(); if neg && !zero { o.push('-'); } let mut left = it.len(); let ni = id.len(); let mut seen = 0; let mut j = 0; let mut fi = 0;
    while j < t.len() { match &t[j] {
        Tk::Lit(l) => o.push_str(l), Tk::Pct => o.push('%'), Tk::Comma => {} Tk::Slash => o.push('/'), Tk::Text | Tk::Gen => {}
        Tk::Dot => o.push('.'),
        Tk::Exp(c) => { let w = digs(&t[j..]).len().max(1); o.push('E'); if e10 < 0 { o.push('-'); } else if *c == '+' { o.push('+'); } o += &format!("{:0w$}", e10.abs(), w = w); while matches!(t.get(j + 1), Some(Tk::Dig(_))) { j += 1; } }
        Tk::Dig(_) if j < ie => { let rest = ni - seen; while left > 0 && (left >= rest) { o.push(it[it.len() - left]); left -= 1; if sep(left) { o.push(','); } if left < rest { break; } } seen += 1; }
        Tk::Dig(_) => { if let Some(c) = fr.get(fi) { o.push(*c); } fi += 1; } _ => {}
    } j += 1; } o
}
fn show(x: f64, f: &str, d04: bool) -> String {
    if f.is_empty() || f.eq_ignore_ascii_case("general") { return general(x); } let s: Vec<(Cnd, Vec<Tk>)> = sections(f).iter().map(|s| lex(s)).collect(); let num = s.len().min(3);
    let hit = |c: &(String, f64)| match c.0.as_str() { "<" => x < c.1, "<=" => x <= c.1, ">" => x > c.1, ">=" => x >= c.1, "<>" => x != c.1, _ => x == c.1 };
    let (k, own) = if s.iter().any(|q| q.0.is_some()) { let k = s.iter().take(num).position(|q| q.0.as_ref().is_none_or(hit)).unwrap_or(0); (k, k > 0 && x < 0.0) } else { match num { 1 => (0, false), 2 => (usize::from(x < 0.0), x < 0.0), _ => (if x > 0.0 { 0 } else if x < 0.0 { 1 } else { 2 }, x < 0.0) } };
    let t = &s[k].1; if t.iter().any(|q| matches!(q, Tk::Date(..) | Tk::Span(..) | Tk::Ap(_))) { return date(x, t, d04).trim().into(); } number(if own { x.abs() } else { x }, t).trim().into()
}

/* ---------- bảng tính ---------- */
fn a1(s: &str) -> Option<(usize, usize)> { let s: String = s.chars().filter(|c| *c != '$').collect(); let n = s.find(|c: char| c.is_ascii_digit())?; if n == 0 || n > 3 || !s[..n].bytes().all(|b| b.is_ascii_alphabetic()) { return None; } let c = s[..n].bytes().fold(0usize, |a, b| a * 26 + (b.to_ascii_uppercase() - b'A') as usize + 1); let r: usize = s[n..].parse().ok()?; (r > 0 && r <= 1 << 20 && c <= 1 << 14).then(|| (r - 1, c - 1)) }
fn area(s: &str) -> Option<[usize; 4]> { if let Some((a, b)) = s.split_once(':') { let w = |x: &str| x.trim().trim_start_matches('$').to_string(); let (a, b) = (w(a), w(b)); let al = |x: &str| !x.is_empty() && x.bytes().all(|c| c.is_ascii_alphabetic()); if al(&a) && al(&b) { let (p, q) = (a1(&format!("{}1", a))?.1, a1(&format!("{}1", b))?.1); return Some([0, p.min(q), (1 << 20) - 1, p.max(q)]); } } let (a, b) = s.split_once(':').unwrap_or((s, s)); let (a, b) = (a1(a.trim())?, a1(b.trim())?); Some([a.0.min(b.0), a.1.min(b.1), a.0.max(b.0), a.1.max(b.1)]) }
fn q(s: &str, o: &mut String) { o.push('"'); for c in s.chars() { match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), c if (c as u32) < 32 || c == '\u{2028}' || c == '\u{2029}' => o.push_str(&format!("\\u{:04x}", c as u32)), c => o.push(c) } } o.push('"'); }
fn strings(s: &str) -> Vec<String> { let mut v = Vec::new(); let (mut t, mut ph) = (false, 0); let mut c = String::new(); for e in xml(s) { match e { Ev::Open("si", _, sc) => { c.clear(); if sc { v.push(String::new()); } } Ev::Close("si") => v.push(ctl(std::mem::take(&mut c))), Ev::Open("t", _, sc) => t = !sc, Ev::Close("t") => t = false, Ev::Open("rPh", _, false) => ph += 1, Ev::Close("rPh") => ph -= 1, Ev::Text(x, raw) if t && ph == 0 => c += &if raw { x.to_string() } else { unesc(x) }, _ => {} } } v }
/// Kiểu của ô: định dạng số, căn ngang (1 trái, 2 giữa, 3 phải, 0 theo loại dữ liệu), căn dọc (0 trên, 1 giữa, 2 dưới)
fn styles(s: &str) -> Vec<(String, u8, u8)> {
    let mut f: HashMap<u32, String> = HashMap::new(); let mut v: Vec<(String, u8, u8)> = Vec::new(); let mut on = false;
    for e in xml(s) { match e { Ev::Open("numFmt", a, _) => if let (Some(i), Some(c)) = (at(a, "numFmtId").and_then(|x| x.parse().ok()), at(a, "formatCode")) { f.insert(i, c); }, Ev::Open("cellXfs", ..) => on = true, Ev::Close("cellXfs") => on = false,
        Ev::Open("xf", a, _) if on => { let i = at(a, "numFmtId").and_then(|x| x.parse().ok()).unwrap_or(0); v.push((f.get(&i).cloned().unwrap_or_else(|| builtin(i).into()), 0, 2)); }
        Ev::Open("alignment", a, _) if on => if let Some(x) = v.last_mut() { x.1 = match at(a, "horizontal").as_deref() { Some("left") => 1, Some("center" | "centerContinuous") => 2, Some("right") => 3, _ => 0 }; x.2 = match at(a, "vertical").as_deref() { Some("top") => 0, Some("center") => 1, _ => 2 }; }, _ => {} } } v
}
/// want: tên trang, U+001F, vùng (A1:F10 hay tên vùng); để trống: trang đầu, mọi ô có dữ liệu.
/// Ra: JSON { sheets, names, sheet, ref: [hàng, cột, hàng cuối, cột cuối], cells: [[hàng, cột, chữ, loại 0 chữ | 1 số, căn ngang, căn dọc]…] (tính từ góc vùng), merges, cols: [bề rộng (số ký tự)…] } hoặc { err }
pub fn run(d: &[u8], want: &str) -> String { read(d, want).unwrap_or_else(|e| format!("{{\"err\":\"{}\"}}", e)) }
fn read(d: &[u8], want: &str) -> Result<String, &'static str> {
    if d.starts_with(&[0xd0, 0xcf, 0x11, 0xe0]) { return Err("old"); } let z = Zip::open(d).ok_or("bad")?; let wb = z.get("xl/workbook.xml").ok_or("bad")?; let rel = z.get("xl/_rels/workbook.xml.rels").unwrap_or_default(); let mut rl: HashMap<String, (String, String)> = HashMap::new();
    for e in xml(&rel) { if let Ev::Open("Relationship", a, _) = e { if let (Some(i), Some(t)) = (at(a, "Id"), at(a, "Target")) { rl.insert(i, (if t.starts_with('/') { t } else { format!("xl/{}", t) }, at(a, "Type").unwrap_or_default())); } } }
    let (mut sh, mut nm, mut d04): (Vec<(String, String)>, Vec<(String, String, Option<usize>)>, bool) = (vec![], vec![], false); let mut dn: Option<(String, Option<usize>)> = None;
    for e in xml(&wb) { match e { Ev::Open("workbookPr", a, _) => d04 = matches!(at(a, "date1904").as_deref(), Some("1" | "true")), Ev::Open("sheet", a, _) => if let (Some(n), Some(r)) = (at(a, "name"), at(a, "r:id").or_else(|| at(a, "id"))) { if let Some(t) = rl.get(&r).filter(|t| t.1.ends_with("/worksheet") || t.1.is_empty()) { sh.push((n, t.0.clone())); } },
        Ev::Open("definedName", a, false) => dn = at(a, "name").map(|n| (n, at(a, "localSheetId").and_then(|x| x.parse().ok()))), Ev::Text(t, _) => if let Some((n, i)) = dn.take() { nm.push((n, unesc(t), i)); }, _ => {} } }
    if sh.is_empty() { return Err("bad"); } let (ws, wr) = want.split_once('\u{1f}').unwrap_or((want, "")); let (mut ws, mut wr) = (ws.trim().to_string(), wr.trim().to_string());
    let split = |s: &str| -> Option<(String, [usize; 4])> { let (a, b) = s.trim().trim_start_matches('=').rsplit_once('!')?; let a = a.trim(); let a = a.strip_prefix('\'').and_then(|x| x.strip_suffix('\'')).map_or(a.to_string(), |x| x.replace("''", "'")); Some((a, area(b)?)) };
    let low = |s: &str| s.to_lowercase(); let defs: Vec<(String, String, [usize; 4])> = nm.iter().filter(|n| !n.0.starts_with("_xlnm")).filter_map(|n| split(&n.1).map(|(s, r)| (n.0.clone(), s, r))).collect();
    let mut o = String::from("{\"sheets\":["); for (k, s) in sh.iter().enumerate() { if k > 0 { o.push(','); } q(&s.0, &mut o); } o.push_str("],\"names\":["); for (k, n) in defs.iter().enumerate() { if k > 0 { o.push(','); } o.push('['); q(&n.0, &mut o); o.push(','); q(&n.1, &mut o); o.push(']'); } if ws == "?" { o.push_str("]}"); return Ok(o); } // chỉ hỏi tên các trang
    let mut rg = None; if !wr.is_empty() { if let Some((s, r)) = split(&wr) { ws = s; rg = Some(r); wr.clear(); } else { rg = area(&wr); if rg.is_none() { let q = defs.iter().filter(|n| low(&n.0) == low(&wr)).collect::<Vec<_>>(); let n = q.iter().find(|n| low(&n.1) == low(&ws)).or(q.first()).ok_or("range")?; ws = n.1.clone(); rg = Some(n.2); } } }
    let i = if ws.is_empty() { 0 } else { sh.iter().position(|s| low(&s.0) == low(&ws)).or_else(|| { let n = defs.iter().find(|n| low(&n.0) == low(&ws))?; rg = Some(n.2); sh.iter().position(|s| low(&s.0) == low(&n.1)) }).ok_or("sheet")? };
    let part = |k: &str, dflt: &str| rl.values().find(|t| t.1.ends_with(k)).and_then(|t| z.get(&t.0)).or_else(|| z.get(dflt)).unwrap_or_default(); let (ss, st) = (strings(&part("/sharedStrings", "xl/sharedstrings.xml")), styles(&part("/styles", "xl/styles.xml"))); let s = z.get(&sh[i].1).ok_or("bad")?;
    let mut cells: Vec<(usize, usize, String, u8, u8, u8)> = Vec::new(); let (mut mg, mut wd): (Vec<[usize; 4]>, Vec<(usize, usize, f64)>) = (vec![], vec![]); let mut dw = 8.43; let (mut r, mut c, mut ty, mut sx) = (0usize, 0usize, String::new(), 0usize); let (mut row, mut nc) = (0usize, 0usize); let (mut v, mut tx) = (String::new(), String::new()); let (mut iv, mut it, mut ph) = (false, false, 0);
    for e in xml(&s) { match e {
        Ev::Open("row", a, _) => { r = at(a, "r").and_then(|x| x.parse::<usize>().ok()).map_or(row, |x| x.saturating_sub(1)); row = r + 1; nc = 0; }
        Ev::Open("c", a, sc) => { (r, c) = at(a, "r").and_then(|x| a1(&x)).unwrap_or((r, nc)); nc = c + 1; ty = at(a, "t").unwrap_or_default(); sx = at(a, "s").and_then(|x| x.parse().ok()).unwrap_or(0); v.clear(); tx.clear(); if sc { ty.clear(); } }
        Ev::Open("v", _, sc) => iv = !sc, Ev::Close("v") => iv = false, Ev::Open("t", _, sc) => it = !sc, Ev::Close("t") => it = false, Ev::Open("rPh", _, false) => ph += 1, Ev::Close("rPh") => ph -= 1,
        Ev::Text(x, raw) if iv || (it && ph == 0) => { let x = if raw { x.to_string() } else { unesc(x) }; if iv { v += &x; } else { tx += &x; } }
        Ev::Close("c") => {
            let d0 = (String::new(), 0, 2); let f = st.get(sx).unwrap_or(&d0); let text = |s: String| -> String { let q = sections(&f.0); let k = if q.len() > 3 { Some(&q[3]) } else { q.iter().find(|x| x.contains('@')) }; match k { Some(k) if k.trim() != "@" && !s.is_empty() => lex(k).1.iter().map(|t| match t { Tk::Lit(l) => l.clone(), Tk::Text => s.clone(), _ => String::new() }).collect::<String>().trim().to_string(), _ => s } };
            let (s, n) = match ty.as_str() { "s" => (text(v.trim().parse::<usize>().ok().and_then(|i| ss.get(i)).cloned().unwrap_or_default()), 0), "inlineStr" => (text(ctl(tx.clone())), 0), "str" => (text(ctl(v.clone())), 0), "b" => ((if v.trim() == "1" { "TRUE" } else { "FALSE" }).into(), 2), "e" | "d" => (v.clone(), 2), _ => match v.trim().parse::<f64>() { Ok(x) => (show(x, &f.0, d04), 1), _ => (String::new(), 0) } };
            if !s.is_empty() { cells.push((r, c, s, n, f.1, f.2)); if cells.len() > 2_000_000 { return Err("big"); } }
        }
        Ev::Open("mergeCell", a, _) => mg.extend(at(a, "ref").and_then(|x| area(&x))), Ev::Open("sheetFormatPr", a, _) => if let Some(x) = at(a, "defaultColWidth").and_then(|x| x.parse().ok()) { dw = x; },
        Ev::Open("col", a, _) => { let g = |k: &str| at(a, k).and_then(|x| x.parse::<f64>().ok()); if let (Some(a), Some(b), Some(w)) = (g("min"), g("max"), g("width")) { wd.push((a as usize, b as usize, w)); } } _ => {}
    } }
    let full = rg.unwrap_or_else(|| { let mut b = [usize::MAX, usize::MAX, 0, 0]; for x in &cells { b = [b[0].min(x.0), b[1].min(x.1), b[2].max(x.0), b[3].max(x.1)]; } for m in &mg { if b[0] != usize::MAX && m[0] <= b[2] && m[1] <= b[3] { b[2] = b[2].max(m[2]); b[3] = b[3].max(m[3]); } } b }); if full[0] == usize::MAX { return Err("empty"); }
    // vùng chọn cả cột: dừng ở hàng cuối có dữ liệu
    let [a, b, mut e, mut f] = full; if (e - a + 1) * (f - b + 1) > 100_000 { let ins = || cells.iter().filter(|x| x.0 >= a && x.0 <= full[2] && x.1 >= b && x.1 <= full[3]); e = ins().map(|x| x.0).max().ok_or("empty")?; f = ins().map(|x| x.1).max().ok_or("empty")?; if (e - a + 1) * (f - b + 1) > 100_000 { return Err("big"); } }
    o.push_str("],\"sheet\":"); q(&sh[i].0, &mut o); o.push_str(&format!(",\"ref\":[{},{},{},{}],\"cells\":[", a, b, e, f)); let mut first = true;
    for x in cells.iter().filter(|x| x.0 >= a && x.0 <= e && x.1 >= b && x.1 <= f) { if !first { o.push(','); } first = false; o.push_str(&format!("[{},{},", x.0 - a, x.1 - b)); q(&x.2, &mut o); o.push_str(&format!(",{},{},{}]", x.3, x.4, x.5)); }
    o.push_str("],\"merges\":["); first = true; for m in &mg { let m = [m[0].max(a), m[1].max(b), m[2].min(e), m[3].min(f)]; if m[0] > m[2] || m[1] > m[3] || (m[0] == m[2] && m[1] == m[3]) { continue; } if !first { o.push(','); } first = false; o.push_str(&format!("[{},{},{},{}]", m[0] - a, m[1] - b, m[2] - a, m[3] - b)); }
    o.push_str("],\"cols\":["); for c in b..=f { if c > b { o.push(','); } o.push_str(&format!("{}", wd.iter().find(|w| c + 1 >= w.0 && c < w.1).map_or(dw, |w| w.2))); } o.push_str("]}"); Ok(o)
}
/// Thử riêng định dạng số (phép thử): số, U+001F, định dạng
pub fn fmt(s: &str) -> String { let (a, b) = s.split_once('\u{1f}').unwrap_or((s, "")); show(a.trim().parse().unwrap_or(0.0), b, false) }
