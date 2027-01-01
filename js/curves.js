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
  /** Điểm gần nhất trên elip */
  function eClosest(e, p) { const R = call(item([1, p.x, p.y], e), 'cur_run'); if (R.length) return { t: R[0], pt: { x: R[1], y: R[2] } }; const t = eParam(e, p); return { t, pt: ePt(e, t) }; }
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
  /** Dây cung của spline cách p không quá r (loại nhanh theo khung bao từng nhóm 64 dây; fixed: đối tượng không bị sửa, khỏi so khoá; only: chỉ cần khoảng cách và dây gần nhất) → { d, segs } */
  function nearSegs(e, p, r, fixed, only) {
    const c = fixed && tessCache.get(e), v = c ? c.v : sSamples(e), P = v.pts, n = P.length - 1, K = 64;
    if (!v.bx) { const B = v.bx = new Float64Array(4 * Math.ceil(n / K)); for (let i = 0, o = 0; i < n; i += K, o += 4) { const b = G.bboxEmpty(); for (let j = i; j <= Math.min(n, i + K); j++) G.bboxAdd(b, P[j]); B[o] = b.minx; B[o + 1] = b.miny; B[o + 2] = b.maxx; B[o + 3] = b.maxy; } }
    let d = Infinity, m = -1; const segs = [], B = v.bx;
    for (let i = 0, o = 0; i < n; i += K, o += 4) {
      if (p.x < B[o] - r || p.x > B[o + 2] + r || p.y < B[o + 1] - r || p.y > B[o + 3] + r) continue;
      if (only && Math.hypot(Math.max(B[o] - p.x, 0, p.x - B[o + 2]), Math.max(B[o + 1] - p.y, 0, p.y - B[o + 3])) >= d) continue;
      for (let j = i; j < Math.min(n, i + K); j++) { const q = G.distToSeg(p, P[j], P[j + 1]); if (q <= r) { if (q < d) { d = q; m = j; } if (!only && !G.eq(P[j], P[j + 1], 1e-12)) segs.push({ k: 'L', a: P[j], b: P[j + 1] }); } }
    }
    if (only && m >= 0) segs.push({ k: 'L', a: P[m], b: P[m + 1] });
    return { d, segs };
  }
  /* ---- Thuật toán spline bằng Rust (rust/glkern/src/spl.rs) ---- */
  /** Gói spline vào L */
  function pack(L, s) { L.push(s.deg, s.knots.length); for (const x of s.knots) L.push(x); packPts(L, s.ctrl); const w = s.w || []; L.push(w.length); for (const x of w) L.push(x); return L; }
  const packPts = (L, P) => { L.push(P.length); for (const q of P) L.push(q.x, q.y); return L; }, tan = (t) => (t ? [1, t.x, t.y] : [0, 0, 0]);
  /** Chạy với các số L → bản chép vùng xuất (rỗng: không làm được, hoặc WebAssembly chưa nạp) */
  function call(L, fn = 'spl_run') { const g = CAD.GL && CAD.GL.GLK, X = g && g.ex; if (!X || !X[fn]) return []; const at = X.glk_inp(L.length); new Float64Array(X.memory.buffer, at, L.length).set(L); const m = X[fn](); return new Float64Array(X.memory.buffer, X.glk_out(), m).slice(); }
  /** Đọc spline ở R[i] → { s, i: chỗ kế tiếp } */
  function unpack(R, i) { const s = { deg: R[i++] }, arr = () => { const n = R[i++]; return Array.from(R.subarray(i, (i += n))); }; s.knots = arr(); const P = pts2(R, i); s.ctrl = P.p; i = P.i; const w = arr(); if (w.length) s.w = w; return { s, i }; }
  function pts2(R, i) { const p = new Array(R[i++]); for (let k = 0; k < p.length; k++, i += 2) p[k] = { x: R[i], y: R[i + 1] }; return { p, i }; }
  /** Gói một đường vào L: 0 đoạn thẳng (p1, p2: cạnh của đa tuyến), 1 tròn / cung, 2 elip, 3 spline */
  function item(L, e, p1, p2) {
    if (e.type === 'line' || p1) { const a = p1 || e.p1, b = p2 || e.p2; L.push(0, a.x, a.y, b.x, b.y); return L; }
    if (e.type === 'circle' || e.type === 'arc') { const f = e.type === 'circle'; L.push(1, e.c.x, e.c.y, e.r, f ? 0 : e.a1, f ? TAU : G.sweep(e.a1, e.a2), f ? 1 : 0); return L; }
    if (e.type === 'ellipse') { const A = eAxes(e), f = eFull(e); L.push(2, e.c.x, e.c.y, A.u.x, A.u.y, A.a, A.b, f ? 0 : e.t1, f ? TAU : eSweep(e), f ? 1 : 0); return L; }
    L.push(3, e.closed ? 1 : 0); return pack(L, e);
  }
  const cur = (L) => call(L, 'cur_run'), curSp = (L) => { const R = cur(L); return R.length ? unpack(R, 0).s : null; };
  /** Kết quả dạng một spline, kèm closed và các điểm đi qua nếu có; null: không làm được */
  function spl(L) { const R = call(L); if (!R.length) return null; const { s, i } = unpack(R, 0); if (R[i]) s.closed = true; const f = pts2(R, i + 1).p; if (f.length) s.fit = f; return s; }
  /** Tham số gần điểm p nhất */
  const sParam = (s, p) => { const R = call(pack([1, p.x, p.y], s)); return R.length ? R[0] : sDom(s)[0]; };
  /** Spline bậc ≤ 3 đi qua các điểm (nội suy toàn cục, tham số theo căn dây cung). closed → spline tuần hoàn kín */
  function fitSpline(fit, closed) { const s = spl(packPts([6, closed ? 1 : 0], fit)); if (s && s.closed) s.periodic = true; return s; }
  /** Spline bậc 3 đi qua các điểm theo cách AutoCAD dựng spline "Fit": nút theo dây cung (mode 1 căn dây cung, 2 đều),
   *  mỗi đầu có tiếp tuyến cho trước thì khớp tiếp tuyến, không thì điều kiện tự nhiên (đạo hàm bậc hai bằng 0). */
  const fitTangents = (fit, t0, t1, mode = 0) => spl(packPts([7, mode, 0, ...tan(t0), ...tan(t1)], fit));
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
  function insertKnot(s, u) { const r = spl(pack([3, u], s)); return r && Object.assign({}, s, r); }
  /** Đoạn con [u0, u1] (u0 < u1, trong miền), kẹp hai đầu; số nút lệch thì nội suy lại qua điểm mẫu */
  const subCurve = (s, u0, u1) => spl(pack([2, u0, u1], s));
  /** Nối hai spline kẹp cùng bậc (A cuối = B đầu) */
  const joinSplines = (A, B) => spl(pack(pack([5], A), B));
  /** Nâng bậc thêm 1 (hình không đổi) */
  const elevate = (s) => spl(pack([4], s));
  /** Bỏ nút thừa, bậc thừa, trọng số thừa (hình, tham số không đổi); null: không có gì để dọn */
  const tidy = (s, tol) => spl(pack([9, tol], s));
  const sLen = (s) => { const { pts } = sSamples(s); let L = 0; for (let i = 1; i < pts.length; i++) L += G.dist(pts[i - 1], pts[i]); return L; };
  const sClosedGeom = (s) => { const [u0, u1] = sDom(s); return !!s.closed || G.eq(sPt(s, u0), sPt(s, u1), 1e-9); };
  /** Spline "Fit" dựng như AutoCAD: qua các điểm, tiếp tuyến đầu/cuối tuỳ chọn (o.t0, o.t1), o.kp cách chia tham số (0 dây cung, 1 căn dây cung, 2 đều), o.closed.
   *  Kín mà không cho tiếp tuyến: lấy hướng của đường cong tuần hoàn (đạo hàm bậc hai liền tại chỗ khép), như AutoCAD. */
  function fitAcad(fit, o = {}) {
    const kp = o.kp | 0, r = spl(packPts([7, kp, o.closed ? 1 : 0, ...tan(o.t0), ...tan(o.t1)], fit)); if (!r) return null;
    r.kp = kp; if (o.t0) r.t0 = G.norm(o.t0); if (o.t1) r.t1 = G.norm(o.t1); return r;
  }
  const dropFit = (s) => { for (const k of ['fit', 't0', 't1', 'kp']) delete s[k]; return s; };
  /** Đảo chiều spline: hình không đổi */
  function reverseSpline(s) {
    const a = s.knots[0], b = s.knots[s.knots.length - 1]; s.knots = s.knots.map((x) => a + b - x).reverse(); s.ctrl = s.ctrl.slice().reverse(); if (s.w) s.w = s.w.slice().reverse();
    if (s.fit) s.fit = s.closed ? [s.fit[0], ...s.fit.slice(1).reverse()] : s.fit.slice().reverse();
    const t0 = s.t0, t1 = s.t1; delete s.t0; delete s.t1; if (t1) s.t0 = { x: -t1.x, y: -t1.y }; if (t0) s.t1 = { x: -t0.x, y: -t0.y }; return s;
  }
  /** Kéo dài spline hở thêm một đoạn thẳng theo tiếp tuyến tới điểm T (end: ở đầu cuối), như AutoCAD */
  function extendSpline(s, T, end) { if (s.periodic) return null; const r = curSp(pack([8, end ? 1 : 0, T.x, T.y], s)); if (!r) return null; const c = dropFit(E.clone(s)); delete c.w; return Object.assign(c, r); }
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
  /** Nguyên thủy L / A / C hoặc đối tượng → đối tượng */
  const ofPrim = (Q) => (Q.type ? Q : Q.k === 'L' ? { type: 'line', p1: Q.a, p2: Q.b } : { type: 'circle', c: Q.c, r: Q.r }), sizeOf = (e) => { const b = E.bbox(e); return Math.max(b.maxx - b.minx, b.maxy - b.miny, 1e-9); };
  /** Tinh chỉnh giao điểm gần đúng p giữa đường cong e và nguyên thủy Q (chiếu luân phiên) */
  CV.refineInt = (e, Q, p) => { const R = cur(item(item([3, p.x, p.y, sizeOf(e)], e), ofPrim(Q))); return R.length ? { x: R[0], y: R[1] } : p; };

  /* ---------- Cắt xén (OFFSET: crvoffset.js) ---------- */
  /** TRIM: các mảnh còn lại sau khi bỏ đoạn chứa điểm chọn (null = không cắt được) */
  CV.trim = (e, cuts, pick) => { const f = CV.trimmer(e, cuts), c = f && f(pick); return c && c.rest(); };
  /** Chia đường cong tại các điểm cắt một lần; hàm trả về nhận điểm chọn → { key: đoạn đang chỉ, rest(): các mảnh còn lại, cut(): phần bị bỏ } | null */
  CV.trimmer = (e, cuts) => {
    const clean = (o) => { delete o.id; return o; }, whole = { key: 'all', rest: () => [], cut: () => clean(E.clone(e)) };
    if (e.type === 'ellipse') {
      const sw = eSweep(e); const full = eFull(e);
      const ts = [...new Set(cuts.map((p) => eRel(e, eParam(e, p))).filter((t) => full || (t > 1e-9 && t < sw - 1e-9)).map((t) => t.toFixed(12)))].map(Number).sort((a, b) => a - b);
      const part = (o) => clean(Object.assign(E.clone(e), o)), at = (t) => G.normAng(e.t1 + t);
      return (pick) => {
        const tp = eRel(e, eClosest(e, pick).t);
        if (full) {
          if (ts.length < 2) return ts.length === 0 ? whole : null;
          let i = ts.findIndex((t) => t > tp); if (i < 0) i = 0; const nx = ts[i], pv = ts[(i - 1 + ts.length) % ts.length];
          return { key: 'c' + i, rest: () => [part({ t1: at(nx), t2: at(pv) })], cut: () => part({ t1: at(pv), t2: at(nx) }) };
        }
        let lo = 0, hi = sw; for (const t of ts) { if (t < tp) lo = t; else { hi = t; break; } }
        return { key: lo + '|' + hi, rest: () => [...(lo > 0 ? [part({ t2: at(lo) })] : []), ...(hi < sw ? [part({ t1: at(hi) })] : [])], cut: () => part({ t1: lo > 0 ? at(lo) : e.t1, t2: hi < sw ? at(hi) : e.t2 }) };
      };
    }
    if (e.type === 'spline') {
      const [u0, u1] = sDom(e); const closed = sClosedGeom(e); const eps = (u1 - u0) * 1e-9;
      const us = [...new Set(cuts.map((p) => sParam(e, p)).filter((u) => closed || (u > u0 + eps && u < u1 - eps)).map((u) => u.toFixed(12)))].map(Number).sort((a, b) => a - b);
      const props = (o) => clean(Object.assign({ type: 'spline', layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...CAD.E.trp(e) }, e.lts ? { lts: e.lts } : {}, o));
      const from = (a, b) => { if (a < b) return props(subCurve(e, a, b)); const A = subCurve(e, a, u1), B = subCurve(e, u0, b); return props((A && B && joinSplines(A, B)) || A || B); }; // đường kín: từ a tới b, có thể đi qua chỗ nối
      return (pick) => {
        const up = sParam(e, pick);
        if (closed) {
          if (us.length < 2) return us.length === 0 ? whole : null;
          let i = us.findIndex((u) => u > up); if (i < 0) i = 0; const a = us[i], b = us[(i - 1 + us.length) % us.length];
          return { key: 'c' + i, rest: () => [from(a, b)], cut: () => from(b, a) };
        }
        let lo = u0, hi = u1; for (const u of us) { if (u < up) lo = u; else { hi = u; break; } }
        const L = lo > u0 + eps, H = hi < u1 - eps;
        return { key: lo + '|' + hi, rest: () => [...(L ? [props(subCurve(e, u0, lo))] : []), ...(H ? [props(subCurve(e, hi, u1))] : [])], cut: () => (L || H ? props(subCurve(e, lo, hi)) : whole.cut()) };
      };
    }
    return null;
  };

  /* ================= ĐA TUYẾN LÀM CONG (PEDIT Fit / Spline) =================
     e.crv = { k: 'fit' | 'spl', t: 5 | 6 (bậc 2 / 3), n: số đoạn mỗi nhịp, pts: khung gốc }: pts của đa tuyến là hình đã dựng từ khung.
     Hình bị sửa bằng lệnh khác thì khung không còn khớp và bị bỏ qua (frameOf trả null). */
  const PW = () => E.PW;
  const dedup = (P, closed) => { const o = P.filter((q, i) => i === 0 || !G.eq(q, P[i - 1], 1e-12)); if (closed && o.length > 1 && G.eq(o[0], o[o.length - 1], 1e-12)) o.pop(); return o; };
  /** PEDIT Fit: mỗi cạnh thành hai cung nối trơn, đi qua mọi đỉnh. ex = 1 ở đỉnh thêm */
  function fitPline(P0, closed) {
    const P = dedup(P0, closed), L = [11, closed ? 1 : 0, P.length], out = []; for (const p of P) L.push(p.x, p.y, typeof p.tn === 'number' ? p.tn : NaN); const R = cur(L); if (!R.length) return null;
    P.forEach((a, i) => { const [s, w] = PW().of(a), v = { x: a.x, y: a.y, b: 0 }, k = 5 * i, mw = (s + w) / 2; if (typeof a.tn === 'number') v.tn = a.tn; if (!R[k]) { out.push(PW().set(v, s, w)); return; }
      v.b = R[k + 3]; out.push(PW().set(v, s, mw), PW().set({ x: R[k + 1], y: R[k + 2], b: R[k + 4], ex: 1 }, mw, w)); });
    return out;
  }
  /** PEDIT Spline: đường B-spline đều theo khung, chia mỗi nhịp thành n đoạn thẳng */
  function splPline(P0, closed, t = 6, n = 8) {
    const m = P0.length, R = cur(packPts([12, closed ? 1 : 0, t === 5 ? 2 : 3, n], P0)); if (!R.length) return null; const pts = pts2(R, 0).p;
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
  /** Giao điểm chính xác của đường e với Q (đối tượng hoặc nguyên thủy L/A/C), xuất phát từ giao điểm dây cung p; không hội tụ gần p thì trả lại p */
  function exact(e, Q, p) { const R = cur(item(item([2, p.x, p.y, sizeOf(e), Q.type ? 1 : 0], e), ofPrim(Q))); return R.length ? { x: R[0], y: R[1] } : p; }
  /** Phần kéo dài của spline cho tới khi ra xa đầu mút hơn R (spline bậc 2, tham số h) */
  function tailSpline(s, end, R) { const r = curSp(pack([6, end ? 1 : 0, R], s)); return r && Object.assign({ type: 'spline' }, r); }
  /** Spline kéo dài thêm h (tham số) ở một đầu */
  function growSpline(s, end, h) { const r = curSp(pack([7, end ? 1 : 0, h], s)); if (!r) return null; const c = dropFit(E.clone(s)); delete c.w; delete c.periodic; return Object.assign(c, r); }
  /** FILLET, CHAMFER giữa hai đường bất kỳ: a, b: { e, pt, p1?, p2? } (p1, p2: cạnh thẳng của đa tuyến) → vùng xuất */
  function corner(op, a, b, d1, d2) {
    const bx = [a, b].reduce((q, o) => { const c = o.p1 ? { minx: Math.min(o.p1.x, o.p2.x), miny: Math.min(o.p1.y, o.p2.y), maxx: Math.max(o.p1.x, o.p2.x), maxy: Math.max(o.p1.y, o.p2.y) } : E.bbox(o.e); return G.bboxUnion(q, c); }, G.bboxEmpty());
    const R = cur(item(item([op, a.pt.x, a.pt.y, b.pt.x, b.pt.y, Math.hypot(bx.maxx - bx.minx, bx.maxy - bx.miny), d1, d2], a.e, a.p1, a.p2), b.e, b.p1, b.p2)); if (!R.length) return null; if (R[0] === 2) return 'LONG';
    const k = (i) => Object.assign({ dir: R[i], ext: R[i + 4] }, R[i + 1] ? { a: R[i + 2], b: R[i + 3] } : {}, R[i + 5] ? { far: 1 } : {}); return { T1: { x: R[1], y: R[2] }, T2: { x: R[3], y: R[4] }, arc: R[5] ? { type: 'arc', c: { x: R[6], y: R[7] }, r: d1, a1: R[8], a2: R[9] } : null, k1: k(10), k2: k(16) };
  }
  /** Cung bo tiếp xúc với cả hai đường: { T1, T2, arc, k1, k2 } hoặc null. k: phần giữ lại (dir chiều đi vào, [a, b] miền còn lại, ext độ kéo dài) */
  const filletCurves = (a, b, R) => corner(4, a, b, R, 0);
  /** Góc là giao điểm, khoảng vát đo theo chiều dài đường (như AutoCAD). null: không có giao, 'LONG': khoảng vát dài hơn đường */
  const chamferCurves = (a, b, d1, d2) => corner(5, a, b, d1, d2);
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
  /** OVERKILL: các spline nằm trên cùng một đường. L: [{ s, key: số, fix }]; end = 2: chỉ ghép các spline tự do nối tiếp nhau khác tham số → { over, del: [chỉ số], set: [[chỉ số, spline mới]] } */
  function uniteAll(L, tol, part, end) {
    const N = [8, tol, part ? 1 : 0, +end, L.length]; for (const x of L) { N.push(x.key, x.fix ? 1 : 0); pack(N, x.s); } const R = call(N), out = { over: R[0] || 0, del: [], set: [] }; let i = 2;
    for (let k = R[1] || 0; k--;) { const j = R[i++]; if (!R[i++]) { out.del.push(j); continue; } const u = unpack(R, i); i = u.i; out.set.push([j, u.s]); } return out;
  }
  /** Gói đường hở e thành các mảnh nối tiếp để dựng NURBS; false: không phải đường hở */
  function pieces(L, e) {
    if (e.type === 'pline') {
      const at = L.length; L.push(0); for (let i = 0; i + 1 < e.pts.length; i++) { const a = e.pts[i], b = e.pts[i + 1]; if (G.eq(a, b, 1e-12)) continue; const g = a.b ? E.explode({ type: 'pline', pts: [{ x: a.x, y: a.y, b: a.b }, { x: b.x, y: b.y, b: 0 }], closed: false })[0] : null; if (g && g.type === 'arc') item(L, g); else item(L, e, a, b); L.push(1, a.x, a.y, 1e-9 + 1e-9 * G.dist(a, b)); L[at]++; } return L[at] > 0;
    }
    if (e.type !== 'line' && e.type !== 'arc' && !isCurve(e)) return false; L.push(1); const at = L.length; item(L, e); if (e.type === 'ellipse') L[at + 7] = e.t1; L.push(0, 0, 0, 0); return true; // elip khép đủ vòng: vẫn bắt đầu từ t1
  }
  /** Đường hở bất kỳ → NURBS cùng hình, bậc ≥ 3 */
  function toNurbs(e) { const L = [10, 0, 1, 0]; return pieces(L, e) ? curSp(L) : null; }
  /** Nối các đường liền nhau thành một spline; L: [{ e, rev }] theo thứ tự */
  function joinToSpline(L) { const N = [10, 1, L.length]; for (const { e, rev } of L) { N.push(rev ? 1 : 0); if (!pieces(N, e)) return null; } const r = curSp(N); return r && Object.assign({ type: 'spline' }, r); }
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
  function sD12(s, u) { const R = cur(pack([9, u], s)); return [{ x: R[0], y: R[1] }, { x: R[2], y: R[3] }]; }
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
    const N = [13, mode !== 'add' ? 1 : 0, mode !== 'ext' ? 1 : 0, Math.max(0, fuzz || 0), eps, L.length], W = PW(); for (const x of L) { N.push(x.pts.length); for (const p of x.pts) N.push(p.x, p.y, p.b || 0, ...W.of(p)); }
    const R = cur(N), out = []; let i = 1; for (let k = R[0] || 0; k--;) { const o = { i: R[i++], pts: [], closed: !!R[i++], from: [] }; for (let n = R[i++]; n--;) o.from.push(R[i++]); for (let n = R[i++]; n--; i += 5) o.pts.push(W.set({ x: R[i], y: R[i + 1], b: R[i + 2] }, R[i + 3], R[i + 4])); out.push(o); } return out;
  }
  Object.assign(CV, { elevate, toNurbs, joinToSpline, endsOf, chains, mergeSame, endInfo, blend, joinPlines, sD12 });
  Object.assign(CV, { packItem: item, sizeOf, uniteAll, tidy, exact, tailSpline, growSpline, filletCurves, chamferCurves, applyKeep, fitAcad, reverseSpline, dropFit, extendSpline, fitPline, splPline, frameOf, heavyVerts, setCurve, editFrame });
  Object.assign(CV, { nearSegs, kern: call, ePt, eParam, ePts, eEnds, eClosest, eTransform, eBBox, eFull, eSweep, eAxes, sPt, sDom, sSamples, sParam, fitSpline, fitTangents, cvSpline, insertKnot, subSpline: subCurve, joinSplines, refit, sClosedGeom, sLen, eLen, fitAcad, curvePts, isCurve });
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
  /** Các vòng đỉnh có cung ([đỉnh, kín?]…) qua phép phóng lệch m: mỗi cung chia nhỏ thành các cung tròn đi qua đúng elip (rust/glkern/src/aff.rs); k: hệ số bề rộng */
  function bendLoops(S, m, k) {
    const L = [...m.slice(0, 6), k], W = PW(); for (const [P, closed] of S) { L.push(closed ? 1 : 0, P.length); for (const p of P) L.push(p.x, p.y, p.b || 0, ...W.of(p)); }
    const R = call(L, 'aff_run'); if (!R.length && S.length) throw new Error('WebAssembly: glkern'); let i = 0;
    return S.map(([P]) => { const o = new Array(R[i++]); for (let j = 0; j < o.length; j++, i += 6) { const f = P[R[i]].f, q = { x: R[i + 1], y: R[i + 2], b: R[i + 3] }; if (f != null) q.f = f; o[j] = W.set(q, R[i + 4], R[i + 5]); } return o; });
  }
  /** Đối tượng có cạnh cong ghi bằng độ khum */
  const bowed = (e) => (e.type === 'pline' ? e.pts.some((p, i) => p.b && (e.closed || i < e.pts.length - 1)) : (e.type === 'hatch' || e.type === 'region') && !!e.loops && e.loops.some((l) => l.some((p) => p.b)));
  /** Phép phóng lệch m với đa tuyến, mặt cắt, vùng có cung: vẫn là một đối tượng, cung chia nhỏ (sửa tại chỗ) */
  function bend(e, m, put = E.transform) {
    if (e.type === 'region' && !e.bare) { const r = E.regionAffine(E.clone(e), m); put(e, m); delete e.cu; e.loops = r.loops; if (r.cu) e.cu = r.cu; return e; } // vùng: cung tròn thành cung elip thật
    const k = Math.sqrt(Math.abs(CAD.M.det(m))), P = bendLoops(e.type === 'pline' ? [[e.pts, e.closed]] : e.loops.map((l) => [l, true]), m, k); if (e.type === 'pline') { delete e.crv; delete e.zv; } put(e, m); if (e.type === 'pline') e.pts = P[0]; else e.loops = P; return e;
  }
  /* Đang REFEDIT tham chiếu phóng lệch: e.af = phần tuyến tính của ma trận khối → bản vẽ. Các hàm dưới cho hình thật (cung elip) của đối tượng đó */
  const linOf = (e) => [...e.af, 0, 0], unlin = (e) => { const { af, ...o } = e; return E.transform(o, CAD.Blocks.minv(linOf(e))); };
  const afParts = (e, parts) => image(unlin(e), linOf(e), parts);
  /** Bỏ e.af: cung chia nhỏ thành hình thật (đưa đối tượng ra khỏi phiên sửa) */
  const unaf = (e) => (e.af ? bend(unlin(e), linOf(e)) : e);
  const bentMemo = new WeakMap(), bentLoops = (e, L) => { if (!e.af || !L) return L; const c = bentMemo.get(L), key = e.af.join(); if (c && c.key === key) return c.v; const m = linOf(e), v = L.map((l) => (l.some((p) => p.b) ? unaf({ type: 'region', bare: 1, loops: [l], af: e.af }).loops[0] : l)); bentMemo.set(L, { key, v }); return v; };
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
    const { pts, closed, crv, zv, o3, ...o } = e, n = pts.length; if (!parts && E.PW.has(e)) return [Object.assign(o, { pts: bendLoops([[pts, closed]], m, k)[0], closed })];
    const out = []; let run = null; const flush = () => { if (run) out.push(parts || run.length > 2 ? { ...o, closed: false, pts: run } : { ...o, type: 'line', p1: { x: run[0].x, y: run[0].y }, p2: { x: run[1].x, y: run[1].y } }); run = null; };
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const p = pts[i], q = pts[(i + 1) % n]; if (G.dist(p, q) < 1e-12) continue; const a = CAD.M.apply(m, p), z = CAD.M.apply(m, q);
      if (p.b) { flush(); const A = bow(p, q, p.b); out.push(affine({ ...o, type: 'arc', c: A.c, r: A.r, a1: G.normAng(A.s > 0 ? A.a : A.a + A.s), a2: G.normAng(A.s > 0 ? A.a + A.s : A.a) }, m)); }
      else if (parts) out.push({ ...o, type: 'line', p1: a, p2: z }); else { if (!run) run = [{ x: a.x, y: a.y, b: 0 }]; run.push({ x: z.x, y: z.y, b: 0 }); }
    }
    flush(); if (parts) for (const x of out) delete x.bk; return out;
  }
  /* ---------- Chữ, khối, đa tuyến trên mặt phẳng nghiêng: bản vẽ giữ hình chiếu xuống mặt bằng; e.o3 đủ để dựng lại mặt phẳng khi ghi tệp ----------
     Phần tuyến tính của hình chiếu là [X | Y]: hai trục vuông góc trong không gian, tỉ lệ độ dài 1 : k. Từ đó suy ra cao độ của X, Y (hai nghiệm đối xứng qua mặt bằng),
     nên dời, xoay, phóng, lật đối tượng thì mặt phẳng đi theo mà không phải sửa e.o3. o3 = { s: dấu cao độ của X (X nằm ngang: của Y), k }.
     Tham chiếu khối mang thêm e.sh: nghiêng trục Y theo trục X (hình chiếu không còn vuông góc), f: 1 khi tệp gốc ghi tỉ lệ soi gương (giữ cách ghi: AutoCAD in chữ trong khối soi gương khác chữ lật mặt). Đa tuyến: thêm P (đỉnh gốc: x, y, độ khum, hai bề rộng), L (đỉnh đang vẽ, hệ gốc), c: kín.
     (Viết bằng JS: vài phép nhân cho mỗi đối tượng, gọi ngay trên đối tượng JS) */
  const NZ = 1e-6; // mặt phẳng đứng: nghiêng đi một chút, hình chiếu gần như đoạn thẳng nhưng phép biến đổi vẫn nghịch đảo được
  const mul4 = (m, a) => [m[0] * a[0] + m[2] * a[1], m[1] * a[0] + m[3] * a[1], m[0] * a[2] + m[2] * a[3], m[1] * a[2] + m[3] * a[3]], dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  /** Pháp tuyến nghiêng của bản ghi (mã 210) hay null; mặt phẳng đứng được nghiêng đi NZ */
  function frame3(n) { const L = Math.hypot(n.x, n.y, n.z); if (!(L > 0) || !(Math.hypot(n.x, n.y) > 1e-7 * L)) return null; if (Math.abs(n.z) < NZ * L) n = { x: n.x, y: n.y, z: (n.z < 0 ? -NZ : NZ) * L }; const O = ocs(n); O.m = [O.ax.x, O.ax.y, O.ay.x, O.ay.y]; return O; }
  /** Phần tuyến tính của tham chiếu khối, chữ: gốc → bản vẽ */
  const linOf3 = (e) => { const c = Math.cos(e.rot || 0), s = Math.sin(e.rot || 0); if (e.type === 'insert') { const x = e.sx == null ? 1 : e.sx, y = e.sy == null ? 1 : e.sy, h = e.sh || 0; return [x * c, x * s, y * (h * c - s), y * (h * s + c)]; } const [a, b] = e.sk || [1, 0]; return [a * c, a * s, b * c - s, b * s + c]; };
  /** Đặt tỉ lệ, góc, độ nghiêng của tham chiếu khối theo phần tuyến tính A */
  function setLin(e, A) {
    const neg = e.sx < 0 ? -1 : 1, l = Math.hypot(A[0], A[1]) || 1e-12, c = neg * A[0] / l, s = neg * A[1] / l, y = A[3] * c - A[2] * s; e.sx = neg * l; e.rot = G.normAng(Math.atan2(s, c)); if (e.rot > TAU - 1e-12) e.rot = 0;
    e.sy = y || 1e-12; const h = (A[2] * c + A[3] * s) / e.sy; if (Math.abs(h) > 1e-10) e.sh = h; else delete e.sh; return e;
  }
  /** Mặt phẳng chứa đối tượng, từ phần tuyến tính A của hình chiếu: hệ trục như ocs, thêm m và k0 (độ dài thật của X) */
  function plane(A, o3) {
    const k = (o3 && o3.k) || 1, sg = (o3 && o3.s) || 1, a = A[0] * A[0] + A[1] * A[1], b = A[2] * A[2] + A[3] * A[3], c = A[0] * A[2] + A[1] * A[3], k2 = k * k;
    const t = (b + a * k2 + Math.hypot(b - a * k2, 2 * k * c)) / (2 * k2), e = 1e-12 * t; let x = Math.sqrt(Math.max(0, t - a)), y = Math.sqrt(Math.max(0, k2 * t - b)); if (t - a <= e) x = 0; if (k2 * t - b <= e * k2) y = 0;
    if (x) { x *= sg; if (y) y = Math.abs(y) * (c * x > 0 ? -1 : 1); } else y *= sg;
    const n = { x: A[1] * y - x * A[3], y: x * A[2] - A[0] * y, z: A[0] * A[3] - A[1] * A[2] }, O = frame3(n) || Object.assign(ocs({ x: 0, y: 0, z: n.z < 0 ? -1 : 1 }), { flat: true }); O.m = [O.ax.x, O.ax.y, O.ay.x, O.ay.y]; O.k0 = Math.sqrt(t); return O;
  }
  /** Phép đưa hình trên bản vẽ vào hệ của mặt phẳng O; điểm p (cao độ z) thuộc mặt phẳng. Trả { m, el } */
  function into(O, p, z) { const I = CAD.Blocks.minv([...O.m, 0, 0]), w = { x: p.x, y: p.y, z: z || 0 }, x = dot3(w, O.ax), y = dot3(w, O.ay); return { m: [I[0], I[1], I[2], I[3], x - I[0] * p.x - I[2] * p.y, y - I[1] * p.x - I[3] * p.y], el: dot3(w, O.n) }; }
  /** Cao độ của điểm trên mặt phẳng O đi qua p (cao độ z) */
  const zOn3 = (O, p, z) => (q) => (z || 0) - (O.n.x * (q.x - p.x) + O.n.y * (q.y - p.y)) / O.n.z;
  /** Dấu cho o3 của phần tuyến tính B (hệ của mặt phẳng O) */
  const sign3 = (O, B) => { const x = O.ax.z * B[0] + O.ay.z * B[1], y = O.ax.z * B[2] + O.ay.z * B[3], l = Math.hypot(x, y); return (Math.abs(x) > 1e-7 * l ? x : y) < 0 ? -1 : 1; };
  /** Đọc: đối tượng e vẽ trong hệ của mặt phẳng O ở cao độ el → hình chiếu (sửa tại chỗ hoặc đối tượng mới) */
  function project(e, O, el) {
    const M4 = [...O.m, O.n.x * el, O.n.y * el], z = (p) => O.ax.z * p.x + O.ay.z * p.y + O.n.z * el, T = (p) => CAD.M.apply(M4, p); let zv = null;
    if (e.type === 'insert') { const B = linOf3(e), k = Math.hypot(B[2], B[3]) / (Math.hypot(B[0], B[1]) || 1), s = sign3(O, B), q = z(e.p); e.p = T(e.p); setLin(e, mul4(O.m, B)); e.o3 = { s }; if (B[0] * B[3] < B[1] * B[2]) e.o3.f = 1; if (Math.abs(k - 1) > 1e-9) e.o3.k = k; if (Math.abs(q) > 1e-9) e.zr = [q, q]; return e; }
    if (e.type === 'text') { const s = sign3(O, linOf3(e)), q = z(e.p); E.place(e, M4); e.o3 = { s }; if (Math.abs(q) > 1e-9) e.zr = [q, q]; return e; }
    if (e.type === 'attdef') { E.place(e, M4); return e; }
    if (e.type === 'pline') {
      const W = PW(), P0 = e.pts, wide = E.PW.has(e), k = Math.sqrt(Math.abs(CAD.M.det(M4))), D = bowed(e) ? bendLoops([[P0, e.closed]], [1, 0, 0, 1, 0, 0], 1)[0] : P0.map((p) => W.set({ x: p.x, y: p.y, b: 0 }, ...W.of(p))); const R = bendLoops([[P0, e.closed]], M4, k)[0], dn = O.n.z < 0 ? -1 : 1;
      if (bowed(e) || wide) e.o3 = { s: sign3(O, [1, 0, 0, 1]), c: !!e.closed, P: P0.flatMap((p) => [p.x, p.y, p.b || 0, ...W.of(p)]), L: D.flatMap((p, i) => [p.x, p.y, (R[i].b || 0) * dn, ...W.of(p)]) };
      delete e.crv; e.pts = R; zv = D.map(z); e.zr = [Math.min(...zv), Math.max(...zv)]; if (e.zr[1] - e.zr[0] > 1e-9) e.zv = zv; return e;
    }
    const y = image(e, M4)[0], P = e.type === 'solid' ? e.pts : e.loops ? e.loops.flat() : []; if (P.length) { let lo = Infinity, hi = -Infinity; for (const p of P) { const v = z(p); if (v < lo) lo = v; if (v > hi) hi = v; } y.zr = [lo, hi]; } return y;
  }
  /** Ghi: đối tượng có e.o3 → { e: hình trong hệ của mặt phẳng, el, n }; null: hình đã sửa khác bản gốc hoặc nằm ngang (ghi hình chiếu). z: cao độ điểm đặt */
  function lift(e, z) {
    if (e.type === 'pline') return liftPl(e, z); if (!e.o3 && !e.sh) return null; let O = plane(linOf3(e), e.o3); if (O.flat) return null; if (e.o3 && e.o3.f) O = frame3({ x: -O.n.x, y: -O.n.y, z: -O.n.z }); const Q = into(O, e.p, z), y = Object.assign({}, e); delete y.o3;
    if (e.type === 'insert') { const B = mul4(Q.m, linOf3(e)); y.sx = e.sx < 0 && e.o3 && e.o3.f ? -1 : 1; setLin(y, B); delete y.sh; y.p = CAD.M.apply(Q.m, e.p); } else { E.place(y, Q.m); if (y.sk && Math.abs(y.sk[0] - 1) < 1e-6 && Math.abs(y.sk[1]) < 1e-6) delete y.sk; } return { e: y, el: Q.el, n: O.n, O };
  }
  function liftPl(e, z) {
    const o = e.o3; if (!o || !o.L || !!e.closed !== o.c || e.crv) return null; const L = o.L, P = e.pts, n = P.length, W = PW(); if (L.length !== n * 5 || n < 2) return null; const at = (i) => ({ x: L[i * 5], y: L[i * 5 + 1] }), a = at(0);
    let i1 = 0, d1 = 0, i2 = 0, d2 = 0; for (let i = 1; i < n; i++) { const d = G.dist(a, at(i)); if (d > d1) { d1 = d; i1 = i; } } const u = G.sub(at(i1), a); for (let i = 1; i < n; i++) { const d = Math.abs(G.cross(u, G.sub(at(i), a))); if (d > d2) { d2 = d; i2 = i; } } if (!(d2 > 1e-9 * d1 * d1)) return null;
    const v = G.sub(at(i2), a), D = G.cross(u, v), U = G.sub(P[i1], P[0]), V = G.sub(P[i2], P[0]), A = [(U.x * v.y - V.x * u.y) / D, (U.y * v.y - V.y * u.y) / D, (V.x * u.x - U.x * v.x) / D, (V.y * u.x - U.y * v.x) / D];
    const det = A[0] * A[3] - A[1] * A[2], k = Math.sqrt(Math.abs(det)), sg = det < 0 ? -1 : 1, tol = 1e-7 * Math.hypot(...A) * d1 + 1e-12 * (Math.abs(P[0].x) + Math.abs(P[0].y));
    for (let i = 0; i < n; i++) { const x = L[i * 5] - a.x, y = L[i * 5 + 1] - a.y, p = P[i], w = W.of(p); if (Math.abs(P[0].x + A[0] * x + A[2] * y - p.x) > tol || Math.abs(P[0].y + A[1] * x + A[3] * y - p.y) > tol || Math.abs(L[i * 5 + 2] * sg - (p.b || 0)) > 1e-7 || Math.abs(L[i * 5 + 3] * k - w[0]) > 1e-7 * (1 + w[0]) || Math.abs(L[i * 5 + 4] * k - w[1]) > 1e-7 * (1 + w[1])) return null; }
    const O = plane(A, o); if (O.flat) return null; const Q = into(O, P[0], z), B = mul4(Q.m, A), p0 = CAD.M.apply(Q.m, P[0]), pts = []; for (let i = 0; i < o.P.length; i += 5) { const x = o.P[i] - a.x, y = o.P[i + 1] - a.y; pts.push(W.set({ x: p0.x + B[0] * x + B[2] * y, y: p0.y + B[1] * x + B[3] * y, b: o.P[i + 2] }, o.P[i + 3] * O.k0, o.P[i + 4] * O.k0)); }
    const y = Object.assign({}, e, { pts }); delete y.o3; delete y.zv; return { e: y, el: Q.el, n: O.n, O };
  }
  /** Cao độ của y dạng hàm bậc nhất [z, theo x, theo y] trên hình chiếu */
  const pzOf = (y) => {
    if (y.pz) return y.pz; if (y.type === 'ellipse' && y.tz) { const q = eAxes(y), [h, a, b] = y.tz, gx = a / q.a * q.u.x + b / q.b * q.v.x, gy = a / q.a * q.u.y + b / q.b * q.v.y; return [h - gx * y.c.x - gy * y.c.y, gx, gy]; }
    const z = y.zr ? y.zr[0] : 0; if (y.type !== 'text' || !y.o3) return [z, 0, 0]; const f = zOn3(plane(linOf3(y), y.o3), y.p, z), c = f({ x: 0, y: 0 }); return [c, f({ x: 1, y: 0 }) - c, f({ x: 0, y: 1 }) - c];
  };
  /** Hàm cao độ P sau khi hình đi qua phép biến đổi có nghịch đảo I */
  const pzMove = (P, I) => [P[0] + P[1] * I[4] + P[2] * I[5], P[1] * I[0] + P[2] * I[1], P[1] * I[2] + P[2] * I[3]];
  /** Khối nằm nghiêng: hướng dời hình chiếu cho mỗi đơn vị cao độ trong khối (x, y), c: cao độ tăng thêm tại điểm đã dời so với mặt phẳng của khối */
  function riseOf(e) { const L = lift(e, 0); if (!L) return null; const k = Math.abs(L.e.sx) || 1; return { x: L.n.x * k, y: L.n.y * k, c: k / L.n.z }; }
  /** Đối tượng con y của khối nghiêng (hình chiếu như thể nằm ngay trên mặt phẳng khối) có cao độ riêng: dời theo pháp tuyến. Cao độ ghi trong y vẫn theo toạ độ khối */
  function rise3(y, K) {
    const at = (p, h) => Object.assign({}, p, { x: p.x + K.x * h, y: p.y + K.y * h }), o = Object.assign({}, y), z = y.zr || [0, 0], done = (q, h) => { if (y.clipP) q.clipP = y.clipP.map((R) => { const t = [1, 0, 0, 1, K.x * h, K.y * h]; return Object.assign({}, R, { P: R.P.map((p) => CAD.M.apply(t, p)) }); }); return q; };
    if (y.type === 'line') { if (!z[0] && !z[1]) return y; o.p1 = at(y.p1, z[0]); o.p2 = at(y.p2, z[1]); return done(o, z[0]); }
    if (y.type === 'pline' && y.zv && y.zv.length === y.pts.length) { delete o.crv; delete o.o3; o.pts = y.pts.map((p, i) => at(p, y.zv[i])); return done(o, y.zv[0]); }
    if (y.type === 'spline' && y.zv && y.zv.length === y.ctrl.length) { for (const k of ['fit', 'kp', 't0', 't1']) delete o[k]; o.ctrl = y.ctrl.map((p, i) => at(p, y.zv[i])); return done(o, y.zv[0]); }
    if (y.type === 'image' && y.z3) { const [h, a, b] = y.z3; o.p = at(y.p, h); o.u = at(y.u, a); o.v = at(y.v, b); return done(o, h); }
    const P = pzOf(y); if (!P[0] && !P[1] && !P[2]) return y; const flat = !P[1] && !P[2], A = [1 + K.x * P[1], K.y * P[1], K.x * P[2], 1 + K.y * P[2], K.x * P[0], K.y * P[0]]; if (flat) return done(E.place(o, A), P[0]);
    delete o.o3; const I = CAD.Blocks.minv(A), q = I && image(o, A)[0]; if (!q) return y; q.pz = pzMove(P, I); delete q.tz; return q;
  }
  /** Nội dung y (toạ độ bản vẽ) của tham chiếu khối nghiêng x: cao độ theo mặt phẳng của khối, cho mặt cắt trước/sau của XCLIP. c (riseOf): y đã dời theo cao độ riêng của nó */
  function depth3(y, f, doc, c) {
    if (c) { const o = depth3(y, f, doc), h = (i) => c * (y.zv ? y.zv[i] : y.zr ? y.zr[0] : 0); if (y.type === 'line') { if (y.zr) o.zr = [o.zr[0] + c * y.zr[0], o.zr[1] + c * y.zr[1]]; } else if (o.zv) { o.zv = o.zv.map((v, i) => v + h(i)); o.zr = [Math.min(...o.zv), Math.max(...o.zv)]; } else if (o.tz) { const P = pzOf(y), q = eAxes(y), t = [P[0] + P[1] * y.c.x + P[2] * y.c.y, q.a * (P[1] * q.u.x + P[2] * q.u.y), q.b * (P[1] * q.v.x + P[2] * q.v.y)]; o.tz = o.tz.map((v, i) => v + c * t[i]); o.zr = eZr(o); } else if (o.pz) { const p = pzOf(y), z0 = o.pz; o.pz = z0.map((v, i) => v + c * p[i]); const b = E.bbox(y, doc), Z = G.bboxValid(b) ? [[b.minx, b.miny], [b.maxx, b.miny], [b.minx, b.maxy], [b.maxx, b.maxy]].map(([X, Y]) => o.pz[0] + o.pz[1] * X + o.pz[2] * Y) : [o.pz[0]]; o.zr = [Math.min(...Z), Math.max(...Z)]; } return o; }
    const o = Object.assign({}, y), R = (P) => { const Z = P.map(f); o.zr = [Math.min(...Z), Math.max(...Z)]; return Z; }; delete o.zv; delete o.tz; delete o.z3; delete o.pz; // pz: cao độ = pz[0] + pz[1]·x + pz[2]·y (chữ, vùng tô, kích thước…)
    if (y.type === 'line') o.zr = [f(y.p1), f(y.p2)]; else if (y.type === 'pline') o.zv = R(y.pts); else if (y.type === 'spline') o.zv = R(y.ctrl);
    else if (y.type === 'ellipse') { const q = eAxes(y), z = f(y.c), at = (u, r) => f({ x: y.c.x + u.x * r, y: y.c.y + u.y * r }) - z; o.tz = [z, at(q.u, q.a), at(q.v, q.b)]; o.zr = eZr(o); }
    else { const b = E.bbox(y, doc); if (G.bboxValid(b)) R([{ x: b.minx, y: b.miny }, { x: b.maxx, y: b.miny }, { x: b.minx, y: b.maxy }, { x: b.maxx, y: b.maxy }]); const z = f({ x: 0, y: 0 }); o.pz = [z, f({ x: 1, y: 0 }) - z, f({ x: 0, y: 1 }) - z]; } return o;
  }
  Object.assign(CV, { tilt: { frame: frame3, project, lift, plane, into, zOn: zOn3, linOf: linOf3, setLin, mul: mul4, depth: depth3, rise: rise3, riseOf, pzOf, pzMove } });
  Object.assign(CV, { uneven, affine, affineRT, image, afParts, unaf, bentLoops, linOf, unlin });
  Object.assign(CV, { eZr, eFrom3, eTo3, eCutZ, ocs }); CV.asCircle = asCircle; CAD.Curves = CV;
})(globalThis.CAD = globalThis.CAD || {});
