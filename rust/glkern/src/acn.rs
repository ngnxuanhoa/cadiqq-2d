//! Mạng ràng buộc của AutoCAD (ACDBASSOC2DCONSTRAINTGROUP) ↔ ràng buộc của bản vẽ: js/constraint.js gói hình và các phần thành số, ở đây dựng hoặc đọc các nút.
//! Phần của đối tượng: chữ cái + số (-1: không có): a b đầu, m giữa, o tâm, i điểm chèn, c đường cong, p q trục elip, v s k đỉnh, cạnh, đỉnh điều khiển thứ n, e / E đầu / cuối của cạnh n.
use crate::alo::{ang, polar, Ell};
use crate::geo::*;
use crate::imp::sweep;
use crate::spl::{Rd, Sp};
use std::collections::HashMap;

// lớp nút: cùng thứ tự với NC trong js/constraint.js
const CO: u8 = 0; const PC: u8 = 1; const HOR: u8 = 7; const VER: u8 = 8; const TAN: u8 = 9; const EQL: u8 = 11; const EQR: u8 = 12; const CEN: u8 = 13; const MID: u8 = 14; const EQC: u8 = 15; const G2: u8 = 16; const DIST: u8 = 17; const RAD: u8 = 18; const ANG: u8 = 19; const HELP: u8 = 20;
const IMPL: u8 = 21; const POINT: u8 = 22; const LINE: u8 = 23; const DATUM: u8 = 24; const BLINE: u8 = 25; const CIRC: u8 = 26; const ARC: u8 = 27; const ELL: u8 = 28; const BELL: u8 = 29; const SPL: u8 = 30; const RIGID: u8 = 31; const OTHER: u8 = 32;
fn constrained(c: u8) -> bool { c >= IMPL && c != OTHER }
// loại ràng buộc: cùng thứ tự với KN trong js/constraint.js (0..=10 trùng lớp nút)
const K_EQ: u8 = 11; const K_SMO: u8 = 12; const K_DA: u8 = 13; const K_DH: u8 = 14; const K_DV: u8 = 15; const K_DR: u8 = 16; const K_DD: u8 = 17; const K_AN: u8 = 18;
const HPI: f64 = std::f64::consts::PI / 2.0; const PI: f64 = std::f64::consts::PI;

type Part = (u8, i32);
fn is_part(s: Part) -> bool { match s.0 { b'a' | b'b' | b'o' | b'i' => s.1 < 0, b'm' => true, b'v' | b'k' | b'e' | b'E' => s.1 >= 0, _ => false } }
fn mul(a: P, s: f64) -> P { p(a.x * s, a.y * s) }
fn add(a: P, b: P) -> P { p(a.x + b.x, a.y + b.y) }
fn perp(a: P) -> P { p(-a.y, a.x) }
fn len(a: P) -> f64 { hypot(a.x, a.y) }
fn norm(a: P) -> P { let l = len(a); if l < 1e-9 { p(0.0, 0.0) } else { p(a.x / l, a.y / l) } }
fn or1(x: f64) -> f64 { if x == 0.0 || x.is_nan() { 1.0 } else { x } }

enum Ge { L(P, P), C(P, f64), A(P, f64, f64, f64), Pl(Vec<(P, f64)>, bool), E(Ell), S(usize, Vec<f64>, Vec<P>, Vec<f64>), T(P, P), I(P), No }
/// Đối tượng (ngoài bản vẽ, hoặc trong tham chiếu khối): tham chiếu chứa nó, loại gốc khi khối phóng lệch (1 tròn, 2 cung)
struct Ob { g: usize, nest: bool, rd: u8, e: Ge }
fn e_arc(e: &Ell) -> bool { e.sweep() < TAU - 1e-9 }
fn clamp(d: usize, k: &[f64], c: &[P]) -> bool { let n = c.len(); n > d && k.len() == n + d + 1 && dist(c[0], c[n - 1]) >= 1e-9 && (1..=d).all(|i| (k[i] - k[0]).abs() <= 1e-9 && (k[n + d - i] - k[n + d]).abs() <= 1e-9) }
impl Ob {
    fn read(r: &mut Rd) -> Option<Ob> {
        let (g, nest, rd) = (r.n()? as usize, r.n()? != 0.0, r.n()? as u8);
        let e = match r.n()? as i32 {
            0 => Ge::L(r.p()?, r.p()?), 1 => Ge::C(r.p()?, r.n()?), 2 => Ge::A(r.p()?, r.n()?, r.n()?, r.n()?),
            3 => { let c = r.n()? != 0.0; Ge::Pl(r.l(3)?.chunks_exact(3).map(|q| (p(q[0], q[1]), q[2])).collect(), c) }
            4 => Ge::E(Ell { c: r.p()?, maj: r.p()?, ratio: r.n()?, t1: r.n()?, t2: r.n()? }),
            5 => { r.p()?; Ge::S(r.n()? as usize, r.l(1)?.to_vec(), r.pts()?, r.l(1)?.to_vec()) }
            6 => Ge::T(r.p()?, r.p()?), 7 => Ge::I(r.p()?), _ => Ge::No,
        };
        Some(Ob { g, nest, rd, e })
    }
    fn straight(&self, i: usize) -> bool { if let Ge::Pl(v, c) = &self.e { i < (if *c { v.len() } else { v.len().saturating_sub(1) }) && v[i].1 == 0.0 } else { false } }
    /// Hai đầu của cạnh, trục
    fn seg(&self, s: Part) -> Option<(P, P)> { Some(match &self.e { Ge::L(a, b) | Ge::T(a, b) => (*a, *b), Ge::E(e) => { let v = if s.0 == b'q' { mul(perp(e.maj), e.ratio) } else { e.maj }; (sub(e.c, v), add(e.c, v)) } Ge::Pl(v, _) => { let i = s.1 as usize; (v.get(i)?.0, v[(i + 1) % v.len()].0) } _ => return None }) }
    fn pos(&self, s: Part) -> Option<P> {
        Some(match (&self.e, s.0) {
            (Ge::S(_, _, c, _), b'k') => *c.get(s.1 as usize)?, (Ge::S(d, k, c, _), b'a' | b'b') if clamp(*d, k, c) => if s.0 == b'a' { c[0] } else { c[c.len() - 1] },
            (Ge::Pl(v, _), b'e' | b'v') => v.get(s.1 as usize)?.0, (Ge::Pl(v, _), b'E') => v[(s.1 as usize + 1) % v.len()].0, (Ge::Pl(v, _), b'm') if s.1 >= 0 && self.straight(s.1 as usize) => { let (a, b) = (v[s.1 as usize].0, v[(s.1 as usize + 1) % v.len()].0); p((a.x + b.x) / 2.0, (a.y + b.y) / 2.0) }
            (Ge::L(a, _), b'a') => *a, (Ge::L(_, b), b'b') => *b, (Ge::L(a, b), b'm') => p((a.x + b.x) / 2.0, (a.y + b.y) / 2.0),
            (Ge::C(c, _) | Ge::A(c, ..) | Ge::E(Ell { c, .. }), b'o') => *c, (Ge::A(c, r, a, _), b'a') => polar(*c, *a, *r), (Ge::A(c, r, _, b), b'b') => polar(*c, *b, *r),
            (Ge::E(e), b'a') if e_arc(e) => e.at(e.t1), (Ge::E(e), b'b') if e_arc(e) => e.at(e.t2), (Ge::T(a, _) | Ge::I(a), b'i') => *a, _ => return None,
        })
    }
    fn is_line(&self, s: Part) -> bool { !is_part(s) && match self.e { Ge::L(..) | Ge::T(..) => s.0 == b'c', Ge::Pl(..) => s.0 == b's', Ge::E(_) => s.0 != b'c', _ => false } }
}

