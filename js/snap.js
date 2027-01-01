/* CADIQQ - Bắt điểm đối tượng (OSNAP), ORTHO, POLAR, SNAP lưới */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;

  CAD.OSNAP_MODES = [
    ['end', 'Điểm cuối (Endpoint)'], ['mid', 'Trung điểm (Midpoint)'], ['cen', 'Tâm (Center)'], ['gce', 'Tâm hình học (Geometric Center)'], ['qua', 'Góc phần tư (Quadrant)'],
    ['int', 'Giao điểm (Intersection)'], ['per', 'Vuông góc (Perpendicular)'], ['tan', 'Tiếp tuyến (Tangent)'], ['nea', 'Gần nhất (Nearest)'],
    ['node', 'Nút (Node)'], ['ins', 'Điểm chèn (Insertion)'],
  ];
  const PRIORITY = { end: 0, int: 0, cen: 1, gce: 1, mid: 1, qua: 1, node: 0, ins: 1, per: 2, tan: 2, nea: 5 };

  /**
   * Tìm điểm bắt dính gần con trỏ.
   * @param view CAD.View, doc CAD.Doc, sp {x,y} toạ độ màn hình, modes Set, base điểm gốc (cho PER/TAN)
   * o.far: con trỏ chạm đối tượng nhưng không điểm nào trong tầm thì lấy điểm cuối / trung điểm / tâm / chân vuông góc gần nhất của phần đang chạm
   *   (như AutoCAD); kết quả có far: true. o.see(pt): điểm có thấy trên màn hình không.
   * o.until: hạn (Date.now) cho việc bung khối; hết hạn thì bỏ qua khối đó và đặt o.wait = true.
   * o.cens: nhận thêm tâm của các cung đang chạm; o.memo: các tâm đã lướt qua (bắt được dù cung ở xa).
   */
  function find(view, doc, sp, modes, base, aperture = 14, o = {}) {
    const w = view.toWorld(sp.x, sp.y); const tol = aperture / view.scale;
    const list = [], ins = [];
    const out = (b) => w.x < b.minx - tol || w.x > b.maxx + tol || w.y < b.miny - tol || w.y > b.maxy + tol;
    const box = { minx: w.x - tol, miny: w.y - tol, maxx: w.x + tol, maxy: w.y + tol };
    const test = (x, kid, b) => { if (x.pg != null && x.type === 'image') for (const y of CAD.Image.pdfNear(x, box, doc)) test(y, true, E.bbox(y, doc)); if (x.type !== 'hatch') list.push({ x, kid, z: Math.max(b.maxx - b.minx, b.maxy - b.miny), l: Math.hypot(Math.max(b.minx - w.x, 0, w.x - b.maxx), Math.max(b.miny - w.y, 0, w.y - b.maxy)) }); }; // mặt cắt không có điểm bắt
    for (const e of CAD.Spatial.query(doc, doc.entities, { minx: w.x, miny: w.y, maxx: w.x, maxy: w.y }, tol)) {
      if (!doc.isVisible(e)) continue;
      if (out(view.bb(e))) continue;
      if (e.type === 'insert' && CAD.Blocks) { // khối: chỉ xét các đối tượng con gần con trỏ (khối lớn có hàng chục nghìn nét)
        if (G.dist(e.p, w) <= tol) ins.push(e.p);
        const K = CAD.Blocks.kidsNear(e, doc, box, o.until || 0); if (!K) { o.wait = true; continue; }
        if (modes.has('ins')) for (const p of CAD.Blocks.subIns(e, doc)) if (Math.abs(p.x - w.x) <= tol && Math.abs(p.y - w.y) <= tol) ins.push(p);
        for (const x of K) if (doc.isVisible(x) && !(x.clipP && !CAD.XClip.keepsAll(x.clipP, w))) test(x, true, CAD.Blocks.childBox(x, doc));
      } else test(e, false, view.bb(e));
    }
    // chỉ giữ 60 đối tượng gần con trỏ nhất (vùng dày nét: không bỏ sót nét gần nhất). Xét từ khung bao gần ra xa, dừng khi khung bao đã xa hơn cả 60 đối tượng đang giữ
    const cand = [], many = list.length > 60; if (many) list.sort((a, b) => a.l - b.l);
    for (const q of list) {
      if (cand.length >= 60 && q.l >= cand[59].h) break;
      const x = q.x; if (x.type === 'spline') { const n = CAD.Curves.nearSegs(x, w, tol * 2, q.kid, true); q.h = n.d; q.segs = n.segs; } else q.h = E.hitDist(x, w, doc);
      if (!(q.h <= tol * 1.5 || x.type === 'circle' || x.type === 'arc' || x.type === 'ellipse')) continue;
      if (!many) { cand.push(q); continue; }
      let i = cand.length; while (i > 0 && cand[i - 1].h > q.h) i--; if (i < 60) { cand.splice(i, 0, q); if (cand.length > 60) cand.pop(); }
    }
    // elip, spline nhỏ hơn ô bắt điểm: một dây cung gần nhất là đủ (bắt điểm cuối, tâm vẫn có)
    for (const q of cand) if (q.x.type === 'ellipse' && q.z < tol) q.segs = E.prims(q.x, doc).map((P) => [G.dist(E.primClosest(P, w), w), P]).sort((a, b) => a[0] - b[0]).slice(0, 1).map((r) => r[1]); else if (q.x.type === 'spline' && q.z >= tol) q.segs = CAD.Curves.nearSegs(q.x, w, tol * 2, q.kid).segs;
    const near = cand.map((c) => c.x);
    let best = null;
    const consider = (pt, type) => {
      const d = G.dist(pt, w); if (d > tol) return;
      const score = d / tol + (PRIORITY[type] || 0) * 0.15;
      if (!best || score < best.score) best = { pt: { x: pt.x, y: pt.y }, type, score };
    };
    if (modes.has('ins')) for (const p of ins) consider(p, 'ins');
    if (o.memo) for (const p of o.memo) { const k = p.gce ? 'gce' : 'cen'; if (modes.has(k)) consider(p, k); }
    for (const e of near) {
      const s = E.snapPts(e, doc);
      for (const k of ['end', 'mid', 'cen', 'qua', 'node', 'ins']) if (modes.has(k)) for (const p of s[k]) consider(p, k);
    }
    const primsNear = [], hit = []; // hit: phần đang chạm con trỏ { e, P }
    const r2 = tol * 2, off = (P) => P.k === 'L' && (Math.max(P.a.x, P.b.x) < w.x - r2 || Math.min(P.a.x, P.b.x) > w.x + r2 || Math.max(P.a.y, P.b.y) < w.y - r2 || Math.min(P.a.y, P.b.y) > w.y + r2);
    for (const { x: e, h, segs } of cand) {
      const cv = e.type === 'ellipse' || e.type === 'spline'; let got = false;
      for (const P of segs || E.prims(e, doc)) {
        if (cv && off(P)) continue; // elip/spline có hàng trăm dây cung: chỉ lấy dây cung gần con trỏ
        const Q = cv ? Object.assign({}, P, { cv: e }) : P; primsNear.push(Q);
        if (h <= tol && !(cv && got) && G.dist(E.primClosest(P, w), w) <= tol) { got = true; hit.push({ e, P: Q }); }
      }
    }
    if (o.cens && modes.has('cen')) for (const { e, P } of hit) if (P.k !== 'L') o.cens.push(P.c); else if (e.type === 'ellipse') o.cens.push(e.c);
    // tâm hình học của đường kín đang chạm: nhớ lại để bắt khi con trỏ rời vào trong
    const gc = []; if (modes.has('gce')) for (const e of new Set(hit.map((h) => h.e))) { const p = E.geoCenter(e); if (p) { gc.push(p); consider(p, 'gce'); if (o.cens) o.cens.push({ x: p.x, y: p.y, gce: true }); } }
    if (modes.has('int')) {
      let I = []; for (const P of primsNear) { if (off(P)) continue; const l = G.dist(E.primClosest(P, w), w); if (l <= (P.cv ? r2 : tol * 1.0001)) I.push([l, P]); } // giao điểm trong tầm thì cả hai nét đều trong tầm
      if (I.length > 120) I = I.sort((a, b) => a[0] - b[0]).slice(0, 120); I = I.map((q) => q[1]);
      for (let i = 0; i < I.length; i++) for (let j = i + 1; j < I.length; j++)
        if (I[i].cv && I[i].cv === I[j].cv) continue; // dây cung của cùng một elip/spline
        else for (const p of E.primInt(I[i], I[j])) {
          if (G.dist(p, w) > r2) continue;
          const A = I[i], B = I[j]; // giao với elip/spline: tinh chỉnh lên đường cong thật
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
    if (!best && o.far) best = farPt(hit, w, modes, base, doc, o.see, tol, gc);
    return best;
  }

  /** Con trỏ chạm đối tượng ở xa các điểm bắt: điểm gần nhất của phần đang chạm (cạnh của đa tuyến, cung…). Góc phần tư, điểm chèn, nút: phải tới gần */
  function farPt(hit, w, modes, base, doc, see, tol, gc = []) {
    let best = null;
    const add = (pt, type) => { if (!modes.has(type)) return; const d = G.dist(pt, w); if ((!best || d < best.d) && (!see || see(pt))) best = { pt: { x: pt.x, y: pt.y }, type, d }; };
    for (const p of gc) add(p, 'gce');
    for (const { e, P } of hit) {
      const one = e.type === 'line' || e.type === 'arc' || e.type === 'circle' || (e.type === 'pline' && !e.ldr && !e.af);
      if (!one) { const s = E.snapPts(e, doc); for (const k of ['end', 'mid', 'cen']) for (const p of s[k]) add(p, k); }
      else if (P.k === 'L') { add(P.a, 'end'); add(P.b, 'end'); add(G.mid(P.a, P.b), 'mid'); }
      else {
        add(P.c, 'cen');
        if (P.k === 'A') { add(G.polar(P.c, P.a1, P.r), 'end'); add(G.polar(P.c, P.a2, P.r), 'end'); add(G.polar(P.c, P.a1 + G.sweep(P.a1, P.a2) / 2, P.r), 'mid'); }
      }
      if (!base || P.cv || !modes.has('per')) continue;
      const f = P.k === 'L' ? G.closestOnSeg(base, P.a, P.b, true).pt : G.polar(P.c, G.ang(P.c, base), P.r);
      if (G.dist(f, base) > tol && G.dist(E.primClosest(P, f), f) <= 1e-6 * tol) add(f, 'per'); // chân vuông góc nằm trên chính đối tượng
    }
    return best && { pt: best.pt, type: best.type, score: 100 + best.d / tol, far: true };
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
  function findAll(view, doc, sp, modes, base, aperture = 14, o = {}) {
    let best;
    if (doc.vpId && doc.vpFrozen && doc.vpFrozen()) { const f0 = doc._vpFrz; doc._vpFrz = doc.vpFrozen(); try { best = find(view, doc, sp, modes, base, aperture, o); } finally { doc._vpFrz = f0; } }
    else best = find(view, doc, sp, modes, base, aperture, o);
    const L = doc.curLayout && doc.curLayout(); const LY = CAD.Layout;
    if (!L || doc.vpId || !LY) return best;
    const pw = view.toWorld(sp.x, sp.y);
    if (doc.model.length >= CAD.Spatial.MIN) CAD.Spatial.lazyIndex(doc, doc.model); // chỉ mục gắn vào bản vẽ, không gắn vào bản sao md (mất sau mỗi lần di chuột)
    for (const v of L.ents) {
      if (v.type !== 'vport' || !doc.isVisible(v) || !(v.scale > 0)) continue;
      if (!LY.inVport(v, pw)) continue;
      const mv = { scale: view.scale * v.scale, bb: (e) => view.bb(e), toWorld: (sx, sy) => LY.paperToModel(v, view.toWorld(sx, sy)) };
      const md = Object.create(doc, { entities: { value: doc.model }, _vpFrz: { value: v.frz && v.frz.length ? v.frz : null } });
      const q = { far: o.far, until: o.until, cens: o.cens && [], memo: o.memo && o.memo.map((p) => ({ ...LY.paperToModel(v, p), ...(p.gce ? { gce: true } : {}) })), see: (p) => { const z = LY.modelToPaper(v, p); return LY.inVport(v, z, -1e-6) && (!o.see || o.see(z)); } };
      const r = find(mv, md, sp, modes, base ? LY.paperToModel(v, base) : base, aperture, q);
      if (q.wait) o.wait = true; if (q.cens) for (const p of q.cens) o.cens.push({ ...LY.modelToPaper(v, p), ...(p.gce ? { gce: true } : {}) });
      if (!r) continue;
      const pt = LY.modelToPaper(v, r.pt);
      if (!LY.inVport(v, pt, -1e-6)) continue; // ngoài khung nhìn (kể cả khung đa giác)
      if (!best || r.score < best.score) best = { pt, type: r.type, score: r.score, ...(r.far ? { far: true } : {}) };
    }
    return best;
  }
  CAD.Snap = { find, findAll, constrain };
})(globalThis.CAD = globalThis.CAD || {});
