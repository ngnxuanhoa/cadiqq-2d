/* CADIQQ - Đi dọc đường, bắt điểm, bề rộng đa tuyến, BLEND, gộp đường bằng JavaScript (js/along.js, snap.js, entities.js, curves.js tới bản 1.6.160), nay ở rust/glkern/src/alo.rs, snp.rs, wid.rs.
   Chỉ để đối chiếu trong tests/run.js: CAD.GenJS. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, CV = CAD.Curves, TAU = G.TAU, J = CAD.GenJS = {}, { eAxes, eSweep, eFull, ePt, eParam, sDom, sPt, sParam, sSamples, sClosedGeom, endsOf, kern } = CV, sLen = CV.sLen;
  const wOf = E.PW.of, setW = E.PW.set, hasWidth = E.PW.has, globalW = E.PW.global;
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
  const carryW = (src, o) => {
    const L = (Array.isArray(src) ? src : [src]).filter(hasWidth); if (!L.length) return o;
    if (L.length === 1) { const g = globalW(L[0]); if (g != null) { for (const p of o.pts) setW(p, g, g); return o; } }
    const S = L.flatMap((x) => E.plineSegs(x).map((s) => ({ s, w: wOf(x.pts[s.i]) })));
    const near = (p) => { let b = null, d = Infinity; for (const x of S) { const q = G.dist(p, E.primClosest(x.s, p)); if (q < d) { d = q; b = x; } } return b; };
    const at = (x, p) => { const s = x.s; let t; if (s.k === 'L') { const v = G.sub(s.b, s.a); t = G.dot(G.sub(p, s.a), v) / G.dot(v, v); } else { const q = E.primClosest(s, p), w = G.sweep(s.a1, s.a2); t = Math.min(w, G.normAng(G.ang(s.c, q) - s.a1 + 1e-12)) / w; if (s.b < 0) t = 1 - t; } t = Math.max(0, Math.min(1, t)); const v = x.w[0] + (x.w[1] - x.w[0]) * t; return v < 1e-12 ? 0 : v; };
    for (const s of E.plineSegs(o)) { const m = s.k === 'L' ? G.mid(s.a, s.b) : G.polar(s.c, s.a1 + G.sweep(s.a1, s.a2) / 2, s.r); const x = near(m); setW(o.pts[s.i], at(x, s.k === 'L' ? s.a : s.p), at(x, s.k === 'L' ? s.b : s.q)); }
    return o;
  };
  Object.assign(J, { widePolys, wideOutline, carryW });
  const pack = (L, s) => { L.push(s.deg, s.knots.length, ...s.knots, s.ctrl.length); for (const q of s.ctrl) L.push(q.x, q.y); L.push((s.w || []).length, ...(s.w || [])); return L; }, cur = (L) => kern(L, 'cur_run');
  function mergeSame(L) {
    const a = L[0], T = a.type; if (!L.every((e) => e.type === T)) return null;
    if (T === 'line') { if (L.length < 2) return null; const d = G.norm(G.sub(a.p2, a.p1)), all = L.flatMap((e) => [e.p1, e.p2]), sz = Math.max(...all.map((p) => G.dist(p, a.p1))); if (!all.every((p) => Math.abs(G.cross(d, G.sub(p, a.p1))) <= 1e-8 * Math.max(1, sz))) return null; const u = all.map((p) => G.dot(d, G.sub(p, a.p1))), i = u.indexOf(Math.min(...u)), j = u.indexOf(Math.max(...u)); return { type: 'line', p1: G.copy(all[i]), p2: G.copy(all[j]) }; }
    const span = (o, sw, off) => { let m = sw(a); for (const e of L) m = Math.max(m, G.normAng(o(e) + off(e) - o(a)) + sw(e)); return m; };
    if (T === 'arc') { if (!L.every((e) => G.eq(e.c, a.c, 1e-6 * Math.max(1, a.r)) && Math.abs(e.r - a.r) <= 1e-6 * Math.max(1, a.r))) return null; const m = L.length < 2 ? TAU : span((e) => e.a1, (e) => G.sweep(e.a1, e.a2), () => 0); return m >= TAU - 1e-9 ? { type: 'circle', c: G.copy(a.c), r: a.r } : { type: 'arc', c: G.copy(a.c), r: a.r, a1: a.a1, a2: G.normAng(a.a1 + m) }; }
    if (T === 'ellipse') { const M = G.len(a.maj), tol = 1e-6 * Math.max(1, M), flip = (e) => (G.dot(e.maj, a.maj) < 0 ? Math.PI : 0); if (L.some(eFull) || !L.every((e) => G.eq(e.c, a.c, tol) && Math.abs(e.ratio - a.ratio) < 1e-6 && G.eq(flip(e) ? G.mul(e.maj, -1) : e.maj, a.maj, tol))) return null; const m = L.length < 2 ? TAU : span((e) => e.t1, eSweep, flip), f = m >= TAU - 1e-9; return { type: 'ellipse', c: G.copy(a.c), maj: G.copy(a.maj), ratio: a.ratio, t1: f ? 0 : a.t1, t2: f ? TAU : G.normAng(a.t1 + m) }; }
    return null;
  }
  /** Đạo hàm bậc 1, bậc 2 của spline tại u (kể cả có trọng số) */
  function sD12(s, u) { const R = cur(pack([9, u], s)); return [{ x: R[0], y: R[1] }, { x: R[2], y: R[3] }]; }
  function endInfo(e, pick) {
    if (!endsOf(e)) return null; const from = (p, d1, d2, last) => { const l = Math.hypot(d1.x, d1.y); if (!(l > 1e-12)) return null; const u = { x: d1.x / l, y: d1.y / l }, z = u.x * d2.x + u.y * d2.y; return { p: { x: p.x, y: p.y }, t: last ? u : { x: -u.x, y: -u.y }, k: { x: (d2.x - z * u.x) / (l * l), y: (d2.y - z * u.y) / (l * l) } }; };
    if (e.type === 'pline') { let L = 0, at = 0, best = Infinity; const S = E.explode({ type: 'pline', pts: e.pts, closed: false }); for (const s of S) { const q = E.hitDist(s, pick), l = E.length(s); if (q < best) { best = q; at = L + Math.max(0, Math.min(l, G.dist(pick, s.type === 'line' ? s.p1 : pick))); if (s.type !== 'line') at = L + l / 2; } L += l; } const last = at > L / 2, s = S[last ? S.length - 1 : 0], [a] = endsOf(s), P = last ? e.pts[e.pts.length - 1] : e.pts[0];
      return endInfo2(s, G.dist(a, P) > 1e-9 * Math.max(1, L)); }
    let last; if (e.type === 'line') last = G.dist(pick, e.p2) < G.dist(pick, e.p1); else if (e.type === 'arc') { const w = G.sweep(e.a1, e.a2), r = G.normAng(G.ang(e.c, pick) - e.a1); last = r > w / 2 && r < w / 2 + Math.PI; } else if (e.type === 'ellipse') { const w = eSweep(e), r = G.normAng(eParam(e, pick) - e.t1); last = r > w / 2 && r < w / 2 + Math.PI; } else { const [a, b] = sDom(e); last = sParam(e, pick) > (a + b) / 2; }
    return endInfo2(e, last);
    function endInfo2(x, z) {
      if (x.type === 'line') return from(z ? x.p2 : x.p1, G.sub(x.p2, x.p1), { x: 0, y: 0 }, z);
      if (x.type === 'arc') { const a = z ? x.a2 : x.a1, c = Math.cos(a) * x.r, s = Math.sin(a) * x.r; return from({ x: x.c.x + c, y: x.c.y + s }, { x: -s, y: c }, { x: -c, y: -s }, z); }
      if (x.type === 'ellipse') { const A = eAxes(x), a = z ? x.t2 : x.t1, c = Math.cos(a), s = Math.sin(a), q = (m, n) => ({ x: A.u.x * A.a * m + A.v.x * A.b * n, y: A.u.y * A.a * m + A.v.y * A.b * n }); return from(ePt(x, a), q(-s, c), q(-c, -s), z); }
      const u = sDom(x)[z ? 1 : 0], [d1, d2] = sD12(x, u); return from(sPt(x, u), d1, d2, z);
    }
  }
  function blend(A, B, smooth) {
    const D = G.dist(A.p, B.p); if (!(D > 1e-9)) return null; const u = A.t, v = { x: -B.t.x, y: -B.t.y }, at = (p, d, l) => ({ x: p.x + d.x * l, y: p.y + d.y * l });
    if (!smooth) return { type: 'spline', deg: 3, knots: [0, 0, 0, 0, D, D, D, D], ctrl: [A.p, at(A.p, u, D / 3), at(B.p, v, -D / 3), B.p] };
    const h = D / 5, c = D * D / 20, P = [A.p, at(A.p, u, h), at(at(A.p, u, 2 * h), A.k, c), at(at(B.p, v, -2 * h), B.k, c), at(B.p, v, -h), B.p];
    const q = [0, 1, 2].map((i) => ['x', 'y'].map((z) => P[i + 3][z] - 3 * P[i + 2][z] + 3 * P[i + 1][z] - P[i][z])), M = [[6, 3, 1], [3, 4, 3], [1, 3, 6]], U = [-3, 3, -1].map((f) => [f * u.x, f * u.y]), V = [1, -3, 3].map((f) => [f * v.x, f * v.y]); // M: tích Bernstein bậc 2 (×30)
    const I = (X, Y) => { let s = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) s += M[i][j] * (X[i][0] * Y[j][0] + X[i][1] * Y[j][1]); return s; };
    const uu = I(U, U), uv = I(U, V), vv = I(V, V), ru = -I(U, q), rv = -I(V, q), dt = uu * vv - uv * uv; if (Math.abs(dt) > 1e-12) { P[2] = at(P[2], u, (ru * vv - rv * uv) / dt); P[3] = at(P[3], v, (rv * uu - ru * uv) / dt); }
    return { type: 'spline', deg: 5, knots: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], ctrl: P.map((p) => ({ x: p.x, y: p.y })) };
  }
  function asCircle(e) {
    const p = sSamples(e).pts, n = p.length; let v = null;
    if (n > 4) {
      const closed = G.dist(p[0], p[n - 1]) < 1e-6 * sLen(e), A = p[0], B = p[Math.floor(n / 3)], C = p[closed ? Math.floor(2 * n / 3) : n - 1];
      const bx = B.x - A.x, by = B.y - A.y, cx = C.x - A.x, cy = C.y - A.y, D = 2 * (bx * cy - by * cx), L = Math.max(G.dist(A, B), G.dist(A, C), G.dist(B, C));
      if (Math.abs(D) > 1e-9 * L * L) {
        const u = bx * bx + by * by, w = cx * cx + cy * cy, c = { x: A.x + (cy * u - by * w) / D, y: A.y + (bx * w - cx * u) / D }, r = G.dist(c, A);
        if (r < 50 * L && p.every((q) => Math.abs(G.dist(q, c) - r) <= 1e-3 * r * Math.min(1, L / r))) {
          if (closed) v = { c, r }; else { const a = G.ang(c, A), z = G.ang(c, C), k = G.angOnArc(G.normAng(G.ang(c, B)), G.normAng(a), G.normAng(z)); v = { c, r, a1: G.normAng(k ? a : z), a2: G.normAng(k ? z : a) }; }
        }
      }
    }
    return v;
  }
  Object.assign(J, { mergeSame, endInfo, blend, asCircle });
  const PRIORITY = { end: 0, int: 0, cen: 1, gce: 1, mid: 1, qua: 1, node: 0, ins: 1, per: 2, tan: 2, nea: 5 };
  /** cand: như trong find của js/snap.js */
  function snap(cand, w, tol, modes, base, doc, o, ins) {
    // elip, spline nhỏ hơn ô bắt điểm: một dây cung gần nhất là đủ (bắt điểm cuối, tâm vẫn có)
    for (const q of cand) if (q.x.type === 'ellipse' && q.z < tol) q.segs = E.prims(q.x, doc).map((P) => [G.dist(E.primClosest(P, w), w), P]).sort((a, b) => a[0] - b[0]).slice(0, 1).map((r) => r[1]); else if (q.x.type === 'spline' && q.z >= tol) q.segs = CAD.Curves.nearSegs(q.x, w, tol * 2, q.kid).segs;
    const near = cand.map((c) => c.x);
    let best = null;
    const consider = (pt, type) => {
      const d = G.dist(pt, w); if (d > tol) return;
      const score = d / tol + (PRIORITY[type] || 0) * 0.15;
      if (!best || score < best.score) best = { pt: { x: pt.x, y: pt.y }, type, score };
    };
    if (modes.has('ins')) for (const p of ins) consider(p, 'ins');
    if (o.memo) for (const p of o.memo) { const k = p.gce ? 'gce' : 'cen'; if (modes.has(k)) consider(p, k); }
    for (const e of near) {
      const s = E.snapPts(e, doc);
      for (const k of ['end', 'mid', 'cen', 'qua', 'node', 'ins']) if (modes.has(k)) for (const p of s[k]) consider(p, k);
    }
    const primsNear = [], hit = []; // hit: phần đang chạm con trỏ { e, P }
    const r2 = tol * 2, off = (P) => P.k === 'L' && (Math.max(P.a.x, P.b.x) < w.x - r2 || Math.min(P.a.x, P.b.x) > w.x + r2 || Math.max(P.a.y, P.b.y) < w.y - r2 || Math.min(P.a.y, P.b.y) > w.y + r2);
    for (const { x: e, h, segs } of cand) {
      const cv = e.type === 'ellipse' || e.type === 'spline'; let got = false;
      for (const P of segs || E.prims(e, doc)) {
        if (cv && off(P)) continue; // elip/spline có hàng trăm dây cung: chỉ lấy dây cung gần con trỏ
        const Q = cv ? Object.assign({}, P, { cv: e }) : P; primsNear.push(Q);
        if (h <= tol && !(cv && got) && G.dist(E.primClosest(P, w), w) <= tol) { got = true; hit.push({ e, P: Q }); }
      }
    }
    if (o.cens && modes.has('cen')) for (const { e, P } of hit) if (P.k !== 'L') o.cens.push(P.c); else if (e.type === 'ellipse') o.cens.push(e.c);
    // tâm hình học của đường kín đang chạm: nhớ lại để bắt khi con trỏ rời vào trong
    const gc = []; if (modes.has('gce')) for (const e of new Set(hit.map((h) => h.e))) { const p = E.geoCenter(e); if (p) { gc.push(p); consider(p, 'gce'); if (o.cens) o.cens.push({ x: p.x, y: p.y, gce: true }); } }
    if (modes.has('int')) {
      let I = []; for (const P of primsNear) { if (off(P)) continue; const l = G.dist(E.primClosest(P, w), w); if (l <= (P.cv ? r2 : tol * 1.0001)) I.push([l, P]); } // giao điểm trong tầm thì cả hai nét đều trong tầm
      if (I.length > 120) I = I.sort((a, b) => a[0] - b[0]).slice(0, 120); I = I.map((q) => q[1]);
      for (let i = 0; i < I.length; i++) for (let j = i + 1; j < I.length; j++)
        if (I[i].cv && I[i].cv === I[j].cv) continue; // dây cung của cùng một elip/spline
        else for (const p of E.primInt(I[i], I[j])) {
          if (G.dist(p, w) > r2) continue;
          const A = I[i], B = I[j]; // giao với elip/spline: tinh chỉnh lên đường cong thật
          consider(A.cv && !B.cv ? CAD.Curves.refineInt(A.cv, B, p) : B.cv && !A.cv ? CAD.Curves.refineInt(B.cv, A, p) : p, 'int');
        }
    }
    if (base && modes.has('per')) {
      for (const P of primsNear) {
        let f;
        if (P.k === 'L') f = G.closestOnSeg(base, P.a, P.b, true).pt;
        else { f = G.polar(P.c, G.ang(P.c, base), P.r); }
        consider(f, 'per');
      }
    }
    if (base && modes.has('tan')) {
      for (const P of primsNear) {
        if (P.k === 'L') continue;
        const d = G.dist(base, P.c); if (d <= P.r) continue;
        const a = G.ang(P.c, base), da = Math.acos(P.r / d);
        for (const t of [a + da, a - da]) { if (P.k === 'A' && !G.angOnArc(G.normAng(t), P.a1, P.a2)) continue; consider(G.polar(P.c, t, P.r), 'tan'); }
      }
    }
    if (!best && modes.has('nea')) for (const P of primsNear) consider(P.cv ? CAD.Curves.project(P.cv, E.primClosest(P, w)) : E.primClosest(P, w), 'nea');
    if (!best && o.far) best = farPt(hit, w, modes, base, doc, o.see, tol, gc);
    return best;
  }

  /** Con trỏ chạm đối tượng ở xa các điểm bắt: điểm gần nhất của phần đang chạm (cạnh của đa tuyến, cung…). Góc phần tư, điểm chèn, nút: phải tới gần */
  function farPt(hit, w, modes, base, doc, see, tol, gc = []) {
    let best = null;
    const add = (pt, type) => { if (!modes.has(type)) return; const d = G.dist(pt, w); if ((!best || d < best.d) && (!see || see(pt))) best = { pt: { x: pt.x, y: pt.y }, type, d }; };
    for (const p of gc) add(p, 'gce');
    for (const { e, P } of hit) {
      const one = e.type === 'line' || e.type === 'arc' || e.type === 'circle' || (e.type === 'pline' && !e.ldr && !e.af);
      if (!one) { const s = E.snapPts(e, doc); for (const k of ['end', 'mid', 'cen']) for (const p of s[k]) add(p, k); }
      else if (P.k === 'L') { add(P.a, 'end'); add(P.b, 'end'); add(G.mid(P.a, P.b), 'mid'); }
      else {
        add(P.c, 'cen');
        if (P.k === 'A') { add(G.polar(P.c, P.a1, P.r), 'end'); add(G.polar(P.c, P.a2, P.r), 'end'); add(G.polar(P.c, P.a1 + G.sweep(P.a1, P.a2) / 2, P.r), 'mid'); }
      }
      if (!base || P.cv || !modes.has('per')) continue;
      const f = P.k === 'L' ? G.closestOnSeg(base, P.a, P.b, true).pt : G.polar(P.c, G.ang(P.c, base), P.r);
      if (G.dist(f, base) > tol && G.dist(E.primClosest(P, f), f) <= 1e-6 * tol) add(f, 'per'); // chân vuông góc nằm trên chính đối tượng
    }
    return best && { pt: best.pt, type: best.type, score: 100 + best.d / tol, far: true };
  }

  J.snap = snap;
})(globalThis.CAD);
/* CADIQQ 2D - Đi dọc theo đường: chiều dài chính xác, chia đều (DIVIDE), chia theo độ dài (MEASURE), đổi độ dài (LENGTHEN)
   cho đoạn thẳng, cung, đường tròn, đa tuyến, elip, spline. Quy tắc đo từ AutoCAD 2027. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, CV = CAD.Curves, TAU = G.TAU;
  const GX = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363], GW = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
  const TYPES = ['line', 'arc', 'circle', 'pline', 'ellipse', 'spline'], LC = new WeakMap();

  /** Độ dài dọc theo elip, spline: { L, len(u): từ đầu tới tham số u, at(s): tham số ở độ dài s, a, b, f } */
  function curveLen(e) {
    const key = e.type === 'ellipse' ? JSON.stringify([e.maj, e.ratio, e.t1, e.t2, e.c]) : JSON.stringify([e.deg, e.knots, e.ctrl, e.w]), c = LC.get(e); if (c && c.key === key) return c;
    const I = []; let L = 0; // tích phân Gauss 8 điểm trên từng khoảng nhỏ
    const gauss = (sp, a, b) => { const m = (a + b) / 2, h = (b - a) / 2; let s = 0; for (let i = 0; i < 4; i++) s += GW[i] * (sp(m - h * GX[i]) + sp(m + h * GX[i])); return s * h; };
    const split = (p, sp, a, b, w, dep) => { const m = (a + b) / 2, l = gauss(sp, a, m), r = gauss(sp, m, b); if (dep < 10 && Math.abs(l + r - w) > 1e-13 * (l + r) + 1e-300) { split(p, sp, a, m, l, dep + 1); split(p, sp, m, b, r, dep + 1); } else { I.push({ p, sp, a, b, s: L, w: l + r }); L += l + r; } };
    for (const p of CV.partsOf(e)) { const sp = (u) => { const d = p.f(u)[1]; return Math.hypot(d.x, d.y); }, k = [p.a, ...p.br, p.b]; for (let i = 0; i + 1 < k.length; i++) split(p, sp, k[i], k[i + 1], gauss(sp, k[i], k[i + 1]), 0); }
    const len = (u) => { const q = I.find((x) => u <= x.b) || I[I.length - 1]; return u <= q.a ? q.s : u >= q.b ? q.s + q.w : q.s + gauss(q.sp, q.a, u); };
    const at = (s) => { // khoảng chứa s rồi Newton trong khoảng
      if (!(s > 0)) return { u: I[0].a, q: I[0] }; let lo = 0, hi = I.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (I[m].s <= s * (1 + 1e-14)) lo = m; else hi = m - 1; }
      const q = I[lo], w = s - q.s; if (w >= q.w) return { u: q.b, q }; let l = q.a, h = q.b, u = l + (h - l) * w / q.w;
      for (let k = 0; k < 60; k++) { const g = gauss(q.sp, q.a, u) - w; if (g > 0) h = u; else l = u; const v = q.sp(u); let n = v > 0 ? u - g / v : (l + h) / 2; if (!(n > l && n < h)) n = (l + h) / 2; if (Math.abs(n - u) < 1e-15 * (1 + Math.abs(u)) || h - l < 1e-16) { u = n; break; } u = n; } return { u, q };
    };
    const r = { key, L, len, at, a: I.length ? I[0].a : 0, b: I.length ? I[I.length - 1].b : 0 }; LC.set(e, r); return r;
  }
  /** Đường đi: { L, closed, at(s) → { p, a: góc tiếp tuyến }, back(pt): MEASURE bắt đầu từ cuối } — null: không phải đường */
  function path(e) {
    if (!e || !TYPES.includes(e.type)) return null; const dirOf = (v) => Math.atan2(v.y, v.x);
    if (e.type === 'line') { const L = G.dist(e.p1, e.p2), a = G.ang(e.p1, e.p2); return L > 0 ? { L, closed: false, at: (s) => ({ p: G.lerp(e.p1, e.p2, s / L), a }), back: (q) => G.dot(G.sub(q, e.p1), G.sub(e.p2, e.p1)) > L * L / 2 } : null; }
    if (e.type === 'circle' || e.type === 'arc') { const w = e.type === 'circle' ? TAU : G.sweep(e.a1, e.a2), a0 = e.type === 'circle' ? 0 : e.a1; return e.r > 0 ? { L: w * e.r, closed: e.type === 'circle', at: (s) => ({ p: G.polar(e.c, a0 + s / e.r, e.r), a: a0 + s / e.r + Math.PI / 2 }), back: (q) => { if (e.type === 'circle') return false; const r = G.normAng(G.ang(e.c, q) - a0); return r > w / 2 && r < w / 2 + Math.PI; } } : null; }
    if (e.type === 'pline') {
      const S = E.plineSegs(e); let L = 0; for (const x of S) { x.w = x.k === 'L' ? G.dist(x.a, x.b) : x.r * 4 * Math.abs(Math.atan(x.b)); x.s = L; L += x.w; } if (!(L > 0)) return null;
      const at = (s) => { let i = 0; while (i + 1 < S.length && S[i + 1].s <= s + 1e-9 * L) i++; const x = S[i], t = Math.max(0, s - x.s); if (x.k === 'L') return { p: G.lerp(x.a, x.b, t / x.w), a: G.ang(x.a, x.b) }; const z = x.b > 0 ? 1 : -1, g = G.ang(x.c, x.p) + z * t / x.r; return { p: G.polar(x.c, g, x.r), a: g + z * Math.PI / 2 }; };
      const back = (q) => { let bi = 0, bd = Infinity, bt = 0; for (const x of S) { let p, t; if (x.k === 'L') { t = Math.max(0, Math.min(1, G.closestOnSeg(q, x.a, x.b).t)); p = G.lerp(x.a, x.b, t); } else { const w = G.sweep(x.a1, x.a2), g = G.normAng(G.ang(x.c, q) - x.a1); t = g <= w ? g / w : g - w < TAU - g ? 1 : 0; p = G.polar(x.c, x.a1 + t * w, x.r); if (x.b < 0) t = 1 - t; } const d = G.dist(p, q); if (d < bd) { bd = d; bi = x.i; bt = t; } } return bi + bt > (e.pts.length - (e.closed ? 0 : 1)) / 2; };
      return { L, closed: !!e.closed, at, back };
    }
    const C = curveLen(e); if (!(C.L > 0) || !isFinite(C.L)) return null;
    return { L: C.L, closed: e.type === 'ellipse' ? CV.eFull(e) : CV.sClosedGeom(e), at: (s) => { const { u, q } = C.at(s), [p, d] = q.p.f(u); let v = d; if (!(Math.hypot(d.x, d.y) > 1e-12)) v = q.p.f(u + (u > (q.a + q.b) / 2 ? -1 : 1) * 1e-6 * (q.b - q.a))[1]; return { p, a: dirOf(v) }; },
      back: (q) => (e.type === 'ellipse' ? G.normAng(CV.eClosest(e, q).t - e.t1) >= CV.eSweep(e) / 2 - 1e-9 : CV.sParam(e, q) > (C.a + C.b) / 2) };
  }
  const MAX = 32767;
  /** DIVIDE: n phần bằng nhau → các điểm chia (đường kín: thêm điểm đầu) */
  function divide(e, n) { const P = path(e); if (!P || !(n >= 2) || n > MAX) return []; const out = []; for (let i = P.closed ? 0 : 1; i < n; i++) out.push(P.at(P.L * i / n)); return out; }
  /** MEASURE: các điểm cách nhau d dọc theo đường, tính từ đầu gần điểm chọn. null: quá nhiều điểm */
  function measure(e, d, pick) { const P = path(e); if (!P || !(d > 0)) return []; const n = Math.floor(P.L / d * (1 + 1e-12) + 1e-9); if (n > MAX) return null; const bk = pick && P.back(pick), out = []; for (let i = 1; i <= n; i++) out.push(P.at(Math.max(0, bk ? P.L - i * d : Math.min(P.L, i * d)))); return bk ? out.reverse() : out; }

  /* ---------- LENGTHEN ---------- */
  const open = (e) => !!e && (e.type === 'line' || e.type === 'arc' || (e.type === 'pline' && !e.closed && e.pts.length > 1) || (e.type === 'ellipse' && !CV.eFull(e)) || (e.type === 'spline' && !CV.sClosedGeom(e)));
  const ends = (e) => { const P = path(e); return P ? [P.at(0).p, P.at(P.L).p] : null; };
  /** Đầu gần điểm chọn: true = đầu cuối */
  const atEnd = (e, q) => { const [a, b] = ends(e); return G.dist(q, b) <= G.dist(q, a); };
  /** Góc ở tâm của cung, cung elip (theo tham số) */
  const angleOf = (e) => (e.type === 'arc' ? G.sweep(e.a1, e.a2) : e.type === 'ellipse' ? CV.eSweep(e) : null);
  function withAngle(e, end, w) { if (angleOf(e) == null || !(w > 1e-9) || w >= TAU - 1e-9) return null; const o = E.clone(e), [a, b] = e.type === 'arc' ? ['a1', 'a2'] : ['t1', 't2']; if (end) o[b] = G.normAng(e[a] + w); else o[a] = G.normAng(e[b] - w); return o; }
  /** Đường e với độ dài mới, đầu end thay đổi, đầu kia đứng yên. null: không được */
  function toLength(e, end, L2) {
    const P = path(e); if (!P || !open(e) || !(L2 > 1e-9 * Math.max(1, P.L)) || !isFinite(L2)) return null; if (Math.abs(L2 - P.L) < 1e-12 * P.L) return E.clone(e); const o = E.clone(e);
    if (e.type === 'line') { if (end) o.p2 = G.lerp(e.p1, e.p2, L2 / P.L); else o.p1 = G.lerp(e.p2, e.p1, L2 / P.L); return o; }
    if (e.type === 'arc') return withAngle(e, end, L2 / e.r);
    if (e.type === 'ellipse') {
      const f = Object.assign(E.clone(e), { t1: end ? e.t1 : e.t2, t2: end ? e.t1 : e.t2 }), F = curveLen(f); if (L2 >= F.L * (1 - 1e-9)) return null; // cả vòng elip bắt đầu từ đầu đứng yên
      const u = F.at(end ? L2 : F.L - L2).u; if (end) o.t2 = G.normAng(u); else o.t1 = G.normAng(u); return o;
    }
    if (e.type === 'spline') {
      if (L2 > P.L) { const q = P.at(end ? P.L : 0), k = (end ? 1 : -1) * (L2 - P.L); const s = CV.extendSpline(e, G.polar(q.p, q.a, k), end); return s ? CV.dropFit(s) : null; } // kéo theo tiếp tuyến
      const C = curveLen(e), u = C.at(end ? L2 : P.L - L2).u, s = CV.subSpline(e, end ? C.a : u, end ? u : C.b); if (!s) return null; delete o.w; delete o.periodic; delete o.closed; CV.dropFit(o); return CV.dropFit(Object.assign(o, s));
    }
    // đa tuyến: kéo dài cạnh ngoài cùng; rút ngắn thì bỏ các cạnh đã qua. Bề rộng thuôn đi theo tỉ lệ
    const PW = E.PW; delete o.crv; if (!end) { rev(o); const r = toLength(o, true, L2); return r ? rev(r) : null; }
    const S = E.plineSegs(e); let s = 0, i = 0; const wd = (x) => (x.k === 'L' ? G.dist(x.a, x.b) : x.r * 4 * Math.abs(Math.atan(x.b))); for (; i + 1 < S.length; i++) { const w = wd(S[i]); if (L2 <= s + w * (1 + 1e-12)) break; s += w; }
    const x = S[i], k = (L2 - s) / wd(x), a = o.pts[x.i], b0 = e.pts[x.i + 1], w = a.sw || a.ew ? [a.sw || 0, Math.max(0, (a.sw || 0) + ((a.ew || 0) - (a.sw || 0)) * k)] : null; let p;
    if (x.k === 'L') p = G.lerp(x.a, x.b, k); else { const sw = 4 * Math.atan(x.b) * k; if (Math.abs(sw) >= TAU - 1e-9) return null; p = G.polar(x.c, G.ang(x.c, x.p) + sw, x.r); a.b = Math.tan(sw / 4); }
    o.pts = o.pts.slice(0, x.i + 1); if (w) PW.set(a, w[0], w[1]); o.pts.push(Object.assign(k === 1 ? { ...b0 } : {}, { x: p.x, y: p.y, b: 0 })); return o;
  }
  /** Đảo chiều đa tuyến (cung, bề rộng) */
  function rev(o) { const n = o.pts.length, P = o.pts; o.pts = P.map((_, i) => { const q = P[n - 1 - i], s = P[n - 2 - i], r = { x: q.x, y: q.y, b: s && s.b ? -s.b : 0 }; if (s && (s.sw || s.ew)) E.PW.set(r, s.ew || 0, s.sw || 0); return r; }); return o; }
  /** LENGTHEN DYnamic: độ dài mới khi kéo đầu end tới gần điểm q (đầu mút chạy trên chính đường hoặc phần kéo dài) */
  function dynLength(e, end, q) {
    const P = path(e); if (!P) return null;
    if (e.type === 'line') { const a = end ? e.p1 : e.p2, b = end ? e.p2 : e.p1, t = G.dot(G.sub(q, a), G.sub(b, a)) / P.L; return t > 0 ? t : null; }
    if (e.type === 'arc') return e.r * (end ? G.normAng(G.ang(e.c, q) - e.a1) : G.normAng(e.a2 - G.ang(e.c, q)));
    if (e.type === 'ellipse') { const f = Object.assign(E.clone(e), { t1: 0, t2: TAU }), t = CV.eClosest(f, q).t, w = end ? G.normAng(t - e.t1) : G.normAng(e.t2 - t); if (!(w > 1e-9)) return null; return curveLen(Object.assign(E.clone(e), end ? { t2: G.normAng(e.t1 + w) } : { t1: G.normAng(e.t2 - w) })).L; }
    const tip = P.at(end ? P.L : 0), out = G.dot(G.sub(q, tip.p), G.polar({ x: 0, y: 0 }, tip.a, end ? 1 : -1));
    if (e.type === 'spline') { const C = curveLen(e), s = C.len(CV.sParam(e, q)), l = end ? s : P.L - s; if (l >= P.L * (1 - 1e-9) && out > 0) return P.L + out; return l > 1e-9 * P.L ? l : null; }
    const S = E.plineSegs(e), x = end ? S[S.length - 1] : S[0], g = x.k === 'L' ? { type: 'line', p1: x.a, p2: x.b } : { type: 'arc', c: x.c, r: x.r, a1: x.a1, a2: x.a2 }, z = dynLength(g, x.k === 'L' ? end : end === x.b > 0, q); return z == null ? null : P.L - path(g).L + z;
  }
  CAD.AlongJS = { TYPES, path, divide, measure, open, ends, atEnd, angleOf, withAngle, toLength, dynLength, curveLen, MAX };
})(globalThis.CAD = globalThis.CAD || {});
