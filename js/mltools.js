/* CADIQQ 2D - Canh thẳng (MLEADERALIGN), gom (MLEADERCOLLECT) và ngắt quãng (DIMBREAK) các đường dẫn nhiều nhánh.
   Quy tắc đo từ AutoCAD 2027:
   - canh: nội dung chiếu vuông góc lên đường thẳng qua đường dẫn mẫu; đầu mũi tên nằm quá giữa nội dung thì đường dẫn nối sang mép kia;
   - cách đều: khoảng trống giữa các khung nội dung đo dọc theo đường canh; song song: đoạn đầu quay theo mẫu, giữ nguyên độ dài;
   - gom: các khối xếp sát nhau từ góc trên trái theo thứ tự chọn, chỉ đường dẫn chọn sau cùng còn lại;
   - ngắt: khe (mã 143 của kiểu × tỉ lệ) ở giữa chỗ cắt, không tràn sang đoạn khác, bỏ chỗ cắt nằm trong mũi tên; khe tự đi theo khi sửa đối tượng.
   e.brw = [id…]: đối tượng còn liên kết nhưng đang không cắt qua (tạm dời ra ngoài) hoặc nằm lọt trong khe đặt tay; cắt lại thì khe hiện lại. Dùng chung cho kích thước (dimbreak.js). */
