//! Sửa bảng ACAD_TABLE: bảng mới, chữ của ô, thêm, xoá hàng cột, gộp ô, cỡ hàng cột, căn lề; dàn bảng (ô, nét kẻ, nền) theo kiểu bảng.
//! Sửa cùng lúc dạng cũ (`Tab`) và dạng nội dung (giữ nguyên phần của các ô không đụng tới: liên kết Excel, dữ liệu riêng, định dạng).
//! Cách dàn đo trên bảng do AutoCAD 2026 dựng lại: cao hàng = cao chữ + 2 lề, nét cùng kiểu nối liền vẽ thành một đường.
use crate::dwgw::{pf, ti32, vstr, V};
use crate::tbs::{blend, cell_grids, is, set_cell_edge, set_cell_grids};
use crate::tbc::{from_old, jp, nv, sv, Cell, Col, Edge, Sty, Tab, P};

/* ---------- dạng nội dung cắt thành cột, hàng, ô ---------- */
struct Row { pre: P, cells: Vec<P>, post: P }
struct Seg { head: P, cols: Vec<P>, rows: Vec<Row>, tail: P }
impl Seg {
    fn cut(c: &[(i32, V)]) -> Option<Seg> {
        let upto = |i: usize, s: &str| c[i..].iter().position(|x| is(x, 309, s)).map(|k| i + k + 1);
        let mut i = c.iter().position(|x| is(x, 300, "COLUMN"))?; let head = c[..i].to_vec(); let mut cols = Vec::new(); while c.get(i).is_some_and(|x| is(x, 300, "COLUMN")) { let k = upto(i, "TABLECOLUMN_END")?; cols.push(c[i..k].to_vec()); i = k; }
        i += 1; let mut rows = Vec::new();
        while c.get(i).is_some_and(|x| is(x, 301, "ROW")) {
            let pre = c.get(i..i + 3)?.to_vec(); i += 3; let mut cells = Vec::new(); while c.get(i).is_some_and(|x| is(x, 300, "CELL")) { let k = upto(i, "TABLECELL_END")?; cells.push(c[i..k].to_vec()); i = k; }
            if cells.len() != cols.len() { return None; } let k = upto(i, "TABLEROW_END")?; rows.push(Row { pre, cells, post: c[i..k].to_vec() }); i = k;
        }
        if head.last()?.0 != 90 || rows.is_empty() { return None; } Some(Seg { head, cols, rows, tail: c[i..].to_vec() })
    }
    /// Ghép lại, cập nhật số hàng, cột, cỡ, loại hàng và vùng gộp theo `t`
    fn join(mut self, t: &Tab, st: &Sty) -> P {
        let (nc, nr) = (t.cols.len(), t.rows.len()); let k = self.head.len() - 1; self.head[k].1 = nv(nc as i32); let mut o = self.head;
        for (q, w) in self.cols.iter_mut().zip(&t.cols) { if let Some(x) = q.iter_mut().rev().find(|x| x.0 == 40) { x.1 = V::N(*w); } o.append(q); } o.push((91, nv(nr as i32)));
        for (r, q) in self.rows.iter_mut().enumerate() {
            q.pre[2].1 = nv(nc as i32); o.append(&mut q.pre); for c in q.cells.iter_mut() { o.append(c); } let n = q.post.len();
            if n > 3 && q.post[n - 2].0 == 40 { q.post[n - 2].1 = V::N(t.rows[r]); q.post[n - 3].1 = nv(t.kind(r, st) as i32 + 1); } o.append(&mut q.post);
        }
        let z = self.tail.iter().position(|x| is(x, 100, "AcDbTableContent")).unwrap_or(self.tail.len()); let mut a = z; while a >= 4 && self.tail[a - 1].0 == 94 && self.tail[a - 4].0 == 91 { a -= 4; } a = a.saturating_sub(1);
        o.extend_from_slice(&self.tail[..a]); let g = regions(t); o.push((90, nv(g.len() as i32))); for q in &g { for (i, x) in q.iter().enumerate() { o.push((91 + i as i32, nv(*x as i32))); } } o.extend_from_slice(&self.tail[z..]); o
    }
}
impl Seg {
    /// Cạnh chung của hai ô ghi ở ô bên phải (cạnh trái), ô bên dưới (cạnh trên), cùng quy ước với `Tab`
    fn canon(&mut self) {
        let (nr, nc) = (self.rows.len(), self.cols.len());
        for r in 0..nr { for c in 0..nc { for (k, to, on) in [(32, 8, c + 1 < nc), (4, 1, r + 1 < nr)] { if !on { continue; }
            let mut g = cell_grids(&self.rows[r].cells[c]); let Some(i) = g.iter().position(|x| x.0 == k) else { continue }; let mut q = g.remove(i).1; set_cell_grids(&mut self.rows[r].cells[c], g);
            let t = if k == 32 { &mut self.rows[r].cells[c + 1] } else { &mut self.rows[r + 1].cells[c] }; let mut h = cell_grids(t); match h.iter_mut().find(|x| x.0 == to) { Some(x) => blend(&mut x.1, &q), None => { q[0].1 = nv(to); h.push((to, q)); } } set_cell_grids(t, h);
        } } }
    }
}
/// Vị trí mã 95 (số nội dung của ô) và chỗ hết phần nội dung
fn body(c: &P) -> Option<(usize, usize)> { Some((c.iter().position(|x| x.0 == 95)?, c.iter().position(|x| is(x, 309, "LINKEDTABLEDATACELL_END"))?)) }
/// Thay nội dung của ô; all: thay cả định dạng. Giữ phần đầu (dữ liệu riêng, liên kết)
fn put(old: &P, q: &Cell, all: bool) -> P {
    let mut n: P = Vec::new(); q.content(&mut n); let (Some((a, b)), Some((x, y))) = (body(old), body(&n)) else { return n }; let mut o = old[..a].to_vec();
    if all { o.extend_from_slice(&n[x..]); return o; }
    // giữ định dạng chữ đang có của ô
    let fm = |p: &[(i32, V)]| -> Option<(usize, usize)> { let i = p.iter().position(|x| is(x, 1, "FORMATTEDCELLCONTENT_BEGIN"))?; Some((i, i + p[i..].iter().position(|x| is(x, 309, "FORMATTEDCELLCONTENT_END"))? + 1)) };
    match (fm(&old[a..b]), fm(&n[x..y])) { (Some((i, j)), Some((u, v))) => { o.extend_from_slice(&n[x..x + u]); o.extend_from_slice(&old[a + i..a + j]); o.extend_from_slice(&n[x + v..y]); } _ => o.extend_from_slice(&n[x..y]) }
    o.extend_from_slice(&old[b..]); o
}

