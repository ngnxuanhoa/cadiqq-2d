//! Khối động AutoCAD trong DWG: đồ thị đánh giá (ACAD_EVALUATION_GRAPH), tham số (BLOCK*PARAMETER) và hành động (BLOCK*ACTION)
//! → cặp mã nhóm giống hệt bản DXF (kể cả dấu lớp con 100), để phần ánh xạ khối động bên JS dùng chung cho DXF và DWG.
//! Cấu trúc nhị phân được dò từ các cặp DWG/DXF do AutoCAD lưu (thư viện mẫu), đối chiếu từng mã.
use crate::{Bits, Val, Str};

/// Loại đối tượng khối động cần đọc
pub(crate) fn wanted(ty: &str) -> bool {
    ty == "ACAD_EVALUATION_GRAPH" || (ty.starts_with("BLOCK") && (ty.ends_with("PARAMETER") || ty.ends_with("ACTION")))
}

struct D<'a, 'b> { r: &'b mut Bits<'a>, h: &'b mut dyn FnMut() -> f64, g: Vec<Val>, bad: bool }
const CAP: i32 = 200_000;
impl<'a, 'b> D<'a, 'b> {
    fn push(&mut self, c: i32, v: Val) { self.g.push(Val::N(c as f64)); self.g.push(v); }
    fn sub(&mut self, s: &str) { self.push(100, Val::L(s.to_string())); }
    fn bl(&mut self, c: i32) -> i32 { let v = self.r.bl(); self.push(c, Val::N(v as f64)); v }
    fn bd(&mut self, c: i32) -> f64 { let v = self.r.bd(); self.push(c, Val::N(v)); v }
    fn b(&mut self, c: i32) { let v = self.r.b(); self.push(c, Val::N(v as f64)); }
    fn rc(&mut self, c: i32) { let v = self.r.rc(); self.push(c, Val::N(v as f64)); }
    fn t(&mut self, c: i32) { let v = self.r.t(); self.push(c, Val::S(v)); }
    fn s(&mut self, c: i32, v: Str) { self.push(c, Val::S(v)); }
    fn empty(&mut self, c: i32) { self.push(c, Val::S(Str::A(Vec::new()))); }
    /// điểm 3 chiều: mã c, c+st, c+2st
    fn p3v(&mut self, c: i32, st: i32, p: [f64; 3]) { for (k, x) in p.iter().enumerate() { self.push(c + st * k as i32, Val::N(*x)); } }
    fn p3(&mut self, c: i32) { let p = self.r.bd3(); self.p3v(c, if c == 140 { 1 } else { 10 }, p); }
    fn rd2(&mut self, c: i32) { let p = self.r.rd2(); self.push(c, Val::N(p[0])); self.push(c + 10, Val::N(p[1])); }
    fn hd(&mut self, c: i32) { let x = (self.h)(); self.push(c, Val::L(format!("{:X}", x as u64))); }
    fn cnt(&mut self, c: i32) -> i32 { let n = self.bl(c); if !(0..=CAP).contains(&n) { self.bad = true; 0 } else { n } }
    fn cnt0(&mut self) -> i32 { let n = self.r.bl(); if !(0..=CAP).contains(&n) { self.bad = true; 0 } else { n } }
    fn ok(&self) -> bool { !self.bad && self.r.pos <= self.r.lim }
}

/* ----- phần chung ----- */
fn eval_expr(d: &mut D) {
    d.sub("AcDbEvalExpr");
    d.r.bl(); let a = d.r.bl(); let c = d.r.bl();
    // giá trị (AcDbEvalVariant): mã kiểu + giá trị; -9999 = không có
    let vt = d.r.bs();
    let val: Option<Val> = match vt {
        -9999 => None,
        40 | 140..=149 => Some(Val::N(d.r.bd())),
        1 | 300 => Some(Val::S(d.r.t())),
        70 | 170 => Some(Val::N(d.r.bs() as f64)),
        90 | 91 => Some(Val::N(d.r.bl() as f64)),
        10 | 11 => { let p = d.r.bd3(); Some(Val::P3(p[0], p[1], p[2])) }
        _ => { d.bad = true; None }
    };
    d.bl(90); d.push(98, Val::N(a as f64)); d.push(99, Val::N(c as f64));
    if let Some(v) = val {
        d.empty(1); d.push(70, Val::N(vt as f64));
        match v { Val::P3(x, y, z) => d.p3v(vt, 10, [x, y, z]), v => d.push(if vt == 40 { 140 } else { vt }, v) }
    }
}
fn element(d: &mut D, ev: (f64, f64)) {
    d.sub("AcDbBlockElement"); d.t(300);
    d.r.bl(); d.r.bl(); // phiên bản nút (DXF in lại phiên bản của EvalExpr)
    d.push(98, Val::N(ev.0)); d.push(99, Val::N(ev.1)); d.bl(1071);
}
fn ev_of(d: &D) -> (f64, f64) {
    let mut a = (33.0, 427.0);
    for c in d.g.chunks(2) { if let [Val::N(k), Val::N(v)] = c { if *k == 98.0 { a.0 = *v; } else if *k == 99.0 { a.1 = *v; break; } } }
    a
}
fn param(d: &mut D) { d.sub("AcDbBlockParameter"); d.b(280); d.b(281); }
fn conn(d: &mut D, cc: i32, ic: i32, tc: i32) { let n = d.cnt(cc); for _ in 0..n { d.bl(ic); d.t(tc); } }
fn pt2(d: &mut D) {
    d.sub("AcDbBlock2PtParameter"); d.p3(1010); d.p3(1011);
    let at = d.g.len();
    for k in 0..4 { conn(d, 171 + k, 92 + k, 301 + k); }
    // 4 id nút (91) nằm sau các danh sách nối trong DWG, trước chúng trong DXF
    let ids = [d.r.bl(), d.r.bl(), d.r.bl(), d.r.bl()];
    let mut ins = vec![Val::N(170.0), Val::N(4.0)]; for v in ids { ins.push(Val::N(91.0)); ins.push(Val::N(v as f64)); }
    d.g.splice(at..at, ins);
    d.bl(177);
}
fn pt1(d: &mut D) {
    d.sub("AcDbBlock1PtParameter"); d.p3(1010);
    let at = d.g.len();
    conn(d, 170, 91, 301); conn(d, 171, 92, 302);
    let v = d.r.bl(); d.g.splice(at..at, [Val::N(93.0), Val::N(v as f64)]);
}
/// tập giá trị của tham số (cờ, nhỏ nhất, lớn nhất, bước, danh sách)
fn vset(d: &mut D, fc: i32, c1: i32, nc: i32, lc: i32) { d.bl(fc); d.bd(c1); d.bd(c1 + 1); d.bd(c1 + 2); let n = d.cnt(nc); for _ in 0..n { d.bd(lc); } }
fn action(d: &mut D) {
    d.sub("AcDbBlockAction");
    let at = d.g.len();
    let p = d.r.bd3();
    let n = d.cnt(71); for _ in 0..n { d.hd(330); }
    let m = d.cnt(70); for _ in 0..m { d.bl(91); }
    // DXF: 70 + 91…, 71 + 330…, 1010
    let mut tail: Vec<Val> = d.g.drain(at..).collect();
    let k71 = (2 + 2 * n as usize).min(tail.len());
    let rest = tail.split_off(k71); d.g.extend(rest); d.g.extend(tail);
    d.p3v(1010, 10, p);
}
fn with_base(d: &mut D) {
    d.sub("AcDbBlockActionWithBasePt");
    let p = d.r.bd3(); let a = d.r.bl(); let t1 = d.r.t(); let c = d.r.bl(); let t2 = d.r.t();
    d.push(92, Val::N(a as f64)); d.push(93, Val::N(c as f64)); d.s(301, t1); d.s(302, t2); d.p3v(1011, 10, p); d.b(280); d.p3(1012);
}
/// (id, tên) × k: DXF ghi các id rồi các tên
fn pairs(d: &mut D, k: i32, ic: i32, tc: i32) {
    let mut v = Vec::new(); for _ in 0..k { let a = d.r.bl(); let t = d.r.t(); v.push((a, t)); }
    let mut ts = Vec::new(); for (i, (a, t)) in v.into_iter().enumerate() { d.push(ic + i as i32, Val::N(a as f64)); ts.push(t); }
    for (i, t) in ts.into_iter().enumerate() { d.s(tc + i as i32, t); }
}

/// Giải mã đối tượng khối động: trả cặp [mã, giá trị, …] (handle, dấu lớp con: Val::L) hoặc None khi không đọc trọn được
pub(crate) fn decode<'a>(r: &mut Bits<'a>, h: &mut dyn FnMut() -> f64, ty: &str) -> Option<Vec<Val>> {
    let mut d = D { r, h, g: Vec::with_capacity(64), bad: false };
    if ty == "ACAD_EVALUATION_GRAPH" {
        d.sub("AcDbEvalGraph"); d.bl(96); d.bl(97);
        let nn = d.cnt0(); for _ in 0..nn { d.bl(91); d.bl(93); d.bl(95); d.hd(360); for _ in 0..4 { d.bl(92); } if d.bad { break; } }
        let ne = d.cnt0(); for _ in 0..ne { d.bl(92); d.bl(93); d.bl(94); d.bl(91); d.bl(91); for _ in 0..5 { d.bl(92); } if d.bad { break; } }
        return if d.ok() { Some(d.g) } else { None };
    }
    eval_expr(&mut d);
    let ev = ev_of(&d);
    let known = matches!(ty, "BLOCKLINEARPARAMETER" | "BLOCKROTATIONPARAMETER" | "BLOCKFLIPPARAMETER" | "BLOCKALIGNMENTPARAMETER" | "BLOCKBASEPOINTPARAMETER" | "BLOCKPOINTPARAMETER"
        | "BLOCKLOOKUPPARAMETER" | "BLOCKVISIBILITYPARAMETER" | "BLOCKPOLARPARAMETER" | "BLOCKXYPARAMETER"
        | "BLOCKMOVEACTION" | "BLOCKSTRETCHACTION" | "BLOCKSCALEACTION" | "BLOCKROTATEACTION" | "BLOCKFLIPACTION" | "BLOCKARRAYACTION" | "BLOCKPOLARSTRETCHACTION" | "BLOCKLOOKUPACTION");
    // loại khác (ràng buộc, tham số người dùng…): chỉ id nút — JS thấy loại lạ thì không ánh xạ khối
    if !known { return if d.ok() { Some(d.g) } else { None }; }
    element(&mut d, ev);
    match ty {
        "BLOCKLINEARPARAMETER" => { param(&mut d); pt2(&mut d); d.sub("AcDbBlockLinearParameter"); d.t(305); d.t(306); d.bd(140); d.empty(307); vset(&mut d, 96, 141, 175, 144); }
        "BLOCKROTATIONPARAMETER" => { param(&mut d); pt2(&mut d); d.sub("AcDbBlockRotationParameter"); let p = d.r.bd3(); d.t(305); d.t(306); d.p3v(1011, 10, p); d.bd(140); d.empty(307); vset(&mut d, 96, 141, 175, 144); }
        "BLOCKFLIPPARAMETER" => { param(&mut d); pt2(&mut d); d.sub("AcDbBlockFlipParameter"); d.t(305); d.t(306); d.t(307); d.t(308); d.p3(1012); let v = d.r.bl(); d.t(309); d.push(96, Val::N(v as f64)); }
        "BLOCKALIGNMENTPARAMETER" => { param(&mut d); pt2(&mut d); d.sub("AcDbBlockAlignmentParameter"); d.b(280); }
        "BLOCKPOLARPARAMETER" => { param(&mut d); pt2(&mut d); d.sub("AcDbBlockPolarParameter"); d.t(305); d.t(306); d.t(307); d.t(308); d.bd(140); d.empty(309); vset(&mut d, 96, 141, 175, 144); d.empty(410); vset(&mut d, 97, 145, 176, 148); }
        "BLOCKXYPARAMETER" => { param(&mut d); pt2(&mut d); d.sub("AcDbBlockXYParameter"); d.t(305); d.t(306); d.t(307); d.t(308); d.bd(141); d.bd(140); d.empty(309); vset(&mut d, 97, 146, 176, 149); d.empty(410); vset(&mut d, 96, 142, 175, 145); }
        "BLOCKBASEPOINTPARAMETER" => { param(&mut d); pt1(&mut d); d.sub("AcDbBlockBasepointParameter"); d.p3(1011); d.p3(1012); }
        "BLOCKPOINTPARAMETER" => { param(&mut d); pt1(&mut d); d.sub("AcDbBlockPointParameter"); d.t(303); d.t(304); d.p3(1011); }
        "BLOCKLOOKUPPARAMETER" => { param(&mut d); pt1(&mut d); d.sub("AcDbBlockLookUpParameter"); let v = d.r.bl(); d.t(303); d.t(304); d.push(94, Val::N(v as f64)); }
        "BLOCKVISIBILITYPARAMETER" => {
            param(&mut d); pt1(&mut d); d.sub("AcDbBlockVisibilityParameter"); d.b(281); d.t(301); d.t(302); d.b(91);
            let n = d.cnt(93); for _ in 0..n { d.hd(331); }
            let ns = d.cnt(92);
            for _ in 0..ns { d.t(303); let a = d.cnt0(); let c = d.cnt0(); d.push(94, Val::N(a as f64)); for _ in 0..a { d.hd(332); } d.push(95, Val::N(c as f64)); for _ in 0..c { d.hd(333); } if d.bad { break; } }
        }
        "BLOCKMOVEACTION" => { action(&mut d); d.sub("AcDbBlockMoveAction"); d.bl(92); d.t(301); d.bl(93); d.t(302); d.bd(140); d.bd(141); d.rc(280); }
        "BLOCKSTRETCHACTION" => {
            action(&mut d); d.sub("AcDbBlockStretchAction"); d.bl(92); d.t(301); d.bl(93); d.t(302);
            let n = d.cnt(72); for _ in 0..n { d.rd2(1011); }
            let n = d.cnt(73); for _ in 0..n { d.hd(331); let m = d.cnt(74); for _ in 0..m { d.bl(94); } if d.bad { break; } }
            let n = d.cnt(75); for _ in 0..n { d.bl(95); let m = d.cnt(76); for _ in 0..m { d.bl(94); } if d.bad { break; } }
            d.bd(140); d.bd(141); d.rc(280);
        }
        "BLOCKSCALEACTION" => { action(&mut d); with_base(&mut d); d.sub("AcDbBlockScaleAction"); pairs(&mut d, 3, 94, 303); d.r.rc(); }
        "BLOCKROTATEACTION" => { action(&mut d); with_base(&mut d); d.sub("AcDbBlockRotationAction"); d.bl(94); d.t(303); }
        "BLOCKFLIPACTION" => { action(&mut d); d.sub("AcDbBlockFlipAction"); pairs(&mut d, 4, 92, 301); }
        "BLOCKARRAYACTION" => { action(&mut d); d.sub("AcDbBlockArrayAction"); pairs(&mut d, 4, 92, 301); d.bd(140); d.bd(141); }
        "BLOCKPOLARSTRETCHACTION" => {
            action(&mut d); d.sub("AcDbBlockPolarStretchAction"); for k in 0..6 { d.bl(92 + k); d.t(301 + k); }
            let n = d.cnt(73); for _ in 0..n { d.rd2(1011); }
            let n = d.cnt(72); for _ in 0..n { d.hd(331); }
            let n = d.cnt(74); for _ in 0..n { d.hd(332); }
            let n = d.cnt(75); for _ in 0..n { let m = d.cnt(76); for _ in 0..m { d.bl(94); } if d.bad { break; } }
            let n = d.cnt(78); for _ in 0..n { d.bl(95); let m = d.cnt(79); for _ in 0..m { d.bl(94); } if d.bad { break; } }
            d.bd(141); d.bd(140); d.bl(77);
        }
        "BLOCKLOOKUPACTION" => {
            action(&mut d); d.sub("AcDbBlockLookupAction");
            let nr = d.cnt(92); let nc = d.cnt(93); d.empty(301);
            if (nr as i64) * (nc as i64) > CAP as i64 { return None; }
            for _ in 0..nr * nc { d.t(302); }
            for _ in 0..nc { d.empty(303); d.bl(94); d.bl(95); d.bl(96); d.b(282); d.t(305); d.b(281); d.t(304); }
            d.b(280);
        }
        _ => {}
    }
    if d.ok() { Some(d.g) } else { None }
}
