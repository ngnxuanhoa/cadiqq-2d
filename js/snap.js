/* CADIQQ - Bắt điểm đối tượng (OSNAP), ORTHO, POLAR, SNAP lưới */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;

  CAD.OSNAP_MODES = [
    ['end', 'Điểm cuối (Endpoint)'], ['mid', 'Trung điểm (Midpoint)'], ['cen', 'Tâm (Center)'], ['qua', 'Góc phần tư (Quadrant)'],
    ['int', 'Giao điểm (Intersection)'], ['per', 'Vuông góc (Perpendicular)'], ['tan', 'Tiếp tuyến (Tangent)'], ['nea', 'Gần nhất (Nearest)'],
    ['node', 'Nút (Node)'], ['ins', 'Điểm chèn (Insertion)'],
  ];
  const PRIORITY = { end: 0, int: 0, cen: 1, mid: 1, qua: 1, node: 0, ins: 1, per: 2, tan: 2, nea: 5 };

  /**
   * Tìm điểm bắt dính gần con trỏ.
   * @param view CAD.View, doc CAD.Doc, sp {x,y} toạ độ màn hình, modes Set, base điểm gốc (cho PER/TAN)
   */
  function find(view, doc, sp, modes, base, aperture = 14) {
    const w = view.toWorld(sp.x, sp.y); const tol = aperture / view.scale;
    let cand = []; const ins = [];
    const out = (b) => w.x < b.minx - tol || w.x > b.maxx + tol || w.y < b.miny - tol || w.y > b.maxy + tol;
    const test = (x) => { const h = E.hitDist(x, w, doc); if (h <= tol * 1.5 || x.type === 'circle' || x.type === 'arc' || x.type === 'ellipse') cand.push({ x, h }); };
    for (const e of CAD.Spatial.query(doc, doc.entities, { minx: w.x, miny: w.y, maxx: w.x, maxy: w.y }, tol)) {
      if (!doc.isVisible(e)) continue;
      if (out(view.bb(e))) continue;
      if (e.type === 'insert' && CAD.Blocks) { // khối: chỉ xét các đối tượng con gần con trỏ (khối lớn có hàng chục nghìn nét)
        if (G.dist(e.p, w) <= tol) ins.push(e.p);
        for (const x of CAD.Blocks.expand(e, doc)) {
          if (x.type === 'insert' || !doc.isVisible(x) || out(CAD.Blocks.childBox(x, doc))) continue;
          test(x);
        }
      } else test(e);
    }
    // chỉ giữ 60 đối tượng gần con trỏ nhất (vùng dày nét: không bỏ sót nét gần nhất)
    if (cand.length > 60) { cand.sort((a, b) => a.h - b.h); cand = cand.slice(0, 60); }
    const near = cand.map((c) => c.x);
    let best = null;
    const consider = (pt, type) => {
      const d = G.dist(pt, w); if (d > tol) return;
      const score = d / tol + (PRIORITY[type] || 0) * 0.15;
      if (!best || score < best.score) best = { pt: { x: pt.x, y: pt.y }, type, score };
    };
    if (modes.has('ins')) for (const p of ins) consider(p, 'ins');
    for (const e of near) {
      const s = E.snapPts(e, doc);
      for (const k of ['end', 'mid', 'cen', 'qua', 'node', 'ins']) if (modes.has(k)) for (const p of s[k]) consider(p, k);
    }
    const primsNear = [];
    const r2 = tol * 2; // elip/spline có hàng trăm dây cung: chỉ lấy dây cung gần con trỏ
    for (const e of near) for (const P of E.prims(e, doc)) {
      if (P.k === 'L' && (e.type === 'ellipse' || e.type === 'spline') && (Math.max(P.a.x, P.b.x) < w.x - r2 || Math.min(P.a.x, P.b.x) > w.x + r2 || Math.max(P.a.y, P.b.y) < w.y - r2 || Math.min(P.a.y, P.b.y) > w.y + r2)) continue;
      primsNear.push((e.type === 'ellipse' || e.type === 'spline') ? Object.assign({}, P, { cv: e }) : P);
    }
    if (modes.has('int') && primsNear.length < 300) {
      for (let i = 0; i < primsNear.length; i++) for (let j = i + 1; j < primsNear.length; j++)
        if (primsNear[i].cv && primsNear[i].cv === primsNear[j].cv) continue; // dây cung của cùng một elip/spline
        else for (const p of E.primInt(primsNear[i], primsNear[j])) {
          const A = primsNear[i], B = primsNear[j]; // giao với elip/spline: tinh chỉnh lên đường cong thật
          consider(A.cv && !B.cv ? CAD.Curves.refineInt(A.cv, B, p) : B.cv && !A.cv ? CAD.Curves.refineInt(B.cv, A, p) : p, 'int');
        }
    }
    if (base && modes.has('per')) {
      for (const P of primsNear) {
        let f;
        if (P.k === 'L') f = G.closestOnSeg(base, P.a, P.b, true).pt;
        else { f = G.polar(P.c, G.ang(P.c, base), P.r); }
        consider(f, 'per');
      }
    }
    if (base && modes.has('tan')) {
      for (const P of primsNear) {
        if (P.k === 'L') continue;
        const d = G.dist(base, P.c); if (d <= P.r) continue;
        const a = G.ang(P.c, base), da = Math.acos(P.r / d);
        for (const t of [a + da, a - da]) { if (P.k === 'A' && !G.angOnArc(G.normAng(t), P.a1, P.a2)) continue; consider(G.polar(P.c, t, P.r), 'tan'); }
      }
    }
    if (!best && modes.has('nea')) for (const P of primsNear) consider(P.cv ? CAD.Curves.project(P.cv, E.primClosest(P, w)) : E.primClosest(P, w), 'nea');
    return best;
  }

  /** Ràng buộc trực giao / cực */
  function constrain(base, p, ortho, polar, polarInc) {
    if (!base) return p;
    const d = G.sub(p, base);
    if (ortho) return Math.abs(d.x) >= Math.abs(d.y) ? { x: p.x, y: base.y } : { x: base.x, y: p.y };
    if (polar) {
      const inc = G.rad(polarInc || 15); const a = Math.atan2(d.y, d.x); const s = Math.round(a / inc) * inc;
      if (Math.abs(a - s) < G.rad(3)) { const L = G.len(d) * Math.cos(a - s); return { pt: G.polar(base, s, L), polarAng: s }; }
    }
    return p;
  }

  /** Bắt điểm, kể cả xuyên qua khung nhìn khi đang ở giấy (layout): bắt vào hình mô hình hiện trong khung nhìn */
  function findAll(view, doc, sp, modes, base, aperture = 14) {
    let best;
    if (doc.vpId && doc.vpFrozen && doc.vpFrozen()) { const f0 = doc._vpFrz; doc._vpFrz = doc.vpFrozen(); try { best = find(view, doc, sp, modes, base, aperture); } finally { doc._vpFrz = f0; } }
    else best = find(view, doc, sp, modes, base, aperture);
    const L = doc.curLayout && doc.curLayout(); const LY = CAD.Layout;
    if (!L || doc.vpId || !LY) return best;
    const pw = view.toWorld(sp.x, sp.y);
    for (const v of L.ents) {
      if (v.type !== 'vport' || !doc.isVisible(v) || !(v.scale > 0)) continue;
      if (!LY.inVport(v, pw)) continue;
      const mv = { scale: view.scale * v.scale, bb: (e) => view.bb(e), toWorld: (sx, sy) => LY.paperToModel(v, view.toWorld(sx, sy)) };
      const md = Object.create(doc, { entities: { value: doc.model }, _vpFrz: { value: v.frz && v.frz.length ? v.frz : null } });
      const r = find(mv, md, sp, modes, base ? LY.paperToModel(v, base) : base, aperture);
      if (!r) continue;
      const pt = LY.modelToPaper(v, r.pt);
      if (!LY.inVport(v, pt, -1e-6)) continue; // ngoài khung nhìn (kể cả khung đa giác)
      if (!best || r.score < best.score) best = { pt, type: r.type, score: r.score };
    }
    return best;
  }
  CAD.Snap = { find, findAll, constrain };
})(globalThis.CAD = globalThis.CAD || {});
