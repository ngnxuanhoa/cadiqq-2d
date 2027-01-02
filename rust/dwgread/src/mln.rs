//! MLINE (đường đôi): bản ghi + kiểu (sau dấu AcDbMlineStyle) → dữ liệu gốc và hình của nó, đúng như `mlineKeep`, `mlineEnts` trong js/dxf.js.
//!
//! Băng (sau phần chung của thẻ 22): tỉ lệ, căn, cờ; kiểu { tên, cờ có/không, mô tả, cờ, màu, màu thật, hai góc nắp, các đường }; các đỉnh; rồi các nét của khối ẩn danh.
use crate::ent::{m, Cell};
use crate::Out;
use std::f64::consts::PI;

type P = (f64, f64);
struct El { o: f64, c: f64, tc: Option<f64>, lt: Vec<u16> }
#[derive(Default)]
struct Vx { p: P, d: P, m: P, e: Vec<Vec<f64>> }
#[derive(Clone)]
enum Col { Blk, N(f64), Rgb(f64) }
enum Geo { Pl(bool, Vec<P>), Ln(P, P), Arc(P, f64, f64, f64), Fill(Vec<P>) }
pub struct Ml { sc: f64, just: f64, oc: i32, flip: bool, v: Vec<Vx>, n: Vec<u16>, ds: Option<Vec<u16>>, f: i32, c: f64, tc: Option<f64>, a1: Option<f64>, a2: Option<f64>, els: Vec<El>, ents: Vec<(Col, Vec<u16>, Geo)> }

fn w16(s: &str) -> Vec<u16> { s.encode_utf16().collect() }
fn int(v: Cell) -> Option<f64> { let x = v.num().trunc(); (x.is_finite() && x.abs() < 1e15).then_some(x) }
fn rgb(v: Cell) -> Option<f64> { int(v).map(|x| ((x as i64) & 0xffffff) as f64) }
fn fin(v: Cell) -> Option<f64> { let x = v.num(); x.is_finite().then_some(x) }

/// None: bản ghi rỗng hoặc có giá trị hỏng (JS xử lý)
pub fn read<'a, I: Iterator<Item = (i32, Cell<'a>)>>(g: I) -> Option<Ml> {
    let mut r = Ml { sc: 1.0, just: 0.0, oc: 0, flip: false, v: Vec::new(), n: w16("Standard"), ds: None, f: 0, c: 256.0, tc: None, a1: None, a2: None, els: Vec::new(), ents: Vec::new() };
    let (mut sty, mut seen, mut bx) = (false, 0u8, 0); let mut el = false; let mut lines = false;
    for (c, v) in g {
        if !sty {
            let mut first = |b: u8| { let f = seen & b == 0; seen |= b; f };
            match c {
                100 if v.is("AcDbMlineStyle") => sty = true,
                40 => if first(1) { r.sc = fin(v)?; }, 70 => if first(2) { r.just = int(v)?; }, 71 => if first(4) { r.oc = int(v)? as i32; }, 230 => if first(8) { r.flip = fin(v)? < 0.0; },
                11 => { r.v.push(Vx { p: (fin(v)?, 0.0), d: (1.0, 0.0), m: (0.0, 1.0), e: Vec::new() }); el = false; bx = 1; }
                _ => if let Some(q) = r.v.last_mut() {
                    match c {
                        21 if bx == 1 => q.p.1 = fin(v)?, 12 => { q.d.0 = fin(v)?; bx = 2; } 22 if bx == 2 => q.d.1 = fin(v)?, 13 => { q.m.0 = fin(v)?; bx = 3; } 23 if bx == 3 => q.m.1 = fin(v)?,
                        74 => { q.e.push(Vec::new()); el = true; } 41 if el => q.e.last_mut()?.push(fin(v)?), _ => {}
                    }
                },
            }
            continue;
        }
        let s = || { let t = v.trim(); (!t.empty()).then(|| t.units()) };
        let ang = || -> Option<Option<f64>> { let x = fin(v)?; Some(((x - 90.0).abs() > 1e-9).then(|| crate::ent::js_round(x * 1e9) / 1e9)) };
        match c {
            1001 => break,
            2 if !lines => if let Some(t) = s() { r.n = t; }, 3 if !lines => if let Some(t) = s() { r.ds = Some(t); },
            51 if !lines => if let Some(a) = ang()? { r.a1 = Some(a); }, 52 if !lines => if let Some(a) = ang()? { r.a2 = Some(a); },
            70 if !lines => r.f = int(v)? as i32, 62 if !lines => r.c = int(v)?, 420 if !lines => r.tc = Some(rgb(v)?),
            71 => lines = true,
            49 => r.els.push(El { o: fin(v)?, c: 256.0, tc: None, lt: w16("BYLAYER") }),
            _ => if let Some(e) = r.els.last_mut() { match c { 62 => e.c = int(v)?, 420 => e.tc = Some(rgb(v)?), 6 => e.lt = s().unwrap_or_else(|| w16("BYLAYER")), _ => {} } },
        }
    }
    if r.v.len() < 2 || r.v.iter().all(|q| q.e.is_empty()) { return None; }
    r.ents = ents(&r); let ok = |p: &P| p.0.is_finite() && p.1.is_finite();
    let good = r.ents.iter().all(|(_, _, g)| match g { Geo::Pl(_, l) | Geo::Fill(l) => l.iter().all(ok), Geo::Ln(a, b) => ok(a) && ok(b), Geo::Arc(c, r, ..) => ok(c) && r.is_finite() }); (good && !r.ents.is_empty()).then_some(r)
}

