//! Chạy nội dung trang PDF thành danh sách lệnh vẽ (số thực 32 bit) cho js/media.js vẽ lên Canvas hoặc ghi SVG.
//! Toạ độ: điểm (1/72 inch), gốc ở góc dưới trái của trang sau khi xoay, trục y hướng lên.
//!  1 x y dời · 2 x y thẳng · 3 x1 y1 x2 y2 x y cong · 4 đóng · 10 hết đường
//!  11 luật r g b a: tô · 12 n r g b a rộng đầu góc nhọn pha n×nét: vẽ nét · 13 luật: cắt · 14 cất · 15 trả
//!  16 glyph kiểu r g b a m6 rộng · 17 mã-chữ kiểu-phông r g b a m6 rộng-chữ (phông không nhúng) · 18 ảnh a m6 · 19 kiểu hoà màu
//!  20 n loại nối0 nối1 a x0 y0 r0 x1 y1 r1 m6 n×(t r g b): chuyển màu · 21 độ-dài i0 i1 j0 j1 xx xy yx yy: lặp khối lệnh sau · 22 glyph n …: hình chữ
//!  25 mã n loại nền t0…t16 lệnh…: định nghĩa mặt nạ mờ (loại 1 độ sáng, 2 độ đục; nền: độ sáng ngoài mặt nạ; t: bảng chuyển) · 23 mã x0 y0 x1 y1: mở lớp vẽ riêng · 24: đóng lớp, nhân với mặt nạ
use crate::pdf::{op, key, Dict, Doc, Lex, Ob, Strm};
use crate::pfont::{agl, app, mul, table, Face, M6};
use crate::{ccitt, jbig2, jpx, jpeg, pnames as N, tiff};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

const I6: M6 = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
type Rgb = [f32; 3];

/* ---------- hàm số ---------- */
enum Func { Samp { dom: Vec<f64>, rng: Vec<f64>, size: Vec<usize>, enc: Vec<f64>, dec: Vec<f64>, v: Vec<f32> }, Exp { dom: Vec<f64>, a: Vec<f64>, b: Vec<f64>, n: f64 }, Stitch { dom: Vec<f64>, f: Vec<Func>, bd: Vec<f64>, enc: Vec<f64> }, Ps { dom: Vec<f64>, rng: Vec<f64>, c: Vec<Ob> }, Many(Vec<Func>) }
impl Func {
    fn load(d: &Doc, o: &Ob, dep: u32) -> Option<Func> {
        if dep > 8 { return None; } let o = d.res(o); if let Ob::Arr(a) = &o { return Some(Func::Many(a.iter().map(|f| Func::load(d, f, dep + 1)).collect::<Option<Vec<_>>>()?)); }
        let m = d.dict(&o)?; let (dom, rng) = (d.numk(m, "Domain"), d.numk(m, "Range")); let or = |v: Vec<f64>, z: &[f64]| if v.is_empty() { z.to_vec() } else { v };
        match d.get(m, "FunctionType").num()? as i32 {
            0 => { let Ob::Stream(s) = &o else { return None }; let raw = d.stream(s).d; let size: Vec<usize> = d.numk(m, "Size").iter().map(|v| (*v as usize).max(1)).collect(); let b = d.get(m, "BitsPerSample").num()? as usize; let k = rng.len() / 2; let n = size.iter().product::<usize>().checked_mul(k)?; if n > 1 << 24 || size.len() * 2 > dom.len() || size.is_empty() || b == 0 || b > 32 { return None; }
                let mx = ((1u64 << b) - 1) as f64; let mut bp = 0; let v = (0..n).map(|_| { let mut q = 0u64; for _ in 0..b { q = q << 1 | (raw.get(bp / 8).copied().unwrap_or(0) >> (7 - bp % 8) & 1) as u64; bp += 1; } (q as f64 / mx) as f32 }).collect();
                let e0: Vec<f64> = size.iter().flat_map(|&s| [0.0, s as f64 - 1.0]).collect(); Some(Func::Samp { enc: or(d.numk(m, "Encode"), &e0), dec: or(d.numk(m, "Decode"), &rng), dom, rng, size, v }) }
            2 => Some(Func::Exp { a: or(d.numk(m, "C0"), &[0.0]), b: or(d.numk(m, "C1"), &[1.0]), n: d.get(m, "N").num().unwrap_or(1.0), dom: or(dom, &[0.0, 1.0]) }),
            3 => { let Ob::Arr(a) = d.get(m, "Functions") else { return None }; let f = a.iter().map(|f| Func::load(d, f, dep + 1)).collect::<Option<Vec<_>>>()?; let (bd, enc) = (d.numk(m, "Bounds"), d.numk(m, "Encode")); if f.is_empty() || bd.len() + 1 < f.len() || enc.len() < f.len() * 2 { return None; } Some(Func::Stitch { f, bd, enc, dom: or(dom, &[0.0, 1.0]) }) }
            4 => { let Ob::Stream(s) = &o else { return None }; let raw = d.stream(s).d; match Lex::new(&raw, 0).next(0, false)? { Ob::Arr(c) => Some(Func::Ps { dom, rng, c: c.to_vec() }), _ => None } }
            _ => None,
        }
    }
    fn run(&self, x: &[f64]) -> Vec<f64> {
        let cl = |v: f64, r: &[f64], i: usize| if r.len() > i * 2 + 1 { v.max(r[i * 2]).min(r[i * 2 + 1]) } else { v }; let x0 = x.first().copied().unwrap_or(0.0);
        match self {
            Func::Many(f) => f.iter().flat_map(|f| f.run(x).into_iter().take(1)).collect(),
            Func::Exp { dom, a, b, n } => { let t = cl(x0, dom, 0).powf(*n); (0..a.len().min(b.len())).map(|i| a[i] + t * (b[i] - a[i])).collect() }
            Func::Stitch { dom, f, bd, enc } => { let t = cl(x0, dom, 0); let k = bd.iter().take(f.len() - 1).filter(|b| t >= **b).count(); let (lo, hi) = (if k == 0 { dom[0] } else { bd[k - 1] }, if k == f.len() - 1 { dom[1] } else { bd[k] }); let u = if hi > lo { (t - lo) / (hi - lo) } else { 0.0 }; f[k].run(&[enc[k * 2] + u * (enc[k * 2 + 1] - enc[k * 2])]) }
            Func::Samp { dom, rng, size, enc, dec, v } => {
                let m = size.len(); let k = rng.len() / 2; let mut out = vec![0.0; k]; let mut e = Vec::new(); for i in 0..m { let t = cl(x.get(i).copied().unwrap_or(0.0), dom, i); let w = dom[i * 2 + 1] - dom[i * 2]; let g = |j: usize| enc.get(j).copied().unwrap_or(0.0); let q = g(i * 2) + if w != 0.0 { (t - dom[i * 2]) / w * (g(i * 2 + 1) - g(i * 2)) } else { 0.0 }; e.push(q.max(0.0).min(size[i] as f64 - 1.0)); }
                for c in 0..1usize << m.min(8) { let (mut w, mut at, mut st) = (1.0, 0, 1); for i in 0..m { let f = e[i].floor(); let up = c >> i & 1; w *= if up == 1 { e[i] - f } else { 1.0 - (e[i] - f) }; at += st * ((f as usize + up).min(size[i] - 1)); st *= size[i]; } if w > 0.0 { for j in 0..k { out[j] += w * v[at * k + j] as f64; } } }
                (0..k).map(|j| cl(dec.get(j * 2).copied().unwrap_or(0.0) + out[j] * (dec.get(j * 2 + 1).copied().unwrap_or(1.0) - dec.get(j * 2).copied().unwrap_or(0.0)), rng, j)).collect()
            }
            Func::Ps { dom, rng, c } => { let mut s: Vec<f64> = x.iter().enumerate().map(|(i, v)| cl(*v, dom, i)).collect(); ps(c, &mut s, 0); let k = rng.len() / 2; let n = s.len().saturating_sub(k); let mut r: Vec<f64> = s.split_off(n); r.resize(k, 0.0); r.iter().enumerate().map(|(i, v)| cl(*v, rng, i)).collect() }
        }
    }
}
fn ps(c: &[Ob], s: &mut Vec<f64>, dep: u32) {
    if dep > 20 { return; } let body = |o: Option<&Ob>| -> Vec<Ob> { if let Some(Ob::Arr(a)) = o { a.to_vec() } else { vec![] } };
    for (i, o) in c.iter().enumerate() {
        match o { Ob::Num(v) => s.push(*v), Ob::Bool(b) => s.push(*b as i32 as f64), Ob::Op(w) => {
            let mut p = || s.pop().unwrap_or(0.0); let w = *w;
            macro_rules! two { ($f:expr) => {{ let b = p(); let a = p(); let f: fn(f64, f64) -> f64 = $f; s.push(f(a, b)); }} } macro_rules! one { ($f:expr) => {{ let a = p(); let f: fn(f64) -> f64 = $f; s.push(f(a)); }} }
            if w == op("add") { two!(|a, b| a + b) } else if w == op("sub") { two!(|a, b| a - b) } else if w == op("mul") { two!(|a, b| a * b) } else if w == op("div") { two!(|a, b| if b != 0.0 { a / b } else { 0.0 }) } else if w == op("idiv") { two!(|a, b| if b != 0.0 { (a / b).trunc() } else { 0.0 }) } else if w == op("mod") { two!(|a, b| if b != 0.0 { a % b } else { 0.0 }) }
            else if w == op("neg") { one!(|a| -a) } else if w == op("abs") { one!(|a| a.abs()) } else if w == op("sqrt") { one!(|a| a.max(0.0).sqrt()) } else if w == op("sin") { one!(|a| a.to_radians().sin()) } else if w == op("cos") { one!(|a| a.to_radians().cos()) } else if w == op("ln") { one!(|a| a.ln()) } else if w == op("log") { one!(|a| a.log10()) } else if w == op("exp") { two!(|a, b| a.powf(b)) } else if w == op("cvr") { }
            else if w == op("cvi") || w == key(b"truncate") { one!(|a| a.trunc()) } else if w == key(b"floor") { one!(|a| a.floor()) } else if w == key(b"ceiling") { one!(|a| a.ceil()) } else if w == key(b"round") { one!(|a| (a + 0.5).floor()) } else if w == op("atan") { two!(|a, b| a.atan2(b).to_degrees().rem_euclid(360.0)) }
            else if w == op("eq") { two!(|a, b| (a == b) as i32 as f64) } else if w == op("ne") { two!(|a, b| (a != b) as i32 as f64) } else if w == op("gt") { two!(|a, b| (a > b) as i32 as f64) } else if w == op("ge") { two!(|a, b| (a >= b) as i32 as f64) } else if w == op("lt") { two!(|a, b| (a < b) as i32 as f64) } else if w == op("le") { two!(|a, b| (a <= b) as i32 as f64) }
            else if w == op("and") { two!(|a, b| (a as i64 & b as i64) as f64) } else if w == op("or") { two!(|a, b| (a as i64 | b as i64) as f64) } else if w == op("not") { one!(|a| (a == 0.0) as i32 as f64) }
            else if w == op("pop") { p(); } else if w == op("dup") { let a = p(); s.push(a); s.push(a); } else if w == op("exch") { let b = p(); let a = p(); s.push(b); s.push(a); }
            else if w == op("copy") { let n = p() as usize; if n <= s.len() && n < 100 { let k = s.len() - n; for j in 0..n { s.push(s[k + j]); } } } else if w == key(b"index") { let n = p() as usize; let v = if n < s.len() { s[s.len() - 1 - n] } else { 0.0 }; s.push(v); }
            else if w == op("roll") { let j = p() as i64; let n = p() as usize; if n > 0 && n <= s.len() { let k = s.len() - n; s[k..].rotate_right(j.rem_euclid(n as i64) as usize); } }
            else if w == op("if") { if p() != 0.0 { ps(&body(i.checked_sub(1).and_then(|k| c.get(k))), s, dep + 1); } } else if w == key(b"ifelse") { let t = p() != 0.0; ps(&body(i.checked_sub(if t { 2 } else { 1 }).and_then(|k| c.get(k))), s, dep + 1); }
        } _ => {} }
    }
}

