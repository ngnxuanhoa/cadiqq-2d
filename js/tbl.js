/* CADIQQ - Bảng (ACAD_TABLE) và trường tự động (FIELD) của AutoCAD: giữ lại để ghi ra tệp.
   Đọc, đổi giữa dạng cũ và dạng nội dung, mã hoá: Rust (rust/dwgread/src/tbl.rs, tbc.rs). Ở đây (JS) chỉ gắn dữ liệu đó vào đối tượng của bản vẽ và trả lại cho bộ ghi, không có tính toán hình học.
     e.tb  = { s: 't:kiểu', o: [mã, giá trị…] dạng cũ, c?: dạng nội dung, f?: { handle: trường }, sg: dấu vết khối *T } — bảng vẽ bằng khối *T như một INSERT
     e.fld = { t: chữ lúc đọc, f: trường } — TEXT, MTEXT, ATTDEF, MLEADER (chữ là e.tx.s); e.af = { TAG: { t, f } } — thuộc tính của khối
     trường = { g: [mã, giá trị…], k?: [trường con], x?: XDATA }
     doc.keep.tbs = [{ n, o, m? }] kiểu bảng; doc.keep.lks = [{ n, o }] liên kết dữ liệu (DATALINK: bảng lấy số liệu từ Excel); ô đang liên kết: mã 92 = 1, 340 = 'd:tên', 93, 94, 96 trong nội dung
   Chỗ trỏ tới thứ khác ghi bằng tên: s: kiểu chữ, l: kiểu nét, b: khối, a: ATTDEF của khối, t: kiểu bảng, d: liên kết dữ liệu, f: trường, e: đối tượng (handle của tệp gốc, tra ở doc.keep.xh); '0' = không có.
   Sửa chữ thì bỏ trường của chữ đó; sửa khối của bảng, phóng hay lật bảng thì ghi bảng thành INSERT. */
