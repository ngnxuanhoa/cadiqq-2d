/* CADIQQ 2D - Đa tuyến có bề rộng → đường bao: các đa tuyến kín viền đúng phần tô (đoạn thẳng, cung thật), phần chồng nhau được hợp lại */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, TAU = G.TAU;
  const L = (a, b) => ({ k: 'L', a, b }), A = (c, r, s, w) => ({ k: 'A', c, r, s, w, a: G.polar(c, s, r), b: G.polar(c, s + w, r) }); // w có dấu
  const at = (s, t) => (s.k === 'L' ? G.lerp(s.a, s.b, t) : G.polar(s.c, s.s + s.w * t, s.r)), len = (s) => (s.k === 'L' ? G.dist(s.a, s.b) : s.r * Math.abs(s.w));
  const out = (s, t) => { if (s.k === 'L') { const d = G.norm(G.sub(s.b, s.a)); return { x: d.y, y: -d.x }; } const a = s.s + s.w * t, q = s.w > 0 ? 1 : -1; return { x: q * Math.cos(a), y: q * Math.sin(a) }; }; // pháp tuyến phía phải: phía ngoài khi mảnh đi ngược kim đồng hồ
  const box = (s) => { if (s.k === 'A' && Math.abs(s.w) < 1.6) { const m = at(s, 0.5), g = s.r * (1 - Math.cos(s.w / 4)); return { minx: Math.min(s.a.x, s.b.x, m.x) - g, miny: Math.min(s.a.y, s.b.y, m.y) - g, maxx: Math.max(s.a.x, s.b.x, m.x) + g, maxy: Math.max(s.a.y, s.b.y, m.y) + g }; } if (s.k === 'L') return { minx: Math.min(s.a.x, s.b.x), miny: Math.min(s.a.y, s.b.y), maxx: Math.max(s.a.x, s.b.x), maxy: Math.max(s.a.y, s.b.y) }; return { minx: s.c.x - s.r, miny: s.c.y - s.r, maxx: s.c.x + s.r, maxy: s.c.y + s.r }; };
  const poly = (P0) => { const P = P0.filter((p, i) => G.dist(p, P0[(i + 1) % P0.length]) > 1e-12); return { E: P.map((p, i) => L(p, P[(i + 1) % P.length])), has: (p) => P.length > 2 && P.every((a, i) => { const b = P[(i + 1) % P.length]; return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0; }) }; };
  /** Dải theo cung: các ô hình quạt. Bề rộng đều: một ô, hai mép là cung đồng tâm; bề rộng thuôn: chia ô 5°, mép là cung qua ba điểm */
  function strip(s, h0, h1) {
    const sg = s.b > 0 ? 1 : -1, w = G.sweep(s.a1, s.a2) * sg, a0 = s.b > 0 ? s.a1 : s.a2, P = (t, q) => G.polar(s.c, a0 + w * t, Math.max(0, s.r + q * (h0 + (h1 - h0) * t))), n = h0 === h1 ? 1 : Math.max(4, Math.ceil(Math.abs(w) / (Math.PI / 36))), Z = [], rv = (x) => (x.k === 'L' ? L(x.b, x.a) : A(x.c, x.r, x.s + x.w, -x.w));
    const edge = (i, q) => { if (n === 1) return s.r + q * h0 > 1e-12 ? A(s.c, s.r + q * h0, a0, w) : null; const a = P(i / n, q), b = P((i + 1) / n, q); return G.dist(a, b) < 1e-12 ? null : arc3(a, P((i + 0.5) / n, q), b) || L(a, b); };
    const side = (x, p) => (!x ? 1 : x.k === 'L' ? Math.sign(G.cross(G.sub(x.b, x.a), G.sub(p, x.a))) : Math.sign(x.r - G.dist(p, x.c)) * Math.sign(x.w)); // +1: bên trái mép
    for (let i = 0; i < n; i++) {
      const o = edge(i, 1), q = edge(i, -1); let R = [o, L(P((i + 1) / n, 1), P((i + 1) / n, -1)), q && rv(q), L(P(i / n, -1), P(i / n, 1))].filter((x) => x && len(x) > 1e-12); if (sg < 0) R = R.map(rv).reverse();
      Z.push({ E: R, has: (p) => { const t = G.normAng(sg * (G.ang(s.c, p) - a0)) / Math.abs(w) * n; return t > i && t < i + 1 && side(o, p) * sg > 0 && (!q || side(q, p) * sg < 0); } });
    }
    return Z;
  }
  function arc3(a, m, b) { const d = 2 * G.cross(G.sub(m, a), G.sub(b, a)); if (Math.abs(d) < 1e-12 * G.dist(a, b) ** 2) return null; const u = G.sub(m, a), v = G.sub(b, a), U = G.dot(u, u), V = G.dot(v, v), c = { x: a.x + (v.y * U - u.y * V) / d, y: a.y + (u.x * V - v.x * U) / d }, r = G.dist(a, c), s = G.ang(c, a), w = G.normAng(G.ang(c, b) - s); return A(c, r, s, d > 0 ? w : w - TAU); }
  /** Tham số trên s tại các chỗ cắt, chạm với t */
  function cuts(s, t, tol) {
    const R = [], put = (p) => { let q; if (s.k === 'L') { const v = G.sub(s.b, s.a); q = G.dot(G.sub(p, s.a), v) / G.dot(v, v); } else { const g = G.normAng((G.ang(s.c, p) - s.s) * Math.sign(s.w)); q = (g > Math.abs(s.w) / 2 + Math.PI ? g - TAU : g) / Math.abs(s.w); } const l = len(s); if (q * l > tol && (1 - q) * l > tol) R.push(q); };
    const on = (x, p) => { if (x.k === 'L') return G.dist(p, G.lerp(x.a, x.b, Math.max(0, Math.min(1, G.closestOnSeg(p, x.a, x.b).t)))) <= tol; if (Math.abs(G.dist(p, x.c) - x.r) > tol) return false; const g = G.normAng((G.ang(x.c, p) - x.s) * Math.sign(x.w)), e = tol / x.r; return g <= Math.abs(x.w) + e || g >= TAU - e; };
    for (const p of [t.a, t.b]) if (on(s, p)) put(p);
    if (s.k === 'L' && t.k === 'L') { const x = G.lineLine(s.a, s.b, t.a, t.b); if (x && x.t > 0 && x.t < 1 && x.u > 0 && x.u < 1) put(x.pt); return R; }
    if (s.k === 'L' || t.k === 'L') { const [l, c] = s.k === 'L' ? [s, t] : [t, s], v = G.sub(l.b, l.a), n = Math.hypot(v.x, v.y), u = { x: v.x / n, y: v.y / n }, m = G.dot(G.sub(c.c, l.a), u), q = { x: l.a.x + u.x * m, y: l.a.y + u.y * m }, h = c.r * c.r - (q.x - c.c.x) ** 2 - (q.y - c.c.y) ** 2; if (h < -tol * c.r) return R; const g = Math.sqrt(Math.max(0, h)); for (const k of [-g, g]) { const p = { x: q.x + u.x * k, y: q.y + u.y * k }; if (on(l, p) && on(c, p)) put(p); } return R; }
    const d = G.dist(s.c, t.c); if (d < 1e-12 || d > s.r + t.r + tol || d < Math.abs(s.r - t.r) - tol) return R; const x = (d * d + s.r * s.r - t.r * t.r) / (2 * d), h = Math.sqrt(Math.max(0, s.r * s.r - x * x)), u = G.mul(G.sub(t.c, s.c), 1 / d); for (const k of [-h, h]) { const p = { x: s.c.x + u.x * x - u.y * k, y: s.c.y + u.y * x + u.x * k }; if (on(s, p) && on(t, p)) put(p); } return R;
  }
  /** Đường bao của đa tuyến có bề rộng: { loops: [đa tuyến kín], thin: [đa tuyến nét mảnh của các cạnh bề rộng 0] }, null: không có bề rộng */
  function outline(e) {
    if (!E.PW.has(e)) return null; const col = [], P = E.PW.polys(e, null, col).map(poly), Z = [...P, ...col.flatMap((x) => strip(x.s, x.h0, x.h1))]; let size = 0; const S = []; Z.forEach((z, i) => z.E.forEach((s) => { const b = box(s); S.push({ ...b, s, i }); size = Math.max(size, b.maxx - b.minx, b.maxy - b.miny); }));
    const mag = Math.max(size, ...e.pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))), tol = Math.max(size * 1e-11, mag * 4e-15), T = new CAD.RTree(); T.load(S); const B = new CAD.RTree(); B.load(Z.map((z, i) => { const q = z.E.map(box); return { minx: Math.min(...q.map((b) => b.minx)), miny: Math.min(...q.map((b) => b.miny)), maxx: Math.max(...q.map((b) => b.maxx)), maxy: Math.max(...q.map((b) => b.maxy)), i }; }));
    const K = [], eps = tol * 50, sig = new Map(), key = (p) => Math.round(p.x / eps) + ',' + Math.round(p.y / eps);
    for (const { s, i } of S) {
      const b = box(s), q = { minx: b.minx - tol, miny: b.miny - tol, maxx: b.maxx + tol, maxy: b.maxy + tol }, C = [0, 1]; for (const x of T.search(q)) if (x.s !== s) C.push(...cuts(s, x.s, tol)); C.sort((x, y) => x - y); const l = len(s);
      for (let k = 0; k + 1 < C.length; k++) {
        if ((C[k + 1] - C[k]) * l <= tol * 2) { C[k + 1] = C[k]; continue; } const m = (C[k] + C[k + 1]) / 2, p = at(s, m), n = out(s, m), o = { x: p.x + n.x * eps, y: p.y + n.y * eps }; if (B.search({ minx: o.x, miny: o.y, maxx: o.x, maxy: o.y }).some((z) => Z[z.i].has(o))) continue; // phía ngoài vẫn là phần tô
        const near = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => key({ x: p.x + x * eps, y: p.y + y * eps }))); if (near.some((x) => sig.has(x) && sig.get(x).some((v) => G.dist(v.p, p) < eps && G.dot(v.n, n) > 0.5))) continue; const g = key(p); if (!sig.has(g)) sig.set(g, []); sig.get(g).push({ p, n }); // hai mép trùng nhau: giữ một
        K.push(s.k === 'L' ? L(at(s, C[k]), at(s, C[k + 1])) : A(s.c, s.r, s.s + s.w * C[k], s.w * (C[k + 1] - C[k])));
      }
    }
    /* Nối thành vòng: tại mỗi chỗ rẽ lấy nhánh ngoặt trái gắt nhất (phần tô nằm bên trái) để các phần chỉ chạm nhau một điểm tách rời */
    const H = new Map(), w = eps * 4, hk = (p) => Math.floor(p.x / w) + ',' + Math.floor(p.y / w); K.forEach((s) => { const k = hk(s.a); if (!H.has(k)) H.set(k, []); H.get(k).push(s); });
    const next = (p) => { const R = []; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const s of H.get(Math.floor(p.x / w + x) + ',' + Math.floor(p.y / w + y)) || []) if (G.dist(s.a, p) < w) R.push(s); return R; }, dir = (s, t) => { const n = out(s, t); return Math.atan2(n.x, -n.y); };
    const loops = []; let bad = 0;
    for (const s0 of K) {
      if (s0.used) continue; const C = [s0]; s0.used = true; let cur = s0, ok = false;
      for (;;) { let N = next(cur.b); if (!N.length) { const F = K.filter((s) => !s.used || s === s0).map((s) => [G.dist(s.a, cur.b), s]).sort((x, y) => x[0] - y[0])[0]; if (!F || F[0] > size * 1e-3) break; N = [F[1]]; } // hai mép gần như chạm nhau: nối qua khe rất nhỏ
        const c = cur; cur = N.reduce((x, y) => (turn(c, y) > turn(c, x) ? y : x)); if (cur === s0) { ok = true; break; } if (cur.used) break; cur.used = true; C.push(cur); }
      if (!ok) { bad++; continue; } const pts = C.map((s) => ({ x: s.a.x, y: s.a.y, b: s.k === 'A' ? Math.tan(s.w / 4) : 0 })); if (pts.length === 1) { const s = C[0], b = Math.tan(s.w / 8), m = at(s, 0.5); pts[0].b = b; pts.push({ x: m.x, y: m.y, b }); } if (pts.length < 2) continue; loops.push(CAD.Overkill.cleanPline({ type: 'pline', closed: true, pts }, size * 1e-9));
    }
    function turn(a, b) { let d = dir(b, 0) - dir(a, 1); while (d > Math.PI - 1e-9) d -= TAU; while (d <= -Math.PI - 1e-9) d += TAU; return d; }
    const thin = []; let cur = null; const n = e.closed ? e.pts.length : e.pts.length - 1; for (let i = 0; i < n; i++) { const [p, q] = E.PW.of(e.pts[i]), a = e.pts[i], b = e.pts[(i + 1) % e.pts.length]; if (p > 0 || q > 0) { cur = null; continue; } if (!cur) thin.push((cur = { type: 'pline', closed: false, pts: [{ x: a.x, y: a.y, b: 0 }] })); cur.pts[cur.pts.length - 1].b = a.b || 0; cur.pts.push({ x: b.x, y: b.y, b: 0 }); }
    return { loops: loops.sort((a, b) => E.area(b) - E.area(a)), thin: thin.filter((t) => t.pts.some((p) => G.dist(p, t.pts[0]) > 1e-12)), bad };
  }
  CAD.WidePath = { outline };
})(globalThis.CAD = globalThis.CAD || {});