/* ---------- vùng gộp ---------- */
type Rg = [usize; 4];
fn regions(t: &Tab) -> Vec<Rg> { let nc = t.cols.len(); let mut g = Vec::new(); for r in 0..t.rows.len() { for c in 0..nc { let q = &t.cells[r * nc + c]; if q.merged == 0 && (q.w > 1 || q.h > 1) { g.push([r, c, (r + q.h as usize - 1).min(t.rows.len() - 1), (c + q.w as usize - 1).min(nc - 1)]); } } } g }
fn set_regions(t: &mut Tab, g: &[Rg]) {
    let nc = t.cols.len(); for q in t.cells.iter_mut() { q.merged = 0; q.w = 1; q.h = 1; }
    for &[a, b, c, d] in g { if a == c && b == d { continue; } for r in a..=c { for k in b..=d { let q = &mut t.cells[r * nc + k]; if (r, k) == (a, b) { q.w = (d - b + 1) as i32; q.h = (c - a + 1) as i32; } else { q.merged = 1; } } } }
}
fn clear(q: &mut Cell) { q.ty = 1; q.fld = "0".into(); q.blk = "0".into(); q.att.clear(); q.txt = None; q.val = P::new(); q.rot = 0.0; }
pub(crate) fn zero(h: &str) -> bool { h.is_empty() || h == "0" }

/* ---------- kiểu bảng ---------- */
struct Kind { sty: String, ht: f64, al: i32, c: Col, bg: Option<Col>, e: [(i32, bool, Col); 6] }
struct Style { k: Vec<Kind>, mh: f64, mv: f64, s: Sty }
fn style(p: &[(i32, V)]) -> Style {
    let g = |c: i32, d: f64| p.iter().find(|x| x.0 == c).map_or(d, |x| pf(&x.1)); let at: Vec<usize> = (0..p.len()).filter(|&i| p[i].0 == 140).map(|i| if i > 0 && p[i - 1].0 == 7 { i - 1 } else { i }).collect();
    let one = |i: usize| -> Kind {
        let q: &[(i32, V)] = match at.get(i) { Some(a) => &p[*a..*at.get(i + 1).unwrap_or(&p.len())], None => &[] }; let n = |c: i32, d: f64| q.iter().find(|x| x.0 == c).map_or(d, |x| pf(&x.1));
        let col = |c: i32, d: f64| match q.iter().position(|x| x.0 == c) { Some(i) => Col(pf(&q[i].1), q.get(i + 1).filter(|x| (420..430).contains(&x.0)).map(|x| pf(&x.1))), None => Col(d, None) };
        Kind { sty: q.iter().find(|x| x.0 == 7).map_or("0".into(), |x| vstr(&x.1)), ht: n(140, if i == 1 { 0.25 } else { 0.18 }), al: n(170, if i == 0 { 2.0 } else { 5.0 }) as i32, c: col(62, 0.0), bg: (n(283, 0.0) != 0.0).then(|| col(63, 7.0)), e: std::array::from_fn(|k| { let k = k as i32; (n(274 + k, -2.0) as i32, n(284 + k, 1.0) != 0.0, col(64 + k, 0.0)) }) }
    };
    Style { k: vec![one(1), one(2), one(0)], mh: g(40, 0.06), mv: g(41, 0.06), s: Sty { up: g(70, 0.0) != 0.0, title: g(280, 0.0) != 0.0, head: g(281, 0.0) != 0.0 } }
}

