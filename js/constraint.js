/* CADIQQ 2D - Ràng buộc hình học (như GEOMCONSTRAINT của AutoCAD): mô hình, bộ giải, ký hiệu, đọc/ghi mạng ràng buộc gốc.
   doc.cons = [{ k: loại, r: [[id đối tượng, phần], …] }]
   Loại: smo (làm trơn: r[0] = đầu spline, r[1] = đầu nét kia), co (trùng điểm), pc (điểm trên nét), col (thẳng hàng), conc (đồng tâm), fix (cố định), par, per, hor, ver, tan, eq, sym (đối xứng: r[2] = trục).
   Kích thước : dh, dv (khoảng cách ngang, đứng), da (thẳng), dr, dd (bán kính, đường kính), an (góc, độ; s chiều, h đảo hướng) — n: tên biến, v: giá trị.
   Biến của khối: blk.dyn.cp, của bản vẽ: doc.cp = { vars: [{ n, x: biểu thức, v, id?, t?, r?, list?, rng? }], table? }; id: tham số hiện ở tham chiếu.
   Phần: 'a' 'b' đầu/cuối, 'm' điểm giữa, 'o' tâm, 'c' cả nét; đa tuyến: 'v3' đỉnh, 'm3' điểm giữa cạnh, 's3' cạnh thẳng thứ 3, 'e3a' 'e3b' hai đầu cạnh thứ 3;
   elip: 'p' trục lớn, 'q' trục nhỏ; spline: 'k2' đỉnh điều khiển; chữ, tham chiếu khối: 'i' điểm chèn, 'c' phương chữ / cả tham chiếu; đối tượng trong tham chiếu khối: 'n<khoá>:<phần>', trong khối lồng: 'n<khoá>/<khoá>…:<phần>'. */
