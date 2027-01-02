//! Hình của kích thước: xếp chữ, mũi tên, đường kích thước, đường gióng như AutoCAD (thẳng, xiên, bán kính, đường kính, góc), phần dung sai, khe DIMBREAK; khung dung sai hình học (FCF).
//! Trước 1.6.160 ở js/entities.js, js/tolerance.js, js/dimbreak.js; trùng từng bit với bản JS cũ (backup/js/dim-js.js).
//!
//! JavaScript gửi biến kiểu đã tính tỉ lệ, hình khối mũi tên và bề rộng chữ (chỉ trình duyệt đo được). `run` (số): 1 kích thước | 2 mũi tên | 3 cắt khe trên hình cho sẵn |
//! 4 các nét ngắt được | 5 khe nằm trên nét nào | 6 khoảng của cung trong khung chữ | 7 khung FCF.
use crate::geo::*;
use crate::spl::Rd;
use std::f64::consts::{PI, SQRT_2};

const INF: f64 = f64::INFINITY;
const O: P = p(0.0, 0.0);
const EX: P = p(1.0, 0.0);
const EY: P = p(0.0, 1.0);
fn add(a: P, b: P) -> P { p(a.x + b.x, a.y + b.y) }
fn mul(a: P, s: f64) -> P { p(a.x * s, a.y * s) }
fn len(a: P) -> f64 { hypot(a.x, a.y) }
fn norm(a: P) -> P { let l = len(a); if l < 1e-9 { O } else { p(a.x / l, a.y / l) } }
fn perp(a: P) -> P { p(-a.y, a.x) }
fn polar(c: P, a: f64, d: f64) -> P { p(c.x + cos(a) * d, c.y + sin(a) * d) }
fn ang(a: P, b: P) -> f64 { atan2(b.y - a.y, b.x - a.x) }
fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }
fn rot(q: P, a: f64) -> P { let (s, c) = (sin(a), cos(a)); p(0.0 + q.x * c - q.y * s, 0.0 + q.x * s + q.y * c) }
fn wrap(d: f64) -> f64 { atan2(sin(d), cos(d)) }
/// Góc đọc xuôi của chữ, có phải lật không
fn readable(r: f64) -> (f64, bool) { let r = norm_ang(r); if r > PI / 2.0 + 1e-6 && r <= PI * 1.5 + 1e-6 { (r - PI, true) } else { (r, false) } }
fn sgn(x: f64, y: f64) -> f64 { if x > 1e-7 || (x > -1e-7 && y > 0.0) { 1.0 } else { -1.0 } }

