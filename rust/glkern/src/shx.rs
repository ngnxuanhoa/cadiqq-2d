//! Phông nét AutoCAD (SHX): đọc tệp shapes / unifont / bigfont, dựng nét chữ viết ngang, viết dọc (trước 1.6.159 ở js/shx.js). Trùng từng bit với bản JS cũ (backup/js/text-js.js).
//! `run` (số): 1 đo một dòng | 2 nét chữ của các dòng | 4 bố cục chữ dọc | 5 nét một ký tự | 6 bảng mã ký tự → mã hình | 7 bỏ phông.
//! Phông của một dòng chữ (`Fo`): số phông chính, số bigfont (-1: không có), số bảng mã.
use crate::geo::*;
use crate::spl::Rd;
use std::cell::RefCell;
use std::collections::HashMap;
use std::f64::consts::PI;
use std::rc::Rc;

const DIRS: [[f64; 2]; 16] = [[1.0, 0.0], [1.0, 0.5], [1.0, 1.0], [0.5, 1.0], [0.0, 1.0], [-0.5, 1.0], [-1.0, 1.0], [-1.0, 0.5], [-1.0, 0.0], [-1.0, -0.5], [-1.0, -1.0], [-0.5, -1.0], [0.0, -1.0], [0.5, -1.0], [1.0, -1.0], [1.0, -0.5]];
/// Ký tự: các nét (x y…, đơn vị phông), bước bút, mọi điểm bút đi qua (chỉ khi viết dọc)
#[derive(Default)]
pub struct Gl { pub polys: Vec<Vec<f64>>, dx: f64, dy: f64, pen: Vec<f64> }
type Memo = RefCell<HashMap<u32, Option<Rc<Gl>>>>;
#[derive(Default)]
pub struct Font { kind: u8, pub above: f64, below: f64, modes: u8, width: f64, name: Vec<u8>, ranges: usize, defs: HashMap<u32, Vec<u8>>, enc: usize, h: Memo, v: Memo }
#[derive(Default)]
struct St { x: f64, y: f64, sc: f64, pen: bool, stack: Vec<[f64; 2]>, polys: Vec<Vec<f64>>, cur: bool, v: bool, path: Option<Vec<f64>> }
impl St {
    fn new(v: bool, path: bool) -> St { St { sc: 1.0, pen: true, v, path: if path { Some(vec![0.0, 0.0]) } else { None }, ..Default::default() } }
    fn line(&mut self, x: f64, y: f64) {
        if self.pen { if !self.cur { self.polys.push(vec![self.x, self.y]); self.cur = true; } self.polys.last_mut().unwrap().extend([x, y]); } else { self.cur = false; }
        self.x = x; self.y = y; if let Some(p) = &mut self.path { p.extend([x, y]); }
    }
    fn arc(&mut self, cx: f64, cy: f64, r: f64, a0: f64, sw: f64) { let n = (sw.abs() / (PI / 16.0)).ceil().max(2.0); for k in 1..=n as usize { let a = a0 + (sw * k as f64) / n; self.line(cx + r * cos(a), cy + r * sin(a)); } }
    fn bulge(&mut self, dx: f64, dy: f64, bg: f64) {
        if bg == 0.0 { return self.line(self.x + dx, self.y + dy); } let th = 4.0 * atan(bg / 127.0); let l = hypot(dx, dy); if l < 1e-12 { return; }
        let r = l / (2.0 * sin(th.abs() / 2.0)); let (mx, my) = (self.x + dx / 2.0, self.y + dy / 2.0); let d = r * cos(th / 2.0) * sign(th); let (nx, ny) = (-dy / l, dx / l); let (cx, cy) = (mx + nx * d, my + ny * d); self.arc(cx, cy, r, atan2(self.y - cy, self.x - cx), th);
    }
}
fn s8(v: u8) -> f64 { v as i8 as f64 }
impl Font {
    pub fn read(u: &[u8]) -> Option<Font> {
        let mut i = u.iter().take(64).position(|&c| c == 0x1a).unwrap_or(u.len().min(64)); let head = String::from_utf8_lossy(&u[..i]).to_ascii_lowercase(); i += 1;
        let t = &head[head.find("autocad-86 ")? + 11..]; let mut f = Font { above: 1.0, width: 1.0, ..Default::default() }; f.kind = ["shapes", "unifont", "bigfont"].iter().position(|k| t.starts_with(k))? as u8;
        { let v = t[[6, 7, 7][f.kind as usize]..].as_bytes(); if !(v.len() > 3 && v[0] == b' ' && v[1].is_ascii_digit() && v[2] == b'.' && v[3].is_ascii_digit()) { return None; } }
        let u16_ = |k: usize| Some(*u.get(k)? as usize | (*u.get(k + 1)? as usize) << 8); let u32_ = |k: usize| Some(u16_(k)? | u16_(k + 2)? << 16);
        let cstr = |a: usize, b: usize| { let j = (a..u.len()).find(|&j| u[j] == 0).unwrap_or(u.len()); (u[a.min(j)..j].to_vec(), u.get(j + 1..b.max(j + 1).min(u.len())).unwrap_or(&[]).to_vec()) };
        let info = |f: &mut Font, b: &[u8]| if b.len() >= 2 { f.above = if b[0] == 0 { 1.0 } else { b[0] as f64 }; f.below = b[1] as f64; f.modes = *b.get(2).unwrap_or(&0); };
        match f.kind {
            0 => { i += 4; let n = u16_(i)?; i += 2; let mut idx = Vec::new(); for _ in 0..n { idx.push((u16_(i)?, u16_(i + 2)?)); i += 4; } for (c, l) in idx { let e = (i + l).min(u.len()); let (nm, b) = cstr(i.min(u.len()), e); i = e; if c == 0 { f.name = nm; info(&mut f, &b); } else { f.defs.insert(c as u32, b); } } }
            1 => { let n = u32_(i)?; i += 4; let l = u16_(i)?; i += 2; let (nm, b) = cstr(i, i + l); f.name = nm; info(&mut f, &b); i += l; for _ in 1..n { if i + 4 > u.len() { break; } let (c, l) = (u16_(i)?, u16_(i + 2)?); i += 4; let e = (i + l).min(u.len()); f.defs.insert(c as u32, cstr(i, e).1); i = e; } }
            _ => {
                i += 2; let (n, nr) = (u16_(i)?, u16_(i + 2)?); i += 4 + 4 * nr; f.ranges = nr;
                for _ in 0..n { if i + 8 > u.len() { break; } let (c, l, o) = (u16_(i)?, u16_(i + 2)?, u32_(i + 4)?); i += 8; if l == 0 || o.saturating_add(l) > u.len() { continue; } let (nm, b) = cstr(o, o + l); if c == 0 { let g = |k: usize| *b.get(k).unwrap_or(&0); f.name = nm; f.above = g(0) as f64; f.below = 0.0; f.modes = g(2); f.width = if g(3) != 0 { g(3) as f64 } else if f.above != 0.0 { f.above } else { 1.0 }; } else { f.defs.insert(c as u32, b); } }
            }
        }
        Some(f)
    }
    /// Bigfont khai chiều cao 0 (vd gbcbig: nét đổi tỉ lệ qua hình con): chiều cao = đỉnh nét cao nhất, làm tròn lên (khớp AutoCAD)
    fn fit(&mut self) { if self.kind != 2 || self.above > 0.0 { return; } let mut hi = 0.0; for &c in self.defs.keys() { if c >= 256 { if let Some(g) = self.glyph(c, false) { for p in &g.polys { for v in p.chunks_exact(2) { if v[1] > hi { hi = v[1]; } } } } } } let a = (hi - 1e-6).ceil(); self.above = if a > 0.0 { a } else { 1.0 }; }
    pub fn glyph(&self, c: u32, vert: bool) -> Option<Rc<Gl>> {
        let m = if vert { &self.v } else { &self.h }; if let Some(g) = m.borrow().get(&c) { return g.clone(); }
        let g = self.defs.get(&c).map(|b| { let mut s = St::new(vert && self.modes & 2 != 0, vert); self.run(b, &mut s, 0); s.polys.retain(|p| p.len() >= 4); Rc::new(Gl { polys: s.polys, dx: s.x, dy: s.y, pen: s.path.unwrap_or_default() }) }); m.borrow_mut().insert(c, g.clone()); g
    }
    fn run(&self, b: &[u8], st: &mut St, depth: u8) { let mut i = 0; while i < b.len() && self.step(b, &mut i, st, depth, false) {} }
    /// Một lệnh của mô tả hình (tài liệu "Shape Descriptions" của AutoCAD); false: hết
    fn step(&self, b: &[u8], i: &mut usize, st: &mut St, depth: u8, skip: bool) -> bool {
        if *i >= b.len() { return false; } let mut nx = || { let v = *b.get(*i).unwrap_or(&0); *i += 1; v }; let c = nx();
        if c > 15 { if !skip { let l = (c >> 4) as f64 * st.sc; let d = DIRS[(c & 15) as usize]; st.line(st.x + d[0] * l, st.y + d[1] * l); } return true; } // vectơ: độ dài (4 bit cao), hướng (4 bit thấp)
        let oct = |o: u8| (if o & 0x80 != 0 { -1.0 } else { 1.0 }, ((o >> 4) & 7) as f64, if o & 7 == 0 { 8.0 } else { (o & 7) as f64 });
        match c {
            0 => return false,
            1 => if !skip { st.pen = true; }, 2 => if !skip { st.pen = false; st.cur = false; },
            3 => { let v = nx(); if !skip && v != 0 { st.sc /= v as f64; } } 4 => { let v = nx(); if !skip { st.sc *= v as f64; } }
            5 => if !skip { st.stack.push([st.x, st.y]); }, 6 => if !skip { if let Some(p) = st.stack.pop() { st.x = p[0]; st.y = p[1]; st.cur = false; } },
            7 => { // hình con; bigfont mở rộng: đặt nét con vào ô (gốc x, y; rộng; cao), co riêng từng chiều theo ô chuẩn của phông, xong bút về chỗ cũ
                let mut ext = None; let mut c = nx() as u32; if self.kind == 1 { c = c << 8 | nx() as u32; } else if self.kind == 2 && c == 0 { c = (nx() as u32) << 8; c |= nx() as u32; ext = Some([nx(), nx(), nx(), nx()].map(|v| v as f64)); }
                if skip || depth > 8 { return true; } let Some(sub) = self.defs.get(&c) else { return true };
                if let Some(e) = ext {
                    let mut g = St::new(st.v, false); self.run(sub, &mut g, depth + 1); let or = |a: f64, b: f64| if a != 0.0 { a } else { b }; let (kx, ky, x0, y0) = (or(e[2], self.width) / self.width * st.sc, or(e[3], self.above) / or(self.above, 1.0) * st.sc, st.x + e[0] * st.sc, st.y + e[1] * st.sc);
                    for mut p in g.polys { for v in p.chunks_exact_mut(2) { v[0] = x0 + v[0] * kx; v[1] = y0 + v[1] * ky; } st.polys.push(p); } st.cur = false;
                } else { let pen = st.pen; self.run(sub, st, depth + 1); st.pen = pen; }
            }
            8 => { let (x, y) = (s8(nx()), s8(nx())); if !skip { st.line(st.x + x * st.sc, st.y + y * st.sc); } }
            9 => loop { let (x, y) = (s8(nx()), s8(nx())); if x == 0.0 && y == 0.0 { break; } if !skip { st.line(st.x + x * st.sc, st.y + y * st.sc); } },
            10 => { let (r, o) = (nx() as f64 * st.sc, nx()); if skip { return true; } let (d, s, k) = oct(o); let a = s * PI / 4.0; st.arc(st.x - r * cos(a), st.y - r * sin(a), r, a, d * k * PI / 4.0); } // cung theo bát phân
            11 => { // cung phân đoạn
                let (so, eo, r, o) = (nx() as f64, nx() as f64, ((nx() as u32) << 8 | nx() as u32) as f64 * st.sc, nx()); if skip { return true; } let (d, s, k) = oct(o); let q = PI / 4.0;
                let a0 = s * q + (d * so * q) / 256.0; let a1 = if eo != 0.0 { (s + d * (k - 1.0)) * q + (d * eo * q) / 256.0 } else { (s + d * k) * q }; st.arc(st.x - r * cos(a0), st.y - r * sin(a0), r, a0, a1 - a0);
            }
            12 => { let (x, y, g) = (s8(nx()) * st.sc, s8(nx()) * st.sc, s8(nx())); if !skip { st.bulge(x, y, g); } }
            13 => loop { let (x, y) = (s8(nx()), s8(nx())); if x == 0.0 && y == 0.0 { break; } let g = s8(nx()); if !skip { st.bulge(x * st.sc, y * st.sc, g); } },
            14 => { let v = st.v; self.step(b, i, st, depth, skip || !v); } // lệnh sau chỉ dùng cho chữ dọc
            _ => {}
        } true
    }
}

