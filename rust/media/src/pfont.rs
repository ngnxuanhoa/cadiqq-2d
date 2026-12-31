//! Đường nét chữ của phông nhúng trong PDF: TrueType (glyf), CFF (Type 2) và Type 1.
//! Kết quả là chuỗi lệnh như luồng vẽ: 1 dời, 2 thẳng, 3 cong bậc ba, 4 đóng; toạ độ theo cỡ chữ 1.
use crate::pnames as N;
use std::collections::HashMap;

pub type M6 = [f64; 6];
pub fn mul(a: &M6, b: &M6) -> M6 { [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]] }
pub fn app(m: &M6, x: f64, y: f64) -> (f64, f64) { (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]) }

pub fn agl(n: &str) -> Option<u32> {
    thread_local!(static T: HashMap<&'static str, u32> = { let mut m = HashMap::new(); let mut i = N::AGL.split(' '); while let (Some(a), Some(b)) = (i.next(), i.next()) { m.insert(a, u32::from_str_radix(b, 16).unwrap_or(0)); } m });
    if let Some(u) = T.with(|t| t.get(n).copied()) { return Some(u); }
    if let Some(h) = n.strip_prefix("uni") { if h.len() >= 4 && h.is_char_boundary(4) { return u32::from_str_radix(&h[..4], 16).ok(); } }
    if let Some(h) = n.strip_prefix('u') { if h.len() >= 4 { return u32::from_str_radix(h, 16).ok(); } }
    if let Some((a, _)) = n.split_once('.') { if !a.is_empty() { return agl(a); } } None
}
pub fn table(s: &'static str) -> Vec<&'static str> { s.split(' ').map(|w| if w == "-" { "" } else { w }).collect() }

#[derive(Default)]
struct Pen { o: Vec<f32>, k: f64, open: bool }
impl Pen {
    fn p(&mut self, x: f64, y: f64) { self.o.push((x * self.k) as f32); self.o.push((y * self.k) as f32); }
    fn mv(&mut self, x: f64, y: f64) { self.close(); self.o.push(1.0); self.p(x, y); self.open = true; }
    fn ln(&mut self, x: f64, y: f64) { self.o.push(2.0); self.p(x, y); }
    fn cu(&mut self, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64) { self.o.push(3.0); self.p(a, b); self.p(c, d); self.p(e, f); }
    fn close(&mut self) { if self.open { self.o.push(4.0); self.open = false; } }
}

fn b2(d: &[u8], i: usize) -> usize { d.get(i..i + 2).map_or(0, |b| (b[0] as usize) << 8 | b[1] as usize) }
fn i2(d: &[u8], i: usize) -> i32 { b2(d, i) as u16 as i16 as i32 }
fn b4(d: &[u8], i: usize) -> usize { b2(d, i) << 16 | b2(d, i + 2) }

pub enum Face { Tt(Tt), Cff(Cff), T1(T1) }
impl Face {
    pub fn load(d: Vec<u8>) -> Option<Face> {
        if d.len() < 8 { return None; }
        if d.starts_with(b"ttcf") { let o = b4(&d, 12); return Tt::load(d, o); }
        if d.starts_with(&[0, 1, 0, 0]) || d.starts_with(b"true") || d.starts_with(b"OTTO") { return Tt::load(d, 0); }
        if d.starts_with(b"%!") || d[0] == 0x80 { return T1::load(d).map(Face::T1); }
        Cff::load(d).map(Face::Cff)
    }
    pub fn glyph(&self, g: usize) -> Vec<f32> { let mut p = Pen::default(); match self { Face::Tt(t) => { p.k = 1.0 / t.em; t.draw(g, &mut p, [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], 0); } Face::Cff(c) => c.draw(g, &mut p), Face::T1(t) => t.draw(g, &mut p) } p.close(); p.o }
    /// Độ rộng ghi trong phông (chỉ TrueType)
    pub fn adv(&self, g: usize) -> Option<f64> { if let Face::Tt(t) = self { t.adv(g) } else { None } }
}

/* ---------- TrueType ---------- */
pub struct Tt { d: Vec<u8>, t: HashMap<[u8; 4], (usize, usize)>, em: f64, long: bool, pub n: usize, pub maps: Vec<(usize, usize, usize)>, names: HashMap<String, usize>, nh: usize }
impl Tt {
    fn load(d: Vec<u8>, o: usize) -> Option<Face> {
        let mut t = HashMap::new(); for i in 0..b2(&d, o + 4) { let e = o + 12 + i * 16; let Some(k) = d.get(e..e + 4) else { break }; let (a, n) = (b4(&d, e + 8), b4(&d, e + 12)); if a < d.len() { t.insert([k[0], k[1], k[2], k[3]], (a, n.min(d.len() - a))); } }
        if !t.contains_key(b"glyf") { let (a, n) = *t.get(b"CFF ")?; let mut c = Cff::load(d[a..a + n].to_vec())?; if let Some(&(m, _)) = t.get(b"cmap") { c.maps = cmaps(&d, m); c.sf = d; } return Some(Face::Cff(c)); }
        let hd = t.get(b"head").map_or(0, |v| v.0); let em = if hd > 0 { b2(&d, hd + 18).max(1) as f64 } else { 1000.0 }; let long = hd > 0 && b2(&d, hd + 50) != 0; let lo = *t.get(b"loca")?; let n = (lo.1 / if long { 4 } else { 2 }).saturating_sub(1);
        let maps = t.get(b"cmap").map_or(vec![], |v| cmaps(&d, v.0)); let mut names = HashMap::new();
        if let Some(&(p, ln)) = t.get(b"post") { if b4(&d, p) == 0x20000 { let c = b2(&d, p + 32); let mac = table(N::MAC); let _ = &mac; let mut s = Vec::new(); let mut i = p + 34 + c * 2; while i < p + ln { let k = d[i] as usize; s.push(String::from_utf8_lossy(d.get(i + 1..i + 1 + k).unwrap_or(&[])).into_owned()); i += 1 + k; } for g in 0..c { let x = b2(&d, p + 34 + g * 2); if x >= 258 { if let Some(q) = s.get(x - 258) { names.entry(q.clone()).or_insert(g); } } } } }
        let nh = t.get(b"hhea").map_or(0, |v| b2(&d, v.0 + 34)); Some(Face::Tt(Tt { d, t, em, long, n, maps, names, nh }))
    }
    fn adv(&self, g: usize) -> Option<f64> { let h = self.t.get(b"hmtx")?; if self.nh == 0 { return None; } Some(b2(&self.d, h.0 + g.min(self.nh - 1) * 4) as f64 / self.em) }
    pub fn name(&self, n: &str) -> Option<usize> { self.names.get(n).copied() }
    pub fn map(&self, p: usize, e: usize, c: usize) -> Option<usize> { lookup(&self.d, &self.maps, p, e, c) }
    fn draw(&self, g: usize, p: &mut Pen, m: M6, dep: u32) {
        if g >= self.n || dep > 8 { return; } let lo = self.t[b"loca"].0; let (a, b) = if self.long { (b4(&self.d, lo + g * 4), b4(&self.d, lo + g * 4 + 4)) } else { (b2(&self.d, lo + g * 2) * 2, b2(&self.d, lo + g * 2 + 2) * 2) }; let gl = self.t[b"glyf"]; if b <= a || a + 10 > gl.1 { return; }
        let d = &self.d[gl.0 + a..gl.0 + b.min(gl.1)]; let nc = i2(d, 0);
        if nc < 0 {
            let mut i = 10; loop {
                if i + 4 > d.len() { return; } let (f, gi) = (b2(d, i), b2(d, i + 2)); i += 4; let (x, y); if f & 1 != 0 { x = i2(d, i); y = i2(d, i + 2); i += 4; } else { x = *d.get(i).unwrap_or(&0) as i8 as i32; y = *d.get(i + 1).unwrap_or(&0) as i8 as i32; i += 2; }
                let q = |i: usize| i2(d, i) as f64 / 16384.0; let mut c = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]; if f & 8 != 0 { c[0] = q(i); c[3] = c[0]; i += 2; } else if f & 64 != 0 { c[0] = q(i); c[3] = q(i + 2); i += 4; } else if f & 128 != 0 { c[0] = q(i); c[1] = q(i + 2); c[2] = q(i + 4); c[3] = q(i + 6); i += 8; }
                if f & 2 != 0 { c[4] = x as f64; c[5] = y as f64; } self.draw(gi, p, mul(&c, &m), dep + 1); if f & 32 == 0 { return; }
            }
        }
        let nc = nc as usize; let ends: Vec<usize> = (0..nc).map(|k| b2(d, 10 + k * 2)).collect(); let Some(&last) = ends.last() else { return }; let np = last + 1; let mut i = 12 + nc * 2 + b2(d, 10 + nc * 2); let mut fl = Vec::with_capacity(np);
        while fl.len() < np { let Some(&f) = d.get(i) else { return }; i += 1; fl.push(f); if f & 8 != 0 { let r = *d.get(i).unwrap_or(&0); i += 1; for _ in 0..r { fl.push(f); } } }
        let mut read = |s: u8, same: u8| { let mut v = 0i32; (0..np).map(|k| { let f = fl[k]; if f & s != 0 { let q = *d.get(i).unwrap_or(&0) as i32; i += 1; v += if f & same != 0 { q } else { -q }; } else if f & same == 0 { v += i2(d, i); i += 2; } v as f64 }).collect::<Vec<f64>>() };
        let xs = read(2, 16); let ys = read(4, 32); let mut s = 0;
        for &e in &ends {
            if e < s || e >= np { break; } let n = e - s + 1; let pt = |k: usize| { let j = s + k % n; let (x, y) = app(&m, xs[j], ys[j]); (x, y, fl[j] & 1 != 0) };
            if n >= 2 {
                let f = (0..n).find(|&k| pt(k).2); let (x0, y0, st) = match f { Some(k) => { let q = pt(k); (q.0, q.1, k + 1) } None => { let (a, b) = (pt(0), pt(n - 1)); ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0, 0) } };
                p.mv(x0, y0); let (mut cx, mut cy) = (x0, y0); let mut ctl: Option<(f64, f64)> = None;
                let qd = |p: &mut Pen, cx: &mut f64, cy: &mut f64, q: (f64, f64), x: f64, y: f64| { p.cu(*cx + (q.0 - *cx) * 2.0 / 3.0, *cy + (q.1 - *cy) * 2.0 / 3.0, x + (q.0 - x) * 2.0 / 3.0, y + (q.1 - y) * 2.0 / 3.0, x, y); *cx = x; *cy = y; };
                for k in 0..if f.is_some() { n - 1 } else { n } { let q = pt(st + k); if q.2 { match ctl.take() { Some(c) => qd(p, &mut cx, &mut cy, c, q.0, q.1), None => { p.ln(q.0, q.1); cx = q.0; cy = q.1; } } } else { if let Some(c) = ctl { qd(p, &mut cx, &mut cy, c, (c.0 + q.0) / 2.0, (c.1 + q.1) / 2.0); } ctl = Some((q.0, q.1)); } }
                if let Some(c) = ctl { qd(p, &mut cx, &mut cy, c, x0, y0); } p.close();
            }
            s = e + 1;
        }
    }
}
fn cmaps(d: &[u8], m: usize) -> Vec<(usize, usize, usize)> { (0..b2(d, m + 2)).map(|i| { let e = m + 4 + i * 8; (b2(d, e), b2(d, e + 2), m + b4(d, e + 4)) }).filter(|q| q.2 < d.len()).collect() }
fn lookup(d: &[u8], maps: &[(usize, usize, usize)], p: usize, e: usize, c: usize) -> Option<usize> {
    let o = maps.iter().find(|q| q.0 == p && (e == 99 || q.1 == e))?.2;
    let g = match b2(d, o) {
        0 => if c < 256 { *d.get(o + 6 + c)? as usize } else { 0 },
        4 => { let n = b2(d, o + 6) / 2; let mut r = 0; for i in 0..n { if c <= b2(d, o + 14 + i * 2) { let s = b2(d, o + 16 + n * 2 + i * 2); if c >= s && c < 65536 { let dl = b2(d, o + 16 + n * 4 + i * 2); let ra = o + 16 + n * 6 + i * 2; let ro = b2(d, ra); r = if ro == 0 { (c + dl) & 65535 } else { let g = b2(d, ra + ro + (c - s) * 2); if g == 0 { 0 } else { (g + dl) & 65535 } }; } break; } } r }
        6 => { let s = b2(d, o + 6); if c >= s && c < s + b2(d, o + 8) { b2(d, o + 10 + (c - s) * 2) } else { 0 } }
        12 => { let n = b4(d, o + 12); let mut r = 0; for i in 0..n.min(d.len() / 12) { let e = o + 16 + i * 12; if c >= b4(d, e) && c <= b4(d, e + 4) { r = b4(d, e + 8) + c - b4(d, e); break; } } r }
        _ => 0,
    };
    if g == 0 { None } else { Some(g) }
}

