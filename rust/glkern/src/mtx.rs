//! Chữ nhiều dòng (MTEXT): đọc chuỗi định dạng của AutoCAD, xếp chữ thành dòng, cột (quy tắc đo từ lệnh EXPLODE), viết ngang và viết dọc. Trước 1.6.159 ở js/mtext.js;
//! trùng từng bit với bản JS cũ (backup/js/text-js.js).
//!
//! Hai bước, vì phông nào có trên máy chỉ JavaScript biết: `parse` đọc chuỗi, trả tên các phông gặp trong chuỗi; `layout` nhận kết quả tìm phông rồi xếp.
//! Bề rộng chữ phông nét (SHX) tính ở shx.rs, phông hệ thống hỏi trình duyệt qua `js_tw`.
use crate::geo::*;
use crate::shx::{along, pitch, Fo, Lib, Vert};
use crate::spl::Rd;
use std::cell::RefCell;
use std::collections::HashMap;
use std::f64::consts::PI;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" { fn js_tw(p: *const u16, n: usize, font: i32, h: f64) -> f64; }
#[cfg(not(target_arch = "wasm32"))]
unsafe fn js_tw(_: *const u16, n: usize, _: i32, h: f64) -> f64 { n as f64 * h * 0.62 }

type S = Vec<u16>;
const INF: f64 = f64::INFINITY;
/// Định dạng của một mẩu. col: 0 không, 1 số màu, 2 màu thật (r | g << 8 | b << 16), 3 BYLAYER, 4 BYBLOCK. font: số thứ tự tên phông trong chuỗi (-1: phông của kiểu chữ)
#[derive(Clone, PartialEq)]
struct St { h: f64, col: (u8, f64), u: bool, o: bool, k: bool, wf: f64, ob: f64, tr: f64, al: f64, font: i32 }
#[derive(Clone, PartialEq)]
struct Pr { x: bool, i: f64, l: f64, r: f64, t: Vec<(u8, f64)>, q: u8, sp: (u8, f64), id: usize }
enum It { S(S, usize), Tab(usize), Fr(S, S, u16, usize) }
struct Para { p: Pr, it: Vec<It>, st: usize, cb: bool }
#[derive(Default)]
pub struct Doc { st: Vec<St>, p: Vec<Para>, fonts: Vec<S> }
/// Phông đã tìm: khoá để so, đậm, nghiêng, hệ số rộng, phông thật (không làm đậm, nghiêng giả), phông nét
#[derive(Clone, Copy)]
struct Fx { fk: f64, b: bool, i: bool, nw: f64, rl: bool, fo: Fo }

