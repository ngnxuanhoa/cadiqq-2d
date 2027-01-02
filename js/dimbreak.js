/* CADIQQ 2D - Ngắt quãng đường gióng, đường kích thước (DIMBREAK).
   Quy tắc đo từ AutoCAD 2027:
   - khe rộng 3.75 (biến của kiểu: dimbreak) × tỉ lệ, chỗ cắt ở giữa khe, cung: đo theo chiều dài cung; không tràn khỏi nét, bỏ chỗ cắt nằm dưới mũi tên;
   - ngắt được đường gióng, đường kích thước, cung, đường bán kính; chữ cắt qua thì khe ôm khung chữ; mặt cắt và điểm không ngắt.
   e.brk = [{ k, p, q, m }]: khe từ p tới q (cung: ngược chiều kim đồng hồ); k: 0, 1 đường gióng, 3 đường kích thước; m: 1 khe đặt tay. e.brw: đối tượng liên kết đang không cắt qua (xem mltools.js).
   Hình kích thước (E.dimGeom) được cắt khi vẽ; khe do đối tượng khác gây ra tự tính lại sau mỗi lệnh. */
(function (CAD) {
  'use strict';
  const { G, E } = CAD, ML = CAD.MLeader, base = Object.assign({}, E), has = (e) => e.type === 'dim' && !!e.brk && e.brk.length > 0;
  const turn = (a) => { const x = G.normAng(a); return x > 2 * Math.PI - 1e-9 ? 0 : x; }, K = E.dimKern;
  E.transform = (e, m) => {
    if (!has(e)) return base.transform(e, m); const T = (p) => CAD.M.apply(m, p), mir = CAD.M.det(m) < 0, ang = e.dt === 'angular', B = e.brk;
    base.transform(e, m); e.brk = B.map((b) => { const sw = mir && ang, o = Object.assign({}, b, { p: T(sw ? b.q : b.p), q: T(sw ? b.p : b.q) }); if (sw && b.k < 2) o.k = 1 - b.k; return o; }); return e; // lật kích thước góc: hai cạnh đổi chỗ, chiều cung đảo lại
  };

  /* ---------- Các nét ngắt được ---------- */
  const unitAt = (a) => G.polar({ x: 0, y: 0 }, a, 1);
  /** Nét ngắt được của kích thước (hình chưa cắt): { k, P: [đầu, cuối], a: 0 } hoặc { k, A: cung }; phần nằm dưới mũi tên đã bỏ */
  function tracks(e, doc, own) {
    if (e.bg && (own || e.brw || has(e))) e = E.dimOwn(doc, Object.assign({}, e)); // hình khối *D của tệp có thể đã cắt sẵn
    const g = E.dimGeom(e, E.dimSt(doc, e), true), T = []; let X;
    if (e.dt === 'radius' || e.dt === 'diameter') X = [[3, e.c, G.norm(G.sub(e.tp, e.c))]]; else if (e.dt === 'angular') X = [[0, e.c, unitAt(e.a1)], [1, e.c, unitAt(e.a2)]]; else if (e.dt === 'linear' || e.dt === 'aligned') { const u = E.dimDir(e), n = G.norm(E.dimObl(e, u)); X = [[3, e.p3, u], [0, e.p1, n], [1, e.p2, n]]; } else return T;
    const R = K.run([4, e.dt === 'angular' ? 1 : 0, e.c ? e.c.x : 0, e.c ? e.c.y : 0, e.r || 0, X.length, ...X.flatMap(([k, o, u]) => [k, o.x, o.y, u.x, u.y]), ...K.pack(g), g.arrows.length, ...g.arrows.flatMap((a) => (a.pts ? [0, ...a.pts.flatMap((p) => [p.x, p.y])] : [1, a.c.x, a.c.y, a.r, 0, 0, 0]))]);
    for (let i = 1; i < R.length;) if (R[i]) { T.push({ k: R[i + 1], A: { c: { x: R[i + 2], y: R[i + 3] }, r: R[i + 4], a1: R[i + 5], a2: R[i + 6] }, n: R[i + 7] }); i += 8; } else { T.push({ k: R[i + 1], P: [{ x: R[i + 2], y: R[i + 3] }, { x: R[i + 4], y: R[i + 5] }], a: 0, l: T.length, n: 0 }); i += 6; }
    return T;
  }
  /** Khe b nào nằm trên nét nào → các [số khe, số nét, từ, tới] (cung: góc tính từ đầu cung) */
  function lies(T, B) {
    const R = K.run([5, T.length, ...T.flatMap((t) => (t.A ? [1, t.k, t.A.c.x, t.A.c.y, t.A.r, t.A.a1, t.A.a2] : [0, t.k, t.P[0].x, t.P[0].y, t.P[1].x, t.P[1].y, 0])), B.length, ...B.flatMap((b) => [b.k, b.p.x, b.p.y, b.q.x, b.q.y])]), o = []; for (let i = 1; i < R.length; i += 4) o.push([R[i], R[i + 1], R[i + 2], R[i + 3]]); return o;
  }
  const at = (t, s) => (t.A ? G.polar(t.A.c, t.A.a1 + s / t.A.r, t.A.r) : G.add(t.P[0], G.mul(G.norm(G.sub(t.P[1], t.P[0])), s)));
  const gapOf = (e, doc) => { const v = E.dimVars(e, E.dimSt(doc, e)), k = e.ds ? ((E.dimSt(doc, e) || {}).dimscale || 1) : v.dimscale || 1; return (+v.dimbreak >= 0 ? +v.dimbreak : 3.75) * k; };
  /** Khoảng của cung nằm trong khung chữ q */
  function arcBox(A, q) { const R = K.run([6, A.c.x, A.c.y, A.r, A.a1, A.a2, q.b.minx, q.b.miny, q.b.maxx, q.b.maxy, q.o.x, q.o.y, q.r]), o = []; for (let i = 1; i < R.length; i += 2) o.push([R[i], R[i + 1]]); return o; }
  /** Khe do đối tượng x gây ra: [thứ tự nét, 0, từ, tới] theo chiều dài */
  function gapsOf(T, x, doc, g) {
    const S = ML.solids(x, doc), R = []; if (!S.k.length && !S.t.length) return R; const Q = T.map((t) => (t.A ? { P: [], a: 0 } : t)); R.push(...ML.gapsOf(Q, S, doc, g));
    T.forEach((t, i) => { if (!t.A) return; const A = t.A, n = t.n * A.r, add = (a, b) => { const p = Math.max(0, a * A.r - g / 2), q = Math.min(n, b * A.r + g / 2); if (q - p > 1e-9) R.push([i, 0, p, q]); }, K = { k: 'A', c: A.c, r: A.r, a1: A.a1, a2: A.a2 }; for (const q of S.k) for (const z of E.primInt(K, q)) { let s = turn(G.ang(A.c, z) - A.a1); if (s > t.n + 1e-6) s = 0; add(s, s); } for (const q of S.t) for (const [a, b] of arcBox(A, q)) add(a, b); }); return R;
  }
  const toBrk = (T, R, m) => R.map((r) => Object.assign({ k: T[r[0]].k, p: at(T[r[0]], r[2]), q: at(T[r[0]], r[3]) }, m ? { m: 1 } : null));
  /** Khe đang lưu → cùng dạng với gapsOf */
  const back = (T, B) => ML.mergeGaps(lies(T, B).map(([, i, a, b]) => { const A = T[i].A; return [i, 0, A ? a * A.r : a, A ? b * A.r : b]; }));
  const autos = (e) => (e.brk || []).filter((b) => !b.m), hands = (e) => (e.brk || []).filter((b) => b.m);
  /** Ghi khe; hình khối *D của tệp có thể đã cắt sẵn theo khe cũ → dựng lại theo kiểu kích thước */
  function set(e, doc, B) { if (has(e) && e.bg) E.dimOwn(doc, e); if (B.length) e.brk = B; else delete e.brk; if (doc.touch) doc.touch(e); return e; }
  const near = (e, doc, g, list) => { const f = has(e) ? Object.assign({}, e, { brk: null }) : e; return CAD.Spatial.query(doc, list || doc.entities, E.bbox(f, doc), g).filter((x) => x !== e && x.id !== e.id && (!doc.isVisible || doc.isVisible(x))); };
  /** Ngắt e tại chỗ cắt các đối tượng objs (null: mọi đối tượng cắt qua). keep: giữ cả khe đang có; khe đặt tay luôn giữ. Trả về số khe */
  function breakAt(e, doc, objs, keep) { const g = gapOf(e, doc); if (!(g > 0)) return 0; const T = tracks(e, doc), N = (objs || near(e, doc, g)).flatMap((x) => gapsOf(T, x, doc, g)); if (!N.length) return 0; ML.setWait(e, keep ? ML.waits(e, doc).filter((i) => !(objs || []).some((x) => x.id === i)) : []); set(e, doc, [...toBrk(T, ML.mergeGaps([...(keep ? back(T, autos(e)) : []), ...N])), ...hands(e)]); return N.length; }
  /** Ngắt giữa hai điểm: chiếu lên nét gần nhất */
  function breakManual(e, doc, a, b) {
    const T = tracks(e, doc), J = (t, p) => { if (t.A) { let s = turn(G.ang(t.A.c, p) - t.A.a1); if (s > t.n) s = s - t.n > (2 * Math.PI - t.n) / 2 ? 0 : t.n; return [s * t.A.r, G.dist(p, at(t, s * t.A.r))]; } const n = G.dist(t.P[0], t.P[1]), s = Math.max(0, Math.min(n, G.dot(G.sub(p, t.P[0]), G.norm(G.sub(t.P[1], t.P[0]))))); return [s, G.dist(p, at(t, s))]; };
    let bi = -1, bd = Infinity; T.forEach((t, i) => { const d = J(t, a)[1] + J(t, b)[1]; if (d < bd - 1e-9) { bd = d; bi = i; } }); if (bi < 0) return 0; const s = [J(T[bi], a)[0], J(T[bi], b)[0]].sort((x, y) => x - y); if (s[1] - s[0] < 1e-9) return 0; set(e, doc, [...(e.brk || []), ...toBrk(T, [[bi, 0, ...s]], true)]); return 1;
  }
  const clear = (e, doc) => { const h = has(e), w = !!e.brw; if (h) set(e, doc, []); ML.setWait(e, []); return h || w; };
  const same = (A, B) => { const t = (r) => 1e-6 * Math.max(1, Math.abs(r[3])); return A.length === B.length && A.every((r, i) => r[0] === B[i][0] && Math.abs(r[2] - B[i][2]) < t(r) && Math.abs(r[3] - B[i][3]) < t(r)); };
  /** Các đối tượng đang gây ra đúng những khe tự động của e; null: không còn khớp */
  function link(e, doc, list) {
    const g = gapOf(e, doc), S0 = autos(e); if (!S0.length || !(g > 0)) return null; const T = tracks(e, doc), S = back(T, S0), ids = [], N = [], inS = (r) => S.some((s) => s[0] === r[0] && s[2] <= r[2] + 1e-6 * Math.max(1, r[3]) && s[3] >= r[3] - 1e-6 * Math.max(1, r[3]));
    for (const x of near(e, doc, g, list)) { const q = gapsOf(T, x, doc, g); if (q.length && q.every(inS)) { ids.push(x.id); N.push(...q); } } return ids.length && same(ML.mergeGaps(N), S) ? ids : null;
  }
  /** Mọi đối tượng liên kết, kể cả đang không cắt qua; null: không có hoặc không còn khớp */
  const linked = (e, doc, list) => { const L = autos(e).length ? link(e, doc, list) : e.brw ? [] : null; return L && [...new Set([...L, ...(e.brw || [])])]; };
  /** Khe đặt tay đi theo nét của nó khi kích thước đổi hình */
  function follow(e, T) { let ch = false; const Q = e.brk || [], held = Q.some((b) => b.m) ? new Set(lies(T, Q).map((q) => q[0])) : null, B = Q.map((b, i) => { if (!b.m) return b; const L = T.filter((t) => t.k === b.k); if (!L.length || held.has(i)) return b; ch = true; const t = L[0], pr = (p) => { if (t.A) return G.polar(t.A.c, G.ang(t.A.c, p), t.A.r); const u = G.norm(G.sub(t.P[1], t.P[0])); return G.add(t.P[0], G.mul(u, G.dot(G.sub(p, t.P[0]), u))); }; return Object.assign({}, b, { p: pr(b.p), q: pr(b.q) }); }); return ch ? B : null; }

  /* ---------- Khe đi theo khi sửa ---------- */
  const B0 = CAD.Leader.before, A0 = CAD.Leader.after, hold = new Set();
  CAD.Leader.before = (doc) => { const R = B0(doc); R.d = []; hold.clear(); for (const e of doc.entities) if (has(e) || (e.type === 'dim' && e.brw)) R.d.push([e.id, linked(e, doc)]); return R; };
  CAD.Leader.after = (doc, R) => {
    let n = A0(doc, R); if (!R.d || R.L !== doc.entities) { hold.clear(); return n; }
    for (const [id, ids] of R.d) {
      const e = doc.get(id); if (!e || (!has(e) && !ids) || hold.has(id)) continue; const T = tracks(e, doc), g = gapOf(e, doc), h = follow(e, T); let N = null;
      if (ids) { const q = ML.regap(T, ids, doc, g, gapsOf); if (!ML.sameW(e, q.W)) { ML.setWait(e, q.W); n++; } if (!same(q.N, back(T, autos(e)))) N = toBrk(T, q.N); }
      if (N || h) { set(e, doc, [...(N || autos(e)), ...(h ? h.filter((b) => b.m) : hands(e))]); n++; }
    }
    for (let i = doc.entities.length - 1; i >= 0; i--) { const e = doc.entities[i]; if (!(e.id >= R.id)) break; if (e.type === 'dim' && e.brw && !hold.has(e.id)) delete e.brw; if (has(e) && !hold.has(e.id) && autos(e).length && !link(e, doc)) { set(e, doc, hands(e)); n++; } } // bản chép không kèm vật cản: đường liền lại
    hold.clear(); return n;
  };
  /** Kích thước đọc từ tệp (BREAKDATA): objs đối tượng gây khe, M khe đặt tay [{k, p, q}] */
  function load(e, doc, objs, M) {
    if (ML.is(e)) { ML.loadWait(e, doc, objs); return 0; }
    const T = tracks(e, doc, true), g = gapOf(e, doc), W = [], N = g > 0 ? ML.mergeGaps(objs.flatMap((x) => { const q = gapsOf(T, x, doc, g); if (!q.length) W.push(x.id); return q; })) : [], H = []; ML.setWait(e, W);
    for (const m of M) for (const t of T) if (t.k === m.k) { const f = (b) => lies([t], [Object.assign({ k: t.k }, b)]).length > 0; if (f(m)) { H.push({ k: m.k, p: m.p, q: m.q, m: 1 }); break; } if (t.A && f({ p: m.q, q: m.p }) && turn(G.ang(t.A.c, m.q) - G.ang(t.A.c, m.p)) > Math.PI) { H.push({ k: m.k, p: m.q, q: m.p, m: 1 }); break; } }
    const B = [...toBrk(T, N), ...H]; if (B.length) e.brk = B; return B.length;
  }
  /** Dữ liệu BREAKDATA để ghi tệp: { ids: đối tượng gây khe, m: khe đặt tay [{ k, p, q }] }; null: không ngắt */
  function data(e, doc, list) {
    if (ML.is(e)) { if (!ML.hasBr(e) && !e.brw) return null; const q = ML.linked(e, doc, list), h = ML.handGaps(e, q.hand); return { ids: q.ids, m: h.map(([k, p, q]) => ({ k, p, q })) }; }
    if (!has(e) && !e.brw) return null; const ids = linked(e, doc, list); return { ids: ids || [], m: (ids ? hands(e) : e.brk || []).map((b) => ({ k: b.k, p: b.p, q: b.q })) };
  }
  CAD.DimBreak = { load, data, is: (e) => !!e && e.type === 'dim' && ['linear', 'aligned', 'angular', 'radius', 'diameter'].includes(e.dt), has, tracks, gapOf, breakAt, breakManual, clear, link, hold: (e) => hold.add(e.id), autos, hands };
})(globalThis.CAD = globalThis.CAD || {});
