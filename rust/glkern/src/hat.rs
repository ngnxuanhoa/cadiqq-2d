//! Mặt cắt và chia nét elip cho GPU (js/hatch.js, js/gl.js): vòng nào nằm trong vòng nào, diện tích, bỏ khung chữ khỏi vùng tô, cắt đường mẫu, chia hình thang,
//! tìm điểm trong vùng, lấy mẫu elip theo sai số. Cùng thứ tự phép tính với bản JS cũ (backup/js/hatch-num.js) → trùng từng bit.
//!
//! Vùng nhập: việc, tham số…; danh sách vòng: số vòng, mỗi vòng: số đỉnh, (x y b)… Vùng xuất: ghi ở từng việc trong `run`.
use crate::geo::*;

type V = (P, f64);
pub struct Rd<'a> { pub v: &'a [f64], pub i: usize }
impl Rd<'_> {
    pub fn n(&mut self) -> f64 { let x = self.v.get(self.i).copied().unwrap_or(0.0); self.i += 1; x }
    pub fn u(&mut self) -> usize { let x = self.n(); if x > 0.0 { x as usize } else { 0 } }
    pub fn p(&mut self) -> P { let x = self.n(); p(x, self.n()) }
    fn loops(&mut self) -> Vec<Vec<V>> { let n = self.u().min(self.v.len()); (0..n).map(|_| { let k = self.u().min(self.v.len()); (0..k).map(|_| { let q = self.p(); (q, self.n()) }).collect() }).collect() }
}
fn same(a: P, b: P) -> bool { (a.x - b.x).abs() <= 1e-12 && (a.y - b.y).abs() <= 1e-12 }
fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }
fn arc_of(a: P, b: P, bu: f64) -> (P, f64, f64, f64) { let (c, r) = bulge_arc(a, b, bu); let (s, e) = (atan2(a.y - c.y, a.x - c.x), atan2(b.y - c.y, b.x - c.x)); if bu < 0.0 { (c, r, e, s) } else { (c, r, s, e) } }