fn ws(c: u16) -> bool { matches!(c, 9..=13 | 32 | 0xa0 | 0x1680 | 0x2000..=0x200a | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff) }
fn trim(s: &[u16]) -> &[u16] { let a = s.iter().position(|&c| !ws(c)).unwrap_or(s.len()); let b = s.iter().rposition(|&c| !ws(c)).map_or(a, |i| i + 1); &s[a..b] }
fn dig(c: u16) -> bool { (48..58).contains(&c) }
fn ch(c: char) -> u16 { c as u16 }
/// parseFloat
fn num(s: &[u16]) -> f64 {
    let s = trim(s); let at = |i: usize| s.get(i).copied().unwrap_or(0); let mut i = (at(0) == 43 || at(0) == 45) as usize; let inf: S = "Infinity".encode_utf16().collect(); if s[i.min(s.len())..].starts_with(&inf) { return if at(0) == 45 { -INF } else { INF }; }
    let a = i; while dig(at(i)) { i += 1; } let mut n = i - a; if at(i) == 46 { let b = i + 1; let mut j = b; while dig(at(j)) { j += 1; } if n + j - b > 0 { n += j - b; i = j; } } if n == 0 { return f64::NAN; }
    if at(i) | 32 == 101 { let mut j = i + 1; if at(j) == 43 || at(j) == 45 { j += 1; } if dig(at(j)) { while dig(at(j)) { j += 1; } i = j; } } String::from_utf16_lossy(&s[..i]).parse().unwrap_or(f64::NAN)
}
fn swap(s: S, f: impl Fn(&[u16]) -> Option<(usize, Option<u16>)>) -> S { let mut o = Vec::with_capacity(s.len()); let mut i = 0; while i < s.len() { if let Some((n, r)) = f(&s[i..]) { o.extend(r); i += n; } else { o.push(s[i]); i += 1; } } o }
fn unesc(s: &[u16]) -> S {
    let hex = |c: u16| char::from_u32(c as u32).and_then(|c| c.to_digit(16)); let pc = ch('%');
    let mut s = swap(s.to_vec(), |t| if t.len() > 6 && t[0] == 92 && t[1] == ch('U') && t[2] == 43 { let mut v = 0; for &c in &t[3..7] { v = v * 16 + hex(c)?; } Some((7, Some(v as u16))) } else { None });
    if !s.windows(2).any(|w| w == [pc, pc]) { return s; }
    for (l, r) in [("cC", Some(0xd8)), ("dD", Some(0xb0)), ("pP", Some(0xb1)), ("%", Some(pc)), ("uUoO", None)] { s = swap(s, |t| if t.len() > 2 && t[0] == pc && t[1] == pc && l.encode_utf16().any(|c| c == t[2]) { Some((3, r)) } else { None }); } s
}
/// \p…; thuộc tính đoạn: i, l, r (thụt đầu dòng, trái, phải), t (cột dừng), q (căn), s (giãn dòng); x: theo cỡ chữ
fn para(v: &[u16], p0: &Pr) -> Pr {
    let mut p = p0.clone(); let mut m = 0u16; let tab = |s: &[u16]| { let c = s.first().copied().unwrap_or(0); let k = if c == 99 || c == 114 || c == 100 { c as u8 } else { b'l' }; let n = num(if (97..123).contains(&c) { &s[1..] } else { s }); (k, if n.is_nan() { 0.0 } else { n }) };
    for t in v.split(|&c| c == 44) {
        let mut t = trim(t); while t.first() == Some(&120) { p.x = true; t = &t[1..]; } if t.is_empty() { continue; }
        if m == 116 { let mut i = matches!(t[0], 99 | 114 | 100) as usize; if t.get(i) == Some(&45) { i += 1; } if t.get(i).is_some_and(|&c| dig(c) || c == 46) { p.t.push(tab(t)); continue; } }
        m = t[0]; let r = &t[1..]; let star = r == [42]; let n = if star { 0.0 } else { num(r) }; let c0 = r.first().copied().unwrap_or(0);
        match m { 105 | 108 | 114 => if n.is_finite() { match m { 105 => p.i = n, 108 => p.l = n, _ => p.r = n } }, 113 => p.q = if matches!(c0, 108 | 99 | 114 | 106 | 100) { c0 as u8 } else { 0 }, 116 => p.t = if c0 == 122 || c0 == 42 || r.is_empty() { vec![] } else { vec![tab(r)] },
            115 => if star { p.sp = (0, 0.0); } else if c0 == 101 || c0 == 109 { let n = num(&r[1..]); if n > 0.0 { p.sp = (c0 as u8, n); } }, _ => {} }
    } p
}
impl Doc {
    /// Chuỗi định dạng → các đoạn
    pub fn parse(src: &[u16], h: f64, wf: f64, ob: f64) -> Doc {
        let s = unesc(src); let at = |i: usize| s.get(i).copied().unwrap_or(0); let mut d = Doc::default(); let base = St { h, col: (0, 0.0), u: false, o: false, k: false, wf, ob, tr: 1.0, al: 0.0, font: -1 }; d.st.push(base);
        let mut st = 0usize; let mut np = 0; let mut pr = Pr { x: false, i: 0.0, l: 0.0, r: 0.0, t: vec![], q: 0, sp: (0, 0.0), id: 0 }; let mut stack = Vec::new(); let mut buf: S = Vec::new(); d.p.push(Para { p: pr.clone(), it: vec![], st: 0, cb: false });
        macro_rules! cur { () => { d.p.last_mut().unwrap() } } macro_rules! flush { () => { if !buf.is_empty() { let b = std::mem::take(&mut buf); cur!().it.push(It::S(b, st)); } } } macro_rules! open { () => { d.p.push(Para { p: pr.clone(), it: vec![], st, cb: false }) } } macro_rules! set { (|$z:ident| $e:expr) => {{ flush!(); let mut $z = d.st[st].clone(); $e; d.st.push($z); st = d.st.len() - 1; }} }
        let mut i = 0; while i < s.len() {
            let c = s[i]; i += 1;
            match c {
                123 => { flush!(); stack.push(st); continue; } 125 => { flush!(); if let Some(k) = stack.pop() { st = k; } continue; }
                9 => { flush!(); cur!().it.push(It::Tab(st)); continue; } 10 => { flush!(); open!(); continue; } 13 => continue,
                94 => match at(i) { 73 => { flush!(); cur!().it.push(It::Tab(st)); i += 1; continue; } 74 => { flush!(); open!(); i += 1; continue; } 77 => { i += 1; continue; } 32 => { buf.push(94); i += 1; continue; } _ => { buf.push(c); continue; } },
                92 => {} _ => { buf.push(c); continue; }
            }
            if i >= s.len() { break; } let k = s[i]; i += 1; let kc = char::from_u32(k as u32).unwrap_or(' ');
            match kc {
                'P' | 'N' => { flush!(); open!(); if kc == 'N' { cur!().cb = true; } continue; } '~' => { buf.push(0xa0); continue; }
                'L' => { set!(|z| z.u = true); continue; } 'l' => { set!(|z| z.u = false); continue; } 'O' => { set!(|z| z.o = true); continue; } 'o' => { set!(|z| z.o = false); continue; } 'K' => { set!(|z| z.k = true); continue; } 'k' => { set!(|z| z.k = false); continue; }
                'S' => { // phân số: tử, dấu ngăn (/ có gạch, # gạch chéo, ^ chồng không gạch), mẫu
                    let (mut a, mut b, mut sep): (S, Option<S>, u16) = (vec![], None, 0); let mut j = i; while j < s.len() && s[j] != 59 { let mut x = s[j]; if x == 92 && j + 1 < s.len() { j += 1; x = s[j]; } else if b.is_none() && (x == 47 || x == 35 || x == 94) { sep = x; b = Some(vec![]); j += 1; continue; } match &mut b { Some(b) => b.push(x), None => a.push(x) } j += 1; }
                    i = j + 1; flush!(); let b = b.unwrap_or_default(); cur!().it.push(It::Fr(trim(&a).to_vec(), trim(&b).to_vec(), sep, st)); continue;
                }
                'A' | 'C' | 'c' | 'F' | 'f' | 'H' | 'h' | 'Q' | 'q' | 'T' | 't' | 'W' | 'w' | 'p' => {
                    if kc == 'H' {
                        let e = s.len().min(i + 39); let mut j = i; while j < e && ws(s[j]) { j += 1; } let a = j; while j < e && (dig(s[j]) || s[j] == 46) { j += 1; }
                        if j > a { let n: f64 = String::from_utf16_lossy(&s[a..j]).parse().unwrap_or(f64::NAN); let x = j < e && s[j] | 32 == 120; if x { j += 1; } if n > 0.0 { while j < e && ws(s[j]) { j += 1; } if j < e && s[j] == 59 { j += 1; } set!(|z| z.h = if x { z.h * n } else { n }); i = j; continue; } }
                    }
                    let Some(j) = (i..s.len()).find(|&j| s[j] == 59) else { buf.push(k); continue }; let v = &s[i..j]; let n = num(v); i = j + 1; let rel = trim(v).last().is_some_and(|&c| c | 32 == 120);
                    match kc {
                        'A' => { let t = trim(v); set!(|z| z.al = if t == [49] { 1.0 } else if t == [50] { 2.0 } else { 0.0 }) }
                        'C' => if (0.0..=256.0).contains(&n) { set!(|z| z.col = if n == 256.0 { (3, 0.0) } else if n == 0.0 { (4, 0.0) } else { (1, n) }) },
                        'c' => if n >= 0.0 { let t = (n.trunc() % 4294967296.0) as u32 & 0xffffff; set!(|z| z.col = (2, if n.is_finite() { t as f64 } else { 0.0 })) },
                        'W' | 'w' => if n > 0.0 { set!(|z| z.wf = if rel { z.wf * n } else { n }) }, 'Q' | 'q' => if n.is_finite() { set!(|z| z.ob = n) }, 'T' | 't' => if n > 0.0 { set!(|z| z.tr = if rel { z.tr * n } else { n }) },
                        'F' | 'f' => { let f = d.fonts.iter().position(|x| x == v).unwrap_or_else(|| { d.fonts.push(v.to_vec()); d.fonts.len() - 1 }); set!(|z| z.font = f as i32) }
                        _ => { pr = para(v, &pr); np += 1; pr.id = np; if cur!().it.is_empty() && buf.is_empty() { cur!().p = pr.clone(); } }
                    } continue;
                }
                _ => {}
            }
            buf.push(k); // \\ \{ \} và ký tự thoát khác
        }
        flush!(); d
    }
    fn rich(&self, fx: &dyn Fn(i32) -> Fx) -> bool {
        let z = &self.st[0]; let same = |k: usize| { let a = &self.st[k]; let f = fx(a.font); k == 0 || a.h == z.h && a.col == z.col && !a.u && !a.o && !a.k && a.wf == z.wf && a.ob == z.ob && a.tr == 1.0 && a.al == 0.0 && (a.font < 0 || f.fk == 0.0 && !f.b && !f.i) };
        self.p.iter().any(|p| p.p.id != 0 && (p.p.q != 0 || p.p.i != 0.0 || p.p.l != 0.0 || p.p.r != 0.0 || p.p.sp.0 != 0) || p.it.iter().any(|t| match t { It::S(_, k) => !same(*k), _ => true }))
    }
    /// Toàn bộ kết quả đọc, cho bộ soạn chữ (js/mtedit.js)
    pub fn dump(&self, o: &mut Vec<f64>) {
        put_st(&self.st, o); o.push(self.p.len() as f64); for p in &self.p { let q = &p.p; o.extend([p.st as f64, p.cb as u8 as f64, q.id as f64, q.x as u8 as f64, q.i, q.l, q.r, q.q as f64, q.sp.0 as f64, q.sp.1, q.t.len() as f64]); for t in &q.t { o.extend([t.0 as f64, t.1]); }
            o.push(p.it.len() as f64); for t in &p.it { match t { It::S(s, k) => { o.extend([0.0, *k as f64]); put_s(s, o); } It::Tab(k) => o.extend([1.0, *k as f64]), It::Fr(a, b, c, k) => { o.extend([2.0, *k as f64, *c as f64]); put_s(a, o); put_s(b, o); } } } }
    }
    pub fn names(&self, o: &mut Vec<f64>) { o.push(self.fonts.len() as f64); for f in &self.fonts { put_s(f, o); } }
}
fn put_s(s: &[u16], o: &mut Vec<f64>) { o.push(s.len() as f64); o.extend(s.iter().map(|&c| c as f64)); }
fn put_st(l: &[St], o: &mut Vec<f64>) { o.push(l.len() as f64); for s in l { o.extend([s.h, s.col.0 as f64, s.col.1, s.u as u8 as f64, s.o as u8 as f64, s.k as u8 as f64, s.wf, s.ob, s.tr, s.al, s.font as f64]); } }
fn cps(s: &[u16]) -> impl Iterator<Item = u32> + '_ { char::decode_utf16(s.iter().copied()).map(|c| c.map_or_else(|e| e.unpaired_surrogate() as u32, |c| c as u32)) }
fn cjk(c: u16) -> bool { matches!(c, 0x2e80..=0x9fff | 0xac00..=0xd7af | 0xf900..=0xfaff | 0xff00..=0xffef) }
/// Tách thành khoảng trắng, từng chữ Hán / Kana / Hangul, từ
fn words(s: &[u16]) -> Vec<&[u16]> { let mut o = Vec::new(); let mut i = 0; while i < s.len() { let a = i; let sp = s[i] == 32; i += 1; if sp { while i < s.len() && s[i] == 32 { i += 1; } } else if !cjk(s[a]) { while i < s.len() && s[i] != 32 && !cjk(s[i]) { i += 1; } } o.push(&s[a..i]); } o }

