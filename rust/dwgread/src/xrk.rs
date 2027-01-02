//! Dữ liệu riêng của phần mềm khác trong từ điển mở rộng (DICTIONARY, XRECORD) của đối tượng, layer, khối và trong từ điển gốc của bản vẽ:
//! CADIQQ không dùng tới, chỉ giữ để ghi lại. Kết quả là JSON cho JS (js/pagesetup.js, CAD.Keep.xk*).
//!   {"o":{"handle chủ":[["tên",nút],…]},"r":[["tên",nút],…] từ điển gốc,"h":["handle được trỏ tới",…]}
//!   nút = {"i":"handle cũ","d":[["tên",nút],…],"s":1 (sở hữu mềm)} hoặc {"i":…,"g":[mã, giá trị,…],"c": cờ nhân bản khác 1,"k":[nút do XRECORD sở hữu]}
use crate::{dwgw::V, tbc::{jp, js, P}};
use std::collections::HashSet;

/// Từ điển hoặc XRECORD đọc được
pub(crate) enum Node { Dict { owner: u64, hard: bool, items: Vec<(String, u64)> }, Rec { owner: u64, clone: i32, g: P } }
/// Mã trỏ tới đối tượng khác
pub(crate) fn is_h(c: i32) -> bool { matches!(c, 105 | 320..=369 | 390..=399 | 480..=481 | 1005) }
/// Tên mục là của phần mềm khác (mục của AutoCAD, CADIQQ thì đã có chỗ đọc, ghi riêng)
pub(crate) fn mine(n: &str) -> bool { let u = n.trim().to_ascii_uppercase(); crate::mat::foreign(n) && !u.starts_with("ADSK_XREC_LAYER_") && !u.starts_with("ASDK_XREC_") && !matches!(u.as_str(), "DWGPROPS" | "CONTENTDICTIONARY") }

/// Những mã AutoCAD nhận trong XRECORD (đo bằng AutoCAD 2026: gặp mã khác trong DXF nó bỏ cả bản vẽ). Bỏ mã lạ, bù y, z cho điểm thiếu
fn safe(g: P) -> P {
    let mut o: P = Vec::with_capacity(g.len()); let mut i = 0;
    while i < g.len() {
        let c = g[i].0;
        if matches!(c, 10..=17 | 110..=112 | 210 | 1010..=1013) { o.push(g[i].clone()); i += 1; for d in [10, 20] { if g.get(i).is_some_and(|x| x.0 == c + d) { o.push(g[i].clone()); i += 1; } else { o.push((c + d, V::N(0.0))); } } continue; }
        if matches!(c, 1..=9 | 38..=79 | 90..=99 | 102 | 105 | 140..=149 | 160..=179 | 270..=479 | 1000 | 1002..=1009 | 1040..=1042 | 1070..=1071) { o.push(g[i].clone()); } i += 1;
    }
    o
}

struct W<'a> { get: &'a dyn Fn(u64) -> Option<Node>, seen: HashSet<u64>, refs: Vec<u64>, n: usize }
impl W<'_> {
    /// Các mục của một từ điển → JSON; không còn mục nào ghi lại được: None
    fn items(&mut self, it: &[(String, u64)], top: bool, dep: u32) -> Option<String> {
        let mut o = String::from("["); let mut any = false;
        for (n, h) in it { if top && !mine(n) { continue; } let Some(s) = self.node(*h, dep) else { continue }; if any { o.push(','); } any = true; o.push('['); js(n, &mut o); o.push(','); o.push_str(&s); o.push(']'); }
        if any { o.push(']'); Some(o) } else { None }
    }
    fn node(&mut self, h: u64, dep: u32) -> Option<String> {
        if dep > 40 || self.n > 400_000 || h == 0 || !self.seen.insert(h) { return None; } self.n += 1; let mut o = format!("{{\"i\":\"{:X}\"", h);
        match (self.get)(h)? {
            Node::Dict { hard, items, .. } => { if items.is_empty() { o.push_str(",\"d\":[]"); } else { o.push_str(",\"d\":"); o.push_str(&self.items(&items, false, dep + 1)?); } if !hard { o.push_str(",\"s\":1"); } }
            Node::Rec { clone, g, .. } => {
                let g = safe(g);                let mut kids = Vec::new(); o.push_str(",\"g\":"); jp(&g, &mut o); if clone != 1 { o.push_str(&format!(",\"c\":{}", clone)); }
                for (c, v) in &g { if is_h(*c) { if let V::S(s) = v { let x = u64::from_str_radix(s, 16).unwrap_or(0); if x == 0 { continue; } self.refs.push(x); if matches!((self.get)(x), Some(Node::Dict { owner, .. } | Node::Rec { owner, .. }) if owner == h) { if let Some(k) = self.node(x, dep + 1) { kids.push(k); } } } } }
                if !kids.is_empty() { o.push_str(",\"k\":["); o.push_str(&kids.join(",")); o.push(']'); }
            }
        }
        o.push('}'); Some(o)
    }
}
/// `own`: (chủ, từ điển mở rộng của nó); `root`: từ điển gốc; không có gì: chuỗi rỗng
pub(crate) fn json(own: &[(u64, u64)], root: u64, get: &dyn Fn(u64) -> Option<Node>) -> String {
    let mut w = W { get, seen: HashSet::new(), refs: Vec::new(), n: 0 }; let mut o = String::from("{\"o\":{"); let mut any = false;
    let mut own = own.to_vec(); own.sort_unstable();
    for &(ow, d) in &own { let Some(Node::Dict { items, .. }) = get(d) else { continue }; if let Some(s) = w.items(&items, true, 0) { if any { o.push(','); } any = true; o.push_str(&format!("\"{:X}\":{}", ow, s)); } }
    o.push_str("},\"r\":"); match get(root) { Some(Node::Dict { items, .. }) => match w.items(&items, true, 0) { Some(s) => { any = true; o.push_str(&s); } None => o.push_str("[]") }, _ => o.push_str("[]") }
    if !any { return String::new(); }
    let seen = &w.seen; let mut r: Vec<u64> = w.refs.iter().copied().filter(|h| !seen.contains(h)).collect(); r.sort_unstable(); r.dedup();
    o.push_str(",\"h\":["); for (i, h) in r.iter().enumerate() { if i > 0 { o.push(','); } o.push_str(&format!("\"{:X}\"", h)); } o.push_str("]}"); o
}
