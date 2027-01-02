//! Dò đường bao kín quanh một điểm (lệnh HATCH "chọn điểm trong") — bản Rust của `findBoundaryIn` (js/hatch.js) từ bước 2.
//!
//! Cùng thuật toán và cùng thứ tự phép tính với JS (E.primInt, G.lineLine/lineCircle/circleCircle, G.bulgeArc, E.arcPts...),
//! các hàm lượng giác và hypot gọi đúng Math của JS (nhập từ JS) → kết quả trùng từng bit. Sắp xếp ổn định như
//! Array.prototype.sort. Không cấp phát đối tượng cho từng đỉnh/cạnh như JS nên nhanh hơn nhiều với đồ thị lớn.
//!
//! Vùng nhập (glk_inp): px, py, số nguyên thủy n, số mã "outer" m, rồi n × 8 số [loại (0 đoạn, 1 cung), mã nguồn (-1: không có),
//!   đoạn: ax, ay, bx, by, 0, 0 | cung: cx, cy, r, a1, a2, đủ vòng (0/1)], rồi m mã outer.
//! Ra (glk_out): [0] không thấy vùng | [1, số vòng, mỗi vòng: số đỉnh, x, y, b ..., số mã nguồn, mã..., số mã outer, mã..., diện tích,
//!   minx, miny, maxx, maxy] | [-1] dữ liệu lạ (JS tự làm).

#[link(wasm_import_module = "env")]
extern "C" {
    fn js_atan2(y: f64, x: f64) -> f64;
    fn js_cos(x: f64) -> f64;
    fn js_sin(x: f64) -> f64;
    fn js_tan(x: f64) -> f64;
    fn js_hypot(x: f64, y: f64) -> f64;
}

pub(crate) const EPS: f64 = 1e-9;
pub(crate) const TAU: f64 = core::f64::consts::PI * 2.0;
pub(crate) const PI: f64 = core::f64::consts::PI;

#[inline] pub(crate) fn atan2(y: f64, x: f64) -> f64 { unsafe { js_atan2(y, x) } }
#[inline] pub(crate) fn cos(x: f64) -> f64 { unsafe { js_cos(x) } }
#[inline] pub(crate) fn sin(x: f64) -> f64 { unsafe { js_sin(x) } }
#[inline] pub(crate) fn tan(x: f64) -> f64 { unsafe { js_tan(x) } }
#[inline] pub(crate) fn hypot(x: f64, y: f64) -> f64 { unsafe { js_hypot(x, y) } }

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct P { pub x: f64, pub y: f64 }
#[inline] pub(crate) fn pt(x: f64, y: f64) -> P { P { x, y } }
#[inline] pub(crate) fn sub(a: P, b: P) -> P { pt(a.x - b.x, a.y - b.y) }
#[inline] pub(crate) fn dot(a: P, b: P) -> f64 { a.x * b.x + a.y * b.y }
#[inline] pub(crate) fn cross(a: P, b: P) -> f64 { a.x * b.y - a.y * b.x }
#[inline] pub(crate) fn len(a: P) -> f64 { hypot(a.x, a.y) }
#[inline] pub(crate) fn dist(a: P, b: P) -> f64 { hypot(b.x - a.x, b.y - a.y) }
#[inline] pub(crate) fn lerp(a: P, b: P, t: f64) -> P { pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) }
#[inline] pub(crate) fn ang(a: P, b: P) -> f64 { atan2(b.y - a.y, b.x - a.x) }
#[inline] pub(crate) fn polar(p: P, a: f64, d: f64) -> P { pt(p.x + cos(a) * d, p.y + sin(a) * d) }
#[inline] pub(crate) fn norm(a: P) -> P { let l = len(a); if l < EPS { pt(0.0, 0.0) } else { pt(a.x / l, a.y / l) } }
#[inline] pub(crate) fn eq(a: P, b: P, tol: f64) -> bool { (a.x - b.x).abs() <= tol && (a.y - b.y).abs() <= tol }
#[inline] pub(crate) fn norm_ang(a: f64) -> f64 { let a = a % TAU; if a < 0.0 { a + TAU } else { a } }
#[inline] pub(crate) fn sweep(a1: f64, a2: f64) -> f64 { let s = norm_ang(a2 - a1); if s < 1e-12 { TAU } else { s } }
#[inline] pub(crate) fn ang_on_arc(a: f64, a1: f64, a2: f64, tol: f64) -> bool { norm_ang(a - a1) <= sweep(a1, a2) + tol || norm_ang(a - a1) >= TAU - tol }
/// Math.max(0, x) của JS (NaN đi qua)
#[inline] pub(crate) fn max0(x: f64) -> f64 { if x.is_nan() { x } else if x > 0.0 { x } else { 0.0 } }
#[inline] pub(crate) fn js_cmp(a: f64, b: f64) -> core::cmp::Ordering {
    let d = a - b;
    if d < 0.0 { core::cmp::Ordering::Less } else if d > 0.0 { core::cmp::Ordering::Greater } else { core::cmp::Ordering::Equal }
}
#[inline] pub(crate) fn js_round(x: f64) -> f64 { let f = x.floor(); if x - f >= 0.5 { f + 1.0 } else { f } }

