//! Khung bao của cả bản vẽ (js/doc.js, modelExtents): cùng giá trị từng bit với cách hợp E.bbox của từng đối tượng.
//!
//! Khung tính theo điểm chia cung của E.arcPts. Cung nào có hình tròn nằm hẳn trong khung đã có thì không thể nới khung:
//! bỏ qua, khỏi tính sin / cos cho các điểm chia (|cos| ≤ 1 và phép cộng, nhân làm tròn đơn điệu nên loại trừ này là chính xác).
//!
//! Vùng nhập: các mục nối tiếp, mỗi đối tượng kết thúc bằng 0:
//!   0; 1 n (x y)… điểm; 2 n đóng (x y độ khum)… đa tuyến; 3 cx cy r a1 a2 cung; 4 cx cy r tròn;
//!   5 cx cy r a1 a2 đủ-vòng cung chia điểm; 6 n (x y độ khum)… vòng biên mặt cắt
//!   7 góc   (đứng đầu, tuỳ chọn) tính khung trong hệ đã quay góc này (màn hình xoay bằng PLAN): bao sát như khi không xoay
//! Vùng xuất: minx, miny, maxx, maxy.

use crate::geo::*;

fn sweep(a: f64, b: f64) -> f64 { let s = norm_ang(b - a); if s < 1e-12 { TAU } else { s } }

#[derive(Clone, Copy)]
struct Bx { x0: f64, y0: f64, x1: f64, y1: f64 }
const EMPTY: Bx = Bx { x0: f64::INFINITY, y0: f64::INFINITY, x1: f64::NEG_INFINITY, y1: f64::NEG_INFINITY };
/// Math.min / Math.max của JS (NaN lan ra, -0 < 0)
fn jmin(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else if b < a || (b == a && b.is_sign_negative()) { b } else { a } }
fn jmax(a: f64, b: f64) -> f64 { if a.is_nan() || b.is_nan() { f64::NAN } else if b > a || (b == a && b.is_sign_positive()) { b } else { a } }
impl Bx {
    #[inline] fn add(&mut self, x: f64, y: f64) { if x < self.x0 { self.x0 = x; } if y < self.y0 { self.y0 = y; } if x > self.x1 { self.x1 = x; } if y > self.y1 { self.y1 = y; } }
    /// Hình tròn nằm hẳn bên trong (không chạm cạnh; NaN: không)
    #[inline] fn holds(&self, c: P, r: f64) -> bool { r >= 0.0 && c.x - r > self.x0 && c.x + r < self.x1 && c.y - r > self.y0 && c.y + r < self.y1 }
}

/// Số đoạn chia của E.arcPts
fn cuts(sw: f64) -> usize { if sw.is_nan() { 0 } else { (sw / (TAU / 96.0)).ceil().min(256.0).max(8.0) as usize } }

/// Các điểm chia thứ skip0 … m - skip1 của cung. Cung bị loại: thêm tâm (nằm trong khung chung, không nới khung) để đối tượng vẫn có khung hợp lệ
fn arc(b: &mut Bx, all: &Bx, c: P, r: f64, ang: impl FnOnce() -> (f64, f64), skip0: usize, skip1: usize) {
    if all.holds(c, r) { b.add(c.x, c.y); return; }
    let (a1, sw) = ang(); let m = cuts(sw); if m == 0 { return; }
    for k in skip0..=m - skip1 { let t = a1 + sw * k as f64 / m as f64; b.add(c.x + cos(t) * r, c.y + sin(t) * r); }
}
fn bulge_ang(c: P, a: P, b: P, bu: f64) -> (f64, f64) {
    let (mut s, mut e) = (atan2(a.y - c.y, a.x - c.x), atan2(b.y - c.y, b.x - c.x)); if bu < 0.0 { std::mem::swap(&mut s, &mut e); } (s, sweep(s, e))
}
fn same(a: P, b: P) -> bool { (a.x - b.x).abs() <= 1e-12 && (a.y - b.y).abs() <= 1e-12 }

pub fn run(inp: &[f64], out: &mut Vec<f64>) {
    out.clear(); let tw = inp.len() > 1 && inp[0] == 7.0; let mut a = Acc::new(if tw { inp[1] } else { 0.0 });
    if a.feed(&inp[if tw { 2 } else { 0 }..]) { out.extend_from_slice(&a.get()); }
}

