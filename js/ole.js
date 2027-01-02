/* CADIQQ 2D - Đối tượng OLE nhúng (OLE2FRAME: bảng Excel, Word... dán vào AutoCAD).
   AutoCAD vẽ OLE bằng ảnh trình bày lưu sẵn trong dữ liệu: tệp ghép (CFB) → luồng "\x02OlePres000" → Windows Metafile (WMF).
   Việc đọc nằm ở rust/glkern/src/ole.rs; WMF được dịch thành nét, vùng tô, chữ của CAD (toạ độ tính từ góc dưới trái của khung OLE) để vẽ / in như mọi đối tượng.
   Dữ liệu OLE2FRAME: [2 byte][4 góc × 3 số thực: trên trái, trên phải, dưới phải, dưới trái][...][tệp ghép CFB]. */
(function (CAD) {
  'use strict';

  /* ---------- Windows Metafile → đối tượng CAD ---------- */
  const CP = { 0: 'windows-1252', 1: 'windows-1252', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250', 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5' };
  const decoders = {};
  const decode = (u8, cs) => {
    const enc = CP[cs] || 'windows-1252';
    try { let d = decoders[enc]; if (!d) d = decoders[enc] = new TextDecoder(enc); return d.decode(u8); } catch (e) { let s = ''; for (const c of u8) s += String.fromCharCode(c); return s; }
  };
  // phông ký hiệu (bảng mã 2): Symbol, Wingdings → ký tự Unicode gần nhất (Excel: chấm ●, dấu ✓...)
  const SYM = { 0xb7: '●', 0xd6: '√', 0xb4: '×', 0xb1: '±', 0xb0: '°', 0xa8: '♣', 0xa9: '♦', 0xaa: '♥', 0xab: '♠', 0xae: '→', 0xac: '←', 0xad: '↑', 0xaf: '↓' };
  const WING = { 0x6c: '●', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x75: '◆', 0x77: '⬥', 0xa1: '○', 0xa7: '▪', 0xa8: '◻', 0xfc: '✓', 0xfb: '✗', 0xfd: '☒', 0xfe: '☑', 0x9f: '•', 0xe0: '→', 0xe8: '➔' };
  function symText(u8, f) {
    const face = String(f.face || '').toLowerCase(); const M = /^symbol/.test(face) ? SYM : /^wingdings/.test(face) ? WING : null; if (!M) return '';
    let s = ''; for (const c of u8) { if (!c) break; s += M[c] || (c >= 0x20 && c < 0x7f && M === SYM ? String.fromCharCode(c) : '•'); } return s || ' ';
  }
  // đen → màu 7 (trắng trên nền tối, đen trên giấy) như AutoCAD; còn lại giữ màu thật
  const hex = (c) => (c & 0xffffff) === 0 ? 7 : '#' + [c & 255, (c >> 8) & 255, (c >> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join(''); // COLORREF 0x00BBGGRR

  /** Các đối tượng trả về từ Rust, từ vị trí i → đối tượng CAD; chữ giải theo bảng mã của phông */
  function build(R, i, base) {
    const out = [], E = (o) => out.push(Object.assign({ layer: base.layer || '0', lt: 'CONTINUOUS', lw: -1 }, o)), pts = (b) => { const L = []; for (let n = R[i++]; n--; i += 2) L.push(b ? { x: R[i], y: R[i + 1], b: 0 } : { x: R[i], y: R[i + 1] }); return L; }, str = () => { const n = R[i++]; return Uint8Array.from(R.subarray(i, (i += n))); };
    while (i < R.length) {
      const k = R[i++];
      if (k === 1) { const color = hex(R[i++]), loops = []; for (let n = R[i++]; n--;) loops.push(pts()); E({ type: 'hatch', loops, pat: 'SOLID', scale: 1, ang: 0, color }); }
      else if (k === 2) { const closed = !!R[i++], color = hex(R[i++]); E({ type: 'pline', closed, pts: pts(true), color }); }
      else if (k === 3) { E({ type: 'line', p1: { x: R[i + 1], y: R[i + 2] }, p2: { x: R[i + 3], y: R[i + 4] }, color: hex(R[i]) }); i += 5; }
      else { const [c, x, y, h, rot, ha, cs] = R.subarray(i, i + 7); i += 7; const face = String.fromCharCode(...str()), b = str(), s = (symText(b, { face }) || decode(b, cs).replace(/\0+$/, '')).replace(/[\r\n]+/g, ' '); if (s.trim()) E({ type: 'text', p: { x, y }, h, rot, text: s, ha, va: 0, color: hex(c) }); }
    }
    return out;
  }
  /** WMF → đối tượng CAD trong khung rộng W, cao H (gốc: góc dưới trái khung) */
  function wmfToEnts(w, W, H, base) { const b = new Uint8Array(16 + w.length); new Float64Array(b.buffer, 0, 2).set([W, H]); b.set(w, 16); return build(CAD.Curves.kern8(b, 'ole_wmf'), 0, base); }

  /** Dữ liệu OLE2FRAME → { p: góc dưới trái, w, h, ents (toạ độ tính từ p) } hoặc null */
  function toEnts(bytes, base = {}) { const R = CAD.Curves.kern8(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []), 'ole_run'); return R.length ? { p: { x: R[1], y: R[2] }, w: R[3], h: R[4], ents: build(R, 6, base), hasPicture: !!R[5] } : null; }

  CAD.OLE = { wmfToEnts, toEnts };
})(globalThis.CAD = globalThis.CAD || {});
