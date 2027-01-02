//! Bảng ACAD_TABLE ở hai dạng: dạng cũ (từng ô kèm phần khác với kiểu bảng; mọi DXF và DWG đến 2007) và dạng nội dung (TABLECONTENT; DWG từ 2010).
//! `Tab` là bảng đã hiểu: đọc được từ cả hai dạng, ghi ra được cả hai. Đối chiếu với DXF do AutoCAD 2026 xuất từ cùng bản vẽ.
use crate::dwgw::{js_str, pf, ti32, vstr, BW, V};
use crate::tbl::{color, encode, join, MARK};

pub(crate) type P = Vec<(i32, V)>;
/// Màu: số màu (256 theo layer, 0 theo khối, 257 không có), màu thật
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Col(pub f64, pub Option<f64>);
/// Viền một cạnh: nét đậm, hiện hay ẩn (1 = ẩn), màu
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub(crate) struct Edge { pub lw: Option<i32>, pub hide: Option<i32>, pub col: Option<Col> }
#[derive(Clone, Debug)]
pub(crate) struct Cell {
    pub ty: i32, pub over: i32, pub merged: i32, pub fit: i32, pub w: i32, pub h: i32, pub rot: f64, pub fmt: bool, pub virt: i32, pub blk: String, pub fld: String, pub sc: f64, pub att: Vec<(String, String)>, pub txt: Option<String>,
    pub align: Option<i32>, pub bg: Option<Col>, pub nobg: Option<i32>, pub tc: Option<Col>, pub sty: Option<String>, pub ht: Option<f64>, pub e: [Edge; 4], pub unit: i32, pub val: P,
}
impl Default for Cell { fn default() -> Cell { Cell { ty: 1, over: 0, merged: 0, fit: 0, w: 1, h: 1, rot: 0.0, fmt: false, virt: 0, blk: "0".into(), fld: "0".into(), sc: 1.0, att: vec![], txt: None, align: None, bg: None, nobg: None, tc: None, sty: None, ht: None, e: [Edge::default(); 4], unit: 0, val: vec![] } } }
/// flag: mã 90; cols, rows: bề rộng, chiều cao; title, head: ẩn hàng tiêu đề, hàng đầu cột; up: bảng chạy từ dưới lên; mh, mv: lề ngang, dọc của ô
#[derive(Clone, Default, Debug)]
pub(crate) struct Tab { pub flag: i32, pub dir: [f64; 3], pub cols: Vec<f64>, pub rows: Vec<f64>, pub style: String, pub title: Option<i32>, pub head: Option<i32>, pub up: Option<i32>, pub mh: Option<f64>, pub mv: Option<f64>, pub cells: Vec<Cell> }
/// Phần của kiểu bảng quyết định loại từng hàng
#[derive(Clone, Copy, Default, Debug)]
pub(crate) struct Sty { pub up: bool, pub title: bool, pub head: bool }

pub(crate) fn sv(s: &str) -> V { V::S(s.to_string()) }
pub(crate) fn nv(x: i32) -> V { V::N(x as f64) }
fn zero(h: &str) -> bool { let t = h.trim_start_matches(|c: char| !c.is_ascii_hexdigit()); h.is_empty() || (!h.contains(':') && (if h.starts_with(MARK) { &h[2.min(h.len())..] } else { t }).chars().all(|c| c == '0')) }
/// Thứ tự cạnh trong `Cell.e`: trên, phải, dưới, trái → số mã DXF
const EK: [i32; 4] = [5, 1, 2, 4];
/// Cạnh → số viền của dạng nội dung (trên 1, dưới 4, trái 8, phải 32)
const EG: [i32; 4] = [1, 32, 4, 8];

