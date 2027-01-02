//! Hình ACIS của REGION. Đọc SAB / SAT → các vòng cạnh (đoạn thẳng, cung tròn, cung elip, spline thật); dựng SAB / SAT từ các mặt; tìm khối SAB trong kho AcDs của DWG 2013+.
use crate::{geo::*, rcv::{self, Cv, Ed}, spl::{Rd, Sp}};
use std::f64::consts::PI;

/* ---------- Bản ghi ---------- */
#[derive(Clone, PartialEq)]
enum K { P(i64), N(f64), S(Vec<u8>), B(bool), X }
/// Tên và các giá trị (mảng 3 số đã trải phẳng)
struct Rec { nm: Vec<u8>, v: Vec<K> }
impl Rec {
    fn is(&self, s: &str) -> bool { self.nm == s.as_bytes() }
    fn nums(&self, skip: usize) -> Vec<f64> { self.v.iter().skip(skip).filter_map(|k| if let K::N(x) = k { Some(*x) } else { None }).collect() }
    fn ptrs(&self) -> Vec<i64> { self.v.iter().filter_map(|k| if let K::P(x) = k { Some(*x) } else { None }).collect() }
    fn last(&self) -> bool { matches!(self.nm.as_slice(), b"End-of-ASM-data" | b"End-of-ACIS-data") }
}
struct Rb<'a>(&'a [u8], usize);
enum Tk { V(K), Vec3([f64; 3]), Name(Vec<u8>, bool), Str(Vec<u8>), End }
impl Rb<'_> {
    fn by<const N: usize>(&mut self) -> Option<[u8; N]> { let b = self.0.get(self.1..self.1 + N)?; self.1 += N; b.try_into().ok() }
    fn f(&mut self) -> Option<f64> { self.by().map(f64::from_le_bytes) }
    fn i(&mut self) -> Option<i32> { self.by().map(i32::from_le_bytes) }
    /// Chuỗi n byte; dài quá dữ liệu thì cắt (bản ghi dở dang bị bỏ ở vòng đọc)
    fn s(&mut self, n: usize) -> Vec<u8> { let l = self.0.len(); let (a, z) = (self.1.min(l), self.1.saturating_add(n).min(l)); self.1 = self.1.saturating_add(n); self.0[a..z].to_vec() }
    fn tok(&mut self) -> Option<Tk> {
        let t = *self.0.get(self.1)?; self.1 += 1;
        Some(match t {
            0x04 | 0x15 => Tk::V(K::N(self.i()? as f64)), 0x0c => Tk::V(K::P(self.i()? as i64)), 0x06 => Tk::V(K::N(self.f()?)),
            0x07 | 0x0d | 0x0e => { let n = self.0.get(self.1).copied().unwrap_or(0) as usize; self.1 += 1; let s = self.s(n); if t == 7 { Tk::Str(s) } else { Tk::Name(s, t == 0x0d) } }
            0x08 => { let n = u16::from_le_bytes(self.by()?) as usize; Tk::V(K::S(self.s(n))) } 0x09 | 0x12 => { let n = self.i()? as u32 as usize; Tk::V(K::S(self.s(n))) }
            0x13 | 0x14 => Tk::Vec3([self.f()?, self.f()?, self.f()?]), 0x0a => Tk::V(K::B(false)), 0x0b => Tk::V(K::B(true)), 0x11 => Tk::End, 0x0f | 0x10 => Tk::V(K::X),
            0x01 | 0x02 => { let v = self.0.get(self.1).copied(); self.1 += 1; Tk::V(v.map_or(K::X, |v| K::N(v as f64))) } 0x03 => Tk::V(K::N(i16::from_le_bytes(self.by()?) as f64)), 0x05 => Tk::V(K::N(f32::from_le_bytes(self.by()?) as f64)),
            _ => return None,
        })
    }
}
/// SAB → phiên bản, các bản ghi. None: thẻ lạ, dữ liệu cụt
fn sab(u: &[u8]) -> Option<(f64, Vec<Rec>)> {
    let mut r = Rb(u, 15); let ver = r.i()? as f64; r.1 = 31; for _ in 0..6 { r.tok()?; } // sản phẩm, phiên bản ACIS, ngày; đơn vị, resabs, resnor
    let mut o: Vec<Rec> = Vec::new(); let (mut cur, mut name): (Option<Rec>, Vec<u8>) = (None, Vec::new());
    while r.1 < u.len() {
        match r.tok()? {
            Tk::End => if let Some(c) = cur.take() { let e = c.last(); o.push(c); if e { break; } },
            Tk::Name(s, done) => { name.extend(s); if !done { name.push(b'-'); continue; } let n = std::mem::take(&mut name); match &mut cur { Some(c) => c.v.push(K::S(n)), None => cur = Some(Rec { nm: n, v: vec![] }) } }
            Tk::Str(s) => if let Some(c) = &mut cur { c.v.push(K::S(s)); }, Tk::Vec3(a) => if let Some(c) = &mut cur { c.v.extend(a.map(K::N)); }, Tk::V(k) => if let Some(c) = &mut cur { c.v.push(k); }
        }
    } Some((ver, o))
}
fn white(c: u8) -> bool { matches!(c, 9..=13 | 32 | 0xa0) }
/// Phần số nguyên ở đầu chuỗi (như parseInt)
fn int(s: &[u8]) -> Option<i64> { let n = (!s.is_empty() && (s[0] == b'-' || s[0] == b'+')) as usize; let e = s[n..].iter().take_while(|c| c.is_ascii_digit()).count(); if e == 0 { return None; } let v = s[n..n + e].iter().fold(0i64, |a, c| a.saturating_mul(10).saturating_add((c - b'0') as i64)); Some(if s[0] == b'-' { -v } else { v }) }
/// Phần số thực ở đầu chuỗi (như parseFloat); None: không bắt đầu bằng số
fn float(s: &[u8]) -> Option<f64> {
    let d = |i: usize| s[i.min(s.len())..].iter().take_while(|c| c.is_ascii_digit()).count(); let mut i = (!s.is_empty() && (s[0] == b'-' || s[0] == b'+')) as usize; let a = d(i); i += a; if s.get(i) == Some(&b'.') { let b = d(i + 1); if a + b == 0 { return None; } i += 1 + b; } else if a == 0 { return None; }
    if matches!(s.get(i), Some(b'e' | b'E')) { let g = matches!(s.get(i + 1), Some(b'-' | b'+')) as usize; let e = d(i + 1 + g); if e > 0 { i += 1 + g + e; } } std::str::from_utf8(&s[..i]).ok()?.parse().ok()
}
/// SAT (mỗi byte một ký tự). Dòng 1: phiên bản …; dòng 2: chuỗi; dòng 3: đơn vị …; rồi các bản ghi kết thúc bằng '#'
fn sat(t: &[u8]) -> (f64, Vec<Rec>) {
    let skip = |s: &[u8]| s.iter().take_while(|&&c| white(c)).count(); let mut l = t.splitn(4, |&c| c == b'\n'); let a = l.next().unwrap_or(&[]); let ver = int(&a[skip(a)..]).unwrap_or(0) as f64; let body = l.nth(2).unwrap_or(&[]); let mut o = Vec::new();
    for r in body.split(|&c| c == b'#') {
        let mut e = r.len(); while e > 0 && white(r[e - 1]) { e -= 1; } let r = &r[..e]; let mut v = Vec::new(); let mut i = 0;
        loop {
            i += skip(&r[i.min(r.len())..]); if i >= r.len() { break; }
            if r[i] == b'@' { let n = r[i + 1..].iter().take_while(|c| c.is_ascii_digit()).count(); let z = i + 1 + n; if n > 0 && r.get(z).is_some_and(|&c| white(c)) { let n = int(&r[i + 1..z]).unwrap_or(0).min(1 << 40) as usize; let a = z + 1; let e = (a + n).min(r.len()); v.push(K::S(r[a..e].to_vec())); i = a + n; continue; } }
            let n = r[i..].iter().take_while(|&&c| !white(c)).count(); let w = &r[i..i + n]; i += n;
            v.push(if w[0] == b'$' { K::P(int(&w[1..]).unwrap_or(-1)) } else if let Some(x) = float(w) { K::N(x) } else { match w { b"forward" | b"F" | b"true" | b"I" => K::B(false), b"reversed" | b"R" => K::B(true), _ => K::S(w.to_vec()) } });
        }
        if matches!(v.first(), Some(K::S(s)) if s.strip_prefix(b"-").unwrap_or(s).iter().all(|c| c.is_ascii_digit()) && s.iter().any(|c| c.is_ascii_digit())) { v.remove(0); }
        if v.is_empty() { continue; } let nm = match v.remove(0) { K::S(s) => s, _ => vec![] }; let r = Rec { nm, v }; let e = r.last(); o.push(r); if e { break; }
    } (ver, o)
}

