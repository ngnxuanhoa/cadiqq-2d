/* CADIQQ 2D - OVERKILL: xoá đối tượng trùng, gộp các đoạn thẳng, cung chồng nhau hoặc nối tiếp nhau, dọn đa tuyến, spline. Phần tính bằng Rust (rust/glkern/src/ovk.rs, tidy.rs);
   ở đây: khoá thuộc tính, gói và dựng lại đối tượng, so các loại không phải đường nét (chữ, khối…), ghép spline gọi CAD.Curves.uniteAll (spl.rs).
   Quy tắc đo từ AutoCAD 2027: đoạn nằm trọn trong đoạn khác thì bỏ; chồng một phần thì kéo dài đoạn bắt đầu trước (cạnh giữa của đa tuyến:
   tách đa tuyến, thêm đoạn mới); các cung phủ kín vòng thành đường tròn. Cung elip cùng elip cũng gộp theo quy tắc của cung (AutoCAD chỉ xoá cung elip trùng hẳn); spline cùng một đường ghép lại thành một.
   Cung elip gần tròn, spline chạy đúng theo đoạn thẳng, cung, cạnh đa tuyến, cung elip thì gộp với đường đó; các spline cùng nằm trên một đường thẳng, đường tròn, elip mà không nối được theo đỉnh điều khiển (kể cả mảnh rất thoải của một cung, một elip lớn), parabol, hyperbol thì gộp như đoạn thẳng, cung rồi dựng lại thành spline; spline tự do nối tiếp nhau trên cùng một đường nhưng khác tham số thì kéo dài đường này phủ lên đường kia (AutoCAD không gộp khác loại). */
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
  const packSp = (L, e) => { L.push(e.deg, e.knots.length); for (const x of e.knots) L.push(x); L.push(e.ctrl.length); for (const q of e.ctrl) L.push(q.x, q.y); const w = e.w || []; L.push(w.length); for (const x of w) L.push(x); };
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
      const geo = GEO[e.type]; if (!geo) return [num(e.type + '|' + JSON.stringify(Object.values(PROPS).map(([p]) => (ign.has(p) ? '' : flat(e[p]))))), e.type === 'spline' ? num(propKey(e, ign2, SPG)) : 0];
      let s = e.type; for (const k in e) { if (k === 'id' || k === 'bg' || k === 'bsig' || k === 'type' || geo.includes(k)) continue; const v = e[k]; s += '\u0001' + k + '\u0002' + (typeof v === 'object' ? JSON.stringify(v) : typeof v + v); }
      let r = raw.get(s); if (!r) raw.set(s, (r = [num(e.type + '|' + propKey(e, ign, geo)), num(propKey(e, ign2, geo))])); return r;
    };
    const L = [tol, (o.pl ? 1 : 0) | (o.part ? 2 : 0) | (o.end ? 4 : 0) | (o.keep ? 8 : 0), 0], src = [], other = [];
    for (const e of ents) {
      const b = E.bbox(e, doc), box = b && isFinite(b.minx), cx = box ? (b.minx + b.maxx) / 2 : NaN, cy = box ? (b.miny + b.maxy) / 2 : NaN, [kt, ks] = keys(e), t = TY[e.type]; if (t === undefined) { if (box) other.push({ e, kt, cx, cy }); continue; }
      src.push(e); L.push(t, kt, ks, (pin.has(e.id) ? 1 : 0) | (flatZ(e) ? 2 : 0) | (e.crv ? 4 : 0), cx, cy);
      if (t === 0) L.push(e.p1.x, e.p1.y, e.p2.x, e.p2.y); else if (t === 1) L.push(e.c.x, e.c.y, e.r, e.a1, e.a2); else if (t === 2) L.push(e.c.x, e.c.y, e.r); else if (t === 3) L.push(e.c.x, e.c.y, e.maj.x, e.maj.y, e.ratio, e.t1 || 0, e.t2 == null ? TAU : e.t2);
      else if (t === 4) { L.push(e.closed ? 1 : 0); packPts(L, e.pts); } else packSp(L, e);
    }
    L[2] = src.length;
    /* Chữ, khối, kích thước…: chỉ xoá đối tượng trùng hẳn */
    { const c = Math.max(tol * 8, 1e-3), grid = (x) => Math.floor(x / c), M = new Map();
      for (const x of [...other].sort((a, b) => pin.has(b.e.id) - pin.has(a.e.id))) {
        let hit = false; for (let u = grid(x.cx - tol); u <= grid(x.cx + tol); u++) for (let v = grid(x.cy - tol); v <= grid(x.cy + tol); v++) for (const f of M.get(x.kt + ',' + u + ',' + v) || []) if (!hit && same(f.d, x.d || (x.d = data(x.e)), tol)) hit = true;
        if (hit && !pin.has(x.e.id)) { gone.add(x.e.id); res.dup++; continue; } if (!x.d) x.d = data(x.e); const q = x.kt + ',' + grid(x.cx) + ',' + grid(x.cy); if (!M.has(q)) M.set(q, []); M.get(q).push(x);
      } }
    let R = call('ovk_run', L), m = R.length, i = 3 + R[2]; const turned = new Set(), set = [];
    res.dup += R[0]; res.over += R[1]; for (let k = 3; k < i; k++) gone.add(src[R[k]].id);
    /* Dựng lại đối tượng từ kết quả của Rust */
    const base = (e) => { const b = {}; for (const k in e) if (k !== 'id' && !(GEO[e.type] || SPG).includes(k) && k !== 'ltgen') b[k] = e[k]; return E.clone(b); };
    const xy = () => { const p = { x: R[i], y: R[i + 1] }; i += 2; return p; };
    const build = (src, sp) => { while (i < m) {
      const op = R[i++], e = src[R[i++]], t = R[i++]; let g;
      if (t === 0) g = { type: 'line', p1: xy(), p2: xy() }; else if (t === 1) g = { type: 'arc', c: xy(), r: R[i++], a1: R[i++], a2: R[i++] }; else if (t === 2) g = { type: 'circle', c: xy(), r: R[i++] }; else if (t === 3) g = { type: 'ellipse', c: xy(), maj: xy(), ratio: R[i++], t1: R[i++], t2: R[i++] };
      else if (t === 5) { const list = () => { const n = R[i++], l = Array.from(R.subarray(i, i + n)); i += n; return l; }; g = { type: 'spline', deg: R[i++], knots: list(), ctrl: Array.from({ length: R[i++] }, xy) }; const w = list(); if (w.length) g.w = w; }
      else { const closed = !!R[i++], pts = readPts(R, i, e.pts); i += 1 + pts.length * 7; g = { type: 'pline', closed, pts }; }
      if (sp && t !== 5) g = Object.assign({ type: 'spline' }, CAD.Curves.toNurbs(g.type === 'circle' ? { type: 'ellipse', c: g.c, maj: { x: g.r, y: 0 }, ratio: 1, t1: 0, t2: TAU } : g)); // các spline ghép lại vẫn là spline
      const n = Object.assign(sp || op === 1 || g.type !== e.type ? base(e) : E.clone(e), g); if (op) { delete n.id; res.add.push(n); } else { if (sp || g.type !== e.type) { n.id = e.id; turned.add(e.id); } set.push([e.id, n]); }
    } };
    build(src);
    /* Spline nằm trên cùng một đường: bỏ đường nằm trọn, ghép đường chồng một phần hoặc nối liền nhau. AutoCAD chỉ xoá spline trùng hẳn */
    const Q = src.filter((e) => e.type === 'spline' && !gone.has(e.id) && !turned.has(e.id) && flatZ(e));
    if (Q.length > 1) {
      const now = new Map(Q.map((e) => [e.id, e]));
      const r = CAD.Curves.uniteAll(Q.map((e) => ({ s: e, key: num('spline|' + propKey(e, ign, SPG)), fix: pin.has(e.id) })), tol, o.part, o.end); res.over += r.over; for (const k of r.del) { gone.add(Q[k].id); now.delete(Q[k].id); }
      for (const [k, s] of r.set) { const g = E.clone(Q[k]); for (const q of SPG) delete g[q]; res.set.push([g.id, Object.assign(g, s)]); now.set(g.id, g); }
      /* Còn lại: các spline cùng nằm trên một đường thẳng, đường tròn, elip (hoặc parabol, hyperbol) nhưng khác tham số: gộp như đoạn thẳng, cung rồi dựng lại thành một spline */
      const W = [...now.values()]; if (W.length > 1 && (o.part || o.end)) {
        const L = [tol, (o.part ? 2 : 0) | (o.end ? 4 : 0) | 16, W.length]; for (const e of W) { L.push(5, 0, keys(e)[1], (pin.has(e.id) ? 1 : 0) | 2, NaN, NaN); packSp(L, e); }
        R = call('ovk_run', L); m = R.length; i = 3 + R[2]; res.over += R[1]; for (let k = 3; k < i; k++) gone.add(W[R[k]].id); build(W, true); const drop = (id) => gone.has(id) || turned.has(id); res.set = res.set.filter(([id]) => !drop(id));
      }
    }
    res.set.push(...set);
    /* Sau cùng: các spline tự do nối tiếp nhau trên cùng một đường nhưng khác tham số. Đường vừa dài ra có thể chồng lên đường khác nên xét lại cả hai cách */
    if (o.end) for (let n = 0; n < 6; n++) {
      const now = new Map(src.map((e) => [e.id, e])); for (const [id, e] of res.set) now.set(id, Object.assign(e, { id })); const F = [...now.values()].filter((e) => e.type === 'spline' && !gone.has(e.id) && flatZ(e)); if (F.length < 2) break;
      const free = n % 2 === 0, r = CAD.Curves.uniteAll(F.map((e) => ({ s: e, key: num('spline|' + propKey(e, ign, SPG)), fix: pin.has(e.id) })), tol, !free && o.part, free ? 2 : 1), ch = new Set(r.set.map(([k]) => F[k].id)); if (!r.over) break;
      res.over += r.over; for (const k of r.del) gone.add(F[k].id); res.set = res.set.filter(([id]) => !gone.has(id) && !ch.has(id)); for (const [k, s] of r.set) { const g = E.clone(F[k]); for (const q of SPG) delete g[q]; res.set.push([g.id, Object.assign(g, s)]); }
    }
    /* Dọn nút thừa, bậc thừa, trọng số thừa của các spline còn lại (hình, tham số không đổi). Spline dựng từ điểm (fit) để nguyên */
    if (o.pl) {
      const at = new Map(res.set.map((x, i) => [x[0], i])), tidy = (e) => (e.type !== 'spline' || e.fit || e.periodic || !flatZ(e) ? null : CAD.Curves.tidy(e, tol));
      for (const e of src) if (e.type === 'spline' && !gone.has(e.id) && !pin.has(e.id)) { const i = at.get(e.id), x = i === undefined ? e : res.set[i][1], g = tidy(x); if (!g) continue; res.over += x.ctrl.length - g.ctrl.length; const n = E.clone(x); delete n.w; Object.assign(n, g); if (i === undefined) res.set.push([e.id, n]); else res.set[i][1] = n; }
    }
    res.del = [...gone]; return res;
  }
  /** Áp kết quả vào bản vẽ (gọi trong commit) */
  function apply(doc, r) { for (const [id, e] of r.set) { const x = doc.get(id); if (!x) continue; if (doc.touch) doc.touch(x); for (const k of Object.keys(x)) if (!(k in e)) delete x[k]; Object.assign(x, e, { id }); } if (r.del.length) doc.remove(r.del); for (const e of r.add) doc.add(e, true); doc.emit('change'); }
  CAD.Overkill = { DEF, PROPS, run, apply, cleanPline, ready };
})(globalThis.CAD = globalThis.CAD || {});