/* ---------- dạng cũ → Tab ---------- */
/// Cặp mã theo mã, không phụ thuộc thứ tự (DXF và DWG xếp khác nhau)
fn old_cell(p: &[(i32, V)]) -> Cell {
    let mut c = Cell::default(); let n = |v: &V| ti32(pf(v)); let (mut vis, mut txt, mut last) = ([None; 4], None, 0); let mut i = 0;
    while i < p.len() {
        let (k, v) = (p[i].0, &p[i].1); let t = match p.get(i + 1) { Some((q, x)) if (420..430).contains(q) => Some(pf(x)), _ => None };
        let col = Some(Col(pf(v), t)); let ed = |k: i32| EK.iter().position(|e| *e == k);
        match k {
            301 if vstr(v).trim() == "CELL_VALUE" => { c.val = p[i + 1..].to_vec(); break; }
            93 => { c.val = p[i..].to_vec(); break; }
            171 => c.ty = n(v), 172 => c.over = n(v), 173 => c.merged = n(v), 174 => c.fit = n(v), 175 => c.w = n(v).max(1), 176 => c.h = n(v).max(1), 178 => c.virt = n(v), 145 => c.rot = pf(v), 144 => c.sc = pf(v),
            91 | 177 => c.fmt = n(v) & 0x40000 != 0, 92 => c.unit = n(v), 340 => c.blk = vstr(v), 344 => c.fld = vstr(v), 331 => c.att.push((vstr(v), String::new())), 300 => if let Some(a) = c.att.last_mut() { a.1 = vstr(v); },
            1 | 2 if last != 331 => txt = Some(vstr(v)), 170 => c.align = Some(n(v)), 283 => c.nobg = Some(n(v)), 63 => c.bg = col, 64 => c.tc = col, 7 => c.sty = Some(vstr(v)), 140 => c.ht = Some(pf(v)),
            65..=69 => if let Some(e) = ed(k - 64) { c.e[e].col = col; }, 275..=279 => if let Some(e) = ed(k - 274) { c.e[e].lw = Some(n(v)); }, 285..=289 => if let Some(e) = ed(k - 284) { vis[e] = Some(n(v)); },
            _ => {}
        }
        last = k; i += 1;
    }
    let f = p.iter().find(|x| x.0 == 91 || x.0 == 177).map_or(0, |x| n(&x.1)); for e in 0..4 { if f & 0x4000 << e != 0 { c.e[e].hide = Some(vis[e].unwrap_or(0)); } }
    if f & 1 == 0 { c.align = None; } if f & 2 == 0 { c.nobg = None; } if f & 4 == 0 { c.bg = None; } if f & 8 == 0 { c.tc = None; } if f & 16 == 0 { c.sty = None; } if f & 32 == 0 { c.ht = None; } // DXF in cả giá trị không đặt riêng
    for e in 0..4 { if f & 0x40 << e == 0 { c.e[e].col = None; } if f & 0x400 << e == 0 { c.e[e].lw = None; } }
    c.txt = txt; c
}
/// p: cặp mã của phần AcDbTable, theo DXF mọi đời hay theo DWG đến 2007
pub(crate) fn from_old(p: &[(i32, V)], st: &Sty) -> Option<Tab> {
    let p = &join(p)[..]; let a = p.iter().position(|x| x.0 == 171)?; let z = p[a..].iter().position(|x| x.0 == -93).map_or(p.len(), |i| a + i); let n = |v: &V| ti32(pf(v));
    let mut t = Tab { dir: [1.0, 0.0, 0.0], flag: 22, ..Default::default() }; let (mut f, mut got) = ([0i32; 4], false); let mut lists: Vec<(i32, V, Option<f64>)> = Vec::new(); let (mut nc, mut nr) = (0, 0);
    let q: Vec<&(i32, V)> = p[..a].iter().chain(p[z..].iter()).collect();
    for (i, x) in q.iter().enumerate() {
        let (c, v) = (x.0, &x.1);
        match c {
            342 => { t.style = vstr(v); got = true; } 11 => t.dir[0] = pf(v), 21 => t.dir[1] = pf(v), 31 => t.dir[2] = pf(v), 90 => t.flag = n(v), 91 => nr = n(v), 92 => nc = n(v), 93..=96 => f[(c - 93) as usize] = n(v), 141 => t.rows.push(pf(v)), 142 => t.cols.push(pf(v)),
            280 => if got { t.title = Some(n(v)) }, 281 => t.head = Some(n(v)), 70 => t.up = Some(n(v)), 40 => t.mh = Some(pf(v)), 41 => t.mv = Some(pf(v)),
            7 | 63 | 64 | 140 | 170 | 274 | 283 | 284 => lists.push((c, (*v).clone(), q.get(i + 1).filter(|y| (420..430).contains(&y.0)).map(|y| pf(&y.1)))), _ => {}
        }
    }
    if f[0] & 1 == 0 { t.title = None; } if f[0] & 2 == 0 { t.head = None; }
    let (nc, nr) = (nc.max(0) as usize, nr.max(0) as usize); if t.cols.len() != nc || t.rows.len() != nr || nc == 0 || nr == 0 { return None; }
    let at: Vec<usize> = (a..z).filter(|&i| p[i].0 == 171).collect(); if at.len() != nc * nr { return None; }
    for (k, &i) in at.iter().enumerate() { t.cells.push(old_cell(&p[i..*at.get(k + 1).unwrap_or(&z)])); }
    // phần khác với kiểu bảng đặt cho cả loại hàng (tiêu đề, đầu cột, dữ liệu): chuyển về từng ô
    let mut take = |c: i32, bit: i32| -> Option<(V, Option<f64>)> { if bit == 0 { return None; } let i = lists.iter().position(|x| x.0 == c)?; let x = lists.remove(i); Some((x.1, x.2)) };
    let kind: Vec<usize> = (0..nr).map(|r| t.kind(r, st)).collect(); let (first, last) = (|k: usize| kind.iter().position(|x| *x == k), |k: usize| kind.iter().rposition(|x| *x == k));
    for i in 0..3 {
        let g = f[0]; let (tc, nb, bg, al, sy, ht) = (take(64, g & 0x20 << i), take(283, g & 0x100 << i), take(63, g & 0x800 << i), take(170, g & 0x4000 << i), take(7, g & 0x20000 << i), take(140, g & 0x100000 << i));
        for r in (0..nr).filter(|r| kind[*r] == i) { for c in 0..nc {
            let q = &mut t.cells[r * nc + c]; macro_rules! d { ($f:ident, $v:expr, $m:expr) => { if q.$f.is_none() { q.$f = $v.as_ref().map($m); } } }
            d!(tc, tc, |x| Col(pf(&x.0), x.1)); d!(nobg, nb, |x| n(&x.0)); d!(bg, bg, |x| Col(pf(&x.0), x.1)); d!(align, al, |x| n(&x.0)); d!(sty, sy, |x| vstr(&x.0)); d!(ht, ht, |x| pf(&x.0));
        } }
    }
    for (w, c) in [(1, 64), (2, 274), (3, 284)] { for i in 0..18 { let Some((v, t3)) = take(c, f[w] & 1 << i) else { continue }; let (k, g) = (i / 6, i % 6);
        for r in (0..nr).filter(|r| kind[*r] == k) { for c in 0..nc { for e in 0..4 {
            let on = match e { 0 => if first(k) == Some(r) { 0 } else { 1 }, 2 => if last(k) == Some(r) { 2 } else { 1 }, 3 => if c == 0 { 3 } else { 4 }, _ => if c + 1 == nc { 5 } else { 4 } }; if on != g { continue; }
            let q = &mut t.cells[r * nc + c].e[e]; match w { 1 => if q.col.is_none() { q.col = Some(Col(pf(&v), t3)); }, 2 => if q.lw.is_none() { q.lw = Some(n(&v)); }, _ => if q.hide.is_none() { q.hide = Some((n(&v) == 0) as i32); } }
        } } } } }
    Some(t)
}
impl Tab {
    /// Loại hàng: 0 tiêu đề, 1 đầu cột, 2 dữ liệu
    pub(crate) fn kind(&self, r: usize, st: &Sty) -> usize { let t = self.title.map_or(st.title, |x| x != 0); let h = self.head.map_or(st.head, |x| x != 0); let n = self.rows.len(); let r = if self.up.map_or(st.up, |x| x != 0) { r } else { r }; if !t && r == 0 { 0 } else if !h && r == !t as usize { 1 } else { 2 } }
    fn flags(c: &Cell) -> i32 {
        let mut f = c.fmt as i32 * 0x40000; for (i, on) in [c.align.is_some(), c.nobg.is_some(), c.bg.is_some(), c.tc.is_some(), c.sty.is_some(), c.ht.is_some()].into_iter().enumerate() { if on { f |= 1 << i; } }
        for (i, e) in c.e.iter().enumerate() { if e.col.is_some() { f |= 0x40 << i; } if e.lw.is_some() { f |= 0x400 << i; } if e.hide.is_some() { f |= 0x4000 << i; } } f
    }
    fn over(&self) -> i32 { self.title.is_some() as i32 | (self.head.is_some() as i32) << 1 | (self.up.is_some() as i32) << 2 | (self.mh.is_some() as i32) << 3 | (self.mv.is_some() as i32) << 4 }
    /// Chữ của ô cho đời trước 2007 (không có giá trị kèm kiểu)
    pub(crate) fn text(c: &Cell) -> String { c.txt.clone().unwrap_or_else(|| c.val.iter().find(|x| x.0 == 302).map(|x| vstr(&x.1)).filter(|s| !s.is_empty()).or_else(|| c.val.iter().find(|x| x.0 == 1).map(|x| vstr(&x.1))).unwrap_or_default()) }

    /// → cặp mã của DXF 2018, bắt đầu từ mã 90 (kiểu bảng, khối, hướng do bộ ghi đặt)
    pub(crate) fn old(&self) -> P {
        let mut o: P = vec![(90, nv(self.flag)), (91, nv(self.rows.len() as i32)), (92, nv(self.cols.len() as i32)), (93, nv(self.over())), (94, nv(0)), (95, nv(0)), (96, nv(0))];
        for (c, v) in [(70, self.up), (280, self.title), (281, self.head)] { if let Some(v) = v { o.push((c, nv(v))); } } for (c, v) in [(40, self.mh), (41, self.mv)] { if let Some(v) = v { o.push((c, V::N(v))); } }
        for x in &self.rows { o.push((141, V::N(*x))); } for x in &self.cols { o.push((142, V::N(*x))); }
        let col = |o: &mut P, c: i32, k: &Col| { o.push((c, V::N(k.0))); if let Some(t) = k.1 { o.push((c + 358, V::N(t))); } };
        for c in &self.cells {
            for (k, v) in [(171, c.ty), (172, c.over), (173, c.merged), (174, c.fit), (175, c.w), (176, c.h), (91, Self::flags(c)), (178, c.virt)] { o.push((k, nv(v))); } o.push((145, V::N(c.rot)));
            if c.ty == 2 { o.push((340, sv(&c.blk))); o.push((144, V::N(c.sc))); if !c.att.is_empty() { o.push((179, nv(c.att.len() as i32))); for a in &c.att { o.push((331, sv(&a.0))); o.push((300, sv(&a.1))); } } } else if !zero(&c.fld) { o.push((344, sv(&c.fld))); }
            if let Some(x) = c.align { o.push((170, nv(x))); } if let Some(x) = &c.bg { col(&mut o, 63, x); } if let Some(x) = &c.tc { col(&mut o, 64, x); } if let Some(x) = c.nobg { o.push((283, nv(x))); } if let Some(x) = &c.sty { o.push((7, sv(x))); } if let Some(x) = c.ht { o.push((140, V::N(x))); }
            for i in [1usize, 2, 3, 0] { let (e, k) = (&c.e[i], EK[i]); if let Some(x) = e.lw { o.push((274 + k, nv(x))); } if let Some(x) = e.hide.filter(|x| *x != 0) { o.push((284 + k, nv(x))); } if let Some(x) = &e.col { col(&mut o, 64 + k, x); } }
            o.push((92, nv(c.unit))); o.push((301, sv("CELL_VALUE"))); o.extend(c.value());
        }
        o
    }

