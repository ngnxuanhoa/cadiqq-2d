//! Khối động AutoCAD trong DWG: đồ thị đánh giá (ACAD_EVALUATION_GRAPH), tham số (BLOCK*PARAMETER) và hành động (BLOCK*ACTION)
//! → cặp mã nhóm giống hệt bản DXF (kể cả dấu lớp con 100), để phần ánh xạ khối động bên JS dùng chung cho DXF và DWG.
//! Cấu trúc nhị phân được dò từ các cặp DWG/DXF do AutoCAD lưu (thư viện mẫu), đối chiếu từng mã.
use crate::{Bits, Val, Str};

/// Loại đối tượng khối động cần đọc
pub(crate) fn wanted(ty: &str) -> bool {
    ty == "ACAD_EVALUATION_GRAPH" || ty == "SPATIAL_FILTER" || ty.starts_with("BLOCK") && !ty.starts_with("BLOCK_") || ty.starts_with("ACDBASSOC") || ty.ends_with("DEPENDENCYBODY") || ty == "ACDB_DYNAMICBLOCKPROXYNODE" || ty == "ACDB_BLOCKREPRESENTATION_DATA"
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
    fn bs(&mut self, c: i32) -> i32 { let v = self.r.bs() as i32; self.push(c, Val::N(v as f64)); v }
    fn z(&mut self, c: i32) { self.push(c, Val::N(0.0)); }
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

/* ----- mạng ràng buộc, biến, bảng thuộc tính, tham số người dùng -----
   Thứ tự trường khớp từng bit với DWG do AutoCAD lưu (918 đối tượng mẫu); trường chỉ có từ R2013 được bù 0 như bản DXF. */
fn bad(d: &mut D) { d.bad = true; }
/// AcDbEvalVariant: ck = true → in mã kiểu 170 + giá trị 300/140/90, không thì chỉ giá trị với mã gốc
fn variant(d: &mut D, ck: bool) {
    let t = d.r.bs() as i32; if ck { d.push(170, Val::N(t as f64)); }
    match t { -9999 => {} 1 | 300 => d.t(if ck { 300 } else { t }), 40 => { d.bd(if ck { 140 } else { 40 }); } 90 => { d.bl(90); } 70 => { d.bs(if ck { 171 } else { 70 }); } 10 => d.p3(10), _ => bad(d) }
}
/// phụ thuộc / hành động con: cờ sở hữu + handle (360 sở hữu, 330 trỏ)
fn owned(d: &mut D) { let n = d.cnt(90); for _ in 0..n { let o = d.r.b(); d.hd(if o != 0 { 360 } else { 330 }); if !d.ok() { bad(d); return; } } }
fn assoc_action(d: &mut D) {
    d.sub("AcDbAssocAction"); let v = d.r.bs(); d.push(90, Val::N(2.0)); d.bl(90); d.hd(330); d.hd(360); d.bl(90); d.bl(90); owned(d);
    if v > 1 { d.bs(90); d.bl(90); d.bs(90); if d.bl(90) != 0 { bad(d); } } else { for _ in 0..4 { d.z(90); } }
}
fn assoc_dep(d: &mut D) { d.sub("AcDbAssocDependency"); d.bs(90); d.bl(90); for _ in 0..4 { d.b(290); } d.bl(90); d.hd(330);
    // đường dẫn tới đối tượng bên trong tham chiếu khối: tên lớp, số cấp, mỗi cấp hai cờ + handle
    let p = d.r.b(); d.push(290, Val::N(p as f64)); if p != 0 { d.t(1); d.bs(90); let n = d.cnt(91); for _ in 0..n { d.rc(281); d.rc(280); d.hd(332); if !d.ok() { bad(d); return; } } }
    d.hd(330); d.hd(330); d.hd(360); d.bl(90); }
fn cgroup(d: &mut D, v13: bool) {
    assoc_action(d); d.bs(90); // (bản DXF cũng không in dấu lớp của nhóm)
    d.b(70); d.p3(10); d.p3(10); d.p3(10); d.hd(360);
    let n = d.cnt(90); for _ in 0..n { d.hd(360); }
    // R2013+: bảng tên lớp (theo thứ tự xuất hiện), danh sách (cờ, số thứ tự lớp, id) rồi thân các nút; trước đó tên lớp + id nằm ngay trước thân nút
    d.bl(90); let mut names: Vec<Str> = Vec::new(); let mut list: Vec<(usize, i32)> = Vec::new();
    if v13 { d.bl(90); d.bl(90); d.b(290); let nn = d.cnt0(); for _ in 0..nn { names.push(d.r.t()); if !d.ok() { bad(d); return; } } } else { d.z(90); d.z(90); d.z(290); }
    let m = d.cnt(90); let mut nodes: Vec<(i32, Str, Vec<Val>)> = Vec::new(); let at = d.g.len();
    if v13 { for _ in 0..m { if d.r.b() != 0 { bad(d); return; } let c = d.r.bl(); let id = d.r.bl(); if c < 1 || c as usize > names.len() { bad(d); return; } list.push((c as usize - 1, id)); } }
    for i in 0..m as usize {
        let (c, id) = if v13 { (names[list[i].0].clone(), list[i].1) } else { (d.r.t(), d.r.bl()) }; let cs = c.to_string(); let cs = cs.trim_end_matches('\0');
        if v13 && d.r.bl() != id { bad(d); return; }
        d.push(90, Val::N(id as f64));
        let mut st = if v13 { 0 } else { d.r.rc() }; let k = d.cnt(90); for _ in 0..k { d.bl(90); } if v13 { st = d.r.rc(); } d.push(70, Val::N(st as f64));
        match cs {
            "AcConstrainedImplicitPoint" => { d.hd(330); d.bl(90); d.rc(280); d.bl(90); d.bl(90); }
            "AcConstrainedLine" | "AcConstrainedDatumLine" => { d.hd(330); d.bl(90); d.p3(10); d.p3(10); }
            "AcConstrainedBoundedLine" => { d.hd(330); d.bl(90); d.p3(10); d.p3(10); d.b(290); d.p3(10); d.p3(11); }
            "AcConstrainedCircle" | "AcConstrainedArc" => { d.hd(330); d.bl(90); for _ in 0..3 { d.p3(10); } for _ in 0..3 { d.bd(40); } if v13 { d.bd(40); } else { d.z(40); } if cs == "AcConstrainedArc" { d.p3(10); d.p3(11); } }
            "AcConstrainedPoint" => { d.hd(330); d.bl(90); d.p3(10); }
            "AcConstrainedEllipse" | "AcConstrainedBoundedEllipse" => { d.hd(330); d.bl(90); d.p3(10); d.p3(11); d.bd(40); if cs == "AcConstrainedBoundedEllipse" { d.p3(10); d.p3(11); } }
            "AcConstrainedSpline" => { // bậc, dung sai, ba mảng (số phần tử, sức chứa, bước nới): nút, trọng số, đỉnh; mã các nút điểm
                d.hd(330); d.bl(90); d.b(70); d.b(70); d.bl(90); d.bd(40);
                for k in 0..3 { let n = d.cnt(90); d.bl(90); d.bl(90); for _ in 0..n { if k < 2 { d.bd(40); } else { d.p3(10); } if !d.ok() { bad(d); return; } } }
                let n = d.cnt(90); for _ in 0..n { d.bl(90); }
            }
            "AcConstrainedRigidSet" => { d.hd(330); d.bl(90); d.b(290); for _ in 0..16 { d.bd(40); } let n = d.cnt(90); for _ in 0..n { d.bl(90); } }
            "AcHelpParameter" => { d.bd(40); d.b(290); }
            "AcG2SmoothConstraint" => { d.bl(90); d.b(290); d.b(290); let n = d.cnt(90); for _ in 0..n { d.bl(90); } }
            "AcEqualCurvatureConstraint" | "AcPointCurveConstraint" | "AcPointCoincidenceConstraint" | "AcParallelConstraint" | "AcPerpendicularConstraint" | "AcCenterPointConstraint" | "AcColinearConstraint" | "AcTangentConstraint" | "AcMidPointConstraint"
                | "AcEqualRadiusConstraint" | "AcFixedConstraint" | "AcEqualLengthConstraint" | "AcConcentricConstraint" | "AcSymmetricConstraint" => { d.bl(90); d.b(290); d.b(290); }
            "AcHorizontalConstraint" | "AcVerticalConstraint" => { d.bl(90); d.b(290); d.b(290); d.bl(90); }
            "AcDistanceConstraint" | "AcRadiusDiameterConstraint" | "AcAngleConstraint" => { d.bl(90); d.b(290); d.b(290); d.hd(340); d.hd(340); let k = d.r.rc(); d.push(280, Val::N(k as f64)); if cs == "AcDistanceConstraint" && k != 0 { d.p3(10); } }
            _ => bad(d) // lớp chưa có mẫu
        }
        if !d.ok() { bad(d); return; }
        let body = d.g.split_off(at); nodes.push((id, c, body));
    }
    // tệp đời cũ lưu không theo thứ tự id; AutoCAD hiện nay chỉ nhận danh sách tăng dần
    nodes.sort_by_key(|x| x.0);
    for (id, c, _) in &nodes { d.g.extend([Val::N(1.0), Val::S(c.clone()), Val::N(90.0), Val::N(*id as f64)]); }
    for (_, _, b) in nodes { d.g.extend(b); }
}
fn grip(d: &mut D) { d.sub("AcDbBlockGrip"); d.bl(91); d.bl(92); d.p3(1010); d.b(280); d.bl(93); }
/// Các loại chỉ giữ nguyên để ghi lại; None: loại chưa có mẫu
fn raw_kind(d: &mut D, ty: &str, ev: (f64, f64), v13: bool) -> bool {
    match ty {
        "BLOCKHORIZONTALCONSTRAINTPARAMETER" | "BLOCKVERTICALCONSTRAINTPARAMETER" | "BLOCKALIGNEDCONSTRAINTPARAMETER" | "BLOCKRADIALCONSTRAINTPARAMETER" => {
            element(d, ev); param(d); pt2(d); d.sub("AcDbBlockConstraintParameter"); d.hd(330); let lin = matches!(ty, "BLOCKHORIZONTALCONSTRAINTPARAMETER" | "BLOCKVERTICALCONSTRAINTPARAMETER" | "BLOCKALIGNEDCONSTRAINTPARAMETER");
            d.sub(if lin { "AcDbBlockLinearConstraintParameter" } else { "AcDbBlockRadialConstraintParameter" });
            d.t(305); d.t(306); d.bd(140); d.empty(307); vset(d, 96, 141, 175, 144);
            if lin { d.sub(if ty.starts_with("BLOCKH") { "AcDbBlockHorizontalConstraintParameter" } else if ty.starts_with("BLOCKV") { "AcDbBlockVerticalConstraintParameter" } else { "AcDbBlockAlignedConstraintParameter" }); }
        }
        "BLOCKUSERPARAMETER" => { element(d, ev); param(d); pt1(d); d.sub("AcDbBlockUserParameter"); d.bs(90); d.hd(330); d.t(301); if d.r.bs() == -9999 { d.push(309, Val::L("AcDbEvalVariant NULL = -9999".into())); } else { bad(d); } d.bs(170); }
        "BLOCKPROPERTIESTABLE" => {
            element(d, ev); param(d); pt1(d); d.sub("AcDbBlockPropertiesTable"); d.bl(90); d.t(300); d.t(301);
            let nc = d.cnt(91); for _ in 0..nc { d.hd(340); d.bs(170); d.bs(171); d.t(300); d.t(301); d.bl(90); variant(d, true); variant(d, true); for k in 0..5 { d.b(290 + k); } d.t(302); d.hd(340); if !d.ok() { bad(d); return true; } }
            let nr = d.cnt(92); for _ in 0..nr { d.bl(90); for _ in 0..nc { variant(d, true); } if !d.ok() { bad(d); return true; } }
            d.bl(93); for k in 0..3 { d.b(290 + k); }
        }
        "BLOCKPROPERTIESTABLEGRIP" | "BLOCKLOOKUPGRIP" | "BLOCKVISIBILITYGRIP" | "BLOCKXYGRIP" | "BLOCKROTATIONGRIP" | "BLOCKPOLARGRIP" | "BLOCKLINEARGRIP" | "BLOCKALIGNMENTGRIP" | "BLOCKFLIPGRIP" => {
            element(d, ev); grip(d);
            match ty {
                "BLOCKPROPERTIESTABLEGRIP" => {} // (AutoCAD không ghi dấu lớp)
                "BLOCKLOOKUPGRIP" => d.sub("AcDbBlockLookUpGrip"), "BLOCKVISIBILITYGRIP" => d.sub("AcDbBlockVisibilityGrip"), "BLOCKXYGRIP" => d.sub("AcDbBlockXYGrip"), "BLOCKROTATIONGRIP" => d.sub("AcDbBlockRotationGrip"), "BLOCKPOLARGRIP" => d.sub("AcDbBlockPolarGrip"),
                "BLOCKLINEARGRIP" => { d.sub("AcDbBlockLinearGrip"); d.p3(140); } "BLOCKALIGNMENTGRIP" => { d.sub("AcDbBlockAlignmentGrip"); d.p3(140); }
                _ => { d.sub("AcDbBlockFlipGrip"); let v = d.r.bl(); d.p3(140); d.push(93, Val::N(v as f64)); }
            }
        }
        "BLOCKGRIPLOCATIONCOMPONENT" => { d.sub("AcDbBlockGripExpr"); d.bl(91); d.t(300); }
        "ACDB_DYNAMICBLOCKPROXYNODE" => {}
        "ACDBASSOCNETWORK" => { assoc_action(d); d.sub("AcDbAssocNetwork"); d.bs(90); d.bl(90); owned(d); if d.bl(90) != 0 { bad(d); } }
        "ACDBASSOCVARIABLE" => { assoc_action(d); d.sub("AcDbAssocVariable"); d.bs(90); for _ in 0..4 { d.t(1); } variant(d, false); d.b(290); d.b(290); let n = d.cnt(90); for _ in 0..n { d.hd(360); d.bl(90); } }
        "ACDBASSOCDEPENDENCY" => assoc_dep(d),
        "ACDBASSOCVALUEDEPENDENCY" => { assoc_dep(d); d.sub("AcDbAssocValueDependency"); d.bs(90); d.t(1); variant(d, false); }
        "ACDBASSOCGEOMDEPENDENCY" => {
            assoc_dep(d); d.sub("AcDbAssocGeomDependency"); d.bs(90); d.b(290);
            // loại cạnh: tên lớp, từ R2013 là cờ 0 + mã số (1 = một cạnh, 3 = cạnh theo chỉ số)
            let edge = if v13 { if d.r.b() != 0 { bad(d); return true; } match d.r.bl() { 1 => "AcDbAssocSingleEdgePersSubentId", 2 => "AcDbAssocSimplePersSubentId", 3 => "AcDbAssocEdgePersSubentId", _ => "" }.to_string() } else { d.r.t().to_string() }; let edge = edge.trim_end_matches('\0'); d.push(1, Val::L(edge.to_string()));
            match edge { "AcDbAssocEdgePersSubentId" => { d.bl(90); d.bl(90); d.bl(90); } "AcDbAssocSimplePersSubentId" => { d.r.bs(); d.push(90, Val::N(1.0)); d.bl(90); d.bl(90); if v13 { d.b(290); } else { d.z(290); } } "AcDbAssocSingleEdgePersSubentId" => {} _ => bad(d) } d.b(290);
        }
        "ASSOCDIMDEPENDENCYBODY" | "BLOCKPARAMDEPENDENCYBODY" => { d.sub("AcDbAssocDependencyBody"); d.bs(90); d.sub("AcDbImpAssocDimDependencyBodyBase"); d.bs(90); d.t(1); d.sub(if ty.starts_with('A') { "AcDbAssocDimDependencyBody" } else { "AcDbBlockParameterDependencyBody" }); d.bs(90); }
        "ACDBASSOC2DCONSTRAINTGROUP" => cgroup(d, v13),
        "ACDB_BLOCKREPRESENTATION_DATA" => { d.sub("AcDbBlockRepresentationData"); d.bs(70); d.hd(340); }
        _ => return false
    }
    true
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
    if ty == "BREAKDATA" { // khe ngắt (DIMBREAK): chủ, rồi từng khe theo đối tượng (71 = 0: 331) hoặc đặt tay (71 = 2: nét 91, hai điểm)
        d.sub("AcDbBreakData"); d.bl(70); d.hd(330); let k = d.cnt(90);
        for _ in 0..k {
            // mỗi khe là một đối tượng nhúng: chủ, số tác nhân, từ điển mở rộng (có từ R2004: cờ), cờ dữ liệu nhị phân (R2013)
            (d.h)(); let nr = d.cnt0(); for _ in 0..nr { (d.h)(); } let nx = d.r.ver >= crate::R2004 && d.r.b() != 0; if d.r.ver >= crate::R2013 { d.r.b(); } if !nx { (d.h)(); } d.sub("AcDbBreakPointRef"); d.bl(71); d.bl(72); d.bl(91); d.p3(10); d.p3(11);
            let m = d.cnt0(); if m > 0 { for _ in 0..m { d.hd(331); } d.bl(73); d.bl(92); d.r.bl(); } if !d.ok() { return None; }
        }
        return if d.ok() { Some(d.g) } else { None };
    }
    if ty == "SPATIAL_FILTER" { // đường cắt XCLIP
        d.sub("AcDbFilter"); d.sub("AcDbSpatialFilter"); let n = d.bs(70); if !(0..=CAP).contains(&n) { return None; }
        for _ in 0..n { d.rd2(10); if !d.ok() { return None; } }
        d.p3(210); d.p3(11); d.bs(71); if d.bs(72) == 1 { d.bd(40); } if d.bs(73) == 1 { d.bd(41); } for _ in 0..24 { d.bd(40); }
        return if d.ok() { Some(d.g) } else { None };
    }
    let v13 = d.r.ver >= crate::R2013;
    if ty.starts_with("ACDBASSOC") || ty.ends_with("DEPENDENCYBODY") || ty == "ACDB_BLOCKREPRESENTATION_DATA" { return if raw_kind(&mut d, ty, (0.0, 0.0), v13) && d.ok() { Some(d.g) } else { None }; }
    eval_expr(&mut d);
    let ev = ev_of(&d); let at0 = d.g.len();
    let known = matches!(ty, "BLOCKLINEARPARAMETER" | "BLOCKROTATIONPARAMETER" | "BLOCKFLIPPARAMETER" | "BLOCKALIGNMENTPARAMETER" | "BLOCKBASEPOINTPARAMETER" | "BLOCKPOINTPARAMETER"
        | "BLOCKLOOKUPPARAMETER" | "BLOCKVISIBILITYPARAMETER" | "BLOCKPOLARPARAMETER" | "BLOCKXYPARAMETER"
        | "BLOCKMOVEACTION" | "BLOCKSTRETCHACTION" | "BLOCKSCALEACTION" | "BLOCKROTATEACTION" | "BLOCKFLIPACTION" | "BLOCKARRAYACTION" | "BLOCKPOLARSTRETCHACTION" | "BLOCKLOOKUPACTION");
    // loại khác (ràng buộc, tham số người dùng…): chỉ id nút — JS thấy loại lạ thì không ánh xạ khối
    if !known {
        let r0 = d.ok(); if r0 && raw_kind(&mut d, ty, ev, v13) && d.ok() { return Some(d.g); }
        d.g.truncate(at0); d.push(999, Val::L("?".into())); return if r0 { Some(d.g) } else { None };
    }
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
            let n = d.cnt(74); for _ in 0..n { d.hd(332); let m = d.cnt(75); for _ in 0..m { d.bl(76); } if d.bad { break; } }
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
