//! Đọc cấu trúc tệp PDF: đối tượng, bảng tham chiếu (cả dạng nén), bộ lọc luồng, mã hoá RC4/AES-128 với mật khẩu rỗng.
//! Tệp hỏng bảng tham chiếu thì dò lại từ đầu tệp. Không bao giờ dừng chương trình vì dữ liệu sai.
use crate::crypt::{aes_cbc, aes_dec, Sha};
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub type Dict = HashMap<String, Ob>;
#[derive(Clone)]
pub enum Ob { Nil, Bool(bool), Num(f64), Str(Rc<Vec<u8>>), Name(Rc<str>), Arr(Rc<Vec<Ob>>), Dict(Rc<Dict>), Stream(Rc<Strm>), Ref(u32), Op(u32) }
pub struct Strm { pub d: Dict, a: usize, b: usize, id: (u32, u32), own: Option<Vec<u8>> }

impl Ob {
    pub fn num(&self) -> Option<f64> { if let Ob::Num(v) = self { Some(*v) } else { None } }
    pub fn name(&self) -> Option<&str> { if let Ob::Name(s) = self { Some(s) } else { None } }
    pub fn is_nil(&self) -> bool { matches!(self, Ob::Nil) }
}
/// Mã phép vẽ: tới bốn chữ cái gộp vào một số
pub const fn op(s: &str) -> u32 { let b = s.as_bytes(); let mut v = 0u32; let mut i = 0; while i < b.len() && i < 4 { v = v << 8 | b[i] as u32; i += 1; } v }

