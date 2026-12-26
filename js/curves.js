/* CADIQQ - Thực thể ELLIPSE và SPLINE gốc (NURBS): tính điểm, nội suy qua điểm, cắt đoạn con, biến đổi affine chính xác.
   ellipse: { c, maj (véc-tơ tới đầu trục lớn), ratio (trục nhỏ / trục lớn, 0 < ratio ≤ 1), t1, t2 (tham số, rad; elip đủ: 0 → 2π) }
   spline:  { deg, knots[], ctrl[{x,y}], w?[] (trọng số, NURBS hữu tỉ), fit?[{x,y}] (điểm đi qua), closed?, periodic? } */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M;
  const TAU = Math.PI * 2;
  const CV = {};

  /* ================= ELIP ================= */
  const eAxes = (e) => { const a = G.len(e.maj); const u = a > 0 ? { x: e.maj.x / a, y: e.maj.y / a } : { x: 1, y: 0 }; return { a, b: a * e.ratio, u, v: G.perp(u) }; };
  const eSweep = (e) => G.sweep(e.t1 || 0, e.t2 == null ? TAU : e.t2);
  const eFull = (e) => eSweep(e) >= TAU - 1e-9;
  /** Điểm trên elip tại tham số t */
  const ePt = (e, t) => { const A = eAxes(e); const ca = A.a * Math.cos(t), sb = A.b * Math.sin(t); return { x: e.c.x + A.u.x * ca + A.v.x * sb, y: e.c.y + A.u.y * ca + A.v.y * sb }; };
  /** Tham số của điểm p (chiếu theo góc elip) */
  const eParam = (e, p) => { const A = eAxes(e); const d = G.sub(p, e.c); return G.normAng(Math.atan2(G.dot(d, A.v) / (A.b || 1e-12), G.dot(d, A.u) / (A.a || 1e-12))); };
  /** Tham số tương đối (0 → sweep) tính từ t1 */
  const eRel = (e, t) => G.normAng(t - (e.t1 || 0));
  /** Điểm rời đều: sai số dây cung ~1e-5 kích thước */
  const ePts = (e, n0) => {
    const sw = eSweep(e); const n = n0 || Math.max(16, Math.ceil(720 * sw / TAU));
    // như ePt(e, t) từng điểm, nhưng tính trục elip một lần (cùng phép tính → cùng kết quả)
    const A = eAxes(e), t1 = e.t1 || 0, cx = e.c.x, cy = e.c.y; const out = [];
    for (let i = 0; i <= n; i++) { const t = t1 + sw * i / n; const ca = A.a * Math.cos(t), sb = A.b * Math.sin(t); out.push({ x: cx + A.u.x * ca + A.v.x * sb, y: cy + A.u.y * ca + A.v.y * sb }); }
    return out;
  };
  /** Điểm đầu và cuối của ePts (cùng phép tính → cùng kết quả) */
  const eEnds = (e) => { const sw = eSweep(e), n = Math.max(16, Math.ceil(720 * sw / TAU)), A = eAxes(e), t1 = e.t1 || 0, f = (i) => { const t = t1 + sw * i / n, ca = A.a * Math.cos(t), sb = A.b * Math.sin(t); return { x: e.c.x + A.u.x * ca + A.v.x * sb, y: e.c.y + A.u.y * ca + A.v.y * sb }; }; return [f(0), f(n)]; };
  /** Điểm gần nhất trên elip: dò thô rồi Newton có chặn hai đầu (Newton trần dễ hội tụ nhầm khi điểm nằm gần tâm) */
  function eClosest(e, p) {
    const A = eAxes(e), d = G.sub(p, e.c), x = G.dot(d, A.u), y = G.dot(d, A.v), full = eFull(e), t0 = full ? 0 : e.t1, sw = full ? TAU : eSweep(e), n = Math.max(4, Math.ceil(24 * sw / TAU)), D = (t) => Math.hypot(A.a * Math.cos(t) - x, A.b * Math.sin(t) - y);
    let bi = 0, bd = Infinity; for (let i = 0; i <= n; i++) { const v = D(t0 + sw * i / n); if (v < bd) { bd = v; bi = i; } }
    const at = (i) => t0 + sw * i / n; let lo = at(full ? bi - 1 : Math.max(0, bi - 1)), hi = at(full ? bi + 1 : Math.min(n, bi + 1)), t = at(bi);
    for (let k = 0; k < 60 && hi > lo; k++) {
      const c = Math.cos(t), s = Math.sin(t), ex = A.a * c - x, ey = A.b * s - y, f = -A.a * s * ex + A.b * c * ey, df = -A.a * c * ex + A.a * A.a * s * s - A.b * s * ey + A.b * A.b * c * c;
      if (f > 0) hi = t; else lo = t; let m = df > 0 ? t - f / df : (lo + hi) / 2; if (!(m >= lo && m <= hi)) m = (lo + hi) / 2; if (Math.abs(m - t) < 1e-15 * (1 + Math.abs(t))) { t = m; break; } t = m;
    }
    if (!full) for (const z of [t0, t0 + sw]) if (D(z) <= D(t)) t = z; t = G.normAng(t); return { pt: ePt(e, t), t };
  }
  /** Ảnh của elip qua ma trận affine bất kỳ (kể cả co giãn không đều, đối xứng) */
  function eTransform(e, m) {
    const A = eAxes(e); const U = M.vec(m, G.mul(A.u, A.a)), V = M.vec(m, G.mul(A.v, A.b));
    let t0 = 0.5 * Math.atan2(2 * G.dot(U, V), G.dot(U, U) - G.dot(V, V));
    const axis = (t) => G.add(G.mul(U, Math.cos(t)), G.mul(V, Math.sin(t)));
    let mj = axis(t0), w = axis(t0 + Math.PI / 2);
    if (G.len(w) > G.len(mj)) { t0 += Math.PI / 2; mj = axis(t0); w = axis(t0 + Math.PI / 2); }
    const a = G.len(mj), b = G.len(w); const sgn = G.cross(mj, w) >= 0 ? 1 : -1;
    const map = (t) => G.normAng(sgn * (t - t0));
    if (e.tz) { const [z, a1, b1] = e.tz, k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1, c1 = Math.cos(t0), s1 = Math.sin(t0); e.tz = [z * k, (a1 * c1 + b1 * s1) * k, sgn * (b1 * c1 - a1 * s1) * k]; }
    e.c = M.apply(m, e.c); e.maj = mj; e.ratio = a > 1e-15 ? Math.min(1, b / a) : 1;
    if (eFull(e)) { e.t1 = 0; e.t2 = TAU; }
    else if (sgn > 0) { e.t1 = map(e.t1); e.t2 = map(e.t2); }
    else { const s = map(e.t2), en = map(e.t1); e.t1 = s; e.t2 = en; }
    if (e.tz) e.zr = eZr(e); return e;
  }
  /* ---------- Tròn, cung, elip trên mặt phẳng nghiêng: hình chiếu là elip, kèm cao độ tz = [zc, za, zb]: z(t) = zc + za·cos t + zb·sin t ---------- */
  function eZr(e) { const [z, a, b] = e.tz, f = Math.atan2(b, a), T = eFull(e) ? [f, f + Math.PI] : [e.t1, e.t2, ...[f, f + Math.PI].filter((t) => eRel(e, G.normAng(t)) <= eSweep(e))], Z = T.map((t) => z + a * Math.cos(t) + b * Math.sin(t)); return [Math.min(...Z), Math.max(...Z)]; }
  /** Hệ trục của mặt phẳng có pháp tuyến n (quy tắc trục tuỳ ý của AutoCAD): { ax, ay, n } */
  function ocs(n) { const L = Math.hypot(n.x, n.y, n.z) || 1; n = { x: n.x / L, y: n.y / L, z: n.z / L }; const cr = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }), un = (v) => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; }; const ax = un(cr(Math.abs(n.x) < 1 / 64 && Math.abs(n.y) < 1 / 64 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 }, n)); return { ax, ay: un(cr(n, ax)), n }; }
  /** C + U·cos t + V·sin t (véc-tơ 3 chiều), t1…t2 → hình chiếu elip */
  function eFrom3(C, U, V, t1, t2) {
    let t0 = 0.5 * Math.atan2(2 * (U.x * V.x + U.y * V.y), U.x * U.x + U.y * U.y - V.x * V.x - V.y * V.y); const c = Math.cos(t0), s = Math.sin(t0), A = { x: U.x * c + V.x * s, y: U.y * c + V.y * s, z: U.z * c + V.z * s }, B = { x: V.x * c - U.x * s, y: V.y * c - U.y * s, z: V.z * c - U.z * s };
    const sg = A.x * B.y - A.y * B.x >= 0 ? 1 : -1, a = Math.hypot(A.x, A.y), b = Math.hypot(B.x, B.y), full = Math.abs(t2 - t1) >= TAU - 1e-9; if (!(a > 1e-12)) return null; if (t2 < t1) t2 += TAU;
    const e = { type: 'ellipse', c: { x: C.x, y: C.y }, maj: { x: A.x, y: A.y }, ratio: Math.min(1, Math.max(1e-6, b / a)), t1: full ? 0 : G.normAng(sg > 0 ? t1 - t0 : t0 - t2), t2: full ? TAU : G.normAng(sg > 0 ? t2 - t0 : t0 - t1), tz: [C.z, A.z, sg * B.z] }; e.zr = eZr(e); return e;
  }
  /** Ngược lại: { C, n, circle: { r, a1, a2 } } hoặc { C, n, maj, ratio, t1, t2 } để ghi CIRCLE / ARC / ELLIPSE đúng mặt phẳng */
  function eTo3(e) {
    const A0 = eAxes(e), [z, za, zb] = e.tz, C = { x: e.c.x, y: e.c.y, z }, U = { x: A0.u.x * A0.a, y: A0.u.y * A0.a, z: za }, V = { x: A0.v.x * A0.b, y: A0.v.y * A0.b, z: zb }; const dt = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z, cr = { x: U.y * V.z - U.z * V.y, y: U.z * V.x - U.x * V.z, z: U.x * V.y - U.y * V.x };
    const O = ocs(cr), full = eFull(e), t1 = full ? 0 : e.t1, t2 = full ? TAU : t1 + eSweep(e), uu = dt(U, U), vv = dt(V, V), uv = dt(U, V);
    if (Math.abs(uu - vv) <= 1e-6 * uu && Math.abs(uv) <= 1e-6 * uu) { const f = Math.atan2(dt(U, O.ay), dt(U, O.ax)); return { C, n: O.n, O, r: Math.sqrt((uu + vv) / 2), full, a1: f + t1, a2: f + t2 }; }
    let t0 = 0.5 * Math.atan2(2 * uv, uu - vv); const c = Math.cos(t0), s = Math.sin(t0), P = { x: U.x * c + V.x * s, y: U.y * c + V.y * s, z: U.z * c + V.z * s }, Q = { x: V.x * c - U.x * s, y: V.y * c - U.y * s, z: V.z * c - U.z * s };
    return { C, n: O.n, O, maj: P, ratio: Math.min(1, Math.sqrt(dt(Q, Q) / dt(P, P))), full, t1: full ? 0 : t1 - t0, t2: full ? TAU : t2 - t0 };
  }
  /** Phần của elip nghiêng nằm giữa hai cao độ lo…hi: các khoảng [t1, t2]; toàn bộ: null */
  function eCutZ(e, lo, hi) {
    const [z, a, b] = e.tz, R = Math.hypot(a, b), f = Math.atan2(b, a), t0 = eFull(e) ? f : e.t1, sw = eFull(e) ? TAU : eSweep(e), T = [0, sw], zt = (t) => z + a * Math.cos(t) + b * Math.sin(t); if (!(R > 0)) return null;
    for (const h of [lo, hi]) { const q = (h - z) / R; if (!(Math.abs(q) < 1)) continue; for (const k of [1, -1]) { let t = (f + k * Math.acos(q) - t0) % TAU; if (t < 0) t += TAU; if (t < sw) T.push(t); } }
    T.sort((p, q) => p - q); const out = []; for (let i = 0; i + 1 < T.length; i++) { if (T[i + 1] - T[i] < 1e-12) continue; const zz = zt(t0 + (T[i] + T[i + 1]) / 2); if (zz < lo || zz > hi) continue; const L = out[out.length - 1]; if (L && L[1] === T[i]) L[1] = T[i + 1]; else out.push([T[i], T[i + 1]]); }
    if (out.length === 1 && out[0][1] - out[0][0] >= sw - 1e-12) return null; if (eFull(e) && out.length > 1 && out[0][0] === 0 && out[out.length - 1][1] === sw) { const L = out.pop(); out[0] = [L[0] - TAU, out[0][1]]; } return out.map(([p, q]) => [G.normAng(t0 + p), G.normAng(t0 + q)]);
  }
  /** Diện tích elip đủ / chu vi (tích phân số) */
  const eLen = (e) => { const pts = ePts(e, Math.max(64, Math.ceil(2048 * eSweep(e) / TAU))); let s = 0; const T = e.tz, z = (i) => { const t = (eFull(e) ? 0 : e.t1) + (eSweep(e) * i) / (pts.length - 1); return T[1] * Math.cos(t) + T[2] * Math.sin(t); }; for (let i = 1; i < pts.length; i++) s += T ? Math.hypot(G.dist(pts[i - 1], pts[i]), z(i) - z(i - 1)) : G.dist(pts[i - 1], pts[i]); return s; }; // nghiêng: độ dài thật trong không gian
  const eBBox = (e) => {
    const A = eAxes(e); const b = G.bboxEmpty();
    // cực trị theo x, y: tan t = (v·ex b)/(u·ex a) ...
    const cand = [Math.atan2(A.b * A.v.x, A.a * A.u.x), Math.atan2(A.b * A.v.y, A.a * A.u.y)];
    const ts = []; for (const t of cand) ts.push(G.normAng(t), G.normAng(t + Math.PI));
    if (eFull(e)) ts.forEach((t) => G.bboxAdd(b, ePt(e, t)));
    else { G.bboxAdd(b, ePt(e, e.t1)); G.bboxAdd(b, ePt(e, e.t2)); ts.forEach((t) => { if (eRel(e, t) <= eSweep(e)) G.bboxAdd(b, ePt(e, t)); }); }
    return b;
  };

  /* ================= SPLINE (NURBS) ================= */
  const sDom = (s) => [s.knots[s.deg], s.knots[s.ctrl.length]];
  const span = (s, u) => { const n = s.ctrl.length, p = s.deg, k = s.knots; if (u >= k[n]) { let i = n - 1; while (i > p && k[i] >= k[n]) i--; return i; } let i = p; while (i < n - 1 && u >= k[i + 1]) i++; return i; };
  /** Điểm trên spline tại tham số u (de Boor, có trọng số) */
  const SX = [0, 0, 0, 0], SY = [0, 0, 0, 0], SZ = [0, 0, 0, 0]; // chỗ tính tạm, dùng lại (không tạo mảng cho từng điểm)
  function sPt(s, u) {
    const p = s.deg, k = s.knots, w = s.w; const i = span(s, u);
    const X = SX, Y = SY, Z = SZ; for (let j = 0; j <= p; j++) { const q = s.ctrl[i - p + j]; const wj = w ? w[i - p + j] : 1; X[j] = q.x * wj; Y[j] = q.y * wj; Z[j] = wj; }
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
      const i0 = i - p + j; const den = k[i0 + p - r + 1] - k[i0]; const a = den === 0 ? 0 : (u - k[i0]) / den, c = 1 - a;
      X[j] = c * X[j - 1] + a * X[j]; Y[j] = c * Y[j - 1] + a * Y[j]; Z[j] = c * Z[j - 1] + a * Z[j];
    }
    return { x: X[p] / Z[p], y: Y[p] / Z[p] };
  }
  /** Điểm rời: 64 điểm / nhịp nút (sai số dây cung rất nhỏ) — lưu đệm theo hình dạng */
  const tessCache = new WeakMap();
  function sSamples(s) {
    const key = s.ctrl.length + '|' + s.knots.join(',') + '|' + s.ctrl.map((q) => q.x + ',' + q.y).join(';') + '|' + (s.w ? s.w.join(',') : '');
    const c = tessCache.get(s); if (c && c.key === key) return c.v;
    const [u0, u1] = sDom(s); const us = [];
    const kn = [...new Set(s.knots.filter((x) => x >= u0 && x <= u1))].sort((a, b) => a - b);
    const per = s.deg <= 1 ? 1 : 64;
    for (let i = 0; i + 1 < kn.length; i++) for (let j = 0; j < per; j++) us.push(kn[i] + (kn[i + 1] - kn[i]) * j / per);
    us.push(u1);
    const v = { us, pts: us.map((u) => sPt(s, u)) };
    tessCache.set(s, { key, v }); return v;
  }
  /** Tham số gần điểm p nhất */
  function sParam(s, p) {
    const { us, pts } = sSamples(s); let bi = 0, bd = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) { const r = G.closestOnSeg(p, pts[i], pts[i + 1]); const dd = G.dist(p, r.pt); if (dd < bd) { bd = dd; bi = i + Math.max(0, Math.min(1, r.t)); } }
    const i = Math.min(Math.floor(bi), us.length - 2); let u = us[i] + (us[i + 1] - us[i]) * (bi - i);
    // tinh chỉnh bằng tìm kiếm vàng trong khoảng lân cận
    let lo = us[Math.max(0, i - 1)], hi = us[Math.min(us.length - 1, i + 2)]; const f = (x) => G.dist(sPt(s, x), p);
    for (let k = 0; k < 40 && hi - lo > 1e-13; k++) { const m1 = lo + (hi - lo) * 0.382, m2 = lo + (hi - lo) * 0.618; if (f(m1) < f(m2)) hi = m2; else lo = m1; }
    u = (lo + hi) / 2; return u;
  }

  /* ---- Giải hệ tuyến tính (khử Gauss, chọn trụ) ---- */
  function solve(A, B) { // A: n×n, B: n×m → X
    const n = A.length; const a = A.map((r) => r.slice()), b = B.map((r) => r.slice());
    for (let c = 0; c < n; c++) {
      let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
      if (Math.abs(a[piv][c]) < 1e-14) return null;
      [a[c], a[piv]] = [a[piv], a[c]]; [b[c], b[piv]] = [b[piv], b[c]];
      for (let r = 0; r < n; r++) { if (r === c) continue; const f = a[r][c] / a[c][c]; if (!f) continue; for (let k = c; k < n; k++) a[r][k] -= f * a[c][k]; for (let k = 0; k < b[r].length; k++) b[r][k] -= f * b[c][k]; }
    }
    return b.map((r, i) => r.map((v) => v / a[i][i]));
  }
  /** Hàm cơ sở B-spline N_{i,p}(u) cho mọi i (Cox–de Boor) */
  function basisAll(k, p, n, u) {
    const N = new Array(n).fill(0); const last = k[n];
    for (let i = 0; i < n; i++) N[i] = (u >= k[i] && u < k[i + 1]) || (u === last && k[i] < last && k[i + 1] === last) ? 1 : 0;
    const Nk = new Array(n + p).fill(0); for (let i = 0; i < n + p; i++) Nk[i] = (u >= k[i] && u < k[i + 1]) || (u === last && k[i] < last && k[i + 1] === last) ? 1 : 0;
    let cur = Nk;
    for (let q = 1; q <= p; q++) {
      const nx = new Array(n + p - q).fill(0);
      for (let i = 0; i < n + p - q; i++) {
        const d1 = k[i + q] - k[i], d2 = k[i + q + 1] - k[i + 1];
        nx[i] = (d1 ? (u - k[i]) / d1 * cur[i] : 0) + (d2 ? (k[i + q + 1] - u) / d2 * cur[i + 1] : 0);
      }
      cur = nx;
    }
    for (let i = 0; i < n; i++) N[i] = cur[i] || 0; return N;
  }
  /** Spline bậc ≤ 3 đi qua các điểm (nội suy toàn cục, tham số theo dây cung). closed → spline tuần hoàn kín */
  function fitSpline(fit, closed) {
    const P = fit.map((q) => ({ x: q.x, y: q.y })).filter((q, i, a) => i === 0 || !G.eq(q, a[i - 1], 1e-12));
    if (closed && P.length > 2 && G.eq(P[0], P[P.length - 1], 1e-12)) P.pop();
    if (P.length < 2) return null;
    if (closed && P.length >= 3) {
      const n = P.length; const A = []; for (let i = 0; i < n; i++) { const r = new Array(n).fill(0); r[(i - 1 + n) % n] += 1 / 6; r[i] += 4 / 6; r[(i + 1) % n] += 1 / 6; A.push(r); }
      const X = solve(A, P.map((q) => [q.x, q.y])); if (!X) return null;
      const Q = X.map(([x, y]) => ({ x, y })); const ctrl = [Q[n - 1], ...Q, Q[0], Q[1]];
      const knots = []; for (let i = 0; i < ctrl.length + 4; i++) knots.push(i);
      return { deg: 3, knots, ctrl, closed: true, periodic: true, fit: P };
    }
    const n = P.length; const p = Math.min(3, n - 1);
    const dl = [0]; for (let i = 1; i < n; i++) dl.push(dl[i - 1] + Math.sqrt(G.dist(P[i], P[i - 1]))); // tham số "căn dây cung" (centripetal) — ít vòng xoắn
    const L = dl[n - 1] || 1; const ub = dl.map((x) => x / L);
    const knots = []; for (let i = 0; i <= p; i++) knots.push(0);
    for (let j = 1; j < n - p; j++) { let s = 0; for (let i = j; i < j + p; i++) s += ub[i]; knots.push(s / p); }
    for (let i = 0; i <= p; i++) knots.push(1);
    const A = ub.map((u) => basisAll(knots, p, n, u));
    const X = solve(A, P.map((q) => [q.x, q.y])); if (!X) return null;
    return { deg: p, knots, ctrl: X.map(([x, y]) => ({ x, y })), fit: P };
  }
  /** Spline bậc 3 đi qua các điểm theo cách AutoCAD dựng spline "Fit": nút theo dây cung (mode 1 căn dây cung, 2 đều),
   *  mỗi đầu có tiếp tuyến cho trước thì khớp tiếp tuyến, không thì điều kiện tự nhiên (đạo hàm bậc hai bằng 0). */
  function fitTangents(fit, t0, t1, mode = 0, raw = false) { // raw: t0, t1 là đạo hàm thật, không quy về độ dài đơn vị
    const Q = fit.map((q) => ({ x: q.x, y: q.y })).filter((q, i, a) => i === 0 || !G.eq(q, a[i - 1], 1e-12));
    const n = Q.length - 1; if (n < 1 || n > 600) return null;
    const u = [0]; for (let i = 1; i <= n; i++) { const d = G.dist(Q[i], Q[i - 1]); u.push(u[i - 1] + (mode === 2 ? 1 : mode === 1 ? Math.sqrt(d) : d)); }
    if (!(u[n] > 0)) return null;
    const unit = (t) => { const l = t ? Math.hypot(t.x, t.y) : 0; return raw && t ? t : l > 1e-12 ? { x: t.x / l, y: t.y / l } : null; }; // AutoCAD: đạo hàm ở đầu mút dài đúng 1, bất kể cách chia tham số
    const D0 = unit(t0), D1 = unit(t1);
    const knots = [0, 0, 0, 0]; for (let i = 1; i < n; i++) knots.push(u[i]); knots.push(u[n], u[n], u[n], u[n]);
    const m = n + 3, U = m - 2; // ẩn P1 … P(m−2); P0 = Q0, P(m−1) = Qn
    const A = [], B = []; const row = () => new Array(U).fill(0);
    for (let k = 1; k < n; k++) {
      const N = basisAll(knots, 3, m, u[k]); const r = row(); for (let j = 1; j <= U; j++) r[j - 1] = N[j];
      A.push(r); B.push([Q[k].x - N[0] * Q[0].x - N[m - 1] * Q[n].x, Q[k].y - N[0] * Q[0].y - N[m - 1] * Q[n].y]);
    }
    const a1 = knots[4] - knots[1], a2 = knots[5] - knots[2], e1 = knots[m + 2] - knots[m - 1], e2 = knots[m + 1] - knots[m - 2];
    { const r = row(); if (D0) { r[0] = 1; A.push(r); B.push([Q[0].x + a1 / 3 * D0.x, Q[0].y + a1 / 3 * D0.y]); } else { r[0] = -1 / a2 - 1 / a1; r[1] = (r[1] || 0) + 1 / a2; A.push(r); B.push([-Q[0].x / a1, -Q[0].y / a1]); } }
    { const r = row(); if (D1) { r[U - 1] = 1; A.push(r); B.push([Q[n].x - e1 / 3 * D1.x, Q[n].y - e1 / 3 * D1.y]); } else { r[U - 1] += -1 / e1 - 1 / e2; if (U >= 2) r[U - 2] += 1 / e2; A.push(r); B.push([-Q[n].x / e1, -Q[n].y / e1]); } }
    const X = solve(A, B); if (!X || X.some(([x, y]) => !isFinite(x) || !isFinite(y))) return null;
    return { deg: 3, knots, ctrl: [Q[0], ...X.map(([x, y]) => ({ x, y })), Q[n]], fit: Q };
  }
  /** Spline theo đỉnh điều khiển (CV): kẹp hai đầu, nút đều */
  function cvSpline(pts, deg = 3, closed = false) {
    const Q = pts.map((q) => ({ x: q.x, y: q.y })); if (Q.length < 2) return null;
    if (closed && Q.length >= 3) {
      const p = Math.min(deg, Q.length - 1); const ctrl = [...Q, ...Q.slice(0, p)]; const knots = []; for (let i = 0; i < ctrl.length + p + 1; i++) knots.push(i);
      return { deg: p, knots, ctrl, closed: true, periodic: true };
    }
    const n = Q.length, p = Math.min(deg, n - 1); const knots = [];
    for (let i = 0; i <= p; i++) knots.push(0); for (let j = 1; j < n - p; j++) knots.push(j / (n - p)); for (let i = 0; i <= p; i++) knots.push(1);
    return { deg: p, knots, ctrl: Q };
  }
  /** Chèn nút u (Boehm), trả về spline mới */
  function insertKnot(s, u) {
    const p = s.deg, k = s.knots, n = s.ctrl.length; const i = span(s, u);
    const H = s.ctrl.map((q, j) => { const w = s.w ? s.w[j] : 1; return [q.x * w, q.y * w, w]; });
    const NH = [];
    for (let j = 0; j <= n; j++) {
      if (j <= i - p) NH.push(H[j]);
      else if (j > i) NH.push(H[j - 1]);
      else { const den = k[j + p] - k[j]; const a = den ? (u - k[j]) / den : 0; NH.push([0, 1, 2].map((c) => (1 - a) * H[j - 1][c] + a * H[j][c])); }
    }
    const nk = k.slice(0, i + 1).concat([u], k.slice(i + 1));
    const out = Object.assign({}, s, { knots: nk, ctrl: NH.map((h) => ({ x: h[0] / h[2], y: h[1] / h[2] })) });
    if (s.w) out.w = NH.map((h) => h[2]); else delete out.w;
    return out;
  }
  /** Đoạn con [u0, u1] (u0 < u1, trong miền), kẹp hai đầu: chèn nút tới bội p tại u0, u1 rồi lấy phần giữa */
  function subSpline(s, u0, u1) {
    let t = s; const p = s.deg; const same = (x, u) => Math.abs(x - u) < 1e-12;
    for (const u of [u0, u1]) { let m = t.knots.filter((x) => same(x, u)).length; while (m < p) { t = insertKnot(t, u); m++; } }
    const k = t.knots; let last0 = -1; for (let i = 0; i < k.length; i++) if (same(k[i], u0)) last0 = i;
    const a = last0 - p + 1, c = k.findIndex((x) => same(x, u1));
    const ctrl = t.ctrl.slice(a - 1, c), knots = [u0, ...k.slice(a, c + p), u1];
    const out = { deg: p, knots, ctrl }; if (t.w) out.w = t.w.slice(a - 1, c);
    return out;
  }
  /** Đoạn con theo cách an toàn: kiểm tra số nút, nếu lệch thì nội suy lại qua điểm mẫu */
  function subCurve(s, u0, u1) {
    let r = null;
    try { r = subSpline(s, u0, u1); } catch (err) { r = null; }
    const ok = r && r.ctrl.length >= r.deg + 1 && r.knots.length === r.ctrl.length + r.deg + 1 && G.eq(sPt(r, u0), sPt(s, u0), 1e-6) && G.eq(sPt(r, u1), sPt(s, u1), 1e-6) && G.eq(sPt(r, (u0 + u1) / 2), sPt(s, (u0 + u1) / 2), 1e-6);
    if (ok) return r;
    const pts = []; for (let i = 0; i <= 24; i++) pts.push(sPt(s, u0 + (u1 - u0) * i / 24));
    return fitSpline(pts, false);
  }
  /** Nối hai spline kẹp cùng bậc (A cuối = B đầu) */
  function joinSplines(A, B) {
    const p = A.deg; if (B.deg !== p) return null;
    const La = A.knots[A.knots.length - 1], b0 = B.knots[0]; const sh = La - b0;
    const wa = A.w || A.ctrl.map(() => 1), wb0 = B.w || B.ctrl.map(() => 1); const f = wa[wa.length - 1] / wb0[0]; const wb = wb0.map((x) => x * f);
    const knots = A.knots.slice(0, A.knots.length - 1).concat(B.knots.slice(p + 1).map((x) => x + sh));
    const ctrl = A.ctrl.concat(B.ctrl.slice(1)); const w = wa.concat(wb.slice(1));
    const out = { deg: p, knots, ctrl }; if (A.w || B.w) out.w = w; return out;
  }
  const sLen = (s) => { const { pts } = sSamples(s); let L = 0; for (let i = 1; i < pts.length; i++) L += G.dist(pts[i - 1], pts[i]); return L; };
  const sClosedGeom = (s) => { const [u0, u1] = sDom(s); return !!s.closed || G.eq(sPt(s, u0), sPt(s, u1), 1e-9); };
  /** Spline "Fit" dựng như AutoCAD: qua các điểm, tiếp tuyến đầu/cuối tuỳ chọn (o.t0, o.t1), o.kp cách chia tham số (0 dây cung, 1 căn dây cung, 2 đều), o.closed.
   *  Kín mà không cho tiếp tuyến: lấy hướng của đường cong tuần hoàn (đạo hàm bậc hai liền tại chỗ khép), như AutoCAD. */
  function fitAcad(fit, o = {}) {
    const kp = o.kp | 0; let Q = fit.map((q) => ({ x: q.x, y: q.y })).filter((q, i, a) => i === 0 || !G.eq(q, a[i - 1], 1e-12)), t0 = o.t0 || null, t1 = o.t1 || null; const closed = !!o.closed && Q.length >= 3;
    if (closed) {
      if (!G.eq(Q[0], Q[Q.length - 1], 1e-12)) Q = [...Q, { x: Q[0].x, y: Q[0].y }];
      if (t0 || t1) { t0 = t0 || t1; t1 = t0; } else t0 = t1 = perTan(Q, kp);
    }
    const r = fitTangents(Q, t0, t1, kp, closed && !(o.t0 || o.t1)); if (!r) return null;
    if (closed) { r.fit = Q.slice(0, -1); r.closed = true; }
    r.kp = kp; if (o.t0) r.t0 = G.norm(o.t0); if (o.t1) r.t1 = G.norm(o.t1); return r;
  }
  /** Tiếp tuyến tại điểm khép của đường cong bậc 3 tuần hoàn qua Q (điểm cuối trùng điểm đầu) */
  function perTan(Q, kp) {
    const n = Q.length - 1, h = []; for (let i = 0; i < n; i++) { const d = G.dist(Q[i], Q[i + 1]); h.push(kp === 2 ? 1 : kp === 1 ? Math.sqrt(d) : d); }
    const A = [], B = []; for (let i = 0; i < n; i++) { const a = h[(i - 1 + n) % n], b = h[i], P = Q[(i - 1 + n) % n], N = Q[i + 1], r = new Array(n).fill(0); r[(i - 1 + n) % n] += b; r[i] += 2 * (a + b); r[(i + 1) % n] += a; A.push(r); B.push(['x', 'y'].map((c) => 3 * ((Q[i][c] - P[c]) * b / a + (N[c] - Q[i][c]) * a / b))); }
    const X = solve(A, B); return X ? { x: X[0][0], y: X[0][1] } : null;
  }
  const dropFit = (s) => { for (const k of ['fit', 't0', 't1', 'kp']) delete s[k]; return s; };
  /** Đảo chiều spline: hình không đổi */
  function reverseSpline(s) {
    const a = s.knots[0], b = s.knots[s.knots.length - 1]; s.knots = s.knots.map((x) => a + b - x).reverse(); s.ctrl = s.ctrl.slice().reverse(); if (s.w) s.w = s.w.slice().reverse();
    if (s.fit) s.fit = s.closed ? [s.fit[0], ...s.fit.slice(1).reverse()] : s.fit.slice().reverse();
    const t0 = s.t0, t1 = s.t1; delete s.t0; delete s.t1; if (t1) s.t0 = { x: -t1.x, y: -t1.y }; if (t0) s.t1 = { x: -t0.x, y: -t0.y }; return s;
  }
  /** Đường đạo hàm (spline không trọng số) */
  const hodo = (s) => { const p = s.deg, k = s.knots; return { deg: p - 1, knots: k.slice(1, -1), ctrl: s.ctrl.slice(1).map((q, i) => { const h = k[i + p + 1] - k[i + 1], f = h > 0 ? p / h : 0; return { x: (q.x - s.ctrl[i].x) * f, y: (q.y - s.ctrl[i].y) * f }; }) }; };
  /** Đạo hàm bậc nhất theo tham số */
  function sD(s, u) { if (!s.w && s.deg >= 2) { const v = sPt(hodo(s), u); if (isFinite(v.x) && isFinite(v.y)) return v; } const [a, b] = sDom(s), h = (b - a) * 1e-6, x = Math.min(b, Math.max(a, u)), l = Math.max(a, x - h), r = Math.min(b, x + h), p = sPt(s, l), q = sPt(s, r);
    if (x - a < h || b - x < h) { const c = x - a < h ? [a, 1] : [b, -1], m = sPt(s, c[0] + c[1] * h), n = sPt(s, c[0] + 2 * c[1] * h), o = sPt(s, c[0]); return { x: c[1] * (4 * m.x - 3 * o.x - n.x) / (2 * h), y: c[1] * (4 * m.y - 3 * o.y - n.y) / (2 * h) }; }
    return { x: (q.x - p.x) / (r - l), y: (q.y - p.y) / (r - l) }; }
  /** Kéo dài spline hở thêm một đoạn thẳng theo tiếp tuyến tới điểm T (end: ở đầu cuối), như AutoCAD */
  function extendSpline(s, T, end) {
    let c = E.clone(s); if (c.periodic) return null; if (!end) reverseSpline(c); dropFit(c);
    const u = c.knots[c.knots.length - 1], P = c.ctrl[c.ctrl.length - 1], v = G.len(sD(c, u)), L = G.dist(P, T), d = v > 1e-12 ? L / v : L, p = c.deg; if (!(L > 1e-12)) return null;
    const k = []; for (let i = 0; i <= p; i++) k.push(u); for (let i = 0; i <= p; i++) k.push(u + d);
    const X = []; for (let i = 0; i <= p; i++) X.push(G.lerp ? G.lerp(P, T, i / p) : { x: P.x + (T.x - P.x) * i / p, y: P.y + (T.y - P.y) * i / p });
    const J = joinSplines(c, { deg: p, knots: k, ctrl: X }); if (!J) return null; c = Object.assign(c, J); if (!J.w) delete c.w; if (!end) reverseSpline(c); return c;
  }
  /** Đặt lại hình dạng từ điểm đi qua (giữ thuộc tính khác) */
  function refit(s) {
    if (s.kp != null) { const r = fitAcad(s.fit, s); if (!r) return s; s.deg = r.deg; s.knots = r.knots; s.ctrl = r.ctrl; delete s.w; delete s.periodic; s.fit = r.fit; return s; }
    const r = fitSpline(s.fit, !!s.closed); if (!r) return s; s.deg = r.deg; s.knots = r.knots; s.ctrl = r.ctrl; delete s.w; s.periodic = !!r.periodic; s.fit = r.fit; return s; }

  /* ================= Gắn vào hệ thống đối tượng ================= */
  /** Elip gần tròn, spline nằm trên một đường tròn (AutoCAD hay xuất ra khi làm phẳng mô hình 3D) → { c, r, a1, a2 } (tròn kín: không có a1); không phải thì null */
  const asC = new WeakMap();
  function asCircle(e) {
    if (e.type === 'ellipse') {
      if (Math.abs(1 - e.ratio) > 1e-4) return null; const r = G.len(e.maj), a = Math.atan2(e.maj.y, e.maj.x);
      return eFull(e) ? { c: G.copy(e.c), r } : { c: G.copy(e.c), r, a1: G.normAng(a + (e.t1 || 0)), a2: G.normAng(a + e.t2) };
    }
    if (e.type !== 'spline') return null; const s = asC.get(e); if (s && s.k === e.ctrl) return s.v;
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
    asC.set(e, { k: e.ctrl, v }); return v;
  }
  const curvePts = (e) => (e.type === 'ellipse' ? ePts(e) : sSamples(e).pts);
  const isCurve = (e) => e && (e.type === 'ellipse' || e.type === 'spline');
  const base = Object.assign({}, E);
  E.prims = (e, doc) => {
    if (!isCurve(e)) return base.prims(e, doc);
    const p = curvePts(e); const out = []; for (let i = 0; i + 1 < p.length; i++) if (!G.eq(p[i], p[i + 1], 1e-12)) out.push({ k: 'L', a: p[i], b: p[i + 1] }); return out;
  };
  E.tess = (e, doc) => (isCurve(e) ? [curvePts(e)] : base.tess(e, doc));
  E.bbox = (e, doc) => {
    if (e.type === 'ellipse') return eBBox(e);
    if (e.type === 'spline') { const b = G.bboxEmpty(); for (const q of sSamples(e).pts) G.bboxAdd(b, q); return b; }
    return base.bbox(e, doc);
  };
  E.hitDist = (e, p, doc) => {
    if (e.type === 'ellipse') return G.dist(p, eClosest(e, p).pt);
    if (e.type === 'spline') { // dây cung để loại nhanh, gần thì chiếu chính xác lên đường cong
      const pts = sSamples(e).pts; let d = Infinity; for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, G.distToSeg(p, pts[i], pts[i + 1]));
      const sz = Math.max(1e-9, (() => { const b = E.bbox(e); return Math.max(b.maxx - b.minx, b.maxy - b.miny); })());
      return d > sz * 1e-2 ? d : G.dist(p, sPt(e, sParam(e, p)));
    }
    return base.hitDist(e, p, doc);
  };
  E.snapPts = (e, doc) => {
    if (!isCurve(e)) return base.snapPts(e, doc);
    const s = { end: [], mid: [], cen: [], qua: [], node: [], ins: [] };
    if (e.type === 'ellipse') {
      s.cen.push(G.copy(e.c));
      for (let k = 0; k < 4; k++) { const t = k * Math.PI / 2; if (eFull(e) || eRel(e, t) <= eSweep(e) + 1e-12) s.qua.push(ePt(e, t)); }
      if (!eFull(e)) { s.end.push(ePt(e, e.t1), ePt(e, e.t2)); s.mid.push(ePt(e, e.t1 + eSweep(e) / 2)); }
    } else {
      const [u0, u1] = sDom(e);
      if (!sClosedGeom(e)) s.end.push(sPt(e, u0), sPt(e, u1));
      if (e.fit) e.fit.forEach((q) => s.node.push({ x: q.x, y: q.y }));
    }
    return s;
  };
  /** Grip: elip = tâm + 4 đầu trục; spline = điểm đi qua (nếu có) hoặc đỉnh điều khiển */
  const sGripPts = (e) => (e.fit && e.fit.length >= 2 ? e.fit : (e.periodic ? e.ctrl.slice(0, e.ctrl.length - e.deg) : e.ctrl));
  E.grips = (e, doc) => {
    if (e.type === 'ellipse') return [G.copy(e.c), ...[0, 1, 2, 3].map((k) => ePt(e, k * Math.PI / 2))];
    if (e.type === 'spline') return sGripPts(e).map((q) => ({ x: q.x, y: q.y }));
    return base.grips(e, doc);
  };
  E.moveGrip = (e, i, p, doc) => {
    if (e.type === 'ellipse') {
      if (i === 0) { e.c = G.copy(p); return e; }
      if (e.tz) { delete e.tz; delete e.zr; } // sửa trục của hình nghiêng: thành elip phẳng như đang thấy
      const A = eAxes(e); const r = Math.max(1e-9, G.dist(e.c, p));
      if (i === 1 || i === 3) { // trục lớn: giữ trục nhỏ
        const dir = G.norm(G.sub(p, e.c)); const mj = G.mul(dir, i === 1 ? r : -r); const b = A.b;
        e.maj = mj; e.ratio = b / r; if (i === 3) { e.maj = G.mul(mj, -1); }
      } else { e.ratio = r / A.a; }
      if (e.ratio > 1) { // đổi vai trò hai trục
        const A2 = eAxes(e); e.maj = G.mul(A2.v, A2.b); e.ratio = A2.a / A2.b;
        if (!eFull(e)) { e.t1 = G.normAng(e.t1 - Math.PI / 2); e.t2 = G.normAng(e.t2 - Math.PI / 2); }
      }
      return e;
    }
    if (e.type === 'spline') {
      if (e.fit && e.fit.length >= 2) { e.fit[i] = { x: p.x, y: p.y }; return refit(e); }
      e.ctrl[i] = { x: p.x, y: p.y }; if (e.periodic && i < e.deg) e.ctrl[e.ctrl.length - e.deg + i] = { x: p.x, y: p.y };
      return dropFit(e);
    }
    return base.moveGrip(e, i, p, doc);
  };
  E.transform = (e, m) => {
    if (e.type === 'ellipse') return eTransform(e, m);
    if (e.type === 'spline') { e.ctrl = e.ctrl.map((q) => M.apply(m, q)); if (e.fit) e.fit = e.fit.map((q) => M.apply(m, q)); for (const k of ['t0', 't1']) if (e[k]) e[k] = G.norm(M.vec(m, e[k])); return e; }
    return base.transform(e, m);
  };
  E.explode = (e, doc) => {
    if (!isCurve(e)) return base.explode(e, doc);
    const pts = curvePts(e).map((q) => ({ x: q.x, y: q.y, b: 0 })); const closed = e.type === 'ellipse' ? eFull(e) : sClosedGeom(e);
    if (closed && pts.length > 2) pts.pop();
    return [{ type: 'pline', pts, closed, layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...CAD.E.trp(e) }];
  };
  E.length = (e) => (e.type === 'ellipse' ? eLen(e) : e.type === 'spline' ? sLen(e) : base.length(e));
  E.area = (e) => {
    if (e.type === 'ellipse') { if (!eFull(e)) return null; if (e.tz) { const q = eTo3(e); return Math.PI * (q.r ? q.r * q.r : (q.maj.x ** 2 + q.maj.y ** 2 + q.maj.z ** 2) * q.ratio); } return Math.PI * G.len(e.maj) * G.len(e.maj) * e.ratio; }
    if (e.type === 'spline') return sClosedGeom(e) ? Math.abs(G.polyArea(sSamples(e).pts)) : null;
    return base.area(e);
  };
  /** Kéo giãn (STRETCH): elip dời nếu tâm trong khung; spline dời điểm đi qua / đỉnh điều khiển trong khung */
  E.stretchCurve = (e, inR, d) => {
    if (e.type === 'ellipse') { if (inR(e.c)) e.c = G.add(e.c, d); return true; }
    if (e.type === 'spline') {
      if (e.fit && e.fit.length >= 2) { let ch = false; e.fit = e.fit.map((q) => (inR(q) ? (ch = true, G.add(q, d)) : q)); if (ch) refit(e); }
      else { const n = sGripPts(e).length; for (let i = 0; i < n; i++) if (inR(e.ctrl[i])) E.moveGrip(e, i, G.add(e.ctrl[i], d)); }
      return true;
    }
    return false;
  };
  E.TYPE_NAMES.ellipse = 'Elip (Ellipse)'; E.TYPE_NAMES.spline = 'Đường cong trơn (Spline)';

  /** Điểm gần nhất trên đường cong (chính xác) */
  CV.project = (e, p) => (e.type === 'ellipse' ? eClosest(e, p).pt : sPt(e, sParam(e, p)));
  /** Tinh chỉnh giao điểm gần đúng p giữa đường cong e và nguyên thủy Q (chiếu luân phiên) */
  CV.refineInt = (e, Q, p) => {
    const onQ = (q) => (Q.k === 'L' ? G.closestOnSeg(q, Q.a, Q.b, true).pt : G.polar(Q.c, G.ang(Q.c, q), Q.r));
    let x = p;
    for (let k = 0; k < 60; k++) { const a = CV.project(e, x), b = onQ(a); const nx = G.mid(a, b); if (G.dist(a, b) < 1e-12 || G.dist(nx, x) < 1e-13) { x = a; break; } x = nx; }
    const b = E.bbox(e); const sz = Math.max(b.maxx - b.minx, b.maxy - b.miny, 1e-9);
    return G.dist(x, p) < sz * 1e-3 ? x : p; // chỉ nhận khi hội tụ gần giao điểm dây cung
  };

  /* ---------- Cắt xén (OFFSET: crvoffset.js) ---------- */
  /** TRIM: các mảnh còn lại sau khi bỏ đoạn chứa điểm chọn (null = không cắt được) */
  CV.trim = (e, cuts, pick) => {
    const clean = (o) => { delete o.id; return o; };
    if (e.type === 'ellipse') {
      const sw = eSweep(e); const full = eFull(e);
      const ts = [...new Set(cuts.map((p) => eRel(e, eParam(e, p))).filter((t) => full || (t > 1e-9 && t < sw - 1e-9)).map((t) => t.toFixed(12)))].map(Number).sort((a, b) => a - b);
      const tp = eRel(e, eClosest(e, pick).t);
      if (full) {
        if (ts.length < 2) return ts.length === 0 ? [] : null;
        let i = ts.findIndex((t) => t > tp); if (i < 0) i = 0; const nx = ts[i], pv = ts[(i - 1 + ts.length) % ts.length];
        return [clean(Object.assign(E.clone(e), { t1: G.normAng(e.t1 + nx), t2: G.normAng(e.t1 + pv) }))];
      }
      let lo = 0, hi = sw; for (const t of ts) { if (t < tp) lo = t; else { hi = t; break; } }
      const out = [];
      if (lo > 0) out.push(clean(Object.assign(E.clone(e), { t2: G.normAng(e.t1 + lo) })));
      if (hi < sw) out.push(clean(Object.assign(E.clone(e), { t1: G.normAng(e.t1 + hi) })));
      return out;
    }
    if (e.type === 'spline') {
      const [u0, u1] = sDom(e); const closed = sClosedGeom(e); const eps = (u1 - u0) * 1e-9;
      const us = [...new Set(cuts.map((p) => sParam(e, p)).filter((u) => closed || (u > u0 + eps && u < u1 - eps)).map((u) => u.toFixed(12)))].map(Number).sort((a, b) => a - b);
      const up = sParam(e, pick); const props = (o) => clean(Object.assign({ type: 'spline', layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...CAD.E.trp(e) }, e.lts ? { lts: e.lts } : {}, o));
      if (closed) {
        if (us.length < 2) return us.length === 0 ? [] : null;
        let i = us.findIndex((u) => u > up); if (i < 0) i = 0; const a = us[i], b = us[(i - 1 + us.length) % us.length];
        if (a < b) return [props(subCurve(e, a, b))];
        const A = subCurve(e, a, u1), B = subCurve(e, u0, b); const J = A && B && joinSplines(A, B);
        return [props(J || A)];
      }
      let lo = u0, hi = u1; for (const u of us) { if (u < up) lo = u; else { hi = u; break; } }
      const out = [];
      if (lo > u0 + eps) out.push(props(subCurve(e, u0, lo)));
      if (hi < u1 - eps) out.push(props(subCurve(e, hi, u1)));
      return out;
    }
    return null;
  };

  /* ================= ĐA TUYẾN LÀM CONG (PEDIT Fit / Spline) =================
     e.crv = { k: 'fit' | 'spl', t: 5 | 6 (bậc 2 / 3), n: số đoạn mỗi nhịp, pts: khung gốc }: pts của đa tuyến là hình đã dựng từ khung.
     Hình bị sửa bằng lệnh khác thì khung không còn khớp và bị bỏ qua (frameOf trả null). */
  const wrap = (a) => { a = (a + Math.PI) % TAU; if (a <= 0) a += TAU; return a - Math.PI; };
  const PW = () => E.PW;
  /** Hướng tiếp tuyến tại từng đỉnh khung như AutoCAD: đỉnh giữa lấy theo hai cạnh kề, nặng nhẹ theo độ gãy ở hai đỉnh bên (sin góc gãy); đầu mút đối xứng qua dây cung */
  function fitDirs(P, closed) {
    const n = P.length, seg = (i) => { const a = P[(i + n) % n], b = P[(i + 1 + n) % n], x = b.x - a.x, y = b.y - a.y, l = Math.hypot(x, y); return { x: x / (l * l), y: y / (l * l), a: Math.atan2(y, x) }; };
    const sn = (s, t) => { const v = Math.abs(Math.sin(t.a - s.a)); return v < 1e-9 ? 0 : v; }, out = [];
    const mix = (s, t, a, b) => { if (!a && !b) a = b = 1; const x = a * s.x + b * t.x, y = a * s.y + b * t.y; return Math.hypot(x, y) < 1e-12 * (Math.hypot(s.x, s.y)) ? s.a : Math.atan2(y, x); };
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) { out.push(0); continue; }
      const s = seg(i - 1), t = seg(i), p = closed || i > 1 ? seg(i - 2) : null, q = closed || i < n - 2 ? seg(i + 1) : null;
      out.push(mix(s, t, q ? sn(t, q) : 1, p ? sn(p, s) : 1));
    }
    if (!closed) {
      if (n < 3) { const a = seg(0).a; out[0] = out[1] = a; }
      else { const a = seg(0), b = seg(1), y = seg(n - 3), z = seg(n - 2); out[0] = 2 * a.a - mix(a, b, 1, 1); out[n - 1] = 2 * z.a - mix(y, z, 1, 1); }
    }
    P.forEach((p, i) => { if (typeof p.tn === 'number') out[i] = p.tn; }); return out;
  }
  /** Điểm nối của hai cung đi từ A (hướng ta) tới B (hướng tb); null: đi thẳng */
  function biarc(A, B, ta, tb) {
    const L = G.dist(A, B), c = Math.atan2(B.y - A.y, B.x - A.x), a = wrap(ta - c), b = wrap(tb - c), sa = Math.sin(a), sb = Math.sin(b); if (Math.abs(sa) < 1e-9 || Math.abs(sb) < 1e-9) return null;
    let x, y, m;
    if (sa * sb < 0) { const p = Math.abs(a) / 2, q = Math.abs(b) / 2, tp = Math.tan(p), tq = Math.tan(q); x = L * tq / (tp + tq); y = Math.sign(a) * x * tp; m = 0; }
    else { // chữ S: hai bán kính nghịch với sin góc lệch
      const s = Math.sign(a), p = Math.abs(a), q = Math.abs(b), sp = Math.sin(p), sq = Math.sin(q), S = Math.sin(p + q), U = sp + sq; // (L − 2k·sp·sq)² + (k·S)² = (k·U)²
      const qa = 4 * sp * sp * sq * sq + S * S - U * U, qb = -4 * L * sp * sq, qc = L * L; const r = Math.abs(qa) < 1e-14 ? [-qc / qb] : (() => { const D = Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc)); return [(-qb - D) / (2 * qa), (-qb + D) / (2 * qa)]; })();
      const k = Math.min(...r.filter((v) => v > 0)); if (!isFinite(k)) return null; const R1 = k * sq, R2 = k * sp, C1 = { x: R1 * sp, y: -R1 * Math.cos(p) }, C2 = { x: L - R2 * sq, y: R2 * Math.cos(q) };
      x = C1.x + (C2.x - C1.x) * R1 / (R1 + R2); y = C1.y + (C2.y - C1.y) * R1 / (R1 + R2); m = Math.atan2(y - C1.y, x - C1.x) - Math.PI / 2; y *= s; m *= s;
    }
    const cc = Math.cos(c), sc = Math.sin(c); return { p: { x: A.x + x * cc - y * sc, y: A.y + x * sc + y * cc }, t: c + m };
  }
  const dedup = (P, closed) => { const o = P.filter((q, i) => i === 0 || !G.eq(q, P[i - 1], 1e-12)); if (closed && o.length > 1 && G.eq(o[0], o[o.length - 1], 1e-12)) o.pop(); return o; };
  /** PEDIT Fit: mỗi cạnh thành hai cung nối trơn, đi qua mọi đỉnh. ex = 1 ở đỉnh thêm */
  function fitPline(P0, closed) {
    const P = dedup(P0, closed), n = P.length; if (n < 2) return null; const D = fitDirs(P, closed), out = [], cnt = closed ? n : n - 1;
    const blg = (a, b, t, mid) => { const c = Math.atan2(b.y - a.y, b.x - a.x), d = mid ? wrap(t - c) : wrap(c - t); return Math.tan(d / 2); };
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n], [s, w] = PW().of(a), v = { x: a.x, y: a.y, b: 0 }; if (typeof a.tn === 'number') v.tn = a.tn;
      const j = i < cnt ? biarc(a, b, D[i], D[(i + 1) % n]) : null; if (!j) { out.push(PW().set(v, s, w)); continue; }
      v.b = blg(a, j.p, D[i]); const mw = (s + w) / 2; out.push(PW().set(v, s, mw), PW().set({ x: j.p.x, y: j.p.y, b: blg(j.p, b, j.t), ex: 1 }, mw, w));
    }
    return out;
  }
  /** PEDIT Spline: đường B-spline đều theo khung, chia mỗi nhịp thành n đoạn thẳng */
  function splPline(P0, closed, t = 6, n = 8) {
    let P = P0.map((q) => ({ x: q.x, y: q.y })), m = P.length; if (m < 2 || (m < 3 && !closed)) return null; if (closed && m < 3) return null; const deg = t === 5 ? 2 : 3; const pts = [];
    if (closed) { for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const u = j / n, v = 1 - u, q = (k) => P[(i + k) % m], W = deg === 2 ? [v * v / 2, (1 + 2 * u - 2 * u * u) / 2, u * u / 2] : [v * v * v / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6, u * u * u / 6]; pts.push({ x: W.reduce((s, w, k) => s + w * q(k).x, 0), y: W.reduce((s, w, k) => s + w * q(k).y, 0) }); } }
    else { if (m === 3 && deg === 3) P = [P[0], P[1], P[1], P[2]]; const s = cvSpline(P, deg, false), c = P.length - deg; for (let i = 0; i <= c * n; i++) pts.push(i === 0 ? P[0] : i === c * n ? P[P.length - 1] : sPt(s, i / (c * n))); }
    const w0 = PW().of(P0[0])[0], w1 = PW().of(P0[closed ? m - 1 : m - 2])[1], K = pts.length; let T = 0; for (let i = 1; i < K; i++) T += G.dist(pts[i - 1], pts[i]); let l = 0;
    return pts.map((q, i) => { const o = { x: q.x, y: q.y, b: 0 }; if (!w0 && !w1) return o; const a = w0 + (w1 - w0) * l / T; if (i + 1 < K) l += G.dist(q, pts[i + 1]); return PW().set(o, a, i + 1 < K ? w0 + (w1 - w0) * l / T : w1); });
  }
  const crvPts = (c, closed) => (c.k === 'fit' ? fitPline(c.pts, closed) : splPline(c.pts, closed, c.t, c.n || 8));
  /** Khung gốc của đa tuyến làm cong nếu hình vẫn đúng như dựng từ khung; không thì null */
  function frameOf(e) {
    const c = e && e.type === 'pline' && e.crv; if (!c || !Array.isArray(c.pts) || c.pts.length < 2) return null; const q = crvPts(c, e.closed); if (!q || q.length !== e.pts.length) return null;
    const b = E.bbox(e), tol = 1e-6 * Math.max(b.maxx - b.minx, b.maxy - b.miny, 1e-9); return q.every((p, i) => Math.abs(p.x - e.pts[i].x) < tol && Math.abs(p.y - e.pts[i].y) < tol && Math.abs((p.b || 0) - (e.pts[i].b || 0)) < 1e-5) ? c : null;
  }
  /** Làm cong đa tuyến theo khung pts; k null: trả về khung (Decurve) */
  function setCurve(e, k, pts, o = {}) {
    const P = pts.map((p) => { const v = PW().set({ x: p.x, y: p.y, b: k ? 0 : p.b || 0 }, ...PW().of(p)); if (typeof p.tn === 'number') v.tn = p.tn; return v; });
    if (!k) { delete e.crv; e.pts = P.map((p) => Object.assign(p, { b: 0 })); return true; }
    const c = { k, pts: P }; if (k === 'spl') { c.t = o.t || 6; c.n = o.n || 8; } const q = crvPts(c, e.closed); if (!q) return false; e.pts = q; e.crv = c; return true;
  }
  /** Thứ tự đỉnh của POLYLINE kiểu cũ trong DXF/DWG: [[đỉnh, cờ 70]…] — Fit: 1 đỉnh thêm, 2 có tiếp tuyến; Spline: 16 đỉnh khung, 8 điểm của đường cong */
  function heavyVerts(e, c) {
    if (c.k === 'fit') return e.pts.map((p) => [p, (p.ex ? 1 : 0) | (typeof p.tn === 'number' ? 2 : 0)]);
    const F = c.pts.map((p) => [Object.assign({}, p, { b: 0 }), 16]); return [F[0], ...e.pts.map((p) => [p, 8]), ...F.slice(1)];
  }
  /** Sửa khung (hoặc chính các đỉnh khi không làm cong) rồi dựng lại */
  function editFrame(e, f) { const c = frameOf(e); if (!c) { delete e.crv; f(e); return; } const t = { type: 'pline', pts: c.pts.map((p) => ({ ...p })), closed: e.closed }; f(t); e.closed = t.closed; if (!setCurve(e, c.k, t.pts, c)) { delete e.crv; e.pts = t.pts; } }
  { const b2 = { grips: E.grips, moveGrip: E.moveGrip, transform: E.transform };
    E.grips = (e, doc) => { const c = e.crv && frameOf(e); return c ? c.pts.map((p) => ({ x: p.x, y: p.y })) : b2.grips(e, doc); };
    E.moveGrip = (e, i, p, doc) => { if (e.crv && frameOf(e)) { editFrame(e, (t) => { t.pts[i].x = p.x; t.pts[i].y = p.y; }); return e; } return b2.moveGrip(e, i, p, doc); };
    E.transform = (e, m) => {
      if (e.type !== 'pline' || !(e.crv || e.pts.some((p) => p.tn != null || p.ex))) return b2.transform(e, m);
      const T = (P, Q) => P.forEach((p, i) => { if (p.ex) Q[i].ex = 1; if (typeof p.tn === 'number') { const v = M.vec(m, { x: Math.cos(p.tn), y: Math.sin(p.tn) }); Q[i].tn = Math.atan2(v.y, v.x); } });
      const P = e.pts, F = e.crv && e.crv.pts; b2.transform(e, m); T(P, e.pts); if (F) { const f = b2.transform({ type: 'pline', pts: F, closed: e.closed }, m).pts; T(F, f); e.crv = Object.assign({}, e.crv, { pts: f }); } return e;
    }; }
  /* ================= FILLET giữa hai đường bất kỳ =================
     Mỗi đường: tham số t chạy trên cả phần kéo dài (đường thẳng, cả vòng tròn/elip, spline nối thêm đoạn thẳng theo tiếp tuyến). Tâm cung bo là giao
     của hai đường song song cách R; phần giữ lại là phía có điểm chọn và cung bo phải nối trơn với cả hai phần giữ lại. */
  function fItem(e, far, p1, p2) {
    if (e.type === 'line' || p1) { const a = p1 || e.p1, b = p2 || e.p2, L = G.dist(a, b), d = G.mul(G.sub(b, a), 1 / L); return { k: 'L', lo: 0, hi: L, s0: -far, s1: L + far, pt: (t) => G.add(a, G.mul(d, t)), d: () => d, near: (p) => Math.max(0, Math.min(L, G.dot(G.sub(p, a), d))), us: [-far, L + far] }; }
    const ring = (n) => { const a = []; for (let i = 0; i <= n; i++) a.push(TAU * i / n); return a; };
    if (e.type === 'circle' || e.type === 'arc') { const o = e.type === 'arc' ? e.a1 : 0, sw = e.type === 'arc' ? G.sweep(e.a1, e.a2) : TAU; return { k: 'A', full: e.type === 'circle', per: TAU, lo: 0, hi: sw, pt: (t) => G.polar(e.c, o + t, e.r), d: (t) => ({ x: -Math.sin(o + t) * e.r, y: Math.cos(o + t) * e.r }), near: (p) => nearP(G.normAng(G.ang(e.c, p) - o), sw), us: ring(256) }; }
    if (e.type === 'ellipse') { const A = eAxes(e), full = eFull(e), o = full ? 0 : e.t1, sw = full ? TAU : eSweep(e); return { k: 'E', full, per: TAU, lo: 0, hi: sw, pt: (t) => ePt(e, o + t), d: (t) => { const c = Math.cos(o + t), s = Math.sin(o + t); return { x: -A.u.x * A.a * s + A.v.x * A.b * c, y: -A.u.y * A.a * s + A.v.y * A.b * c }; }, near: (p) => nearP(G.normAng(eClosest(e, p).t - o), sw), us: ring(360) }; }
    const [u0, u1] = sDom(e), closed = sClosedGeom(e), P0 = sPt(e, u0), P1 = sPt(e, u1), D0 = sD(e, u0), D1 = sD(e, u1), H = !e.w && e.deg >= 2 ? hodo(e) : null; const kn = [...new Set(e.knots.filter((x) => x >= u0 && x <= u1))], m = Math.max(4, Math.min(48, Math.ceil(3000 / kn.length))), us = [];
    if (!closed) us.push(u0 - far / Math.max(1e-12, G.len(D0))); for (let i = 0; i + 1 < kn.length; i++) for (let j = 0; j < m; j++) us.push(kn[i] + (kn[i + 1] - kn[i]) * j / m); us.push(u1); if (!closed) us.push(u1 + far / Math.max(1e-12, G.len(D1)));
    return { k: 'S', full: closed, lo: u0, hi: u1, pt: (t) => (t < u0 ? G.add(P0, G.mul(D0, t - u0)) : t > u1 ? G.add(P1, G.mul(D1, t - u1)) : sPt(e, t)), d: (t) => (t <= u0 ? D0 : t >= u1 ? D1 : H ? sPt(H, t) : sD(e, t)), near: (p) => sParam(e, p), us };
  }
  /** Giao điểm chính xác của đường e với Q (đối tượng hoặc nguyên thủy L/A/C), xuất phát từ giao điểm dây cung p; không hội tụ gần p thì trả lại p */
  function exact(e, Q, p) {
    const I = fItem(e, 1), J = fItem(Q.type ? Q : Q.k === 'L' ? { type: 'line', p1: Q.a, p2: Q.b } : { type: 'circle', c: Q.c, r: Q.r }, 1), b = E.bbox(e), sz = Math.max(b.maxx - b.minx, b.maxy - b.miny, 1e-9); if (J.k === 'L') J.near = (q) => G.dot(G.sub(q, J.pt(0)), J.d(0));
    let t = I.near(p), w = J.near(p);
    for (let k = 0; k < 40; k++) { const A = I.pt(t), B = J.pt(w), rx = B.x - A.x, ry = B.y - A.y, a = I.d(t), c = J.d(w), dt = a.x * c.y - a.y * c.x; if (Math.hypot(rx, ry) <= 1e-13 * sz) break; if (!(Math.abs(dt) > 1e-14 * G.len(a) * G.len(c))) break; const u = (rx * c.y - ry * c.x) / dt; t += u; w += (rx * a.y - ry * a.x) / dt; if (!isFinite(t) || !isFinite(w)) return p; if (Math.abs(u) * G.len(a) < 1e-15 * sz) break; }
    const A = I.pt(t); return G.dist(A, J.pt(w)) < 1e-9 * sz && G.dist(A, p) < sz * 2e-3 ? A : CV.refineInt && !Q.type ? CV.refineInt(e, Q, p) : p;
  }
  /* ================= Kéo dài spline, cung elip; phần kéo dài ngầm của cạnh cắt =================
     Phần kéo dài của spline là parabol giữ nguyên tiếp tuyến và độ cong ở đầu mút, cùng tốc độ tham số: số liệu đo từ AutoCAD 2027. */
  /** Parabol ở đầu mút: q(h) = P + D·h + F·h²/2, h ≥ 0 đi ra ngoài */
  function tailOf(s, end) {
    const [a, b] = sDom(s), u = end ? b : a, W = s.w || s.ctrl.map(() => 1), H = { deg: s.deg, knots: s.knots, ctrl: s.ctrl.map((q, i) => ({ x: q.x * W[i], y: q.y * W[i] })) }, V = { deg: s.deg, knots: s.knots, ctrl: W.map((x) => ({ x, y: 0 })) }, P = sPt(s, u), w = sPt(V, u).x;
    const H1 = hodo(H), V1 = hodo(V), A = sPt(H1, u), v = sPt(V1, u).x, D = { x: (A.x - v * P.x) / w, y: (A.y - v * P.y) / w }; let F = { x: 0, y: 0 };
    if (s.deg > 1) { const B = sPt(hodo(H1), u), z = sPt(hodo(V1), u).x; F = { x: (B.x - 2 * v * D.x - z * P.x) / w, y: (B.y - 2 * v * D.y - z * P.y) / w }; }
    if (!(G.len(D) > 1e-12) || !isFinite(F.x + F.y)) return null; return { P, D: end ? D : { x: -D.x, y: -D.y }, F };
  }
  const tailB = (T, a, b) => ({ x: T.P.x + T.D.x * (a + b) / 2 + T.F.x * a * b / 2, y: T.P.y + T.D.y * (a + b) / 2 + T.F.y * a * b / 2 });
  /** Phần kéo dài của spline cho tới khi ra xa đầu mút hơn R (spline bậc 2, tham số h) */
  function tailSpline(s, end, R) {
    const T = tailOf(s, end); if (!T) return null; let h = R / G.len(T.D) / 64; const out = (x) => { const q = tailB(T, x, x), dx = q.x - T.P.x, dy = q.y - T.P.y; return Math.hypot(dx, dy) >= R && dx * (T.D.x + T.F.x * x) + dy * (T.D.y + T.F.y * x) > 0; };
    for (let k = 0; k < 200 && !out(h); k++) h *= 1.5; const knots = [0, 0, 0], ctrl = [tailB(T, 0, 0)]; let a = 0;
    for (let k = 7; k >= 0; k--) { const b = h / (1 << k); ctrl.push(tailB(T, a, b), tailB(T, b, b)); knots.push(b, b); a = b; } knots.push(h); return { type: 'spline', deg: 2, knots, ctrl };
  }
  /** Spline kéo dài thêm h (tham số) ở một đầu */
  function growSpline(s, end, h) {
    let c = E.clone(s); if (!end) reverseSpline(c); dropFit(c); delete c.periodic; const p = c.deg, k0 = c.knots, n = c.ctrl.length; if (k0[1] !== k0[p] || k0[n] !== k0[n + p - 1]) { const [a, b] = sDom(c), r = subCurve(c, a, b); if (!r) return null; delete c.w; Object.assign(c, r); }
    const T = tailOf(c, true); if (!T) return null; const C = (m, r) => { let v = 1; for (let i = 1; i <= r; i++) v = v * (m - r + i) / i; return r < 0 || r > m ? 0 : v; }, q = [tailB(T, 0, 0), tailB(T, 0, h), tailB(T, h, h)], X = [];
    for (let i = 0; i <= p; i++) { if (p === 1) { X.push(i ? q[2] : q[0]); continue; } const o = { x: 0, y: 0 }; for (let j = 0; j <= 2; j++) { const f = C(2, j) * C(p - 2, i - j) / C(p, i); o.x += f * q[j].x; o.y += f * q[j].y; } X.push(o); }
    const J = joinSplines(c, { deg: p, knots: [...Array(p + 1).fill(0), ...Array(p + 1).fill(h)], ctrl: X }); if (!J) return null; Object.assign(c, J); if (!J.w) delete c.w; if (!end) reverseSpline(c); return c;
  }
  /** Phần kéo dài ngầm của cạnh cắt e, đủ dài để đi hết vùng box: các đối tượng không có id */
  function implied(e, box) {
    const far = (p) => 1.01 * Math.hypot(Math.max(Math.abs(box.minx - p.x), Math.abs(box.maxx - p.x)), Math.max(Math.abs(box.miny - p.y), Math.abs(box.maxy - p.y))) + 1e-9;
    const ray = (a, b) => { const l = G.dist(a, b); return l > 1e-12 ? [{ type: 'line', p1: { x: b.x, y: b.y }, p2: G.add(b, G.mul(G.sub(b, a), far(b) / l)) }] : []; }, rest = (c, r, a1, a2) => (TAU - G.sweep(a1, a2) > 1e-9 ? [{ type: 'arc', c, r, a1: a2, a2: a1 }] : []);
    if (e.type === 'line') return [...ray(e.p1, e.p2), ...ray(e.p2, e.p1)]; if (e.type === 'arc') return rest(e.c, e.r, e.a1, e.a2);
    if (e.type === 'ellipse') return eFull(e) ? [] : [Object.assign(E.clone(e), { id: undefined, t1: e.t2, t2: e.t1 })];
    if (e.type === 'spline') return sClosedGeom(e) ? [] : [false, true].map((z) => tailSpline(e, z, far(sPt(e, sDom(e)[z ? 1 : 0])))).filter(Boolean);
    if (e.type === 'pline' && !e.closed) { const Z = E.plineSegs(e); if (!Z.length) return []; const a = Z[0], b = Z[Z.length - 1]; return [...(a.k === 'L' ? ray(a.b, a.a) : rest(a.c, a.r, a.a1, a.a2)), ...(b.k === 'L' ? ray(b.a, b.b) : rest(b.c, b.r, b.a1, b.a2))]; }
    return [];
  }
  const nearP = (t, sw) => (t <= sw ? t : t - sw < TAU - t ? sw : 0);
  /** Lựa chọn phần giữ lại khi cung bo chạm tại tham số t: dir = chiều đi vào phần giữ, [a, b] = miền còn lại, ext = độ kéo dài */
  function fKeep(I, t, p) {
    if (I.full) { const h = I.hi - I.lo, f = ((p - t) % h + h) % h <= h / 2 ? 1 : -1; return [{ dir: f, ext: 0 }, { dir: -f, ext: 0, far: 1 }]; }
    if (I.per) t = (t % I.per + I.per) % I.per; const e = 1e-9 * (I.hi - I.lo);
    if (t > I.hi + e) return I.per ? [{ dir: -1, a: I.lo, b: t, ext: t - I.hi }, { dir: 1, a: t - I.per, b: I.hi, ext: I.per - t }] : [{ dir: -1, a: I.lo, b: t, ext: t - I.hi }];
    if (t < I.lo - e) return [{ dir: 1, a: t, b: I.hi, ext: I.lo - t }];
    const up = { dir: 1, a: t, b: I.hi, ext: 0 }, dn = { dir: -1, a: I.lo, b: t, ext: 0 }; if (t >= I.hi - e) return [dn]; if (t <= I.lo + e) return [up]; return [p >= t ? up : dn];
  }
  /** a, b: { e, pt, p1?, p2? } (p1, p2: cạnh thẳng của đa tuyến). Trả về { T1, T2, arc, k1, k2 } hoặc null */
  function filletCurves(a, b, R) {
    const bx = [a, b].reduce((q, o) => { const c = o.p1 ? { minx: Math.min(o.p1.x, o.p2.x), miny: Math.min(o.p1.y, o.p2.y), maxx: Math.max(o.p1.x, o.p2.x), maxy: Math.max(o.p1.y, o.p2.y) } : E.bbox(o.e); return G.bboxUnion(q, c); }, G.bboxEmpty()); const sz = Math.hypot(bx.maxx - bx.minx, bx.maxy - bx.miny), far = 2 * sz + 4 * R;
    const I = fItem(a.e, far, a.p1, a.p2), J = fItem(b.e, far, b.p1, b.p2), pa = I.near(a.pt), pb = J.near(b.pt), sols = [];
    const off = (K, s) => (t) => { const p = K.pt(t); if (!s) return p; const d = K.d(t), l = Math.hypot(d.x, d.y) || 1; return { x: p.x - s * R * d.y / l, y: p.y + s * R * d.x / l }; };
    const poly = (f, us) => us.map((u) => f(u)), sg = R > 1e-12 ? [1, -1] : [0];
    for (const s1 of sg) { const f = off(I, s1), A = poly(f, I.us); for (const s2 of sg) { const g = off(J, s2), B = poly(g, J.us);
      const bb = B.slice(1).map((q, j) => [Math.min(q.x, B[j].x), Math.min(q.y, B[j].y), Math.max(q.x, B[j].x), Math.max(q.y, B[j].y)]);
      for (let i = 0; i + 1 < A.length; i++) { const p = A[i], q = A[i + 1], x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y), dx = q.x - p.x, dy = q.y - p.y;
        for (let j = 0; j < bb.length; j++) { const o = bb[j]; if (o[0] > x1 || o[2] < x0 || o[1] > y1 || o[3] < y0) continue;
          const r = B[j], ex = B[j + 1].x - r.x, ey = B[j + 1].y - r.y, den = dx * ey - dy * ex; if (Math.abs(den) < 1e-300) continue; const wx = r.x - p.x, wy = r.y - p.y, u = (wx * ey - wy * ex) / den, v = (wx * dy - wy * dx) / den; if (u < -1e-6 || u > 1 + 1e-6 || v < -1e-6 || v > 1 + 1e-6) continue;
          let t = I.us[i] + (I.us[i + 1] - I.us[i]) * u, w = J.us[j] + (J.us[j + 1] - J.us[j]) * v; const h1 = (I.hi - I.lo) * 1e-6, h2 = (J.hi - J.lo) * 1e-6; let good = false;
          for (let k = 0; k < 30; k++) { // Newton: hai tâm trùng nhau
            const P = f(t), Q = g(w), rx = Q.x - P.x, ry = Q.y - P.y; if (Math.hypot(rx, ry) < 1e-12 * sz) { good = true; break; }
            const a1 = f(t + h1), a0 = f(t - h1), b1 = g(w + h2), b0 = g(w - h2), ax = (a1.x - a0.x) / (2 * h1), ay = (a1.y - a0.y) / (2 * h1), cx = (b1.x - b0.x) / (2 * h2), cy = (b1.y - b0.y) / (2 * h2), dt = ax * cy - ay * cx; if (Math.abs(dt) < 1e-300) break;
            t += (rx * cy - ry * cx) / dt; w += (rx * ay - ry * ax) / dt; if (!isFinite(t) || !isFinite(w)) break;
          }
          if (!good) { const P = f(t), Q = g(w); good = isFinite(t) && isFinite(w) && Math.hypot(P.x - Q.x, P.y - Q.y) < 1e-8 * sz; } if (good) sols.push([t, w, f(t)]);
        } }
    } }
    let best = null;
    for (const [t, w, C] of sols) for (const k1 of fKeep(I, t, pa)) for (const k2 of fKeep(J, w, pb)) {
      const T1 = I.pt(t), T2 = J.pt(w); let sc = G.dist(T1, a.pt) + G.dist(T2, b.pt) + 1e-3 * sz * ((k1.ext ? k1.ext / (I.hi - I.lo) : 0) + (k2.ext ? k2.ext / (J.hi - J.lo) : 0) + (k1.far ? 1 : 0) + (k2.far ? 1 : 0)), arc = null;
      if (R > 1e-12) {
        const s = -k1.dir * G.cross(G.sub(T1, C), I.d(t)), z = k2.dir * G.cross(G.sub(T2, C), J.d(w)); if (!(s * z > 0) || G.eq(T1, T2, 1e-9 * sz)) continue; // cung phải nối trơn với cả hai phần giữ lại
        const u = G.normAng(G.ang(C, T1)), v = G.normAng(G.ang(C, T2)); arc = { type: 'arc', c: C, r: R, a1: s > 0 ? u : v, a2: s > 0 ? v : u }; if (G.sweep(arc.a1, arc.a2) > Math.PI + 1e-9) sc += 4 * R;
      }
      if (!best || sc < best.sc) best = { sc, T1, T2, arc, k1, k2, t, w, I, J };
    }
    return best;
  }
  const GL5 = [[0, 128 / 225], [0.5384693101056831, 0.47862867049936647], [-0.5384693101056831, 0.47862867049936647], [0.906179845938664, 0.23692688505618908], [-0.906179845938664, 0.23692688505618908]];
  /** Tham số cách t một đoạn dài d dọc theo đường I về phía tham số end; null khi đoạn còn lại không dài hơn d */
  function walk(I, t, end, d) {
    if (d <= 1e-12) return t; const g = end > t ? 1 : -1, N = 48, B = [...new Set([...Array.from({ length: N + 1 }, (_, i) => t + (end - t) * i / N), ...I.us.filter((u) => (u - t) * g > 0 && (end - u) * g > 0)])].sort((a, b) => (a - b) * g);
    const len = (a, b) => { const m = (a + b) / 2, h = (b - a) / 2; return Math.abs(h) * GL5.reduce((s, [x, w]) => s + w * G.len(I.d(m + h * x)), 0); }; let L = 0;
    for (let i = 0; i + 1 < B.length; i++) { const l = len(B[i], B[i + 1]); if (L + l > d) { let a = B[i], b = B[i + 1]; for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (L + len(B[i], m) > d) b = m; else a = m; } return (a + b) / 2; } L += l; }
    return null;
  }
  /** CHAMFER có đường cong: góc là giao điểm, khoảng vát đo theo chiều dài đường (đoạn thẳng thì như AutoCAD). Trả về { T1, T2, k1, k2 }, null: không có giao, 'LONG': khoảng vát dài hơn đường */
  function chamferCurves(a, b, d1, d2) {
    const f = filletCurves(a, b, 0); if (!f) return null;
    const cut = (I, t, k, d) => {
      const full = k.a == null, u = walk(I, full ? t : k.dir > 0 ? k.a : k.b, full ? t + k.dir * (I.hi - I.lo) : k.dir > 0 ? k.b : k.a, d); if (u == null) return null;
      const h = I.hi - I.lo; return { T: I.pt(full ? I.lo + (((u - I.lo) % h) + h) % h : u), k: full ? k : Object.assign({}, k, k.dir > 0 ? { a: u } : { b: u }) };
    };
    const p = cut(f.I, f.t, f.k1, d1), q = cut(f.J, f.w, f.k2, d2); return p && q ? { T1: p.T, T2: q.T, k1: p.k, k2: q.k } : 'LONG';
  }
  /** Áp phần giữ lại của filletCurves lên đối tượng (không phải đa tuyến) */
  function applyKeep(e, k, T) {
    if (k.a == null) return true;
    if (e.type === 'line') { const L = G.dist(e.p1, e.p2); if (k.dir > 0) e.p1 = G.copy(T); else e.p2 = G.copy(T); return L > 0; }
    if (e.type === 'arc') { const o = e.a1; e.a1 = G.normAng(o + k.a); e.a2 = G.normAng(o + k.b); return true; }
    if (e.type === 'ellipse') { const o = e.t1; e.t1 = G.normAng(o + k.a); e.t2 = G.normAng(o + k.b); return true; }
    if (e.type !== 'spline') return false;
    const [u0, u1] = sDom(e); const r = k.a < u0 - 1e-12 ? extendSpline(e, T, false) : k.b > u1 + 1e-12 ? extendSpline(e, T, true) : subCurve(e, Math.max(u0, k.a), Math.min(u1, k.b)); if (!r) return false;
    dropFit(e); delete e.w; delete e.closed; delete e.periodic; e.deg = r.deg; e.knots = r.knots; e.ctrl = r.ctrl; if (r.w) e.w = r.w; return true;
  }
  /* ================= JOIN thành spline, BLEND ================= */
  /** Nâng bậc spline thêm 1 (hình không đổi): đỉnh mới = trung bình dạng cực trên các nhóm nút, như thuật toán chuẩn */
  function elevate(s) {
    const p = s.deg, k = s.knots, n = s.ctrl.length, H = s.ctrl.map((q, i) => { const w = s.w ? s.w[i] : 1; return [q.x * w, q.y * w, w]; });
    const T = []; for (let i = 0; i < k.length; i++) { T.push(k[i]); if (i + 1 === k.length || k[i + 1] !== k[i]) T.push(k[i]); }
    const polar = (j, a) => { let d = H.slice(j - p, j + 1); for (let r = 1; r <= p; r++) { const o = d.slice(); for (let i = p; i >= r; i--) { const m = j - p + i, h = k[m + p - r + 1] - k[m], f = h ? (a[r - 1] - k[m]) / h : 0; o[i] = [0, 1, 2].map((c) => (1 - f) * d[i - 1][c] + f * d[i][c]); } d = o; } return d[p]; };
    const X = []; for (let i = 0; i < T.length - p - 2; i++) { const a = T.slice(i + 1, i + p + 2), mid = T.slice(i, i + p + 3); let j = -1; for (let q = p; q < n; q++) if (k[q + 1] > k[q] && k[q] >= mid[0] && k[q + 1] <= mid[p + 2]) { j = q; if (k[q + 1] > a[p >> 1]) break; } if (j < 0) return null;
      const S = [0, 0, 0]; for (let l = 0; l <= p; l++) { const v = polar(j, a.filter((_, z) => z !== l)); for (let c = 0; c < 3; c++) S[c] += v[c] / (p + 1); } X.push(S); }
    const o = { deg: p + 1, knots: T, ctrl: X.map((v) => ({ x: v[0] / v[2], y: v[1] / v[2] })) }; if (s.w) o.w = X.map((v) => v[2]); return o;
  }
  /** Cung (elip) tham số t0 → t0 + sw: mỗi đoạn không quá 90°, bậc 3 có trọng số, tham số nút theo góc (như AutoCAD) */
  function arcNurbs(pt, d, sw) {
    const n = Math.max(1, Math.ceil(sw / (Math.PI / 2) - 1e-9)), h = sw / n, c = Math.cos(h / 2), w1 = (1 + 2 * c) / 3, f = 2 * Math.tan(h / 2) * c / (3 * w1), knots = [0], ctrl = [pt(0)], w = [1];
    for (let i = 0; i < n; i++) { const u = i * h, v = (i + 1) * h, A = pt(u), B = pt(v), a = d(u), b = d(v); knots.push(u, u, u); ctrl.push({ x: A.x + a.x * f, y: A.y + a.y * f }, { x: B.x - b.x * f, y: B.y - b.y * f }, B); w.push(w1, w1, 1); }
    knots.push(sw, sw, sw, sw); return { deg: 3, knots, ctrl, w };
  }
  /* ================= Ghép hai spline nằm trên cùng một đường (OVERKILL) ================= */
  /** Tham số trên s gần p nhất và khoảng cách: sParam rồi Newton */
  function onSp(s, p) {
    const [a, b] = sDom(s); let u = sParam(s, p); for (const x of [a, b]) if (G.dist(sPt(s, x), p) < G.dist(sPt(s, u), p)) u = x;
    for (let k = 0; k < 6; k++) { const q = sPt(s, u), d = sD(s, u), l = G.dot(d, d); if (!(l > 0)) break; const v = Math.min(b, Math.max(a, u + G.dot(G.sub(p, q), d) / l)); if (!(G.dist(sPt(s, v), p) < G.dist(q, p))) break; u = v; }
    return { u, d: G.dist(sPt(s, u), p) };
  }
  /** Bỏ bớt nút u khi hình không đổi quá tol; trả về { s, m }: spline và số lần lặp còn lại của u */
  function dropKnot(s, u, tol) {
    const p = s.deg; let k = s.knots.slice(), H = s.ctrl.map((q, i) => { const w = s.w ? s.w[i] : 1; return [q.x * w, q.y * w, w]; }), m = k.filter((x) => x === u).length; const eq = (a, b) => Math.hypot(a[0] / a[2] - b[0] / b[2], a[1] / a[2] - b[1] / b[2]) <= tol && Math.abs(a[2] / b[2] - 1) <= 1e-7;
    while (m > 0) {
      const K = k.slice(); K.splice(K.lastIndexOf(u), 1); let i = K.length - 1; while (i > 0 && K[i] > u) i--; const Q = []; for (let j = 0; j <= i - p; j++) Q[j] = H[j]; for (let j = i; j + 1 < H.length; j++) Q[j] = H[j + 1];
      const A = (j) => (u - K[j]) / (K[j + p] - K[j]); let lo = i - p + 1, hi = i; // H[j] = (1 − A)·Q[j−1] + A·Q[j]: giải từ hai phía, phương trình còn lại để kiểm
      while (lo < hi && A(lo) >= 0.5) { const a = A(lo); Q[lo] = H[lo].map((h, c) => (h - (1 - a) * Q[lo - 1][c]) / a); lo++; } while (hi > lo) { const a = A(hi); Q[hi - 1] = H[hi].map((h, c) => (h - a * Q[hi][c]) / (1 - a)); hi--; }
      const a = A(lo), r = [0, 1, 2].map((c) => (1 - a) * Q[lo - 1][c] + a * Q[lo][c]); if (!Q.every((q) => q[2] > 0) || !eq(r, H[lo])) break; k = K; H = Q; m--;
    }
    const o = { deg: p, knots: k, ctrl: H.map((h) => ({ x: h[0] / h[2], y: h[1] / h[2] })) }; if (s.w) o.w = H.map((h) => h[2]); return { s: o, m };
  }
  /** Bản hở đầy đủ nút hai đầu của spline, chỉ còn phần hình */
  function plainSp(e) { const s = { deg: e.deg, knots: e.knots.slice(), ctrl: e.ctrl.map((q) => ({ x: q.x, y: q.y })) }; if (e.w) s.w = e.w.slice(); const k = s.knots, p = s.deg, n = s.ctrl.length; if (k[0] === k[p] && k[n] === k[n + p]) return s; const [a, b] = sDom(s); return subCurve(s, a, b); }
  /** a, b: spline. Trả về null (không chung đường), { in: 'a' | 'b' | 'ab' } (đường nào nằm trọn trên đường kia) hoặc { s }: spline phủ cả hai.
   *  o.part: ghép khi chồng một phần; o.end: ghép khi chạm đầu mà nối liền như một đường (cùng độ cong, không gãy) */
  function uniteSp(a, b, tol, o) {
    let A = plainSp(a), B = plainSp(b); if (!A || !B) return null; const ends = (s) => { const [u, v] = sDom(s); return [sPt(s, u), sPt(s, v)]; };
    const cover = (s, u, v, t) => { const [x, y] = sDom(s), W = [...new Set(s.knots.filter((z) => z > u && z < v))], L = [u, ...W, v]; for (const f of [0.5, 0.21, 0.79, 0.07, 0.35, 0.65, 0.93, 0]) for (let i = 0; i + 1 < L.length; i++) if (onSp(t, sPt(s, L[i] + (L[i + 1] - L[i]) * f)).d > tol) return false; return onSp(t, sPt(s, v)).d <= tol; }; // mọi điểm của s trong [u, v] nằm trên t
    const D = (s) => sDom(s), whole = (s, t) => ends(s).every((p) => onSp(t, p).d <= tol) && cover(s, ...D(s), t), ia = whole(A, B), ib = whole(B, A); if (ia || ib) return { in: ia && ib ? 'ab' : ia ? 'a' : 'b' };
    if (sClosedGeom(A) || sClosedGeom(B)) return null; while (A && A.deg < B.deg) A = elevate(A); while (B && B.deg < A.deg) B = elevate(B); if (!A || !B) return null;
    const join = (X, Y) => { // nối Y vào cuối X, tốc độ tham số khớp nhau tại chỗ nối, rồi bỏ nút thừa
      const u = D(X)[1], v = D(Y)[0], f = G.len(sD(Y, v)) / G.len(sD(X, u)); if (!(f > 1e-9) || !isFinite(f)) return null; const z = { ...Y, knots: Y.knots.map((k) => u + (k - v) * f), ctrl: Y.ctrl.map((q) => ({ ...q })) }; z.ctrl[0] = { ...X.ctrl[X.ctrl.length - 1] }; if (z.w || X.w) { const w = z.w || z.ctrl.map(() => 1), r = (X.w ? X.w[X.w.length - 1] : 1) / w[0]; z.w = w.map((q) => q * r); }
      const J = joinSplines(X, z); if (!J) return null; if ((X.w || z.w) && !J.w) J.w = J.ctrl.map(() => 1); J.deg = X.deg; const r = dropKnot(J, u, Math.min(tol, 1e-3)); if (r.s.w && r.s.w.every((q) => Math.abs(q / r.s.w[0] - 1) < 1e-12)) delete r.s.w; return r; };
    const rev = (s) => reverseSpline({ ...s, knots: s.knots.slice(), ctrl: s.ctrl.slice() }), chord = (s, u, v) => { let l = 0, p = sPt(s, u); for (let i = 1; i <= 64; i++) { const q = sPt(s, u + (v - u) * i / 64); l += G.dist(p, q); p = q; } return l; };
    for (const [X, Y] of [[A, B], [A, rev(B)], [B, A], [rev(B), A]]) {
      const [x0, x1] = D(X), [y0, y1] = D(Y), E1 = sPt(X, x1), S0 = sPt(Y, y0), q = onSp(Y, E1), r = onSp(X, S0), sp = G.dist(E1, S0);
      if (sp <= tol) { if (!o.end) continue; const j = join(X, Y); if (j && j.m <= (X.deg > 2 ? 1 : 0)) return { s: j.s, end: true }; continue; }
      if (!o.part || q.d > tol || r.d > tol || q.u <= y0 || r.u >= x1 || !cover(Y, y0, q.u, X)) continue; const l1 = chord(Y, y0, q.u), l2 = chord(X, r.u, x1); if (!(l1 > 2 * tol) || Math.abs(l1 - l2) > 2 * tol + 2e-3 * l1) continue;
      let y = y1; { const c = onSp(Y, sPt(X, x0)); if (c.d <= tol && c.u > q.u && c.u < y1 && cover(Y, c.u, y1, X)) y = c.u; } // chồng ở cả hai đầu: khép kín
      const T = subCurve(Y, q.u, y); if (!T) continue; const j = join(X, T); if (!j) continue; if (y < y1) j.s.ctrl[j.s.ctrl.length - 1] = { ...j.s.ctrl[0] }; return { s: j.s };
    }
    return null;
  }
  /** Đường hở bất kỳ → NURBS cùng hình, bậc ≥ 3 */
  function toNurbs(e) {
    const line = (a, b) => ({ deg: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], ctrl: [0, 1, 2, 3].map((i) => ({ x: a.x + (b.x - a.x) * i / 3, y: a.y + (b.y - a.y) * i / 3 })) });
    if (e.type === 'line') return line(e.p1, e.p2);
    if (e.type === 'arc') return arcNurbs((t) => G.polar(e.c, e.a1 + t, e.r), (t) => ({ x: -Math.sin(e.a1 + t) * e.r, y: Math.cos(e.a1 + t) * e.r }), G.sweep(e.a1, e.a2));
    if (e.type === 'ellipse') { const A = eAxes(e); return arcNurbs((t) => ePt(e, e.t1 + t), (t) => { const c = Math.cos(e.t1 + t), s = Math.sin(e.t1 + t); return { x: -A.u.x * A.a * s + A.v.x * A.b * c, y: -A.u.y * A.a * s + A.v.y * A.b * c }; }, eSweep(e)); }
    if (e.type === 'pline') { let r = null; for (let i = 0; i + 1 < e.pts.length; i++) { const a = e.pts[i], b = e.pts[i + 1]; if (G.eq(a, b, 1e-12)) continue; let q; if (!a.b) q = line(a, b); else { const g = E.explode({ type: 'pline', pts: [{ x: a.x, y: a.y, b: a.b }, { x: b.x, y: b.y, b: 0 }], closed: false })[0]; q = g.type === 'arc' ? toNurbs(g) : line(a, b); if (!G.eq(q.ctrl[0], a, 1e-9 + 1e-9 * G.dist(a, b))) reverseSpline(q); } r = r ? joinSplines(r, q) : q; } return r; }
    if (e.type !== 'spline') return null; let s = { deg: e.deg, knots: e.knots.slice(), ctrl: e.ctrl.map((q) => ({ x: q.x, y: q.y })) }; if (e.w) s.w = e.w.slice();
    const k = s.knots, p = s.deg; if (k[1] !== k[p] || k[k.length - 2] !== k[s.ctrl.length]) { const [a, b] = sDom(s); s = subCurve(s, a, b); } while (s && s.deg < 3) s = elevate(s); return s;
  }
  /** Nối các đường liền nhau thành một spline; L: [{ e, rev }] theo thứ tự */
  function joinToSpline(L) {
    const S = L.map(({ e, rev }) => { const s = toNurbs(e); return s && rev ? reverseSpline(s) : s; }); if (S.some((s) => !s)) return null; const p = Math.max(...S.map((s) => s.deg)); let r = null;
    for (let s of S) { while (s && s.deg < p) s = elevate(s); if (!s) return null; r = r ? joinSplines(r, s) : s; }
    const o = r.knots[0]; r.knots = r.knots.map((x) => x - o); if (r.w) { const a = r.w[0]; r.w = r.w.map((x) => x / a); if (r.w.every((x) => Math.abs(x - 1) < 1e-12)) delete r.w; }
    const z = r.ctrl.length - 1; if (G.eq(r.ctrl[0], r.ctrl[z], 1e-6)) r.ctrl[z] = { x: r.ctrl[0].x, y: r.ctrl[0].y }; return Object.assign({ type: 'spline' }, r);
  }
  /** Hai đầu mút của đường hở: null nếu kín hoặc không phải đường */
  function endsOf(e) {
    if (e.type === 'line') return [e.p1, e.p2]; if (e.type === 'arc') return [G.polar(e.c, e.a1, e.r), G.polar(e.c, e.a2, e.r)];
    if (e.type === 'ellipse') return eFull(e) ? null : [ePt(e, e.t1), ePt(e, e.t2)]; if (e.type === 'pline') return e.closed || e.pts.length < 2 ? null : [e.pts[0], e.pts[e.pts.length - 1]];
    if (e.type === 'spline') { if (sClosedGeom(e)) return null; const [a, b] = sDom(e); return [sPt(e, a), sPt(e, b)]; } return null;
  }
  /** Xếp các đường thành chuỗi liền nhau: [[{ e, rev }…]…]; mỗi chuỗi giữ chiều của đường được chọn trước nhất */
  function chains(list, tol = 1e-6) {
    const R = list.map((e) => ({ e, p: endsOf(e) })).filter((x) => x.p), out = [];
    while (R.length) {
      const f = R.shift(), C = [{ e: f.e, rev: false }]; let h = f.p[0], t = f.p[1], go = true;
      while (go && !(C.length > 1 && G.eq(h, t, tol))) { go = false;
        for (let i = 0; i < R.length; i++) { const [a, b] = R[i].p, e = R[i].e;
          if (G.eq(a, t, tol)) { C.push({ e, rev: false }); t = b; } else if (G.eq(b, t, tol)) { C.push({ e, rev: true }); t = a; } else if (G.eq(b, h, tol)) { C.unshift({ e, rev: false }); h = a; } else if (G.eq(a, h, tol)) { C.unshift({ e, rev: true }); h = b; } else continue;
          R.splice(i, 1); go = true; break; } }
      out.push(C);
    }
    return out;
  }
  /** Các đoạn thẳng cùng nằm trên một đường thẳng, hoặc các cung (cung elip) của cùng một đường tròn (elip): gộp thành một, lấp cả khoảng hở. Không gộp được: null */
  function mergeSame(L) {
    const a = L[0], T = a.type; if (!L.every((e) => e.type === T)) return null;
    if (T === 'line') { if (L.length < 2) return null; const d = G.norm(G.sub(a.p2, a.p1)), all = L.flatMap((e) => [e.p1, e.p2]), sz = Math.max(...all.map((p) => G.dist(p, a.p1))); if (!all.every((p) => Math.abs(G.cross(d, G.sub(p, a.p1))) <= 1e-8 * Math.max(1, sz))) return null; const u = all.map((p) => G.dot(d, G.sub(p, a.p1))), i = u.indexOf(Math.min(...u)), j = u.indexOf(Math.max(...u)); return { type: 'line', p1: G.copy(all[i]), p2: G.copy(all[j]) }; }
    const span = (o, sw, off) => { let m = sw(a); for (const e of L) m = Math.max(m, G.normAng(o(e) + off(e) - o(a)) + sw(e)); return m; };
    if (T === 'arc') { if (!L.every((e) => G.eq(e.c, a.c, 1e-6 * Math.max(1, a.r)) && Math.abs(e.r - a.r) <= 1e-6 * Math.max(1, a.r))) return null; const m = L.length < 2 ? TAU : span((e) => e.a1, (e) => G.sweep(e.a1, e.a2), () => 0); return m >= TAU - 1e-9 ? { type: 'circle', c: G.copy(a.c), r: a.r } : { type: 'arc', c: G.copy(a.c), r: a.r, a1: a.a1, a2: G.normAng(a.a1 + m) }; }
    if (T === 'ellipse') { const M = G.len(a.maj), tol = 1e-6 * Math.max(1, M), flip = (e) => (G.dot(e.maj, a.maj) < 0 ? Math.PI : 0); if (L.some(eFull) || !L.every((e) => G.eq(e.c, a.c, tol) && Math.abs(e.ratio - a.ratio) < 1e-6 && G.eq(flip(e) ? G.mul(e.maj, -1) : e.maj, a.maj, tol))) return null; const m = L.length < 2 ? TAU : span((e) => e.t1, eSweep, flip), f = m >= TAU - 1e-9; return { type: 'ellipse', c: G.copy(a.c), maj: G.copy(a.maj), ratio: a.ratio, t1: f ? 0 : a.t1, t2: f ? TAU : G.normAng(a.t1 + m) }; }
    return null;
  }
  /** Đạo hàm bậc 1, bậc 2 của spline tại u (kể cả có trọng số) */
  function sD12(s, u) {
    const W = s.w, A0 = { deg: s.deg, knots: s.knots, ctrl: s.ctrl.map((q, i) => ({ x: q.x * (W ? W[i] : 1), y: q.y * (W ? W[i] : 1) })) }, A1 = hodo(A0), a1 = sPt(A1, u), a2 = s.deg > 1 ? sPt(hodo(A1), u) : { x: 0, y: 0 }; if (!W) return [a1, a2];
    const B0 = { deg: s.deg, knots: s.knots, ctrl: W.map((x) => ({ x, y: 0 })) }, B1 = hodo(B0), w = sPt(B0, u).x, w1 = sPt(B1, u).x, w2 = s.deg > 1 ? sPt(hodo(B1), u).x : 0, C = sPt(s, u), c1 = { x: (a1.x - w1 * C.x) / w, y: (a1.y - w1 * C.y) / w };
    return [c1, { x: (a2.x - 2 * w1 * c1.x - w2 * C.x) / w, y: (a2.y - 2 * w1 * c1.y - w2 * C.y) / w }];
  }
  /** Đầu mút gần điểm chọn: { p, t: hướng đi ra khỏi đường, k: véc-tơ độ cong } */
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
  /** BLEND: spline nối trơn hai đầu mút (endInfo). Tangent: bậc 3, đạo hàm hai đầu dài bằng 1. Smooth: bậc 5, thêm liền độ cong,
   *  phần dọc theo tiếp tuyến chọn sao cho tích phân bình phương đạo hàm bậc ba nhỏ nhất (khớp AutoCAD 2027) */
  function blend(A, B, smooth) {
    const D = G.dist(A.p, B.p); if (!(D > 1e-9)) return null; const u = A.t, v = { x: -B.t.x, y: -B.t.y }, at = (p, d, l) => ({ x: p.x + d.x * l, y: p.y + d.y * l });
    if (!smooth) return { type: 'spline', deg: 3, knots: [0, 0, 0, 0, D, D, D, D], ctrl: [A.p, at(A.p, u, D / 3), at(B.p, v, -D / 3), B.p] };
    const h = D / 5, c = D * D / 20, P = [A.p, at(A.p, u, h), at(at(A.p, u, 2 * h), A.k, c), at(at(B.p, v, -2 * h), B.k, c), at(B.p, v, -h), B.p];
    const q = [0, 1, 2].map((i) => ['x', 'y'].map((z) => P[i + 3][z] - 3 * P[i + 2][z] + 3 * P[i + 1][z] - P[i][z])), M = [[6, 3, 1], [3, 4, 3], [1, 3, 6]], U = [-3, 3, -1].map((f) => [f * u.x, f * u.y]), V = [1, -3, 3].map((f) => [f * v.x, f * v.y]); // M: tích Bernstein bậc 2 (×30)
    const I = (X, Y) => { let s = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) s += M[i][j] * (X[i][0] * Y[j][0] + X[i][1] * Y[j][1]); return s; };
    const uu = I(U, U), uv = I(U, V), vv = I(V, V), ru = -I(U, q), rv = -I(V, q), dt = uu * vv - uv * uv; if (Math.abs(dt) > 1e-12) { P[2] = at(P[2], u, (ru * vv - rv * uv) / dt); P[3] = at(P[3], v, (rv * uu - ru * uv) / dt); }
    return { type: 'spline', deg: 5, knots: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], ctrl: P.map((p) => ({ x: p.x, y: p.y })) };
  }
  /* ================= PEDIT Join ================= */
  /** Nối các đa tuyến hở. mode: 'add' thêm đoạn nối, 'ext' kéo dài/cắt hai đầu tới giao điểm, 'both' thử kéo dài rồi mới thêm đoạn. fuzz: độ dịch đầu mút lớn nhất.
   *  L: [{ pts, … }] (đỉnh có b, bề rộng); trả về [{ i: chỉ số gốc, pts, closed, from: [chỉ số…] }] */
  function joinPlines(L, mode, fuzz, eps = 1e-6) {
    const W = PW(), cp = (p, b) => W.set({ x: p.x, y: p.y, b: b == null ? p.b || 0 : b }, ...W.of(p)), rev = (P) => P.map((p, i) => { const q = P[P.length - 1 - i], s = P[P.length - 2 - i]; const o = { x: q.x, y: q.y, b: s ? -(s.b || 0) : 0 }; if (s) { const [a, b] = W.of(s); W.set(o, b, a); } return o; });
    const items = L.map((x, i) => ({ i, pts: x.pts.map((p) => cp(p)), closed: false, from: [i] })), fz = Math.max(0, fuzz || 0);
    // đoạn cuối của P: đường thẳng hoặc đường tròn chứa nó
    const tail = (P) => { const a = P[P.length - 2], b = P[P.length - 1]; if (!a.b) return { a, b }; const g = (1 - a.b * a.b) / (4 * a.b), c = { x: (a.x + b.x) / 2 - (b.y - a.y) * g, y: (a.y + b.y) / 2 + (b.x - a.x) * g }; return { a, b, c, r: G.dist(c, a), s: a.b > 0 ? 1 : -1 }; };
    const cross = (S, T) => { const lin = (l, o) => { const d = G.norm(G.sub(l.b, l.a)), f = G.sub(o.c, l.a), m = G.dot(f, d), h = G.cross(d, f), z = o.r * o.r - h * h; if (z < 0) return []; const q = Math.sqrt(z); return [m - q, m + q].map((t) => G.add(l.a, G.mul(d, t))); };
      if (!S.c && !T.c) { const d = G.sub(S.b, S.a), f = G.sub(T.b, T.a), dn = G.cross(d, f); if (Math.abs(dn) < 1e-12 * G.len(d) * G.len(f)) return []; return [G.add(S.a, G.mul(d, G.cross(G.sub(T.a, S.a), f) / dn))]; }
      if (S.c && !T.c) return lin(T, S); if (!S.c) return lin(S, T); const D = G.dist(S.c, T.c); if (!(D > 1e-12)) return []; const m = (D * D + S.r * S.r - T.r * T.r) / (2 * D), z = S.r * S.r - m * m; if (z < 0) return []; const u = G.mul(G.sub(T.c, S.c), 1 / D), o = G.add(S.c, G.mul(u, m)), n = G.mul(G.perp(u), Math.sqrt(z)); return [G.add(o, n), G.sub(o, n)]; };
    const okEnd = (S, X) => { if (G.dist(S.a, X) < 1e-9) return null; if (!S.c) return G.dot(G.sub(X, S.a), G.sub(S.b, S.a)) > 0 ? 0 : null; const old = 4 * Math.atan(Math.abs(S.a.b)), al = G.ang(S.c, S.a), n = S.s > 0 ? G.normAng(G.ang(S.c, X) - al) : G.normAng(al - G.ang(S.c, X)); if (n < 1e-9 || Math.abs(n - old) > Math.PI) return null; return S.s * Math.tan(n / 4); };
    const meet = (P, Q) => { // P: đuôi, Q: đầu (Q đã đảo để đoạn đầu thành đoạn cuối)
      const S = tail(P), T = tail(Q); let best = null; for (const X of cross(S, T)) { const m = Math.max(G.dist(X, S.b), G.dist(X, T.b)); if (m > fz + 1e-9 || (best && best.m <= m)) continue; const b1 = okEnd(S, X), b2 = okEnd(T, X); if (b1 == null || b2 == null) continue; best = { m, X, b1, b2 }; } return best; };
    const link = (P, Q, gap) => { // nối đuôi P với đầu Q; trả về { P, Q, mid }: đỉnh cuối của P trùng đỉnh đầu của Q khi mid = false
      if (gap <= eps) return { c: gap, P, Q, mid: false }; if (!fz) return null;
      if (mode !== 'add') { const R = rev(Q), x = meet(P, R); if (x) { const p = P.map((v) => cp(v)), r = R.map((v) => cp(v)); p[p.length - 2].b = x.b1; Object.assign(p[p.length - 1], { x: x.X.x, y: x.X.y }); r[r.length - 2].b = x.b2; Object.assign(r[r.length - 1], { x: x.X.x, y: x.X.y }); return { c: gap, P: p, Q: rev(r), mid: false }; } }
      return mode !== 'ext' && gap <= fz + 1e-9 ? { c: gap, P, Q, mid: true } : null; };
    const head = (P) => P[0], end = (P) => P[P.length - 1], wOf = (P) => W.of(P[P.length - 2])[1];
    for (;;) {
      let best = null;
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) { const A = items[i], B = items[j]; if (A.closed || B.closed) continue;
        for (const [ta, tb] of [[1, 0], [1, 1], [0, 1], [0, 0]]) { const gap = G.dist(ta ? end(A.pts) : head(A.pts), tb ? end(B.pts) : head(B.pts)); if (gap > eps && gap > 2 * fz + 1e-9) continue; if (best && best.l.c <= gap) continue; const Q = tb === ta ? rev(B.pts) : B.pts; const l = ta ? link(A.pts, Q, gap) : link(Q, A.pts, gap); if (l) best = { i, j, l }; } }
      if (!best) break; const { i, j, l } = best, p = l.P.map((v) => cp(v)), q = l.Q.map((v) => cp(v)); if (l.mid) W.set(p[p.length - 1], wOf(p), wOf(p)); else p.pop(); items[i].pts = p.concat(q); items[i].from.push(...items[j].from); items.splice(j, 1);
    }
    for (const A of items) { const P = A.pts; if (P.length < 3 || (P.length === 3 && !P[0].b && !P[1].b)) continue; const gap = G.dist(end(P), head(P)); if (gap > eps && (A.from.length < 2 || gap > 2 * fz + 1e-9)) continue; const l = P.length > 3 || gap <= eps ? link(P, P, gap) : null; if (!l) continue; A.closed = true;
      if (l.mid) { A.pts = P; W.set(P[P.length - 1], wOf(P), wOf(P)); } else if (gap <= eps) P.pop(); else { const n = P.length; l.P[0] = Object.assign(l.P[0], { x: l.P[n - 1].x, y: l.P[n - 1].y, b: l.Q[0].b }); l.P.pop(); A.pts = l.P; } }
    return items;
  }
  Object.assign(CV, { elevate, toNurbs, joinToSpline, endsOf, chains, mergeSame, endInfo, blend, joinPlines, sD12 });
  Object.assign(CV, { uniteSp, dropKnot, exact, tailSpline, growSpline, implied, filletCurves, chamferCurves, applyKeep, fitAcad, reverseSpline, dropFit, extendSpline, sD, fitPline, splPline, frameOf, heavyVerts, setCurve, editFrame });
  Object.assign(CV, { ePt, eParam, ePts, eEnds, eClosest, eTransform, eBBox, eFull, eSweep, eAxes, sPt, sDom, sSamples, sParam, fitSpline, fitTangents, cvSpline, insertKnot, subSpline: subCurve, joinSplines, refit, sClosedGeom, sLen, eLen, fitAcad, curvePts, isCurve, basisAll });
  /* ---------- Phóng X, Y khác nhau (tham chiếu khối tỉ lệ lệch): tròn, cung → elip; cung của đa tuyến → cung elip ---------- */
  /** Ma trận không phải phép đồng dạng: đường tròn không còn tròn */
  const uneven = (m) => { const a = Math.hypot(m[0], m[1]), b = Math.hypot(m[2], m[3]); return Math.abs(a - b) > 1e-9 * (a + b) || Math.abs(m[0] * m[2] + m[1] * m[3]) > 1e-9 * a * b; };
  /** Như E.transform (sửa tại chỗ) nhưng đường tròn, cung thành elip khi phóng lệch */
  function affine(e, m, exact) {
    if ((e.type === 'circle' || e.type === 'arc') && uneven(m)) { const full = e.type === 'circle'; Object.assign(e, { type: 'ellipse', maj: { x: e.r, y: 0 }, ratio: 1, t1: full ? 0 : e.a1, t2: full ? TAU : e.a2 }); delete e.r; delete e.a1; delete e.a2; }
    return exact ? E.place(e, m) : E.transform(e, m);
  }
  /** affine đi và về giữa toạ độ khối và bản vẽ khi REFEDIT: elip thành tròn thì lại là đường tròn, cung */
  function affineRT(e, m, into) {
    if (uneven(m) && !e.ldr) { // cung của đa tuyến, mặt cắt, vùng: giữ độ khum của khối, e.af (khối → bản vẽ) cho biết hình thật; hình mới vẽ trong phiên thì chia nhỏ
      if (into) { if (!e.af && bowed(e)) return bend(e, m, E.place); delete e.af; } else if (bowed(e)) e.af = m.slice(0, 4);
    }
    affine(e, m, true); if (into && e.sk) E.unsk(e); // chữ mới viết trong phiên: chữ thẳng trên bản vẽ là chữ giãn, nghiêng trong khối
    if (e.type !== 'ellipse' || e.tz || !uneven(m) || Math.abs(1 - e.ratio) > 1e-9) return e;
    const c = asCircle(e); delete e.maj; delete e.ratio; delete e.t1; delete e.t2; return Object.assign(e, { type: c.a1 == null ? 'circle' : 'arc' }, c);
  }
  /** Cung giữa hai đỉnh (độ khum b): tâm, bán kính, góc đầu, góc quét có dấu */
  const bow = (p, q, b) => { const h = (1 - b * b) / (4 * b), c = { x: (p.x + q.x) / 2 - (q.y - p.y) * h, y: (p.y + q.y) / 2 + (q.x - p.x) * h }; return { c, r: G.dist(c, p), a: G.ang(c, p), s: 4 * Math.atan(b) }; };
  /** Vòng đỉnh có cung qua phép phóng lệch m: mỗi cung chia nhỏ thành các cung tròn đi qua đúng elip; k: hệ số bề rộng */
  function bendLoop(P, closed, m, k) {
    const M = CAD.M, out = [], n = P.length, wd = (o, a, b) => { if (a > 0) o.sw = a * k; if (b > 0) o.ew = b * k; return o; };
    for (let i = 0; i < n; i++) {
      const p = P[i], q = P[(i + 1) % n], w = M.apply(m, p), f = p.f != null ? { f: p.f } : null; if (!p.b || (i === n - 1 && !closed) || G.dist(p, q) < 1e-12) { out.push(wd({ x: w.x, y: w.y, b: 0, ...f }, p.sw, p.ew)); continue; }
      const A = bow(p, q, p.b), N = Math.max(2, Math.ceil(Math.abs(A.s) / (TAU / 48))), at = (t) => M.apply(m, t === 0 ? p : t === 1 ? q : G.polar(A.c, A.a + A.s * t, A.r)), s0 = p.sw || 0, s1 = p.ew || 0;
      for (let j = 0; j < N; j++) { const a = at(j / N), z = at((j + 1) / N), c = at((j + 0.5) / N), u = G.sub(a, c), v = G.sub(z, c), th = 2 * (Math.PI - Math.acos(Math.max(-1, Math.min(1, G.dot(u, v) / (G.len(u) * G.len(v)))))); out.push(wd({ x: a.x, y: a.y, b: Math.tan(th / 4) * (G.cross(G.sub(z, a), G.sub(c, a)) > 0 ? -1 : 1), ...f }, s0 + (s1 - s0) * j / N, s0 + (s1 - s0) * (j + 1) / N)); }
    }
    return out;
  }
  /** Đối tượng có cạnh cong ghi bằng độ khum */
  const bowed = (e) => (e.type === 'pline' ? e.pts.some((p, i) => p.b && (e.closed || i < e.pts.length - 1)) : (e.type === 'hatch' || e.type === 'region') && !!e.loops && e.loops.some((l) => l.some((p) => p.b)));
  /** Phép phóng lệch m với đa tuyến, mặt cắt, vùng có cung: vẫn là một đối tượng, cung chia nhỏ (sửa tại chỗ) */
  function bend(e, m, put = E.transform) {
    const k = Math.sqrt(Math.abs(CAD.M.det(m))), P = e.type === 'pline' ? bendLoop(e.pts, e.closed, m, k) : e.loops.map((l) => bendLoop(l, true, m, k)); if (e.type === 'pline') { delete e.crv; delete e.zv; } put(e, m); if (e.type === 'pline') e.pts = P; else e.loops = P; return e;
  }
  /* Đang REFEDIT tham chiếu phóng lệch: e.af = phần tuyến tính của ma trận khối → bản vẽ. Các hàm dưới cho hình thật (cung elip) của đối tượng đó */
  const linOf = (e) => [...e.af, 0, 0], unlin = (e) => { const { af, ...o } = e; return E.transform(o, CAD.Blocks.minv(linOf(e))); };
  const afParts = (e, parts) => image(unlin(e), linOf(e), parts);
  /** Bỏ e.af: cung chia nhỏ thành hình thật (đưa đối tượng ra khỏi phiên sửa) */
  const unaf = (e) => (e.af ? bend(unlin(e), linOf(e)) : e);
  const bentMemo = new WeakMap(), bentLoops = (e, L) => { if (!e.af || !L) return L; const c = bentMemo.get(L), key = e.af.join(); if (c && c.key === key) return c.v; const m = linOf(e), v = L.map((l) => (l.some((p) => p.b) ? unaf({ type: 'region', loops: [l], af: e.af }).loops[0] : l)); bentMemo.set(L, { key, v }); return v; };
  /* Đối tượng dựng ra từ nét, mũi tên, chữ: trong tham chiếu phóng lệch hoặc lật, AutoCAD hiện đúng ảnh của hình đã dựng (chữ giãn, nghiêng, soi gương theo) */
  const MADE = new Set(['dim', 'mleader', 'fcf', 'tblock']);
  function made(e) {
    const d = CAD.curDoc, P = e.type === 'mleader' && CAD.Leader && CAD.Leader.parts(e, d), own = {}; for (const k of ['lts', 'zr', 'tz', 'z3', 'clipP', 'bk']) if (e[k] !== undefined) own[k] = e[k];
    const L = P ? P.flatMap((x) => (x.type === 'dim' ? E.explode(x, d) : [Object.assign({}, x)])) : E.explode(e, d); return L && L.map((x) => { delete x.id; return Object.assign(x, own); });
  }
  /** Phá vỡ tham chiếu phóng lệch: kích thước dựng lại theo các điểm đã biến đổi, cỡ chữ và mũi tên như cũ (AutoCAD) */
  function dimAt(e, m) {
    delete e.bg; delete e.bsig; let q = null; const T = (p) => CAD.M.apply(m, p);
    if (e.c && e.r) { if (e.dt === 'angular') q = G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 3, e.r); else if (e.tp) q = G.add(e.c, G.mul(G.norm(G.sub(e.tp, e.c)), e.r)); if (q) q = T(q); }
    E.transform(e, m); if (q) e.r = G.dist(e.c, q); return e;
  }
  /** Hình của đối tượng e trong một khối qua ma trận m, dạng danh sách (e là bản sao nông). parts: phá vỡ như AutoCAD (đa tuyến có cung → đoạn thẳng, cung elip, bỏ bề rộng) */
  function image(e, m, parts) {
    const U = uneven(m); if (!parts && MADE.has(e.type) && (U || CAD.M.det(m) < 0)) { const L = made(e); if (L) return L.flatMap((x) => image(x, m)); }
    const mirD = (x, w) => E.mirror(x, w, CAD.curDoc); if (!U) return [parts ? mirD(e, m) : E.place(e, m)]; if (parts && e.type === 'dim') return [dimAt(e, m)]; const k = Math.sqrt(Math.abs(CAD.M.det(m)));
    if (parts && e.type === 'text') { affine(e, m, true); if (!e.sk) return [e]; if (!(e.mt && CAD.MText && CAD.MText.of(e)) && E.textLines(e).length < 2) return [E.unsk(e)]; return E.explode(e).map((x) => (e.zr ? Object.assign(x, { zr: e.zr }) : x)); }
    if (!bowed(e)) return [parts && e.type === 'hatch' ? mirD(e, m) : affine(e, m, true)]; if (e.type !== 'pline') return [bend(e, m, parts ? mirD : E.place)];
    const { pts, closed, crv, zv, ...o } = e, n = pts.length; if (!parts && E.PW.has(e)) return [Object.assign(o, { pts: bendLoop(pts, closed, m, k), closed })];
    const out = []; let run = null; const flush = () => { if (run) out.push(parts || run.length > 2 ? { ...o, closed: false, pts: run } : { ...o, type: 'line', p1: { x: run[0].x, y: run[0].y }, p2: { x: run[1].x, y: run[1].y } }); run = null; };
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const p = pts[i], q = pts[(i + 1) % n]; if (G.dist(p, q) < 1e-12) continue; const a = CAD.M.apply(m, p), z = CAD.M.apply(m, q);
      if (p.b) { flush(); const A = bow(p, q, p.b); out.push(affine({ ...o, type: 'arc', c: A.c, r: A.r, a1: G.normAng(A.s > 0 ? A.a : A.a + A.s), a2: G.normAng(A.s > 0 ? A.a + A.s : A.a) }, m)); }
      else if (parts) out.push({ ...o, type: 'line', p1: a, p2: z }); else { if (!run) run = [{ x: a.x, y: a.y, b: 0 }]; run.push({ x: z.x, y: z.y, b: 0 }); }
    }
    flush(); if (parts) for (const x of out) delete x.bk; return out;
  }
  Object.assign(CV, { uneven, affine, affineRT, image, afParts, unaf, bentLoops, linOf, unlin });
  Object.assign(CV, { eZr, eFrom3, eTo3, eCutZ, ocs }); CV.asCircle = asCircle; CAD.Curves = CV;
})(globalThis.CAD = globalThis.CAD || {});