/* ---------- dàn bảng ---------- */
/// Một cạnh đã định: nét đậm, màu
type Ln = Option<(i32, Col)>;
struct Lay<'a> { t: &'a Tab, s: &'a Style, kd: Vec<usize> }
impl Lay<'_> {
    /// Cạnh e của ô (r, c): phần đặt riêng, phần theo kiểu bảng
    fn edge(&self, r: usize, c: usize, e: usize) -> (&Edge, &(i32, bool, Col)) {
        let k = self.kd[r]; let same = |r: Option<usize>| r.and_then(|r| self.kd.get(r)).is_some_and(|x| *x == k);
        let g = match e { 0 => if same(r.checked_sub(1)) { 1 } else { 0 }, 2 => if same(Some(r + 1)) { 1 } else { 2 }, 3 => if c == 0 { 3 } else { 4 }, _ => if c + 1 == self.t.cols.len() { 5 } else { 4 } };
        (&self.t.cells[r * self.t.cols.len() + c].e[e], &self.s.k[k].e[g])
    }
    /// Cạnh chung của hai ô: đặt riêng ở ô dưới (phải), rồi ô trên (trái), rồi kiểu bảng
    /// Nét đậm, màu, ẩn đang áp dụng, kể cả khi cạnh bị ẩn
    fn eff(&self, a: Option<(&Edge, &(i32, bool, Col))>, b: Option<(&Edge, &(i32, bool, Col))>) -> Edge {
        let st = Self::both(a, b).unwrap_or((-2, true, Col(0.0, None))); let o = |e: fn(&Edge) -> Option<i32>| b.and_then(|x| e(x.0)).or_else(|| a.and_then(|x| e(x.0)));
        Edge { lw: Some(o(|e| e.lw).unwrap_or(st.0)), hide: Some(o(|e| e.hide).unwrap_or(!st.1 as i32)), col: Some(b.and_then(|x| x.0.col).or_else(|| a.and_then(|x| x.0.col)).unwrap_or(st.2)) }
    }
    /// Nét của hai kiểu ô gặp nhau (đo ở AutoCAD 2026): từng thuộc tính lấy ở ô dưới (phải), còn mặc định thì lấy ở ô trên (trái); ô dưới ẩn mà ô trên có nét riêng thì vẫn hiện
    fn both(a: Option<(&Edge, &(i32, bool, Col))>, b: Option<(&Edge, &(i32, bool, Col))>) -> Option<(i32, bool, Col)> {
        let (a, b) = match (a.map(|x| *x.1), b.map(|x| *x.1)) { (Some(a), Some(b)) => (a, b), (a, b) => return b.or(a) }; let d0 = Col(0.0, None); let own = a.1 && (a.0 != -2 || a.2 != d0);
        if !b.1 { return Some(if own { a } else { b }); } if !a.1 { return Some(b); } Some((if b.0 != -2 { b.0 } else { a.0 }, true, if b.2 != d0 { b.2 } else { a.2 }))
    }
    fn join(&self, a: Option<(&Edge, &(i32, bool, Col))>, b: Option<(&Edge, &(i32, bool, Col))>) -> Ln {
        let own = |f: &dyn Fn(&Edge) -> Option<i32>| b.and_then(|x| f(x.0)).or_else(|| a.and_then(|x| f(x.0))); let hide = own(&|e| e.hide); let st = Self::both(a, b)?;
        if hide.map_or(!st.1, |h| h != 0) { return None; } let col = b.and_then(|x| x.0.col).or_else(|| a.and_then(|x| x.0.col)).unwrap_or(st.2); Some((own(&|e| e.lw).unwrap_or(st.0), col))
    }
}
fn num(x: f64) -> String { crate::dwgw::js_str(if x == 0.0 { 0.0 } else { x }) }
fn jcol(c: &Col) -> String { match c.1 { Some(t) => format!("[{},{}]", num(c.0), num(t)), None => num(c.0) } }
/// need: [hàng, số hàng, chiều cao cần]; tight: hàng đang vừa khít chữ cũ (co lại được)
fn lay(t: &mut Tab, s: &Style, need: &[f64], tight: &[usize]) -> String {
    let (nr, nc) = (t.rows.len(), t.cols.len()); let up = t.up.map_or(s.s.up, |x| x != 0); let (mh, mv) = (t.mh.unwrap_or(s.mh), t.mv.unwrap_or(s.mv)); let kd: Vec<usize> = (0..nr).map(|r| t.kind(r, &s.s)).collect();
    let bd: Vec<String> = { let l = Lay { t, s, kd: kd.clone() }; let f = |e: Edge| if e.hide == Some(1) { "0".into() } else { format!("[{},{}]", e.lw.unwrap_or(-2), jcol(&e.col.unwrap_or(Col(0.0, None)))) }; // viền của từng ô: trên, phải, dưới, trái
        (0..nr * nc).map(|i| { let (r, c) = (i / nc, i % nc); let q = &t.cells[i]; if q.merged != 0 { return String::new(); } let (r1, c1) = ((r + q.h as usize).min(nr) - 1, (c + q.w as usize).min(nc) - 1); let (h, v) = (|i: usize| f(l.eff(i.checked_sub(1).map(|r| l.edge(r, c, 2)), (i < nr).then(|| l.edge(i, c, 0)))), |j: usize| f(l.eff(j.checked_sub(1).map(|c| l.edge(r, c, 1)), (j < nc).then(|| l.edge(r, j, 3)))));
            format!("[{},{},{},{}]", h(r), v(c1 + 1), h(r1 + 1), v(c)) }).collect() };
    if !need.is_empty() {
        let mut m = vec![0.0f64; nr]; for q in need.chunks_exact(3).filter(|q| q[1] == 1.0) { let r = q[0] as usize; if r < nr { m[r] = m[r].max(q[2]); } }
        for r in 0..nr { let lo = s.k[kd[r]].ht * 4.0 / 3.0 + 2.0 * mv; if tight.contains(&r) { t.rows[r] = m[r].max(lo.min(t.rows[r])); } else if m[r] > t.rows[r] * (1.0 + 1e-9) { t.rows[r] = m[r]; } }
        for q in need.chunks_exact(3).filter(|q| q[1] > 1.0) { let (a, b) = (q[0] as usize, (q[0] + q[1]) as usize); if b <= nr { let h: f64 = t.rows[a..b].iter().sum(); if q[2] > h * (1.0 + 1e-9) { t.rows[b - 1] += q[2] - h; } } }
    }
    let mut xs = vec![0.0]; for w in &t.cols { xs.push(xs[xs.len() - 1] + w); } let mut ys = vec![0.0]; for h in &t.rows { ys.push(ys[ys.len() - 1] + if up { *h } else { -*h }); }
    let mut o = String::from("\"cells\":["); let mut first = true; let mut fills = String::new();
    for r in 0..nr { for c in 0..nc {
        let q = &t.cells[r * nc + c]; if q.merged != 0 { continue; } let (r1, c1) = ((r + q.h as usize).min(nr), (c + q.w as usize).min(nc)); let k = &s.k[kd[r]]; let (x0, x1) = (xs[c], xs[c1]); let (y0, y1) = (ys[r].max(ys[r1]), ys[r].min(ys[r1]));
        if !first { o.push(','); } first = false;
        o.push_str(&format!("{{\"r\":{},\"c\":{},\"h\":{},\"w\":{},\"x\":[{},{}],\"y\":[{},{}],\"al\":{},\"ht\":{},\"tc\":{},\"rot\":{}", r, c, q.h, q.w, num(x0), num(x1), num(y0), num(y1), q.align.unwrap_or(k.al), num(q.ht.unwrap_or(k.ht)), jcol(&q.tc.unwrap_or(k.c)), num(q.rot)));
        o.push_str(",\"bd\":"); o.push_str(&bd[r * nc + c]); if let Some(b) = match (q.nobg, q.bg) { (Some(1), _) => None, (_, Some(b)) => Some(b), _ => k.bg }.filter(|b| b.0 != 257.0) { o.push_str(",\"bg\":"); o.push_str(&jcol(&b)); }
        o.push_str(",\"sty\":"); js(q.sty.as_deref().unwrap_or(&k.sty), &mut o);
        if q.ty == 2 { o.push_str(",\"b\":"); js(&q.blk, &mut o); o.push_str(&format!(",\"sc\":{},\"fit\":{},\"att\":[", num(q.sc), q.fit)); for (i, a) in q.att.iter().enumerate() { if i > 0 { o.push(','); } o.push('['); js(&a.0, &mut o); o.push(','); js(&a.1, &mut o); o.push(']'); } o.push(']'); }
        else if !zero(&q.fld) { o.push_str(",\"f\":"); js(&q.fld, &mut o); } else { o.push_str(",\"t\":"); js(&text(q), &mut o); } o.push('}');
        let bg = match (q.nobg, q.bg) { (Some(1), _) => None, (_, Some(b)) => Some(b), _ => k.bg }; if let Some(b) = bg { if b.0 != 257.0 { if !fills.is_empty() { fills.push(','); } fills.push_str(&format!("[{},{},{},{},{}]", num(x0), num(y1), num(x1), num(y0), jcol(&b))); } }
    } }
    // nét kẻ: nối các đoạn liền nhau cùng nét đậm, màu
    let l = Lay { t, s, kd }; let at = |r: usize, c: usize| -> (usize, usize) { let (mut r, mut c) = (r, c); while t.cells[r * nc + c].merged != 0 { let (mut a, mut b) = (r, c); 'f: for i in 0..=r { for j in 0..=c { let q = &t.cells[i * nc + j]; if q.merged == 0 && i + q.h as usize > r && j + q.w as usize > c && (q.h > 1 || q.w > 1) { a = i; b = j; break 'f; } } } if (a, b) == (r, c) { break; } r = a; c = b; } (r, c) };
    let own: Vec<(usize, usize)> = (0..nr * nc).map(|i| at(i / nc, i % nc)).collect(); let mut ln = String::new();
    let mut push = |a: [f64; 4], q: (i32, Col)| { if !ln.is_empty() { ln.push(','); } ln.push_str(&format!("[{},{},{},{},{},{}]", num(a[0]), num(a[1]), num(a[2]), num(a[3]), q.0, jcol(&q.1))); };
    for i in 0..=nr { let mut run: Option<(usize, (i32, Col))> = None; for c in 0..=nc {
        let q = if c == nc || (i > 0 && i < nr && own[(i - 1) * nc + c] == own[i * nc + c]) { None } else { l.join(i.checked_sub(1).map(|r| l.edge(r, c, 2)), (i < nr).then(|| l.edge(i, c, 0))) };
        if let Some((a, p)) = run { if q != Some(p) { push([xs[a], ys[i], xs[c], ys[i]], p); run = None; } } if run.is_none() { run = q.map(|q| (c, q)); } } }
    for j in 0..=nc { let mut run: Option<(usize, (i32, Col))> = None; for r in 0..=nr {
        let q = if r == nr || (j > 0 && j < nc && own[r * nc + j - 1] == own[r * nc + j]) { None } else { l.join(j.checked_sub(1).map(|c| l.edge(r, c, 1)), (j < nc).then(|| l.edge(r, j, 3))) };
        if let Some((a, p)) = run { if q != Some(p) { push([xs[j], ys[a], xs[j], ys[r]], p); run = None; } } if run.is_none() { run = q.map(|q| (r, q)); } } }
    let list = |v: &[f64]| v.iter().map(|x| num(*x)).collect::<Vec<_>>().join(","); let ks = l.kd.iter().map(|k| k.to_string()).collect::<Vec<_>>().join(",");
    format!("{},\"bg\":[{}],\"ln\":[{}],\"cols\":[{}],\"rows\":[{}],\"k\":[{}],\"mh\":{},\"mv\":{}", o + "]", fills, ln, list(&t.cols), list(&t.rows), ks, num(mh), num(mv))
}
/// Chữ hiện ra của ô; giá trị số không kèm chữ thì đổi số ra chữ
fn text(q: &Cell) -> String { let s = Tab::text(q); if !s.is_empty() { return s; } q.val.iter().find(|x| x.0 == 91 || x.0 == 140).filter(|_| q.val.first().is_some_and(|x| ti32(pf(&x.1)) & 1 == 0)).map(|x| num(pf(&x.1))).unwrap_or_default() }
fn js(s: &str, o: &mut String) { crate::tbc::js(s, o) }