struct Kit<'a> { d: &'a Doc, fx: Vec<Fx>, base: Fx, lib: &'a Lib, memo: RefCell<HashMap<(usize, S), f64>> }
impl Kit<'_> {
    fn f(&self, k: usize) -> Fx { self.fx.get(self.d.st[k].font as usize).copied().unwrap_or(self.base) }
    fn raw(&self, s: &[u16], k: usize) -> f64 { unsafe { js_tw(s.as_ptr(), s.len(), self.d.st[k].font, self.d.st[k].h) } }
    /// Bề rộng mẩu s theo định dạng k
    fn w(&self, s: &[u16], k: usize) -> f64 {
        let (t, f) = (&self.d.st[k], self.f(k)); let wf = t.wf * f.nw; if f.fo.f >= 0 { return self.lib.line(f.fo, cps(s)).1 * (t.h / self.lib.above(f.fo)) * wf * t.tr; }
        let key = (k, s.to_vec()); if let Some(v) = self.memo.borrow().get(&key) { return *v; } let v = self.raw(s, k) * if f.b && !f.rl { 1.05 } else { 1.0 } * wf * t.tr; self.memo.borrow_mut().insert(key, v); v
    }
    fn trail(&self, s: &[u16], k: usize) -> f64 { let (t, f) = (&self.d.st[k], self.f(k)); if f.fo.f < 0 { return 0.0; } let (g, w) = self.lib.line(f.fo, cps(s)); Lib::trail(&g, w, s.last() == Some(&32)) * (t.h / self.lib.above(f.fo)) * t.wf * f.nw }
    fn ink(&self, s: &[u16], k: usize) -> f64 { self.w(s, k) - self.trail(s, k) }
}
#[derive(Clone)]
enum Kd { S(S, bool), Fr { a: S, b: S, k: u16, wa: f64, wb: f64, xb: f64 }, Gap }
#[derive(Clone)]
struct Q { k: Kd, st: usize, x: f64, w: f64, gp: f64, h: f64 }
impl Q { fn s(&self) -> Option<&S> { if let Kd::S(s, _) = &self.k { Some(s) } else { None } } }
struct Ln { it: Vec<Q>, p: Pr, x0: f64, x1: f64, st: usize, at: (usize, usize), sp: usize, cb: bool, bx: f64, y: f64, f: f64, desc: f64, c: usize }
#[derive(Clone)]
struct Col { l: Vec<usize>, h: f64, dy: f64, bx: f64, ox: f64 }
/// Số liệu của đối tượng: cao, căn ngang, căn đứng, phông nét gốc?, khung rộng, cách giãn dòng (2: cố định), hệ số giãn, cao khung, nền che (cờ, hệ số), cột (kiểu, số, cao, rộng, khe, tự động, ngược, các chiều cao)
struct Par { h: f64, ha: u8, va: u8, fs: bool, w: f64, ls: f64, lsf: f64, rh: f64, bg: u32, bgs: f64, col: u8, cn: f64, ch: f64, cw: f64, cg: f64, ca: bool, cf: bool, chs: Vec<f64> }
#[derive(Default)]
struct Out { t: Vec<(f64, f64, usize, S)>, l: Vec<[f64; 5]> }

