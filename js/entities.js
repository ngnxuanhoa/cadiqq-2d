/* CADIQQ - Đối tượng hình học (entity): nguyên thủy, bao, chọn, bắt điểm, grip, biến đổi, kích thước */
(function (CAD) {
  'use strict';
  const G = CAD.G;
  const E = {};

  /* ---------- Bảng màu ACI (AutoCAD Color Index) ---------- */
  const ACI = [];
  (function buildACI() {
    const base = ['#000000', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff', '#808080', '#c0c0c0'];
    for (let i = 0; i < 10; i++) ACI[i] = base[i];
    const hsv = (h, s, v) => {
      const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
      const hex = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
      return '#' + hex(f(5)) + hex(f(3)) + hex(f(1));
    };
    const vals = [1, 1, 0.8, 0.8, 0.6, 0.6, 0.5, 0.5, 0.3, 0.3];
    for (let i = 10; i < 250; i++) {
      const h = Math.floor((i - 10) / 10) * 15, sub = (i - 10) % 10;
      ACI[i] = hsv(h, sub % 2 === 0 ? 1 : 0.5, vals[sub]);
    }
    const grays = [0.2, 0.31, 0.41, 0.51, 0.75, 1];
    for (let i = 250; i < 256; i++) { const g = Math.round(grays[i - 250] * 255).toString(16).padStart(2, '0'); ACI[i] = '#' + g + g + g; }
  })();
  CAD.ACI = ACI;
  CAD.aciName = { 1: 'Đỏ', 2: 'Vàng', 3: 'Xanh lá', 4: 'Lục lam', 5: 'Xanh dương', 6: 'Tím', 7: 'Trắng/Đen', 8: 'Xám', 9: 'Xám nhạt' };

  /* ---------- Kiểu đường (mm, theo acadiso.lin) ---------- */
  CAD.LINETYPES = {
    CONTINUOUS: { desc: 'Liền ______', pat: [] },
    DASHED: { desc: 'Đứt __ __ __', pat: [12, -6] },
    HIDDEN: { desc: 'Khuất _ _ _ _', pat: [6, -3] },
    CENTER: { desc: 'Tâm ____ _ ____', pat: [32, -6, 6, -6] },
    PHANTOM: { desc: 'Ảo ____ _ _ ____', pat: [25, -5, 5, -5, 5, -5] },
    DASHDOT: { desc: 'Gạch chấm __ . __', pat: [12, -6, 0, -6] },
    DOT: { desc: 'Chấm . . . .', pat: [0, -6] },
    DIVIDE: { desc: 'Chia ___ . . ___', pat: [12, -6, 0, -6, 0, -6] },
    BORDER: { desc: 'Biên __ __ . __', pat: [12, -6, 12, -6, 0, -6] },
  };
  CAD.LINEWEIGHTS = [0, 0.05, 0.09, 0.13, 0.15, 0.18, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.53, 0.6, 0.7, 0.8, 0.9, 1.0, 1.06, 1.2, 1.4, 1.58, 2.0, 2.11];

  /* ---------- Ma trận affine [a b c d e f]: x' = a x + c y + e ; y' = b x + d y + f ---------- */
  const M = {
    apply: (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }),
    vec: (m, v) => ({ x: m[0] * v.x + m[2] * v.y, y: m[1] * v.x + m[3] * v.y }),
    det: (m) => m[0] * m[3] - m[1] * m[2],
    mul: (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]],
    translate: (dx, dy) => [1, 0, 0, 1, dx, dy],
    rotate: (c, a) => { const co = Math.cos(a), s = Math.sin(a); return [co, s, -s, co, c.x - co * c.x + s * c.y, c.y - s * c.x - co * c.y]; },
    scale: (c, k) => [k, 0, 0, k, c.x - k * c.x, c.y - k * c.y],
    mirror: (a, b) => {
      const d = G.norm(G.sub(b, a)); const xx = d.x * d.x - d.y * d.y, xy = 2 * d.x * d.y;
      const m = [xx, xy, xy, -xx, 0, 0]; const ap = M.apply(m, a);
      m[4] = a.x - ap.x; m[5] = a.y - ap.y; return m;
    },
  };
  CAD.M = M;

  /* ---------- Bộ đo chữ (được renderer thay bằng canvas thật) ---------- */
  CAD.measureText = CAD.measureText || ((s, h) => s.length * h * 0.62);
  E.TEXT_LS = 1.667;

  /** Bản sao sâu, cùng kết quả với JSON.parse(JSON.stringify(e)) cho dữ liệu đối tượng (số không hữu hạn → null, bỏ undefined/hàm),
   *  nhanh hơn nhiều lần (bung khối gọi cho mọi đối tượng con). Kiểu lạ (mảng định kiểu, có toJSON...) vẫn đi qua JSON. */
  const cloneV = (v) => {
    if (v === null) return null;
    const t = typeof v;
    if (t === 'number') return isFinite(v) ? v : null;
    if (t !== 'object') return t === 'string' || t === 'boolean' ? v : undefined;
    if (Array.isArray(v)) { const n = v.length, a = new Array(n); for (let i = 0; i < n; i++) { const x = cloneV(v[i]); a[i] = x === undefined ? null : x; } return a; }
    const P = Object.getPrototypeOf(v);
    if ((P !== Object.prototype && P !== null) || typeof v.toJSON === 'function') return JSON.parse(JSON.stringify(v));
    const o = {}; for (const k in v) { const x = cloneV(v[k]); if (x !== undefined) o[k] = x; } return o;
  };
  E.clone = (e) => { const t = typeof e; if (e === undefined || t === 'function' || t === 'symbol') return JSON.parse(JSON.stringify(e)); return cloneV(e); };

  /* ---------- Nguyên thủy: L (đoạn), A (cung), C (tròn) ---------- */
  E.plineSegs = (e) => {
    const out = []; const n = e.pts.length; const cnt = e.closed ? n : n - 1;
    for (let i = 0; i < cnt; i++) {
      const p = e.pts[i], q = e.pts[(i + 1) % n];
      if (G.eq(p, q, 1e-12)) continue;
      if (p.b && Math.abs(p.b) > 1e-9) { const a = G.bulgeArc(p, q, p.b); out.push({ k: 'A', c: a.c, r: a.r, a1: a.a1, a2: a.a2, i, p, q, b: p.b }); }
      else out.push({ k: 'L', a: { x: p.x, y: p.y }, b: { x: q.x, y: q.y }, i });
    }
    return out;
  };
  /* ---------- Đa tuyến có bề rộng ----------
     Đỉnh i mang sw / ew: bề rộng ở đầu / cuối cạnh đi từ đỉnh i (không có = 0, nét mảnh), như mã 40 / 41 của AutoCAD. */
  const wOf = (p) => { const s = p.sw > 0 ? p.sw : 0, w = p.ew > 0 ? p.ew : 0; return [s, w]; };
  /** Gán bề rộng cho một đỉnh (0: bỏ hẳn thuộc tính) */
  const setW = (p, s, w) => { if (s > 0) p.sw = s; else delete p.sw; if (w > 0) p.ew = w; else delete p.ew; return p; };
  const hasWidth = (e) => { if (e.type !== 'pline' || !e.pts) return false; const P = e.pts, n = e.closed ? P.length : P.length - 1; for (let i = 0; i < n; i++) if (P[i].sw > 0 || P[i].ew > 0) return true; return false; };
  /** Bề rộng chung của cả đa tuyến; null: các cạnh khác nhau */
  const globalW = (e) => { const n = e.closed ? e.pts.length : e.pts.length - 1; let g = null; for (let i = 0; i < n; i++) { const [a, b] = wOf(e.pts[i]); if (a !== b || (g != null && a !== g)) return null; g = a; } return g || 0; };
  const COS_MITER = -Math.cos(28 * Math.PI / 180); // góc giữa hai cạnh ≤ 28°: AutoCAD không vát góc nối
  /** Các đa giác lồi (cùng chiều ngược kim đồng hồ) phủ phần tô của đa tuyến có bề rộng. dash: mẫu nét đứt [nét, hở, …] theo đơn vị bản vẽ
   *  (mỗi cạnh bắt đầu lại mẫu, cạnh ngắn hơn một chu kỳ vẽ liền; PLINEGEN: mẫu chạy liền qua các đỉnh). Nối như AutoCAD: hai cạnh thẳng kề nhau
   *  cắt mép tại góc, chỗ có cung hoặc nét đứt để đầu vuông */
  const widePolys = (e, dash, arcs) => { // arcs: mảng nhận riêng các cạnh cung { s, h0, h1 } thay vì đa giác
    const S = E.plineSegs(e), n = S.length, out = []; if (!n) return out;
    const add = (P) => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j].x - P[0].x) * (P[i].y - P[0].y) - (P[i].x - P[0].x) * (P[j].y - P[0].y); if (Math.abs(a) > 0) out.push(a < 0 ? P.reverse() : P); };
    const tot = dash && dash.length ? dash.reduce((a, v) => a + v, 0) : 0; let phase = 0;
    const R = S.map((s) => {
      const [w0, w1] = wOf(e.pts[s.i]); const r = { s, h0: w0 / 2, h1: w1 / 2 }; if (s.k !== 'L') { r.len = s.r * G.sweep(s.a1, s.a2); return r; }
      r.len = G.dist(s.a, s.b); r.d = G.mul(G.sub(s.b, s.a), 1 / r.len); const m = G.perp(r.d);
      r.L0 = G.add(s.a, G.mul(m, r.h0)); r.R0 = G.sub(s.a, G.mul(m, r.h0)); r.L1 = G.add(s.b, G.mul(m, r.h1)); r.R1 = G.sub(s.b, G.mul(m, r.h1)); return r;
    });
    if (!tot) for (let i = 0; i < n; i++) { // góc nối
      if (i === n - 1 && (!e.closed || n < 3)) break; const a = R[i], b = R[(i + 1) % n]; if (!a.d || !b.d || !(a.h1 > 0) || !(b.h0 > 0) || !G.eq(a.s.b, b.s.a, 1e-9)) continue;
      if (Math.abs(G.cross(a.d, b.d)) < 1e-9 || G.dot(a.d, b.d) < COS_MITER + 1e-9) continue;
      const l = G.lineLine(a.L0, a.L1, b.L0, b.L1), r = G.lineLine(a.R0, a.R1, b.R0, b.R1); if (!l || !r) continue; a.jl = l.pt; a.jr = r.pt; b.kl = l.pt; b.kr = r.pt;
    }
    const quad = (L0, R0, R1, L1) => {
      const x = G.lineLine(L0, R0, L1, R1); // cạnh rất ngắn ở góc: hai đầu cắt nhau → hai tam giác
      if (x && x.t > 1e-9 && x.t < 1 - 1e-9 && x.u > 1e-9 && x.u < 1 - 1e-9) { add([x.pt, L0, L1]); add([x.pt, R0, R1]); return; }
      const Q = [R0, R1, L1, L0], C = Q.map((p, i) => G.cross(G.sub(p, Q[(i + 3) % 4]), G.sub(Q[(i + 1) % 4], p))), sg = Math.sign(C.reduce((s, v) => s + v, 0)), k = C.findIndex((v) => v * sg < 0); // góc nối rất nhọn: tứ giác lõm → tách tại đỉnh lõm
      if (k < 0) add(Q); else { const [a, b, c, d] = [0, 1, 2, 3].map((i) => Q[(k + i) % 4]); add([a, b, c]); add([a, c, d]); }
    };
    for (const r of R) {
      const s = r.s, W = r.h0 > 0 || r.h1 > 0; let parts = [[0, 1]];
      if (tot && (e.ltgen || r.len >= tot) && r.len / tot < 20000) {
        parts = []; let at = e.ltgen ? -phase : 0;
        while (at < r.len) { for (let k = 0; k < dash.length; k++) { const a = Math.max(0, at), b = Math.min(r.len, at + dash[k]); if (!(k & 1) && b > a) parts.push([a / r.len, b / r.len]); at += dash[k]; if (at >= r.len) break; } }
      }
      if (tot) phase = (phase + r.len) % tot; if (!W) continue;
      if (arcs && s.k !== 'L') { arcs.push(r); continue; } const h = (t) => r.h0 + (r.h1 - r.h0) * t;
      if (s.k === 'L') {
        if (!tot) { quad(r.kl || r.L0, r.kr || r.R0, r.jr || r.R1, r.jl || r.L1); continue; }
        for (const [a, b] of parts) quad(G.lerp(r.L0, r.L1, a), G.lerp(r.R0, r.R1, a), G.lerp(r.R0, r.R1, b), G.lerp(r.L0, r.L1, b)); continue;
      }
      const sg = s.b > 0 ? 1 : -1, sw = G.sweep(s.a1, s.a2) * sg, a0 = s.b > 0 ? s.a1 : s.a2;
      for (const [a, b] of parts) {
        const m = Math.max(1, Math.min(512, Math.ceil(Math.abs(sw) * (b - a) / (G.TAU / 192)))); let p = null;
        for (let k = 0; k <= m; k++) { const t = a + (b - a) * k / m, an = a0 + sw * t, q = [G.polar(s.c, an, Math.max(0, s.r - h(t))), G.polar(s.c, an, s.r + h(t))]; if (p) add([p[0], p[1], q[1], q[0]]); p = q; }
      }
    }
    return out;
  };
  /** Viền phần tô: các đoạn [a, b], bỏ cạnh chung của hai đa giác kề nhau */
  const wideOutline = (e) => {
    const m = new Map(), key = (p) => p.x.toPrecision(10) + ',' + p.y.toPrecision(10);
    for (const P of widePolys(e)) P.forEach((a, i) => { const b = P[(i + 1) % P.length], u = key(a), v = key(b); if (u === v) return; if (m.has(v + '|' + u)) m.delete(v + '|' + u); else m.set(u + '|' + v, [a, b]); }); return [...m.values()];
  };
  /** Điểm nằm trong phần tô? */
  const inWide = (P, p) => P.every((a, i) => { const b = P[(i + 1) % P.length]; return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-12; });
  /** Đa tuyến o sinh ra từ các đa tuyến src (offset…): mỗi cạnh lấy bề rộng ở chỗ gần nhất của cạnh gốc gần nhất */
  const carryW = (src, o) => {
    const L = (Array.isArray(src) ? src : [src]).filter(hasWidth); if (!L.length) return o;
    if (L.length === 1) { const g = globalW(L[0]); if (g != null) { for (const p of o.pts) setW(p, g, g); return o; } }
    const S = L.flatMap((x) => E.plineSegs(x).map((s) => ({ s, w: wOf(x.pts[s.i]) })));
    const near = (p) => { let b = null, d = Infinity; for (const x of S) { const q = G.dist(p, E.primClosest(x.s, p)); if (q < d) { d = q; b = x; } } return b; };
    const at = (x, p) => { const s = x.s; let t; if (s.k === 'L') { const v = G.sub(s.b, s.a); t = G.dot(G.sub(p, s.a), v) / G.dot(v, v); } else { const q = E.primClosest(s, p), w = G.sweep(s.a1, s.a2); t = Math.min(w, G.normAng(G.ang(s.c, q) - s.a1 + 1e-12)) / w; if (s.b < 0) t = 1 - t; } t = Math.max(0, Math.min(1, t)); const v = x.w[0] + (x.w[1] - x.w[0]) * t; return v < 1e-12 ? 0 : v; };
    for (const s of E.plineSegs(o)) { const m = s.k === 'L' ? G.mid(s.a, s.b) : G.polar(s.c, s.a1 + G.sweep(s.a1, s.a2) / 2, s.r); const x = near(m); setW(o.pts[s.i], at(x, s.k === 'L' ? s.a : s.p), at(x, s.k === 'L' ? s.b : s.q)); }
    return o;
  };
  E.PW = { of: wOf, set: setW, has: hasWidth, global: globalW, polys: widePolys, outline: wideOutline, inside: inWide, carry: carryW };
  E.prims = (e) => {
    switch (e.type) {
      case 'line': return [{ k: 'L', a: e.p1, b: e.p2 }];
      case 'circle': return [{ k: 'C', c: e.c, r: e.r }];
      case 'arc': return [{ k: 'A', c: e.c, r: e.r, a1: e.a1, a2: e.a2 }];
      case 'pline': return E.plineSegs(e);
      case 'solid': { const p = E.solidPts(e); return p.map((a, i) => ({ k: 'L', a, b: p[(i + 1) % p.length] })); }
      default: return [];
    }
  };
  E.solidPts = (e) => { const p = e.pts; return (p.length === 4 && !G.eq(p[2], p[3])) ? [p[0], p[1], p[3], p[2]] : p.slice(0, 3); };

  /** Giao điểm giữa 2 nguyên thủy (giới hạn trong đoạn/cung) */
  E.primInt = (P, Q) => {
    if (P.k === 'L' && Q.k !== 'L') return E.primInt(Q, P);
    const onArc = (pr, pt) => pr.k === 'C' || G.angOnArc(G.ang(pr.c, pt), pr.a1, pr.a2, 1e-9);
    const out = [];
    if (P.k === 'L' && Q.k === 'L') {
      const x = G.lineLine(P.a, P.b, Q.a, Q.b);
      if (x && x.t > -1e-9 && x.t < 1 + 1e-9 && x.u > -1e-9 && x.u < 1 + 1e-9) out.push(x.pt);
    } else if (Q.k === 'L') {
      for (const x of G.lineCircle(Q.a, Q.b, P.c, P.r)) if (x.t > -1e-9 && x.t < 1 + 1e-9 && onArc(P, x.pt)) out.push(x.pt);
    } else {
      for (const pt of G.circleCircle(P.c, P.r, Q.c, Q.r)) if (onArc(P, pt) && onArc(Q, pt)) out.push(pt);
    }
    return out;
  };
  /** Giao của nguyên thủy P kéo dài vô hạn (đường thẳng / đường tròn đầy đủ) với Q giới hạn */
  E.primIntExt = (P, Q) => {
    const full = P.k === 'L' ? P : { k: 'C', c: P.c, r: P.r };
    const out = [];
    if (full.k === 'L') {
      if (Q.k === 'L') { const x = G.lineLine(full.a, full.b, Q.a, Q.b); if (x && x.u > -1e-9 && x.u < 1 + 1e-9) out.push(x.pt); }
      else for (const x of G.lineCircle(full.a, full.b, Q.c, Q.r)) if (Q.k === 'C' || G.angOnArc(G.ang(Q.c, x.pt), Q.a1, Q.a2)) out.push(x.pt);
    } else {
      if (Q.k === 'L') { for (const x of G.lineCircle(Q.a, Q.b, full.c, full.r)) if (x.t > -1e-9 && x.t < 1 + 1e-9) out.push(x.pt); }
      else for (const pt of G.circleCircle(full.c, full.r, Q.c, Q.r)) if (Q.k === 'C' || G.angOnArc(G.ang(Q.c, pt), Q.a1, Q.a2)) out.push(pt);
    }
    return out;
  };
  E.primClosest = (P, p) => {
    if (P.k === 'L') return G.closestOnSeg(p, P.a, P.b).pt;
    let a = G.ang(P.c, p);
    if (P.k === 'A' && !G.angOnArc(a, P.a1, P.a2)) {
      const s = G.polar(P.c, P.a1, P.r), e = G.polar(P.c, P.a2, P.r);
      return G.dist(p, s) < G.dist(p, e) ? s : e;
    }
    return G.polar(P.c, a, P.r);
  };
  E.primLen = (P) => P.k === 'L' ? G.dist(P.a, P.b) : P.k === 'C' ? G.TAU * P.r : P.r * G.sweep(P.a1, P.a2);

  /** Cửa sổ chọn a → b theo trục màn hình xoay góc rot (khung nhìn xoay). Trả về { box: khung bao mô hình, corners, inside(e), cross(e), has(p) } */
  E.selWindow = (a, b, rot, doc) => {
    const r = rot || 0, m = r ? M.rotate({ x: 0, y: 0 }, r) : null, p = r ? M.apply(m, a) : a, q = r ? M.apply(m, b) : b, R = { minx: Math.min(p.x, q.x), maxx: Math.max(p.x, q.x), miny: Math.min(p.y, q.y), maxy: Math.max(p.y, q.y) };
    if (!r) return { box: R, w: R.maxx - R.minx, h: R.maxy - R.miny, left: b.x < a.x, inside: (e) => E.inRect(e, R, doc), cross: (e) => E.crossRect(e, R, doc), has: (z) => z.x >= R.minx && z.x <= R.maxx && z.y >= R.miny && z.y <= R.maxy };
    const im = M.rotate({ x: 0, y: 0 }, -r), corners = [[R.minx, R.miny], [R.maxx, R.miny], [R.maxx, R.maxy], [R.minx, R.maxy]].map(([x, y]) => M.apply(im, { x, y })), box = corners.reduce((z, c) => G.bboxAdd(z, c), G.bboxEmpty());
    const has = (z) => { const w = M.apply(m, z); return w.x >= R.minx && w.x <= R.maxx && w.y >= R.miny && w.y <= R.maxy; };
    const quick = (e) => { // khung bao của đối tượng: nằm trọn trong cửa sổ (1), ngoài hẳn (-1), phải xét kỹ (0)
      const k = E.bbox(e, doc); if (!G.bboxValid(k)) return -1; const Q = [[k.minx, k.miny], [k.maxx, k.miny], [k.maxx, k.maxy], [k.minx, k.maxy]].map(([x, y]) => M.apply(m, { x, y })); if (Q.every((w) => w.x >= R.minx && w.x <= R.maxx && w.y >= R.miny && w.y <= R.maxy)) return 1;
      return Q.every((w) => w.x < R.minx) || Q.every((w) => w.x > R.maxx) || Q.every((w) => w.y < R.miny) || Q.every((w) => w.y > R.maxy) ? -1 : 0;
    };
    const turned = (e) => E.transform(E.clone(e), m);
    return { box, corners, w: R.maxx - R.minx, h: R.maxy - R.miny, left: q.x < p.x, has, inside: (e) => { const k = quick(e); return k ? k > 0 : E.inRect(turned(e), R, doc); }, cross: (e) => { const k = quick(e); return k ? k > 0 : E.crossRect(turned(e), R, doc); } };
  };

  /* ---------- Chữ ---------- */
  E.textLines = (e) => String(e.text || '').split('\n');
  // giữ JS: mỗi dòng chỉ vài phép cộng, bề rộng chữ hỏi trình duyệt hoặc đã nhớ sẵn (js/fonts.js, js/shx.js); chữ dọc, chữ có định dạng xếp bằng Rust
  E.textLayout = (e) => {
    const lines = E.textLines(e), V = CAD.SHX && e.h > 0 ? CAD.SHX.vertOf(e) : null; if (V) return CAD.SHX.layoutV(e, V, lines); // kiểu chữ viết dọc
    const h = e.h; const ls = h * E.TEXT_LS; const n = lines.length;
    const ha = e.ha || 0, va = e.va || 0;
    let y0;
    if (va === 3) y0 = -h; else if (va === 2) y0 = ((n - 1) * ls + h) / 2 - h; else if (va === 1) y0 = (n - 1) * ls + 0.3 * h; else y0 = (n - 1) * ls;
    const out = []; let w = 0;
    lines.forEach((s, i) => {
      const sw = CAD.SHX ? CAD.SHX.measure(e, s, h) : null; // phông nét SHX (nếu có tệp phông)
      const lw = (sw != null ? sw : CAD.textW ? CAD.textW(e, s, h) : CAD.measureText(s, h)) * (e.wf || 1); w = Math.max(w, lw);
      const x = ha === 1 || ha === 4 ? -lw / 2 : ha === 2 ? -lw : 0;
      out.push({ s, x, y: y0 - i * ls, w: lw });
    });
    return { lines: out, w, top: y0 + h, bottom: y0 - (n - 1) * ls - 0.25 * h };
  };
  /* Chữ qua phép phóng lệch (tham chiếu khối tỉ lệ X, Y khác nhau): e.h theo tỉ lệ vuông góc với dòng chữ, e.sk = [kx, t] — bố cục chữ (hệ của chữ, gốc ở
     điểm đặt) giãn ngang kx lần rồi nghiêng: (x, y) → (kx·x + t·y, y). Bề rộng, góc nghiêng, định dạng riêng của chữ (wf, ob, mt) giữ nguyên nên đi và về không lệch. */
  E.skT = (e) => (e.sk ? (x, y) => ({ x: e.sk[0] * x + e.sk[1] * y, y }) : (x, y) => ({ x, y }));
  /** Hệ số rộng, góc nghiêng (độ) của một mẩu chữ (wf, ob) sau khi giãn, nghiêng theo sk */
  E.skText = (sk, wf, ob) => ({ wf: (wf || 1) * sk[0], ob: Math.atan(sk[0] * Math.tan(((ob || 0) * Math.PI) / 180) + sk[1]) * 180 / Math.PI });
  /** Bỏ e.sk: ghi vào hệ số rộng, góc nghiêng như ATTRIB / EXPLODE của AutoCAD (góc nghiêng tối đa 85°). Chữ soi gương (kx < 0) còn e.sk = [-1, 0], tức "Backwards" (mã 71 = 2). Sửa tại chỗ */
  E.unsk = (e) => {
    if (!e.sk || (e.sk[0] === -1 && !e.sk[1])) return e; const q = E.skText(e.sk, e.wf, CAD.SHX ? CAD.SHX.obliqueOf(e) : e.ob), neg = q.wf < 0; if (e.mt && e.mt.w) e.mt = Object.assign({}, e.mt, { w: e.mt.w * Math.abs(e.sk[0]) }); if (neg) { q.wf = -q.wf; q.ob = -q.ob; }
    if (neg) e.sk = [-1, 0]; else delete e.sk; e.wf = q.wf; e.ob = Math.abs(q.ob) < 1e-9 ? 0 : Math.max(-85, Math.min(85, q.ob)); return e;
  };
  /** Chữ soi gương? */
  E.backward = (e) => !!(e.sk && e.sk[0] < 0);
  /** Bật, tắt soi gương (sửa tại chỗ). Chữ một dòng: điểm đặt đứng yên như thuộc tính Backward của AutoCAD; keep: khung chữ đứng yên */
  E.setBack = (e, on, keep) => {
    if (E.backward(e) === !!on) return e; const c0 = keep ? E.textCorners(e) : null, q = e.sk || [1, 0]; if (q[0] === -1 && !q[1]) delete e.sk; else e.sk = [-q[0], -q[1]];
    if (keep) { const c1 = E.textCorners(e), a = G.mid(c0[0], c0[2]), b = G.mid(c1[0], c1[2]); e.p = { x: e.p.x + a.x - b.x, y: e.p.y + a.y - b.y }; } return e;
  };
  /** Mã 71 của TEXT (2: soi gương ngang, 4: lộn ngược) → e.sk, e.rot. Lộn ngược = soi gương ngang + quay 180° */
  E.setGen = (e, g) => {
    const u = !!(g & 4); if (u !== !!e.up) { e.rot = G.normAng((e.rot || 0) + Math.PI); if (u) e.up = 1; else delete e.up; }
    if (!!(g & 2) !== u !== E.backward(e)) { const q = e.sk || [1, 0]; if (q[0] === -1 && !q[1]) delete e.sk; else e.sk = [-q[0], -q[1]]; } return e;
  };
  /** Cờ hiện có của chữ như mã 71 (e.up: đã quay nửa vòng vì lộn ngược) */
  E.genOf = (e) => (e.up ? 4 : 0) | (E.backward(e) !== !!e.up ? 2 : 0);
  /** Mã 71 và góc để ghi. AutoCAD hiện chữ theo cờ của chữ HOẶC cờ sg của kiểu chữ (đo từ AutoCAD 2027), nên chọn cách ghi có đủ cờ của kiểu */
  E.genOut = (e, sg) => {
    const b = E.backward(e), of = (u) => (u ? 4 : 0) | (b !== u ? 2 : 0); let u = !!e.up; if ((of(u) | sg) !== of(u) && (of(!u) | sg) === of(!u)) u = !u;
    return { g: of(u), rot: u ? G.normAng((e.rot || 0) + Math.PI) : e.rot || 0 };
  };
  /** Khung nét mực của chữ một dòng, hệ của chữ (gốc ở điểm đặt, chưa xoay, chưa nghiêng): [x0, x1, y0, y1] */
  E.textInk = (e) => {
    const l = E.textLayout(e).lines[0], S = CAD.SHX && CAD.SHX.strokes({ type: 'text', p: { x: 0, y: 0 }, h: e.h, rot: 0, text: e.text, ha: e.ha, va: e.va, wf: e.wf, style: e.style, ob: 0 }); let R = l.vb ? [l.vb[0], l.vb[1], l.y + l.v.y0, l.y + l.v.y1] : [l.x, l.x + l.w, l.y, l.y + e.h];
    if (S) { const b = [Infinity, -Infinity, Infinity, -Infinity]; for (const P of S) for (let i = 0; i + 1 < P.length; i += 2) { b[0] = Math.min(b[0], P[i]); b[1] = Math.max(b[1], P[i]); b[2] = Math.min(b[2], P[i + 1]); b[3] = Math.max(b[3], P[i + 1]); } if (b[1] >= b[0]) R = b; }
    else { const q = CAD.textInk && CAD.textInk(e, l.s, e.h); if (q) { const w = e.wf || 1; R = [l.x + q[0] * w, l.x + q[1] * w, l.y + q[2], l.y + q[3]]; } }
    return R;
  };
  /** Góc nghiêng (độ) trong tệp: AutoCAD chỉ nhận 0…85 và 275…360 (AUDIT báo lỗi với số âm); trong CADIQQ: -85…85 */
  E.ob360 = (a) => (a < 0 ? a + 360 : a);
  E.ob180 = (a) => { a = Math.round((a % 360) * 1e9) / 1e9; return a > 180 ? Math.round((a - 360) * 1e9) / 1e9 : a < -180 ? a + 360 : a; };
  /** Điểm chèn (mã 10) của chữ một dòng có căn lề. AutoCAD đặt chữ của tệp DWG theo điểm này (mở DXF thì tự tính lại từ điểm căn, mã 11) */
  E.textStart = (e) => {
    const X = CAD.SHX, s = String(e.text == null ? '' : e.text); if (!s || !(e.h > 0)) return e.p; const l = X && X.vertOf(e) ? E.textLayout(e).lines[0] : null; let o = l ? [l.x, l.y] : X ? X.startOf(e, s) : null;
    if (!o) { const ha = e.ha || 0, va = e.va || 0, w = (CAD.textW ? CAD.textW(e, s, e.h) : CAD.measureText(s, e.h)) * (e.wf || 1); o = [ha === 1 || ha === 4 ? -w / 2 : ha === 2 ? -w : 0, va === 3 ? -e.h : va === 2 ? -e.h / 2 : va === 1 ? 0.3 * e.h : 0]; }
    const q = E.skT(e)(o[0], o[1]); return G.add(e.p, G.rot(q, { x: 0, y: 0 }, e.rot || 0));
  };
  E.textCorners = (e) => {
    const R = e.mt && CAD.MText ? CAD.MText.of(e) : null, K = E.skT(e); // MTEXT có định dạng: khung theo chữ đã xếp
    if (R) return [[R.x0, R.bottom], [R.x1, R.bottom], [R.x1, R.top], [R.x0, R.top]].map(([x, y]) => G.add(e.p, G.rot(K(x, y), { x: 0, y: 0 }, e.rot || 0)));
    const L = E.textLayout(e); let minx = Infinity, maxx = -Infinity;
    L.lines.forEach((l) => { const x = l.vb ? l.vb[0] : l.x; minx = Math.min(minx, x); maxx = Math.max(maxx, x + Math.max(l.w, e.h * 0.2)); });
    const loc = [{ x: minx, y: L.bottom }, { x: maxx, y: L.bottom }, { x: maxx, y: L.top }, { x: minx, y: L.top }];
    const r = e.rot || 0;
    return loc.map((q) => G.add(e.p, G.rot(K(q.x, q.y), { x: 0, y: 0 }, r)));
  };
  /** Khung để chọn, đo: chữ một dòng bị khối phóng lệch kéo nghiêng thì tính cả góc nghiêng sẵn có (hai độ nghiêng có thể bù nhau) */
  E.textBox = (e) => E.textCorners(e.sk && e.ob && !(e.mt && CAD.MText && CAD.MText.of(e)) && E.textLines(e).length < 2 ? E.unsk(Object.assign({}, e)) : e);

  /* ---------- Kích thước (dimension) ---------- */
  CAD.DEFAULT_DIMSTYLE = { dimtxt: 2.5, dimasz: 2.5, dimexo: 0.625, dimexe: 1.25, dimgap: 0.625, dimdec: 2, dimadec: 0, dimscale: 1, dimblk: 'closed', dimpost: '', dimtad: 1, dimatfit: 3, dimtix: 0, dimtmove: 0, dimtofl: 1, dimsoxd: 0, dimtih: 0, dimtoh: 0, dimjust: 0, dimse1: 0, dimse2: 0, dimsd1: 0, dimsd2: 0, dimclrd: 0, dimclre: 0, dimclrt: 0, dimlfac: 1, dimrnd: 0, dimtsz: 0, dimdle: 0, dimtfill: 0, dimtfillclr: 0 };
  /** Kiểu kích thước của một kích thước: kiểu có tên trong bản vẽ (e.dst, doc.syms.ds) hoặc kiểu hiện hành (doc.dimStyle) */
  E.dimSt = (doc, e) => {
    if (!doc) return null; const S = doc.syms;
    if (e && e.dst && S && S.ds && String(e.dst).toUpperCase() !== String(S.cds || 'Standard').toUpperCase()) { const u = String(e.dst).toUpperCase(); const d = S.ds.find((x) => x.n.toUpperCase() === u); if (d) return d.p; }
    return doc.dimStyle;
  };
  const readable = (r) => { r = G.normAng(r); if (r > Math.PI / 2 + 1e-6 && r <= Math.PI * 1.5 + 1e-6) return { r: r - Math.PI, flip: true }; return { r, flip: false }; };
  E.dimValue = (e) => {
    switch (e.dt) {
      case 'linear': case 'aligned': {
        const u = E.dimDir(e); return Math.abs(G.dot(G.sub(e.p2, e.p1), u));
      }
      case 'radius': return e.r;
      case 'diameter': return e.r * 2;
      case 'angular': return G.deg(G.sweep(e.a1, e.a2));
    }
    return 0;
  };
  /** Góc đường gióng riêng (e.ob, radian, góc tuyệt đối 0…π, DIMEDIT Oblique): véc-tơ dọc đường gióng có thành phần vuông góc với đường kích thước (hướng u) bằng 1; không nghiêng: pháp tuyến */
  E.dimObl = (e, u) => { const n = G.perp(u); if (!e.ob) return n; const v = { x: Math.cos(e.ob), y: Math.sin(e.ob) }, c = G.dot(v, n); return Math.abs(c) < 1e-3 ? n : G.mul(v, 1 / c); };
  /** Góc đường gióng đưa về (0, π] (0 nghĩa là không nghiêng) */
  E.normOb = (a) => { const r = G.normAng(+a) % Math.PI; return r < 1e-9 || r > Math.PI - 1e-9 ? Math.PI : r; };
  /** Mã 52 (DWG): góc đường gióng tính từ hướng đường kích thước. obIn: mã → e.ob (góc tuyệt đối); obOut: ngược lại */
  E.obIn = (e, a) => { if (Math.abs(a) > 1e-9) { const u = E.dimDir(e); e.ob = E.normOb(a + Math.atan2(u.y, u.x)); } return e; };
  E.obOut = (e) => { if (!e.ob) return 0; const u = E.dimDir(e); return E.normOb(e.ob - Math.atan2(u.y, u.x)); };
  /** Đặt góc đường gióng (radian); 0 hoặc null: vuông góc với đường kích thước như thường */
  E.setDimOb = (doc, e, a) => { E.dimOwn(doc, e); if (!a) { delete e.ob; return e; } e.ob = E.normOb(a); return e; };
  E.dimDir = (e) => {
    if (e.dt === 'aligned') { const d = G.norm(G.sub(e.p2, e.p1)); return G.len(d) < 0.5 ? { x: 1, y: 0 } : d; }
    return { x: Math.cos(e.rot || 0), y: Math.sin(e.rot || 0) };
  };
  /** Kích thước nằm trên giấy (layout) chứ không ở mô hình? Chưa có trong bản vẽ (đang vẽ thử): theo không gian đang mở */
  const paperOf = new WeakMap();
  E.inPaper = (e) => {
    const d = CAD.curDoc; if (!d || !d.layouts) return false; let c = paperOf.get(d); const now = [d.model, ...d.layouts.map((l) => l.ents)];
    if (!c || c.rev !== d.rev || c.L.length !== now.length || c.L.some((l, i) => l.l !== now[i] || l.n !== now[i].length)) { c = { rev: d.rev, L: now.map((l) => ({ l, n: l.length })), m: new Map() }; now.forEach((l, i) => { for (const x of l) if (x.type === 'dim') c.m.set(x, i > 0); }); paperOf.set(d, c); }
    const q = c.m.get(e); return q === undefined ? !!(d.isPaper && d.isPaper() && !d.vpId) : q;
  };
  /** Giá trị ghi trên kích thước: nhân DIMLFAC (số âm: chỉ dùng trên giấy, lấy trị tuyệt đối; ở mô hình coi như 1), làm tròn theo DIMRND */
  E.dimShown = (e, st) => { let v = E.dimValue(e); if (e.dt !== 'angular' && st) { const f = +st.dimlfac; if (f > 0) v *= f; else if (f < 0 && E.inPaper(e)) v *= -f; if (+st.dimrnd > 0) v = Math.round(v / st.dimrnd) * st.dimrnd; } return v; };
  E.dimText = (e, st) => {
    const v = E.dimShown(e, st);
    let s = e.dt === 'angular' ? G.fmt(v, st.dimadec) + '°' : G.fmt(v, st.dimdec);
    if (e.dt === 'radius') s = 'R' + s;
    if (e.dt === 'diameter') s = 'Ø' + s;
    if (st.dimpost && e.dt !== 'angular') s = s + st.dimpost;
    if (e.txt) s = e.txt.indexOf('<>') >= 0 ? e.txt.replace('<>', s) : e.txt;
    return s;
  };
  /** Biến kích thước ghi đè riêng được (DIMOVERRIDE): tên → [mã DXF, loại: 0 số thực, 1 số nguyên, 2 chữ] */
  E.DIMVARS = { dimscale: [40, 0], dimasz: [41, 0], dimexo: [42, 0], dimexe: [44, 0], dimtxt: [140, 0], dimgap: [147, 0], dimtfac: [146, 0], dimdec: [271, 1], dimadec: [179, 1], dimtdec: [272, 1], dimtad: [77, 1], dimjust: [280, 1], dimatfit: [289, 1], dimtix: [174, 1], dimtmove: [279, 1], dimtofl: [172, 1], dimsoxd: [175, 1], dimtih: [73, 1], dimtoh: [74, 1], dimse1: [75, 1], dimse2: [76, 1], dimsd1: [281, 1], dimsd2: [282, 1], dimclrd: [176, 1], dimclre: [177, 1], dimclrt: [178, 1], dimlfac: [144, 0], dimrnd: [45, 0], dimdle: [46, 0], dimtfill: [69, 1], dimtfillclr: [70, 1], dimpost: [3, 2] };
  const SIZES = ['dimtxt', 'dimasz', 'dimexo', 'dimexe', 'dimgap', 'dimtsz', 'dimdle'];
  /** Biến có hiệu lực của một kích thước: kiểu st0, cỡ đo từ khối *D của tệp (e.ds, đã nhân tỉ lệ), rồi biến ghi đè riêng (e.ov, chưa nhân tỉ lệ) */
  E.dimVars = (e, st0) => {
    const st = Object.assign({}, CAD.DEFAULT_DIMSTYLE, st0 || {}, e.ds || {}), v = e.ov; if (!v) return st;
    if (v.dimblk) { delete st.dimblk1; delete st.dimblk2; } if (!e.ds) return Object.assign(st, v);
    const k = v.dimscale || (st0 && st0.dimscale) || 1; for (const f of Object.keys(v)) if (f !== 'dimscale') st[f] = SIZES.includes(f) ? v[f] * k : v[f]; return st;
  };
  /** Sắp sửa biến riêng của kích thước đọc từ tệp: đổi cỡ đo được (e.ds) thành biến ghi đè, bỏ hình khối *D */
  E.dimOwn = (doc, e) => {
    delete e.bg; delete e.bsig; const q = e.ds; if (!q) return e; delete e.ds; const p = Object.assign({}, CAD.DEFAULT_DIMSTYLE, E.dimSt(doc, e)), v = Object.assign({}, e.ov), k = v.dimscale || p.dimscale || 1;
    for (const f of ['dimtxt', 'dimasz']) if (v[f] == null && Math.abs(q[f] / k - p[f]) > 1e-6 * p[f]) v[f] = +(q[f] / k).toPrecision(9);
    if (q.dimblk === 'tick' && q.dimtsz > 0 && v.dimtsz == null) { const t = p.dimblk === 'tick' ? p.dimtsz || p.dimasz : 0; if (Math.abs(q.dimtsz / k - t) > 1e-6 * t) v.dimtsz = +(q.dimtsz / k).toPrecision(9); }
    const U = (n) => String(n || '').toUpperCase(); if (!v.dimblk && (U(q.dimblk) !== U(p.dimblk) || U(q.dimblk1) !== U(p.dimblk1) || U(q.dimblk2) !== U(p.dimblk2))) { v.dimblk = q.dimblk; if (q.dimblk1) { v.dimblk1 = q.dimblk1; v.dimblk2 = q.dimblk2; } }
    if (Object.keys(v).length) e.ov = v; return e;
  };
  /** Đặt (v khác null) hoặc bỏ biến ghi đè k của kích thước e; bằng giá trị của kiểu vẫn giữ là ghi đè, như AutoCAD */
  E.setDimVar = (doc, e, k, v) => { E.dimOwn(doc, e); const o = Object.assign({}, e.ov); if (k === 'dimblk') { delete o.dimblk1; delete o.dimblk2; delete o.dimtsz; } if (v == null) delete o[k]; else o[k] = v; if (Object.keys(o).length) e.ov = o; else delete e.ov; if (k === 'dimblk' && v) E.Arrows.define(doc, v); };
  /** Biến ghi đè riêng để ghi ra tệp: [mã, mã XDATA, giá trị], chưa xếp thứ tự. hOf: tên khối mũi tên → handle (null: tệp không có handle) */
  E.dimOvList = (e, hOf) => {
    const v = e.ov || {}, L = [], put = (c, gc, x) => L.push([c, gc, x]);
    for (const k in v) if (v[k] != null && E.DIMVARS[k]) { const [c, t] = E.DIMVARS[k]; put(c, t === 2 ? 1000 : t ? 1070 : 1040, t === 2 ? (v[k] ? '<>' + v[k] : '') : v[k]); }
    if (v.dimblk === 'tick' || (v.dimtsz > 0 && !v.dimblk)) { const p = E.dimSt(CAD.curDoc, e) || CAD.DEFAULT_DIMSTYLE; put(142, 1040, v.dimtsz || p.dimtsz || v.dimasz || p.dimasz); }
    else if (v.dimblk) { put(142, 1040, 0); if (hOf) { const two = !!(v.dimblk1 || v.dimblk2); put(173, 1070, two ? 1 : 0); for (const [c, n] of two ? [[343, v.dimblk1], [344, v.dimblk2]] : [[342, v.dimblk]]) put(c, 1005, (E.Arrows.isBlk(n) && hOf(n)) || '0'); } }
    if (e.lb && hOf) put(341, 1005, (E.Arrows.isBlk(e.lb) && hOf(e.lb)) || '0'); // khối mũi tên của đường dẫn (DIMLDRBLK)
    for (const x of e.ovx || []) if (!L.some((q) => q[0] === x[0])) L.push(x); return L;
  };
  /** Ghi biến ghi đè riêng (XDATA ACAD "DSTYLE") */
  E.dimXdata = (e, w, wi, hOf) => {
    const L = E.dimOvList(e, hOf); if (!L.length) return; L.sort((a, b) => a[0] - b[0]);
    w(1001, 'ACAD'); w(1000, 'DSTYLE'); w(1002, '{'); for (const [c, gc, x] of L) { wi(1070, c); if (gc === 1070) wi(1070, x); else w(gc, x); } w(1002, '}');
  };
  /** Đặt góc riêng của chữ kích thước (radian, góc tuyệt đối trên bản vẽ); 0: chữ về hướng thường, như AutoCAD */
  E.setDimTa = (doc, e, a) => { E.dimOwn(doc, e); const r = G.normAng(+a || 0); if (r < 1e-9 || r > G.TAU - 1e-9) delete e.ta; else e.ta = r; return e; };
  /** Bỏ mọi biến ghi đè riêng: kích thước theo đúng kiểu của nó */
  E.clearDimVars = (e) => { const had = !!(e.ov || e.ovx); delete e.bg; delete e.bsig; delete e.ds; delete e.ov; delete e.ovx; return had; };
  /** Chữ ký hình học của kích thước: hình khối *D đọc từ file (e.bg) chỉ dùng khi kích thước chưa bị sửa */
  const r9 = (v) => (typeof v === 'number' ? +v.toPrecision(12) : v && typeof v === 'object' ? [+v.x.toPrecision(12), +v.y.toPrecision(12)] : v);
  E.dimSig = (e) => JSON.stringify([e.dt, e.txt || '', e.tol || 0, ...['p1', 'p2', 'p3', 'c', 'r', 'tp', 'q1', 'q2', 'a1', 'a2', 'rot'].map((k) => r9(e[k])), ...(e.ov ? [e.ov] : []), ...(e.ta != null ? [r9(e.ta)] : []), ...(e.ob ? ['o', r9(e.ob)] : [])]);
  /* ---------- Mũi tên kích thước ----------
     st.dimblk: 'closed' (tam giác đặc), 'tick' (gạch xiên DIMTSZ) hoặc tên khối mũi tên: khối chuẩn của AutoCAD (_Dot, _Open30…) hay khối riêng
     trong bản vẽ; st.dimblk1 / dimblk2: hai đầu khác nhau (DIMSAH). Hình khối theo đơn vị: điểm chạm ở gốc, thân về phía −X. */
  const PI = Math.PI, SEG = (...a) => a.map(([x1, y1, x2, y2]) => [{ x: x1, y: y1 }, { x: x2, y: y2 }]), TRI = (...a) => a.map((q) => [{ x: q[0], y: q[1] }, { x: q[2], y: q[3] }, { x: q[4], y: q[5] }]);
  const CIR = (r) => [{ c: { x: 0, y: 0 }, r, a1: 0, a2: PI }, { c: { x: 0, y: 0 }, r, a1: PI, a2: 0 }], TAIL = [-0.5, 0, -1, 0], t6 = 1 / 6, t30 = Math.tan(PI / 12), t60 = 1 / Math.sqrt(3), aw = 0.075 * Math.SQRT1_2;
  const STD = {
    _DOT: { tris: [], dots: [0.5], lines: SEG(TAIL) }, _DOTSMALL: { dots: [0.3125] }, _DOTBLANK: { arcs: CIR(0.5), lines: SEG(TAIL) }, _ORIGIN: { arcs: CIR(0.5), lines: SEG([0, 0, -1, 0]) }, _ORIGIN2: { arcs: [...CIR(0.5), ...CIR(0.25)], lines: SEG(TAIL) },
    _OPEN: { lines: SEG([-1, t6, 0, 0], [-1, -t6, 0, 0], [0, 0, -1, 0]) }, _OPEN90: { lines: SEG([-0.5, 0.5, 0, 0], [0, 0, -0.5, -0.5], [0, 0, -1, 0]) }, _OPEN30: { lines: SEG([-1, t30, 0, 0], [0, 0, -1, -t30], [0, 0, -1, 0]) },
    _CLOSED: { lines: SEG([-1, t6, 0, 0], [0, 0, -1, -t6], [-1, t6, -1, -t6], [0, 0, -1, 0]) }, _CLOSEDBLANK: { lines: SEG([-1, t6, 0, 0], [0, 0, -1, -t6], [-1, t6, -1, -t6]) }, _SMALL: { arcs: CIR(0.25) }, _NONE: {},
    _OBLIQUE: { lines: SEG([-0.5, -0.5, 0.5, 0.5]) }, _ARCHTICK: { tris: TRI([-0.5 + aw, -0.5 - aw, 0.5 + aw, 0.5 - aw, 0.5 - aw, 0.5 + aw], [-0.5 + aw, -0.5 - aw, 0.5 - aw, 0.5 + aw, -0.5 - aw, -0.5 + aw]) },
    _BOXFILLED: { tris: TRI([-0.5, 0.5, 0.5, 0.5, 0.5, -0.5], [-0.5, 0.5, 0.5, -0.5, -0.5, -0.5]), lines: SEG(TAIL) }, _BOXBLANK: { lines: SEG([-0.5, -0.5, 0.5, -0.5], [0.5, -0.5, 0.5, 0.5], [0.5, 0.5, -0.5, 0.5], [-0.5, 0.5, -0.5, -0.5], TAIL) },
    _DATUMFILLED: { tris: TRI([0, t60, -1, 0, 0, -t60]) }, _DATUMBLANK: { lines: SEG([0, t60, -1, 0], [-1, 0, 0, -t60], [0, -t60, 0, t60]) },
    _INTEGRAL: { arcs: [{ c: { x: 0.44488802, y: -0.09133463 }, r: 0.45416667, a1: G.rad(102), a2: G.rad(168) }, { c: { x: -0.44488802, y: 0.09133463 }, r: 0.45416667, a1: G.rad(282), a2: G.rad(348) }] },
  };
  /** Tên và nhãn các khối mũi tên chuẩn (hộp thoại Kiểu kích thước) */
  const ARROWS = [['_ArchTick', 'Gạch kiến trúc'], ['_Oblique', 'Gạch xiên'], ['_Dot', 'Chấm đặc'], ['_DotSmall', 'Chấm nhỏ'], ['_DotBlank', 'Chấm rỗng'], ['_Small', 'Chấm nhỏ rỗng'], ['_Origin', 'Gốc'], ['_Origin2', 'Gốc 2'], ['_Open', 'Mũi tên mở'], ['_Open90', 'Mũi tên mở 90°'], ['_Open30', 'Mũi tên mở 30°'],
    ['_Closed', 'Mũi tên kín'], ['_ClosedBlank', 'Mũi tên kín rỗng'], ['_BoxFilled', 'Ô vuông đặc'], ['_BoxBlank', 'Ô vuông rỗng'], ['_DatumFilled', 'Tam giác chuẩn đặc'], ['_DatumBlank', 'Tam giác chuẩn rỗng'], ['_Integral', 'Dấu tích phân'], ['_None', 'Không có']];
  // Các mũi tên này không cắt ngắn đường kích thước, không lật ra ngoài khi chật (như AutoCAD)
  const FULL = new Set(['_NONE', '_OBLIQUE', '_ARCHTICK', '_INTEGRAL', '_DOTSMALL', '_SMALL']);
  const bare = (n) => String(n || '').toUpperCase().replace(/^.*\|/, ''); // khối của xref: Tệp|_Dot
  const isBlk = (n) => !!n && n !== 'closed' && n !== 'tick' && n !== 'dot';
  /** Chia đa giác đơn thành tam giác (cắt tai) */
  const ears = (P0) => {
    const P = P0.filter((p, i) => !G.eq(p, P0[(i + 1) % P0.length], 1e-12)); const cr = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); let A = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; A += p.x * q.y - q.x * p.y; }); if (A < 0) P.reverse();
    const out = []; let guard = 0; while (P.length > 3 && guard++ < 4000) { let hit = false; for (let i = 0; i < P.length; i++) { const n = P.length, a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n]; if (cr(a, b, c) <= 0) { if (cr(a, b, c) === 0) { P.splice(i, 1); hit = true; break; } continue; } if (P.some((q) => q !== a && q !== b && q !== c && cr(a, b, q) >= 0 && cr(b, c, q) >= 0 && cr(c, a, q) >= 0)) continue; out.push([a, b, c]); P.splice(i, 1); hit = true; break; } if (!hit) break; }
    if (P.length === 3) out.push(P.slice()); return out;
  };
  /** Hình khối mũi tên riêng của bản vẽ → { lines, arcs, tris } đơn vị */
  const blkShape = new WeakMap();
  const ofBlock = (b, doc) => {
    const c = blkShape.get(b); if (c && c.v === (doc.blockVer || 0) && c.n === b.ents.length && c.e === b.ents[0]) return c.s;
    const s = { lines: [], arcs: [], tris: [], dots: [] }; const o = b.base || { x: 0, y: 0 }; const mv = (p) => ({ x: p.x - o.x, y: p.y - o.y });
    let L = b.ents; if (L.some((e) => e.type === 'insert')) L = L.flatMap((e) => (e.type === 'insert' ? CAD.Blocks.expand(e, doc) : [e]));
    for (const e of L) {
      if (e.type === 'line') s.lines.push([mv(e.p1), mv(e.p2)]);
      else if (e.type === 'circle') s.arcs.push({ c: mv(e.c), r: e.r, a1: 0, a2: PI }, { c: mv(e.c), r: e.r, a1: PI, a2: 0 });
      else if (e.type === 'arc') s.arcs.push({ c: mv(e.c), r: e.r, a1: e.a1, a2: e.a2 });
      else if (e.type === 'solid') { const P = E.solidPts(e).map(mv); s.tris.push([P[0], P[1], P[2]]); if (P.length === 4) s.tris.push([P[0], P[2], P[3]]); }
      else if (hasWidth(e)) { for (const P of widePolys(e)) { const Q = P.map(mv); for (let i = 2; i < Q.length; i++) s.tris.push([Q[0], Q[i - 1], Q[i]]); } }
      else if (e.type === 'hatch' && CAD.Hatch && CAD.Hatch.isSolid(e)) { for (const l of CAD.Hatch.polys(e)) if (l.length <= 400) s.tris.push(...ears(l.map(mv))); }
      else if (e.type !== 'attdef' && e.type !== 'point') for (const l of E.tess(e, doc)) for (let i = 1; i < l.length; i++) s.lines.push([mv(l[i - 1]), mv(l[i])]);
    }
    blkShape.set(b, { v: doc.blockVer || 0, n: b.ents.length, e: b.ents[0], s }); return s;
  };
  /** Hình của mũi tên theo tên khối; null: không có khối (vẽ mũi tên đặc) */
  const arrowShape = (n, doc) => {
    if (n === 'dot') return STD._DOTSMALL; if (!isBlk(n)) return null; const u = String(n).toUpperCase(); if (STD[bare(n)]) return STD[bare(n)];
    const b = doc && doc.blocks && doc.blocks[u]; return b && b.ents ? ofBlock(b, doc) : null;
  };
  /** Định nghĩa khối cho mũi tên chuẩn (thêm vào bản vẽ khi chọn trong hộp thoại, để ghi tệp cho AutoCAD) */
  const defineArrow = (doc, n) => {
    const u = String(n || '').toUpperCase(); if (!isBlk(n) || doc.blocks[u] || !STD[u]) return; const q = STD[u], ents = []; const P = { layer: '0', color: 'BYBLOCK', lt: 'BYBLOCK', lw: -2 };
    for (const [a, b] of q.lines || []) ents.push({ type: 'line', p1: G.copy(a), p2: G.copy(b) }); const A = q.arcs || []; for (let i = 0; i < A.length; i++) if (A[i].a1 === 0 && A[i + 1] && A[i + 1].a2 === 0) ents.push({ type: 'circle', c: G.copy(A[i].c), r: A[i++].r }); else ents.push({ type: 'arc', c: G.copy(A[i].c), r: A[i].r, a1: A[i].a1, a2: A[i].a2 });
    for (const t of q.tris || []) ents.push({ type: 'solid', pts: [t[0], t[1], t[2], t[2]].map(G.copy) }); for (const r of q.dots || []) ents.push(...dotSolids({ x: 0, y: 0 }, r));
    doc.blocks[u] = { name: (ARROWS.find((x) => x[0].toUpperCase() === u) || [n])[0], base: { x: 0, y: 0 }, ents: ents.map((e) => Object.assign(e, P)) };
  };
  /** Chấm đặc → các SOLID bốn đỉnh (đa giác 16 cạnh) */
  const dotSolids = (c, r) => { const n = 16, V = Array.from({ length: n }, (_, i) => G.polar(c, (i * 2 * PI) / n, r)), out = []; for (let i = 0; i < n / 2 - 1; i++) out.push({ type: 'solid', pts: [V[i], V[i + 1], V[n - 1 - i], V[n - 2 - i]].map(G.copy) }); return out; };
  /** Tên khối mũi tên theo mã DIMSTYLE (341 đường dẫn, 342 DIMBLK, 343/344 hai đầu) từ biến vẽ p và khối gốc của tệp bk; sah: DIMSAH */
  const arrowCodes = (p, bk) => {
    const o = Object.assign({}, bk || {}); if (p.dimblk === 'tick') return { o, sah: null }; const nm = (n) => (n === 'dot' ? '_DotSmall' : isBlk(n) ? n : null);
    const put = (c, n) => { if (nm(n)) o[c] = nm(n); else delete o[c]; }; put(342, p.dimblk); const sah = !!(p.dimblk1 || p.dimblk2); if (sah) { put(343, p.dimblk1); put(344, p.dimblk2); } return { o, sah };
  };
  /** Khối mũi tên chuẩn có đa tuyến mất bề rộng (bản vẽ lưu từ bản cũ): dựng lại phần đặc bằng SOLID để hiện và ghi ra vẫn đặc */
  const solidArrows = (doc) => { for (const u of ['_DOT', '_DOTSMALL', '_ARCHTICK']) { const b = doc.blocks[u]; if (!b || !b.ents || !b.ents.some((e) => e.type === 'pline') || b.ents.some(hasWidth)) continue; const n = b.name; delete doc.blocks[u]; defineArrow(doc, u); if (n) doc.blocks[u].name = n; } };
  /** Thêm hình mũi tên (khối n hoặc tam giác đặc) vào g: đầu nhọn tại tip, thân ngược hướng dir */
  const putArrow = (g, q, asz, tip, dir) => {
    if (q) {
      const T = (p) => ({ x: tip.x + (dir.x * p.x - dir.y * p.y) * asz, y: tip.y + (dir.y * p.x + dir.x * p.y) * asz }), da = Math.atan2(dir.y, dir.x);
      for (const l of q.lines || []) g.lines.push([T(l[0]), T(l[1])]);
      for (const a of q.arcs || []) g.arcs.push({ c: T(a.c), r: a.r * asz, a1: G.normAng(a.a1 + da), a2: G.normAng(a.a2 + da) });
      for (const t of q.tris || []) g.arrows.push({ pts: t.map(T) });
      for (const r of q.dots || []) g.arrows.push({ dot: true, c: tip, r: r * asz });
    } else {
      const b = G.sub(tip, G.mul(dir, asz)); const n = G.mul(G.perp(dir), asz / 6);
      g.arrows.push({ pts: [tip, G.add(b, n), G.sub(b, n)] });
    }
  };
  E.Arrows = { put: (g, n, doc, asz, tip, dir) => { const q = arrowShape(n, doc); putArrow(g, q, asz, tip, dir); return q && FULL.has(bare(n)) ? 0 : 1; }, solidify: solidArrows, filled: (n) => { const q = STD[bare(n)]; return q && (q.dots || q.tris) ? q : null; }, codes: arrowCodes, list: ARROWS, isBlk, shape: arrowShape, define: defineArrow, std: (n) => !!STD[String(n || '').toUpperCase()] };
  /** Bề rộng chữ kích thước (tolerance.js cộng thêm phần dung sai) */
  E.dimTextWidth = (e, st, s, th) => Math.max(0, ...String(s).split('\n').map((l) => (CAD.textW ? CAD.textW({}, l, th) : CAD.measureText(l, th))));
  /** Xếp chữ và mũi tên như AutoCAD. L: khoảng giữa hai đường gióng (cung: chiều dài cung), W: chữ + hai khe, A: cỡ mũi tên, g2: phần hở thêm hai mũi tên cần;
   *  full: ký hiệu không cần chỗ (gạch chéo, chấm nhỏ…); tot: chỗ chữ chiếm khi xếp chung với mũi tên; sep: chữ và mũi tên tranh nhau một chỗ (chữ nằm trên đường kích thước, kích thước góc).
   *  DIMTIX: chữ luôn ở trong; DIMATFIT 0: cả hai ra ngoài, 1: mũi tên ra trước, 2: chữ ra trước, 3: cách vừa nhất. → { t: chữ ở trong, a: mũi tên ở trong } */
  const dimFit = (st, L, W, A, g2, full, sep, tot = W) => {
    const eps = 1e-9 * (1 + L), tf = L >= W - eps, af = full || L >= 2 * A + g2 - eps; if (sep ? tf && L >= tot + (full ? 0 : 2 * A) - eps : tf && af) return { t: true, a: true };
    if (+st.dimtix) return { t: true, a: full }; const T = { t: true, a: full }, O = { t: false, a: af };
    switch (+st.dimatfit) { case 0: return { t: false, a: full }; case 1: return tf ? T : { t: false, a: full }; case 2: return O; default: return tf && (!af || W > 2 * A || (sep && full)) ? T : O; }
  };
  /** Kích thước bán kính, đường kính: chỗ đặt chữ và mũi tên như AutoCAD (đo từ AutoCAD 2027). Mọi số đo t tính từ tâm dọc theo hướng tâm → điểm đặt chữ.
   *  DIMATFIT 3 hoặc DIMTMOVE 1: chữ theo con trỏ; con trỏ trong đường tròn: chữ và một mũi tên ở trong, ngoài: cả hai ở ngoài. DIMATFIT 0, 1, 2: chỗ đặt chữ
   *  không theo con trỏ, chữ nằm giữa nếu vừa. g.tm, g.tu: mã 11 (chữ theo con trỏ: điểm trên đường kích thước, không phải tâm chữ) và cờ 128 (chữ do người dùng đặt). DIMTIX: chữ ở trong (cách vừa nhất: luôn ra ngoài, như AutoCAD). DIMTIH / DIMTOH: chữ ở trong / ở ngoài nằm ngang. */
  const radialGeom = (e, st, s, { g, asz, gap, th, tick, full, cut, arrow }) => {
    const r = e.r, dia = e.dt === 'diameter', v = G.sub(e.tp, e.c), d = G.len(v), u = d > 1e-9 ? G.mul(v, 1 / d) : { x: 1, y: 0 }, nu = G.mul(u, -1), at = (t) => G.add(e.c, G.mul(u, t));
    const A = tick ? 2 * asz : asz, FU = full[1] && (!dia || full[0]), RT = e.ta != null, TA = RT ? e.ta : 0, tad = RT ? 0 : +st.dimtad, tofl = +st.dimtofl, tix = +st.dimtix, tm = +st.dimtmove, fit = +st.dimatfit;
    const w = E.dimTextWidth(e, st, s, th), W = w + 2 * gap, hz = Math.abs(u.y) < 1e-6, tih = RT || (+st.dimtih && !hz), toh = RT || (+st.dimtoh && !hz), hook = Math.abs(u.y) > Math.sin(PI / 12); // đường tâm nghiêng dưới 15°: không có đoạn ngang
    const hd = { x: u.x > 1e-7 || (u.x > -1e-7 && u.y > 0) ? 1 : -1, y: 0 }, rr = readable(Math.atan2(u.y, u.x)), up = { x: -Math.sin(rr.r), y: Math.cos(rr.r) }, UP = { x: 0, y: 1 };
    const ln = (a, b) => { if (b - a > 1e-9) g.lines.push([at(a), at(b)]); }, seg = (a, b) => g.lines.push([a, b]), put = (p, rot, va) => g.texts.push({ p, rot, s, h: th, ha: 1, va });
    const lift = (p, n) => G.add(p, G.mul(n, tad === 4 ? -gap - th : gap)), lo = dia ? -r : 0, c1 = Math.min(cut[1], r), c0 = dia ? Math.min(cut[0], r) : 0;
    const along = (t) => { if (tad) put(lift(at(t), up), rr.r, 0); else put(at(t), rr.r, 2); }; // chữ dọc theo đường kích thước, tâm ở t
    const level = (t, dir, on) => { // chữ nằm ngang, nối từ điểm t: on: nằm trên đoạn ngang (2: đường tâm gần ngang thì không vẽ đoạn này); 0: đứng sau đoạn ngang dài bằng mũi tên
      const k = at(t); g.tm = hook ? G.add(k, G.mul(dir, W / 2 + (on ? 0 : A))) : k; if (on) { if (hook || on === 1) seg(k, G.add(k, G.mul(dir, w + gap))); put(lift(G.add(k, G.mul(dir, W / 2)), UP), 0, 0); return; }
      if (RT && dir.near) { g.tm = G.add(k, G.mul(dir, dir.near / 2)); put(g.tm, TA, 2); return; } // chữ xoay, DIMATFIT 0–2: không có đoạn ngang
      const q = hook ? G.add(k, G.mul(dir, A)) : k; if (hook) seg(k, q); put(G.add(q, G.mul(dir, W / 2)), TA, 2);
    };
    const inA = () => { arrow(at(r), u, 1); if (dia) arrow(at(-r), nu, 0); }, outA = () => arrow(at(r), nu, 1);
    const far = (z) => { if (dia) { arrow(at(-r), u, 0); ln(-z, -r - cut[0]); } }; // mũi tên phía bên kia, lật ra ngoài
    if (tm === 2) { // chữ để tự do, không đường dẫn
      const x0 = d - W / 2, x1 = d + W / 2, all = x0 <= lo && x1 >= r, on = (a, b) => x1 > a && x0 < b, out = !all && !FU && (on(dia ? r - A : r, r + gap) || on(dia ? lo - gap : lo, lo + A));
      if (out) { outA(); ln(r + cut[1], r + 2 * A); far(r + 2 * A); ln(lo, r); } else { inA(); if (all || x0 >= r) ln(lo + c0, r - c1); else { ln(lo + c0, x0); ln(x1, r - c1); } }
      g.tm = e.tp; g.tu = true; put(e.tp, (d > r ? toh : tih) ? TA : rr.r, 2); return;
    }
    if (fit === 3 || tm === 1) { // chữ theo con trỏ
      const inn = d <= r && !tix, drop = u.y < 0 && +st.dimtad ? 1.02 * th : 0; // hướng xuống: chữ ngang nằm trên đoạn ngang, lùi thêm để không đè mũi tên
      if (inn) {
        g.tu = true; arrow(at(r), u, 1); if (tih) { const K = Math.min(d, r - 2 * A - drop); ln(K, r - cut[1]); level(K, G.mul(hd, -1), 0); return; }
        const t = Math.min(d, r - 2 * A - W / 2); ln(t + (tad ? -W : W) / 2, r - cut[1]); along(t); g.tm = at(t); return;
      }
      outA(); if (tofl) { ln(lo, r); far(FU ? r : r + 2 * A); } const d0 = tix ? 0 : d;
      if (tix ? tih : toh) { const K = Math.max(d0, r + 2 * A + drop); g.tu = !tix && d0 > r + 2 * A + drop; ln(r + cut[1], K); level(K, hd, tad && !tix ? 1 : 0); if (tix) delete g.tm; return; }
      const t = Math.max(d0, r + 2 * A + W / 2); ln(r + cut[1], t + (tad ? W : -W) / 2); along(t); if (!tix) { g.tm = at(t); g.tu = d0 > r + 2 * A + W / 2; } return;
    }
    // DIMATFIT 0, 1, 2
    const L = r - lo, sep = tih || !tad, ca = Math.cos(TA), sa = Math.sin(TA), Wx = tih ? Math.min(W / Math.abs(u.x * ca + u.y * sa), (1.045 * th + 2 * gap) / Math.abs(u.y * ca - u.x * sa)) : W, ge = (x) => L >= x - 1e-9 * (1 + L); // Wx: phần đường kích thước bị chữ che
    const fa = FU || ge((dia ? 2 : 1) * A + 2 * gap), both = sep ? ge(Wx + (FU ? 0 : dia ? 2 * A + 2 * gap : 3 * A)) : ge(W) && fa, semi = !both && sep && !dia && !FU && ge(Wx + A + 2 * gap);
    const tin = both || semi || !!tix || (fit === 1 && ge(tih && !FU && !RT ? Wx + A + 2 * gap : Wx)), ain = both || (!semi && (tin ? FU : fit === 2 && fa));
    if (tin) {
      const t = dia ? 0 : ((both && !FU) || semi ? r - A : r) / 2, a = lo + (ain ? c0 : 0), b = r - (ain ? c1 : 0);
      if (ain) inA(); else { outA(); ln(r + cut[1], r + 2 * A); far(r + 2 * A); }
      if (ain || tofl) { if (sep) { ln(a, Math.max(a, t - Wx / 2)); ln(Math.min(b, t + Wx / 2), b); } else ln(a, b); }
      if (tih) put(at(t), TA, 2); else along(t); return;
    }
    if (ain) { inA(); ln(lo + c0, r - c1); } else { outA(); if (tofl) { ln(lo, r); far(r + (FU ? A : 2 * A)); } }
    const K = r + (ain ? A : 2 * A), k0 = r + (ain ? 0 : cut[1]); if (toh) { ln(k0, K); level(K, RT ? { x: hd.x, y: 0, near: Wx } : hd, tad ? 2 : 0); } else { ln(k0, K + (tad ? W : 0)); along(K + W / 2); }
    delete g.tm; // tâm chữ
  };
  /** Điểm đặt chữ (tp) của kích thước bán kính, đường kính đọc từ tệp: ở hướng tâm → pc sao cho chữ dựng lại nằm đúng tại q (mã 11) */
  E.radialTp = (e, st, pc, q) => {
    if (G.dist(e.c, pc) < 1e-9 || +(st && st.dimtmove) === 2) return e.tp; const u = G.norm(G.sub(pc, e.c)), T = (p) => G.dot(G.sub(p, e.c), u); let d = Math.max(T(q), e.r * 1e-3);
    const x = Object.assign({}, e, { bg: null, tol: null }); for (let i = 0; i < 3; i++) { x.tp = G.add(e.c, G.mul(u, d)); const D = T(q) - T(E.dimTm(x, st).p); if (Math.abs(D) < 1e-9) break; const n = Math.max(d + D, e.r * 1e-3); if ((n > e.r) !== (d > e.r)) break; d = n; }
    return G.add(e.c, G.mul(u, d));
  };
  /** Mã 11 (p), cờ 128 của mã 70 (u: chữ đặt tay), độ dài đường dẫn mã 40 (l; khác 0 thì AutoCAD coi như chữ đặt tay) khi ghi kích thước; hình đọc từ tệp chưa sửa: giữ như tệp */
  E.dimTm = (e, st) => { const g = E.dimGeom(e, st); return { p: g.tm || E.dimTextMid(e, st), u: g.tu ? 128 : 0, l: g.tl || 0 }; };
  /** Tâm chữ của kích thước */
  E.dimTextMid = (e, st) => { if (e.tol && e.tol.mode && e.tol.mode !== 'none' && !(e.bg && e.bsig === E.dimSig(e))) return E.dimTextMid(Object.assign({}, e, { tol: null, bg: null }), st); const t = E.dimGeom(e, st).texts[0]; if (!t) return e.p3 || e.tp || e.c; const k = t.va === 0 ? 0.51 * t.h : 0; return { x: t.p.x - Math.sin(t.rot || 0) * k, y: t.p.y + Math.cos(t.rot || 0) * k }; };
  /** Điểm neo của chữ chưa đặt tay: tâm chữ, hoặc điểm của đường kích thước (cung) ngay dưới, trên chữ khi DIMTAD khác 0 */
  E.dimAnchor = (e, st) => {
    const m = E.dimTextMid(e, st), v = E.dimVars(e, st), k = v.dimscale || 1; if (!+v.dimtad || +v.dimtmove === 2) return m;
    if (e.dt === 'angular') return +v.dimtmove ? m : G.polar(e.c, G.ang(e.c, m), e.r); const n = G.perp(E.dimDir(e)), h = G.dot(G.sub(m, e.p3), n); return Math.abs(h) <= (v.dimtxt + 2 * v.dimgap) * k ? G.sub(m, G.mul(n, h)) : m;
  };
  /** Đặt chữ kích thước thẳng, góc tại điểm q (như kéo grip chữ của AutoCAD); DIMTMOVE 0: đường kích thước đi theo chữ */
  E.dimPlace = (e, st, q) => {
    const tm = +E.dimVars(e, st).dimtmove; e.tp = G.copy(q); if (tm) return e; if (e.dt === 'angular') { e.r = Math.max(1e-9, G.dist(e.c, q)); return e; }
    e.p3 = G.copy(q); const n = G.perp(E.dimDir(e)), a = E.dimGeom(e, st).tm || q; e.p3 = G.add(e.p3, G.mul(n, G.dot(G.sub(q, a), n))); return e;
  };
  /** Hình học hiển thị của kích thước: lines, arcs, arrows (tam giác), texts */
  E.dimGeom = (e, st0) => {
    if (e.bg && e.bsig === E.dimSig(e)) return e.bg; // đúng hình AutoCAD đã dựng (kiểu kích thước, mũi tên, chữ của file)
    const st = E.dimVars(e, st0);
    const k = st.dimscale || 1;
    const asz = ((st.dimblk === 'tick' && st.dimtsz) || st.dimasz) * k, dle = (+st.dimdle || 0) * k, exo = st.dimexo * k, exe = st.dimexe * k, gap = st.dimgap * k, th = st.dimtxt * k;
    const g = { lines: [], arcs: [], arrows: [], texts: [] }, xl = [], ext = (a, b) => { xl.push(g.lines.length); g.lines.push([a, b]); }, hide = [+st.dimse1, +st.dimse2]; // xl: các nét là đường gióng (màu DIMCLRE; DIMSE1, DIMSE2: ẩn)
    if (+st.dimclrd || +st.dimclre || +st.dimclrt) g.cl = { d: +st.dimclrd || 0, e: +st.dimclre || 0, t: +st.dimclrt || 0, xl };
    const tick = st.dimblk === 'tick', two = !tick && (st.dimblk1 || st.dimblk2), N = [two ? st.dimblk1 || 'closed' : st.dimblk, two ? st.dimblk2 || 'closed' : st.dimblk];
    const SH = N.map((n) => (tick ? null : arrowShape(n, CAD.curDoc))); // hình khối của từng đầu (null: tam giác đặc)
    const full = N.map((n, i) => tick || (!!SH[i] && FULL.has(n === 'dot' ? '_DOTSMALL' : bare(n)))), cut = full.map((f, i) => (f || !SH[i] ? 0 : asz)); // phần đường kích thước nằm dưới mũi tên
    const arrow = (tip, dir, end = 0) => {
      dir = G.norm(dir); const q = SH[end];
      if (tick && e.dt === 'angular') putArrow(g, null, 2 * asz, tip, dir); // kích thước góc không có gạch chéo: AutoCAD vẽ mũi tên đặc dài gấp đôi DIMTSZ
      else if (tick) {
        const t = G.norm(G.rot(dir, { x: 0, y: 0 }, Math.PI / 4));
        const q2 = G.mul(t, asz * Math.SQRT2); g.lines.push([G.sub(tip, q2), G.add(tip, q2)]); // như AutoCAD: mỗi phía DIMTSZ theo cả hai chiều
      } else putArrow(g, q, asz, tip, dir);
    };
    const s = E.dimText(e, st), tad = +st.dimtad, RT = e.ta != null, TA = RT ? e.ta : 0, ct = Math.cos(TA), sat = Math.sin(TA); // e.ta: góc chữ riêng (mã 53, góc tuyệt đối): chữ nằm giữa đường kích thước, không theo DIMTAD
    // DIMTIH / DIMTOH (chữ ở trong / ở ngoài nằm ngang). flat: ô chữ nằm ngang (rộng W, cao HH) chiếm bao nhiêu trên đường hướng d; b: bề dài cần có để chữ vừa, x: phần đường bị chữ che
    const HH = 1.022 * th + 2 * gap, sgn = (x, y) => (x > 1e-7 || (x > -1e-7 && y > 0) ? 1 : -1);
    const flat = (d, W) => { const c = Math.abs(d.x * ct + d.y * sat), q = Math.abs(d.y * ct - d.x * sat); return { b: W * c + HH * q, x: Math.min(c > 1e-9 ? W / c : Infinity, q > 1e-9 ? HH / q : Infinity) }; };
    // chữ nối từ điểm k theo hướng d (up: phía trên chữ): DIMTAD khác 0: nằm trên đoạn dài hk + len (len 0: không vẽ), chữ cách k một đoạn hk; DIMTAD 0: đứng sau đoạn dài hk
    const land = (k, d, up, rot, W, hk, len) => {
      const q = G.add(k, G.mul(d, hk)), c = G.add(q, G.mul(d, W / 2)); if (RT) { if (hk) g.lines.push([k, q]); g.texts.push({ p: c, rot: TA, s, h: th, ha: 1, va: 2 }); return; } if (tad ? len : hk) g.lines.push([k, tad ? G.add(k, G.mul(d, hk + len)) : q]);
      g.texts.push(tad ? { p: G.add(c, G.mul(up, tad === 4 ? -gap - th : gap)), rot, s, h: th, ha: 1, va: 0 } : { p: c, rot, s, h: th, ha: 1, va: 2 });
    };
    // DIMJUST 3, 4: chữ dọc theo đường gióng (tới điểm d trên đường kích thước, hướng w), ở phía ngược chiều đọc ur của đường kích thước; đường gióng kéo dài hết chữ
    const J = e.tp ? 0 : +st.dimjust, sideText = (d, w, ur, W, x1, ex = exe) => {
      const q = readable(Math.atan2(w.y, w.x)).r, U = { x: -Math.sin(q), y: Math.cos(q) }, c = G.add(d, G.mul(w, exe + W / 2)); if (!tad || RT) { g.texts.push({ p: c, rot: RT ? TA : q, s, h: th, ha: 1, va: 2 }); return; }
      ext(G.add(d, G.mul(w, ex)), G.add(d, G.mul(w, x1))); const below = (G.dot(U, ur) > 0) !== (tad === 4); if (ex !== exe) { g.texts.push({ p: G.add(c, G.mul(ur, (tad === 4 ? 1 : -1) * (gap + 0.51 * th))), rot: q, s, h: th, ha: 1, va: 2 }); return; } /* đường gióng nghiêng: chữ lùi theo phương đường kích thước */ g.texts.push({ p: G.add(c, G.mul(U, below ? -gap - 1.02 * th : gap)), rot: q, s, h: th, ha: 1, va: 0 });
    };
    if (e.dt === 'linear' || e.dt === 'aligned') {
      const u = E.dimDir(e); const n = G.perp(u), w = E.dimObl(e, u), wk = G.len(w);
      const d1 = G.add(e.p1, G.mul(w, G.dot(G.sub(e.p3, e.p1), n)));
      const d2 = G.add(e.p2, G.mul(w, G.dot(G.sub(e.p3, e.p2), n)));
      [[e.p1, d1], [e.p2, d2]].forEach(([p, d], i) => {
        const v = G.sub(d, p); const L = G.len(v); if (L < 1e-9 || hide[i]) return;
        const vn = G.mul(v, 1 / L); ext(G.add(p, G.mul(vn, Math.min(exo * wk, L))), G.add(d, G.mul(vn, exe * wk)));
      });
      const meas = G.dist(d1, d2);
      const u1 = meas > 1e-9 ? G.norm(G.sub(d1, d2)) : G.mul(u, -1);
      const v = G.mul(u1, -1), at = (t) => G.add(d1, G.mul(v, t)); // at(t): điểm trên đường kích thước, t tính từ đường gióng thứ nhất
      const rr = readable(Math.atan2(u.y, u.x)); const up = { x: -Math.sin(rr.r), y: Math.cos(rr.r) };
      const W = E.dimTextWidth(e, st, s, th) + 2 * gap, FU = full[0] && full[1], tm = +st.dimtmove, hz = Math.abs(v.y) < 1e-6, tih = RT || (+st.dimtih && !hz), toh = RT || (+st.dimtoh && !hz); // đường kích thước nằm ngang: chữ vốn đã ngang
      const fl = flat(v, W), Wx = tih ? fl.x : W, sep = tih || !tad, F = dimFit(st, meas, tih ? fl.b : W, asz, 2 * gap, FU, sep, Wx + 2 * gap);
      const af = FU || meas >= 2 * asz + 2 * gap - 1e-9 * (1 + meas), J3 = J === 3 || J === 4, SD = J3 ? [0, 0] : [+st.dimsd1 ? 1 : 0, +st.dimsd2 ? 1 : 0], sd = SD[0] || SD[1], back = SD[1] ? J !== 1 : J === 1; if (J3) { F.t = true; F.a = af; }
      const off = F.a && !tick ? asz : 2 * asz; let tc = F.t || tm ? meas / 2 : back ? -off - W / 2 : meas + off + W / 2, brk = sep && F.t && !J3, lvl = F.t ? tih : toh; // lvl: chữ nằm ngang; tc: tâm chữ dọc đường kích thước
      let lo = 0, hi = meas; if (!F.t && !tm) { const x = off + (tad && !toh ? W : 0); if (back) lo = -x; else hi = meas + x; } // đường kích thước kéo ra ngoài tới hết chữ
      if (F.t && (J === 1 || J === 2)) { const x = Math.min(meas / 2, (tick ? 2 * asz : asz) + (sd && !sep ? 0 : gap) + Wx / 2); tc = J === 1 ? x : meas - x; } // DIMJUST 1, 2: cạnh đường gióng thứ nhất, thứ hai
      let pos = F.t ? 0 : 3, open = sep; // pos: chữ đặt tay nằm trên đường kích thước (0), cùng hàng ở ngoài (1), nơi khác (2); 3: chữ tự ra ngoài. open: đường kích thước chừa chỗ chữ
      let place = null; // chữ đặt tay (e.tp: điểm người dùng chỉ, mã 11): vẽ chữ sau khi vẽ đường kích thước
      const tilt = (k, X, hk) => { const w = (W - 2 * gap) / 2 * X.x; g.lines.push([k, G.add(k, G.mul(X, tad ? hk + W : hk))]); g.texts.push({ p: { x: k.x + X.x * (hk + gap) + w * ct, y: k.y + w * sat }, rot: TA, s, h: th, ha: 1, va: 2 }); }; // chữ xoay ở cuối đường dẫn: quay quanh mép chữ phía đường dẫn
      if (e.tp) { // như AutoCAD 2027. DIMTMOVE 0: đường kích thước đi theo chữ; 1: chữ rời đường kích thước thì có đường dẫn; 2: chữ để tự do
        const q = G.sub(e.tp, d1), y = G.dot(q, up); tc = G.dot(q, v); const inn = tc >= 0 && tc <= meas, over = !tad || tm === 2; F.t = true; F.a = af; lvl = inn ? tih : toh; brk = false; lo = 0; hi = meas;
        const w2 = (lvl ? fl.x : W) / 2, on = tm === 2 ? Math.abs(y) < HH / 2 : !tm || Math.abs(y) <= asz + gap; g.tm = e.tp; g.tu = true; pos = !on ? 2 : inn ? 0 : 1; open = (over || lvl) && (!tm || Math.abs(y) < HH / 2);
        const put = (p, l) => g.texts.push(tad && !l && tm !== 2 ? { p: G.add(p, G.mul(up, tad === 4 ? -gap - th : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 } : { p, rot: l ? TA : rr.r, s, h: th, ha: 1, va: 2 });
        if (inn && on) {
          if ((over || lvl) && (!tm || Math.abs(y) < HH / 2)) { if (!FU && (tc - w2 < asz - 1e-9 || tc + w2 > meas - asz + 1e-9)) F.a = false; brk = tc - w2 >= 0 && tc + w2 <= meas && (!tm || F.a); if (tick && !brk) { g.lines.push([at(0), at(-2 * asz)], [at(meas), at(meas + 2 * asz)]); } }
          const p = tm ? e.tp : at(tc); place = () => put(p, lvl);
        } else if (tm === 2) place = () => put(e.tp, lvl);
        else if (on) { // chữ ở ngoài, cùng hàng: đường kích thước kéo tới chữ; chữ không lấn vào mũi tên
          const sg = tc < 0 ? -1 : 1, t0 = sg < 0 ? 0 : meas; if (!FU && +st.dimatfit < 2) F.a = false;
          const o2 = F.a && !tick ? asz : 2 * asz, hook = Math.abs(v.y) > Math.sin(Math.PI / 12), hk = tad || !hook ? 0 : asz, Xh = { x: sgn(v.x * sg, v.y * sg), y: 0 }, hr = RT && !tm && +st.dimtoh && hook ? asz : 0, fr = RT ? (tm ? W / 2 : (hr + (hr ? flat(Xh, W).x : fl.x) / 2) * Math.abs(v.x)) : 0, half = RT ? (tm ? fl.x / 2 : fr) : toh ? (hk + W / 2) * Math.abs(v.x) : W / 2, x = Math.max((tc - t0) * sg, o2 + half);
          const K = t0 + sg * (RT ? x - fr : toh ? x - half : x + (tad ? W : -W) / 2); if (sg < 0) lo = Math.min(0, K); else hi = Math.max(meas, K); tc = t0 + sg * x;
          place = RT ? () => { const k = at(K), q = G.add(k, G.mul(Xh, hr)); if (hr) g.lines.push([k, q]); g.tm = tm ? at(tc) : G.add(q, G.mul(Xh, (hr ? flat(Xh, W).x : fl.x) / 2)); put(g.tm, true); } : toh ? () => { land(at(K), { x: sgn(v.x * sg, v.y * sg), y: 0 }, { x: 0, y: 1 }, 0, W, hk, hook ? W - gap : 0); g.tm = G.add(at(K), { x: sgn(v.x * sg, v.y * sg) * (hk + W / 2), y: 0 }); } : () => { put(at(tc), false); g.tm = at(tc); };
        } else { // đường dẫn từ giữa đường kích thước tới chữ
          const M = at(meas / 2), d = G.sub(e.tp, M), X = toh || RT ? { x: d.x > -1e-9 ? 1 : -1, y: 0 } : G.mul({ x: Math.cos(rr.r), y: Math.sin(rr.r) }, d.x * Math.cos(rr.r) + d.y * Math.sin(rr.r) > -1e-9 ? 1 : -1), hk = tad ? 0 : 2 * gap, k0 = G.sub(e.tp, G.mul(X, gap + hk));
          place = () => { g.lines.push([M, k0]); if (RT) tilt(k0, X, hk); else land(k0, X, toh ? { x: 0, y: 1 } : up, toh ? 0 : rr.r, W, hk, W); };
        }
      }
      // DIMSD1, DIMSD2: chỉ còn nửa đường kích thước phía mũi tên kia, tới sát chữ (đo từ AutoCAD 2027). Tính như thể nửa còn lại ở cuối (t = meas), nửa kia thì đối xứng
      const half1 = () => {
        const R = !!SD[0], w2 = (lvl ? fl.x : W) / 2, c = cut[R ? 1 : 0], x0 = R ? tc - w2 : meas - tc - w2, x1 = x0 + 2 * w2, H = R ? hi : meas - lo, L = R ? lo : meas - hi, D = R ? d2 : d1, nd = R ? u1 : v; // nd: từ mũi tên vào giữa
        const put = (a, b) => { if (b - a > 1e-9) g.lines.push(R ? [at(a), at(b)] : [at(meas - b), at(meas - a)]); }, own = x0 + w2 > meas;
        let a = pos === 0 ? (open ? x1 : x0) : tm === 1 ? 0 : (pos === 1 || (pos === 3 && !tm)) && !own ? (tm ? meas : L) : pos === 3 ? (F.a ? meas / 2 : meas) : meas - 2 * asz; if (a !== L) a = Math.max(a, 0); // chữ ở ngoài phía bị ẩn: đường kéo tới chữ; có đường dẫn: vẽ cả đường
        if (F.a) { put(a, meas - c); if (tick && dle) g.lines.push([D, G.sub(D, G.mul(nd, dle))]); arrow(D, G.mul(nd, -1), R ? 1 : 0); }
        else { if (!(+st.dimtix && +st.dimsoxd && !e.tp)) { put(meas + c, meas + 2 * asz); arrow(D, nd, R ? 1 : 0); } if (!(pos === 0 && open)) put(a, meas); }
        if (H > meas) put(meas, H);
      };
      const dl = (a, b, inner) => { // đoạn đường kích thước, chừa chỗ chữ khi chữ nằm trên đường; chữ che hết thì vẽ cả đoạn
        if (b - a < 1e-9) return; const w2 = (lvl ? fl.x : W) / 2, x0 = tc - w2, x1 = tc + w2; if (!brk || !inner || x1 <= a || x0 >= b || (x0 <= a && x1 >= b)) { g.lines.push([at(a), at(b)]); return; }
        if (x0 - a > 1e-9) g.lines.push([at(a), at(x0)]); if (b - x1 > 1e-9) g.lines.push([at(x1), at(b)]);
      };
      if (sd) { if (!(SD[0] && SD[1])) half1(); }
      else if (F.a) {
        dl(cut[0], meas - cut[1], true); if (hi > meas) dl(meas, hi); if (lo < 0) dl(lo, 0);
        if (tick && dle) g.lines.push([G.add(d1, G.mul(u1, dle)), d1], [d2, G.sub(d2, G.mul(u1, dle))]);
        arrow(d1, u1, 0); arrow(d2, G.mul(u1, -1), 1);
      } else {
        const bare0 = +st.dimtix && +st.dimsoxd && !e.tp; // DIMSOXD: bỏ mũi tên không đủ chỗ
        if (!bare0) { dl(Math.min(-2 * asz, lo), -cut[0]); dl(meas + cut[1], Math.max(meas + 2 * asz, hi)); arrow(d1, v, 0); arrow(d2, u1, 1); }
        if (+st.dimtofl || bare0) dl(0, meas, true); // DIMTOFL 0: giữa hai đường gióng để trống
      }
      if (tick && sep && F.t && !e.tp && !J3 && !sd && !+st.dimsoxd && meas < Wx + 2 * gap) { dl(-2 * asz, 0); dl(meas, meas + 2 * asz); }
      if (place) place();
      else if (J3) { const d = J === 3 ? d1 : d2, w = G.sub(d, J === 3 ? e.p1 : e.p2); sideText(d, G.len(w) > 1e-9 ? G.norm(w) : up, { x: Math.cos(rr.r), y: Math.sin(rr.r) }, W, exe * wk + W, exe * wk); }
      else if (!F.t && tm) { // DIMTMOVE 1: chữ có đường dẫn; 2: chữ nằm trên, không đường dẫn. Chữ ở phía con trỏ; phía dưới chữ thì lùi thêm một chiều cao chữ
        const H = +st.dimtoh || RT, side = G.dot(G.sub(e.p3, e.p1), up) < -1e-9 ? -1 : 1, D0 = (H ? exe + 0.5 * gap + 1.022 * th : exe + 1.5 * gap + 0.51 * th) + (side < 0 ? 1.022 * th : 0), D = Math.max(asz, D0);
        const N = G.mul(up, side), M = at(meas / 2), m = G.add(M, G.mul(N, D)), rd = H ? { x: sgn(N.x, 1), y: 0 } : { x: Math.cos(rr.r), y: Math.sin(rr.r) }, U = H ? { x: 0, y: 1 } : up, rot = H ? TA : rr.r;
        if (tm === 2) g.texts.push({ p: m, rot, s, h: th, ha: 1, va: 2 }); else {
          const k0 = H ? m : G.add(m, G.mul(rd, 0.3 * D)), hk = tad ? 0 : 2 * gap; if (RT) { g.lines.push([M, k0]); tilt(k0, rd, hk); } else if (toh || D0 >= asz + gap) { g.lines.push([M, k0]); land(k0, rd, U, rot, W, hk, W); }
          else { const t = G.add(k0, G.mul(rd, hk + gap)); g.texts.push(tad ? { p: G.add(t, G.mul(U, tad === 4 ? -gap - th : gap)), rot, s, h: th, ha: 1, va: 0 } : { p: t, rot, s, h: th, ha: 1, va: 2 }); } // mũi tên lớn: AutoCAD bỏ đường dẫn
        }
      } else if (!F.t && RT) { // chữ xoay ở ngoài: luôn nối theo phương ngang; DIMTOH: thêm đoạn ngang khi đường kích thước nghiêng trên 15°
        const h2 = +st.dimtoh && Math.abs(v.y) > Math.sin(Math.PI / 12), X = { x: back ? -sgn(v.x, v.y) : sgn(v.x, v.y), y: 0 }, k = at(back ? lo : hi), q = h2 ? G.add(k, G.mul(X, asz)) : k; if (h2) g.lines.push([k, q]);
        g.texts.push({ p: G.add(q, G.mul(X, (h2 ? flat(X, W).x : fl.x) / 2)), rot: TA, s, h: th, ha: 1, va: 2 });
      } else if (!F.t && toh) { const hook = Math.abs(v.y) > Math.sin(Math.PI / 12); land(at(back ? lo : hi), { x: back ? -sgn(v.x, v.y) : sgn(v.x, v.y), y: 0 }, { x: 0, y: 1 }, 0, W, tad || !hook ? 0 : asz, hook ? W - gap : 0); } // nghiêng dưới 15°: không có đoạn ngang
      else if (tad && !lvl) g.texts.push({ p: G.add(at(tc), G.mul(up, tad === 4 ? -gap - th : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 });
      else g.texts.push({ p: at(tc), rot: lvl ? TA : rr.r, s, h: th, ha: 1, va: 2 });
      if (SD[0] && SD[1]) g.lines.length = xl.length; // ẩn cả hai nửa: chỉ còn chữ và đường gióng
      g.defPts = [d1, d2];
    } else if (e.dt === 'radius' || e.dt === 'diameter') radialGeom(e, st, s, { g, asz, gap, th, tick, full, cut, arrow });
    else if (e.dt === 'angular') {
      const r = e.r; const sw = G.sweep(e.a1, e.a2);
      [[e.a1, e.q1], [e.a2, e.q2]].forEach(([a, q], i) => {
        const dq = q ? G.dist(e.c, q) : 0;
        if (r > dq + 1e-9 && !hide[i]) ext(G.polar(e.c, a, dq + exo), G.polar(e.c, a, r + exe));
      });
      const hf = SH.map((q, i) => (cut[i] && asz < r ? Math.asin(asz / 2 / r) : 0)); // khối mũi tên: đuôi nằm trên cung, cung cắt ngắn đúng dây cung cỡ mũi tên
      const W = E.dimTextWidth(e, st, s, th) + 2 * gap, FU = full[0] && full[1], am = e.a1 + sw / 2, tih = RT || (+st.dimtih && Math.abs(Math.cos(am)) > 1e-6), sep = tih || !tad;
      const Wt = sep ? (tih ? flat({ x: -Math.sin(am), y: Math.cos(am) }, W).b : W) + 2 * gap : W, F = dimFit(st, r * sw, Wt, asz, 0, FU, true);
      const J3 = J === 3 || J === 4, SD = J3 ? [0, 0] : [+st.dimsd1 ? 1 : 0, +st.dimsd2 ? 1 : 0], sd2 = +st.dimsd1 && +st.dimsd2, both = r * sw >= Wt + (FU ? 0 : 2 * asz) - 1e-9 * (1 + r * sw), hw = [0, 0]; let at = am; // hw: góc bị chữ che ở hai bên; mũi tên phải ra ngoài thì cung không ngắt; at: góc của tâm chữ
      const box = (P, l, rot) => { // khoảng góc của cung (tính từ am) nằm trong ô chữ tâm P; chữ dọc theo cung: chỉ xét bề rộng
        const q = G.rot(G.sub(e.c, P), { x: 0, y: 0 }, -rot), hh = l ? HH / 2 : r * 0.9, out = [], add = (t) => { const x = q.x + r * Math.cos(t), y = q.y + r * Math.sin(t); if (Math.abs(x) <= W / 2 + 1e-6 && Math.abs(y) <= hh + 1e-6) { const d = t + rot - am; out.push(Math.atan2(Math.sin(d), Math.cos(d))); } };
        for (const k of [-1, 1]) { const a = Math.acos((k * W / 2 - q.x) / r), b = Math.asin((k * hh - q.y) / r); if (a === a) { add(a); add(-a); } if (b === b) { add(b); add(Math.PI - b); } } return out.length > 1 ? [Math.min(...out), Math.max(...out)] : null;
      };
      let place = null, away = 0, rt = r; const af = FU || r * sw >= 2 * asz + 2 * gap - 1e-9;
      const cover = (h, cutIt) => { const z = sw / 2, A0 = 2 * Math.asin(Math.min(1, asz / 2 / r)); if (!h || h[1] <= -z || h[0] >= z) return; if (!FU && (h[0] < A0 - z - 1e-9 || h[1] > z - A0 + 1e-9)) F.a = false; if (cutIt && F.a && h[0] >= -z && h[1] <= z) { hw[0] = -h[0]; hw[1] = h[1]; } }; // chữ đè lên mũi tên: mũi tên ra ngoài, cung không ngắt
      if (e.tp) { // chữ đặt tay. DIMTMOVE 0: cung đi qua chữ; 1: chữ nằm ngang, rời cung thì có đường dẫn; 2: chữ để tự do
        const tm = +st.dimtmove, a = G.ang(e.c, e.tp), phi = Math.atan2(Math.sin(a - am), Math.cos(a - am)), inn = Math.abs(phi) <= sw / 2, rho = G.dist(e.c, e.tp), rr = readable(a - Math.PI / 2); g.tm = e.tp; g.tu = true; F.t = true; F.a = af; at = am + phi; if (!inn) away = 1; if (tm) rt = rho;
        if (!tm) { const l = RT || (inn ? +st.dimtih : +st.dimtoh), P = G.polar(e.c, a, r); if (inn) cover(box(P, l, l ? TA : rr.r), l || !tad); place = () => g.texts.push(tad && !l ? { p: G.polar(e.c, a, r + (rr.flip ? -1 : 1) * (tad === 4 ? -gap - th : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 } : { p: P, rot: l ? TA : rr.r, s, h: th, ha: 1, va: 2 }); }
        else if (tm === 2 || Math.abs(rho - r) <= asz + gap) { const l = RT || tm === 1; if (l || Math.abs(rho - r) < HH / 2) cover(box(e.tp, l, l ? TA : rr.r), true); place = () => g.texts.push({ p: e.tp, rot: l ? TA : rr.r, s, h: th, ha: 1, va: 2 }); }
        else { away = 2; place = () => { const M = G.polar(e.c, am, r), X = M.x >= e.tp.x ? 1 : -1, q = { x: e.tp.x + X * W / 2, y: e.tp.y }, k = { x: q.x + X * asz, y: q.y }; g.lines.push([M, k], [k, q]); g.texts.push({ p: e.tp, rot: TA, s, h: th, ha: 1, va: 2 }); }; }
      } else if (J3) { F.t = true; F.a = af; }
      else if (F.t && both && (J === 1 || J === 2)) { // DIMJUST 1, 2: cạnh đầu, cuối cung (AutoCAD tính từ đầu ngược chiều kim đồng hồ)
        const d = 2 * Math.asin(Math.min(1, (tick ? 0 : asz / 2) / r)) + (tih ? (Wt / 2 + gap) / r : 2 * Math.asin(Math.min(1, W / 4 / r)) + (sep ? 2 * gap / r : 0)), f = Math.max(0, sw / 2 - d) * (J === 1 ? 1 : -1); at = am + f;
        if (sep) { const h = box(G.polar(e.c, at, r), tih, tih ? TA : readable(at - Math.PI / 2).r); if (h) { hw[0] = -h[0]; hw[1] = h[1]; } }
      } else if (sep && F.t && both) {
        if (!tih) hw[0] = hw[1] = W / 2 / r; else { // cung cắt bốn cạnh ô chữ nằm ngang
          const A0 = am - TA, o = G.polar({ x: 0, y: 0 }, A0, r), hit = [Infinity, Infinity], add = (t) => { if (!(Math.abs(r * Math.cos(t) - o.x) <= W / 2 + 1e-6 && Math.abs(r * Math.sin(t) - o.y) <= HH / 2 + 1e-6)) return; const d = Math.atan2(Math.sin(t - A0), Math.cos(t - A0)), i = d < 0 ? 0 : 1; hit[i] = Math.min(hit[i], Math.abs(d)); };
          for (const k of [-1, 1]) { const a = Math.acos((o.x + k * W / 2) / r), b = Math.asin((o.y + k * HH / 2) / r); add(a); add(-a); add(b); add(Math.PI - b); }
          if (hit[0] < sw / 2 && hit[1] < sw / 2) { hw[0] = hit[0]; hw[1] = hit[1]; }
        }
      }
      if (sd2) F.t = true; const sd1 = (SD[0] || SD[1]) && F.t && F.a && away < 2; // DIMSD1, DIMSD2: AutoCAD chỉ ẩn một nửa cung khi chữ và mũi tên đều ở trong; ẩn cả hai thì chữ luôn ở trong
      const da = [2 * Math.asin(Math.min(1, asz / 2 / r)), 2 * Math.asin(Math.min(1, asz / r))]; // góc ứng với dây cung một, hai cỡ mũi tên
      const arc = (a, b) => { if (b - a > 1e-9) g.arcs.push({ c: e.c, r, a1: a, a2: b }); };
      const mid = (a, b) => { if (hw[0] || hw[1]) { arc(a, am - hw[0]); arc(am + hw[1], b); } else arc(a, b); }; // cung giữa hai đường gióng, chừa chỗ chữ
      const s1 = G.polar(e.c, e.a1, r), s2 = G.polar(e.c, e.a2, r), a2 = e.a1 + sw;
      if (sd2) { /* không còn cung, mũi tên */ }
      else if (sd1) {
        const c = hw[0] || hw[1], w = Math.atan2(Math.sin(at - am), Math.cos(at - am)), h = c ? [hw[1], -hw[0]] : [w - W / 2 / rt, w + W / 2 / rt]; // chữ trên cung: nửa cung còn lại dài hết chữ; chữ ở ngoài: chỉ còn một đoạn sau mũi tên
        if (SD[0]) { arc(away ? a2 - da[1] : Math.max(e.a1, am + h[0]), a2 - 2 * hf[1]); arrow(s2, { x: -Math.sin(e.a2 - hf[1]), y: Math.cos(e.a2 - hf[1]) }, 1); }
        else { arc(e.a1 + 2 * hf[0], away ? e.a1 + da[1] : Math.min(a2, am + h[1])); arrow(s1, { x: Math.sin(e.a1 + hf[0]), y: -Math.cos(e.a1 + hf[0]) }, 0); }
      } else if (F.a) {
        if (2 * (hf[0] + hf[1]) < sw) mid(e.a1 + 2 * hf[0], a2 - 2 * hf[1]); if (!F.t) { const z = da[tick ? 1 : 0]; if (J === 1) arc(a2, a2 + z); else arc(e.a1 - z, e.a1); }
        arrow(s1, { x: Math.sin(e.a1 + hf[0]), y: -Math.cos(e.a1 + hf[0]) }, 0);
        arrow(s2, { x: -Math.sin(e.a2 - hf[1]), y: Math.cos(e.a2 - hf[1]) }, 1);
      } else {
        const bare0 = +st.dimtix && +st.dimsoxd;
        if (!bare0) { arc(e.a1 - da[1], e.a1 - da[0]); arc(a2 + da[0], a2 + da[1]); arrow(s1, G.sub(s1, G.polar(e.c, e.a1 - da[0], r)), 0); arrow(s2, G.sub(s2, G.polar(e.c, a2 + da[0], r)), 1); }
        if (+st.dimtofl || bare0) mid(e.a1, a2);
      }
      if (place) { const n = g.lines.length; place(); if (sd2) g.lines.length = n; }
      else if (J3) { const a = J === 3 ? e.a1 : a2, q = readable(am - Math.PI / 2).r; sideText(G.polar(e.c, a, r), G.polar({ x: 0, y: 0 }, a, 1), { x: Math.cos(q), y: Math.sin(q) }, W, gap + W); }
      else if (F.t) {
        const { flip } = readable(am - Math.PI / 2), rr = { r: G.normAng(at - Math.PI / 2 + (flip ? Math.PI : 0)), flip }; // chiều đọc theo giữa cung, như AutoCAD
        g.texts.push(tad && !tih ? { p: G.polar(e.c, at, r + (rr.flip ? -gap : gap)), rot: rr.r, s, h: th, ha: 1, va: 0 } : { p: G.polar(e.c, at, r), rot: tih ? TA : rr.r, s, h: th, ha: 1, va: 2 });
      } else { // chữ ra ngoài: đường thẳng tiếp tuyến với cung, phía đường gióng thứ nhất
        const J1 = J === 1, a0 = J1 ? a2 + da[F.a && !tick ? 0 : 1] : e.a1 - da[F.a && !tick ? 0 : 1], P0 = G.polar(e.c, a0, r), t = J1 ? { x: -Math.sin(a0), y: Math.cos(a0) } : { x: Math.sin(a0), y: -Math.cos(a0) }, low = Math.sin(am) <= 1e-9;
        if (+st.dimtoh || RT) { land(P0, { x: low !== J1 ? -1 : 1, y: 0 }, { x: 0, y: 1 }, 0, W, tick ? 2 * asz : asz, W); return g; } // chữ nằm ngang sau đoạn ngang dài bằng mũi tên
        // chữ nằm phía ngoài cung; giữa cung ở nửa dưới thì AutoCAD quay chữ lại và đặt phía trong
        if (tad) g.lines.push([P0, G.add(P0, G.mul(t, W))]);
        g.texts.push({ p: G.add(G.add(P0, G.mul(t, W / 2)), G.polar({ x: 0, y: 0 }, a0, !tad ? 0 : low ? -gap : gap)), rot: G.normAng(Math.atan2(t.y, t.x) + (low !== J1 ? Math.PI : 0)), s, h: th, ha: 1, va: tad ? 0 : 2 });
      }
    }
    return g;
  };

  /** Hình của kích thước chia theo màu: [{ col: màu riêng (null: màu của đối tượng), color, lines, arcs, arrows, texts }].
   *  Màu riêng lấy từ DIMCLRD / DIMCLRE / DIMCLRT (g.cl) hoặc từ khối *D của tệp (g.lc: từng nét, .cl: từng cung, mũi tên, chữ) */
  const dimSplit = new WeakMap();
  E.dimGroups = (e, g, doc, own) => {
    if (!g.cl && !g.hasCl) return [{ col: null, color: own, lines: g.lines, arcs: g.arcs, arrows: g.arrows, texts: g.texts, fill: g.fill }];
    let L = dimSplit.get(g); if (!L) {
      const m = new Map(), C = g.cl, of = (c) => { const k = c === 0 || c == null ? null : c === 256 ? 'BYLAYER' : c; let q = m.get(k); if (!q) { q = { col: k, lines: [], arcs: [], arrows: [], texts: [] }; m.set(k, q); } return q; }, X = C && new Set(C.xl);
      g.lines.forEach((l, i) => of(C ? (X.has(i) ? C.e : C.d) : g.lc && g.lc[i]).lines.push(l)); for (const k of ['arcs', 'arrows', 'texts']) g[k].forEach((x) => of(C ? (k === 'texts' ? C.t : C.d) : x.cl)[k].push(x)); L = [...m.values()]; const T = L.find((q) => q.texts.length); if (T && g.fill) T.fill = g.fill; dimSplit.set(g, L);
    }
    const free = !doc || own === doc.paintOf(e); return L.map((q) => Object.assign({}, q, { color: q.col == null || !free || !doc ? own : doc.paintOf({ type: 'dim', layer: e.layer, color: q.col, tr: e.tr, id: e.id }) }));
  };

  /* ---------- Tessellate: chuỗi điểm để chọn/bao/xuất ---------- */
  const arcPts = (c, r, a1, a2, full) => {
    const sw = full ? G.TAU : G.sweep(a1, a2);
    const n = Math.max(8, Math.min(256, Math.ceil(sw / (G.TAU / 96))));
    const out = []; for (let i = 0; i <= n; i++) out.push(G.polar(c, a1 + sw * i / n, r)); return out;
  };
  E.arcPts = arcPts;
  E.tess = (e, doc) => {
    switch (e.type) {
      case 'line': return [[e.p1, e.p2]];
      case 'circle': return [arcPts(e.c, e.r, 0, 0, true)];
      case 'arc': return [arcPts(e.c, e.r, e.a1, e.a2)];
      case 'pline': {
        const pts = []; const segs = E.plineSegs(e);
        if (!segs.length) return [e.pts.map(G.copy)];
        segs.forEach((s, i) => {
          if (s.k === 'L') { if (i === 0) pts.push(s.a); pts.push(s.b); }
          else { let a = arcPts(s.c, s.r, s.a1, s.a2); if (s.b < 0) a.reverse(); if (i > 0) a = a.slice(1); pts.push(...a); }
        });
        return [pts];
      }
      case 'text': { const c = E.textBox(e); return [[...c, c[0]]]; }
      case 'point': return [[e.p, e.p]];
      case 'solid': { const p = E.solidPts(e); return [[...p, p[0]]]; }
      case 'dim': {
        const g = E.dimGeom(e, E.dimSt(doc, e)); const out = g.lines.map((l) => l.slice());
        g.arcs.forEach((a) => out.push(arcPts(a.c, a.r, a.a1, a.a2)));
        g.arrows.forEach((a) => { if (a.pts) out.push([...a.pts, a.pts[0]]); else out.push(arcPts(a.c, a.r, 0, 0, true)); });
        g.texts.forEach((t) => { const c = E.textCorners({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }); out.push([...c, c[0]]); });
        return out;
      }
    }
    return [];
  };

  const hasTess = (e) => !!e.af || !!e.ldr; // đa tuyến mà mô-đun khác vẽ khác đi (REFEDIT phóng lệch, đường dẫn)
  const QA = [0, 1, 2, 3].map((k) => k * Math.PI / 2), QC = QA.map(Math.cos), QS = QA.map(Math.sin); // bốn góc phần tư
  E.bbox = (e, doc) => {
    const b = G.bboxEmpty();
    if (e.type === 'circle') return { minx: e.c.x - e.r, miny: e.c.y - e.r, maxx: e.c.x + e.r, maxy: e.c.y + e.r };
    if (e.type === 'arc') {
      const x = e.c.x, y = e.c.y, r = e.r, a1 = e.a1, sw = G.sweep(a1, e.a2), put = (c, s) => { const u = x + c * r, v = y + s * r; if (u < b.minx) b.minx = u; if (v < b.miny) b.miny = v; if (u > b.maxx) b.maxx = u; if (v > b.maxy) b.maxy = v; };
      put(Math.cos(a1), Math.sin(a1)); put(Math.cos(e.a2), Math.sin(e.a2));
      for (let k = 0; k < 4; k++) { const t = G.normAng(QA[k] - a1); if (t <= sw + 1e-9 || t >= G.TAU - 1e-9) put(QC[k], QS[k]); } // như G.angOnArc
      return b;
    }
    // đoạn thẳng, đa tuyến không cung: cùng các điểm E.tess trả về (đỉnh đầu đoạn đầu + đỉnh cuối mỗi đoạn khác 0), không tạo mảng
    if (e.type === 'line') { G.bboxAdd(b, e.p1); G.bboxAdd(b, e.p2); return b; }
    if (hasWidth(e)) for (const p of widePolys(e)) for (const q of p) G.bboxAdd(b, q); // phần tô của đa tuyến có bề rộng
    if (e.type === 'pline' && e.pts) {
      const P = e.pts, n = P.length, cnt = e.closed ? n : n - 1; let arc = false;
      for (let i = 0; i < cnt; i++) { const p = P[i]; if (p.b && Math.abs(p.b) > 1e-9) { arc = true; break; } }
      if (!arc) {
        let any = false;
        for (let i = 0; i < cnt; i++) { const p = P[i], q = P[(i + 1) % n]; if (G.eq(p, q, 1e-12)) continue; if (!any) { G.bboxAdd(b, p); any = true; } G.bboxAdd(b, q); }
        if (!any) for (const p of P) G.bboxAdd(b, p);
        return b;
      }
    }
    if (e.type === 'pline' && e.pts && !hasTess(e)) { // đa tuyến có cung: đúng các điểm chia của E.tess, không tạo mảng
      const P = e.pts, n = P.length, cnt = e.closed ? n : n - 1; let any = false;
      for (let i = 0; i < cnt; i++) {
        const p = P[i], q = P[(i + 1) % n]; if (G.eq(p, q, 1e-12)) continue;
        if (!(p.b && Math.abs(p.b) > 1e-9)) { if (!any) G.bboxAdd(b, p); any = true; G.bboxAdd(b, q); continue; }
        const a = G.bulgeArc(p, q, p.b), sw = G.sweep(a.a1, a.a2), m = Math.max(8, Math.min(256, Math.ceil(sw / (G.TAU / 96))));
        // cung sau đoạn đầu: E.tess bỏ điểm nối (trùng cuối đoạn trước)
        const k0 = any && p.b > 0 ? 1 : 0, k1 = any && p.b < 0 ? m - 1 : m; any = true;
        G.bboxArc(b, a.c.x, a.c.y, a.r, a.a1, sw, m, k0, k1);
      }
      if (any) return b;
    }
    for (const pl of E.tess(e, doc)) for (const p of pl) G.bboxAdd(b, p);
    return b;
  };

  /** Khoảng cách từ p đến đối tượng */
  E.hitDist = (e, p, doc) => {
    switch (e.type) {
      case 'line': return G.distToSeg(p, e.p1, e.p2);
      case 'circle': return Math.abs(G.dist(p, e.c) - e.r);
      case 'arc': case 'pline': {
        let d = Infinity; for (const P of E.prims(e)) d = Math.min(d, G.dist(p, E.primClosest(P, p)));
        if (d > 0 && hasWidth(e)) for (const P of widePolys(e)) { if (inWide(P, p)) return 0; for (let i = 0; i < P.length; i++) d = Math.min(d, G.distToSeg(p, P[i], P[(i + 1) % P.length])); }
        return d;
      }
      case 'point': return G.dist(p, e.p);
      case 'text': {
        const c = E.textBox(e); if (e.sk) { const s = c.map((q, i) => G.cross(G.sub(c[(i + 1) % 4], q), G.sub(p, q))); return s.every((v) => v >= 0) || s.every((v) => v <= 0) ? 0 : Math.min(...c.map((q, i) => G.distToSeg(p, q, c[(i + 1) % 4]))); }
        const loc = G.rot(G.sub(p, e.p), { x: 0, y: 0 }, -(e.rot || 0));
        const lc = c.map((q) => G.rot(G.sub(q, e.p), { x: 0, y: 0 }, -(e.rot || 0)));
        const minx = Math.min(...lc.map((q) => q.x)), maxx = Math.max(...lc.map((q) => q.x)), miny = Math.min(...lc.map((q) => q.y)), maxy = Math.max(...lc.map((q) => q.y));
        const dx = Math.max(minx - loc.x, 0, loc.x - maxx), dy = Math.max(miny - loc.y, 0, loc.y - maxy); return Math.hypot(dx, dy);
      }
      case 'solid': {
        const pts = E.solidPts(e); let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const a = pts[i], b = pts[j];
          if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
        }
        if (inside) return 0;
      }
      // fallthrough
      default: {
        let d = Infinity;
        for (const pl of E.tess(e, doc)) for (let i = 0; i < pl.length - 1; i++) d = Math.min(d, G.distToSeg(p, pl[i], pl[i + 1]));
        if (e.type === 'dim') for (const t of E.dimGeom(e, E.dimSt(doc, e)).texts) d = Math.min(d, E.hitDist({ type: 'text', p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }, p));
        return d;
      }
    }
  };
  E.inRect = (e, r, doc) => { const b = E.bbox(e, doc); return b.minx >= r.minx && b.maxx <= r.maxx && b.miny >= r.miny && b.maxy <= r.maxy; };
  E.crossRect = (e, r, doc) => {
    const b = E.bbox(e, doc);
    if (b.maxx < r.minx || b.minx > r.maxx || b.maxy < r.miny || b.miny > r.maxy) return false;
    if (E.inRect(e, r, doc)) return true;
    for (const pl of E.tess(e, doc)) for (let i = 0; i < pl.length - 1; i++) if (G.segRect(pl[i], pl[i + 1], r)) return true;
    if (e.type === 'text' || e.type === 'solid') { const c = { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 }; if (E.hitDist(e, c, doc) === 0) return true; }
    if (hasWidth(e)) { const c = { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 }; for (const P of widePolys(e)) if (inWide(P, c) || P.some((a, i) => G.segRect(a, P[(i + 1) % P.length], r))) return true; }
    return false;
  };

  /* ---------- Điểm bắt dính (OSNAP) ---------- */
  E.snapPts = (e, doc) => {
    const s = { end: [], mid: [], cen: [], qua: [], node: [], ins: [] };
    switch (e.type) {
      case 'line': s.end.push(e.p1, e.p2); s.mid.push(G.mid(e.p1, e.p2)); break;
      case 'circle': s.cen.push(e.c); for (let k = 0; k < 4; k++) s.qua.push(G.polar(e.c, k * Math.PI / 2, e.r)); break;
      case 'arc': {
        s.cen.push(e.c); s.end.push(G.polar(e.c, e.a1, e.r), G.polar(e.c, e.a2, e.r));
        s.mid.push(G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r));
        for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; if (G.angOnArc(a, e.a1, e.a2)) s.qua.push(G.polar(e.c, a, e.r)); }
        break;
      }
      case 'pline':
        e.pts.forEach((p) => s.end.push({ x: p.x, y: p.y }));
        for (const P of E.plineSegs(e)) {
          if (P.k === 'L') s.mid.push(G.mid(P.a, P.b));
          else { s.cen.push(P.c); s.mid.push(G.polar(P.c, P.a1 + G.sweep(P.a1, P.a2) / 2, P.r)); }
        }
        break;
      case 'point': s.node.push(e.p); break;
      case 'text': s.ins.push(e.p); break;
      case 'solid': s.end.push(...E.solidPts(e)); break;
      case 'dim': {
        const g = E.dimGeom(e, E.dimSt(doc, e));
        if (e.p1) s.node.push(e.p1, e.p2);
        if (g.defPts) s.end.push(...g.defPts);
        break;
      }
    }
    return s;
  };

  /* ---------- Grip ---------- */
  E.grips = (e, doc) => {
    switch (e.type) {
      case 'line': return [e.p1, G.mid(e.p1, e.p2), e.p2];
      case 'circle': return [e.c, ...[0, 1, 2, 3].map((k) => G.polar(e.c, k * Math.PI / 2, e.r))];
      case 'arc': return [e.c, G.polar(e.c, e.a1, e.r), G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r), G.polar(e.c, e.a2, e.r)];
      case 'pline': return e.pts.map((p) => ({ x: p.x, y: p.y }));
      case 'text': return [e.p];
      case 'point': return [e.p];
      case 'solid': return e.pts.slice();
      case 'dim':
        if (e.dt === 'linear' || e.dt === 'aligned') return [e.p1, e.p2, e.p3, E.dimTextMid(e, E.dimSt(doc || CAD.curDoc, e))];
        if (e.dt === 'radius' || e.dt === 'diameter') return [e.c, e.tp];
        if (e.dt === 'angular') return [e.c, G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r), E.dimTextMid(e, E.dimSt(doc || CAD.curDoc, e))];
    }
    return [];
  };
  /** Kéo grip i tới p (sửa trực tiếp e) */
  E.moveGrip = (e, i, p, doc) => {
    const P = G.copy(p);
    switch (e.type) {
      case 'line': if (i === 0) e.p1 = P; else if (i === 2) e.p2 = P; else { const d = G.sub(P, G.mid(e.p1, e.p2)); e.p1 = G.add(e.p1, d); e.p2 = G.add(e.p2, d); } break;
      case 'circle': if (i === 0) e.c = P; else e.r = Math.max(1e-9, G.dist(e.c, P)); break;
      case 'arc': {
        if (i === 0) { e.c = P; break; }
        const s = G.polar(e.c, e.a1, e.r), m = G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r), en = G.polar(e.c, e.a2, e.r);
        const pts = [s, m, en]; pts[i - 1] = P; const a = G.arc3P(pts[0], pts[1], pts[2]);
        if (a) Object.assign(e, a);
        break;
      }
      case 'pline': e.pts[i].x = P.x; e.pts[i].y = P.y; break;
      case 'text': case 'point': e.p = P; break;
      case 'solid': e.pts[i] = P; break;
      case 'dim':
        if (i > 1 && e.dt !== 'radius' && e.dt !== 'diameter' && (e.dt === 'angular' || i === 3)) { const st = E.dimSt(doc || CAD.curDoc, e), g = E.dimGeom(e, st), m = E.dimTextMid(e, st); E.dimPlace(e, st, G.add(g.tm || E.dimAnchor(e, st), G.sub(P, m))); const t = e.tp, m2 = E.dimTextMid(e, st), k = G.dist(m2, P); if (k > 1e-9 && +E.dimVars(e, st).dimtmove === 1) { E.dimPlace(e, st, G.add(t, G.sub(P, m2))); if (G.dist(E.dimTextMid(e, st), P) > k) E.dimPlace(e, st, t); } }
        else if (e.dt === 'linear' || e.dt === 'aligned') { if (i === 2 && e.tp) { const n = G.perp(E.dimDir(e)); e.tp = G.add(e.tp, G.mul(n, G.dot(G.sub(P, e.p3), n))); } e['p' + (i + 1)] = P; }
        else if (e.dt === 'radius' || e.dt === 'diameter') { if (i === 0) { const d = G.sub(P, e.c); e.c = P; e.tp = G.add(e.tp, d); } else e.tp = P; }
        else if (e.dt === 'angular') { if (i === 0) { const d = G.sub(P, e.c); e.c = P; if (e.q1) { e.q1 = G.add(e.q1, d); e.q2 = G.add(e.q2, d); } if (e.tp) e.tp = G.add(e.tp, d); } else { const r = G.dist(e.c, P); if (e.tp) e.tp = G.polar(e.c, G.ang(e.c, e.tp), Math.max(1e-9, G.dist(e.c, e.tp) + r - e.r)); e.r = r; } }
        delete e.tpManual;
        break;
    }
    return e;
  };

  /* ---------- Biến đổi affine (dời, xoay, tỉ lệ, đối xứng) ---------- */
  /* Phép lật: chữ có hai cách. E.transform như lệnh MIRROR với MIRRTEXT = 0 (chữ vẫn đọc được, nằm đúng khung cũ đã lật);
     E.place đúng phép biến đổi, chữ thành soi gương — cách AutoCAD hiện chữ bên trong tham chiếu khối bị lật. */
  let exact = false;
  E.place = (e, m) => { const o = exact; exact = true; try { return E.transform(e, m); } finally { exact = o; } };
  E.exact = () => exact;
  /** Đối tượng nằm trong khối được chèn: như E.transform, riêng chữ kích thước có góc riêng quay theo khối */
  let blk = false; E.inBlk = (e, m) => { if (e.ta == null) return E.transform(e, m); blk = true; try { return E.transform(e, m); } finally { blk = false; } };
  /** Loại đối tượng có chữ soi gương theo khi MIRRTEXT = 1 (đo với AutoCAD 2027; chữ kích thước luôn đọc được) */
  const MTX = new Set(['text', 'attdef', 'insert', 'mleader', 'fcf']);
  /** Phép biến đổi của lệnh MIRROR (và phá vỡ tham chiếu bị lật) theo biến MIRRTEXT, MIRRHATCH của bản vẽ */
  E.mirror = (e, m, doc) => (e.type === 'hatch' && E.mirrorHatch ? (doc && doc.mirrhatch && M.det(m) < 0 ? E.mirrorHatch : E.transform) : doc && doc.mirrtext && M.det(m) < 0 && MTX.has(e.type) ? E.place : E.transform)(e, m);
  /** Chữ đọc xuôi: góc trong (-90°, 90°] */
  const upright = (r) => { r = G.normAng(r); return r <= Math.PI / 2 + 1e-6 || r > Math.PI * 1.5 + 1e-6; };
  E.transform = (e, m) => {
    if (e.xd) e.xd = CAD.Keep.xmove(e.xd, m); // dữ liệu của phần mềm khác
    const D = CAD.curDoc; if (D && D._ixs) D.touch(e); // báo chỉ mục không gian: đối tượng này sắp đổi
    const T = (p) => M.apply(m, p);
    const det = M.det(m); const k = Math.sqrt(Math.abs(det)); const mir = det < 0;
    const angT = (a) => { const v = M.vec(m, { x: Math.cos(a), y: Math.sin(a) }); return Math.atan2(v.y, v.x); };
    switch (e.type) {
      case 'line': e.p1 = T(e.p1); e.p2 = T(e.p2); break;
      case 'circle': e.c = T(e.c); e.r *= k; break;
      case 'arc': {
        const a1 = angT(e.a1), a2 = angT(e.a2); e.c = T(e.c); e.r *= k;
        if (mir) { e.a1 = G.normAng(a2); e.a2 = G.normAng(a1); } else { e.a1 = G.normAng(a1); e.a2 = G.normAng(a2); }
        break;
      }
      case 'pline': e.pts = e.pts.map((p) => { const q = T(p); const o = { x: q.x, y: q.y, b: mir ? -(p.b || 0) : (p.b || 0) }; if (p.sw > 0) o.sw = p.sw * k; if (p.ew > 0) o.ew = p.ew * k; return o; });
        if (e.ldr) { const L = Object.assign({}, e.ldr), v = (q) => M.vec(m, q), d = v(L.xd), n = Math.hypot(d.x, d.y); if (n > 1e-12) L.xd = { x: d.x / n, y: d.y / n }; L.io = v(L.io); L.ep = v(L.ep); if (L.ad != null) L.ad *= k; e.ldr = L; } // LEADER: hướng ngang, độ lệch tới chú thích
        break;
      case 'text': {
        let k = Math.sqrt(Math.abs(det)); const r0 = e.rot || 0, X = M.vec(m, { x: Math.cos(r0), y: Math.sin(r0) }), Y = M.vec(m, { x: -Math.sin(r0), y: Math.cos(r0) }), lx = Math.hypot(X.x, X.y), ly = Math.hypot(Y.x, Y.y);
        // lật: giữ chiều đọc (chữ đang xuôi vẫn xuôi, như MIRROR của AutoCAD) → chữ quay đầu (rev) hoặc lật qua đường chân chữ; E.place: luôn quay đầu và soi gương
        let r = angT(r0); const rev = mir && (exact || upright(r) !== upright(r0)), h0 = e.h, B0 = mir && !exact && e.text && !e.mt && E.textLines(e).length < 2 ? E.textInk(e) : null; let kx = 1, sh = 0;
        if (det && (e.sk || (mir && exact) || Math.abs(lx - ly) > 1e-9 * (lx + ly) || Math.abs(X.x * Y.x + X.y * Y.y) > 1e-9 * lx * ly)) { // phóng lệch: cao chữ theo phương vuông góc dòng chữ, phần còn lại là giãn, nghiêng
          const [a, b] = e.sk || [1, 0], t = (X.x * Y.x + X.y * Y.y) / lx + lx * b; k = Math.abs(det) / lx; kx = (mir && exact ? -lx : lx) * a / k; sh = (mir ? -t : t) / k; if (Math.abs(sh) < 1e-9) sh = 0; if (Math.abs(Math.abs(kx) - 1) < 1e-9) kx = Math.sign(kx); if (kx === 1 && !sh) delete e.sk; else e.sk = [kx, sh];
        }
        if (rev) r += Math.PI; e.p = T(e.p);
        if (mir && !exact) { // khung chữ đứng yên tại chỗ đã lật
          if (B0 && h0 > 0) { const u = rev ? -(B0[0] + B0[1]) * k : 0, v = rev ? 0 : -(B0[2] + B0[3]) * k, x = kx * u + sh * v, c = Math.cos(r), s = Math.sin(r); e.p = { x: e.p.x + c * x - s * v, y: e.p.y + s * x + c * v }; }
          else if (rev) { const h = e.ha || 0; if (h === 0 || h === 2) e.ha = 2 - h; } else { const v = e.va || 0, ml = e.mt || E.textLines(e).length > 1; if (v !== 2) e.va = v === 3 ? (ml ? 1 : 0) : 3; }
        }
        e.h *= k; if (e.mt && k !== 1) { const m = Object.assign({}, e.mt); for (const f of ['h', 'w', 'rh']) if (m[f]) m[f] *= k; if (m.col) m.col = Object.assign({}, m.col, { H: m.col.H * k, w: m.col.w * k, g: m.col.g * k, h: m.col.h.map((x) => x * k) }); m.s = m.s.replace(/\\H([\d.]+);/g, (_, x) => `\\H${+(x * k).toPrecision(12)};`); e.mt = m; } // MTEXT: bề rộng khung, cỡ chữ ghi trong chuỗi
        e.rot = G.normAng(r); if (e.rot > Math.PI * 2 - 1e-9) e.rot = 0;
        break;
      }
      case 'point': e.p = T(e.p); break;
      case 'solid': e.pts = e.pts.map(T); break;
      case 'dim': {
        const same = e.bg && e.bsig === E.dimSig(e), turn = e.ta != null && (mir || Math.abs(Math.sin(angT(0))) > 1e-9 || Math.cos(angT(0)) < 0); // góc chữ riêng là góc tuyệt đối: AutoCAD xoay, lật kích thước thì chữ vẫn giữ góc
        const own = exact || blk; if (turn && own) { const r = angT(e.ta); e.ta = G.normAng(mir && upright(r) !== upright(e.ta) ? r + Math.PI : r); } // trong khối: chữ quay theo khối
        const keep = same && !(turn && !own); // hình khối của file đi theo phép biến đổi (dời, xoay, co giãn, lật)
        if (same && !keep && e.ds && Math.abs(k - 1) > 1e-12) { e.ds = Object.assign({}, e.ds); for (const f of SIZES) if (e.ds[f]) e.ds[f] *= k; }
        if (keep) {
          const g = e.bg, P = (p) => T(p);
          const nt = (t) => { const x = E.transform({ type: 'text', p: t.p, h: t.h, rot: t.rot, text: t.s, ha: t.ha || 0, va: t.va || 0, wf: t.wf, style: t.style }, m); return Object.assign({}, t, { p: x.p, h: x.h, rot: x.rot, ha: x.ha, va: x.va }); };
          const na = (a) => { const x = E.transform({ type: 'arc', c: a.c, r: a.r, a1: a.a1, a2: a.a2 }, m); return { c: x.c, r: x.r, a1: x.a1, a2: x.a2, ...(a.cl != null ? { cl: a.cl } : null) }; };
          e.bg = { lines: g.lines.map((l) => l.map(P)), arcs: g.arcs.map(na), arrows: g.arrows.map((a) => Object.assign(a.dot ? { dot: true, c: P(a.c), r: a.r * k } : { pts: a.pts.map(P) }, a.cl != null ? { cl: a.cl } : null)), ...(g.hasCl ? { hasCl: true, lc: g.lc } : null), texts: g.texts.map(nt), ...(g.tm ? { tm: P(g.tm), tu: g.tu, tl: (g.tl || 0) * k } : null) };
          if (e.ds) { e.ds = Object.assign({}, e.ds); for (const f of SIZES) if (e.ds[f]) e.ds[f] *= k; if (e.ov && Math.abs(k - 1) > 1e-12) { e.ov = Object.assign({}, e.ov); for (const f of SIZES) if (e.ov[f]) e.ov[f] *= k; } }
        } else if (e.bg) { delete e.bg; delete e.bsig; }
        ['p1', 'p2', 'p3', 'c', 'tp', 'q1', 'q2'].forEach((f) => { if (e[f]) e[f] = T(e[f]); });
        if (e.r) e.r *= k;
        if (e.dt === 'linear') e.rot = angT(e.rot || 0); if (e.ob) e.ob = E.normOb(angT(e.ob));
        if (e.dt === 'angular') { const a1 = angT(e.a1), a2 = angT(e.a2); if (mir) { e.a1 = a2; e.a2 = a1; const q = e.q1; e.q1 = e.q2; e.q2 = q; } else { e.a1 = a1; e.a2 = a2; } }
        if (keep) e.bsig = E.dimSig(e);
        break;
      }
    }
    return e;
  };

  /* ---------- Phá vỡ (EXPLODE) ---------- */
  /** Độ trong suốt riêng của đối tượng, để chép sang đối tượng tạo từ nó */
  E.trp = (e) => (e.tr != null || e.pst || e.mat ? { ...(e.tr != null ? { tr: e.tr } : null), ...(e.pst ? { pst: e.pst } : null), ...(e.mat ? { mat: e.mat } : null) } : null); // thuộc tính chung ít gặp: độ trong suốt, kiểu nét in theo tên
  /** Chữ t trong hình của kích thước → TEXT mang thuộc tính pr */
  /** Nền sau chữ kích thước (DIMTFILL 1: màu nền bản vẽ, 2: màu DIMTFILLCLR): khung chữ nới mỗi bên 1/4 cao chữ, như AutoCAD → g.fill = { pts: 4 góc, c: null | số màu } */
  E.dimFill = (g, st) => {
    const f = +st.dimtfill, M = CAD.MText, T = g.texts; if (!M || !T.length || !(f === 1 || f === 2)) { if (g.fill) delete g.fill; return g; }
    const r = T[0].rot || 0, c = Math.cos(r), s = Math.sin(r), B = [Infinity, Infinity, -Infinity, -Infinity];
    for (const t of T) { const q = M.mask(E.dimTextEnt(t, null, { f: 1, c: 1, s: 1.25 }), CAD.curDoc); if (q) for (const P of q.polys) for (const p of P) { const x = c * p.x + s * p.y, y = c * p.y - s * p.x; B[0] = Math.min(B[0], x); B[1] = Math.min(B[1], y); B[2] = Math.max(B[2], x); B[3] = Math.max(B[3], y); } }
    if (!(B[2] > B[0])) { delete g.fill; return g; } const at = (x, y) => ({ x: c * x - s * y, y: s * x + c * y });
    g.fill = { pts: [at(B[0], B[1]), at(B[2], B[1]), at(B[2], B[3]), at(B[0], B[3])], c: f === 1 ? null : +st.dimtfillclr || 0 }; return g;
  };
  /** Kích thước có nền sau chữ (che đối tượng nằm dưới)? */
  E.dimFilled = (doc, e) => { if (e.type !== 'dim') return false; const v = e.ov && e.ov.dimtfill; return +(v != null ? v : (E.dimSt(doc, e) || {}).dimtfill) > 0; };
  /** Màu tô nền chữ kích thước: null = màu nền bản vẽ */
  E.dimFillCol = (F) => (F.c == null ? null : F.c === 0 ? 'BYBLOCK' : F.c === 256 ? 'BYLAYER' : F.c);
  /** Các chữ của một nhóm hình kích thước → TEXT; có nền: chữ đầu thành MTEXT mang nền che hết các chữ */
  E.dimTexts = (g, pr) => g.texts.map((t, i) => {
    if (!g.fill || i) return E.dimTextEnt(t, pr); const o = E.dimTextEnt(t, pr, g.fill.c == null ? { f: 3, c: 9, s: 1.25 } : { f: 1, c: g.fill.c, s: 1.25 });
    if (g.texts.length > 1) o.mt.w = G.dist(g.fill.pts[0], g.fill.pts[1]) - 0.5 * t.h; return o;
  });
  E.dimTextEnt = (t, pr, bg) => Object.assign({ type: 'text', p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }, t.wf && t.wf !== 1 ? { wf: t.wf } : null, t.style ? { style: t.style } : null, bg ? { mt: { s: String(t.s).replace(/[\\{}]/g, '\\$&'), w: 0, h: t.h, bg } } : null, pr);
  E.explode = (e, doc) => {
    const props = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...E.trp(e) };
    const mk = (o) => Object.assign(o, props);
    if (e.type === 'pline') {
      return E.plineSegs(e).map((P) => P.k === 'L' ? mk({ type: 'line', p1: P.a, p2: P.b }) : mk({ type: 'arc', c: P.c, r: P.r, a1: P.a1, a2: P.a2 }));
    }
    if (e.type === 'dim') {
      const out = [];
      for (const g of E.dimGroups(e, E.dimGeom(e, E.dimSt(doc, e)))) {
        const mk = (o) => Object.assign(o, props, g.col == null ? null : { color: g.col });
        g.lines.forEach((l) => out.push(mk({ type: 'line', p1: l[0], p2: l[1] })));
        g.arcs.forEach((a) => out.push(mk({ type: 'arc', c: a.c, r: a.r, a1: a.a1, a2: a.a2 })));
        g.arrows.forEach((a) => { if (a.pts) out.push(mk({ type: 'solid', pts: [a.pts[0], a.pts[1], a.pts[2], a.pts[2]] })); else dotSolids(a.c, a.r).forEach((x) => out.push(mk(x))); });
        E.dimTexts(g).forEach((t) => out.push(mk(t)));
      }
      return out;
    }
    const MP = e.type === 'text' && (e.mt || e.sk) && CAD.MText ? CAD.MText.parts(e, null, true) : null;
    if (MP) { // MTEXT có định dạng: mỗi đoạn chữ thành một TEXT, nét gạch thành LINE (như AutoCAD)
      const col = (q, o) => { if (q.col != null) o.color = q.col === 'BYBLOCK' ? e.color : q.col; return o; };
      return [...MP.texts.map((q) => { const t = mk({ type: 'text', p: q.p, rot: q.rot, h: q.h, text: q.text, ha: 0, va: 0 }); if (e.style) t.style = e.style; if (q.wf < 0) t.sk = [-1, 0]; if (Math.abs(q.wf) !== 1) t.wf = Math.abs(q.wf); if (q.ob) t.ob = Math.max(-85, Math.min(85, q.wf < 0 ? -q.ob : q.ob)); return col(q, t); }), ...MP.lines.map((l) => col(l, mk({ type: 'line', p1: l.a, p2: l.b })))];
    }
    if (e.type === 'text' && E.textLines(e).length > 1) {
      const L = E.textLayout(e);
      const ob = CAD.SHX ? CAD.SHX.obliqueOf(e) : e.ob; // từng dòng thành TEXT: giữ kiểu chữ, hệ số rộng, góc nghiêng (MTEXT nghiêng theo kiểu)
      return L.lines.map((l) => { const t = mk({ type: 'text', p: G.add(e.p, G.rot({ x: l.x, y: l.y }, { x: 0, y: 0 }, e.rot || 0)), rot: e.rot || 0, h: e.h, text: l.s, ha: 0, va: 0 }); if (e.style) t.style = e.style; if (e.wf && e.wf !== 1) t.wf = e.wf; if (ob) t.ob = ob; return t; });
    }
    return null;
  };

  /* ---------- Thông tin đo ---------- */
  E.length = (e) => E.prims(e).reduce((s, P) => s + E.primLen(P), 0);
  E.area = (e) => {
    if (e.type === 'circle') return Math.PI * e.r * e.r;
    if (e.type === 'pline' && e.closed) {
      const o = e.pts[0]; let a = o ? G.polyArea(e.pts.map((p) => ({ x: p.x - o.x, y: p.y - o.y }))) : 0; // quanh đỉnh đầu: toạ độ bản đồ không mất chữ số
      for (const P of E.plineSegs(e)) if (P.k === 'A') { const th = G.sweep(P.a1, P.a2); const seg = P.r * P.r * (th - Math.sin(th)) / 2; a += (P.b > 0 ? 1 : -1) * seg; }
      return Math.abs(a);
    }
    return null;
  };

  E.TYPE_NAMES = { line: 'Đoạn thẳng (Line)', circle: 'Đường tròn (Circle)', arc: 'Cung tròn (Arc)', pline: 'Đa tuyến (Polyline)', text: 'Chữ (Text)', point: 'Điểm (Point)', solid: 'Miền tô (Solid)', dim: 'Kích thước (Dimension)' };

  CAD.E = E;
})(globalThis.CAD = globalThis.CAD || {});
