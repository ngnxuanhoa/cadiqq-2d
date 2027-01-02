//! Trường tự động (FIELD) và bảng (ACAD_TABLE, TABLECONTENT, TABLESTYLE, CELLSTYLEMAP): DWG ↔ cặp mã nhóm giống DXF của AutoCAD.
//! Mỗi cấu trúc chỉ tả một lần qua `Io`: cùng một hàm vừa đọc (bit → cặp mã) vừa ghi (cặp mã → bit).
//! Thứ tự trường theo tài liệu ODA, đối chiếu từng giá trị với DXF do AutoCAD 2026 xuất từ cùng bản vẽ ở sáu đời.
use crate::{Bits, Val, Str};
use crate::dwgw::{V, BW, pf, vstr, ti32, enc_ansi};

/// Loại đối tượng (không phải hình) đọc ở đây
pub(crate) fn wanted(t: &str) -> bool { matches!(t, "FIELD" | "TABLECONTENT" | "TABLESTYLE" | "CELLSTYLEMAP" | "DATALINK") }

/// Một trường của cấu trúc: đọc thì lấy từ bit rồi thêm cặp mã, ghi thì lấy cặp mã kế tiếp rồi thêm bit
pub(crate) trait Io {
    fn v(&self) -> u32;
    fn bl(&mut self, c: i32) -> i32; fn bs(&mut self, c: i32) -> i32; fn bd(&mut self, c: i32) -> f64; fn b(&mut self, c: i32) -> i32; fn rc(&mut self, c: i32) -> i32;
    fn t(&mut self, c: i32);
    /// Handle; k: 2 chủ mềm, 3 chủ cứng, 4 trỏ mềm, 5 trỏ cứng; s: loại đích (s kiểu chữ, l kiểu đường, b khối, a thuộc tính, f trường, t kiểu bảng, e đối tượng)
    fn h(&mut self, c: i32, k: u32, s: char) -> bool;
    /// Màu: mã c (và 420 khi là màu thật)
    fn col(&mut self, c: i32);
    /// Chữ cố định chỉ có ở cặp mã
    fn l(&mut self, c: i32, s: &str);
    /// Giá trị trống của DWG trước 2007 (cặp mã không có)
    fn none(&mut self, t: i32);
    /// Giá trị chỉ có ở cặp mã (DWG đời này không chứa): đọc thì thêm x, ghi thì bỏ qua và trả giá trị đang có
    fn only(&mut self, c: i32, x: f64) -> i32;
    /// Phần cuối của giá trị (đơn vị, định dạng, chữ hiện ra): chỉ có từ 2007
    fn tail(&mut self);
    /// FIELD trước 2007: chữ thừa (mã 4)
    fn four(&mut self);
    /// Ô có liên kết dữ liệu không (mã 92: DXF ghi 1, DWG ghi 3)
    fn linked(&mut self) -> bool;
    /// Cờ của liên kết dữ liệu; DWG thêm 8 khi có dữ liệu kèm (chuỗi nối, ngày nguồn…), không có thì bỏ hẳn phần đó
    fn extra(&mut self, c: i32) -> bool;
    /// Chỗ đặt nội dung đã tính sẵn của ô: bỏ, AutoCAD tính lại khi cần
    fn geo(&mut self);
    /// Chữ kèm số byte
    fn sized(&mut self, c: i32);
    /// Khối byte: số byte (mã 92), nội dung (mã 310); n > 0: số thực nối tiếp ở mã 11, 21, 31
    fn blob(&mut self, n: i32);
    fn ok(&self) -> bool;
    fn cnt(&mut self, c: i32) -> i32 { let n = self.bl(c); if self.ok() && (0..=200_000).contains(&n) { n } else { 0 } }
    fn p3(&mut self, c: i32) { self.bd(c); self.bd(c + 10); self.bd(c + 20); }
}

/// Đánh dấu handle chưa đổi thành tên: MARK + loại + số
pub(crate) const MARK: char = '\u{1}';