#[derive(Clone, Copy)]
struct Arc { c: P, r: f64, a1: f64, a2: f64 }
enum Head { T([P; 3]), Dot(P, f64) }
#[derive(Clone, Copy)]
struct Tx { p: P, rot: f64, h: f64, ha: f64, va: f64, s: f64 }
#[derive(Default)]
struct Geom { l: Vec<[P; 2]>, a: Vec<Arc>, h: Vec<Head>, t: Vec<Tx>, xl: Vec<usize>, tm: Option<P>, tu: bool, def: Option<[P; 2]> }
/// Hình khối mũi tên theo đơn vị: điểm chạm ở gốc, thân về phía -X
#[derive(Default)]
struct Shape { l: Vec<[P; 2]>, a: Vec<Arc>, t: Vec<[P; 3]>, d: Vec<f64> }
fn seg(v: &[f64]) -> [P; 2] { [p(v[0], v[1]), p(v[2], v[3])] }
fn arc(v: &[f64]) -> Arc { Arc { c: p(v[0], v[1]), r: v[2], a1: v[3], a2: v[4] } }
impl Shape { fn rd(r: &mut Rd) -> Option<Option<Shape>> { if r.n()? == 0.0 { return Some(None); } Some(Some(Shape { l: r.l(4)?.chunks_exact(4).map(seg).collect(), a: r.l(5)?.chunks_exact(5).map(arc).collect(), t: r.l(6)?.chunks_exact(6).map(|v| [p(v[0], v[1]), p(v[2], v[3]), p(v[4], v[5])]).collect(), d: r.l(1)?.to_vec() })) } }
impl Geom {
    /// Mũi tên (khối q hoặc tam giác đặc): đầu nhọn tại tip, thân ngược hướng d
    fn head(&mut self, q: Option<&Shape>, asz: f64, tip: P, d: P) {
        let Some(q) = q else { let b = sub(tip, mul(d, asz)); let n = mul(perp(d), asz / 6.0); self.h.push(Head::T([tip, add(b, n), sub(b, n)])); return };
        let t = |v: P| p(tip.x + (d.x * v.x - d.y * v.y) * asz, tip.y + (d.y * v.x + d.x * v.y) * asz); let da = atan2(d.y, d.x);
        for l in &q.l { self.l.push([t(l[0]), t(l[1])]); } for a in &q.a { self.a.push(Arc { c: t(a.c), r: a.r * asz, a1: norm_ang(a.a1 + da), a2: norm_ang(a.a2 + da) }); } for v in &q.t { self.h.push(Head::T(v.map(t))); } for r in &q.d { self.h.push(Head::Dot(tip, r * asz)); }
    }
    fn ext(&mut self, a: P, b: P) { self.xl.push(self.l.len()); self.l.push([a, b]); }
    fn put(&self, o: &mut Vec<f64>) {
        let q = |o: &mut Vec<f64>, v: Option<P>| { let w = v.unwrap_or(O); o.extend([v.is_some() as u8 as f64, w.x, w.y]); };
        o.push(self.l.len() as f64); for l in &self.l { o.extend([l[0].x, l[0].y, l[1].x, l[1].y]); } o.push(self.a.len() as f64); for a in &self.a { o.extend([a.c.x, a.c.y, a.r, a.a1, a.a2]); }
        o.push(self.h.len() as f64); for h in &self.h { match h { Head::T(v) => { o.push(0.0); for v in v { o.extend([v.x, v.y]); } } Head::Dot(c, r) => o.extend([1.0, c.x, c.y, *r, 0.0, 0.0, 0.0]) } }
        o.push(self.t.len() as f64); for t in &self.t { o.extend([t.p.x, t.p.y, t.rot, t.h, t.ha, t.va, t.s]); } o.push(self.xl.len() as f64); o.extend(self.xl.iter().map(|&i| i as f64)); q(o, self.tm); o.push(self.tu as u8 as f64); q(o, self.def.map(|d| d[0])); q(o, self.def.map(|d| d[1]));
    }
}
struct Dim {
    dt: u8, p1: P, p2: P, p3: P, c: P, r: f64, a1: f64, a2: f64, rot: f64, ob: f64, tp: Option<P>, q1: Option<P>, q2: Option<P>, rt: bool, ta: f64, w: f64, asz: f64, dle: f64, exo: f64, exe: f64, gap: f64, th: f64, tick: bool, full: [bool; 2],
    tad: f64, hide: [bool; 2], just: u8, fit: f64, tix: bool, tm: u8, tofl: bool, soxd: bool, tih: bool, toh: bool, sd: [bool; 2], sh: [Option<Shape>; 2],
}
impl Dim {
    fn rd(r: &mut Rd) -> Option<Dim> {
        fn o(r: &mut Rd) -> Option<Option<P>> { let b = r.n()? != 0.0; let q = r.p()?; Some(if b { Some(q) } else { None }) } macro_rules! b { () => { r.n()? != 0.0 } }
        Some(Dim { dt: r.n()? as u8, p1: r.p()?, p2: r.p()?, p3: r.p()?, c: r.p()?, r: r.n()?, a1: r.n()?, a2: r.n()?, rot: r.n()?, ob: r.n()?, tp: o(r)?, q1: o(r)?, q2: o(r)?, rt: b!(), ta: r.n()?, w: r.n()?, asz: r.n()?, dle: r.n()?, exo: r.n()?, exe: r.n()?, gap: r.n()?, th: r.n()?, tick: b!(), full: [b!(), b!()],
            tad: r.n()?, hide: [b!(), b!()], just: r.n()? as u8, fit: r.n()?, tix: b!(), tm: r.n()? as u8, tofl: b!(), soxd: b!(), tih: b!(), toh: b!(), sd: [b!(), b!()], sh: [Shape::rd(r)?, Shape::rd(r)?] })
    }
    fn dir(&self) -> P { if self.dt == 1 { let d = norm(sub(self.p2, self.p1)); if len(d) < 0.5 { EX } else { d } } else { p(cos(self.rot), sin(self.rot)) } }
}
/// Xếp chữ và mũi tên như AutoCAD → (chữ ở trong, mũi tên ở trong). l: khoảng giữa hai đường gióng, w: chữ + hai khe, a: cỡ mũi tên, g2: phần hở thêm hai mũi tên cần; full: ký hiệu không cần chỗ; tot: chỗ chữ chiếm khi xếp chung với mũi tên;
/// sep: chữ và mũi tên tranh nhau một chỗ. DIMTIX: chữ luôn ở trong; DIMATFIT 0: cả hai ra ngoài, 1: mũi tên ra trước, 2: chữ ra trước, 3: cách vừa nhất
fn fit(d: &Dim, l: f64, w: f64, g2: f64, full: bool, sep: bool, tot: f64) -> (bool, bool) {
    let a = d.asz; let eps = 1e-9 * (1.0 + l); let tf = l >= w - eps; let af = full || l >= 2.0 * a + g2 - eps; if if sep { tf && l >= tot + (if full { 0.0 } else { 2.0 * a }) - eps } else { tf && af } { return (true, true); }
    if d.tix { return (true, full); } let (t, o) = ((true, full), (false, af)); if d.fit == 0.0 { (false, full) } else if d.fit == 1.0 { if tf { t } else { (false, full) } } else if d.fit == 2.0 { o } else if tf && (!af || w > 2.0 * a || (sep && full)) { t } else { o }
}
/// Chữ đặt tay vẽ sau đường kích thước
enum Place { No, Put(P, bool), Turn { k: P, x: P, hr: f64, half: f64, at: Option<P> }, Land { k: P, x: P, hk: f64, l: f64 }, Lead { m: P, k0: P, x: P, hk: f64 } }
struct Cx<'a> { d: &'a Dim, g: Geom, ct: f64, sat: f64, hh: f64, cut: [f64; 2] }
impl Cx<'_> {
    fn text(&mut self, p: P, rot: f64, va: f64) { let h = self.d.th; self.g.t.push(Tx { p, rot, h, ha: 1.0, va, s: 0.0 }); }
    fn line(&mut self, a: P, b: P) { self.g.l.push([a, b]); }
    fn arrow(&mut self, tip: P, dir: P, end: usize) {
        let d = self.d; let dir = norm(dir); if d.tick && d.dt == 4 { self.g.head(None, 2.0 * d.asz, tip, dir); } // kích thước góc không có gạch chéo: AutoCAD vẽ mũi tên đặc dài gấp đôi DIMTSZ
        else if d.tick { let q = mul(norm(rot(dir, PI / 4.0)), d.asz * SQRT_2); self.line(sub(tip, q), add(tip, q)); } else { self.g.head(d.sh[end].as_ref(), d.asz, tip, dir); }
    }
    /// Khoảng nâng chữ nằm trên (DIMTAD 4: dưới) đường
    fn lift(&self) -> f64 { if self.d.tad == 4.0 { -self.d.gap - self.d.th } else { self.d.gap } }
    /// Ô chữ nằm ngang (rộng w, cao hh) trên đường hướng d → (bề dài cần có để chữ vừa, phần đường bị chữ che)
    fn flat(&self, d: P, w: f64) -> (f64, f64) { let c = (d.x * self.ct + d.y * self.sat).abs(); let q = (d.y * self.ct - d.x * self.sat).abs(); (w * c + self.hh * q, (if c > 1e-9 { w / c } else { INF }).min(if q > 1e-9 { self.hh / q } else { INF })) }
    /// Chữ nối từ điểm k theo hướng d (up: phía trên chữ): DIMTAD khác 0: nằm trên đoạn dài hk + l (l 0: không vẽ), chữ cách k một đoạn hk; DIMTAD 0: đứng sau đoạn dài hk
    fn land(&mut self, k: P, d: P, up: P, rot: f64, w: f64, hk: f64, l: f64) {
        let q = add(k, mul(d, hk)); let c = add(q, mul(d, w / 2.0)); let tad = self.d.tad != 0.0; if self.d.rt { if hk != 0.0 { self.line(k, q); } self.text(c, self.d.ta, 2.0); return; }
        if (if tad { l } else { hk }) != 0.0 { self.line(k, if tad { add(k, mul(d, hk + l)) } else { q }); } if tad { let f = self.lift(); self.text(add(c, mul(up, f)), rot, 0.0); } else { self.text(c, rot, 2.0); }
    }
    /// DIMJUST 3, 4: chữ dọc theo đường gióng (tới điểm d trên đường kích thước, hướng w), ở phía ngược chiều đọc ur của đường kích thước; đường gióng kéo dài hết chữ
    fn side(&mut self, d: P, w: P, ur: P, wt: f64, x1: f64, ex: f64) {
        let (exe, gap, th, tad) = (self.d.exe, self.d.gap, self.d.th, self.d.tad); let q = readable(atan2(w.y, w.x)).0; let u = p(-sin(q), cos(q)); let c = add(d, mul(w, exe + wt / 2.0)); if tad == 0.0 || self.d.rt { self.text(c, if self.d.rt { self.d.ta } else { q }, 2.0); return; }
        self.g.ext(add(d, mul(w, ex)), add(d, mul(w, x1))); let below = (dot(u, ur) > 0.0) != (tad == 4.0); if ex != exe { self.text(add(c, mul(ur, (if tad == 4.0 { 1.0 } else { -1.0 }) * (gap + 0.51 * th))), q, 2.0); return; } // đường gióng nghiêng: chữ lùi theo phương đường kích thước
        self.text(add(c, mul(u, if below { -gap - 1.02 * th } else { gap })), q, 0.0);
    }
    /// Chữ xoay ở cuối đường dẫn: quay quanh mép chữ phía đường dẫn
    fn tilt(&mut self, k: P, x: P, hk: f64, wt: f64) { let gap = self.d.gap; let w = (wt - 2.0 * gap) / 2.0 * x.x; self.line(k, add(k, mul(x, if self.d.tad != 0.0 { hk + wt } else { hk }))); self.text(p(k.x + x.x * (hk + gap) + w * self.ct, k.y + w * self.sat), self.d.ta, 2.0); }

    fn linear(&mut self) {
        let d = self.d; let (asz, gap, th, exe, tick, tad, ta, rt) = (d.asz, d.gap, d.th, d.exe, d.tick, d.tad != 0.0, d.ta, d.rt); let u = d.dir(); let n = perp(u);
        let w = if d.ob == 0.0 { n } else { let v = p(cos(d.ob), sin(d.ob)); let c = dot(v, n); if c.abs() < 1e-3 { n } else { mul(v, 1.0 / c) } }; let wk = len(w); let d1 = add(d.p1, mul(w, dot(sub(d.p3, d.p1), n))); let d2 = add(d.p2, mul(w, dot(sub(d.p3, d.p2), n)));
        for (i, (q, e)) in [(d.p1, d1), (d.p2, d2)].into_iter().enumerate() { let v = sub(e, q); let l = len(v); if l < 1e-9 || d.hide[i] { continue; } let vn = mul(v, 1.0 / l); self.g.ext(add(q, mul(vn, (d.exo * wk).min(l))), add(e, mul(vn, exe * wk))); }
        let meas = dist(d1, d2); let u1 = if meas > 1e-9 { norm(sub(d1, d2)) } else { mul(u, -1.0) }; let v = mul(u1, -1.0); let at = |t: f64| add(d1, mul(v, t)); let rr = readable(atan2(u.y, u.x)).0; let up = p(-sin(rr), cos(rr)); let along = p(cos(rr), sin(rr));
        let wt = d.w + 2.0 * gap; let fu = d.full[0] && d.full[1]; let tm = d.tm; let hz = v.y.abs() < 1e-6; let tih = rt || (d.tih && !hz); let toh = rt || (d.toh && !hz); let fl = self.flat(v, wt); let wx = if tih { fl.1 } else { wt }; let sep = tih || !tad;
        let (mut ft, mut fa) = fit(d, meas, if tih { fl.0 } else { wt }, 2.0 * gap, fu, sep, wx + 2.0 * gap); let af = fu || meas >= 2.0 * asz + 2.0 * gap - 1e-9 * (1.0 + meas); let j = if d.tp.is_some() { 0 } else { d.just }; let j3 = j == 3 || j == 4; let sdv = if j3 { [false; 2] } else { d.sd }; let sd = sdv[0] || sdv[1]; let back = if sdv[1] { j != 1 } else { j == 1 }; if j3 { ft = true; fa = af; }
        let off = if fa && !tick { asz } else { 2.0 * asz }; let mut tc = if ft || tm != 0 { meas / 2.0 } else if back { -off - wt / 2.0 } else { meas + off + wt / 2.0 }; let mut brk = sep && ft && !j3; let mut lvl = if ft { tih } else { toh }; // lvl: chữ nằm ngang; tc: tâm chữ dọc đường kích thước
        let (mut lo, mut hi) = (0.0, meas); if !ft && tm == 0 { let x = off + if tad && !toh { wt } else { 0.0 }; if back { lo = -x; } else { hi = meas + x; } } // đường kích thước kéo ra ngoài tới hết chữ
        if ft && (j == 1 || j == 2) { let x = (meas / 2.0).min((if tick { 2.0 * asz } else { asz }) + (if sd && !sep { 0.0 } else { gap }) + wx / 2.0); tc = if j == 1 { x } else { meas - x }; }
        let mut pos = if ft { 0 } else { 3 }; let mut open = sep; let mut place = Place::No; let hook = v.y.abs() > sin(PI / 12.0); // pos: chữ đặt tay nằm trên đường kích thước (0), cùng hàng ở ngoài (1), nơi khác (2); 3: chữ tự ra ngoài. open: đường kích thước chừa chỗ chữ
        let put = |s: &mut Self, q: P, l: bool| if tad && !l && tm != 2 { let f = s.lift(); s.text(add(q, mul(up, f)), rr, 0.0); } else { s.text(q, if l { ta } else { rr }, 2.0); };
        if let Some(tp) = d.tp { // DIMTMOVE 0: đường kích thước đi theo chữ; 1: chữ rời đường kích thước thì có đường dẫn; 2: chữ để tự do
            let q = sub(tp, d1); let y = dot(q, up); tc = dot(q, v); let inn = tc >= 0.0 && tc <= meas; let over = !tad || tm == 2; ft = true; fa = af; lvl = if inn { tih } else { toh }; brk = false; lo = 0.0; hi = meas;
            let w2 = if lvl { fl.1 } else { wt } / 2.0; let near = y.abs() < self.hh / 2.0; let on = if tm == 2 { near } else { tm == 0 || y.abs() <= asz + gap }; self.g.tm = Some(tp); self.g.tu = true; pos = if !on { 2 } else if inn { 0 } else { 1 }; open = (over || lvl) && (tm == 0 || near);
            if inn && on {
                if (over || lvl) && (tm == 0 || near) { if !fu && (tc - w2 < asz - 1e-9 || tc + w2 > meas - asz + 1e-9) { fa = false; } brk = tc - w2 >= 0.0 && tc + w2 <= meas && (tm == 0 || fa); if tick && !brk { self.line(at(0.0), at(-2.0 * asz)); self.line(at(meas), at(meas + 2.0 * asz)); } }
                place = Place::Put(if tm != 0 { tp } else { at(tc) }, lvl);
            } else if tm == 2 { place = Place::Put(tp, lvl); }
            else if on { // chữ ở ngoài, cùng hàng: đường kích thước kéo tới chữ; chữ không lấn vào mũi tên
                let sg = if tc < 0.0 { -1.0 } else { 1.0 }; let t0 = if sg < 0.0 { 0.0 } else { meas }; if !fu && d.fit < 2.0 { fa = false; } let o2 = if fa && !tick { asz } else { 2.0 * asz }; let hk = if tad || !hook { 0.0 } else { asz }; let xh = p(sgn(v.x * sg, v.y * sg), 0.0); let hr = if rt && tm == 0 && d.toh && hook { asz } else { 0.0 };
                let fx = if hr != 0.0 { self.flat(xh, wt).1 } else { fl.1 }; let fr = if rt { if tm != 0 { wt / 2.0 } else { (hr + fx / 2.0) * v.x.abs() } } else { 0.0 }; let half = if rt { if tm != 0 { fl.1 / 2.0 } else { fr } } else if toh { (hk + wt / 2.0) * v.x.abs() } else { wt / 2.0 }; let x = ((tc - t0) * sg).max(o2 + half);
                let k = t0 + sg * if rt { x - fr } else if toh { x - half } else { x + if tad { wt } else { -wt } / 2.0 }; if sg < 0.0 { lo = f64::min(0.0, k); } else { hi = meas.max(k); } tc = t0 + sg * x;
                place = if rt { Place::Turn { k: at(k), x: xh, hr, half: fx / 2.0, at: if tm != 0 { Some(at(tc)) } else { None } } } else if toh { Place::Land { k: at(k), x: xh, hk, l: if hook { wt - gap } else { 0.0 } } } else { self.g.tm = Some(at(tc)); Place::Put(at(tc), false) };
            } else { // đường dẫn từ giữa đường kích thước tới chữ
                let m = at(meas / 2.0); let q = sub(tp, m); let x = if toh || rt { p(if q.x > -1e-9 { 1.0 } else { -1.0 }, 0.0) } else { mul(along, if q.x * cos(rr) + q.y * sin(rr) > -1e-9 { 1.0 } else { -1.0 }) }; let hk = if tad { 0.0 } else { 2.0 * gap }; place = Place::Lead { m, k0: sub(tp, mul(x, gap + hk)), x, hk };
            }
        }
        let w2 = if lvl { fl.1 } else { wt } / 2.0;
        // đoạn đường kích thước, chừa chỗ chữ khi chữ nằm trên đường; chữ che hết thì vẽ cả đoạn
        let dl = |s: &mut Self, a: f64, b: f64, inner: bool| { if b - a < 1e-9 { return; } let (x0, x1) = (tc - w2, tc + w2); if !brk || !inner || x1 <= a || x0 >= b || (x0 <= a && x1 >= b) { s.line(at(a), at(b)); return; } if x0 - a > 1e-9 { s.line(at(a), at(x0)); } if b - x1 > 1e-9 { s.line(at(x1), at(b)); } };
        if sd { if !(sdv[0] && sdv[1]) { // DIMSD1, DIMSD2: chỉ còn nửa đường kích thước phía mũi tên kia, tới sát chữ. Tính như thể nửa còn lại ở cuối (t = meas), nửa kia thì đối xứng
            let r = sdv[0]; let e = r as usize; let c = self.cut[e]; let x0 = if r { tc - w2 } else { meas - tc - w2 }; let x1 = x0 + 2.0 * w2; let (h, l) = if r { (hi, lo) } else { (meas - lo, meas - hi) }; let (dd, nd) = if r { (d2, u1) } else { (d1, v) };
            let put = |s: &mut Self, a: f64, b: f64| if b - a > 1e-9 { if r { s.line(at(a), at(b)); } else { s.line(at(meas - b), at(meas - a)); } }; let own = x0 + w2 > meas;
            let mut a = if pos == 0 { if open { x1 } else { x0 } } else if tm == 1 { 0.0 } else if (pos == 1 || (pos == 3 && tm == 0)) && !own { if tm != 0 { meas } else { l } } else if pos == 3 { if fa { meas / 2.0 } else { meas } } else { meas - 2.0 * asz }; if a != l { a = a.max(0.0); }
            if fa { put(self, a, meas - c); if tick && d.dle != 0.0 { self.line(dd, sub(dd, mul(nd, d.dle))); } self.arrow(dd, mul(nd, -1.0), e); }
            else { if !(d.tix && d.soxd && d.tp.is_none()) { put(self, meas + c, meas + 2.0 * asz); self.arrow(dd, nd, e); } if !(pos == 0 && open) { put(self, a, meas); } } if h > meas { put(self, meas, h); }
        } } else if fa {
            dl(self, self.cut[0], meas - self.cut[1], true); if hi > meas { dl(self, meas, hi, false); } if lo < 0.0 { dl(self, lo, 0.0, false); }
            if tick && d.dle != 0.0 { self.line(add(d1, mul(u1, d.dle)), d1); self.line(d2, sub(d2, mul(u1, d.dle))); } self.arrow(d1, u1, 0); self.arrow(d2, mul(u1, -1.0), 1);
        } else {
            let bare = d.tix && d.soxd && d.tp.is_none(); // DIMSOXD: bỏ mũi tên không đủ chỗ
            if !bare { dl(self, (-2.0 * asz).min(lo), -self.cut[0], false); dl(self, meas + self.cut[1], (meas + 2.0 * asz).max(hi), false); self.arrow(d1, v, 0); self.arrow(d2, u1, 1); } if d.tofl || bare { dl(self, 0.0, meas, true); }
        }
        if tick && sep && ft && d.tp.is_none() && !j3 && !sd && !d.soxd && meas < wx + 2.0 * gap { dl(self, -2.0 * asz, 0.0, false); dl(self, meas, meas + 2.0 * asz, false); }
        match place {
            Place::Put(q, l) => put(self, q, l),
            Place::Turn { k, x, hr, half, at } => { let q = add(k, mul(x, hr)); if hr != 0.0 { self.line(k, q); } let m = at.unwrap_or_else(|| add(q, mul(x, half))); self.g.tm = Some(m); put(self, m, true); }
            Place::Land { k, x, hk, l } => { self.land(k, x, EY, 0.0, wt, hk, l); self.g.tm = Some(add(k, p(x.x * (hk + wt / 2.0), 0.0))); }
            Place::Lead { m, k0, x, hk } => { self.line(m, k0); if rt { self.tilt(k0, x, hk, wt); } else { self.land(k0, x, if toh { EY } else { up }, if toh { 0.0 } else { rr }, wt, hk, wt); } }
            Place::No => if j3 { let (e, q) = if j == 3 { (d1, d.p1) } else { (d2, d.p2) }; let w = sub(e, q); self.side(e, if len(w) > 1e-9 { norm(w) } else { up }, along, wt, exe * wk + wt, exe * wk); }
            else if !ft && tm != 0 { // DIMTMOVE 1: chữ có đường dẫn; 2: chữ nằm trên, không đường dẫn. Chữ ở phía con trỏ; phía dưới chữ thì lùi thêm một chiều cao chữ
                let h = d.toh || rt; let sd = if dot(sub(d.p3, d.p1), up) < -1e-9 { -1.0 } else { 1.0 }; let d0 = (if h { exe + 0.5 * gap + 1.022 * th } else { exe + 1.5 * gap + 0.51 * th }) + if sd < 0.0 { 1.022 * th } else { 0.0 }; let dd = asz.max(d0);
                let n = mul(up, sd); let m0 = at(meas / 2.0); let m = add(m0, mul(n, dd)); let rd = if h { p(sgn(n.x, 1.0), 0.0) } else { along }; let uu = if h { EY } else { up }; let rot = if h { ta } else { rr };
                if tm == 2 { self.text(m, rot, 2.0); } else {
                    let k0 = if h { m } else { add(m, mul(rd, 0.3 * dd)) }; let hk = if tad { 0.0 } else { 2.0 * gap }; if rt { self.line(m0, k0); self.tilt(k0, rd, hk, wt); } else if toh || d0 >= asz + gap { self.line(m0, k0); self.land(k0, rd, uu, rot, wt, hk, wt); }
                    else { let t = add(k0, mul(rd, hk + gap)); let f = self.lift(); self.g.t.push(Tx { p: if tad { add(t, mul(uu, f)) } else { t }, rot, h: th, ha: if tad { 1.0 } else { 1.0 }, va: if tad { 0.0 } else { 2.0 }, s: 0.0 }); } // mũi tên lớn: AutoCAD bỏ đường dẫn
                }
            } else if !ft && rt { // chữ xoay ở ngoài: luôn nối theo phương ngang; DIMTOH: thêm đoạn ngang khi đường kích thước nghiêng trên 15°
                let h2 = d.toh && hook; let x = p(if back { -sgn(v.x, v.y) } else { sgn(v.x, v.y) }, 0.0); let k = at(if back { lo } else { hi }); let q = if h2 { add(k, mul(x, asz)) } else { k }; if h2 { self.line(k, q); } let f = if h2 { self.flat(x, wt).1 } else { fl.1 }; self.text(add(q, mul(x, f / 2.0)), ta, 2.0);
            } else if !ft && toh { self.land(at(if back { lo } else { hi }), p(if back { -sgn(v.x, v.y) } else { sgn(v.x, v.y) }, 0.0), EY, 0.0, wt, if tad || !hook { 0.0 } else { asz }, if hook { wt - gap } else { 0.0 }); } // nghiêng dưới 15°: không có đoạn ngang
            else if tad && !lvl { let f = self.lift(); self.text(add(at(tc), mul(up, f)), rr, 0.0); } else { self.text(at(tc), if lvl { ta } else { rr }, 2.0); },
        }
        if sdv[0] && sdv[1] { let n = self.g.xl.len(); self.g.l.truncate(n); } self.g.def = Some([d1, d2]); // ẩn cả hai nửa: chỉ còn chữ và đường gióng
    }

    /// Bán kính, đường kính (đo từ AutoCAD 2027). Mọi số đo t tính từ tâm dọc theo hướng tâm → điểm đặt chữ
    fn radial(&mut self) {
        let d = self.d; let (asz, gap, th, r, ta, rt) = (d.asz, d.gap, d.th, d.r, d.ta, d.rt); let dia = d.dt == 3; let tp = d.tp.unwrap_or(O); let v = sub(tp, d.c); let ds = len(v); let u = if ds > 1e-9 { mul(v, 1.0 / ds) } else { EX }; let nu = mul(u, -1.0); let at = |t: f64| add(d.c, mul(u, t));
        let a = if d.tick { 2.0 * asz } else { asz }; let fu = d.full[1] && (!dia || d.full[0]); let tad = !rt && d.tad != 0.0; let w = d.w; let wt = w + 2.0 * gap; let hz = u.y.abs() < 1e-6; let tih = rt || (d.tih && !hz); let toh = rt || (d.toh && !hz); let hook = u.y.abs() > sin(PI / 12.0); // đường tâm nghiêng dưới 15°: không có đoạn ngang
        let hd = p(if u.x > 1e-7 || (u.x > -1e-7 && u.y > 0.0) { 1.0 } else { -1.0 }, 0.0); let rr = readable(atan2(u.y, u.x)).0; let up = p(-sin(rr), cos(rr)); let lo = if dia { -r } else { 0.0 }; let cut = self.cut; let c1 = cut[1].min(r); let c0 = if dia { cut[0].min(r) } else { 0.0 }; let lift = if !rt { self.lift() } else { gap };
        let ln = |s: &mut Self, a: f64, b: f64| if b - a > 1e-9 { s.line(at(a), at(b)); }; let along = |s: &mut Self, t: f64| if tad { s.text(add(at(t), mul(up, lift)), rr, 0.0); } else { s.text(at(t), rr, 2.0); };
        // chữ nằm ngang, nối từ điểm t: on 1, 2: nằm trên đoạn ngang (2: đường tâm gần ngang thì không vẽ đoạn này); 0: đứng sau đoạn ngang dài bằng mũi tên
        let level = |s: &mut Self, t: f64, dir: P, on: u8, near: f64| {
            let k = at(t); s.g.tm = Some(if hook { add(k, mul(dir, wt / 2.0 + if on != 0 { 0.0 } else { a })) } else { k }); if on != 0 { if hook || on == 1 { s.line(k, add(k, mul(dir, w + gap))); } s.text(add(add(k, mul(dir, wt / 2.0)), mul(EY, lift)), 0.0, 0.0); return; }
            if rt && near != 0.0 { let m = add(k, mul(dir, near / 2.0)); s.g.tm = Some(m); s.text(m, ta, 2.0); return; } let q = if hook { add(k, mul(dir, a)) } else { k }; if hook { s.line(k, q); } s.text(add(q, mul(dir, wt / 2.0)), ta, 2.0);
        };
        let ina = |s: &mut Self| { s.arrow(at(r), u, 1); if dia { s.arrow(at(-r), nu, 0); } }; let outa = |s: &mut Self| s.arrow(at(r), nu, 1); let far = |s: &mut Self, z: f64| if dia { s.arrow(at(-r), u, 0); ln(s, -z, -r - cut[0]); }; // mũi tên phía bên kia, lật ra ngoài
        if d.tm == 2 { // chữ để tự do, không đường dẫn
            let (x0, x1) = (ds - wt / 2.0, ds + wt / 2.0); let all = x0 <= lo && x1 >= r; let on = |a: f64, b: f64| x1 > a && x0 < b; let out = !all && !fu && (on(if dia { r - a } else { r }, r + gap) || on(if dia { lo - gap } else { lo }, lo + a));
            if out { outa(self); ln(self, r + cut[1], r + 2.0 * a); far(self, r + 2.0 * a); ln(self, lo, r); } else { ina(self); if all || x0 >= r { ln(self, lo + c0, r - c1); } else { ln(self, lo + c0, x0); ln(self, x1, r - c1); } } self.g.tm = Some(tp); self.g.tu = true; self.text(tp, if if ds > r { toh } else { tih } { ta } else { rr }, 2.0); return;
        }
        if d.fit == 3.0 || d.tm == 1 { // chữ theo con trỏ
            let drop = if u.y < 0.0 && d.tad != 0.0 { 1.02 * th } else { 0.0 }; // hướng xuống: chữ ngang nằm trên đoạn ngang, lùi thêm để không đè mũi tên
            if ds <= r && !d.tix { self.g.tu = true; self.arrow(at(r), u, 1); if tih { let k = ds.min(r - 2.0 * a - drop); ln(self, k, r - cut[1]); level(self, k, mul(hd, -1.0), 0, 0.0); return; } let t = ds.min(r - 2.0 * a - wt / 2.0); ln(self, t + if tad { -wt } else { wt } / 2.0, r - cut[1]); along(self, t); self.g.tm = Some(at(t)); return; }
            outa(self); if d.tofl { ln(self, lo, r); far(self, if fu { r } else { r + 2.0 * a }); } let d0 = if d.tix { 0.0 } else { ds };
            if if d.tix { tih } else { toh } { let k = d0.max(r + 2.0 * a + drop); self.g.tu = !d.tix && d0 > r + 2.0 * a + drop; ln(self, r + cut[1], k); level(self, k, hd, (tad && !d.tix) as u8, 0.0); if d.tix { self.g.tm = None; } return; }
            let t = d0.max(r + 2.0 * a + wt / 2.0); ln(self, r + cut[1], t + if tad { wt } else { -wt } / 2.0); along(self, t); if !d.tix { self.g.tm = Some(at(t)); self.g.tu = d0 > r + 2.0 * a + wt / 2.0; } return;
        }
        // DIMATFIT 0, 1, 2
        let l = r - lo; let sep = tih || !tad; let (ca, sa) = (cos(ta), sin(ta)); let wx = if tih { (wt / (u.x * ca + u.y * sa).abs()).min((1.045 * th + 2.0 * gap) / (u.y * ca - u.x * sa).abs()) } else { wt }; let ge = |x: f64| l >= x - 1e-9 * (1.0 + l); // wx: phần đường kích thước bị chữ che
        let fa = fu || ge(if dia { 2.0 } else { 1.0 } * a + 2.0 * gap); let both = if sep { ge(wx + if fu { 0.0 } else if dia { 2.0 * a + 2.0 * gap } else { 3.0 * a }) } else { ge(wt) && fa }; let semi = !both && sep && !dia && !fu && ge(wx + a + 2.0 * gap);
        let tin = both || semi || d.tix || (d.fit == 1.0 && ge(if tih && !fu && !rt { wx + a + 2.0 * gap } else { wx })); let ain = both || (!semi && if tin { fu } else { d.fit == 2.0 && fa });
        if tin {
            let t = if dia { 0.0 } else { (if (both && !fu) || semi { r - a } else { r }) / 2.0 }; let x = lo + if ain { c0 } else { 0.0 }; let b = r - if ain { c1 } else { 0.0 }; if ain { ina(self); } else { outa(self); ln(self, r + cut[1], r + 2.0 * a); far(self, r + 2.0 * a); }
            if ain || d.tofl { if sep { ln(self, x, x.max(t - wx / 2.0)); ln(self, b.min(t + wx / 2.0), b); } else { ln(self, x, b); } } if tih { self.text(at(t), ta, 2.0); } else { along(self, t); } return;
        }
        if ain { ina(self); ln(self, lo + c0, r - c1); } else { outa(self); if d.tofl { ln(self, lo, r); far(self, r + if fu { a } else { 2.0 * a }); } }
        let k = r + if ain { a } else { 2.0 * a }; let k0 = r + if ain { 0.0 } else { cut[1] }; if toh { ln(self, k0, k); level(self, k, hd, if tad { 2 } else { 0 }, if rt { wx } else { 0.0 }); } else { ln(self, k0, k + if tad { wt } else { 0.0 }); along(self, k + wt / 2.0); } self.g.tm = None; // tâm chữ
    }

    fn angular(&mut self) {
        let d = self.d; let (asz, gap, th, r, c, ta, rt, tick, tad) = (d.asz, d.gap, d.th, d.r, d.c, d.ta, d.rt, d.tick, d.tad != 0.0); let (ea, eb) = (d.a1, d.a2); let sw = sweep(ea, eb); let hh = self.hh;
        for (i, (a, q)) in [(ea, d.q1), (eb, d.q2)].into_iter().enumerate() { let dq = q.map_or(0.0, |q| dist(c, q)); if r > dq + 1e-9 && !d.hide[i] { self.g.ext(polar(c, a, dq + d.exo), polar(c, a, r + d.exe)); } }
        let hf = [0, 1].map(|i| if self.cut[i] != 0.0 && asz < r { asin(asz / 2.0 / r) } else { 0.0 }); // khối mũi tên: đuôi nằm trên cung, cung cắt ngắn đúng dây cung cỡ mũi tên
        let wt = d.w + 2.0 * gap; let fu = d.full[0] && d.full[1]; let am = ea + sw / 2.0; let tih = rt || (d.tih && cos(am).abs() > 1e-6); let sep = tih || !tad; let wn = if sep { (if tih { self.flat(p(-sin(am), cos(am)), wt).0 } else { wt }) + 2.0 * gap } else { wt }; let (mut ft, mut fa) = fit(d, r * sw, wn, 0.0, fu, true, wn);
        let j = if d.tp.is_some() { 0 } else { d.just }; let j3 = j == 3 || j == 4; let sd = if j3 { [false; 2] } else { d.sd }; let sd2 = d.sd[0] && d.sd[1]; let both = r * sw >= wn + (if fu { 0.0 } else { 2.0 * asz }) - 1e-9 * (1.0 + r * sw); let mut hw = [0.0; 2]; let mut at = am; // hw: góc bị chữ che ở hai bên; mũi tên phải ra ngoài thì cung không ngắt; at: góc của tâm chữ
        let bx = |q: P, l: bool, ro: f64| -> Option<[f64; 2]> { // khoảng góc của cung (tính từ am) nằm trong ô chữ tâm q; chữ dọc theo cung: chỉ xét bề rộng
            let q = rot(sub(c, q), -ro); let h = if l { hh / 2.0 } else { r * 0.9 }; let mut out: Vec<f64> = vec![]; let mut add = |t: f64| { let (x, y) = (q.x + r * cos(t), q.y + r * sin(t)); if x.abs() <= wt / 2.0 + 1e-6 && y.abs() <= h + 1e-6 { out.push(wrap(t + ro - am)); } };
            for k in [-1.0, 1.0] { let a = acos((k * wt / 2.0 - q.x) / r); let b = asin((k * h - q.y) / r); if a == a { add(a); add(-a); } if b == b { add(b); add(PI - b); } } if out.len() > 1 { Some([out.iter().fold(INF, |a, b| a.min(*b)), out.iter().fold(-INF, |a, b| a.max(*b))]) } else { None }
        };
        let cover = |h: Option<[f64; 2]>, cut: bool, fa: &mut bool, hw: &mut [f64; 2]| { let z = sw / 2.0; let a0 = 2.0 * asin(f64::min(1.0, asz / 2.0 / r)); let Some(h) = h else { return }; if h[1] <= -z || h[0] >= z { return; } if !fu && (h[0] < a0 - z - 1e-9 || h[1] > z - a0 + 1e-9) { *fa = false; } if cut && *fa && h[0] >= -z && h[1] <= z { *hw = [-h[0], h[1]]; } }; // chữ đè lên mũi tên: mũi tên ra ngoài, cung không ngắt
        let af = fu || r * sw >= 2.0 * asz + 2.0 * gap - 1e-9; let (mut away, mut rho) = (0, r); let mut place: Option<(P, f64, f64)> = None; let mut lead = None; let lift = self.lift();
        if let Some(tp) = d.tp { // DIMTMOVE 0: cung đi qua chữ; 1: chữ nằm ngang, rời cung thì có đường dẫn; 2: chữ để tự do
            let tm = d.tm; let a = ang(c, tp); let phi = wrap(a - am); let inn = phi.abs() <= sw / 2.0; let rh = dist(c, tp); let rr = readable(a - PI / 2.0); self.g.tm = Some(tp); self.g.tu = true; ft = true; fa = af; at = am + phi; if !inn { away = 1; } if tm != 0 { rho = rh; }
            if tm == 0 { let l = rt || if inn { d.tih } else { d.toh }; let q = polar(c, a, r); if inn { cover(bx(q, l, if l { ta } else { rr.0 }), l || !tad, &mut fa, &mut hw); } place = Some(if tad && !l { (polar(c, a, r + if rr.1 { -1.0 } else { 1.0 } * lift), rr.0, 0.0) } else { (q, if l { ta } else { rr.0 }, 2.0) }); }
            else if tm == 2 || (rh - r).abs() <= asz + gap { let l = rt || tm == 1; if l || (rh - r).abs() < hh / 2.0 { cover(bx(tp, l, if l { ta } else { rr.0 }), true, &mut fa, &mut hw); } place = Some((tp, if l { ta } else { rr.0 }, 2.0)); }
            else { away = 2; let m = polar(c, am, r); let x = if m.x >= tp.x { 1.0 } else { -1.0 }; let q = p(tp.x + x * wt / 2.0, tp.y); let k = p(q.x + x * asz, q.y); lead = Some([m, k, q]); place = Some((tp, ta, 2.0)); }
        } else if j3 { ft = true; fa = af; }
        else if ft && both && (j == 1 || j == 2) { // DIMJUST 1, 2: cạnh đầu, cuối cung (AutoCAD tính từ đầu ngược chiều kim đồng hồ)
            let e = 2.0 * asin(f64::min(1.0, (if tick { 0.0 } else { asz / 2.0 }) / r)) + if tih { (wn / 2.0 + gap) / r } else { 2.0 * asin(f64::min(1.0, wt / 4.0 / r)) + if sep { 2.0 * gap / r } else { 0.0 } }; at = am + f64::max(0.0, sw / 2.0 - e) * if j == 1 { 1.0 } else { -1.0 };
            if sep { if let Some(h) = bx(polar(c, at, r), tih, if tih { ta } else { readable(at - PI / 2.0).0 }) { hw = [-h[0], h[1]]; } }
        } else if sep && ft && both {
            if !tih { hw = [wt / 2.0 / r; 2]; } else { // cung cắt bốn cạnh ô chữ nằm ngang
                let a0 = am - ta; let o = polar(O, a0, r); let mut hit = [INF; 2]; let mut add = |t: f64| { if !((r * cos(t) - o.x).abs() <= wt / 2.0 + 1e-6 && (r * sin(t) - o.y).abs() <= hh / 2.0 + 1e-6) { return; } let d = wrap(t - a0); let i = (d >= 0.0) as usize; hit[i] = hit[i].min(d.abs()); };
                for k in [-1.0, 1.0] { let a = acos((o.x + k * wt / 2.0) / r); let b = asin((o.y + k * hh / 2.0) / r); add(a); add(-a); add(b); add(PI - b); } if hit[0] < sw / 2.0 && hit[1] < sw / 2.0 { hw = hit; }
            }
        }
        if sd2 { ft = true; } let sd1 = (sd[0] || sd[1]) && ft && fa && away < 2; // DIMSD1, DIMSD2: AutoCAD chỉ ẩn một nửa cung khi chữ và mũi tên đều ở trong; ẩn cả hai thì chữ luôn ở trong
        let da = [2.0 * asin(f64::min(1.0, asz / 2.0 / r)), 2.0 * asin(f64::min(1.0, asz / r))]; let arc = |s: &mut Self, a: f64, b: f64| if b - a > 1e-9 { s.g.a.push(Arc { c, r, a1: a, a2: b }); }; // da: góc ứng với dây cung một, hai cỡ mũi tên
        let cu = hw[0] != 0.0 || hw[1] != 0.0; let mid = |s: &mut Self, a: f64, b: f64| if cu { arc(s, a, am - hw[0]); arc(s, am + hw[1], b); } else { arc(s, a, b); }; let (s1, s2, a2) = (polar(c, ea, r), polar(c, eb, r), ea + sw); let (v1, v2) = (p(sin(ea + hf[0]), -cos(ea + hf[0])), p(-sin(eb - hf[1]), cos(eb - hf[1])));
        if sd2 { } else if sd1 {
            let w = wrap(at - am); let h = if cu { [hw[1], -hw[0]] } else { [w - wt / 2.0 / rho, w + wt / 2.0 / rho] }; // chữ trên cung: nửa cung còn lại dài hết chữ; chữ ở ngoài: chỉ còn một đoạn sau mũi tên
            if sd[0] { arc(self, if away != 0 { a2 - da[1] } else { ea.max(am + h[0]) }, a2 - 2.0 * hf[1]); self.arrow(s2, v2, 1); } else { arc(self, ea + 2.0 * hf[0], if away != 0 { ea + da[1] } else { a2.min(am + h[1]) }); self.arrow(s1, v1, 0); }
        } else if fa {
            if 2.0 * (hf[0] + hf[1]) < sw { mid(self, ea + 2.0 * hf[0], a2 - 2.0 * hf[1]); } if !ft && d.tm == 0 { let z = da[tick as usize]; if j == 1 { arc(self, a2, a2 + z); } else { arc(self, ea - z, ea); } } self.arrow(s1, v1, 0); self.arrow(s2, v2, 1);
        } else { let bare = d.tix && d.soxd; if !bare { arc(self, ea - da[1], ea - da[0]); arc(self, a2 + da[0], a2 + da[1]); self.arrow(s1, sub(s1, polar(c, ea - da[0], r)), 0); self.arrow(s2, sub(s2, polar(c, a2 + da[0], r)), 1); } if d.tofl || bare || (!ft && d.tm != 0) { mid(self, ea, a2); } }
        if let Some((q, ro, va)) = place { if let (Some([m, k, q]), false) = (lead, sd2) { self.line(m, k); self.line(k, q); } self.text(q, ro, va); }
        else if j3 { let a = if j == 3 { ea } else { a2 }; let q = readable(am - PI / 2.0).0; self.side(polar(c, a, r), polar(O, a, 1.0), p(cos(q), sin(q)), wt, gap + wt, d.exe); }
        else if ft { let flip = readable(am - PI / 2.0).1; let ro = norm_ang(at - PI / 2.0 + if flip { PI } else { 0.0 }); if tad && !tih { self.text(polar(c, at, r + if flip { -gap } else { gap }), ro, 0.0); } else { self.text(polar(c, at, r), if tih { ta } else { ro }, 2.0); } } // chiều đọc theo giữa cung, như AutoCAD
        else if d.tm != 0 { self.radial_out(am, sw); }
        else { // chữ ra ngoài: đường thẳng tiếp tuyến với cung, phía đường gióng thứ nhất
            let j1 = j == 1; let z = da[!(fa && !tick) as usize]; let a0 = if j1 { a2 + z } else { ea - z }; let p0 = polar(c, a0, r); let t = if j1 { p(-sin(a0), cos(a0)) } else { p(sin(a0), -cos(a0)) }; let low = sin(am) <= 1e-9;
            if d.toh || rt { self.land(p0, p(if low != j1 { -1.0 } else { 1.0 }, 0.0), EY, 0.0, wt, if tick { 2.0 * asz } else { asz }, wt); return; } // chữ nằm ngang sau đoạn ngang dài bằng mũi tên
            if tad { self.line(p0, add(p0, mul(t, wt))); } // chữ nằm phía ngoài cung; giữa cung ở nửa dưới thì AutoCAD quay chữ lại và đặt phía trong
            self.g.t.push(Tx { p: add(add(p0, mul(t, wt / 2.0)), polar(O, a0, if !tad { 0.0 } else if low { -gap } else { gap })), rot: norm_ang(atan2(t.y, t.x) + if low != j1 { PI } else { 0.0 }), h: th, ha: 1.0, va: if tad { 0.0 } else { 2.0 }, s: 0.0 });
        }
    }
    /// Chữ của kích thước góc không vừa trong cung, DIMTMOVE 1, 2 (đo theo AutoCAD 2026): chữ nằm ngoài cung, trên đường bán kính qua giữa cung (góc am, cung rộng sw).
    /// DIMTMOVE 1: đường dẫn từ giữa cung, dài hai cỡ mũi tên (DIMTAD khác 0 mà chữ ở nửa dưới: thêm một chiều cao chữ); DIMTOH: đường dẫn ngả về phương ngang một phần tư góc, rồi tới đoạn ngang mang chữ.
    /// DIMTMOVE 2: không đường dẫn, tâm chữ cách cung hai cỡ mũi tên, xa hơn nếu cần để ô chữ cách cung một đoạn DIMEXE
    fn radial_out(&mut self, am: f64, sw: f64) {
        let d = self.d; let asz = if d.tick { 2.0 * d.asz } else { d.asz }; let tad = d.tad != 0.0; let level = d.toh; let ro = if d.rt { d.ta } else if level { 0.0 } else { readable(am - PI / 2.0).0 }; let wt = d.w + 2.0 * d.gap;
        if d.tm == 2 { let t = am - ro; let l = (2.0 * asz).max((cos(t).abs() * wt + sin(t).abs() * self.hh) / 2.0 + d.exe); self.text(polar(d.c, am, d.r + l), ro, 2.0); return; }
        let m = polar(d.c, am, d.r); let l = 2.0 * asz + if tad && sin(am) < -1e-9 { d.th } else { 0.0 }; if !level { self.line(m, polar(d.c, am, d.r + l)); self.text(polar(d.c, am, d.r + l + self.hh / 2.0), ro, 2.0); return; }
        let q = { let q = (norm_ang(am) / (PI / 2.0) - 1e-9).ceil(); if q < 1.0 { 4 } else { q as u8 } }; let k = polar(m, am + if q % 2 == 1 { -sw / 4.0 } else { sw / 4.0 }, l); // q: góc phần tư, tính cả cạnh cuối
        self.line(m, k); self.land(k, p(if q == 1 || q == 4 { 1.0 } else { -1.0 }, 0.0), EY, 0.0, wt, if tad && !d.rt { 0.0 } else { asz }, if tad { wt - d.gap } else { 0.0 }); // chữ xoay riêng: đứng sau đoạn ngang như DIMTAD 0
    }
    /// Chữ có dung sai: w bề rộng [chữ chính, dấu ngoặc, sai lệch trên, dưới], h2 cỡ chữ sai lệch. Chữ số: 0 chính, 1 mở ngoặc, 2 trên, 3 dưới, 4 đóng ngoặc
    fn tol(&mut self, w: [f64; 4], h2: f64, main: bool, stack: bool, paren: bool, boxed: bool) {
        let Some(t0) = self.g.t.first().copied() else { return }; let (th, gap) = (self.d.th, self.d.gap); let ws = if stack { w[2].max(w[3]) } else { 0.0 }; let total = w[0] + if stack { gap * 0.6 + w[1] * 2.0 + ws } else { 0.0 }; let x0 = if t0.ha == 1.0 { -total / 2.0 } else if t0.ha == 2.0 { -total } else { 0.0 };
        let mut yb = if t0.va == 2.0 { -th / 2.0 } else { 0.0 }; if stack && t0.va != 2.0 { yb += th * 0.32; } let l = |x: f64, y: f64| add(t0.p, rot(p(x, y), t0.rot)); let mut out = vec![]; let mut put = |x: f64, y: f64, h: f64, s: f64| out.push(Tx { p: l(x, y), rot: t0.rot, h, ha: 0.0, va: 0.0, s });
        if main { put(x0, yb, th, 0.0); } if stack { let mut x = x0 + w[0] + gap * 0.6; if paren { put(x, yb, th, 1.0); x += w[1]; } put(x, yb + th * 0.58, h2, 2.0); put(x, yb - th * 0.32, h2, 3.0); if paren { put(x + ws, yb, th, 4.0); } }
        if boxed { let (a, b, lo, hi) = (x0 - gap, x0 + w[0] + gap, yb - gap - th * 0.15, yb + th + gap); let c = [l(a, lo), l(b, lo), l(b, hi), l(a, hi)]; for q in 0..4 { self.line(c[q], c[(q + 1) % 4]); } } self.g.t.splice(0..1, out);
    }
}

