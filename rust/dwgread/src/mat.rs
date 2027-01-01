//! Vật liệu (MATERIAL) và kiểu hiển thị (VISUALSTYLE, từ đời 2013): DWG ↔ cặp mã nhóm giống DXF, và phần thuộc tính tệp (SummaryInfo).
//! Thứ tự trường đo trên tệp do AutoCAD 2026 ghi ra mọi đời từ cùng một bản vẽ.
use crate::{Bits, Val};

/// Trường của MATERIAL theo thứ tự trong DWG. t chữ, c màu (cách lấy, hệ số, màu), m ảnh phủ (độ trộn, chiếu, lát, tự co, ma trận, nguồn, tệp), d số thực, l số nguyên.
/// Phần sau '|' chỉ có từ 2007.
pub(crate) enum F { T(i32), C([i32; 3]), M([i32; 7]), D(i32, f64), L(i32, f64), New }
pub(crate) const MAT: &[F] = &[F::T(1), F::T(2), F::C([70, 40, 90]), F::C([71, 41, 91]), F::M([42, 73, 74, 75, 43, 72, 3]), F::C([76, 45, 92]), F::M([46, 78, 79, 170, 47, 77, 4]), F::D(44, 0.5),
    F::M([48, 172, 173, 174, 49, 171, 6]), F::D(140, 1.0), F::M([141, 176, 177, 178, 142, 175, 7]), F::M([143, 270, 271, 272, 144, 179, 8]), F::D(145, 1.0), F::M([146, 274, 275, 276, 147, 273, 9]),
    F::New, F::D(148, 0.0), F::D(-90, 0.0), F::D(468, 0.0), F::L(93, 0.0), F::L(94, 63.0), F::L(-1, 0.0)];
/// Mã của 58 thuộc tính kiểu hiển thị (mỗi thuộc tính kèm một cờ 176)
pub(crate) const VST: [i32; 58] = [90, 90, 90, 90, 40, 40, 62, 90, 90, 62, 62, 90, 90, 40, 90, 62, 40, 90, 90, 90, 62, 90, 90, 90, 290, 90, 40, 90, 290, 290, 290, 290, 290, 290, 290, 290, 290, 90, 40, 40, 90, 62, 90, 90, 62, 290, 90, 90, 90, 290, 90,
    62, 40, 90, 1, 290, 40, 40];

fn p(g: &mut Vec<Val>, c: i32, v: Val) { g.push(Val::N(c as f64)); g.push(v); }
pub(crate) fn decode(r: &mut Bits, ty: &str, ver: u32) -> Option<Vec<Val>> {
    let mut g = Vec::with_capacity(256); let n = Val::N;
    if ty == "VISUALSTYLE" {
        if ver < crate::R2013 { return None; } // đời cũ có bộ thuộc tính khác; AutoCAD tự dựng lại
        let s = r.t(); p(&mut g, 2, Val::S(s)); let t = r.bl(); p(&mut g, 70, n(t as f64)); r.bs(); p(&mut g, 177, n(3.0)); let b = r.b(); p(&mut g, 291, n(b as f64)); p(&mut g, 70, n(VST.len() as f64));
        for c in VST {
            match c {
                62 => { let u = r.cmc_raw() as u32; match u >> 24 { 0xc0 => p(&mut g, 62, n(256.0)), 0xc1 => p(&mut g, 62, n(0.0)), 0xc2 => { p(&mut g, 62, n(7.0)); p(&mut g, 420, n((u & 0xffffff) as f64)); } 0xc3 => p(&mut g, 62, n((u & 0xff) as f64)), _ => p(&mut g, 62, n(257.0)) } }
                90 => { let v = r.bl(); p(&mut g, c, n(v as f64)); } 290 => { let v = r.b(); p(&mut g, c, n(v as f64)); } 40 => { let v = r.bd(); p(&mut g, c, n(v)); } _ => { let s = r.t(); p(&mut g, c, Val::S(s)); }
            }
            let f = r.bs(); p(&mut g, 176, n(f as f64)); if r.pos > r.lim { return None; }
        }
        return Some(g);
    }
    for f in MAT {
        match *f {
            F::T(c) => { let s = r.t(); p(&mut g, c, Val::S(s)); }
            F::C([a, b, c]) => { let m = r.rc(); p(&mut g, a, n(m as f64)); let k = r.bd(); p(&mut g, b, n(k)); if m == 1 { let u = r.bl(); p(&mut g, c, n(u as f64)); } }
            F::M([b, pj, tl, at, mx, src, file]) => {
                let v = r.bd(); p(&mut g, b, n(v)); for c in [pj, tl, at] { let v = r.rc(); p(&mut g, c, n(v as f64)); } for _ in 0..16 { let v = r.bd(); p(&mut g, mx, n(v)); }
                let s = r.rc(); p(&mut g, src, n(s as f64)); if s == 1 { let t = r.t(); p(&mut g, file, Val::S(t)); } else if s > 1 { return None; } // hoa văn tạo bằng công thức: không đọc
            }
            F::D(c, _) => { let v = r.bd(); if c > 0 { p(&mut g, c, n(v)); } else if v != 0.0 { p(&mut g, -c, n(v)); } }
            F::L(c, _) => { let v = r.bl(); if c > 0 { p(&mut g, c, n(v as f64)); } }
            F::New => if ver < crate::R2007 { break; }
        }
        if r.pos > r.lim { return None; }
    }
    Some(g)
}

