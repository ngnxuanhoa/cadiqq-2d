/* CADIQQ 2D - Đọc file DWG bằng mã riêng (không cần ODA File Converter).
   Hỗ trợ: R13/R14 (AC1012/AC1014), 2000 (AC1015), 2004 (AC1018), 2007 (AC1021), 2010 (AC1024), 2013 (AC1027), 2018 (AC1032).
   Kết quả là cấu trúc giống CAD.DXF.parse (bản ghi theo mã nhóm DXF) để dùng chung toàn bộ bộ chuyển đổi DXF → Doc.
   Theo tài liệu công khai "Open Design Specification for .dwg files" (Open Design Alliance). */
(function (CAD) {
  'use strict';

  /* ================== Đọc theo bit ================== */
  const f64 = new DataView(new ArrayBuffer(8));
  let TU = new Uint16Array(1024);
  /** Mảng mã UTF-16 → chuỗi (theo khúc để không vượt giới hạn số đối số) */
  function u16str(a, m) {
    if (m <= 8192) return String.fromCharCode.apply(null, a.subarray(0, m));
    let out = ''; for (let k = 0; k < m; k += 8192) out += String.fromCharCode.apply(null, a.subarray(k, Math.min(m, k + 8192))); return out;
  }
  class Bits {
    constructor(u8, bytePos = 0) { this.u = u8; this.pos = bytePos * 8; this.ver = 0; this.cp = null; this.ss = null; }
    get byte() { return this.pos >> 3; }
    /** Số lượng đọc được phải vừa phần dữ liệu còn lại (mỗi phần tử ít nhất bits bit): đọc lệch → số rác khổng lồ → báo lỗi thay vì ngốn bộ nhớ */
    need(n, bits, what) { if (n > 0 && this.lim != null && n * bits > this.lim - this.pos) throw new Error(what + ': số lượng không hợp lệ (' + n + ')'); return n; }
    seekBit(p) { this.pos = p; return this; }
    b() { const p = this.pos++; return (this.u[p >> 3] >> (7 - (p & 7))) & 1; }
    bb() { return (this.b() << 1) | this.b(); }
    b3() { let v = 0; for (let k = 0; k < 3; k++) { v = (v << 1) | this.b(); if (!(v & 1)) break; } return v; }
    rc() {
      const p = this.pos, i = p >> 3, s = p & 7; this.pos += 8;
      return s ? ((this.u[i] << s) | (this.u[i + 1] >> (8 - s))) & 0xff : this.u[i];
    }
    rs() { const a = this.rc(); return a | (this.rc() << 8); }
    rsS() { const v = this.rs(); return v & 0x8000 ? v - 0x10000 : v; }
    rl() { const a = this.rs(); return (a + this.rs() * 65536) >>> 0; }
    rlS() { return this.rl() | 0; }
    rd() { for (let k = 0; k < 8; k++) f64.setUint8(k, this.rc()); return f64.getFloat64(0, true); }
    bytes(n) { const o = new Uint8Array(n); if (!(this.pos & 7)) { const i = this.pos >> 3; o.set(this.u.subarray(i, i + n)); this.pos += n * 8; } else for (let k = 0; k < n; k++) o[k] = this.rc(); return o; }
    bs() { switch (this.bb()) { case 0: return this.rsS(); case 1: return this.rc(); case 2: return 0; default: return 256; } }
    bl() { switch (this.bb()) { case 0: return this.rlS(); case 1: return this.rc(); default: return 0; } }
    bll() { const n = (this.b() << 2) | (this.b() << 1) | this.b(); let v = 0; for (let k = 0; k < n; k++) v += this.rc() * 2 ** (8 * k); return v; }
    bd() { switch (this.bb()) { case 0: return this.rd(); case 1: return 1; case 2: return 0; default: return 0; } }
    dd(def) {
      const c = this.bb(); if (c === 0) return def; if (c === 3) return this.rd();
      f64.setFloat64(0, def, true);
      if (c === 1) { for (let k = 0; k < 4; k++) f64.setUint8(k, this.rc()); } else { f64.setUint8(4, this.rc()); f64.setUint8(5, this.rc()); for (let k = 0; k < 4; k++) f64.setUint8(k, this.rc()); }
      return f64.getFloat64(0, true);
    }
    rd2() { return { x: this.rd(), y: this.rd() }; }
    rd3() { return { x: this.rd(), y: this.rd(), z: this.rd() }; }
    bd2() { return { x: this.bd(), y: this.bd() }; }
    bd3() { return { x: this.bd(), y: this.bd(), z: this.bd() }; }
    /** Độ dày: R2000+ một bit báo 0 */
    bt() { if (this.ver >= R2000 && this.b()) return 0; return this.bd(); }
    /** Pháp tuyến: R2000+ một bit báo (0,0,1) */
    be() { if (this.ver >= R2000) { if (this.b()) return { x: 0, y: 0, z: 1 }; } return this.bd3(); }
    /** Ký tự mô-đun (có dấu) */
    mc() { let v = 0, sh = 0; for (let k = 0; k < 8; k++) { const c = this.rc(); if (c & 0x80) { v += (c & 0x7f) * 2 ** sh; sh += 7; } else { v += (c & 0x3f) * 2 ** sh; return c & 0x40 ? -v : v; } } return v; }
    umc() { let v = 0, sh = 0; for (let k = 0; k < 8; k++) { const c = this.rc(); v += (c & 0x7f) * 2 ** sh; sh += 7; if (!(c & 0x80)) return v; } return v; }
    ms() { let v = 0, sh = 0; for (let k = 0; k < 4; k++) { const w = this.rs(); if (w & 0x8000) { v += (w & 0x7fff) * 2 ** sh; sh += 15; } else { v += w * 2 ** sh; return v; } } return v; }
    /** Tham chiếu handle: mã (4 bit) + số byte (4 bit) + giá trị */
    h() { const c = this.rc(); const n = c & 15; let v = 0; for (let k = 0; k < n; k++) v = v * 256 + this.rc(); return { code: c >> 4, v }; }
    /** Chữ: R2007+ đọc từ luồng chữ riêng (UTF-16) */
    t() {
      if (this.ss) return this.ss.tu();
      const n = this.bs(); if (n <= 0) return '';
      const raw = this.bytes(n); let e = raw.length; while (e > 0 && raw[e - 1] === 0) e--;
      return decodeAnsi(raw.subarray(0, e), this.cp);
    }
    /** Chữ UTF-16 (R2007+): đọc cả khối vào bộ đệm rồi dựng chuỗi một lần (bản vẽ lớn có hàng chục triệu ký tự) */
    tu() {
      const n = this.bs(); if (n <= 0) return '';
      const u = this.u, p = this.pos, s = p & 7; let i = p >> 3; this.pos += n * 16;
      if (TU.length < n) TU = new Uint16Array(n * 2);
      const a = TU; let m = 0;
      if (!s) { for (let k = 0; k < n; k++, i += 2) { const c = u[i] | (u[i + 1] << 8); if (c) a[m++] = c; } }
      else { const r = 8 - s; for (let k = 0; k < n; k++, i += 2) { const c = (((u[i] << s) | (u[i + 1] >> r)) & 0xff) | ((((u[i + 1] << s) | (u[i + 2] >> r)) & 0xff) << 8); if (c) a[m++] = c; } }
      return u16str(a, m);
    }
    /** Màu (CMC) của bảng: R2004+ có màu thật và tên */
    cmc() {
      const idx = this.bs(); if (this.ver < R2004) return { idx };
      const rgb = this.bl() >>> 0; const fl = this.rc(); const o = { idx, rgb };
      const hi = rgb >>> 24; if (hi === 0xc3) o.idx = rgb & 0xff; else if (hi === 0xc2) o.tc = rgb & 0xffffff; else if (hi === 0xc0) o.idx = 256; else if (hi === 0xc1) o.idx = 0;
      if (fl & 1) o.name = this.t(); if (fl & 2) o.book = this.t();
      return o;
    }
    /** Màu (ENC) của đối tượng hình: R2004+ cờ trong byte cao */
    enc() {
      if (this.ver < R2004) return { idx: this.bs() };
      const v = this.bs() & 0xffff; const o = { idx: v & 0x1ff, fl: v >> 8 };
      // 0x40: màu sổ màu (DBCOLOR) — giá trị nằm ở đối tượng DBCOLOR (handle ở luồng handle), phần dữ liệu không có RGB
      if ((o.fl & 0xc0) === 0x80) o.rgb = this.bl() >>> 0;
      if (o.fl & 0x20) o.alpha = this.bl() >>> 0;
      return o;
    }
    /** Kiểu đối tượng: R2010+ mã 2 bit (OT) */
    ot() { if (this.ver < R2010) return this.bs(); switch (this.bb()) { case 0: return this.rc(); case 1: return this.rc() + 0x1f0; default: return this.rs(); } }
  }
  const R13 = 13, R14 = 14, R2000 = 15, R2004 = 18, R2007 = 21, R2010 = 24, R2013 = 27, R2018 = 32;
  const VERS = { AC1012: R13, AC1014: R14, AC1015: R2000, AC1018: R2004, AC1021: R2007, AC1024: R2010, AC1027: R2013, AC1032: R2018 };
  /* Bảng mã trang của DWG (số ghi ở đầu file) → tên bộ giải mã của TextDecoder */
  const CPS = { 28: 'windows-1250', 29: 'windows-1251', 30: 'windows-1252', 32: 'windows-1253', 33: 'windows-1254', 34: 'windows-1255', 35: 'windows-1256', 36: 'windows-1257', 37: 'windows-874',
    38: 'shift_jis', 39: 'gbk', 40: 'euc-kr', 41: 'big5', 44: 'windows-1258', 31: 'gbk', 24: 'big5', 25: 'euc-kr', 22: 'shift_jis' };
  const decs = {};
  /** Chuỗi ANSI theo bảng mã của file; ký tự ngoài bảng mã AutoCAD ghi dạng \U+XXXX */
  const uesc = (s) => (s.indexOf('\\U+') < 0 ? s : s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  function decodeAnsi(raw, cp) {
    let ascii = true; for (let k = 0; k < raw.length; k++) if (raw[k] > 0x7f) { ascii = false; break; }
    if (ascii) { let s = ''; for (let k = 0; k < raw.length; k++) s += String.fromCharCode(raw[k]); return uesc(s); }
    const nm = CPS[cp] || 'windows-1252';
    if (nm === 'windows-1252') return uesc(CAD.dec1252(raw));
    try { return uesc((decs[nm] || (decs[nm] = new TextDecoder(nm))).decode(raw)); } catch (e) { return uesc(CAD.dec1252(raw)); }
  }
  const absH = (r, ref) => { switch (r.code) { case 6: return ref + 1; case 8: return ref - 1; case 10: return ref + r.v; case 12: return ref - r.v; default: return r.v; } };

  /* ================== Giải nén R2004+ (biến thể LZ77) ================== */
  function decompress(src, s0, clen, dlen) {
    const dst = new Uint8Array(dlen); let i = s0, o = 0; const end = s0 + clen;
    const lit = () => { const c = src[i++]; if (c >= 1 && c <= 0x0f) return [c + 3, 0]; if (c === 0) { let t = 0x0f; let b; while ((b = src[i++]) === 0) t += 0xff; return [t + b + 3, 0]; } return [0, c]; };
    const longOff = () => { let b = src[i++]; let t = 0; if (b === 0) { t = 0xff; while ((b = src[i++]) === 0) t += 0xff; } return t + b; };
    const twoOff = () => { const a = src[i++], b = src[i++]; return [(a >> 2) | (b << 6), a & 3]; };
    let [n, op] = lit(); for (let k = 0; k < n && o < dlen; k++) dst[o++] = src[i++];
    op = 0;
    while (i < end && o < dlen) { // đủ dữ liệu thì dừng: cuối trang có thể còn byte đệm
      if (op === 0) op = src[i++];
      let cb, off, ll;
      if (op >= 0x40) { cb = ((op & 0xf0) >> 4) - 1; const op2 = src[i++]; off = (op2 << 2) | ((op & 0x0c) >> 2); if (op & 3) { ll = op & 3; op = 0; } else [ll, op] = lit(); }
      else if (op >= 0x21) { cb = op - 0x1e; [off, ll] = twoOff(); if (ll) op = 0; else [ll, op] = lit(); }
      else if (op === 0x20) { cb = longOff() + 0x21; [off, ll] = twoOff(); if (ll) op = 0; else [ll, op] = lit(); }
      else if (op === 0x11) break;
      else if (op >= 0x10) { // 0x10–0x1F: bit 3 thêm 0x4000 vào khoảng cách (tham chiếu xa > 32 KB — chỉ gặp ở trang hệ thống lớn); 3 bit thấp = độ dài, 0 → độ dài dài
        cb = op & 7 ? (op & 7) + 2 : longOff() + 9; const hi = (op & 8) << 11;
        [off, ll] = twoOff(); off += 0x3fff + hi; if (ll) op = 0; else [ll, op] = lit();
      }
      else throw new Error('DWG: dữ liệu nén hỏng');
      let s = o - off - 1; for (let k = 0; k < cb && o < dlen; k++) dst[o++] = dst[s++];
      for (let k = 0; k < ll && o < dlen; k++) dst[o++] = src[i++];
    }
    decompress.outLen = o; // số byte thật sự giải ra (để kiểm thử)
    return dst;
  }

  /* ================== Vỏ file ================== */
  const rl = (u, p) => (u[p] | (u[p + 1] << 8) | (u[p + 2] << 16) | (u[p + 3] << 24)) >>> 0;
  /** R13–R2000: bảng định vị phần ở đầu file */
  function container15(u) {
    const n = rl(u, 0x15); const loc = {};
    for (let k = 0; k < n; k++) { const p = 0x19 + k * 9; loc[u[p]] = { at: rl(u, p + 1), size: rl(u, p + 5) }; }
    const sec = (k) => (loc[k] ? u.subarray(loc[k].at, loc[k].at + loc[k].size) : null);
    return { header: sec(0), classes: sec(1), handles: sec(2), objects: u, objBase: 0 };
  }
  /** Các phần chính: giải nén khi được hỏi tới (thường chỉ cần một phần nhỏ, phần đối tượng rất lớn) */
  function lazySecs(C) {
    for (const [k, n] of [['header', 'AcDb:Header'], ['classes', 'AcDb:Classes'], ['handles', 'AcDb:Handles'], ['objects', 'AcDb:AcDbObjects']]) Object.defineProperty(C, k, { enumerable: true, configurable: true, get() { const v = C.read(n); Object.defineProperty(C, k, { value: v, enumerable: true, writable: true }); return v; } });
    return C;
  }
  /** R2004+: đầu file mã hoá → bản đồ trang → bản đồ phần → ghép và giải nén từng phần theo tên */
  function container18(u) {
    const hd = new Uint8Array(0x6c); let seed = 1;
    for (let k = 0; k < 0x6c; k++) { seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0; hd[k] = u[0x80 + k] ^ ((seed >>> 16) & 0xff); }
    if (String.fromCharCode(...hd.subarray(0, 11)) !== 'AcFssFcAJMB') throw new Error('DWG: đầu file 2004+ không hợp lệ');
    const pageMapAddr = rl(hd, 0x54) + rl(hd, 0x58) * 2 ** 32 + 0x100; const secMapId = rl(hd, 0x5c);
    const sysPage = (at) => { const dl = rl(u, at + 4), cl = rl(u, at + 8), ct = rl(u, at + 12); return ct === 2 ? decompress(u, at + 20, cl, dl) : u.subarray(at + 20, at + 20 + dl); };
    // bản đồ trang: (số trang, kích thước) liên tiếp từ 0x100; số âm = khoảng trống
    const pm = sysPage(pageMapAddr); const pages = new Map(); let addr = 0x100;
    for (let p = 0; p + 8 <= pm.length;) {
      const id = rl(pm, p) | 0, sz = rl(pm, p + 4); p += 8;
      if (id < 0) p += 16; else pages.set(id, addr);
      addr += sz;
    }
    const sm = sysPage(pages.get(secMapId)); const nDesc = rl(sm, 0); const secs = {};
    let p = 20;
    for (let d = 0; d < nDesc && p < sm.length; d++) {
      const size = rl(sm, p) + rl(sm, p + 4) * 2 ** 32; const np = rl(sm, p + 8); const maxSize = rl(sm, p + 12); const comp = rl(sm, p + 20); const sid = rl(sm, p + 24); const enc = rl(sm, p + 28);
      let name = ''; for (let k = 0; k < 64 && sm[p + 32 + k]; k++) name += String.fromCharCode(sm[p + 32 + k]);
      p += 96; const list = [];
      for (let k = 0; k < np; k++) { list.push({ id: rl(sm, p), csize: rl(sm, p + 4), off: rl(sm, p + 8) + rl(sm, p + 12) * 2 ** 32 }); p += 16; }
      secs[name] = { size, maxSize, comp, enc, id: sid, pages: list };
    }
    const read = (name) => {
      const s = secs[name]; if (!s || !s.pages.length) return null;
      const total = Math.max(s.size, s.pages.reduce((m, pg) => Math.max(m, pg.off + s.maxSize), 0));
      const out = new Uint8Array(total);
      for (const pg of s.pages) {
        const at = pages.get(pg.id); if (at == null) continue;
        const mask = (0x4164536b ^ at) >>> 0; const H = []; for (let k = 0; k < 8; k++) H.push((rl(u, at + k * 4) ^ mask) >>> 0);
        const csize = H[2], dsize = H[3], off = H[4];
        const data = s.comp === 2 ? decompress(u, at + 32, csize, s.maxSize) : u.subarray(at + 32, at + 32 + csize);
        out.set(data.subarray(0, Math.min(data.length, out.length - off)), off); void dsize;
      }
      return out.subarray(0, s.size);
    };
    return lazySecs({ objBase: 0, secs, read });
  }


  /* ================== Vỏ file R2007 (AC1021): Reed-Solomon xen kẽ + nén riêng ================== */
  /** Tách xen kẽ Reed-Solomon (R2007): khối i byte j = src[i + j·n]; dữ liệu đúng nên không cần sửa lỗi */
  function deRS(src, s0, n, k) { const out = new Uint8Array(n * k); for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) out[i * k + j] = src[s0 + i + j * n]; return out; }
  const r64 = (a, p) => rl(a, p) + rl(a, p + 4) * 2 ** 32;
  /** Giải nén R2007: chữ (literal) sao theo thứ tự byte riêng của AutoCAD 2007 */
  // bảng sao chữ (literal) theo nhóm: [đích, nguồn, số byte, đảo]
  const LIT = (() => {
    const c1 = (d, s) => [[d, s, 1]], c2 = (d, s) => [[d, s, 2, 1]], c3 = (d, s) => [[d, s, 3, 1]], c4 = (d, s) => [[d, s, 4]], c8 = (d, s) => [[d, s, 8]], c16 = (d, s) => [[d, s + 8, 8], [d + 8, s, 8]];
    const T = [];
    T[1] = c1(0, 0); T[2] = c2(0, 0); T[3] = c3(0, 0); T[4] = c4(0, 0);
    T[5] = [...c1(0, 4), ...c4(1, 0)]; T[6] = [...c1(0, 5), ...c4(1, 1), ...c1(5, 0)]; T[7] = [...c2(0, 5), ...c4(2, 1), ...c1(6, 0)];
    T[8] = c8(0, 0); T[9] = [...c1(0, 8), ...c8(1, 0)]; T[10] = [...c1(0, 9), ...c8(1, 1), ...c1(9, 0)]; T[11] = [...c2(0, 9), ...c8(2, 1), ...c1(10, 0)];
    T[12] = [...c4(0, 8), ...c8(4, 0)]; T[13] = [...c1(0, 12), ...c4(1, 8), ...c8(5, 0)]; T[14] = [...c1(0, 13), ...c4(1, 9), ...c8(5, 1), ...c1(13, 0)];
    T[15] = [...c2(0, 13), ...c4(2, 9), ...c8(6, 1), ...c1(14, 0)]; T[16] = c16(0, 0); T[17] = [...c8(0, 9), ...c1(8, 8), ...c8(9, 0)];
    T[18] = [...c1(0, 17), ...c16(1, 1), ...c1(17, 0)]; T[19] = [...c3(0, 16), ...c16(3, 0)]; T[20] = [...c4(0, 16), ...c8(4, 8), ...c8(12, 0)];
    T[21] = [...c1(0, 20), ...c4(1, 16), ...c8(5, 8), ...c8(13, 0)]; T[22] = [...c2(0, 20), ...c4(2, 16), ...c8(6, 8), ...c8(14, 0)];
    T[23] = [...c3(0, 20), ...c4(3, 16), ...c8(7, 8), ...c8(15, 0)]; T[24] = [...c8(0, 16), ...c16(8, 0)]; T[25] = [...c8(0, 17), ...c1(8, 16), ...c16(9, 0)];
    T[26] = [...c1(0, 25), ...c8(1, 17), ...c1(9, 16), ...c16(10, 0)]; T[27] = [...c2(0, 25), ...c8(2, 17), ...c1(10, 16), ...c16(11, 0)];
    T[28] = [...c4(0, 24), ...c8(4, 16), ...c8(12, 8), ...c8(20, 0)]; T[29] = [...c1(0, 28), ...c4(1, 24), ...c8(5, 16), ...c8(13, 8), ...c8(21, 0)];
    T[30] = [...c2(0, 28), ...c4(2, 24), ...c8(6, 16), ...c8(14, 8), ...c8(22, 0)]; T[31] = [...c1(0, 30), ...c4(1, 26), ...c8(5, 18), ...c8(13, 10), ...c8(21, 2), ...c2(29, 0)];
    T[32] = [...c16(0, 16), ...c16(16, 0)];
    for (let n = 1; n <= 32; n++) { const seen = new Set(); for (const [d, , k] of T[n]) for (let q = 0; q < k; q++) { if (seen.has(d + q)) throw 'dup ' + n; seen.add(d + q); } if (seen.size !== n) throw 'size ' + n; }
    return T;
  })();
  function lit(dst, o, src, i, n) {
    while (n > 0) { const m = n >= 32 ? 32 : n; for (const [d, s, k, rev] of LIT[m]) for (let q = 0; q < k; q++) dst[o + d + q] = src[i + s + (rev ? k - 1 - q : q)]; o += m; i += m; n -= m; }
  }
  function decompress21(src, s0, slen, dlen) {
    const dst = new Uint8Array(dlen); let i = s0, o = 0; const end = s0 + slen;
    let op = src[i++], len = 0, off = 0;
    if ((op & 0xf0) === 0x20) { i += 2; len = src[i++] & 7; }
    const litLen = (op) => { let n = op + 8; if (n === 0x17) { let b = src[i++]; n += b; if (b === 0xff) { do { b = src[i++] | (src[i++] << 8); n += b; } while (b === 0xffff); } } return n; };
    const instr = () => {
      switch (op >> 4) {
        case 0: len = (op & 0xf) + 0x13; off = src[i++]; op = src[i++]; len += (op >> 3) & 0x10; off += ((op & 0x78) << 5) + 1; break;
        case 1: len = (op & 0xf) + 3; off = src[i++]; op = src[i++]; off += ((op & 0xf8) << 5) + 1; break;
        case 2: off = src[i++]; off |= (src[i++] << 8) & 0xff00; len = op & 7;
          if (!(op & 8)) { op = src[i++]; len += op & 0xf8; } else { off++; len += src[i++] << 3; op = src[i++]; len += ((op & 0xf8) << 8) + 0x100; } break;
        default: len = op >> 4; off = op & 15; op = src[i++]; off += ((op & 0xf8) << 1) + 1;
      }
    };
    while (i < end) {
      if (!len) len = litLen(op);
      lit(dst, o, src, i, len); o += len; i += len; len = 0;
      if (i >= end) break;
      op = src[i++]; instr();
      for (;;) {
        let s = o - off; for (let k = 0; k < len; k++) dst[o++] = dst[s++];
        len = op & 7; if (len || i >= end) break;
        op = src[i++]; if ((op >> 4) === 0) break; if ((op >> 4) === 15) op &= 15; instr();
      }
    }
    return dst;
  }
  const F21 = ['header_size','file_size','pm_crc_comp','pm_corr','pm_crc_seed','pm2_off','pm2_id','pm_off','pm_id','h2_off','pm_size_comp','pm_size_uncomp','pages_amount','pages_maxid','u1','u2','pm_crc_uncomp','u3','u4','u5','num_sections','sm_crc_uncomp','sm_size_comp','sm2_id','sm_id','sm_size_uncomp','sm_crc_comp','sm_corr','sm_crc_seed','stream_version','crc_seed','crc_seed_enc','random_seed','header_crc'];
  function sysPage(u, at, comp, uncomp, rep) {
    const pes = ((comp + 7) & ~7) * rep; const nb = Math.floor((pes + 238) / 239);
    const rs = deRS(u, at, nb, 239); return comp < uncomp ? decompress21(rs, 0, Math.min(pes, comp), uncomp) : rs.subarray(0, uncomp);
  }
  function container21(u) {
    const hd = deRS(u, 0x80, 3, 239); const cl = rl(hd, 24) | 0;
    const fh = cl > 0 ? decompress21(hd, 32, cl, 0x110) : hd.subarray(32, 32 + 0x110);
    const H = {}; F21.forEach((n, k) => { H[n] = r64(fh, k * 8); });
    const pm = sysPage(u, 0x480 + H.pm_off, H.pm_size_comp, H.pm_size_uncomp, H.pm_corr);
    const pages = new Map(); let addr = 0x480;
    for (let p = 0; p + 16 <= pm.length; p += 16) { const sz = r64(pm, p), id = rl(pm, p + 8) | 0; pages.set(Math.abs(id), { at: addr, size: sz }); addr += sz; }
    const smp = pages.get(H.sm_id); const sm = sysPage(u, smp.at, H.sm_size_comp, H.sm_size_uncomp, H.sm_corr);
    const secs = {};
    for (let p = 0; p + 64 <= sm.length;) {
      const S = { size: r64(sm, p), max: r64(sm, p + 8), enc: r64(sm, p + 16), hash: r64(sm, p + 24), nl: r64(sm, p + 32), encoded: r64(sm, p + 48), np: r64(sm, p + 56) }; p += 64;
      let name = ''; for (let k = 0; k + 1 < S.nl; k += 2) { const c = sm[p + k] | (sm[p + k + 1] << 8); if (c) name += String.fromCharCode(c); } p += S.nl;
      S.pages = []; for (let k = 0; k < S.np; k++) { S.pages.push({ off: r64(sm, p), size: r64(sm, p + 8), id: r64(sm, p + 16), usize: r64(sm, p + 24), csize: r64(sm, p + 32) }); p += 56; }
      secs[name] = S;
    }
    const read = (name) => {
      const S = secs[name]; if (!S || !S.pages.length) return null;
      const out = new Uint8Array(Math.max(S.size, ...S.pages.map((g) => g.off + g.usize)));
      for (const g of S.pages) {
        const pg = pages.get(g.id); const pes = (g.csize + 7) & ~7; const nb = Math.floor((pes + 250) / 251);
        const rs = deRS(u, pg.at, nb, 251);
        out.set(g.csize < g.usize ? decompress21(rs, 0, g.csize, g.usize) : rs.subarray(0, g.usize), g.off);
      }
      return out.subarray(0, S.size);
    };
    return lazySecs({ H, secs, read });
  }

  /* ================== Lớp (đối tượng có số kiểu ≥ 500) ================== */
  /** Đọc cả file bằng bộ đọc Rust (WebAssembly, js/dwgrs.js) → kết quả như parse(); null nếu chưa sẵn sàng hoặc lỗi */
  function parseRS(u, ver, cp, strict, conv) {
    const RS = CAD.DWGRS; let r = null, why = '';
    if (RS) { try { r = RS.read(u, ver, cp, decodeAnsi, conv); } catch (e) { why = String(e && e.message || e); r = null; } }
    if (!r || r.err) { if (strict) throw new Error(r ? r.err : 'Bộ đọc DWG (Rust) ' + (why || (RS ? 'chưa sẵn sàng ' + (RS.failed || '') : 'chưa được nạp'))); return null; }
    r.dwg.engine = 'rs';
    return r;
  }
  /** Đọc file DWG bằng bộ đọc Rust (WebAssembly). opt.engine = 'js': bộ đọc JS cũ (backup/js/dwg-reader-js.js, chỉ nạp khi kiểm thử) */
  function parse(input, prog, opt) {
    const u = input instanceof Uint8Array ? input : new Uint8Array(input);
    const vs = String.fromCharCode(...u.subarray(0, 6)); const ver = VERS[vs];
    if (!ver) throw new Error('Không phải file DWG hoặc đời DWG chưa hỗ trợ (' + vs.replace(/[^\x20-\x7e]/g, '?') + ').');
    const cp = u[0x13] | (u[0x14] << 8);
    const eng = opt && opt.engine;
    if (eng === 'js') { if (!CAD.DWG.parseJS) throw new Error('Bộ đọc DWG bằng JS đã chuyển vào backup/ (chỉ dùng khi kiểm thử).'); return CAD.DWG.parseJS(u, ver, vs, cp, prog); }
    const r = parseRS(u, ver, cp, true, !!(opt && opt.ents)); if (prog) prog(0.35, 'read'); return r;
  }

  const isDwg = (u8) => u8 && u8.length > 0x80 && u8[0] === 0x41 && u8[1] === 0x43 && u8[2] === 0x31 && u8[3] === 0x30 && /^AC10\d\d$/.test(String.fromCharCode(...u8.subarray(0, 6)));

  CAD.DWG = Object.assign(CAD.DWG || {}, { parse, isDwg, Bits, decompress, decompress21, container15, container18, container21, absH, VERS, R13, R14, R2000, R2004, R2007, R2010, R2013, R2018 });
  // phần dùng chung cho bộ đọc JS cũ (backup/js/dwg-reader-js.js)
  CAD.DWG._int = { u16str, Bits, uesc, decodeAnsi, absH, decompress, rl, container15, container18, container21, VERS, R13, R14, R2000, R2004, R2007, R2010, R2013, R2018 };
})(typeof globalThis !== 'undefined' ? globalThis.CAD : self.CAD);
