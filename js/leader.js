/* CADIQQ — đường dẫn (LEADER): đa tuyến mang dữ liệu gốc e.ldr được vẽ như AutoCAD: mũi tên ở đỉnh đầu, đường cong (mã 72 = 1).
 * Quy tắc đo từ AutoCAD 2027 (EXPLODE): mũi tên hướng theo đoạn đầu, dài DIMASZ × DIMSCALE, chỉ vẽ khi đoạn đầu dài ít nhất hai lần mũi tên;
 * đường bắt đầu ở chân mũi tên. Đường cong đi qua các đỉnh (tham số theo dây cung), tiếp tuyến hai đầu theo đoạn đầu và đoạn cuối. */
(function (CAD) {
  'use strict';
  const { G, E } = CAD;
  const memo = new WeakMap();
  /** Kiểu và biến riêng của đường dẫn → { asz, blk, col } */
  function vars(e, doc) {
    const L = e.ldr, S = doc && doc.syms, nm = String(L.dst || (S && S.cds) || 'Standard').toUpperCase(), D = S && S.ds && S.ds.find((x) => x.n.toUpperCase() === nm);
    const st = E.dimVars({ ov: L.ov }, E.dimSt(doc, { dst: L.dst }) || CAD.DEFAULT_DIMSTYLE), n = L.lb || (D && D.bk && D.bk[341]) || 'closed', x = (L.ovx || []).find((q) => q[0] === 176);
    return { asz: st.dimasz * (st.dimscale || 1), blk: E.Arrows.isBlk(n) ? n : 'closed', col: (x ? +x[2] : +st.dimclrd) || 0 };
  }
  /** Các phần để vẽ: [đa tuyến hoặc spline, mũi tên (kích thước chỉ có hình)]; null: đa tuyến thường, vẽ thẳng */
  function parts(e, doc) {
    const L = e.ldr; if (!L || !CAD.Native || !CAD.Native.leader(e)) return null; if (!L.arr && L.path !== 1) { if (!(L.ov && +L.ov.dimclrd) && !L.dst) return null; }
    doc = doc || CAD.curDoc; const v = vars(e, doc), key = JSON.stringify([e.pts, e.zv, v, L.arr, L.path, e.layer, e.color, e.lt, e.lw, e.lts, e.tr, (doc && doc.blockVer) || 0]), c = memo.get(e); if (c && c.key === key) return c.v;
    const color = v.col ? (v.col === 256 ? 'BYLAYER' : v.col) : e.color, P = e.pts.map((p) => ({ x: p.x, y: p.y })).filter((p, i, a) => !i || !G.eq(p, a[i - 1], 1e-12)); let R = null;
    if (P.length > 1) {
      const d = G.dist(P[0], P[1]), arr = !!L.arr && v.asz > 0 && d >= 2 * v.asz * (1 - 1e-9), own = {}; for (const k of ['id', 'layer', 'lt', 'lw', 'lts', 'tr', 'clipP', 'zr', 'zv']) if (e[k] !== undefined) own[k] = e[k]; own.color = color;
      const Q = P.slice(), out = []; let g = null;
      if (arr) { g = { lines: [], arcs: [], arrows: [], texts: [] }; const u = G.norm(G.sub(P[0], P[1])); Q[0] = G.sub(P[0], G.mul(u, E.Arrows.put(g, v.blk, doc, v.asz, P[0], u) * v.asz)); }
      if (L.path === 1) { const s = CAD.Curves.fitAcad(Q, { t0: G.sub(Q[1], Q[0]), t1: G.sub(Q[Q.length - 1], Q[Q.length - 2]) }); if (s) out.push(Object.assign({ type: 'spline' }, s, own)); }
      if (!out.length) out.push(Object.assign({ type: 'pline', pts: Q.map((p) => ({ x: p.x, y: p.y, b: 0 })), closed: false }, own));
      if (g && g.lines.length + g.arcs.length + g.arrows.length) { const h = Object.assign({ type: 'dim', dt: 'ldr' }, own, { bg: g }); h.bsig = E.dimSig(h); out.push(h); }
      R = out;
    }
    memo.set(e, { key, v: R }); return R;
  }
  const flat = (xs, doc) => (xs.some((x) => x.ldr) ? xs.flatMap((x) => (x.ldr && parts(x, doc)) || [x]) : xs);
  const base = Object.assign({}, E), of = (e, doc) => (e.ldr ? parts(e, doc) : null);
  E.tess = (e, doc) => { const P = of(e, doc); return P ? P.flatMap((x) => E.tess(x, doc)) : base.tess(e, doc); };
  E.bbox = (e, doc) => { const P = of(e, doc); if (!P) return base.bbox(e, doc); const b = G.bboxEmpty(); for (const x of P) { const q = E.bbox(x, doc); G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); } for (const p of e.pts) G.bboxAdd(b, p); return b; };
  E.hitDist = (e, p, doc) => { const P = of(e, doc); return P ? Math.min(...P.map((x) => E.hitDist(x, p, doc))) : base.hitDist(e, p, doc); };
  E.prims = (e, doc) => { const P = of(e, doc); return P && P[0].type === 'spline' ? E.prims(P[0], doc) : base.prims(e, doc); };
  E.snapPts = (e, doc) => { const s = base.snapPts(e, doc); if (e.ldr && e.ldr.path === 1 && of(e, doc)) s.mid = []; return s; };
  E.explode = (e, doc) => {
    if (!e.ldr || !CAD.Native.leader(e)) return base.explode(e, doc);
    return (parts(e, doc) || [Object.assign({}, e)]).flatMap((x) => { if (x.type === 'dim') return E.explode(x, doc); const o = CAD.clone ? CAD.clone(x) : JSON.parse(JSON.stringify(x)); delete o.id; delete o.ldr; delete o.bk; return [o]; });
  };
  CAD.Leader = { parts, flat, vars };
})(globalThis.CAD = globalThis.CAD || {});