/* ---------- Bản ghi → các vòng ---------- */
/// intcurve-curve: B-spline "nubs" / "nurbs" của exact_int_cur. Some(None): không đọc được (coi là đoạn thẳng); None: hỏng
fn intcurve(r: &Rec) -> Option<Option<Sp>> {
    let Some(i) = r.v.iter().position(|k| matches!(k, K::S(s) if s == b"nubs" || s == b"nurbs")) else { return Some(None) }; let rat = matches!(&r.v[i], K::S(s) if s.len() == 5); let num = |j: usize| if let Some(K::N(x)) = r.v.get(j) { Some(*x) } else { None };
    let (Some(deg), Some(nk)) = (num(i + 1), num(i + 3)) else { return Some(None) }; if !(deg > 0.0 && nk > 1.0) { return Some(None); } if deg > 60.0 || deg.fract() != 0.0 { return None; } let dg = deg as usize; let mut j = i + 4; let mut k: Vec<f64> = vec![];
    for _ in 0..nk.ceil() as usize { let (Some(v), Some(m)) = (num(j), num(j + 1)) else { return Some(None) }; if !(m > 0.0) { return Some(None); } if m > 1e4 { return None; } j += 2; for _ in 0..m.ceil() as usize { k.push(v); } }
    k.insert(0, k[0]); k.push(k[k.len() - 1]); // ACIS bỏ một nút ở mỗi đầu
    let n = (k.len() - 1).saturating_sub(dg); let (mut c, mut w) = (vec![], vec![]); for _ in 0..n { let (Some(x), Some(y), Some(q)) = (num(j), num(j + 1), if rat { num(j + 3) } else { Some(1.0) }) else { return Some(None) }; j += if rat { 4 } else { 3 }; c.push(if rat { p(x * q / q, y * q / q) } else { p(x, y) }); w.push(q); }
    if n <= dg { return None; } Some(Some(Sp::new(dg, k, c, if rat { Some(w) } else { None })))
}
/// Đoạn [a, b] của spline, theo chiều a → b (a > b: đảo chiều)
fn cut(s: &Sp, a: f64, b: f64) -> Option<Sp> {
    let (lo, hi) = (a.min(b), a.max(b)); let d = s.dom(); let e = (d.1 - d.0) * 1e-9; if !(hi - lo > e) { return None; } let r = if lo > d.0 + e || hi < d.1 - e { s.sub(lo, hi)?.0 } else { s.clone() }; Some(if a < b { r } else { r.rev() })
}
struct Ge { s: P, e: P, cv: i64, t: Option<(f64, f64)>, rev: bool }
/// Cạnh → dãy đỉnh từ đầu tới cuối (b: độ khum, cv: đường cong thật của đoạn bắt đầu tại đỉnh)
fn geo(g: &Ge, recs: &[Rec], pre: usize, tol: f64) -> Option<Vec<Ed>> {
    let near = |a: P, b: P, t: f64| hypot(a.x - b.x, a.y - b.y) <= t; let v = |p: P, b: f64| Ed { p, b, cv: None }; let (sv, ev) = (g.s, g.e); let line = Some(vec![v(sv, 0.0), v(ev, 0.0)]); let Some(c) = usize::try_from(g.cv).ok().and_then(|i| recs.get(i)) else { return line };
    if c.is("ellipse-curve") {
        let n = c.nums(pre); if n.len() < 10 { return line; } let (o, nz, u, ra) = (p(n[0], n[1]), if n[5] < 0.0 { -1.0 } else { 1.0 }, p(n[6], n[7]), n[9]); let m = p(-u.y * nz * ra, u.x * nz * ra); // N × M, N = (0, 0, ±1)
        let at = |t: f64| p(o.x + u.x * cos(t) + m.x * sin(t), o.y + u.y * cos(t) + m.y * sin(t));
        let (a, b) = if let Some((t0, t1)) = g.t {
            let a = t0; let mut b = t1; if b < a { b += TAU; } let full = near(sv, ev, tol) && (b - a).abs() < 1e-9; if full { b = a + TAU; }
            // chiều: cạnh thuận (tham số cong t0 → t1) hay ngược (−t0 → −t1); chọn chiều khớp đỉnh đầu / cuối
            let fw = near(at(a), sv, tol * 1e3) && near(at(b), ev, tol * 1e3); if !fw && !full { (-a, -b) } else { (a, b) }
        } else { // ACIS cũ: tham số suy từ đỉnh; cạnh thuận đi theo chiều t tăng, cạnh ngược theo chiều t giảm
            let ang = |q: P| { let d = p(q.x - o.x, q.y - o.y); atan2((d.x * m.x + d.y * m.y) / (m.x * m.x + m.y * m.y), (d.x * u.x + d.y * u.y) / (u.x * u.x + u.y * u.y)) }; let (a, mut b) = (ang(sv), ang(ev));
            if !g.rev { while b <= a + 1e-12 { b += TAU; } } else { while b >= a - 1e-12 { b -= TAU; } } (a, b) // trùng nhau: trọn elip
        };
        if (ra - 1.0).abs() < 1e-9 { // cung tròn: một (hoặc hai, nếu ≥ 180°) đoạn có độ khum
            let sw = (b - a) * nz; if sw.abs() > PI * 0.999 { let (m, k) = (at((a + b) / 2.0), tan(sw / 8.0)); return Some(vec![v(sv, k), v(m, k), v(ev, 0.0)]); } return Some(vec![v(sv, tan(sw / 4.0)), v(ev, 0.0)]);
        }
        let cv = if b > a { Cv::E { c: o, u, v: m, t0: a, t1: b } } else { Cv::E { c: o, u, v: p(-m.x, -m.y), t0: -a, t1: -b } }; return Some(vec![Ed { p: sv, b: 0.0, cv: Some(cv) }, v(ev, 0.0)]);
    }
    if c.is("intcurve-curve") { if let Some(s) = intcurve(c)? {
        let (lo, hi) = s.dom(); let per = hi - lo; if !(per > 0.0) { return line; } let eps = per * 1e-9; let same = near(sv, ev, tol); let lp = near(s.at(lo), s.at(hi), tol * 1e3);
        let on = |t: f64, q: P| t >= lo - eps && t <= hi + eps && near(s.at(t.max(lo).min(hi)), q, tol * 1e3); let put = |mut t: f64| { if lp && t.abs() < per * 1e6 { while t < lo - eps { t += per; } while t > hi + eps { t -= per; } } t };
        let mut ab = None; if let Some((t0, t1)) = g.t { for k in [1.0, -1.0] { let (x, y) = (put(k * t0), put(k * t1)); if ab.is_none() && on(x, sv) && on(y, ev) && (!same || ((x - y).abs() - per).abs() < eps || lp) { ab = Some((x, y)); } } }
        let (mut a, mut b) = ab.unwrap_or_else(|| { // ACIS cũ không ghi tham số: suy từ đỉnh
            let (z, n) = if g.rev { (hi, lo) } else { (lo, hi) }; if same { return (z, n); } let (mut a, mut b) = (s.param(sv), s.param(ev)); if lp { let e = per * 1e-6; if (if g.rev { a - lo } else { hi - a }) < e { a = z; } if (if g.rev { hi - b } else { b - lo }) < e { b = n; } } (a, b) });
        let fw = match g.t { Some((t0, t1)) => (t1 >= t0) == ((put(t0) - a).abs() <= (put(-t0) - a).abs()), None => if lp { !g.rev } else { b > a } };
        if lp && same && (a - b).abs() < eps && ((a - lo).abs() < eps || (a - hi).abs() < eps) { (a, b) = if fw { (lo, hi) } else { (hi, lo) }; }
        let cs: Vec<Sp> = (if lp && fw != (b > a) { if fw { vec![(a, hi), (lo, b)] } else { vec![(a, lo), (hi, b)] } } else { vec![(a, b)] }).into_iter().filter_map(|(x, y)| cut(&s, x, y)).collect();
        if !cs.is_empty() { let mut o: Vec<Ed> = cs.into_iter().enumerate().map(|(i, k)| Ed { p: if i > 0 { k.c[0] } else { sv }, b: 0.0, cv: Some(Cv::S(k)) }).collect(); o.push(v(ev, 0.0)); return Some(o); }
    } }
    line // đường thẳng (hoặc đường cong chưa đọc được)
}
fn loops(ver: f64, r: &[Rec]) -> Option<Vec<(bool, Vec<Ed>)>> {
    let pre = if ver >= 700.0 { 2 } else { 1 }; let rec = |i: i64, nm: &str| usize::try_from(i).ok().and_then(|i| r.get(i)).filter(|r| r.is(nm)); // con trỏ thuộc tính (+ số lịch sử)
    let vx = |i: i64| -> Option<P> { let n = rec(*rec(i, "vertex")?.ptrs().last()?, "point")?.nums(pre); let k = n.len(); if k >= 3 { Some(p(n[k - 3], n[k - 2])) } else { None } };
    let (mut es, mut span) = (vec![], 0.0f64);
    for e in r { if !e.is("edge") { continue; } let (ps, n) = (e.ptrs(), e.nums(pre)); let k = ps.len(); if k < 4 { continue; } let (Some(s), Some(z)) = (vx(ps[k - 4]), vx(ps[k - 3])) else { continue };
        let rev = e.v.iter().rev().find_map(|k| if let K::B(b) = k { Some(*b) } else { None }).unwrap_or(false); span = span.max(s.x.abs()).max(s.y.abs()); es.push(Ge { s, e: z, cv: ps[k - 1], t: if n.len() >= 2 { Some((n[0], n[1])) } else { None }, rev }); } // ACIS cũ (< 500): cạnh không ghi tham số, chỉ có chiều ở cuối bản ghi
    let tol = (span * 1e-9).max(1e-6); let w = tol * 10.0; let near = |a: P, b: P| hypot(a.x - b.x, a.y - b.y) <= w; let g: Vec<Vec<Ed>> = es.iter().map(|e| geo(e, r, pre, tol)).collect::<Option<_>>()?;
    let rev = |g: &[Ed]| -> Vec<Ed> { (0..g.len()).rev().map(|k| if k > 0 { Ed { p: g[k].p, b: -g[k - 1].b, cv: g[k - 1].cv.as_ref().map(|c| c.rev()) } } else { Ed { p: g[0].p, b: 0.0, cv: None } }).collect() };
    // nối cạnh thành vòng theo đầu–cuối trùng nhau
    let mut used = vec![false; g.len()]; let mut out = vec![]; let whole = |c: &[Ed]| (c.len() > 2 || c[0].cv.is_some()) && near(c[c.len() - 1].p, c[0].p); let mut from = 0;
    for s in 0..g.len() {
        if used[s] { continue; } used[s] = true; let mut c = g[s].clone();
        while !whole(&c) { while from < g.len() && used[from] { from += 1; } let e = c[c.len() - 1].p; let Some((h, flip)) = (from..g.len()).filter(|&k| !used[k]).find_map(|k| if near(g[k][0].p, e) { Some((k, false)) } else if near(g[k][g[k].len() - 1].p, e) { Some((k, true)) } else { None }) else { break };
            used[h] = true; let q = if flip { rev(&g[h]) } else { g[h].clone() }; let l = c.len() - 1; c[l].b = q[0].b; if q[0].cv.is_some() { c[l].cv = q[0].cv.clone(); } c.extend(q.into_iter().skip(1)); }
        let closed = whole(&c); if closed { c.pop(); } if !closed || c.iter().any(|e| !(e.p.x.is_finite() && e.p.y.is_finite() && e.b.is_finite())) { for e in &mut c { e.cv = None; } }
        if c.len() >= 2 || c.first().and_then(|e| e.cv.as_ref()).is_some_and(|c| c.grid().len() > 2) { out.push((closed, c)); }
    } Some(out)
}
/// Khối ACIS → [số vòng, (kín)…, vùng (xem rcv.rs)]. Rỗng: không đọc được
pub fn read(u: &[u8], text: bool, out: &mut Vec<f64>) {
    out.clear(); let m = if text { Some(sat(u)) } else { sab(u) }; let Some(l) = m.and_then(|(v, r)| loops(v, &r)) else { return }; if l.is_empty() { return; } out.push(l.len() as f64); let mut g = vec![];
    for (k, mut c) in l { out.push(k as u8 as f64); for e in &mut c { if let Some(Cv::S(s)) = &e.cv { e.cv = s.clone().plain2().map(Cv::S); } } g.push(c); } rcv::put(out, &g);
}
/// Kho AcDs → (handle, vị trí khối SAB, độ dài)…
pub fn acds(u: &[u8], out: &mut Vec<f64>) {
    out.clear(); let rl = |p: usize| u.get(p..p + 4).map_or(0, |b| u32::from_le_bytes(b.try_into().unwrap())); if u.len() < 64 { return; }
    // đoạn "_data_": chữ ký 0xD5AC + tên 6 ký tự, đầu đoạn 48 byte, rồi chỉ mục [RL 20][RL 1][RLL handle][RL vị trí]
    for s in 0..u.len() - 48 {
        if u[s] != 0xac || &u[s + 1..s + 8] != b"\xd5_data_" { continue; } let (mut es, mut q) = (vec![], s + 48); while q + 20 <= u.len() && rl(q) == 20 && rl(q + 4) == 1 { es.push((rl(q + 8) as f64 + rl(q + 12) as f64 * 4294967296.0, rl(q + 16) as usize)); q += 20; } if es.is_empty() { continue; }
        while q < u.len() && u[q] == 0x62 { q += 1; } // đệm 'b'
        for (h, o) in es { if o > u.len() || q + o + 4 > u.len() { continue; } let at = q + o; let n = rl(at) as usize; if n > 15 && n <= u.len() - at - 4 && (u[at + 4..].starts_with(b"ACIS BinaryFile") || u[at + 4..].starts_with(b"ASM BinaryFile4")) { out.extend([h, (at + 4) as f64, n as f64]); } }
    }
}

