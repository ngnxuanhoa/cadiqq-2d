/* CADIQQ 2D — Vùng (REGION): mặt phẳng giới hạn bởi các vòng kín (vòng ngoài + lỗ), như AutoCAD.
 * Đối tượng: { type: 'region', loops: [[{x, y, b}…]…], acis?: { sab: 'HEX' } | { sat: '…' } }
 *   loops: đường bao từng vòng (đỉnh + độ phình cung tròn, như đa tuyến kín; cung elip/spline đã rời rạc hoá)
 *   acis: dữ liệu ACIS gốc đọc từ file, giữ nguyên để ghi lại chính xác; bỏ đi khi hình bị sửa (lúc ghi sẽ dựng lại từ loops)
 * Vẽ / chọn / bắt điểm theo từng vòng như một đa tuyến kín; diện tích = vòng ngoài − lỗ. */
(function (CAD) {
  'use strict';
  const E = CAD.E, G = CAD.G;
  const isR = (e) => e && e.type === 'region';
  /** Các vòng dưới dạng đa tuyến kín (mang thuộc tính hiển thị của vùng) */
  const pls = (e) => (CAD.Curves.bentLoops(e, e.loops) || []).map((L) => ({ type: 'pline', closed: true, pts: L, layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, lts: e.lts, ...CAD.E.trp(e) }));
  E.regionPls = pls;
  /** Diện tích có dấu của một vòng (dương: ngược chiều kim đồng hồ), tính cả các cung */
  const loopArea = (L) => {
    let a = 0; const n = L.length;
    for (let i = 0; i < n; i++) {
      const p = L[i], q = L[(i + 1) % n]; a += (p.x * q.y - q.x * p.y) / 2;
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
    const probe = (L) => { const p = L[0], q = L[1 % L.length]; return { x: (p.x + q.x) / 2 + (q.y - p.y) * 1e-9, y: (p.y + q.y) / 2 - (q.x - p.x) * 1e-9 }; };
    return loops.map((L, i) => {
      const pt = probe(L); let depth = 0, parent = -1;
      for (let j = 0; j < loops.length; j++) if (j !== i && ar[j] > ar[i] && inPoly(A[j], pt)) { depth++; if (parent < 0 || ar[j] < ar[parent]) parent = j; }
      return { depth, parent };
    });
  }
  /** Đảo chiều một vòng (đỉnh ngược lại, độ phình đổi dấu và dời theo cạnh) */
  const revLoop = (L) => { const n = L.length; const o = []; for (let k = n - 1; k >= 0; k--) o.push({ x: L[k].x, y: L[k].y, b: -(L[(k - 1 + n) % n].b || 0) }); return o; };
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
  /** Diện tích: tổng vòng ngoài trừ lỗ (theo độ sâu lồng nhau) */
  const areaOf = (e) => { const Z = CAD.Curves.bentLoops(e, e.loops) || [], N = nesting(Z); return Z.reduce((s, L, i) => s + (N[i].depth % 2 ? -1 : 1) * Math.abs(loopArea(L)), 0); };
  const each = (e, f) => { for (const p of pls(e)) f(p); };
  const merge = (lists) => { const o = { end: [], mid: [], cen: [], qua: [], node: [], ins: [] }; for (const s of lists) for (const k of Object.keys(s)) (o[k] = o[k] || []).push(...s[k]); return o; };

  const base = Object.assign({}, E);
  E.prims = (e, doc) => isR(e) ? pls(e).flatMap((p) => base.prims(p, doc)) : base.prims(e, doc);
  E.tess = (e, doc) => isR(e) ? pls(e).flatMap((p) => base.tess(p, doc)) : base.tess(e, doc);
  E.bbox = (e, doc) => { if (!isR(e)) return base.bbox(e, doc); const b = G.bboxEmpty(); each(e, (p) => { const q = base.bbox(p, doc); G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); }); return b; };
  // như AutoCAD: chọn vùng bằng cách bấm lên đường bao (không bấm vào lòng vùng)
  E.hitDist = (e, p, doc) => isR(e) ? Math.min(Infinity, ...pls(e).map((q) => base.hitDist(q, p, doc))) : base.hitDist(e, p, doc);
  E.crossRect = (e, r, doc) => isR(e) ? pls(e).some((q) => base.crossRect(q, r, doc)) : base.crossRect(e, r, doc);
  E.snapPts = (e, doc) => isR(e) ? merge(pls(e).map((q) => base.snapPts(q, doc))) : base.snapPts(e, doc);
  // một nắm ở tâm khung bao (AutoCAD: một nắm ở trọng tâm); kéo nắm = dời cả vùng
  const center = (e) => { const b = E.bbox(e); return { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }; };
  E.grips = (e, doc) => isR(e) ? [center(e)] : base.grips(e, doc);
  E.moveGrip = (e, i, p, doc) => { if (!isR(e)) return base.moveGrip(e, i, p, doc); const c = center(e); return E.transform(e, CAD.M.translate(p.x - c.x, p.y - c.y)); };
  E.transform = (e, m) => {
    if (!isR(e)) return base.transform(e, m);
    const M = CAD.M; const mir = M.det(m) < 0;
    e.loops = e.loops.map((L) => L.map((p) => { const q = M.apply(m, p); return { x: q.x, y: q.y, b: mir ? -(p.b || 0) : (p.b || 0) }; }));
    delete e.acis; // hình đã đổi: khi ghi dựng lại ACIS từ các vòng
    return e;
  };
  // phá vỡ như AutoCAD: thành các đoạn thẳng và cung tròn
  E.explode = (e, doc) => isR(e) ? pls(e).flatMap((p) => base.explode(Object.assign(p, { lt: e.lt, lw: e.lw }), doc) || []) : base.explode(e, doc);
  E.area = (e) => isR(e) ? areaOf(e) : base.area(e);
  E.length = (e) => isR(e) ? pls(e).reduce((s, p) => s + base.length(p), 0) : base.length(e);
  E.TYPE_NAMES.region = 'Vùng (Region)';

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
})(globalThis.CAD = globalThis.CAD || {});