/// Các điểm của một vòng, cung chia nhỏ
pub fn loop_pts(l: &[V]) -> Vec<P> {
    let n = l.len(); let mut o = Vec::with_capacity(n);
    for i in 0..n {
        let ((a, bu), (b, _)) = (l[i], l[if i + 1 == n { 0 } else { i + 1 }]); o.push(a);
        if bu.abs() > 1e-9 && !same(a, b) {
            let (c, r, a1, a2) = arc_of(a, b, bu); let sw = sweep(a1, a2); let k = (sw / (TAU / 96.0)).ceil().min(256.0).max(8.0) as usize; let at = |i: usize| { let t = a1 + sw * i as f64 / k as f64; p(c.x + cos(t) * r, c.y + sin(t) * r) };
            if bu < 0.0 { for i in (1..k).rev() { o.push(at(i)); } } else { for i in 1..k { o.push(at(i)); } }
        }
    }
    o
}
fn poly_area(l: &[P]) -> f64 { let mut a = 0.0; for i in 0..l.len() { let (s, q) = (l[i], l[if i + 1 == l.len() { 0 } else { i + 1 }]); a += s.x * q.y - q.x * s.y; } a / 2.0 }
/// Diện tích có dấu chính xác của một vòng, kể cả cung
fn loop_area(l: &[V]) -> f64 {
    let v: Vec<P> = l.iter().map(|q| q.0).collect(); let mut a = poly_area(&v); let n = l.len();
    for i in 0..n { let ((s, bu), (q, _)) = (l[i], l[if i + 1 == n { 0 } else { i + 1 }]); if bu.abs() > 1e-12 && !same(s, q) { let (_, r, a1, a2) = arc_of(s, q, bu); let th = sweep(a1, a2); a += (if bu > 0.0 { 1.0 } else { -1.0 }) * r * r * (th - sin(th)) / 2.0; } }
    a
}
#[derive(Clone, Copy)]
struct Bx { x0: f64, y0: f64, x1: f64, y1: f64 }
fn box_of(l: &[P]) -> Bx { let mut b = Bx { x0: f64::INFINITY, y0: f64::INFINITY, x1: f64::NEG_INFINITY, y1: f64::NEG_INFINITY }; for q in l { if q.x < b.x0 { b.x0 = q.x; } if q.y < b.y0 { b.y0 = q.y; } if q.x > b.x1 { b.x1 = q.x; } if q.y > b.y1 { b.y1 = q.y; } } b }
/// Chẵn–lẻ: q nằm trong các vòng
fn inside<'a>(r: impl Iterator<Item = &'a Vec<P>>, q: P) -> bool {
    let mut c = false; for l in r { let Some(&z) = l.last() else { continue }; let mut b = z; for &a in l { if (a.y > q.y) != (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x { c = !c; } b = a; } } c
}
fn cross_at(r: &[Vec<P>], y: f64) -> Vec<f64> { let mut xs = Vec::new(); for l in r { for k in 0..l.len() { let (a, b) = (l[k], l[if k + 1 == l.len() { 0 } else { k + 1 }]); if (a.y > y) != (b.y > y) { xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)); } } } xs.sort_by(|a, b| cmp(*a, *b)); xs }
/// Một điểm trong vùng (vòng ngoài trừ các đảo): giữa đoạn trong dài nhất trên vài đường quét ngang
fn interior(r: &[Vec<P>]) -> Option<P> {
    let b = box_of(r.first()?); let (mut best, mut bw) = (None, 0.0);
    for f in [0.5, 0.3, 0.7, 0.15, 0.85, 0.42, 0.58] { let y = b.y0 + (b.y1 - b.y0) * f; for s in cross_at(r, y).chunks_exact(2) { let w = s[1] - s[0]; let q = p((s[0] + s[1]) / 2.0, y); if w > bw && inside(r.iter(), q) { bw = w; best = Some(q); } } }
    best
}
/// Điểm trong vùng cách xa mọi cạnh nhất trong các đường quét ngang
fn clear(r: &[Vec<P>]) -> Option<P> {
    let b = box_of(r.first()?); let (mut best, mut bd) = (None, 0.0);
    for f in [0.5, 0.3, 0.7, 0.137, 0.863, 0.419, 0.581, 0.041, 0.959, 0.227, 0.773] {
        let y = b.y0 + (b.y1 - b.y0) * f;
        for s in cross_at(r, y).chunks_exact(2) {
            let q = p((s[0] + s[1]) / 2.0, y); let mut d = (s[1] - s[0]) / 2.0; if d <= bd { continue; }
            'o: for l in r { for j in 0..l.len() { if !(d > bd) { break 'o; } let (a, c) = (l[j], l[if j + 1 == l.len() { 0 } else { j + 1 }]); d = d.min(dist(q, lerp(a, c, seg_t(q, a, c)))); } }
            if d > bd { bd = d; best = Some(q); }
        }
    }
    best
}
/// Với từng vòng: các vòng bao quanh nó
fn nest(l: &[Vec<P>]) -> Vec<Vec<usize>> {
    let ar: Vec<f64> = l.iter().map(|q| poly_area(q).abs()).collect(); let ip: Vec<Option<P>> = l.iter().map(|q| interior(std::slice::from_ref(q)).or(q.first().copied())).collect();
    // khung nới rộng: điểm ở ngoài khung thì chắc chắn ngoài vòng, khỏi dò từng cạnh
    let bx: Vec<Bx> = l.iter().map(|q| { let b = box_of(q); let t = 1e-9 * (b.x0.abs() + b.x1.abs() + b.y0.abs() + b.y1.abs()); Bx { x0: b.x0 - t, y0: b.y0 - t, x1: b.x1 + t, y1: b.y1 + t } }).collect();
    (0..l.len()).map(|i| { let Some(q) = ip[i] else { return Vec::new() }; (0..l.len()).filter(|&j| { let b = &bx[j]; j != i && (ar[j] > ar[i] || (ar[j] == ar[i] && j < i)) && !(q.x < b.x0 || q.x > b.x1 || q.y < b.y0 || q.y > b.y1) && inside(std::iter::once(&l[j]), q) }).collect() }).collect()
}

