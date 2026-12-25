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
    if (e.af && !e.ldr) return e.type === 'pline' ? CAD.Curves.afParts(e) : null; // REFEDIT tham chiếu phóng lệch: cung của đa tuyến là cung elip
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
  const flat = (xs, doc) => (xs.some((x) => x.ldr || x.af) ? xs.flatMap((x) => ((x.ldr || x.af) && parts(x, doc)) || [x]) : xs);
  const base = Object.assign({}, E), of = (e, doc) => (e.ldr || e.af ? parts(e, doc) : null);
  E.tess = (e, doc) => { const P = of(e, doc); return P ? P.flatMap((x) => E.tess(x, doc)) : base.tess(e, doc); };
  E.bbox = (e, doc) => { const P = of(e, doc); if (!P) return base.bbox(e, doc); const b = G.bboxEmpty(); for (const x of P) { const q = E.bbox(x, doc); G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); } for (const p of e.pts) G.bboxAdd(b, p); return b; };
  E.hitDist = (e, p, doc) => { const P = of(e, doc); return P ? Math.min(...P.map((x) => E.hitDist(x, p, doc))) : base.hitDist(e, p, doc); };
  E.prims = (e, doc) => { const P = of(e, doc); if (P && e.af) return P.flatMap((x) => E.prims(x, doc)); return P && P[0].type === 'spline' ? E.prims(P[0], doc) : base.prims(e, doc); };
  { // đa tuyến có cung khi REFEDIT tham chiếu phóng lệch: điểm nắm, bắt điểm, diện tích tính ở hệ của khối rồi đưa về
    const V = CAD.Curves, is = (e) => e.af && e.type === 'pline', b1 = Object.assign({}, E), M = CAD.M;
    E.grips = (e, doc) => (is(e) ? b1.grips(V.unlin(e), doc).map((p) => Object.assign({}, p, M.apply(V.linOf(e), p))) : b1.grips(e, doc));
    E.moveGrip = (e, i, p, doc) => { if (!is(e)) return b1.moveGrip(e, i, p, doc); const m = V.linOf(e), x = E.transform(b1.moveGrip(V.unlin(e), i, M.apply(CAD.Blocks.minv(m), p), doc), m); return Object.assign(e, x); };
    E.area = (e) => (is(e) ? b1.area(V.unaf(E.clone(e))) : b1.area(e));
  }
  E.snapPts = (e, doc) => { if (e.af && e.type === 'pline') { const s = { end: [], mid: [], cen: [], qua: [], node: [], ins: [] }; for (const x of parts(e, doc)) { const t = E.snapPts(x, doc); for (const k in s) s[k].push(...(t[k] || [])); } return s; } const s = base.snapPts(e, doc); if (e.ldr && e.ldr.path === 1 && of(e, doc)) s.mid = []; return s; };
  E.explode = (e, doc) => {
    if (e.af && e.type === 'pline') return CAD.Curves.afParts(e, true).map((x) => { delete x.id; return x; });
    if (!e.ldr || !CAD.Native.leader(e)) return base.explode(e, doc);
    return (parts(e, doc) || [Object.assign({}, e)]).flatMap((x) => { if (x.type === 'dim') return E.explode(x, doc); const o = CAD.clone ? CAD.clone(x) : JSON.parse(JSON.stringify(x)); delete o.id; delete o.ldr; delete o.bk; return [o]; });
  };
  /* ---------- Đường dẫn đi theo chú thích ---------- */
  const lastOf = (e) => e.pts[e.pts.length - 1], near = (e, t) => Math.abs(G.dist(lastOf(e), t.p) - e.ldr.ad) <= 1e-6 * Math.max(1, e.ldr.ad);
  /** Trước một lệnh sửa: ghi chỗ của chú thích và đỉnh cuối của các đường dẫn còn nối */
  function before(doc) {
    const R = { id: doc.nextId, L: doc.entities, m: null }; for (const e of doc.entities) { const L = e.ldr; if (!L) continue; if (!R.m) R.m = new Map(); const t = L.a != null && L.ad != null && doc.get(L.a); if (t && t.p && near(e, t)) R.m.set(e.id, { a: L.a, t: G.copy(t.p), q: G.copy(lastOf(e)) }); } return R;
  }
  /** Sau lệnh: chú thích dời mà đường dẫn đứng yên → đỉnh cuối (và móc ngang) dời theo; đường dẫn chép cùng chú thích → nối với bản chép. Trả về số đường dẫn đã sửa */
  function after(doc, R) {
    if (!R.m || R.L !== doc.entities) return 0; const ch = [];
    for (const [id, w] of R.m) {
      const e = doc.get(id), t = doc.get(w.a); if (!e || !e.ldr || !t || !t.p || e.ldr.a !== w.a) continue; const d = G.sub(t.p, w.t), q = lastOf(e); if (Math.hypot(d.x, d.y) < 1e-9 || !G.eq(q, w.q, 1e-9)) continue;
      const n = e.pts.length, k = e.pts[n - 2], v = vars(e, doc), hook = n > 2 && e.ldr.ann < 2 && Math.abs(k.y * (e.ldr.xd.x) - k.x * e.ldr.xd.y - (q.y * e.ldr.xd.x - q.x * e.ldr.xd.y)) < 1e-6 * Math.max(1, v.asz) && Math.abs(G.dist(k, q) - v.asz) < 1e-3 * v.asz;
      e.pts = e.pts.map((p, i) => (i === n - 1 || (hook && i === n - 2) ? Object.assign({}, p, { x: p.x + d.x, y: p.y + d.y }) : p)); ch.push(id);
    }
    if (doc.nextId > R.id) { let N = null; for (const e of doc.entities) { // bản chép: mã chú thích vẫn chỉ tới bản gốc
      if (!(e.id >= R.id) || !e.ldr || e.ldr.a == null || e.ldr.ad == null || e.ldr.a >= R.id) continue; const o = doc.get(e.ldr.a); if (o && near(e, o)) continue; if (!N) N = doc.entities.filter((x) => x.id >= R.id && x.p && /^(text|insert|fcf)$/.test(x.type));
      const t = N.find((x) => near(e, x) && (!o || (x.type === o.type && x.text === o.text && x.name === o.name))); if (t) { e.ldr = Object.assign({}, e.ldr, { a: t.id }); ch.push(e.id); } } }
    if (ch.length) doc.touch(ch); return ch.length;
  }
  CAD.Leader = { parts, flat, vars, before, after };
})(globalThis.CAD = globalThis.CAD || {});
