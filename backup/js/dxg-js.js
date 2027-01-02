/* CADIQQ - Phần tính của đọc, ghi DXF bằng JavaScript (js/dxf.js, js/dxf2018.js tới bản 1.6.165), nay ở rust/glkern/src/dxg.rs. Chỉ để đối chiếu trong tests/run.js: CAD.DxgJS. */
(function (CAD) {
  'use strict';
  function bspline(ctrl, knots, deg) {
    const n = ctrl.length; if (n < 2) return ctrl;
    if (!knots || knots.length !== n + deg + 1) { return ctrl; }
    const out = []; const t0 = knots[deg], t1 = knots[n]; const steps = Math.max(32, n * 12);
    for (let s = 0; s <= steps; s++) {
      let t = t0 + (t1 - t0) * s / steps; if (s === steps) t = t1 - 1e-10;
      let k = deg; while (k < n - 1 && t >= knots[k + 1]) k++;
      const d = []; for (let j = 0; j <= deg; j++) d.push({ ...ctrl[k - deg + j] });
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
        const i0 = k - deg + j; const den = knots[i0 + deg - r + 1] - knots[i0]; const a = den === 0 ? 0 : (t - knots[i0]) / den;
        d[j] = { x: (1 - a) * d[j - 1].x + a * d[j].x, y: (1 - a) * d[j - 1].y + a * d[j].y };
      }
      out.push(d[deg]);
    }
    return out;
  }

  function zFit(deg, knots, Z) { const e = { deg, knots }, m = Z.length, CV = CAD.Curves;
      const us = [...new Set(e.knots)], C = [Z[0], ...Z, Z[m - 1]]; if (us.length !== m) return []; C[1] = Z[0] + (Z[1] - Z[0]) / 3; C[m] = Z[m - 1] - (Z[m - 1] - Z[m - 2]) / 3;
      for (let k = 0; k < 80; k++) { const s = { deg: e.deg, knots: e.knots, ctrl: C.map((z) => ({ x: z, y: 0 })) }; let w = 0; for (let i = 1; i < m - 1; i++) { const d = Z[i] - CV.sPt(s, us[i]).x; C[i + 1] += d; w = Math.max(w, Math.abs(d)); } if (w < 1e-9) break; } return C;
  }
  function tiltPts(O, el, cl, Q) {
    const W = (q) => ({ x: O.ax.x * q.x + O.ay.x * q.y + O.n.x * q.z, y: O.ax.y * q.x + O.ay.y * q.y + O.n.y * q.z, z: O.ax.z * q.x + O.ay.z * q.y + O.n.z * q.z }), S = [];
    for (let k = 0; k < Q.length; k++) { const a = Q[k], b = Q[(k + 1) % Q.length]; S.push(a); if (!a.b || (k === Q.length - 1 && !cl)) continue; const m = Math.max(4, Math.ceil(Math.abs(4 * Math.atan(a.b)) / (Math.PI / 48))), w = 4 * Math.atan(a.b), h = Math.hypot(b.x - a.x, b.y - a.y); if (!(h > 0)) continue; const r = h / (2 * Math.sin(w / 2)), am = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2 - w / 2, cx = a.x + r * Math.cos(am), cy = a.y + r * Math.sin(am); for (let j = 1; j < m; j++) { const t = am + Math.PI + (w * j) / m; S.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) }); } }
    return S.map((q) => W({ x: q.x, y: q.y, z: el }));
  }
  function mlineEnts(M) {
    const flags = M.oc, closed = !!(flags & 2), vs = M.v.map((q) => ({ p: q.p, d: q.d, m: q.m, els: q.e })), nl = Math.max(0, ...vs.map((q) => q.els.length));
    const sf = M.st.f, fill = M.st.c; // cờ, màu tô của kiểu
    const sEls = M.st.els.map((s) => { const t = String(s.lt).toUpperCase(); return { off: s.o, color: s.tc != null ? '#' + s.tc.toString(16).padStart(6, '0') : s.c === 256 || s.c === 0 ? 'BYBLOCK' : Math.abs(s.c), lt: t === 'BYLAYER' || t === 'BYBLOCK' || !t ? 'BYBLOCK' : t }; });
    const X = (q) => ({ x: q.x, y: q.y }); const ok = (q) => isFinite(q.x) && isFinite(q.y);
    const at = (V, k) => { const e = V.els[k] || [0]; return { x: V.p.x + V.m.x * (e[0] || 0), y: V.p.y + V.m.y * (e[0] || 0) }; }; // điểm của đường k tại đỉnh (theo hướng vát)
    const ents = []; const base = (k) => { const s = sEls[k] || {}; return { layer: '0', color: s.color || 'BYBLOCK', lt: s.lt || 'BYBLOCK', lw: -2 }; };
    const nseg = closed ? vs.length : vs.length - 1;
    // tô nền giữa hai đường ngoài cùng (vẽ trước, nằm dưới)
    const offs = vs[0].els.map((e) => e[0] || 0); const kMax = offs.indexOf(Math.max(...offs)), kMin = offs.indexOf(Math.min(...offs));
    if ((sf & 1) && fill != null && kMax !== kMin) {
      const a = vs.map((V) => at(V, kMax)), b = vs.map((V) => at(V, kMin)).reverse();
      ents.push({ type: 'hatch', loops: [[...a, ...b].map((q) => ({ x: q.x, y: q.y, b: 0 }))], pat: 'SOLID', scale: 1, ang: 0, layer: '0', color: fill === 256 || fill === 0 ? 'BYBLOCK' : Math.abs(fill), lt: 'BYBLOCK', lw: -2 });
    }
    for (let k = 0; k < nl; k++) {
      const simple = vs.every((V) => { const e = V.els[k] || []; return e.length <= 2 && Math.abs(e[1] || 0) < 1e-9; });
      if (simple) { // không ngắt: một đa tuyến liền (mẫu nét chạy liên tục qua các đỉnh)
        const pts = vs.map((V) => at(V, k)); if (!pts.every(ok)) continue;
        ents.push(Object.assign(base(k), { type: 'pline', closed, pts: pts.map((q) => ({ x: q.x, y: q.y, b: 0 })) }));
        continue;
      }
      for (let j = 0; j < nseg; j++) {
        const V = vs[j], W = vs[(j + 1) % vs.length]; const e = V.els[k] || [0]; const B = at(V, k), E = at(W, k);
        const len = (E.x - B.x) * V.d.x + (E.y - B.y) * V.d.y; // độ dài theo hướng đoạn
        for (let q = 1; q < Math.max(2, e.length); q += 2) {
          const t0 = e[q] || 0, t1 = q + 1 < e.length ? e[q + 1] : len;
          if (!(t1 > t0 + 1e-12)) continue;
          const p1 = { x: B.x + V.d.x * t0, y: B.y + V.d.y * t0 }, p2 = q + 1 < e.length ? { x: B.x + V.d.x * t1, y: B.y + V.d.y * t1 } : X(E);
          if (ok(p1) && ok(p2)) ents.push(Object.assign(base(k), { type: 'line', p1, p2 }));
        }
      }
    }
    // nét vát ở các đỉnh giữa, nắp đầu/cuối (đường nối hai đường ngoài cùng hoặc nửa vòng tròn)
    const cap = (V, sq, round, out) => {
      const a = at(V, kMax), b = at(V, kMin); if (kMax === kMin || !ok(a) || !ok(b)) return;
      if (sq) ents.push(Object.assign(base(kMax), { type: 'line', p1: a, p2: b }));
      if (round) { const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, r = Math.hypot(a.x - b.x, a.y - b.y) / 2; const aa = Math.atan2(a.y - c.y, a.x - c.x), ab = Math.atan2(b.y - c.y, b.x - c.x);
        const mid = aa + Math.PI / 2; const fwd = (Math.cos(mid) * V.d.x + Math.sin(mid) * V.d.y) * out > 0; // cung ngược chiều kim đồng hồ aa→ab có giữa cung ở phía ngoài?
        ents.push(Object.assign(base(kMax), { type: 'arc', c, r, a1: fwd ? aa : ab, a2: fwd ? ab : aa })); }
    };
    if (sf & 2) for (let j = closed ? 0 : 1; j < (closed ? vs.length : vs.length - 1); j++) cap(vs[j], true, false, 1);
    if (!closed) {
      if (!(flags & 4)) cap(vs[0], !!(sf & 16), !!(sf & 64), -1);
      if (!(flags & 8)) cap(vs[vs.length - 1], !!(sf & 256), !!(sf & 1024), 1);
    }
    return ents;
  }
  function pairNodes(A, B, code) { const hist = [];

      for (const L of [A, B]) for (const o of L) o.lab = code(o.lab);
      for (let k = 0; k < 6; k++) { hist.push([new Map(A.map((o) => [o, o.lab])), new Map(B.map((o) => [o, o.lab]))]); const nx = []; for (const L of [A, B]) { const by = new Map(L.map((o) => [o.id, o.lab])); for (const o of L) nx.push([o, code(o.lab + ':' + o.con.map((c) => by.get(c) || 0).sort((a, b) => a - b).join(',') + ':' + (by.get(o.own) || 0))]); } for (const [o, v] of nx) o.lab = v; }
      const to = new Map(), usedA = new Set(); for (const [ha, hb] of hist.slice(1).reverse()) { const by = new Map(); for (const o of A) if (!usedA.has(o)) { const v = ha.get(o); if (!by.has(v)) by.set(v, []); by.get(v).push(o); } for (const o of B) if (!to.has(o)) { const L = by.get(hb.get(o)), x = L && L.shift(); if (x) { to.set(o, x); usedA.add(x); } } }
      return to;
  }
  CAD.DxgJS = { bspline, zFit, tiltPts, mlineEnts, pairNodes };
})(globalThis.CAD = globalThis.CAD || {});
