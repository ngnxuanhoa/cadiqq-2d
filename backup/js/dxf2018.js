/* CADIQQ - Ghi DXF R2018 (AC1032): handle, bảng ký hiệu, BLOCK_RECORD, LAYOUT, LWPOLYLINE, HATCH, TOLERANCE,
   bề dày nét (370), màu thật (420), nhiều layout, văn bản UTF-8 */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, PGS = CAD.PageSetup;
  /** Số thực DXF: 10 chữ số thập phân, bỏ số 0 thừa, luôn có phần thập phân (nhánh nhanh cho số nguyên; kết quả như toFixed(10) + cắt 0) */
  const num = (v) => {
    if (!isFinite(v)) return '0.0';
    if (Number.isInteger(v) && Math.abs(v) < 1e21) return v === 0 ? '0.0' : v + '.0';
    if (Math.abs(v) < 1e-12) return '0.0';
    if (Math.abs(v) >= 1e21) return String(v); // toFixed ra dạng mũ: giữ nguyên (cắt số 0 cuối sẽ biến 1e+30 thành 1e+3)
    const s = v.toFixed(10); let e = s.length; while (s.charCodeAt(e - 1) === 48) e--;
    return s.charCodeAt(e - 1) === 46 ? s.slice(0, e) + '0' : (e === s.length ? s : s.slice(0, e));
  };
  const LW_ENUM = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  const lwCode = (mm) => { const v = Math.round(mm * 100); return LW_ENUM.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b), 0); };
  const hexInt = (c) => parseInt(c.slice(1), 16);
  const nearestAci = (hex) => {
    const n = hexInt(hex), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; let best = 7, bd = Infinity;
    for (let i = 1; i < 256; i++) { const m = hexInt(CAD.ACI[i]); const d = (r - (m >> 16 & 255)) ** 2 + (g - (m >> 8 & 255)) ** 2 + (b - (m & 255)) ** 2; if (d < bd) { bd = d; best = i; } }
    return best;
  };
  const LT_CASE = (n) => ({ CONTINUOUS: 'Continuous', BYLAYER: 'ByLayer', BYBLOCK: 'ByBlock' }[String(n).toUpperCase()] || String(n).toUpperCase());
  const clean = (s) => String(s == null ? '' : s).replace(/[\x00-\x1F]/g, ' ');
  const fmtDev = (v, d) => (CAD.Tol ? CAD.Tol.fmtDev(v, d) : (v >= 0 ? '+' : '') + v.toFixed(d));

  /** Chữ thay thế của kích thước theo cú pháp MTEXT (AutoCAD 2000+) */
  /* ---------- Vòng biên mặt cắt: cạnh và đối tượng nguồn (liên kết gốc AutoCAD) ---------- */
  /** Các cạnh của vòng: đoạn {k:'L', a, b} hoặc cung {k:'A', c, r, s, e, ccw} (góc độ; cung ngược chiều kim đồng hồ ghi góc âm như AutoCAD) */
  function edgesOf(loop) {
    const out = []; const n = loop.length; const nrm = (d) => ((d % 360) + 360) % 360;
    for (let i = 0; i < n; i++) {
      const p = loop[i], q = loop[(i + 1) % n]; if (G.eq(p, q, 1e-12)) continue;
      if (!p.b || Math.abs(p.b) < 1e-12) { out.push({ k: 'L', a: { x: p.x, y: p.y }, b: { x: q.x, y: q.y } }); continue; }
      const A = G.bulgeArc(p, q, p.b); const sw = G.deg(G.sweep(A.a1, A.a2));
      if (p.b > 0) { const s = nrm(G.deg(A.a1)); out.push({ k: 'A', c: A.c, r: A.r, s, e: s + sw, ccw: true }); }
      else { const s = nrm(-G.deg(A.a2)); out.push({ k: 'A', c: A.c, r: A.r, s, e: s + sw, ccw: false }); } // đi từ a2 về a1 theo chiều kim đồng hồ
    }
    return out;
  }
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

  /** Băng dòng có kiểu cho văn bản DXF ghép bằng Rust: loại (0 mã, 1 số thực, 2 số nguyên, 3 chữ) + giá trị (số, hoặc chỉ số
   *  trong bảng chữ dùng chung). Khỏi tạo một chuỗi cho mỗi số / mỗi mã như bản JS. */
  class LineBuf {
    constructor(strs) { this.k = new Uint8Array(4096); this.v = new Float64Array(4096); this.n = 0; this.s = strs; }
    grow(m) { if (this.n + m <= this.k.length) return; const c = Math.max(this.n + m, this.k.length * 2); const k = new Uint8Array(c); k.set(this.k.subarray(0, this.n)); const v = new Float64Array(c); v.set(this.v.subarray(0, this.n)); this.k = k; this.v = v; }
    put(k, v) { if (this.n === this.k.length) this.grow(1); this.k[this.n] = k; this.v[this.n++] = v; }
    str(x) { this.s.push(x); this.put(3, this.s.length - 1); }
    append(o) { this.grow(o.n); this.k.set(o.k.subarray(0, o.n), this.n); this.v.set(o.v.subarray(0, o.n), this.n); this.n += o.n; }
  }
  /** Dùng Rust ghép văn bản (CAD.DXF.TEXT_RS = false: bản JS) */
  const textRS = () => CAD.DXF.TEXT_RS !== false && CAD.DWGRS && CAD.DWGRS.available && CAD.DWGRS.dxfText;

  /** opts.lines: trả về mảng dòng (mã, giá trị, mã, giá trị…) thay vì chuỗi — bộ ghi DWG dùng thẳng, khỏi nối rồi tách lại */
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
    const XR = CAD.Xref; if (XR) doc = XR.forSave(doc);
    const xn = (n) => (XR ? XR.outName(doc, n) : n), xfl = (n) => (XR ? XR.flag(doc, n) : 0); // tên và cờ của bản ghi thuộc tham chiếu ngoài
    const cln = (n) => clean(xn(n)), LT_NAME = (n) => LT_CASE(xn(n));
    // Chế độ mảng dòng (cho bộ ghi DWG): mã là số, số thực giữ nguyên độ chính xác double (khỏi đổi sang chuỗi rồi đọc lại)
    const LINES = !!(opts && opts.lines);
    const MLSPLIT = !!(opts && opts.mlFlat); // DWG trước 2018: không có thuộc tính nhiều dòng → một dòng (nối bằng dấu cách), chữ đủ giữ trong XDATA
    // Văn bản ghép bằng Rust: các phần ghi vào băng dòng có kiểu (LineBuf) thay cho mảng chuỗi
    const RS = !LINES && !(opts && opts.noRS) && !!textRS(); const STRS = []; const buf = () => (RS ? new LineBuf(STRS) : []);
    let cur = buf();
    const acds = []; // REGION: [handle, SAB] → section ACDSDATA (DXF 2013+ không nhận SAT trong mã 1/3)
    const w = LINES
      ? (c, v) => { cur.push(c, typeof v === 'number' ? (isFinite(v) ? (Math.abs(v) < 1e-12 ? 0 : v) : 0) : String(v)); }
      : RS ? (c, v) => { cur.put(0, c); if (typeof v === 'number') cur.put(1, v); else cur.str(String(v)); }
        : (c, v) => { cur.push(String(c).padStart(3, ' '), typeof v === 'number' ? num(v) : String(v)); };
    const wi = LINES
      ? (c, v) => { cur.push(c, String(Math.round(v))); }
      : RS ? (c, v) => { cur.put(0, c); const r = Math.round(v); if (Number.isFinite(r) && Math.abs(r) < 1e21) cur.put(2, r); else cur.str(String(r)); }
        : (c, v) => { cur.push(String(c).padStart(3, ' '), String(Math.round(v))); };
    const wp = (c, p, z) => { w(c, p.x); w(c + 10, p.y); w(c + 20, z || 0); };
    const zBlk = CAD.XClip ? CAD.XClip.depthBlocks(doc) : new Set(); let zOn = false; const zOf = (e, i) => (zOn && e.zr ? e.zr[i || 0] : 0), zAt = (e, i, n) => (zOn && e.zv && e.zv.length === n ? e.zv[i] : zOn && e.zr ? e.zr[0] + ((e.zr[1] - e.zr[0]) * i) / Math.max(1, n - 1) : 0); // cao độ: chỉ giữ cho nội dung khối có mặt cắt trước/sau
    const imgD = new Map(); let imgHH = null; const preH0 = () => imgHH; // tệp ảnh (IMAGEDEF) → { handle, các cặp [IMAGEDEF_REACTOR, IMAGE] }
    let nWipe = 0; // số vùng che đã ghi (cần lớp WIPEOUT + WIPEOUTVARIABLES)
    let hs = 0x20; const H = () => (hs++).toString(16).toUpperCase();
    const xd = (obj) => { const js = JSON.stringify(obj); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 80) w(1000, js.slice(k, k + 80)); };
    /* Thuộc tính nhiều dòng (như AutoCAD 2018): phần chữ chính rỗng, căn đỉnh tại điểm đặt; chữ thật ở MTEXT nhúng sau mã 101 */
    const isML = (a, txt) => !!(a && a.ml) || String(txt == null ? '' : txt).includes('\n');
    const flat = (txt) => String(txt == null ? '' : txt).split('\n').join(' ');
    const mlMain = (g) => { const r = g.rot || 0; w(100, 'AcDbText'); if (E.backward(g)) { const q = { x: -g.p.x, y: g.p.y }; wp(10, G.add(q, G.rot({ x: 0, y: -g.h }, { x: 0, y: 0 }, -r))); w(40, g.h); w(1, ''); if (r) w(50, G.deg(G.normAng(-r))); w(7, stName(g)); wp(11, q); wp(210, { x: 0, y: 0 }, -1); return; } // soi gương: pháp tuyến ngược như AutoCAD
      wp(10, G.add(g.p, G.rot({ x: 0, y: -g.h }, { x: 0, y: 0 }, r))); w(40, g.h); w(1, ''); if (r) w(50, G.deg(r)); w(7, stName(g)); wp(11, g.p); };
    const mlEmb = (g, txt, def, mw) => {
      const ha = Math.min(2, g.ha || 0), va = g.va || 0, row = va === 3 ? 0 : va === 2 ? 1 : 2, r = g.rot || 0;
      wi(71, def ? 4 : 2); wi(72, 0); wp(11, g.p);
      w(101, 'Embedded Object'); wp(10, g.p); w(40, g.h); w(41, mw > 0 ? mw : 0); w(46, 0); wi(71, row * 3 + ha + 1); wi(72, 5);
      let s = String(txt == null ? '' : txt).split('\n').map(clean).join('\\P'); while (s.length > 250) { w(3, s.slice(0, 250)); s = s.slice(250); } w(1, s);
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
    const genW = (e, st) => E.genOut(e, CAD.Syms.genOf(doc, st)); // cờ soi gương, lộn ngược và góc theo kiểu chữ sẽ ghi
    const stName = (e) => { const x = e && e.style && tsByU.get(U(e.style)); return x ? cln(x.n) : 'Standard'; };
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
      w(0, t); w(5, hs[i]); if (t !== 'DICTIONARY' && t !== 'XRECORD') noteCls(t); let first = true;
      for (let k = 0; k < g.length; k += 2) {
        const c = g[k], v = g[k + 1]; if (rawIsH(c)) { const h = tok(String(v)); if (t === 'ACDBASSOCNETWORK' && v === 'N' && first) { netKids.push(hs[i]); first = false; } w(c, h); } else if (typeof v === 'number' ? rawIsI(c) : rawIsI(c) && v !== '') wi(c, Math.round(+v)); else w(c, typeof v === 'string' && !isNaN(+v) && v.trim() !== '' && ((c >= 10 && c <= 59) || (c >= 110 && c <= 149) || (c >= 210 && c <= 239) || (c >= 1010 && c <= 1059)) ? +v : typeof v === 'string' ? clean(v) : v);
      }
    });
    /** Kích thước ràng buộc ẩn của khối (bản ghi từ DXF hoặc DWG: dựng lại theo đúng thứ tự mã của DXF) */
    const rawHidden = (P, k, g, brh, type) => {
      const G1 = (c, d) => { for (let i = 0; i < g.length; i += 2) if (g[i] === c) return g[i + 1]; return d; }; const num = (c, d) => { const v = +G1(c, d); return Number.isFinite(v) ? v : 0; }; const p = (c) => wp(c, { x: num(c, 0), y: num(c + 10, 0) });
      const sub = new Set(); for (let i = 0; i < g.length; i += 2) if (g[i] === 100) sub.add(g[i + 1]);
      const kind = sub.has('AcDbRadialDimension') ? 4 : sub.has('AcDbDiametricDimension') ? 3 : sub.has('AcDb2LineAngularDimension') ? 2 : sub.has('AcDb3PointAngularDimension') ? 5 : sub.has('AcDbRotatedDimension') ? 0 : sub.has('AcDbAlignedDimension') ? 1 : num(70, 0) & 7;
      const ln = String(G1(8, '0')), ds = dsList.find((x) => U(x.n) === U(G1(3, ''))) || curDs, col = G1(62), lt = G1(6); noteLayer(ln);
      w(0, type || 'DIMENSION'); w(5, P.hidH.get(k)); const rs = P.react.get(k); if (rs) { w(102, '{ACAD_REACTORS'); for (const r of rs) w(330, r); w(102, '}'); }
      w(330, brh); w(100, 'AcDbEntity'); w(8, cln(ln)); if (lt && !/^BYLAYER$/i.test(lt)) { noteLt(lt); w(6, LT_NAME(lt)); } if (col != null) wi(62, Math.round(+col)); wi(60, 1);
      if (type === 'LINE') { w(100, 'AcDbLine'); p(10); p(11); return; }
      w(100, 'AcDbDimension'); wi(280, 0); p(10); p(11); wi(70, kind); w(1, clean(String(G1(1, '')))); wi(71, 5); w(42, num(42, 0)); w(3, clean(ds.n));
      if (kind < 2) { w(100, 'AcDbAlignedDimension'); p(13); p(14); if (!kind) { w(50, num(50, 0)); w(100, 'AcDbRotatedDimension'); } }
      else if (kind === 3 || kind === 4) { w(100, kind === 4 ? 'AcDbRadialDimension' : 'AcDbDiametricDimension'); p(15); w(40, num(40, 0)); }
      else { w(100, kind === 5 ? 'AcDb3PointAngularDimension' : 'AcDb2LineAngularDimension'); p(13); p(14); p(15); if (kind === 2) p(16); }
    };
    const rawEmitDef = (P, brh, entH) => {
      w(0, 'DICTIONARY'); w(5, P.xdh); w(330, brh); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); for (const [k, t] of P.X.roots) { w(3, k); w(360, P.hs[+t.slice(1)]); }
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
      w(0, 'DICTIONARY'); w(5, xdh); w(330, insH); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); for (const [k, t] of xr.roots) { w(3, k); w(360, hs[+t.slice(1)]); } xdClip(xdh);
      rawWrite(xr.recs, hs, (v) => (v[0] === '#' ? hs[+v.slice(1)] : v === 'O' ? xdh : v === 'D' ? defBrH : '0'));
    };
    /** Mạng ràng buộc gốc của bản vẽ: danh sách mạng của từng khối */
    const rawEmitNet = () => {
      w(0, 'DICTIONARY'); w(5, netD); w(102, '{ACAD_REACTORS'); w(330, h.root); w(102, '}'); w(330, h.root); w(100, 'AcDbDictionary'); wi(281, 1); w(3, 'ACAD_ASSOCNETWORK'); w(350, netH);
      w(0, 'ACDBASSOCNETWORK'); w(5, netH); w(102, '{ACAD_REACTORS'); w(330, netD); w(102, '}'); w(330, netD); noteCls('ACDBASSOCNETWORK');
      w(100, 'AcDbAssocAction'); wi(90, 2); wi(90, 0); w(330, '0'); w(360, '0'); for (let i = 0; i < 7; i++) wi(90, 0);
      w(100, 'AcDbAssocNetwork'); wi(90, 0); wi(90, 100000); wi(90, netKids.length); for (const k of netKids) w(330, k); wi(90, 0);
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
      w(0, 'DICTIONARY'); w(5, P.dh); w(330, brh); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); w(3, 'ACAD_ENHANCEDBLOCK'); w(360, P.gh); if (P.net) { w(3, 'ACAD_ASSOCNETWORK'); w(360, P.net.d); }
      w(0, 'ACAD_EVALUATION_GRAPH'); w(5, P.gh); w(102, '{ACAD_REACTORS'); w(330, P.dh); w(102, '}'); w(330, P.dh); w(100, 'AcDbEvalGraph');
      wi(96, P.nodes.length); wi(97, P.nodes.length);
      P.nodes.forEach((n, i) => { wi(91, i); wi(93, 32); wi(95, n.id); w(360, n.h); for (const v of P.lists[i]) wi(92, v); });
      P.edges.forEach((e, k) => { wi(92, k); wi(93, e.rev == null ? 0 : 4); wi(94, e.n); wi(91, e.s); wi(91, e.d); for (const v of P.el[k]) wi(92, v); });
      noteCls('ACAD_EVALUATION_GRAPH');
      const head = (n) => { w(0, n.type); w(5, n.h); if (n.rx && n.rx.length) { w(102, '{ACAD_REACTORS'); for (const x of n.rx) w(330, x); w(102, '}'); } w(330, P.gh); w(100, 'AcDbEvalExpr'); wi(90, n.id); wi(98, 33); wi(99, 427); };
      const elem = (nm) => { w(100, 'AcDbBlockElement'); w(300, clean(nm)); wi(98, 33); wi(99, 427); wi(1071, 0); };
      const conn = (cc, ic, tc, list) => { wi(cc, list.length); for (const [id, nm] of list) { wi(ic, id); w(tc, nm); } };
      const p3 = (c, p, z) => { w(c, p.x); w(c + 10, p.y); w(c + 20, z || 0); };
      const lab = (p) => G.add(p, { x: 0, y: 0 });
      for (const n of P.nodes) {
        if (n.proxy) { head(n); continue; }
        if (n.type === 'BLOCKGRIPLOCATIONCOMPONENT') { head(n); w(100, 'AcDbBlockGripExpr'); wi(91, n.par.id); w(300, n.gcName); continue; }
        if (n.grip) {
          head(n); elem('Grip'); w(100, 'AcDbBlockGrip'); wi(91, n.gc[n.type === 'BLOCKFLIPGRIP' ? 1 : 0].id); wi(92, n.gc[n.type === 'BLOCKFLIPGRIP' ? 2 : 1].id); p3(1010, n.loc);
          wi(280, n.type === 'BLOCKVISIBILITYGRIP' || n.type === 'BLOCKPROPERTIESTABLEGRIP' ? 0 : 1); wi(93, -1); if (n.type === 'BLOCKPROPERTIESTABLEGRIP') continue; w(100, CPP[n.type]);
          if (n.type === 'BLOCKLINEARGRIP' || n.type === 'BLOCKALIGNMENTGRIP') { w(140, n.vec.x); w(141, n.vec.y); w(142, 0); }
          else if (n.type === 'BLOCKFLIPGRIP') { w(140, n.vec.x); w(141, n.vec.y); w(142, 0); wi(93, n.gc[0].id); }
          continue;
        }
        if (n === P.vn) {
          const V = n.V; head(n); elem(n.name); w(100, 'AcDbBlockParameter'); wi(280, 1); wi(281, 0); w(100, 'AcDbBlock1PtParameter'); p3(1010, n.loc); wi(93, n.eg.id); wi(170, 0); wi(171, 0);
          w(100, 'AcDbBlockVisibilityParameter'); wi(281, 1); w(301, clean(n.label)); w(302, ''); wi(91, 0); wi(93, allEnts.length); for (const hh of allEnts) w(331, hh);
          wi(92, V.states.length);
          for (const s of V.states) { const hide = new Set(s.hide || []); const vis = hs(P.blk.ents.filter((x) => !(x.bk && hide.has(x.bk)))); w(303, clean(s.name)); wi(94, vis.length); for (const hh of vis) w(332, hh); wi(95, paramH.length); for (const hh of paramH) w(333, hh); }
          continue;
        }
        if (n.C) {
          const q = n.C, k = n.con.k; head(n); elem(n.name); w(100, 'AcDbBlockParameter'); wi(280, q.id == null ? 0 : 1); wi(281, 0); w(100, 'AcDbBlock2PtParameter'); p3(1010, n.ps[0]); p3(1011, n.ps[1]); { const bg = n.bg ? n.bg.id : 0, eg = n.eg ? n.eg.id : 0; wi(170, 4); wi(91, bg); wi(91, eg); wi(91, 0); wi(91, 0); conn(171, 92, 301, bg ? [[bg, 'DisplacementX']] : []); conn(172, 93, 302, bg ? [[bg, 'DisplacementY']] : []); conn(173, 94, 303, eg ? [[eg, 'DisplacementX']] : []); conn(174, 95, 304, eg ? [[eg, 'DisplacementY']] : []); wi(177, 0); }
          w(100, 'AcDbBlockConstraintParameter'); w(330, n.rx[0] || '0'); if (/^d[hva]$/.test(k)) w(100, 'AcDbBlockLinearConstraintParameter'); else w(100, CPP[n.type]);
          if (k === 'an') { p3(1011, n.ps[2]); p3(1012, n.ps[1]); } w(305, clean(q.n)); w(306, ''); w(140, 0); if (k === 'an') wi(280, 0); w(307, ''); const L = q.list || [], g = q.rng || []; wi(96, L.length ? 8 : (g[0] != null ? 1 : 0) | (g[1] != null ? 2 : 0) | (g[2] != null ? 4 : 0)); for (let i = 0; i < 3; i++) w(141 + i, L.length ? 0 : g[i] || 0); wi(175, L.length); for (const v of L) w(144, v);
          if (/^d[hva]$/.test(k)) w(100, CPP[n.type]); continue;
        }
        if (n.T) {
          const T = n.T; head(n); elem('Block Table'); w(100, 'AcDbBlockParameter'); wi(280, 1); wi(281, 0); w(100, 'AcDbBlock1PtParameter'); p3(1010, n.loc); wi(93, n.eg ? n.eg.id : 0); wi(170, 0); wi(171, 0);
          w(100, 'AcDbBlockPropertiesTable'); wi(90, 2); w(300, clean(T.name || 'Block Table1')); w(301, ''); wi(91, n.cn.length);
          n.cn.forEach((c, i) => { const tx = n.cq[i].t === 'text' || n.cq[i].ck === 'vis'; w(340, c.h); wi(170, /^@.*\.[ya]$/.test(n.cq[i].n) ? 1 : 0); wi(171, -1); w(300, ''); w(301, n.cq[i].prop || (c.U ? 'UserVariable' : c.con.k === 'an' ? 'UpdatedAngle' : 'UpdatedDistance')); wi(90, c.id); wi(170, -9999); if (tx) { wi(170, 1); w(300, 'Custom'); } else wi(170, -9999); wi(290, 0); wi(291, 1); wi(292, 1); wi(293, 0); wi(294, 0); w(302, ''); w(340, '0'); });
          wi(92, T.rows.length); T.rows.forEach((r, k) => { wi(90, k); r.forEach((v, j) => { const ck = n.cq[j].ck; if (typeof v === 'boolean') { if (globalThis.FLIPT === 's') { wi(170, 1); w(300, v ? 'Flipped' : 'Not flipped'); } else { wi(170, 70); wi(171, v ? 1 : 0); } } else if (typeof v === 'number') { wi(170, 40); w(140, ck === 'ang' ? G.rad(v) : v); } else { wi(170, 1); w(300, clean(v)); } }); }); wi(93, T.rows.length); wi(290, T.free ? 0 : 1); wi(291, 1); wi(292, 0); continue;
        }
        if (n.U) {
          head(n); elem(n.name); w(100, 'AcDbBlockParameter'); wi(280, 1); wi(281, 0); w(100, 'AcDbBlock1PtParameter'); p3(1010, n.loc); wi(93, 0); wi(170, 0); wi(171, 0);
          w(100, 'AcDbBlockUserParameter'); wi(90, 0); w(330, n.vh); w(301, ''); w(309, 'AcDbEvalVariant NULL = -9999'); wi(170, BK.USER_T.indexOf(n.U.t)); continue;
        }
        if (n.type === 'BLOCKLOOKUPPARAMETER') {
          head(n); elem(n.name); w(100, 'AcDbBlockParameter'); wi(280, 1); wi(281, 0); w(100, 'AcDbBlock1PtParameter'); p3(1010, n.loc); wi(93, n.eg.id); wi(170, 0); wi(171, 0);
          w(100, 'AcDbBlockLookUpParameter'); w(303, clean(n.label)); w(304, ''); wi(94, n.act.id); continue;
        }
        if (n.type === 'BLOCKLOOKUPACTION') {
          const rows = n.look.rows; head(n); elem(n.name); w(100, 'AcDbBlockAction'); wi(70, 0); wi(71, 0); p3(1010, n.loc);
          w(100, 'AcDbBlockLookupAction'); wi(92, rows.length); wi(93, n.cols.length + 1); w(301, '');
          for (const r of rows) { for (const c of n.cols) w(302, clean(c.f(r))); w(302, clean(r.label)); }
          for (const c of n.cols) { w(303, ''); wi(94, c.n.id); wi(95, c.vt); wi(96, c.un); wi(282, 0); w(305, 'Custom'); wi(281, 0); w(304, c.prop); }
          w(303, ''); wi(94, n.ln.id); wi(95, 1); wi(96, 0); wi(282, 1); w(305, 'Custom'); wi(281, n.uniq ? 1 : 0); w(304, 'lookupString'); wi(280, 1); continue;
        }
        if (n.P) {
          const p = n.P; head(n); elem(n.name); w(100, 'AcDbBlockParameter'); wi(280, 1); wi(281, 0);
          if (p.t === 'pt') {
            w(100, 'AcDbBlock1PtParameter'); p3(1010, p.p1); wi(93, n.eg.id); conn(170, 91, 301, [[n.eg.id, 'UpdatedX']]); conn(171, 92, 302, [[n.eg.id, 'UpdatedY']]);
            w(100, 'AcDbBlockPointParameter'); w(303, clean(n.label)); w(304, ''); p3(1011, p.p1); continue;
          }
          if (p.t === 'bp') { w(100, 'AcDbBlock1PtParameter'); p3(1010, p.p1); wi(93, 0); wi(170, 0); wi(171, 0); w(100, 'AcDbBlockBasepointParameter'); p3(1011, { x: 0, y: 0 }); p3(1012, { x: 0, y: 0 }); continue; }
          w(100, 'AcDbBlock2PtParameter'); p3(1010, p.p1); p3(1011, p.p2);
          if (p.t === 'al') { wi(170, 4); wi(91, n.bg.id); for (let i = 0; i < 3; i++) wi(91, 0); for (let i = 171; i < 175; i++) wi(i, 0); wi(177, 0); w(100, 'AcDbBlockAlignmentParameter'); wi(280, p.tan ? 0 : 1); continue; }
          const bg = n.bg && p.t !== 'flip' ? n.bg.id : 0, eg = n.eg ? n.eg.id : 0;
          wi(170, 4); wi(91, p.t === 'flip' ? n.bg.id : bg); wi(91, eg); wi(91, 0); wi(91, 0);
          conn(171, 92, 301, bg ? [[bg, 'DisplacementX']] : []); conn(172, 93, 302, bg ? [[bg, 'DisplacementY']] : []);
          conn(173, 94, 303, eg ? [[eg, 'UpdatedX']] : []); conn(174, 95, 304, eg ? [[eg, 'UpdatedY']] : []); wi(177, p.mid ? 1 : 0);
          if (p.t === 'lin') { w(100, 'AcDbBlockLinearParameter'); w(305, clean(n.label)); w(306, ''); w(140, 0); w(307, ''); wi(96, 0); w(141, 0); w(142, 0); w(143, 0); wi(175, 0); }
          else if (p.t === 'rot') { w(100, 'AcDbBlockRotationParameter'); w(305, clean(n.label)); w(306, ''); p3(1011, p.p2); w(140, 0); w(307, ''); wi(96, 0); w(141, 0); w(142, 0); w(143, 0); wi(175, 0); }
          else if (p.t === 'xy') { w(100, 'AcDbBlockXYParameter'); w(305, n.P.ly ? clean(n.P.ly) : clean(n.label) + ' Y'); w(306, n.P.lx ? clean(n.P.lx) : clean(n.label) + ' X'); w(307, ''); w(308, ''); w(141, 0); w(140, 0); w(309, ''); wi(97, 0); w(146, 0); w(147, 0); w(148, 0); wi(176, 0); w(410, ''); wi(96, 0); w(142, 0); w(143, 0); w(144, 0); wi(175, 0); }
          else if (p.t === 'pol') { w(100, 'AcDbBlockPolarParameter'); w(305, clean(n.label)); w(306, ''); w(307, 'Angle'); w(308, ''); w(140, 0); w(309, ''); wi(96, 0); w(141, 0); w(142, 0); w(143, 0); wi(175, 0); w(410, ''); wi(97, 0); w(145, 0); w(146, 0); w(147, 0); wi(176, 0); }
          else if (p.t === 'flip') { w(100, 'AcDbBlockFlipParameter'); w(305, clean(n.label)); w(306, ''); w(307, 'Not flipped'); w(308, 'Flipped'); p3(1012, G.mid(p.p1, p.p2)); w(309, 'UpdatedFlip'); wi(96, n.bg.id); }
          continue;
        }
        // hành động
        const a = n.a, pid = n.dn.id; const dep = n.dep || [];
        const sel = [...hs(n.st ? n.st.map((q) => q[0]) : n.ents || []), ...dep.flatMap((q) => [q.h, ...[q.bg, q.eg].filter(Boolean).map((g) => g.h)])];
        head(n); elem(n.name); w(100, 'AcDbBlockAction'); wi(70, dep.length); for (const q of dep) wi(91, q.id); wi(71, sel.length); for (const hh of sel) w(330, hh);
        p3(1010, lab(n.dn.P.p2 || n.dn.P.p1));
        const withBase = () => { const bid = n.bn ? n.bn.id : pid; w(100, 'AcDbBlockActionWithBasePt'); wi(92, bid); wi(93, bid); w(301, 'UpdatedBaseX'); w(302, 'UpdatedBaseY'); p3(1011, baseOf(a)); wi(280, a.dep ? 1 : 0); p3(1012, { x: 0, y: 0 }); };
        if (n.type === 'BLOCKMOVEACTION') { w(100, 'AcDbBlockMoveAction'); wi(92, pid); w(301, a.px || 'XDelta'); wi(93, pid); w(302, a.py || 'YDelta'); w(140, a.mul == null ? 1 : a.mul); w(141, a.ang || 0); wi(280, 0); }
        else if (n.type === 'BLOCKSTRETCHACTION') {
          const f = n.frame; w(100, 'AcDbBlockStretchAction'); wi(92, pid); w(301, a.px || 'EndXDelta'); wi(93, pid); w(302, a.py || 'EndYDelta');
          wi(72, 2); w(1011, f.minx); w(1021, f.miny); w(1011, f.maxx); w(1021, f.maxy);
          const st = n.st.filter((q) => hOf(q[0])); wi(73, st.length); for (const [x, idx] of st) { w(331, hOf(x)); wi(74, idx.length); for (const i of idx) wi(94, i); }
          wi(75, n.pp.length); for (const [q, idx] of n.pp) { wi(95, q.id); wi(76, idx.length); for (const i of idx) wi(94, i); }
          w(140, a.mul == null ? 1 : a.mul); w(141, a.ang || 0); wi(280, 0);
        } else if (n.type === 'BLOCKPOLARSTRETCHACTION') {
          const f = n.frame; w(100, 'AcDbBlockPolarStretchAction'); ['EndXDelta', 'EndYDelta', 'Base', 'End', 'UpdatedBase', 'UpdatedEnd'].forEach((t, k) => { wi(92 + k, pid); w(301 + k, t); });
          wi(73, 2); w(1011, f.maxx); w(1021, f.maxy); w(1011, f.minx); w(1021, f.miny);
          const rh = hs(n.rot), st = n.st.filter((q) => hOf(q[0])); wi(72, rh.length); for (const hh of rh) w(331, hh); wi(74, st.length); for (const [x, idx] of st) { w(332, hOf(x)); wi(75, idx.length); for (const i of idx) wi(76, i); } wi(78, 0); w(141, 1); w(140, 0); wi(77, 0);
        } else if (n.type === 'BLOCKSCALEACTION') { withBase(); w(100, 'AcDbBlockScaleAction'); wi(94, pid); wi(95, pid); wi(96, pid); w(303, 'Scale'); w(304, 'XScale'); w(305, 'YScale'); }
        else if (n.type === 'BLOCKROTATEACTION') { withBase(); w(100, 'AcDbBlockRotationAction'); wi(94, pid); w(303, 'AngleDelta'); }
        else if (n.type === 'BLOCKFLIPACTION') { w(100, 'AcDbBlockFlipAction'); for (const c of [92, 93, 94, 95]) wi(c, pid); w(301, 'Flip'); w(302, 'UpdatedFlip'); w(303, 'UpdatedBase'); w(304, 'UpdatedEnd'); }
        else if (n.type === 'BLOCKARRAYACTION') { w(100, 'AcDbBlockArrayAction'); for (const c of [92, 93, 94, 95]) wi(c, pid); w(301, 'Base'); w(302, 'End'); w(303, 'UpdatedBase'); w(304, 'UpdatedEnd'); w(140, a.gy || a.gap || 1); w(141, a.gx || a.gap || 1); }
      }
    };
    /** Biến của mạng ràng buộc: tên, biểu thức, giá trị (số: 40, chữ: 1) */
    const emitVar = (h1, net, k, q, v, L) => { // L: danh sách phụ thuộc giá trị của từng biến (depVars)
      const tx = typeof v !== 'number', rx = L.on.get(h1) || [], my = L.of.get(h1) || []; w(0, 'ACDBASSOCVARIABLE'); w(5, h1); noteCls('ACDBASSOCVARIABLE'); if (rx.length) { w(102, '{ACAD_REACTORS'); for (const x of rx) w(330, x); w(102, '}'); }
      w(330, net); w(100, 'AcDbAssocAction'); wi(90, 2); wi(90, 0); w(330, net); w(360, '0'); wi(90, k); wi(90, my.length); for (let i = 0; i < 5; i++) wi(90, 0); const s = tx ? '' : realStr(v);
      w(100, 'AcDbAssocVariable'); wi(90, 2); w(1, clean(q.n)); w(1, clean(tx ? '' : q.x || String(v))); w(1, 'AcDbCalc:1.0'); w(1, ''); if (tx) w(1, clean(String(v))); else w(40, s); wi(290, 0); wi(290, 0); wi(90, my.length); my.forEach((x, i) => { w(360, x.h); wi(90, i); });
      my.forEach((x, i) => valueDep(x.h, h1, x.to, x.v, i + 1, rx0(L, x)));
    };
    const rx0 = (L, x) => { const a = L.on.get(x.to) || [], i = a.indexOf(x.h); return [a[i - 1] || '0', a[i + 1] || '0']; };
    /** Phụ thuộc giá trị: kích thước hoặc biến có biểu thức → biến */
    const valueDep = (hh, own, to, v, i, near) => { w(0, 'ACDBASSOCVALUEDEPENDENCY'); w(5, hh); w(330, own); noteCls('ACDBASSOCVALUEDEPENDENCY'); w(100, 'AcDbAssocDependency'); wi(90, 2); wi(90, 0); for (const b of [1, 0, 1, 1]) wi(290, b); wi(90, 0); w(330, to); wi(290, 0); w(330, near[0]); w(330, near[1]); w(360, '0'); wi(90, i); w(100, 'AcDbAssocValueDependency'); wi(90, 0); w(1, ''); w(40, realStr(v)); };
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
      w(0, 'DICTIONARY'); w(5, d); w(102, '{ACAD_REACTORS'); w(330, P.dh); w(102, '}'); w(330, P.dh); w(100, 'AcDbDictionary'); wi(281, 1); w(3, 'ACAD_ASSOCNETWORK'); w(350, n);
      const act = (o, par, k) => { w(330, o); w(100, 'AcDbAssocAction'); wi(90, 2); wi(90, 0); w(330, par); w(360, '0'); wi(90, k); for (let i = 0; i < 6; i++) wi(90, 0); };
      w(0, 'ACDBASSOCNETWORK'); w(5, n); w(102, '{ACAD_REACTORS'); w(330, d); w(102, '}'); noteCls('ACDBASSOCNETWORK'); act(d, netH, netKids.length);
      w(100, 'AcDbAssocNetwork'); wi(90, 0); { const m = us.length + (cq ? 1 : 0) + P.cvs.length; wi(90, m); wi(90, m); } for (const u of us) w(360, u.vh); for (const o of P.cvs) w(360, o.vh); if (cq) w(360, cq.grp); wi(90, 0);
      const dv = depVars(cq, [...P.cvs.map((o) => ({ q: o.q, vh: o.vh, v: o.q.v })), ...us.map((u) => ({ q: { n: u.U.name, x: '' }, vh: u.vh, v: u.U.v }))]); if (cq) consGroup(cq, n, us.length + 1);
      P.cvs.forEach((o, i) => emitVar(o.vh, n, us.length + 2 + i, o.q, o.q.v, dv));
      us.forEach((u, i) => {
        const tx = u.U.t === 'text'; w(0, 'ACDBASSOCVARIABLE'); w(5, u.vh); act(n, n, i + 1);
        w(100, 'AcDbAssocVariable'); wi(90, 2); w(1, clean(u.U.name)); w(1, tx ? '' : String(u.U.v)); w(1, 'AcDbCalc:1.0'); w(1, ''); if (tx) w(1, clean(u.U.v)); else w(40, Number.isInteger(u.U.v) && Math.abs(u.U.v) < 1e15 ? u.U.v + '.0' : String(u.U.v)); /* thiếu dấu chấm: AutoCAD hiểu là số nguyên */ wi(290, 0); wi(290, 0); wi(90, 0);
      });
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
      w(0, 'DICTIONARY'); w(5, xdh); w(330, insH); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); w(3, 'AcDbBlockRepresentation'); w(360, d2); xdClip(xdh);
      w(0, 'DICTIONARY'); w(5, d2); w(102, '{ACAD_REACTORS'); w(330, xdh); w(102, '}'); w(330, xdh); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); w(3, 'AcDbRepData'); w(360, rd); w(3, 'AppDataCache'); w(360, d3);
      w(0, 'ACDB_BLOCKREPRESENTATION_DATA'); w(5, rd); w(102, '{ACAD_REACTORS'); w(330, d2); w(102, '}'); w(330, d2); w(100, 'AcDbBlockRepresentationData'); wi(70, 1); w(340, defBrH); noteCls('ACDB_BLOCKREPRESENTATION_DATA');
      w(0, 'DICTIONARY'); w(5, d3); w(102, '{ACAD_REACTORS'); w(330, d2); w(102, '}'); w(330, d2); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); w(3, 'ACAD_ENHANCEDBLOCKDATA'); w(360, d4);
      w(0, 'DICTIONARY'); w(5, d4); w(102, '{ACAD_REACTORS'); w(330, d3); w(102, '}'); w(330, d3); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); rec.forEach(([n], i) => { w(3, String(n.id)); w(360, xs[i]); });
      rec.forEach(([, tag, g], i) => {
        w(0, 'XRECORD'); w(5, xs[i]); w(102, '{ACAD_REACTORS'); w(330, d4); w(102, '}'); w(330, d4); w(100, 'AcDbXrecord'); wi(280, 1);
        wi(1071, tag[0]); wi(1071, tag[1]); wi(70, 25); wi(70, 104); for (const [c, v] of g) { if (c === 70) wi(c, v); else w(c, v); }
      });
    };

    /* ---------- Tên layer / kiểu đường được dùng ---------- */
    const usedLt = new Set(['CONTINUOUS']); const layerNames = new Map(doc.layers.map((l) => [l.name.toUpperCase(), l]));
    const noteLt = (lt) => { if (lt && !/^(BYLAYER|BYBLOCK)$/i.test(lt)) usedLt.add(String(lt).toUpperCase()); };
    doc.layers.forEach((l) => noteLt(l.lt || 'CONTINUOUS'));
    const extraLayers = new Set();
    const noteLayer = (n) => { if (!layerNames.has(String(n).toUpperCase())) extraLayers.add(String(n)); };

    /* ---------- Đối tượng ---------- */
    /* Mặt cắt liên kết: cấp sẵn handle cho đối tượng biên để mặt cắt tham chiếu được (XDATA CADIQQ) */
    /* Liên kết gốc của AutoCAD: mỗi vòng biên ghi 97 + 330 (handle đối tượng tạo nên vòng đó), HATCH 71 = 1,
       đối tượng biên có nhóm {ACAD_REACTORS} trỏ về mặt cắt. */
    const lovVp = new Map(); for (const L of doc.layouts) for (const v of L.ents) if (v.type === 'vport' && v.lov && Object.keys(v.lov).length) lovVp.set(v, null);
    /* Khung nhìn cả tờ giấy của mỗi layout phải có handle nhỏ hơn mọi đối tượng của layout: DWG 2000 xếp theo handle, khung đầu tiên là khung cả tờ */
    let sheetVp = null; const sheetOf = (L) => (sheetVp && sheetVp.get(L)) || { layer: '0' };
    const refOf = (o) => { let h = refH.get(o); if (!h) { if (!sheetVp) sheetVp = new Map((doc.layouts || []).map((L) => { const v = { layer: '0' }; preH.set(v, H()); return [L, v]; })); h = H(); preH.set(o, h); refH.set(o, h); } return h; };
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
    const brkW = new Map(); if (CAD.DimBreak) for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) { let by = null; for (const e of list) { if (e.type !== 'dim' && e.type !== 'mleader') continue; const q = CAD.DimBreak.data(e, doc, list); if (!q || !(q.ids.length + q.m.length)) continue; if (!by) by = new Map(list.map((x) => [x.id, x])); brkW.set(e, { m: q.m, on: q.ids.map((i) => by.get(i)).filter(Boolean) }); } }
    // Có đối tượng cần handle định sẵn (biên mặt cắt, nhóm, ràng buộc): cấp cho cả bản vẽ theo thứ tự vẽ — trong DWG thứ tự vẽ là thứ tự handle
    if ((S && S.gr && S.gr.length) || (doc.cons && doc.cons.length) || doc.cp || ldrAnn.size || brkW.size || [doc.model, ...doc.layouts.map((l) => l.ents)].some((l) => l.some((e) => e.type === 'hatch' && e.assoc))) for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of list) refOf(e);
    const linkBlk = Object.entries(doc.blocks).filter(([k, b]) => used.has(k) && b.ents && b.ents.some((e) => e.type === 'hatch' && e.assoc)).map(([, b]) => b.ents); // mặt cắt liên kết trong định nghĩa khối: biên theo khoá bk
    for (const list of linkBlk) for (const e of list) refOf(e);
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents), ...linkBlk]) {
      let byId = null; const kk = linkBlk.includes(list) ? 'bk' : 'id';
      for (const e of list) {
        if (e.type !== 'hatch' || !e.assoc) continue;
        if (!byId) byId = new Map(list.map((x) => [x[kk], x]));
        const srcEnts = [];
        for (const id of [...(e.assoc.src || []), ...(e.assoc.sel || []), ...(e.assoc.opt || [])]) { const o = byId.get(id); if (!o) continue; srcEnts.push(o); refOf(o); }
        hatchIds.set(e, byId);
        const loopSrc = e.loops.map((l) => CAD.Hatch.loopSources(l, srcEnts, doc));
        if (loopSrc.some((x) => x.length) && !(e.assoc.seeds || []).some((p) => p.rm)) { // có đảo của khối đã lấp: AutoCAD dò lại sẽ hiện đảo hoặc lấp nhầm đảo khác → chỉ CADIQQ giữ liên kết
          const hh = refOf(e); hatchNat.set(e, loopSrc);
          for (const o of new Set(loopSrc.flat())) { let r = reactors.get(o); if (!r) reactors.set(o, (r = [])); r.push(hh); }
        }
      }
    }
    for (const list of ldrBlk) for (const e of list) refOf(e); for (const [n] of mlTag) for (const e of doc.blocks[n].ents) refOf(e);
    for (const [e, q] of brkW) { q.xd = H(); q.bd = H(); for (const t of q.on) { let r = reactors.get(t); if (!r) reactors.set(t, (r = [])); r.push(q.bd); }
      dynObjQ.push(() => { const eh = refH.get(e), v3 = (c, p) => { w(c, p.x); w(c + 10, p.y); w(c + 20, 0); };
        w(0, 'DICTIONARY'); w(5, q.xd); w(330, eh); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); w(3, 'ACAD_BREAKDATA'); w(360, q.bd);
        w(0, 'BREAKDATA'); w(5, q.bd); noteCls('BREAKDATA'); w(102, '{ACAD_REACTORS'); w(330, q.xd); w(102, '}'); w(330, q.xd); w(100, 'AcDbBreakData'); wi(70, 0); w(330, eh); wi(90, q.on.length + q.m.length);
        for (const t of q.on) { w(100, 'AcDbBreakPointRef'); wi(71, 0); wi(72, 0); wi(91, -1); v3(10, { x: 0, y: 0 }); v3(11, { x: 0, y: 0 }); w(331, refH.get(t)); wi(73, 2); wi(92, 0); }
        for (const b of q.m) { w(100, 'AcDbBreakPointRef'); wi(71, 2); wi(72, 0); wi(91, b.k); v3(10, b.p); v3(11, b.q); } }); }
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
    const noteKid = (p, dh) => { if (p.kid == null) return; if (!kidDeps.has(p.e)) kidDeps.set(p.e, []); kidDeps.get(p.e).push([p, dh]); };
    // Kiểu đường đôi (MLINESTYLE) dùng trong bản vẽ: trùng tên khác hình thì thêm số
    const mlSt = []; const mlStyle = (st) => {
      const key = JSON.stringify([st.f, st.c, st.tc, st.a1, st.a2, st.els]), n0 = clean(st.n || 'Standard'); let q = mlSt.find((x) => x.key === key && U(x.n0) === U(n0)); if (q) return q;
      let n = n0, k = 2; while (mlSt.some((x) => U(x.n) === U(n))) n = n0 + '_' + (k++); for (const e of st.els) noteLt(e.lt);
      q = { key, n0, n, st, h: U(n) === 'STANDARD' ? h.mlStd : H() }; mlSt.push(q); return q;
    };
    const linkKids = (e, br, blk) => { const L = kidDeps.get(e); if (!L || !br || !br.user) return; for (const [p, dh] of L) { const E1 = br.user.ents, i = p.kid[0] === '#' ? +p.kid.slice(1) : -1; const x = i < 0 ? E1.find((q) => q.bk === p.kid) : E1.includes(blk.ents[i]) ? blk.ents[i] : E1.length === blk.ents.length ? E1[i] : null; if (!x) continue; p.kh = refOf(x); p.ke = x; if (x.type === 'pline' && !consVid.has(x)) consVid.set(x, x.pts.map((_, k) => k + 1)); let rs = reactors.get(x); if (!rs) reactors.set(x, (rs = [])); rs.push(dh); } };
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
    const emitCdims = (L, brh) => {
      for (const { c, h: hh, d, pl } of cdims.get(L) || []) {
        const k = { dr: 4, dd: 3, an: 2 }[c.k] || (c.k === 'da' ? 1 : 0), [a, b, vx] = pl.ps, v = c.k === 'an' ? c.v * Math.PI / 180 : c.v; tagOut(); noteLayer('*ADSK_CONSTRAINTS'); w(0, 'DIMENSION'); w(5, hh); w(102, '{ACAD_REACTORS'); w(330, d); w(102, '}'); w(330, brh); w(100, 'AcDbEntity'); if (L) wi(67, 1); w(8, cln('*ADSK_CONSTRAINTS'));
        const mv = c.tp || k < 2 ? 128 : 0; w(100, 'AcDbDimension'); wi(280, 0);
        if (k < 2) { const n = G.perp(pl.u), s = G.dot(G.sub(pl.l, b), n); wp(10, G.add(b, G.mul(n, s))); } else if (k === 2) { const e2 = CAD.Cons.segOf; const all = CAD.Cons.finder(doc, new Set(c.r.map((r) => r[0]))), [l1] = c.r.map((r) => e2(all.get(r[0]), r[1])); wp(10, l1[1]); } else wp(10, a);
        wp(11, pl.t); wi(70, k + mv); w(1, cdText(c)); wi(71, 5); w(42, v); w(3, clean(curDs.n));
        if (k < 2) { w(100, 'AcDbAlignedDimension'); wp(13, a); wp(14, b); if (!k) { w(50, G.deg(Math.atan2(pl.u.y, pl.u.x))); w(100, 'AcDbRotatedDimension'); } }
        else if (k === 2) { const e2 = CAD.Cons.segOf, all = CAD.Cons.finder(doc, new Set(c.r.map((r) => r[0]))), [l1, l2] = c.r.map((r) => e2(all.get(r[0]), r[1])); w(100, 'AcDb2LineAngularDimension'); wp(13, l2[0]); wp(14, l2[1]); wp(15, l1[0]); wp(16, G.add(pl.m, CAD.Cons.angAt(c, all, vx, pl.m, pl.t))); } /* đường thứ hai trước, đường thứ nhất sau, điểm cung nằm trong góc đang đo: khác đi thì AutoCAD bỏ ràng buộc */
        else { w(100, k === 4 ? 'AcDbRadialDimension' : 'AcDbDiametricDimension'); wp(15, b); w(40, 0); }
      }
    };
    /** Kế hoạch nhóm ràng buộc của một khối: dims = kích thước → { c, v: phụ thuộc giá trị, d: phụ thuộc tham số, b: thân, vr: biến, pr: nút tham số } */
    /** Mã nút, mã phụ thuộc của nhóm ràng buộc trong đồ thị gốc của định nghĩa — khối *U phải dùng lại (AutoCAD tra chéo hai mạng theo mã, sai mã thì báo “Key not found”).
     *  Ghép nút theo cấu trúc: nhãn đầu (loại, đối tượng, điểm) rồi tinh dần theo nhãn các nút nối tới; nút không ghép được nhận mã mới. km: khoá đối tượng → đối tượng của *U */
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
      const names = new Map(), code = (s) => { let v = names.get(s); if (!v) names.set(s, (v = names.size + 1)); return v; }, hist = [];
      for (const L of [A, B]) for (const o of L) o.lab = code(o.lab);
      for (let k = 0; k < 6; k++) { hist.push([new Map(A.map((o) => [o, o.lab])), new Map(B.map((o) => [o, o.lab]))]); const nx = []; for (const L of [A, B]) { const by = new Map(L.map((o) => [o.id, o.lab])); for (const o of L) nx.push([o, code(o.lab + ':' + o.con.map((c) => by.get(c) || 0).sort((a, b) => a - b).join(',') + ':' + (by.get(o.own) || 0))]); } for (const [o, v] of nx) o.lab = v; }
      const to = new Map(), usedA = new Set(); for (const [ha, hb] of hist.slice(1).reverse()) { const by = new Map(); for (const o of A) if (!usedA.has(o)) { const v = ha.get(o); if (!by.has(v)) by.set(v, []); by.get(v).push(o); } for (const o of B) if (!to.has(o)) { const L = by.get(hb.get(o)), x = L && L.shift(); if (x) { to.set(o, x); usedA.add(x); } } }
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
    const consAct = (par, k, m) => { w(100, 'AcDbAssocAction'); wi(90, 2); wi(90, 0); w(330, par); w(360, '0'); wi(90, k); wi(90, m); for (let i = 0; i < 5; i++) wi(90, 0); };
    const emitCons = (q, brh) => {
      netKids.push(q.net);
      const dic = (hh, o, k, v, hard, rx) => { w(0, 'DICTIONARY'); w(5, hh); if (rx) { w(102, '{ACAD_REACTORS'); w(330, o); w(102, '}'); } w(330, o); w(100, 'AcDbDictionary'); if (hard) wi(280, 1); wi(281, 1); w(3, k); w(hard ? 360 : 350, v); };
      dic(q.xd, brh, 'ACAD_ASSOCNETWORK', q.d, true, false); dic(q.d, q.xd, 'ACAD_ASSOCNETWORK', q.net, false, true);
      w(0, 'ACDBASSOCNETWORK'); w(5, q.net); w(102, '{ACAD_REACTORS'); w(330, q.d); w(102, '}'); w(330, q.d); noteCls('ACDBASSOCNETWORK'); consAct(netH, netKids.length, 0);
      w(100, 'AcDbAssocNetwork'); wi(90, 0); const vs = q.vars || [], VI = q.ids && q.ids.vars; let vid = vs.map((o, i) => (VI && VI.get(o.q.n.toUpperCase())) || i + 2); const gid = (VI && q.ids.grp) || 1; if (new Set([gid, ...vid]).size !== vs.length + 1) { let m = Math.max(gid, ...vid); const seen = new Set([gid]); vid = vid.map((v) => { if (seen.has(v)) v = ++m; seen.add(v); return v; }); } /* mã biến phải trùng định nghĩa: lệch thì AutoCAD gán nhầm biến (có khi giải mãi không dứt) */ wi(90, Math.max(gid, ...vid)); wi(90, (q.noGrp ? 0 : 1) + vs.length); if (!q.noGrp) w(360, q.grp); for (const o of vs) w(360, o.vh); wi(90, 0); const dv = vs.length ? depVars(q, vs) : null; if (!q.noGrp) consGroup(q, q.net, gid); vs.forEach((o, i) => emitVar(o.vh, q.net, vid[i], o.q, o.v, dv));
    };
    const full = (v) => { if (typeof v !== 'number' || Number.isInteger(v)) return v; const s = String(v); return s.includes('e') ? v.toFixed(20) : s; }; // đủ chữ số: cắt còn 10 số lẻ thì AutoCAD bỏ ràng buộc làm trơn, tiếp tuyến với elip khi tính lại
    /** Nhóm ràng buộc thứ k của mạng net và các phụ thuộc vào đối tượng */
    const consGroup = (q, net, k0) => {
      const { N } = q; const P = (g) => { for (let i = 0; i < g.length; i += 2) { const c = g[i]; if (g[i + 1] && g[i + 1].id) { wi(c, nid(g[i + 1].id)); continue; } /* số của nút khác */ if (c === 340) { const s = g[i + 1], x = q.dims[+s.slice(1)]; w(340, s[0] === 'V' ? x.v : x.pr ? x.d : '0'); } else if (c >= 60) wi(c, g[i + 1]); else w(c, full(g[i + 1])); } };
      const T = N.nodes.length - 1; w(0, 'ACDBASSOC2DCONSTRAINTGROUP'); w(5, q.grp); w(330, net); noteCls('ACDBASSOC2DCONSTRAINTGROUP'); const dl = (q.dims || []).flatMap((x) => (x.pr ? [x.v, x.d] : [x.v])); const I = q.ids, nid = (i) => (I && i > 0 ? I.n[i] : i); consAct(net, k0, I ? I.dmax : N.deps.length + dl.length); wi(90, 2); wi(70, 0);
      P([10, 0, 20, 0, 30, 0, 10, 1, 20, 0, 30, 0, 10, 0, 20, 1, 30, 0]); w(360, '0'); wi(90, q.dh.length + dl.length); for (const x of [...dl].reverse()) w(360, x); for (const x of q.dh) w(360, x); wi(90, I ? I.max : T); wi(90, 0); wi(90, 0); wi(290, 0); wi(90, T);
      const ord = N.nodes.map((_, i) => i).slice(1); if (I) ord.sort((a, b) => I.n[a] - I.n[b]); // mã nút phải tăng dần: không thì AutoCAD treo khi mở tệp
      for (const i of ord) { w(1, N.nodes[i].cl); wi(90, nid(i)); }
      for (const i of ord) { const n = N.nodes[i]; wi(90, nid(i)); wi(90, n.con.length); for (const c of n.con) wi(90, nid(c)); wi(70, I ? I.st[i] : n.st); if (n.dep != null) w(330, n.dep ? q.dh[n.dep - 1] : '0'); const z = n.g.length - 2; P(I && z > 0 && n.g[z] === 90 && n.g[z + 1] > 0 ? [...n.g.slice(0, z + 1), nid(n.g[z + 1])] : n.g); }
      N.deps.forEach((p, i) => {
        const near = (s) => { for (let k = i + s; k >= 0 && k < N.deps.length; k += s) if (N.deps[k].e === p.e && N.deps[k].kid === p.kid) return q.dh[k]; return '0'; };
        w(0, 'ACDBASSOCGEOMDEPENDENCY'); w(5, q.dh[i]); w(330, q.grp); noteCls('ACDBASSOCGEOMDEPENDENCY'); w(100, 'AcDbAssocDependency'); wi(90, 2); wi(90, 0); for (let k = 0; k < 4; k++) wi(290, 1); wi(90, -10000); w(330, refH.get(p.e)); wi(290, p.kh ? 1 : 0); if (p.kh) { w(1, 'AcDbImpBlockRefPathObjectId'); wi(90, 0); wi(91, 2); for (const x of [refH.get(p.e), p.kh]) { wi(281, 0); wi(280, 1); w(332, x); } } w(330, near(-1)); w(330, near(1)); w(360, '0'); wi(90, I ? I.dep[i] : i + 1);
        w(100, 'AcDbAssocGeomDependency'); wi(90, 0); wi(290, 1); w(1, p.sub ? 'AcDbAssocSimplePersSubentId' : p.seg ? 'AcDbAssocEdgePersSubentId' : 'AcDbAssocSingleEdgePersSubentId'); if (p.sub) { wi(90, 1); wi(90, p.sub[0]); wi(90, p.sub[1]); wi(290, 0); } else if (p.seg) { wi(90, 0); const vq = consVid.get(p.ke || p.e) || []; wi(90, vq[p.seg[0] - 1] || p.seg[0]); wi(90, vq[p.seg[1] - 1] || p.seg[1]); } wi(290, 0);
      });
      let di = N.deps.length; const depHead = (t, hh, f, to, body, near) => { w(0, t); w(5, hh); w(330, q.grp); noteCls(t); w(100, 'AcDbAssocDependency'); wi(90, 2); wi(90, 0); for (const b of f) wi(290, b); wi(90, 0); w(330, to); wi(290, 0); w(330, near[0]); w(330, near[1]); w(360, body); wi(90, I ? I.dim[q.dims.indexOf(cx)][1] : ++di); }; let cx = null;
      for (const x of q.dims || []) { cx = x;
        valueDep(x.v, q.grp, x.vr, x.c.v, I ? I.dim[q.dims.indexOf(x)][0] : ++di, q.dv ? rx0(q.dv, { h: x.v, to: x.vr }) : ['0', '0']);
        if (!x.pr) continue; const L = x.pr.rx, i = L.indexOf(x.d);
        const own = x.pr.dim; depHead('ACDBASSOCDEPENDENCY', x.d, own ? [0, 1, 1, 1] : [0, 1, 0, 1], x.pr.h, x.b, [L[i - 1] || '0', L[i + 1] || '0']);
        const bt = own ? 'ASSOCDIMDEPENDENCYBODY' : 'BLOCKPARAMDEPENDENCYBODY'; w(0, bt); w(5, x.b); w(330, x.d); noteCls(bt); w(100, 'AcDbAssocDependencyBody'); wi(90, 1); w(100, 'AcDbImpAssocDimDependencyBodyBase'); wi(90, 1); w(1, own ? cdText(x.c) : clean(x.c.n + '=' + G.fmt(x.c.v, 8))); w(100, own ? 'AcDbAssocDimDependencyBody' : 'AcDbBlockParameterDependencyBody'); wi(90, own ? 1 : 0);
      }
    };
    /* XCLIP: từ điển mở rộng của INSERT → ACAD_FILTER → SPATIAL → SPATIAL_FILTER. Đỉnh ghi theo toạ độ khối nên ma trận đưa về khối là đơn vị */
    const xdOwn = new Map(); // từ điển mở rộng đã có (khối động) → từ điển ACAD_FILTER
    const xdClip = (xdh) => { const q = xdOwn.get(xdh); if (q) { w(3, 'ACAD_FILTER'); w(360, q); } };
    const emitClip = (e, ih, xdh, own) => {
      const X = CAD.XClip, C = e.clip, P = C.pts; const fd = xdOwn.get(xdh), sf = H(), vx = C.inv ? H() : null, xr = C.inv ? H() : null;
      const own1 = (o) => { w(102, '{ACAD_REACTORS'); w(330, o); w(102, '}'); w(330, o); }; const dic = (h1, o, k, v, rx) => { w(0, 'DICTIONARY'); w(5, h1); if (rx) own1(o); else w(330, o); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); w(3, k); w(360, v); };
      const rect = P.length === 4 && [0, 1].every((s) => { const h = (a, b) => Math.abs(P[a].y - P[b].y) < 1e-12 * (1 + Math.abs(P[a].y)), v = (a, b) => Math.abs(P[a].x - P[b].x) < 1e-12 * (1 + Math.abs(P[a].x)); return s ? h(0, 1) && v(1, 2) && h(2, 3) && v(3, 0) : true; });
      const own2 = rect ? [P[0], P[2]] : P; let pts = own2;
      if (C.inv) { const blk = doc.blocks[String(e.name).toUpperCase()]; let b = G.bboxEmpty(); if (blk) { const z = E.bbox({ type: 'insert', name: e.name, p: blk.base || { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }, doc); if (G.bboxValid(z)) b = z; } pts = X.keyhole(P, b); }
      if (own) dic(xdh, ih, 'ACAD_FILTER', fd, false); dic(fd, xdh, 'SPATIAL', sf, true);
      w(0, 'SPATIAL_FILTER'); w(5, sf); if (vx) { w(102, '{ACAD_XDICTIONARY'); w(360, vx); w(102, '}'); } own1(fd); noteCls('SPATIAL_FILTER'); w(100, 'AcDbFilter'); w(100, 'AcDbSpatialFilter');
      wi(70, pts.length); for (const p of pts) { w(10, p.x); w(20, p.y); } w(210, 0); w(220, 0); w(230, 1); w(11, 0); w(21, 0); w(31, 0); wi(71, C.off ? 0 : 1);
      const [f, k] = C.fb || [null, null]; wi(72, f == null ? 0 : 1); if (f != null) w(40, f); wi(73, k == null ? 0 : 1); if (k != null) w(41, k);
      for (let i = 0; i < 2; i++) for (const v of [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]) w(40, v);
      if (vx) { // cắt đảo: đường cắt thật nằm ở XRECORD khứ hồi
        dic(vx, sf, 'ACAD_XREC_ROUNDTRIP', xr, false); w(0, 'XRECORD'); w(5, xr); own1(vx); w(100, 'AcDbXrecord'); wi(280, 1);
        for (const [n, L] of [['ACAD_INVERTEDCLIP_ROUNDTRIP', own2], ['ACAD_INVERTEDCLIP_ROUNDTRIP_COMPARE', pts]]) { w(102, n); for (const p of L) { w(10, p.x); w(20, p.y); w(30, 0); } }
      }
    };
    const vidOf = (e) => { const q = (curVid && e.bk && curVid[e.bk]) || consVid.get(e); return q && q.length === e.pts.length ? q : null; };
    let curRe = null, curVid = null; let curEntH = null, curHide = null; // đang ghi định nghĩa khối động: đối tượng → handle, đối tượng ẩn ở trạng thái hiển thị mặc định
    const trCode = (t) => 0x02000000 | Math.floor(255 * (100 - Math.max(0, Math.min(90, t))) / 100 + 1e-9); // như AutoCAD: 255 = đục hẳn
    /* Khối động: mỗi đối tượng của định nghĩa mang một số (e.et), đối tượng tương ứng ở khối *U mang cùng số (EED AcDbBlockRepETag).
     * Thiếu dấu này thì AutoCAD đổi được giá trị tham số nhưng không đổi hình của tham chiếu */
    let tagE = null, tagW = null; const tagOut = () => { if (tagW) { w(1001, 'AcDbBlockRepETag'); wi(1070, 1); wi(1071, tagW[0]); w(1005, tagW[1]); if (tagW[2]) { w(1001, 'AcDbBlockArrayActionTag'); wi(1070, 1); arrAny = true; } tagW = null; dynAny = true; } }; // bản sao của hành động mảng phải có dấu riêng: thiếu thì AutoCAD báo giá trị không hợp lệ khi đổi
    let cstAny = false; const cstSet = new Set(); const cstTag = () => { cstAny = true; w(1001, 'ACAD_BCONSTRUCTION'); wi(1070, 1); }; // hình dựng: chỉ hiện trong Block Editor của AutoCAD
    const writeTagged = (e, owner, on, lay) => { tagE = on && Number.isInteger(e.et) ? e : null; writeEnt(e, owner, false, lay); if (cstSet.has(e)) cstTag(); tagOut(); tagE = null; };
    const common = (type, e, owner, paper, lay, xdh) => {
      tagOut();
      w(0, type); let hh = preH.get(e); if (hh) preH.delete(e); else hh = H(); w(5, hh); imgHH = hh; if (lovVp.has(e)) lovVp.set(e, hh);
      if (curEntH && !curEntH.has(e)) curEntH.set(e, hh); if (tagE === e) { tagW = [e.et, hh, /#\d+$/.test(e.bk || '')]; tagE = null; }
      const rs = curRe && curRe.has(e) ? [...(reactors.get(e) || []), ...curRe.get(e)] : reactors.get(e); if (rs) { w(102, '{ACAD_REACTORS'); for (const r of rs) w(330, r); w(102, '}'); } // mặt cắt liên kết với đối tượng này
      if (xdh) { w(102, '{ACAD_XDICTIONARY'); w(360, xdh); w(102, '}'); }
      w(330, owner); w(100, 'AcDbEntity'); if (paper) wi(67, 1);
      const ln = lay || e.layer || '0'; noteLayer(ln); w(8, cln(ln));
      if (e.lt && e.lt !== 'BYLAYER') { noteLt(e.lt); w(6, LT_NAME(e.lt)); }
      if (e.color === 'BYBLOCK') wi(62, 0);
      else if (typeof e.color === 'number') wi(62, e.color);
      else if (typeof e.color === 'string' && e.color[0] === '#') { wi(62, nearestAci(e.color)); wi(420, hexInt(e.color)); }
      if (e.lw === -2) wi(370, -2); else if (typeof e.lw === 'number' && e.lw >= 0) wi(370, lwCode(e.lw));
      if (e.tr === 'BYBLOCK') wi(440, 0x01000000); else if (e.tr != null) wi(440, trCode(e.tr)); // độ trong suốt
      if (e.lts > 0 && e.lts !== 1) w(48, e.lts); // tỉ lệ nét riêng
      if (curHide && curHide.has(e)) wi(60, 1); // ẩn ở trạng thái hiển thị mặc định của khối động
      return hh;
    };
    const vportRec = (e, owner, id, c, wd, ht, vc, vh, locked, clipH) => {
      // góc xoay (VIEWTWIST, mã 51): tâm nhìn 12/22 tính trong hệ toạ độ hiển thị (DCS) = WCS quay theo góc xoay
      const tw = e.twist || 0; const dc = tw ? { x: Math.cos(tw) * vc.x - Math.sin(tw) * vc.y, y: Math.sin(tw) * vc.x + Math.cos(tw) * vc.y } : vc;
      common('VIEWPORT', e, owner, true); w(100, 'AcDbViewport'); wp(10, c); w(40, wd); w(41, ht); wi(68, id); wi(69, id);
      w(12, dc.x); w(22, dc.y); w(13, 0); w(23, 0); w(14, 10); w(24, 10); w(15, 10); w(25, 10);
      w(16, 0); w(26, 0); w(36, 1); w(17, 0); w(27, 0); w(37, 0); w(42, 50); w(43, 0); w(44, 0); w(45, vh); w(50, 0); w(51, G.deg(tw));
      wi(72, 1000);
      for (const n of e.frz || []) { const lh = layerH.get(String(n).toUpperCase()); if (lh) w(331, lh); } // layer đóng băng trong khung nhìn
      wi(90, (locked ? 16384 : 0) | (clipH ? 65536 : 0)); if (clipH) w(340, clipH); w(1, ''); wi(281, 0); wi(71, 1); wi(74, 0);
      w(110, 0); w(120, 0); w(130, 0); w(111, 1); w(121, 0); w(131, 0); w(112, 0); w(122, 0); w(132, 0); wi(79, 0); w(146, 0); wi(170, 0);
    };
    const writeOverallVp = (lo, owner) => {
      const L = lo.L; const c = { x: L.w / 2, y: L.h / 2 };
      vportRec(sheetOf(L), owner, 1, c, L.w * 1.05, L.h * 1.05, c, L.h * 1.05, false);
    };
    const writeEnt = (e, owner, paper, lay) => {
      switch (e.type) {
        case 'line': common('LINE', e, owner, paper, lay); w(100, 'AcDbLine'); wp(10, e.p1, zOf(e)); wp(11, e.p2, zOf(e, 1)); break;
        case 'circle': common('CIRCLE', e, owner, paper, lay); w(100, 'AcDbCircle'); wp(10, e.c, zOf(e)); w(40, e.r); break;
        case 'arc': common('ARC', e, owner, paper, lay); w(100, 'AcDbCircle'); wp(10, e.c, zOf(e)); w(40, e.r); w(100, 'AcDbArc'); w(50, G.deg(G.normAng(e.a1))); w(51, G.deg(G.normAng(e.a2))); break;
        case 'pline':
          { const LD = CAD.Native.leader(e);
          if (LD) { // đọc từ LEADER: ghi lại đường dẫn (mũi tên theo kiểu kích thước + biến ghi đè)
            const t = ldrAnn.get(e) || null, v3 = (c, q) => { w(c, q.x); w(c + 10, q.y); w(c + 20, 0); };
            common('LEADER', e, owner, paper, lay); w(100, 'AcDbLeader'); w(3, dsNameOf(LD)); wi(71, LD.arr); wi(72, LD.path); wi(73, t ? (t.type === 'insert' ? 2 : t.type === 'fcf' ? 1 : 0) : 3); wi(74, LD.hk); wi(75, 0); w(40, LD.th || 0); w(41, LD.tw || 0); wi(76, e.pts.length);
            e.pts.forEach((q, i) => wp(10, q, zAt(e, i, e.pts.length))); if (t) w(340, refOf(t)); w(210, 0); w(220, 0); w(230, LD.nz || 1); v3(211, LD.xd); v3(212, LD.io); v3(213, LD.ep);
            E.dimXdata(LD, w, wi, (n) => { const b = n && brByName.get(U(n)); return b ? b.h : null; }); break;
          } }
          if (zOn && e.zv && e.zv.length === e.pts.length) { // nghiêng theo Z: đa tuyến 3D
            const ph = common('POLYLINE', e, owner, paper, lay); w(100, 'AcDb3dPolyline'); wi(66, 1); w(10, 0); w(20, 0); w(30, 0); wi(70, 8 | (e.closed ? 1 : 0)); const o = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, lts: e.lts, ...(e.tr != null ? { tr: e.tr } : {}) };
            e.pts.forEach((p, i) => { common('VERTEX', { ...o }, ph, paper, lay); w(100, 'AcDbVertex'); w(100, 'AcDb3dPolylineVertex'); wp(10, p, e.zv[i]); wi(70, 32); });
            w(0, 'SEQEND'); w(5, H()); w(330, ph); w(100, 'AcDbEntity'); if (paper) wi(67, 1); w(8, cln(lay || e.layer || '0')); break;
          }
          const cv = e.crv && !vidOf(e) ? CAD.Curves.frameOf(e) : null;
          if (cv) { // đã làm cong bằng PEDIT Fit / Spline: đa tuyến kiểu cũ như AutoCAD
            const ph = common('POLYLINE', e, owner, paper, lay); w(100, 'AcDb2dPolyline'); wi(66, 1); w(10, 0); w(20, 0); w(30, zOf(e)); wi(70, (e.closed ? 1 : 0) | (cv.k === 'fit' ? 2 : 4) | (e.ltgen ? 128 : 0));
            const V = CAD.Curves.heavyVerts(e, cv); if (cv.pts[0].sw > 0 || cv.pts[0].ew > 0) { w(40, cv.pts[0].sw || 0); w(41, cv.pts[0].ew || 0); } if (cv.k === 'spl') wi(75, cv.t);
            const o = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, lts: e.lts, ...(e.tr != null ? { tr: e.tr } : {}) };
            for (const [p, f] of V) { common('VERTEX', { ...o }, ph, paper, lay); w(100, 'AcDbVertex'); w(100, 'AcDb2dVertex'); w(10, p.x); w(20, p.y); w(30, zOf(e)); w(40, p.sw > 0 ? p.sw : 0); w(41, p.ew > 0 ? p.ew : 0); if (p.b) w(42, p.b); if (f) wi(70, f); if (f & 2) w(50, G.deg(p.tn)); }
            w(0, 'SEQEND'); w(5, H()); w(330, ph); w(100, 'AcDbEntity'); if (paper) wi(67, 1); w(8, cln(lay || e.layer || '0'));
            break;
          }
          const vx = opts && opts.vidRt && vidOf(e) ? H() : null; // DWG ≤ 2007: mã đỉnh cất ở XRECORD khứ hồi (như AutoCAD)
          const ph = common('LWPOLYLINE', e, owner, paper, lay, vx); if (vx) { const ids = vidOf(e).slice(); dynObjQ.push(() => {
            const xh = H(); w(0, 'DICTIONARY'); w(5, vx); w(330, ph); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1); w(3, 'ACAD_XREC_ROUNDTRIP'); w(360, xh);
            w(0, 'XRECORD'); w(5, xh); w(102, '{ACAD_REACTORS'); w(330, vx); w(102, '}'); w(330, vx); w(100, 'AcDbXrecord'); wi(280, 1); w(102, 'VERTEXIDENTIFIER');
            const L = [ids.length + 1, ...ids].map((v) => [0, 8, 16, 24].map((s) => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')); for (let i = 0; i < L.length; i += 31) w(310, L.slice(i, i + 31).join('').toUpperCase());
          }); }
          w(100, 'AcDbPolyline'); wi(90, e.pts.length); wi(70, (e.closed ? 1 : 0) | (e.ltgen ? 128 : 0)); const gw = E.PW.global(e); if (gw != null) w(43, gw); if (zOf(e)) w(38, zOf(e)); // bề rộng chung (43) hoặc từng cạnh (40, 41)
          { const vid = vidOf(e); e.pts.forEach((p, i) => { w(10, p.x); w(20, p.y); if (gw == null) { w(40, p.sw > 0 ? p.sw : 0); w(41, p.ew > 0 ? p.ew : 0); } if (p.b) w(42, p.b); if (vid) wi(91, vid[i]); }); } // mã đỉnh cho ràng buộc hình học
          break;
        case 'point': common('POINT', e, owner, paper, lay); w(100, 'AcDbPoint'); wp(10, e.p, zOf(e)); break;
        case 'region': { // vùng: hình ACIS (SAB) nằm ở section ACDSDATA theo handle
          if (!CAD.ACIS || !e.loops || !e.loops.length) break;
          const hh = common('REGION', e, owner, paper, lay); w(100, 'AcDbModelerGeometry'); wi(290, 0); w(2, '{00000000-0000-0000-0000-000000000000}');
          acds.push([hh, CAD.ACIS.sabOf(e)]); break;
        }
        case 'mleader': { common('MULTILEADER', e, owner, paper, lay, brkXd(e)); w(100, 'AcDbMLeader'); for (const [c, v] of CAD.MLeader.toRec(e, mlR)) if (rawIsI(c)) wi(c, v); else w(c, typeof v === 'string' ? clean(v) : v); w(1001, 'ACAD_MLEADERVER'); wi(1070, 2); break; }
        case 'image': {
          const P3 = (c, p, z) => { w(c, p.x); w(c + 10, p.y); w(c + 20, z); }, z3 = zOn && e.z3 ? e.z3 : [zOf(e), 0, 0], k = [e.path, e.px.x, e.px.y, e.ps, e.un].join('\x01'); let D = imgD.get(k); if (!D) { D = { h: H(), e, rs: [] }; imgD.set(k, D); } const rh = H(), full = !(e.clip && e.clip.length >= 2);
          const cl = full ? [{ x: -0.5, y: -0.5 }, { x: e.px.x - 0.5, y: e.px.y - 0.5 }] : e.clip, C = cl.length === 2 ? cl : [...cl, cl[0]]; imgHH = null; common('IMAGE', e, owner, paper, lay); D.rs.push([rh, preH0()]); w(100, 'AcDbRasterImage'); wi(90, 0); P3(10, e.p, z3[0]); P3(11, e.u, z3[1]); P3(12, e.v, z3[2]); w(13, e.px.x); w(23, e.px.y); w(340, D.h);
          wi(70, e.fl == null ? 7 : e.fl); wi(280, full ? 0 : e.con ? 1 : 0); wi(281, e.br == null ? 50 : e.br); wi(282, e.cn == null ? 50 : e.cn); wi(283, e.fd || 0); wi(290, e.inv ? 1 : 0); w(360, rh); wi(71, C.length === 2 ? 1 : 2); wi(91, C.length); for (const p of C) { w(14, p.x); w(24, p.y); } break;
        }
        case 'ellipse': {
          const full = CAD.Curves.eFull(e);
          if (e.tz) { // nằm trên mặt phẳng nghiêng: ghi lại CIRCLE / ARC / ELLIPSE với pháp tuyến thật
            const Q = CAD.Curves.eTo3(e), v3 = (c, p) => { w(c, p.x); w(c + 10, p.y); w(c + 20, p.z); }, dt = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
            if (Q.r) { common(Q.full ? 'CIRCLE' : 'ARC', e, owner, paper, lay); w(100, 'AcDbCircle'); v3(10, { x: dt(Q.C, Q.O.ax), y: dt(Q.C, Q.O.ay), z: dt(Q.C, Q.n) }); w(40, Q.r); v3(210, Q.n); if (!Q.full) { w(100, 'AcDbArc'); w(50, G.deg(G.normAng(Q.a1))); w(51, G.deg(G.normAng(Q.a2))); } break; }
            common('ELLIPSE', e, owner, paper, lay); w(100, 'AcDbEllipse'); v3(10, Q.C); v3(11, Q.maj); v3(210, Q.n); w(40, Q.ratio); const t1 = Q.full ? 0 : G.normAng(Q.t1); let t2 = Q.full ? Math.PI * 2 : G.normAng(Q.t2); if (!Q.full && t2 <= t1) t2 += Math.PI * 2; w(41, t1); w(42, t2); break;
          }
          common('ELLIPSE', e, owner, paper, lay); w(100, 'AcDbEllipse'); wp(10, e.c, zOf(e)); wp(11, e.maj); w(210, 0); w(220, 0); w(230, 1); w(40, e.ratio);
          const t1 = full ? 0 : G.normAng(e.t1); let t2 = full ? Math.PI * 2 : G.normAng(e.t2); if (!full && t2 <= t1) t2 += Math.PI * 2;
          w(41, t1); w(42, t2); break;
        }
        case 'spline': {
          // spline kín tuần hoàn → dạng kẹp hai đầu tương đương (AutoCAD đọc chắc chắn); điểm đi qua & dạng gốc giữ trong XDATA
          const CV = CAD.Curves; const [u0, u1] = CV.sDom(e); const S = e.periodic ? CV.subSpline(e, u0, u1) : e;
          const rat = !!(S.w && S.w.some((x) => Math.abs(x - 1) > 1e-12)); const closed = CV.sClosedGeom(e);
          common('SPLINE', e, owner, paper, lay); w(100, 'AcDbSpline'); const tilt = zOn && e.zv && e.zv.length === S.ctrl.length; if (!tilt) { w(210, 0); w(220, 0); w(230, 1); } // nghiêng theo Z: không còn phẳng
          const F = !tilt && e.kp != null && e.fit && !rat && S.deg === 3 && (e.kp === 0 || (opts && opts.fitKp && !e.closed)) && !(e.closed && !e.t0 && !e.t1) ? (e.closed ? [...e.fit, e.fit[0]] : e.fit) : null, tv = (c, t) => { w(c, t.x); w(c + 10, t.y); w(c + 20, 0); }; // điểm đi qua, tiếp tuyến: AutoCAD sửa tiếp được. AutoCAD dựng lại hình từ các điểm này (DXF: luôn theo dây cung): chỉ ghi khi hình không đổi
          wi(70, (tilt ? 0 : 8) | (rat ? 4 : 0) | (closed && !e.periodic ? 1 : 0) | (F ? 1024 | [32, 64, 128][e.kp] : 0)); wi(71, S.deg); wi(72, S.knots.length); wi(73, S.ctrl.length); wi(74, F ? F.length : 0);
          w(42, F ? 1e-9 : 1e-10); w(43, 1e-10);
          if (F) { w(44, 1e-10); const t0 = e.t0 || (e.closed ? e.t1 : null), t1 = e.t1 || (e.closed ? t0 : null); if (t0) tv(12, t0); if (t1) tv(13, t1); }
          for (const k of S.knots) w(40, k);
          if (rat) for (const x of S.w) w(41, x);
          S.ctrl.forEach((q, i) => wp(10, q, zAt(e, i, S.ctrl.length)));
          if (F) F.forEach((q, i) => wp(11, q, zAt(e, i, F.length)));
          if ((e.fit && !(F && !e.closed)) || e.periodic) { const g = {}; for (const k of ['type', 'deg', 'knots', 'ctrl', 'w', 'fit', 'closed', 'periodic', 'kp', 't0', 't1']) if (e[k] !== undefined) g[k] = e[k]; xd({ t: 'curve', e: g }); }
          break;
        }
        case 'solid': { common('SOLID', e, owner, paper, lay); w(100, 'AcDbTrace'); const p = e.pts, z = zOf(e); wp(10, p[0], z); wp(11, p[1], z); wp(12, p[2], z); wp(13, p[3] || p[2], z); break; }
        case 'text': {
          if (e.sk) e = E.unsk(Object.assign({}, e)); const lines = E.textLines(e); const ha = e.ha || 0, va = e.va || 0; const N = CAD.Native.mtext(e, doc);
          if (N) { // đọc từ MTEXT: giữ định dạng, bề rộng khung, giãn dòng, nền che, cột
            common('MTEXT', e, owner, paper, lay); w(100, 'AcDbMText'); wp(10, e.p, zOf(e)); w(40, e.h); w(41, N.w || 0); if (N.rh) w(46, N.rh); const bw = E.backward(e) ? -1 : 1;
            const row = va === 3 ? 0 : va === 2 ? 1 : 2, att = row * 3 + Math.min(2, ha) + 1, xd0 = { x: bw * Math.cos(e.rot || 0), y: bw * Math.sin(e.rot || 0) }; wi(71, att); wi(72, N.dir || 1);
            let s = N.s; while (s.length > 250) { let n = 250; if (/[\uD800-\uDBFF]/.test(s[n - 1])) n--; w(3, s.slice(0, n)); s = s.slice(n); } w(1, s); w(7, stName(e)); if (bw < 0) wp(210, { x: 0, y: 0 }, -1); wp(11, xd0); wi(73, N.ls || 1); w(44, N.lsf || 1);
            if (N.bg) { wi(90, N.bg.f); wi(63, N.bg.tc != null ? nearestAci('#' + N.bg.tc.toString(16).padStart(6, '0')) : N.bg.c == null ? 256 : N.bg.c); if (N.bg.tc != null) wi(421, N.bg.tc); w(45, N.bg.s || 1.5); if (N.bg.tr) wi(441, N.bg.tr); }
            if (N.col) { const c = N.col; w(101, 'Embedded Object'); wi(70, att); wp(10, xd0); wp(11, e.p); w(40, N.w || 0); w(41, c.H || 0); w(42, 0); w(43, 0); wi(71, c.t); wi(72, c.n); w(44, c.w); w(45, c.g); wi(73, c.a); wi(74, c.f); for (const x of c.h || []) w(46, x); }
            break;
          }
          if (lines.length > 1) { // MTEXT
            common('MTEXT', e, owner, paper, lay); w(100, 'AcDbMText'); wp(10, e.p, zOf(e)); w(40, e.h); w(41, 0);
            const row = va === 3 ? 0 : va === 2 ? 1 : 2; wi(71, row * 3 + Math.min(2, ha) + 1); wi(72, 1);
            let s = lines.map(clean).join('\\P'); while (s.length > 250) { w(3, s.slice(0, 250)); s = s.slice(250); } w(1, s);
            { const bw = E.backward(e) ? -1 : 1; w(11, bw * Math.cos(e.rot || 0)); w(21, bw * Math.sin(e.rot || 0)); w(31, 0); w(7, stName(e)); if (bw < 0) wp(210, { x: 0, y: 0 }, -1); } // soi gương: pháp tuyến ngược
            break;
          }
          common('TEXT', e, owner, paper, lay); w(100, 'AcDbText'); wp(10, e.p, zOf(e)); w(40, e.h); w(1, clean(e.text));
          { const q = genW(e, stName(e)); if (q.rot) w(50, G.deg(q.rot)); if (e.wf && e.wf !== 1) w(41, e.wf); if (e.ob) w(51, CAD.E.ob360(e.ob)); w(7, stName(e)); if (q.g) wi(71, q.g); }
          if (ha) wi(72, ha); if (ha || va) wp(11, e.p, zOf(e));
          w(100, 'AcDbText'); if (va) wi(73, va);
          break;
        }
        case 'attdef': {
          if (isML(e, e.def)) {
            if (!MLSPLIT) {
              common('ATTDEF', e, owner, paper, lay); mlMain(e); w(100, 'AcDbAttributeDefinition'); wi(280, 0); w(3, clean(e.prompt || '')); w(2, clean(e.tag || 'TAG'));
              wi(70, (e.hidden ? 1 : 0) | (e.constant ? 2 : 0)); wi(74, 3); wi(280, 0); mlEmb(e, e.def, true, e.mw); break;
            }
          }
          common('ATTDEF', e, owner, paper, lay); w(100, 'AcDbText'); wp(10, e.p); w(40, e.h || 2.5); w(1, clean(flat(e.def)));
          { const q = genW(e, stName(e)); if (q.rot) w(50, G.deg(q.rot)); if (e.wf && e.wf !== 1) w(41, e.wf); if (e.ob) w(51, CAD.E.ob360(e.ob)); w(7, stName(e)); if (q.g) wi(71, q.g); }
          if (e.ha) wi(72, e.ha); if (e.ha || e.va) wp(11, e.p);
          w(100, 'AcDbAttributeDefinition'); wi(280, 0); w(3, clean(e.prompt || '')); w(2, clean(e.tag || 'TAG')); wi(70, (e.hidden ? 1 : 0) | (e.constant ? 2 : 0)); if (e.va) wi(74, e.va); wi(280, 0);
          if (isML(e, e.def)) xd({ t: 'ml', v: String(e.def || '') });
          break;
        }
        case 'insert': {
          let nat = NI.out.get(e); if (!nat && (e.mln || e.ole)) { const q = e.mln ? CAD.Native.mline(e, doc) : null, o = !q && e.ole ? CAD.Native.ole(e, doc) : null; if (q || o) nat = q ? { mln: q } : { ole: o }; } // bản chép trong khối *U
          if (nat && nat.mln) {
            const q = nat.mln, S1 = mlStyle(q.st), nl = q.v[0].e.length; common('MLINE', e, owner, paper, lay); w(100, 'AcDbMline'); w(2, S1.n); w(340, S1.h); w(40, q.sc); wi(70, q.just); wi(71, q.oc | 1); wi(72, q.v.length); wi(73, nl); wp(10, q.v[0].p); w(210, 0); w(220, 0); w(230, 1);
            for (const V of q.v) { wp(11, V.p); wp(12, V.d); wp(13, V.m); for (const L1 of V.e) { wi(74, L1.length); for (const x of L1) w(41, x); wi(75, 0); } } break;
          }
          if (nat && nat.ole) {
            const o = nat.ole; common('OLE2FRAME', e, owner, paper, lay); w(100, 'AcDbOle2Frame'); wi(70, o.f); w(3, 'OLE'); wp(10, o.a, o.z); wp(11, o.b, o.z); wi(71, o.m); wi(72, paper ? 1 : 0); wi(73, 0); wi(90, o.hex.length / 2);
            for (let i = 0; i < o.hex.length; i += 254) w(310, o.hex.slice(i, i + 254)); w(1, 'OLE'); if (o.x) { w(1001, 'ACAD'); for (const [c, v] of o.x) (c === 1070 || c === 1071 ? wi : w)(c, v); } break;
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
          if (kidDeps.has(e)) linkKids(e, brByName.get(String(bname).toUpperCase()), blk);
          const ats = B.attribs(e, doc);
          const clp = e.clip && e.clip.pts && e.clip.pts.length >= 3, clOwn = clp && !xdh; if (clp) { if (!xdh) xdh = H(); xdOwn.set(xdh, H()); }
          const ih = common('INSERT', e, owner, paper, lay, xdh); if (clp) dynObjQ.push(() => emitClip(e, ih, xdh, clOwn));
          if (rawQ) dynObjQ.push(() => rawQ(ih)); else if (xdh && !clOwn) { const P = dp, defH = brByName.get(String(blk.name).toUpperCase()).h; dynObjQ.push(() => dynEmitIns(P, e, ih, xdh, defH)); } w(100, 'AcDbBlockReference'); if (ats.length) wi(66, 1); w(2, bname); wp(10, e.p, zOf(e));
          w(41, e.sx == null ? 1 : e.sx); w(42, e.sy == null ? 1 : e.sy); w(43, zOn || (e.clip && e.clip.fb) ? Math.abs(e.sx) || 1 : 1); w(50, G.deg(e.rot || 0));
          if (dyn && !rOwn) xd({ t: 'dyn', name: blk.name, v: e.dyn || {} });
          if (ats.length) {
            for (const { a, t } of ats) {
              if (isML(a, t.text) && !MLSPLIT) {
                common('ATTRIB', t, ih, paper, null); mlMain(t); w(100, 'AcDbAttribute'); wi(280, 0); w(2, clean(a.tag || 'TAG')); wi(70, a.hidden ? 1 : 0); wi(74, 3); wi(280, 0);
                mlEmb(t, t.text, false, a.mw ? a.mw * t.h / (a.h || 2.5) : 0); continue;
              }
              common('ATTRIB', t, ih, paper, null); w(100, 'AcDbText'); wp(10, t.p); w(40, t.h); w(1, clean(flat(t.text)));
              const sn = stName(t.style ? t : a), q = genW(t, sn); if (q.rot) w(50, G.deg(q.rot)); if (t.wf && t.wf !== 1) w(41, t.wf); if (t.ob) w(51, CAD.E.ob360(t.ob)); w(7, sn); if (q.g) wi(71, q.g);
              if (t.ha) wi(72, t.ha); if (t.ha || t.va) wp(11, t.p);
              w(100, 'AcDbAttribute'); wi(280, 0); w(2, clean(a.tag || 'TAG')); wi(70, a.hidden ? 1 : 0); if (t.va) wi(74, t.va); wi(280, 0);
              if (isML(a, t.text)) xd({ t: 'ml', v: String(t.text || '') });
            }
            w(0, 'SEQEND'); w(5, H()); w(330, ih); w(100, 'AcDbEntity'); if (paper) wi(67, 1); w(8, cln(lay || e.layer || '0'));
          }
          break;
        }
        case 'hatch': {
          if (e.wipe) { // vùng che → WIPEOUT như AutoCAD: khung vuông 1×1 (U, V = cạnh), đường cắt theo toạ độ điểm ảnh (gốc ở tâm điểm ảnh góc trên trái)
            const l = e.loops && e.loops[0]; if (!l || l.length < 3) break;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of l) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
            const sz = Math.max(x1 - x0, y1 - y0); if (!(sz > 0) || !isFinite(sz)) break;
            common('WIPEOUT', e, owner, paper, lay); w(100, 'AcDbWipeout'); wi(90, 0); // (AutoCAD chỉ ghi một dấu lớp)
            w(10, x0); w(20, y0); w(30, 0); w(11, sz); w(21, 0); w(31, 0); w(12, 0); w(22, sz); w(32, 0); w(13, 1); w(23, 1);
            w(340, '0'); wi(70, 7); wi(280, 1); wi(281, 50); wi(282, 50); wi(283, 0); wi(290, 0); w(360, '0'); wi(71, 2); wi(91, l.length + 1);
            for (const p of [...l, l[0]]) { w(14, (p.x - x0) / sz - 0.5); w(24, 0.5 - (p.y - y0) / sz); } // khép kín: lặp đỉnh đầu như AutoCAD
            nWipe++;
            break;
          }
          const HT = CAD.Hatch; const P = HT.isSolid(e) ? null : HT.patOf(e); const solid = !P || !P.f;
          common('HATCH', e, owner, paper, lay); w(100, 'AcDbHatch'); wp(10, { x: 0, y: 0 }, zOf(e)); w(210, 0); w(220, 0); w(230, 1);
          const nat = hatchNat.get(e);
          w(2, solid ? 'SOLID' : String(e.pat).toUpperCase()); wi(70, solid ? 1 : 0); wi(71, nat ? 1 : 0); wi(91, e.loops.length);
          const RL = e.isl || e.loops.length <= 400 ? HT.roles(e.loops) : e.loops.map((_, i) => (i ? 0 : 1)); // vai trò của vòng: AutoCAD cần đúng cờ này để tô Outer / Ignore
          let derived = false; // có vòng dò ra (cờ 92 bit 4) → mới có kích thước điểm ảnh 47 (AutoCAD đọc theo đúng điều kiện này)
          e.loops.forEach((l, i) => {
            const src = nat ? nat[i] : []; const srcH = src.map((o) => refH.get(o)).filter(Boolean);
            const ext = HT.isText(l) ? 8 | (l[0].f & 1 ? 1 : HT.effLoops(e).includes(l) ? 16 : 128) : RL[i];
            if (!srcH.length || HT.isText(l) || (src.length === 1 && src[0].type === 'pline')) { // vòng dạng đa tuyến
              if (srcH.length) derived = true; wi(92, ext | 2 | (srcH.length ? 4 : 0)); wi(72, l.some((p) => p.b) ? 1 : 0); wi(73, 1); wi(93, l.length);
              for (const p of l) { w(10, p.x); w(20, p.y); if (l.some((q) => q.b)) w(42, p.b || 0); }
            } else { // vòng dạng cạnh (đoạn/cung) như AutoCAD ghi khi biên gồm nhiều đối tượng
              const eg = edgesOf(l); derived = true; wi(92, ext | 4); wi(93, eg.length);
              for (const g of eg) {
                if (g.k === 'L') { wi(72, 1); w(10, g.a.x); w(20, g.a.y); w(11, g.b.x); w(21, g.b.y); }
                else { wi(72, 2); w(10, g.c.x); w(20, g.c.y); w(40, g.r); w(50, g.s); w(51, g.e); wi(73, g.ccw ? 1 : 0); }
              }
            }
            wi(97, srcH.length); for (const x of srcH) w(330, x);
          });
          wi(75, e.isl || 0); wi(76, 1);
          if (!solid) {
            const s = e.scale || 1, A = e.ang || 0, org = e.org || { x: 0, y: 0 };
            w(52, G.deg(A)); w(41, s); wi(77, 0); wi(78, P.f.length);
            for (const f of P.f) {
              const a = G.rad(f[0]) + A; const u = { x: Math.cos(a), y: Math.sin(a) }, n = G.perp(u);
              const o = G.add(org, G.rot({ x: f[1] * s, y: f[2] * s }, { x: 0, y: 0 }, A));
              const off = G.add(G.mul(u, f[3] * s), G.mul(n, f[4] * s)); const dashes = f.slice(5);
              w(53, G.deg(a)); w(43, o.x); w(44, o.y); w(45, off.x); w(46, off.y); wi(79, dashes.length); dashes.forEach((d) => w(49, d * s));
            }
          }
          const sd0 = ((e.assoc && e.assoc.seeds) || []).filter((p) => !p.rm), seeds = sd0.length ? sd0 : [e.loops[0][0]];
          if (derived) w(47, 1); wi(98, seeds.length); for (const sp of seeds) { w(10, sp.x); w(20, sp.y); }
          if (e.grad) {
            const g = e.grad; const [c1, c2] = CAD.Hatch.gradColors(g); // một màu: 452 = 1, 462 = độ sáng (tint)
            wi(450, 1); wi(451, 0); w(460, e.ang || 0); w(461, g.shift || 0); wi(452, g.one ? 1 : 0); w(462, g.one ? (g.tint == null ? 0.75 : +g.tint) : 0); wi(453, 2);
            w(463, 0); wi(63, nearestAci(c1)); wi(421, hexInt(c1)); w(463, 1); wi(63, nearestAci(c2)); wi(421, hexInt(c2));
            w(470, String(g.name || 'LINEAR').toUpperCase());
          }
          const x = {};
          if (P && !HT.PATTERNS[String(e.pat || '').toUpperCase()] || (P && P.user)) x.pdef = P.f;
          if (e.grad) x.grad = e.grad;
          const byId = hatchIds.get(e);
          if (e.assoc && byId) {
            const hs = (ids) => (ids || []).map((id) => refH.get(byId.get(id))).filter(Boolean);
            x.assoc = { seeds: e.assoc.seeds || [], outerH: (e.assoc.outer || []).map(hs), srcH: hs(e.assoc.src), selH: hs(e.assoc.sel), ...(e.assoc.opt ? { optH: hs(e.assoc.opt) } : {}), ...(e.assoc.gap ? { gap: e.assoc.gap } : {}) };
          }
          if (Object.keys(x).length) xd(Object.assign({ t: 'hx' }, x));
          break;
        }
        case 'dim': {
          const bn = anonName('*D'); const br = addBR(bn); const zd = zOf(e); anonQueue.push({ br, ents: E.explode(e, doc).map((x) => Object.assign(x, { lt: 'BYLAYER' })), lay: '0' }); // khối *D luôn nằm ở Z = 0: AutoCAD cộng thêm cao độ của kích thước
          const st0 = Object.assign({}, CAD.DEFAULT_DIMSTYLE, E.dimSt(doc, e)), dse = E.dimVars(e, st0); const g = E.dimGeom(e, st0); const rm = e.dt === 'radius' || e.dt === 'diameter' ? E.dimTm(e, st0) : e.tp ? { p: g.tm || e.tp, u: 128 } : null, tp = rm ? rm.p : g.texts[0] ? g.texts[0].p : (e.p3 || e.tp || e.c);
          common('DIMENSION', e, owner, paper, lay, brkXd(e)); w(100, 'AcDbDimension'); wi(280, 0); w(2, bn);
          const base = (def, type) => { wp(10, def, zd); wp(11, tp, zd); wi(70, type | 32 | (rm ? rm.u : 0)); wi(71, 5); w(42, E.dimValue(e)); w(1, dimOverride(e, dse)); w(3, dsNameOf(e)); };
          if (e.dt === 'linear' || e.dt === 'aligned') {
            base(g.defPts ? g.defPts[1] : e.p3, e.dt === 'linear' ? 0 : 1);
            w(100, 'AcDbAlignedDimension'); wp(13, e.p1, zd); wp(14, e.p2, zd);
            if (e.dt === 'linear') { w(50, G.deg(e.rot || 0)); w(100, 'AcDbRotatedDimension'); }
          } else if (e.dt === 'radius') {
            base(e.c, 4); w(100, 'AcDbRadialDimension'); wp(15, G.polar(e.c, G.ang(e.c, e.tp), e.r), zd); w(40, rm.l);
          } else if (e.dt === 'diameter') {
            const a = G.ang(e.c, e.tp); base(G.polar(e.c, a + Math.PI, e.r), 3); w(100, 'AcDbDiametricDimension'); wp(15, G.polar(e.c, a, e.r), zd); w(40, rm.l);
          } else if (e.dt === 'angular') {
            const q1 = e.q1 || G.polar(e.c, e.a1, e.r), q2 = e.q2 || G.polar(e.c, e.a2, e.r);
            base(q2, 2); w(100, 'AcDb2LineAngularDimension'); wp(13, e.c, zd); wp(14, q1, zd); wp(15, e.c, zd); wp(16, G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r), zd);
          }
          E.dimXdata(e, w, wi, (n) => { const b = n && brByName.get(U(n)); return b ? b.h : null; });
          if (e.tol && e.tol.mode && e.tol.mode !== 'none') xd({ t: 'tol', tol: e.tol, txt: e.txt || '' });
          break;
        }
        case 'fcf':
          common('TOLERANCE', e, owner, paper, lay); w(100, 'AcDbFcf'); w(3, 'Standard'); wp(10, e.p, zOf(e)); w(1, CAD.Tol.toAcadTol(e.rows));
          { const s = e.bw ? -1 : 1; if (s < 0) wp(210, { x: 0, y: 0 }, -1); w(11, s * Math.cos(e.rot || 0)); w(21, s * Math.sin(e.rot || 0)); w(31, 0); }
          xd({ t: 'fcf', p: e.p, rot: e.rot || 0, h: e.h, rows: e.rows, ...(e.bw ? { bw: 1 } : null) });
          break;
        case 'vport': {
          // khung nhìn chữ L (khuyết góc khung tên) hoặc đa giác: AutoCAD cắt theo đường bao LWPOLYLINE (mã 340, cờ 65536)
          let clipH = null; const cut = CAD.Layout.vportCut(e), clip = CAD.Layout.vportClip(e);
          if (cut || clip) { const ol = CAD.Layout.vportOutline(e); clipH = common('LWPOLYLINE', e, owner, paper, lay); w(100, 'AcDbPolyline'); wi(90, ol.length); wi(70, 1); w(43, 0); for (const q of ol) { w(10, q.x); w(20, q.y); } xd({ t: 'vpclip' }); }
          vportRec(e, owner, ++vpCounter, e.p, e.w, e.h, e.vc, e.h / e.scale, !!e.locked, clipH);
          xd(Object.assign({ t: 'vport', vc: e.vc, scale: e.scale }, cut && !clip ? { cut } : {}, clip ? { clip } : {}, e.twist ? { twist: e.twist } : {}, e.frz && e.frz.length ? { frz: e.frz } : {})); break;
        }
        case 'tblock': {
          const bn = anonName('*U'); const br = addBR(bn); anonQueue.push({ br, ents: E.explode(e, doc).map((x) => Object.assign(x, { layer: '0', color: 'BYBLOCK' })), lay: '0' });
          common('INSERT', e, owner, paper, lay); w(100, 'AcDbBlockReference'); w(2, bn); wp(10, { x: 0, y: 0 });
          xd({ t: 'tblock', p: e.p, w: e.w, h: e.h, style: e.style, ml: e.ml, mo: e.mo, f: e.f });
          break;
        }
      }
    };
    let vpCounter = 1;
    const layerH = new Map(doc.layers.map((l) => [String(l.name).toUpperCase(), H()])); // handle layer đặt trước (VIEWPORT 331 trỏ tới)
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
    const hideOf = (blk) => { const st = BK.visState(blk, null); return st && st.hide && st.hide.length ? new Set(blk.ents.filter((x) => x.bk && st.hide.includes(x.bk))) : null; };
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
      for (const e of br.user.ents) writeTagged(e, br.h, dp || (br.anon && br.btag));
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
        if (js.length <= CH) { const hh = common('POINT', { layer: '0' }, br.h, false); wi(60, 1); w(100, 'AcDbPoint'); wp(10, br.base); xd(JSON.parse(js)); tagPt(hh); }
        else { const n = Math.ceil(js.length / CH); for (let i = 0; i < n; i++) { const hh = common('POINT', { layer: '0' }, br.h, false); wi(60, 1); w(100, 'AcDbPoint'); wp(10, br.base); xd({ t: 'dyndefp', i, n, s: js.slice(i * CH, (i + 1) * CH) }); tagPt(hh); } }
      }
    }
    zOn = false; while (anonQueue.length) { const q = anonQueue.shift(); cur = q.br.buf; for (const e of q.ents) writeEnt(e, q.br.h, false, q.lay); }

    /* ---------- BLOCKS ---------- */
    const blkBuf = buf(); cur = blkBuf;
    for (const br of brs) {
      w(0, 'BLOCK'); w(5, br.bh); w(330, br.h); w(100, 'AcDbEntity'); if (br.paper) wi(67, 1); w(8, '0'); w(100, 'AcDbBlockBegin');
      w(2, clean(br.name)); wi(70, (br.anon ? 1 : 0) | (br.user && br.user.ents.some((x) => x.type === 'attdef') ? 2 : 0) | (br.user && br.user.xref ? (br.user.xref.ov ? 12 : 4) : 0)); wp(10, br.base); w(3, clean(br.name)); w(1, br.user && br.user.xref ? clean(br.user.xref.path) : '');
      if (RS) cur.append(br.buf); else for (const x of br.buf) cur.push(x); // không dùng push(...): block lớn làm tràn ngăn xếp
      w(0, 'ENDBLK'); w(5, br.eh); w(330, br.h); w(100, 'AcDbEntity'); if (br.paper) wi(67, 1); w(8, '0'); w(100, 'AcDbBlockEnd');
    }

    /* ---------- TABLES ---------- */
    const tblBuf = buf(); cur = tblBuf;
    const table = (name, th, n, extra) => { w(0, 'TABLE'); w(2, name); w(5, th); w(330, 0); w(100, 'AcDbSymbolTable'); wi(70, n); if (extra) extra(); };
    const rec = (type, hh, th, sub, name, flags, xdh) => { w(0, type); w(type === 'DIMSTYLE' ? 105 : 5, hh); if (xdh) { w(102, '{ACAD_XDICTIONARY'); w(360, xdh); w(102, '}'); } w(330, th); w(100, 'AcDbSymbolTableRecord'); w(100, sub); w(2, name); if (flags != null) wi(70, flags); };
    const ext = doc.modelExtents(); const hasExt = G.bboxValid(ext);
    // VPORT
    table('VPORT', h.tVport, 1);
    rec('VPORT', h.vpActive, h.tVport, 'AcDbViewportTableRecord', '*Active', 0);
    const vc = hasExt ? { x: (ext.minx + ext.maxx) / 2, y: (ext.miny + ext.maxy) / 2 } : { x: 0, y: 0 };
    w(10, 0); w(20, 0); w(11, 1); w(21, 1); w(12, vc.x); w(22, vc.y); w(13, 0); w(23, 0); w(14, 10); w(24, 10); w(15, 10); w(25, 10);
    w(16, 0); w(26, 0); w(36, 1); w(17, 0); w(27, 0); w(37, 0);
    w(40, hasExt ? Math.max(ext.maxy - ext.miny, (ext.maxx - ext.minx) * 0.6) * 1.1 || 100 : 297); w(41, 1.6); w(42, 50); w(43, 0); w(44, 0); w(50, 0); w(51, 0);
    for (const [c, v] of [[71, 0], [72, 1000], [73, 1], [74, 3], [75, 0], [76, 0], [77, 0], [78, 0]]) wi(c, v);
    wi(281, 0); wi(65, 1); w(110, 0); w(120, 0); w(130, 0); w(111, 1); w(121, 0); w(131, 0); w(112, 0); w(122, 1); w(132, 0); wi(79, 0); w(146, 0);
    w(0, 'ENDTAB');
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
      w(3, name === 'CONTINUOUS' ? 'Solid line' : clean(lt.desc || '')); wi(72, 65); wi(73, pat.length); w(40, pat.reduce((s, x) => s + Math.abs(x), 0));
      pat.forEach((x) => { w(49, x); wi(74, 0); });
    }
    w(0, 'ENDTAB');
    // LAYER
    const allLayers = [...doc.layers, ...[...extraLayers].map((n) => ({ name: n, color: 7, lt: 'CONTINUOUS', lw: -3, on: true, plot: true }))];
    table('LAYER', h.tLayer, allLayers.length);
    for (const l of allLayers) {
      rec('LAYER', layerH.get(String(l.name).toUpperCase()) || H(), h.tLayer, 'AcDbLayerTableRecord', cln(l.name), (l.frozen ? 1 : 0) | (l.locked ? 4 : 0) | xfl(l.name), lovXd.get(String(l.name).toUpperCase()));
      const hex = typeof l.color === 'string' && l.color[0] === '#'; const aci = hex ? nearestAci(l.color) : (Math.abs(l.color) || 7);
      wi(62, l.on === false ? -aci : aci); if (hex) wi(420, hexInt(l.color));
      w(6, LT_NAME(l.lt || 'CONTINUOUS')); wi(290, l.plot === false ? 0 : 1); wi(370, l.lw == null || l.lw < 0 ? -3 : lwCode(l.lw)); w(390, h.ph);
      if (l.tr > 0) { w(1001, 'AcCmTransparency'); wi(1071, trCode(l.tr)); }
    }
    w(0, 'ENDTAB');
    // STYLE
    table('STYLE', h.tStyle, tsList.length);
    for (const t of tsList) { rec('STYLE', t.hh, h.tStyle, 'AcDbTextStyleTableRecord', cln(t.n), (t.fl || 0) & 4 | xfl(t.n)); w(40, +t.h || 0); w(41, +t.wf || 1); w(50, CAD.E.ob360(+t.ob || 0)); wi(71, t.gen || 0); w(42, (+t.h || 2.5)); w(3, clean(t.f || 'arial.ttf')); w(4, clean(t.b || '')); }
    w(0, 'ENDTAB');
    table('VIEW', h.tView, 0); w(0, 'ENDTAB');
    table('UCS', h.tUcs, 0); w(0, 'ENDTAB');
    const dynApps = dynAny ? ['AcDbBlockRepETag', 'AcDbBlockRepBTag', 'AcDbDynamicBlockGUID'] : []; if (arrAny) dynApps.push('AcDbBlockArrayActionTag'); if (cstAny) dynApps.push('ACAD_BCONSTRUCTION'); if (dsList.some((d) => (d === curDs ? ds : d.p || {}).dimbreak != null)) dynApps.push('ACAD_DSTYLE_DIMBREAK'); if (allLayers.some((l) => l.tr > 0)) dynApps.push('AcCmTransparency'); if (nMl) dynApps.push('ACAD_MLEADERVER');
    if ([...(doc.pageSetups || []), ...doc.layouts.map((L) => L.plot), doc.msPlot && doc.msPlot.plot].some((S) => S && S.tr != null)) dynApps.push('PLOTTRANSPARENCY');
    table('APPID', h.tAppid, 2 + dynApps.length);
    rec('APPID', h.appAcad, h.tAppid, 'AcDbRegAppTableRecord', 'ACAD', 0); rec('APPID', h.appCad, h.tAppid, 'AcDbRegAppTableRecord', 'CADIQQ', 0);
    for (const n of dynApps) rec('APPID', H(), h.tAppid, 'AcDbRegAppTableRecord', n, 0);
    w(0, 'ENDTAB');
    table('DIMSTYLE', h.tDim, dsList.length, () => { w(100, 'AcDbDimStyleTable'); wi(71, dsList.length); for (const d of dsList) w(340, dsH.get(d)); });
    for (const d of dsList) {
      rec('DIMSTYLE', dsH.get(d), h.tDim, 'AcDbDimStyleTableRecord', cln(d.n), xfl(d.n));
      const p = d === curDs ? ds : Object.assign({}, CAD.DEFAULT_DIMSTYLE, d.p);
      const m = new Map([[43, 3.75], [141, 2.5], [146, 0.7], [77, 1], [73, 0], [74, 0], [272, 3]]); for (const [c, v] of d.g || []) m.set(c, v); if (!(d.g && d.g.length)) m.set(78, 8); /* DIMZIN 8: bỏ số 0 cuối như CADIQQ hiện; kiểu đọc từ tệp giữ như tệp */
      for (const [k, c] of [['dimscale', 40], ['dimasz', 41], ['dimexo', 42], ['dimexe', 44], ['dimtxt', 140], ['dimgap', 147], ['dimdec', 271], ['dimadec', 179], ['dimtfac', 146], ['dimtdec', 272], ['dimtad', 77], ['dimatfit', 289], ['dimtix', 174], ['dimtmove', 279], ['dimtofl', 172], ['dimsoxd', 175], ['dimtih', 73], ['dimtoh', 74], ['dimjust', 280], ['dimse1', 75], ['dimse2', 76], ['dimclrd', 176], ['dimclre', 177], ['dimclrt', 178], ['dimlfac', 144], ['dimrnd', 45]]) if (p[k] != null && isFinite(p[k])) m.set(c, p[k]);
      const post = String(m.get(3) || ''); if ((post.includes('<>') ? post.split('<>')[1] : post) !== (p.dimpost || '')) m.set(3, p.dimpost || '');
      m.set(142, p.dimblk === 'tick' ? (+m.get(142) > 0 ? +m.get(142) : p.dimasz) : 0);
      const aw = E.Arrows.codes(p, d.bk); if (aw.sah != null) { if (aw.sah) m.set(173, 1); else m.delete(173); }
      for (const c of [...m.keys()].sort((a, b) => a - b)) {
        const v = m.get(c); if (v == null || v === '') { if (c === 3 || c === 4) continue; }
        if (c === 3 || c === 4) w(c, clean(String(v)));
        else if ((c >= 60 && c < 100) || (c >= 170 && c < 180) || (c >= 270 && c < 300) || (c >= 370 && c < 380)) wi(c, Math.round(+v) || 0);
        else if (isFinite(+v)) w(c, +v);
      }
      const tx = d.tsn && tsByU.get(U(d.tsn)); w(340, tx ? tx.hh : h.styleStd);
      for (const c of [341, 342, 343, 344]) { const n = aw.o[c]; const br = n && brByName.get(U(n)); if (br) w(c, br.h); } // khối mũi tên riêng
      if (p.dimbreak != null) { w(1001, 'ACAD_DSTYLE_DIMBREAK'); wi(1070, 391); w(1040, +p.dimbreak); } // cỡ khe DIMBREAK
    }
    w(0, 'ENDTAB');
    table('BLOCK_RECORD', h.tBR, brs.length);
    for (const br of brs) {
      rec('BLOCK_RECORD', br.h, h.tBR, 'AcDbBlockTableRecord', clean(br.name), undefined, br.xdh); w(340, br.layoutH); wi(70, br.layoutH && br.layoutH !== '0' ? 0 : CAD.Units.ofBlock(doc, doc.blocks[String(br.name).toUpperCase()])); /* đơn vị khối: để trống thì AutoCAD chèn khối to 25,4 lần */ wi(280, 1); wi(281, 0);
      if (br.etag) { w(1001, 'AcDbBlockRepETag'); wi(1070, 1); wi(1071, br.etag); w(1001, 'AcDbDynamicBlockGUID'); w(1000, dynGuid(br.name)); }
      if (br.btag) { w(1001, 'AcDbBlockRepBTag'); wi(1070, 1); w(1005, br.btag); }
    }
    w(0, 'ENDTAB');

    /* ---------- OBJECTS ---------- */
    const objBuf = buf(); cur = objBuf;
    const dict = (hh, owner, entries, reactor = true) => {
      w(0, 'DICTIONARY'); w(5, hh); if (reactor && owner !== '0') { w(102, '{ACAD_REACTORS'); w(330, owner); w(102, '}'); } w(330, owner); w(100, 'AcDbDictionary'); wi(281, 1);
      for (const [n, eh] of entries) { w(3, n); w(350, eh); }
    };
    const pgs = (doc.pageSetups || []).map((S) => ({ S, h: H() })); if (pgs.length) h.pgDict = H();
    const mlsOut = nMl || MLS.length ? MLS : []; if (mlsOut.length) { h.mlsDict = H(); h.varMls = H(); } const dvars = []; if (mlsOut.length) dvars.push(['CMLEADERSTYLE', h.varMls, clean(CAD.MLeader.find(doc).n)]); if (doc.hpOrg) dvars.push(['HPORIGIN', H(), `${doc.hpOrg.x.toFixed(6)};${doc.hpOrg.y.toFixed(6)}`]); if (doc.mirrhatch) dvars.push(['MIRRHATCH', H(), '1']); if (dvars.length) h.varDict = H(); if (nWipe) h.wipeVars = H(); if (imgD.size) { h.imgDict = H(); h.imgVars = H(); }
    dict(h.root, '0', [['ACAD_GROUP', h.group], ['ACAD_LAYOUT', h.layoutDict], ['ACAD_MLINESTYLE', h.mls], ...(pgs.length ? [['ACAD_PLOTSETTINGS', h.pgDict]] : []), ['ACAD_PLOTSTYLENAME', h.psn], ...(mlsOut.length ? [['ACAD_MLEADERSTYLE', h.mlsDict]] : []), ...(dvars.length ? [['AcDbVariableDictionary', h.varDict]] : []), ...(nWipe ? [['ACAD_WIPEOUT_VARS', h.wipeVars]] : []), ...(imgD.size ? [['ACAD_IMAGE_DICT', h.imgDict], ['ACAD_IMAGE_VARS', h.imgVars]] : []), ...(netD ? [['ACAD_ASSOCNETWORK', netD]] : [])], false);
    const grOut = grW.map((x) => Object.assign(x, { hs: x.ents.filter((o) => !preH.has(o)).map((o) => refH.get(o)) })).filter((x) => x.hs.length); // bỏ đối tượng không được ghi
    let gun = 0; const gNames = new Set();
    for (const x of grOut) { let n = x.g.un ? '*A' + (++gun) : clean(x.g.n || 'GROUP'); while (gNames.has(U(n))) n = x.g.un ? '*A' + (++gun) : n + '_'; gNames.add(U(n)); x.name = n; }
    dict(h.group, h.root, grOut.map((x) => [x.name, x.gh]));
    for (const x of grOut) {
      w(0, 'GROUP'); w(5, x.gh); w(102, '{ACAD_REACTORS'); w(330, h.group); w(102, '}'); w(330, h.group); w(100, 'AcDbGroup');
      w(300, clean(x.g.d || '')); wi(70, x.g.un ? 1 : 0); wi(71, x.g.sel === false ? 0 : 1); for (const hh of x.hs) w(340, hh);
    }
    dict(h.layoutDict, h.root, layouts.map((lo) => [clean(lo.name), lo.h]));
    const wPlot = (S, model) => { w(100, 'AcDbPlotSettings'); for (const [c, v] of PGS.codes(S, model)) if (typeof v === 'string') w(c, clean(v)); else if (c >= 70 && c < 80) wi(c, v); else w(c, v); };
    const wPlotX = (S) => { if (S.tr != null) { w(1001, 'PLOTTRANSPARENCY'); wi(1071, S.tr); } };
    if (pgs.length) { // thiết lập trang có tên
      dict(h.pgDict, h.root, pgs.map((q) => [clean(q.S.n), q.h]));
      for (const q of pgs) { w(0, 'PLOTSETTINGS'); w(5, q.h); w(102, '{ACAD_REACTORS'); w(330, h.pgDict); w(102, '}'); w(330, h.pgDict); wPlot(q.S); wPlotX(q.S); }
    }
    const mlOut = mlSt.slice(); if (!mlOut.some((q) => q.h === h.mlStd)) mlOut.unshift({ n: 'Standard', h: h.mlStd, st: { f: 0, c: 256, els: [{ o: 0.5, c: 256, lt: 'BYLAYER' }, { o: -0.5, c: 256, lt: 'BYLAYER' }] } });
    dict(h.mls, h.root, mlOut.map((q) => [q.n, q.h]));
    w(0, 'ACDBDICTIONARYWDFLT'); w(5, h.psn); w(102, '{ACAD_REACTORS'); w(330, h.root); w(102, '}'); w(330, h.root); w(100, 'AcDbDictionary'); wi(281, 1); w(3, 'Normal'); w(350, h.ph); w(100, 'AcDbDictionaryWithDefault'); w(340, h.ph);
    w(0, 'ACDBPLACEHOLDER'); w(5, h.ph); w(102, '{ACAD_REACTORS'); w(330, h.psn); w(102, '}'); w(330, h.psn);
    for (const { n, h: mh, st } of mlOut) {
      w(0, 'MLINESTYLE'); w(5, mh); w(102, '{ACAD_REACTORS'); w(330, h.mls); w(102, '}'); w(330, h.mls); w(100, 'AcDbMlineStyle'); w(2, n); wi(70, st.f || 0); w(3, clean(st.ds || ''));
      const c62 = (c, tc) => (tc != null ? nearestAci('#' + tc.toString(16).padStart(6, '0')) : c == null ? 256 : c); wi(62, c62(st.c, st.tc)); if (st.tc != null) wi(420, st.tc); w(51, st.a1 == null ? 90 : st.a1); w(52, st.a2 == null ? 90 : st.a2); wi(71, st.els.length);
      for (const e of st.els) { w(49, e.o); wi(62, c62(e.c, e.tc)); if (e.tc != null) wi(420, e.tc); w(6, /^(BYLAYER|BYBLOCK)$/i.test(e.lt) ? String(e.lt).toUpperCase() : LT_NAME(e.lt)); }
    }
    if (mlsOut.length) { // kiểu đường dẫn nhiều nhánh
      const L = mlsOut.map((s) => [clean(s.n), mlR.style(s.n), s]); dict(h.mlsDict, h.root, L); for (const [, mh, s] of L) { w(0, 'MLEADERSTYLE'); w(5, mh); w(102, '{ACAD_REACTORS'); w(330, h.mlsDict); w(102, '}'); w(330, h.mlsDict); w(100, 'AcDbMLeaderStyle'); for (const [c, v] of CAD.MLeader.styleRec(s, mlR)) if (rawIsI(c)) wi(c, v); else w(c, typeof v === 'string' ? clean(v) : v); }
    }
    if (imgD.size) { // ảnh gắn ngoài: từ điển tệp ảnh, IMAGEDEF, IMAGEDEF_REACTOR, RASTERVARIABLES (khung ảnh)
      const nm = new Set(), L = [...imgD.values()]; for (const D of L) { const b = clean(CAD.Image.nameOf(D.e.path).replace(/\.\w+$/, '') || 'image'); let n = b; for (let i = 1; nm.has(U(n)); i++) n = b + '_' + i; nm.add(U(n)); D.n = n; }
      dict(h.imgDict, h.root, L.map((D) => [D.n, D.h]));
      for (const D of L) {
        const e = D.e, ps = e.ps || [25.4 / 96, 25.4 / 96]; w(0, 'IMAGEDEF'); w(5, D.h); w(102, '{ACAD_REACTORS'); w(330, h.imgDict); for (const [r] of D.rs) w(330, r); w(102, '}'); w(330, h.imgDict); w(100, 'AcDbRasterImageDef'); wi(90, 0); w(1, clean(e.path)); w(10, e.px.x); w(20, e.px.y); w(11, ps[0]); w(21, ps[1]); wi(280, 1); wi(281, e.un || 0);
        for (const [r, o] of D.rs) { w(0, 'IMAGEDEF_REACTOR'); w(5, r); w(330, o); w(100, 'AcDbRasterImageDefReactor'); wi(90, 2); w(330, o); }
      }
      w(0, 'RASTERVARIABLES'); w(5, h.imgVars); w(102, '{ACAD_REACTORS'); w(330, h.root); w(102, '}'); w(330, h.root); w(100, 'AcDbRasterVariables'); wi(90, 0); wi(70, CAD.Image.frameOf(doc)); wi(71, 1); wi(72, 5);
    }
    if (dvars.length) { dict(h.varDict, h.root, dvars.map((x) => [x[0], x[1]])); for (const [, vh, v] of dvars) { w(0, 'DICTIONARYVAR'); w(5, vh); w(102, '{ACAD_REACTORS'); w(330, h.varDict); w(102, '}'); w(330, h.varDict); w(100, 'DictionaryVariables'); wi(280, 0); w(1, v); } } // biến lưu theo bản vẽ: kiểu đường dẫn hiện hành, gốc mẫu tô
    if (nWipe) { const f = doc.wipeFrame == null ? 1 : doc.wipeFrame; w(0, 'WIPEOUTVARIABLES'); w(5, h.wipeVars); w(102, '{ACAD_REACTORS'); w(330, h.root); w(102, '}'); w(330, h.root); w(100, 'AcDbWipeoutVariables'); wi(70, f); }
    // ghi đè layer theo khung nhìn: như AutoCAD (từ điển mở rộng của layer, mỗi loại một XRECORD: 335 khung nhìn + giá trị)
    for (const [k, list] of lovOf) {
      const xdh = lovXd.get(k), lh = layerH.get(k);
      const kinds = [['ADSK_XREC_LAYER_ALPHA_OVR', 'tr'], ['ADSK_XREC_LAYER_COLOR_OVR', 'color'], ['ADSK_XREC_LAYER_LINETYPE_OVR', 'lt'], ['ADSK_XREC_LAYER_LINEWT_OVR', 'lw']]
        .filter(([, f]) => list.some(([, o]) => o[f] != null && (f !== 'lt' || ltH.has(String(o.lt).toUpperCase())))).map(([n, f]) => [n, f, H()]);
      w(0, 'DICTIONARY'); w(5, xdh); w(330, lh); w(100, 'AcDbDictionary'); wi(280, 1); wi(281, 1);
      for (const [n, , xh] of kinds) { w(3, n); w(360, xh); }
      for (const [, f, xh] of kinds) {
        w(0, 'XRECORD'); w(5, xh); w(102, '{ACAD_REACTORS'); w(330, xdh); w(102, '}'); w(330, xdh); w(100, 'AcDbXrecord'); wi(280, 1);
        for (const [vh, o] of list) {
          const v = o[f]; if (v == null) continue;
          if (f === 'color') { const hex = typeof v === 'string' && v[0] === '#'; w(335, vh); wi(420, hex ? ((0xc2000000 | hexInt(v)) | 0) : ((0xc3000000 | (Math.abs(v) & 0xff)) | 0)); }
          else if (f === 'lt') { const th = ltH.get(String(v).toUpperCase()); if (th) { w(335, vh); w(343, th); } }
          else if (f === 'lw') { w(335, vh); wi(91, Math.round(v * 100)); }
          else { w(335, vh); wi(440, trCode(v)); }
        }
      }
    }
    for (const f of dynObjQ) f(); if (netH) rawEmitNet(); // khối động: đồ thị của định nghĩa, dữ liệu theo tham chiếu
    layouts.forEach((lo, i) => {
      const L = lo.L; const W = L ? L.w : 420, Hh = L ? L.h : 297;
      const media = L && L.paper && L.paper !== 'CUSTOM' ? `ISO_full_bleed_${L.paper}_(${W.toFixed(2)}_x_${Hh.toFixed(2)}_MM)` : '';
      w(0, 'LAYOUT'); w(5, lo.h); w(102, '{ACAD_REACTORS'); w(330, h.layoutDict); w(102, '}'); w(330, h.layoutDict);
      const PQ = L ? L.plot : doc.msPlot && doc.msPlot.plot, SQ = PQ ? PGS.of(doc, L || null) : null; if (SQ) wPlot(SQ, !L); else {
      w(100, 'AcDbPlotSettings'); w(1, ''); w(2, 'none_device'); w(4, media); w(6, '');
      for (const c of [40, 41, 42, 43]) w(c, 0); w(44, W); w(45, Hh); for (const c of [46, 47, 48, 49, 140, 141]) w(c, 0); w(142, 1); w(143, 1);
      const PO = L || doc.msPlot || {}, pf = PO.pf == null ? 160 : PO.pf & 226; wi(70, 528 | pf); wi(72, 1); wi(73, 0); wi(74, L ? 1 : 0); w(7, clean(PO.ctb || '')); wi(75, 16); wi(76, 0); wi(77, 2); wi(78, 300); w(147, 1); w(148, 0); w(149, 0); }
      w(100, 'AcDbLayout'); w(1, clean(lo.name)); wi(70, 1); wi(71, i);
      const sh = L ? CAD.Layout.sheet(L) : { minx: 0, miny: 0, maxx: W, maxy: Hh }, lm = SQ && L ? (SQ.t === 4 && SQ.win ? SQ.win : SQ.t === 2 && SQ.lim ? SQ.lim : [sh.minx, sh.miny, sh.maxx, sh.maxy]) : [0, 0, W, Hh];
      w(10, lm[0]); w(20, lm[1]); w(11, lm[2]); w(21, lm[3]); w(12, 0); w(22, 0); w(32, 0);
      const eb = SQ && L ? PGS.area(doc, L, Object.assign({}, SQ, { t: 1 })) : null; const b = eb && G.bboxValid(eb) ? eb : L ? { minx: 0, miny: 0, maxx: W, maxy: Hh } : hasExt ? ext : { minx: 0, miny: 0, maxx: 100, maxy: 100 };
      w(14, b.minx); w(24, b.miny); w(34, 0); w(15, b.maxx); w(25, b.maxy); w(35, 0);
      w(146, 0); w(13, 0); w(23, 0); w(33, 0); w(16, 1); w(26, 0); w(36, 0); w(17, 0); w(27, 1); w(37, 0); wi(76, 0);
      w(330, lo.br.h); if (SQ) wPlotX(SQ);
    });

    /* ---------- HEADER ---------- */
    // ACDSDATA: lược đồ cố định (như AutoCAD ghi) + mỗi vùng một bản ghi ASM_Data
    const acdsBuf = buf();
    if (acds.length) {
      cur = acdsBuf; w(0, 'SECTION'); w(2, 'ACDSDATA');
      for (const it of ACDS_SCHEMA.split(';')) { const k = it.indexOf('|'); const c = +it.slice(0, k), v = it.slice(k + 1); if (c >= 70 && c !== 101) wi(c, +v); else w(c, v); }
      for (const [h, sab] of acds) {
        w(0, 'ACDSRECORD'); wi(90, 1); w(2, 'AcDbDs::ID'); wi(280, 10); w(320, h); w(2, 'ASM_Data'); wi(280, 15); wi(94, sab.length);
        let hx = ''; for (let k = 0; k < sab.length; k++) { hx += HEX2[sab[k]]; if (hx.length >= 254) { w(310, hx); hx = ''; } } if (hx) w(310, hx);
      }
      w(0, 'ENDSEC');
    }
    const hdr = buf(); cur = hdr;
    const PL = active;
    w(0, 'SECTION'); w(2, 'HEADER');
    w(9, '$ACADVER'); w(1, 'AC1032'); w(9, '$ACADMAINTVER'); wi(90, 105); w(9, '$DWGCODEPAGE'); w(3, 'ANSI_1252');
    w(9, '$INSBASE'); wp(10, { x: 0, y: 0 });
    w(9, '$EXTMIN'); wp(10, hasExt ? { x: ext.minx, y: ext.miny } : { x: 0, y: 0 });
    w(9, '$EXTMAX'); wp(10, hasExt ? { x: ext.maxx, y: ext.maxy } : { x: 100, y: 100 });
    w(9, '$LIMMIN'); w(10, 0); w(20, 0); w(9, '$LIMMAX'); w(10, 420); w(20, 297);
    w(9, '$PLIMMIN'); w(10, 0); w(20, 0); w(9, '$PLIMMAX'); w(10, PL ? PL.w : 420); w(20, PL ? PL.h : 297);
    w(9, '$LTSCALE'); w(40, doc.ltscale); w(9, '$PSLTSCALE'); wi(70, 1); w(9, '$ATTMODE'); wi(70, doc.attMode === 'OFF' ? 0 : doc.attMode === 'ON' ? 2 : 1); w(9, '$FILLMODE'); wi(70, doc.fillmode === 0 ? 0 : 1); w(9, '$SPLFRAME'); wi(70, doc.splframe ? 1 : 0); w(9, '$MIRRTEXT'); wi(70, doc.mirrtext ? 1 : 0); w(9, '$XCLIPFRAME'); wi(280, CAD.XClip.frameOf(doc));
    w(9, '$TEXTSIZE'); w(40, doc.textH); w(9, '$TEXTSTYLE'); w(7, cln(curTs.n));
    w(9, '$CLAYER'); w(8, cln(doc.curLayer)); w(9, '$CELTYPE'); w(6, 'ByLayer'); w(9, '$CECOLOR'); wi(62, 256); w(9, '$CELWEIGHT'); wi(370, -1);
    w(9, '$DIMSTYLE'); w(2, cln(curDs.n));
    w(9, '$DIMSCALE'); w(40, ds.dimscale); w(9, '$DIMASZ'); w(40, ds.dimasz); w(9, '$DIMTXT'); w(40, ds.dimtxt);
    w(9, '$DIMEXO'); w(40, ds.dimexo); w(9, '$DIMEXE'); w(40, ds.dimexe); w(9, '$DIMGAP'); w(40, ds.dimgap);
    w(9, '$DIMTSZ'); w(40, ds.dimblk === 'tick' ? ds.dimasz : 0);
    { const aw = E.Arrows.codes(ds, curDs && curDs.bk), nb = (c) => { const n = aw.o[c]; return n && brByName.get(U(n)) ? cln(n) : ''; }; w(9, '$DIMBLK'); w(1, nb(342)); w(9, '$DIMSAH'); wi(70, aw.sah ? 1 : 0); w(9, '$DIMBLK1'); w(1, nb(343)); w(9, '$DIMBLK2'); w(1, nb(344)); } for (const [k, v] of [['dimtad', 1], ['dimtofl', 1], ['dimtix', 0], ['dimsoxd', 0], ['dimatfit', 3], ['dimtmove', 0], ['dimtih', 0], ['dimtoh', 0], ['dimjust', 0], ['dimse1', 0], ['dimse2', 0], ['dimclrd', 0], ['dimclre', 0], ['dimclrt', 0]]) { w(9, '$' + k.toUpperCase()); wi(70, ds[k] != null ? +ds[k] : v); } w(9, '$DIMLFAC'); w(40, +ds.dimlfac || 1); w(9, '$DIMRND'); w(40, +ds.dimrnd || 0); w(9, '$DIMDEC'); wi(70, ds.dimdec); { const G0 = curDs && curDs.g && curDs.g.length ? curDs.g.find((x) => x[0] === 78) || [78, 0] : [78, 8]; w(9, '$DIMZIN'); wi(70, +G0[1] || 0); }
    w(9, '$LUNITS'); wi(70, 2); w(9, '$LUPREC'); wi(70, 4); w(9, '$MEASUREMENT'); wi(70, 1); w(9, '$INSUNITS'); wi(70, CAD.Units.of(doc));
    w(9, '$LWDISPLAY'); wi(290, 0); w(9, '$TILEMODE'); wi(70, doc.isPaper() ? 0 : 1);
    w(9, '$HANDSEED'); w(5, H());
    w(0, 'ENDSEC');

    const cls = buf(); cur = cls;
    w(0, 'SECTION'); w(2, 'CLASSES');
    for (const [n, c] of [['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault'], ['ACDBPLACEHOLDER', 'AcDbPlaceHolder'], ['LAYOUT', 'AcDbLayout']]) {
      w(0, 'CLASS'); w(1, n); w(2, c); w(3, 'ObjectDBX Classes'); wi(90, 0); wi(91, n === 'LAYOUT' ? layouts.length : 1); wi(280, 0); wi(281, 0);
    }
    if (pgs.length) { w(0, 'CLASS'); w(1, 'PLOTSETTINGS'); w(2, 'AcDbPlotSettings'); w(3, 'ObjectDBX Classes'); wi(90, 0); wi(91, pgs.length); wi(280, 0); wi(281, 0); }
    for (const [n, cnt] of dynCls) { w(0, 'CLASS'); w(1, n); w(2, CPP[n].replace('LookUp', 'Lookup')); w(3, 'ObjectDBX Classes'); wi(90, clsFlag(n)); wi(91, cnt); wi(280, 0); wi(281, 0); }
    if (imgD.size) { const n = [...imgD.values()].reduce((a, D) => a + D.rs.length, 0); for (const [t, c, f, k, ent] of [['IMAGEDEF', 'AcDbRasterImageDef', 0, imgD.size, 0], ['IMAGEDEF_REACTOR', 'AcDbRasterImageDefReactor', 1, n, 0], ['RASTERVARIABLES', 'AcDbRasterVariables', 0, 1, 0], ['IMAGE', 'AcDbRasterImage', 2175, n, 1]]) { w(0, 'CLASS'); w(1, t); w(2, c); w(3, 'ISM'); wi(90, f); wi(91, k); wi(280, 0); wi(281, ent); } }
    if (dvars.length) { w(0, 'CLASS'); w(1, 'DICTIONARYVAR'); w(2, 'AcDbDictionaryVar'); w(3, 'ObjectDBX Classes'); wi(90, 0); wi(91, dvars.length); wi(280, 0); wi(281, 0); }
    for (const [t, c, a, f, k, ent] of [['MULTILEADER', 'AcDbMLeader', 'ACDB_MLEADER_CLASS', 1025, nMl, 1], ['MLEADERSTYLE', 'AcDbMLeaderStyle', 'ACDB_MLEADERSTYLE_CLASS', 4095, mlsOut.length, 0]]) if (k) { w(0, 'CLASS'); w(1, t); w(2, c); w(3, a); wi(90, f); wi(91, k); wi(280, 0); wi(281, ent); }
    if (nWipe) for (const [n, c, ent] of [['WIPEOUT', 'AcDbWipeout', 1], ['WIPEOUTVARIABLES', 'AcDbWipeoutVariables', 0]]) {
      w(0, 'CLASS'); w(1, n); w(2, c); w(3, 'WipeOut|AutoCAD Express Tool|expresstools@autodesk.com'); wi(90, ent ? 127 : 0); wi(91, ent ? nWipe : 1); wi(280, 0); wi(281, ent);
    }
    w(0, 'ENDSEC');

    if (RS) { // ghép bằng Rust: cùng thứ tự như mảng all bên dưới
      const out = new LineBuf(STRS); const lit = (...a) => { for (const x of a) out.str(x); };
      out.append(hdr); out.append(cls); lit('  0', 'SECTION', '  2', 'TABLES'); out.append(tblBuf); lit('  0', 'ENDSEC', '  0', 'SECTION', '  2', 'BLOCKS'); out.append(blkBuf);
      lit('  0', 'ENDSEC', '  0', 'SECTION', '  2', 'ENTITIES'); out.append(entBuf); lit('  0', 'ENDSEC', '  0', 'SECTION', '  2', 'OBJECTS'); out.append(objBuf); lit('  0', 'ENDSEC'); out.append(acdsBuf); lit('  0', 'EOF');
      const txt = CAD.DWGRS.dxfText(out.k, out.v, out.n, STRS); if (txt != null) return txt;
      return save2018(doc, Object.assign({}, opts, { noRS: true })); // Rust chưa sẵn sàng: ghi lại bằng JS
    }
    const all = [...hdr, ...cls, '  0', 'SECTION', '  2', 'TABLES', ...tblBuf, '  0', 'ENDSEC', '  0', 'SECTION', '  2', 'BLOCKS', ...blkBuf, '  0', 'ENDSEC',
      '  0', 'SECTION', '  2', 'ENTITIES', ...entBuf, '  0', 'ENDSEC', '  0', 'SECTION', '  2', 'OBJECTS', ...objBuf, '  0', 'ENDSEC', ...acdsBuf, '  0', 'EOF'];
    if (opts && opts.lines) return all;
    return all.join('\r\n') + '\r\n';
  }

  CAD.DXF = CAD.DXF || {};
  CAD.DXF.save2018 = save2018; CAD.DXF.dynModel = dynModel;
})(globalThis.CAD = globalThis.CAD || {});