fn ccw(l: &[V]) -> Vec<P> { let mut v: Vec<P> = l.iter().map(|q| q.0).collect(); if poly_area(&v) < 0.0 { v.reverse(); } v }
/// Phần của đa giác s nằm trong đa giác lồi c (ngược chiều kim đồng hồ)
fn clip(s: &[P], c: &[P]) -> Vec<P> {
    let mut s = s.to_vec();
    for i in 0..c.len() {
        let Some(&z) = s.last() else { break }; let (a, b) = (c[i], c[(i + 1) % c.len()]); let (nx, ny) = (a.y - b.y, b.x - a.x); let d = |q: P| (q.x - a.x) * nx + (q.y - a.y) * ny; let mut t = Vec::with_capacity(s.len() + 2); let (mut q, mut dq) = (z, d(z));
        for &v in &s { let dv = d(v); if (dv >= 0.0) != (dq >= 0.0) { let k = dq / (dq - dv); t.push(p(q.x + (v.x - q.x) * k, q.y + (v.y - q.y) * k)); } if dv >= 0.0 { t.push(v); } q = v; dq = dv; }
        s = t;
    }
    s
}
/// Mảnh của vùng tô sau khi bỏ khung chữ: vòng gốc, vòng gốc đã chia cung thành đoạn, khung chữ, mảnh mới
#[derive(Clone, Copy, PartialEq)]
enum K { Raw(usize), Flat(usize), Text(usize), New }
fn cut_texts(bs: &[Vec<V>], ts: &[Vec<V>], out: &mut Vec<f64>) {
    struct E { k: K, p: Vec<P>, b: Bx } let mk = |k, p: Vec<P>| { let b = box_of(&p); E { k, p, b } };
    let mut r: Vec<E> = bs.iter().enumerate().map(|(i, l)| mk(K::Raw(i), loop_pts(l))).collect(); let mut hit = Vec::new();
    for (ti, t) in ts.iter().enumerate() {
        let c = ccw(t); let a0 = poly_area(&c).abs(); let cb = box_of(&c); let mut add = Vec::new(); let mut full = false;
        for e in r.iter_mut() {
            if e.b.x0 >= cb.x1 || e.b.x1 <= cb.x0 || e.b.y0 >= cb.y1 || e.b.y1 <= cb.y0 { continue; }
            let q = clip(&e.p, &c); let a = poly_area(&q).abs(); if !(a > 1e-9 * a0) { continue; } if a >= a0 * (1.0 - 1e-9) { full = !full; continue; }
            add.push(mk(K::New, q)); if let K::Raw(i) = e.k { if bs[i].iter().any(|v| v.1 != 0.0) { e.k = K::Flat(i); } } // cung: tô theo cùng các đoạn đã cắt
        }
        if !full && add.is_empty() { continue; } hit.push(ti as f64); if full { r.push(mk(K::Text(ti), loop_pts(t))); } r.extend(add);
    }
    out.push(hit.len() as f64); out.extend(hit);
    for e in &r { match e.k { K::Raw(i) => out.extend([0.0, i as f64]), K::Text(i) => out.extend([1.0, i as f64]), _ => { out.extend([2.0, e.p.len() as f64]); for q in &e.p { out.extend([q.x, q.y]); } } } }
}