/* ---------- hệ màu ---------- */
#[derive(Clone)]
enum Cs { Gray, Rgb, Cmyk, Lab(Vec<f64>), Idx(Rc<Cs>, Rc<Vec<u8>>), Tint(usize, Rc<Cs>, Rc<Func>), Pat(Option<Rc<Cs>>) }
impl Cs {
    fn load(d: &Doc, o: &Ob, res: &Ob, dep: u32) -> Option<Cs> {
        if dep > 8 { return None; }
        match d.res(o) {
            Ob::Name(n) => match &*n { "DeviceGray" | "G" | "CalGray" => Some(Cs::Gray), "DeviceRGB" | "RGB" | "CalRGB" => Some(Cs::Rgb), "DeviceCMYK" | "CMYK" => Some(Cs::Cmyk), "Pattern" => Some(Cs::Pat(None)), n => { let r = sub(d, res, "ColorSpace", n); if r.is_nil() || r.name() == Some(n) { None } else { Cs::load(d, &r, res, dep + 1) } } },
            Ob::Arr(a) => { let g = |i: usize| a.get(i).map_or(Ob::Nil, |v| d.res(v)); match g(0).name()? {
                "ICCBased" => { let p = g(1); let m = d.dict(&p)?; match d.get(m, "N").num()? as i32 { 1 => Some(Cs::Gray), 3 => Some(match d.get(m, "Alternate") { Ob::Nil => Cs::Rgb, v => match Cs::load(d, &v, res, dep + 1) { Some(l @ Cs::Lab(_)) => l, _ => Cs::Rgb } }), 4 => Some(Cs::Cmyk), _ => None } }
                "Lab" => { let p = g(1); let r = d.dict(&p).map_or(vec![], |m| d.numk(m, "Range")); Some(Cs::Lab(if r.len() == 4 { r } else { vec![-100.0, 100.0, -100.0, 100.0] })) }
                "Indexed" | "I" => { let b = Cs::load(d, &g(1), res, dep + 1)?; let t = match g(3) { Ob::Str(s) => s, Ob::Stream(s) => Rc::new(d.stream(&s).d), _ => return None }; Some(Cs::Idx(Rc::new(b), t)) }
                "Separation" => Some(Cs::Tint(1, Rc::new(Cs::load(d, &g(2), res, dep + 1)?), Rc::new(Func::load(d, &g(3), 0)?))),
                "DeviceN" => { let Ob::Arr(n) = g(1) else { return None }; Some(Cs::Tint(n.len(), Rc::new(Cs::load(d, &g(2), res, dep + 1)?), Rc::new(Func::load(d, &g(3), 0)?))) }
                "Pattern" => Some(Cs::Pat(a.get(1).and_then(|b| Cs::load(d, b, res, dep + 1)).map(Rc::new))), n => Cs::load(d, &Ob::Name(n.into()), res, dep + 1) } }
            _ => None,
        }
    }
    fn n(&self) -> usize { match self { Cs::Gray | Cs::Idx(..) => 1, Cs::Rgb | Cs::Lab(_) => 3, Cs::Cmyk => 4, Cs::Tint(n, ..) => *n, Cs::Pat(b) => b.as_ref().map_or(0, |b| b.n()) } }
    fn rgb(&self, c: &[f64]) -> Rgb {
        let g = |i: usize| c.get(i).copied().unwrap_or(0.0).clamp(0.0, 1.0);
        match self {
            Cs::Gray => [g(0) as f32; 3], Cs::Rgb => [g(0) as f32, g(1) as f32, g(2) as f32], Cs::Cmyk => { let k = 1.0 - g(3); [((1.0 - g(0)) * k) as f32, ((1.0 - g(1)) * k) as f32, ((1.0 - g(2)) * k) as f32] }
            Cs::Lab(_) => { let q = |i: usize| c.get(i).copied().unwrap_or(0.0); let m = (q(0) + 16.0) / 116.0; let f = |t: f64| if t > 6.0 / 29.0 { t * t * t } else { 108.0 / 841.0 * (t - 4.0 / 29.0) }; let (x, y, z) = (0.9505 * f(m + q(1) / 500.0), f(m), 1.089 * f(m - q(2) / 200.0)); let s = |v: f64| (if v <= 0.0031308 { 12.92 * v } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 }).clamp(0.0, 1.0) as f32; [s(3.2406 * x - 1.5372 * y - 0.4986 * z), s(-0.9689 * x + 1.8758 * y + 0.0415 * z), s(0.0557 * x - 0.204 * y + 1.057 * z)] }
            Cs::Idx(b, t) => { let n = b.n(); let i = c.first().copied().unwrap_or(0.0).max(0.0) as usize * n; let v: Vec<f64> = (0..n).map(|k| b.scale(k, *t.get(i + k).unwrap_or(&0) as f64 / 255.0)).collect(); b.rgb(&v) }
            Cs::Tint(_, b, f) => b.rgb(&f.run(c)), Cs::Pat(b) => b.as_ref().map_or([0.0; 3], |b| b.rgb(c)),
        }
    }
    /// Trị 0…1 của ảnh → trị của thành phần k
    fn scale(&self, k: usize, v: f64) -> f64 { if let Cs::Lab(r) = self { if k == 0 { v * 100.0 } else { r[k * 2 - 2] + v * (r[k * 2 - 1] - r[k * 2 - 2]) } } else { v } }
    fn init(&self) -> Vec<f64> { match self { Cs::Cmyk => vec![0.0, 0.0, 0.0, 1.0], Cs::Tint(n, ..) => vec![1.0; *n], c => vec![0.0; c.n()] } }
}
fn sub(d: &Doc, res: &Ob, kind: &str, n: &str) -> Ob { d.dict(res).map(|r| d.get(r, kind)).and_then(|k| d.dict(&k).map(|k| d.get(k, n))).unwrap_or(Ob::Nil) }

/* ---------- phông ---------- */
#[derive(Default)]
struct Cmap { len: Vec<(usize, u32, u32)>, r: Vec<(u32, u32, u32)>, pre: HashMap<u32, Vec<u32>> }
impl Cmap {
    fn parse(b: &[u8]) -> Cmap {
        let mut m = Cmap::default(); let mut l = Lex::new(b, 0); let mut s: Vec<Ob> = Vec::new(); let v = |o: &Ob| match o { Ob::Str(s) => s.iter().fold(0u32, |a, &b| a << 8 | b as u32), Ob::Num(n) => *n as u32, _ => 0 };
        let u16s = |o: &Ob| -> Vec<u32> { if let Ob::Str(s) = o { let w: Vec<u16> = s.chunks(2).map(|c| if c.len() > 1 { (c[0] as u16) << 8 | c[1] as u16 } else { c[0] as u16 }).collect(); char::decode_utf16(w).map(|c| c.map_or(0xfffd, |c| c as u32)).collect() } else { vec![] } };
        while let Some(o) = l.next(0, false) { let Ob::Op(w) = o else { s.push(o); continue };
            if w == key(b"endcodespacerange") { for q in s.chunks_exact(2) { if let Ob::Str(a) = &q[0] { m.len.push((a.len(), v(&q[0]), v(&q[1]))); } } }
            else if w == key(b"endcidrange") { for q in s.chunks_exact(3) { m.r.push((v(&q[0]), v(&q[1]), v(&q[2]))); } } else if w == key(b"endcidchar") { for q in s.chunks_exact(2) { m.r.push((v(&q[0]), v(&q[0]), v(&q[1]))); } }
            else if w == key(b"endbfchar") { for q in s.chunks_exact(2) { m.pre.insert(v(&q[0]), u16s(&q[1])); } }
            else if w == key(b"endbfrange") { for q in s.chunks_exact(3) { let (a, b) = (v(&q[0]), v(&q[1])); if b < a || b - a > 65535 { continue; } if let Ob::Arr(z) = &q[2] { for (i, z) in z.iter().enumerate() { m.pre.insert(a + i as u32, u16s(z)); } } else { let z = u16s(&q[2]); for c in a..=b { let mut z = z.clone(); if let Some(k) = z.last_mut() { *k += c - a; } m.pre.insert(c, z); } } } }
            s.clear();
        }
        m.r.sort(); m
    }
    fn cid(&self, c: u32) -> u32 { let k = self.r.partition_point(|q| q.0 <= c); if k > 0 { let q = self.r[k - 1]; if c <= q.1 { return q.2 + c - q.0; } } 0 }
}
struct T3 { procs: Vec<Option<Rc<Strm>>>, m: M6, res: Ob }
struct Font { id: usize, face: Option<Face>, two: bool, w: HashMap<u32, f64>, dw: f64, gid: Vec<usize>, c2g: Option<Vec<u8>>, cmap: Option<Cmap>, wide: bool, touni: Option<Cmap>, uni: Vec<u32>, cls: u32, t3: Option<T3>, vert: bool }

