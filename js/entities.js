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

  /* ---------- Chữ ---------- */
  E.textLines = (e) => String(e.text || '').split('\n');
  E.textLayout = (e) => {
    const lines = E.textLines(e); const h = e.h; const ls = h * E.TEXT_LS; const n = lines.length;
    const ha = e.ha || 0, va = e.va || 0;
    let y0;
    if (va === 3) y0 = -h; else if (va === 2) y0 = ((n - 1) * ls + h) / 2 - h; else if (va === 1) y0 = (n - 1) * ls + 0.3 * h; else y0 = (n - 1) * ls;
    const out = []; let w = 0;
    lines.forEach((s, i) => {
      const sw = CAD.SHX ? CAD.SHX.measure(e, s, h) : null; // phông nét SHX (nếu có tệp phông)
      const lw = (sw != null ? sw : CAD.measureText(s, h)) * (e.wf || 1); w = Math.max(w, lw);
      const x = ha === 1 || ha === 4 ? -lw / 2 : ha === 2 ? -lw : 0;
      out.push({ s, x, y: y0 - i * ls, w: lw });
    });
    return { lines: out, w, top: y0 + h, bottom: y0 - (n - 1) * ls - 0.25 * h };
  };
  E.textCorners = (e) => {
    const L = E.textLayout(e); let minx = Infinity, maxx = -Infinity;
    L.lines.forEach((l) => { minx = Math.min(minx, l.x); maxx = Math.max(maxx, l.x + Math.max(l.w, e.h * 0.2)); });
    const loc = [{ x: minx, y: L.bottom }, { x: maxx, y: L.bottom }, { x: maxx, y: L.top }, { x: minx, y: L.top }];
    const r = e.rot || 0;
    return loc.map((q) => G.add(e.p, G.rot(q, { x: 0, y: 0 }, r)));
  };

  /* ---------- Kích thước (dimension) ---------- */
  CAD.DEFAULT_DIMSTYLE = { dimtxt: 2.5, dimasz: 2.5, dimexo: 0.625, dimexe: 1.25, dimgap: 0.625, dimdec: 2, dimadec: 0, dimscale: 1, dimblk: 'closed', dimpost: '' };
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
  E.dimDir = (e) => {
    if (e.dt === 'aligned') { const d = G.norm(G.sub(e.p2, e.p1)); return G.len(d) < 0.5 ? { x: 1, y: 0 } : d; }
    return { x: Math.cos(e.rot || 0), y: Math.sin(e.rot || 0) };
  };
  E.dimText = (e, st) => {
    const v = E.dimValue(e);
    let s = e.dt === 'angular' ? G.fmt(v, st.dimadec) + '°' : G.fmt(v, st.dimdec);
    if (e.dt === 'radius') s = 'R' + s;
    if (e.dt === 'diameter') s = 'Ø' + s;
    if (st.dimpost && e.dt !== 'angular') s = s + st.dimpost;
    if (e.txt) s = e.txt.indexOf('<>') >= 0 ? e.txt.replace('<>', s) : e.txt;
    return s;
  };
  /** Chữ ký hình học của kích thước: hình khối *D đọc từ file (e.bg) chỉ dùng khi kích thước chưa bị sửa */
  const r9 = (v) => (typeof v === 'number' ? +v.toPrecision(12) : v && typeof v === 'object' ? [+v.x.toPrecision(12), +v.y.toPrecision(12)] : v);
  E.dimSig = (e) => JSON.stringify([e.dt, e.txt || '', e.tol || 0, ...['p1', 'p2', 'p3', 'c', 'r', 'tp', 'q1', 'q2', 'a1', 'a2', 'rot'].map((k) => r9(e[k]))]);
  /** Hình học hiển thị của kích thước: lines, arcs, arrows (tam giác), texts */
  E.dimGeom = (e, st0) => {
    if (e.bg && e.bsig === E.dimSig(e)) return e.bg; // đúng hình AutoCAD đã dựng (kiểu kích thước, mũi tên, chữ của file)
    const st = Object.assign({}, CAD.DEFAULT_DIMSTYLE, st0 || {}, e.ds || {});
    const k = st.dimscale || 1;
    const asz = st.dimasz * k, exo = st.dimexo * k, exe = st.dimexe * k, gap = st.dimgap * k, th = st.dimtxt * k;
    const g = { lines: [], arcs: [], arrows: [], texts: [] };
    const arrow = (tip, dir) => {
      dir = G.norm(dir);
      if (st.dimblk === 'tick') {
        const t = G.norm(G.rot(dir, { x: 0, y: 0 }, Math.PI / 4));
        g.lines.push([G.sub(tip, G.mul(t, asz / 2)), G.add(tip, G.mul(t, asz / 2))]);
      } else if (st.dimblk === 'dot') {
        g.arrows.push({ dot: true, c: tip, r: asz / 4 });
      } else {
        const b = G.sub(tip, G.mul(dir, asz)); const n = G.mul(G.perp(dir), asz / 6);
        g.arrows.push({ pts: [tip, G.add(b, n), G.sub(b, n)] });
      }
    };
    const s = E.dimText(e, st);
    if (e.dt === 'linear' || e.dt === 'aligned') {
      const u = E.dimDir(e); const n = G.perp(u);
      const d1 = G.add(e.p1, G.mul(n, G.dot(G.sub(e.p3, e.p1), n)));
      const d2 = G.add(e.p2, G.mul(n, G.dot(G.sub(e.p3, e.p2), n)));
      [[e.p1, d1], [e.p2, d2]].forEach(([p, d]) => {
        const v = G.sub(d, p); const L = G.len(v); if (L < 1e-9) return;
        const vn = G.mul(v, 1 / L); g.lines.push([G.add(p, G.mul(vn, Math.min(exo, L))), G.add(d, G.mul(vn, exe))]);
      });
      const meas = G.dist(d1, d2);
      const u1 = meas > 1e-9 ? G.norm(G.sub(d1, d2)) : G.mul(u, -1);
      if (meas >= asz * 2.4 || st.dimblk === 'tick') {
        g.lines.push([d1, d2]);
        if (st.dimblk === 'tick') { g.lines.push([G.add(d1, G.mul(u1, exe)), d1], [d2, G.sub(d2, G.mul(u1, exe))]); }
        arrow(d1, u1); arrow(d2, G.mul(u1, -1));
      } else {
        g.lines.push([G.add(d1, G.mul(u1, asz * 2)), G.sub(d2, G.mul(u1, asz * 2))]);
        arrow(d1, G.mul(u1, -1)); arrow(d2, u1);
      }
      const rr = readable(Math.atan2(u.y, u.x)); const up = { x: -Math.sin(rr.r), y: Math.cos(rr.r) };
      const tp = e.tp || G.add(G.mid(d1, d2), G.mul(up, gap));
      g.texts.push({ p: tp, rot: rr.r, s, h: th, ha: 1, va: 0 });
      g.defPts = [d1, d2];
    } else if (e.dt === 'radius' || e.dt === 'diameter') {
      const tp = e.tp; const ang = G.ang(e.c, tp); const u = { x: Math.cos(ang), y: Math.sin(ang) };
      const pc = G.polar(e.c, ang, e.r); const outside = G.dist(e.c, tp) > e.r;
      if (e.dt === 'radius') {
        g.lines.push([e.c, pc]); arrow(pc, u);
      } else {
        const po = G.polar(e.c, ang + Math.PI, e.r);
        g.lines.push([po, pc]); arrow(pc, u); arrow(po, G.mul(u, -1));
      }
      if (outside) {
        const land = G.add(tp, { x: tp.x >= e.c.x ? 0 : 0, y: 0 });
        g.lines.push([pc, land]);
        const right = tp.x >= e.c.x; const lw = CAD.measureText(s, th) + gap * 2;
        const end = { x: tp.x + (right ? lw : -lw), y: tp.y };
        g.lines.push([tp, end]);
        g.texts.push({ p: { x: tp.x + (right ? gap : -gap), y: tp.y + gap }, rot: 0, s, h: th, ha: right ? 0 : 2, va: 0 });
      } else {
        g.texts.push({ p: tp, rot: 0, s, h: th, ha: 1, va: 2 });
      }
    } else if (e.dt === 'angular') {
      const r = e.r; const sw = G.sweep(e.a1, e.a2);
      [[e.a1, e.q1], [e.a2, e.q2]].forEach(([a, q]) => {
        const dq = q ? G.dist(e.c, q) : 0;
        if (r > dq + 1e-9) g.lines.push([G.polar(e.c, a, dq + exo), G.polar(e.c, a, r + exe)]);
      });
      g.arcs.push({ c: e.c, r, a1: e.a1, a2: e.a2 });
      const s1 = G.polar(e.c, e.a1, r), s2 = G.polar(e.c, e.a2, r);
      arrow(s1, { x: Math.sin(e.a1), y: -Math.cos(e.a1) });
      arrow(s2, { x: -Math.sin(e.a2), y: Math.cos(e.a2) });
      const am = e.a1 + sw / 2; const rr = readable(am - Math.PI / 2);
      const tp = G.polar(e.c, am, r + gap + (rr.flip ? th : 0));
      g.texts.push({ p: tp, rot: rr.r, s, h: th, ha: 1, va: 0 });
    }
    return g;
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
      case 'text': { const c = E.textCorners(e); return [[...c, c[0]]]; }
      case 'point': return [[e.p, e.p]];
      case 'solid': { const p = E.solidPts(e); return [[...p, p[0]]]; }
      case 'dim': {
        const g = E.dimGeom(e, E.dimSt(doc, e)); const out = g.lines.map((l) => l.slice());
        g.arcs.forEach((a) => out.push(arcPts(a.c, a.r, a.a1, a.a2)));
        g.arrows.forEach((a) => { if (a.pts) out.push([...a.pts, a.pts[0]]); });
        g.texts.forEach((t) => { const c = E.textCorners({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }); out.push([...c, c[0]]); });
        return out;
      }
    }
    return [];
  };

  E.bbox = (e, doc) => {
    const b = G.bboxEmpty();
    if (e.type === 'circle') return { minx: e.c.x - e.r, miny: e.c.y - e.r, maxx: e.c.x + e.r, maxy: e.c.y + e.r };
    if (e.type === 'arc') {
      G.bboxAdd(b, G.polar(e.c, e.a1, e.r)); G.bboxAdd(b, G.polar(e.c, e.a2, e.r));
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; if (G.angOnArc(a, e.a1, e.a2)) G.bboxAdd(b, G.polar(e.c, a, e.r)); }
      return b;
    }
    // đoạn thẳng, đa tuyến không cung: cùng các điểm E.tess trả về (đỉnh đầu đoạn đầu + đỉnh cuối mỗi đoạn khác 0), không tạo mảng
    if (e.type === 'line') { G.bboxAdd(b, e.p1); G.bboxAdd(b, e.p2); return b; }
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
    for (const pl of E.tess(e, doc)) for (const p of pl) G.bboxAdd(b, p);
    return b;
  };

  /** Khoảng cách từ p đến đối tượng */
  E.hitDist = (e, p, doc) => {
    switch (e.type) {
      case 'line': return G.distToSeg(p, e.p1, e.p2);
      case 'circle': return Math.abs(G.dist(p, e.c) - e.r);
      case 'arc': case 'pline': {
        let d = Infinity; for (const P of E.prims(e)) d = Math.min(d, G.dist(p, E.primClosest(P, p))); return d;
      }
      case 'point': return G.dist(p, e.p);
      case 'text': {
        const c = E.textCorners(e); const loc = G.rot(G.sub(p, e.p), { x: 0, y: 0 }, -(e.rot || 0));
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
        if (e.dt === 'linear' || e.dt === 'aligned') return [e.p1, e.p2, e.p3];
        if (e.dt === 'radius' || e.dt === 'diameter') return [e.c, e.tp];
        if (e.dt === 'angular') return [e.c, G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r)];
    }
    return [];
  };
  /** Kéo grip i tới p (sửa trực tiếp e) */
  E.moveGrip = (e, i, p) => {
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
        if (e.dt === 'linear' || e.dt === 'aligned') { e['p' + (i + 1)] = P; }
        else if (e.dt === 'radius' || e.dt === 'diameter') { if (i === 0) { const d = G.sub(P, e.c); e.c = P; e.tp = G.add(e.tp, d); } else e.tp = P; }
        else if (e.dt === 'angular') { if (i === 0) { const d = G.sub(P, e.c); e.c = P; if (e.q1) { e.q1 = G.add(e.q1, d); e.q2 = G.add(e.q2, d); } } else e.r = G.dist(e.c, P); }
        delete e.tpManual;
        break;
    }
    return e;
  };

  /* ---------- Biến đổi affine (dời, xoay, tỉ lệ, đối xứng) ---------- */
  E.transform = (e, m) => {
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
      case 'pline': e.pts = e.pts.map((p) => { const q = T(p); return { x: q.x, y: q.y, b: mir ? -(p.b || 0) : (p.b || 0) }; }); break;
      case 'text': {
        e.p = T(e.p); e.h *= k; let r = angT(e.rot || 0);
        if (mir) { r = G.normAng(r); if (r > Math.PI / 2 + 1e-6 && r <= Math.PI * 1.5 + 1e-6) r -= Math.PI; }
        e.rot = G.normAng(r); if (e.rot > Math.PI * 2 - 1e-9) e.rot = 0;
        break;
      }
      case 'point': e.p = T(e.p); break;
      case 'solid': e.pts = e.pts.map(T); break;
      case 'dim': {
        const keep = e.bg && e.bsig === E.dimSig(e); // hình khối của file đi theo phép biến đổi (dời, xoay, co giãn, lật)
        if (keep) {
          const g = e.bg, P = (p) => T(p);
          const nt = (t) => { const x = E.transform({ type: 'text', p: t.p, h: t.h, rot: t.rot }, m); return Object.assign({}, t, { p: x.p, h: x.h, rot: x.rot }); };
          const na = (a) => { const x = E.transform({ type: 'arc', c: a.c, r: a.r, a1: a.a1, a2: a.a2 }, m); return { c: x.c, r: x.r, a1: x.a1, a2: x.a2 }; };
          e.bg = { lines: g.lines.map((l) => l.map(P)), arcs: g.arcs.map(na), arrows: g.arrows.map((a) => (a.dot ? { dot: true, c: P(a.c), r: a.r * k } : { pts: a.pts.map(P) })), texts: g.texts.map(nt) };
          if (e.ds) { e.ds = Object.assign({}, e.ds); for (const f of ['dimtxt', 'dimasz', 'dimexo', 'dimexe', 'dimgap']) if (e.ds[f]) e.ds[f] *= k; }
        } else if (e.bg) { delete e.bg; delete e.bsig; }
        ['p1', 'p2', 'p3', 'c', 'tp', 'q1', 'q2'].forEach((f) => { if (e[f]) e[f] = T(e[f]); });
        if (e.r) e.r *= k;
        if (e.dt === 'linear') e.rot = angT(e.rot || 0);
        if (e.dt === 'angular') { const a1 = angT(e.a1), a2 = angT(e.a2); if (mir) { e.a1 = a2; e.a2 = a1; const q = e.q1; e.q1 = e.q2; e.q2 = q; } else { e.a1 = a1; e.a2 = a2; } }
        if (keep) e.bsig = E.dimSig(e);
        break;
      }
    }
    return e;
  };

  /* ---------- Phá vỡ (EXPLODE) ---------- */
  E.explode = (e, doc) => {
    const props = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw };
    const mk = (o) => Object.assign(o, props);
    if (e.type === 'pline') {
      return E.plineSegs(e).map((P) => P.k === 'L' ? mk({ type: 'line', p1: P.a, p2: P.b }) : mk({ type: 'arc', c: P.c, r: P.r, a1: P.a1, a2: P.a2 }));
    }
    if (e.type === 'dim') {
      const g = E.dimGeom(e, E.dimSt(doc, e)); const out = [];
      g.lines.forEach((l) => out.push(mk({ type: 'line', p1: l[0], p2: l[1] })));
      g.arcs.forEach((a) => out.push(mk({ type: 'arc', c: a.c, r: a.r, a1: a.a1, a2: a.a2 })));
      g.arrows.forEach((a) => { if (a.pts) out.push(mk({ type: 'solid', pts: [a.pts[0], a.pts[1], a.pts[2], a.pts[2]] })); else out.push(mk({ type: 'circle', c: a.c, r: a.r })); });
      g.texts.forEach((t) => out.push(mk({ type: 'text', p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va })));
      return out;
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
      let a = G.polyArea(e.pts);
      for (const P of E.plineSegs(e)) if (P.k === 'A') { const th = G.sweep(P.a1, P.a2); const seg = P.r * P.r * (th - Math.sin(th)) / 2; a += (P.b > 0 ? 1 : -1) * seg; }
      return Math.abs(a);
    }
    return null;
  };

  E.TYPE_NAMES = { line: 'Đoạn thẳng (Line)', circle: 'Đường tròn (Circle)', arc: 'Cung tròn (Arc)', pline: 'Đa tuyến (Polyline)', text: 'Chữ (Text)', point: 'Điểm (Point)', solid: 'Miền tô (Solid)', dim: 'Kích thước (Dimension)' };

  CAD.E = E;
})(globalThis.CAD = globalThis.CAD || {});