/// Nét mẫu cắt theo vùng chẵn–lẻ (vẽ ra giấy, bung mặt cắt): họ đường như glk_pat_segs
fn segs(rd: &mut Rd, out: &mut Vec<f64>) {
    let (max_lines, limit, dot0) = (rd.n(), rd.n() * 4.0, rd.n()); struct F { o: P, u: P, n: P, dx: f64, dy: f64, tot: f64, d: Vec<f64> }
    let nf = rd.u(); let fs: Vec<F> = (0..nf).map(|_| { let (o, u, n, dx, dy, nd, tot) = (rd.p(), rd.p(), rd.p(), rd.n(), rd.n(), rd.u(), rd.n()); F { o, u, n, dx, dy, tot, d: (0..nd).map(|_| rd.n()).collect() } }).collect();
    let l: Vec<Vec<P>> = rd.loops().iter().map(|l| loop_pts(l)).collect(); let b = box_of(&l.concat()); let cs = [p(b.x0, b.y0), p(b.x1, b.y0), p(b.x1, b.y1), p(b.x0, b.y1)];
    let mut lines = Vec::new(); let mut nl = 0.0;
    for f in &fs {
        if f.dy.abs() < 1e-9 { continue; } let (mut k0, mut k1) = (f64::INFINITY, f64::NEG_INFINITY); for c in cs { let t = dot(sub(c, f.o), f.n) / f.dy; k0 = k0.min(t); k1 = k1.max(t); }
        let (k0, k1) = (k0.floor(), k1.ceil()); if !(k1 - k0 <= max_lines) { return; } nl += k1 - k0 + 1.0; if nl > max_lines { return; } lines.push((f, k0, k1));
    }
    let edges: Vec<(P, P)> = l.iter().flat_map(|l| (0..l.len()).map(move |i| (l[i], l[if i + 1 == l.len() { 0 } else { i + 1 }]))).collect(); let mut ts: Vec<f64> = Vec::new();
    for (f, k0, k1) in lines {
        let st = p(f.u.x * f.dx + f.n.x * f.dy, f.u.y * f.dx + f.n.y * f.dy); let mut k = k0;
        while k <= k1 {
            let base = p(f.o.x + st.x * k, f.o.y + st.y * k); k += 1.0; let p2 = p(base.x + f.u.x, base.y + f.u.y); ts.clear();
            for &(a, b) in &edges { if let Some((t, u)) = line_line(base, p2, a, b) { if u >= 0.0 && u < 1.0 { ts.push(t); } } }
            ts.sort_by(|a, b| cmp(*a, *b)); let at = |t: f64| p(base.x + f.u.x * t, base.y + f.u.y * t); let mut put = |a: f64, b: f64| { let (a, b) = (at(a), at(b)); out.extend([a.x, a.y, b.x, b.y]); out.len() as f64 };
            let mut len = 0.0f64;
            for s in ts.chunks_exact(2) {
                let (a, b) = (s[0], s[1]); if b - a < 1e-9 { continue; }
                if f.d.is_empty() { len = put(a, b); }
                else {
                    if f.tot < 1e-9 { continue; } let mut t = (a / f.tot).floor() * f.tot;
                    while t < b && len < limit { for &d in &f.d { let (s0, s1) = (t, t + d.abs()); t = s1; if d >= 0.0 && s1 >= a && s0 <= b { let (c0, c1) = (s0.max(a), (if d == 0.0 { s0 + dot0 } else { s1 }).min(b)); if c1 >= c0 { len = put(c0, c1); } } if t >= b { break; } } }
                }
                if len >= limit { return; }
            }
        }
    }
}

