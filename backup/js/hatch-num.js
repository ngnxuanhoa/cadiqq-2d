/* CADIQQ - Phép tính mặt cắt bản JavaScript (tới 1.6.86), nay ở rust/glkern/src/hat.rs. Chỉ để đối chiếu trong tests/run.js. */
(function (CAD) {
  'use strict';
  const G = CAD.G, { patOf, polys, loopPts, effLoops, isText, bboxOf, loopArea } = CAD.Hatch._; const boxOf = (P) => { const b = G.bboxEmpty(); for (const p of P) G.bboxAdd(b, p); return b; };
  const clipTo = (P, C) => {
    let S = P; for (let i = 0; i < C.length && S.length; i++) {
      const a = C[i], b = C[(i + 1) % C.length], nx = a.y - b.y, ny = b.x - a.x, T = [], d = (p) => (p.x - a.x) * nx + (p.y - a.y) * ny; let q = S[S.length - 1], dq = d(q);
      for (const p of S) { const dp = d(p); if ((dp >= 0) !== (dq >= 0)) { const t = dq / (dq - dp); T.push({ x: q.x + (p.x - q.x) * t, y: q.y + (p.y - q.y) * t }); } if (dp >= 0) T.push(p); q = p; dq = dp; } S = T;
    }
    return S;
  };
  const pArea = (P) => Math.abs(G.polyArea(P)), ccw = (l) => { const P = l.map((p) => ({ x: p.x, y: p.y })); return G.polyArea(P) < 0 ? P.reverse() : P; };
  /** Khung chữ l nằm trong đa giác P bao nhiêu: 0 ngoài, 1 một phần, 2 trọn vẹn */
  const boxIn = (l, P) => { const C = ccw(l), A = pArea(C), a = pArea(clipTo(P, C)); return !(a > 1e-9 * A) ? 0 : a < A * (1 - 1e-9) ? 1 : 2; };
  /** Bỏ các khung chữ T khỏi vùng tô chẵn–lẻ B, lần lượt từng khung: vùng ⊕ (vùng ∩ khung). → { fill: các vòng, hit: khung có tác dụng } */
  function cutTexts(B, T) {
    let R = B.map((l) => ({ l, P: null, b: null })); const hit = new Set();
    for (const t of T) {
      const C = ccw(t), A = pArea(C), cb = boxOf(C), add = []; let full = 0;
      R = R.map((r) => {
        if (!r.P) { r.P = loopPts(r.l); r.b = boxOf(r.P); } if (r.b.minx >= cb.maxx || r.b.maxx <= cb.minx || r.b.miny >= cb.maxy || r.b.maxy <= cb.miny) return r;
        const c = clipTo(r.P, C), a = pArea(c); if (!(a > 1e-9 * A)) return r; if (a >= A * (1 - 1e-9)) { full ^= 1; return r; }
        add.push({ l: c.map((p) => ({ x: p.x, y: p.y, b: 0 })) }); return r.l.some((p) => p.b) ? { l: r.P.map((p) => ({ x: p.x, y: p.y, b: 0 })), P: r.P, b: r.b } : r; // cung: tô theo cùng các đoạn đã cắt
      });
      if (!full && !add.length) continue; hit.add(t); if (full) R.push({ l: t }); for (const x of add) R.push(x);
    }
    return { fill: R.map((r) => r.l), hit };
  }
  const inside = (pls, p) => {
    let c = false;
    for (const pts of pls) for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  };
  function patternLines(h, bb, maxLines = 30000) {
    const fams = patOf(h).f; if (!fams) return [];
    const s = h.scale || 1, A = h.ang || 0, org = h.org || { x: 0, y: 0 };
    const corners = [{ x: bb.minx, y: bb.miny }, { x: bb.maxx, y: bb.miny }, { x: bb.maxx, y: bb.maxy }, { x: bb.minx, y: bb.maxy }];
    const out = [];
    for (const f of fams) {
      const a = G.rad(f[0]) + A; const u = { x: Math.cos(a), y: Math.sin(a) }, n = G.perp(u);
      const o = G.add(org, G.rot({ x: f[1] * s, y: f[2] * s }, { x: 0, y: 0 }, A));
      const dx = f[3] * s, dy = f[4] * s; if (Math.abs(dy) < 1e-9) continue;
      const dashes = f.slice(5).map((v) => v * s);
      const step = G.add(G.mul(u, dx), G.mul(n, dy));
      const tn = corners.map((c) => G.dot(G.sub(c, o), n) / dy);
      const k0 = Math.floor(Math.min(...tn)), k1 = Math.ceil(Math.max(...tn));
      if (k1 - k0 > maxLines) return null;
      for (let k = k0; k <= k1; k++) {
        const base = G.add(o, G.mul(step, k));
        const tu = corners.map((c) => G.dot(G.sub(c, base), u));
        out.push({ base, u, t0: Math.min(...tu), t1: Math.max(...tu), dashes });
      }
      if (out.length > maxLines) return null;
    }
    return out;
  }
  function segments(h, limit = 200000) {
    const pls = polys(h); const bb = bboxOf(h);
    const lines = patternLines(h, bb); if (!lines) return [];
    const edges = []; for (const pts of pls) for (let i = 0; i < pts.length; i++) edges.push([pts[i], pts[(i + 1) % pts.length]]);
    const out = [];
    for (const L of lines) {
      const ts = [];
      const p2 = G.add(L.base, L.u);
      for (const [a, b] of edges) { const x = G.lineLine(L.base, p2, a, b); if (x && x.u >= 0 && x.u < 1) ts.push(x.t); }
      ts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < ts.length; i += 2) {
        const a = ts[i], b = ts[i + 1]; if (b - a < 1e-9) continue;
        if (!L.dashes.length) { out.push([G.add(L.base, G.mul(L.u, a)), G.add(L.base, G.mul(L.u, b))]); }
        else {
          const tot = L.dashes.reduce((s, v) => s + Math.abs(v), 0); if (tot < 1e-9) continue;
          let t = Math.floor(a / tot) * tot;
          while (t < b && out.length < limit) {
            for (const d of L.dashes) {
              const len = Math.abs(d); const s0 = t, s1 = t + len; t = s1;
              if (d >= 0 && s1 >= a && s0 <= b) {
                const c0 = Math.max(s0, a), c1 = Math.min(d === 0 ? s0 + 1e-3 * (h.scale || 1) : s1, b);
                if (c1 >= c0) out.push([G.add(L.base, G.mul(L.u, c0)), G.add(L.base, G.mul(L.u, c1))]);
              }
              if (t >= b) break;
            }
          }
        }
        if (out.length >= limit) return out;
      }
    }
    return out;
  }
  function trapezoids(h) {
    const pls = polys(h); const edges = [];
    for (const pts of pls) for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if (Math.abs(a.y - b.y) > 1e-12) edges.push([a, b]); }
    const ys = [...new Set(pls.flat().map((p) => p.y))].sort((a, b) => a - b);
    const xAt = (e, y) => e[0].x + (e[1].x - e[0].x) * (y - e[0].y) / (e[1].y - e[0].y);
    const out = [];
    for (let i = 0; i + 1 < ys.length; i++) {
      const y0 = ys[i], y1 = ys[i + 1]; if (y1 - y0 < 1e-12) continue; const ym = (y0 + y1) / 2;
      const cr = edges.filter((e) => (e[0].y - ym) * (e[1].y - ym) < 0).map((e) => ({ e, xm: xAt(e, ym) })).sort((a, b) => a.xm - b.xm);
      for (let k = 0; k + 1 < cr.length; k += 2) {
        const A = cr[k].e, B = cr[k + 1].e; if (cr[k + 1].xm - cr[k].xm < 1e-12 * (1 + Math.abs(cr[k].xm))) continue; // hai cạnh trùng nhau
        out.push([{ x: xAt(A, y0), y: y0 }, { x: xAt(B, y0), y: y0 }, { x: xAt(A, y1), y: y1 }, { x: xAt(B, y1), y: y1 }]);
      }
    }
    return out;
  }
  const areaOf = (h) => { // không trừ khung chữ, như lệnh AREA của AutoCAD
    const L = effLoops(h).filter((l) => !isText(l)), pl = L.map(loopPts);
    return L.reduce((s, l, i) => { const depth = pl.filter((q, j) => j !== i && inside([q], G.mid(pl[i][0], pl[i][1] || pl[i][0]))).length; return s + (depth % 2 ? -1 : 1) * Math.abs(loopArea(l)); }, 0);
  };
  function interiorPoint(region) {
    const P = region[0]; let y0 = Infinity, y1 = -Infinity; for (const p of P) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    let best = null, bw = 0;
    for (const f of [0.5, 0.3, 0.7, 0.15, 0.85, 0.42, 0.58]) {
      const y = y0 + (y1 - y0) * f; const xs = [];
      for (const pts of region) for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) { const w = xs[k + 1] - xs[k]; const q = { x: (xs[k] + xs[k + 1]) / 2, y }; if (w > bw && inside(region, q)) { bw = w; best = q; } }
    }
    return best;
  }
  function clearPoint(region) {
    const P = region[0]; let y0 = Infinity, y1 = -Infinity, best = null, bd = 0; for (const p of P) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    for (const f of [0.5, 0.3, 0.7, 0.137, 0.863, 0.419, 0.581, 0.041, 0.959, 0.227, 0.773]) {
      const y = y0 + (y1 - y0) * f, xs = []; for (const pts of region) for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)); }
      xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) { const q = { x: (xs[k] + xs[k + 1]) / 2, y }; let d = (xs[k + 1] - xs[k]) / 2; if (d <= bd) continue; for (const pts of region) for (let j = 0; j < pts.length && d > bd; j++) d = Math.min(d, G.distToSeg(q, pts[j], pts[(j + 1) % pts.length])); if (d > bd) { bd = d; best = q; } }
    }
    return best;
  }
  function nesting(pls) {
    const ar = pls.map((p) => Math.abs(loopArea(p.map((q) => ({ x: q.x, y: q.y, b: 0 }))))), ip = pls.map((p) => interiorPoint([p]) || p[0]);
    return pls.map((_, i) => pls.map((_, j) => j).filter((j) => j !== i && (ar[j] > ar[i] || (ar[j] === ar[i] && j < i)) && inside([pls[j]], ip[i])));
  }
  const netArea = (all) => { const loops = all.filter((l) => !isText(l)), pls = loops.map(loopPts), N = nesting(pls); return loops.reduce((s, l, i) => s + (N[i].length % 2 ? -1 : 1) * Math.abs(loopArea(l)), 0); };
  CAD.HatchNum = { cutTexts, inside, segments, trapezoids, areaOf, interiorPoint, clearPoint, nesting, netArea, boxIn };
})(globalThis.CAD);