    /// → bit của DWG đến 2007, sau phần INSERT
    pub(crate) fn bits(&self, ver: u32, d: &mut BW, h: &mut BW) -> bool {
        let hx = |s: &str| u64::from_str_radix(s.trim(), 16).unwrap_or(0); let col = |d: &mut BW, c: &Col| color(d, c.0, c.1);
        d.bs(self.flag); for x in self.dir { d.bd(x); } d.bl(self.cols.len() as i32); d.bl(self.rows.len() as i32); for x in &self.cols { d.bd(*x); } for x in &self.rows { d.bd(*x); } h.h(5, hx(&self.style));
        for c in &self.cells {
            let f = Self::flags(c); d.bs(c.ty); d.rc(c.over as u32); d.b((c.merged != 0) as u32); d.b((c.fit != 0) as u32); d.bl(c.w); d.bl(c.h); d.bd(c.rot); let q = hx(if c.ty == 2 { &c.blk } else { &c.fld }); h.h(5, q);
            if c.ty == 1 && ver < 21 && q == 0 { d.t(&Self::text(c)); }
            if c.ty == 2 { d.bd(c.sc); d.b(!c.att.is_empty() as u32); if !c.att.is_empty() { d.bs(c.att.len() as i32); for (i, a) in c.att.iter().enumerate() { h.h(4, hx(&a.0)); d.bs(i as i32 + 1); d.t(&a.1); } } }
            let f = if ver < 21 { f & !0x40000 } else { f }; d.b((f != 0) as u32);
            if f != 0 {
                d.bl(f); d.rc(c.virt as u32); if let Some(x) = c.align { d.bs(x); } if let Some(x) = c.nobg { d.b((x != 0) as u32); } if let Some(x) = &c.bg { col(d, x); } if let Some(x) = &c.tc { col(d, x); } if let Some(x) = &c.sty { h.h(5, hx(x)); } if let Some(x) = c.ht { d.bd(x); }
                for e in &c.e { if let Some(x) = &e.col { col(d, x); } if let Some(x) = e.lw { d.bs(x); } if let Some(x) = e.hide { d.bs(x); } }
            }
            if ver >= 21 { d.bl(c.unit); if !crate::tbl::encode_value(&c.value(), ver, d, h) { return false; } }
        }
        let f = self.over(); d.b((f != 0) as u32);
        if f != 0 { d.bl(f); if let Some(x) = self.title { d.b((x != 0) as u32); } if let Some(x) = self.up { d.bs(x); } if let Some(x) = self.mh { d.bd(x); } if let Some(x) = self.mv { d.bd(x); } }
        for _ in 0..3 { d.b(0); } true
    }