/* ---------- các phần dùng chung ---------- */
/// Giá trị có kiểu (AcValue)
fn value<I: Io>(d: &mut I) {
    let n = d.v() >= 21; let f = if n { d.bl(93) } else { d.only(93, 0.0) }; let t = d.bl(90);
    if f & 1 == 0 { match t { 0 | 1 => { d.bl(91); } 2 => { d.bd(140); } 4 | 512 => d.sized(1), 8 => d.blob(0), 16 => d.blob(2), 32 => d.blob(3), 64 => { d.h(330, 4, 'e'); } _ => d.blob(0) } } else if !n { d.none(t); }
    if n { d.bl(94); d.t(300); d.t(302); d.l(304, "ACVALUE_END"); } else { d.tail(); }
}
fn datamap<I: Io>(d: &mut I) { datamap_at(d, 301) }
fn datamap_at<I: Io>(d: &mut I, c: i32) {
    d.l(c, "CUSTOMDATA"); d.l(1, "DATAMAP_BEGIN"); let n = d.cnt(90);
    for _ in 0..n { if !d.ok() { return; } d.t(300); d.l(301, "DATAMAP_VALUE"); value(d); }
    d.l(309, "DATAMAP_END");
}
fn content_format<I: Io>(d: &mut I) {
    d.l(300, "CONTENTFORMAT"); d.l(1, "CONTENTFORMAT_BEGIN"); d.bl(90); d.bl(91); d.bl(92); d.bl(93); d.t(300); d.bd(40); d.bd(140); d.bl(94); d.col(62); d.h(340, 5, 's'); d.bd(144); d.l(309, "CONTENTFORMAT_END");
}
/// Định dạng của ô, hàng, cột, bảng
fn table_format<I: Io>(d: &mut I, name: &str) {
    d.l(300, name); d.l(1, "TABLEFORMAT_BEGIN"); d.bl(90);
    if d.bs(170) != 0 {
        d.bl(91); d.bl(92); d.col(62); d.bl(93); content_format(d);
        if d.bs(171) != 0 { d.l(301, "MARGIN"); d.l(1, "CELLMARGIN_BEGIN"); for _ in 0..6 { d.bd(40); } d.l(309, "CELLMARGIN_END"); }
        let n = d.cnt(94); for _ in 0..n { if !d.ok() { return; } if d.bl(95) != 0 { d.l(302, "GRIDFORMAT"); d.l(1, "GRIDFORMAT_BEGIN"); d.bl(90); d.bl(91); d.col(62); d.bl(92); d.h(340, 5, 'l'); d.bl(93); d.bd(40); d.l(309, "GRIDFORMAT_END"); } }
    }
    d.l(309, "TABLEFORMAT_END");
}
/// Nội dung bảng: AcDbLinkedData … AcDbTableContent
pub(crate) fn content<I: Io>(d: &mut I) {
    d.l(100, "AcDbLinkedData"); d.t(1); d.t(300); d.l(100, "AcDbLinkedTableData");
    let n = d.cnt(90);
    for _ in 0..n {
        if !d.ok() { return; }
        d.l(300, "COLUMN"); d.l(1, "LINKEDTABLEDATACOLUMN_BEGIN"); d.t(300); d.bl(91); datamap(d); d.l(309, "LINKEDTABLEDATACOLUMN_END");
        d.l(1, "FORMATTEDTABLEDATACOLUMN_BEGIN"); table_format(d, "COLUMNTABLEFORMAT"); d.l(309, "FORMATTEDTABLEDATACOLUMN_END");
        d.l(1, "TABLECOLUMN_BEGIN"); d.bl(90); d.bd(40); d.l(309, "TABLECOLUMN_END");
    }
    let n = d.cnt(91);
    for _ in 0..n {
        d.l(301, "ROW"); d.l(1, "LINKEDTABLEDATAROW_BEGIN"); let k = d.cnt(90); for _ in 0..k { if !d.ok() { return; } cell(d); }
        d.bl(91); datamap(d); d.l(309, "LINKEDTABLEDATAROW_END");
        d.l(1, "FORMATTEDTABLEDATAROW_BEGIN"); table_format(d, "ROWTABLEFORMAT"); d.l(309, "FORMATTEDTABLEDATAROW_END");
        d.l(1, "TABLEROW_BEGIN"); d.bl(90); d.bd(40); d.l(309, "TABLEROW_END");
    }
    let n = d.cnt(92); for _ in 0..n { if !d.ok() { return; } d.h(360, 3, 'f'); }
    d.l(100, "AcDbFormattedTableData"); table_format(d, "TABLEFORMAT");
    let n = d.cnt(90); for _ in 0..n { if !d.ok() { return; } for c in 91..95 { d.bl(c); } }
    d.l(100, "AcDbTableContent"); d.h(340, 5, 't');
}
fn cell<I: Io>(d: &mut I) {
    d.l(300, "CELL"); d.l(1, "LINKEDTABLEDATACELL_BEGIN"); d.bl(90); d.t(300); d.bl(91); datamap(d);
    if d.linked() { d.h(340, 5, 'd'); d.bl(93); d.bl(94); d.bl(96); } // ô lấy dữ liệu từ liên kết: DATALINK, hàng, cột, cờ
    let n = d.cnt(95);
    for _ in 0..n {
        if !d.ok() { return; }
        d.l(302, "CONTENT"); d.l(1, "CELLCONTENT_BEGIN"); match d.bl(90) { 1 => { d.l(300, "VALUE"); value(d); } 2 => { d.h(340, 5, 'f'); } 4 => { d.h(340, 5, 'b'); } _ => {} }
        let m = d.cnt(91); for _ in 0..m { if !d.ok() { return; } d.h(330, 4, 'a'); d.t(301); d.bl(92); } d.l(309, "CELLCONTENT_END");
        d.l(1, "FORMATTEDCELLCONTENT_BEGIN"); if d.bs(170) != 0 { content_format(d); } d.l(309, "FORMATTEDCELLCONTENT_END");
    }
    d.l(309, "LINKEDTABLEDATACELL_END");
    d.l(1, "FORMATTEDTABLEDATACELL_BEGIN"); table_format(d, "CELLTABLEFORMAT"); d.l(309, "FORMATTEDTABLEDATACELL_END");
    d.l(1, "TABLECELL_BEGIN"); d.bl(90); d.geo(); d.l(309, "TABLECELL_END");
}
fn cell_style<I: Io>(d: &mut I) { d.l(300, "CELLSTYLE"); table_format_bare(d); d.l(1, "CELLSTYLE_BEGIN"); d.bl(90); d.bl(91); d.t(300); d.l(309, "CELLSTYLE_END"); }
fn table_format_bare<I: Io>(d: &mut I) { table_format(d, "") }
/// Liên kết dữ liệu (DATALINK): bộ nối ("AcExcel"), mô tả, chú giải, chuỗi nối (tệp!trang!vùng), tuỳ chọn, lần cập nhật cuối, trạng thái, các bảng đang dùng, dữ liệu riêng
fn datalink<I: Io>(d: &mut I) {
    d.l(100, "AcDbDataLink"); for c in [1, 300, 301, 302] { d.t(c); } let has = d.extra(90); d.bl(91); d.bl(92); for c in 170..178 { d.bs(c); } d.bl(93); d.t(304);
    let k = d.cnt(94); for _ in 0..k { if !d.ok() { return; } d.h(330, 4, 'e'); } d.h(360, 3, 'x');
    if has { datamap_at(d, 305); } else { d.l(305, "CUSTOMDATA"); d.l(1, "DATAMAP_BEGIN"); d.only(90, 0.0); d.l(309, "DATAMAP_END"); }
}
fn style_map<I: Io>(d: &mut I) { d.l(100, "AcDbCellStyleMap"); let n = d.cnt(90); for _ in 0..n { if !d.ok() { return; } cell_style(d); } }
/// Kiểu bảng dạng cũ (đến 2007): ba kiểu hàng dữ liệu, tiêu đề, đầu cột
fn old_style<I: Io>(d: &mut I) {
    let n = d.v() >= 21; d.l(100, "AcDbTableStyle"); d.t(3); d.bs(70); d.bs(71); d.bd(40); d.bd(41); d.b(280); d.b(281);
    for _ in 0..3 {
        if !d.ok() { return; }
        d.h(7, 5, 's'); d.bd(140); d.bs(170); d.col(62); d.col(63); d.b(283);
        for i in 0..6 { d.bs(274 + i); d.b(284 + i); d.col(64 + i); }
        if n { d.bl(90); d.bl(91); d.t(1); }
    }
}
/// Kiểu bảng từ 2010: kiểu ô của cả bảng, rồi các kiểu ô đặt tên
fn new_style<I: Io>(d: &mut I) {
    d.l(100, "AcDbTableStyle"); d.rc(280); d.t(3); d.bl(70); d.bl(71); d.h(330, 3, 'e'); table_format_bare(d); d.bl(90); d.bl(91); d.t(300);
    let n = d.cnt(90); for _ in 0..n { if !d.ok() { return; } d.bl(92); cell_style(d); }
}
/// Bảng dạng cũ (đến 2007), phần sau dữ liệu INSERT
fn old_table<I: Io>(d: &mut I) {
    let n = d.v() >= 21; d.l(100, "AcDbTable"); d.bs(90); d.p3(11); let nc = d.cnt(92); let nr = d.cnt(91);
    for _ in 0..nc { d.bd(142); } for _ in 0..nr { d.bd(141); } d.h(342, 5, 't');
    for _ in 0..nc as i64 * nr as i64 { if !d.ok() { return; } old_cell(d, n); }
    if d.b(-93) != 0 {
        let f = d.bl(93); if f & 1 != 0 { d.b(280); } if f & 2 != 0 { d.only(281, 1.0); } if f & 4 != 0 { d.bs(70); } if f & 8 != 0 { d.bd(40); } if f & 16 != 0 { d.bd(41); }
        for i in 0..3 { if f & 0x20 << i != 0 { d.col(64); } } for i in 0..3 { if f & 0x100 << i != 0 { d.b(283); } } for i in 0..3 { if f & 0x800 << i != 0 { d.col(63); } }
        for i in 0..3 { if f & 0x4000 << i != 0 { d.bs(170); } } for i in 0..3 { if f & 0x20000 << i != 0 { d.h(7, 5, 's'); } } for i in 0..3 { if f & 0x100000 << i != 0 { d.bd(140); } }
    }
    if d.b(-94) != 0 { let f = d.bl(94); for i in 0..18 { if f & 1 << i != 0 { d.col(64); } } }
    if d.b(-95) != 0 { let f = d.bl(95); for i in 0..18 { if f & 1 << i != 0 { d.bs(274); } } }
    if d.b(-96) != 0 { let f = d.bl(96); for i in 0..18 { if f & 1 << i != 0 { d.bs(284); } } }
}
fn old_cell<I: Io>(d: &mut I, n: bool) {
    let ty = d.bs(171); d.rc(172); d.b(173); d.b(174); d.bl(175); d.bl(176); d.bd(145);
    let f = d.h(if ty == 2 { 340 } else { 344 }, 5, if ty == 2 { 'b' } else { 'f' });
    if ty == 1 && !n && !f { d.t(1); }
    if ty == 2 { d.bd(144); if d.b(-179) != 0 { let k = d.bs(179); for _ in 0..k { if !d.ok() { return; } d.h(331, 4, 'a'); d.bs(-331); d.t(300); } } }
    if d.b(-177) != 0 {
        let f = d.bl(91); d.rc(178);
        if f & 1 != 0 { d.bs(170); } if f & 2 != 0 { d.b(283); } if f & 4 != 0 { d.col(63); } if f & 8 != 0 { d.col(64); } if f & 16 != 0 { d.h(7, 5, 's'); } if f & 32 != 0 { d.bd(140); }
        for (i, k) in [5, 1, 2, 4].into_iter().enumerate() { if f & 0x40 << i != 0 { d.col(64 + k); } if f & 0x400 << i != 0 { d.bs(274 + k); } if f & 0x4000 << i != 0 { d.bs(284 + k); } }
    }
    if n { d.bl(92); value(d); }
}
/// Bảng từ 2010: nội dung nằm ngay trong đối tượng
fn new_table<I: Io>(d: &mut I) {
    d.l(100, "AcDbTable"); d.rc(-1); d.h(-330, 4, 'e'); d.bl(-2); if d.v() >= 27 { d.bl(-3); } else { d.b(-3); }
    content(d); d.bs(-4); d.p3(11);
    if d.bl(-5) != 0 { d.bl(-6); d.bl(-7); d.bd(-8); d.bl(-9); d.bl(-10); let k = d.cnt(-11); for _ in 0..k { if !d.ok() { return; } d.p3(-100); d.bd(-12); d.bl(-13); } } // ngắt bảng
    let k = d.cnt(-14); for _ in 0..k { if !d.ok() { return; } d.p3(-100); d.bl(-15); d.bl(-16); } // từng đoạn hàng
}
/// FIELD theo thứ tự của DWG: giá trị trước, các giá trị con sau
fn field<I: Io>(d: &mut I) {
    let n = d.v() >= 21; d.l(100, "AcDbField"); d.t(1); d.t(2); let k = d.cnt(90); for _ in 0..k { d.h(360, 3, 'f'); } let k = d.cnt(97); for _ in 0..k { d.h(331, 4, 'e'); } if !n { d.four(); }
    d.bl(91); d.bl(92); d.bl(94); d.bl(95); d.bl(96); d.t(300); d.l(7, "ACFD_FIELD_VALUE"); value(d); d.t(301); d.bl(98);
    let k = d.cnt(93); for _ in 0..k { if !d.ok() { return; } d.t(6); value(d); }
}

