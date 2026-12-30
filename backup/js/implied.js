/* TRIM, EXTEND với Edge = Extend, bản JavaScript trước 1.6.103 (js/commands.js), nay ở rust/glkern/src/imp.rs. Chỉ để đối chiếu, không nạp vào ứng dụng */

  /** Phần kéo dài ngầm của mọi cạnh (trừ đối tượng đang sửa e), đủ dài để đi hết vùng box. hit: chỉ lấy phần có thể chạm box; src: nhận id đối tượng gốc của từng phần */
  function* impliedEdges(cad, e, box, only, hit, src) {
    const d = cad.doc, out = []; let n = 0;
    for (const x of only ? [...only].map((id) => d.get(id)) : d.entities) {
      if (!(++n & 63)) yield; if (!x || x === e || x.id === e.id) continue;
      if (hit && x.type === 'line') { const dx = x.p2.x - x.p1.x, dy = x.p2.y - x.p1.y, t = 1e-6 * (1 + box.maxx - box.minx + box.maxy - box.miny); if (Math.abs(dx * ((box.miny + box.maxy) / 2 - x.p1.y) - dy * ((box.minx + box.maxx) / 2 - x.p1.x)) > (Math.abs(dx) * (box.maxy - box.miny) + Math.abs(dy) * (box.maxx - box.minx)) / 2 + t * (Math.abs(dx) + Math.abs(dy))) continue; } // cả đường thẳng không đi qua hộp
      if (hit && x.type === 'arc' && !boxHit({ minx: x.c.x - x.r, miny: x.c.y - x.r, maxx: x.c.x + x.r, maxy: x.c.y + x.r }, box)) continue;
      if (d.isVisible(x)) for (const y of CAD.Curves.implied(x, box)) if (!hit || boxHit(E.bbox(y), box)) { if (src) src.push(x.id); out.push(y); }
    }
    return out;
  }

  /* đầu hàm extendPlan */
    let imp = [], ex = []; const CV = CAD.Curves, line = (p, q) => piece(e, { p1: G.copy(p), p2: G.copy(q) });
    if (edgeMode()) {
      const b = extOf(cad.doc, mem), w = Math.max(b.maxx - b.minx, b.maxy - b.miny), box = { minx: b.minx - w, miny: b.miny - w, maxx: b.maxx + w, maxy: b.maxy + w }, prims = (x) => E.prims(x, cad.doc).map((Q) => ({ Q, cv: CV.isCurve(x) ? x : null }));
      if (mem) { // rê chuột: phần kéo dài ngầm của cả bản vẽ chỉ dựng một lần, dùng cho mọi đối tượng
        if (!mem.gen) { mem.src = []; mem.gen = impliedEdges(cad, {}, box, only, false, mem.src); mem.prm = new Map(); }
        { while (!mem.imp) { const g = mem.gen.next(); if (g.done) mem.imp = g.value; else yield; } }
        imp = mem.imp.filter((_, i) => mem.src[i] !== e.id); if (!CV.isCurve(e)) { let n = 0; for (const x of imp) { if (!(++n & 63)) yield; let q = mem.prm.get(x); if (!q) mem.prm.set(x, q = prims(x)); for (const z of q) ex.push(z); } }
      } else { imp = yield* impliedEdges(cad, e, box, only); if (!CV.isCurve(e)) ex = imp.flatMap(prims); }
    }

  /* js/curves.js */
  /** Phần kéo dài ngầm của cạnh cắt e, đủ dài để đi hết vùng box: các đối tượng không có id */
  function implied(e, box) {
    const far = (p) => 1.01 * Math.hypot(Math.max(Math.abs(box.minx - p.x), Math.abs(box.maxx - p.x)), Math.max(Math.abs(box.miny - p.y), Math.abs(box.maxy - p.y))) + 1e-9;
    const ray = (a, b) => { const l = G.dist(a, b); return l > 1e-12 ? [{ type: 'line', p1: { x: b.x, y: b.y }, p2: G.add(b, G.mul(G.sub(b, a), far(b) / l)) }] : []; }, rest = (c, r, a1, a2) => (TAU - G.sweep(a1, a2) > 1e-9 ? [{ type: 'arc', c, r, a1: a2, a2: a1 }] : []);
    if (e.type === 'line') return [...ray(e.p1, e.p2), ...ray(e.p2, e.p1)]; if (e.type === 'arc') return rest(e.c, e.r, e.a1, e.a2);
    if (e.type === 'ellipse') return eFull(e) ? [] : [Object.assign(E.clone(e), { id: undefined, t1: e.t2, t2: e.t1 })];
    if (e.type === 'spline') return sClosedGeom(e) ? [] : [false, true].map((z) => tailSpline(e, z, far(sPt(e, sDom(e)[z ? 1 : 0])))).filter(Boolean);
    if (e.type === 'pline' && !e.closed) { const Z = E.plineSegs(e); if (!Z.length) return []; const a = Z[0], b = Z[Z.length - 1]; return [...(a.k === 'L' ? ray(a.b, a.a) : rest(a.c, a.r, a.a1, a.a2)), ...(b.k === 'L' ? ray(b.a, b.b) : rest(b.c, b.r, b.a1, b.a2))]; }
    return [];
  }