#[derive(Clone, Copy)]
enum Val { N(f64), Id(usize), V(usize), D(usize) }
struct Node { cl: u8, st: f64, dep: f64, con: Vec<usize>, g: Vec<(f64, Val)> }
#[derive(Default)]
struct Net { n: Vec<Node>, deps: Vec<[f64; 4]>, cur: HashMap<(usize, Part), usize>, pts: HashMap<(usize, Part), usize>, rs: usize, free: bool, done: Vec<bool>, sets: Vec<(usize, usize, Vec<usize>)>, set_of: HashMap<usize, usize> }
fn n(c: f64, v: f64) -> (f64, Val) { (c, Val::N(v)) }
fn p3(c: f64, q: P) -> [(f64, Val); 3] { [n(c, q.x), n(c + 10.0, q.y), n(c + 20.0, 0.0)] }
const NC: Part = (b'c', -1);
impl Net {
    fn node(&mut self, cl: u8, st: f64, g: Vec<(f64, Val)>, dep: f64) -> usize { self.n.push(Node { cl, st, dep, con: Vec::new(), g }); self.n.len() }
    fn at(&mut self, i: usize) -> &mut Node { &mut self.n[i - 1] }
    /// Ràng buộc giữa các nút ids; imp: ngầm (của chính hình)
    fn link(&mut self, cl: u8, ids: &[usize], imp: bool) -> usize { let k = self.node(cl, 0.0, vec![n(90.0, 0.0), n(290.0, imp as u8 as f64), n(290.0, 1.0)], -1.0); self.join(k, ids); k }
    fn join(&mut self, k: usize, ids: &[usize]) { self.at(k).con = ids.to_vec(); for &i in ids { self.at(i).con.push(k); } }
    fn own(&self) -> (f64, Val) { (90.0, if self.rs > 0 { Val::Id(self.rs) } else { Val::N(0.0) }) }
    fn member(&mut self, k: usize) -> usize { if self.rs > 0 { let i = self.set_of[&self.rs]; self.sets[i].2.push(k); } k }
    /// Điểm ngầm của hình. free: điểm của hình phụ, phải nằm ngoài tập cứng, không thì AutoCAD không tính lại
    fn point(&mut self, o: usize, s: Part, kind: f64, owner: usize, cl: u8) -> usize {
        let w = if self.free { n(90.0, 0.0) } else { self.own() }; let k = self.node(IMPL, 1.0, vec![w, n(280.0, kind), n(90.0, -1.0), n(90.0, owner as f64)], 0.0); if !self.free { self.member(k); } self.link(cl, &[k, owner], true); self.pts.insert((o, s), k); k
    }
    fn bline(own: (f64, Val), a: P, b: P) -> Vec<(f64, Val)> { let l = or1(dist(a, b)); let mut g = vec![own]; g.extend(p3(10.0, a)); g.extend(p3(10.0, p((b.x - a.x) / l, (b.y - a.y) / l))); g.push(n(290.0, 0.0)); g.extend(p3(10.0, a)); g.extend(p3(11.0, b)); g }
    fn seg(&mut self, o: usize, q: (P, P), dep: f64, na: Part, nb: Part) -> [usize; 3] { let k = self.node(BLINE, 1.0, Net::bline(self.own(), q.0, q.1), dep); self.member(k); [k, self.point(o, na, 0.0, k, PC), self.point(o, nb, 1.0, k, PC)] }
    /// Nút tham số phụ: điểm đã có nút nằm trên elip / spline
    fn help(&mut self, cs: usize, cv: usize, t: f64) { let h = self.node(HELP, 4.0, vec![n(40.0, t), n(290.0, 1.0)], -1.0); self.join(h, &[cv, cs]); }
    fn round(&mut self, o: usize, c: P, r: f64, tips: Option<(P, P)>, dep: f64) -> (usize, usize) {
        let mut g = vec![self.own()]; g.extend(p3(10.0, c)); for (k, v) in [(10.0, 0.0), (20.0, 0.0), (30.0, 1.0), (10.0, 1.0), (20.0, 0.0), (30.0, 0.0), (40.0, r), (40.0, 0.0), (40.0, TAU), (40.0, 0.0)] { g.push(n(k, v)); }
        if let Some((a, b)) = tips { g.extend(p3(10.0, a)); g.extend(p3(11.0, b)); } let k = self.node(if tips.is_some() { ARC } else { CIRC }, 1.0, g, dep); self.member(k);
        if tips.is_some() { self.point(o, (b'a', -1), 0.0, k, PC); self.point(o, (b'b', -1), 1.0, k, PC); } let c = self.point(o, (b'o', -1), 3.0, k, CEN); (k, c)
    }
    /// Nút của elip, cung elip, kèm đầu mút và tâm; dep 0: không gắn đối tượng
    fn ell(&mut self, o: usize, e: &Ell, dep: f64) -> usize {
        let arc = e_arc(e); let mut g = vec![self.own()]; g.extend(p3(10.0, e.c)); g.extend(p3(11.0, e.maj)); g.push(n(40.0, e.ratio)); if arc { g.extend(p3(10.0, e.at(e.t1))); g.extend(p3(11.0, e.at(e.t2))); } let k = self.node(if arc { BELL } else { ELL }, 1.0, g, dep); self.member(k);
        if arc { self.point(o, (b'a', -1), 0.0, k, PC); self.point(o, (b'b', -1), 1.0, k, PC); } self.point(o, (b'o', -1), 3.0, k, CEN); k
    }
    /// Trục s (p lớn, q nhỏ) của elip đã ghi; đầu trục ngoài cung: ghi tường minh, ghi ngầm thì AUDIT báo lỗi
    fn axis(&mut self, o: usize, ob: &Ob, e: &Ell, s: Part, dep: f64) {
        if self.cur.contains_key(&(o, s)) { return; } let (k, big) = (self.cur[&(o, NC)], s.0 == b'p'); let on = |t: f64| !e_arc(e) || sweep(e.t1, t) <= sweep(e.t1, e.t2) + 1e-9; let nm = if big { ((b'W', -1), (b'X', -1)) } else { ((b'Y', -1), (b'Z', -1)) };
        let [l, a, b] = self.seg(o, ob.seg(s).unwrap(), dep, nm.0, nm.1); self.cur.insert((o, s), l); for (x, t) in [(b, if big { 0.0 } else { HPI }), (a, if big { PI } else { PI * 1.5 })] { let q = self.link(PC, &[x, k], on(t)); self.help(q, k, t); }
    }
    fn dep(&mut self, o: usize, k: f64, a: f64, b: f64) -> f64 { self.deps.push([o as f64, k, a, b]); self.deps.len() as f64 }
    /// Ghi đối tượng o; s: phần cần tới. used: các phần của hình trong khối được ràng buộc dùng tới (1 tâm, 2 đầu mút, 4 đường cong hoặc trục)
    fn put(&mut self, obs: &[Ob], ins: &[Option<[f64; 7]>], used: &[u8], o: usize, s: Part) {
        let ob = &obs[o]; self.rs = 0; if ins[ob.g].is_some() { let k = match self.sets.iter().find(|q| q.0 == ob.g) { Some(q) => q.1, None => { let k = self.node(RIGID, 1.0, Vec::new(), 0.0); self.set_of.insert(k, self.sets.len()); self.sets.push((ob.g, k, Vec::new())); k } }; if !ob.nest { self.cur.insert((o, NC), k); } self.rs = k; }
        let it = (b'i', -1);
        match &ob.e {
            Ge::T(q, _) | Ge::I(q) => {
                let text = matches!(ob.e, Ge::T(..));
                if (s == it || !text) && !self.pts.contains_key(&(o, it)) { let d = self.dep(o, 2.0, 3.0, -1.0); let mut g = vec![self.own()]; g.extend(p3(10.0, *q)); let k = self.node(POINT, 1.0, g, d); self.member(k); self.pts.insert((o, it), k); }
                else if s == NC && text && !self.cur.contains_key(&(o, NC)) { let d = self.dep(o, 2.0, 6.0, -90.0); let k = self.seg(o, ob.seg(s).unwrap(), d, (b'T', -1), (b'U', -1))[0]; self.cur.insert((o, NC), k); } else { return; }
                if let (Some(&a), true, Some(&b)) = (self.pts.get(&(o, it)), self.cur.contains_key(&(o, NC)), self.pts.get(&(o, (b'T', -1)))) { self.link(CO, &[b, a], true); }
            }
            Ge::S(deg, kn, c, w) => {
                if self.cur.contains_key(&(o, NC)) { return; } let m = c.len(); let w: &[f64] = if w.len() == m { w } else { &[] }; let cap = |q: usize| if q > 0 { q.max(8) as f64 } else { 0.0 }; let fixed = clamp(*deg, kn, c); let d = self.dep(o, 0.0, 0.0, 0.0);
                let mut g = vec![self.own(), n(70.0, !w.is_empty() as u8 as f64), n(70.0, 0.0), n(90.0, *deg as f64), n(40.0, 1e-9), n(90.0, kn.len() as f64), n(90.0, kn.len().max(8) as f64), n(90.0, 8.0)]; g.extend(kn.iter().map(|&u| n(40.0, u)));
                g.extend([n(90.0, w.len() as f64), n(90.0, cap(w.len())), n(90.0, 8.0)]); g.extend(w.iter().map(|&u| n(40.0, u))); g.extend([n(90.0, m as f64), n(90.0, cap(m)), n(90.0, 8.0)]); for q in c { g.extend(p3(10.0, *q)); } g.push(n(90.0, m as f64));
                let k = self.node(SPL, 1.0, g, d); self.member(k);
                for i in 0..m { let g = vec![self.own(), n(280.0, 4.0), n(90.0, i as f64), n(90.0, k as f64)]; let q = self.node(IMPL, 1.0, g, 0.0); self.member(q); self.at(k).g.push((90.0, Val::Id(q))); self.pts.insert((o, (b'k', i as i32)), q); if fixed { if i == 0 { self.pts.insert((o, (b'a', -1)), q); } else if i == m - 1 { self.pts.insert((o, (b'b', -1)), q); } } }
                self.cur.insert((o, NC), k);
            }
            Ge::E(e) => {
                let (has, u, arc, r) = (self.cur.contains_key(&(o, NC)), used[o], ob.rd == 2, len(e.maj)); let axis = s.0 == b'p' || s.0 == b'q';
                if ob.rd > 0 && u > 0 && (u & 4 > 0 || u & 3 == 3) { // cần đúng đường elip: nút tròn, cung gắn với đối tượng, kèm elip phụ không gắn đối tượng, cùng tập cứng, trùng tâm (đọc lại: host)
                    if !has {
                        let on = |t: f64| polar(e.c, ang(e.c, e.at(t)), r); let d = self.dep(o, 0.0, 0.0, 0.0); let (_, c) = self.round(o, e.c, r, arc.then(|| (on(e.t1), on(e.t2))), d);
                        self.free = true; let h = self.ell(o, e, 0.0); self.cur.insert((o, NC), h); let a = self.pts[&(o, (b'o', -1))]; self.link(CO, &[a, c], false); // phải là ràng buộc tường minh: ghi ngầm thì AutoCAD bỏ cả mạng khi mở
                    }
                    self.free = true; if axis { self.axis(o, ob, e, s, 0.0); } self.free = false; return;
                }
                if ob.rd > 0 && u > 0 { // đường tròn, cung trong khối phóng lệch: ghi là elip thì AUDIT của AutoCAD xoá cả mạng ràng buộc
                    if has { return; } let (mut c, mut r, mut t) = (e.c, r, arc.then(|| (e.at(e.t1), e.at(e.t2))));
                    if let Some((a, b)) = t { if u & 1 > 0 { t = Some((polar(c, ang(c, a), r), polar(c, ang(c, b), r))); } else { let m = p((a.x + b.x) / 2.0, (a.y + b.y) / 2.0); let v = norm(perp(sub(b, a))); c = add(m, mul(v, dot(sub(c, m), v))); r = dist(c, a); } } // dùng tâm: giữ tâm; dùng đầu mút: cung tròn đi qua hai đầu mút thật
                    let d = self.dep(o, 0.0, 0.0, 0.0); let k = self.round(o, c, r, t, d).0; self.cur.insert((o, NC), k); return;
                }
                if !has { let d = self.dep(o, 0.0, 0.0, 0.0); let k = self.ell(o, e, d); self.cur.insert((o, NC), k); } if axis && !self.cur.contains_key(&(o, s)) { let d = self.dep(o, 2.0, 6.0, if s.0 == b'p' { -90.0 } else { -91.0 }); self.axis(o, ob, e, s, d); }
            }
            _ => {
                if self.done[o] { return; } self.done[o] = true;
                match &ob.e {
                    Ge::L(a, b) => { let d = self.dep(o, 0.0, 0.0, 0.0); let k = self.seg(o, (*a, *b), d, (b'a', -1), (b'b', -1))[0]; self.cur.insert((o, NC), k); }
                    Ge::Pl(v, _) => for i in 0..v.len() { // mọi cạnh thẳng; đỉnh chung của hai cạnh kề là một điểm
                        if !ob.straight(i) { continue; } let j = (i + 1) % v.len(); let d = self.dep(o, 1.0, i as f64 + 1.0, j as f64 + 1.0); let [k, a, b] = self.seg(o, (v[i].0, v[j].0), d, (b'e', i as i32), (b'E', i as i32)); self.cur.insert((o, (b's', i as i32)), k);
                        for (x, q) in [(i, a), (j, b)] { let key = (o, (b'v', x as i32)); match self.pts.get(&key) { Some(&w) => { self.link(CO, &[w, q], true); } None => { self.pts.insert(key, q); } } }
                    },
                    Ge::C(c, r) => { let d = self.dep(o, 0.0, 0.0, 0.0); let k = self.round(o, *c, *r, None, d).0; self.cur.insert((o, NC), k); }
                    Ge::A(c, r, a, b) => { let d = self.dep(o, 0.0, 0.0, 0.0); let k = self.round(o, *c, *r, Some((polar(*c, *a, *r), polar(*c, *b, *r))), d).0; self.cur.insert((o, NC), k); }
                    _ => {}
                }
            }
        }
    }
}

