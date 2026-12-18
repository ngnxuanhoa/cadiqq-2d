/* CADIQQ - Ghi DXF R2018 (AC1032): handle, bảng ký hiệu, BLOCK_RECORD, LAYOUT, LWPOLYLINE, HATCH, TOLERANCE,
   bề dày nét (370), màu thật (420), nhiều layout, văn bản UTF-8 */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;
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
  const LT_NAME = (n) => ({ CONTINUOUS: 'Continuous', BYLAYER: 'ByLayer', BYBLOCK: 'ByBlock' }[String(n).toUpperCase()] || String(n).toUpperCase());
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
  /** Các đối tượng biên tạo nên một vòng: trung điểm mỗi cạnh nằm trên đối tượng nào */
  function loopSources(loop, ents) {
    if (!ents.length) return [];
    let b = G.bboxEmpty(); for (const p of loop) b = G.bboxUnion(b, { minx: p.x, miny: p.y, maxx: p.x, maxy: p.y });
    const tol = 1e-6 * (1 + Math.hypot(b.maxx - b.minx, b.maxy - b.miny)); const out = [];
    for (const g of edgesOf(loop)) {
      let m;
      if (g.k === 'L') m = G.mid(g.a, g.b);
      else { const am = G.rad(g.ccw ? (g.s + g.e) / 2 : -(g.s + g.e) / 2); m = { x: g.c.x + g.r * Math.cos(am), y: g.c.y + g.r * Math.sin(am) }; }
      let best = null, bd = tol;
      for (const o of ents) { const d = E.hitDist(o, m, null); if (d <= bd) { bd = d; best = o; } }
      if (best && !out.includes(best)) out.push(best);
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
      case 'limits': { const v = E.dimValue(e), d2 = Math.max(st.dimdec, dec); const pre = e.dt === 'radius' ? 'R' : e.dt === 'diameter' ? '%%c' : ''; return pre + stack((v + (+t.up || 0)).toFixed(d2), (v + (+t.lo || 0)).toFixed(d2)); }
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
  function save2018(doc, opts) {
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
    const wp = (c, p) => { w(c, p.x); w(c + 10, p.y); w(c + 20, 0); };
    let nWipe = 0; // số vùng che đã ghi (cần lớp WIPEOUT + WIPEOUTVARIABLES)
    let hs = 0x20; const H = () => (hs++).toString(16).toUpperCase();
    const xd = (obj) => { const js = JSON.stringify(obj); w(1001, 'CADIQQ'); for (let k = 0; k < js.length; k += 80) w(1000, js.slice(k, k + 80)); };
    /* Thuộc tính nhiều dòng (như AutoCAD 2018): phần chữ chính rỗng, căn đỉnh tại điểm đặt; chữ thật ở MTEXT nhúng sau mã 101 */
    const isML = (a, txt) => !!(a && a.ml) || String(txt == null ? '' : txt).includes('\n');
    const flat = (txt) => String(txt == null ? '' : txt).split('\n').join(' ');
    const mlMain = (g) => { const r = g.rot || 0; w(100, 'AcDbText'); wp(10, G.add(g.p, G.rot({ x: 0, y: -g.h }, { x: 0, y: 0 }, r))); w(40, g.h); w(1, ''); if (r) w(50, G.deg(r)); w(7, stName(g)); wp(11, g.p); };
    const mlEmb = (g, txt, def, mw) => {
      const ha = Math.min(2, g.ha || 0), va = g.va || 0, row = va === 3 ? 0 : va === 2 ? 1 : 2, r = g.rot || 0;
      wi(71, def ? 4 : 2); wi(72, 0); wp(11, g.p);
      w(101, 'Embedded Object'); wp(10, g.p); w(40, g.h); w(41, mw > 0 ? mw : 0); w(46, 0); wi(71, row * 3 + ha + 1); wi(72, 5);
      let s = String(txt == null ? '' : txt).split('\n').map(clean).join('\\P'); while (s.length > 250) { w(3, s.slice(0, 250)); s = s.slice(250); } w(1, s);
      if (r) { w(11, Math.cos(r)); w(21, Math.sin(r)); w(31, 0); } wi(73, 1); w(44, 1);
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
    const stName = (e) => { const x = e && e.style && tsByU.get(U(e.style)); return x ? clean(x.n) : 'Standard'; };
    const dsList = ((S && S.ds) || []).slice(); if (!dsList.some((d) => U(d.n) === 'STANDARD')) dsList.unshift({ n: 'Standard', p: CAD.DEFAULT_DIMSTYLE, g: [] });
    for (const d of dsList) if (d.tsn) addTs({ n: d.tsn });
    const curDs = dsList.find((d) => U(d.n) === U(S && S.cds)) || dsList.find((d) => U(d.n) === 'STANDARD');
    const dsH = new Map(dsList.map((d) => [d, d === dsList.find((x) => U(x.n) === 'STANDARD') ? h.dimStd : H()]));
    const dsNameOf = (e) => { const u = U(e.dst); const d = (u && dsList.find((x) => U(x.n) === u)) || curDs; return clean(d.n); };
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
    for (const [k, b] of Object.entries(doc.blocks)) if (used.has(k)) addBR(b.name, { user: b, base: b.base || { x: 0, y: 0 } });
    let an = 1; const anonName = (p) => { let n; do n = p + (an++); while (brByName.has(n.toUpperCase()) || doc.blocks[n.toUpperCase()]); return n; };
    const anonQueue = [];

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
    const preH = new Map(), refH = new Map(), hatchIds = new Map(), hatchNat = new Map(), reactors = new Map();
    for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) {
      let byId = null;
      for (const e of list) {
        if (e.type !== 'hatch' || !e.assoc) continue;
        if (!byId) byId = new Map(list.map((x) => [x.id, x]));
        const srcEnts = [];
        for (const id of [...(e.assoc.src || []), ...(e.assoc.sel || [])]) { const o = byId.get(id); if (!o) continue; srcEnts.push(o); if (!refH.has(o)) { const hh = H(); preH.set(o, hh); refH.set(o, hh); } }
        hatchIds.set(e, byId);
        const loopSrc = e.loops.map((l) => loopSources(l, srcEnts));
        if (loopSrc.some((x) => x.length)) {
          const hh = H(); preH.set(e, hh); hatchNat.set(e, loopSrc);
          for (const o of new Set(loopSrc.flat())) { let r = reactors.get(o); if (!r) reactors.set(o, (r = [])); r.push(hh); }
        }
      }
    }
    // Nhóm (GROUP): handle định sẵn cho đối tượng trong nhóm, đối tượng có {ACAD_REACTORS} trỏ về nhóm (như AutoCAD)
    const grW = [];
    if (S && S.gr && S.gr.length) {
      const byId = new Map(); for (const list of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of list) byId.set(e.id, e);
      for (const g of S.gr) {
        const ents = [...new Set((g.ids || []).map((i) => byId.get(i)).filter(Boolean))]; if (!ents.length) continue;
        const gh = H();
        for (const o of ents) { if (!refH.has(o)) { const hh = H(); preH.set(o, hh); refH.set(o, hh); } let r = reactors.get(o); if (!r) reactors.set(o, (r = [])); r.push(gh); }
        grW.push({ g, gh, ents });
      }
    }
    const common = (type, e, owner, paper, lay) => {
      w(0, type); let hh = preH.get(e); if (hh) preH.delete(e); else hh = H(); w(5, hh); if (lovVp.has(e)) lovVp.set(e, hh);
      const rs = reactors.get(e); if (rs) { w(102, '{ACAD_REACTORS'); for (const r of rs) w(330, r); w(102, '}'); } // mặt cắt liên kết với đối tượng này
      w(330, owner); w(100, 'AcDbEntity'); if (paper) wi(67, 1);
      const ln = lay || e.layer || '0'; noteLayer(ln); w(8, clean(ln));
      if (e.lt && e.lt !== 'BYLAYER') { noteLt(e.lt); w(6, LT_NAME(e.lt)); }
      if (e.color === 'BYBLOCK') wi(62, 0);
      else if (typeof e.color === 'number') wi(62, e.color);
      else if (typeof e.color === 'string' && e.color[0] === '#') { wi(62, nearestAci(e.color)); wi(420, hexInt(e.color)); }
      if (e.lw === -2) wi(370, -2); else if (typeof e.lw === 'number' && e.lw >= 0) wi(370, lwCode(e.lw));
      if (e.lts > 0 && e.lts !== 1) w(48, e.lts); // tỉ lệ nét riêng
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
      vportRec({ layer: '0' }, owner, 1, c, L.w * 1.05, L.h * 1.05, c, L.h * 1.05, false);
    };
    const writeEnt = (e, owner, paper, lay) => {
      switch (e.type) {
        case 'line': common('LINE', e, owner, paper, lay); w(100, 'AcDbLine'); wp(10, e.p1); wp(11, e.p2); break;
        case 'circle': common('CIRCLE', e, owner, paper, lay); w(100, 'AcDbCircle'); wp(10, e.c); w(40, e.r); break;
        case 'arc': common('ARC', e, owner, paper, lay); w(100, 'AcDbCircle'); wp(10, e.c); w(40, e.r); w(100, 'AcDbArc'); w(50, G.deg(G.normAng(e.a1))); w(51, G.deg(G.normAng(e.a2))); break;
        case 'pline':
          common('LWPOLYLINE', e, owner, paper, lay); w(100, 'AcDbPolyline'); wi(90, e.pts.length); wi(70, (e.closed ? 1 : 0) | (e.ltgen ? 128 : 0)); w(43, 0);
          for (const p of e.pts) { w(10, p.x); w(20, p.y); if (p.b) w(42, p.b); }
          break;
        case 'point': common('POINT', e, owner, paper, lay); w(100, 'AcDbPoint'); wp(10, e.p); break;
        case 'region': { // vùng: hình ACIS (SAB) nằm ở section ACDSDATA theo handle
          if (!CAD.ACIS || !e.loops || !e.loops.length) break;
          const hh = common('REGION', e, owner, paper, lay); w(100, 'AcDbModelerGeometry'); wi(290, 0); w(2, '{00000000-0000-0000-0000-000000000000}');
          acds.push([hh, CAD.ACIS.sabOf(e)]); break;
        }
        case 'ellipse': {
          const full = CAD.Curves.eFull(e);
          common('ELLIPSE', e, owner, paper, lay); w(100, 'AcDbEllipse'); wp(10, e.c); wp(11, e.maj); w(210, 0); w(220, 0); w(230, 1); w(40, e.ratio);
          const t1 = full ? 0 : G.normAng(e.t1); let t2 = full ? Math.PI * 2 : G.normAng(e.t2); if (!full && t2 <= t1) t2 += Math.PI * 2;
          w(41, t1); w(42, t2); break;
        }
        case 'spline': {
          // spline kín tuần hoàn → dạng kẹp hai đầu tương đương (AutoCAD đọc chắc chắn); điểm đi qua & dạng gốc giữ trong XDATA
          const CV = CAD.Curves; const [u0, u1] = CV.sDom(e); const S = e.periodic ? CV.subSpline(e, u0, u1) : e;
          const rat = !!(S.w && S.w.some((x) => Math.abs(x - 1) > 1e-12)); const closed = CV.sClosedGeom(e);
          common('SPLINE', e, owner, paper, lay); w(100, 'AcDbSpline'); w(210, 0); w(220, 0); w(230, 1);
          wi(70, 8 | (rat ? 4 : 0) | (closed && !e.periodic ? 1 : 0)); wi(71, S.deg); wi(72, S.knots.length); wi(73, S.ctrl.length); wi(74, 0);
          w(42, 1e-10); w(43, 1e-10);
          for (const k of S.knots) w(40, k);
          if (rat) for (const x of S.w) w(41, x);
          for (const q of S.ctrl) wp(10, q);
          if (e.fit || e.periodic) { const g = {}; for (const k of ['type', 'deg', 'knots', 'ctrl', 'w', 'fit', 'closed', 'periodic']) if (e[k] !== undefined) g[k] = e[k]; xd({ t: 'curve', e: g }); }
          break;
        }
        case 'solid': { common('SOLID', e, owner, paper, lay); w(100, 'AcDbTrace'); const p = e.pts; wp(10, p[0]); wp(11, p[1]); wp(12, p[2]); wp(13, p[3] || p[2]); break; }
        case 'text': {
          const lines = E.textLines(e); const ha = e.ha || 0, va = e.va || 0;
          if (lines.length > 1) { // MTEXT
            common('MTEXT', e, owner, paper, lay); w(100, 'AcDbMText'); wp(10, e.p); w(40, e.h); w(41, 0);
            const row = va === 3 ? 0 : va === 2 ? 1 : 2; wi(71, row * 3 + Math.min(2, ha) + 1); wi(72, 1);
            let s = lines.map(clean).join('\\P'); while (s.length > 250) { w(3, s.slice(0, 250)); s = s.slice(250); } w(1, s);
            w(11, Math.cos(e.rot || 0)); w(21, Math.sin(e.rot || 0)); w(31, 0); w(7, stName(e));
            break;
          }
          common('TEXT', e, owner, paper, lay); w(100, 'AcDbText'); wp(10, e.p); w(40, e.h); w(1, clean(e.text));
          if (e.rot) w(50, G.deg(e.rot)); if (e.wf && e.wf !== 1) w(41, e.wf); w(7, stName(e));
          if (ha) wi(72, ha); if (ha || va) wp(11, e.p);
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
          if (e.rot) w(50, G.deg(e.rot)); if (e.wf && e.wf !== 1) w(41, e.wf); w(7, stName(e));
          if (e.ha) wi(72, e.ha); if (e.ha || e.va) wp(11, e.p);
          w(100, 'AcDbAttributeDefinition'); wi(280, 0); w(3, clean(e.prompt || '')); w(2, clean(e.tag || 'TAG')); wi(70, (e.hidden ? 1 : 0) | (e.constant ? 2 : 0)); if (e.va) wi(74, e.va); wi(280, 0);
          if (isML(e, e.def)) xd({ t: 'ml', v: String(e.def || '') });
          break;
        }
        case 'insert': {
          const B = CAD.Blocks; const blk = doc.blocks[String(e.name).toUpperCase()]; const dyn = B.isDyn(blk);
          let bname = clean(e.name);
          if (dyn) { bname = anonName('*U'); addBR(bname, { user: { ents: B.resolvedEnts(e, doc), base: blk.base || { x: 0, y: 0 } }, base: blk.base || { x: 0, y: 0 } }); }
          const ats = B.attribs(e, doc);
          const ih = common('INSERT', e, owner, paper, lay); w(100, 'AcDbBlockReference'); if (ats.length) wi(66, 1); w(2, bname); wp(10, e.p);
          w(41, e.sx == null ? 1 : e.sx); w(42, e.sy == null ? 1 : e.sy); w(43, 1); w(50, G.deg(e.rot || 0));
          if (dyn) xd({ t: 'dyn', name: blk.name, v: e.dyn || {} });
          if (ats.length) {
            for (const { a, t } of ats) {
              if (isML(a, t.text) && !MLSPLIT) {
                common('ATTRIB', t, ih, paper, null); mlMain(t); w(100, 'AcDbAttribute'); wi(280, 0); w(2, clean(a.tag || 'TAG')); wi(70, a.hidden ? 1 : 0); wi(74, 3); wi(280, 0);
                mlEmb(t, t.text, false, a.mw ? a.mw * t.h / (a.h || 2.5) : 0); continue;
              }
              common('ATTRIB', t, ih, paper, null); w(100, 'AcDbText'); wp(10, t.p); w(40, t.h); w(1, clean(flat(t.text)));
              if (t.rot) w(50, G.deg(t.rot)); if (t.wf && t.wf !== 1) w(41, t.wf); w(7, stName(t.style ? t : a));
              if (t.ha) wi(72, t.ha); if (t.ha || t.va) wp(11, t.p);
              w(100, 'AcDbAttribute'); wi(280, 0); w(2, clean(a.tag || 'TAG')); wi(70, a.hidden ? 1 : 0); if (t.va) wi(74, t.va); wi(280, 0);
              if (isML(a, t.text)) xd({ t: 'ml', v: String(t.text || '') });
            }
            w(0, 'SEQEND'); w(5, H()); w(330, ih); w(100, 'AcDbEntity'); if (paper) wi(67, 1); w(8, clean(lay || e.layer || '0'));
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
          common('HATCH', e, owner, paper, lay); w(100, 'AcDbHatch'); wp(10, { x: 0, y: 0 }); w(210, 0); w(220, 0); w(230, 1);
          const nat = hatchNat.get(e);
          w(2, solid ? 'SOLID' : String(e.pat).toUpperCase()); wi(70, solid ? 1 : 0); wi(71, nat ? 1 : 0); wi(91, e.loops.length);
          let derived = false; // có vòng dò ra (cờ 92 bit 4) → mới có kích thước điểm ảnh 47 (AutoCAD đọc theo đúng điều kiện này)
          e.loops.forEach((l, i) => {
            const src = nat ? nat[i] : []; const srcH = src.map((o) => refH.get(o)).filter(Boolean);
            const ext = i === 0 ? 1 : 0;
            if (!srcH.length || (src.length === 1 && src[0].type === 'pline')) { // vòng dạng đa tuyến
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
          wi(75, 0); wi(76, 1);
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
          const seeds = e.assoc && e.assoc.seeds && e.assoc.seeds.length ? e.assoc.seeds : [e.loops[0][0]];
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
            x.assoc = { seeds: e.assoc.seeds || [], outerH: (e.assoc.outer || []).map(hs), srcH: hs(e.assoc.src), selH: hs(e.assoc.sel) };
          }
          if (Object.keys(x).length) xd(Object.assign({ t: 'hx' }, x));
          break;
        }
        case 'dim': {
          const bn = anonName('*D'); const br = addBR(bn); anonQueue.push({ br, ents: E.explode(e, doc).map((x) => Object.assign(x, { lt: 'BYLAYER' })), lay: '0' });
          const dse = Object.assign({}, CAD.DEFAULT_DIMSTYLE, E.dimSt(doc, e)); const g = E.dimGeom(e, dse); const tp = g.texts[0] ? g.texts[0].p : (e.p3 || e.tp || e.c);
          common('DIMENSION', e, owner, paper, lay); w(100, 'AcDbDimension'); wi(280, 0); w(2, bn);
          const base = (def, type) => { wp(10, def); wp(11, tp); wi(70, type | 32); wi(71, 5); w(42, E.dimValue(e)); w(1, dimOverride(e, dse)); w(3, dsNameOf(e)); };
          if (e.dt === 'linear' || e.dt === 'aligned') {
            base(g.defPts ? g.defPts[1] : e.p3, e.dt === 'linear' ? 0 : 1);
            w(100, 'AcDbAlignedDimension'); wp(13, e.p1); wp(14, e.p2);
            if (e.dt === 'linear') { w(50, G.deg(e.rot || 0)); w(100, 'AcDbRotatedDimension'); }
          } else if (e.dt === 'radius') {
            base(e.c, 4); w(100, 'AcDbRadialDimension'); wp(15, G.polar(e.c, G.ang(e.c, e.tp), e.r)); w(40, Math.max(0, G.dist(e.c, e.tp) - e.r));
          } else if (e.dt === 'diameter') {
            const a = G.ang(e.c, e.tp); base(G.polar(e.c, a + Math.PI, e.r), 3); w(100, 'AcDbDiametricDimension'); wp(15, G.polar(e.c, a, e.r)); w(40, Math.max(0, G.dist(e.c, e.tp) - e.r));
          } else if (e.dt === 'angular') {
            const q1 = e.q1 || G.polar(e.c, e.a1, e.r), q2 = e.q2 || G.polar(e.c, e.a2, e.r);
            base(q2, 2); w(100, 'AcDb2LineAngularDimension'); wp(13, e.c); wp(14, q1); wp(15, e.c); wp(16, G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r));
          }
          if (e.tol && e.tol.mode && e.tol.mode !== 'none') xd({ t: 'tol', tol: e.tol, txt: e.txt || '' });
          break;
        }
        case 'fcf':
          common('TOLERANCE', e, owner, paper, lay); w(100, 'AcDbFcf'); w(3, 'Standard'); wp(10, e.p); w(1, CAD.Tol.toAcadTol(e.rows));
          w(11, Math.cos(e.rot || 0)); w(21, Math.sin(e.rot || 0)); w(31, 0);
          xd({ t: 'fcf', p: e.p, rot: e.rot || 0, h: e.h, rows: e.rows });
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
    const entBuf = buf(); cur = entBuf;
    for (const e of doc.model) writeEnt(e, brModel.h, false);
    for (const lo of layouts.slice(1)) {
      if (!lo.L) continue; // layout rỗng tự thêm
      cur = lo.L === active ? entBuf : lo.br.buf; vpCounter = 1;
      writeOverallVp(lo, lo.br.h); for (const e of lo.L.ents) writeEnt(e, lo.br.h, true);
    }
    for (const br of brs) if (br.user) {
      cur = br.buf; for (const e of br.user.ents) writeEnt(e, br.h, false);
      if (CAD.Blocks.isDyn(br.user)) { // định nghĩa khối động của CADIQQ: POINT ẩn mang XDATA, khoá theo thứ tự bản ghi
        const map = []; br.user.ents.forEach((e, q) => { if (e.bk) map.push([e.bk, q, 1]); });
        common('POINT', { layer: '0' }, br.h, false); wi(60, 1); w(100, 'AcDbPoint'); wp(10, br.base); xd({ t: 'dyndef', dyn: br.user.dyn, map });
      }
    }
    while (anonQueue.length) { const q = anonQueue.shift(); cur = q.br.buf; for (const e of q.ents) writeEnt(e, q.br.h, false, q.lay); }

    /* ---------- BLOCKS ---------- */
    const blkBuf = buf(); cur = blkBuf;
    for (const br of brs) {
      w(0, 'BLOCK'); w(5, br.bh); w(330, br.h); w(100, 'AcDbEntity'); if (br.paper) wi(67, 1); w(8, '0'); w(100, 'AcDbBlockBegin');
      w(2, clean(br.name)); wi(70, (br.anon ? 1 : 0) | (br.user && br.user.ents.some((x) => x.type === 'attdef') ? 2 : 0)); wp(10, br.base); w(3, clean(br.name)); w(1, '');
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
      const lth = H(); ltH.set(name, lth); rec('LTYPE', lth, h.tLtype, 'AcDbLinetypeTableRecord', LT_NAME(name), 0);
      w(3, name === 'CONTINUOUS' ? 'Solid line' : clean(lt.desc || '')); wi(72, 65); wi(73, pat.length); w(40, pat.reduce((s, x) => s + Math.abs(x), 0));
      pat.forEach((x) => { w(49, x); wi(74, 0); });
    }
    w(0, 'ENDTAB');
    // LAYER
    const allLayers = [...doc.layers, ...[...extraLayers].map((n) => ({ name: n, color: 7, lt: 'CONTINUOUS', lw: -3, on: true, plot: true }))];
    table('LAYER', h.tLayer, allLayers.length);
    for (const l of allLayers) {
      rec('LAYER', layerH.get(String(l.name).toUpperCase()) || H(), h.tLayer, 'AcDbLayerTableRecord', clean(l.name), (l.frozen ? 1 : 0) | (l.locked ? 4 : 0), lovXd.get(String(l.name).toUpperCase()));
      const hex = typeof l.color === 'string' && l.color[0] === '#'; const aci = hex ? nearestAci(l.color) : (Math.abs(l.color) || 7);
      wi(62, l.on === false ? -aci : aci); if (hex) wi(420, hexInt(l.color));
      w(6, LT_NAME(l.lt || 'CONTINUOUS')); wi(290, l.plot === false ? 0 : 1); wi(370, l.lw == null || l.lw < 0 ? -3 : lwCode(l.lw)); w(390, h.ph);
    }
    w(0, 'ENDTAB');
    // STYLE
    table('STYLE', h.tStyle, tsList.length);
    for (const t of tsList) { rec('STYLE', t.hh, h.tStyle, 'AcDbTextStyleTableRecord', clean(t.n), (t.fl || 0) & 4); w(40, +t.h || 0); w(41, +t.wf || 1); w(50, +t.ob || 0); wi(71, t.gen || 0); w(42, (+t.h || 2.5)); w(3, clean(t.f || 'arial.ttf')); w(4, clean(t.b || '')); }
    w(0, 'ENDTAB');
    table('VIEW', h.tView, 0); w(0, 'ENDTAB');
    table('UCS', h.tUcs, 0); w(0, 'ENDTAB');
    table('APPID', h.tAppid, 2);
    rec('APPID', h.appAcad, h.tAppid, 'AcDbRegAppTableRecord', 'ACAD', 0); rec('APPID', h.appCad, h.tAppid, 'AcDbRegAppTableRecord', 'CADIQQ', 0);
    w(0, 'ENDTAB');
    table('DIMSTYLE', h.tDim, dsList.length, () => { w(100, 'AcDbDimStyleTable'); wi(71, dsList.length); for (const d of dsList) w(340, dsH.get(d)); });
    for (const d of dsList) {
      rec('DIMSTYLE', dsH.get(d), h.tDim, 'AcDbDimStyleTableRecord', clean(d.n), 0);
      const p = d === curDs ? ds : Object.assign({}, CAD.DEFAULT_DIMSTYLE, d.p);
      const m = new Map([[43, 3.75], [141, 2.5], [146, 0.7], [77, 1], [73, 0], [74, 0], [272, 3]]); for (const [c, v] of d.g || []) m.set(c, v);
      for (const [k, c] of [['dimscale', 40], ['dimasz', 41], ['dimexo', 42], ['dimexe', 44], ['dimtxt', 140], ['dimgap', 147], ['dimdec', 271], ['dimadec', 179], ['dimtfac', 146], ['dimtdec', 272]]) if (p[k] != null && isFinite(p[k])) m.set(c, p[k]);
      const post = String(m.get(3) || ''); if ((post.includes('<>') ? post.split('<>')[1] : post) !== (p.dimpost || '')) m.set(3, p.dimpost || '');
      m.set(142, p.dimblk === 'tick' ? (+m.get(142) > 0 ? +m.get(142) : p.dimasz) : 0);
      for (const c of [...m.keys()].sort((a, b) => a - b)) {
        const v = m.get(c); if (v == null || v === '') { if (c === 3 || c === 4) continue; }
        if (c === 3 || c === 4) w(c, clean(String(v)));
        else if ((c >= 60 && c < 100) || (c >= 170 && c < 180) || (c >= 270 && c < 300) || (c >= 370 && c < 380)) wi(c, Math.round(+v) || 0);
        else if (isFinite(+v)) w(c, +v);
      }
      const tx = d.tsn && tsByU.get(U(d.tsn)); w(340, tx ? tx.hh : h.styleStd);
    }
    w(0, 'ENDTAB');
    table('BLOCK_RECORD', h.tBR, brs.length);
    for (const br of brs) { rec('BLOCK_RECORD', br.h, h.tBR, 'AcDbBlockTableRecord', clean(br.name)); w(340, br.layoutH); wi(70, 0); wi(280, 1); wi(281, 0); }
    w(0, 'ENDTAB');

    /* ---------- OBJECTS ---------- */
    const objBuf = buf(); cur = objBuf;
    const dict = (hh, owner, entries, reactor = true) => {
      w(0, 'DICTIONARY'); w(5, hh); if (reactor && owner !== '0') { w(102, '{ACAD_REACTORS'); w(330, owner); w(102, '}'); } w(330, owner); w(100, 'AcDbDictionary'); wi(281, 1);
      for (const [n, eh] of entries) { w(3, n); w(350, eh); }
    };
    if (nWipe) h.wipeVars = H();
    dict(h.root, '0', [['ACAD_GROUP', h.group], ['ACAD_LAYOUT', h.layoutDict], ['ACAD_MLINESTYLE', h.mls], ['ACAD_PLOTSTYLENAME', h.psn], ...(nWipe ? [['ACAD_WIPEOUT_VARS', h.wipeVars]] : [])], false);
    const grOut = grW.map((x) => Object.assign(x, { hs: x.ents.filter((o) => !preH.has(o)).map((o) => refH.get(o)) })).filter((x) => x.hs.length); // bỏ đối tượng không được ghi
    let gun = 0; const gNames = new Set();
    for (const x of grOut) { let n = x.g.un ? '*A' + (++gun) : clean(x.g.n || 'GROUP'); while (gNames.has(U(n))) n = x.g.un ? '*A' + (++gun) : n + '_'; gNames.add(U(n)); x.name = n; }
    dict(h.group, h.root, grOut.map((x) => [x.name, x.gh]));
    for (const x of grOut) {
      w(0, 'GROUP'); w(5, x.gh); w(102, '{ACAD_REACTORS'); w(330, h.group); w(102, '}'); w(330, h.group); w(100, 'AcDbGroup');
      w(300, clean(x.g.d || '')); wi(70, x.g.un ? 1 : 0); wi(71, x.g.sel === false ? 0 : 1); for (const hh of x.hs) w(340, hh);
    }
    dict(h.layoutDict, h.root, layouts.map((lo) => [clean(lo.name), lo.h]));
    dict(h.mls, h.root, [['Standard', h.mlStd]]);
    w(0, 'ACDBDICTIONARYWDFLT'); w(5, h.psn); w(102, '{ACAD_REACTORS'); w(330, h.root); w(102, '}'); w(330, h.root); w(100, 'AcDbDictionary'); wi(281, 1); w(3, 'Normal'); w(350, h.ph); w(100, 'AcDbDictionaryWithDefault'); w(340, h.ph);
    w(0, 'ACDBPLACEHOLDER'); w(5, h.ph); w(102, '{ACAD_REACTORS'); w(330, h.psn); w(102, '}'); w(330, h.psn);
    w(0, 'MLINESTYLE'); w(5, h.mlStd); w(102, '{ACAD_REACTORS'); w(330, h.mls); w(102, '}'); w(330, h.mls); w(100, 'AcDbMlineStyle'); w(2, 'Standard'); wi(70, 0); w(3, '');
    wi(62, 256); w(51, 90); w(52, 90); wi(71, 2); w(49, 0.5); wi(62, 256); w(6, 'BYLAYER'); w(49, -0.5); wi(62, 256); w(6, 'BYLAYER');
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
          else { w(335, vh); wi(440, 0x02000000 | Math.round(255 * (1 - Math.max(0, Math.min(90, v)) / 100))); }
        }
      }
    }
    layouts.forEach((lo, i) => {
      const L = lo.L; const W = L ? L.w : 420, Hh = L ? L.h : 297;
      const media = L && L.paper && L.paper !== 'CUSTOM' ? `ISO_full_bleed_${L.paper}_(${W.toFixed(2)}_x_${Hh.toFixed(2)}_MM)` : '';
      w(0, 'LAYOUT'); w(5, lo.h); w(102, '{ACAD_REACTORS'); w(330, h.layoutDict); w(102, '}'); w(330, h.layoutDict);
      w(100, 'AcDbPlotSettings'); w(1, ''); w(2, 'none_device'); w(4, media); w(6, '');
      for (const c of [40, 41, 42, 43]) w(c, 0); w(44, W); w(45, Hh); for (const c of [46, 47, 48, 49, 140, 141]) w(c, 0); w(142, 1); w(143, 1);
      wi(70, 688); wi(72, 1); wi(73, 0); wi(74, L ? 1 : 0); w(7, ''); wi(75, 16); wi(76, 0); wi(77, 2); wi(78, 300); w(147, 1); w(148, 0); w(149, 0);
      w(100, 'AcDbLayout'); w(1, clean(lo.name)); wi(70, 1); wi(71, i);
      w(10, 0); w(20, 0); w(11, W); w(21, Hh); w(12, 0); w(22, 0); w(32, 0);
      const b = L ? { minx: 0, miny: 0, maxx: W, maxy: Hh } : hasExt ? ext : { minx: 0, miny: 0, maxx: 100, maxy: 100 };
      w(14, b.minx); w(24, b.miny); w(34, 0); w(15, b.maxx); w(25, b.maxy); w(35, 0);
      w(146, 0); w(13, 0); w(23, 0); w(33, 0); w(16, 1); w(26, 0); w(36, 0); w(17, 0); w(27, 1); w(37, 0); wi(76, 0);
      w(330, lo.br.h);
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
    w(9, '$LTSCALE'); w(40, doc.ltscale); w(9, '$PSLTSCALE'); wi(70, 1); w(9, '$ATTMODE'); wi(70, doc.attMode === 'OFF' ? 0 : doc.attMode === 'ON' ? 2 : 1);
    w(9, '$TEXTSIZE'); w(40, doc.textH); w(9, '$TEXTSTYLE'); w(7, clean(curTs.n));
    w(9, '$CLAYER'); w(8, clean(doc.curLayer)); w(9, '$CELTYPE'); w(6, 'ByLayer'); w(9, '$CECOLOR'); wi(62, 256); w(9, '$CELWEIGHT'); wi(370, -1);
    w(9, '$DIMSTYLE'); w(2, clean(curDs.n));
    w(9, '$DIMSCALE'); w(40, ds.dimscale); w(9, '$DIMASZ'); w(40, ds.dimasz); w(9, '$DIMTXT'); w(40, ds.dimtxt);
    w(9, '$DIMEXO'); w(40, ds.dimexo); w(9, '$DIMEXE'); w(40, ds.dimexe); w(9, '$DIMGAP'); w(40, ds.dimgap);
    w(9, '$DIMTSZ'); w(40, ds.dimblk === 'tick' ? ds.dimasz : 0); w(9, '$DIMTAD'); wi(70, 1); w(9, '$DIMDEC'); wi(70, ds.dimdec);
    w(9, '$LUNITS'); wi(70, 2); w(9, '$LUPREC'); wi(70, 4); w(9, '$MEASUREMENT'); wi(70, 1); w(9, '$INSUNITS'); wi(70, 4);
    w(9, '$LWDISPLAY'); wi(290, 0); w(9, '$TILEMODE'); wi(70, doc.isPaper() ? 0 : 1);
    w(9, '$HANDSEED'); w(5, H());
    w(0, 'ENDSEC');

    const cls = buf(); cur = cls;
    w(0, 'SECTION'); w(2, 'CLASSES');
    for (const [n, c] of [['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault'], ['ACDBPLACEHOLDER', 'AcDbPlaceHolder'], ['LAYOUT', 'AcDbLayout']]) {
      w(0, 'CLASS'); w(1, n); w(2, c); w(3, 'ObjectDBX Classes'); wi(90, 0); wi(91, n === 'LAYOUT' ? layouts.length : 1); wi(280, 0); wi(281, 0);
    }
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
  CAD.DXF.save2018 = save2018;
})(globalThis.CAD = globalThis.CAD || {});
