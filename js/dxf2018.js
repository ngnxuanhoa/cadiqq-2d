/* CADIQQ - Ghi DXF R2018 (AC1032): handle, bảng ký hiệu, BLOCK_RECORD, LAYOUT, LWPOLYLINE, HATCH, TOLERANCE,
   bề dày nét (370), màu thật (420), nhiều layout, văn bản UTF-8 */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, PGS = CAD.PageSetup;
  const hexInt = (c) => parseInt(c.slice(1), 16);
  const LT_CASE = (n) => ({ CONTINUOUS: 'Continuous', BYLAYER: 'ByLayer', BYBLOCK: 'ByBlock' }[String(n).toUpperCase()] || String(n).toUpperCase());
  const clean = (s) => String(s == null ? '' : s).replace(/[\x00-\x1F]/g, ' ');
  const fmtDev = (v, d) => (CAD.Tol ? CAD.Tol.fmtDev(v, d) : (v >= 0 ? '+' : '') + v.toFixed(d));

  /** Ghép nút của hai mạng ràng buộc theo cấu trúc (rust/glkern/src/dxg.rs) → Map(nút của B → nút của A). Nút: { id, lab, own, con } */
  const pairNodes = (A, B, code) => { const L = [4]; for (const N of [A, B]) { L.push(N.length); for (const o of N) L.push(o.id, code(o.lab), o.own, o.con.length, ...o.con); } const R = CAD.Curves.kern(L, 'dxg_run'), to = new Map(); R.forEach((k, i) => { if (k >= 0) to.set(B[i], A[k]); }); return to; };
  /** Chữ thay thế của kích thước theo cú pháp MTEXT (AutoCAD 2000+) */
  // giữ JS: ghép chuỗi dung sai
  function dimOverride(e, st) {
    if (e.txt) return clean(e.txt);
    const t = e.tol; if (!t || !t.mode || t.mode === 'none') return '';
    const dec = st.dimtdec == null ? 3 : st.dimtdec; const k = st.dimtfac || 0.7;
    const stack = (a, b) => `{\\H${k}x;\\S${a}^${b};}`;
    switch (t.mode) {
      case 'sym': return `<>%%p${(+t.up || 0).toFixed(dec)}`;
      case 'dev': return '<>' + stack(fmtDev(+t.up || 0, dec), fmtDev(+t.lo || 0, dec));
      case 'limits': { const v = E.dimShown(e, E.dimVars(e, st)), d2 = Math.max(st.dimdec, dec); const pre = e.dt === 'radius' ? 'R' : e.dt === 'diameter' ? '%%c' : ''; return pre + stack((v + (+t.up || 0)).toFixed(d2), (v + (+t.lo || 0)).toFixed(d2)); }
      case 'fit': {
        const code = String(t.fit || '').trim(); if (!t.showDev || code.includes('/')) return '<>' + code;
        const dv = CAD.ISO286 && CAD.ISO286.deviations(code, E.dimValue(e)); if (!dv) return '<>' + code;
        return `<>${code}(${stack(fmtDev(dv.up / 1000, dec), fmtDev(dv.lo / 1000, dec))})`;
      }
    }
    return '';
  }

  /** Băng ghi gửi sang Rust (rust/dwgread/src/entw.rs): loại (0 mã, 1 số thực, 2 số nguyên, 3 chữ, 4 bản ghi gọn) + giá trị (số, hoặc chỉ số
   *  trong bảng chữ dùng chung). Bản ghi gọn: JS chỉ gửi số liệu của đối tượng, Rust viết ra các cặp mã cho cả DXF lẫn DWG. */
  class Tape {
    constructor(T) { this.k = new Uint8Array(4096); this.v = new Float64Array(4096); this.n = 0; this.T = T; }
    grow(m) { if (this.n + m <= this.k.length) return; const c = Math.max(this.n + m, this.k.length * 2); const k = new Uint8Array(c); k.set(this.k.subarray(0, this.n)); const v = new Float64Array(c); v.set(this.v.subarray(0, this.n)); this.k = k; this.v = v; }
    put(k, v) { if (this.n === this.k.length) this.grow(1); this.k[this.n] = k; this.v[this.n++] = v; }
    /** Chữ: chỉ số trong bảng chữ dùng chung (chữ ngắn lặp lại chỉ giữ một bản) */
    str(x) { const T = this.T; if (x.length > 40) { T.s.push(x); this.put(3, T.s.length - 1); return; } let j = T.ix.get(x); if (j === undefined) { j = T.s.length; T.s.push(x); T.ix.set(x, j); } this.put(3, j); }
    /** Bản ghi gọn số hiệu o; tham số theo sau bằng num / p2 / p3 / str */
    op(o) { this.put(4, o); }
    num(v) { this.put(1, v); }
    p2(p) { this.put(1, p.x); this.put(1, p.y); }
    p3(p, z) { this.put(1, p.x); this.put(1, p.y); this.put(1, z); }
    append(o) { this.grow(o.n); this.k.set(o.k.subarray(0, o.n), this.n); this.v.set(o.v.subarray(0, o.n), this.n); this.n += o.n; }
  }
  /** Số hiệu bản ghi gọn (hằng số O_* trong rust/dwgread/src/entw.rs) */
  const O = { HEAD: 1, LINE: 2, CIRCLE: 3, ARC: 4, LWPOLY: 5, POINT: 6, ELLIPSE: 7, SPLINE: 8, SOLID: 9, TEXT: 10, MTEXT: 11, LOOPS: 12, PATTERN: 13, INSERT: 14, SEQEND: 15, XDATA: 16, ACI: 17, PALETTE: 18, LW: 19, TR: 20, MLTEXT: 21, DIM: 22, DIMGEO: 23, DIMXD: 24, FORM: 25, TEXTAT: 26, OCS: 27, HOLD: 28 };
  const ON = [[]], OFF = []; // phần có / không có trong khuôn bản ghi
  const DIMK = ['linear', 'aligned', 'angular', 'diameter', 'radius']; // dạng kích thước theo mã 70
  const memo = (f) => { const m = new Map(); return (k) => { let v = m.get(k); if (v === undefined) m.set(k, v = f(k)); return v; }; };

  /** opts.tape: trả về băng { K, V, n, strs, acds } cho bộ ghi DWG thay vì văn bản DXF */
  const ACDS_SCHEMA = '70|2;71|8;0|ACDSSCHEMA;90|0;1|AcDb_Thumbnail_Schema;2|AcDbDs::ID;280|10;91|8;2|Thumbnail_Data;280|15;91|0;101|ACDSRECORD;95|0;90|2;2|AcDbDs::TreatedAsObjectData;280|1;291|1;101|ACDSRECORD;95|0;90|3;2|AcDbDs::Legacy;280|1;291|1;101|ACDSRECORD;1|AcDbDs::ID;90|4;2|AcDs:Indexable;280|1;291|1;101|ACDSRECORD;1|AcDbDs::ID;90|5;2|AcDbDs::HandleAttribute;280|7;282|1;0|ACDSSCHEMA;90|1;1|AcDb3DSolid_ASM_Data;2|AcDbDs::ID;280|10;91|8;2|ASM_Data;280|15;91|0;101|ACDSRECORD;95|1;90|2;2|AcDbDs::TreatedAsObjectData;280|1;291|1;101|ACDSRECORD;95|1;90|3;2|AcDbDs::Legacy;280|1;291|1;101|ACDSRECORD;1|AcDbDs::ID;90|4;2|AcDs:Indexable;280|1;291|1;101|ACDSRECORD;1|AcDbDs::ID;90|5;2|AcDbDs::HandleAttribute;280|7;282|1;0|ACDSSCHEMA;90|2;1|AcDbDs::TreatedAsObjectDataSchema;2|AcDbDs::TreatedAsObjectData;280|1;91|0;0|ACDSSCHEMA;90|3;1|AcDbDs::LegacySchema;2|AcDbDs::Legacy;280|1;91|0;0|ACDSSCHEMA;90|4;1|AcDbDs::IndexedPropertySchema;2|AcDs:Indexable;280|1;91|0;0|ACDSSCHEMA;90|5;1|AcDbDs::HandleAttributeSchema;2|AcDbDs::HandleAttribute;280|7;91|1;284|1';
  const HEX2 = []; for (let k = 0; k < 256; k++) HEX2.push(k.toString(16).toUpperCase().padStart(2, '0'));
  /** Tham số khối động của CADIQQ theo dạng tổng quát (tham số + hành động) như đồ thị AutoCAD */
  const dynModel = (blk) => {
    const D = blk.dyn; if (!D) return null;
    if (D.ag) return { params: D.ag.params, acts: D.ag.acts, gv: (e) => (e && e.dyn && e.dyn.gv) || {} };
    // mô hình đơn của CADIQQ → dạng tổng quát (mỗi loại một tham số)
    const params = [], acts = [], gm = []; const allKeys = blk.ents.filter((x) => x.bk).map((x) => x.bk);
    if (D.stretch && G.dist(D.stretch.p1, D.stretch.p2) > 1e-12) {
      const S = D.stretch; params.push({ id: 1, t: 'lin', p1: S.p1, p2: S.p2, name: 'Distance1', label: S.label || 'Distance1' }); gm.push([1, 'dist']);
      if (S.frame) acts.push({ t: 'stretch', pid: 1, px: 'EndXDelta', py: 'EndYDelta', frame: S.frame, sel: S.sel || null });
      if (S.move && S.move.length) acts.push({ t: 'move', pid: 1, px: 'EndXDelta', py: 'EndYDelta', keys: S.move });
      if (D.array && D.array.gap > 1e-12 && D.array.keys && D.array.keys.length) acts.push({ t: 'array', pid: 1, gap: D.array.gap, keys: D.array.keys });
    }
    // AutoCAD chạy hành động theo thứ tự tham số: lật theo đối tượng chọn trước khi xoay, lật cả khối sau cùng (như dynEnts / insMatrix)
    const addFlip = () => { params.push({ id: 2, t: 'flip', p1: D.flip.p1, p2: D.flip.p2, name: 'Flip1', label: 'Flip state1' }); gm.push([2, 'flip']); acts.push({ t: 'flip', pid: 2, keys: D.flip.keys || allKeys, prm: D.flip.keys && !allKeys.every((k) => D.flip.keys.includes(k)) ? undefined : (D.flip.keys ? (D.flip.last ? [1, 3, 4] : [1, 3]) : [1, 3, 4, 5]).filter((id) => params.some((p) => p.id === id)) }); }; // lật cả khối: tham số kéo dài lật theo (thiếu thì AutoCAD kéo ngược chiều)
    const hasFlip = D.flip && G.dist(D.flip.p1, D.flip.p2) > 1e-12; if (hasFlip && D.flip.keys && !D.flip.last) addFlip();
    if (D.xy) {
      const X = D.xy; params.push({ id: 3, t: 'xy', p1: X.p1, p2: X.p2, name: 'XY1', label: 'XY1' }); gm.push([3, 'xy']);
      if (X.frame) acts.push({ t: 'stretch', pid: 3, px: 'EndXDelta', py: 'EndYDelta', frame: X.frame, sel: X.sel || null });
      if (X.array && X.array.keys && X.array.keys.length && X.array.gx > 1e-12 && X.array.gy > 1e-12) acts.push({ t: 'array', pid: 3, gx: X.array.gx, gy: X.array.gy, keys: X.array.keys });
    }
    if (D.polar && G.dist(D.polar.p1, D.polar.p2) > 1e-12) { const Q = D.polar; params.push({ id: 5, t: 'pol', p1: Q.p1, p2: Q.p2, name: 'Polar1', label: 'Distance' }); gm.push([5, 'polar']); if (Q.frame || (Q.keys && Q.keys.length)) acts.push({ t: 'pstretch', pid: 5, frame: Q.frame || null, sel: Q.sel || null, keys: Q.keys || [] }); }
    if (D.rot && D.rot.keys && D.rot.keys.length) { const R = D.rot; params.push({ id: 4, t: 'rot', p1: R.c, p2: G.polar(R.c, R.a0 || 0, R.r > 1e-12 ? R.r : 1), name: 'Angle1', label: 'Angle1' }); gm.push([4, 'ang']); acts.push({ t: 'rot', pid: 4, keys: R.keys, dep: true, bpid: 4 }); }
    if (hasFlip && (!D.flip.keys || D.flip.last)) addFlip();
    (D.al || []).forEach((q, i) => { params.push({ id: 20 + i, t: 'al', p1: q.p1, p2: q.p2, tan: q.tan, name: 'Alignment' }); if (hasFlip && !D.flip.keys) acts.find((a) => a.t === 'flip').prm = [...(acts.find((a) => a.t === 'flip').prm || []), 20 + i]; }); // lật cả khối: hướng căn lật theo
    if (D.bp) params.push({ id: 19, t: 'bp', p1: blk.base || D.bp, name: 'Base Point' });
    const gv = (e) => { const o = {}; const v = (e && e.dyn) || {}; for (const [id, k] of gm) if (v[k] != null) o[id] = k === 'flip' ? !!v[k] : v[k]; return o; };
    return { params, acts, gv, gm };
  };
  function save2018(doc, opts) {
    const XR = CAD.Xref; if (XR) doc = XR.forSave(doc); doc = CAD.Keep.Inv.full(doc); const HID = doc._inv || null; let hidNow = false; // đối tượng ẩn (mã 60 = 1)
    const xn = (n) => (XR ? XR.outName(doc, n) : n), xfl = (n) => (XR ? XR.flag(doc, n) : 0); // tên và cờ của bản ghi thuộc tham chiếu ngoài
    const cln = memo((n) => clean(xn(n))), LT_NAME = memo((n) => LT_CASE(xn(n)));
    const MLSPLIT = !!(opts && opts.mlFlat); // DWG trước 2018: không có thuộc tính nhiều dòng → một dòng (nối bằng dấu cách), chữ đủ giữ trong XDATA
    const STRS = { s: [], ix: new Map() }, buf = () => new Tape(STRS); // mọi phần dùng chung một bảng chữ
    let cur = buf();
    /** DXF trước 2013: hình ACIS dạng chữ (SAT) mã hoá, mỗi dòng SAT một mã 1, phần dài quá thì mã 3 */
    const satOf = (e) => { const A = CAD.ACIS; w(100, 'AcDbModelerGeometry'); wi(70, 1); for (const l of A.fromLoops(CAD.E.regionFull(e), 'sat').split(/\r?\n/)) { if (!l) continue; const t = A.encodeSat(l); let i = 0; do { let j = Math.min(t.length, i + 250); if (t[j - 1] === '^' && j < t.length) j--; /* dấu ^: bộ ghi Rust thêm dấu cách */ w(i ? 3 : 1, t.slice(i, j)); i = j; } while (i < t.length); } };
    const acds = []; // REGION: [handle, SAB] → section ACDSDATA (DXF 2013+ không nhận SAT trong mã 1/3)
    const w = (c, v) => { cur.put(0, c); if (typeof v === 'number') cur.put(1, v); else cur.str(String(v)); };
    const wi = (c, v) => { cur.put(0, c); cur.put(2, Math.round(v)); };
    /** Số màu AutoCAD gần nhất với màu thật (#rrggbb); sg = -1: ghi số âm */
    const wa = (c, hex, sg) => { cur.op(O.ACI); cur.num(c); cur.num(sg || 1); cur.num(hexInt(hex)); };
    const wlw = (c, mm) => { cur.op(O.LW); cur.num(c); cur.num(mm); }, wtr = (c, pct) => { cur.op(O.TR); cur.num(c); cur.num(pct); };
    const wp = (c, p, z) => { w(c, p.x); w(c + 10, p.y); w(c + 20, z || 0); };
    /** Ghi theo khuôn (rust/dwgread/src/forms.rs): số, chữ, điểm {x, y}; mảng = danh sách, mỗi phần tử là một giá trị hoặc một mảng các giá trị */
    const fput = (x, tup) => {
      if (typeof x === 'number') cur.num(x); else if (typeof x === 'string') cur.str(x); else if (typeof x === 'boolean') cur.num(+x); else if (x == null) cur.str(String(x));
      else if (Array.isArray(x)) { if (!tup) cur.num(x.length); for (const y of x) fput(y, !tup); } else cur.p2(x);
    };
    const xkAdd = new Map(), more = (d, L) => xkAdd.set(d, (xkAdd.get(d) || []).concat(L)); // từ điển mở rộng → các mục ghi kèm khi nó được ghi: dữ liệu phần mềm khác, trường
    const fm = (name, ...a) => { if (xkAdd.size && (name === 'XDICT' || name === 'XDICTR') && xkAdd.has(a[0])) { a[2] = a[2].concat(xkAdd.get(a[0])); xkAdd.delete(a[0]); } cur.op(O.FORM); cur.str(name); for (const x of a) fput(x, false); };
    /** Các cặp (mã, giá trị) lấy từ dữ liệu; chữ bỏ ký tự điều khiển */
    const pairs = (L) => L.map(([c, v]) => [c, typeof v === 'string' ? clean(v) : v]);
    const zBlk = CAD.XClip ? CAD.XClip.depthBlocks(doc) : new Set(); let zOn = false; const zOf = (e, i) => (zOn && e.zr ? e.zr[i || 0] : 0), zAt = (e, i, n) => (zOn && e.zv && e.zv.length === n ? e.zv[i] : zOn && e.zr ? e.zr[0] + ((e.zr[1] - e.zr[0]) * i) / Math.max(1, n - 1) : 0); // cao độ: chỉ giữ cho nội dung khối có mặt cắt trước/sau
    /** Đối tượng trên mặt phẳng nghiêng (e.o3, xem CAD.Curves.tilt) → hình trong hệ của mặt phẳng; ocs3 ghi pháp tuyến cho đối tượng kế tiếp */
    const lift = (e, z) => (e.o3 || e.sh ? CAD.Curves.tilt.lift(e, z) : null), ocs3 = (L, r) => { const { n, ax, ay } = L.O, c = Math.cos(r || 0), s = Math.sin(r || 0); cur.op(O.OCS); for (const v of [n.x, n.y, n.z, ax.x * c + ay.x * s, ax.y * c + ay.y * s, ax.z * c + ay.z * s]) cur.num(v); };
    let layAny = false; const pdfD = new Map(); // trang PDF gắn ngoài → { handle, các PDFUNDERLAY }
    const imgD = new Map(); let imgHH = null; const preH0 = () => imgHH; // tệp ảnh (IMAGEDEF) → { handle, các cặp [IMAGEDEF_REACTOR, IMAGE] }
    let nWipe = 0; // số vùng che đã ghi (cần lớp WIPEOUT + WIPEOUTVARIABLES)
    let hs = 0x20; const H = () => (hs++).toString(16).toUpperCase();
    /* XDATA của phần mềm khác (e.xd, xem CAD.Keep): mã 1005 trỏ tới đối tượng đổi sang handle mới; không còn đích, hoặc đối tượng nằm trong khối: 0 */
    const xApps = new Map(), XH = (doc.keep && doc.keep.xh) || {}, xhE = new Map(); let inBlk = false;
    const xref = (v) => { const t = XH[v]; if (!t || inBlk) return '0'; if (t[0] === 'e') { const o = xhE.get(t[1]); return o ? refOf(o) : '0'; } if (t[0] === 'l') return layerH.get(U(t[1])) || '0'; const b = brByName.get(U(t[1])); return b ? b.h : '0'; };
    /* XRECORD, từ điển của phần mềm khác (e.xk…, xem CAD.Keep.xkread): s chuỗi JSON, hh chủ, xdh từ điển mở rộng đã có sẵn (mục được ghép vào khi nó được ghi). Trả về handle từ điển mở rộng */
    const xkH = new Map(), xkGive = (q, M) => { q.h = H(); M.set(q.i, q.h); xkH.set(q.i, q.h); for (const [, x] of q.d || []) xkGive(x, M); for (const x of q.k || []) xkGive(x, M); };
    const xkRef = (v, M) => { const a = M.get(v) || xkH.get(v); if (a) return a; const t = XH[v]; if (!t) return '0'; if (t[0] === 'e') { const o = xhE.get(t[1]); return (o && !preH.has(o) && refH.get(o)) || '0'; } return (t[0] === 'l' ? layerH.get(U(t[1])) : (brByName.get(U(t[1])) || {}).h) || '0'; };
    const xkOut = (q, own, M) => {
      if (q.d) { fm(q.s ? 'DICT' : 'XDICTR', q.h, own, q.d.map(([n, x]) => [clean(n), x.h])); for (const [, x] of q.d) xkOut(x, q.h, M); return; }
      if (q.c == null) fm('XREC', q.h, own); else fm('XRECK', q.h, own, q.c); const g = q.g;
      for (let i = 0; i < g.length; i += 2) { const c = g[i], v = g[i + 1]; if (CAD.Keep.xkh(c)) w(c, xkRef(String(v), M)); else if (typeof v === 'number') { if ((c >= 60 && c < 100) || (c >= 170 && c < 180) || (c >= 270 && c < 300) || (c >= 370 && c < 410) || (c >= 420 && c < 460) || c >= 1060) wi(c, v); else w(c, v); } else if (c >= 310 && c < 320 && v.length > 254) for (let k = 0; k < v.length; k += 254) w(c, v.slice(k, k + 254)); else w(c, v); }
      for (const x of q.k || []) xkOut(x, q.h, M);
    };
    const xkPut = (s, hh, xdh) => {
      const L = JSON.parse(s), M = new Map(), d = xdh || H(); for (const [, q] of L) xkGive(q, M); const E1 = L.map(([n, q]) => [clean(n), q.h]);
      if (xdh) more(d, E1); else dynObjQ.push(() => fm('XDICT', d, hh, E1)); dynObjQ.push(() => { for (const [, q] of L) xkOut(q, d, M); }); return d;
    };
    const xvals = (L) => { const o = []; for (const [n, a] of L) { const k = clean(n).trim(); if (!k) continue; xApps.set(U(k), k); o.push([1001, k]); for (let i = 0; i < a.length; i += 2) { const c = a[i], v = a[i + 1]; o.push([c, c === 1005 ? xref(v) : c === 1003 ? cln(doc.layer(v) ? v : '0') : typeof v === 'string' ? clean(v) : v]); } } return o; };
    const xhold = (L) => { const V = xvals(L); cur.op(O.HOLD); cur.num(V.length); for (const [c, v] of V) { cur.num(c); if (typeof v === 'string') cur.str(v); else cur.num(v); } };
    const xd = (obj) => { cur.op(O.XDATA); cur.str(JSON.stringify(obj)); };
    const seqEnd = (owner, paper, lay) => { cur.op(O.SEQEND); cur.num(hs++); cur.str(owner); cur.num(paper ? 1 : 0); cur.str(cln(lay)); };
    /* Thuộc tính nhiều dòng (như AutoCAD 2018): phần chữ chính rỗng, căn đỉnh tại điểm đặt; chữ thật ở MTEXT nhúng sau mã 101 */
    const isML = (a, txt) => !!(a && a.ml) || String(txt == null ? '' : txt).includes('\n');
    const mlMain = (g) => { const r = g.rot || 0; if (E.backward(g)) { const q = { x: -g.p.x, y: g.p.y }; fm('MLMAIN', G.add(q, G.rot({ x: 0, y: -g.h }, { x: 0, y: 0 }, -r)), g.h, r ? [G.normAng(-r)] : OFF, stName(g), q, ON); return; } // soi gương: pháp tuyến ngược như AutoCAD
      fm('MLMAIN', G.add(g.p, G.rot({ x: 0, y: -g.h }, { x: 0, y: 0 }, r)), g.h, r ? [r] : OFF, stName(g), g.p, OFF); };
    const mlEmb = (g, txt, def, mw) => {
      const ha = Math.min(2, g.ha || 0), va = g.va || 0, row = va === 3 ? 0 : va === 2 ? 1 : 2, r = g.rot || 0;
      fm('MLEMB', def ? 4 : 2, g.p, g.p, g.h, mw > 0 ? mw : 0, row * 3 + ha + 1);
      cur.op(O.MLTEXT); cur.str(String(txt == null ? '' : txt));
      if (E.backward(g)) { wp(210, { x: 0, y: 0 }, -1); wp(11, { x: -Math.cos(r), y: -Math.sin(r) }); } else if (r) { w(11, Math.cos(r)); w(21, Math.sin(r)); w(31, 0); } wi(73, 1); w(44, 1);
    };
    const ds = Object.assign({}, CAD.DEFAULT_DIMSTYLE, doc.dimStyle);
    CAD.DXF.lastWarnings = [];

    const h = {};
    for (const k of ['root', 'group', 'layoutDict', 'psn', 'ph', 'mls', 'mlStd', 'tVport', 'tLtype', 'tLayer', 'tStyle', 'tView', 'tUcs', 'tAppid', 'tDim', 'tBR', 'vpActive', 'styleStd', 'appAcad', 'appCad', 'dimStd']) h[k] = H();

    /* ---------- Kiểu chữ, kiểu kích thước theo bản vẽ (doc.syms) ---------- */
    const S = doc.syms || null; const U = (x) => String(x || '').toUpperCase();
    const tsList = [], tsByU = new Map();
    const addTs = (t) => { const u = U(t.n); if (!u || tsByU.has(u)) return; const x = Object.assign({ f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 }, t, { hh: u === 'STANDARD' ? h.styleStd : H() }); tsList.push(x); tsByU.set(u, x); };
    addTs((S && S.ts || []).find((t) => U(t.n) === 'STANDARD') || { n: 'Standard' });
    for (const t of (S && S.ts) || []) addTs(t);
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents), ...Object.values(doc.blocks).map((b) => b.ents || [])]) for (const e of list) if ((e.type === 'text' || e.type === 'attdef') && e.style) addTs({ n: String(e.style) });
    const genS = memo((st) => CAD.Syms.genOf(doc, st)), stOf = memo((n) => { const x = tsByU.get(U(n)); return x ? cln(x.n) : 'Standard'; }), stName = (e) => (e && e.style ? stOf(e.style) : 'Standard');
    /** Phần chữ của TEXT (0), ATTDEF (1), ATTRIB (2) */
    const wText = (kind, e, z, h, sn, txt) => {
      if (opts && opts.tape && (e.ha || e.va) && txt && !/\n/.test(txt)) { const q = E.textStart({ p: e.p, h, rot: e.rot, wf: e.wf, ob: e.ob, ha: e.ha, va: e.va, sk: e.sk, style: e.style, text: String(txt) }); if (isFinite(q.x) && isFinite(q.y)) { cur.op(O.TEXTAT); cur.p2(q); } } // DWG: AutoCAD không tự tính lại điểm chèn
      cur.op(O.TEXT); cur.num(kind); cur.p3(e.p, z); cur.num(h); cur.num(e.rot || 0); cur.num(e.wf); cur.num(e.ob); cur.num(e.ha || 0); cur.num(e.va || 0);
      cur.num((E.backward(e) ? 1 : 0) | (e.up ? 2 : 0) | (genS(sn) << 2)); cur.str(sn); cur.str(String(txt == null ? '' : txt)); // cờ soi gương, lộn ngược theo kiểu chữ sẽ ghi
    };
    const dsList = ((S && S.ds) || []).slice(); if (!dsList.some((d) => U(d.n) === 'STANDARD')) dsList.unshift({ n: 'Standard', p: CAD.DEFAULT_DIMSTYLE, g: [] });
    for (const d of dsList) if (d.tsn) addTs({ n: d.tsn });
    const curDs = dsList.find((d) => U(d.n) === U(S && S.cds)) || dsList.find((d) => U(d.n) === 'STANDARD');
    const dsH = new Map(dsList.map((d) => [d, d === dsList.find((x) => U(x.n) === 'STANDARD') ? h.dimStd : H()]));
    const dsNameOf = (e) => { const u = U(e.dst); const d = (u && dsList.find((x) => U(x.n) === u)) || curDs; return cln(d.n); };
    const curTs = tsByU.get(U(S && S.cts)) || tsByU.get('STANDARD');

    /* ---------- Bản ghi khối (BLOCK_RECORD) ---------- */
    const brs = []; const brByName = new Map();
    const addBR = (name, o = {}) => { const r = Object.assign({ name, h: H(), bh: H(), eh: H(), layoutH: '0', buf: buf(), base: { x: 0, y: 0 }, anon: name.startsWith('*') && !/^\*(MODEL|PAPER)_SPACE/i.test(name), paper: false }, o); brs.push(r); brByName.set(name.toUpperCase(), r); return r; };
    const layouts = [{ name: 'Model', L: null }, ...doc.layouts.map((L) => ({ name: L.name, L }))];
    const active = doc.curLayout() || doc.layouts[0] || null;
    if (!doc.layouts.length) layouts.push({ name: 'Layout1', L: null }); // AutoCAD bắt buộc có *Paper_Space: chưa có layout giấy → "Layout1" rỗng (như bộ ghi DWG)
    const brModel = addBR('*Model_Space'); layouts[0].br = brModel;
    let pn = 0;
    for (const lo of layouts.slice(1)) lo.br = addBR(lo.L === active ? '*Paper_Space' : '*Paper_Space' + (pn++), { paper: true });
    for (const lo of layouts) { lo.h = H(); lo.br.layoutH = lo.h; }
    // Khối người dùng còn dùng
    const used = CAD.Blocks.keepNames(doc);
    const NI = CAD.Native.inserts(doc); // tham chiếu dựng từ MLINE / OLE còn nguyên: ghi lại đối tượng gốc, không ghi khối ẩn danh của nó
    for (const [k, b] of Object.entries(doc.blocks)) if (used.has(k) && !NI.skip.has(k.toUpperCase())) addBR(b.name, { user: b, base: b.base || { x: 0, y: 0 } });
    /* Số của đối tượng trong định nghĩa khối động (e.et): giữ số cũ, đối tượng mới lấy số kế tiếp */
    const nextTag = (b) => CAD.Cons.allEnts(b).reduce((m, x) => (Number.isInteger(x.et) && x.et >= m ? x.et + 1 : m), 0);
    for (const b of Object.values(doc.blocks)) if (used.has(String(b.name).toUpperCase()) && (CAD.Blocks.isDyn(b) || b.xg || (b.dyn && b.dyn.cp))) { const s = new Set(); let n = nextTag(b); for (const x of CAD.Cons.allEnts(b)) { if (!Number.isInteger(x.et) || s.has(x.et)) x.et = n++; s.add(x.et); } }
    for (const b of Object.values(doc.blocks)) { const d = b.dynOf && doc.blocks[String(b.dynOf).toUpperCase()]; if (d && b.ents.length === d.ents.length && b.ents.every((x, i) => x.et == null && x.type === d.ents[i].type)) b.ents.forEach((x, i) => { x.et = d.ents[i].et; }); } // khối *U do bản cũ ghi, thiếu số
    let an = 1; const anonName = (p) => { let n; do n = p + (an++); while (brByName.has(n.toUpperCase()) || doc.blocks[n.toUpperCase()]); return n; };
    const anonQueue = []; const repUser = (e, blk) => { const hid = new Set(); const L = CAD.Blocks.resolvedEnts(e, doc, hid); return { ents: L, base: blk.base || { x: 0, y: 0 }, hid, own: L.slice(L.length - (blk.cg || []).length) }; }; // khối *U có đối tượng riêng (không chung handle với định nghĩa), gồm cả đối tượng đang ẩn: AutoCAD đổi trạng thái hiển thị bằng cách bật tắt chúng
    /* ---------- Khối động: đồ thị ACAD_ENHANCEDBLOCK (tham số, grip, hành động) để AutoCAD sửa được tham số ----------
       Cấu trúc theo các tệp AutoCAD lưu: định nghĩa có từ điển mở rộng ACAD_ENHANCEDBLOCK → ACAD_EVALUATION_GRAPH (các nút + cạnh);
       tham chiếu khác mặc định → khối *U (EED AcDbBlockRepBTag trỏ về định nghĩa) + từ điển AcDbBlockRepresentation
       (ACDB_BLOCKREPRESENTATION_DATA + XRECORD giá trị theo id nút); tham chiếu mặc định trỏ thẳng vào định nghĩa. */
    const BK = CAD.Blocks; const dynPlans = new Map(); const dynObjQ = []; const dynCls = new Map(); let dynAny = false, arrAny = false;
    const kBase = (k) => String(k).replace(/#\d+$/, '');
    // điểm kéo giãn của đối tượng (thứ tự như AutoCAD: đường thẳng đầu/cuối, đỉnh polyline, điểm)
    const stretchPts = (x) => (x.type === 'line' ? [x.p1, x.p2] : x.type === 'pline' ? x.pts : x.type === 'point' ? [x.p] : x.type === 'solid' ? x.pts : null);
    const XTAG = { lin: [18597260, 25303744], xy: [2550941, 3467982], rot: [50242585, 68333042], flip: [6887019, 9372877], pt: [11324608, 15407465], pol: [11323277, 15401870], look: [18605567, 25317787], pstretch: [82519608, 111249311], user: [6894073, 9375021], vis: [135625452, 184556386], al: [82446124, 112284408],
      dh: [105960582, 676247459], dv: [758938381, 1206874891], dr: [517989848, 1481701003], flipgrip: [575085, 763560], algrip: [6886097, 9208651], stretch: [6895636, 9291323], move: [1553528, 2094574], scale: [2551693, 3435815], rotA: [4195796, 5656503] };
    const PTYPE = { lin: 'BLOCKLINEARPARAMETER', xy: 'BLOCKXYPARAMETER', rot: 'BLOCKROTATIONPARAMETER', flip: 'BLOCKFLIPPARAMETER', pt: 'BLOCKPOINTPARAMETER', pol: 'BLOCKPOLARPARAMETER', al: 'BLOCKALIGNMENTPARAMETER', bp: 'BLOCKBASEPOINTPARAMETER' };
    const ATYPE = { stretch: 'BLOCKSTRETCHACTION', move: 'BLOCKMOVEACTION', scale: 'BLOCKSCALEACTION', rot: 'BLOCKROTATEACTION', flip: 'BLOCKFLIPACTION', array: 'BLOCKARRAYACTION', pstretch: 'BLOCKPOLARSTRETCHACTION' };
    const CPP = { BREAKDATA: 'AcDbBreakData', ACAD_EVALUATION_GRAPH: 'AcDbEvalGraph', SPATIAL_FILTER: 'AcDbSpatialFilter', BLOCKGRIPLOCATIONCOMPONENT: 'AcDbBlockGripExpr', ACDB_BLOCKREPRESENTATION_DATA: 'AcDbBlockRepresentationData', BLOCKROTATEACTION: 'AcDbBlockRotateAction',
      BLOCKLINEARPARAMETER: 'AcDbBlockLinearParameter', BLOCKXYPARAMETER: 'AcDbBlockXYParameter', BLOCKROTATIONPARAMETER: 'AcDbBlockRotationParameter', BLOCKFLIPPARAMETER: 'AcDbBlockFlipParameter', BLOCKPOINTPARAMETER: 'AcDbBlockPointParameter',
      BLOCKVISIBILITYPARAMETER: 'AcDbBlockVisibilityParameter', BLOCKLINEARGRIP: 'AcDbBlockLinearGrip', BLOCKXYGRIP: 'AcDbBlockXYGrip', BLOCKROTATIONGRIP: 'AcDbBlockRotationGrip', BLOCKFLIPGRIP: 'AcDbBlockFlipGrip',
      BLOCKVISIBILITYGRIP: 'AcDbBlockVisibilityGrip', BLOCKSTRETCHACTION: 'AcDbBlockStretchAction', BLOCKMOVEACTION: 'AcDbBlockMoveAction', BLOCKSCALEACTION: 'AcDbBlockScaleAction', BLOCKFLIPACTION: 'AcDbBlockFlipAction', BLOCKARRAYACTION: 'AcDbBlockArrayAction',
      BLOCKPOLARPARAMETER: 'AcDbBlockPolarParameter', BLOCKPOLARGRIP: 'AcDbBlockPolarGrip', BLOCKPOLARSTRETCHACTION: 'AcDbBlockPolarStretchAction', BLOCKLOOKUPPARAMETER: 'AcDbBlockLookUpParameter', BLOCKLOOKUPGRIP: 'AcDbBlockLookUpGrip', BLOCKLOOKUPACTION: 'AcDbBlockLookupAction',
      ACDBASSOCNETWORK: 'AcDbAssocNetwork', ACDBASSOC2DCONSTRAINTGROUP: 'AcDbAssoc2dConstraintGroup', ACDBASSOCVARIABLE: 'AcDbAssocVariable', ACDBASSOCDEPENDENCY: 'AcDbAssocDependency', ACDBASSOCGEOMDEPENDENCY: 'AcDbAssocGeomDependency',
      ACDBASSOCVALUEDEPENDENCY: 'AcDbAssocValueDependency', ASSOCDIMDEPENDENCYBODY: 'AcDbAssocDimDependencyBody', BLOCKPARAMDEPENDENCYBODY: 'AcDbBlockParameterDependencyBody', ACDB_DYNAMICBLOCKPROXYNODE: 'AcDbDynamicBlockProxyNode',
      BLOCKUSERPARAMETER: 'AcDbBlockUserParameter', BLOCKPROPERTIESTABLE: 'AcDbBlockPropertiesTable', BLOCKPROPERTIESTABLEGRIP: 'AcDbBlockPropertiesTableGrip', BLOCKALIGNMENTPARAMETER: 'AcDbBlockAlignmentParameter', BLOCKALIGNMENTGRIP: 'AcDbBlockAlignmentGrip', BLOCKBASEPOINTPARAMETER: 'AcDbBlockBasepointParameter',
      BLOCKHORIZONTALCONSTRAINTPARAMETER: 'AcDbBlockHorizontalConstraintParameter', BLOCKVERTICALCONSTRAINTPARAMETER: 'AcDbBlockVerticalConstraintParameter', BLOCKALIGNEDCONSTRAINTPARAMETER: 'AcDbBlockAlignedConstraintParameter', BLOCKRADIALCONSTRAINTPARAMETER: 'AcDbBlockRadialConstraintParameter',
      BLOCKDIAMETRICCONSTRAINTPARAMETER: 'AcDbBlockDiametricConstraintParameter', BLOCKANGULARCONSTRAINTPARAMETER: 'AcDbBlockAngularConstraintParameter' };
    const clsFlag = (n) => (n === 'BREAKDATA' ? 1024 : n === 'BLOCKPARAMDEPENDENCYBODY' ? 1 : /^ACDBASSOC|^ASSOC/.test(n) ? 1025 : 1153);
    /* Đồ thị giữ nguyên từ AutoCAD (blk.xg, e.xr): ghi lại từng đối tượng, đổi ký hiệu handle thành handle mới */
    const rawPlans = new Map(); const netKids = []; let netH = null, netD = null;
    const ENT_T = { line: 'LINE', arc: 'ARC', circle: 'CIRCLE', pline: 'LWPOLYLINE', point: 'POINT', ellipse: 'ELLIPSE', spline: 'SPLINE', solid: 'SOLID', dim: 'DIMENSION', insert: 'INSERT', hatch: 'HATCH', attdef: 'ATTDEF' };
    // giữ JS: phát mã nhóm DXF, cấp handle
    const rawPlan = (blk) => {
      if (!blk || !blk.xg) return null; if (rawPlans.has(blk)) return rawPlans.get(blk); let P = null; const X = blk.xg;
      const unknown = X.recs.find((q) => !['DICTIONARY', 'XRECORD'].includes(q[0]) && !CPP[q[0]]);
      const ok = !unknown && X.sig === BK.geomSig(blk); const eb = new Map(); for (const e of blk.ents) if (e.bk) eb.set(e.bk, eb.has(e.bk) ? null : e);
      const need = new Set(); for (const [, g] of X.recs) for (let i = 1; i < g.length; i += 2) { const v = g[i]; if (typeof v === 'string' && v[0] === 'E' && rawIsH(g[i - 1])) need.add(v); }
      const hidH = new Map((X.hid || []).map((q) => [q[0], null]));
      if (ok && [...need].every((v) => { if (hidH.has(v.slice(1))) return true; const e = eb.get('h' + v.slice(1)); return e && ENT_T[e.type] || (e && e.type === 'text'); })) {
        for (const k of hidH.keys()) hidH.set(k, H());
        P = { blk, X, hs: X.recs.map(() => H()), xdh: H(), eb, hidH, react: new Map() };
        X.recs.forEach(([t, g], i) => { if (!/DEPENDENCY$/.test(t)) return; for (let k = 0; k < g.length; k += 2) if (g[k] === 330 && typeof g[k + 1] === 'string' && g[k + 1][0] === 'E') { const e = hidH.has(g[k + 1].slice(1)) ? g[k + 1].slice(1) : eb.get('h' + g[k + 1].slice(1)); if (!P.react.has(e)) P.react.set(e, []); P.react.get(e).push(P.hs[i]); } });
        if (X.recs.some((q) => q[0] === 'ACDBASSOCNETWORK') && !netH) { netH = H(); netD = H(); }
      } else CAD.DXF.lastWarnings.push('Khối động "' + blk.name + '": ' + (ok ? 'đối tượng của ràng buộc không ghi lại được' : unknown ? 'có loại tham số chưa hỗ trợ (' + unknown[0] + ')' : 'định nghĩa đã sửa') + (hasDims(blk) ? ', đồ thị được dựng lại cùng ràng buộc, tham số kích thước, grip và bảng thuộc tính' : BK.isDyn(blk) ? ', đồ thị được dựng lại từ các tham số' : ', đồ thị AutoCAD không được giữ'));
      rawPlans.set(blk, P); return P;
    };
    /** Tâm của Scale / Rotate như AutoCAD ghi (mã 1011): độ lệch khỏi điểm gốc của tham số, hoặc chính tâm đó khi độc lập */
    const baseOf = (a) => { const o = a.off || { x: 0, y: 0 }, b = a.bp; return a.dep || !b ? o : { x: b.x + o.x, y: b.y + o.y }; };
    const rawIsH = (c) => (c >= 320 && c <= 369) || (c >= 390 && c <= 399) || c === 1005;
    const rawIsI = (c) => (c >= 60 && c <= 79) || (c >= 90 && c <= 99) || (c >= 160 && c <= 179) || (c >= 270 && c <= 299) || (c >= 370 && c <= 389) || (c >= 400 && c <= 409) || (c >= 420 && c <= 429) || (c >= 440 && c <= 459) || (c >= 1060 && c <= 1071);
    const rawWrite = (recs, hs, tok) => recs.forEach(([t, g], i) => {
      w(0, t); w(5, hs[i]); if (t !== 'DICTIONARY' && t !== 'XRECORD') noteCls(t); let first = true; const L = [];
      for (let k = 0; k < g.length; k += 2) {
        const c = g[k], v = g[k + 1]; if (rawIsH(c)) { const h = tok(String(v)); if (t === 'ACDBASSOCNETWORK' && v === 'N' && first) { netKids.push(hs[i]); first = false; } L.push([c, h]); }
        else L.push([c, typeof v !== 'string' ? v : rawIsI(c) ? (v !== '' ? +v : v) : !isNaN(+v) && v.trim() !== '' && ((c >= 10 && c <= 59) || (c >= 110 && c <= 149) || (c >= 210 && c <= 239) || (c >= 1010 && c <= 1059)) ? +v : clean(v)]);
      }
      fm('PAIRS', L);
    });
    /** Kích thước ràng buộc ẩn của khối (bản ghi từ DXF hoặc DWG: dựng lại theo đúng thứ tự mã của DXF) */
    const rawHidden = (P, k, g, brh, type) => {
      const G1 = (c, d) => { for (let i = 0; i < g.length; i += 2) if (g[i] === c) return g[i + 1]; return d; }; const num = (c, d) => { const v = +G1(c, d); return Number.isFinite(v) ? v : 0; }; const p = (c) => ({ x: num(c, 0), y: num(c + 10, 0) });
      const sub = new Set(); for (let i = 0; i < g.length; i += 2) if (g[i] === 100) sub.add(g[i + 1]);
      const kind = sub.has('AcDbRadialDimension') ? 4 : sub.has('AcDbDiametricDimension') ? 3 : sub.has('AcDb2LineAngularDimension') ? 2 : sub.has('AcDb3PointAngularDimension') ? 5 : sub.has('AcDbRotatedDimension') ? 0 : sub.has('AcDbAlignedDimension') ? 1 : num(70, 0) & 7;
      const ln = String(G1(8, '0')), ds = dsList.find((x) => U(x.n) === U(G1(3, ''))) || curDs, col = G1(62), lt = G1(6); noteLayer(ln);
      const rs = P.react.get(k); const lts = lt && !/^BYLAYER$/i.test(lt); if (lts) noteLt(lt);
      fm('HIDHEAD', type || 'DIMENSION', P.hidH.get(k), rs ? [[rs]] : OFF, brh, cln(ln), lts ? [LT_NAME(lt)] : OFF, col != null ? [+col] : OFF);
      if (type === 'LINE') { fm('HIDLINE', p(10), p(11)); return; }
      fm('HIDDIM', p(10), p(11), kind, clean(String(G1(1, ''))), num(42, 0), clean(ds.n));
      if (kind < 2) fm('DIMLIN', p(13), p(14), kind ? OFF : [num(50, 0)]);
      else if (kind === 3 || kind === 4) fm('DIMRAD', kind === 4 ? 'AcDbRadialDimension' : 'AcDbDiametricDimension', p(15), num(40, 0));
      else fm('DIMANG', kind === 5 ? 'AcDb3PointAngularDimension' : 'AcDb2LineAngularDimension', p(13), p(14), p(15), kind === 2 ? [p(16)] : OFF);
    };
    const rawEmitDef = (P, brh, entH) => {
      fm('XDICT', P.xdh, brh, P.X.roots.map(([k, t]) => [k, P.hs[+t.slice(1)]]));
      let recs = P.X.recs; // khối *U có mạng riêng cùng trỏ tới nút tham số: nối thêm phụ thuộc của chúng (thiếu thì AutoCAD bỏ biến của *U)
      for (const n of P.dimN ? P.dimN.values() : []) {
        if (n.dep < 0 || n.rx.length < 2) continue; if (recs === P.X.recs) recs = recs.slice(); const g = recs[n.i][1], a = g[0] === 5 ? 2 : 0; let rx = [], r = g.slice(a), i = 0;
        if (r[0] === 102) { for (i = 2; i < r.length && r[i] !== 102; i += 2) if (String(r[i + 1])[0] === '#') rx.push(r[i], r[i + 1]); r = r.slice(i + 2); } for (const x of n.rx.slice(1)) rx.push(330, '=' + x);
        recs[n.i] = [recs[n.i][0], [...g.slice(0, a), 102, '{ACAD_REACTORS', ...rx, 102, '}', ...r]]; const d = recs[n.dep][1].slice(); let c = 0; for (let k = 0, on = false; k < d.length; k += 2) { if (d[k] === 100) on = d[k + 1] === 'AcDbAssocDependency'; else if (on && d[k] === 330 && ++c === 3) { d[k + 1] = '=' + n.rx[1]; break; } } recs[n.dep] = [recs[n.dep][0], d];
      }
      rawWrite(recs, P.hs, (v) => (v[0] === '=' ? v.slice(1) : v[0] === '#' ? P.hs[+v.slice(1)] : v[0] === 'E' ? P.hidH.get(v.slice(1)) || entH.get(P.eb.get('h' + v.slice(1))) || '0' : v === 'S' ? brh : v === 'O' ? P.xdh : v === 'N' ? netH || '0' : '0'));
    };
    const rawEmitIns = (xr, insH, xdh, defBrH) => {
      const hs = xr.recs.map(() => H());
      fm('XDICT', xdh, insH, xr.roots.map(([k, t]) => [k, hs[+t.slice(1)]])); xdClip(xdh);
      rawWrite(xr.recs, hs, (v) => (v[0] === '#' ? hs[+v.slice(1)] : v === 'O' ? xdh : v === 'D' ? defBrH : '0'));
    };
    /** Mạng ràng buộc gốc của bản vẽ: danh sách mạng của từng khối */
    const rawEmitNet = () => {
      fm('DICT', netD, h.root, [['ACAD_ASSOCNETWORK', netH]]);
      fm('ASNET', netH, netD); noteCls('ACDBASSOCNETWORK'); fm('ASACT', netD, '0', 0, 0); fm('ASROOT', netKids.length, netKids);
    };
    const dynGuid = (s) => { let a = 0x811c9dc5, b = 0x12345678; const hx = []; for (let r = 0; r < 4; r++) { for (const ch of String(s) + r) { a = Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0; b = Math.imul(b ^ a, 2246822519) >>> 0; } hx.push(((a ^ b) >>> 0).toString(16).toUpperCase().padStart(8, '0')); }
      const x = hx.join(''); return '{' + x.slice(0, 8) + '-' + x.slice(8, 12) + '-' + x.slice(12, 16) + '-' + x.slice(16, 20) + '-' + x.slice(20, 32) + '}'; };
    const noteCls = (t) => dynCls.set(t, (dynCls.get(t) || 0) + 1);
    /** Kế hoạch đồ thị của một định nghĩa (handle cấp sẵn; handle đối tượng của khối tra lúc ghi) — null: không có gì để ghi */
    const hasDims = (blk) => !!(blk && blk.dyn && blk.dyn.cp && blk.dyn.cp.vars.length && ((blk.cons && blk.cons.some(CAD.Cons.isDim)) || CAD.Cons.drives(blk.dyn.cp))); // khối có ràng buộc kích thước, hoặc bảng thuộc tính lái tham số thẳng/XY
    const CNODE = { dh: 'BLOCKHORIZONTALCONSTRAINTPARAMETER', dv: 'BLOCKVERTICALCONSTRAINTPARAMETER', da: 'BLOCKALIGNEDCONSTRAINTPARAMETER', dr: 'BLOCKRADIALCONSTRAINTPARAMETER', dd: 'BLOCKDIAMETRICCONSTRAINTPARAMETER', an: 'BLOCKANGULARCONSTRAINTPARAMETER' };
    const dimPts = (c, ents) => CAD.Cons.dimPts(c, ents);
    const dynPlan = (blk) => {
      if (dynPlans.has(blk)) return dynPlans.get(blk);
      let P = null;
      try {
        const A = dynModel(blk); const V = blk.dyn && blk.dyn.vis && blk.dyn.vis.states && blk.dyn.vis.states.length ? blk.dyn.vis : null;
        const prms = A ? A.params.filter((p) => PTYPE[p.t] && p.p1 && (p.t === 'pt' || p.t === 'bp' || p.p2)) : [];
        if (prms.length || V || hasDims(blk) || (blk.dyn && blk.dyn.user && blk.dyn.user.length)) P = buildPlan(blk, A, prms, V);
      } catch (err) { P = null; CAD.DXF.lastWarnings.push('Khối động "' + blk.name + '": không ghi được đồ thị (' + err.message + ')'); }
      dynPlans.set(blk, P); return P;
    };
    const buildPlan = (blk, A, prms, V) => {
      const nodes = []; let nid = 0; const used = new Set();
      const uname = (s) => { let n = String(s || 'Param'), k = 1; while (used.has(n.toUpperCase())) n = String(s) + (k++); used.add(n.toUpperCase()); return n; };
      const node = (type, o) => { const n = Object.assign({ id: ++nid, type, h: H(), inp: [] }, o); nodes.push(n); return n; };
      const byKey = (keys) => { const ks = new Set((keys || []).map(kBase)); return blk.ents.filter((x) => x.bk && ks.has(kBase(x.bk))); };
      const pn = new Map(); // id tham số (mô hình) → nút
      const addGrip = (type, par, loc, gcs, extra) => {
        const g = node(type, Object.assign({ grip: true, loc, par }, extra)); g.gc = gcs.map((nm) => { const c = node('BLOCKGRIPLOCATIONCOMPONENT', { gcName: nm, par }); c.inp.push({ src: par, n: 1 }); return c; });
        return g;
      };
      for (const p of prms) {
        const n = node(PTYPE[p.t], { P: p, name: uname(p.name || ({ lin: 'Linear', xy: 'XY', rot: 'Rotation', flip: 'Flip', pt: 'Point', pol: 'Polar', al: 'Alignment', bp: 'Base Point' })[p.t]), label: String(p.label || p.name || 'Distance') }); pn.set(p.id, n);
        if (p.t === 'lin') {
          if (p.mid) { n.bg = addGrip('BLOCKLINEARGRIP', n, p.p1, ['UpdatedBaseX', 'UpdatedBaseY'], { vec: G.sub(p.p1, p.p2) }); n.inp.push({ src: n.bg, n: 2 }); }
          n.eg = addGrip('BLOCKLINEARGRIP', n, p.p2, ['UpdatedEndX', 'UpdatedEndY'], { vec: G.sub(p.p2, p.p1) }); n.inp.push({ src: n.eg, n: 2 });
        } else if (p.t === 'xy' || p.t === 'rot' || p.t === 'pol') { n.eg = addGrip({ xy: 'BLOCKXYGRIP', rot: 'BLOCKROTATIONGRIP', pol: 'BLOCKPOLARGRIP' }[p.t], n, p.p2, ['UpdatedEndX', 'UpdatedEndY']); n.inp.push({ src: n.eg, n: 2 }); }
        else if (p.t === 'pt') { n.eg = addGrip('BLOCKXYGRIP', n, p.p1, ['UpdatedX', 'UpdatedY']); n.inp.push({ src: n.eg, n: 2 }); }
        else if (p.t === 'al') { n.bg = addGrip('BLOCKALIGNMENTGRIP', n, p.p1, ['UpdatedBaseX', 'UpdatedBaseY'], { vec: G.sub(p.p2, p.p1) }); n.inp.push({ src: n.bg, n: 1 }); }
        else if (p.t === 'flip') { n.bg = addGrip('BLOCKFLIPGRIP', n, p.p1, ['UpdatedFlip', 'UpdatedBaseX', 'UpdatedBaseY'], { vec: G.sub(p.p2, p.p1) }); n.inp.push({ src: n.bg, n: 1 }); }
      }
      let vn = null;
      if (V) { const loc = blk.base || { x: 0, y: 0 }; vn = node('BLOCKVISIBILITYPARAMETER', { V, loc, name: uname(V.name || 'Visibility'), label: String(V.name || 'Visibility State') }); vn.eg = addGrip('BLOCKVISIBILITYGRIP', vn, loc, ['UpdatedX', 'UpdatedY']); vn.inp.push({ src: vn.eg, n: 1 }); }
      const deps = []; let an = 0;
      for (const a of (A ? A.acts : [])) {
        const dn = pn.get(a.pid); if (!dn || !ATYPE[a.t]) continue; const pt = dn.P.t;
        const ok = { stretch: ['lin', 'xy', 'pt'], move: ['lin', 'xy', 'pt'], scale: ['lin', 'xy'], rot: ['rot'], flip: ['flip'], array: ['lin', 'xy'], pstretch: ['pol'] }[a.t].includes(pt); if (!ok) continue;
        const mk = (type, o) => { const n = node(type, Object.assign({ a, dn, name: uname(({ stretch: 'Stretch', move: 'Move', scale: 'Scale', rot: 'Rotate', flip: 'Flip', array: 'Array', pstretch: 'Polar Stretch' })[a.t] + (++an)) }, o)); n.inp.push({ src: dn, n: { stretch: 2, move: 2, scale: 3, rot: 1, flip: 4, array: 4, pstretch: 6 }[a.t] }); return n; };
        if (a.t === 'pstretch') {
          // kéo giãn cực: đối tượng chỉ quay (331, không nằm trong danh sách chọn 330) và đối tượng kéo giãn (332 + chỉ số điểm trong khung; đối tượng không có đỉnh: chỉ số 0 = dời cả đối tượng)
          const rot = byKey(a.keys), rs = new Set(rot), fr = a.frame; const st = [];
          if (fr) for (const x of (a.sel ? byKey(a.sel) : blk.ents)) { if (rs.has(x)) continue; const ps = stretchPts(x);
            if (ps) { const idx = []; ps.forEach((q, i) => { if (q.x >= fr.minx - 1e-9 && q.x <= fr.maxx + 1e-9 && q.y >= fr.miny - 1e-9 && q.y <= fr.maxy + 1e-9) idx.push(i); }); if (idx.length) st.push([x, idx]); } else if (E.inRect(x, fr, doc)) st.push([x, [0]]); }
          mk('BLOCKPOLARSTRETCHACTION', { st, rot, ents: st.map((q) => q[0]), frame: fr || { minx: dn.P.p2.x, maxx: dn.P.p2.x, miny: dn.P.p2.y, maxy: dn.P.p2.y } });
        } else if (a.t === 'stretch') {
          const fr = a.frame; if (!fr) continue; const sel = a.sel ? byKey(a.sel) : blk.ents; const st = [], mv = [];
          const inR = (q) => q.x >= fr.minx - 1e-9 && q.x <= fr.maxx + 1e-9 && q.y >= fr.miny - 1e-9 && q.y <= fr.maxy + 1e-9;
          for (const x of sel) { const ps = stretchPts(x); if (ps) { const idx = []; ps.forEach((q, i) => { if (inR(q)) idx.push(i); }); if (idx.length) st.push([x, idx]); } else if (E.inRect(x, fr, doc)) mv.push(x); }
          const n = mk('BLOCKSTRETCHACTION', { st, frame: fr }); deps.push([n, a]);
          if (mv.length) { const m = mk('BLOCKMOVEACTION', { ents: mv }); m.a = Object.assign({}, a, { t: 'move' }); }
        } else {
          const n = mk(ATYPE[a.t], { ents: byKey(a.keys) }); deps.push([n, a]);
          if (a.t === 'scale' || a.t === 'rot') { const bn = a.dep ? pn.get(a.bpid) || dn : dn; n.bn = bn; if (a.t === 'scale') { if (bn === dn) n.inp[0].n += 2; else n.inp.unshift({ src: bn, n: 2 }); } else { if (bn === dn) n.inp[0].n += 2; else n.inp.unshift({ src: bn, n: 2 }); } }
        }
      }
      // tham số bị hành động kéo theo (chuỗi): cạnh hành động → tham số; nếu tạo vòng thì bỏ cạnh nhưng vẫn giữ trong tập chọn (như AutoCAD)
      const reach = (from, to) => { const seen = new Set(); const st = [from]; while (st.length) { const x = st.pop(); if (x === to) return true; if (seen.has(x)) continue; seen.add(x); for (const y of nodes) if (y.inp.some((i) => i.src === x)) st.push(y); } return false; };
      for (const [n, a] of deps) {
        n.dep = []; const ids = [...new Set([...(a.prm || []), ...(a.pp || []).map((q) => q[0])])];
        for (const k of a.ka || []) { const t = deps.find((q) => q[1].k === k); if (t && t[0] !== n && !ids.includes(t[0])) ids.push(t[0]); } // hành động Scale / Rotate nằm trong tập chọn: tâm phóng, tâm xoay của nó đi theo
        for (const id of ids) { const q = typeof id === 'object' ? id : pn.get(id); if (!q || q === n.dn) continue; if (!reach(q, n)) q.inp.push({ src: n, n: 1 }); n.dep.push(q); }
        if (n.type === 'BLOCKSTRETCHACTION') n.pp = (a.pp || []).filter((x) => n.dep.includes(pn.get(x[0]))).map((x) => [pn.get(x[0]), x[1]]);
      }
      // bảng tra: tham số tra (nhãn + grip) và hành động tra nối hai chiều với các tham số có cột
      BK.lookTables(blk.dyn).forEach((T, i) => lookNodes(blk, A, T, { node, addGrip, uname, pn, vn }, i));
      // tham số người dùng: nút đứng riêng + biến ACDBASSOCVARIABLE trong mạng của khối
      const us = (blk.dyn.user || []).map((p) => { used.add(p.name.toUpperCase()); return node('BLOCKUSERPARAMETER', { U: p, name: '', loc: blk.base || { x: 0, y: 0 }, vh: H() }); });
      // tham số kích thước: mỗi kích thước một nút tham số ràng buộc (không grip) + biến của mạng
      const cvs = []; if (hasDims(blk)) {
        const km = CAD.Cons.keyMap(CAD.Cons.allEnts(blk)), cs = CAD.Cons.settle(blk.cons || [], km).filter(CAD.Cons.isDim);
        for (const q of blk.dyn.cp.vars) {
          const c = cs.find((x) => String(x.n).toUpperCase() === q.n.toUpperCase()), vh = H(), o = { q, vh, n: null }; cvs.push(o);
          if (c && (q.id != null || (blk.dyn.cp.table && blk.dyn.cp.table.cols.includes(q.n)))) { const ps = dimPts(c, km); if (ps) { /* kích thước thường (không phải tham số) không có nút: AutoCAD sẽ hiện nó thành thuộc tính */ const n = o.n = node(CNODE[c.k], { C: q, con: c, ps, name: uname(q.n), rx: [] });
            if (q.id != null && q.g) { const u = c.k === 'dv' ? { x: 0, y: Math.sign(ps[1].y - ps[0].y) || 1 } : c.k === 'dh' ? { x: Math.sign(ps[1].x - ps[0].x) || 1, y: 0 } : G.norm(G.sub(ps[1], ps[0])), go = q.gp || [0, 0];
              if (q.g & 1) { n.bg = addGrip('BLOCKLINEARGRIP', n, ps[0], ['UpdatedBaseX', 'UpdatedBaseY'], { vec: { x: -u.x, y: -u.y } }); n.inp.push({ src: n.bg, n: 2 }); }
              if (q.g & 2) { n.eg = addGrip('BLOCKLINEARGRIP', n, G.add(ps[1], { x: go[0], y: go[1] }), ['UpdatedEndX', 'UpdatedEndY'], { vec: u }); n.inp.push({ src: n.eg, n: 2 }); } } } }
          else if (q.u) o.n = node('BLOCKUSERPARAMETER', { U: { name: q.n, t: q.t === 'text' ? 'text' : 'real', v: q.v }, name: '', loc: blk.base || { x: 0, y: 0 }, vh });
        }
        const T = BK.flatTable(blk); // bảng thuộc tính (AutoCAD không nhận cột trỏ tới bảng tra: đổi thành cột của các tham số mà bảng tra lái): tham số một điểm + grip, nối hai chiều với các tham số của cột
        if (T && T.rows.length) {
          const cn = T.cols.map((n) => { if (n === BK.VISCOL) return vn && { n: vn, q: { n, prop: 'VisibilityState', ck: 'vis' } }; const g = BK.isAgCol(n) && /^@(\d+)/.exec(n), m = g && pn.get(+g[1]); return g ? m && { n: m, q: { n, prop: BK.colProp(blk.dyn, n), ck: BK.colKind(blk.dyn, n) } } : cvs.find((o) => o.q.n === n); }); if (cn.every((o) => o && o.n)) {
            const at = T.at || blk.base || { x: 0, y: 0 }, tn = node('BLOCKPROPERTIESTABLE', { T, cn: cn.map((o) => o.n), cq: cn.map((o) => o.q), loc: at, name: uname('Block Table') });
            if (T.gp) { tn.eg = addGrip('BLOCKPROPERTIESTABLEGRIP', tn, T.gp, ['UpdatedX', 'UpdatedY']); tn.inp.push({ src: tn.eg, n: 1 }); } tn.cyc = tn.cn.map((n) => [tn, n]);
          }
        }
      }
      for (const [n, a] of deps) { // hành động có tham số kích thước trong tập chọn (lật cả khối: mọi tham số kích thước) — như AutoCAD: chỉ ghi vào tập chọn, không có cạnh
        const all = n.type === 'BLOCKFLIPACTION' && blk.dyn.flip && !blk.dyn.flip.keys; for (const o of cvs) if (o.n && o.q.id != null && !o.q.u && (all || (blk.dyn.ag && !pn.has(o.q.id) && (a.prm || []).includes(o.q.id)))) n.dep.push(o.n);
      }
      if (cvs.length) node('ACDB_DYNAMICBLOCKPROXYNODE', { proxy: true }); // AutoCAD cần nút này để tính lại khối có tham số kích thước (thiếu thì hành động ở khối *U không chạy)
      let net = null; if (us.length || cvs.length) { net = { d: H(), n: H() }; noteCls('ACDBASSOCVARIABLE'); if (!netH) { netH = H(); netD = H(); } }
      // cạnh: theo thứ tự nút đích; danh sách liên kết vào/ra
      const idx = new Map(nodes.map((n, i) => [n, i])); const edges = [];
      for (const n of nodes) for (const i of n.inp) edges.push({ s: idx.get(i.src), d: idx.get(n), n: i.n });
      const lists = nodes.map(() => [-1, -1, -1, -1]); const cyc = nodes.flatMap((n) => n.cyc || []);
      for (const [a, b] of cyc) { edges.push({ s: idx.get(a), d: idx.get(b), n: 1, rev: edges.length + 1 }, { s: idx.get(b), d: idx.get(a), n: 1, rev: edges.length }); } // cạnh hai chiều (cờ 4) trỏ lẫn nhau
      const el = edges.map((e) => [-1, -1, -1, -1, e.rev == null ? -1 : e.rev]);
      edges.forEach((e, k) => {
        const L = lists[e.d]; if (L[1] >= 0) { el[L[1]][1] = k; el[k][0] = L[1]; } else L[0] = k; L[1] = k;
        const O = lists[e.s]; if (O[3] >= 0) { el[O[3]][3] = k; el[k][2] = O[3]; } else O[2] = k; O[3] = k;
      });
      for (const n of nodes) noteCls(n.type);
      return { blk, A, nodes, edges, lists, el, vn, pn, us, cvs, net, gh: H(), dh: H(), guid: null };
    };
    /** Nút bảng tra: mỗi tham số có trong các dòng thành một cột (khoảng cách, góc, X/Y, trạng thái), cột cuối là nhãn dòng */
    const lookNodes = (blk, A, T, K, ti) => {
      const { node, addGrip, uname, pn, vn } = K; const num = (x) => { const t = Number(x).toPrecision(16); return t.includes('e') ? String(x) : t; };
      const val = (row, p) => { const v = row.v || {}; const k = A.gm ? A.gm.find((x) => x[0] === p.id) : null; return k ? v[k[1]] : (v.gv || {})[p.id]; };
      const cols = [];
      for (const p of (A ? A.params : [])) {
        const n = pn.get(p.id); if (!n || !T.rows.some((r) => val(r, p) != null)) continue;
        const C = (prop, vt, un, f) => cols.push({ n, prop, vt, un, f: (r) => { const v = val(r, p); return v == null ? '' : f(v); } });
        if (p.t === 'lin') C('UpdatedDistance', 40, 2, num); else if (p.t === 'rot') C('UpdatedAngle', 40, 1, num);
        else if (p.t === 'xy') { C('UpdatedDistanceX', 40, 2, (v) => num(v.x)); C('UpdatedDistanceY', 40, 2, (v) => num(v.y)); }
        else if (p.t === 'pol') { C('UpdatedDistance', 40, 2, (v) => num(v.d)); C('UpdatedAngle', 40, 1, (v) => num(v.a)); }
        else if (p.t === 'flip') C('UpdatedFlip', 1, 0, (v) => (v ? 'Flipped' : 'Not flipped'));
      }
      if (vn && T.rows.some((r) => r.v && r.v.vis != null)) cols.push({ n: vn, prop: 'VisibilityState', vt: 1, un: 0, f: (r) => (r.v.vis == null ? '' : String(r.v.vis)) });
      if (!cols.length) return;
      const loc = T.at || blk.base || { x: 0, y: 0 }, tn = BK.lookName(T, ti); const ln = node('BLOCKLOOKUPPARAMETER', { look: T, loc, name: uname(tn), label: tn });
      ln.eg = addGrip('BLOCKLOOKUPGRIP', ln, loc, ['UpdatedX', 'UpdatedY']); ln.inp.push({ src: ln.eg, n: 1 });
      const key = (r) => cols.map((c) => c.f(r)).join('\u0001'); const uniq = new Set(T.rows.map(key)).size === T.rows.length && new Set(T.rows.map((r) => r.label)).size === T.rows.length;
      const an = node('BLOCKLOOKUPACTION', { look: T, cols, uniq, loc, name: uname('Lookup Table') }); ln.act = an; an.ln = ln;
      an.cyc = []; const seen = new Set(); for (const c of cols) if (!seen.has(c.n)) { seen.add(c.n); an.cyc.push([c.n, an]); } an.cyc.push([ln, an]);
    };
    /** id nút → loại giá trị, để khi đọc lại hiểu được giá trị AutoCAD đã sửa: 'a<id tham số>', 'vis', 'u<tên>' */
    const nodeMap = (P) => { const m = {}; for (const n of P.nodes) { if (n.P && n.P.t !== 'bp' && n.P.t !== 'al') m[n.id] = 'a' + n.P.id; else if (n === P.vn) m[n.id] = 'vis'; else if (n.U && P.us.includes(n)) m[n.id] = 'u' + n.U.name; } return m; };
    /** Giá trị và vị trí điểm của tham số ở một tham chiếu (chạy mô hình tổng quát) */
    const dynState = (P, e) => {
      if (!P.A || !P.A.params.length) return { pos: {}, vals: {} };
      if (P.blk.dyn.ag) return BK.agRun(P.blk, { dyn: { gv: P.A.gv(e) } }, doc, P.blk.ents);
      const pol = P.A.params.filter((p) => p.t === 'pol'); const tmp = { name: P.blk.name, ents: P.blk.ents, base: P.blk.base, dyn: { ag: { params: P.A.params.filter((p) => p.t !== 'pol'), acts: P.A.acts.filter((a) => a.t !== 'pstretch') } } };
      const R = BK.agRun(tmp, { dyn: { gv: P.A.gv(e) } }, doc, P.blk.ents);
      for (const p of pol) { const v = BK.polarVal(P.blk.dyn, e), c = R.pos[p.id] = { p1: p.p1, p2: G.polar(p.p1, v.a, v.d) }; for (const a of P.A.acts) if (a.t === 'flip' && (a.prm || []).includes(p.id) && R.vals[a.pid]) { const f = R.pos[a.pid], m = CAD.M.mirror(f.p1, f.p2); c.p1 = CAD.M.apply(m, c.p1); c.p2 = CAD.M.apply(m, c.p2); } }
      return R;
    };
    // giữ JS: so giá trị tham số của tham chiếu với mặc định
    const dynIsDefault = (P, e) => {
      const B = P.blk.dyn;
      if (B.polar) { const v = BK.polarVal(B, e), d = BK.polarVal(B, null); if (Math.abs(v.d - d.d) > 1e-9 || Math.abs(Math.sin((v.a - d.a) / 2)) > 1e-10) return false; }
      if (P.vn) { const s = BK.visState(P.blk, e); const d = BK.visState(P.blk, null); if (s !== d) return false; }
      if (P.us.some((n) => BK.userVal(n.U, e) !== n.U.v)) return false;
      if (P.cvs.length && e && e.dyn && e.dyn.cv && Object.keys(e.dyn.cv).length) return false;
      const { vals } = dynState(P, e);
      for (const p of (P.A ? P.A.params : [])) { if (p.t === 'pol' && B.polar) continue; const v = vals[p.id], d = BK.agDefault(p); if (v == null) continue;
        if (p.t === 'pol') { if (Math.abs(v.d - d.d) > 1e-9 || Math.abs(Math.sin((v.a - d.a) / 2)) > 1e-10) return false; continue; }
        if (typeof d === 'number') { if (Math.abs(v - d) > 1e-9) return false; } else if (typeof d === 'boolean') { if (!!v !== d) return false; } else if (d && (Math.abs(v.x - d.x) > 1e-9 || Math.abs(v.y - d.y) > 1e-9)) return false; }
      return true;
    };
    /** Ghi các nút + đồ thị + từ điển của định nghĩa (vào OBJECTS); entH: đối tượng của khối → handle */
    const dynEmitDef = (P, brh, entH) => {
      const hOf = (x) => entH.get(x); const hs = (list) => list.map(hOf).filter(Boolean);
      const allEnts = hs(P.blk.ents);
      const paramH = P.nodes.filter((n) => n !== P.vn && n !== (P.vn && P.vn.eg) && (/PARAMETER$/.test(n.type) || n.grip)).map((n) => n.h);
      fm('XDICT', P.dh, brh, [['ACAD_ENHANCEDBLOCK', P.gh], ...(P.net ? [['ACAD_ASSOCNETWORK', P.net.d]] : [])]);
      fm('EVGRAPH', P.gh, P.dh, P.nodes.length, P.nodes.length, P.nodes.map((n, i) => [i, n.id, n.h, P.lists[i]]), P.edges.map((e, k) => [k, e.rev == null ? 0 : 4, e.n, e.s, e.d, P.el[k]]));
      noteCls('ACAD_EVALUATION_GRAPH');
      const head = (n) => fm('EVNODE', n.type, n.h, n.rx && n.rx.length ? [[n.rx]] : OFF, P.gh, n.id);
      const elem = (nm) => fm('BELEM', clean(nm)), prm = (on) => fm('BPARAM', on), pt1 = (p, g) => fm('BP1', p, g), one = (v) => (v ? [v] : OFF);
      const grips = (g1, g2, bg, eg, ex, ey, mid) => fm('BP2GRIP', g1, g2, bg ? 1 : 0, one(bg), bg ? 1 : 0, one(bg), eg ? 1 : 0, eg ? [[eg, ex]] : OFF, eg ? 1 : 0, eg ? [[eg, ey]] : OFF, mid);
      const lab = (p) => G.add(p, { x: 0, y: 0 });
      for (const n of P.nodes) {
        if (n.proxy) { head(n); continue; }
        if (n.type === 'BLOCKGRIPLOCATIONCOMPONENT') { head(n); fm('BGRIPX', n.par.id, n.gcName); continue; }
        if (n.grip) {
          const fl = n.type === 'BLOCKFLIPGRIP' ? 1 : 0; head(n); elem('Grip');
          fm('BGRIP', n.gc[fl].id, n.gc[fl + 1].id, n.loc, n.type === 'BLOCKVISIBILITYGRIP' || n.type === 'BLOCKPROPERTIESTABLEGRIP' ? 0 : 1); if (n.type === 'BLOCKPROPERTIESTABLEGRIP') continue; w(100, CPP[n.type]);
          if (n.vec && (fl || n.type === 'BLOCKLINEARGRIP' || n.type === 'BLOCKALIGNMENTGRIP')) fm('BVEC', n.vec.x, n.vec.y); if (fl) wi(93, n.gc[0].id);
          continue;
        }
        if (n === P.vn) {
          const V = n.V; head(n); elem(n.name); prm(1); pt1(n.loc, n.eg.id);
          fm('BVIS', clean(n.label), allEnts.length, allEnts, V.states.length, V.states.map((s) => { const hide = new Set(s.hide || []), vis = hs(P.blk.ents.filter((x) => !(x.bk && hide.has(x.bk)))); return [clean(s.name), vis.length, vis, paramH.length, paramH]; }));
          continue;
        }
        if (n.C) {
          const q = n.C, k = n.con.k, ln = /^d[hva]$/.test(k), bg = n.bg ? n.bg.id : 0, eg = n.eg ? n.eg.id : 0, L = q.list || [], g = q.rng || []; head(n); elem(n.name); prm(q.id == null ? 0 : 1); fm('BP2', n.ps[0], n.ps[1]);
          grips(bg, eg, bg, eg, 'DisplacementX', 'DisplacementY', 0); fm('BCON', n.rx[0] || '0', ln ? 'AcDbBlockLinearConstraintParameter' : CPP[n.type]);
          const r = [0, 1, 2].map((i) => (L.length ? 0 : g[i] || 0)); fm('BCONV', k === 'an' ? [[n.ps[2], n.ps[1]]] : OFF, clean(q.n), k === 'an' ? ON : OFF, L.length ? 8 : (g[0] != null ? 1 : 0) | (g[1] != null ? 2 : 0) | (g[2] != null ? 4 : 0), r[0], r[1], r[2], L.length, L);
          if (ln) w(100, CPP[n.type]); continue;
        }
        if (n.T) {
          const T = n.T, cell = (v, ck) => (typeof v === 'boolean' ? [[170, 70], [171, v ? 1 : 0]] : typeof v === 'number' ? [[170, 40], [140, ck === 'ang' ? G.rad(v) : v]] : [[170, 1], [300, clean(v)]]);
          head(n); elem('Block Table'); prm(1); pt1(n.loc, n.eg ? n.eg.id : 0);
          fm('BTABLE', clean(T.name || 'Block Table1'), n.cn.length, n.cn.map((c, i) => { const q = n.cq[i]; return [c.h, /^@.*\.[ya]$/.test(q.n) ? 1 : 0, q.prop || (c.U ? 'UserVariable' : c.con.k === 'an' ? 'UpdatedAngle' : 'UpdatedDistance'), c.id, q.t === 'text' || q.ck === 'vis' ? [[170, 1], [300, 'Custom']] : [[170, -9999]]]; }),
            T.rows.length, T.rows.map((r, k) => [k, r.flatMap((v, j) => cell(v, n.cq[j].ck))]), T.rows.length, T.free ? 0 : 1); continue;
        }
        if (n.U) {
          head(n); elem(n.name); prm(1); pt1(n.loc, 0); fm('BUSER', n.vh, BK.USER_T.indexOf(n.U.t)); continue;
        }
        if (n.type === 'BLOCKLOOKUPPARAMETER') {
          head(n); elem(n.name); prm(1); pt1(n.loc, n.eg.id); fm('BLOOKP', clean(n.label), n.act.id); continue;
        }
        if (n.type === 'BLOCKLOOKUPACTION') {
          const rows = n.look.rows; head(n); elem(n.name);
          fm('BLOOKA', n.loc, rows.length, n.cols.length + 1, rows.flatMap((r) => [...n.cols.map((c) => clean(c.f(r))), clean(r.label)]), n.cols.map((c) => [c.n.id, c.vt, c.un, c.prop]), n.ln.id, n.uniq ? 1 : 0); continue;
        }
        if (n.P) {
          const p = n.P; head(n); elem(n.name); prm(1);
          if (p.t === 'pt') { fm('BPOINT', p.p1, n.eg.id, n.eg.id, n.eg.id, clean(n.label), p.p1); continue; }
          if (p.t === 'bp') { fm('BBASE', p.p1); continue; }
          fm('BP2', p.p1, p.p2);
          if (p.t === 'al') { fm('BALIGN', n.bg.id, p.tan ? 0 : 1); continue; }
          const bg = n.bg && p.t !== 'flip' ? n.bg.id : 0, eg = n.eg ? n.eg.id : 0;
          grips(p.t === 'flip' ? n.bg.id : bg, eg, bg, eg, 'UpdatedX', 'UpdatedY', p.mid ? 1 : 0); const nm = clean(n.label);
          if (p.t === 'lin') fm('BLIN', nm); else if (p.t === 'rot') fm('BROT', nm, p.p2); else if (p.t === 'xy') fm('BXY', p.ly ? clean(p.ly) : nm + ' Y', p.lx ? clean(p.lx) : nm + ' X');
          else if (p.t === 'pol') fm('BPOLAR', nm); else if (p.t === 'flip') fm('BFLIP', nm, G.mid(p.p1, p.p2), n.bg.id);
          continue;
        }
        // hành động
        const a = n.a, pid = n.dn.id; const dep = n.dep || [];
        const sel = [...hs(n.st ? n.st.map((q) => q[0]) : n.ents || []), ...dep.flatMap((q) => [q.h, ...[q.bg, q.eg].filter(Boolean).map((g) => g.h)])];
        head(n); elem(n.name); fm('BACT', dep.length, dep.map((q) => q.id), sel.length, sel, lab(n.dn.P.p2 || n.dn.P.p1));
        const withBase = () => { const bid = n.bn ? n.bn.id : pid; fm('BABASE', bid, bid, baseOf(a), a.dep ? 1 : 0); }, mul = a.mul == null ? 1 : a.mul;
        if (n.type === 'BLOCKMOVEACTION') fm('BMOVE', pid, a.px || 'XDelta', pid, a.py || 'YDelta', mul, a.ang || 0);
        else if (n.type === 'BLOCKSTRETCHACTION') {
          const f = n.frame, st = n.st.filter((q) => hOf(q[0]));
          fm('BSTRETCH', pid, a.px || 'EndXDelta', pid, a.py || 'EndYDelta', f.minx, f.miny, f.maxx, f.maxy, st.length, st.map(([x, idx]) => [hOf(x), idx.length, idx]), n.pp.length, n.pp.map(([q, idx]) => [q.id, idx.length, idx]), mul, a.ang || 0);
        } else if (n.type === 'BLOCKPOLARSTRETCHACTION') {
          const f = n.frame, rh = hs(n.rot), st = n.st.filter((q) => hOf(q[0]));
          fm('BPSTRETCH', pid, pid, pid, pid, pid, pid, f.maxx, f.maxy, f.minx, f.miny, rh.length, rh, st.length, st.map(([x, idx]) => [hOf(x), idx.length, idx]));
        } else if (n.type === 'BLOCKSCALEACTION') { withBase(); fm('BSCALE', pid, pid, pid); }
        else if (n.type === 'BLOCKROTATEACTION') { withBase(); fm('BROTA', pid); }
        else if (n.type === 'BLOCKFLIPACTION') fm('BFLIPA', pid, pid, pid, pid);
        else if (n.type === 'BLOCKARRAYACTION') fm('BARRAY', pid, pid, pid, pid, a.gy || a.gap || 1, a.gx || a.gap || 1);
      }
    };
    /** Biến của mạng ràng buộc: tên, biểu thức, giá trị (số: 40, chữ: 1) */
    const emitVar = (h1, net, k, q, v, L) => { // L: danh sách phụ thuộc giá trị của từng biến (depVars)
      const tx = typeof v !== 'number', rx = L.on.get(h1) || [], my = L.of.get(h1) || []; noteCls('ACDBASSOCVARIABLE');
      fm('ASVAR', h1, rx.length ? [[rx]] : OFF); fm('ASACT', net, net, k, my.length); varBody(q.n, tx ? '' : q.x || String(v), v, my);
      my.forEach((x, i) => valueDep(x.h, h1, x.to, x.v, i + 1, rx0(L, x)));
    };
    const varBody = (n, x, v, my) => { const tx = typeof v !== 'number'; fm('ASVARV', clean(n), clean(x), tx ? [clean(String(v))] : OFF, tx ? OFF : [realStr(v)], my.length, my.map((x, i) => [x.h, i])); };
    const rx0 = (L, x) => { const a = L.on.get(x.to) || [], i = a.indexOf(x.h); return [a[i - 1] || '0', a[i + 1] || '0']; };
    /** Phụ thuộc giá trị: kích thước hoặc biến có biểu thức → biến */
    const valueDep = (hh, own, to, v, i, near) => { noteCls('ACDBASSOCVALUEDEPENDENCY'); fm('ASVDEP', hh, own, to, near[0], near[1], i, realStr(v)); };
    /** Biến nào phụ thuộc biến nào (theo biểu thức) và kích thước nào dùng biến. vars: [{ q, vh, v }] */
    const depVars = (cq, vars) => {
      const by = new Map(vars.map((o) => [o.q.n.toUpperCase(), o])), on = new Map(), of = new Map(), add = (to, hh) => { if (!on.has(to)) on.set(to, []); on.get(to).push(hh); };
      for (const x of cq ? cq.dims : []) if (x.vr !== '0') add(x.vr, x.v);
      for (const o of vars) { const L = []; if (o.q.x && typeof o.v === 'number') for (const s of new Set((String(o.q.x).match(/[\p{L}_][\p{L}\p{N}_]*/gu) || []).map((t) => t.toUpperCase()))) { const t = by.get(s); if (t && t !== o) { const x = { h: H(), to: t.vh, v: t.v }; L.push(x); add(t.vh, x.h); } } if (L.length) of.set(o.vh, L); }
      const L = { on, of }; if (cq) cq.dv = L; return L;
    };
    const realStr = (v) => (Number.isInteger(v) && Math.abs(v) < 1e15 ? v + '.0' : String(v)); // thiếu dấu chấm: AutoCAD hiểu là số nguyên
    /** Mạng của khối: các biến của tham số người dùng (như AutoCAD) */
    const dynEmitNet = (P) => {
      const { d, n } = P.net, cq = P.cq, us = P.us || []; netKids.push(n);
      fm('DICT', d, P.dh, [['ACAD_ASSOCNETWORK', n]]); fm('ASNET', n, d); noteCls('ACDBASSOCNETWORK'); fm('ASACT', d, netH, netKids.length, 0);
      const m = us.length + (cq ? 1 : 0) + P.cvs.length; fm('ASLIST', m, m, [...us, ...P.cvs].map((x) => x.vh).concat(cq ? [cq.grp] : []));
      const dv = depVars(cq, [...P.cvs.map((o) => ({ q: o.q, vh: o.vh, v: o.q.v })), ...us.map((u) => ({ q: { n: u.U.name, x: '' }, vh: u.vh, v: u.U.v }))]); if (cq) consGroup(cq, n, us.length + 1);
      P.cvs.forEach((o, i) => emitVar(o.vh, n, us.length + 2 + i, o.q, o.q.v, dv));
      us.forEach((u, i) => { const v = u.U.t === 'text' ? String(u.U.v) : u.U.v; fm('ASVAR', u.vh, OFF); fm('ASACT', n, n, i + 1, 0); varBody(u.U.name, u.U.t === 'text' ? '' : String(v), v, []); });
    };
    /** Từ điển AcDbBlockRepresentation của một tham chiếu *U (OBJECTS) */
    const dynEmitIns = (P, e, insH, xdh, defBrH) => {
      const DS = dynState(P, e), { pos } = DS, V0 = P.A ? P.A.gv(e) : {}, mir = new Set(); for (const n of P.nodes) if (n.type === 'BLOCKFLIPACTION' && V0[n.a.pid]) for (const q of n.dep || []) { if (mir.has(q)) mir.delete(q); else mir.add(q); } // tham số bị lật lẻ lần: pháp tuyến đổi dấu
      const rec = []; const Z = { x: 0, y: 0 }; const now = P.cvs.length ? CAD.Cons.keyMap(BK.dynEnts(P.blk, e, doc).concat(CAD.Cons.cgOf(P.blk, BK.cvSet(P.blk.dyn, e)))) : null, cvv = P.cvs.length ? CAD.Cons.varValues(CAD.Cons.allVars(P.blk.dyn), BK.cvSet(P.blk.dyn, e)) : null;
      for (const n of P.nodes) {
        const g = [], nz = mir.has(n) ? 1 : -1;
        const pts = (...ps) => { for (const [p, z] of ps) g.push([10, p.x], [20, p.y], [30, z || 0]); };
        if (n.P && n.P.t === 'bp') continue; if (n.P) { const c = pos[n.P.id] || { p1: n.P.p1, p2: n.P.p2 }; const t = n.P.t;
          if (t === 'pt') pts([c.p1]); else if (t === 'lin' || t === 'xy' || t === 'al') pts([c.p1], [c.p2], [Z, nz]); else if (t === 'rot' || t === 'pol') pts([c.p1], [c.p2], [Z, nz], [DS.glb && mir.has(n) ? G.add(c.p1, DS.glb(n.P, G.sub(n.P.p2, n.P.p1))) : n.P.p2]);
          else if (t === 'flip') { pts([c.p1], [c.p2], [Z, nz]); const v = P.A.gv(e)[n.P.id]; g.push([70, v ? 1 : 0]); }
          rec.push([n, XTAG[t], g]);
        } else if (n === P.vn) { pts([n.loc]); const s = BK.visState(P.blk, e); g.push([1, clean(s ? s.name : '')]); rec.push([n, XTAG.vis, g]); }
        else if (n.C) { const t = XTAG[n.con.k], c = t && dimPts(n.con, now); if (c) { pts([c[0]], [c[1]], [Z, nz]); rec.push([n, t, g]); } }
        else if (n.U) { pts([n.loc]); const cv = cvv && !P.us.includes(n) ? cvv.get(n.U.name.toUpperCase()) : null, q = cv != null ? cv : BK.userVal(n.U, e); g.push(n.U.t === 'text' ? [1, clean(q)] : [40, q]); rec.push([n, XTAG.user, g]); }
        else if (n.type === 'BLOCKLOOKUPPARAMETER') { pts([n.loc]); const r = BK.lookupRow(P.blk, e, n.look); g.push([1, clean(r ? r.label : 'Custom')]); rec.push([n, XTAG.look, g]); }
        else if (n.type === 'BLOCKPOLARSTRETCHACTION') { g.push([40, 0]); rec.push([n, XTAG.pstretch, g]); }
        else if (n.type === 'BLOCKFLIPGRIP') { const v = P.A.gv(e)[n.par.P.id]; g.push([70, 0], [70, v ? 1 : 0]); rec.push([n, XTAG.flipgrip, g]); }
        else if (n.type === 'BLOCKALIGNMENTGRIP') { g.push([70, mir.has(n.par) ? 1 : 0]); rec.push([n, XTAG.algrip, g]); }
        else if (n.type === 'BLOCKSTRETCHACTION' || n.type === 'BLOCKMOVEACTION') { g.push([40, 0]); rec.push([n, XTAG[n.type === 'BLOCKMOVEACTION' ? 'move' : 'stretch'], g]); }
        else if (n.type === 'BLOCKSCALEACTION' || n.type === 'BLOCKROTATEACTION') { pts([(n.a.k && DS.bases && DS.bases[n.a.k]) || baseOf(n.a)]); rec.push([n, XTAG[n.type === 'BLOCKSCALEACTION' ? 'scale' : 'rotA'], g]); }
      }
      emitRep(rec, insH, xdh, defBrH);
    };
    const emitRep = (rec, insH, xdh, defBrH) => {
      const d2 = H(), rd = H(), d3 = H(), d4 = H(), xs = rec.map(() => H());
      fm('XDICT', xdh, insH, [['AcDbBlockRepresentation', d2]]); xdClip(xdh);
      fm('XDICTR', d2, xdh, [['AcDbRepData', rd], ['AppDataCache', d3]]); fm('BREPDATA', rd, d2, defBrH); noteCls('ACDB_BLOCKREPRESENTATION_DATA');
      fm('XDICTR', d3, d2, [['ACAD_ENHANCEDBLOCKDATA', d4]]); fm('XDICTR', d4, d3, rec.map(([n], i) => [String(n.id), xs[i]]));
      rec.forEach(([, tag, g], i) => { fm('XREC', xs[i], d4); fm('BREPVAL', tag[0], tag[1], g); });
    };

    /* ---------- Tên layer / kiểu đường được dùng ---------- */
    const usedLt = new Set(['CONTINUOUS']); const layerNames = new Map(doc.layers.map((l) => [l.name.toUpperCase(), l]));
    const noteLt = (lt) => { if (lt && !/^(BYLAYER|BYBLOCK)$/i.test(lt)) usedLt.add(String(lt).toUpperCase()); };
    doc.layers.forEach((l) => noteLt(l.lt || 'CONTINUOUS'));
    const ERA = (opts && (opts.era || opts.ver)) || 32, KD = CAD.Keep.defs(doc, ERA, clean), matH = new Map(KD.mat.map((o) => [U(o.n), H()])), vstH = new Map(KD.vst.map((o) => [U(o.n), H()])), matOf = (e) => (e.mat && matH.get(U(e.mat))) || null; // vật liệu, kiểu hiển thị: tên → handle
    const psH = new Map(), psOf = (n) => { const k = U(n); if (!doc.pst || k === 'NORMAL') return h.ph; let q = psH.get(k); if (!q) psH.set(k, (q = { n: String(n), h: H() })); return q.h; }; // tên kiểu nét in → handle
    const extraLayers = new Set();
    noteLt(doc.curLt); // kiểu đường hiện hành phải có trong bảng LTYPE
    const noteLayer = (n) => { if (!layerNames.has(String(n).toUpperCase())) extraLayers.add(String(n)); };

    /* ---------- Đối tượng ---------- */
    /* Mặt cắt liên kết: cấp sẵn handle cho đối tượng biên để mặt cắt tham chiếu được (XDATA CADIQQ) */
    /* Liên kết gốc của AutoCAD: mỗi vòng biên ghi 97 + 330 (handle đối tượng tạo nên vòng đó), HATCH 71 = 1,
       đối tượng biên có nhóm {ACAD_REACTORS} trỏ về mặt cắt. */
    const lovVp = new Map(); for (const L of doc.layouts) for (const v of L.ents) if (v.type === 'vport' && v.lov && Object.keys(v.lov).length) lovVp.set(v, null);
    /* Khung nhìn cả tờ giấy của mỗi layout phải có handle nhỏ hơn mọi đối tượng của layout: DWG 2000 xếp theo handle, khung đầu tiên là khung cả tờ */
    let sheetVp = null; const sheetOf = (L) => (sheetVp && sheetVp.get(L)) || { layer: '0' };
    const refOf = (o) => { let h = refH.get(o); if (!h) { if (!sheetVp) sheetVp = new Map((doc.layouts || []).map((L) => { const v = { layer: '0' }; preH.set(v, H()); return [L, v]; })); h = H(); preH.set(o, h); refH.set(o, h); } return h; };
    /* Bảng, trường tự động (js/tbl.js) */
    const TW = CAD.Tbl.writer({ w, wi, wa, fm, more, H, clean, era: ERA, dwg: !!(opts && opts.tape), later: (f) => dynObjQ.push(f), app: (n) => { const k = clean(n).trim(); xApps.set(U(k), k); }, style: (s) => stOf(s.slice(2)), names: CAD.Tbl.blocks, block: (n) => brByName.has(U(n)) || NI.skip.has(U(n)),
      hand: (s, bn) => {
        const k = s.slice(0, 2), n = s.slice(2); if (k === 'h:') return n; if (k === 's:') return (tsByU.get(U(n)) || tsByU.get('STANDARD') || { hh: h.styleStd }).hh; if (k === 'l:') return mlR.lt(n); if (k === 't:') return TW.sty(s);
        if (k === 'b:') { const b = brByName.get(U(n)); return b ? b.h : '0'; } if (k === 'a:') { const b = doc.blocks[U(bn)], a = b && b.ents.find((q) => q.type === 'attdef' && U(q.tag) === U(n)); return a ? refOf(a) : '0'; }
        if (k === 'e:') { const t = XH[n]; if (!t) return '0'; if (t[0] === 'e') { const o = xhE.get(t[1]); return o ? refOf(o) : '0'; } return t[0] === 'l' ? layerH.get(U(t[1])) || '0' : (brByName.get(U(t[1])) || { h: '0' }).h; } return '0';
      } });
    const tbsOut = TW.styles(doc.keep && doc.keep.tbs, [doc.model, ...doc.layouts.map((l) => l.ents), ...Object.entries(doc.blocks).filter(([k]) => used.has(k)).map(([, b]) => b.ents || [])].some((L) => L.some((e) => e.tb))), tbUsed = new Set(), tbShare = () => (tbShare.s || (tbShare.s = CAD.Tbl.shared(doc))), lksOut = TW.links(doc.keep && doc.keep.lks);
    /** Ghi một chữ có trường: common(…) kèm từ điển mở rộng trỏ tới FIELD */
    const commonF = (q, type, e, owner, paper, lay, xd) => { const r = q ? TW.text(q, e, owner, xd) : null, hh = common(type, e, owner, paper, lay, r ? r[0] : xd); if (r) r[1](hh); return hh; };
    const preH = new Map(), refH = new Map(), hatchIds = new Map(), hatchNat = new Map(), reactors = new Map();
    // Đường dẫn (LEADER) còn gắn với chú thích: đường dẫn trỏ tới chú thích (340), chú thích phản ứng về đường dẫn
    const ldrAnn = new Map(), ldrBlk = [];
    for (const [blk, list] of [...[doc.model, ...doc.layouts.map((l) => l.ents)].map((l) => [null, l]), ...Object.entries(doc.blocks).filter(([k]) => used.has(k)).map(([, b]) => [b, b.ents || []])]) {
      let byId = null, hit = false; for (const e of list) { if (!e.ldr || e.ldr.ad == null || !CAD.Native.leader(e)) continue; if (!byId) byId = new Map(list.map((x) => [x.id, x])); const t = CAD.Native.leaderAnn(e, list, blk ? null : byId); if (t) { ldrAnn.set(e, t); hit = true; } }
      if (hit && blk) ldrBlk.push(list);
    }
    // MLEADER: handle của kiểu, dạng nét, thuộc tính khối phải biết trước khi ghi đối tượng
    const ltPre = new Map(), mlsPre = new Map(), MLS = (doc.mls || []).slice(); let nMl = 0; const mlTag = new Map();
    { const all = [doc.model, ...doc.layouts.map((l) => l.ents), ...Object.entries(doc.blocks).filter(([k]) => used.has(k)).map(([, b]) => b.ents || [])], bs = new Set(); for (const L of all) for (const e of L) if (e.type === 'mleader') { nMl++; if (e.bk && e.at && e.at.length) bs.add(U(e.bk.n)); } if (nMl && !MLS.some((x) => U(x.n) === 'STANDARD')) MLS.unshift({ n: 'Standard', F: {} });
      for (const n of bs) { const b = doc.blocks[n]; if (b && used.has(n)) mlTag.set(n, (b.ents || []).filter((x) => x.type === 'attdef')); } }
    const mlR = { lt: (n) => { const k = U(n || 'BYBLOCK'); if (!/^(BYLAYER|BYBLOCK)$/.test(k)) noteLt(k); let q = ltPre.get(k); if (!q) ltPre.set(k, (q = H())); return q; }, ts: (n) => (tsByU.get(U(n)) || tsByU.get('STANDARD') || { hh: h.styleStd }).hh, blk: (n) => { const b = brByName.get(U(n)); return b ? b.h : null; },
      style: (n) => { const s = MLS.find((x) => U(x.n) === U(n)) || MLS.find((x) => U(x.n) === 'STANDARD') || MLS[0]; let q = mlsPre.get(s); if (!q) mlsPre.set(s, (q = H())); return q; }, tag: (bn, t, i) => { const A = mlTag.get(U(bn)); if (!A) return null; const a = A.find((x) => U(x.tag) === U(t)); return a ? refOf(a) : null; } };
    // Khe ngắt (DIMBREAK): từ điển mở rộng + BREAKDATA trỏ tới đối tượng gây khe, đối tượng đó phản ứng về BREAKDATA → AutoCAD tự cập nhật khe
    const brkW = new Map(); if (CAD.DimBreak) for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) { let by = null; for (const e of list) { if (e.type !== 'dim' && e.type !== 'mleader') continue; const q = CAD.DimBreak.data(e, doc, list); if (!q || !(q.ids.length + q.m.length)) continue; if (!by) by = new Map(list.map((x) => [x.id, x])); const on = q.ids.map((i) => by.get(i)).filter(Boolean); if (on.length + q.m.length) brkW.set(e, { m: q.m, on }); } }
    // Có đối tượng cần handle định sẵn (biên mặt cắt, nhóm, ràng buộc): cấp cho cả bản vẽ theo thứ tự vẽ — trong DWG thứ tự vẽ là thứ tự handle
    { const ids = new Set(Object.values(XH).filter((t) => t[0] === 'e').map((t) => t[1])); if (ids.size) for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of list) if (ids.has(e.id)) xhE.set(e.id, e); }
    if (xhE.size || (S && S.gr && S.gr.length) || (doc.cons && doc.cons.length) || doc.cp || ldrAnn.size || brkW.size || [doc.model, ...doc.layouts.map((l) => l.ents)].some((l) => l.some((e) => e.type === 'hatch' && e.assoc))) for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of list) refOf(e);
    const linkBlk = Object.entries(doc.blocks).filter(([k, b]) => used.has(k) && b.ents && b.ents.some((e) => e.type === 'hatch' && e.assoc)).map(([, b]) => b.ents); // mặt cắt liên kết trong định nghĩa khối: biên theo khoá bk
    for (const list of linkBlk) for (const e of list) refOf(e);
    const seenSrc = new Map(); // nét của đối tượng biên: lấy một lần cho mọi mặt cắt
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents), ...linkBlk]) {
      let byId = null; const kk = linkBlk.includes(list) ? 'bk' : 'id';
      for (const e of list) {
        if (e.type !== 'hatch' || !e.assoc) continue;
        if (!byId) byId = new Map(list.map((x) => [x[kk], x]));
        const srcEnts = [];
        for (const id of [...(e.assoc.src || []), ...(e.assoc.sel || []), ...(e.assoc.opt || [])]) { const o = byId.get(id); if (!o) continue; srcEnts.push(o); refOf(o); }
        hatchIds.set(e, byId);
        const loopSrc = CAD.Hatch.sourcesOf(e.loops, srcEnts, doc, seenSrc);
        if (loopSrc.some((x) => x.length) && !(e.assoc.seeds || []).some((p) => p.rm)) { // có đảo của khối đã lấp: AutoCAD dò lại sẽ hiện đảo hoặc lấp nhầm đảo khác → chỉ CADIQQ giữ liên kết
          const hh = refOf(e); hatchNat.set(e, loopSrc);
          for (const o of new Set(loopSrc.flat())) { let r = reactors.get(o); if (!r) reactors.set(o, (r = [])); r.push(hh); }
        }
      }
    }
    for (const list of ldrBlk) for (const e of list) refOf(e); for (const [n] of mlTag) for (const e of doc.blocks[n].ents) refOf(e);
    for (const [e, q] of brkW) { q.xd = H(); q.bd = H(); for (const t of q.on) { let r = reactors.get(t); if (!r) reactors.set(t, (r = [])); r.push(q.bd); }
      dynObjQ.push(() => { const eh = refH.get(e); noteCls('BREAKDATA'); fm('XDICT', q.xd, eh, [['ACAD_BREAKDATA', q.bd]]);
        fm('BREAKDATA', q.bd, q.xd, eh, q.on.length + q.m.length, q.on.map((t) => refH.get(t)), q.m.map((b) => [b.k, b.p, b.q])); }); }
    const brkXd = (e) => { const q = brkW.get(e); return q ? q.xd : undefined; };
    for (const [e, t] of ldrAnn) { let r = reactors.get(t); if (!r) reactors.set(t, (r = [])); r.push(refOf(e)); }
    // Nhóm (GROUP): handle định sẵn cho đối tượng trong nhóm, đối tượng có {ACAD_REACTORS} trỏ về nhóm (như AutoCAD)
    const grW = [];
    if (S && S.gr && S.gr.length) {
      const byId = new Map(); for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of list) byId.set(e.id, e);
      for (const g of S.gr) {
        const ents = [...new Set((g.ids || []).map((i) => byId.get(i)).filter(Boolean))]; if (!ents.length) continue;
        const gh = H();
        for (const o of ents) { refOf(o); let r = reactors.get(o); if (!r) reactors.set(o, (r = [])); r.push(gh); }
        grW.push({ g, gh, ents });
      }
    }
    /* Ràng buộc hình học (doc.cons) → mạng ACDBASSOCNETWORK + ACDBASSOC2DCONSTRAINTGROUP của từng không gian, như AutoCAD */
    const consNets = [], consVid = new Map(), kidDeps = new Map(); // kidDeps: tham chiếu khối → phụ thuộc vào đối tượng bên trong nó
    /** Phụ thuộc p (handle dh) trỏ tới đối tượng nằm trong tham chiếu: chờ tới khi ghi INSERT mới biết bản ghi khối nào */
    const noteKid = (p, dh, e = p.e, i = 0) => { // i: tầng của đường dẫn mà e giữ
      if (p.kid == null) return; if (!kidDeps.has(e)) kidDeps.set(e, []); kidDeps.get(e).push([p, dh, i]); if (i) return;
      const ks = p.kid.split('/'); let x = p.e; for (let k = 1; k < ks.length && x; k++) { const b = doc.blocks[U(x.name)]; x = b && kidIn(b.ents, b, ks[k - 1]); const c = x && doc.blocks[U(x.name)]; if (c) c.ents.forEach(refOf); } // khối con có thể được ghi trước: cấp sẵn handle
    };
    const kidIn = (E1, blk, k) => { const i = k[0] === '#' ? +k.slice(1) : -1; return (i < 0 ? E1.find((q) => q.bk === k) : E1.includes(blk.ents[i]) ? blk.ents[i] : E1.length === blk.ents.length ? E1[i] : null) || null; };
    // Kiểu đường đôi (MLINESTYLE) dùng trong bản vẽ: trùng tên khác hình thì thêm số
    const mlSt = []; const mlStyle = (st) => {
      const key = JSON.stringify([st.f, st.c, st.tc, st.a1, st.a2, st.els]), n0 = clean(st.n || 'Standard'); let q = mlSt.find((x) => x.key === key && U(x.n0) === U(n0)); if (q) return q;
      let n = n0, k = 2; while (mlSt.some((x) => U(x.n) === U(n))) n = n0 + '_' + (k++); for (const e of st.els) noteLt(e.lt);
      q = { key, n0, n, st, h: U(n) === 'STANDARD' ? h.mlStd : H() }; mlSt.push(q); return q;
    };
    const linkKids = (e, br, blk) => { const L = kidDeps.get(e); if (!L || !br || !br.user) return; for (const [p, dh, i0] of L) {
      const ks = p.kid.split('/'), hs = (p.hs || []).slice(0, i0); let b = br, def = blk;
      for (let i = i0; i < ks.length; i++) {
        const x = b && b.user && kidIn(b.user.ents, def, ks[i]); if (!x) break; hs.push(refOf(x)); let rs = reactors.get(x); if (!rs) reactors.set(x, (rs = [])); if (!rs.includes(dh)) rs.push(dh);
        if (i === ks.length - 1) { p.kh = hs; p.ke = x; if (x.type === 'pline' && !consVid.has(x)) consVid.set(x, x.pts.map((_, k) => k + 1)); break; }
        def = doc.blocks[U(x.name)]; if (!def) break; if (CAD.Blocks.isDyn(def)) { p.hs = hs; noteKid(p, dh, x, i + 1); break; } b = brByName.get(U(def.name)); // khối động: chờ tới lúc ghi tham chiếu con mới biết khối *U của nó
      }
    } };
    const dimH = () => (doc.dimStyle.dimtxt || 2.5) * (doc.dimStyle.dimscale || 1); const cdims = new Map(); // kích thước ràng buộc của từng không gian (null: mô hình) → [{ c, h, d: phụ thuộc, pl }]
    if (CAD.Cons && ((doc.cons && doc.cons.length) || doc.cp)) {
      const all = CAD.Cons.finder(doc, CAD.Cons.idsOf(doc.cons || [])), CV = (doc.cp && doc.cp.vars) || [], taken = new Set(), word = (s) => (String(s || '').match(/[\p{L}_][\p{L}\p{N}_]*/gu) || []).map((t) => t.toUpperCase());
      for (const L of [...doc.layouts, null]) { // không gian giấy trước: biến còn lại thuộc mạng của mô hình
        const list = new Set(L ? L.ents : doc.model); const cs = (doc.cons || []).filter((c) => c.r.every((q) => list.has(all.get(q[0]))));
        const need = new Set(cs.filter(CAD.Cons.isDim).map((c) => String(c.n).toUpperCase())); for (const n of need) { const v = CV.find((x) => x.n.toUpperCase() === n); if (v) for (const w1 of word(v.x)) need.add(w1); }
        const vs = CV.filter((v) => (L ? need.has(v.n.toUpperCase()) : !taken.has(v) || need.has(v.n.toUpperCase()))); if (!cs.length && !vs.length) continue; if (L) for (const v of vs) taken.add(v);
        const N = CAD.Cons.toNative(cs, all); if (N.nodes.length < 2 && !vs.length) continue; if (N.skip) CAD.DXF.lastWarnings.push('Ràng buộc: ' + N.skip + ' ràng buộc không ghi được dạng gốc');
        const q = { L, N, xd: H(), d: H(), net: H(), grp: H(), dh: N.deps.map(() => H()), noGrp: N.nodes.length < 2, dims: N.dims.map((c) => ({ c, v: H(), d: H(), b: H(), vr: '0', pr: null })) }; consNets.unshift(q);
        if (vs.length) { q.vars = vs.map((x) => ({ q: x, vh: H(), v: x.v })); const at = new Map(q.vars.map((o) => [o.q.n.toUpperCase(), o.vh])); for (const x of q.dims) x.vr = at.get(String(x.c.n).toUpperCase()) || '0'; }
        const cl = []; for (const x of q.dims) { const pl = CAD.Cons.dimPlace(x.c, all, dimH()); if (!pl) continue; x.pr = { h: H(), rx: [x.d], dim: true }; cl.push({ c: x.c, h: x.pr.h, d: x.d, pl }); } if (cl.length) cdims.set(L, cl); if (!netH) { netH = H(); netD = H(); }
        N.deps.forEach((p, i) => { const o = p.e; if (o.type === 'pline') consVid.set(o, o.pts.map((_, k) => k + 1)); refOf(o); let rs = reactors.get(o); if (!rs) reactors.set(o, (rs = [])); rs.push(q.dh[i]); noteKid(p, q.dh[i]); });
      }
    }
    const cdText = (c) => clean(c.n + '=' + (+c.v).toFixed(4)); // chữ ở DIMENSION và ở thân phụ thuộc phải giống hệt nhau: khác thì AutoCAD bỏ cả nhóm
    /** Kích thước ràng buộc ngoài khối: DIMENSION ở layer *ADSK_CONSTRAINTS, không có khối hình (AutoCAD tự vẽ) */
    // giữ JS: phát mã nhóm DXF, cấp handle
    const emitCdims = (L, brh) => {
      for (const { c, h: hh, d, pl } of cdims.get(L) || []) {
        const k = { dr: 4, dd: 3, an: 2 }[c.k] || (c.k === 'da' ? 1 : 0), [a, b, vx] = pl.ps, v = c.k === 'an' ? c.v * Math.PI / 180 : c.v; tagOut(); noteLayer('*ADSK_CONSTRAINTS');
        const mv = c.tp || k < 2 ? 128 : 0, sg = k === 2 ? (() => { const all = CAD.Cons.finder(doc, new Set(c.r.map((r) => r[0]))); return [...c.r.map((r) => CAD.Cons.segOf(all.get(r[0]), r[1])), all]; })() : null; let q = a;
        if (k < 2) { const n = G.perp(pl.u); q = G.add(b, G.mul(n, G.dot(G.sub(pl.l, b), n))); } else if (sg) q = sg[0][1];
        fm('CDIMHEAD', hh, d, brh, L ? ON : OFF, cln('*ADSK_CONSTRAINTS'), q, pl.t, k + mv, cdText(c), v, clean(curDs.n));
        if (k < 2) fm('DIMLIN', a, b, k ? OFF : [G.deg(Math.atan2(pl.u.y, pl.u.x))]);
        else if (sg) fm('DIMANG', 'AcDb2LineAngularDimension', sg[1][0], sg[1][1], sg[0][0], [G.add(pl.m, CAD.Cons.angAt(c, sg[2], vx, pl.m, pl.t))]); /* đường thứ hai trước, đường thứ nhất sau, điểm cung nằm trong góc đang đo: khác đi thì AutoCAD bỏ ràng buộc */
        else fm('DIMRAD', k === 4 ? 'AcDbRadialDimension' : 'AcDbDiametricDimension', b, 0);
      }
    };
    /** Kế hoạch nhóm ràng buộc của một khối: dims = kích thước → { c, v: phụ thuộc giá trị, d: phụ thuộc tham số, b: thân, vr: biến, pr: nút tham số } */
    /** Mã nút, mã phụ thuộc của nhóm ràng buộc trong đồ thị gốc của định nghĩa — khối *U phải dùng lại (AutoCAD tra chéo hai mạng theo mã, sai mã thì báo “Key not found”).
     *  Ghép nút theo cấu trúc: nhãn đầu (loại, đối tượng, điểm) rồi tinh dần theo nhãn các nút nối tới; nút không ghép được nhận mã mới. km: khoá đối tượng → đối tượng của *U */
    // giữ JS: đọc bản ghi gốc theo mã nhóm; phần ghép nút ở dxg.rs
    const nativeIds = (blk, N, km) => {
      const R = blk.xg && blk.xg.recs, r = R && R.find((q) => q[0] === 'ACDBASSOC2DCONSTRAINTGROUP'); if (!r) return null; const g = r[1], cl = new Map(); let p = 0;
      for (let i = 0; i + 3 < g.length; i += 2) if (g[i] === 1 && g[i + 2] === 90) { cl.set(+g[i + 3], String(g[i + 1])); p = i + 4; }
      const dep = (h) => { const q = typeof h === 'string' && h[0] === '#' ? R[+h.slice(1)] : null; if (!q) return null; const a = q[1], o = { id: 0, e: null, seg: null }; let s = '', n = 0; const v = []; for (let k = 0; k + 1 < a.length; k += 2) { if (a[k] === 100) s = a[k + 1]; else if (s === 'AcDbAssocDependency') { if (a[k] === 90) o.id = +a[k + 1]; else if (a[k] === 330 && !n++) o.e = String(a[k + 1]); } else if (s === 'AcDbAssocGeomDependency' && a[k] === 90) v.push(+a[k + 1]); } if (v.length > 2) o.seg = v.slice(2); return o; };
      const ek = new Map(); for (const [k, e] of km) ek.set(e, k); const kind = (c, k, dir) => c + '|' + k + '|' + dir; const A = [], B = [], dir = (x, y) => (+x).toFixed(4) + ',' + (+y).toFixed(4);
      for (const [id, c] of cl) { // nút của bản gốc
        if (+g[p + 1] !== id) return null; const n = +g[p + 3], con = []; for (let k = 0; k < n; k++) con.push(+g[p + 5 + 2 * k]); const st = +g[p + 5 + 2 * n]; p += 6 + 2 * n; const len = CAD.Cons.bodyLen(c, (k) => g[p + 1 + 2 * k]); if (!(len > 0)) return null; const b = g.slice(p, p + 2 * len); p += 2 * len;
        const o = { id, con, st, own: 0, d: null, dims: null }; let lab = c;
        if (c === 'AcConstrainedImplicitPoint') { lab = kind(c, b[5], +b[5] === 4 ? b[7] : ''); o.own = +b[9]; } else if (c.startsWith('AcConstrained')) { o.d = dep(b[1]); if (o.d) { const k = o.d.e && o.d.e[0] === 'E' ? 'h' + o.d.e.slice(1) : ''; const v = blk.xg.vid && blk.xg.vid[k]; lab = kind(c, k, o.d.seg ? (v ? v.indexOf(o.d.seg[0]) + 1 : o.d.seg[0]) : ''); } else if (c === 'AcConstrainedDatumLine') lab = kind(c, '', dir(b[11], b[13])); }
        else { const z = []; for (let k = 0; k < b.length; k += 2) if (b[k] === 340) z.push(dep(b[k + 1])); if (z.length) o.dims = z; if (/^Ac(Horizontal|Vertical)/.test(c)) o.own = +b[7]; } o.lab = lab; A.push(o); }
      N.nodes.forEach((n, i) => { if (!i) return; const o = { id: i, con: n.con, own: 0, n }; let lab = n.cl; const q = n.dep ? N.deps[n.dep - 1] : null; if (n.cl === 'AcConstrainedImplicitPoint') { lab = kind(n.cl, n.g[3], n.g[3] === 4 ? n.g[5] : ''); o.own = n.g[7]; } else if (q) lab = kind(n.cl, ek.get(q.e) || '', q.seg ? q.seg[0] : q.sub ? q.sub[0] : ''); else if (n.cl === 'AcConstrainedDatumLine') lab = kind(n.cl, '', dir(n.g[9], n.g[11])); else if (/^Ac(Horizontal|Vertical)/.test(n.cl)) o.own = n.g[7]; o.lab = lab; B.push(o); });
      const names = new Map(), code = (s) => { let v = names.get(s); if (!v) names.set(s, (v = names.size + 1)); return v; }, to = pairNodes(A, B, code);
      let mx = Math.max(0, ...cl.keys()), dm = Math.max(0, ...A.flatMap((o) => [o.d ? o.d.id : 0, ...(o.dims || []).map((q) => (q ? q.id : 0))])); const ids = [0], sts = [0], dp = [], dim = [], got = new Set(), nd = (v) => { if (!(v > 0) || got.has(v)) v = ++dm; got.add(v); return v; };
      for (const o of B) { const x = to.get(o), n = o.n; ids.push(x ? x.id : ++mx); sts.push(x && isFinite(x.st) ? x.st : n.st); if (n.dep) dp[n.dep - 1] = nd(x && x.d && x.d.id); let z = 0; for (let k = 0; k < n.g.length; k += 2) if (n.g[k] === 340) { const i = +n.g[k + 1].slice(1), q = x && x.dims && x.dims[z++]; (dim[i] || (dim[i] = []))[n.g[k + 1][0] === 'V' ? 0 : 1] = nd(q && q.id); } }
      // mã của nhóm và của các biến trong mạng
      const aid = (a) => { let n = 0; for (let k = a.indexOf('AcDbAssocAction') + 1; k > 0 && k + 1 < a.length && a[k] !== 100; k += 2) if (a[k] === 90 && ++n === 3) return +a[k + 1]; return 0; }, vars = new Map(); for (const [t, a] of R) if (t === 'ACDBASSOCVARIABLE') { const k = a.indexOf('AcDbAssocVariable'); for (let j = k + 1; k > 0 && j + 1 < a.length; j += 2) if (a[j] === 1) { vars.set(String(a[j + 1]).toUpperCase(), aid(a)); break; } }
      return { grp: aid(g), vars, n: ids, st: sts, max: mx, dep: dp, dim, dmax: dm };
    };
    function consPlan(blk, cs, all, vids) { // vids: mã đỉnh polyline của định nghĩa AutoCAD (khối *U phải dùng đúng mã đó, khác đi thì AutoCAD báo “Key not found” khi đổi tham số)
      const N = CAD.Cons.toNative(cs, all); if (N.nodes.length < 2) return null; for (const e of CAD.Cons.allEnts(blk)) refOf(e); if (!netH) { netH = H(); netD = H(); }
      const q = { N, xd: H(), d: H(), net: H(), grp: H(), dh: N.deps.map(() => H()), dims: N.dims.map((c) => ({ c, v: H(), d: H(), b: H(), vr: '0', pr: null })) };
      N.deps.forEach((p, i) => { const o = p.e; if (o.type === 'pline') { const own = vids && vids.get(o); consVid.set(o, own && own.length === o.pts.length ? own : o.pts.map((_, k) => k + 1)); } let rs = reactors.get(o); if (!rs) reactors.set(o, (rs = [])); rs.push(q.dh[i]); if (p.kid != null) { noteKid(p, q.dh[i]); const t = doc.blocks[String(o.name).toUpperCase()]; if (t) t.ents.forEach(refOf); } }); return q;
    }
    /** Nối kích thước của nhóm q với biến và nút tham số. vars: TÊN → handle biến; nodes: TÊN → { h, rx } */
    const linkDims = (q, vars, nodes, first) => { for (const x of q.dims) { const k = String(x.c.n).toUpperCase(), n = nodes.get(k); x.vr = vars.get(k) || '0'; if (n) { x.pr = n; if (first) n.rx.unshift(x.d); else n.rx.push(x.d); } } };
    /** Nút tham số kích thước của định nghĩa: TÊN → { h, rx: các phụ thuộc trỏ tới } (đồ thị mới hoặc đồ thị giữ nguyên) */
    const dimNodes = (blk) => {
      const rp = rawPlan(blk), out = new Map(); if (!rp) { const P = dynPlan(blk); for (const o of (P && P.cvs) || []) if (o.n && o.n.C) out.set(o.q.n.toUpperCase(), o.n); return out; }
      if (!rp.dimN) { rp.dimN = out; rp.X.recs.forEach(([t, g], i) => { if (!/CONSTRAINTPARAMETER$/.test(t)) return; let nm = null, own = null, on = false; for (let k = 0; k < g.length; k += 2) { if (g[k] === 100) on = g[k + 1] === 'AcDbBlockConstraintParameter' || nm != null; else if (g[k] === 330 && on && !own) own = String(g[k + 1]); else if (g[k] === 305) nm = String(g[k + 1]); } if (nm) out.set(nm.trim().toUpperCase(), { h: rp.hs[i], i, dep: own && own[0] === '#' ? +own.slice(1) : -1, rx: own && own[0] === '#' ? [rp.hs[+own.slice(1)]] : [] }); }); } return rp.dimN;
    };
    /** Khối *U của tham chiếu có kích thước riêng: mạng ràng buộc với giá trị mới, như AutoCAD */
    const cgMap = new Map(), cgU = (br) => { let L = cgMap.get(br); if (!L) { const d = br.user.dynOf && doc.blocks[String(br.user.dynOf).toUpperCase()]; cgMap.set(br, (L = ((d && d.cg) || []).map((x) => Object.assign({}, x)))); } return L; }; // khối *U đọc từ tệp: đường phụ ẩn của định nghĩa
    const anonCons = (br, blk, e, km0) => {
      if (km0) for (const x of cgU(br)) { refOf(x); km0.set(x.bk, x); }
      const K = CAD.Cons, all = K.allVars(blk.dyn), vals = K.varValues(all, BK.cvSet(blk.dyn, e)), ents = br.user.ents, km = km0 || K.keyMap(ents); if (!vals) return; const cs = K.settle(K.withValues(blk.cons || [], vals), km, true); if (!cs.some(K.isDim) && !K.drives(blk.dyn.cp)) return; const raw = !!rawPlan(blk) && !!blk.xg, vm = new Map(); if (raw && blk.xg.vid) for (const [k, o] of km) if (blk.xg.vid[k]) vm.set(o, blk.xg.vid[k]); const q = consPlan(br.user, cs, km, vm); if (!q) return; if (raw) q.ids = nativeIds(blk, q.N, km);
      q.vars = all.vars.map((x) => ({ q: vals.get(x.n.toUpperCase()) !== x.v && !x.x.match(/[\p{L}_]/u) ? { n: x.n, x: '' } : x, vh: H(), v: vals.get(x.n.toUpperCase()) })); linkDims(q, new Map(q.vars.map((o) => [o.q.n.toUpperCase(), o.vh])), dimNodes(blk)); br.xdh = q.xd; dynObjQ.push(() => emitCons(q, br.h));
    };
    /** Dữ liệu thể hiện của tham chiếu trỏ tới định nghĩa giữ nguyên đồ thị: chép bản gốc (e.xr) và thay giá trị, hoặc ghi mới */
    const rawId = (g) => { const i = g.indexOf('AcDbEvalExpr'); for (let k = i + 1; k < g.length; k += 2) if (g[k] === 90) return +g[k + 1]; return null; }; // id nút trong đồ thị gốc
    const rawChanged = (blk, e) => { const D = e.dyn; if (!D) return false; if (hasDims(blk) && D.cv && Object.keys(D.cv).length) return true; if (blk.dyn.ag && D.gv && Object.keys(D.gv).length) return true; return BK.visState(blk, e) !== BK.visState(blk, null); };
    // giữ JS: chép, sửa bản ghi gốc của tham chiếu khối động theo mã nhóm; phần tính ở CAD.Blocks, CAD.Cons
    const cvEmitIns = (blk, e, insH, xdh, defBrH) => {
      const pt = new Map(), uv = new Map(), xt = new Map(), D = blk.dyn;
      let sh = { x: 0, y: 0 }, AR = null; if (D.ag) { const R = BK.agRun(blk, e, doc, blk.ents); sh = R.sh || sh; AR = R; for (const p of D.ag.params) { const c = R.pos[p.id]; if (p.t === 'bp' || !c) continue; pt.set(p.id, [p.t, c.p2 ? [c.p1, c.p2] : [c.p1]]); if (p.t === 'flip') { const v = R.vals[p.id] ? 1 : 0, r = blk.xg.recs.find(([t, g]) => t === 'BLOCKFLIPPARAMETER' && rawId(g) === p.id), g = r ? r[1] : []; xt.set(p.id, v); for (let i = g.indexOf('AcDbBlock2PtParameter') + 1; i > 0 && i < g.length; i += 2) if (g[i] === 91) { xt.set(+g[i + 1], v); break; } } } }
      if (D.vis && D.vis.states && D.vis.states.length) { const r = blk.xg.recs.find((q) => q[0] === 'BLOCKVISIBILITYPARAMETER'); if (r) uv.set(rawId(r[1]), BK.visState(blk, e).name); }
      const LT = BK.lookTables(D), lkIds = new Set(); if (LT.length) for (const r of blk.xg.recs) if (r[0] === 'BLOCKLOOKUPPARAMETER') { const id = rawId(r[1]), T = LT.find((q) => q.id === id) || (LT.length === 1 ? LT[0] : null); if (!T) continue; const k = BK.lookupRow(blk, e, T); lkIds.add(id); uv.set(id, k ? k.label : 'Custom'); }
      const visId = D.vis && [...uv.keys()].find((id) => blk.xg.recs.some((q) => q[0] === 'BLOCKVISIBILITYPARAMETER' && rawId(q[1]) === id));
      if (hasDims(blk)) { const K = CAD.Cons, km = K.keyMap(BK.dynEnts(blk, e, doc).concat(K.cgOf(blk, BK.cvSet(blk.dyn, e)))), vals = K.varValues(K.allVars(blk.dyn), BK.cvSet(blk.dyn, e)), cs = K.settle(blk.cons || [], km).filter(K.isDim); for (const q of blk.dyn.cp.vars) { if (q.id == null) continue; if (q.u) { uv.set(q.id, vals.get(q.n.toUpperCase())); continue; } const c = cs.find((x) => String(x.n).toUpperCase() === q.n.toUpperCase()), ps = c && dimPts(c, km); if (ps) pt.set(q.id, [c.k, ps]); } }
      // Lật: tham số và hành động trong tập chọn của hành động lật bị đối xứng (lẻ lần): pháp tuyến đổi dấu, góc của hành động kéo giãn / dời đổi chiều
      const mir = new Set(), av = new Map(), ag = new Map(), sc = new Map(); { const R = blk.xg.recs, at = (g, s, c) => { for (let i = Math.max(0, g.indexOf(s) + 1); i + 1 < g.length && g[i] !== 100; i += 2) if (g[i] === c) return g[i + 1]; return null; };
        for (const [t, g] of R) if (t === 'BLOCKFLIPACTION' && xt.get(+at(g, 'AcDbBlockFlipAction', 92))) for (let i = g.indexOf('AcDbBlockAction') + 1; i + 1 < g.length && g[i] !== 100; i += 2) if (g[i] === 91) { const id = +g[i + 1]; if (mir.has(id)) mir.delete(id); else mir.add(id); }
        for (const [t, g] of R) { const s = t === 'BLOCKSTRETCHACTION' ? 'AcDbBlockStretchAction' : t === 'BLOCKMOVEACTION' ? 'AcDbBlockMoveAction' : null; if (s) { const id = rawId(g), a = +at(g, s, 141) || 0; av.set(id, [t === 'BLOCKMOVEACTION' ? 'move' : 'stretch', mir.has(id) && a ? 2 * Math.PI - a : a]); } else if (t === 'BLOCKSCALEACTION') { const s2 = 'AcDbBlockActionWithBasePt', k = +at(g, s2, 280) === 1 ? 1012 : 1011; sc.set(rawId(g), (AR && AR.bases['k' + rawId(g)]) || { x: (+at(g, s2, k) || 0) - sh.x, y: (+at(g, s2, k + 10) || 0) - sh.y }); } else if (t === 'BLOCKALIGNMENTPARAMETER') { const id = +at(g, 'AcDbBlock2PtParameter', 91); if (id) ag.set(id, mir.has(rawId(g)) ? 1 : 0); } } }
      const have = new Set(); if (e.xr) for (const [t, g] of e.xr.recs) if (t === 'DICTIONARY') for (let i = 0; i < g.length; i += 2) if (g[i] === 3) have.add(+g[i + 1]);
      if (!e.xr || [...av.keys(), ...ag.keys()].some((id) => !have.has(id))) { const rec = []; // (dữ liệu do bản cũ ghi thiếu phần của hành động: ghi mới)
 const Z0 = [[10, 0], [20, 0], [30, 0]];
        for (const [id, [k, ps]] of pt) if (XTAG[k]) rec.push([{ id }, XTAG[k], [...ps.flatMap((p) => [[10, p.x], [20, p.y], [30, 0]]), ...(k === 'pt' ? [] : [[10, 0], [20, 0], [30, mir.has(id) ? 1 : -1]]), ...(k === 'rot' || k === 'pol' ? (() => { const q = D.ag.params.find((q) => q.id === id), p = AR && mir.has(id) ? G.add(ps[0], AR.glb(q, G.sub(q.p2, q.p1))) : q.p2; return [[10, p.x], [20, p.y], [30, 0]]; })() : []), ...(xt.has(id) ? [[70, xt.get(id)]] : [])]]);
        for (const [id, v] of xt) if (!pt.has(id)) rec.push([{ id }, XTAG.flipgrip, [[70, 0], [70, v]]]); for (const [id, v] of ag) rec.push([{ id }, XTAG.algrip, [[70, v]]]); for (const [id, [k, v]] of av) rec.push([{ id }, XTAG[k], [[40, v]]]); for (const [id, p] of sc) rec.push([{ id }, XTAG.scale, [[10, p.x], [20, p.y], [30, 0]]]); for (const [id, v] of uv) rec.push([{ id }, id === visId ? XTAG.vis : lkIds.has(id) ? XTAG.look : XTAG.user, [[10, 0], [20, 0], [30, 0], typeof v === 'number' ? [40, v] : [1, clean(v)]]]); emitRep(rec, insH, xdh, defBrH); return; }
      const xr = { roots: e.xr.roots, recs: e.xr.recs.map(([t, g]) => [t, g.slice()]) };
      for (const [t, g] of xr.recs) { if (t !== 'DICTIONARY') continue; let nm = null; for (let i = 0; i < g.length; i += 2) { if (g[i] === 3) { nm = +g[i + 1]; continue; } const s = String(g[i + 1]); if ((g[i] !== 360 && g[i] !== 350) || s[0] !== '#' || !(pt.has(nm) || uv.has(nm) || xt.has(nm) || av.has(nm) || ag.has(nm))) continue; const X = xr.recs[+s.slice(1)]; if (!X || X[0] !== 'XRECORD') continue; const x = X[1];
        if (xt.has(nm)) { const at = []; for (let j = 0; j < x.length; j += 2) if (x[j] === 70) at.push(j + 1); const k = at[at.length - 1]; if (k) x[k] = xt.get(nm); } // cờ lật của tham số và của grip lật (cờ cuối)
        if (av.has(nm)) { for (let j = 0; j < x.length; j += 2) if (x[j] === 40) x[j + 1] = av.get(nm)[1]; continue; } if (ag.has(nm)) { for (let j = x.length - 2; j >= 0; j -= 2) if (x[j] === 70) { x[j + 1] = ag.get(nm); break; } continue; }
        if (pt.has(nm)) { const ps = pt.get(nm)[1]; let n = 0; for (let j = 0; j + 5 < x.length && n < ps.length; j += 2) if (x[j] === 10 && x[j + 2] === 20) { x[j + 1] = ps[n].x; x[j + 3] = ps[n].y; n++; if (n === ps.length && ps.length === 2 && x[j + 6] === 10 && !+x[j + 7] && !+x[j + 9] && x[j + 10] === 30 && Math.abs(+x[j + 11]) === 1) x[j + 11] = mir.has(nm) ? 1 : -1; } } else if (uv.has(nm)) { const v = uv.get(nm); for (let j = x.length - 2; j >= 0; j -= 2) if (x[j] === 1 || x[j] === 40) { x[j] = typeof v === 'number' ? 40 : 1; x[j + 1] = v; break; } } } }
      rawEmitIns(xr, insH, xdh, defBrH);
    };
    /* Ràng buộc trong định nghĩa khối (blk.cons): mạng treo ở từ điển mở rộng của bản ghi khối, như AutoCAD */
    const blkCons = new Map();
    if (CAD.Cons) for (const br of brs) {
      const blk = br.user; if (br.anon || !blk || !blk.cons || !blk.cons.length || blk.xref || rawPlan(blk)) continue; const all = CAD.Cons.keyMap(CAD.Cons.allEnts(blk)), cs = CAD.Cons.settle(blk.cons, all); if (!cs.length) continue;
      const q = consPlan(blk, cs, all); if (q) blkCons.set(blk, q);
    }
    const emitCons = (q, brh) => {
      netKids.push(q.net);
      fm('XDICT', q.xd, brh, [['ACAD_ASSOCNETWORK', q.d]]); fm('DICT', q.d, q.xd, [['ACAD_ASSOCNETWORK', q.net]]);
      fm('ASNET', q.net, q.d); noteCls('ACDBASSOCNETWORK'); fm('ASACT', q.d, netH, netKids.length, 0);
      const vs = q.vars || [], VI = q.ids && q.ids.vars; let vid = vs.map((o, i) => (VI && VI.get(o.q.n.toUpperCase())) || i + 2); const gid = (VI && q.ids.grp) || 1; if (new Set([gid, ...vid]).size !== vs.length + 1) { let m = Math.max(gid, ...vid); const seen = new Set([gid]); vid = vid.map((v) => { if (seen.has(v)) v = ++m; seen.add(v); return v; }); } /* mã biến phải trùng định nghĩa: lệch thì AutoCAD gán nhầm biến (có khi giải mãi không dứt) */ fm('ASLIST', Math.max(gid, ...vid), (q.noGrp ? 0 : 1) + vs.length, [...(q.noGrp ? [] : [q.grp]), ...vs.map((o) => o.vh)]); const dv = vs.length ? depVars(q, vs) : null; if (!q.noGrp) consGroup(q, q.net, gid); vs.forEach((o, i) => emitVar(o.vh, q.net, vid[i], o.q, o.v, dv));
    };
    const full = (v) => { if (typeof v !== 'number' || Number.isInteger(v)) return v; const s = String(v); return s.includes('e') ? v.toFixed(20) : s; }; // đủ chữ số: cắt còn 10 số lẻ thì AutoCAD bỏ ràng buộc làm trơn, tiếp tuyến với elip khi tính lại
    /** Nhóm ràng buộc thứ k của mạng net và các phụ thuộc vào đối tượng */
    // giữ JS: phát mã nhóm DXF, cấp handle
    const consGroup = (q, net, k0) => {
      const { N } = q; const P = (g) => { for (let i = 0; i < g.length; i += 2) { const c = g[i]; if (g[i + 1] && g[i + 1].id) { wi(c, nid(g[i + 1].id)); continue; } /* số của nút khác */ if (c === 340) { const s = g[i + 1], x = q.dims[+s.slice(1)]; w(340, s[0] === 'V' ? x.v : x.pr ? x.d : '0'); } else if (c >= 60) wi(c, g[i + 1]); else w(c, full(g[i + 1])); } };
      const T = N.nodes.length - 1; fm('ASGROUP', q.grp); noteCls('ACDBASSOC2DCONSTRAINTGROUP'); const dl = (q.dims || []).flatMap((x) => (x.pr ? [x.v, x.d] : [x.v])); const I = q.ids, nid = (i) => (I && i > 0 ? I.n[i] : i); fm('ASACT', net, net, k0, I ? I.dmax : N.deps.length + dl.length);
      const ord = N.nodes.map((_, i) => i).slice(1); if (I) ord.sort((a, b) => I.n[a] - I.n[b]); // mã nút phải tăng dần: không thì AutoCAD treo khi mở tệp
      fm('ASGROUPH', q.dh.length + dl.length, [...[...dl].reverse(), ...q.dh], I ? I.max : T, T, ord.map((i) => [N.nodes[i].cl, nid(i)]));
      for (const i of ord) { const n = N.nodes[i]; fm('ASGNODE', nid(i), n.con.length, n.con.map(nid), I ? I.st[i] : n.st, n.dep != null ? [n.dep ? q.dh[n.dep - 1] : '0'] : OFF); const z = n.g.length - 2; P(I && z > 0 && n.g[z] === 90 && n.g[z + 1] > 0 ? [...n.g.slice(0, z + 1), nid(n.g[z + 1])] : n.g); }
      N.deps.forEach((p, i) => {
        const near = (s) => { for (let k = i + s; k >= 0 && k < N.deps.length; k += s) if (N.deps[k].e === p.e && N.deps[k].kid === p.kid) return q.dh[k]; return '0'; };
        const vq = p.seg && !p.sub ? consVid.get(p.ke || p.e) || [] : null; noteCls('ACDBASSOCGEOMDEPENDENCY');
        fm('ASGDEP', q.dh[i], q.grp, refH.get(p.e), p.kh ? 1 : 0, p.kh ? [[p.kh.length + 1, [refH.get(p.e), ...p.kh]]] : OFF, near(-1), near(1), I ? I.dep[i] : i + 1, p.sub ? 'AcDbAssocSimplePersSubentId' : p.seg ? 'AcDbAssocEdgePersSubentId' : 'AcDbAssocSingleEdgePersSubentId', p.sub ? [[p.sub[0], p.sub[1]]] : OFF, vq ? [[vq[p.seg[0] - 1] || p.seg[0], vq[p.seg[1] - 1] || p.seg[1]]] : OFF);
      });
      let di = N.deps.length; let cx = null;
      for (const x of q.dims || []) { cx = x;
        valueDep(x.v, q.grp, x.vr, x.c.v, I ? I.dim[q.dims.indexOf(x)][0] : ++di, q.dv ? rx0(q.dv, { h: x.v, to: x.vr }) : ['0', '0']);
        if (!x.pr) continue; const L = x.pr.rx, i = L.indexOf(x.d);
        const own = x.pr.dim; noteCls('ACDBASSOCDEPENDENCY'); fm('ASDEP', x.d, q.grp, own ? [0, 1, 1, 1] : [0, 1, 0, 1], x.pr.h, L[i - 1] || '0', L[i + 1] || '0', x.b, I ? I.dim[q.dims.indexOf(cx)][1] : ++di);
        const bt = own ? 'ASSOCDIMDEPENDENCYBODY' : 'BLOCKPARAMDEPENDENCYBODY'; noteCls(bt); fm('ASBODY', bt, x.b, x.d, own ? cdText(x.c) : clean(x.c.n + '=' + G.fmt(x.c.v, 8)), own ? 'AcDbAssocDimDependencyBody' : 'AcDbBlockParameterDependencyBody', own ? 1 : 0);
      }
    };
    /* XCLIP: từ điển mở rộng của INSERT → ACAD_FILTER → SPATIAL → SPATIAL_FILTER. Đỉnh ghi theo toạ độ khối nên ma trận đưa về khối là đơn vị */
    const xdOwn = new Map(); // từ điển mở rộng đã có (khối động) → từ điển ACAD_FILTER
    const xdClip = (xdh) => { const q = xdOwn.get(xdh); if (q) fm('ENTRY', 'ACAD_FILTER', q); };
    // giữ JS: phát mã nhóm DXF, cấp handle
    const emitClip = (e, ih, xdh, own) => {
      const X = CAD.XClip, C = e.clip, P = C.pts; const fd = xdOwn.get(xdh), sf = H(), vx = C.inv ? H() : null, xr = C.inv ? H() : null;
      const dic = (h1, o, k, v, rx) => fm(rx ? 'XDICTR' : 'XDICT', h1, o, [[k, v]]);
      const rect = P.length === 4 && [0, 1].every((s) => { const h = (a, b) => Math.abs(P[a].y - P[b].y) < 1e-12 * (1 + Math.abs(P[a].y)), v = (a, b) => Math.abs(P[a].x - P[b].x) < 1e-12 * (1 + Math.abs(P[a].x)); return s ? h(0, 1) && v(1, 2) && h(2, 3) && v(3, 0) : true; });
      const own2 = rect ? [P[0], P[2]] : P; let pts = own2;
      if (C.inv) { const blk = doc.blocks[String(e.name).toUpperCase()]; let b = G.bboxEmpty(); if (blk) { const z = E.bbox({ type: 'insert', name: e.name, p: blk.base || { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }, doc); if (G.bboxValid(z)) b = z; } pts = X.keyhole(P, b); }
      if (own) dic(xdh, ih, 'ACAD_FILTER', fd, false); dic(fd, xdh, 'SPATIAL', sf, true);
      const [f, k] = C.fb || [null, null]; noteCls('SPATIAL_FILTER'); fm('SPFILTER', sf, vx ? [vx] : OFF, fd, pts.length, pts, C.off ? 0 : 1, f == null ? 0 : 1, f != null ? [f] : OFF, k == null ? 0 : 1, k != null ? [k] : OFF);
      if (vx) { // cắt đảo: đường cắt thật nằm ở XRECORD khứ hồi
        dic(vx, sf, 'ACAD_XREC_ROUNDTRIP', xr, false); fm('XREC', xr, vx);
        for (const [n, L] of [['ACAD_INVERTEDCLIP_ROUNDTRIP', own2], ['ACAD_INVERTEDCLIP_ROUNDTRIP_COMPARE', pts]]) fm('CLIPPTS', n, L);
      }
    };
    const vidOf = (e) => { const q = (curVid && e.bk && curVid[e.bk]) || consVid.get(e); return q && q.length === e.pts.length ? q : null; };
    let curRe = null, curVid = null; let curEntH = null, curHide = null; // đang ghi định nghĩa khối động: đối tượng → handle, đối tượng ẩn ở trạng thái hiển thị mặc định
    /* Khối động: mỗi đối tượng của định nghĩa mang một số (e.et), đối tượng tương ứng ở khối *U mang cùng số (EED AcDbBlockRepETag).
     * Thiếu dấu này thì AutoCAD đổi được giá trị tham số nhưng không đổi hình của tham chiếu */
    let bgAny = false; // có mặt cắt mang màu nền → đăng ký APPID
    let tagE = null, tagW = null; const tagOut = () => { if (tagW) { fm('TAG', 'AcDbBlockRepETag'); wi(1071, tagW[0]); w(1005, tagW[1]); if (tagW[2]) { fm('TAG', 'AcDbBlockArrayActionTag'); arrAny = true; } tagW = null; dynAny = true; } }; // bản sao của hành động mảng phải có dấu riêng: thiếu thì AutoCAD báo giá trị không hợp lệ khi đổi
    let cstAny = false; const cstSet = new Set(); const cstTag = () => { cstAny = true; fm('TAG', 'ACAD_BCONSTRUCTION'); }; // hình dựng: chỉ hiện trong Block Editor của AutoCAD
    const writeTagged = (e, owner, on, lay) => { tagE = on && Number.isInteger(e.et) ? e : null; writeEnt(e, owner, false, lay); if (cstSet.has(e)) cstTag(); tagOut(); tagE = null; };
    const common = (type, e, owner, paper, lay, xdh) => {
      tagOut();
      let hh = preH.get(e), hn; if (hh) { preH.delete(e); hn = parseInt(hh, 16); } else { hn = hs; hh = H(); } imgHH = hh; if (lovVp.has(e)) lovVp.set(e, hh);
      if (curEntH && !curEntH.has(e)) curEntH.set(e, hh); if (tagE === e) { tagW = [e.et, hh, /#\d+$/.test(e.bk || '')]; tagE = null; }
      const rs = curRe && curRe.has(e) ? [...(reactors.get(e) || []), ...curRe.get(e)] : reactors.get(e); // mặt cắt liên kết với đối tượng này
      if (e.xk) xdh = xkPut(e.xk, hh, xdh);
      const ln = lay || e.layer || '0'; noteLayer(ln); const lt = e.lt && e.lt !== 'BYLAYER' ? e.lt : null; if (lt) noteLt(lt);
      const c = e.color, ci = c === 'BYBLOCK' ? 0 : typeof c === 'number' ? c : null, hex = typeof c === 'string' && c[0] === '#', lw = e.lw === -2 || (typeof e.lw === 'number' && e.lw >= 0), tb = e.tr === 'BYBLOCK', tr = !tb && e.tr != null, ls = e.lts > 0 && e.lts !== 1, sb = !!doc.pst && e.pst === 'BYBLOCK', sn = !!doc.pst && !sb && !!e.pst;
      const mt = e.mat ? matOf(e) : null, hd = (curHide && curHide.has(e)) || (hidNow && type !== 'ATTRIB'); // ẩn ở trạng thái hiển thị mặc định của khối động
      cur.op(O.HEAD); cur.num((paper ? 1 : 0) | (hd ? 2 : 0) | (rs ? 4 : 0) | (xdh ? 8 : 0) | (lt ? 16 : 0) | (ci != null ? 32 : 0) | (hex ? 64 : 0) | (lw ? 128 : 0) | (tr ? 256 : 0) | (ls ? 512 : 0) | (tb ? 1024 : 0) | (sb ? 2048 : 0) | (sn ? 4096 : 0) | (mt ? 8192 : 0));
      cur.str(type); cur.num(hn); if (rs) { cur.num(rs.length); for (const r of rs) cur.str(r); } if (xdh) cur.str(xdh);
      cur.str(owner); cur.str(cln(ln)); if (lt) cur.str(LT_NAME(lt)); if (ci != null) cur.num(ci); if (hex) cur.num(hexInt(c)); if (lw) cur.num(e.lw); if (tr) cur.num(e.tr); if (ls) cur.num(e.lts); if (sn) cur.str(psOf(e.pst)); if (mt) cur.str(mt); if (e.xd) xhold(e.xd);
      return hh;
    };
    const colW = (c, cs) => { const n = Math.max(c.n || 0, cs.length, 1); return n * c.w + (n - 1) * (c.g || 0); }; // mã 41: bề rộng cả các cột (như ODA ghi)
    const colAt = (e, dx, r, bw) => ({ x: e.p.x + bw * dx * Math.cos(r), y: e.p.y + bw * dx * Math.sin(r) });
    /** Phần còn lại của MTEXT nhiều cột ở đời trước 2018: thông tin cột (XDATA của cột đầu) rồi các cột sau */
    const colsOld = (cs, N, src, e, owner, paper, lay, r, bw) => {
      const c = N.col, L = cs.slice(1).map((q) => { const o = Object.assign({}, src, { p: colAt(e, q.dx, r, bw), text: CAD.DXF.mtextPlain(q.s), mt: Object.assign({}, src.mt, { s: q.s, h: src.h, w: N.cw, rh: N.rh }) }); delete o.id; delete o.mt.col; delete o.xk; preH.set(o, H()); return o; });
      const S = (t, f) => { w(1000, 'ACAD_MTEXT_' + t + '_BEGIN'); f(); w(1000, 'ACAD_MTEXT_' + t + '_END'); }, I = (...a) => a.forEach((x) => wi(1070, x)), man = c.t === 2 && !c.a && (c.h || []).length;
      w(1001, 'ACAD'); S('COLUMN_INFO', () => { I(75, c.t, 79, c.a ? 1 : 0, 76, Math.max(c.n || 0, cs.length, 1), 78, c.f ? 1 : 0, 48); w(1040, c.w || 0); I(49); w(1040, c.g || 0); if (man) { I(50, c.h.length); for (const h of c.h) w(1040, h); } });
      if (L.length) S('COLUMNS', () => { I(47, L.length + 1); for (const o of L) w(1005, preH.get(o)); }); if (c.H > 0 && !man) S('DEFINED_HEIGHT', () => { I(46); w(1040, c.H); });
      if (curHide && curHide.has(src)) { curHide = new Set(curHide); for (const o of L) curHide.add(o); } for (const o of L) writeEnt(o, owner, paper, lay);
    };
    // giữ JS: phát mã nhóm DXF, cấp handle
    const vportRec = (e, owner, id, c, wd, ht, vc, vh, locked, clipH) => {
      // góc xoay (VIEWTWIST, mã 51): tâm nhìn 12/22 tính trong hệ toạ độ hiển thị (DCS) = WCS quay theo góc xoay
      const tw = e.twist || 0; const dc = tw ? { x: Math.cos(tw) * vc.x - Math.sin(tw) * vc.y, y: Math.sin(tw) * vc.x + Math.cos(tw) * vc.y } : vc;
      common('VIEWPORT', e, owner, true); // 331: layer đóng băng trong khung nhìn
      fm('VIEWPORT', c, wd, ht, id, id, dc, vh, tw, (e.frz || []).map((n) => layerH.get(String(n).toUpperCase())).filter(Boolean), (locked ? 16384 : 0) | (clipH ? 65536 : 0), clipH ? [clipH] : OFF, e.uv0 ? 0 : 1, ...CAD.Keep.ucs9(e.uc ? e.uc.c : [0, 0, 0, 1, 0, 0, 0, 1, 0]), e.uc && ucsH.has(U(e.uc.n)) ? [ucsH.get(U(e.uc.n))] : OFF, e.uc ? e.uc.c[10] || 0 : 0, e.uc ? e.uc.c[9] || 0 : 0, e.vs && vstH.get(U(e.vs)) ? [vstH.get(U(e.vs))] : OFF);
    };
    const writeOverallVp = (lo, owner) => {
      const L = lo.L; const c = { x: L.w / 2, y: L.h / 2 };
      vportRec(sheetOf(L), owner, 1, c, L.w * 1.05, L.h * 1.05, c, L.h * 1.05, false);
    };
    /** Biến ghi đè riêng của kích thước, đường dẫn (XDATA ACAD "DSTYLE") */
    const brH = (n) => { const b = n && brByName.get(U(n)); return b ? b.h : null; };
    const dimXd = (e) => { const L = E.dimOvList(e, brH); if (!L.length) return; cur.op(O.DIMXD); cur.num(L.length); for (const [c, gc, x] of L) { cur.num(c); cur.num(gc); if (gc === 1070) { cur.num(0); cur.num(+x); } else if (typeof x === 'number') { cur.num(1); cur.num(x); } else { cur.num(2); cur.str(String(x)); } } };
    /** Khối *D của kích thước e: nét, cung, mũi tên gửi cả nhóm cho Rust; chữ ghi như TEXT thường */
    const writeDimBlk = (e, g0, owner) => {
      for (const g of E.dimGroups(e, g0)) {
        const pr = { layer: e.layer, color: g.col == null ? e.color : g.col, lt: 'BYLAYER', lw: e.lw, tr: e.tr, pst: e.pst, mat: e.mat }, nh = g.arrows.length;
        if (g.lines.length + g.arcs.length + nh) {
          noteLayer('0'); const c = pr.color, ci = c === 'BYBLOCK' ? 0 : typeof c === 'number' ? c : null, hex = typeof c === 'string' && c[0] === '#', lw = e.lw === -2 || (typeof e.lw === 'number' && e.lw >= 0), tb = e.tr === 'BYBLOCK', tr = !tb && e.tr != null, sb = !!doc.pst && e.pst === 'BYBLOCK', sn = !!doc.pst && !sb && !!e.pst, mt = e.mat ? matOf(e) : null;
          cur.op(O.DIMGEO); cur.num((ci != null ? 32 : 0) | (hex ? 64 : 0) | (lw ? 128 : 0) | (tr ? 256 : 0) | (tb ? 1024 : 0) | (sb ? 2048 : 0) | (sn ? 4096 : 0) | (mt ? 8192 : 0)); cur.num(hs); cur.str(owner); cur.str(cln('0'));
          if (ci != null) cur.num(ci); if (hex) cur.num(hexInt(c)); if (lw) cur.num(e.lw); if (tr) cur.num(e.tr); if (sn) cur.str(psOf(e.pst)); if (mt) cur.str(mt);
          cur.num(g.lines.length); cur.num(g.arcs.length); cur.num(nh); hs += g.lines.length + g.arcs.length;
          for (const l of g.lines) { cur.p2(l[0]); cur.p2(l[1]); }
          for (const a of g.arcs) { cur.p2(a.c); cur.num(a.r); cur.num(a.a1); cur.num(a.a2); }
          for (const a of g.arrows) if (a.pts) { cur.num(0); cur.p2(a.pts[0]); cur.p2(a.pts[1]); cur.p2(a.pts[2]); hs++; } else { cur.num(1); cur.p2(a.c); cur.num(a.r); hs += 7; }
        }
        for (const t of E.dimTexts(g, pr)) writeEnt(t, owner, false, '0');
      }
    };
    const writeEnt = (e, owner, paper, lay) => {
      if (HID && !hidNow && HID.has(e)) { hidNow = true; try { return writeEnt(e, owner, paper, lay); } finally { hidNow = false; } }
      switch (e.type) {
        case 'line': if (e.inf) { const t = e.inf === 'r' ? 'RAY' : 'XLINE'; common(t, e, owner, paper, lay); fm(t, e.o, zOf(e) || 0, CAD.Xline.dir(e)); break; }
          common('LINE', e, owner, paper, lay); cur.op(O.LINE); cur.p3(e.p1, zOf(e)); cur.p3(e.p2, zOf(e, 1)); break;
        case 'circle': common('CIRCLE', e, owner, paper, lay); cur.op(O.CIRCLE); cur.p3(e.c, zOf(e)); cur.num(e.r); break;
        case 'arc': common('ARC', e, owner, paper, lay); cur.op(O.ARC); cur.p3(e.c, zOf(e)); cur.num(e.r); cur.num(e.a1); cur.num(e.a2); break;
        case 'pline':
          { const LD = CAD.Native.leader(e);
          if (LD) { // đọc từ LEADER: ghi lại đường dẫn (mũi tên theo kiểu kích thước + biến ghi đè)
            const t = ldrAnn.get(e) || null; common('LEADER', e, owner, paper, lay);
            fm('LEADER', dsNameOf(LD), LD.arr, LD.path, t ? (t.type === 'insert' ? 2 : t.type === 'fcf' ? 1 : 0) : 3, LD.hk, LD.th || 0, LD.tw || 0, e.pts.length, e.pts.map((q, i) => [q, zAt(e, i, e.pts.length) || 0]), t ? [refOf(t)] : OFF, LD.nz || 1, LD.xd, LD.io, LD.ep);
            dimXd(LD); break;
          } }
          const L3 = lift(e, zOn && e.zv ? e.zv[0] : zOf(e)); if (L3) e = L3.e;
          if (!L3 && zOn && e.zv && e.zv.length === e.pts.length) { // nghiêng theo Z: đa tuyến 3D
            const ph = common('POLYLINE', e, owner, paper, lay); fm('PLINE3D', 8 | (e.closed ? 1 : 0)); const o = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, lts: e.lts, ...CAD.E.trp(e) };
            e.pts.forEach((p, i) => { common('VERTEX', { ...o }, ph, paper, lay); fm('VERT3D', p, e.zv[i] || 0); });
            seqEnd(ph, paper, lay || e.layer || '0'); break;
          }
          const cv = e.crv && !vidOf(e) ? CAD.Curves.frameOf(e) : null;
          if (cv) { // đã làm cong bằng PEDIT Fit / Spline: đa tuyến kiểu cũ như AutoCAD
            const ph = common('POLYLINE', e, owner, paper, lay); const V = CAD.Curves.heavyVerts(e, cv), p0 = cv.pts[0];
            fm('PLINE2D', zOf(e), (e.closed ? 1 : 0) | (cv.k === 'fit' ? 2 : 4) | (e.ltgen ? 128 : 0), p0.sw > 0 || p0.ew > 0 ? [[p0.sw || 0, p0.ew || 0]] : OFF, cv.k === 'spl' ? [cv.t] : OFF);
            const o = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, lts: e.lts, ...CAD.E.trp(e) };
            for (const [p, f] of V) { common('VERTEX', { ...o }, ph, paper, lay); fm('VERT2D', p, zOf(e), p.sw > 0 ? p.sw : 0, p.ew > 0 ? p.ew : 0, p.b ? [p.b] : OFF, f ? [f] : OFF, f & 2 ? [p.tn] : OFF); }
            seqEnd(ph, paper, lay || e.layer || '0');
            break;
          }
          const vx = opts && opts.vidRt && vidOf(e) ? H() : null; // DWG ≤ 2007: mã đỉnh cất ở XRECORD khứ hồi (như AutoCAD)
          const ph = common('LWPOLYLINE', e, owner, paper, lay, vx); if (vx) { const ids = vidOf(e).slice(); dynObjQ.push(() => {
            const xh = H(), out = [];
            const L = [ids.length + 1, ...ids].map((v) => [0, 8, 16, 24].map((s) => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')); for (let i = 0; i < L.length; i += 31) out.push(L.slice(i, i + 31).join('').toUpperCase()); fm('XDICT', vx, ph, [['ACAD_XREC_ROUNDTRIP', xh]]); fm('VERTIDS', xh, vx, out);
          }); }
          { const vid = L3 ? null : vidOf(e), P = e.pts; let wd = false, bg = false; for (const p of P) { if (p.sw > 0 || p.ew > 0) wd = true; if (p.b) bg = true; } // mã đỉnh: cho ràng buộc hình học
          if (L3) ocs3(L3); cur.op(O.LWPOLY); cur.num((e.closed ? 1 : 0) | (e.ltgen ? 2 : 0) | (wd ? 4 : 0) | (bg ? 8 : 0) | (vid ? 16 : 0)); cur.num(L3 ? L3.el : zOf(e) || 0); cur.num(P.length);
          for (let i = 0; i < P.length; i++) { const p = P[i]; cur.p2(p); if (wd) { cur.num(p.sw || 0); cur.num(p.ew || 0); } if (bg) cur.num(p.b || 0); if (vid) cur.num(vid[i]); } }
          break;
        case 'point': common('POINT', e, owner, paper, lay); cur.op(O.POINT); cur.p3(e.p, zOf(e)); break;
        case 'region': { // vùng: hình ACIS (SAB) nằm ở section ACDSDATA theo handle
          if (!CAD.ACIS || !e.loops || !e.loops.length) break;
          const hh = common('REGION', e, owner, paper, lay); if (opts && opts.sat) { satOf(e); break; } fm('REGION');
          acds.push([hh, CAD.ACIS.sabOf(e)]); break;
        }
        case 'mleader': { commonF(e.fld, 'MULTILEADER', e, owner, paper, lay, brkXd(e)); w(100, 'AcDbMLeader'); fm('PAIRS', pairs(CAD.MLeader.toRec(e, mlR))); w(1001, 'ACAD_MLEADERVER'); wi(1070, 2); break; }
        case 'image': {
          if (e.pg != null) { // PDF gắn ngoài
            const k = e.path + '\x01' + e.pg + (e.ul ? '\x01' : ''); let D = pdfD.get(k); if (!D) { D = { h: H(), e, rs: [] }; pdfD.set(k, D); } const q = CAD.Image.toPdf(e); imgHH = null; common('PDFUNDERLAY', e, owner, paper, lay); D.rs.push(preH0()); fm('PDFREF', D.h, q.p, zOf(e), q.sx, q.sy, q.sz, q.rot, q.nz, q.fl, q.ct, q.fd, q.clip); if (e.lo && e.lo.length) { w(1001, CAD.Image.LAYAPP); for (const n of e.lo) w(1000, clean(n)); layAny = true; } if (e.ln && e.ln.length) xd({ t: 'pl', on: e.ln }); break;
          }
          const z3 = zOn && e.z3 ? e.z3 : [zOf(e), 0, 0], k = [e.path, e.px.x, e.px.y, e.ps, e.un, e.ul].join('\x01'); let D = imgD.get(k); if (!D) { D = { h: H(), e, rs: [] }; imgD.set(k, D); } const rh = H(), full = !(e.clip && e.clip.length >= 2);
          const cl = full ? [{ x: -0.5, y: -0.5 }, { x: e.px.x - 0.5, y: e.px.y - 0.5 }] : e.clip, C = cl.length === 2 ? cl : [...cl, cl[0]]; imgHH = null; common('IMAGE', e, owner, paper, lay); D.rs.push([rh, preH0()]); fm('IMAGE', e.p, z3[0], e.u, z3[1], e.v, z3[2], e.px, D.h, e.fl == null ? 7 : e.fl, full ? 0 : e.con ? 1 : 0, e.br == null ? 50 : e.br, e.cn == null ? 50 : e.cn, e.fd || 0, e.inv ? 1 : 0, rh, C.length === 2 ? 1 : 2, C.length, C); break;
        }
        case 'ellipse': {
          if (e.tz) { // nằm trên mặt phẳng nghiêng: ghi lại CIRCLE / ARC / ELLIPSE với pháp tuyến thật
            const Q = CAD.Curves.eTo3(e), dt = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
            if (Q.r) { common(Q.full ? 'CIRCLE' : 'ARC', e, owner, paper, lay); fm('CIRCLE3', { x: dt(Q.C, Q.O.ax), y: dt(Q.C, Q.O.ay) }, dt(Q.C, Q.n), Q.r, Q.n, Q.n.z, Q.full ? OFF : [[G.normAng(Q.a1), G.normAng(Q.a2)]]); break; }
            common('ELLIPSE', e, owner, paper, lay); const t1 = Q.full ? 0 : G.normAng(Q.t1); let t2 = Q.full ? Math.PI * 2 : G.normAng(Q.t2); if (!Q.full && t2 <= t1) t2 += Math.PI * 2; fm('ELLIPSE3', Q.C, Q.C.z, Q.maj, Q.maj.z, Q.n, Q.n.z, Q.ratio, t1, t2); break;
          }
          common('ELLIPSE', e, owner, paper, lay); cur.op(O.ELLIPSE); cur.p3(e.c, zOf(e)); cur.p2(e.maj); cur.num(e.ratio); cur.num(e.t1 || 0); cur.num(e.t2 == null ? Math.PI * 2 : e.t2); break;
        }
        case 'spline': {
          // spline kín tuần hoàn → dạng kẹp hai đầu tương đương (AutoCAD đọc chắc chắn); điểm đi qua & dạng gốc giữ trong XDATA
          const CV = CAD.Curves; const [u0, u1] = CV.sDom(e); const S = e.periodic ? CV.subSpline(e, u0, u1) : e;
          const rat = !!(S.w && S.w.some((x) => Math.abs(x - 1) > 1e-12)); const closed = CV.sClosedGeom(e);
          const n = S.ctrl.length, tilt = zOn && e.zv && e.zv.length === n; // nghiêng theo Z: không còn phẳng
          const F = !tilt && e.kp != null && e.fit && !rat && S.deg === 3 && (e.kp === 0 || (opts && opts.fitKp && !e.closed)) && !(e.closed && !e.t0 && !e.t1) ? (e.closed ? [...e.fit, e.fit[0]] : e.fit) : null; // điểm đi qua, tiếp tuyến: AutoCAD sửa tiếp được. AutoCAD dựng lại hình từ các điểm này (DXF: luôn theo dây cung): chỉ ghi khi hình không đổi
          const t0 = F && (e.t0 || (e.closed ? e.t1 : null)), t1 = F && (e.t1 || (e.closed ? t0 : null)), z3 = zOn && (e.zv || e.zr);
          common('SPLINE', e, owner, paper, lay); cur.op(O.SPLINE); cur.num((tilt ? 1 : 0) | (closed && !e.periodic ? 2 : 0) | (rat ? 4 : 0) | (F ? 8 : 0) | (t0 ? 16 : 0) | (t1 ? 32 : 0) | (z3 ? 64 : 0));
          cur.num(S.deg); cur.num(F ? e.kp : 0); cur.num(S.knots.length); cur.num(n); cur.num(F ? F.length : 0);
          for (const k of S.knots) cur.num(k);
          S.ctrl.forEach((q, i) => { cur.p2(q); if (z3) cur.num(zAt(e, i, n)); }); if (rat) for (const x of S.w) cur.num(x);
          if (F) F.forEach((q, i) => { cur.p2(q); if (z3) cur.num(zAt(e, i, F.length)); }); if (t0) cur.p2(t0); if (t1) cur.p2(t1);
          if ((e.fit && !(F && !e.closed)) || e.periodic) { const g = {}; for (const k of ['type', 'deg', 'knots', 'ctrl', 'w', 'fit', 'closed', 'periodic', 'kp', 't0', 't1']) if (e[k] !== undefined) g[k] = e[k]; xd({ t: 'curve', e: g }); }
          break;
        }
        case 'solid': { common('SOLID', e, owner, paper, lay); const p = e.pts; cur.op(O.SOLID); cur.num(zOf(e)); cur.p2(p[0]); cur.p2(p[1]); cur.p2(p[2]); cur.p2(p[3] || p[2]); break; }
        case 'text': {
          const src = e, L3 = lift(e, zOf(e)), p3 = e.p; if (L3) e = L3.e; if (e.sk) e = E.unsk(Object.assign({}, e)); const N = CAD.Native.mtext(e, doc), ha = e.ha || 0, va = e.va || 0, r = e.rot || 0, bw = E.backward(e) ? -1 : 1; // soi gương: pháp tuyến ngược
          if (N || E.textLines(e).length > 1) {
            const cs = N && N.col && opts && opts.mlFlat ? (!L3 && CAD.MEdit && CAD.MEdit.split(e, doc)) || [] : null; // đời trước 2018: mỗi cột là một MTEXT, nối với nhau bằng XDATA
            if (cs && cs.length) { N.s = cs[0].s; N.w = N.cw = colW(N.col, cs); } if (cs) N.rh = N.col.t === 2 && !N.col.a && (N.col.h || []).length ? 0 : N.col.H || 0; // mã 46 (2007 trở đi) cũng là chiều cao cột
            commonF(e.fld, 'MTEXT', e, owner, paper, lay); if (L3) ocs3(L3, r); cur.op(O.MTEXT); cur.num((N ? 1 : 0) | (bw < 0 ? 2 : 0)); cur.p3(L3 ? p3 : cs && cs.length ? colAt(e, cs[0].dx, r, bw) : e.p, zOf(e)); cur.num(e.h); cur.num((N && N.w) || 0); cur.num((N && N.rh) || 0); cur.num(ha); cur.num(va); cur.num(r);
            cur.num((N && N.dir) || 1); cur.num((N && N.ls) || 1); cur.num((N && N.lsf) || 1); cur.str(stName(e)); cur.str(N ? N.s : String(e.text)); if (!N) break;
            // đọc từ MTEXT: giữ định dạng, bề rộng khung, giãn dòng, nền che, cột
            const att = (va === 3 ? 0 : va === 2 ? 1 : 2) * 3 + Math.min(2, ha) + 1, xd0 = { x: bw * Math.cos(r), y: bw * Math.sin(r) };
            if (N.bg) { wi(90, N.bg.f); if (N.bg.tc != null) { wa(63, '#' + N.bg.tc.toString(16)); wi(421, N.bg.tc); } else wi(63, N.bg.c == null ? 256 : N.bg.c); w(45, N.bg.s || 1.5); if (N.bg.tr) wi(441, N.bg.tr); }
            if (cs) { colsOld(cs, N, src, e, owner, paper, lay, r, bw); break; }
            if (N.col) { const c = N.col; fm('MTCOL', att, xd0, e.p, N.w || 0, c.H || 0, c.t, c.n, c.w, c.g, c.a, c.f, c.h || []); }
            break;
          }
          commonF(e.fld, 'TEXT', e, owner, paper, lay); if (L3) ocs3(L3); wText(0, e, L3 ? L3.el : zOf(e), e.h, stName(e), e.text);
          break;
        }
        case 'attdef': {
          if (isML(e, e.def)) {
            if (!MLSPLIT) {
              commonF(e.fld, 'ATTDEF', e, owner, paper, lay); mlMain(e); fm('MLDEF', clean(e.prompt || ''), clean(e.tag || 'TAG'), (e.hidden ? 1 : 0) | (e.constant ? 2 : 0)); mlEmb(e, e.def, true, e.mw); break;
            }
          }
          commonF(e.fld, 'ATTDEF', e, owner, paper, lay); wText(1, e, 0, e.h || 2.5, stName(e), e.def); cur.str(String(e.prompt || '')); cur.str(String(e.tag || 'TAG')); cur.num((e.hidden ? 1 : 0) | (e.constant ? 2 : 0));
          if (isML(e, e.def)) xd({ t: 'ml', v: String(e.def || '') });
          break;
        }
        case 'insert': {
          let nat = NI.out.get(e); if (!nat && (e.mln || e.ole)) { const q = e.mln ? CAD.Native.mline(e, doc) : null, o = !q && e.ole ? CAD.Native.ole(e, doc) : null; if (q || o) nat = q ? { mln: q } : { ole: o }; } // bản chép trong khối *U
          if (nat && nat.mln) {
            const q = nat.mln, S1 = mlStyle(q.st), nl = q.v[0].e.length; common('MLINE', e, owner, paper, lay); fm('MLINE', S1.n, S1.h, q.sc, q.just, q.oc | 1, q.v.length, nl, q.v[0].p, q.v.map((V) => [V.p, V.d, V.m, V.e.map((L1) => [L1.length, L1])])); break;
          }
          if (nat && nat.ole) {
            const o = nat.ole; common('OLE2FRAME', e, owner, paper, lay); const hx = []; for (let i = 0; i < o.hex.length; i += 254) hx.push(o.hex.slice(i, i + 254)); fm('OLE', o.f, o.a, o.z || 0, o.b, o.z || 0, o.m, paper ? 1 : 0, o.hex.length / 2, hx); if (o.x) { w(1001, 'ACAD'); for (const [c, v] of o.x) (c === 1070 || c === 1071 ? wi : w)(c, v); } break;
          }
          if (NI.skip.has(U(e.name)) && !brByName.has(U(e.name))) { const b = doc.blocks[U(e.name)]; anonQueue.push({ br: addBR(b.name, { base: b.base || { x: 0, y: 0 } }), ents: b.ents }); }
          const B = CAD.Blocks; const blk = doc.blocks[String(e.name).toUpperCase()]; const dyn = B.isDyn(blk);
          let bname = clean(e.name); let dp = null, xdh = null, rawQ = null;
          const rDef = e.xr && blk && blk.dynOf ? doc.blocks[String(blk.dynOf).toUpperCase()] : null; const rBr = rDef && rawPlan(rDef) ? brByName.get(String(rDef.name).toUpperCase()) : null; const rOwn = rawPlan(blk);
          if (rBr) { xdh = H(); const sb = brByName.get(String(e.name).toUpperCase()); if (sb) { sb.btag = rBr.h; if (blk.cpv && !sb.xdh) { const Q = B.cpRef(e, doc); if (Q && Q.u === blk) { const x = { dyn: Object.assign({ cv: Q.cv }, Q.gv ? { gv: Q.gv } : {}, Q.vis != null ? { vis: Q.vis } : {}) }, A = B.dynEnts(Q.def, x, doc).filter((q) => q.type !== 'attdef'), L = Q.ents, km = new Map(); A.forEach((q, i) => { if (q.bk && L[i]) km.set(q.bk, L[i]); }); anonCons(sb, Q.def, x, km); } } } rawQ = (ih) => rawEmitIns(e.xr, ih, xdh, rBr.h); }
          else if (rOwn && dyn && rawChanged(blk, e)) { // định nghĩa giữ nguyên đồ thị, tham chiếu có kích thước riêng
            const oBr = brByName.get(String(blk.name).toUpperCase()); bname = anonName('*U'); const b = addBR(bname, { user: repUser(e, blk), base: blk.base || { x: 0, y: 0 }, btag: oBr.h }); if (hasDims(blk)) anonCons(b, blk, e); xdh = H(); rawQ = (ih) => cvEmitIns(blk, e, ih, xdh, oBr.h);
          }
          else if (rOwn) { /* trỏ thẳng vào định nghĩa giữ nguyên đồ thị */ }
          else if (dyn) {
            dp = dynPlan(blk); const defBr = brByName.get(String(blk.name).toUpperCase());
            if (dp && defBr && dynIsDefault(dp, e)) bname = clean(blk.name); // giá trị mặc định: trỏ thẳng vào định nghĩa (như AutoCAD)
            else { bname = anonName('*U'); addBR(bname, { user: repUser(e, blk), base: blk.base || { x: 0, y: 0 }, btag: dp && defBr ? defBr.h : null }); if (dp && defBr) { xdh = H(); if (hasDims(blk)) anonCons(brByName.get(bname.toUpperCase()), blk, e); } }
          }
          if (e.tb && CAD.Tbl.intact(e, doc)) { // bảng của AutoCAD: bản chép thứ hai có khối *T riêng
            const P = TW.plan(e); if (P) {
              const rt = e.rot || 0; if (tbUsed.has(U(bname)) || (rt && (inBlk || tbShare().has(U(bname))))) { bname = anonName('*T'); anonQueue.push({ br: addBR(bname, { base: blk.base || { x: 0, y: 0 } }), ents: CAD.Tbl.turn(blk.ents, rt) }); } else if (rt) brByName.get(U(bname)).tbRot = rt; tbUsed.add(U(bname)); // AutoCAD để góc xoay của bảng ngay trong khối *T
              const ih = common('ACAD_TABLE', e, owner, paper, lay, P.xh); cur.op(O.INSERT); cur.num(0); cur.str(bname); cur.p3(e.p, zOf(e)); for (const v of [1, 1, 1, 0]) cur.num(v);
              TW.table(e, P, ih, brByName.get(U(bname)).h, e.rot || 0, blk.ents); break;
            }
          }
          if (kidDeps.has(e)) linkKids(e, brByName.get(String(bname).toUpperCase()), blk);
          const ats = B.attribs(e, doc), af = (a) => (e.af && e.af[U(a.tag)]) || null;
          const clp = e.clip && e.clip.pts && e.clip.pts.length >= 3, clOwn = clp && !xdh; if (clp) { if (!xdh) xdh = H(); xdOwn.set(xdh, H()); }
          const ih = common('INSERT', e, owner, paper, lay, xdh); if (clp) dynObjQ.push(() => emitClip(e, ih, xdh, clOwn));
          if (rawQ) dynObjQ.push(() => rawQ(ih)); else if (xdh && !clOwn) { const P = dp, defH = brByName.get(String(blk.name).toUpperCase()).h; dynObjQ.push(() => dynEmitIns(P, e, ih, xdh, defH)); } 
          const L3 = lift(e, zOf(e)), q3 = L3 ? L3.e : e; if (L3) ocs3(L3);
          cur.op(O.INSERT); cur.num(ats.length ? 1 : 0); cur.str(bname); cur.p3(q3.p, L3 ? L3.el : zOf(e)); cur.num(q3.sx == null ? 1 : q3.sx); cur.num(q3.sy == null ? 1 : q3.sy); cur.num(L3 || zOn || (e.clip && e.clip.fb) ? Math.abs(q3.sx) || 1 : 1); cur.num(q3.rot || 0);
          const fitM = B.fitMem(e); if (dyn && !rOwn) xd(Object.assign({ t: 'dyn', name: blk.name, v: e.dyn || {} }, fitM ? { fit: fitM } : {})); else if (fitM) xd({ t: 'fit', fit: fitM });
          if (ats.length) {
            for (const { a, t } of ats) {
              if (isML(a, t.text) && !MLSPLIT) {
                commonF(af(a), 'ATTRIB', t, ih, paper, null); mlMain(t); fm('MLATT', clean(a.tag || 'TAG'), a.hidden ? 1 : 0);
                mlEmb(t, t.text, false, a.mw ? a.mw * t.h / (a.h || 2.5) : 0); continue;
              }
              commonF(af(a), 'ATTRIB', t, ih, paper, null); let u = t, z3 = 0; if (L3) { const T = CAD.Curves.tilt, F = T.into(L3.O, t.p, T.zOn(L3.O, e.p, zOf(e))(t.p)); u = E.unsk(E.place(Object.assign({}, t), F.m)); z3 = F.el; ocs3(L3); }
              wText(2, u, z3, u.h, stName(t.style ? t : a), t.text); cur.str(String(a.tag || 'TAG')); cur.num(a.hidden ? 1 : 0);
              if (isML(a, t.text)) xd({ t: 'ml', v: String(t.text || '') });
            }
            seqEnd(ih, paper, lay || e.layer || '0');
          }
          break;
        }
        case 'hatch': {
          if (e.wipe) { // vùng che → WIPEOUT như AutoCAD: khung vuông 1×1 (U, V = cạnh), đường cắt theo toạ độ điểm ảnh (gốc ở tâm điểm ảnh góc trên trái)
            const l = e.loops && e.loops[0]; if (!l || l.length < 3) break;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of l) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
            const sz = Math.max(x1 - x0, y1 - y0); if (!(sz > 0) || !isFinite(sz)) break;
            common('WIPEOUT', e, owner, paper, lay); // khép kín: lặp đỉnh đầu như AutoCAD
            fm('WIPEOUT', { x: x0, y: y0 }, sz, sz, l.length + 1, [...l, l[0]].map((p) => ({ x: (p.x - x0) / sz - 0.5, y: 0.5 - (p.y - y0) / sz })));
            nWipe++;
            break;
          }
          const HT = CAD.Hatch; const P = HT.isSolid(e) ? null : HT.patOf(e); const solid = !P || !P.f;
          common('HATCH', e, owner, paper, lay); 
          const nat = hatchNat.get(e);
          fm('HATCH', 0, 0, zOf(e) || 0, solid ? 'SOLID' : String(e.pat).toUpperCase(), solid ? 1 : 0, nat ? 1 : 0, e.loops.length);
          const RL = e.isl || e.loops.length <= 400 ? HT.roles(e.loops) : e.loops.map((_, i) => (i ? 0 : 1)); // vai trò của vòng: AutoCAD cần đúng cờ này để tô Outer / Ignore
          let derived = false; // có vòng dò ra (cờ 92 bit 4) → mới có kích thước điểm ảnh 47 (AutoCAD đọc theo đúng điều kiện này)
          cur.op(O.LOOPS); cur.num(e.loops.length);
          e.loops.forEach((l, i) => {
            const src = nat ? nat[i] : []; const srcH = src.map((o) => refH.get(o)).filter(Boolean);
            const ext = HT.isText(l) ? 8 | (l[0].f & 1 ? 1 : HT.effLoops(e).includes(l) ? 16 : 128) : RL[i];
            // vòng dạng đa tuyến; vòng dạng cạnh (đoạn/cung) như AutoCAD ghi khi biên gồm nhiều đối tượng
            const eg = !(!srcH.length || HT.isText(l) || (src.length === 1 && src[0].type === 'pline')); if (srcH.length) derived = true;
            cur.num(ext); cur.num(eg ? 1 : 0); cur.num(srcH.length); cur.num(l.length); for (const x of srcH) cur.str(x);
            for (const p of l) { cur.p2(p); cur.num(p.b || 0); }
          });
          wi(75, e.isl || 0); wi(76, HT.patType(e));
          if (!solid) {
            const s = e.scale || 1, A = e.ang || 0, org = e.org || { x: 0, y: 0 };
            cur.op(O.PATTERN); cur.num(s); cur.num(A); cur.p2(org); cur.num(HT.isDbl(e) ? 1 : 0); cur.num(P.f.length); for (const f of P.f) { cur.num(f.length); for (const x of f) cur.num(x); }
          }
          const sd0 = ((e.assoc && e.assoc.seeds) || []).filter((p) => !p.rm), seeds = sd0.length ? sd0 : [e.loops[0][0]];
          fm('HATCHEND', derived ? ON : OFF, seeds.length, seeds);
          if (e.grad) {
            const g = e.grad; const [c1, c2] = CAD.Hatch.gradColors(g); // một màu: 452 = 1, 462 = độ sáng (tint)
            fm('GRAD', e.ang || 0, g.shift || 0, g.one ? 1 : 0, g.one ? (g.tint == null ? 0.75 : +g.tint) : 0); wa(63, c1); wi(421, hexInt(c1)); w(463, 1); wa(63, c2); wi(421, hexInt(c2));
            w(470, String(g.name || 'LINEAR').toUpperCase());
          }
          const x = {};
          if (P && !HT.isUser(e.pat) && (!HT.PATTERNS[String(e.pat || '').toUpperCase()] || P.user)) Object.assign(x, { pdef: P.f }, HT.cstTo(e));
          if (e.grad) x.grad = e.grad;
          if (e.bgc != null) { w(1001, 'HATCHBACKGROUNDCOLOR'); wi(1071, HT.bgRaw(e.bgc)); w(1000, ''); w(1000, ''); bgAny = true; } // màu nền của mẫu, như AutoCAD ghi
          const byId = hatchIds.get(e);
          if (e.assoc && byId) {
            const hs = (ids) => (ids || []).map((id) => refH.get(byId.get(id))).filter(Boolean);
            x.assoc = { seeds: e.assoc.seeds || [], outerH: (e.assoc.outer || []).map(hs), srcH: hs(e.assoc.src), selH: hs(e.assoc.sel), ...(e.assoc.opt ? { optH: hs(e.assoc.opt) } : {}), ...(e.assoc.gap ? { gap: e.assoc.gap } : {}) };
          }
          if (Object.keys(x).length) xd(Object.assign({ t: 'hx' }, x));
          break;
        }
        case 'dim': {
          const bn = anonName('*D'), br = addBR(bn), st0 = Object.assign({}, CAD.DEFAULT_DIMSTYLE, E.dimSt(doc, e)), g = E.dimGeom(e, st0); anonQueue.push({ br, dim: e, g }); // khối *D luôn nằm ở Z = 0: AutoCAD cộng thêm cao độ của kích thước
          common('DIMENSION', e, owner, paper, lay, brkXd(e)); const kd = DIMK.indexOf(e.dt); cur.op(O.DIM); cur.num(kd); cur.str(bn); cur.num(zOf(e) || 0);
          if (kd >= 0) {
            const rad = kd > 2, pl = rad || e.tp, tp = pl ? g.tm || (rad ? E.dimTextMid(e, st0) : e.tp) : g.texts[0] ? g.texts[0].p : (e.p3 || e.tp || e.c);
            cur.num(pl && (!rad || g.tu) ? 128 : 0); cur.num(E.dimValue(e)); cur.str(e.txt || e.tol ? dimOverride(e, E.dimVars(e, st0)) : ''); cur.str(dsNameOf(e)); cur.num(e.ta || 0); cur.p2(tp);
            if (kd < 2) { cur.p2(g.defPts ? g.defPts[1] : e.p3); cur.p2(e.p1); cur.p2(e.p2); cur.num(e.rot || 0); cur.num(opts && opts.tape ? E.obOut(e) : 0); } // góc đường gióng: AutoCAD không nhận mã 52 trong DXF, chỉ DWG có
            else if (rad) { cur.p2(e.c); cur.num(e.r); cur.p2(e.tp); cur.num(g.tl || 0); }
            else { cur.p2(e.c); cur.num(e.r); cur.num(e.a1); cur.num(e.a2); cur.num((e.q1 ? 1 : 0) | (e.q2 ? 2 : 0)); cur.p2(e.q1 || e.c); cur.p2(e.q2 || e.c); }
          }
          dimXd(e);
          if (e.tol && e.tol.mode && e.tol.mode !== 'none') xd({ t: 'tol', tol: e.tol, txt: e.txt || '' });
          break;
        }
        case 'fcf':
          common('TOLERANCE', e, owner, paper, lay); { const s = e.bw ? -1 : 1; fm('FCF', e.p, zOf(e) || 0, CAD.Tol.toAcadTol(e.rows), s < 0 ? ON : OFF, s * Math.cos(e.rot || 0), s * Math.sin(e.rot || 0)); }
          xd({ t: 'fcf', p: e.p, rot: e.rot || 0, h: e.h, rows: e.rows, ...(e.bw ? { bw: 1 } : null) });
          break;
        case 'vport': {
          // khung nhìn chữ L (khuyết góc khung tên) hoặc đa giác: AutoCAD cắt theo đường bao LWPOLYLINE (mã 340, cờ 65536)
          let clipH = null; const cut = CAD.Layout.vportCut(e), clip = CAD.Layout.vportClip(e);
          if (cut || clip) { const ol = CAD.Layout.vportOutline(e); clipH = common('LWPOLYLINE', e, owner, paper, lay); fm('VPCLIP', ol.length, ol); xd({ t: 'vpclip' }); }
          vportRec(e, owner, ++vpCounter, e.p, e.w, e.h, e.vc, e.h / e.scale, !!e.locked, clipH);
          xd(Object.assign({ t: 'vport', vc: e.vc, scale: e.scale }, cut && !clip ? { cut } : {}, clip ? { clip } : {}, e.twist ? { twist: e.twist } : {}, e.frz && e.frz.length ? { frz: e.frz } : {})); break;
        }
        case 'tblock': {
          const bn = anonName('*U'); const br = addBR(bn); anonQueue.push({ br, ents: E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' })), lay: '0' });
          common('INSERT', e, owner, paper, lay); fm('TBLOCK', bn);
          xd({ t: 'tblock', p: e.p, w: e.w, h: e.h, style: e.style, ml: e.ml, mo: e.mo, f: e.f });
          break;
        }
      }
    };
    let vpCounter = 1;
    const layerH = new Map(doc.layers.map((l) => [String(l.name).toUpperCase(), H()])); // handle layer đặt trước (VIEWPORT 331 trỏ tới)
    const ucsH = new Map(((doc.keep && doc.keep.ucs && doc.keep.ucs.l) || []).map((q) => [U(q.n), H()])); // UCS có tên (VIEWPORT, VIEW, VPORT 345 trỏ tới)
    // Ghi đè thuộc tính layer theo khung nhìn (vport.lov): ghi nhận handle khung nhìn khi ghi (common), bảng LAYER / OBJECTS ghi sau

    /* ---------- ENTITIES ---------- */
    for (const q of consNets) { const br = q.L ? (layouts.find((lo) => lo.L === q.L) || {}).br : brModel; if (br) { br.xdh = q.xd; dynObjQ.push(() => emitCons(q, br.h)); } }
    const entBuf = buf(); cur = entBuf;
    for (const e of doc.model) writeEnt(e, brModel.h, false); emitCdims(null, brModel.h);
    for (const lo of layouts.slice(1)) {
      if (!lo.L) continue; // layout rỗng tự thêm
      cur = lo.L === active ? entBuf : lo.br.buf; vpCounter = 1;
      writeOverallVp(lo, lo.br.h); for (const e of lo.L.ents) writeEnt(e, lo.br.h, true); emitCdims(lo.L, lo.br.h);
    }
    inBlk = true; const hideOf = (blk) => { const st = BK.visState(blk, null); return st && st.hide && st.hide.length ? new Set(blk.ents.filter((x) => x.bk && st.hide.includes(x.bk))) : null; };
    for (const br of brs) if (br.user) {
      cur = br.buf; zOn = zBlk.size > 0 && (zBlk.has(String(br.user.name).toUpperCase()) || zBlk.has(String(br.user.dynOf || '').toUpperCase()));
      const rp = !br.anon ? rawPlan(br.user) : null;
      if (rp) {
        curEntH = new Map(); curHide = hideOf(br.user); curRe = rp.react; curVid = rp.X.vid || null; for (const e of br.user.ents) writeTagged(e, br.h, true); let nt = nextTag(br.user);
        for (const [k, g, t] of rp.X.hid || []) { const c = (br.user.cg || []).find((x) => x.bk === 'h' + k); rawHidden(rp, k, g, br.h, t); if (t === 'LINE') cstTag(); tagW = [c && Number.isInteger(c.et) ? c.et : nt++, rp.hidH.get(k)]; tagOut(); }
        const entH = curEntH; curEntH = null; curHide = null; curRe = null; curVid = null; br.xdh = rp.xdh; br.etag = nt; dynAny = true; dynObjQ.push(() => rawEmitDef(rp, br.h, entH)); continue;
      }
      const dp = !br.anon && (CAD.Blocks.isDyn(br.user) || hasDims(br.user)) ? dynPlan(br.user) : null; const cq = blkCons.get(br.user); if (cq && dp) { dp.cq = cq; if (!dp.net) dp.net = { d: cq.d, n: cq.net }; if (dp.cvs.length) linkDims(cq, new Map(dp.cvs.map((o) => [o.q.n.toUpperCase(), o.vh])), dimNodes(br.user), true); }
      if (cq && !dp) { br.xdh = cq.xd; dynObjQ.push(() => emitCons(cq, br.h)); }
      if (dp) { curEntH = new Map(); curHide = hideOf(br.user); } else if (br.user.hid && br.user.hid.size) curHide = br.user.hid;
      for (const x of br.user.own || []) cstSet.add(x);
      for (const e of br.tbRot ? CAD.Tbl.turn(br.user.ents, br.tbRot) : br.user.ents) writeTagged(e, br.h, dp || (br.anon && br.btag));
      if (br.anon && br.btag && !br.user.own) { const L = cgU(br); if (L.length) { const h0 = curHide; curHide = new Set(L); for (const x of L) { cstSet.add(x); writeTagged(x, br.h, true); } curHide = h0; } }
      if (!br.anon && br.user.cg && br.user.cg.length) { const h0 = curHide; curHide = new Set(br.user.cg); for (const x of br.user.cg) { cstSet.add(x); writeTagged(x, br.h, dp); } curHide = h0; }
      if (!dp) curHide = null;
      { const d = br.anon && br.btag && br.user.dynOf ? doc.blocks[String(br.user.dynOf).toUpperCase()] : null, V = d && d.dyn && d.dyn.vis; // khối *U đọc từ tệp: bù các đối tượng đang ẩn của định nghĩa
        if (V) { const on = new Set(br.user.ents.map((x) => x.et)), ks = new Set(V.states.flatMap((s) => s.hide || [])), L = d.ents.filter((x) => x.bk && ks.has(x.bk) && x.et != null && !on.has(x.et)).map((x) => Object.assign({}, x)); if (br.user.ents.some((x) => x.et != null)) { curHide = new Set(L); for (const x of L) writeTagged(x, br.h, true); curHide = null; } } }
      let ptTag = -1; const tagPt = (hh) => { if (ptTag >= 0) { tagW = [ptTag++, hh]; tagOut(); br.etag = ptTag; } }; // điểm ẩn cũng phải có số: thiếu thì AutoCAD không tính lại được khối *U có tham số kích thước
      if (dp) { const entH = curEntH; curEntH = null; curHide = null; br.xdh = dp.dh; br.etag = Math.max(1, nextTag(br.user)); ptTag = br.etag; dynAny = true; dynObjQ.push(() => { dynEmitDef(dp, br.h, entH); if (dp.net) dynEmitNet(dp); }); }
      if (CAD.Blocks.isDyn(br.user) || hasDims(br.user)) { // định nghĩa khối động của CADIQQ: POINT ẩn mang XDATA, khoá theo thứ tự bản ghi
        const map = []; br.user.ents.forEach((e, q) => { if (e.bk) map.push([e.bk, q, 1]); });
        // XDATA mỗi đối tượng ≤ 16 KB (AutoCAD từ chối cả tệp nếu vượt): định nghĩa lớn → chia nhiều điểm ẩn (dyndefp), bộ đọc ghép lại
        const js = JSON.stringify(Object.assign({ t: 'dyndef', dyn: br.user.dyn, map }, dp ? { nm: nodeMap(dp) } : {})); const CH = 6000;
        if (js.length <= CH) { const hh = common('POINT', { layer: '0' }, br.h, false); fm('HIDPT', br.base); xd(JSON.parse(js)); tagPt(hh); }
        else { const n = Math.ceil(js.length / CH); for (let i = 0; i < n; i++) { const hh = common('POINT', { layer: '0' }, br.h, false); fm('HIDPT', br.base); xd({ t: 'dyndefp', i, n, s: js.slice(i * CH, (i + 1) * CH) }); tagPt(hh); } }
      }
    }
    zOn = false; while (anonQueue.length) { const q = anonQueue.shift(); cur = q.br.buf; if (q.dim) writeDimBlk(q.dim, q.g, q.br.h); else for (const e of q.ents) writeEnt(e, q.br.h, false, q.lay); }

    /* ---------- BLOCKS ---------- */
    inBlk = false; const blkBuf = buf(); cur = blkBuf;
    for (const br of brs) {
      const u = br.user, nm = clean(br.name); fm('BLOCK', br.bh, br.h, br.paper ? ON : OFF, nm, (br.anon ? 1 : 0) | (u && u.ents.some((x) => x.type === 'attdef') ? 2 : 0) | (u && u.xref ? (u.xref.ov ? 12 : 4) : 0), u && u.xref && u.xref.ul ? ON : OFF, br.base, nm, u && u.xref ? clean(u.xref.path) : '');
      cur.append(br.buf);
      fm('ENDBLK', br.eh, br.h, br.paper ? ON : OFF);
    }

    /* ---------- TABLES ---------- */
    const tblBuf = buf(); cur = tblBuf;
    const table = (name, th, n) => fm('TABLE', name, th, n);
    const rec = (type, hh, th, sub, name, flags, xdh) => fm('REC', type, hh, xdh ? [xdh] : OFF, th, sub, name, flags != null ? [flags] : OFF);
    const ext = doc.modelExtents(); const hasExt = G.bboxValid(ext);
    const KU = (doc.keep && doc.keep.ucs) || {}, UL = KU.l || [], UC = KU.c || { n: '', c: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] }; // hệ toạ độ người dùng
    // VPORT
    table('VPORT', h.tVport, 1);
    rec('VPORT', h.vpActive, h.tVport, 'AcDbViewportTableRecord', '*Active', 0);
    const VA = CAD.Keep.vport(doc, ext);
    fm('VPORT', VA.c, VA.h, VA.tw, ...CAD.Keep.ucs9(UC.c), ucsH.has(U(UC.n)) ? [ucsH.get(U(UC.n))] : OFF, UC.c[10], 0);
    fm('ENDTAB');
    const lovOf = new Map(); // TÊN LAYER → [[handle khung nhìn, {color, lt, lw, tr}]]
    for (const [v, vh] of lovVp) {
      if (!vh) continue;
      for (const [ln, o] of Object.entries(v.lov)) {
        const k = String(ln).toUpperCase(); if (!layerH.has(k) || !o || !Object.keys(o).length) continue;
        if (o.lt) noteLt(o.lt); if (!lovOf.has(k)) lovOf.set(k, []); lovOf.get(k).push([vh, o]);
      }
    }
    const lovXd = new Map(); for (const k of lovOf.keys()) lovXd.set(k, H());
    // LTYPE
    const ltH = new Map(); const ltList = ['BYBLOCK', 'BYLAYER', ...[...usedLt].filter((n) => !/^(BYLAYER|BYBLOCK)$/.test(n))];
    table('LTYPE', h.tLtype, ltList.length);
    for (const name of ltList) {
      const lt = CAD.LINETYPES[name] || { desc: '', pat: [] }; const pat = /^(BYLAYER|BYBLOCK|CONTINUOUS)$/.test(name) ? [] : lt.pat;
      const lth = ltPre.get(name) || H(); ltH.set(name, lth); rec('LTYPE', lth, h.tLtype, 'AcDbLinetypeTableRecord', LT_NAME(name), xfl(name));
      fm('LTYPE', name === 'CONTINUOUS' ? 'Solid line' : clean(lt.desc || ''), pat.length, pat.reduce((s, x) => s + Math.abs(x), 0), pat);
    }
    fm('ENDTAB');
    // LAYER
    const allLayers = [...doc.layers, ...[...extraLayers].map((n) => ({ name: n, color: 7, lt: 'CONTINUOUS', lw: -3, on: true, plot: true }))];
    table('LAYER', h.tLayer, allLayers.length);
    for (const l of allLayers) {
      const lh = layerH.get(U(l.name)) || H(); let lx = lovXd.get(U(l.name)); if (l.xk) lx = xkPut(l.xk, lh, lx);
      rec('LAYER', lh, h.tLayer, 'AcDbLayerTableRecord', cln(l.name), (l.frozen ? 1 : 0) | (l.locked ? 4 : 0) | xfl(l.name), lx);
      const hex = typeof l.color === 'string' && l.color[0] === '#'; const aci = Math.abs(l.color) || 7;
      if (hex) { wa(62, l.color, l.on === false ? -1 : 1); wi(420, hexInt(l.color)); } else wi(62, l.on === false ? -aci : aci);
      w(6, LT_NAME(l.lt || 'CONTINUOUS')); wi(290, l.plot === false || U(l.name) === 'DEFPOINTS' ? 0 : 1); /* AutoCAD không mở tệp có DEFPOINTS in được */ if (l.lw == null || l.lw < 0) wi(370, -3); else wlw(370, l.lw); w(390, l.pst ? psOf(l.pst) : h.ph); if (l.mat && matOf(l)) w(347, matOf(l));
      if (l.tr > 0) { w(1001, 'AcCmTransparency'); wtr(1071, l.tr); } if (l.xd) xhold(l.xd);
    }
    fm('ENDTAB');
    // STYLE
    table('STYLE', h.tStyle, tsList.length);
    for (const t of tsList) { rec('STYLE', t.hh, h.tStyle, 'AcDbTextStyleTableRecord', cln(t.n), (t.fl || 0) & 4 | xfl(t.n)); fm('STYLE', +t.h || 0, +t.wf || 1, CAD.E.ob360(+t.ob || 0), t.gen || 0, +t.h || 2.5, clean(t.f || 'arial.ttf'), clean(t.b || '')); if (t.fam && t.fam.n && !CAD.SHX.isShx(t.f)) { w(1001, 'ACAD'); w(1000, clean(t.fam.n)); wi(1071, CAD.Fonts.flagsOf(t.fam)); } } // tên họ phông như AutoCAD ghi
    fm('ENDTAB');
    { const V = (doc.views || []).filter((v) => v.n); table('VIEW', h.tView, V.length); for (const v of V) { rec('VIEW', H(), h.tView, 'AcDbViewTableRecord', cln(v.n), v.ps ? 1 : 0); for (const [c, x] of CAD.Views.codes(v, ucsH)) if (c === 71 || c === 281 || c === 72 || c === 79) wi(c, x); else w(c, x); } } fm('ENDTAB'); // khung nhìn đặt tên
    table('UCS', h.tUcs, UL.length); for (const q of UL) { rec('UCS', ucsH.get(U(q.n)), h.tUcs, 'AcDbUCSTableRecord', cln(q.n), 0); fm('UCS', ...CAD.Keep.ucs9(q.c), q.c[10], q.c[9]); } fm('ENDTAB');
    const dynApps = dynAny ? ['AcDbBlockRepETag', 'AcDbBlockRepBTag', 'AcDbDynamicBlockGUID'] : []; if (arrAny) dynApps.push('AcDbBlockArrayActionTag'); if (cstAny) dynApps.push('ACAD_BCONSTRUCTION'); if (bgAny) dynApps.push('HATCHBACKGROUNDCOLOR'); if (layAny) dynApps.push(CAD.Image.LAYAPP); if (dsList.some((d) => (d === curDs ? ds : d.p || {}).dimbreak != null)) dynApps.push('ACAD_DSTYLE_DIMBREAK'); const dimFx = opts && opts.dimFx; if (dimFx && dsList.some((d) => +(d === curDs ? ds : d.p || {}).dimtfill)) dynApps.push('ACAD_DSTYLE_DIMTEXT_FILL'); if (allLayers.some((l) => l.tr > 0)) dynApps.push('AcCmTransparency'); if (nMl) dynApps.push('ACAD_MLEADERVER');
    if ([...(doc.pageSetups || []), ...doc.layouts.map((L) => L.plot), doc.msPlot && doc.msPlot.plot].some((S) => S && S.tr != null)) dynApps.push('PLOTTRANSPARENCY');
    for (const br of brs) { const b = doc.blocks[U(br.name)]; if (b && b.xd) xvals(b.xd); } for (const n of xApps.values()) dynApps.push(n); // bảng khối ghi sau APPID: đăng ký tên trước
    table('APPID', h.tAppid, 2 + dynApps.length);
    rec('APPID', h.appAcad, h.tAppid, 'AcDbRegAppTableRecord', 'ACAD', 0); rec('APPID', h.appCad, h.tAppid, 'AcDbRegAppTableRecord', 'CADIQQ', 0);
    for (const n of dynApps) rec('APPID', H(), h.tAppid, 'AcDbRegAppTableRecord', n, 0);
    fm('ENDTAB');
    table('DIMSTYLE', h.tDim, dsList.length); fm('DIMTAB', dsList.length, dsList.map((d) => dsH.get(d)));
    for (const d of dsList) {
      fm('RECDIM', dsH.get(d), h.tDim, cln(d.n), xfl(d.n)); const out = [];
      const p = d === curDs ? ds : Object.assign({}, CAD.DEFAULT_DIMSTYLE, d.p);
      const m = new Map([[43, 3.75], [141, 2.5], [146, 0.7], [77, 1], [73, 0], [74, 0], [272, 3]]); for (const [c, v] of d.g || []) m.set(c, v); if (!(d.g && d.g.length)) m.set(78, 8); /* DIMZIN 8: bỏ số 0 cuối như CADIQQ hiện; kiểu đọc từ tệp giữ như tệp */
      for (const [k, c] of [['dimscale', 40], ['dimasz', 41], ['dimexo', 42], ['dimexe', 44], ['dimtxt', 140], ['dimgap', 147], ['dimdec', 271], ['dimadec', 179], ['dimtfac', 146], ['dimtdec', 272], ['dimtad', 77], ['dimatfit', 289], ['dimtix', 174], ['dimtmove', 279], ['dimtofl', 172], ['dimsoxd', 175], ['dimtih', 73], ['dimtoh', 74], ['dimjust', 280], ['dimse1', 75], ['dimse2', 76], ['dimclrd', 176], ['dimclre', 177], ['dimclrt', 178], ['dimlfac', 144], ['dimrnd', 45]]) if (p[k] != null && isFinite(p[k])) m.set(c, p[k]);
      for (const [k, c] of [['dimdle', 46], ['dimsd1', 281], ['dimsd2', 282], ['dimtfill', 69], ['dimtfillclr', 70]]) if (+p[k]) m.set(c, +p[k]); else m.delete(c); // 0 là mặc định gốc của AutoCAD: không ghi
      const post = String(m.get(3) || ''); if ((post.includes('<>') ? post.split('<>')[1] : post) !== (p.dimpost || '')) m.set(3, p.dimpost || '');
      m.set(142, p.dimblk === 'tick' ? p.dimtsz || p.dimasz : 0);
      const aw = E.Arrows.codes(p, d.bk); if (aw.sah != null) { if (aw.sah) m.set(173, 1); else m.delete(173); }
      for (const c of [...m.keys()].sort((a, b) => a - b)) {
        const v = m.get(c); if (v == null || v === '') { if (c === 3 || c === 4) continue; }
        if (c === 3 || c === 4) out.push([c, clean(String(v))]); else if ((c >= 60 && c < 100) || (c >= 170 && c < 180) || (c >= 270 && c < 300) || (c >= 370 && c < 380)) out.push([c, Math.round(+v) || 0]); else if (isFinite(+v)) out.push([c, +v]);
      }
      const tx = d.tsn && tsByU.get(U(d.tsn)); out.push([340, tx ? tx.hh : h.styleStd]);
      for (const c of [341, 342, 343, 344]) { const n = aw.o[c]; const br = n && brByName.get(U(n)); if (br) out.push([c, br.h]); } // khối mũi tên riêng
      fm('PAIRS', out);
      if (p.dimbreak != null) { fm('DIMBRK', +p.dimbreak); } // cỡ khe DIMBREAK
      if (dimFx && +p.dimtfill) { const c = +p.dimtfillclr || 0, b = (n) => (n & 255).toString(16).toUpperCase().padStart(2, '0'); fm('DIMTFX', +p.dimtfill, '1800000001000000' + (c === 0 ? '000000C1' : c === 256 ? '000000C0' : b(c) + '0000C3') + '0'.repeat(24)); } // DWG 2000, 2004 không có chỗ cho DIMTFILL: AutoCAD để ở dữ liệu mở rộng
    }
    fm('ENDTAB');
    table('BLOCK_RECORD', h.tBR, brs.length);
    { const K = doc.keep || {}; if (K.xm) brModel.xk = K.xm; for (const lo of layouts) if (lo.L && lo.L.xk) lo.br.xk = lo.L.xk; }
    for (const br of brs) {
      { const b = doc.blocks[U(br.name)], s = br.xk || (b && b.xk); if (s) br.xdh = xkPut(s, br.h, br.xdh); }
      rec('BLOCK_RECORD', br.h, h.tBR, 'AcDbBlockTableRecord', clean(br.name), undefined, br.xdh); // đơn vị khối: để trống thì AutoCAD chèn khối to 25,4 lần
      fm('BLKREC', br.layoutH, br.layoutH && br.layoutH !== '0' ? 0 : CAD.Units.ofBlock(doc, doc.blocks[String(br.name).toUpperCase()]), br.etag ? [[br.etag, dynGuid(br.name)]] : OFF, br.btag ? [br.btag] : OFF); { const b = doc.blocks[U(br.name)]; if (b && b.xd) xhold(b.xd); }
    }
    fm('ENDTAB');

    /* ---------- OBJECTS ---------- */
    const objBuf = buf(); cur = objBuf;
    const dict = (hh, owner, entries, reactor = true) => fm(reactor && owner !== '0' ? 'DICT' : 'DICT0', hh, owner, entries.map((x) => [x[0], x[1]]));
    const pGr = ((doc.cp && doc.cp.vars) || []).filter((q) => q.grp); if (pGr.length) h.parGr = H(); // nhóm của tham số kích thước (AutoCAD không có chỗ tương ứng): XRECORD riêng
    const pgs = (doc.pageSetups || []).map((S) => ({ S, h: H() })); if (pgs.length) h.pgDict = H();
    const mlsOut = nMl || MLS.length ? MLS : []; if (mlsOut.length) { h.mlsDict = H(); h.varMls = H(); } const dvars = []; if (mlsOut.length) dvars.push(['CMLEADERSTYLE', h.varMls, clean(CAD.MLeader.find(doc).n)]); { const c = doc.keep && doc.keep.ctbs; if (c && tbsOut.some((q) => q.n === c)) dvars.push(['CTABLESTYLE', H(), clean(c)]); } if (doc.hpOrg) dvars.push(['HPORIGIN', H(), `${doc.hpOrg.x.toFixed(6)};${doc.hpOrg.y.toFixed(6)}`]); if (doc.mirrhatch) dvars.push(['MIRRHATCH', H(), '1']); if (pdfD.size && CAD.Image.frameOf(doc) !== 1) dvars.push(['PDFFRAME', H(), String(CAD.Image.frameOf(doc))]); if (pdfD.size) h.pdfDict = H(); if (dvars.length) h.varDict = H(); if (nWipe) h.wipeVars = H(); if (imgD.size) { h.imgDict = H(); h.imgVars = H(); }
    const dwgP = ERA < 18 ? CAD.Keep.props(doc) : null; if (dwgP) h.props = H(); if (KD.mat.length) h.matDict = H(); if (KD.vst.length) h.vstDict = H();
    if (tbsOut.length) h.tbs = H(); const redo = TW.recompose(tbsOut); if (redo.length) h.redo = H(); if (TW.any()) h.flds = H(); if (lksOut.length) h.lks = H();
    const xkRoot = doc.keep && doc.keep.xr ? JSON.parse(doc.keep.xr) : []; if (xkRoot.length) { const M = new Map(); for (const [, q] of xkRoot) xkGive(q, M); dynObjQ.push(() => { for (const [, q] of xkRoot) xkOut(q, h.root, M); }); } // dữ liệu riêng của phần mềm khác cho cả bản vẽ
    dict(h.root, '0', [...(h.lks ? [['ACAD_DATALINK', h.lks]] : []), ...(h.flds ? [['ACAD_FIELDLIST', h.flds]] : []), ['ACAD_GROUP', h.group], ['ACAD_LAYOUT', h.layoutDict], ['ACAD_MLINESTYLE', h.mls], ...(pgs.length ? [['ACAD_PLOTSETTINGS', h.pgDict]] : []), ['ACAD_PLOTSTYLENAME', h.psn], ...(tbsOut.length ? [['ACAD_TABLESTYLE', h.tbs]] : []), ...(mlsOut.length ? [['ACAD_MLEADERSTYLE', h.mlsDict]] : []), ...(dvars.length ? [['AcDbVariableDictionary', h.varDict]] : []), ...(nWipe ? [['ACAD_WIPEOUT_VARS', h.wipeVars]] : []), ...(imgD.size ? [['ACAD_IMAGE_DICT', h.imgDict], ['ACAD_IMAGE_VARS', h.imgVars]] : []), ...(pdfD.size ? [['ACAD_PDFDEFINITIONS', h.pdfDict]] : []), ...(netD ? [['ACAD_ASSOCNETWORK', netD]] : []), ...(pGr.length ? [['CADIQQ_PARGROUPS', h.parGr]] : []), ...(KD.mat.length ? [['ACAD_MATERIAL', h.matDict]] : []), ...(KD.vst.length ? [['ACAD_VISUALSTYLE', h.vstDict]] : []), ...(dwgP ? [['DWGPROPS', h.props]] : []), ...(h.redo ? [['ACDB_RECOMPOSE_DATA', h.redo]] : []), ...xkRoot.map(([n, q]) => [clean(n), q.h])], false);
    if (KD.mat.length) { dict(h.matDict, h.root, KD.mat.map((o) => [clean(o.n), matH.get(U(o.n))])); for (const o of KD.mat) fm('MATREC', matH.get(U(o.n)), h.matDict, o.g); }
    if (KD.vst.length) { dict(h.vstDict, h.root, KD.vst.map((o) => [clean(o.n), vstH.get(U(o.n))])); for (const o of KD.vst) fm('VSTREC', vstH.get(U(o.n)), h.vstDict, o.g); }
    if (h.redo) { fm('XREC', h.redo, h.root); wi(90, 1); for (const q of redo) w(330, q); }
    if (dwgP) { fm('XREC', h.props, h.root); for (const [c, v] of dwgP) w(c, v); }
    if (pGr.length) { fm('XREC', h.parGr, h.root); w(102, 'CADIQQ_PARGROUPS'); for (const q of pGr) { w(1, clean(q.n)); w(2, clean(q.grp)); } }
    const grOut = grW.map((x) => Object.assign(x, { hs: x.ents.filter((o) => !preH.has(o)).map((o) => refH.get(o)) })).filter((x) => x.hs.length); // bỏ đối tượng không được ghi
    let gun = 0; const gNames = new Set();
    for (const x of grOut) { let n = x.g.un ? '*A' + (++gun) : clean(x.g.n || 'GROUP'); while (gNames.has(U(n))) n = x.g.un ? '*A' + (++gun) : n + '_'; gNames.add(U(n)); x.name = n; }
    dict(h.group, h.root, grOut.map((x) => [x.name, x.gh]));
    for (const x of grOut) fm('GROUP', x.gh, h.group, clean(x.g.d || ''), x.g.un ? 1 : 0, x.g.sel === false ? 0 : 1, x.hs);
    dict(h.layoutDict, h.root, layouts.map((lo) => [clean(lo.name), lo.h]));
    const wPlot = (S, model) => { w(100, 'AcDbPlotSettings'); fm('PAIRS', pairs(PGS.codes(S, model))); };
    const wPlotX = (S) => { if (S.tr != null) { fm('PLOTTR', S.tr); } };
    if (pgs.length) { // thiết lập trang có tên
      dict(h.pgDict, h.root, pgs.map((q) => [clean(q.S.n), q.h]));
      for (const q of pgs) { fm('PLOTSET', q.h, h.pgDict); wPlot(q.S); wPlotX(q.S); }
    }
    const mlOut = mlSt.slice(); if (!mlOut.some((q) => q.h === h.mlStd)) mlOut.unshift({ n: 'Standard', h: h.mlStd, st: { f: 0, c: 256, els: [{ o: 0.5, c: 256, lt: 'BYLAYER' }, { o: -0.5, c: 256, lt: 'BYLAYER' }] } });
    dict(h.mls, h.root, mlOut.map((q) => [q.n, q.h]));
    { const L = [['Normal', h.ph], ...[...psH.values()].map((q) => [cln(q.n), q.h])].sort((a, b) => (a[0] < b[0] ? -1 : 1)); fm('PSNAME', h.psn, h.root, L, h.ph, L.map((q) => [q[1], h.psn])); } // kiểu nét in theo tên
    for (const { n, h: mh, st } of mlOut) {
      fm('MLSTYLE', mh, h.mls, n, st.f || 0, clean(st.ds || ''));
      const c62 = (c, tc) => { if (tc != null) wa(62, '#' + tc.toString(16)); else wi(62, c == null ? 256 : c); }; c62(st.c, st.tc); if (st.tc != null) wi(420, st.tc); w(51, st.a1 == null ? 90 : st.a1); w(52, st.a2 == null ? 90 : st.a2); wi(71, st.els.length);
      for (const e of st.els) { w(49, e.o); c62(e.c, e.tc); if (e.tc != null) wi(420, e.tc); w(6, /^(BYLAYER|BYBLOCK)$/i.test(e.lt) ? String(e.lt).toUpperCase() : LT_NAME(e.lt)); }
    }
    if (mlsOut.length) { // kiểu đường dẫn nhiều nhánh
      const L = mlsOut.map((s) => [clean(s.n), mlR.style(s.n), s]); dict(h.mlsDict, h.root, L); for (const [, mh, s] of L) { fm('MLEADST', mh, h.mlsDict, pairs(CAD.MLeader.styleRec(s, mlR))); }
    }
    if (imgD.size) { // ảnh gắn ngoài: từ điển tệp ảnh, IMAGEDEF, IMAGEDEF_REACTOR, RASTERVARIABLES (khung ảnh)
      const nm = new Set(), L = [...imgD.values()]; for (const D of L) { const b = clean(CAD.Image.nameOf(D.e.path).replace(/\.\w+$/, '') || 'image'); let n = b; for (let i = 1; nm.has(U(n)); i++) n = b + '_' + i; nm.add(U(n)); D.n = n; }
      dict(h.imgDict, h.root, L.map((D) => [D.n, D.h]));
      for (const D of L) {
        const e = D.e, ps = e.ps || [25.4 / 96, 25.4 / 96]; 
        fm('IMAGEDEF', D.h, h.imgDict, D.rs.map((x) => x[0]), h.imgDict, clean(e.path), e.px, ps[0], ps[1], e.ul ? 0 : 1, e.un || 0, D.rs.map(([r, o]) => [r, o, o]));
      }
      fm('RASTVAR', h.imgVars, h.root, CAD.Image.frameOf(doc));
    }
    if (pdfD.size) {
      const nm = new Set(), L = [...pdfD.values()]; for (const D of L) { const b = clean(`${CAD.Image.nameOf(D.e.path).replace(/\.\w+$/, '') || 'pdf'} - ${D.e.pg}`); let n = b; for (let i = 1; nm.has(U(n)); i++) n = b + '_' + i; nm.add(U(n)); D.n = n; }
      dict(h.pdfDict, h.root, L.map((D) => [D.n, D.h])); for (const D of L) fm('PDFDEF', D.h, h.pdfDict, D.rs, h.pdfDict, clean(D.e.path), clean(String(D.e.pg)), D.e.ul ? ['NOLOAD'] : []);
    }
    if (dvars.length) { dict(h.varDict, h.root, dvars.map((x) => [x[0], x[1]])); for (const [, vh, v] of dvars) fm('DICTVAR', vh, h.varDict, v); } // biến lưu theo bản vẽ: kiểu đường dẫn hiện hành, gốc mẫu tô
    if (nWipe) { const f = doc.wipeFrame == null ? 1 : doc.wipeFrame; fm('WIPEVAR', h.wipeVars, h.root, f); }
    // ghi đè layer theo khung nhìn: như AutoCAD (từ điển mở rộng của layer, mỗi loại một XRECORD: 335 khung nhìn + giá trị)
    for (const [k, list] of lovOf) {
      const xdh = lovXd.get(k), lh = layerH.get(k);
      const kinds = [['ADSK_XREC_LAYER_ALPHA_OVR', 'tr'], ['ADSK_XREC_LAYER_COLOR_OVR', 'color'], ['ADSK_XREC_LAYER_LINETYPE_OVR', 'lt'], ['ADSK_XREC_LAYER_LINEWT_OVR', 'lw']]
        .filter(([, f]) => list.some(([, o]) => o[f] != null && (f !== 'lt' || ltH.has(String(o.lt).toUpperCase())))).map(([n, f]) => [n, f, H()]);
      fm('XDICT', xdh, lh, kinds.map(([n, , xh]) => [n, xh]));
      for (const [, f, xh] of kinds) {
        fm('XREC', xh, xdh);
        for (const [vh, o] of list) {
          const v = o[f]; if (v == null) continue;
          if (f === 'color') { const hex = typeof v === 'string' && v[0] === '#'; w(335, vh); wi(420, hex ? ((0xc2000000 | hexInt(v)) | 0) : ((0xc3000000 | (Math.abs(v) & 0xff)) | 0)); }
          else if (f === 'lt') { const th = ltH.get(String(v).toUpperCase()); if (th) { w(335, vh); w(343, th); } }
          else if (f === 'lw') { w(335, vh); wi(91, Math.round(v * 100)); }
          else { w(335, vh); wtr(440, v); }
        }
      }
    }
    if (tbsOut.length) { dict(h.tbs, h.root, tbsOut.map((q) => [clean(q.n), TW.stH.get(U(q.n))])); TW.writeStyles(tbsOut, h.tbs); } if (h.flds) TW.list(h.flds, h.root); if (h.lks) { fm('XDICTR', h.lks, h.root, lksOut.map((q) => [clean(q.n), TW.lkH.get(U(q.n))])); TW.writeLinks(lksOut, h.lks); }
    for (const f of dynObjQ) f(); if (netH) rawEmitNet(); // khối động: đồ thị của định nghĩa, dữ liệu theo tham chiếu
    layouts.forEach((lo, i) => {
      const L = lo.L; const W = L ? L.w : 420, Hh = L ? L.h : 297;
      const media = L && L.paper && L.paper !== 'CUSTOM' ? `ISO_full_bleed_${L.paper}_(${W.toFixed(2)}_x_${Hh.toFixed(2)}_MM)` : '';
      fm('LAYOUT', lo.h, h.layoutDict);
      const PQ = L ? L.plot : doc.msPlot && doc.msPlot.plot, SQ = PQ ? PGS.of(doc, L || null) : null; if (SQ) wPlot(SQ, !L); else {
      const PO = L || doc.msPlot || {}, pf = PO.pf == null ? 160 : PO.pf & 226; fm('PLOTDEF', media, W, Hh, 528 | pf, L ? 1 : 0, clean(PO.ctb || '')); }

      const sh = L ? CAD.Layout.sheet(L) : { minx: 0, miny: 0, maxx: W, maxy: Hh }, lm = SQ && L ? (SQ.t === 4 && SQ.win ? SQ.win : SQ.t === 2 && SQ.lim ? SQ.lim : [sh.minx, sh.miny, sh.maxx, sh.maxy]) : [0, 0, W, Hh];

      const eb = SQ && L ? PGS.area(doc, L, Object.assign({}, SQ, { t: 1 })) : null; const b = eb && G.bboxValid(eb) ? eb : L ? { minx: 0, miny: 0, maxx: W, maxy: Hh } : hasExt ? ext : { minx: 0, miny: 0, maxx: 100, maxy: 100 };
      fm('LAYOUTV', clean(lo.name), i, lm[0], lm[1], lm[2], lm[3], { x: b.minx, y: b.miny }, { x: b.maxx, y: b.maxy }, lo.br.h); if (SQ) wPlotX(SQ);
    });

    /* ---------- HEADER ---------- */
    // ACDSDATA: lược đồ cố định (như AutoCAD ghi) + mỗi vùng một bản ghi ASM_Data
    const acdsBuf = buf();
    if (acds.length) {
      cur = acdsBuf; w(0, 'SECTION'); w(2, 'ACDSDATA');
      for (const it of ACDS_SCHEMA.split(';')) { const k = it.indexOf('|'); const c = +it.slice(0, k), v = it.slice(k + 1); if (c >= 70 && c !== 101) wi(c, +v); else w(c, v); }
      for (const [h, sab] of acds) {
        fm('ACDSREC', h, sab.length);
        let hx = ''; for (let k = 0; k < sab.length; k++) { hx += HEX2[sab[k]]; if (hx.length >= 254) { w(310, hx); hx = ''; } } if (hx) w(310, hx);
      }
      w(0, 'ENDSEC');
    }
    const hdr = buf(); cur = hdr; cur.op(O.PALETTE); cur.num(256); for (let i = 0; i < 256; i++) cur.num(hexInt(CAD.ACI[i] || '#0')); // bảng màu để tìm số màu gần nhất
    const cHex = typeof doc.curColor === 'string' && doc.curColor[0] === '#', cNum = doc.curColor === 'BYBLOCK' ? 0 : cHex ? CAD.Keep.aciNear(doc.curColor) : Number.isInteger(doc.curColor) ? doc.curColor : 256; // màu hiện hành
    const PL = active, cpt = !doc.pst || !doc.pst.cur ? 0 : doc.pst.cur === 'BYBLOCK' ? 1 : 3; // kiểu nét in hiện hành
    { const hd = doc.dimOv ? E.dimNow(doc) : ds, hv = doc.dimOv || {}, aw = E.Arrows.codes(hd, curDs && curDs.bk), nb = (c) => { const n = aw.o[c]; return n && brByName.get(U(n)) ? cln(n) : ''; }, z = curDs && curDs.g && curDs.g.length ? curDs.g.find((x) => x[0] === 78) || [78, 0] : [78, 8];
      const dv = [['dimtad', 1], ['dimtofl', 1], ['dimtix', 0], ['dimsoxd', 0], ['dimatfit', 3], ['dimtmove', 0], ['dimtih', 0], ['dimtoh', 0], ['dimjust', 0], ['dimse1', 0], ['dimse2', 0], ['dimclrd', 0], ['dimclre', 0], ['dimclrt', 0]].map(([k, v]) => ['$' + k.toUpperCase(), hd[k] != null ? +hd[k] : v]);
      for (const k of ['dimsd1', 'dimsd2', 'dimtfill', 'dimtfillclr']) if (+hd[k] || hv[k] != null) dv.push(['$' + k.toUpperCase(), +hd[k] || 0]);
      const KH = CAD.Keep.head(doc, clean, !(opts && opts.tape)); for (const k of ['dimadec', 'dimtdec', 'dimtfac', 'dimdle', 'dimpost']) if (hv[k] != null) KH[3].push([9, '$' + k.toUpperCase()], k === 'dimpost' ? [1, clean(hv[k] ? '<>' + hv[k] : '')] : [E.DIMVARS[k][1] ? 70 : 40, +hv[k]]); // thiết lập giữ nguyên; biến kích thước hiện hành khác kiểu
      fm('HEADER', KH[6], hasExt ? { x: ext.minx, y: ext.miny } : { x: 0, y: 0 }, hasExt ? { x: ext.maxx, y: ext.maxy } : { x: 100, y: 100 }, KH[0], PL ? PL.w : 420, PL ? PL.h : 297, doc.ltscale, KH[1], doc.attMode === 'OFF' ? 0 : doc.attMode === 'ON' ? 2 : 1, doc.fillmode === 0 ? 0 : 1, doc.splframe ? 1 : 0, doc.mirrtext ? 1 : 0, CAD.XClip.frameOf(doc),
        doc.textH, cln(curTs.n), cln(doc.curLayer), ltH.has(U(doc.curLt)) ? LT_NAME(U(doc.curLt)) : 'ByLayer', cNum, cHex && opts && opts.tape ? [hexInt(doc.curColor)] : OFF, KH[2], cln(curDs.n), hd.dimscale, hd.dimasz, hd.dimtxt, hd.dimexo, hd.dimexe, hd.dimgap, hd.dimblk === 'tick' ? hd.dimtsz || hd.dimasz : 0, nb(342), aw.sah ? 1 : 0, nb(343), nb(344), dv, +hd.dimlfac || 1, +hd.dimrnd || 0, hd.dimdec, +z[1] || 0, KH[3], CAD.Units.of(doc), KH[4], doc.isPaper() ? 0 : 1, cpt ? [cpt] : OFF, cpt === 3 ? [psOf(doc.pst.cur)] : OFF, doc.pst ? [0] : OFF, KH[5], H()); }

    const cls = buf(); cur = cls;
    w(0, 'SECTION'); w(2, 'CLASSES');
    const DBX = 'ObjectDBX Classes', nImg = [...imgD.values()].reduce((a, D) => a + D.rs.length, 0), WP = 'WipeOut|AutoCAD Express Tool|expresstools@autodesk.com';
    const CL = [['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault', DBX, 0, 1, 0], ['ACDBPLACEHOLDER', 'AcDbPlaceHolder', DBX, 0, 1 + psH.size, 0], ['LAYOUT', 'AcDbLayout', DBX, 0, layouts.length, 0]]; // tên, lớp C++, ứng dụng, cờ, số bản ghi, là đối tượng vẽ
    if (pgs.length) CL.push(['PLOTSETTINGS', 'AcDbPlotSettings', DBX, 0, pgs.length, 0]);
    for (const [n, cnt] of dynCls) CL.push([n, CPP[n].replace('LookUp', 'Lookup'), DBX, clsFlag(n), cnt, 0]);
    if (imgD.size) CL.push(['IMAGEDEF', 'AcDbRasterImageDef', 'ISM', 0, imgD.size, 0], ['IMAGEDEF_REACTOR', 'AcDbRasterImageDefReactor', 'ISM', 1, nImg, 0], ['RASTERVARIABLES', 'AcDbRasterVariables', 'ISM', 0, 1, 0], ['IMAGE', 'AcDbRasterImage', 'ISM', 2175, nImg, 1]);
    if (pdfD.size) CL.push(['PDFDEFINITION', 'AcDbPdfDefinition', DBX, 1153, pdfD.size, 0], ['PDFUNDERLAY', 'AcDbPdfReference', DBX, 4095, [...pdfD.values()].reduce((a, D) => a + D.rs.length, 0), 1]);
    if (dvars.length) CL.push(['DICTIONARYVAR', 'AcDbDictionaryVar', DBX, 0, dvars.length, 0]);
    CL.push(...TW.classes()); if (nMl) CL.push(['MULTILEADER', 'AcDbMLeader', 'ACDB_MLEADER_CLASS', 1025, nMl, 1]); if (mlsOut.length) CL.push(['MLEADERSTYLE', 'AcDbMLeaderStyle', 'ACDB_MLEADERSTYLE_CLASS', 4095, mlsOut.length, 0]);
    if (KD.mat.length) CL.push(['MATERIAL', 'AcDbMaterial', DBX, 1153, KD.mat.length, 0]); if (KD.vst.length) CL.push(['VISUALSTYLE', 'AcDbVisualStyle', DBX, 4095, KD.vst.length, 0]);
    if (nWipe) CL.push(['WIPEOUT', 'AcDbWipeout', WP, 127, nWipe, 1], ['WIPEOUTVARIABLES', 'AcDbWipeoutVariables', WP, 0, 1, 0]);
    for (const c of CL) fm('CLASS', ...c);
    w(0, 'ENDSEC');

    const out = buf(); cur = out; out.append(hdr); out.append(cls);
    for (const [n, B] of [['TABLES', tblBuf], ['BLOCKS', blkBuf], ['ENTITIES', entBuf], ['OBJECTS', objBuf]]) { w(0, 'SECTION'); w(2, n); out.append(B); w(0, 'ENDSEC'); }
    out.append(acdsBuf); w(0, 'EOF');
    const t = { K: out.k, V: out.v, n: out.n, strs: STRS.s, acds }; if (opts && opts.tape) return t;
    const txt = CAD.DWGRS && CAD.DWGRS.dxfText ? CAD.DWGRS.dxfText(t.K, t.V, t.n, t.strs, (opts && opts.ver) || 32) : null;
    if (txt == null) throw new Error('Bộ ghi DXF (WebAssembly) chưa sẵn sàng' + (CAD.DWGRS && CAD.DWGRS.failed ? ': ' + CAD.DWGRS.failed : ''));
    return txt;
  }

  CAD.DXF = CAD.DXF || {};
  CAD.DXF.save2018 = save2018; CAD.DXF.parts.pairNodes = pairNodes; CAD.DXF.dynModel = dynModel;
})(globalThis.CAD = globalThis.CAD || {});