    /// → nội dung (TABLECONTENT), bắt đầu từ mã 100 AcDbLinkedData
    pub(crate) fn content(&self, st: &Sty) -> P {
        let mut o: P = Vec::new(); let (nc, nr) = (self.cols.len(), self.rows.len());
        let map = |o: &mut P| { o.extend([(301, sv("CUSTOMDATA")), (1, sv("DATAMAP_BEGIN")), (90, nv(0)), (309, sv("DATAMAP_END"))]); };
        let none = |o: &mut P, name: &str, k: i32| { o.extend([(300, sv(name)), (1, sv("TABLEFORMAT_BEGIN")), (90, nv(k)), (170, nv(0)), (309, sv("TABLEFORMAT_END"))]); };
        o.extend([(100, sv("AcDbLinkedData")), (1, sv("")), (300, sv("")), (100, sv("AcDbLinkedTableData")), (90, nv(nc as i32))]);
        for w in &self.cols {
            o.extend([(300, sv("COLUMN")), (1, sv("LINKEDTABLEDATACOLUMN_BEGIN")), (300, sv("")), (91, nv(0))]); map(&mut o); o.extend([(309, sv("LINKEDTABLEDATACOLUMN_END")), (1, sv("FORMATTEDTABLEDATACOLUMN_BEGIN"))]); none(&mut o, "COLUMNTABLEFORMAT", 3);
            o.extend([(309, sv("FORMATTEDTABLEDATACOLUMN_END")), (1, sv("TABLECOLUMN_BEGIN")), (90, nv(0)), (40, V::N(*w)), (309, sv("TABLECOLUMN_END"))]);
        }
        o.push((91, nv(nr as i32)));
        for r in 0..nr {
            o.extend([(301, sv("ROW")), (1, sv("LINKEDTABLEDATAROW_BEGIN")), (90, nv(nc as i32))]); for c in 0..nc { self.cells[r * nc + c].content(&mut o); }
            o.push((91, nv(0))); map(&mut o); o.extend([(309, sv("LINKEDTABLEDATAROW_END")), (1, sv("FORMATTEDTABLEDATAROW_BEGIN"))]); none(&mut o, "ROWTABLEFORMAT", 2);
            o.extend([(309, sv("FORMATTEDTABLEDATAROW_END")), (1, sv("TABLEROW_BEGIN")), (90, nv(self.kind(r, st) as i32 + 1)), (40, V::N(self.rows[r])), (309, sv("TABLEROW_END"))]);
        }
        o.extend([(92, nv(0)), (100, sv("AcDbFormattedTableData"))]); let up = self.up.unwrap_or(0) != 0;
        let m = self.up.map_or(0, |_| 0x10000) | self.mh.map_or(0, |_| 0x1400) | self.mv.map_or(0, |_| 0x2800);
        if m == 0 { none(&mut o, "TABLEFORMAT", 4); } else {
            let (h, v) = (self.mh.unwrap_or(0.06), self.mv.unwrap_or(0.06)); o.extend(tfmt("TABLEFORMAT", 4, m, if up { 0x10000 } else { 0 }, None, &cfmt(0, 0, 512, "", 0.0, 1.0, 1, &Col(0.0, None), "0", 0.18), if m & 0x3c00 != 0 { Some([v, h, v, h, 0.18, 0.18]) } else { None }, &[]));
        }
        let mut g = Vec::new(); for r in 0..nr { for c in 0..nc { let q = &self.cells[r * nc + c]; if q.merged == 0 && (q.w > 1 || q.h > 1) { g.push([r as i32, c as i32, r as i32 + q.h - 1, c as i32 + q.w - 1]); } } }
        o.push((90, nv(g.len() as i32))); for q in &g { for i in 0..4 { o.push((91 + i as i32, nv(q[i]))); } }
        o.extend([(100, sv("AcDbTableContent")), (340, sv(&self.style))]); o
    }
    /// → bit của DWG từ 2010; `c`: nội dung đã có sẵn, không thì tạo từ dạng cũ
    pub(crate) fn embed(&self, c: Option<&[(i32, V)]>, st: &Sty, ver: u32, d: &mut BW, h: &mut BW) -> bool {
        d.rc(0); h.h(4, 0); d.bl(0); if ver >= 27 { d.bl(0); } else { d.b(1); }
        let own; let c = match c { Some(c) => c, None => { own = self.content(st); &own[..] } }; if !encode("TABLECONTENT", c, ver, d, h) { return false; }
        d.bs(self.flag & !16); for x in self.dir { d.bd(x); } d.bl(0); d.bl(1); for _ in 0..3 { d.bd(0.0); } d.bl(0); d.bl(self.rows.len() as i32 - 1); true
    }
}
impl Cell {
    /// Giá trị của ô; bảng trước 2007 chỉ có chữ
    fn value(&self) -> P {
        if !self.val.is_empty() { return self.val.clone(); } let end = |t: &str| vec![(94, nv(0)), (300, sv("")), (302, sv(t)), (304, sv("ACVALUE_END"))];
        let mut o = match &self.txt { Some(t) if !t.is_empty() && zero(&self.fld) && self.ty == 1 => { let mut o = vec![(93, nv(6)), (90, nv(4)), (1, sv(t))]; o.extend(end(t)); return o; } _ if self.ty == 2 || !zero(&self.fld) => vec![(93, nv(1)), (90, nv(4))], _ => vec![(93, nv(7)), (90, nv(0))] }; o.extend(end("")); o
    }
    pub(crate) fn content(&self, o: &mut P) {
        let v = self.value(); let (vf, vt) = (ti32(v.first().map_or(1.0, |x| pf(&x.1))), ti32(v.get(1).map_or(0.0, |x| pf(&x.1)))); let kind = if self.ty == 2 { 4 } else if !zero(&self.fld) { 2 } else if vf & 1 == 0 { 1 } else { 0 };
        o.extend([(300, sv("CELL")), (1, sv("LINKEDTABLEDATACELL_BEGIN")), (90, nv(0)), (300, sv("")), (91, nv(0)), (301, sv("CUSTOMDATA")), (1, sv("DATAMAP_BEGIN")), (90, nv(0)), (309, sv("DATAMAP_END")), (92, nv(0)), (95, nv((kind != 0) as i32))]);
        let col = self.tc.unwrap_or(Col(0.0, None)); let sty = self.sty.clone().unwrap_or_else(|| "0".into()); let fmt = v.iter().rev().find(|x| x.0 == 300).map(|x| vstr(&x.1)).unwrap_or_default();
        let m = (self.tc.is_some() as i32) << 5 | (self.sty.is_some() as i32) << 6 | (self.ht.is_some() as i32) << 7 | ((self.rot != 0.0) as i32) << 2; let ht = self.ht.unwrap_or(0.18);
        if kind != 0 {
            o.extend([(302, sv("CONTENT")), (1, sv("CELLCONTENT_BEGIN")), (90, nv(kind))]);
            match kind { 1 => { o.push((300, sv("VALUE"))); o.extend(v.iter().cloned()); } 2 => o.push((340, sv(&self.fld))), _ => o.push((340, sv(&self.blk))) }
            let at: &[(String, String)] = if kind == 4 { &self.att } else { &[] }; o.push((91, nv(at.len() as i32))); for (i, a) in at.iter().enumerate() { o.extend([(330, sv(&a.0)), (301, sv(&a.1)), (92, nv(i as i32 + 1))]); }
            o.extend([(309, sv("CELLCONTENT_END")), (1, sv("FORMATTEDCELLCONTENT_BEGIN")), (170, nv(1))]);
            let b = kind == 4; o.extend(cfmt(3 | m | if b { 0x108 } else { 0 }, if b && self.fit != 0 { 256 } else { 0 }, if kind == 1 { vt } else { 4 }, &fmt, self.rot, if b { self.sc } else { 1.0 }, 1, &col, &sty, ht)); o.push((309, sv("FORMATTEDCELLCONTENT_END")));
        }
        o.extend([(309, sv("LINKEDTABLEDATACELL_END")), (1, sv("FORMATTEDTABLEDATACELL_BEGIN"))]);
        // ô trống: kiểu chữ, màu, cỡ chữ đặt ở định dạng của ô
        let q = if kind == 0 { m } else { 0 }; let bgm = self.bg.is_some() || self.nobg.is_some(); let mut g: Vec<(i32, Edge)> = Vec::new(); for i in [0usize, 2, 3, 1] { let e = self.e[i]; if e.lw.is_some() || e.col.is_some() || e.hide.is_some() { g.push((EG[i], e)); } }
        if q == 0 && !bgm && self.align.is_none() && g.is_empty() { o.extend([(300, sv("CELLTABLEFORMAT")), (1, sv("TABLEFORMAT_BEGIN")), (90, nv(1)), (170, nv(0)), (309, sv("TABLEFORMAT_END"))]); } else {
            let bg = if self.nobg == Some(1) { None } else { self.bg }; let c0 = Col(0.0, None); let w = q | if self.align.is_some() { 16 } else { 0 } | if bgm { 0x200 } else { 0 };
            o.extend(tfmt("CELLTABLEFORMAT", 1, w, 0, bg, &cfmt(0, 0, 512, "", if q != 0 { self.rot } else { 0.0 }, 1.0, self.align.unwrap_or(1), if q != 0 { &col } else { &c0 }, if q != 0 { &sty } else { "0" }, if q != 0 { ht } else { 0.18 }), None, &g));
        }
        o.extend([(309, sv("FORMATTEDTABLEDATACELL_END")), (1, sv("TABLECELL_BEGIN")), (90, nv(0)), (91, nv(0)), (309, sv("TABLECELL_END"))]);
    }
}
#[allow(clippy::too_many_arguments)]
pub(crate) fn cfmt(mask: i32, flag: i32, ty: i32, fmt: &str, rot: f64, sc: f64, al: i32, c: &Col, sty: &str, h: f64) -> P {
    let mut o = vec![(300, sv("CONTENTFORMAT")), (1, sv("CONTENTFORMAT_BEGIN")), (90, nv(mask)), (91, nv(flag)), (92, nv(ty)), (93, nv(0)), (300, sv(fmt)), (40, V::N(rot)), (140, V::N(sc)), (94, nv(al)), (62, V::N(c.0))];
    if let Some(t) = c.1 { o.push((420, V::N(t))); } o.extend([(340, sv(sty)), (144, V::N(h)), (309, sv("CONTENTFORMAT_END"))]); o
}
#[allow(clippy::too_many_arguments)]
pub(crate) fn tfmt(name: &str, kind: i32, mask: i32, flag: i32, bg: Option<Col>, cf: &P, mar: Option<[f64; 6]>, g: &[(i32, Edge)]) -> P {
    let mut o: P = Vec::new(); if !name.is_empty() { o.push((300, sv(name))); } o.extend([(1, sv("TABLEFORMAT_BEGIN")), (90, nv(kind)), (170, nv(1)), (91, nv(mask)), (92, nv(flag))]);
    let b = bg.unwrap_or(Col(257.0, None)); o.push((62, V::N(b.0))); if let Some(t) = b.1 { o.push((420, V::N(t))); } o.push((93, nv(1))); o.extend(cf.iter().cloned());
    match mar { Some(m) => { o.extend([(171, nv(1)), (301, sv("MARGIN")), (1, sv("CELLMARGIN_BEGIN"))]); for x in m { o.push((40, V::N(x))); } o.push((309, sv("CELLMARGIN_END"))); } None => o.push((171, nv(0))) }
    o.push((94, nv(g.len() as i32)));
    for (k, e) in g {
        let c = e.col.unwrap_or(Col(0.0, None)); o.extend([(95, nv(*k)), (302, sv("GRIDFORMAT")), (1, sv("GRIDFORMAT_BEGIN")), (90, nv((e.lw.is_some() as i32) << 1 | (e.col.is_some() as i32) << 3 | (e.hide.is_some() as i32) << 4)), (91, nv(1)), (62, V::N(c.0))]);
        if let Some(t) = c.1 { o.push((420, V::N(t))); } o.extend([(92, nv(e.lw.unwrap_or(-2))), (340, sv("0")), (93, nv(e.hide.unwrap_or(0))), (40, V::N(0.045)), (309, sv("GRIDFORMAT_END"))]);
    }
    o.push((309, sv("TABLEFORMAT_END"))); o
}