/// Thuộc tính tệp: tên trường như biến đầu tệp của DXF; thuộc tính riêng có mã 0, 1, 2…
pub(crate) const INFO: [&str; 8] = ["$TITLE", "$SUBJECT", "$AUTHOR", "$KEYWORDS", "$COMMENTS", "$LASTSAVEDBY", "$REVISIONNUMBER", "$HYPERLINKBASE"];
type Info = Vec<(&'static str, Vec<(String, Vec<u16>)>)>;
/// Phần AcDb:SummaryInfo (2004+)
pub(crate) fn summary(b: &[u8], ver: u32, dec: &dyn Fn(&[u8]) -> Vec<u16>) -> Info {
    let mut i = 0usize; let mut o: Info = Vec::new();
    let u2 = |i: usize| b.get(i..i + 2).map(|s| u16::from_le_bytes([s[0], s[1]]));
    let s = |i: &mut usize| -> Option<Vec<u16>> {
        let l = u2(*i)? as usize; *i += 2; let w = if ver >= crate::R2007 { 2 } else { 1 }; let d = b.get(*i..*i + l * w)?; *i += l * w;
        Some(if w == 2 { d.chunks(2).map(|q| u16::from_le_bytes([q[0], q[1]])).take_while(|&c| c != 0).collect() } else { dec(&d[..d.iter().position(|&c| c == 0).unwrap_or(d.len())]) })
    };
    for k in INFO { let Some(t) = s(&mut i) else { return o }; if !t.is_empty() { o.push((k, vec![("1".into(), t)])); } }
    i += 24; let Some(n) = u2(i) else { return o }; i += 2; let (mut a, mut v) = (Vec::new(), Vec::new());
    for k in 0..n.min(1000) { let (Some(x), Some(y)) = (s(&mut i), s(&mut i)) else { break }; a.push((k.to_string(), x)); v.push((k.to_string(), y)); }
    if !a.is_empty() { o.push(("$CUSTOMPROPERTYTAG", a)); o.push(("$CUSTOMPROPERTY", v)); } o
}
/// XRECORD "DWGPROPS" (đời 2000): cặp mã → như trên
pub(crate) fn props(g: &[(i32, Vec<u16>)]) -> Info {
    let mut o: Info = Vec::new(); let (mut a, mut v) = (Vec::new(), Vec::new());
    for (c, s) in g.iter().skip(1) {
        let k = match c { 2 => 0, 3 => 1, 4 => 2, 7 => 3, 6 => 4, 8 => 5, 9 => 6, 1 => 7, 300..=309 => { if let Some(e) = s.iter().position(|&x| x == 61) { if e > 0 { let n = a.len().to_string(); a.push((n.clone(), s[..e].to_vec())); v.push((n, s[e + 1..].to_vec())); } } continue; } _ => continue };
        if !s.is_empty() { o.push((INFO[k], vec![("1".into(), s.clone())])); }
    }
    if !a.is_empty() { o.push(("$CUSTOMPROPERTYTAG", a)); o.push(("$CUSTOMPROPERTY", v)); } o
}

/// Thiết lập của bản vẽ mà CADIQQ không dùng tới nhưng phải giữ khi lưu lại: tên biến, mã DXF, giá trị lúc không có gì
pub(crate) const VARS: [(&str, i32, f64); 62] = [("LUNITS", 70, 2.0), ("LUPREC", 70, 4.0), ("AUNITS", 70, 0.0), ("AUPREC", 70, 0.0), ("ANGBASE", 50, 0.0), ("ANGDIR", 70, 0.0), ("LIMCHECK", 70, 0.0), ("PSLTSCALE", 70, 1.0),
    ("PLINEGEN", 70, 0.0), ("VISRETAIN", 70, 1.0), ("ORTHOMODE", 70, 0.0), ("QTEXTMODE", 70, 0.0), ("REGENMODE", 70, 1.0), ("DISPSILH", 70, 0.0), ("SKPOLY", 70, 0.0), ("PDMODE", 70, 0.0), ("PDSIZE", 40, 0.0),
    ("SPLINETYPE", 70, 6.0), ("SPLINESEGS", 70, 8.0), ("SURFTAB1", 70, 6.0), ("SURFTAB2", 70, 6.0), ("SURFTYPE", 70, 6.0), ("SURFU", 70, 6.0), ("SURFV", 70, 6.0), ("CMLJUST", 70, 0.0), ("CMLSCALE", 40, 1.0), ("ISOLINES", 70, 4.0), ("MAXACTVP", 70, 64.0), ("UNITMODE", 70, 0.0),
    ("USERI1", 70, 0.0), ("USERI2", 70, 0.0), ("USERI3", 70, 0.0), ("USERI4", 70, 0.0), ("USERI5", 70, 0.0), ("USERR1", 40, 0.0), ("USERR2", 40, 0.0), ("USERR3", 40, 0.0), ("USERR4", 40, 0.0), ("USERR5", 40, 0.0),
    ("CELTSCALE", 40, 1.0), ("TRACEWID", 40, 0.05), ("SKETCHINC", 40, 0.1), ("FILLETRAD", 40, 0.0), ("PLINEWID", 40, 0.0), ("CHAMFERA", 40, 0.0), ("CHAMFERB", 40, 0.0), ("CHAMFERC", 40, 0.0), ("CHAMFERD", 40, 0.0), ("FACETRES", 40, 0.5),
    ("THICKNESS", 40, 0.0), ("ELEVATION", 40, 0.0), ("TDUCREATE", 40, 0.0), ("TDINDWG", 40, 0.0), ("CELWEIGHT", 370, -1.0), ("LWDISPLAY", 290, 0.0), ("ENDCAPS", 280, 0.0), ("JOINSTYLE", 280, 0.0), ("SORTENTS", 280, 127.0), ("HIDETEXT", 280, 1.0), ("DIMASSOC", 280, 2.0), ("SHADEDIF", 70, 70.0), ("SHADEDGE", 70, 3.0)];
thread_local! { /// tên biến kèm dấu $ (62 tên, tạo một lần)
    pub(crate) static DNAMES: std::cell::RefCell<std::collections::BTreeMap<&'static str, &'static str>> = const { std::cell::RefCell::new(std::collections::BTreeMap::new()) }; }
/// Vật liệu bản vẽ nào cũng có
pub(crate) const MAT0: [&str; 3] = ["ByLayer", "ByBlock", "Global"];
/// Kiểu hiển thị AutoCAD tự dựng lại khi mở
pub(crate) const VST0: [&str; 26] = ["2dWireframe", "3D Hidden", "3dWireframe", "Basic", "Brighten", "ColorChange", "Conceptual", "Dim", "EdgeColorOff", "Facepattern", "Flat", "FlatWithEdges", "Gouraud", "GouraudWithEdges", "Hidden", "JitterOff", "Linepattern", "OverhangOff", "Realistic", "Shaded",
    "Shaded with edges", "Shades of Gray", "Sketchy", "Thicken", "Wireframe", "X-Ray"];
/// Kiểu hiển thị đọc từ DXF có đúng bộ 58 thuộc tính (đời 2013 trở lên) không
pub(crate) fn vs_ok(codes: impl Iterator<Item = i32>) -> bool {
    let c: Vec<i32> = codes.filter(|c| *c < 1000).collect(); let Some(a) = c.iter().position(|x| *x == 70) else { return false }; let Some(b) = c[a + 1..].iter().position(|x| *x == 70) else { return false };
    c[a + b + 2..].iter().copied().filter(|x| *x != 176 && *x != 420 && *x != 430).eq(VST)
}
/// Có giữ định nghĩa này không: của riêng bản vẽ, hoặc là kiểu hiển thị có khung nhìn đang dùng (trừ khung dây 2D, vốn là mặc định)
pub(crate) fn keep(ty: &str, name: &str, used: bool, f: &dyn Fn(i32) -> Option<f64>) -> bool { own(ty, name, f) || (ty == "VISUALSTYLE" && used && !name.eq_ignore_ascii_case(VST0[0])) }
/// Định nghĩa này có phải của riêng bản vẽ không (`f`: giá trị của một mã, chữ rỗng = không có)
pub(crate) fn own(ty: &str, name: &str, f: &dyn Fn(i32) -> Option<f64>) -> bool {
    if ty == "VISUALSTYLE" { return !name.is_empty() && !VST0.iter().any(|n| n.eq_ignore_ascii_case(name)); }
    !name.is_empty() && (!MAT0.iter().any(|n| n.eq_ignore_ascii_case(name)) || [70, 71, 76].iter().any(|&c| f(c) == Some(1.0)) || [3, 4, 6, 7, 8, 9].iter().any(|&c| f(c).is_some()) || f(140).is_some_and(|x| x != 1.0))
}

/// Dữ liệu mở rộng (XDATA) của phần mềm khác: CADIQQ không dùng, chỉ giữ để ghi lại. Tên của AutoCAD, CADIQQ thì đã có chỗ đọc, ghi riêng
pub(crate) fn foreign(app: &str) -> bool {
    let a = app.trim().as_bytes(); let on = |p: &str| a.len() >= p.len() && a[..p.len()].eq_ignore_ascii_case(p.as_bytes());
    !a.is_empty() && !["ACAD", "ACDB", "ACCM", "ADESK", "CADIQQ", "HATCHBACKGROUNDCOLOR", "GRADIENTCOLOR", "PLOTTRANSPARENCY"].iter().any(|p| on(p))
}
