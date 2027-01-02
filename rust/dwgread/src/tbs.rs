//! Sửa kiểu bảng (TABLESTYLE) và viền riêng của từng ô.
//! Kiểu bảng có hai phần phải khớp nhau: dạng cũ (ba loại hàng, mọi đời) và CELLSTYLEMAP (từ 2008). Sửa một mục thì sửa ở cả hai, phần không đụng tới giữ nguyên.
use crate::dwgw::{js_str, pf, ti32, vstr, V};
use crate::tbc::{cfmt, jp, js, nv, style_norm, sv, tfmt, Col, Edge, P};

pub(crate) fn is(x: &(i32, V), c: i32, s: &str) -> bool { x.0 == c && matches!(&x.1, V::S(t) if t == s) }
fn find(p: &[(i32, V)], a: usize, c: i32, s: &str) -> Option<usize> { p.get(a..)?.iter().position(|x| is(x, c, s)).map(|i| a + i) }

/* ---------- viền trong TABLEFORMAT ---------- */
/// Một viền: số cạnh (1 trên, 2 ngang trong, 4 dưới, 8 trái, 16 dọc trong, 32 phải) và các cặp mã của nó
pub(crate) type Grid = (i32, P);
/// Các viền của định dạng bảng bắt đầu ở p[a] (1, "TABLEFORMAT_BEGIN"): (chỗ mã 94, chỗ hết, các viền); None: định dạng trống
fn grids(p: &[(i32, V)], a: usize) -> Option<(usize, usize, Vec<Grid>)> {
    if p.get(a + 2).is_none_or(|x| x.0 != 170 || pf(&x.1) == 0.0) { return None; }
    let mut i = find(p, a, 309, "CONTENTFORMAT_END")? + 1; if p.get(i)?.0 != 171 { return None; } i = if pf(&p[i].1) != 0.0 { find(p, i, 309, "CELLMARGIN_END")? + 1 } else { i + 1 };
    if p.get(i)?.0 != 94 { return None; } let at = i; i += 1; let mut g = Vec::new();
    while p.get(i)?.0 == 95 { let k = ti32(pf(&p[i].1)); let e = if k == 0 { i + 1 } else { find(p, i, 309, "GRIDFORMAT_END")? + 1 }; if k != 0 { g.push((k, p[i..e].to_vec())); } i = e; }
    is(&p[i], 309, "TABLEFORMAT_END").then_some((at, i, g))
}
fn set_grids(p: &mut P, a: usize, g: Vec<Grid>) { if let Some((at, e, _)) = grids(p, a) { let mut n: P = vec![(94, nv(g.len() as i32))]; for (_, q) in g { n.extend(q); } p.splice(at..e, n); } }
fn fresh(k: i32, e: &Edge) -> Grid { let t = tfmt("", 1, 0, 0, None, &cfmt(0, 0, 512, "", 0.0, 1.0, 1, &Col(0.0, None), "0", 0.18), None, &[(k, *e)]); (k, grids(&t, 0).and_then(|mut x| x.2.pop()).map_or(P::new(), |x| x.1)) }
/// Đặt màu (mã 62, 420) tại p[i]
fn paint(p: &mut P, i: usize, c: &Col) { let n = if p.get(i + 1).is_some_and(|x| x.0 == 420) { i + 2 } else { i + 1 }; let mut q: P = vec![(62, V::N(c.0))]; if let Some(t) = c.1 { q.push((420, V::N(t))); } p.splice(i..n, q); }
/// Đặt nét đậm, màu, ẩn hiện; bits: ghi cờ "đặt riêng" (viền của ô; viền trong kiểu bảng không dùng cờ)
fn dress(p: &mut P, e: &Edge, bits: bool) {
    let mut m = 0; if let Some(c) = &e.col { if let Some(i) = p.iter().position(|x| x.0 == 62) { paint(p, i, c); m |= 8; } }
    for (c, v, b) in [(92, e.lw, 2), (93, e.hide, 16)] { if let Some(v) = v { if let Some(x) = p.iter_mut().find(|x| x.0 == c) { x.1 = nv(v); m |= b; } } }
    if bits { if let Some(x) = p.iter_mut().find(|x| x.0 == 90) { x.1 = nv(ti32(pf(&x.1)) | m); } }
}
/// Định dạng bảng của một ô (CELLTABLEFORMAT)
fn cell_at(c: &P) -> Option<usize> { Some(find(c, 0, 300, "CELLTABLEFORMAT")? + 1) }
pub(crate) fn cell_grids(c: &P) -> Vec<Grid> { cell_at(c).and_then(|a| grids(c, a)).map_or(vec![], |x| x.2) }
pub(crate) fn set_cell_grids(c: &mut P, g: Vec<Grid>) {
    let Some(a) = cell_at(c) else { return }; if grids(c, a).is_none() { if g.is_empty() { return; } let Some(e) = find(c, a, 309, "TABLEFORMAT_END") else { return }; c.splice(a..=e, tfmt("", 1, 0, 0, None, &cfmt(0, 0, 512, "", 0.0, 1.0, 1, &Col(0.0, None), "0", 0.18), None, &[])); }
    set_grids(c, a, g);
}
/// Đặt (hay bỏ: e trống) viền k của ô trong dạng nội dung; kiểu nét, nét đôi đang có giữ nguyên
pub(crate) fn set_cell_edge(c: &mut P, k: i32, e: &Edge) {
    let mut g = cell_grids(c); let i = g.iter().position(|x| x.0 == k); if *e == Edge::default() { if let Some(i) = i { g.remove(i); } else { return; } } else { match i { Some(i) => dress(&mut g[i].1, e, true), None => g.push(fresh(k, e)) } } set_cell_grids(c, g);
}
/// Gộp viền b vào a: mục a đã đặt riêng thì giữ
pub(crate) fn blend(a: &mut P, b: &P) {
    let n = |p: &P| p.iter().find(|x| x.0 == 90).map_or(0, |x| ti32(pf(&x.1))); let (ma, mb) = (n(a), n(b));
    for (c, bit) in [(91, 1), (92, 2), (340, 4), (62, 8), (93, 16), (40, 32)] { if ma & bit != 0 || mb & bit == 0 { continue; } let (Some(i), Some(j)) = (a.iter().position(|x| x.0 == c), b.iter().position(|x| x.0 == c)) else { continue };
        if c == 62 { let k = Col(pf(&b[j].1), b.get(j + 1).filter(|x| x.0 == 420).map(|x| pf(&x.1))); paint(a, i, &k); } else { a[i].1 = b[j].1.clone(); } }
    if let Some(x) = a.iter_mut().find(|x| x.0 == 90) { x.1 = nv(ma | mb); }
}