/* ---------- lệnh sửa ---------- */
fn edit(t: &mut Tab, g: &mut Option<Seg>, a: &[&str], st: &Style) -> bool {
    let n = |i: usize| a.get(i).and_then(|s| s.trim().parse::<f64>().ok()).unwrap_or(0.0); let u = |i: usize| n(i).max(0.0) as usize; let (nr, nc) = (t.rows.len(), t.cols.len());
    // các ô trong khung (2..=5), chỉ ô chính của vùng gộp
    let (r0, c0) = (u(1), u(2)); let rng = |t: &Tab, k: usize| -> Vec<(usize, usize)> { let (r1, c1) = (u(k).min(nr - 1), u(k + 1).min(nc - 1)); let mut v = Vec::new(); for r in r0..=r1 { for c in c0..=c1 { if t.cells[r * nc + c].merged == 0 { v.push((r, c)); } } } v };
    match a[0] {
        "set" | "fld" => { // hàng, cột, chữ (mã MTEXT) hay tên trường
            if r0 >= nr || c0 >= nc { return false; } let q = &mut t.cells[r0 * nc + c0]; if q.merged != 0 { return false; } let s = a.get(3).copied().unwrap_or(""); let rot = q.rot; clear(q); q.rot = rot; if a[0] == "fld" { q.fld = s.into(); } else if !s.is_empty() { q.txt = Some(s.into()); } q.fmt = !s.is_empty();
            if let Some(g) = g { let p = put(&g.rows[r0].cells[c0], q, false); g.rows[r0].cells[c0] = p; }
        }
        "al" | "ht" | "tc" | "bg" | "sty" => { if let Some(g) = g { g.canon(); } for (r, c) in rng(t, 3) { // hàng, cột, hàng cuối, cột cuối, giá trị ('' = theo kiểu bảng)
            let q = &mut t.cells[r * nc + c]; let s = a.get(5).copied().unwrap_or(""); let v = (!s.is_empty()).then(|| n(5)); let col = v.map(|x| Col(x, a.get(6).filter(|s| !s.is_empty()).map(|_| n(6))));
            match a[0] { "al" => q.align = v.map(|x| x as i32), "ht" => q.ht = v, "tc" => q.tc = col, "sty" => q.sty = v.map_or((!s.is_empty()).then(|| s.to_string()), |_| Some(s.into())), _ => { q.nobg = col.map(|c| (c.0 == 257.0) as i32); q.bg = col.map(|c| if c.0 == 257.0 { Col(0.0, None) } else { c }); } }
            if let Some(g) = g { let p = put(&g.rows[r].cells[c], q, true); g.rows[r].cells[c] = p; }
        } }
        "edge" => { // khung ô, tập cạnh (t trên, b dưới, l trái, r phải của cả vùng; h ngang, v dọc bên trong), nét đậm (1/100 mm), ẩn, màu, màu thật; '' = giữ nguyên, nét đậm 'x' = trả về kiểu bảng
            let (r1, c1) = (u(3).min(nr - 1), u(4).min(nc - 1)); if r0 > r1 || c0 > c1 { return false; } let s = |i: usize| a.get(i).copied().unwrap_or(""); let on = |k: char| s(5).contains(k); let back = s(6) == "x";
            let set = Edge { lw: (!s(6).is_empty() && !back).then(|| n(6) as i32), hide: (!s(7).is_empty()).then(|| (n(7) != 0.0) as i32), col: (!s(8).is_empty()).then(|| Col(n(8), (!s(9).is_empty()).then(|| n(9)))) };
            let main = |r: usize, c: usize| regions(t).iter().position(|q| q[0] <= r && r <= q[2] && q[1] <= c && c <= q[3]); let kd: Vec<usize> = (0..nr).map(|r| t.kind(r, &st.s)).collect(); let mut todo: Vec<(usize, usize, usize, usize, usize, usize)> = Vec::new(); // ô trước, ô sau của mỗi cạnh, có ô trước, có ô sau, ngang / dọc
            for i in r0..=r1 + 1 { if on(if i == r0 { 't' } else if i == r1 + 1 { 'b' } else { 'h' }) { for c in c0..=c1 { if i > 0 && i < nr { let m = main(i, c); if m.is_some() && m == main(i - 1, c) { continue; } } todo.push((i, c, (i > 0) as usize, (i < nr) as usize, 0, 0)); } } }
            for j in c0..=c1 + 1 { if on(if j == c0 { 'l' } else if j == c1 + 1 { 'r' } else { 'v' }) { for r in r0..=r1 { if j > 0 && j < nc { let m = main(r, j); if m.is_some() && m == main(r, j - 1) { continue; } } todo.push((r, j, (j > 0) as usize, (j < nc) as usize, 1, 0)); } } }
            if todo.is_empty() { return false; } if let Some(g) = g { g.canon(); }
            for (r, c, p, q, v, _) in todo {
                let (a, b) = if v == 0 { ((p > 0).then(|| (r - 1, c, 2)), (q > 0).then_some((r, c, 0))) } else { ((p > 0).then(|| (r, c - 1, 1)), (q > 0).then_some((r, c, 3))) };
                let w = { let l = Lay { t: &*t, s: st, kd: kd.clone() }; l.eff(a.map(|x| l.edge(x.0, x.1, x.2)), b.map(|x| l.edge(x.0, x.1, x.2))) }; let w = if back { Edge::default() } else { Edge { lw: set.lw.or(w.lw), hide: set.hide.or(w.hide), col: set.col.or(w.col) } };
                let Some(own) = b.or(a) else { continue }; if b.is_some() { if let Some(x) = a { let z = &mut t.cells[x.0 * nc + x.1]; z.e[x.2] = Edge::default(); z.over &= !(1 << x.2); } }
                let z = &mut t.cells[own.0 * nc + own.1]; z.e[own.2] = w; if back { z.over &= !(1 << own.2); } else { z.over |= 1 << own.2; } if let Some(g) = g { set_cell_edge(&mut g.rows[own.0].cells[own.1], [1, 32, 4, 8][own.2], &w); }
            }
        }
        "link" => { // ô góc của vùng lấy từ liên kết dữ liệu: hàng, cột, tên ('' = bỏ liên kết), số hàng, số cột
            if r0 >= nr || c0 >= nc { return false; } if g.is_none() { *g = Seg::cut(&t.content(&st.s)); } let Some(g) = g else { return false }; let p = &mut g.rows[r0].cells[c0]; let Some(i) = p.iter().position(|x| x.0 == 92) else { return false };
            let e = if pf(&p[i].1) != 0.0 { (i + 5).min(p.len()) } else { i + 1 }; let s = a.get(3).copied().unwrap_or(""); let q: P = if s.is_empty() { vec![(92, nv(0))] } else { vec![(92, nv(1)), (340, sv(s)), (93, nv(u(4) as i32)), (94, nv(u(5) as i32)), (96, nv(0))] }; p.splice(i..e, q);
        }
        "rowh" => for r in r0..=u(2).min(nr - 1) { if n(3) > 0.0 { t.rows[r] = n(3); } }, "colw" => for c in r0..=u(2).min(nc - 1) { if n(3) > 0.0 { t.cols[c] = n(3); } },
        "insr" => { // chèn n(2) hàng trước hàng u(1), theo mẫu hàng u(3)
            let (k, m, f) = (u(1).min(nr), u(2).clamp(1, 1000), u(3).min(nr - 1)); let mut rg = regions(t); let kf = t.kind(f, &st.s); let hr = (0..nr).filter(|r| t.kind(*r, &st.s) == kf).map(|r| t.rows[r]).fold(t.rows[f], f64::min); // hàng đã cao thêm vì chữ dài: hàng mới lấy chiều cao nhỏ nhất của loại hàng đó
            for _ in 0..m {
                let mut row = t.cells[f * nc..(f + 1) * nc].to_vec(); for q in row.iter_mut() { clear(q); } let at = k * nc; t.cells.splice(at..at, row.iter().cloned()); t.rows.insert(k, hr);
                if let Some(g) = g { let b = &g.rows[f]; let cells = b.cells.iter().zip(&row).map(|(c, q)| blank(c, q)).collect(); let w = Row { pre: b.pre.clone(), cells, post: b.post.clone() }; g.rows.insert(k, w); }
            }
            for q in rg.iter_mut() { if q[0] >= k { q[0] += m; q[2] += m; } else if q[2] >= k { q[2] += m; } } set_regions(t, &rg);
        }
        "insc" => {
            let (k, m, f) = (u(1).min(nc), u(2).clamp(1, 1000), u(3).min(nc - 1)); let mut rg = regions(t); let w = t.cols[f]; let old = std::mem::take(&mut t.cells);
            for r in 0..nr { let b = &old[r * nc..(r + 1) * nc]; let mut q = b[f].clone(); clear(&mut q); t.cells.extend_from_slice(&b[..k]); for _ in 0..m { t.cells.push(q.clone()); } t.cells.extend_from_slice(&b[k..]); if let Some(g) = g { let p = blank(&g.rows[r].cells[f], &q); for _ in 0..m { g.rows[r].cells.insert(k, p.clone()); } } }
            for _ in 0..m { t.cols.insert(k, w); if let Some(g) = g { let p = g.cols[f].clone(); g.cols.insert(k, p); } } for q in rg.iter_mut() { if q[1] >= k { q[1] += m; q[3] += m; } else if q[3] >= k { q[3] += m; } } set_regions(t, &rg);
        }
        "delr" | "delc" => { // u(1)..=u(2)
            let row = a[0] == "delr"; let (len, x) = if row { (nr, 0) } else { (nc, 1) }; let (k, z) = (u(1), u(2).min(len - 1)); if k > z || z + 1 - k >= len { return false; } let m = z + 1 - k; let mut rg = Vec::new();
            for mut q in regions(t) { // ô chính bị xoá thì nội dung chuyển sang ô chính mới
                if q[x] >= k && q[x + 2] <= z { continue; } let (r, c) = (q[0], q[1]); if q[x] >= k && q[x] <= z { let (r2, c2) = if row { (z + 1, c) } else { (r, z + 1) }; let w = t.cells[r * nc + c].clone(); t.cells[r2 * nc + c2] = w; if let Some(g) = g { let p = g.rows[r].cells[c].clone(); g.rows[r2].cells[c2] = p; } }
                let f = |v: usize, lo: bool| if v < k { v } else if v > z { v - m } else if lo { k } else { k - 1 }; q[x] = f(q[x], true); q[x + 2] = f(q[x + 2], false); rg.push(q);
            }
            if row { t.cells.drain(k * nc..(z + 1) * nc); t.rows.drain(k..=z); if let Some(g) = g { g.rows.drain(k..=z); } } else { let mut i = 0; t.cells.retain(|_| { let c = i % nc; i += 1; c < k || c > z }); t.cols.drain(k..=z); if let Some(g) = g { g.cols.drain(k..=z); for r in g.rows.iter_mut() { r.cells.drain(k..=z); } } }
            set_regions(t, &rg);
        }
        "merge" => { let (mut a0, mut b0, mut a1, mut b1) = (r0, c0, u(3).min(nr - 1), u(4).min(nc - 1)); if a0 > a1 || b0 > b1 { return false; } let mut rg = regions(t);
            loop { let mut ch = false; for q in &rg { if q[0] <= a1 && q[2] >= a0 && q[1] <= b1 && q[3] >= b0 { let w = [a0.min(q[0]), b0.min(q[1]), a1.max(q[2]), b1.max(q[3])]; if w != [a0, b0, a1, b1] { [a0, b0, a1, b1] = w; ch = true; } } } if !ch { break; } }
            rg.retain(|q| !(q[0] <= a1 && q[2] >= a0 && q[1] <= b1 && q[3] >= b0)); if (a0, b0) == (a1, b1) { return false; } rg.push([a0, b0, a1, b1]); set_regions(t, &rg);
            for r in a0..=a1 { for c in b0..=b1 { if (r, c) != (a0, b0) { let q = &mut t.cells[r * nc + c]; clear(q); if let Some(g) = g { let p = blank(&g.rows[r].cells[c], q); g.rows[r].cells[c] = p; } } } }
        }
        "unmerge" => { let (a1, b1) = (u(3).min(nr - 1), u(4).min(nc - 1)); let mut rg = regions(t); let k = rg.len(); rg.retain(|q| !(q[0] <= a1 && q[2] >= r0 && q[1] <= b1 && q[3] >= c0)); if rg.len() == k { return false; } set_regions(t, &rg); }
        _ => return false,
    }
    true
}
/// Ô trống cùng định dạng: bỏ nội dung và liên kết dữ liệu
fn blank(c: &P, q: &Cell) -> P { let mut o = put(c, q, false); if let Some(i) = o.iter().position(|x| x.0 == 92) { if pf(&o[i].1) != 0.0 { o[i].1 = nv(0); o.drain(i + 1..(i + 5).min(o.len())); } } o }

