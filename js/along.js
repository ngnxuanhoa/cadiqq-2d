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
  const len0 = E.length;
  E.length = (e) => { if ((e.type === 'ellipse' && !e.tz) || (e.type === 'spline' && e.ctrl.length <= 2000)) { const L = curveLen(e).L; if (isFinite(L)) return L; } return len0(e); };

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
  CAD.Along = { TYPES, path, divide, measure, open, ends, atEnd, angleOf, withAngle, toLength, dynLength, curveLen, MAX };
})(globalThis.CAD = globalThis.CAD || {});