/* ---------- đọc ---------- */
pub(crate) struct Rd<'a, 'b> { pub r: &'b mut Bits<'a>, pub hs: &'b mut dyn FnMut() -> f64, pub g: Vec<Val>, pub ver: u32, pub bad: bool, pub four: Option<Str> }
impl Rd<'_, '_> { fn push(&mut self, c: i32, v: Val) { self.g.push(Val::N(c as f64)); self.g.push(v); } }
impl Io for Rd<'_, '_> {
    fn v(&self) -> u32 { self.ver }
    fn bl(&mut self, c: i32) -> i32 { let v = self.r.bl(); self.push(c, Val::N(v as f64)); v }
    fn bs(&mut self, c: i32) -> i32 { let v = self.r.bs(); self.push(c, Val::N(v as f64)); v }
    fn bd(&mut self, c: i32) -> f64 { let v = self.r.bd(); self.push(c, Val::N(v)); v }
    fn b(&mut self, c: i32) -> i32 { let v = self.r.b() as i32; self.push(c, Val::N(v as f64)); v }
    fn rc(&mut self, c: i32) -> i32 { let v = self.r.rc() as i32; self.push(c, Val::N(v as f64)); v }
    fn t(&mut self, c: i32) { let v = self.r.t(); self.push(c, Val::S(v)); }
    fn h(&mut self, c: i32, _k: u32, s: char) -> bool { let x = (self.hs)(); self.push(c, Val::L(format!("{}{}{:X}", MARK, s, x as u64))); x != 0.0 }
    fn col(&mut self, c: i32) {
        self.r.bs(); let u = self.r.bl() as u32; let f = self.r.rc(); if f & 1 != 0 { self.r.t(); } if f & 2 != 0 { self.r.t(); } // đời nào cũng ghi màu đầy đủ như 2004
        match u >> 24 { 0xc0 => self.push(c, Val::N(256.0)), 0xc1 => self.push(c, Val::N(0.0)), 0xc2 => { self.push(c, Val::N(7.0)); self.push(420, Val::N((u & 0xffffff) as f64)); } 0xc8 => self.push(c, Val::N(257.0)), _ => self.push(c, Val::N((u & 0xffff) as f64)) }
    }
    fn l(&mut self, c: i32, s: &str) { if !s.is_empty() { self.push(c, Val::L(s.to_string())); } }
    fn only(&mut self, c: i32, x: f64) -> i32 { self.push(c, Val::N(x)); x as i32 }
    fn tail(&mut self) { self.push(94, Val::N(0.0)); let f = self.four.take().unwrap_or(Str::A(Vec::new())); self.push(300, Val::S(f)); self.push(302, Val::S(Str::A(Vec::new()))); self.l(304, "ACVALUE_END"); }
    fn four(&mut self) { self.four = Some(self.r.t()); }
    fn none(&mut self, _t: i32) {}
    fn extra(&mut self, c: i32) -> bool { let v = self.r.bl(); self.push(c, Val::N((v & !8) as f64)); v & 8 != 0 }
    fn linked(&mut self) -> bool { let v = self.r.bl() != 0; self.push(92, Val::N(v as i32 as f64)); v }
    fn geo(&mut self) {
        if self.r.bl() != 0 { self.r.bl(); self.r.bd(); self.r.bd(); let k = self.r.bl(); (self.hs)(); if k != 0 { for _ in 0..10 { self.r.bd(); } self.r.bl(); } }
        self.push(91, Val::N(0.0));
    }
    fn sized(&mut self, c: i32) {
        let n = self.r.bl(); if n < 0 || self.r.pos + n as i64 * 8 > self.r.lim { self.bad = true; return; } let b = self.r.bytes(n as usize);
        let s = if self.ver >= 21 { let mut w: Vec<u16> = b.chunks_exact(2).map(|x| u16::from_le_bytes([x[0], x[1]])).collect(); while w.last() == Some(&0) { w.pop(); } Str::U(w) } else { let mut b = b; while b.last() == Some(&0) { b.pop(); } Str::A(b) };
        self.push(c, Val::S(s));
    }
    fn blob(&mut self, n: i32) {
        let k = self.r.bl(); if k < 0 || self.r.pos + k as i64 * 8 > self.r.lim { self.bad = true; return; } let b = self.r.bytes(k as usize);
        if n > 0 && b.len() >= n as usize * 8 { for i in 0..n as usize { let x = f64::from_le_bytes(b[i * 8..i * 8 + 8].try_into().unwrap()); self.push(11 + 10 * i as i32, Val::N(x)); } return; }
        self.push(92, Val::N(k as f64)); for q in b.chunks(127) { let s: String = q.iter().map(|x| format!("{:02X}", x)).collect(); self.push(310, Val::L(s)); }
    }
    fn ok(&self) -> bool { !self.bad && self.r.pos <= self.r.lim }
}
pub(crate) fn decode(r: &mut Bits, hs: &mut dyn FnMut() -> f64, ty: &str, ver: u32) -> Option<Vec<Val>> {
    let end = r.data_end(); let mut d = Rd { r, hs, g: Vec::new(), ver, bad: false, four: None };
    match ty { "FIELD" => field(&mut d), "TABLECONTENT" => content(&mut d), "CELLSTYLEMAP" => style_map(&mut d), "DATALINK" => datalink(&mut d), "ACAD_TABLE" => if ver >= 24 { new_table(&mut d) } else { old_table(&mut d) }, "TABLESTYLE" => if ver >= 24 { new_style(&mut d) } else { old_style(&mut d) }, _ => return None }
    if d.bad || d.r.pos > end { return None; } // đọc lệch: coi như không có
    Some(d.g)
}

/* ---------- từ cặp mã (DXF, bộ ghi của CADIQQ) ---------- */
/// Đọc lần lượt các cặp mã theo đúng cấu trúc; có `w` thì ghi ra bit của DWG, không thì chép lại thành cặp mã chuẩn
pub(crate) struct Cu<'p> { pub p: &'p [(i32, V)], pub i: usize, pub o: Vec<(i32, V)>, pub w: Option<(&'p mut BW, &'p mut BW)>, pub ver: u32, pub bad: bool, pub lean: bool, pub four: String }
impl<'p> Cu<'p> {
    fn nx(&mut self, c: i32) -> Option<&'p V> { let p = self.p; match p.get(self.i) { Some(x) if x.0 == c => { self.i += 1; Some(&x.1) } _ => { self.bad = true; None } } }
    fn num(&mut self, c: i32) -> f64 { let x = self.nx(c).map_or(0.0, pf); let x = if x.is_finite() { x } else { 0.0 }; if self.w.is_none() { self.o.push((c, V::N(x))); } x }
    fn s(&mut self, c: i32) -> String { self.nx(c).map(vstr).unwrap_or_default() }
    fn peek(&self) -> i32 { self.p.get(self.i).map_or(-1, |x| x.0) }
}
impl Io for Cu<'_> {
    fn v(&self) -> u32 { self.ver }
    fn bl(&mut self, c: i32) -> i32 { let x = ti32(self.num(c)); if let Some((d, _)) = &mut self.w { d.bl(x); } x }
    fn bs(&mut self, c: i32) -> i32 { let x = ti32(self.num(c)); if let Some((d, _)) = &mut self.w { d.bs(x); } x }
    fn bd(&mut self, c: i32) -> f64 { let x = self.num(c); if let Some((d, _)) = &mut self.w { d.bd(x); } x }
    fn b(&mut self, c: i32) -> i32 { let x = ti32(self.num(c)); if let Some((d, _)) = &mut self.w { d.b((x != 0) as u32); } x }
    fn rc(&mut self, c: i32) -> i32 { let x = ti32(self.num(c)); if let Some((d, _)) = &mut self.w { d.rc(x as u32); } x }
    fn t(&mut self, c: i32) { let s = self.s(c); if let Some((d, _)) = &mut self.w { d.t(&s); } else { self.o.push((c, V::S(s))); } }
    fn h(&mut self, c: i32, k: u32, s: char) -> bool {
        let t = self.s(c); let n = u64::from_str_radix(t.trim(), 16).unwrap_or(0);
        if let Some((_, h)) = &mut self.w { h.h(k, n); } else { self.o.push((c, V::S(if self.lean { format!("{:X}", n) } else { format!("{}{}{:X}", MARK, s, n) }))); } n != 0
    }
    fn col(&mut self, c: i32) {
        let a = self.num(c); let t = if (420..430).contains(&self.peek()) { let k = self.peek(); Some(self.num(k)) } else { None };
        if let Some((d, _)) = &mut self.w { color(d, a, t); }
    }
    fn l(&mut self, c: i32, s: &str) { if s.is_empty() { return; } let t = self.s(c); if t.trim() != s { self.bad = true; } if self.w.is_none() { self.o.push((c, V::S(s.into()))); } }
    fn only(&mut self, c: i32, x: f64) -> i32 { let x = if self.peek() == c { pf(&self.p[self.i].1) } else { x }; if self.peek() == c { self.i += 1; } if self.w.is_none() && !self.lean { self.o.push((c, V::N(x))); } x as i32 }
    fn tail(&mut self) {
        if self.peek() == 94 { let a = self.i; self.i = (a + 4).min(self.p.len()); if self.p.get(a + 3).map_or(-1, |x| x.0) != 304 { self.bad = true; } if self.w.is_none() && !self.lean { self.o.extend_from_slice(&self.p[a..self.i]); } }
        else if !self.lean { let f = std::mem::take(&mut self.four); self.o.extend([(94, V::N(0.0)), (300, V::S(f)), (302, V::S(String::new())), (304, V::S("ACVALUE_END".into()))]); }
    }
    /// Mã 4: định dạng của giá trị ở bản trước 2007 (từ 2007 nằm ở mã 300 trong giá trị)
    fn four(&mut self) {
        let mut f = if self.peek() == 4 { self.s(4) } else { String::new() };
        if let Some(k) = self.p[self.i..].iter().position(|x| x.0 == 7 && vstr(&x.1) == "ACFD_FIELD_VALUE") { if let Some(x) = self.p[self.i + k..].iter().take_while(|x| x.0 != 304 && x.0 != 301).find(|x| x.0 == 300) { let s = vstr(&x.1); if !s.is_empty() { f = s; } } }
        if let Some((d, _)) = &mut self.w { d.t(&f); } else if self.lean { self.o.push((4, V::S(f))); } else { self.four = f; }
    }
    fn none(&mut self, t: i32) { if let Some((d, h)) = &mut self.w { match t { 2 => d.bd(0.0), 64 => h.h(4, 0), _ => d.bl(0) } } else if self.lean { self.o.push(match t { 0 | 1 => (91, V::N(0.0)), 2 => (140, V::N(0.0)), 64 => (330, V::S("0".into())), 4 | 512 => (1, V::S(String::new())), _ => (92, V::N(0.0)) }); } }
    fn extra(&mut self, c: i32) -> bool {
        let v = ti32(self.num(c)) & !8; let k = self.p[self.i.min(self.p.len())..].windows(3).any(|x| x[0].0 == 305 && x[2].0 == 90 && pf(&x[2].1) > 0.0);
        match &mut self.w { Some((d, _)) => { d.bl(v | (k as i32) << 3); k } None => true }
    }
    fn linked(&mut self) -> bool { let v = self.num(92) != 0.0; if let Some((d, _)) = &mut self.w { d.bl(if v { 3 } else { 0 }); } v }
    fn geo(&mut self) { while self.peek() != 309 && self.i < self.p.len() { self.i += 1; } if let Some((d, _)) = &mut self.w { d.bl(0); } else { self.o.push((91, V::N(0.0))); } }
    fn sized(&mut self, c: i32) {
        let s = self.s(c); let v = self.ver;
        if let Some((d, _)) = &mut self.w { if s.is_empty() { d.bl(0); return; } let mut b: Vec<u8> = if v >= 21 { s.encode_utf16().flat_map(|x| x.to_le_bytes()).collect() } else { enc_ansi(&s) }; b.push(0); if v >= 21 { b.push(0); } d.bl(b.len() as i32); d.bytes(&b); } else { self.o.push((c, V::S(s))); }
    }
    fn blob(&mut self, n: i32) {
        if n > 0 && self.peek() == 11 { let mut b = Vec::new(); for i in 0..n { b.extend_from_slice(&self.num(11 + 10 * i).to_le_bytes()); } if let Some((d, _)) = &mut self.w { d.bl(b.len() as i32); d.bytes(&b); } return; }
        self.num(92); let mut b = Vec::new();
        while self.peek() == 310 { let s = self.s(310); for q in s.trim().as_bytes().chunks(2) { b.push(std::str::from_utf8(q).ok().and_then(|q| u8::from_str_radix(q, 16).ok()).unwrap_or(0)); } if self.w.is_none() { self.o.push((310, V::S(s))); } }
        if let Some((d, _)) = &mut self.w { d.bl(b.len() as i32); d.bytes(&b); }
    }
    fn ok(&self) -> bool { !self.bad }
}
/// Màu đầy đủ như 2004 (mọi đời)
pub(crate) fn color(d: &mut BW, a: f64, t: Option<f64>) {
    d.bs(0); let n = ti32(a).unsigned_abs(); d.bl(match t { Some(t) => 0xc200_0000u32 | (ti32(t) as u32 & 0xff_ffff), None => match n { 256 => 0xc000_0000, 0 => 0xc100_0000, 257 => 0xc800_0000, n => 0xc300_0000 | (n & 0xff) } } as i32); d.rc(0);
}
/// Các đoạn chữ dài (mỗi dòng DXF tối đa 250 ký tự) nối lại thành một cặp
pub(crate) fn join(p: &[(i32, V)]) -> Vec<(i32, V)> {
    let mut o: Vec<(i32, V)> = Vec::with_capacity(p.len()); let mut b = String::new(); let nx = |i: usize| p.get(i + 1).map_or(-1, |x| x.0);
    for (i, (c, v)) in p.iter().enumerate() {
        if (*c == 303 && matches!(nx(i), 302 | 303)) || (*c == 2 && matches!(nx(i), 1 | 2)) || (*c == 3 && matches!(nx(i), 1..=3)) { b.push_str(&vstr(v)); continue; }
        if !b.is_empty() && matches!(c, 1 | 2 | 302) { b.push_str(&vstr(v)); o.push((*c, V::S(std::mem::take(&mut b)))); } else { o.push((*c, v.clone())); }
    }
    o
}
/// Trường: thứ tự DXF (giá trị con trước, giá trị của chính nó sau) ↔ thứ tự DWG
pub(crate) fn turn(p: &[(i32, V)], dxf: bool) -> Option<Vec<(i32, V)>> {
    let a = p.iter().position(|x| x.0 == 7 && vstr(&x.1).trim() == "ACFD_FIELD_VALUE")?; let mut o = Vec::with_capacity(p.len());
    if dxf { let m = (p[..a].iter().position(|x| x.0 == 96)? + 2).min(a); o.extend_from_slice(&p[..m]); o.extend_from_slice(&p[a..]); o.extend_from_slice(&p[m..a]); }
    else { let e = a + p[a..].iter().position(|x| x.0 == 98)? + 1; o.extend_from_slice(&p[..a]); o.extend_from_slice(&p[e..]); o.extend_from_slice(&p[a..e]); }
    Some(o)
}
/// Chuẩn hoá các cặp mã của DXF; handle thành MARK + loại + số. p bắt đầu từ mã 100 của lớp
pub(crate) fn norm(ty: &str, p: &[(i32, V)]) -> Option<Vec<(i32, V)>> {
    let p = join(p); let p = if ty == "FIELD" { turn(&p, true)? } else { p };
    let mut c = Cu { p: &p, i: 0, o: Vec::new(), w: None, ver: 15, bad: false, lean: false, four: String::new() };
    match ty { "FIELD" => field(&mut c), "TABLECONTENT" => content(&mut c), "CELLSTYLEMAP" => style_map(&mut c), "DATALINK" => datalink(&mut c), _ => return None }
    if c.bad { None } else { Some(c.o) }
}
/// Ghi cặp mã (handle là số thập lục phân) ra bit; false: cặp mã không đúng cấu trúc
pub(crate) fn encode(ty: &str, p: &[(i32, V)], ver: u32, d: &mut BW, h: &mut BW) -> bool {
    let q = if ty == "FIELD" { match turn(p, true) { Some(q) => q, None => return false } } else { p.to_vec() };
    let mut c = Cu { p: &q, i: 0, o: Vec::new(), w: Some((d, h)), ver, bad: false, lean: false, four: String::new() };
    match ty { "FIELD" => field(&mut c), "TABLECONTENT" => content(&mut c), "CELLSTYLEMAP" => style_map(&mut c), "DATALINK" => datalink(&mut c), "TABLESTYLE" => if ver >= 24 { new_style(&mut c) } else { old_style(&mut c) }, _ => return false }
    !c.bad
}
/// Cặp mã của DXF trước 2007 (giá trị chỉ còn kiểu và nội dung)
pub(crate) fn lean(ty: &str, p: &[(i32, V)]) -> Option<Vec<(i32, V)>> {
    let p = if ty == "FIELD" { turn(p, true)? } else { p.to_vec() }; let mut c = Cu { p: &p, i: 0, o: Vec::new(), w: None, ver: 15, bad: false, lean: true, four: String::new() };
    match ty { "FIELD" => field(&mut c), "TABLECONTENT" => content(&mut c), "DATALINK" => datalink(&mut c), _ => return None } if c.bad { return None; } if ty == "FIELD" { turn(&c.o, false) } else { Some(c.o) }
}
/// Giá trị có kiểu đứng riêng (ô của bảng dạng cũ)
pub(crate) fn encode_value(p: &[(i32, V)], ver: u32, d: &mut BW, h: &mut BW) -> bool { let mut c = Cu { p, i: 0, o: Vec::new(), w: Some((d, h)), ver, bad: false, lean: false, four: String::new() }; value(&mut c); !c.bad }

