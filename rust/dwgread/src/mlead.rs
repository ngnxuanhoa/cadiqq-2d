//! Đường dẫn nhiều nhánh (MULTILEADER) và kiểu của nó (MLEADERSTYLE): DWG → cặp mã nhóm giống bản DXF của AutoCAD, và chiều ngược lại.
//! Thứ tự trường theo tài liệu ODA, đối chiếu từng giá trị với DXF do AutoCAD 2027 ghi từ cùng bản vẽ.
use crate::{Bits, Val};

struct D<'a, 'b> { r: &'b mut Bits<'a>, h: &'b mut dyn FnMut() -> f64, g: Vec<Val>, v: u32, bad: bool }
impl<'a, 'b> D<'a, 'b> {
    fn push(&mut self, c: i32, v: Val) { self.g.push(Val::N(c as f64)); self.g.push(v); }
    fn l(&mut self, c: i32, s: &str) { self.push(c, Val::L(s.to_string())); }
    fn bl(&mut self, c: i32) -> i32 { let v = self.r.bl(); self.push(c, Val::N(v as f64)); v }
    fn bs(&mut self, c: i32) -> i32 { let v = self.r.bs() as i32; self.push(c, Val::N(v as f64)); v }
    fn bd(&mut self, c: i32) { let v = self.r.bd(); self.push(c, Val::N(v)); }
    fn b(&mut self, c: i32) -> bool { let v = self.r.b(); self.push(c, Val::N(v as f64)); v != 0 }
    fn t(&mut self, c: i32) { let v = self.r.t(); self.push(c, Val::S(v)); }
    fn p3(&mut self, c: i32) { let p = self.r.bd3(); for (k, x) in p.iter().enumerate() { self.push(c + 10 * k as i32, Val::N(*x)); } }
    fn hd(&mut self, c: i32) { let x = (self.h)(); self.push(c, Val::L(format!("{:X}", x as u64))); }
    /// màu: số nguyên 32 bit như DXF (0xC0… theo lớp, 0xC1… theo khối, 0xC2… màu thật, 0xC3… số màu)
    fn col(&mut self, c: i32) { let v = self.r.cmc_raw(); self.push(c, Val::N(v as f64)); }
    fn cnt(&mut self) -> i32 { let n = self.r.bl(); if !(0..=100_000).contains(&n) || self.r.pos > self.r.lim { self.bad = true; 0 } else { n } }
}
pub(crate) fn decode(r: &mut Bits, h: &mut dyn FnMut() -> f64, ty: &str, v: u32) -> Option<Vec<Val>> {
    let mut d = D { r, h, g: Vec::new(), v, bad: false };
    if ty == "MLEADERSTYLE" { style(&mut d); } else { leader(&mut d); }
    if d.bad || d.r.pos > d.r.lim { None } else { Some(d.g) }
}
fn style(d: &mut D) {
    if d.v >= 24 { d.bs(179); } d.bs(170); d.bs(171); d.bs(172); d.bl(90); d.bd(40); d.bd(41); d.bs(173); d.col(91); d.hd(340); d.bl(92); d.b(290); d.bd(42); d.b(291); d.bd(43); d.t(3); d.hd(341); d.bd(44); d.t(300); d.hd(342);
    d.bs(174); d.bs(178); d.bs(175); d.bs(176); d.col(93); d.bd(45); d.b(292); d.b(297); d.bd(46); d.hd(343); d.col(94); d.bd(47); d.bd(49); d.bd(140); d.b(293); d.bd(141); d.b(294); d.bs(177); d.bd(142); d.b(295); d.b(296); d.bd(143);
    if d.v >= 24 { d.bs(271); d.bs(272); d.bs(273); } if d.v >= 27 { d.b(298); }
}
fn leader(d: &mut D) {
    if d.v >= 24 { d.bs(270); }
    d.l(300, "CONTEXT_DATA{"); let nl = d.cnt(); let at = d.g.len(); // các nhánh nằm đầu trong DWG, sau nội dung trong DXF
    for _ in 0..nl {
        if d.bad { return; } d.l(302, "LEADER{"); d.b(290); d.b(291); d.p3(10); d.p3(11); let nb = d.cnt(); for _ in 0..nb { d.p3(12); d.p3(13); } d.bl(90); d.bd(40); let nn = d.cnt();
        for _ in 0..nn {
            d.l(304, "LEADER_LINE{"); let np = d.cnt(); for _ in 0..np { if d.r.pos > d.r.lim { d.bad = true; return; } d.p3(10); }
            let nk = d.cnt(); for _ in 0..nk { d.bl(90); let m = d.cnt(); for _ in 0..m { d.p3(11); d.p3(12); } } d.bl(91);
            if d.v >= 24 { let a = d.g.len(); d.bs(170); d.col(92); d.hd(340); d.bl(171); d.bd(40); d.hd(341); let f = d.bl(93); if f == 0 { d.g.truncate(a); } }
            d.l(305, "}");
        }
        if d.v >= 24 { d.bs(271); } d.l(303, "}");
    }
    let lead: Vec<Val> = d.g.drain(at..).collect();
    d.bd(40); d.p3(10); d.bd(41); d.bd(140); d.bd(145); d.bs(174); d.bs(175); d.bs(176); d.bs(177);
    if d.b(290) {
        d.t(304); d.p3(11); d.hd(340); d.p3(12); d.p3(13); d.bd(42); d.bd(43); d.bd(44); d.bd(45); d.bs(170); d.col(90); d.bs(171); d.bs(172); d.col(91); d.bd(141); d.bl(92); d.b(291); d.b(292); d.bs(173); d.b(293); d.bd(142); d.bd(143); d.b(294);
        let n = d.cnt(); for _ in 0..n { d.bd(144); } d.b(295); d.r.b(); d.push(296, Val::N(0.0));
    } else if d.b(296) { d.hd(341); d.p3(14); d.p3(15); d.p3(16); d.bd(46); d.col(93); for _ in 0..16 { d.bd(47); } }
    d.p3(110); d.p3(111); d.p3(112); d.b(297); d.g.extend(lead); if d.v >= 24 { d.bs(273); d.bs(272); } d.l(301, "}");
    d.hd(340); d.bl(90); d.bs(170); d.col(91); d.hd(341); d.bl(171); d.b(290); d.b(291); d.bd(41); d.hd(342); d.bd(42); d.bs(172); d.hd(343); d.bs(173); d.bs(95); d.bs(174); d.bs(175); d.col(92); d.b(292); d.hd(344); d.col(93); d.p3(10); d.bd(43); d.bs(176); d.b(293);
    if d.v < 24 { let n = d.cnt(); for _ in 0..n { d.bl(94); d.hd(345); } } // R2010+: mũi tên riêng nằm ở từng nét
    let n = d.cnt(); for _ in 0..n { d.hd(330); d.t(302); d.bs(177); d.bd(44); }
    d.b(294); d.bs(178); d.bs(179); d.bd(45); if d.v >= 24 { d.bs(271); d.bs(272); d.bs(273); } if d.v >= 27 { d.b(295); }
}