/* ---------- Khe DIMBREAK ---------- */
fn tol_of(n: f64) -> f64 { 1e-7 * f64::max(1.0, n) }
fn turn(a: f64) -> f64 { let x = norm_ang(a); if x > 2.0 * PI - 1e-9 { 0.0 } else { x } }
/// Khe b nằm trên đoạn a–c → [từ, tới] theo chiều dài
fn on_line(a: P, c: P, b: &[P; 2]) -> Option<[f64; 2]> { let n = dist(a, c); if n < 1e-9 { return None; } let u = mul(sub(c, a), 1.0 / n); let w = n.max(a.x.abs()).max(a.y.abs()); let mut t = [0.0; 2]; for i in 0..2 { let d = sub(b[i], a); if (u.x * d.y - u.y * d.x).abs() > tol_of(w) * 10.0 { return None; } t[i] = dot(d, u); if t[i].is_nan() { return None; } } let s = [f64::max(0.0, t[0].min(t[1])), n.min(t[0].max(t[1]))]; if s[1] - s[0] > tol_of(n) { Some(s) } else { None } }
/// Khe b nằm trên cung → [từ, tới] theo góc tính từ đầu cung
fn on_arc(a: &Arc, b: &[P; 2]) -> Option<[f64; 2]> { let w = tol_of(a.r.max(a.c.x.abs()).max(a.c.y.abs())) * 10.0; if b.iter().any(|q| (dist(a.c, *q) - a.r).abs() > w) { return None; } let sw = sweep(a.a1, a.a2); let l = turn(ang(a.c, b[1]) - ang(a.c, b[0])); let mut s = turn(ang(a.c, b[0]) - a.a1); if s + l > 2.0 * PI + 1e-9 || s > sw { s -= 2.0 * PI; } let q = [f64::max(0.0, s), sw.min(s + l)]; if q[1] - q[0] > 1e-9 { Some(q) } else { None } }
/// Phần còn lại của 0…n sau khi bỏ các khoảng r
fn rest(n: f64, mut r: Vec<[f64; 2]>) -> Vec<[f64; 2]> { let mut o = vec![]; let mut t = 0.0; r.sort_by(|a, b| cmp(a[0], b[0])); for [a, b] in r { if a - t > tol_of(n) { o.push([t, a]); } t = f64::max(t, b); } if n - t > tol_of(n) { o.push([t, n]); } o }
/// Cắt các nét theo khe → (số nét gốc, nét)
fn cut(l: &[[P; 2]], a: &[Arc], b: &[[P; 2]]) -> (Vec<(usize, [P; 2])>, Vec<(usize, Arc)>) {
    let (mut ol, mut oa) = (vec![], vec![]);
    for (i, l) in l.iter().enumerate() { let r: Vec<_> = b.iter().filter_map(|b| on_line(l[0], l[1], b)).collect(); if r.is_empty() { ol.push((i, *l)); continue; } let n = dist(l[0], l[1]); let u = norm(sub(l[1], l[0])); let at = |t: f64| add(l[0], mul(u, t)); for [a, b] in rest(n, r) { ol.push((i, [if a != 0.0 { at(a) } else { l[0] }, if b == n { l[1] } else { at(b) }])); } }
    for (i, a) in a.iter().enumerate() { let r: Vec<_> = b.iter().filter_map(|b| on_arc(a, b)).collect(); if r.is_empty() { oa.push((i, *a)); continue; } for [s, e] in rest(sweep(a.a1, a.a2), r) { oa.push((i, Arc { a1: norm_ang(a.a1 + s), a2: norm_ang(a.a1 + e), ..*a })); } } (ol, oa)
}
fn lines(r: &mut Rd) -> Option<Vec<[P; 2]>> { Some(r.l(4)?.chunks_exact(4).map(seg).collect()) }
fn arcs(r: &mut Rd) -> Option<Vec<Arc>> { Some(r.l(5)?.chunks_exact(5).map(arc).collect()) }
/// Nét ngắt được: bỏ phần nằm dưới mũi tên. ax: các đường gốc (loại 0, 1 đường gióng, 3 đường kích thước; gốc, hướng) → 0, loại, đoạn | 1, 3, cung, góc quét
fn tracks(r: &mut Rd, out: &mut Vec<f64>) -> Option<()> {
    let an = r.n()? != 0.0; let (ec, er) = (r.p()?, r.n()?); let ax: Vec<(f64, P, P)> = r.l(5)?.chunks_exact(5).map(|v| (v[0], p(v[1], v[2]), p(v[3], v[4]))).collect(); let ls = lines(r)?; let la = arcs(r)?; let hd: Vec<Head> = r.l(7)?.chunks_exact(7).map(|v| if v[0] == 0.0 { Head::T([p(v[1], v[2]), p(v[3], v[4]), p(v[5], v[6])]) } else { Head::Dot(p(v[1], v[2]), v[3]) }).collect();
    let on = |q: P, o: P, u: P| { let d = sub(q, o); (u.x * d.y - u.y * d.x).abs() <= 1e-6 * f64::max(1.0, d.x.abs() + d.y.abs()).max(o.x.abs()).max(o.y.abs()) }; let hull = |q: &[f64], n: f64| { let a = f64::max(0.0, q.iter().fold(INF, |a, b| a.min(*b))); let b = n.min(q.iter().fold(-INF, |a, b| a.max(*b))); if b > a { Some([a, b]) } else { None } };
    for l in &ls {
        let Some(c) = ax.iter().find(|c| on(l[0], c.1, c.2) && on(l[1], c.1, c.2)) else { continue }; let n = dist(l[0], l[1]); if n < 1e-9 { continue; } if c.0 != 3.0 { out.extend([0.0, c.0, l[0].x, l[0].y, l[1].x, l[1].y]); continue; } let u = mul(sub(l[1], l[0]), 1.0 / n); let t = |q: P| dot(sub(q, l[0]), u);
        let h = hd.iter().filter_map(|h| match h { Head::T(v) => if v.iter().any(|q| on(*q, l[0], u)) { hull(&v.map(t), n) } else { None }, Head::Dot(c, r) => if on(*c, l[0], u) { hull(&[t(*c) - r, t(*c) + r], n) } else { None } }).collect();
        for [a, b] in rest(n, h) { let (a, b) = (add(l[0], mul(u, a)), add(l[0], mul(u, b))); out.extend([0.0, 3.0, a.x, a.y, b.x, b.y]); }
    }
    for a in la.iter().filter(|a| an && (a.r - er).abs() < 1e-6 * er && dist(a.c, ec) < 1e-6 * f64::max(1.0, er)) {
        let sw = sweep(a.a1, a.a2); let t = |q: P| { let t = turn(ang(a.c, q) - a.a1); if t > sw / 2.0 + PI { t - 2.0 * PI } else { t } }; let h = hd.iter().filter_map(|h| match h { Head::T(v) => hull(&v.map(t), sw), Head::Dot(c, r) => hull(&[t(polar(*c, a.a1, *r)), t(polar(*c, a.a1 + PI / 2.0, *r))], sw) }).collect();
        for [s, e] in rest(sw, h) { out.extend([1.0, 3.0, a.c.x, a.c.y, a.r, norm_ang(a.a1 + s), norm_ang(a.a1 + e), e - s]); }
    } Some(())
}
/// Ký hiệu dung sai hình học trong ô tâm (cx, cy), cỡ s; k: số thứ tự trong bảng GDT
fn sign_of(g: &mut Geom, k: u8, o: P, s: f64) {
    let q = |x: f64, y: f64| p(o.x + x * s, o.y + y * s); let ln = |g: &mut Geom, v: [f64; 4]| g.l.push([q(v[0], v[1]), q(v[2], v[3])]); let circ = |g: &mut Geom, r: f64| g.a.push(Arc { c: q(0.0, 0.0), r: r * s, a1: 0.0, a2: TAU }); let half = |g: &mut Geom| g.a.push(Arc { c: q(0.0, -0.2), r: 0.45 * s, a1: 0.0, a2: PI });
    let arrow = |g: &mut Geom, v: [f64; 4]| { ln(g, v); let tip = q(v[2], v[3]); let d = norm(sub(tip, q(v[0], v[1]))); let b = sub(tip, mul(d, s * 0.28)); let n = mul(perp(d), s * 0.1); g.h.push(Head::T([tip, add(b, n), sub(b, n)])); };
    let l: &[[f64; 4]] = match k { 0 => &[[-0.5, 0.0, 0.5, 0.0]], 1 => &[[-0.5, -0.25, 0.25, -0.25], [0.25, -0.25, 0.5, 0.25], [0.5, 0.25, -0.25, 0.25], [-0.25, 0.25, -0.5, -0.25]], 3 => &[[-0.55, -0.5, -0.15, 0.5], [0.15, -0.5, 0.55, 0.5]], 5 => &[[-0.45, -0.2, 0.45, -0.2]], 6 => &[[-0.45, -0.45, -0.05, 0.45], [0.05, -0.45, 0.45, 0.45]], 7 => &[[-0.5, -0.45, 0.5, -0.45], [0.0, -0.45, 0.0, 0.45]],
        8 => &[[-0.5, -0.45, 0.5, -0.45], [-0.5, -0.45, 0.45, 0.35]], 9 => &[[-0.5, 0.0, 0.5, 0.0], [0.0, -0.5, 0.0, 0.5]], 11 => &[[-0.3, 0.3, 0.3, 0.3], [-0.5, 0.0, 0.5, 0.0], [-0.3, -0.3, 0.3, -0.3]], _ => &[] };
    match k { 2 => circ(g, 0.42), 3 => circ(g, 0.3), 4 | 5 => half(g), 9 => circ(g, 0.32), 10 => { circ(g, 0.45); circ(g, 0.22); } 12 => arrow(g, [-0.35, -0.45, 0.35, 0.45]), 13 => { arrow(g, [-0.5, -0.4, 0.05, 0.45]); arrow(g, [-0.05, -0.4, 0.5, 0.45]); ln(g, [-0.5, -0.4, -0.05, -0.4]); } _ => {} } for v in l { ln(g, *v); }
}
/// Khung dung sai hình học; chữ đánh số theo thứ tự: dung sai, điều kiện vật liệu (nếu có), các chuẩn
fn fcf(r: &mut Rd) -> Option<Geom> {
    let mut g = Geom::default(); let (e, ro, h) = (r.p()?, r.n()?, r.n()?); let hh = h * 2.0; let pad = h * 0.5; let n = r.n()? as usize; let mut id = 0.0; let mut text = |g: &mut Geom, x: f64, y: f64, h: f64, ha: f64| { g.t.push(Tx { p: p(x, y), rot: ro, h, ha, va: 2.0, s: id }); id += 1.0; };
    for i in 0..n {
        let yc = -(i as f64) * hh; let (top, bot) = (yc + hh / 2.0, yc - hh / 2.0); let mut xs = vec![0.0]; let mut x = 0.0; sign_of(&mut g, r.n()? as u8, p(hh / 2.0, yc), h * 1.05); x += hh; xs.push(x); let md = r.n()? != 0.0; let w = r.n()? + 2.0 * pad + if md { h * 1.4 } else { 0.0 }; text(&mut g, x + pad, yc, h, 0.0);
        if md { let c = p(x + w - pad - h * 0.6, yc); g.a.push(Arc { c, r: h * 0.62, a1: 0.0, a2: TAU }); text(&mut g, c.x, c.y, h * 0.78, 1.0); } x += w; xs.push(x); for wd in r.l(1)? { let wd = hh.max(wd + 2.0 * pad); text(&mut g, x + wd / 2.0, yc, h, 1.0); x += wd; xs.push(x); }
        for y in [top, bot] { g.l.push([p(0.0, y), p(x, y)]); } for x in xs { g.l.push([p(x, top), p(x, bot)]); }
    }
    let t = |q: P| add(e, rot(q, ro)); for l in &mut g.l { *l = l.map(t); } for a in &mut g.a { a.c = t(a.c); if a.a2 - a.a1 >= TAU - 1e-9 { a.a1 = 0.0; a.a2 = TAU; } else { a.a1 += ro; a.a2 += ro; } } for h in &mut g.h { if let Head::T(v) = h { *v = v.map(t); } } for x in &mut g.t { x.p = t(x.p); } Some(g)
}
/// Khoảng góc của cung nằm trong khung chữ bb (gốc o, góc r)
fn arc_box(a: &Arc, bb: [f64; 4], o: P, r: f64) -> Vec<[f64; 2]> {
    let (s, c) = (sin(-r), cos(-r)); let (dx, dy) = (a.c.x - o.x, a.c.y - o.y); let c = p(o.x + dx * c - dy * s, o.y + dx * s + dy * c); let a0 = a.a1 - r; let sw = sweep(a.a1, a.a2); let mut t = vec![0.0, sw]; let mut add = |v: f64| { let x = turn(v - a0); if x < sw { t.push(x); } }; let [x0, y0, x1, y1] = bb;
    for x in [x0, x1] { let v = acos((x - c.x) / a.r); if v == v { add(v); add(-v); } } for y in [y0, y1] { let v = asin((y - c.y) / a.r); if v == v { add(v); add(PI - v); } } t.sort_by(|a, b| cmp(*a, *b)); let mut o: Vec<[f64; 2]> = vec![];
    for w in t.windows(2) { let m = a0 + (w[0] + w[1]) / 2.0; let (x, y) = (c.x + a.r * cos(m), c.y + a.r * sin(m)); if w[1] - w[0] > 1e-12 && x >= x0 && x <= x1 && y >= y0 && y <= y1 { match o.last_mut() { Some(z) if z[1] == w[0] => z[1] = w[1], _ => o.push([w[0], w[1]]) } } } o
}
pub fn run(inp: &[f64], out: &mut Vec<f64>) { out.clear(); if go(inp, out).is_none() { out.clear(); } }
fn go(inp: &[f64], out: &mut Vec<f64>) -> Option<()> {
    let mut r = Rd(inp, 0); let r = &mut r;
    match r.n()? as u8 {
        1 => {
            let d = Dim::rd(r)?; let (ct, sat) = (cos(d.ta), sin(d.ta)); let mut c = Cx { ct, sat, hh: 1.022 * d.th + 2.0 * d.gap, cut: [0, 1].map(|i| if d.full[i] || d.sh[i].is_none() { 0.0 } else { d.asz }), d: &d, g: Geom::default() };
            match d.dt { 0 | 1 => c.linear(), 2 | 3 => c.radial(), 4 => c.angular(), _ => {} } if r.n()? != 0.0 { let w = [r.n()?, r.n()?, r.n()?, r.n()?]; let h2 = r.n()?; let b = [r.n()?, r.n()?, r.n()?, r.n()?].map(|v| v != 0.0); c.tol(w, h2, b[0], b[1], b[2], b[3]); }
            let b = lines(r)?; let mut g = c.g; if !b.is_empty() { let (l, a) = cut(&g.l, &g.a, &b); g.xl = l.iter().enumerate().filter(|(_, q)| g.xl.contains(&q.0)).map(|(i, _)| i).collect(); g.l = l.into_iter().map(|q| q.1).collect(); g.a = a.into_iter().map(|q| q.1).collect(); } g.put(out);
        }
        2 => { let (asz, tip, d) = (r.n()?, r.p()?, r.p()?); let q = Shape::rd(r)?; let mut g = Geom::default(); g.head(q.as_ref(), asz, tip, d); g.put(out); }
        3 => { let (l, a, b) = (lines(r)?, arcs(r)?, lines(r)?); let (l, a) = cut(&l, &a, &b); out.push(l.len() as f64); for (i, l) in l { out.extend([i as f64, l[0].x, l[0].y, l[1].x, l[1].y]); } out.push(a.len() as f64); for (i, a) in a { out.extend([i as f64, a.a1, a.a2]); } }
        4 => { out.push(0.0); tracks(r, out)?; }
        5 => { // các nét (0, loại, đoạn | 1, loại, cung), các khe (loại, p, q) → (khe, nét, từ, tới)…
            let t: Vec<(f64, Result<[P; 2], Arc>)> = r.l(7)?.chunks_exact(7).map(|v| (v[1], if v[0] == 0.0 { Ok(seg(&v[2..])) } else { Err(arc(&v[2..])) })).collect(); out.push(0.0);
            for (k, v) in r.l(5)?.chunks_exact(5).enumerate() { let b = seg(&v[1..]); for (i, t) in t.iter().enumerate() { if t.0 == v[0] { if let Some(s) = match &t.1 { Ok(l) => on_line(l[0], l[1], &b), Err(a) => on_arc(a, &b) } { out.extend([k as f64, i as f64, s[0], s[1]]); } } } }
        }
        6 => { let a = arc(&[r.n()?, r.n()?, r.n()?, r.n()?, r.n()?]); let b = [r.n()?, r.n()?, r.n()?, r.n()?]; let (o, ro) = (r.p()?, r.n()?); out.push(0.0); for s in arc_box(&a, b, o, ro) { out.extend(s); } }
        7 => fcf(r)?.put(out),
        _ => return None,
    } Some(())
}