/// Các nét: tô nền, từng đường (liền hoặc theo đoạn ngắt), nét vát, nắp hai đầu
fn ents(r: &Ml) -> Vec<(Col, Vec<u16>, Geo)> {
    let (vs, closed) = (&r.v, r.oc & 2 != 0); let nl = vs.iter().map(|q| q.e.len()).max().unwrap_or(0); let blk = || w16("BYBLOCK"); let mut out = Vec::new();
    let col = |c: f64, tc: Option<f64>| match tc { Some(t) => Col::Rgb(t), None if c == 256.0 || c == 0.0 => Col::Blk, None => Col::N(c.abs()) };
    let base = |k: usize| -> (Col, Vec<u16>) { match r.els.get(k) { Some(s) => { let t = crate::ent::up_full(&s.lt); (col(s.c, s.tc), if t == w16("BYLAYER") || t == blk() { blk() } else { t }) } None => (Col::Blk, blk()) } };
    let off = |v: &Vx, k: usize| v.e.get(k).and_then(|e| e.first()).copied().unwrap_or(0.0); let at = |v: &Vx, k: usize| { let o = off(v, k); (v.p.0 + v.m.0 * o, v.p.1 + v.m.1 * o) };
    // hai đường ngoài cùng (theo đỉnh đầu)
    let (mut hi, mut lo) = (0, 0); for k in 0..vs[0].e.len() { if off(&vs[0], k) > off(&vs[0], hi) { hi = k; } if off(&vs[0], k) < off(&vs[0], lo) { lo = k; } }
    if r.f & 1 != 0 && hi != lo { let mut l: Vec<P> = vs.iter().map(|v| at(v, hi)).collect(); l.extend(vs.iter().rev().map(|v| at(v, lo))); out.push((col(r.c, None), blk(), Geo::Fill(l))); }
    for k in 0..nl {
        if vs.iter().all(|v| v.e.get(k).is_none_or(|e| e.len() <= 2 && e.get(1).is_none_or(|x| x.abs() < 1e-9))) { let (c, t) = base(k); out.push((c, t, Geo::Pl(closed, vs.iter().map(|v| at(v, k)).collect()))); continue; }
        for j in 0..if closed { vs.len() } else { vs.len() - 1 } {
            let (v, w) = (&vs[j], &vs[(j + 1) % vs.len()]); let (b, e) = (at(v, k), at(w, k)); let len = (e.0 - b.0) * v.d.0 + (e.1 - b.1) * v.d.1; let none = Vec::new(); let l = v.e.get(k).unwrap_or(&none);
            let mut q = 1; while q < l.len().max(2) {
                let t0 = l.get(q).copied().unwrap_or(0.0); let t1 = l.get(q + 1).copied(); let p = |t: f64| (b.0 + v.d.0 * t, b.1 + v.d.1 * t);
                if t1.unwrap_or(len) > t0 + 1e-12 { let (c, t) = base(k); out.push((c, t, Geo::Ln(p(t0), t1.map_or(e, p)))); } q += 2;
            }
        }
    }
    let mut cap = |v: &Vx, sq: bool, round: bool, side: f64| {
        if hi == lo { return; } let (a, b) = (at(v, hi), at(v, lo)); let (c0, t) = base(hi);
        if sq { out.push((c0.clone(), t.clone(), Geo::Ln(a, b))); }
        if round {
            let c = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0); let rr = m::hypot(a.0 - b.0, a.1 - b.1) / 2.0; let (aa, ab) = (m::atan2(a.1 - c.1, a.0 - c.0), m::atan2(b.1 - c.1, b.0 - c.0));
            let mid = aa + PI / 2.0; let fwd = (m::cos(mid) * v.d.0 + m::sin(mid) * v.d.1) * side > 0.0; out.push((c0, t, Geo::Arc(c, rr, if fwd { aa } else { ab }, if fwd { ab } else { aa })));
        }
    };
    let n = vs.len(); if r.f & 2 != 0 { for v in if closed { &vs[..] } else { &vs[1..n - 1] } { cap(v, true, false, 1.0); } }
    if !closed { if r.oc & 4 == 0 { cap(&vs[0], r.f & 16 != 0, r.f & 64 != 0, -1.0); } if r.oc & 8 == 0 { cap(&vs[n - 1], r.f & 256 != 0, r.f & 1024 != 0, 1.0); } }
    out
}