/// Bảng mới: số hàng (kể cả tiêu đề, đầu cột), số cột, bề rộng cột, số dòng chữ của mỗi hàng, có tiêu đề, có đầu cột
fn fresh(a: &[&str], s: &Style) -> Tab {
    let n = |i: usize| a.get(i).and_then(|s| s.trim().parse::<f64>().ok()).unwrap_or(0.0); let (nr, nc) = (n(1).clamp(1.0, 5000.0) as usize, n(2).clamp(1.0, 500.0) as usize); let ln = n(4).max(1.0);
    let (ti, he) = (n(5) as i32, n(6) as i32); let mut t = Tab { flag: 22, dir: [1.0, 0.0, 0.0], cols: vec![n(3).max(1e-6); nc], cells: vec![Cell::default(); nr * nc], title: ((ti == 0) != s.s.title).then_some((ti == 0) as i32), head: ((he == 0) != s.s.head).then_some((he == 0) as i32), ..Default::default() }; // title, head của bảng: 1 = bỏ hàng đó
    let f = if a.len() > 7 && n(7) > 0.0 { n(7) } else { 1.0 }; if (f - 1.0).abs() > 1e-9 { t.mh = Some(s.mh * f); t.mv = Some(s.mv * f); }
    t.rows = vec![1.0; nr]; for r in 0..nr { let k = t.kind(r, &s.s); let m = if k == 2 { ln } else { 1.0 }; t.rows[r] = f * (s.k[k].ht * (4.0 / 3.0 + (m - 1.0) * 5.0 / 3.0) + 2.0 * s.mv); if t.mh.is_some() { for q in t.cells[r * nc..(r + 1) * nc].iter_mut() { q.ht = Some(s.k[k].ht * f); } } }
    if t.kind(0, &s.s) == 0 && nc > 1 { set_regions(&mut t, &[[0, 0, 0, nc - 1]]); } t
}