fn white(c: u8) -> bool { matches!(c, 0 | 9 | 10 | 12 | 13 | 32) }
fn delim(c: u8) -> bool { matches!(c, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%') }
fn hexv(c: u8) -> Option<u8> { (c as char).to_digit(16).map(|v| v as u8) }

pub struct Lex<'a> { pub d: &'a [u8], pub i: usize }
impl<'a> Lex<'a> {
    pub fn new(d: &'a [u8], i: usize) -> Self { Lex { d, i } }
    pub fn skip(&mut self) {
        while let Some(&c) = self.d.get(self.i) {
            if white(c) { self.i += 1; } else if c == b'%' { while self.i < self.d.len() && self.d[self.i] != 10 && self.d[self.i] != 13 { self.i += 1; } } else { break; }
        }
    }
    fn number(&mut self) -> Option<f64> {
        let (d, mut i) = (self.d, self.i); let (mut neg, mut v, mut k, mut any, mut dot) = (false, 0f64, 1f64, false, false);
        while i < d.len() && (d[i] == b'+' || d[i] == b'-') { neg |= d[i] == b'-'; i += 1; }
        while i < d.len() { match d[i] { c @ b'0'..=b'9' => { any = true; v = v * 10.0 + (c - b'0') as f64; if dot { k *= 10.0; } } b'.' if !dot => dot = true, b'-' if any => {} _ => break } i += 1; }
        if !any && !dot { return None; } self.i = i; let r = v / k; Some(if neg { -r } else { r })
    }
    fn string(&mut self) -> Vec<u8> {
        let d = self.d; let mut i = self.i + 1; let mut o = Vec::new(); let mut n = 1;
        while i < d.len() {
            let c = d[i]; i += 1;
            match c {
                b'(' => { n += 1; o.push(c); }
                b')' => { n -= 1; if n == 0 { break; } o.push(c); }
                b'\\' => { let Some(&e) = d.get(i) else { break }; i += 1; match e { b'n' => o.push(10), b'r' => o.push(13), b't' => o.push(9), b'b' => o.push(8), b'f' => o.push(12), 10 => {}, 13 => { if d.get(i) == Some(&10) { i += 1; } }
                    b'0'..=b'7' => { let mut v = (e - b'0') as u32; for _ in 0..2 { match d.get(i) { Some(&q @ b'0'..=b'7') => { v = v * 8 + (q - b'0') as u32; i += 1; } _ => break } } o.push(v as u8); } _ => o.push(e) } }
                _ => o.push(c),
            }
        }
        self.i = i; o
    }
    fn hex(&mut self) -> Vec<u8> {
        let mut i = self.i + 1; let mut o = Vec::new(); let mut h: Option<u8> = None;
        while i < self.d.len() { let c = self.d[i]; i += 1; if c == b'>' { break; } if let Some(v) = hexv(c) { match h.take() { None => h = Some(v), Some(a) => o.push(a << 4 | v) } } }
        if let Some(a) = h { o.push(a << 4); } self.i = i; o
    }
    fn namev(&mut self) -> String {
        let mut i = self.i + 1; let mut o = Vec::new();
        while i < self.d.len() && !white(self.d[i]) && !delim(self.d[i]) { let c = self.d[i]; if c == b'#' && i + 2 < self.d.len() { if let (Some(a), Some(b)) = (hexv(self.d[i + 1]), hexv(self.d[i + 2])) { o.push(a << 4 | b); i += 3; continue; } } o.push(c); i += 1; }
        self.i = i; String::from_utf8(o).unwrap_or_else(|e| e.into_bytes().iter().map(|&b| b as char).collect())
    }
    /// None: hết dữ liệu. dep: chống lồng quá sâu; refs: nhận dạng "12 0 R"
    pub fn next(&mut self, dep: u32, refs: bool) -> Option<Ob> {
        self.skip(); let c = *self.d.get(self.i)?;
        Some(match c {
            b'0'..=b'9' | b'+' | b'-' | b'.' => {
                let Some(v) = self.number() else { self.i += 1; return Some(Ob::Nil) };
                if refs && v >= 0.0 && v.fract() == 0.0 && c.is_ascii_digit() {
                    let at = self.i; self.skip();
                    if self.d.get(self.i).map_or(false, |c| c.is_ascii_digit()) { if self.number().is_some() { self.skip(); if self.d.get(self.i) == Some(&b'R') && self.d.get(self.i + 1).map_or(true, |&c| white(c) || delim(c)) { self.i += 1; return Some(Ob::Ref(v as u32)); } } }
                    self.i = at;
                }
                Ob::Num(v)
            }
            b'(' => Ob::Str(Rc::new(self.string())),
            b'/' => Ob::Name(self.namev().into()),
            b'<' if self.d.get(self.i + 1) == Some(&b'<') => {
                self.i += 2; let mut m = Dict::new(); if dep > 60 { return None; }
                loop {
                    self.skip(); match self.d.get(self.i) { None => break, Some(b'>') => { self.i += if self.d.get(self.i + 1) == Some(&b'>') { 2 } else { 1 }; break; } Some(b'/') => { let k = self.namev(); self.skip(); if self.d.get(self.i) == Some(&b'>') { continue; } let Some(v) = self.next(dep + 1, refs) else { break }; m.insert(k, v); }
                        _ => { if matches!(self.next(dep + 1, refs), None | Some(Ob::Op(_))) { break; } } }
                }
                Ob::Dict(Rc::new(m))
            }
            b'<' => Ob::Str(Rc::new(self.hex())),
            b'[' | b'{' => {
                self.i += 1; let e = if c == b'[' { b']' } else { b'}' }; let mut a = Vec::new(); if dep > 60 { return None; }
                loop { self.skip(); match self.d.get(self.i) { None => break, Some(&q) if q == e => { self.i += 1; break; } _ => match self.next(dep + 1, refs) { None => break, Some(v) => a.push(v) } } }
                Ob::Arr(Rc::new(a))
            }
            b')' | b'>' | b']' | b'}' => { self.i += 1; Ob::Nil }
            _ => {
                let s = self.i; while self.i < self.d.len() && !white(self.d[self.i]) && !delim(self.d[self.i]) { self.i += 1; } let w = &self.d[s..self.i];
                match w { b"true" => Ob::Bool(true), b"false" => Ob::Bool(false), b"null" => Ob::Nil, _ => { let mut v = 0u32; for &b in w.iter().take(4) { v = v << 8 | b as u32; } if w.len() > 4 { v = v.wrapping_mul(31).wrapping_add(w.len() as u32) | 0x8000_0000; } Ob::Op(v) } }
            }
        })
    }
}
/// Từ khoá dài hơn 4 chữ (obj ngắn hơn): băm giống như trong Lex
pub fn key(w: &[u8]) -> u32 { let mut v = 0u32; for &b in w.iter().take(4) { v = v << 8 | b as u32; } if w.len() > 4 { v = v.wrapping_mul(31).wrapping_add(w.len() as u32) | 0x8000_0000; } v }

#[derive(Clone, Copy)]
enum Ent { At(usize), In(u32, u32) }
struct Crypt { key: Vec<u8>, aes: bool, off: bool, meta: bool }
pub struct Doc { d: Vec<u8>, x: HashMap<u32, Ent>, pub tr: Dict, memo: RefCell<HashMap<u32, Ob>>, packs: RefCell<HashMap<u32, Rc<(Vec<u8>, Vec<(u32, usize)>)>>>, busy: RefCell<Vec<u32>>, cr: Option<Crypt> }

fn find(d: &[u8], w: &[u8], from: usize) -> Option<usize> { if from >= d.len() { return None; } d[from..].windows(w.len()).position(|q| q == w).map(|p| p + from) }
fn rfind(d: &[u8], w: &[u8]) -> Option<usize> { d.windows(w.len()).rposition(|q| q == w) }

/// Luồng sau khi giải: dữ liệu, và kiểu ảnh còn nén (DCT, CCF, JPX, JBIG2) cùng tham số
pub struct Raw { pub d: Vec<u8>, pub img: Option<(String, Dict)> }

impl Doc {
    /// pw: mật khẩu (UTF-8), của người dùng hay của chủ tệp đều được. Err(true): thiếu hoặc sai mật khẩu
    pub fn open(d: Vec<u8>, pw: &str) -> Result<Doc, bool> {
        let h = find(&d[..d.len().min(4096)], b"%PDF-", 0).ok_or(false)?; let d = if h > 0 { d[h..].to_vec() } else { d };
        let mut s = Doc { d, x: HashMap::new(), tr: Dict::new(), memo: Default::default(), packs: Default::default(), busy: Default::default(), cr: None };
        let ok = rfind(&s.d, b"startxref").and_then(|p| Lex::new(&s.d, p + 9).next(0, false)).and_then(|v| v.num()).map_or(false, |p| s.chain(p as usize));
        if ok { s.crypt(pw)?; s.wipe(); } if !ok || !s.pages_ok() { s.rebuild(); if s.cr.is_none() { s.crypt(pw)?; } s.wipe(); }
        if !s.pages_ok() { s.rebuild(); if !s.pages_ok() { return Err(false); } }
        Ok(s)
    }
    fn wipe(&self) { self.memo.borrow_mut().clear(); self.packs.borrow_mut().clear(); }
    fn pages_ok(&self) -> bool { let r = self.get(&self.tr, "Root"); let p = self.dict(&r).map(|r| self.get(r, "Pages")); p.map_or(false, |p| self.dict(&p).map_or(false, |p| !self.get(p, "Kids").is_nil())) }
    fn chain(&mut self, start: usize) -> bool {
        let mut todo = vec![start]; let mut seen = Vec::new();
        while let Some(p) = todo.pop() {
            if seen.contains(&p) || p >= self.d.len() || seen.len() > 4000 { continue; } seen.push(p);
            let mut q = p; while q < self.d.len() && white(self.d[q]) { q += 1; }
            if self.d[q..].starts_with(b"xref") {
                let mut add: Vec<(u32, Ent)> = Vec::new(); let tr;
                { let mut l = Lex::new(&self.d, q + 4);
                    loop {
                        l.skip(); if l.d[l.i.min(l.d.len())..].starts_with(b"trailer") { l.i += 7; break; }
                        let (Some(Ob::Num(a)), Some(Ob::Num(n))) = (l.next(0, false), l.next(0, false)) else { return false };
                        for k in 0..n as u32 { let (Some(Ob::Num(o)), Some(_), Some(Ob::Op(t))) = (l.next(0, false), l.next(0, false), l.next(0, false)) else { return false }; if t == op("n") && o > 0.0 { add.push((a as u32 + k, Ent::At(o as usize))); } }
                    }
                    tr = match l.next(0, true) { Some(Ob::Dict(d)) => d, _ => return false }; }
                for (k, e) in add { self.x.entry(k).or_insert(e); }
                if let Some(v) = tr.get("Prev").and_then(|v| v.num()) { todo.push(v as usize); }
                if let Some(v) = tr.get("XRefStm").and_then(|v| v.num()) { todo.push(v as usize); }
                for (k, v) in tr.iter() { self.tr.entry(k.clone()).or_insert(v.clone()); }
            } else {
                let Some((_, Ob::Stream(st))) = self.read_at(q) else { return false }; let r = self.stream(&st).d;
                let nums = |k: &str| match st.d.get(k) { Some(Ob::Arr(a)) => a.iter().filter_map(|v| v.num()).map(|v| v as usize).collect::<Vec<_>>(), _ => vec![] };
                let w = nums("W"); if w.len() < 3 || w.iter().any(|&v| v > 8) { return false; } let mut ix = nums("Index"); if ix.len() < 2 { ix = vec![0, st.d.get("Size").and_then(|v| v.num()).unwrap_or(0.0) as usize]; }
                let row = w[0] + w[1] + w[2]; if row == 0 { return false; } let mut o = 0;
                for c in ix.chunks(2) { if c.len() < 2 { break; } for k in 0..c[1] {
                    if o + row > r.len() { break; } let f = |a: usize, n: usize| r[a..a + n].iter().fold(0usize, |s, &b| s << 8 | b as usize);
                    let t = if w[0] == 0 { 1 } else { f(o, w[0]) }; let (a, b) = (f(o + w[0], w[1]), f(o + w[0] + w[1], w[2])); o += row; let id = (c[0] + k) as u32;
                    match t { 1 => { self.x.entry(id).or_insert(Ent::At(a)); } 2 => { self.x.entry(id).or_insert(Ent::In(a as u32, b as u32)); } _ => {} }
                } }
                if let Some(v) = st.d.get("Prev").and_then(|v| v.num()) { todo.push(v as usize); }
                for (k, v) in st.d.iter() { self.tr.entry(k.clone()).or_insert(v.clone()); }
            }
        }
        !self.x.is_empty()
    }
    /// Dò "số số obj" khắp tệp
    fn rebuild(&mut self) {
        self.x.clear(); self.memo.borrow_mut().clear(); self.packs.borrow_mut().clear(); let mut packs = Vec::new(); let mut tr = std::mem::take(&mut self.tr); let mut i = 0;
        while let Some(p) = find(&self.d, b"obj", i) {
            i = p + 3; if p >= 3 && &self.d[p - 3..p] == b"end" { continue; }
            let mut q = p; let back = |q: &mut usize, f: fn(u8) -> bool| { let a = *q; while *q > 0 && f(self.d[*q - 1]) { *q -= 1; } a > *q };
            back(&mut q, white); if !back(&mut q, |c| c.is_ascii_digit()) || !back(&mut q, white) || !back(&mut q, |c| c.is_ascii_digit()) { continue; }
            let Some(Ob::Num(n)) = Lex::new(&self.d, q).next(0, false) else { continue }; self.x.insert(n as u32, Ent::At(q));
            let mut l = Lex::new(&self.d, p + 3); if let Some(Ob::Dict(m)) = l.next(0, true) { match m.get("Type").and_then(|t| t.name()) { Some("ObjStm") => packs.push(n as u32), Some("Catalog") => { tr.insert("Root".into(), Ob::Ref(n as u32)); } Some("XRef") => { if let Some(e) = m.get("Encrypt") { tr.insert("Encrypt".into(), e.clone()); if let Some(v) = m.get("ID") { tr.insert("ID".into(), v.clone()); } } } _ => {} } i = i.max(l.i); }
        }
        let mut i = 0; while let Some(p) = find(&self.d, b"trailer", i) { i = p + 7; if let Some(Ob::Dict(m)) = Lex::new(&self.d, i).next(0, true) { for (k, v) in m.iter() { if k != "Root" || !tr.contains_key("Root") { tr.insert(k.clone(), v.clone()); } } } }
        self.tr = tr; for n in packs { if let Some(k) = self.pack(n) { for (j, (id, _)) in k.1.iter().enumerate() { self.x.insert(*id, Ent::In(n, j as u32)); } } }
        if self.dict(&self.get(&self.tr, "Root")).is_none() { let ids: Vec<u32> = self.x.keys().copied().collect(); for id in ids { let o = self.obj(id); if self.dict(&o).map_or(false, |m| self.get(m, "Type").name() == Some("Catalog")) { self.tr.insert("Root".into(), Ob::Ref(id)); } } }
    }
    fn read_at(&self, p: usize) -> Option<(u32, Ob)> {
        let mut l = Lex::new(&self.d, p); let id = l.next(0, false)?.num()? as u32; let gen = l.next(0, false)?.num()? as u32; if !matches!(l.next(0, false)?, Ob::Op(o) if o == op("obj")) { return None; }
        let o = l.next(0, true)?; let Ob::Dict(m) = &o else { return Some((id, self.dec(o, (id, gen)))) };
        l.skip(); if !self.d[l.i.min(self.d.len())..].starts_with(b"stream") { return Some((id, self.dec(o, (id, gen)))); }
        let mut a = l.i + 6; if self.d.get(a) == Some(&13) { a += 1; } if self.d.get(a) == Some(&10) { a += 1; }
        let n = self.get(m, "Length").num().unwrap_or(-1.0); let good = |b: usize| { let mut l = Lex::new(&self.d, b); l.skip(); b <= self.d.len() && self.d[l.i.min(self.d.len())..].starts_with(b"endstream") };
        let b = if n >= 0.0 && good(a + n as usize) { a + n as usize } else { let mut e = find(&self.d, b"endstream", a).unwrap_or(self.d.len()); if e > a && self.d[e - 1] == 10 { e -= 1; } if e > a && self.d[e - 1] == 13 { e -= 1; } e };
        let md = match self.dec(o.clone(), (id, gen)) { Ob::Dict(m) => (*m).clone(), _ => Dict::new() };
        Some((id, Ob::Stream(Rc::new(Strm { d: md, a: a.min(b), b, id: (id, gen), own: None }))))
    }
    fn pack(&self, n: u32) -> Option<Rc<(Vec<u8>, Vec<(u32, usize)>)>> {
        if let Some(p) = self.packs.borrow().get(&n) { return Some(p.clone()); }
        if !matches!(self.x.get(&n), Some(Ent::At(_))) { return None; } let Ob::Stream(s) = self.obj(n) else { return None }; let d = self.stream(&s).d; let first = self.get(&s.d, "First").num()? as usize; let c = self.get(&s.d, "N").num()? as usize;
        let mut l = Lex::new(&d, 0); let mut v = Vec::new(); for _ in 0..c.min(1 << 20) { let (Some(Ob::Num(a)), Some(Ob::Num(b))) = (l.next(0, false), l.next(0, false)) else { break }; v.push((a as u32, first + b as usize)); }
        let r = Rc::new((d, v)); self.packs.borrow_mut().insert(n, r.clone()); Some(r)
    }
    pub fn obj(&self, id: u32) -> Ob {
        if let Some(o) = self.memo.borrow().get(&id) { return o.clone(); }
        if self.busy.borrow().contains(&id) || self.busy.borrow().len() > 100 { return Ob::Nil; } self.busy.borrow_mut().push(id);
        let o = match self.x.get(&id) {
            Some(&Ent::At(p)) => match self.read_at(p) { Some((n, o)) if n == id => o, _ => Ob::Nil },
            Some(&Ent::In(n, k)) => self.pack(n).and_then(|p| { let e = p.1.get(k as usize).filter(|e| e.0 == id).or_else(|| p.1.iter().find(|e| e.0 == id))?; Lex::new(&p.0, e.1).next(0, true) }).unwrap_or(Ob::Nil),
            None => Ob::Nil,
        };
        self.busy.borrow_mut().pop(); self.memo.borrow_mut().insert(id, o.clone()); o
    }
    pub fn res(&self, o: &Ob) -> Ob { let mut o = o.clone(); for _ in 0..20 { match o { Ob::Ref(n) => o = self.obj(n), _ => return o } } Ob::Nil }
    pub fn get(&self, d: &Dict, k: &str) -> Ob { d.get(k).map_or(Ob::Nil, |v| self.res(v)) }
    pub fn dict<'a>(&self, o: &'a Ob) -> Option<&'a Dict> { match o { Ob::Dict(d) => Some(d), Ob::Stream(s) => Some(&s.d), _ => None } }
    pub fn nums(&self, o: &Ob) -> Vec<f64> { match self.res(o) { Ob::Arr(a) => a.iter().map(|v| self.res(v).num().unwrap_or(0.0)).collect(), _ => vec![] } }
    pub fn numk(&self, d: &Dict, k: &str) -> Vec<f64> { d.get(k).map_or(vec![], |v| self.nums(v)) }

    /* ---------- luồng ---------- */
    pub fn stream(&self, s: &Strm) -> Raw {
        let mut d: Vec<u8> = match &s.own { Some(v) => v.clone(), None => { let r = &self.d[s.a..s.b.min(self.d.len())]; match &self.cr { Some(c) if !c.off && s.id.0 > 0 && !matches!(s.d.get("Type").and_then(|t| t.name()), Some("XRef")) && (c.meta || s.d.get("Type").and_then(|t| t.name()) != Some("Metadata")) => c.run(r, s.id), _ => r.to_vec() } } };
        let one = |o: Ob| match o { Ob::Nil => vec![], Ob::Arr(a) => a.iter().map(|v| self.res(v)).collect(), v => vec![v] };
        let g = |a: &str, b: &str| { let v = self.get(&s.d, a); if v.is_nil() { self.get(&s.d, b) } else { v } };
        let (fs, ps) = (one(g("Filter", "F")), one(g("DecodeParms", "DP")));
        for (i, f) in fs.iter().enumerate() {
            let p: Dict = ps.get(i).and_then(|p| self.dict(p)).cloned().unwrap_or_default(); let pn = |k: &str, z: f64| self.get(&p, k).num().unwrap_or(z);
            match f.name().unwrap_or("") {
                "FlateDecode" | "Fl" => { d = crate::unz::inflate(&d, 1 << 30); d = predict(d, pn("Predictor", 1.0) as u32, pn("Colors", 1.0) as usize, pn("BitsPerComponent", 8.0) as usize, pn("Columns", 1.0) as usize); }
                "LZWDecode" | "LZW" => { d = crate::unz::lzw(&d, pn("EarlyChange", 1.0) as usize & 1, 1 << 30); d = predict(d, pn("Predictor", 1.0) as u32, pn("Colors", 1.0) as usize, pn("BitsPerComponent", 8.0) as usize, pn("Columns", 1.0) as usize); }
                "ASCII85Decode" | "A85" => d = a85(&d),
                "ASCIIHexDecode" | "AHx" => { let mut l = Lex::new(&d, 0); l.i = usize::MAX; let mut o = Vec::new(); let mut h = None; for &c in &d { if c == b'>' { break; } if let Some(v) = hexv(c) { match h.take() { None => h = Some(v), Some(a) => o.push(a << 4 | v) } } } if let Some(a) = h { o.push(a << 4); } let _ = l; d = o; }
                "RunLengthDecode" | "RL" => { let mut o = Vec::new(); let mut k = 0; while k < d.len() && d[k] != 128 { let n = d[k] as usize; k += 1; if n < 128 { let e = (k + n + 1).min(d.len()); o.extend_from_slice(&d[k..e]); k = e; } else if k < d.len() { for _ in 0..257 - n { o.push(d[k]); } k += 1; } } d = o; }
                "Crypt" => {}
                n => return Raw { d, img: Some((n.to_string(), p)) },
            }
        }
        Raw { d, img: None }
    }
    /// Luồng nằm ngay trong nội dung trang (ảnh BI … EI)
    pub fn inline(d: Dict, data: Vec<u8>) -> Strm { Strm { d, a: 0, b: 0, id: (0, 0), own: Some(data) } }

    /* ---------- mã hoá ---------- */
    fn dec(&self, o: Ob, id: (u32, u32)) -> Ob {
        let Some(c) = &self.cr else { return o }; if c.off { return o; }
        match o { Ob::Str(s) => Ob::Str(Rc::new(c.run(&s, id))), Ob::Arr(a) => Ob::Arr(Rc::new(a.iter().map(|v| self.dec(v.clone(), id)).collect())), Ob::Dict(d) => Ob::Dict(Rc::new(d.iter().map(|(k, v)| (k.clone(), self.dec(v.clone(), id))).collect())), v => v }
    }
    fn crypt(&mut self, pw: &str) -> Result<(), bool> {
        let e = self.get(&self.tr, "Encrypt"); let Some(e) = self.dict(&e) else { return Ok(()) };
        let n = |k: &str, z: f64| self.get(e, k).num().unwrap_or(z); let (v, r) = (n("V", 0.0) as i32, n("R", 2.0) as i32); if !(1..=5).contains(&v) || self.get(e, "Filter").name() != Some("Standard") { return Err(true); }
        let s = |k: &str| if let Ob::Str(s) = self.get(e, k) { s.to_vec() } else { vec![] }; let (o, u) = (s("O"), s("U")); if o.len() < 32 || u.len() < 16 { return Err(true); }
        let meta = !matches!(self.get(e, "EncryptMetadata"), Ob::Bool(false));
        // PDF 2.0 (và bản 5 của Adobe): khoá 256 bit nằm trong UE, OE
        if v == 5 {
            let (ue, oe) = (s("UE"), s("OE")); if o.len() < 48 || u.len() < 48 || ue.len() < 32 || oe.len() < 32 { return Err(false); } let h = Sha::new(); let pb = &pw.as_bytes()[..pw.len().min(127)]; let uk = &u[..48];
            let (k, x) = if h.pdf(r, pb, &u[32..40], &[]) == u[..32] { (h.pdf(r, pb, &u[40..48], &[]), ue) } else if h.pdf(r, pb, &o[32..40], uk) == o[..32] { (h.pdf(r, pb, &o[40..48], uk), oe) } else { return Err(true) };
            let nm = self.get(e, "StmF"); let off = match self.get(e, "CF") { Ob::Dict(c) => self.dict(&self.get(&c, nm.name().unwrap_or("Identity"))).map_or(true, |c| self.get(c, "CFM").name() != Some("AESV3")), _ => true };
            self.cr = Some(Crypt { key: aes_dec(&k, &[0; 16], &x[..32]), aes: true, off, meta }); return Ok(());
        }
        let id = match self.get(&self.tr, "ID") { Ob::Arr(a) => match a.first().map(|v| self.res(v)) { Some(Ob::Str(s)) => s.to_vec(), _ => vec![] }, _ => vec![] };
        let (mut aes, mut off, mut len) = (false, false, if v == 1 { 5 } else { (n("Length", 40.0) as usize / 8).clamp(5, 16) });
        if v == 4 { len = 16; let cf = self.get(e, "CF"); let nm = self.get(e, "StmF"); let nm = nm.name().unwrap_or("Identity").to_string(); if nm == "Identity" { off = true; } else if let Some(c) = self.dict(&cf).map(|c| self.get(c, &nm)) { if let Some(c) = self.dict(&c) { match self.get(c, "CFM").name() { Some("AESV2") => aes = true, Some("V2") => {} _ => off = true } } } }
        const PAD: [u8; 32] = [0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08, 0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A];
        let pad = |p: &[u8]| -> Vec<u8> { p.iter().chain(&PAD).take(32).copied().collect() }; let pv = (n("P", 0.0) as i64 as i32).to_le_bytes();
        let user = |p: &[u8]| -> Option<Vec<u8>> {
            let mut m = p.to_vec(); m.extend_from_slice(&o[..32]); m.extend_from_slice(&pv); m.extend_from_slice(&id); if r >= 4 && !meta { m.extend_from_slice(&[255; 4]); }
            let mut k = md5(&m).to_vec(); if r >= 3 { for _ in 0..50 { k = md5(&k[..len]).to_vec(); } } k.truncate(len);
            let ok = if r == 2 { rc4(&k, &PAD) == u[..32.min(u.len())] } else { let mut m = PAD.to_vec(); m.extend_from_slice(&id); let mut x = md5(&m).to_vec(); for i in 0..20u8 { let q: Vec<u8> = k.iter().map(|b| b ^ i).collect(); x = rc4(&q, &x); } x[..16] == u[..16] }; if ok { Some(k) } else { None }
        };
        // mật khẩu chủ tệp mở ra mật khẩu người dùng cất trong O
        let owner = |p: &[u8]| -> Option<Vec<u8>> { let mut k = md5(p).to_vec(); if r >= 3 { for _ in 0..50 { k = md5(&k[..len]).to_vec(); } } k.truncate(len); let mut x = o[..32].to_vec(); for i in (0..if r == 2 { 1 } else { 20u8 }).rev() { let q: Vec<u8> = k.iter().map(|b| b ^ i).collect(); x = rc4(&q, &x); } user(&x) };
        let lat: Vec<u8> = pw.chars().map(|c| if (c as u32) < 256 { c as u8 } else { b'?' }).collect(); let k = [&lat[..], pw.as_bytes()].iter().find_map(|p| { let p = pad(p); user(&p).or_else(|| owner(&p)) }); let Some(k) = k else { return Err(true) };
        self.cr = Some(Crypt { key: k, aes, off, meta }); Ok(())
    }

    /* ---------- trang ---------- */
    /// Danh sách trang, thuộc tính thừa kế đã chép xuống
    pub fn pages(&self) -> Vec<Dict> {
        let mut out = Vec::new(); let mut seen = Vec::new(); let r = self.get(&self.tr, "Root"); if let Some(r) = self.dict(&r) { if let Some(p) = r.get("Pages") { self.walk(p, &Dict::new(), &mut out, &mut seen, 0); } } out
    }
    fn walk(&self, o: &Ob, up: &Dict, out: &mut Vec<Dict>, seen: &mut Vec<u32>, dep: u32) {
        if dep > 60 || out.len() > 20000 { return; } if let Ob::Ref(n) = o { if seen.contains(n) { return; } if dep < 8 { seen.push(*n); } }
        let v = self.res(o); let Some(d) = self.dict(&v) else { return }; let mut m = d.clone(); for k in ["Resources", "MediaBox", "CropBox", "Rotate"] { if !m.contains_key(k) { if let Some(v) = up.get(k) { m.insert(k.into(), v.clone()); } } }
        if let Ob::Arr(k) = self.get(d, "Kids") { for c in k.iter() { self.walk(c, &m, out, seen, dep + 1); } } else { out.push(m); }
    }
}

fn a85(d: &[u8]) -> Vec<u8> {
    let mut o = Vec::with_capacity(d.len() * 4 / 5); let (mut v, mut n) = (0u32, 0);
    for &c in d { match c { b'~' => break, b'z' if n == 0 => o.extend_from_slice(&[0; 4]), b'!'..=b'u' => { v = v.wrapping_mul(85).wrapping_add((c - b'!') as u32); n += 1; if n == 5 { o.extend_from_slice(&v.to_be_bytes()); v = 0; n = 0; } } _ => {} } }
    if n > 1 { for _ in n..5 { v = v.wrapping_mul(85).wrapping_add(84); } o.extend_from_slice(&v.to_be_bytes()[..n - 1]); } o
}
fn predict(mut d: Vec<u8>, p: u32, colors: usize, bpc: usize, cols: usize) -> Vec<u8> {
    if p < 2 || colors == 0 || colors > 32 || bpc == 0 || bpc > 16 || cols == 0 || cols > 1 << 24 { return d; } let row = (colors * bpc * cols + 7) / 8; let bp = ((colors * bpc) / 8).max(1);
    if p == 2 { if bpc == 8 { for r in d.chunks_mut(row) { for i in bp..r.len() { r[i] = r[i].wrapping_add(r[i - bp]); } } } else if bpc == 16 { for r in d.chunks_mut(row) { let mut i = bp; while i + 1 < r.len() { let v = u16::from_be_bytes([r[i], r[i + 1]]).wrapping_add(u16::from_be_bytes([r[i - bp], r[i - bp + 1]])); r[i..i + 2].copy_from_slice(&v.to_be_bytes()); i += 2; } } } return d; }
    let mut o = vec![0u8; (d.len() / (row + 1) + 1) * row]; let mut n = 0; let mut prev = vec![0u8; row]; let mut cur = vec![0u8; row];
    for r in d.chunks(row + 1) {
        if r.len() < 2 { break; } let t = r[0]; let s = &r[1..]; cur[..s.len()].copy_from_slice(s); cur[s.len()..].fill(0);
        match t {
            1 => for i in bp..row { cur[i] = cur[i].wrapping_add(cur[i - bp]); },
            2 => for i in 0..row { cur[i] = cur[i].wrapping_add(prev[i]); },
            3 => for i in 0..row { let a = if i >= bp { cur[i - bp] as u32 } else { 0 }; cur[i] = cur[i].wrapping_add(((a + prev[i] as u32) / 2) as u8); },
            4 => for i in 0..row { let (a, c) = if i >= bp { (cur[i - bp] as i32, prev[i - bp] as i32) } else { (0, 0) }; let b = prev[i] as i32; let q = a + b - c; let (x, y, z) = ((q - a).abs(), (q - b).abs(), (q - c).abs()); cur[i] = cur[i].wrapping_add(if x <= y && x <= z { a } else if y <= z { b } else { c } as u8); },
            _ => {}
        }
        o[n..n + s.len()].copy_from_slice(&cur[..s.len()]); n += s.len(); prev.copy_from_slice(&cur);
    }
    o.truncate(n); o
}

impl Crypt {
    fn run(&self, d: &[u8], id: (u32, u32)) -> Vec<u8> {
        if self.key.len() == 32 { return aes_cbc(&self.key, d); } let mut k = self.key.clone(); k.extend_from_slice(&id.0.to_le_bytes()[..3]); k.extend_from_slice(&id.1.to_le_bytes()[..2]); if self.aes { k.extend_from_slice(b"sAlT"); }
        let n = (self.key.len() + 5).min(16); let h = md5(&k); if self.aes { aes_cbc(&h[..n], d) } else { rc4(&h[..n], d) }
    }
}
fn rc4(k: &[u8], d: &[u8]) -> Vec<u8> {
    let mut s: [u8; 256] = std::array::from_fn(|i| i as u8); let mut j = 0u8; for i in 0..256 { j = j.wrapping_add(s[i]).wrapping_add(k[i % k.len()]); s.swap(i, j as usize); }
    let (mut i, mut j) = (0u8, 0u8); d.iter().map(|b| { i = i.wrapping_add(1); j = j.wrapping_add(s[i as usize]); s.swap(i as usize, j as usize); b ^ s[s[i as usize].wrapping_add(s[j as usize]) as usize] }).collect()
}
fn md5(d: &[u8]) -> [u8; 16] {
    const S: [u32; 16] = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]; let k: [u32; 64] = std::array::from_fn(|i| (((i + 1) as f64).sin().abs() * 4294967296.0) as u32);
    let mut m = d.to_vec(); m.push(128); while m.len() % 64 != 56 { m.push(0); } m.extend_from_slice(&(d.len() as u64 * 8).to_le_bytes()); let mut h = [0x67452301u32, 0xefcdab89, 0x98badcfe, 0x10325476];
    for c in m.chunks(64) {
        let w: [u32; 16] = std::array::from_fn(|i| u32::from_le_bytes([c[i * 4], c[i * 4 + 1], c[i * 4 + 2], c[i * 4 + 3]])); let [mut a, mut b, mut e, mut f] = h;
        for i in 0..64 { let (q, g) = match i / 16 { 0 => ((b & e) | (!b & f), i), 1 => ((f & b) | (!f & e), (5 * i + 1) % 16), 2 => (b ^ e ^ f, (3 * i + 5) % 16), _ => (e ^ (b | !f), (7 * i) % 16) };
            let t = f; f = e; e = b; b = b.wrapping_add(a.wrapping_add(q).wrapping_add(k[i]).wrapping_add(w[g]).rotate_left(S[i / 16 * 4 + i % 4])); a = t; }
        h = [h[0].wrapping_add(a), h[1].wrapping_add(b), h[2].wrapping_add(e), h[3].wrapping_add(f)];
    }
    let mut o = [0; 16]; for i in 0..4 { o[i * 4..i * 4 + 4].copy_from_slice(&h[i].to_le_bytes()); } o
}