/// Chia vùng tô đặc thành hình thang: mỗi hình 6 số (y0, y1, x hai cạnh ở y0, x hai cạnh ở y1)
fn traps(l: &[Vec<P>], out: &mut Vec<f64>) {
    let e: Vec<(P, P)> = l.iter().flat_map(|l| (0..l.len()).map(move |i| (l[i], l[if i + 1 == l.len() { 0 } else { i + 1 }]))).filter(|(a, b)| (a.y - b.y).abs() > 1e-12).collect();
    let mut ys: Vec<f64> = l.iter().flatten().map(|q| q.y).collect(); ys.sort_by(|a, b| cmp(*a, *b)); ys.dedup(); let xa = |e: &(P, P), y: f64| e.0.x + (e.1.x - e.0.x) * (y - e.0.y) / (e.1.y - e.0.y);
    // cạnh xếp theo tung độ thấp nhất; dải đi lên thì cạnh vào, ra; giữ thứ tự gốc khi hoành độ bằng nhau
    let lo = |i: usize| if e[i].0.y < e[i].1.y { e[i].0.y } else { e[i].1.y }; let mut ord: Vec<usize> = (0..e.len()).collect(); ord.sort_by(|&a, &b| cmp(lo(a), lo(b))); let (mut at, mut act) = (0, Vec::<usize>::new());
    for w in ys.windows(2) {
        let (y0, y1) = (w[0], w[1]); let ym = (y0 + y1) / 2.0; while at < ord.len() && lo(ord[at]) < ym { act.push(ord[at]); at += 1; } if y1 - y0 < 1e-12 { continue; }
        act.retain(|&i| e[i].0.y.max(e[i].1.y) > ym); let mut cr: Vec<(f64, usize)> = act.iter().filter(|&&i| (e[i].0.y - ym) * (e[i].1.y - ym) < 0.0).map(|&i| (xa(&e[i], ym), i)).collect(); cr.sort_by(|a, b| cmp(a.0, b.0).then(a.1.cmp(&b.1)));
        for c in cr.chunks_exact(2) { if c[1].0 - c[0].0 < 1e-12 * (1.0 + c[0].0.abs()) { continue; } let (a, b) = (&e[c[0].1], &e[c[1].1]); out.extend([y0, y1, xa(a, y0), xa(b, y0), xa(a, y1), xa(b, y1)]); } // hai cạnh trùng nhau: bỏ
    }
}