/// Ràng buộc → nút. Nhập: các tham chiếu (có phải khối, góc, tỉ lệ x y, điểm chèn, gốc khối), các đối tượng (Ob::read), các ràng buộc (loại, góc, h, s, số của đường chuẩn, số phần, mỗi phần: đối tượng, chữ, số).
/// Ra: số bỏ qua; kích thước: số thứ tự; phụ thuộc: đối tượng, kiểu (0, 1 cạnh, 2 điểm chèn/trục), hai số; nút: lớp, trạng thái, phụ thuộc, các nút nối, các cặp mã
fn to_native(r: &mut Rd, out: &mut Vec<f64>) -> Option<()> {
    let ng = r.n()? as usize; let mut ins = Vec::with_capacity(ng); for _ in 0..ng { let f = r.n()? != 0.0; let mut a = [0.0; 7]; for x in &mut a { *x = r.n()?; } ins.push(f.then_some(a)); }
    let no = r.n()? as usize; let obs: Vec<Ob> = (0..no).map(|_| Ob::read(r)).collect::<Option<_>>()?;
    struct C { k: u8, a: f64, h: bool, s: f64, d: usize, r: Vec<(f64, Part)> }
    let nc = r.n()? as usize; let mut cs = Vec::with_capacity(nc); for _ in 0..nc { let (k, a, h, s, d) = (r.n()? as u8, r.n()?, r.n()? != 0.0, r.n()?, r.n()? as usize); cs.push(C { k, a, h, s, d, r: r.l(3)?.chunks_exact(3).map(|q| (q[0], (q[1] as u8, q[2] as i32))).collect() }); }
    let mut used = vec![0u8; no]; for c in &cs { for &(o, s) in &c.r { if o >= 0.0 && obs[o as usize].nest { used[o as usize] |= if c.k == 3 { 1 } else if is_part(s) { match s.0 { b'o' => 1, b'a' | b'b' => 2, _ => 8 } } else { 4 }; } } }
    let mut nt = Net { done: vec![false; no], ..Default::default() }; let (mut skip, mut dims, mut datum) = (0.0, Vec::new(), HashMap::new());
    let get = |nt: &mut Net, o: f64, s: Part| -> Option<usize> {
        if o < 0.0 { return None; } let o = o as usize; nt.put(&obs, &ins, &used, o, s); if !is_part(s) { return nt.cur.get(&(o, s)).copied(); }
        if s.0 == b'm' && !nt.pts.contains_key(&(o, s)) { let k = *nt.cur.get(&(o, if matches!(obs[o].e, Ge::L(..)) { NC } else { (b's', s.1) }))?; let g = vec![nt.own(), n(280.0, 2.0), n(90.0, -1.0), n(90.0, k as f64)]; let q = nt.node(IMPL, 1.0, g, 0.0); nt.member(q); nt.link(PC, &[q, k], true); nt.pts.insert((o, s), q); nt.link(MID, &[q, k], true); }
        nt.pts.get(&(o, s)).copied()
    };
    for (ci, c) in cs.iter().enumerate() {
        let q: Vec<Option<usize>> = c.r.iter().map(|&(o, s)| get(&mut nt, o, s)).collect(); let Some(ids) = q.into_iter().collect::<Option<Vec<usize>>>() else { skip += 1.0; continue }; let ob = |i: usize| &obs[c.r[i].0 as usize];
        if c.k >= K_DA { // 340 thứ nhất: phụ thuộc giá trị (V), thứ hai: phụ thuộc vào tham số/kích thước (D)
            let i = dims.len(); dims.push(ci as f64); let (an, rd) = (c.k == K_AN, c.k == K_DR || c.k == K_DD); let t = if an { if c.h { if c.s > 0.0 { 3.0 } else { 1.0 } } else if c.s > 0.0 { 0.0 } else { 2.0 } } else { matches!(c.k, K_DD | K_DH | K_DV) as u8 as f64 }; let z = c.a + if c.k == K_DV { HPI } else { 0.0 };
            let mut g = vec![n(90.0, 0.0), n(290.0, 0.0), n(290.0, 1.0), (340.0, Val::V(i)), (340.0, Val::D(i)), n(280.0, t)]; if !an && !rd && t != 0.0 { g.extend([n(10.0, if c.a != 0.0 { cos(z) } else { (c.k == K_DH) as u8 as f64 }), n(20.0, if c.a != 0.0 { sin(z) } else { (c.k == K_DV) as u8 as f64 }), n(30.0, 0.0)]); }
            let k = nt.node(if an { ANG } else if rd { RAD } else { DIST }, 0.0, g, -1.0); nt.join(k, &ids); continue;
        }
        if c.k == K_SMO { // nhóm làm trơn: trùng đầu, tiếp tuyến, cùng độ cong
            let cv: Vec<Option<usize>> = c.r.iter().map(|&(o, s)| get(&mut nt, o, match s.0 { b'a' | b'b' => NC, b'e' | b'E' => (b's', s.1), _ => s })).collect(); let Some(cv) = cv.into_iter().collect::<Option<Vec<usize>>>() else { skip += 1.0; continue };
            let k = nt.node(G2, 0.0, vec![n(90.0, 0.0), n(290.0, 0.0), n(290.0, 1.0), n(90.0, 3.0)], -1.0); let kid = |nt: &mut Net, cl: u8, l: &[usize], imp: f64| { let q = nt.node(cl, 0.0, vec![(90.0, Val::Id(k)), n(290.0, imp), n(290.0, 1.0)], -1.0); nt.join(q, l); nt.at(k).g.push((90.0, Val::Id(q))); q };
            kid(&mut nt, CO, &ids, 1.0); let two = [kid(&mut nt, TAN, &cv, 0.0), kid(&mut nt, EQC, &cv, 0.0)]; for q in two { for (i, &(_, s)) in c.r.iter().enumerate() { if let Ge::S(d, kn, ct, _) = &ob(i).e { let t = if s.0 == b'b' { kn[ct.len()] } else { kn[*d] }; nt.help(q, cv[i], t); } } } continue;
        }
        if c.k == HOR || c.k == VER {
            let v = (c.k == VER) as u8 as f64; let dt = *datum.entry(c.d).or_insert_with(|| nt.node(DATUM, 0.0, vec![n(90.0, 0.0), n(10.0, 0.0), n(20.0, 0.0), n(30.0, 0.0), n(10.0, if c.a != 0.0 { cos(c.a + v * PI / 2.0) } else { 1.0 - v }), n(20.0, if c.a != 0.0 { sin(c.a + v * PI / 2.0) } else { v }), n(30.0, 0.0)], 0.0));
            let l = if ids.len() < 2 { ids[0] } else { // ngang/đứng qua hai điểm: đường phụ (không gắn đối tượng) có hai đầu trùng hai điểm đó
                let (a, b) = (ob(0).pos(c.r[0].1)?, ob(1).pos(c.r[1].1)?); let k = nt.node(BLINE, 1.0, Net::bline(n(90.0, 0.0), a, b), 0.0); for (kd, &o) in ids[..2].iter().enumerate() { let h = nt.node(IMPL, 1.0, vec![n(90.0, 0.0), n(280.0, kd as f64), n(90.0, -1.0), n(90.0, k as f64)], 0.0); nt.link(PC, &[h, k], true); nt.link(CO, &[o, h], false); } k
            };
            let k = nt.link(c.k, &[l], false); nt.at(k).g.push(n(90.0, dt as f64)); continue;
        }
        let k = nt.link(if c.k == K_EQ { if ob(0).is_line(c.r[0].1) { EQL } else { EQR } } else { c.k }, &ids, false);
        if c.k == PC && ids.len() > 1 { let s = c.r[1].1; let t = match &ob(1).e { Ge::E(e) if s == NC => Some(e.param(ob(0).pos(c.r[0].1)?)), Ge::S(d, kn, ct, w) if !is_part(s) => Some(Sp::new(*d, kn.clone(), ct.clone(), (!w.is_empty()).then(|| w.clone())).param(ob(0).pos(c.r[0].1)?)), _ => None }; if let Some(t) = t { nt.help(k, ids[1], t); } }
    }
    for (g, k, m) in std::mem::take(&mut nt.sets) { // toạ độ khối → bản vẽ, đủ tỉ lệ và điểm gốc: AutoCAD dựng lại cả tham chiếu từ ma trận này
        let [rot, x, y, px, py, bx, by] = ins[g]?; let (c, s) = (cos(rot), sin(rot)); let mut q = vec![n(90.0, 0.0), n(290.0, 0.0)];
        q.extend([c * x, -s * y, 0.0, px - c * x * bx + s * y * by, s * x, c * y, 0.0, py - s * x * bx - c * y * by, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0].map(|v| n(40.0, v))); q.push(n(90.0, m.len() as f64)); q.extend(m.iter().map(|&i| (90.0, Val::Id(i)))); nt.at(k).g = q;
    }
    out.push(skip); out.push(dims.len() as f64); out.extend(dims); out.push(nt.deps.len() as f64); for d in &nt.deps { out.extend(d); } out.push(nt.n.len() as f64);
    for q in &nt.n { out.extend([q.cl as f64, q.st, q.dep, q.con.len() as f64]); out.extend(q.con.iter().map(|&i| i as f64)); out.push(q.g.len() as f64); for (c, v) in &q.g { out.push(*c); let (t, v) = match *v { Val::N(v) => (0.0, v), Val::Id(i) => (1.0, i as f64), Val::V(i) => (2.0, i as f64), Val::D(i) => (3.0, i as f64) }; out.extend([t, v]); } }
    Some(())
}