/* ---------- nội dung → Tab ---------- */
/// Định dạng đọc từ cặp mã: mask = phần có đặt riêng
#[derive(Clone, Debug)]
struct Fmt { mask: i32, flag: i32, cflag: i32, bg: Col, ty: i32, unit: i32, fmt: String, rot: f64, sc: f64, al: i32, c: Col, sty: String, h: f64, mar: Option<Vec<f64>>, g: Vec<(i32, Edge)> }
impl Default for Fmt { fn default() -> Fmt { Fmt { mask: 0, flag: 0, cflag: 0, bg: Col(257.0, None), ty: 512, unit: 0, fmt: String::new(), rot: 0.0, sc: 1.0, al: 1, c: Col(0.0, None), sty: "0".into(), h: 0.18, mar: None, g: vec![] } } }
/// Đọc lần lượt các cặp mã đã đúng cấu trúc (xem `tbl::content`)
struct C<'a> { p: &'a [(i32, V)], i: usize, raw: bool }
impl<'a> C<'a> {
    fn skip(&mut self) { while self.i < self.p.len() && ((matches!(self.p[self.i].0, 1 | 309) && { let s = vstr(&self.p[self.i].1); s.ends_with("_BEGIN") || s.ends_with("_END") }) || self.p[self.i].0 == 100) { self.i += 1; } }
    fn v(&mut self, c: i32) -> V { self.skip(); match self.p.get(self.i) { Some(x) if x.0 == c => { self.i += 1; x.1.clone() } _ => V::N(0.0) } }
    fn n(&mut self, c: i32) -> i32 { ti32(pf(&self.v(c))) }
    fn f(&mut self, c: i32) -> f64 { pf(&self.v(c)) }
    fn s(&mut self, c: i32) -> String { vstr(&self.v(c)) }
    fn peek(&mut self) -> i32 { self.skip(); self.p.get(self.i).map_or(-1, |x| x.0) }
    fn col(&mut self) -> Col { let a = self.f(62); let t = if self.peek() == 420 { Some(self.f(420)) } else { None }; Col(a, t) }
    fn value(&mut self) -> P { self.skip(); let a = self.i; while self.i < self.p.len() && self.p[self.i].0 != 304 { self.i += 1; } self.i = (self.i + 1).min(self.p.len()); self.p[a..self.i].to_vec() }
    fn map(&mut self) { self.s(301); let n = self.n(90); for _ in 0..n.max(0) { self.s(300); self.s(301); self.value(); } }
    fn cfmt(&mut self, f: &mut Fmt) { self.s(300); f.mask |= self.n(90); f.cflag = self.n(91); f.ty = self.n(92); f.unit = self.n(93); f.fmt = self.s(300); f.rot = self.f(40); f.sc = self.f(140); f.al = self.n(94); f.c = self.col(); f.sty = self.s(340); f.h = self.f(144); }
    fn tfmt(&mut self) -> Fmt {
        let mut f = Fmt::default(); if self.peek() == 300 { self.s(300); } self.n(90); if self.n(170) == 0 { return f; } f.mask = self.n(91); f.flag = self.n(92); f.bg = self.col(); self.n(93); self.cfmt(&mut f);
        if self.n(171) != 0 { self.s(301); f.mar = Some((0..6).map(|_| self.f(40)).collect()); }
        let raw = self.raw; for _ in 0..self.n(94).max(0) { let k = self.n(95); if k == 0 { continue; } self.s(302); let m = self.n(90); self.n(91); let c = self.col(); let l = self.n(92); self.s(340); let v = self.n(93); self.f(40); f.g.push((k, Edge { lw: (raw || m & 2 != 0).then_some(l), col: (raw || m & 8 != 0).then_some(c), hide: (raw || m & 16 != 0).then_some(v) })); } f
    }
}
pub(crate) fn from_content(p: &[(i32, V)], flag: i32, dir: [f64; 3], st: &Sty) -> Option<Tab> {
    let mut q = C { p, i: 0, raw: false }; let mut t = Tab { flag, dir, ..Default::default() }; q.s(1); q.s(300); let nc = q.n(90).max(0) as usize; if nc == 0 || nc > p.len() { return None; }
    let mut cf: Vec<Fmt> = Vec::new(); for _ in 0..nc { q.s(300); q.s(300); q.n(91); q.map(); cf.push(q.tfmt()); q.n(90); t.cols.push(q.f(40)); }
    let nr = q.n(91).max(0) as usize; if nr == 0 || nr > p.len() { return None; } let mut rf: Vec<(Fmt, i32)> = Vec::new(); let mut own: Vec<(Fmt, Option<Fmt>)> = Vec::new();
    for _ in 0..nr {
        q.s(301); if q.n(90) as usize != nc { return None; }
        for _ in 0..nc {
            let mut c = Cell::default(); q.s(300); q.n(90); q.s(300); q.n(91); q.map(); if q.n(92) != 0 { q.s(340); for c in [93, 94, 96] { q.n(c); } } let n = q.n(95).max(0); let mut f0: Option<Fmt> = None;
            for k in 0..n {
                q.s(302); let ty = q.n(90); let (mut bk, mut fl, mut va, mut at) = (String::new(), String::new(), P::new(), vec![]);
                match ty { 1 => { q.s(300); va = q.value(); } 2 => fl = q.s(340), 4 => bk = q.s(340), _ => {} }
                for _ in 0..q.n(91).max(0) { let h = q.s(330); let s = q.s(301); let i = q.n(92); at.push((i, h, s)); }
                let mut f = Fmt::default(); let has = q.n(170) != 0; if has { q.cfmt(&mut f); } if k > 0 { continue; } // dạng cũ chỉ chứa nội dung đầu của ô
                at.sort_by_key(|x| x.0); c.att = at.into_iter().map(|x| (x.1, x.2)).collect(); match ty { 1 => c.val = va, 2 => c.fld = fl, 4 => { c.ty = 2; c.blk = bk; c.sc = f.sc; c.fit = (f.cflag & 256 != 0) as i32; } _ => {} }
                c.rot = f.rot; c.fmt = f.mask & 3 != 0 && matches!(ty, 1 | 2 | 4); f0 = Some(f);
            }
            own.push((q.tfmt(), f0)); q.n(90); q.n(91); t.cells.push(c);
        }
        q.n(91); q.map(); let f = q.tfmt(); let s = q.n(90); t.rows.push(q.f(40)); rf.push((f, s));
    }
    for _ in 0..q.n(92).max(0) { q.s(360); } let tf = q.tfmt(); let mut g = Vec::new(); for _ in 0..q.n(90).max(0) { g.push([q.n(91), q.n(92), q.n(93), q.n(94)]); } t.style = q.s(340); if q.i != p.len() { return None; }
    if tf.mask & 0x10000 != 0 { t.up = Some((tf.flag & 0x10000 != 0) as i32); } if let Some(m) = &tf.mar { if tf.mask & 0x1400 != 0 { t.mh = Some(m[1]); } if tf.mask & 0x2800 != 0 { t.mv = Some(m[0]); } }
    if t.up.map_or(st.up, |x| x != 0) { t.flag &= !16; } else { t.flag |= 16; }
    if !rf.iter().any(|r| r.1 == 1) != st.title { t.title = Some(!st.title as i32); } if !rf.iter().any(|r| r.1 == 2) != st.head { t.head = Some(!st.head as i32); }
    let ix = |r: usize, c: usize| r * nc + c;
    for r in 0..nr { for c in 0..nc {
        let (f, f0) = &own[ix(r, c)]; let q = &mut t.cells[ix(r, c)]; let mut lv: Vec<&Fmt> = Vec::new(); if let Some(x) = f0 { lv.push(x); } lv.extend([f, &rf[r].0, &cf[c], &tf]); let at = |b: i32| lv.iter().find(|x| x.mask & b != 0);
        if let Some(x) = at(16) { q.align = Some(x.al); } if let Some(x) = at(0x20) { q.tc = Some(x.c); } if let Some(x) = at(0x40) { q.sty = Some(x.sty.clone()); } if let Some(x) = at(0x80) { q.ht = Some(x.h); }
        if let Some(x) = at(0x200) { if x.bg.0 == 257.0 { q.nobg = Some(1); q.bg = Some(Col(0.0, None)); } else { q.bg = Some(x.bg); q.nobg = Some(0); } }
        if let Some(x) = at(4) { q.rot = x.rot; }
        // viền: cạnh của chính ô, rồi của hàng, cột, bảng (cạnh ngoài hay cạnh trong)
        for e in 0..4 { let id = EG[e]; let gid = match e { 0 => if r == 0 { 1 } else { 2 }, 1 => if c + 1 == nc { 32 } else { 16 }, 2 => if r + 1 == nr { 4 } else { 2 }, _ => if c == 0 { 8 } else { 16 } };
            for (k, x) in [(id, f), (gid, &rf[r].0), (gid, &cf[c]), (gid, &tf)] { if let Some((_, g)) = x.g.iter().find(|y| y.0 == k) { let w = &mut q.e[e]; if w.lw.is_none() { w.lw = g.lw; } if w.col.is_none() { w.col = g.col; } if w.hide.is_none() { w.hide = g.hide; } } } }
    } }
    // cạnh chung ghi ở một trong hai ô: dạng cũ để ở ô bên phải (cạnh trái), ô bên dưới (cạnh trên)
    for r in 0..nr { for c in 0..nc {
        if c + 1 < nc { let a = std::mem::take(&mut t.cells[ix(r, c)].e[1]); merge(&mut t.cells[ix(r, c + 1)].e[3], a); } if r + 1 < nr { let a = std::mem::take(&mut t.cells[ix(r, c)].e[2]); merge(&mut t.cells[ix(r + 1, c)].e[0], a); }
    } }
    for c in t.cells.iter_mut() { for (i, e) in c.e.iter_mut().enumerate() { if *e != Edge::default() { c.over |= 1 << i; e.lw = e.lw.or(Some(-2)); e.col = e.col.or(Some(Col(0.0, None))); e.hide = e.hide.or(Some(0)); } } if c.val.is_empty() { c.val = c.value(); } }
    for [a, b, c, d] in g { if a < 0 || b < 0 || c < a || d < b || c as usize >= nr || d as usize >= nc { continue; } for r in a..=c { for k in b..=d { let q = &mut t.cells[ix(r as usize, k as usize)]; if r == a && k == b { q.w = d - b + 1; q.h = c - a + 1; } else { q.merged = 1; } } } }
    Some(t)
}
fn merge(a: &mut Edge, b: Edge) { a.lw = a.lw.or(b.lw); a.col = a.col.or(b.col); a.hide = a.hide.or(b.hide); }