#[derive(Default)]
pub struct Lib { f: Vec<Option<Font>>, tab: HashMap<usize, HashMap<u32, u32>> }
#[derive(Clone, Copy, Default)]
pub struct Fo { pub f: i32, pub b: i32, pub cp: usize }
impl Fo { pub fn rd(r: &mut Rd) -> Option<Fo> { Some(Fo { f: r.n()? as i32, b: r.n()? as i32, cp: r.n()? as usize }) } }
/// Một ký tự đã đặt: nét, chỗ bắt đầu, hệ số về đơn vị của phông chính
pub struct Put { g: Rc<Gl>, x: f64, k: f64 }
/// Dòng chữ dọc: khung nét, bút ra xa nhất về bên phải, bước xuống
#[derive(Default, Clone)]
pub struct Vert { pub x0: f64, pub x1: f64, pub y0: f64, pub y1: f64, pub mx: f64, pub dy: f64, pub polys: Vec<Vec<f64>> }
impl Lib {
    fn font(&self, k: i32) -> Option<&Font> { self.f.get(k as usize)?.as_ref() }
    pub fn above(&self, fo: Fo) -> f64 { self.font(fo.f).map_or(1.0, |f| f.above) }
    fn glyph(&self, fo: Fo, u: u32, v: bool) -> Option<(f64, Rc<Gl>)> {
        let f = self.font(fo.f)?; let sp = match u { 0xb0 => Some((127, 0xb0)), 0xb1 => Some((128, 0xb1)), 0xd8 | 0x2300 => Some((129, 0x2205)), _ => None }; let of = |f: &Font, c: u32| f.glyph(c, v).map(|g| (f.above, g));
        if f.kind == 1 { if let Some(g) = sp.and_then(|s| of(f, s.1)).or_else(|| of(f, u)) { return Some(g); } }
        else { if let Some(g) = sp.and_then(|s| of(f, s.0)) { return Some(g); } let c = if u < 128 { Some(u) } else { self.tab.get(&fo.cp).and_then(|t| t.get(&u)).copied().or(if u < 256 { Some(u) } else { None }) }; if let Some(g) = c.and_then(|c| of(f, c)) { return Some(g); } }
        if u >= 128 { if let Some(b) = self.font(fo.b) { if let Some(g) = self.tab.get(&b.enc).and_then(|t| t.get(&u)).and_then(|&c| of(b, c)) { return Some(g); } } }
        if u != 63 { self.glyph(fo, 63, v) } else { None }
    }
    /// Bố cục một dòng và độ rộng (đơn vị phông chính)
    pub fn line(&self, fo: Fo, s: impl Iterator<Item = u32>) -> (Vec<Put>, f64) {
        let a = self.above(fo); let mut o = Vec::new(); let mut x = 0.0; let k = |b: f64| a / if b != 0.0 { b } else { a };
        for c in s { let sp = c == 32 || c == 9; match self.glyph(fo, if sp { 32 } else { c }, false) { None => x += a * 0.6, Some((b, g)) => { let k = k(b); let d = g.dx * k; if !sp { o.push(Put { g, x, k }); } x += d; } } } (o, x)
    }
    /// Khoảng trống sau nét cuối cùng (AutoCAD căn giữa, căn phải theo nét, không theo bước chữ)
    pub fn trail(l: &[Put], w: f64, space: bool) -> f64 { let Some(q) = l.last() else { return 0.0 }; if space { return 0.0; } let mut hi = f64::NEG_INFINITY; for p in &q.g.polys { for v in p.chunks_exact(2) { if v[0] > hi { hi = v[0]; } } } if hi == f64::NEG_INFINITY { 0.0 } else { (w - q.x - hi * q.k).max(0.0) } }
    /// Dòng chữ dọc cao h, rộng wf, nghiêng t = tan(góc), gốc ở điểm bút đầu
    pub fn vert(&self, fo: Fo, s: impl Iterator<Item = u32>, h: f64, wf: f64, t: f64) -> Vert {
        let a = self.above(fo); let u = h / a; let mut r = Vert { x0: f64::INFINITY, x1: f64::NEG_INFINITY, y0: f64::INFINITY, y1: f64::NEG_INFINITY, ..Default::default() }; let (mut px, mut py) = (0.0, 0.0);
        for c in s {
            let Some((b, g)) = self.glyph(fo, if c == 9 { 32 } else { c }, true) else { py -= a; continue }; let k = a / if b != 0.0 { b } else { a }; let fx = |x: f64, y: f64| ((px + x * k) * wf + (py + y * k) * t) * u;
            for p in &g.polys { r.polys.push(p.chunks_exact(2).flat_map(|v| { let (x, y) = (fx(v[0], v[1]), (py + v[1] * k) * u); if x < r.x0 { r.x0 = x; } if x > r.x1 { r.x1 = x; } if y < r.y0 { r.y0 = y; } if y > r.y1 { r.y1 = y; } [x, y] }).collect()); }
            for v in g.pen.chunks_exact(2) { r.mx = r.mx.max(fx(v[0], v[1])); } px += g.dx * k; py += g.dy * k;
        }
        if r.polys.is_empty() { r.x0 = 0.0; r.x1 = 0.0; r.y0 = 0.0; r.y1 = 0.0; } r.dy = py * u; r
    }
}
/// Dời dọc theo dòng để căn: 0 đỉnh (điểm bút đầu), 1 giữa khung nét, 2 đáy khung nét
pub fn along(y0: f64, y1: f64, a: u8) -> f64 { match a { 1 => -(y0 + y1) / 2.0, 2 => -y0, _ => 0.0 } }
/// Bước sang cột sau của MTEXT dọc: w bề rộng cột, h cỡ chữ của đối tượng, f giãn dòng, ex: giãn dòng cố định
pub fn pitch(w: f64, h: f64, f: f64, ex: bool) -> f64 { if ex { 2.0 * h * f } else { f * (w + (2.0 / 3.0) * h) } }

