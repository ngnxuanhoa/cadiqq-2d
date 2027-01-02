/* CADIQQ - Các phép tính JavaScript trùng với rust/glkern, dùng tới bản 1.6.156: chia nét spline, SDF chữ, tam giác hoá, cắt mẫu tô (gl.js), nạp cây R (rtree.js).
   Chỉ để đối chiếu trong tests/run.js: CAD.GLJS. */
(function (CAD) {
  'use strict';
  const G = CAD.G, SDF_CUT = CAD.GL.SDF_CUT, SDF_RAD = CAD.GL.SDF_RAD;
  const bbExt = (a, b) => { if (b.minx < a.minx) a.minx = b.minx; if (b.miny < a.miny) a.miny = b.miny; if (b.maxx > a.maxx) a.maxx = b.maxx; if (b.maxy > a.maxy) a.maxy = b.maxy; return a; };
  const node = (children) => ({ children, height: 1, leaf: true, minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity });
  const calc = (n) => { n.minx = n.miny = Infinity; n.maxx = n.maxy = -Infinity; for (const c of n.children) bbExt(n, c); return n; };
  const byX = (a, b) => a.minx - b.minx, byY = (a, b) => a.miny - b.miny;
  /** Sắp xếp một phần mảng sao cho các nhóm cỡ n được phân tách (quickselect) */
  function multiSelect(arr, left, right, n, cmp) {
    const stack = [left, right];
    while (stack.length) {
      right = stack.pop(); left = stack.pop(); if (right - left <= n) continue;
      const mid = left + Math.ceil((right - left) / n / 2) * n;
      quickselect(arr, mid, left, right, cmp); stack.push(left, mid, mid, right);
    }
  }
  function quickselect(arr, k, left, right, cmp) {
    while (right > left) {
      if (right - left > 600) {
        const n = right - left + 1, m = k - left + 1, z = Math.log(n), s = 0.5 * Math.exp(2 * z / 3), sd = 0.5 * Math.sqrt(z * s * (n - s) / n) * (m - n / 2 < 0 ? -1 : 1);
        quickselect(arr, k, Math.max(left, Math.floor(k - m * s / n + sd)), Math.min(right, Math.floor(k + (n - m) * s / n + sd)), cmp);
      }
      const t = arr[k]; let i = left, j = right;
      swap(arr, left, k); if (cmp(arr[right], t) > 0) swap(arr, left, right);
      while (i < j) { swap(arr, i, j); i++; j--; while (cmp(arr[i], t) < 0) i++; while (cmp(arr[j], t) > 0) j--; }
      if (cmp(arr[left], t) === 0) swap(arr, left, j); else { j++; swap(arr, j, right); }
      if (j <= k) left = j + 1; if (k <= j) right = j - 1;
    }
  }
  const swap = (a, i, j) => { const t = a[i]; a[i] = a[j]; a[j] = t; };

  /** Cây R nạp hàng loạt hoàn toàn bằng JavaScript */
  class Tree {
    constructor(M = 9) { this.M = M; }
    load(items) { this.data = this.build(items.slice(), 0, items.length - 1, 0); return this; }
    build(items, left, right, height) {
      const N = right - left + 1; let M = this.M, nd;
      if (N <= M) { nd = node(items.slice(left, right + 1)); calc(nd); return nd; }
      if (!height) { height = Math.ceil(Math.log(N) / Math.log(M)); M = Math.ceil(N / Math.pow(M, height - 1)); }
      nd = node([]); nd.leaf = false; nd.height = height;
      const N2 = Math.ceil(N / M), N1 = N2 * Math.ceil(Math.sqrt(M));
      multiSelect(items, left, right, N1, byX);
      for (let i = left; i <= right; i += N1) {
        const r2 = Math.min(i + N1 - 1, right); multiSelect(items, i, r2, N2, byY);
        for (let j = i; j <= r2; j += N2) nd.children.push(this.build(items, j, Math.min(j + N2 - 1, r2), height - 1));
      }
      calc(nd); return nd;
    }
  }
  function splinePts(s, tol) {
    const CV = CAD.Curves, [u0, u1] = CV.sDom(s), kn = []; for (const k of s.knots) if (k >= u0 && k <= u1 && (!kn.length || k > kn[kn.length - 1])) kn.push(k);
    const o = []; let P = CV.sPt(s, kn[0]); o.push(P.x, P.y);
    if (s.deg <= 1) { for (let i = 1; i < kn.length; i++) { P = CV.sPt(s, kn[i]); o.push(P.x, P.y); } return o; }
    const t2 = tol * tol;
    const seg = (ua, A, ub, B, lv) => { // ghi các điểm sau A đến hết B
      if (lv < 4) {
        const um = (ua + ub) / 2, Q = CV.sPt(s, um);
        const dx = B.x - A.x, dy = B.y - A.y, L = dx * dx + dy * dy; let ex = Q.x - A.x, ey = Q.y - A.y;
        if (L > 0) { const t = Math.max(0, Math.min(1, (ex * dx + ey * dy) / L)); ex -= t * dx; ey -= t * dy; }
        if (ex * ex + ey * ey > t2) { seg(ua, A, um, Q, lv + 1); seg(um, Q, ub, B, lv + 1); return; }
      }
      o.push(B.x, B.y);
    };
    for (let i = 0; i + 1 < kn.length; i++) {
      const a = kn[i], b = kn[i + 1];
      for (let j = 0; j < 4; j++) { const ua = a + (b - a) * j / 4, ub = j === 3 ? b : a + (b - a) * (j + 1) / 4; const B = CV.sPt(s, ub); seg(ua, P, ub, B, 0); P = B; }
    }
    return o;
  }
  /* ---------- Atlas ký tự dạng trường khoảng cách (SDF) ----------
     Biến đổi khoảng cách Euclid chính xác (Felzenszwalb–Huttenlocher), hai bước 1 chiều theo cột rồi theo hàng. */
  const INF = 1e20;
  function edt1d(g, off, stride, n, f, v, z) {
    v[0] = 0; z[0] = -INF; z[1] = INF; f[0] = g[off];
    for (let q = 1, k = 0, s = 0; q < n; q++) {
      f[q] = g[off + q * stride]; const q2 = q * q;
      do { const r = v[k]; s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    for (let q = 0, k = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k], d = q - r; g[off + q * stride] = f[r] + d * d; }
  }
  function edt(g, w, h) {
    const n = Math.max(w, h); const f = new Float64Array(n), v = new Uint16Array(n), z = new Float64Array(n + 1);
    for (let x = 0; x < w; x++) edt1d(g, x, w, h, f, v, z);
    for (let y = 0; y < h; y++) edt1d(g, y * w, 1, w, f, v, z);
  }
  function sdf(alpha, w, h) {
    const n = w * h, out = new Uint8ClampedArray(n), go = new Float64Array(n), gi = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = alpha[i];
      go[i] = a >= 1 ? 0 : a <= 0 ? INF : Math.max(0, 0.5 - a) ** 2;
      gi[i] = a >= 1 ? INF : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
    }
    edt(go, w, h); edt(gi, w, h);
    for (let i = 0; i < n; i++) { const d = Math.sqrt(go[i]) - Math.sqrt(gi[i]); out[i] = Math.round(255 - 255 * (d / SDF_RAD + SDF_CUT)); }
    return out;
  }
  function sdfRGBA(img, w, h) { const a = new Float64Array(w * h); for (let i = 0; i < a.length; i++) a[i] = img[i * 4 + 3] / 255; return sdf(a, w, h); }
  function fillTrisJS(pls) {
    const E2 = []; const ys = [];
    for (const P of pls) for (let i = 0, n = P.length; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n]; ys.push(a.y);
      if (a.y === b.y) continue;
      E2.push(a.y < b.y ? { y0: a.y, y1: b.y, x0: a.x, k: (b.x - a.x) / (b.y - a.y) } : { y0: b.y, y1: a.y, x0: b.x, k: (a.x - b.x) / (a.y - b.y) });
    }
    ys.sort((p, q) => p - q); E2.sort((p, q) => p.y0 - q.y0);
    const out = []; let act = []; let ei = 0;
    for (let i = 0; i + 1 < ys.length; i++) {
      const y0 = ys[i], y1 = ys[i + 1]; if (y1 - y0 < 1e-12) continue; const ym = (y0 + y1) / 2;
      while (ei < E2.length && E2[ei].y0 < ym) act.push(E2[ei++]);
      act = act.filter((e) => e.y1 > ym);
      const cr = act.map((e) => ({ e, xm: e.x0 + e.k * (ym - e.y0) })).sort((p, q) => p.xm - q.xm);
      for (let j = 0; j + 1 < cr.length; j += 2) {
        const A = cr[j].e, B = cr[j + 1].e;
        const ax0 = A.x0 + A.k * (y0 - A.y0), ax1 = A.x0 + A.k * (y1 - A.y0), bx0 = B.x0 + B.k * (y0 - B.y0), bx1 = B.x0 + B.k * (y1 - B.y0);
        out.push(ax0, y0, bx0, y0, bx1, y1, ax0, y0, bx1, y1, ax1, y1);
      }
    }
    return out;
  }
  function patSegs(h, pls, maxLines = 20000, limit = 200000) {
    const fams = CAD.Hatch.patOf(h).f; if (!fams) return [];
    const sc = h.scale || 1, A = h.ang || 0, org = h.org || { x: 0, y: 0 }; const out = []; let nLines = 0;
    for (const f of fams) {
      const a = G.rad(f[0]) + A; const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
      const o = G.add(org, G.rot({ x: f[1] * sc, y: f[2] * sc }, { x: 0, y: 0 }, A));
      const dx = f[3] * sc, dy = f[4] * sc; if (Math.abs(dy) < 1e-9) continue;
      const dashes = f.slice(5).map((v) => v * sc); const tot = dashes.reduce((q, v) => q + Math.abs(v), 0);
      let kmin = Infinity, kmax = -Infinity; const edges = [];
      for (const P of pls) for (let i = 0, n = P.length; i < n; i++) {
        const p = P[i], q = P[(i + 1) % n];
        const pu = (p.x - o.x) * ux + (p.y - o.y) * uy, pn = ((p.x - o.x) * nx + (p.y - o.y) * ny) / dy;
        const qu = (q.x - o.x) * ux + (q.y - o.y) * uy, qn = ((q.x - o.x) * nx + (q.y - o.y) * ny) / dy;
        if (pn === qn) continue; edges.push(pu, pn, qu, qn);
        kmin = Math.min(kmin, Math.ceil(Math.min(pn, qn))); kmax = Math.max(kmax, Math.floor(Math.max(pn, qn)));
      }
      if (!edges.length || kmax < kmin) continue;
      nLines += kmax - kmin + 1; if (nLines > maxLines) return null;
      const bk = new Array(kmax - kmin + 1); // giao điểm (theo u) của từng đường mẫu
      for (let i = 0; i < edges.length; i += 4) {
        const pu = edges[i], pn = edges[i + 1], qu = edges[i + 2], qn = edges[i + 3]; const lo = Math.min(pn, qn), hi = Math.max(pn, qn);
        for (let k = Math.ceil(lo); k < hi; k++) { // nửa mở [lo, hi): đỉnh chung hai cạnh chỉ tính một lần
          const t = (k - pn) / (qn - pn); const U = pu + (qu - pu) * t; const j = k - kmin; (bk[j] || (bk[j] = [])).push(U);
        }
      }
      for (let j = 0; j < bk.length; j++) {
        const ts = bk[j]; if (!ts || ts.length < 2) continue; ts.sort((p, q) => p - q);
        const k = j + kmin; const bx = o.x + nx * dy * k, by = o.y + ny * dy * k, sh = dx * k; // gốc đường k (dịch theo u: k·dx)
        const P = (U) => { out.push(bx + ux * U, by + uy * U); };
        for (let i = 0; i + 1 < ts.length; i += 2) {
          const a0 = ts[i], b0 = ts[i + 1]; if (b0 - a0 < 1e-9) continue;
          if (!dashes.length) { P(a0); P(b0); }
          else if (tot > 1e-9) {
            const a1 = a0 - sh, b1 = b0 - sh; let t = Math.floor(a1 / tot) * tot;
            while (t < b1) {
              for (const dd of dashes) {
                const len = Math.abs(dd); const s0 = t, s1 = t + len; t = s1;
                if (dd >= 0 && s1 >= a1 && s0 <= b1) { const c0 = Math.max(s0, a1), c1 = Math.min(dd === 0 ? s0 + 1e-3 * sc : s1, b1); if (c1 >= c0) { P(c0 + sh); P(c1 + sh); } }
                if (t >= b1) break;
              }
              if (out.length > limit * 4) return null;
            }
          }
          if (out.length > limit * 4) return null;
        }
      }
    }
    return out;
  }
  CAD.GLJS = { Tree, splinePts, sdfRGBA, fillTris: fillTrisJS, patSegs };
})(globalThis.CAD);
