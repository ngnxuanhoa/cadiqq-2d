//! Đường conic tổng quát (parabol, hyperbol, cả elip rất dài) tìm từ các điểm, dùng cho OVERKILL (ovk.rs) khi các spline không cùng nằm trên một đường tròn, elip.
//! Đường viết ngầm F(x, y) = 0 trong hệ trục quay theo dây cung, co giãn theo độ vồng nên không cần tâm: tính đúng cả parabol (tâm ở vô cực) và mảnh rất thoải.
use crate::geo::*;
use crate::ovk::{frame, lsq};
use crate::spl::Sp;

/// F = a x² + b xy + c y² + d x + e y + f; (dx, dy): hướng mà vị trí dọc đường luôn tăng (tiếp tuyến ở đỉnh); par: đúng là parabol, ell: elip
pub struct Cone { o: P, u: f64, v: f64, sx: f64, sy: f64, m: [f64; 6], d: (f64, f64), pub par: bool, pub ell: bool }
/// Hai đầu của một đường nằm trên conic: vị trí, điểm; vị trí đầu nhỏ hơn cuối
#[derive(Clone, Copy)]
pub struct Ends { pub t0: f64, pub p0: P, pub t1: f64, pub p1: P }
impl Cone {
    /// Khớp với các điểm (điểm, trọng số) → [parabol, conic đủ năm ẩn]
    pub fn fit(q: &[(P, f64)]) -> [Option<Cone>; 2] {
        let Some((o, t0, sx, sy, l)) = frame(q) else { return [None, None] };
        // Chia cho độ dốc để sai số tính theo khoảng cách thật
        let wt = |m: &[f64; 6], x: f64, y: f64, w: f64| { let h = hypot((2.0 * m[0] * x + m[1] * y + m[3]) / sx, (m[1] * x + 2.0 * m[2] * y + m[4]) / sy); if h > 0.0 { w / (h * sy) } else { 0.0 } };
        let mut m: Option<[f64; 6]> = None;
        for _ in 0..4 { m = lsq(l.iter().map(|&(x, y, w)| { let w = m.as_ref().map_or(w, |m| wt(m, x, y, w)); ([x * x * w, x * y * w, y * y * w, x * w, y * w], w) })).map(|[a, b, c, d, e]| [a, b, c, d, e, -1.0]); if m.is_none() { return [None, None]; } }
        let free = m.unwrap(); let make = |m, par| Cone::new(o, t0, sx, sy, m, par);
        // Parabol: b² = 4ac. Đặt hệ số bậc hai lớn hơn bằng 1, tuyến tính hoá điều kiện quanh b của lượt trước (Newton)
        let turn = free[2].abs() > free[0].abs(); let (big, mut b) = (if turn { free[2] } else { free[0] }, free[1]); if big == 0.0 { return [None, make(free, false)]; } b /= big;
        let full = |b: f64, d: f64, e: f64, f: f64| if turn { [b * b / 4.0, b, 1.0, e, d, f] } else { [1.0, b, b * b / 4.0, d, e, f] }; let mut k = free.map(|x| x / big); let mut par = None;
        for _ in 0..8 {
            let r = lsq(l.iter().map(|&(x, y, w)| { let w = wt(&k, x, y, w); let (x, y) = if turn { (y, x) } else { (x, y) }; ([(x * y + b / 2.0 * y * y) * w, x * w, y * w, w], (b * b / 4.0 * y * y - x * x) * w) }));
            let Some([b1, d, e, f]) = r else { par = None; break }; let near = (b1 - b).abs() <= 1e-14 * (1.0 + b1.abs()); b = b1; k = full(b, d, e, f); par = Some(k); if near { break; }
        }
        [par.and_then(|k| make(k, true)), make(free, false)]
    }
    fn new(o: P, t0: f64, sx: f64, sy: f64, m: [f64; 6], par: bool) -> Option<Cone> {
        if !m.iter().all(|x| x.is_finite()) { return None; } let [a, b, c, d, e, f] = m; let t = 4.0 * a * c - b * b; let th = atan2(b / sx / sy, a / sx / sx - c / sy / sy) / 2.0; let g = (cos(th), sin(th)); // g: hướng riêng ứng với trị riêng lớn hơn
        let dir = if par { g } else if t > 0.0 { (1.0, 0.0) } else { let z = f + (d * (b * e - 2.0 * c * d) + e * (b * d - 2.0 * a * e)) / t / 2.0; if z < 0.0 { (-g.1, g.0) } else { g } };
        Some(Cone { o, u: cos(t0), v: sin(t0), sx, sy, m, d: dir, par, ell: !par && t > 0.0 })
    }
    fn local(&self, q: P) -> (f64, f64) { let (x, y) = (q.x - self.o.x, q.y - self.o.y); ((x * self.u + y * self.v) / self.sx, (y * self.u - x * self.v) / self.sy) }
    fn world(&self, x: f64, y: f64) -> P { let (x, y) = (x * self.sx, y * self.sy); p(self.o.x + x * self.u - y * self.v, self.o.y + x * self.v + y * self.u) }
    fn val(&self, x: f64, y: f64) -> (f64, f64, f64) { let [a, b, c, d, e, f] = self.m; (a * x * x + b * x * y + c * y * y + d * x + e * y + f, 2.0 * a * x + b * y + d, b * x + 2.0 * c * y + e) }
    /// Chân đường vuông góc (toạ độ riêng) và khoảng cách
    fn foot(&self, q: P) -> (f64, f64, f64) { let (x, y) = self.local(q); let (f, gx, gy) = self.val(x, y); let (gx, gy) = (gx / self.sx, gy / self.sy); let h = gx * gx + gy * gy; if !(h > 0.0) { return (x, y, f64::INFINITY); } (x - f * gx / h / self.sx, y - f * gy / h / self.sy, f.abs() / h.sqrt()) }
    /// Khoảng cách từ q tới đường, vị trí dọc đường
    pub fn at(&self, q: P) -> (f64, f64) { let (x, y, d) = self.foot(q); (d, x * self.sx * self.d.0 + y * self.sy * self.d.1) }
    /// Các điểm q nằm trên đường (lệch không quá lim) và chạy một chiều → hai đầu
    pub fn way(&self, q: &[P], lim: f64) -> Option<Ends> {
        let (mut last, mut first, mut dir) = (0.0, 0.0, 0.0);
        for (i, &v) in q.iter().enumerate() { let (d, t) = self.at(v); if !(d <= lim) { return None; } if i == 0 { first = t; last = t; continue; } let s = t - last; if s.abs() > lim * 1e-3 { if s * dir < 0.0 { return None; } dir = sign(s); last = t; } }
        let (a, b, t) = (*q.first()?, *q.last()?, self.at(*q.last()?).1); if dir > 0.0 { Some(Ends { t0: first, p0: a, t1: t, p1: b }) } else if dir < 0.0 { Some(Ends { t0: t, p0: b, t1: first, p1: a }) } else { None }
    }
    /// Đoạn từ a tới b viết thành Bézier bậc hai có trọng số → (giao hai tiếp tuyến, trọng số: 1 parabol, > 1 hyperbol, < 1 elip)
    pub fn arc(&self, a: P, b: P) -> Option<(P, f64)> {
        let ((x0, y0, _), (x1, y1, _)) = (self.foot(a), self.foot(b)); let ((_, a0, b0), (_, a1, b1)) = (self.val(x0, y0), self.val(x1, y1)); let (c0, c1, t) = (a0 * x0 + b0 * y0, a1 * x1 + b1 * y1, a0 * b1 - a1 * b0);
        let (x, y) = ((c0 * b1 - c1 * b0) / t, (a0 * c1 - a1 * c0) / t); let w = if self.par { 1.0 } else { (-self.val((x0 + x1) / 2.0, (y0 + y1) / 2.0).0 / self.val(x, y).0).sqrt() }; if !(x.is_finite() && y.is_finite() && w > 0.0 && w <= 1e4) { return None; } Some((self.world(x, y), w))
    }
    /// Spline đúng bằng đoạn từ a tới b; hyperbol dài chia thành nhiều nhịp để tham số rải đều
    pub fn spline(&self, a: P, b: P, tol: f64) -> Option<Sp> {
        let (m, mut w) = self.arc(a, b)?; let mut c = vec![a, m, b];
        while w > 1.5 {
            let mut n = vec![c[0]]; for s in c.windows(3).step_by(2) { let f = |a: P, b: P| p((a.x + b.x * w) / (1.0 + w), (a.y + b.y * w) / (1.0 + w)); let (u, v) = (f(s[0], s[1]), f(s[2], s[1])); n.extend([u, lerp(u, v, 0.5), v, s[2]]); } c = n; w = ((1.0 + w) / 2.0).sqrt();
        }
        let mut k = vec![0.0; 3]; let mut t = 0.0; for s in c.windows(3).step_by(2) { t += dist(s[0], s[2]); k.extend([t, t]); } k.push(t); if !(t > 0.0) { return None; } for x in &mut k { *x /= t; }
        let ws = if self.par { None } else { Some((0..c.len()).map(|i| if i % 2 == 1 { w } else { 1.0 }).collect()) }; let s = Sp::new(2, k, c, ws); if (0..=32).all(|i| self.at(s.at(i as f64 / 32.0)).0 <= tol) { Some(s) } else { None }
    }
}