/// Khung bao gom dần: dùng chung cho một lượt chép (run) và kho hình học (sto.rs)
pub struct Acc { all: Bx, b: Bx, quad: [(f64, f64, f64); 4], tw: Option<(f64, f64, f64)> }
impl Acc {
  /// rot: góc quay màn hình, 0: không quay
  pub fn new(rot: f64) -> Acc {
    Acc { all: EMPTY, b: EMPTY, quad: [0.0, 1.0, 2.0, 3.0].map(|k| { let a = k * std::f64::consts::PI / 2.0; (a, cos(a), sin(a)) }), tw: if rot == 0.0 { None } else { Some((cos(rot), sin(rot), rot)) } }
  }
  pub fn get(&self) -> [f64; 4] { let a = &self.all; [a.x0, a.y0, a.x1, a.y1] }
  /// Hết một đối tượng: khung hợp lệ thì hợp vào khung chung
  #[inline] pub fn end(&mut self) { let (all, b) = (self.all, self.b); if b.x0.is_finite() && b.x1.is_finite() { self.all = Bx { x0: jmin(all.x0, b.x0), y0: jmin(all.y0, b.y0), x1: jmax(all.x1, b.x1), y1: jmax(all.y1, b.y1) }; } self.b = EMPTY; }
  /// Thêm các mục hình; false: gặp mục lạ
  pub fn feed(&mut self, inp: &[f64]) -> bool {
    let tw = self.tw; let mut i = 0;
    let tp = |x: f64, y: f64| match tw { None => p(x, y), Some((c, s, _)) => p(c * x - s * y, s * x + c * y) }; let ta = |a: f64| match tw { None => a, Some(t) => a + t.2 };
    while i < inp.len() {
        let op = inp[i] as i32; i += 1; if op == 0 { self.end(); continue; } let Acc { all, b, quad, .. } = &mut *self; let (all, quad) = (&*all, &*quad);
        match op {
            1 => { let n = inp[i] as usize; for q in inp[i + 1..i + 1 + 2 * n].chunks_exact(2) { let q = tp(q[0], q[1]); b.add(q.x, q.y); } i += 1 + 2 * n; }
            2 | 6 => {
                let n = inp[i] as usize; let hatch = op == 6; let closed = hatch || inp[i + 1] != 0.0; i += if hatch { 1 } else { 2 };
                let v = &inp[i..i + 3 * n]; i += 3 * n; let at = |k: usize| tp(v[3 * k], v[3 * k + 1]);
                let mut any = false;
                for k in 0..if closed { n } else { n.saturating_sub(1) } {
                    let (s, e, bu) = (at(k), at(if k + 1 == n { 0 } else { k + 1 }), v[3 * k + 2]); let bow = bu.abs() > 1e-9;
                    if hatch { b.add(s.x, s.y); if bow && !same(s, e) { let (c, r) = bulge_arc(s, e, bu); arc(b, all, c, r, || bulge_ang(c, s, e, bu), 1, 1); } continue; }
                    if same(s, e) { continue; }
                    if !bow { if !any { b.add(s.x, s.y); } any = true; b.add(e.x, e.y); continue; }
                    let (c, r) = bulge_arc(s, e, bu);
                    // cung sau đoạn đầu: E.tess bỏ điểm nối (trùng cuối đoạn trước)
                    arc(b, all, c, r, || bulge_ang(c, s, e, bu), (any && bu > 0.0) as usize, (any && bu < 0.0) as usize); any = true;
                }
                if !hatch && !any { for k in 0..n { let q = at(k); b.add(q.x, q.y); } }
            }
            3 => {
                let (c, r, a1, a2) = (tp(inp[i], inp[i + 1]), inp[i + 2], ta(inp[i + 3]), ta(inp[i + 4])); i += 5;
                if all.holds(c, r) { b.add(c.x, c.y); continue; }
                b.add(c.x + cos(a1) * r, c.y + sin(a1) * r); b.add(c.x + cos(a2) * r, c.y + sin(a2) * r); let sw = sweep(a1, a2);
                for &(a, cs, sn) in quad { let t = norm_ang(a - a1); if t <= sw + 1e-9 || t >= TAU - 1e-9 { b.add(c.x + cs * r, c.y + sn * r); } }
            }
            4 => { let (P { x, y, .. }, r) = (tp(inp[i], inp[i + 1]), inp[i + 2]); i += 3; *b = Bx { x0: x - r, y0: y - r, x1: x + r, y1: y + r }; }
            5 => { let (c, r, a1, a2, full) = (tp(inp[i], inp[i + 1]), inp[i + 2], ta(inp[i + 3]), ta(inp[i + 4]), inp[i + 5] != 0.0); i += 6; arc(b, all, c, r, || (a1, if full { TAU } else { sweep(a1, a2) }), 0, 0); }
            _ => return false,
        }
    }
    true
  }
}
