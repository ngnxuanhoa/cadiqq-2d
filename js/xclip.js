/* CADIQQ 2D - Cắt vùng hiện của khối / bản vẽ tham chiếu (XCLIP)
   Tham chiếu khối mang e.clip = { pts: [{x, y}…] theo toạ độ định nghĩa khối, inv: ẩn phần bên trong, off: tạm tắt, fb: [mặt cắt trước, sau] theo cao độ Z }.
   Vì đường cắt nằm trong toạ độ khối nên dời, xoay, phóng, lật tham chiếu thì vùng cắt đi theo.
   Khi bung khối (CAD.Blocks.expand): đối tượng con nằm ngoài bị bỏ; nét (đoạn, cung, tròn, đa tuyến, elip, spline, vùng) cắt đúng bằng hình học;
   chữ, mặt cắt, kích thước… nằm vắt qua đường cắt mang x.clipP = [{ P, inv }…] (toạ độ thế giới) để bộ vẽ cắt. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M; const TAU = Math.PI * 2;
  const active = (c) => !!(c && !c.off && c.pts && c.pts.length >= 3);
  /** Mặt cắt trước/sau (clip.fb = [trước, sau], cao độ Z trong toạ độ khối; null: không đặt): đối tượng có cao độ zr = [đầu, cuối] còn hiện? Không có zr: nằm ở cao độ 0 */
  const inDepth = (c, zr) => { const F = c.fb; if (!F) return true; const lo = zr ? Math.min(zr[0], zr[1]) : 0, hi = zr ? Math.max(zr[0], zr[1]) : 0; return !((F[0] != null && lo > F[0] + 1e-9 * (1 + Math.abs(F[0]))) || (F[1] != null && hi < F[1] - 1e-9 * (1 + Math.abs(F[1])))); };
  /** Cao độ theo tham số của đối tượng nghiêng: [[điểm, cao độ]…] (đa tuyến, spline rời rạc hoá); null: không nghiêng / không biết */
  function slope(x, doc) {
    if (!x.zr || x.zr[0] === x.zr[1]) return null; if (x.type === 'line') return [[x.p1, x.zr[0]], [x.p2, x.zr[1]]]; const V = x.zv; if (!V) return null;
    if (x.type === 'pline' && V.length === x.pts.length && x.pts.some((p) => p.b)) { // cung trên mặt phẳng nghiêng: cao độ theo mặt phẳng qua ba đỉnh
      const P = x.pts, n = P.length, a = P[0]; let i1 = 0, d1 = 0, i2 = 0, d2 = 0; P.forEach((p, i) => { const d = G.dist(a, p); if (d > d1) { d1 = d; i1 = i; } }); const u = G.sub(P[i1], a); P.forEach((p, i) => { const d = Math.abs(G.cross(u, G.sub(p, a))); if (d > d2) { d2 = d; i2 = i; } });
      const v = G.sub(P[i2], a), D = G.cross(u, v), ok = d2 > 1e-9 * d1 * d1, f = (p) => { const w = G.sub(p, a); return V[0] + ((V[i1] - V[0]) * G.cross(w, v) + (V[i2] - V[0]) * G.cross(u, w)) / D; }, L = [];
      for (let i = 0; i < n; i++) { const p = P[i], j = (i + 1) % n; L.push([p, V[i]]); if (p.b && (x.closed || i < n - 1)) { const h = (1 - p.b * p.b) / (4 * p.b), q = P[j], c = { x: (p.x + q.x) / 2 - (q.y - p.y) * h, y: (p.y + q.y) / 2 + (q.x - p.x) * h }, r = G.dist(c, p), a0 = Math.atan2(p.y - c.y, p.x - c.x), w = 4 * Math.atan(p.b); for (let t = 1; t < 4; t++) { const s = G.polar(c, a0 + w * t / 4, r); L.push([s, ok ? f(s) : V[i] + (V[j] - V[i]) * t / 4]); } } }
      if (x.closed) L.push([a, V[0]]); return L;
    }
    if (x.type === 'pline' && V.length === x.pts.length) { const L = x.pts.map((p, i) => [p, V[i]]); if (x.closed) L.push([x.pts[0], V[0]]); return L; }
    if (x.type === 'spline' && V.length === x.ctrl.length) { const CV = CAD.Curves, s = Object.assign({}, x, { ctrl: V.map((z) => ({ x: z, y: 0 })) }), S = CV.sSamples(x); return S.us.map((u, i) => [S.pts[i], CV.sPt(s, u).x]); }
    return null;
  }
  /** Cắt đối tượng nghiêng theo Z đúng tại mặt cắt trước/sau, như AutoCAD (đo bằng lệnh in). Không nghiêng: giữ hoặc bỏ cả đối tượng */
  function depthCut(c, x, doc) {
    if (c.fb && x.o3 && x.type === 'text') { const T = CAD.Curves.tilt; x = T.depth(x, T.zOn(T.plane(T.linOf(x), x.o3), x.p, x.zr ? x.zr[0] : 0), doc); } // chữ nằm nghiêng
    if (!inDepth(c, x.zr)) return []; const F = c.fb; if (!F || !x.zr) return [x]; const hi0 = F[0] == null ? Infinity : F[0], lo0 = F[1] == null ? -Infinity : F[1], a = Math.min(x.zr[0], x.zr[1]), b = Math.max(x.zr[0], x.zr[1]);
    if ((a >= lo0 && b <= hi0) || a === b) return [x]; if (x.ldr && CAD.Leader) return cutLeader(c, x, doc);
    if (x.tz && x.type === 'ellipse') { const T = CAD.Curves.eCutZ(x, lo0, hi0); return T ? T.map(([t1, t2]) => { const y = Object.assign({}, x, { t1, t2 }); y.zr = CAD.Curves.eZr(y); return y; }) : [x]; }
    if (x.z3 && x.type === 'image') { const y = CAD.Image.cutZ(x, lo0, hi0); return y ? [y] : []; }
    if (x.pz) { // chữ, vùng tô… trên mặt phẳng nghiêng: phần giữa hai mặt cắt là một dải trên mặt bằng
      const [z0, gx, gy] = x.pz, g2 = gx * gx + gy * gy, bb = E.bbox(x, doc); if (!(g2 > 1e-18) || !G.bboxValid(bb)) return [x]; const c0 = { x: (bb.minx + bb.maxx) / 2, y: (bb.miny + bb.maxy) / 2 }, zc = z0 + gx * c0.x + gy * c0.y, R = Math.hypot(bb.maxx - bb.minx, bb.maxy - bb.miny) + 1, l = Math.sqrt(g2), n = { x: gx / l, y: gy / l };
      const t1 = Math.max(-R, (lo0 - zc) / l), t2 = Math.min(R, (hi0 - zc) / l); if (!(t2 > t1)) return []; const at = (t, s) => ({ x: c0.x + n.x * t - n.y * s, y: c0.y + n.y * t + n.x * s }); return [Object.assign({}, x, { clipP: [...(x.clipP || []), { P: [at(t1, -R), at(t2, -R), at(t2, R), at(t1, R)], inv: false }] })];
    }
    const L = slope(x, doc); if (!L) return [x];
    const runs = [], eq = 1e-12 * (1 + Math.abs(a) + Math.abs(b)); let cur = null;
    for (let i = 0; i + 1 < L.length; i++) {
      const [p, z0] = L[i], [q, z1] = L[i + 1], dz = z1 - z0; let s = 0, e = 1;
      if (Math.abs(dz) <= eq) { if (z0 > hi0 + eq || z0 < lo0 - eq) { cur = null; continue; } } else { const t1 = (lo0 - z0) / dz, t2 = (hi0 - z0) / dz; s = Math.max(0, Math.min(t1, t2)); e = Math.min(1, Math.max(t1, t2)); if (!(e > s)) { cur = null; continue; } }
      if (s > 0 || !cur) { cur = [Object.assign(lerp(p, q, s), { z: z0 + dz * s })]; runs.push(cur); } cur.push(Object.assign(lerp(p, q, e), { z: z0 + dz * e })); if (e < 1) cur = null;
    }
    if (x.closed && runs.length > 1 && L[0][1] <= hi0 && L[0][1] >= lo0 && cur) { const z = runs.pop(), f = runs.shift(); z.pop(); runs.push(z.concat(f)); }
    const own = {}; for (const k of ['id', 'layer', 'color', 'tr', 'lt', 'lw', 'lts', 'bk', 'ltgen']) if (x[k] !== undefined) own[k] = x[k];
    return runs.map((P) => (x.type === 'line' ? Object.assign({}, x, { p1: { x: P[0].x, y: P[0].y }, p2: { x: P[P.length - 1].x, y: P[P.length - 1].y }, zr: [P[0].z, P[P.length - 1].z] })
      : Object.assign({}, own, { type: 'pline', pts: P.map((p) => ({ x: p.x, y: p.y, b: 0 })), closed: false, zr: [Math.min(...P.map((p) => p.z)), Math.max(...P.map((p) => p.z))], zv: P.map((p) => p.z) })));
  }
  /** Đường dẫn nghiêng: nét cắt theo cao độ từng đỉnh, mũi tên giữ khi đỉnh đầu còn trong tầm */
  function cutLeader(c, x, doc) {
    const V = x.zv, parts = CAD.Leader.parts(x, doc) || [Object.assign({}, x, { ldr: undefined })]; if (!V || V.length !== x.pts.length) return [x]; const out = [];
    for (const y of parts) {
      if (y.type === 'dim') { if (inDepth(c, [V[0], V[0]])) out.push(Object.assign({}, y, { zr: [V[0], V[0]] })); continue; }
      const P = y.type === 'spline' ? CAD.Curves.sSamples(y).pts : y.pts, D = x.pts.map((p, i, A) => (i ? G.dist(A[i - 1], p) : 0)); let len = 0; const S = D.map((d) => (len += d)); let l = 0; const T = P.map((p, i) => (l += i ? G.dist(P[i - 1], p) : G.dist(x.pts[0], p))), k = l > 0 ? len / l : 1;
      const Z = T.map((t) => { t *= k; let i = 1; while (i < S.length - 1 && t > S[i]) i++; const w = S[i] - S[i - 1]; return V[i - 1] + (V[i] - V[i - 1]) * (w > 0 ? Math.min(1, Math.max(0, (t - S[i - 1]) / w)) : 0); });
      const o = Object.assign({}, y, { type: 'pline', pts: P.map((p) => ({ x: p.x, y: p.y, b: 0 })), closed: false, zv: Z, zr: [Math.min(...Z), Math.max(...Z)] }); for (const k1 of ['ctrl', 'knots', 'fit', 'deg', 'w', 't0', 't1', 'kp', 'ldr']) delete o[k1]; out.push(...depthCut(c, o, doc));
    }
    return out;
  }
  /** Đặt mặt cắt trước/sau cho vùng cắt c. Trả về vùng cắt mới, null: mặt trước nằm sau mặt sau */
  const setDepth = (c, f, b) => { if (f != null && b != null && f < b) return null; const o = Object.assign({}, c); if (f == null && b == null) delete o.fb; else o.fb = [f == null ? null : f, b == null ? null : b]; return o; };
  /** Khung đường cắt (XCLIPFRAME): 0 ẩn, 1 hiện và in, 2 hiện nhưng không in (mặc định, như AutoCAD) */
  const frameOf = (d) => (d && d.xclipFrame != null ? d.xclipFrame : 2);

  /* ---------- Đa giác ---------- */
  const boxes = new WeakMap();
  const boxOf = (P) => { let b = boxes.get(P); if (!b) { b = G.bboxEmpty(); for (const p of P) G.bboxAdd(b, p); boxes.set(P, b); } return b; };
  const scaleOf = (P) => { const b = boxOf(P); return Math.max(b.maxx - b.minx, b.maxy - b.miny, 1e-12); };
  function onEdge(P, p, eps) {
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[j], b = P[i], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy; if (!(L2 > 0)) continue;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)); if (Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) <= eps) return true;
    }
    return false;
  }
  const inPoly = (P, p) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  /** Điểm còn hiện sau khi cắt? (nằm đúng trên đường cắt: còn hiện) */
  const keeps = (R, p, eps) => onEdge(R.P, p, eps == null ? 1e-9 * scaleOf(R.P) : eps) || inPoly(R.P, p) !== !!R.inv;
  const keepsAll = (L, p, eps) => L.every((R) => keeps(R, p, eps));
  /** Đoạn a–b chạm hình chữ nhật b0 (kể cả nằm trong)? */
  function segBox(a, b, r) {
    let t0 = 0, t1 = 1; const dx = b.x - a.x, dy = b.y - a.y;
    for (const [p, q] of [[-dx, a.x - r.minx], [dx, r.maxx - a.x], [-dy, a.y - r.miny], [dy, r.maxy - a.y]]) {
      if (p === 0) { if (q < 0) return false; } else { const t = q / p; if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } }
    }
    return true;
  }
  /** Quan hệ khung bao với phần còn hiện: 1 = hiện cả, -1 = ẩn cả, 0 = vắt qua */
  function boxRel(R, b) {
    const q = boxOf(R.P); if (b.maxx < q.minx || b.minx > q.maxx || b.maxy < q.miny || b.miny > q.maxy) return R.inv ? 1 : -1;
    for (let i = 0, j = R.P.length - 1; i < R.P.length; j = i++) if (segBox(R.P[j], R.P[i], b)) return 0;
    return inPoly(R.P, { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }) !== !!R.inv ? 1 : -1;
  }

  /* ---------- Cắt nét ---------- */
  /** Tham số giao của đoạn a–b với các cạnh đa giác */
  function segCuts(P, a, b) {
    const out = []; const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy; if (!(L2 > 0)) return out;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const c = P[j], ex = P[i].x - c.x, ey = P[i].y - c.y; const cr = dx * ey - dy * ex; const wx = c.x - a.x, wy = c.y - a.y;
      if (Math.abs(cr) <= 1e-14 * Math.sqrt(L2) * Math.hypot(ex, ey)) { // song song: nằm chồng lên cạnh thì chia ở hai đầu cạnh
        if (Math.abs(wx * dy - wy * dx) <= 1e-9 * Math.sqrt(L2) * scaleOf(P)) out.push((wx * dx + wy * dy) / L2, ((wx + ex) * dx + (wy + ey) * dy) / L2); continue;
      }
      const u = (wx * dy - wy * dx) / cr; if (u < -1e-12 || u > 1 + 1e-12) continue; out.push((wx * ey - wy * ex) / cr);
    }
    return out;
  }
  /** Tham số (0…1 theo góc quét) giao của cung tâm c, bán kính r, góc đầu a0, góc quét có dấu w với các cạnh đa giác */
  function arcCuts(P, c, r, a0, w) {
    const out = [];
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const p = P[j], ex = P[i].x - p.x, ey = P[i].y - p.y, fx = p.x - c.x, fy = p.y - c.y; const A = ex * ex + ey * ey; if (!(A > 0)) continue;
      const B = fx * ex + fy * ey, D = B * B - A * (fx * fx + fy * fy - r * r); if (D < 0) continue; const s = Math.sqrt(D);
      for (const u of [(-B - s) / A, (-B + s) / A]) {
        if (u < -1e-12 || u > 1 + 1e-12) continue; const an = Math.atan2(fy + u * ey, fx + u * ex); let t = (w >= 0 ? an - a0 : a0 - an) % TAU; if (t < 0) t += TAU; out.push(t / Math.abs(w));
      }
    }
    return out;
  }
  /** Các khoảng [t0, t1] còn hiện: cuts = tham số giao, at(t) = điểm */
  function runs(R, cuts, at) {
    const T = [0, ...cuts.filter((t) => t > 1e-10 && t < 1 - 1e-10).sort((a, b) => a - b), 1]; const out = [];
    for (let i = 0; i + 1 < T.length; i++) {
      if (T[i + 1] - T[i] <= 1e-10 || !keeps(R, at((T[i] + T[i + 1]) / 2))) continue;
      const l = out[out.length - 1]; if (l && l[1] === T[i]) l[1] = T[i + 1]; else out.push([T[i], T[i + 1]]);
    }
    return out;
  }
  const lerp = (a, b, t) => (t <= 0 ? { x: a.x, y: a.y } : t >= 1 ? { x: b.x, y: b.y } : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  /** Đa tuyến (đỉnh + độ phình) → các đa tuyến con còn hiện. Trả null khi còn nguyên */
  function clipPts(R, pts, closed) {
    const n = pts.length, m = closed ? n : n - 1; const out = []; let cur = null, whole = true;
    const add = (p, b, q, fresh) => { if (fresh || !cur) { cur = [{ x: p.x, y: p.y, b }]; out.push(cur); } else cur[cur.length - 1].b = b; cur.push({ x: q.x, y: q.y, b: 0 }); };
    let first0 = false, last1 = false;
    for (let i = 0; i < m; i++) {
      const p = pts[i], q = pts[(i + 1) % n], b = p.b || 0; let L, piece;
      if (Math.abs(b) > 1e-12 && G.dist(p, q) > 0) {
        const A = G.bulgeArc(p, q, b); const w = 4 * Math.atan(b), a0 = Math.atan2(p.y - A.c.y, p.x - A.c.x); const at = (t) => (t <= 0 ? p : t >= 1 ? q : { x: A.c.x + A.r * Math.cos(a0 + w * t), y: A.c.y + A.r * Math.sin(a0 + w * t) });
        L = runs(R, arcCuts(R.P, A.c, A.r, a0, w), at); piece = ([s, e]) => [at(s), s === 0 && e === 1 ? b : Math.tan(w * (e - s) / 4), at(e)];
      } else { L = runs(R, segCuts(R.P, p, q), (t) => lerp(p, q, t)); piece = ([s, e]) => [lerp(p, q, s), 0, lerp(p, q, e)]; }
      if (!(L.length === 1 && L[0][0] === 0 && L[0][1] === 1)) whole = false;
      if (!L.length) { cur = null; continue; }
      L.forEach((r, k) => { const [u, bb, v] = piece(r); add(u, bb, v, k > 0 || r[0] > 0); });
      if (i === 0) first0 = L[0][0] === 0; if (L[L.length - 1][1] !== 1) cur = null; if (i === m - 1) last1 = L[L.length - 1][1] === 1;
    }
    if (whole) return null;
    if (closed && first0 && last1 && out.length > 1) { const z = out.pop(), a = out.shift(); z.pop(); out.push(z.concat(a)); } // đoạn cuối nối vào đoạn đầu
    return out;
  }
  const LINEAR = { line: 1, circle: 1, arc: 1, pline: 1, ellipse: 1, spline: 1, region: 1 };
  /** Cắt một đối tượng (toạ độ thế giới) → danh sách đối tượng còn hiện */
  function clipEnt(x, R, doc, box) {
    if (x.ldr || x.type === 'mleader') { const P = CAD.Leader.parts(x, doc); if (P) return P.flatMap((y) => clipEnt(y, R, doc, E.bbox(y, doc))); }
    const t = x.type;
    if (t === 'point') return keeps(R, x.p) ? [x] : [];
    const rel = boxRel(R, box); if (rel > 0) return [x]; if (rel < 0) return [];
    if (t === 'line') return runs(R, segCuts(R.P, x.p1, x.p2), (s) => lerp(x.p1, x.p2, s)).map(([s, e]) => (s === 0 && e === 1 ? x : Object.assign({}, x, { p1: lerp(x.p1, x.p2, s), p2: lerp(x.p1, x.p2, e) })));
    if (t === 'arc' || t === 'circle') {
      const full = t === 'circle', a0 = full ? 0 : x.a1, w = full ? TAU : G.sweep(x.a1, x.a2); const at = (s) => G.polar(x.c, a0 + w * s, x.r);
      const L = runs(R, arcCuts(R.P, x.c, x.r, a0, w), at); if (L.length === 1 && L[0][0] === 0 && L[0][1] === 1) return [x];
      if (full && L.length > 1 && L[0][0] === 0 && L[L.length - 1][1] === 1) { const z = L.pop(); L[0] = [z[0] - 1, L[0][1]]; } // nối qua góc 0
      return L.map(([s, e]) => Object.assign({}, x, { type: 'arc', c: { x: x.c.x, y: x.c.y }, r: x.r, a1: G.normAng(a0 + w * s), a2: G.normAng(a0 + w * e) }));
    }
    if (LINEAR[t] && !(t === 'pline' && E.PW.has(x))) { // đa tuyến có bề rộng: phần tô vắt qua đường cắt để bộ vẽ cắt
      const src = t === 'pline' ? [x] : t === 'region' ? E.regionPls(x) : E.tess(x, doc).map((p) => ({ type: 'pline', pts: p.map((q) => ({ x: q.x, y: q.y, b: 0 })), closed: false }));
      const out = []; let whole = true;
      for (const s of src) {
        const L = clipPts(R, s.pts, !!s.closed);
        for (const p of L || [s.pts]) { const o = t === 'pline' ? Object.assign({}, x) : {}; if (t !== 'pline') for (const k of ['layer', 'color', 'tr', 'lt', 'lw', 'lts', 'bk']) if (x[k] !== undefined) o[k] = x[k]; out.push(Object.assign(o, { type: 'pline', pts: p, closed: L ? false : !!s.closed })); }
        if (L) whole = false;
      }
      return whole ? [x] : out;
    }
    return [Object.assign({}, x, { clipP: (x.clipP || []).concat(R) })]; // chữ, mặt cắt, kích thước, hình tô…: bộ vẽ cắt
  }
  /** Vùng cắt của tham chiếu theo toạ độ thế giới (m: ma trận khối → thế giới) */
  const region = (clip, m) => ({ P: clip.pts.map((p) => M.apply(m, p)), inv: !!clip.inv });
  /** Khung đường cắt dưới dạng đa tuyến (clipFr: chỉ in khi XCLIPFRAME = 1) */
  const frameEnt = (R, e) => ({ type: 'pline', closed: true, pts: R.P.map((p) => ({ x: p.x, y: p.y, b: 0 })), layer: e.layer, color: e.color, lt: 'CONTINUOUS', lw: e.lw, clipFr: true });
  /** Áp vùng cắt của tham chiếu e lên các đối tượng con đã bung */
  function apply(ents, e, m, doc) {
    const R = region(e.clip, m), out = [];
    for (const x of ents) for (const q of e.clip.fb ? depthCut(e.clip, x, doc) : [x]) for (const y of clipEnt(q, R, doc, q === x ? CAD.Blocks.childBox(x, doc) : E.bbox(q, doc))) out.push(y);
    if (frameOf(doc)) out.push(frameEnt(R, e));
    return out;
  }
  const meet = (a, b) => ({ minx: Math.max(a.minx, b.minx), miny: Math.max(a.miny, b.miny), maxx: Math.min(a.maxx, b.maxx), maxy: Math.min(a.maxy, b.maxy) });
  /** Khung bao tham chiếu có vùng cắt, b: khung bao khi chưa cắt */
  function clipBox(b, e, m, doc) {
    const R = region(e.clip, m), q = boxOf(R.P); const fr = frameOf(doc);
    if (R.inv) return fr ? G.bboxUnion(b, q) : b;
    if (fr) return { minx: q.minx, miny: q.miny, maxx: q.maxx, maxy: q.maxy };
    const c = meet(b, q); return c.minx <= c.maxx && c.miny <= c.maxy ? c : { minx: e.p.x, miny: e.p.y, maxx: e.p.x, maxy: e.p.y };
  }

  /* ---------- Cắt cho bộ vẽ ---------- */
  /** Đường cắt vào ngữ cảnh canvas (gọi trong save/restore), at(p) → [x, y] */
  function toCanvas(c, L, at) {
    for (const R of L) {
      c.beginPath(); if (R.inv) { const k = 1e5 * scaleOf(R.P), o = R.P[0]; [[-k, -k], [k, -k], [k, k], [-k, k]].forEach(([dx, dy], i) => { const q = at({ x: o.x + dx, y: o.y + dy }); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); c.closePath(); }
      R.P.forEach((p, i) => { const q = at(p); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); c.closePath(); c.clip('evenodd');
    }
  }
  /** Đường gấp khúc phẳng [x0, y0, x1, y1…] → các đường con còn hiện */
  function clipFlat(L, polys) {
    let cur = polys;
    for (const R of L) {
      const out = [];
      for (const f of cur) { const pts = []; for (let i = 0; i + 1 < f.length; i += 2) pts.push({ x: f[i], y: f[i + 1] }); if (pts.length < 2) continue; const q = clipPts(R, pts, false); if (!q) out.push(f); else for (const p of q) { const a = []; for (const v of p) a.push(v.x, v.y); out.push(a); } }
      cur = out;
    }
    return cur;
  }
  /** Các đoạn rời [x0, y0, x1, y1, …] (đường mẫu mặt cắt) */
  function clipSegs(L, S) {
    let cur = S;
    for (const R of L) {
      const out = [];
      for (let i = 0; i + 3 < cur.length; i += 4) { const a = { x: cur[i], y: cur[i + 1] }, b = { x: cur[i + 2], y: cur[i + 3] }; for (const [s, e] of runs(R, segCuts(R.P, a, b), (t) => lerp(a, b, t))) { const p = lerp(a, b, s), q = lerp(a, b, e); out.push(p.x, p.y, q.x, q.y); } }
      cur = out;
    }
    return cur;
  }
  /** Tam giác phủ phần còn hiện quanh khung b (đa giác lõm, vùng đảo đều được): [[ax, ay, bx, by, cx, cy], …], cùng chiều dương */
  function cover(R, b) {
    const m = Math.max(b.maxx - b.minx, b.maxy - b.miny, scaleOf(R.P)); const q = boxOf(R.P); const u = G.bboxUnion(b, q);
    const pls = R.inv ? [[{ x: u.minx - m, y: u.miny - m }, { x: u.maxx + m, y: u.miny - m }, { x: u.maxx + m, y: u.maxy + m }, { x: u.minx - m, y: u.maxy + m }], R.P] : [R.P];
    const T = CAD.GL.fillTris(pls), out = [];
    for (let i = 0; i + 5 < T.length; i += 6) { const s = (T[i + 2] - T[i]) * (T[i + 5] - T[i + 1]) - (T[i + 3] - T[i + 1]) * (T[i + 4] - T[i]); if (s === 0) continue; out.push(s > 0 ? [T[i], T[i + 1], T[i + 2], T[i + 3], T[i + 4], T[i + 5]] : [T[i], T[i + 1], T[i + 4], T[i + 5], T[i + 2], T[i + 3]]); }
    return out;
  }
  /** Cắt tam giác: T = mảng đỉnh, mỗi đỉnh st số (x, y, rồi các giá trị nội suy như toạ độ ảnh chữ). Trả mảng đỉnh tam giác mới */
  function clipTris(L, T, st) {
    let cur = Array.from(T);
    for (const R of L) {
      if (!cur.length) break;
      const b = G.bboxEmpty(); for (let i = 0; i < cur.length; i += st) G.bboxAdd(b, { x: cur[i], y: cur[i + 1] });
      const C = cover(R, b), out = [];
      for (let i = 0; i + 3 * st <= cur.length; i += 3 * st) {
        const v = [cur.slice(i, i + st), cur.slice(i + st, i + 2 * st), cur.slice(i + 2 * st, i + 3 * st)];
        const x0 = Math.min(v[0][0], v[1][0], v[2][0]), x1 = Math.max(v[0][0], v[1][0], v[2][0]), y0 = Math.min(v[0][1], v[1][1], v[2][1]), y1 = Math.max(v[0][1], v[1][1], v[2][1]);
        for (const c of C) {
          if (Math.max(c[0], c[2], c[4]) <= x0 || Math.min(c[0], c[2], c[4]) >= x1 || Math.max(c[1], c[3], c[5]) <= y0 || Math.min(c[1], c[3], c[5]) >= y1) continue;
          let p = v;
          for (let k = 0; k < 3 && p.length; k++) { // Sutherland–Hodgman: giữ bên trái từng cạnh của tam giác phủ
            const ax = c[2 * k], ay = c[2 * k + 1], bx = c[(2 * k + 2) % 6], by = c[(2 * k + 3) % 6]; const side = (q) => (bx - ax) * (q[1] - ay) - (by - ay) * (q[0] - ax); const o = [];
            for (let i2 = 0; i2 < p.length; i2++) { const a = p[i2], d = p[(i2 + 1) % p.length], sa = side(a), sd = side(d); if (sa >= 0) o.push(a); if ((sa > 0 && sd < 0) || (sa < 0 && sd > 0)) { const t = sa / (sa - sd); o.push(a.map((w, z) => w + (d[z] - w) * t)); } }
            p = o;
          }
          for (let k = 1; k + 1 < p.length; k++) out.push(...p[0], ...p[k], ...p[k + 1]);
        }
      }
      cur = out;
    }
    return cur;
  }

  /* ---------- Dạng lưu của AutoCAD (SPATIAL_FILTER) ---------- */
  /** Cắt đảo: AutoCAD cất đa giác "khoá lỗ" (khung ngoài nối vào đường cắt qua một khe rất hẹp) để bản cũ cũng hiện đúng.
   *  box: khung bao nội dung khối; trả về các đỉnh, đi từ đỉnh thấp nhất của đường cắt */
  function keyhole(pts, box) {
    let P = pts.map((p) => ({ x: p.x, y: p.y })); let ar = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) ar += P[j].x * P[i].y - P[i].x * P[j].y; if (ar < 0) P.reverse();
    let k = 0; P.forEach((p, i) => { if (p.y < P[k].y || (p.y === P[k].y && p.x > P[k].x)) k = i; }); P = P.slice(k).concat(P.slice(0, k));
    const q = boxOf(P), b = G.bboxValid(box) ? G.bboxUnion(box, q) : q; const m = 0.1 * Math.max(b.maxx - b.minx, b.maxy - b.miny, 1e-6), g = 1e-6 * scaleOf(P); const v = P[0];
    const x0 = b.minx - m, x1 = b.maxx + m, y0 = b.miny - m, y1 = b.maxy + m;
    return [...P.slice(1), { x: v.x - g, y: v.y }, { x: v.x - g, y: y0 }, { x: x0, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 }, { x: x1, y: y0 }, { x: v.x, y: y0 }, v];
  }
  /** Đỉnh đường cắt đọc từ tệp: 2 điểm = hai góc hình chữ nhật */
  const fromCorners = (P) => (P.length === 2 ? [P[0], { x: P[1].x, y: P[0].y }, P[1], { x: P[0].x, y: P[1].y }] : P);

  /** Tên (chữ hoa) các khối nằm trong tham chiếu có mặt cắt trước/sau: khi lưu giữ cao độ của nội dung, vì cao độ quyết định phần nào còn hiện */
  function depthBlocks(doc) {
    const S = new Set(), go = (n) => { const k = String(n).toUpperCase(), b = doc.blocks[k]; if (!b || S.has(k)) return; S.add(k); for (const x of b.ents) if (x.type === 'insert') go(x.name); };
    const at = (L) => { for (const x of L || []) if (x.type === 'insert' && ((x.clip && x.clip.fb) || (x.o3 && CAD.Blocks.lifted(x, doc)))) go(x.name); }; // có mặt cắt Z, hoặc nằm nghiêng mà nội dung có cao độ riêng
    at(doc.model); for (const l of doc.layouts || []) at(l.ents); for (const k in doc.blocks) at(doc.blocks[k].ents); return S;
  }
  CAD.XClip = { depthBlocks, inDepth, depthCut, setDepth, active, frameOf, region, apply, clipBox, clipEnt, clipPts, keeps, keepsAll, boxRel, toCanvas, clipFlat, clipSegs, clipTris, keyhole, fromCorners };
})(typeof globalThis !== 'undefined' ? (globalThis.CAD = globalThis.CAD || {}) : (self.CAD = self.CAD || {}));