/* ---------- kiểu bảng ---------- */
/// Kiểu từ 2010 (kiểu ô cả bảng + các kiểu ô) → dạng cũ và CELLSTYLEMAP
pub(crate) fn style_old(p: &[(i32, V)]) -> Option<(P, P)> {
    let n = p.iter().position(|x| x.0 == 300 && vstr(&x.1) == "Table")?; let mut q = C { p, i: 0, raw: true }; q.n(280); let d = q.s(3); let fl = q.n(70); q.n(71); q.v(330); let tf = q.tfmt();
    let mut m: P = vec![(100, sv("AcDbCellStyleMap"))]; m.push(p.get(n + 1)?.clone()); let mut all: Vec<(i32, Fmt)> = Vec::new(); let mut c = C { p, i: n + 1, raw: true };
    for _ in 0..c.n(90).max(0) { c.n(92); let a = c.i; c.s(300); let f = c.tfmt(); let id = c.n(90); c.n(91); c.s(300); c.skip(); m.extend_from_slice(&p[a..c.i]); all.push((id, f)); }
    let mar = tf.mar.clone().unwrap_or_else(|| vec![0.06; 6]); let mut o: P = vec![(3, sv(&d)), (70, nv((tf.flag & 0x10000 != 0) as i32)), (71, nv(fl)), (40, V::N(mar[1])), (41, V::N(mar[0])), (280, nv(0)), (281, nv(0))];
    for id in [3, 1, 2] {
        let f = all.iter().find(|x| x.0 == id).map(|x| x.1.clone()).unwrap_or_default(); let col = |o: &mut P, c: i32, k: &Col, t: i32| { o.push((c, V::N(k.0))); if let Some(x) = k.1 { o.push((t, V::N(x))); } };
        if !zero(&f.sty) { o.push((7, sv(&f.sty))); } o.extend([(140, V::N(f.h)), (170, nv(f.al))]); col(&mut o, 62, &f.c, 420); if f.bg.0 == 257.0 { o.extend([(63, nv(7)), (283, nv(0))]); } else { col(&mut o, 63, &f.bg, 421); o.push((283, nv(1))); } o.extend([(90, nv(f.ty)), (91, nv(f.unit)), (1, sv(&f.fmt))]);
        for i in 0..6 { let e = f.g.iter().find(|x| x.0 == 1 << i).map(|x| x.1).unwrap_or_default(); o.push((274 + i, nv(e.lw.unwrap_or(-2)))); o.push((284 + i, nv((e.hide.unwrap_or(0) == 0) as i32))); col(&mut o, 64 + i, &e.col.unwrap_or(Col(0.0, None)), 422 + i); }
    }
    Some((o, m))
}
/// Dạng cũ theo thứ tự DXF, đủ mọi mã. p: sau mã 100
pub(crate) fn style_norm(p: &[(i32, V)]) -> P {
    let i = p.iter().position(|x| x.0 == 3).unwrap_or(0); let p = &p[i..]; let cut: Vec<usize> = { let mut v: Vec<usize> = Vec::new(); let mut last = -1; for (k, x) in p.iter().enumerate() { if x.0 == 140 { v.push(if last == 7 { k - 1 } else { k }); } last = x.0; } v };
    let mut o: P = cut.first().map_or(p, |k| &p[..*k]).to_vec(); let d = |o: &mut P, q: &[(i32, V)], c: i32, v: V| o.push((c, q.iter().find(|x| x.0 == c).map_or(v, |x| x.1.clone())));
    for (k, a) in cut.iter().enumerate().take(3) {
        let q = &p[*a..*cut.get(k + 1).unwrap_or(&p.len())]; if q[0].0 == 7 && !zero(&vstr(&q[0].1)) { o.push(q[0].clone()); } let col = |o: &mut P, c: i32, v: f64, t: i32| { match q.iter().position(|x| x.0 == c) { Some(i) => { o.push(q[i].clone()); if let Some(x) = q.get(i + 1).filter(|x| (420..430).contains(&x.0)) { o.push((t, x.1.clone())); } } None => o.push((c, V::N(v))) } };
        d(&mut o, q, 140, V::N(0.18)); d(&mut o, q, 170, nv(2)); col(&mut o, 62, 0.0, 420); col(&mut o, 63, 7.0, 421); d(&mut o, q, 283, nv(0)); d(&mut o, q, 90, nv(512)); d(&mut o, q, 91, nv(0)); d(&mut o, q, 1, sv(""));
        for i in 0..6 { d(&mut o, q, 274 + i, nv(-2)); d(&mut o, q, 284 + i, nv(1)); col(&mut o, 64 + i, 0.0, 422 + i); }
    }
    o
}
/// Dạng cũ (theo `style_norm`) → bit của DWG; đời từ 2010 ghép với CELLSTYLEMAP `m` (không có thì tạo ba kiểu ô mặc định)
pub(crate) fn style_bits(p: &[(i32, V)], m: Option<&[(i32, V)]>, ver: u32, d: &mut BW, h: &mut BW) -> bool {
    let p = style_norm(p); let g = |c: i32, v: f64| p.iter().find(|x| x.0 == c).map_or(v, |x| pf(&x.1)); let at: Vec<usize> = (0..p.len()).filter(|&i| p[i].0 == 140).map(|i| if i > 0 && p[i - 1].0 == 7 { i - 1 } else { i }).collect(); if at.len() != 3 { return false; }
    let desc = p.iter().find(|x| x.0 == 3).map(|x| vstr(&x.1)).unwrap_or_default(); let seg = |k: usize| &p[at[k]..*at.get(k + 1).unwrap_or(&p.len())];
    let mut o: P = vec![(100, sv("AcDbTableStyle"))];
    if ver < 24 {
        for c in [3, 70, 71, 40, 41, 280, 281] { o.push((c, if c == 3 { sv(&desc) } else { V::N(g(c, 0.0)) })); }
        for k in 0..3 { let q = seg(k); let i = q.iter().position(|x| x.0 == 283).unwrap_or(0) + 1; if q[0].0 != 7 { o.push((7, sv("0"))); } o.extend_from_slice(&q[..i]); o.extend_from_slice(&q[i + 3..]); if ver >= 21 { o.extend_from_slice(&q[i..i + 3]); } }
    } else {
        let (mh, mv, up) = (g(40, 0.06), g(41, 0.06), g(70, 0.0) != 0.0); let mar = Some([mv, mh, mv, mh, 0.18, 0.18]); let c0 = Col(0.0, None); let fl = if up { 0x10000 } else { 0 };
        o.extend([(280, nv(0)), (3, sv(&desc)), (70, V::N(g(71, 0.0))), (71, nv(101)), (330, sv("0"))]); o.extend(tfmt("", 5, 0, fl, None, &cfmt(0, 0, 512, "", 0.0, 1.0, 1, &c0, "0", 0.18), mar, &[])); o.extend([(90, nv(4)), (91, nv(2)), (300, sv("Table"))]);
        match m {
            Some(m) => { let n = ti32(m.get(1).map_or(0.0, |x| pf(&x.1))); o.push((90, nv(n))); let mut c = C { p: m, i: 2, raw: true }; for _ in 0..n { c.skip(); let a = c.i; c.s(300); c.tfmt(); let id = c.n(90); c.n(91); c.s(300); c.skip(); o.push((92, nv(id))); o.extend_from_slice(&m[a..c.i]); } }
            None => { o.push((90, nv(3))); for (id, k, name) in [(1, 1, "_TITLE"), (2, 2, "_HEADER"), (3, 0, "_DATA")] { let q = seg(k); let f = |c: i32| q.iter().find(|x| x.0 == c).map_or(0.0, |x| pf(&x.1)); let s = |c: i32| q.iter().find(|x| x.0 == c).map(|x| vstr(&x.1)).unwrap_or_default();
                let col = |c: i32| { let i = q.iter().position(|x| x.0 == c).unwrap_or(0); Col(pf(&q[i].1), q.get(i + 1).filter(|x| (420..430).contains(&x.0)).map(|x| pf(&x.1))) };
                let e: Vec<(i32, Edge)> = (0..6).map(|i| (1 << i, Edge { lw: Some(ti32(f(274 + i))), hide: Some((f(284 + i) == 0.0) as i32), col: Some(col(64 + i)) })).collect(); let sy = if q[0].0 == 7 { s(7) } else { "0".into() };
                let mut t = tfmt("", 5, 0, if id == 1 { 0x8000 } else { 0 }, (f(283) != 0.0).then(|| col(63)), &cfmt(0, 0, ti32(f(90)), &s(1), 0.0, 1.0, ti32(f(170)), &col(62), &sy, f(140)), mar, &e); let mut on = false; for x in t.iter_mut() { if x.0 == 302 { on = true; } if on && x.0 == 90 { x.1 = nv(0); } }
                o.extend([(92, nv(id)), (300, sv("CELLSTYLE"))]); o.extend(t); o.extend([(1, sv("CELLSTYLE_BEGIN")), (90, nv(id)), (91, nv(if id == 3 { 2 } else { 1 })), (300, sv(name)), (309, sv("CELLSTYLE_END"))]); } }
        }
    }
    encode("TABLESTYLE", &o, ver, d, h)
}

