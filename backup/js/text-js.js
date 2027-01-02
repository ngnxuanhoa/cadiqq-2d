/* CADIQQ - Phông nét SHX và dàn chữ MTEXT bằng JavaScript (js/shx.js, js/mtext.js tới bản 1.6.158), nay ở rust/glkern/src/shx.rs, mtx.rs.
   Chỉ để đối chiếu trong tests/run.js: CAD.SHXJS, CAD.MTextJS (phông lấy từ CAD.SHX.raw). */
(function (CAD) {
  'use strict';
  const E = CAD.E;
  /* ================== Đọc tệp ================== */
  const DIRS = [[1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [-0.5, 1], [-1, 1], [-1, 0.5], [-1, 0], [-1, -0.5], [-1, -1], [-0.5, -1], [0, -1], [0.5, -1], [1, -1], [1, -0.5]];
  const cstr = (u8, i) => { let j = i; while (j < u8.length && u8[j] !== 0) j++; let s = ''; for (let k = i; k < j; k++) s += String.fromCharCode(u8[k]); return [s, j + 1]; };
  /** Đọc tệp SHX → { kind: 'shapes'|'unifont'|'bigfont', above, below, modes, defs: Map(mã → byte mô tả, sau tên), ranges (bigfont) } */
  function parse(u8) {
    if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8);
    let i = 0; while (i < Math.min(u8.length, 64) && u8[i] !== 0x1a) i++;
    const head = String.fromCharCode(...u8.subarray(0, i)); i++;
    const m = /AutoCAD-86 (shapes|unifont|bigfont) (\d\.\d)/i.exec(head); if (!m) throw new Error('Không phải tệp phông SHX');
    const kind = m[1].toLowerCase(); const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const u16 = (k) => dv.getUint16(k, true);
    const defs = new Map(); const F = { kind, above: 1, below: 0, modes: 0, defs, ranges: [], width: 1, name: '', cache: new Map() };
    const info = (b) => { if (b && b.length >= 2) { F.above = b[0] || 1; F.below = b[1]; F.modes = b[2] || 0; } };
    if (kind === 'shapes') {
      i += 4; const n = u16(i); i += 2; const idx = [];
      for (let k = 0; k < n; k++) { idx.push([u16(i), u16(i + 2)]); i += 4; }
      for (const [code, len] of idx) {
        const end = Math.min(u8.length, i + len); const [nm, j] = cstr(u8, i); const body = u8.subarray(j, end); i = end;
        if (code === 0) { F.name = nm; info(body); } else defs.set(code, body);
      }
    } else if (kind === 'unifont') {
      const n = dv.getUint32(i, true); i += 4; const len0 = u16(i); i += 2;
      { const end = i + len0; const [nm, j] = cstr(u8, i); F.name = nm; const b = u8.subarray(j, end); info(b); i = end; }
      for (let k = 1; k < n && i + 4 <= u8.length; k++) {
        const code = u16(i), len = u16(i + 2); i += 4; const end = Math.min(u8.length, i + len);
        const [, j] = cstr(u8, i); defs.set(code, u8.subarray(j, end)); i = end;
      }
    } else { // bigfont
      i += 2; const n = u16(i); const nr = u16(i + 2); i += 4;
      for (let k = 0; k < nr; k++) { F.ranges.push([u16(i), u16(i + 2)]); i += 4; }
      for (let k = 0; k < n && i + 8 <= u8.length; k++) {
        const code = u16(i), len = u16(i + 2), off = dv.getUint32(i + 4, true); i += 8;
        if (!len || off + len > u8.length) continue;
        const [nm, j] = cstr(u8, off); const body = u8.subarray(j, off + len);
        if (code === 0) { F.name = nm; F.above = body[0] || 0; F.below = 0; F.modes = body[2] || 0; F.width = body[3] || F.above || 1; } else defs.set(code, body); // above = 0 (vd gbcbig): đo sau
      }
    }
    return F;
  }

  /* ================== Dựng nét một ký tự ==================
     Trả { polys: [[x, y, x, y…]…] (đơn vị phông), adv: điểm bút cuối (độ rộng) }. Mô tả theo tài liệu "Shape Descriptions" của AutoCAD. */
  function glyph(F, code, depth = 0) {
    const c0 = F.cache.get(code); if (c0 !== undefined) return c0;
    const b = F.defs.get(code); if (!b) { F.cache.set(code, null); return null; }
    const st = { x: 0, y: 0, sc: 1, pen: true, stack: [], polys: [], cur: null };
    run(F, b, st, depth);
    const g = { polys: st.polys.filter((p) => p.length >= 4), adv: st.x };
    F.cache.set(code, g); return g;
  }
  /** Phông có hướng dọc (byte chế độ = 2)? */
  const dual = (F) => !!(F && F.modes & 2);
  /** Ký tự khi viết dọc: { polys, pen: [x, y…] mọi điểm bút đi qua, dx, dy: bước bút }. Phông chỉ có hướng ngang: ký tự và bước bút như viết ngang (AutoCAD) */
  function glyphV(F, code) {
    const m = F.cacheV || (F.cacheV = new Map()), c0 = m.get(code); if (c0 !== undefined) return c0; const b = F.defs.get(code); if (!b) { m.set(code, null); return null; }
    const st = { x: 0, y: 0, sc: 1, pen: true, stack: [], polys: [], cur: null, v: dual(F), path: [0, 0] }; run(F, b, st, 0);
    const g = { polys: st.polys.filter((p) => p.length >= 4), pen: st.path, dx: st.x, dy: st.y }; m.set(code, g); return g;
  }
  const s8 = (v) => (v > 127 ? v - 256 : v);
  function run(F, b, st, depth) {
    const lineTo = (x, y) => {
      if (st.pen) { if (!st.cur) { st.cur = [st.x, st.y]; st.polys.push(st.cur); } st.cur.push(x, y); } else st.cur = null;
      st.x = x; st.y = y; if (st.path) st.path.push(x, y);
    };
    const arcTo = (cx, cy, r, a0, sweep) => { // cung từ góc a0, quét sweep (rad, + ngược chiều kim đồng hồ)
      const n = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 16)));
      for (let k = 1; k <= n; k++) { const a = a0 + (sweep * k) / n; lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
    };
    const bulge = (dx, dy, bg) => {
      if (!bg) { lineTo(st.x + dx, st.y + dy); return; }
      const t = bg / 127; const th = 4 * Math.atan(t); const L = Math.hypot(dx, dy); if (L < 1e-12) return;
      const r = L / (2 * Math.sin(Math.abs(th) / 2)); const mx = st.x + dx / 2, my = st.y + dy / 2; const d = r * Math.cos(th / 2) * Math.sign(th);
      const nx = -dy / L, ny = dx / L; const cx = mx + nx * d, cy = my + ny * d; // tâm: phía trái dây cung khi cung ngược chiều kim
      arcTo(cx, cy, r, Math.atan2(st.y - cy, st.x - cx), th);
    };
    let i = 0; const n = b.length;
    const step = (skip) => {
      if (i >= n) return false;
      const c = b[i++];
      if (c > 15) { // vectơ: độ dài (4 bit cao), hướng (4 bit thấp)
        if (skip) return true; const L = (c >> 4) * st.sc, d = DIRS[c & 15]; lineTo(st.x + d[0] * L, st.y + d[1] * L); return true;
      }
      switch (c) {
        case 0: return false;
        case 1: if (!skip) st.pen = true; return true;
        case 2: if (!skip) { st.pen = false; st.cur = null; } return true;
        case 3: { const v = b[i++]; if (!skip && v) st.sc /= v; return true; }
        case 4: { const v = b[i++]; if (!skip) st.sc *= v; return true; }
        case 5: if (!skip) st.stack.push([st.x, st.y]); return true;
        case 6: if (!skip) { const p = st.stack.pop(); if (p) { st.x = p[0]; st.y = p[1]; st.cur = null; } } return true;
        case 7: { // hình con
          let code; let ext = null;
          if (F.kind === 'unifont') { code = (b[i] << 8) | b[i + 1]; i += 2; }
          else if (F.kind === 'bigfont' && b[i] === 0) { code = (b[i + 1] << 8) | b[i + 2]; ext = [b[i + 3], b[i + 4], b[i + 5], b[i + 6]]; i += 7; }
          else code = b[i++];
          if (skip || depth > 8) return true;
          const sub = F.defs.get(code); if (!sub) return true;
          if (ext) { // bigfont mở rộng: đặt nét con vào ô (gốc x, y; rộng; cao), co riêng từng chiều theo ô chuẩn của phông; xong bút về chỗ cũ
            const g = { x: 0, y: 0, sc: 1, pen: true, stack: [], polys: [], cur: null, v: st.v }; run(F, sub, g, depth + 1);
            const kx = ((ext[2] || F.width) / F.width) * st.sc, ky = ((ext[3] || F.above) / (F.above || 1)) * st.sc, x0 = st.x + ext[0] * st.sc, y0 = st.y + ext[1] * st.sc;
            for (const P of g.polys) { const o = new Array(P.length); for (let q = 0; q < P.length; q += 2) { o[q] = x0 + P[q] * kx; o[q + 1] = y0 + P[q + 1] * ky; } st.polys.push(o); }
            st.cur = null;
          } else { const pen = st.pen; run(F, sub, st, depth + 1); st.pen = pen; }
          return true;
        }
        case 8: { const dx = s8(b[i++]), dy = s8(b[i++]); if (!skip) lineTo(st.x + dx * st.sc, st.y + dy * st.sc); return true; }
        case 9: for (;;) { const dx = s8(b[i++]), dy = s8(b[i++]); if ((!dx && !dy) || i > n) break; if (!skip) lineTo(st.x + dx * st.sc, st.y + dy * st.sc); } return true;
        case 10: { // cung theo bát phân
          const r = b[i++] * st.sc, o = b[i++]; if (skip) return true;
          const dir = o & 0x80 ? -1 : 1, s = (o >> 4) & 7, k = o & 7 || 8; const a0 = (s * Math.PI) / 4;
          const cx = st.x - r * Math.cos(a0), cy = st.y - r * Math.sin(a0); arcTo(cx, cy, r, a0, (dir * k * Math.PI) / 4); return true;
        }
        case 11: { // cung phân đoạn
          const so = b[i++], eo = b[i++], r = ((b[i++] << 8) | b[i++]) * st.sc, o = b[i++]; if (skip) return true;
          const dir = o & 0x80 ? -1 : 1, s = (o >> 4) & 7, k = o & 7 || 8; const E8 = Math.PI / 4;
          const a0 = s * E8 + (dir * so * E8) / 256; let a1 = (s + dir * k) * E8; if (eo) a1 = (s + dir * (k - 1)) * E8 + (dir * eo * E8) / 256;
          const cx = st.x - r * Math.cos(a0), cy = st.y - r * Math.sin(a0); arcTo(cx, cy, r, a0, a1 - a0); return true;
        }
        case 12: { const dx = s8(b[i++]) * st.sc, dy = s8(b[i++]) * st.sc, bg = s8(b[i++]); if (!skip) bulge(dx, dy, bg); return true; }
        case 13: for (;;) { const dx = s8(b[i++]), dy = s8(b[i++]); if ((!dx && !dy) || i > n) break; const bg = s8(b[i++]); if (!skip) bulge(dx * st.sc, dy * st.sc, bg); } return true;
        case 14: step(skip || !st.v); return true; // lệnh sau chỉ dùng cho chữ dọc
        default: return true;
      }
    };
    while (i < n && step(false)) { /* chạy hết mô tả */ }
  }

  /* ================== Kho phông, tìm theo kiểu chữ ================== */
  const raw = new Map(); // tên → nội dung tệp (gửi cho luồng dựng hình)
  const fonts = new Map(); // tên thường (không đuôi) → phông | null (không có) | 'wait'
  const base = (f) => String(f || '').trim().replace(/^.*[\\/]/, '').toLowerCase();
  const names = new Map(); // tên tệp như ghi trong kiểu chữ → [là phông nét, tên thường] (hỏi lại cho từng chữ)
  const nameOf = (f) => { let q = names.get(f); if (!q) { const b = base(f); q = [!!b && (/\.shx$/.test(b) || !/\.\w{2,4}$/.test(b)), b.replace(/\.shx$/, '')]; if (names.size > 2000) names.clear(); names.set(f, q); } return q; };
  const isShx = (f) => nameOf(f)[0], key = (f) => nameOf(f)[1];
  function register(name, u8) {
    const k = key(name);
    try { const F = parse(u8); F.file = k; if (F.kind === 'bigfont') fitBig(F); fonts.set(k, F); raw.set(k, u8); verN++; return F; } catch (e) { fonts.set(k, null); return null; }
  }
  /** Bigfont khai chiều cao 0 (vd gbcbig: nét đổi tỉ lệ qua hình con): chiều cao = đỉnh nét cao nhất, làm tròn lên (khớp AutoCAD) */
  function fitBig(F) {
    if (F.above > 0) return; let hi = 0;
    for (const c of F.defs.keys()) { if (c < 256) continue; const g = glyph(F, c); if (g) for (const P of g.polys) for (let i = 1; i < P.length; i += 2) if (P[i] > hi) hi = P[i]; }
    F.above = Math.ceil(hi - 1e-6) || 1;
  }
  let verN = 0; // tăng mỗi khi có thêm phông (bố cục chữ đã nhớ phải tính lại)
  const ready = (f) => { if (!isShx(f)) return null; const k = key(f), u = CAD.SHX.raw.get(k); if (!u) return null; if (raw.get(k) !== u) register(k, u); return fonts.get(k); };

  /** Kiểu chữ của đối tượng chữ trong bản vẽ hiện hành (CAD.curDoc) */
  const smap = new WeakMap();
  function styleOf(e, doc) {
    doc = doc || CAD.curDoc; const ts = doc && doc.syms && doc.syms.ts; if (!ts || !ts.length) return null;
    const n = String((e && e.style) || 'STANDARD').toUpperCase();
    let m = smap.get(ts); if (!m || m.n !== ts.length) { m = new Map(ts.map((t) => [String(t.n).toUpperCase(), t])); m.n = ts.length; smap.set(ts, m); }
    let t = m.get(n); if (!t) { t = ts.find((x) => String(x.n).toUpperCase() === n); if (t) m.set(n, t); }
    return t || null;
  }
  /** Phông nét cho đối tượng chữ: { F, B (bigfont) } hoặc null (vẽ bằng phông hệ thống) */
  function fontOf(e, doc) {
    if (CAD.SHX.off) return null;
    const s = styleOf(e, doc), t = e && e.fnt ? { f: e.fnt.f, b: e.fnt.b, cp: s && s.cp } : s; if (!t) return null; // e.fnt: phông riêng của một đoạn trong MTEXT
    const F = ready(t.f); if (!F || F.kind === 'bigfont') return null;
    const B = t.b ? ready(t.b) : null;
    return { F, B: B && B.kind === 'bigfont' ? B : null, cp: t.cp };
  }
  /** Góc nghiêng (độ) của chữ: của đối tượng (TEXT), nếu không có thì của kiểu chữ */
  function obliqueOf(e, doc) { if (e && e.ob != null) return +e.ob || 0; const t = styleOf(e, doc); return t ? +t.ob || 0 : 0; }

  /* ---------- ký tự → mã hình ---------- */
  const glyphH = (F, c) => glyph(F, c);
  const SPECIAL = { '°': [127, 0xb0], '±': [128, 0xb1], 'Ø': [129, 0x2205], '⌀': [129, 0x2205] };
  const revCache = new Map();
  const revMap = (enc, two) => { // bảng ngược: ký tự → mã byte theo bảng mã
    const k = enc + two; let m = revCache.get(k); if (m) return m; m = new Map();
    try {
      const d = new TextDecoder(enc, { fatal: true });
      if (!two) { for (let c = 128; c < 256; c++) { try { const s = d.decode(new Uint8Array([c])); if (s.length === 1 && !m.has(s)) m.set(s, c); } catch (e) { /* không có */ } } }
      else for (let a = 0x81; a < 0xff; a++) for (let b = 0x40; b < 0xff; b++) { try { const s = d.decode(new Uint8Array([a, b])); if (s.length === 1 && !m.has(s)) m.set(s, (a << 8) | b); } catch (e) { /* không có */ } }
    } catch (e) { /* trình duyệt không hỗ trợ bảng mã */ }
    revCache.set(k, m); return m;
  };
  /** Bảng mã của bigfont theo tên tệp (gbcbig, chineset, whgtxt, extfont…); không đoán được: GBK */
  const bigEnc = (B) => { const n = B.file || ''; return /^(gb|hz)/i.test(n) ? 'gbk' : /big5|chineset|^ct/i.test(n) ? 'big5' : /^wh|kor|^ks/i.test(n) ? 'euc-kr' : /ext|jis|japan|^@|^bigfont/i.test(n) ? 'shift_jis' : 'gbk'; };
  function glyphFor(fo, ch, glyph = glyphH) {
    const { F, B } = fo; const u = ch.codePointAt(0);
    const sp = SPECIAL[ch];
    if (F.kind === 'unifont') {
      if (sp) { const g = glyph(F, sp[1]); if (g) return [F, g]; }
      const g = glyph(F, u); if (g) return [F, g];
    } else {
      if (sp && !(u < 128)) { const g = glyph(F, sp[0]); if (g) return [F, g]; }
      let c = u < 128 ? u : revMap(fo.cp || 'windows-1252', false).get(ch);
      if (c == null && u < 256) c = u;
      if (c != null) { const g = glyph(F, c); if (g) return [F, g]; }
    }
    if (B && u >= 128) { const c = revMap(bigEnc(B), true).get(ch); if (c != null) { const g = glyph(B, c); if (g) return [B, g]; } }
    if (ch !== '?') return glyphFor(fo, '?', glyph);
    return null;
  }
  /** Bố cục một dòng: [{ F, g, x }], độ rộng (đơn vị phông của F chính) */
  function lineGlyphs(fo, s) {
    const out = []; let x = 0; const A = fo.F.above || 1;
    for (const ch of s) {
      if (ch === ' ' || ch === '\t') { const r = glyphFor(fo, ' '); x += r ? r[1].adv * (A / (r[0].above || A)) : A * 0.6; continue; }
      const r = glyphFor(fo, ch); if (!r) { x += A * 0.6; continue; }
      const k = A / (r[0].above || A); out.push({ g: r[1], x, k }); x += r[1].adv * k;
    }
    return { gl: out, w: x };
  }
  /** Độ rộng dòng chữ cao h theo phông nét (null: không dùng phông nét) */
  function measure(e, s, h) {
    const fo = fontOf(e); if (!fo) return null;
    return lineGlyphs(fo, s).w * (h / (fo.F.above || 1));
  }
  /** Khoảng trống sau nét cuối cùng của dòng chữ (AutoCAD căn giữa, căn phải theo nét, không theo bước chữ) */
  function trail(e, s, h) {
    const fo = fontOf(e); if (!fo) return 0; const { gl, w } = lineGlyphs(fo, s), q = gl[gl.length - 1]; if (!q || / $/.test(s)) return 0;
    let hi = -Infinity; for (const P of q.g.polys) for (let i = 0; i < P.length; i += 2) if (P[i] > hi) hi = P[i]; return hi === -Infinity ? 0 : Math.max(0, w - q.x - hi * q.k) * (h / (fo.F.above || 1));
  }
  /* ---------- Chữ viết dọc (STYLE → Vertical, cờ 4 của kiểu chữ) — quy tắc đo từ AutoCAD 2027 ----------
     Gốc bút ở đỉnh, giữa ký tự đầu; dòng chữ chạy xuống theo trục y của chữ. Chỉ phông nét SHX; phông hệ thống vẫn viết ngang. */
  /** Phông nét để viết dọc đối tượng chữ này, hoặc null (viết ngang) */
  function vertOf(e, doc) { const s = styleOf(e, doc); if (!s || !(s.fl & 4) || !fontOf({ style: e.style }, doc)) return null; return fontOf(e, doc); }
  /** Dòng chữ dọc s cao h, rộng wf, nghiêng t = tan(góc), gốc ở điểm bút đầu → { polys, x0, x1, y0, y1: khung nét, mx: bút ra xa nhất về bên phải (bề rộng cột MTEXT), dx, dy: điểm bút cuối } */
  function pathV(fo, s, h, wf, t) {
    const A = fo.F.above || 1, u = h / A, R = { polys: [], x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, mx: 0, dx: 0, dy: 0 }; let px = 0, py = 0;
    for (const ch of s) {
      const r = glyphFor(fo, ch === '\t' ? ' ' : ch, glyphV); if (!r) { py -= A; continue; } const g = r[1], k = A / (r[0].above || A), X = (x, y) => ((px + x * k) * wf + (py + y * k) * t) * u;
      for (const P of g.polys) {
        const o = new Array(P.length); for (let i = 0; i < P.length; i += 2) { const x = o[i] = X(P[i], P[i + 1]), y = o[i + 1] = (py + P[i + 1] * k) * u; if (x < R.x0) R.x0 = x; if (x > R.x1) R.x1 = x; if (y < R.y0) R.y0 = y; if (y > R.y1) R.y1 = y; } R.polys.push(o);
      }
      for (let i = 0; i < g.pen.length; i += 2) R.mx = Math.max(R.mx, X(g.pen[i], g.pen[i + 1])); px += g.dx * k; py += g.dy * k;
    }
    if (!R.polys.length) R.x0 = R.x1 = R.y0 = R.y1 = 0; R.dx = px * u * wf; R.dy = py * u; return R;
  }
  /** Dời dọc theo dòng để căn: a = 0 đỉnh (điểm bút đầu), 1 giữa khung nét, 2 đáy khung nét */
  const alongV = (P, a) => (a === 1 ? -(P.y0 + P.y1) / 2 : a === 2 ? -P.y0 : 0);
  /** Bước sang cột sau của MTEXT dọc: w bề rộng cột, h cỡ chữ của đối tượng, f giãn dòng, ex: giãn dòng cố định */
  const pitchV = (w, h, f, ex) => (ex ? 2 * h * f : f * (w + (2 / 3) * h));
  /** Bố cục của E.textLayout khi viết dọc. Một dòng: như TEXT (căn ngang của kiểu chữ thành căn dọc theo dòng, căn đứng bỏ qua); nhiều dòng: các cột từ trái sang như MTEXT. x, y của dòng: điểm bút đầu; vb: khung nét ngang */
  function layoutV(e, fo, S) {
    const h = e.h, wf = e.wf || 1, t = Math.tan((obliqueOf(e) * Math.PI) / 180), P = S.map((s) => pathV(fo, s, h, wf, t)), ha = e.ha || 0, va = e.va || 0, lines = []; let top = -Infinity, bottom = Infinity, x0 = Infinity, x1 = -Infinity;
    const put = (i, x, y) => { const p = P[i]; lines.push({ s: S[i], x, y, w: p.x1 - p.x0, vb: [x + p.x0, x + p.x1], v: p }); top = Math.max(top, y + p.y1); bottom = Math.min(bottom, y + p.y0); x0 = Math.min(x0, x + p.x0); x1 = Math.max(x1, x + p.x1); };
    if (S.length < 2) put(0, 0, alongV(P[0], ha === 1 || ha === 4 ? 1 : ha === 2 ? 2 : 0));
    else {
      let W = -(2 / 3) * h; for (const p of P) W += pitchV(p.mx, h, 1, false); let x = ha === 1 || ha === 4 ? -W / 2 : ha === 2 ? -W : 0;
      P.forEach((p, i) => { put(i, x - p.x0, alongV(p, va === 3 ? 0 : va === 2 ? 1 : 2)); x += pitchV(p.mx, h, 1, false); });
    }
    if (!(top > bottom)) { top = 0; bottom = -h; } return { lines, w: x1 - x0, top, bottom, v: true };
  }
  /** Kiểu chữ dùng được viết dọc? true / false (phông chỉ có hướng ngang, phông hệ thống), null: phông chưa nạp nên chưa biết */
  function canVert(t) {
    if (!t || !isShx(t.f)) return false; const F = ready(t.f), B = t.b ? ready(t.b) : null; if (dual(F) || dual(B)) return true; return F && (!t.b || B || fonts.get(key(t.b)) === null) ? false : null;
  }
  /** Điểm chèn (mã 10) so với điểm căn của chữ một dòng viết ngang, phông nét, như AutoCAD tính: căn giữa, phải theo nét mực (dòng kết thúc bằng dấu cách: theo bước chữ) → [x, y] hoặc null */
  function startOf(e, s) {
    const fo = fontOf(e); if (!fo) return null; const A = fo.F.above || 1, k = e.h / A, wf = e.wf || 1, { gl, w } = lineGlyphs(fo, s), ha = e.ha || 0, va = e.va || 0; let lo = Infinity, hi = -Infinity;
    for (const q of gl) for (const P of q.g.polys) for (let i = 0; i < P.length; i += 2) { const x = q.x + P[i] * q.k; if (x < lo) lo = x; if (x > hi) hi = x; } if (hi < lo || / $/.test(s)) { lo = 0; hi = w; }
    return [(ha === 1 || ha === 4 ? -(lo + hi) / 2 : ha === 2 ? -hi : 0) * k * wf, va === 3 ? -e.h : va === 2 ? -e.h / 2 : va === 1 ? (fo.F.below || 0) * k : 0];
  }
  /** Nét chữ theo toạ độ bản vẽ: [[x, y, x, y…]…] (đã căn lề, xoay, hệ số rộng, nghiêng) hoặc null */
  function strokes(e, doc) {
    const fo = fontOf(e, doc); if (!fo || !e.text || !(e.h > 0)) return null;
    const E = CAD.E; const L = textLayout(e); const k = e.h / (fo.F.above || 1), wf = e.wf || 1;
    const t = Math.tan((obliqueOf(e, doc) * Math.PI) / 180); const r = e.rot || 0, co = Math.cos(r), si = Math.sin(r), px = e.p.x, py = e.p.y;
    const out = [];
    for (const l of L.lines) {
      if (l.v) { for (const P of l.v.polys) { const o = new Array(P.length); for (let i = 0; i < P.length; i += 2) { const lx = l.x + P[i], ly = l.y + P[i + 1]; o[i] = px + co * lx - si * ly; o[i + 1] = py + si * lx + co * ly; } out.push(o); } continue; } // viết dọc
      const { gl } = lineGlyphs(fo, l.s);
      for (const q of gl) for (const P of q.g.polys) {
        const o = new Array(P.length);
        for (let i = 0; i < P.length; i += 2) {
          const ly = P[i + 1] * q.k * k, lx = l.x + (q.x + P[i] * q.k) * k * wf + ly * t, yy = l.y + ly;
          o[i] = px + co * lx - si * yy; o[i + 1] = py + si * lx + co * yy;
        }
        out.push(o);
      }
    }
    return out;
  }
  const textLayout = (e) => {
    const lines = String(e.text || '').split('\n'), V = CAD.SHX && e.h > 0 ? CAD.SHXJS.vertOf(e) : null; if (V) return CAD.SHXJS.layoutV(e, V, lines); // kiểu chữ viết dọc
    const h = e.h; const ls = h * E.TEXT_LS; const n = lines.length;
    const ha = e.ha || 0, va = e.va || 0;
    let y0;
    if (va === 3) y0 = -h; else if (va === 2) y0 = ((n - 1) * ls + h) / 2 - h; else if (va === 1) y0 = (n - 1) * ls + 0.3 * h; else y0 = (n - 1) * ls;
    const out = []; let w = 0;
    lines.forEach((s, i) => {
      const sw = CAD.SHX ? CAD.SHXJS.measure(e, s, h) : null; // phông nét SHX (nếu có tệp phông)
      const lw = (sw != null ? sw : CAD.textW ? CAD.textW(e, s, h) : CAD.measureText(s, h)) * (e.wf || 1); w = Math.max(w, lw);
      const x = ha === 1 || ha === 4 ? -lw / 2 : ha === 2 ? -lw : 0;
      out.push({ s, x, y: y0 - i * ls, w: lw });
    });
    return { lines: out, w, top: y0 + h, bottom: y0 - (n - 1) * ls - 0.25 * h };
  };
  CAD.SHXJS = { fonts, startOf, vertOf, pathV, alongV, pitchV, layoutV, parse, glyph, glyphV, register, fontOf, styleOf, obliqueOf, measure, trail, strokes, isShx, textLayout };
})(globalThis.CAD);
(function (CAD) {
  'use strict';
  const G = CAD.G, TTF_TOL = 1.02, NARROW = 0.82;

  const unesc = (s) => s.replace(/\\U\+([\da-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%%/g, '%').replace(/%%[uUoO]/g, '');
  const same = (a, b) => a === b || (a.h === b.h && a.col === b.col && a.u === b.u && a.o === b.o && a.k === b.k && a.wf === b.wf && a.ob === b.ob && a.tr === b.tr && a.al === b.al && a.fk === b.fk && a.b === b.b && a.i === b.i);

  /** Mã phông \F, \f → { fk: khoá phông (null: phông của kiểu chữ), fnt: phông nét riêng, b, i, nw } */
  function fontOf(arg, base) {
    const p = arg.split('|'), n = p[0].trim(), flag = (c) => p.slice(1).some((x) => x[0] === c && x[1] === '1'); const f = n.split(',');
    if (/\.shx$/i.test(f[0])) { const k = n.toLowerCase(); return k === base.shx ? { rl: false, raw: arg, fk: null, fnt: null, b: false, i: false, nw: 1 } : { rl: false, raw: arg, fk: k, fnt: { f: f[0].trim(), b: (f[1] || '').trim() }, b: false, i: false, nw: 1 }; }
    const F = CAD.Fonts && CAD.Fonts.face(n, flag('b'), flag('i')); if (F) return { raw: arg, fk: 'tt' + F.key, fnt: { f: '', b: '', tt: n, bo: F.b, it: F.i }, b: F.b, i: F.i, nw: 1, rl: true }; // máy có phông: vẽ, đo đúng phông (đậm, nghiêng của chính phông)
    const nw = /narrow|condensed/i.test(n) ? NARROW : 1; return { rl: false, raw: arg, fk: base.shx || nw !== 1 ? 'ttf' + nw : null, fnt: base.shx ? { f: 'arial.ttf', b: '' } : null, b: flag('b'), i: flag('i'), nw };
  }
  /** Chuỗi định dạng → các đoạn { p: thuộc tính đoạn, it: [{ s, st } | { tab, st } | { a, b, k, st }], st }. base: { h, wf, ob, shx } */
  function parse(src, base) {
    const s = unesc(src); let st = { h: base.h, col: null, u: false, o: false, k: false, wf: base.wf, ob: base.ob, tr: 1, al: 0, fk: null, fnt: null, b: false, i: false, nw: 1 }; const st0 = st;
    let pr = { x: false, i: 0, l: 0, r: 0, t: [], q: null, sp: null }; const pr0 = pr; const out = [], stack = []; let cur, buf = '', rich = false;
    const open = () => { cur = { p: pr, it: [], st }; out.push(cur); }, flush = () => { if (buf) { cur.it.push({ s: buf, st }); buf = ''; } }, set = (o) => { flush(); st = Object.assign({}, st, o); }; open();
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '{') { flush(); stack.push(st); continue; }
      if (c === '}') { flush(); if (stack.length) st = stack.pop(); continue; }
      if (c === '\t' || (c === '^' && s[i + 1] === 'I')) { flush(); cur.it.push({ tab: true, st }); if (c === '^') i++; continue; }
      if (c === '\n' || (c === '^' && s[i + 1] === 'J')) { flush(); open(); if (c === '^') i++; continue; }
      if (c === '^' && s[i + 1] === 'M') { i++; continue; }
      if (c === '\r') continue;
      if (c === '^' && s[i + 1] === ' ') { buf += '^'; i++; continue; }
      if (c !== '\\') { buf += c; continue; }
      const d = s[++i]; if (d === undefined) break;
      if (d === 'P' || d === 'N') { flush(); open(); if (d === 'N') cur.cb = true; continue; } // \N: sang cột mới
      if (d === '~') { buf += '\u00A0'; continue; }
      if (d === 'L') { set({ u: true }); continue; } if (d === 'l') { set({ u: false }); continue; }
      if (d === 'O') { set({ o: true }); continue; } if (d === 'o') { set({ o: false }); continue; }
      if (d === 'K') { set({ k: true }); continue; } if (d === 'k') { set({ k: false }); continue; }
      if (d === 'S') { // phân số: tử, dấu ngăn (/ có gạch, # gạch chéo, ^ chồng không gạch), mẫu
        let a = '', b = null, k = '', j = i + 1; for (; j < s.length && s[j] !== ';'; j++) { let x = s[j]; if (x === '\\' && j + 1 < s.length) { x = s[++j]; } else if (b === null && (x === '/' || x === '#' || x === '^')) { k = x; b = ''; continue; } if (b === null) a += x; else b += x; }
        i = j; flush(); cur.it.push({ a: a.trim(), b: (b || '').trim(), k, st }); continue;
      }
      if (/[ACcFfHhQqTtWwp]/.test(d)) {
        if (d === 'H') { const z = /^\s*([\d.]+)(x?)\s*;?/i.exec(s.slice(i + 1, i + 40)); if (z && +z[1] > 0) { set({ h: z[2] ? st.h * +z[1] : +z[1] }); i += z[0].length; continue; } }
        const j = s.indexOf(';', i); if (j < 0) { buf += d; continue; } const v = s.slice(i + 1, j), n = parseFloat(v); i = j;
        if (d === 'A') set({ al: v.trim() === '1' ? 1 : v.trim() === '2' ? 2 : 0 });
        else if (d === 'C') { if (n >= 0 && n <= 256) set({ col: n === 256 ? 'BYLAYER' : n === 0 ? 'BYBLOCK' : n }); }
        else if (d === 'c') { if (n >= 0) set({ col: '#' + [n & 255, (n >> 8) & 255, (n >> 16) & 255].map((q) => q.toString(16).padStart(2, '0')).join('') }); }
        else if (d === 'W' || d === 'w') { if (n > 0) set({ wf: /x\s*$/i.test(v) ? st.wf * n : n }); }
        else if (d === 'Q' || d === 'q') { if (isFinite(n)) set({ ob: n }); }
        else if (d === 'T' || d === 't') { if (n > 0) set({ tr: /x\s*$/i.test(v) ? st.tr * n : n }); }
        else if (d === 'F' || d === 'f') set(fontOf(v, base));
        else { pr = paraOf(v, pr); if (!cur.it.length && !buf) cur.p = pr; }
        continue;
      }
      buf += d; // \\ \{ \} và ký tự thoát khác
    }
    flush(); for (const p of out) { if (p.p !== pr0 && (p.p.q || p.p.i || p.p.l || p.p.r || p.p.sp)) rich = true; for (const t of p.it) if (t.tab || t.k !== undefined || !same(t.st, st0)) rich = true; }
    return { P: out, rich };
  }
  /** \p…; thuộc tính đoạn: i, l, r (thụt đầu dòng, trái, phải), t (cột dừng), q (căn), s (giãn dòng); x: theo cỡ chữ */
  function paraOf(v, p0) {
    const p = Object.assign({}, p0); let m = null;
    for (let t of v.split(',')) {
      t = t.trim(); while (t[0] === 'x') { p.x = true; t = t.slice(1); } if (!t) continue;
      if (m === 't' && /^[crd]?-?[\d.]/.test(t)) { p.t = p.t.concat([tabOf(t)]); continue; } m = t[0]; const r = t.slice(1), n = r === '*' ? 0 : parseFloat(r);
      if (m === 'i' || m === 'l' || m === 'r') { if (isFinite(n)) p[m] = n; }
      else if (m === 'q') p.q = /^[lcrjd]/.test(r) ? r[0] : null;
      else if (m === 't') p.t = /^z|^\*/.test(r) || !r ? [] : [tabOf(r)];
      else if (m === 's') { if (r === '*') p.sp = null; else if (/^[em]/.test(r) && parseFloat(r.slice(1)) > 0) p.sp = { k: r[0], v: parseFloat(r.slice(1)) }; }
    }
    return p;
  }
  const tabOf = (s) => ({ k: /^[crd]/.test(s) ? s[0] : 'l', x: parseFloat(s.replace(/^[a-z]/, '')) || 0 });

  /** Đối tượng chữ tạm của một mẩu (để đo và vẽ) */
  const probe = (e, st) => { const q = { type: 'text', h: st.h, wf: st.wf * st.nw, ob: st.ob + (st.i && !st.rl ? 12 : 0), style: e.style }; if (st.fnt) q.fnt = st.fnt; return q; };
  function meter(e) {
    const memo = new Map(); return (s, st) => {
      let m = memo.get(st); if (!m) { m = { q: probe(e, st), w: new Map() }; memo.set(st, m); } let v = m.w.get(s); if (v !== undefined) return v;
      const w = CAD.SHX ? CAD.SHXJS.measure(m.q, s, st.h) : null; m.shx = w != null; v = (w != null ? w : (CAD.textW ? CAD.textW(m.q, s, st.h) : CAD.measureText(s, st.h)) * (st.b && !st.rl ? 1.05 : 1)) * m.q.wf * st.tr; m.w.set(s, v); return v;
    };
  }
  /** Xếp chữ trong hệ của đối tượng (gốc ở điểm đặt, chưa xoay) → { T: [mẩu chữ], L: [nét gạch], x0, x1, top, bottom } hoặc null (chữ thường: vẽ như cũ) */
  function layout(e, doc) {
    const m = e.mt; if (!m || (m.dir && m.dir !== 1 && m.dir !== 5) || !(e.h > 0) || !e.text) return null;
    const bg = m.bg && (m.bg.f & 19) ? m.bg : null, col = m.col && (m.col.t === 1 || m.col.t === 2) && m.col.w > 0 ? m.col : null;
    const dirV = !!(CAD.SHX && CAD.SHXJS.vertOf(e, doc)); if (!dirV && !bg && !col && !(m.w > 0) && e.va === 3 && !e.ha && m.ls == null && m.lsf == null && !/[\\{}^\t]/.test(m.s.replace(/\\[P~]/g, ''))) return null; // không có gì để định dạng
    const N = CAD.Native && CAD.Native.mtext(e, doc); if (!N) return null; if (dirV) return layoutV(e, doc, N, bg); const S = (CAD.SHX && CAD.SHXJS.styleOf(e, doc)) || {}, H = e.h, fs = CAD.SHX && CAD.SHXJS.isShx(S.f) && CAD.SHXJS.fontOf({ style: e.style }, doc) ? String(S.f + (S.b ? ',' + S.b : '')).toLowerCase() : null;
    const base = { h: H, wf: S.wf > 0 ? S.wf : 1, ob: +S.ob || 0, shx: fs }, R = parse(N.s, base), mw = meter(e), W = col ? col.w : m.w > 0 ? m.w : 0, lsf = m.lsf > 0 ? m.lsf : 1, ha = e.ha || 0, tol = (fs ? 1 : TTF_TOL) + 1e-6;
    const trail = (q) => (q && q.s !== undefined && CAD.SHX && CAD.SHXJS.trail ? CAD.SHXJS.trail(probe(e, q.st), q.s, q.st.h) * q.st.wf * q.st.nw : 0), ink = (s, st) => mw(s, st) - trail({ s, st }), shx = (st) => !!(CAD.SHX && CAD.SHXJS.fontOf(probe(e, st), doc));
    // từng đoạn → các dòng; mẩu: { x, w, s | tử/mẫu, st }
    const lines = []; let wrapped = false, pi = -1;
    for (const P of R.P) {
      pi++; let pos = 0, w0 = 0; // pos: số ký tự (theo mô hình của js/mtedit.js) đã qua, w0: đầu từ đang gom
      const n0 = lines.length, p = P.p, un = p.x ? H : 1, left = W ? p.l * un : 0, first = W ? left + p.i * un : 0, lim = W ? Math.max(W - p.r * un, 0) : Infinity;
      const stops = p.t.map((t) => ({ k: t.k, x: t.x * un })).sort((a, b) => a.x - b.x); if (p.i < 0 && left > 0 && !stops.some((t) => Math.abs(t.x - left) < 1e-9)) { stops.push({ k: 'l', x: left }); stops.sort((a, b) => a.x - b.x); }
      let x = first, ln = null, sp = 0, pendT = null; const start = () => { ln = { it: [], p, x0: x, w: 0, st: P.st, at: [pi, w0] }; lines.push(ln); }; start();
      const settle = () => { if (!pendT) return; const d = x - pendT.from, k = pendT.k === 'c' ? d / 2 : d, sh = Math.max(pendT.x - k, pendT.min) - pendT.from; for (const q of ln.it.slice(pendT.n)) q.x += sh; x += sh; pendT = null; };
      const word = []; let ww = 0;
      const place = () => { // đặt một từ (có thể gồm nhiều mẩu khác định dạng)
        if (!word.length) return; if (W && ln.it.length && x + ww - (word[word.length - 1].gp || trail(word[word.length - 1])) > lim * tol) { settle(); wrapped = true; x = left; start(); }
        for (const q of word) { const a = ln.it[ln.it.length - 1]; if (a && a.s !== undefined && q.s !== undefined && a.st === q.st && !pendT) { const s = a.s + ' '.repeat(ln.sp || 0) + q.s, w = mw(s, a.st); a.s = s; a.w = w; x = a.x + w; } else { q.x = x; x += q.w; ln.it.push(q); } ln.sp = 0; }
        word.length = 0; ww = 0; ln.end = x;
      };
      for (const t of P.it) {
        if (t.tab) { place(); w0 = ++pos; settle(); const T = stops.find((q) => q.x > x + 1e-6), T0 = T || { k: 'l', x: (Math.floor(x / (4 * H) + 1e-6) + 1) * 4 * H }; if (T0.k === 'l') { x = T0.x; ln.sp = 0; ln.it.push({ gap: true, x, w: 0, st: t.st }); } else { pendT = { k: T0.k, x: T0.x, from: x, min: x, n: ln.it.length }; ln.sp = 0; } continue; }
        if (t.k !== undefined) { if (!word.length) w0 = pos; pos++; const q = { a: t.a, b: t.b, k: t.k, st: t.st, wa: ink(t.a, t.st), wb: ink(t.b, t.st) }, gp = shx(t.st) ? 2 / 7 * t.st.h * t.st.wf : 0; q.gp = gp; q.xb = t.k === '#' ? q.wa + gp + (gp ? 0.05 * t.st.h : 0) : 0; q.w = (t.k === '#' ? q.xb + q.wb : Math.max(q.wa, q.wb)) + gp; word.push(q); ww += q.w; continue; }
        for (const z of t.s.match(/ +|[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]|[^ \u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]+/g) || []) {
          if (z[0] === ' ') { place(); w0 = pos += z.length; const a = ln.it[ln.it.length - 1]; if (a && a.s !== undefined && a.st === t.st) { ln.sp = (ln.sp || 0) + z.length; x += mw(z, t.st); } else { ln.sp = 0; ln.it.push({ s: z, sps: true, st: t.st, x, w: mw(z, t.st) }); x += mw(z, t.st); } continue; }
          if (z >= '\u2E80') place(); if (!word.length) w0 = pos; if (col) pos += [...z].length; const l = word[word.length - 1], v = z.replace(/\u00A0/g, ' '); if (l && l.s !== undefined && l.st === t.st) { ww -= l.w; l.s += v; l.w = mw(l.s, l.st); ww += l.w; } else { const q = { s: v, st: t.st, w: mw(v, t.st) }; word.push(q); ww += q.w; } if (z >= '\u2E80') place();
        }
      }
      place(); settle(); if (P.cb) lines[n0].cb = true;
    }
    while (lines.length > 1 && !lines[lines.length - 1].it.some((q) => !q.gap && !q.sps)) lines.pop();
    if (!bg && !col && !R.rich && !wrapped && lsf === 1 && e.va === 3 && !ha) return null; // góc trên trái: bố cục chữ thường đã đúng
    // chiều cao từng dòng và chỗ đặt theo phương đứng
    let y = 0, prev = null; const exact = m.ls === 2, cols = [{ L: [], H: 0 }], tall = fs ? 0 : 0.0164 * H; let cu = cols[0];
    const most = !col ? 1 : col.t === 2 && col.a ? Infinity : Math.max(1, col.n || 0, col.t === 2 ? col.h.length : 0), highOf = (i) => (!col ? 0 : col.t === 2 && !col.a ? col.h[i] || 0 : col.H > 0 ? col.H : m.rh || 0); cu.H = highOf(0);
    for (let li = 0; li < lines.length; li++) {
      const l = lines[li]; if (l.cb && cu.L.length && cols.length < most) { cu = { L: [], H: highOf(cols.length) }; cols.push(cu); prev = null; }
      const txt = l.it.filter((q) => q.s !== undefined), ht = txt.length ? Math.max(...txt.map((q) => q.st.h)) : l.it.length ? 0 : l.st.h; let box = ht;
      for (const q of l.it) if (q.k !== undefined) { const h = q.st.h, na = q.a ? h : 0, nb = q.b ? h : 0; q.H = q.k === '#' ? 2 * h : na + nb + h / 3; box = Math.max(box, q.H); }
      const over = l.it.some((q) => q.st.o && (q.s === undefined || !q.gap)) ? 0.2 * Math.max(...l.it.filter((q) => q.st.o).map((q) => q.st.h)) : 0, sp = l.p.sp, f = sp && sp.k === 'm' ? sp.v : lsf, ex = sp ? sp.k === 'e' : exact; l.box = box;
      if (!prev) y = ex ? -Math.min(H, sp ? sp.v : H * f) : -(box + over); else if (ex) y -= (sp ? 5 / 3 * sp.v : 5 / 3 * f * H); else y -= box + over + prev.desc + H * prev.f / 3;
      l.desc = Math.max(4 / 3 * f * ht, box > ht + 1e-9 ? box : 0) - box;
      if (prev && cu.H > 0 && cols.length < most && -y + tall > cu.H + 1e-9 * H) { cu = { L: [], H: highOf(cols.length) }; cols.push(cu); prev = null; li--; continue; } // hết chiều cao cột: sang cột sau
      l.y = y; l.f = f; prev = l; cu.L.push(l);
    }
    if (col && col.t === 1) while (cols.length < col.n) cols.push({ L: [], H: highOf(cols.length) }); // cột tĩnh: giữ đủ số cột
    for (const C of cols) {
      const last = C.L[C.L.length - 1], low = last && last.it.some((q) => q.s !== undefined && /[gjpqy()[\]{}|]/.test(q.s)), dr = low ? last.st.h / 3 : 0, tot = last ? -last.y + dr : 0; C.last = last; C.dy = e.va === 3 ? 0 : e.va === 2 ? tot / 2 : tot;
      C.box = Math.max(C.H || (col ? 0 : m.rh || 0), last ? -last.y + (fs ? dr : low ? 0.315 * last.st.h : 0.033 * last.st.h) : 0); for (const l of C.L) l.C = C;
    }
    // căn ngang
    for (const l of lines) { let i = l.it.length - 1; while (i >= 0 && l.it[i].sps) i--; const q = l.it[i]; l.x1 = q ? q.x + q.w - (q.gp || trail(q)) : l.x0; }
    const BW = W || Math.max(...lines.map((l) => l.x1), 0), TW = col ? (m.w > 0 ? m.w : W) : BW, o0 = ha === 1 ? -TW / 2 : ha === 2 ? -TW : 0; const T = [], L = [], Q = { x0: Infinity, x1: -Infinity, top: -Infinity, bottom: Infinity };
    cols.forEach((C, i) => { C.ox = o0 + (col ? (col.f ? cols.length - 1 - i : i) * (W + col.g) : 0); }); // cột chạy ngược: cột đầu ở bên phải
    const put = (s, x, yy, st) => {
      if (!s || !s.trim()) return; const q = probe(e, st), o = (ss, xx) => T.push(Object.assign({ x: xx, y: yy, text: ss, col: st.col, bold: st.b && !st.rl }, q)); if (Math.abs(st.tr - 1) < 1e-9) { o(s, x); return; }
      let c = 0; for (const ch of s) { if (ch !== ' ') o(ch, x + c); c += mw(ch, st); }
    };
    const seg = (x1, y1, x2, y2, st) => L.push({ x1, y1, x2, y2, col: st.col });
    for (const l of lines) {
      const a = l.p.q || (ha === 1 ? 'c' : ha === 2 ? 'r' : 'l'), un = l.p.x ? H : 1, lo = l.x0, hi = W ? W - l.p.r * un : BW, d = a === 'c' ? (hi - lo - (l.x1 - lo)) / 2 : a === 'r' ? hi - l.x1 : 0, X = l.C.ox + d, Y = l.y + l.C.dy;
      if (l.x1 > l.x0) { Q.x0 = Math.min(Q.x0, X + l.x0); Q.x1 = Math.max(Q.x1, X + l.x1); }
      for (const q of l.it) {
        if (q.gap) continue; const st = q.st, h = st.h, hh = q.k !== undefined ? q.H : h, yy = Y + (st.al === 1 ? (l.box - hh) / 2 : st.al === 2 ? l.box - hh : 0), x = X + q.x; let top = yy + h;
        if (q.k === undefined) put(q.s, x, yy, st);
        else if (q.k === '#') { put(q.a, x, yy + h, st); put(q.b, x + q.xb, yy, st); const c = Math.cos(G.rad(55)) * h, s = Math.sin(G.rad(55)) * h, cx = x + q.wa + 0.6 * q.gp; seg(cx - c, yy + h - s, cx + c, yy + h + s, st); top = yy + 2 * h; }
        else {
          const w = q.w - q.gp, mid = q.k === '/', ya = yy + (q.b ? h : 0) + h / 3; put(q.a, x + (mid ? (w - q.wa) / 2 : 0), ya, st); put(q.b, x + (mid ? (w - q.wb) / 2 : 0), yy, st);
          if (mid) seg(x, yy + 7 / 6 * h, x + w, yy + 7 / 6 * h, st); top = ya + h;
        }
        const e1 = q === l.it[l.it.length - 1] ? l.x1 + X : x + q.w; if (st.u) seg(x, yy - 0.2 * h, e1, yy - 0.2 * h, st); if (st.o) seg(x, top + 0.2 * h, e1, top + 0.2 * h, st); if (st.k) seg(x, yy + h / 2, e1, yy + h / 2, st);
      }
    }
    if (!(Q.x1 > Q.x0)) { Q.x0 = o0; Q.x1 = o0 + 0.2 * H; }
    for (const C of cols) if (C.last) { Q.top = Math.max(Q.top, C.dy); Q.bottom = Math.min(Q.bottom, C.last.y + C.dy - 0.25 * C.last.st.h); }
    const out = { T, L, x0: Q.x0, x1: Q.x1, top: Q.top, bottom: Q.bottom, full: Math.max(...cols.map((C) => (C.last ? -C.last.y + C.last.desc : 0))), n: lines.length, cols: cols.length }; if (col) out.brk = cols.map((C) => ({ x: C.ox, at: C.L[0] ? C.L[0].at : null })); // chỗ bắt đầu từng cột trong chuỗi
    if (bg) { // nền che: khung chữ của từng cột nới ra mỗi bên (hệ số - 1) x cỡ chữ
      const g = Math.max(0, (bg.s > 0 ? bg.s : 1.5) - 1) * H, w = Math.max(W, W ? 0 : BW); out.bg = [];
      for (const C of cols) { const t = e.va === 3 ? 0 : e.va === 2 ? C.box / 2 : C.box, x1 = Math.max(C.ox + w, ...C.L.map((l) => C.ox + l.x1)); out.bg.push([C.ox - g, t - C.box - g, x1 + g, t + g]); }
      for (const b of out.bg) { out.x0 = Math.min(out.x0, b[0]); out.bottom = Math.min(out.bottom, b[1]); out.x1 = Math.max(out.x1, b[2]); out.top = Math.max(out.top, b[3]); }
      if (bg.f & 16) out.fr = outline(out.bg);
    }
    return out;
  }
  /** MTEXT có kiểu chữ viết dọc (đo từ AutoCAD 2027): mỗi dòng là một cột chạy xuống, cột xếp từ trái sang phải; bề rộng khung giới hạn chiều dài cột.
     Nét mực của từng mẩu sát mép trái cột; căn trên, giữa, dưới tính theo từng cột; gạch chân, căn đoạn, thụt đầu dòng, cột chữ không có tác dụng */
  function layoutV(e, doc, N, bg) {
    const m = e.mt, X = CAD.SHXJS, S = X.styleOf(e, doc) || {}, H = e.h, R = parse(N.s, { h: H, wf: S.wf > 0 ? S.wf : 1, ob: +S.ob || 0, shx: String(S.f + (S.b ? ',' + S.b : '')).toLowerCase() }), W = m.w > 0 ? m.w * (1 + 1e-6) : Infinity, f0 = m.lsf > 0 ? m.lsf : 1, ha = e.ha || 0, va = e.va || 0;
    const path = (s, st) => { // mẩu phông hệ thống: nằm ngang, chiếm một dòng cao
      const q = probe(e, st), fo = X.vertOf(q, doc); if (fo) return X.pathV(fo, s, st.h, q.wf, Math.tan(G.rad(q.ob))); const w = (CAD.textW ? CAD.textW(q, s, st.h) : CAD.measureText(s, st.h)) * q.wf; return { x0: 0, x1: w, y0: -st.h, y1: 0, mx: w, dy: s.trim() ? -st.h : 0, flat: st.h };
    };
    const cols = []; for (const P of R.P) {
      let c = null, word = [], ww = 0; const start = () => { c = { R: [], y: 0, p: P.p }; cols.push(c); }; start();
      const add = (q) => { const a = c.R[c.R.length - 1]; if (a && a.s !== undefined && q.s !== undefined && a.st === q.st && !a.P.flat) { a.s += q.s; a.P = path(a.s, a.st); c.y = a.y + a.P.dy; } else { q.y = c.y; c.R.push(q); c.y += q.P.dy; } };
      const flush = () => { if (!word.length) return; const l = word[word.length - 1]; if (c.R.some((q) => q.ink) && -(c.y + ww - l.P.dy + l.P.y0) > W) start(); for (const q of word) add(q); word = []; ww = 0; };
      const push = (q) => { q.ink = true; word.push(q); ww += q.P.dy; };
      for (const t of P.it) {
        if (t.tab) { flush(); c.y = -(Math.floor(-c.y / (4 * H) + 1e-6) + 1) * 4 * H; c.R.push({ gap: true, y: c.y, P: { dy: 0 } }); continue; }
        if (t.k !== undefined) { // phân số: tử trên, mẫu dưới, chiếm hai bước
          const a = path(t.a || ' ', t.st), b = path(t.b || ' ', t.st), h = t.st.h, y2 = a.y0 - (t.b ? h / 3 : 0); push({ k: t.k, a: t.a, b: t.b, A: a, B: b, st: t.st, y2, P: { x0: 0, x1: Math.max(a.x1 - a.x0, b.x1 - b.x0), y0: t.b ? y2 + b.y0 : a.y0, y1: a.y1, mx: Math.max(a.mx, b.mx), dy: a.dy + (t.b ? b.dy : 0) } }); continue;
        }
        for (const z of t.s.match(/ +|[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]|[^ \u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]+/g) || []) {
          if (z[0] === ' ') { flush(); add({ s: z, st: t.st, P: path(z, t.st) }); continue; } if (z >= '\u2E80') flush(); const s = z.replace(/\u00A0/g, ' '); push({ s, st: t.st, P: path(s, t.st) }); if (z >= '\u2E80') flush();
        }
      }
      flush();
    }
    const inked = (c) => c.R.some((q) => q.ink || (q.s && q.s.trim())); while (cols.length > 1 && !inked(cols[cols.length - 1])) cols.pop();
    let x = 0; for (const c of cols) { const sp = c.p.sp, ex = sp ? sp.k === 'e' : m.ls === 2; c.x = x; const w = Math.max(0, ...c.R.map((q) => q.P.mx || 0)); x += ex && sp ? (10 / 6) * sp.v : X.pitchV(w, H, sp ? sp.v : f0, ex); }
    const TW = x - (2 / 3) * H, o0 = ha === 1 || ha === 4 ? -TW / 2 : ha === 2 ? -TW : 0, T = [], L = [], Q = { x0: Infinity, x1: -Infinity, top: -Infinity, bottom: Infinity };
    for (const c of cols) {
      const I = c.R.filter((q) => q.k !== undefined || (q.s && q.s.trim())); if (!I.length) continue; const box = { y0: Math.min(...I.map((q) => q.y + q.P.y0)), y1: Math.max(...I.map((q) => q.y + q.P.y1)) }, dy = X.alongV(box, va === 3 ? 0 : va === 2 ? 1 : 2), cx = o0 + c.x;
      Q.top = Math.max(Q.top, box.y1 + dy); Q.bottom = Math.min(Q.bottom, box.y0 + dy);
      for (const q of I) {
        const st = q.st, put = (s, P, px, y) => { if (s && s.trim()) T.push(Object.assign({ x: px - P.x0, y: y - (P.flat || 0), text: s, col: st.col, bold: st.b && !st.rl }, probe(e, st))); }, y = q.y + dy, w = q.P.x1 - q.P.x0; Q.x0 = Math.min(Q.x0, cx); Q.x1 = Math.max(Q.x1, cx + w);
        if (q.k === undefined) { put(q.s, q.P, cx, y); continue; }
        put(q.a, q.A, cx + (w - q.A.x1 + q.A.x0) / 2, y); put(q.b, q.B, cx + (w - q.B.x1 + q.B.x0) / 2, y + q.y2); if (q.b && q.k !== '^') { const z = y + q.A.y0 - st.h / 6; L.push({ x1: cx, y1: z, x2: cx + w, y2: z, col: st.col }); }
      }
    }
    if (!(Q.top > Q.bottom)) { Q.top = 0; Q.bottom = -H; } if (!(Q.x1 > Q.x0)) { if (!T.length) Q.x0 = o0; Q.x1 = Q.x0 + 0.2 * H; }
    const out = { T, L, x0: Q.x0, x1: Q.x1, top: Q.top, bottom: Q.bottom, n: cols.length, cols: 1, v: true };
    if (bg) { const g = Math.max(0, (bg.s > 0 ? bg.s : 1.5) - 1) * H; out.x0 -= g; out.x1 += g; out.top += g; out.bottom -= g; out.bg = [[out.x0, out.bottom, out.x1, out.top]]; if (bg.f & 16) out.fr = outline(out.bg); }
    return out;
  }
  /** Đường viền chung của các khung cột (cột chạm hoặc chồng nhau thì nhập làm một) → các đoạn [x1, y1, x2, y2] */
  function outline(B) {
    const S = []; let X = [...new Set(B.flatMap((b) => [b[0], b[2]]))].sort((a, b) => a - b); const eps = 1e-6 * Math.max(1e-9, X[X.length - 1] - X[0]); X = X.filter((x, i) => !i || x - X[i - 1] > eps);
    const at = (x) => { const L = B.filter((b) => b[0] < x && x < b[2]); return L.length ? [Math.min(...L.map((b) => b[1])), Math.max(...L.map((b) => b[3]))] : null; }; let p = null;
    for (let i = 0; i < X.length; i++) {
      const c = i + 1 < X.length ? at((X[i] + X[i + 1]) / 2) : null, x = X[i];
      if (p && c) { if (p[0] !== c[0]) S.push([x, p[0], x, c[0]]); if (p[1] !== c[1]) S.push([x, p[1], x, c[1]]); } else if (p || c) { const q = p || c; S.push([x, q[0], x, q[1]]); }
      if (c) S.push([x, c[0], X[i + 1], c[0]], [x, c[1], X[i + 1], c[1]]); p = c;
    }
    return S;
  }
  CAD.MTextJS = { parse, layout };
})(globalThis.CAD);