/// Elip chia đều rồi rút gọn theo sai số
#[allow(clippy::too_many_arguments)]
pub fn ellipse(c: P, u: P, a: f64, b: f64, t1: f64, sw: f64, tol: f64, out: &mut Vec<f64>) {
    let v = p(-u.y, u.x); let n = (720.0 * sw / TAU).ceil().max(16.0) as usize;
    let l: Vec<P> = (0..=n).map(|i| { let t = t1 + sw * i as f64 / n as f64; let (ca, sb) = (a * cos(t), b * sin(t)); p(c.x + u.x * ca + v.x * sb, c.y + u.y * ca + v.y * sb) }).collect(); simplify(&l, tol, out);
}
/// Rút gọn dãy điểm (Douglas–Peucker): bỏ điểm cách dây cung ≤ tol
pub fn simplify(l: &[P], tol: f64, out: &mut Vec<f64>) {
    let n = l.len(); if n < 3 || !(tol > 0.0) { for q in l { out.extend([q.x, q.y]); } return; }
    let mut keep = vec![false; n]; keep[0] = true; keep[n - 1] = true; let mut st = vec![(0, n - 1)]; let t2 = tol * tol;
    while let Some((a, b)) = st.pop() {
        if b - a < 2 { continue; } let (s, e) = (l[a], l[b]); let (dx, dy) = (e.x - s.x, e.y - s.y); let ll = dx * dx + dy * dy; let (mut im, mut dm) = (0, t2);
        for (i, q) in l.iter().enumerate().take(b).skip(a + 1) { let (mut ex, mut ey) = (q.x - s.x, q.y - s.y); if ll > 0.0 { let t = ((ex * dx + ey * dy) / ll).min(1.0).max(0.0); ex -= t * dx; ey -= t * dy; } let d = ex * ex + ey * ey; if d > dm { dm = d; im = i; } }
        if im > 0 { keep[im] = true; st.push((a, im)); st.push((im, b)); }
    }
    for i in 0..n { if keep[i] { out.extend([l[i].x, l[i].y]); } }
}
/// Họ đường của mẫu tô: góc (độ), gốc x y, bước dọc, bước ngang, các nét. Số họ; mỗi họ: số giá trị, các giá trị
fn fams(rd: &mut Rd) -> Vec<Vec<f64>> { let n = rd.u().min(rd.v.len()); (0..n).map(|_| { let k = rd.u().min(rd.v.len()); (0..k).map(|_| rd.n()).collect() }).collect() }
/// So mẫu đọc từ tệp b với mẫu thư viện a: góc đã xoay thêm (độ; AutoCAD cộng góc của UCS lúc tô vào từng đường, mã 52 không đổi), tỉ số cỡ (acad.pat hệ inch / acadiso.pat), đoạn lệch chung của gốc.
/// tight: đúng chiều, đúng cả bước dọc và các nét; không thì chỉ cần cùng phương và cùng bước ngang
fn fit(a: &[Vec<f64>], b: &[Vec<f64>], turn: f64, tight: bool) -> Option<[f64; 4]> {
    let (c, s) = (cos(turn.to_radians()), sin(turn.to_radians())); let (mut k, mut d0) = (1.0, None::<P>);
    for (i, (a, b)) in a.iter().zip(b).enumerate() {
        if a.len() != b.len() || a.len() < 5 || a[4].abs() <= 1e-9 { return None; } let w = (a[0] + turn - b[0]).to_radians(); if sin(w).abs() > 1e-6 || (tight && cos(w) < 0.0) { return None; }
        let r = (b[4] / a[4]).abs(); if i == 0 { k = r; } else if (r - k).abs() > 1e-4 * k { return None; }
        let e = 1e-4 * k * (1.0 + a[4].abs()); if tight && (3..a.len()).any(|j| (b[j] - a[j] * k).abs() > e) { return None; }
        let d = p(b[1] - (a[1] * c - a[2] * s) * k, b[2] - (a[1] * s + a[2] * c) * k); match d0 { None => d0 = Some(d), Some(q) => if (d.x - q.x).hypot(d.y - q.y) > e + 1e-9 * q.x.hypot(q.y) { return None; } }
    }
    d0.map(|d| [turn, k, d.x, d.y])
}

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); let mut rd = Rd { v: inp, i: 0 }; let op = rd.n() as i32; let pts = |rd: &mut Rd| -> Vec<Vec<P>> { rd.loops().iter().map(|l| loop_pts(l)).collect() };
    match op {
        0 => for v in nest(&pts(&mut rd)) { out.push(v.len() as f64); out.extend(v.iter().map(|&j| j as f64)); }, // từng vòng: số vòng bao quanh, chỉ số các vòng đó
        1 => { // diện tích chẵn–lẻ theo bậc lồng nhau
            let l = rd.loops(); let q: Vec<Vec<P>> = l.iter().map(|l| loop_pts(l)).collect(); let mut s = 0.0;
            for i in 0..l.len() { let Some(&a) = q[i].first() else { continue }; let b = q[i].get(1).copied().unwrap_or(a); let m = p((a.x + b.x) / 2.0, (a.y + b.y) / 2.0); let d = (0..q.len()).filter(|&j| j != i && inside(std::iter::once(&q[j]), m)).count(); s += (if d % 2 == 1 { -1.0 } else { 1.0 }) * loop_area(&l[i]).abs(); }
            out.push(s);
        }
        2 => { let b = rd.loops(); let t = rd.loops(); cut_texts(&b, &t, out); }
        3 => segs(&mut rd, out),
        4 => traps(&pts(&mut rd), out),
        5 | 6 => { let r = pts(&mut rd); if let Some(q) = if op == 5 { interior(&r) } else { clear(&r) } { out.extend([q.x, q.y]); } }
        7 => { let (c, u, a, b, t1, sw, tol) = (rd.p(), rd.p(), rd.n(), rd.n(), rd.n(), rd.n(), rd.n()); ellipse(c, u, a, b, t1, sw, tol, out); } // elip: tâm, trục đơn vị u, hai bán trục, t1, góc quét, sai số → x y…
        8 => { let l = rd.loops(); let n = nest(&l.iter().map(|l| loop_pts(l)).collect::<Vec<_>>()); out.push((0..l.len()).fold(0.0, |s, i| s + (if n[i].len() % 2 == 1 { -1.0 } else { 1.0 }) * loop_area(&l[i]).abs())); } // như 1, bậc theo nest
        9 => { // mẫu thư viện, mẫu của mặt cắt → góc xoay thêm, tỉ số cỡ, đoạn lệch; trống: không phải mẫu đó
            let (a, b) = (fams(&mut rd), fams(&mut rd)); if a.is_empty() || a.len() != b.len() || a[0].is_empty() || b[0].is_empty() { return; } let t = (b[0][0] - a[0][0]).rem_euclid(360.0); let t = if 360.0 - t < 1e-7 { 0.0 } else { t };
            if let Some(q) = fit(&a, &b, t, true).or_else(|| fit(&a, &b, 0.0, false)) { out.extend(q); }
        }
        10 => { // xoay mẫu quanh gốc: góc (độ), các họ → các họ, mỗi họ: số giá trị, các giá trị
            let t = rd.n(); let (c, s) = (cos(t.to_radians()), sin(t.to_radians())); for f in fams(&mut rd) { out.push(f.len() as f64); if f.len() < 3 { out.extend(f); continue; } let g = ((f[0] + t).rem_euclid(360.0) * 1e9).round() / 1e9; out.extend([if g >= 360.0 { 0.0 } else { g }, f[1] * c - f[2] * s, f[1] * s + f[2] * c]); out.extend(&f[3..]); }
        }
        11 => { // đường mẫu vô hạn cắt theo khung: số đường tối đa, khung, các họ (famsOf) → mỗi đường: gốc, hướng, t0, t1, số họ. Quá nhiều: một số -1
            let max = rd.n(); let b = [rd.n(), rd.n(), rd.n(), rd.n()]; let co = [p(b[0], b[1]), p(b[2], b[1]), p(b[2], b[3]), p(b[0], b[3])]; let mut cnt = 0.0;
            for i in 0..rd.u() {
                let (o, u, n, dx, dy) = (rd.p(), rd.p(), rd.p(), rd.n(), rd.n()); let k = rd.u(); rd.i += k + 1; if dy.abs() < 1e-9 { continue; }
                let st = p(u.x * dx + n.x * dy, u.y * dx + n.y * dy); let (mut a, mut z) = (f64::INFINITY, f64::NEG_INFINITY); for c in co { let t = ((c.x - o.x) * n.x + (c.y - o.y) * n.y) / dy; a = a.min(t); z = z.max(t); }
                let (k0, k1) = (a.floor(), z.ceil()); if !(k1 - k0 <= max) { out.clear(); out.push(-1.0); return; } let mut k = k0;
                while k <= k1 { let q = p(o.x + st.x * k, o.y + st.y * k); let (mut a, mut z) = (f64::INFINITY, f64::NEG_INFINITY); for c in co { let t = (c.x - q.x) * u.x + (c.y - q.y) * u.y; a = a.min(t); z = z.max(t); } out.extend([q.x, q.y, u.x, u.y, a, z, i as f64]); cnt += 1.0; k += 1.0; }
                if cnt > max { out.clear(); out.push(-1.0); return; }
            }
        }
        12 => { // khoảng chiếu của các vòng lên hướng u và pháp tuyến: t0 t1 s0 s1
            let u = rd.p(); let mut b = [f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY]; for q in pts(&mut rd).iter().flatten() { let (t, s) = (q.x * u.x + q.y * u.y, q.x * -u.y + q.y * u.x); b = [b[0].min(t), b[1].max(t), b[2].min(s), b[3].max(s)]; } out.extend(b);
        }
        _ => {}
    }
}
/// Các vòng (x y b) → dạng đầu vào của fill_tris / pat_segs (số vòng; số điểm, x y…); trả về tổng số điểm
pub fn flat(inp: &[f64], out: &mut Vec<f64>) -> usize {
    out.clear(); let l = Rd { v: inp, i: 0 }.loops(); out.push(l.len() as f64); let mut n = 0; for l in &l { let q = loop_pts(l); n += q.len(); out.push(q.len() as f64); for q in q { out.extend([q.x, q.y]); } } n
}