/* ---------- CFF ---------- */
type Rg = (usize, usize);
pub struct Cff { d: Vec<u8>, cs: Vec<Rg>, gs: Vec<Rg>, ls: Vec<Vec<Rg>>, mats: Vec<M6>, sel: Vec<u8>, mat: M6, pub cid: bool, pub sids: Vec<u16>, names: HashMap<String, usize>, cids: HashMap<u16, usize>, pub enc: Vec<usize>, pub maps: Vec<(usize, usize, usize)>, sf: Vec<u8> }
fn index(d: &[u8], i: &mut usize) -> Vec<Rg> {
    let n = b2(d, *i); *i += 2; if n == 0 { return vec![]; } let z = *d.get(*i).unwrap_or(&1) as usize; *i += 1; if z == 0 || z > 4 { return vec![]; } let o = |k: usize| (0..z).fold(0usize, |s, j| s << 8 | *d.get(*i + k * z + j).unwrap_or(&0) as usize);
    let base = *i + (n + 1) * z - 1; let v = (0..n).map(|k| ((base + o(k)).min(d.len()), (base + o(k + 1)).min(d.len()))).map(|(a, b)| (a, b.max(a))).collect(); let e = base + o(n); *i = e; v
}
fn dict(d: &[u8]) -> HashMap<u16, Vec<f64>> {
    let mut m = HashMap::new(); let mut s: Vec<f64> = Vec::new(); let mut i = 0;
    while i < d.len() { let b = d[i]; i += 1; match b {
        0..=21 => { let k = if b == 12 { i += 1; 1200 + *d.get(i - 1).unwrap_or(&0) as u16 } else { b as u16 }; m.insert(k, std::mem::take(&mut s)); }
        28 => { s.push(i2(d, i) as f64); i += 2; } 29 => { s.push(b4(d, i) as u32 as i32 as f64); i += 4; }
        30 => { let mut t = String::new(); 'x: while i < d.len() { let q = d[i]; i += 1; for n in [q >> 4, q & 15] { match n { 0..=9 => t.push((b'0' + n) as char), 10 => t.push('.'), 11 => t.push('E'), 12 => t.push_str("E-"), 14 => t.push('-'), _ => break 'x } } } s.push(t.parse().unwrap_or(0.0)); }
        32..=246 => s.push(b as f64 - 139.0), 247..=250 => { s.push((b as f64 - 247.0) * 256.0 + *d.get(i).unwrap_or(&0) as f64 + 108.0); i += 1; } 251..=254 => { s.push(-(b as f64 - 251.0) * 256.0 - *d.get(i).unwrap_or(&0) as f64 - 108.0); i += 1; } _ => {}
    } }
    m
}
impl Cff {
    fn load(d: Vec<u8>) -> Option<Cff> {
        let mut i = *d.get(2)? as usize; index(&d, &mut i); let tops = index(&d, &mut i); let strs = index(&d, &mut i); let gs = index(&d, &mut i); let t = tops.first()?; let top = dict(&d[t.0..t.1]);
        let at = |k: u16| top.get(&k).and_then(|v| v.first()).map(|v| *v as usize); let mut c = at(17)?; let cs = index(&d, &mut c); let n = cs.len(); if n == 0 { return None; }
        let mat = |m: &HashMap<u16, Vec<f64>>| m.get(&1207).filter(|v| v.len() == 6).map(|v| [v[0], v[1], v[2], v[3], v[4], v[5]]);
        let cid = top.contains_key(&1230); let local = |m: &HashMap<u16, Vec<f64>>| -> Vec<Rg> { let Some(v) = m.get(&18).filter(|v| v.len() == 2) else { return vec![] }; let (n, o) = (v[0] as usize, v[1] as usize); if o + n > d.len() { return vec![]; } let p = dict(&d[o..o + n]); match p.get(&19).and_then(|v| v.first()) { Some(&s) => { let mut i = o + s as usize; index(&d, &mut i) } None => vec![] } };
        let (mut ls, mut mats, mut sel) = (Vec::new(), Vec::new(), Vec::new());
        if cid { let mut i = at(1236)?; for r in index(&d, &mut i) { let f = dict(&d[r.0..r.1]); ls.push(local(&f)); mats.push(mat(&f).unwrap_or(if mat(&top).is_some() { [1.0, 0.0, 0.0, 1.0, 0.0, 0.0] } else { [0.001, 0.0, 0.0, 0.001, 0.0, 0.0] })); }
            sel = vec![0; n]; let o = at(1237)?; match d.get(o)? { 0 => for g in 0..n { sel[g] = *d.get(o + 1 + g)?; }, 3 => { let k = b2(&d, o + 1); for j in 0..k { let e = o + 3 + j * 3; for g in b2(&d, e)..b2(&d, e + 3).min(n) { sel[g] = d[e + 2]; } } } _ => {} } } else { ls.push(local(&top)); }
        let mt = mat(&top).unwrap_or(if cid { [1.0, 0.0, 0.0, 1.0, 0.0, 0.0] } else { [0.001, 0.0, 0.0, 0.001, 0.0, 0.0] });
        let mut sids = vec![0u16; n]; let co = at(15).unwrap_or(0);
        if co <= 2 { for g in 0..n { sids[g] = g as u16; } } else { let f = *d.get(co)?; let mut i = co + 1; let mut g = 1; while g < n && i < d.len() { if f == 0 { sids[g] = b2(&d, i) as u16; i += 2; g += 1; } else { let s = b2(&d, i); let k = if f == 1 { i += 3; d.get(i - 1).copied().unwrap_or(0) as usize } else { i += 4; b2(&d, i - 2) }; for j in 0..=k { if g < n { sids[g] = (s + j) as u16; g += 1; } } } } }
        let std = table(N::CFF); let nm = |s: u16| -> String { let s = s as usize; if s < 391 { std[s].to_string() } else { strs.get(s - 391).map_or(String::new(), |r| String::from_utf8_lossy(&d[r.0..r.1]).into_owned()) } };
        let (mut names, mut cids, mut enc) = (HashMap::new(), HashMap::new(), vec![0usize; 256]);
        if cid { for g in 0..n { cids.entry(sids[g]).or_insert(g); } } else {
            for g in 0..n { names.entry(nm(sids[g])).or_insert(g); }
            match at(16).unwrap_or(0) { 0 | 1 => for (c, s) in table(N::STD).iter().enumerate() { if let Some(&g) = names.get(*s) { enc[c] = g; } },
                o => { let f = *d.get(o)?; let k = *d.get(o + 1)? as usize; let mut g = 1; if f & 127 == 0 { for j in 0..k { if let Some(&c) = d.get(o + 2 + j) { enc[c as usize] = j + 1; } } } else { for j in 0..k { let (c, l) = (*d.get(o + 2 + j * 2)? as usize, *d.get(o + 3 + j * 2)? as usize); for q in 0..=l { if c + q < 256 { enc[c + q] = g; } g += 1; } } } } }
        }
        Some(Cff { cs, gs, ls, mats, sel, mat: mt, cid, sids, names, cids, enc, maps: vec![], sf: vec![], d })
    }
    pub fn name(&self, n: &str) -> Option<usize> { self.names.get(n).copied() }
    pub fn of_cid(&self, c: usize) -> usize { if self.cid { self.cids.get(&(c as u16)).copied().unwrap_or(0) } else { c } }
    pub fn map(&self, p: usize, e: usize, c: usize) -> Option<usize> { lookup(&self.sf, &self.maps, p, e, c) }
    fn draw(&self, g: usize, p: &mut Pen) {
        if g >= self.cs.len() { return; } let f = *self.sel.get(g).unwrap_or(&0) as usize; let m = match self.mats.get(f) { Some(q) => mul(q, &self.mat), None => self.mat }; p.k = 1.0;
        let mut r = Run { c: self, ls: self.ls.get(f).map_or(&[], |v| &v[..]), s: Vec::new(), x: 0.0, y: 0.0, hints: 0, wd: false, p, m, n: 0, tr: [0.0; 32] }; r.go(self.cs[g], 0);
    }
}
struct Run<'a, 'b> { c: &'a Cff, ls: &'a [Rg], s: Vec<f64>, x: f64, y: f64, hints: usize, wd: bool, p: &'b mut Pen, m: M6, n: u32, tr: [f64; 32] }
impl Run<'_, '_> {
    fn mv(&mut self, dx: f64, dy: f64) { self.x += dx; self.y += dy; let q = app(&self.m, self.x, self.y); self.p.mv(q.0, q.1); }
    fn ln(&mut self, dx: f64, dy: f64) { self.x += dx; self.y += dy; let q = app(&self.m, self.x, self.y); self.p.ln(q.0, q.1); }
    fn cu(&mut self, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64) { let (x1, y1) = (self.x + a, self.y + b); let (x2, y2) = (x1 + c, y1 + d); self.x = x2 + e; self.y = y2 + f; let (q, r, s) = (app(&self.m, x1, y1), app(&self.m, x2, y2), app(&self.m, self.x, self.y)); self.p.cu(q.0, q.1, r.0, r.1, s.0, s.1); }
    fn width(&mut self, odd: bool) { if !self.wd { self.wd = true; if odd && !self.s.is_empty() { self.s.remove(0); } } }
    /// true: kết thúc glyph
    fn go(&mut self, r: Rg, dep: u32) -> bool {
        if dep > 12 { return true; } let c = self.c; let d = &c.d[r.0..r.1]; let mut i = 0;
        while i < d.len() {
            self.n += 1; if self.n > 200000 || self.s.len() > 600 { return true; } let b = d[i]; i += 1;
            match b {
                28 => { self.s.push(i2(d, i) as f64); i += 2; } 32..=246 => self.s.push(b as f64 - 139.0), 247..=250 => { self.s.push((b as f64 - 247.0) * 256.0 + *d.get(i).unwrap_or(&0) as f64 + 108.0); i += 1; } 251..=254 => { self.s.push(-(b as f64 - 251.0) * 256.0 - *d.get(i).unwrap_or(&0) as f64 - 108.0); i += 1; } 255 => { self.s.push(b4(d, i) as u32 as i32 as f64 / 65536.0); i += 4; }
                1 | 3 | 18 | 23 => { let o = self.s.len() % 2 == 1; self.width(o); self.hints += self.s.len() / 2; self.s.clear(); }
                19 | 20 => { let o = self.s.len() % 2 == 1; self.width(o); self.hints += self.s.len() / 2; self.s.clear(); i += (self.hints + 7) / 8; }
                21 => { let o = self.s.len() > 2; self.width(o); if self.s.len() >= 2 { let (a, b) = (self.s[0], self.s[1]); self.mv(a, b); } self.s.clear(); }
                22 => { let o = self.s.len() > 1; self.width(o); if let Some(&a) = self.s.first() { self.mv(a, 0.0); } self.s.clear(); }
                4 => { let o = self.s.len() > 1; self.width(o); if let Some(&a) = self.s.first() { self.mv(0.0, a); } self.s.clear(); }
                5 => { let s = std::mem::take(&mut self.s); for q in s.chunks_exact(2) { self.ln(q[0], q[1]); } }
                6 | 7 => { let s = std::mem::take(&mut self.s); let mut h = b == 6; for &q in &s { if h { self.ln(q, 0.0) } else { self.ln(0.0, q) } h = !h; } }
                8 => { let s = std::mem::take(&mut self.s); for q in s.chunks_exact(6) { self.cu(q[0], q[1], q[2], q[3], q[4], q[5]); } }
                24 => { let s = std::mem::take(&mut self.s); if s.len() >= 2 { let n = s.len() - 2; for q in s[..n].chunks_exact(6) { self.cu(q[0], q[1], q[2], q[3], q[4], q[5]); } self.ln(s[n], s[n + 1]); } }
                25 => { let s = std::mem::take(&mut self.s); if s.len() >= 6 { let n = s.len() - 6; for q in s[..n].chunks_exact(2) { self.ln(q[0], q[1]); } let q = &s[n..]; self.cu(q[0], q[1], q[2], q[3], q[4], q[5]); } }
                26 => { let s = std::mem::take(&mut self.s); let (mut k, mut x) = (0, 0.0); if s.len() % 4 == 1 { x = s[0]; k = 1; } for q in s[k..].chunks_exact(4) { self.cu(x, q[0], q[1], q[2], 0.0, q[3]); x = 0.0; } }
                27 => { let s = std::mem::take(&mut self.s); let (mut k, mut y) = (0, 0.0); if s.len() % 4 == 1 { y = s[0]; k = 1; } for q in s[k..].chunks_exact(4) { self.cu(q[0], y, q[1], q[2], q[3], 0.0); y = 0.0; } }
                30 | 31 => { let s = std::mem::take(&mut self.s); let mut h = b == 31; let mut k = 0; while k + 4 <= s.len() { let l = if s.len() - k == 5 { s[k + 4] } else { 0.0 }; if h { self.cu(s[k], 0.0, s[k + 1], s[k + 2], l, s[k + 3]); } else { self.cu(0.0, s[k], s[k + 1], s[k + 2], s[k + 3], l); } h = !h; k += 4; } }
                10 | 29 => { let v = if b == 10 { self.ls } else { &c.gs[..] }; let n = v.len(); let bias = if n < 1240 { 107 } else if n < 33900 { 1131 } else { 32768 }; let k = self.s.pop().unwrap_or(0.0) as i64 + bias; if k >= 0 { if let Some(&r) = v.get(k as usize) { if self.go(r, dep + 1) { return true; } } } }
                11 => return false,
                14 => { let n = self.s.len(); self.width(n == 1 || n == 5); if self.s.len() >= 4 { let s = std::mem::take(&mut self.s); let st = table(N::STD); for (cd, x, y) in [(s[2], 0.0, 0.0), (s[3], s[0], s[1])] { if let Some(&r) = st.get(cd as usize).and_then(|n| c.names.get(*n)).and_then(|&g| c.cs.get(g)) { self.x = x; self.y = y; self.hints = 0; self.wd = false; self.s.clear(); self.go(r, dep + 1); } } } return true; }
                12 => { let e = *d.get(i).unwrap_or(&0); i += 1; self.esc(e); }
                _ => self.s.clear(),
            }
        }
        false
    }
    fn esc(&mut self, e: u8) {
        let s = &mut self.s; let mut pop = || s.pop().unwrap_or(0.0);
        match e {
            34..=37 => { let s = std::mem::take(&mut self.s); match e {
                34 if s.len() >= 7 => { let y = s[2]; self.cu(s[0], 0.0, s[1], y, s[3], 0.0); self.cu(s[4], 0.0, s[5], -y, s[6], 0.0); }
                35 if s.len() >= 12 => { self.cu(s[0], s[1], s[2], s[3], s[4], s[5]); self.cu(s[6], s[7], s[8], s[9], s[10], s[11]); }
                36 if s.len() >= 9 => { let y = s[1] + s[3]; self.cu(s[0], s[1], s[2], s[3], s[4], 0.0); self.cu(s[5], 0.0, s[6], s[7], s[8], -y - s[7]); }
                37 if s.len() >= 11 => { let (dx, dy) = (s[0] + s[2] + s[4] + s[6] + s[8], s[1] + s[3] + s[5] + s[7] + s[9]); self.cu(s[0], s[1], s[2], s[3], s[4], s[5]); if dx.abs() > dy.abs() { self.cu(s[6], s[7], s[8], s[9], s[10], -dy); } else { self.cu(s[6], s[7], s[8], s[9], -dx, s[10]); } } _ => {} } }
            9 => { let a = pop(); s.push(a.abs()); } 10 => { let (b, a) = (pop(), pop()); s.push(a + b); } 11 => { let (b, a) = (pop(), pop()); s.push(a - b); } 12 => { let (b, a) = (pop(), pop()); s.push(a / b); } 14 => { let a = pop(); s.push(-a); } 18 => { pop(); }
            20 => { let (k, v) = (pop() as usize, pop()); if k < 32 { self.tr[k] = v; } } 21 => { let k = pop() as usize; s.push(*self.tr.get(k).unwrap_or(&0.0)); } 22 => { let (y, x, b, a) = (pop(), pop(), pop(), pop()); s.push(if x <= y { a } else { b }); } 24 => { let (b, a) = (pop(), pop()); s.push(a * b); } 26 => { let a = pop(); s.push(a.sqrt()); } 27 => { let a = pop(); s.push(a); s.push(a); } 28 => { let (b, a) = (pop(), pop()); s.push(b); s.push(a); }
            _ => {}
        }
    }
}

/* ---------- Type 1 ---------- */
pub struct T1 { subrs: Vec<Vec<u8>>, chars: Vec<Vec<u8>>, names: HashMap<String, usize>, pub enc: Vec<usize>, mat: M6 }
fn eex(d: &[u8], mut r: u16, skip: usize) -> Vec<u8> { let mut o = Vec::with_capacity(d.len()); for &c in d { o.push(c ^ (r >> 8) as u8); r = (c as u16).wrapping_add(r).wrapping_mul(52845).wrapping_add(22719); } o.drain(..skip.min(o.len())); o }
impl T1 {
    fn load(mut d: Vec<u8>) -> Option<T1> {
        if d[0] == 0x80 { let mut o = Vec::new(); let mut i = 0; while i + 6 <= d.len() && d[i] == 0x80 && d[i + 1] < 3 { let n = u32::from_le_bytes([d[i + 2], d[i + 3], d[i + 4], d[i + 5]]) as usize; o.extend_from_slice(d.get(i + 6..(i + 6 + n).min(d.len()))?); i += 6 + n; } d = o; }
        let pos = |d: &[u8], w: &[u8], f: usize| d.get(f..)?.windows(w.len()).position(|q| q == w).map(|p| p + f);
        let e = pos(&d, b"eexec", 0)?; let mut a = e + 5; while a < d.len() && matches!(d[a], 32 | 9 | 10 | 13) { a += 1; }
        let body = &d[a.min(d.len())..]; let hex = body.len() > 8 && body[..8].iter().all(|c| c.is_ascii_hexdigit() || c.is_ascii_whitespace()); let raw: Vec<u8> = if hex { let h: Vec<u8> = body.iter().filter_map(|c| (*c as char).to_digit(16)).map(|v| v as u8).collect(); h.chunks_exact(2).map(|q| q[0] << 4 | q[1]).collect() } else { body.to_vec() }; let p = eex(&raw, 55665, 4);
        let tok = |d: &[u8], i: &mut usize| -> Vec<u8> { while *i < d.len() && d[*i].is_ascii_whitespace() { *i += 1; } let s = *i; while *i < d.len() && !d[*i].is_ascii_whitespace() && (*i == s || d[*i] != b'/') { *i += 1; } d[s..*i].to_vec() }; let num = |v: &[u8]| std::str::from_utf8(v).ok().and_then(|s| s.parse::<usize>().ok());
        let iv = pos(&p, b"/lenIV", 0).and_then(|q| { let mut i = q + 6; num(&tok(&p, &mut i)) }).unwrap_or(4);
        let (mut subrs, mut chars, mut names) = (Vec::new(), Vec::new(), HashMap::new()); let cp = pos(&p, b"/CharStrings", 0)?;
        if let Some(mut i) = pos(&p, b"/Subrs", 0).map(|q| q + 6) { while let Some(q) = pos(&p, b"dup", i) { if q > cp && i < cp { break; } i = q + 3; let (Some(k), Some(n)) = (num(&tok(&p, &mut i)), num(&tok(&p, &mut i))) else { continue }; tok(&p, &mut i); i += 1; if k > 65535 || i + n > p.len() { break; } if subrs.len() <= k { subrs.resize(k + 1, Vec::new()); } subrs[k] = eex(&p[i..i + n], 4330, iv); i += n; } }
        let mut i = cp + 12; while i < p.len() && p[i] != b'/' { i += 1; }
        while i < p.len() { while i < p.len() && p[i] != b'/' { if p[i..].starts_with(b"end") { i = p.len(); break; } i += 1; } if i >= p.len() { break; } let nm = tok(&p, &mut i); let Some(n) = num(&tok(&p, &mut i)) else { continue }; tok(&p, &mut i); i += 1; if i + n > p.len() { break; } names.insert(String::from_utf8_lossy(&nm[1..]).into_owned(), chars.len()); chars.push(eex(&p[i..i + n], 4330, iv)); i += n; }
        if chars.is_empty() { return None; }
        let nd = chars.len(); chars.push(Vec::new()); let mut enc = vec![names.get(".notdef").copied().unwrap_or(nd); 256]; let hd = &d[..e];
        if let Some(q) = pos(hd, b"/Encoding", 0) { let mut i = q + 9; if tok(hd, &mut i) == b"StandardEncoding" { for (c, s) in table(N::STD).iter().enumerate() { if let Some(&g) = names.get(*s) { enc[c] = g; } } } else { while i < hd.len() { let t = tok(hd, &mut i); if t == b"dup" { if let Some(c) = num(&tok(hd, &mut i)) { let n = tok(hd, &mut i); if c < 256 && n.len() > 1 { if let Some(&g) = names.get(&*String::from_utf8_lossy(&n[1..])) { enc[c] = g; } } } } else if t == b"def" || t == b"readonly" || t.is_empty() { break; } } } }
        let mat = pos(hd, b"/FontMatrix", 0).and_then(|q| { let s = String::from_utf8_lossy(&hd[q + 11..(q + 200).min(hd.len())]).into_owned(); let v: Vec<f64> = s.split(|c| c == '[' || c == ']').nth(1)?.split_whitespace().filter_map(|w| w.parse().ok()).collect(); if v.len() == 6 { Some([v[0], v[1], v[2], v[3], v[4], v[5]]) } else { None } }).unwrap_or([0.001, 0.0, 0.0, 0.001, 0.0, 0.0]);
        Some(T1 { subrs, chars, names, enc, mat })
    }
    pub fn name(&self, n: &str) -> Option<usize> { self.names.get(n).copied() }
    fn draw(&self, g: usize, p: &mut Pen) { p.k = 1.0; let mut r = R1 { t: self, s: vec![], ps: vec![], x: 0.0, y: 0.0, flex: None, p, n: 0, sbx: 0.0 }; if let Some(c) = self.chars.get(g) { r.go(c, 0); } }
}
struct R1<'a, 'b> { t: &'a T1, s: Vec<f64>, ps: Vec<f64>, x: f64, y: f64, flex: Option<Vec<(f64, f64)>>, p: &'b mut Pen, n: u32, sbx: f64 }
impl R1<'_, '_> {
    fn mv(&mut self, dx: f64, dy: f64) { self.x += dx; self.y += dy; if let Some(f) = &mut self.flex { f.push((self.x, self.y)); } else { let q = app(&self.t.mat, self.x, self.y); self.p.mv(q.0, q.1); } }
    fn ln(&mut self, dx: f64, dy: f64) { self.x += dx; self.y += dy; let q = app(&self.t.mat, self.x, self.y); self.p.ln(q.0, q.1); }
    fn cu(&mut self, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64) { let (x1, y1) = (self.x + a, self.y + b); let (x2, y2) = (x1 + c, y1 + d); self.x = x2 + e; self.y = y2 + f; let m = &self.t.mat; let (q, r, s) = (app(m, x1, y1), app(m, x2, y2), app(m, self.x, self.y)); self.p.cu(q.0, q.1, r.0, r.1, s.0, s.1); }
    fn go(&mut self, d: &[u8], dep: u32) -> bool {
        if dep > 12 { return true; } let t = self.t; let mut i = 0;
        while i < d.len() {
            self.n += 1; if self.n > 200000 || self.s.len() > 300 { return true; } let b = d[i]; i += 1; let a = |s: &Vec<f64>, k: usize| s.get(k).copied().unwrap_or(0.0);
            match b {
                32..=246 => { self.s.push(b as f64 - 139.0); continue; } 247..=250 => { self.s.push((b as f64 - 247.0) * 256.0 + *d.get(i).unwrap_or(&0) as f64 + 108.0); i += 1; continue; } 251..=254 => { self.s.push(-(b as f64 - 251.0) * 256.0 - *d.get(i).unwrap_or(&0) as f64 - 108.0); i += 1; continue; } 255 => { self.s.push(b4(d, i) as u32 as i32 as f64); i += 4; continue; }
                13 => { self.sbx = a(&self.s, 0); self.x = self.sbx; self.y = 0.0; } 21 => { let (x, y) = (a(&self.s, 0), a(&self.s, 1)); self.mv(x, y); } 22 => { let x = a(&self.s, 0); self.mv(x, 0.0); } 4 => { let y = a(&self.s, 0); self.mv(0.0, y); }
                5 => { let (x, y) = (a(&self.s, 0), a(&self.s, 1)); self.ln(x, y); } 6 => { let x = a(&self.s, 0); self.ln(x, 0.0); } 7 => { let y = a(&self.s, 0); self.ln(0.0, y); }
                8 => { let s = &self.s; let q = [a(s, 0), a(s, 1), a(s, 2), a(s, 3), a(s, 4), a(s, 5)]; self.cu(q[0], q[1], q[2], q[3], q[4], q[5]); } 30 => { let s = &self.s; let q = [a(s, 0), a(s, 1), a(s, 2), a(s, 3)]; self.cu(0.0, q[0], q[1], q[2], q[3], 0.0); } 31 => { let s = &self.s; let q = [a(s, 0), a(s, 1), a(s, 2), a(s, 3)]; self.cu(q[0], 0.0, q[1], q[2], 0.0, q[3]); }
                9 => self.p.close(), 14 => return true, 11 => return false,
                10 => { let k = self.s.pop().unwrap_or(-1.0); if k >= 0.0 { if let Some(c) = t.subrs.get(k as usize) { if self.go(c, dep + 1) { return true; } } } continue; }
                12 => { let e = *d.get(i).unwrap_or(&0); i += 1; match e {
                    12 => { let (y, x) = (self.s.pop().unwrap_or(1.0), self.s.pop().unwrap_or(0.0)); self.s.push(x / y); continue; }
                    16 => { let k = self.s.pop().unwrap_or(0.0) as i32; let n = (self.s.pop().unwrap_or(0.0) as usize).min(self.s.len()); let v = self.s.split_off(self.s.len() - n); self.ps.clear();
                        match k { 1 => self.flex = Some(vec![]), 2 => {} 0 => { if let Some(f) = self.flex.take() { if f.len() >= 7 { let m = &t.mat; let q: Vec<(f64, f64)> = f.iter().map(|p| app(m, p.0, p.1)).collect(); self.p.cu(q[1].0, q[1].1, q[2].0, q[2].1, q[3].0, q[3].1); self.p.cu(q[4].0, q[4].1, q[5].0, q[5].1, q[6].0, q[6].1); self.x = f[6].0; self.y = f[6].1; } } self.ps = vec![self.y, self.x]; } 3 => self.ps = vec![3.0], _ => self.ps = v.into_iter().rev().collect() } continue; }
                    17 => { let v = self.ps.pop().unwrap_or(0.0); self.s.push(v); continue; }
                    33 => { self.x = a(&self.s, 0); self.y = a(&self.s, 1); } 7 => { self.sbx = a(&self.s, 0); self.x = self.sbx; self.y = a(&self.s, 1); }
                    6 => { let s = std::mem::take(&mut self.s); let st = table(N::STD); let sb = self.sbx; for (cd, x, y) in [(a(&s, 3), 0.0, 0.0), (a(&s, 4), sb - a(&s, 0) + a(&s, 1), a(&s, 2))] { if let Some(c) = st.get(cd as usize).and_then(|n| t.names.get(*n)).and_then(|&g| t.chars.get(g)) { let mut q = Pen { k: 1.0, ..Default::default() }; { let mut r = R1 { t, s: vec![], ps: vec![], x: 0.0, y: 0.0, flex: None, p: &mut q, n: self.n, sbx: 0.0 }; r.go(c, dep + 1); self.n = r.n; } q.close(); let (dx, dy) = (x * t.mat[0] + y * t.mat[2], x * t.mat[1] + y * t.mat[3]); shift(&mut q.o, dx as f32, dy as f32); self.p.o.extend(q.o); } } return true; }
                    _ => {} } }
                _ => {}
            }
            self.s.clear();
        }
        false
    }
}
fn shift(o: &mut [f32], x: f32, y: f32) { let mut i = 0; while i < o.len() { let n = match o[i] as i32 { 1 | 2 => 1, 3 => 3, _ => 0 }; for k in 0..n { o[i + 1 + k * 2] += x; o[i + 2 + k * 2] += y; } i += 1 + n * 2; } }