/// Đọc tệp phông → số phông, loại, above, below, modes, width, số hình, số khoảng mã, tên…
pub fn load(u: &[u8], out: &mut Vec<f64>, l: &mut Lib) {
    out.clear(); let Some(mut f) = Font::read(u) else { return }; f.fit(); let k = l.f.iter().position(|x| x.is_none()).unwrap_or(l.f.len());
    out.extend([k as f64, f.kind as f64, f.above, f.below, f.modes as f64, f.width, f.defs.len() as f64, f.ranges as f64]); out.extend(f.name.iter().map(|&c| c as f64)); if k == l.f.len() { l.f.push(Some(f)); } else { l.f[k] = Some(f); }
}
fn text(r: &mut Rd) -> Option<Vec<u32>> { Some(r.l(1)?.iter().map(|&c| c as u32).collect()) }
fn polys(out: &mut Vec<f64>, l: &[Vec<f64>]) { out.push(l.len() as f64); for p in l { out.push(p.len() as f64); out.extend(p); } }
pub fn run(inp: &[f64], out: &mut Vec<f64>, l: &mut Lib) { out.clear(); if go(inp, out, l).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>, l: &mut Lib) -> Option<()> {
    let mut r = Rd(inp, 0); let r = &mut r;
    match r.n()? as u8 {
        1 => { // phông, chữ → bề rộng, khoảng trống sau nét cuối, mép trái và phải của nét (đơn vị phông)
            let fo = Fo::rd(r)?; let s = text(r)?; let (g, w) = l.line(fo, s.iter().copied()); let sp = s.last() == Some(&32); let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY); for q in &g { for p in &q.g.polys { for v in p.chunks_exact(2) { let x = q.x + v[0] * q.k; if x < lo { lo = x; } if x > hi { hi = x; } } } } if hi < lo || sp { lo = 0.0; hi = w; } out.extend([w, Lib::trail(&g, w, sp), lo, hi]);
        }
        2 => { // phông, cao, rộng, nghiêng, góc xoay, điểm đặt, dọc, các dòng (x, y, chữ) → các nét theo toạ độ bản vẽ
            let fo = Fo::rd(r)?; let (h, wf, t, rot, px, py, v) = (r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()?, r.n()? != 0.0); let k = h / l.above(fo); let (co, si) = (cos(rot), sin(rot)); let n = r.n()? as usize; out.push(0.0); let mut m = 0.0;
            let mut put = |p: &[f64], f: &dyn Fn(f64, f64) -> (f64, f64)| { m += 1.0; out.push(p.len() as f64); for v in p.chunks_exact(2) { let (x, y) = f(v[0], v[1]); out.extend([px + co * x - si * y, py + si * x + co * y]); } };
            for _ in 0..n { let (x, y) = (r.n()?, r.n()?); let s = text(r)?; if v { for p in &l.vert(fo, s.into_iter(), h, wf, t).polys { put(p, &|a, b| (x + a, y + b)); } } else { for q in l.line(fo, s.into_iter()).0 { for p in &q.g.polys { put(p, &|a, b| { let ly = b * q.k * k; (x + (q.x + a * q.k) * k * wf + ly * t, y + ly) }); } } } } out[0] = m;
        }
        4 => { // chữ dọc: một dòng như TEXT (căn ngang của kiểu chữ thành căn dọc theo dòng), nhiều dòng: các cột từ trái sang → rộng, đỉnh, đáy, (x, y, khung nét)…
            let fo = Fo::rd(r)?; let (h, wf, t, ha, va, n) = (r.n()?, r.n()?, r.n()?, r.n()? as u8, r.n()? as u8, r.n()? as usize); let mut v = Vec::new(); for _ in 0..n { let s = text(r)?; v.push(l.vert(fo, s.into_iter(), h, wf, t)); } let mid = ha == 1 || ha == 4;
            let (mut top, mut bot, mut x0, mut x1) = (f64::NEG_INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY); out.extend([0.0; 3]);
            let mut put = |p: &Vert, x: f64, y: f64| { out.extend([x, y, p.x0, p.x1, p.y0, p.y1]); top = top.max(y + p.y1); bot = bot.min(y + p.y0); x0 = x0.min(x + p.x0); x1 = x1.max(x + p.x1); };
            if n < 2 { let p = v.first()?; put(p, 0.0, along(p.y0, p.y1, if mid { 1 } else if ha == 2 { 2 } else { 0 })); }
            else { let mut w = -(2.0 / 3.0) * h; for p in &v { w += pitch(p.mx, h, 1.0, false); } let mut x = if mid { -w / 2.0 } else if ha == 2 { -w } else { 0.0 }; for p in &v { put(p, x - p.x0, along(p.y0, p.y1, if va == 3 { 0 } else if va == 2 { 1 } else { 2 })); x += pitch(p.mx, h, 1.0, false); } }
            if !(top > bot) { top = 0.0; bot = -h; } out[0] = x1 - x0; out[1] = top; out[2] = bot;
        }
        5 => { let f = r.n()? as i32; let c = r.n()? as u32; let g = l.font(f)?.glyph(c, r.n()? != 0.0)?; out.extend([g.dx, g.dy]); polys(out, &g.polys); }
        6 => { let (k, f) = (r.n()? as usize, r.n()? as i32); if f >= 0 { l.f.get_mut(f as usize)?.as_mut()?.enc = k; } let t = r.l(2)?; if !t.is_empty() { l.tab.insert(k, t.chunks_exact(2).map(|v| (v[0] as u32, v[1] as u32)).collect()); } out.push(1.0); }
        7 => { let k = r.n()? as usize; if let Some(f) = l.f.get_mut(k) { *f = None; } out.push(1.0); }
        _ => return None,
    } Some(())
}