/// Nguyên thủy: đoạn (a, b) | cung (c, r, a1, a2, đủ vòng)
#[derive(Clone, Copy)]
pub(crate) struct Prim { pub arc: bool, pub src: f64, pub a: P, pub b: P, pub c: P, pub r: f64, pub a1: f64, pub a2: f64, pub full: bool }

pub(crate) fn line_line(a1: P, a2: P, b1: P, b2: P) -> Option<(P, f64, f64)> {
    let r = sub(a2, a1); let s = sub(b2, b1);
    let den = cross(r, s);
    // Phép thử song song cần |r|·|s| (Math.hypot của JS). Ước lượng bằng sqrt(r·r · s·s) (sai số tương đối < 1e-12): chỉ khi
    // |den| sát ngưỡng mới gọi hypot của JS → cùng kết quả mà tránh 2 lần gọi sang JS cho hầu hết các cặp.
    let est = 1e-12 * ((dot(r, r) * dot(s, s)).sqrt() + 1e-30); let ad = den.abs();
    let par = if ad > est * (1.0 + 1e-9) + 1e-300 { false } else if ad < est * (1.0 - 1e-9) { true } else { ad < 1e-12 * (len(r) * len(s) + 1e-30) };
    if !est.is_finite() && ad < 1e-12 * (len(r) * len(s) + 1e-30) { return None; }
    if est.is_finite() && par { return None; }
    let q = sub(b1, a1);
    let t = cross(q, s) / den; let u = cross(q, r) / den;
    Some((lerp(a1, a2, t), t, u))
}
pub(crate) fn line_circle(a: P, b: P, c: P, r: f64, out: &mut Vec<(P, f64)>) {
    out.clear();
    let d = sub(b, a); let f = sub(a, c);
    let aa = dot(d, d); let bb = 2.0 * dot(f, d); let cc = dot(f, f) - r * r;
    if aa < EPS { return; }
    let mut disc = bb * bb - 4.0 * aa * cc;
    if disc < -1e-9 * aa * r * r { return; }
    if disc < 0.0 { disc = 0.0; }
    let sq = disc.sqrt();
    let t1 = (-bb - sq) / (2.0 * aa); let t2 = (-bb + sq) / (2.0 * aa);
    out.push((lerp(a, b, t1), t1));
    if sq > 1e-12 { out.push((lerp(a, b, t2), t2)); }
}
pub(crate) fn circle_circle(c1: P, r1: f64, c2: P, r2: f64, out: &mut Vec<P>) {
    out.clear();
    let d = dist(c1, c2);
    if d < EPS || d > r1 + r2 + 1e-9 || d < (r1 - r2).abs() - 1e-9 { return; }
    let a = (r1 * r1 - r2 * r2 + d * d) / (2.0 * d);
    let h = max0(r1 * r1 - a * a).sqrt();
    let u = norm(sub(c2, c1)); let m = pt(c1.x + u.x * a, c1.y + u.y * a);
    if h < 1e-12 { out.push(m); return; }
    let n = pt(-u.y, u.x);
    out.push(pt(m.x + n.x * h, m.y + n.y * h)); out.push(pt(m.x - n.x * h, m.y - n.y * h));
}
/// cung đủ vòng được truyền như 'C' (nằm trên cung luôn đúng)
#[inline] pub(crate) fn on_arc(p: &Prim, q: P) -> bool { p.full || ang_on_arc(ang(p.c, q), p.a1, p.a2, 1e-9) }

/// E.primInt(Pi, Pj) (Pi đứng trước trong danh sách)
pub(crate) fn prim_int(pi: &Prim, pj: &Prim, out: &mut Vec<P>, lc: &mut Vec<(P, f64)>, cc: &mut Vec<P>) {
    let (p, q) = if !pi.arc && pj.arc { (pj, pi) } else { (pi, pj) };
    if !p.arc && !q.arc {
        if let Some((x, t, u)) = line_line(p.a, p.b, q.a, q.b) {
            if t > -1e-9 && t < 1.0 + 1e-9 && u > -1e-9 && u < 1.0 + 1e-9 { out.push(x); }
        }
    } else if !q.arc {
        line_circle(q.a, q.b, p.c, p.r, lc);
        for &(x, t) in lc.iter() { if t > -1e-9 && t < 1.0 + 1e-9 && on_arc(p, x) { out.push(x); } }
    } else {
        circle_circle(p.c, p.r, q.c, q.r, cc);
        for &x in cc.iter() { if on_arc(p, x) && on_arc(q, x) { out.push(x); } }
    }
}

/// Băm FxHash (không cần nguồn ngẫu nhiên)
#[derive(Default)]
pub(crate) struct Fx(u64);
impl core::hash::Hasher for Fx {
    fn finish(&self) -> u64 { let mut z = self.0; z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9); z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb); z ^ (z >> 31) }
    fn write(&mut self, b: &[u8]) { for &x in b { self.write_u64(x as u64); } }
    fn write_u64(&mut self, x: u64) { self.0 = (self.0.rotate_left(5) ^ x).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95); }
}

