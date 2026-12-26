/* CADIQQ 2D - OVERKILL: xoá đối tượng trùng, gộp các đoạn thẳng, cung chồng nhau hoặc nối tiếp nhau, dọn đa tuyến. Phần tính bằng Rust (rust/glkern/src/ovk.rs);
   ở đây: khoá thuộc tính, gói và dựng lại đối tượng, so các loại không phải đường nét (chữ, khối…), ghép spline (dùng CAD.Curves.uniteSp).
   Quy tắc đo từ AutoCAD 2027: đoạn nằm trọn trong đoạn khác thì bỏ; chồng một phần thì kéo dài đoạn bắt đầu trước (cạnh giữa của đa tuyến:
   tách đa tuyến, thêm đoạn mới); các cung phủ kín vòng thành đường tròn. Cung elip cùng elip cũng gộp theo quy tắc của cung (AutoCAD chỉ xoá cung elip trùng hẳn); spline cùng một đường ghép lại thành một. */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, TAU = G.TAU;
  const DEF = { tol: 1e-6, ignore: [], pl: true, part: true, end: true, keep: false, assoc: true };
  const PROPS = { Color: ['color'], LAyer: ['layer'], Ltype: ['lt'], ltScale: ['lts'], LWeight: ['lw'], TRansparency: ['tr'] };
  const SPG = ['deg', 'knots', 'ctrl', 'w', 'fit', 'kp', 't0', 't1', 'closed', 'periodic'], TY = { line: 0, arc: 1, circle: 2, ellipse: 3, pline: 4, spline: 5 }, SKIP = new Set(['id', 'bg', 'bsig', 'type']);
  const GEO = { line: ['p1', 'p2'], arc: ['c', 'r', 'a1', 'a2'], circle: ['c', 'r'], ellipse: ['c', 'maj', 'ratio', 't1', 't2'], pline: ['pts', 'closed'] };
  const flat = (v) => v == null || /^bylayer$/i.test(v) ? '' : v;
  /** Khoá thuộc tính (không gồm hình): chỉ đối tượng cùng khoá mới được so */
  function propKey(e, ign, geo) { const o = []; for (const k of Object.keys(e).sort()) { if (SKIP.has(k) || ign.has(k) || (geo && geo.includes(k))) continue; const v = flat(e[k]); if (v !== '' && v !== false) o.push(k, v); } return JSON.stringify(o); }
  /** So hai giá trị: số lệch không quá tol */
  function same(a, b, tol) {
    if (a === b) return true; if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tol; if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return (a == null || a === false || a === 0) && (b == null || b === false || b === 0);
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i], tol)); for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k], tol)) return false; return true;
  }
  const PN = new Set(Object.values(PROPS).map(([p]) => p)), data = (e) => { const o = {}; for (const k in e) if (!SKIP.has(k) && !PN.has(k)) o[k] = e[k]; return o; };
  const ready = () => { const g = CAD.GL && CAD.GL.GLK; return !!(g && g.ex && g.ex.ovk_run); };

  /** Gửi các số L cho hàm fn của Rust → bản chép vùng xuất */
  function call(fn, L) { const X = CAD.GL.GLK.ex, at = X.glk_inp(L.length); new Float64Array(X.memory.buffer, at, L.length).set(L); const m = X[fn](); return new Float64Array(X.memory.buffer, X.glk_out(), m).slice(); }
  const packPts = (L, P) => { L.push(P.length); for (const q of P) L.push(q.x, q.y, q.b || 0, q.sw > 0 ? q.sw : 0, q.ew > 0 ? q.ew : 0); };
  /** Đọc các đỉnh từ R[i] (số đỉnh, đỉnh…); đỉnh không đổi giữ thuộc tính của đỉnh gốc trong P */
  function readPts(R, i, P) { const pts = new Array(R[i++]); for (let k = 0; k < pts.length; k++, i += 7) { const s = R[i], p = s < 0 ? {} : { ...P[s] }; p.x = R[i + 1]; p.y = R[i + 2]; if (R[i + 6]) { p.b = R[i + 3]; E.PW.set(p, R[i + 4], R[i + 5]); } pts[k] = p; } return pts; }
  /** Dọn một đa tuyến: bỏ đỉnh trùng, đỉnh thẳng hàng, cung liền trên cùng đường tròn; không có gì để dọn thì trả chính e */
  function cleanPline(e, tol) { if (e.crv || e.ldr || !ready()) return e; const L = [tol, e.closed ? 1 : 0]; packPts(L, e.pts); const R = call('ovk_clean', L); return R.length ? Object.assign(E.clone(e), { pts: readPts(R, 4, e.pts) }) : e; }

  /** Chạy trên các đối tượng ents. Trả về { del: [id], set: [[id, đối tượng mới]], add: [đối tượng], dup, over } */
  function run(ents, opt, doc) {
    const o = Object.assign({}, DEF, opt), tol = Math.max(0, o.tol) + 1e-9, ign = new Set((o.ignore || []).flatMap((k) => PROPS[k] || [])), res = { del: [], set: [], add: [], dup: 0, over: 0 }, pin = new Set(); if (!ready()) return res;
    if (o.assoc && doc) { for (const e of doc.entities || doc.model || []) if (e.type === 'hatch' && e.assoc) for (const k of ['src', 'sel', 'opt']) (e.assoc[k] || []).forEach((id) => pin.add(id)); for (const c of CAD.Cons ? CAD.Cons.worldCons(doc).concat((CAD.Cons.offCons(doc) || {}).cons || []) : doc.cons || []) (c.r || []).forEach((r) => pin.add(r[0])); }
    const gone = new Set(), flatZ = (e) => !e.tz && !e.ldr && (!e.zr || (Array.isArray(e.zr) && Math.abs(e.zr[0] - e.zr[1]) < 1e-9));
    /* Khoá thuộc tính → số. Nhiều đối tượng có thuộc tính giống hệt nhau: tra theo chuỗi thô trước, khỏi sắp xếp lại */
    const ids = new Map(), raw = new Map(), num = (k) => { let n = ids.get(k); if (n === undefined) ids.set(k, (n = ids.size)); return n; }, ign2 = new Set([...ign, 'ltgen']);
    const keys = (e) => {
      const geo = GEO[e.type]; if (!geo) return [num(e.type + '|' + JSON.stringify(Object.values(PROPS).map(([p]) => (ign.has(p) ? '' : flat(e[p]))))), 0];
      let s = e.type; for (const k in e) { if (k === 'id' || k === 'bg' || k === 'bsig' || k === 'type' || geo.includes(k)) continue; const v = e[k]; s += '\u0001' + k + '\u0002' + (typeof v === 'object' ? JSON.stringify(v) : typeof v + v); }
      let r = raw.get(s); if (!r) raw.set(s, (r = [num(e.type + '|' + propKey(e, ign, geo)), num(propKey(e, ign2, geo))])); return r;
    };
    const L = [tol, (o.pl ? 1 : 0) | (o.part ? 2 : 0) | (o.end ? 4 : 0) | (o.keep ? 8 : 0), 0], src = [], other = [], arr = (a) => { L.push(a.length); for (const x of a) L.push(x); };
    for (const e of ents) {
      const b = E.bbox(e, doc), box = b && isFinite(b.minx), cx = box ? (b.minx + b.maxx) / 2 : NaN, cy = box ? (b.miny + b.maxy) / 2 : NaN, [kt, ks] = keys(e), t = TY[e.type]; if (t === undefined) { if (box) other.push({ e, kt, cx, cy }); continue; }
      src.push(e); L.push(t, kt, ks, (pin.has(e.id) ? 1 : 0) | (flatZ(e) ? 2 : 0) | (e.crv ? 4 : 0), cx, cy);
      if (t === 0) L.push(e.p1.x, e.p1.y, e.p2.x, e.p2.y); else if (t === 1) L.push(e.c.x, e.c.y, e.r, e.a1, e.a2); else if (t === 2) L.push(e.c.x, e.c.y, e.r); else if (t === 3) L.push(e.c.x, e.c.y, e.maj.x, e.maj.y, e.ratio, e.t1 || 0, e.t2 == null ? TAU : e.t2);
      else if (t === 4) { L.push(e.closed ? 1 : 0); packPts(L, e.pts); } else { L.push(e.deg); arr(e.knots); L.push(e.ctrl.length); for (const q of e.ctrl) L.push(q.x, q.y); arr(e.w || []); }
    }
    L[2] = src.length;
    /* Chữ, khối, kích thước…: chỉ xoá đối tượng trùng hẳn */
    { const c = Math.max(tol * 8, 1e-3), grid = (x) => Math.floor(x / c), M = new Map();
      for (const x of [...other].sort((a, b) => pin.has(b.e.id) - pin.has(a.e.id))) {
        let hit = false; for (let u = grid(x.cx - tol); u <= grid(x.cx + tol); u++) for (let v = grid(x.cy - tol); v <= grid(x.cy + tol); v++) for (const f of M.get(x.kt + ',' + u + ',' + v) || []) if (!hit && same(f.d, x.d || (x.d = data(x.e)), tol)) hit = true;
        if (hit && !pin.has(x.e.id)) { gone.add(x.e.id); res.dup++; continue; } if (!x.d) x.d = data(x.e); const q = x.kt + ',' + grid(x.cx) + ',' + grid(x.cy); if (!M.has(q)) M.set(q, []); M.get(q).push(x);
      } }
    const R = call('ovk_run', L), m = R.length; let i = 3 + R[2];
    res.dup += R[0]; res.over += R[1]; for (let k = 3; k < i; k++) gone.add(src[R[k]].id);
    /* Spline nằm trên cùng một đường: bỏ đường nằm trọn, ghép đường chồng một phần hoặc nối liền nhau. AutoCAD chỉ xoá spline trùng hẳn */
    {
      const M = new Map(); src.forEach((e, i) => { if (e.type === 'spline' && !gone.has(e.id) && flatZ(e)) { const k = propKey(e, ign, SPG); if (!M.has(k)) M.set(k, []); M.get(k).push({ e, g: e, i, fix: pin.has(e.id), b: E.bbox(e) }); } });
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
    /* Dựng lại đối tượng từ kết quả của Rust */
    const base = (e) => { const b = {}; for (const k in e) if (k !== 'id' && !(GEO[e.type] || []).includes(k) && k !== 'ltgen') b[k] = e[k]; return E.clone(b); };
    const xy = () => { const p = { x: R[i], y: R[i + 1] }; i += 2; return p; };
    while (i < m) {
      const op = R[i++], e = src[R[i++]], t = R[i++]; let g;
      if (t === 0) g = { type: 'line', p1: xy(), p2: xy() }; else if (t === 1) g = { type: 'arc', c: xy(), r: R[i++], a1: R[i++], a2: R[i++] }; else if (t === 2) g = { type: 'circle', c: xy(), r: R[i++] }; else if (t === 3) g = { type: 'ellipse', c: xy(), maj: xy(), ratio: R[i++], t1: R[i++], t2: R[i++] };
      else { const closed = !!R[i++], pts = readPts(R, i, e.pts); i += 1 + pts.length * 7; g = { type: 'pline', closed, pts }; }
      const n = Object.assign(op === 1 ? base(e) : E.clone(e), g); if (op) { delete n.id; res.add.push(n); } else res.set.push([e.id, n]);
    }
    res.del = [...gone]; return res;
  }
  /** Áp kết quả vào bản vẽ (gọi trong commit) */
  function apply(doc, r) { for (const [id, e] of r.set) { const x = doc.get(id); if (!x) continue; if (doc.touch) doc.touch(x); for (const k of Object.keys(x)) if (!(k in e)) delete x[k]; Object.assign(x, e, { id }); } if (r.del.length) doc.remove(r.del); for (const e of r.add) doc.add(e, true); doc.emit('change'); }
  CAD.Overkill = { DEF, PROPS, run, apply, cleanPline, ready };
})(globalThis.CAD = globalThis.CAD || {});
