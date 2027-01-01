/* CADIQQ 2D - Phông nét AutoCAD (SHX): đọc tệp shapes / unifont / bigfont, dựng nét chữ.
   Chữ có kiểu chữ dùng phông .shx (vd txt, simplex, romans + bigfont gbcbig) vẽ bằng nét như AutoCAD khi tìm thấy tệp phông;
   không có tệp: vẫn vẽ bằng phông hệ thống như trước. Góc nghiêng (oblique) áp cho cả hai cách vẽ.
   Tệp phông không đi kèm CADIQQ: tìm trong thư mục bản vẽ, thư mục phông của CADIQQ và AutoCAD (bản cài đặt), hoặc nạp bằng lệnh SHXLOAD. */
'use strict';
(function () {
  const CAD = (typeof window !== 'undefined' ? window : globalThis).CAD = (typeof window !== 'undefined' ? window : globalThis).CAD || {};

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
  let loader = null, onLoaded = null, pend = new Set(), timer = null;
  /** Cần phông nào: gom yêu cầu, nạp nền (loader trả Uint8Array | null), xong thì gọi onLoaded để vẽ lại */
  function want(f) {
    const k = key(f); if (!k || fonts.has(k) || !loader) return;
    fonts.set(k, 'wait'); pend.add(k);
    if (!timer) timer = setTimeout(async () => {
      timer = null; const list = [...pend]; pend = new Set(); let any = false;
      for (const n of list) { let u = null; try { u = await loader(n + '.shx'); } catch (e) { u = null; } if (u && u.length) { if (register(n, u)) any = true; } else fonts.set(n, null); }
      if (onLoaded) onLoaded(any);
    }, 0);
  }
  const ready = (f) => { if (!isShx(f)) return null; const F = fonts.get(key(f)); if (F === undefined) { want(f); return null; } return F && F !== 'wait' ? F : null; };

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
    const E = CAD.E; const L = E.textLayout(e); const k = e.h / (fo.F.above || 1), wf = e.wf || 1;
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
  /** Các tệp phông nét bản vẽ cần (tên + có nạp được chưa) */
  function needed(doc) { const s = new Set(); for (const t of (doc && doc.syms && doc.syms.ts) || []) { if (isShx(t.f)) s.add(key(t.f)); if (t.b && isShx(t.b)) s.add(key(t.b)); } return [...s]; }
  function status(doc) { return needed(doc).map((n) => { const v = fonts.get(n); return { n, ok: !!(v && v !== 'wait'), wait: v === undefined || v === 'wait' }; }); }
  /** Nạp trước mọi phông nét bản vẽ cần (kể cả bigfont) */
  function prefetch(doc) { for (const n of needed(doc)) want(n); }
  /** Còn phông nét của bản vẽ đang đọc từ đĩa */
  const pending = (doc) => needed(doc).some((n) => fonts.get(n) === 'wait');
  /** Thử nạp lại phông chưa tìm thấy (vd sau khi mở bản vẽ ở thư mục khác) */
  function retry() { for (const [k, v] of [...fonts]) if (v === null) fonts.delete(k); }
  /** Tên các phông đã nạp (không kể phông đang chờ / không có) */
  const loaded = () => [...fonts].filter(([, v]) => v && v !== 'wait').map(([k]) => k);

  CAD.SHX = { startOf, vertOf, pathV, alongV, pitchV, layoutV, canVert, parse, glyph, register, fontOf, styleOf, obliqueOf, measure, trail, ver: () => verN, strokes, needed, status, prefetch, pending, retry, loaded, isShx, fonts, raw, want, bump: () => { verN++; },
    setLoader(fn, done) { loader = fn; onLoaded = done; }, off: false };
})();
