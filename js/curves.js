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
  /** Điểm gần nhất trên elip (Newton trên tham số) */
  function eClosest(e, p) {
    const A = eAxes(e); const d = G.sub(p, e.c); const x = G.dot(d, A.u), y = G.dot(d, A.v);
    let t = Math.atan2(y * A.a, x * A.b);
    for (let k = 0; k < 30; k++) {
      const c = Math.cos(t), s = Math.sin(t); const ex = A.a * c - x, ey = A.b * s - y;
      const f = -A.a * s * ex + A.b * c * ey, df = -A.a * c * ex + A.a * A.a * s * s - A.b * s * ey + A.b * A.b * c * c;
      if (Math.abs(df) < 1e-18) break; const dt = f / df; t -= dt; if (Math.abs(dt) < 1e-14) break;
    }
    t = G.normAng(t);
    if (!eFull(e) && eRel(e, t) > eSweep(e)) { const s = ePt(e, e.t1), en = ePt(e, e.t2); return G.dist(p, s) < G.dist(p, en) ? { pt: s, t: e.t1 } : { pt: en, t: e.t2 }; }
    return { pt: ePt(e, t), t };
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
    e.c = M.apply(m, e.c); e.maj = mj; e.ratio = a > 1e-15 ? Math.min(1, b / a) : 1;
    if (eFull(e)) { e.t1 = 0; e.t2 = TAU; }
    else if (sgn > 0) { e.t1 = map(e.t1); e.t2 = map(e.t2); }
    else { const s = map(e.t2), en = map(e.t1); e.t1 = s; e.t2 = en; }
    return e;
  }
  /** Diện tích elip đủ / chu vi (tích phân số) */
  const eLen = (e) => { const pts = ePts(e, Math.max(64, Math.ceil(2048 * eSweep(e) / TAU))); let s = 0; for (let i = 1; i < pts.length; i++) s += G.dist(pts[i - 1], pts[i]); return s; };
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
  function sPt(s, u) {
    const p = s.deg, k = s.knots, w = s.w; const i = span(s, u);
    const d = []; for (let j = 0; j <= p; j++) { const q = s.ctrl[i - p + j]; const wj = w ? w[i - p + j] : 1; d.push([q.x * wj, q.y * wj, wj]); }
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
      const i0 = i - p + j; const den = k[i0 + p - r + 1] - k[i0]; const a = den === 0 ? 0 : (u - k[i0]) / den;
      d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1], (1 - a) * d[j - 1][2] + a * d[j][2]];
    }
    const h = d[p]; return { x: h[0] / h[2], y: h[1] / h[2] };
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
  function fitTangents(fit, t0, t1, mode = 0) {
    const Q = fit.map((q) => ({ x: q.x, y: q.y })).filter((q, i, a) => i === 0 || !G.eq(q, a[i - 1], 1e-12));
    const n = Q.length - 1; if (n < 1 || n > 600) return null;
    const u = [0]; for (let i = 1; i <= n; i++) { const d = G.dist(Q[i], Q[i - 1]); u.push(u[i - 1] + (mode === 2 ? 1 : mode === 1 ? Math.sqrt(d) : d)); }
    if (!(u[n] > 0)) return null;
    let L = 0; for (let i = 1; i <= n; i++) L += G.dist(Q[i], Q[i - 1]);
    const sc = L / u[n]; const unit = (t) => { const l = t ? Math.hypot(t.x, t.y) : 0; return l > 1e-12 ? { x: t.x / l * sc, y: t.y / l * sc } : null; };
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
  /** Đặt lại hình dạng từ điểm đi qua (giữ thuộc tính khác) */
  function refit(s) { const r = fitSpline(s.fit, !!s.closed); if (!r) return s; s.deg = r.deg; s.knots = r.knots; s.ctrl = r.ctrl; delete s.w; s.periodic = !!r.periodic; s.fit = r.fit; return s; }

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
      delete e.fit; return e;
    }
    return base.moveGrip(e, i, p, doc);
  };
  E.transform = (e, m) => {
    if (e.type === 'ellipse') return eTransform(e, m);
    if (e.type === 'spline') { e.ctrl = e.ctrl.map((q) => M.apply(m, q)); if (e.fit) e.fit = e.fit.map((q) => M.apply(m, q)); return e; }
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
    if (e.type === 'ellipse') return eFull(e) ? Math.PI * G.len(e.maj) * G.len(e.maj) * e.ratio : null;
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

  /* ---------- Cắt xén / offset ---------- */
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
  /** OFFSET: đường cong song song → spline đi qua các điểm offset */
  CV.offset = (e, d, side) => {
    const pts = e.type === 'ellipse' ? ePts(e, Math.max(48, Math.ceil(96 * eSweep(e) / TAU))) : (() => { const [u0, u1] = sDom(e); const n = Math.max(48, (e.ctrl.length) * 8); const a = []; for (let i = 0; i <= n; i++) a.push(sPt(e, u0 + (u1 - u0) * i / n)); return a; })();
    const closed = e.type === 'ellipse' ? eFull(e) : sClosedGeom(e);
    // phía: theo điểm gần side nhất
    let bi = 0, bd = Infinity; pts.forEach((q, i) => { const dd = G.dist(q, side); if (dd < bd) { bd = dd; bi = i; } });
    const tan = (i) => G.norm(G.sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));
    const sign = G.cross(tan(bi), G.sub(side, pts[bi])) > 0 ? 1 : -1;
    const off = pts.map((q, i) => G.add(q, G.mul(G.perp(tan(closed && (i === 0 || i === pts.length - 1) ? 0 : i)), sign * d)));
    if (closed) { const t0 = G.norm(G.sub(pts[1], pts[pts.length - 2])); off[0] = G.add(pts[0], G.mul(G.perp(t0), sign * d)); off.pop(); }
    // elip co vào quá bán kính cong → không offset được
    if (e.type === 'ellipse' && sign * d < 0) { const A = eAxes(e); const inside = G.dist(side, e.c) < G.dist(pts[bi], e.c); if (inside && d >= A.b * A.b / A.a - 1e-9) return null; }
    const r = fitSpline(off, closed); if (!r) return null;
    return Object.assign({ type: 'spline', layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...CAD.E.trp(e) }, r);
  };

  Object.assign(CV, { ePt, eParam, ePts, eClosest, eTransform, eBBox, eFull, eSweep, eAxes, sPt, sDom, sSamples, sParam, fitSpline, fitTangents, cvSpline, insertKnot, subSpline: subCurve, joinSplines, refit, sClosedGeom, curvePts, isCurve, basisAll });
  CV.asCircle = asCircle; CAD.Curves = CV;
})(globalThis.CAD = globalThis.CAD || {});
