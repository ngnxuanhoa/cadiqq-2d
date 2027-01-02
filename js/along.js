/* CADIQQ 2D - Đi dọc theo đường: chiều dài chính xác, chia đều (DIVIDE), chia theo độ dài (MEASURE), đổi độ dài (LENGTHEN)
   cho đoạn thẳng, cung, đường tròn, đa tuyến, elip, spline. Quy tắc đo từ AutoCAD 2027. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, CV = CAD.Curves, TAU = G.TAU;
  const TYPES = ['line', 'arc', 'circle', 'pline', 'ellipse', 'spline'];
  /** Gọi Rust (rust/glkern/src/alo.rs): việc op trên đường e */
  const ask = (op, e, ...v) => { const L = CV.packObj([op], e); for (const x of v) L.push(x); return CV.peek(L, 'alo_run'); };

  const len0 = E.length;
  E.length = (e) => { if ((e.type === 'ellipse' && !e.tz) || (e.type === 'spline' && e.ctrl.length <= 2000)) { const L = ask(1, e, 0)[0]; if (isFinite(L)) return L; } return len0(e); };

  /** Đường đi: { L, closed, a, b: tham số hai đầu của elip, spline, at(s) → { p, a: góc tiếp tuyến }, back(pt): MEASURE bắt đầu từ cuối } — null: không phải đường */
  function path(e) {
    if (!e || e.inf || !TYPES.includes(e.type)) return null; const R = ask(1, e, 0); if (!R.length) return null;
    return { L: R[0], closed: !!R[1], a: R[2], b: R[3], at: (s) => pts(ask(1, e, 1, s), 4)[0], back: (q) => !!ask(4, e, q.x, q.y)[0] };
  }
  const pts = (R, i) => { const o = []; for (; i < R.length; i += 3) o.push({ p: { x: R[i], y: R[i + 1] }, a: R[i + 2] }); return o; };
  const MAX = 32767;
  /** DIVIDE: n phần bằng nhau → các điểm chia (đường kín: thêm điểm đầu) */
  const divide = (e, n) => (e && TYPES.includes(e.type) && n >= 2 && n <= MAX ? pts(ask(2, e, n), 0) : []);
  /** MEASURE: các điểm cách nhau d dọc theo đường, tính từ đầu gần điểm chọn. null: quá nhiều điểm */
  function measure(e, d, pick) { if (!e || !TYPES.includes(e.type) || !(d > 0)) return []; const R = ask(3, e, d, pick ? 1 : 0, pick ? pick.x : 0, pick ? pick.y : 0); return R[0] === -1 && R.length === 1 ? null : pts(R, 0); }

  /* ---------- LENGTHEN ---------- */
  const open = (e) => !!e && (e.type === 'line' || e.type === 'arc' || (e.type === 'pline' && !e.closed && e.pts.length > 1) || (e.type === 'ellipse' && !CV.eFull(e)) || (e.type === 'spline' && !CV.sClosedGeom(e)));
  const ends = (e) => { const P = path(e); return P ? [P.at(0).p, P.at(P.L).p] : null; };
  /** Đầu gần điểm chọn: true = đầu cuối */
  const atEnd = (e, q) => { const [a, b] = ends(e); return G.dist(q, b) <= G.dist(q, a); };
  /** Góc ở tâm của cung, cung elip (theo tham số) */
  const angleOf = (e) => (e.type === 'arc' ? G.sweep(e.a1, e.a2) : e.type === 'ellipse' ? CV.eSweep(e) : null);
  function withAngle(e, end, w) { if (angleOf(e) == null || !(w > 1e-9) || w >= TAU - 1e-9) return null; const o = E.clone(e), [a, b] = e.type === 'arc' ? ['a1', 'a2'] : ['t1', 't2']; if (end) o[b] = G.normAng(e[a] + w); else o[a] = G.normAng(e[b] - w); return o; }
  /** Đường e với độ dài mới, đầu end thay đổi, đầu kia đứng yên. null: không được */
  // giữ JS: phần tính ở rust/glkern/src/alo.rs, ở đây dựng lại đối tượng
  function toLength(e, end, L2) {
    const P = path(e); if (!P || !open(e) || !(L2 > 1e-9 * Math.max(1, P.L)) || !isFinite(L2)) return null; if (Math.abs(L2 - P.L) < 1e-12 * P.L) return E.clone(e); const o = E.clone(e);
    if (e.type === 'arc') return withAngle(e, end, L2 / e.r);
    if (e.type === 'pline') { delete o.crv; if (!end) { const r = toLength(rev(o), true, L2); return r ? rev(r) : null; } }
    const R = ask(6, e, end ? 1 : 0, L2).slice(); if (!R.length) return null;
    if (e.type === 'line') { o[end ? 'p2' : 'p1'] = { x: R[0], y: R[1] }; return o; }
    if (e.type === 'ellipse') { o[end ? 't2' : 't1'] = R[0]; return o; }
    if (e.type === 'spline') {
      if (R[0]) { const s = CV.extendSpline(e, { x: R[1], y: R[2] }, end); return s ? CV.dropFit(s) : null; } // kéo theo tiếp tuyến
      const s = CV.subSpline(e, end ? R[2] : R[1], end ? R[1] : R[3]); if (!s) return null; delete o.w; delete o.periodic; delete o.closed; CV.dropFit(o); return CV.dropFit(Object.assign(o, s));
    }
    // đa tuyến: kéo dài cạnh ngoài cùng; rút ngắn thì bỏ các cạnh đã qua. Bề rộng thuôn đi theo tỉ lệ
    const [i, k] = R, a = o.pts[i], b0 = e.pts[i + 1]; if (R[5]) a.b = R[4]; o.pts = o.pts.slice(0, i + 1); if (a.sw || a.ew) E.PW.set(a, a.sw || 0, Math.max(0, (a.sw || 0) + ((a.ew || 0) - (a.sw || 0)) * k));
    o.pts.push(Object.assign(k === 1 ? { ...b0 } : {}, { x: R[2], y: R[3], b: 0 })); return o;
  }
  /** Đảo chiều đa tuyến (cung, bề rộng) */
  function rev(o) { const n = o.pts.length, P = o.pts; o.pts = P.map((_, i) => { const q = P[n - 1 - i], s = P[n - 2 - i] || (o.closed ? P[n - 1] : null), r = { x: q.x, y: q.y, b: s && s.b ? -s.b : 0 }; if (s && (s.sw || s.ew)) E.PW.set(r, s.ew || 0, s.sw || 0); return r; }); return o; }
  /** LENGTHEN DYnamic: độ dài mới khi kéo đầu end tới gần điểm q (đầu mút chạy trên chính đường hoặc phần kéo dài) */
  const dynLength = (e, end, q) => { const R = ask(5, e, end ? 1 : 0, q.x, q.y); return R.length ? R[0] : null; };
  CAD.Along = { TYPES, path, divide, measure, open, ends, atEnd, angleOf, withAngle, toLength, dynLength, rev, MAX };
})(globalThis.CAD = globalThis.CAD || {});
