/* CADIQQ 2D - [BẢN CŨ, chỉ dùng để kiểm thử: ứng dụng ghi DWG bằng Rust (rust/dwgread/src/dwgw.rs, js/dwgw.js)] Ghi file DWG 2000 (AC1015), 2004 (AC1018), 2010 (AC1024), 2013 (AC1027) và 2018 (AC1032) bằng mã riêng (không cần ODA File Converter).
   2004+: vỏ file chia trang, nén LZ, mã hoá đầu trang; 2007+ (dùng cho 2018): chữ UTF-16 ở luồng chữ riêng, handle ở luồng riêng.
   Cách làm: bản vẽ → DXF R2018 (bộ ghi sẵn có: handle, bảng, khối, layout…) → mã hoá từng bản ghi thành đối tượng DWG theo bit.
   Theo tài liệu công khai "Open Design Specification for .dwg files" (Open Design Alliance). */
(function (CAD) {
  'use strict';
  /** Số từ bản ghi: bản ghi lấy thẳng từ bộ ghi DXF có thể mang số (không qua chuỗi) */
  const pf = (v) => (typeof v === 'number' ? v : parseFloat(v));

  /* ================== Ghi theo bit ================== */
  const f64 = new DataView(new ArrayBuffer(8));
  const F64 = new Float64Array(1), F8 = new Uint8Array(F64.buffer); // số thực → 8 byte (little-endian như setFloat64(…, true))
  const LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  const HB = new Uint8Array(8); // byte của handle (cao trước)
  class BW {
    constructor(n = 256) { this.u = new Uint8Array(n); this.pos = 0; this.ss = null; this.at = -1; } // khai báo đủ trường từ đầu: mọi BW cùng một dạng (V8 chạy nhanh)
    /** Ghi lại RL bitsize vào chỗ đã chừa (this.at) */
    patchBitsize(v) { const d = this, at = d.at, p = d.pos; d.pos = at; for (let k = 0; k < 32; k++) { const i = (at + k) >> 3; d.u[i] &= ~(0x80 >> ((at + k) & 7)); } d.rl(v); d.pos = p; }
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
    rd(v) {
      v = +v || 0;
      if (LE) { F64[0] = v; if (!(this.pos & 7)) { this.need(64); this.u.set(F8, this.pos >> 3); this.pos += 64; } else for (let k = 0; k < 8; k++) this.rc(F8[k]); return; }
      f64.setFloat64(0, v, true); for (let k = 0; k < 8; k++) this.rc(f64.getUint8(k));
    }
    bytes(a) {
      const n = a.length; if (!n) return;
      if (!(this.pos & 7)) { this.need(n * 8); const i = this.pos >> 3; for (let k = 0; k < n; k++) this.u[i + k] = a[k] & 0xff; this.pos += n * 8; return; } // vị trí thẳng byte: chép thẳng (đích còn 0)
      this.need(n * 8); for (let k = 0; k < n; k++) this.rc(a[k]);
    }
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
      v = Math.max(0, Math.floor(v || 0)); let n = 0; while (v > 0) { HB[n++] = v & 0xff; v = Math.floor(v / 256); }
      this.rc((code << 4) | n); while (n > 0) this.rc(HB[--n]);
    }
    /** Tham chiếu mềm (mã 4) tới handle khác, ghi tương đối như AutoCAD khi gần (6: +1, 8: −1, 10: +n, 12: −n) */
    rel(base, v) {
      if (!v) { this.h(4, 0); return; }
      if (v === base + 1) this.rc(0x60); else if (v === base - 1) this.rc(0x80);
      else { const d = v - base; const n = Math.abs(d); const len = (x) => { let k = 0; while (x > 0) { k++; x = Math.floor(x / 256); } return k; };
        if (len(n) <= len(v)) this.h(d > 0 ? 10 : 12, n); else this.h(4, v); }
    }
    /** Chữ: R2007+ ghi UTF-16 vào luồng chữ riêng (this.ss) nếu có; trước đó ANSI */
    t(s) {
      if (VER >= 21) { const o = this.ss || this; s = String(s == null ? '' : s); if (!s.length) { o.bs(0); return; } o.bs(s.length); for (let k = 0; k < s.length; k++) o.rs(s.charCodeAt(k)); return; }
      const a = encAnsi(s); this.bs(a.length); this.bytes(a);
    }
    /** Chép các bit của một BW khác vào sau */
    cat(w) {
      const b = w.u, nb = w.pos >> 3, r = w.pos & 7; this.need(w.pos);
      for (let k = 0; k < nb; k++) this.rc(b[k]); // nguyên byte (rc tự dịch khi vị trí lệch byte)
      for (let k = nb * 8; k < w.pos; k++) this.b((b[k >> 3] >> (7 - (k & 7))) & 1);
      void r;
    }
    /** Màu CMC (bảng, Header): R2004+ thêm RGB + cờ */
    cmc(idx, rgb) { this.bs(VER >= 18 ? 0 : idx); if (VER >= 18) { if (rgb != null) { this.bl((0xc2000000 | rgb) >>> 0); this.rc(0); } else { this.bl(idx === 256 ? 0xc0000000 : idx === 0 ? 0xc1000000 : (0xc3000000 | idx) >>> 0); this.rc(0); } } }
    /** Kiểu đối tượng: R2010+ mã OT 2 bit */
    ot(t) { if (VER < 24) { this.bs(t); return; } if (t < 256) { this.bb(0); this.rc(t); } else if (t >= 0x1f0 && t < 0x2f0) { this.bb(1); this.rc(t - 0x1f0); } else { this.bb(2); this.rs(t); } }
    /** Cắt gọn thành mảng byte (đủ số byte chứa các bit đã ghi) */
    done() { return this.u.slice(0, (this.pos + 7) >> 3); }
  }

  /** Đời đang ghi: 15 = 2000, 18 = 2004, 32 = 2018 (dùng trong BW) */
  let VER = 15;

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
    const L = Array.isArray(txt) ? txt : txt.split(/\r?\n/); const recs = []; let cur = null;
    for (let i = 0; i + 1 < L.length; i += 2) {
      const code = typeof L[i] === 'number' ? L[i] : parseInt(L[i], 10); const v = L[i + 1];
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
  const fn = (r, c, def = 0) => { const v = fv(r, c); if (v == null) return def; const x = pf(v); return isFinite(x) ? x : def; };
  const fs_ = (r, c, def = '') => { const v = fv(r, c); return v == null ? def : typeof v === 'string' ? v : String(v); };
  const fall = (r, c) => r.body.filter((x) => x[0] === c).map((x) => x[1]);
  const fp = (r, c, def = { x: 0, y: 0, z: 0 }) => { const x = fv(r, c); if (x == null) return def; return { x: pf(x) || 0, y: fn(r, c + 10), z: fn(r, c + 20) }; };
  const has = (r, c) => r.body.some((x) => x[0] === c);
  const D2R = Math.PI / 180;
  const LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  const lwIdx = (v) => { if (v === -1) return 29; if (v === -2) return 30; if (v == null || v < 0) return 31; let b = 0; LW.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(LW[b] - v)) b = i; }); return b; };
  const ext3 = (r) => fp(r, 210, { x: 0, y: 0, z: 1 });
  /** Trục UCS: vectơ 0 (DXF thiếu) → giá trị mặc định */
  const axis = (r, c, def) => { const p = fp(r, c, def); return p.x || p.y || p.z ? p : def; };

  /* Số kiểu đối tượng cố định */
  const T = { REGION: 37, TEXT: 1, ATTRIB: 2, ATTDEF: 3, BLOCK: 4, ENDBLK: 5, SEQEND: 6, INSERT: 7, MINSERT: 8, VERTEX_2D: 10, POLYLINE_2D: 15, ARC: 17, CIRCLE: 18, LINE: 19,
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
  /* Lớp vùng che: chỉ khai báo khi bản vẽ có WIPEOUT (tên ứng dụng, cờ như AutoCAD ghi; 0x1F2 = hình, 0x1F3 = đối tượng) */
  const WIPE_APP = 'WipeOut|AutoCAD Express Tool|expresstools@autodesk.com';
  const WIPE_CLASSES = [
    { dxf: 'WIPEOUT', cpp: 'AcDbWipeout', app: WIPE_APP, item: 0x1f2, pf: 127 },
    { dxf: 'WIPEOUTVARIABLES', cpp: 'AcDbWipeoutVariables', app: WIPE_APP, item: 0x1f3, pf: 0 },
  ];
  const ENT_CLS = new Set(['WIPEOUT']); // hình thuộc lớp mà bộ ghi mã hoá được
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
    if (VER >= 21) { w.bd(v.DIMFXL != null ? +v.DIMFXL : 1); w.bd(v.DIMJOGANG != null ? +v.DIMJOGANG : Math.PI / 4); w.bs(v.DIMTFILL | 0); w.cmc(v.DIMTFILLCLR != null ? v.DIMTFILLCLR | 0 : 0); }
    B('DIMTOL'); B('DIMLIM'); B('DIMTIH'); B('DIMTOH'); B('DIMSE1'); B('DIMSE2'); BS('DIMTAD'); BS('DIMZIN'); BS('DIMAZIN');
    if (VER >= 21) w.bs(v.DIMARCSYM | 0);
    BD('DIMTXT'); BD('DIMCEN'); BD('DIMTSZ'); BD('DIMALTF'); BD('DIMLFAC'); BD('DIMTVP'); BD('DIMTFAC'); BD('DIMGAP'); BD('DIMALTRND');
    B('DIMALT'); BS('DIMALTD'); B('DIMTOFL'); B('DIMSAH'); B('DIMTIX'); B('DIMSOXD'); w.cmc(v.DIMCLRD | 0); w.cmc(v.DIMCLRE | 0); w.cmc(v.DIMCLRT | 0);
    BS('DIMADEC'); BS('DIMDEC'); BS('DIMTDEC'); BS('DIMALTU'); BS('DIMALTTD'); BS('DIMAUNIT'); BS('DIMFRAC'); BS('DIMLUNIT'); BS('DIMDSEP'); BS('DIMTMOVE'); BS('DIMJUST');
    B('DIMSD1'); B('DIMSD2'); BS('DIMTOLJ'); BS('DIMTZIN'); BS('DIMALTZ'); BS('DIMALTTZ'); B('DIMUPT'); BS('DIMATFIT');
    if (VER >= 21) w.b(v.DIMFXLON ? 1 : 0);
    if (VER >= 24) { w.b(v.DIMTXTDIRECTION ? 1 : 0); w.bd(v.DIMALTMZF != null ? +v.DIMALTMZF : 100); w.t(v.DIMALTMZS || ''); w.bd(v.DIMMZF != null ? +v.DIMMZF : 100); w.t(v.DIMMZS || ''); }
  }

  /* ================== Ghi ================== */
  /** Bản vẽ → DWG (Uint8Array). opts.version: 'AC1015' (mặc định) | 'AC1018' | 'AC1024' | 'AC1027' | 'AC1032'; opts.dxf: dùng sẵn nội dung DXF R2018 (để thử) */
  function write(doc, opts = {}) {
    VER = { AC1018: 18, AC1024: 24, AC1027: 27, AC1032: 32 }[opts.version] || 15;
    const recs = dxfRecords(opts.dxf || CAD.DXF.save2018(doc, { lines: true }));
    /* --- chia theo phần --- */
    let sec = null; const S = { HEADER: [], CLASSES: [], TABLES: [], BLOCKS: [], ENTITIES: [], OBJECTS: [], ACDSDATA: [] };
    for (const r of recs) {
      if (r.type === 'SECTION') { sec = (r.g.find((x) => x[0] === 2) || [])[1]; continue; }
      if (r.type === 'ENDSEC' || r.type === 'EOF') { sec = null; continue; }
      if (sec && S[sec]) S[sec].push(r);
    }
    // biến Header DXF: { $NAME: { code: value } }
    const HV = {}; { let cur = null; for (const r of recs) if (r.type === 'SECTION' && r.g[0] && r.g[0][1] === 'HEADER') { for (const [c, v] of r.g.slice(1)) { if (c === 9) { cur = HV[v] = {}; } else if (cur) cur[c] = v; } } }
    const hvN = (k, c, def) => { const x = HV[k] && HV[k][c]; const n = x == null ? NaN : pf(x); return isFinite(n) ? n : def; };
    const hvS = (k, c, def) => (HV[k] && HV[k][c] != null ? HV[k][c] : def);

    // REGION: SAB theo handle (section ACDSDATA: 320 handle, 310 hex)
    const acdsH = new Map();
    for (const r of S.ACDSDATA) {
      if (r.type !== 'ACDSRECORD') continue; let h = null; const hx = [];
      for (const [c, v] of r.g) { if (c === 320) h = parseInt(String(v).trim(), 16); else if (c === 310) hx.push(String(v).trim()); }
      if (h != null && hx.length && CAD.ACIS) acdsH.set(h, CAD.ACIS.hexBytes(hx.join('')));
    }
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
    /* --- lớp (số kiểu ≥ 500) dùng trong bản vẽ này --- */
    let nWipe = 0; for (const r of all.values()) if (r.type === 'WIPEOUT') nWipe++;
    const CLS = nWipe ? CLASSES.concat(WIPE_CLASSES.map((c) => Object.assign({}, c, { n: c.dxf === 'WIPEOUT' ? nWipe : 1 }))) : CLASSES;
    const classNum = new Map(CLS.map((c, i) => [c.dxf, 500 + i]));
    if (VER >= 18) { classNum.set('ACDBPLACEHOLDER', 80); classNum.set('LAYOUT', 82); } // số kiểu cố định như ODA/AutoCAD
    const typeNum = (t) => T[t] || (ENT_CLS.has(t) ? classNum.get(t) : 0); // số kiểu của hình (cả hình thuộc lớp)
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
    const vx = []; if (VER < 18) { const vps = (lists.get(psH) || []).filter((r) => r.type === 'VIEWPORT'); if (vps.length) for (const v of [0, ...vps.map((r) => r.h)]) vx.push([v, newH()]); } // 1.6.172: bảng VX (DWG 2000), như write_vx ở dwgw.rs

    /* ================== Mã hoá đối tượng ================== */
    const out = new Map(); // h → Uint8Array (MS + dữ liệu + CRC)
    const eedOf = (r) => {
      const list = [];
      for (const x of r.xdata) {
        const ah = appH.get(String(x.app).toUpperCase()); if (!ah) continue;
        const w = new BW(); let ok = true;
        for (const [c, v] of x.g) {
          if ((c === 1000 || c === 1003) && VER >= 21) { const t = String(v); w.rc(c - 1000); w.rs(t.length); for (let k = 0; k < t.length; k++) w.rs(t.charCodeAt(k)); }
          else if (c === 1000 || c === 1003) {
            // chuỗi dài (> 255 byte sau khi mã hoá) → chia nhiều chuỗi
            let s = String(v); while (s.length) { let n = s.length; while (encAnsi(s.slice(0, n)).length > 255) n = Math.max(1, n >> 1); const a = encAnsi(s.slice(0, n)); w.rc(0); w.rc(a.length); w.rc(0); w.rc(30); w.bytes(a); s = s.slice(n); }
            if (!String(v).length) { w.rc(0); w.rc(0); w.rc(0); w.rc(30); }
          } else if (c === 1002) { w.rc(2); w.rc(String(v).trim() === '}' ? 1 : 0); }
          else if (c === 1005) { w.rc(5); const hv = String(v).trim().padStart(16, '0'); for (let k = 0; k < 8; k++) w.rc(parseInt(hv.substr(k * 2, 2), 16)); }
          else if (c >= 1010 && c <= 1013) { w.rc(c - 1000); w.rd(pf(v) || 0); }
          else if (c >= 1020 && c <= 1023) { w.rd(pf(v) || 0); }
          else if (c >= 1030 && c <= 1033) { w.rd(pf(v) || 0); }
          else if (c >= 1040 && c <= 1042) { w.rc(c - 1000); w.rd(pf(v) || 0); }
          else if (c === 1070) { w.rc(70); w.rs(parseInt(v, 10) & 0xffff); }
          else if (c === 1071) { w.rc(71); w.rl(parseInt(v, 10)); }
        }
        if (ok) list.push({ ah, data: w.done() });
      }
      // màu thật (420) → EED của ACAD "RTTcAl" như ODA ghi cho DWG 2000
      const tc = VER < 18 ? fv(r, 420) : null; const acad = appH.get('ACAD'); // 2004+: màu thật ghi thẳng vào đối tượng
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
    /* Bộ ghi dùng lại: mỗi đối tượng cần vài BW (dữ liệu, luồng chữ, luồng handle); cấp mới mỗi lần rất tốn (hàng trăm nghìn mảng byte) */
    const pool = [];
    const getBW = () => pool.pop() || new BW();
    const putBW = (w) => { if (!w) return; w.u.fill(0, 0, Math.min(w.u.length, ((w.pos + 7) >> 3) + 1)); w.pos = 0; w.ss = null; w.at = -1; if (pool.length < 64) pool.push(w); };
    const msTmp = new BW(16);
    /** Đóng gói: phần dữ liệu (bit) + luồng handle → MS kích thước + byte + CRC (ghi thẳng vào mảng kết quả); trả d, hw về kho */
    const pack = (h, d, hw) => {
      if (VER >= 21) { const ss = d.ss; ssClose(d); putBW(ss); }
      const bitsize = d.pos; // vị trí bắt đầu luồng handle tính từ đầu (sau MS)
      let pre = null;
      if (VER >= 24) { // R2010+: MS + UMC (số bit luồng handle, gồm phần đệm), không có RL bitsize
        const nb = (bitsize + hw.pos + 7) >> 3; pre = getBW(); pre.msz(nb); pre.umc(nb * 8 - bitsize);
      } else d.patchBitsize(bitsize); // RL bitsize nằm ngay sau số kiểu: ghi lại vào chỗ đã chừa
      d.cat(hw);
      const dn = (d.pos + 7) >> 3;
      let m = pre; if (!m) { m = msTmp; m.u.fill(0); m.pos = 0; m.msz(dn); }
      const hn = (m.pos + 7) >> 3, n = hn + dn;
      const o = new Uint8Array(n + 2); o.set(m.u.subarray(0, hn)); o.set(d.u.subarray(0, dn), hn);
      const crc = crc16(0xc0c1, o, 0, n); o[n] = crc & 0xff; o[n + 1] = crc >> 8;
      out.set(h, o);
      putBW(d); putBW(hw); if (pre) putBW(pre);
    };
    /** Bắt đầu một đối tượng: số kiểu, chỗ chừa bitsize, handle, EED */
    const begin = (type, h, r) => {
      const d = getBW(); if (VER >= 21) d.ss = getBW(); d.ot(type); d.at = d.pos; if (VER < 24) d.rl(0);
      d.h(0, h);
      for (const e of r ? eedOf(r) : []) { d.bs(e.data.length); d.h(5, e.ah); d.bytes(e.data); }
      d.bs(0);
      return d;
    };
    /** Đối tượng không phải hình */
    const objStart = (type, r, h = r.h) => { const d = begin(type, h, r); d.bl((r && r.reactors.length) || 0); if (VER >= 18) d.b(r && r.xdict ? 0 : 1); if (VER >= 27) d.b(0); return d; };
    const objHandles = (r, owner) => { const hw = getBW(); hw.h(4, owner != null ? owner : (r && r.owner) || 0); for (const x of (r && r.reactors) || []) hw.h(4, x); if (VER < 18 || (r && r.xdict)) hw.h(3, (r && r.xdict) || 0); return hw; };
    /** Đối tượng hình: dữ liệu chung */
    const entStart = (type, r, ctx) => {
      const d = begin(type, r.h, r);
      d.b(0); // không có hình đại diện
      const nolinks = VER >= 18 || (ctx.prev === r.h - 1 && ctx.next === r.h + 1); // trước/sau liền handle: không cần ghi; 2004+ không còn
      d.bb(ctx.mode); d.bl(r.reactors.length);
      if (VER < 18) d.b(nolinks ? 1 : 0); else d.b(r.xdict ? 0 : 1);
      if (VER >= 27) d.b(r.type === 'REGION' && acdsH.has(r.h) ? 1 : 0); // 2013+: đối tượng có dữ liệu trong kho AcDs (REGION: hình ACIS)
      const c = fv(r, 62); const ci = c == null ? 256 : parseInt(c, 10);
      if (VER >= 18 && fv(r, 420) != null) { d.bs(0x8000 | (ci & 0xff)); d.bl((0xc2000000 | (parseInt(fv(r, 420), 10) & 0xffffff)) >>> 0); } else d.bs(ci);
      d.bd(fn(r, 48, 1));
      const lt = fs_(r, 6, 'BYLAYER').toUpperCase(); const lf = lt === 'BYLAYER' ? 0 : lt === 'BYBLOCK' ? 1 : lt === 'CONTINUOUS' ? 2 : (ltypeH.get(lt) ? 3 : 0);
      d.bb(lf); d.bb(0); // kiểu in theo lớp
      if (VER >= 21) { d.bb(0); d.rc(0); } // vật liệu theo lớp, đổ bóng
      if (VER >= 24) { d.b(0); d.b(0); d.b(0); } // kiểu hiển thị
      d.bs(fn(r, 60, 0)); d.rc(lwIdx(has(r, 370) ? fn(r, 370) : -1));
      const hw = getBW();
      if (ctx.mode === 0) hw.h(4, ctx.owner);
      for (const x of r.reactors) hw.h(4, x);
      if (VER < 18 || r.xdict) hw.h(3, r.xdict || 0);
      if (!nolinks) { hw.rel(r.h, ctx.prev || 0); hw.rel(r.h, ctx.next || 0); }
      hw.h(5, layerH.get(fs_(r, 8, '0').toUpperCase()) || layerH.get('0') || 0);
      if (lf === 3) hw.h(5, ltypeH.get(lt));
      return { d, hw };
    };
    const tableStart = (type, r, name) => { const d = objStart(type, r); d.t(name != null ? name : fs_(r, 2)); d.b(1); if (VER < 21) d.bs(0); d.b(0); return d; };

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
    const attTail = (d, r) => { // R2010+: phiên bản; R2018: kiểu (1 = một dòng); R2007+: khoá vị trí
      if (VER >= 24) d.rc(0); if (VER >= 32) d.rc(1); d.t(fs_(r, 2)); d.bs(0); d.rc(fn(r, 70)); if (VER >= 21) d.b(fn(r, 280) ? 1 : 0);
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
      ATTRIB(d, r, X) { textData(d, r, true); attTail(d, r); X.hw.h(5, styleOf(r)); },
      ATTDEF(d, r, X) { textData(d, r, true); attTail(d, r); if (VER >= 24) d.rc(0); d.t(fs_(r, 3)); X.hw.h(5, styleOf(r)); },
      MTEXT(d, r, X) {
        d.bd3(fp(r, 10)); d.bd3(ext3(r));
        let xd = fp(r, 11, null); if (!xd) { const a = fn(r, 50) * D2R; xd = { x: Math.cos(a), y: Math.sin(a), z: 0 }; } d.bd3(xd);
        d.bd(fn(r, 41)); if (VER >= 21) d.bd(fn(r, 46)); d.bd(fn(r, 40, 2.5)); d.bs(fn(r, 71, 1)); d.bs(fn(r, 72, 1)); d.bd(fn(r, 42)); d.bd(fn(r, 43));
        d.t(fall(r, 3).join('') + fs_(r, 1)); d.bs(fn(r, 73, 1)); d.bd(fn(r, 44, 1)); d.b(0);
        if (VER >= 18) d.bl(0); // nền chữ
        X.hw.h(5, styleOf(r));
        if (VER >= 32) { // 2018: bản sao dữ liệu cột (không chú thích tỉ lệ)
          d.b(1); d.bs(4); d.b(1); d.bl(fn(r, 71, 1)); d.bd3(xd); d.bd3(fp(r, 10)); d.bd(fn(r, 41)); d.bd(fn(r, 46)); d.bd(fn(r, 42)); d.bd(fn(r, 43)); d.bl(0);
          X.hw.h(5, 0); // ứng dụng (rỗng như AutoCAD/ODA)
        }
      },
      LWPOLYLINE(d, r) {
        const xs = fall(r, 10), ys = fall(r, 20); const pts = xs.map((x, i) => ({ x: pf(x) || 0, y: pf(ys[i]) || 0, b: 0 }));
        // độ phình (42) gắn với đỉnh đứng trước
        { let i = -1; for (const [c, v] of r.body) { if (c === 10) i++; else if (i >= 0 && (c === 42 || c === 40 || c === 41)) pts[i][c === 42 ? 'b' : c === 40 ? 's' : 'e'] = pf(v) || 0; } }
        const nw = pts.some((p) => p.s || p.e);
        const fl70 = fn(r, 70); const cw = fn(r, 43), el = fn(r, 38), th = fn(r, 39), ex = ext3(r);
        const nb = pts.some((p) => p.b);
        let fl = 0; if (fl70 & 1) fl |= 512; if (fl70 & 128) fl |= 256; if (cw) fl |= 4; if (el) fl |= 8; if (th) fl |= 2; if (!(ex.x === 0 && ex.y === 0 && ex.z === 1)) fl |= 1; if (nb) fl |= 16; if (nw) fl |= 32;
        d.bs(fl); if (fl & 4) d.bd(cw); if (fl & 8) d.bd(el); if (fl & 2) d.bd(th); if (fl & 1) d.bd3(ex);
        d.bl(pts.length); if (nb) d.bl(pts.length); if (nw) d.bl(pts.length);
        pts.forEach((p, i) => { if (!i) d.rd2(p); else { d.dd(p.x, pts[i - 1].x); d.dd(p.y, pts[i - 1].y); } });
        if (nb) for (const p of pts) d.bd(p.b);
        if (nw) for (const p of pts) { d.bd(p.s || 0); d.bd(p.e || 0); }
      },
      SPLINE(d, r) {
        const fl = fn(r, 70), deg = fn(r, 71, 3); const knots = fall(r, 40).map(Number); const cx = fall(r, 10), cy = fall(r, 20), cz = fall(r, 30), wts = fall(r, 41).map(Number);
        const ctrl = cx.map((x, i) => ({ x: +x, y: +cy[i] || 0, z: +cz[i] || 0 }));
        if (ctrl.length) {
          const rat = !!(fl & 4) && wts.length === ctrl.length;
          d.bl(1); if (VER >= 27) { d.bl(fl & 4 ? 4 : 0); d.bl(15); } d.bl(deg); d.b(rat ? 1 : 0); d.b(fl & 1 ? 1 : 0); d.b(fl & 2 ? 1 : 0); d.bd(fn(r, 42, 1e-10)); d.bd(fn(r, 43, 1e-10));
          d.bl(knots.length); d.bl(ctrl.length); d.b(rat ? 1 : 0);
          for (const k of knots) d.bd(k); ctrl.forEach((p, i) => { d.bd3(p); if (rat) d.bd(wts[i]); });
        } else {
          const fx = fall(r, 11), fy = fall(r, 21), fz = fall(r, 31); const fit = fx.map((x, i) => ({ x: +x, y: +fy[i] || 0, z: +fz[i] || 0 }));
          d.bl(2); if (VER >= 27) { d.bl(1 | (fl & 1 ? 4 : 0)); d.bl(0); } d.bl(deg); d.bd(fn(r, 44, 1e-10)); d.bd3(fp(r, 12)); d.bd3(fp(r, 13)); d.bl(fit.length); for (const p of fit) d.bd3(p);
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
        const sub = subOf.get(r.h); const att = sub && sub.sub.length ? sub : null; d.b(att ? 1 : 0); if (VER >= 18 && att) d.bl(att.sub.length);
        if (X.minsert) { d.bs(fn(r, 70, 1)); d.bs(fn(r, 71, 1)); d.bd(fn(r, 44)); d.bd(fn(r, 45)); }
        X.hw.h(5, brH.get(fs_(r, 2).toUpperCase()) || 0);
        if (att) { if (VER >= 18) for (const a of att.sub) X.hw.h(3, a.h); else { X.hw.h(4, att.sub[0].h); X.hw.h(4, att.sub[att.sub.length - 1].h); } X.hw.h(3, att.seq ? att.seq.h : 0); }
      },
      DIMENSION(d, r, X) {
        const t = fn(r, 70) & 7; const p = (c) => fp(r, c);
        if (VER >= 24) d.rc(0); // phiên bản lớp
        d.bd3(ext3(r)); d.rd2(p(11)); d.bd(p(11).z);
        { const f = fn(r, 70); d.rc((f & 128 ? 0 : 1) | (f & 32 ? 2 : 0) | (f & 64 ? 4 : 0) | 8); }
        d.t(fs_(r, 1)); d.bd(fn(r, 53) * D2R); d.bd(fn(r, 51) * D2R); d.bd3({ x: 1, y: 1, z: 1 }); d.bd(0);
        d.bs(fn(r, 71, 5)); d.bs(fn(r, 72, 1)); d.bd(fn(r, 41, 1)); d.bd(fn(r, 42));
        if (VER >= 21) { d.b(0); d.b(fn(r, 74) ? 1 : 0); d.b(fn(r, 75) ? 1 : 0); } // (chưa rõ), lật mũi tên 1, 2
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
        if (VER >= 21) d.bs(fn(r, 61, 5)); // số ô lưới chính
        const frz = fall(r, 331).map((h) => parseInt(h, 16)).filter((h) => all.has(h));
        d.bl(frz.length); d.bl(fn(r, 90)); d.t(fs_(r, 1)); d.rc(fn(r, 281)); d.b(fn(r, 74) ? 1 : 0); d.b(1);
        d.bd3(fp(r, 110)); d.bd3(axis(r, 111, { x: 1, y: 0, z: 0 })); d.bd3(axis(r, 112, { x: 0, y: 1, z: 0 })); d.bd(fn(r, 146)); d.bs(fn(r, 79));
        if (VER >= 18) d.bs(fn(r, 170)); // chế độ in bóng
        if (VER >= 21) { d.b(fn(r, 292, 1) ? 1 : 0); d.rc(fn(r, 282, 1)); d.bd(fn(r, 141)); d.bd(fn(r, 142)); d.cmc(fv(r, 63) != null ? fn(r, 63) : 256); } // ánh sáng mặc định
        for (const h of frz) X.hw.h(5, h);
        const clip = parseInt(fs_(r, 340, '0'), 16) || 0; X.hw.h(5, all.has(clip) ? clip : 0);
        if (VER < 18) X.hw.h(5, (vx.find((x) => x[0] === r.h) || [0, 0])[1]); X.hw.h(5, 0); X.hw.h(5, 0); // (2000: VIEWPORT ENT HEADER), UCS có tên, UCS gốc
        if (VER >= 21) { X.hw.h(4, 0); X.hw.h(5, 0); X.hw.h(4, 0); X.hw.h(3, 0); } // nền, kiểu hiển thị, in bóng, mặt trời
      },
      HATCH(d, r, X) {
        const g = r.body; let i = 0; const at = (c) => { for (let k = i; k < g.length; k++) if (g[k][0] === c) return k; return -1; };
        const take = (c) => { const k = at(c); if (k < 0) return null; i = k + 1; return g[k][1]; };
        const N = (c, def = 0) => { const v = take(c); const x = v == null ? NaN : pf(v); return isFinite(x) ? x : def; };
        const pt2 = (c) => ({ x: N(c), y: N(c + 10) });
        if (VER >= 18) { // tô chuyển màu (450…470)
          const gr = fn(r, 450); d.bl(gr); d.bl(fn(r, 451)); d.bd(gr || fn(r, 70) ? fn(r, 460) : 0.19999999999971263); d.bd(fn(r, 461)); d.bl(gr ? fn(r, 452) : 1); d.bd(fn(r, 462)); /* không tô chuyển màu: mặc định như AutoCAD/ODA */ const nc = gr ? fn(r, 453) : 0; d.bl(nc);
          const cs = []; { let cur = null; for (const [c, v] of r.body) { if (c === 463) { cur = { t: pf(v) || 0, i: 7, rgb: null }; cs.push(cur); } else if (cur && c === 63) cur.i = parseInt(v, 10); else if (cur && c === 421) cur.rgb = parseInt(v, 10); } }
          for (let k = 0; k < nc; k++) { const c = cs[k] || { t: 0, i: 7, rgb: null }; d.bd(c.t); d.cmc(c.i, c.rgb); }
          d.t(gr ? fs_(r, 470) : '');
        }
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
      // vùng (REGION): DWG 2000 — SAT bản 400 mã hoá trong từng khối; 2004–2010 — SAB "ACIS BinaryFile" liền trong đối tượng;
      // 2013+ — không có dữ liệu trong đối tượng (nằm ở mục AcDsPrototype_1b). Sau đó: khung dây (một điểm, ISOLINES 4), cờ ACIS
      REGION(d, r, X) {
        const sab = acdsH.get(r.h); const loops = sab && CAD.ACIS ? (CAD.ACIS.regionLoops(sab) || []).map((l) => l.pts) : [];
        const p0 = loops.length && loops[0].length ? loops[0][0] : { x: 0, y: 0 };
        if (VER < 27) {
          let data = null;
          if (loops.length && VER < 18) { const t = CAD.ACIS.encodeSat(CAD.ACIS.fromLoops(loops, 'sat')); data = new Uint8Array(t.length); for (let k = 0; k < t.length; k++) data[k] = t.charCodeAt(k) & 0xff; }
          else if (sab && VER >= 18) data = sab[0] === 0x41 && sab[1] === 0x43 ? sab : CAD.ACIS.fromLoops(loops, 'acis'); // ASM (2013+) → dựng lại dạng ACIS cho 2004–2010
          if (!data) d.b(1);
          else if (VER < 18) { d.b(0); d.b(1); d.bs(1); for (let k = 0; k < data.length; k += 4096) { const c = data.subarray(k, k + 4096); d.bl(c.length); d.bytes(c); } d.bl(0); }
          else { d.b(0); d.b(0); d.bs(2); d.bytes(data); }
        }
        d.b(1); d.b(1); d.bd(p0.x); d.bd(p0.y); d.bd(0); d.bl(4); d.b(0); d.bl(0); d.b(1); // khung dây: có điểm, 4 đường đẳng tham số, không dây, không bóng; ACIS rỗng = 1
        if (VER >= 21) d.bl(0); // số vật liệu
        if (VER >= 27) { d.b(0); d.bl(0); d.bs(0); d.bs(0); for (let k = 0; k < 8; k++) d.rc(0); d.bl(0); } // mã sửa đổi (GUID rỗng), số kiểu hiển thị
        // không ghi handle lịch sử (AutoCAD 2013+ không ghi cho REGION)
      },
      // vùng che: như IMAGE không ảnh (khung 1×1, U/V là cạnh khung, đường cắt theo điểm ảnh)
      WIPEOUT(d, r, X) {
        d.bl(fn(r, 90)); d.bd3(fp(r, 10)); d.bd3(fp(r, 11, { x: 1, y: 0, z: 0 })); d.bd3(fp(r, 12, { x: 0, y: 1, z: 0 })); d.rd2(fp(r, 13, { x: 1, y: 1 }));
        d.bs(fn(r, 70, 7)); d.b(fn(r, 280, 1) ? 1 : 0); d.rc(fn(r, 281, 50)); d.rc(fn(r, 282, 50)); d.rc(fn(r, 283)); if (VER >= 24) d.b(fn(r, 290) ? 1 : 0);
        const xs = fall(r, 14), ys = fall(r, 24); if (xs.length > 3 && pf(xs[0]) === pf(xs[xs.length - 1]) && pf(ys[0]) === pf(ys[ys.length - 1])) { xs.pop(); ys.pop(); } // DWG: không lặp đỉnh đầu (như AutoCAD lưu)
        const ct = xs.length === 2 && fn(r, 71, 2) === 1 ? 1 : 2; d.bs(ct);
        if (ct === 2) d.bl(xs.length); for (let k = 0; k < xs.length; k++) d.rd2({ x: pf(xs[k]) || 0, y: pf(ys[k]) || 0 });
        X.hw.h(5, 0); X.hw.h(3, 0); // định nghĩa ảnh, phản hồi định nghĩa ảnh: không có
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
      const tnum = typeNum(type); const enc = ENT[dt ? 'DIMENSION' : type === 'MINSERT' ? 'INSERT' : type];
      if (!tnum || !enc) return false;
      const { d, hw } = entStart(tnum, r, ctx);
      enc(d, r, { hw, minsert: type === 'MINSERT' });
      if (lfOf(r) === 3) { /* đã ghi trong entStart */ }
      pack(r.h, d, hw);
      // con: ATTRIB… + SEQEND
      const sub = subOf.get(r.h);
      if (sub && (sub.sub.length || sub.seq)) {
        const s = sub.sub.filter((x) => typeNum(x.type));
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
        let t = x.type; if (t === 'DIMENSION') t = DIM_T[fn(x, 70) & 7]; return !!typeNum(t) && (ENT[x.type] || /^DIMENSION/.test(t));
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
      const anon = name.startsWith('*') && !/^\*(MODEL|PAPER)_SPACE/i.test(name);
      // khối ẩn danh: BLOCK_HEADER chỉ lưu tiền tố (*D, *U, *X…), AutoCAD tự đánh số khi mở (lưu cả số → AUDIT báo tên sai)
      const d = tableStart(T.BLOCK_HEADER, br, anon ? name.replace(/\d+$/, '') : null);
      d.b(anon || (bfl & 1) ? 1 : 0); d.b(bfl & 2 ? 1 : 0); d.b(0); d.b(0); d.b(0);
      if (VER >= 18) d.bl(list.length);
      d.bd3(blk ? fp(blk, 10) : { x: 0, y: 0, z: 0 }); d.t('');
      const ins = insertsOf.get(br.h) || []; for (let k = 0; k < ins.length; k++) d.rc(1); d.rc(0);
      d.t(''); d.bl(0);
      if (VER >= 21) { d.bs(fn(br, 70, 0)); d.b(fn(br, 280, 1) ? 1 : 0); d.rc(fn(br, 281, 0)); } // đơn vị chèn, cho phép phá khối, co giãn đều
      const hw = objHandles(br, ctl('BLOCK_RECORD'));
      hw.h(5, 0); // khối tham chiếu ngoài
      hw.h(3, blkH);
      if (VER >= 18) for (const x of list) hw.h(3, x.h); else { hw.h(4, list.length ? list[0].h : 0); hw.h(4, list.length ? list[list.length - 1].h : 0); }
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
    { const d = objStart(T.VX_CONTROL, null, vxCtl); d.bl(vx.length); const hw = objHandles(null, 0); for (const x of vx) hw.h(2, x[1]); pack(vxCtl, d, hw); }
    vx.forEach(([vp, h], i) => { const d = objStart(71, null, h); d.t(i === 1 ? '1' : ''); d.b(1); d.bs(0); d.b(0); d.b(1); const hw = objHandles(null, vxCtl); hw.h(5, 0); hw.h(4, vp); hw.h(5, i && vx[i + 1] ? vx[i + 1][1] : 0); pack(h, d, hw); });

    const tabOwner = (n) => ctl(n);
    for (const r of (tables.LAYER || { items: [] }).items) {
      const d = tableStart(T.LAYER, r); const f70 = fn(r, 70); let col = fn(r, 62, 7); const off = col < 0; col = Math.abs(col) || 7;
      const plot = fv(r, 290) == null ? 1 : fn(r, 290);
      d.bs((f70 & 1 ? 1 : 0) | (off ? 2 : 0) | (f70 & 2 ? 4 : 0) | (f70 & 4 ? 8 : 0) | (plot ? 16 : 0) | (lwIdx(has(r, 370) ? fn(r, 370) : -3) << 5));
      d.cmc(col, fv(r, 420) != null ? parseInt(fv(r, 420), 10) & 0xffffff : null);
      const hw = objHandles(r, tabOwner('LAYER')); hw.h(5, 0); hw.h(5, parseInt(fs_(r, 390, '0'), 16) || 0); if (VER >= 21) hw.h(5, 0); /* vật liệu */ hw.h(5, ltypeH.get(fs_(r, 6, 'Continuous').toUpperCase()) || ltCont || 0); if (VER >= 27) hw.h(5, 0); // kiểu hiển thị (2013+)
      pack(r.h, d, hw);
    }
    for (const r of (tables.LTYPE || { items: [] }).items) {
      const d = tableStart(T.LTYPE, r); const dash = fall(r, 49).map(Number);
      d.t(fs_(r, 3)); d.bd(fn(r, 40)); d.rc(fn(r, 72, 65)); d.rc(dash.length);
      for (const x of dash) { d.bd(x); d.bs(0); d.rd(0); d.rd(0); d.bd(0); d.bd(0); d.bs(0); }
      if (VER < 21) for (let k = 0; k < 256; k++) d.rc(0); // vùng chữ (2007+: chỉ khi có đoạn chữ)
      const hw = objHandles(r, tabOwner('LTYPE')); hw.h(5, 0); for (let k = 0; k < dash.length; k++) hw.h(5, 0);
      pack(r.h, d, hw);
    }
    for (const r of (tables.STYLE || { items: [] }).items) {
      const d = tableStart(T.STYLE, r); const f = fn(r, 70);
      d.b(f & 4 ? 1 : 0); d.b(f & 1 ? 1 : 0); d.bd(fn(r, 40)); d.bd(fn(r, 41, 1)); d.bd(fn(r, 50) * D2R); d.rc(fn(r, 71));
      // 2004+: AutoCAD/ODA lấy TEXTSIZE từ "cỡ dùng lần cuối" của kiểu chữ hiện hành
      const cur = VER >= 18 && HV.$TEXTSIZE && fs_(r, 2).toUpperCase() === String(hvS('$TEXTSTYLE', 7, 'Standard')).toUpperCase();
      d.bd(cur ? hvN('$TEXTSIZE', 40, 2.5) : fn(r, 42, 2.5)); d.t(fs_(r, 3)); d.t(fs_(r, 4));
      const hw = objHandles(r, tabOwner('STYLE')); hw.h(5, 0); pack(r.h, d, hw);
    }
    for (const r of (tables.APPID || { items: [] }).items) { const d = tableStart(T.APPID, r); d.rc(0); const hw = objHandles(r, tabOwner('APPID')); hw.h(5, 0); pack(r.h, d, hw); }
    const dimOf = (r) => { const v = Object.assign({}, DIMDEF); if (r) for (const [k, c] of Object.entries(DIMCODE)) { const x = fv(r, c); if (x != null) v[k] = typeof DIMDEF[k] === 'string' ? x : pf(x); } return v; };
    for (const r of (tables.DIMSTYLE || { items: [] }).items) {
      const d = tableStart(T.DIMSTYLE, r); const v = dimOf(r);
      dimVars(d, v, false); d.bs(v.DIMLWD); d.bs(v.DIMLWE); d.b(0);
      const hw = objHandles(r, tabOwner('DIMSTYLE')); hw.h(5, 0);
      hw.h(5, parseInt(fs_(r, 340, '0'), 16) || styleH.get('STANDARD') || 0); for (const c of [341, 342, 343, 344]) hw.h(5, parseInt(fs_(r, c, '0'), 16) || 0);
      if (VER >= 21) for (const c of [345, 346, 347]) hw.h(5, parseInt(fs_(r, c, '0'), 16) || 0); // DIMLTYPE DIMLTEX1 DIMLTEX2
      pack(r.h, d, hw);
    }
    for (const r of (tables.VPORT || { items: [] }).items) {
      const d = tableStart(T.VPORT, r); const vh = fn(r, 40, 100);
      d.bd(vh); d.bd(vh * fn(r, 41, 1)); d.rd2(fp(r, 12)); d.bd3(fp(r, 17)); d.bd3(fp(r, 16, { x: 0, y: 0, z: 1 })); d.bd(fn(r, 51) * D2R); d.bd(fn(r, 42, 50)); d.bd(fn(r, 43)); d.bd(fn(r, 44));
      { const vm = fn(r, 71); d.b(vm & 1 ? 1 : 0); d.b(vm & 2 ? 1 : 0); d.b(vm & 4 ? 1 : 0); d.b(vm & 16 ? 0 : 1); } d.rc(fn(r, 281));
      if (VER >= 21) { d.b(fn(r, 292, 1) ? 1 : 0); d.rc(fn(r, 282, 1)); d.bd(fn(r, 141)); d.bd(fn(r, 142)); d.cmc(fv(r, 63) != null ? fn(r, 63) : 256); } // ánh sáng mặc định
      d.rd2(fp(r, 10)); d.rd2(fp(r, 11, { x: 1, y: 1 })); d.b(0); d.bs(fn(r, 72, 1000)); d.b(fn(r, 73, 1) ? 1 : 0); d.bb(fn(r, 74, 3) & 3);
      d.b(fn(r, 76) ? 1 : 0); d.rd2(fp(r, 15, { x: 10, y: 10 })); d.b(fn(r, 75) ? 1 : 0); d.b(fn(r, 77) ? 1 : 0); d.bs(fn(r, 78)); d.bd(fn(r, 50) * D2R); d.rd2(fp(r, 13)); d.rd2(fp(r, 14, { x: 10, y: 10 }));
      d.b(0); d.b(fn(r, 65, 1) ? 1 : 0); d.bd3(fp(r, 110)); d.bd3(axis(r, 111, { x: 1, y: 0, z: 0 })); d.bd3(axis(r, 112, { x: 0, y: 1, z: 0 })); d.bd(fn(r, 146)); d.bs(fn(r, 79));
      if (VER >= 21) { d.bs(fn(r, 60, 3)); d.bs(fn(r, 61, 5)); } // cờ lưới, số ô lưới chính
      const hw = objHandles(r, tabOwner('VPORT')); hw.h(5, 0);
      if (VER >= 21) { hw.h(4, 0); hw.h(5, 0); hw.h(3, 0); } // nền, kiểu hiển thị, mặt trời
      hw.h(5, 0); hw.h(5, 0); // UCS có tên, UCS gốc
      pack(r.h, d, hw);
    }

    /* --- đối tượng (OBJECTS) --- */
    for (const r of objs) {
      if (r.type === 'DICTIONARY' || r.type === 'ACDBDICTIONARYWDFLT') {
        const names = [], items = []; let k = null;
        for (const [c, v] of r.body) { if (c === 3) k = v; else if ((c === 350 || c === 360) && k != null) { names.push(k); items.push([c, parseInt(v, 16) || 0]); k = null; } }
        const type = r.type === 'DICTIONARY' ? T.DICTIONARY : classNum.get('ACDBDICTIONARYWDFLT');
        const d = objStart(type, r); d.bl(names.length); d.bs(fn(r, 281, 1)); d.rc(fn(r, 280, 0)); for (const n of names) d.t(n);
        const hw = objHandles(r, r.owner || 0); for (const [c, h] of items) hw.h(c === 360 ? 3 : 2, h);
        if (r.type === 'ACDBDICTIONARYWDFLT') hw.h(5, parseInt(fs_(r, 340, '0'), 16) || 0);
        pack(r.h, d, hw);
      } else if (r.type === 'WIPEOUTVARIABLES') { // khung vùng che: 0 ẩn, 1 hiện và in, 2 hiện không in
        const d = objStart(classNum.get('WIPEOUTVARIABLES'), r); d.bs(fn(r, 70, 1)); pack(r.h, d, objHandles(r));
      } else if (r.type === 'ACDBPLACEHOLDER') {
        const d = objStart(classNum.get('ACDBPLACEHOLDER'), r); pack(r.h, d, objHandles(r));
      } else if (r.type === 'MLINESTYLE') {
        const d = objStart(T.MLINESTYLE, r); d.t(fs_(r, 2)); d.t(fs_(r, 3)); d.bs(((f) => (f & ~1635) | ((f & 1) << 1) | ((f & 2) >> 1) | ((f & 32) << 1) | ((f & 64) >> 1) | ((f & 512) << 1) | ((f & 1024) >> 1))(fn(r, 70))); d.cmc(256); d.bd(fn(r, 51, 90) * D2R); d.bd(fn(r, 52, 90) * D2R);
        const off = fall(r, 49).map(Number); d.rc(off.length); for (const o of off) { d.bd(o); d.cmc(256); if (VER < 32) d.bs(32767); }
        const hw = objHandles(r); if (VER >= 32) for (let k = 0; k < off.length; k++) hw.h(5, ltByLayer || 0); // 2018: kiểu đường là handle
        pack(r.h, d, hw);
      } else if (r.type === 'LAYOUT') {
        const ps = { g: [] }, lo = { g: [] }; let cur = ps;
        for (const [c, v] of r.body) { if (c === 100 && v === 'AcDbLayout') { cur = lo; continue; } if (c === 100) continue; cur.g.push([c, v]); }
        ps.body = ps.g; lo.body = lo.g;
        const d = objStart(classNum.get('LAYOUT'), r);
        d.t(fs_(ps, 1)); d.t(fs_(ps, 2, 'none_device')); d.bs(fn(ps, 70, 688)); d.bd(fn(ps, 40)); d.bd(fn(ps, 41)); d.bd(fn(ps, 42)); d.bd(fn(ps, 43)); d.bd(fn(ps, 44)); d.bd(fn(ps, 45));
        d.t(fs_(ps, 4)); d.bd2({ x: fn(ps, 46), y: fn(ps, 47) }); d.bs(fn(ps, 72, 1)); d.bs(fn(ps, 73)); d.bs(fn(ps, 74)); d.bd2({ x: fn(ps, 48), y: fn(ps, 49) }); d.bd2({ x: fn(ps, 140), y: fn(ps, 141) });
        if (VER < 18) d.t(fs_(ps, 6)); d.bd(fn(ps, 142, 1)); d.bd(fn(ps, 143, 1)); d.t(fs_(ps, 7)); d.bs(fn(ps, 75)); d.bd(fn(ps, 147, 1)); d.bd2({ x: fn(ps, 148), y: fn(ps, 149) });
        if (VER >= 18) { d.bs(fn(ps, 76)); d.bs(fn(ps, 77, 2)); d.bs(fn(ps, 78, 300)); }
        d.t(fs_(lo, 1)); d.bs(fn(lo, 71)); d.bs(fn(lo, 70)); d.bd3(fp(lo, 13)); d.rd2(fp(lo, 10)); d.rd2(fp(lo, 11, { x: 420, y: 297 })); d.bd3(fp(lo, 12));
        d.bd3(fp(lo, 16, { x: 1, y: 0, z: 0 })); d.bd3(fp(lo, 17, { x: 0, y: 1, z: 0 })); d.bd(fn(lo, 146)); d.bs(fn(lo, 76)); d.bd3(fp(lo, 14)); d.bd3(fp(lo, 15));
        const loBr = parseInt(fs_(lo, 330, '0'), 16) || 0; const vps = VER >= 18 ? (lists.get(loBr) || []).filter((x) => x.type === 'VIEWPORT') : [];
        if (VER >= 18) d.bl(vps.length); // các khung nhìn của layout
        const hw = objHandles(r); if (VER >= 18) hw.h(5, 0); if (VER >= 21) hw.h(4, 0); hw.h(4, loBr); hw.h(4, parseInt(fs_(lo, 331, '0'), 16) || (VER >= 18 && vps.length ? vps[0].h : 0)); hw.h(5, 0); hw.h(5, 0); // khung nhìn hiện hành: thiếu thì lấy khung giấy
        for (const v of vps) hw.h(4, v.h);
        pack(r.h, d, hw);
      }
    }

    /* ================== Header ================== */
    const now = CAD.DWG.FIX_NOW != null ? new Date(CAD.DWG.FIX_NOW) : new Date(); /* FIX_NOW / FIX_RAND: cố định để phép thử so từng byte */ const jd = now.getTime() / 864e5 + 2440587.5; const jDay = Math.floor(jd), jMs = Math.round((jd - jDay) * 864e5);
    const dimCurR = (tables.DIMSTYLE || { items: [] }).items.find((x) => fs_(x, 2).toUpperCase() === String(hvS('$DIMSTYLE', 2, 'Standard')).toUpperCase());
    const dimCur = dimOf((tables.DIMSTYLE || { items: [] }).items.find((x) => fs_(x, 2).toUpperCase() === String(hvS('$DIMSTYLE', 2, 'Standard')).toUpperCase()));
    for (const k of Object.keys(DIMDEF)) { const c = DIMCODE[k]; const hv = HV['$' + k]; if (hv) { const v = Object.values(hv)[0]; if (v != null) dimCur[k] = typeof DIMDEF[k] === 'string' ? v : pf(v); } void c; }
    const guid = () => '{' + 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const r = (CAD.DWG.FIX_RAND ? CAD.DWG.FIX_RAND() : Math.random()) * 16 | 0; return (ch === 'x' ? r : (r & 3) | 8).toString(16).toUpperCase(); }) + '}';
    const P3 = (k, def) => { const h = HV[k]; return h ? { x: pf(h[10]) || 0, y: pf(h[20]) || 0, z: pf(h[30]) || 0 } : def; };
    const hw = new BW(); let hh = null; const H = (c, v) => (hh || hw).h(c, v);
    {
      const w = hw; const Z3 = { x: 0, y: 0, z: 0 }, X3 = { x: 1, y: 0, z: 0 }, Y3 = { x: 0, y: 1, z: 0 };
      if (VER >= 21) { w.ss = new BW(); hh = new BW(); }
      w.rl(0); if (VER >= 24) { w.rl(0); w.rl(0); } // chừa chỗ kích thước (2018: + phần cao, bitsize)
      if (VER >= 27) { w.b(0); w.b(0); w.b(0); } // REQUIREDVERSIONS (BLL 0: 3 bit độ dài)
      w.bd(412148564080); w.bd(1); w.bd(1); w.bd(1); w.t('m'); w.t(''); w.t(''); w.t(''); w.bl(0); w.bl(0);
      if (VER < 18) H(5, 0); // VIEWPORT ENTITY HEADER
      const tile = hvN('$TILEMODE', 70, 1);
      // DIMASO DIMSHO PLINEGEN ORTHOMODE REGENMODE FILLMODE QTEXTMODE PSLTSCALE LIMCHECK USRTIMER SKPOLY ANGDIR SPLFRAME MIRRTEXT WORLDVIEW
      [1, 1, 0, 0, 1, 1, 0, hvN('$PSLTSCALE', 70, 1), 0, ...(VER >= 18 ? [0] : []), 1, 0, 0, 0, 0, 1].forEach((x) => w.b(x));
      w.b(tile ? 1 : 0); w.b(0); w.b(1); w.b(0); w.b(0); // TILEMODE PLIMCHECK VISRETAIN DISPSILH PELLIPSE
      w.bs(1); w.bs(3020); w.bs(hvN('$LUNITS', 70, 2)); w.bs(hvN('$LUPREC', 70, 4)); w.bs(0); w.bs(0); w.bs(hvN('$ATTMODE', 70, 1)); w.bs(0);
      if (VER >= 18) { w.bl(0); w.bl(0); w.bl(0); }
      for (let k = 0; k < 5; k++) w.bs(0);
      [8, 6, 6, 6, 6, 6, 6, 3, 70, 0, 64, 4, 0, 50].forEach((x) => w.bs(x)); // SPLINESEGS … TEXTQLTY
      w.bd(hvN('$LTSCALE', 40, 1)); w.bd(hvN('$TEXTSIZE', 40, 2.5)); w.bd(0.05); w.bd(0.1); w.bd(0); w.bd(0); w.bd(0); w.bd(0); w.bd(0);
      for (let k = 0; k < 5; k++) w.bd(0);
      w.bd(0); w.bd(0); w.bd(0); w.bd(0); w.bd(0.5); w.bd(1); w.bd(1); w.t('.');
      w.bl(jDay); w.bl(jMs); w.bl(jDay); w.bl(jMs); if (VER >= 18) { w.bl(0); w.bl(0); w.bl(0); } w.bl(0); w.bl(0); w.bl(0); w.bl(0);
      w.cmc(hvN('$CECOLOR', 62, 256));
      const seedAt = w.pos; w.h(0, 0xffffff); // HANDSEED (ghi lại khi biết)
      H(5, layerH.get(String(hvS('$CLAYER', 8, '0')).toUpperCase()) || layerH.get('0') || 0);
      H(5, styleH.get(String(hvS('$TEXTSTYLE', 7, 'Standard')).toUpperCase()) || styleH.get('STANDARD') || 0);
      const cel = String(hvS('$CELTYPE', 6, 'ByLayer')).toUpperCase(); H(5, ltypeH.get(cel) || ltByLayer || 0);
      if (VER >= 21) H(5, 0); // CMATERIAL
      H(5, dimH.get(String(hvS('$DIMSTYLE', 2, 'Standard')).toUpperCase()) || dimH.get('STANDARD') || 0);
      H(5, nodItem('ACAD_MLINESTYLE') ? (() => { const ml = objs.find((o) => o.type === 'MLINESTYLE'); return ml ? ml.h : 0; })() : 0);
      w.bd(0);
      // không gian giấy
      w.bd3(Z3); w.bd3({ x: 1e20, y: 1e20, z: 1e20 }); w.bd3({ x: -1e20, y: -1e20, z: -1e20 }); w.rd2(P3('$PLIMMIN', Z3)); w.rd2(P3('$PLIMMAX', { x: 420, y: 297 })); w.bd(0);
      w.bd3(Z3); w.bd3(X3); w.bd3(Y3); H(5, 0); H(5, 0); w.bs(0); H(5, 0); for (let k = 0; k < 6; k++) w.bd3(Z3);
      // không gian mô hình
      w.bd3(P3('$INSBASE', Z3)); w.bd3(P3('$EXTMIN', Z3)); w.bd3(P3('$EXTMAX', Z3)); w.rd2(P3('$LIMMIN', Z3)); w.rd2(P3('$LIMMAX', { x: 420, y: 297 })); w.bd(0);
      w.bd3(Z3); w.bd3(X3); w.bd3(Y3); H(5, 0); H(5, 0); w.bs(0); H(5, 0); for (let k = 0; k < 6; k++) w.bd3(Z3);
      dimVars(w, dimCur, true);
      H(5, styleH.get('STANDARD') || 0); H(5, (dimCurR && parseInt(fs_(dimCurR, 341, '0'), 16)) || 0); for (const k of ['$DIMBLK', '$DIMBLK1', '$DIMBLK2']) H(5, brH.get(String(hvS(k, 1, '')).toUpperCase()) || 0); if (VER >= 21) { H(5, 0); H(5, 0); H(5, 0); } w.bs(dimCur.DIMLWD); w.bs(dimCur.DIMLWE);
      H(3, ctl('BLOCK_RECORD')); H(3, ctl('LAYER')); H(3, ctl('STYLE')); H(3, ctl('LTYPE')); H(3, ctl('VIEW')); H(3, ctl('UCS')); H(3, ctl('VPORT')); H(3, ctl('APPID')); H(3, ctl('DIMSTYLE')); if (VER < 18) H(3, vxCtl);
      H(5, nodItem('ACAD_GROUP')); H(5, nodItem('ACAD_MLINESTYLE')); H(3, nod ? nod.h : 0);
      w.bs(1); w.bs(70); w.t(''); w.t('');
      H(5, nodItem('ACAD_LAYOUT')); H(5, nodItem('ACAD_PLOTSETTINGS')); H(5, nodItem('ACAD_PLOTSTYLENAME'));
      if (VER >= 18) { H(5, nodItem('ACAD_MATERIAL')); H(5, nodItem('ACAD_COLOR')); }
      if (VER >= 21) H(5, nodItem('ACAD_VISUALSTYLE')); if (VER >= 27) H(5, 0);
      w.bl(0x2a1d); w.bs(hvN('$INSUNITS', 70, 4)); w.bs(0); w.t(guid()); w.t(guid());
      if (VER >= 18) { w.rc(127); w.rc(0); w.rc(1); w.rc(hvN('$XCLIPFRAME', 280, 0)); w.rc(2); w.rc(0); w.bs(257); w.bs(257); w.rc(0); w.rc(0); w.t(''); } // SORTENTS … PROJECTNAME
      H(5, psH || 0); H(5, msH || 0); H(5, ltByLayer || 0); H(5, ltByBlock || 0); H(5, ltCont || 0);
      if (VER >= 21) { // R2007+: máy ảnh, khối đặc, ánh sáng… (giá trị mặc định như AutoCAD)
        w.b(0); w.bl(0); w.bl(10); w.bd(1); w.bd(2); w.bd(6); w.bd(2); w.bd(50); w.bd(0); w.rc(0); w.rc(1); w.bd(0.25); w.bd(4); w.bd(Math.PI / 2); w.bd(Math.PI / 2); w.bd(0); w.bd(0);
        w.bs(7); w.rc(1); w.bd(37.795); w.bd(-122.394); w.bd(0); w.bl(-8000); w.rc(1); w.rc(1); w.rc(2); w.rc(0); w.b(1); w.cmc(1); H(5, 0); H(5, 0); H(5, 0); w.rc(0); w.bd(0);
      }
      for (let k = 0; k < 4; k++) (hh || w).bs(-1); // R2007+: nằm sau luồng handle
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
      if (VER >= 21) { head.ss = hw.ss; ssClose(head); u32(head.u, 8, head.pos - 64); head.cat(hh); }
      const data = head.done(); if (VER >= 24) { u32(data, 0, data.length - 8); u32(data, 4, 0); return data; }
      const size = data.length - 4; data[0] = size & 0xff; data[1] = (size >> 8) & 0xff; data[2] = (size >> 16) & 0xff; data[3] = size >>> 24;
      void w; return data;
    })();
    if (VER >= 18) {
      const frame = (s0, data, s1) => { const w = new BW(); for (const x of s0) w.rc(x); w.bytes(data); const c = crc16(0xc0c1, data); w.rs(c); for (const x of s1) w.rc(x); return w.done(); };
      const cw = new BW(); cw.rl(0); if (VER >= 24) { cw.rl(0); cw.rl(0); cw.ss = new BW(); } cw.bs(499 + CLS.length); cw.rc(0); cw.rc(0); cw.b(1);
      for (const [i, c] of CLS.entries()) { cw.bs(500 + i); cw.bs(c.pf || 0); cw.t(c.app || 'ObjectDBX Classes'); cw.t(c.cpp); cw.t(c.dxf); cw.b(0); cw.bs(c.item || 0x1f3); cw.bl(c.n || 0); cw.bl(22); cw.bl(42); cw.bl(0); cw.bl(0); }
      if (VER >= 24) { ssClose(cw); u32(cw.u, 8, cw.pos - 64); }
      const cd = cw.done(); if (VER >= 24) { u32(cd, 0, cd.length - 8); u32(cd, 4, 0); } else u32(cd, 0, cd.length - 4);
      // Classes: thêm 8 byte 0 sau sentinel (như AutoCAD/ODA; thiếu → AutoCAD không mở)
      return file18({ acds: VER >= 27 ? [...acdsH].filter(([h]) => all.has(h) && all.get(h).type === 'REGION').sort((a, b) => a[0] - b[0]) : [], out, header: frame(S_HDR[0], hdr, S_HDR[1]), classes: (() => { const f = frame(S_CLS[0], cd, S_CLS[1]); const o = new Uint8Array(f.length + 8); o.set(f); return o; })(), seed, jDay, jMs, measurement: hvN('$MEASUREMENT', 70, 1) });
    }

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
    { const w = new BW(); w.rl(0); for (const [i, c] of CLS.entries()) { w.bs(500 + i); w.bs(c.pf || 0); w.t(c.app || 'ObjectDBX Classes'); w.t(c.cpp); w.t(c.dxf); w.b(0); w.bs(c.item || 0x1f3); }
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
    const tplAt = h2At + h2(h2At + h2(0).length).length; // địa chỉ khác 0 dài hơn 4 byte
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

  /* ================== Vỏ file 2004+ (AC1018, AC1032) ================== */
  /** R2007+: đóng luồng chữ vào cuối phần dữ liệu: [chữ][độ dài (RS, 2 từ nếu ≥ 0x8000)][cờ 1]; không có chữ: cờ 0 */
  function ssClose(d) {
    const ss = d.ss; d.ss = null;
    if (ss && ss.pos) { d.cat(ss); const n = ss.pos; if (n < 0x8000) d.rs(n); else { d.rs(n >>> 15); d.rs(0x8000 | (n & 0x7fff)); } d.b(1); } else d.b(0);
  }
  const u32 = (a, p, v) => { a[p] = v & 0xff; a[p + 1] = (v >>> 8) & 0xff; a[p + 2] = (v >>> 16) & 0xff; a[p + 3] = (v >>> 24) & 0xff; };
  /** Checksum trang (kiểu Adler, chia khúc 0x15B0) */
  function pageSum(seed, a, s = 0, n = a.length - s) {
    let s1 = seed & 0xffff, s2 = seed >>> 16;
    while (n > 0) { const c = Math.min(0x15b0, n); n -= c; for (let k = 0; k < c; k++) { s1 += a[s++]; s2 += s1; } s1 %= 0xfff1; s2 %= 0xfff1; }
    return ((s2 << 16) | (s1 & 0xffff)) >>> 0;
  }
  const CRC32 = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; CRC32[i] = c >>> 0; }
  const crc32 = (a) => { let c = 0xffffffff; for (let i = 0; i < a.length; i++) c = (c >>> 8) ^ CRC32[(c ^ a[i]) & 0xff]; return (~c) >>> 0; };
  /** Nén theo định dạng R2004 (LZ77 biến thể): tìm đoạn lặp bằng bảng băm 3 byte */
  function compress18(src) {
    const out = []; const n = src.length; const HT = new Int32Array(1 << 15).fill(-1); let i = 0, lit0 = 0, first = true;
    const hash = (p) => ((src[p] << 7) ^ (src[p + 1] << 4) ^ src[p + 2]) & 0x7fff;
    const litLen = (L) => { // độ dài chuỗi literal (≥ 4 ở đầu; sau lệnh sao chép: 1–3 nằm trong lệnh, ≥ 4 ghi riêng)
      if (L <= 0x12) { out.push(L - 3); return; } let x = L - 3 - 0x0f; out.push(0); while (x > 0xff) { out.push(0); x -= 0xff; } out.push(x);
    };
    const longCnt = (x) => { if (x <= 0xff && x > 0) { out.push(x); return; } out.push(0); x -= 0xff; while (x > 0xff) { out.push(0); x -= 0xff; } out.push(x); };
    let pend = null; // lệnh sao chép đang chờ biết số literal theo sau
    const flush = (L, end) => { // ghi literal src[lit0 .. lit0+L)
      if (first) { if (L) litLen(L); first = false; }
      else if (pend) { const [ins, lp] = pend; pend = null; if (L > 0 && L < 4) ins[lp] |= L; else { for (const x of ins) out.push(x); if (L) litLen(L); } if (L > 0 && L < 4) for (const x of ins) out.push(x); }
      for (let k = 0; k < L; k++) out.push(src[lit0 + k]); void end;
    };
    while (i < n) {
      let best = 0, off = 0;
      if (i + 3 <= n) { const h = hash(i); const c = HT[h]; HT[h] = i;
        if (c >= 0 && i - c - 1 <= 0x7ffe) { let L = 0; while (i + L < n && src[c + L] === src[i + L] && L < 0x4000) L++; if (L >= 3) { best = L; off = i - c - 1; } if (off > 0x3fff && best < 4) best = 0; } }
      if (!best || (first && i - lit0 < 4 && i > 0) || (first && i === 0)) { i++; continue; }
      if (first && i - lit0 < 4) { i++; continue; }
      flush(i - lit0);
      // lệnh sao chép: số byte best, khoảng lùi off
      const ins = []; let lp;
      if (off <= 0x3ff && best >= 3 && best <= 14) { ins.push(((best + 1) << 4) | ((off & 3) << 2)); ins.push(off >> 2); lp = 0; }
      else if (off <= 0x3fff) {
        if (best <= 0x21) { ins.push(best + 0x1e); } else { ins.push(0x20); const x = best - 0x21; if (x <= 0xff && x > 0) ins.push(x); else { ins.push(0); let y = x - 0xff; while (y > 0xff) { ins.push(0); y -= 0xff; } ins.push(y); } }
        lp = ins.length; ins.push((off & 0x3f) << 2); ins.push(off >> 6);
      } else {
        const o2 = off - 0x3fff; // khoảng lùi xa: 0x3FFF + 14 bit; độ dài 4…9 trong lệnh (0x12…0x17), dài hơn ghi riêng (0x10)
        if (best <= 9) ins.push(0x10 | (best - 2)); else { ins.push(0x10); const x = best - 9; if (x <= 0xff && x > 0) ins.push(x); else { ins.push(0); let y = x - 0xff; while (y > 0xff) { ins.push(0); y -= 0xff; } ins.push(y); } }
        lp = ins.length; ins.push((o2 & 0x3f) << 2); ins.push((o2 >> 6) & 0xff);
      }
      pend = [ins, lp];
      for (let k = 1; k < best && i + k + 3 <= n; k++) HT[hash(i + k)] = i + k;
      i += best; lit0 = i;
    }
    if (first) { litLen(n); for (let k = 0; k < n; k++) out.push(src[k]); }
    else flush(n - lit0);
    out.push(0x11, 0, 0);
    void longCnt;
    return Uint8Array.from(out);
  }
  /* ---------- Mục AcDb:AcDsPrototype_1b (DWG 2013+): kho SAB của REGION theo handle ----------
   * đầu 0x80 byte "jard"; các đoạn (đầu 48 byte 0xD5AC + tên + chỉ số…, thân đệm 'p' tới bội 0x80):
   * 1 segidx (vị trí/cỡ từng đoạn), 2 datidx, 3 _data_ (chỉ mục 20 byte/bản ghi, đệm 'b', rồi [RL cỡ][SAB]), 4 schidx, 5 schdat (lược đồ cố định), 6 search */
  const ACDS_SCHIDX = 'BgAAAAAAAAAAAAAABQAAAEAAAAABAAAABQAAAIAAAAACAAAABQAAAMAAAAADAAAABQAAANIAAAAEAAAABQAAAOQAAAAFAAAABQAAAPYAAAAM8QoAAAAAAAgAAAAAAAAABQAAAAAAAAAEAAAABQAAAAgAAAACAAAABQAAABAAAAAFAAAABQAAABgAAAADAAAABQAAACAAAAACAAAABQAAACgAAAAEAAAABQAAADAAAAAFAAAABQAAADgAAAADAAAABgAAAEFjRGIzRFNvbGlkX0FTTV9EYXRhAEFjRGJfVGh1bWJuYWlsX1NjaGVtYQBBY0RiRHM6OlRyZWF0ZWRBc09iamVjdERhdGFTY2hlbWEAQWNEYkRzOjpMZWdhY3lTY2hlbWEAQWNEYkRzOjpJbmRleGVkUHJvcGVydHlTY2hlbWEAQWNEYkRzOjpIYW5kbGVBdHRyaWJ1dGVTY2hlbWEA';
  const ACDS_SCHDAT = 'CAAAAAEAAAAIAAAAAQAAAAgAAAAAAAAACAAAAAEAAAAIAAAAAQAAAAgAAAABAAAACAAAAAAAAAAIAAAAAQAAAAIABAAAAAAAAAAHAAAAAAAAAAIAAAAAAAAAAAAKAAAAAgAFAAAAAAAAAAYAAAAAAAAAAAAAAAEAAAAPAAAAAAACAAEAAAAAAAAAAwAAAAAAAAACAAAAAAACAAAACgAAAAIAAAAAAAAAAAACAAAAAAAAAAAAAAADAAAADwAAAAAAAAABAAAAAAAEAAAAAQAAAAAAAAABAAAAAAAFAAAAAQAAAAAAAAABAAAAAAAGAAAAAQAAAAAAAAABAAgAAAAHAAAABwAAAAEAAAABAABzc3MIAAAAQWNEYkRzOjpJRABBU01fRGF0YQBBY0RiRHM6OklEAFRodW1ibmFpbF9EYXRhAEFjRGJEczo6VHJlYXRlZEFzT2JqZWN0RGF0YQBBY0RiRHM6OkxlZ2FjeQBBY0RzOkluZGV4YWJsZQBBY0RiRHM6OkhhbmRsZUF0dHJpYnV0ZQA=';
  const b64 = (s) => { const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('latin1'); const u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); return u; };
  function acdsSection(list) {
    const N = list.length;
    const W = () => { const a = []; return { a, u8: (v) => a.push(v & 255), u32(v) { for (let k = 0; k < 4; k++) a.push((v >>> (8 * k)) & 255); }, u64(v) { this.u32(v % 4294967296); this.u32(Math.floor(v / 4294967296)); }, bytes(u) { for (const x of u) a.push(x); } }; };
    const seg = (name, idx, payload, sys, obj) => {
      const size = (48 + payload.length + 0x7f) & ~0x7f; const o = new Uint8Array(size).fill(0x70);
      o[0] = 0xac; o[1] = 0xd5; for (let k = 0; k < 6; k++) o[2 + k] = name.charCodeAt(k);
      [idx, 0, size, 0, 1, 0, sys || 0, obj || 0].forEach((v, k) => u32(o, 8 + k * 4, v)); o.fill(0x55, 40, 48); o.set(payload, 48); return o;
    };
    const di = W(); di.u32(N); di.u32(0); for (let i = 0; i < N; i++) { di.u32(3); di.u32(i * 20); di.u32(0); }
    const obj = Math.ceil((48 + 20 * N) / 16); const da = W(); let off = 0;
    for (const [h, sab] of list) { da.u32(20); da.u32(1); da.u64(h); da.u32(off); off += 4 + sab.length; }
    while (48 + da.a.length < obj * 16) da.u8(0x62);
    for (const [, sab] of list) { da.u32(sab.length); da.bytes(sab); }
    const se = W(); se.u32(2); se.u32(0); se.u64(N); for (let i = 0; i < N; i++) se.u64(i); se.u32(1); se.u32(0); se.u32(N);
    list.forEach(([h], i) => { se.u64(h); se.u64(1); se.u64(i); }); se.u32(1); se.u64(0); se.u32(1); se.u32(0); se.u32(0);
    const S = [null, null, seg('datidx', 2, Uint8Array.from(di.a)), seg('_data_', 3, Uint8Array.from(da.a), 0, obj), seg('schidx', 4, b64(ACDS_SCHIDX), 15), seg('schdat', 5, b64(ACDS_SCHDAT), 20), seg('search', 6, Uint8Array.from(se.a))];
    const segidxSize = (48 + 8 * 12 + 0x7f) & ~0x7f; const offs = []; let p = 0x80 + segidxSize; offs[1] = 0x80;
    for (let i = 2; i < S.length; i++) { offs[i] = p; p += S[i].length; }
    const si = W(); for (let i = 0; i < 8; i++) { if (i >= 1 && i <= 6) { si.u64(offs[i]); si.u32(i === 1 ? segidxSize : S[i].length); } else { si.u64(0); si.u32(0); } }
    S[1] = seg('segidx', 1, Uint8Array.from(si.a));
    const out = new Uint8Array(p); [0x6472616a, 0x80, 8, 2, 0, 1, 0x80, 0, 7, 4, 2, 6, 0, p].forEach((v, k) => u32(out, k * 4, v));
    for (let i = 1; i < S.length; i++) out.set(S[i], offs[i]);
    return out;
  }
  /** Ghép các phần thành file 2004+: trang dữ liệu (đầu 32 byte mã hoá), bản đồ phần, bản đồ trang, đầu file mã hoá */
  function file18(X) {
    const V32 = VER >= 32, R7 = VER >= 21; // R7: 2007+ (chữ UTF-16, AppInfo/RevHistory/ObjFreeSpace kiểu mới); V32: 2018 (AuxHeader RL, đầu file 0x3C)
    const vs = 'AC10' + { 18: '18', 24: '24', 27: '27', 32: '32' }[VER]; const dv = { 18: 0x19, 24: 0x1d, 27: 0x1f, 32: 0x21 }[VER], mv = { 18: 0, 24: 6, 27: 0x69, 32: 0x37 }[VER]; // số đời / bản bảo trì như ODA ghi
    const tu = (w, s) => { if (R7) { w.rs(s.length + 1); for (let k = 0; k < s.length; k++) w.rs(s.charCodeAt(k)); w.rs(0); } else { const a = encAnsi(s); w.rs(a.length + 1); w.bytes(a); w.rc(0); } };
    // các phần
    const S = [];
    const sec = (name, data, comp, max) => { S.push({ name, data, comp, max: max || 0x7400, id: 0 }); };
    { const w = new BW(); for (let k = 0; k < 8; k++) tu(w, ''); w.rl(0); w.rl(0); w.rl(X.jDay); w.rl(X.jMs); w.rl(X.jDay); w.rl(X.jMs); w.rs(0); w.rl(0); w.rl(0); sec('AcDb:SummaryInfo', w.done(), 1); }
    { const w = new BW(); for (const x of S_IMG[0]) w.rc(x); w.rl(1); w.rc(0); for (const x of S_IMG[1]) w.rc(x); sec('AcDb:Preview', w.done(), 1); }
    { const w = new BW(); const xml = '<ProductInformation name ="CADIQQ 2D" build_version="1.0" registry_version="1.0" install_id_string="CADIQQ" registry_localeID="1033"/>';
      if (R7) { w.rl(2); tu(w, 'AppInfoDataList'); w.rl(3); for (let k = 0; k < 16; k++) w.rc(0); tu(w, 'CADIQQ 2D'); for (let k = 0; k < 16; k++) w.rc(0); tu(w, 'This file was last saved by CADIQQ 2D.'); for (let k = 0; k < 16; k++) w.rc(0); tu(w, xml); }
      else { tu(w, 'AppInfoDataList'); w.rl(2); tu(w, '4001'); tu(w, xml); tu(w, 'CADIQQ 2D'); }
      sec('AcDb:AppInfo', w.done(), 1); }
    if (R7) { const w = new BW(); w.rl(0); w.rl(0); w.rl(1); w.rl(0); sec('AcDb:RevHistory', w.done(), 2); } else S.push({ name: 'AcDb:RevHistory', data: new Uint8Array(12), comp: 2, max: 0x7400, id: 0, empty: true }); // 2004: khai 12 byte, không trang (như ODA; khai 0 → AutoCAD không mở)
    // đối tượng: RL 0x0DCA rồi từng đối tượng; bản đồ handle tính từ đầu phần
    const offs = []; let total = 4; const hs = [...X.out.keys()].sort((a, b) => a - b); for (const h of hs) total += X.out.get(h).length;
    const ob = new Uint8Array(total); u32(ob, 0, 0x0dca); { let p = 4; for (const h of hs) { offs.push([h, p]); ob.set(X.out.get(h), p); p += X.out.get(h).length; } }
    sec('AcDb:AcDbObjects', ob, 2);
    { const w = new BW(); if (R7) { w.rl(0); w.rl(0); w.rl(hs.length); w.rl(0); } else { w.rl(0); w.rl(hs.length); } w.rl(X.jDay); w.rl(X.jMs); if (!R7) w.rl(0); w.rc(4);
      for (const v of [0x32, 0x64, 0x200, 0xffffffff]) { w.rl(v); if (R7) w.rl(0); w.rl(0); if (R7) w.rl(0); } sec('AcDb:ObjFreeSpace', w.done(), 2); }
    { const w = new BW(); w.rs(0); w.rs(X.measurement); sec('AcDb:Template', w.done(), 2); }
    { const w = new BW(); let i = 0; // bản đồ handle: như DWG 2000
      while (i < offs.length) {
        const m = new BW(); m.rc(0); m.rc(0); let lh = 0, lo = 0;
        while (i < offs.length) { const p = m.pos; m.umc(offs[i][0] - lh); m.mc(offs[i][1] - lo); if ((m.pos >> 3) > 2030) { m.pos = p; break; } lh = offs[i][0]; lo = offs[i][1]; i++; }
        const a = m.done(); const n = a.length; a[0] = n >> 8; a[1] = n & 0xff; const c = crc16(0xc0c1, a); w.bytes(a); w.rc(c >> 8); w.rc(c & 0xff);
      }
      const e = Uint8Array.of(0, 2); w.bytes(e); const c = crc16(0xc0c1, e); w.rc(c >> 8); w.rc(c & 0xff); sec('AcDb:Handles', w.done(), 2); }
    sec('AcDb:Classes', X.classes, 2);
    { const w = new BW(); const W = (v) => { w.rs(v); if (V32) w.rl(mv); else w.rs(mv); };
      w.rc(0xff); w.rc(0x77); w.rc(0x01); W(dv); w.rl(1); w.rl(0xffffffff); w.rs(1); w.rs(0); w.rl(0); W(dv); W(dv); w.rs(5); w.rs(0x893); w.rs(5); w.rs(0x893); w.rs(0); w.rs(1);
      for (let k = 0; k < 5; k++) w.rl(0); w.rl(X.jDay); w.rl(X.jMs); w.rl(X.jDay); w.rl(X.jMs); w.rl(X.seed < 0x7fffffff ? X.seed : 0xffffffff); w.rl(0); w.rs(0); w.rs(1); w.rl(0); w.rl(0); w.rl(0); w.rl(1); for (let k = 0; k < 4; k++) w.rl(0);
      sec('AcDb:AuxHeader', w.done(), 2); }
    sec('AcDb:Header', X.header, 2);
    if (VER >= 27 && X.acds && X.acds.length) sec('AcDb:AcDsPrototype_1b', acdsSection(X.acds), 2);
    // số phần (id) theo thứ tự ODA: Header 1, AuxHeader 2 … FileDepList 12
    const IDS = { 'AcDb:Header': 1, 'AcDb:AuxHeader': 2, 'AcDb:Classes': 3, 'AcDb:Handles': 4, 'AcDb:Template': 5, 'AcDb:ObjFreeSpace': 6, 'AcDb:AcDbObjects': 7, 'AcDb:RevHistory': 8, 'AcDb:SummaryInfo': 9, 'AcDb:Preview': 10, 'AcDb:AppInfo': 11, 'AcDb:AcDsPrototype_1b': 12 };
    for (const x of S) x.id = IDS[x.name];
    // trang dữ liệu
    const F = []; let addr = 0x100; const pages = []; let pid = 0; let summaryAt = 0, previewAt = 0, appAt = 0;
    for (const x of S) {
      x.pages = []; if (x.empty) continue;
      if (x.comp === 1) x.max = Math.max(0x20, (x.data.length + 0x1f) & ~0x1f);
      for (let off = 0; off < Math.max(1, x.data.length); off += x.max) {
        const part = x.data.subarray(off, Math.min(x.data.length, off + x.max));
        // AutoCAD đòi mỗi trang nén giải ra đủ kích thước trang (0x7400): đệm 0 rồi mới nén (ODA làm vậy; thiếu → AutoCAD không mở)
        let body; if (x.comp === 2) { const full = new Uint8Array(x.max); full.set(part); body = compress18(full); } else { body = new Uint8Array(x.max); body.set(part); }
        const size = (32 + body.length + 0x1f) & ~0x1f; const pg = new Uint8Array(size); pg.set(body, 32);
        const dck = pageSum(0, body); const H = [0x4163043b, x.id, body.length, size, off, 0, 0, dck];
        const hb = new Uint8Array(32); H.forEach((v, k) => u32(hb, k * 4, v)); const hck = pageSum(dck, hb); u32(hb, 24, hck); u32(hb, 28, dck);
        const mask = (0x4164536b ^ addr) >>> 0; for (let k = 0; k < 8; k++) u32(pg, k * 4, (((hb[k * 4] | (hb[k * 4 + 1] << 8) | (hb[k * 4 + 2] << 16) | (hb[k * 4 + 3] << 24)) >>> 0) ^ mask) >>> 0);
        const id = ++pid; pages.push([id, size]); x.pages.push({ id, csize: body.length, off });
        if (x.name === 'AcDb:SummaryInfo') summaryAt = addr + 32; if (x.name === 'AcDb:Preview') previewAt = addr + 32; if (x.name === 'AcDb:AppInfo' && !appAt) appAt = addr + 32;
        F.push(pg); addr += size;
      }
    }
    const sysPageOf = (type, data) => {
      const c = compress18(data); const size = (0x14 + c.length + 0x20 + 0x1f) & ~0x1f; const pg = new Uint8Array(size);
      u32(pg, 0, type); u32(pg, 4, data.length); u32(pg, 8, c.length); u32(pg, 12, 2); u32(pg, 16, 0); pg.set(c, 20);
      u32(pg, 16, pageSum(pageSum(0, pg, 0, 20), c)); return { pg, len: 20 + c.length };
    };
    // bản đồ phần
    const order = ['', ...(S.some((y) => y.name === 'AcDb:AcDsPrototype_1b') ? ['AcDb:AcDsPrototype_1b'] : []), 'AcDb:AppInfo', 'AcDb:Preview', 'AcDb:SummaryInfo', 'AcDb:RevHistory', 'AcDb:AcDbObjects', 'AcDb:ObjFreeSpace', 'AcDb:Template', 'AcDb:Handles', 'AcDb:Classes', 'AcDb:AuxHeader', 'AcDb:Header'];
    const smW = new BW(); smW.rl(order.length); smW.rl(2); smW.rl(0x7400); smW.rl(0); smW.rl(order.length);
    for (const nm of order) {
      const x = nm ? S.find((y) => y.name === nm) : { name: '', data: new Uint8Array(0), comp: 2, max: 0x7400, id: 0, pages: [] };
      smW.rl(x.data.length); smW.rl(0); smW.rl(x.pages.length); smW.rl(x.max); smW.rl(1); smW.rl(x.comp); smW.rl(x.id); smW.rl(0);
      for (let k = 0; k < 64; k++) smW.rc(k < nm.length ? nm.charCodeAt(k) : 0);
      for (const p of x.pages) { smW.rl(p.id); smW.rl(p.csize); smW.rl(p.off); smW.rl(0); }
    }
    const smId = pid + 2; const sm = sysPageOf(0x4163003b, smW.done()); const smAt = addr; F.push(sm.pg); pages.push([smId, sm.pg.length]); addr += sm.pg.length;
    const pmId = pid + 4; const pmAt = addr;
    // bản đồ trang: gồm cả chính nó (kích thước tính trước theo số mục)
    const pmEntries = pages.length + 1; let pmPg = null;
    for (let tries = 0; tries < 4; tries++) {
      const w = new BW(); for (const [id, sz] of pages) { w.rl(id); w.rl(sz); } w.rl(pmId); w.rl(pmPg ? pmPg.pg.length : 0x20); void pmEntries;
      const nx = sysPageOf(0x41630e3b, w.done()); if (pmPg && nx.pg.length === pmPg.pg.length) { pmPg = nx; break; } pmPg = nx;
    }
    // đầu file 0x6C byte (mã hoá XOR) + bản sao ở cuối
    const tailAt = pmAt + pmPg.len + 20; const fileLen = tailAt + 0x6c;
    const hd = new Uint8Array(0x6c); for (const [k, ch] of [...'AcFssFcAJMB'].entries()) hd[k] = ch.charCodeAt(0);
    const HH = [[0x10, 0x6c], [0x14, 4], [0x24, 1], [0x28, pmId], [0x2c, pmAt + pmPg.pg.length - 0x100], [0x34, tailAt], [0x40, pages.length + 1], [0x44, 0x20], [0x48, 0x80], [0x4c, 0x40], [0x50, pmId], [0x54, pmAt - 0x100], [0x5c, smId], [0x60, pmId]];
    for (const [p, v] of HH) u32(hd, p, v); u32(hd, 0x68, crc32(hd));
    const enc = new Uint8Array(0x6c); { let sd = 1; for (let k = 0; k < 0x6c; k++) { sd = (Math.imul(sd, 0x343fd) + 0x269ec3) >>> 0; enc[k] = hd[k] ^ ((sd >>> 16) & 0xff); } }
    const u = new Uint8Array(Math.max(fileLen, pmAt + pmPg.pg.length));
    for (const [k, ch] of [...vs].entries()) u[k] = ch.charCodeAt(0);
    u[0x0b] = mv; u[0x0c] = 3; u32(u, 0x0d, previewAt); u[0x11] = 0x21; u[0x12] = 0x37; u[0x13] = 30; u32(u, 0x20, summaryAt); u32(u, 0x28, 0x80); u32(u, 0x2c, appAt);
    if (V32) { u32(u, 0x3c, 0x37); u32(u, 0x40, 0x37); }
    u.set(enc, 0x80); u.set(SENT('f8466a0496730ed9162f6768d4f74a4ad0576876'), 0xec);
    let p = 0x100; for (const pg of F) { u.set(pg, p); p += pg.length; }
    u.set(pmPg.pg.subarray(0, pmPg.len), pmAt);
    { const t = new Uint8Array(20); u32(t, 0, 0x41630e3b); u32(t, 12, 2); u.set(t, pmAt + pmPg.len); }
    u.set(enc, tailAt);
    return u.subarray(0, fileLen);
  }

  // MS: kích thước đối tượng (modular short)
  BW.prototype.msz = function (v) { for (;;) { if (v < 0x8000) { this.rs(v); return; } this.rs(0x8000 | (v & 0x7fff)); v = Math.floor(v / 0x8000); } };

  /* ================== Kiểm tra sau khi ghi ================== */
  /** Tóm tắt bản vẽ để đối chiếu: số đối tượng theo loại ở từng không gian, layer, khối, layout, tổng toạ độ điểm chính, giá trị thuộc tính */
  function summary(doc) {
    const pts = ['p', 'p1', 'p2', 'c'];
    const one = (L) => {
      const t = {}; let xy = 0, att = 0, attLen = 0;
      for (const e of L) {
        t[e.type] = (t[e.type] || 0) + 1;
        if (e.atts) for (const v of Object.values(e.atts)) if (v != null && v !== '') { att++; attLen += String(v).length; }
        for (const k of pts) { const q = e[k]; if (q && isFinite(q.x) && isFinite(q.y)) xy += Math.abs(q.x) + Math.abs(q.y); }
      }
      return { n: L.length, t, xy, att, attLen };
    };
    const blocks = {}; for (const [k, b] of Object.entries(doc.blocks || {})) blocks[k.toUpperCase()] = ((b && b.ents) || []).length;
    return {
      model: one(doc.model),
      layouts: Object.fromEntries((doc.layouts || []).map((l) => [l.name.toUpperCase(), one(l.ents)])),
      layers: doc.layers.map((l) => l.name.toUpperCase()).sort(),
      blocks,
    };
  }
  /** Đọc lại nội dung DWG vừa ghi (u8) bằng bộ đọc riêng và so với bản vẽ đang mở.
   *  Trả về danh sách chỗ lệch (rỗng = khớp). Đọc lỗi cũng trả về một dòng lỗi. */
  function verify(doc, u8) {
    const diffs = [];
    let a, b;
    try {
      a = summary(doc);
      const d2 = new CAD.Doc(); CAD.DXF.load(d2, u8); b = summary(d2);
    } catch (e) { return ['Không đọc lại được file vừa ghi: ' + e.message]; }
    const near = (x, y) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x), Math.abs(y));
    const cmpSpace = (name, x, y) => {
      if (!y) { diffs.push(`${name}: mất cả không gian`); return; }
      if (x.n !== y.n) diffs.push(`${name}: ${x.n} → ${y.n} đối tượng`);
      for (const k of new Set([...Object.keys(x.t), ...Object.keys(y.t)])) if ((x.t[k] || 0) !== (y.t[k] || 0)) diffs.push(`${name}: ${k} ${x.t[k] || 0} → ${y.t[k] || 0}`);
      if (!near(x.xy, y.xy)) diffs.push(`${name}: toạ độ lệch (${x.xy} → ${y.xy})`);
      if (x.att !== y.att || x.attLen !== y.attLen) diffs.push(`${name}: giá trị thuộc tính ${x.att} → ${y.att}`);
    };
    cmpSpace('Model', a.model, b.model);
    for (const [k, v] of Object.entries(a.layouts)) cmpSpace('Layout ' + k, v, b.layouts[k]);
    const lost = a.layers.filter((n) => !b.layers.includes(n)); if (lost.length) diffs.push('Mất layer: ' + lost.slice(0, 5).join(', ') + (lost.length > 5 ? '…' : ''));
    // khối ẩn danh (*U, *D, *X…): DWG chỉ lưu tiền tố, số thứ tự do bên đọc đánh lại → so theo tập kích thước của từng tiền tố
    const anon = (k) => /^\*[A-Z]/.test(k) && !/^\*(MODEL|PAPER)_SPACE/.test(k);
    for (const [k, n] of Object.entries(a.blocks)) if (anon(k)) continue; else if (n && b.blocks[k] == null) diffs.push('Mất khối ' + k); else if (n && b.blocks[k] !== n) diffs.push(`Khối ${k}: ${n} → ${b.blocks[k]} đối tượng`);
    const sizes = (bl) => { const m = {}; for (const [k, n] of Object.entries(bl)) if (anon(k) && n) (m[k[1]] = m[k[1]] || []).push(n); for (const v of Object.values(m)) v.sort((x, y) => x - y); return m; };
    const sa = sizes(a.blocks), sb = sizes(b.blocks);
    for (const [p, v] of Object.entries(sa)) { const w = sb[p] || []; if (v.join() !== w.join()) diffs.push(`Khối ẩn danh *${p}…: ${v.length} khối (${v.reduce((x, y) => x + y, 0)} đối tượng) → ${w.length} khối (${w.reduce((x, y) => x + y, 0)} đối tượng)`); }
    return diffs;
  }

  // bản JS cũ: phép thử so từng byte với bộ ghi Rust (CAD.DWG.write) và thử từng khối (BW, compress18…)
  CAD.DWGJS = { write, verify, summary, BW, crc16, encAnsi, compress18, pageSum };
})(typeof globalThis !== 'undefined' ? globalThis.CAD : self.CAD);