fn font(d: &Doc, f: &Ob, id: usize) -> Option<Font> {
    let m = d.dict(f)?; let ty = d.get(m, "Subtype"); let ty = ty.name().unwrap_or(""); let two = ty == "Type0"; let touni = if let Ob::Stream(s) = d.get(m, "ToUnicode") { Some(Cmap::parse(&d.stream(&s).d)) } else { None };
    let desc = if two { match d.get(m, "DescendantFonts") { Ob::Arr(a) => a.first().map(|v| d.res(v))?, _ => return None } } else { f.clone() }; let fm = d.dict(&desc)?; let fd = d.get(fm, "FontDescriptor"); let ed = Dict::new(); let fd = d.dict(&fd).unwrap_or(&ed);
    let base = d.get(m, "BaseFont"); let base = base.name().unwrap_or("").to_string(); let name = base.split_once('+').map_or(&base[..], |v| v.1).to_string(); let low = name.to_ascii_lowercase(); let fl = d.get(fd, "Flags").num().unwrap_or(if low.contains("symbol") || low.contains("dingbat") { 4.0 } else { 32.0 }) as u32;
    let face = ["FontFile3", "FontFile2", "FontFile"].iter().find_map(|k| if let Ob::Stream(s) = d.get(fd, k) { Face::load(d.stream(&s).d) } else { None });
    let has = |w: &[&str]| w.iter().any(|w| low.contains(w)); let fam = if has(&["courier", "mono", "consol"]) || fl & 1 != 0 && !has(&["arial", "helv"]) { 2 } else if has(&["times", "serif", "georgia", "garamond", "roman", "song", "ming"]) && !has(&["sans"]) || fl & 2 != 0 && !has(&["arial", "helv"]) { 1 } else { 0 };
    let cls = fam | if has(&["italic", "oblique"]) || fl & 64 != 0 { 4 } else { 0 } | if has(&["bold", "black", "heavy"]) || fl & 1 << 18 != 0 { 8 } else { 0 };
    let mut o = Font { id, face, two, w: HashMap::new(), dw: 0.0, gid: vec![0; 256], c2g: None, cmap: None, wide: false, touni, uni: vec![], cls, t3: None, vert: false };
    if two {
        o.dw = d.get(fm, "DW").num().unwrap_or(1000.0) / 1000.0;
        if let Ob::Arr(a) = d.get(fm, "W") { let a: Vec<Ob> = a.iter().map(|v| d.res(v)).collect(); let mut i = 0; while i + 1 < a.len() { let c = a[i].num().unwrap_or(0.0) as u32; if let Ob::Arr(l) = &a[i + 1] { for (k, w) in l.iter().enumerate() { o.w.insert(c + k as u32, d.res(w).num().unwrap_or(0.0) / 1000.0); } i += 2; } else { let e = a[i + 1].num().unwrap_or(0.0) as u32; let w = a.get(i + 2).and_then(|v| v.num()).unwrap_or(0.0) / 1000.0; if e >= c && e - c < 65536 { for k in c..=e { o.w.insert(k, w); } } i += 3; } } }
        if let Ob::Stream(s) = d.get(fm, "CIDToGIDMap") { o.c2g = Some(d.stream(&s).d); }
        match d.get(m, "Encoding") { Ob::Stream(s) => { o.vert = d.get(&s.d, "WMode").num() == Some(1.0); o.cmap = Some(Cmap::parse(&d.stream(&s).d)); } Ob::Name(n) => { o.vert = n.ends_with("-V"); o.wide = n.contains("UCS2") || n.contains("UTF16"); } _ => {} }
        return Some(o);
    }
    let first = d.get(m, "FirstChar").num().unwrap_or(0.0) as u32; let mw = d.get(fd, "MissingWidth").num().unwrap_or(0.0) / 1000.0; let sc = if ty == "Type3" { 1.0 } else { 0.001 }; let ws = d.numk(m, "Widths"); o.dw = mw; for (i, w) in ws.iter().enumerate() { o.w.insert(first + i as u32, w * sc); }
    let en = d.get(m, "Encoding"); let mut enc: Vec<String> = vec![String::new(); 256]; let mut has_enc = false; let bn = match &en { Ob::Name(n) => Some(n.to_string()), e => d.dict(e).and_then(|e| d.get(e, "BaseEncoding").name().map(|s| s.to_string())) };
    let embedded = o.face.is_some(); let t = match bn.as_deref() { Some("WinAnsiEncoding") => Some(N::WIN), Some("MacRomanEncoding") => Some(N::MAC), Some("StandardEncoding") => Some(N::STD), _ if !embedded && fl & 4 == 0 => Some(N::STD), _ => None }; if let Some(t) = t { has_enc = true; for (c, s) in table(t).iter().enumerate() { enc[c] = s.to_string(); } }
    if let Some(e) = d.dict(&en) { if let Ob::Arr(a) = d.get(e, "Differences") { let mut c = 0usize; for v in a.iter() { match d.res(v) { Ob::Num(n) => c = n as usize, Ob::Name(n) => { if c < 256 { enc[c] = n.to_string(); } c += 1; } _ => {} } } } }
    if ty == "Type3" {
        let cp = d.get(m, "CharProcs"); let cp = d.dict(&cp)?; let fm = d.numk(m, "FontMatrix"); if fm.len() < 6 { return None; } let procs = enc.iter().map(|n| if let Ob::Stream(s) = d.get(cp, n) { Some(s) } else { None }).collect();
        for w in o.w.values_mut() { *w *= fm[0]; } o.t3 = Some(T3 { procs, m: [fm[0], fm[1], fm[2], fm[3], fm[4], fm[5]], res: d.get(m, "Resources") }); return Some(o);
    }
    if ws.is_empty() { let t = match (fam, cls & 12) { (1, 0) => &N::TIRO, (1, 4) => &N::TIIT, (1, _) => &N::TIBO, (_, 0 | 4) => &N::HELV, _ => &N::HEBO }; let win = table(N::WIN); let ix: HashMap<&str, usize> = win.iter().enumerate().rev().map(|(c, n)| (*n, c)).collect(); for c in 0..256u32 { let w = if fam == 2 { 600 } else { ix.get(&enc[c as usize][..]).filter(|c| **c >= 32).map_or(278, |c| t[*c - 32]) }; o.w.insert(c, w as f64 / 1000.0); } }
    o.uni = (0..256usize).map(|c| agl(&enc[c]).unwrap_or(if low.contains("symbol") { sym(c) } else if enc[c].is_empty() && c >= 32 { c as u32 } else { 0 })).collect();
    match &o.face {
        Some(Face::Tt(t)) => for c in 0..256usize {
            let u = agl(&enc[c]).map(|u| u as usize); let sy = || t.map(3, 0, c).or_else(|| t.map(3, 0, 0xf000 + c)).or_else(|| t.map(3, 0, 0xf100 + c)).or_else(|| t.map(1, 0, c)); let mac = || if enc[c].is_empty() { None } else { table_mac(&enc[c]).and_then(|k| t.map(1, 0, k)) };
            let un = || u.and_then(|u| t.map(3, 1, u).or_else(|| t.map(3, 10, u)).or_else(|| t.map(0, 99, u))); let nm = || if enc[c].is_empty() { None } else { t.name(&enc[c]).or_else(|| enc[c].strip_prefix('g').and_then(|s| s.parse().ok()).filter(|g| *g < t.n)) };
            o.gid[c] = if fl & 4 != 0 && !has_enc || fl & 4 != 0 && t.maps.iter().any(|q| q.0 == 3 && q.1 == 0) { sy().or_else(un).or_else(nm) } else { un().or_else(mac).or_else(nm).or_else(sy) }.or_else(|| t.map(3, 1, c)).or_else(|| t.map(0, 99, c)).unwrap_or(if t.maps.is_empty() { c } else { 0 });
        },
        Some(Face::Cff(f)) => for c in 0..256usize { o.gid[c] = if enc[c].is_empty() { if f.cid { f.of_cid(c) } else { f.enc[c] } } else { f.name(&enc[c]).or_else(|| agl(&enc[c]).and_then(|u| f.map(3, 1, u as usize))).unwrap_or(if f.cid { c } else if has_enc && f.enc[c] != 0 && f.name(&enc[c]).is_none() { f.enc[c] } else { 0 }) }; },
        Some(Face::T1(f)) => for c in 0..256usize { o.gid[c] = if enc[c].is_empty() { f.enc[c] } else { f.name(&enc[c]).unwrap_or(f.name(".notdef").unwrap_or(usize::MAX)) }; },
        None => {}
    }
    Some(o)
}
fn table_mac(n: &str) -> Option<usize> { thread_local!(static T: HashMap<&'static str, usize> = table(N::MAC).into_iter().enumerate().rev().map(|(c, n)| (n, c)).collect()); T.with(|t| t.get(n).copied()) }
fn sym(c: usize) -> u32 {
    const U: &str = "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ"; const L: &str = "αβχδεφγηιϕκλμνοπθρστυϖωξψζ"; let g = |s: &str, i: usize| s.chars().nth(i).map_or(0, |c| c as u32);
    match c { 0x41..=0x5a => g(U, c - 0x41), 0x61..=0x7a => g(L, c - 0x61), 0xa3 => 0x2264, 0xa5 => 0x221e, 0xb1 => 0xb1, 0xb0 => 0xb0, 0xb3 => 0x2265, 0xb4 => 0xd7, 0xb7 => 0x2022, 0xb8 => 0xf7, 0xb9 => 0x2260, 0xbb => 0x2248, 0xc6 => 0x2205, 0xd6 => 0x221a, 0xe5 => 0x2211, 32..=126 => c as u32, _ => 0 }
}

/* ---------- trạng thái ---------- */
#[derive(Clone)]
struct Paint { cs: Cs, v: Vec<f64>, rgb: Rgb, pat: Option<Ob> }
#[derive(Clone)]
struct Gs { m: M6, f: Paint, s: Paint, w: f64, cap: f32, join: f32, mit: f32, dash: Vec<f64>, ph: f64, font: Option<Rc<Font>>, fs: f64, tc: f64, tw: f64, th: f64, tl: f64, rise: f64, tr: i32, fa: f32, sa: f32, bl: f32, saved: bool, clip: [f64; 4], sm: Option<u32> }
pub struct Out { pub ops: Vec<f32>, pub pics: Vec<tiff::Pic>, pub bad: u32, pub w: f64, pub h: f64 }
struct In<'a> { d: &'a Doc, o: Out, path: Vec<f32>, cur: (f64, f64), start: (f64, f64), g: Gs, st: Vec<Gs>, fonts: HashMap<usize, Option<Rc<Font>>>, fkey: Vec<Ob>, gl: HashMap<(usize, usize), (u32, bool)>, pic: HashMap<(usize, u32), Option<u32>>, off: HashSet<u32>, dep: u32, bl: f32, last: usize, lstart: usize, budget: usize, mono: bool, pbase: Option<M6>, pres: Ob, ga: f32, mo: Option<u32>, mbl: f32, parts: u32, masks: HashMap<(usize, [u64; 6]), Option<u32>> }

pub const PIX: usize = 40_000_000;
/// Khung trang (điểm) và góc xoay
pub fn size(d: &Doc, p: &Dict) -> ([f64; 4], i32) {
    let bx = |k: &str| { let v = d.numk(p, k); if v.len() == 4 { let b = [v[0].min(v[2]), v[1].min(v[3]), v[0].max(v[2]), v[1].max(v[3])]; if b[2] - b[0] > 0.01 && b[3] - b[1] > 0.01 { return Some(b); } } None };
    let m = bx("MediaBox").unwrap_or([0.0, 0.0, 612.0, 792.0]); let b = bx("CropBox").map(|c| [c[0].max(m[0]), c[1].max(m[1]), c[2].min(m[2]), c[3].min(m[3])]).filter(|c| c[2] > c[0] && c[3] > c[1]).unwrap_or(m); (b, (d.get(p, "Rotate").num().unwrap_or(0.0) as i32).rem_euclid(360) / 90)
}
pub fn page(d: &Doc, p: &Dict, lay: &HashMap<String, bool>) -> Out {
    let (b, r) = size(d, p); let u = d.get(p, "UserUnit").num().filter(|v| *v > 0.0).unwrap_or(1.0); let (w, h) = ((b[2] - b[0]) * u, (b[3] - b[1]) * u); let t = mul(&[1.0, 0.0, 0.0, 1.0, -b[0], -b[1]], &[u, 0.0, 0.0, u, 0.0, 0.0]);
    let (m, w, h) = match r { 1 => (mul(&t, &[0.0, -1.0, 1.0, 0.0, 0.0, w]), h, w), 2 => (mul(&t, &[-1.0, 0.0, 0.0, -1.0, w, h]), w, h), 3 => (mul(&t, &[0.0, 1.0, -1.0, 0.0, h, 0.0]), h, w), _ => (t, w, h) };
    let mut data = Vec::new(); match d.get(p, "Contents") { Ob::Stream(s) => data = d.stream(&s).d, Ob::Arr(a) => for s in a.iter() { if let Ob::Stream(s) = d.res(s) { data.extend(d.stream(&s).d); data.push(b'\n'); } }, _ => {} }
    let k = Paint { cs: Cs::Gray, v: vec![0.0], rgb: [0.0; 3], pat: None };
    let g = Gs { m, f: k.clone(), s: k, w: 1.0, cap: 0.0, join: 0.0, mit: 10.0, dash: vec![], ph: 0.0, font: None, fs: 1.0, tc: 0.0, tw: 0.0, th: 1.0, tl: 0.0, rise: 0.0, tr: 0, fa: 1.0, sa: 1.0, bl: 0.0, saved: false, clip: [0.0, 0.0, w, h], sm: None };
    let mut i = In { d, o: Out { ops: Vec::new(), pics: vec![], bad: 0, w, h }, path: vec![], cur: (0.0, 0.0), start: (0.0, 0.0), g, st: vec![], fonts: HashMap::new(), fkey: vec![], gl: HashMap::new(), pic: HashMap::new(), off: hidden(d, lay), dep: 0, bl: 0.0, last: usize::MAX, lstart: 0, budget: 60_000_000, mono: false, pbase: Some(m), pres: Ob::Nil, ga: 1.0, mo: None, mbl: 0.0, parts: 0, masks: HashMap::new() };
    let res = d.get(p, "Resources"); i.run(&data, &res); while let Some(g) = i.st.pop() { i.pop(g); } i.shut(); i.o
}
fn refs(v: &Ob) -> Vec<u32> { if let Ob::Arr(a) = v { a.iter().filter_map(|v| if let Ob::Ref(n) = v { Some(*n) } else { None }).collect() } else { vec![] } }
/// Chuỗi chữ của PDF: UTF-16 hoặc UTF-8 có dấu mở đầu, không thì Latin-1
pub fn text(s: &[u8]) -> String {
    if s.starts_with(&[0xfe, 0xff]) || s.starts_with(&[0xff, 0xfe]) { let le = s[0] == 0xff; let w: Vec<u16> = s[2..].chunks_exact(2).map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) }).collect(); String::from_utf16_lossy(&w) }
    else if s.starts_with(&[0xef, 0xbb, 0xbf]) { String::from_utf8_lossy(&s[3..]).into_owned() } else { s.iter().map(|c| *c as char).collect() }
}
/// Các lớp (OCG) của tệp theo thứ tự khai báo: số đối tượng, tên, đang hiện theo cấu hình mặc định
pub fn layers(d: &Doc) -> Vec<(u32, String, bool)> {
    let r = d.get(&d.tr, "Root"); let Some(o) = d.dict(&r).map(|r| d.get(r, "OCProperties")) else { return vec![] }; let Some(o) = d.dict(&o) else { return vec![] }; let c = d.get(o, "D"); let ed = Dict::new(); let c = d.dict(&c).unwrap_or(&ed); let mut s = HashSet::new();
    let all = refs(&d.get(o, "OCGs")); if d.get(c, "BaseState").name() == Some("OFF") { s.extend(all.iter().copied()); for n in refs(&d.get(c, "ON")) { s.remove(&n); } } s.extend(refs(&d.get(c, "OFF")));
    all.iter().map(|n| { let g = d.obj(*n); let t = match d.dict(&g).map(|g| d.get(g, "Name")) { Some(Ob::Str(t)) => text(&t), _ => String::new() }; (*n, t.chars().filter(|c| *c >= ' ').collect(), !s.contains(n)) }).collect()
}
/// Lớp đang tắt: cấu hình mặc định, rồi tới lựa chọn riêng của đối tượng gắn ngoài (tên → hiện)
fn hidden(d: &Doc, lay: &HashMap<String, bool>) -> HashSet<u32> { layers(d).into_iter().filter(|(_, t, on)| !lay.get(t).copied().unwrap_or(*on)).map(|q| q.0).collect() }
fn ptr(o: &Ob) -> usize { match o { Ob::Dict(d) => Rc::as_ptr(d) as *const u8 as usize, Ob::Stream(s) => Rc::as_ptr(s) as *const u8 as usize, _ => 0 } }

