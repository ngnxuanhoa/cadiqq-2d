/* CADIQQ 2D - OFFSET elip, spline như AutoCAD: đường song song đúng khoảng cách, phần tự giao bị cắt bỏ. Góc lõm giữ nhọn (mỗi phía một spline),
   góc lồi nối bằng cung tròn; mỗi phần trơn cho ra một spline bậc 3 bám sát đường đúng. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, CV = CAD.Curves, TAU = G.TAU;

  /* ---------- Điểm và đạo hàm ---------- */
  /** u → [điểm, đạo hàm bậc 1, bậc 2] của elip hoặc spline (đường đạo hàm tính sẵn một lần) */
  function evalOf(e) {
    if (e.type === 'ellipse') { const A = CV.eAxes(e), v = (m, n) => ({ x: A.u.x * A.a * m + A.v.x * A.b * n, y: A.u.y * A.a * m + A.v.y * A.b * n }); return (t) => { const c = Math.cos(t), s = Math.sin(t), p = v(c, s); return [{ x: e.c.x + p.x, y: e.c.y + p.y }, v(-s, c), { x: -p.x, y: -p.y }]; }; }
    const p = e.deg, w = e.w, hodo = (C) => ({ deg: C.deg - 1, knots: C.knots.slice(1, -1), ctrl: C.ctrl.slice(1).map((q, i) => { const h = C.knots[i + C.deg + 1] - C.knots[i + 1], f = h > 0 ? C.deg / h : 0; return { x: (q.x - C.ctrl[i].x) * f, y: (q.y - C.ctrl[i].y) * f }; }) });
    const Z = { x: 0, y: 0 }, chain = (ctrl) => { const a = { deg: p, knots: e.knots, ctrl }, b = hodo(a), c = p > 1 ? hodo(b) : null; return (u) => [CV.sPt(a, u), CV.sPt(b, u), c ? CV.sPt(c, u) : Z]; };
    if (!w) return chain(e.ctrl);
    const N = chain(e.ctrl.map((q, i) => ({ x: q.x * w[i], y: q.y * w[i] }))), W = chain(w.map((x) => ({ x, y: 0 })));
    return (u) => { const n = N(u), d = W(u), k = d[0].x, C = { x: n[0].x / k, y: n[0].y / k }, c1 = { x: (n[1].x - d[1].x * C.x) / k, y: (n[1].y - d[1].x * C.y) / k }; return [C, c1, { x: (n[2].x - 2 * d[1].x * c1.x - d[2].x * C.x) / k, y: (n[2].y - 2 * d[1].x * c1.y - d[2].x * C.y) / k }]; };
  }
  const isClosed = (e) => (e.type === 'ellipse' ? CV.eFull(e) : CV.sClosedGeom(e));
  /** Các phần có đạo hàm bậc hai liên tục: [{ f, a, b, br: các nút bên trong }]; giữa hai phần: trơn (cùng hướng) hoặc góc */
  function partsOf(e) {
    if (e.type === 'ellipse') { const a = e.t1 || 0, w = CV.eSweep(e), n = Math.max(2, Math.ceil(w / (Math.PI / 4))); return [{ f: evalOf(e), a, b: a + w, br: Array.from({ length: n - 1 }, (_, i) => a + w * (i + 1) / n) }]; }
    const [u0, u1] = CV.sDom(e), kn = [...new Set(e.knots.filter((x) => x >= u0 && x <= u1))].sort((x, y) => x - y), eps = (u1 - u0) * 1e-12, k = kn.filter((x, i) => i === 0 || x - kn[i - 1] > eps), mul = (x) => e.knots.filter((y) => Math.abs(y - x) <= eps).length;
    const cut = [u0, ...k.filter((x) => x > u0 + eps && x < u1 - eps && mul(x) >= Math.max(1, e.deg - 1)), u1], out = [];
    for (let i = 0; i + 1 < cut.length; i++) { const s = cut.length === 2 && !e.periodic ? e : CV.subSpline(e, cut[i], cut[i + 1]); if (!s) continue; const [a, b] = CV.sDom(s); out.push({ f: evalOf(s), a, b, br: [...new Set(s.knots)].filter((x) => x > a + eps && x < b - eps) }); }
    return out;
  }
  const unitD = (P, u) => { let d = P.f(u)[1], l = Math.hypot(d.x, d.y); if (!(l > 1e-12)) { const h = (P.b - P.a) * 1e-6; d = P.f(u + (u - P.a < P.b - u ? h : -h))[1]; l = Math.hypot(d.x, d.y) || 1; } return { x: d.x / l, y: d.y / l }; };
  const turn = (s, t) => Math.atan2(G.cross(s, t), G.dot(s, t));
  const SRC = new WeakMap();
  /** Chuẩn bị đường gốc (lưu đệm): các phần, góc giữa các phần, điểm rời để tìm khoảng cách */
  function source(e) {
    const key = e.type === 'ellipse' ? JSON.stringify([e.c, e.maj, e.ratio, e.t1, e.t2]) : JSON.stringify([e.deg, e.knots, e.ctrl, e.w]), c = SRC.get(e); if (c && c.key === key) return c;
    const parts = partsOf(e), closed = isClosed(e), S = [];
    let tot = 0; for (const p of parts) tot += p.br.length + 1; const per = Math.max(6, Math.min(32, Math.floor(6000 / tot)));
    parts.forEach((p, i) => { p.us = []; const k = [p.a, ...p.br, p.b]; for (let j = 0; j + 1 < k.length; j++) for (let q = 0; q < per; q++) p.us.push(k[j] + (k[j + 1] - k[j]) * q / per); p.us.push(p.b); p.ps = p.us.map((u) => p.f(u)[0]); for (let j = 0; j + 1 < p.ps.length; j++) S.push([p.ps[j], p.ps[j + 1], i, p.us[j], p.us[j + 1]]); });
    const joint = parts.map((p, i) => { const n = i + 1 < parts.length ? i + 1 : closed ? 0 : -1; if (n < 0) return null; const a = turn(unitD(p, p.b), unitD(parts[n], parts[n].a)); return { n, a, v: p.f(p.b)[0], sharp: Math.abs(a) > 1e-5 }; });
    const r = { key, parts, closed, S, joint, off: new Map() }; SRC.set(e, r); return r;
  }
  /** Điểm gần q nhất trên đường gốc → { d, i: phần, u } */
  function nearest(X, q, more = 0) {
    let bd = Infinity; const D = X.S.map((s) => { const v = G.dist(q, G.lerp(s[0], s[1], Math.max(0, Math.min(1, G.closestOnSeg(q, s[0], s[1]).t)))); if (v < bd) bd = v; return v; });
    let best = null; const lim = bd * (1 + 1e-3) + more;
    for (let j = 0; j < D.length; j++) {
      if (D[j] > lim || (j && D[j - 1] < D[j]) || (j + 1 < D.length && D[j + 1] < D[j])) continue; const s = X.S[j], p = X.parts[s[2]]; let u = s[3] + (s[4] - s[3]) * Math.max(0, Math.min(1, G.closestOnSeg(q, s[0], s[1]).t));
      for (let k = 0; k < 12; k++) { const [P, a, b] = p.f(u), r = G.sub(P, q), g = G.dot(r, a), h = G.dot(a, a) + G.dot(r, b), st = h > 1e-300 ? g / h : 0, n = Math.max(p.a, Math.min(p.b, u - Math.max(s[3] - s[4], Math.min(s[4] - s[3], st)))); if (Math.abs(n - u) <= 1e-14 * (1 + Math.abs(u))) break; u = n; }
      const v = G.dist(p.f(u)[0], q); if (!best || v < best.d) best = { d: v, i: s[2], u };
    }
    return best;
  }
  /** Phía offset: 1 = bên trái theo chiều đường, -1 = bên phải */
  function sideOf(X, q) {
    const n = nearest(X, q), p = X.parts[n.i], tol = 1e-7 * (p.b - p.a), J = n.u >= p.b - tol ? X.joint[n.i] : n.u <= p.a + tol ? X.joint.find((j) => j && j.n === n.i) : null;
    if (J && J.sharp) return J.a > 0 ? -1 : 1; return G.cross(unitD(p, n.u), G.sub(q, p.f(n.u)[0])) > 0 ? 1 : -1;
  }

  /* ---------- Spline bậc 3 liền bậc hai qua các điểm, cho đạo hàm hai đầu ---------- */
  function cubic(U, P, d0, d1) {
    const n = U.length - 1, h = []; for (let i = 0; i < n; i++) h.push(U[i + 1] - U[i]); const m = new Array(n + 1); m[0] = d0; m[n] = d1;
    const c = [0], r = [d0]; // Thomas
    for (let i = 1; i < n; i++) {
      const a = h[i], b = 2 * (h[i - 1] + h[i]), g = h[i - 1], q = b - a * c[i - 1], R = (k) => 3 * (h[i] * (P[i][k] - P[i - 1][k]) / h[i - 1] + h[i - 1] * (P[i + 1][k] - P[i][k]) / h[i]);
      c.push(g / q); r.push({ x: (R('x') - a * r[i - 1].x) / q, y: (R('y') - a * r[i - 1].y) / q });
    }
    for (let i = n - 1; i > 0; i--) m[i] = { x: r[i].x - c[i] * m[i + 1].x, y: r[i].y - c[i] * m[i + 1].y };
    const at = (p, v, k) => ({ x: p.x + v.x * k, y: p.y + v.y * k }), C = [P[0], at(P[0], m[0], h[0] / 3)];
    for (let i = 1; i < n; i++) { const b1 = at(P[i], m[i], h[i] / 3), b2 = at(P[i + 1], m[i + 1], -h[i] / 3); C.push(G.lerp(b1, b2, -h[i - 1] / h[i])); }
    C.push(at(P[n], m[n], -h[n - 1] / 3), P[n]);
    const mid = (i) => { const a = at(P[i], m[i], h[i] / 3), b = at(P[i + 1], m[i + 1], -h[i] / 3); return { x: (P[i].x + 3 * a.x + 3 * b.x + P[i + 1].x) / 8, y: (P[i].y + 3 * a.y + 3 * b.y + P[i + 1].y) / 8 }; };
    return { mid, s: { deg: 3, knots: [U[0], U[0], U[0], ...U, U[n], U[n], U[n]], ctrl: C.map((q) => ({ x: q.x, y: q.y })) } };
  }
  /** Spline bám đường el trên [a, b], chia thêm điểm tới khi lệch không quá tol */
  function fitRun(el, a, b, tol) {
    let U = [a, ...el.br.filter((x) => x > a + 1e-9 * (b - a) && x < b - 1e-9 * (b - a)), b]; const D0 = el.D(a), D1 = el.D(b); let r = null; { const V = []; for (let i = 0; i + 1 < U.length; i++) V.push(U[i], (U[i] + U[i + 1]) / 2); V.push(b); U = V; }
    const P = U.map(el.P); let Q = P;
    for (let k = 0; k < 14; k++) {
      r = cubic(U, Q, D0, D1); const V = [], W = []; let n = 0;
      for (let i = 0; i + 1 < U.length; i++) { V.push(U[i]); W.push(Q[i]); const u = (U[i] + U[i + 1]) / 2, p = el.P(u); if (G.dist(p, r.mid(i)) > tol) { V.push(u); W.push(p); n++; } }
      if (!n || U.length > 1500) break; V.push(b); W.push(Q[Q.length - 1]); U = V; Q = W;
    }
    return r.s;
  }

  /* ---------- Đường song song thô, tự giao, chọn phần hợp lệ ---------- */
  function build(X, d, sg) {
    const L = [];
    X.parts.forEach((p, i) => {
      const fac = (u) => { const [, a, b] = p.f(u), l = Math.hypot(a.x, a.y); return l > 1e-12 ? 1 - sg * d * G.cross(a, b) / (l * l * l) : 1; }, P = (u) => { const q = p.f(u)[0], t = unitD(p, u); return { x: q.x - sg * d * t.y, y: q.y + sg * d * t.x }; };
      const D = (u) => { const a = p.f(u)[1], k = fac(u); return { x: a.x * k, y: a.y * k }; }, el = { k: 'c', i, P, D, a: p.a, b: p.b, br: p.br, cusp: [] };
      // điểm lùi (bán kính cong = d): thêm vào các điểm rời, chia mịn quanh đó
      let us = p.us.slice(); const F = us.map(fac), add = [];
      const root = (l, r) => { let a = l, b = r, fa = fac(a); for (let k = 0; k < 60; k++) { const m = (a + b) / 2, fm = fac(m); if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m; } return (a + b) / 2; };
      const near = (z, l, r) => { el.cusp.push(z); add.push(z); for (let k = 1; k <= 8; k++) { add.push(z - (z - l) * Math.pow(0.5, k), z + (r - z) * Math.pow(0.5, k)); } };
      for (let j = 0; j + 1 < us.length; j++) if ((F[j] > 0) !== (F[j + 1] > 0)) near(root(us[j], us[j + 1]), us[j], us[j + 1]);
      for (let j = 1; j + 1 < us.length; j++) if (F[j] > 0 && F[j] < 0.5 && F[j] <= F[j - 1] && F[j] <= F[j + 1] && F[j - 1] > 0 && F[j + 1] > 0) { let l = us[j - 1], r = us[j + 1]; for (let k = 0; k < 40; k++) { const m1 = l + (r - l) * 0.382, m2 = l + (r - l) * 0.618; if (fac(m1) < fac(m2)) r = m2; else l = m1; } const z = (l + r) / 2; if (fac(z) < 0) { near(root(us[j - 1], z), us[j - 1], z); near(root(z, us[j + 1]), z, us[j + 1]); } }
      if (add.length) us = [...new Set(us.concat(add))].sort((x, y) => x - y); el.us = us; L.push(el);
      const J = X.joint[i]; if (J && J.sharp) { el.corner = true; if (sg * J.a < 0 || Math.abs(J.a) > Math.PI - 1e-9) { const w = Math.abs(J.a) > Math.PI - 1e-9 ? -sg * Math.PI : J.a, t = unitD(p, p.b), a0 = Math.atan2(sg * t.x, -sg * t.y), z = Math.sign(w), n = Math.max(4, Math.ceil(Math.abs(w) / 0.1)); L.push({ k: 'a', c: J.v, r: d, a0, z, a: 0, b: Math.abs(w), br: [], cusp: [], P: (u) => G.polar(J.v, a0 + z * u, d), D: (u) => ({ x: -Math.sin(a0 + z * u) * d * z, y: Math.cos(a0 + z * u) * d * z }), us: Array.from({ length: n + 1 }, (_, k) => Math.abs(w) * k / n) }); } }
    });
    return L;
  }
  /** Đường gốc có tự cắt không (lưu đệm) */
  function selfCross(X) {
    if (X.sx != null) return X.sx; const S = X.S.map((s, j) => ({ j, a: s[0], b: s[1], x0: Math.min(s[0].x, s[1].x), x1: Math.max(s[0].x, s[1].x), y0: Math.min(s[0].y, s[1].y), y1: Math.max(s[0].y, s[1].y) })).sort((p, q) => p.x0 - q.x0), n = S.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n && S[j].x0 <= S[i].x1; j++) { const p = S[i], q = S[j], k = Math.abs(p.j - q.j); if (p.y0 > q.y1 || q.y0 > p.y1 || k <= 1 || (X.closed && k === n - 1)) continue; const x = G.lineLine(p.a, p.b, q.a, q.b); if (x && x.t >= 0 && x.t <= 1 && x.u >= 0 && x.u <= 1) return (X.sx = true); }
    return (X.sx = false);
  }
  /** Các chỗ cắt của L: tự giao, và giao với L2 (phía bên kia, khi đường gốc tự cắt) */
  function crossings(L, size, L2 = []) {
    const S = []; for (const el of L2) el.far = true; [...L, ...L2].forEach((el) => { el.ps = el.us.map(el.P); el.cut = [...el.cusp]; for (let j = 0; j + 1 < el.ps.length; j++) { const a = el.ps[j], b = el.ps[j + 1]; S.push({ el, j, a, b, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) }); } });
    S.sort((p, q) => p.x0 - q.x0); const tol = 1e-9 * size;
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length && S[j].x0 <= S[i].x1; j++) {
      const p = S[i], q = S[j]; if (p.y0 > q.y1 || q.y0 > p.y1 || (p.el.far && q.el.far) || (p.el === q.el && Math.abs(p.j - q.j) <= 1)) continue; const x = G.lineLine(p.a, p.b, q.a, q.b); if (!x || x.t < -1e-6 || x.t > 1 + 1e-6 || x.u < -1e-6 || x.u > 1 + 1e-6) continue;
      if ([p.a, p.b].some((m) => [q.a, q.b].some((n) => G.dist(m, n) < tol)) && p.el !== q.el) continue; // hai phần liền nhau, chung đầu
      let u = p.el.us[p.j] + (p.el.us[p.j + 1] - p.el.us[p.j]) * x.t, v = q.el.us[q.j] + (q.el.us[q.j + 1] - q.el.us[q.j]) * x.u; const u0 = u, v0 = v; let ok = false; const cl = (e, t) => Math.max(e.a, Math.min(e.b, t));
      for (let k = 0; k < 25; k++) { const F = G.sub(p.el.P(u), q.el.P(v)); if (Math.hypot(F.x, F.y) < 1e-12 * size) { ok = true; break; } const A = p.el.D(u), B = q.el.D(v), det = -A.x * B.y + A.y * B.x; if (Math.abs(det) < 1e-300) break; u = cl(p.el, u - (-F.x * B.y + F.y * B.x) / det); v = cl(q.el, v - (A.x * F.y - A.y * F.x) / det); }
      if (!ok) ok = G.dist(p.el.P(u), q.el.P(v)) < 1e-9 * size; const wu = p.el.us[p.j + 1] - p.el.us[p.j], wv = q.el.us[q.j + 1] - q.el.us[q.j]; if (!ok || Math.abs(u - u0) > 3 * wu || Math.abs(v - v0) > 3 * wv || (p.el === q.el && Math.abs(u - v) < 1e-9 * (p.el.b - p.el.a))) { u = u0; v = v0; }
      p.el.cut.push(u); q.el.cut.push(v);
    }
  }
  /** OFFSET elip, spline → mảng spline và cung (rỗng: không còn gì) */
  CV.offsetAll = (e, d, side) => {
    if (!(d > 0) || !isFinite(d)) return []; const X = source(e); if (!X.parts.length) return []; const sg = sideOf(X, side), key = sg + '|' + d; let R = X.off.get(key);
    if (!R) { R = run(X, d, sg); if (X.off.size > 8) X.off.clear(); X.off.set(key, R); }
    const pr = Object.assign({ layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...CAD.E.trp(e) }, e.lts ? { lts: e.lts } : {}); return R.map((o) => Object.assign(JSON.parse(JSON.stringify(o)), pr));
  };
  CV.offset = (e, d, side) => CV.offsetAll(e, d, side)[0] || null;
  function run(X, d, sg) {
    const B = G.bboxEmpty(); for (const s of X.S) { G.bboxAdd(B, s[0]); G.bboxAdd(B, s[1]); } const size = B.maxx - B.minx + B.maxy - B.miny + d, L = build(X, d, sg); crossings(L, size, selfCross(X) ? build(X, d, -sg) : []);
    const ok = (el, u) => nearest(X, el.P(u), 1e-3 * d).d >= d * (1 - 1e-6) - 1e-9 * size; // đủ xa đường gốc, kể cả hai đầu mút hở (như AutoCAD)
    /** Các phần giữ lại của [a, b]: thường là cả đoạn hoặc không có gì; lẫn lộn (chỗ cắt bị sót) thì chia đôi tìm ranh giới */
    const keep = (el, a, b) => {
      const T = [0.03, 0.17, 0.33, 0.5, 0.67, 0.83, 0.97].map((t) => a + (b - a) * t), V = T.map((u) => ok(el, u)); if (V.every((v) => v)) return [[a, b]]; if (!V.some((v) => v)) return [];
      const out = []; let from = V[0] ? a : null; for (let i = 1; i < T.length; i++) { if (V[i] === V[i - 1]) continue; let l = T[i - 1], r = T[i]; for (let k = 0; k < 45; k++) { const m = (l + r) / 2; if (ok(el, m) === V[i - 1]) l = m; else r = m; } if (from != null) { out.push([from, l]); from = null; } else from = r; } if (from != null) out.push([from, b]); return out;
    };
    const runs = [];
    L.forEach((el, i) => {
      const w = el.b - el.a, C = [el.a, ...el.cut.filter((u) => u > el.a + 1e-10 * w && u < el.b - 1e-10 * w).sort((x, y) => x - y), el.b]; let cur = null;
      for (let k = 0; k + 1 < C.length; k++) { if (C[k + 1] - C[k] < 1e-9 * w) { if (cur) cur.b = C[k + 1]; continue; } const Q = keep(el, C[k], C[k + 1]); if (!Q.length) { cur = null; continue; } for (const q of Q) { if (cur && q[0] === C[k]) cur.b = q[1]; else runs.push((cur = { i, el, a: q[0], b: q[1] })); } if (cur.b !== C[k + 1]) cur = null; }
    });
    const tol = 1e-6 * size, out = [], open = (r, q) => r.el.k === 'c' && q.el.k === 'c' && !r.el.corner && r.b === r.el.b && q.a === q.el.a && q.i === (r.i + 1) % L.length && (q.i > r.i || X.closed);
    const G1 = []; for (const r of runs) { const g = G1[G1.length - 1]; if (g && open(g[g.length - 1], r)) g.push(r); else G1.push([r]); } // các phần nối trơn: một spline
    let ring = false; if (X.closed && G1.length) { const f = G1[0], l = G1[G1.length - 1]; if (open(l[l.length - 1], f[0])) { if (f === l) ring = true; else { G1.pop(); G1[0] = l.concat(f); } } }
    for (const g of G1) {
      if (g[0].el.k === 'a') { const r = g[0], q = r.el, a = q.a0 + q.z * r.a, b = q.a0 + q.z * r.b; if ((r.b - r.a) * d > 1e-7 * size) out.push({ type: 'arc', c: { x: q.c.x, y: q.c.y }, r: d, a1: G.normAng(q.z > 0 ? a : b), a2: G.normAng(q.z > 0 ? b : a) }); continue; }
      let s = null; for (const r of g) { const t = fitRun(r.el, r.a, r.b, tol); s = s ? CV.joinSplines(s, t) : t; } const u0 = s.knots[0]; s.knots = s.knots.map((x) => x - u0); if (!(CV.sLen(s) > 1e-7 * size)) continue;
      if (ring) { s.closed = true; s.ctrl[s.ctrl.length - 1] = { ...s.ctrl[0] }; } out.push(Object.assign({ type: 'spline' }, s));
    }
    return out;
  }
  CV.evalOf = evalOf; CV.partsOf = partsOf;
})(globalThis.CAD = globalThis.CAD || {});