#[derive(Clone, Copy)]
/// Cạnh sau khi cắt: đoạn d = [ax, ay, bx, by, -] | cung d = [cx, cy, r, s, sw] (gọn để đồ thị triệu cạnh không tốn bộ nhớ)
struct Edge { d: [f64; 5], src: f64, v0: u32, v1: u32, arc: bool }
impl Edge {
    #[inline] fn line(a: P, b: P, src: f64) -> Edge { Edge { d: [a.x, a.y, b.x, b.y, 0.0], src, v0: 0, v1: 0, arc: false } }
    #[inline] fn arc(c: P, r: f64, s: f64, sw: f64, src: f64) -> Edge { Edge { d: [c.x, c.y, r, s, sw], src, v0: 0, v1: 0, arc: true } }
    #[inline] fn a(&self) -> P { pt(self.d[0], self.d[1]) }
    #[inline] fn b(&self) -> P { pt(self.d[2], self.d[3]) }
    #[inline] fn c(&self) -> P { pt(self.d[0], self.d[1]) }
    #[inline] fn r(&self) -> f64 { self.d[2] }
    #[inline] fn s(&self) -> f64 { self.d[3] }
    #[inline] fn sw(&self) -> f64 { self.d[4] }
}
#[inline] fn at(e: &Edge, f: f64) -> P { if e.arc { polar(e.c(), e.s() + e.sw() * f, e.r()) } else { lerp(e.a(), e.b(), f) } }

/// E.arcPts(c, r, a1, a2)
fn arc_pts(c: P, r: f64, a1: f64, a2: f64, out: &mut Vec<P>) {
    out.clear();
    let sw = sweep(a1, a2);
    let n = 8f64.max(256f64.min((sw / (TAU / 96.0)).ceil())) as usize;
    for i in 0..=n { out.push(polar(c, a1 + sw * i as f64 / n as f64, r)); }
}

#[derive(Clone, Copy)]
struct LP { x: f64, y: f64, b: f64 }
/// G.bulgeArc → (r, a1, a2)
fn bulge_arc(p1: P, p2: P, b: f64) -> (f64, f64, f64) {
    let d = dist(p1, p2); let s = d / 2.0;
    let m = pt((p1.x + p2.x) / 2.0, (p1.y + p2.y) / 2.0);
    let dd = sub(p2, p1); let n = norm(pt(-dd.y, dd.x));
    let off = s * (1.0 - b * b) / (2.0 * b);
    let c = pt(m.x + n.x * off, m.y + n.y * off);
    let r = s * (1.0 + b * b) / (2.0 * b.abs());
    let (mut a1, mut a2) = (ang(c, p1), ang(c, p2));
    if b < 0.0 { core::mem::swap(&mut a1, &mut a2); }
    (r, a1, a2)
}
/// Diện tích có dấu của vòng (loopArea)
fn loop_area(lp: &[LP]) -> f64 {
    let n = lp.len(); let mut a = 0.0;
    for i in 0..n { let (p, q) = (lp[i], lp[(i + 1) % n]); a += p.x * q.y - q.x * p.y; }
    a /= 2.0;
    for i in 0..n {
        let (p, q) = (lp[i], lp[(i + 1) % n]);
        if p.b != 0.0 && !p.b.is_nan() && p.b.abs() > 1e-12 && !eq(pt(p.x, p.y), pt(q.x, q.y), 1e-12) {
            let (r, a1, a2) = bulge_arc(pt(p.x, p.y), pt(q.x, q.y), p.b); let th = sweep(a1, a2);
            a += (if p.b > 0.0 { 1.0 } else { -1.0 }) * r * r * (th - sin(th)) / 2.0;
        }
    }
    a
}
/// inside([pts], p): chẵn–lẻ
fn inside(pts: &[P], p: P) -> bool {
    let mut c = false; let n = pts.len(); if n == 0 { return false; }
    let mut j = n - 1;
    for i in 0..n {
        let (a, b) = (pts[i], pts[j]);
        if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { c = !c; }
        j = i;
    }
    c
}