(function (CAD) {
  'use strict';
  const U = (s) => String(s == null ? '' : s).trim().toUpperCase();
  const isH = (c) => c >= 320 && c < 370;
  const textOf = (e) => (e.type === 'mleader' ? String((e.tx && e.tx.s) || '') : e.type === 'attdef' ? String(e.def == null ? '' : e.def) : String(e.text == null ? '' : e.text)) + (e.type !== 'mleader' && e.mt && e.mt.s ? '\x01' + e.mt.s : '');
  /** Mọi trường trong cây */
  const walk = (t, f) => { f(t); for (const k of t.k || []) walk(k, f); };
  const refs = (t, f) => walk(t, (q) => { for (let i = 0; i < q.g.length; i += 2) if (isH(q.g[i]) && /^e:/.test(q.g[i + 1])) f(q.g[i + 1].slice(2)); });

  /** Khối *T đã xoay sẵn góc a: nét kẻ song song với trục của bảng đã xoay (không có nét thì xét chữ) */
  const turned = (L, a) => { let y = 0, n = 0; for (const e of L) { let t; if (e.type === 'line') t = Math.atan2(e.p2.y - e.p1.y, e.p2.x - e.p1.x); else if (e.type === 'text' && !L.some((x) => x.type === 'line')) t = e.rot || 0; else continue; const d = (v) => Math.abs(Math.sin(2 * v)); if (d(t - a) < d(t) - 1e-9) y++; else if (d(t) < d(t - a) - 1e-9) n++; } return y > n || (y === n && L.some((e) => e.type === 'text' && Math.abs(Math.sin(((e.rot || 0) - a) / 2)) < 1e-6)); };
  const Tbl = {
    /** Đối tượng của khối *T xoay quanh gốc; trường của chữ giữ nguyên */
    turn(L, a) { if (!a) return L; const m = CAD.M.rotate({ x: 0, y: 0 }, a); return L.map((e) => { const x = CAD.E.transform(CAD.E.clone(e), m); if (e.fld) x.fld = e.fld; if (e.af) x.af = e.af; return x; }); },
    /** Khối *T còn được chèn như khối thường */
    shared(doc) { const s = new Set(); for (const L of [doc.model, ...doc.layouts.map((l) => l.ents), ...Object.values(doc.blocks).map((b) => b.ents || [])]) for (const e of L) if (e.type === 'insert' && /^\*T/i.test(e.name || '') && !(e.tb && Tbl.intact(e, doc))) s.add(U(e.name)); return s; },
    std: () => std(), U, isH, textOf, walk, refs,
    /** Kết quả của bộ đọc → { t: bảng, f: trường, s: kiểu bảng, refs } (null khi không có) */
    read(r) {
      if (!r.tbj) return null; let j; try { j = JSON.parse(r.tbj); } catch (e) { return null; }
      const T = { t: new Map(Object.entries(j.t)), f: new Map(), a: new Map(), s: j.s, l: j.l || [], refs: new Set(), got: [], rot: [] };
      for (const [k, v] of Object.entries(j.f)) { const i = k.indexOf('/'); if (i < 0) T.f.set(k, v); else { const h = k.slice(0, i); if (!T.a.has(h)) T.a.set(h, []); T.a.get(h).push([U(k.slice(i + 1)), v]); } refs(v, (h) => T.refs.add(h)); }
      for (const t of T.t.values()) for (const v of Object.values(t.f || {})) refs(v, (h) => T.refs.add(h));
      for (const q of T.l) for (let i = 0; i < q.o.length; i += 2) if (isH(q.o[i]) && /^e:/.test(q.o[i + 1])) T.refs.add(q.o[i + 1].slice(2));
      return T;
    },
    /** Gắn vào đối tượng vừa đọc có handle hh */
    attach(T, hh, e) {
      if (!e) return; const t = T.t.get(hh), f = T.f.get(hh), a = T.a.get(hh);
      if (t && e.type === 'insert') { e.tb = { s: t.s, o: t.o }; if (t.c) e.tb.c = t.c; if (t.f) e.tb.f = t.f; if (t.a) { e.rot = (e.rot || 0) + t.a; T.rot.push([e, t.a]); } T.got.push(e); }
      if (f && (e.type === 'text' || e.type === 'mtext' || e.type === 'attdef' || (e.type === 'mleader' && e.tx))) e.fld = { t: textOf(e), f };
      if (a && e.type === 'insert') T.got.push([e, a]);
    },
    /** Sau khi đọc xong mọi khối: dấu vết của khối *T, chữ của thuộc tính, kiểu bảng */
    done(T, doc) {
      for (const [e, a] of T.rot) { const b = doc.blocks[U(e.name)]; if (b && !b._tr && turned(b.ents, a)) { b.ents = Tbl.turn(b.ents, -a); b._tr = true; } } for (const [e] of T.rot) { const b = doc.blocks[U(e.name)]; if (b) delete b._tr; } // góc xoay nằm trong khối *T: đưa về đối tượng
      for (const q of T.got) {
        if (!Array.isArray(q)) { const b = doc.blocks[U(q.name)]; if (b) q.tb.sg = CAD.Blocks.geomSig(b); else delete q.tb; continue; }
        const [e, L] = q, at = CAD.Blocks.attribs(e, doc); for (const [n, f] of L) { const x = at.find(({ a }) => U(a.tag) === n); if (x) (e.af || (e.af = {}))[n] = { t: textOf(x.t), f }; }
      }
      if (T.s.length) doc.keep = Object.assign({}, doc.keep, { tbs: T.s }); if (T.l.length) doc.keep = Object.assign({}, doc.keep, { lks: T.l });
    },
    /** Bảng còn nguyên như lúc đọc (chỉ dời, xoay) */
    intact(e, doc) { const one = (v) => v == null || Math.abs(v - 1) < 1e-9, b = doc.blocks[U(e.name)]; return !!(e.tb && e.tb.sg && b && one(e.sx) && one(e.sy) && !e.clip && !e.o3 && CAD.Blocks.geomSig(b) === e.tb.sg); },
    /** Khối nằm trong các ô của bảng */
    blocks(e) { const o = e.tb && e.tb.o, L = []; if (o) for (let i = 0; i < o.length; i += 2) if (o[i] === 340 && /^b:/.test(o[i + 1])) L.push(o[i + 1].slice(2)); return L; },
    /** Dán sang bản vẽ khác: trường trỏ tới đối tượng của bản vẽ cũ không còn nghĩa */
    free(e) { const bad = (f) => { let b = false; refs(f, () => { b = true; }); return b; }; if (e.fld && bad(e.fld.f)) delete e.fld; if (e.af) { const a = {}; for (const k of Object.keys(e.af)) if (!bad(e.af[k].f)) a[k] = e.af[k]; if (Object.keys(a).length) e.af = a; else delete e.af; } },
  };

  /** Kiểu bảng Standard của bản vẽ hệ mét */
  const std = () => { const o = [3, 'Standard', 70, 0, 71, 0, 40, 1.5, 41, 1.5, 280, 0, 281, 0]; for (const [h, a] of [[4.5, 2], [6, 5], [4.5, 5]]) { o.push(7, 's:Standard', 140, h, 170, a, 62, 0, 63, 7, 283, 0, 90, 4, 91, 0, 1, ''); for (let i = 0; i < 6; i++) o.push(274 + i, -2, 284 + i, 1, 64 + i, 0); } return o; };
  /* ---------- Ghi ---------- */
  const real = (c) => (c >= 10 && c < 60) || (c >= 110 && c < 150) || (c >= 210 && c < 240) || (c >= 460 && c < 470) || (c >= 1010 && c < 1060);
  const DAY = (b) => { const n = (i) => parseInt(b.substr(i * 2, 2), 16) || 0; return n; };
  /** Ngày trong giá trị: trước 2007 là số giây (8 byte), từ 2007 là năm, tháng, thứ, ngày, giờ, phút, giây, phần nghìn (16 byte, giờ địa phương) */
  const dateTo = (hx, nw) => {
    const n = DAY(hx), le = (v, k) => { let s = ''; for (let i = 0; i < k; i++) { s += (v & 255).toString(16).padStart(2, '0'); v = Math.floor(v / 256); } return s.toUpperCase(); };
    if (nw && hx.length === 16) { const d = new Date((n(0) + n(1) * 256 + n(2) * 65536 + n(3) * 16777216) * 1000); return [d.getFullYear(), d.getMonth() + 1, d.getDay(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), 0].map((v) => le(v, 2)).join(''); }
    if (!nw && hx.length === 32) { const s = (i) => n(i * 2) + n(i * 2 + 1) * 256, t = new Date(s(0), s(1) - 1, s(3), s(4), s(5), s(6)).getTime() / 1000; return le(Math.max(0, Math.floor(t) || 0), 8); }
    return hx;
  };
  /** Chia chữ thành đoạn tối đa 250 ký tự trong tệp, không cắt giữa một cặp ký tự Unicode */
  const cut = (s, old) => { if (s.length <= 250 && !(old && /[^\x00-\x7f]/.test(s)) && !/[\x00-\x1f^]/.test(s)) return [s]; const L = []; let a = 0, n = 0; for (let i = 0; i < s.length;) { const k = /[\uD800-\uDBFF]/.test(s[i]) ? 2 : 1, c = s.charCodeAt(i), m = c < 32 || c === 94 ? 2 : old && c > 127 ? 7 * k : k; if (n + m > 250) { L.push(s.slice(a, i)); a = i; n = 0; } n += m; i += k; } L.push(s.slice(a)); return L; };

  /** x: các hàm của bộ ghi (w, wi, wa, fm, H, clean, hand(chữ 'x:…') → handle thật hoặc '0', dwg, era, later(fn): ghi ở section OBJECTS) */
  Tbl.writer = function (x) {
    const { w, wi, wa, fm, H, clean } = x, old = x.era < 21, cnt = {}, all = [], note = (t) => { cnt[t] = (cnt[t] || 0) + 1; };
    /** Các cặp mã; kind: 'f' trường, 't' bảng / kiểu bảng, 'c' nội dung; fh: 'f:…' → handle; over: [mã, chữ] thay cho lần lượt từng mã 360 */
    const put = (g, kind, fh) => {
      let blk = '';
      for (let i = 0; i < g.length; i += 2) {
        const c = g[i]; let v = g[i + 1];
        if (isH(c) || (c === 7 && kind === 't')) {
          const s = String(v); if (c === 7) { const h = x.hand(s); if (x.dwg) w(7, h); else w(7, x.style(s)); continue; }
          if (s.startsWith('b:')) blk = s.slice(2); w(c, s.startsWith('f:') ? (fh && fh.get(s.slice(2))) || '0' : x.hand(s, blk)); continue;
        }
        if (typeof v === 'number') {
          if (c === 92 && g[i + 2] === 340 && /^d:/.test(g[i + 3])) { const lh = lkH.get(U(g[i + 3].slice(2))); wi(92, lh ? 1 : 0); i += lh ? 2 : 8; if (lh) w(340, lh); continue; }
          const t = g[i + 2]; if (c >= 62 && c < 70 && t >= 420 && t < 430 && kind !== 'f') { wa(c, '#' + (g[i + 3] & 0xffffff).toString(16).padStart(6, '0')); continue; }
          if (c === 92 && g[i - 2] === 90 && g[i - 1] === 8 && g[i + 2] === 310) { const h = dateTo(String(g[i + 3]), !old); wi(92, h.length / 2); w(310, h); i += 2; continue; }
          if (c >= 420 && c < 430 && x.era < 18 && !x.dwg) continue;
          if (real(c)) w(c, v); else wi(c, v); continue;
        }
        v = c === 310 ? String(v) : clean1(v); if (x.dwg) { w(c, v); continue; }
        const nx = g[i + 2], a = c === 302 ? 303 : c === 1 && kind !== 'f' ? 2 : c === 1 && nx === 94 ? 2 : c === 2 && kind === 'f' ? 3 : 0;
        if (!a) { w(c, v); continue; } const L = cut(v, old); L.forEach((s, k) => w(k < L.length - 1 ? a : c, s));
      }
    };
    const clean1 = (s) => String(s).replace(/\x00/g, '');
    const refOk = (t) => { let ok = true; refs(t, (h) => { if (x.hand('e:' + h) === '0') ok = false; }); return ok; };
    /** Một cây trường; trả về handle. Đích của mã 331 tra ngay (bộ ghi biết đang ở trong khối hay không) */
    const field = (t, owner, h0) => {
      const h = h0 || H(), kids = (t.k || []).map((q) => field(q, h)), g = t.g.slice(); for (let i = 0; i < g.length; i += 2) if (isH(g[i])) g[i + 1] = 'h:' + x.hand(String(g[i + 1]));
      all.push(h); note('FIELD'); if (t.x) for (let i = 0; i < t.x.length; i += 2) if (t.x[i] === 1001) x.app(String(t.x[i + 1]));
      x.later(() => {
        w(0, 'FIELD'); w(5, h); w(102, '{ACAD_REACTORS'); w(330, owner); w(102, '}'); w(330, owner);
        const i = g.findIndex((c, k) => k % 2 === 0 && c === 90); put(g.slice(0, i + 2), 'f'); for (const k of kids) w(360, k);
        put(g.slice(i + 2), 'f');
        if (t.x) for (let k = 0; k < t.x.length; k += 2) { const c = t.x[k], v = t.x[k + 1]; if (c === 1001) w(1001, clean(String(v))); else if (c === 1005) w(1005, '0'); else if (c === 1070 || c === 1071) wi(c, +v || 0); else if (c >= 1010) w(c, +v || 0); else w(c, clean1(v)); }
      }); return h;
    };
    /** Trường của một chữ: q = e.fld hay e.af[TAG], e = chữ sẽ ghi, owner = bản ghi khối chứa nó. Trả về [handle từ điển mở rộng, hàm gọi khi đã biết handle của chữ] hoặc null */
    const pre = new Map(); // bản ghi khối → (chữ trong khối → handle của trường): ô của bảng dạng cũ trỏ tới trường của chữ trong khối *T
    const text = (q, e, owner, xd) => { // xd: từ điển mở rộng đã có sẵn của đối tượng
     
      if (!q || q.t !== textOf(e) || !refOk(q.f)) return null; const xh = xd || H(), d = H(), m = pre.get(owner), h0 = (m && m.get(q)) || H(), f = field(q.f, d, h0); if (!m) pre.set(owner, new Map([[q, h0]])); else m.set(q, h0);
      if (xd) x.more(xd, [['ACAD_FIELD', d]]); return [xh, (eh) => x.later(() => { if (!xd) fm('XDICT', xh, eh, [['ACAD_FIELD', d]]); fm('XDICT', d, xh, [['TEXT', f]]); })];
    };
    /** Liên kết dữ liệu: cấp handle trước; ghi kèm danh sách bảng đang dùng */
    const lkH = new Map(), lkT = new Map(), links = (L) => { for (const q of L || []) if (!lkH.has(U(q.n))) lkH.set(U(q.n), H()); return L || []; };
    const writeLinks = (L, dict) => {
      for (const q of L) {
        const h = lkH.get(U(q.n)), T = lkT.get(U(q.n)) || [], o = q.o, a = o.findIndex((c, k) => k % 2 === 0 && c === 94); if (a < 0) continue; let b = a + 2; for (; o[b] === 330; b += 2) { const t = x.hand(String(o[b + 1])); if (t !== '0' && !T.includes(t)) T.push(t); }
        note('DATALINK'); w(0, 'DATALINK'); w(5, h); w(102, '{ACAD_REACTORS'); w(330, dict); w(102, '}'); w(330, dict); put(o.slice(0, a), 'l'); wi(94, T.length); for (const t of T) w(330, t); put(o.slice(b), 'l');
      }
    };
    const stH = new Map(), sty = (s) => { const k = U(String(s).slice(2)); return stH.get(k) || stH.get('STANDARD') || [...stH.values()][0]; };
    /** Kiểu bảng: cấp handle trước khi ghi bảng */
    const styles = (L, need) => { const A = (L || []).slice(); if (need && !A.some((q) => U(q.n) === 'STANDARD')) A.unshift({ n: 'Standard', o: std() }); for (const q of A) if (!stH.has(U(q.n))) stH.set(U(q.n), H()); return A; };
    const redo = []; // bảng có nội dung đời mới ghi riêng: phải liệt kê ở ACDB_RECOMPOSE_DATA thì AutoCAD mới đọc (không thì dựng lại từ phần đời cũ, mất liên kết Excel, định dạng trường)
    const sep = x.dwg && x.era >= 24; // DWG từ 2010: nội dung nằm ngay trong bảng, kiểu ô nằm ngay trong kiểu bảng
    /** Mã trước 2010 / 2007 không có (bộ ghi DXF đời cũ bỏ ở Rust) */
    const writeStyles = (A, dict) => {
      for (const q of A) {
        const h = stH.get(U(q.n)), xh = q.m && !sep ? H() : null, m = xh && H(); note('TABLESTYLE'); w(0, 'TABLESTYLE'); w(5, h); if (xh) { w(102, '{ACAD_XDICTIONARY'); w(360, xh); w(102, '}'); }
        w(102, '{ACAD_REACTORS'); w(330, dict); w(102, '}'); w(330, dict); w(100, 'AcDbTableStyle'); if (!x.dwg) wi(280, 0); put(q.o, 't'); if (q.m && sep) put(q.m, 'c');
        if (xh) { fm('XDICT', xh, h, [['ACAD_ROUNDTRIP_2008_TABLESTYLE_CELLSTYLEMAP', m]]); note('CELLSTYLEMAP'); w(0, 'CELLSTYLEMAP'); w(5, m); w(102, '{ACAD_REACTORS'); w(330, xh); w(102, '}'); w(330, xh); put(q.m, 'c'); }
      }
    };
    /** Trước khi ghi INSERT: bảng ghi được không; trả về { xh } */
    const plan = (e) => { const t = e.tb; if (!stH.size || (t.f && !Object.values(t.f).every(refOk))) return null; for (const n of x.names(e)) if (!x.block(n)) return null; return { xh: t.c && !sep ? H() : null }; };
    /** Phần AcDbTable sau phần INSERT. ih: handle của bảng, br: bản ghi khối *T, ents: đối tượng của nó */
    const table = (e, P, ih, br, rot, ents) => {
      const t = e.tb, F = t.f || {}, of = new Map(), cf = new Map(), used = new Set(), sg = (q) => JSON.stringify([q.g, q.k || 0]), lo = (q) => { const v = [0, 0, 0]; for (let i = 0; i < q.g.length; i += 2) { const c = q.g[i]; if (c === 301) v[2] = q.g[i + 1]; else if ((c === 1 || c === 2) && !v[c - 1]) v[c - 1] = q.g[i + 1]; } return JSON.stringify([v, (q.k || []).map(lo)]); }; // lo: cùng mã và giá trị, khác phần phụ (AutoCAD ghi bản trong TABLECONTENT thiếu dấu kiểm)
      const use = (g, m, own, share) => { for (let i = 0; i < g.length; i += 2) { const s = g[i + 1]; if (!isH(g[i]) || typeof s !== 'string' || !s.startsWith('f:')) continue; const k = s.slice(2), q = F[k]; if (!q || m.has(k)) continue; const y = share && (L.find((p) => !used.has(p) && p.q === sg(q)) || (sep && L.find((p) => !used.has(p) && p.l === lo(q)))); if (y) { used.add(y); m.set(k, y.h); } else m.set(k, field(q, own)); } };
      const M = pre.get(br) || new Map(), L = []; if (t.f) for (const q of ents) if (q.fld && q.fld.t === textOf(q) && refOk(q.fld.f)) { let h = M.get(q.fld); if (!h) { h = H(); M.set(q.fld, h); } L.push({ q: sg(q.fld.f), l: sep && lo(q.fld.f), h }); } if (M.size) pre.set(br, M);
      const ch = t.c && !sep ? H() : null; if (ch) redo.push(ih); const lkOf = ch ? [ch, ih] : [ih]; // như AutoCAD: liên kết trỏ ngược về cả nội dung bảng, thiếu thì AutoCAD bỏ liên kết của ô
      if (t.c) for (let i = 0; i < t.c.length; i += 2) if (t.c[i] === 340 && /^d:/.test(t.c[i + 1])) { const k = U(t.c[i + 1].slice(2)); if (!lkT.has(k)) lkT.set(k, []); for (const y of lkOf) if (!lkT.get(k).includes(y)) lkT.get(k).push(y); }
      if (sep) use(t.c || t.o, cf, ih, true); else use(t.o, of, ih, true); note('ACAD_TABLE'); /* dùng chung trường với chữ trong khối *T như AutoCAD */ w(100, 'AcDbTable'); if (!x.dwg) wi(280, 0); w(342, sty(t.s)); w(343, br); w(11, Math.cos(rot)); w(21, Math.sin(rot)); w(31, 0); put(t.o, 't', sep ? cf : of);
      if (!t.c) return; if (sep) { put(t.c, 'c', cf); return; } use(t.c, cf, ch);
      const nr = t.o[3], xr = H(); note('TABLECONTENT'); x.later(() => {
        fm('XDICT', P.xh, ih, [['ACAD_XREC_ROUNDTRIP', xr]]); fm('XREC', xr, P.xh); w(102, 'ACAD_ROUNDTRIP_2008_TABLE_ENTITY'); w(360, ch); wi(70, 2); wi(90, 1); w(10, 0); w(20, 0); w(30, 0); wi(90, 0); wi(90, nr - 1);
        w(0, 'TABLECONTENT'); w(5, ch); w(330, xr); put(t.c, 'c', cf);
      });
    };
    /** FIELDLIST: mọi trường của bản vẽ */
    const list = (h, dict) => { note('FIELDLIST'); w(0, 'FIELDLIST'); w(5, h); w(102, '{ACAD_REACTORS'); w(330, dict); w(102, '}'); w(330, dict); w(100, 'AcDbIdSet'); wi(90, all.length); for (const f of all) w(330, f); w(100, 'AcDbFieldList'); };
    const CPP = { TABLESTYLE: ['AcDbTableStyle', 4095], CELLSTYLEMAP: ['AcDbCellStyleMap', 1152], ACAD_TABLE: ['AcDbTable', 1025, 1], FIELD: ['AcDbField', 1152], FIELDLIST: ['AcDbFieldList', 1152], TABLECONTENT: ['AcDbTableContent', 1152], DATALINK: ['AcDbDataLink', 1152] };
    return { recompose: (A) => (sep ? [] : [...A.filter((q) => q.m).map((q) => stH.get(U(q.n))), ...redo]), text, styles, writeStyles, links, lkH, writeLinks, plan, table, list, sty, stH, any: () => all.length, classes: () => Object.keys(CPP).filter((n) => cnt[n]).map((n) => [n, CPP[n][0], 'ObjectDBX Classes', CPP[n][1], cnt[n], CPP[n][2] || 0]) };
  };
  CAD.Tbl = Tbl;
})(globalThis.CAD = globalThis.CAD || {});
