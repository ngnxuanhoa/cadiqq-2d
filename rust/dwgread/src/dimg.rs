//! Hình khối *D của kích thước (AutoCAD dựng sẵn) → nét, cung, mũi tên, chữ gắn vào kích thước: dimBlockGeom của js/dxf.js cũ.
//!
//! `plan` chạy trước khi ghi băng: tính hình cho mọi DIMENSION; khối *D nào còn cần cho JS (kích thước để JS dựng, nội dung lạ) thì
//! ghi đủ, các khối *D khác ghi rỗng vì hình đã nằm trong kích thước. Đối tượng trong khối do `Builder::emit` dựng (chế độ `cap`).

use crate::ent::{m, norm, up_full, Builder, Cell, Sink};
use crate::Out;
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;
use std::rc::Rc;

type U16 = Vec<u16>;

/// Bản ghi của các khối và của mô hình (danh sách cuối cùng), chung cho DXF và DWG
pub trait Src<'a> {
    fn lists(&self) -> usize;
    fn len(&self, l: usize) -> usize;
    /// khoá (viết hoa), tên, gốc của khối
    fn block(&self, l: usize) -> Option<(U16, U16, (f64, f64))>;
    fn ty(&self, l: usize, i: usize) -> &'a str;
    /// các cặp mã; false: bản ghi có phần chỉ JS đọc được (đỉnh, thuộc tính, dữ liệu kèm)
    fn read(&self, l: usize, i: usize, g: &mut Vec<(i32, Cell<'a>)>) -> bool;
}
/// Đối tượng trong khối, do `emit` dựng
#[derive(Clone)]
pub struct Item<'a> { pub k: Shape, pub color: (u8, f64), pub q: [f64; 12], pub pts: Vec<[f64; 3]>, pub closed: bool, pub text: Vec<u16>, pub style: Option<Cell<'a>>, pub ha: i32, pub va: i32, pub wf: Option<f64> }
#[derive(Clone, Copy, PartialEq)]
pub enum Shape { Line, Circle, Arc, Pline, Solid, Text, Insert, Other }

type M = [f64; 6]; type P = (f64, f64); type Col = (u8, f64);
fn ap(t: &M, p: P) -> P { (t[0] * p.0 + t[2] * p.1 + t[4], t[1] * p.0 + t[3] * p.1 + t[5]) }
fn vec(t: &M, p: P) -> P { (t[0] * p.0 + t[2] * p.1, t[1] * p.0 + t[3] * p.1) }
fn mul(a: &M, b: &M) -> M { [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]] }
fn det(t: &M) -> f64 { t[0] * t[3] - t[1] * t[2] }
fn ang_t(t: &M, a: f64) -> f64 { let v = vec(t, (m::cos(a), m::sin(a))); m::atan2(v.1, v.0) }
fn or0(x: f64) -> f64 { if x == 0.0 || x.is_nan() { 0.0 } else { x } }

struct Arrow { dot: bool, p: [P; 3], r: f64, cl: Option<Col> }
struct Txt<'a> { p: P, rot: f64, s: Vec<u16>, h: f64, ha: i32, va: i32, wf: Option<f64>, style: Option<Cell<'a>>, cl: Option<Col> }
#[derive(Default)]
pub struct Geo<'a> { lines: Vec<[P; 2]>, lc: Option<Vec<Option<Col>>>, arcs: Vec<([f64; 5], Option<Col>)>, arrows: Vec<Arrow>, texts: Vec<Txt<'a>>, has: bool, lc1: bool, ins: Vec<U16>, s: f64 }

/// Hình dựng sẵn của mũi tên chuẩn có phần đặc (E.Arrows.filled): nét, tam giác, chấm
fn filled(name: &[u16]) -> Option<(Vec<[P; 2]>, Vec<[P; 3]>, Vec<f64>)> {
    let u = up_full(name); let u = match u.iter().rposition(|&c| c == b'|' as u16) { Some(k) => &u[k + 1..], None => &u[..] };
    let s = String::from_utf16(u).ok()?; let tail = vec![[(-0.5, 0.0), (-1.0, 0.0)]]; let aw = 0.075 * std::f64::consts::FRAC_1_SQRT_2; let t60 = 1.0 / 3f64.sqrt();
    Some(match s.as_str() {
        "_DOT" => (tail, vec![], vec![0.5]), "_DOTSMALL" => (vec![], vec![], vec![0.3125]),
        "_ARCHTICK" => (vec![], vec![[(-0.5 + aw, -0.5 - aw), (0.5 + aw, 0.5 - aw), (0.5 - aw, 0.5 + aw)], [(-0.5 + aw, -0.5 - aw), (0.5 - aw, 0.5 + aw), (-0.5 - aw, -0.5 + aw)]], vec![]),
        "_BOXFILLED" => (tail, vec![[(-0.5, 0.5), (0.5, 0.5), (0.5, -0.5)], [(-0.5, 0.5), (0.5, -0.5), (-0.5, -0.5)]], vec![]),
        "_DATUMFILLED" => (vec![], vec![[(0.0, t60), (-1.0, 0.0), (0.0, -t60)]], vec![]),
        _ => return None,
    })
}