/// Đa giác chia dải theo y để thử điểm trong/ngoài nhanh: chỉ các cạnh có khoảng y chạm dải của điểm mới có thể đổi chẵn–lẻ
/// (điều kiện (a.y > p.y) != (b.y > p.y)) → cùng tập cạnh được lật như `inside`, cùng kết quả.
struct Bands { y0: f64, h: f64, nb: usize, idx: Vec<Vec<u32>> }
impl Bands {
    fn new(pts: &[P]) -> Bands {
        let n = pts.len(); let (mut y0, mut y1) = (f64::INFINITY, f64::NEG_INFINITY);
        for p in pts { if p.y < y0 { y0 = p.y; } if p.y > y1 { y1 = p.y; } }
        let nb = (n / 4).clamp(1, 1 << 16); let h = (y1 - y0) / nb as f64;
        let mut b = Bands { y0, h, nb, idx: Vec::new() };
        if n == 0 || !(h > 0.0) || !h.is_finite() { b.nb = 0; return b; }
        // cạnh dài trải nhiều dải: tổng quá lớn thì thử thẳng như cũ
        let mut tot = 0usize; let mut j = n - 1;
        for i in 0..n { let (lo, hi) = (pts[i].y.min(pts[j].y), pts[i].y.max(pts[j].y)); tot += b.band(hi) - b.band(lo) + 1; j = i; }
        if tot > 16 * n + 1024 { b.nb = 0; return b; }
        b.idx = vec![Vec::new(); nb]; let mut j = n - 1;
        for i in 0..n { let (lo, hi) = (pts[i].y.min(pts[j].y), pts[i].y.max(pts[j].y)); let (a, c) = (b.band(lo), b.band(hi)); for k in a..=c { b.idx[k].push(i as u32); } j = i; }
        b
    }
    #[inline] fn band(&self, y: f64) -> usize { let k = ((y - self.y0) / self.h).floor(); if !(k > 0.0) { 0 } else if k >= self.nb as f64 { self.nb - 1 } else { k as usize } }
    /// = inside(pts, p)
    fn inside(&self, pts: &[P], p: P) -> bool {
        if self.nb == 0 { return inside(pts, p); }
        let n = pts.len(); let mut c = false;
        // dải của p mở rộng ±1 để chắc chắn gồm mọi cạnh có khoảng y chứa p.y (sai số làm tròn khi chia dải)
        let k = self.band(p.y); let (a, z) = (k.saturating_sub(1), (k + 1).min(self.nb - 1));
        let mut last = u32::MAX; let mut tmp: Vec<u32> = Vec::new();
        for kk in a..=z { tmp.extend_from_slice(&self.idx[kk]); }
        tmp.sort_unstable();
        for &i in tmp.iter() {
            if i == last { continue; } last = i; let i = i as usize; let j = if i == 0 { n - 1 } else { i - 1 };
            let (pa, pb) = (pts[i], pts[j]);
            if (pa.y > p.y) != (pb.y > p.y) && p.x < (pb.x - pa.x) * (p.y - pa.y) / (pb.y - pa.y) + pa.x { c = !c; }
        }
        c
    }
}

struct Face { lp: Vec<LP>, pts: Vec<P>, src: Vec<f64>, area: f64 }

/// Đồ thị mặt của một nhóm nét: chỉ phụ thuộc các nét, nên dò nhiều điểm trên cùng nhóm nét thì dựng một lần
pub struct Graph { faces: Vec<Face>, ncode: usize }

/// Dò một lần: dựng đồ thị rồi hỏi ngay
pub fn find(inp: &[f64], out: &mut Vec<f64>) {
    let (n, m) = (inp[2] as usize, inp[3] as usize);
    match build(inp) { None => { out.clear(); out.push(-1.0); } Some(g) => ask(&g, inp[0], inp[1], &inp[4 + 8 * n..4 + 8 * n + m], out) }
}