impl In<'_> {
    fn e(&mut self, v: &[f64]) { self.o.ops.extend(v.iter().map(|x| *x as f32)); }
    fn pop(&mut self, g: Gs) { if self.g.saved { self.shut(); self.o.ops.push(15.0); self.last = usize::MAX; } self.g = g; }
    fn sync(&mut self) { if self.mo.is_some() && (self.mo != self.g.sm || self.mbl != self.g.bl) { self.shut(); } if self.mo.is_some() { return; } if self.bl != self.g.bl { self.bl = self.g.bl; self.o.ops.extend([19.0, self.bl]); } if self.g.sm.is_some() { self.open(); } }
    /// Mở lớp vẽ riêng cho mặt nạ mờ đang dùng; trong lớp hoà màu bình thường, lúc đóng mới hoà cả lớp
    fn open(&mut self) { if let Some(id) = self.g.sm { let c = self.g.clip; self.o.ops.extend([23.0, id as f32, c[0] as f32, c[1] as f32, c[2] as f32, c[3] as f32]); self.mo = Some(id); self.mbl = self.g.bl; self.bl = 0.0; self.last = usize::MAX; } }
    /// Mỗi đối tượng nhân mặt nạ riêng (hai nét chồng nhau vẫn thấy nét dưới); trang có quá nhiều thì gộp chung lớp cho nhanh
    fn part(&mut self) { if self.mo.is_some() && self.parts < 400 { self.parts += 1; self.shut(); } }
    /// Đóng lớp đang mở. Phải gọi trước mọi lệnh cất, trả, cắt để các cặp lồng nhau đúng
    fn shut(&mut self) { if self.mo.take().is_some() { self.o.ops.push(24.0); self.bl = self.mbl; self.last = usize::MAX; } }
    /// Vẽ cả khối f trong một lớp có mặt nạ
    fn wrap(&mut self, f: impl FnOnce(&mut Self)) { if self.g.sm.is_none() { f(self); return; } self.part(); self.sync(); let (sm, mo, mb, bl) = (self.g.sm.take(), self.mo.take(), self.mbl, self.g.bl); self.g.bl = 0.0; f(self); self.shut(); self.g.sm = sm; self.g.bl = bl; self.mo = mo; self.mbl = mb; self.shut(); }
    /// Mặt nạ mờ của ExtGState → mã đã ghi ra luồng lệnh
    fn mask(&mut self, o: &Ob) -> Option<u32> {
        let d = self.d; let q = d.dict(o)?; let f = d.get(q, "G"); let Ob::Stream(s) = &f else { return None }; let k = (ptr(o), self.g.m.map(|v| v.to_bits())); if let Some(v) = self.masks.get(&k) { return *v; } if self.dep > 8 || self.masks.len() > 3000 { return None; }
        let id = self.masks.len() as u32; self.masks.insert(k, Some(id)); self.fkey.push(o.clone()); let lum = d.get(q, "S").name() != Some("Alpha"); let gd = d.get(&s.d, "Group"); let cs = d.dict(&gd).and_then(|g| g.get("CS")).and_then(|c| Cs::load(d, c, &Ob::Nil, 0)); let bc = d.numk(q, "BC");
        let back = if lum && !bc.is_empty() { let c = cs.unwrap_or(match bc.len() { 1 => Cs::Gray, 4 => Cs::Cmyk, _ => Cs::Rgb }).rgb(&bc); 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] } else { 0.0 }; let tr = q.get("TR").and_then(|t| Func::load(d, t, 0));
        self.shut(); let ops = std::mem::take(&mut self.o.ops); let (mbl, bl, ga, pb) = (self.mbl, self.bl, self.ga, self.pbase); self.bl = 0.0; self.ga = 1.0; let z = Paint { cs: Cs::Gray, v: vec![0.0], rgb: [0.0; 3], pat: None }; let m = d.numk(&s.d, "Matrix");
        let mut g = self.g.clone(); g.f = z.clone(); g.s = z; g.fa = 1.0; g.sa = 1.0; g.bl = 0.0; g.sm = None; g.saved = false; g.dash = vec![]; g.clip = [0.0, 0.0, self.o.w, self.o.h]; if m.len() == 6 { g.m = mul(&[m[0], m[1], m[2], m[3], m[4], m[5]], &g.m); } self.pbase = Some(g.m);
        let b = d.numk(&s.d, "BBox"); let data = d.stream(s).d; let res = d.get(&s.d, "Resources"); let res = if res.is_nil() { self.pres.clone() } else { res }; self.nest(g, &data, &res, if b.len() == 4 { Some([b[0], b[1], b[2] - b[0], b[3] - b[1]]) } else { None }, false);
        let t: Vec<f32> = (0..17).map(|i| { let x = i as f64 / 16.0; tr.as_ref().map_or(x, |f| f.run(&[x]).first().copied().unwrap_or(x).clamp(0.0, 1.0)) as f32 }).collect(); let body = std::mem::replace(&mut self.o.ops, ops); self.o.ops.extend([25.0, id as f32, body.len() as f32, if lum { 1.0 } else { 2.0 }, back]); self.o.ops.extend(&t); self.o.ops.extend(&body);
        self.mbl = mbl; self.bl = bl; self.ga = ga; self.pbase = pb; self.last = usize::MAX; Some(id)
    }
    fn hide(&self, o: Option<&Ob>) -> bool {
        let Some(o) = o else { return false }; if self.off.is_empty() { return false; } if let Ob::Ref(n) = o { if self.off.contains(n) { return true; } } let v = self.d.res(o); let Some(m) = self.d.dict(&v) else { return false }; if self.d.get(m, "Type").name() != Some("OCMD") { return false; }
        let l: Vec<Ob> = match m.get("OCGs") { Some(Ob::Ref(n)) => match self.d.obj(*n) { Ob::Arr(a) => a.to_vec(), _ => vec![Ob::Ref(*n)] }, Some(Ob::Arr(a)) => a.to_vec(), _ => vec![] }; if l.is_empty() { return false; } let off = l.iter().filter(|v| matches!(v, Ob::Ref(n) if self.off.contains(n))).count();
        match self.d.get(m, "P").name() { Some("AllOn") => off > 0, Some("AnyOff") => off == 0, Some("AllOff") => off < l.len(), _ => off == l.len() }
    }
    fn pt(&mut self, k: f32, x: f64, y: f64) { let q = app(&self.g.m, x, y); self.path.extend([k, q.0 as f32, q.1 as f32]); self.cur = (x, y); if k == 1.0 { self.start = (x, y); } }
    fn cv(&mut self, v: [f64; 6]) { let m = &self.g.m; let (a, b, c) = (app(m, v[0], v[1]), app(m, v[2], v[3]), app(m, v[4], v[5])); self.path.extend([3.0, a.0 as f32, a.1 as f32, b.0 as f32, b.1 as f32, c.0 as f32, c.1 as f32]); self.cur = (v[4], v[5]); }
    fn rect(&mut self, x: f64, y: f64, w: f64, h: f64) { self.pt(1.0, x, y); self.pt(2.0, x + w, y); self.pt(2.0, x + w, y + h); self.pt(2.0, x, y + h); self.path.push(4.0); self.cur = (x, y); }
    fn save(&mut self) { self.shut(); if !self.g.saved { self.g.saved = true; self.o.ops.push(14.0); } }
    fn paint(&mut self, fill: i32, stroke: bool, clip: i32) {
        if self.path.is_empty() { return; } if clip > 0 && self.g.sm.is_some() && (fill > 0 || stroke) { let p = self.path.clone(); self.paint(fill, stroke, 0); self.path = p; return self.paint(0, false, clip); } // lớp có mặt nạ không chứa lệnh cắt
        if fill > 0 || stroke { self.part(); self.sync(); } let k = (self.g.m[0] * self.g.m[3] - self.g.m[1] * self.g.m[2]).abs().sqrt(); let path = std::mem::take(&mut self.path);
        if fill > 0 { if let Some(p) = self.g.f.pat.clone() { self.wrap(|i| i.pattern(&p, &path, fill)); if stroke { self.sync(); } } }
        let f = fill > 0 && self.g.f.pat.is_none();
        if f || stroke || clip > 0 {
            // các nét liền nhau cùng kiểu, không trong suốt: gộp thành một đường
            let mut s: Vec<f32> = vec![]; if stroke { let g = &self.g; let c = g.s.rgb; s.extend([12.0, g.dash.len() as f32, c[0], c[1], c[2], g.sa, (g.w * k) as f32, g.cap, g.join, g.mit, (g.ph * k) as f32]); s.extend(g.dash.iter().map(|d| (d * k) as f32)); s.push(10.0); }
            let only = stroke && !f && clip == 0; if clip > 0 { self.save(); }
            let n = self.o.ops.len(); if only && self.last == n && n >= s.len() && self.g.sa >= 1.0 && self.g.bl == 0.0 && n - self.lstart < 6000 && self.o.ops[n - s.len()..] == s[..] { self.o.ops.truncate(n - s.len()); } else { self.lstart = n; }
            self.o.ops.extend_from_slice(&path);
            if f { let c = self.g.f.rgb; self.o.ops.extend([11.0, (fill - 1) as f32, c[0], c[1], c[2], self.g.fa]); }
            if clip > 0 { if stroke { s.pop(); self.o.ops.extend(&s); } self.o.ops.extend([13.0, (clip - 1) as f32, 10.0]); let b = bounds(&path); let c = &mut self.g.clip; *c = [c[0].max(b[0]), c[1].max(b[1]), c[2].min(b[2]), c[3].min(b[3])]; } else if stroke { self.o.ops.extend(&s); } else { self.o.ops.push(10.0); }
            self.last = if only { self.o.ops.len() } else { usize::MAX };
        }
    }
    fn pattern(&mut self, p: &Ob, path: &[f32], rule: i32) {
        let d = self.d; let Some(m) = d.dict(p) else { return }; let base = self.pbase.unwrap_or(I6); let pm = d.numk(m, "Matrix"); let pm = if pm.len() == 6 { mul(&[pm[0], pm[1], pm[2], pm[3], pm[4], pm[5]], &base) } else { base };
        self.last = usize::MAX; let bb = bounds(path); let cl = self.g.clip; let bb = [bb[0].max(cl[0]), bb[1].max(cl[1]), bb[2].min(cl[2]), bb[3].min(cl[3])]; if !(bb[2] > bb[0] && bb[3] > bb[1]) { return; }
        self.o.ops.push(14.0); self.o.ops.extend_from_slice(path); self.o.ops.extend([13.0, (rule - 1) as f32, 10.0]);
        if d.get(m, "PatternType").num() == Some(2.0) { let s = d.get(m, "Shading"); self.shade(&s, &pm, bb); }
        else if let Ob::Stream(s) = p { if self.dep < 12 {
            let (xs, ys) = (d.get(m, "XStep").num().unwrap_or(0.0), d.get(m, "YStep").num().unwrap_or(0.0)); let b = d.numk(m, "BBox"); let det = pm[0] * pm[3] - pm[1] * pm[2];
            if b.len() == 4 && xs != 0.0 && ys != 0.0 && det.abs() > 1e-12 {
                let inv = [pm[3] / det, -pm[1] / det, -pm[2] / det, pm[0] / det, (pm[2] * pm[5] - pm[3] * pm[4]) / det, (pm[1] * pm[4] - pm[0] * pm[5]) / det]; let c: Vec<(f64, f64)> = [(bb[0], bb[1]), (bb[2], bb[1]), (bb[2], bb[3]), (bb[0], bb[3])].iter().map(|q| app(&inv, q.0, q.1)).collect(); let mm = |f: fn(&(f64, f64)) -> f64| c.iter().map(f).fold((f64::MAX, f64::MIN), |a, v| (a.0.min(v), a.1.max(v))); let (x, y) = (mm(|q| q.0), mm(|q| q.1)); let (xs, ys) = (xs.abs(), ys.abs());
                let (i0, i1, j0, j1) = (((x.0 - b[2]) / xs).floor(), ((x.1 - b[0]) / xs).ceil(), ((y.0 - b[3]) / ys).floor(), ((y.1 - b[1]) / ys).ceil());
                if (i1 - i0 + 1.0) * (j1 - j0 + 1.0) < 40000.0 {
                    self.e(&[21.0, 0.0, i0, i1, j0, j1, pm[0] * xs, pm[1] * xs, pm[2] * ys, pm[3] * ys]); let at = self.o.ops.len() - 9; let from = self.o.ops.len(); let data = d.stream(s).d; let mut g = self.g.clone(); g.m = pm; g.saved = false; g.clip = [-1e30, -1e30, 1e30, 1e30]; let rgb = g.f.rgb; let tint = d.get(m, "PaintType").num() == Some(2.0); g.f.pat = None; g.s.pat = None; g.dash = vec![]; if tint { g.s.rgb = rgb; } else { let k = Paint { cs: Cs::Gray, v: vec![0.0], rgb: [0.0; 3], pat: None }; g.f = k.clone(); g.s = k; }
                    let res = d.get(m, "Resources"); let bx = [b[0], b[1], b[2] - b[0], b[3] - b[1]]; self.nest(g, &data, &res, Some(bx), tint); let n = self.o.ops.len() - from; self.o.ops[at] = n as f32;
                }
            }
        } }
        self.o.ops.push(15.0);
    }
    /// Chạy một nội dung con (biểu mẫu, ô mẫu, chữ Type 3) với trạng thái g
    fn nest(&mut self, g: Gs, data: &[u8], res: &Ob, bbox: Option<[f64; 4]>, mono: bool) {
        let path = std::mem::take(&mut self.path); let old = std::mem::replace(&mut self.g, g); let st = std::mem::take(&mut self.st); let (cur, start, mo) = (self.cur, self.start, self.mono); self.mono |= mono; self.dep += 1; self.shut(); self.last = usize::MAX;
        if let Some(b) = bbox { self.rect(b[0], b[1], b[2], b[3]); self.paint(0, false, 1); }
        self.run(data, res); while let Some(g) = self.st.pop() { self.pop(g); } self.shut(); self.pop(old); self.st = st; self.path = path; self.cur = cur; self.start = start; self.mono = mo; self.dep -= 1; self.last = usize::MAX;
    }
    fn shade(&mut self, s: &Ob, m: &M6, bb: [f64; 4]) {
        let d = self.d; let Some(q) = d.dict(s) else { return }; let ty = d.get(q, "ShadingType").num().unwrap_or(0.0) as i32; let Some(cs) = q.get("ColorSpace").and_then(|c| Cs::load(d, c, &Ob::Nil, 0)) else { return };
        let f = q.get("Function").and_then(|f| Func::load(d, f, 0)); let a = self.g.fa as f64; self.sync();
        if ty == 2 || ty == 3 { let Some(f) = f else { return }; let c = d.numk(q, "Coords"); let dm = d.numk(q, "Domain"); let (t0, t1) = if dm.len() == 2 { (dm[0], dm[1]) } else { (0.0, 1.0) }; let ex = match d.get(q, "Extend") { Ob::Arr(a) => [matches!(a.first(), Some(Ob::Bool(true))), matches!(a.get(1), Some(Ob::Bool(true)))], _ => [false; 2] }; if c.len() < if ty == 2 { 4 } else { 6 } { return; }
            let c = if ty == 2 { [c[0], c[1], 0.0, c[2], c[3], 0.0] } else { [c[0], c[1], c[2], c[3], c[4], c[5]] }; let n = 33; self.e(&[20.0, n as f64, ty as f64, ex[0] as i32 as f64, ex[1] as i32 as f64, a, c[0], c[1], c[2], c[3], c[4], c[5], m[0], m[1], m[2], m[3], m[4], m[5]]);
            for i in 0..n { let t = i as f64 / (n - 1) as f64; let r = cs.rgb(&f.run(&[t0 + t * (t1 - t0)])); self.e(&[t, r[0] as f64, r[1] as f64, r[2] as f64]); }
        } else if ty == 1 && f.is_some() { let f = f.unwrap(); let dm = d.numk(q, "Domain"); let dm = if dm.len() == 4 { dm } else { vec![0.0, 1.0, 0.0, 1.0] }; let q6 = d.numk(q, "Matrix"); let m = if q6.len() == 6 { mul(&[q6[0], q6[1], q6[2], q6[3], q6[4], q6[5]], m) } else { *m }; let n = 128; let mut px = Vec::with_capacity(n * n * 4); for y in 0..n { for x in 0..n { let r = cs.rgb(&f.run(&[dm[0] + (x as f64 + 0.5) / n as f64 * (dm[1] - dm[0]), dm[3] - (y as f64 + 0.5) / n as f64 * (dm[3] - dm[2])])); px.extend(r.iter().map(|v| (v * 255.0 + 0.5) as u8)); px.push(255); } } self.o.pics.push(tiff::Pic { w: n, h: n, rgba: px, bi: false }); let m = mul(&[dm[1] - dm[0], 0.0, 0.0, dm[3] - dm[2], dm[0], dm[2]], &m); let id = self.o.pics.len() as f64 - 1.0; self.e(&[18.0, id, a, m[0], m[1], m[2], m[3], m[4], m[5]]); }
        else if ty >= 4 { self.mesh(s, q, ty, &cs, f.as_ref(), m, a); }
        let _ = bb;
    }
    /// Lưới tam giác (loại 4, 5) và mảnh cong (6, 7: chia ô theo bốn góc): tô từng ô nhỏ bằng màu trung bình
    fn mesh(&mut self, s: &Ob, q: &Dict, ty: i32, cs: &Cs, f: Option<&Func>, m: &M6, a: f64) {
        let d = self.d; let Ob::Stream(st) = s else { return }; let raw = d.stream(st).d; let n = |k: &str| d.get(q, k).num().unwrap_or(0.0) as usize; let (bc, bk, bf) = (n("BitsPerCoordinate"), n("BitsPerComponent"), n("BitsPerFlag")); let dc = d.numk(q, "Decode"); let nc = if f.is_some() { 1 } else { cs.n() }; if bc == 0 || bc > 32 || bk == 0 || bk > 16 || dc.len() < 4 + nc * 2 { return; }
        let mut p = 0usize; let end = raw.len() * 8; let mut rd = |b: usize| { let mut v = 0u64; for _ in 0..b { v = v << 1 | (raw.get(p / 8).copied().unwrap_or(0) >> (7 - p % 8) & 1) as u64; p += 1; } (v as f64, p) }; let mx = |b: usize| ((1u64 << b) - 1) as f64;
        type V = ([f64; 2], Vec<f64>); let mut tri: Vec<[V; 3]> = Vec::new();
        macro_rules! xy { () => {{ let x = dc[0] + rd(bc).0 / mx(bc) * (dc[1] - dc[0]); let y = dc[2] + rd(bc).0 / mx(bc) * (dc[3] - dc[2]); [x, y] }} } macro_rules! col { () => { (0..nc).map(|i| dc[4 + i * 2] + rd(bk).0 / mx(bk) * (dc[5 + i * 2] - dc[4 + i * 2])).collect::<Vec<f64>>() } } macro_rules! al { () => { while rd(0).1 % 8 != 0 { rd(1); } } }
        if ty == 4 { let mut l: Vec<V> = Vec::new(); while rd(0).1 + bf + bc * 2 <= end && tri.len() < 200000 { let fl = rd(bf).0 as i32 & 3; let v: V = (xy!(), col!()); al!(); if fl == 0 || l.len() < 3 { if l.len() >= 3 { l.clear(); } l.push(v); if l.len() < 3 { continue; } } else { if fl == 1 { l.remove(0); } else { l.remove(1); } l.push(v); } tri.push([l[0].clone(), l[1].clone(), l[2].clone()]); } }
        else if ty == 5 { let vr = n("VerticesPerRow"); if vr < 2 { return; } let mut l: Vec<V> = Vec::new(); while rd(0).1 + bc * 2 + bk * nc <= end && l.len() < 400000 { l.push((xy!(), col!())); al!(); } for r in 0..(l.len() / vr).saturating_sub(1) { for c in 0..vr - 1 { let i = r * vr + c; tri.push([l[i].clone(), l[i + 1].clone(), l[i + vr].clone()]); tri.push([l[i + 1].clone(), l[i + vr + 1].clone(), l[i + vr].clone()]); } } }
        else { let np = if ty == 6 { 12 } else { 16 }; let mut pr: Option<(Vec<[f64; 2]>, Vec<Vec<f64>>)> = None;
            while rd(0).1 + bf + bc * 8 <= end && tri.len() < 200000 { let fl = rd(bf).0 as usize & 3; let (mut v, mut c) = (Vec::new(), Vec::new()); if fl > 0 { let Some((pv, pc)) = &pr else { break }; for k in 0..4 { v.push(pv[(fl * 3 + k) % 12]); } c.push(pc[fl].clone()); c.push(pc[(fl + 1) % 4].clone()); } while v.len() < np { v.push(xy!()); } while c.len() < 4 { c.push(col!()); } al!();
                const K: usize = 8; let bz = |a: [f64; 2], b: [f64; 2], c: [f64; 2], d: [f64; 2], t: f64| { let u = 1.0 - t; let w = [u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t]; [a[0] * w[0] + b[0] * w[1] + c[0] * w[2] + d[0] * w[3], a[1] * w[0] + b[1] * w[1] + c[1] * w[2] + d[1] * w[3]] };
                let at = |u: f64, w: f64| -> V { let (c1, c2) = (bz(v[0], v[11], v[10], v[9], u), bz(v[3], v[4], v[5], v[6], u)); let (d1, d2) = (bz(v[0], v[1], v[2], v[3], w), bz(v[9], v[8], v[7], v[6], w)); let p = [0, 1].map(|i| (1.0 - w) * c1[i] + w * c2[i] + (1.0 - u) * d1[i] + u * d2[i] - ((1.0 - w) * ((1.0 - u) * v[0][i] + u * v[9][i]) + w * ((1.0 - u) * v[3][i] + u * v[6][i]))); let col = (0..nc).map(|i| (1.0 - u) * ((1.0 - w) * c[0][i] + w * c[1][i]) + u * ((1.0 - w) * c[3][i] + w * c[2][i])).collect(); (p, col) };
                for i in 0..K { for j in 0..K { let g = |a: usize, b: usize| at(a as f64 / K as f64, b as f64 / K as f64); let (p0, p1, p2, p3) = (g(i, j), g(i + 1, j), g(i + 1, j + 1), g(i, j + 1)); tri.push([p0.clone(), p1, p2.clone()]); tri.push([p0, p2, p3]); } } pr = Some((v, c)); } }
        let rgb = |v: &[f64]| match f { Some(f) => cs.rgb(&f.run(v)), None => cs.rgb(v) }; let deep = if tri.len() < 400 { 3 } else if tri.len() < 6000 { 1 } else { 0 };
        for t in tri { let mut l = vec![(t, deep)]; while let Some((t, k)) = l.pop() {
            if k > 0 { let md = |a: &V, b: &V| -> V { ([(a.0[0] + b.0[0]) / 2.0, (a.0[1] + b.0[1]) / 2.0], a.1.iter().zip(&b.1).map(|(x, y)| (x + y) / 2.0).collect()) }; let (x, y, z) = (md(&t[0], &t[1]), md(&t[1], &t[2]), md(&t[2], &t[0])); let [a, b, c] = t; l.push(([a, x.clone(), z.clone()], k - 1)); l.push(([x.clone(), b, y.clone()], k - 1)); l.push(([z.clone(), y.clone(), c], k - 1)); l.push(([x, y, z], k - 1)); continue; }
            let v: Vec<f64> = (0..nc).map(|i| (t[0].1[i] + t[1].1[i] + t[2].1[i]) / 3.0).collect(); let c = rgb(&v); for (i, p) in t.iter().enumerate() { let q = app(m, p.0[0], p.0[1]); self.e(&[if i == 0 { 1.0 } else { 2.0 }, q.0, q.1]); } self.e(&[4.0, 11.0, 0.0, c[0] as f64, c[1] as f64, c[2] as f64, a]); if a >= 1.0 { self.e(&[12.0, 0.0, c[0] as f64, c[1] as f64, c[2] as f64, 1.0, 0.0, 0.0, 1.0, 10.0, 0.0]); } self.e(&[10.0]);
        } }
    }

    /* ---------- chữ ---------- */
    fn font(&mut self, res: &Ob, n: &str) -> Option<Rc<Font>> { let f = sub(self.d, res, "Font", n); let k = ptr(&f); if k == 0 { return None; } if let Some(r) = self.fonts.get(&k) { return r.clone(); } let r = font(self.d, &f, self.fonts.len()).map(Rc::new); self.fkey.push(f); self.fonts.insert(k, r.clone()); r }
    fn show(&mut self, s: &[u8], tm: &mut M6) {
        let Some(f) = self.g.font.clone() else { return }; let mut i = 0; let k = (self.g.m[0] * self.g.m[3] - self.g.m[1] * self.g.m[2]).abs().sqrt();
        while i < s.len() {
            let (mut code, mut n) = (s[i] as u32, 1);
            if f.two { n = 2; if let Some(c) = &f.cmap { if !c.len.is_empty() { n = 0; let mut v = 0u32; for k in 1..=4.min(s.len() - i) { v = v << 8 | s[i + k - 1] as u32; if c.len.iter().any(|r| r.0 == k && v >= r.1 && v <= r.2) { n = k; break; } } if n == 0 { n = c.len.iter().map(|r| r.0).min().unwrap_or(2).max(1); } } } code = s[i..(i + n).min(s.len())].iter().fold(0, |a, &b| a << 8 | b as u32); }
            i += n; let cid = match &f.cmap { Some(c) if f.two && !(c.r.is_empty()) => c.cid(code), _ => code }; let w = f.w.get(&if f.two { cid } else { code }).copied().unwrap_or(f.dw);
            let g = &self.g; let (fs, th, tr) = (g.fs, g.th, g.tr); let trm = mul(&mul(&[fs * th, 0.0, 0.0, fs, 0.0, g.rise], tm), &g.m); let trm = if f.vert { mul(&[1.0, 0.0, 0.0, 1.0, -w / 2.0, -0.88], &trm) } else { trm };
            if tr != 3 && tr != 7 && !self.g.f.pat.is_some() || tr == 0 {
                self.sync(); let (fc, fa, sc, sa) = (self.g.f.rgb, self.g.fa, self.g.s.rgb, self.g.sa); let lw = self.g.w * k; let mode = tr % 4;
                if let Some(t) = &f.t3 { if let (Some(Some(p)), true) = (t.procs.get(code as usize), self.dep < 6) { let mut g = self.g.clone(); g.m = mul(&t.m, &trm); g.saved = false; let data = self.d.stream(p).d; let mono = data.windows(2).take(200).any(|q| q == b"d1"); g.s.rgb = g.f.rgb; let res = if t.res.is_nil() { self.pres.clone() } else { t.res.clone() }; self.nest(g, &data, &res, None, mono); } }
                else if let Some(face) = &f.face {
                    let gid = if f.two { let c = cid as usize; match (&f.c2g, face) { (Some(m), _) => m.get(c * 2..c * 2 + 2).map_or(0, |b| (b[0] as usize) << 8 | b[1] as usize), (_, Face::Cff(x)) => x.of_cid(c), (_, Face::Tt(t)) if f.wide => t.map(3, 1, c).or_else(|| t.map(3, 10, c)).unwrap_or(0), _ => c } } else { f.gid[code as usize & 255] };
                    let next = self.gl.len() as u32; let (id, ink) = match self.gl.get(&(f.id, gid)) { Some(v) => *v, None => { let v = face.glyph(gid); let ink = !v.is_empty(); if ink { self.o.ops.extend([22.0, next as f32, v.len() as f32]); self.o.ops.extend(&v); } self.gl.insert((f.id, gid), (next, ink)); (next, ink) } };
                    if ink { let m = trm; self.last = usize::MAX; if mode != 1 { self.e(&[16.0, id as f64, 0.0, fc[0] as f64, fc[1] as f64, fc[2] as f64, fa as f64, m[0], m[1], m[2], m[3], m[4], m[5], 0.0]); } if mode == 1 || mode == 2 { self.e(&[16.0, id as f64, 1.0, sc[0] as f64, sc[1] as f64, sc[2] as f64, sa as f64, m[0], m[1], m[2], m[3], m[4], m[5], lw]); } }
                } else { let u = f.touni.as_ref().and_then(|t| t.pre.get(&code)).and_then(|v| v.first().copied()).unwrap_or(if f.two { if f.wide { code } else { 0 } } else { f.uni.get(code as usize).copied().unwrap_or(0) }); if u > 32 && u != 0xa0 { let c = if mode == 1 { sc } else { fc }; let m = trm; self.last = usize::MAX; self.e(&[17.0, u as f64, f.cls as f64, c[0] as f64, c[1] as f64, c[2] as f64, fa as f64, m[0], m[1], m[2], m[3], m[4], m[5], w]); } }
            }
            let sp = self.g.tc + if n == 1 && code == 32 { self.g.tw } else { 0.0 }; let q = if f.vert { [1.0, 0.0, 0.0, 1.0, 0.0, -fs + sp] } else { [1.0, 0.0, 0.0, 1.0, (w * fs + sp) * th, 0.0] }; *tm = mul(&q, tm);
        }
    }

    /* ---------- ảnh ---------- */
    fn image(&mut self, s: &Rc<Strm>, res: &Ob, keep: bool) {
        let c = self.g.f.rgb; let d = self.d; let mask = matches!(d.get(&s.d, "ImageMask"), Ob::Bool(true)) || matches!(d.get(&s.d, "IM"), Ob::Bool(true)); let k = (Rc::as_ptr(s) as *const u8 as usize, if mask { (c[0] * 255.0) as u32 | ((c[1] * 255.0) as u32) << 8 | ((c[2] * 255.0) as u32) << 16 } else { 0 });
        let id = match self.pic.get(&k) { Some(v) if keep => *v, _ => { let p = picture(d, s, res, if mask { Some(c) } else { None }); let v = match p { Some(p) if self.o.pics.len() < 20000 => { self.o.pics.push(p); Some(self.o.pics.len() as u32 - 1) } _ => { self.o.bad += 1; None } }; if keep { self.pic.insert(k, v); } v } };
        if let Some(id) = id { self.part(); self.sync(); self.last = usize::MAX; let m = self.g.m; self.e(&[18.0, id as f64, self.g.fa as f64, m[0], m[1], m[2], m[3], m[4], m[5]]); }
    }

    fn run(&mut self, data: &[u8], res: &Ob) {
        let d = self.d; let old = std::mem::replace(&mut self.pres, res.clone()); let mut l = Lex::new(data, 0); let mut a: Vec<Ob> = Vec::new(); let (mut tm, mut lm) = (I6, I6); let mut clip = 0; let base = self.st.len(); let mut mc: Vec<bool> = Vec::new(); let mut hid = 0;
        while let Some(o) = l.next(0, false) {
            let Ob::Op(w) = o else { if a.len() < 4000 { a.push(o); } continue }; if self.budget == 0 || self.o.ops.len() > 120_000_000 { break; } self.budget -= 1;
            let n = |i: usize| a.get(i).and_then(|v| v.num()).unwrap_or(0.0); let nm = |i: usize| a.get(i).and_then(|v| v.name()).unwrap_or("");
            // vẽ
            const Q: u32 = op("q"); const QQ: u32 = op("Q"); const CM: u32 = op("cm"); const M: u32 = op("m"); const L: u32 = op("l"); const C: u32 = op("c"); const V: u32 = op("v"); const Y: u32 = op("y"); const H: u32 = op("h"); const RE: u32 = op("re");
            const S: u32 = op("S"); const SS: u32 = op("s"); const F: u32 = op("f"); const FF: u32 = op("F"); const FE: u32 = op("f*"); const B: u32 = op("B"); const BE: u32 = op("B*"); const B1: u32 = op("b"); const B1E: u32 = op("b*"); const NN: u32 = op("n"); const W: u32 = op("W"); const WE: u32 = op("W*");
            const LW: u32 = op("w"); const LJ: u32 = op("j"); const LC: u32 = op("J"); const ML: u32 = op("M"); const DD: u32 = op("d"); const GS: u32 = op("gs"); const G: u32 = op("g"); const GG: u32 = op("G"); const RG: u32 = op("rg"); const RGG: u32 = op("RG"); const K: u32 = op("k"); const KK: u32 = op("K"); const CS: u32 = op("cs"); const CSS: u32 = op("CS"); const SC: u32 = op("sc"); const SCN: u32 = op("scn"); const SCS: u32 = op("SC"); const SCNS: u32 = op("SCN");
            const BT: u32 = op("BT"); const TF: u32 = op("Tf"); const TC: u32 = op("Tc"); const TW: u32 = op("Tw"); const TZ: u32 = op("Tz"); const TL: u32 = op("TL"); const TS: u32 = op("Ts"); const TR: u32 = op("Tr"); const TD: u32 = op("Td"); const TDD: u32 = op("TD"); const TM: u32 = op("Tm"); const TX: u32 = op("T*"); const TJ: u32 = op("Tj"); const TJJ: u32 = op("TJ"); const T1: u32 = op("'"); const T2: u32 = op("\"");
            const DO: u32 = op("Do"); const SH: u32 = op("sh"); const BI: u32 = op("BI"); const BDC: u32 = op("BDC"); const BMC: u32 = op("BMC"); const EMC: u32 = op("EMC");
            let show = hid == 0;
            match w {
                Q => { if self.st.len() < 2000 { let mut g = self.g.clone(); std::mem::swap(&mut g, &mut self.g); self.st.push(g); self.g.saved = false; } }
                QQ => { if self.st.len() > base { let g = self.st.pop().unwrap(); self.pop(g); } }
                CM => { let m = [n(0), n(1), n(2), n(3), n(4), n(5)]; self.g.m = mul(&m, &self.g.m); }
                M => self.pt(1.0, n(0), n(1)), L => { let k = if self.path.is_empty() { 1.0 } else { 2.0 }; self.pt(k, n(0), n(1)); }
                C => self.cv([n(0), n(1), n(2), n(3), n(4), n(5)]), V => { let c = self.cur; self.cv([c.0, c.1, n(0), n(1), n(2), n(3)]); } Y => self.cv([n(0), n(1), n(2), n(3), n(2), n(3)]),
                H => if !self.path.is_empty() { self.path.push(4.0); self.cur = self.start; }, RE => self.rect(n(0), n(1), n(2), n(3)),
                S | SS | F | FF | FE | B | BE | B1 | B1E | NN => { if matches!(w, SS | B1 | B1E) && !self.path.is_empty() { self.path.push(4.0); } let f = match w { F | FF | B | B1 => 1, FE | BE | B1E => 2, _ => 0 }; self.paint(if show { f } else { 0 }, show && matches!(w, S | SS | B | BE | B1 | B1E), clip); self.path.clear(); clip = 0; }
                W => clip = 1, WE => clip = 2,
                LW => self.g.w = n(0).abs(), LJ => self.g.join = n(0) as f32, LC => self.g.cap = n(0) as f32, ML => self.g.mit = n(0) as f32,
                DD => { let v: Vec<f64> = a.first().map_or(vec![], |v| d.nums(v)); self.dash(v, n(1)); }
                GS => { let e = sub(d, res, "ExtGState", nm(0)); if let Some(e) = d.dict(&e) { let q = |k: &str| d.get(e, k); match q("SMask") { Ob::Nil => {} Ob::Name(_) => self.g.sm = None, v => self.g.sm = self.mask(&v) } if let Some(v) = q("LW").num() { self.g.w = v.abs(); } if let Some(v) = q("LC").num() { self.g.cap = v as f32; } if let Some(v) = q("LJ").num() { self.g.join = v as f32; } if let Some(v) = q("ML").num() { self.g.mit = v as f32; } if let Some(v) = q("ca").num() { self.g.fa = v.clamp(0.0, 1.0) as f32 * self.ga; } if let Some(v) = q("CA").num() { self.g.sa = v.clamp(0.0, 1.0) as f32 * self.ga; }
                    if let Ob::Arr(v) = q("D") { let v0 = v.first().map_or(vec![], |v| d.nums(v)); self.dash(v0, v.get(1).and_then(|v| v.num()).unwrap_or(0.0)); }
                    let b = match q("BM") { Ob::Arr(a) => a.first().map(|v| d.res(v)).unwrap_or(Ob::Nil), v => v }; if let Some(b) = b.name() { self.g.bl = ["Normal", "Multiply", "Screen", "Overlay", "Darken", "Lighten", "ColorDodge", "ColorBurn", "HardLight", "SoftLight", "Difference", "Exclusion", "Hue", "Saturation", "Color", "Luminosity"].iter().position(|n| *n == b).unwrap_or(0) as f32; }
                    if let Ob::Arr(f) = q("Font") { if let (Some(r), Some(z)) = (f.first(), f.get(1).and_then(|v| v.num())) { let o = d.res(r); let k = ptr(&o); if k != 0 { let id = self.fonts.len(); let r = match self.fonts.get(&k) { Some(r) => r.clone(), None => { let r = font(d, &o, id).map(Rc::new); self.fkey.push(o); self.fonts.insert(k, r.clone()); r } }; self.g.font = r; self.g.fs = z; } } } } }
                G | GG | RG | RGG | K | KK if !self.mono => { let v: Vec<f64> = (0..a.len().min(4)).map(|i| n(i)).collect(); let cs = match w { G | GG => Cs::Gray, RG | RGG => Cs::Rgb, _ => Cs::Cmyk }; let p = Paint { rgb: cs.rgb(&v), v, cs, pat: None }; if matches!(w, G | RG | K) { self.g.f = p } else { self.g.s = p } }
                CS | CSS if !self.mono => { let cs = a.first().and_then(|v| Cs::load(d, v, res, 0)).unwrap_or(Cs::Gray); let v = cs.init(); let p = Paint { rgb: cs.rgb(&v), v, cs, pat: None }; if w == CS { self.g.f = p } else { self.g.s = p } }
                SC | SCN | SCS | SCNS if !self.mono => { let v: Vec<f64> = a.iter().filter_map(|v| v.num()).collect(); let pt = a.last().and_then(|v| v.name()).map(|s| s.to_string()); let p = if matches!(w, SC | SCN) { &mut self.g.f } else { &mut self.g.s }; p.pat = None; if let Some(s) = pt { let q = sub(d, res, "Pattern", &s); if !v.is_empty() { p.rgb = p.cs.rgb(&v); } p.pat = if q.is_nil() { None } else { Some(q) }; } else { p.rgb = p.cs.rgb(&v); p.v = v; } }
                BT => { tm = I6; lm = I6; } TF => { let f = nm(0).to_string(); self.g.fs = n(1); self.g.font = self.font(res, &f); } TC => self.g.tc = n(0), TW => self.g.tw = n(0), TZ => self.g.th = n(0) / 100.0, TL => self.g.tl = n(0), TS => self.g.rise = n(0), TR => self.g.tr = n(0) as i32,
                TD => { lm = mul(&[1.0, 0.0, 0.0, 1.0, n(0), n(1)], &lm); tm = lm; } TDD => { self.g.tl = -n(1); lm = mul(&[1.0, 0.0, 0.0, 1.0, n(0), n(1)], &lm); tm = lm; } TM => { lm = [n(0), n(1), n(2), n(3), n(4), n(5)]; tm = lm; } TX => { lm = mul(&[1.0, 0.0, 0.0, 1.0, 0.0, -self.g.tl], &lm); tm = lm; }
                TJ | T1 | T2 => { if w == T2 { self.g.tw = n(0); self.g.tc = n(1); } if w != TJ { lm = mul(&[1.0, 0.0, 0.0, 1.0, 0.0, -self.g.tl], &lm); tm = lm; } if let (Some(Ob::Str(s)), true) = (a.last(), show) { self.show(s, &mut tm); } }
                TJJ => if let (Some(Ob::Arr(v)), true) = (a.first(), show) { for e in v.iter() { match e { Ob::Str(s) => self.show(s, &mut tm), Ob::Num(k) => { let q = -k / 1000.0 * self.g.fs; let vert = self.g.font.as_ref().map_or(false, |f| f.vert); tm = mul(&if vert { [1.0, 0.0, 0.0, 1.0, 0.0, q] } else { [1.0, 0.0, 0.0, 1.0, q * self.g.th, 0.0] }, &tm); } _ => {} } } },
                SH => if show { let s = sub(d, res, "Shading", nm(0)); let (m, c) = (self.g.m, self.g.clip); self.last = usize::MAX; self.shade(&s, &m, c); },
                DO => if show { let x = sub(d, res, "XObject", nm(0)); if let Ob::Stream(s) = &x { if !self.hide(s.d.get("OC")) { match d.get(&s.d, "Subtype").name() { Some("Image") => self.image(s, res, true), Some("Form") if self.dep < 20 => {
                    let m = d.numk(&s.d, "Matrix"); let mut g = self.g.clone(); g.saved = false; if m.len() == 6 { g.m = mul(&[m[0], m[1], m[2], m[3], m[4], m[5]], &g.m); } let b = d.numk(&s.d, "BBox"); let data = d.stream(s).d; let r = d.get(&s.d, "Resources"); let r = if r.is_nil() { res.clone() } else { r }; let (ga, pb) = (self.ga, self.pbase); if !d.get(&s.d, "Group").is_nil() { self.ga = g.fa; } self.pbase = Some(g.m); if self.g.sm.is_some() { g.sm = None; g.bl = 0.0; } self.wrap(|i| i.nest(g, &data, &r, if b.len() == 4 { Some([b[0], b[1], b[2] - b[0], b[3] - b[1]]) } else { None }, false)); self.ga = ga; self.pbase = pb; } _ => {} } } } },
                BI => { let mut m = Dict::new(); while let Some(k) = l.next(0, false) { match k { Ob::Name(k) => { let Some(v) = l.next(0, false) else { break }; let k = match &*k { "W" => "Width", "H" => "Height", "BPC" => "BitsPerComponent", "CS" => "ColorSpace", "D" => "Decode", "IM" => "ImageMask", "F" => "Filter", "DP" => "DecodeParms", k => k }; m.insert(k.to_string(), v); } _ => break } }
                    let s = (l.i + 1).min(data.len()); let plain = d.get(&m, "Filter").is_nil(); let mut e = s; if plain { let (w, h) = (d.get(&m, "Width").num().unwrap_or(0.0) as usize, d.get(&m, "Height").num().unwrap_or(0.0) as usize); let mask = matches!(m.get("ImageMask"), Some(Ob::Bool(true))); let bc = if mask { 1 } else { d.get(&m, "BitsPerComponent").num().unwrap_or(8.0) as usize * m.get("ColorSpace").and_then(|c| Cs::load(d, c, res, 0)).map_or(1, |c| c.n()) }; e = s.saturating_add(w.saturating_mul(bc).div_ceil(8).saturating_mul(h)).min(data.len()); }
                    let ws = |c: Option<&u8>| c.map_or(true, |c| matches!(c, 0 | 9 | 10 | 12 | 13 | 32)); while e + 1 < data.len() && !(data[e] == b'E' && data[e + 1] == b'I' && ws(data.get(e + 2)) && (e == s || ws(data.get(e - 1)) || plain)) { e += 1; } let body = data[s..e.min(data.len()).max(s)].to_vec(); l.i = (e + 2).min(data.len()); if show { let st = Rc::new(Doc::inline(m, body)); self.image(&st, res, false); } }
                BDC | BMC => { let h = w == BDC && nm(0) == "OC" && match a.get(1) { Some(Ob::Name(k)) => { let p = d.dict(res).map(|r| d.get(r, "Properties")); let v = p.as_ref().and_then(|p| d.dict(p)).and_then(|p| p.get(&**k)).cloned(); self.hide(v.as_ref()) } _ => false }; mc.push(h); if h { hid += 1; } }
                EMC => if mc.pop() == Some(true) { hid -= 1; },
                _ => {}
            }
            a.clear();
        }
        self.path.clear(); while self.st.len() > base { let g = self.st.pop().unwrap(); self.pop(g); } self.pres = old;
    }
    fn dash(&mut self, v: Vec<f64>, p: f64) { self.g.dash = if v.iter().any(|x| *x < 0.0) || v.iter().sum::<f64>() <= 0.0 { vec![] } else { v }; self.g.ph = p; }
}
fn bounds(p: &[f32]) -> [f64; 4] { let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN]; let mut i = 0; while i < p.len() { let n = match p[i] as i32 { 1 | 2 => 1, 3 => 3, _ => 0 }; for k in 0..n { let (x, y) = (p[i + 1 + k * 2] as f64, p[i + 2 + k * 2] as f64); b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)]; } i += 1 + n * 2; } b }

