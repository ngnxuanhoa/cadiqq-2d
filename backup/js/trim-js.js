/* CADIQQ - Phần tính của TRIM, EXTEND, BREAK đa tuyến bằng JavaScript (js/commands.js, js/curves.js tới bản 1.6.157), nay ở rust/glkern/src/trm.rs.
   Chỉ để đối chiếu trong tests/run.js: CAD.TrimJS. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, O = { edge: 0 }, edgeMode = () => O.edge, { eRel, eParam, eClosest, eSweep, eFull, sDom, sClosedGeom, sParam, subSpline: subCurve, joinSplines } = Object.assign({ eRel: (e, t) => G.normAng(t - (e.t1 || 0)) }, CAD.Curves);
  /* Phần tính của TRIM, EXTEND viết thành hàm sinh (function*), dừng được sau mỗi cạnh: lúc bấm chạy một mạch (all), lúc rê chuột chạy từng lát vài ms (trimHover) */
  const all = (g) => { let r; do r = g.next(); while (!r.done); return r.value; };
  /** Nguyên thủy P có thể chạm hộp b không (false: chắc chắn không) */
  function primNear(P, b) {
    const t = 1e-6 * (1 + b.maxx - b.minx + b.maxy - b.miny), q = primBox(P); if (q.maxx < b.minx - t || q.minx > b.maxx + t || q.maxy < b.miny - t || q.miny > b.maxy + t) return false;
    if (P.k === 'L') { const dx = P.b.x - P.a.x, dy = P.b.y - P.a.y; return Math.abs(dx * ((b.miny + b.maxy) / 2 - P.a.y) - dy * ((b.minx + b.maxx) / 2 - P.a.x)) <= (Math.abs(dx) * (b.maxy - b.miny) + Math.abs(dy) * (b.maxx - b.minx)) / 2 + t * (Math.abs(dx) + Math.abs(dy)); }
    return Math.hypot(Math.max(P.c.x - b.minx, b.maxx - P.c.x), Math.max(P.c.y - b.miny, b.maxy - P.c.y)) >= P.r - t - 1e-6 * P.r; // hộp nằm lọt trong đường tròn: không chạm
  }
  /** Hàm hỏi: hộp b có chạm nguyên thủy nào của L không */
  function touching(L) { let T = null; return (b) => { if (L.length <= 32) return L.some((P) => primNear(P, b)); if (!T) { T = new CAD.RTree(); T.load(L.map((P) => Object.assign(primBox(P), { P }))); } const t = 1e-6 * (1 + b.maxx - b.minx + b.maxy - b.miny); return T.search({ minx: b.minx - t, miny: b.miny - t, maxx: b.maxx + t, maxy: b.maxy + t }).some((x) => primNear(x.P, b)); }; }
  /** Nguyên thủy của cạnh x, bỏ khối, đường cong, đa tuyến và đối tượng con có khung bao không chạm đường đang xét (near): khỏi bung cả bản vẽ khi đường đó dài */
  const CULL = { insert: 1, spline: 1, ellipse: 1, pline: 1 };
  function primsNear(doc, x, near) {
    if (!CULL[x.type]) return E.prims(x, doc); if (!x.clip && !near(E.bbox(x, doc))) return []; if (x.type !== 'insert') return E.prims(x, doc);
    const out = []; for (const c of CAD.Blocks.expand(x, doc)) if (!CULL[c.type] || c.clip || near(CAD.Blocks.childBox(c, doc))) for (const Q of c.type === 'insert' ? primsNear(doc, c, near) : E.prims(c, doc)) out.push(Q); return out;
  }
  function* cutPoints(cad, target, edges, imp) {
    const pts = [];
    const tp = E.prims(target, cad.doc); const curve = CAD.Curves.isCurve(target);
    const chunks = []; for (let i = 0; i < tp.length; i += 32) { const L = tp.slice(i, i + 32); chunks.push({ L, b: L.reduce((a, q) => G.bboxUnion(a, primBox(q)), G.bboxEmpty()) }); } // từng cụm: cạnh thẳng không đi qua hộp thì bỏ cả cụm
    const miss = (Q, b) => { if (Q.k !== 'L') return false; const t = 1e-6, x = b.maxx - b.minx, y = b.maxy - b.miny; if (Math.max(Q.a.x, Q.b.x) < b.minx - t || Math.min(Q.a.x, Q.b.x) > b.maxx + t || Math.max(Q.a.y, Q.b.y) < b.miny - t || Math.min(Q.a.y, Q.b.y) > b.maxy + t) return true; const dx = Q.b.x - Q.a.x, dy = Q.b.y - Q.a.y; return Math.abs(dx * ((b.miny + b.maxy) / 2 - Q.a.y) - dy * ((b.minx + b.maxx) / 2 - Q.a.x)) > (Math.abs(dx) * y + Math.abs(dy) * x) / 2 + t * (Math.abs(dx) + Math.abs(dy)); };
    const near = touching(tp);
    for (const e of edges) {
      if (e === target || (e.id != null && e.id === target.id)) continue; yield;
      for (const Q of primsNear(cad.doc, e, near)) for (const C of chunks) if (!miss(Q, C.b)) for (const Pp of C.L) for (const x of E.primInt(Pp, Q)) { const ec = CAD.Curves.isCurve(e); pts.push(curve ? CAD.Curves.exact(target, ec ? e : Q, x) : ec ? CAD.Curves.exact(e, Pp, x) : x); }
    }
    if (imp) for (const p of yield* impCut(imp, target, tp)) pts.push(p); return pts;
  }
  /* ----- Đa tuyến: đọc theo tham số (chỉ số cạnh k, t ∈ [0,1]); giao điểm chỉ tính quanh chỗ cần, qua cây R ----- */
  const primBox = (P) => {
    if (P.k === 'L') return { minx: Math.min(P.a.x, P.b.x), miny: Math.min(P.a.y, P.b.y), maxx: Math.max(P.a.x, P.b.x), maxy: Math.max(P.a.y, P.b.y) };
    if (P.k === 'C') return { minx: P.c.x - P.r, miny: P.c.y - P.r, maxx: P.c.x + P.r, maxy: P.c.y + P.r };
    const b = E.bbox({ type: 'arc', c: P.c, r: P.r, a1: P.a1, a2: P.a2 }); return { minx: b.minx, miny: b.miny, maxx: b.maxx, maxy: b.maxy };
  };
  const plSegSw = (S) => (S.k === 'A' ? 4 * Math.atan(S.b) : 0); // góc quét có dấu của cạnh cung
  const plSegT = (S, p) => { // tham số của điểm p (đã nằm trên cạnh) theo chiều đa tuyến
    if (S.k === 'L') { const d = G.sub(S.b, S.a); return G.dot(G.sub(p, S.a), d) / G.dot(d, d); }
    const sw = plSegSw(S); let da = G.ang(S.c, p) - G.ang(S.c, S.p); if (sw < 0) da = -da;
    da = G.normAng(da); if (da > Math.abs(sw) + (G.TAU - Math.abs(sw)) / 2) da -= G.TAU; return da / Math.abs(sw);
  };
  const plSegPt = (S, t) => { if (S.k === 'L') return G.lerp(S.a, S.b, t); return G.polar(S.c, G.ang(S.c, S.p) + plSegSw(S) * t, S.r); };
  const plSegDist = (S, p) => { if (S.k === 'L') return G.distToSeg(p, S.a, S.b); const t = plSegT(S, p); return t >= 0 && t <= 1 ? Math.abs(G.dist(S.c, p) - S.r) : Math.min(G.dist(p, S.p), G.dist(p, S.q)); };
  /** Bộ đọc đa tuyến: cạnh, cạnh gần điểm, điểm cắt trên từng cạnh (với cạnh cắt khác và tự cắt), trích đoạn con */
  const plineCutter = (cad, e, edges) => all(plineCutterG(cad, e, edges));
  function* plineCutterG(cad, e, edges, imp) {
    const S = E.plineSegs(e).filter((x) => x.k === 'L' || Math.abs(x.b) > 1e-9); const n = S.length; const closed = !!e.closed && n > 1;
    S.forEach((x) => { if (x.k === 'L') { x.p = x.a; x.q = x.b; } });
    const self = new CAD.RTree(); self.load(S.map((x, k) => Object.assign(primBox(x), { k })));
    const ext = [], near = touching(S); for (const o of edges) { if (o === e || (o.id != null && o.id === e.id)) continue; yield; for (const Q of primsNear(cad.doc, o, near)) ext.push(Object.assign(primBox(Q), { Q, cv: CAD.Curves.isCurve(o) ? o : null })); }
    const other = new CAD.RTree(); other.load(ext);
    const cache = new Map(); const tolV = 1e-9;
    // Edge = Extend: hỏi Rust theo nhóm 32 cạnh, chỉ những nhóm quanh chỗ bấm
    const grp = new Map(), impAt = (k) => { const g = k >> 5; let M = grp.get(g); if (!M) { grp.set(g, M = Array.from({ length: 32 }, () => [])); for (const x of all(impCut(imp, e, S.slice(g * 32, g * 32 + 32), true))) M[x.k].push(x); } return M[k & 31]; };
    if (imp) yield* impCut(imp, e, [], true);
    const cuts = (k) => {
      if (cache.has(k)) return cache.get(k);
      const P = S[k], bx = primBox(P), ts = [];
      const add = (p) => { const t = plSegT(P, p); if (t > -1e-9 && t < 1 + 1e-9) ts.push(Math.min(1, Math.max(0, t))); };
      for (const it of other.search(bx)) for (const x of E.primInt(P, it.Q)) add(it.cv ? CAD.Curves.refineInt(it.cv, P, x) : x);
      if (imp) impAt(k).forEach(add);
      for (const it of self.search(bx)) {
        const j = it.k; if (j === k) continue; const Q = S[j];
        const adjPrev = j === k - 1 || (closed && k === 0 && j === n - 1), adjNext = j === k + 1 || (closed && k === n - 1 && j === 0);
        for (const x of E.primInt(P, Q)) {
          if (adjPrev && G.dist(x, P.p) <= tolV * (1 + Math.abs(P.p.x) + Math.abs(P.p.y))) continue; // đỉnh chung với cạnh kề
          if (adjNext && G.dist(x, P.q) <= tolV * (1 + Math.abs(P.q.x) + Math.abs(P.q.y))) continue;
          add(x);
        }
      }
      ts.sort((a, b) => a - b); cache.set(k, ts); return ts;
    };
    const nearest = (p) => { let bi = -1, bd = Infinity; for (let k = 0; k < n; k++) { const d = plSegDist(S[k], p); if (d < bd) { bd = d; bi = k; } } return bi; };
    /** đa tuyến từ vị trí A tới B (đi xuôi, quấn vòng nếu kín) */
    const sub = (A, B) => {
      const cnt = A.k === B.k ? (B.t > A.t ? 1 : n + 1) : ((B.k - A.k + n) % n) + 1;
      const p0 = plSegPt(S[A.k], A.t); const pts = [{ x: p0.x, y: p0.y, b: 0 }];
      for (let s = 0, k = A.k; s < cnt; s++, k = (k + 1) % n) {
        const t0 = s === 0 ? A.t : 0, t1 = s === cnt - 1 ? B.t : 1; if (t1 - t0 <= 1e-12) continue;
        const Sk = S[k]; pts[pts.length - 1].b = Sk.k === 'A' ? Math.tan(plSegSw(Sk) * (t1 - t0) / 4) : 0;
        { const [u, v] = E.PW.of(e.pts[Sk.i]); if (u || v) E.PW.set(pts[pts.length - 1], u + (v - u) * t0, u + (v - u) * t1); } // bề rộng thuôn: lấy đúng chỗ cắt
        const q = t1 === 1 ? Sk.q : plSegPt(Sk, t1); pts.push({ x: q.x, y: q.y, b: 0 });
      }
      return pts.length > 1 ? Object.assign(E.clone(e), { id: undefined, pts, closed: false }) : null;
    };
    return { S, n, closed, cuts, nearest, sub, pos: (k, p) => plSegT(S[k], p) };
  }
  /** TRIM đa tuyến như AutoCAD: bỏ phần giữa hai điểm cắt gần nhất hai bên điểm chọn (đi qua các đỉnh) */
  function trimPline(cad, e, pick, edges) { const c = all(plineTrimmer(cad, e, edges))(pick); return c && c.rest(); }
  /** Như trimmer, cho đa tuyến: điểm cắt của từng cạnh chỉ tính khi cần và được nhớ lại cho lần chọn sau */
  function* plineTrimmer(cad, e, edges, imp) { const C = yield* plineCutterG(cad, e, edges, imp); return (pick) => pickPline(C, e, pick); }
  function pickPline(C, e, pick) {
    const { n, closed } = C; if (!n) return null;
    const k0 = C.nearest(pick); const tp = Math.min(1, Math.max(0, C.pos(k0, pick)));
    let lo = null, hi = null;
    for (let s = 0; s <= n && !lo; s++) { // lùi
      if (!closed && k0 - s < 0) break; const k = ((k0 - s) % n + n) % n; const ts = C.cuts(k);
      for (let i = ts.length - 1; i >= 0; i--) { const t = ts[i]; if (s === 0 ? t < tp : s === n ? t > tp : true) { lo = { k, t }; break; } }
    }
    for (let s = 0; s <= n && !hi; s++) { // tiến
      if (!closed && k0 + s >= n) break; const k = (k0 + s) % n; const ts = C.cuts(k);
      for (const t of ts) if (s === 0 ? t > tp : s === n ? t < tp : true) { hi = { k, t }; break; }
    }
    if (closed) {
      if (!lo || !hi) return { key: 'all', rest: () => [], cut: () => piece(e) }; // không có điểm cắt: xoá cả đường
      if (lo.k === hi.k && Math.abs(lo.t - hi.t) < 1e-12) return null; // chỉ một điểm cắt
      return { key: [lo.k, lo.t, hi.k, hi.t].join('|'), rest: () => [C.sub(hi, lo)].filter(Boolean), cut: () => C.sub(lo, hi) };
    }
    const A = { k: 0, t: 0 }, B = { k: n - 1, t: 1 }, L = lo && !(lo.k === 0 && lo.t <= 1e-12), H = hi && !(hi.k === n - 1 && hi.t >= 1 - 1e-12);
    return { key: [L ? lo.k + ',' + lo.t : '', H ? hi.k + ',' + hi.t : ''].join('|'), rest: () => [L && C.sub(A, lo), H && C.sub(hi, B)].filter(Boolean), cut: () => C.sub(L ? lo : A, H ? hi : B) };
  }
  /** BREAK đa tuyến: hở → bỏ phần giữa hai điểm (cùng điểm: tách đôi); kín → bỏ phần từ điểm 1 tới điểm 2 theo chiều đa tuyến */
  function breakPline(cad, e, a, b) {
    const C = plineCutter(cad, e, []); const { n, closed } = C; if (!n) return null;
    const at = (p) => { const k = C.nearest(p); return { k, t: Math.min(1, Math.max(0, C.pos(k, p))) }; };
    let A = at(a), B = at(b); const same = A.k === B.k && Math.abs(A.t - B.t) < 1e-12;
    if (closed) { const r = C.sub(B, A); return r ? [r] : null; } // cùng điểm: mở vòng tại đó
    if (A.k > B.k || (A.k === B.k && A.t > B.t)) [A, B] = [B, A];
    const out = [];
    if (A.k > 0 || A.t > 1e-12) { const r = C.sub({ k: 0, t: 0 }, A); if (r) out.push(r); }
    if (B.k < n - 1 || B.t < 1 - 1e-12) { const r = C.sub(same ? A : B, { k: n - 1, t: 1 }); if (r) out.push(r); }
    return out;
  }
  const piece = (e, o) => Object.assign(E.clone(e), { id: undefined }, o);
  /** Tính giao điểm của e với các cạnh cắt một lần; hàm trả về nhận điểm chọn → { key: đoạn đang chỉ, rest(): các mảnh còn lại, cut(): phần bị bỏ } | null (không cắt được).
      Lệnh TRIM và hình xem trước khi rê chuột cùng dùng hàm này; không sửa bản vẽ */
  function* trimmer(cad, e, edges, imp) {
    if (e.type === 'pline') return yield* plineTrimmer(cad, e, edges, imp);
    const pts = yield* cutPoints(cad, e, edges, imp);
    if (CAD.Curves.isCurve(e)) return CV.trimmer(e, pts);
    if (e.type === 'line') {
      const d = G.sub(e.p2, e.p1), L2 = G.dot(d, d), at = (t) => G.lerp(e.p1, e.p2, t);
      const ts = pts.map((p) => G.dot(G.sub(p, e.p1), d) / L2).filter((t) => t > 1e-9 && t < 1 - 1e-9).sort((a, b) => a - b);
      return (pick) => {
        const tp = G.dot(G.sub(pick, e.p1), d) / L2; let lo = 0, hi = 1; for (const t of ts) { if (t < tp) lo = t; else { hi = t; break; } }
        return { key: lo + '|' + hi, rest: () => [...(lo > 0 ? [piece(e, { p2: at(lo) })] : []), ...(hi < 1 ? [piece(e, { p1: at(hi) })] : [])], cut: () => piece(e, { ...(lo > 0 ? { p1: at(lo) } : {}), ...(hi < 1 ? { p2: at(hi) } : {}) }) };
      };
    }
    if (e.type === 'circle') {
      const as = [...new Set(pts.map((p) => G.normAng(G.ang(e.c, p)).toFixed(10)))].map(Number).sort((a, b) => a - b);
      return (pick) => {
        if (as.length < 2) return as.length === 0 ? { key: 'all', rest: () => [], cut: () => piece(e) } : null;
        const ap = G.normAng(G.ang(e.c, pick)); let i = as.findIndex((a) => a > ap); if (i < 0) i = 0; const next = as[i], prev = as[(i - 1 + as.length) % as.length];
        return { key: 'c' + i, rest: () => [piece(e, { type: 'arc', a1: next, a2: prev })], cut: () => piece(e, { type: 'arc', a1: prev, a2: next }) };
      };
    }
    if (e.type === 'arc') {
      const sw = G.sweep(e.a1, e.a2), at = (t) => G.normAng(e.a1 + t);
      const ts = pts.map((p) => G.normAng(G.ang(e.c, p) - e.a1)).filter((t) => t > 1e-9 && t < sw - 1e-9).sort((a, b) => a - b);
      return (pick) => {
        const tp = G.normAng(G.ang(e.c, pick) - e.a1); let lo = 0, hi = sw; for (const t of ts) { if (t < tp) lo = t; else { hi = t; break; } }
        return { key: lo + '|' + hi, rest: () => [...(lo > 0 ? [piece(e, { a2: at(lo) })] : []), ...(hi < sw ? [piece(e, { a1: at(hi) })] : [])], cut: () => piece(e, { ...(lo > 0 ? { a1: at(lo) } : {}), ...(hi < sw ? { a2: at(hi) } : {}) }) };
      };
    }
    return () => null;
  }
  const CV = Object.create(CAD.Curves);
  /** TRIM: các mảnh còn lại sau khi bỏ đoạn chứa điểm chọn (null = không cắt được) */
  CV.trim = (e, cuts, pick) => { const f = CV.trimmer(e, cuts), c = f && f(pick); return c && c.rest(); };
  /** Chia đường cong tại các điểm cắt một lần; hàm trả về nhận điểm chọn → { key: đoạn đang chỉ, rest(): các mảnh còn lại, cut(): phần bị bỏ } | null */
  CV.trimmer = (e, cuts) => {
    const clean = (o) => { delete o.id; return o; }, whole = { key: 'all', rest: () => [], cut: () => clean(E.clone(e)) };
    if (e.type === 'ellipse') {
      const sw = eSweep(e); const full = eFull(e);
      const ts = [...new Set(cuts.map((p) => eRel(e, eParam(e, p))).filter((t) => full || (t > 1e-9 && t < sw - 1e-9)).map((t) => t.toFixed(12)))].map(Number).sort((a, b) => a - b);
      const part = (o) => clean(Object.assign(E.clone(e), o)), at = (t) => G.normAng(e.t1 + t);
      return (pick) => {
        const tp = eRel(e, eClosest(e, pick).t);
        if (full) {
          if (ts.length < 2) return ts.length === 0 ? whole : null;
          let i = ts.findIndex((t) => t > tp); if (i < 0) i = 0; const nx = ts[i], pv = ts[(i - 1 + ts.length) % ts.length];
          return { key: 'c' + i, rest: () => [part({ t1: at(nx), t2: at(pv) })], cut: () => part({ t1: at(pv), t2: at(nx) }) };
        }
        let lo = 0, hi = sw; for (const t of ts) { if (t < tp) lo = t; else { hi = t; break; } }
        return { key: lo + '|' + hi, rest: () => [...(lo > 0 ? [part({ t2: at(lo) })] : []), ...(hi < sw ? [part({ t1: at(hi) })] : [])], cut: () => part({ t1: lo > 0 ? at(lo) : e.t1, t2: hi < sw ? at(hi) : e.t2 }) };
      };
    }
    if (e.type === 'spline') {
      const [u0, u1] = sDom(e); const closed = sClosedGeom(e); const eps = (u1 - u0) * 1e-9;
      const us = [...new Set(cuts.map((p) => sParam(e, p)).filter((u) => closed || (u > u0 + eps && u < u1 - eps)).map((u) => u.toFixed(12)))].map(Number).sort((a, b) => a - b);
      const props = (o) => clean(Object.assign({ type: 'spline', layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...CAD.E.trp(e) }, e.lts ? { lts: e.lts } : {}, o));
      const from = (a, b) => { if (a < b) return props(subCurve(e, a, b)); const A = subCurve(e, a, u1), B = subCurve(e, u0, b); return props((A && B && joinSplines(A, B)) || A || B); }; // đường kín: từ a tới b, có thể đi qua chỗ nối
      return (pick) => {
        const up = sParam(e, pick);
        if (closed) {
          if (us.length < 2) return us.length === 0 ? whole : null;
          let i = us.findIndex((u) => u > up); if (i < 0) i = 0; const a = us[i], b = us[(i - 1 + us.length) % us.length];
          return { key: 'c' + i, rest: () => [from(a, b)], cut: () => from(b, a) };
        }
        let lo = u0, hi = u1; for (const u of us) { if (u < up) lo = u; else { hi = u; break; } }
        const L = lo > u0 + eps, H = hi < u1 - eps;
        return { key: lo + '|' + hi, rest: () => [...(L ? [props(subCurve(e, u0, lo))] : []), ...(H ? [props(subCurve(e, hi, u1))] : [])], cut: () => (L || H ? props(subCurve(e, lo, hi)) : whole.cut()) };
      };
    }
    return null;
  };

  /* Edge = Extend: phần kéo dài ngầm của mọi cạnh và giao điểm với chúng tính bằng Rust (rust/glkern/src/imp.rs). JS chỉ gửi hình của các cạnh */
  let impIn = null; // các cạnh Rust đang giữ
  const impRun = (n, set, fn) => { const X = CAD.GL && CAD.GL.GLK && CAD.GL.GLK.ex; if (!X || !X[fn]) throw new Error('WebAssembly: glkern'); const at = X.glk_inp(n); set(new Float64Array(X.memory.buffer, at, n)); return X[fn](); };
  /** Hình của mọi cạnh đang hiện (only: các cạnh đã chọn). mem: rê chuột thì chỉ gom một lần cho tới khi bản vẽ đổi */
  function* impPack(cad, only, mem) {
    if (mem && mem.imp) return mem.imp; const d = cad.doc, CV = CAD.Curves; let A = new Float64Array(1 << 14), n = 0, i = 0;
    const room = (k) => { if (n + k > A.length) { const B = new Float64Array(2 * A.length + k); B.set(A); A = B; } };
    const ray = (x, a, b) => { room(6); A[n] = 0; A[n + 1] = x.id; A[n + 2] = a.x; A[n + 3] = a.y; A[n + 4] = b.x; A[n + 5] = b.y; n += 6; }, arc = (x, a) => put([1, x.id, a.c.x, a.c.y, a.r, a.a1, a.a2]), put = (v) => { room(v.length); A.set(v, n); n += v.length; };
    for (const x of only ? [...only].map((id) => d.get(id)) : d.entities) {
      if (!(++i & 255)) yield; if (!x) continue; const t = x.type; if ((t !== 'line' && t !== 'arc' && t !== 'pline' && t !== 'ellipse' && t !== 'spline') || !d.isVisible(x)) continue;
      if (t === 'line') { ray(x, x.p1, x.p2); ray(x, x.p2, x.p1); } else if (t === 'arc') arc(x, x);
      else if (t === 'ellipse') { const M = CV.eAxes(x); put([2, x.id, x.c.x, x.c.y, M.u.x, M.u.y, M.a, M.b, x.t1 || 0, x.t2 == null ? G.TAU : x.t2]); } else if (t === 'spline') { const L = CV.packItem([], x); put([3, x.id]); put(L.slice(1)); }
      else if (!x.closed) { // cạnh đầu và cạnh cuối (bỏ cạnh dài 0)
        const P = x.pts, seg = (k) => { const a = P[k], b = P[k + 1]; return G.eq(a, b, 1e-12) ? null : a.b && Math.abs(a.b) > 1e-9 ? { k: 'A', ...G.bulgeArc(a, b, a.b) } : { k: 'L', a, b }; }; let u, v; for (let k = 0; k + 1 < P.length && !u; k++) u = seg(k); if (!u) continue; for (let k = P.length - 2; !v; k--) v = seg(k);
        if (u.k === 'L') ray(x, u.b, u.a); else arc(x, u); if (v.k === 'L') ray(x, v.a, v.b); else arc(x, v);
      }
    }
    const J = { A: A.subarray(0, n) }; if (mem) mem.imp = J; return J;
  }
  /** Hỏi Rust từng lát vài ms. L: [việc, chỗ bắt đầu, hạn mức, id bỏ qua, hộp…]; got nhận vùng xuất của từng lát */
  function* impAsk(J, L, got) {
    L[1] = 0; L[2] = 50000; do {
      if (impIn !== J) { impIn = null; if (!impRun(J.A.length, (V) => V.set(J.A), 'imp_load')) throw new Error('imp_load'); impIn = J; }
      const m = impRun(L.length, (V) => V.set(L), 'imp_ask'), X = CAD.GL.GLK.ex; if (!m) throw new Error('imp_ask'); const R = new Float64Array(X.memory.buffer, X.glk_out(), m).slice(); got(R, L); L[1] = R[0]; if (L[1] >= 0) yield;
    } while (L[1] >= 0);
  }
  const boxNums = (b) => [b.minx, b.miny, b.maxx, b.maxy];
  /** Giao điểm của phần kéo dài ngầm với các nét tp của target. imp: { J, id: đối tượng bỏ qua, box: tia dài đủ đi hết hộp này, hit: chỉ xét phần chạm hộp này }.
      seg: nét là cạnh đa tuyến, trả về [{ k: số thứ tự nét, x, y }]; tp rỗng: chỉ dựng sẵn các đường cong kéo dài cho lần hỏi sau */
  function* impCut(imp, target, tp, seg) {
    const CV = CAD.Curves, w = seg ? 3 : 2, L = [seg ? 4 : 3, 0, 0, imp.id == null ? NaN : imp.id, ...boxNums(imp.box), ...boxNums(imp.hit)], out = [];
    if (!seg && CV.isCurve(target)) { L.push(1, CV.sizeOf(target)); CV.packItem(L, target); } else L.push(0);
    L.push(tp.length); for (const Q of tp) if (Q.k === 'L') L.push(0, Q.a.x, Q.a.y, Q.b.x, Q.b.y, 0); else L.push(Q.k === 'C' ? 1 : 2, Q.c.x, Q.c.y, Q.r, Q.k === 'C' ? 0 : Q.a1, Q.k === 'C' ? 0 : Q.a2);
    yield* impAsk(imp.J, L, (R) => { for (let i = 1; i < R.length; i += w) out.push(seg ? { k: R[i], x: R[i + 1], y: R[i + 2] } : { x: R[i], y: R[i + 1] }); });
    return out;
  }
  /** Khung bao cả bản vẽ; mem: bộ nhớ của một lượt rê chuột (bản vẽ đổi thì thay bộ nhớ mới) */
  const extOf = (doc, mem) => (mem ? mem.ext || (mem.ext = doc.extents()) : doc.extents());
  /** Điểm/góc mới khi kéo dài nguyên thủy base (L: đoạn a→b; A: cung a1→a2 ngược kim) tới biên gần nhất.
      Tìm biên qua chỉ mục không gian: với đoạn thẳng xét hộp dọc tia, nới gấp đôi tới khi gặp biên (không quét cả bản vẽ). */
  function* extendTo(cad, base, atEnd2, skip, extra, only, mem, imp) {
    const doc = cad.doc; const cand = (box) => CAD.Spatial.query(doc, doc.entities, box, 1e-6).filter((x) => x !== skip && x.id !== skip.id && doc.isVisible(x) && (!only || only.has(x.id)));
    let near = null; const primsOf = (x) => primsNear(doc, x, near).map((Q) => ({ Q, cv: CAD.Curves.isCurve(x) ? x : null }));
    if (base.k === 'L') {
      const d = G.sub(base.b, base.a); const L2 = G.dot(d, d); const L = Math.sqrt(L2); if (L < 1e-12) return null;
      const end = atEnd2 ? base.b : base.a, u = G.mul(d, (atEnd2 ? 1 : -1) / L);
      const ext = extOf(doc, mem); const far = G.bboxValid(ext) ? Math.max(...[[ext.minx, ext.miny], [ext.maxx, ext.miny], [ext.minx, ext.maxy], [ext.maxx, ext.maxy]].map(([x, y]) => Math.hypot(x - end.x, y - end.y))) + 1 : 1e9;
      near = touching([{ k: 'L', a: end, b: G.add(end, G.mul(u, 4 * far)) }]);
      const seen = new Set(); let best = null; const ray = { k: 'L', a: base.a, b: base.b };
      const test = (Q, cv) => { for (const p0 of E.primIntExt(ray, Q)) { const p = cv ? CAD.Curves.exact(cv, ray, p0) : p0; const t = G.dot(G.sub(p, base.a), d) / L2; if (atEnd2 ? t > 1 + 1e-9 && (best == null || t < best) : t < -1e-9 && (best == null || t > best)) best = t; } };
      if (imp) yield* impAsk(imp.J, [1, 0, 0, imp.id, ...boxNums(imp.box), base.a.x, base.a.y, base.b.x, base.b.y, atEnd2 ? 1 : 0, NaN], (R, L) => { L[13] = R[1]; best = Number.isNaN(R[1]) ? null : R[1]; });
      for (const it of extra || []) test(it.Q, it.cv);
      for (let len = Math.max(L, far / 64); ; len *= 2) {
        const q = G.add(end, G.mul(u, len)); const box = { minx: Math.min(end.x, q.x), miny: Math.min(end.y, q.y), maxx: Math.max(end.x, q.x), maxy: Math.max(end.y, q.y) };
        for (const x of cand(box)) { if (seen.has(x)) continue; seen.add(x); yield; for (const it of primsOf(x)) test(it.Q, it.cv); }
        const reach = best == null ? Infinity : Math.abs(atEnd2 ? best - 1 : -best) * L;
        if (reach <= len || len > far) break;
      }
      return best == null ? null : { p: G.lerp(base.a, base.b, best) };
    }
    const sw = G.sweep(base.a1, base.a2); let best = null; const C = { k: 'C', c: base.c, r: base.r }; near = touching([C]);
    const test = (Q, cv) => { for (const p0 of E.primIntExt(C, Q)) {
      const p = cv ? CAD.Curves.exact(cv, C, p0) : p0; const a = G.ang(base.c, p);
      const t = atEnd2 ? G.normAng(a - base.a2) : G.normAng(base.a1 - a);
      if (t > 1e-9 && t < G.TAU - sw && (best == null || t < best.t)) best = { t, a };
    } };
    if (imp) yield* impAsk(imp.J, [2, 0, 0, imp.id, ...boxNums(imp.box), base.c.x, base.c.y, base.r, base.a1, base.a2, atEnd2 ? 1 : 0, NaN, NaN], (R, L) => { L[14] = R[1]; L[15] = R[2]; best = Number.isNaN(R[1]) ? null : { t: R[1], a: R[2] }; });
    for (const it of extra || []) test(it.Q, it.cv);
    for (const x of cand({ minx: base.c.x - base.r, miny: base.c.y - base.r, maxx: base.c.x + base.r, maxy: base.c.y + base.r })) { yield; for (const it of primsOf(x)) test(it.Q, it.cv); }
    return best ? { a: G.normAng(best.a) } : null;
  }
  /** Cung elip, spline hở kéo dài tới biên gần nhất. Trả về đối tượng mới hoặc null */
  function* extendCurve(cad, e, atEnd, only, imp, mem) {
    const doc = cad.doc, CV = CAD.Curves, cand = (b) => CAD.Spatial.query(doc, doc.entities, b, 1e-6).filter((x) => x.id !== e.id && doc.isVisible(x) && (!only || only.has(x.id))), bb = E.bbox(e, doc), eps = 1e-8 * Math.max(bb.maxx - bb.minx, bb.maxy - bb.miny), more = (b) => imp && Object.assign({}, imp, { hit: b });
    if (e.type === 'ellipse') {
      const g = Object.assign(E.clone(e), { id: undefined, t1: e.t2, t2: e.t1 }), sw = CV.eSweep(g), P = CV.ePt(e, atEnd ? e.t2 : e.t1); let best = null;
      for (const p of yield* cutPoints(cad, g, cand(E.bbox(g)), more(E.bbox(g)))) { const t = G.normAng(CV.eClosest(g, p).t - g.t1), s = atEnd ? t : sw - t; if (G.dist(p, P) > eps && s > 0 && s < sw - 1e-9 && (best == null || s < best)) best = s; }
      if (best == null) return null; const o = E.clone(e); if (atEnd) o.t2 = G.normAng(e.t2 + best); else o.t1 = G.normAng(e.t1 - best); return o;
    }
    const P = CV.sPt(e, CV.sDom(e)[atEnd ? 1 : 0]), X = extOf(doc, mem); let all = G.bboxValid(X) ? X : bb; if (imp) yield* impAsk(imp.J, [5, 0, 0, imp.id, ...boxNums(imp.box), ...boxNums(all)], (R, L) => { for (let i = 0; i < 4; i++) L[8 + i] = R[1 + i]; all = { minx: R[1], miny: R[2], maxx: R[3], maxy: R[4] }; });
    const far = Math.hypot(Math.max(Math.abs(all.minx - P.x), Math.abs(all.maxx - P.x)), Math.max(Math.abs(all.miny - P.y), Math.abs(all.maxy - P.y))) * 1.01 + 1e-9;
    for (let R = Math.min(far, Math.max(G.dist({ x: bb.minx, y: bb.miny }, { x: bb.maxx, y: bb.maxy }) / 4, far / 1e4)); ; R *= 2) {
      const T = CV.tailSpline(e, atEnd, Math.min(R, far)); if (!T) return null; let best = null;
      for (const p of yield* cutPoints(cad, T, cand(E.bbox(T)), more(E.bbox(T)))) if (G.dist(p, P) > eps) { const h = CV.sParam(T, p); if (h > 0 && (best == null || h < best)) best = h; }
      if (best != null) return CV.growSpline(e, atEnd, best); if (R >= far) return null;
    }
  }

  /** Phép cắt của e với mọi cạnh đang có (only: các cạnh cắt đã chọn, null: mọi đối tượng) → hàm nhận điểm chọn, xem trimmer */
  function* trimJob(cad, e, only, mem) {
    const box = E.bbox(e, cad.doc), edges = CAD.Spatial.query(cad.doc, cad.doc.entities, box, 1e-6).filter((x) => cad.doc.isVisible(x) && (!only || only.has(x.id))); // cạnh cắt phải giao với đối tượng cần cắt
    return yield* trimmer(cad, e, edges, edgeMode() ? { J: yield* impPack(cad, only, mem), id: e.id, box, hit: box } : null);
  }
  /** Các mảnh còn lại, hoặc null khi lệnh không cắt. Chế độ nhanh: không giao cạnh nào thì xoá cả đối tượng; đã chọn riêng cạnh cắt thì giữ nguyên, như AutoCAD */
  const trimRest = (c, only) => { const L = c && c.rest(); return !L || (only && !L.length) ? null : L; };
  /** Cắt phần được chọn của r.e; only: các cạnh cắt đã chọn (null: mọi đối tượng) */
  function trimPick(cad, r, only) {
    const res = trimRest(all(trimJob(cad, r.e, only))(r.pt), only);
    if (!res) { cad.print('Không có giao điểm để cắt.'); return false; }
    cad.commit('TRIM', () => { // phần còn lại đầu tiên cùng loại giữ nguyên đối tượng (id, nhóm, ràng buộc), như AutoCAD
      const e = r.e, keep = res.length && res[0].type === e.type ? res.shift() : null;
      if (keep) { cad.doc.touch(e); const id = e.id; for (const k of Object.keys(e)) delete e[k]; Object.assign(e, keep, { id }); } else cad.doc.remove([e.id]);
      for (const x of res) { delete x.id; cad.doc.add(x, true); } cad.doc.dirty = true; cad.doc.emit('change');
    }); return true;
  }
  /** Đầu của e gần điểm chọn: true = đầu cuối */
  const nearEnd = (e, pt) => {
    const CV = CAD.Curves, D = e.type === 'spline' ? CV.sDom(e) : null;
    const [a, b] = e.type === 'line' ? [e.p1, e.p2] : e.type === 'arc' ? [G.polar(e.c, e.a1, e.r), G.polar(e.c, e.a2, e.r)] : e.type === 'pline' ? [e.pts[0], e.pts[e.pts.length - 1]] : D ? [CV.sPt(e, D[0]), CV.sPt(e, D[1])] : [CV.ePt(e, e.t1), CV.ePt(e, e.t2)];
    return G.dist(pt, b) < G.dist(pt, a);
  };
  /** Tính việc kéo dài một đầu của e tới biên gần nhất, chưa sửa gì → { apply(): sửa e, add(): phần nối thêm } | null (không gặp biên). Lệnh EXTEND và hình xem trước cùng dùng */
  function* extendPlan(cad, e, atEnd, only, mem) {
    let imp = null; const CV = CAD.Curves, line = (p, q) => piece(e, { p1: G.copy(p), p2: G.copy(q) });
    if (edgeMode()) { const b = extOf(cad.doc, mem), w = Math.max(b.maxx - b.minx, b.maxy - b.miny); imp = { J: yield* impPack(cad, only, mem), id: e.id, box: { minx: b.minx - w, miny: b.miny - w, maxx: b.maxx + w, maxy: b.maxy + w } }; }
    if (CV.isCurve(e)) {
      const n = yield* extendCurve(cad, e, atEnd, only, imp, mem); if (!n) return null;
      return {
        apply: () => { cad.doc.touch(e); const id = e.id; for (const k of Object.keys(e)) delete e[k]; Object.assign(e, n, { id }); cad.doc.dirty = true; },
        add: () => {
          if (e.type === 'ellipse') return piece(e, atEnd ? { t1: e.t2, t2: n.t2 } : { t1: n.t1, t2: e.t1 });
          const [u, v] = CV.sDom(e), [a, b] = CV.sDom(n), w = v - u; return Object.assign({ type: 'spline', layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...E.trp(e) }, atEnd ? CV.subSpline(n, a + w, b) : CV.subSpline(n, a, b - w)); // phần mới nằm ngoài miền tham số cũ
        },
      };
    }
    if (e.type === 'line') {
      const res = yield* extendTo(cad, { k: 'L', a: e.p1, b: e.p2 }, atEnd, e, null, only, mem, imp);
      return res && { apply: () => { if (atEnd) e.p2 = res.p; else e.p1 = res.p; }, add: () => (atEnd ? line(e.p2, res.p) : line(res.p, e.p1)) };
    }
    if (e.type === 'arc') {
      const res = yield* extendTo(cad, { k: 'A', c: e.c, r: e.r, a1: e.a1, a2: e.a2 }, atEnd, e, null, only, mem, imp);
      return res && { apply: () => { if (atEnd) e.a2 = res.a; else e.a1 = res.a; }, add: () => piece(e, atEnd ? { a1: e.a2, a2: res.a } : { a1: res.a, a2: e.a1 }) };
    }
    // đa tuyến hở: kéo dài cạnh đầu hoặc cạnh cuối (thẳng hoặc cung)
    const S = E.plineSegs(e); if (!S.length) return null;
    const seg = atEnd ? S[S.length - 1] : S[0], n = e.pts.length;
    const extra = S.filter((x) => x !== seg).map((Q) => ({ Q, cv: null })); // biên gồm cả các cạnh khác của chính nó
    let np, nb = 0, iv;
    if (seg.k === 'L') { const res = yield* extendTo(cad, { k: 'L', a: seg.a, b: seg.b }, atEnd, e, extra, only, mem, imp); if (!res) return null; np = res.p; iv = atEnd ? n - 1 : 0; } else {
      const ccw = seg.b > 0, atEnd2 = atEnd === ccw; // đầu ngược kim (a2) của cung
      const res = yield* extendTo(cad, { k: 'A', c: seg.c, r: seg.r, a1: seg.a1, a2: seg.a2 }, atEnd2, e, extra, only, mem, imp); if (!res) return null;
      nb = Math.tan(G.sweep(atEnd2 ? seg.a1 : res.a, atEnd2 ? res.a : seg.a2) / 4) * (ccw ? 1 : -1); np = G.polar(seg.c, res.a, seg.r); iv = atEnd ? seg.i + 1 : seg.i;
      if (G.dist(np, atEnd ? seg.p : seg.q) <= 1e-9 * (seg.r + G.len(np))) return null; // đi trọn vòng về đỉnh bên kia: cạnh cung hai đầu trùng nhau không biểu diễn được (trước 1.6.102 cung biến mất)
    }
    const put = (P, v) => { P[v].x = np.x; P[v].y = np.y; if (seg.k !== 'L') P[atEnd ? v - 1 : v].b = nb; };
    return {
      apply: () => put(e.pts, iv),
      add: () => { // cạnh đã kéo dài, trừ phần cũ (bề rộng thuôn trải lại trên cả cạnh mới)
        const old = seg.k === 'L' ? (atEnd ? seg.b : seg.a) : atEnd ? seg.q : seg.p, P = [e.pts[seg.i], e.pts[seg.i + 1]].map((p) => ({ ...p })); put(P, atEnd ? 1 : 0);
        const T = { type: 'pline', closed: false, layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...E.trp(e), pts: P }, C = plineCutter(cad, T, []), t = Math.min(1, Math.max(0, C.pos(0, old)));
        return atEnd ? C.sub({ k: 0, t }, { k: 0, t: 1 }) : C.sub({ k: 0, t: 0 }, { k: 0, t });
      },
    };
  }
  const trimRest0 = (c, only) => { const L = c && c.rest(); return !L || (only && !L.length) ? null : L; };
  CAD.TrimJS = { opt: O, trimPline, breakPline, trim: (cad, e, only) => all(trimJob(cad, e, only)), extend: (cad, e, atEnd, only) => all(extendPlan(cad, e, atEnd, only)), trimRest: trimRest0 };
})(globalThis.CAD);
