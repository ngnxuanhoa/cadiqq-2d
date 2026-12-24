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
      if (!best || sc < best.sc) best = { sc, T1, T2, arc, k1, k2 };
    }
    return best;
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
  Object.assign(CV, { filletCurves, applyKeep, fitAcad, reverseSpline, dropFit, extendSpline, sD, fitPline, splPline, frameOf, heavyVerts, setCurve, editFrame });
  Object.assign(CV, { ePt, eParam, ePts, eClosest, eTransform, eBBox, eFull, eSweep, eAxes, sPt, sDom, sSamples, sParam, fitSpline, fitTangents, cvSpline, insertKnot, subSpline: subCurve, joinSplines, refit, sClosedGeom, curvePts, isCurve, basisAll });
  CV.asCircle = asCircle; CAD.Curves = CV;
})(globalThis.CAD = globalThis.CAD || {});
