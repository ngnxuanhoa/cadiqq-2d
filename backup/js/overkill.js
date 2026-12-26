/* CADIQQ 2D - OVERKILL: xoá đối tượng trùng, gộp các đoạn thẳng, cung chồng nhau hoặc nối tiếp nhau, dọn đa tuyến.
   Quy tắc đo từ AutoCAD 2027: đoạn nằm trọn trong đoạn khác thì bỏ; chồng một phần thì kéo dài đoạn bắt đầu trước (cạnh giữa của đa tuyến:
   tách đa tuyến, thêm đoạn mới); các cung phủ kín vòng thành đường tròn. Cung elip cùng elip cũng gộp theo quy tắc của cung (AutoCAD chỉ xoá cung elip trùng hẳn); spline cùng một đường ghép lại thành một. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, TAU = G.TAU;
  const DEF = { tol: 1e-6, ignore: [], pl: true, part: true, end: true, keep: false, assoc: true };
  const PROPS = { Color: ['color'], LAyer: ['layer'], Ltype: ['lt'], ltScale: ['lts'], LWeight: ['lw'], TRansparency: ['tr'] };
  const GEO = { line: ['p1', 'p2'], arc: ['c', 'r', 'a1', 'a2'], circle: ['c', 'r'], ellipse: ['c', 'maj', 'ratio', 't1', 't2'], pline: ['pts', 'closed'] }, SKIP = new Set(['id', 'bg', 'bsig', 'type']), SPG = ['deg', 'knots', 'ctrl', 'w', 'fit', 'kp', 't0', 't1', 'closed', 'periodic'];
  const flat = (v) => v == null || /^bylayer$/i.test(v) ? '' : v;
  /** Khoá thuộc tính (không gồm hình): chỉ đối tượng cùng khoá mới được so */
  function propKey(e, ign, geo) { const o = []; for (const k of Object.keys(e).sort()) { if (SKIP.has(k) || ign.has(k) || (geo && geo.includes(k))) continue; const v = flat(e[k]); if (v !== '' && v !== false) o.push(k, v); } return JSON.stringify(o); }
  /** So hai giá trị: số lệch không quá tol */
  function same(a, b, tol) {
    if (a === b) return true; if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tol; if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return (a == null || a === false || a === 0) && (b == null || b === false || b === 0);
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i], tol)); for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k], tol)) return false; return true;
  }
  const near = (a, b, t) => Math.abs(a.x - b.x) <= t && Math.abs(a.y - b.y) <= t && Math.hypot(a.x - b.x, a.y - b.y) <= t;
  const angNear = (a, b, t) => { const d = G.normAng(a - b); return d <= t || d >= TAU - t; };
  /** Elip → { maj, b, s, w, mf }: trục lớn quay về một phía của một hướng lệch hẳn khỏi các góc hay gặp (mf: đã đổi chiều, tham số dời nửa vòng) để so hai elip vẽ ngược trục */
  function ellOf(e) {
    const a = G.len(e.maj), mf = e.maj.x * 0.7955 + e.maj.y * 0.606 < 0, full = CAD.Curves.eFull(e);
    return { maj: mf ? { x: -e.maj.x, y: -e.maj.y } : { x: e.maj.x, y: e.maj.y }, q: a * e.ratio, r: a, c: e.c, mf, s: full ? 0 : G.normAng(e.t1 + (mf ? Math.PI : 0)), w: full ? TAU : CAD.Curves.eSweep(e) };
  }
  const ellSame = (a, b, t) => near(a.c, b.c, t) && near(a.maj, b.maj, t) && Math.abs(a.q - b.q) <= t;
  const revPl = (e) => { const o = E.clone(e); CAD.reversePline(o); return o; };
  const revSp = (e) => { const o = E.clone(e), k = o.knots, s = k[0] + k[k.length - 1]; o.knots = k.map((x) => s - x).reverse(); o.ctrl.reverse(); if (o.w) o.w.reverse(); return o; };
  /** Hai đối tượng cùng loại, cùng thuộc tính có trùng hình không (không kể chiều vẽ) */
  function twin(a, b, tol) {
    const t = a.type; if (t === 'line') return (near(a.p1, b.p1, tol) && near(a.p2, b.p2, tol)) || (near(a.p1, b.p2, tol) && near(a.p2, b.p1, tol));
    if (t === 'circle') return near(a.c, b.c, tol) && Math.abs(a.r - b.r) <= tol; if (t === 'arc') return near(a.c, b.c, tol) && Math.abs(a.r - b.r) <= tol && angNear(a.a1, b.a1, tol / a.r) && angNear(a.a2, b.a2, tol / a.r);
    if (t === 'ellipse') { const p = ellOf(a), q = ellOf(b), f = tol / p.r; return ellSame(p, q, tol) && Math.abs(p.w - q.w) <= 2 * f && (p.w >= TAU - f || (angNear(p.s, q.s, f) && angNear(p.s + p.w, q.s + q.w, f))); }
    if (t === 'pline') {
      if (!a.closed !== !b.closed || a.pts.length !== b.pts.length) return false; const n = a.pts.length, eq = (p, q, last) => near(p, q, tol) && (last || (Math.abs((p.b || 0) - (q.b || 0)) <= 1e-6 && same(p.sw, q.sw, tol) && same(p.ew, q.ew, tol)));
      for (const B of [b.pts, revPl(b).pts]) for (let s = 0; s < (a.closed ? n : 1); s++) { let i = 0; while (i < n && eq(a.pts[i], B[(i + s) % n], !a.closed && i === n - 1)) i++; if (i === n) return true; } return false;
    }
    const g = (e) => { const o = {}; for (const k in e) if (!SKIP.has(k) && !Object.values(PROPS).some((p) => p[0] === k)) o[k] = e[k]; return o; };
    if (t === 'spline') { const k = (e) => ({ deg: e.deg, knots: e.knots, ctrl: e.ctrl, w: e.w }), f = Math.min(tol, 1e-3); return a.ctrl.length === b.ctrl.length && (same(k(a), k(b), f) || same(k(a), k(revSp(b)), f)); }
    return same(g(a), g(b), tol);
  }
  const boxOf = (e, doc) => { const b = E.bbox(e, doc); return b && isFinite(b.minx) ? b : null; };

  /** Dọn một đa tuyến: bỏ đỉnh trùng, đỉnh thẳng hàng, cung liền trên cùng đường tròn. Bề rộng thuôn chỉ gộp khi nét thuôn liền mạch */
  function cleanPline(e, tol) {
    if (e.crv || e.ldr) return e; let P = e.pts.map((p) => ({ ...p })), cut = false; const W = (p) => E.PW.of(p);
    for (let i = 0; i < P.length && P.length > 2; i++) { const j = (i + 1) % P.length; if (!j && !e.closed) break; if (near(P[i], P[j], tol)) { if (!j) P.pop(); else { if (j === P.length - 1 && !e.closed) P[i] = { x: P[j].x, y: P[j].y, b: 0 }; else P[j] = { ...P[j], x: P[i].x, y: P[i].y }; P.splice(j === P.length - 1 && !e.closed ? j : i, 1); } cut = true; i--; } }
    const n0 = () => P.length, last = () => (e.closed ? n0() : n0() - 1);
    for (let i = e.closed ? 0 : 1; i < last() && P.length > 2; i++) {
      const n = P.length, h = (i - 1 + n) % n, a = P[h], m = P[i], c = P[(i + 1) % n], [a0, a1] = W(a), [m0, m1] = W(m), la = G.dist(a, m), lm = G.dist(m, c); if (!(la > 0) || !(lm > 0)) continue; let b = 0, ka = la, km = lm;
      if (!a.b && !m.b) { const L = G.dist(a, c); if (!(L > 0) || G.dot(G.sub(m, a), G.sub(c, m)) <= 0 || ![...(a.via || []), m, ...(m.via || [])].every((v) => Math.abs(G.cross(G.sub(v, a), G.sub(c, a))) / L <= Math.min(tol, 1e-6 + L * 1e-9))) continue; } // duỗi thẳng rất chặt, tính cả các đỉnh đã bỏ: không làm mòn đường cong nhiều cạnh nhỏ
      else { if (!(a.b * m.b > 0)) continue; const A = G.bulgeArc(a, m, a.b), B = G.bulgeArc(m, c, m.b), s = 4 * (Math.atan(a.b) + Math.atan(m.b)); if (!near(A.c, B.c, tol) || Math.abs(A.r - B.r) > tol || Math.abs(s) >= TAU - 1e-6 || (e.closed && n < 3)) continue; b = Math.tan(s / 4); ka = Math.abs(Math.atan(a.b)); km = Math.abs(Math.atan(m.b)); }
      if (Math.abs(a1 - m0) > tol || Math.abs(a0 + (m1 - a0) * ka / (ka + km) - a1) > tol) continue; const q = { ...a, b, via: [...(a.via || []), m, ...(m.via || [])] }; E.PW.set(q, a0, m1); P[h] = q; P.splice(i, 1); cut = true; i--;
    }
    for (const p of P) delete p.via; return cut ? Object.assign(E.clone(e), { pts: P }) : e;
  }

  /** Chạy trên các đối tượng ents. Trả về { del: [id], set: [[id, đối tượng mới]], add: [đối tượng], dup, over } */
  function run(ents, opt, doc) {
    const o = Object.assign({}, DEF, opt), tol = Math.max(0, o.tol) + 1e-9, ign = new Set((o.ignore || []).flatMap((k) => PROPS[k] || [])), res = { del: [], set: [], add: [], dup: 0, over: 0 }, pin = new Set();
    if (o.assoc && doc) { for (const e of doc.entities || doc.model || []) if (e.type === 'hatch' && e.assoc) for (const k of ['src', 'sel', 'opt']) (e.assoc[k] || []).forEach((id) => pin.add(id)); for (const c of CAD.Cons ? CAD.Cons.worldCons(doc).concat((CAD.Cons.offCons(doc) || {}).cons || []) : doc.cons || []) (c.r || []).forEach((r) => pin.add(r[0])); }
    /* 1. Đối tượng trùng hẳn */
    const gone = new Set(), seen = new Map(), info = ents.map((e, i) => ({ e, i }));
    const cell = Math.max(tol * 8, 1e-3), grid = (x) => Math.floor(x / cell);
    for (const x of [...info].sort((a, b) => pin.has(b.e.id) - pin.has(a.e.id) || a.i - b.i)) { // đối tượng đang được liên kết được giữ trước
      const e = x.e, b = boxOf(e, doc); if (!b) continue; const cx = (b.minx + b.maxx) / 2, cy = (b.miny + b.maxy) / 2, k = e.type + '|' + (GEO[e.type] ? propKey(e, ign, GEO[e.type]) : JSON.stringify(Object.values(PROPS).map(([p]) => (ign.has(p) ? '' : flat(e[p]))))); let M = seen.get(k); if (!M) seen.set(k, (M = new Map()));
      let hit = false; const X = new Set([grid(cx - tol), grid(cx + tol)]), Y = new Set([grid(cy - tol), grid(cy + tol)]); for (const u of X) for (const v of Y) for (const f of M.get(u + ',' + v) || []) if (!hit && twin(f, e, tol)) hit = true;
      if (hit && !pin.has(e.id)) { gone.add(e.id); res.dup++; continue; } const q = grid(cx) + ',' + grid(cy); if (!M.has(q)) M.set(q, []); M.get(q).push(e);
    }
    /* 2. Dọn từng đa tuyến, tách mọi thứ thành đoạn, cung */
    const S = [], PL = new Map();
    const flatZ = (e) => !e.tz && !e.ldr && (!e.zr || (Array.isArray(e.zr) && Math.abs(e.zr[0] - e.zr[1]) < 1e-9));
    for (const { e, i } of info) {
      if (gone.has(e.id) || !GEO[e.type] || !flatZ(e)) continue; const key = propKey(e, new Set([...ign, 'ltgen']), GEO[e.type]), fix = pin.has(e.id), add = (s) => S.push(Object.assign(s, { e, i, fix }));
      if (e.type === 'line') add({ k: 'L', a: e.p1, b: e.p2, fa: true, fb: true, key }); else if (e.type === 'arc') add({ k: 'A', c: e.c, r: e.r, s: e.a1, w: G.sweep(e.a1, e.a2), fa: true, fb: true, key }); else if (e.type === 'circle') add({ k: 'A', c: e.c, r: e.r, s: 0, w: TAU, fa: false, fb: false, key }); else if (e.type === 'ellipse') { const q = ellOf(e), f = q.w < TAU - 1e-9; if (q.r > 0 && q.q > 0) add({ k: 'E', ...q, fa: f, fb: f, key }); }
      else if (o.pl && !e.crv && e.pts.length > 1) {
        const q = fix ? e : cleanPline(e, tol), T = E.plineSegs(q), rec = { e, q, segs: [], cut: false }; if (!T.length) continue; PL.set(e.id, rec); if (q !== e) res.over += e.pts.length - q.pts.length; const m = T.length;
        T.forEach((t, j) => { const [w0, w1] = E.PW.of(q.pts[t.i]), par = { fa: !q.closed && !j, fb: !q.closed && j === m - 1, rec, j, w0, w1, off: Math.abs(w0 - w1) > 1e-9, key: key + (w0 || w1 ? '|w' + (w0 === w1 ? w0 : S.length + 'x') : '') }, s = t.k === 'L' ? { k: 'L', a: t.a, b: t.b, ...par } : { k: 'A', c: t.c, r: t.r, s: t.a1, w: G.sweep(t.a1, t.a2), rv: t.b < 0, ...par }; if (s.rv) [s.fa, s.fb] = [s.fb, s.fa]; add(s); rec.segs.push(s); });
      }
    }
    const lock = (s) => s.fix || (o.keep && s.rec), len = (s) => (s.k === 'L' ? G.dist(s.a, s.b) : s.r * s.w), drop = (s, cnt = true) => { s.dead = true; if (s.rec) s.rec.cut = true; if (cnt) res.over++; };
    const make = (s, g) => { const n = { ...g, ...(s.k === 'E' ? { maj: s.maj, q: s.q, mf: s.mf } : {}), k: s.k, e: s.e, i: s.i, key: s.key, w0: s.w0, w1: s.w1, fa: true, fb: true, made: true }; S.push(n); return n; }, touch = (s) => { s.mod = true; if (s.rec) s.rec.cut = true; };
    /* 3. Nhóm các đoạn cùng đường thẳng, cung cùng đường tròn, chồng lên nhau */
    const solve = (kind) => { // kind: 0 chồng nhau, 1 nối tiếp
      const L = S.filter((s) => !s.dead && !s.off && len(s) > 4 * tol), up = L.map((_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, join = (a, b) => { a = find(a); b = find(b); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); };
      const byKey = new Map(); L.forEach((s, i) => { const k = s.k + s.key; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(i); });
      for (const I of byKey.values()) {
        if (I.length < 2) continue;
        if (L[I[0]].k !== 'L') { // cùng tâm, bán kính: lưới băm
          const M = new Map(); for (const i of I) { const s = L[i], c = Math.max(tol * 8, 1e-3), g = (x) => Math.floor(x / c), seen = new Set(); for (const u of new Set([g(s.c.x - tol), g(s.c.x + tol)])) for (const v of new Set([g(s.c.y - tol), g(s.c.y + tol)])) for (const w of new Set([g(s.r - tol), g(s.r + tol)])) for (const j of M.get(u + ',' + v + ',' + w) || []) if (!seen.has(j) && near(s.c, L[j].c, tol) && Math.abs(s.r - L[j].r) <= tol && (s.k === 'A' || ellSame(s, L[j], tol)) && link(s, L[j], kind, arcPair)) { seen.add(j); join(i, j); }
            const q = g(s.c.x) + ',' + g(s.c.y) + ',' + g(s.r); if (!M.has(q)) M.set(q, []); M.get(q).push(i); }
          continue;
        }
        const T = new CAD.RTree(); T.load(I.map((i) => { const { a, b } = L[i]; return { minx: Math.min(a.x, b.x), miny: Math.min(a.y, b.y), maxx: Math.max(a.x, b.x), maxy: Math.max(a.y, b.y), i }; }));
        for (const i of I) { const { a, b } = L[i], q = { minx: Math.min(a.x, b.x) - tol, miny: Math.min(a.y, b.y) - tol, maxx: Math.max(a.x, b.x) + tol, maxy: Math.max(a.y, b.y) + tol }; for (const x of T.search(q)) if (x.i > i && link(L[i], L[x.i], kind, linePair)) join(i, x.i); }
      }
      const C = new Map(); L.forEach((s, i) => { const r = find(i); if (!C.has(r)) C.set(r, []); if (!s.dead) C.get(r).push(s); });
      for (const M of C.values()) if (M.length > 1) (kind ? chain : M[0].k === 'L' ? lineSet : arcSet)(M);
    };
    /** s, t cùng nằm trên một nét: gộp được thì trả true. Đoạn phải giữ nguyên (đang liên kết, đa tuyến được giữ) chỉ làm mất đoạn nằm trọn trong nó */
    const link = (s, t, kind, pair) => { if (s.dead || t.dead || !pair(s, t, kind)) return false; const a = lock(s), b = lock(t); if (!a && !b) return true; if (a && b) return false; if (!kind && inside(a ? t : s, a ? s : t)) drop(a ? t : s); return false; };
    const inside = (s, t) => { if (len(s) > len(t) + 2 * tol) return false; if (s.k === 'L') { const l = len(t), f = (p) => ((p.x - t.a.x) * (t.b.x - t.a.x) + (p.y - t.a.y) * (t.b.y - t.a.y)) / l; return [s.a, s.b].every((p) => f(p) >= -tol && f(p) <= l + tol); } const e = tol / t.r, d = G.normAng(s.s - t.s); return t.w >= TAU - e || (d >= TAU - e ? 0 : d) + s.w <= t.w + 2 * e; };
    function linePair(s, t, kind) { // cùng đường thẳng và (chồng nhau | chạm đầu)
      if (len(t) > len(s)) [s, t] = [t, s]; const u = G.sub(s.b, s.a), l = Math.hypot(u.x, u.y), ox = u.x / l, oy = u.y / l, f = (p) => [(p.x - s.a.x) * ox + (p.y - s.a.y) * oy, Math.abs((p.y - s.a.y) * ox - (p.x - s.a.x) * oy)], A = f(t.a); if (A[1] > tol) return false; const B = f(t.b); if (B[1] > tol) return false;
      const lo = Math.max(0, Math.min(A[0], B[0])), hi = Math.min(l, Math.max(A[0], B[0])); if (kind) return Math.abs(hi - lo) <= tol; if (!o.part) return Math.abs(Math.min(A[0], B[0])) <= tol && Math.abs(Math.max(A[0], B[0]) - l) <= tol; return hi - lo > tol;
    }
    function arcPair(s, t, kind) {
      const e = tol / s.r, d = G.normAng(t.s - s.s), g = G.normAng(s.s - t.s), eqS = d <= e || d >= TAU - e; if (kind) return angNear(s.s + s.w, t.s, e) || angNear(t.s + t.w, s.s, e); if (!o.part) return Math.abs(s.w - t.w) <= e && (eqS || s.w > TAU - e); return eqS || d < s.w - e || g < t.w - e;
    }
    /** Người giữ trong nhóm M phủ [lo, hi]: đoạn phủ trọn; không có thì đoạn kéo dài được, bắt đầu trước; không có nữa thì tạo mới */
    const keeper = (M, cover, first) => { const C = M.filter(cover); if (C.length) return C.sort((a, b) => !!b.rec - !!a.rec || a.i - b.i)[0]; return M.filter((s) => s.fits).sort((a, b) => first(a) - first(b) || a.i - b.i)[0] || null; };
    function lineSet(M) {
      const ref = [...M].sort((a, b) => len(b) - len(a))[0], sg = Math.abs(ref.b.x - ref.a.x) > tol ? Math.sign(ref.b.x - ref.a.x) : Math.sign(ref.b.y - ref.a.y), l = len(ref), ux = (ref.b.x - ref.a.x) / l * sg, uy = (ref.b.y - ref.a.y) / l * sg, O = ref.a, T = (p) => (p.x - O.x) * ux + (p.y - O.y) * uy;
      M = M.filter((s) => [s.a, s.b].every((p) => Math.abs((p.y - O.y) * ux - (p.x - O.x) * uy) <= tol * 1.5)); if (M.length < 2) return;
      for (const s of M) { const p = T(s.a), q = T(s.b); s.t0 = Math.min(p, q); s.t1 = Math.max(p, q); s.fl = p > q; } const lo = Math.min(...M.map((s) => s.t0)), hi = Math.max(...M.map((s) => s.t1));
      for (const s of M) s.fits = ((s.fl ? s.fb : s.fa) || s.t0 <= lo + tol) && ((s.fl ? s.fa : s.fb) || s.t1 >= hi - tol);
      const cover = (s) => s.t0 <= lo + tol && s.t1 >= hi - tol, k0 = keeper(M, cover, (s) => s.t0);
      const P = (t, end) => { const s = M.find((x) => Math.abs((end ? x.t1 : x.t0) - t) <= 1e-12) || ref; return s.fl === !!end ? s.a : s.b; }, A = P(lo, 0), B = P(hi, 1), k = k0 || make(M.sort((a, b) => a.t0 - b.t0)[0], { a: { x: A.x, y: A.y }, b: { x: B.x, y: B.y } });
      if (k0 && !cover(k)) { if (k.fl) { k.a = B; k.b = A; } else { k.a = A; k.b = B; } touch(k); } for (const s of M) if (s !== k) drop(s);
    }
    function arcSet(M) {
      const e = tol / M[0].r, full = M.filter((s) => s.w >= TAU - e); let t0 = null;
      if (!full.length) for (const s of M) if (!M.some((x) => { const d = G.normAng(s.s - x.s); return x !== s && d > e && d < x.w - e; }) && !(M.some((x) => x !== s && angNear(x.s + x.w, s.s, e)) && M.length > 1 && spanAll(M, s.s) >= TAU - e)) { t0 = s.s; break; }
      if (t0 == null) { // phủ kín vòng
        const c = full.sort((a, b) => a.i - b.i)[0]; const k = c || make(M.sort((a, b) => a.i - b.i)[0], { c: M[0].c, r: M[0].r, s: 0, w: TAU, circle: true }); if (!c) k.fa = k.fb = false; for (const s of M) if (s !== k) drop(s); return;
      }
      for (const s of M) { let d = G.normAng(s.s - t0); if (d > TAU - e) d = 0; s.t0 = d; s.t1 = d + s.w; } const hi = Math.max(...M.map((s) => s.t1)); for (const s of M) s.fits = (s.fa || s.t0 <= e) && (s.fb || s.t1 >= hi - e);
      const cover = (s) => s.t0 <= e && s.t1 >= hi - e, k0 = keeper(M, cover, (s) => s.t0);
      const k = k0 || make(M.sort((a, b) => a.t0 - b.t0)[0], { c: M[0].c, r: M[0].r, s: t0, w: hi }); if (k0 && !cover(k)) { k.s = t0; k.w = hi; touch(k); } for (const s of M) if (s !== k) drop(s);
    }
    const spanAll = (M, a) => { let r = 0; for (;;) { let g = r; for (const x of M) { const d = G.normAng(x.s - a), e = tol / x.r; if ((d <= r + e || d >= TAU - e) && (d >= TAU - e ? 0 : d) + x.w > g) g = (d >= TAU - e ? 0 : d) + x.w; } if (g <= r + 1e-12) return r; r = g; } };
    /** Nối tiếp: gộp từng cặp chạm đầu, cả hai đầu ở chỗ chạm đều tự do, và ít nhất một bên là đoạn rời (đường, cung, đa tuyến một cạnh) */
    function chain(M) {
      const line = M[0].k === 'L'; let hit = true; const lone = (s) => (s.fa && s.fb), ends = (s) => (line ? [s.a, s.b] : null);
      while (hit) {
        hit = false; const Q = M.filter((s) => !s.dead && !lock(s)).sort((a, b) => a.i - b.i);
        out: for (const s of Q) for (const t of Q) {
          if (s === t || s.dead || t.dead || !lone(t) || (lone(s) && t.rec && !s.rec) ) continue;
          if (line) { for (const x of [0, 1]) for (const y of [0, 1]) { const p = ends(s)[x], q = ends(t)[y]; if (!(x ? s.fb : s.fa) || !near(p, q, tol) || !linePair(s, t, 1)) continue; const A = x ? s.a : s.b, B = ends(t)[1 - y], V = [...(s.via || [s.a, s.b]), ...(t.via || [t.a, t.b])], l = G.dist(A, B); if (!V.every((v) => Math.abs(G.cross(G.sub(v, A), G.sub(B, A))) / l <= tol)) continue; s.via = V; if (x) s.b = ends(t)[1 - y]; else s.a = ends(t)[1 - y]; touch(s); drop(t); hit = true; break out; } continue; }
          const e = tol / s.r, aft = s.fb && angNear(s.s + s.w, t.s, e), bef = s.fa && angNear(t.s + t.w, s.s, e); if (!aft && !bef) continue; const w = s.w + t.w, z = s.s + s.w;
          if (w >= TAU - e) { if (!(aft && bef) || !lone(s)) continue; const n = make(s, { c: s.c, r: s.r, s: 0, w: TAU, circle: true }); n.fa = n.fb = false; drop(s); drop(t); res.over--; } else { if (aft) s.w = G.normAng(t.s + t.w - s.s); else { s.s = t.s; s.w = G.normAng(z - t.s); } touch(s); drop(t); } hit = true; break out;
        }
      }
    }
    solve(0); if (o.end) solve(1);
    /* Spline nằm trên cùng một đường: bỏ đường nằm trọn, ghép đường chồng một phần hoặc nối liền nhau. AutoCAD chỉ xoá spline trùng hẳn */
    {
      const M = new Map(); for (const { e, i } of info) if (e.type === 'spline' && !gone.has(e.id) && flatZ(e)) { const k = propKey(e, ign, SPG); if (!M.has(k)) M.set(k, []); M.get(k).push({ e, g: e, i, fix: pin.has(e.id), b: E.bbox(e) }); }
      for (const Q of M.values()) {
        if (Q.length < 2) continue; const T = new CAD.RTree(); T.load(Q.map((s, j) => ({ ...s.b, j })));
        const pts = (s) => (s.pg === s.g ? s.pts : ((s.pg = s.g), (s.pts = CAD.Curves.sSamples(s.g).pts))), z = (s) => Math.hypot(s.b.maxx - s.b.minx, s.b.maxy - s.b.miny);
        const on = (p, s) => { const m = tol + 0.005 * z(s), b = s.b; if (p.x < b.minx - tol || p.x > b.maxx + tol || p.y < b.miny - tol || p.y > b.maxy + tol) return false; const L = pts(s); for (let i = 1; i < L.length; i++) if (G.distToSeg(p, L[i - 1], L[i]) <= m) return true; return false; }; // xét thô theo dây cung
        const may = (s, t) => { const P = pts(s), R = pts(t); let n = 0; for (const [L, x] of [[P, t], [R, s]]) for (const p of [L[0], L[L.length - 1]]) if (on(p, x)) n++; return n > 1; }; // chung đường thì ít nhất hai đầu mút nằm trên đường kia
        const pair = (s, t) => { if ((s.fix && t.fix) || !may(s, t)) return false; const r = CAD.Curves.uniteSp(s.g, t.g, tol, { part: o.part && !s.fix && !t.fix, end: o.end && !s.fix && !t.fix }); if (!r) return false; const lose = (x) => { x.dead = true; gone.add(x.e.id); res.over++; };
          if (r.in) { if (!o.part && r.in !== 'ab') return false; const x = r.in === 'a' ? s : r.in === 'b' ? t : s.fix ? t : t.fix ? s : s.i < t.i ? t : s; if (x.fix) return false; lose(x); return true; }
          const [k, x] = s.i < t.i ? [s, t] : [t, s]; lose(x); const g = E.clone(k.g); for (const q of SPG) delete g[q]; k.g = Object.assign(g, r.s); k.b = E.bbox(k.g); k.mod = true; T.insert({ ...k.b, j: Q.indexOf(k) }); return true; };
        for (let i = 0; i < Q.length; i++) for (let hit = true; hit && !Q[i].dead;) { hit = false; const b = Q[i].b; for (const c of T.search({ minx: b.minx - tol, miny: b.miny - tol, maxx: b.maxx + tol, maxy: b.maxy + tol })) { const t = Q[c.j]; if (c.j === i || t.dead || Q[i].dead) continue; if (pair(Q[i], t)) { hit = true; break; } } }
        for (const s of Q) if (s.mod && !s.dead) res.set.push([s.e.id, s.g]);
      }
    }
    /* 4. Ghi kết quả */
    const base = (s) => { const b = {}; for (const k in s.e) if (k !== 'id' && !(GEO[s.e.type] || []).includes(k) && k !== 'ltgen') b[k] = s.e[k]; return E.clone(b); };
    const shape = (s) => (s.k === 'L' ? { type: 'line', p1: { x: s.a.x, y: s.a.y }, p2: { x: s.b.x, y: s.b.y } } : s.k === 'E' ? { type: 'ellipse', c: { ...s.c }, maj: s.mf ? { x: -s.maj.x, y: -s.maj.y } : { ...s.maj }, ratio: s.q / s.r, ...(s.w >= TAU - 1e-9 ? { t1: 0, t2: TAU } : { t1: G.normAng(s.s - (s.mf ? Math.PI : 0)), t2: G.normAng(s.s + s.w - (s.mf ? Math.PI : 0)) }) } : s.circle ? { type: 'circle', c: { ...s.c }, r: s.r } : { type: 'arc', c: { ...s.c }, r: s.r, a1: G.normAng(s.s), a2: G.normAng(s.s + s.w) });
    const vtx = (s) => { if (s.k === 'L') return [{ x: s.a.x, y: s.a.y, b: 0 }, { x: s.b.x, y: s.b.y, b: 0 }]; const p = G.polar(s.c, s.s, s.r), q = G.polar(s.c, s.s + s.w, s.r), b = Math.tan(s.w / 4); return s.rv ? [{ ...q, b: -b }, { ...p, b: 0 }] : [{ ...p, b }, { ...q, b: 0 }]; };
    for (const s of S) {
      if (s.made) { if (!s.dead) { const x = shape(s); if (s.w0 > 0 && s.w0 === s.w1) { const P = s.circle ? [{ ...G.polar(s.c, 0, s.r), b: 1 }, { ...G.polar(s.c, Math.PI, s.r), b: 1 }] : vtx(s); P.forEach((p) => E.PW.set(p, s.w0, s.w0)); res.add.push(Object.assign(base(s), { type: 'pline', closed: !!s.circle, pts: P })); } else res.add.push(Object.assign(base(s), x)); } continue; }
      if (s.rec) continue; if (s.dead) gone.add(s.e.id); else if (s.mod) res.set.push([s.e.id, Object.assign(E.clone(s.e), shape(s))]);
    }
    for (const r of PL.values()) {
      if (!r.cut) { if (r.q !== r.e) res.set.push([r.e.id, r.q]); continue; } const n = r.segs.length, runs = []; let cur = null;
      r.segs.forEach((s, i) => { if (s.dead) { cur = null; return; } if (!cur) runs.push((cur = [])); cur.push(s); }); if (!runs.length) { gone.add(r.e.id); continue; }
      const whole = runs.length === 1 && runs[0].length === n; if (r.q.closed && runs.length > 1 && !r.segs[0].dead && !r.segs[n - 1].dead) runs[0] = runs.pop().concat(runs[0]);
      runs.map((R) => { const pts = []; for (const s of R) { const [a, b] = vtx(s); E.PW.set(a, s.w0, s.w1); if (pts.length) pts.pop(); pts.push(a, b); } const c = whole && r.q.closed; if (c) pts.pop(); return cleanPline(Object.assign(E.clone(r.q), { pts, closed: c }), tol); }).sort((a, b) => b.pts.length - a.pts.length).forEach((p, i) => { if (!i) res.set.push([r.e.id, p]); else { delete p.id; res.add.push(p); } });
    }
    res.del = [...gone]; return res;
  }
  /** Áp kết quả vào bản vẽ (gọi trong commit) */
  function apply(doc, r) { for (const [id, e] of r.set) { const x = doc.get(id); if (!x) continue; if (doc.touch) doc.touch(x); for (const k of Object.keys(x)) if (!(k in e)) delete x[k]; Object.assign(x, e, { id }); } if (r.del.length) doc.remove(r.del); for (const e of r.add) doc.add(e, true); doc.emit('change'); }
  CAD.Overkill = { DEF, PROPS, run, apply, cleanPline, twin };
})(globalThis.CAD = globalThis.CAD || {});