/// Bước 2–6: cắt nét tại giao điểm, dựng đồ thị, lần theo các mặt. None: dữ liệu lạ
pub fn build(inp: &[f64]) -> Option<Graph> {
    let n = inp[2] as usize;
    let mut prims: Vec<Prim> = Vec::with_capacity(n);
    for i in 0..n {
        let d = &inp[4 + 8 * i..12 + 8 * i];
        if d[2..8].iter().any(|v| !v.is_finite()) { continue; } // nét có số lạ (không phải số, vô hạn): bỏ
        if d[0] == 0.0 { prims.push(Prim { arc: false, src: d[1], a: pt(d[2], d[3]), b: pt(d[4], d[5]), c: pt(0.0, 0.0), r: 0.0, a1: 0.0, a2: 0.0, full: false }); }
        else { prims.push(Prim { arc: true, src: d[1], a: pt(0.0, 0.0), b: pt(0.0, 0.0), c: pt(d[2], d[3]), r: d[4], a1: d[5], a2: d[6], full: d[7] != 0.0 }); }
    }

    let n = prims.len();
    // 2. cắt tại giao điểm
    let pb: Vec<[f64; 4]> = prims.iter().map(|p| if !p.arc { [p.a.x.min(p.b.x), p.a.x.max(p.b.x), p.a.y.min(p.b.y), p.a.y.max(p.b.y)] } else { [p.c.x - p.r, p.c.x + p.r, p.c.y - p.r, p.c.y + p.r] }).collect();
    let tol = 1e-7;
    let mut cuts: Vec<Vec<P>> = vec![Vec::new(); n];
    {
        // Lọc cặp bằng cây khung bao (chia đôi theo trung vị trên trục dài hơn; thích nghi với bản vẽ dồn cục). Trước đây quét
        // theo x: vài nét dài xuyên bản vẽ phải so với mọi nét → hàng tỉ phép thử. Mỗi cặp (i < j) có khung chồng nhau (theo phép
        // thử với tol như JS) được tính đúng một lần, cùng thứ tự đối số; thứ tự điểm cắt khác nhưng sau đó chỉ dùng tham số đã
        // sắp xếp → kết quả như nhau.
        let (mut tmp, mut lc, mut cc) = (Vec::new(), Vec::new(), Vec::new());
        // phần tử: khung bao + tâm + chỉ số, nằm liền nhau (chia theo trung vị không phải nhảy ngẫu nhiên trong bộ nhớ)
        #[derive(Clone, Copy)] struct It { b: [f64; 4], c: [f64; 2], i: u32 }
        let mut its: Vec<It> = (0..n).map(|i| { let b = pb[i]; It { b, c: [b[0] + b[1], b[2] + b[3]], i: i as u32 } }).collect();
        // nút: [minx, maxx, miny, maxy], con trái/phải hoặc đoạn lá [s, e)
        struct Node { b: [f64; 4], l: u32, r: u32, s: u32, e: u32 }
        let mut nodes: Vec<Node> = Vec::with_capacity(n / 2 + 2);
        let mut st: Vec<(usize, usize, usize)> = Vec::new();
        if n > 0 { nodes.push(Node { b: [0.0; 4], l: 0, r: 0, s: 0, e: n as u32 }); st.push((0, 0, n)); }
        while let Some((k, s0, e0)) = st.pop() {
            let mut bb = [f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY];
            for t in &its[s0..e0] { let b = &t.b; bb[0] = bb[0].min(b[0]); bb[1] = bb[1].max(b[1]); bb[2] = bb[2].min(b[2]); bb[3] = bb[3].max(b[3]); }
            nodes[k].b = bb;
            if e0 - s0 <= 4 { nodes[k].s = s0 as u32; nodes[k].e = e0 as u32; continue; }
            let ax = if bb[1] - bb[0] >= bb[3] - bb[2] { 0 } else { 1 };
            let mid = (s0 + e0) / 2;
            its[s0..e0].select_nth_unstable_by(mid - s0, |a, b| a.c[ax].partial_cmp(&b.c[ax]).unwrap_or(core::cmp::Ordering::Equal));
            let l = nodes.len(); nodes.push(Node { b: [0.0; 4], l: 0, r: 0, s: 0, e: 0 }); nodes.push(Node { b: [0.0; 4], l: 0, r: 0, s: 0, e: 0 });
            nodes[k].l = l as u32; nodes[k].r = (l + 1) as u32; nodes[k].s = 0; nodes[k].e = 0;
            st.push((l, s0, mid)); st.push((l + 1, mid, e0));
        }
        let ids: Vec<u32> = its.iter().map(|t| t.i).collect();
        let pbo: Vec<[f64; 4]> = its.iter().map(|t| t.b).collect(); drop(its);
        // Cây tự giao: duyệt cặp nút (A, B) có khung chồng nhau; lá–lá thì thử từng cặp nét. Mỗi cặp nét gặp đúng một lần.
        let ov = |x: &[f64; 4], y: &[f64; 4]| !(x[1] < y[0] - tol || y[1] < x[0] - tol || x[3] < y[2] - tol || y[3] < x[2] - tol);
        let leaf = |nd: &Node| nd.e > nd.s;
        // dữ liệu sắp theo thứ tự lá (các nét gần nhau nằm liền nhau trong bộ nhớ); x, y là vị trí trong thứ tự này
        let mut test = |x: usize, y: usize, cuts: &mut Vec<Vec<P>>| {
            if !ov(&pbo[x], &pbo[y]) { return; }
            let (i, j) = (ids[x] as usize, ids[y] as usize);
            let (i, j, x, y) = if i < j { (i, j, x, y) } else { (j, i, y, x) };
            tmp.clear(); prim_int(&prims[i], &prims[j], &mut tmp, &mut lc, &mut cc); let _ = (x, y);
            for &p in tmp.iter() { cuts[i].push(p); cuts[j].push(p); }
        };
        let mut st2: Vec<(u32, u32)> = Vec::new(); if !nodes.is_empty() { st2.push((0, 0)); }
        while let Some((a, b)) = st2.pop() {
            let (na, nb) = (&nodes[a as usize], &nodes[b as usize]);
            if a == b {
                if leaf(na) { for x in na.s as usize..na.e as usize { for y in x + 1..na.e as usize { test(x, y, &mut cuts); } } }
                else { st2.push((na.l, na.l)); st2.push((na.r, na.r)); st2.push((na.l, na.r)); }
                continue;
            }
            if !ov(&na.b, &nb.b) { continue; }
            match (leaf(na), leaf(nb)) {
                (true, true) => { for x in na.s as usize..na.e as usize { if !ov(&pbo[x], &nb.b) { continue; } for y in nb.s as usize..nb.e as usize { test(x, y, &mut cuts); } } }
                (false, true) => { st2.push((na.l, b)); st2.push((na.r, b)); }
                (true, false) => { st2.push((a, nb.l)); st2.push((a, nb.r)); }
                (false, false) => {
                    // tách nút lớn hơn
                    let sa = (na.b[1] - na.b[0]).max(na.b[3] - na.b[2]); let sb = (nb.b[1] - nb.b[0]).max(nb.b[3] - nb.b[2]);
                    if sa >= sb { st2.push((na.l, b)); st2.push((na.r, b)); } else { st2.push((a, nb.l)); st2.push((a, nb.r)); }
                }
            }
        }
    }
    drop(pb);
    let ncut: usize = cuts.iter().map(|c| c.len()).sum();
    let mut edges: Vec<Edge> = Vec::with_capacity(n + ncut + 16);
    let mut ts: Vec<f64> = Vec::new();
    for (i, p) in prims.iter().enumerate() {
        ts.clear();
        if !p.arc {
            let d = sub(p.b, p.a); let l2 = dot(d, d);
            ts.push(0.0); ts.push(1.0); for &q in cuts[i].iter() { ts.push(dot(sub(q, p.a), d) / l2); }
            ts.retain(|&t| t >= -1e-9 && t <= 1.0 + 1e-9); ts.sort_by(|a, b| js_cmp(*a, *b));
            for k in 0..ts.len().saturating_sub(1) {
                if ts[k + 1] - ts[k] > 1e-9 { edges.push(Edge::line(lerp(p.a, p.b, ts[k]), lerp(p.a, p.b, ts[k + 1]), p.src)); }
            }
        } else {
            let sw = if p.full { TAU } else { sweep(p.a1, p.a2) };
            for &q in cuts[i].iter() { let t = norm_ang(ang(p.c, q) - p.a1); if t <= sw + 1e-9 { ts.push(t); } }
            if !p.full { ts.push(0.0); ts.push(sw); }
            ts.sort_by(|a, b| js_cmp(*a, *b));
            let srt = ts.clone(); ts.clear(); for k in 0..srt.len() { if k == 0 || srt[k] - srt[k - 1] > 1e-9 { ts.push(srt[k]); } }
            if p.full {
                if ts.is_empty() { ts.push(0.0); }
                for k in 0..ts.len() { let s = ts[k]; let e = if k + 1 < ts.len() { ts[k + 1] } else { ts[0] + TAU }; edges.push(Edge::arc(p.c, p.r, p.a1 + s, e - s, p.src)); }
            } else {
                for k in 0..ts.len().saturating_sub(1) { edges.push(Edge::arc(p.c, p.r, p.a1 + ts[k], ts[k + 1] - ts[k], p.src)); }
            }
        }
    }
    let ncode = prims.iter().fold(0usize, |m, p| if p.src >= 0.0 { m.max(p.src as usize + 1) } else { m });
    drop(cuts); drop(prims); // không dùng nữa: trả bộ nhớ cho các bước sau
    // 3. đỉnh: khoá = (round(x·1e5), round(y·1e5)) như chuỗi khoá của JS (-0 = 0)
    let key = |q: P| -> (u64, u64) { let f = |v: f64| { let r = js_round(v * 1e5); (if r == 0.0 { 0.0 } else { r }).to_bits() }; (f(q.x), f(q.y)) };
    let mut vmap: std::collections::HashMap<(u64, u64), usize, core::hash::BuildHasherDefault<Fx>> = Default::default();
    let mut nv = 0usize; vmap.reserve(edges.len() + 16);
    for e in edges.iter_mut() {
        for w in 0..2 {
            let q = at(e, if w == 0 { 0.0 } else { 1.0 }); let k = key(q);
            let id = *vmap.entry(k).or_insert_with(|| { nv += 1; nv - 1 });
            if w == 0 { e.v0 = id as u32; } else { e.v1 = id as u32; }
        }
    }
    // 4. bỏ cạnh treo (lõi bậc 2), giữ thứ tự
    let mut deg = vec![0usize; nv]; let mut inc: Vec<Vec<usize>> = vec![Vec::new(); nv];
    for (k, e) in edges.iter().enumerate() { let (v0, v1) = (e.v0 as usize, e.v1 as usize); deg[v0] += 1; deg[v1] += 1; inc[v0].push(k); if v1 != v0 { inc[v1].push(k); } }
    let mut dead = vec![false; edges.len()];
    let mut q: Vec<usize> = (0..nv).filter(|&v| deg[v] <= 1).collect();
    while let Some(v) = q.pop() {
        for idx in 0..inc[v].len() {
            let k = inc[v][idx]; if dead[k] { continue; } dead[k] = true;
            for u in [edges[k].v0 as usize, edges[k].v1 as usize] { deg[u] -= 1; if deg[u] == 1 && u != v { q.push(u); } }
        }
    }
    let alive: Vec<usize> = (0..edges.len()).filter(|&k| !dead[k]).collect();
    // 5. nửa cạnh (2k: thuận, 2k+1: ngược), sắp góc tại mỗi đỉnh
    let nh = alive.len() * 2;
    let mut hang = vec![0f64; nh]; let mut hto = vec![0usize; nh];
    let mut outs: Vec<Vec<usize>> = vec![Vec::new(); nv];
    for (a, &k) in alive.iter().enumerate() {
        let e = &edges[k];
        let l = if !e.arc { dist(e.a(), e.b()) } else { e.r() * e.sw() }; let f = 0.01f64.min(1e-3 / l.max(1e-9) * 10.0);
        hang[2 * a] = ang(at(e, 0.0), at(e, f)); hto[2 * a] = e.v1 as usize;
        hang[2 * a + 1] = ang(at(e, 1.0), at(e, 1.0 - f)); hto[2 * a + 1] = e.v0 as usize;
        outs[e.v0 as usize].push(2 * a); outs[e.v1 as usize].push(2 * a + 1);
    }
    let mut hpos = vec![0usize; nh];
    for o in outs.iter_mut() { o.sort_by(|&a, &b| js_cmp(hang[a], hang[b])); for (i, &h) in o.iter().enumerate() { hpos[h] = i; } }
    let next = |h: usize| -> usize { let o = &outs[hto[h]]; let i = hpos[h ^ 1]; o[(i + o.len() - 1) % o.len()] };
    // 6. lần theo các mặt
    let mut faces: Vec<Face> = Vec::new(); let mut seen = vec![false; nh];
    let mut stamp = vec![usize::MAX; ncode]; // mã nguồn đã có trong mặt đang dựng (thay cho tìm tuyến tính)
    let mut cyc: Vec<usize> = Vec::new(); let mut ap: Vec<P> = Vec::new();
    for h in 0..nh {
        if seen[h] { continue; }
        cyc.clear(); let mut c = h; let mut guard = 0u32;
        loop { if seen[c] { break; } let g = guard; guard += 1; if !(g < 100000) { break; } seen[c] = true; cyc.push(c); c = next(c); }
        if c != h { continue; }
        // đặt sẵn dung lượng (mặt lớn có hàng triệu điểm: tăng dần từng lần gấp đôi rất chậm)
        let (mut nl, mut np) = (0usize, 0usize);
        for &he in cyc.iter() { let e = &edges[alive[he >> 1]]; if !e.arc { nl += 1; np += 1; } else { nl += 2; np += 8f64.max(256f64.min((sweep(e.s(), e.s() + e.sw()) / (TAU / 96.0)).ceil())) as usize; } }
        let mut lp: Vec<LP> = Vec::with_capacity(nl); let mut pts: Vec<P> = Vec::with_capacity(np); let mut src: Vec<f64> = Vec::new();
        for &he in cyc.iter() {
            let e = &edges[alive[he >> 1]]; let rev = he & 1 == 1;
            if e.src >= 0.0 { let c = e.src as usize; if stamp[c] != faces.len() { stamp[c] = faces.len(); src.push(e.src); } }
            if !e.arc { let s = if rev { e.b() } else { e.a() }; lp.push(LP { x: s.x, y: s.y, b: 0.0 }); pts.push(s); }
            else {
                let nseg = if e.sw() > PI { 2usize } else { 1 }; let bg = tan(e.sw() / nseg as f64 / 4.0) * (if rev { -1.0 } else { 1.0 });
                for k in 0..nseg { let f = if rev { 1.0 - k as f64 / nseg as f64 } else { k as f64 / nseg as f64 }; let s = at(e, f); lp.push(LP { x: s.x, y: s.y, b: bg }); }
                arc_pts(e.c(), e.r(), e.s(), e.s() + e.sw(), &mut ap); if rev { ap.reverse(); }
                pts.extend_from_slice(&ap[..ap.len() - 1]);
            }
        }
        let area = loop_area(&lp);
        faces.push(Face { lp, pts, src, area });
    }
    Some(Graph { faces, ncode })
}

