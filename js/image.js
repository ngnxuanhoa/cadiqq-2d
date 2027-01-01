/* CADIQQ — ảnh gắn ngoài (IMAGE): khung ảnh nằm trong bản vẽ, tệp ảnh nằm ngoài (nạp nền theo đường dẫn, giống bản vẽ tham chiếu).
 * Đối tượng: { type: 'image', p: góc dưới trái, u, v: véc-tơ một điểm ảnh theo ngang / đứng, px: { x, y } số điểm ảnh, path, clip: [điểm ảnh, gốc trên trái, tâm điểm ảnh = số nguyên],
 *   ct: 1 chữ nhật / 2 đa giác, con: đường cắt đang bật, inv: ẩn phía trong, fl: cờ hiện (mã 70), br, ct0, fd: sáng, tương phản, mờ; ps: cỡ một điểm ảnh (mm), un: đơn vị độ phân giải }.
 * PDF gắn ngoài cùng kiểu đối tượng, thêm pg: tên trang; px: cỡ trang (điểm, 1/72 inch); ct: tương phản (100: nguyên bản), mono: đơn sắc, adj: đổi màu theo nền, sz: tỉ lệ theo Z; lo: tên các lớp trong PDF đang tắt, ln: lớp tệp tắt sẵn mà bật lên.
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
  /* ---------- PDF ---------- */
  let pdfN = 0, again = null; const isPdf = (d) => { const n = Math.min(1024, d.length - 4); for (let i = 0; i < n; i++) if (d[i] === 0x25 && d[i + 1] === 0x50 && d[i + 2] === 0x44 && d[i + 3] === 0x46) return true; return false; };
  /** Số thứ tự (từ 0) của trang đối tượng dùng */
  const pageOf = (e, r) => Math.max(0, Math.min((r.pdf ? r.pdf.n : 1) - 1, (parseInt(e.pg, 10) || 1) - 1));
  /** Tệp bản vẽ không ghi cỡ trang: có tệp PDF rồi thì đặt lại cỡ khung, giữ nguyên đường cắt so với góc dưới trái */
  function fit(e, r) { const s = r.pdf.sz[pageOf(e, r)], d = s[1] - e.px.y; if (s[0] === e.px.x && !d) return false; if (e.clip && d) e.clip = e.clip.map((q) => ({ x: q.x, y: q.y + d })); e.px = { x: s[0], y: s[1] }; return true; }
  /* Lớp trong PDF: AutoCAD (ULAYERS) ghi tên từng lớp đang tắt ở XDATA này, mã 1000 */
  const LAYAPP = 'AdeskUnderlayLayerOverrideData';
  /** Lựa chọn lớp của đối tượng, dạng gửi cho bộ đọc PDF ('' : theo tệp) */
  const layOf = (e) => (e.lo || []).map((n) => '0' + n).concat((e.ln || []).map((n) => '1' + n)).sort().join('\n');
  /** Các lớp của tệp PDF và trạng thái ở đối tượng này: [{ n, on }] */
  function layers(e, doc) { const r = get(e, doc), m = new Map(); for (const l of (r.pdf && r.pdf.lay) || []) if (!m.has(l.n) || l.on) m.set(l.n, l.on); return [...m].map(([n, on]) => ({ n, def: on, on: (e.lo || []).includes(n) ? false : (e.ln || []).includes(n) ? true : on })); }
  /** Đặt các lớp hiện (tập tên) cho đối tượng; tên lạ có sẵn trong tệp bản vẽ thì giữ */
  function setLayers(e, doc, on) { const L = layers(e, doc), nm = new Set(L.map((l) => l.n)), lo = (e.lo || []).filter((n) => !nm.has(n)), ln = (e.ln || []).filter((n) => !nm.has(n)); for (const l of L) if (on.has(l.n) !== l.def) (l.def ? lo : ln).push(l.n); if (lo.length) e.lo = lo; else delete e.lo; if (ln.length) e.ln = ln; else delete e.ln; return e; }
  /** PDFUNDERLAY + PDFDEFINITION → đối tượng. Một đơn vị của PDF gắn ngoài là 1 inch trên trang */
  function fromPdf(rec, def) {
    if (!def || !def.path) return null; const one = (c, d) => { const q = rec.g.find((x) => x[0] === c), v = q ? parseFloat(q[1]) : NaN; return isFinite(v) ? v : d; };
    const O = CAD.Curves.tilt.frame({ x: one(210, 0), y: one(220, 0), z: one(230, 1) }) || (one(230, 1) < 0 ? { ax: { x: -1, y: 0, z: 0 }, ay: { x: 0, y: 1, z: 0 }, n: { x: 0, y: 0, z: -1 } } : { ax: { x: 1, y: 0, z: 0 }, ay: { x: 0, y: 1, z: 0 }, n: { x: 0, y: 0, z: 1 } }), z = one(30, 0), a = G.rad(one(50, 0)), c = Math.cos(a), s = Math.sin(a), sx = one(41, 1) / 72, sy = one(42, 1) / 72, W = (x, y, z) => ({ x: O.ax.x * x + O.ay.x * y + O.n.x * z, y: O.ax.y * x + O.ay.y * y + O.n.y * z, z: O.ax.z * x + O.ay.z * y + O.n.z * z }), p = W(one(10, 0), one(20, 0), z), u = W(c * sx, s * sx, 0), v = W(-s * sy, c * sy, 0);
    if (![p, u, v].every((q) => isFinite(q.x) && isFinite(q.y)) || Math.abs(u.x * v.y - u.y * v.x) < 1e-30) return null;
    const xs = rec.g.filter((x) => x[0] === 11), ys = rec.g.filter((x) => x[0] === 21), L = xs.map((q, i) => ({ x: +q[1], y: ys[i] ? +ys[i][1] : 0 })); if (L.length > 3 && L[0].x === L[L.length - 1].x && L[0].y === L[L.length - 1].y) L.pop();
    let H = 792, w = 612; for (const q of L) { H = Math.max(H, q.y * 72); w = Math.max(w, q.x * 72); } const f = one(280, 2) | 0, e = { type: 'image', p: { x: p.x, y: p.y }, u: { x: u.x, y: u.y }, v: { x: v.x, y: v.y }, px: { x: w, y: H }, path: def.path, pg: def.pg, fl: f & 2 ? 9 : 8, ct: one(281, 100), fd: one(282, 0) }; if (def.ul) e.ul = 1;
    if (f & 4) e.mono = 1; if (f & 8) e.adj = 1; if (Math.abs(one(43, 1) - one(41, 1)) > 1e-9) e.sz = one(43, 1); if (Math.abs(u.z) + Math.abs(v.z) > 1e-12) e.z3 = [p.z, u.z, v.z]; else if (Math.abs(p.z) > 1e-9) e.zr = [p.z, p.z];
    if (L.length >= 2) { let Q = L.map((q) => ({ x: q.x * 72 - 0.5, y: H - q.y * 72 - 0.5 })); if (Q.length === 2) Q = [{ x: Math.min(Q[0].x, Q[1].x), y: Math.min(Q[0].y, Q[1].y) }, { x: Math.max(Q[0].x, Q[1].x), y: Math.max(Q[0].y, Q[1].y) }]; e.clip = Q; e.con = f & 1; if (f & 16) e.inv = 1; }
    { let on = false; const o = []; for (const [c, v] of rec.g) if (c === 1001) on = String(v).trim().toUpperCase() === LAYAPP.toUpperCase(); else if (on && c === 1000 && String(v) && !o.includes(String(v))) o.push(String(v)); if (o.length) e.lo = o; } return e;
  }
  /** Đối tượng → các trị ghi vào PDFUNDERLAY (soi gương: pháp tuyến ngược) */
  function toPdf(e) {
    const D = e.u.x * e.v.y - e.u.y * e.v.x, m = D < 0, l = G.len(e.u), a = Math.atan2(e.u.y, e.u.x), sx = l * 72, sy = Math.abs(D) / l * 72; let c = e.clip ? e.clip.map((q) => ({ x: (q.x + 0.5) / 72, y: (e.px.y - q.y - 0.5) / 72 })) : []; if (c.length === 2) c = [{ x: c[0].x, y: c[1].y }, { x: c[1].x, y: c[0].y }];
    return { p: m ? { x: -e.p.x, y: e.p.y } : e.p, nz: m ? -1 : 1, rot: G.normAng(m ? Math.PI - a : a), sx, sy, sz: e.sz || sx, fl: (e.con && c.length ? 1 : 0) | (e.fl == null || e.fl & 1 ? 2 : 0) | (e.mono ? 4 : 0) | (e.adj ? 8 : 0) | (e.inv && c.length ? 16 : 0), ct: Math.round(e.ct == null ? 100 : e.ct), fd: Math.round(e.fd || 0), clip: c };
  }
  const BASE = 2048, dark = (c) => { const m = /^#(..)(..)(..)/.exec(c || ''); return !!m && parseInt(m[1], 16) * 0.299 + parseInt(m[2], 16) * 0.587 + parseInt(m[3], 16) * 0.114 < 100; };
  /** Các mảnh ảnh của trang PDF cho lần vẽ này: [{ img, x0, y0, x1, y1 }] (điểm trên trang, y lên), mảnh nét hơn đứng sau. c: phép biến đổi hiện hành là toạ độ bản vẽ; thiếu độ nét thì nhờ luồng nền vẽ thêm rồi gọi lại */
  function tiles(e, r, c, bg) {
    const pg = pageOf(e, r), look = { mono: !!e.mono, inv: !!(e.adj && dark(bg)) }, lay = layOf(e), k = pg + (look.mono ? 'm' : '') + (look.inv ? 'i' : '') + '\x01' + lay; let s = r.v.get(k); if (!s) { if (r.v.size > 24) r.v.delete(r.v.keys().next().value); r.v.set(k, s = { hi: [], wait: 0 }); }
    const W = e.px.x, H = e.px.y, m = c.getTransform(), T = [m.a * e.u.x + m.c * e.u.y, m.b * e.u.x + m.d * e.u.y, m.a * e.v.x + m.c * e.v.y, m.b * e.v.x + m.d * e.v.y, m.a * e.p.x + m.c * e.p.y + m.e, m.b * e.p.x + m.d * e.p.y + m.f], D = T[0] * T[3] - T[1] * T[2], sc = Math.max(Math.hypot(T[0], T[1]), Math.hypot(T[2], T[3])), b0 = Math.min(BASE / Math.max(W, H), 8);
    const go = (q, done) => { s.wait++; CAD.Media.pdf.render(r.key, r.bytes, Object.assign({ page: pg, look, lay }, q)).then((v) => { s.wait--; if (v && v.gone) return; if (v && v.img) { if (v.bad) r.lost = v.bad; done(v.img); } else s.err = 1; if (again) again(); }); };
    if (!s.base) { if (!s.wait && !s.err) go({ x0: 0, y1: H, w: Math.max(1, Math.ceil(W * b0)), h: Math.max(1, Math.ceil(H * b0)), sc: b0 }, (img) => { s.base = { img, x0: 0, y0: H - img.height / b0, x1: img.width / b0, y1: H }; s.mip = [s.base]; }); return []; }
    if (sc < b0 / 2) { // thu nhỏ: dùng bản đã giảm dần một nửa cho nét mảnh khỏi đứt
      let i = 0; while (sc < b0 / Math.pow(2, i + 1) && i < 7) { i++; if (!s.mip[i]) { const p = s.mip[i - 1], w = Math.ceil(p.img.width / 2), h = Math.ceil(p.img.height / 2); if (w < 8 || h < 8) { i--; break; } const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(p.img, 0, 0, p.img.width / 2, p.img.height / 2); const k = b0 / Math.pow(2, i); s.mip[i] = { img: cv, x0: 0, y0: H - h / k, x1: w / k, y1: H }; } } return [s.mip[i]];
    }
    if (sc <= b0 * 1.15 || !(Math.abs(D) > 0)) return [s.base];
    const CW = c.canvas.width, CH = c.canvas.height, X = [], Y = []; for (const [x, y] of [[0, 0], [CW, 0], [CW, CH], [0, CH]]) { const a = x - T[4], b = y - T[5]; X.push((a * T[3] - b * T[2]) / D); Y.push((b * T[0] - a * T[1]) / D); }
    let x0 = Math.max(0, Math.min(...X)), x1 = Math.min(W, Math.max(...X)), y0 = Math.max(0, Math.min(...Y)), y1 = Math.min(H, Math.max(...Y)); if (isClip(e) && !e.inv) { const q = cpts(e); x0 = Math.max(x0, Math.min(...q.map((p) => p.x)) + 0.5); x1 = Math.min(x1, Math.max(...q.map((p) => p.x)) + 0.5); y0 = Math.max(y0, H - 0.5 - Math.max(...q.map((p) => p.y))); y1 = Math.min(y1, H - 0.5 - Math.min(...q.map((p) => p.y))); }
    if (!(x1 > x0 && y1 > y0)) return [s.base]; const inside = (t) => t.x0 <= x0 + 1e-6 && t.x1 >= x1 - 1e-6 && t.y0 <= y0 + 1e-6 && t.y1 >= y1 - 1e-6;
    const best = s.hi.filter((t) => t.x0 < x1 && t.x1 > x0 && t.y0 < y1 && t.y1 > y0).sort((p, q) => (inside(q) - inside(p)) || q.sc - p.sc)[0], good = best && inside(best) && best.sc >= sc * 0.87;
    if (!good) { clearTimeout(s.t); s.t = setTimeout(() => {
      if (s.wait) { if (again) again(); return; } const mx = (x1 - x0) * 0.2, my = (y1 - y0) * 0.2; let a0 = Math.max(0, x0 - mx), a1 = Math.min(W, x1 + mx), c0 = Math.max(0, y0 - my), c1 = Math.min(H, y1 + my), k = sc; const lim = Math.sqrt(3e7 / ((a1 - a0) * (c1 - c0) * k * k)), lm = 8192 / (Math.max(a1 - a0, c1 - c0) * k); k *= Math.min(1, lim, lm); if (k <= b0 * 1.05 || s.hi.some((t) => inside(t) && t.sc >= k * 0.87)) return;
      go({ x0: a0, y1: c1, w: Math.max(1, Math.ceil((a1 - a0) * k)), h: Math.max(1, Math.ceil((c1 - c0) * k)), sc: k }, (img) => { s.hi.unshift({ img, sc: k, x0: a0, x1: a0 + img.width / k, y1: c1, y0: c1 - img.height / k }); for (const t of s.hi.splice(3)) if (t.img.close) t.img.close(); });
    }, 90); }
    return best ? [s.base, best] : [s.base];
  }
  /** Nét của PDF cắt khung box (toạ độ bản vẽ) → các đối tượng line, arc, circle, ellipse, spline, cho bắt điểm. Lần đầu nhờ luồng nền đọc nên chưa có gì */
  function pdfNear(e, box, doc) {
    if (e.pg == null || !(e.fl == null || e.fl & 1)) return []; const r = get(e, doc); if (r.st !== 'ok' || !r.pdf) return []; const lay = layOf(e), k = pageOf(e, r) + '\x01' + lay; if (!r.sg) r.sg = new Map();
    if (!r.sg.has(k)) { r.sg.set(k, null); CAD.Media.pdf.segs(r.key, r.bytes, pageOf(e, r), lay).then((s) => { if (s && s.gone) r.sg.delete(k); else r.sg.set(k, s || [[], [], []]); }); } const SG = r.sg.get(k); if (!SG) return []; const [S, AR, CU] = SG;
    const D = e.u.x * e.v.y - e.u.y * e.v.x, X = [], Y = []; for (const x of [box.minx, box.maxx]) for (const y of [box.miny, box.maxy]) { const a = x - e.p.x, b = y - e.p.y; X.push((a * e.v.y - b * e.v.x) / D); Y.push((b * e.u.x - a * e.u.y) / D); }
    const x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), out = [], cl = isClip(e) ? { P: outline(e), inv: !!e.inv } : null; if (cl && !CAD.XClip.keeps(cl, { x: (box.minx + box.maxx) / 2, y: (box.miny + box.maxy) / 2 })) return out;
    for (let i = 0; i < S.length && out.length < 400; i += 4) {
      const a = S[i], b = S[i + 1], c = S[i + 2], d = S[i + 3]; if ((a < x0 && c < x0) || (a > x1 && c > x1) || (b < y0 && d < y0) || (b > y1 && d > y1)) continue;
      const dx = c - a, dy = d - b, s1 = dx * (y0 - b) - dy * (x0 - a), s2 = dx * (y0 - b) - dy * (x1 - a), s3 = dx * (y1 - b) - dy * (x0 - a), s4 = dx * (y1 - b) - dy * (x1 - a); if ((s1 > 0 && s2 > 0 && s3 > 0 && s4 > 0) || (s1 < 0 && s2 < 0 && s3 < 0 && s4 < 0)) continue; // cả khung nằm một phía
      out.push({ type: 'line', layer: e.layer, p1: at(e, a, b), p2: at(e, c, d) });
    }
    const m = [e.u.x, e.u.y, e.v.x, e.v.y, e.p.x, e.p.y], put = (o) => { o.layer = e.layer; out.push(CAD.Curves.affine(o, m, true)); };
    for (let i = 0; i < AR.length && out.length < 500; i += 5) { // cung: khung phải chạm vành tròn
      const X = AR[i], Y = AR[i + 1], R = AR[i + 2], nx = Math.max(x0 - X, 0, X - x1), ny = Math.max(y0 - Y, 0, Y - y1), fx = Math.max(Math.abs(x0 - X), Math.abs(x1 - X)), fy = Math.max(Math.abs(y0 - Y), Math.abs(y1 - Y)), w = Math.hypot(x1 - x0, y1 - y0); if (nx * nx + ny * ny > R * R || (fx + w) * (fx + w) + (fy + w) * (fy + w) < R * R) continue; // rộng thêm một khung: chạm gần vẫn bắt được tâm
      const s = AR[i + 4]; if (s > 6.283) put({ type: 'circle', c: { x: X, y: Y }, r: R }); else put({ type: 'arc', c: { x: X, y: Y }, r: R, a1: G.normAng(AR[i + 3]), a2: G.normAng(AR[i + 3] + s) });
    }
    for (let i = 0; i < CU.length && out.length < 600; i += 8) {
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let j = i; j < i + 8; j += 2) { a = Math.min(a, CU[j]); b = Math.max(b, CU[j]); c = Math.min(c, CU[j + 1]); d = Math.max(d, CU[j + 1]); } if (b < x0 || a > x1 || d < y0 || c > y1) continue;
      put({ type: 'spline', deg: 3, ctrl: [0, 2, 4, 6].map((j) => ({ x: CU[i + j], y: CU[i + j + 1] })), knots: [0, 0, 0, 0, 1, 1, 1, 1] });
    } return out;
  }
  /** Tương phản của PDF gắn ngoài (100: nguyên bản) → bộ lọc CSS */
  const pdfFilter = (e, bg) => { const k = e.ct == null ? 100 : Math.max(0, Math.min(100, e.ct)); void bg; return k < 100 ? `contrast(${k / 100})` : ''; };
  /** Nội dung SVG của trang để in (toạ độ điểm trên trang, y lên) */
  function pdfSvg(e, r, id) { const lay = layOf(e), k = pageOf(e, r) + (e.mono ? 'm' : '') + '\x01' + lay; if (!r.svg) r.svg = new Map(); if (!r.svg.has(k)) { if (r.svg.size > 3) r.svg.clear(); r.svg.set(k, CAD.Media.pdf.svg(r.bytes, pageOf(e, r), 'PDFID', { mono: !!e.mono }, lay, r.pw) || ''); } return r.svg.get(k).split('PDFID').join(id); }

  /* Gỡ tạm (Unload của AutoCAD): e.ul, chung cho mọi lần gắn của cùng tệp, cùng trang. Giữ liên kết, chỉ hiện khung, không đọc tệp */
  const OFF = { st: 'off' };
  function setUnload(doc, e, on) { const same = (x) => String(x.path).toUpperCase() === String(e.path).toUpperCase() && String(x.pg ?? '') === String(e.pg ?? ''); let n = 0; for (const q of list(doc)) for (const x of q.es) if (same(x) && !!x.ul !== !!on) { if (on) x.ul = 1; else delete x.ul; n++; } if (n) doc.blockVer = (doc.blockVer || 0) + 1; return n; }
  /** Ảnh của đối tượng: { st: 'wait' | 'ok' | 'miss' | 'bad' | 'off' (gỡ tạm), img, w, h, url() } */
  function get(e, doc) {
    if (e.ul) return OFF;
    doc = doc || CAD.curDoc; const k = keyOf(e.path, doc); let r = store.get(k); if (r) { if (e.pg != null && r.pdf) fit(e, r); return r; } r = { st: loader ? 'wait' : 'miss', path: e.path }; store.set(k, r);
    if (loader) Promise.resolve(loader(e.path, doc)).then((q) => (q && q.data && q.data.length ? decode(r, q) : Object.assign(r, { st: 'miss' })), () => Object.assign(r, { st: 'miss' })).then(() => { if (onLoaded) onLoaded(r, doc); });
    return r;
  }
  /* PDF có mật khẩu: các mật khẩu đã gõ chỉ nhớ trong phiên làm việc, không ghi vào bản vẽ hay ổ đĩa */
  const passes = new Set();
  async function tryPdf(r, pw) { const d = await CAD.Media.pdf.open(r.key, r.bytes, pw); if (!d || d.err) { r.st = 'bad'; r.pass = !!(d && d.err === 'pass'); return false; } r.pw = pw; r.pass = false; r.pdf = d; r.w = d.sz[0][0]; r.h = d.sz[0][1]; r.v = new Map(); r.st = 'ok'; return true; }
  /** Mở PDF đang khoá bằng mật khẩu vừa gõ; không có pw: thử các mật khẩu đã gõ trong phiên → mở được không */
  async function unlock(r, pw) { for (const p of pw ? [pw] : [...passes]) if (r.bytes && r.pass && await tryPdf(r, p)) { passes.add(p); break; } return r.st === 'ok'; }
  async function decode(r, q) {
    if (isPdf(q.data)) { const b = q.data instanceof Uint8Array ? q.data : new Uint8Array(q.data); r.at = q.path || ''; r.bytes = b; r.key = 'p' + ++pdfN; for (const pw of ['', ...passes]) if (await tryPdf(r, pw) || !r.pass) break; return r; }
    const u8 = q.data instanceof Uint8Array ? q.data : new Uint8Array(q.data), s = sizeOf(u8), mime = s ? s.mime : MIME[(/\.(\w+)$/.exec(q.name || q.path || r.path) || [])[1]] || 'image/png'; r.at = q.path || ''; r.bytes = u8; r.mime = mime; r.info = s;
    try {
      let img = null, D = null;
      if (s && s.mime === 'image/tiff') { const t = await CAD.Media.tiff(u8); if (t) { r.tif = true; r.bytes = null; r.bi = t.bi; img = t.img; } }
      else { img = await createImageBitmap(new Blob([u8], { type: mime })); if (s && s.bi) { r.bi = true; const c = new OffscreenCanvas(img.width, img.height).getContext('2d'); c.drawImage(img, 0, 0); D = c.getImageData(0, 0, img.width, img.height); } }
      if (D) { maskOf(D.data); img = await createImageBitmap(D); }
      if (!img) { r.st = 'bad'; return r; } r.img = img; r.w = img.width; r.h = img.height; r.st = 'ok';
    } catch (err) { r.st = 'bad'; }
    return r;
  }
  /** Ảnh hai màu 1 bit (bản quét): AutoCAD vẽ màu sẫm hơn bằng màu của đối tượng, màu kia là nền. Đổi điểm ảnh thành mặt nạ: đen, độ đục = phần màu sẫm */
  function maskOf(a) {
    const L = (i) => (a[i + 3] ? a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114 : 255); let lo = 255, hi = 0; for (let i = 0; i < a.length; i += 4) { const v = L(i); if (v < lo) lo = v; if (v > hi) hi = v; } const one = hi - lo < 1 ? (lo < 128 ? 255 : 0) : -1; // ảnh chỉ có một màu
    for (let i = 0; i < a.length; i += 4) { const v = L(i); a[i + 3] = one >= 0 ? one : Math.round(((hi - v) / (hi - lo)) * 255); a[i] = a[i + 1] = a[i + 2] = 0; } return a;
  }
  /** Tô màu col lên mặt nạ đang có trong c */
  const dye = (c, col) => { c.globalCompositeOperation = 'source-in'; c.fillStyle = col; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.globalCompositeOperation = 'source-over'; };
  /** Hình để vẽ bằng Canvas2D: ảnh hai màu thì tô theo màu đối tượng (nhớ vài màu gần nhất) */
  function pic(r, col) {
    if (!r.bi) return r.img; const m = r.dyed || (r.dyed = new Map()); let c = m.get(col); if (c) return c; c = document.createElement('canvas'); c.width = r.w; c.height = r.h; const x = c.getContext('2d'); x.drawImage(r.img, 0, 0); dye(x, col);
    if (m.size >= (r.w * r.h > 1.6e7 ? 1 : 6)) m.delete(m.keys().next().value); m.set(col, c); return c;
  }
  /** Ảnh hai màu không bật nền trong suốt: phần nền che hình bên dưới */
  const solidBg = (e, r) => !!(r.bi && !(e.fl & 8));
  /** Địa chỉ data: để nhúng vào SVG khi in / xuất. col: màu của ảnh hai màu */
  function urlOf(r, col) {
    if (r.st !== 'ok') return null; if (r.bi) { if (r.urlc !== col) { r.urlc = col; r.url = pic(r, col).toDataURL('image/png'); } return r.url; } if (r.url) return r.url;
    if (r.tif) { const c = document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d').drawImage(r.img, 0, 0); return (r.url = c.toDataURL('image/png')); }
    let s = ''; const u = r.bytes; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return (r.url = `data:${r.mime};base64,${btoa(s)}`);
  }
  /** Đưa sẵn tệp người dùng chọn vào kho */
  async function put(path, doc, q) { const r = { st: 'wait', path }; await decode(r, q); store.set(keyOf(path, doc), r); return r; }
  const forget = (doc, bad) => { const p = ((doc && doc.filePath) || '') + '\x01'; for (const [k, r] of [...store]) if (k.startsWith(p) && (!bad || (r.st !== 'ok' && r.st !== 'wait'))) { store.delete(k); if (r.key) CAD.Media.pdf.close(r.key); } };

  /** Cỡ ảnh, độ phân giải (điểm ảnh/inch; 0: không ghi) đọc từ đầu tệp */
  function sizeOf(u) {
    const be = (i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + (u[i + k] || 0); return v; }, le = (i, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + (u[i + k] || 0); return v; };
    if (u.length < 24) return null;
    if (u[0] === 0x89 && u[1] === 0x50) { let dpi = 0; for (let i = 8; i + 12 < u.length;) { const n = be(i, 4), t = String.fromCharCode(u[i + 4], u[i + 5], u[i + 6], u[i + 7]); if (t === 'pHYs' && u[i + 16] === 1) dpi = be(i + 8, 4) * 0.0254; if (t === 'IDAT') break; i += 12 + n; } return { w: be(16, 4), h: be(20, 4), dpi, mime: 'image/png', bi: u[24] === 1, al: u[25] === 4 || u[25] === 6 }; }
    if (u[0] === 0xff && u[1] === 0xd8) {
      let dpi = 0; for (let i = 2; i + 9 < u.length;) { if (u[i] !== 0xff) { i++; continue; } const m = u[i + 1]; if (m === 0xff || (m >= 0xd0 && m <= 0xd8) || m === 1) { i += m === 0xff ? 1 : 2; continue; } const n = be(i + 2, 2); if (m === 0xe0 && u[i + 4] === 0x4a) { const x = be(i + 12, 2); dpi = u[i + 11] === 1 ? x : u[i + 11] === 2 ? x * 2.54 : 0; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: be(i + 7, 2), h: be(i + 5, 2), dpi, mime: 'image/jpeg' }; i += 2 + n; } return null;
    }
    if (u[0] === 0x42 && u[1] === 0x4d) { const h = le(22, 4) | 0; return { w: le(18, 4), h: Math.abs(h), dpi: le(38, 4) * 0.0254, mime: 'image/bmp', bi: le(28, 2) === 1 }; }
    if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return { w: le(6, 2), h: le(8, 2), dpi: 0, mime: 'image/gif' };
    if (u[0] === 0x52 && u[8] === 0x57 && u[9] === 0x45) { const t = String.fromCharCode(u[12], u[13], u[14], u[15]); if (t === 'VP8X') return { w: le(24, 3) + 1, h: le(27, 3) + 1, dpi: 0, mime: 'image/webp' }; if (t === 'VP8 ') return { w: le(26, 2) & 16383, h: le(28, 2) & 16383, dpi: 0, mime: 'image/webp' }; const b = le(21, 4); return { w: (b & 16383) + 1, h: ((b >>> 14) & 16383) + 1, dpi: 0, mime: 'image/webp' }; }
    if ((u[0] === 0x49 && u[1] === 0x49 && u[2] === 42) || (u[0] === 0x4d && u[1] === 0x4d && u[3] === 42)) { const t = tags(u); return t ? { w: t.n(256), h: t.n(257), dpi: t.n(282) * (t.n(296, 2) === 3 ? 2.54 : 1) || 0, mime: 'image/tiff', al: t.n(277, 1) > 3 && t.n(338) > 0 } : null; }
    return null;
  }
  /* TIFF: ở đây chỉ đọc các thẻ (cỡ, độ phân giải); giải mã điểm ảnh ở Rust (js/media.js) */
  function tags(u) {
    const L = u[0] === 0x49, r = (i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + (u[L ? i + n - 1 - k : i + k] || 0); return v; }, o = r(4, 4), c = r(o, 2), T = new Map(); if (!(o > 7) || o + 2 + c * 12 > u.length) return null;
    const SZ = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
    for (let i = 0; i < c; i++) { const a = o + 2 + i * 12, t = r(a + 2, 2), n = r(a + 4, 4), z = SZ[t] || 1, b = z * n <= 4 ? a + 8 : r(a + 8, 4); if (n > 1e6 || b + z * n > u.length) continue; const v = []; for (let k = 0; k < n; k++) v.push(t === 5 ? r(b + k * 8, 4) / (r(b + k * 8 + 4, 4) || 1) : r(b + k * z, z)); T.set(r(a, 2), v); }
    return { all: (k) => T.get(k) || [], n: (k, d = 0) => (T.has(k) ? T.get(k)[0] : d) };
  }

  /* ---------- đọc bản ghi IMAGE + IMAGEDEF ---------- */
  function fromRec(rec, def) {
    const one = (c, d) => { const q = rec.g.find((x) => x[0] === c); const v = q ? parseFloat(q[1]) : NaN; return isFinite(v) ? v : d; }, P = (c) => ({ x: one(c, 0), y: one(c + 10, 0) });
    const e = { type: 'image', p: P(10), u: P(11), v: P(12), px: { x: one(13, 1), y: one(23, 1) }, path: def ? def.path : '', fl: one(70, 7), br: one(281, 50), cn: one(282, 50), fd: one(283, 0) };
    if (!(e.px.x > 0 && e.px.y > 0) || ![e.p, e.u, e.v].every((q) => isFinite(q.x) && isFinite(q.y)) || Math.abs(e.u.x * e.v.y - e.u.y * e.v.x) < 1e-30) return null;
    { const z = [one(30, 0), one(31, 0), one(32, 0)]; if (Math.abs(z[1]) + Math.abs(z[2]) > 1e-12) { e.z3 = z; const c = [z[0], z[0] + z[1] * e.px.x, z[0] + z[2] * e.px.y, z[0] + z[1] * e.px.x + z[2] * e.px.y]; e.zr = [Math.min(...c), Math.max(...c)]; } else if (Math.abs(z[0]) > 1e-9) e.zr = [z[0], z[0]]; }
    if (def) { if (def.ps) e.ps = def.ps; if (def.un) e.un = def.un; if (def.ul) e.ul = 1; }
    const xs = rec.g.filter((x) => x[0] === 14), ys = rec.g.filter((x) => x[0] === 24), L = xs.map((q, i) => ({ x: +q[1], y: ys[i] ? +ys[i][1] : 0 })); if (L.length > 3 && Math.abs(L[0].x - L[L.length - 1].x) < 1e-9 && Math.abs(L[0].y - L[L.length - 1].y) < 1e-9) L.pop();
    const all = L.length === 2 && Math.abs(L[0].x + 0.5) < 1e-6 && Math.abs(L[0].y + 0.5) < 1e-6 && Math.abs(L[1].x - e.px.x + 0.5) < 1e-6 && Math.abs(L[1].y - e.px.y + 0.5) < 1e-6; // cả khung: không cắt
    if (L.length >= 2 && !all) { e.clip = L; e.con = one(280, 0) ? 1 : 0; if (one(290, 0)) e.inv = 1; } return e;
  }
  const defOf = (g) => { const v = (c) => { const q = g.find((x) => x[0] === c); return q ? q[1] : null; }, n = (c) => parseFloat(v(c)); return { path: String(v(1) || '').trim(), ps: n(11) > 0 && n(21) > 0 ? [n(11), n(21)] : null, un: parseInt(v(281), 10) || 0, px: { x: n(10), y: n(20) }, ul: n(280) === 0 }; };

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
  const filterOf = (e) => { if (e.pg != null) return ''; const a = [], b = e.br == null ? 50 : e.br, c = e.cn == null ? 50 : e.cn; if (b !== 50) a.push(`brightness(${+(b / 50).toFixed(3)})`); if (c !== 50) a.push(`contrast(${+(c / 50).toFixed(3)})`); return a.join(' '); };
  const nameOf = (p) => String(p || '').split(/[\\/]/).pop();
  /** Mọi ảnh trong bản vẽ (kể cả trong khối), theo đường dẫn → { path, n, r } */
  function list(doc) { const m = new Map(); const go = (L) => { for (const e of L || []) if (is(e)) { const k = String(e.path).toUpperCase(), q = m.get(k); if (q) q.es.push(e); else m.set(k, { path: e.path, es: [e] }); } }; go(doc.model); for (const l of doc.layouts || []) go(l.ents); for (const b of Object.values(doc.blocks || {})) if (b && !b.xref) go(b.ents); for (const q of m.values()) q.es.sort((a, b) => (a.ul || 0) - (b.ul || 0)); return [...m.values()]; }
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

  /** Có ảnh nào của bản vẽ đã nạp (hoặc biết là thiếu) từ trước không */
  const known = (doc) => list(doc).some((q) => { const r = store.get(keyOf(q.path, doc)); return r && r.st !== 'wait'; });
  CAD.Image = { LAYAPP, layOf, layers, setLayers, pdfNear, fromPdf, toPdf, fit, tiles, pdfFilter, pdfSvg, isPdf, pageOf, known, rebase, moved, mmPx, EXT, filterOf, cutZ, at, outline, polys, full, isClip, toPx, frameOf, get, put, forget, unlock, setUnload, urlOf, pic, dye, solidBg, maskOf, sizeOf, fromRec, defOf, nameOf, list, dims, setLoader(f, done, redraw) { loader = f; onLoaded = done; again = redraw || null; } };
})(globalThis.CAD = globalThis.CAD || {});