/// Cặp mã của DXF 2018 (từ mã 100 của lớp, trả về không kèm mã đó) → DXF đời `ver` < 24
pub(crate) fn old_dxf(ty: &str, p: &[(i32, V)], ver: u32) -> P {
    let mut o: P = Vec::with_capacity(p.len());
    match ty {
        "FIELD" | "TABLECONTENT" | "DATALINK" if ver < 21 => if let Some(q) = crate::tbl::lean(ty, &join(p)) { return q[1..].to_vec(); },
        "TABLESTYLE" => { let mut on = false; let mut last = 0; for x in &p[1..] { if x.0 == 3 { on = true; } if (!on && x.0 == 280) || (ver < 21 && ((matches!(x.0, 90 | 91)) || (x.0 == 1 && last == 91))) { last = x.0; continue; } last = x.0; o.push(x.clone()); } return o; }
        "ACAD_TABLE" => {
            let q = join(&p[1..]); let q = if q.first().is_some_and(|x| x.0 == 280) { &q[1..] } else { &q[..] }; if ver >= 21 { return if p.get(1).is_some_and(|x| x.0 == 280) { p[2..].to_vec() } else { p[1..].to_vec() }; }
            let at: Vec<usize> = (0..q.len()).filter(|&i| q[i].0 == 171).collect(); o.extend_from_slice(&q[..at.first().copied().unwrap_or(q.len())]);
            for (k, &i) in at.iter().enumerate() {
                let s = &q[i..*at.get(k + 1).unwrap_or(&q.len())]; let c = old_cell(s);
                for x in s { match x.0 { 92 | 301 => break, 91 => o.push((177, nv(ti32(pf(&x.1)) & !0x40000))), 145 => { o.push(x.clone()); if c.ty == 1 && zero(&c.fld) { let t = Tab::text(&c); if !t.is_empty() { o.push((1, sv(&t))); } } } _ => o.push(x.clone()) } }
            }
            return o;
        }
        _ => {}
    }
    p[1..].to_vec()
}

/* ---------- kết quả đọc → JSON cho JS ---------- */
/// Một đối tượng đọc được; `names`: các mục của từ điển
pub(crate) struct Ob { pub ty: String, pub h: u64, pub owner: u64, pub g: P, pub names: Vec<(String, u64)>, pub xd: P }
/// Bảng trên bản vẽ: cặp mã của phần AcDbTable; `new`: dạng nội dung (DWG từ 2010)
pub(crate) struct Tb { pub h: u64, pub g: P, pub new: bool }
pub(crate) fn js(s: &str, o: &mut String) { o.push('"'); for c in s.chars() { match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), c if (c as u32) < 32 || c == '\u{2028}' || c == '\u{2029}' => o.push_str(&format!("\\u{:04x}", c as u32)), c => o.push(c) } } o.push('"'); }
pub(crate) fn jp(p: &[(i32, V)], o: &mut String) { o.push('['); for (i, (c, v)) in p.iter().enumerate() { if i > 0 { o.push(','); } o.push_str(&c.to_string()); o.push(','); match v { V::N(x) => o.push_str(&if x.is_finite() { js_str(*x) } else { "0".into() }), V::S(s) => js(s, o) } } o.push(']'); }
type Sym<'a> = &'a dyn Fn(char, u64) -> Option<String>;
/// MARK + loại + số → "s:Tên"…; không còn đích: "0"
fn name(s: &str, sym: Sym) -> String {
    let mut c = s.chars(); c.next(); let k = c.next().unwrap_or('e'); let n = u64::from_str_radix(c.as_str(), 16).unwrap_or(0); if n == 0 { return "0".into(); }
    match k { 'e' | 'f' => format!("{}:{:X}", k, n), _ => sym(k, n).map_or("0".into(), |t| format!("{}:{}", k, t)) }
}
fn names(p: &mut P, sym: Sym) { for x in p.iter_mut() { if let V::S(s) = &x.1 { if s.starts_with(MARK) { let t = name(s, sym); x.1 = V::S(t); } } } }

