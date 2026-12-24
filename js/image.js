/* CADIQQ — ảnh gắn ngoài (IMAGE): khung ảnh nằm trong bản vẽ, tệp ảnh nằm ngoài (nạp nền theo đường dẫn, giống bản vẽ tham chiếu).
 * Đối tượng: { type: 'image', p: góc dưới trái, u, v: véc-tơ một điểm ảnh theo ngang / đứng, px: { x, y } số điểm ảnh, path, clip: [điểm ảnh, gốc trên trái, tâm điểm ảnh = số nguyên],
 *   ct: 1 chữ nhật / 2 đa giác, con: đường cắt đang bật, inv: ẩn phía trong, fl: cờ hiện (mã 70), br, ct0, fd: sáng, tương phản, mờ; ps: cỡ một điểm ảnh (mm), un: đơn vị độ phân giải }.
 * Khung ảnh theo IMAGEFRAME (doc.imageFrame): 0 ẩn, 1 hiện và in (mặc định), 2 hiện nhưng không in. */
(function (CAD) {
  'use strict';
  const { G, E, M } = CAD; const EXT = /\.(png|jpe?g|jfif|bmp|dib|gif|webp|tiff?)$/i;
  const at = (e, x, y) => ({ x: e.p.x + e.u.x * x + e.v.x * y, y: e.p.y + e.u.y * x + e.v.y * y }); // x, y: điểm ảnh tính từ góc dưới trái
  const wp = (e, q) => at(e, q.x + 0.5, e.px.y - q.y - 0.5);
  const full = (e) => [at(e, 0, 0), at(e, e.px.x, 0), at(e, e.px.x, e.px.y), at(e, 0, e.px.y)];
  const isClip = (e) => !!(e.con && e.clip && e.clip.length >= 2);
  const cpts = (e) => (e.clip.length === 2 ? [e.clip[0], { x: e.clip[1].x, y: e.clip[0].y }, e.clip[1], { x: e.clip[0].x, y: e.clip[1].y }] : e.clip);
  /** Đường bao phần ảnh hiện ra */
  const outline = (e) => (isClip(e) ? cpts(e).map((q) => wp(e, q)) : full(e));
  /** Vùng ảnh phủ (tô chẵn–lẻ): cắt ngược thì gồm cả khung ảnh */
  const polys = (e) => (isClip(e) && e.inv ? [full(e), outline(e)] : [outline(e)]);
  const frameOf = (d) => (d && d.imageFrame != null ? d.imageFrame : 1);
  /** Điểm trên màn hình → toạ độ điểm ảnh (như mã 14/24) */
  function toPx(e, p) { const d = G.sub(p, e.p), D = e.u.x * e.v.y - e.u.y * e.v.x; const x = (d.x * e.v.y - d.y * e.v.x) / D, y = (e.u.x * d.y - e.u.y * d.x) / D; return { x: x - 0.5, y: e.px.y - y - 0.5 }; }

  /* ---------- kho ảnh ---------- */
  const store = new Map(); let loader = null, onLoaded = null;
  const keyOf = (path, doc) => ((doc && doc.filePath) || '') + '\x01' + String(path || '').toUpperCase();
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', bmp: 'image/bmp', dib: 'image/bmp', gif: 'image/gif', webp: 'image/webp' };
  /** Ảnh của đối tượng: { st: 'wait' | 'ok' | 'miss' | 'bad', img, w, h, url() } */
  function get(e, doc) {
    doc = doc || CAD.curDoc; const k = keyOf(e.path, doc); let r = store.get(k); if (r) return r; r = { st: loader ? 'wait' : 'miss', path: e.path }; store.set(k, r);
    if (loader) Promise.resolve(loader(e.path, doc)).then((q) => (q && q.data && q.data.length ? decode(r, q) : Object.assign(r, { st: 'miss' })), () => Object.assign(r, { st: 'miss' })).then(() => { if (onLoaded) onLoaded(r, doc); });
    return r;
  }
  async function decode(r, q) {
    const u8 = q.data instanceof Uint8Array ? q.data : new Uint8Array(q.data), s = sizeOf(u8), mime = s ? s.mime : MIME[(/\.(\w+)$/.exec(q.name || q.path || r.path) || [])[1]] || 'image/png'; r.at = q.path || ''; r.bytes = u8; r.mime = mime; r.info = s;
    try { let img = null; if (s && s.mime === 'image/tiff') { const t = tiff(u8); if (t) { r.tif = t; img = await createImageBitmap(new ImageData(t.rgba, t.w, t.h)); } } else img = await createImageBitmap(new Blob([u8], { type: mime })); if (!img) { r.st = 'bad'; return r; } r.img = img; r.w = img.width; r.h = img.height; r.st = 'ok'; } catch (err) { r.st = 'bad'; }
    return r;
  }
  /** Địa chỉ data: để nhúng vào SVG khi in / xuất */
  function urlOf(r) {
    if (r.st !== 'ok') return null; if (r.url) return r.url;
    if (r.tif) { const c = document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d').drawImage(r.img, 0, 0); return (r.url = c.toDataURL('image/png')); }
    let s = ''; const u = r.bytes; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return (r.url = `data:${r.mime};base64,${btoa(s)}`);
  }
  /** Đưa sẵn tệp người dùng chọn vào kho */
  async function put(path, doc, q) { const r = { st: 'wait', path }; await decode(r, q); store.set(keyOf(path, doc), r); return r; }
  const forget = (doc, bad) => { const p = ((doc && doc.filePath) || '') + '\x01'; for (const [k, r] of [...store]) if (k.startsWith(p) && (!bad || (r.st !== 'ok' && r.st !== 'wait'))) store.delete(k); };

  /** Cỡ ảnh, độ phân giải (điểm ảnh/inch; 0: không ghi) đọc từ đầu tệp */
  function sizeOf(u) {
    const be = (i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + (u[i + k] || 0); return v; }, le = (i, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + (u[i + k] || 0); return v; };
    if (u.length < 24) return null;
    if (u[0] === 0x89 && u[1] === 0x50) { let dpi = 0; for (let i = 8; i + 12 < u.length;) { const n = be(i, 4), t = String.fromCharCode(u[i + 4], u[i + 5], u[i + 6], u[i + 7]); if (t === 'pHYs' && u[i + 16] === 1) dpi = be(i + 8, 4) * 0.0254; if (t === 'IDAT') break; i += 12 + n; } return { w: be(16, 4), h: be(20, 4), dpi, mime: 'image/png' }; }
    if (u[0] === 0xff && u[1] === 0xd8) {
      let dpi = 0; for (let i = 2; i + 9 < u.length;) { if (u[i] !== 0xff) { i++; continue; } const m = u[i + 1]; if (m === 0xff || (m >= 0xd0 && m <= 0xd8) || m === 1) { i += m === 0xff ? 1 : 2; continue; } const n = be(i + 2, 2); if (m === 0xe0 && u[i + 4] === 0x4a) { const x = be(i + 12, 2); dpi = u[i + 11] === 1 ? x : u[i + 11] === 2 ? x * 2.54 : 0; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: be(i + 7, 2), h: be(i + 5, 2), dpi, mime: 'image/jpeg' }; i += 2 + n; } return null;
    }
    if (u[0] === 0x42 && u[1] === 0x4d) { const h = le(22, 4) | 0; return { w: le(18, 4), h: Math.abs(h), dpi: le(38, 4) * 0.0254, mime: 'image/bmp' }; }
    if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return { w: le(6, 2), h: le(8, 2), dpi: 0, mime: 'image/gif' };
    if (u[0] === 0x52 && u[8] === 0x57 && u[9] === 0x45) { const t = String.fromCharCode(u[12], u[13], u[14], u[15]); if (t === 'VP8X') return { w: le(24, 3) + 1, h: le(27, 3) + 1, dpi: 0, mime: 'image/webp' }; if (t === 'VP8 ') return { w: le(26, 2) & 16383, h: le(28, 2) & 16383, dpi: 0, mime: 'image/webp' }; const b = le(21, 4); return { w: (b & 16383) + 1, h: ((b >>> 14) & 16383) + 1, dpi: 0, mime: 'image/webp' }; }
    if ((u[0] === 0x49 && u[1] === 0x49 && u[2] === 42) || (u[0] === 0x4d && u[1] === 0x4d && u[3] === 42)) { const t = tags(u); return t ? { w: t.n(256), h: t.n(257), dpi: t.n(282) * (t.n(296, 2) === 3 ? 2.54 : 1) || 0, mime: 'image/tiff' } : null; }
    return null;
  }
  /* TIFF: không nén, PackBits, LZW; 1/8 bit xám, bảng màu, RGB(A) 8 bit, theo dải. Loại khác (CCITT, JPEG, ô vuông): chỉ hiện khung và tên tệp */
  function tags(u) {
    const L = u[0] === 0x49, r = (i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + (u[L ? i + n - 1 - k : i + k] || 0); return v; }, o = r(4, 4), c = r(o, 2), T = new Map(); if (!(o > 7) || o + 2 + c * 12 > u.length) return null;
    const SZ = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
    for (let i = 0; i < c; i++) { const a = o + 2 + i * 12, t = r(a + 2, 2), n = r(a + 4, 4), z = SZ[t] || 1, b = z * n <= 4 ? a + 8 : r(a + 8, 4); if (n > 1e6 || b + z * n > u.length) continue; const v = []; for (let k = 0; k < n; k++) v.push(t === 5 ? r(b + k * 8, 4) / (r(b + k * 8 + 4, 4) || 1) : r(b + k * z, z)); T.set(r(a, 2), v); }
    return { all: (k) => T.get(k) || [], n: (k, d = 0) => (T.has(k) ? T.get(k)[0] : d) };
  }
  function unlzw(s, need) {
    const out = new Uint8Array(need); let n = 0, bits = 9, acc = 0, nb = 0, prev = null, next = 258; const tb = new Array(4096); for (let i = 0; i < 256; i++) tb[i] = [i];
    for (let i = 0; ;) { while (nb < bits) { if (i >= s.length) return out; acc = ((acc << 8) | s[i++]) >>> 0; nb += 8; } const c = (acc >>> (nb - bits)) & ((1 << bits) - 1); nb -= bits; acc &= (1 << nb) - 1; if (c === 257) return out; if (c === 256) { bits = 9; next = 258; prev = null; continue; } const w = c < next && (c < 256 || c >= 258) ? tb[c] : prev && prev.concat(prev[0]); if (!w) return out; for (const b of w) if (n < need) out[n++] = b; if (prev && next < 4096) tb[next++] = prev.concat(w[0]); prev = w; if (next >= 2047) bits = 12; else if (next >= 1023) bits = 11; else if (next >= 511) bits = 10; else bits = 9; }
  }
  function tiff(u) {
    const t = tags(u); if (!t) return null; const w = t.n(256), h = t.n(257), bps = t.n(258, 1), spp = t.n(277, 1), cmp = t.n(259, 1), ph = t.n(262, 1), rps = Math.min(t.n(278, h), h), O = t.all(273), C = t.all(279), cm = t.all(320), pred = t.n(317, 1);
    if (!(w > 0 && h > 0 && w * h <= 1e8) || !O.length || t.n(284, 1) !== 1 || !(cmp === 1 || cmp === 5 || cmp === 32773) || !(bps === 8 || (bps === 1 && spp === 1)) || ph > 3) return null;
    const row = Math.ceil((w * spp * bps) / 8), rgba = new Uint8ClampedArray(w * h * 4);
    for (let s = 0; s < O.length; s++) {
      const y0 = s * rps, rows = Math.min(rps, h - y0); if (rows <= 0) break; const raw = u.subarray(O[s], O[s] + (C[s] || u.length)), need = row * rows; let d = raw;
      if (cmp === 5) d = unlzw(raw, need); else if (cmp === 32773) { d = new Uint8Array(need); let n = 0; for (let i = 0; i < raw.length && n < need;) { const c = raw[i++]; if (c < 128) { for (let k = 0; k <= c && n < need; k++) d[n++] = raw[i++]; } else if (c > 128) { const v = raw[i++]; for (let k = 0; k < 257 - c && n < need; k++) d[n++] = v; } } }
      if (pred === 2 && bps === 8) for (let y = 0; y < rows; y++) for (let x = spp; x < row; x++) d[y * row + x] = (d[y * row + x] + d[y * row + x - spp]) & 255;
      for (let y = 0; y < rows; y++) for (let x = 0; x < w; x++) {
        const o = ((y0 + y) * w + x) * 4; let r, g, b, a = 255; if (bps === 1) { const v = (d[y * row + (x >> 3)] >> (7 - (x & 7))) & 1; r = g = b = (ph === 0 ? !v : v) ? 255 : 0; if (ph === 3) { r = cm[v] >> 8; g = cm[2 + v] >> 8; b = cm[4 + v] >> 8; } }
        else { const i = y * row + x * spp, v = d[i]; if (ph === 2) { r = v; g = d[i + 1]; b = d[i + 2]; if (spp > 3) a = d[i + 3]; } else if (ph === 3) { r = cm[v] >> 8; g = cm[256 + v] >> 8; b = cm[512 + v] >> 8; } else r = g = b = ph === 0 ? 255 - v : v; }
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
      }
    }
    return { w, h, rgba };
  }

  /* ---------- đọc bản ghi IMAGE + IMAGEDEF ---------- */
  function fromRec(rec, def) {
    const one = (c, d) => { const q = rec.g.find((x) => x[0] === c); const v = q ? parseFloat(q[1]) : NaN; return isFinite(v) ? v : d; }, P = (c) => ({ x: one(c, 0), y: one(c + 10, 0) });
    const e = { type: 'image', p: P(10), u: P(11), v: P(12), px: { x: one(13, 1), y: one(23, 1) }, path: def ? def.path : '', fl: one(70, 7), br: one(281, 50), cn: one(282, 50), fd: one(283, 0) };
    if (!(e.px.x > 0 && e.px.y > 0) || ![e.p, e.u, e.v].every((q) => isFinite(q.x) && isFinite(q.y)) || Math.abs(e.u.x * e.v.y - e.u.y * e.v.x) < 1e-30) return null;
    { const z = [one(30, 0), one(31, 0), one(32, 0)]; if (Math.abs(z[1]) + Math.abs(z[2]) > 1e-12) { e.z3 = z; const c = [z[0], z[0] + z[1] * e.px.x, z[0] + z[2] * e.px.y, z[0] + z[1] * e.px.x + z[2] * e.px.y]; e.zr = [Math.min(...c), Math.max(...c)]; } else if (Math.abs(z[0]) > 1e-9) e.zr = [z[0], z[0]]; }
    if (def) { if (def.ps) e.ps = def.ps; if (def.un) e.un = def.un; }
    const xs = rec.g.filter((x) => x[0] === 14), ys = rec.g.filter((x) => x[0] === 24), L = xs.map((q, i) => ({ x: +q[1], y: ys[i] ? +ys[i][1] : 0 })); if (L.length > 3 && Math.abs(L[0].x - L[L.length - 1].x) < 1e-9 && Math.abs(L[0].y - L[L.length - 1].y) < 1e-9) L.pop();
    const all = L.length === 2 && Math.abs(L[0].x + 0.5) < 1e-6 && Math.abs(L[0].y + 0.5) < 1e-6 && Math.abs(L[1].x - e.px.x + 0.5) < 1e-6 && Math.abs(L[1].y - e.px.y + 0.5) < 1e-6; // cả khung: không cắt
    if (L.length >= 2 && !all) { e.clip = L; e.con = one(280, 0) ? 1 : 0; if (one(290, 0)) e.inv = 1; } return e;
  }
  const defOf = (g) => { const v = (c) => { const q = g.find((x) => x[0] === c); return q ? q[1] : null; }, n = (c) => parseFloat(v(c)); return { path: String(v(1) || '').trim(), ps: n(11) > 0 && n(21) > 0 ? [n(11), n(21)] : null, un: parseInt(v(281), 10) || 0, px: { x: n(10), y: n(20) } }; };

  /* ---------- gắn vào hệ thống đối tượng ---------- */
  const b2 = Object.assign({}, E), is = (e) => e.type === 'image', loop = (e) => { const o = polys(e); return o.map((P) => [...P.map((q) => G.copy(q)), G.copy(P[0])]); };
  E.tess = (e, doc) => (is(e) ? loop(e) : b2.tess(e, doc));
  E.bbox = (e, doc) => { if (!is(e)) return b2.bbox(e, doc); const b = G.bboxEmpty(); for (const P of polys(e)) for (const q of P) G.bboxAdd(b, q); return b; };
  E.prims = (e, doc) => (is(e) ? loop(e).flatMap((P) => P.slice(1).map((q, i) => ({ k: 'L', a: P[i], b: q }))) : b2.prims(e, doc));
  E.hitDist = (e, p, doc) => { if (!is(e)) return b2.hitDist(e, p, doc); let d = Infinity; for (const P of loop(e)) for (let i = 1; i < P.length; i++) d = Math.min(d, G.distToSeg(p, P[i - 1], P[i])); return d; };
  E.snapPts = (e, doc) => { if (!is(e)) return b2.snapPts(e, doc); const P = outline(e); return { end: P, mid: P.map((q, i) => G.mid(q, P[(i + 1) % P.length])), cen: [at(e, e.px.x / 2, e.px.y / 2)], qua: [], node: [], ins: [G.copy(e.p)] }; };
  E.grips = (e, doc) => { if (!is(e)) return b2.grips(e, doc); const b = E.bbox(e, doc); return [...outline(e), { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }]; };
  E.moveGrip = (e, i, p, doc) => {
    if (!is(e)) return b2.moveGrip(e, i, p, doc); const g = E.grips(e, doc), n = g.length - 1; if (i === n) { e.p = G.add(e.p, G.sub(p, g[n])); return e; }
    if (isClip(e)) { const q = toPx(e, p); if (e.clip.length === 2) { const [a, b] = e.clip.map((x) => ({ x: x.x, y: x.y })); if (i === 0 || i === 3) a.x = q.x; else b.x = q.x; if (i < 2) a.y = q.y; else b.y = q.y; if (Math.abs(a.x - b.x) > 1e-6 && Math.abs(a.y - b.y) > 1e-6) e.clip = [{ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }]; } else e.clip = e.clip.map((x, k) => (k === i ? q : x)); return e; }
    const o = g[(i + 2) % 4], d0 = G.sub(g[i], o), k = G.dot(G.sub(p, o), d0) / G.dot(d0, d0); if (!(k > 1e-6)) return e; return E.transform(e, [k, 0, 0, k, o.x * (1 - k), o.y * (1 - k)]); // kéo góc: phóng đều quanh góc đối diện
  };
  E.transform = (e, m) => { if (!is(e)) return b2.transform(e, m); e.p = M.apply(m, e.p); e.u = M.vec(m, e.u); e.v = M.vec(m, e.v); return e; };
  E.explode = (e, doc) => (is(e) ? [] : b2.explode(e, doc));
  /** Phần ảnh nghiêng theo Z nằm giữa hai cao độ lo…hi (z3 = [cao độ gốc, tăng theo u, theo v]): đa giác cắt mới; null: không còn gì */
  function cutZ(e, lo, hi) {
    let P = (isClip(e) && !e.inv ? cpts(e) : [{ x: -0.5, y: -0.5 }, { x: e.px.x - 0.5, y: -0.5 }, { x: e.px.x - 0.5, y: e.px.y - 0.5 }, { x: -0.5, y: e.px.y - 0.5 }]).map((q) => ({ x: q.x, y: q.y })); const z = (q) => e.z3[0] + e.z3[1] * (q.x + 0.5) + e.z3[2] * (e.px.y - q.y - 0.5);
    for (const f of [(q) => z(q) - lo, (q) => hi - z(q)]) { const o = []; P.forEach((q, i) => { const r = P[(i + 1) % P.length], a = f(q), b = f(r); if (a >= 0) o.push(q); if (a >= 0 !== b >= 0 && isFinite(a) && isFinite(b)) { const t = a / (a - b); o.push({ x: q.x + (r.x - q.x) * t, y: q.y + (r.y - q.y) * t }); } }); P = o; if (P.length < 3) return null; }
    const o = Object.assign({}, e, { clip: P, con: 1 }); if (isClip(e) && e.inv) delete o.inv; return o;
  }
  E.TYPE_NAMES.image = 'Ảnh gắn ngoài';

  /** Sáng, tương phản (0…100, 50: nguyên bản) → bộ lọc CSS (gần đúng như AutoCAD) */
  const filterOf = (e) => { const a = [], b = e.br == null ? 50 : e.br, c = e.cn == null ? 50 : e.cn; if (b !== 50) a.push(`brightness(${+(b / 50).toFixed(3)})`); if (c !== 50) a.push(`contrast(${+(c / 50).toFixed(3)})`); return a.join(' '); };
  const nameOf = (p) => String(p || '').split(/[\\/]/).pop();
  /** Mọi ảnh trong bản vẽ (kể cả trong khối), theo đường dẫn → { path, n, r } */
  function list(doc) { const m = new Map(); const go = (L) => { for (const e of L || []) if (is(e)) { const k = String(e.path).toUpperCase(), q = m.get(k); if (q) q.es.push(e); else m.set(k, { path: e.path, es: [e] }); } }; go(doc.model); for (const l of doc.layouts || []) go(l.ents); for (const b of Object.values(doc.blocks || {})) if (b && !b.xref) go(b.ents); return [...m.values()]; }
  /** Bản vẽ chuyển sang thư mục khác: tính lại đường dẫn tương đối của ảnh. Trả về [[đối tượng, đường dẫn cũ]…] để trả lại khi lưu hỏng */
  function rebase(doc, to) {
    const X = CAD.Xref, out = []; for (const q of list(doc)) { if (!X.isRel(q.path)) continue; const r = store.get(keyOf(q.path, doc)); if (!r || r.st !== 'ok' || !r.at) continue; const n = X.relPath(to, r.at) || r.at; if (n !== q.path) for (const e of q.es) { out.push([e, e.path]); e.path = n; } }
    if (out.length) doc.blockVer = (doc.blockVer || 0) + 1; return out;
  }
  /** Bản vẽ vừa đổi đường dẫn (lưu thành tệp khác): chuyển ảnh đã nạp sang khoá mới, khỏi đọc lại */
  function moved(doc, from) { const old = { filePath: from }; for (const q of list(doc)) { const k = keyOf(q.path, doc); if (store.has(k)) continue; const r = [...store.values()].find((x) => x.st === 'ok' && x.at && nameOf(x.at).toUpperCase() === nameOf(q.path).toUpperCase()) || store.get(keyOf(q.path, old)); if (r && r.st === 'ok') store.set(k, r); } }
  /** Cỡ một điểm ảnh (mm) theo độ phân giải ghi trong tệp; không ghi: 96 điểm/inch */
  const mmPx = (info) => 25.4 / (info && info.dpi > 1 ? info.dpi : 96);
  /** Cỡ (đơn vị bản vẽ), góc của ảnh */
  const dims = (e) => ({ w: G.len(e.u) * e.px.x, h: G.len(e.v) * e.px.y, rot: Math.atan2(e.u.y, e.u.x) });
  /** Ảnh có che đối tượng đứng trước nó trong danh sách L không (ord: thứ tự, box: khung bao). Không: ảnh lót dưới cùng, vẽ như mặt cắt */
  function isTop(e, d, L, ord, box) { const b = box(e), i0 = ord(e), c = L.length >= CAD.Spatial.MIN && (L === d.model || L === d.entities) ? CAD.Spatial.query(d, L, b) : L; for (const x of c) { if (ord(x) >= i0 || !d.isVisible(x)) continue; const q = box(x); if (q.maxx <= b.minx || q.minx >= b.maxx || q.maxy <= b.miny || q.miny >= b.maxy) continue; if (is(x) && !isTop(x, d, L, ord, box)) continue; return true; } return false; }

  CAD.Image = { rebase, moved, mmPx, EXT, filterOf, cutZ, at, outline, polys, full, isClip, toPx, frameOf, get, put, forget, urlOf, sizeOf, tiff, fromRec, defOf, nameOf, list, dims, isTop, setLoader(f, done) { loader = f; onLoaded = done; } };
})(globalThis.CAD = globalThis.CAD || {});
