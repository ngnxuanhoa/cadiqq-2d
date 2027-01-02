/* CADIQQ 2D — Vùng (REGION): mặt phẳng giới hạn bởi các vòng kín (vòng ngoài + lỗ), như AutoCAD.
 * Đối tượng: { type: 'region', loops: [[{x, y, b}…]…], cu?, acis?: { sab: 'HEX' } | { sat: '…' } }
 *   loops: đường bao từng vòng (đỉnh + độ phình cung tròn, như đa tuyến kín; cung elip, spline chia thành các cung tròn ngắn để vẽ, chọn)
 *   cu?: các đường cong thật [[số vòng, đỉnh đầu, số cạnh, đường cong]…], đi theo chiều của vòng: elip { c, u, v, t0, t1 } = c + u·cos t + v·sin t (t0 < t1),
 *        hoặc spline { deg, knots, ctrl, w }. Diện tích, hợp / trừ / giao, ghi tệp, phá vỡ tính trên đường cong thật (rust/glkern/src/rcv.rs).
 *        Trong tệp này, mỗi vòng mang đường cong của nó ở thuộc tính loop.cu = [[đỉnh đầu, số cạnh, đường cong]…].
 *   acis: dữ liệu ACIS gốc đọc từ file, giữ nguyên để ghi lại chính xác; bỏ đi khi hình bị sửa (lúc ghi sẽ dựng lại từ loops)
 * Vẽ / chọn / bắt điểm theo từng vòng như một đa tuyến kín; diện tích = vòng ngoài − lỗ. */