/// Đối tượng mà một phụ thuộc trỏ tới: số của id, số của khoá trong khối (0: không), loại (Ge), số đỉnh, các cạnh thẳng, cung elip / spline kẹp đầu, kiểu và số của phần
struct Dp { id: f64, kid: f64, ty: u8, m: usize, st: Vec<bool>, f: bool, sub: Option<(f64, f64)>, seg: i32 }
#[derive(Clone, Copy, PartialEq)]
struct Rf { d: usize, top: bool, s: Part }
struct In<'a> { c: u8, con: Vec<i64>, b: &'a [[f64; 3]] }
struct Gr<'a> { n: HashMap<i64, usize>, v: Vec<In<'a>>, dp: Vec<Dp> }
/// Số cặp mã trong thân nút; 0: lớp chưa biết
fn body_len(c: u8, b: &[[f64; 3]]) -> usize {
    let at = |i: usize| b.get(i).map_or(0.0, |x| x[1]).max(0.0) as usize;
    match c { HELP => 2, G2 => 4 + at(3), DIST if b.get(5).is_some_and(|x| x[1] == 0.0) => 6, HOR | VER => 4, DIST => 9, RAD | ANG => 6, RIGID => 20 + at(19), SPL => { let mut q = 6; for w in [1, 1, 3] { q += 3 + w * at(q); } q + 1 + at(q) } IMPL | POINT => 5, LINE | DATUM => 8, BLINE | CIRC | BELL => 15, ARC => 21, ELL => 9, c if constrained(c) => 0, _ => 3 }
}
impl<'a> Gr<'a> {
    fn g(&self, id: i64) -> Option<&In<'a>> { self.n.get(&id).map(|&i| &self.v[i]) }
    fn cl(&self, id: i64) -> u8 { self.g(id).map_or(255, |q| q.c) }
    fn ty(&self, r: &Rf) -> u8 { if r.top { 7 } else { self.dp[r.d].ty } }
    fn kid(&self, r: &Rf) -> f64 { if r.top { 0.0 } else { self.dp[r.d].kid } }
    fn has(&self, r: &Rf) -> bool {
        let d = &self.dp[r.d]; let (t, i) = (r.s.0, r.s.1); let bare = i < 0; if self.kid(r) > 0.0 && d.ty == 7 && t != b'i' { return false; }
        match self.ty(r) { 0 => bare && matches!(t, b'a' | b'b' | b'm' | b'c'), 1 => bare && matches!(t, b'o' | b'c'), 2 => bare && matches!(t, b'a' | b'b' | b'o' | b'c'), 3 => !bare && if t == b'v' { (i as usize) < d.m } else { matches!(t, b'm' | b's' | b'e' | b'E') && d.st.get(i as usize) == Some(&true) },
            4 => bare && (matches!(t, b'o' | b'c' | b'p' | b'q') || (matches!(t, b'a' | b'b') && d.f)), 5 => (bare && (t == b'c' || (matches!(t, b'a' | b'b') && d.f))) || (t == b'k' && !bare && (i as usize) < d.m), 6 | 7 => bare && matches!(t, b'i' | b'c'), _ => false }
    }
    /// Phần của điểm ngầm loại k (0 đầu, 1 cuối, 2 giữa, 3 tâm, 4 đỉnh điều khiển thứ i) trên nét o
    fn tip(&self, o: &Rf, k: f64, i: f64) -> Option<Part> {
        let d = &self.dp[o.d]; let ty = self.ty(o); let plain = self.kid(o) == 0.0 && !matches!(ty, 4..=6); let k = k as i32; if k == 3 { return Some((b'o', -1)); }
        match ty { 5 => if k != 4 { None } else if d.f && i == 0.0 { Some((b'a', -1)) } else if d.f && i == d.m as f64 - 1.0 { Some((b'b', -1)) } else { Some((b'k', i as i32)) }, 6 => if k != 0 { None } else { Some((b'i', -1)) }, 4 => if o.s == NC && (0..2).contains(&k) { Some((b"ab"[k as usize], -1)) } else { None },
            _ if o.s.0 == b's' => if k == 2 { Some((b'm', o.s.1)) } else { Some((b'v', (o.s.1 + k) % d.m.max(1) as i32)) }, _ if k == 2 => Some((b'm', -1)), _ if plain => Some((if k != 0 { b'b' } else { b'a' }, -1)), _ if (0..2).contains(&k) => Some((b"ab"[k as usize], -1)), _ => None }
    }
    /// Nút id → đối tượng của bản vẽ và phần của nó
    fn rf(&self, id: i64, dep: u32) -> Option<Rf> {
        let q = self.g(id)?; if !constrained(q.c) || dep > 32 { return None; }
        if q.c == RIGID { for x in &q.b[20..] { let m = x[1] as i64; if self.cl(m) != 255 && self.cl(m) != IMPL { if let Some(o) = self.rf(m, dep + 1) { return Some(Rf { d: o.d, top: true, s: NC }); } } } return None; }
        if q.c == IMPL { let o = self.rf(q.b[4][1] as i64, dep + 1)?; let s = self.tip(&o, q.b[2][1], q.b[3][1])?; return Some(Rf { s, ..o }); }
        let h = q.b[0][2]; if h < 0.0 { return self.host(id, q, dep); } if h == 0.0 { return None; } let d = h as usize - 1; let w = &self.dp[d];
        let s = match w.sub { Some((a, b)) => (if a == 3.0 { b'i' } else if w.ty == 4 { if b == -91.0 { b'q' } else { b'p' } } else { b'c' }, -1), None if w.ty == 3 => (b's', w.seg), None => NC }; let o = Rf { d, top: false, s }; self.has(&o).then_some(o)
    }
    fn mates(&self, id: i64, cl: u8) -> Vec<(&In<'a>, i64)> { self.g(id).map_or(Vec::new(), |q| q.con.iter().filter_map(|&x| self.g(x)).filter(|q| q.c == cl).filter_map(|q| q.con.iter().copied().find(|&x| x != id && self.cl(x) != HELP).filter(|x| self.n.contains_key(x)).map(|m| (q, m))).collect()) }
    fn tips(&self, id: i64) -> Vec<i64> { let mut l = Vec::new(); if let Some(q) = self.g(id) { for &x in &q.con { if let Some(z) = self.g(x) { for &x in &z.con { if !l.contains(&x) { l.push(x); } } } } } l.retain(|&x| self.g(x).is_some_and(|q| q.c == IMPL && q.b[4][1] == id as f64)); l }
    /// Elip phụ (không gắn đối tượng) đứng thay đường tròn, cung trong khối phóng lệch, hoặc trục của nó
    fn host(&self, id: i64, q: &In, dep: u32) -> Option<Rf> {
        if q.c == ELL || q.c == BELL { for t in self.tips(id) { if self.g(t)?.b[2][1] != 3.0 { continue; } for (_, m) in self.mates(t, CO) { let w = self.g(m)?; if w.c != IMPL || w.b[2][1] != 3.0 { continue; } let k = w.b[4][1] as i64; if let Some(h) = self.g(k) { if matches!(h.c, CIRC | ARC) && h.b[1][1] == q.b[1][1] { return self.rf(k, dep + 1); } } } } return None; }
        if q.c == BLINE { for t in self.tips(id) { for (x, m) in self.mates(t, PC) { if m == id || !matches!(self.cl(m), ELL | BELL) { continue; } let Some(h) = x.con.iter().filter_map(|&x| self.g(x)).find(|x| x.c == HELP) else { continue }; if let Some(o) = self.rf(m, dep + 1) { return Some(if o.s == NC { Rf { s: (if sin(h.b[0][1]).abs() > 0.5 { b'q' } else { b'p' }, -1), ..o } } else { o }); } } } }
        None
    }
    fn aux(&self, id: i64) -> bool { self.g(id).filter(|q| q.c == IMPL).and_then(|q| { let k = q.b[4][1] as i64; self.g(k).map(|l| l.b[0][2] < 0.0 && self.host(k, l, 0).is_none()) }).unwrap_or(false) }
    /// Đường phụ không gắn đối tượng → hai điểm thật trùng với hai đầu của nó
    fn ends(&self, id: i64) -> Vec<Option<Rf>> {
        let Some(q) = self.g(id) else { return vec![None] }; let mut out = vec![None, None];
        for &c1 in &q.con { let Some(z) = self.g(c1).filter(|z| z.c == PC) else { continue }; let Some(&h) = z.con.iter().find(|&&x| x != id) else { continue }; let Some(w) = self.g(h).filter(|w| w.c == IMPL && w.b[4][1] == id as f64) else { continue }; let kd = w.b[2][1]; if !(0.0..=1.0).contains(&kd) { continue; } for &c2 in &w.con { if let Some(z) = self.g(c2).filter(|z| z.c == CO) { if let Some(o) = z.con.iter().find(|&&x| x != h).and_then(|&x| self.rf(x, 0)) { out[kd as usize] = Some(o); } } } }
        out
    }
}
/// Nút → ràng buộc. Nhập: số cặp, mỗi cặp: mã, số, chỉ số (lớp; phụ thuộc + 1, -1: không gắn; số của chuỗi mã 340); các phụ thuộc (Dp).
/// Ra: số bỏ qua, số ràng buộc; mỗi cái: loại, góc, s, h, số của giá trị, số của tham số, số phần, mỗi phần: phụ thuộc, cả tham chiếu, chữ, số
fn from_native(r: &mut Rd, out: &mut Vec<f64>) -> Option<()> {
    let np = r.n()? as usize; let mut g: Vec<[f64; 3]> = Vec::with_capacity(np); for _ in 0..np { g.push([r.n()?, r.n()?, r.n()?]); } g.extend([[-1.0, f64::NAN, 0.0]; 64]); // tệp cụt: nút cuối thiếu vài số vẫn đọc
    let nd = r.n()? as usize; let mut dp = Vec::with_capacity(nd); for _ in 0..nd { let (id, kid, ty, m, f, k, a, b, seg) = (r.n()?, r.n()?, r.n()? as u8, r.n()? as usize, r.n()? != 0.0, r.n()?, r.n()?, r.n()?, r.n()? as i32); dp.push(Dp { id, kid, ty, m, f, sub: (k != 0.0).then_some((a, b)), seg, st: r.l(1)?.iter().map(|&x| x != 0.0).collect() }); }
    let cl: Vec<(u8, f64, usize)> = (0..np.saturating_sub(1)).filter(|&i| g[i][0] == 1.0).map(|i| (g[i][2] as u8, g[i + 1][1], i)).collect(); let mut at = cl.last()?.2 + 2; let mut q = Gr { n: HashMap::new(), v: Vec::new(), dp };
    for &(c, id, _) in &cl { // lớp lặp lại cùng mã: nút sau thay nút trước, giữ chỗ cũ
        if g.get(at)?[1] != id { return None; } let n = g.get(at + 1)?[1].max(0.0) as usize; let con = g.get(at + 2..at + 2 + n)?.iter().map(|x| x[1] as i64).collect(); at += 3 + n; let l = body_len(c, g.get(at..)?); if l == 0 { return None; }
        let x = In { c, con, b: g.get(at..at + l)? }; at += l; match q.n.get(&(id as i64)) { Some(&i) => q.v[i] = x, None => { q.n.insert(id as i64, q.v.len()); q.v.push(x); } }
    }
    // hệ trục của nhóm (UCS lúc tạo, hoặc khối chèn xoay bị phá vỡ): phương ngang/đứng tính theo hệ này
    let (mut ax, mut ay) = (Vec::new(), Vec::new()); for x in &g { if x[0] == 10.0 && ax.len() < 3 { ax.push(x[1]); } else if x[0] == 20.0 && ay.len() < 3 { ay.push(x[1]); } else if x[0] == 1.0 { break; } } let flat = ax.len() < 3 || ay.len() < 3 || hypot(ax[1], ay[1]) < 1e-9 || hypot(ax[2], ay[2]) < 1e-9; let turn = |x: f64, y: f64| if flat { (x, y) } else { (ax[1] * x + ax[2] * y, ay[1] * x + ay[2] * y) };
    let (mut skip, mut cs) = (0.0, 0.0); let mut o: Vec<f64> = Vec::new();
    let mut put = |k: u8, a: f64, s: f64, h: f64, v: f64, d: f64, l: &[Rf]| { cs += 1.0; o.extend([k as f64, a, s, h, v, d, l.len() as f64]); for r in l { o.extend([r.d as f64, r.top as u8 as f64, r.s.0 as f64, r.s.1 as f64]); } };
    for x in &q.v {
        let (c, b) = (x.c, x.b); if constrained(c) || matches!(c, CEN | HELP | EQC) || b[1][1] == 1.0 || (b[0][1] > 0.0 && q.cl(b[0][1] as i64) == G2) { continue; } let con: Vec<i64> = x.con.iter().copied().filter(|&x| q.cl(x) != HELP).collect(); // (290 đầu = 1: ràng buộc ngầm của hình)
        if c == G2 {
            let l: Option<Vec<Rf>> = b[4..].iter().filter_map(|x| q.g(x[1] as i64)).find(|x| x.c == CO).and_then(|z| z.con.iter().map(|&x| { let r = q.rf(x, 0)?; if q.kid(&r) > 0.0 { return None; } if q.ty(&r) != 3 { return Some(r); } let w = q.g(x).filter(|w| w.c == IMPL)?; let e = q.rf(w.b[4][1] as i64, 0)?; Some(Rf { s: (if w.b[2][1] != 0.0 { b'E' } else { b'e' }, e.s.1), ..r }) }).collect());
            match l { Some(mut l) if l.len() == 2 => { if q.ty(&l[0]) != 5 { l.reverse(); } if q.ty(&l[0]) != 5 { skip += 1.0; } else { put(K_SMO, 0.0, 0.0, 0.0, -1.0, -1.0, &l); } } _ => skip += 1.0 } continue;
        }
        let (mut a, mut s, mut h) = (0.0, 0.0, 0.0); let dm = matches!(c, DIST | RAD | ANG);
        let k = match c { // kích thước: 340 thứ nhất = phụ thuộc giá trị → biến
            ANG => { let t = b[5][1]; if (0.0..4.0).contains(&t) { s = if t == 0.0 || t == 3.0 { 1.0 } else { -1.0 }; h = (t == 1.0 || t == 3.0) as u8 as f64; Some(K_AN) } else { None } } RAD => Some(if b[5][1] == 1.0 { K_DD } else { K_DR }),
            DIST => if b[5][1] == 0.0 { Some(K_DA) } else if b[5][1] != 1.0 { None } else { let (x, y) = turn(b[6][1], b[7][1]); a = atan2(y, x); a -= PI * (a / PI + 0.5).floor(); let v = a.abs() > PI / 4.0 + 1e-9; if v { a -= sign(a) * PI / 2.0; } if a.abs() <= 1e-9 { a = 0.0; } Some(if v { K_DV } else { K_DH }) },
            0..=10 => Some(c), EQL | EQR => Some(K_EQ), _ => None,
        };
        let Some(k) = k else { skip += 1.0; continue }; let mut r: Vec<Option<Rf>> = con.iter().map(|&x| q.rf(x, 0)).collect(); if (k == HOR || k == VER) && con.len() == 1 && r[0].is_none() { r = q.ends(con[0]); } if k == CO && con.iter().any(|&x| q.aux(x)) { continue; } // đầu đường phụ của ngang/đứng qua hai điểm
        if k == PC && con.len() == 2 && (0..2).any(|i| { let (Some(w), None, Some(z)) = (q.g(con[i]).filter(|w| w.c == IMPL), r[i], r[1 - i]) else { return false }; q.rf(w.b[4][1] as i64, 0).is_some_and(|w| q.dp[w.d].id == q.dp[z.d].id && matches!(w.s, (b'p' | b'q', -1)) && z.s == NC && q.kid(&w) == q.kid(&z)) }) { continue; } // đầu trục nằm trên chính elip của nó
        let Some(mut l) = r.into_iter().collect::<Option<Vec<Rf>>>().filter(|l| !l.is_empty() && l.iter().all(|r| q.has(r))) else { skip += 1.0; continue };
        if k == CO && l.len() == 2 && l[0].s == l[1].s && q.dp[l[0].d].id == q.dp[l[1].d].id && q.kid(&l[0]) == q.kid(&l[1]) { continue; } /* tâm của elip phụ */ if k == PC && !is_part(l[0].s) { l.reverse(); } if k == 10 && l.len() != 3 { skip += 1.0; continue; }
        if k == HOR || k == VER { // phương của đường chuẩn
            let u = if k == VER { HPI } else { 0.0 }; let (mut x, mut y) = if k == VER { (0.0, 1.0) } else { (1.0, 0.0) }; if let Some(d) = b.get(3).and_then(|z| q.g(z[1] as i64)).filter(|d| d.c == DATUM) { let (u, v) = (d.b.iter().filter(|z| z[0] == 10.0).nth(1), d.b.iter().filter(|z| z[0] == 20.0).nth(1)); if let (Some(u), Some(v)) = (u, v) { if hypot(u[1], v[1]) > 1e-9 { x = u[1]; y = v[1]; } } } let (x, y) = turn(x, y); a = atan2(y, x) - u;
        }
        if dm { put(k, a, s, h, b[3][2], b[4][2], &l); } else { put(k, a, 0.0, 0.0, -1.0, -1.0, &l); }
    }
    out.extend([skip, cs]); out.extend(o); Some(())
}
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); let mut r = Rd(inp, 0); let ok = match r.n() { Some(0.0) => to_native(&mut r, out), _ => from_native(&mut r, out) }; if ok.is_none() { out.clear(); } }
