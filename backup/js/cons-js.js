/* CADIQQ - Đổi ràng buộc ↔ mạng ràng buộc của AutoCAD bằng JavaScript (js/constraint.js tới bản 1.6.162), nay ở rust/glkern/src/acn.rs.
   Chỉ để đối chiếu trong tests/run.js: CAD.ConsJS. */
(function (CAD) {
  'use strict';
  const G = CAD.G, TAU = G.TAU, K = CAD.Cons, { cutN, real, partPos, isPart, isLine, isDim, segOf, curveKind, clamped, hasPart, bodyLen, withAngle } = K, { eArc, blkOf } = K.hooks, straight = (e, i) => e.type === 'pline' && i < (e.closed ? e.pts.length : e.pts.length - 1) && !e.pts[i].b;
  const CLS = { co: 'AcPointCoincidenceConstraint', pc: 'AcPointCurveConstraint', col: 'AcColinearConstraint', conc: 'AcConcentricConstraint', fix: 'AcFixedConstraint', par: 'AcParallelConstraint', per: 'AcPerpendicularConstraint', hor: 'AcHorizontalConstraint', ver: 'AcVerticalConstraint', tan: 'AcTangentConstraint', sym: 'AcSymmetricConstraint' };
  /** Kế hoạch ghi các ràng buộc của một không gian: deps = [{ e, seg: cạnh đa tuyến | sub: [loại, số] điểm chèn/trục, kid: khoá đối tượng trong tham chiếu khối }],
   *  nodes = [{ cl, con: [chỉ số nút], st, dep, g: [mã, giá trị…] }] (chỉ số nút từ 1; trong g, { id } là chỉ số nút) */
  function toNative(cons, ents) {
    const deps = [], nodes = [null]; const node = (cl, st, g, dep) => { nodes.push({ cl, st, g: g || [], con: [], dep }); return nodes.length - 1; };
    const link = (cl, ids, imp, extra) => { const k = node(cl, 0, [90, 0, 290, imp ? 1 : 0, 290, 1, ...(extra || [])]); nodes[k].con = ids; for (const i of ids) nodes[i].con.push(k); return k; };
    const P3 = (c, p) => [c, p.x, c + 10, p.y, c + 20, 0]; const cur = new Map(), pts = new Map();
    let rs = 0, free = false; const sets = new Map(), own = () => (rs ? { id: rs } : 0), member = (k) => { if (rs) sets.get(rs).m.push(k); return k; }; // rs: tập cứng (tham chiếu khối) đang ghi
    const point = (id, s, kind, owner, cl) => { const g = [90, free ? 0 : own(), 280, kind, 90, -1, 90, owner], k = node('AcConstrainedImplicitPoint', 1, g, 0); if (!free) member(k); /* free: điểm của hình phụ, phải nằm ngoài tập cứng, không thì AutoCAD không tính lại */ link(cl || 'AcPointCurveConstraint', [k, owner], true); pts.set(id + s, k); return k; };
    const seg = (id, a, b, dep, na, nb) => { const l = G.dist(a, b) || 1; const k = node('AcConstrainedBoundedLine', 1, [90, own(), ...P3(10, a), ...P3(10, { x: (b.x - a.x) / l, y: (b.y - a.y) / l }), 290, 0, ...P3(10, a), ...P3(11, b)], dep); member(k); return [k, point(id, na, 0, k), point(id, nb, 1, k)]; };
    /** Phần nào của hình trong khối ('id:n<khoá>') được ràng buộc dùng tới: o tâm (kể cả đồng tâm), a, b đầu mút, c chính đường cong hoặc trục */
    const used = new Map(); for (const c of cons) for (const [id, s] of c.r) { const z = cutN(s); if (!z) continue; const k = id + ':n' + z[0]; if (!used.has(k)) used.set(k, new Set()); used.get(k).add(c.k === 'conc' ? 'o' : isPart(z[1]) ? z[1] : 'c'); }
    /** Điểm p (đã có nút) nằm trên elip/spline: kèm nút tham số phụ */
    const help = (cs, cv, t) => { const h = node('AcHelpParameter', 4, [40, t, 290, 1]); nodes[h].con = [cv, cs]; nodes[cs].con.push(h); nodes[cv].con.push(h); };
    const roundBody = (c, r, tips) => [90, own(), ...P3(10, c), 10, 0, 20, 0, 30, 1, 10, 1, 20, 0, 30, 0, 40, r, 40, 0, 40, TAU, 40, 0, ...(tips ? [...P3(10, tips[0]), ...P3(11, tips[1])] : [])];
    /** Nút của elip, cung elip e, kèm đầu mút và tâm; dep 0: không gắn đối tượng */
    const ellNode = (id, e, dep) => { const arc = eArc(e), V = CAD.Curves, k = member(node(arc ? 'AcConstrainedBoundedEllipse' : 'AcConstrainedEllipse', 1, [90, own(), ...P3(10, e.c), ...P3(11, e.maj), 40, e.ratio, ...(arc ? [...P3(10, V.ePt(e, e.t1)), ...P3(11, V.ePt(e, e.t2))] : [])], dep)); if (arc) { point(id, 'a', 0, k); point(id, 'b', 1, k); } point(id, 'o', 3, k, 'AcCenterPointConstraint'); return k; };
    /** Trục s (p lớn, q nhỏ) của elip đã ghi */
    const axis = (id, e, s, dep) => { if (cur.has(id + s)) return; const k = cur.get(id + 'c'), on = (t) => !eArc(e) || G.sweep(e.t1, t) <= G.sweep(e.t1, e.t2) + 1e-9; const [a, b] = segOf(e, s), [l, p, q] = seg(id, a, b, dep, s + 'a', s + 'b'); cur.set(id + s, l); for (const [x, t] of [[q, s === 'p' ? 0 : Math.PI / 2], [p, s === 'p' ? Math.PI : Math.PI * 1.5]]) help(link('AcPointCurveConstraint', [x, k], on(t)), k, t); }; // đầu trục ngoài cung: ghi tường minh, ghi ngầm thì AUDIT báo lỗi
    const addEnt = (key, e0, s0) => { // s0: phần cần tới
      const z = cutN(s0), e = z ? real(e0, s0)[0] : e0, s = z ? z[1] : s0, id = key + ':' + (z ? `n${z[0]}:` : ''); if (e0.type === 'insert' && !cur.has(key + ':')) { const k = node('AcConstrainedRigidSet', 1, [], 0); cur.set(key + ':', 1); cur.set(key + ':c', k); sets.set(k, { m: [], e: e0 }); }
      const push = (o) => deps.push(Object.assign({ e: e0 }, z ? { kid: z[0] } : {}, o)), dep = (sg) => push({ seg: sg }); rs = e0.type === 'insert' ? cur.get(key + ':c') : 0;
      if (e.type === 'text' || e.type === 'insert') {
        if ((s === 'i' || e.type === 'insert') && !pts.has(id + 'i')) { pts.set(id + 'i', member(node('AcConstrainedPoint', 1, [90, own(), ...P3(10, e.p)], push({ sub: [3, -1] })))); }
        else if (s === 'c' && e.type === 'text' && !cur.has(id + 'c')) cur.set(id + 'c', seg(id, ...segOf(e, 'c'), push({ sub: [6, -90] }), 'ta', 'tb')[0]); else return;
        if (pts.has(id + 'i') && cur.has(id + 'c') && pts.has(id + 'ta')) link(CLS.co, [pts.get(id + 'ta'), pts.get(id + 'i')], true); return;
      }
      if (e.type === 'spline') {
        if (cur.has(id + 'c')) return;
        const C = e.ctrl, n = C.length, W = e.w && e.w.length === n ? e.w : [], cap = (q) => (q ? Math.max(8, q) : 0), g = [90, own(), 70, W.length ? 1 : 0, 70, 0, 90, e.deg, 40, 1e-9, 90, e.knots.length, 90, Math.max(8, e.knots.length), 90, 8, ...e.knots.flatMap((u) => [40, u]), 90, W.length, 90, cap(W.length), 90, 8, ...W.flatMap((u) => [40, u]), 90, n, 90, cap(n), 90, 8, ...C.flatMap((p) => P3(10, p)), 90, n], k = member(node('AcConstrainedSpline', 1, g, dep(null)));
        C.forEach((_, i) => { const q = member(node('AcConstrainedImplicitPoint', 1, [90, own(), 280, 4, 90, i, 90, k], 0)); g.push(90, { id: q }); pts.set(id + 'k' + i, q); if (clamped(e)) { if (!i) pts.set(id + 'a', q); else if (i === n - 1) pts.set(id + 'b', q); } }); cur.set(id + 'c', k); return;
      }
      const rp = e.type === 'ellipse' && e.rd ? used.get(key + ':n' + z[0]) : null;
      if (rp && (rp.has('c') || (rp.has('o') && (rp.has('a') || rp.has('b'))))) { // cần đúng đường elip: nút tròn, cung gắn với đối tượng, kèm elip phụ không gắn đối tượng, cùng tập cứng, trùng tâm (đọc lại: hostOf)
        if (!cur.has(id + 'c')) {
          const V = CAD.Curves, arc = e.rd === 'arc', r = G.len(e.maj), on = (t) => G.polar(e.c, G.ang(e.c, V.ePt(e, t)), r), k = member(node(arc ? 'AcConstrainedArc' : 'AcConstrainedCircle', 1, roundBody(e.c, r, arc && [on(e.t1), on(e.t2)]), dep(null)));
          if (arc) { point(id, 'a', 0, k); point(id, 'b', 1, k); } const o = point(id, 'o', 3, k, 'AcCenterPointConstraint'), h = (free = true, ellNode(id, e, 0)); cur.set(id + 'c', h); link(CLS.co, [pts.get(id + 'o'), o], false); // phải là ràng buộc tường minh: ghi ngầm thì AutoCAD bỏ cả mạng khi mở
        }
        free = true; if (s === 'p' || s === 'q') axis(id, e, s, 0); free = false; return;
      }
      if (rp) { // đường tròn, cung trong khối phóng lệch: ghi là elip thì AUDIT của AutoCAD xoá cả mạng ràng buộc
        if (cur.has(id + 'c')) return; const V = CAD.Curves, arc = e.rd === 'arc'; let c = e.c, r = G.len(e.maj), p = arc && V.ePt(e, e.t1), q = arc && V.ePt(e, e.t2);
        if (arc && rp.has('o')) { p = G.polar(c, G.ang(c, p), r); q = G.polar(c, G.ang(c, q), r); } else if (arc) { const m = G.mid(p, q), n = G.norm(G.perp(G.sub(q, p))); c = G.add(m, G.mul(n, G.dot(G.sub(c, m), n))); r = G.dist(c, p); } // dùng tâm: giữ tâm; dùng đầu mút: cung tròn đi qua hai đầu mút thật
        const k = member(node(arc ? 'AcConstrainedArc' : 'AcConstrainedCircle', 1, roundBody(c, r, arc && [p, q]), dep(null)));
        cur.set(id + 'c', k); if (arc) { point(id, 'a', 0, k); point(id, 'b', 1, k); } point(id, 'o', 3, k, 'AcCenterPointConstraint'); return;
      }
      if (e.type === 'ellipse') {
        if (!cur.has(id + 'c')) cur.set(id + 'c', ellNode(id, e, dep(null))); if ((s === 'p' || s === 'q') && !cur.has(id + s)) axis(id, e, s, push({ sub: [6, s === 'p' ? -90 : -91] })); return;
      }
      if (cur.has(id)) return; cur.set(id, 1);
      if (e.type === 'line') { cur.set(id + 'c', seg(id, e.p1, e.p2, dep(null), 'a', 'b')[0]); return; }
      if (e.type === 'pline') { // mọi cạnh thẳng; đỉnh chung của hai cạnh kề là một điểm
        const n = e.pts.length; e.pts.forEach((p, i) => { if (!straight(e, i)) return; const j = (i + 1) % n; const [k, a, b] = seg(id, p, e.pts[j], dep([i + 1, j + 1]), `e${i}a`, `e${i}b`); cur.set(id + 's' + i, k); for (const [v, q] of [[i, a], [j, b]]) { const o = pts.get(id + 'v' + v); if (o) link(CLS.co, [o, q], true); else pts.set(id + 'v' + v, q); } });
        return;
      }
      const arc = e.type === 'arc'; const k = node(arc ? 'AcConstrainedArc' : 'AcConstrainedCircle', 1, [90, own(), ...P3(10, e.c), 10, 0, 20, 0, 30, 1, 10, 1, 20, 0, 30, 0, 40, e.r, 40, 0, 40, Math.PI * 2, 40, 0, ...(arc ? [...P3(10, G.polar(e.c, e.a1, e.r)), ...P3(11, G.polar(e.c, e.a2, e.r))] : [])], dep(null));
      member(k); cur.set(id + 'c', k); if (arc) { point(id, 'a', 0, k); point(id, 'b', 1, k); } point(id, 'o', 3, k, 'AcCenterPointConstraint');
    };
    /** Ngang/đứng qua hai điểm: đường phụ (không gắn đối tượng) có hai đầu trùng hai điểm đó */
    const helper = (p, q, a, b) => {
      const l = G.dist(p, q) || 1, u = { x: (q.x - p.x) / l, y: (q.y - p.y) / l }; const k = node('AcConstrainedBoundedLine', 1, [90, 0, ...P3(10, p), ...P3(10, u), 290, 0, ...P3(10, p), ...P3(11, q)], 0);
      for (const [kind, o] of [[0, a], [1, b]]) { const h = node('AcConstrainedImplicitPoint', 1, [90, 0, 280, kind, 90, -1, 90, k], 0); link('AcPointCurveConstraint', [h, k], true); link(CLS.co, [o, h], false); } return k;
    };
    const get = ([id, s0]) => {
      const e0 = ents.get(id); addEnt(id, e0, s0); const z = cutN(s0), e = z ? real(e0, s0)[0] : e0, s = z ? z[1] : s0, key = id + ':' + (z ? `n${z[0]}:` : ''); if (!isPart(s)) return cur.get(key + s);
      if (s[0] === 'm' && !pts.has(key + s)) { const k = cur.get(key + (e.type === 'line' ? 'c' : 's' + s.slice(1))); const q = point(key, s, 2, k); link('AcMidPointConstraint', [q, k], true); }
      return pts.get(key + s);
    };
    const datum = {}, dims = []; let skip = 0;
    for (const c of cons) {
      const ids = c.r.map(get); if (ids.some((q) => !q)) { skip++; continue; }
      if (isDim(c)) { // 340 thứ nhất: phụ thuộc giá trị (V), thứ hai: phụ thuộc vào tham số/kích thước (D)
        const i = dims.push(c) - 1, an = c.k === 'an', t = an ? (c.h ? (c.s > 0 ? 3 : 1) : c.s > 0 ? 0 : 2) : c.k === 'dd' || c.k === 'dh' || c.k === 'dv' ? 1 : 0, z = (c.a || 0) + (c.k === 'dv' ? Math.PI / 2 : 0);
        const k = node(an ? 'AcAngleConstraint' : c.k === 'dr' || c.k === 'dd' ? 'AcRadiusDiameterConstraint' : 'AcDistanceConstraint', 0, [90, 0, 290, 0, 290, 1, 340, 'V' + i, 340, 'D' + i, 280, t, ...(an || c.k === 'dr' || c.k === 'dd' ? [] : t ? [10, c.a ? Math.cos(z) : c.k === 'dh' ? 1 : 0, 20, c.a ? Math.sin(z) : c.k === 'dv' ? 1 : 0, 30, 0] : [])]); nodes[k].con = ids; for (const q of ids) nodes[q].con.push(k); continue;
      }
      if (c.k === 'smo') { // nhóm làm trơn: trùng đầu, tiếp tuyến, cùng độ cong
        const cv = c.r.map((q) => get([q[0], q[1].replace(/[ab]$/, 'c').replace(/^e(\d+)c$/, 's$1')])), g = [90, 0, 290, 0, 290, 1, 90, 3], k = node('AcG2SmoothConstraint', 0, g), kid = (cl, L, imp) => { const n = node(cl, 0, [90, { id: k }, 290, imp, 290, 1]); nodes[n].con = L.slice(); for (const i of L) nodes[i].con.push(n); g.push(90, { id: n }); return n; };
        kid(CLS.co, ids, 1); const two = [kid(CLS.tan, cv, 0), kid('AcEqualCurvatureConstraint', cv, 0)]; for (const n of two) c.r.forEach((q, i) => { const e = ents.get(q[0]); if (e.type === 'spline') help(n, cv[i], CAD.Curves.sDom(e)[q[1] === 'b' ? 1 : 0]); }); continue;
      }
      if (c.k === 'hor' || c.k === 'ver') { const v = c.k === 'ver' ? 1 : 0, dk = c.k + (c.a ? c.a.toFixed(9) : ''); if (!datum[dk]) datum[dk] = node('AcConstrainedDatumLine', 0, [90, 0, 10, 0, 20, 0, 30, 0, 10, c.a ? Math.cos(c.a + v * Math.PI / 2) : 1 - v, 20, c.a ? Math.sin(c.a + v * Math.PI / 2) : v, 30, 0], 0); const L = ids.length < 2 ? ids[0] : helper(...c.r.map((q) => partPos(ents.get(q[0]), q[1])), ...ids); link(CLS[c.k], [L], false, [90, datum[dk]]); }
      else if (c.k === 'pc' && /ell|spl/.test(curveKind(ents.get(c.r[1][0]), c.r[1][1]))) { const [w] = real(ents.get(c.r[1][0]), c.r[1][1]), p = partPos(ents.get(c.r[0][0]), c.r[0][1]); help(link(CLS.pc, ids, false), ids[1], w.type === 'ellipse' ? CAD.Curves.eParam(w, p) : CAD.Curves.sParam(w, p)); }
      else link(c.k === 'eq' ? (isLine(ents.get(c.r[0][0]), c.r[0][1]) ? 'AcEqualLengthConstraint' : 'AcEqualRadiusConstraint') : CLS[c.k], ids, false);
    }
    for (const [k, { m, e }] of sets) { const c = Math.cos(e.rot || 0), s = Math.sin(e.rot || 0), b = (blkOf(K.hooks.docOf(), e) || {}).base || { x: 0, y: 0 }, x = e.sx == null ? 1 : e.sx, y = e.sy == null ? 1 : e.sy; // toạ độ khối → bản vẽ, đủ tỉ lệ và điểm gốc: AutoCAD dựng lại cả tham chiếu từ ma trận này
      nodes[k].g = [90, 0, 290, 0, ...[c * x, -s * y, 0, e.p.x - c * x * b.x + s * y * b.y, s * x, c * y, 0, e.p.y - s * x * b.x - c * y * b.y, 0, 0, 1, 0, 0, 0, 0, 1].flatMap((v) => [40, v]), 90, m.length, ...m.flatMap((i) => [90, { id: i }])]; }
    return { deps, nodes, dims, skip };
  }
  const TAIL = { AcHorizontalConstraint: 1, AcVerticalConstraint: 1, AcDistanceConstraint: 6, AcRadiusDiameterConstraint: 3, AcAngleConstraint: 3 };
  /** Đọc nhóm ràng buộc. g: [[mã, giá trị]…] của ACDBASSOC2DCONSTRAINTGROUP; depOf(handle) → { e, seg: chỉ số cạnh } | null. Trả về { cons, skip } */
  function fromNative(g, depOf, varOf, dimAt) {
    const cl = []; for (let i = 0; i + 1 < g.length; i++) if (g[i][0] === 1) cl.push([String(g[i][1]), +g[i + 1][1], i]); if (!cl.length) return { cons: [], skip: 0 };
    let p = cl[cl.length - 1][2] + 2; const N = new Map(); let skip = 0;
    for (const [c, id] of cl) {
      if (!g[p] || +g[p][1] !== id) return null; const n = +g[p + 1][1]; const con = g.slice(p + 2, p + 2 + n).map((q) => +q[1]); p += 3 + n; const len = bodyLen(c, (i) => (g[p + i] || [])[1]); if (!(len > 0)) return null;
      N.set(id, { c, con, b: g.slice(p, p + len) }); p += len;
    }
    const ref = (id) => {
      const n = N.get(id); if (!n || !n.c.startsWith('AcConstrained')) return null; // → [id, phần, đối tượng của bản vẽ]
      if (n.c === 'AcConstrainedRigidSet') { for (const q of n.b.slice(20)) { const m = N.get(+q[1]), o = m && m.c !== 'AcConstrainedImplicitPoint' && ref(+q[1]); if (o) return [o[0], 'c', o[2]]; } return null; }
      if (n.c === 'AcConstrainedImplicitPoint') { const k = +n.b[2][1], o = ref(+n.b[4][1]); if (!o) return null; const z = cutN(o[1]); if (z) { const w = real(o[2], o[1]); if (!w) return null; const s = tipOf(w[0], z[1], k, +n.b[3][1]); return s && [o[0], `n${z[0]}:${s}`, o[2]]; } if (o[2].type === 'ellipse' || o[2].type === 'spline' || o[2].type === 'text') { const s = tipOf(o[2], o[1], k, +n.b[3][1]); return s && [o[0], s, o[2]]; } const e = o[1][0] === 's'; const s = k === 3 ? 'o' : k === 2 ? (e ? 'm' + o[1].slice(1) : 'm') : e ? 'v' + (+o[1].slice(1) + k) % o[2].pts.length : k ? 'b' : 'a'; return [o[0], s, o[2]]; }
      if (/^0*$/.test(String(n.b[0][1]))) return hostOf(id, n);
      const d = depOf(String(n.b[0][1])); if (!d) return null; const w = d.kid ? real(d.e, `n${d.kid}:c`) : [d.e]; if (!w) return null; const t = w[0].type, s = (d.kid ? `n${d.kid}:` : '') + (d.sub ? (d.sub[0] === 3 ? 'i' : t === 'ellipse' ? (d.sub[1] === -91 ? 'q' : 'p') : 'c') : t === 'pline' ? 's' + d.seg : 'c'); return hasPart(d.e, s) ? [d.id == null ? d.e.id : d.id, s, d.e] : null;
    };
    const mates = (id, cls) => N.get(id).con.map((x) => N.get(x)).filter((q) => q && q.c === cls).map((q) => [q, q.con.find((x) => x !== id && (N.get(x) || {}).c !== 'AcHelpParameter')]).filter((q) => N.has(q[1])), tipsOf = (id) => N.get(id).con.flatMap((x) => (N.get(x) || { con: [] }).con).filter((x, i, L) => L.indexOf(x) === i && (N.get(x) || {}).c === 'AcConstrainedImplicitPoint' && +N.get(x).b[4][1] === id);
    /** Elip phụ (không gắn đối tượng) đứng thay đường tròn, cung trong khối phóng lệch, hoặc trục của nó → [id, phần, đối tượng] */
    const hostOf = (id, n) => {
      if (/Ellipse$/.test(n.c)) { for (const t of tipsOf(id)) if (+N.get(t).b[2][1] === 3) for (const [, m] of mates(t, CLS.co)) { const w = N.get(m); if (w.c !== 'AcConstrainedImplicitPoint' || +w.b[2][1] !== 3) continue; const h = N.get(+w.b[4][1]); if (h && +h.b[1][1] === +n.b[1][1] && /^AcConstrained(Circle|Arc)$/.test(h.c)) return ref(+w.b[4][1]); } return null; }
      if (n.c === 'AcConstrainedBoundedLine') for (const t of tipsOf(id)) for (const [q, m] of mates(t, CLS.pc)) { const h = m !== id && /Ellipse$/.test(N.get(m).c) && q.con.map((x) => N.get(x)).find((x) => x && x.c === 'AcHelpParameter'), o = h && ref(m); if (o) return [o[0], o[1].replace(/c$/, Math.abs(Math.sin(+h.b[0][1])) > 0.5 ? 'q' : 'p'), o[2]]; }
      return null;
    };
    /** Phần của điểm ngầm loại k (0 đầu, 1 cuối, 2 giữa, 3 tâm, 4 đỉnh điều khiển thứ i) trên nét s của e */
    const tipOf = (e, s, k, i) => { if (k === 3) return 'o'; if (e.type === 'spline') return k === 4 ? (clamped(e) && !i ? 'a' : clamped(e) && i === e.ctrl.length - 1 ? 'b' : 'k' + i) : null; if (e.type === 'text') return k ? null : 'i'; if (e.type === 'ellipse') return s === 'c' && k < 2 ? 'ab'[k] : null; if (e.type === 'pline') return k === 2 ? 'm' + s.slice(1) : 'v' + (+s.slice(1) + k) % e.pts.length; return 'abm'[k] || null; };
    // hệ trục của nhóm (UCS lúc tạo, hoặc khối chèn xoay bị phá vỡ): phương ngang/đứng tính theo hệ này
    const ax = [], ay = []; for (const [c, v] of g) { if (c === 10 && ax.length < 3) ax.push(+v); else if (c === 20 && ay.length < 3) ay.push(+v); else if (c === 1) break; } const flat = ax.length < 3 || Math.hypot(ax[1], ay[1]) < 1e-9 || Math.hypot(ax[2], ay[2]) < 1e-9;
    const angleOf = (k, b) => { const D = N.get(+(b[3] || [])[1]), q = k === 'ver' ? Math.PI / 2 : 0; let x = 1 - (q ? 1 : 0), y = q ? 1 : 0; if (D && D.c === 'AcConstrainedDatumLine') { const u = D.b.filter((z) => z[0] === 10)[1], v = D.b.filter((z) => z[0] === 20)[1]; if (u && v && Math.hypot(+u[1], +v[1]) > 1e-9) { x = +u[1]; y = +v[1]; } } if (!flat) [x, y] = [ax[1] * x + ax[2] * y, ay[1] * x + ay[2] * y]; return Math.atan2(y, x) - q; };
    const aux = (id) => { const p = N.get(id), l = p && p.c === 'AcConstrainedImplicitPoint' && N.get(+p.b[4][1]); return !!l && /^0*$/.test(String(l.b[0][1])) && !hostOf(+p.b[4][1], l); };
    /** Đường phụ không gắn đối tượng → hai điểm thật trùng với hai đầu của nó */
    const ends = (id) => {
      const out = [null, null]; const n = N.get(id); if (!n) return [null];
      for (const c1 of n.con) { const q = N.get(c1); if (!q || q.c !== CLS.pc) continue; const h = q.con.find((x) => x !== id), p = N.get(h); if (!p || p.c !== 'AcConstrainedImplicitPoint' || +p.b[4][1] !== id) continue; const kd = +p.b[2][1]; if (kd > 1) continue; for (const c2 of p.con) { const z = N.get(c2); if (z && z.c === CLS.co) { const o = ref(z.con.find((x) => x !== h)); if (o) out[kd] = o; } } }
      return out;
    };
    const dimOf = (c, b) => { // kích thước: 340 thứ nhất = phụ thuộc giá trị → biến
      const t = +(b[5] || [])[1]; if (!varOf) return null; const vr = varOf(String((b[3] || [])[1])); if (!vr || typeof vr.v !== 'number') return null; const o = { n: vr.n, v: vr.v };
      if (c === 'AcAngleConstraint') return t >= 0 && t < 4 ? Object.assign(o, { k: 'an', s: t === 0 || t === 3 ? 1 : -1 }, t === 1 || t === 3 ? { h: 1 } : {}) : null; if (c === 'AcRadiusDiameterConstraint') return Object.assign(o, { k: t === 1 ? 'dd' : 'dr' });
      if (t === 0) return Object.assign(o, { k: 'da' }); if (t !== 1) return null; let x = +b[6][1], y = +b[7][1]; if (!flat) [x, y] = [ax[1] * x + ax[2] * y, ay[1] * x + ay[2] * y]; let a = Math.atan2(y, x); a -= Math.PI * Math.round(a / Math.PI); const dv = Math.abs(a) > Math.PI / 4 + 1e-9; if (dv) a -= Math.sign(a) * Math.PI / 2; return Object.assign(o, { k: dv ? 'dv' : 'dh' }, Math.abs(a) > 1e-9 ? { a } : {});
    };
    const K = Object.fromEntries(Object.entries(CLS).map(([k, c]) => [c, k])); K.AcEqualLengthConstraint = K.AcEqualRadiusConstraint = 'eq'; const cons = [];
    for (const { c, con: con0, b } of N.values()) {
      if (c.startsWith('AcConstrained') || c === 'AcCenterPointConstraint' || c === 'AcHelpParameter' || c === 'AcEqualCurvatureConstraint' || +b[1][1] === 1 || (+b[0][1] > 0 && (N.get(+b[0][1]) || {}).c === 'AcG2SmoothConstraint')) continue; const con = con0.filter((x) => (N.get(x) || {}).c !== 'AcHelpParameter');
      if (c === 'AcG2SmoothConstraint') { const q = b.slice(4).map((x) => N.get(+x[1])).find((x) => x && x.c === CLS.co), L = q && q.con.map((x) => { const o = ref(x), P = N.get(x); if (!o || cutN(o[1])) return null; if (o[2].type === 'pline') { const w = P.c === 'AcConstrainedImplicitPoint' && ref(+P.b[4][1]); return w && [o[0], 'e' + w[1].slice(1) + (+P.b[2][1] ? 'b' : 'a'), o[2]]; } return o; }); if (!L || L.length !== 2 || L.some((x) => !x)) { skip++; continue; } if (L[0][2].type !== 'spline') L.reverse(); if (L[0][2].type !== 'spline') { skip++; continue; } cons.push({ k: 'smo', r: L.map((x) => [x[0], x[1]]) }); continue; } // (290 đầu = 1: ràng buộc ngầm của hình)
      const dm = TAIL[c] >= 3 ? dimOf(c, b) : null; if (dm && dimAt) { const w = dimAt(String((b[4] || [])[1])); if (w) dm._at = w; } const k = dm ? dm.k : K[c]; let r = k && con.map(ref); if ((k === 'hor' || k === 'ver') && con.length === 1 && !r[0]) r = ends(con[0]); if (k === 'co' && con.some(aux)) continue; // đầu đường phụ của ngang/đứng qua hai điểm
      if (k === 'pc' && con.length === 2 && con.some((x, i) => { const P = N.get(x), w = P && P.c === 'AcConstrainedImplicitPoint' && !r[i] && r[1 - i] && ref(+P.b[4][1]); return w && w[0] === r[1 - i][0] && /^(.*:)?[pq]$/.test(w[1]) && w[1].replace(/[pq]$/, 'c') === r[1 - i][1]; })) continue; // đầu trục nằm trên chính elip của nó
      if (!k || !r.length || r.some((q) => !q) || r.some((q) => !hasPart(q[2], q[1]))) { skip++; continue; }
      let L = r.map((q) => [q[0], q[1]]); if (k === 'co' && L.length === 2 && L[0].join() === L[1].join()) continue; /* tâm của elip phụ */ if (k === 'pc' && !isPart(L[0][1])) L.reverse(); if (k === 'sym' && L.length !== 3) { skip++; continue; }
      cons.push(dm ? Object.assign(dm, { r: L }) : k === 'hor' || k === 'ver' ? withAngle({ k, r: L }, angleOf(k, b)) : { k, r: L });
    }
    return { cons, skip };
  }
  CAD.ConsJS = { toNative, fromNative };
})(globalThis.CAD = globalThis.CAD || {});