pub(crate) fn finish(obs: Vec<Ob>, tabs: Vec<Tb>, sym: Sym) -> String {
    use std::collections::{HashMap, HashSet}; let ix: HashMap<u64, usize> = obs.iter().enumerate().map(|(i, o)| (o.h, i)).collect();
    // kiểu bảng: tên ở từ điển ACAD_TABLESTYLE
    let mut tn: HashMap<u64, String> = HashMap::new(); for o in &obs { for (n, h) in &o.names { if ix.get(h).is_some_and(|i| obs[*i].ty == "TABLESTYLE") { tn.entry(*h).or_insert_with(|| n.clone()); } } }
    let mut dn: HashMap<u64, String> = HashMap::new(); for o in &obs { for (n, h) in &o.names { if ix.get(h).is_some_and(|i| obs[*i].ty == "DATALINK") { dn.entry(*h).or_insert_with(|| n.clone()); } } } // liên kết dữ liệu: tên ở từ điển ACAD_DATALINK
    let sym2 = |k: char, h: u64| if k == 'd' { dn.get(&h).cloned() } else if k == 't' { tn.get(&h).cloned() } else { sym(k, h) };
    let mut styles: Vec<(String, P, Option<P>)> = Vec::new(); let mut stm: HashMap<u64, Sty> = HashMap::new();
    for o in obs.iter().filter(|o| o.ty == "TABLESTYLE") {
        let Some(n) = tn.get(&o.h) else { continue }; let (mut a, mut m) = match style_old(&o.g) { Some((a, m)) => (a, Some(m)), None => (style_norm(&o.g), None) };
        if a.iter().filter(|x| x.0 == 140).count() != 3 { continue; } let g = |c: i32| a.iter().find(|x| x.0 == c).is_some_and(|x| pf(&x.1) != 0.0); stm.insert(o.h, Sty { up: g(70), title: g(280), head: g(281) });
        if m.is_none() { m = obs.iter().find(|q| q.ty == "CELLSTYLEMAP" && ix.get(&q.owner).is_some_and(|d| obs[*d].owner == o.h)).map(|q| q.g.clone()); }
        for x in a.iter_mut() { if x.0 == 7 { if let V::S(s) = &x.1 { if !s.starts_with(MARK) { x.1 = V::S(format!("s:{}", s.trim())); } } } } names(&mut a, &sym2); if let Some(m) = &mut m { names(m, &sym2); } styles.push((n.clone(), a, m));
    }
    // cây trường
    fn tree(h: u64, obs: &[Ob], ix: &HashMap<u64, usize>, sym: Sym, dep: u32, seen: &mut HashSet<u64>, o: &mut String) -> bool {
        let Some(&i) = ix.get(&h) else { return false }; if obs[i].ty != "FIELD" || dep > 30 || obs[i].g.is_empty() || !seen.insert(h) { return false; }
        let mut g: P = Vec::new(); let mut kids = Vec::new(); for (c, v) in &obs[i].g { if *c == 360 { kids.push(u64::from_str_radix(vstr(v).get(2..).unwrap_or(""), 16).unwrap_or(0)); } else if *c != 4 { g.push((*c, v.clone())); } }
        names(&mut g, sym); o.push_str("{\"g\":"); jp(&g, o); if !kids.is_empty() { o.push_str(",\"k\":["); for (j, k) in kids.iter().enumerate() { if j > 0 { o.push(','); } if !tree(*k, obs, ix, sym, dep + 1, seen, o) { return false; } } o.push(']'); }
        if !obs[i].xd.is_empty() { o.push_str(",\"x\":"); jp(&obs[i].xd, o); } o.push('}'); true
    }
    let mut out = String::from("{\"f\":{"); let mut first = true;
    for o in obs.iter().filter(|o| o.ty == "FIELD") { // trường gốc: từ điển TEXT → ACAD_FIELD → từ điển mở rộng → đối tượng
        let Some(d1) = ix.get(&o.owner).map(|i| &obs[*i]).filter(|d| d.ty == "DICTIONARY" && d.names.iter().any(|n| n.1 == o.h && n.0.eq_ignore_ascii_case("TEXT"))) else { continue }; let Some(d2) = ix.get(&d1.owner).map(|i| &obs[*i]).filter(|d| d.ty == "DICTIONARY") else { continue }; if d2.owner == 0 { continue; }
        let mut s = String::new(); if tree(o.h, &obs, &ix, &sym2, 0, &mut HashSet::new(), &mut s) { if !first { out.push(','); } first = false; out.push_str(&format!("\"{}\":{}", sym('i', d2.owner).unwrap_or_else(|| format!("{:X}", d2.owner)), s)); }
    }
    out.push_str("},\"t\":{"); first = true;
    for t in &tabs {
        let hs = |g: &P| g.iter().find(|x| x.0 == 342).map_or(0, |x| { let s = vstr(&x.1); u64::from_str_radix(s.strip_prefix(MARK).map_or(s.trim(), |s| &s[1..]), 16).unwrap_or(0) });
        let (tab, mut c) = if t.new {
            let Some(a) = t.g.iter().position(|x| x.0 == 100 && vstr(&x.1) == "AcDbLinkedData") else { continue }; let Some(z) = t.g.iter().position(|x| x.0 == -4) else { continue }; let c: P = t.g[a..z].to_vec(); let v = |k: i32| t.g[z..].iter().find(|x| x.0 == k).map_or(0.0, |x| pf(&x.1));
            let sh = c.last().map_or(0, |x| u64::from_str_radix(vstr(&x.1).get(2..).unwrap_or(""), 16).unwrap_or(0)); (from_content(&c, v(-4) as i32, [v(11), v(21), v(31)], &stm.get(&sh).copied().unwrap_or_default()), Some(c))
        } else {
            let c = obs.iter().find(|q| q.ty == "TABLECONTENT" && !q.g.is_empty() && ix.get(&q.owner).and_then(|x| ix.get(&obs[*x].owner)).is_some_and(|d| obs[*d].owner == t.h)).map(|q| q.g.clone());
            let mut g = t.g.clone(); for x in g.iter_mut() { let k = match x.0 { 342 => 't', 340 => 'b', 344 => 'f', 331 => 'a', 7 => 's', _ => continue }; if let V::S(s) = &x.1 { if !s.starts_with(MARK) { x.1 = V::S(if k == 's' { format!("s:{}", s.trim()) } else { format!("{}{}{}", MARK, k, s.trim()) }); } } }
            (from_old(&g, &stm.get(&hs(&t.g)).copied().unwrap_or_default()), c)
        };
        let Some(mut tab) = tab else { continue }; let mut o = tab.old(); let mut fs: Vec<u64> = Vec::new(); tab.style = if tab.style.starts_with(MARK) { name(&tab.style, &sym2) } else { tab.style.clone() };
        for (_, v) in o.iter().chain(c.iter().flatten()) { if let V::S(s) = v { if s.starts_with(MARK) && s[1..].starts_with('f') { let h = u64::from_str_radix(&s[2..], 16).unwrap_or(0); if h != 0 && !fs.contains(&h) { fs.push(h); } } } }
        names(&mut o, &sym2); if let Some(c) = &mut c { names(c, &sym2); }
        if !first { out.push(','); } first = false; out.push_str(&format!("\"{:X}\":{{\"s\":", t.h)); js(&tab.style, &mut out); out.push_str(&format!(",\"a\":{},\"o\":", js_str(tab.dir[1].atan2(tab.dir[0])))); jp(&o, &mut out); if let Some(c) = &c { out.push_str(",\"c\":"); jp(c, &mut out); }
        if !fs.is_empty() { let mut b = String::new(); for h in &fs { let mut s = String::new(); if tree(*h, &obs, &ix, &sym2, 0, &mut HashSet::new(), &mut s) { if !b.is_empty() { b.push(','); } b.push_str(&format!("\"{:X}\":{}", h, s)); } } out.push_str(",\"f\":{"); out.push_str(&b); out.push('}'); }
        out.push('}');
    }
    out.push_str("},\"s\":["); for (i, (n, a, m)) in styles.iter().enumerate() { if i > 0 { out.push(','); } out.push_str("{\"n\":"); js(n, &mut out); out.push_str(",\"o\":"); jp(a, &mut out); if let Some(m) = m { out.push_str(",\"m\":"); jp(m, &mut out); } out.push('}'); }
    out.push_str("],\"l\":["); let mut first = true;
    for o in obs.iter().filter(|o| o.ty == "DATALINK" && !o.g.is_empty()) { let Some(n) = dn.get(&o.h) else { continue }; let mut g = o.g.clone(); names(&mut g, &sym2); if !first { out.push(','); } first = false; out.push_str("{\"n\":"); js(n, &mut out); out.push_str(",\"o\":"); jp(&g, &mut out); out.push('}'); }
    out.push_str("]}"); out
}