/* ---------- kiểu bảng ---------- */
/// Chỗ bắt đầu, hết của ba phần dữ liệu, tiêu đề, đầu cột trong dạng cũ đã chuẩn hoá
fn parts(o: &P) -> Vec<(usize, usize)> { let a: Vec<usize> = (0..o.len()).filter(|&i| o[i].0 == 140).map(|i| if i > 0 && o[i - 1].0 == 7 { i - 1 } else { i }).collect(); (0..a.len()).map(|i| (a[i], *a.get(i + 1).unwrap_or(&o.len()))).collect() }
/// Kiểu ô số id trong CELLSTYLEMAP: chỗ TABLEFORMAT_BEGIN
fn entry(m: &P, id: i32) -> Option<usize> { let mut a = 0; loop { let b = find(m, a, 1, "TABLEFORMAT_BEGIN")?; let e = find(m, b, 1, "CELLSTYLE_BEGIN")?; if m.get(e + 1).is_some_and(|x| ti32(pf(&x.1)) == id) { return Some(b); } a = e; } }
fn col(v: &[&str]) -> Col { Col(v.first().and_then(|s| s.parse().ok()).unwrap_or(0.0), v.get(1).and_then(|s| s.parse().ok())) }
fn one(a: &[&str], o: &mut P, m: &mut P) -> bool {
    let s = |i: usize| a.get(i).copied().unwrap_or(""); let n = |i: usize| s(i).trim().parse::<f64>().unwrap_or(0.0); let z = parts(o).first().map_or(o.len(), |x| x.0);
    if a[0] == "g" { // mục chung: mã, giá trị
        let c = n(1) as i32; let v = if c == 3 { sv(s(2)) } else { V::N(n(2)) }; if matches!(c, 40 | 41) && !(n(2) >= 0.0 && n(2).is_finite()) { return false; } match o[..z].iter_mut().find(|x| x.0 == c) { Some(x) => x.1 = v, None => return false }
        if matches!(c, 40 | 41) { let f = |c: i32| o[..z].iter().find(|x| x.0 == c).map_or(0.06, |x| pf(&x.1)); let (h, w) = (f(40), f(41));
            for id in 1..=3 { let Some(b) = entry(m, id) else { continue }; let Some(e) = find(m, b, 309, "CONTENTFORMAT_END") else { continue }; if m.get(e + 1).is_none_or(|x| x.0 != 171) { continue; }
                if pf(&m[e + 1].1) == 0.0 { let mut q: P = vec![(171, nv(1)), (301, sv("MARGIN")), (1, sv("CELLMARGIN_BEGIN"))]; for x in [w, h, w, h, 0.18, 0.18] { q.push((40, V::N(x))); } q.push((309, sv("CELLMARGIN_END"))); m.splice(e + 1..e + 2, q); } else { for (i, x) in [w, h, w, h].into_iter().enumerate() { if let Some(q) = m.get_mut(e + 4 + i).filter(|q| q.0 == 40) { q.1 = V::N(x); } } } } }
        return true;
    }
    // k, loại hàng (0 dữ liệu, 1 tiêu đề, 2 đầu cột), mã, giá trị…
    let k = n(1) as usize; let c = n(2) as i32; let Some(&(x, y)) = parts(o).get(k) else { return false }; let mut q: P = o[x..y].to_vec(); let id = [3, 1, 2][k.min(2)]; let b = entry(m, id);
    let put = |q: &mut P, c: i32, v: V| match q.iter_mut().find(|x| x.0 == c) { Some(x) => x.1 = v, None => q.insert(0, (c, v)) }; // chỉ mã 7 có thể thiếu: đứng đầu
    let tint = |q: &mut P, c: i32, t: i32, v: &Col| if let Some(i) = q.iter().position(|x| x.0 == c) { let n = if q.get(i + 1).is_some_and(|x| (420..430).contains(&x.0)) { i + 2 } else { i + 1 }; let mut w: P = vec![(c, V::N(v.0))]; if let Some(x) = v.1 { w.push((t, V::N(x))); } q.splice(i..n, w); };
    // trong CELLSTYLEMAP: mã đầu tiên c đứng sau nhãn CONTENTFORMAT_BEGIN
    let inner = |m: &P, c: i32| b.and_then(|b| find(m, b, 1, "CONTENTFORMAT_BEGIN")).and_then(|i| m[i..].iter().position(|x| x.0 == c).map(|j| i + j));
    match c {
        7 => { let t = s(3); put(&mut q, 7, sv(t)); if let Some(i) = inner(m, 340) { m[i].1 = sv(t); } }
        140 => { if !(n(3) > 0.0 && n(3).is_finite()) { return false; } put(&mut q, 140, V::N(n(3))); if let Some(i) = inner(m, 144) { m[i].1 = V::N(n(3)); } }
        170 => { if !(1.0..=9.0).contains(&n(3)) { return false; } put(&mut q, 170, nv(n(3) as i32)); if let Some(i) = inner(m, 94) { m[i].1 = nv(n(3) as i32); } }
        62 => { let v = col(&a[3..]); tint(&mut q, 62, 420, &v); if let Some(i) = inner(m, 62) { paint(m, i, &v); } }
        63 => { // nền; để trống: không tô
            let v = (!s(3).is_empty()).then(|| col(&a[3..])); put(&mut q, 283, nv(v.is_some() as i32)); tint(&mut q, 63, 421, &v.unwrap_or(Col(7.0, None))); if let Some(i) = b.and_then(|b| m[b..].iter().position(|x| x.0 == 62).map(|j| b + j)) { paint(m, i, &v.unwrap_or(Col(257.0, None))); }
        }
        274 => { // viền: tập cạnh (bit 0 trên, 1 ngang trong, 2 dưới, 3 trái, 4 dọc trong, 5 phải), nét đậm, hiện, màu; '' = giữ nguyên
            let set = n(3) as i32; let e = Edge { lw: (!s(4).is_empty()).then(|| n(4) as i32), hide: (!s(5).is_empty()).then(|| (n(5) == 0.0) as i32), col: (!s(6).is_empty()).then(|| col(&a[6..])) };
            for i in 0..6 { if set & 1 << i == 0 { continue; } if let Some(v) = e.lw { put(&mut q, 274 + i, nv(v)); } if let Some(v) = e.hide { put(&mut q, 284 + i, nv((v == 0) as i32)); } if let Some(v) = &e.col { tint(&mut q, 64 + i, 422 + i, v); } }
            if let Some((_, _, mut g)) = b.and_then(|b| grids(m, b)) { for i in 0..6 { let r = |c: i32| q.iter().find(|x| x.0 == c).map_or(0, |x| ti32(pf(&x.1))); // bản cũ không ghi viền nào: ghi đủ sáu cạnh theo dạng cũ
                let j = q.iter().position(|x| x.0 == 64 + i); let now = Edge { lw: Some(r(274 + i)), hide: Some((r(284 + i) == 0) as i32), col: j.map(|j| Col(pf(&q[j].1), q.get(j + 1).filter(|x| (420..430).contains(&x.0)).map(|x| pf(&x.1)))) };
                match g.iter_mut().find(|x| x.0 == 1 << i) { Some(x) => if set & 1 << i != 0 { dress(&mut x.1, &e, false); }, None => { let mut f = fresh(1 << i, &now); if let Some(x) = f.1.iter_mut().find(|x| x.0 == 90) { x.1 = nv(0); } g.push(f); } } }
                g.sort_by_key(|x| x.0); set_grids(m, b.unwrap_or(0), g); }
        }
        _ => return false,
    }
    o.splice(x..y, q); true
}
fn jcol(c: &Col) -> String { match c.1 { Some(t) => format!("[{},{}]", js_str(c.0), js_str(t)), None => js_str(c.0) } }
/// Vào: lệnh | dạng cũ | CELLSTYLEMAP (xem tbe::run). Lệnh: g, mã, giá trị; k, loại hàng, mã, giá trị…
/// Ra: JSON { o, m?, up, ti, he: 1 = bỏ hàng tên bảng, hàng đầu cột, mh, mv, d: mô tả, k: [dữ liệu, tiêu đề, đầu cột: { sty, ht, al, c, bg?, e: [[nét đậm, hiện, màu] × 6] }] } hoặc ""
pub(crate) fn run(s: &str) -> String {
    let p: Vec<&str> = s.split('\u{1e}').collect(); let get = |i: usize| p.get(i).copied().unwrap_or(""); let mut o = style_norm(&crate::tbe::pairs(get(1))); let mut m = crate::tbe::pairs(get(2)); if parts(&o).len() != 3 { return String::new(); }
    for a in get(0).split('\u{1d}').filter(|x| !x.is_empty()) { let a: Vec<&str> = a.split('\u{1f}').collect(); if !one(&a, &mut o, &mut m) { return String::new(); } }
    let mut r = String::from("{\"o\":"); jp(&o, &mut r); if !m.is_empty() { r.push_str(",\"m\":"); jp(&m, &mut r); } let z = parts(&o); let f = |c: i32, d: f64| o[..z[0].0].iter().find(|x| x.0 == c).map_or(d, |x| pf(&x.1));
    r.push_str(&format!(",\"up\":{},\"ti\":{},\"he\":{},\"mh\":{},\"mv\":{},\"d\":", f(70, 0.0), f(280, 0.0), f(281, 0.0), js_str(f(40, 0.06)), js_str(f(41, 0.06)))); js(&o[..z[0].0].iter().find(|x| x.0 == 3).map(|x| vstr(&x.1)).unwrap_or_default(), &mut r); r.push_str(",\"k\":[");
    for (i, (a, b)) in z.iter().enumerate() {
        let q = &o[*a..*b]; let n = |c: i32| q.iter().find(|x| x.0 == c).map_or(0.0, |x| pf(&x.1)); let k = |c: i32| q.iter().position(|x| x.0 == c).map_or(Col(0.0, None), |i| Col(pf(&q[i].1), q.get(i + 1).filter(|x| (420..430).contains(&x.0)).map(|x| pf(&x.1))));
        if i > 0 { r.push(','); } r.push_str("{\"sty\":"); js(&q.iter().find(|x| x.0 == 7).map_or("s:Standard".into(), |x| vstr(&x.1)), &mut r); r.push_str(&format!(",\"ht\":{},\"al\":{},\"c\":{}", js_str(n(140)), n(170), jcol(&k(62)))); if n(283) != 0.0 { r.push_str(&format!(",\"bg\":{}", jcol(&k(63)))); }
        r.push_str(",\"e\":["); for i in 0..6 { if i > 0 { r.push(','); } r.push_str(&format!("[{},{},{}]", n(274 + i), n(284 + i), jcol(&k(64 + i)))); } r.push_str("]}");
    }
    r.push_str("]}"); r
}
