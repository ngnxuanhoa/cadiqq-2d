/* CADIQQ - Khối (BLOCK / INSERT) và thư viện ký hiệu chuyên ngành */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M;

  /** Ma trận lật của khối động (đối xứng qua đường p1-p2 trong toạ độ khối) khi tham chiếu bật "lật" */
  const flipMatrix = (e, blk) => {
    const F = blk && blk.dyn && blk.dyn.flip; if (!F || F.keys || !e.dyn || !e.dyn.flip) return null; // lật theo khoá (khối AutoCAD): lật trong dynEnts
    return G.dist(F.p1, F.p2) > 1e-12 ? M.mirror(F.p1, F.p2) : null;
  };
  /** Ma trận của một tham chiếu khối: T(p)·R(rot)·S(sx,sy)·[Lật]·T(-base) */
  const insMatrix = (e, blk) => {
    let m = M.translate(-(blk.base ? blk.base.x : 0), -(blk.base ? blk.base.y : 0));
    const fm = flipMatrix(e, blk); if (fm) m = M.mul(m, fm);
    m = M.mul([e.sx == null ? 1 : e.sx, 0, 0, e.sy == null ? 1 : e.sy, 0, 0], m); if (e.sh) m = M.mul([1, 0, e.sh, 1, 0, 0], m); // e.sh: khối trên mặt phẳng nghiêng (CAD.Curves.tilt)
    m = M.mul(M.rotate({ x: 0, y: 0 }, e.rot || 0), m);
    return M.mul(M.translate(e.p.x, e.p.y), m);
  };
  /** Ma trận tham chiếu tách làm hai: f = phép lật của khối động (chữ vẫn đọc được), m = phần còn lại (tham chiếu lật thì chữ soi gương) */
  const splitFlip = (e, blk, m) => { const f = flipMatrix(e, blk); return f ? { f, m: M.mul(m, f) } : { f: null, m }; };
  const placed = (t, Q) => E.place(Q.f ? E.transform(t, Q.f) : t, Q.m);
  const minv = (m) => { const d = M.det(m); if (Math.abs(d) < 1e-300) return null; const a = m[3] / d, b = -m[1] / d, c = -m[2] / d, dd = m[0] / d; return [a, b, c, dd, -(a * m[4] + c * m[5]), -(b * m[4] + dd * m[5])]; };
  const docOf = (doc) => doc || CAD.curDoc;
  const blockOf = (e, doc) => { const d = docOf(doc); return d && d.blocks ? d.blocks[String(e.name).toUpperCase()] : null; };

  /* ---------- Thuộc tính khối (ATTDEF trong định nghĩa, giá trị ATTRIB lưu ở tham chiếu: e.atts[TAG]) ---------- */
  const attAsText = (a, text) => ({ type: 'text', p: a.p, h: a.h || 2.5, rot: a.rot || 0, text: text == null ? '' : String(text), ha: a.ha || 0, va: a.va || 0, wf: a.wf, style: a.style, ob: a.ob, layer: a.layer, color: a.color, lt: a.lt, lw: a.lw, ...(a.tr != null ? { tr: a.tr } : null), ...(a.sk ? { sk: a.sk } : null) });
  const tagKey = (t) => String(t || '').trim().toUpperCase();
  /** Các định nghĩa thuộc tính của khối */
  const attDefs = (blk) => (blk && blk.ents ? blk.ents.filter((x) => x.type === 'attdef') : []);
  /** Thuộc tính "mồ côi" của tham chiếu (ATTRIB không có ATTDEF trong khối, đọc từ file): e.xatts → dạng ATTDEF (toạ độ khối).
   *  Tag trùng ATTDEF của khối thì ATTDEF thắng. */
  const xdefs = new WeakMap(), NOX = Object.freeze([]);
  function xattDefs(e, blk) {
    const X = e.xatts; if (!X || !X.length) return NOX;
    let c = xdefs.get(X); if (c && c.blk === blk && c.n === X.length) return c.list;
    const have = new Set(attDefs(blk).map((a) => tagKey(a.tag)));
    const list = X.filter((x) => !have.has(tagKey(x.tag))).map((x) => ({ type: 'attdef', tag: x.tag, def: '', p: x.p, h: x.h || 2.5, rot: x.rot || 0, ha: x.ha || 0, va: x.va || 0, wf: x.wf, ...(x.style ? { style: x.style } : null), ...(x.ob != null ? { ob: x.ob } : null), ...(x.sk ? { sk: x.sk } : null), hidden: !!x.hidden,
      layer: x.layer || '0', color: x.color == null ? 'BYLAYER' : x.color, lt: x.lt || 'BYLAYER', lw: x.lw == null ? -1 : x.lw }));
    xdefs.set(X, { blk, n: X.length, list }); return list;
  }
  /** Giá trị một thuộc tính của tham chiếu (hằng số → giá trị mặc định) */
  const attValue = (e, a) => { if (a.constant) return a.def || ''; const v = e.atts && e.atts[tagKey(a.tag)]; return v == null ? (a.def || '') : v; };
  /** Giá trị mặc định cho mọi thuộc tính của khối */
  const defaultAtts = (blk) => { const o = {}; for (const a of attDefs(blk)) if (!a.constant) o[tagKey(a.tag)] = a.def || ''; return o; };
  /** Định nghĩa thuộc tính đặt tại vị trí riêng của tham chiếu (e.attPos[TAG], toạ độ khối — kéo grip thuộc tính hoặc ATTRIB đã dời trong AutoCAD) */
  const attPlaced = (e, a) => {
    const k = tagKey(a.tag), q = e.attPos && e.attPos[k], f = e.attFit && e.attFit[k]; if (!q && !f) return a; const o = Object.assign({}, a); if (q) { o.p = { x: q.x, y: q.y }; if (q.r != null) { o.rot = q.r; if (q.b) o.sk = [-1, 0]; else delete o.sk; } } // r, b: hướng riêng, soi gương riêng
    if (f) { if (f.h > 0) o.h = (a.h || 2.5) * f.h; if (f.wf > 0) o.wf = (a.wf || 1) * f.wf; } return o; // f: cỡ chữ riêng (hệ số cao chữ, bề rộng chữ) — tự co cho vừa ô, hoặc sửa bằng EATTEDIT trong AutoCAD
  };
  /** Chữ khung tên đã tự dời (Layout.TBT.fit), cất vào XDATA: { TAG: [x, y, chỗ cũ] }; null: không có */
  const fitMem = (e) => { let o = null; for (const k in e.attFit || {}) { const f = e.attFit[k]; if (f.at) (o || (o = {}))[k] = [f.at.x, f.at.y, f.was || 0]; } return o; };
  /** Chế độ hiện thuộc tính (ATTDISP): N = theo định nghĩa, ON = hiện cả thuộc tính ẩn, OFF = ẩn hết */
  const attMode = (d) => (d && d.attMode) || 'N';

  /* ---------- Khối động (cơ bản): trạng thái hiển thị, lật, kéo giãn tuyến tính ---------- */
  /** Kéo giãn các điểm nằm trong khung R của một đối tượng (đối tượng nằm trọn trong khung thì dời cả) */
  /** d: độ dời {x, y} hoặc ma trận (kéo giãn cực: điểm trong khung quay + dời) */
  /** rm (kéo giãn cực): điểm ngoài khung của đối tượng có chạm khung vẫn quay quanh gốc, như AutoCAD */
  /** Kéo giãn trong khối động: đỉnh nào nằm trong khung là xét theo hình ở định nghĩa (o) — AutoCAD nhớ theo đỉnh, hành động trước đã dời đỉnh ra ngoài khung vẫn kéo được. null: loại không xét được theo đỉnh */
  function stretchAs(e, o, R, d, doc) {
    if (o.type !== e.type) return null; const inR = (p) => p.x >= R.minx - 1e-9 && p.x <= R.maxx + 1e-9 && p.y >= R.miny - 1e-9 && p.y <= R.maxy + 1e-9; const m = M.translate(d.x, d.y), mv = (p, q) => (q && inR(q) ? Object.assign({}, p, M.apply(m, p)) : p);
    if (E.inRect(o, R, doc)) return E.transform(e, m);
    if (e.type === 'line') { e.p1 = mv(e.p1, o.p1); e.p2 = mv(e.p2, o.p2); return e; }
    if ((e.type === 'pline' || e.type === 'solid') && e.pts.length === o.pts.length) { e.pts = e.pts.map((p, i) => mv(p, o.pts[i])); return e; }
    if (e.type === 'hatch' && e.loops.length === o.loops.length && e.loops.every((l, i) => l.length === o.loops[i].length)) { e.loops = e.loops.map((l, i) => l.map((p, j) => mv(p, o.loops[i][j]))); return e; }
    if (e.type === 'circle') return inR(o.c) ? E.transform(e, m) : e;
    if (e.type === 'text' || e.type === 'attdef' || e.type === 'insert' || e.type === 'point') return inR(o.p) ? E.transform(e, m) : e;
    return null;
  }
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function stretchEnt(e, R, d, doc, rm) {
    const inR = (p) => p.x >= R.minx - 1e-9 && p.x <= R.maxx + 1e-9 && p.y >= R.miny - 1e-9 && p.y <= R.maxy + 1e-9;
    const m = Array.isArray(d) ? d : M.translate(d.x, d.y); const tr = !Array.isArray(d) || (Math.abs(m[0] - 1) < 1e-12 && Math.abs(m[1]) < 1e-12 && Math.abs(m[2]) < 1e-12 && Math.abs(m[3] - 1) < 1e-12);
    const mv = (p) => M.apply(m, p); const set = (p) => { const q = mv(p); p.x = q.x; p.y = q.y; };
    if (rm && !E.inRect(e, R, doc)) {
      const at = (p) => (inR(p) ? mv(p) : M.apply(rm, p)), sv = (p) => { const q = at(p); p.x = q.x; p.y = q.y; };
      if (e.type === 'line') { if (inR(e.p1) || inR(e.p2)) { e.p1 = at(e.p1); e.p2 = at(e.p2); } return e; }
      if (e.type === 'pline' || e.type === 'solid') { if (e.pts.some(inR)) e.pts.forEach(sv); return e; }
      if (e.type === 'hatch') { if (e.loops.some((l) => l.some(inR))) e.loops.forEach((l) => l.forEach(sv)); return e; }
    }
    if (E.inRect(e, R, doc)) return E.transform(e, m);
    if (e.inf) return inR(e.o) ? E.transform(e, m) : e;
    if (e.type === 'line') { if (inR(e.p1)) e.p1 = mv(e.p1); if (inR(e.p2)) e.p2 = mv(e.p2); }
    else if (e.type === 'pline') e.pts.forEach((p) => { if (inR(p)) set(p); });
    else if (tr && E.stretchCurve && E.stretchCurve(e, inR, { x: m[4], y: m[5] })) { /* elip / spline */ }
    else if (e.type === 'solid') e.pts = e.pts.map((p) => (inR(p) ? mv(p) : p));
    else if (e.type === 'hatch') e.loops.forEach((l) => l.forEach((p) => { if (inR(p)) set(p); }));
    else if (e.type === 'dim' && e.p1) { ['p1', 'p2', 'p3', 'tp'].forEach((k) => { if (e[k] && inR(e[k])) e[k] = mv(e[k]); }); }
    else if (e.type === 'arc') {
      const s = G.polar(e.c, e.a1, e.r), en = G.polar(e.c, e.a2, e.r), md = G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r);
      const q = [s, md, en].map((p) => (inR(p) ? mv(p) : p)); const ar = G.arc3P(q[0], q[1], q[2]); if (ar) Object.assign(e, ar);
    } else if ((e.type === 'circle' && inR(e.c)) || ((e.type === 'text' || e.type === 'attdef' || e.type === 'insert' || e.type === 'point') && inR(e.p))) E.transform(e, m);
    return e;
  }
  /* ----- Tham số XY (kéo giãn theo hai trục + mảng hàng/cột), cực (khoảng cách + góc), bảng tra ----- */
  /** Giá trị XY của tham chiếu: {x, y} tính từ p1 (toạ độ khối) */
  const xyVal = (D, e) => { const v = e && e.dyn && e.dyn.xy; return v && isFinite(v.x) && isFinite(v.y) ? { x: +v.x, y: +v.y } : G.sub(D.xy.p2, D.xy.p1); };
  /** Giá trị cực của tham chiếu: {d, a} */
  const polarVal = (D, e) => { const v = e && e.dyn && e.dyn.polar; return v && v.d > 0 && isFinite(v.a) ? { d: +v.d, a: +v.a } : { d: G.dist(D.polar.p1, D.polar.p2), a: G.ang(D.polar.p1, D.polar.p2) }; };
  /** Ma trận kéo giãn cực: quay quanh p1 theo góc đổi, rồi dời theo hướng mới phần khoảng cách đổi */
  const polarMatrix = (D, e) => {
    const P = D.polar, v = polarVal(D, e); const d0 = G.dist(P.p1, P.p2), a0 = G.ang(P.p1, P.p2);
    if (Math.abs(v.d - d0) < 1e-12 && Math.abs(G.normAng(v.a - a0)) < 1e-12) return null;
    return M.mul(M.translate(Math.cos(v.a) * (v.d - d0), Math.sin(v.a) * (v.d - d0)), M.rotate(P.p1, v.a - a0));
  };
  /** Số cột × hàng của mảng XY */
  const xyN = (v, A) => { const f = (L, g) => (g > 1e-12 ? Math.min(1000, Math.floor(Math.abs(L) / g + 1e-9)) : 1), nx = f(v.x, A.gx), ny = f(v.y, A.gy); return nx && ny ? { nx, ny } : { nx: 1, ny: 1 }; }; // một chiều ngắn hơn bước: AutoCAD không lặp chiều nào cả
  const xyCount = (D, e) => xyN(xyVal(D, e), D.xy.array);
  /** Các bảng tra của khối: D.lookup là bảng đầu, D.lookups là các bảng thêm ({ rows, name, at, id }) */
  const lookTables = (D) => (D ? [D.lookup, ...(D.lookups || [])].filter((T) => T && T.rows && T.rows.length) : []);
  /** Mỗi bảng tra có một số riêng (id): cột của bảng thuộc tính trỏ tới bảng tra theo số này */
  const lookIds = (D) => { const L = lookTables(D); let m = L.reduce((a, T) => Math.max(a, T.id || 0), 0); for (const T of L) if (T.id == null) T.id = ++m; return D; };
  const setLookTables = (D, L) => { delete D.lookup; delete D.lookups; if (L.length) D.lookup = L[0]; if (L.length > 1) D.lookups = L.slice(1); lookIds(D); };
  const lookName = (T, i) => T.name || (i ? 'Lookup' + (i + 1) : 'Lookup');
  /** Dòng bảng tra khớp giá trị hiện tại của tham chiếu (hoặc null: "tuỳ chỉnh"); không nêu bảng: bảng đầu */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function lookupRow(blk, e, T0) {
    const D = blk.dyn, T = T0 || (D && D.lookup); if (!T || !T.rows || !T.rows.length) return null;
    const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
    const cur = { dist: D.stretch ? stretchLen(D, e) : null, ang: D.rot ? (e.dyn && typeof e.dyn.ang === 'number' ? e.dyn.ang : D.rot.a0 || 0) : null, flip: !!(e.dyn && e.dyn.flip),
      vis: D.vis && D.vis.states && D.vis.states.length ? visState(blk, e).name : null, xy: D.xy ? xyVal(D, e) : null, polar: D.polar ? polarVal(D, e) : null };
    return T.rows.find((r) => Object.entries(r.v || {}).every(([k, v]) => {
      if (k === 'dist') return cur.dist != null && near(cur.dist, v); if (k === 'ang') return cur.ang != null && near(G.normAng(cur.ang), G.normAng(v));
      if (k === 'flip') return cur.flip === !!v; if (k === 'vis') return cur.vis === v;
      if (k === 'gv') { if (!D.ag) return false; const R = agRun(blk, e, null, []); return Object.entries(v).every(([id, x]) => { const y = R.vals[id]; return typeof x === 'number' ? typeof y === 'number' && near(x, y) : typeof x === 'boolean' ? y === x : x && x.d != null ? !!y && near(x.d, y.d) && near(G.normAng(x.a), G.normAng(y.a)) : !!y && near(x.x, y.x) && near(x.y, y.y); }); }
      if (k === 'xy') return cur.xy && near(cur.xy.x, v.x) && near(cur.xy.y, v.y); if (k === 'polar') return cur.polar && near(cur.polar.d, v.d) && near(G.normAng(cur.polar.a), G.normAng(v.a));
      return true;
    })) || null;
  }
  /** Áp một dòng bảng tra vào tham chiếu */
  const applyLookup = (e, row) => { const v = JSON.parse(JSON.stringify(row.v || {})); if (v.gv) v.gv = Object.assign({}, (e.dyn && e.dyn.gv) || {}, v.gv); e.dyn = Object.assign({}, e.dyn || {}, v); return e; };
  /** Độ dời của tham số kéo giãn khi khoảng cách = dist */
  const stretchDelta = (S, dist) => {
    const L0 = G.dist(S.p1, S.p2); if (!(L0 > 1e-12) || typeof dist !== 'number' || !isFinite(dist) || Math.abs(dist - L0) < 1e-12) return null;
    return G.mul(G.norm(G.sub(S.p2, S.p1)), dist - L0);
  };
  /** Trạng thái hiển thị đang dùng của tham chiếu */
  const visState = (blk, e) => { const V = blk.dyn && blk.dyn.vis; if (!V || !V.states || !V.states.length) return null; return V.states.find((s) => s.name === (e && e.dyn && e.dyn.vis)) || (V.def && V.states.find((s) => s.name === V.def)) || V.states[0]; };
  /* ----- Khối động tổng quát (theo đồ thị AutoCAD): nhiều tham số cùng loại, Point + Move, Scale, chuỗi hành động -----
   * D.ag = { params: [{ id, t: 'lin'|'pt'|'xy'|'rot'|'flip'|'pol'|'al'|'bp', p1, p2, name, label }],  (al: căn theo đối tượng khác, bp: điểm gốc — không có giá trị)
   *          acts: [{ t: 'stretch'|'move'|'scale'|'rot'|'flip'|'array', pid, px, py, keys, sel, frame, mul, ang, dep, off, bp, prm, pp, gap, gx, gy }] }
   * Giá trị riêng của từng tham số ở tham chiếu: e.dyn.gv[id] — lin: chiều dài; pt: độ dời {x, y}; xy: {x, y}; rot: góc (rad); flip: true/false.
   * Hành động chạy theo thứ tự đồ thị; prm (id tham số) / pp ([id, chỉ số điểm]) là các tham số bị hành động kéo theo (chuỗi). */
  const agParam = (D, id) => D.ag.params.find((P) => P.id === id);
  /** Giá trị mặc định (theo định nghĩa) của tham số */
  const agDefault = (P) => (P.t === 'al' || P.t === 'bp' ? null : P.t === 'lin' ? G.dist(P.p1, P.p2) : P.t === 'pt' ? { x: 0, y: 0 } : P.t === 'xy' ? G.sub(P.p2, P.p1) : P.t === 'rot' ? G.normAng(G.ang(P.p1, P.p2)) : P.t === 'flip' ? false : P.t === 'pol' ? { d: G.dist(P.p1, P.p2), a: G.normAng(G.ang(P.p1, P.p2)) } : null); // pol: { d: khoảng cách, a: góc }
  const agValid = (P, v) => (P.t === 'pol' ? !!v && v.d > 0 && isFinite(v.d) && isFinite(v.a) : P.t === 'lin' ? typeof v === 'number' && isFinite(v) : P.t === 'flip' ? typeof v === 'boolean' : P.t === 'rot' ? typeof v === 'number' && isFinite(v) : !!v && isFinite(v.x) && isFinite(v.y));
  /** Đánh giá: trả { list, pos: id → {p1, p2} (vị trí điểm tham số sau đánh giá), vals } — st: vị trí điểm đã lưu (đọc từ AutoCAD) để suy ra giá trị */
  const AGP = { lin: 0, pt: 1, xy: 2, rot: 3, flip: 4, pol: 5, al: 6, bp: 7 }, AGA = { stretch: 0, move: 1, scale: 2, rot: 3, flip: 4, pstretch: 5, array: 6 };
  function agRun(blk, e, doc, list, st) { // giá trị, vị trí tham số và phép biến đổi của từng hành động tính bằng Rust (rust/glkern/src/dynb.rs); ở đây chỉ áp vào đối tượng của list ([]: chỉ cần giá trị, vị trí)
    const A = blk.dyn.ag, PR = A.params, AC = A.acts, gv = (e && e.dyn && e.dyn.gv) || {}, ix = new Map(); PR.forEach((P, i) => { if (!ix.has(P.id)) ix.set(P.id, i); });
    const at = (id) => (ix.has(id) ? ix.get(id) : -1), key = new Map(), kn = (k) => { if (!key.has(k)) key.set(k, key.size); return key.get(k); }, L = [PR.length, AC.length, st ? 1 : 0], pt = (p) => L.push(p ? p.x : 0, p ? p.y : 0);
    for (const P of PR) {
      const v = gv[P.id], ok = v != null && agValid(P, v); L.push(P.t in AGP ? AGP[P.t] : 6); pt(P.p1); L.push(P.p2 ? 1 : 0); pt(P.p2); L.push(P.mid ? 1 : 0, ok ? 1 : 0);
      if (!ok) L.push(0, 0); else if (P.t === 'pol') L.push(v.d, v.a); else if (typeof v === 'object') L.push(v.x, v.y); else L.push(+v, 0);
      if (st) { const s = st[P.id]; L.push(s ? 1 : 0, s && s.p1 ? 1 : 0); pt(s && s.p1); L.push(s && s.p2 ? 1 : 0); pt(s && s.p2); L.push(s && s.flip ? 1 : 0); }
    }
    for (const a of AC) {
      const f = a.frame, prm = (a.prm || []).map(at).filter((i) => i >= 0), pp = (a.pp || []).filter((q) => ix.has(q[0])), ax = (s, d, r) => (/^Base/i.test(s || '') ? 1 : 0) | (r.test(s || d) ? 2 : 0);
      L.push(AGA[a.t], at(a.pid), a.dep ? 1 : 0, a.bpid == null ? -1 : at(a.bpid), a.k ? kn(a.k) : -1); pt(a.bp); pt(a.off); L.push(ax(a.px, 'X', /X/i), ax(a.py, 'Y', /Y/i), a.mul == null ? 1 : a.mul, a.ang || 0, f ? 1 : 0, f ? f.minx : 0, f ? f.maxx : 0, f ? f.miny : 0, f ? f.maxy : 0, a.gap || 0, a.gx || 0, a.gy || 0);
      L.push(prm.length, ...prm, pp.length); for (const [id, idx] of pp) L.push(at(id), idx.length, ...idx); const ka = a.ka || []; L.push(ka.length, ...ka.map(kn));
    }
    const R = CAD.Curves.kern(L, 'dyn_run'); if (!R.length) throw new Error('WebAssembly: glkern'); let i = 1; const mat = () => Array.from(R.subarray(i, (i += 6)));
    const base = (k) => String(k).replace(/#\d+$/, ''), frame = () => { const [x0, x1, y0, y1] = R.subarray(i, (i += 4)); return { minx: x0, maxx: x1, miny: y0, maxy: y1 }; }; let om = null; const org = () => om || (om = new Map((blk.ents || []).filter((x) => x.bk).map((x) => [x.bk, x])));
    const has = (L1, f = base) => { const s = new Set(L1 || []); return (x) => x.bk && s.has(f(x.bk)); }, put = (ok, m) => { list = list.map((x) => (ok(x) ? E.transform(E.clone(x), m) : x)); };
    for (let n = R[0]; n > 0; n--) {
      const a = AC[R[i++]], k = R[i++];
      if (k === 0) put(has(a.keys), mat());
      else if (k === 1) { const dd = { x: R[i], y: R[i + 1] }; i += 2; const F = frame(), ok = a.sel ? has(a.sel) : () => true; list = list.map((x) => { if (!ok(x)) return x; const o = x.bk && org().get(x.bk); return (o && stretchAs(E.clone(x), o, a.frame, dd, doc)) || stretchEnt(E.clone(x), F, dd, doc); }); }
      else if (k === 2) { const m = mat(), rm = mat(), F = frame(), turn = has(a.keys), ok = a.sel ? has(a.sel) : () => true; list = list.map((x) => (turn(x) ? E.transform(E.clone(x), rm) : a.frame && ok(x) ? stretchEnt(E.clone(x), F, m, doc, rm) : x)); }
      else if (k === 3) { const src = list.filter(has(a.keys, (q) => q)), add = []; for (let c = R[i++]; c > 0; c--, i += 3) { const m = M.translate(R[i + 1], R[i + 2]); for (const x of src) { const cl = E.transform(E.clone(x), m); cl.bk = x.bk + '#' + R[i]; add.push(cl); } } list = list.concat(add); }
      else put(() => true, mat()); // điểm gốc nằm trong tập chọn của hành động: hình dời để điểm gốc vẫn ở điểm chèn
    }
    const pos = {}, vals = {}, ax = {}; for (const P of PR) {
      const [x1, y1, x2, y2, t, a, b, n] = R.subarray(i, i + 8); i += 8; pos[P.id] = { p1: { x: x1, y: y1 }, p2: P.p2 ? { x: x2, y: y2 } : null }; vals[P.id] = t === 0 ? (!(st && st[P.id]) && gv[P.id] != null && agValid(P, gv[P.id]) ? gv[P.id] : null) : t === 1 ? a : t === 2 ? { x: a, y: b } : t === 3 ? a === 1 : { d: a, a: b }; ax[P.id] = Array.from(R.subarray(i, (i += n)));
    }
    // tham số đã bị lật theo: góc / XY tính trong hệ của chính nó như AutoCAD — ax: góc các trục đối xứng đã qua
    const O = { x: 0, y: 0 }, turn = (P, q, back) => { const T = ax[P.id] || []; for (const a of back ? T.slice().reverse() : T) q = M.apply(M.mirror(O, G.polar(O, a, 1)), q); return q; };
    const sh = { x: R[i++], y: R[i++] }, bases = {}; AC.forEach((a, k) => { if (a.k && !a.dep) bases[a.k] = { x: R[i + 2 * k], y: R[i + 2 * k + 1] }; }); // tâm độc lập đã đi theo các hành động khác
    return { list, pos, vals, sh, bases, loc: (P, q) => turn(P, q, true), glb: (P, q) => turn(P, q) };
  }
  /** Giá trị riêng của các tham số suy từ vị trí điểm đã lưu (AutoCAD) → e.dyn.gv */
  const agFromStored = (blk, st, doc) => agRun(blk, { dyn: {} }, doc, [], st).vals;
  /** Phần giá trị khác mặc định của các tham số (từ vị trí điểm AutoCAD đã lưu) */
  const agDiff = (blk, st, doc) => { const v = agFromStored(blk, st, doc), o = {}; for (const P of blk.dyn.ag.params) { const a = v[P.id], b = agDefault(P); if (P.t === 'pol' ? Math.abs(a.d - b.d) > 1e-9 * Math.max(1, b.d) || Math.abs(Math.sin((a.a - b.a) / 2)) > 1e-10 : JSON.stringify(a) !== JSON.stringify(b)) o[P.id] = a; } return o; };
  /** Điểm gốc khai báo bằng tham số Base Point (toạ độ khối) hoặc null */
  const basePt = (D) => { const P = D && (D.ag ? D.ag.params.find((q) => q.t === 'bp') : null); return P ? P.p1 : (D && D.bp) || null; };
  /** Đổi tham số của tham chiếu mà hình giữ nguyên chỗ: điểm gốc bị hành động kéo theo thì điểm chèn đi theo nó (như AutoCAD) */
  function keepPlace(e, doc, fn, raw) { // raw: nhãn dòng của bảng thuộc tính do nơi gọi lo
    const b0 = blockOf(e, docOf(doc)), T0 = !raw && b0 && b0.dyn && b0.dyn.cp && b0.dyn.cp.table, lk = !!T0 && T0.cols.some((n) => n === VISCOL || isLookCol(n)), g0 = T0 && T0.free && T0.cols.some(isAgCol) ? dynKey(e, lk) : null;
    const sh = () => { const b = blockOf(e, docOf(doc)); return b && b.dyn && b.dyn.ag && b.dyn.ag.params.some((P) => P.t === 'bp') ? agRun(b, e, doc, []).sh : { x: 0, y: 0 }; };
    const a = sh(); fn(); const d = G.sub(sh(), a); if (Math.abs(d.x) > 1e-12 || Math.abs(d.y) > 1e-12) e.p = G.add(e.p, M.vec(insMatrix(e, blockOf(e, docOf(doc))), d)); if (g0 != null && dynKey(e, lk) !== g0) rowText(e, docOf(doc)); return e;
  }
  const dynKey = (e, vis) => { const v = (e && e.dyn) || {}; return JSON.stringify([v.gv || {}, v.dist, !!v.flip, v.xy, v.ang, v.polar, vis ? v.vis : 0]); }; // vis: kể cả trạng thái hiển thị (bảng tra lái được nó)
  /* ----- Tham số Alignment: { p1, p2, tan } — p1 điểm căn, p1→p2 hướng căn. Kéo grip căn (hoặc chèn khối có p1 trùng điểm gốc) tới gần
   * một đối tượng thì cả tham chiếu xoay theo đối tượng: p1p2 nằm dọc theo đối tượng,
   * thân khối ở phía con trỏ. Kiểu Perpendicular (mặc định) và Tangent (tan) cho cùng kết quả: đã đối chiếu bằng cách kéo grip trong AutoCAD 2027 ----- */
  const alignList = (blk, e, doc) => { const D = blk && blk.dyn; if (!D) return []; if (!D.ag) return D.al || []; const L = D.ag.params.filter((P) => P.t === 'al'); if (!L.length) return []; const R = agRun(blk, e, doc, []); return L.map((P) => ({ p1: R.pos[P.id].p1, p2: R.pos[P.id].p2, tan: P.tan })); };
  const ALIGNABLE = /^(line|pline|arc|circle|ellipse|spline|ray|xline|mline|region|insert)$/;
  /** Điểm gần p nhất trên đối tượng trong khoảng tol và hướng tiếp tuyến ở đó: { q, t } hoặc null */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function nearCurve(doc, p, tol, skip) {
    let b = null, bd = tol; const box = { minx: p.x, miny: p.y, maxx: p.x, maxy: p.y };
    const test = (x) => { for (const P of E.prims(x, doc)) { const q = E.primClosest(P, p), d = G.dist(q, p); if (d < bd || (!b && d <= bd)) { bd = d; b = { q, P, x }; } } };
    for (const x of CAD.Spatial.query(doc, doc.entities, box, tol)) {
      if (skip.includes(x.id) || !ALIGNABLE.test(x.type) || !doc.isVisible(x)) continue;
      if (x.type !== 'insert') test(x); else for (const y of expand(x, doc)) if (ALIGNABLE.test(y.type) && doc.isVisible(y) && boxDist(childBox(y, doc), p) <= tol) test(y);
    }
    if (!b) return null; const P = b.P; let q = b.q, t = P.k === 'L' ? G.norm(G.sub(P.b, P.a)) : G.perp(G.norm(G.sub(q, P.c)));
    if (b.x.type === 'ellipse' || b.x.type === 'spline') { const h = 1e-3 * Math.max(E.primLen(P), 1e-6), A = CAD.Curves.project(b.x, G.add(q, G.mul(t, -h))), B = CAD.Curves.project(b.x, G.add(q, G.mul(t, h))); q = CAD.Curves.project(b.x, p); if (G.dist(A, B) > 1e-12) t = G.norm(G.sub(B, A)); }
    return G.len(t) > 0.5 ? { q, t } : null;
  }
  /** Khoảng bắt đối tượng khi căn (đơn vị bản vẽ); giao diện đặt theo độ phóng */
  let alignTol = null; const setAlignTol = (f) => { alignTol = f; };
  /** Đặt điểm căn của tham chiếu e tại p và xoay theo đối tượng gần đó. al: tham số căn (toạ độ khối, đã đánh giá). Trả về true nếu có căn */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function alignRef(e, al, p, doc, skip) {
    const d = docOf(doc), m = insMatrix(e, blockOf(e, d)), w = M.apply(m, al.p1), u = M.vec(m, G.sub(al.p2, al.p1)), nv = M.vec(m, G.rot(G.sub(al.p2, al.p1), { x: 0, y: 0 }, -Math.PI / 2));
    const N = nearCurve(d, p, alignTol ? alignTol() : 1e-6 * (1 + Math.abs(p.x) + Math.abs(p.y)), [e.id, ...(skip || [])]), to = N ? N.q : p;
    if (N && G.len(u) > 1e-12) {
      const t = N.t, a0 = Math.atan2(u.y, u.x), off = G.sub(p, N.q), side = G.len(off) > 1e-6 * (1 + Math.abs(p.x) + Math.abs(p.y));
      const c = [t, G.mul(t, -1)].map((v) => { let f = Math.atan2(v.y, v.x) - a0; f = Math.atan2(Math.sin(f), Math.cos(f)); return { f, s: side && G.dot(G.rot(nv, { x: 0, y: 0 }, f), off) < 0 ? 1 : 0 }; }).sort((x, y) => x.s - y.s || Math.abs(x.f) - Math.abs(y.f))[0];
      if (Math.abs(c.f) > 1e-12) E.transform(e, M.rotate(w, c.f));
    }
    E.transform(e, M.translate(to.x - w.x, to.y - w.y)); return !!N;
  }
  /** Đang chèn: khối có tham số căn đặt ở điểm gốc thì tham chiếu tự xoay theo đối tượng gần điểm chèn */
  function alignInsert(e, doc) {
    const blk = blockOf(e, docOf(doc)), b = (blk && blk.base) || { x: 0, y: 0 }, al = alignList(blk, e, doc).find((q) => G.dist(q.p1, b) < 1e-6 * (1 + G.dist(q.p1, q.p2))); if (al) alignRef(e, al, G.copy(e.p), doc); return e;
  }
  /** Đối tượng của khối (toạ độ khối) sau khi áp tham số động của tham chiếu e */
  /* ----- Tham số kích thước (D.cp): giá trị riêng của tham chiếu e.dyn.cv[tên]; đổi giá trị thì giải lại ràng buộc của khối ----- */
  const cvSet = (D, e) => { const u = (e.dyn && e.dyn.user) || {}, s = {}; for (const P of D.user || []) if (u[P.name] != null) s[P.name] = P.t === 'ang' ? G.deg(u[P.name]) : u[P.name]; return Object.assign(s, e.dyn && e.dyn.cv); };
  const cpLive = new WeakMap();
  /** L xếp lại theo thứ tự của A khi từng đối tượng trùng hình (khối *U có mảng: AutoCAD ghi các bản sao theo thứ tự khác), null: khác hình */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  const matchGeom = (A, L, doc) => {
    A = A.filter((x) => x.type !== 'attdef'); L = L.filter((x) => x.type !== 'attdef'); if (A.length !== L.length) return null; const bx = (Q) => Q.reduce((b, x) => G.bboxUnion(b, E.bbox(x, doc)), G.bboxEmpty()); const b = bx(L); if (!G.bboxValid(b)) return L.length ? null : L; const tol = 1e-6 * Math.max(1, b.maxx - b.minx, b.maxy - b.miny, Math.abs(b.maxx), Math.abs(b.maxy));
    const eq = (x, y) => { if (x.type !== y.type) return false; const V = /^(line|circle|arc|pline)$/.test(x.type), p = V && CAD.Cons.varsOf(x), q = V && CAD.Cons.varsOf(y); if (p && q) return p.length === q.length && p.every((v, j) => Math.abs(v - q[j]) <= tol); const m = E.bbox(x, doc), n = E.bbox(y, doc); return ['minx', 'miny', 'maxx', 'maxy'].every((k) => Math.abs(m[k] - n[k]) <= tol * 100); };
    const O = L.slice(), out = []; for (let i = 0; i < A.length; i++) { let j = O[i] && eq(A[i], O[i]) ? i : -1; if (j < 0) { if (!A.some((x) => x.bk && x.bk.includes('#'))) return null; j = O.findIndex((y) => y && eq(A[i], y)); } if (j < 0) return null; out.push(O[j]); O[j] = null; } return out;
  };
  const sameKinds = (A, L) => { const f = (x) => x.type !== 'attdef'; A = A.filter(f); L = L.filter(f); return A.length === L.length && A.every((x, i) => x.type === L[i].type && x.layer === L[i].layer); };
  /** Tham số kích thước của tham chiếu: { def, cv, vis } — tham chiếu thẳng, hoặc khối *U do AutoCAD tính sẵn (khi hình giải lại khớp hình *U). null: không có */
  function cpRef(e, doc) {
    doc = docOf(doc); const blk = e && e.type === 'insert' ? blockOf(e, doc) : null; if (!blk) return null; if (hasCp(blk)) return { def: blk, cv: (e.dyn && e.dyn.cv) || {} };
    const D = blk.dynOf && doc.blocks[String(blk.dynOf).toUpperCase()]; if (!hasCp(D) || !blk.cpv) return null; const old = cpLive.get(blk.ents); if (old && old.def === D && old.de === D.ents) return old.r;
    const gv = blk.agv && D.dyn.ag && Object.keys(blk.agv).length ? blk.agv : null; const cv = {}; for (const q of D.dyn.cp.vars) if (q.id != null && blk.cpv[q.n] != null && blk.cpv[q.n] !== q.v) cv[q.n] = q.t === 'text' ? String(blk.cpv[q.n]) : blk.cpv[q.n];
    { const f = D.dyn.cp.vars.filter((q) => q.n in cv && q.x && !isFinite(+q.x)), c2 = Object.assign({}, cv); for (const q of f) delete c2[q.n]; const V = f.length && CAD.Cons.varValues(CAD.Cons.allVars(D.dyn), c2); if (V) for (const q of f) if (Math.abs(V.get(q.n.toUpperCase()) - cv[q.n]) <= 1e-9 * Math.max(1, Math.abs(cv[q.n]))) delete cv[q.n]; } // giá trị đúng theo biểu thức: không phải giá trị riêng
    let r = null; const sts = D.dyn.vis && D.dyn.vis.states && D.dyn.vis.states.length ? D.dyn.vis.states.map((s) => s.name) : [null];
    for (const vis of sts) { const dyn = { cv }; if (gv) dyn.gv = gv; if (vis != null) dyn.vis = vis; const q = CAD.Cons.solveBlock(D, cv) && matchGeom(dynEnts(D, { type: 'insert', dyn }, doc), blk.ents, doc); if (q) { r = { def: D, cv, vis, gv, u: blk, ents: q }; break; } }
    // còn bậc tự do (bán kính góc lượn không ghi kích thước…): AutoCAD chọn nghiệm khác nhưng cùng các đối tượng — vẫn đổi được tham số, hình của AutoCAD giữ nguyên tới lúc đó
    if (!r && !D.dyn.ag && sts[0] == null && sameKinds(D.ents, blk.ents) && CAD.Cons.solveBlock(D, cv)) r = { def: D, cv, vis: null, gv, u: blk, ents: blk.ents.filter((x) => x.type !== 'attdef') };
    cpLive.set(blk.ents, { def: D, de: D.ents, r }); return r;
  }
  /** Phần dyn tương đương của một tham chiếu qua khối *U (R = cpRef) */
  const dynOfU = (R) => { const D = {}; if (Object.keys(R.cv).length) D.cv = Object.assign({}, R.cv); if (R.gv) D.gv = E.clone(R.gv); if (R.vis != null) D.vis = R.vis; return D; };
  /** Tham chiếu qua khối *U tính sẵn → trỏ thẳng vào định nghĩa, giữ nguyên giá trị các tham số */
  function linkRef(e, doc) { const R = cpRef(e, docOf(doc)); if (R && R.u) { const D = dynOfU(R); e.name = R.def.name; if (Object.keys(D).length) e.dyn = D; else delete e.dyn; } return e; }
  /** Giá trị mọi biến ở tham chiếu: Map(TÊN → giá trị) */
  const cpVals = (R, e) => CAD.Cons.varValues(CAD.Cons.allVars(R.def.dyn), R.u ? R.cv : cvSet(R.def.dyn, Object.assign({}, e, { dyn: Object.assign({}, e.dyn, { cv: R.cv }) })));
  /** Cột của bảng thuộc tính lái một tham số có hành động: tên '@id' (thẳng, xoay, lật), '@id.x', '@id.y' (XY), '@id.d', '@id.a' (cực: khoảng cách, góc);
   *  '@t<id>' là cột trỏ tới một bảng tra: ô là nhãn của một dòng trong bảng tra đó;
   *  giá trị tính theo chiều của tham số ở định nghĩa, như AutoCAD. Ô của cột góc tính bằng độ, ô của cột lật là true/false */
  const COLP = { lin: { UpdatedDistance: '' }, xy: { UpdatedDistanceX: '.x', UpdatedDistanceY: '.y' }, rot: { UpdatedAngle: '' }, flip: { UpdatedFlip: '' }, pol: { UpdatedDistance: '.d', UpdatedAngle: '.a' } };
  /** Mô hình đơn (mỗi loại một tham số): cùng số thứ tự như CAD.DXF.dynModel; SKEY: phần giữ giá trị ở e.dyn */
  const SKEY = { 1: 'dist', 2: 'flip', 3: 'xy', 4: 'ang', 5: 'polar' };
  const colParams = (D) => { if (!D) return []; if (D.ag) return D.ag.params; const L = [], ok = (Q) => Q && G.dist(Q.p1, Q.p2) > 1e-12; if (ok(D.stretch)) L.push({ id: 1, t: 'lin', p1: D.stretch.p1, p2: D.stretch.p2, name: D.stretch.label || 'Distance1' }); if (ok(D.flip)) L.push({ id: 2, t: 'flip', p1: D.flip.p1, p2: D.flip.p2, name: 'Flip1' }); if (D.xy) L.push({ id: 3, t: 'xy', p1: D.xy.p1, p2: D.xy.p2, name: 'XY1' }); if (D.rot && D.rot.keys && D.rot.keys.length) L.push({ id: 4, t: 'rot', p1: D.rot.c, p2: G.polar(D.rot.c, D.rot.a0 || 0, D.rot.r > 1e-12 ? D.rot.r : 1), name: 'Angle1' }); if (ok(D.polar)) L.push({ id: 5, t: 'pol', p1: D.polar.p1, p2: D.polar.p2, name: 'Polar1' }); return L; };
  const colParam = (D, id) => colParams(D).find((P) => P.id === id);
  const isLookCol = (n) => /^@t\d+$/.test(n), lookOf = (D, n) => (isLookCol(n) ? lookTables(D).find((T) => T.id === +String(n).slice(2)) : null);
  /** Cột trạng thái hiển thị: ô là tên trạng thái */
  const VISCOL = '@v', hasVis = (D) => !!(D && D.vis && D.vis.states && D.vis.states.length);
  const agCol = (D, id, prop) => { if (prop === 'VisibilityState') return hasVis(D) ? { n: VISCOL } : undefined; if (prop === 'lookupString') return lookOf(D, '@t' + id) ? { n: '@t' + id } : undefined; const P = colParam(D, id), k = P && COLP[P.t] ? COLP[P.t][prop] : null; return k == null ? undefined : { n: '@' + id + k }; };
  /** Các cột có thể thêm vào bảng từ tham số có hành động của khối */
  const agCols = (D) => colParams(D).flatMap((P) => Object.values(COLP[P.t] || {}).map((k) => '@' + P.id + k)).concat(hasVis(D) ? [VISCOL] : [], lookTables(D).filter((T) => T.id != null).map((T) => '@t' + T.id));
  const isAgCol = (n) => String(n)[0] === '@', colRef = (n) => { const q = /^@(\d+)(?:\.([xyda]))?$/.exec(n); return q && { id: +q[1], ax: q[2] || null }; };
  /** Kiểu ô của cột: 'flip' | 'ang' (độ) | 'num' | 'look' (nhãn dòng bảng tra) | 'vis' (tên trạng thái); tên thuộc tính AutoCAD của cột */
  const colKind = (D, n) => { if (n === VISCOL) return hasVis(D) ? 'vis' : null; if (isLookCol(n)) return lookOf(D, n) ? 'look' : null; const c = isAgCol(n) && colRef(n), P = c && colParam(D, c.id); return !P ? null : P.t === 'flip' ? 'flip' : P.t === 'rot' || c.ax === 'a' ? 'ang' : 'num'; };
  const colProp = (D, n) => { if (n === VISCOL) return 'VisibilityState'; if (isLookCol(n)) return 'lookupString'; const c = colRef(n), P = c && colParam(D, c.id); return P ? Object.keys(COLP[P.t]).find((k) => COLP[P.t][k] === (c.ax ? '.' + c.ax : '')) : null; };
  const degOf = (a) => { const v = +(G.normAng(a) * 180 / Math.PI).toPrecision(14); return v >= 360 - 1e-9 || Math.abs(v) < 1e-12 ? 0 : v; };
  /** Hai ô bằng nhau; ô góc so theo vòng 360° */
  const cellEq = (D, n, a, b) => { if (typeof a === 'number' && typeof b === 'number') { if (colKind(D, n) === 'ang') return Math.abs(Math.sin((a - b) * Math.PI / 360)) < 1e-10; return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)); } return String(a) === String(b); };
  const cellText = (v) => (typeof v === 'boolean' ? CAD.t(v ? 'Lật' : 'Không lật') : typeof v === 'number' ? G.fmt(v, 4) : String(v));
  /** Đọc ô lật người dùng gõ; null: không hiểu */
  const flipCell = (s) => { if (typeof s === 'boolean') return s; const t = String(s == null ? '' : s).trim().toLowerCase(); return /^(1|yes|y|true|có|co|lật|lat|flipped)$/.test(t) || t === CAD.t('Lật').toLowerCase() ? true : /^(0|no|n|false|không|khong|không lật|khong lat|not flipped)$/.test(t) || t === CAD.t('Không lật').toLowerCase() ? false : null; };
  /** Giá trị hiện tại của mọi tham số có hành động: id → giá trị; 't<id>' → nhãn dòng đang khớp của bảng tra; 'v' → trạng thái hiển thị */
  const dynVals = (blk, e) => { const v = agVals(blk, e), L = lookTables(blk.dyn).filter((T) => T.id != null); if (!L.length && !hasVis(blk.dyn)) return v; const o = Object.assign({}, v); if (hasVis(blk.dyn)) o.v = visState(blk, e).name; for (const T of L) { const r = lookupRow(blk, e || {}, T); o['t' + T.id] = r ? r.label : 'Custom'; } return o; };
  const agVals = (blk, e) => { const D = blk.dyn; if (!D) return {}; if (D.ag) return agRun(blk, e, null, []).vals; const v = (e && e.dyn) || {}, o = {}; for (const P of colParams(D)) o[P.id] = P.t === 'lin' ? stretchLen(D, e) : P.t === 'flip' ? !!v.flip : P.t === 'xy' ? xyVal(D, e) : P.t === 'rot' ? (typeof v.ang === 'number' ? v.ang : D.rot.a0 || 0) : polarVal(D, e); return o; };
  /** Chiều của trục X/Y ở định nghĩa: AutoCAD luôn hiện khoảng cách dương */
  const xySign = (P, ax) => (G.sub(P.p2, P.p1)[ax] < 0 ? -1 : 1);
  const agColVal = (blk, vals, n) => { if (n === VISCOL || isLookCol(n)) { const v = vals[String(n).slice(1)]; return v == null ? null : v; } const c = colRef(n), P = c && colParam(blk.dyn, c.id), v = P && vals[c.id]; if (v == null) return null; return P.t === 'xy' ? v[c.ax] * xySign(P, c.ax) : P.t === 'pol' ? (c.ax === 'a' ? degOf(v.a) : v.d) : P.t === 'rot' ? degOf(v) : v; };
  /** Bảng thuộc tính có trỏ tới bảng tra không còn nữa, hoặc tới dòng không còn trong bảng tra */
  const tabBad = (D) => { const T = D && D.cp && D.cp.table; return !!T && T.cols.some((n, j) => isLookCol(n) && (!lookOf(D, n) || T.rows.some((r) => !lookOf(D, n).rows.some((w) => w.label === r[j])))); };
  /** Bảng thuộc tính để ghi cho AutoCAD: mỗi cột trỏ tới bảng tra thành các cột của tham số mà bảng tra đó lái; tham số đã có cột riêng thì giữ cột riêng (như setCp) */
  function flatTable(blk) {
    const D = blk.dyn, T = D.cp.table; if (!T || !T.cols.some(isLookCol)) return T; const own = new Set(T.cols), out = new Map(), cols = [], rows = T.rows.map(() => []), all = agCols(D).filter((n) => !isLookCol(n));
    const put = (n, i, v) => { if (!out.has(n)) { out.set(n, cols.length); cols.push(n); } rows[i][out.get(n)] = v; };
    T.cols.forEach((n, j) => {
      if (!isLookCol(n)) { T.rows.forEach((r, i) => put(n, i, r[j])); return; } const L = lookOf(D, n); if (!L) return; const ids = new Set(), K = Object.fromEntries(Object.entries(SKEY).map(([id, k]) => [k, +id]));
      for (const r of L.rows) for (const [k, v] of Object.entries(r.v || {})) if (k === 'gv') Object.keys(v).forEach((id) => ids.add(+id)); else if (k === 'vis') ids.add('v'); else if (K[k]) ids.add(K[k]);
      const C = all.filter((m) => !own.has(m) && ids.has(m === VISCOL ? 'v' : colRef(m).id)); T.rows.forEach((r, i) => { const w = L.rows.find((x) => x.label === r[j]), vals = dynVals(blk, w ? applyLookup({}, w) : null); for (const m of C) put(m, i, agColVal(blk, vals, m)); });
    });
    return Object.assign({}, T, { cols, rows });
  }
  /** Tên hiện của cột: tên tham số, với tham số XY là nhãn của trục */
  const colName = (blk, n) => { if (n === VISCOL) return CAD.t('Trạng thái hiển thị'); const T = lookOf(blk.dyn, n); if (T) return lookName(T, lookTables(blk.dyn).indexOf(T)); const c = isAgCol(n) && colRef(n), P = c && colParam(blk.dyn, c.id), nm = P && (P.label || P.name || '#' + P.id); return !P ? String(n) : P.t === 'pol' ? nm + ' ' + CAD.t(c.ax === 'a' ? '(góc)' : '(khoảng cách)') : c.ax ? P['l' + c.ax] || nm + ' ' + c.ax.toUpperCase() : nm; };
  /** Giá trị các cột của bảng ở tham chiếu */
  const colVals = (R, e, T = R.def.dyn.cp.table) => { const V = T && cpVals(R, e); if (!V) return null; const g = T.cols.some(isAgCol) ? dynVals(R.def, R.u ? { dyn: dynOfU(R) } : e) : null; return T.cols.map((n) => (isAgCol(n) ? agColVal(R.def, g, n) : V.get(n.toUpperCase()))); };
  /** Khối *U không kèm mạng ràng buộc (khối không có ràng buộc nào): giá trị các biến suy từ dòng của bảng khớp với tham số có hành động (v: phần dyn của tham chiếu; uv: giá trị tham số người dùng có ghi trong tệp, như nhãn "Custom" khi AutoCAD đổi riêng một tham số) */
  const rowCpv = (blk, dv, uv = {}) => { const cp = blk.dyn.cp, T = cp && flatTable(blk); if (!CAD.Cons.drives(cp)) return null; const g = dynVals(blk, { dyn: dv || {} }), ag = T.cols.map((n) => (isAgCol(n) ? agColVal(blk, g, n) : null)), L = T.rows.filter((r) => r.every((v, i) => ag[i] == null || cellEq(blk.dyn, T.cols[i], v, ag[i]))), w = L.find((r) => T.cols.every((n, i) => uv[n] == null || cellEq(blk.dyn, n, r[i], uv[n]))) || L[0], o = {}; for (const q of cp.vars) { const i = T.cols.indexOf(q.n); o[q.n] = q.u && uv[q.n] != null && typeof uv[q.n] === (q.t === 'text' ? 'string' : 'number') ? uv[q.n] : i < 0 ? q.v : w ? w[i] : q.t === 'text' ? 'Custom' : q.v; } return o; };
  /** Dòng của bảng thuộc tính khớp giá trị hiện tại (−1: không có); cột bảng tra xét theo tham số mà nó lái, như AutoCAD */
  const cpRow = (R, e) => { const T = flatTable(R.def), V = colVals(R, e, T); return V ? T.rows.findIndex((w) => w.every((v, i) => cellEq(R.def.dyn, T.cols[i], v, V[i]))) : -1; };
  /** Đổi giá trị tham số kích thước của tham chiếu (set: { tên: giá trị }) và giải lại. Trả về null hoặc chuỗi lỗi */
  function setCp(e, doc, set) {
    doc = docOf(doc); const R = cpRef(e, doc); if (!R) return 'Tham chiếu này không có tham số kích thước đổi được.'; const cp = R.def.dyn.cp, cv = Object.assign({}, R.cv), gs = [], ls = []; let vs = null; const T = cp.table, C0 = T && T.free ? colVals(R, e) : null;
    for (const [n, v0] of Object.entries(set)) {
      if (n === VISCOL) { if (!hasVis(R.def.dyn) || !R.def.dyn.vis.states.some((s) => s.name === String(v0))) return 'Khối không có trạng thái hiển thị này.'; vs = String(v0); continue; }
      if (isLookCol(n)) { const L = lookOf(R.def.dyn, n), row = L && L.rows.find((r) => r.label === String(v0)); if (!L) return 'Không có tham số này.'; if (!row) return 'Bảng tra không có dòng này.'; ls.push([e, row]); continue; }
      if (isAgCol(n)) { const c = colRef(n), P = c && colParam(R.def.dyn, c.id); if (!P) return 'Không có tham số này.'; if (P.t === 'flip') { if (typeof v0 !== 'boolean') return 'Ô của cột lật phải là Lật hoặc Không lật.'; } else if (typeof v0 !== 'number' || !isFinite(v0)) return 'Giá trị kích thước phải là số.'; gs.push([P, c.ax, v0]); continue; }
      const q = cp.vars.find((x) => x.n.toUpperCase() === n.toUpperCase() && x.id != null); if (!q) return 'Không có tham số này.'; let v = v0;
      if (q.t !== 'text') { if (typeof v !== 'number' || !isFinite(v)) return 'Giá trị kích thước phải là số.'; if (q.list) { if (!q.list.some((x) => Math.abs(x - v) < 1e-9 * Math.max(1, Math.abs(x)))) return 'Giá trị không nằm trong danh sách của tham số.'; }
        else if (q.rng) { const [a, b, s] = q.rng; if (s > 0) v = q.v + Math.round((v - q.v) / s) * s; if ((a != null && v < a - 1e-9) || (b != null && v > b + 1e-9)) return 'Giá trị nằm ngoài khoảng cho phép của tham số.'; } }
      if (v === q.v) delete cv[q.n]; else cv[q.n] = v;
    }
    const D = Object.assign({}, R.u ? dynOfU(R) : e.dyn, { cv }); if (!Object.keys(cv).length) delete D.cv; if (!CAD.Cons.solveBlock(R.def, cvSet(R.def.dyn, { dyn: D }))) return 'Không giải được các ràng buộc với giá trị này.';
    if (R.u) e.name = R.def.name; if (Object.keys(D).length) e.dyn = D; else delete e.dyn;
    if (gs.length || ls.length || vs != null) keepPlace(e, doc, () => {
      for (const [e1, row] of ls) applyLookup(e1, row); if (vs != null) e.dyn = Object.assign({}, e.dyn, { vis: vs }); const ag = !!R.def.dyn.ag, gv = Object.assign({}, ag && e.dyn && e.dyn.gv), now = dynVals(R.def, e); for (const [P, ax, v] of gs) gv[P.id] = P.t === 'xy' ? Object.assign({}, gv[P.id] || now[P.id], { [ax]: v * xySign(P, ax) }) : P.t === 'pol' ? Object.assign({}, gv[P.id] || now[P.id], { [ax]: ax === 'a' ? G.normAng(G.rad(v)) : v }) : P.t === 'rot' ? G.normAng(G.rad(v)) : v;
      if (gs.length) e.dyn = Object.assign({}, e.dyn, ag ? { gv } : Object.fromEntries(Object.entries(gv).map(([id, v]) => [SKEY[id], v])));
    }, true);
    if (C0) rowText(e, doc, C0, set); return null;
  }
  /** Đổi lẻ một cột của bảng không bắt buộc khớp dòng: nhãn dòng (cột chữ) thành "Custom" như AutoCAD. C0: giá trị các cột trước khi đổi (không nêu: đã đổi) */
  function rowText(e, doc, C0, set) {
    const R = cpRef(e, doc), T = R && R.def.dyn.cp.table, C1 = T && colVals(R, e); if (!C1 || cpRow(R, e) >= 0 || !(!C0 || C1.some((v, i) => (typeof v !== 'string' || isAgCol(T.cols[i])) && !cellEq(R.def.dyn, T.cols[i], v, C0[i])))) return;
    const cv = Object.assign({}, e.dyn && e.dyn.cv); T.cols.forEach((n, i) => { if (typeof C1[i] === 'string' && !isAgCol(n) && !(set && n in set)) cv[n] = 'Custom'; }); e.dyn = Object.assign({}, e.dyn, { cv });
  }
  /** Đổi phần giá trị (o) của tham chiếu khối động mô hình đơn; bảng thuộc tính không còn khớp dòng nào thì nhãn dòng thành "Custom" */
  const setDyn = (e, doc, o) => keepPlace(e, doc, () => { e.dyn = Object.assign({}, e.dyn || {}, o); });
  /** Giá trị nhận được gần v nhất của tham số n (danh sách, khoảng, dòng của bảng) → { tên: giá trị } cho setCp */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function cpFit(R, e, n, v) {
    const cp = R.def.dyn.cp, q = cp.vars.find((x) => x.n === n), T = cp.table; if (T && !T.free && T.cols.includes(n)) {
      const V = colVals(R, e), c = T.cols.indexOf(n); let b = null, bd = null; for (const r of T.rows) { let o = 0; r.forEach((x, i) => { if (i === c) return; const y = V && V[i]; o += typeof x === 'number' ? Math.abs(x - y) / (1 + Math.abs(y)) : x === y ? 0 : 1e-3; }); const d = [Math.abs(r[c] - v), o]; if (!b || d[0] < bd[0] - 1e-9 || (d[0] < bd[0] + 1e-9 && d[1] < bd[1])) { b = r; bd = d; } }
      return b && Object.fromEntries(T.cols.map((m, i) => [m, b[i]]));
    }
    if (q.list && q.list.length) v = q.list.reduce((a, x) => (Math.abs(x - v) < Math.abs(a - v) ? x : a)); else if (q.rng) { const [a, b, s] = q.rng; if (a != null) v = Math.max(a, v); if (b != null) v = Math.min(b, v); if (s > 0) { v = q.v + Math.round((v - q.v) / s) * s; if (b != null && v > b + 1e-9) v -= s; if (a != null && v < a - 1e-9) v += s; } }
    return { [n]: v };
  }
  /** Grip của tham số kích thước ở tham chiếu (toạ độ khối): { q, c, ps, end, p, dir } */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function cpGrips(e, doc) {
    const R = cpRef(e, doc); if (!R || R.def.dyn.cp.lock) return { R: null, L: [] }; const cp = R.def.dyn.cp, L = []; if (!cp.vars.some((q) => q.id != null && q.g)) return { R, L }; 
    const eR = R.u ? { type: 'insert', dyn: dynOfU(R) } : e, km = CAD.Cons.keyMap(dynEnts(R.def, eR, doc).concat(CAD.Cons.cgOf(R.def, cvSet(R.def.dyn, eR)))), cs = CAD.Cons.settle(R.def.cons || [], km);
    for (const q of cp.vars) {
      if (q.id == null || !q.g || (q.x && !isFinite(+q.x))) continue; const c = cs.find((x) => CAD.Cons.isDim(x) && String(x.n).toUpperCase() === q.n.toUpperCase()), ps = c && CAD.Cons.dimPts(c, km); if (!ps) continue;
      const a = c.a || 0, u = c.k === 'dh' ? { x: Math.cos(a), y: Math.sin(a) } : c.k === 'dv' ? { x: -Math.sin(a), y: Math.cos(a) } : G.norm(G.sub(ps[1], ps[0])), s = G.dot(G.sub(ps[1], ps[0]), u) < 0 ? -1 : 1, d = c.k === 'an' ? G.perp(G.norm(G.sub(ps[1], ps[2]))) : G.mul(u, s);
      if (q.g & 2) L.push({ q, c, ps, end: true, p: q.gp ? G.add(ps[1], { x: q.gp[0], y: q.gp[1] }) : ps[1], dir: d }); if (q.g & 1) L.push({ q, c, ps, end: false, p: ps[0], dir: G.mul(d, -1) });
    }
    return { R, L };
  }
  /** Kéo grip tham số kích thước tới điểm q (toạ độ khối) */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function cpDrag(e, doc, g, q) {
    const R = cpRef(e, doc); if (!R) return; const { c, ps, end } = g, k = c.k, blk = blockOf(e, doc), v0 = cpVals(R, e).get(g.q.n.toUpperCase()); let v; if (end && g.q.gp) q = G.sub(q, { x: g.q.gp[0], y: g.q.gp[1] });
    if (k === 'an') { const w = G.ang(ps[2], q) - G.ang(ps[2], ps[1]); v = v0 + (c.s < 0 ? -1 : 1) * G.deg(Math.atan2(Math.sin(w), Math.cos(w))); v = ((v % 360) + 360) % 360; }
    else if (k === 'dr') v = G.dist(ps[0], q); else if (k === 'dd') v = 2 * G.dist(G.mid(ps[0], ps[1]), q); else v = end ? G.dot(G.sub(q, ps[0]), g.dir) : G.dot(G.sub(q, ps[1]), g.dir);
    if (!(v > 1e-9)) return; const set = cpFit(R, e, g.q.n, v); if (!set || setCp(e, doc, set)) return;
    if (!end && !/^(an|dr|dd)$/.test(k)) { const t = M.vec(insMatrix(e, blk), G.mul(g.dir, set[g.q.n] - v0)); e.p = G.add(e.p, t); } // grip đầu: giữ yên điểm cuối
  }
  const hasLink = (L) => L.some((x) => x.type === 'hatch' && x.assoc);
  /** Hình của một tham chiếu khối động; mặt cắt liên kết trong khối đi theo biên của nó */
  function dynEnts(blk, e, doc) { const L = dynEnts0(blk, e, doc); return L !== blk.ents && CAD.Hatch && CAD.Hatch.followList && hasLink(L) ? CAD.Hatch.followList(L, docOf(doc)) : L; }
  function dynEnts0(blk, e, doc) {
    const D = blk.dyn; if (!D) return blk.ents;
    let list = blk.ents; if (D.cp && e.dyn && (e.dyn.cv || e.dyn.user)) list = CAD.Cons.solveBlock(blk, cvSet(D, e)) || list; // tham số kích thước: giải lại ràng buộc
    
    const st = visState(blk, e);
    if (st && st.hide && st.hide.length) { const hs = new Set(st.hide); list = list.filter((x) => !(x.bk && hs.has(x.bk))); }
    const base1 = list; if (D.ag) { const L = agRun(blk, e, doc, list).list; return blk.cons ? CAD.Cons.follow(blk, L, base1) : L; }
    // sel: chỉ các đối tượng này bị kéo giãn theo khung (hành động Stretch của AutoCAD); move: dời nguyên (hành động Move)
    const inSel = (S, x) => !S.sel || (x.bk && S.sel.includes(x.bk.replace(/#\d+$/, '')));
    const dl = D.stretch && e.dyn ? stretchDelta(D.stretch, e.dyn.dist) : null;
    if (dl) {
      const S = D.stretch; const mv = S.move ? new Set(S.move) : null; const tm = M.translate(dl.x, dl.y);
      list = list.map((x) => (mv && x.bk && mv.has(x.bk) ? E.transform(E.clone(x), tm) : S.frame && inSel(S, x) ? stretchEnt(E.clone(x), S.frame, dl, doc) : x));
    }
    // Lật theo khoá (khối AutoCAD: hành động Flip chỉ lật các đối tượng chọn)
    const FK = D.flip && D.flip.keys; const flipKeys = () => { if (!(FK && e.dyn && e.dyn.flip && G.dist(D.flip.p1, D.flip.p2) > 1e-12)) return; const ks = new Set(FK); const fm = M.mirror(D.flip.p1, D.flip.p2); list = list.map((x) => (x.bk && ks.has(x.bk) ? E.transform(E.clone(x), fm) : x)); };
    if (FK && !D.flip.last) flipKeys(); // last: tham số lật đứng sau tham số xoay trong đồ thị
    // Mảng theo tham số kéo giãn: lặp các đối tượng chọn, mỗi bản cách nhau "gap" theo hướng kéo giãn
    const A = D.array; if (A && D.stretch && A.gap > 1e-12 && A.keys && A.keys.length) {
      const n = arrayCount(D, e); if (n > 1) {
        const ks = new Set(A.keys); const u = G.norm(G.sub(D.stretch.p2, D.stretch.p1)); const src = list.filter((x) => x.bk && ks.has(x.bk)); const add = [];
        for (let k = 1; k < n; k++) { const m = M.translate(u.x * A.gap * k, u.y * A.gap * k); for (const x of src) { const c = E.transform(E.clone(x), m); c.bk = x.bk + '#' + k; add.push(c); } }
        list = list.concat(add);
      }
    }
    // XY: kéo giãn khung theo độ dời (x − x0, y − y0); mảng XY: lặp đối tượng chọn theo cột / hàng
    if (D.xy) {
      const v = xyVal(D, e), v0 = G.sub(D.xy.p2, D.xy.p1); const dd = G.sub(v, v0);
      if (D.xy.frame && (Math.abs(dd.x) > 1e-12 || Math.abs(dd.y) > 1e-12)) list = list.map((x) => (inSel(D.xy, x) ? stretchEnt(E.clone(x), D.xy.frame, dd, doc) : x));
      const A = D.xy.array; if (A && A.keys && A.keys.length) {
        const { nx, ny } = xyCount(D, e); if (nx * ny > 1) {
          const ks = new Set(A.keys); const src = list.filter((x) => x.bk && ks.has(x.bk)); const add = []; const sx = v.x < 0 ? -1 : 1, sy = v.y < 0 ? -1 : 1;
          for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (!i && !j) continue; const m = M.translate(sx * A.gx * i, sy * A.gy * j); for (const x of src) { const c = E.transform(E.clone(x), m); c.bk = x.bk + '#' + (j * nx + i); add.push(c); } }
          list = list.concat(add);
        }
      }
    }
    // Cực: điểm trong khung quay quanh p1 + dời theo hướng mới; đối tượng "chỉ xoay" quay quanh p1
    if (D.polar) {
      const pm = polarMatrix(D, e);
      if (pm) {
        const v = polarVal(D, e), rk = new Set(D.polar.keys || []); const rm = M.rotate(D.polar.p1, v.a - G.ang(D.polar.p1, D.polar.p2));
        list = list.map((x) => (x.bk && rk.has(x.bk.replace(/#\d+$/, '')) ? E.transform(E.clone(x), rm) : D.polar.frame && inSel(D.polar, x) ? stretchEnt(E.clone(x), D.polar.frame, pm, doc, rm) : x));
      }
    }
    if (blk.cons && list !== base1) list = CAD.Cons.follow(blk, list, base1); // ràng buộc hình học: đối tượng còn lại theo đối tượng vừa kéo giãn
    // Xoay: các đối tượng chọn quay quanh tâm tham số theo góc của tham chiếu
    const R = D.rot; const da = R && e.dyn && typeof e.dyn.ang === 'number' ? e.dyn.ang - (R.a0 || 0) : 0;
    if (R && Math.abs(da) > 1e-12 && R.keys && R.keys.length) {
      const ks = new Set(R.keys); const m = M.rotate(R.c, da);
      list = list.map((x) => (x.bk && ks.has(x.bk.replace(/#\d+$/, '')) ? E.transform(E.clone(x), m) : x));
    }
    if (FK && D.flip.last) flipKeys();
    return list;
  }
  /** Dấu vết hình học + tham số của định nghĩa (bỏ màu, layer, nét): khác lúc đọc = định nghĩa đã sửa, đồ thị AutoCAD giữ nguyên (blk.xg) không còn khớp */
  const geomSig = (blk) => {
    const s = JSON.stringify([blk.base, blk._inv ? blk.ents.filter((e) => !blk._inv.has(e)) : blk.ents, blk.dyn || null, blk.cons || null, ...(blk.cg ? [blk.cg] : [])], (k, v) => (['id', 'bk', 'assoc', 'layer', 'color', 'tr', 'lt', 'lw', 'lts', 'style', 'dst', 'xr', 'et', 'tb', 'fld', 'af', 'xk', 'hid'].includes(k) ? undefined : typeof v === 'number' ? +v.toPrecision(12) : v));
    let a = 0x811c9dc5, b = 0x9e3779b9; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619) >>> 0; b = Math.imul((b << 5 | b >>> 27) ^ c, 2246822519) >>> 0; }
    return s.length + ':' + a.toString(36) + b.toString(36);
  };
  /** Chiều dài hiện tại của tham số kéo giãn */
  const stretchLen = (D, e) => (e && e.dyn && typeof e.dyn.dist === 'number' && e.dyn.dist > 0 ? e.dyn.dist : G.dist(D.stretch.p1, D.stretch.p2));
  /** Số phần tử của mảng động (như AutoCAD: phần nguyên của chiều dài / khoảng cách, tối thiểu 1) */
  const arrayCount = (D, e) => Math.max(1, Math.min(10000, Math.floor(stretchLen(D, e) / D.array.gap + 1e-9)));
  /* ----- Tham số người dùng (D.user = [{ name, t, v }]): giá trị tự đặt, không gắn hành động — như User Parameter của AutoCAD -----
   * t: dist | area | vol | real | ang (rad) | text. Giá trị riêng của tham chiếu: e.dyn.user[tên] */
  const USER_T = ['dist', 'area', 'vol', 'real', 'ang', 'text'];
  const userVal = (P, e) => { const v = e && e.dyn && e.dyn.user && e.dyn.user[P.name]; return (P.t === 'text' ? typeof v === 'string' : typeof v === 'number' && isFinite(v)) ? v : P.v; };
  /** Đặt giá trị tham số người dùng (trả về phần dyn mới) */
  const setUser = (dyn, name, v) => Object.assign({}, dyn || {}, { user: Object.assign({}, (dyn && dyn.user) || {}, { [name]: v }) });
  /** Tên hợp lệ như AutoCAD: chữ cái hoặc _ ở đầu, sau đó chữ, số, _ */
  const userNameOk = (s) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(s) && !['__proto__', 'constructor', 'prototype'].includes(s);
  /** Khối có tham số kích thước (ràng buộc) hiện ở tham chiếu */
  const hasCp = (blk) => !!(blk && blk.dyn && blk.dyn.cp && (blk.dyn.cp.table || blk.dyn.cp.vars.some((q) => q.id != null)));
  const isDyn = (blk) => !!(blk && blk.dyn && (hasCp(blk) || (blk.dyn.user && blk.dyn.user.length) || (blk.dyn.ag && blk.dyn.ag.params.length) || (blk.dyn.al && blk.dyn.al.length) || blk.dyn.bp || blk.dyn.flip || blk.dyn.stretch || blk.dyn.rot || blk.dyn.xy || blk.dyn.polar || lookTables(blk.dyn).length || (blk.dyn.vis && blk.dyn.vis.states && blk.dyn.vis.states.length)));
  /** Gán khoá ổn định (bk) cho đối tượng trong khối (dùng cho danh sách ẩn của trạng thái hiển thị) */
  function ensureKeys(list, taken) {
    const used = taken || new Set(); for (const x of list) if (x.bk) used.add(x.bk);
    const seen = new Set(); let n = 1; // bản sao (COPY) mang khoá trùng → cấp khoá mới
    for (const x of list) { if (!x.bk || seen.has(x.bk)) { while (used.has('k' + n)) n++; x.bk = 'k' + n; used.add(x.bk); } seen.add(x.bk); }
    return list;
  }

  /** Việc dài chia lát: hàm sinh (function*) yield khi due(); until = 0: không ngắt. drain: chạy một mạch tới kết quả */
  const SL = CAD.Slice = {
    until: 0, due() { return this.until !== 0 && Date.now() > this.until; },
    drain(g) { const u = this.until; this.until = 0; try { let r; do r = g.next(); while (!r.done); return r.value; } finally { this.until = u; } },
  };
  /** Bung khối thành đối tượng trong toạ độ thế giới. flatten=true: bung cả khối lồng nhau */
  const cache = new WeakMap();
  function expand(e, doc, flatten = true, depth = 0) {
    const d = docOf(doc), blk = blockOf(e, d); if (!blk || depth > 16) return [];
    const sig = expSig(e, d, flatten), c = cache.get(e); return c && c.sig === sig ? c.ents : SL.drain(expandG(e, d, flatten, depth, sig, false));
  }
  /** Như expand (bung cả khối lồng) nhưng ngắt quãng được: yield khi hết hạn SL.until (dựng hình ngầm) */
  function* expandS(e, doc, keep) { return yield* expandG(e, docOf(doc), true, 0, '', true, keep); } // keep(x): khối con x để nguyên, không bung (gl.js ghép từ đỉnh đã dựng của nó; e phải là đối tượng tạm)
  /** Bung riêng vài đối tượng ents (toạ độ khối) theo tham chiếu e, như thể khối của e chỉ có chúng; bộ nhớ của e không đổi */
  function* expandL(e, doc, ents, keep) { return yield* expandG(Object.assign({}, e), docOf(doc), true, 0, '', true, keep, { base: null, ents }); }
  const expSig = (e, d, flatten) => `${flatten || 'x' + (d.mirrtext || 0) + (d.mirrhatch || 0)}|${e.name}|${e.p.x}|${e.p.y}|${e.sx}|${e.sy}|${e.sh ? e.sh + '~' : ''}${e.rot}|${e.layer}|${e.color}|${e.tr}|${e.lt}|${e.lw}|${e.pst || ''}|${d.blockVer || 0}|${attMode(d)}|${e.atts ? JSON.stringify(e.atts) : ''}|${e.attPos ? JSON.stringify(e.attPos) : ''}|${e.attFit ? JSON.stringify(e.attFit) : ''}|${e.dyn ? JSON.stringify(e.dyn) : ''}|${e.xatts ? JSON.stringify(e.xatts) : ''}|${e.clip ? JSON.stringify(e.clip) + (d.xclipFrame == null ? 2 : d.xclipFrame) : ''}`;
  /** Định nghĩa khối có đối tượng nằm cao, thấp hơn mặt phẳng của khối (kể cả trong khối con)? */
  const hzc = new WeakMap(), hasZ = (blk, d, n = 0) => {
    if (!blk || n > 16) return false; const c = hzc.get(blk), v = d.blockVer || 0; if (c && c.v === v && c.n === blk.ents.length) return c.r;
    const r = blk.ents.some((x) => (x.zr && (x.zr[0] || x.zr[1])) || x.zv || x.tz || x.z3 || x.pz || (x.type === 'insert' && (x.o3 || hasZ(d.blocks[String(x.name).toUpperCase()], d, n + 1)))); hzc.set(blk, { v, n: blk.ents.length, r }); return !!r;
  };
  /** Tham chiếu nằm nghiêng mà nội dung có cao độ riêng: hình không còn là một phép biến đổi phẳng của định nghĩa */
  const lifted = (e, doc) => { if (!e.o3) return false; const d = docOf(doc); return hasZ(blockOf(e, d), d); };
  function* expandG(e, doc, flatten, depth, sig, slow, keep, own) {
    const d = doc; const blk = own || blockOf(e, d); if (!blk || depth > 16) return [];
    if (!sig) sig = expSig(e, d, flatten); const c = cache.get(e); if (c && c.sig === sig) return c.ents;
    const m = insMatrix(e, blk), Q = splitFlip(e, blk, m), up = lifted(e, d), K = up ? CAD.Curves.tilt.riseOf(e) : null, U = CAD.Curves.uneven(m), W = U || M.det(Q.m) < 0; let out = [], one = [null];
    const xa = xattDefs(e, blk); const srcs = xa.length ? dynEnts(blk, e, d).concat(xa) : dynEnts(blk, e, d);
    for (const s0 of srcs) {
      if (slow && SL.due()) yield;
      let src = s0;
      if (src.type === 'attdef') { const am = attMode(d); if (am === 'OFF' || (src.hidden && am !== 'ON')) continue; const v = attValue(e, src); if (v === '') continue; src = attAsText(attPlaced(e, src), v); }
      // sao chép nông: mọi E.transform đều thay trường hình học bằng đối tượng mới (không sửa tại chỗ), nên kết quả như sao chép sâu
      // mà nhanh hơn nhiều (bung khối lớn khi mở file); phần không biến đổi (chữ, nút spline…) dùng chung — đối tượng con chỉ để đọc
      if (Q.f) src = E.inBlk(Object.assign({}, src), Q.f);
      if (W) one = CAD.Curves.image(Object.assign({}, src), Q.m, !flatten); else one[0] = E.inBlk(Object.assign({}, src), Q.m);
      if ((K || U) && src.tz && !src.pz) { const T = CAD.Curves.tilt, iv = minv(Q.m); if (iv) for (const x of one) { x.pz = T.pzMove(T.pzOf(src), iv); delete x.tz; } } // trục elip đổi theo hình chiếu: ghi cao độ theo mặt phẳng
      for (const x of one) { // phóng lệch: tròn, cung thành elip
      if (!x.layer || x.layer === '0') x.layer = e.layer;
      if (x.color === 'BYBLOCK') x.color = e.color; if (x.tr === 'BYBLOCK' || (e.ole && x.tr == null && e.tr != null)) x.tr = e.tr; // OLE: độ trong suốt là của cả đối tượng
      if (x.lt === 'BYBLOCK') x.lt = e.lt; if (x.pst === 'BYBLOCK') { if (e.pst) x.pst = e.pst; else delete x.pst; }
      if (x.lw === -2) x.lw = e.lw;
      if (x.type === 'insert' && flatten) {
        if (keep && !U && !K && keep(x)) { out.push(x); continue; }
        let kids = null; if (U && !(x.clip && CAD.XClip.active(x.clip))) { kids = expand(Object.assign({}, x, { p: src.p, sx: src.sx, sy: src.sy, rot: src.rot, sh: src.sh }), d, true, depth + 1); kids = kids.some((y) => y.clipP) ? null : kids.flatMap((y) => { const T = CAD.Curves.tilt, ks = y.tz && !y.pz ? Math.abs(src.sx) || 1 : 1, P = y.pz || y.tz ? T.pzOf(y).map((v) => v / ks) : null, iv = P && minv(Q.m), L = CAD.Curves.image(P ? Object.assign({}, y, { pz: undefined, tz: undefined }) : Object.assign({}, y), Q.m); if (iv) for (const q of L) q.pz = T.pzMove(P, iv); return L; }); } // khối con xoay trong khối phóng lệch: bung ở toạ độ khối rồi mới biến đổi
        if (src.o3) {
          const T = CAD.Curves.tilt, f = T.zOn(T.plane(T.linOf(src), src.o3), src.p, src.zr ? src.zr[0] : 0), inv = minv(Q.m), Kx = inv && lifted(src, d) ? T.riseOf(src) : null, c = Kx ? Kx.c : 0;
          if (Kx && (K || U) && !(x.clip && CAD.XClip.active(x.clip))) { // hai lần nghiêng: bung ở toạ độ khối ngoài rồi mới chiếu
            for (const y of expand(Object.assign({}, x, { p: src.p, sx: src.sx, sy: src.sy, rot: src.rot, sh: src.sh, o3: src.o3 }), d, true, depth + 1)) { const z = T.depth(y, f, d, c), P = z.pz || z.tz ? T.pzOf(z) : null; delete z.pz; delete z.tz; for (const q of CAD.Curves.image(z, Q.m)) { if (P) q.pz = T.pzMove(P, inv); out.push(q); } } continue;
          }
          if (inv) { for (const y of kids || expand(x, d, true, depth + 1)) out.push(T.depth(y, (q) => f(M.apply(inv, q)), d, c)); continue; }
        } // khối con nằm nghiêng
        const z0 = src.zr ? src.zr[0] : 0, kz = Math.abs(src.sx) || 1; for (const y of kids || (slow ? yield* expandG(x, d, true, depth + 1, '', true, keep) : expand(x, d, true, depth + 1))) out.push(z0 || (y.zr && kz !== 1) ? Object.assign({}, y, { zr: y.zr ? y.zr.map((v) => z0 + kz * v) : [z0, z0] }, y.zv ? { zv: y.zv.map((v) => z0 + kz * v) } : {}, y.tz ? { tz: [z0 + y.tz[0], y.tz[1], y.tz[2]], zr: y.zr.map((v) => z0 + v) } : {}, y.z3 ? { z3: [z0 + kz * y.z3[0], kz * y.z3[1], kz * y.z3[2]] } : {}, y.pz ? { pz: [z0 + kz * y.pz[0], kz * y.pz[1], kz * y.pz[2]] } : {}) : y); } // cao độ theo toạ độ khối e
      else out.push(x);
      }
    }
    if (slow && e.clip) for (const x of out) { childBox(x, d); if (SL.due()) yield; } // khung bao tính trước theo lát
    if (flatten && e.clip && CAD.XClip.active(e.clip)) out = CAD.XClip.apply(out, e, m, d); // XCLIP: chỉ giữ phần trong đường cắt (phá vỡ khối thì trả về đủ như AutoCAD)
    if (K) out = out.map((y) => (y.type === 'insert' && !y.zr ? y : CAD.Curves.tilt.rise(y, K))); // cao độ riêng: dời theo pháp tuyến của khối
    cache.set(e, { sig, ents: out });
    return out;
  }

  /** Khung bao của một đối tượng con đã bung (đối tượng con không bị sửa nên lưu mãi) */
  const cbb = new WeakMap();
  function childBox(x, doc) { let b = cbb.get(x); if (!b) { b = E.bbox(x, doc); cbb.set(x, b); } return b; }
  /* Đối tượng con quanh một khung box, qua cây R (khối lớn có hàng chục nghìn nét: không duyệt hết mỗi lần di chuột).
     Bung khối, tính khung bao và dựng cây làm theo lát: until (Date.now) hết hạn mà chưa xong thì trả về null, phần còn lại do kidsWork làm lúc rảnh. */
  const ktree = new WeakMap(), kpend = new Map(); // mảng đã bung → [cây R]; tham chiếu khối đang làm dở → { sig, d, g }
  function* kidsG(e, d) {
    const ents = yield* expandS(e, d); if (ktree.has(ents)) return;
    const T = []; let it = []; const put = () => { if (it.length) T.push(new CAD.RTree(9).load(it)); it = []; };
    for (let i = 0; i < ents.length; i++) {
      const x = ents[i]; if (x.type !== 'insert' && x.type !== 'hatch') { const b = childBox(x, d); if (b.minx <= b.maxx && b.miny <= b.maxy) it.push({ minx: b.minx, miny: b.miny, maxx: b.maxx, maxy: b.maxy, x, i }); }
      if (it.length >= 4096) put(); if (SL.due()) yield;
    }
    put(); ktree.set(ents, T);
  }
  /** Điểm chèn của các tham chiếu con đang hiện trong tham chiếu e (mọi tầng, toạ độ bản vẽ; tối đa 5000), để bắt điểm */
  const subPts = new WeakMap(), subOf = new WeakMap(); // tham chiếu → { sig, L }; danh sách đối tượng của khối → các tham chiếu con trong đó
  function subIns(e, doc) {
    const d = docOf(doc), sig = expSig(e, d, true), c = subPts.get(e); if (c && c.sig === sig) return c.L;
    const L = [], walk = (x, up, clips, lay, dep) => {
      const blk = blockOf(x, d); if (!blk || dep > 16) return; const m0 = insMatrix(x, blk), m = up ? M.mul(up, m0) : m0, list = dynEnts(blk, x, d); if (x.clip && CAD.XClip.active(x.clip)) clips = [...clips, CAD.XClip.region(x.clip, m)];
      let I = subOf.get(list); if (!I || I.n !== list.length || I.v !== d.blockVer) subOf.set(list, I = { n: list.length, v: d.blockVer, L: list.filter((y) => y.type === 'insert') });
      for (const y of I.L) { if (L.length >= 5000) return; const l = !y.layer || y.layer === '0' ? lay : y.layer; if (!d.isVisible(Object.assign({}, y, { layer: l }))) continue; const p = M.apply(m, y.p); if (clips.length && !CAD.XClip.keepsAll(clips, p)) continue; L.push(p); walk(y, m, clips, l, dep + 1); }
    };
    walk(e, null, [], e.layer, 0); subPts.set(e, { sig, L }); return L;
  }
  const kidsStep = (e, j, until) => { const u = SL.until; SL.until = until; let ok = false; try { do ok = j.g.next().done; while (!ok && !until); return ok; } catch (z) { kpend.delete(e); throw z; } finally { SL.until = u; } };
  function kidsNear(e, doc, box, until = 0) {
    const d = docOf(doc); if (!blockOf(e, d)) return []; const sig = expSig(e, d, true); let c = cache.get(e);
    if (!c || c.sig !== sig || !ktree.has(c.ents)) {
      let j = kpend.get(e); if (!j || j.sig !== sig || j.d !== d) j = { sig, d, g: kidsG(e, d) };
      if (!kidsStep(e, j, until)) { kpend.set(e, j); return null; }
      kpend.delete(e); c = cache.get(e); if (!c || !ktree.has(c.ents)) return [];
    }
    const out = []; for (const t of ktree.get(c.ents)) t.search(box, out);
    return out.sort((a, b) => a.i - b.i).map((q) => q.x);
  }
  /** Làm tiếp phần dở trong ms mili giây; true: hết việc */
  function kidsWork(ms) {
    const until = Date.now() + ms;
    for (const [e, j] of kpend) { if (Date.now() >= until) return false; if (expSig(e, j.d, true) !== j.sig) { kpend.delete(e); continue; } if (!kidsStep(e, j, until)) return false; kpend.delete(e); }
    return true;
  }
  /** Đối tượng con (đã bung) gần điểm p nhất trong số ok(x, p), cách không quá tol: { x, d } | null */
  function nearChild(e, p, doc, ok, tol = Infinity) {
    let x = null, d = tol;
    for (const y of expand(e, doc)) {
      if (y.type === 'insert' || boxDist(childBox(y, doc), p) > d || !doc.isVisible(y) || (y.clipP && !CAD.XClip.keepsAll(y.clipP, p))) continue;
      const q = E.hitDist(y, p, doc); if ((q < d || (!x && q <= d)) && ok(y, p)) { d = q; x = y; }
    }
    return x ? { x, d } : null;
  }
  const boxDist = (b, p) => Math.hypot(Math.max(b.minx - p.x, 0, p.x - b.maxx), Math.max(b.miny - p.y, 0, p.y - b.maxy));

  const base = Object.assign({}, E);
  const emptySnap = () => ({ end: [], mid: [], cen: [], qua: [], node: [], ins: [] });
  /* Định nghĩa thuộc tính đứng riêng (trong Block Editor / trước khi tạo khối): hiển thị như chữ ghi TAG */
  const AT = (e) => attAsText(e, e.tag || '');
  E.attdefText = AT;
  E.prims = (e, doc) => e.type === 'insert' ? expand(e, doc).flatMap((x) => E.prims(x, doc)) : e.type === 'attdef' ? [] : base.prims(e, doc);
  /* Khung bao nhanh của tham chiếu khối: mỗi định nghĩa khối lưu sẵn bao lồi các góc khung bao của đối tượng con
     (toạ độ khối); khung bao tham chiếu = khung bao của bao lồi đó sau phép biến đổi — không phải bung/sao chép khối.
     Không xoay (hoặc xoay bội 90°): đúng bằng cách bung; xoay góc khác: rộng hơn một chút (vẫn bao trọn). */
  function hull(pts) {
    if (pts.length < 4) return pts.slice();
    pts.sort((a, b) => a.x - b.x || a.y - b.y);
    const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    lo.pop(); up.pop(); return lo.concat(up);
  }
  const hulls = new WeakMap(); const building = new Set();
  function blockHull(blk, d) {
    const key = (d.blockVer || 0) + '|' + attMode(d);
    let h = hulls.get(blk); if (h && h.key === key) return h;
    if (building.has(blk)) return { key, pts: [], atts: [] }; // khối tự chứa chính nó
    building.add(blk);
    try {
      const pts = [], atts = [];
      for (const x of blk.ents) {
        if (x.type === 'attdef') { atts.push(x); continue; }
        const b = E.bbox(x, d); if (!G.bboxValid(b)) continue;
        pts.push({ x: b.minx, y: b.miny }, { x: b.maxx, y: b.miny }, { x: b.maxx, y: b.maxy }, { x: b.minx, y: b.maxy });
      }
      h = { key, pts: hull(pts), atts }; hulls.set(blk, h); return h;
    } finally { building.delete(blk); }
  }
  const ibox = new WeakMap(); // tham chiếu → khung bao đã tính (kèm các giá trị nó phụ thuộc)
  function insertBox(e, d, blk) {
    const h = blockHull(blk, d), c = ibox.get(e); const xa = xattDefs(e, blk);
    if (c && c.h === h && c.px === e.p.x && c.py === e.p.y && c.sx === e.sx && c.sy === e.sy && c.rot === e.rot && c.sh === e.sh && c.blk === blk && c.atts === e.atts && c.attPos === e.attPos && c.attFit === e.attFit && c.xa === xa && c.aj === (h.atts.length || xa.length ? JSON.stringify([e.atts, e.attPos, e.xatts, e.attFit]) : '')) return c.b;
    const b = insertBox0(e, d, blk, h, xa);
    ibox.set(e, { h, blk, xa, px: e.p.x, py: e.p.y, sx: e.sx, sy: e.sy, rot: e.rot, sh: e.sh, atts: e.atts, attPos: e.attPos, attFit: e.attFit, aj: h.atts.length || xa.length ? JSON.stringify([e.atts, e.attPos, e.xatts, e.attFit]) : '', b });
    return b;
  }
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function insertBox0(e, d, blk, h, xa) {
    const m = insMatrix(e, blk), Q = splitFlip(e, blk, m);
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (const p of h.pts) { const x = m[0] * p.x + m[2] * p.y + m[4], y = m[1] * p.x + m[3] * p.y + m[5]; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
    let b = { minx, miny, maxx, maxy };
    if (h.atts.length || xa.length) { // thuộc tính: giá trị/vị trí riêng từng tham chiếu — tính như lúc bung
      const am = attMode(d);
      for (const a of xa.length ? h.atts.concat(xa) : h.atts) {
        if (am === 'OFF' || (a.hidden && am !== 'ON')) continue; const v = attValue(e, a); if (v === '') continue;
        const xb = base.bbox(placed(E.clone(attAsText(attPlaced(e, a), v)), Q), d); if (G.bboxValid(xb)) b = G.bboxValid(b) ? G.bboxUnion(b, xb) : xb;
      }
    }
    return G.bboxValid(b) ? b : { minx: e.p.x, maxx: e.p.x, miny: e.p.y, maxy: e.p.y };
  }
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  E.bbox = (e, doc) => {
    if (e.type === 'attdef') return base.bbox(AT(e), doc);
    if (e.type !== 'insert') return base.bbox(e, doc);
    const d = docOf(doc), blk = blockOf(e, d);
    // Tỉ lệ không đều: cung/tròn khi bung được xấp xỉ lại → đi đường bung để khung bao khớp hình vẽ
    const sx = Math.abs(e.sx == null ? 1 : e.sx), sy = Math.abs(e.sy == null ? 1 : e.sy);
    if (blk && !e.sh && !isDyn(blk) && Math.abs(sx - sy) <= 1e-9 * Math.max(sx, sy)) { const b = insertBox(e, d, blk); return e.clip && CAD.XClip.active(e.clip) ? CAD.XClip.clipBox(b, e, insMatrix(e, blk), d) : b; }
    const ents = expand(e, doc); const c = cache.get(e); if (c && c.bb) return c.bb;
    let b = G.bboxEmpty(); for (const x of ents) { const xb = childBox(x, doc); if (G.bboxValid(xb)) b = G.bboxUnion(b, xb); }
    if (!G.bboxValid(b)) b = { minx: e.p.x, maxx: e.p.x, miny: e.p.y, maxy: e.p.y };
    if (c) c.bb = b;
    return b;
  };
  E.tess = (e, doc) => e.type === 'insert' ? expand(e, doc).flatMap((x) => E.tess(x, doc)) : base.tess(e.type === 'attdef' ? AT(e) : e, doc);
  E.hitDist = (e, p, doc) => {
    if (e.type === 'attdef') return base.hitDist(AT(e), p, doc);
    if (e.type !== 'insert') return base.hitDist(e, p, doc);
    let d = Infinity; // bỏ qua đối tượng con có khung bao xa hơn khoảng cách tốt nhất hiện có
    for (const x of expand(e, doc)) { if (boxDist(childBox(x, doc), p) >= d || (x.clipP && !CAD.XClip.keepsAll(x.clipP, p))) continue; d = Math.min(d, E.hitDist(x, p, doc)); }
    return d;
  };
  E.crossRect = (e, r, doc) => e.type === 'insert' ? expand(e, doc).some((x) => { const b = childBox(x, doc); return !(b.maxx < r.minx || b.minx > r.maxx || b.maxy < r.miny || b.miny > r.maxy) && !(x.clipP && x.clipP.some((R) => CAD.XClip.boxRel(R, r) < 0)) && E.crossRect(x, r, doc); }) : base.crossRect(e.type === 'attdef' ? AT(e) : e, r, doc);
  E.snapPts = (e, doc) => {
    if (e.type === 'attdef') return base.snapPts(AT(e), doc);
    if (e.type !== 'insert') return base.snapPts(e, doc);
    const s = emptySnap(); s.ins.push(e.p);
    for (const x of expand(e, doc)) { const t = E.snapPts(x, doc); for (const k in s) if (k !== 'ins') for (const q of t[k]) if (!x.clipP || CAD.XClip.keepsAll(x.clipP, q)) s[k].push(q); }
    return s;
  };
  /** Grip của tham chiếu khối: điểm chèn, từng thuộc tính, và grip động (kéo giãn ▶, lật ⇄, hiển thị ▼, xoay ●) */
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  function gripInfo(e, doc) {
    const out = [{ k: 'ins', p: e.p }]; const d = docOf(doc); const blk = blockOf(e, d); if (!blk) return out;
    if (blk.dynOf && !blk.dyn) { const R = cpRef(e, d); if (R && R.u) return gripInfo(linkRef(E.clone(e), d), d); } // khối *U: grip như khi trỏ thẳng vào định nghĩa
    const m = insMatrix(e, blk);
    for (const { a, t } of attribs(e, d)) if (!a.hidden && attValue(e, a) !== '') out.push({ k: 'att', tag: tagKey(a.tag), p: t.p });
    { const { R, L } = cpGrips(e, d); L.forEach((g, i) => out.push({ k: 'cp', i, g, p: M.apply(m, g.p), dir: M.vec(m, g.dir) })); const T = R && R.def.dyn.cp.table; if (T && T.gp) out.push({ k: 'cpt', p: M.apply(m, T.gp) }); }
    const D = blk.dyn; if (!D) return out;
    if (D.ag) { // tổng quát: một grip cho mỗi tham số (vị trí sau đánh giá)
      const R = agRun(blk, e, d, []);
      for (const P of D.ag.params) {
        const c = R.pos[P.id]; if (!c || P.nogrip) continue;
        if (P.t === 'lin') out.push({ k: 'ag', id: P.id, p: M.apply(m, c.p2), dir: M.vec(m, G.norm(G.sub(c.p2, c.p1))) });
        else if (P.t === 'pt') out.push({ k: 'ag', id: P.id, p: M.apply(m, c.p1) });
        else if (P.t === 'xy' || P.t === 'rot' || P.t === 'pol') out.push({ k: 'ag', id: P.id, p: M.apply(m, c.p2) });
        else if (P.t === 'flip' && G.dist(c.p1, c.p2) > 1e-12) out.push({ k: 'agf', id: P.id, p: M.apply(m, G.mid(c.p1, c.p2)), dir: M.vec(m, G.perp(G.norm(G.sub(c.p2, c.p1)))) });
      }
    }
    for (const a of alignList(blk, e, d)) out.push({ k: 'al', a, p: M.apply(m, a.p1), dir: M.vec(m, G.norm(G.sub(a.p2, a.p1))) });
    if (D.stretch) { const u = G.norm(G.sub(D.stretch.p2, D.stretch.p1)); out.push({ k: 'str', p: M.apply(m, G.add(D.stretch.p1, G.mul(u, stretchLen(D, e)))), dir: M.vec(m, u) }); }
    if (D.rot) { const a = e.dyn && typeof e.dyn.ang === 'number' ? e.dyn.ang : (D.rot.a0 || 0); out.push({ k: 'rot', p: M.apply(m, G.polar(D.rot.c, a, D.rot.r || 1)) }); }
    if (D.flip) { const F = D.flip; const md = G.mid(F.p1, F.p2); out.push({ k: 'flip', p: M.apply(m, md), dir: M.vec(m, G.perp(G.norm(G.sub(F.p2, F.p1)))) }); }
    if (D.xy) out.push({ k: 'xy', p: M.apply(m, G.add(D.xy.p1, xyVal(D, e))) });
    if (D.polar) { const v = polarVal(D, e); out.push({ k: 'pol', p: M.apply(m, G.polar(D.polar.p1, v.a, v.d)) }); }
    const LT = lookTables(D);
    if ((D.vis && D.vis.states && D.vis.states.length > 1) || LT.length) {
      const b = E.bbox(e, d);
      if (G.bboxValid(b)) {
        if (D.vis && D.vis.states && D.vis.states.length > 1) out.push({ k: 'vis', p: { x: b.maxx, y: b.maxy } });
        LT.forEach((T, i) => out.push({ k: 'look', T, p: T.at ? M.apply(m, T.at) : { x: b.maxx, y: b.miny - i * (b.maxy - b.miny || b.maxx - b.minx) * 0.15 } }));
      }
    }
    return out;
  }
  E.gripInfo = (e, doc) => (e.type === 'insert' ? gripInfo(e, doc) : base.gripInfo ? base.gripInfo(e, doc) : null);
  E.grips = (e, doc) => e.type === 'insert' ? gripInfo(e, doc).map((g) => g.p) : e.type === 'attdef' ? [e.p] : base.grips(e, doc);
  /** Grip bấm là xong (lật, trạng thái hiển thị) — không cần chỉ điểm */
  E.gripClick = (e, i, doc) => { if (e.type !== 'insert') return base.gripClick ? base.gripClick(e, i, doc) : null; const g = gripInfo(e, doc)[i]; return g && (g.k === 'flip' || g.k === 'vis' || g.k === 'look' || g.k === 'agf' || g.k === 'cpt') ? g.k : null; };
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  E.moveGrip = (e, i, p, doc) => {
    if (e.type === 'attdef') { e.p = G.copy(p); return e; }
    if (e.type !== 'insert') return base.moveGrip(e, i, p, doc);
    const d = docOf(doc); const g = gripInfo(e, d)[i]; if (!g || g.k === 'ins' || !blockOf(e, d)) { e.p = G.copy(p); return e; }
    if (g.k === 'al') { alignRef(e, g.a, p, d); return e; } // chỉ dời, xoay cả tham chiếu
    if (g.k !== 'att') linkRef(e, d); const blk = blockOf(e, d);
    const inv = minv(insMatrix(e, blk)); if (!inv) return e; const q = M.apply(inv, p); const D = blk.dyn || {};
    if (g.k === 'cp') cpDrag(e, d, g.g, q);
    else if (g.k === 'cpt') { const R = cpRef(e, d), T = R.def.dyn.cp.table, r = T.rows[(cpRow(R, e) + 1) % T.rows.length]; setCp(e, d, Object.fromEntries(T.cols.map((n, i) => [n, r[i]]))); }
    else if (g.k === 'att') { e.attPos = Object.assign({}, e.attPos || {}, { [g.tag]: Object.assign({}, e.attPos && e.attPos[g.tag], { x: q.x, y: q.y }) }); }
    else if (g.k === 'str') { const u = G.norm(G.sub(D.stretch.p2, D.stretch.p1)); const L = G.dot(G.sub(q, D.stretch.p1), u); if (L > 1e-9) setDyn(e, d, { dist: L }); }
    else if (g.k === 'rot') { if (!G.eq(q, D.rot.c, 1e-12)) setDyn(e, d, { ang: G.normAng(G.ang(D.rot.c, q)) }); }
    else if (g.k === 'flip') setDyn(e, d, { flip: !(e.dyn && e.dyn.flip) });
    else if (g.k === 'vis') { const S = D.vis.states; const cur = visState(blk, e); e.dyn = Object.assign({}, e.dyn || {}, { vis: S[(S.indexOf(cur) + 1) % S.length].name }); }
    else if (g.k === 'xy') { const v = G.sub(q, D.xy.p1); setDyn(e, d, { xy: { x: v.x, y: v.y } }); }
    else if (g.k === 'pol') { const L = G.dist(D.polar.p1, q); if (L > 1e-9) setDyn(e, d, { polar: { d: L, a: G.normAng(G.ang(D.polar.p1, q)) } }); }
    else if (g.k === 'ag' || g.k === 'agf') {
      const P = agParam(D, g.id); if (!P) return e; const R = agRun(blk, e, d, []); const c = R.pos[P.id]; let v;
      if (P.t === 'lin') { const u = G.norm(G.sub(c.p2, c.p1)); v = P.mid ? 2 * G.dot(G.sub(q, G.mid(c.p1, c.p2)), u) : G.dot(G.sub(q, c.p1), u); if (!(v > 1e-9)) return e; }
      else if (P.t === 'pt') v = G.sub(q, G.sub(c.p1, R.vals[P.id]));
      else if (P.t === 'xy') v = R.loc(P, G.sub(q, c.p1));
      else if (P.t === 'rot') { if (G.eq(q, c.p1, 1e-12)) return e; v = G.normAng(G.ang({ x: 0, y: 0 }, R.loc(P, G.sub(q, c.p1)))); }
      else if (P.t === 'pol') { const w = R.loc(P, G.sub(q, c.p1)); if (!(G.len(w) > 1e-9)) return e; v = { d: G.len(w), a: G.normAng(G.ang({ x: 0, y: 0 }, w)) }; }
      else if (P.t === 'flip') v = !R.vals[P.id];
      keepPlace(e, d, () => { e.dyn = Object.assign({}, e.dyn || {}, { gv: Object.assign({}, (e.dyn && e.dyn.gv) || {}, { [P.id]: v }) }); });
    }
    else if (g.k === 'look') { const R = g.T.rows; const cur = lookupRow(blk, e, g.T); keepPlace(e, d, () => applyLookup(e, R[(R.indexOf(cur) + 1) % R.length])); }
    return e;
  };
  // giữ JS: đọc và sửa tham số khối động, danh sách đối tượng; phép tính hình chỉ vài số
  E.transform = (e, m) => {
    if (e.type === 'attdef') { const t = base.transform(AT(e), m); e.p = t.p; e.h = t.h; e.rot = t.rot; if (t.ha !== (e.ha || 0)) e.ha = t.ha; if (t.va !== (e.va || 0)) e.va = t.va; if (t.sk) e.sk = t.sk; else delete e.sk; return e; }
    if (e.type !== 'insert') return base.transform(e, m);
    const sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy;
    const xv = M.vec(m, { x: Math.cos(e.rot || 0) * sx, y: Math.sin(e.rot || 0) * sx });
    const k = Math.sqrt(Math.abs(M.det(m))), D = M.det(m) < 0 && !E.exact() ? CAD.curDoc : null, bk = D && blockOf(e, D), AW = bk && (xattDefs(e, bk).length || attDefs(bk).some((a) => !a.constant)) ? attribs(e, D) : null;
    const T3 = e.sh ? CAD.Curves.tilt : null; e.p = M.apply(m, e.p); if (T3) T3.setLin(e, T3.mul(m, T3.linOf(e))); else { e.rot = G.normAng(Math.atan2(xv.y, xv.x)); e.sx = G.len(xv); e.sy = sy * k * (M.det(m) < 0 ? -1 : 1); }
    if (sx < 0 && !T3) { e.sx = -e.sx; e.rot = G.normAng(e.rot + Math.PI); }
    if (AW && AW.length) { // MIRROR: chữ trong khối soi gương theo khối, còn thuộc tính vẫn đọc được (như AutoCAD) → hướng riêng của tham chiếu
      attPut(e, bk, AW.map(({ a, t }) => ({ a, t: attJust(E.transform(t, m), a) })));
    }
    return e;
  };
  /** Đặt chỗ, hướng riêng cho các thuộc tính theo chữ t trên bản vẽ */
  function attPut(e, bk, L) {
      const at = Object.assign({}, e.attPos), own = new Set(xattDefs(e, bk));
      for (const { a, t } of L) { const w = attLocal(e, bk, t); if (!w) continue; const key = tagKey(a.tag), z = attSpot(a, w); if (own.has(a)) { e.xatts = e.xatts.map((x) => { if (tagKey(x.tag) !== key) return x; const y = Object.assign({}, x, { p: w.p, rot: w.rot }); if (E.backward(w)) y.sk = [-1, 0]; else delete y.sk; return y; }); } else if (z) at[key] = z; else delete at[key]; }
      if (Object.keys(at).length) e.attPos = at; else delete e.attPos;
  }
  /** Bật, tắt soi gương cho chữ thuộc tính của tham chiếu e, điểm đặt đứng yên (như ô Backwards của EATTEDIT) */
  function attBack(e, on, doc) {
    const bk = blockOf(e, doc), L = bk ? attribs(e, doc).filter(({ t }) => E.backward(t) !== !!on) : []; if (L.length) attPut(e, bk, L.map(({ a, t }) => ({ a, t: E.setBack(t, on) }))); return e;
  }
  /** Đổi căn lề của chữ t về căn lề của định nghĩa a, chữ đứng yên */
  function attJust(t, a) {
    const ha = a.ha || 0, va = a.va || 0; if ((t.ha || 0) === ha && (t.va || 0) === va) return t; const u = Object.assign({}, t, { ha, va }), c1 = E.textCorners(t)[0], c2 = E.textCorners(u)[0];
    u.p = { x: t.p.x + c1.x - c2.x, y: t.p.y + c1.y - c2.y }; return u;
  }
  /** Chữ trên bản vẽ của một thuộc tính → chữ trong toạ độ khối của tham chiếu e */
  function attLocal(e, blk, t) { const Q = splitFlip(e, blk, insMatrix(e, blk)), inv = minv(Q.m); if (!inv) return null; t = E.place(Object.assign({}, t), inv); return Q.f ? E.transform(t, Q.f) : t; }
  /** Chỗ riêng của thuộc tính (cho e.attPos) khi chữ w (toạ độ khối) khác định nghĩa a: { x, y } hoặc { x, y, r, b }; null: đúng như định nghĩa */
  function attSpot(a, w, tol) {
    const da = Math.abs(Math.sin(((w.rot || 0) - (a.rot || 0)) / 2)), b = E.backward(w), turn = da > (tol || 1e-7) || b !== E.backward(a), far = G.dist(w.p, a.p) > (tol || 1e-9) * Math.max(1, a.h || 1);
    return turn ? Object.assign({ x: w.p.x, y: w.p.y, r: w.rot || 0 }, b ? { b: 1 } : null) : far ? { x: w.p.x, y: w.p.y } : null;
  }
  E.explode = (e, doc) => e.type === 'insert' && doc && CAD.Xref && CAD.Xref.isLocked(doc, e.name) ? null // tham chiếu ngoài: không phá vỡ
    : e.type === 'insert' ? expand(e, doc, false).map((x) => { const y = E.clone(x); delete y.id; return y; }) : base.explode(e, doc);
  E.TYPE_NAMES.insert = 'Tham chiếu khối (Block)';
  E.TYPE_NAMES.attdef = 'Định nghĩa thuộc tính (Attdef)';

  /* ---------- Định nghĩa khối ---------- */
  /** Tạo định nghĩa khối từ các đối tượng (toạ độ thế giới) với điểm gốc */
  function define(doc, name, basePt, ents) {
    const key = name.toUpperCase();
    const list = ents.map((e) => { const c = E.transform(CAD.Curves.unaf(E.clone(e)), M.translate(-basePt.x, -basePt.y)); delete c.id; return c; });
    const blk = doc.blocks[key] = { name, base: { x: 0, y: 0 }, ents: list };
    if (hasLink(list)) { ensureKeys(list); CAD.Hatch.remapAssoc(list, new Map(ents.map((e, i) => [e.id, list[i].bk])), 'bk', doc); }
    const W = CAD.Cons ? CAD.Cons.worldCons(doc) : [];
    if (W.length) { const to = new Map(); ensureKeys(list); ents.forEach((e, i) => { if (e.id != null) to.set(e.id, list[i].bk); }); const C = CAD.Cons, cp0 = C.cpOf(doc); let L = C.remap(W, to); if (!cp0) L = L.filter((c) => !C.isDim(c)); C.setCons(blk, L); const cp = C.cpFor(cp0, L); if (cp) blk.dyn = { cp }; } // ràng buộc nằm trọn trong các đối tượng đi theo vào khối
    doc.blockVer = (doc.blockVer || 0) + 1;
    return doc.blocks[key];
  }
  /** Phá vỡ khối: chép ràng buộc hình học của định nghĩa cho các mảnh đã thêm vào bản vẽ; kích thước ràng buộc bị bỏ (như AutoCAD). Trả về số ràng buộc */
  function explodeCons(doc, e, parts) {
    if (e.type === 'insert' && hasLink(parts)) { const at = new Map(); for (const x of parts) if (x.bk) at.set(x.bk, x.id); for (const x of parts) { const s = /#\d+$/.exec(x.bk || ''); if (s && x.type === 'hatch' && x.assoc) for (const k of ['src', 'sel', 'opt']) for (const q of x.assoc[k] || []) if (!at.has(q)) at.set(q, null); } CAD.Hatch.remapAssoc(parts, at, 'id', doc); }
    const C = CAD.Cons, blk = blockOf(e, doc); if (!C || !blk || !blk.cons || e.type !== 'insert') return 0;
    const to = new Map([...C.keyMap(parts)].map(([k, x]) => [k, x.id])), ids = new Map(parts.map((x) => [x.id, x]));
    if (C.live(doc)) return C.onSide(doc, new Set(to.values()), (s) => { C.use(s); return C.adopt(s, C.settle(C.remap(C.transformCons(blk.cons.filter((c) => !C.isDim(c)), M.mul(s.inv, insMatrix(e, blk))), to), s.index, true), true); }) || 0;
    C.use(doc); return C.adopt(doc, C.settle(C.remap(C.transformCons(blk.cons.filter((c) => !C.isDim(c)), insMatrix(e, blk)), to), ids, true), true);
  }
  /** Các khối đang được dùng (kể cả lồng nhau) */
  function usedNames(doc) {
    if (CAD.Keep) doc = CAD.Keep.Inv.full(doc); // cả khối mà đối tượng ẩn dùng
    const used = new Set(); const visit = (list) => { for (const e of list) if (e.type === 'insert') { const k = String(e.name).toUpperCase(); if (!used.has(k)) { used.add(k); const b = doc.blocks[k]; if (b) visit(b.ents); } } };
    visit(doc.allEntities ? doc.allEntities() : doc.entities);
    const S = doc.syms, names = []; for (const p of [doc.dimStyle, doc.dimOv, ...((S && S.ds) || []).map((d) => d.p)]) if (p) names.push(p.dimblk, p.dimblk1, p.dimblk2); for (const d of (S && S.ds) || []) names.push(...Object.values(d.bk || {})); // khối mũi tên của kiểu kích thước
    for (const l of [doc.allEntities ? doc.allEntities() : doc.entities, ...Object.values(doc.blocks).map((b) => (b && b.ents) || [])]) for (const e of l) if (e.type === 'mleader') { if (e.bk) names.push(e.bk.n); names.push(e.ah, ...e.L.flatMap((q) => q.ln.map((z) => z.ah))); } else if (e.ov && e.type === 'dim') names.push(e.ov.dimblk, e.ov.dimblk1, e.ov.dimblk2); // … và của biến ghi đè riêng
    for (const l of [doc.allEntities ? doc.allEntities() : doc.entities, ...Object.values(doc.blocks).map((b) => (b && b.ents) || [])]) for (const e of l) if (e.tb) names.push(...CAD.Tbl.blocks(e)); // khối trong ô của bảng
    for (const s of doc.mls || []) names.push(s.ah, s.cb); // kiểu MLEADER: mũi tên, khối nội dung
    for (const n of names) { const k = String(n || '').toUpperCase(); if ( doc.blocks[k] && !used.has(k)) { used.add(k); visit(doc.blocks[k].ents || []); } }
    return used;
  }
  /** Khối cần ghi khi lưu: mọi khối có tên (như AutoCAD, giữ đến khi PURGE) + khối vô danh còn được dùng, kể cả khối lồng bên trong */
  function keepNames(doc) {
    const keep = usedNames(doc); const visit = (list) => { for (const e of list) if (e.type === 'insert') { const k = String(e.name).toUpperCase(); if (!keep.has(k)) { keep.add(k); const b = doc.blocks[k]; if (b) visit(b.ents); } } };
    for (const [k, b] of Object.entries(doc.blocks)) if (!k.startsWith('*') && b) { keep.add(k); visit(b.ents || []); }
    return keep;
  }
  /** Khối có chứa (trực tiếp/gián tiếp) khối tên name? — chống đệ quy */
  function contains(doc, ents, name, depth = 0) {
    const k = name.toUpperCase(); if (depth > 16) return true;
    return ents.some((e) => e.type === 'insert' && (String(e.name).toUpperCase() === k || (doc.blocks[String(e.name).toUpperCase()] && contains(doc, doc.blocks[String(e.name).toUpperCase()].ents, name, depth + 1))));
  }

  /* ---------- Thư viện ký hiệu (kích thước mm, gốc tại điểm chèn) ---------- */
  const L = (x1, y1, x2, y2) => ({ type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Ci = (x, y, r) => ({ type: 'circle', c: { x, y }, r, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Ar = (x, y, r, a1, a2) => ({ type: 'arc', c: { x, y }, r, a1: G.rad(a1), a2: G.rad(a2), layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Pl = (pts, closed) => ({ type: 'pline', pts: pts.map(([x, y, b]) => ({ x, y, b: b || 0 })), closed, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Tx = (x, y, h, s, ha = 1, va = 2) => ({ type: 'text', p: { x, y }, h, rot: 0, text: s, ha, va, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const Ha = (loops, pat, scale) => ({ type: 'hatch', loops: loops.map((l) => l.map(([x, y, b]) => ({ x, y, b: b || 0 }))), pat, scale, ang: 0, layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 });
  const hex = (s) => { const R = s / Math.sqrt(3); return Pl([0, 1, 2, 3, 4, 5].map((k) => [R * Math.cos(k * Math.PI / 3), R * Math.sin(k * Math.PI / 3)]), true); };

  const LIBRARY = {
    // Điện (IEC 60617) — vẽ cho tỉ lệ 1:1, cỡ ký hiệu ~10 mm
    'E-OCAM': { group: 'Điện', d: 'Ổ cắm', ents: [Ar(0, 0, 4, 0, 180), L(-4, 0, 4, 0), L(0, 4, 0, 7)] },
    'E-OCAM-DOI': { group: 'Điện', d: 'Ổ cắm đôi', ents: [Ar(0, 0, 4, 0, 180), L(-4, 0, 4, 0), L(-1.5, 4, -1.5, 7), L(1.5, 4, 1.5, 7)] },
    'E-CONGTAC': { group: 'Điện', d: 'Công tắc 1 cực', ents: [Ci(0, 0, 1.5), L(1.06, 1.06, 6.4, 6.4), L(6.4, 6.4, 8, 4.8)] },
    'E-DEN': { group: 'Điện', d: 'Đèn', ents: [Ci(0, 0, 5), L(-3.54, -3.54, 3.54, 3.54), L(-3.54, 3.54, 3.54, -3.54)] },
    'E-DEN-HUYNHQUANG': { group: 'Điện', d: 'Đèn huỳnh quang', ents: [L(-10, 0, 10, 0), L(-10, -2, -10, 2), L(10, -2, 10, 2)] },
    'E-NOIDAT': { group: 'Điện', d: 'Nối đất', ents: [L(0, 0, 0, -5), L(-4, -5, 4, -5), L(-2.6, -6.5, 2.6, -6.5), L(-1.2, -8, 1.2, -8)] },
    'E-CB': { group: 'Điện', d: 'Aptomat (CB)', ents: [L(0, 0, 0, 4), L(0, 4, 3.5, 10), L(0, 10, 0, 14), L(-1, 3, 1, 5), L(-1, 5, 1, 3)] },
    'E-CAUCHI': { group: 'Điện', d: 'Cầu chì', ents: [Pl([[-1.5, 2], [1.5, 2], [1.5, 10], [-1.5, 10]], true), L(0, 0, 0, 12)] },
    'E-TU': { group: 'Điện', d: 'Tủ điện', ents: [Pl([[-6, -3], [6, -3], [6, 3], [-6, 3]], true), Ha([[[-6, -3], [6, -3], [-6, 3]]], 'SOLID', 1)] },
    // Cơ khí
    'M-DAIOC-M10': { group: 'Cơ khí', d: 'Đai ốc lục giác M10 (S16)', ents: [hex(16), Ci(0, 0, 8 * 0.95), Ci(0, 0, 5), Ar(0, 0, 4.25, 0, 270)] },
    'M-DAIOC-M12': { group: 'Cơ khí', d: 'Đai ốc lục giác M12 (S18)', ents: [hex(18), Ci(0, 0, 9 * 0.95), Ci(0, 0, 6), Ar(0, 0, 5.1, 0, 270)] },
    'M-DAUTAM': { group: 'Cơ khí', d: 'Dấu tâm lỗ', ents: [L(-6, 0, 6, 0), L(0, -6, 0, 6)] },
    'M-DONHAM': { group: 'Cơ khí', d: 'Ký hiệu độ nhám', ents: [L(-3, 5.2, 0, 0), L(0, 0, 6, 10.4), L(6, 10.4, 14, 10.4), Tx(7, 12.5, 2.5, 'Ra 1.6', 1, 0)] },
    'M-CHUAN': { group: 'Cơ khí', d: 'Ký hiệu chuẩn (datum)', ents: [Pl([[-3, 0], [3, 0], [0, 4]], true), Ha([[[-3, 0], [3, 0], [0, 4]]], 'SOLID', 1), L(0, 4, 0, 8), Pl([[-3.5, 8], [3.5, 8], [3.5, 15], [-3.5, 15]], true), Tx(0, 11.5, 3.5, 'A')] },
    // Xây dựng (kích thước thật, mm)
    'A-CUA-900': { group: 'Xây dựng', d: 'Cửa đi 900', ents: [L(0, 0, 0, 900), Ar(0, 0, 900, 0, 90), L(-50, 0, 0, 0), L(900, 0, 950, 0)] },
    'A-CUASO-1200': { group: 'Xây dựng', d: 'Cửa sổ 1200 (tường 220)', ents: [Pl([[0, 0], [1200, 0], [1200, 220], [0, 220]], true), L(0, 90, 1200, 90), L(0, 130, 1200, 130)] },
    'A-COT-400': { group: 'Xây dựng', d: 'Cột 400×400', ents: [Pl([[-200, -200], [200, -200], [200, 200], [-200, 200]], true), Ha([[[-200, -200], [200, -200], [200, 200], [-200, 200]]], 'ANSI31', 20)] },
    'A-TRUC': { group: 'Xây dựng', d: 'Đầu trục định vị', ents: [Ci(0, 0, 400), Tx(0, 0, 300, 'A')] },
    'A-COTCAO': { group: 'Xây dựng', d: 'Ký hiệu cốt cao độ', ents: [Pl([[-150, 150], [150, 150], [0, 0]], true), L(0, 150, 1200, 150), Tx(150, 250, 200, '±0.000', 0, 0)] },
  };
  function fromLibrary(doc, name) {
    const k = String(name).toUpperCase(); const lib = LIBRARY[k]; if (!lib) return null;
    for (const e of lib.ents) if (e.layer !== '0') doc.ensureLayer(e.layer);
    doc.blocks[k] = CAD.Units.stamp(doc, { name: k, base: { x: 0, y: 0 }, ents: lib.ents.map(E.clone) }, 4); doc.blockVer = (doc.blockVer || 0) + 1;
    if (lib.dyn) doc.blocks[k].dyn = JSON.parse(JSON.stringify(lib.dyn)); // khối động (trạng thái hiển thị, lật, kéo giãn)
    return doc.blocks[k];
  }

  /* ---------- Sửa khối: BEDIT (sửa định nghĩa) / REFEDIT (sửa tại chỗ một tham chiếu) ----------
     Phiên sửa lưu trong doc.edit (nằm trong trạng thái hoàn tác nên undo/redo đi xuyên qua phiên sửa). */
  const stripIds = (list) => list.map((x) => { const c = E.clone(x); delete c.id; delete c.hid; return c; });
  /** Đường phụ ẩn của khối: khi sửa khối thì hiện ra (nét đứt, màu xám), lưu lại thì về như cũ */
  const cgOpen = (blk) => (blk.cg || []).map((x) => Object.assign(E.clone(x), { cst: { lt: x.lt, color: x.color }, lt: 'DASHED', color: 8 }));
  const cgClose = (blk, ents) => { const L = ents.filter((x) => x.cst).map((x) => { const y = Object.assign({}, x); delete y.cst; for (const k of ['lt', 'color']) if (x.cst[k] == null) delete y[k]; else y[k] = x.cst[k]; return y; }); if (L.length) blk.cg = L; else delete blk.cg; return ents.filter((x) => !x.cst); };
  /** Mở Block Editor: không gian mô hình tạm thời là nội dung khối (toạ độ khối) */
  const linkIn = (list, doc) => { if (hasLink(list)) CAD.Hatch.remapAssoc(list, new Map(list.map((x) => [x.bk, x.id])), 'id', doc); };
  /** Lưu vào khối: liên kết của mặt cắt đổi từ id của đối tượng sang khoá trong khối */
  const linkOut = (from, ents, doc) => { if (hasLink(ents)) CAD.Hatch.remapAssoc(ents, new Map(from.map((x, i) => [x.id, ents[i].bk])), 'bk', doc); };
  function beginBedit(doc, name) {
    if (doc.edit) throw new Error('Đang trong một phiên sửa khối.');
    const key = String(name).toUpperCase();
    let blk = doc.blocks[key];
    if (!blk && LIBRARY[key]) blk = fromLibrary(doc, key);
    if (!blk) { blk = { name, base: { x: 0, y: 0 }, ents: [] }; doc.blocks[key] = blk; doc.blockVer = (doc.blockVer || 0) + 1; }
    ensureKeys(blk.ents);
    const vis = blk.dyn && blk.dyn.vis && blk.dyn.vis.states && blk.dyn.vis.states[0];
    { const q = basePt(blk.dyn), b = blk.base || { x: 0, y: 0 }; if (q) { q.x = b.x; q.y = b.y; } } // điểm gốc đã đổi ngoài Block Editor
    doc.edit = { kind: 'BEDIT', name: blk.name, model: doc.model, space: doc.space, dyn: blk.dyn ? lookIds(E.clone(blk.dyn)) : null, vis: vis ? vis.name : null, isNew: !blk.ents.length };
    if (doc.cons) doc.edit.cons = doc.cons;
    doc.space = 'MODEL'; doc.vpId = null;
    doc.model = [...blk.ents, ...cgOpen(blk)].map((x) => { const c = E.clone(x); c.id = doc.nextId++; return c; }); linkIn(doc.model, doc);
    const C = CAD.Cons, km = C.keyMap(doc.model); C.setCons(doc, C.remap(C.settle(blk.cons, km), new Map([...km].map(([k, x]) => [k, x.id]))));
    doc.rebuildIndex();
    return blk;
  }
  /** Mở REFEDIT: đối tượng của khối được đặt vào bản vẽ (toạ độ thế giới), các đối tượng khác bị khoá */
  function beginRefedit(doc, ins) {
    if (doc.edit) throw new Error('Đang trong một phiên sửa khối.');
    const blk = blockOf(ins, doc); if (!blk) throw new Error('Không tìm thấy định nghĩa khối.');
    const m = insMatrix(ins, blk); const list = doc.entities; const idx = list.indexOf(ins);
    doc.edit = { kind: 'REFEDIT', name: blk.name, ins: E.clone(ins), idx, m, others: list.filter((x) => x !== ins).map((x) => x.id), space: doc.space };
    doc.entities = list.filter((x) => x !== ins); ensureKeys(blk.ents);
    const got = []; for (const src of [...blk.ents, ...cgOpen(blk)]) { const c = CAD.Curves.affineRT(E.clone(src), m); c.id = doc.nextId++; doc.entities.push(c); got.push(c); } linkIn(got, doc);
    if (blk.cons) { // tỉ lệ X, Y khác nhau: ràng buộc giữ ở toạ độ khối (doc.edit.off), giải ở đó khi sửa hình
      const C = CAD.Cons, km = C.keyMap(got), all = C.settle(C.transformCons(blk.cons, m), km), fit = new Set(C.uneven(m) ? [] : C.settle(all, km, true)), src = C.settle(blk.cons, km); const off = src.filter((c, i) => !fit.has(all[i]));
      if (off.length) doc.edit.off = off; C.setCons(doc, [...(doc.cons || []), ...C.remap([...fit], new Map([...km].map(([k, x]) => [k, x.id])))]);
    }
    doc.rebuildIndex();
    return blk;
  }
  /** Các đối tượng thuộc tập làm việc của REFEDIT (kể cả đối tượng mới vẽ trong phiên) */
  const refWorking = (doc) => { const ed = doc.edit; const o = new Set(ed.others); return doc.entities.filter((x) => !o.has(x.id)); };
  /** Đóng phiên sửa. save=true: ghi vào định nghĩa khối (mọi tham chiếu cập nhật). Trả về {ok, n, err} */
  function endEdit(doc, save) {
    const ed = doc.edit; if (!ed) return { ok: false, err: 'Không có phiên sửa khối nào đang mở.' };
    const key = String(ed.name).toUpperCase(); const blk = doc.blocks[key];
    let n = 0, lost = 0; const C = CAD.Cons;
    // tham chiếu qua khối *U tính sẵn của AutoCAD: nối thẳng vào định nghĩa để theo hình mới, giữ giá trị riêng
    const live = []; if (save && hasCp(blk)) for (const L of [doc.model, ed.model, ...(doc.layouts || []).map((l) => l.ents), ...Object.values(doc.blocks).map((b) => b.ents)]) for (const x of L || []) if (x.type === 'insert') { const R = cpRef(x, doc); if (R && R.u && R.def === blk) live.push([x, R]); }
    if (ed.kind === 'BEDIT') {
      if (save && blk) {
        const ents = stripIds(doc.model);
        if (contains(doc, ents, ed.name)) return { ok: false, err: 'Khối không thể chứa chính nó.' };
        ensureKeys(ents); linkOut(doc.model, ents, doc); blk.ents = cgClose(blk, ents); n = blk.ents.length; C.setCons(blk, C.settle(C.remap(doc.cons, new Map(doc.model.map((x, i) => [x.id, ents[i].bk]))), C.keyMap(ents)));
        C.pruneVars(ed.dyn, blk.cons); if (ed.dyn && (isDyn({ dyn: ed.dyn }) || ed.dyn.cp)) blk.dyn = ed.dyn; else delete blk.dyn;
        { const q = basePt(blk.dyn); if (q) blk.base = G.copy(q); }
      } else if (blk && ed.isNew && !blk.ents.length) delete doc.blocks[key]; // khối mới chưa lưu: bỏ
      doc.model = ed.model; doc.space = ed.space; C.setCons(doc, ed.cons);
    } else {
      const work = refWorking(doc);
      if (save && blk) {
        const inv = minv(ed.m); if (!inv) return { ok: false, err: 'Tham chiếu có tỉ lệ 0, không thể lưu.' };
        const ents = stripIds(work).map((x) => CAD.Curves.affineRT(x, inv, true));
        if (contains(doc, ents, ed.name)) return { ok: false, err: 'Khối không thể chứa chính nó.' };
        ensureKeys(ents); linkOut(work, ents, doc); blk.ents = cgClose(blk, ents); n = blk.ents.length;
        const km = C.keyMap(ents), mine = C.transformCons(C.remap(doc.cons, new Map(work.map((x, i) => [x.id, ents[i].bk]))), inv), L = C.settle([...mine, ...(ed.off || [])], km, true); lost = mine.length + (ed.off || []).length - L.length; C.setCons(blk, L); const D0 = ed.tdyn || blk.dyn; if (D0 && (D0.cp || ed.tdyn)) { const D = Object.assign({}, D0); C.pruneVars(D, blk.cons); if (isDyn({ dyn: D }) || D.cp) blk.dyn = D; else delete blk.dyn; }
      }
      if (save && blk) { const q = basePt(blk.dyn); if (q && !G.eq(q, blk.base || { x: 0, y: 0 })) { blk.base = G.copy(q); ed.ins.p = Object.assign({}, ed.ins.p, M.apply(ed.m, q)); } } // đổi điểm gốc: tham chiếu đang sửa đứng yên trên bản vẽ
      const ws = new Set(work.map((x) => x.id)); C.setCons(doc, (doc.cons || []).filter((c) => !c.r.some((r) => ws.has(r[0])))); const list = doc.entities.filter((x) => !ws.has(x.id));
      list.splice(Math.max(0, Math.min(ed.idx, list.length)), 0, ed.ins); doc.entities = list;
    }
    for (const [x, R] of live) {
      const cv = {}; for (const k of Object.keys(R.cv)) if (hasCp(blk) && blk.dyn.cp.vars.some((q) => q.n === k && q.id != null && q.v !== R.cv[k])) cv[k] = R.cv[k];
      const D = {}; if (Object.keys(cv).length && C.solveBlock(blk, cv)) D.cv = cv; if (R.gv && blk.dyn && blk.dyn.ag) { const gv = {}; for (const [k, v] of Object.entries(R.gv)) if (agParam(blk.dyn, +k)) gv[k] = v; if (Object.keys(gv).length) D.gv = gv; } if (R.vis != null && blk.dyn && blk.dyn.vis && blk.dyn.vis.states.some((s) => s.name === R.vis)) D.vis = R.vis; x.name = blk.name; delete x.xr; if (Object.keys(D).length) x.dyn = D; else delete x.dyn;
    }
    doc.edit = null; doc.blockVer = (doc.blockVer || 0) + 1; doc.rebuildIndex();
    return { ok: true, n, lost, kind: ed.kind, name: ed.name, saved: !!save };
  }
  /** Trạng thái hiển thị đang sửa trong Block Editor */
  const editVis = (doc) => { const ed = doc.edit; if (!ed || (ed.kind !== 'BEDIT' && ed.vis == null)) return null; const D = editDyn(doc); if (!D || !D.vis) return null; return D.vis.states.find((s) => s.name === ed.vis) || D.vis.states[0] || null; }; // REFEDIT: chưa chọn trạng thái nào thì hiện mọi đối tượng
  /** Phần động của khối đang sửa: BEDIT là doc.edit.dyn; REFEDIT là bản sao đang sửa (doc.edit.tdyn, xem inplace.js), chưa sửa gì thì của định nghĩa */
  const editDyn = (doc) => { const ed = doc.edit; return !ed ? null : ed.kind === 'BEDIT' ? ed.dyn : ed.tdyn || (doc.blocks[String(ed.name).toUpperCase()] || {}).dyn || null; };

  /* ---------- WBLOCK: bản vẽ mới chỉ chứa một khối / các đối tượng chọn ---------- */
  function wblockDoc(doc, src) {
    const out = new CAD.Doc(); out.layers = E.clone(doc.layers); out.dimStyle = Object.assign({}, doc.dimStyle); if (doc.dimOv) out.dimOv = Object.assign({}, doc.dimOv); if (doc.syms) out.syms = E.clone(doc.syms); out.ltscale = doc.ltscale; out.textH = doc.textH; out.dxfVersion = doc.dxfVersion; out.units = CAD.Units.of(doc);
    let ents, cons = null; const bp = src.base || { x: 0, y: 0 }, C = CAD.Cons;
    if (src.block) { const blk = doc.blocks[String(src.block).toUpperCase()]; if (!blk) return null; out.units = CAD.Units.ofBlock(doc, blk); ents = stripIds(blk.ents).map((x) => E.transform(x, M.translate(-(blk.base ? blk.base.x : 0), -(blk.base ? blk.base.y : 0)))); if (blk.cons) { const km = C.keyMap(ents); cons = [blk.cons, km, blk.dyn && blk.dyn.cp]; } }
    else { ents = stripIds(src.ents || []).map((x) => E.transform(CAD.Curves.unaf(x), M.translate(-bp.x, -bp.y))); if (doc.cons) cons = [doc.cons, new Map((src.ents || []).map((x, i) => [x.id, ents[i]])), C.cpOf(doc)]; }
    // các khối được dùng (kể cả lồng nhau)
    const need = new Set(); const visit = (list) => { for (const x of list) if (x.type === 'insert') { const k = String(x.name).toUpperCase(); if (!need.has(k) && doc.blocks[k]) { need.add(k); visit(doc.blocks[k].ents); } } };
    visit(ents); for (const k of need) out.blocks[k] = CAD.Units.stamp(out, E.clone(doc.blocks[k]), CAD.Units.of(doc)); if (out.units === 4) delete out.units;
    for (const x of ents) { if (x.layer && !out.layer(x.layer)) out.ensureLayer(x.layer); out.add(x, true); }
    if (hasLink(ents)) CAD.Hatch.remapAssoc(ents, src.block ? new Map(ents.map((x) => [x.bk, x.id])) : new Map((src.ents || []).map((x, i) => [x.id, ents[i].id])), 'id', out);
    if (cons) { C.use(out); let L = C.settle(C.remap(cons[0], new Map([...cons[1]].map(([k, x]) => [k, x.id]))), new Map(ents.map((x) => [x.id, x]))); const cp = C.cpFor(cons[2], L); if (cp) out.cp = cp; else L = L.filter((c) => !C.isDim(c)); C.setCons(out, L); }
    out.blockVer++; out.dirty = false;
    return out;
  }

  /** Hình thể hiện (toạ độ khối) của một tham chiếu khối động: đã áp hiển thị/kéo giãn/lật — dùng khi ghi DXF (*U…) */
  function resolvedEnts(e, doc, hid) { // hid (Set): lấy cả đối tượng ẩn ở trạng thái hiển thị này và cho biết đối tượng nào ẩn
    const blk = blockOf(e, doc); if (!blk) return [];
    const fm = flipMatrix(e, blk), st = hid && visState(blk, e), hs = st && st.hide && st.hide.length ? new Set(st.hide) : null;
    const all = hs ? Object.assign({}, blk, { dyn: Object.assign({}, blk.dyn, { vis: undefined }) }) : blk;
    const CG = hid && blk.cg && blk.cg.length ? CAD.Cons.cgOf(blk, cvSet(blk.dyn || {}, e)) : [], cs = new Set(CG); // đường phụ ẩn đi cùng khối *U
    return dynEnts(all, e, doc).concat(CG).map((x) => { const y = fm ? E.transform(E.clone(x), fm) : hid ? Object.assign({}, x) : x; if (cs.has(x) || (hs && x.bk && hs.has(x.bk.replace(/#\d+$/, '')))) hid.add(y); return y; });
  }
  /** ATTRIB của tham chiếu: định nghĩa + chữ trong toạ độ thế giới (không gồm thuộc tính hằng) */
  function attribs(e, doc) {
    const blk = blockOf(e, doc); if (!blk) return [];
    const Q = splitFlip(e, blk, insMatrix(e, blk)); const out = [];
    for (const a of dynEnts(blk, e, doc).concat(xattDefs(e, blk))) if (a.type === 'attdef' && !a.constant) {
      const t = E.unsk(placed(E.clone(attAsText(attPlaced(e, a), attValue(e, a))), Q));
      if (!t.layer || t.layer === '0') t.layer = e.layer;
      if (t.color === 'BYBLOCK') t.color = e.color; if (t.tr === 'BYBLOCK') t.tr = e.tr; if (t.pst === 'BYBLOCK') { if (e.pst) t.pst = e.pst; else delete t.pst; }
      out.push({ a, t });
    }
    return out;
  }

  /* ---------- Thuộc tính nhiều dòng: ô một dòng / dòng lệnh dùng \P như AutoCAD ---------- */
  const mlOut = (v) => String(v == null ? '' : v).replace(/\n/g, '\\P');
  const mlIn = (v) => String(v == null ? '' : v).replace(/\\P/gi, '\n');
  /** Thuộc tính nhiều dòng (định nghĩa có ml, hoặc giá trị đã có nhiều dòng) */
  const isML = (a, v) => !!(a && a.ml) || String(v == null ? '' : v).includes('\n');

  /* ---------- ATTSYNC: cập nhật thuộc tính của mọi tham chiếu theo định nghĩa hiện tại ---------- */
  /** Mọi tham chiếu (cả trong khối khác) của khối name */
  function insertsOf(doc, name) {
    const k = String(name).toUpperCase(); const out = [];
    for (const e of doc.allEntities()) if (e.type === 'insert' && String(e.name).toUpperCase() === k) out.push(e);
    for (const b of Object.values(doc.blocks)) if (b && b.ents) for (const e of b.ents) if (e.type === 'insert' && String(e.name).toUpperCase() === k) out.push(e);
    return out;
  }
  /** Như AutoCAD ATTSYNC: giữ giá trị của tag còn trong định nghĩa, thêm tag mới (giá trị mặc định), bỏ tag không còn,
   *  đưa vị trí về theo định nghĩa (bỏ attPos), bỏ thuộc tính mồ côi (xatts). rename: { TAG_CŨ: TAG_MỚI } giữ giá trị khi đổi tên. Trả về số tham chiếu */
  function attSync(doc, name, rename) {
    const blk = doc.blocks[String(name).toUpperCase()]; if (!blk) return 0;
    const defs = attDefs(blk).filter((a) => !a.constant); const list = insertsOf(doc, name);
    for (const e of list) {
      const old = Object.assign({}, e.atts || {});
      if (rename) for (const [a, b] of Object.entries(rename)) if (a in old && !(b in old)) { old[b] = old[a]; delete old[a]; }
      const v = {}; for (const a of defs) { const k = tagKey(a.tag); v[k] = k in old ? old[k] : (a.def || ''); }
      if (defs.length) e.atts = v; else delete e.atts;
      delete e.attPos; delete e.attFit; delete e.xatts;
    }
    doc.blockVer = (doc.blockVer || 0) + 1;
    return list.length;
  }

  /* ---------- Trích xuất thuộc tính (ATTEXT / DATAEXTRACTION) ---------- */
  /** Bảng dữ liệu từ các tham chiếu khối: cột Khối, [Số lượng], thuộc tính…, [Layer, X, Y, Góc]. combine: gộp dòng giống nhau */
  function extract(doc, ents, o = {}) {
    const d = docOf(doc); const ins = ents.filter((e) => e && e.type === 'insert' && blockOf(e, d) && !String(e.name).startsWith('*'));
    const tags = []; const seen = new Set();
    for (const e of ins) for (const a of attDefs(blockOf(e, d))) { const k = tagKey(a.tag); if (!seen.has(k)) { seen.add(k); tags.push(k); } }
    const geo = !o.combine && o.geometry !== false; const prec = o.prec == null ? 3 : o.prec;
    const cols = ['Khối', ...(o.combine ? ['Số lượng'] : []), ...tags, ...(geo ? ['Layer', 'X', 'Y', 'Góc'] : [])];
    let rows = ins.map((e) => {
      const blk = blockOf(e, d); const vals = {}; for (const a of attDefs(blk)) vals[tagKey(a.tag)] = attValue(e, a);
      const r = [blk.name, ...tags.map((t) => (vals[t] == null ? '' : String(vals[t])))];
      if (geo) r.push(e.layer || '0', G.fmt(e.p.x, prec), G.fmt(e.p.y, prec), G.fmt(G.deg(e.rot || 0), 2));
      return r;
    });
    const nat = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
    rows.sort((a, b) => { for (let i = 0; i < a.length; i++) { const c = nat(a[i], b[i]); if (c) return c; } return 0; }); // theo khối rồi giá trị (Q2 trước Q10)
    if (o.combine) {
      const m = new Map(); for (const r of rows) { const k = JSON.stringify(r); const c = m.get(k); if (c) c.n++; else m.set(k, { r, n: 1 }); }
      rows = [...m.values()].map(({ r, n }) => [r[0], String(n), ...r.slice(1)]);
    }
    return { cols, rows, n: ins.length };
  }
  /** Bảng → CSV (RFC 4180, có BOM UTF-8 để Excel đọc đúng tiếng Việt) */
  const toCSV = (t, sep = ',') => '\uFEFF' + [t.cols, ...t.rows].map((r) => r.map((v) => { const s = String(v == null ? '' : v); return /["\r\n]/.test(s) || s.includes(sep) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(sep)).join('\r\n') + '\r\n';

  CAD.Blocks = { lifted, subIns, kidsNear, kidsWork, _: { agParam, agDefault, agValid, xyN, stretchAs, stretchEnt }, attBack, attLocal, attSpot, nearChild, expand, expandS, expandL, resolvedEnts, attribs, childBox, insMatrix, define, usedNames, keepNames, contains, LIBRARY, fromLibrary,
    attDefs, xattDefs, attValue, defaultAtts, attAsText, tagKey, dynEnts, isDyn, visState, stretchEnt, stretchDelta, ensureKeys, minv,
    lookTables, setLookTables, lookIds, isLookCol, lookOf, VISCOL, flatTable, tabBad, lookName, USER_T, userVal, setUser, userNameOk, hasCp, cpRef, cpVals, cpRow, rowCpv, colVals, colName, colKind, colProp, cellText, cellEq, flipCell, dynVals, setDyn, agCol, agCols, agColVal, xySign, isAgCol, setCp, cvSet, explodeCons, beginBedit, beginRefedit, endEdit, refWorking, editVis, editDyn, wblockDoc, gripInfo, fitMem, attPlaced, attMode, arrayCount, stretchLen, extract, toCSV, mlOut, mlIn, isML, insertsOf, attSync, xyVal, polarVal, geomSig, xyCount, lookupRow, applyLookup, agRun, agFromStored, agDiff, agDefault, basePt, keepPlace, alignList, alignRef, alignInsert, setAlignTol, linkRef };
})(globalThis.CAD = globalThis.CAD || {});
