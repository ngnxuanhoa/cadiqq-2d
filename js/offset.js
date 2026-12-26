/* CADIQQ 2D - OFFSET: lớp nối giữa đối tượng và phần tính bằng Rust (đa tuyến: rust/glkern/src/off.rs; elip, spline: crv.rs).
   Ở lại JS: chia đường cong thành các phần trơn (partsOf, dùng chung với along.js), gói số liệu vào bộ nhớ WASM, dựng lại đối tượng. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, CV = CAD.Curves, TAU = G.TAU;

  /* ---------- Phần trơn của elip, spline ---------- */
  /** u → [điểm, đạo hàm bậc 1, bậc 2] của elip hoặc spline (đường đạo hàm tính sẵn một lần) */
  function evalOf(e) {
    if (e.type === 'ellipse') { const A = CV.eAxes(e), v = (m, n) => ({ x: A.u.x * A.a * m + A.v.x * A.b * n, y: A.u.y * A.a * m + A.v.y * A.b * n }); return (t) => { const c = Math.cos(t), s = Math.sin(t), p = v(c, s); return [{ x: e.c.x + p.x, y: e.c.y + p.y }, v(-s, c), { x: -p.x, y: -p.y }]; }; }
    const p = e.deg, w = e.w, hodo = (C) => ({ deg: C.deg - 1, knots: C.knots.slice(1, -1), ctrl: C.ctrl.slice(1).map((q, i) => { const h = C.knots[i + C.deg + 1] - C.knots[i + 1], f = h > 0 ? C.deg / h : 0; return { x: (q.x - C.ctrl[i].x) * f, y: (q.y - C.ctrl[i].y) * f }; }) });
    const Z = { x: 0, y: 0 }, chain = (ctrl) => { const a = { deg: p, knots: e.knots, ctrl }, b = hodo(a), c = p > 1 ? hodo(b) : null; return (u) => [CV.sPt(a, u), CV.sPt(b, u), c ? CV.sPt(c, u) : Z]; };
    if (!w) return chain(e.ctrl);
    const N = chain(e.ctrl.map((q, i) => ({ x: q.x * w[i], y: q.y * w[i] }))), W = chain(w.map((x) => ({ x, y: 0 })));
    return (u) => { const n = N(u), d = W(u), k = d[0].x, C = { x: n[0].x / k, y: n[0].y / k }, c1 = { x: (n[1].x - d[1].x * C.x) / k, y: (n[1].y - d[1].x * C.y) / k }; return [C, c1, { x: (n[2].x - 2 * d[1].x * c1.x - d[2].x * C.x) / k, y: (n[2].y - 2 * d[1].x * c1.y - d[2].x * C.y) / k }]; };
  }
  /** Các phần có đạo hàm bậc hai liên tục: [{ s: elip hoặc spline của phần, a, b, br: các nút bên trong }]; giữa hai phần: trơn (cùng hướng) hoặc góc */
  function split(e) {
    if (e.type === 'ellipse') { const a = e.t1 || 0, w = CV.eSweep(e), n = Math.max(2, Math.ceil(w / (Math.PI / 4))); return [{ s: e, a, b: a + w, br: Array.from({ length: n - 1 }, (_, i) => a + w * (i + 1) / n) }]; }
    const [u0, u1] = CV.sDom(e), kn = [...new Set(e.knots.filter((x) => x >= u0 && x <= u1))].sort((x, y) => x - y), eps = (u1 - u0) * 1e-12, k = kn.filter((x, i) => i === 0 || x - kn[i - 1] > eps), mul = (x) => e.knots.filter((y) => Math.abs(y - x) <= eps).length;
    const cut = [u0, ...k.filter((x) => x > u0 + eps && x < u1 - eps && mul(x) >= Math.max(1, e.deg - 1)), u1], out = [];
    for (let i = 0; i + 1 < cut.length; i++) { const s = cut.length === 2 && !e.periodic ? e : CV.subSpline(e, cut[i], cut[i + 1]); if (!s) continue; const [a, b] = CV.sDom(s); out.push({ s, a, b, br: [...new Set(s.knots)].filter((x) => x > a + eps && x < b - eps) }); }
    return out;
  }
  /** Như split, kèm f: hàm evalOf của phần */
  CV.partsOf = (e) => split(e).map((p) => ({ f: evalOf(p.s), a: p.a, b: p.b, br: p.br }));

  /* ---------- Gọi Rust ---------- */
  const core = () => { const g = CAD.GL && CAD.GL.GLK, X = g && g.ex; return X && X.off_pline ? X : null; };
  /** Gửi các số L cho hàm fn của Rust → bản chép vùng xuất */
  function call(fn, L) {
    const X = core(); if (!X) return [0]; const at = X.glk_inp(L.length); new Float64Array(X.memory.buffer, at, L.length).set(L); // xin vùng nhớ trước: bộ nhớ có thể lớn lên, buffer cũ mất hiệu lực
    const m = X[fn](); return new Float64Array(X.memory.buffer, X.glk_out(), m).slice();
  }
  /** Offset đa tuyến e một khoảng d về phía điểm side → mảng đa tuyến (rỗng nếu không còn gì) */
  function pline(e, d, side) {
    const P = e.pts, n = P.length, L = new Float64Array(5 + n * 3); L.set([d, side.x, side.y, e.closed ? 1 : 0, n]); for (let i = 0, o = 5; i < n; i++) { const q = P[i]; L[o++] = q.x; L[o++] = q.y; L[o++] = q.b || 0; }
    const R = call('off_pline', L), out = []; let o = 1;
    for (let k = 0; k < R[0]; k++) { const closed = !!R[o++], pts = new Array(R[o++]); for (let i = 0; i < pts.length; i++, o += 3) pts[i] = { x: R[o], y: R[o + 1], b: R[o + 2] }; out.push(Object.assign({}, e, { id: undefined, pts, closed })); }
    return out;
  }
  const SRC = new WeakMap(); // đường gốc đã gói: xem trước theo con trỏ gọi liên tục trên cùng một đối tượng
  function pack(e) {
    const key = e.type === 'ellipse' ? JSON.stringify([e.c, e.maj, e.ratio, e.t1, e.t2]) : JSON.stringify([e.deg, e.knots, e.ctrl, e.w]), c = SRC.get(e); if (c && c.key === key) return c.L;
    const parts = split(e), L = [(e.type === 'ellipse' ? CV.eFull(e) : CV.sClosedGeom(e)) ? 1 : 0, parts.length], arr = (a) => { L.push(a.length); for (const x of a) L.push(x); };
    for (const { s, a, b, br } of parts) {
      L.push(a, b); arr(br); if (e.type === 'ellipse') { const A = CV.eAxes(s); L.push(0, s.c.x, s.c.y, A.u.x * A.a, A.u.y * A.a, A.v.x * A.b, A.v.y * A.b); continue; }
      L.push(1, s.deg); arr(s.knots); L.push(s.ctrl.length * 2); for (const q of s.ctrl) L.push(q.x, q.y); arr(s.w || []);
    }
    SRC.set(e, { key, L }); return L;
  }
  /** OFFSET elip, spline → mảng spline và cung (rỗng: không còn gì) */
  function curve(e, d, side) {
    if (!(d > 0) || !isFinite(d)) return []; const R = call('off_curve', [d, side.x, side.y].concat(pack(e))), out = []; let o = 1;
    const pr = Object.assign({ layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...E.trp(e) }, e.lts ? { lts: e.lts } : {});
    for (let k = 0; k < R[0]; k++) {
      if (!R[o++]) { out.push(Object.assign({ type: 'arc', c: { x: R[o], y: R[o + 1] }, r: d, a1: R[o + 2], a2: R[o + 3] }, pr)); o += 4; continue; }
      const ring = R[o++], nk = R[o++], knots = Array.from(R.subarray(o, o += nk)), ctrl = new Array(R[o++]); for (let i = 0; i < ctrl.length; i++, o += 2) ctrl[i] = { x: R[o], y: R[o + 1] };
      out.push(Object.assign({ type: 'spline', deg: 3, knots, ctrl }, ring ? { closed: true } : {}, pr));
    }
    return out;
  }
  /** Đoạn thẳng, tròn, cung: tính thẳng */
  function simple(e, d, side) {
    if (e.type === 'line') { const v = G.sub(e.p2, e.p1), n = G.mul(G.norm(G.perp(v)), G.cross(v, G.sub(side, e.p1)) > 0 ? d : -d); return Object.assign(E.clone(e), { id: undefined, p1: G.add(e.p1, n), p2: G.add(e.p2, n) }); }
    if (e.type !== 'circle' && e.type !== 'arc') return null; const r = e.r + (G.dist(side, e.c) > e.r ? d : -d); return r <= 1e-9 ? null : Object.assign(E.clone(e), { id: undefined, r });
  }
  /** Offset → mảng đối tượng (đa tuyến có thể tách nhiều mảnh như AutoCAD) */
  E.offsetAll = (e, d, side) => {
    if (CV.isCurve(e)) return curve(e, d, side); if (e.type === 'pline') { const o = pline(e, d, side); return E.PW.has(e) ? o.map((x) => E.PW.carry(e, x)) : o; }
    const o = simple(e, d, side); return o ? [o] : [];
  };
  E.offset = (e, d, side) => E.offsetAll(e, d, side)[0] || null;
  CAD.Offset = { ready: () => !!core() };
})(globalThis.CAD = globalThis.CAD || {});