pub fn layout(r: &mut Rd, d: &Doc, lib: &Lib, out: &mut Vec<f64>) -> Option<()> {
    let b = |v: f64| v != 0.0; let vert = b(r.n()?);
    let a = Par { h: r.n()?, ha: r.n()? as u8, va: r.n()? as u8, fs: b(r.n()?), w: r.n()?, ls: r.n()?, lsf: r.n()?, rh: r.n()?, bg: r.n()? as u32, bgs: r.n()?, col: r.n()? as u8, cn: r.n()?, ch: r.n()?, cw: r.n()?, cg: r.n()?, ca: b(r.n()?), cf: b(r.n()?), chs: r.l(1)?.to_vec() };
    let base = Fx { fk: 0.0, b: false, i: false, nw: 1.0, rl: false, fo: Fo::rd(r)? }; let n = r.n()? as usize; let mut fx = Vec::new(); for _ in 0..n { fx.push(Fx { fk: r.n()?, b: b(r.n()?), i: b(r.n()?), nw: r.n()?, rl: b(r.n()?), fo: Fo::rd(r)? }); }
    let k = Kit { d, fx, base, lib, memo: RefCell::default() }; if vert { down(&a, &k, out) } else { across(&a, &k, out) } Some(())
}
fn across(a: &Par, k: &Kit, out: &mut Vec<f64>) {
    let (hh, col, bg) = (a.h, a.col != 0, a.bg != 0); let w = if col { a.cw } else { a.w }; let fx = |i: i32| k.fx.get(i as usize).copied().unwrap_or(k.base); let rich = k.d.rich(&fx); let tol = if a.fs { 1.0 } else { 1.02 } + 1e-6; let st = &k.d.st; let wd = w > 0.0;
    // từng đoạn → các dòng
    let mut lines: Vec<Ln> = Vec::new(); let mut wrapped = false;
    for (pi, pp) in k.d.p.iter().enumerate() {
        let (mut pos, mut w0) = (0usize, 0usize); let n0 = lines.len(); let p = &pp.p; let un = if p.x { hh } else { 1.0 }; let left = if wd { p.l * un } else { 0.0 }; let first = if wd { left + p.i * un } else { 0.0 }; let lim = if wd { (w - p.r * un).max(0.0) } else { INF };
        let mut stops: Vec<(u8, f64)> = p.t.iter().map(|t| (t.0, t.1 * un)).collect(); stops.sort_by(|a, b| cmp(a.1, b.1)); if p.i < 0.0 && left > 0.0 && !stops.iter().any(|t| (t.1 - left).abs() < 1e-9) { stops.push((b'l', left)); stops.sort_by(|a, b| cmp(a.1, b.1)); }
        let mut x = first; let mut pend: Option<(u8, f64, f64, usize)> = None; let mut word: Vec<Q> = Vec::new(); let mut ww = 0.0;
        let start = |lines: &mut Vec<Ln>, x: f64, w0: usize| lines.push(Ln { it: vec![], p: p.clone(), x0: x, x1: 0.0, st: pp.st, at: (pi, w0), sp: 0, cb: false, bx: 0.0, y: 0.0, f: 0.0, desc: 0.0, c: 0 }); start(&mut lines, x, w0);
        macro_rules! ln { () => { lines.last_mut().unwrap() } }
        macro_rules! settle { () => { if let Some((kd, tx, from, n)) = pend.take() { let d = x - from; let c = if kd == b'c' { d / 2.0 } else { d }; let sh = (tx - c).max(from) - from; for q in &mut ln!().it[n..] { q.x += sh; } x += sh; } } }
        macro_rules! place { () => { if !word.is_empty() { // đặt một từ (có thể gồm nhiều mẩu khác định dạng)
            let z = word.last().unwrap(); let tail = if z.gp != 0.0 { z.gp } else { z.s().map_or(0.0, |s| k.trail(s, z.st)) }; if wd && !ln!().it.is_empty() && x + ww - tail > lim * tol { settle!(); wrapped = true; x = left; start(&mut lines, x, w0); }
            for mut q in word.drain(..) {
                let l = lines.last_mut().unwrap(); let sp = std::mem::take(&mut l.sp);
                if let (Some(Q { k: Kd::S(s, _), st, x: ax, w: aw, .. }), Kd::S(t, _), None) = (l.it.last_mut(), &q.k, &pend) { if *st == q.st { s.extend(std::iter::repeat(32).take(sp)); s.extend(t); *aw = k.w(s, *st); x = *ax + *aw; continue; } }
                q.x = x; x += q.w; l.it.push(q);
            } ww = 0.0;
        } } }
        for t in &pp.it { match t {
            It::Tab(s) => {
                place!(); pos += 1; w0 = pos; settle!(); let t = stops.iter().find(|q| q.1 > x + 1e-6).copied().unwrap_or((b'l', ((x / (4.0 * hh) + 1e-6).floor() + 1.0) * 4.0 * hh));
                if t.0 == b'l' { x = t.1; ln!().sp = 0; ln!().it.push(Q { k: Kd::Gap, st: *s, x, w: 0.0, gp: 0.0, h: 0.0 }); } else { pend = Some((t.0, t.1, x, ln!().it.len())); ln!().sp = 0; }
            }
            It::Fr(fa, fb, c, s) => {
                if word.is_empty() { w0 = pos; } pos += 1; let (wa, wb) = (k.ink(fa, *s), k.ink(fb, *s)); let gp = if k.f(*s).fo.f >= 0 { 2.0 / 7.0 * st[*s].h * st[*s].wf } else { 0.0 }; let xb = if *c == 35 { wa + gp + if gp != 0.0 { 0.05 * st[*s].h } else { 0.0 } } else { 0.0 };
                let w = if *c == 35 { xb + wb } else { wa.max(wb) } + gp; word.push(Q { k: Kd::Fr { a: fa.clone(), b: fb.clone(), k: *c, wa, wb, xb }, st: *s, x: 0.0, w, gp, h: 0.0 }); ww += w;
            }
            It::S(s, sk) => for z in words(s) {
                if z[0] == 32 {
                    place!(); pos += z.len(); w0 = pos; let v = k.w(z, *sk); let l = ln!(); if l.it.last().is_some_and(|a| a.s().is_some() && a.st == *sk) { l.sp += z.len(); } else { l.sp = 0; l.it.push(Q { k: Kd::S(z.to_vec(), true), st: *sk, x, w: v, gp: 0.0, h: 0.0 }); } x += v; continue;
                }
                let big = z[0] >= 0x2e80; if big { place!(); } if word.is_empty() { w0 = pos; } if col { pos += cps(z).count(); } let v: S = z.iter().map(|&c| if c == 0xa0 { 32 } else { c }).collect();
                if let Some(Q { k: Kd::S(s, _), st, w, .. }) = word.last_mut().filter(|l| l.st == *sk) { ww -= *w; s.extend(v); *w = k.w(s, *st); ww += *w; } else { let w = k.w(&v, *sk); word.push(Q { k: Kd::S(v, false), st: *sk, x: 0.0, w, gp: 0.0, h: 0.0 }); ww += w; }
                if big { place!(); }
            },
        } }
        place!(); settle!(); if pp.cb { lines[n0].cb = true; }
    }
    while lines.len() > 1 && !lines.last().unwrap().it.iter().any(|q| match &q.k { Kd::Gap => false, Kd::S(_, sp) => !sp, _ => true }) { lines.pop(); }
    if !bg && !col && !rich && !wrapped && a.lsf == 1.0 && a.va == 3 && a.ha == 0 { return out.push(0.0); } // góc trên trái: bố cục chữ thường đã đúng
    // chiều cao từng dòng và chỗ đặt theo phương đứng
    let exact = a.ls == 2.0; let tall = if a.fs { 0.0 } else { 0.0164 * hh }; let most = if !col { 1.0 } else if a.col == 2 && a.ca { INF } else { a.cn.max(1.0).max(if a.col == 2 { a.chs.len() as f64 } else { 0.0 }) };
    let high = |i: usize| if !col { 0.0 } else if a.col == 2 && !a.ca { a.chs.get(i).copied().unwrap_or(0.0) } else if a.ch > 0.0 { a.ch } else { a.rh }; let new = |i: usize| Col { l: vec![], h: high(i), dy: 0.0, bx: 0.0, ox: 0.0 }; let mut cols = vec![new(0)];
    let (mut y, mut prev, mut li): (f64, Option<(f64, f64)>, usize) = (0.0, None, 0);
    while li < lines.len() {
        let l = &mut lines[li]; if l.cb && !cols.last().unwrap().l.is_empty() && (cols.len() as f64) < most { cols.push(new(cols.len())); prev = None; }
        let mut ht = f64::NEG_INFINITY; for q in &l.it { if q.s().is_some() { ht = ht.max(st[q.st].h); } } if ht == f64::NEG_INFINITY { ht = if l.it.is_empty() { st[l.st].h } else { 0.0 }; } let mut bx = ht;
        for q in &mut l.it { if let Kd::Fr { a, b, k, .. } = &q.k { let h = st[q.st].h; q.h = if *k == 35 { 2.0 * h } else { (if a.is_empty() { 0.0 } else { h }) + (if b.is_empty() { 0.0 } else { h }) + h / 3.0 }; bx = bx.max(q.h); } }
        let ov = l.it.iter().filter(|q| st[q.st].o).fold(0.0f64, |m, q| m.max(st[q.st].h)); let over = 0.2 * ov; let sp = l.p.sp; let f = if sp.0 == b'm' { sp.1 } else { a.lsf }; let ex = if sp.0 != 0 { sp.0 == b'e' } else { exact }; l.bx = bx;
        match prev { None => y = if ex { -(if sp.0 != 0 { sp.1 } else { hh * f }).min(hh) } else { -(bx + over) }, Some((desc, pf)) => y -= if ex { if sp.0 != 0 { 5.0 / 3.0 * sp.1 } else { 5.0 / 3.0 * f * hh } } else { bx + over + desc + hh * pf / 3.0 } }
        l.desc = (4.0 / 3.0 * f * ht).max(if bx > ht + 1e-9 { bx } else { 0.0 }) - bx; let cu = cols.last().unwrap().h;
        if prev.is_some() && cu > 0.0 && (cols.len() as f64) < most && -y + tall > cu + 1e-9 * hh { cols.push(new(cols.len())); prev = None; continue; } // hết chiều cao cột: sang cột sau
        l.y = y; l.f = f; l.c = cols.len() - 1; prev = Some((l.desc, f)); cols.last_mut().unwrap().l.push(li); li += 1;
    }
    if a.col == 1 { while (cols.len() as f64) < a.cn { cols.push(new(cols.len())); } } // cột tĩnh: giữ đủ số cột
    for c in &mut cols {
        let last = c.l.last().map(|&i| &lines[i]); let low = last.is_some_and(|l| l.it.iter().any(|q| q.s().is_some_and(|s| s.iter().any(|&c| "gjpqy()[]{}|".encode_utf16().any(|z| z == c))))); let lh = last.map_or(0.0, |l| st[l.st].h); let dr = if low { lh / 3.0 } else { 0.0 }; let tot = last.map_or(0.0, |l| -l.y + dr);
        c.dy = match a.va { 3 => 0.0, 2 => tot / 2.0, _ => tot }; c.bx = (if c.h != 0.0 { c.h } else if col { 0.0 } else { a.rh }).max(last.map_or(0.0, |l| -l.y + if a.fs { dr } else if low { 0.315 * lh } else { 0.033 * lh }));
    }
    // căn ngang
    for l in &mut lines { l.x1 = match l.it.iter().rev().find(|q| !matches!(q.k, Kd::S(_, true))) { Some(q) => q.x + q.w - if q.gp != 0.0 { q.gp } else { q.s().map_or(0.0, |s| k.trail(s, q.st)) }, None => l.x0 }; }
    let bw = if wd { w } else { lines.iter().fold(0.0, |m, l| l.x1.max(m)) }; let tw = if col { if a.w > 0.0 { a.w } else { w } } else { bw }; let o0 = match a.ha { 1 => -tw / 2.0, 2 => -tw, _ => 0.0 }; let n = cols.len(); for (i, c) in cols.iter_mut().enumerate() { c.ox = o0 + if col { (if a.cf { n - 1 - i } else { i }) as f64 * (w + a.cg) } else { 0.0 }; } // cột chạy ngược: cột đầu ở bên phải
    let mut o = Out::default(); let (mut qx0, mut qx1, mut top, mut bot) = (INF, -INF, -INF, INF);
    let put = |o: &mut Out, s: &[u16], x: f64, y: f64, t: usize| { if trim(s).is_empty() { return; } if (st[t].tr - 1.0).abs() < 1e-9 { o.t.push((x, y, t, s.to_vec())); return; } let mut c = 0.0; for g in cps(s) { let mut b = [0; 2]; let g: &[u16] = match char::from_u32(g) { Some(g) => g.encode_utf16(&mut b), None => { b[0] = g as u16; &b[..1] } }; if g != [32] { o.t.push((x + c, y, t, g.to_vec())); } c += k.w(g, t); } };
    for l in &lines {
        let al = if l.p.q != 0 { l.p.q } else { match a.ha { 1 => b'c', 2 => b'r', _ => b'l' } }; let un = if l.p.x { hh } else { 1.0 }; let hi = if wd { w - l.p.r * un } else { bw }; let d = match al { b'c' => (hi - l.x0 - (l.x1 - l.x0)) / 2.0, b'r' => hi - l.x1, _ => 0.0 }; let c = &cols[l.c]; let (xx, yy0) = (c.ox + d, l.y + c.dy);
        if l.x1 > l.x0 { qx0 = qx0.min(xx + l.x0); qx1 = qx1.max(xx + l.x1); }
        for (i, q) in l.it.iter().enumerate() {
            if let Kd::Gap = q.k { continue; } let t = &st[q.st]; let h = t.h; let qh = if let Kd::Fr { .. } = q.k { q.h } else { h }; let yy = yy0 + if t.al == 1.0 { (l.bx - qh) / 2.0 } else if t.al == 2.0 { l.bx - qh } else { 0.0 }; let x = xx + q.x; let mut tp = yy + h; let sg = q.st as f64;
            match &q.k {
                Kd::S(s, _) => put(&mut o, s, x, yy, q.st), Kd::Gap => {}
                Kd::Fr { a, b, k: 35, wa, xb, .. } => { put(&mut o, a, x, yy + h, q.st); put(&mut o, b, x + xb, yy, q.st); let g = 55.0 * PI / 180.0; let (c, s, cx) = (cos(g) * h, sin(g) * h, x + wa + 0.6 * q.gp); o.l.push([cx - c, yy + h - s, cx + c, yy + h + s, sg]); tp = yy + 2.0 * h; }
                Kd::Fr { a, b, k: c, wa, wb, .. } => { let w = q.w - q.gp; let mid = *c == 47; let ya = yy + (if b.is_empty() { 0.0 } else { h }) + h / 3.0; put(&mut o, a, x + if mid { (w - wa) / 2.0 } else { 0.0 }, ya, q.st); put(&mut o, b, x + if mid { (w - wb) / 2.0 } else { 0.0 }, yy, q.st); if mid { o.l.push([x, yy + 7.0 / 6.0 * h, x + w, yy + 7.0 / 6.0 * h, sg]); } tp = ya + h; }
            }
            let e1 = if i + 1 == l.it.len() { l.x1 + xx } else { x + q.w }; if t.u { o.l.push([x, yy - 0.2 * h, e1, yy - 0.2 * h, sg]); } if t.o { o.l.push([x, tp + 0.2 * h, e1, tp + 0.2 * h, sg]); } if t.k { o.l.push([x, yy + h / 2.0, e1, yy + h / 2.0, sg]); }
        }
    }
    if !(qx1 > qx0) { qx0 = o0; qx1 = o0 + 0.2 * hh; } let mut full = 0.0f64;
    for c in &cols { if let Some(&i) = c.l.last() { let l = &lines[i]; top = top.max(c.dy); bot = bot.min(l.y + c.dy - 0.25 * st[l.st].h); full = full.max(-l.y + l.desc); } }
    let mut bgs: Vec<[f64; 4]> = vec![]; if bg { // nền che: khung chữ của từng cột nới ra mỗi bên (hệ số - 1) x cỡ chữ
        let g = ((if a.bgs > 0.0 { a.bgs } else { 1.5 }) - 1.0).max(0.0) * hh; let bwd = if wd { w } else { bw };
        for c in &cols { let t = match a.va { 3 => 0.0, 2 => c.bx / 2.0, _ => c.bx }; let x1 = c.l.iter().fold(c.ox + bwd, |m, &i| m.max(c.ox + lines[i].x1)); bgs.push([c.ox - g, t - c.bx - g, x1 + g, t + g]); } for b in &bgs { qx0 = qx0.min(b[0]); bot = bot.min(b[1]); qx1 = qx1.max(b[2]); top = top.max(b[3]); }
    }
    out.extend([1.0, qx0, qx1, top, bot, full, lines.len() as f64, n as f64]); put_st(st, out); tail(&o, &bgs, a.bg & 16 != 0, out); if col { out.push(n as f64); for c in &cols { let t = c.l.first().map(|&i| lines[i].at); out.extend([c.ox, t.map_or(-1.0, |t| t.0 as f64), t.map_or(0.0, |t| t.1 as f64)]); } } else { out.push(0.0); } // chỗ bắt đầu từng cột trong chuỗi
}
fn tail(o: &Out, bg: &[[f64; 4]], fr: bool, out: &mut Vec<f64>) {
    out.push(o.t.len() as f64); for (x, y, t, s) in &o.t { out.extend([*x, *y, *t as f64]); put_s(s, out); } out.push(o.l.len() as f64); for l in &o.l { out.extend(l); }
    out.push(bg.len() as f64); for b in bg { out.extend(b); } let f = if fr && !bg.is_empty() { outline(bg) } else { vec![] }; out.push(f.len() as f64); for s in &f { out.extend(s); }
}
/// Viết dọc: mẩu chữ (phông hệ thống nằm ngang, chiếm một dòng cao) hoặc phân số (tử trên, mẫu dưới, chiếm hai bước)
#[derive(Clone)]
struct V { s: S, st: usize, p: Vert, flat: bool, fr: Option<(S, u16, Box<V>, Box<V>, f64)>, y: f64, ink: bool, gap: bool }
fn down(a: &Par, k: &Kit, out: &mut Vec<f64>) {
    let (hh, st) = (a.h, &k.d.st); let w = if a.w > 0.0 { a.w * (1.0 + 1e-6) } else { INF };
    let path = |s: &[u16], t: usize| { let (z, f) = (&st[t], k.f(t)); let wf = z.wf * f.nw; let ob = z.ob + if f.i && !f.rl { 12.0 } else { 0.0 }; let (p, flat) = if f.fo.f >= 0 { (k.lib.vert(f.fo, cps(s), z.h, wf, tan(ob * PI / 180.0)), false) } else { let w = k.raw(s, t) * wf; (Vert { x1: w, y0: -z.h, mx: w, dy: if trim(s).is_empty() { 0.0 } else { -z.h }, ..Default::default() }, true) }; V { s: s.to_vec(), st: t, p, flat, fr: None, y: 0.0, ink: false, gap: false } };
    let mut cols: Vec<(Vec<V>, f64, &Pr)> = Vec::new();
    for pp in &k.d.p {
        cols.push((vec![], 0.0, &pp.p)); let mut word: Vec<V> = vec![]; let mut ww = 0.0;
        macro_rules! add { ($q:expr) => {{ let mut q: V = $q; let c = cols.last_mut().unwrap(); match c.0.last_mut() { Some(l) if !l.gap && l.fr.is_none() && q.fr.is_none() && l.st == q.st && !l.flat => { l.s.extend(&q.s); l.p = path(&l.s, l.st).p; c.1 = l.y + l.p.dy; } _ => { q.y = c.1; c.1 += q.p.dy; c.0.push(q); } } }} }
        macro_rules! flush { () => { if let Some(l) = word.last() { let c = cols.last().unwrap(); if c.0.iter().any(|q| q.ink) && -(c.1 + ww - l.p.dy + l.p.y0) > w { cols.push((vec![], 0.0, &pp.p)); } for q in word.drain(..) { add!(q); } ww = 0.0; } } }
        macro_rules! push { ($q:expr) => {{ let mut q: V = $q; q.ink = true; ww += q.p.dy; word.push(q); }} }
        for t in &pp.it { match t {
            It::Tab(s) => { flush!(); let c = cols.last_mut().unwrap(); c.1 = -((-c.1 / (4.0 * hh) + 1e-6).floor() + 1.0) * 4.0 * hh; c.0.push(V { s: vec![], st: *s, p: Vert::default(), flat: false, fr: None, y: c.1, ink: false, gap: true }); }
            It::Fr(x, y, c, s) => { let sp = [32u16]; let (p, q) = (path(if x.is_empty() { &sp } else { x }, *s), path(if y.is_empty() { &sp } else { y }, *s)); let h = st[*s].h; let has = !y.is_empty(); let y2 = p.p.y0 - if has { h / 3.0 } else { 0.0 };
                let v = Vert { x1: (p.p.x1 - p.p.x0).max(q.p.x1 - q.p.x0), y0: if has { y2 + q.p.y0 } else { p.p.y0 }, y1: p.p.y1, mx: p.p.mx.max(q.p.mx), dy: p.p.dy + if has { q.p.dy } else { 0.0 }, ..Default::default() }; push!(V { s: x.clone(), st: *s, p: v, flat: false, fr: Some((y.clone(), *c, Box::new(p), Box::new(q), y2)), y: 0.0, ink: false, gap: false }); }
            It::S(s, sk) => for z in words(s) { if z[0] == 32 { flush!(); add!(path(z, *sk)); continue; } let big = z[0] >= 0x2e80; if big { flush!(); } let v: S = z.iter().map(|&c| if c == 0xa0 { 32 } else { c }).collect(); push!(path(&v, *sk)); if big { flush!(); } },
        } }
        flush!();
    }
    while cols.len() > 1 && !cols.last().unwrap().0.iter().any(|q| q.ink || !trim(&q.s).is_empty()) { cols.pop(); }
    let mut x = 0.0; let mut cx = Vec::new(); for c in &cols { let sp = c.2.sp; let ex = if sp.0 != 0 { sp.0 == b'e' } else { a.ls == 2.0 }; cx.push(x); let w = c.0.iter().fold(0.0f64, |m, q| m.max(q.p.mx)); x += if ex && sp.0 != 0 { (10.0 / 6.0) * sp.1 } else { pitch(w, hh, if sp.0 != 0 { sp.1 } else { a.lsf }, ex) }; }
    let tw = x - (2.0 / 3.0) * hh; let o0 = match a.ha { 1 | 4 => -tw / 2.0, 2 => -tw, _ => 0.0 }; let mut o = Out::default(); let (mut qx0, mut qx1, mut top, mut bot) = (INF, -INF, -INF, INF);
    for (c, x) in cols.iter().zip(&cx) {
        let l: Vec<&V> = c.0.iter().filter(|q| q.fr.is_some() || !trim(&q.s).is_empty()).collect(); if l.is_empty() { continue; } let (y0, y1) = l.iter().fold((INF, -INF), |b, q| (b.0.min(q.y + q.p.y0), b.1.max(q.y + q.p.y1))); let dy = along(y0, y1, match a.va { 3 => 0, 2 => 1, _ => 2 }); let cx = o0 + x; top = top.max(y1 + dy); bot = bot.min(y0 + dy);
        for q in l {
            let y = q.y + dy; let w = q.p.x1 - q.p.x0; qx0 = qx0.min(cx); qx1 = qx1.max(cx + w); let h = st[q.st].h; let mut put = |s: &S, p: &V, px: f64, y: f64| if !trim(s).is_empty() { o.t.push((px - p.p.x0, y - if p.flat { h } else { 0.0 }, q.st, s.clone())); };
            match &q.fr { None => put(&q.s, q, cx, y), Some((b, kd, pa, pb, y2)) => { put(&q.s, pa, cx + (w - pa.p.x1 + pa.p.x0) / 2.0, y); put(b, pb, cx + (w - pb.p.x1 + pb.p.x0) / 2.0, y + y2); if !b.is_empty() && *kd != 94 { let z = y + pa.p.y0 - h / 6.0; o.l.push([cx, z, cx + w, z, q.st as f64]); } } }
        }
    }
    if !(top > bot) { top = 0.0; bot = -hh; } if !(qx1 > qx0) { if o.t.is_empty() { qx0 = o0; } qx1 = qx0 + 0.2 * hh; } let mut bgs = vec![]; if a.bg != 0 { let g = ((if a.bgs > 0.0 { a.bgs } else { 1.5 }) - 1.0).max(0.0) * hh; qx0 -= g; qx1 += g; top += g; bot -= g; bgs.push([qx0, bot, qx1, top]); }
    out.extend([1.0, qx0, qx1, top, bot, 0.0, cols.len() as f64, 1.0]); put_st(st, out); tail(&o, &bgs, a.bg & 16 != 0, out); out.push(0.0);
}
/// Đường viền chung của các khung cột (cột chạm hoặc chồng nhau thì nhập làm một)
fn outline(b: &[[f64; 4]]) -> Vec<[f64; 4]> {
    let mut xs: Vec<f64> = b.iter().flat_map(|b| [b[0], b[2]]).collect(); xs.sort_by(|a, b| cmp(*a, *b)); xs.dedup(); let eps = 1e-6 * (xs[xs.len() - 1] - xs[0]).max(1e-9); let x: Vec<f64> = xs.iter().enumerate().filter(|(i, x)| *i == 0 || *x - xs[i - 1] > eps).map(|(_, x)| *x).collect(); let mut s = vec![]; let mut p: Option<(f64, f64)> = None;
    for i in 0..x.len() {
        let c = if i + 1 < x.len() { let m = (x[i] + x[i + 1]) / 2.0; let l: Vec<_> = b.iter().filter(|b| b[0] < m && m < b[2]).collect(); if l.is_empty() { None } else { Some((l.iter().fold(INF, |a, b| a.min(b[1])), l.iter().fold(-INF, |a, b| a.max(b[3])))) } } else { None }; let v = x[i];
        match (p, c) { (Some(p), Some(c)) => { if p.0 != c.0 { s.push([v, p.0, v, c.0]); } if p.1 != c.1 { s.push([v, p.1, v, c.1]); } } (Some(q), None) | (None, Some(q)) => s.push([v, q.0, v, q.1]), _ => {} }
        if let Some(c) = c { s.push([v, c.0, x[i + 1], c.0]); s.push([v, c.1, x[i + 1], c.1]); } p = c;
    } s
}
