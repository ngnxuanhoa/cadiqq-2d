/* CADIQQ - Đọc hình ACIS của REGION (vùng) để hiển thị như AutoCAD: đường bao các mặt.
 *
 * Dữ liệu ACIS nằm ở:
 *  - DWG 2013+: section AcDb:AcDsPrototype_1b (kho dữ liệu AcDs) — đoạn "_data_" có chỉ mục (handle → vị trí),
 *    mỗi bản ghi = [RL độ dài][khối ACIS nhị phân SAB "ACIS BinaryFile"];
 *  - DXF 2013+: section ACDSDATA, bản ghi ACDSRECORD (320 = handle, 310 = dữ liệu SAB dạng hex);
 *  - DXF cũ (R2000–2010): mã 1/3 của chính REGION, văn bản SAT đã "mã hoá" (ký tự c → 159 − c).
 * Từ SAB/SAT: lấy mọi cạnh (edge: đỉnh đầu/cuối + đường cong thẳng / elip / spline), rồi nối thành các vòng kín
 * (cung tròn thành độ phình; elip, spline giữ là đường cong thật, xem loop.cu ở region.js).
 */
(function (CAD) {
  'use strict';

  /* ---------- Lấy khối ACIS theo handle ---------- */
  const rl = (u, p) => (u[p] | (u[p + 1] << 8) | (u[p + 2] << 16) | (u[p + 3] << 24)) >>> 0;
  const SIG = [0x41, 0x43, 0x49, 0x53, 0x20, 0x42, 0x69, 0x6e, 0x61, 0x72, 0x79, 0x46, 0x69, 0x6c, 0x65]; // "ACIS BinaryFile"
  const SIG2 = [0x41, 0x53, 0x4d, 0x20, 0x42, 0x69, 0x6e, 0x61, 0x72, 0x79, 0x46, 0x69, 0x6c, 0x65, 0x34]; // "ASM BinaryFile4" (AutoCAD 2013+ tự ghi; cùng độ dài, phần sau như ACIS)
  const isSab = (u, p) => { const eq = (S) => { for (let k = 0; k < S.length; k++) if (u[p + k] !== S[k]) return false; return true; }; return eq(SIG) || eq(SIG2); };

  /** Kho AcDs (bytes của section AcDsPrototype_1b) → Map(handle HEX → Uint8Array SAB) */
  function fromAcDs(ds) { const out = new Map(); if (!ds || ds.length < 64) return out; const R = CAD.Curves.kern8(ds, 'acis_ds'); for (let i = 0; i < R.length; i += 3) out.set(R[i].toString(16).toUpperCase(), ds.subarray(R[i + 1], R[i + 1] + R[i + 2])); return out; }

  // giữ JS: cắt dòng trên chuỗi DXF có sẵn trong bộ nhớ JS, chép sang WASM cũng phải đi qua đủ ký tự
  /** Văn bản DXF → Map(handle → SAB) từ section ACDSDATA */
  function fromDxfText(txt) {
    const out = new Map(); if (typeof txt !== 'string') return out;
    const i0 = txt.indexOf('ACDSDATA'); if (i0 < 0) return out;
    const lines = txt.slice(txt.indexOf('\n', i0) + 1).split(/\r?\n/); // sau dòng "ACDSDATA": các cặp mã–giá trị
    let h = null, hex = null, asm = false;
    const flush = () => {
      if (h && hex && hex.length) { const u = hexBytes(hex.join('')); if (isSab(u, 0)) out.set(h, u); }
      h = null; hex = null; asm = false;
    };
    for (let k = 0; k + 1 < lines.length; k += 2) {
      const c = lines[k].trim(), v = lines[k + 1].trim();
      if (c === '0') { flush(); if (v === 'ENDSEC') break; continue; }
      if (c === '320') h = v.toUpperCase();
      else if (c === '2' && v === 'ASM_Data') { asm = true; hex = []; }
      else if (c === '310' && asm) hex.push(v);
    }
    flush();
    return out;
  }

  // giữ JS: đổi từng ký tự của chuỗi JS
  /** Văn bản SAT "mã hoá" trong REGION của DXF cũ (mã 1/3) → văn bản SAT */
  function decodeSat(lines) {
    const raw = lines.join('\n');
    if (/^\s*\d+\s+\d+\s+\d+/.test(raw)) return raw; // đã là văn bản thường
    let s = '';
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (c === '\n') s += '\n';
      else if (c === ' ') s += ' ';
      else if (c === '^') { i++; s += 'A'; } // "^ " = 'A' (159 − 'A' trùng ký tự thoát)
      else s += String.fromCharCode(159 - c.charCodeAt(0));
    }
    return s;
  }

  const bytes = (s) => { const u = new Uint8Array(s.length); for (let k = 0; k < u.length; k++) u[k] = s.charCodeAt(k); return u; };
  /** Khối ACIS (Uint8Array SAB hoặc chuỗi SAT) → các vòng đa tuyến {pts: [{x, y, b}], closed} (pts.cu: các đường cong thật); null nếu không đọc được. rust/glkern/src/acis.rs */
  function regionLoops(data) {
    const t = typeof data === 'string', R = CAD.Curves.kern8(t ? bytes(data) : data, t ? 'acis_sat' : 'acis_sab'); if (!R.length) return null;
    return CAD.E.regionRead(R, 1 + R[0]).map((pts, i) => ({ pts, closed: !!R[1 + i] }));
  }

  /** Dựng ACIS từ các mặt (ghi REGION)
   * faces: [{ outer: [{x, y, b}], holes: [[…]] }] (vòng ngoài ngược chiều kim đồng hồ, lỗ cùng chiều — như AutoCAD)
   * fmt: 'asm' — SAB "ASM BinaryFile4" (DXF/DWG 2013+, như AutoCAD 2027 ghi)
   *      'acis' — SAB "ACIS BinaryFile" bản 20800 (DWG 2004–2010)
   *      'sat' — văn bản SAT bản 400 (DWG 2000)
   * Cạnh: đoạn thẳng (straight-curve), cung tròn (ellipse-curve tỉ lệ 1, pháp tuyến ±Z theo chiều cung), cung elip (ellipse-curve), spline (intcurve-curve); hai loại sau lấy từ loop.cu. */
  function build(faces, fmt) {
    const d = new Date().toString().split(' '), date = `${d[0]} ${d[1]} ${d[2]} ${d[4]} ${d[3]}`, L = [{ asm: 0, acis: 1, sat: 2 }[fmt], date.length, ...bytes(date), faces.length];
    for (const F of faces) CAD.E.regionPack(L, [F.outer, ...F.holes].filter((l) => l && l.length > 1)); const u = CAD.Curves.kernB(L, 'acis_build'); if (!u.length) throw new Error('WebAssembly: glkern');
    return fmt === 'sat' ? new TextDecoder('latin1').decode(u) : u;
  }
  /** Vùng → ACIS theo dạng fmt (xem build); vòng lấy từ CAD.E.regionFaces nếu có */
  const fromLoops = (loops, fmt) => build(CAD.E && CAD.E.regionFaces ? CAD.E.regionFaces(loops) : loops.map((L) => ({ outer: L, holes: [] })), fmt);
  /** Mã hoá SAT như trong DWG 2000 / DXF cũ: ký tự c > 32 → 159 − c */
  const encodeSat = (txt) => { let o = ''; for (let k = 0; k < txt.length; k++) { const c = txt.charCodeAt(k); o += c > 32 ? String.fromCharCode(159 - c) : txt[k]; } return o; };

  const HEX = new Int8Array(128).fill(-1); for (let k = 0; k < 16; k++) { const c = k.toString(16); HEX[c.charCodeAt(0)] = HEX[c.toUpperCase().charCodeAt(0)] = k; }
  /** Chuỗi hex → byte (ảnh OLE, khối ACIS dài hàng triệu ký tự: tra bảng, không cắt chuỗi con). Vòng lặp ngắn trên chuỗi JS: chép sang WASM cũng phải đi qua đủ ký tự */
  const hexBytes = (s) => {
    const u = new Uint8Array(s.length >> 1); for (let k = 0, i = 0; k < u.length; k++, i += 2) { const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), v = a < 128 && b < 128 ? (HEX[a] << 4) | HEX[b] : -1; u[k] = v >= 0 ? v : parseInt(s.substr(i, 2), 16); } return u;
  };
  /** SAB để ghi một vùng: dữ liệu gốc nếu còn (hình chưa sửa), không thì dựng lại từ các vòng (dạng ASM như AutoCAD 2013+) */
  const sabOf = (e) => { if (e.acis && e.acis.sab) { const u = hexBytes(e.acis.sab); if (isSab(u, 0)) return u; } return fromLoops(CAD.E.regionFull ? CAD.E.regionFull(e) : e.loops || [], 'asm'); };

  CAD.ACIS = { fromAcDs, fromDxfText, decodeSat, regionLoops, isSab, build, fromLoops, encodeSat, sabOf, hexBytes };
})(globalThis.CAD = globalThis.CAD || {});
