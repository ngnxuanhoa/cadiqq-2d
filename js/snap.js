/* CADIQQ - Bắt điểm đối tượng (OSNAP), ORTHO, POLAR, SNAP lưới */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;

  CAD.OSNAP_MODES = [
    ['end', 'Điểm cuối (Endpoint)'], ['mid', 'Trung điểm (Midpoint)'], ['cen', 'Tâm (Center)'], ['gce', 'Tâm hình học (Geometric Center)'], ['qua', 'Góc phần tư (Quadrant)'],
    ['int', 'Giao điểm (Intersection)'], ['per', 'Vuông góc (Perpendicular)'], ['tan', 'Tiếp tuyến (Tangent)'], ['nea', 'Gần nhất (Nearest)'],
    ['node', 'Nút (Node)'], ['ins', 'Điểm chèn (Insertion)'],
  ];
  const MODES = ['end', 'mid', 'cen', 'gce', 'qua', 'int', 'per', 'tan', 'nea', 'node', 'ins']; // đúng thứ tự trong snp.rs

  /**
   * Tìm điểm bắt dính gần con trỏ.
   * @param view CAD.View, doc CAD.Doc, sp {x,y} toạ độ màn hình, modes Set, base điểm gốc (cho PER/TAN)
   * o.far: con trỏ chạm đối tượng nhưng không điểm nào trong tầm thì lấy điểm cuối / trung điểm / tâm / chân vuông góc gần nhất của phần đang chạm
   *   (như AutoCAD); kết quả có far: true. o.see(pt): điểm có thấy trên màn hình không.
   * o.until: hạn (Date.now) cho việc bung khối; hết hạn thì bỏ qua khối đó và đặt o.wait = true.
   * o.cens: nhận thêm tâm của các cung đang chạm; o.memo: các tâm đã lướt qua (bắt được dù cung ở xa).
   */
  // giữ JS: phần tính ở rust/glkern/src/snp.rs, ở đây chọn đối tượng gần con trỏ và gói số liệu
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
    for (const q of cand) if (q.x.type === 'spline' && q.z >= tol) q.segs = CAD.Curves.nearSegs(q.x, w, tol * 2, q.kid).segs; // spline nhỏ hơn ô bắt điểm: một dây cung gần nhất là đủ
    // phần tính: rust/glkern/src/snp.rs
    const L = [w.x, w.y, tol, MODES.reduce((m, k, i) => (modes.has(k) ? m | 1 << i : m), 0), o.far ? 1 : 0, o.cens ? 1 : 0, base ? 1 : 0, base ? base.x : 0, base ? base.y : 0, ins.length], gce = modes.has('gce');
    for (const p of ins) L.push(p.x, p.y); const M = o.memo || []; L.push(M.length); for (const p of M) L.push(p.x, p.y, p.gce ? 1 : 0); L.push(cand.length);
    for (const { x: e, h, z, segs } of cand) {
      const g = gce && h <= tol ? E.geoCenter(e) : null; L.push(h, g ? 1 : 0, g ? g.x : 0, g ? g.y : 0, z);
      if ((e.type === 'line' && !e.inf) || e.type === 'arc' || e.type === 'circle' || e.type === 'ellipse' || (e.type === 'pline' && !e.ldr && !e.af)) { CAD.Curves.packObj(L, e); continue; }
      if (e.type === 'spline') { CAD.Curves.packObj(L, e); L.push(segs.length); for (const q of segs) L.push(q.a.x, q.a.y, q.b.x, q.b.y); const F = e.fit || []; L.push(F.length); for (const q of F) L.push(q.x, q.y); continue; }
      const s = E.snapPts(e, doc), at = L.push(9, 0) - 1; for (const k of ['end', 'mid', 'cen', 'qua', 'node', 'ins']) { const i = MODES.indexOf(k); for (const p of s[k]) { L.push(i, p.x, p.y); L[at]++; } }
      const Q = E.prims(e, doc); L.push(Q.length); for (const P of Q) if (P.k === 'L') L.push(0, P.a.x, P.a.y, P.b.x, P.b.y, 0); else L.push(P.k === 'C' ? 1 : 2, P.c.x, P.c.y, P.r, P.k === 'C' ? 0 : P.a1, P.k === 'C' ? 0 : P.a2);
    }
    const R = CAD.Curves.peek(L, 'snp_run'); if (!R.length) return null; let i = 6, n = R[5];
    let best = R[0] ? { pt: { x: R[1], y: R[2] }, type: MODES[R[3]], score: R[4] } : null; const F = []; for (; n--; i += 4) F.push([R[i], R[i + 1], R[i + 2], R[i + 3]]);
    if (o.cens) for (n = R[i++]; n--; i += 3) o.cens.push(R[i + 2] ? { x: R[i], y: R[i + 1], gce: true } : { x: R[i], y: R[i + 1] });
    for (const [k, x, y, d] of F) { const pt = { x, y }; if (o.see && !o.see(pt)) continue; best = { pt, type: MODES[k], score: 100 + d / tol, far: true }; break; } // điểm xa: gần trước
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