/// Bước 7–8: vùng chứa điểm (px, py) và các đảo của nó. outer: mã các đối tượng bao ngoài bắt buộc (rỗng: không đòi)
pub fn ask(g: &Graph, px: f64, py: f64, outer: &[f64], out: &mut Vec<f64>) {
    out.clear(); let (faces, ncode, p0) = (&g.faces, g.ncode, pt(px, py));
    let outer: Option<&[f64]> = if outer.is_empty() { None } else { Some(outer) };
    // 7. mặt nhỏ nhất chứa điểm
    let ok_face = |f: &Face| match &outer { None => true, Some(o) => o.iter().all(|id| f.src.contains(id)) };
    let mut best: Option<usize> = None;
    for (i, f) in faces.iter().enumerate() {
        if f.area > 1e-12 && ok_face(f) && inside(&f.pts, p0) && (best.is_none() || f.area < faces[best.unwrap()].area) { best = Some(i); }
    }
    if best.is_none() {
        if let Some(o) = &outer {
            let c: Vec<usize> = (0..faces.len()).filter(|&i| { let f = &faces[i]; f.area > 1e-12 && f.src.len() == o.len() && ok_face(f) }).collect();
            if c.len() == 1 { best = Some(c[0]); }
        }
    }
    let b = match best { None => { out.push(0.0); return; } Some(b) => b };
    // 8. đảo (cùng điều kiện như JS; thử trong/ngoài qua dải y, so trùng đỉnh qua lưới băm — kết quả như nhau)
    let bf = &faces[b];
    let bb = if bf.pts.len() > 64 { Some(Bands::new(&bf.pts)) } else { None };
    let in_b = |p: P| match &bb { Some(x) => x.inside(&bf.pts, p), None => inside(&bf.pts, p) };
    let cell = 4e-6; let ck = |v: f64| (v / cell).floor() as i64;
    let mut grid: Option<std::collections::HashMap<(i64, i64), Vec<u32>, core::hash::BuildHasherDefault<Fx>>> = None;
    let mut on_b = |p: P| -> bool {
        if bf.pts.len() <= 64 || !(p.x / cell).is_finite() || !(p.y / cell).is_finite() { return bf.pts.iter().any(|&q| eq(p, q, 1e-6)); }
        let g = grid.get_or_insert_with(|| { let mut g: std::collections::HashMap<(i64, i64), Vec<u32>, core::hash::BuildHasherDefault<Fx>> = Default::default(); for (i, q) in bf.pts.iter().enumerate() { g.entry((ck(q.x), ck(q.y))).or_default().push(i as u32); } g });
        let (cx, cy) = (ck(p.x), ck(p.y));
        for dx in -1..=1 { for dy in -1..=1 { if let Some(v) = g.get(&(cx + dx, cy + dy)) { if v.iter().any(|&i| eq(p, bf.pts[i as usize], 1e-6)) { return true; } } } }
        false
    };
    let mut isl0: Vec<usize> = Vec::new();
    for i in 0..faces.len() {
        let f = &faces[i];
        if f.area < -1e-12 && -f.area < bf.area && !(f.pts.len() == bf.pts.len() && (f.area + bf.area).abs() <= 1e-6 * bf.area) && in_b(f.pts[0]) && (outer.is_some() || !inside(&f.pts, p0))
            && f.pts.iter().all(|&p| in_b(p) || on_b(p)) { isl0.push(i); }
    }
    // khoảng y của từng đảo: điểm ngoài khoảng [miny, maxy) không thể nằm trong (không cạnh nào vắt qua)
    let yr: Vec<(f64, f64)> = isl0.iter().map(|&g| faces[g].pts.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), p| (a.min(p.y), b.max(p.y)))).collect();
    let isl: Vec<usize> = (0..isl0.len()).filter(|&fi| { let f = isl0[fi]; let q = faces[f].pts[0];
        !(0..isl0.len()).any(|gi| { let g = isl0[gi]; g != f && -faces[g].area > -faces[f].area && q.y >= yr[gi].0 && q.y <= yr[gi].1 && inside(&faces[g].pts, q) }) }).map(|fi| isl0[fi]).collect();
    out.push(1.0); out.push((1 + isl.len()) as f64);
    for &fi in core::iter::once(&b).chain(isl.iter()) { let f = &faces[fi]; out.push(f.lp.len() as f64); for l in f.lp.iter() { out.push(l.x); out.push(l.y); out.push(l.b); } }
    let mut src: Vec<f64> = bf.src.clone(); let mut mark = vec![false; ncode]; for &s in src.iter() { mark[s as usize] = true; }
    for &fi in isl.iter() { for &s in faces[fi].src.iter() { if !mark[s as usize] { mark[s as usize] = true; src.push(s); } } }
    out.push(src.len() as f64); out.extend_from_slice(&src);
    out.push(bf.src.len() as f64); out.extend_from_slice(&bf.src);
    let mut sum = 0.0; for &fi in isl.iter() { sum += faces[fi].area; } out.push(bf.area + sum);
    let (mut x0, mut y0, mut x1, mut y1) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for p in bf.pts.iter() { if p.x < x0 { x0 = p.x; } if p.y < y0 { y0 = p.y; } if p.x > x1 { x1 = p.x; } if p.y > y1 { y1 = p.y; } }
    out.push(x0); out.push(y0); out.push(x1); out.push(y1);
    // đảo nằm trong đảo (kiểu Normal): vòng + đối tượng nguồn chưa có trong danh sách trên
    let deep: Vec<usize> = if isl.len() == isl0.len() { Vec::new() } else { let mut on = vec![false; faces.len()]; for &i in isl.iter() { on[i] = true; } isl0.iter().copied().filter(|&i| !on[i]).collect() };
    out.push(deep.len() as f64);
    if !deep.is_empty() {
        for &fi in deep.iter() { let f = &faces[fi]; out.push(f.lp.len() as f64); for l in f.lp.iter() { out.push(l.x); out.push(l.y); out.push(l.b); } }
        let mut ds: Vec<f64> = Vec::new(); for &fi in deep.iter() { for &s in faces[fi].src.iter() { if !mark[s as usize] { mark[s as usize] = true; ds.push(s); } } }
        out.push(ds.len() as f64); out.extend_from_slice(&ds);
    }
}
/// Đường bao ngoài của từng cụm nét (mặt có diện tích âm) → số vòng, mỗi vòng: số đỉnh, x y b…; số mã nguồn của mọi mặt, các mã. Trống: không có
pub fn outline(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); let Some(g) = build(inp) else { return }; let fs: Vec<&Face> = g.faces.iter().filter(|f| f.area < -1e-12).collect(); if fs.is_empty() { return; }
    out.push(fs.len() as f64); for f in fs { out.push(f.lp.len() as f64); for l in f.lp.iter() { out.extend([l.x, l.y, l.b]); } }
    let mut mark = vec![false; g.ncode]; let mut ids = Vec::new(); for f in g.faces.iter() { for &s in f.src.iter() { if !mark[s as usize] { mark[s as usize] = true; ids.push(s); } } }
    out.push(ids.len() as f64); out.extend(ids);
}