(function (CAD) {
  'use strict';
  const { G, E } = CAD, ML = CAD.MLeader, U = (s) => String(s || '').toUpperCase(), P = (x, y) => ({ x, y });

  /* ---------- Canh ---------- */
  /** Khung nội dung: điểm tựa p (mép trái, ngang chỗ nối), bề rộng w, phần trên t, phần dưới b */
  function frame(e, doc) {
    const l = e.L[0], b = ML.contentBox(e, doc), has = !!(e.tx && String(e.tx.s).trim()) || !!e.bk, g = e.tx ? e.C[145] || 0 : 0; if (!has) { const q = l ? G.add(l.p, G.mul(l.d, l.F[291] ? l.k : 0)) : e.p; return { p: G.copy(q), w: 0, t: 0, b: 0 }; }
    const x = e.tx && ML.textOf(e, doc), low = x && Math.abs(x.rot) < 1e-9 ? (0.25 - ML.descOf(x.text)) * x.h : 0; // khung ôm đúng chân nét chữ
    const y = l ? l.p.y : e.bk ? (b.miny + b.maxy) / 2 : e.p.y; return { p: P(b.minx - g, y), w: b.maxx - b.minx + 2 * g, t: b.maxy - y, b: y - b.miny - low };
  }
  const moveBy = (e, d) => { if (e.o) e.o = G.copy(e.o); return ML.shift(e, d); };
  /** Nối đường dẫn vào mép nội dung ở phía đầu mũi tên */
  function reside(e, doc) {
    const l = e.L[0]; if (e.L.length !== 1 || Math.abs(l.d.y) > 1e-9 || (!e.tx && !e.bk) || (e.tx && Math.abs(e.tx.d.y) > 1e-9)) return e; const n = l.ln[0]; if (!n || !n.pts.length) return e;
    const b = ML.contentBox(e, doc), a = n.pts[0], d = a.x > (b.minx + b.maxx) / 2 ? -1 : 1; if (d === (l.d.x >= 0 ? 1 : -1)) return e; const g = e.tx ? e.C[145] || 0 : 0, on = l.F[291] ? l.k : 0;
    e.L = [Object.assign({}, l, { p: P(d > 0 ? b.minx - g - on : b.maxx + g + on, l.p.y), d: P(d, 0) })]; return ML.place(e, doc);
  }
  /** Khoảng cách nhỏ nhất dọc theo u để khung B nằm sau khung A mà không chồng nhau */
  const apart = (A, B, u) => Math.min(Math.abs(u.x) > 1e-9 ? (u.x > 0 ? A.w : B.w) / Math.abs(u.x) : Infinity, Math.abs(u.y) > 1e-9 ? (u.y > 0 ? A.t + B.b : A.b + B.t) / Math.abs(u.y) : Infinity);
  /** Canh danh sách L (đối tượng sửa trực tiếp). o: { mode: 'current' | 'spacing' | 'distribute' | 'parallel', ref, to, a, b, gap } */
  function align(doc, L, o) {
    if (o.mode === 'parallel') {
      const R = first(o.ref); if (!R) return 0; const u = G.norm(G.sub(R[1], R[0])); let k = 0;
      for (const e of L) { const Q = e !== o.ref && first(e); if (!Q) continue; const q = G.add(Q[0], G.mul(u, G.dist(Q[0], Q[1]))), l = e.L[0], n = l.ln[0]; if (n.pts.length > 1) e.L = e.L.map((x) => (x === l ? Object.assign({}, l, { ln: l.ln.map((z) => (z === n ? Object.assign({}, n, { pts: n.pts.map((v, i) => (i === 1 ? q : v)), br: undefined }) : z)) }) : x)); else moveBy(e, G.sub(q, l.p)); k++; } return k;
    }
    const F = new Map(L.map((e) => [e, frame(e, doc)])), put = (e, q) => { moveBy(e, G.sub(q, F.get(e).p)); reside(e, doc); };
    if (o.mode === 'distribute') {
      const n = G.dist(o.a, o.b), u = G.norm(G.sub(o.b, o.a)), S = sorted(L, F, u); if (n < 1e-9 || S.length < 2) return 0; let sum = 0; const w = S.slice(1).map((e, i) => { const v = apart(F.get(S[i]), F.get(e), u); sum += v; return v; }), gap = (n - sum) / (S.length - 1); let t = 0;
      S.forEach((e, i) => { if (i) t += w[i - 1] + gap; put(e, G.add(o.a, G.mul(u, t))); }); return S.length;
    }
    if (!F.has(o.ref)) F.set(o.ref, frame(o.ref, doc)); const r = F.get(o.ref), u = G.norm(G.sub(o.to, r.p)), T = L.filter((e) => e !== o.ref); if (G.dist(o.to, r.p) < 1e-9) return 0;
    if (o.mode === 'spacing') { let t = 0, last = r; for (const e of sorted(T, F, u)) { const f = F.get(e); t += o.gap + apart(last, f, u); last = f; put(e, G.add(r.p, G.mul(u, t))); } } else for (const e of T) { const f = F.get(e); put(e, G.add(r.p, G.mul(u, G.dot(G.sub(f.p, r.p), u)))); } return T.length;
  }
  const sorted = (L, F, u) => L.slice().sort((a, b) => G.dot(F.get(a).p, u) - G.dot(F.get(b).p, u));
  const first = (e) => { const l = e.L[0], n = l && l.ln[0]; if (!n || !n.pts.length) return null; return [n.pts[0], n.pts[1] || l.p]; };

  /* ---------- Gom ---------- */
  /** L theo thứ tự chọn, nội dung là khối; at: góc trên trái; mode: 'H' | 'V' | 'W' (o.width hoặc o.count mỗi hàng) */
  function collect(doc, L, at, mode, o = {}) {
    const B = L.map((e) => { const b = ML.contentBox(e, doc); return { e, b, w: b.maxx - b.minx, h: b.maxy - b.miny }; }), rows = [[]]; let w = 0;
    for (const q of B) { const R = rows[rows.length - 1]; if (R.length && (mode === 'V' || (mode === 'W' && (o.count ? R.length >= o.count : w + q.w > o.width * (1 + 1e-9))))) { rows.push([q]); w = q.w; } else { R.push(q); w += q.w; } }
    let y = at.y, x1 = at.x; for (const R of rows) { let x = at.x; for (const q of R) { const d = P(x - q.b.minx, y - q.b.maxy); q.e.bk = Object.assign({}, q.e.bk, { p: G.add(q.e.bk.p, d) }); q.e.p = P(x, y - q.h / 2); q.x = x; x += q.w; } x1 = Math.max(x1, x); y -= Math.max(...R.map((q) => q.h)); }
    const S = L[L.length - 1], ln = S.L.flatMap((l) => l.ln).map((n) => Object.assign({}, n, { br: undefined })), l0 = S.L[0]; for (const q of B) q.e.L = []; if (!l0 || !ln.length) return L;
    const tip = ln[0].pts[0], right = tip.x > (at.x + x1) / 2, R = mode === 'V' ? rows[rows.length - 1] : rows[0], q = right ? R[R.length - 1] : R[0], on = l0.F[291] ? l0.k : 0, e = q.e, yy = e.F[176] === 1 ? e.bk.p.y : e.p.y;
    e.L = [Object.assign({}, l0, { p: P(right ? q.x + q.w + on : q.x - on, yy), d: P(right ? -1 : 1, 0), br: undefined, ln })]; e.o = G.copy(tip); return L;
  }

  /* ---------- Ngắt ---------- */
  const gapOf = (e, doc) => { const s = ML.find(doc, e.sn), v = s && s.F && s.F[143] != null ? s.F[143] : ML.DEF[143]; return v * (e.C[40] > 0 ? e.C[40] : 1); };
  const hasBr = (e) => e.L.some((l) => (l.br && l.br.length) || l.ln.some((n) => n.br && n.br.length)), typOf = (e, n) => ((n.F[93] || 0) & 1 ? n.F[170] : e.F[170] == null ? 1 : e.F[170]);
  /** Các đường của e có thể ngắt: { l, n: chỉ số cụm, nhánh (-1: đoạn ngang), P: đỉnh, a: dài mũi tên } */
  function tracks(e) {
    const R = [], asz0 = e.C[140] > 0 ? e.C[140] : (e.F[42] || 0) * (e.F[45] || 1); e.L.forEach((l, i) => { l.ln.forEach((n, j) => { if (typOf(e, n) !== 1) return; const a = (n.F[93] || 0) & 16 ? n.F[40] : asz0, Q = [...n.pts, l.p]; R.push({ l: i, n: j, P: Q, a: Q.length > 1 && G.dist(Q[0], Q[1]) >= 2 * a ? a : 0 }); });
      if (l.F[291] !== 0 && e.F[291] !== 0 && l.k > 0 && (e.F[170] == null || e.F[170] === 1)) R.push({ l: i, n: -1, P: [l.p, G.add(l.p, G.mul(l.d, l.k))], a: 0 }); }); return R;
  }
  /** Vật cản của đối tượng: các đường và khung chữ */
  function solids(x, doc, out = { k: [], t: [] }, lv = 0) {
    if (lv > 8 || !x) return out; const each = (L) => { for (const y of L || []) solids(y, doc, out, lv + 1); };
    if (x.type === 'text' || x.type === 'attdef') { if (!String(x.text || '').trim()) return out; const b = E.bbox(x.rot ? Object.assign({}, x, { rot: 0 }) : x, doc); if (G.bboxValid(b)) out.t.push({ o: x.p || P(0, 0), r: x.rot || 0, b }); }
    else if (x.type === 'insert') each(CAD.Blocks.expand(x, doc)); else if (ML.is(x)) each(ML.pieces(x, doc, true).filter((y) => y.type !== 'dim')); else if (x.type === 'dim' || x.type === 'fcf') each(E.explode(x.brk ? Object.assign({}, x, { brk: null }) : x, doc).filter((y) => y.type !== x.type)); else if (x.type !== 'hatch') out.k.push(...E.prims(x, doc)); return out;
  }
  /** Các khe do đối tượng x gây ra trên các đường T: [thứ tự đường, đoạn, từ, tới] (khoảng cách trên đoạn) */
  function gapsOf(T, x, doc, g) {
    const S = x.type ? solids(x, doc) : x, R = []; if (!S.k.length && !S.t.length) return R;
    T.forEach((t, i) => { for (let k = 1; k < t.P.length; k++) {
      const a = t.P[k - 1], b = t.P[k], n = G.dist(a, b); if (n < 1e-9) continue; const u = G.mul(G.sub(b, a), 1 / n), min = k === 1 ? t.a : 0, add = (s0, s1) => { if (s1 < min - 1e-9) return; const p = Math.max(0, s0 - g / 2), q = Math.min(n, s1 + g / 2); if (q - p > 1e-9) R.push([i, k - 1, p, q]); };
      const L = { k: 'L', a, b }; for (const q of S.k) for (const z of E.primInt(L, q)) { const s = G.dot(G.sub(z, a), u); add(s, s); }
      for (const q of S.t) { const v = (z) => G.rot(z, q.o, -q.r), A = v(a), B = v(b); let t0 = 0, t1 = 1; for (const [s, e, lo, hi] of [[A.x, B.x, q.b.minx, q.b.maxx], [A.y, B.y, q.b.miny, q.b.maxy]]) { const w = e - s; if (Math.abs(w) < 1e-12) { if (s < lo || s > hi) t0 = 2; } else { const x0 = (lo - s) / w, x1 = (hi - s) / w; t0 = Math.max(t0, Math.min(x0, x1)); t1 = Math.min(t1, Math.max(x0, x1)); } } if (t0 <= t1) add(t0 * n, t1 * n); }
    } }); return R;
  }
  const merge = (R) => { const S = R.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]), o = []; for (const r of S) { const z = o[o.length - 1]; if (z && z[0] === r[0] && z[1] === r[1] && r[2] <= z[3] + 1e-9) z[3] = Math.max(z[3], r[3]); else o.push(r.slice()); } return o; };
  /** Ghi các khe vào đối tượng */
  function setGaps(e, T, R) {
    const at = (t, k, s) => { const a = t.P[k], b = t.P[k + 1]; return G.add(a, G.mul(G.norm(G.sub(b, a)), s)); }, of = (l, n) => { const i = T.findIndex((t) => t.l === l && t.n === n), L = R.filter((r) => r[0] === i).map((r) => [r[1], at(T[i], r[1], r[2]), at(T[i], r[1], r[3])]); return L.length ? L : undefined; };
    e.L = e.L.map((l, i) => { const b = of(i, -1), o = Object.assign({}, l, { br: b && b.map((q) => q.slice(1)), ln: l.ln.map((n, j) => { const z = Object.assign({}, n, { br: of(i, j) }); if (!z.br) delete z.br; return z; }) }); if (!o.br) delete o.br; return o; }); return e;
  }
  /** Các khe đang lưu trong đối tượng, cùng dạng với gapsOf */
  function stored(e, T) { const R = []; T.forEach((t, i) => { const l = e.L[t.l], B = t.n < 0 ? (l.br || []).map((q) => [0, ...q]) : l.ln[t.n].br || []; for (const [k, a, b] of B) if (t.P[k + 1]) { const o = t.P[k], u = G.norm(G.sub(t.P[k + 1], o)), s = [G.dot(G.sub(a, o), u), G.dot(G.sub(b, o), u)].sort((x, y) => x - y); R.push([i, k, ...s]); } }); return merge(R); }
  const same = (A, B) => { const t = (r) => 1e-6 * Math.max(1, Math.abs(r[3])); return A.length === B.length && A.every((r, i) => r[0] === B[i][0] && r[1] === B[i][1] && Math.abs(r[2] - B[i][2]) < t(r) && Math.abs(r[3] - B[i][3]) < t(r)); };
  const near = (e, doc, g, list) => { const b = E.bbox(e, doc); return CAD.Spatial.query(doc, list || doc.entities, b, g).filter((x) => x !== e && x.id !== e.id && (!doc.isVisible || doc.isVisible(x))); };
  /** Ngắt e tại chỗ cắt các đối tượng objs (null: mọi đối tượng cắt qua). keep: giữ cả khe đang có. Trả về số khe */
  function breakAt(e, doc, objs, keep) { const T = tracks(e), g = gapOf(e, doc); if (!(g > 0)) return 0; const N = (objs || near(e, doc, g)).flatMap((x) => gapsOf(T, x, doc, g)); if (!N.length && objs) return 0; setWait(e, keep ? waits(e, doc).filter((i) => !(objs || []).some((x) => x.id === i)) : []); const R = merge([...(keep ? stored(e, T) : []), ...N]); setGaps(e, T, R); return N.length; }
  /** Ngắt giữa hai điểm (chiếu lên nhánh gần nhất) */
  function breakManual(e, doc, a, b) {
    const T = tracks(e), J = (t, p) => { let best = null, s = 0; for (let k = 1; k < t.P.length; k++) { const A = t.P[k - 1], n = G.dist(A, t.P[k]); if (n < 1e-12) continue; const u = G.mul(G.sub(t.P[k], A), 1 / n), v = Math.max(0, Math.min(n, G.dot(G.sub(p, A), u))), d = G.dist(p, G.add(A, G.mul(u, v))); if (!best || d < best.d - 1e-12) best = { d, s: s + v }; s += n; } return best; };
    let bi = -1, bd = Infinity; T.forEach((t, i) => { const x = J(t, a), y = J(t, b); if (x && y && x.d + y.d < bd - 1e-9) { bd = x.d + y.d; bi = i; } }); if (bi < 0) return 0; const t = T[bi], [s0, s1] = [J(t, a).s, J(t, b).s].sort((x, y) => x - y), N = []; let s = 0; for (let k = 1; k < t.P.length; k++) { const n = G.dist(t.P[k - 1], t.P[k]), p = Math.max(0, s0 - s), q = Math.min(n, s1 - s); if (q - p > 1e-9) N.push([bi, k - 1, p, q]); s += n; }
    if (N.length) setGaps(e, T, merge([...stored(e, T), ...N])); return N.length;
  }
  const clear = (e) => { const h = hasBr(e); if (h) setGaps(e, tracks(e), []); const w = !!e.brw; setWait(e, []); return h || w; };
  /** Đối tượng liên kết đang không cắt qua: còn trong bản vẽ; ghi danh sách mới (trống: bỏ) */
  const waits = (e, doc) => (e.brw || []).filter((i) => doc.get(i)), setWait = (e, W) => { if (W.length) e.brw = W; else delete e.brw; };
  /** Tính lại khe từ các đối tượng liên kết: { N: khe đã gộp, W: id đang không cắt qua } */
  function regap(T, ids, doc, g, fn = gapsOf) { const N = [], W = []; for (const i of ids) { const x = doc.get(i); if (!x) continue; const q = fn(T, x, doc, g); if (q.length) N.push(...q); else W.push(i); } return { N: merge(N), W }; }
  const sameW = (e, W) => { const A = e.brw || []; return A.length === W.length && A.every((i, k) => i === W[k]); };
  /** Như link, ids thêm các đối tượng đang chờ */
  const linked = (e, doc, list) => { const L = link(e, doc, list); L.ids = [...new Set([...L.ids, ...(e.brw || [])])]; return L; };
  /** Chia khe của e: { ids: đối tượng gây ra đúng trọn khe, auto: các khe đó, hand: khe đặt tay hoặc không còn khớp (để yên) } */
  function link(e, doc, list, T = tracks(e)) { const S = stored(e, T), g = gapOf(e, doc); let C = []; if (!S.length || !(g > 0)) return { ids: [], auto: [], hand: S }; const inS = (r) => S.some((s) => s[0] === r[0] && s[1] === r[1] && s[2] <= r[2] + 1e-6 * Math.max(1, r[3]) && s[3] >= r[3] - 1e-6 * Math.max(1, r[3])); for (const x of near(e, doc, g, list)) { const q = gapsOf(T, x, doc, g); if (q.length && q.every(inS)) C.push([x.id, q]); }
    for (;;) { const N = merge(C.flatMap((c) => c[1])), full = S.filter((s) => N.some((r) => same([r], [s]))), K = C.filter((c) => c[1].every((r) => full.some((s) => s[0] === r[0] && s[1] === r[1] && s[2] <= r[2] + 1e-6 * Math.max(1, r[3]) && s[3] >= r[3] - 1e-6 * Math.max(1, r[3])))); if (K.length === C.length) return { ids: C.map((c) => c[0]), auto: full, hand: S.filter((s) => !full.includes(s)) }; C = K; } }
  const lens = (T) => T.map((t) => t.P.slice(1).map((p, i) => G.dist(t.P[i], p)));
  /** Khe đặt tay sau khi sửa: cùng số nhánh, số đỉnh thì theo tỉ lệ trên đoạn của nó (kéo đỉnh, đổi độ dài); khác thì lấy khe còn trong đối tượng */
  function handNow(e, T, q) { const B = lens(T); if (B.length === q.n.length && B.every((b, i) => b.length === q.n[i].length)) return q.hand.map(([i, k, a, b]) => { const f = B[i][k] / (q.n[i][k] || 1); return [i, k, a * f, b * f]; }).filter((r) => r[3] - r[2] > 1e-9); return stored(e, T).filter((r) => !q.auto.some((a) => same([[r[0], r[1], r[2], r[3]]], [[r[0], a[1], a[2], a[3]]]))); }

  /* ---------- Khe đi theo đối tượng khi sửa ---------- */
  const B0 = CAD.Leader.before, A0 = CAD.Leader.after, hold = new Set();
  CAD.Leader.before = (doc) => { const R = B0(doc); R.k = []; hold.clear(); for (const e of doc.entities) if (e.type === 'mleader' && (e.brw || hasBr(e))) { const q = linked(e, doc); q.n = lens(tracks(e)); R.k.push([e.id, q]); } return R; };
  CAD.Leader.after = (doc, R) => {
    let n = A0(doc, R); if (!R.k || R.L !== doc.entities) { hold.clear(); return n; } const ch = [];
    for (const [id, q] of R.k) { const e = doc.get(id); if (!e || !ML.is(e) || hold.has(id)) continue; const T = tracks(e), r = regap(T, q.ids, doc, gapOf(e, doc)), H = q.hand.length ? handNow(e, T, q) : [], N = H.length ? merge([...r.N, ...H]) : r.N, W = H.length ? q.ids.filter((i) => { const x = doc.get(i); return x && gapsOf(T, x, doc, gapOf(e, doc)).every((z) => H.some((s) => s[0] === z[0] && s[1] === z[1] && s[2] <= z[2] + 1e-9 && s[3] >= z[3] - 1e-9)); }) : r.W, eq = same(N, stored(e, T)); if (eq && sameW(e, W)) continue; setWait(e, W); if (!eq) { setGaps(e, T, N); ch.push(id); } }
    for (let i = doc.entities.length - 1; i >= 0; i--) { const e = doc.entities[i]; if (!(e.id >= R.id)) break; if (e.brw && ML.is(e) && !hold.has(e.id)) delete e.brw; } // bản chép không kèm liên kết đang chờ
    hold.clear(); if (ch.length) doc.touch(ch); return n + ch.length;
  };
  Object.assign(ML, { align, collect, frame, reside, breakAt, breakManual, clearBreaks: clear, hasBr, hold: (e) => hold.add(e.id), link, linked, solids, gapsOf, regap, waits, setWait, sameW,
    /** Đọc từ tệp (BREAKDATA): khe đã có sẵn trong đối tượng, chỉ cần nhớ các đối tượng liên kết đang không cắt qua */
    loadWait(e, doc, objs) { const A = link(e, doc).ids; setWait(e, gapOf(e, doc) > 0 ? objs.map((x) => x.id).filter((i) => !A.includes(i)) : []); },
    /** Khe đặt tay hand (của link) để ghi tệp: [[số của nhánh, đầu, cuối]…]. Như AutoCAD 2026: số ghi ở nhánh (mã 91), khe ở đoạn ngang mang số nhỏ nhất trong cụm */
    handGaps(e, hand) { if (!hand.length) return []; const T = tracks(e), no = (l, j) => (l.ln[j].F[91] == null ? j : l.ln[j].F[91]); return hand.map(([i, k, a, b]) => { const t = T[i], l = e.L[t.l], A = t.P[k], u = G.norm(G.sub(t.P[k + 1], A)); return [t.n < 0 ? (l.ln.length ? Math.min(...l.ln.map((_, j) => no(l, j))) : 0) : no(l, t.n), G.add(A, G.mul(u, a)), G.add(A, G.mul(u, b))]; }); }, mergeGaps: merge });
})(globalThis.CAD = globalThis.CAD || {});