impl Ml {
    pub fn write(&self, o: &mut Out) {
        let pt = |o: &mut Out, p: P| { o.f64(p.0); o.f64(p.1); };
        o.f64(self.sc); o.f64(self.just); o.f64(self.oc as f64); o.str16(&self.n);
        o.u8(self.flip as u8 | (self.ds.is_some() as u8) << 1 | (self.tc.is_some() as u8) << 2 | (self.a1.is_some() as u8) << 3 | (self.a2.is_some() as u8) << 4);
        if let Some(d) = &self.ds { o.str16(d); } o.f64(self.f as f64); o.f64(self.c); for x in [self.tc, self.a1, self.a2].into_iter().flatten() { o.f64(x); }
        o.u32(self.els.len() as u32); for e in &self.els { o.f64(e.o); o.f64(e.c); o.str16(&e.lt); o.u8(e.tc.is_some() as u8); if let Some(t) = e.tc { o.f64(t); } }
        o.u32(self.v.len() as u32); for v in &self.v { pt(o, v.p); pt(o, v.d); pt(o, v.m); o.u32(v.e.len() as u32); for l in &v.e { o.u32(l.len() as u32); for x in l { o.f64(*x); } } }
        o.u32(self.ents.len() as u32);
        for (c, lt, g) in &self.ents {
            match c { Col::Blk => o.u8(0), Col::N(x) => { o.u8(1); o.f64(*x); } Col::Rgb(x) => { o.u8(2); o.f64(*x); } } o.str16(lt);
            match g {
                Geo::Pl(cl, l) => { o.u8(*cl as u8); o.u32(l.len() as u32); for p in l { pt(o, *p); } } Geo::Ln(a, b) => { o.u8(2); pt(o, *a); pt(o, *b); }
                Geo::Arc(c, r, a, b) => { o.u8(3); pt(o, *c); for x in [r, a, b] { o.f64(*x); } } Geo::Fill(l) => { o.u8(4); o.u32(l.len() as u32); for p in l { pt(o, *p); } }
            }
        }
    }
}