/// Cặp mã, '#số' hay '$chữ', cách nhau bằng U+001F
pub(crate) fn pairs(s: &str) -> P { if s.is_empty() { return vec![]; } s.split('\u{1f}').collect::<Vec<_>>().chunks_exact(2).map(|q| (q[0].parse().unwrap_or(0), match q[1].strip_prefix('#') { Some(x) => V::N(x.parse().unwrap_or(0.0)), None => V::S(q[1].get(1..).unwrap_or("").into()) })).collect() }
/// Vào: các phần cách nhau bằng U+001E, mục cách nhau bằng U+001F: lệnh (nhiều lệnh, cách nhau bằng U+001D) | dạng cũ | dạng nội dung | kiểu bảng | chiều cao cần | hàng khít.
/// Cặp mã: mã, '#số' hay '$chữ'. Ra: JSON { o, c?, cells, ln, bg, cols, rows, k, mh, mv } hoặc "" khi không làm được
pub(crate) fn run(s: &str) -> String {
    let p: Vec<&str> = s.split('\u{1e}').collect(); let get = |i: usize| p.get(i).copied().unwrap_or(""); let list = |i: usize| -> Vec<&str> { let t = get(i); if t.is_empty() { vec![] } else { t.split('\u{1f}').collect() } };
    let pairs = |i: usize| pairs(get(i));
    let st = style(&pairs(3)); let ops: Vec<Vec<&str>> = get(0).split('\u{1d}').filter(|x| !x.is_empty()).map(|x| x.split('\u{1f}').collect()).collect(); let c = pairs(2); let had = !c.is_empty(); let mut g = if had { Seg::cut(&c) } else { None };
    let mut t = if ops.first().is_some_and(|a| a[0] == "new") { fresh(&ops[0], &st) } else { match from_old(&[vec![(342, sv(""))], pairs(1)].concat(), &st.s) { Some(t) => t, None => return String::new() } };
    if g.as_ref().is_some_and(|g| g.rows.len() != t.rows.len() || g.cols.len() != t.cols.len()) { g = None; }
    for a in &ops { if a[0] != "new" && !edit(&mut t, &mut g, a, &st) { return String::new(); } }
    let fl = |i: usize| -> Vec<f64> { list(i).iter().filter_map(|x| x.parse().ok()).collect() }; let l = lay(&mut t, &st, &fl(4), &fl(5).iter().map(|x| *x as usize).collect::<Vec<_>>());
    let mut o = String::from("{\"o\":"); jp(&t.old(), &mut o); if let Some(g) = g {
        let mut k: Vec<String> = Vec::new(); for (r, w) in g.rows.iter().enumerate() { for (c, q) in w.cells.iter().enumerate() { if let Some(i) = (0..q.len().saturating_sub(3)).find(|&i| q[i].0 == 92 && q[i + 1].0 == 340 && vstr(&q[i + 1].1).starts_with("d:")) { let mut b = String::new(); jp(&q[i + 1..i + 4], &mut b); k.push(format!("[{},{},{}]", r, c, b)); } } } // ô góc của vùng lấy từ liên kết dữ liệu
        if !k.is_empty() { o.push_str(&format!(",\"lk\":[{}]", k.join(","))); }
        o.push_str(",\"c\":"); jp(&g.join(&t, &st.s), &mut o);
    } o.push(','); o.push_str(&l); o.push('}'); o
}