/// Giải mã ảnh thành RGBA; ảnh lớn thu nhỏ theo số nguyên lần. col: màu của ảnh khuôn (ImageMask)
fn picture(d: &Doc, s: &Rc<Strm>, res: &Ob, col: Option<Rgb>) -> Option<tiff::Pic> {
    let mut p = plane(d, s, res, col.is_some())?; let own = p.al.take(); let k = ((p.w * p.h) as f64 / PIX as f64).sqrt().ceil().max(1.0) as usize; let (w, h) = (p.w.div_ceil(k), p.h.div_ceil(k)); let mut o = vec![0u8; w * h * 4];
    let alpha = if col.is_some() { None } else { match d.get(&s.d, "SMask") { Ob::Stream(m) => plane(d, &m, res, false).map(|p| (p, false)), _ => match d.get(&s.d, "Mask") { Ob::Stream(m) => plane(d, &m, res, true).map(|p| (p, true)), _ => own.map(|p| (*p, false)) } } };
    let key = if col.is_none() { d.numk(&s.d, "Mask") } else { vec![] }; let nc = p.cs.n().max(1); let mx = ((1u32 << p.bits.min(16)) - 1) as f64; let dc = d.numk(&s.d, "Decode"); let ix = matches!(p.cs, Cs::Idx(..)); let c8 = col.map(|c| c.map(|v| (v * 255.0 + 0.5) as u8));
    let mut acc = vec![[0u32; 4]; w]; let mut px = vec![0u32; p.w * nc]; let std = dc.is_empty() || (0..nc).all(|i| dc.get(i * 2) == Some(&0.0) && dc.get(i * 2 + 1) == Some(&if ix { mx } else { 1.0 }));
    let dv = |i: usize, v: u32| -> f64 { let t = v as f64; if dc.len() >= nc * 2 && !std { let r = dc[i * 2] + t / mx * (dc[i * 2 + 1] - dc[i * 2]); r } else if ix { t } else { p.cs.scale(i, t / mx) } };
    let lut: Option<Vec<[u8; 3]>> = if nc == 1 && p.bits <= 8 { Some((0..1u32 << p.bits).map(|v| p.cs.rgb(&[dv(0, v)]).map(|c| (c * 255.0 + 0.5) as u8)).collect()) } else { None }; let inv = dc.first() == Some(&1.0); let quick = p.bits == 8 && std && matches!(p.cs, Cs::Rgb); let mut memo: (Vec<u32>, [u8; 3]) = (vec![], [0; 3]); let mut cache: HashMap<u32, [u8; 3]> = HashMap::new();
    for y in 0..p.h {
        p.row(y, nc, &mut px);
        for x in 0..p.w {
            let q = &px[x * nc..x * nc + nc]; let (c, a) = if let Some(c) = c8 { (c, if (q[0] != 0) == inv { 255 } else { 0 }) } else {
                let c = if let Some(l) = &lut { l[q[0] as usize] } else if quick { [q[0] as u8, q[1] as u8, q[2] as u8] } else if memo.0 == q { memo.1 } else { let k4 = if nc <= 4 && p.bits <= 8 { Some(q.iter().fold(0u32, |s, v| s << 8 | v)) } else { None }; let c = match k4.and_then(|k| cache.get(&k).copied()) { Some(c) => c, None => { let v: Vec<f64> = q.iter().enumerate().map(|(i, v)| dv(i, *v)).collect(); let c = p.cs.rgb(&v).map(|c| (c * 255.0 + 0.5) as u8); if let Some(k) = k4 { if cache.len() < 1 << 18 { cache.insert(k, c); } } c } }; memo = (q.to_vec(), c); c };
                let a = if key.len() >= nc * 2 && q.iter().enumerate().all(|(i, v)| *v as f64 >= key[i * 2] && *v as f64 <= key[i * 2 + 1]) { 0 } else { 255 }; (c, a) };
            if k == 1 { let i = (y * w + x) * 4; o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = a; } else { let t = &mut acc[x / k]; let f = a as u32; t[0] += c[0] as u32 * f; t[1] += c[1] as u32 * f; t[2] += c[2] as u32 * f; t[3] += f; }
        }
        if k > 1 && (y % k == k - 1 || y == p.h - 1) { let r = y / k; for (x, t) in acc.iter_mut().enumerate() { let n = ((y % k + 1) * (p.w - x * k).min(k)) as u32; let i = (r * w + x) * 4; if t[3] > 0 { for j in 0..3 { o[i + j] = (t[j] / t[3]) as u8; } } o[i + 3] = (t[3] / n) as u8; *t = [0; 4]; } }
    }
    if let Some((a, st)) = alpha { let (mut a, mut w, mut h, mut o0) = (a, w, h, o); let big = a.w * a.h > w * h * 2 && a.w * a.h <= PIX; if big { let (aw, ah) = (a.w, a.h); let mut q = vec![0u8; aw * ah * 4]; for y in 0..ah { let sy = y * h / ah; for x in 0..aw { let i = (sy * w + x * w / aw) * 4; let j = (y * aw + x) * 4; q[j..j + 4].copy_from_slice(&o0[i..i + 4]); } } o0 = q; w = aw; h = ah; }
        let ad = a.dec.take().unwrap_or_default(); let iv = ad.first() == Some(&1.0); let mx = ((1u32 << a.bits.min(16)) - 1) as f64; let mut r = vec![0u32; a.w * a.cs.n().max(1)]; let mut last = usize::MAX; let an = a.cs.n().max(1); for y in 0..h { let sy = y * a.h / h; if sy != last { a.row(sy, an, &mut r); last = sy; } for x in 0..w { let v = r[x * a.w / w * an] as f64 / mx; let v = if st { if (v > 0.5) == iv { 1.0 } else { 0.0 } } else if iv { 1.0 - v } else { v }; let i = (y * w + x) * 4 + 3; o0[i] = (o0[i] as f64 * v + 0.5) as u8; } } return Some(tiff::Pic { w, h, rgba: o0, bi: false }); }
    Some(tiff::Pic { w, h, rgba: o, bi: false })
}
/// Điểm ảnh thô: thành phần xen kẽ, bits mỗi trị
struct Plane { w: usize, h: usize, bits: usize, cs: Cs, d: Vec<u8>, dec: Option<Vec<f64>>, al: Option<Box<Plane>> }
impl Plane { fn row(&self, y: usize, nc: usize, o: &mut [u32]) { let st = (self.w * nc * self.bits + 7) / 8; let r = self.d.get(y * st..).unwrap_or(&[]); let g = |i: usize| *r.get(i).unwrap_or(&0) as u32; match self.bits { 8 => for (i, v) in o.iter_mut().enumerate() { *v = g(i); }, 16 => for (i, v) in o.iter_mut().enumerate() { *v = g(i * 2) << 8 | g(i * 2 + 1); }, b => { let m = (1u32 << b) - 1; for (i, v) in o.iter_mut().enumerate() { let p = i * b; *v = g(p / 8) >> (8 - b - p % 8) & m; } } } } }
fn plane(d: &Doc, s: &Rc<Strm>, res: &Ob, mask: bool) -> Option<Plane> {
    let n = |k: &str| d.get(&s.d, k).num().unwrap_or(0.0) as usize; let (mut w, mut h) = (n("Width"), n("Height")); let mut bits = if mask { 1 } else { match n("BitsPerComponent") { b @ (1 | 2 | 4 | 8 | 16) => b, _ => 8 } }; let dec = Some(d.numk(&s.d, "Decode")).filter(|v| !v.is_empty());
    let mut cs = if mask { Some(Cs::Gray) } else { s.d.get("ColorSpace").and_then(|c| Cs::load(d, c, res, 0)) }; let r = d.stream(s); if w == 0 || h == 0 || w.checked_mul(h)? > 1 << 30 { return None; }
    let mut al = None; let data = match r.img { None => r.d, Some((k, p)) => { let pn = |k: &str, z: f64| d.get(&p, k).num().unwrap_or(z); let pb = |k: &str| matches!(d.get(&p, k), Ob::Bool(true)); match &k[..] {
        "CCITTFaxDecode" | "CCF" => { let cw = pn("Columns", 1728.0) as usize; if cw == 0 || cw > 1 << 17 { return None; } let mut v = ccitt::decode(&r.d, &ccitt::Opt { k: pn("K", 0.0) as i32, w: cw, h, align: pb("EncodedByteAlign") }).0; if !pb("BlackIs1") { for b in v.iter_mut() { *b = !*b; } } let st = (cw + 7) / 8; v.resize(st * h, if pb("BlackIs1") { 0 } else { 255 }); bits = 1; if cw != w { let t = (w + 7) / 8; let mut q = vec![255u8; t * h]; for y in 0..h { let c = t.min(st); q[y * t..y * t + c].copy_from_slice(&v[y * st..y * st + c]); } v = q; } v }
        "DCTDecode" | "DCT" => { let mut j = jpeg::decode(&r.d, &mut jpeg::Tables::default())?; w = j.w; h = j.h; bits = 8; let ct = d.get(&p, "ColorTransform").num(); let yc = match (j.n, j.adobe) { (3, Some(0)) => false, (3, Some(_)) => true, (3, None) => ct != Some(0.0) && (j.jfif || j.ids[..3] != *b"RGB"), (4, Some(2)) => true, (4, None) => ct == Some(1.0), _ => false }; if yc { for q in j.px.chunks_exact_mut(j.n) { let c = tiff::ycc(q[0], q[1], q[2]); if j.n == 3 { q[0] = c.0; q[1] = c.1; q[2] = c.2; } else { q[0] = 255 - c.0; q[1] = 255 - c.1; q[2] = 255 - c.2; } } } if cs.as_ref().map_or(true, |c| c.n() != j.n) { cs = Some(match j.n { 1 => Cs::Gray, 3 => Cs::Rgb, _ => Cs::Cmyk }); } j.px }
        "JBIG2Decode" => { let g = match d.get(&p, "JBIG2Globals") { Ob::Stream(g) => Some(d.stream(&g).d), _ => None }; let (v, a, b) = jbig2::decode(&r.d, g.as_deref(), w, h)?; w = a; h = b; bits = 1; v }
        "JPXDecode" => {
            let j = jpx::decode(&r.d, PIX, w * h * 4 + (1 << 22))?; w = j.w; h = j.h; bits = 8; if mask { cs = Some(Cs::Gray); } let ind = matches!(cs, Some(Cs::Idx(..))); let sm = n("SMaskInData"); let (mut nc, mut px) = (j.n, Vec::with_capacity(w * h * j.n));
            match &j.pal { Some(t) if !ind && cs.as_ref().map_or(true, |c| c.n() == t.col) => { nc = t.col; for q in j.px.chunks_exact(j.n) { let k = q[0] as usize * nc; px.extend_from_slice(t.v.get(k..k + nc).unwrap_or(&[0; 256][..nc])); } }
                _ => { let m: Vec<u32> = j.prec.iter().map(|b| (1 << b) - 1).collect(); for q in j.px.chunks_exact(j.n) { for (v, m) in q.iter().zip(&m) { px.push(if ind || *m == 255 { *v as u8 } else { ((*v as u32 * 255 + m / 2) / m) as u8 }); } } } }
            let want = cs.as_ref().map(|c| c.n()); let ai = if j.pal.is_some() { None } else { j.alpha.or(if sm > 0 && (want.map_or(nc == 2 || nc == 4 && j.cs != 12, |w| nc > w)) { Some(nc - 1) } else { None }) };
            if want.map_or(true, |w| w > nc) { cs = Some(match nc - ai.is_some() as usize { 1 | 2 => Cs::Gray, 4 if j.cs != 16 => Cs::Cmyk, _ => Cs::Rgb }); } let k = cs.as_ref()?.n();
            if let (true, Some(a)) = (sm > 0, ai) { let v: Vec<u8> = px.chunks_exact(nc).map(|q| q[a]).collect(); if sm == 2 { for (q, a) in px.chunks_exact_mut(nc).zip(&v) { if *a > 0 { for c in &mut q[..k.min(nc)] { *c = (*c as u32 * 255 / *a as u32).min(255) as u8; } } } } al = Some(Box::new(Plane { w, h, bits: 8, cs: Cs::Gray, d: v, dec: None, al: None })); }
            if k < nc { px = px.chunks_exact(nc).flat_map(|q| q[..k].iter().copied()).collect(); } px }
        _ => return None } } };
    if w == 0 || h == 0 || w > 1 << 24 { return None; }
    Some(Plane { w, h, bits, cs: cs?, d: data, dec, al })
}