(function (CAD) {
  'use strict';
  const G = CAD.G;
  const NAMES = { co: 'Trùng điểm', pc: 'Điểm trên nét', col: 'Thẳng hàng', conc: 'Đồng tâm', fix: 'Cố định', par: 'Song song', per: 'Vuông góc', hor: 'Ngang', ver: 'Đứng', tan: 'Tiếp tuyến', eq: 'Bằng nhau', sym: 'Đối xứng', smo: 'Làm trơn', dh: 'Kích thước ngang', dv: 'Kích thước đứng', da: 'Kích thước thẳng', dr: 'Kích thước bán kính', dd: 'Kích thước đường kính', an: 'Kích thước góc' };
  const isDim = (c) => /^(d[hvard]|an)$/.test(c.k);
  const TYPES = ['line', 'circle', 'arc', 'pline', 'ellipse', 'spline', 'text', 'insert'];
  const isPart = (s) => /^(n.*:)?([abmoi]|[vmk]\d+|e\d+[ab])$/.test(s); // phần là điểm
  const TAU = Math.PI * 2;

  /* ---------- Biến của đối tượng ---------- */
  const eArc = (e) => G.sweep(e.t1 || 0, e.t2 == null ? TAU : e.t2) < TAU - 1e-9; // cung elip
  /** Loại từng biến: x y toạ độ, u v vectơ (trục lớn), l độ dài (bán kính, nửa trục nhỏ), a góc quay được, t tham số elip */
  const layOf = (e) => { switch (e.type) { case 'line': return 'xyxy'; case 'circle': return 'xyl'; case 'arc': return 'xylaa'; case 'pline': return 'xy'.repeat(e.pts.length); case 'ellipse': return eArc(e) ? 'xyuvltt' : 'xyuvl'; case 'spline': return 'xy'.repeat(e.ctrl.length); case 'text': case 'insert': return 'xya'; } return ''; };
  const varsOf = (e) => {
    switch (e.type) {
      case 'line': return [e.p1.x, e.p1.y, e.p2.x, e.p2.y];
      case 'circle': return [e.c.x, e.c.y, e.r];
      case 'arc': return [e.c.x, e.c.y, e.r, e.a1, e.a1 + G.sweep(e.a1, e.a2)];
      case 'pline': return e.pts.flatMap((p) => [p.x, p.y]);
      case 'ellipse': { const v = [e.c.x, e.c.y, e.maj.x, e.maj.y, G.len(e.maj) * e.ratio]; if (eArc(e)) v.push(e.t1 || 0, (e.t1 || 0) + G.sweep(e.t1 || 0, e.t2)); return v; }
      case 'spline': return e.ctrl.flatMap((p) => [p.x, p.y]);
      case 'text': case 'insert': return [e.p.x, e.p.y, e.rot || 0];
    }
    return null;
  };
  /** Điểm qua của spline theo các đỉnh điều khiển: chỉ giữ khi cả đường dời/xoay/phóng đều */
  const moveFit = (e, v) => {
    const O = e.ctrl, n = O.length; let j = 1; for (let i = 2; i < n; i++) if (G.dist(O[i], O[0]) > G.dist(O[j], O[0])) j = i; const d = G.sub(O[j], O[0]), l = d.x * d.x + d.y * d.y; if (!l) return null;
    const w = { x: v[2 * j] - v[0], y: v[2 * j + 1] - v[1] }, a = (w.x * d.x + w.y * d.y) / l, b = (w.y * d.x - w.x * d.y) / l, f = (p) => { const x = p.x - O[0].x, y = p.y - O[0].y; return { x: v[0] + a * x - b * y, y: v[1] + b * x + a * y }; };
    const tol = 1e-9 * (1 + Math.sqrt(l)); return O.every((p, i) => { const q = f(p); return Math.hypot(q.x - v[2 * i], q.y - v[2 * i + 1]) <= tol; }) ? e.fit.map((p) => Object.assign({}, p, f(p))) : null;
  };
  const apply = (e, v) => {
    switch (e.type) {
      case 'line': e.p1 = Object.assign({}, e.p1, { x: v[0], y: v[1] }); e.p2 = Object.assign({}, e.p2, { x: v[2], y: v[3] }); break;
      case 'circle': e.c = Object.assign({}, e.c, { x: v[0], y: v[1] }); e.r = v[2]; break;
      case 'arc': e.c = Object.assign({}, e.c, { x: v[0], y: v[1] }); e.r = v[2]; e.a1 = G.normAng(v[3]); e.a2 = G.normAng(v[4]); break;
      case 'pline': e.pts.forEach((p, i) => { p.x = v[2 * i]; p.y = v[2 * i + 1]; }); break;
      case 'ellipse': { const arc = eArc(e); e.c = Object.assign({}, e.c, { x: v[0], y: v[1] }); e.maj = { x: v[2], y: v[3] }; e.ratio = Math.min(1, v[4] / (Math.hypot(v[2], v[3]) || 1)); if (arc) { e.t1 = G.normAng(v[5]); e.t2 = G.normAng(v[6]); } break; }
      case 'spline': if (e.fit) { const f = moveFit(e, v); if (f) e.fit = f; else delete e.fit; } e.ctrl = e.ctrl.map((p, i) => Object.assign({}, p, { x: v[2 * i], y: v[2 * i + 1] })); break;
      case 'text': case 'insert': { const p = e.p, a = v[2] - (e.rot || 0), M = CAD.M; CAD.E.transform(e, M.mul(M.translate(v[0], v[1]), M.mul(M.rotate({ x: 0, y: 0 }, a), M.translate(-p.x, -p.y)))); e.p = Object.assign({}, e.p, { x: v[0], y: v[1] }); if (!a) break; e.rot = G.normAng(v[2]); break; }
    }
    return e;
  };
  const straight = (e, i) => e.type === 'pline' && i < (e.closed ? e.pts.length : e.pts.length - 1) && !e.pts[i].b;
  /** Spline hở có nút kẹp ở hai đầu: đầu đường trùng đỉnh điều khiển đầu/cuối */
  const clamped = (e) => { const k = e.knots, p = e.deg, n = e.ctrl.length; if (!k || n < p + 1 || k.length !== n + p + 1 || G.dist(e.ctrl[0], e.ctrl[n - 1]) < 1e-9) return false; for (let i = 1; i <= p; i++) if (Math.abs(k[i] - k[0]) > 1e-9 || Math.abs(k[n + p - i] - k[n + p]) > 1e-9) return false; return true; };

  /* ---------- Đối tượng nằm trong tham chiếu khối: phần 'n<khoá>:<phần>' ---------- */
  let ND = null; const use = (doc) => { ND = doc; }; // bản vẽ đang xét, để tra định nghĩa khối
  const cutN = (s) => { if (s[0] !== 'n') return null; const i = s.lastIndexOf(':'); return i < 0 ? null : [s.slice(1, i), s.slice(i + 1)]; };
  const nests = new WeakMap(), SUB = new Set(TYPES.slice(0, 7));
  /** Dấu của tham chiếu ngoài vị trí và góc: đổi thì hình bên trong đổi */
  const nestSig = (e) => { const d = ND || CAD.curDoc; return JSON.stringify([e.name, e.sx, e.sy, e.dyn || 0, (d && d.blockVer) || 0]); };
  function nestOf(e) {
    const B = CAD.Blocks, d = ND || CAD.curDoc, blk = B && blkOf(d, e); if (!blk) return null; const key = nestSig(e) + [e.p.x, e.p.y, e.rot]; let q = nests.get(e); if (q && q.key === key && q.ents === blk.ents) return q;
    q = Object.assign(level(d, blk, e, B.insMatrix(e, blk), 0), { key, ents: blk.ents }); nests.set(e, q); return q;
  }
  const blkOf = (d, e) => (d && d.blocks && d.blocks[String(e.name).toUpperCase()]) || null;
  /** Một tầng: hình của khối blk qua tham chiếu e, m: toạ độ khối → bản vẽ. Khoá của hình ở tầng sâu hơn là đường dẫn 'khoá/khoá/…' (các tham chiếu con, rồi hình) */
  function level(d, blk, e, m, dep) {
    const B = CAD.Blocks, list = B.dynEnts(blk, e, d), by = new Map(), w = new Map(), subs = new Map(); list.forEach((x) => { if (x.bk && !by.has(x.bk) && !x.bk.includes('/')) by.set(x.bk, x); });
    const own = (k) => { let x = by.get(k); if (!x && k[0] === '#') { x = blk.ents[+k.slice(1)]; if (!list.includes(x)) x = null; } return x || null; };
    const N = { name: String(blk.name).toUpperCase(), list, keyOf: (x) => (x.bk && by.get(x.bk) === x ? x.bk : '#' + blk.ents.indexOf(x)),
      /** Tầng bên trong tham chiếu con có khoá k */
      sub: (k) => { if (subs.has(k)) return subs.get(k); const x = own(k), b = x && x.type === 'insert' && dep < 16 ? blkOf(d, x) : null, q = b ? level(d, b, x, CAD.M.mul(m, B.insMatrix(x, b)), dep + 1) : null; subs.set(k, q); return q; },
      get: (k) => { if (w.has(k)) return w.get(k); const i = k.indexOf('/'); let y = null; if (i >= 0) { const q = N.sub(k.slice(0, i)); y = q && q.get(k.slice(i + 1)); } else { const x = own(k); y = !x ? null : SUB.has(x.type) ? round(x, CAD.Curves.affine(CAD.E.clone(x), m, x.type === 'text')) : x.type === 'insert' ? insAt(x, m) : null; } w.set(k, y); return y; },
      /** Khoá của mọi tham chiếu con (chỉ điểm chèn ràng buộc được) */
      subs: () => { N.keys(); return N._subs; },
      /** Khoá của mọi hình ràng buộc được, kể cả trong khối con; quá nhiều (5000) thì chỉ tầng này, hoặc không có */
      keys: () => { if (N._keys) return N._keys; const L = [], T = [], R = [], O = []; if (list.length < 5000) { const walk = (q, p) => { for (const x of q.list) { if (L.length >= 5000 || R.length >= 5000) return; if (SUB.has(x.type)) L.push(p + q.keyOf(x)); else if (x.type === 'insert') { const k = q.keyOf(x), z = q.sub(k); R.push(p + k); if (z) walk(z, p + k + '/'); } } }; for (const x of list) if (SUB.has(x.type)) T.push(N.keyOf(x)); else if (x.type === 'insert') O.push(N.keyOf(x)); walk(N, ''); } const over = L.length >= 5000 || R.length >= 5000; N._subs = over ? O : R; return (N._keys = over ? T : L); } }; return N;
  }
  /** Đường tròn, cung x trong khối phóng lệch hiện thành elip y: nhớ loại gốc (rd) để ghi mạng ràng buộc cho AutoCAD */
  const round = (x, y) => { if (y && y.type === 'ellipse' && (x.type === 'circle' || x.type === 'arc')) y.rd = x.type; return y; };
  /** Tham chiếu con x nhìn từ bản vẽ: chỉ cần điểm chèn và góc */
  const insAt = (x, m) => { const u = CAD.M.vec(m, G.polar({ x: 0, y: 0 }, x.rot || 0, 1)); return { type: 'insert', layer: x.layer, name: x.name, p: CAD.M.apply(m, x.p), rot: Math.atan2(u.y, u.x), sx: x.sx, sy: x.sy, ...(x.sh ? { sh: x.sh } : null) }; };
  /** Mọi điểm (pts), cạnh thẳng (segs), cung tròn (arcs) bên trong tham chiếu e: [hình, phần 'n<khoá>:…'], điểm chèn của chữ và khối con xếp sau điểm của nét (số thứ ba); tính một lần cho mỗi vị trí của tham chiếu */
  function nestParts(e) {
    const N = nestOf(e); if (!N) return { pts: [], segs: [], arcs: [] }; if (N.parts) return N.parts; const R = N.parts = { pts: [], segs: [], arcs: [] };
    for (const k of N.keys()) {
      const w = N.get(k), t = `n${k}:`; if (!w) continue; for (const [s, p] of parts(w)) R.pts.push([p, t + s, w.type === 'text' ? 3e-3 : 2e-3]);
      if (w.type === 'line') R.segs.push([[w.p1, w.p2], t + 'c']); else if (w.type === 'pline') w.pts.forEach((_, i) => { if (straight(w, i)) R.segs.push([segOf(w, 's' + i), t + 's' + i]); }); else if (w.type === 'circle' || w.type === 'arc') R.arcs.push([w, t + 'c']);
    }
    for (const k of N.subs()) R.pts.push([N.get(k).p, `n${k}:i`, 3e-3]); return R;
  }
  /** Phần s của e → [đối tượng thật (toạ độ bản vẽ), phần của nó]; null: không còn */
  const real = (e, s) => { const q = cutN(s); if (!q) return [e, s]; if (!e || e.type !== 'insert') return null; const N = nestOf(e), x = N && N.get(q[0]); return x ? [x, q[1]] : null; };
  /** Phần s còn tồn tại trên đối tượng e */
  const hasPart = (e, s) => {
    if (!e || !s) return false; if (s[0] === 'n') { const q = real(e, s); return !!q && q[0] !== e && (q[0].type !== 'insert' || q[1] === 'i') && hasPart(q[0], q[1]); } const i = parseInt(s.slice(1), 10);
    switch (e.type) {
      case 'line': return /^[abmc]$/.test(s);
      case 'circle': return s === 'o' || s === 'c';
      case 'arc': return /^[aboc]$/.test(s);
      case 'pline': return /^v\d/.test(s) ? i < e.pts.length : /^[mse]\d/.test(s) && straight(e, i);
      case 'ellipse': return /^[ocpq]$/.test(s) || (/^[ab]$/.test(s) && eArc(e));
      case 'spline': return s === 'c' || (/^[ab]$/.test(s) && clamped(e)) || (/^k\d/.test(s) && i < e.ctrl.length);
      case 'text': case 'insert': return s === 'i' || s === 'c';
    }
    return false;
  };
  /** Dấu cấu trúc: đổi (thêm/bớt đỉnh, đổi loại) thì ràng buộc của đối tượng không còn nghĩa */
  const shapeSig = (e) => (e.type === 'pline' ? `pline${e.pts.length}${e.closed ? 'c' : ''}` : e.type === 'spline' ? `spline${e.ctrl.length}` : e.type === 'ellipse' && eArc(e) ? 'earc' : e.type);
  /** Tìm đối tượng theo id ở mọi không gian */
  const finder = (doc, ids) => {
    use(doc); const m = new Map(); let miss = 0; for (const id of ids) { const e = doc.index && doc.index.get(id); if (e) m.set(id, e); else miss++; }
    if (miss) for (const L of [doc.model, ...doc.layouts.map((l) => l.ents)]) for (const e of L) if (ids.has(e.id) && !m.has(e.id)) m.set(e.id, e);
    return m;
  };
  const idsOf = (cons) => { const s = new Set(); for (const c of cons) for (const r of c.r) s.add(r[0]); return s; };
  /** Loại nét của phần s: 'line' (đoạn, cạnh, trục elip, phương chữ), 'circ', 'ell', 'spl', 'body' (cả tham chiếu khối); null: là điểm */
  const curveKind = (e, s) => {
    if (s[0] === 'n') { const q = real(e, s); return q && q[0] !== e ? curveKind(q[0], q[1]) : null; } if (isPart(s)) return null;
    switch (e.type) { case 'line': case 'text': return s === 'c' ? 'line' : null; case 'pline': return s[0] === 's' ? 'line' : null; case 'circle': case 'arc': return 'circ'; case 'ellipse': return s === 'c' ? 'ell' : 'line'; case 'spline': return 'spl'; case 'insert': return 'body'; } return null;
  };
  const isLine = (e, s) => curveKind(e, s) === 'line';
  /** Tâm của nét: cùng đối tượng, phần 'o' */
  const cenOf = (r) => { const q = cutN(r[1]); return [r[0], q ? `n${q[0]}:o` : 'o']; };
  const textLen = (e) => { const c = CAD.E.textCorners(e); return G.dist(c[0], c[1]) || e.h || 1; };

  /* ---------- Hệ phương trình ---------- */
  /** Đạo hàm bậc nhất, bậc hai của spline kẹp tại đầu (end 0) hoặc cuối (1); C: đỉnh [[x, y]…] */
  function splineEnd(sp, C, end) {
    const p = sp.deg, n = C.length, k = sp.knots, w = sp.w || null; let H = C.map((q, i) => { const z = w ? w[i] : 1; return [q[0] * z, q[1] * z, z]; }), K = k; const at = (L) => L[end ? L.length - 1 : 0], D = [at(H)];
    for (let d = 1; d <= 2; d++) { const q = p - d + 1; if (q < 1) { D.push([0, 0, 0]); continue; } const N = []; for (let i = 0; i + 1 < H.length; i++) { const h = K[i + q + 1] - K[i + 1], f = h > 0 ? q / h : 0; N.push([0, 1, 2].map((j) => f * (H[i + 1][j] - H[i][j]))); } H = N; K = K.slice(1, -1); D.push(at(H)); }
    const [A, B, Z] = D, o = [A[0] / A[2], A[1] / A[2]], d1 = [0, 1].map((j) => (B[j] - B[2] * o[j]) / A[2]), d2 = [0, 1].map((j) => (Z[j] - 2 * B[2] * d1[j] - Z[2] * o[j]) / A[2]); return [d1, d2];
  }
  // Dựng hệ, đạo hàm, khử và lặp Newton: rust/glkern/src/cons.rs. Ở đây chỉ gói dữ liệu của đối tượng thành số và nhận hình mới
  const KIND = ['co', 'pc', 'col', 'conc', 'fix', 'par', 'per', 'hor', 'ver', 'tan', 'eq', 'sym', 'smo', 'dh', 'dv', 'da', 'dr', 'dd', 'an'];
  /** Chạy một việc trên nhóm ràng buộc cons. o: { ref: id → biến trước khi sửa, locked(e), tail(ids): phần riêng của việc }.
   *  Trả về { ids, R: số Rust trả về, read(i, out): đọc các đối tượng đổi từ R[i] vào out: id → biến mới } */
  function solver(op, cons, ents, o = {}) {
    const ids = [...idsOf(cons)], at = new Map(ids.map((id, i) => [id, i])), kid = new Map(), kids = [], L = [op, ids.length], len = [];
    const ent = (e, r, lock) => {
      const v = varsOf(e), S = e.type === 'spline', k = (S && e.knots) || [], w = (S && e.w) || []; L.push(TYPES.indexOf(e.type), v.length); for (const q of v) L.push(q); if (r) L.push(r.length, ...r); else L.push(0);
      L.push(e.closed ? 1 : 0, e.type === 'ellipse' && eArc(e) ? 1 : 0, e.type === 'text' ? textLen(e) : 0, lock ? 1 : 0, S ? e.deg : 0, k.length, ...k, w.length, ...w); return v.length;
    };
    for (const id of ids) { const e = ents.get(id); len.push(ent(e, o.ref && o.ref.get(id), o.locked && o.locked(e))); }
    for (const c of cons) for (const [id, s] of c.r) { const q = cutN(s), k = q && id + '|' + q[0]; if (q && !kid.has(k)) { kid.set(k, kids.length); kids.push(real(ents.get(id), s)[0]); } }
    L.push(kids.length); for (const e of kids) ent(e); L.push(cons.length);
    for (const c of cons) {
      L.push(KIND.indexOf(c.k), c.r.length); for (const [id, s] of c.r) { const q = cutN(s), m = /^([a-z])(\d*)([ab]?)$/.exec(q ? q[1] : s); L.push(at.get(id), q ? kid.get(id + '|' + q[0]) : -1, m[1].charCodeAt(0), m[2] ? +m[2] : -1, m[3] ? m[3].charCodeAt(0) : 0); }
      L.push(c.a || 0, c.v == null ? 0 : c.v, c.s || 0, c.h ? 1 : 0);
    }
    if (o.tail) for (const v of o.tail(ids, len)) L.push(v); const R = CAD.Curves.kern(L, 'cons_run'); if (!R.length) throw new Error('WebAssembly: glkern');
    return { ids, R, read: (i, out) => { for (let n = R[i++]; n > 0; n--) { const k = R[i++]; out.set(ids[k], Array.from(R.subarray(i, (i += len[k])))); } return out; } };
  }
  /** Sai số lớn nhất (đơn vị chuẩn hoá), giá trị phương trình cuối, tỉ lệ */
  const errOf = (cons, ents, ref) => solver(0, cons, ents, { ref }).R;
  /** Nhóm ràng buộc liên thông chứa các đối tượng ids */
  function groups(cons, ids) {
    const by = new Map(); for (const c of cons) for (const r of c.r) { let l = by.get(r[0]); if (!l) by.set(r[0], (l = [])); l.push(c); }
    const seen = new Set(), out = [];
    for (const id of ids) {
      if (seen.has(id) || !by.has(id)) continue; const cs = new Set(), st = [id]; seen.add(id);
      while (st.length) for (const c of by.get(st.pop())) if (!cs.has(c)) { cs.add(c); for (const r of c.r) if (!seen.has(r[0])) { seen.add(r[0]); st.push(r[0]); } }
      out.push(cons.filter((c) => cs.has(c)));
    }
    return out;
  }
  /** Nhóm biến đi cùng nhau: đổi một toạ độ thì cả điểm được coi là vừa kéo */
  const changedVars = (e, a, b) => { const ch = new Set(), y = layOf(e); for (let i = 0; i < a.length; i++) if (!(Math.abs(a[i] - b[i]) <= 1e-9 * Math.max(1, Math.abs(b[i])))) { ch.add(i); if ('xu'.includes(y[i])) ch.add(i + 1); else if ('yv'.includes(y[i])) ch.add(i - 1); } return ch; };

  /** Giải lại sau khi sửa. ents: id → đối tượng (hình mới), ref: id → biến trước khi sửa, locked(e): không được đổi. more: tham chiếu khối có hình bên trong vừa đổi. Trả về { out: id → biến mới, bad: nhóm không giải được } */
  function solveEdit(cons, ents, ref, locked, more) {
    const ch = new Map(); for (const [id, r] of ref) { const e = ents.get(id); if (!e) continue; const s = changedVars(e, varsOf(e), r); if (more && more.has(id)) varsOf(e).forEach((_, i) => s.add(i)); if (s.size) ch.set(id, s); }
    const out = new Map(), bad = [];
    const whole = new Set([...ch].filter(([id, s]) => [...layOf(ents.get(id))].every((y, i) => !'xy'.includes(y) || s.has(i))).map((q) => q[0])), part = whole.size < ch.size; // whole: dời/xoay cả đối tượng, giữ hình dạng
    for (const cs of groups(cons, [...ch.keys()])) {
      const S = solver(1, cs, ents, { ref, locked, tail: (ids, len) => [part ? 1 : 0, whole.size ? 1 : 0, ...ids.flatMap((id, k) => { const s = ch.get(id); return [s ? 1 : 0, whole.has(id) ? 1 : 0, ...Array.from({ length: len[k] }, (_, i) => (s && s.has(i) ? 1 : 0))]; })] });
      if (S.R[0] === 1) S.read(1, out); else if (S.R[0] === 2) bad.push(cs);
    }
    return { out, bad };
  }

  /* ---------- Gắn vào bản vẽ ---------- */
  const lockedFn = (doc) => (e) => !doc.isEditable(e);
  /** Trước một lệnh sửa: chụp hình các đối tượng có ràng buộc */
  /* REFEDIT tham chiếu có tỉ lệ X, Y khác nhau: góc và khoảng cách trên bản vẽ không phải góc và khoảng cách của khối, nên mọi ràng buộc của khối
     nằm ở doc.edit.off (toạ độ khối, theo khoá bk) và được giải trên các bản sao ở toạ độ khối; hình giải xong mới đưa về bản vẽ. */
  const uneven = (m) => CAD.Curves.uneven(m);
  const live = (doc) => { const ed = doc.edit; return !doc._side && !!ed && ed.kind === 'REFEDIT' && uneven(ed.m); };
  const moved = (e, m, into) => { const c = CAD.E.clone(e), id = c.id; delete c.id; return Object.assign(CAD.Curves.affineRT(c, m, into), { id }); };
  /** Đường tròn, cung có ràng buộc hiện là elip trên bản vẽ; kéo một trục thì trong khối vẫn là tròn, bán kính theo trục vừa đổi. v: biến trước khi sửa */
  const reround = (e, v) => {
    if (e.type !== 'ellipse') return false; const a = Math.hypot(e.maj.x, e.maj.y), b = a * e.ratio, r0 = v[2], eq = (x) => Math.abs(x - r0) <= 1e-6 * r0, r = eq(a) ? b : eq(b) ? a : Math.sqrt(a * b), arc = v.length > 3, A = arc && G.ang(e.c, CAD.Curves.ePt(e, e.t1)), B = arc && G.ang(e.c, CAD.Curves.ePt(e, e.t2));
    for (const k of ['maj', 'ratio', 't1', 't2']) delete e[k]; Object.assign(e, { type: arc ? 'arc' : 'circle', r }); if (arc) { e.a1 = G.normAng(A); e.a2 = G.normAng(B); } return true;
  };
  /** Mặt toạ độ khối của phiên sửa: bản vẽ giả chỉ gồm các đối tượng có ràng buộc và các đối tượng ids; null: không cần. Hình đổi ở đây về bản vẽ khi gọi put() */
  function sideOf(doc, ids) {
    if (!live(doc)) return null; const ed = doc.edit, inv = CAD.Blocks.minv(ed.m); if (!inv) return null; const O = offCons(doc), cons = O ? O.cons : [], need = idsOf(cons); for (const id of ids || []) need.add(id);
    const s = Object.create(doc), out = new Set(ed.others), T = new Set(); s._side = true; s._ixs = null; s.layouts = []; s.model = []; s.index = new Map(); s.cons = cons.length ? cons : undefined; s.m = ed.m; s.inv = inv; s.lost = (ed.off || []).length - cons.length; // lost: ràng buộc có đối tượng đã xoá
    for (const id of need) { const e = out.has(id) ? null : (O && O.ents.get(id)) || (doc.index.get(id) && moved(doc.index.get(id), inv, true)); if (e) { s.model.push(e); s.index.set(id, e); } }
    s.isEditable = (e) => { const r = doc.index.get(e.id); return !!r && doc.isEditable(r); }; s.touch = (e) => { T.add(e.id); };
    s.put = () => {
      for (const id of T) { const e = doc.index.get(id), n = e && s.index.get(id); if (!n) continue; const w = moved(n, ed.m); doc.touch(e); for (const k of Object.keys(e)) if (!(k in w)) delete e[k]; Object.assign(e, w); }
      const L = s.cons || []; if (!s.lost && (L === cons || (!L.length && !cons.length))) return; const to = new Map(); for (const id of idsOf(L)) { const e = doc.index.get(id); if (e) to.set(id, e.bk); } const K = remap(L, to); if (K.length) ed.off = K; else delete ed.off;
    };
    return s;
  }
  /** Chạy một việc trên ràng buộc của khối ở toạ độ khối rồi đưa kết quả về bản vẽ */
  const onSide = (doc, ids, fn) => { if (ids) CAD.Blocks.ensureKeys(CAD.Blocks.refWorking(doc)); const s = sideOf(doc, ids); if (!s) return null; const r = fn(s); s.put(); use(doc); return r; };
  /** Mọi ràng buộc nhìn từ bản vẽ (để chép, tạo khối): của bản vẽ và những cái của khối đang sửa còn đúng ở toạ độ bản vẽ */
  function worldCons(doc) {
    const O = live(doc) && offCons(doc); if (!O) return doc.cons || []; const L = transformCons(O.cons, O.m); return [...(doc.cons || []), ...settle(L, finder(doc, idsOf(L)), true)];
  }
  function before(doc) {
    const w = before0(doc), s = sideOf(doc), q = s && before0(s); if (s) use(doc); return q ? Object.assign(w || { snap: new Map(), sig: new Map(), nest: new Map() }, { side: q }) : w;
  }
  function before0(doc) {
    if (!doc.cons || !doc.cons.length) return null; const ids = idsOf(doc.cons), m = finder(doc, ids), snap = new Map(), sig = new Map(), nest = new Map();
    for (const [id, e] of m) { snap.set(id, varsOf(e)); sig.set(id, shapeSig(e)); if (e.type === 'insert') nest.set(id, nestSig(e)); } return { snap, sig, nest };
  }
  // Các lệnh cắt nét: đầu nét dời theo ý người dùng → bỏ ràng buộc điểm ở đầu đó thay vì kéo đối tượng khác theo
  const CUTS = new Set(['TRIM', 'EXTEND', 'BREAK', 'FILLET', 'CHAMFER', 'JOIN', 'LENGTHEN']);
  /** Sau lệnh sửa: bỏ ràng buộc của đối tượng đã xoá, giải lại. Trả về { moved, dropped, failed } */
  function after(doc, snap, label) {
    let R = after0(doc, snap, label); if (snap && snap.side && live(doc)) { const Q = onSide(doc, null, (s) => { for (const e of s.model) if (/^(circle|arc)$/.test(snap.side.sig.get(e.id)) && reround(e, snap.side.snap.get(e.id))) s.touch(e); const q = after0(s, snap.side, label) || { moved: 0, dropped: 0, failed: 0 }; q.dropped += s.lost; return q; }); R = R && Q ? { moved: R.moved + Q.moved, dropped: R.dropped + Q.dropped, failed: R.failed + Q.failed } : Q || R; } if (doc.cp && !doc.edit) { const h = { cp: doc.cp }; pruneVars(h, doc.cons, true); if (h.cp) doc.cp = h.cp; else delete doc.cp; } return R; // tham số của kích thước đã xoá
  }
  function after0(doc, snap, label) {
    if (!doc.cons || !doc.cons.length) return null; const R = { moved: 0, dropped: 0, failed: 0 }; const n0 = doc.cons.length;
    const ents = finder(doc, idsOf(doc.cons)); const sig = snap && snap.sig;
    let L = doc.cons.filter((c) => c.r.every(([id, s]) => { const e = ents.get(id); return e && hasPart(e, s) && !(sig && sig.has(id) && sig.get(id) !== shapeSig(e)); }));
    if (snap && CUTS.has(label)) L = L.filter((c) => !c.r.some((r) => isPart(r[1]) && snap.snap.has(r[0]) && changedVars(ents.get(r[0]), varsOf(ents.get(r[0])), snap.snap.get(r[0])).size) || errOf([c], ents, snap.snap)[0] < 1e-9);
    R.dropped = n0 - L.length; if (R.dropped) { if (L.length) doc.cons = L; else delete doc.cons; }
    if (!snap || !L.length) return R;
    const ref = new Map([...snap.snap].filter(([id]) => ents.has(id) && sig.get(id) === shapeSig(ents.get(id))));
    const more = new Set([...snap.nest].filter(([id, s]) => ref.has(id) && nestSig(ents.get(id)) !== s).map((q) => q[0]));
    const { out, bad } = solveEdit(L, ents, ref, lockedFn(doc), more);
    for (const [id, v] of out) { const e = ents.get(id); doc.touch(e); apply(e, v); R.moved++; }
    for (const cs of bad) {
      if ([...more].some((id) => cs.some((c) => c.r.some((r) => r[0] === id)))) { const no = new Set(cs.filter((c) => c.r.some((r) => more.has(r[0]) && r[1][0] === 'n'))); if (no.size) { R.dropped += no.size; setCons(doc, doc.cons.filter((c) => !no.has(c))); continue; } } // hình trong khối đổi khiến ràng buộc không còn đúng
      R.failed++; for (const id of idsOf(cs)) if (ref.has(id)) { const e = ents.get(id); doc.touch(e); apply(e, ref.get(id)); } } // không giải được: trả về hình trước khi sửa
    return R;
  }
  /** Xem trước khi kéo grip: e1 là bản sao đã kéo của đối tượng id → các đối tượng (bản sao) sẽ đổi */
  function preview(doc, e0, e1) {
    const s = sideOf(doc); if (s) { const a = s.index.get(e0.id), b = a && moved(e1, s.inv, true); if (a && (a.type === 'circle' || a.type === 'arc')) reround(b, varsOf(a)); const L = a && preview(s, a, b); use(doc); return !L ? [e1] : L.map((e) => (e === a ? e0 : moved(e, s.m))); }
    if (!doc.cons) return [e1]; const gs = groups(doc.cons, [e0.id]); if (!gs.length || gs[0].length > 110) return [e1]; const cs = gs[0];
    const ents = finder(doc, idsOf(cs)), ref = new Map([...ents].map(([id, e]) => [id, varsOf(e)])); ents.set(e0.id, e1);
    const { out, bad } = solveEdit(cs, ents, ref, lockedFn(doc)); if (bad.length) return [e0]; const L = [];
    if (!out.has(e0.id)) L.push(e1); for (const [id, v] of out) L.push(apply(CAD.E.clone(ents.get(id)), v)); return L;
  }
  const sameRef = (a, b) => a[0] === b[0] && a[1] === b[1];
  /** Hình khởi đầu cho làm trơn: nét mv (1: nét thứ hai, 0: spline) dời và xoay tới chỗ nối, đỉnh điều khiển thứ ba của spline dời ngang để cùng độ cong */
  function smoothSeed(c, T, ents, mv) { // T: hai đầu nét (hướng vào, độ cong), tỉ lệ
    const [r0, r1] = c.r, a = T.subarray(0, 3), b = T.subarray(3, 6), sc = T[6], M = CAD.M, m2 = new Map(ents), fix = mv ? r0 : r1, go = mv ? r1 : r0, J = partPos(ents.get(fix[0]), fix[1]), Q = partPos(ents.get(go[0]), go[1]), f = mv ? a : b, g = mv ? b : a;
    m2.set(go[0], CAD.E.transform(CAD.E.clone(ents.get(go[0])), M.mul(M.translate(J.x, J.y), M.mul(M.rotate({ x: 0, y: 0 }, Math.atan2(-f[1], -f[0]) - Math.atan2(g[1], g[0])), M.translate(-Q.x, -Q.y)))));
    const s = CAD.E.clone(m2.get(r0[0])), C = s.ctrl, n = C.length, end = r0[1] === 'b'; if (n < 3 || s.deg < 2) return m2; const p = end ? C[n - 1] : C[0], q = end ? C[n - 2] : C[1], i = end ? n - 3 : 2, N = G.norm(G.perp(G.sub(q, p))), o = C[i], k = (h) => { C[i] = { x: o.x + N.x * h, y: o.y + N.y * h }; const [d1, d2] = splineEnd(s, C.map((w) => [w.x, w.y]), end ? 1 : 0); return (end ? -1 : 1) * (d1[0] * d2[1] - d1[1] * d2[0]) / Math.hypot(d1[0], d1[1]) ** 3; };
    const h = sc, k0 = k(0), k1 = k(h); if (Math.abs(k1 - k0) < 1e-300) return m2; k((-b[2] / sc - k0) / (k1 - k0) * h); delete s.fit; m2.set(r0[0], s); return m2;
  }
  /** Thêm ràng buộc và giải. o.hold: số tham chiếu đầu được giữ yên (mặc định 1). Trả về null (được) hoặc chuỗi lỗi; hình chỉ đổi khi được */
  function add(doc, c, o = {}) {
    if (doc.edit && doc.edit.kind === 'REFEDIT') { const out = new Set(doc.edit.others); if (c.r.some((r) => out.has(r[0]))) return 'Chỉ đặt được ràng buộc giữa các đối tượng của khối đang sửa.'; }
    if (live(doc)) return onSide(doc, idsOf([c]), (s) => add(s, transformCons([c], s.inv)[0], o));
    const cons = [...(doc.cons || []), c]; const cs = groups(cons, [c.r[0][0]])[0]; const ents = finder(doc, idsOf(cs));
    if (c.r.some((r, i) => c.r.some((q, j) => j > i && sameRef(r, q))) || !c.r.every((r) => hasPart(ents.get(r[0]), r[1]))) return 'Hãy chọn các phần khác nhau của hình.';
    const lk = lockedFn(doc), last = c.r[c.k === 'sym' ? 1 : c.r.length - 1][0], hold = new Set((c.k === 'sym' ? [c.r[0], c.r[2]] : c.r.slice(0, c.r.length > 1 ? 1 : 0)).map((r) => r[0]));
    const own = c.r.length === 1 && c.k !== 'fix' ? c.r[0] : null; // ngang/đứng một nét: xoay quanh điểm đầu
    const cls = (id, i, e) => (lk(e) ? 0 : own && id === own[0] && (e.type === 'insert' ? i < 2 : i >> 1 === (e.type === 'pline' ? +own[1].slice(1) : 0)) ? 1 : hold.has(id) && id !== last ? 1 : 2); // 0 khoá, 1 giữ yên, 2 tự do
    const seeds = []; if (c.k === 'smo') { const T = solver(7, cs, ents).R; for (const mv of [1, 0]) seeds.push(smoothSeed(c, T, ents, mv)); }
    const S = solver(2, cs, ents, { locked: lk, tail: (ids, len) => [ids.indexOf(last), ...ids.flatMap((id, k) => Array.from({ length: len[k] }, (_, i) => cls(id, i, ents.get(id)))), seeds.length, ...seeds.flatMap((m) => ids.flatMap((id) => varsOf(m.get(id))))] });
    if (S.R[0] === 1) return 'Không thêm được: ràng buộc mâu thuẫn với các ràng buộc đang có hoặc đối tượng bị khoá.'; if (S.R[0] === 2) return 'Không cần thêm: các ràng buộc đang có đã bảo đảm điều này.';
    for (const [id, v] of S.read(1, new Map())) { const e = ents.get(id); doc.touch(e); apply(e, v); }
    doc.cons = cons; return null;
  }
  /** Số bậc tự do còn lại của nhóm chứa đối tượng id (null: không có ràng buộc) */
  function dof(doc, id) {
    { const s = sideOf(doc); if (s && s.index.has(id)) { const n = dof(s, id); use(doc); return n; } }
    const cs = doc.cons && groups(doc.cons, [id])[0]; if (!cs) return null; const [n, k] = solver(3, cs, finder(doc, idsOf(cs))).R; return n - k;
  }

  /* ---------- Ràng buộc trong định nghĩa khối: blk.cons, tham chiếu bằng khoá bk của đối tượng ---------- */
  /** Ngang/đứng theo hệ trục xoay góc a (rad): đưa về (−π/2, π/2), bội của 90° thì đổi ngang ↔ đứng */
  const withAngle = (c, a) => {
    const n = Object.assign({}, c); delete n.a; a -= Math.PI * Math.round(a / Math.PI); if (Math.abs(a) > Math.PI / 2 - 1e-9) { n.k = c.k === 'hor' ? 'ver' : 'hor'; a = 0; }
    if (Math.abs(a) > 1e-9) n.a = a; return n;
  };
  /** Ràng buộc sau phép biến hình m của mọi đối tượng (chỉ ngang/đứng mang phương riêng) */
  const transformCons = (cons, m) => cons.map((c) => {
    if (isDim(c)) {
      const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); if (c.k === 'an') return m[0] * m[3] - m[1] * m[2] < 0 ? Object.assign({}, c, { s: -c.s }) : c; const n = Object.assign({}, c, { v: c.v * k }); if (c.tp) n.tp = [m[0] * c.tp[0] + m[2] * c.tp[1], m[1] * c.tp[0] + m[3] * c.tp[1]]; if (c.k !== 'dh' && c.k !== 'dv') return n;
      const q = c.k === 'dv' ? Math.PI / 2 : 0, t = (c.a || 0) + q, x = Math.cos(t), y = Math.sin(t), g = Math.atan2(m[1] * x + m[3] * y, m[0] * x + m[2] * y) - q; delete n.a; const h = g - Math.PI * Math.round(g / Math.PI); if (Math.abs(h) > 1e-9) n.a = h; return n;
    }
    if (c.k !== 'hor' && c.k !== 'ver') return c; const q = (c.k === 'ver' ? Math.PI / 2 : 0), t = (c.a || 0) + q, x = Math.cos(t), y = Math.sin(t); return withAngle(c, Math.atan2(m[1] * x + m[3] * y, m[0] * x + m[2] * y) - q);
  });
  /** Đổi tham chiếu (id ↔ bk) theo to: Map; ràng buộc có đối tượng ngoài bảng bị bỏ */
  const remap = (cons, to) => { const L = []; for (const c of cons || []) if (c.r.every((r) => to.has(r[0]))) L.push(Object.assign({}, c, { r: c.r.map((r) => [to.get(r[0]), r[1]]) })); return L; };
  /** Bảng khoá bk → đối tượng của một định nghĩa (khoá trùng: bỏ) */
  const keyMap = (ents) => { const m = new Map(), dup = new Set(); for (const e of ents) if (e.bk) { if (m.has(e.bk)) dup.add(e.bk); m.set(e.bk, e); } for (const k of dup) m.delete(k); return m; };
  /** Đối tượng của khối kèm đường phụ ẩn (blk.cg: hình dựng chỉ để ràng buộc, không vẽ) */
  const allEnts = (blk, list) => (blk.cg && blk.cg.length ? (list || blk.ents).concat(blk.cg) : list || blk.ents);
  /** Chỉ giữ ràng buộc còn nghĩa (đối tượng và phần còn đó); fit: và đang được thoả */
  const settle = (cons, ents, fit) => (cons || []).filter((c) => c.r.every((r) => hasPart(ents.get(r[0]), r[1])) && (!fit || errOf([c], ents)[0] < 1e-6));
  /** Đặt danh sách ràng buộc của bản vẽ hoặc khối (rỗng: xoá) */
  const setCons = (o, L) => { if (L && L.length) o.cons = L; else delete o.cons; return o; };

  /* ---------- Biến và biểu thức (Parameters Manager) ---------- */
  const FN = { sin: (x) => Math.sin(x * Math.PI / 180), cos: (x) => Math.cos(x * Math.PI / 180), tan: (x) => Math.tan(x * Math.PI / 180), asin: (x) => Math.asin(x) * 180 / Math.PI, acos: (x) => Math.acos(x) * 180 / Math.PI, atan: (x) => Math.atan(x) * 180 / Math.PI, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp, exp10: (x) => 10 ** x, round: Math.round, trunc: Math.trunc, floor: Math.floor, ceil: Math.ceil, sqr: (x) => x * x, sign: Math.sign, max: Math.max, min: Math.min, r2d: (x) => x * 180 / Math.PI, d2r: (x) => x * Math.PI / 180 };
  /** Tính biểu thức như AutoCAD (góc theo độ, tên không phân biệt hoa thường). get(TÊN) → số | null. Sai cú pháp hoặc thiếu biến: null */
  function evalExpr(s, get) {
    const T = String(s).match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[\p{L}_][\p{L}\p{N}_]*|\*\*|[-+*/^(),]|\S/giu) || []; let i = 0; const bad = () => { throw new Error('biểu thức'); };
    const add = () => { let v = mul(); while (T[i] === '+' || T[i] === '-') v = T[i++] === '+' ? v + mul() : v - mul(); return v; };
    const mul = () => { let v = una(); while (T[i] === '*' || T[i] === '/') v = T[i++] === '*' ? v * una() : v / una(); return v; };
    const una = () => (T[i] === '-' ? (i++, -una()) : T[i] === '+' ? (i++, una()) : pow());
    const pow = () => { const v = atom(); if (T[i] === '^' || T[i] === '**') { i++; return v ** una(); } return v; };
    const atom = () => {
      const t = T[i++]; if (t == null) bad(); if (t === '(') { const v = add(); if (T[i++] !== ')') bad(); return v; } if (/^[\d.]/.test(t)) return +t; if (!/^[\p{L}_]/u.test(t)) bad();
      if (T[i] === '(') { i++; const f = Object.prototype.hasOwnProperty.call(FN, t.toLowerCase()) && FN[t.toLowerCase()]; const a = [add()]; while (T[i] === ',') { i++; a.push(add()); } if (T[i++] !== ')' || !f) bad(); return f(...a); }
      const v = get(t.toUpperCase()); if (typeof v === 'number') return v; return t.toLowerCase() === 'pi' ? Math.PI : t.toLowerCase() === 'e' ? Math.E : bad();
    };
    try { const v = add(); return i === T.length && isFinite(v) ? v : null; } catch (e) { return null; }
  }
  /** Giá trị mọi biến khi đặt set = { tên: giá trị }: Map(TÊN → số | chữ), null: có biểu thức không tính được hoặc vòng lặp */
  function varValues(cp, set) {
    const by = new Map(cp.vars.map((q) => [q.n.toUpperCase(), q])), ov = new Map(Object.entries(set || {}).map(([k, v]) => [k.toUpperCase(), v])), out = new Map(), busy = new Set();
    const get = (n) => {
      if (out.has(n)) return out.get(n); const q = by.get(n); if (!q || busy.has(n)) return null; busy.add(n);
      const v = ov.has(n) ? ov.get(n) : q.t === 'text' || !q.x || /^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(q.x) ? q.v : evalExpr(q.x, get); busy.delete(n); if (v != null) out.set(n, v); return v;
    };
    for (const n of by.keys()) if (get(n) == null) return null; return out;
  }
  /** Ràng buộc với giá trị kích thước lấy từ các biến */
  const withValues = (cons, vals) => cons.map((c) => { const v = isDim(c) && c.n != null && vals.get(c.n.toUpperCase()); return typeof v === 'number' && v !== c.v ? Object.assign({}, c, { v }) : c; });
  /** Giải hình theo giá trị kích thước mới. ents: khoá → đối tượng. Trả về Map(khoá → biến mới), null: không giải được */
  function solveDims(cons, ents, locked) {
    const out = new Map();
    for (const cs of groups(cons, idsOf(cons))) {
      const bad = cs.some((c) => isDim(c) && !(c.k === 'an' || c.v > 0 || ((c.k === 'dh' || c.k === 'dv') && c.v === 0))), S = solver(6, cs, ents, { locked, tail: () => [bad ? 1 : 0] });
      if (S.R[0] === 2) return null; if (S.R[0] === 1) S.read(1, out);
    }
    return out;
  }
  /** Biến của khối cùng tham số người dùng (blk.dyn.user) */
  const allVars = (D) => ({ vars: [...D.cp.vars, ...(D.user || []).filter((u) => !D.cp.vars.some((q) => q.n.toUpperCase() === u.name.toUpperCase())).map((u) => ({ n: u.name, x: '', v: u.t === 'ang' && typeof u.v === 'number' ? u.v * 180 / Math.PI : u.v, t: u.t }))] });
  const memo = new WeakMap(); // blk.cons → Map(giá trị + hình → nghiệm)
  const cached = (cons, key, f) => { let m = memo.get(cons); if (!m) memo.set(cons, (m = new Map())); if (m.has(key)) return m.get(key); const v = f(); if (m.size > 300) m.clear(); m.set(key, v); return v; };
  const varKey = (ents, cons) => [...idsOf(cons)].map((k) => { const e = ents.get(k); return k + shapeSig(e) + varsOf(e).join(); }).join(';');
  const put = (list, ents, out) => list.map((e) => (e.bk && out.has(e.bk) && ents.get(e.bk) === e ? apply(CAD.E.clone(e), out.get(e.bk)) : e));
  /** Hình của định nghĩa khối với các giá trị set (kích thước của tham chiếu). Trả về danh sách đối tượng, null: không giải được */
  function solveBlock(blk, set, full) { // full: trả về cả đường phụ ẩn (nằm cuối)
    const D = blk.dyn; if (!D || !D.cp || (!blk.cons && !drives(D.cp))) return null; if (!blk.cons) return full ? allEnts(blk) : blk.ents; const vals = varValues(allVars(D), set); if (!vals) return null; const src = full ? allEnts(blk) : blk.ents, ents = keyMap(allEnts(blk)), cons = withValues(settle(blk.cons, ents), vals); if (!cons.length) return src;
    const out = cached(blk.cons, 'S' + cons.map((c) => c.v).join() + '|' + varKey(ents, cons), () => solveDims(cons, ents)); return out ? (out.size ? put(src, ents, out) : src) : null;
  }
  /** Đường phụ ẩn của khối ở tham chiếu có các giá trị set */
  const cgOf = (blk, set) => { if (!blk.cg || !blk.cg.length) return []; const L = solveBlock(blk, set, true); return L ? L.slice(blk.ents.length) : blk.cg; };
  /** Khối động có ràng buộc hình học: đối tượng bị hành động đổi (list so với base) kéo các đối tượng còn lại theo. Trả về list mới */
  function follow(blk, list, from) {
    const base = keyMap(allEnts(blk, from)), now = keyMap(allEnts(blk, list)), ref = new Map(), moved = new Set(); if (!blk.cons || list === from) return list;
    for (const [k, e] of now) { const o = base.get(k); if (!o || !TYPES.includes(e.type) || shapeSig(o) !== shapeSig(e)) continue; const a = varsOf(o); ref.set(k, a); if (varsOf(e).some((v, i) => Math.abs(v - a[i]) > 1e-9 * Math.max(1, Math.abs(a[i])))) moved.add(k); }
    if (!moved.size) return list; const cons = settle(blk.cons, now).filter((c) => !isDim(c) && c.r.every((r) => ref.has(r[0])) && c.r.some((r) => !moved.has(r[0]))); if (!cons.length) return list; // cả hai cùng bị hành động đổi: hành động quyết định
    const out = cached(blk.cons, 'F' + [...moved].join() + '|' + varKey(base, cons) + '|' + varKey(now, cons), () => solveEdit(cons, now, ref, (e) => moved.has(e.bk)).out); return out.size ? put(list, now, out) : list;
  }

  /* ---------- Đặt ràng buộc kích thước: trên bản vẽ (doc.cp) hoặc trong Block Editor (doc.edit.dyn.cp) ---------- */
  const cpOf = (doc) => { const ed = doc.edit; if (!ed) return doc.cp || { vars: [] }; if (ed.kind !== 'BEDIT') return null; const D = ed.dyn || (ed.dyn = {}); return D.cp || (D.cp = { vars: [] }); };
  const dynOf = (doc) => (doc.edit ? doc.edit.dyn : { cp: cpOf(doc) }), setDyn = (doc, D) => { if (doc.edit) doc.edit.dyn = D; else if (D.cp.vars.length) doc.cp = D.cp; else delete doc.cp; };
  const NOCP = 'Đang sửa khối tại chỗ (REFEDIT): hãy đặt ràng buộc kích thước trong Block Editor (BEDIT).';
  const nameOk = (s) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(s) && !Object.prototype.hasOwnProperty.call(FN, s.toLowerCase()) && !/^(pi|e)$/i.test(s);
  /** Giá trị đo trên hình của một kích thước */
  function measure(c, ents) {
    const [, f, sc] = errOf([Object.assign({}, c, { v: 0 })], ents); if (c.k !== 'an') return Math.abs(f) * sc * (c.k === 'dd' ? 2 : 1); const w = c.s * f * 180 / Math.PI; return ((w % 360) + 360) % 360;
  }
  /** Đặt lại danh sách biến + ràng buộc đang sửa rồi giải. Trả về null hoặc chuỗi lỗi (khi lỗi: không đổi gì) */
  function applyVars(doc, vars, cons, table) {
    const cp = cpOf(doc); if (!cp) return NOCP; const D = Object.assign({}, dynOf(doc), { cp: Object.assign({}, cp, { vars }, table ? { table } : {}) });
    const vals = varValues(allVars(D)); if (!vals) return 'Biểu thức sai, thiếu biến hoặc các biến gọi vòng lẫn nhau.'; const L = withValues(cons, vals), ents = finder(doc, idsOf(L)); if (L.some((c) => isDim(c) && c.n != null && typeof vals.get(c.n.toUpperCase()) !== 'number')) return 'Giá trị kích thước phải là số.';
    const out = solveDims(L, ents, lockedFn(doc)); if (!out) return 'Không giải được với giá trị này: các ràng buộc mâu thuẫn hoặc đối tượng bị khoá.';
    for (const [id, v] of out) { const e = ents.get(id); doc.touch(e); apply(e, v); }
    D.cp.vars = vars.map((q) => { const v = vals.get(q.n.toUpperCase()); return v === q.v ? q : Object.assign({}, q, { v }); }); setDyn(doc, D); setCons(doc, L); return null;
  }
  /** Thêm kích thước c = { k, r, a?, s?, h? }; o: { n: tên, x: biểu thức, show: hiện ở tham chiếu } */
  function addDim(doc, c, o = {}) {
    const cp = cpOf(doc); if (!cp) return NOCP; const ents = finder(doc, idsOf([c, ...(doc.cons || [])]));
    if (c.r.length > 1 && sameRef(c.r[0], c.r[1])) return 'Hãy chọn các phần khác nhau của hình.'; const m = measure(c, ents); if (!(m > 1e-9)) return 'Kích thước bằng 0: hãy chọn hai điểm khác nhau.';
    const n = o.n || freeName(doc, c.k); const all = allVars(Object.assign({}, dynOf(doc), { cp })).vars; if (!nameOk(n)) return 'Tên tham số phải bắt đầu bằng chữ cái, chỉ gồm chữ, số và dấu _.'; if (all.some((q) => q.n.toUpperCase() === n.toUpperCase())) return 'Tên tham số đã có.';
    const cur = Object.assign({}, c, { n, v: m }), L = [...(doc.cons || []), cur], [, k, k0] = solver(3, groups(L, [c.r[0][0]])[0], ents).R; // hạng khi có và khi chưa có kích thước này
    if (k <= k0) return 'Không cần thêm: các ràng buộc đang có đã xác định kích thước này.';
    const x = o.x == null || o.x === '' ? '' : String(o.x).trim(), num = x !== '' && isFinite(+x); const q = { n, x: num ? '' : x, v: num ? +x : m }; if (c.k === 'an') q.t = 'ang'; if (o.show !== false && doc.edit) { q.id = freeId(cp); q.g = 2; } return applyVars(doc, [...cp.vars, q], L);
  }
  /* ---------- Đổi qua lại: kích thước thường ↔ ràng buộc kích thước (DCCONVERT) ---------- */
  /** Kích thước thường e → ràng buộc { k, r, … } nối đúng vào hình nó đang đo; null: không bám vào đối tượng nào ràng buộc được */
  function fromDim(doc, e) {
    const L = doc.entities.filter((x) => x !== e && TYPES.includes(x.type) && x.type !== 'dim' && doc.isEditable(x)); use(doc);
    const refs = L.filter((x) => x.type === 'insert');
    const near = (p) => { // trùng nhau thì ưu tiên hình ngoài khối, rồi điểm chèn, rồi hình trong khối
      const t = 1e-6 * Math.max(1, Math.abs(p.x), Math.abs(p.y)); let b = null, bd = t; const at = (q, r, w) => { const d = G.dist(p, q) + w * t; if (d < bd) { bd = d; b = r; } };
      for (const x of L) { if (x.type === 'insert') { at(x.p, [x.id, 'i'], 1e-3); continue; } const r = pointRef(x, p), q = r && partPos(x, r[1]); if (q) at(q, r, x.type === 'text' ? 1e-3 : 0); } for (const x of refs) for (const [q, s, w] of nestParts(x).pts) at(q, [x.id, s], w); return b;
    };
    const val = CAD.E.dimValue(e), chk = (c) => { if (!c || c.r.some((r) => !r) || (c.r.length > 1 && sameRef(c.r[0], c.r[1]))) return null; const m = measure(c, finder(doc, idsOf([c]))); return Math.abs(m - val) <= 1e-6 * Math.max(1, val) ? c : null; };
    if (e.dt === 'linear' || e.dt === 'aligned') {
      const r = [near(e.p1), near(e.p2)]; if (e.dt === 'aligned') return chk({ k: 'da', r }); let a = e.rot || 0; a -= Math.PI * Math.round(a / Math.PI); const v = Math.abs(a) > Math.PI / 4 + 1e-9; if (v) a -= Math.sign(a) * Math.PI / 2; return chk(Object.assign({ k: v ? 'dv' : 'dh', r }, Math.abs(a) > 1e-9 ? { a } : {}));
    }
    if (e.dt === 'radius' || e.dt === 'diameter') { const t = 1e-6 * Math.max(1, e.r, Math.abs(e.c.x), Math.abs(e.c.y)), same = (q) => Math.abs(q.r - e.r) <= t && G.dist(q.c, e.c) <= t, x = L.find((q) => (q.type === 'circle' || q.type === 'arc') && same(q)); let r = x && [x.id, 'c']; if (!r) for (const z of refs) { const q = nestParts(z).arcs.find(([w]) => same(w)); if (q) { r = [z.id, q[1]]; break; } } return r ? chk({ k: e.dt === 'radius' ? 'dr' : 'dd', r: [r] }) : null; }
    if (e.dt === 'angular') { // hai cạnh thẳng đi qua đỉnh, đúng phương của hai cạnh góc
      const t = 1e-6 * Math.max(1, e.r, Math.abs(e.c.x), Math.abs(e.c.y)), S = []; for (const x of L) if (x.type === 'line') S.push([[x.p1, x.p2], [x.id, 'c']]); else if (x.type === 'pline') x.pts.forEach((_, i) => { if (straight(x, i)) S.push([segOf(x, 's' + i), [x.id, 's' + i]]); }); for (const x of refs) for (const [g, s] of nestParts(x).segs) S.push([g, [x.id, s]]); // hình trong khối xếp sau: trùng nhau thì lấy hình ngoài
      const ray = (a, q) => {
        const p = q || G.polar(e.c, a, e.r); let b = null, bd = Infinity;
        for (const [[A, B], r] of S) { const l = G.dist(A, B); if (!(l > 1e-9)) continue; const u = G.mul(G.sub(B, A), 1 / l), w = G.sub(e.c, A); if (Math.abs(u.x * w.y - u.y * w.x) > t || Math.abs(Math.sin(G.ang(A, B) - a)) > 1e-6) continue; const d = G.dist(G.closestOnSeg(p, A, B).pt, p); if (d < bd - t * 1e-3) { bd = d; b = { r, u }; } }
        return b && Object.assign(b, { f: G.dot(b.u, G.polar({ x: 0, y: 0 }, a, 1)) < 0 }); };
      const A = ray(e.a1, e.q1), B = ray(e.a2, e.q2); if (!A || !B) return null; const cr = A.u.x * B.u.y - A.u.y * B.u.x, opp = A.f !== B.f, th = Math.atan2(cr, G.dot(A.u, B.u)); return chk(Object.assign({ k: 'an', r: [A.r, B.r], s: (th > 0) !== opp ? 1 : -1 }, opp ? { h: 1 } : {}));
    }
    return null;
  }
  /** Các kích thước ids thành ràng buộc. Trả về { ok, bad: số không đổi được, why: lý do gặp đầu tiên } */
  function convertDims(doc, ids) {
    let ok = 0, bad = 0, why = null;
    for (const id of ids) {
      const e = doc.get(id); if (!e || e.type !== 'dim') continue; const c = fromDim(doc, e); if (!c) { bad++; why = why || 'Kích thước không bám vào điểm, cạnh của đối tượng nào.'; continue; }
      const ents = finder(doc, idsOf([c])), hs = (doc.dimStyle.dimtxt || 2.5) * (doc.dimStyle.dimscale || 1), pl = dimPlace(c, ents, hs); if (pl) { const st = CAD.E.dimSt(doc, e), p = e.dt === 'linear' || e.dt === 'aligned' ? CAD.E.dimTextMid(e, st) && e.p3 && G.add(e.p3, G.mul(pl.u, G.dot(G.sub(CAD.E.dimTextMid(e, st), e.p3), pl.u))) : CAD.E.dimTextMid(e, st); if (p) { const o = G.sub(p, pl.m); c.tp = [o.x, o.y]; } }
      const er = addDim(doc, c, {}); if (er) { bad++; why = why || (c.r.every((r) => r[0] === c.r[0][0]) && c.r.some((r) => r[1][0] === 'n') ? 'Kích thước chỉ đo hình bên trong một khối: hãy đổi khi đang sửa khối (BEDIT).' : er); continue; } doc.remove([id]); ok++;
    }
    return { ok, bad, why };
  }
  /** Ràng buộc kích thước c → kích thước thường { type: 'dim', … }; null: hình không còn hợp lệ */
  function toDim(doc, c) {
    const ents = finder(doc, idsOf([c])), pl = dimPlace(c, ents, (doc.dimStyle.dimtxt || 2.5) * (doc.dimStyle.dimscale || 1)); if (!pl) return null; const [a, b, vx] = pl.ps, P = (p) => ({ x: p.x, y: p.y });
    if (c.k === 'dh' || c.k === 'dv') return { type: 'dim', dt: 'linear', p1: P(a), p2: P(b), p3: P(pl.l), rot: (c.a || 0) + (c.k === 'dv' ? Math.PI / 2 : 0) }; if (c.k === 'da') return { type: 'dim', dt: 'aligned', p1: P(a), p2: P(b), p3: P(pl.l) };
    if (c.k === 'dr' || c.k === 'dd') { const w = real(ents.get(c.r[0][0]), c.r[0][1])[0]; return { type: 'dim', dt: c.k === 'dr' ? 'radius' : 'diameter', c: P(w.c), r: w.r, tp: P(pl.t) }; }
    const [A, B] = c.r.map((r) => segOf(ents.get(r[0]), r[1])), far = ([p, q]) => (G.dist(vx, p) > G.dist(vx, q) ? p : q), am = G.ang(vx, pl.t), r = Math.max(1e-6, G.dist(vx, pl.t)); let best = null;
    const fa = far(A), fb = far(B), ba = G.ang(vx, fa), bb = G.ang(vx, fb);
    for (const i of [0, Math.PI]) for (const j of [0, Math.PI]) for (const [s, t] of [[ba + i, bb + j], [bb + j, ba + i]]) { const w = G.deg(G.sweep(s, t)), v = Math.min(Math.abs(w - c.v), Math.abs(360 - w - c.v)); if (Math.abs(w - c.v) > 1e-6) continue; const on = G.angOnArc(G.normAng(am), G.normAng(s), G.normAng(t)); if (!best || (on && !best.on)) best = { s, t, on, v }; }
    if (!best) return null; const on = (q, z) => Math.cos(G.ang(vx, q) - z) > 1 - 1e-9, q = (z) => (on(fa, z) ? P(fa) : on(fb, z) ? P(fb) : null); return { type: 'dim', dt: 'angular', c: P(vx), r, a1: G.normAng(best.s), a2: G.normAng(best.t), q1: q(best.s), q2: q(best.t) };
  }
  /** Các ràng buộc kích thước list thành kích thước thường, bỏ ràng buộc. Trả về số đã đổi */
  function dimsOut(doc, list) {
    let n = 0; for (const c of list) { const d = toDim(doc, c); if (!d) continue; doc.add(d); setCons(doc, (doc.cons || []).filter((x) => x !== c)); n++; }
    if (n) { const D = Object.assign({}, dynOf(doc)); pruneVars(D, doc.cons, true); if (doc.edit) doc.edit.dyn = D; else if (D.cp) doc.cp = D.cp; else delete doc.cp; } return n;
  }
  /* ---------- Lọc, nhóm trong bảng tham số ---------- */
  const words = (x) => (String(x == null ? '' : x).match(/[\p{L}_][\p{L}\p{N}_]*/gu) || []).map((s) => s.toUpperCase());
  const grpName = (s) => String(s == null ? '' : s).replace(/[\x00-\x1F]/g, ' ').trim().slice(0, 100);
  const fold = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toUpperCase(); // tìm không phân biệt hoa thường, dấu
  /** Các dòng cần hiện của bảng tham số. o.q: chữ cần tìm (mọi từ phải có trong tên, biểu thức, loại hoặc nhóm); o.f: 'dim' kích thước, 'user' người dùng, 'expr' có biểu thức, 'used' được biểu thức khác dùng, 'on' hiện ở tham chiếu;
   *  o.by: 'grp' theo nhóm, 'kind' theo loại. Dòng có fresh (vừa thêm) luôn hiện. Trả về [{ g: tên nhóm ('' = chưa có nhóm, null = không chia), rows }] */
  function paramView(rows, o = {}) {
    const q = fold(o.q).split(/\s+/).filter(Boolean), kind = o.kind || ((w) => w.k), used = new Set(); if (o.f === 'used') for (const w of rows) if (w.t !== 'text') for (const s of words(w.x)) if (s !== String(w.n).trim().toUpperCase()) used.add(s);
    const is = { dim: (w) => !w.user && w.t !== 'text', user: (w) => !!w.user || w.t === 'text', expr: (w) => w.t !== 'text' && !isFinite(+String(w.x).trim().replace(',', '.')), used: (w) => used.has(String(w.n).trim().toUpperCase()), on: (w) => !!w.on }[o.f];
    const L = rows.filter((w) => w.fresh || ((!is || is(w)) && (!q.length || ((s) => q.every((t) => s.includes(t)))(fold([w.n, w.x, kind(w), w.grp].join(' ')))))); if (!o.by) return L.length ? [{ g: null, rows: L }] : [];
    const m = new Map(); for (const w of L) { const g = o.by === 'kind' ? kind(w) : grpName(w.grp), k = g.toUpperCase(); if (!m.has(k)) m.set(k, { g, rows: [] }); m.get(k).rows.push(w); }
    return [...m.values()].sort((a, b) => (a.g ? 0 : 1) - (b.g ? 0 : 1) || a.g.localeCompare(b.g, 'vi', { numeric: true }));
  }
  /** Đặt cả danh sách tham số (bảng tham số): rows = [{ o: tên cũ hoặc null (tham số người dùng mới), n: tên, x: giá trị hoặc biểu thức, on: hiện ở tham chiếu }].
   *  grp: tên nhóm (trống = bỏ nhóm, undefined = giữ nguyên). Tham số không còn trong rows bị xoá cùng ràng buộc kích thước của nó. dry: chỉ kiểm. Trả về { err } hoặc { vals: Map(TÊN → giá trị) } */
  function setParams(doc, rows, dry) {
    const cp = cpOf(doc); if (!cp) return { err: NOCP }; const UP = (s) => String(s).toUpperCase(), old = new Map(cp.vars.map((q) => [UP(q.n), q])), seen = new Set((dynOf(doc).user || []).map((u) => UP(u.name)).filter((n) => !old.has(n))), ren = new Map();
    for (const w of rows) { const n = String(w.n || '').trim(); if (!nameOk(n)) return { err: 'Tên tham số phải bắt đầu bằng chữ cái, chỉ gồm chữ, số và dấu _.', at: w }; if (seen.has(UP(n))) return { err: 'Tên tham số đã có.', at: w }; seen.add(UP(n)); if (w.o != null && w.o !== n) ren.set(UP(w.o), n); }
    const sub = (x) => String(x).replace(/[\p{L}_][\p{L}\p{N}_]*/gu, (s) => ren.get(UP(s)) || s), num = (s) => /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s); let id = freeId(cp);
    const vars = []; for (const w of rows) {
      const q = w.o != null ? old.get(UP(w.o)) : null, z = q ? Object.assign({}, q) : { u: 1, x: '', v: 0 }, x = String(w.x == null ? '' : w.x).trim(); z.n = String(w.n).trim(); if (w.t === 'text' && !q) z.t = 'text';
      if (z.t === 'text') z.v = x; else { if (!x) return { err: 'Hãy nhập giá trị hoặc biểu thức.', at: w }; const keep = q && w.x0 === w.x; if (keep) z.x = q.x ? sub(q.x) : q.x; else if (num(x.replace(',', '.'))) { z.x = ''; z.v = +x.replace(',', '.'); } else z.x = q && w.x0 !== undefined ? sub(x) : x; }
      if (w.on !== undefined) { if (!w.on) delete z.id; else if (z.id == null) { z.id = id++; if (!z.u) z.g = 2; } } if (w.grp !== undefined) { const g = grpName(w.grp); if (g) z.grp = g; else delete z.grp; } vars.push(z);
    }
    const vals = varValues(allVars(Object.assign({}, dynOf(doc), { cp: { vars } }))); if (!vals) return { err: 'Biểu thức sai, thiếu biến hoặc các biến gọi vòng lẫn nhau.' };
    const cons = (doc.cons || []).filter((c) => !isDim(c) || rows.some((w) => w.o != null && UP(w.o) === UP(c.n))).map((c) => (isDim(c) && ren.has(UP(c.n)) ? Object.assign({}, c, { n: ren.get(UP(c.n)) }) : c));
    for (const c of cons) if (isDim(c)) { const v = vals.get(UP(c.n)); if (typeof v !== 'number') return { err: 'Giá trị kích thước phải là số.' }; if (c.k !== 'dh' && c.k !== 'dv' && !(v > 0)) return { err: 'Giá trị kích thước phải lớn hơn 0.' }; }
    if (dry) return { vals }; let tb = null; if (cp.table) { const left = new Set(vars.map((q) => q.n)), cols = cp.table.cols.map((c) => ren.get(UP(c)) || c); if (cols.some((c) => !CAD.Blocks.isAgCol(c) && !left.has(c))) return { err: 'Tham số đang dùng trong bảng thuộc tính của khối: hãy bỏ cột đó trước.' }; tb = Object.assign({}, cp.table, { cols }); }
    const er = applyVars(doc, vars, cons, tb); return er ? { err: er } : { vals };
  }
  const freeName = (doc, k) => { const cp = cpOf(doc), s = new Set((cp ? cp.vars : []).map((q) => q.n.toUpperCase())), p = { an: 'ang', dr: 'rad', dd: 'dia' }[k] || 'd'; let i = 1; while (s.has((p + i).toUpperCase())) i++; return p + i; };
  const freeId = (cp) => cp.vars.reduce((m, q) => Math.max(m, q.id || 0), 0) + 1;
  /** Nhận các ràng buộc L (đã theo id của bản vẽ) vào bản vẽ; mỗi kích thước có một biến mới mang giá trị số. keep: giữ tên nếu chưa dùng */
  function adopt(doc, L, keep) {
    const cp = cpOf(doc); if (!cp) L = L.filter((c) => !isDim(c)); if (!L.length) return 0; const D = dynOf(doc), used = new Set(cp ? allVars(Object.assign({}, D, { cp })).vars.map((q) => q.n.toUpperCase()) : []), vars = cp ? cp.vars.slice() : []; let id = cp ? freeId(cp) : 0;
    L = L.map((c) => {
      if (!isDim(c)) return c; const old = String(c.n || ''), src = cp.vars.find((q) => q.n.toUpperCase() === old.toUpperCase()); let n = old; if (!keep || !nameOk(old) || used.has(old.toUpperCase())) { const b = nameOk(old) ? old.replace(/\d+$/, '') : { an: 'ang', dr: 'rad', dd: 'dia' }[c.k] || 'd'; let i = 1; do n = b + i++; while (used.has(n.toUpperCase()) || !nameOk(n)); }
      used.add(n.toUpperCase()); const q = { n, x: '', v: c.v }; if (c.k === 'an') q.t = 'ang'; if (src && src.grp) q.grp = src.grp; if (doc.edit && src && src.id != null) { q.id = id++; q.g = 2; } vars.push(q); return Object.assign({}, c, { n });
    });
    if (vars.length) setDyn(doc, Object.assign({}, D, { cp: Object.assign({}, cp, { vars }) })); doc.cons = [...(doc.cons || []), ...L]; return L.length;
  }
  /** Chép ràng buộc nằm trọn trong các đối tượng vừa sao chép. to: id gốc → id bản sao, m: phép biến hình của bản sao; cons: danh sách nguồn (mặc định của bản vẽ) */
  function copy(doc, to, m, cons) {
    if (live(doc)) { const own = !cons, W = new Set(CAD.Blocks.refWorking(doc).map((e) => e.id)); if ([...to.values()].every((id) => W.has(id))) return onSide(doc, new Set(to.values()), (s) => { const { inv, m: w } = s, M = CAD.M, L = cons || s.cons || []; return copy(s, to, own ? M.mul(inv, M.mul(m || [1, 0, 0, 1, 0, 0], w)) : M.mul(inv, m || [1, 0, 0, 1, 0, 0]), L); }) || 0; }
    cons = cons || doc.cons; if (!cons || !cons.length || !to.size) return 0; const L = remap(cons, to); if (!L.length) return 0;
    const ents = finder(doc, idsOf(L)), G1 = settle(m ? transformCons(L, m) : L, ents, true).filter((c) => !(c.a && (c.k === 'hor' || c.k === 'ver') && !cons.some((q) => q.a))); return adopt(doc, G1); // bản sao xoay lệch: bỏ ngang/đứng
  }
  /** Định nghĩa khối vừa đổi: tham chiếu có ràng buộc tới hình bên trong đứng yên, đối tượng khác theo hình mới. Trả về số ràng buộc phải bỏ */
  function refresh(doc) {
    if (!doc.cons || doc.edit) return 0; const ents = finder(doc, idsOf(doc.cons)), n0 = doc.cons.length, more = new Set(doc.cons.flatMap((c) => c.r.filter((r) => r[1][0] === 'n').map((r) => r[0]))); if (!more.size) return 0;
    let L = settle(doc.cons, ents); const ref = new Map([...ents].map(([id, e]) => [id, varsOf(e)])), { out, bad } = solveEdit(L, ents, ref, lockedFn(doc), more); for (const [id, v] of out) { const e = ents.get(id); doc.touch(e); apply(e, v); }
    const no = new Set(bad.flat().filter((c) => c.r.some((r) => r[1][0] === 'n'))); L = L.filter((c) => !no.has(c)); setCons(doc, L); return n0 - L.length;
  }
  /** Tham số của các kích thước trong cons (kèm biến mà biểu thức cần) → { vars } | null; không hiện ở tham chiếu */
  const cpFor = (cp, cons) => { if (!cp || !(cons || []).some(isDim)) return null; const D = { cp: { vars: cp.vars.map((q) => { const z = Object.assign({}, q); delete z.id; delete z.g; return z; }) } }; pruneVars(D, cons); return D.cp || null; };
  /** Thêm tham số chữ (nhãn dòng của bảng thuộc tính). Trả về null hoặc chuỗi lỗi */
  function addText(doc, n, v) {
    const cp = cpOf(doc); if (!cp) return NOCP; if (!nameOk(n)) return 'Tên tham số phải bắt đầu bằng chữ cái, chỉ gồm chữ, số và dấu _.';
    if (allVars(Object.assign({}, dynOf(doc), { cp })).vars.some((q) => q.n.toUpperCase() === n.toUpperCase())) return 'Tên tham số đã có.'; return applyVars(doc, [...cp.vars, { n, x: '', v: String(v == null ? '' : v), t: 'text', u: 1, ...(doc.edit ? { id: freeId(cp) } : {}) }], doc.cons || []);
  }
  const NOTB = 'Bảng thuộc tính chỉ sửa khi đang sửa khối (BEDIT hoặc REFEDIT).';
  /** Kiểm bảng thuộc tính của khối đang sửa. Trả về { err } hoặc { table, bad: số thứ tự các dòng không giải được } */
  function checkTable(doc, T) {
    const cp = doc.edit && cpOf(doc); if (!cp) return { err: NOTB }; const TD = doc.edit.dyn, cols = [], vars = cp.vars;
    const B = CAD.Blocks, ag = B.agCols(TD), hb = { dyn: TD };
    for (const n of T.cols) { const N = String(n).toUpperCase(), g = vars.some((x) => x.n.toUpperCase() === N) ? null : ag.find((k) => k.toUpperCase() === N) || ag.find((k) => B.colName(hb, k).toUpperCase() === N), q = g ? cols.find((x) => x.n === g) || { n: g } : vars.find((x) => x.n.toUpperCase() === N); if (!q) return { err: 'Bảng có cột không phải tham số của khối.' }; if (q.x && !isFinite(+q.x)) return { err: 'Tham số có biểu thức không đặt vào bảng được.' }; if (cols.includes(q)) return { err: 'Bảng có hai cột trùng nhau.' }; cols.push(q); }
    if (!cols.length || !T.rows.length) return { err: 'Bảng cần ít nhất một cột và một dòng.' }; if (cols.every((q) => B.isAgCol(q.n))) return { err: 'Bảng cần thêm một cột chữ hoặc một cột tham số kích thước.' }; const rows = [], seen = new Set();
    let no = null; for (const r of T.rows) { const kd = cols.map((q) => B.colKind(TD, q.n)), w = cols.map((q, i) => (kd[i] === 'look' || kd[i] === 'vis' ? ((s) => ((kd[i] === 'vis' ? TD.vis.states.some((x) => x.name === s) : B.lookOf(TD, q.n).rows.some((x) => x.label === s)) ? s : (no = kd[i], s)))(String(r[i] == null ? '' : r[i]).trim()) : kd[i] === 'flip' ? B.flipCell(r[i]) : q.t === 'text' ? String(r[i] == null ? '' : r[i]).trim() : typeof r[i] === 'number' ? r[i] : String(r[i] == null ? '' : r[i]).trim() === '' ? NaN : +String(r[i]).trim().replace(',', '.'))); if (no) return { err: no === 'vis' ? 'Ô của cột trạng thái phải là tên một trạng thái hiển thị.' : 'Ô của cột bảng tra phải là nhãn của một dòng trong bảng tra.' }; if (w.some((v) => v === null)) return { err: 'Ô của cột lật phải là Lật hoặc Không lật.' }; if (w.some((v) => typeof v === 'number' && !isFinite(v))) return { err: 'Ô của cột kích thước phải là số.' }; w.forEach((v, i) => { if (kd[i] === 'ang') w[i] = +(((v % 360) + 360) % 360).toPrecision(14); }); const k = JSON.stringify(w); if (seen.has(k)) return { err: 'Bảng có hai dòng trùng nhau.' }; seen.add(k); rows.push(w); }
    const L = settleDoc(doc), blk = { ents: L.ents, cons: L.cons, dyn: Object.assign({}, TD, { cp }) }, bad = []; rows.forEach((w, i) => { if (!solveBlock(blk, Object.fromEntries(cols.map((q, j) => [q.n, w[j]]).filter(([n]) => !B.isAgCol(n))))) bad.push(i + 1); });
    return { table: Object.assign({}, T, { cols: cols.map((q) => q.n), rows }), bad };
  }
  /** Hình và ràng buộc đang sửa theo khoá, như định nghĩa khối */
  const settleDoc = (doc) => ({ ents: doc.model.map((e) => Object.assign({}, e, { bk: 'i' + e.id })), cons: (doc.cons || []).map((c) => Object.assign({}, c, { r: c.r.map((r) => ['i' + r[0], r[1]]) })) });
  /** Đặt bảng thuộc tính (T: null để bỏ bảng). Trả về null hoặc chuỗi lỗi */
  function setTable(doc, T) {
    const cp = doc.edit && cpOf(doc); if (!cp) return NOTB; const TD = doc.edit.dyn; if (!T) { const n = Object.assign({}, cp); delete n.table; delete n.lock; doc.edit.dyn = Object.assign({}, TD, { cp: n }); return null; }
    const r = checkTable(doc, T); if (r.err) return r.err; if (r.bad.length) return 'Có dòng của bảng mà ràng buộc không giải được.'; const on = new Set(r.table.cols); let id = freeId(cp);
    const vars = cp.vars.map((q) => (on.has(q.n) && q.id == null ? Object.assign({}, q, { id: id++ }) : q)), n = Object.assign({}, cp, { vars, table: r.table }); delete n.lock; doc.edit.dyn = Object.assign({}, TD, { cp: n }); return null;
  }
  /** Bảng thuộc tính có cột lái tham số thẳng/XY của khối: có nghĩa cả khi khối không có ràng buộc kích thước nào */
  const drives = (cp) => !!(cp && cp.table && cp.table.cols.some(CAD.Blocks.isAgCol));
  /** Bỏ biến của kích thước đã xoá (biến còn được biểu thức khác dùng thì giữ lại) */
  function pruneVars(D, cons, keep) {
    if (!D || !D.cp) return; const used = new Set((cons || []).filter(isDim).map((c) => String(c.n).toUpperCase())); let L = D.cp.vars; const word = (x) => new Set((String(x || '').match(/[\p{L}_][\p{L}\p{N}_]*/gu) || []).map((s) => s.toUpperCase()));
    const refs = new Set(L.filter((q) => used.has(q.n.toUpperCase()) || q.u).flatMap((q) => [...word(q.x)])); for (const q of L) if (refs.has(q.n.toUpperCase())) for (const w of word(q.x)) refs.add(w);
    L = L.filter((q) => q.u || used.has(q.n.toUpperCase()) || refs.has(q.n.toUpperCase())).map((q) => { if (q.u || used.has(q.n.toUpperCase()) || q.id == null) return q; const z = Object.assign({}, q); delete z.id; return z; });
    const T = D.cp.table; if (T && T.cols.some((n) => (CAD.Blocks.isAgCol(n) ? !CAD.Blocks.agCols(D).includes(n) : !L.some((q) => q.n === n && q.id != null)))) { D.cp = Object.assign({}, D.cp); delete D.cp.table; } if (!L.length || (!used.size && !(keep && L.some((q) => q.u)) && !drives(D.cp))) delete D.cp; else if (L.length !== D.cp.vars.length || L.some((q, i) => q !== D.cp.vars[i])) D.cp = Object.assign({}, D.cp, { vars: L });
  }

  /* ---------- Phần gần điểm chọn ---------- */
  const parts = (e) => {
    const P = []; const ad = (s, p) => P.push([s, p]);
    if (e.type === 'ellipse') { ad('o', e.c); if (eArc(e)) { ad('a', CAD.Curves.ePt(e, e.t1)); ad('b', CAD.Curves.ePt(e, e.t2)); } } else if (e.type === 'spline') { if (clamped(e)) { ad('a', e.ctrl[0]); ad('b', e.ctrl[e.ctrl.length - 1]); } } else if (e.type === 'text' || e.type === 'insert') ad('i', e.p);
    else if (e.type === 'line') { ad('a', e.p1); ad('b', e.p2); ad('m', G.mid(e.p1, e.p2)); } else if (e.type === 'circle') ad('o', e.c); else if (e.type === 'arc') { ad('a', G.polar(e.c, e.a1, e.r)); ad('b', G.polar(e.c, e.a2, e.r)); ad('o', e.c); }
    else if (e.type === 'pline') { e.pts.forEach((p, i) => ad('v' + i, { x: p.x, y: p.y })); e.pts.forEach((p, i) => { if (straight(e, i)) ad('m' + i, G.mid(p, e.pts[(i + 1) % e.pts.length])); }); }
    return P;
  };
  /** Chỗ đặt kích thước trên bản vẽ: ps = điểm định nghĩa, t = chỗ chữ (c.tp: độ dời so với giữa hai điểm, mặc định lệch ngang một khoảng theo cỡ chữ h), l = điểm trên đường kích thước, u = phương đo */
  function dimPlace(c, ents, h) {
    const ps = dimPts(c, ents); if (!ps) return null; const m = G.mid(ps[0], ps[1]), z = c.a || 0; let u = c.k === 'dh' ? G.polar({ x: 0, y: 0 }, z, 1) : c.k === 'dv' ? G.polar({ x: 0, y: 0 }, z + Math.PI / 2, 1) : G.dist(ps[0], ps[1]) > 1e-12 ? G.norm(G.sub(ps[1], ps[0])) : { x: 1, y: 0 };
    const d = c.k === 'dr' || c.k === 'dd' ? { x: 0, y: 0 } : c.k === 'an' ? angAt(c, ents, ps[2], m) : G.mul(G.perp(u), 4 * (h || 2.5)), o = c.tp ? { x: c.tp[0], y: c.tp[1] } : d; return { ps, u, t: G.add(m, o), l: G.add(m, o), m, d };
  }
  /** Chỗ chữ mặc định của kích thước góc (so với m): trên phân giác của góc đang đo. p: điểm muốn đặt — còn trong góc đó hoặc góc đối đỉnh thì giữ nguyên */
  function angAt(c, ents, vx, m, p) {
    const [A, B] = c.r.map((r) => segOf(ents.get(r[0]), r[1])), a = G.norm(G.sub(A[1], A[0])), b = G.norm(G.sub(B[1], B[0])), v = Math.min(c.v, 360 - c.v) * Math.PI / 180, t = Math.acos(Math.max(-1, Math.min(1, G.dot(a, b)))), q = Math.abs(t - v) <= Math.abs(Math.PI - t - v) ? G.norm(G.add(a, b)) : G.norm(G.sub(b, a));
    if (p) { const w = G.sub(p, vx), l = G.len(w); if (l > 1e-9 && Math.acos(Math.min(1, Math.abs(G.dot(w, q)) / l)) < v / 2 - 1e-6) return G.sub(p, m); }
    return G.sub(G.add(vx, G.mul(q, 0.25 * (G.dist(A[0], A[1]) + G.dist(B[0], B[1])))), m);
  }
  /** Đường gióng, đường kích thước mảnh khi nhãn đã đặt ra chỗ khác */
  const dimLines = (c, pl) => { const [a, b] = pl.ps; if (c.k === 'an') return []; if (c.k === 'dr' || c.k === 'dd') return [[a, b], [b, pl.t]]; const n = G.perp(pl.u), at = (p) => G.add(p, G.mul(n, G.dot(G.sub(pl.l, p), n))), A = at(a), B = at(b); return [[a, A], [A, B], [B, b]]; };
  const partPos = (e, s) => { const w = real(e, s); if (!w) return null; [e, s] = w; if (e.type === 'spline' && s[0] === 'k') return e.ctrl[+s.slice(1)] || null; if (e.type === 'pline' && s[0] === 'e') { const i = parseInt(s.slice(1), 10); return e.pts[s.endsWith('b') ? (i + 1) % e.pts.length : i]; } const q = parts(e).find((x) => x[0] === s); return q ? q[1] : null; };
  /** Hai điểm định nghĩa của kích thước trên hình (ents: khoá → đối tượng) */
  const dimPts = (c, ents) => {
    const L = c.r.map((r) => { const e = ents.get(r[0]); if (!e) return null; if (isPart(r[1])) return { p: partPos(e, r[1]) }; if (isLine(e, r[1])) { const [a, b] = segOf(e, r[1]); return { p: G.mid(a, b), a, b }; } const w = real(e, r[1])[0], t = w.type === 'arc' ? w.a1 + G.sweep(w.a1, w.a2) / 2 : Math.PI / 4; return { c: w.c, p: G.polar(w.c, c.o && c.o[0] === 'a' ? c.o[1] : t, w.r) }; }); if (L.some((q) => !q || !q.p)) return null;
    if (c.k === 'an') { const [l, o] = L, u = G.sub(l.b, l.a), v = G.sub(o.b, o.a), cr = u.x * v.y - u.y * v.x; if (!cr) return null; const t = ((o.a.x - l.a.x) * v.y - (o.a.y - l.a.y) * v.x) / cr; return [l.p, o.p, { x: l.a.x + u.x * t, y: l.a.y + u.y * t }]; }
    if (c.k === 'dr') return [L[0].c, L[0].p]; if (c.k === 'dd') return [G.sub(G.add(L[0].c, L[0].c), L[0].p), L[0].p];
    if (c.k === 'da') { const l = L.find((q) => q.a), o = L.find((q) => q !== l); if (l && o) { const u = G.norm(G.sub(l.b, l.a)); return [o.p, G.add(l.a, G.mul(u, G.dot(G.sub(o.p, l.a), u)))]; } } return [L[0].p, L[1].p];
  };
  /** Đối tượng trong tham chiếu khối gần điểm p nhất thoả ok: [đối tượng thật, tiền tố phần, khoảng cách]. txt: kể cả chữ — chữ được chọn khi bấm vào nó mà không chạm nét nào */
  const kidAt = (e, p, ok, txt) => {
    const N = nestOf(e), d = ND || CAD.curDoc; let b = null, t = null; if (!N) return null;
    for (const k of N.keys()) { const w = N.get(k); if (!w || (w.type === 'text' && !txt) || !ok(w)) continue; const r = CAD.E.hitDist(w, p, d), q = w.type === 'text' ? t : b; if (q && !(r < q[2])) continue; if (w.type === 'text') t = [w, `n${k}:`, r]; else b = [w, `n${k}:`, r]; }
    return t && (!b || (t[2] < b[2] && b[2] > 0.15 * t[0].h)) ? t : b;
  };
  const pointRef = (e, p) => {
    let b = null, bd = Infinity; if (e.type !== 'insert') { for (const [s, q] of parts(e)) { const d = G.dist(p, q); if (d < bd) { bd = d; b = s; } } return b && [e.id, b]; }
    b = [e.id, 'i']; bd = G.dist(p, e.p); const k = kidAt(e, p, () => true, true), r = k && pointRef(k[0], p), d = r ? G.dist(partPos(k[0], r[1]), p) : Infinity; if (d < bd || (r && k[0].type === 'text' && k[2] < 0.15 * k[0].h && bd > k[0].h)) { bd = d; b = [e.id, k[1] + r[1]]; }
    const N = nestOf(e), eps = 1e-9 * (1 + Math.abs(p.x) + Math.abs(p.y)); if (N) for (const s of N.subs()) { const q = G.dist(N.get(s).p, p); if (q < bd - eps) { bd = q; b = [e.id, `n${s}:i`]; } } return b; // điểm chèn khối con: chỉ khi gần hơn hẳn mọi điểm khác
  };
  const curveRef = (e, p, want) => { // want: 'line' chỉ lấy đường thẳng (trục elip, phương chữ), 'seg' như 'line' nhưng trong khối không lấy chữ, 'any' nét bất kỳ kể cả phương chữ trong khối, 'whole' cả tham chiếu khối
    if (e.type === 'insert') { if (want === 'whole') return [e.id, 'c']; const k = kidAt(e, p, (w) => !want || want === 'any' || lineable(w), want === 'line' || want === 'any'), r = k && curveRef(k[0], p, want); return r && [e.id, k[1] + r[1]]; }
    if (want === 'seg') want = 'line';
    if (e.type === 'ellipse' && want === 'line') { const d = (s) => { const [a, b] = segOf(e, s), q = G.closestOnSeg(p, a, b); return Math.min(G.dist(q.pt, p), G.dist(a, p), G.dist(b, p)); }; return [e.id, d('q') < d('p') ? 'q' : 'p']; }
    if (e.type !== 'pline') return TYPES.includes(e.type) ? [e.id, 'c'] : null; let b = -1, bd = Infinity;
    e.pts.forEach((a, i) => { if (!straight(e, i)) return; const c = e.pts[(i + 1) % e.pts.length], d = G.sub(c, a), l = d.x * d.x + d.y * d.y || 1; const t = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l)); const q = G.dist(p, { x: a.x + d.x * t, y: a.y + d.y * t }); if (q < bd) { bd = q; b = i; } });
    return b < 0 ? null : [e.id, 's' + b];
  };
  /** Có phần thẳng để ràng buộc: đoạn, cạnh đa tuyến, elip (trục), chữ (phương) */
  const lineable = (e) => e.type === 'line' || e.type === 'ellipse' || e.type === 'text' || (e.type === 'pline' && e.pts.some((_, i) => straight(e, i)));
  const segOf = (e0, s0) => {
    const [e, s] = real(e0, s0); if (e.type === 'line') return [e.p1, e.p2]; if (e.type === 'text') return [e.p, G.polar(e.p, e.rot || 0, textLen(e))]; if (e.type === 'ellipse') { const v = s === 'q' ? G.mul(G.perp(e.maj), e.ratio) : e.maj; return [G.sub(e.c, v), G.add(e.c, v)]; }
    return [e.pts[+s.slice(1)], e.pts[(+s.slice(1) + 1) % e.pts.length]];
  };

  /* ---------- Tự gắn ràng buộc (AUTOCONSTRAIN) ---------- */
  /** Thiết lập ràng buộc (CONSTRAINTSETTINGS), lưu cùng thiết lập của ứng dụng: inf, auto, bar: các loại đang TẮT ở tự suy ra, tự gắn, ký hiệu; ord: thứ tự ưu tiên khi tự gắn;
      tanPt, perPt: tiếp tuyến, vuông góc phải gặp nhau; tolD, tolA (độ): dung sai tự gắn. Loại 'co' gồm cả điểm trên nét */
  const AUTO = ['co', 'col', 'par', 'per', 'tan', 'conc', 'hor', 'ver', 'eq'], INFER = ['co', 'per', 'par', 'tan', 'hor', 'ver'], BARS = [...AUTO, 'smo', 'sym', 'fix'];
  function cleanSet(o) {
    o = o && typeof o === 'object' ? o : {}; const pick = (v, all, d) => (Array.isArray(v) ? all.filter((k) => v.includes(k)) : d), num = (v, d, hi) => (typeof v === 'number' && v >= 0 && v <= hi ? v : d), ord = Array.isArray(o.ord) ? [...new Set(o.ord)].filter((k) => AUTO.includes(k)) : [];
    return { inf: pick(o.inf, INFER, []), auto: pick(o.auto, AUTO, ['eq']), bar: pick(o.bar, BARS, []), ord: [...ord, ...AUTO.filter((k) => !ord.includes(k))], tanPt: o.tanPt !== false, perPt: o.perPt === true, tolD: num(o.tolD, 0.05, 1e6), tolA: num(o.tolA, 1, 45) };
  }
  const cset = () => CAD.vars.cset || (CAD.vars.cset = cleanSet()), kindKey = (k) => (k === 'pc' ? 'co' : k);
  /** Dò ràng buộc gần thoả giữa các đối tượng list (rust/glkern/src/auto.rs). Có o: kể cả chữ, khối (điểm chèn, hình bên trong) và, khi more, điểm nằm trên nét */
  const AK = ['co', 'pc', 'pc', 'col', 'par', 'per', 'tan', 'tan', 'conc', 'hor', 'ver', 'eq', 'eq', 'pc'], AT = ['PP', 'PC', 'PK', 'CC', 'CC', 'CC', 'CK', 'KK', 'KK', 'C', 'C', 'CC', 'KK', 'PS'];
  function search(list, tolD, tolA, o, more) {
    const T = { P: [], C: [], K: [], S: [] }, N = { P: [], C: [], K: [] }, S = [], put = (t, r, ...v) => { T[t].push(r); N[t].push(r[0], r[1][0] === 'n' ? 1 : 0, ...v); };
    const curve = (r, e) => (e.type === 'ellipse' ? put('K', r, 2, e.c.x, e.c.y, 0, e.t1 || 0, e.t2 == null ? TAU : e.t2, e.maj.x, e.maj.y, e.ratio) : put('K', r, e.type === 'arc' ? 1 : 0, e.c.x, e.c.y, e.r, e.a1 || 0, e.a2 || 0, 0, 0, 0)), edge = (r, [a, b]) => put('C', r, a.x, a.y, b.x, b.y);
    for (const e of list) {
      if (!TYPES.includes(e.type) || e.type === 'text' || e.type === 'insert') continue; for (const [s, p] of parts(e)) if (!/^[mo]/.test(s)) put('P', [e.id, s], p.x, p.y);
      if (e.type === 'line') edge([e.id, 'c'], [e.p1, e.p2]); else if (e.type === 'pline') e.pts.forEach((q, i) => { if (straight(e, i)) edge([e.id, 's' + i], segOf(e, 's' + i)); }); else if (e.type !== 'spline') curve([e.id, 'c'], e); else if (o && more && e.knots) { T.S.push([e.id, 'c']); const W = e.w && e.w.length === e.ctrl.length ? e.w : []; S.push(e.id, e.deg, e.knots.length); for (const v of e.knots) S.push(v); S.push(e.ctrl.length); for (const p of e.ctrl) S.push(p.x, p.y); S.push(W.length); for (const v of W) S.push(v); }
    }
    let room = 5000; if (o) for (const e of list) if (e.type === 'text' || e.type === 'insert') {
      put('P', [e.id, 'i'], e.p.x, e.p.y); if (e.type === 'text') continue; const Q = nestParts(e); if (Q.pts.length > 3000 || (room -= Q.pts.length) < 0) continue; // khối quá nhiều hình, hoặc chọn quá nhiều khối: chỉ điểm chèn
      for (const [p, s] of Q.pts) if (!/:[mo]\d*$/.test(s)) put('P', [e.id, s], p.x, p.y); if (more) { for (const [g, s] of Q.segs) edge([e.id, s], g); for (const [w, s] of Q.arcs) curve([e.id, s], w); }
    }
    const no = o ? o.auto : [], fl = (!o || o.tanPt ? 1 : 0) + (o && o.perPt ? 2 : 0) + (o && !no.includes('eq') ? 4 : 0) + (o && more && !no.includes('co') ? 8 : 0) + (no.includes('col') ? 0 : 16) + (o && o.tanPt ? 32 : 0);
    const L = [tolD, Math.sin(tolA), fl]; for (const t of 'PCK') { L.push(T[t].length); for (const v of N[t]) L.push(v); } L.push(T.S.length); for (const v of S) L.push(v); const R = CAD.Curves.kern(L, 'auto_run'), out = [];
    for (let i = 0; i + 2 < R.length; i += 3) { const t = AT[R[i]]; out.push({ k: AK[R[i]], r: [T[t[0]][R[i + 1]], ...(t[1] ? [T[t[1]][R[i + 2]]] : [])] }); } return out;
  }
  /** o: thiết lập (cleanSet); không có: mọi loại trừ bằng nhau, thứ tự có sẵn, không xét chữ, khối, điểm nằm trên nét. again: lần thử lại, bỏ điểm nằm trên nét, cạnh trong khối */
  function auto(doc, list, tolD = 0.05, tolA = Math.PI / 180, o = null, again = false) {
    if (live(doc)) { const out = new Set(doc.edit.others), I = list.map((e) => e.id).filter((id) => !out.has(id)); return onSide(doc, new Set(I), (s) => auto(s, I.map((id) => s.index.get(id)), tolD, tolA, o)); }
    use(doc); const cand = search(list, tolD, tolA, o, !again); if (o) { const at = new Map(o.ord.map((k, i) => [k, i])), z = (c) => at.get(kindKey(c.k)), L = cand.filter((c) => !o.auto.includes(kindKey(c.k))).sort((p, q) => z(p) - z(q)); cand.length = 0; for (const c of L) cand.push(c); }
    // nhận lần lượt ràng buộc làm giảm bậc tự do (ngưỡng rộng vì hình mới gần đúng), rồi giải cả cụm
    const all = [...(doc.cons || []), ...cand]; if (!cand.length) return { n: 0 }; const ents = finder(doc, idsOf(all)); const n0 = all.length - cand.length, R = solver(4, all, ents, { tail: () => [n0] }).R, got = cand.filter((_, i) => R[i]); if (!got.length) return { n: 0 };
    const cons = [...(doc.cons || []), ...got], lk = lockedFn(doc), out = new Map();
    for (const cs of groups(cons, idsOf(got))) { const S = solver(5, cs, ents, { locked: lk }); if (!S.R[0]) return o && !again && got.some((c) => c.k === 'pc' || c.r.some((r) => r[1][0] === 'n')) ? auto(doc, list, tolD, tolA, o, true) : { n: 0, bad: true }; S.read(1, out); }
    for (const [id, v] of out) { const e = ents.get(id); doc.touch(e); apply(e, v); } doc.cons = cons; return { n: got.length };
  }

  /** Nhận các ràng buộc mà hình đang thoả sẵn (cand) nếu chưa có gì bảo đảm chúng; hình không đổi. Trả về số đã nhận */
  function addSure(doc, cand) {
    const seen = new Set((doc.cons || []).map((c) => c.k + JSON.stringify(c.r))), m = finder(doc, idsOf(cand)); cand = cand.map((c) => (doc.toBlock ? transformCons([c], doc.toBlock)[0] : c)).filter((c) => { const k = c.k + JSON.stringify(c.r); return !seen.has(k) && seen.add(k) && c.r.every((r) => hasPart(m.get(r[0]), r[1])) && errOf([c], m)[0] < 1e-6; }); if (!cand.length) return 0;
    const mine = new Set(cand), got = new Set(); for (const cs of groups([...(doc.cons || []), ...cand], idsOf(cand))) { const L = cs.filter((c) => mine.has(c)), n = cs.length - L.length, R = solver(4, cs, finder(doc, idsOf(cs)), { tail: () => [n] }).R; L.forEach((c, i) => { if (R[i]) got.add(c); }); }
    if (got.size) doc.cons = [...(doc.cons || []), ...cand.filter((c) => got.has(c))]; return got.size;
  }

  /* ---------- Ký hiệu trên màn hình ---------- */
  const SZ = 16; const GL = { // nét trong ô 12×12
    par: [[2, 11, 6, 1], [6, 11, 10, 1]], per: [[1, 11, 11, 11], [6, 11, 6, 1]], hor: [[1, 6, 11, 6], [1, 3, 1, 9], [11, 3, 11, 9]], ver: [[6, 1, 6, 11], [3, 1, 9, 1], [3, 11, 9, 11]], col: [[1, 11, 5, 7], [7, 5, 11, 1]], eq: [[2, 4, 10, 4], [2, 8, 10, 8]],
    smo: [[1, 11, 4, 10], [4, 10, 6, 6], [6, 6, 8, 2], [8, 2, 11, 1]], sym: [[6, 0, 6, 12], [4, 3, 1, 6], [1, 6, 4, 9], [8, 3, 11, 6], [11, 6, 8, 9]], tan: [[1, 11, 11, 11], ['c', 6, 6.5, 4]], conc: [['c', 6, 6, 5], ['c', 6, 6, 2]], fix: [[3, 6, 9, 6], [9, 6, 9, 11], [9, 11, 3, 11], [3, 11, 3, 6], [4, 6, 4, 3], [4, 3, 8, 3], [8, 3, 8, 6]], pc: [[1, 11, 11, 1], ['c', 6, 6, 2]], co: [['c', 6, 6, 2]] };
  /** Chỗ đặt ký hiệu của nét cong: [điểm trên nét, điểm phía trong] */
  const rim = (e0, s) => {
    const [e] = real(e0, s), CV = CAD.Curves; if (e.type === 'ellipse') return [CV.ePt(e, eArc(e) ? e.t1 + G.sweep(e.t1, e.t2) / 2 : Math.PI / 4), e.c]; if (e.type === 'insert') return [e.p, { x: e.p.x, y: e.p.y - 1 }];
    if (e.type === 'spline') { const [a, b] = CV.sDom(e), u = (a + b) / 2, h = (b - a) * 1e-3, p = CV.sPt(e, u), d = G.sub(CV.sPt(e, u + h), CV.sPt(e, u - h)); return [p, G.sub(p, G.perp(d))]; }
    return [G.polar(e.c, e.type === 'arc' ? e.a1 + G.sweep(e.a1, e.a2) / 2 : Math.PI / 4, e.r), e.c];
  };
  /** Kích thước c thuộc khối đang REFEDIT (không phải ràng buộc của bản vẽ bên ngoài) */
  const inRef = (d, c) => { const ed = d.edit; return !!ed && ed.kind === 'REFEDIT' && c.r.every((r) => { const e = d.index.get(r[0]); return !!e && !d.isLockedByEdit(e); }); };
  /** Ràng buộc của khối giữ ở toạ độ khối khi REFEDIT tham chiếu có tỉ lệ X, Y khác nhau: { m: toạ độ khối → bản vẽ, cons: theo id đối tượng, ents: đối tượng ở toạ độ khối } */
  const offMemo = new WeakMap();
  function offCons(d) {
    const ed = d.edit; if (!ed || ed.kind !== 'REFEDIT' || !ed.off || !ed.off.length) return null; const need = new Set(ed.off.flatMap((c) => c.r.map((r) => r[0]))), to = new Map(); for (const e of CAD.Blocks.refWorking(d)) if (e.bk && need.has(e.bk) && !to.has(e.bk)) to.set(e.bk, e.id);
    const sig = [...to].join(';'); let q = offMemo.get(ed.off); if (!q || q.sig !== sig) offMemo.set(ed.off, q = { sig, cons: remap(ed.off, to) }); // giữ nguyên đối tượng ràng buộc giữa các lần vẽ: nhãn dưới con trỏ sáng lên được
    const inv = CAD.Blocks.minv(ed.m); if (!inv) return null; const ents = new Map(); for (const id of to.values()) ents.set(id, moved(d.index.get(id), inv, true)); return { m: ed.m, cons: q.cons, ents };
  }
  const isOff = (d, c) => { const ed = d.edit, q = ed && ed.off && offMemo.get(ed.off); return !!q && q.cons.includes(c); };
  /** Giá trị hiện ở nhãn: khi REFEDIT tham chiếu đang phóng thì theo đơn vị của khối, như trong bảng tham số */
  const shownVal = (d, c) => { if (c.k === 'an' || isOff(d, c) || !inRef(d, c)) return c.v; const m = d.edit.m, k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); return k > 0 ? c.v / k : c.v; };
  /** Ô ký hiệu theo màn hình: [{ c, x, y, w, h }]; điểm trùng: ô vuông nhỏ ngay tại điểm */
  function layoutBars(view) {
    const d = view.doc, L = []; use(d); if (CAD.vars.consBar === false) return L; const cnt = new Map(), seen = new Set(); const W = view.w, H = view.h;
    const hide = cset().bar, put = (cons, ents, scr, off) => { for (const c of cons) {
      if (hide.length && hide.includes(kindKey(c.k))) continue;
      if (c.k === 'co' || c.k === 'smo') { const e = ents.get(c.r[0][0]); if (!e || !hasPart(e, c.r[0][1]) || !d.isVisible(e)) continue; const s = scr(partPos(e, c.r[0][1])); if (c.k === 'smo') { if (s.x > -20 && s.y > -20 && s.x < W + 20 && s.y < H + 20) L.push({ c, off, x: s.x - SZ / 2, y: s.y - 17 - SZ / 2, w: SZ, h: SZ }); continue; } if (s.x > -9 && s.y > -9 && s.x < W + 9 && s.y < H + 9) L.push({ c, off, x: s.x - 4, y: s.y - 4, w: 8, h: 8, dot: true }); continue; }
      if (isDim(c)) { // nhãn tên = giá trị ở giữa kích thước
        const ps = c.r.map((r) => { const e = ents.get(r[0]); if (!e || !hasPart(e, r[1]) || !d.isVisible(e)) return null; if (isPart(r[1])) return partPos(e, r[1]); if (isLine(e, r[1])) { const [a, b] = segOf(e, r[1]); return G.mid(a, b); } return rim(e, r[1])[0]; }); if (ps.some((q) => !q)) continue;
        const s = ps.map((q) => scr(q)), p = { x: (s[0].x + s[s.length - 1].x) / 2, y: (s[0].y + s[s.length - 1].y) / 2 }; let g = null; if (c.tp) { const pl = dimPlace(c, ents), q = pl && scr(pl.t); if (q) { p.x = q.x; p.y = q.y; g = dimLines(c, pl).map((z) => z.map((v) => scr(v))); } } if (p.x < -80 || p.y < -40 || p.x > W + 80 || p.y > H + 40) continue; const t = (c.n ? c.n + ' = ' : '') + G.fmt(shownVal(d, c), 4) + (c.k === 'an' ? '°' : ''), w = t.length * 6.6 + 10; const key = Math.round(p.x) + ',' + Math.round(p.y), k = cnt.get(key) || 0; cnt.set(key, k + 1);
        L.push({ c, off, x: p.x - w / 2, y: p.y - 9 - k * 19, w, h: 18, t, g }); continue;
      }
      const rs = c.k === 'pc' ? [c.r[0]] : c.r;
      for (const r of rs) {
        const e = ents.get(r[0]); if (!e || !hasPart(e, r[1]) || !d.isVisible(e)) continue; const key = r.join(); let p, n = { x: 0, y: -1 };
        if (isPart(r[1])) p = scr(partPos(e, r[1])); else if (isLine(e, r[1])) { const [a, b] = segOf(e, r[1]).map((q) => scr(q)); p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; if (l < 14) continue; n = { x: (b.y - a.y) / l, y: -(b.x - a.x) / l }; if (n.y > 0 || (Math.abs(n.y) < 1e-6 && n.x < 0)) n = { x: -n.x, y: -n.y }; }
        else { const [q, z] = rim(e, r[1]); p = scr(q); const o = scr(z); const l = Math.hypot(p.x - o.x, p.y - o.y) || 1; if (l < 6) continue; n = { x: (p.x - o.x) / l, y: (p.y - o.y) / l }; }
        if (p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) continue; const id = key + c.k + (seen.has(key + c.k) && c.k !== 'par' && c.k !== 'per' && c.k !== 'eq' ? cons.indexOf(c) : ''); if (c.k !== 'fix' && seen.has(id + cons.indexOf(c))) continue; seen.add(id + cons.indexOf(c));
        const k = cnt.get(key) || 0; cnt.set(key, k + 1); L.push({ c, off, x: p.x + n.x * 17 - SZ / 2 + k * (SZ + 1), y: p.y + n.y * 17 - SZ / 2, w: SZ, h: SZ });
      }
    } };
    put(d.cons || [], d.index, (p) => view.toScreen(p), false); const O = offCons(d); if (O) put(O.cons, O.ents, (p) => view.toScreen(CAD.M.apply(O.m, p)), !live(d));
    return L;
  }
  function draw(view) {
    const L = view._bars = layoutBars(view); if (!L.length) return; const c = view.ctx, hot = view.hotCons; c.save(); c.setLineDash([]);
    c.strokeStyle = '#c79a3a'; c.lineWidth = 1; c.beginPath(); for (const b of L) for (const [p, q] of b.g || []) { c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); } c.stroke();
    for (const b of L) {
      const on = hot === b.c; c.globalAlpha = b.off && !on ? 0.55 : 1; c.setLineDash(b.off ? [3, 2] : []); // nét đứt, mờ: đang cất lại, không giữ hình trên bản vẽ
      if (b.dot) { c.fillStyle = on ? '#ffd400' : '#3d8bff'; c.fillRect(b.x + 1, b.y + 1, 6, 6); c.strokeStyle = '#dce8ff'; c.lineWidth = 1; c.strokeRect(b.x + 0.5, b.y + 0.5, 7, 7); continue; }
      if (b.t) { const x = Math.round(b.x), y = Math.round(b.y); c.fillStyle = on ? '#2f7cf6' : 'rgba(45,52,62,0.94)'; c.fillRect(x, y, b.w, b.h); c.strokeStyle = on ? '#ffffff' : '#c79a3a'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, b.w - 1, b.h - 1); c.fillStyle = on ? '#ffffff' : '#ffd98a'; c.font = '12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(b.t, x + b.w / 2, y + b.h / 2 + 0.5); continue; }
      const x = Math.round(b.x), y = Math.round(b.y); c.fillStyle = on ? '#2f7cf6' : 'rgba(45,52,62,0.94)'; c.fillRect(x, y, SZ, SZ); c.strokeStyle = on ? '#ffffff' : '#6b7787'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, SZ - 1, SZ - 1);
      c.setLineDash([]); c.strokeStyle = on ? '#ffffff' : '#8fc3ff'; c.lineWidth = 1.3; c.beginPath(); for (const g of GL[b.c.k] || []) if (g[0] === 'c') { c.moveTo(x + 2 + g[1] + g[3], y + 2 + g[2]); c.arc(x + 2 + g[1], y + 2 + g[2], g[3], 0, Math.PI * 2); } else { c.moveTo(x + 2 + g[0], y + 2 + g[1]); c.lineTo(x + 2 + g[2], y + 2 + g[3]); } c.stroke();
    }
    c.restore();
  }
  const barAt = (view, sx, sy) => { const L = view._bars; if (!L) return null; for (let i = L.length - 1; i >= 0; i--) { const b = L[i]; if (sx >= b.x && sy >= b.y && sx <= b.x + b.w && sy <= b.y + b.h) return b.c; } return null; };

  /* ---------- Mạng ràng buộc của AutoCAD (ACDBASSOC2DCONSTRAINTGROUP) ---------- */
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
    for (const [k, { m, e }] of sets) { const c = Math.cos(e.rot || 0), s = Math.sin(e.rot || 0), b = (blkOf(ND || CAD.curDoc, e) || {}).base || { x: 0, y: 0 }, x = e.sx == null ? 1 : e.sx, y = e.sy == null ? 1 : e.sy; // toạ độ khối → bản vẽ, đủ tỉ lệ và điểm gốc: AutoCAD dựng lại cả tham chiếu từ ma trận này
      nodes[k].g = [90, 0, 290, 0, ...[c * x, -s * y, 0, e.p.x - c * x * b.x + s * y * b.y, s * x, c * y, 0, e.p.y - s * x * b.x - c * y * b.y, 0, 0, 1, 0, 0, 0, 0, 1].flatMap((v) => [40, v]), 90, m.length, ...m.flatMap((i) => [90, { id: i }])]; }
    return { deps, nodes, dims, skip };
  }
  /** Đọc nhóm ràng buộc. g: [[mã, giá trị]…] của ACDBASSOC2DCONSTRAINTGROUP; depOf(handle) → { e, seg: chỉ số cạnh } | null. Trả về { cons, skip } */
  const BODY = { ImplicitPoint: 5, Point: 5, Line: 8, DatumLine: 8, BoundedLine: 15, Circle: 15, Arc: 21, Ellipse: 9, BoundedEllipse: 15 };
  const TAIL = { AcHorizontalConstraint: 1, AcVerticalConstraint: 1, AcDistanceConstraint: 6, AcRadiusDiameterConstraint: 3, AcAngleConstraint: 3 };
  /** Số cặp mã trong thân nút lớp c; at(i): giá trị thứ i kể từ đầu thân. 0: lớp chưa biết */
  function bodyLen(c, at) {
    if (c === 'AcHelpParameter') return 2; if (c === 'AcG2SmoothConstraint') return 4 + +at(3); if (c === 'AcDistanceConstraint' && +at(5) === 0) return 6; if (!c.startsWith('AcConstrained')) return 3 + (TAIL[c] || 0); /* khoảng cách thẳng hai điểm: không có hướng */ const t = c.slice(13);
    if (t === 'RigidSet') return 20 + +at(19); if (t !== 'Spline') return BODY[t] || 0; let p = 6; for (const w of [1, 1, 3]) p += 3 + w * +at(p); return p + 1 + +at(p);
  }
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

  CAD.Cons = { AUTO, INFER, BARS, cset, cleanSet, kindKey, addSure, parts, nestParts, fromDim, convertDims, toDim, dimsOut, inRef, offCons, isOff, uneven, live, sideOf, onSide, worldCons, shownVal, setParams, paramView, grpName, drives, allEnts, cgOf, dimPlace, angAt, bodyLen, cutN, nestOf, NAMES, TYPES, varsOf, apply, use, real, lineable, curveKind, clamped, before, after, preview, add, auto, dof, pointRef, curveRef, partPos, isPart, isLine, idsOf, finder, draw, barAt, layoutBars, segOf, toNative, fromNative, hasPart, groups, transformCons, remap, keyMap, settle, setCons, isDim, evalExpr, varValues, withValues, solveDims, solveBlock, follow, allVars, cpOf, nameOk, measure, applyVars, addDim, freeName, freeId, pruneVars, dimPts, adopt, copy, refresh, cpFor, addText, setTable, checkTable,
    /** Sai số lớn nhất của mọi ràng buộc (đơn vị bản vẽ) — dùng để kiểm */
    error(doc) { if (!doc.cons) return 0; const m = finder(doc, idsOf(doc.cons)); let r = 0; for (const cs of groups(doc.cons, idsOf(doc.cons))) { const R = errOf(cs, m); r = Math.max(r, R[0] * R[2]); } return r; },
    /** Bỏ ràng buộc của các đối tượng ids; trả về số đã bỏ */
    removeFor(doc, ids) { const s = new Set(ids), n = (doc.cons || []).length; const L = (doc.cons || []).filter((c) => !c.r.some((r) => s.has(r[0]))); if (L.length) doc.cons = L; else delete doc.cons; let k = 0; const O = offCons(doc); if (O) { const bk = new Set(CAD.Blocks.refWorking(doc).filter((e) => s.has(e.id)).map((e) => e.bk)), F = doc.edit.off.filter((c) => !c.r.some((r) => bk.has(r[0]))); k = doc.edit.off.length - F.length; if (k) { if (F.length) doc.edit.off = F; else delete doc.edit.off; } } return n - L.length + k; },
    remove(doc, c) { const L = (doc.cons || []).filter((q) => q !== c); if (L.length) doc.cons = L; else delete doc.cons; } };
})(globalThis.CAD = globalThis.CAD || {});
