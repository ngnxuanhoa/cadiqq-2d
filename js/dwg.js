/* CADIQQ 2D - Đọc file DWG bằng mã riêng (không cần ODA File Converter).
   Hỗ trợ: R13/R14 (AC1012/AC1014), 2000 (AC1015), 2004 (AC1018), 2007 (AC1021), 2010 (AC1024), 2013 (AC1027), 2018 (AC1032).
   Kết quả là cấu trúc giống CAD.DXF.parse (bản ghi theo mã nhóm DXF) để dùng chung toàn bộ bộ chuyển đổi DXF → Doc.
   Theo tài liệu công khai "Open Design Specification for .dwg files" (Open Design Alliance). */
(function (CAD) {
  'use strict';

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

  // _int: cho bản JS cũ (backup/js/dwg-container.js, dwg-reader-js.js)
  CAD.DWG = Object.assign(CAD.DWG || {}, { parse, isDwg, VERS, R13, R14, R2000, R2004, R2007, R2010, R2013, R2018, _int: { uesc, decodeAnsi } });
})(typeof globalThis !== 'undefined' ? globalThis.CAD : self.CAD);