(function (CAD) {
  'use strict';
  const E = CAD.E, G = CAD.G;
  const isR = (e) => e && e.type === 'region';
  /** Các vòng dưới dạng đa tuyến kín (mang thuộc tính hiển thị của vùng) */
  const pls = (e) => full(e).map((L) => ({ type: 'pline', closed: true, pts: L, layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, lts: e.lts, ...CAD.E.trp(e) }));
  E.regionPls = pls;

  /* ---------- Cạnh cong thật ---------- */
  const isS = (k) => !!k.ctrl;
  const revCv = (k) => { if (!isS(k)) return { c: k.c, u: k.u, v: { x: -k.v.x, y: -k.v.y }, t0: -k.t1, t1: -k.t0 }; const n = k.knots, s = n[0] + n[n.length - 1], o = { deg: k.deg, knots: n.map((x) => s - x).reverse(), ctrl: k.ctrl.slice().reverse() }; if (k.w) o.w = k.w.slice().reverse(); return o; };
  const mapCv = (k, m) => { if (isS(k)) return Object.assign({}, k, { ctrl: k.ctrl.map((p) => CAD.M.apply(m, p)) }); return { c: CAD.M.apply(m, k.c), u: CAD.M.vec(m, k.u), v: CAD.M.vec(m, k.v), t0: k.t0, t1: k.t1 }; };
  const packCv = (L, k) => { if (!isS(k)) { L.push(0, k.c.x, k.c.y, k.u.x, k.u.y, k.v.x, k.v.y, k.t0, k.t1); return; } L.push(1, k.deg, k.knots.length, ...k.knots, k.ctrl.length); for (const p of k.ctrl) L.push(p.x, p.y); const w = k.w || []; L.push(w.length, ...w); };
  const packL = (L, l) => { L.push(l.length); for (const p of l) L.push(p.x, p.y, p.b || 0); const c = l.cu || []; L.push(c.length); for (const [i, n, k] of c) { L.push(i, n); packCv(L, k); } return L; };
  const packReg = (L, loops) => { L.push(loops.length); for (const l of loops) packL(L, l); return L; };
  /** Kết quả từ rcv.rs → các vòng (kèm loop.cu) */
  function readReg(R, i) {
    const out = [], pt = () => { const p = { x: R[i], y: R[i + 1] }; i += 2; return p; }, nums = () => { const n = R[i++], a = Array.from(R.subarray(i, i + n)); i += n; return a; };
    for (let k = R[i++]; k-- > 0;) {
      const l = []; for (let n = R[i++]; n-- > 0; i += 3) l.push({ x: R[i], y: R[i + 1], b: R[i + 2] }); const c = [];
      for (let m = R[i++]; m-- > 0;) { const a = R[i++], n = R[i++]; let q; if (R[i++] === 0) { q = { c: pt(), u: pt(), v: pt(), t0: R[i], t1: R[i + 1] }; i += 2; } else { q = { deg: R[i++], knots: nums(), ctrl: [] }; for (let z = R[i++]; z-- > 0;) q.ctrl.push(pt()); const w = nums(); if (w.length) q.w = w; } c.push([a, n, q]); }
      if (c.length) l.cu = c; out.push(l);
    } return out;
  }
  E.regionRead = readReg; E.regionPack = packReg;
  const rcv = (L) => CAD.Curves.kern(L, 'rcv_run');
  /** Các vòng mà mỗi cạnh là { x, y, b, cv? } → các vòng có đường cong đã chia điểm; null nếu dữ liệu hỏng */
  const build = (S) => { const R = rcv(packReg([0], S.map((l) => { const o = l.map((p) => ({ x: p.x, y: p.y, b: p.b || 0 })), c = []; l.forEach((p, i) => { if (p.cv) c.push([i, 1, p.cv]); }); if (c.length) o.cu = c; return o; }))); return R.length ? readReg(R, 0) : null; };
  E.regionBuild = (S) => (S.some((l) => l.some((p) => p.cv)) ? build(S) : S.map((l) => l.map((p) => ({ x: p.x, y: p.y, b: p.b || 0 }))));
  /** Các vòng (loop.cu) → phần hình của đối tượng vùng */
  const ent = (loops) => { const cu = []; loops.forEach((l, i) => { for (const c of l.cu || []) cu.push([i, ...c]); }); const o = { loops: loops.map((l) => l.slice()) }; if (cu.length) o.cu = cu; return o; };
  E.regionEnt = (loops) => Object.assign({ type: 'region' }, ent(loops));
  const memo = new WeakMap();
  /** Các vòng của vùng kèm loop.cu. Đỉnh đã bị sửa không theo đường cong (không còn khớp) thì bỏ đường cong của vòng đó */
  function full(e) {
    if (!(e.cu && e.cu.length) && !e.af) return e.loops || [];
    const key = e.af ? e.af.join() : ''; const c = memo.get(e.loops); if (c && c.cu === e.cu && c.key === key) return c.v;
    const s = e.af ? CAD.Curves.unaf(E.clone({ type: 'region', loops: e.loops, ...(e.cu ? { cu: e.cu } : {}), af: e.af })) : e;
    const v = s.loops.map((l, i) => { const o = l.slice(), k = (s.cu || []).filter((q) => q[0] === i).map((q) => q.slice(1)).sort((a, b) => a[0] - b[0]); if (k.length) { o.cu = k; if (rcv(packReg([2], [o]))[0] !== 1) delete o.cu; } return o; });
    memo.set(e.loops, { cu: e.cu, key, v }); return v;
  }
  E.regionFull = full;
  /** Phép phóng lệch m: cung tròn thành cung elip thật (sửa tại chỗ) */
  E.regionAffine = (e, m) => {
    const r = build(full(e).map((l) => { const o = []; for (let i = 0, k = 0; i < l.length;) {
      const p = CAD.M.apply(m, l[i]), c = l.cu && l.cu[k]; if (c && c[0] === i) { o.push({ x: p.x, y: p.y, b: 0, cv: mapCv(c[2], m) }); i += c[1]; k++; continue; }
      const b = l[i].b || 0; let cv; if (Math.abs(b) > 1e-12) { const q = l[(i + 1) % l.length], h = (1 - b * b) / (4 * b), z = { x: (l[i].x + q.x) / 2 - (q.y - l[i].y) * h, y: (l[i].y + q.y) / 2 + (q.x - l[i].x) * h }, a = G.ang(z, l[i]), w = 4 * Math.atan(b), R = G.dist(z, l[i]); cv = { c: z, u: { x: R, y: 0 }, v: { x: 0, y: R }, t0: a, t1: a + w }; if (w < 0) cv = { c: z, u: cv.u, v: { x: 0, y: -R }, t0: -a, t1: -a - w }; cv = mapCv(cv, m); }
      o.push({ x: p.x, y: p.y, b: 0, ...(cv ? { cv } : {}) }); i++;
    } return o; })); if (!r) throw new Error('WebAssembly: glkern'); delete e.acis; delete e.cu; return Object.assign(e, ent(r));
  };
  /** Đường cong của vùng → đối tượng elip (ngược chiều kim đồng hồ) hoặc spline; cw: vòng đi ngược chiều của elip đó */
  const toEnt = (k) => {
    if (isS(k)) return { type: 'spline', deg: k.deg, knots: k.knots.slice(), ctrl: k.ctrl.map((p) => ({ x: p.x, y: p.y })), ...(k.w ? { w: k.w.slice() } : {}) };
    const e = CAD.Curves.eTransform({ type: 'ellipse', c: { x: 0, y: 0 }, maj: { x: 1, y: 0 }, ratio: 1, t1: k.t0, t2: k.t1 }, [k.u.x, k.u.y, k.v.x, k.v.y, k.c.x, k.c.y]); if (G.cross(k.u, k.v) < 0) e.cw = true; return e;
  };
  E.regionCurve = toEnt;
  /** Elip, spline → đường cong của vùng */
  const ofEnt = (e) => { if (e.type === 'spline') return { deg: e.deg, knots: e.knots, ctrl: e.ctrl, ...(e.w ? { w: e.w } : {}) }; const A = CAD.Curves.eAxes(e), t0 = e.t1 || 0; return { c: { x: e.c.x, y: e.c.y }, u: G.mul(A.u, A.a), v: G.mul(A.v, A.b), t0, t1: t0 + CAD.Curves.eSweep(e) }; };
  /** Các vòng đỉnh dò được trên bản vẽ → các vòng mang đường cong thật của những elip, spline trong ents */
  E.regionRecover = (loops, ents) => { const C = ents.filter((e) => e && CAD.Curves.isCurve(e)); if (!C.length) return loops; const L = [1, C.length]; for (const e of C) packCv(L, ofEnt(e)); packReg(L, loops);
    const O = ents.filter((e) => e && !CAD.Curves.isCurve(e)).map((e) => [e, E.bbox(e)]); for (const l of loops) l.forEach((p, i) => { const q = l[(i + 1) % l.length], b = (p.b || 0) / 2, m = { x: (p.x + q.x) / 2 + (q.y - p.y) * b, y: (p.y + q.y) / 2 - (q.x - p.x) * b }, t = 1e-9 * (1 + Math.abs(m.x) + Math.abs(m.y)); L.push(O.some(([e, B]) => m.x >= B.minx - t && m.x <= B.maxx + t && m.y >= B.miny - t && m.y <= B.maxy + t && E.hitDist(e, m, CAD.curDoc) <= t) ? 0 : 1); });
    const R = rcv(L); return R.length ? readReg(R, 0) : loops; };

  /** Diện tích có dấu của một vòng (dương: ngược chiều kim đồng hồ), tính cả các cung */
  const loopArea = (L) => {
    let a = 0; const n = L.length, { x, y } = L[0] || { x: 0, y: 0 }; // tính quanh đỉnh đầu: toạ độ lớn không làm mất chữ số
    for (let i = 0; i < n; i++) {
      const p = L[i], q = L[(i + 1) % n]; a += ((p.x - x) * (q.y - y) - (q.x - x) * (p.y - y)) / 2;
      const b = p.b || 0; if (Math.abs(b) > 1e-12) { const th = 4 * Math.atan(Math.abs(b)); const c = Math.hypot(q.x - p.x, q.y - p.y); const r = c / (2 * Math.sin(th / 2)); a += Math.sign(b) * r * r * (th - Math.sin(th)) / 2; }
    }
    return a;
  };
  /** Đa giác xấp xỉ của vòng (thêm điểm giữa cung) để thử điểm trong/ngoài */
  const approx = (L) => {
    const o = []; const n = L.length;
    for (let i = 0; i < n; i++) {
      const p = L[i], q = L[(i + 1) % n]; o.push(p);
      if (Math.abs(p.b || 0) > 1e-9) { // điểm giữa cung theo thứ tự p → q (bulgeArc trả a1 → a2 theo chiều dương; cung âm thì đi ngược)
        const a = G.bulgeArc(p, q, p.b); const sw = G.sweep(a.a1, a.a2); const mid = [];
        for (let k = 1; k < 8; k++) mid.push(G.polar(a.c, a.a1 + sw * k / 8, a.r));
        if (p.b < 0) mid.reverse(); o.push(...mid);
      }
    }
    return o;
  };
  const inPoly = (P, p) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  /** Độ sâu lồng nhau của từng vòng (0: vòng ngoài, 1: lỗ, 2: đảo trong lỗ…) và vòng chứa trực tiếp */
  function nesting(loops) {
    const A = loops.map(approx); const ar = loops.map((L) => Math.abs(loopArea(L)));
    // vài cạnh, lấy theo số đông: hai vòng có thể chạm nhau đúng giữa một cạnh
    const probe = (L, k) => { const p = L[k], q = L[(k + 1) % L.length]; return { x: (p.x + q.x) / 2 + (q.y - p.y) * 1e-9, y: (p.y + q.y) / 2 - (q.x - p.x) * 1e-9 }; };
    return loops.map((L, i) => {
      const a = A[i], n = a.length, pt = [0, Math.floor(n / 3), Math.floor(2 * n / 3)].map((k) => probe(a, k)), isIn = (P) => { const u = inPoly(P, pt[0]); return inPoly(P, pt[1]) === u ? u : inPoly(P, pt[2]); }; let depth = 0, parent = -1;
      for (let j = 0; j < loops.length; j++) if (j !== i && ar[j] > ar[i] && isIn(A[j])) { depth++; if (parent < 0 || ar[j] < ar[parent]) parent = j; }
      return { depth, parent };
    });
  }
  /** Đảo chiều một vòng (đỉnh ngược lại, độ phình đổi dấu và dời theo cạnh) */
  const revLoop = (L) => { const n = L.length; const o = []; if (L.cu) { for (let j = 0; j < n; j++) { const k = (n - j) % n; o.push({ x: L[k].x, y: L[k].y, b: -(L[(k - 1 + n) % n].b || 0) }); } o.cu = L.cu.map(([i, c, k]) => [(n - (i + c) % n) % n, c, revCv(k)]).sort((a, b) => a[0] - b[0]); return o; } for (let k = n - 1; k >= 0; k--) o.push({ x: L[k].x, y: L[k].y, b: -(L[(k - 1 + n) % n].b || 0) }); return o; };
  /** Chuẩn hoá: vòng ngoài ngược chiều kim đồng hồ, lỗ cùng chiều; trả kèm nhóm mặt [{outer, holes}] */
  function faces(loops) {
    const N = nesting(loops); const L2 = loops.map((L, i) => { const ccw = loopArea(L) > 0; const want = N[i].depth % 2 === 0; return ccw === want ? L : revLoop(L); });
    const F = []; const at = new Map();
    L2.forEach((L, i) => { if (N[i].depth % 2 === 0) { at.set(i, F.length); F.push({ outer: L, holes: [] }); } });
    L2.forEach((L, i) => { if (N[i].depth % 2 === 1) { const f = at.get(N[i].parent); if (f != null) F[f].holes.push(L); else F.push({ outer: revLoop(L), holes: [] }); } });
    return F;
  }
  E.regionFaces = faces;
  E.regionLoopArea = loopArea;
  /** Diện tích có dấu, chu vi của một vòng theo đường cong thật */
  const exM = new WeakMap(), exact = (L) => { if (!L.cu) return [loopArea(L)]; let R = exM.get(L); if (!R) { R = CAD.Curves.kern(packReg([], [L]), 'rbool_mass'); if (!R.length) return [loopArea(L)]; exM.set(L, R); } return R; };
  /** Diện tích: tổng vòng ngoài trừ lỗ (theo độ sâu lồng nhau) */
  const areaOf = (e) => { const Z = full(e), N = nesting(Z); return Z.reduce((s, L, i) => s + (N[i].depth % 2 ? -1 : 1) * Math.abs(exact(L)[0]), 0); };
  const each = (e, f) => { for (const p of pls(e)) f(p); };
  const merge = (lists) => { const o = { end: [], mid: [], cen: [], qua: [], node: [], ins: [] }; for (const s of lists) for (const k of Object.keys(s)) (o[k] = o[k] || []).push(...s[k]); return o; };

  const base = Object.assign({}, E);
  E.prims = (e, doc) => isR(e) ? pls(e).flatMap((p) => base.prims(p, doc)) : base.prims(e, doc);
  E.tess = (e, doc) => isR(e) ? pls(e).flatMap((p) => base.tess(p, doc)) : base.tess(e, doc);
  E.bbox = (e, doc) => { if (!isR(e)) return base.bbox(e, doc); const b = G.bboxEmpty(); if (e.cu || e.af) { for (const L of full(e)) { const R = L.cu && exact(L), q = R && R.length > 5 ? { minx: R[2], miny: R[3], maxx: R[4], maxy: R[5] } : base.bbox({ type: 'pline', closed: true, pts: L }, doc); G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); } return b; } each(e, (p) => { const q = base.bbox(p, doc); G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); }); return b; };
  // như AutoCAD: chọn vùng bằng cách bấm lên đường bao (không bấm vào lòng vùng)
  E.hitDist = (e, p, doc) => isR(e) ? Math.min(Infinity, ...pls(e).map((q) => base.hitDist(q, p, doc))) : base.hitDist(e, p, doc);
  E.crossRect = (e, r, doc) => isR(e) ? pls(e).some((q) => base.crossRect(q, r, doc)) : base.crossRect(e, r, doc);
  E.snapPts = (e, doc) => isR(e) && (e.cu || e.af) ? merge(E.explode(e, doc).map((q) => E.snapPts(q, doc))) : isR(e) ? merge(pls(e).map((q) => base.snapPts(q, doc))) : base.snapPts(e, doc);
  // một nắm ở trọng tâm như AutoCAD; kéo nắm = dời cả vùng
  const ctr = new WeakMap(), center = (e) => {
    const k = e.af ? e.af.join() : '', c = ctr.get(e.loops); if (c && c.cu === e.cu && c.k === k) return { x: c.p.x, y: c.p.y };
    let m = null; try { m = E.regionMass([e]); } catch (z) { /* chưa nạp WebAssembly: tâm khung bao */ } const b = m && Number.isFinite(m.cx) && Number.isFinite(m.cy) ? null : E.bbox(e);
    const p = b ? { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 } : { x: m.cx, y: m.cy }; if (!b) ctr.set(e.loops, { cu: e.cu, k, p }); return { x: p.x, y: p.y };
  };
  E.grips = (e, doc) => isR(e) ? [center(e)] : base.grips(e, doc);
  E.moveGrip = (e, i, p, doc) => { if (!isR(e)) return base.moveGrip(e, i, p, doc); const c = center(e); return E.transform(e, CAD.M.translate(p.x - c.x, p.y - c.y)); };
  E.transform = (e, m) => {
    if (!isR(e)) return base.transform(e, m);
    const M = CAD.M; const mir = M.det(m) < 0;
    e.loops = e.loops.map((L) => L.map((p) => { const q = M.apply(m, p); return { x: q.x, y: q.y, b: mir ? -(p.b || 0) : (p.b || 0) }; }));
    if (e.cu) e.cu = e.cu.map(([l, i, n, k]) => [l, i, n, mapCv(k, m)]);
    delete e.acis; // hình đã đổi: khi ghi dựng lại ACIS từ các vòng
    return e;
  };
  // phá vỡ như AutoCAD: thành các đoạn thẳng, cung tròn, cung elip, spline
  const parts = (e) => full(e).flatMap((L) => {
    const A = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, lts: e.lts, ...CAD.E.trp(e) }; if (!L.cu) return [{ type: 'pline', closed: true, pts: L, ...A }];
    const o = []; let run = null; for (let i = 0, k = 0; i < L.length;) { const c = L.cu[k]; if (c && c[0] === i) { if (run) { run.push({ x: L[i].x, y: L[i].y, b: 0 }); run = null; } const q = toEnt(c[2]); delete q.cw; o.push(Object.assign(q, A)); i += c[1]; k++; continue; } if (!run) o.push({ type: 'pline', closed: false, pts: run = [], ...A }); run.push(L[i]); i++; if (i === L.length) run.push({ x: L[0].x, y: L[0].y, b: 0 }); } return o;
  });
  E.explode = (e, doc) => isR(e) ? parts(e).flatMap((p) => p.type !== 'pline' ? [JSON.parse(JSON.stringify(p))] : base.explode(Object.assign(p, { lt: e.lt, lw: e.lw }), doc) || []) : base.explode(e, doc);
  E.area = (e) => { if (isR(e)) return areaOf(e); if (e.type === 'spline' && CAD.Curves.sClosedGeom(e)) { try { const r = E.regionAs(e); if (r) return areaOf(r); } catch (z) { /* chưa nạp WebAssembly: tính theo đa giác */ } } return base.area(e); };
  E.length = (e) => isR(e) && (e.cu || e.af) ? full(e).reduce((s, L) => s + (L.cu ? exact(L)[1] : base.length({ type: 'pline', closed: true, pts: L })), 0) : isR(e) ? pls(e).reduce((s, p) => s + base.length(p), 0) : base.length(e);
  E.TYPE_NAMES.region = 'Vùng (Region)';

  const packLoops = (L, e) => { const F = faces(full(e)).flatMap((f) => [f.outer, ...f.holes]); return packReg(L, F); };
  /** Hợp ('union'), giao ('intersect'), trừ ('subtract': nhóm A trừ nhóm B) các vùng → các vòng kèm loop.cu (đưa vào E.regionEnt; [] nếu không còn gì); null nếu không dựng được. rust/glkern/src/rbool.rs, rcv.rs */
  E.regionBool = (op, A, B = []) => {
    const all = [...A, ...B], L = [{ union: 0, intersect: 1, subtract: 2 }[op], A.length, all.length]; for (const e of all) packLoops(L, e);
    const R = CAD.Curves.kern(L, 'rbool_run'); if (!R.length) throw new Error('WebAssembly: glkern'); if (!R[0]) return null;
    return readReg(R, 1);
  };
  /** Đặc trưng hình học của một vùng, hoặc của nhiều vùng cộng lại (MASSPROP) */
  E.regionMass = (ents) => {
    let s = null; for (const e of ents) {
      const R = CAD.Curves.kern(packLoops([], e), 'rbool_mass'); if (R.length < 14) continue; const q = { area: R[0], len: R[1], minx: R[2], miny: R[3], maxx: R[4], maxy: R[5], sx: R[0] * R[6], sy: R[0] * R[7], ix: R[8], iy: R[9], ixy: R[10], cx: R[6], cy: R[7], jx: R[11], jy: R[12], jxy: R[13] };
      if (!s) { s = q; continue; } const a = s.area + q.area, cx = (s.sx + q.sx) / a, cy = (s.sy + q.sy) / a, far = (u) => [u.jx + u.area * (u.cy - cy) ** 2, u.jy + u.area * (u.cx - cx) ** 2, u.jxy + u.area * (u.cx - cx) * (u.cy - cy)], [f, g] = [far(s), far(q)];
      s = { area: a, len: s.len + q.len, minx: Math.min(s.minx, q.minx), miny: Math.min(s.miny, q.miny), maxx: Math.max(s.maxx, q.maxx), maxy: Math.max(s.maxy, q.maxy), sx: s.sx + q.sx, sy: s.sy + q.sy, ix: s.ix + q.ix, iy: s.iy + q.iy, ixy: s.ixy + q.ixy, cx, cy, jx: f[0] + g[0], jy: f[1] + g[1], jxy: f[2] + g[2] };
    }
    if (!s) return null; const d = (s.jx - s.jy) / 2, r = Math.hypot(d, s.jxy), m = (s.jx + s.jy) / 2;
    // mô men tích: −∫xy dA như AutoCAD in ra. Trục chính: I ứng với hướng gần trục X hơn như AutoCAD
    const t = r <= 1e-9 * Math.abs(m) ? 0 : Math.atan2(-s.jxy, Math.abs(d)) / 2 * (d < 0 ? -1 : 1), k = d < 0 ? -1 : 1;
    return Object.assign(s, { ixy: -s.ixy, kx: Math.sqrt(s.ix / s.area), ky: Math.sqrt(s.iy / s.area), i1: m + k * r, i2: m - k * r, ang: t });
  };

  /** Hình giới hạn bởi một đa tuyến, spline, elip, đường tròn hoặc vùng → đối tượng vùng (đường cong thật); đường hở được khép bằng đoạn thẳng nối hai đầu. null nếu không có diện tích */
  E.regionAs = (e) => {
    if (isR(e)) return e; if (e.af) return null; let l;
    if (e.type === 'circle') l = E.regionLoopOf(e);
    else if (e.type === 'pline') { l = e.pts.map((p) => ({ x: p.x, y: p.y, b: p.b || 0 })); if (!e.closed && l.length) l[l.length - 1].b = 0; l = l.filter((p, i) => !G.eq(p, l[(i + 1) % l.length], 1e-12)); }
    else if (e.type === 'spline' || (e.type === 'ellipse' && CAD.Curves.eFull(e) && !e.tz)) {
      const k = ofEnt(e); if (e.type === 'ellipse') { const R = build([[{ ...CAD.Curves.ePt(e, k.t0), b: 0, cv: k }]]); return R && R.length ? E.regionEnt(R) : null; }
      const D = CAD.Curves.sDom(e), a = CAD.Curves.sPt(e, D[0]), z = CAD.Curves.sPt(e, D[1]), R = build([[{ x: a.x, y: a.y, b: 0, cv: k }, ...(G.eq(a, z, 1e-9) ? [] : [{ x: z.x, y: z.y, b: 0 }])]]); return R && R.length ? E.regionEnt(R) : null;
    }
    return l && l.length > 1 ? E.regionEnt([l]) : null;
  };
  /** Tâm hình học (trọng tâm phần bên trong) của đa tuyến kín, spline kín, vùng; null nếu hở, tự cắt (như AutoCAD) hoặc không có diện tích */
  E.geoCenter = (e) => {
    if (isR(e)) return center(e); const open = e.type === 'pline' ? !(e.closed || (e.pts.length > 2 && G.eq(e.pts[0], e.pts[e.pts.length - 1], 1e-9))) : e.type !== 'spline' || !CAD.Curves.sClosedGeom(e); if (open || e.ldr) return null;
    try { if ((e.pts || e.ctrl).length <= 5000 && E.regionLoops([e]).cross) return null; const r = E.regionAs(e), m = r && E.regionMass([r]); return m && Number.isFinite(m.cx) && Number.isFinite(m.cy) ? { x: m.cx, y: m.cy } : null; } catch (z) { return null; }
  };
  /** Diện tích như lệnh AREA của AutoCAD: đường hở tính như khép bằng đoạn thẳng. null nếu đối tượng không có diện tích */
  E.areaClosed = (e) => { if (e.type === 'pline' && !e.closed) return e.pts.length > 2 || e.pts.some((p) => p.b) ? E.area({ ...e, closed: true, pts: e.pts.map((p, i) => (i === e.pts.length - 1 ? { ...p, b: 0 } : p)) }) : 0; if (e.type === 'spline') { const r = E.regionAs(e); return r ? E.area(r) : null; } return E.area(e); };

  /** Đối tượng kín → vòng [{x, y, b}] (đa tuyến kín, tròn, elip đủ, spline kín); null nếu không kín */
  E.regionLoopOf = (e) => {
    if (e.type === 'pline' && (e.closed || (e.pts.length > 2 && G.eq(e.pts[0], e.pts[e.pts.length - 1], 1e-9)))) {
      let P = e.pts.map((p) => ({ x: p.x, y: p.y, b: p.b || 0 })); if (!e.closed) P = P.slice(0, -1);
      P = P.filter((p, i) => !G.eq(p, P[(i + 1) % P.length], 1e-12)); return P.length >= 2 ? P : null;
    }
    if (e.type === 'circle') return [{ x: e.c.x + e.r, y: e.c.y, b: 1 }, { x: e.c.x - e.r, y: e.c.y, b: 1 }];
    if (CAD.Curves && CAD.Curves.isCurve(e)) {
      const closed = e.type === 'ellipse' ? CAD.Curves.eFull(e) : CAD.Curves.sClosedGeom(e); if (!closed) return null;
      const P = CAD.Curves.curvePts(e).map((p) => ({ x: p.x, y: p.y, b: 0 })); P.pop(); return P.length >= 3 ? P : null;
    }
    return null;
  };
  /** Đường hở → các điểm [{x, y, b}]; null nếu loại đối tượng không tạo được vùng */
  const openPts = (e) => {
    if (e.type === 'line') return [{ x: e.p1.x, y: e.p1.y, b: 0 }, { x: e.p2.x, y: e.p2.y, b: 0 }];
    if (e.type === 'arc') return [{ ...G.polar(e.c, e.a1, e.r), b: Math.tan(G.sweep(e.a1, e.a2) / 4) }, { ...G.polar(e.c, e.a2, e.r), b: 0 }];
    if (e.type === 'pline') return e.pts.map((p) => ({ x: p.x, y: p.y, b: p.b || 0 }));
    return CAD.Curves.isCurve(e) ? CAD.Curves.curvePts(e).map((p) => ({ x: p.x, y: p.y, b: 0 })) : null;
  };
  /** Các đối tượng đã chọn → các vòng của vùng: đối tượng kín cho một vòng, đường hở chạm đầu nhau ghép thành vòng (rust/glkern/src/reg.rs).
   *  → { made: [{ loop, src: [đối tượng] }], used: Set đối tượng, cross: số vòng tự cắt } */
  E.regionLoops = (ents) => {
    const L = [0, 0], of = [], own = new Map(), made = [], used = new Set(); let cross = 0, big = 1;
    for (const e of ents) {
      const c = E.regionLoopOf(e), P = c ? [...c, { ...c[0], b: 0 }] : openPts(e); if (!P || P.length < 2) continue;
      if (c) own.set(of.length, c); of.push(e); L.push(P.length); for (const p of P) { L.push(p.x, p.y, p.b); big = Math.max(big, Math.abs(p.x), Math.abs(p.y)); }
    }
    // hai lượt: đối tượng kín đứng riêng (không ghép với nét chạm vào nó), rồi các đường hở
    const ask = (want) => {
      const M = [Math.max(1e-6, big * 1e-11), 0], id = []; for (let i = 2, k = 0; i < L.length; k++) { const n = 1 + 3 * L[i]; if (want(k)) { for (let j = 0; j < n; j++) M.push(L[i + j]); id.push(k); } i += n; }
      if (!id.length) return; M[1] = id.length; const R = CAD.Curves.kern(M, 'reg_run'); if (!R.length) throw new Error('WebAssembly: glkern');
      for (let i = 1, f = 0; f < R[0]; f++) {
        const ks = Array.from(R.subarray(i + 1, i + 1 + R[i]), (k) => id[k]); i += 1 + R[i]; const n = R[i++], loop = []; for (let j = 0; j < n; j++, i += 3) loop.push({ x: R[i], y: R[i + 1], b: R[i + 2] });
        if (!n) { cross++; continue; } const src = ks.map((k) => of[k]); made.push({ loop: E.regionRecover([own.get(ks[0]) || loop], src)[0], src }); for (const k of ks) used.add(of[k]);
      }
    };
    for (const k of own.keys()) ask((i) => i === k);
    ask((i) => !own.has(i)); return { made, used, cross };
  };
})(globalThis.CAD = globalThis.CAD || {});
