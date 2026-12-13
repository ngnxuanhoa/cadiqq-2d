/* CADIQQ 2D - Ghi file DWG 2000 (AC1015) bằng mã riêng (không cần ODA File Converter).
   Cách làm: bản vẽ → DXF R2018 (bộ ghi sẵn có: handle, bảng, khối, layout…) → mã hoá từng bản ghi thành đối tượng DWG theo bit.
   Theo tài liệu công khai "Open Design Specification for .dwg files" (Open Design Alliance). */
(function (CAD) {
  'use strict';

  /* ================== Ghi theo bit ================== */
  const f64 = new DataView(new ArrayBuffer(8));
  class BW {
    constructor(n = 256) { this.u = new Uint8Array(n); this.pos = 0; }
    need(bits) { const n = (this.pos + bits + 7) >> 3; if (n > this.u.length) { const a = new Uint8Array(Math.max(n, this.u.length * 2)); a.set(this.u); this.u = a; } }
    b(v) { this.need(1); if (v) this.u[this.pos >> 3] |= 0x80 >> (this.pos & 7); this.pos++; }
    bits(v, n) { for (let k = n - 1; k >= 0; k--) this.b((v >>> k) & 1); }
    bb(v) { this.bits(v, 2); }
    rc(v) {
      v &= 0xff; this.need(8); const i = this.pos >> 3, s = this.pos & 7;
      if (!s) this.u[i] |= v; else { this.u[i] |= v >> s; this.u[i + 1] |= (v << (8 - s)) & 0xff; }
      this.pos += 8;
    }
    rs(v) { this.rc(v); this.rc(v >> 8); }
    rl(v) { v >>>= 0; this.rs(v & 0xffff); this.rs(v >>> 16); }
    rd(v) { v = +v || 0; f64.setFloat64(0, v, true); for (let k = 0; k < 8; k++) this.rc(f64.getUint8(k)); }
    bytes(a) { for (let k = 0; k < a.length; k++) this.rc(a[k]); }
    bs(v) { v |= 0; if (v === 0) this.bb(2); else if (v === 256) this.bb(3); else if (v > 0 && v < 256) { this.bb(1); this.rc(v); } else { this.bb(0); this.rs(v & 0xffff); } }
    bl(v) { v |= 0; if (v === 0) this.bb(2); else if (v > 0 && v < 256) { this.bb(1); this.rc(v); } else { this.bb(0); this.rl(v); } }
    bd(v) { v = +v || 0; if (v === 0 && !Object.is(v, -0)) this.bb(2); else if (v === 1) this.bb(1); else { this.bb(0); this.rd(v); } }
    dd(v, def) {
      v = +v || 0; if (v === def) { this.bb(0); return; }
      f64.setFloat64(0, def, true); const d = []; for (let k = 0; k < 8; k++) d.push(f64.getUint8(k));
      f64.setFloat64(0, v, true); const a = []; for (let k = 0; k < 8; k++) a.push(f64.getUint8(k));
      if (a[4] === d[4] && a[5] === d[5] && a[6] === d[6] && a[7] === d[7]) { this.bb(1); for (let k = 0; k < 4; k++) this.rc(a[k]); }
      else if (a[6] === d[6] && a[7] === d[7]) { this.bb(2); this.rc(a[4]); this.rc(a[5]); for (let k = 0; k < 4; k++) this.rc(a[k]); }
      else { this.bb(3); this.rd(v); }
    }
    rd2(p) { this.rd(p.x); this.rd(p.y); }
    bd2(p) { this.bd(p.x); this.bd(p.y); }
    bd3(p) { this.bd(p.x); this.bd(p.y); this.bd(p.z || 0); }
    bt(v) { if (!v) this.b(1); else { this.b(0); this.bd(v); } }
    be(e) { if (!e || (e.x === 0 && e.y === 0 && e.z === 1)) this.b(1); else { this.b(0); this.bd3(e); } }
    mc(v) { // ký tự mô-đun có dấu
      const neg = v < 0; let a = Math.abs(v); const out = [];
      for (;;) { if (a < 0x40) { out.push(a | (neg ? 0x40 : 0)); break; } out.push(0x80 | (a & 0x7f)); a = Math.floor(a / 128); }
      for (const c of out) this.rc(c);
    }
    umc(v) { let a = v; for (;;) { const c = a & 0x7f; a = Math.floor(a / 128); if (a) this.rc(c | 0x80); else { this.rc(c); break; } } }
    h(code, v) {
      v = Math.max(0, Math.floor(v || 0)); const bs = []; while (v > 0) { bs.unshift(v & 0xff); v = Math.floor(v / 256); }
      this.rc((code << 4) | bs.length); for (const x of bs) this.rc(x);
    }
    /** Tham chiếu mềm (mã 4) tới handle khác, ghi tương đối như AutoCAD khi gần (6: +1, 8: −1, 10: +n, 12: −n) */
    rel(base, v) {
      if (!v) { this.h(4, 0); return; }
      if (v === base + 1) this.rc(0x60); else if (v === base - 1) this.rc(0x80);
      else { const d = v - base; const n = Math.abs(d); const len = (x) => { let k = 0; while (x > 0) { k++; x = Math.floor(x / 256); } return k; };
        if (len(n) <= len(v)) this.h(d > 0 ? 10 : 12, n); else this.h(4, v); }
    }
    t(s) { const a = encAnsi(s); this.bs(a.length); this.bytes(a); }
    /** Cắt gọn thành mảng byte (đủ số byte chứa các bit đã ghi) */
    done() { return this.u.slice(0, (this.pos + 7) >> 3); }
  }

  /* ================== CRC 16 (đa thức 0xA001) ================== */
  const CRCT = new Uint16Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; CRCT[i] = c; }
  const crc16 = (seed, a, s = 0, e = a.length) => { let d = seed; for (let i = s; i < e; i++) d = (d >>> 8) ^ CRCT[(a[i] ^ d) & 0xff]; return d; };

  /* ================== Chữ: ANSI 1252, ký tự ngoài bảng mã → \U+XXXX (như AutoCAD) ================== */
  const W1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e,
    0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
  function encAnsi(s) {
    s = String(s == null ? '' : s); const out = [];
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) out.push(c);
      else if (W1252[c]) out.push(W1252[c]);
      else { const units = c > 0xffff ? [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)] : [c]; for (const u of units) for (const x of '\\U+' + u.toString(16).toUpperCase().padStart(4, '0')) out.push(x.charCodeAt(0)); }
    }
    return out;
  }

  /* ================== Đọc DXF do CADIQQ ghi thành các bản ghi ================== */
  function dxfRecords(txt) {
    const L = txt.split(/\r?\n/); const recs = []; let cur = null;
    for (let i = 0; i + 1 < L.length; i += 2) {
      const code = parseInt(L[i], 10); const v = L[i + 1];
      if (code === 0) { cur = { type: v.trim(), g: [] }; recs.push(cur); } else if (cur) cur.g.push([code, v]);
    }
    return recs;
  }
  /** Tách phần chung: handle, chủ, phản ứng, từ điển mở rộng, XDATA; còn lại là phần riêng (body) */
  function prep(r) {
    const body = []; r.reactors = []; r.xdict = 0; r.xdata = []; let grp = null; let xd = null;
    for (const [c, v] of r.g) {
      if (xd) { if (c === 1001) { xd = { app: v, g: [] }; r.xdata.push(xd); } else xd.g.push([c, v]); continue; }
      if (c === 1001) { xd = { app: v, g: [] }; r.xdata.push(xd); continue; }
      if (c === 102) { grp = v.startsWith('{') ? v : null; continue; }
      if (grp) { if (grp === '{ACAD_REACTORS' && c === 330) r.reactors.push(parseInt(v, 16)); else if (grp === '{ACAD_XDICTIONARY' && c === 360) r.xdict = parseInt(v, 16); continue; }
      if ((c === 5 || c === 105) && r.h == null) { r.h = parseInt(v, 16); continue; }
      if (c === 330 && r.owner == null) { r.owner = parseInt(v, 16) || 0; continue; }
      if (c === 100) { body.push([c, v]); continue; }
      body.push([c, v]);
    }
    r.body = body; return r;
  }
  const fv = (r, c, def) => { for (const [k, v] of r.body) if (k === c) return v; return def; };
  const fn = (r, c, def = 0) => { const v = fv(r, c); if (v == null) return def; const x = parseFloat(v); return isFinite(x) ? x : def; };
  const fs_ = (r, c, def = '') => { const v = fv(r, c); return v == null ? def : v; };
  const fall = (r, c) => r.body.filter((x) => x[0] === c).map((x) => x[1]);
  const fp = (r, c, def = { x: 0, y: 0, z: 0 }) => { const x = fv(r, c); if (x == null) return def; return { x: parseFloat(x) || 0, y: fn(r, c + 10), z: fn(r, c + 20) }; };
  const has = (r, c) => r.body.some((x) => x[0] === c);
  const D2R = Math.PI / 180;
  const LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  const lwIdx = (v) => { if (v === -1) return 29; if (v === -2) return 30; if (v == null || v < 0) return 31; let b = 0; LW.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(LW[b] - v)) b = i; }); return b; };
  const ext3 = (r) => fp(r, 210, { x: 0, y: 0, z: 1 });
  /** Trục UCS: vectơ 0 (DXF thiếu) → giá trị mặc định */
  const axis = (r, c, def) => { const p = fp(r, c, def); return p.x || p.y || p.z ? p : def; };

  /* Số kiểu đối tượng cố định */
  const T = { TEXT: 1, ATTRIB: 2, ATTDEF: 3, BLOCK: 4, ENDBLK: 5, SEQEND: 6, INSERT: 7, MINSERT: 8, VERTEX_2D: 10, POLYLINE_2D: 15, ARC: 17, CIRCLE: 18, LINE: 19,
    DIMENSION_ORDINATE: 20, DIMENSION_LINEAR: 21, DIMENSION_ALIGNED: 22, DIMENSION_ANG3PT: 23, DIMENSION_ANG2LN: 24, DIMENSION_RADIUS: 25, DIMENSION_DIAMETER: 26,
    POINT: 27, SOLID: 31, TRACE: 32, VIEWPORT: 34, ELLIPSE: 35, SPLINE: 36, DICTIONARY: 42, MTEXT: 44, LEADER: 45, TOLERANCE: 46,
    BLOCK_CONTROL: 48, BLOCK_HEADER: 49, LAYER_CONTROL: 50, LAYER: 51, STYLE_CONTROL: 52, STYLE: 53, LTYPE_CONTROL: 56, LTYPE: 57, VIEW_CONTROL: 60, UCS_CONTROL: 62,
    VPORT_CONTROL: 64, VPORT: 65, APPID_CONTROL: 66, APPID: 67, DIMSTYLE_CONTROL: 68, DIMSTYLE: 69, VX_CONTROL: 70, MLINESTYLE: 73, LWPOLYLINE: 77, HATCH: 78 };
  const DIM_T = ['DIMENSION_LINEAR', 'DIMENSION_ALIGNED', 'DIMENSION_ANG2LN', 'DIMENSION_DIAMETER', 'DIMENSION_RADIUS', 'DIMENSION_ANG3PT', 'DIMENSION_ORDINATE'];
  /* Lớp (số kiểu ≥ 500) */
  const CLASSES = [
    { dxf: 'ACDBDICTIONARYWDFLT', cpp: 'AcDbDictionaryWithDefault' },
    { dxf: 'ACDBPLACEHOLDER', cpp: 'AcDbPlaceHolder' },
    { dxf: 'LAYOUT', cpp: 'AcDbLayout' },
  ];
  const SENT = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
  const S_HDR = [SENT('cf7b1f23fdde38a95f7c68b84e6d335f'), SENT('3084e0dc0221c756a0839747b192cca0')];
  const S_CLS = [SENT('8da1c4b8c4a9f8c5c0dcf45fe7cfb68a'), SENT('725e3b473b56073a3f230ba018304975')];
  const S_FILE = SENT('95a04e2899821ae55e41e05f9d3a4d00');
  const S_IMG = [SENT('1f256d07d43628289d57ca3f9d44102b'), SENT('e0da92f82bc9d7d762a835c062bbefd4')];
  const S_HDR2 = [SENT('d47b21ce28939fbf53244009123caa01'), SENT('2b84de31d76c6040acdbbff6edc355fe')];

  /* Mặc định kích thước (giống bản ODA ghi cho bản vẽ hệ mét) */
  const DIMDEF = { DIMPOST: '', DIMAPOST: '', DIMSCALE: 1, DIMASZ: 2.5, DIMEXO: 0.625, DIMDLI: 3.75, DIMEXE: 1.25, DIMRND: 0, DIMDLE: 0, DIMTP: 0, DIMTM: 0,
    DIMTOL: 0, DIMLIM: 0, DIMTIH: 0, DIMTOH: 0, DIMSE1: 0, DIMSE2: 0, DIMTAD: 1, DIMZIN: 8, DIMAZIN: 0, DIMTXT: 2.5, DIMCEN: 2.5, DIMTSZ: 0, DIMALTF: 25.4, DIMLFAC: 1,
    DIMTVP: 0, DIMTFAC: 1, DIMGAP: 0.625, DIMALTRND: 0, DIMALT: 0, DIMALTD: 2, DIMTOFL: 1, DIMSAH: 0, DIMTIX: 0, DIMSOXD: 0, DIMCLRD: 0, DIMCLRE: 0, DIMCLRT: 0,
    DIMADEC: 0, DIMDEC: 2, DIMTDEC: 2, DIMALTU: 2, DIMALTTD: 2, DIMAUNIT: 0, DIMFRAC: 0, DIMLUNIT: 2, DIMDSEP: 44, DIMTMOVE: 0, DIMJUST: 0, DIMSD1: 0, DIMSD2: 0,
    DIMTOLJ: 1, DIMTZIN: 8, DIMALTZ: 0, DIMALTTZ: 0, DIMUPT: 0, DIMATFIT: 3, DIMLWD: -2, DIMLWE: -2 };
  /* Mã DXF của biến kích thước trong bảng DIMSTYLE */
  const DIMCODE = { DIMPOST: 3, DIMAPOST: 4, DIMSCALE: 40, DIMASZ: 41, DIMEXO: 42, DIMDLI: 43, DIMEXE: 44, DIMRND: 45, DIMDLE: 46, DIMTP: 47, DIMTM: 48, DIMTOL: 71, DIMLIM: 72,
    DIMTIH: 73, DIMTOH: 74, DIMSE1: 75, DIMSE2: 76, DIMTAD: 77, DIMZIN: 78, DIMAZIN: 79, DIMTXT: 140, DIMCEN: 141, DIMTSZ: 142, DIMALTF: 143, DIMLFAC: 144, DIMTVP: 145, DIMTFAC: 146,
    DIMGAP: 147, DIMALTRND: 148, DIMALT: 170, DIMALTD: 171, DIMTOFL: 172, DIMSAH: 173, DIMTIX: 174, DIMSOXD: 175, DIMCLRD: 176, DIMCLRE: 177, DIMCLRT: 178, DIMADEC: 179, DIMDEC: 271,
    DIMTDEC: 272, DIMALTU: 273, DIMALTTD: 274, DIMAUNIT: 275, DIMFRAC: 276, DIMLUNIT: 277, DIMDSEP: 278, DIMTMOVE: 279, DIMJUST: 280, DIMSD1: 281, DIMSD2: 282, DIMTOLJ: 283,
    DIMTZIN: 284, DIMALTZ: 285, DIMALTTZ: 286, DIMUPT: 288, DIMATFIT: 289, DIMLWD: 371, DIMLWE: 372 };
  /** Phần biến kích thước dùng chung cho Header và DIMSTYLE (thứ tự của R2000) */
  function dimVars(w, v, hd) {
    const B = (k) => w.b(v[k] ? 1 : 0), BS = (k) => w.bs(v[k] | 0), BD = (k) => w.bd(+v[k] || 0);
    if (hd) { w.t(v.DIMPOST); w.t(v.DIMAPOST); }
    else { w.t(v.DIMPOST); w.t(v.DIMAPOST); }
    BD('DIMSCALE'); BD('DIMASZ'); BD('DIMEXO'); BD('DIMDLI'); BD('DIMEXE'); BD('DIMRND'); BD('DIMDLE'); BD('DIMTP'); BD('DIMTM');
    B('DIMTOL'); B('DIMLIM'); B('DIMTIH'); B('DIMTOH'); B('DIMSE1'); B('DIMSE2'); BS('DIMTAD'); BS('DIMZIN'); BS('DIMAZIN');
    BD('DIMTXT'); BD('DIMCEN'); BD('DIMTSZ'); BD('DIMALTF'); BD('DIMLFAC'); BD('DIMTVP'); BD('DIMTFAC'); BD('DIMGAP'); BD('DIMALTRND');
    B('DIMALT'); BS('DIMALTD'); B('DIMTOFL'); B('DIMSAH'); B('DIMTIX'); B('DIMSOXD'); BS('DIMCLRD'); BS('DIMCLRE'); BS('DIMCLRT');
    BS('DIMADEC'); BS('DIMDEC'); BS('DIMTDEC'); BS('DIMALTU'); BS('DIMALTTD'); BS('DIMAUNIT'); BS('DIMFRAC'); BS('DIMLUNIT'); BS('DIMDSEP'); BS('DIMTMOVE'); BS('DIMJUST');
    B('DIMSD1'); B('DIMSD2'); BS('DIMTOLJ'); BS('DIMTZIN'); BS('DIMALTZ'); BS('DIMALTTZ'); B('DIMUPT'); BS('DIMATFIT');
  }

  /* ================== Ghi ================== */
  /** Bản vẽ → DWG 2000 (Uint8Array). opts.dxf: dùng sẵn nội dung DXF R2018 (để thử) */
  function write(doc, opts = {}) {
    const txt = opts.dxf || CAD.DXF.save2018(doc);
    const recs = dxfRecords(txt);
    /* --- chia theo phần --- */
    let sec = null; const S = { HEADER: [], CLASSES: [], TABLES: [], BLOCKS: [], ENTITIES: [], OBJECTS: [] };
    for (const r of recs) {
      if (r.type === 'SECTION') { sec = (r.g.find((x) => x[0] === 2) || [])[1]; continue; }
      if (r.type === 'ENDSEC' || r.type === 'EOF') { sec = null; continue; }
      if (sec && S[sec]) S[sec].push(r);
    }
    // biến Header DXF: { $NAME: { code: value } }
    const HV = {}; { let cur = null; for (const r of recs) if (r.type === 'SECTION' && r.g[0] && r.g[0][1] === 'HEADER') { for (const [c, v] of r.g.slice(1)) { if (c === 9) { cur = HV[v] = {}; } else if (cur) cur[c] = v; } } }
    const hvN = (k, c, def) => { const x = HV[k] && HV[k][c]; const n = x == null ? NaN : parseFloat(x); return isFinite(n) ? n : def; };
    const hvS = (k, c, def) => (HV[k] && HV[k][c] != null ? HV[k][c] : def);

    /* --- tập đối tượng theo handle --- */
    const all = new Map(); // h → bản ghi
    let maxH = 0; const addR = (r) => { prep(r); if (r.h == null || !isFinite(r.h)) return null; all.set(r.h, r); if (r.h > maxH) maxH = r.h; return r; };
    // bảng: TABLE … ENDTAB
    const tables = {}; let tb = null;
    for (const r of S.TABLES) {
      if (r.type === 'TABLE') { prep(r); tb = { name: fs_(r, 2), ctl: r, items: [] }; tables[tb.name] = tb; if (r.h != null) { all.set(r.h, r); maxH = Math.max(maxH, r.h); } continue; }
      if (r.type === 'ENDTAB') { tb = null; continue; }
      if (tb && addR(r)) tb.items.push(r);
    }
    // khối: BLOCK … ENDBLK
    const blockEnts = new Map(); let cb = null;
    for (const r of S.BLOCKS) {
      if (!addR(r)) continue;
      if (r.type === 'BLOCK') { cb = { blk: r, ents: [], end: null }; blockEnts.set(r.owner, cb); continue; }
      if (r.type === 'ENDBLK') { if (cb) cb.end = r; cb = null; continue; }
      if (cb) cb.ents.push(r);
    }
    const ents = []; for (const r of S.ENTITIES) if (addR(r)) ents.push(r);
    const objs = []; for (const r of S.OBJECTS) if (addR(r)) objs.push(r);
    let nextH = Math.max(maxH + 1, parseInt(hvS('$HANDSEED', 5, '0'), 16) || 0);
    const newH = () => nextH++;

    /* --- tra cứu tên → handle --- */
    const byName = (tbl) => { const m = new Map(); for (const r of (tables[tbl] || { items: [] }).items) m.set(fs_(r, 2).toUpperCase(), r.h); return m; };
    const layerH = byName('LAYER'), ltypeH = byName('LTYPE'), styleH = byName('STYLE'), appH = byName('APPID'), dimH = byName('DIMSTYLE'), brH = byName('BLOCK_RECORD');
    const ctl = (n) => (tables[n] && tables[n].ctl.h) || 0;
    const msH = brH.get('*MODEL_SPACE'); let psH = brH.get('*PAPER_SPACE');
    const ltByLayer = ltypeH.get('BYLAYER'), ltByBlock = ltypeH.get('BYBLOCK'), ltCont = ltypeH.get('CONTINUOUS');
    const vxCtl = newH();
    const nod = objs.find((o) => o.type === 'DICTIONARY' && !o.owner) || objs.find((o) => o.type === 'DICTIONARY');
    const nodItem = (name) => { if (!nod) return 0; let k = null; for (const [c, v] of nod.body) { if (c === 3) k = v; else if ((c === 350 || c === 360) && k === name) return parseInt(v, 16); } return 0; };
    // DWG bắt buộc có *Paper_Space: bản vẽ chưa có layout giấy → tạo "Layout1" rỗng
    if (!psH && tables.BLOCK_RECORD) {
      const hx = (h) => h.toString(16).toUpperCase(); const brh = newH(), loh = newH(); const ld = objs.find((o) => o.h === nodItem('ACAD_LAYOUT'));
      const br = prep({ type: 'BLOCK_RECORD', g: [[5, hx(brh)], [330, hx(ctl('BLOCK_RECORD'))], [2, '*Paper_Space'], [340, hx(ld ? loh : 0)], [70, '0']] });
      all.set(brh, br); tables.BLOCK_RECORD.items.push(br); brH.set('*PAPER_SPACE', brh); psH = brh;
      if (ld) {
        const lo = prep({ type: 'LAYOUT', g: [[5, hx(loh)], [102, '{ACAD_REACTORS'], [330, hx(ld.h)], [102, '}'], [330, hx(ld.h)], [100, 'AcDbPlotSettings'], [2, 'none_device'], [44, '420'], [45, '297'], [70, '688'], [72, '1'],
          [100, 'AcDbLayout'], [1, 'Layout1'], [70, '1'], [71, '1'], [11, '420'], [21, '297'], [330, hx(brh)]] });
        all.set(loh, lo); objs.push(lo); ld.body.push([3, 'Layout1'], [350, hx(loh)]);
      }
    }

    /* --- danh sách đối tượng hình của từng bản ghi khối (gồm cả ATTRIB/SEQEND con của INSERT) --- */
    const lists = new Map(); // brH → [đối tượng hình cấp trên]
    const subOf = new Map(); // INSERT/POLYLINE h → [ATTRIB/VERTEX…], seqend
    const pushTop = (owner, r) => { let l = lists.get(owner); if (!l) lists.set(owner, l = []); l.push(r); };
    const absorb = (arr, ownerOf) => {
      let parent = null;
      for (const r of arr) {
        if ((r.type === 'ATTRIB' || r.type === 'VERTEX') && parent) { parent.sub.push(r); continue; }
        if (r.type === 'SEQEND' && parent) { parent.seq = r; parent = null; continue; }
        parent = null;
        pushTop(ownerOf(r), r);
        if ((r.type === 'INSERT' && fn(r, 66) === 1) || r.type === 'POLYLINE') { parent = { sub: [], seq: null }; subOf.set(r.h, parent); }
      }
    };
    for (const [bh, b] of blockEnts) absorb(b.ents, () => bh);
    absorb(ents, (r) => r.owner || msH);
    // INSERT tham chiếu từng khối (để ghi danh sách chèn của BLOCK_HEADER)
    const insertsOf = new Map();
    for (const l of lists.values()) for (const r of l) if (r.type === 'INSERT') { const b = brH.get(fs_(r, 2).toUpperCase()); if (b) { let a = insertsOf.get(b); if (!a) insertsOf.set(b, a = []); a.push(r.h); } }

    /* ================== Mã hoá đối tượng ================== */
    const out = new Map(); // h → Uint8Array (MS + dữ liệu + CRC)
    const eedOf = (r) => {
      const list = [];
      for (const x of r.xdata) {
        const ah = appH.get(String(x.app).toUpperCase()); if (!ah) continue;
        const w = new BW(); let ok = true;
        for (const [c, v] of x.g) {
          if (c === 1000 || c === 1003) {
            // chuỗi dài (> 255 byte sau khi mã hoá) → chia nhiều chuỗi
            let s = String(v); while (s.length) { let n = s.length; while (encAnsi(s.slice(0, n)).length > 255) n = Math.max(1, n >> 1); const a = encAnsi(s.slice(0, n)); w.rc(0); w.rc(a.length); w.rc(0); w.rc(30); w.bytes(a); s = s.slice(n); }
            if (!String(v).length) { w.rc(0); w.rc(0); w.rc(0); w.rc(30); }
          } else if (c === 1002) { w.rc(2); w.rc(String(v).trim() === '}' ? 1 : 0); }
          else if (c === 1005) { w.rc(5); const hv = String(v).trim().padStart(16, '0'); for (let k = 0; k < 8; k++) w.rc(parseInt(hv.substr(k * 2, 2), 16)); }
          else if (c >= 1010 && c <= 1013) { w.rc(c - 1000); w.rd(parseFloat(v) || 0); }
          else if (c >= 1020 && c <= 1023) { w.rd(parseFloat(v) || 0); }
          else if (c >= 1030 && c <= 1033) { w.rd(parseFloat(v) || 0); }
          else if (c >= 1040 && c <= 1042) { w.rc(c - 1000); w.rd(parseFloat(v) || 0); }
          else if (c === 1070) { w.rc(70); w.rs(parseInt(v, 10) & 0xffff); }
          else if (c === 1071) { w.rc(71); w.rl(parseInt(v, 10)); }
        }
        if (ok) list.push({ ah, data: w.done() });
      }
      // màu thật (420) → EED của ACAD "RTTcAl" như ODA ghi cho DWG 2000
      const tc = fv(r, 420); const acad = appH.get('ACAD');
      if (tc != null && acad) {
        const w = new BW(); const str = (t) => { const a = encAnsi(t); w.rc(0); w.rc(a.length); w.rc(0); w.rc(30); w.bytes(a); };
        const aci = Math.abs(parseInt(fv(r, 62, '7'), 10)) & 0xff; str('RTTcAl'); w.rc(70); w.rs(0x9200 | aci); /* byte thấp: chỉ số ACI */ w.rc(71); w.rl((0xc2000000 | (parseInt(tc, 10) & 0xffffff)) >>> 0); str('$$NoName$$');
        const ex = list.find((x) => x.ah === acad); const a = w.done();
        if (ex) { const m = new Uint8Array(a.length + ex.data.length); m.set(a); m.set(ex.data, a.length); ex.data = m; list.splice(list.indexOf(ex), 1); list.unshift(ex); }
        else list.unshift({ ah: acad, data: a });
      }
      // mỗi ứng dụng một khối EED
      for (let i = 0; i < list.length; i++) for (let j = list.length - 1; j > i; j--) if (list[j].ah === list[i].ah) { const m = new Uint8Array(list[i].data.length + list[j].data.length); m.set(list[i].data); m.set(list[j].data, list[i].data.length); list[i].data = m; list.splice(j, 1); }
      return list;
    };
    /** Đóng gói: phần dữ liệu (bit) + luồng handle → MS kích thước + byte + CRC */
    const pack = (h, d, hw) => {
      const bitsize = d.pos; // vị trí bắt đầu luồng handle tính từ đầu (sau MS)
      // RL bitsize nằm ngay sau số kiểu: ghi lại vào chỗ đã chừa
      d.patchBitsize(bitsize);
      const hb = hw.done(); for (let k = 0; k < hw.pos; k++) d.b((hb[k >> 3] >> (7 - (k & 7))) & 1);
      const data = d.done();
      const m = new BW(); m.msz(data.length); m.bytes(data); const body = m.done();
      const crc = crc16(0xc0c1, body); const o = new Uint8Array(body.length + 2); o.set(body); o[body.length] = crc & 0xff; o[body.length + 1] = crc >> 8;
      out.set(h, o);
    };
    /** Bắt đầu một đối tượng: số kiểu, chỗ chừa bitsize, handle, EED */
    const begin = (type, h, r) => {
      const d = new BW(); d.bs(type); const at = d.pos; d.rl(0);
      d.patchBitsize = (v) => { const p = d.pos; d.pos = at; for (let k = 0; k < 32; k++) { const i = (at + k) >> 3; d.u[i] &= ~(0x80 >> ((at + k) & 7)); } d.rl(v); d.pos = p; };
      d.h(0, h);
      for (const e of r ? eedOf(r) : []) { d.bs(e.data.length); d.h(5, e.ah); d.bytes(e.data); }
      d.bs(0);
      return d;
    };
    /** Đối tượng không phải hình */
    const objStart = (type, r, h = r.h) => { const d = begin(type, h, r); d.bl((r && r.reactors.length) || 0); return d; };
    const objHandles = (r, owner) => { const hw = new BW(); hw.h(4, owner != null ? owner : (r && r.owner) || 0); for (const x of (r && r.reactors) || []) hw.h(4, x); hw.h(3, (r && r.xdict) || 0); return hw; };
    /** Đối tượng hình: dữ liệu chung */
    const entStart = (type, r, ctx) => {
      const d = begin(type, r.h, r);
      d.b(0); // không có hình đại diện
      const nolinks = ctx.prev === r.h - 1 && ctx.next === r.h + 1; // trước/sau liền handle: không cần ghi
      d.bb(ctx.mode); d.bl(r.reactors.length); d.b(nolinks ? 1 : 0);
      const c = fv(r, 62); d.bs(c == null ? 256 : parseInt(c, 10));
      d.bd(fn(r, 48, 1));
      const lt = fs_(r, 6, 'BYLAYER').toUpperCase(); const lf = lt === 'BYLAYER' ? 0 : lt === 'BYBLOCK' ? 1 : lt === 'CONTINUOUS' ? 2 : (ltypeH.get(lt) ? 3 : 0);
      d.bb(lf); d.bb(0); // kiểu in theo lớp
      d.bs(fn(r, 60, 0)); d.rc(lwIdx(has(r, 370) ? fn(r, 370) : -1));
      const hw = new BW();
      if (ctx.mode === 0) hw.h(4, ctx.owner);
      for (const x of r.reactors) hw.h(4, x);
      hw.h(3, r.xdict || 0);
      if (!nolinks) { hw.rel(r.h, ctx.prev || 0); hw.rel(r.h, ctx.next || 0); }
      hw.h(5, layerH.get(fs_(r, 8, '0').toUpperCase()) || layerH.get('0') || 0);
      if (lf === 3) hw.h(5, ltypeH.get(lt));
      return { d, hw };
    };
    const tableStart = (type, r) => { const d = objStart(type, r); d.t(fs_(r, 2)); d.b(1); d.bs(0); d.b(0); return d; };

    /* --- từng loại đối tượng hình --- */
    const textData = (d, r, att) => {
      const ip = fp(r, 10); const hasAl = has(r, 11); const ap = fp(r, 11, ip);
      const rot = fn(r, 50) * D2R, ht = fn(r, 40, 2.5), wf = fn(r, 41, 1), obl = fn(r, 51) * D2R, gen = fn(r, 71), ha = fn(r, 72), va = fn(r, att ? 74 : 73);
      let df = 0; if (!ip.z) df |= 1; if (!hasAl) df |= 2; if (!obl) df |= 4; if (!rot) df |= 8; if (wf === 1) df |= 0x10; if (!gen) df |= 0x20; if (!ha) df |= 0x40; if (!va) df |= 0x80;
      d.rc(df); if (!(df & 1)) d.rd(ip.z); d.rd2(ip); if (!(df & 2)) { d.dd(ap.x, ip.x); d.dd(ap.y, ip.y); }
      d.be(ext3(r)); d.bt(fn(r, 39));
      if (!(df & 4)) d.rd(obl); if (!(df & 8)) d.rd(rot); d.rd(ht); if (!(df & 0x10)) d.rd(wf);
      d.t(fs_(r, 1)); if (!(df & 0x20)) d.bs(gen); if (!(df & 0x40)) d.bs(ha); if (!(df & 0x80)) d.bs(va);
    };
    const styleOf = (r) => styleH.get(fs_(r, 7, 'Standard').toUpperCase()) || styleH.get('STANDARD') || 0;
    const ENT = {
      LINE(d, r) {
        const a = fp(r, 10), b = fp(r, 11); const zz = !a.z && !b.z;
        d.b(zz ? 1 : 0); d.rd(a.x); d.dd(b.x, a.x); d.rd(a.y); d.dd(b.y, a.y); if (!zz) { d.rd(a.z); d.dd(b.z, a.z); }
        d.bt(fn(r, 39)); d.be(ext3(r));
      },
      CIRCLE(d, r) { d.bd3(fp(r, 10)); d.bd(fn(r, 40)); d.bt(fn(r, 39)); d.be(ext3(r)); },
      ARC(d, r) { d.bd3(fp(r, 10)); d.bd(fn(r, 40)); d.bt(fn(r, 39)); d.be(ext3(r)); d.bd(fn(r, 50) * D2R); d.bd(fn(r, 51) * D2R); },
      POINT(d, r) { const p = fp(r, 10); d.bd(p.x); d.bd(p.y); d.bd(p.z); d.bt(fn(r, 39)); d.be(ext3(r)); d.bd(fn(r, 50) * D2R); },
      ELLIPSE(d, r) { d.bd3(fp(r, 10)); d.bd3(fp(r, 11)); d.bd3(ext3(r)); d.bd(fn(r, 40, 1)); d.bd(fn(r, 41)); d.bd(fn(r, 42, Math.PI * 2)); },
      SOLID(d, r) { const p = [10, 11, 12, 13].map((c) => fp(r, c, fp(r, 12))); d.bt(fn(r, 39)); d.bd(p[0].z); for (const q of p) d.rd2(q); d.be(ext3(r)); },
      TEXT(d, r, X) { textData(d, r, false); X.hw.h(5, styleOf(r)); },
      ATTRIB(d, r, X) { textData(d, r, true); d.t(fs_(r, 2)); d.bs(0); d.rc(fn(r, 70)); X.hw.h(5, styleOf(r)); },
      ATTDEF(d, r, X) { textData(d, r, true); d.t(fs_(r, 2)); d.bs(0); d.rc(fn(r, 70)); d.t(fs_(r, 3)); X.hw.h(5, styleOf(r)); },
      MTEXT(d, r, X) {
        d.bd3(fp(r, 10)); d.bd3(ext3(r));
        let xd = fp(r, 11, null); if (!xd) { const a = fn(r, 50) * D2R; xd = { x: Math.cos(a), y: Math.sin(a), z: 0 }; } d.bd3(xd);
        d.bd(fn(r, 41)); d.bd(fn(r, 40, 2.5)); d.bs(fn(r, 71, 1)); d.bs(fn(r, 72, 1)); d.bd(fn(r, 42)); d.bd(fn(r, 43));
        d.t(fall(r, 3).join('') + fs_(r, 1)); d.bs(fn(r, 73, 1)); d.bd(fn(r, 44, 1)); d.b(0);
        X.hw.h(5, styleOf(r));
      },
      LWPOLYLINE(d, r) {
        const xs = fall(r, 10), ys = fall(r, 20); const pts = xs.map((x, i) => ({ x: parseFloat(x) || 0, y: parseFloat(ys[i]) || 0, b: 0 }));
        // độ phình (42) gắn với đỉnh đứng trước
        { let i = -1; for (const [c, v] of r.body) { if (c === 10) i++; else if (c === 42 && i >= 0) pts[i].b = parseFloat(v) || 0; } }
        const fl70 = fn(r, 70); const cw = fn(r, 43), el = fn(r, 38), th = fn(r, 39), ex = ext3(r);
        const nb = pts.some((p) => p.b);
        let fl = 0; if (fl70 & 1) fl |= 512; if (fl70 & 128) fl |= 256; if (cw) fl |= 4; if (el) fl |= 8; if (th) fl |= 2; if (!(ex.x === 0 && ex.y === 0 && ex.z === 1)) fl |= 1; if (nb) fl |= 16;
        d.bs(fl); if (fl & 4) d.bd(cw); if (fl & 8) d.bd(el); if (fl & 2) d.bd(th); if (fl & 1) d.bd3(ex);
        d.bl(pts.length); if (nb) d.bl(pts.length);
        pts.forEach((p, i) => { if (!i) d.rd2(p); else { d.dd(p.x, pts[i - 1].x); d.dd(p.y, pts[i - 1].y); } });
        if (nb) for (const p of pts) d.bd(p.b);
      },
      SPLINE(d, r) {
        const fl = fn(r, 70), deg = fn(r, 71, 3); const knots = fall(r, 40).map(Number); const cx = fall(r, 10), cy = fall(r, 20), cz = fall(r, 30), wts = fall(r, 41).map(Number);
        const ctrl = cx.map((x, i) => ({ x: +x, y: +cy[i] || 0, z: +cz[i] || 0 }));
        if (ctrl.length) {
          const rat = !!(fl & 4) && wts.length === ctrl.length;
          d.bl(1); d.bl(deg); d.b(rat ? 1 : 0); d.b(fl & 1 ? 1 : 0); d.b(fl & 2 ? 1 : 0); d.bd(fn(r, 42, 1e-10)); d.bd(fn(r, 43, 1e-10));
          d.bl(knots.length); d.bl(ctrl.length); d.b(rat ? 1 : 0);
          for (const k of knots) d.bd(k); ctrl.forEach((p, i) => { d.bd3(p); if (rat) d.bd(wts[i]); });
        } else {
          const fx = fall(r, 11), fy = fall(r, 21), fz = fall(r, 31); const fit = fx.map((x, i) => ({ x: +x, y: +fy[i] || 0, z: +fz[i] || 0 }));
          d.bl(2); d.bl(deg); d.bd(fn(r, 44, 1e-10)); d.bd3(fp(r, 12)); d.bd3(fp(r, 13)); d.bl(fit.length); for (const p of fit) d.bd3(p);
        }
      },
      INSERT(d, r, X) {
        const ip = fp(r, 10); const sx = fn(r, 41, 1), sy = fn(r, 42, 1), sz = fn(r, 43, 1);
        d.bd3(ip);
        if (sx === 1 && sy === 1 && sz === 1) d.bb(3);
        else if (sx === 1) { d.bb(1); d.dd(sy, 1); d.dd(sz, 1); }
        else if (sx === sy && sx === sz) { d.bb(2); d.rd(sx); }
        else { d.bb(0); d.rd(sx); d.dd(sy, sx); d.dd(sz, sx); }
        d.bd(fn(r, 50) * D2R); d.bd3(ext3(r));
        const sub = subOf.get(r.h); const att = sub && sub.sub.length ? sub : null; d.b(att ? 1 : 0);
        if (X.minsert) { d.bs(fn(r, 70, 1)); d.bs(fn(r, 71, 1)); d.bd(fn(r, 44)); d.bd(fn(r, 45)); }
        X.hw.h(5, brH.get(fs_(r, 2).toUpperCase()) || 0);
        if (att) { X.hw.h(4, att.sub[0].h); X.hw.h(4, att.sub[att.sub.length - 1].h); X.hw.h(3, att.seq ? att.seq.h : 0); }
      },
      DIMENSION(d, r, X) {
        const t = fn(r, 70) & 7; const p = (c) => fp(r, c);
        d.bd3(ext3(r)); d.rd2(p(11)); d.bd(p(11).z);
        { const f = fn(r, 70); d.rc((f & 128 ? 0 : 1) | (f & 32 ? 2 : 0) | (f & 64 ? 4 : 0) | 8); }
        d.t(fs_(r, 1)); d.bd(fn(r, 53) * D2R); d.bd(fn(r, 51) * D2R); d.bd3({ x: 1, y: 1, z: 1 }); d.bd(0);
        d.bs(fn(r, 71, 5)); d.bs(fn(r, 72, 1)); d.bd(fn(r, 41, 1)); d.bd(fn(r, 42));
        d.rd2(p(12));
        switch (t) {
          case 0: d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(10)); d.bd(fn(r, 52) * D2R); d.bd(fn(r, 50) * D2R); break;
          case 1: d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(10)); d.bd(fn(r, 52) * D2R); break;
          case 2: d.rd2(p(16)); d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(15)); d.bd3(p(10)); break;
          case 4: d.bd3(p(10)); d.bd3(p(15)); d.bd(fn(r, 40)); break;
          case 3: d.bd3(p(15)); d.bd3(p(10)); d.bd(fn(r, 40)); break;
          case 5: d.bd3(p(10)); d.bd3(p(13)); d.bd3(p(14)); d.bd3(p(15)); break;
          case 6: d.bd3(p(10)); d.bd3(p(13)); d.bd3(p(14)); d.rc(fn(r, 70) & 64 ? 1 : 0); break;
        }
        X.hw.h(5, dimH.get(fs_(r, 3, 'Standard').toUpperCase()) || dimH.get('STANDARD') || 0);
        X.hw.h(5, brH.get(fs_(r, 2).toUpperCase()) || 0);
      },
      TOLERANCE(d, r, X) { d.bd3(fp(r, 10)); d.bd3(fp(r, 11, { x: 1, y: 0, z: 0 })); d.bd3(ext3(r)); d.t(fs_(r, 1)); X.hw.h(5, dimH.get(fs_(r, 3, 'Standard').toUpperCase()) || dimH.get('STANDARD') || 0); },
      VIEWPORT(d, r, X) {
        d.bd3(fp(r, 10)); d.bd(fn(r, 40)); d.bd(fn(r, 41));
        d.bd3(fp(r, 17)); d.bd3(fp(r, 16, { x: 0, y: 0, z: 1 })); d.bd(fn(r, 51) * D2R); d.bd(fn(r, 45)); d.bd(fn(r, 42, 50)); d.bd(fn(r, 43)); d.bd(fn(r, 44)); d.bd(fn(r, 50) * D2R);
        d.rd2(fp(r, 12)); d.rd2(fp(r, 13)); d.rd2(fp(r, 14, { x: 10, y: 10 })); d.rd2(fp(r, 15, { x: 10, y: 10 })); d.bs(fn(r, 72, 1000));
        const frz = fall(r, 331).map((h) => parseInt(h, 16)).filter((h) => all.has(h));
        d.bl(frz.length); d.bl(fn(r, 90)); d.t(fs_(r, 1)); d.rc(fn(r, 281)); d.b(fn(r, 74) ? 1 : 0); d.b(1);
        d.bd3(fp(r, 110)); d.bd3(axis(r, 111, { x: 1, y: 0, z: 0 })); d.bd3(axis(r, 112, { x: 0, y: 1, z: 0 })); d.bd(fn(r, 146)); d.bs(fn(r, 79));
        for (const h of frz) X.hw.h(5, h);
        const clip = parseInt(fs_(r, 340, '0'), 16) || 0; X.hw.h(5, all.has(clip) ? clip : 0);
        X.hw.h(5, 0); X.hw.h(5, 0); X.hw.h(5, 0);
      },
      HATCH(d, r, X) {
        const g = r.body; let i = 0; const at = (c) => { for (let k = i; k < g.length; k++) if (g[k][0] === c) return k; return -1; };
        const take = (c) => { const k = at(c); if (k < 0) return null; i = k + 1; return g[k][1]; };
        const N = (c, def = 0) => { const v = take(c); const x = v == null ? NaN : parseFloat(v); return isFinite(x) ? x : def; };
        const pt2 = (c) => ({ x: N(c), y: N(c + 10) });
        d.bd(fp(r, 10).z); d.bd3(ext3(r)); d.t(fs_(r, 2, 'SOLID')); const solid = fn(r, 70) ? 1 : 0; d.b(solid); d.b(fn(r, 71) ? 1 : 0);
        i = at(91) + 1; const np = parseInt(g[i - 1][1], 10) || 0; d.bl(np); let derived = false; const srcs = [];
        for (let p = 0; p < np; p++) {
          const fl = N(92); if (fl & 4) derived = true; d.bl(fl);
          if (fl & 2) {
            const hb = N(72), cl = N(73), nv = N(93); d.b(hb ? 1 : 0); d.b(cl ? 1 : 0); d.bl(nv);
            for (let q = 0; q < nv; q++) { d.rd2(pt2(10)); if (hb) d.bd(N(42)); }
          } else {
            const ne = N(93); d.bl(ne);
            for (let e = 0; e < ne; e++) {
              const t = N(72); d.rc(t);
              if (t === 1) { d.rd2(pt2(10)); d.rd2(pt2(11)); }
              else if (t === 2) { d.rd2(pt2(10)); d.bd(N(40)); d.bd(N(50) * D2R); d.bd(N(51) * D2R); d.b(N(73) ? 1 : 0); }
              else if (t === 3) { d.rd2(pt2(10)); d.rd2(pt2(11)); d.bd(N(40)); d.bd(N(50) * D2R); d.bd(N(51) * D2R); d.b(N(73) ? 1 : 0); }
              else if (t === 4) {
                const dg = N(94), rat = N(73), per = N(74), nk = N(95), nc = N(96); d.bl(dg); d.b(rat ? 1 : 0); d.b(per ? 1 : 0); d.bl(nk); d.bl(nc);
                for (let k = 0; k < nk; k++) d.bd(N(40)); for (let k = 0; k < nc; k++) { d.rd2(pt2(10)); if (rat) d.bd(N(42)); }
              }
            }
          }
          const ns = N(97); d.bl(ns); const s = []; for (let k = 0; k < ns; k++) s.push(parseInt(take(330), 16) || 0); srcs.push(s);
        }
        d.bs(N(75)); d.bs(N(76, 1));
        if (!solid) {
          d.bd(N(52) * D2R); d.bd(N(41, 1)); d.b(N(77) ? 1 : 0); const nl = N(78); d.bs(nl);
          for (let k = 0; k < nl; k++) { d.bd(N(53) * D2R); d.bd(N(43)); d.bd(N(44)); d.bd(N(45)); d.bd(N(46)); const nd = N(79); d.bs(nd); for (let q = 0; q < nd; q++) d.bd(N(49)); }
        }
        if (derived) d.bd(fn(r, 47, 1));
        const k98 = at(98); i = k98 < 0 ? g.length : k98 + 1; const ns = k98 < 0 ? 0 : parseInt(g[k98][1], 10) || 0; d.bl(ns); for (let k = 0; k < ns; k++) d.rd2(pt2(10));
        for (const s of srcs) for (const h of s) X.hw.h(4, all.has(h) ? h : 0);
      },
      BLOCK(d, r) { d.t(fs_(r, 2)); },
      ENDBLK() {},
      SEQEND() {},
    };

    /** Ghi một đối tượng hình (và con của nó) */
    const writeEnt = (r, ctx) => {
      let type = r.type, dt = null;
      if (type === 'DIMENSION') { dt = DIM_T[fn(r, 70) & 7]; type = dt; }
      if (type === 'INSERT' && (fn(r, 70, 1) > 1 || fn(r, 71, 1) > 1)) type = 'MINSERT';
      const tnum = T[type]; const enc = ENT[dt ? 'DIMENSION' : type === 'MINSERT' ? 'INSERT' : type];
      if (!tnum || !enc) return false;
      const { d, hw } = entStart(tnum, r, ctx);
      enc(d, r, { hw, minsert: type === 'MINSERT' });
      if (lfOf(r) === 3) { /* đã ghi trong entStart */ }
      pack(r.h, d, hw);
      // con: ATTRIB… + SEQEND
      const sub = subOf.get(r.h);
      if (sub && (sub.sub.length || sub.seq)) {
        const s = sub.sub.filter((x) => T[x.type]);
        s.forEach((a, k) => writeEnt(a, { mode: 0, owner: r.h, prev: k ? s[k - 1].h : 0, next: k + 1 < s.length ? s[k + 1].h : 0 }));
        if (sub.seq) writeEnt(sub.seq, { mode: 0, owner: r.h, prev: 0, next: 0 });
      }
      return true;
    };
    const lfOf = () => 0;
    const modeOf = (bh) => (bh === msH ? 2 : bh === psH ? 1 : 0);

    /* --- khối: BLOCK_HEADER + BLOCK + đối tượng + ENDBLK --- */
    const brItems = (tables.BLOCK_RECORD || { items: [] }).items;
    for (const br of brItems) {
      const be = blockEnts.get(br.h) || { blk: null, ents: [], end: null };
      const mode = modeOf(br.h);
      const list = (lists.get(br.h) || []).filter((x) => {
        let t = x.type; if (t === 'DIMENSION') t = DIM_T[fn(x, 70) & 7]; return !!T[t] && (ENT[x.type] || /^DIMENSION/.test(t));
      });
      // BLOCK / ENDBLK (tạo mới nếu DXF thiếu)
      const blkH = be.blk ? be.blk.h : newH(), endH = be.end ? be.end.h : newH();
      const blkR = be.blk || prep({ type: 'BLOCK', g: [[5, blkH.toString(16)], [330, br.h.toString(16)], [8, '0'], [2, fs_(br, 2)]] });
      const endR = be.end || prep({ type: 'ENDBLK', g: [[5, endH.toString(16)], [330, br.h.toString(16)], [8, '0']] });
      writeEnt(blkR, { mode, owner: br.h, prev: 0, next: 0 });
      writeEnt(endR, { mode, owner: br.h, prev: 0, next: 0 });
      list.forEach((x, k) => writeEnt(x, { mode, owner: br.h, prev: k ? list[k - 1].h : 0, next: k + 1 < list.length ? list[k + 1].h : 0 }));
      // BLOCK_HEADER
      const name = fs_(br, 2); const blk = be.blk; const bfl = blk ? fn(blk, 70) : 0;
      const d = tableStart(T.BLOCK_HEADER, br);
      const anon = name.startsWith('*') && !/^\*(MODEL|PAPER)_SPACE/i.test(name);
      d.b(anon || (bfl & 1) ? 1 : 0); d.b(bfl & 2 ? 1 : 0); d.b(0); d.b(0); d.b(0);
      d.bd3(blk ? fp(blk, 10) : { x: 0, y: 0, z: 0 }); d.t('');
      const ins = insertsOf.get(br.h) || []; for (let k = 0; k < ins.length; k++) d.rc(1); d.rc(0);
      d.t(''); d.bl(0);
      const hw = objHandles(br, ctl('BLOCK_RECORD'));
      hw.h(5, 0); // khối tham chiếu ngoài
      hw.h(3, blkH);
      hw.h(4, list.length ? list[0].h : 0); hw.h(4, list.length ? list[list.length - 1].h : 0);
      hw.h(3, endH);
      for (const h of ins) hw.h(4, h);
      hw.h(5, parseInt(fs_(br, 340, '0'), 16) || 0);
      pack(br.h, d, hw);
    }

    /* --- bảng --- */
    const control = (tname, type, extra) => {
      const t = tables[tname]; const r = t ? t.ctl : null; const h = r ? r.h : newH();
      let items = t ? t.items.map((x) => x.h) : [];
      const ex = extra ? extra(items) : null; if (ex) items = ex.items;
      const d = objStart(type, r, h); d.bl(items.length);
      if (type === T.DIMSTYLE_CONTROL) d.rc(0);
      const hw = objHandles(r, 0);
      for (const x of items) hw.h(2, x);
      if (ex) for (const x of ex.tail) hw.h(3, x || 0);
      pack(h, d, hw); return h;
    };
    control('VPORT', T.VPORT_CONTROL); control('LTYPE', T.LTYPE_CONTROL, (it) => ({ items: it.filter((h) => h !== ltByLayer && h !== ltByBlock), tail: [ltByBlock, ltByLayer] }));
    control('LAYER', T.LAYER_CONTROL); control('STYLE', T.STYLE_CONTROL); control('VIEW', T.VIEW_CONTROL); control('UCS', T.UCS_CONTROL);
    control('APPID', T.APPID_CONTROL); control('DIMSTYLE', T.DIMSTYLE_CONTROL);
    control('BLOCK_RECORD', T.BLOCK_CONTROL, (it) => ({ items: it.filter((h) => h !== msH && h !== psH), tail: [msH, psH] }));
    { const d = objStart(T.VX_CONTROL, null, vxCtl); d.bl(0); pack(vxCtl, d, objHandles(null, 0)); }

    const tabOwner = (n) => ctl(n);
    for (const r of (tables.LAYER || { items: [] }).items) {
      const d = tableStart(T.LAYER, r); const f70 = fn(r, 70); let col = fn(r, 62, 7); const off = col < 0; col = Math.abs(col) || 7;
      const plot = fv(r, 290) == null ? 1 : fn(r, 290);
      d.bs((f70 & 1 ? 1 : 0) | (off ? 2 : 0) | (f70 & 2 ? 4 : 0) | (f70 & 4 ? 8 : 0) | (plot ? 16 : 0) | (lwIdx(has(r, 370) ? fn(r, 370) : -3) << 5));
      d.bs(col);
      const hw = objHandles(r, tabOwner('LAYER')); hw.h(5, 0); hw.h(5, parseInt(fs_(r, 390, '0'), 16) || 0); hw.h(5, ltypeH.get(fs_(r, 6, 'Continuous').toUpperCase()) || ltCont || 0);
      pack(r.h, d, hw);
    }
    for (const r of (tables.LTYPE || { items: [] }).items) {
      const d = tableStart(T.LTYPE, r); const dash = fall(r, 49).map(Number);
      d.t(fs_(r, 3)); d.bd(fn(r, 40)); d.rc(fn(r, 72, 65)); d.rc(dash.length);
      for (const x of dash) { d.bd(x); d.bs(0); d.rd(0); d.rd(0); d.bd(0); d.bd(0); d.bs(0); }
      for (let k = 0; k < 256; k++) d.rc(0);
      const hw = objHandles(r, tabOwner('LTYPE')); hw.h(5, 0); for (let k = 0; k < dash.length; k++) hw.h(5, 0);
      pack(r.h, d, hw);
    }
    for (const r of (tables.STYLE || { items: [] }).items) {
      const d = tableStart(T.STYLE, r); const f = fn(r, 70);
      d.b(f & 4 ? 1 : 0); d.b(f & 1 ? 1 : 0); d.bd(fn(r, 40)); d.bd(fn(r, 41, 1)); d.bd(fn(r, 50) * D2R); d.rc(fn(r, 71)); d.bd(fn(r, 42, 2.5)); d.t(fs_(r, 3)); d.t(fs_(r, 4));
      const hw = objHandles(r, tabOwner('STYLE')); hw.h(5, 0); pack(r.h, d, hw);
    }
    for (const r of (tables.APPID || { items: [] }).items) { const d = tableStart(T.APPID, r); d.rc(0); const hw = objHandles(r, tabOwner('APPID')); hw.h(5, 0); pack(r.h, d, hw); }
    const dimOf = (r) => { const v = Object.assign({}, DIMDEF); if (r) for (const [k, c] of Object.entries(DIMCODE)) { const x = fv(r, c); if (x != null) v[k] = typeof DIMDEF[k] === 'string' ? x : parseFloat(x); } return v; };
    for (const r of (tables.DIMSTYLE || { items: [] }).items) {
      const d = tableStart(T.DIMSTYLE, r); const v = dimOf(r);
      dimVars(d, v, false); d.bs(v.DIMLWD); d.bs(v.DIMLWE); d.b(0);
      const hw = objHandles(r, tabOwner('DIMSTYLE')); hw.h(5, 0);
      hw.h(5, parseInt(fs_(r, 340, '0'), 16) || styleH.get('STANDARD') || 0); for (const c of [341, 342, 343, 344]) hw.h(5, parseInt(fs_(r, c, '0'), 16) || 0);
      pack(r.h, d, hw);
    }
    for (const r of (tables.VPORT || { items: [] }).items) {
      const d = tableStart(T.VPORT, r); const vh = fn(r, 40, 100);
      d.bd(vh); d.bd(vh * fn(r, 41, 1)); d.rd2(fp(r, 12)); d.bd3(fp(r, 17)); d.bd3(fp(r, 16, { x: 0, y: 0, z: 1 })); d.bd(fn(r, 51) * D2R); d.bd(fn(r, 42, 50)); d.bd(fn(r, 43)); d.bd(fn(r, 44));
      { const vm = fn(r, 71); d.b(vm & 1 ? 1 : 0); d.b(vm & 2 ? 1 : 0); d.b(vm & 4 ? 1 : 0); d.b(vm & 16 ? 0 : 1); } d.rc(fn(r, 281));
      d.rd2(fp(r, 10)); d.rd2(fp(r, 11, { x: 1, y: 1 })); d.b(0); d.bs(fn(r, 72, 1000)); d.b(fn(r, 73, 1) ? 1 : 0); d.bb(fn(r, 74, 3) & 3);
      d.b(fn(r, 76) ? 1 : 0); d.rd2(fp(r, 15, { x: 10, y: 10 })); d.b(fn(r, 75) ? 1 : 0); d.b(fn(r, 77) ? 1 : 0); d.bs(fn(r, 78)); d.bd(fn(r, 50) * D2R); d.rd2(fp(r, 13)); d.rd2(fp(r, 14, { x: 10, y: 10 }));
      d.b(0); d.b(fn(r, 65, 1) ? 1 : 0); d.bd3(fp(r, 110)); d.bd3(axis(r, 111, { x: 1, y: 0, z: 0 })); d.bd3(axis(r, 112, { x: 0, y: 1, z: 0 })); d.bd(fn(r, 146)); d.bs(fn(r, 79));
      const hw = objHandles(r, tabOwner('VPORT')); hw.h(5, 0); hw.h(5, 0); hw.h(5, 0); pack(r.h, d, hw);
    }

    /* --- đối tượng (OBJECTS) --- */
    const classNum = new Map(CLASSES.map((c, i) => [c.dxf, 500 + i]));
    for (const r of objs) {
      if (r.type === 'DICTIONARY' || r.type === 'ACDBDICTIONARYWDFLT') {
        const names = [], items = []; let k = null;
        for (const [c, v] of r.body) { if (c === 3) k = v; else if ((c === 350 || c === 360) && k != null) { names.push(k); items.push([c, parseInt(v, 16) || 0]); k = null; } }
        const type = r.type === 'DICTIONARY' ? T.DICTIONARY : classNum.get('ACDBDICTIONARYWDFLT');
        const d = objStart(type, r); d.bl(names.length); d.bs(fn(r, 281, 1)); d.rc(fn(r, 280, 0)); for (const n of names) d.t(n);
        const hw = objHandles(r, r.owner || 0); for (const [c, h] of items) hw.h(c === 360 ? 3 : 2, h);
        if (r.type === 'ACDBDICTIONARYWDFLT') hw.h(5, parseInt(fs_(r, 340, '0'), 16) || 0);
        pack(r.h, d, hw);
      } else if (r.type === 'ACDBPLACEHOLDER') {
        const d = objStart(classNum.get('ACDBPLACEHOLDER'), r); pack(r.h, d, objHandles(r));
      } else if (r.type === 'MLINESTYLE') {
        const d = objStart(T.MLINESTYLE, r); d.t(fs_(r, 2)); d.t(fs_(r, 3)); d.bs(fn(r, 70)); d.bs(256); d.bd(fn(r, 51, 90) * D2R); d.bd(fn(r, 52, 90) * D2R);
        const off = fall(r, 49).map(Number); d.rc(off.length); for (const o of off) { d.bd(o); d.bs(256); d.bs(32767); }
        pack(r.h, d, objHandles(r));
      } else if (r.type === 'LAYOUT') {
        const ps = { g: [] }, lo = { g: [] }; let cur = ps;
        for (const [c, v] of r.body) { if (c === 100 && v === 'AcDbLayout') { cur = lo; continue; } if (c === 100) continue; cur.g.push([c, v]); }
        ps.body = ps.g; lo.body = lo.g;
        const d = objStart(classNum.get('LAYOUT'), r);
        d.t(fs_(ps, 1)); d.t(fs_(ps, 2, 'none_device')); d.bs(fn(ps, 70, 688)); d.bd(fn(ps, 40)); d.bd(fn(ps, 41)); d.bd(fn(ps, 42)); d.bd(fn(ps, 43)); d.bd(fn(ps, 44)); d.bd(fn(ps, 45));
        d.t(fs_(ps, 4)); d.bd2({ x: fn(ps, 46), y: fn(ps, 47) }); d.bs(fn(ps, 72, 1)); d.bs(fn(ps, 73)); d.bs(fn(ps, 74)); d.bd2({ x: fn(ps, 48), y: fn(ps, 49) }); d.bd2({ x: fn(ps, 140), y: fn(ps, 141) });
        d.t(fs_(ps, 6)); d.bd(fn(ps, 142, 1)); d.bd(fn(ps, 143, 1)); d.t(fs_(ps, 7)); d.bs(fn(ps, 75)); d.bd(fn(ps, 147, 1)); d.bd2({ x: fn(ps, 148), y: fn(ps, 149) });
        d.t(fs_(lo, 1)); d.bs(fn(lo, 71)); d.bs(fn(lo, 70)); d.bd3(fp(lo, 13)); d.rd2(fp(lo, 10)); d.rd2(fp(lo, 11, { x: 420, y: 297 })); d.bd3(fp(lo, 12));
        d.bd3(fp(lo, 16, { x: 1, y: 0, z: 0 })); d.bd3(fp(lo, 17, { x: 0, y: 1, z: 0 })); d.bd(fn(lo, 146)); d.bs(fn(lo, 76)); d.bd3(fp(lo, 14)); d.bd3(fp(lo, 15));
        const hw = objHandles(r); hw.h(4, parseInt(fs_(lo, 330, '0'), 16) || 0); hw.h(4, parseInt(fs_(lo, 331, '0'), 16) || 0); hw.h(5, 0); hw.h(5, 0);
        pack(r.h, d, hw);
      }
    }

    /* ================== Header ================== */
    const now = new Date(); const jd = now.getTime() / 864e5 + 2440587.5; const jDay = Math.floor(jd), jMs = Math.round((jd - jDay) * 864e5);
    const dimCur = dimOf((tables.DIMSTYLE || { items: [] }).items.find((x) => fs_(x, 2).toUpperCase() === String(hvS('$DIMSTYLE', 2, 'Standard')).toUpperCase()));
    for (const k of Object.keys(DIMDEF)) { const c = DIMCODE[k]; const hv = HV['$' + k]; if (hv) { const v = Object.values(hv)[0]; if (v != null) dimCur[k] = typeof DIMDEF[k] === 'string' ? v : parseFloat(v); } void c; }
    const guid = () => '{' + 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const r = Math.random() * 16 | 0; return (ch === 'x' ? r : (r & 3) | 8).toString(16).toUpperCase(); }) + '}';
    const P3 = (k, def) => { const h = HV[k]; return h ? { x: parseFloat(h[10]) || 0, y: parseFloat(h[20]) || 0, z: parseFloat(h[30]) || 0 } : def; };
    const hw = new BW();
    {
      const w = hw; const Z3 = { x: 0, y: 0, z: 0 }, X3 = { x: 1, y: 0, z: 0 }, Y3 = { x: 0, y: 1, z: 0 };
      w.rl(0); // chừa chỗ kích thước
      w.bd(412148564080); w.bd(1); w.bd(1); w.bd(1); w.t('m'); w.t(''); w.t(''); w.t(''); w.bl(0); w.bl(0);
      w.h(5, 0); // VIEWPORT ENTITY HEADER
      const tile = hvN('$TILEMODE', 70, 1);
      // DIMASO DIMSHO PLINEGEN ORTHOMODE REGENMODE FILLMODE QTEXTMODE PSLTSCALE LIMCHECK USRTIMER SKPOLY ANGDIR SPLFRAME MIRRTEXT WORLDVIEW
      [1, 1, 0, 0, 1, 1, 0, hvN('$PSLTSCALE', 70, 1), 0, 1, 0, 0, 0, 0, 1].forEach((x) => w.b(x));
      w.b(tile ? 1 : 0); w.b(0); w.b(1); w.b(0); w.b(0); // TILEMODE PLIMCHECK VISRETAIN DISPSILH PELLIPSE
      w.bs(1); w.bs(3020); w.bs(hvN('$LUNITS', 70, 2)); w.bs(hvN('$LUPREC', 70, 4)); w.bs(0); w.bs(0); w.bs(hvN('$ATTMODE', 70, 1)); w.bs(0);
      for (let k = 0; k < 5; k++) w.bs(0);
      [8, 6, 6, 6, 6, 6, 6, 3, 70, 0, 64, 4, 0, 50].forEach((x) => w.bs(x)); // SPLINESEGS … TEXTQLTY
      w.bd(hvN('$LTSCALE', 40, 1)); w.bd(hvN('$TEXTSIZE', 40, 2.5)); w.bd(0.05); w.bd(0.1); w.bd(0); w.bd(0); w.bd(0); w.bd(0); w.bd(0);
      for (let k = 0; k < 5; k++) w.bd(0);
      w.bd(0); w.bd(0); w.bd(0); w.bd(0); w.bd(0.5); w.bd(1); w.bd(1); w.t('.');
      w.bl(jDay); w.bl(jMs); w.bl(jDay); w.bl(jMs); w.bl(0); w.bl(0); w.bl(0); w.bl(0);
      w.bs(hvN('$CECOLOR', 62, 256));
      const seedAt = w.pos; w.h(0, 0xffffff); // HANDSEED (ghi lại khi biết)
      w.h(5, layerH.get(String(hvS('$CLAYER', 8, '0')).toUpperCase()) || layerH.get('0') || 0);
      w.h(5, styleH.get(String(hvS('$TEXTSTYLE', 7, 'Standard')).toUpperCase()) || styleH.get('STANDARD') || 0);
      const cel = String(hvS('$CELTYPE', 6, 'ByLayer')).toUpperCase(); w.h(5, ltypeH.get(cel) || ltByLayer || 0);
      w.h(5, dimH.get(String(hvS('$DIMSTYLE', 2, 'Standard')).toUpperCase()) || dimH.get('STANDARD') || 0);
      w.h(5, nodItem('ACAD_MLINESTYLE') ? (() => { const ml = objs.find((o) => o.type === 'MLINESTYLE'); return ml ? ml.h : 0; })() : 0);
      w.bd(0);
      // không gian giấy
      w.bd3(Z3); w.bd3({ x: 1e20, y: 1e20, z: 1e20 }); w.bd3({ x: -1e20, y: -1e20, z: -1e20 }); w.rd2(P3('$PLIMMIN', Z3)); w.rd2(P3('$PLIMMAX', { x: 420, y: 297 })); w.bd(0);
      w.bd3(Z3); w.bd3(X3); w.bd3(Y3); w.h(5, 0); w.h(5, 0); w.bs(0); w.h(5, 0); for (let k = 0; k < 6; k++) w.bd3(Z3);
      // không gian mô hình
      w.bd3(P3('$INSBASE', Z3)); w.bd3(P3('$EXTMIN', Z3)); w.bd3(P3('$EXTMAX', Z3)); w.rd2(P3('$LIMMIN', Z3)); w.rd2(P3('$LIMMAX', { x: 420, y: 297 })); w.bd(0);
      w.bd3(Z3); w.bd3(X3); w.bd3(Y3); w.h(5, 0); w.h(5, 0); w.bs(0); w.h(5, 0); for (let k = 0; k < 6; k++) w.bd3(Z3);
      dimVars(w, dimCur, true);
      w.h(5, styleH.get('STANDARD') || 0); w.h(5, 0); w.h(5, 0); w.h(5, 0); w.h(5, 0); w.bs(dimCur.DIMLWD); w.bs(dimCur.DIMLWE);
      w.h(3, ctl('BLOCK_RECORD')); w.h(3, ctl('LAYER')); w.h(3, ctl('STYLE')); w.h(3, ctl('LTYPE')); w.h(3, ctl('VIEW')); w.h(3, ctl('UCS')); w.h(3, ctl('VPORT')); w.h(3, ctl('APPID')); w.h(3, ctl('DIMSTYLE')); w.h(3, vxCtl);
      w.h(5, nodItem('ACAD_GROUP')); w.h(5, nodItem('ACAD_MLINESTYLE')); w.h(3, nod ? nod.h : 0);
      w.bs(1); w.bs(70); w.t(''); w.t('');
      w.h(5, nodItem('ACAD_LAYOUT')); w.h(5, nodItem('ACAD_PLOTSETTINGS')); w.h(5, nodItem('ACAD_PLOTSTYLENAME'));
      w.bl(0x2a1d); w.bs(hvN('$INSUNITS', 70, 4)); w.bs(0); w.t(guid()); w.t(guid());
      w.h(5, psH || 0); w.h(5, msH || 0); w.h(5, ltByLayer || 0); w.h(5, ltByBlock || 0); w.h(5, ltCont || 0);
      for (let k = 0; k < 4; k++) w.bs(-1);
      hw.seedAt = seedAt;
    }

    /* ================== Bản đồ handle, ghép file ================== */
    const seed = nextH;
    // HANDSEED: ghi lại đúng giá trị (độ dài handle có thể đổi → dựng lại phần sau)
    const hdr = (() => {
      const a = hw.done(); const w = new BW(a.length + 16); w.u.set(a); w.pos = hw.pos;
      // ghi lại từ vị trí HANDSEED: tách phần sau rồi nối lại
      const tail = new BW(); { const b = hw.done(); const st = hw.seedAt + 8 + 24; for (let k = st; k < hw.pos; k++) tail.b((b[k >> 3] >> (7 - (k & 7))) & 1); }
      const head = new BW(); { const b = hw.done(); for (let k = 0; k < hw.seedAt; k++) head.b((b[k >> 3] >> (7 - (k & 7))) & 1); }
      head.h(0, seed); const tb = tail.done(); for (let k = 0; k < tail.pos; k++) head.b((tb[k >> 3] >> (7 - (k & 7))) & 1);
      const data = head.done(); const size = data.length - 4; data[0] = size & 0xff; data[1] = (size >> 8) & 0xff; data[2] = (size >> 16) & 0xff; data[3] = size >>> 24;
      void w; return data;
    })();

    const F = new BW(1 << 16); const at = () => F.pos >> 3;
    const put = (a) => F.bytes(a);
    // đầu file (ghi lại sau)
    put(new Uint8Array(0x61));
    // AuxHeader
    const auxAt = at();
    { const w = F; w.rc(0xff); w.rc(0x77); w.rc(0x01); w.rs(0x17); w.rs(6); w.rl(1); w.rl(0xffffffff); w.rs(1); w.rs(0); w.rl(0); w.rs(0x17); w.rs(6); w.rs(0x17); w.rs(6); w.rs(5); w.rs(0x893); w.rs(5); w.rs(0x893); w.rs(0); w.rs(1);
      for (let k = 0; k < 5; k++) w.rl(0); w.rl(jDay); w.rl(jMs); w.rl(jDay); w.rl(jMs); w.rl(seed < 0x7fffffff ? seed : 0xffffffff); w.rl(0); w.rs(0); w.rs(1); w.rl(0); w.rl(0); w.rl(0); w.rl(1); for (let k = 0; k < 4; k++) w.rl(0); }
    const auxSize = at() - auxAt;
    // ảnh xem trước (rỗng)
    const imgAt = at(); put(S_IMG[0]); F.rl(1); F.rc(0); put(S_IMG[1]);
    // Header
    const hdrAt = at(); put(S_HDR[0]); { const a = at(); put(hdr); const c = crc16(0xc0c1, F.u, a, at()); F.rs(c); } put(S_HDR[1]); const hdrSize = at() - hdrAt;
    // Classes
    const clsAt = at(); put(S_CLS[0]);
    { const w = new BW(); w.rl(0); for (const [i, c] of CLASSES.entries()) { w.bs(500 + i); w.bs(0); w.t('ObjectDBX Classes'); w.t(c.cpp); w.t(c.dxf); w.b(0); w.bs(0x1f3); }
      const data = w.done(); const size = data.length - 4; data[0] = size & 0xff; data[1] = (size >> 8) & 0xff; data[2] = (size >> 16) & 0xff; data[3] = size >>> 24;
      const a = at(); put(data); F.rs(crc16(0xc0c1, F.u, a, at())); }
    put(S_CLS[1]); const clsSize = at() - clsAt;
    // Đối tượng
    const objAt = at(); const offs = [];
    for (const h of [...out.keys()].sort((a, b) => a - b)) { offs.push([h, at()]); put(out.get(h)); }
    // Bản đồ handle (từng đoạn ≤ 2032 byte)
    const mapAt = at();
    { let i = 0;
      while (i < offs.length) {
        const w = new BW(); w.rc(0); w.rc(0); let lh = 0, lo = 0;
        while (i < offs.length) { const p = w.pos; w.umc(offs[i][0] - lh); w.mc(offs[i][1] - lo); if ((w.pos >> 3) > 2030) { w.pos = p; break; } lh = offs[i][0]; lo = offs[i][1]; i++; }
        const a = w.done(); const n = a.length; a[0] = n >> 8; a[1] = n & 0xff; const c = crc16(0xc0c1, a); put(a); F.rc(c >> 8); F.rc(c & 0xff);
      }
      const e = Uint8Array.of(0, 2); put(e); const c = crc16(0xc0c1, e); F.rc(c >> 8); F.rc(c & 0xff); }
    const mapSize = at() - mapAt;
    // ObjFreeSpace
    const freeAt = at(); { const w = F; w.rl(0); w.rl(out.size); w.rl(jDay); w.rl(jMs); w.rl(objAt); w.rc(4); w.rl(0x32); w.rl(0); w.rl(0x64); w.rl(0); w.rl(0x200); w.rl(0); w.rl(0xffffffff); w.rl(0); }
    const freeSize = at() - freeAt;
    // Header thứ hai
    const h2At = at();
    const tplAt0 = () => 0; void tplAt0;
    const recsOf = (tplAt) => [[0, hdrAt, hdrSize], [1, clsAt, clsSize], [2, mapAt, mapSize], [3, freeAt, freeSize], [4, tplAt, 4], [5, auxAt, auxSize]];
    const h2 = (tplAt) => {
      const w = new BW(); w.rl(0); w.bl(h2At);
      for (const ch of 'AC1015') w.rc(ch.charCodeAt(0)); for (let k = 0; k < 5; k++) w.rc(0);
      w.bits(0, 4); for (const x of [0x60, 0x10, 0x5c, 0x18, 0x78, 0x01]) w.rc(x);
      const R = recsOf(tplAt); w.rc(R.length); for (const [n, a, s] of R) { w.rc(n); w.bl(a); w.bl(s); }
      const hs = [seed, ctl('BLOCK_RECORD'), ctl('LAYER'), ctl('STYLE'), ctl('LTYPE'), ctl('VIEW'), ctl('UCS'), ctl('VPORT'), ctl('APPID'), ctl('DIMSTYLE'), vxCtl, nod ? nod.h : 0, nodItem('ACAD_MLINESTYLE'), nodItem('ACAD_GROUP')];
      w.bs(hs.length); hs.forEach((h, i) => { const b = []; let v = h; while (v > 0) { b.unshift(v & 0xff); v = Math.floor(v / 256); } if (!b.length) b.push(0); w.rc(b.length); w.rc(i); for (const x of b) w.rc(x); });
      const body = w.done(); const c = crc16(0xc0c1, body); const size = body.length + 2 + 8;
      body[0] = size & 0xff; body[1] = (size >> 8) & 0xff; body[2] = (size >> 16) & 0xff; body[3] = size >>> 24;
      const c2 = crc16(0xc0c1, body);
      const o = new Uint8Array(16 + body.length + 2 + 8 + 16); o.set(S_HDR2[0]); o.set(body, 16); o[16 + body.length] = c2 & 0xff; o[17 + body.length] = c2 >> 8; o.set(S_HDR2[1], o.length - 16); void c;
      return o;
    };
    const h2len = h2(0).length; const tplAt = h2At + h2len;
    put(h2(tplAt));
    // Template: mô tả rỗng + MEASUREMENT
    F.rs(0); F.rs(hvN('$MEASUREMENT', 70, 1));
    // đầu file
    const u = F.done();
    { const w = new BW(0x61); for (const ch of 'AC1015') w.rc(ch.charCodeAt(0)); for (let k = 0; k < 5; k++) w.rc(0); w.rc(6); w.rc(1); w.rl(imgAt); w.rc(0x21); w.rc(0x37); w.rs(30);
      const R = recsOf(tplAt); w.rl(R.length); for (const [n, a, s] of R) { w.rc(n); w.rl(a); w.rl(s); }
      const a = w.done(); const xr = { 3: 0xa598, 4: 0x8101, 5: 0x3cc4, 6: 0x8461 }[R.length] || 0;
      const c = crc16(0, a) ^ xr; const head = new Uint8Array(0x61); head.set(a); head[a.length] = c & 0xff; head[a.length + 1] = c >> 8; head.set(S_FILE, a.length + 2);
      u.set(head, 0); }
    return u;
  }

  // MS: kích thước đối tượng (modular short)
  BW.prototype.msz = function (v) { for (;;) { if (v < 0x8000) { this.rs(v); return; } this.rs(0x8000 | (v & 0x7fff)); v = Math.floor(v / 0x8000); } };

  CAD.DWG = Object.assign(CAD.DWG || {}, { write, BW, crc16, encAnsi });
})(typeof globalThis !== 'undefined' ? globalThis.CAD : self.CAD);