/// Tra khối và nhớ các đối tượng đã dựng của khối mũi tên
struct Lib<'s, 'a, S: Src<'a>> { src: &'s S, at: HashMap<Vec<u16>, usize>, memo: HashMap<usize, Option<Rc<Vec<Item<'a>>>>>, buf: Vec<(i32, Cell<'a>)> }
impl<'a, S: Src<'a>> Lib<'_, 'a, S> {
    /// Đối tượng của khối l; None: có đối tượng Rust không dựng
    fn items(&mut self, b: &mut Builder<'a>, l: usize, keep: bool) -> Option<Rc<Vec<Item<'a>>>> {
        if let Some(r) = self.memo.get(&l) { return r.clone(); }
        let mut v = Vec::with_capacity(self.src.len(l)); let mut ok = true;
        for i in 0..self.src.len(l) { match self.one(b, l, i) { Some(x) => v.push(x), None => { ok = false; break; } } }
        let r = if ok { Some(Rc::new(v)) } else { None }; if keep { self.memo.insert(l, r.clone()); } r
    }
    fn one(&mut self, b: &mut Builder<'a>, l: usize, i: usize) -> Option<Item<'a>> {
        let mut g = std::mem::take(&mut self.buf); g.clear();
        let r = if self.src.read(l, i, &mut g) { b.capture(self.src.ty(l, i), &g) } else { None }; self.buf = g; r
    }
}

impl<'a> Geo<'a> {
    /// Duyệt các đối tượng của một khối đặt theo ma trận t. col: màu của kích thước, par: màu của khối chứa; None: để JS dựng
    fn walk<S: Src<'a>>(&mut self, lib: &mut Lib<'_, 'a, S>, b: &mut Builder<'a>, its: &[Item<'a>], t: &M, col: Col, par: Col, depth: usize) -> Option<()> {
        let d = det(t); let k = d.abs().sqrt(); let mir = d < 0.0;
        { let (a, c) = (m::hypot(t[0], t[1]), m::hypot(t[2], t[3])); if !(d != 0.0 && (a - c).abs() <= 1e-10 * (a + c) && (t[0] * t[2] + t[1] * t[3]).abs() <= 1e-10 * a * c) { return None; } } // phóng lệch: JS
        for e in its {
            let n0 = [self.lines.len(), self.arcs.len(), self.arrows.len(), self.texts.len()]; let cl = if e.color.0 == 1 { par } else { e.color }; let q = &e.q; let mut paint = true;
            match e.k {
                Shape::Other => {}
                Shape::Line => self.lines.push([ap(t, (q[0], q[1])), ap(t, (q[2], q[3]))]),
                Shape::Circle => { let c = ap(t, (q[0], q[1])); let r = q[2] * k; self.arcs.push(([c.0, c.1, r, 0.0, PI], None)); self.arcs.push(([c.0, c.1, r, PI, 0.0], None)); }
                Shape::Arc => { let (a1, a2) = (norm(ang_t(t, q[3])), norm(ang_t(t, q[4]))); let c = ap(t, (q[0], q[1])); let (a1, a2) = if mir { (a2, a1) } else { (a1, a2) }; self.arcs.push(([c.0, c.1, q[2] * k, a1, a2], None)); }
                Shape::Solid => {
                    let p: Vec<P> = (0..4).map(|i| ap(t, (q[i * 2], q[i * 2 + 1]))).collect(); let tri = |a: P, b: P, c: P| Arrow { dot: false, p: [a, b, c], r: 0.0, cl: None };
                    if (p[2].0 - p[3].0).abs() <= 1e-7 && (p[2].1 - p[3].1).abs() <= 1e-7 { self.arrows.push(tri(p[0], p[1], p[2])); } else { self.arrows.push(tri(p[0], p[1], p[3])); self.arrows.push(tri(p[0], p[3], p[2])); }
                }
                Shape::Pline => {
                    let p: Vec<[f64; 3]> = e.pts.iter().map(|p| { let z = ap(t, (p[0], p[1])); [z.0, z.1, if mir { -or0(p[2]) } else { or0(p[2]) }] }).collect(); let n = p.len();
                    for i in 0..if e.closed { n } else { n.saturating_sub(1) } {
                        let (a, z) = (p[i], p[(i + 1) % n]); if (a[0] - z[0]).abs() <= 1e-12 && (a[1] - z[1]).abs() <= 1e-12 { continue; }
                        if a[2].abs() > 1e-9 { self.arcs.push((bulge((a[0], a[1]), (z[0], z[1]), a[2]), None)); } else { self.lines.push([(a[0], a[1]), (z[0], z[1])]); }
                    }
                }
                Shape::Text => {
                    if mir { return None; } let r0 = or0(q[3]); let (x, y) = (vec(t, (m::cos(r0), m::sin(r0))), vec(t, (-m::sin(r0), m::cos(r0)))); let (lx, ly) = (m::hypot(x.0, x.1), m::hypot(y.0, y.1));
                    if (lx - ly).abs() > 1e-9 * (lx + ly) || (x.0 * y.0 + x.1 * y.1).abs() > 1e-9 * lx * ly { return None; }
                    let mut r = norm(ang_t(t, r0)); if r > PI * 2.0 - 1e-9 { r = 0.0; }
                    if !e.text.is_empty() { self.texts.push(Txt { p: ap(t, (q[0], q[1])), rot: or0(r), s: e.text.clone(), h: q[2] * k, ha: e.ha, va: e.va, wf: e.wf, style: e.style, cl: None }); }
                }
                Shape::Insert => {
                    let key = up_full(&e.text); let Some(&l) = lib.at.get(&key) else { continue }; // khối không có: bỏ
                    let xv = vec(t, (m::cos(or0(q[4])) * q[2], m::sin(or0(q[4])) * q[2])); let p = ap(t, (q[0], q[1])); let (mut rot, mut sx) = (norm(m::atan2(xv.1, xv.0)), m::hypot(xv.0, xv.1)); let sy = q[3] * k * if mir { -1.0 } else { 1.0 };
                    if q[2] < 0.0 { sx = -sx; rot = norm(rot + PI); }
                    let (_, name, base) = lib.src.block(l)?; if depth == 0 { self.ins.push(if name.is_empty() { e.text.clone() } else { name }); self.s = or0(sx.abs()); }
                    let f = filled(&e.text); paint = f.is_some(); let rot = or0(rot); let (cs, sn) = (m::cos(rot), m::sin(rot));
                    if let (0, Some((ls, ts, ds))) = (depth, f) {
                        let at = |z: P| (p.0 + cs * z.0 * sx - sn * z.1 * sy, p.1 + sn * z.0 * sx + cs * z.1 * sy);
                        for l in ls { self.lines.push([at(l[0]), at(l[1])]); } for z in ts { self.arrows.push(Arrow { dot: false, p: [at(z[0]), at(z[1]), at(z[2])], r: 0.0, cl: None }); }
                        for r in ds { self.arrows.push(Arrow { dot: true, p: [at((0.0, 0.0)); 3], r: r * sx.abs(), cl: None }); }
                    } else if depth <= 6 {
                        let i = mul(&[sx, 0.0, 0.0, sy, 0.0, 0.0], &[1.0, 0.0, 0.0, 1.0, -base.0, -base.1]); let i = mul(&[cs, sn, -sn, cs, 0.0, 0.0], &i); let i = mul(&[1.0, 0.0, 0.0, 1.0, p.0, p.1], &i);
                        let its = lib.items(b, l, true)?; self.walk(lib, b, &its, &i, col, cl, depth + 1)?;
                    }
                }
            }
            if paint && cl != col { // màu riêng của nét, mũi tên, chữ
                if self.lines.len() > n0[0] { if self.lc.is_none() { self.lc = Some(Vec::new()); self.lc1 = !self.has; } if let Some(lc) = &mut self.lc { lc.resize(self.lines.len(), None); lc[n0[0]..].fill(Some(cl)); } }
                for x in &mut self.arcs[n0[1]..] { x.1.get_or_insert(cl); } for x in &mut self.arrows[n0[2]..] { x.cl.get_or_insert(cl); } for x in &mut self.texts[n0[3]..] { x.cl.get_or_insert(cl); }
                self.has = true;
            }
        }
        Some(())
    }
    /// Thẻ 2, cờ (1 có màu riêng, 2 có màu nét, 4 màu nét có trước), nét, cung, mũi tên, chữ, tên và cỡ khối mũi tên
    pub fn write<K: Sink<'a>>(&self, k: &mut K) {
        let pt = |o: &mut Out, p: P| { o.f64(p.0); o.f64(p.1); }; let has = self.has;
        let col = |o: &mut Out, c: Option<Col>| match c { None => o.u8(0), Some((t, x)) => { o.u8(t + 1); if t > 1 { o.f64(x); } } };
        let o = k.out(); o.u8(2); o.u8(has as u8 | (self.lc.is_some() as u8) << 1 | (self.lc1 as u8) << 2);
        o.u32(self.lines.len() as u32); for l in &self.lines { pt(o, l[0]); pt(o, l[1]); }
        if let Some(lc) = &self.lc { for i in 0..self.lines.len() { col(o, lc.get(i).copied().flatten()); } }
        o.u32(self.arcs.len() as u32); for (a, c) in &self.arcs { for x in a { o.f64(*x); } if has { col(o, *c); } }
        o.u32(self.arrows.len() as u32); for a in &self.arrows { o.u8(a.dot as u8); if a.dot { pt(o, a.p[0]); o.f64(a.r); } else { for p in a.p { pt(o, p); } } if has { col(o, a.cl); } }
        o.u32(self.texts.len() as u32);
        for t in &self.texts {
            let o = k.out(); o.u8(t.wf.is_some() as u8 | (t.style.is_some() as u8) << 1); pt(o, t.p); o.f64(t.rot); o.f64(t.h); o.u32(t.ha as u32); o.u32(t.va as u32); if let Some(w) = t.wf { o.f64(w); }
            o.str16(&t.s); if let Some(s) = t.style { k.name(s); } if has { col(k.out(), t.cl); }
        }
        let o = k.out(); o.u32(self.ins.len() as u32); for n in &self.ins { o.str16(n); } o.f64(self.s);
    }
}
/// G.bulgeArc: tâm, bán kính, hai góc
fn bulge(a: P, z: P, b: f64) -> [f64; 5] {
    let s = m::hypot(z.0 - a.0, z.1 - a.1) / 2.0; let mid = ((a.0 + z.0) / 2.0, (a.1 + z.1) / 2.0); let v = (-(z.1 - a.1), z.0 - a.0); let l = m::hypot(v.0, v.1);
    let n = if l < 1e-9 { (0.0, 0.0) } else { (v.0 / l, v.1 / l) }; let off = s * (1.0 - b * b) / (2.0 * b); let c = (mid.0 + n.0 * off, mid.1 + n.1 * off); let r = s * (1.0 + b * b) / (2.0 * b.abs());
    let (a1, a2) = (m::atan2(a.1 - c.1, a.0 - c.0), m::atan2(z.1 - c.1, z.0 - c.0)); if b < 0.0 { [c.0, c.1, r, a2, a1] } else { [c.0, c.1, r, a1, a2] }
}

/// Tên khối hình *D (/^\*D\d/i)
fn is_d(k: &[u16]) -> bool { k.len() > 2 && k[0] == 42 && (k[1] | 32) == 100 && (48..58).contains(&k[2]) }
/// Kết quả của `plan`: hình của từng kích thước (danh sách, số thứ tự), khối *D phải ghi đủ cho JS
#[derive(Default)]
pub struct Plan<'a> { geo: HashMap<(usize, usize), Option<Geo<'a>>>, need: HashSet<Vec<u16>>, on: bool }
impl<'a> Plan<'a> {
    /// Khối này ghi rỗng được không
    pub fn skip(&self, key: &[u16]) -> bool { self.on && is_d(key) && !self.need.contains(key) }
    /// Hình của kích thước: ngoài None: để JS gắn; trong None: không có hình
    pub fn take(&mut self, at: (usize, usize)) -> Option<Option<Geo<'a>>> { self.geo.remove(&at) }
}
pub fn plan<'a, S: Src<'a>>(b: &mut Builder<'a>, src: &S) -> Plan<'a> {
    let mut p = Plan { on: true, ..Default::default() }; let n = src.lists();
    let mut lib = Lib { src, at: HashMap::new(), memo: HashMap::new(), buf: Vec::new() };
    for l in 0..n { if let Some((k, _, _)) = src.block(l) { lib.at.insert(k, l); } }
    let mut g = Vec::new();
    for l in 0..n { for i in 0..src.len(l) {
        let ty = src.ty(l, i); let dim = ty == "DIMENSION"; if !dim && ty != "INSERT" { continue; }
        g.clear(); let whole = src.read(l, i, &mut g); let name = g.iter().find(|x| x.0 == 2).map_or(Vec::new(), |x| up_full(&x.1.trim().units()));
        if !dim { if is_d(&name) { p.need.insert(name); } continue; }
        let Some(d) = (if whole { b.capture(ty, &g) } else { None }) else { p.need.insert(name); continue };
        let Some(&bl) = lib.at.get(&name) else { p.geo.insert((l, i), None); continue };
        let mut q = Geo::default(); let r = lib.items(b, bl, false).and_then(|its| q.walk(&mut lib, b, &its, &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0], d.color, d.color, 0));
        if r.is_none() { p.need.insert(name); } else { let e = q.lines.is_empty() && q.arcs.is_empty() && q.arrows.is_empty() && q.texts.is_empty(); p.geo.insert((l, i), if e { None } else { Some(q) }); }
    } }
    p
}