/* ---------- Dựng ACIS từ các mặt ---------- */
/// Giá trị ghi: con trỏ, số nguyên, hở / kín / tuần hoàn, số thực, vị trí, hướng, T (forward / out…), A (double / F…), { }, tên, chuỗi, xuống dòng (chỉ SAT: AutoCAD không nhận dòng quá dài trong DXF)
#[derive(Clone, Copy, PartialEq)]
enum Tok { Pt(i32), I(i32), L(i32), D(f64), V([f64; 3]), W([f64; 3]), Fw, Fl, O, C, N(&'static str), S(&'static str), Nl }
use Tok::*;
/// Spline → nội dung intcurve-curve như AutoCAD ghi: bỏ một nút ở mỗi đầu; ba danh sách nút mà đạo hàm bậc 1, 2, 3 bị gián đoạn
fn spline(s: &Sp, v7: bool, asm: bool, f: &mut Vec<Tok>) -> (f64, f64) {
    let (deg, n, k, c) = (s.p, s.c.len(), &s.k, &s.c); let (a, b) = s.dom(); let mut kn: Vec<(f64, i32)> = vec![]; for &x in &k[1..k.len() - 1] { match kn.last_mut() { Some(l) if l.0 == x => l.1 += 1, _ => kn.push((x, 1)) } }
    let (q0, q1) = (c[0], c[n - 1]); let lp = hypot(q0.x - q1.x, q0.y - q1.y) <= 1e-9 * (1.0 + q0.x.abs() + q0.y.abs()); let mut form = 0; if lp { let (u, v) = (sub(c[1], q0), sub(q1, c[n - 2])); let l = hypot(u.x, u.y) * hypot(v.x, v.y); form = if l > 0.0 && u.x * v.x + u.y * v.y > l * (1.0 - 1e-12) { 2 } else { 1 }; }
    let mut gap = [vec![], vec![], vec![]]; if form == 2 { gap[1].push(a); } for &(x, m) in &kn { let d = deg as i32 - m; if x > a && x < b && d < 3 { gap[d.max(0) as usize].push(x); } }
    f.extend([Fw, O]); if asm { f.extend([N("exact_int_cur"), I(23100), L(0)]); } else { f.push(N("exactcur")); if v7 { f.push(L(0)); } } f.extend([N(if s.w.is_some() { "nurbs" } else { "nubs" }), I(deg as i32), L(form), I(kn.len() as i32), Nl]);
    for (i, &(x, m)) in kn.iter().enumerate() { if i > 0 && i % 5 == 0 { f.push(Nl); } f.extend([D(x), I(m)]); } f.push(Nl); for (i, q) in c.iter().enumerate() { f.extend([D(q.x), D(q.y), D(0.0)]); if let Some(w) = &s.w { f.push(D(w[i])); } f.push(Nl); }
    f.extend([D(0.0), Nl, N("null_surface"), N("null_surface"), N("nullbs"), N("nullbs"), Fw, Fw]); for g in &gap { f.extend([Nl, I(g.len() as i32)]); for (i, &x) in g.iter().enumerate() { if i > 0 && i % 8 == 0 { f.push(Nl); } f.push(D(x)); } } f.push(Nl);
    if asm { f.push(I(0)); } f.extend([Fl, D(1.0), Fl, D(0.0)]); if asm { f.extend([L(0), L(0)]); } f.push(C); if lp { f.extend([Fw, Fw]); } else { f.extend([Fl, D(a), Fl, D(b)]); } (a, b)
}
/// Cung elip → bản ghi ellipse-curve, tham số hai đầu: pháp tuyến +Z nếu đi ngược chiều kim đồng hồ, −Z nếu cùng chiều (tham số đổi dấu)
fn ellipse(c: P, u: P, v: P, t0: f64, t1: f64, q: P, f: &mut Vec<Tok>) -> (f64, f64) {
    let mut t = 0.5 * atan2(2.0 * dot(u, v), dot(u, u) - dot(v, v)); let axis = |t: f64| { let (a, b) = (cos(t), sin(t)); p(u.x * a + v.x * b, u.y * a + v.y * b) }; let len = |a: P| hypot(a.x, a.y); let (mut mj, mut w) = (axis(t), axis(t + PI / 2.0)); if len(w) > len(mj) { t += PI / 2.0; mj = axis(t); w = axis(t + PI / 2.0); }
    let (a, b) = (len(mj), len(w)); let sg = if cross(mj, w) >= 0.0 { 1.0 } else { -1.0 }; let map = |x: f64| norm_ang(sg * (x - t)); let mut e = crate::alo::Ell { c, maj: mj, ratio: if a > 1e-15 { (b / a).min(1.0) } else { 1.0 }, t1: 0.0, t2: TAU }; if crate::imp::sweep(t0, t1) < TAU - 1e-9 { (e.t1, e.t2) = if sg > 0.0 { (map(t0), map(t1)) } else { (map(t1), map(t0)) }; }
    let (cw, full) = (cross(u, v) < 0.0, e.t2 - e.t1 >= TAU - 1e-9); let mut m = e.maj; let (mut s, mut z) = (e.t1, e.t1 + e.sweep()); if cw { (s, z) = (-z, -s); }
    if full { let a = if cw { -e.param(q) } else { e.param(q) }; s = a; z = a + TAU; if sin(a).abs() < 1e-9 { if cos(a) > 0.0 { m = p(-m.x, -m.y); } s = -PI; z = PI; } }
    f.extend([V([c.x, c.y, 0.0]), W([0.0, 0.0, if cw { -1.0 } else { 1.0 }]), W([m.x, m.y, 0.0]), D(e.ratio)]); if full && s == -PI { f.extend([Fw, Fw]); } else { f.extend([Fl, D(s), Fl, D(z)]); } (s, z)
}
/// Số như String(v) của JavaScript
fn js(v: f64, o: &mut String) {
    if v == 0.0 { o.push('0'); return; } if !v.is_finite() { o.push_str(if v.is_nan() { "NaN" } else if v > 0.0 { "Infinity" } else { "-Infinity" }); return; } let a = v.abs(); if (1e-6..1e21).contains(&a) { o.push_str(&v.to_string()); return; }
    let s = format!("{v:e}"); if a >= 1.0 { o.push_str(&s.replace('e', "e+")); } else { o.push_str(&s); }
}
/// Vào: dạng (0 ASM 2013+, 1 ACIS 20800 cho DWG 2004–2010, 2 SAT 400), n, ngày giờ…, số mặt, từng mặt: vùng (vòng ngoài ngược chiều kim đồng hồ, rồi các lỗ cùng chiều, như AutoCAD). Ra: các byte
pub fn build(inp: &[f64], o: &mut Vec<u8>) { o.clear(); if go(inp, o).is_none() { o.clear(); } }
fn go(inp: &[f64], out: &mut Vec<u8>) -> Option<()> {
    let mut r = Rd(inp, 0); let fm = r.n()? as i32; let (v7, asm) = (fm != 2, fm == 0); let date: Vec<u8> = r.l(1)?.iter().map(|&c| c as u8).collect(); let nf = r.n()? as usize;
    let mut rs: Vec<(&'static str, Vec<Tok>)> = vec![]; fn add(r: &mut Vec<(&'static str, Vec<Tok>)>, n: &'static str) -> i32 { r.push((n, vec![])); r.len() as i32 - 1 } const NIL: Tok = Pt(-1);
    macro_rules! put { ($i:expr, $($t:expr),*) => { rs[$i as usize].1.extend([$($t),*]) } }
    if v7 { let h = add(&mut rs, "asmheader"); put!(h, S("232.8.1.65535")); } let (body, lump, shell) = (add(&mut rs, "body"), add(&mut rs, "lump"), add(&mut rs, "shell")); put!(body, Pt(lump), NIL, NIL); put!(lump, NIL, Pt(shell), Pt(body)); let mut fs: Vec<i32> = vec![];
    for _ in 0..nf {
        let mut b = rcv::NOBOX; { let mut q = Rd(inp, r.1); if q.n()? > 0.0 { for c in q.l(3)?.chunks_exact(3) { rcv::grow(&mut b, p(c[0], c[1])); } } }
        let g: Vec<Vec<Ed>> = rcv::read(&mut r)?.into_iter().filter(|l| l.len() > 1 || l.first().is_some_and(|e| e.cv.is_some())).collect(); if g.is_empty() { continue; }
        let face = add(&mut rs, "face"); fs.push(face); let ids: Vec<i32> = g.iter().map(|_| add(&mut rs, "loop")).collect(); let surf = add(&mut rs, "plane-surface");
        put!(surf, V([(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0, 0.0]), W([0.0, 0.0, 1.0]), W([1.0, 0.0, 0.0]), Fw, Fw, Fw, Fw, Fw); put!(face, NIL, Pt(ids[0]), Pt(shell), NIL, Pt(surf), Fw, Fl, Fw);
        for (li, l) in g.iter().enumerate() {
            let n = l.len() as i32; let co = rs.len() as i32; let (ed, vx, pt) = (co + n, co + 2 * n, co + 3 * n); for nm in ["coedge", "edge", "vertex", "point"] { for _ in 0..n { add(&mut rs, nm); } } put!(ids[li], ids.get(li + 1).map_or(NIL, |&i| Pt(i)), Pt(co), Pt(face));
            for i in 0..n {
                let j = (i + 1) % n; let (e, q) = (&l[i as usize], l[j as usize].p); let a = e.p; put!(pt + i, V([a.x, a.y, 0.0])); put!(vx + i, Pt(ed + i)); if asm { put!(vx + i, I(if n == 1 { 2 } else { (i > 0) as i32 })); } put!(vx + i, Pt(pt + i));
                put!(co + i, Pt(co + j), Pt(co + (i - 1 + n) % n), NIL, Pt(ed + i), Fw, Pt(ids[li])); if asm { put!(co + i, I(0)); } put!(co + i, NIL); let mut f = vec![];
                let (nm, (t0, t1)) = match &e.cv { Some(Cv::S(s)) => ("intcurve-curve", spline(s, v7, asm, &mut f)), Some(Cv::E { c, u, v, t0, t1 }) => ("ellipse-curve", ellipse(*c, *u, *v, *t0, *t1, a, &mut f)),
                    None if e.b.abs() > 1e-12 => { // cung: t = 0 tại đầu, pháp tuyến +Z (ngược chiều kim đồng hồ) hoặc −Z
                        let b = e.b; let th = 4.0 * atan(b.abs()); let (dx, dy) = (q.x - a.x, q.y - a.y); let ch = hypot(dx, dy); let of = ch / 2.0 * (1.0 - b * b) / (2.0 * b); let (cx, cy) = ((a.x + q.x) / 2.0 - dy / ch * of, (a.y + q.y) / 2.0 + dx / ch * of);
                        f.extend([V([cx, cy, 0.0]), W([0.0, 0.0, if b > 0.0 { 1.0 } else { -1.0 }]), W([a.x - cx, a.y - cy, 0.0]), D(1.0), Fl, D(0.0), Fl, D(th)]); ("ellipse-curve", (0.0, th)) }
                    None => { let n = hypot(q.x - a.x, q.y - a.y); let n = if n > 0.0 { n } else { 1e-12 }; f.extend([V([a.x, a.y, 0.0]), W([(q.x - a.x) / n, (q.y - a.y) / n, 0.0]), Fl, D(0.0), Fl, D(n)]); ("straight-curve", (0.0, n)) } };
                let cv = add(&mut rs, nm); rs[cv as usize].1 = f; put!(ed + i, Pt(vx + i), D(t0), Pt(vx + j), D(t1), Pt(co + i), Pt(cv), Fw, S("unknown"));
            }
        }
    }
    for (k, &f) in fs.iter().enumerate() { rs[f as usize].1[0] = fs.get(k + 1).map_or(NIL, |&i| Pt(i)); } put!(shell, NIL, NIL, fs.first().map_or(NIL, |&i| Pt(i)), NIL, Pt(lump));
    const PROD: &str = "CADIQQ 2D"; const AVER: &str = "ASM 232.8.1.65535 NT";
    if fm == 2 { text(&rs, &date, PROD, AVER, out); return Some(()); }
    let st = |o: &mut Vec<u8>, t: u8, s: &[u8]| { o.extend([t, s.len() as u8]); o.extend(s); }; let name = |o: &mut Vec<u8>, n: &str| { let k = n.matches('-').count(); for (i, x) in n.split('-').enumerate() { st(o, if i < k { 0x0e } else { 0x0d }, x.as_bytes()); } }; let i32s = |o: &mut Vec<u8>, t: u8, v: i32| { o.push(t); o.extend(v.to_le_bytes()); }; let f64s = |o: &mut Vec<u8>, t: u8, v: f64| { o.push(t); o.extend(v.to_le_bytes()); };
    out.extend(if asm { b"ASM BinaryFile4" } else { b"ACIS BinaryFile" }); out.extend(if asm { [0x1c, 0x57, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0] } else { [0x40, 0x51, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0] }); st(out, 7, PROD.as_bytes()); st(out, 7, AVER.as_bytes()); st(out, 7, &date); for v in [1.0, 1e-6, 1e-10] { f64s(out, 6, v); }
    for (nm, f) in &rs {
        name(out, nm); i32s(out, 0x0c, -1); i32s(out, 4, -1); if *nm != "asmheader" { i32s(out, 0x0c, -1); }
        for t in f { match t { Nl => {} Fw => out.push(0x0b), Fl => out.push(0x0a), O => out.push(0x0f), C => out.push(0x10), N(s) => st(out, 0x0d, s.as_bytes()), L(v) => i32s(out, 0x15, *v), Pt(v) => i32s(out, 0x0c, *v), I(v) => i32s(out, 4, *v), D(v) => f64s(out, 6, *v), S(s) => st(out, 7, s.as_bytes()), V(a) | W(a) => { out.push(if matches!(t, V(_)) { 0x13 } else { 0x14 }); for v in a { out.extend(v.to_le_bytes()); } } } } out.push(0x11);
    }
    name(out, if asm { "End-of-ASM-data" } else { "End-of-ACIS-data" }); Some(())
}
/// Văn bản SAT bản 400: không có số lịch sử; cạnh không ghi tham số; chuỗi "độ dài nội dung"
fn text(rs: &[(&'static str, Vec<Tok>)], date: &[u8], prod: &str, aver: &str, out: &mut Vec<u8>) {
    let d = String::from_utf8_lossy(date); let mut o = format!("400 {} 1 0           \r\n{} {prod} {} {aver} {} {d} \r\n1 9.999999999999999547e-07 1.000000000000000036e-10 \r\n", rs.len(), prod.len(), aver.len(), date.len());
    for (nm, f) in rs {
        o.push_str(nm); o.push_str(" $-1"); let (ell, int) = (*nm == "ellipse-curve", *nm == "intcurve-curve"); let mut k = 0; let f: Vec<Tok> = match *nm { "face" => f[..5].to_vec(), "edge" => vec![f[0], f[2], f[4], f[5]], "plane-surface" => f[..3].to_vec(), _ => f.clone() };
        for t in &f { o.push(' '); match t { Fw => { let fw = !ell && !(int && k > 0); k += 1; o.push_str(if fw { "forward" } else { "I" }); } // spline: chỉ "forward" đầu tiên là chiều, còn lại là khoảng vô hạn
            Fl => o.push('F'), O => o.push('{'), C => o.push('}'), N(s) | S(s) => o.push_str(s), L(v) => o.push_str(["open", "closed", "periodic"][*v as usize]), Pt(v) => { o.push('$'); o.push_str(&v.to_string()); } I(v) => o.push_str(&v.to_string()), D(v) => js(*v, &mut o), V(a) | W(a) => for (i, v) in a.iter().enumerate() { if i > 0 { o.push(' '); } js(*v, &mut o); }, Nl => o.push_str("\r\n") } }
        o.push_str(match *nm { "face" => " forward double out", "edge" => " forward", "plane-surface" => " forward_v I I I I", _ => "" }); o.push_str(" #\r\n");
    } out.extend(o.into_bytes());
}
