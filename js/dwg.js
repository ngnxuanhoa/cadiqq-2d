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
    try { return uesc((decs[nm] || (decs[nm] = new TextDecoder(nm))).decode(raw)); } catch (e) { return uesc((decs.l1 || (decs.l1 = new TextDecoder('windows-1252'))).decode(raw)); }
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
    return { header: read('AcDb:Header'), classes: read('AcDb:Classes'), handles: read('AcDb:Handles'), objects: read('AcDb:AcDbObjects'), objBase: 0, secs, read };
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
    return { H, secs, read, header: read('AcDb:Header'), classes: read('AcDb:Classes'), handles: read('AcDb:Handles'), objects: read('AcDb:AcDbObjects') };
  }

  /* ================== Lớp (đối tượng có số kiểu ≥ 500) ================== */
  function readClasses(sec, ver, cp) {
    const out = new Map(); if (!sec) return out;
    const r = new Bits(sec, 16); r.ver = ver; r.cp = cp;
    const size = r.rl(); let endBit = (20 + size) * 8;
    if (ver >= R2004) {
      let hs = false; if (ver >= R2010) { const r2 = new Bits(sec, 20); r2.ver = ver; r2.rl(); r2.rl(); const m = r2.bs(); hs = m >= 499 && m < 5000; }
      let bitsize = 0; if (hs) r.rl(); if (ver >= R2007) bitsize = r.rl();
      const maxNum = r.bs(); r.rc(); r.rc(); r.b();
      if (ver >= R2007) { r.ss = stringStream(sec, bitsize + (hs ? 192 : 160), r); if (r.ss) r.ss.cp = cp; }
      for (let k = 0; k < maxNum - 499 && r.pos < endBit; k++) {
        const num = r.bs(); r.bs(); const app = r.t(); const cpp = r.t(); const dxf = r.t(); r.b(); const item = r.bs(); r.bl(); r.bl(); r.bl(); r.bl(); r.bl();
        out.set(num, { dxf: dxf.toUpperCase(), cpp, app, item });
      }
      return out;
    }
    while (r.pos < endBit - 8) {
      const num = r.bs(); r.bs(); const app = r.t(); const cpp = r.t(); const dxf = r.t(); r.b(); const item = r.bs();
      out.set(num, { dxf: dxf.toUpperCase(), cpp, app, item });
    }
    return out;
  }
  /** Luồng chữ R2007+: cờ ở bit cuối, độ dài (RS, có thể 2 từ) phía trước, dữ liệu trước nữa */
  function stringStream(u8, endBit, main) {
    const r = new Bits(u8); r.ver = main.ver;
    let p = endBit - 1; r.seekBit(p); if (!r.b()) return null;
    p -= 16; r.seekBit(p); let n = r.rs();
    if (n & 0x8000) { p -= 16; r.seekBit(p); n = (n & 0x7fff) | (r.rs() << 15); }
    p -= n; const s = new Bits(u8); s.ver = main.ver; s.seekBit(p); return s;
  }

  /* ================== Bản đồ handle → vị trí ================== */
  function readHandles(sec) {
    const map = new Map(); if (!sec) return map;
    let p = 0;
    while (p + 2 <= sec.length) {
      const size = (sec[p] << 8) | sec[p + 1]; if (size <= 2) break;
      const r = new Bits(sec, p + 2); const end = (p + size) * 8; let h = 0, off = 0;
      while (r.pos < end) { h += r.umc(); off += r.mc(); map.set(h, off); }
      p += size + 2;
    }
    return map;
  }

  /* ================== Đối tượng ================== */
  const R2D = 180 / Math.PI;
  const LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  const lwOf = (i) => (i < LW.length ? LW[i] : i === 29 ? -1 : i === 30 ? -2 : -3);
  /* Kiểu cố định (bảng của tài liệu ODS) */
  const FIXED = { 1: 'TEXT', 2: 'ATTRIB', 3: 'ATTDEF', 4: 'BLOCK', 5: 'ENDBLK', 6: 'SEQEND', 7: 'INSERT', 8: 'MINSERT', 10: 'VERTEX_2D', 11: 'VERTEX_3D', 12: 'VERTEX_MESH', 13: 'VERTEX_PFACE', 14: 'VERTEX_PFACE_FACE',
    15: 'POLYLINE_2D', 16: 'POLYLINE_3D', 17: 'ARC', 18: 'CIRCLE', 19: 'LINE', 20: 'DIMENSION_ORDINATE', 21: 'DIMENSION_LINEAR', 22: 'DIMENSION_ALIGNED', 23: 'DIMENSION_ANG3PT', 24: 'DIMENSION_ANG2LN',
    25: 'DIMENSION_RADIUS', 26: 'DIMENSION_DIAMETER', 27: 'POINT', 28: '3DFACE', 29: 'POLYLINE_PFACE', 30: 'POLYLINE_MESH', 31: 'SOLID', 32: 'TRACE', 33: 'SHAPE', 34: 'VIEWPORT', 35: 'ELLIPSE', 36: 'SPLINE',
    37: 'REGION', 38: '3DSOLID', 39: 'BODY', 40: 'RAY', 41: 'XLINE', 42: 'DICTIONARY', 43: 'OLEFRAME', 44: 'MTEXT', 45: 'LEADER', 46: 'TOLERANCE', 47: 'MLINE', 48: 'BLOCK_CONTROL', 49: 'BLOCK_HEADER',
    50: 'LAYER_CONTROL', 51: 'LAYER', 52: 'STYLE_CONTROL', 53: 'STYLE', 56: 'LTYPE_CONTROL', 57: 'LTYPE', 60: 'VIEW_CONTROL', 61: 'VIEW', 62: 'UCS_CONTROL', 63: 'UCS', 64: 'VPORT_CONTROL', 65: 'VPORT',
    66: 'APPID_CONTROL', 67: 'APPID', 68: 'DIMSTYLE_CONTROL', 69: 'DIMSTYLE', 70: 'VX_CONTROL', 71: 'VX', 72: 'GROUP', 73: 'MLINESTYLE', 74: 'OLE2FRAME', 76: 'LONG_TRANSACTION', 77: 'LWPOLYLINE', 78: 'HATCH',
    79: 'XRECORD', 80: 'PLACEHOLDER', 82: 'LAYOUT' };
  const ENTS = new Set(['TEXT', 'ATTRIB', 'ATTDEF', 'BLOCK', 'ENDBLK', 'SEQEND', 'INSERT', 'MINSERT', 'VERTEX_2D', 'VERTEX_3D', 'VERTEX_MESH', 'VERTEX_PFACE', 'VERTEX_PFACE_FACE', 'POLYLINE_2D', 'POLYLINE_3D',
    'ARC', 'CIRCLE', 'LINE', 'DIMENSION_ORDINATE', 'DIMENSION_LINEAR', 'DIMENSION_ALIGNED', 'DIMENSION_ANG3PT', 'DIMENSION_ANG2LN', 'DIMENSION_RADIUS', 'DIMENSION_DIAMETER', 'POINT', '3DFACE', 'POLYLINE_PFACE',
    'POLYLINE_MESH', 'SOLID', 'TRACE', 'SHAPE', 'VIEWPORT', 'ELLIPSE', 'SPLINE', 'REGION', '3DSOLID', 'BODY', 'RAY', 'XLINE', 'OLEFRAME', 'MTEXT', 'LEADER', 'TOLERANCE', 'MLINE', 'OLE2FRAME', 'LWPOLYLINE', 'HATCH',
    'IMAGE', 'WIPEOUT', 'MULTILEADER', 'ARC_DIMENSION', 'ACAD_TABLE', 'ACAD_PROXY_ENTITY', 'LARGE_RADIAL_DIMENSION', 'SECTIONOBJECT', 'HELIX', 'LIGHT', 'MESH', 'SURFACE', 'PLANESURFACE', 'UNDERLAY', 'PDFUNDERLAY', 'DWFUNDERLAY', 'DGNUNDERLAY', 'GEOPOSITIONMARKER', 'POINTCLOUD', 'POINTCLOUDEX']);
  const DIMT = { DIMENSION_LINEAR: 0, DIMENSION_ALIGNED: 1, DIMENSION_ANG2LN: 2, DIMENSION_DIAMETER: 3, DIMENSION_RADIUS: 4, DIMENSION_ANG3PT: 5, DIMENSION_ORDINATE: 6 };

  /** Đọc EED: [{ app, data }] */
  function readEED(r) {
    const out = []; for (let k = 0; k < 4096; k++) { const n = r.bs(); if (n <= 0) break; const app = r.h().v; out.push({ app, data: r.bytes(n) }); }
    return out;
  }
  /** Giải mã dữ liệu EED thành cặp mã DXF (1000…1071) */
  function eedPairs(data, ver, cp) {
    const r = new Bits(data); r.ver = ver; const out = [];
    try {
      while (r.byte < data.length) {
        const c = r.rc();
        if (c === 0) { if (ver >= R2007) { const n = r.rs(); let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(r.rs()); out.push([1000, s]); } else { const n = r.rc(); r.rs(); out.push([1000, decodeAnsi(r.bytes(n), cp)]); } }
        else if (c === 2) out.push([1002, r.rc() ? '}' : '{']);
        else if (c === 3 || c === 5) { const b = r.bytes(8); let h = ''; for (const x of b) h += x.toString(16).padStart(2, '0'); out.push([1000 + c, h.replace(/^0+(?=.)/, '').toUpperCase()]); }
        else if (c === 4) { const n = r.rc(); r.bytes(n); }
        else if (c >= 10 && c <= 13) { const p = r.rd3(); out.push([1000 + c, p.x], [1020 + c, p.y], [1030 + c, p.z]); }
        else if (c >= 40 && c <= 42) out.push([1000 + c, r.rd()]);
        else if (c === 70) out.push([1070, r.rsS()]);
        else if (c === 71) out.push([1071, r.rlS()]);
        else if (c === 1) { if (ver >= R2007) { const n = r.rs(); r.bytes(n * 2); } else { const n = r.rc(); r.rs(); r.bytes(n); } }
        else break;
      }
    } catch (e) { /* EED hỏng: bỏ phần còn lại */ }
    return out;
  }

  /** Đọc một đối tượng tại vị trí off của vùng dữ liệu */
  function readObject(D, off) {
    const { u, ver, cp } = D;
    const r = new Bits(u, off); r.ver = ver; r.cp = cp;
    const size = r.ms(); let addr = r.pos;
    let bitsize = 0; if (ver >= R2010) { const hs = r.umc(); addr = r.pos; bitsize = size * 8 - hs; } // R2010+: vị trí tính từ sau UMC
    const tnum = r.ot();
    let type = FIXED[tnum]; if (tnum >= 500) { const c = D.classes.get(tnum); type = c ? c.dxf : 'CLASS' + tnum; }
    if (type === 'ACDBPLACEHOLDER') type = 'PLACEHOLDER';
    if (!type) return null;
    if (ver >= R2000 && ver < R2010) bitsize = r.rl();
    const handle = r.h().v;
    const eed = readEED(r);
    const o = { type, handle, eed, ent: ENTS.has(type) };
    if (o.ent) {
      if (r.b()) { const n = ver >= R2010 ? r.bll() : r.rl(); r.pos += n * 8; }
      if (ver <= R14) bitsize = r.rl();
      o.mode = r.bb(); o.nreact = r.bl();
      if (ver <= R14) o.bylt = r.b();
      if (ver >= R2004) o.noXdic = r.b();
      if (ver >= R2013) r.b();
      if (ver <= R2000) o.nolinks = r.b();
      o.color = r.enc();
      o.lts = r.bd();
      if (ver >= R2000) { o.ltf = r.bb(); o.psf = r.bb(); }
      if (ver >= R2007) { o.matf = r.bb(); r.rc(); }
      if (ver >= R2010) { o.vs = [r.b(), r.b(), r.b()]; }
      o.invis = r.bs();
      if (ver >= R2000) o.lw = r.rc();
    } else {
      if (ver <= R14) bitsize = r.rl();
      o.nreact = r.bl();
      if (ver >= R2004) o.noXdic = r.b();
      if (ver >= R2013) r.b();
    }
    const hpos = addr + bitsize; r.lim = hpos;
    if (ver >= R2007) { r.ss = stringStream(u, hpos, r); if (r.ss) r.ss.cp = cp; }
    const hr = new Bits(u); hr.ver = ver; hr.seekBit(hpos);
    const H = () => absH(hr.h(), handle);
    const dec = DEC[type];
    let spec = null;
    try { if (dec) spec = dec(r, o, ver); } catch (e) { o.err = String(e.message || e); }
    // luồng handle chung
    try {
      if (o.ent) {
        if (o.mode === 0) o.owner = H();
        for (let k = 0; k < o.nreact && k < 1e4; k++) H();
        if (!o.noXdic) H();
        if (ver <= R14) { o.layerH = H(); if (!o.bylt) o.ltH = H(); }
        if (ver <= R2000 && !o.nolinks) { H(); H(); }
        if (ver >= R2004 && (o.color.fl & 0x40)) o.colorH = H();
        if (ver >= R2000) { o.layerH = H(); if (o.ltf === 3) o.ltH = H(); }
        if (ver >= R2007 && o.matf === 3) H();
        if (ver >= R2000 && o.psf === 3) H();
        if (ver >= R2010) for (const f of o.vs) if (f) H();
      } else {
        o.owner = H();
        for (let k = 0; k < o.nreact && k < 1e4; k++) H();
        if (!o.noXdic) H();
      }
      if (spec && spec.h) spec.h(H, hr);
    } catch (e) { o.herr = String(e.message || e); }
    return o;
  }

  /* Bộ giải mã từng kiểu: đọc phần dữ liệu, trả về { h(H) } để đọc handle riêng */
  const pt3 = (g, c, p) => { g.push([c, p.x], [c + 10, p.y]); };
  function textCommon(r, o, ver) {
    if (ver <= R14) {
      const elev = r.bd(); const ip = r.rd2(); const ap = r.rd2(); const ex = r.bd3(); r.bd(); r.bd(); o.rot = r.bd(); o.ht = r.bd(); o.wf = r.bd(); o.text = r.t(); r.bs(); o.ha = r.bs(); o.va = r.bs();
      o.ip = ip; o.ap = ap; o.ex = ex; void elev; return;
    }
    const df = r.rc(); if (!(df & 1)) r.rd();
    o.ip = r.rd2(); o.ap = (df & 2) ? null : { x: r.dd(o.ip.x), y: r.dd(o.ip.y) };
    o.ex = r.be(); r.bt();
    if (!(df & 4)) r.rd(); o.rot = (df & 8) ? 0 : r.rd(); o.ht = r.rd(); o.wf = (df & 0x10) ? 1 : r.rd();
    o.text = r.t(); if (!(df & 0x20)) r.bs(); o.ha = (df & 0x40) ? 0 : r.bs(); o.va = (df & 0x80) ? 0 : r.bs();
  }
  function attCommon(r, o, ver) {
    textCommon(r, o, ver);
    if (ver >= R2010) r.rc();
    if (ver >= R2018) { const t = r.rc(); if (t > 1) o.multi = true; }
    o.tag = r.t(); r.bs(); o.aflags = r.rc(); if (ver >= R2007) r.b();
  }
  const styleH = (o) => ({ h(H) { o.styleH = H(); } });
  const ownedH = (o, ver) => ({ h(H) { if (ver >= R2004) { o.owned = []; for (let k = 0; k < o.nOwned; k++) o.owned.push(H()); } else { o.first = H(); o.last = H(); } o.seqend = H(); } });
  const DEC = {
    TEXT: (r, o, v) => { textCommon(r, o, v); return styleH(o); },
    ATTRIB: (r, o, v) => { attCommon(r, o, v); return styleH(o); },
    ATTDEF: (r, o, v) => { attCommon(r, o, v); if (v >= R2010) r.rc(); o.prompt = r.t(); return styleH(o); },
    BLOCK: (r, o) => { o.name = r.t(); },
    INSERT: (r, o, v) => insertData(r, o, v, false),
    MINSERT: (r, o, v) => insertData(r, o, v, true),
    VERTEX_2D: (r, o) => { o.flags = r.rc(); o.p = r.bd3(); const sw = r.bd(); if (sw >= 0) r.bd(); o.bulge = r.bd(); },
    VERTEX_3D: (r, o) => { o.flags = r.rc(); o.p = r.bd3(); },
    VERTEX_MESH: (r, o) => { o.flags = r.rc(); o.p = r.bd3(); },
    VERTEX_PFACE: (r, o) => { o.flags = r.rc(); o.p = r.bd3(); },
    POLYLINE_2D: (r, o, v) => { o.flags = r.bs(); r.bs(); r.bd(); r.bd(); r.bt(); o.elev = r.bd(); o.ex = r.be(); if (v >= R2004) o.nOwned = r.bl(); return ownedH(o, v); },
    POLYLINE_3D: (r, o, v) => { r.rc(); o.flags = (r.rc() & 1) | 8; if (v >= R2004) o.nOwned = r.bl(); return ownedH(o, v); },
    POLYLINE_PFACE: (r, o, v) => { r.bs(); r.bs(); o.flags = 64; if (v >= R2004) o.nOwned = r.bl(); return ownedH(o, v); },
    POLYLINE_MESH: (r, o, v) => { r.bs(); r.bs(); r.bs(); r.bs(); r.bs(); r.bs(); o.flags = 16; if (v >= R2004) o.nOwned = r.bl(); return ownedH(o, v); },
    ARC: (r, o) => { o.c = r.bd3(); o.r = r.bd(); r.bt(); o.ex = r.be(); o.a1 = r.bd(); o.a2 = r.bd(); },
    CIRCLE: (r, o) => { o.c = r.bd3(); o.r = r.bd(); r.bt(); o.ex = r.be(); },
    LINE: (r, o, v) => {
      if (v <= R14) { o.p1 = r.bd3(); o.p2 = r.bd3(); } else {
        const zz = r.b(); const x1 = r.rd(), x2 = r.dd(x1), y1 = r.rd(), y2 = r.dd(y1); let z1 = 0, z2 = 0; if (!zz) { z1 = r.rd(); z2 = r.dd(z1); }
        o.p1 = { x: x1, y: y1, z: z1 }; o.p2 = { x: x2, y: y2, z: z2 };
      }
      r.bt(); o.ex = r.be();
    },
    POINT: (r, o) => { o.p = { x: r.bd(), y: r.bd(), z: r.bd() }; r.bt(); o.ex = r.be(); },
    '3DFACE': (r, o, v) => {
      if (v <= R14) { o.pts = [r.bd3(), r.bd3(), r.bd3(), r.bd3()]; r.bs(); return; }
      const nf = r.b(), zz = r.b(); const a = { x: r.rd(), y: r.rd(), z: zz ? 0 : r.rd() };
      const nx = (p) => ({ x: r.dd(p.x), y: r.dd(p.y), z: r.dd(p.z) }); const b = nx(a), c = nx(b), d = nx(c); o.pts = [a, b, c, d]; if (!nf) r.bs();
    },
    SOLID: (r, o) => { r.bt(); o.elev = r.bd(); o.pts = [r.rd2(), r.rd2(), r.rd2(), r.rd2()]; o.ex = r.be(); },
    TRACE: (r, o) => { r.bt(); o.elev = r.bd(); o.pts = [r.rd2(), r.rd2(), r.rd2(), r.rd2()]; o.ex = r.be(); },
    ELLIPSE: (r, o) => { o.c = r.bd3(); o.maj = r.bd3(); o.ex = r.bd3(); o.ratio = r.bd(); o.t1 = r.bd(); o.t2 = r.bd(); },
    SPLINE: (r, o, v) => {
      let sc = r.bl(); if (v >= R2013) { const fl = r.bl(); o.kp = r.bl(); if (fl & 1) sc = 2; else sc = 1; if (o.kp === 15) sc = 1; }
      o.deg = r.bl();
      const ctrlBlock = () => {
        o.rational = r.b(); o.closed = r.b(); o.periodic = r.b(); r.bd(); r.bd(); const nk = r.bl(), nc = r.bl(); const w = r.b();
        if (nk < 0 || nc < 0 || nk > 1e6 || nc > 1e6) throw new Error('SPLINE: số nút sai');
        r.need(nk, 2, 'SPLINE'); r.need(nc, 6, 'SPLINE');
        o.knots = []; for (let k = 0; k < nk; k++) o.knots.push(r.bd());
        o.ctrl = []; o.w = []; for (let k = 0; k < nc; k++) { o.ctrl.push(r.bd3()); o.w.push(w ? r.bd() : 1); }
      };
      if (sc === 2) { // spline đi qua điểm: chỉ lưu điểm + tiếp tuyến biên → dựng lại như AutoCAD
        r.bd(); o.t0 = r.bd3(); o.t1 = r.bd3(); const n = r.need(r.bl(), 6, 'SPLINE'); o.fit = []; for (let k = 0; k < n && k < 1e6; k++) o.fit.push(r.bd3());
        const CV = CAD.Curves; const s2 = CV && o.deg === 3 ? CV.fitTangents(o.fit, o.t0, o.t1, o.kp | 0) : null;
        if (s2) { o.knots = s2.knots; o.ctrl = s2.ctrl; o.w = s2.ctrl.map(() => 1); }
      } else {
        ctrlBlock();
      }
    },
    MTEXT: (r, o, v) => {
      o.ip = r.bd3(); o.ex = r.bd3(); o.xdir = r.bd3(); o.width = r.bd(); if (v >= R2007) r.bd(); o.ht = r.bd(); o.attach = r.bs(); r.bs(); r.bd(); r.bd(); o.text = r.t();
      return styleH(o);
    },
    LEADER: (r, o) => { r.b(); r.bs(); r.bs(); const n = r.bl(); o.pts = []; for (let k = 0; k < n && k < 1e5; k++) o.pts.push(r.bd3()); },
    // đường đôi: tỉ lệ, căn, gốc, pháp tuyến, cờ (1 có đỉnh, 2 kín), số đường, số đỉnh; mỗi đỉnh: điểm, hướng đoạn, hướng vát, tham số từng đường
    MLINE: (r, o) => {
      o.sc = r.bd(); o.just = r.rc(); o.base = r.bd3(); o.ex = r.bd3(); o.oc = r.bs(); const nl = r.rc(); const nv = r.need(r.bs(), 9 * 2, 'MLINE');
      o.nl = nl; o.mv = [];
      for (let k = 0; k < nv; k++) {
        const V = { p: r.bd3(), d: r.bd3(), m: r.bd3(), els: [] };
        for (let q = 0; q < nl; q++) { const n = r.need(r.bs(), 2, 'MLINE'); const a = []; for (let t = 0; t < n; t++) a.push(r.bd()); const m = r.need(r.bs(), 2, 'MLINE'); for (let t = 0; t < m; t++) r.bd(); V.els.push(a); }
        o.mv.push(V);
      }
      return { h(H) { o.styleH = H(); } };
    },
    MLINESTYLE: (r, o, v) => {
      o.name = r.t(); r.t(); o.flags = r.bs(); o.fill = r.cmc(); r.bd(); r.bd(); const n = r.rc(); o.els = [];
      for (let k = 0; k < n; k++) { const e = { off: r.bd(), color: r.cmc() }; if (v < R2018) e.lti = r.bs(); o.els.push(e); }
      return { h(H) { if (v >= R2018) for (const e of o.els) e.ltH = H(); } };
    },
    // vùng che: như IMAGE (khung ảnh 1×1 + đường cắt)
    WIPEOUT: (r, o, v) => {
      r.bl(); o.ip = r.bd3(); o.u = r.bd3(); o.v = r.bd3(); o.size = r.rd2(); o.disp = r.bs(); r.b(); r.rc(); r.rc(); r.rc(); if (v >= R2010) r.b();
      o.ctype = r.bs(); o.clip = [];
      if (o.ctype === 1) o.clip.push(r.rd2(), r.rd2()); else { const n = r.need(r.bl(), 128, 'WIPEOUT'); for (let k = 0; k < n; k++) o.clip.push(r.rd2()); }
      return { h(H) { H(); H(); } };
    },
    WIPEOUTVARIABLES: (r, o) => { o.frame = r.bs(); },
    // vùng (REGION): DWG trước 2013 chứa hình ACIS ngay trong đối tượng (2013+: trong kho AcDs, xem acis.js).
    // Bản 1: các khối [BL độ dài][byte SAT mã hoá c → 159 − c (c > 32)] tới khối 0; bản 2: SAB liền tới "End-of-ACIS/ASM-data"
    REGION: (r, o, v) => {
      if (r.b() || v >= R2013) return; r.b(); const ver = r.bs();
      if (ver === 1) {
        const parts = []; let tot = 0;
        for (let k = 0; k < 100000; k++) { const n = r.bl(); if (!n) break; r.need(n, 8, 'REGION'); const b = r.bytes(n); for (let q = 0; q < n; q++) if (b[q] > 32) b[q] = 159 - b[q]; parts.push(b); tot += n; }
        const d = new Uint8Array(tot); let o2 = 0; for (const b of parts) { d.set(b, o2); o2 += b.length; } o.data = d;
      } else if (ver === 2) {
        const out = []; const tail = [0x0d, 0x04, 0x64, 0x61, 0x74, 0x61]; // 0x0D "data" sau "End-of-ACIS/ASM"
        for (let k = 0; k < (1 << 26); k++) {
          if (r.lim != null && r.pos + 8 > r.lim) throw new Error('REGION: thiếu dấu kết thúc ACIS');
          out.push(r.rc()); const L = out.length;
          if (L > 30 && tail.every((x, q) => out[L - 6 + q] === x) && (out[L - 7] === 0x4d || out[L - 7] === 0x53)) break;
        }
        o.data = Uint8Array.from(out);
      }
    },
    OLE2FRAME: (r, o, v) => { r.bs(); if (v >= R2000) r.bs(); const n = r.need(r.bl(), 8, 'OLE2FRAME'); o.data = r.bytes(n); }, // dữ liệu: khung + tệp ghép OLE (CAD.OLE)
    TOLERANCE: (r, o, v) => { if (v <= R14) { r.bs(); r.bd(); r.bd(); } o.ip = r.bd3(); o.xdir = r.bd3(); o.ex = r.bd3(); o.text = r.t(); },
    VIEWPORT: (r, o, v) => {
      o.c = r.bd3(); o.w = r.bd(); o.ht = r.bd();
      if (v < R2000) return;
      o.tgt = r.bd3(); r.bd3(); o.twist = r.bd(); o.vh = r.bd(); r.bd(); r.bd(); r.bd(); r.bd(); o.vc = r.rd2(); r.rd2(); r.rd2(); r.rd2(); r.bs();
      if (v >= R2007) r.bs();
      o.nfrz = r.bl(); o.status = r.bl();
      return { h(H) { o.frz = []; for (let k = 0; k < o.nfrz && k < 1e4; k++) o.frz.push(H()); o.clip = H(); } };
    },
    LWPOLYLINE: (r, o, v) => {
      const fl = r.bs(); o.closed = !!(fl & 512); if (fl & 256) o.plgen = true; /* 256: PLINEGEN */ if (fl & 4) o.cw = r.bd(); if (fl & 8) o.elev = r.bd(); if (fl & 2) r.bd(); o.ex = (fl & 1) ? r.bd3() : { x: 0, y: 0, z: 1 };
      const np = r.bl(); const nb = (fl & 16) ? r.bl() : 0; const ni = (v >= R2010 && (fl & 1024)) ? r.bl() : 0; const nw = (fl & 32) ? r.bl() : 0;
      r.need(np, 4, 'LWPOLYLINE'); r.need(nb, 2, 'LWPOLYLINE'); r.need(ni, 2, 'LWPOLYLINE'); r.need(nw, 4, 'LWPOLYLINE');
      o.pts = []; let last = null;
      for (let k = 0; k < np && k < 1e7; k++) { const p = v <= R14 || !last ? r.rd2() : { x: r.dd(last.x), y: r.dd(last.y) }; o.pts.push(p); last = p; }
      o.bulge = []; for (let k = 0; k < nb; k++) o.bulge.push(r.bd());
      for (let k = 0; k < ni; k++) r.bl();
      for (let k = 0; k < nw; k++) { r.bd(); r.bd(); }
    },
    HATCH: (r, o, v) => hatchData(r, o, v),
    BLOCK_HEADER: (r, o, v) => {
      tableCommon(r, o); o.anon = r.b(); o.hasAtt = r.b(); o.xref = r.b(); o.overlaid = r.b(); if (v >= R2000) r.b();
      if (v >= R2004) o.nOwned = r.bl();
      o.base = r.bd3(); r.t();
      o.nIns = 0; if (v >= R2000) { for (let k = 0; k < 1e6; k++) { if (!r.rc()) break; o.nIns++; } r.t(); const np = r.bl(); r.pos += np * 8; }
      return { h(H) {
        H(); // tham chiếu xref (bảng)
        o.blockEnt = H();
        if (v >= R2004) { o.owned = []; for (let k = 0; k < o.nOwned && k < 1e7; k++) o.owned.push(H()); }
        else if (!o.xref && !o.overlaid) { o.first = H(); o.last = H(); }
        o.endblk = H();
        if (v >= R2000) { for (let k = 0; k < o.nIns; k++) H(); o.layout = H(); }
      } };
    },
    DBCOLOR: (r, o) => { o.cmc = r.cmc(); },
    LAYER: (r, o, v) => {
      tableCommon(r, o);
      if (v <= R14) { o.frozen = !!r.b(); o.on = !r.b(); r.b(); o.locked = !!r.b(); o.lw = -3; o.plot = true; }
      else { const f = r.bs(); o.frozen = !!(f & 1); o.on = !(f & 2); o.locked = !!(f & 8); o.plot = !!(f & 16); o.lw = lwOf((f >> 5) & 31); }
      o.color = r.cmc();
      return { h(H) { H(); if (v >= R2000) H(); if (v >= R2007) H(); o.ltH = H(); } };
    },
    LTYPE: (r, o) => {
      tableCommon(r, o); o.desc = r.t(); r.bd(); r.rc(); const n = r.rc(); o.dash = [];
      for (let k = 0; k < n; k++) { o.dash.push(r.bd()); r.bs(); r.rd(); r.rd(); r.bd(); r.bd(); r.bs(); }
    },
    APPID: (r, o) => { tableCommon(r, o); },
    BLOCK_CONTROL: (r, o) => { const n = r.bl(); return { h(H) { o.items = []; for (let k = 0; k < n && k < 1e6; k++) o.items.push(H()); o.ms = H(); o.ps = H(); } }; },
    STYLE: (r, o) => { tableCommon(r, o); r.b(); r.b(); o.ht = r.bd(); o.wf = r.bd(); o.obl = r.bd(); r.rc(); r.bd(); o.src = r.t(); o.desc = r.t(); }, // kiểu chữ (như Rust)
    DIMSTYLE: (r, o) => { tableCommon(r, o); },
    LAYOUT: (r, o, v) => {
      // thiết lập in (thứ tự như CAD.Layout.sheetFromPlot): cờ, lề, gốc in, đơn vị, loại in, cửa sổ, tỉ lệ; rồi giới hạn, phạm vi của layout
      const ps = o.ps = new Array(23).fill(0);
      r.t(); r.t(); ps[0] = r.bs(); for (let k = 1; k <= 4; k++) ps[k] = r.bd(); o.pw = r.bd(); o.ph = r.bd(); r.t();
      { const q = r.bd2(); ps[5] = q.x; ps[6] = q.y; } ps[7] = r.bs(); o.prot = r.bs(); ps[8] = r.bs();
      { const a = r.bd2(), b = r.bd2(); ps[9] = a.x; ps[10] = a.y; ps[11] = b.x; ps[12] = b.y; }
      if (v <= R2000) r.t(); ps[13] = r.bd(); ps[14] = r.bd(); r.t(); r.bs(); r.bd(); r.bd2(); if (v >= R2004) { r.bs(); r.bs(); r.bs(); }
      o.name = r.t(); o.tab = r.bs();
      try { // giới hạn, phạm vi (chỉ cần khi in theo giới hạn / phạm vi): đọc lỗi thì bỏ qua, không mất layout
        r.bs(); r.bd3(); { const a = r.rd2(), b = r.rd2(); ps[15] = a.x; ps[16] = a.y; ps[17] = b.x; ps[18] = b.y; }
        r.bd3(); r.bd3(); r.bd3(); r.bd(); r.bs(); { const a = r.bd3(), b = r.bd3(); ps[19] = a.x; ps[20] = a.y; ps[21] = b.x; ps[22] = b.y; }
      } catch (e) { for (let k = 15; k < 23; k++) ps[k] = 0; }
      for (let k = 0; k < 23; k++) if (!isFinite(ps[k])) ps[k] = 0;
      return { h(H) { o.hs = []; for (let k = 0; k < 4; k++) o.hs.push(H()); } };
    },
    DICTIONARY: (r, o, v) => {
      const n = r.bl(); if (v === R14) r.rc(); if (v >= R2000) { r.bs(); r.rc(); } o.names = []; for (let k = 0; k < n && k < 1e6; k++) o.names.push(r.t());
      return { h(H) { o.items = o.names.map(() => H()); } };
    },
  };
  for (const k of Object.keys(DIMT)) DEC[k] = (r, o, v) => dimData(r, o, v, k);
  function tableCommon(r, o) { o.name = r.t(); if (r.ver >= R2007) { r.b(); r.b(); } else { r.b(); r.bs(); r.b(); } }
  function insertData(r, o, v, multi) {
    o.ip = r.bd3();
    if (v <= R14) o.sc = r.bd3(); else {
      const f = r.bb();
      if (f === 3) o.sc = { x: 1, y: 1, z: 1 }; else if (f === 1) o.sc = { x: 1, y: r.dd(1), z: r.dd(1) };
      else if (f === 2) { const x = r.rd(); o.sc = { x, y: x, z: x }; } else { const x = r.rd(); o.sc = { x, y: r.dd(x), z: r.dd(x) }; }
    }
    o.rot = r.bd(); o.ex = r.bd3(); o.hasAtt = r.b(); if (v >= R2004 && o.hasAtt) o.nOwned = r.bl();
    if (multi) { o.cols = r.bs(); o.rows = r.bs(); o.cs = r.bd(); o.rs = r.bd(); }
    return { h(H) {
      o.blockH = H();
      if (o.hasAtt) { if (v >= R2004) { o.owned = []; for (let k = 0; k < o.nOwned && k < 1e6; k++) o.owned.push(H()); } else { o.first = H(); o.last = H(); } o.seqend = H(); }
    } };
  }
  function dimData(r, o, v, k) {
    if (v >= R2010) r.rc();
    o.ex = r.bd3(); o.tm = r.rd2(); r.bd(); r.rc(); o.text = r.t(); o.trot = r.bd(); r.bd(); r.bd3(); r.bd();
    if (v >= R2000) { r.bs(); r.bs(); r.bd(); o.meas = r.bd(); }
    if (v >= R2007) { r.b(); r.b(); r.b(); }
    o.p12 = r.rd2();
    o.dt = DIMT[k];
    switch (k) {
      case 'DIMENSION_ORDINATE': o.p10 = r.bd3(); o.p13 = r.bd3(); o.p14 = r.bd3(); o.oflag = r.rc(); break;
      case 'DIMENSION_LINEAR': o.p13 = r.bd3(); o.p14 = r.bd3(); o.p10 = r.bd3(); o.obl = r.bd(); o.rot = r.bd(); break;
      case 'DIMENSION_ALIGNED': o.p13 = r.bd3(); o.p14 = r.bd3(); o.p10 = r.bd3(); o.obl = r.bd(); break;
      case 'DIMENSION_ANG3PT': o.p10 = r.bd3(); o.p13 = r.bd3(); o.p14 = r.bd3(); o.p15 = r.bd3(); break;
      case 'DIMENSION_ANG2LN': o.p16 = r.rd2(); o.p13 = r.bd3(); o.p14 = r.bd3(); o.p15 = r.bd3(); o.p10 = r.bd3(); break;
      case 'DIMENSION_RADIUS': o.p10 = r.bd3(); o.p15 = r.bd3(); o.ll = r.bd(); break;
      case 'DIMENSION_DIAMETER': o.p15 = r.bd3(); o.p10 = r.bd3(); o.ll = r.bd(); break;
    }
    return { h(H) { o.dimstyleH = H(); o.blockH = H(); } };
  }
  function hatchData(r, o, v) {
    if (v >= R2004) {
      o.grad = r.bl(); r.bl(); o.gang = r.bd(); o.gshift = r.bd(); o.gone = r.bl(); o.gtint = r.bd(); const nc = r.bl(); o.gcols = [];
      for (let k = 0; k < nc && k < 64; k++) { r.bd(); const c = r.cmc(); o.gcols.push(c); }
      o.gname = r.t();
    }
    r.bd(); o.ex = r.bd3(); o.pat = r.t(); o.solid = r.b(); o.assoc = r.b();
    const np = r.need(r.bl(), 4, 'HATCH'); o.paths = []; let derived = false;
    for (let p = 0; p < np && p < 1e5; p++) {
      const fl = r.bl(); const P = { fl }; if (fl & 4) derived = true;
      if (!(fl & 2)) {
        const ne = r.need(r.bl(), 8, 'HATCH'); P.edges = [];
        for (let e = 0; e < ne && e < 1e6; e++) {
          const t = r.rc(); const E = { t };
          if (t === 1) { E.a = r.rd2(); E.b = r.rd2(); }
          else if (t === 2) { E.c = r.rd2(); E.r = r.bd(); E.s = r.bd(); E.e = r.bd(); E.ccw = r.b(); }
          else if (t === 3) { E.c = r.rd2(); E.m = r.rd2(); E.ratio = r.bd(); E.s = r.bd(); E.e = r.bd(); E.ccw = r.b(); }
          else if (t === 4) {
            E.deg = r.bl(); E.rat = r.b(); E.per = r.b(); const nk = r.need(r.bl(), 2, 'HATCH'), nc = r.need(r.bl(), 128, 'HATCH'); E.knots = []; for (let q = 0; q < nk; q++) E.knots.push(r.bd());
            E.ctrl = []; for (let q = 0; q < nc; q++) { const p2 = r.rd2(); if (E.rat) p2.w = r.bd(); E.ctrl.push(p2); }
            if (v >= R2010) { const nf = r.need(r.bl(), 128, 'HATCH'); E.fit = []; if (nf > 0) { for (let q = 0; q < nf; q++) E.fit.push(r.rd2()); r.rd2(); r.rd2(); } }
          } else throw new Error('HATCH: cạnh lạ ' + t);
          P.edges.push(E);
        }
      } else {
        const hb = r.b(); P.closed = r.b(); const nv = r.need(r.bl(), 128, 'HATCH'); P.pts = [];
        for (let q = 0; q < nv && q < 1e7; q++) { const p2 = r.rd2(); p2.b = hb ? r.bd() : 0; P.pts.push(p2); }
      }
      P.nsrc = r.bl(); o.paths.push(P);
    }
    o.style = r.bs(); o.ptype = r.bs();
    if (!o.solid) {
      o.ang = r.bd(); o.scale = r.bd(); o.dbl = r.b(); const nl = r.need(r.bs(), 10, 'HATCH'); o.lines = [];
      for (let k = 0; k < nl && k < 1e4; k++) { const L = { a: r.bd(), o: r.bd2(), d: r.bd2(), dash: [] }; const nd = r.need(r.bs(), 2, 'HATCH'); for (let q = 0; q < nd; q++) L.dash.push(r.bd()); o.lines.push(L); }
    }
    if (derived) r.bd();
    const ns = r.need(r.bl(), 128, 'HATCH'); o.seeds = []; for (let k = 0; k < ns && k < 1e5; k++) o.seeds.push(r.rd2());
    return { h(H) { for (const P of o.paths) { P.src = []; for (let k = 0; k < P.nsrc && k < 1e6; k++) P.src.push(H()); } } };
  }

  /* ================== Biến hệ thống (phần Header) ==================
     Chỉ đọc tới các biến CADIQQ dùng (tỉ lệ nét, cỡ chữ, kích thước, layer hiện hành, TILEMODE, giới hạn giấy). */
  function readHeader(sec, ver, cp) {
    if (!sec) return null;
    const r = new Bits(sec, 16); r.ver = ver; r.cp = cp; let hr = r;
    if (ver >= R2007) {
      r.rl(); const hs = ver >= R2010 && rl(sec, 20) === 0; // 2010+: có thể có thêm phần cao của kích thước (luôn 0)
      if (hs) r.rl(); const bitsize = r.rl(); const end = bitsize + (hs ? 192 : 160);
      r.ss = stringStream(sec, end, r); if (r.ss) r.ss.cp = cp;
      hr = new Bits(sec); hr.ver = ver; hr.seekBit(end);
    } else r.rl();
    const H = () => hr.h().v; const B = () => r.b(), BS = () => r.bs(), BL = () => r.bl(), BD = () => r.bd(), T = () => r.t();
    const v = {};
    if (ver >= R2013) r.bll();
    BD(); BD(); BD(); BD(); T(); T(); T(); T(); BL(); BL();
    if (ver <= R14) BS();
    if (ver < R2004) H();
    B(); B(); if (ver <= R14) B(); B(); B(); B(); B(); B(); B(); B(); if (ver <= R14) B(); if (ver >= R2004) B();
    B(); B(); B(); B(); if (ver <= R14) { B(); B(); }
    B(); B(); if (ver <= R14) B();
    v.TILEMODE = B(); B(); B(); if (ver <= R14) B();
    B(); B(); BS(); if (ver <= R14) BS();
    BS(); BS(); BS(); BS(); BS(); if (ver <= R14) BS();
    v.ATTMODE = BS(); if (ver <= R14) BS();
    BS(); if (ver <= R14) BS();
    if (ver >= R2004) { BL(); BL(); BL(); }
    for (let k = 0; k < 5; k++) BS();
    for (let k = 0; k < 14; k++) BS(); // SPLINESEGS … TEXTQLTY
    v.LTSCALE = BD(); v.TEXTSIZE = BD();
    for (let k = 0; k < 7; k++) BD(); // TRACEWID … PLINEWID
    for (let k = 0; k < 5; k++) BD(); // USERR1-5
    for (let k = 0; k < 7; k++) BD(); // CHAMFERA … CELTSCALE
    T(); // MENU (mọi đời; R2007+ nằm trong luồng chữ)
    BL(); BL(); BL(); BL(); if (ver >= R2004) { BL(); BL(); BL(); }
    BL(); BL(); BL(); BL();
    r.cmc();
    r.h(); // HANDSEED luôn nằm trong luồng dữ liệu
    v.CLAYER = H(); v.TEXTSTYLE = H(); v.CELTYPE = H(); if (ver >= R2007) H(); v.DIMSTYLE = H(); H();
    if (ver >= R2000) BD();
    r.bd3(); r.bd3(); r.bd3(); r.rd2(); v.PLIMMAX = r.rd2(); BD(); r.bd3(); r.bd3(); r.bd3(); H();
    if (ver >= R2000) { H(); BS(); H(); for (let k = 0; k < 6; k++) r.bd3(); }
    r.bd3(); r.bd3(); r.bd3(); r.rd2(); r.rd2(); BD(); r.bd3(); r.bd3(); r.bd3(); H();
    if (ver >= R2000) { H(); BS(); H(); for (let k = 0; k < 6; k++) r.bd3(); T(); T(); }
    if (ver <= R14) { for (let k = 0; k < 11; k++) B(); r.rc(); r.rc(); B(); B(); r.rc(); r.rc(); r.rc(); B(); r.rc(); r.rc(); r.rc(); r.rc(); BS(); BS(); v.DIMDEC = BS(); BS(); BS(); BS(); H(); }
    v.DIMSCALE = BD(); v.DIMASZ = BD(); for (let k = 0; k < 7; k++) BD();
    if (ver >= R2007) { BD(); BD(); BS(); r.cmc(); }
    if (ver >= R2000) { for (let k = 0; k < 6; k++) B(); BS(); BS(); BS(); }
    if (ver >= R2007) BS();
    v.DIMTXT = BD(); BD(); v.DIMTSZ = BD(); for (let k = 0; k < 5; k++) BD();
    if (ver <= R14) { T(); T(); T(); T(); T(); }
    if (ver >= R2000) { BD(); B(); BS(); B(); B(); B(); B(); }
    r.cmc(); r.cmc(); r.cmc();
    if (ver >= R2000) { BS(); v.DIMDEC = BS(); }
    return v;
  }

  /* ================== Ghép thành cấu trúc như CAD.DXF.parse ================== */
  const hex = (h) => h.toString(16).toUpperCase();
  /** Đọc toàn bộ file DWG → { layers, blocks, entities, header, ltypes, layoutObjs, blockRecords, blockReps, visParams, unsupported } */
  /** Đọc các đối tượng bằng bộ đọc JS: { objs: Map(handle → đối tượng), header: phần Header } */
  function readObjectsJS(u, ver, cp, prog) {
    const C = ver === R2007 ? container21(u) : ver >= R2004 ? container18(u) : container15(u);
    if (!C.objects || !C.handles) throw new Error('DWG: thiếu phần dữ liệu đối tượng.');
    const D = { u: C.objects, ver, cp, classes: readClasses(C.classes, ver, cp) };
    if (prog) prog(0.08, 'read');
    const hmap = readHandles(C.handles);
    const objs = new Map(); let n = 0; const total = hmap.size;
    for (const [h, off] of hmap) {
      if (prog && (++n & 0x3fff) === 0) prog(0.08 + 0.22 * n / total, 'read');
      if (off < 0 || off >= D.u.length) continue;
      let o = null; try { o = readObject(D, off); } catch (e) { o = null; }
      if (o && o.handle === h) objs.set(h, o);
    }
    return { objs, header: C.header, engine: 'js' };
  }
  /** Đọc cả file bằng bộ đọc Rust (WebAssembly, js/dwgrs.js) → kết quả như parse(); null nếu chưa sẵn sàng hoặc lỗi */
  function parseRS(u, ver, cp, strict) {
    const RS = CAD.DWGRS; let r = null, why = '';
    if (RS) { try { r = RS.read(u, ver, cp, decodeAnsi); } catch (e) { why = String(e && e.message || e); r = null; } }
    if (!r || r.err) { if (strict) throw new Error('DWG (Rust): ' + (r ? r.err : why || (RS ? 'chưa sẵn sàng ' + RS.failed : 'không có'))); return null; }
    r.dwg.engine = 'rs';
    return r;
  }
  /** opt.engine: 'js' | 'rs' (bắt buộc dùng một bộ đọc, để kiểm thử); mặc định Rust, chưa sẵn sàng hoặc lỗi thì JS */
  function parse(input, prog, opt) {
    const u = input instanceof Uint8Array ? input : new Uint8Array(input);
    const vs = String.fromCharCode(...u.subarray(0, 6)); const ver = VERS[vs];
    if (!ver) throw new Error('Không phải file DWG hoặc đời DWG chưa hỗ trợ (' + vs.replace(/[^\x20-\x7e]/g, '?') + ').');
    const cp = u[0x13] | (u[0x14] << 8);
    const eng = opt && opt.engine;
    if (eng !== 'js') { const r = parseRS(u, ver, cp, eng === 'rs'); if (r) { if (prog) prog(0.35, 'read'); return r; } }
    const R = readObjectsJS(u, ver, cp, prog);
    const objs = R.objs;
    if (prog) prog(0.3, 'read');
    const res = { layers: [], blocks: {}, entities: [], header: { $ACADVER: { 1: vs } }, unsupported: {}, ltypes: {}, styles: {}, layoutObjs: [], blockRecords: {}, blockReps: {}, visParams: [], dwg: { version: vs, engine: R.engine } };
    const nameOf = (h, t) => { const o = objs.get(h); return o && (!t || o.type === t) ? o.name || '' : ''; };
    // bảng: layer, kiểu đường, appid, khối
    const appName = new Map();
    for (const o of objs.values()) {
      if (o.type === 'APPID') appName.set(o.handle, o.name);
      else if (o.type === 'LTYPE' && o.name) { const nm = o.name.toUpperCase(); if (!/^(BYLAYER|BYBLOCK|CONTINUOUS)$/.test(nm)) res.ltypes[nm] = o.dash || []; }
      else if (o.type === 'STYLE' && o.name) res.styles[o.name.toUpperCase()] = [o.wf, o.ht, o.obl];
    }
    for (const o of objs.values()) {
      if (o.type !== 'LAYER') continue;
      const c = o.color || { idx: 7 }; let color = Math.abs(c.idx) || 7; let on = o.on !== false && !(c.idx < 0);
      if (c.tc != null) color = '#' + c.tc.toString(16).padStart(6, '0');
      const lt = (nameOf(o.ltH, 'LTYPE') || 'CONTINUOUS').toUpperCase();
      res.layers.push({ name: o.name || '0', color, lt, lw: o.lw == null || o.lw < 0 ? -3 : o.lw / 100, on, frozen: !!o.frozen, locked: !!o.locked, plot: o.plot !== false, _h: hex(o.handle) });
    }
    const layerName = new Map(); for (const o of objs.values()) if (o.type === 'LAYER') layerName.set(o.handle, o.name || '0');
    const ltName = new Map(); for (const o of objs.values()) if (o.type === 'LTYPE') ltName.set(o.handle, (o.name || '').toUpperCase());
    const stName = new Map(); for (const o of objs.values()) if (o.type === 'STYLE' && o.name) stName.set(o.handle, o.name);
    const blocks = [...objs.values()].filter((o) => o.type === 'BLOCK_HEADER');
    // không gian giấy hiện hành lấy từ BLOCK_CONTROL; các không gian giấy khác (cũng tên *Paper_Space trong DWG) → *Paper_Space0, 1…;
    // khối vô danh (*U, *D, *X…) được đánh số như khi ghi DXF
    const bc = [...objs.values()].find((o) => o.type === 'BLOCK_CONTROL');
    const msH = bc && objs.get(bc.ms) ? bc.ms : (blocks.find((b) => /^\*model_space$/i.test(b.name || '')) || {}).handle;
    const psH = bc && objs.get(bc.ps) ? bc.ps : (blocks.find((b) => /^\*paper_space$/i.test(b.name || '')) || {}).handle;
    { let np = 0; const cnt = {}; const used = new Set(blocks.map((b) => (b.name || '').toUpperCase()));
      for (const b of [...blocks].sort((a, c) => a.handle - c.handle)) {
        const nm = b.name || '';
        if (b.handle === msH) b.name = '*Model_Space';
        else if (b.handle === psH) b.name = '*Paper_Space';
        else if (/^\*paper_space\d*$/i.test(nm)) { let x; do x = '*Paper_Space' + (np++); while (used.has(x.toUpperCase())); b.name = x; used.add(x.toUpperCase()); }
        else if (/^\*[A-Za-z]$/.test(nm)) { const L = nm[1].toUpperCase(); let x; do { cnt[L] = (cnt[L] || 0) + 1; x = '*' + L + cnt[L]; } while (used.has(x)); b.name = x; used.add(x); }
      } }
    const blkName = new Map(blocks.map((b) => [b.handle, b.name || '']));
    for (const b of blocks) {
      res.blockRecords[hex(b.handle)] = (b.name || '').toUpperCase();
      for (const e of b.eed || []) if (appName.get(e.app) === 'AcDbBlockRepBTag') { const p = eedPairs(e.data, ver, cp).find((x) => x[0] === 1005); if (p) res.blockReps[(b.name || '').toUpperCase()] = String(p[1]).toUpperCase(); }
    }
    // đối tượng của từng khối: danh sách sở hữu của khối (2004+), không thì theo chế độ (2 mô hình, 1 giấy hiện hành) / handle chủ
    const ownerOf = new Map();
    for (const b of blocks) for (const h of b.owned || []) ownerOf.set(h, b.handle);
    const kids = new Map(); const add = (k, o) => { let l = kids.get(k); if (!l) kids.set(k, l = []); l.push(o); };
    for (const o of objs.values()) {
      if (!o.ent) continue;
      const ob = ownerOf.get(o.handle);
      if (ob != null) add(ob, o);
      else if (o.mode === 2) add(msH, o); else if (o.mode === 1) add(psH, o);
      else if (o.owner != null) add(o.owner, o);
    }
    const byH = (a, b) => a.handle - b.handle;
    for (const l of kids.values()) l.sort(byH);
    /** Thứ tự đối tượng của một khối: theo danh sách sở hữu (2004+) nếu có, không thì theo handle */
    const ordered = (bh, list) => {
      if (bh && bh.owned && bh.owned.length) { const set = new Set(list); const o2 = bh.owned.map((h) => objs.get(h)).filter((x) => x && set.has(x)); if (o2.length === list.length) return o2; }
      return list;
    };
    const dbc = new Map(); for (const o of objs.values()) if (o.type === 'DBCOLOR' && o.cmc && o.cmc.rgb != null) dbc.set(o.handle, o.cmc.rgb);
    const cvt = (o, paper) => toRec(o, { objs, kids, layerName, ltName, stName, blkName, appName, ver, cp, res, paper, dbc });
    const msB = objs.get(msH), psB = objs.get(psH);
    const msL = ordered(msB, kids.get(msH) || []); let k = 0; const all = msL.length;
    for (const o of msL) { if (prog && (++k & 0x3fff) === 0) prog(0.3 + 0.05 * k / all, 'read'); const r = cvt(o, false); if (r) res.entities.push(r); }
    let vpn = 0;
    for (const o of ordered(psB, kids.get(psH) || [])) { const r = cvt(o, true); if (!r) continue; if (r.type === 'VIEWPORT') r.g.push([69, ++vpn]); res.entities.push(r); }
    for (const b of blocks) {
      if (b.handle === msH || b.handle === psH) continue; const nm = b.name || '';
      const list = ordered(b, kids.get(b.handle) || []); const ents = []; let vn = 0;
      for (const o of list) { if (o.type === 'BLOCK' || o.type === 'ENDBLK') continue; const r = cvt(o, false); if (!r) continue; if (r.type === 'VIEWPORT') r.g.push([69, ++vn]); ents.push(r); }
      res.blocks[nm.toUpperCase()] = { name: nm, base: { x: b.base ? b.base.x : 0, y: b.base ? b.base.y : 0 }, entities: ents };
    }
    for (const o of objs.values()) {
      if (o.type !== 'LAYOUT') continue;
      const br = (o.hs || []).find((h) => objs.get(h) && objs.get(h).type === 'BLOCK_HEADER');
      res.layoutObjs.push({ name: o.name || '', tab: o.tab || 0, w: o.pw || 0, h: o.ph || 0, rot: o.prot || 0, br: br ? hex(br) : '', ps: o.ps || null });
    }
    // biến hệ thống → dạng mã nhóm DXF
    let HV = null; try { HV = readHeader(R.header, ver, cp); } catch (e) { HV = null; }
    const ok = (x) => typeof x === 'number' && isFinite(x);
    if (HV) {
      const hd = res.header; const okL = objs.get(HV.CLAYER);
      if (okL && okL.type === 'LAYER') hd.$CLAYER = { 8: okL.name };
      if (ok(HV.LTSCALE) && HV.LTSCALE > 0) hd.$LTSCALE = { 40: HV.LTSCALE };
      if (ok(HV.TEXTSIZE) && HV.TEXTSIZE > 0) hd.$TEXTSIZE = { 40: HV.TEXTSIZE };
      if (ok(HV.TILEMODE)) hd.$TILEMODE = { 70: HV.TILEMODE };
      if (ok(HV.ATTMODE) && HV.ATTMODE >= 0 && HV.ATTMODE <= 2) hd.$ATTMODE = { 70: HV.ATTMODE };
      if (HV.PLIMMAX && ok(HV.PLIMMAX.x)) hd.$PLIMMAX = { 10: HV.PLIMMAX.x, 20: HV.PLIMMAX.y };
      if (ok(HV.DIMSCALE) && HV.DIMSCALE > 0) hd.$DIMSCALE = { 40: HV.DIMSCALE };
      if (ok(HV.DIMASZ) && HV.DIMASZ > 0) hd.$DIMASZ = { 40: HV.DIMASZ };
      if (ok(HV.DIMTXT) && HV.DIMTXT > 0) hd.$DIMTXT = { 40: HV.DIMTXT };
      if (ok(HV.DIMTSZ) && HV.DIMTSZ >= 0) hd.$DIMTSZ = { 40: HV.DIMTSZ };
      if (ok(HV.DIMDEC) && HV.DIMDEC >= 0 && HV.DIMDEC <= 8) hd.$DIMDEC = { 70: HV.DIMDEC };
      res.dwg.hv = HV;
    }
    for (const o of objs.values()) if (o.type === 'WIPEOUTVARIABLES' && ok(o.frame)) { res.header.$WIPEOUTFRAME = { 70: o.frame }; break; } // khung vùng che
    if (prog) prog(0.35, 'read');
    return res;
  }

  /** Một đối tượng hình → bản ghi { type, g: [[mã, giá trị]…] } theo mã nhóm DXF */
  const HEX2 = Array.from({ length: 256 }, (_, k) => k.toString(16).padStart(2, '0').toUpperCase());
  function toRec(o, X) {
    if (o.err) { X.res.unsupported[o.type + ' (lỗi đọc)'] = (X.res.unsupported[o.type + ' (lỗi đọc)'] || 0) + 1; return null; }
    const g = []; const P = (c, p) => { g.push([c, p.x], [c + 10, p.y]); };
    const deg = (a) => a * R2D;
    let type = o.type;
    g.push([5, hex(o.handle)], [8, X.layerName.get(o.layerH) || '0']);
    const c = o.color || { idx: 256 }; let ci = c.idx; let tc = null;
    const rgb = c.rgb != null ? c.rgb : o.colorH != null && X.dbc ? X.dbc.get(o.colorH) : undefined; // màu sổ màu: lấy RGB từ DBCOLOR
    if (rgb != null) { const hi = rgb >>> 24; if (hi === 0xc2) tc = rgb & 0xffffff; else if (hi === 0xc3) ci = rgb & 0xff; else if (hi === 0xc1) ci = 256; else if (hi === 0xc0) ci = 0; }
    if (ci !== 256) g.push([62, ci]); if (tc != null) g.push([420, tc]);
    if (X.ver <= R14) { if (!o.bylt && o.ltH != null) g.push([6, X.ltName.get(o.ltH) || 'BYLAYER']); }
    else if (o.ltf === 1) g.push([6, 'BYBLOCK']); else if (o.ltf === 2) g.push([6, 'CONTINUOUS']); else if (o.ltf === 3) g.push([6, X.ltName.get(o.ltH) || 'BYLAYER']);
    if (o.lw != null) { const w = lwOf(o.lw); if (w >= 0) g.push([370, w]); }
    if (o.lts != null && Math.abs(o.lts - 1) > 1e-12) g.push([48, o.lts]);
    if (o.invis & 1) g.push([60, 1]);
    if (X.paper) g.push([67, 1]);
    const ez = (e) => { if (e && e.z < 0) g.push([230, e.z]); };
    const rec = { type, g };
    switch (o.type) {
      case 'LINE': P(10, o.p1); P(11, o.p2); break;
      case 'CIRCLE': P(10, o.c); g.push([40, o.r]); ez(o.ex); break;
      case 'ARC': P(10, o.c); g.push([40, o.r], [50, deg(o.a1)], [51, deg(o.a2)]); ez(o.ex); break;
      case 'POINT': P(10, o.p); break;
      case 'SOLID': case 'TRACE': o.pts.forEach((p, i) => P(10 + i, p)); ez(o.ex); break;
      case '3DFACE': o.pts.forEach((p, i) => P(10 + i, p)); break;
      case 'ELLIPSE': P(10, o.c); P(11, o.maj); g.push([40, o.ratio], [41, o.t1], [42, o.t2]); ez(o.ex); break;
      case 'LWPOLYLINE':
        g.push([70, (o.closed ? 1 : 0) | (o.plgen ? 128 : 0)]); if (o.cw) g.push([43, o.cw]);
        o.pts.forEach((p, i) => { P(10, p); const b = o.bulge[i]; if (b) g.push([42, b]); }); ez(o.ex); break;
      case 'SPLINE': {
        let fl = 8; if (o.closed) fl |= 1; if (o.periodic) fl |= 2; if (o.rational) fl |= 4;
        g.push([70, fl], [71, o.deg]);
        for (const k of o.knots || []) g.push([40, k]);
        (o.ctrl || []).forEach((p, i) => { P(10, p); if (o.rational) g.push([41, o.w[i]]); });
        for (const p of o.fit || []) P(11, p);
        break;
      }
      case 'TEXT': case 'ATTRIB': case 'ATTDEF':
        P(10, o.ip); if (o.ap) P(11, o.ap); g.push([40, o.ht], [1, o.text || ''], [50, deg(o.rot || 0)], [41, o.wf], [72, o.ha]);
        g.push([o.type === 'TEXT' ? 73 : 74, o.va]); ez(o.ex); { const s = X.stName.get(o.styleH); if (s) g.push([7, s]); }
        if (o.type !== 'TEXT') { g.push([2, o.tag || ''], [70, o.aflags || 0]); if (o.type === 'ATTDEF') g.push([3, o.prompt || '']); }
        break;
      case 'MTEXT': { P(10, o.ip); P(11, o.xdir); g.push([40, o.ht], [41, o.width], [71, o.attach || 1], [1, o.text || '']); ez(o.ex); const s = X.stName.get(o.styleH); if (s) g.push([7, s]); break; }
      case 'LEADER': for (const p of o.pts) P(10, p); break;
      case 'TOLERANCE': P(10, o.ip); P(11, o.xdir); g.push([1, o.text || '']); break;
      case 'MLINE': { // như DXF; kiểu (MLINESTYLE) chép vào cuối sau dấu AcDbMlineStyle
        P(10, o.base); g.push([40, o.sc], [70, o.just], [71, o.oc], [72, o.mv.length], [73, o.nl]);
        for (const V of o.mv) { P(11, V.p); P(12, V.d); P(13, V.m); for (const a of V.els) { g.push([74, a.length]); for (const x of a) g.push([41, x]); g.push([75, 0]); } }
        const S = X.objs.get(o.styleH);
        if (S && S.type === 'MLINESTYLE') {
          const col = (c) => { const out = [[62, c && c.idx != null ? c.idx : 256]]; if (c && c.tc != null) out.push([420, c.tc]); return out; };
          g.push([100, 'AcDbMlineStyle'], [2, S.name || ''], [70, S.flags || 0], ...col(S.fill), [71, S.els.length]);
          for (const e of S.els) { g.push([49, e.off], ...col(e.color)); const lt = e.ltH != null ? X.ltName.get(e.ltH) : e.lti === 32766 ? 'BYBLOCK' : 'BYLAYER'; g.push([6, lt || 'BYLAYER']); }
        }
        break;
      }
      case 'WIPEOUT': {
        P(10, o.ip); P(11, o.u); P(12, o.v); P(13, o.size); g.push([70, o.disp], [71, o.ctype], [91, o.clip.length]);
        for (const q of o.clip) P(14, q);
        break;
      }
      case 'REGION': case 'OLE2FRAME': if (o.data) { let s = ''; for (let k = 0; k < o.data.length; k++) s += HEX2[o.data[k]]; g.push([310, s]); } break; // như DXF: mã 310 (hex)
      case 'INSERT': case 'MINSERT': {
        rec.type = 'INSERT';
        g.push([2, X.blkName.get(o.blockH) || '']); P(10, o.ip); g.push([41, o.sc.x], [42, o.sc.y], [50, deg(o.rot)]); ez(o.ex);
        if (o.type === 'MINSERT') g.push([70, o.cols], [71, o.rows], [44, o.cs], [45, o.rs]);
        const ats = (X.kids.get(o.handle) || []).filter((a) => a.type === 'ATTRIB');
        if (ats.length) { g.push([66, 1]); rec.attribs = ats.map((a) => toRec(a, X)).filter(Boolean); }
        break;
      }
      case 'POLYLINE_2D': case 'POLYLINE_3D': case 'POLYLINE_PFACE': case 'POLYLINE_MESH': {
        rec.type = 'POLYLINE'; g.push([66, 1], [70, o.flags]); ez(o.ex);
        rec.vertices = (X.kids.get(o.handle) || []).filter((v) => /^VERTEX/.test(v.type) && v.p).map((v) => ({ type: 'VERTEX', g: [[10, v.p.x], [20, v.p.y], [42, v.bulge || 0], [70, v.flags || 0]] }));
        break;
      }
      case 'VIEWPORT':
        P(10, o.c); g.push([40, o.w], [41, o.ht]);
        if (o.vc) { P(12, o.vc); if (o.tgt && (o.tgt.x || o.tgt.y)) P(17, o.tgt); g.push([45, o.vh], [51, deg(o.twist || 0)], [90, o.status | 0]); }
        for (const h of o.frz || []) g.push([331, hex(h)]);
        if (o.clip) g.push([340, hex(o.clip)]);
        break;
      case 'HATCH': hatchRec(o, g, P, deg); ez(o.ex); break;
      case 'BLOCK': case 'ENDBLK': case 'SEQEND': case 'VERTEX_2D': case 'VERTEX_3D': case 'VERTEX_MESH': case 'VERTEX_PFACE': case 'VERTEX_PFACE_FACE': return null;
      default:
        if (o.dt != null) { // kích thước
          rec.type = 'DIMENSION'; g.push([2, X.blkName.get(o.blockH) || ''], [70, o.dt | 32], [1, o.text || '']);
          for (const k of [10, 11, 12, 13, 14, 15, 16]) { const p = k === 11 ? o.tm : o['p' + k]; if (p) P(k, p); }
          g.push([50, deg(o.rot || 0)], [53, deg(o.trot || 0)]); if (o.meas != null) g.push([42, o.meas]); if (o.ll != null) g.push([40, o.ll]); ez(o.ex);
        }
        break;
    }
    // XDATA (EED). Bản R14/2000 do ODA ghi: nét dày (RTLwPs) và màu thật (RTTcAl) nằm trong EED của ACAD
    for (const e of o.eed || []) {
      const an = X.appName.get(e.app); if (!an) continue; const pr = eedPairs(e.data, X.ver, X.cp);
      if (an === 'ACAD' && X.ver <= R2000 && pr.length >= 2 && pr[0][0] === 1000) {
        if (pr[0][1] === 'RTLwPs' && pr[1][0] === 1070 && !g.some((x) => x[0] === 370)) { const w = lwOf(pr[1][1] & 31); if (w >= 0) g.push([370, w]); continue; }
        if (pr[0][1] === 'RTTcAl') { const v = pr.find((x) => x[0] === 1071); if (v && (v[1] >>> 24) === 0xc2) g.push([420, v[1] & 0xffffff]); continue; }
      }
      g.push([1001, an]); for (const x of pr) g.push(x);
    }
    return rec;
  }
  function hatchRec(o, g, P, deg) {
    g.push([2, o.pat || (o.solid ? 'SOLID' : 'ANSI31')], [70, o.solid ? 1 : 0], [71, o.assoc ? 1 : 0], [91, o.paths.length]);
    for (const p of o.paths) {
      g.push([92, p.fl]);
      if (p.pts) { const hb = p.pts.some((q) => q.b); g.push([72, hb ? 1 : 0], [73, p.closed ? 1 : 0], [93, p.pts.length]); for (const q of p.pts) { P(10, q); if (hb) g.push([42, q.b]); } }
      else {
        g.push([93, p.edges.length]);
        for (const E of p.edges) {
          g.push([72, E.t]);
          if (E.t === 1) { P(10, E.a); P(11, E.b); }
          else if (E.t === 2) { P(10, E.c); g.push([40, E.r], [50, deg(E.s)], [51, deg(E.e)], [73, E.ccw ? 1 : 0]); }
          else if (E.t === 3) { P(10, E.c); P(11, E.m); g.push([40, E.ratio], [50, deg(E.s)], [51, deg(E.e)], [73, E.ccw ? 1 : 0]); }
          else if (E.t === 4) {
            g.push([94, E.deg], [73, E.rat ? 1 : 0], [74, E.per ? 1 : 0], [95, E.knots.length], [96, E.ctrl.length]);
            for (const k of E.knots) g.push([40, k]); for (const q of E.ctrl) { P(10, q); if (E.rat) g.push([42, q.w]); }
            if (E.fit && E.fit.length) { g.push([97, E.fit.length]); for (const q of E.fit) P(11, q); }
          }
        }
      }
      g.push([97, (p.src || []).length]); for (const h of p.src || []) g.push([330, hex(h)]);
    }
    g.push([75, o.style], [76, o.ptype]);
    if (!o.solid) {
      g.push([52, deg(o.ang || 0)], [41, o.scale || 1], [77, o.dbl ? 1 : 0], [78, (o.lines || []).length]);
      for (const L of o.lines || []) { g.push([53, deg(L.a)], [43, L.o.x], [44, L.o.y], [45, L.d.x], [46, L.d.y], [79, L.dash.length]); for (const d of L.dash) g.push([49, d]); }
    }
    g.push([98, o.seeds.length]); for (const q of o.seeds) P(10, q);
    if (o.grad) {
      g.push([450, 1], [451, 0], [452, o.gone ? 1 : 0], [453, o.gcols.length], [460, o.gang || 0], [461, o.gshift || 0], [462, o.gtint || 0]);
      for (const c of o.gcols) { g.push([463, 0]); if (c.tc != null) g.push([421, c.tc]); else g.push([63, c.idx]); }
      g.push([470, o.gname || 'LINEAR']);
    }
  }
  const isDwg = (u8) => u8 && u8.length > 0x80 && u8[0] === 0x41 && u8[1] === 0x43 && u8[2] === 0x31 && u8[3] === 0x30 && /^AC10\d\d$/.test(String.fromCharCode(...u8.subarray(0, 6)));

  CAD.DWG = Object.assign(CAD.DWG || {}, { parse, isDwg, readHeader, Bits, readObject, eedPairs, decompress, decompress21, container15, container18, container21, readClasses, readHandles, stringStream, absH, VERS, R13, R14, R2000, R2004, R2007, R2010, R2013, R2018 });
})(typeof globalThis !== 'undefined' ? globalThis.CAD : self.CAD);
