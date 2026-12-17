/* CADIQQ 2D - Đối tượng OLE nhúng (OLE2FRAME: bảng Excel, Word... dán vào AutoCAD).
   AutoCAD vẽ OLE bằng ảnh trình bày lưu sẵn trong dữ liệu: tệp ghép (CFB) → luồng "\x02OlePres000" → Windows Metafile (WMF).
   Ở đây đọc WMF đó và dịch thành nét, vùng tô, chữ của CAD (toạ độ tính từ góc dưới trái của khung OLE) để vẽ / in như mọi đối tượng.
   Dữ liệu OLE2FRAME: [2 byte][4 góc × 3 số thực: trên trái, trên phải, dưới phải, dưới trái][...][tệp ghép CFB]. */
(function (CAD) {
  'use strict';

  /* ---------- tệp ghép (Compound File Binary) ---------- */
  function cfbStreams(b) {
    const S = {};
    if (b.length < 512 || b[0] !== 0xd0 || b[1] !== 0xcf || b[2] !== 0x11 || b[3] !== 0xe0) return S;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u16 = (o) => dv.getUint16(o, true), u32 = (o) => dv.getUint32(o, true);
    const ss = 1 << u16(30), mss = 1 << u16(32), nFat = u32(44), dir0 = u32(48), cutoff = u32(56), mfat0 = u32(60), difat0 = u32(68), nDifat = u32(72);
    if (ss < 128 || ss > 65536) return S;
    const nSec = Math.floor((b.length - 512) / ss);
    const sec = (i) => (i < nSec ? b.subarray(512 + i * ss, 512 + (i + 1) * ss) : new Uint8Array(0));
    const fatSecs = []; for (let k = 0; k < 109 && fatSecs.length < nFat; k++) fatSecs.push(u32(76 + k * 4));
    for (let d = difat0, n = 0; d < 0xfffffffa && n < nDifat && fatSecs.length < nFat; n++) { // FAT dài hơn 109 khu
      const x = sec(d); const xv = new DataView(x.buffer, x.byteOffset, x.byteLength); const per = ss / 4 - 1;
      for (let k = 0; k < per && fatSecs.length < nFat; k++) fatSecs.push(xv.getUint32(k * 4, true));
      d = xv.getUint32(per * 4, true);
    }
    const fat = new Uint32Array(fatSecs.length * ss / 4);
    fatSecs.forEach((s, i) => { const x = sec(s); for (let k = 0; k + 4 <= x.length; k += 4) fat[i * ss / 4 + k / 4] = x[k] | (x[k + 1] << 8) | (x[k + 2] << 16) | (x[k + 3] << 24) >>> 0; });
    const chain = (s, tbl, lim) => { const o = []; const seen = new Set(); while (s < 0xfffffffa && s < tbl.length && !seen.has(s) && o.length < lim) { seen.add(s); o.push(s); s = tbl[s] >>> 0; } return o; };
    const readChain = (s) => { const L = chain(s, fat, nSec); const o = new Uint8Array(L.length * ss); L.forEach((q, i) => o.set(sec(q), i * ss)); return o; };
    const dir = readChain(dir0); const ents = [];
    const dd = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    for (let k = 0; (k + 1) * 128 <= dir.length; k++) {
      const o = k * 128; const nl = dd.getUint16(o + 64, true); if (nl < 2 || nl > 64) continue;
      let name = ''; for (let q = 0; q + 2 < nl; q += 2) name += String.fromCharCode(dd.getUint16(o + q, true));
      ents.push({ name, type: dir[o + 66], start: dd.getUint32(o + 116, true), size: dd.getUint32(o + 120, true) });
    }
    const root = ents.find((e) => e.type === 5); const mini = root ? readChain(root.start) : new Uint8Array(0);
    const mf = mfat0 < 0xfffffffa ? readChain(mfat0) : new Uint8Array(0); const mfat = new Uint32Array(mf.length / 4);
    for (let k = 0; k < mfat.length; k++) mfat[k] = (mf[k * 4] | (mf[k * 4 + 1] << 8) | (mf[k * 4 + 2] << 16) | (mf[k * 4 + 3] << 24)) >>> 0;
    for (const e of ents) {
      if (e.type !== 2) continue; let data;
      if (e.size >= cutoff) data = readChain(e.start).subarray(0, e.size);
      else { const L = chain(e.start, mfat, mini.length / mss); data = new Uint8Array(L.length * mss); L.forEach((q, i) => data.set(mini.subarray(q * mss, (q + 1) * mss), i * mss)); data = data.subarray(0, e.size); }
      S[e.name] = data;
    }
    return S;
  }

  /** Dữ liệu OLE2FRAME → { corners: [trên trái, trên phải, dưới phải, dưới trái], wmf } (wmf: null nếu không có ảnh trình bày dạng metafile) */
  function parse(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (b.length < 98) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const corners = [0, 1, 2, 3].map((k) => ({ x: dv.getFloat64(2 + k * 24, true), y: dv.getFloat64(10 + k * 24, true) }));
    if (!corners.every((p) => isFinite(p.x) && isFinite(p.y))) return null;
    let at = -1; for (let k = 0; k + 8 <= b.length && k < 4096; k++) if (b[k] === 0xd0 && b[k + 1] === 0xcf && b[k + 2] === 0x11 && b[k + 3] === 0xe0 && b[k + 4] === 0xa1 && b[k + 5] === 0xb1) { at = k; break; }
    let wmf = null;
    if (at >= 0) {
      const S = cfbStreams(b.subarray(at));
      for (const nm of Object.keys(S)) {
        if (!/^\x02OlePres\d{3}$/.test(nm)) continue;
        const p = S[nm]; if (p.length < 40) continue; const pv = new DataView(p.buffer, p.byteOffset, p.byteLength);
        // OLEPresentationStream: định dạng clipboard, thiết bị đích, aspect, lindex, advf, dự trữ, rộng, cao, cỡ, dữ liệu
        let o = 0; const marker = pv.getInt32(o, true); o += 4;
        if (marker === -1 || marker === -2) o += 4; else if (marker > 0) o += marker; // định dạng chuẩn / tên định dạng
        const td = pv.getUint32(o, true); o += 4 + Math.max(0, td - 4);
        o += 4 + 4 + 4 + 4 + 4 + 4; const size = pv.getUint32(o, true); o += 4;
        const d = p.subarray(o, Math.min(p.length, o + size));
        if (d.length > 18 && ((d[0] === 1 || d[0] === 2) && d[1] === 0 && d[2] === 9 && d[3] === 0)) { wmf = d; break; }
        if (d.length > 22 && d[0] === 0xd7 && d[1] === 0xcd && d[2] === 0xc6 && d[3] === 0x9a) { wmf = d; break; }
      }
    }
    return { corners, wmf };
  }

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

  /** WMF → đối tượng CAD trong khung rộng W, cao H (gốc: góc dưới trái khung). Bỏ vùng tô trắng (giấy trắng), ảnh nhúng. */
  function wmfToEnts(w, W, H, base) {
    const dv = new DataView(w.buffer, w.byteOffset, w.byteLength); let p = 0;
    let bounds = null;
    if (dv.getUint32(0, true) === 0x9ac6cdd7) { bounds = { l: dv.getInt16(6, true), t: dv.getInt16(8, true), r: dv.getInt16(10, true), b: dv.getInt16(12, true) }; p = 22; }
    const hdr = dv.getUint16(p + 2, true) * 2; p += hdr || 18;
    const st = { pen: null, brush: null, font: null, tc: 0, ta: 0, bk: 0xffffff, bkm: 2, wo: { x: 0, y: 0 }, we: null, cp: { x: 0, y: 0 } };
    const stack = []; const objs = [];
    const add = (o) => { let i = objs.indexOf(null); if (i < 0) { i = objs.length; objs.push(o); } else objs[i] = o; };
    const out = [];
    const prims = []; // vẽ: ghi lại để tính khung logic nếu thiếu SetWindowExt
    while (p + 6 <= w.length) {
      const size = dv.getUint32(p, true) * 2, fn = dv.getUint16(p + 4, true); if (size < 6 || p + size > w.length) break;
      const a = p + 6; const i16 = (k) => dv.getInt16(a + k * 2, true), u16 = (k) => dv.getUint16(a + k * 2, true), u32 = (k) => dv.getUint32(a + k * 2, true);
      switch (fn) {
        case 0x0000: p = w.length; continue; // EOF
        case 0x020b: st.wo = { x: i16(1), y: i16(0) }; break; // SetWindowOrg
        case 0x020c: st.we = { x: i16(1), y: i16(0) }; break; // SetWindowExt
        case 0x020f: st.wo = { x: st.wo.x + i16(1), y: st.wo.y + i16(0) }; break; // OffsetWindowOrg
        case 0x0209: st.tc = u32(0) & 0xffffff; break; // SetTextColor
        case 0x0201: st.bk = u32(0) & 0xffffff; break; // SetBkColor
        case 0x0102: st.bkm = u16(0); break; // SetBkMode
        case 0x012e: st.ta = u16(0); break; // SetTextAlign
        case 0x001e: stack.push(Object.assign({}, st)); break; // SaveDC
        case 0x0127: { let n = i16(0); if (n >= 0) n = -1; let s = null; while (n++ < 0 && stack.length) s = stack.pop(); if (s) Object.assign(st, s); break; } // RestoreDC
        case 0x02fa: add({ k: 'pen', style: u16(0) & 15, w: i16(1), c: u32(3) & 0xffffff }); break; // CreatePenIndirect
        case 0x02fc: add({ k: 'brush', style: u16(0), c: u32(1) & 0xffffff }); break; // CreateBrushIndirect
        case 0x02fb: { // CreateFontIndirect
          // LOGFONT: cao, rộng, góc, hướng, đậm, nghiêng(10), gạch dưới, gạch ngang, bảng mã(13), ..., tên phông(18)
          const h = i16(0), weight = i16(4), cs = w[a + 13]; let face = ''; for (let k = a + 18; k < a + size - 6 && k < a + 50 && w[k]; k++) face += String.fromCharCode(w[k]);
          add({ k: 'font', h, esc: i16(2), weight, ital: w[a + 10], cs, face }); break;
        }
        case 0x00f7: case 0x01f9: case 0x0142: case 0x06ff: add({ k: 'other' }); break; // bảng màu, chổi mẫu, vùng: giữ chỗ trong bảng đối tượng
        case 0x012d: { const o = objs[u16(0)]; if (o) { if (o.k === 'pen') st.pen = o; else if (o.k === 'brush') st.brush = o; else if (o.k === 'font') st.font = o; } break; } // SelectObject
        case 0x01f0: { const i = u16(0); if (i < objs.length) objs[i] = null; break; } // DeleteObject
        case 0x0214: st.cp = { x: i16(1), y: i16(0) }; break; // MoveTo
        case 0x0213: { const q = { x: i16(1), y: i16(0) }; prims.push({ k: 'L', pts: [st.cp, q], pen: st.pen }); st.cp = q; break; } // LineTo
        case 0x0325: case 0x0324: { // Polyline / Polygon
          const n = i16(0); const pts = []; for (let k = 0; k < n; k++) pts.push({ x: i16(1 + k * 2), y: i16(2 + k * 2) });
          prims.push(fn === 0x0324 ? { k: 'P', loops: [pts], pen: st.pen, brush: st.brush } : { k: 'L', pts, pen: st.pen }); break;
        }
        case 0x0538: { // PolyPolygon
          const n = u16(0); const cnt = []; for (let k = 0; k < n; k++) cnt.push(u16(1 + k)); let o = 1 + n; const loops = [];
          for (const c of cnt) { const pts = []; for (let k = 0; k < c; k++) { pts.push({ x: i16(o), y: i16(o + 1) }); o += 2; } loops.push(pts); }
          prims.push({ k: 'P', loops, pen: st.pen, brush: st.brush }); break;
        }
        case 0x041b: { const b = i16(0), r = i16(1), t = i16(2), l = i16(3); prims.push({ k: 'P', loops: [[{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }]], pen: st.pen, brush: st.brush }); break; } // Rectangle
        case 0x061d: { // PatBlt: tô hình chữ nhật bằng chổi đang chọn (Excel: nền ô, đường lưới mảnh)
          const rop = u32(0), hh = i16(2), ww = i16(3), y = i16(4), x = i16(5);
          const c = rop === 0x00ff0062 ? 0xffffff : rop === 0x00000042 ? 0 : st.brush && st.brush.style === 0 ? st.brush.c : null;
          if (c != null) prims.push({ k: 'P', loops: [[{ x, y }, { x: x + ww, y }, { x: x + ww, y: y + hh }, { x, y: y + hh }]], pen: null, brush: { style: 0, c } });
          break;
        }
        case 0x0940: case 0x0b41: { // DIBBitBlt / DIBStretchBlt không kèm ảnh = tô hình chữ nhật bằng chổi (Excel: nền ô, kẻ ô)
          const noBmp = fn === 0x0940 ? size === 24 : size === 28; if (!noBmp) break;
          const rop = u32(0); const [hh, ww, y, x] = fn === 0x0940 ? [i16(5), i16(6), i16(7), i16(8)] : [i16(6), i16(7), i16(8), i16(9)];
          const c = rop === 0x00ff0062 ? 0xffffff : rop === 0x00000042 ? 0 : rop === 0x00f00021 && st.brush && st.brush.style === 0 ? st.brush.c : null;
          if (c != null && hh && ww) prims.push({ k: 'P', loops: [[{ x, y }, { x: x + ww, y }, { x: x + ww, y: y + hh }, { x, y: y + hh }]], pen: null, brush: { style: 0, c } });
          break;
        }
        case 0x0a32: case 0x0521: { // ExtTextOut / TextOut
          let x, y, s;
          if (fn === 0x0a32) {
            y = i16(0); x = i16(1); const n = i16(2), opt = u16(3); let o = a + 8;
            if (opt & 6) { if (opt & 2) prims.push({ k: 'P', loops: [[{ x: i16(4), y: i16(5) }, { x: i16(6), y: i16(5) }, { x: i16(6), y: i16(7) }, { x: i16(4), y: i16(7) }]], pen: null, brush: { style: 0, c: st.bk } }); o += 8; }
            s = w.subarray(o, o + Math.max(0, n));
          } else { const n = i16(0); s = w.subarray(a + 2, a + 2 + n); const o = a + 2 + n + (n & 1); y = dv.getInt16(o, true); x = dv.getInt16(o + 2, true); }
          if (st.ta & 1) { x = st.cp.x; y = st.cp.y; } // TA_UPDATECP
          const f = st.font || { h: -12, cs: 0, face: '' };
          prims.push({ k: 'T', x, y, s: symText(s, f) || decode(s, f.cs).replace(/\0+$/, ''), font: f, ta: st.ta, c: st.tc }); break;
        }
        default: break; // ảnh nhúng (StretchDIB...), vùng cắt, Escape: bỏ qua
      }
      p += size;
    }
    // khung logic → khung OLE: ưu tiên SetWindowExt, rồi khung của tiêu đề "placeable"
    let L0;
    if (st.we && st.we.x && st.we.y) L0 = { x: st.wo.x, y: st.wo.y, w: st.we.x, h: st.we.y };
    else if (bounds) L0 = { x: bounds.l, y: bounds.t, w: bounds.r - bounds.l, h: bounds.b - bounds.t };
    else return out;
    const kx = W / L0.w, ky = -H / L0.h; // y logic hướng xuống
    const X = (q) => ({ x: (q.x - L0.x) * kx, y: H + (q.y - L0.y) * ky });
    const ks = Math.abs(ky);
    const E = (o) => Object.assign({ layer: base.layer || '0', lt: 'CONTINUOUS', lw: -1 }, o);
    for (const q of prims) {
      if (q.k === 'P') {
        if (q.brush && q.brush.style === 0 && (q.brush.c & 0xffffff) !== 0xffffff) { // vùng tô (trắng = nền giấy: bỏ)
          const loops = q.loops.map((L) => L.map(X)).filter((L) => L.length >= 3);
          if (loops.length) out.push(E({ type: 'hatch', loops, pat: 'SOLID', scale: 1, ang: 0, color: hex(q.brush.c) }));
        }
        if (q.pen && q.pen.style !== 5) for (const L of q.loops) if (L.length >= 2) out.push(E({ type: 'pline', closed: true, pts: L.map((v) => Object.assign(X(v), { b: 0 })), color: hex(q.pen.c) }));
      } else if (q.k === 'L') {
        if (!q.pen || q.pen.style === 5 || q.pts.length < 2) continue;
        const pts = q.pts.map((v) => Object.assign(X(v), { b: 0 }));
        out.push(pts.length === 2 ? E({ type: 'line', p1: { x: pts[0].x, y: pts[0].y }, p2: { x: pts[1].x, y: pts[1].y }, color: hex(q.pen.c) }) : E({ type: 'pline', closed: false, pts, color: hex(q.pen.c) }));
      } else if (q.k === 'T') {
        const s = q.s.replace(/[\r\n]+/g, ' '); if (!s.trim()) continue;
        const fh = Math.abs(q.font.h || 12) * ks; const h = (q.font.h < 0 ? 0.72 : 0.58) * fh; // chiều cao chữ hoa ≈ 0,72 em
        const ha = (q.ta & 6) === 6 ? 1 : (q.ta & 6) === 2 ? 2 : 0;
        const vb = q.ta & 24; // 0: đỉnh ô chữ, 8: đáy, 24: đường chân chữ
        let pt = X({ x: q.x, y: q.y });
        if (vb === 0) pt = { x: pt.x, y: pt.y - (q.font.h < 0 ? 0.9 : 0.75) * fh }; else if (vb === 8) pt = { x: pt.x, y: pt.y + 0.21 * fh };
        out.push(E({ type: 'text', p: pt, h, rot: (q.font.esc || 0) * Math.PI / 1800, text: s, ha, va: 0, color: hex(q.c) }));
      }
    }
    return out;
  }

  /** Dữ liệu OLE2FRAME → { p: góc dưới trái, w, h, ents (toạ độ tính từ p) } hoặc null */
  function toEnts(bytes, base = {}) {
    const r = parse(bytes); if (!r) return null;
    const xs = r.corners.map((q) => q.x), ys = r.corners.map((q) => q.y);
    const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
    const W = maxx - minx, H = maxy - miny; if (!(W > 0 && H > 0)) return null;
    let ents = [];
    if (r.wmf) try { ents = wmfToEnts(r.wmf, W, H, base); } catch (e) { ents = []; }
    return { p: { x: minx, y: miny }, w: W, h: H, ents, hasPicture: !!r.wmf };
  }

  CAD.OLE = { parse, cfbStreams, wmfToEnts, toEnts };
})(globalThis.CAD = globalThis.CAD || {});
