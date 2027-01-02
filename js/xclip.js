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
  const kern = (L) => CAD.Curves.kern(L, 'clp_run');
  /** Đối tượng nghiêng theo Z (đoạn, đa tuyến, spline có cao độ từng đỉnh) → các đoạn nằm giữa hai mặt cắt [[{x, y, z}…]…]; null: không biết cao độ dọc đối tượng */
  function depthRuns(x, hi, lo, a, b) {
    const V = x.type === 'line' ? x.zr : x.zv, L = [5, hi, lo, a, b, x.closed && x.type === 'pline' ? 1 : 0]; if (!V || V[0] === undefined) return null; const S = x.type === 'line' ? [x.p1, x.p2] : x.type === 'pline' ? x.pts : x.type === 'spline' ? x.ctrl : null; if (!S || S.length !== V.length) return null;
    if (x.type === 'spline') { const w = x.w || []; L.push(2, x.deg, x.knots.length, ...x.knots, S.length); for (const p of S) L.push(p.x, p.y); L.push(w.length, ...w); } else { L.push(1, S.length); for (const p of S) L.push(p.x, p.y, p.b || 0); } L.push(V.length, ...V);
    const R = kern(L), o = []; for (let i = 0; i < R.length;) { const P = []; for (let n = R[i++]; n--; i += 3) P.push({ x: R[i], y: R[i + 1], z: R[i + 2] }); o.push(P); } return o;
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
    const runs = x.zr[0] === x.zr[1] ? null : depthRuns(x, hi0, lo0, a, b); if (!runs) return [x];
    const own = {}; for (const k of ['id', 'layer', 'color', 'tr', 'lt', 'lw', 'lts', 'bk', 'ltgen']) if (x[k] !== undefined) own[k] = x[k];
    return runs.map((P) => (x.type === 'line' ? Object.assign({}, x, { p1: { x: P[0].x, y: P[0].y }, p2: { x: P[P.length - 1].x, y: P[P.length - 1].y }, zr: [P[0].z, P[P.length - 1].z] })
      : Object.assign({}, own, { type: 'pline', pts: P.map((p) => ({ x: p.x, y: p.y, b: 0 })), closed: false, zr: [Math.min(...P.map((p) => p.z)), Math.max(...P.map((p) => p.z))], zv: P.map((p) => p.z) })));
  }
  /** Đường dẫn nghiêng: nét cắt theo cao độ từng đỉnh, mũi tên giữ khi đỉnh đầu còn trong tầm */
  function cutLeader(c, x, doc) {
    const V = x.zv, parts = CAD.Leader.parts(x, doc) || [Object.assign({}, x, { ldr: undefined })]; if (!V || V.length !== x.pts.length) return [x]; const out = [];
    for (const y of parts) {
      if (y.type === 'dim') { if (inDepth(c, [V[0], V[0]])) out.push(Object.assign({}, y, { zr: [V[0], V[0]] })); continue; }
      const P = y.type === 'spline' ? CAD.Curves.sSamples(y).pts : y.pts, L = [6, V.length]; for (const p of x.pts) L.push(p.x, p.y); L.push(V.length, ...V, P.length); for (const p of P) L.push(p.x, p.y); const Z = Array.from(kern(L));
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
  // giữ JS: hỏi từng điểm khi rê chuột, bắt điểm; đường cắt thường chỉ vài đỉnh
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
  /* ---------- Cắt nét (rust/glkern/src/clp.rs) ---------- */
  const putR = (L, R) => { L.push(R.inv ? 1 : 0, R.P.length); for (const p of R.P) L.push(p.x, p.y); return L; };
  const putP = (L, pts, closed) => { L.push(closed ? 1 : 0, pts.length); for (const p of pts) L.push(p.x, p.y, p.b || 0); };
  /** Các đa tuyến con ở R[q.i] (q.i nhảy tới sau); null: còn nguyên */
  const readP = (R, q) => { let i = q.i, k = R[i++]; if (k < 0) { q.i = i; return null; } const out = []; while (k--) { const P = []; for (let n = R[i++]; n--; i += 3) P.push({ x: R[i], y: R[i + 1], b: R[i + 2] }); out.push(P); } q.i = i; return out; };
  /** Nhiều đa tuyến [pts, kín]… cắt theo R → mỗi đường: các đa tuyến con còn hiện, null khi còn nguyên */
  function clipMany(R, list) { const L = putR([0], R); for (const [P, c] of list) { L.push(3); putP(L, P, c); } const o = CAD.Curves.peek(L, 'clp_run'), q = { i: 0 }; return list.map(() => { q.i++; return readP(o, q); }); }
  /** Quan hệ khung bao với phần còn hiện: 1 = hiện cả, -1 = ẩn cả, 0 = vắt qua */
  const boxRel = (R, b) => { const L = putR([0], R); L.push(0, b.minx, b.miny, b.maxx, b.maxy); return CAD.Curves.peek(L, 'clp_run')[0]; };
  const clipPts = (R, pts, closed) => clipMany(R, [[pts, closed]])[0];
  const LINEAR = { line: 1, circle: 1, arc: 1, pline: 1, ellipse: 1, spline: 1, region: 1 };
  /** Cắt các đối tượng [đối tượng, khung bao]… (toạ độ thế giới) → danh sách đối tượng còn hiện. Cả lô hỏi Rust một lượt */
  function clipList(list, R, doc) {
    const Q = [], L = putR([0], R), out = []; for (const [x, box] of list) { const P = x.ldr || x.type === 'mleader' ? CAD.Leader.parts(x, doc) : null; if (P) for (const y of P) Q.push([y, E.bbox(y, doc)]); else Q.push([x, box]); }
    for (const [x, b] of Q) {
      const t = x.type; if (t === 'point') continue; const pl = t === 'pline' && !E.PW.has(x), ar = t === 'arc' || t === 'circle'; L.push(t === 'line' || pl ? 1 : ar ? 2 : 0, b.minx, b.miny, b.maxx, b.maxy);
      if (t === 'line') L.push(0, 2, x.p1.x, x.p1.y, 0, x.p2.x, x.p2.y, 0); else if (pl) putP(L, x.pts, x.closed); else if (ar) L.push(x.c.x, x.c.y, x.r, t === 'circle' ? 0 : x.a1, t === 'circle' ? TAU : G.sweep(x.a1, x.a2));
    }
    const o = CAD.Curves.peek(L, 'clp_run'), q = { i: 0 }, late = [];
    for (const [x] of Q) {
      const t = x.type; if (t === 'point') { if (keeps(R, x.p)) out.push(x); continue; } const rel = o[q.i++]; if (rel > 0) { out.push(x); continue; } if (rel !== 0) continue;
      if (t === 'line') { const P = readP(o, q); if (!P) out.push(x); else for (const [a, b] of P) out.push(Object.assign({}, x, { p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } })); continue; }
      if (t === 'arc' || t === 'circle') {
        const full = t === 'circle', a0 = full ? 0 : x.a1, w = full ? TAU : G.sweep(x.a1, x.a2), S = []; for (let n = o[q.i++]; n--; q.i += 2) S.push([o[q.i], o[q.i + 1]]); if (S.length === 1 && S[0][0] === 0 && S[0][1] === 1) { out.push(x); continue; }
        if (full && S.length > 1 && S[0][0] === 0 && S[S.length - 1][1] === 1) { const z = S.pop(); S[0] = [z[0] - 1, S[0][1]]; } // nối qua góc 0
        for (const [s, e] of S) out.push(Object.assign({}, x, { type: 'arc', c: { x: x.c.x, y: x.c.y }, r: x.r, a1: G.normAng(a0 + w * s), a2: G.normAng(a0 + w * e) })); continue;
      }
      if (t === 'pline' && !E.PW.has(x)) { const P = readP(o, q); if (!P) out.push(x); else for (const p of P) out.push(Object.assign({}, x, { pts: p, closed: false })); continue; }
      if (LINEAR[t] && t !== 'pline') { late.push([out.length, x]); out.push(null); continue; } // elip, spline, vùng: rời rạc hoá sau (dùng lại vùng nhớ của Rust)
      out.push(Object.assign({}, x, { clipP: (x.clipP || []).concat(R) })); // chữ, mặt cắt, kích thước, hình tô, đa tuyến có bề rộng: bộ vẽ cắt
    }
    if (!late.length) return out; const sub = new Map(), all = [];
    for (const [k, x] of late) { const src = x.type === 'region' ? E.regionPls(x).map((s) => [s.pts, !!s.closed]) : E.tess(x, doc).map((p) => [p.map((v) => ({ x: v.x, y: v.y, b: 0 })), false]); sub.set(k, [x, src, all.length]); all.push(...src); }
    const C = clipMany(R, all); return out.flatMap((y, k) => { const s = sub.get(k); if (!s) return [y]; const [x, src, at] = s, cut = C.slice(at, at + src.length); if (cut.every((c) => !c)) return [x]; const own = {}; for (const f of ['layer', 'color', 'tr', 'lt', 'lw', 'lts', 'bk']) if (x[f] !== undefined) own[f] = x[f]; return src.flatMap(([P, cl], i) => (cut[i] || [P]).map((p) => Object.assign({}, own, { type: 'pline', pts: p, closed: cut[i] ? false : cl }))); });
  }
  const clipEnt = (x, R, doc, box) => clipList([[x, box]], R, doc);
  /** Vùng cắt của tham chiếu theo toạ độ thế giới (m: ma trận khối → thế giới) */
  const region = (clip, m) => ({ P: clip.pts.map((p) => M.apply(m, p)), inv: !!clip.inv });
  /** Khung đường cắt dưới dạng đa tuyến (clipFr: chỉ in khi XCLIPFRAME = 1) */
  const frameEnt = (R, e) => ({ type: 'pline', closed: true, pts: R.P.map((p) => ({ x: p.x, y: p.y, b: 0 })), layer: e.layer, color: e.color, lt: 'CONTINUOUS', lw: e.lw, clipFr: true });
  /** Áp vùng cắt của tham chiếu e lên các đối tượng con đã bung */
  function apply(ents, e, m, doc) {
    const R = region(e.clip, m), out = [];
    const Q = []; for (const x of ents) for (const q of e.clip.fb ? depthCut(e.clip, x, doc) : [x]) Q.push([q, q === x ? CAD.Blocks.childBox(x, doc) : E.bbox(q, doc)]); for (const y of clipList(Q, R, doc)) out.push(y);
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
  const regs = (k, L) => { const o = [k, L.length]; for (const R of L) putR(o, R); return o; }, add = (o, T) => { for (let i = 0; i < T.length; i++) o.push(T[i]); return o; };
  /** Đường gấp khúc phẳng [x0, y0, x1, y1…] → các đường con còn hiện */
  function clipFlat(L, polys) { const o = regs(2, L); for (const f of polys) { o.push(f.length); add(o, f); } const R = kern(o), out = []; for (let i = 0; i < R.length;) { const n = R[i++]; out.push(R.subarray(i, (i += n))); } return out; }
  /** Các đoạn rời [x0, y0, x1, y1, …] (đường mẫu mặt cắt) */
  const clipSegs = (L, S) => kern(add(regs(1, L), S));
  /** Cắt tam giác: T = mảng đỉnh, mỗi đỉnh st số (x, y, rồi các giá trị nội suy như toạ độ ảnh chữ). Trả mảng đỉnh tam giác mới */
  function clipTris(L, T, st) { const o = regs(3, L); o.push(st); return kern(add(o, T)); }

  /* ---------- Dạng lưu của AutoCAD (SPATIAL_FILTER) ---------- */
  /** Cắt đảo: AutoCAD cất đa giác "khoá lỗ" (khung ngoài nối vào đường cắt qua một khe rất hẹp) để bản cũ cũng hiện đúng.
   *  box: khung bao nội dung khối; trả về các đỉnh, đi từ đỉnh thấp nhất của đường cắt */
  function keyhole(pts, box) { const v = G.bboxValid(box), L = [4, v ? 1 : 0, v ? box.minx : 0, v ? box.miny : 0, v ? box.maxx : 0, v ? box.maxy : 0, pts.length]; for (const p of pts) L.push(p.x, p.y); const R = kern(L), o = []; for (let i = 0; i < R.length; i += 2) o.push({ x: R[i], y: R[i + 1] }); return o; }
  /** Đỉnh đường cắt đọc từ tệp: 2 điểm = hai góc hình chữ nhật */
  const fromCorners = (P) => (P.length === 2 ? [P[0], { x: P[1].x, y: P[0].y }, P[1], { x: P[0].x, y: P[1].y }] : P);

  /** Tên (chữ hoa) các khối nằm trong tham chiếu có mặt cắt trước/sau: khi lưu giữ cao độ của nội dung, vì cao độ quyết định phần nào còn hiện */
  function depthBlocks(doc) {
    const S = new Set(), go = (n) => { const k = String(n).toUpperCase(), b = doc.blocks[k]; if (!b || S.has(k)) return; S.add(k); for (const x of b.ents) if (x.type === 'insert') go(x.name); };
    const at = (L) => { for (const x of L || []) if (x.type === 'insert' && ((x.clip && x.clip.fb) || (x.o3 && CAD.Blocks.lifted(x, doc)))) go(x.name); }; // có mặt cắt Z, hoặc nằm nghiêng mà nội dung có cao độ riêng
    at(doc.model); for (const l of doc.layouts || []) at(l.ents); for (const k in doc.blocks) at(doc.blocks[k].ents); return S;
  }
  CAD.XClip = { depthBlocks, inDepth, depthCut, setDepth, active, frameOf, region, apply, clipBox, clipEnt, clipList, clipPts, keeps, keepsAll, boxRel, toCanvas, clipFlat, clipSegs, clipTris, keyhole, fromCorners };
})(typeof globalThis !== 'undefined' ? (globalThis.CAD = globalThis.CAD || {}) : (self.CAD = self.CAD || {}));
