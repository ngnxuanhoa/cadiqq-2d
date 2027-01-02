/* CADIQQ - Bộ máy lệnh (generator) và các lệnh vẽ / hiệu chỉnh / ghi kích thước / truy vấn */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, M = CAD.M;

  /* ---------- Yêu cầu nhập (yield từ lệnh) ---------- */
  const P = (prompt, o = {}) => Object.assign({ type: 'point', prompt }, o);       // điểm | từ khoá | null
  const D = (prompt, o = {}) => Object.assign({ type: 'dist', prompt }, o);        // số | điểm(→ khoảng cách từ base)
  const D2 = D; // tên khác cho lời nhắc khoảng cách (nơi biến D là định nghĩa khối động)
  const A = (prompt, o = {}) => Object.assign({ type: 'angle', prompt }, o);       // độ | điểm(→ góc từ base)
  const N = (prompt, o = {}) => Object.assign({ type: 'number', prompt }, o);
  const K = (prompt, keywords, o = {}) => Object.assign({ type: 'keyword', prompt, keywords }, o);
  const S = (prompt, o = {}) => Object.assign({ type: 'select', prompt: prompt || 'Chọn đối tượng' }, o);
  const ENT = (prompt, o = {}) => Object.assign({ type: 'entity', prompt }, o);    // {e, pt}
  const T = (prompt, o = {}) => Object.assign({ type: 'text', prompt }, o);
  const isPt = (v) => v && typeof v === 'object' && typeof v.x === 'number';

  const mk = {
    line: (a, b) => ({ type: 'line', p1: G.copy(a), p2: G.copy(b) }),
    circle: (c, r) => ({ type: 'circle', c: G.copy(c), r }),
    arc: (c, r, a1, a2) => ({ type: 'arc', c: G.copy(c), r, a1: G.normAng(a1), a2: G.normAng(a2) }),
    pline: (pts, closed) => ({ type: 'pline', pts: pts.map((p) => E.PW.set({ x: p.x, y: p.y, b: p.b || 0 }, p.sw, p.ew)), closed: !!closed }),
  };
  CAD.mk = mk;
  const ghost = (e, dash) => Object.assign(e, { _c: '#e8e8e8', _dash: !!dash });

  /* ---------- Biến dùng chung giữa các lệnh ---------- */
  const vars = { filletR: 0, chamferD1: 0, chamferD2: 0, offsetD: 10, polySides: 4, arrRows: 2, arrCols: 3, arrDr: 20, arrDc: 20, arrN: 6, arrFill: 360, scaleK: 1 };
  CAD.vars = vars;

  const COMMANDS = {};
  const ALIASES = {};
  const def = (name, aliases, desc, fn, opts = {}) => {
    COMMANDS[name] = Object.assign({ name, desc, fn }, opts);
    ALIASES[name] = name; for (const a of aliases) ALIASES[a] = name;
  };

  /* Hỗ trợ: tạo bản sao xem trước của các đối tượng đã chọn với ma trận m */
  const previewXf = (cad, ids, mfn) => (cur) => {
    const m = mfn(cur); if (!m) return [];
    return ids.slice(0, 300).map((id) => { const e = cad.doc.get(id); if (!e) return null; const c = E.mirror(E.clone(e), m, cad.doc); c._c = '#9fc5ff'; return c; }).filter(Boolean);
  };
  const editableIds = (cad, ids) => ids.filter((id) => { const e = cad.doc.get(id); return e && cad.doc.isEditable(e); });

  /* ================= VẼ ================= */
  def('LINE', ['L'], 'Vẽ đoạn thẳng', function* (cad) {
    let p1 = yield P('Chỉ định điểm đầu:'); if (!isPt(p1)) return;
    const first = p1; const made = [];
    for (;;) {
      const kw = made.length >= 2 ? ['Close', 'Undo'] : ['Undo'];
      const p2 = yield P('Chỉ định điểm tiếp theo', { base: p1, keywords: kw, preview: (c) => [ghost(mk.line(p1, c))] });
      if (p2 == null) return;
      if (p2 === 'Undo') { const m = made.pop(); if (m) { if (cad.doc.cons) CAD.Cons.removeFor(cad.doc, [m.id]); cad.doc.remove([m.id]); p1 = m.from; } continue; }
      if (p2 === 'Close') { cad.commit('LINE', () => cad.doc.add(mk.line(p1, first))); return; }
      if (G.eq(p1, p2)) continue;
      const e = cad.commit('LINE', () => cad.doc.add(mk.line(p1, p2)));
      made.push({ id: e.id, from: p1 }); p1 = p2;
    }
  });

  def('PLINE', ['PL'], 'Vẽ đa tuyến (đoạn thẳng + cung)', function* (cad) {
    const p0 = yield P('Chỉ định điểm đầu:'); if (!isPt(p0)) return;
    const pts = [{ x: p0.x, y: p0.y, b: 0 }]; let arc = false; let closed = false;
    let w0 = vars.plineW || 0, w1 = w0; if (w0) cad.print(`Bề rộng hiện tại = ${G.fmt(w0)}`); // bề rộng đầu / cuối của cạnh sắp vẽ; cạnh sau dùng tiếp bề rộng cuối (PLINEWID)
    const seg = (p, b) => { p.b = b; E.PW.set(p, w0, w1); };
    const tangent = () => {
      if (pts.length < 2) return null;
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      if (!a.b) return G.norm(G.sub(b, a));
      const ar = G.bulgeArc(a, b, a.b); const r = G.norm(G.sub(b, ar.c));
      return a.b > 0 ? G.perp(r) : G.mul(G.perp(r), -1);
    };
    const bulgeTo = (q) => { const t = tangent() || { x: 1, y: 0 }; return G.tangentBulge(pts[pts.length - 1], t, q); };
    const prev = (c) => {
      const tmp = pts.map((p) => ({ ...p })); seg(tmp[tmp.length - 1], arc ? bulgeTo(c) : 0); tmp.push({ x: c.x, y: c.y, b: 0 });
      return [ghost(mk.pline(tmp, false))];
    };
    for (;;) {
      const last = pts[pts.length - 1];
      const kw = [arc ? 'Line' : 'Arc', 'Close', 'Halfwidth', 'Undo', 'Width'];
      const p = yield P(arc ? 'Điểm cuối cung' : 'Chỉ định điểm tiếp theo', { base: last, keywords: kw, preview: prev });
      if (p == null) break;
      if (p === 'Arc') { arc = true; continue; }
      if (p === 'Line') { arc = false; continue; }
      if (p === 'Width' || p === 'Halfwidth') {
        const k = p === 'Width' ? 1 : 2, nm = k === 1 ? 'Bề rộng' : 'Nửa bề rộng';
        const a = yield D(nm + ' đầu cạnh:', { base: last, def: w0 / k }); if (a == null) return; if (typeof a !== 'number' || a < 0) continue;
        const b = yield D(nm + ' cuối cạnh:', { base: last, def: a }); if (b == null) return; if (typeof b !== 'number' || b < 0) continue;
        w0 = a * k; w1 = b * k; vars.plineW = w1; continue;
      }
      if (p === 'Undo') { if (pts.length > 1) { pts.pop(); const q = pts[pts.length - 1]; if (q.sw > 0 || q.ew > 0) { w0 = q.sw || 0; w1 = q.ew || 0; vars.plineW = w1; } E.PW.set(q, 0, 0); q.b = 0; } continue; }
      if (p === 'Close') {
        if (pts.length >= 2) { seg(last, arc ? bulgeTo(pts[0]) : 0); closed = true; }
        break;
      }
      if (G.eq(p, last)) continue;
      seg(last, arc ? bulgeTo(p) : 0); w0 = w1; pts.push({ x: p.x, y: p.y, b: 0 });
    }
    if (pts.length >= 2) cad.commit('PLINE', () => cad.doc.add(mk.pline(pts, closed)));
  });

  def('CIRCLE', ['C'], 'Vẽ đường tròn', function* (cad) {
    let c = yield P('Chỉ định tâm', { keywords: ['3P', '2P'] }); if (c == null) return;
    if (c === '3P') {
      const a = yield P('Điểm thứ nhất:'); if (!isPt(a)) return;
      const b = yield P('Điểm thứ hai:', { base: a }); if (!isPt(b)) return;
      const d = yield P('Điểm thứ ba:', { preview: (q) => { const r = G.arc3P(a, b, q); return r ? [ghost(mk.circle(r.c, r.r))] : []; } }); if (!isPt(d)) return;
      const r = G.arc3P(a, b, d); if (r) cad.commit('CIRCLE', () => cad.doc.add(mk.circle(r.c, r.r))); return;
    }
    if (c === '2P') {
      const a = yield P('Điểm đầu đường kính:'); if (!isPt(a)) return;
      const b = yield P('Điểm cuối đường kính:', { base: a, preview: (q) => [ghost(mk.circle(G.mid(a, q), G.dist(a, q) / 2))] }); if (!isPt(b)) return;
      cad.commit('CIRCLE', () => cad.doc.add(mk.circle(G.mid(a, b), G.dist(a, b) / 2))); return;
    }
    let dia = false;
    let r = yield D('Chỉ định bán kính', { base: c, keywords: ['Diameter'], def: vars.lastR, preview: (q) => [ghost(mk.circle(c, G.dist(c, q))), ghost(mk.line(c, q), true)] });
    if (r === 'Diameter') { dia = true; r = yield D('Chỉ định đường kính', { base: c, def: vars.lastR ? vars.lastR * 2 : undefined, preview: (q) => [ghost(mk.circle(c, G.dist(c, q) / 2))] }); }
    if (typeof r !== 'number' || r <= 0) return;
    if (dia) r /= 2; vars.lastR = r;
    cad.commit('CIRCLE', () => cad.doc.add(mk.circle(c, r)));
  });

  /* ---------- ARC: các cách dựng cung (mọi cung lưu ngược chiều kim đồng hồ a1 → a2) ---------- */
  const TAU = Math.PI * 2;
  const ArcB = {
    // điểm đầu, tâm, điểm cuối (đi ngược chiều kim đồng hồ từ điểm đầu)
    sce: (s, c, e) => ({ c, r: G.dist(c, s), a1: G.ang(c, s), a2: G.ang(c, e) }),
    // điểm đầu, tâm, góc ở tâm (độ; âm = cùng chiều kim đồng hồ)
    sca: (s, c, A) => {
      const t = G.rad(A); if (Math.abs(t) < 1e-9 || Math.abs(t) >= TAU - 1e-9) return null;
      const a0 = G.ang(c, s); return t > 0 ? { c, r: G.dist(c, s), a1: a0, a2: a0 + t } : { c, r: G.dist(c, s), a1: a0 + t, a2: a0 };
    },
    // điểm đầu, tâm, chiều dài dây cung (âm = cung lớn)
    scl: (s, c, L) => {
      const r = G.dist(c, s); if (!(r > 0) || Math.abs(L) < 1e-12 || Math.abs(L) > 2 * r + 1e-9) return null;
      let t = 2 * Math.asin(Math.min(1, Math.abs(L) / (2 * r))); if (L < 0) t = TAU - t;
      const a0 = G.ang(c, s); return { c, r, a1: a0, a2: a0 + t };
    },
    // điểm đầu, điểm cuối, góc ở tâm (độ; dương = ngược chiều kim đồng hồ từ đầu đến cuối)
    sea: (s, e, A) => {
      const t = G.rad(A); if (Math.abs(t) < 1e-9 || Math.abs(t) >= TAU - 1e-9) return null;
      if (t < 0) { const x = s; s = e; e = x; }
      const th = Math.abs(t), d = G.dist(s, e); if (d < 1e-12) return null;
      const n = G.norm(G.perp(G.sub(e, s))); // pháp tuyến trái của s→e
      const c = G.add(G.mid(s, e), G.mul(n, (d / 2) / Math.tan(th / 2)));
      return { c, r: d / 2 / Math.sin(th / 2), a1: G.ang(c, s), a2: G.ang(c, e) };
    },
    // điểm đầu, điểm cuối, bán kính (dương = cung nhỏ, âm = cung lớn; ngược chiều kim đồng hồ từ đầu đến cuối)
    ser: (s, e, R) => {
      const d = G.dist(s, e), r = Math.abs(R); if (d < 1e-12 || r < d / 2 - 1e-9) return null;
      const h = Math.sqrt(Math.max(0, r * r - d * d / 4)) * (R > 0 ? 1 : -1);
      const c = G.add(G.mid(s, e), G.mul(G.norm(G.perp(G.sub(e, s))), h));
      return { c, r, a1: G.ang(c, s), a2: G.ang(c, e) };
    },
    // điểm đầu, điểm cuối, hướng tiếp tuyến tại điểm đầu (radian)
    sed: (s, e, dir) => {
      const t = { x: Math.cos(dir), y: Math.sin(dir) }, n = G.perp(t), v = G.sub(e, s); const k = G.dot(v, n);
      if (Math.abs(k) < 1e-12 * Math.max(1, G.len(v)) || G.len(v) < 1e-12) return null; // thẳng hàng với hướng
      const c = G.add(s, G.mul(n, G.dot(v, v) / (2 * k))); const r = G.dist(c, s);
      return k > 0 ? { c, r, a1: G.ang(c, s), a2: G.ang(c, e) } : { c, r, a1: G.ang(c, e), a2: G.ang(c, s) };
    },
  };
  const arcOf = (g) => (g && g.r > 1e-12 ? mk.arc(g.c, g.r, g.a1, g.a2) : null);
  const arcGhost = (g) => { const a = arcOf(g); return a ? [ghost(a)] : []; };

  def('ARC', ['A'], 'Vẽ cung tròn', function* (cad) {
    const add = (g, why) => {
      const a = arcOf(g); if (!a) { cad.print(why || 'Không dựng được cung với các giá trị này.', 'err'); return false; }
      cad.commit('ARC', () => cad.doc.add(a)); return true;
    };
    // bước cuối khi đã có điểm đầu + tâm
    function* fromSC(s, c) {
      const q = yield P('Chỉ định điểm cuối cung (ngược chiều kim đồng hồ)', { base: c, keywords: ['Angle', 'chord Length'], preview: (p) => arcGhost(ArcB.sce(s, c, p)) });
      if (q === 'Angle') { const A = yield A_('Góc ở tâm (độ, âm = cùng chiều kim đồng hồ):', { base: c, preview: (p) => arcGhost(ArcB.sca(s, c, G.deg(G.normAng(G.ang(c, p) - G.ang(c, s))))) }); if (typeof A === 'number') add(ArcB.sca(s, c, A), 'Góc ở tâm phải khác 0 và nhỏ hơn 360°.'); return; }
      if (q === 'chord Length') { const L = yield D('Chiều dài dây cung (âm = cung lớn):', { base: s, preview: (p) => arcGhost(ArcB.scl(s, c, G.dist(s, p))) }); if (typeof L === 'number') add(ArcB.scl(s, c, L), 'Dây cung phải khác 0 và không dài hơn đường kính.'); return; }
      if (isPt(q)) add(ArcB.sce(s, c, q));
    }
    const A_ = A;
    let s = yield P('Chỉ định điểm đầu cung (Enter = tiếp nối đường vừa vẽ)', { keywords: ['Center', 'Continue'], def: 'Continue' }); if (s == null) return;
    if (s === 'Continue') { // cung tiếp tuyến với đoạn thẳng/cung vẽ sau cùng
      const last = [...cad.doc.entities].reverse().find((x) => x.type === 'line' || x.type === 'arc');
      if (!last) { cad.print('Chưa có đoạn thẳng hay cung nào để tiếp nối.', 'err'); return; }
      let p0, dir;
      if (last.type === 'line') { p0 = G.copy(last.p2); dir = G.ang(last.p1, last.p2); } else { p0 = G.polar(last.c, last.a2, last.r); dir = last.a2 + Math.PI / 2; }
      const e = yield P('Chỉ định điểm cuối cung (tiếp tuyến):', { base: p0, preview: (p) => arcGhost(ArcB.sed(p0, p, dir)) }); if (!isPt(e)) return;
      add(ArcB.sed(p0, e, dir), 'Điểm cuối thẳng hàng với hướng tiếp tuyến, không có cung.'); return;
    }
    if (s === 'Center') {
      const c = yield P('Chỉ định tâm cung:'); if (!isPt(c)) return;
      s = yield P('Chỉ định điểm đầu cung:', { base: c }); if (!isPt(s)) return;
      yield* fromSC(s, c); return;
    }
    if (!isPt(s)) return;
    const b = yield P('Chỉ định điểm thứ hai của cung', { base: s, keywords: ['Center', 'End'] }); if (b == null) return;
    if (b === 'Center') { const c = yield P('Chỉ định tâm cung:', { base: s }); if (!isPt(c)) return; yield* fromSC(s, c); return; }
    if (b === 'End') {
      const e = yield P('Chỉ định điểm cuối cung:', { base: s }); if (!isPt(e)) return;
      const q = yield P('Chỉ định tâm cung', { base: s, keywords: ['Angle', 'Direction', 'Radius'], preview: (p) => arcGhost(ArcB.sce(s, p, e)) });
      if (q === 'Angle') { const A = yield A_('Góc ở tâm (độ, âm = cùng chiều kim đồng hồ):', { base: s }); if (typeof A === 'number') add(ArcB.sea(s, e, A), 'Góc ở tâm phải khác 0 và nhỏ hơn 360°.'); return; }
      if (q === 'Direction') { const A = yield A_('Hướng tiếp tuyến tại điểm đầu (độ):', { base: s, preview: (p) => arcGhost(ArcB.sed(s, e, G.ang(s, p))) }); if (typeof A === 'number') add(ArcB.sed(s, e, G.rad(A)), 'Hướng tiếp tuyến trùng với dây cung, không có cung.'); return; }
      if (q === 'Radius') { const R = yield D('Bán kính (âm = cung lớn):', { base: e, preview: (p) => arcGhost(ArcB.ser(s, e, G.dist(e, p))) }); if (typeof R === 'number') add(ArcB.ser(s, e, R), 'Bán kính phải lớn hơn hoặc bằng nửa khoảng cách hai điểm.'); return; }
      if (isPt(q)) add(ArcB.sce(s, q, e));
      return;
    }
    if (!isPt(b)) return;
    const c = yield P('Chỉ định điểm cuối cung:', { preview: (q) => arcGhost(G.arc3P(s, b, q)) }); if (!isPt(c)) return;
    add(G.arc3P(s, b, c), 'Ba điểm thẳng hàng, không có cung.');
  });
  CAD.ArcBuild = ArcB;

  const UC = CAD.UCS, ua = (cad) => G.deg(UC.cur(cad.doc).a), uOrg = (cad) => G.copy(UC.toW(UC.cur(cad.doc), { x: 0, y: 0 })); // góc trục X, gốc của UCS đang dùng
  const rectPts = (a, b) => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  def('RECTANG', ['REC', 'RECTANGLE'], 'Vẽ hình chữ nhật', function* (cad) {
    let a, fr = vars.rectFillet || 0, rw = vars.rectW || 0;
    for (;;) {
      a = yield P('Chỉ định góc thứ nhất', { keywords: ['Fillet', 'Width'] }); if (a == null) return;
      if (a === 'Fillet') { const r = yield D('Bán kính bo góc:', { def: fr }); if (typeof r === 'number') fr = vars.rectFillet = r; continue; }
      if (a === 'Width') { const r = yield D('Bề rộng nét:', { def: rw }); if (typeof r === 'number' && r >= 0) rw = vars.rectW = r; continue; }
      if (isPt(a)) break; return;
    }
    const uc = UC.cur(cad.doc), A0 = a, L = (p) => UC.toL(uc, p), quad = (c, w, h) => { const q = L(c), o = L(A0); return UC.toW(uc, { x: o.x + (q.x >= o.x ? w : -w), y: o.y + (q.y >= o.y ? h : -h) }); };
    const build = (b) => { const e = build0(L(b)); if (!uc.w) e.pts = e.pts.map((p) => UC.toW(uc, p)); if (rw) e.pts.forEach((p) => E.PW.set(p, rw, rw)); return e; };
    const build0 = (b) => { const a = L(A0);
      if (!fr) return mk.pline(rectPts(a, b), true);
      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
      const r = Math.min(fr, (x2 - x1) / 2, (y2 - y1) / 2); const bb = Math.tan(Math.PI / 8);
      return mk.pline([{ x: x1 + r, y: y1 }, { x: x2 - r, y: y1, b: bb }, { x: x2, y: y1 + r }, { x: x2, y: y2 - r, b: bb }, { x: x2 - r, y: y2 }, { x: x1 + r, y: y2, b: bb }, { x: x1, y: y2 - r }, { x: x1, y: y1 + r, b: bb }], true);
    };
    let b = yield P('Chỉ định góc đối diện (hoặc @rộng,cao)', { base: a, keywords: ['Dimensions'], rubber: false, preview: (q) => [ghost(build(q))] });
    if (b === 'Dimensions') {
      const w = yield D('Chiều rộng:', { def: vars.recW }); if (typeof w !== 'number') return;
      const h = yield D('Chiều cao:', { def: vars.recH }); if (typeof h !== 'number') return;
      vars.recW = w; vars.recH = h;
      const q = yield P('Chọn hướng đặt (góc phần tư):', { base: a, preview: (c) => [ghost(build(quad(c, w, h)))] }); if (!isPt(q)) return;
      b = quad(q, w, h);
    }
    if (!isPt(b)) return;
    cad.commit('RECTANG', () => cad.doc.add(build(b)));
  });

  def('POLYGON', ['POL'], 'Vẽ đa giác đều', function* (cad) {
    const n = yield N('Số cạnh', { def: vars.polySides }); if (typeof n !== 'number' || n < 3 || n > 1024) return; vars.polySides = Math.round(n);
    const c = yield P('Chỉ định tâm đa giác:'); if (!isPt(c)) return;
    const mode = yield K('Nhập tùy chọn', ['Inscribed', 'Circumscribed'], { def: vars.polyMode || 'Inscribed' }); if (!mode) return; vars.polyMode = mode;
    const build = (q) => {
      const k = vars.polySides; let r = G.dist(c, q), a0 = G.ang(c, q);
      if (mode === 'Circumscribed') { r = r / Math.cos(Math.PI / k); a0 += Math.PI / k; }
      const pts = []; for (let i = 0; i < k; i++) pts.push(G.polar(c, a0 + i * G.TAU / k, r)); return mk.pline(pts, true);
    };
    const q = yield P('Chỉ định bán kính (điểm hoặc số)', { base: c, preview: (p) => [ghost(build(p))] }); if (!isPt(q)) return;
    cad.commit('POLYGON', () => cad.doc.add(build(q)));
  });

  def('ELLIPSE', ['EL'], 'Vẽ elip / cung elip', function* (cad) {
    const CV = CAD.Curves;
    const mkE = (c, a, rb) => { const mj = G.sub(a, c); const ra = G.len(mj); if (ra < 1e-12 || !(rb > 0)) return null; return rb <= ra ? { type: 'ellipse', c: G.copy(c), maj: mj, ratio: rb / ra, t1: 0, t2: G.TAU } : { type: 'ellipse', c: G.copy(c), maj: G.mul(G.norm(G.perp(mj)), rb), ratio: ra / rb, t1: 0, t2: G.TAU }; };
    let arc = false, c, a;
    let r = yield P('Điểm cuối trục thứ nhất', { keywords: ['Arc', 'Center'] }); if (r == null) return;
    if (r === 'Arc') { arc = true; r = yield P('Điểm cuối trục thứ nhất', { keywords: ['Center'] }); if (r == null) return; }
    if (r === 'Center') {
      c = yield P('Chỉ định tâm elip:'); if (!isPt(c)) return;
      a = yield P('Điểm cuối trục thứ nhất:', { base: c }); if (!isPt(a)) return;
    } else {
      if (!isPt(r)) return;
      const a2 = yield P('Điểm cuối kia của trục:', { base: r }); if (!isPt(a2)) return;
      c = G.mid(r, a2); a = r;
    }
    const perpD = (q) => Math.abs(G.cross(G.norm(G.sub(a, c)), G.sub(q, c)));
    const rb = yield D('Bán trục thứ hai', { base: c, toDist: perpD, preview: (q) => { const e = mkE(c, a, perpD(q)); return e ? [ghost(e)] : []; } });
    if (typeof rb !== 'number' || rb <= 0) return;
    const e = mkE(c, a, rb); if (!e) return;
    if (arc) {
      const tOf = (q) => CV.eParam(e, q);
      const q1 = yield P('Điểm/góc bắt đầu của cung', { base: c, preview: (q) => [ghost(Object.assign(E.clone(e), {}), true), ghost({ type: 'line', p1: G.copy(c), p2: CV.ePt(e, tOf(q)) })] }); if (!isPt(q1)) return;
      const t1 = tOf(q1);
      const mkA = (q) => Object.assign(E.clone(e), { t1, t2: tOf(q) });
      const q2 = yield P('Điểm/góc kết thúc của cung', { base: c, preview: (q) => [ghost(mkA(q))] }); if (!isPt(q2)) return;
      const ea = mkA(q2); if (Math.abs(ea.t2 - ea.t1) < 1e-12) return;
      cad.commit('ELLIPSE', () => cad.doc.add(ea));
    } else cad.commit('ELLIPSE', () => cad.doc.add(e));
  });

  vars.splMethod = 'Fit'; vars.splKnots = 0; vars.splType = 6; vars.splSegs = 8;
  const KNOTS = ['Chord', 'Square', 'Uniform']; // cách chia tham số: dây cung, căn dây cung, đều
  /** Dấu X chỉ đỉnh đang xét, cỡ cố định trên màn hình */
  const xMark = (...ps) => (sc) => ps.filter(Boolean).flatMap((p) => { const s = 7 / (sc || 1); return [[-s, -s, s, s], [-s, s, s, -s]].map(([a, b, c, d]) => Object.assign(ghost({ type: 'line', p1: { x: p.x + a, y: p.y + b }, p2: { x: p.x + c, y: p.y + d } }), { _c: '#ff9f43' })); });
  def('SPLINE', ['SPL'], 'Vẽ đường cong trơn (spline) qua điểm hoặc theo đỉnh điều khiển', function* (cad) {
    const CV = CAD.Curves; const pts = []; let t0 = null;
    const build = function (list, closed) {
      const r = vars.splMethod === 'CV' ? CV.cvSpline(list, 3, closed) : CV.fitAcad(list, { closed, kp: vars.splKnots, t0, t1: arguments[2] || null });
      return r ? Object.assign({ type: 'spline' }, r) : null;
    };
    cad.print(`Cách dựng: ${vars.splMethod === 'CV' ? 'đỉnh điều khiển (CV)' : 'đi qua điểm (Fit)'}.`);
    for (;;) {
      const first = !pts.length;
      const fit = vars.splMethod === 'Fit';
      const kws = first ? (fit ? ['Method', 'Knots', 'Object'] : ['Method', 'Object']) : [...(fit ? ['Tangency'] : []), ...(pts.length >= 3 ? ['Close'] : []), 'Undo'];
      const r = yield P(first ? 'Chỉ định điểm đầu' : 'Điểm tiếp theo (Enter để kết thúc)', {
        keywords: kws, base: pts[pts.length - 1],
        preview: (q) => { const out = []; const sp = pts.length ? build([...pts, q], false) : null; if (sp) out.push(ghost(sp)); if (vars.splMethod === 'CV' && pts.length) out.push(ghost(mk.pline([...pts, q], false), true)); return out; },
      });
      if (r === 'Method') { const k = yield K('Cách dựng spline', ['Fit', 'CV'], { def: vars.splMethod }); if (k) vars.splMethod = k; cad.print(`Cách dựng: ${vars.splMethod === 'CV' ? 'đỉnh điều khiển (CV)' : 'đi qua điểm (Fit)'}.`); continue; }
      if (r === 'Knots') { const k = yield K('Chia tham số giữa các điểm: Chord dây cung, Square căn dây cung, Uniform đều', KNOTS, { def: KNOTS[vars.splKnots] }); if (k) vars.splKnots = KNOTS.indexOf(k); continue; }
      if (r === 'Object') { // đa tuyến đã làm cong bằng PEDIT Spline → spline thật
        const q = yield ENT('Chọn đa tuyến đã làm cong bằng PEDIT Spline', { filter: (e) => e.type === 'pline' && !!e.crv }); if (!q || !q.e) return; const c = CV.frameOf(q.e); if (!c || c.k !== 'spl') { cad.print('Đa tuyến này không phải đường làm cong bằng PEDIT Spline.', 'err'); return; }
        const F = c.pts, s = CV.cvSpline(F.length === 3 && c.t === 6 && !q.e.closed ? [F[0], F[1], F[1], F[2]] : F, c.t === 5 ? 2 : 3, !!q.e.closed); const o = { layer: q.e.layer, color: q.e.color, lt: q.e.lt, lw: q.e.lw, ...(q.e.lts ? { lts: q.e.lts } : {}), ...E.trp(q.e) };
        cad.commit('SPLINE', () => { cad.doc.remove([q.e.id]); cad.doc.add(Object.assign({ type: 'spline' }, s, o), true); cad.doc.emit('change'); }); return;
      }
      if (r === 'Tangency') { // như AutoCAD: con trỏ nằm phía ngoài đầu mút, đường cong đi tiếp từ hướng đó
        const st = pts.length === 1, b = pts[pts.length - 1], dir = (q) => (G.eq(q, b, 1e-12) ? null : st ? G.sub(b, q) : G.sub(q, b));
        const q = yield P(st ? 'Hướng tiếp tuyến đầu (Enter: tự nhiên)' : 'Hướng tiếp tuyến cuối (Enter: tự nhiên)', { base: b, preview: (c) => { if (st) return []; const s = build(pts, false, dir(c)); return s ? [ghost(s)] : []; } });
        if (st) { t0 = isPt(q) ? dir(q) : null; continue; }
        const e = build(pts, false, isPt(q) ? dir(q) : null); if (e) cad.commit('SPLINE', () => cad.doc.add(e)); return;
      }
      if (r === 'Undo') { pts.pop(); if (!pts.length) t0 = null; continue; }
      if (r === 'Close') { const e = build(pts, true); if (e) cad.commit('SPLINE', () => cad.doc.add(e)); return; }
      if (r == null) break;
      if (!isPt(r)) continue;
      if (pts.length && G.eq(pts[pts.length - 1], r, 1e-12)) continue;
      pts.push(G.copy(r));
    }
    if (pts.length < 2) return;
    const e = build(pts, false); if (e) cad.commit('SPLINE', () => cad.doc.add(e));
  });

  /** SPLINEDIT: sửa điểm đi qua, tiếp tuyến hai đầu, đỉnh điều khiển */
  def('SPLINEDIT', ['SPE'], 'Sửa spline: kín/hở, điểm đi qua, tiếp tuyến đầu/cuối, đỉnh điều khiển, đổi thành đa tuyến', function* (cad) {
    const CV = CAD.Curves, d = cad.doc; const r0 = yield ENT('Chọn spline:', { filter: (e) => e.type === 'spline' }); if (!r0 || !r0.e || r0.e.type !== 'spline') return; const id = r0.e.id; if (!editableIds(cad, [id]).length) return;
    const cur = () => d.get(id), edit = (f) => cad.commit('SPLINEDIT', () => { const e = cur(); d.touch(e); f(e); d.emit('change'); });
    const set = (e, r) => { for (const k of ['deg', 'knots', 'ctrl', 'w', 'closed', 'periodic', 'fit', 'kp', 't0', 't1']) { if (r[k] === undefined || r[k] === null) delete e[k]; else e[k] = r[k]; } };
    const nearest = (L, p) => { let b = 0; L.forEach((q, i) => { if (G.dist(q, p) < G.dist(L[b], p)) b = i; }); return b; };
    /** Dựng lại qua các điểm F (kp cũ, hoặc theo dây cung) */
    const refit = (e, F, o) => { const r = CV.fitAcad(F, Object.assign({ kp: e.kp || 0, closed: !!e.closed, t0: e.t0, t1: e.t1 }, o)); if (!r) return false; set(e, r); return true; };
    const canClose = (e) => (e.fit ? e.fit.length : e.ctrl.length) >= 3;
    function* fitData() {
      for (;;) {
        const e = cur(); if (!e || !e.fit) return; const F = e.fit;
        const k = yield K('Điểm đi qua', ['Add', ...(canClose(e) ? [e.closed ? 'Open' : 'Close'] : []), 'Delete', 'Move', 'Purge', 'Tangents', 'eXit'], { def: 'eXit', mark: xMark(...F) }); if (!k || k === 'eXit') return;
        if (k === 'Open' || k === 'Close') { edit((s) => refit(s, F, { closed: k === 'Close' })); continue; }
        if (k === 'Purge') { edit(CV.dropFit); cad.print('Đã bỏ điểm đi qua, còn đỉnh điều khiển.'); return; }
        if (k === 'Tangents') {
          if (e.closed) { const t = yield P('Hướng tiếp tuyến tại điểm khép (Enter: tự nhiên)', { base: F[0], preview: (c) => { const s = E.clone(e); return refit(s, F, { t0: G.sub(F[0], c), t1: null }) ? [ghost(s)] : []; } }); edit((s) => refit(s, F, { t0: isPt(t) && !G.eq(t, F[0], 1e-12) ? G.sub(F[0], t) : null, t1: null })); continue; }
          const A = F[0], B = F[F.length - 1]; const pv = (o) => { const s = E.clone(e); return refit(s, F, o) ? [ghost(s)] : []; };
          const a = yield P('Hướng tiếp tuyến đầu (Enter: tự nhiên)', { base: A, keywords: ['Keep'], preview: (c) => pv({ t0: G.sub(A, c) }) }); const T0 = a === 'Keep' ? e.t0 : isPt(a) && !G.eq(a, A, 1e-12) ? G.sub(A, a) : null;
          const b = yield P('Hướng tiếp tuyến cuối (Enter: tự nhiên)', { base: B, keywords: ['Keep'], preview: (c) => pv({ t0: T0, t1: G.sub(c, B) }) }); const T1 = b === 'Keep' ? e.t1 : isPt(b) && !G.eq(b, B, 1e-12) ? G.sub(b, B) : null;
          edit((s) => refit(s, F, { t0: T0, t1: T1 })); continue;
        }
        const q = yield P(k === 'Add' ? 'Chọn điểm đi qua: điểm mới thêm vào ngay sau điểm này' : k === 'Move' ? 'Chọn điểm đi qua cần dời' : 'Chọn điểm đi qua cần bỏ', { mark: xMark(...F) }); if (!isPt(q)) continue; let i = nearest(F, q);
        if (k === 'Delete') { if (F.length <= (e.closed ? 3 : 2)) { cad.print('Không bỏ thêm được: spline cần đủ điểm.', 'err'); continue; } edit((s) => refit(s, F.filter((_, j) => j !== i))); continue; }
        if (k === 'Move') { const t = yield P('Vị trí mới', { base: F[i], preview: (c) => { const s = E.clone(e); return refit(s, F.map((p, j) => (j === i ? c : p))) ? [ghost(s)] : []; } }); if (isPt(t)) edit((s) => refit(s, F.map((p, j) => (j === i ? G.copy(t) : p)))); continue; }
        let before = false; if (i === 0 && !e.closed) { const w = yield K('Thêm trước hay sau điểm đầu', ['After', 'Before'], { def: 'After', mark: xMark(F[0]) }); before = w === 'Before'; }
        for (;;) {
          const L = cur().fit, ins = (p) => { const a = L.slice(); a.splice(before ? 0 : i + 1, 0, G.copy(p)); return a; }; const t = yield P('Điểm mới (Enter để kết thúc)', { base: L[i], preview: (c) => { const s = E.clone(cur()); return refit(s, ins(c)) ? [ghost(s)] : []; } });
          if (!isPt(t)) break; edit((s) => refit(s, ins(t))); if (!before) i++;
        }
      }
    }
    function* vertices() {
      for (;;) {
        const e = cur(); if (!e) return; const n = e.periodic ? e.ctrl.length - e.deg : e.ctrl.length, V = e.ctrl.slice(0, n);
        const k = yield K('Đỉnh điều khiển', ['Add', 'Delete', 'Move', 'Weight', 'eXit'], { def: 'eXit', mark: xMark(...V) }); if (!k || k === 'eXit') return;
        if (k === 'Add') { const p = yield P('Chỉ định điểm trên spline', { mark: xMark(...V) }); if (!isPt(p)) continue; const [a, b] = CV.sDom(e), u = CV.sParam(e, p); if (u <= a + 1e-9 * (b - a) || u >= b - 1e-9 * (b - a)) continue; edit((s) => { const [x, y] = CV.sDom(s), t = CV.insertKnot(s.periodic ? CV.subSpline(s, x, y) : s, u); if (s.periodic) { delete s.periodic; } CV.dropFit(s); s.knots = t.knots; s.ctrl = t.ctrl; if (t.w) s.w = t.w; }); continue; }
        const p = yield P('Chọn đỉnh điều khiển', { mark: xMark(...V) }); if (!isPt(p)) continue; const i = nearest(V, p);
        if (k === 'Move') { const t = yield P('Vị trí mới', { base: V[i], preview: (c) => { const s = CV.dropFit(E.clone(e)); return [ghost(E.moveGrip(s, i, c, d))]; } }); if (isPt(t)) edit((s) => { CV.dropFit(s); E.moveGrip(s, i, t, d); }); continue; }
        if (k === 'Weight') { const w = yield N('Trọng số của đỉnh (lớn hơn 0)', { def: e.w ? e.w[i] : 1 }); if (typeof w === 'number' && w > 0) edit((s) => { CV.dropFit(s); s.w = s.w || s.ctrl.map(() => 1); s.w[i] = w; if (s.periodic && i < s.deg) s.w[n + i] = w; if (s.w.every((x) => Math.abs(x - 1) < 1e-12)) delete s.w; }); continue; }
        if (n <= e.deg + 1 || (!e.periodic && (i === 0 || i === n - 1))) { cad.print('Không bỏ được đỉnh này: đỉnh đầu, đỉnh cuối hoặc spline chỉ còn đủ đỉnh.', 'err'); continue; }
        edit((s) => { CV.dropFit(s); if (s.periodic) { const r = CV.cvSpline(s.ctrl.slice(0, n).filter((_, j) => j !== i), s.deg, true); s.knots = r.knots; s.ctrl = r.ctrl; delete s.w; return; } s.ctrl.splice(i, 1); if (s.w) s.w.splice(i, 1); s.knots.splice(Math.min(s.knots.length - s.deg - 2, Math.max(s.deg + 1, i + Math.ceil((s.deg + 1) / 2))), 1); });
      }
    }
    for (;;) {
      const e = cur(); if (!e) return; const k = yield K('Nhập tùy chọn', [...(canClose(e) ? [e.closed ? 'Open' : 'Close'] : []), ...(e.fit ? ['Fit'] : []), 'Edit', 'Polyline', 'Reverse', 'Undo', 'eXit'], { def: 'eXit' });
      if (!k || k === 'eXit') return;
      if (k === 'Undo') cad.undo();
      else if (k === 'Fit') yield* fitData();
      else if (k === 'Edit') yield* vertices();
      else if (k === 'Reverse') edit(CV.reverseSpline);
      else if (k === 'Open' || k === 'Close') edit((s) => {
        if (s.fit) { refit(s, s.fit, { closed: k === 'Close' }); return; }
        const n = s.periodic ? s.ctrl.length - s.deg : s.ctrl.length, V = s.ctrl.slice(0, n), r = CV.cvSpline(k === 'Close' && G.eq(V[0], V[n - 1], 1e-9) ? V.slice(0, -1) : V, s.deg, k === 'Close'); if (r) set(s, r);
      });
      else if (k === 'Polyline') {
        const n = yield N('Độ chính xác (0–99, số lớn thì nhiều đỉnh hơn)', { def: 10 }); if (typeof n !== 'number' || n < 0 || n > 99) continue;
        const { pts, closed: cl } = splinePts(e, n);
        cad.commit('SPLINEDIT', () => { d.remove([id]); d.add({ type: 'pline', pts, closed: cl, layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...(e.lts ? { lts: e.lts } : {}), ...E.trp(e) }, true); d.emit('change'); }); cad.print(CAD.t('Đã đổi spline thành đa tuyến, số đỉnh: ') + pts.length); return;
      }
    }
  });

  def('POINT', ['PO'], 'Đặt điểm', function* (cad) {
    for (;;) { const p = yield P('Chỉ định điểm:'); if (!isPt(p)) return; cad.commit('POINT', () => cad.doc.add({ type: 'point', p: G.copy(p) })); }
  });

  def('TEXT', ['DT', 'DTEXT'], 'Viết chữ', function* (cad) {
    let p = yield P(`Kiểu chữ hiện hành: "${CAD.Syms.curText(cad.doc).n}". Chỉ định điểm bắt đầu chữ`, { keywords: ['Justify', 'Style'] }); if (p == null) return;
    if (p === 'Style') {
      const names = CAD.Syms.textList(cad.doc).map((t) => t.n); cad.print(CAD.t('Kiểu chữ') + ': ' + names.join(', '));
      const s = yield T('Tên kiểu chữ:', { def: CAD.Syms.curText(cad.doc).n }); if (s == null) return;
      const t = names.find((n) => n.toUpperCase() === String(s).trim().toUpperCase()); if (!t) { cad.print(CAD.t('Không có kiểu chữ') + ' "' + s + '".'); return; }
      if (t.toUpperCase() !== CAD.Syms.curText(cad.doc).n.toUpperCase()) cad.commit('STYLE', () => CAD.Syms.setTexts(cad.doc, CAD.Syms.textList(cad.doc), t));
      p = yield P('Chỉ định điểm bắt đầu chữ', { keywords: ['Justify'] }); if (p == null) return;
    }
    let ha = 0, va = 0, ip = p;
    if (p === 'Justify') {
      const j = yield K('Căn lề', ['Left', 'Center', 'Right', 'Middle', 'TL', 'TC', 'TR', 'ML', 'MC', 'MR', 'BL', 'BC', 'BR'], { def: 'Left' }); if (!j) return;
      const map = { Left: [0, 0], Center: [1, 0], Right: [2, 0], Middle: [1, 2], TL: [0, 3], TC: [1, 3], TR: [2, 3], ML: [0, 2], MC: [1, 2], MR: [2, 2], BL: [0, 1], BC: [1, 1], BR: [2, 1] };
      [ha, va] = map[j]; ip = yield P('Chỉ định điểm căn lề:'); if (!isPt(ip)) return;
    }
    const fixH = +CAD.Syms.curText(cad.doc).h || 0; // kiểu chữ có chiều cao cố định: không hỏi
    const h = fixH > 0 ? fixH : yield D('Chiều cao chữ', { base: ip, def: cad.doc.textH }); if (typeof h !== 'number' || h <= 0) return; if (!fixH) cad.doc.textH = h;
    const rot = yield A('Góc xoay chữ', { base: ip, abs: true, def: ua(cad) }); if (typeof rot !== 'number') return;
    let pos = G.copy(ip);
    for (;;) {
      const s = yield T('Nhập nội dung (Enter trống để kết thúc):', { preview: () => [] }); if (!s) return;
      cad.commit('TEXT', () => cad.doc.add(CAD.Syms.applyText(cad.doc, { type: 'text', p: pos, h, rot: G.rad(rot), text: s, ha, va }, true)));
      pos = G.polar(pos, G.rad(rot) - Math.PI / 2, h * E.TEXT_LS);
    }
  });

  /** Nhập chữ nhiều dòng ở dòng lệnh (không có hộp thoại) */
  function* askLines(first) { const L = []; for (;;) { const s = yield T(L.length ? 'Dòng tiếp theo (Enter trống để kết thúc):' : first || 'Nhập nội dung (Enter trống để kết thúc):', { preview: () => [] }); if (!s) return L; L.push(s); } }
  const canEdit = (cad) => !!(cad.ui && cad.ui.mtextDialog && CAD.MEdit && !cad.noDialog);
  def('MTEXT', ['T', 'MT'], 'Viết chữ nhiều dòng, định dạng từng đoạn', function* (cad) {
    const d = cad.doc, cu = CAD.Syms.curText(d), JM = { TL: [0, 3], TC: [1, 3], TR: [2, 3], ML: [0, 2], MC: [1, 2], MR: [2, 2], BL: [0, 1], BC: [1, 1], BR: [2, 1] };
    let hh = +cu.h > 0 ? +cu.h : d.textH, j = 'TL', rot = G.rad(ua(cad)), w = null; const uc = UC.cur(d), lc = (p) => UC.toL(uc, p), box = (a, b) => rectPts(lc(a), lc(b)).map((p) => G.copy(UC.toW(uc, p))); const p1 = yield P('Góc thứ nhất của khung chữ:'); if (!isPt(p1)) return; let p2 = null;
    while (!p2) {
      const q = yield P('Góc đối diện', { base: p1, keywords: ['Height', 'Justify', 'Rotation', 'Width'], preview: (c) => [ghost(mk.pline(box(p1, c), true))] }); if (q == null) return;
      if (q === 'Height') { const v = yield D('Chiều cao chữ', { base: p1, def: hh }); if (typeof v === 'number' && v > 0) hh = v; } else if (q === 'Justify') { const v = yield K('Căn lề', Object.keys(JM), { def: j }); if (v) j = v; } else if (q === 'Rotation') { const v = yield A('Góc xoay chữ', { base: p1, abs: true, def: G.deg(rot) }); if (typeof v === 'number') rot = G.rad(v); }
      else if (q === 'Width') { const v = yield D('Bề rộng khung (0: không giới hạn)', { base: p1, def: 0 }); if (typeof v === 'number' && v >= 0) { w = v; p2 = p1; } } else p2 = q;
    }
    if (!(+cu.h > 0)) d.textH = hh; const [ha, va] = JM[j], one = p2 === p1, l1 = lc(p1), l2 = lc(p2), x0 = Math.min(l1.x, l2.x), x1 = Math.max(l1.x, l2.x), y0 = Math.min(l1.y, l2.y), y1 = Math.max(l1.y, l2.y); if (w == null) w = Math.abs(rot - uc.a) > 1e-9 ? Math.abs(Math.cos(rot) * (p2.x - p1.x) + Math.sin(rot) * (p2.y - p1.y)) : x1 - x0;
    const e = CAD.Syms.applyText(d, { type: 'text', p: one ? G.copy(p1) : G.copy(UC.toW(uc, { x: ha === 1 ? (x0 + x1) / 2 : ha ? x1 : x0, y: va === 3 ? y1 : va === 2 ? (y0 + y1) / 2 : y0 })), h: hh, rot, text: '', ha, va, layer: d.curLayer, color: d.curColor }); e.mt = { s: '', w, h: hh };
    if (canEdit(cad)) { cad.ui.mtextDialog({ e, isNew: true }); return; }
    const L = yield* askLines(); if (!L.length) return; cad.commit('MTEXT', () => d.add(CAD.MEdit.put(d, e, CAD.MEdit.fromPlain(L.join('\n'), CAD.MEdit.state0(CAD.MEdit.baseOf(e, d))), { w })));
  });
  /* ================= BẢNG ================= */
  const noTable = (cad, e) => { if (!e || !e.tb) { cad.print('Không phải bảng.', 'err'); return true; } if (cad.doc.isEditable && !cad.doc.isEditable(e)) { cad.print('Đối tượng nằm trên layer bị khoá.', 'err'); return true; } if (!CAD.TblEdit.is(e, cad.doc)) { cad.print('Khối hình của bảng đã bị sửa hoặc phóng, không sửa theo ô được nữa.', 'err'); return true; } return false; };
  /** Hỏi từng ô ở dòng lệnh */
  function* askCells(cad, e, first) {
    const TE = CAD.TblEdit, d = cad.doc; let q = first || null;
    for (;;) {
      if (!q) { const p = yield P('Chọn ô cần sửa (Enter: xong)'); if (!isPt(p)) return; q = TE.at(d, e, p); if (!q || q.b) { cad.print(q ? 'Ô này chứa khối, không sửa chữ được.' : 'Điểm nằm ngoài bảng.', 'err'); q = null; continue; } }
      const c = q, o = TE.textOf(c, e.tb.f), v = yield T('Nội dung ô (=… là công thức, \\P xuống dòng, một dấu chấm để xoá):', { def: o.t.replace(/\n/g, '\\P') }); q = null; if (v == null || v === o.t.replace(/\n/g, '\\P')) continue;
      const s = TE.setOp(d, e, c.r, c.c, v === '.' ? '' : o.raw ? v : v.replace(/\\P/g, '\n'), o.raw); let good = false; cad.commit('TABLEDIT', () => { good = TE.edit(d, e, [s.op], s.f); }); if (!good) cad.print('Không sửa được ô này.', 'err');
    }
  }
  def('TABLE', ['TB', 'BANG'], 'Tạo bảng: kiểu, số hàng, số cột, bề rộng cột', function* (cad) {
    const TE = CAD.TblEdit, d = cad.doc, L = TE.styles(d); let o = Object.assign({ cols: 5, rows: 4, w: 0, lines: 1, title: true, head: true, h: 0 }, vars.table || {}); o.style = L.includes(o.style) ? o.style : TE.defStyle(d);
    if (cad.tableGo) { o = cad.tableGo; cad.tableGo = null; } else if (canEdit(cad) && cad.ui.tableAsk) { cad.ui.tableAsk(o, (v) => { cad.tableGo = v; cad.runCommand('TABLE'); }); return; } else {
      if (L.length > 1) { const s = yield T('Kiểu bảng:', { def: o.style }); const m = L.find((x) => x.toUpperCase() === String(s || '').trim().toUpperCase()); if (!m) { cad.print('Không có kiểu bảng này.', 'err'); return; } o.style = m; }
      const c = yield D('Số cột', { def: o.cols }), r = typeof c === 'number' ? yield D('Số hàng dữ liệu', { def: o.rows }) : null; if (!(c >= 1 && c <= 500 && r >= 1 && r <= 5000)) { cad.print('Số hàng, số cột không hợp lệ.', 'err'); return; } o.cols = Math.round(c); o.rows = Math.round(r);
      const w = yield D('Bề rộng cột', { def: o.w || TE.defWidth(d, o.style, o.h) }); if (!(w > 0)) return; o.w = w;
    }
    if (!(o.w > 0)) o.w = TE.defWidth(d, o.style, o.h); const ur = UC.cur(d).a, q = TE.make(d, { x: 0, y: 0 }, o); if (!q) { cad.print('Không tạo được bảng.', 'err'); return; }
    const p = yield P('Góc trên trái của bảng:', { preview: (c) => (isPt(c) ? q.R.ents.map((e) => ghost(E.transform(E.clone(e), M.mul(M.translate(c.x, c.y), M.rotate({ x: 0, y: 0 }, ur))))) : []) }); if (!isPt(p)) return; vars.table = o;
    let e = null; cad.commit('TABLE', () => { e = TE.add(d, p, o, ur); }); if (!e) return; cad.print(CAD.t(`Đã tạo bảng ${q.R.J.rows.length} hàng, ${o.cols} cột.`), 'ok'); if (canEdit(cad) && cad.ui.tableDialog) cad.ui.tableDialog(e);
  });
  def('TABLEDIT', ['TABED', 'SUABANG'], 'Sửa bảng: chữ của ô, thêm, xoá hàng cột, gộp ô, căn lề', function* (cad) {
    const r = yield ENT('Chọn bảng (nhấn vào ô cần sửa):', { filter: (x) => !!x.tb }); if (!r) return; const e = r.e && cad.doc.get(r.e.id); if (noTable(cad, e)) return; const q = r.pt ? CAD.TblEdit.at(cad.doc, e, r.pt) : null;
    if (canEdit(cad) && cad.ui.tableDialog) { cad.ui.tableDialog(e, q); return; } yield* askCells(cad, e, q && !q.b ? q : null);
  });
  def('TABLESTYLE', ['TS', 'KIEUBANG'], 'Kiểu bảng: chữ, lề, nền, viền của ô dữ liệu, tiêu đề, đầu cột', function* (cad) {
    if (canEdit(cad) && cad.ui.tableStyleDialog) { cad.ui.tableStyleDialog(); return; } const d = cad.doc, TE = CAD.TblEdit, cur = TE.defStyle(d), L = TE.list(d); cad.print(CAD.t('Kiểu bảng') + ': ' + L.map((q) => q.n + (q.n === cur ? ' *' : '')).join(', '));
    const n = yield T('Kiểu bảng hiện hành (tên mới: sao chép từ kiểu hiện hành):', { def: cur }); if (n == null) return; const s = String(n).trim(), q = L.find((x) => x.n.toUpperCase() === s.toUpperCase()); if (q) { if (q.n !== cur) cad.commit('TABLESTYLE', () => { TE.saveStyles(d, L, q.n); }); return; }
    if (!BNAME.test(s)) { cad.print('Tên không hợp lệ.', 'err'); return; } const b = JSON.parse(JSON.stringify(L.find((x) => x.n === cur))), r = TE.style(b, [['g', 3, s]]); if (!r) return; L.push(r.m ? { n: s, o: r.o, m: r.m } : { n: s, o: r.o }); cad.commit('TABLESTYLE', () => { TE.saveStyles(d, L, s); }); cad.print(CAD.t('Đã tạo kiểu bảng') + ` "${s}".`, 'ok');
  });
  def('CTABLESTYLE', [], 'Kiểu bảng hiện hành', function* (cad) {
    const d = cad.doc, TE = CAD.TblEdit, L = TE.list(d), n = yield T('Tên kiểu bảng:', { def: TE.defStyle(d) }); if (n == null) return; const q = L.find((x) => x.n.toUpperCase() === String(n).trim().toUpperCase()); if (!q) { cad.print('Không có kiểu bảng này.', 'err'); return; } cad.commit('CTABLESTYLE', () => { TE.saveStyles(d, L, q.n); });
  });
  def('FIELD', ['TRUONG', 'INSERTFIELD'], 'Chèn trường tự động: tên tệp, ngày, thuộc tính tệp, số đo đối tượng, công thức', function* (cad) {
    const d = cad.doc, F = CAD.Field, go = cad.fieldGo; cad.fieldGo = null;
    if (go && go.pick) { let e = null; try { const r = yield ENT('Chọn đối tượng lấy số đo:', { filter: (x) => F.props(d, x).length > 0 }); e = r && r.e ? d.get(r.e.id) : null; } finally { go.pick(e); } return; }
    let o = go && go.o; if (!o && canEdit(cad) && cad.ui.fieldDialog) { cad.ui.fieldDialog({ done: (v) => { cad.fieldGo = { o: v }; cad.runCommand('FIELD'); } }); return; }
    if (!o) {
      const k = yield K('Loại trường', ['Variable', 'Object', 'Formula'], { def: 'Variable' }); if (!k) return; const num = function* () { const p = yield N('Số chữ số thập phân', { def: 2 }); return F.numFmt({ pr: typeof p === 'number' ? Math.max(0, Math.min(8, Math.round(p))) : 2 }); };
      const one = function* (L) { cad.print(L.map((x) => `${x[0]} (${CAD.t(x[1])})`).join(', ')); const n = yield T('Tên:', { def: L[0][0] }); const q = L.find((x) => x[0].toUpperCase() === String(n || '').trim().toUpperCase()); if (!q && n != null) cad.print('Không có tên này.', 'err'); return q; };
      if (k === 'Variable') { const q = yield* one(F.vars(d)); if (!q) return; o = { k: 'var', name: q[0], fmt: q[2] === 'f' ? '%fn6' : q[2] === 'd' ? (yield T('Định dạng ngày:', { def: 'dd/MM/yyyy' })) || 'dd/MM/yyyy' : q[2] === 'n' ? yield* num() : '' }; }
      else if (k === 'Object') { const r = yield ENT('Chọn đối tượng lấy số đo:', { filter: (x) => F.props(d, x).length > 0 }), e = r && r.e && d.get(r.e.id); if (!e) return; const q = yield* one(F.props(d, e)); if (!q) return; o = { k: 'prop', id: e.id, name: q[0], fmt: q[2] === 'n' ? yield* num() : '' }; }
      else { const s = yield T('Công thức (ví dụ 12*(3+4)):'); if (!s) return; o = { k: 'expr', s, fmt: yield* num() }; }
    }
    const h0 = +CAD.Syms.curText(d).h, h = o.h > 0 ? o.h : h0 > 0 ? h0 : d.textH, K0 = d.keep; let g = null; try { g = F.textEnt(d, { x: 0, y: 0 }, h, o); } finally { if (K0) d.keep = K0; else delete d.keep; }
    const p = yield P('Góc trên trái của chữ:', { preview: (c) => (isPt(c) ? [ghost(E.transform(E.clone(g), M.translate(c.x, c.y)))] : []) }); if (!isPt(p)) return; cad.commit('FIELD', () => { d.add(F.textEnt(d, p, h, o)); }); if (!h0) d.textH = h;
  });
  def('DATALINK', ['DL', 'LIENKETDULIEU'], 'Liên kết với Excel: tạo bảng từ tệp .xlsx, đổi tệp, cập nhật, xoá liên kết', function* (cad) {
    const d = cad.doc, DL = CAD.DataLink, go = cad.linkGo; cad.linkGo = null;
    if (!go) { if (canEdit(cad) && cad.ui.dataLinkDialog) { cad.ui.dataLinkDialog(); return; } const L = DL.list(d); cad.print(L.length ? L.map((q) => q.n + ': ' + DL.join(DL.info(q))).join('\n') : 'Chưa có liên kết dữ liệu.'); return; }
    const t = new CAD.Doc(); t.keep = JSON.parse(JSON.stringify(Object.assign({}, d.keep, { lks: [] }))); if (d.syms) t.syms = JSON.parse(JSON.stringify(d.syms)); const e0 = DL.add(t, { x: 0, y: 0 }, go.n, go.X, go); if (!e0) { cad.print('Không tạo được bảng.', 'err'); return; } const G0 = t.blocks[String(e0.name).toUpperCase()].ents;
    const p = yield P('Góc trên trái của bảng:', { preview: (c) => (isPt(c) ? G0.map((e) => ghost(E.transform(E.clone(e), M.mul(M.translate(c.x, c.y), M.rotate({ x: 0, y: 0 }, UC.cur(d).a))))) : []) }); if (!isPt(p)) return; cad.commit('DATALINK', () => { DL.add(d, p, go.n, go.X, go, UC.cur(d).a); }); cad.print(CAD.t(`Đã tạo bảng ${go.X.ref[2] - go.X.ref[0] + 1} hàng, ${go.X.ref[3] - go.X.ref[1] + 1} cột.`), 'ok');
  });
  def('DATALINKUPDATE', ['DLU', 'CAPNHATEXCEL'], 'Lấy số liệu mới từ Excel cho các bảng có liên kết', function* (cad) {
    if (!CAD.DataLink.tables(cad.doc).length) { cad.print('Không có bảng nào liên kết với Excel.'); return; } const ids = (yield S('Chọn bảng cần cập nhật (Enter: tất cả)')) || []; if (cad.dataLinkUpdate) cad.dataLinkUpdate(ids.length ? ids : null);
  });
  def('UPDATEFIELD', ['CAPNHATTRUONG'], 'Cập nhật trường tự động: tên tệp, ngày, thuộc tính tệp, số đo đối tượng, công thức trong bảng', function* (cad) {
    const d = cad.doc, F = CAD.Field, ids = (yield S('Chọn đối tượng có trường (Enter: tất cả)')) || [], all = !ids.length; const L = (all ? [d.model, ...d.layouts.map((l) => l.ents)].flat() : ids.map((id) => d.get(id))).filter((e) => e && F.has(e) && (!d.isEditable || d.isEditable(e)));
    if (!L.length) { cad.print('Không có trường tự động nào.'); return; } const cx = { n: 0 }; let n = 0; cad.commit('UPDATEFIELD', () => { for (const e of L) if (F.update(d, e, cx)) n++; });
    cad.print(CAD.t(`Đã xem ${L.length} đối tượng có trường, cập nhật ${n}.`), 'ok'); if (cx.n) cad.print(CAD.t(`${cx.n} trường giữ nguyên hoặc báo #### vì thiếu dữ liệu hay CADIQQ chưa hỗ trợ loại đó.`));
  });
  def('TEXTEDIT', ['ED', 'DDEDIT', 'MTEDIT'], 'Sửa nội dung và định dạng chữ', function* (cad) {
    const d = cad.doc, r = yield ENT('Chọn chữ cần sửa:', { filter: (x) => x.type === 'text' || !!x.tb || (x.type === 'mleader' && !!x.tx) }); if (r && r.e && r.e.tb) { const t = d.get(r.e.id); if (noTable(cad, t)) return; const q = r.pt ? CAD.TblEdit.at(d, t, r.pt) : null; if (canEdit(cad) && cad.ui.tableDialog) cad.ui.tableDialog(t, q); else yield* askCells(cad, t, q && !q.b ? q : null); return; } const e = r && r.e && (r.e.type === 'text' || (r.e.type === 'mleader' && r.e.tx)) ? d.get(r.e.id) || r.e : null; if (!e) { if (r) cad.print('Không chọn được đối tượng phù hợp.', 'err'); return; }
    if (d.isEditable && !d.isEditable(e)) { cad.print('Đối tượng nằm trên layer bị khoá.', 'err'); return; } if (canEdit(cad)) { if (e.type === 'mleader') cad.ui.mleaderText(e); else cad.ui.mtextDialog({ e }); return; }
    const L = yield* askLines('Nội dung mới (Enter trống: giữ nguyên):'); if (L.length) cad.commit('MTEDIT', () => { if (d.touch) d.touch(e); if (e.type === 'mleader') CAD.MLeader.setText(e, { text: L.join('\n') }); else e.text = L.join('\n'); });
  });

  /* ================= ĐƯỜNG DẪN ================= */
  /* Quy tắc đo từ lệnh LEADER của AutoCAD 2027: đoạn cuối lệch quá 15° so với phương ngang thì thêm móc ngang dài bằng mũi tên trước điểm cuối;
     chữ cách điểm cuối DIMGAP theo phương ngang; DIMTAD = 0: căn giữa theo chiều đứng, khác 0: chữ nằm trên, cách đường DIMGAP. */
  /** Hỏi các hàng của khung dung sai ở dòng lệnh */
  function* askTol(cad) {
    const rows = [];
    for (;;) {
      const k = yield K(`Đặc tính hình học (hàng ${rows.length + 1})`, Object.keys(GDT_KW)); if (!k) break;
      const sym = GDT_KW[k]; const info = CAD.Tol.GDT[sym];
      let v = yield T('Giá trị dung sai (vd 0.02; Ø0.05 hoặc D0.05 cho miền tròn):'); if (v == null) break;
      v = v.trim(); const dia = /^(Ø|%%c|D|DIA)\s*/i.test(v) && sym !== 'flatness'; v = v.replace(/^(Ø|%%c|DIA|D)\s*/i, '');
      const m = yield K('Điều kiện vật liệu', Object.keys(MOD_KW), { def: 'None' });
      let datums = [];
      if (info.datum) { const ds = yield T('Chuẩn, cách nhau bởi dấu phẩy (vd A,B,C; Enter = không):', { def: '' }); datums = String(ds || '').split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean).slice(0, 3); if (!datums.length) cad.print(`Lưu ý: ${info.n} thường cần chuẩn.`); }
      rows.push({ sym, dia, tol: v, mod: MOD_KW[m || 'None'] || '', datums });
      const more = yield K('Thêm hàng (khung kép)?', ['Yes', 'No'], { def: 'No' }); if (more !== 'Yes') break;
    }
    return rows;
  }
  def('LEADER', ['LEAD', 'LE', 'QLEADER'], 'Đường dẫn chú thích', function* (cad) {
    const d = cad.doc, dst = CAD.Syms.newDimName ? CAD.Syms.newDimName(d) : null, st = E.dimSt(d, dst ? { dst } : {}) || CAD.DEFAULT_DIMSTYLE, k = st.dimscale || 1, asz = st.dimasz * k, gap = Math.abs(st.dimgap) * k, hh = st.dimtxt * k;
    const pts = []; let path = 0, arr = 1, p = yield P('Điểm bắt đầu đường dẫn:'); if (!isPt(p)) return; pts.push(G.copy(p));
    const ent = (Q, o) => Object.assign({ type: 'pline', pts: Q.map((q) => ({ x: q.x, y: q.y, b: 0 })), closed: false, ldr: Object.assign({ path, ann: 3, arr, hk: 0, xd: { x: 1, y: 0 }, io: { x: 0, y: 0 }, ep: { x: 0, y: 0 } }, dst ? { dst } : {}, o) });
    for (;;) {
      const many = pts.length > 1; p = yield P(many ? 'Điểm tiếp theo (Enter: ghi chú thích)' : 'Điểm tiếp theo', { base: pts[pts.length - 1], keywords: many ? ['Annotation', 'Format', 'Undo'] : ['Format'], preview: (c) => [ghost(ent([...pts, c]))] });
      if (isPt(p)) { if (!G.eq(p, pts[pts.length - 1])) pts.push(G.copy(p)); continue; }
      if (p === 'Format') { const f = yield K('Kiểu đường dẫn', ['Spline', 'STraight', 'Arrow', 'None'], { def: 'STraight' }); if (f === 'Spline') path = 1; else if (f === 'STraight') path = 0; else if (f === 'Arrow') arr = 1; else if (f === 'None') arr = 0; continue; }
      if (p === 'Undo') { if (pts.length > 1) pts.pop(); continue; } if (!many) return; break;
    }
    const end = pts[pts.length - 1], pr = pts[pts.length - 2], dx = end.x - pr.x, right = dx >= 0, sg = right ? 1 : -1;
    /** Đường dẫn có móc ngang (chỉ khi nối với chữ, dung sai) + chú thích t */
    const make = (t, ann, o) => { const Q = pts.slice(), hook = ann < 2 && Math.abs(Math.atan2(end.y - pr.y, Math.abs(dx))) > Math.PI / 12 + 1e-9 && asz > 0; if (hook) Q.splice(Q.length - 1, 0, { x: end.x - sg * asz, y: end.y }); return ent(Q, Object.assign({ ann, hk: right ? 0 : 1 }, t ? { ad: G.dist(end, t.p) } : {}, o)); };
    const add = (t, ann, o) => cad.commit('LEADER', () => { const x = t ? d.add(t) || t : null, e = make(t, ann, o); if (x) e.ldr.a = t.id; d.add(e); });
    const text = () => { const up = !!st.dimtad, e = CAD.Syms.applyText(d, { type: 'text', p: { x: end.x + sg * gap, y: end.y + (up ? gap : 0) }, h: hh, rot: 0, text: '', ha: right ? 0 : 2, va: up ? 1 : 2, layer: d.curLayer, color: st.dimclrt ? (st.dimclrt === 256 ? 'BYLAYER' : st.dimclrt) : d.curColor }); e.mt = { s: '', w: 0, h: hh }; return e; };
    const put = (e, L) => { if (L) CAD.MEdit.put(d, e, CAD.MEdit.fromPlain(L.join('\n'), CAD.MEdit.state0(CAD.MEdit.baseOf(e, d))), { force: true }); const R = CAD.MText.of(e, d), q = R || E.textLayout(e); add(e, 0, { th: q.top - q.bottom, tw: R ? R.x1 - R.x0 : q.w }); };
    const L = yield* askLines('Dòng chữ đầu tiên (Enter trống: chọn loại chú thích):'); if (L.length) { put(text(), L); return; }
    const w = yield K('Loại chú thích', ['Mtext', 'Tolerance', 'Copy', 'Block', 'None'], { def: 'Mtext' }); if (!w) return;
    if (w === 'None') { add(null, 3); return; }
    if (w === 'Mtext') { const e = text(); if (canEdit(cad)) { cad.ui.mtextDialog({ e, isNew: true, done: () => put(e), cancel: () => add(null, 3) }); return; } const L2 = yield* askLines(); if (L2.length) put(e, L2); else add(null, 3); return; }
    /** Khung dung sai đặt cạnh đầu đường dẫn, giữa theo phương đứng */
    const atEnd = (e) => { e.p = { x: end.x, y: end.y }; const b = E.bbox(e, d); e.p = { x: end.x + sg * gap - (right ? b.minx - end.x : b.maxx - end.x), y: end.y - ((b.miny + b.maxy) / 2 - end.y) }; return e; };
    if (w === 'Tolerance') {
      const put = (rows) => add(atEnd({ type: 'fcf', p: G.copy(end), rot: 0, h: hh, rows }), 1); if (canEdit(cad) && cad.ui.tolDialog) { cad.ui.tolDialog(null, put); return; } const rows = yield* askTol(cad); if (rows.length) put(rows); else add(null, 3); return;
    }
    if (w === 'Copy') {
      const r = yield ENT('Chọn chữ, dung sai hoặc khối để chép làm chú thích:', { filter: (x) => /^(text|fcf|insert)$/.test(x.type) }); const s = r && r.e; if (!s || !/^(text|fcf|insert)$/.test(s.type)) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); return; }
      const e = JSON.parse(JSON.stringify(s)); delete e.id; if (s.type === 'text') { const t = text(); e.p = t.p; e.ha = t.ha; e.va = t.va; e.rot = 0; if (!e.mt) e.mt = { s: String(e.text).replace(/[\\{}]/g, '\\$&').replace(/\n/g, '\\P'), w: 0, h: e.h }; const q = CAD.MText.of(e, d) || E.textLayout(e); add(e, 0, { th: q.top - q.bottom, tw: q.x1 != null ? q.x1 - q.x0 : q.w }); return; }
      if (s.type === 'fcf') add(atEnd(e), 1); else { e.p = { x: end.x, y: end.y }; add(e, 2); } return;
    }
    const nm = yield T('Tên khối:'); if (!nm) return; const b = d.blocks[String(nm).trim().toUpperCase()]; if (!b || /^\*/.test(b.name || '')) { cad.print(CAD.t(`Không có khối "${nm}".`), 'err'); return; }
    const sc = yield N('Tỉ lệ khối', { def: 1 }); if (typeof sc !== 'number' || !(sc > 0)) return; add({ type: 'insert', name: b.name, p: G.copy(end), sx: sc, sy: sc, rot: 0 }, 2);
  });

  /* ---------- Đường dẫn nhiều nhánh (MLEADER) ---------- */
  const mlPick = (msg) => ENT(msg, { filter: (x) => x.type === 'mleader' });
  function* mlGet(cad, msg) {
    const r = yield mlPick(msg); if (!r) return null; const e = r.e && r.e.type === 'mleader' ? cad.doc.get(r.e.id) || r.e : null; if (!e) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); return null; }
    if (cad.doc.isEditable && !cad.doc.isEditable(e)) { cad.print('Đối tượng nằm trên layer bị khoá.', 'err'); return null; } return Object.assign({ e }, { pt: r.pt });
  }
  const mlOpt = { first: 'arrow', dog: null }; // thứ tự đặt, dài đoạn ngang riêng: nhớ cho lần vẽ sau
  def('MLEADER', ['MLD'], 'Đường dẫn nhiều nhánh', function* (cad) {
    const d = cad.doc, ML = CAD.MLeader; let S = ML.find(d), F = Object.assign({}, ML.DEF, S.F), kind = F[170], typ = F[173], blk = S.cb || null, pts = [], dog = mlOpt.dog, max = 0, a1 = 0, a2 = 0; const sty = () => { F = Object.assign({}, ML.DEF, S.F); kind = F[170]; typ = F[173]; blk = S.cb || null; max = F[90]; a1 = ML.angNo(F[40]) * Math.PI / 12; a2 = ML.angNo(F[41]) * Math.PI / 12; }; sty(); const ORD = { arrow: 'Điểm đầu mũi tên', land: 'Điểm nối của đường dẫn', content: 'Góc trên trái của nội dung' };
    for (;;) {
      const p = yield P(ORD[mlOpt.first], { keywords: ['Style', 'Content', 'Leader', 'First', 'Options'] }); if (isPt(p)) { pts = [G.copy(p)]; break; }
      if (p === 'Style') { const n = yield T('Tên kiểu đường dẫn:', { def: S.n }); const q = ML.list(d).find((x) => x.n.toUpperCase() === String(n || '').trim().toUpperCase()); if (!q) { if (n != null) cad.print(CAD.t(`Không có kiểu đường dẫn "${n}".`), 'err'); continue; } S = q; sty(); cad.commit('CMLEADERSTYLE', () => { d.cmls = S.n; }); continue; }
      if (p === 'Content') { const k = yield K('Loại nội dung', ['Mtext', 'Block', 'None'], { def: 'Mtext' }); if (!k) continue; if (k === 'Block') { const nm = yield T('Tên khối:'), b = nm && d.blocks[String(nm).trim().toUpperCase()]; if (!b || /^\*/.test(b.name || '')) { if (nm) cad.print(CAD.t(`Không có khối "${nm}".`), 'err'); continue; } blk = b.name; kind = 1; } else kind = k === 'None' ? 0 : 2; continue; }
      if (p === 'Leader') { const k = yield K('Loại đường dẫn', ['STraight', 'SPline'], { def: 'STraight' }); if (k) typ = k === 'SPline' ? 2 : 1; continue; }
      if (p === 'First') { const k = yield K('Đặt trước', ['Arrowhead', 'Landing', 'Content'], { def: 'Arrowhead' }); if (k) mlOpt.first = { Arrowhead: 'arrow', Landing: 'land', Content: 'content' }[k]; continue; }
      if (p === 'Options') {
        for (;;) {
          const k = yield K('Tuỳ chọn', ['Dogleg', 'Maxpoints', 'First', 'Second', 'eXit'], { def: 'eXit' }); if (!k || k === 'eXit') break;
          if (k === 'Dogleg') { const v = yield N('Dài đoạn ngang (0: không có)', { def: dog == null ? (F[291] ? F[43] * (F[142] || 1) : 0) : dog, keywords: ['Style'] }); if (v === 'Style') mlOpt.dog = dog = null; else if (typeof v === 'number' && v >= 0) mlOpt.dog = dog = v; continue; }
          if (k === 'Maxpoints') { const v = yield N('Số điểm tối đa (0: không giới hạn)', { def: max }); if (typeof v === 'number' && v >= 0) max = v === 1 ? 2 : Math.round(v); continue; }
          const v = yield N(k === 'First' ? 'Góc của đoạn đầu là bội số của (độ, 0: tự do)' : 'Góc của đoạn thứ hai là bội số của (độ, 0: tự do)', { def: +G.deg(k === 'First' ? a1 : a2).toFixed(4) }); if (typeof v === 'number' && v >= 0 && v <= 180) { if (k === 'First') a1 = G.rad(v); else a2 = G.rad(v); }
        }
        continue;
      }
      return;
    }
    const bl = kind === 1 && blk ? d.blocks[String(blk).toUpperCase()] : null, mk = (Q, o) => ML.create(d, Object.assign({ pts: Q, style: S.n, typ }, dog == null ? {} : { dog }, bl ? { blk: bl.name } : {}, o)), lim = max > 1 ? max : Infinity, ord = mlOpt.first, c0 = pts[0], fix = (e) => (ord === 'content' && (e.tx || e.bk) ? ML.putAt(e, c0, d) : e), ang = (c, n) => ML.snapAng(pts[n - 1], c, n === 1 ? a1 : n === 2 ? a2 : 0);
    if (ord !== 'arrow') { // điểm nối hoặc nội dung đã có: chỉ còn đầu mũi tên
      const tip = (c) => (a1 && ord === 'land' ? ML.snapAng(c0, c, a1) : c), box = kind === 2 ? { s: CAD.t('Chữ') } : {}, p = yield P('Điểm đầu mũi tên', { base: c0, preview: (c) => (G.eq(c, c0) ? [] : ML.pieces(fix(mk([tip(c), c0], box)), d).filter((x) => x.type !== 'text').map((x) => ghost(x))) }); if (!isPt(p) || G.eq(tip(p), c0)) return; pts = [G.copy(tip(p)), c0];
    }
    while (ord === 'arrow' && pts.length < lim) {
      const many = pts.length > 1, p = yield P(many ? 'Điểm tiếp theo (Enter: ghi chú thích)' : 'Điểm nối của đường dẫn', { base: pts[pts.length - 1], keywords: many ? ['Undo'] : [], preview: (c) => (G.eq(c, pts[pts.length - 1]) ? [] : ML.pieces(mk([...pts, ang(c, pts.length)]), d).map((x) => ghost(x))) });
      if (isPt(p)) { const q = ang(p, pts.length); if (!G.eq(q, pts[pts.length - 1])) pts.push(G.copy(q)); continue; } if (p === 'Undo') { pts.pop(); continue; } if (!many) return; break;
    }
    const add = (o, t) => cad.commit('MLEADER', () => { const e = fix(mk(pts, o)); if (t) ML.setFld(e, t); e.layer = d.curLayer; e.color = d.curColor || 'BYLAYER'; d.add(e); });
    if (bl) { const at = {}; for (const a of CAD.Blocks.attDefs(bl)) { if (a.constant) { at[a.tag] = a.def || ''; continue; } const v = yield T(`${a.prompt || a.tag}:`, { def: a.def || '' }); if (v == null) return; at[a.tag] = v; } add(Object.keys(at).length ? { atts: at } : {}); return; }
    if (kind !== 2) { add({}); return; }
    if (canEdit(cad)) { const t = ML.textOf(fix(mk(pts, { s: ' .' })), d); t.text = ''; t.mt.s = ''; t.layer = d.curLayer; t.color = d.curColor || 'BYLAYER'; cad.ui.mtextDialog({ e: t, isNew: true, done: () => add({ s: t.mt.s, w: t.mt.w }, t), cancel: () => add({}) }); return; }
    const L = yield* askLines(); add(L.length ? { s: L.join('\n').replace(/[\\{}]/g, '\\$&').replace(/\n/g, '\\P') } : {});
  });
  def('AIMLEADEREDITREMOVE', [], 'Bỏ nhánh của đường dẫn', function* (cad) { yield* mlEdit(cad, 'Remove'); });
  def('MLEADEREDIT', ['MLE', 'AIMLEADEREDITADD'], 'Thêm, bỏ nhánh, đỉnh của đường dẫn', function* (cad) { yield* mlEdit(cad, 'Add'); });
  function* mlEdit(cad, mode) {
    const d = cad.doc, r = yield* mlGet(cad, 'Chọn đường dẫn nhiều nhánh:'); if (!r) return; const id = r.e.id, ML = CAD.MLeader, MSG = { Add: 'Điểm đầu mũi tên của nhánh mới', Remove: 'Chọn nhánh cần bỏ', Vertex: 'Chọn đoạn cần thêm đỉnh', Delete: 'Chọn đỉnh cần bỏ' };
    for (;;) {
      const p = yield P(MSG[mode], { keywords: Object.keys(MSG).filter((k) => k !== mode), preview: mode === 'Add' ? (c) => { const x = E.clone(d.get(id)); delete x.id; return CAD.MLeader.pieces(CAD.MLeader.addLine(x, c, d), d).map((y) => ghost(y)); } : undefined });
      if (MSG[p]) { mode = p; continue; } if (!isPt(p)) return;
      const e = d.get(id); if (!e) return;
      if (mode === 'Vertex') { const n = ML.nearLine(e, p); if (!n) return; const q = yield P('Vị trí đỉnh mới', { base: p, preview: (c) => { const x = E.clone(e); delete x.id; return ML.pieces(ML.addVertex(x, n.i, n.j, n.k, c), d).map((y) => ghost(y)); } }); if (isPt(q)) cad.commit('MLEADEREDIT', () => { const s = d.get(id); d.touch(s); ML.addVertex(s, n.i, n.j, n.k, q); }); continue; }
      if (mode === 'Delete') { const n = ML.nearLine(e, p); if (!n || n.v < 0) cad.print('Nhánh này không có đỉnh giữa để bỏ.', 'err'); else cad.commit('MLEADEREDIT', () => { d.touch(e); ML.dropVertex(e, n.i, n.j, n.v); }); continue; }
      if (mode === 'Add') cad.commit('MLEADEREDIT', () => { d.touch(e); CAD.MLeader.addLine(e, p, d); }); else if (e.L.reduce((a, l) => a + l.ln.length, 0) < 2) cad.print('Đường dẫn chỉ còn một nhánh.', 'err'); else cad.commit('MLEADEREDIT', () => { d.touch(e); CAD.MLeader.dropLine(e, p); });
    }
  }
  /** Chọn các đường dẫn nhiều nhánh sửa được, theo thứ tự chọn */
  function* mlSel(cad, ok) { const d = cad.doc, s = yield S('Chọn các đường dẫn nhiều nhánh'); if (!Array.isArray(s)) return []; const A = editableIds(cad, s).map((i) => d.get(i)).filter((e) => e && e.type === 'mleader'), L = ok ? A.filter(ok) : A; if (ok && L.length < A.length) cad.print(CAD.t(`Bỏ qua ${A.length - L.length} đường dẫn không có nội dung là khối.`), 'warn'); return L; }
  const mlGhost = (d, L, fn) => { const C = new Map(L.map((e) => { const x = E.clone(e); delete x.id; return [e, x]; })); fn((e) => C.get(e) || e, [...C.values()]); return [...C.values()].flatMap((x) => CAD.MLeader.pieces(x, d)).map((y) => ghost(y)); };
  const mlMode = { m: 'current', gap: 0, c: 'H', n: 0, w: 0 };
  def('MLEADERALIGN', ['MLA'], 'Canh thẳng các đường dẫn nhiều nhánh', function* (cad) {
    const d = cad.doc, ML = CAD.MLeader, L = yield* mlSel(cad); if (!L.length) return; const NM = { current: 'theo khoảng cách hiện có', spacing: 'cách đều cho trước', distribute: 'chia đều giữa hai điểm', parallel: 'đoạn dẫn song song' };
    const run = (o) => { let n = 0; cad.commit('MLEADERALIGN', () => { for (const e of L) d.touch(e); n = ML.align(d, L, o); }); cad.print(CAD.t(`Đã canh ${n} đường dẫn.`)); };
    for (;;) {
      cad.print(CAD.t('Cách canh:') + ' ' + CAD.t(NM[mlMode.m]) + (mlMode.m === 'spacing' ? ` (${G.fmt(mlMode.gap, 4)})` : '')); const r = mlMode.m === 'distribute' ? yield P('Điểm đầu của hàng', { keywords: ['Options'] }) : yield ENT('Chọn đường dẫn làm mẫu', { filter: (x) => x.type === 'mleader', keywords: ['Options'] });
      if (r === 'Options') { const k = yield K('Cách canh', ['Distribute', 'Parallel', 'Spacing', 'Current'], { def: 'Current' }); if (!k) return; if (k === 'Spacing') { const v = yield N('Khoảng trống giữa các nội dung', { def: mlMode.gap }); if (typeof v !== 'number') return; mlMode.gap = Math.max(0, v); } mlMode.m = k.toLowerCase(); continue; }
      if (mlMode.m === 'distribute') { if (!isPt(r)) return; if (L.length < 2) { cad.print('Cần ít nhất hai đường dẫn.', 'err'); return; } const b = yield P('Điểm cuối của hàng', { base: r, preview: (c) => (G.eq(c, r) ? [] : mlGhost(d, L, (f, C) => ML.align(d, C, { mode: 'distribute', a: r, b: c }))) }); if (isPt(b) && !G.eq(r, b)) run({ mode: 'distribute', a: r, b }); return; }
      if (!r) return; const ref = r.e && r.e.type === 'mleader' ? d.get(r.e.id) || r.e : null; if (!ref) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); continue; }
      if (mlMode.m === 'parallel') { run({ mode: 'parallel', ref }); return; } const o = { mode: mlMode.m, ref, gap: mlMode.gap }, base = ML.frame(ref, d).p, to = yield P('Hướng canh', { base, preview: (c) => (G.eq(c, base) ? [] : mlGhost(d, L, (f, C) => ML.align(d, C, Object.assign({}, o, { ref: f(ref), to: c })))) }); if (isPt(to) && !G.eq(to, base)) run(Object.assign(o, { to })); return;
    }
  });
  def('MLEADERCOLLECT', ['MLC'], 'Gom các đường dẫn có khối về một đường dẫn', function* (cad) {
    const d = cad.doc, ML = CAD.MLeader, L = yield* mlSel(cad, (e) => !!e.bk && !!d.blocks[String(e.bk.n).toUpperCase()]); if (L.length < 2) { cad.print('Cần ít nhất hai đường dẫn có nội dung là khối.', 'err'); return; }
    for (;;) {
      const o = { count: mlMode.n, width: mlMode.w }, p = yield P('Vị trí góc trên trái của nhóm', { keywords: ['Vertical', 'Horizontal', 'Wrap'], preview: (c) => mlGhost(d, L, (f, C) => ML.collect(d, C, c, mlMode.c, o)) });
      if (p === 'Vertical') { mlMode.c = 'V'; continue; } if (p === 'Horizontal') { mlMode.c = 'H'; continue; }
      if (p === 'Wrap') { const w = yield N('Bề rộng mỗi hàng', { def: mlMode.w || undefined, keywords: ['Number'] }); if (w === 'Number') { const n = yield N('Số khối mỗi hàng', { def: mlMode.n || 2 }); if (typeof n !== 'number') return; mlMode.n = Math.max(1, Math.round(n)); } else if (typeof w === 'number' && w > 0) { mlMode.w = w; mlMode.n = 0; } else return; mlMode.c = 'W'; continue; }
      if (!isPt(p)) return; cad.commit('MLEADERCOLLECT', () => { for (const e of L) d.touch(e); ML.collect(d, L, p, mlMode.c, o); }); cad.print(CAD.t(`Đã gom ${L.length} đường dẫn.`)); return;
    }
  });
  def('DIMBREAK', ['MLEADERBREAK'], 'Ngắt kích thước, đường dẫn nhiều nhánh ở chỗ cắt đối tượng khác', function* (cad) {
    const d = cad.doc, DB = CAD.DimBreak, of = (e) => (e.type === 'dim' ? DB : CAD.MLeader), can = (x) => !!x && (x.type === 'mleader' || DB.is(x)); let L = null; { const r = yield ENT('Chọn kích thước hoặc đường dẫn nhiều nhánh cần ngắt', { filter: can, keywords: ['Multiple'] }); if (!r) return; if (r === 'Multiple') { const s = yield S('Chọn các kích thước, đường dẫn nhiều nhánh'); if (!Array.isArray(s)) return; L = editableIds(cad, s).map((i) => d.get(i)).filter(can); } else { const e = can(r.e) ? d.get(r.e.id) || r.e : null; if (!e) { cad.print('Lệnh này chỉ ngắt kích thước và đường dẫn nhiều nhánh (MLEADER).', 'err'); return; } L = editableIds(cad, [e.id]).map((i) => d.get(i)); } } if (!L.length) return;
    const run = (fn) => { let n = 0; cad.commit('DIMBREAK', () => { for (const e of L) { d.touch(e); of(e).hold(e); if (fn(e, of(e))) n++; } }); return n; }, many = L.length > 1; let first = true;
    for (;;) {
      const r = yield ENT(first ? 'Chọn đối tượng cắt qua' : 'Chọn thêm đối tượng cắt qua (Enter: xong)', { keywords: first ? ['Auto', ...(many ? [] : ['Manual']), 'Remove'] : [], def: first ? 'Auto' : undefined });
      if (!r && !first) return; if (!r || r === 'Auto') { const n = run((e, B) => B.breakAt(e, d, null)); cad.print(n ? CAD.t(`Đã ngắt ${n} đối tượng.`) : CAD.t('Không có đối tượng nào cắt qua.'), n ? undefined : 'warn'); return; }
      if (r === 'Remove') { cad.print(CAD.t(`Đã bỏ chỗ ngắt của ${run((e, B) => (B === DB ? DB.clear(e, d) : B.clearBreaks(e)))} đối tượng.`)); return; }
      if (r === 'Manual') { const a = yield P('Điểm đầu của khe'); if (!isPt(a)) return; const b = yield P('Điểm cuối của khe', { base: a }); if (!isPt(b)) return; if (!run((e, B) => B.breakManual(e, d, a, b))) cad.print('Không ngắt được ở chỗ này.', 'err'); return; }
      const x = r.e && d.get(r.e.id); if (!x || L.includes(x)) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); continue; } if (run((e, B) => B.breakAt(e, d, [x], !first))) first = false; else cad.print('Đối tượng này không cắt qua.', 'warn');
    }
  });
  def('CMLEADERSTYLE', [], 'Kiểu đường dẫn nhiều nhánh hiện hành', function* (cad) {
    const d = cad.doc, ML = CAD.MLeader, n = yield T('Tên kiểu đường dẫn:', { def: ML.find(d).n }); if (n == null) return; const q = ML.list(d).find((x) => x.n.toUpperCase() === String(n).trim().toUpperCase()); if (!q) { cad.print(CAD.t(`Không có kiểu đường dẫn "${n}".`), 'err'); return; } cad.commit('CMLEADERSTYLE', () => { d.cmls = q.n; });
  });
  def('MLEADERSTYLE', ['MLS'], 'Kiểu đường dẫn nhiều nhánh', function* (cad) {
    const d = cad.doc, ML = CAD.MLeader; if (canEdit(cad) && cad.ui.mleaderStyleDialog) { cad.ui.mleaderStyleDialog(); return; }
    const L = ML.list(d).map((x) => JSON.parse(JSON.stringify(x))), n = yield T('Tên kiểu đường dẫn:', { def: ML.find(d).n }); if (n == null || !String(n).trim()) return; const u = String(n).trim(); if (!BNAME.test(u)) { cad.print('Tên không hợp lệ.', 'err'); return; } let s = L.find((x) => x.n.toUpperCase() === u.toUpperCase()); if (!s) { s = Object.assign(JSON.parse(JSON.stringify(ML.find(d))), { n: u }); delete s.d; L.push(s); }
    s.F = Object.assign({}, ML.DEF, s.F); for (const [c, t] of [[45, 'Cao chữ'], [44, 'Cỡ mũi tên'], [43, 'Dài đoạn ngang'], [42, 'Khe tới nội dung'], [142, 'Tỉ lệ tổng']]) { const v = yield N(t, { def: s.F[c] }); if (typeof v !== 'number') return; if (v > 0 || (v === 0 && c !== 45 && c !== 142)) s.F[c] = v; }
    cad.commit('MLEADERSTYLE', () => { d.mls = L; d.cmls = s.n; });
  });

  /* ================= KÍCH THƯỚC ================= */
  /** Góc riêng của chữ kích thước (tuỳ chọn Angle, đo từ AutoCAD: góc tuyệt đối trên bản vẽ, 0 = không xoay) */
  const withTa = (e, a) => { if (a) e.ta = a; return e; };
  function* askTa(cur) { const a = yield A('Góc của chữ kích thước (0 = không xoay):', { abs: true }); if (typeof a !== 'number') return cur; const r = G.normAng(G.rad(a)); return r < 1e-9 || r > G.TAU - 1e-9 ? 0 : r; }
  const dimOpt = (e, O) => { if (O.txt) e.txt = O.txt; return withTa(e, O.ta); };
  /** Hỏi chỗ đặt kích thước, kèm chữ riêng và góc chữ (ghi vào O) */
  function* dimSpot(msg, make, O) {
    for (;;) {
      const q = yield P(msg, { nofar: true, keywords: ['Text', 'Angle'], preview: (c) => [ghost(make(c))] });
      if (q === 'Text') { const s = yield T('Nội dung (<> = giá trị đo):'); if (s != null) O.txt = String(s).trim() === '<>' ? '' : s; continue; }
      if (q === 'Angle') { O.ta = yield* askTa(O.ta || 0); continue; } return q;
    }
  }
  def('DIMLINEAR', ['DLI', 'DIMLIN'], 'Kích thước ngang/đứng', function* (cad) {
    let p1 = yield P('Gốc đường gióng thứ nhất', { keywords: ['Object'] }); if (p1 == null) return;
    let p2;
    if (p1 === 'Object') {
      const r = yield ENT('Chọn đoạn thẳng/cung/tròn:', pickIn((x, p) => !!angEdge(x, p))); if (!r) return;
      const x = picked(cad, r, (y, p) => !!angEdge(y, p)), g = x && angEdge(x, r.pt); if (!g) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); return; }
      const e = g.arc || g.circle; if (g.seg) { [p1, p2] = g.seg; } else { p1 = G.polar(e.c, Math.PI, e.r); p2 = G.polar(e.c, 0, e.r); }
    } else { p2 = yield P('Gốc đường gióng thứ hai:', { base: p1 }); if (!isPt(p2)) return; }
    let forced = null, ta = 0; let txt = '';
    const uc = UC.cur(cad.doc), U0 = G.normAng(uc.a) >= Math.PI - 1e-9 ? G.normAng(uc.a) - Math.PI : G.normAng(uc.a); // góc 0 và góc quay nửa vòng cho cùng một kích thước
    const make = (q0) => {
      let rot = forced; const q = q0;
      if (rot == null) {
        const q = UC.toL(uc, q0), a = UC.toL(uc, p1), b = UC.toL(uc, p2), minx = Math.min(a.x, b.x), maxx = Math.max(a.x, b.x), miny = Math.min(a.y, b.y), maxy = Math.max(a.y, b.y);
        if ((q.x < minx || q.x > maxx) && q.y >= miny && q.y <= maxy) rot = Math.PI / 2;
        else if (q.y < miny || q.y > maxy) rot = 0;
        else rot = (maxx - minx) >= (maxy - miny) ? 0 : Math.PI / 2;
        rot += U0;
      }
      return withTa({ type: 'dim', dt: 'linear', p1: G.copy(p1), p2: G.copy(p2), p3: G.copy(q), rot, txt }, ta);
    };
    for (;;) {
      const q = yield P('Vị trí đường kích thước', { nofar: true, keywords: ['Text', 'Angle', 'Horizontal', 'Vertical', 'Rotated'], preview: (c) => [ghost(make(c))] });
      if (q == null) return;
      if (q === 'Horizontal') { forced = U0; continue; }
      if (q === 'Vertical') { forced = Math.PI / 2 + U0; continue; }
      if (q === 'Rotated') { const a = yield A('Góc đường kích thước:', { abs: true }); if (typeof a === 'number') forced = G.rad(a); continue; }
      if (q === 'Text') { const s = yield T('Nội dung (<> = giá trị đo):'); if (s != null) txt = s; continue; }
      if (q === 'Angle') { ta = yield* askTa(ta); continue; }
      const d = make(q); cad.commit('DIMLINEAR', () => cad.doc.add(d, false)); cad.print('Kích thước = ' + G.fmt(E.dimValue(d), cad.doc.dimStyle.dimdec)); return;
    }
  });
  def('DIMALIGNED', ['DAL'], 'Kích thước thẳng hàng', function* (cad) {
    const p1 = yield P('Gốc đường gióng thứ nhất:'); if (!isPt(p1)) return;
    const p2 = yield P('Gốc đường gióng thứ hai:', { base: p1 }); if (!isPt(p2)) return;
    const O = {}, make = (q) => dimOpt({ type: 'dim', dt: 'aligned', p1: G.copy(p1), p2: G.copy(p2), p3: G.copy(q) }, O);
    const q = yield* dimSpot('Vị trí đường kích thước', make, O); if (!isPt(q)) return;
    const d = make(q); cad.commit('DIMALIGNED', () => cad.doc.add(d)); cad.print('Kích thước = ' + G.fmt(E.dimValue(d), cad.doc.dimStyle.dimdec));
  });
  /** Cung / đường tròn tại điểm chọn của một đối tượng đơn: cung, đường tròn, đoạn cung của đa tuyến, elip hay spline tròn → {c, r, a1?, a2?} */
  function circOf(e, pt) {
    if (e.type === 'circle') return { c: e.c, r: e.r }; if (e.type === 'arc') return { c: e.c, r: e.r, a1: e.a1, a2: e.a2 };
    if (e.type === 'ellipse' || e.type === 'spline') return CAD.Curves.asCircle(e);
    if (e.type === 'pline' && e.pts.length > 1) { const i = plSegAt(e, pt); if (i < 0) return null; const a = e.pts[i], b = e.pts[(i + 1) % e.pts.length]; if (a.b && Math.abs(a.b) > 1e-9) { const A = G.bulgeArc(a, b, a.b); return { c: A.c, r: A.r, a1: A.a1, a2: A.a2 }; } }
    return null;
  }
  /** Lệnh đo chọn thẳng đối tượng trong khối: đối tượng con được chọn, hoặc chính đối tượng */
  const picked = (cad, r, ok) => { if (r.sub) return r.sub; if (r.e.type !== 'insert') return r.e; const n = CAD.Blocks.nearChild(r.e, r.pt, cad.doc, ok); return n ? n.x : null; };
  const pickIn = (ok) => ({ any: true, nest: ok, filter: (e) => e.type === 'insert' || NESTABLE.has(e.type) });
  const NESTABLE = new Set(['line', 'pline', 'arc', 'circle', 'ellipse', 'spline']);
  function* dimRD(cad, dt) {
    const ok = (x, p) => !!circOf(x, p); const r = yield ENT('Chọn cung hoặc đường tròn:', pickIn(ok)); if (!r) return;
    const x = picked(cad, r, ok), e = x && circOf(x, r.pt); if (!e) { cad.print('Đối tượng này không phải cung hay đường tròn.', 'err'); return; }
    const O = {}, make = (q) => dimOpt({ type: 'dim', dt, c: G.copy(e.c), r: e.r, tp: G.copy(q) }, O);
    const q = yield* dimSpot('Vị trí chữ kích thước', make, O); if (!isPt(q)) return;
    const d = make(q); cad.commit('DIM', () => cad.doc.add(d)); cad.print('Kích thước = ' + E.dimText(d, E.dimSt(cad.doc, d)));
  }
  def('DIMRADIUS', ['DRA'], 'Kích thước bán kính', function* (cad) { yield* dimRD(cad, 'radius'); });
  def('DIMDIAMETER', ['DDI'], 'Kích thước đường kính', function* (cad) { yield* dimRD(cad, 'diameter'); });
  /* ---------- DIMANGULAR: cạnh đoạn thẳng / đa tuyến / trong block, cung, đường tròn, hoặc 3 điểm ---------- */
  /** Cạnh dùng để đo góc tại điểm chọn: {seg:[p1,p2]} | {arc:{c,r,a1,a2}} | {circle:{c,r}} | null */
  function angEdge(e, pt) {
    if (e.type === 'line') return { seg: [e.p1, e.p2] };
    if (e.type === 'arc') return { arc: { c: e.c, r: e.r, a1: e.a1, a2: e.a2 } };
    if (e.type === 'circle') return { circle: { c: e.c, r: e.r } };
    if (e.type === 'pline' && e.pts.length > 1) {
      const i = plSegAt(e, pt); if (i < 0) return null; const n = e.pts.length, a = e.pts[i], b = e.pts[(i + 1) % n];
      if (a.b && Math.abs(a.b) > 1e-9) { const A = G.bulgeArc(a, b, a.b); return { arc: { c: A.c, r: A.r, a1: A.a1, a2: A.a2 } }; }
      return { seg: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }] };
    }
    const c = e.type === 'ellipse' || e.type === 'spline' ? CAD.Curves.asCircle(e) : null;
    return !c ? null : c.a1 == null ? { circle: c } : { arc: c };
  }
  def('DIMANGULAR', ['DAN'], 'Kích thước góc', function* (cad) {
    const ok = (x, p) => !!angEdge(x, p), okSeg = (x, p) => { const g = angEdge(x, p); return !!g && !!g.seg; };
    const edge = (r, f) => { const x = picked(cad, r, f); return x ? angEdge(x, r.pt) : null; };
    const r1 = yield ENT('Chọn cạnh, cung hoặc đường tròn (Enter = chỉ định đỉnh góc):', Object.assign(pickIn(ok), { keywords: ['Vertex'], def: 'Vertex' })); if (!r1) return;
    // mode 'lines': hai đường thẳng vô hạn (chọn 1 trong 4 góc theo vị trí đặt); 'rays': hai tia từ tâm (góc trong hoặc góc ngoài)
    let c, L1, L2, mode;
    if (r1 === 'Vertex') {
      c = yield P('Đỉnh góc:'); if (!isPt(c)) return;
      const a = yield P('Điểm trên cạnh thứ nhất:', { base: c }); if (!isPt(a)) return;
      const b = yield P('Điểm trên cạnh thứ hai:', { base: c, preview: (q) => [{ type: 'line', p1: c, p2: a }, { type: 'line', p1: c, p2: q }] }); if (!isPt(b)) return;
      if (G.dist(a, c) < 1e-9 || G.dist(b, c) < 1e-9) { cad.print('Điểm trùng đỉnh góc.', 'err'); return; }
      L1 = [c, a]; L2 = [c, b]; mode = 'rays';
    } else {
      const g1 = edge(r1, ok); if (!g1) { cad.print('Đối tượng này không có cạnh để đo góc.', 'err'); return; }
      if (g1.arc) { const A = g1.arc; c = A.c; L1 = [c, G.polar(c, A.a1, A.r)]; L2 = [c, G.polar(c, A.a2, A.r)]; mode = 'rays'; }
      else if (g1.circle) {
        c = g1.circle.c; const a = G.polar(c, G.ang(c, r1.pt), g1.circle.r);
        const b = yield P('Điểm thứ hai trên đường tròn:', { base: c }); if (!isPt(b) || G.dist(b, c) < 1e-9) return;
        L1 = [c, a]; L2 = [c, b]; mode = 'rays';
      } else {
        const r2 = yield ENT('Chọn cạnh thứ hai:', pickIn(okSeg)); if (!r2) return;
        const g2 = edge(r2, okSeg); if (!g2 || !g2.seg) { cad.print('Cạnh thứ hai phải là đoạn thẳng hoặc cạnh thẳng của đa tuyến / block.', 'err'); return; }
        L1 = g1.seg; L2 = g2.seg; mode = 'lines';
        const x = G.lineLine(L1[0], L1[1], L2[0], L2[1]); if (!x) { cad.print('Hai cạnh song song, không có góc.', 'err'); return; }
        c = x.pt;
      }
    }
    const far = (L) => (G.dist(c, L[0]) > G.dist(c, L[1]) ? L[0] : L[1]);
    const f1 = far(L1), f2 = far(L2); const b1 = G.ang(c, f1), b2 = G.ang(c, f2);
    const O = {}, make = (q) => {
      const r = Math.max(G.dist(c, q), 1e-6); const am = G.ang(c, q);
      const cands = mode === 'rays' ? [[b1, b2], [b2, b1]]
        : [[b1, b2], [b2, b1], [b1 + Math.PI, b2], [b2, b1 + Math.PI], [b1, b2 + Math.PI], [b2 + Math.PI, b1], [b1 + Math.PI, b2 + Math.PI], [b2 + Math.PI, b1 + Math.PI]];
      let a1 = b1, a2 = b2;
      for (const [s0, e0] of cands) if ((mode === 'rays' || G.sweep(s0, e0) <= Math.PI + 1e-9) && G.angOnArc(G.normAng(am), G.normAng(s0), G.normAng(e0))) { a1 = s0; a2 = e0; break; }
      const onRay = (qq, a) => Math.abs(Math.sin(G.ang(c, qq) - a)) < 1e-6 && Math.cos(G.ang(c, qq) - a) > 0;
      const q1 = [f1, f2].find((p) => onRay(p, a1)) || null, q2 = [f1, f2].find((p) => p !== q1 && onRay(p, a2)) || null;
      return dimOpt({ type: 'dim', dt: 'angular', c: G.copy(c), r, a1: G.normAng(a1), a2: G.normAng(a2), q1: q1 && G.copy(q1), q2: q2 && G.copy(q2) }, O);
    };
    const q = yield* dimSpot('Vị trí cung kích thước', make, O); if (!isPt(q)) return;
    const d = make(q); cad.commit('DIMANGULAR', () => cad.doc.add(d)); cad.print('Góc = ' + E.dimText(d, E.dimSt(cad.doc, d)));
  });
  def('DIMSTYLE', ['D', 'DST', 'DDIM'], 'Thiết lập kiểu kích thước', function* (cad) { cad.ui.dimStyleDialog(); });
  def('-DIMSTYLE', [], 'Kiểu kích thước có tên (dòng lệnh)', function* (cad) {
    const Y = CAD.Syms; const { list, cur } = Y.dimList(cad.doc);
    const k = yield K(`Kiểu hiện hành: "${cur}". Tuỳ chọn`, ['Save', 'Restore', '?'], { def: 'Restore' }); if (!k) return;
    if (k === '?') { cad.print(list.map((x) => (x.n === cur ? '* ' : '  ') + x.n + `  (DIMSCALE ${x.p.dimscale}, DIMTXT ${x.p.dimtxt})`).join('\n')); return; }
    const s = yield T(k === 'Save' ? 'Tên kiểu mới (lưu biến hiện hành):' : 'Tên kiểu đặt hiện hành:'); if (!s || !String(s).trim()) return; const nm = String(s).trim();
    const ex = list.find((x) => x.n.toUpperCase() === nm.toUpperCase());
    if (k === 'Restore') { if (!ex) { cad.print(CAD.t('Không có kiểu kích thước') + ` "${nm}".`); return; } cad.commit('DIMSTYLE', () => Y.setDims(cad.doc, list, ex.n)); cad.print(CAD.t('Kiểu kích thước hiện hành') + `: ${ex.n}`); return; }
    const L2 = list.map((x) => (ex && x === ex ? { n: x.n, p: Object.assign({}, cad.doc.dimStyle) } : x)); if (!ex) L2.push({ n: nm, p: Object.assign({}, cad.doc.dimStyle) });
    const cn = list.find((x) => x.n === cur); if (cn && (!ex || ex !== cn)) { const o0 = (cad.doc.syms && cad.doc.syms.ds || []).find((x) => x.n === cur); if (o0) L2[L2.indexOf(cn)] = { n: cn.n, p: Object.assign({}, CAD.DEFAULT_DIMSTYLE, o0.p) }; } // kiểu cũ giữ biến đã lưu
    cad.commit('DIMSTYLE', () => Y.setDims(cad.doc, L2, ex ? ex.n : nm)); cad.print(CAD.t('Đã lưu kiểu kích thước') + ` ${ex ? ex.n : nm}.`);
  });

  /* Biến kích thước ghi đè riêng, chữ kích thước đặt tay */
  /** Đọc giá trị gõ vào của biến kích thước → { k, v } hoặc null */
  const dimVarOf = (doc, name, s) => {
    let k = String(name).trim().toLowerCase(); const t = String(s == null ? '' : s).trim(); if (!k.startsWith('dim')) k = 'dim' + k; if (k === 'dimtsz') return parseFloat(t.replace(',', '.')) > 0 ? { k: 'dimblk', v: 'tick', tsz: parseFloat(t.replace(',', '.')) } : { k: 'dimblk', v: 'closed' };
    if (k === 'dimblk') { const u = t.toUpperCase().replace(/^_/, ''); if (!u || u === '.' || u === 'CLOSED' || u === 'CLOSEDFILLED') return { k, v: 'closed' }; if (u === 'TICK' || u === 'OBLIQUE') return { k, v: 'tick' }; const a = E.Arrows.list.find((x) => x[0].toUpperCase() === '_' + u), b = doc.blocks[t.toUpperCase()]; return a ? { k, v: a[0] } : b ? { k, v: b.name || t } : null; }
    const d = E.DIMVARS[k]; if (!d) return null; if (d[1] === 2) return { k, v: t === '.' ? '' : t.includes('<>') ? t.split('<>')[1] : t }; if (/^(on|off)$/i.test(t) && d[1] === 1) return { k, v: /^on$/i.test(t) ? 1 : 0 };
    if (/^dim(tfill)?clr/.test(k)) { const u = t.toUpperCase(), c = u === 'BYBLOCK' ? 0 : u === 'BYLAYER' ? 256 : /^\d+$/.test(u) ? +u : CAD.parseColor ? CAD.parseColor(t) : null; return typeof c === 'number' && c >= 0 && c <= 256 ? { k, v: c } : null; }
    const v = parseFloat(t.replace(',', '.')); if (!isFinite(v) || (d[1] === 1 && (v !== Math.round(v) || v < 0)) || (d[1] === 0 && v < 0 && k !== 'dimgap' && k !== 'dimlfac') || (k === 'dimlfac' && !v) || (/^dims[ed]\d/.test(k) && v > 1) || (k === 'dimtfill' && v > 2) || ((k === 'dimtxt' || k === 'dimscale' || k === 'dimtfac') && v <= 0) || (k === 'dimjust' && v > 4) || (k === 'dimatfit' && v > 3) || (k === 'dimtmove' && v > 2) || (/dec$/.test(k) && v > 8)) return null; return { k, v };
  };
  CAD.dimVarOf = dimVarOf;
  def('DIMOVERRIDE', ['DOV', 'DIMOVER'], 'Ghi đè biến kích thước riêng cho từng kích thước', function* (cad) {
    const L = []; let clear = false;
    for (;;) {
      const s = yield T(L.length ? 'Biến kích thước tiếp theo (Enter = xong):' : 'Tên biến kích thước cần ghi đè, hoặc C = bỏ mọi ghi đè (? liệt kê):'); if (s == null || !String(s).trim()) break; const n = String(s).trim();
      if (n === '?') { cad.print(['dimblk', 'dimtsz', ...Object.keys(E.DIMVARS)].map((k) => k.toUpperCase()).sort().join(', ')); continue; }
      if (/^c(lear)?$/i.test(n) && !L.length) { clear = true; break; }
      const k = n.toLowerCase().replace(/^dim/, ''); if (k !== 'blk' && k !== 'tsz' && !E.DIMVARS['dim' + k]) { cad.print(CAD.t(`Không có biến kích thước "${n}".`), 'err'); continue; }
      const cur = E.dimVars({}, cad.doc.dimStyle)['dim' + k]; const v = yield T(CAD.t(`Giá trị mới cho DIM${k.toUpperCase()}`) + (cur != null && cur !== '' ? ` <${cur}>:` : ':')); if (v == null) continue;
      const q = dimVarOf(cad.doc, n, v); if (!q) { cad.print(CAD.t('Giá trị không hợp lệ.'), 'err'); continue; } L.push(q);
    }
    if (!L.length && !clear) return; const ids = editableIds(cad, (yield S('Chọn kích thước')) || []).filter((id) => cad.doc.get(id).type === 'dim'); if (!ids.length) { cad.print('Không có kích thước nào được chọn.', 'err'); return; }
    cad.commit('DIMOVERRIDE', () => { for (const id of ids) { const e = cad.doc.get(id); if (clear) E.clearDimVars(e); else for (const { k, v, tsz } of L) { E.setDimVar(cad.doc, e, k, v); if (tsz) E.setDimVar(cad.doc, e, 'dimtsz', tsz); } } });
    cad.print(CAD.t(clear ? `Đã bỏ biến ghi đè của ${ids.length} kích thước.` : `Đã ghi đè ${L.length} biến cho ${ids.length} kích thước.`));
  });
  /** Chữ về bên trái / phải khi nhìn theo chiều đọc: DIMJUST 1 hoặc 2 */
  const dimSide = (e, left) => { let first; if (e.dt === 'angular') first = Math.sin(e.a1 + G.sweep(e.a1, e.a2) / 2) > 1e-9; else { const u = E.dimDir(e), s = G.dot(G.sub(e.p2, e.p1), u) < 0 ? -1 : 1; first = s * (Math.abs(u.x) > 1e-6 ? u.x : u.y) > 0; } return first === left ? 1 : 2; };
  /** Bỏ chỗ đặt tay của chữ kích thước (góc riêng của chữ vẫn giữ) */
  const dimHome = (doc, e) => { E.dimOwn(doc, e); if (e.dt !== 'radius' && e.dt !== 'diameter') delete e.tp; };
  E.dimHome = dimHome;
  def('DIMTEDIT', ['DIMTED', 'DTED'], 'Dời chữ kích thước', function* (cad) {
    const r = yield ENT('Chọn kích thước:', { filter: (e) => e.type === 'dim' }); if (!r) return; const id = r.e.id, e0 = cad.doc.get(id); if (!e0 || !cad.doc.isEditable(e0)) return; const rad = e0.dt === 'radius' || e0.dt === 'diameter';
    const put = (x, q) => { delete x.bg; delete x.bsig; if (rad) x.tp = G.copy(q); else E.dimPlace(x, E.dimSt(cad.doc, x), q); return x; };
    const q = yield P('Vị trí mới của chữ', { nofar: true, keywords: rad ? ['Home', 'Angle'] : ['Left', 'Right', 'Center', 'Home', 'Angle'], preview: (c) => [put(E.clone(e0), c)] }); if (q == null) return;
    if (q === 'Angle') { const a = yield* askTa(e0.ta || 0); cad.commit('DIMTEDIT', () => E.setDimTa(cad.doc, cad.doc.get(id), a)); return; }
    cad.commit('DIMTEDIT', () => { const e = cad.doc.get(id); if (isPt(q)) { E.dimOwn(cad.doc, e); put(e, q); return; } dimHome(cad.doc, e); if (q === 'Home') delete e.ta; if (!rad) E.setDimVar(cad.doc, e, 'dimjust', q === 'Left' ? dimSide(e, true) : q === 'Right' ? dimSide(e, false) : q === 'Center' ? 0 : null); });
  });

  def('DIMEDIT', ['DED', 'DIMED'], 'Sửa chữ, làm nghiêng đường gióng của nhiều kích thước', function* (cad) {
    const k = yield K('Sửa kích thước', ['Home', 'New', 'Rotate', 'Oblique'], { def: 'Home' }); if (!k) return; let s = null, a = 0;
    if (k === 'New') { s = yield T('Nội dung (<> = giá trị đo):', { def: '<>' }); if (s == null) return; } else if (k === 'Rotate') a = yield* askTa(0); else if (k === 'Oblique') { a = yield N('Góc của đường gióng so với phương ngang, độ (0 = vuông góc như thường)', { def: 0 }); if (typeof a !== 'number') return; a = G.rad(a); }
    let ids = editableIds(cad, (yield S('Chọn kích thước')) || []).filter((id) => cad.doc.get(id).type === 'dim'); if (!ids.length) { cad.print('Không có kích thước nào được chọn.', 'err'); return; }
    if (k === 'Oblique') { // chỉ kích thước thẳng; góc trùng hướng đường kích thước thì không vẽ được
      const n0 = ids.length; ids = ids.filter((id) => { const e = cad.doc.get(id); if (e.dt !== 'linear' && e.dt !== 'aligned') return false; const u = E.dimDir(e); return !a || Math.abs(u.x * Math.sin(a) - u.y * Math.cos(a)) > 0.01; });
      if (ids.length < n0) cad.print(CAD.t(`Bỏ qua ${n0 - ids.length} kích thước không làm nghiêng được theo góc này.`), 'err'); if (!ids.length) return;
      cad.commit('DIMEDIT', () => { for (const id of ids) E.setDimOb(cad.doc, cad.doc.get(id), a); }); cad.print(CAD.t(`Đã làm nghiêng đường gióng của ${ids.length} kích thước.`)); return;
    }
    cad.commit('DIMEDIT', () => { for (const id of ids) { const e = cad.doc.get(id); if (k === 'Rotate') E.setDimTa(cad.doc, e, a); else if (k === 'Home') { dimHome(cad.doc, e); delete e.ta; } else { E.dimOwn(cad.doc, e); const t = String(s).trim(); e.txt = t === '<>' ? '' : t; } } });
    cad.print(CAD.t(`Đã sửa chữ của ${ids.length} kích thước.`));
  });

  /* ================= KIỂU CHỮ, NHÓM ================= */
  def('STYLE', ['ST', 'DDSTYLE'], 'Kiểu chữ', function* (cad) { if (cad.ui && cad.ui.textStyleDialog) cad.ui.textStyleDialog(); else yield* CAD.Commands.COMMANDS['-STYLE'].fn(cad); });
  def('-STYLE', [], 'Tạo/sửa kiểu chữ (dòng lệnh)', function* (cad) {
    const Y = CAD.Syms; const L = Y.textList(cad.doc).map((t) => Object.assign({}, t));
    const s = yield T(`Tên kiểu chữ (hiện hành "${Y.curText(cad.doc).n}", ? liệt kê):`, { def: Y.curText(cad.doc).n }); if (s == null) return; const nm = String(s).trim(); if (!nm) return;
    if (nm === '?') { cad.print(L.map((t) => `${t.n}: ${t.fam ? t.fam.n + ' ' : ''}${t.f || ''}${t.b ? ',' + t.b : ''}  h=${t.h || 0}  wf=${t.wf || 1}  ${t.ob ? 'obl=' + t.ob : ''}${(t.gen || 0) & 2 ? '  ' + CAD.t('soi gương') : ''}${(t.gen || 0) & 4 ? '  ' + CAD.t('lộn ngược') : ''}${(t.fl || 0) & 4 ? '  ' + CAD.t('viết dọc') : ''}`).join('\n')); return; }
    let t = L.find((x) => x.n.toUpperCase() === nm.toUpperCase()); const isNew = !t; if (!t) { t = { n: nm, f: 'arial.ttf', b: '', h: 0, wf: 1, ob: 0, fl: 0, gen: 0 }; L.push(t); }
    const Fo = CAD.Fonts, was = (Fo.famOf(t) && t.fam && !t.fam.b && !t.fam.i ? t.fam.n : t.f || 'arial.ttf') + (t.b ? ',' + t.b : '');
    for (;;) {
      const f = yield T('Tên phông hoặc tệp phông (.ttf, .shx; thêm phông lớn sau dấu phẩy; ? liệt kê):', { def: was }); if (f == null) return; const s = String(f).trim(); if (!s || s === was) break;
      if (s === '?') { cad.print(CAD.t('Phông TrueType') + ': ' + Fo.families().map((x) => x.n).join(', ')); if (Fo.shxList().length) cad.print(CAD.t('Phông nét SHX') + ': ' + Fo.shxList().map((x) => x.f).join(', ')); continue; }
      if (!Fo.setFont(t, s)) cad.print(CAD.t('Máy không có phông này, chữ vẽ bằng phông thay thế') + `: ${s}`, 'err'); break;
    }
    const hh = yield N('Chiều cao (0 = hỏi khi viết):', { def: +t.h || 0 }); if (typeof hh !== 'number' || hh < 0) return; t.h = hh;
    const wf = yield N('Hệ số rộng:', { def: +t.wf || 1 }); if (typeof wf !== 'number' || wf <= 0) return; t.wf = wf;
    const ob = yield N('Góc nghiêng (độ):', { def: +t.ob || 0 }); if (typeof ob !== 'number' || Math.abs(ob) >= 85) return; t.ob = ob;
    let g = t.gen || 0; for (const [b, q] of [[2, 'Chữ soi gương?'], [4, 'Chữ lộn ngược?']]) { const r = yield K(q, ['Yes', 'No'], { def: g & b ? 'Yes' : 'No' }); if (!r) return; g = r === 'Yes' ? g | b : g & ~b; } t.gen = g;
    if (CAD.SHX && CAD.SHX.canVert(t) !== false) { const r = yield K('Chữ viết dọc?', ['Yes', 'No'], { def: (t.fl || 0) & 4 ? 'Yes' : 'No' }); if (!r) return; t.fl = r === 'Yes' ? (t.fl || 0) | 4 : (t.fl || 0) & ~4; } else t.fl = (t.fl || 0) & ~4; // phông không có hướng dọc: như AutoCAD, không hỏi
    cad.commit('STYLE', () => Y.setTexts(cad.doc, L, t.n)); cad.print((isNew ? CAD.t('Đã tạo kiểu chữ') : CAD.t('Đã sửa kiểu chữ')) + ` "${t.n}" — ` + CAD.t('đang hiện hành.'));
  });
  def('GROUP', ['G', 'GROUPS'], 'Nhóm đối tượng', function* (cad) {
    const Y = CAD.Syms; Y.prune(cad.doc);
    const ids = yield S('Chọn đối tượng cho nhóm', { keywords: ['List', 'Name'] }); if (ids == null) return;
    if (ids === 'List') { const G2 = Y.groups(cad.doc); cad.print(G2.length ? G2.map((g) => `${g.un ? '(' + CAD.t('không tên') + ')' : g.n}: ${g.ids.length} ${CAD.t('đối tượng')}${g.d ? ' — ' + g.d : ''}${g.sel === false ? ' [' + CAD.t('không chọn theo nhóm') + ']' : ''}`).join('\n') : CAD.t('Bản vẽ chưa có nhóm.')); return; }
    let name = '';
    let sel = ids;
    if (ids === 'Name') {
      const s0 = yield T('Tên nhóm:'); if (!s0 || !String(s0).trim()) return; name = String(s0).trim();
      sel = yield S('Chọn đối tượng cho nhóm'); if (!Array.isArray(sel)) return;
    } else {
      const s0 = yield T('Tên nhóm (Enter = nhóm không tên):', { def: '' }); if (s0 == null) return; name = String(s0).trim();
    }
    sel = sel.filter((id) => cad.doc.get(id)); if (!sel.length) { cad.print(CAD.t('Chưa chọn đối tượng nào.')); return; }
    if (name && Y.groupOf(cad.doc, name)) { // đã có: thêm đối tượng vào nhóm
      cad.commit('GROUP', () => { const g = Y.groupOf(cad.doc, name); g.ids = [...new Set([...g.ids, ...sel])]; });
      cad.print(CAD.t('Đã thêm vào nhóm') + ` "${name}" (${Y.groupOf(cad.doc, name).ids.length}).`); return;
    }
    let g; cad.commit('GROUP', () => { g = Y.addGroup(cad.doc, name, sel); });
    cad.print((name ? CAD.t('Đã tạo nhóm') + ` "${name}"` : CAD.t('Đã tạo nhóm không tên')) + ` — ${g.ids.length} ${CAD.t('đối tượng')}.`);
  });
  def('UNGROUP', ['UG'], 'Rã nhóm', function* (cad) {
    const Y = CAD.Syms; Y.prune(cad.doc);
    const ids = yield S('Chọn đối tượng thuộc nhóm cần rã'); if (!Array.isArray(ids) || !ids.length) return;
    const gs = Y.groups(cad.doc).filter((g) => g.ids.some((i) => ids.includes(i))); if (!gs.length) { cad.print(CAD.t('Đối tượng đã chọn không thuộc nhóm nào.')); return; }
    cad.commit('UNGROUP', () => { for (const g of gs) Y.removeGroup(cad.doc, g); });
    cad.print(CAD.t('Đã rã') + ` ${gs.length} ${CAD.t('nhóm')}.`);
  });
  def('PICKSTYLE', ['GROUPSEL'], 'Bật/tắt chọn theo nhóm', function* (cad) {
    const k = yield K(`Chọn theo nhóm đang ${cad.pickGroup === false ? 'TẮT' : 'BẬT'}. Đặt`, ['On', 'Off'], { def: cad.pickGroup === false ? 'On' : 'Off' }); if (!k) return;
    cad.pickGroup = k === 'On'; if (cad.saveSettings) cad.saveSettings(); cad.print(CAD.t('Chọn theo nhóm') + ': ' + (cad.pickGroup ? 'BẬT' : 'TẮT'));
  });

  /* ================= HIỆU CHỈNH ================= */
  def('ERASE', ['E', 'DEL'], 'Xoá đối tượng', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    cad.commit('ERASE', () => cad.doc.remove(ids)); cad.print(`Đã xoá ${ids.length} đối tượng.`);
  });

  /** Chép các đối tượng ids theo phép biến hình m, kèm ràng buộc giữa chúng (như AutoCAD) */
  const copyEnts = (d, ids, m) => { const to = new Map(); for (const id of ids) { const e = d.get(id); if (!e) continue; const c = E.mirror(E.clone(e), m, d); delete c.id; d.add(c, true); to.set(id, c.id); } CAD.Hatch.remapAssoc([...to.values()].map((id) => d.get(id)), to, 'id', d); CAD.Cons.copy(d, to, m); return to; };
  function* xform(cad, name, copyDefault) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    const apply = (m) => {
      if (copyDefault) copyEnts(cad.doc, ids, m); else for (const id of ids) { const e = cad.doc.get(id); if (e) E.transform(e, m); }
      cad.doc.emit('change');
    };
    const base = yield P('Chỉ định điểm gốc', { keywords: ['Displacement'] }); if (base == null) return;
    if (base === 'Displacement') {
      const d = yield P('Nhập độ dời <x,y>:', { absolute: true }); if (!isPt(d)) return; const o = uOrg(cad);
      cad.commit(name, () => apply(M.translate(d.x - o.x, d.y - o.y))); return;
    }
    for (;;) {
      const p = yield P('Chỉ định điểm thứ hai', { base, preview: previewXf(cad, ids, (c) => M.translate(c.x - base.x, c.y - base.y)) });
      if (!isPt(p)) return;
      cad.commit(name, () => apply(M.translate(p.x - base.x, p.y - base.y)));
      if (!copyDefault) return;
    }
  }
  def('MOVE', ['M'], 'Di chuyển', function* (cad) { yield* xform(cad, 'MOVE', false); });
  def('COPY', ['CO', 'CP'], 'Sao chép', function* (cad) { yield* xform(cad, 'COPY', true); });

  def('ROTATE', ['RO'], 'Xoay', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    const base = yield P('Chỉ định tâm xoay:'); if (!isPt(base)) return;
    let copy = false; let ref = 0;
    for (;;) {
      const a = yield A('Góc xoay', { base, rel: true, keywords: ['Copy', 'Reference'], preview: previewXf(cad, ids, (c) => M.rotate(base, G.ang(base, c) - ref - UC.cur(cad.doc).a)) });
      if (a === 'Copy') { copy = true; cad.print('Xoay một bản sao.'); continue; }
      if (a === 'Reference') { const r = yield A('Góc tham chiếu:', { base, rel: true }); if (typeof r !== 'number') return; ref = G.rad(r); continue; }
      if (typeof a !== 'number') return;
      const m = M.rotate(base, G.rad(a) - ref);
      cad.commit('ROTATE', () => { if (copy) copyEnts(cad.doc, ids, m); else for (const id of ids) E.transform(cad.doc.get(id), m); cad.doc.emit('change'); });
      return;
    }
  });

  def('SCALE', ['SC'], 'Thay đổi tỉ lệ', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    const base = yield P('Chỉ định điểm gốc:'); if (!isPt(base)) return;
    let copy = false; let refLen = 1;
    for (;;) {
      const k = yield D('Hệ số tỉ lệ', { base, keywords: ['Copy', 'Reference'], preview: previewXf(cad, ids, (c) => { const f = G.dist(base, c) / refLen; return f > 1e-9 ? M.scale(base, f) : null; }) });
      if (k === 'Copy') { copy = true; continue; }
      if (k === 'Reference') {
        const r = yield D('Chiều dài tham chiếu:', { base, def: 1 }); if (typeof r !== 'number' || r <= 0) return;
        const n = yield D('Chiều dài mới:', { base }); if (typeof n !== 'number' || n <= 0) return;
        const m = M.scale(base, n / r);
        cad.commit('SCALE', () => { if (copy) copyEnts(cad.doc, ids, m); else for (const id of ids) E.transform(cad.doc.get(id), m); cad.doc.emit('change'); });
        return;
      }
      if (typeof k !== 'number' || k <= 0) return;
      const f = k / refLen; const m = M.scale(base, f);
      cad.commit('SCALE', () => { if (copy) copyEnts(cad.doc, ids, m); else for (const id of ids) E.transform(cad.doc.get(id), m); cad.doc.emit('change'); });
      return;
    }
  }, { distIsFactor: true });

  def('MIRROR', ['MI'], 'Đối xứng gương', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    const a = yield P('Điểm thứ nhất của trục đối xứng:'); if (!isPt(a)) return;
    const b = yield P('Điểm thứ hai của trục đối xứng:', { base: a, preview: previewXf(cad, ids, (c) => G.eq(a, c) ? null : M.mirror(a, c)) }); if (!isPt(b) || G.eq(a, b)) return;
    const er = yield K('Xoá đối tượng nguồn?', ['Yes', 'No'], { def: 'No' }); if (!er) return;
    const m = M.mirror(a, b);
    cad.commit('MIRROR', () => {
      copyEnts(cad.doc, ids, m);
      if (er === 'Yes') cad.doc.remove(ids); else cad.doc.emit('change');
    });
  });

  /* ---------- OFFSET ---------- */
  def('OFFSET', ['O'], 'Tạo đối tượng song song', function* (cad) {
    let d = yield D('Khoảng cách offset', { keywords: ['Through'], def: vars.offsetD });
    const through = d === 'Through'; if (!through && (typeof d !== 'number' || d <= 0)) return; if (!through) vars.offsetD = d;
    for (;;) {
      const r = yield ENT('Chọn đối tượng cần offset (Enter để thoát):', { filter: (e) => ['line', 'circle', 'arc', 'pline', 'ellipse', 'spline'].includes(e.type) }); if (!r) return;
      const side = yield P(through ? 'Chỉ định điểm đi qua:' : 'Chỉ định phía cần offset:', {
        preview: (c) => { let dd = d; if (through) dd = E.hitDist(r.e, c); return E.offsetAll(r.e, dd, c).map(ghost); },
      });
      if (!isPt(side)) return;
      const dd = through ? E.hitDist(r.e, side) : d; const os = E.offsetAll(r.e, dd, side);
      if (os.length) { os.forEach((o) => { delete o.id; }); cad.commit('OFFSET', () => { os.forEach((o, i) => cad.doc.add(o, i < os.length - 1)); }); } else cad.print(CAD.Offset.ready() ? 'Không thể offset đối tượng này với khoảng cách đó.' : 'Phần tính bằng Rust (WebAssembly) chưa nạp được: không offset được đa tuyến, elip, spline.');
    }
  });

  /* ---------- OVERKILL / PLOUTLINE ---------- */
  const okOpt = Object.assign({}, CAD.Overkill.DEF, { ignore: [] });
  let okLoaded = false;
  /** Thiết lập OVERKILL dùng chung cho hộp thoại và dòng lệnh, nhớ giữa các lần mở phần mềm */
  function okLoad() { if (okLoaded) return; okLoaded = true; try { const s = JSON.parse(localStorage.getItem('cadiqq.overkill')), D0 = CAD.Overkill.DEF; if (s) for (const k in D0) if (typeof s[k] === typeof D0[k] && (k !== 'ignore' || Array.isArray(s[k]))) okOpt[k] = k === 'ignore' ? s[k].filter((x) => CAD.Overkill.PROPS[x]) : s[k]; if (!(okOpt.tol >= 0)) okOpt.tol = D0.tol; } catch (e) { /* chưa lưu */ } }
  function okSave() { try { localStorage.setItem('cadiqq.overkill', JSON.stringify(okOpt)); } catch (e) { /* không lưu được */ } }
  /** Chạy OVERKILL trên các đối tượng ids theo thiết lập okOpt */
  function overkillRun(cad, ids) {
    if (cad.ui) okSave();
    if (!CAD.Overkill.ready()) { cad.print('Phần tính bằng Rust (WebAssembly) chưa nạp được: không chạy được OVERKILL.', 'err'); return; }
    const O = CAD.Overkill, o = okOpt, n0 = ids.length, d = cad.doc; let r = O.run(ids.map((id) => d.get(id)), o, d), dup = r.dup, over = r.over; if (!r.del.length && !r.set.length && !r.add.length) { cad.print('Không có đối tượng trùng hay chồng nhau.'); return; }
    let n1 = n0; cad.commit('OVERKILL', () => { for (let k = 0; ; k++) { const had = new Set(d.entities.map((e) => e.id)); O.apply(d, r); const neu = r.add.length ? d.entities.filter((e) => !had.has(e.id)).map((e) => e.id) : []; ids = [...ids.filter((id) => d.get(id)), ...neu]; if (k > 2 || ids.length > 30000) break; r = O.run(ids.map((id) => d.get(id)), o, d); if (!r.del.length && !r.set.length && !r.add.length) break; dup += r.dup; over += r.over; } n1 = ids.length; });
    cad.print(CAD.t(`Đã xoá ${dup} đối tượng trùng, gộp ${over} đoạn chồng hoặc nối tiếp: còn ${n1} trong ${n0} đối tượng.`), 'ok');
  }
  const okDesc = 'Xoá đối tượng trùng, gộp đoạn thẳng, cung, cung elip, spline chồng nhau hoặc nối tiếp, dọn đa tuyến';
  function* overkillCmd(cad, dlg) {
    if (cad.ui) okLoad();
    const O = CAD.Overkill, o = okOpt, all = (yield S()) || []; let ids = editableIds(cad, all); if (!ids.length) return; if (all.length > ids.length) cad.print(`Bỏ qua ${all.length - ids.length} đối tượng trên layer khoá.`);
    if (dlg && cad.ui && cad.ui.overkillDialog) { cad.ui.overkillDialog(ids, o, () => overkillRun(cad, ids.filter((id) => cad.doc.get(id)))); return; } const yn = (v) => CAD.t(v ? 'Có' : 'Không'), ask = function* (q, k) { const v = yield K(q, ['Yes', 'No'], { def: o[k] ? 'Yes' : 'No' }); if (v) o[k] = v === 'Yes'; };
    for (;;) {
      cad.print(CAD.t(`Dung sai ${o.tol}; bỏ qua khi so: ${o.ignore.length ? o.ignore.map((k) => k.toUpperCase()).join(', ') : CAD.t('không')}; dọn đa tuyến: ${yn(o.pl)}; gộp chồng một phần: ${yn(o.part)}; gộp nối tiếp: ${yn(o.end)}; giữ nguyên đa tuyến: ${yn(o.keep)}; giữ đối tượng đang liên kết: ${yn(o.assoc)}`));
      const k = yield K('Đổi thiết lập, hoặc Enter để chạy', ['Done', 'Ignore', 'tOlerance', 'Plines', 'parTial', 'Endtoend', 'Maintain', 'Associativity'], { def: 'Done' }); if (!k || k === 'Done') break;
      if (k === 'tOlerance') { const v = yield N('Dung sai', { def: o.tol }); if (typeof v === 'number') { if (v >= 0) o.tol = v; else cad.print('Dung sai không được âm.', 'err'); } }
      else if (k === 'Ignore') { const P = Object.keys(O.PROPS); for (;;) { const v = yield K('Bỏ qua thuộc tính nào khi so sánh (chọn lại để bật, tắt; Enter: xong)', ['None', 'All', ...P]); if (!v) break; o.ignore = v === 'None' ? [] : v === 'All' ? P : o.ignore.includes(v) ? o.ignore.filter((x) => x !== v) : [...o.ignore, v]; cad.print(CAD.t('Bỏ qua: ') + (o.ignore.map((x) => x.toUpperCase()).join(', ') || CAD.t('không'))); if (v === 'None' || v === 'All') break; } }
      else if (k === 'Plines') yield* ask('Dọn đa tuyến và xét từng cạnh của nó?', 'pl'); else if (k === 'parTial') yield* ask('Gộp các đoạn chồng nhau một phần?', 'part'); else if (k === 'Endtoend') yield* ask('Gộp các đoạn thẳng hàng nối tiếp nhau?', 'end'); else if (k === 'Maintain') yield* ask('Giữ nguyên đa tuyến, không cắt hay kéo dài?', 'keep'); else yield* ask('Giữ đối tượng đang được mặt cắt, ràng buộc liên kết?', 'assoc');
    }
    overkillRun(cad, ids);
  }
  def('OVERKILL', [], okDesc, function* (cad) { yield* overkillCmd(cad, true); });
  def('-OVERKILL', [], 'OVERKILL ở dòng lệnh', function* (cad) { yield* overkillCmd(cad, false); });
  def('PLOUTLINE', ['WPOUTLINE'], 'Đổi đa tuyến có bề rộng thành đường bao kín viền quanh phần tô', function* (cad) {
    const d = cad.doc, ids = editableIds(cad, (yield S()) || []).filter((id) => E.PW.has(d.get(id))); if (!ids.length) { cad.print('Cần chọn đa tuyến có bề rộng.', 'err'); return; }
    const k = yield K('Xoá đa tuyến gốc?', ['Yes', 'No'], { def: 'Yes' }); if (!k) return; const made = [], done = []; let bad = 0;
    for (const id of ids) { const e = d.get(id), r = CAD.WidePath.outline(e); if (!r || !r.loops.length || r.bad) { bad++; continue; } done.push(id); const pr = E.clone(e); for (const q of ['id', 'type', 'pts', 'closed', 'crv', 'ltgen']) delete pr[q]; for (const o of [...r.loops, ...r.thin]) made.push(Object.assign({}, pr, o)); }
    if (made.length) cad.commit('PLOUTLINE', () => { if (k === 'Yes') d.remove(done); for (const o of made) d.add(o, true); d.emit('change'); }); cad.print(CAD.t(`Đã đổi ${done.length} đa tuyến thành ${made.length} đường bao.`), 'ok'); if (bad) cad.print(`${bad} đa tuyến không dựng được đường bao, giữ nguyên.`, 'err');
  });

  /* ---------- LENGTHEN / DIVIDE / MEASURE ---------- */
  const lenOpt = { mode: 'DElta', d: 0, da: 0, p: 100, t: 1, ta: 90, ang: false };
  def('LENGTHEN', ['LEN'], 'Đổi độ dài của đoạn thẳng, cung, đa tuyến, cung elip, spline', function* (cad) {
    const W = CAD.Along, filter = (e) => W.TYPES.includes(e.type), KW = ['DElta', 'Percent', 'Total', 'DYnamic']; let k;
    for (;;) {
      k = yield ENT('Chọn đối tượng để xem độ dài, hoặc chọn cách đổi', { filter, keywords: KW, def: lenOpt.mode }); if (k == null) return; if (typeof k === 'string') break;
      const w = W.angleOf(k.e), L = G.fmt(E.length(k.e), cad.prec); cad.print(w == null ? CAD.t(`Độ dài hiện tại: ${L}`) : CAD.t(`Độ dài hiện tại: ${L}, góc ở tâm: ${G.fmt(G.deg(w), cad.prec)}°`));
    }
    lenOpt.mode = k; lenOpt.ang = false;
    if (k === 'DElta') {
      const v = yield N('Độ dài thêm vào (âm: bớt đi)', { keywords: ['Angle'], def: lenOpt.d }); if (v === 'Angle') { const a = yield N('Góc thêm vào, độ (âm: bớt đi)', { def: lenOpt.da }); if (typeof a !== 'number') return; lenOpt.da = a; lenOpt.ang = true; } else if (typeof v === 'number') lenOpt.d = v; else return;
    } else if (k === 'Percent') { const v = yield N('Phần trăm so với độ dài hiện tại', { def: lenOpt.p }); if (typeof v !== 'number') return; if (!(v > 0)) { cad.print('Phải lớn hơn 0.', 'err'); return; } lenOpt.p = v; } else if (k === 'Total') {
      const v = yield N('Tổng độ dài', { keywords: ['Angle'], def: lenOpt.t }); if (v === 'Angle') { const a = yield N('Tổng góc ở tâm, độ', { def: lenOpt.ta }); if (typeof a !== 'number') return; if (!(a > 0 && a < 360)) { cad.print('Góc phải lớn hơn 0 và nhỏ hơn 360°.', 'err'); return; } lenOpt.ta = a; lenOpt.ang = true; } else if (typeof v === 'number') { if (!(v > 0)) { cad.print('Phải lớn hơn 0.', 'err'); return; } lenOpt.t = v; } else return;
    }
    let n = 0; const put = (e, r) => { cad.commit('LENGTHEN', () => { if (cad.doc.touch) cad.doc.touch(e); for (const q of Object.keys(e)) if (!(q in r)) delete e[q]; const id = e.id; Object.assign(e, r, { id }); cad.doc.emit('change'); }); n++; };
    for (;;) {
      const r = yield ENT('Chọn đối tượng cần đổi, gần đầu thay đổi (Enter để thoát)', { filter, keywords: n ? ['Undo'] : [] }); if (!r) return; if (r === 'Undo') { cad.undo(); n--; continue; }
      const e = r.e; if (!W.open(e)) { cad.print('Không đổi được độ dài của đối tượng kín.', 'err'); continue; } const end = W.atEnd(e, r.pt), L = E.length(e), w = W.angleOf(e); let o = null;
      if (k === 'DYnamic') { const at = (c) => { const l = W.dynLength(e, end, c); return l == null ? null : W.toLength(e, end, l); }, p = yield P('Vị trí mới của đầu mút', { base: W.ends(e)[end ? 1 : 0], preview: (c) => { const x = at(c); return x ? [ghost(x)] : []; } }); if (!isPt(p)) continue; o = at(p); } else if (lenOpt.ang) {
        if (w == null) { cad.print('Chỉ đổi theo góc được với cung và cung elip.', 'err'); continue; } o = W.withAngle(e, end, k === 'DElta' ? w + G.rad(lenOpt.da) : G.rad(lenOpt.ta));
      } else o = W.toLength(e, end, k === 'DElta' ? L + lenOpt.d : k === 'Percent' ? L * lenOpt.p / 100 : lenOpt.t);
      if (!o) { cad.print('Không đổi được: độ dài mới phải lớn hơn 0, cung phải ngắn hơn một vòng.', 'err'); continue; } put(e, o);
    }
  });
  /** Đặt điểm hoặc khối tại các vị trí chia; các điểm mới thành tập chọn trước */
  function* alongPut(cad, name, ask, fn) {
    const W = CAD.Along, r = yield ENT(name === 'DIVIDE' ? 'Chọn đối tượng cần chia' : 'Chọn đối tượng cần chia theo độ dài, gần đầu bắt đầu', { filter: (e) => W.TYPES.includes(e.type) }); if (!r) return; let blk = null, turn = true, v;
    for (;;) {
      v = yield ask(!blk); if (v !== 'Block') break;
      const n = yield T('Tên khối cần chèn:', { def: vars.lastBlock }); if (n == null) return; const q = String(n).trim(); if (!cad.doc.blocks[q.toUpperCase()] && CAD.Blocks.LIBRARY[q.toUpperCase()]) CAD.Blocks.fromLibrary(cad.doc, q);
      const b = cad.doc.blocks[q.toUpperCase()]; if (!b || CAD.Xref.isDep(cad.doc, q)) { cad.print(`Không có khối "${q}". Gõ ? để xem danh sách.`, 'err'); continue; } blk = b.name || q; const a = yield K('Xoay khối theo hướng của đường?', ['Yes', 'No'], { def: 'Yes' }); if (!a) return; turn = a === 'Yes';
    }
    if (typeof v !== 'number') return; const A = fn(r, v); if (typeof A === 'string') { cad.print(A, 'err'); return; } if (!A.length) { cad.print('Đối tượng ngắn hơn độ dài đã cho.', 'err'); return; }
    const uf = blk ? unitF(cad, blk) : 1; cad.commit(name, () => { for (const x of A) cad.doc.add(blk ? { type: 'insert', name: blk, p: G.copy(x.p), sx: uf, sy: uf, rot: turn ? G.normAng(x.a) : 0 } : { type: 'point', p: G.copy(x.p) }, true); cad.doc.emit('change'); }); cad.print(CAD.t(`Đã đặt ${A.length} ${blk ? CAD.t('khối') : CAD.t('điểm')}.`), 'ok');
  }
  def('DIVIDE', ['DIV'], 'Chia đối tượng thành các phần bằng nhau bằng điểm hoặc khối', function* (cad) {
    yield* alongPut(cad, 'DIVIDE', (b) => N('Số phần', { keywords: b ? ['Block'] : [] }), (r, v) => (Number.isInteger(v) && v >= 2 && v <= CAD.Along.MAX ? CAD.Along.divide(r.e, v) : 'Số phần phải là số nguyên từ 2 đến 32767.'));
  });
  def('MEASURE', ['ME'], 'Đặt điểm hoặc khối cách đều một độ dài dọc theo đối tượng', function* (cad) {
    yield* alongPut(cad, 'MEASURE', (b) => D('Độ dài mỗi đoạn', { keywords: b ? ['Block'] : [] }), (r, v) => (v > 0 ? CAD.Along.measure(r.e, v, r.pt) || 'Quá nhiều điểm (tối đa 32767): hãy tăng độ dài mỗi đoạn.' : 'Phải lớn hơn 0.'));
  });

  /* ---------- TRIM / EXTEND ---------- */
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
  CAD.PlCut = { plineCutter, trimPline, breakPline };
  const piece = (e, o) => Object.assign(E.clone(e), { id: undefined }, o);
  /** Tính giao điểm của e với các cạnh cắt một lần; hàm trả về nhận điểm chọn → { key: đoạn đang chỉ, rest(): các mảnh còn lại, cut(): phần bị bỏ } | null (không cắt được).
      Lệnh TRIM và hình xem trước khi rê chuột cùng dùng hàm này; không sửa bản vẽ */
  function* trimmer(cad, e, edges, imp) {
    if (e.type === 'pline') return yield* plineTrimmer(cad, e, edges, imp);
    const pts = yield* cutPoints(cad, e, edges, imp);
    if (CAD.Curves.isCurve(e)) return CAD.Curves.trimmer(e, pts);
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
  /** Gom các line/arc liền nhau thành đa tuyến (giữ thứ tự) */
  function joinToPline(list, props) {
    const pts = [];
    list.forEach((s, i) => {
      let a, b, bulge = 0;
      if (s.type === 'line') { a = s.p1; b = s.p2; }
      else { a = G.polar(s.c, s.a1, s.r); b = G.polar(s.c, s.a2, s.r); bulge = Math.tan(G.sweep(s.a1, s.a2) / 4); }
      // giữ hướng liên tục
      let w = s._w; if (pts.length && !G.eq(pts[pts.length - 1], a, 1e-6) && G.eq(pts[pts.length - 1], b, 1e-6)) { const t = a; a = b; b = t; bulge = -bulge; if (w) w = [w[1], w[0]]; }
      if (!pts.length || !G.eq(pts[pts.length - 1], a, 1e-6)) pts.push({ x: a.x, y: a.y, b: 0 });
      pts[pts.length - 1].b = bulge; if (w) E.PW.set(pts[pts.length - 1], w[0], w[1]); pts.push({ x: b.x, y: b.y, b: 0 });
    });
    return { type: 'pline', pts, closed: false, layer: props.layer, color: props.color, lt: props.lt, lw: props.lw, ...E.trp(props) };
  }
  CAD.joinToPline = joinToPline;

  /* EDGEMODE như AutoCAD: 1 thì cạnh cắt, cạnh biên được coi như kéo dài ngầm tới chỗ giao. Thiết lập của phần mềm, không theo bản vẽ */
  const edgeMode = () => (vars.edgeMode ? 1 : 0);
  const loadEdge = (cad) => { if (vars.edgeMode != null || !cad.ui) return; vars.edgeMode = 0; try { vars.edgeMode = localStorage.getItem('cadiqq.edgemode') === '1' ? 1 : 0; } catch (e) { /* chưa lưu */ } }, setEdge = (cad, v) => { vars.edgeMode = v; try { if (cad.ui) localStorage.setItem('cadiqq.edgemode', String(v)); } catch (e) { /* không lưu được */ } };
  function* askEdge(cad) { const k = yield K('Coi cạnh cắt, cạnh biên như kéo dài tới chỗ giao?', ['Extend', 'No extend'], { def: edgeMode() ? 'Extend' : 'No extend' }); if (k) setEdge(cad, k === 'Extend' ? 1 : 0); }
  function* askEdges(cad, q) { const ids = (yield S(q)) || []; return ids.length ? new Set(ids) : null; }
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
  def('EDGEMODE', [], 'Cạnh cắt, cạnh biên của TRIM, EXTEND: 0 đúng hình, 1 kéo dài ngầm tới chỗ giao', function* (cad) { loadEdge(cad); const v = yield N('EDGEMODE', { def: edgeMode() }); if (v === 0 || v === 1) setEdge(cad, v); else if (v != null) cad.print('Chỉ nhận 0 hoặc 1.', 'err'); });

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
  CAD.extendTo = (...a) => all(extendTo(...a));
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
  /** Kéo dài đầu gần điểm chọn của r.e tới biên gần nhất; only: các cạnh biên đã chọn (null: mọi đối tượng) */
  function extendPick(cad, r, only) {
    const p = all(extendPlan(cad, r.e, nearEnd(r.e, r.pt), only)); if (!p) { cad.print('Đối tượng không giao với biên nào khi kéo dài.'); return false; }
    cad.commit('EXTEND', () => { p.apply(); cad.doc.emit('change'); }); return true;
  }
  /** Xem trước khi rê chuột: hàm nhận { e, pt, shift, ms } → { cut | add: đối tượng tạm } | null (bấm cũng không có gì) | undefined (hết ms mà chưa tính xong: gọi lại để tính tiếp).
      Tính bằng đúng trimJob, extendPlan của lúc bấm. Giao điểm, kết quả từng chỗ cắt được nhớ theo đối tượng: còn ở cùng chỗ thì trả lại đúng hình cũ. Bản vẽ hoặc chế độ đổi thì tính lại */
  function trimHover(cad, trim, only) {
    let k0 = '', mem = null, st = null;
    const slice = (S, end) => { while (!S.done) { const r = S.gen.next(); if (r.done) { S.done = true; S.val = r.value; S.gen = null; } else if (performance.now() > end) return false; } return true; };
    return ({ e, pt, shift, ms }) => {
      const d = cad.doc, t = trim !== !!shift, k = [d.rev, d.space, d.vpId, edgeMode()].join('|'), end = ms ? performance.now() + ms : Infinity;
      if (k !== k0) { k0 = k; mem = {}; st = new Map(); }
      const key = e.id + (t ? '' : nearEnd(e, pt) ? '>' : '<'); let S = st.get(key); if (!S) { if (st.size >= 40) st.delete(st.keys().next().value); st.set(key, S = { gen: t ? trimJob(cad, e, only, mem) : extendPlan(cad, e, nearEnd(e, pt), only, mem), seen: new Map() }); }
      if (!slice(S, end)) return undefined;
      const c = t ? S.val(pt) : S.val, id = c ? c.key || 'x' : 'none'; if (S.seen.has(id)) return S.seen.get(id);
      const x = t ? trimRest(c, only) && c.cut() : c && c.add(), r = x ? (t ? { cut: x } : { add: x }) : null; S.seen.set(id, r); return r;
    };
  }
  const canTrim = (e) => ['line', 'circle', 'arc', 'pline', 'ellipse', 'spline'].includes(e.type), canExtend = (e) => e.type === 'line' || e.type === 'arc' || (e.type === 'ellipse' && !CAD.Curves.eFull(e)) || (e.type === 'spline' && !CAD.Curves.sClosedGeom(e)) || (e.type === 'pline' && !e.closed && e.pts.length > 1);
  /** Cắt hoặc kéo dài mọi đối tượng tại những chỗ đường rào pts đi qua, trong một bước hoàn tác. Mỗi đầu đối tượng chỉ kéo dài một lần (số liệu đo từ AutoCAD 2027) */
  function fencePick(cad, pts, trim, only) {
    const d = cad.doc, CV = CAD.Curves, ok = trim ? canTrim : canExtend, hits = [], size = (e) => { const b = E.bbox(e, d); return Math.max(b.maxx - b.minx, b.maxy - b.miny, 1e-9); };
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], L = G.dist(a, b); if (!(L > 1e-12)) continue; const F = { k: 'L', a, b };
      for (const e of CAD.Spatial.query(d, d.entities, primBox(F), 1e-6)) {
        if (!d.isVisible(e) || !d.isEditable(e) || !ok(e)) continue; const got = [], tol = 1e-7 * size(e), ends = trim ? null : CV.endsOf(e);
        for (const Q of E.prims(e, d)) for (const x of E.primInt(F, Q)) { const p = CV.isCurve(e) ? CV.exact(e, F, x) : x; if (got.some((q) => G.dist(p, q) <= tol)) continue; got.push(p); hits.push({ id: e.id, p, s: i + G.dist(a, p) / L, end: ends ? +(G.dist(p, ends[1]) < G.dist(p, ends[0])) : 0 }); }
      }
    }
    if (!hits.length) { cad.print('Đường rào không đi qua đối tượng nào phù hợp.'); return; } hits.sort((x, y) => x.s - y.s);
    const quiet = Object.create(cad, { commit: { value: (l, f) => f() }, print: { value: () => {} } }), fam = new Map(), used = new Set(); let n = 0, ls = null;
    cad.commit(trim ? 'TRIM' : 'EXTEND', () => {
      ls = d.listeners; d.listeners = []; // chỉ báo giao diện một lần, sau khi xong cả lượt
      try {
        for (const h of hits) {
          if (!trim) { const k = h.id + '|' + h.end; if (used.has(k)) continue; used.add(k); }
          const ids = fam.get(h.id) || [h.id], e = ids.map((id) => d.get(id)).find((x) => x && (CV.isCurve(x) ? G.dist(CV.project(x, h.p), h.p) : E.hitDist(x, h.p, d)) <= 1e-6 * size(x)); if (!e) continue; // phần này đã bị cắt ở chỗ giao trước
          const n0 = d.nextId; d.touch(e); if ((trim ? trimPick : extendPick)(quiet, { e, pt: h.p }, only)) n++; if (d.get(e.id)) d.touch(d.get(e.id)); for (let k = n0; k < d.nextId; k++) if (d.get(k)) ids.push(k); fam.set(h.id, ids);
        }
      } finally { d.listeners = ls; }
    });
    if (!n) { d.cancelCheckpoint(); cad.print(trim ? 'Không có giao điểm để cắt.' : 'Đối tượng không giao với biên nào khi kéo dài.'); return; }
    cad.print(CAD.t(trim ? `Đã cắt ${n} chỗ.` : `Đã kéo dài ${n} đầu.`), 'ok');
  }
  const fenceGhost = (L) => (m) => [ghost({ type: 'pline', closed: false, pts: [...L, m].map((p) => ({ x: p.x, y: p.y, b: 0 })) }, true)];
  /** Hỏi các điểm của đường rào; Enter để xong */
  function* askFence() {
    const L = []; for (;;) { const p = yield P(L.length ? 'Điểm tiếp theo của đường rào (Enter: xong)' : 'Điểm đầu của đường rào', Object.assign({ nosnap: true }, L.length ? { keywords: ['Undo'], base: L[L.length - 1], preview: fenceGhost(L) } : {})); if (p === 'Undo') { L.pop(); continue; } if (!isPt(p)) return L.length > 1 ? L : null; L.push(p); }
  }
  /** Hỏi hai góc cửa sổ → đường rào chạy theo viền cửa sổ (theo hướng màn hình khi khung nhìn xoay) */
  function* askCross(cad) {
    const a = yield P('Góc thứ nhất của cửa sổ', { nosnap: true }); if (!isPt(a)) return null; const b = yield P('Góc đối diện', { rect: a, nosnap: true }); if (!isPt(b)) return null;
    const S = E.selWindow(a, b, cad.view && cad.view.rot, cad.doc), R = S.box, C = S.corners || [{ x: R.minx, y: R.miny }, { x: R.maxx, y: R.miny }, { x: R.maxx, y: R.maxy }, { x: R.minx, y: R.maxy }]; let i = 0; C.forEach((c, k) => { if (G.dist(c, a) < G.dist(C[i], a)) i = k; }); const v = 3 - i; return [i, v, (i + 2) % 4, (v + 2) % 4, i].map((k) => C[k]); // đi từ góc bấm đầu, cạnh đứng trước, như AutoCAD: thứ tự cắt ảnh hưởng kết quả
  }
  /** Vòng chọn chung của TRIM và EXTEND; giữ Shift khi bấm thì làm việc của lệnh kia với cùng các cạnh, như AutoCAD */
  function* trimExtend(cad, trim) {
    cad.print(trim ? 'Chế độ nhanh: tất cả đối tượng là cạnh cắt. Chọn phần cần xoá.' : 'Chế độ nhanh: tất cả đối tượng là biên. Chọn gần đầu cần kéo dài.'); let only = null; loadEdge(cad); if (edgeMode()) cad.print('Edge = Extend: tính cả phần kéo dài của cạnh.');
    const kE = trim ? 'cuTting edges' : 'Boundary edges', q = trim ? 'Chọn đối tượng cần cắt, giữ Shift để kéo dài (Enter để thoát)' : 'Chọn đối tượng cần kéo dài, giữ Shift để cắt (Enter để thoát)';
    for (;;) {
      const r = yield ENT(q, { keywords: [kE, 'Fence', 'Crossing', 'Edge', 'Undo'], blank: true, filter: trim ? canTrim : canExtend, swap: { filter: trim ? canExtend : canTrim, tip: trim ? 'EXTEND' : 'TRIM' }, hover: trimHover(cad, trim, only) });
      if (!r) return; if (r === 'Undo') { cad.undo(); continue; } if (r === 'Edge') { yield* askEdge(cad); continue; } if (r === kE) { only = yield* askEdges(cad, trim ? 'Chọn các cạnh cắt (Enter: mọi đối tượng)' : 'Chọn các cạnh biên (Enter: mọi đối tượng)'); continue; }
      if (r === 'Fence' || r === 'Crossing' || r.blank) { // bấm vào chỗ trống: đường rào hai điểm, như chế độ nhanh của AutoCAD
        let L; if (r.blank) { const b = yield P('Điểm thứ hai của đường rào', { base: r.blank, preview: fenceGhost([r.blank]), nosnap: true, drag: true }); L = isPt(b) ? [r.blank, b] : null; } else L = yield* (r === 'Fence' ? askFence() : askCross(cad));
        if (L) fencePick(cad, L, trim !== !!(r.shift || (cad.mouse && cad.mouse.shift)), only); continue;
      }
      (trim !== !!r.shift ? trimPick : extendPick)(cad, r, only);
    }
  }
  def('TRIM', ['TR'], 'Cắt xén (chế độ nhanh: mọi đối tượng là cạnh cắt)', function* (cad) { yield* trimExtend(cad, true); });
  def('EXTEND', ['EX'], 'Kéo dài tới cạnh biên', function* (cad) { yield* trimExtend(cad, false); });

  /* ---------- FILLET / CHAMFER ---------- */
  function corner(L1, pk1, L2, pk2) {
    const x = G.lineLine(L1.p1, L1.p2, L2.p1, L2.p2); if (!x) return null;
    const I = x.pt;
    const keep = (L, pk) => {
      const d = G.norm(G.sub(L.p2, L.p1)); const s = G.dot(G.sub(pk, I), d);
      const e1 = G.dot(G.sub(L.p1, I), d), e2 = G.dot(G.sub(L.p2, I), d);
      // đầu mút cùng phía với điểm chọn, xa I nhất
      const cands = [[L.p1, e1], [L.p2, e2]].filter(([, t]) => Math.sign(t) === Math.sign(s) || Math.abs(t) < 1e-9);
      const far = cands.length ? cands.reduce((a, b) => Math.abs(a[1]) > Math.abs(b[1]) ? a : b)[0] : (Math.abs(e1) > Math.abs(e2) ? L.p1 : L.p2);
      const u = Math.abs(s) > 1e-12 ? G.mul(d, Math.sign(s)) : G.norm(G.sub(far, I));
      return { far, u };
    };
    return { I, k1: keep(L1, pk1), k2: keep(L2, pk2) };
  }
  /* Cạnh thẳng được chọn: đoạn thẳng, hoặc một cạnh thẳng của đa tuyến (hình chữ nhật, đa giác…) */
  const plSegAt = (e, pt) => { // chỉ số cạnh gần điểm chọn nhất
    const n = e.pts.length, cnt = e.closed ? n : n - 1; let best = -1, bd = Infinity;
    for (let i = 0; i < cnt; i++) {
      const a = e.pts[i], b = e.pts[(i + 1) % n]; if (G.eq(a, b, 1e-12)) continue;
      let d;
      if (a.b && Math.abs(a.b) > 1e-9) { const A = G.bulgeArc(a, b, a.b); d = G.dist(pt, E.primClosest({ k: 'A', c: A.c, r: A.r, a1: A.a1, a2: A.a2 }, pt)); } else d = G.distToSeg(pt, a, b);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  function pickEdge(r) {
    if (!r || !r.e) return null;
    const e = r.e;
    if (e.type === 'line') return { e, p1: e.p1, p2: e.p2, pt: r.pt };
    if (CURVED[e.type]) return { e, pt: r.pt, curve: true };
    if (e.type !== 'pline') return null;
    const i = plSegAt(e, r.pt); if (i < 0) return null;
    const n = e.pts.length, a = e.pts[i], b = e.pts[(i + 1) % n];
    if (a.b && Math.abs(a.b) > 1e-9) { const A = G.bulgeArc(a, b, a.b); return { e, seg: i, arc: { type: 'arc', c: A.c, r: A.r, a1: A.a1, a2: A.a2 }, b: a.b, pt: r.pt }; }
    return { e, seg: i, p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y }, pt: r.pt };
  }
  const edgeFilter = (e) => e.type === 'line' || (e.type === 'pline' && e.pts.length > 1);
  const CURVED = { arc: 1, circle: 1, ellipse: 1, spline: 1 }, filletFilter = (e) => edgeFilter(e) || !!CURVED[e.type];
  /* Bo / vát trên đa tuyến, cạnh thẳng hoặc cong: tính bằng Rust (rust/glkern/src/plc.rs) */
  const PLC_ERR = [null, 'Hãy chọn hai cạnh khác nhau.', 'Hai cạnh của đa tuyến không kề nhau.', 'Hai cạnh nối trơn, không có góc.', 'Bán kính quá lớn so với cạnh.', 'Khoảng vát quá lớn so với cạnh.', null, 'Đỉnh ở đầu đa tuyến hở, không có góc.', 'Cạnh có độ dài bằng 0.', 'Hai cạnh không gặp nhau, không bo/vát được.'];
  const putPts = (L, P) => { L.push(P.length); for (const q of P) L.push(q.x, q.y, q.b || 0, ...E.PW.of(q)); return L; };
  const plcHead = (k, mode) => [k, mode === 'F' ? 0 : 1, vars.filletR, vars.chamferD1, vars.chamferD2];
  /** → { n, closed, first, pts } hoặc { err } (err null: bán kính, khoảng vát 0 nên góc đã nhọn sẵn) */
  function plc(L, ea, eb) {
    const R = CAD.Curves.kern(L, 'plc_run'); if (!R.length) throw new Error('WebAssembly: glkern'); if (!R[0]) return { err: PLC_ERR[R[1]] };
    const e = R[3] ? ea : eb, P = e.pts, z = e.zv && e.zv.length === P.length ? e.zv : null, pts = [], zv = [];
    for (let i = 4; i < R.length; i += 6) {
      const at = R[i], old = at >= 0 && Number.isInteger(at) ? P[at % P.length] : null; pts.push(E.PW.set({ ...old, x: R[i + 1], y: R[i + 2], b: R[i + 3] }, R[i + 4], R[i + 5]));
      if (z) { const k = Math.max(0, Math.floor(at)), a = z[k % z.length]; zv.push(at < 0 ? null : a + (z[(k + 1) % z.length] - a) * (at - k)); }
    }
    if (z) zv.forEach((v, i) => { if (v == null) { let k = 1; while (zv[i - k] == null && zv[i + k] == null) k++; zv[i] = zv[i - k] != null ? zv[i - k] : zv[i + k]; } }); // phần nối thêm: cao độ của đầu nối
    return { n: R[1], closed: !!R[2], first: !!R[3], pts, zv: z && zv };
  }
  function plPut(e, r) { delete e.crv; for (const p of r.pts) { delete p.ex; delete p.tn; } e.pts = r.pts; e.closed = r.closed; if (r.zv) e.zv = r.zv; }
  /** Đường (đoạn thẳng, cung, đa tuyến) đã chọn dưới dạng chuỗi đỉnh cho phép nối */
  function chain(L, ed) {
    const e = ed.e; if (e.type === 'pline') { L.push(1, e.closed ? 1 : 0, ed.seg, ed.pt.x, ed.pt.y); return putPts(L, e.pts); }
    L.push(0, 0, 0, ed.pt.x, ed.pt.y); if (e.type === 'line') return putPts(L, [e.p1, e.p2]); return putPts(L, [{ ...G.polar(e.c, e.a1, e.r), b: Math.tan(G.sweep(e.a1, e.a2) / 4) }, G.polar(e.c, e.a2, e.r)]);
  }
  /** Bo/vát cạnh đầu hoặc cạnh cuối của đa tuyến hở với đường tròn, elip, spline (không nối được thành đa tuyến): dời đầu cạnh tới T. far: đầu giữ lại */
  function setEdgeEnd(ed, far, T, b) {
    const e = ed.e, n = e.pts.length; if (e.closed) return false; const put = (i, k, v) => { delete e.crv; Object.assign(e.pts[i], { x: T.x, y: T.y }); if (b != null) e.pts[k].b = v; return true; };
    if (ed.seg === 0 && G.eq(far, e.pts[1], 1e-9)) return put(0, 0, b); if (ed.seg === n - 2 && G.eq(far, e.pts[n - 2], 1e-9)) return put(n - 1, n - 2, b); return false;
  }

  function* cornerCmd(cad, mode) {
    const F = mode === 'F'; const name = F ? 'FILLET' : 'CHAMFER';
    let multi = false;
    for (;;) {
      cad.print(F ? `Bán kính hiện tại = ${G.fmt(vars.filletR)}` : `Khoảng vát hiện tại: D1 = ${G.fmt(vars.chamferD1)}, D2 = ${G.fmt(vars.chamferD2)}`);
      const r1 = yield ENT(F ? 'Chọn đối tượng thứ nhất (đoạn thẳng, cạnh đa tuyến, cung, đường tròn, elip, spline)' : 'Chọn đối tượng thứ nhất để vát (đoạn thẳng, cạnh đa tuyến, cung, đường tròn, elip, spline)', { keywords: [F ? 'Radius' : 'Distance', 'Polyline', 'Multiple'], filter: filletFilter });
      if (r1 === 'Radius') { const r = yield D('Bán kính bo:', { def: vars.filletR }); if (typeof r === 'number' && r >= 0) vars.filletR = r; continue; }
      if (r1 === 'Distance') {
        const a = yield D('Khoảng vát thứ nhất:', { def: vars.chamferD1 }); if (typeof a !== 'number') return; vars.chamferD1 = a;
        const b = yield D('Khoảng vát thứ hai:', { def: a }); if (typeof b !== 'number') return; vars.chamferD2 = b; continue;
      }
      if (r1 === 'Multiple') { multi = true; cad.print('Chế độ nhiều góc: bấm Enter để kết thúc.'); continue; }
      if (r1 === 'Polyline') {
        const rp = yield ENT('Chọn đa tuyến:', { filter: (e) => e.type === 'pline' }); if (!rp || !rp.e) return;
        const o = plc(putPts([...plcHead(1, mode), rp.e.closed ? 1 : 0], rp.e.pts), rp.e), k = o.n || 0; if (k) cad.commit(name, () => { cad.doc.touch(rp.e); plPut(rp.e, o); cad.doc.emit('change'); });
        cad.print(F ? `Đã bo ${k} góc.` : `Đã vát ${k} góc.`); if (multi) continue; return;
      }
      if (!r1) return;
      const a = pickEdge(r1); if (!a) continue;
      const r2 = yield ENT('Chọn đối tượng thứ hai:', { filter: filletFilter }); if (!r2) return;
      const b = pickEdge(r2); if (!b) { if (multi) continue; return; }
      let msg = null;
      const pl = (o) => o.e.type === 'pline', path = (o) => pl(o) || o.e.type === 'line' || o.e.type === 'arc';
      if (a.e === b.e && pl(a)) { // hai cạnh của cùng một đa tuyến (vd. góc hình chữ nhật)
        const o = plc(putPts([...plcHead(2, mode), a.e.closed ? 1 : 0, a.seg, b.seg, a.pt.x, a.pt.y, b.pt.x, b.pt.y], a.e.pts), a.e);
        if (o.pts) cad.commit(name, () => { cad.doc.touch(a.e); plPut(a.e, o); cad.doc.emit('change'); }); else msg = o.err;
      } else if (a.e === b.e) msg = 'Hãy chọn hai đối tượng khác nhau.';
      else if ((pl(a) || pl(b)) && path(a) && path(b)) { // như AutoCAD: cả hai và cung bo thành một đa tuyến, phần bên kia chỗ bo bỏ đi
        const o = plc(chain(chain(plcHead(3, mode), a), b), a.e, b.e), [e, x] = o.first ? [a.e, b.e] : [b.e, a.e];
        if (o.pts) cad.commit(name, () => { cad.doc.touch(e); plPut(e, o); cad.doc.remove([x.id]); cad.doc.emit('change'); }); else msg = o.err;
      }
      else if (a.curve || b.curve) { // có đường cong: tìm cung tiếp xúc với cả hai
        const cv = (o) => (o.arc ? { e: o.arc, pt: o.pt } : o), f = F ? CAD.Curves.filletCurves(cv(a), cv(b), vars.filletR) : CAD.Curves.chamferCurves(cv(a), cv(b), vars.chamferD1, vars.chamferD2);
        const far = (ed, k) => (ed.arc ? G.polar(ed.arc.c, k.dir > 0 ? ed.arc.a2 : ed.arc.a1, ed.arc.r) : k.dir > 0 ? ed.p2 : ed.p1), put = (ed, k, T) => (pl(ed) ? setEdgeEnd(ed, G.copy(far(ed, k)), T, ed.arc && Math.sign(ed.b) * Math.tan((k.b - k.a) / 4)) : CAD.Curves.applyKeep(ed.e, k, T));
        if (!f) msg = F ? 'Không bo được với bán kính này.' : 'Hai đường không cắt nhau, không có góc để vát.'; else if (f === 'LONG') msg = 'Khoảng vát quá lớn so với cạnh.';
        else if (![[a, f.k1, f.T1], [b, f.k2, f.T2]].every(([ed, k, T]) => put({ ...ed, e: E.clone(ed.e) }, k, T))) msg = 'Với đa tuyến, chỉ bo/vát được cạnh đầu hoặc cạnh cuối của đa tuyến hở với đường tròn, elip, spline.';
        else cad.commit(name, () => { cad.doc.touch(a.e); cad.doc.touch(b.e); put(a, f.k1, f.T1); put(b, f.k2, f.T2); if (f.arc) cad.doc.add(Object.assign(mk.arc(f.arc.c, f.arc.r, f.arc.a1, f.arc.a2), { layer: a.e.layer }), true); if (!F && !G.eq(f.T1, f.T2)) cad.doc.add(Object.assign(mk.line(f.T1, f.T2), { layer: a.e.layer }), true); if (F ? !f.arc : G.eq(f.T1, f.T2)) CAD.Infer.joint(a.e.id, b.e.id, f.T1); cad.doc.emit('change'); });
      }
      else {
        const c = corner(a, a.pt, b, b.pt);
        if (!c) msg = F ? 'Hai đường song song, không thể bo.' : 'Hai đường song song.';
        else {
          let T1, T2, arc = null;
          if (F) {
            const R = vars.filletR;
            if (R <= 1e-12) { T1 = G.copy(c.I); T2 = G.copy(c.I); }
            else {
              const half = Math.acos(Math.max(-1, Math.min(1, G.dot(c.k1.u, c.k2.u)))) / 2;
              const t = R / Math.tan(half); T1 = G.add(c.I, G.mul(c.k1.u, t)); T2 = G.add(c.I, G.mul(c.k2.u, t));
              const bis = G.norm(G.add(c.k1.u, c.k2.u)); const C = G.add(c.I, G.mul(bis, R / Math.sin(half)));
              let a1 = G.ang(C, T1), a2 = G.ang(C, T2); if (G.sweep(a1, a2) > Math.PI) { const tt = a1; a1 = a2; a2 = tt; }
              arc = Object.assign(mk.arc(C, R, a1, a2), { layer: a.e.layer });
            }
          } else { T1 = G.add(c.I, G.mul(c.k1.u, vars.chamferD1)); T2 = G.add(c.I, G.mul(c.k2.u, vars.chamferD2)); }
          cad.commit(name, () => {
            for (const [ed, k, T] of [[a, c.k1, T1], [b, c.k2, T2]]) { ed.e.p1 = k.far; ed.e.p2 = T; }
            if (arc) cad.doc.add(arc, true);
            if (!F && !G.eq(T1, T2)) cad.doc.add(Object.assign(mk.line(T1, T2), { layer: a.e.layer }), true);
            if (!arc && G.eq(T1, T2)) CAD.Infer.joint(a.e.id, b.e.id, T1);
            cad.doc.emit('change');
          });
        }
      }
      if (msg) cad.print(msg, 'err');
      if (!multi) return;
    }
  }
  def('FILLET', ['F'], 'Bo tròn góc (đoạn thẳng, cạnh đa tuyến, cung, đường tròn, elip, spline)', function* (cad) { yield* cornerCmd(cad, 'F'); });
  def('CHAMFER', ['CHA'], 'Vát góc (đoạn thẳng, cạnh đa tuyến, cung, đường tròn, elip, spline)', function* (cad) { yield* cornerCmd(cad, 'C'); });

  /** Đảo chiều đa tuyến: hình không đổi, thứ tự đỉnh, độ phình và bề rộng từng cạnh đảo theo */
  function reversePline(e) {
    const P = e.pts, n = P.length, out = [];
    for (let i = n - 1; i >= 0; i--) { const s = P[(i - 1 + n) % n], ok = e.closed || i > 0; out.push(E.PW.set({ x: P[i].x, y: P[i].y, b: ok && s.b ? -s.b : 0 }, ok ? s.ew : 0, ok ? s.sw : 0)); }
    e.pts = out;
  }
  CAD.reversePline = reversePline;
  /** PEDIT → Edit vertex: đi qua từng đỉnh, thêm, dời, làm thẳng, ngắt, tiếp tuyến, bề rộng. Đa tuyến đã làm cong: sửa trên khung gốc rồi dựng lại */
  function* editVertices(cad, id) {
    const CV = CAD.Curves, d = cad.doc; let i = 0, last = 'Next';
    const st = () => { const e = d.get(id); if (!e) return null; const c = CV.frameOf(e); return { e, c, P: c ? c.pts : e.pts }; }, xy = (p) => `${G.fmt(p.x, cad.prec)}, ${G.fmt(p.y, cad.prec)}`;
    const edit = (f) => cad.commit('PEDIT', () => { const e = d.get(id); d.touch(e); CV.editFrame(e, f); d.emit('change'); });
    const show = (P, j) => cad.print(CAD.t('Đỉnh ') + `${j + 1}/${P.length}: ${xy(P[j])}`);
    { const s = st(); show(s.P, 0); }
    for (;;) {
      const s = st(); if (!s) return; const { e, c, P: V } = s, n = V.length; i = Math.min(i, n - 1); const p = V[i];
      const k = yield K('Sửa đỉnh có dấu X', ['Next', 'Previous', 'Break', 'Insert', 'Move', 'Straighten', 'Tangent', 'Width', 'eXit'], { def: last, mark: xMark(p) }); if (!k || k === 'eXit') return;
      if (k === 'Next' || k === 'Previous') { last = k; const j = i + (k === 'Next' ? 1 : -1); if (j < 0 || j >= n) { if (!e.closed) { cad.print('Đã tới đầu mút của đa tuyến.'); continue; } i = (j + n) % n; } else i = j; show(V, i); continue; }
      if (k === 'Insert') { const q = yield P('Vị trí đỉnh mới (thêm ngay sau đỉnh này)', { base: p, mark: xMark(p) }); if (isPt(q)) edit((t) => { const w = E.PW.of(t.pts[i])[1]; t.pts.splice(i + 1, 0, E.PW.set({ x: q.x, y: q.y, b: 0 }, w, w)); }); continue; }
      if (k === 'Move') { const q = yield P('Vị trí mới của đỉnh', { base: p, mark: xMark(p), preview: (m) => { const g = E.clone(e); CV.editFrame(g, (t) => { t.pts[i].x = m.x; t.pts[i].y = m.y; }); return [ghost(g)]; } }); if (isPt(q)) edit((t) => { t.pts[i].x = q.x; t.pts[i].y = q.y; }); continue; }
      if (k === 'Tangent') { const a = yield A('Hướng tiếp tuyến tại đỉnh (dùng khi làm cong bằng Fit)', { base: p, def: typeof p.tn === 'number' ? G.deg(p.tn) : undefined, mark: xMark(p) }); if (typeof a === 'number') edit((t) => { t.pts[i].tn = a * Math.PI / 180; }); continue; }
      if (k === 'Width') { const w = E.PW.of(p); const a = yield D('Bề rộng đầu cạnh sau đỉnh này:', { def: w[0] }); if (typeof a !== 'number' || a < 0) continue; const b = yield D('Bề rộng cuối cạnh:', { def: a }); if (typeof b === 'number' && b >= 0) edit((t) => E.PW.set(t.pts[i], a, b)); continue; }
      // Break / Straighten: chọn đỉnh thứ hai rồi Go
      let j = i, go = false; for (;;) { const g = yield K('Đi tới đỉnh thứ hai rồi chọn Go', ['Next', 'Previous', 'Go', 'eXit'], { def: 'Next', mark: xMark(p, V[j]) }); if (!g || g === 'eXit') break; if (g === 'Go') { go = true; break; } j = Math.max(0, Math.min(n - 1, j + (g === 'Next' ? 1 : -1))); show(V, j); }
      if (!go) continue; const lo = Math.min(i, j), hi = Math.max(i, j);
      if (k === 'Straighten') { edit((t) => { const w1 = E.PW.of(t.pts[lo])[0], w2 = E.PW.of(t.pts[Math.max(lo, hi - 1)])[1]; t.pts.splice(lo + 1, Math.max(0, hi - lo - 1)); E.PW.set(t.pts[lo], w1, w2).b = 0; }); i = lo; continue; }
      if (c && c.k === 'spl') { cad.print('Đường đã làm cong bằng Spline: dùng Decurve trước khi ngắt.', 'err'); continue; }
      let Q = e.pts, a = lo, b = hi; if (c) { const at = []; Q.forEach((q, m) => { if (!q.ex) at.push(m); }); a = at[lo]; b = at[hi]; } const cp = (L) => L.map(({ x, y, b: g, sw, ew }) => E.PW.set({ x, y, b: g || 0 }, sw, ew));
      const parts = [cp(Q.slice(0, a + 1)), cp(e.closed ? [...Q.slice(b), Q[0]] : Q.slice(b))].filter((L) => L.length > 1); if (parts.length < 2 && !e.closed && lo === hi) { cad.print('Không ngắt được ở đầu mút.', 'err'); continue; } if (!parts.length) continue;
      for (const L of parts) L[L.length - 1].b = 0;
      cad.commit('PEDIT', () => { d.touch(e); delete e.crv; e.closed = false; e.pts = parts[0]; if (parts[1]) { const o = E.clone(e); delete o.id; o.pts = parts[1]; d.add(o, true); } d.emit('change'); }); i = 0;
    }
  }
  /** Đỉnh của đa tuyến cùng hình với đoạn thẳng, cung hoặc đa tuyến */
  const linePts = (e) => (e.type === 'line' ? [{ x: e.p1.x, y: e.p1.y, b: 0 }, { x: e.p2.x, y: e.p2.y, b: 0 }] : e.type === 'arc' ? [{ ...G.polar(e.c, e.a1, e.r), b: Math.tan(G.sweep(e.a1, e.a2) / 4) }, { ...G.polar(e.c, e.a2, e.r), b: 0 }] : e.pts.map((p) => E.PW.set({ x: p.x, y: p.y, b: p.b || 0 }, ...E.PW.of(p))));
  /** Spline → đỉnh đa tuyến; n: độ chính xác 0–99 */
  const splinePts = (e, n) => { const CV = CAD.Curves, [a, b] = CV.sDom(e), kn = [...new Set(e.knots.filter((x) => x >= a && x <= b))], m = e.deg < 2 ? 1 : Math.max(2, Math.round(n) + 1), pts = []; for (let i = 0; i + 1 < kn.length; i++) for (let j = 0; j < m; j++) pts.push(CV.sPt(e, kn[i] + (kn[i + 1] - kn[i]) * j / m)); const closed = CV.sClosedGeom(e); if (!closed) pts.push(CV.sPt(e, b)); return { pts: pts.map((p) => ({ x: p.x, y: p.y, b: 0 })), closed }; };
  vars.joinType = 'Extend'; vars.joinFuzz = 0;
  /** PEDIT Join. Một đa tuyến: chọn thêm đường chạm đầu. Nhiều đa tuyến: nối trong nhóm, có dung sai và cách nối. Trả về ids còn lại hoặc null */
  function* peditJoin(cad, ids, multi) {
    const d = cad.doc, CV = CAD.Curves; let list = ids, fuzz = 0;
    if (!multi) { const more = editableIds(cad, (yield S('Chọn các đường nối vào đa tuyến')) || []).filter((id) => id !== ids[0] && ['line', 'arc', 'pline'].includes(d.get(id).type)); if (!more.length) return null; list = [ids[0], ...more]; }
    else for (;;) {
      cad.print(CAD.t('Cách nối: ') + vars.joinType); const v = yield D('Dung sai khoảng hở (0 = chỉ nối đầu trùng nhau)', { def: vars.joinFuzz, keywords: ['Jointype'] }); if (v == null) return null;
      if (v === 'Jointype') { const t = yield K('Cách nối: Extend kéo dài/cắt tới giao điểm, Add thêm đoạn nối, Both thử Extend rồi Add', ['Extend', 'Add', 'Both'], { def: vars.joinType }); if (t) vars.joinType = t; continue; }
      if (typeof v !== 'number' || v < 0) continue; fuzz = vars.joinFuzz = v; break;
    }
    const L = list.map((id) => d.get(id)).filter((e) => CV.endsOf(e)), pts = L.map((e) => { const c = CV.frameOf(e); return { pts: linePts(c ? { type: 'pline', pts: c.pts } : e) }; }); if (L.length < 2) { cad.print('Cần ít nhất hai đường hở để nối.', 'err'); return null; }
    let R = CV.joinPlines(pts, { Extend: 'ext', Add: 'add', Both: 'both' }[vars.joinType], fuzz).filter((r) => r.from.length > 1 && (multi || r.i === 0));
    if (!R.length) { cad.print(multi ? 'Không có đầu nào gần nhau trong dung sai.' : 'Không có đường nào chạm đầu đa tuyến. Chọn nhiều đường ngay từ đầu lệnh PEDIT để nối theo dung sai.', 'err'); return null; }
    const gone = new Set(); let n = 0; cad.commit('PEDIT', () => { for (const r of R) { const e = L[r.i]; const rest = r.from.filter((i) => i !== r.i).map((i) => L[i].id); n += rest.length; if (e.type === 'pline') { d.touch(e); delete e.crv; e.pts = r.pts; e.closed = r.closed; } d.remove(rest); rest.forEach((x) => gone.add(x)); } d.emit('change'); });
    cad.print(`Đã nối thêm ${n} đường.`, 'ok'); return { ids: ids.filter((id) => !gone.has(id)), gone: [...gone] };
  }
  def('PEDIT', ['PE'], 'Sửa đa tuyến (kín/hở, nối, bề rộng, sửa từng đỉnh, làm cong Fit/Spline, đảo chiều)', function* (cad) {
    let ids = editableIds(cad, (yield S('Chọn đa tuyến')) || []).filter((id) => ['pline', 'line', 'arc', 'spline'].includes(cad.doc.get(id).type)); const odd = ids.filter((id) => cad.doc.get(id).type !== 'pline'), joins = [];
    if (odd.length) { // đoạn thẳng, cung, spline: đổi thành đa tuyến trước khi sửa
      const ok = yield K('Có đối tượng chưa phải đa tuyến. Đổi thành đa tuyến?', ['Yes', 'No'], { def: 'Yes' });
      if (ok !== 'Yes') ids = ids.filter((id) => !odd.includes(id));
      else {
        let n = 10; if (odd.some((id) => cad.doc.get(id).type === 'spline')) { const v = yield N('Độ chính xác (0–99, số lớn thì nhiều đỉnh hơn)', { def: 10 }); if (typeof v !== 'number' || v < 0 || v > 99) return; n = v; }
        const map = new Map(); cad.commit('PEDIT', () => { for (const id of odd) { const e = cad.doc.get(id), o = { type: 'pline', ...(e.type === 'spline' ? splinePts(e, n) : { pts: linePts(e), closed: false }), layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...(e.lts ? { lts: e.lts } : {}), ...E.trp(e) }; cad.doc.remove([id]); map.set(id, cad.doc.add(o, true).id); } cad.doc.emit('change'); }); ids = ids.map((id) => map.get(id) || id);
      }
    }
    if (!ids.length) { cad.print('Không có đa tuyến nào được chọn.'); return; } const multi = ids.length > 1;
    const CV = CAD.Curves, raw = (f) => cad.commit('PEDIT', () => { for (const id of ids) { const e = cad.doc.get(id); if (e) { cad.doc.touch(e); f(e); } } cad.doc.emit('change'); }), all = (f) => raw((e) => CV.editFrame(e, f));
    const curve = (k) => { let bad = 0; raw((e) => { const c = CV.frameOf(e); if (!CV.setCurve(e, k, c ? c.pts : e.pts, { t: vars.splType, n: vars.splSegs })) bad++; }); if (bad) cad.print('Cần ít nhất 3 đỉnh để làm cong bằng Spline.', 'err'); };
    for (;;) {
      const closed = ids.every((id) => cad.doc.get(id).closed); const k = yield K('Nhập tùy chọn', [closed ? 'Open' : 'Close', 'Join', 'Width', ...(ids.length === 1 ? ['Edit'] : []), 'Fit', 'Spline', 'Decurve', 'Taper', 'Reverse', 'Ltypegen', 'Undo', 'eXit'], { def: 'eXit' });
      if (!k || k === 'eXit') return;
      if (k === 'Edit') { yield* editVertices(cad, ids[0]); if (!cad.doc.get(ids[0])) return; continue; }
      if (k === 'Fit' || k === 'Spline' || k === 'Decurve') { curve({ Fit: 'fit', Spline: 'spl' }[k]); continue; }
      if (k === 'Join') { const r = yield* peditJoin(cad, ids, multi); if (r) { joins.push({ ids, gone: r.gone }); ids = r.ids; } continue; }
      if (k === 'Undo') { cad.undo(); const j = joins[joins.length - 1]; if (j && j.gone.every((id) => cad.doc.get(id))) { joins.pop(); ids = j.ids; } if (ids.some((id) => !cad.doc.get(id))) return; continue; }
      if (k === 'Open' || k === 'Close') all((e) => { e.closed = k === 'Close'; });
      else if (k === 'Reverse') all(reversePline);
      else if (k === 'Ltypegen') { const v = yield K('Dạng đường chạy liền qua các đỉnh (PLINEGEN)', ['ON', 'OFF'], { def: cad.doc.get(ids[0]).ltgen ? 'ON' : 'OFF' }); if (v) raw((e) => { if (v === 'ON') e.ltgen = true; else delete e.ltgen; }); }
      else if (k === 'Width') { const w = yield D('Bề rộng mới cho mọi cạnh:', { def: E.PW.global(cad.doc.get(ids[0])) || 0 }); if (typeof w === 'number' && w >= 0) all((e) => e.pts.forEach((p) => E.PW.set(p, w, w))); }
      else if (k === 'Taper') { // thuôn đều theo chiều dài từ đầu tới cuối đường
        const a = yield D('Bề rộng đầu đường:', { def: E.PW.of(cad.doc.get(ids[0]).pts[0])[0] }); if (typeof a !== 'number' || a < 0) continue; const b = yield D('Bề rộng cuối đường:', { def: a }); if (typeof b !== 'number' || b < 0) continue;
        all((e) => { const L = E.length(e); let t = 0; for (const s of E.plineSegs(e)) { const l = E.primLen(s), u = t / L; t += l; E.PW.set(e.pts[s.i], a + (b - a) * u, a + (b - a) * t / L); } });
      }
    }
  });

  def('SPLINETYPE', [], 'Bậc của đường cong PEDIT Spline: 5 bậc hai, 6 bậc ba', function* (cad) { const v = yield N('Bậc của đường cong PEDIT Spline (5 = bậc hai, 6 = bậc ba)', { def: vars.splType }); if (v === 5 || v === 6) vars.splType = v; else if (typeof v === 'number') cad.print('Chỉ nhận 5 hoặc 6.', 'err'); });
  def('SPLINESEGS', [], 'Số đoạn thẳng cho mỗi nhịp của đường cong PEDIT Spline', function* (cad) { const v = yield N('Số đoạn thẳng cho mỗi nhịp', { def: vars.splSegs }); if (typeof v === 'number' && v >= 1 && v <= 200) vars.splSegs = Math.round(v); });

  def('EXPLODE', ['X'], 'Phá vỡ đối tượng', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    let n = 0;
    cad.commit('EXPLODE', () => {
      for (const id of ids) { const e = cad.doc.get(id); const parts = E.explode(e, cad.doc); if (!parts) continue; cad.doc.remove([id]); parts.forEach((p) => { delete p.id; cad.doc.add(p, true); }); CAD.Blocks.explodeCons(cad.doc, e, parts); n++; }
      cad.doc.emit('change');
    });
    cad.print(`Đã phá vỡ ${n} đối tượng.`);
  });

  // REGION: mỗi đối tượng kín, mỗi vòng kín ghép từ các nét rời chạm đầu nhau thành một vùng; xoá đối tượng gốc như DELOBJ = 1
  def('REGION', ['REG'], 'Chuyển đối tượng kín, các nét khép kín thành vùng (Region)', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    const r = E.regionLoops(ids.map((id) => cad.doc.get(id)).filter(Boolean)), left = ids.length - r.used.size, skip = left ? CAD.t(`, bỏ qua ${left} đối tượng không kín`) : '';
    if (r.made.length) cad.commit('REGION', () => { cad.doc.remove([...r.used].map((e) => e.id)); for (const { loop } of r.made) cad.doc.add(E.regionEnt([loop]), true); /* như AutoCAD: theo layer, màu hiện hành */ cad.doc.emit('change'); });
    cad.print(`Đã tạo ${r.made.length} vùng${skip}.`, r.made.length ? 'ok' : 'err');
    if (r.cross) cad.print(`${r.cross} đường bao tự cắt nên không tạo được vùng.`, 'err');
    if (left && !r.made.length && !r.cross) cad.print('Các nét phải chạm đúng đầu mút nhau thành vòng kín. Nét cắt qua nhau thì dùng TRIM, còn khe hở thì dùng FILLET bán kính 0 hoặc EXTEND.');
  });

  /* UNION, SUBTRACT, INTERSECT: vùng mới nằm trên layer của vùng chọn đầu tiên, màu và nét hiện hành; bỏ các vùng gốc như AutoCAD */
  const regionsOf = (cad, ids) => editableIds(cad, ids || []).map((id) => cad.doc.get(id)).filter((e) => e.type === 'region');
  const pickRegions = function* (cad, msg, min, o) {
    const ids = (yield S(msg, o)) || []; if (!ids.length) return null; const L = regionsOf(cad, ids), n = ids.length - L.length; if (n) cad.print(`Bỏ qua ${n} đối tượng không phải vùng (dùng REGION để chuyển thành vùng trước).`);
    if (L.length < min) { cad.print(`Cần chọn ít nhất ${min} vùng.`, 'err'); return null; } return L;
  };
  const regionOp = (cad, name, op, A, B = []) => {
    const loops = E.regionBool(op, A, B), all = [...A, ...B], e = A[0]; if (!loops) { cad.print('Không dựng được vùng kết quả, các vùng được giữ nguyên.', 'err'); return; }
    cad.commit(name, () => { cad.doc.remove(all.map((x) => x.id)); if (loops.length) cad.doc.add(Object.assign(E.regionEnt(loops), { layer: e.layer }), true); cad.doc.emit('change'); });
    if (!loops.length) cad.print('Kết quả là vùng rỗng nên các vùng đã chọn bị xoá (UNDO để lấy lại).', 'err');
    else cad.print(`Đã tạo một vùng từ ${all.length} vùng, diện tích = ${G.fmt(E.area(E.regionEnt(loops)), cad.prec)}.`, 'ok');
  };
  def('UNION', ['UNI', 'HOPVUNG'], 'Hợp các vùng (Region) thành một vùng', function* (cad) { const A = yield* pickRegions(cad, 'Chọn các vùng cần hợp', 2); if (A) regionOp(cad, 'UNION', 'union', A); });
  def('INTERSECT', ['IN', 'GIAOVUNG'], 'Lấy phần chung của các vùng (Region)', function* (cad) { const A = yield* pickRegions(cad, 'Chọn các vùng cần lấy phần chung', 2); if (A) regionOp(cad, 'INTERSECT', 'intersect', A); });
  def('SUBTRACT', ['SU', 'TRUVUNG'], 'Trừ vùng (Region) này cho vùng khác, khoét lỗ', function* (cad) {
    const A = yield* pickRegions(cad, 'Chọn vùng được giữ lại (vùng bị trừ)', 1); if (!A) return; const has = new Set(A.map((e) => e.id));
    const B = yield* pickRegions(cad, 'Chọn vùng cần trừ đi', 1, { noPre: true }); if (!B) return; const C = B.filter((e) => !has.has(e.id)); if (!C.length) { cad.print('Vùng cần trừ đi phải khác vùng được giữ lại.', 'err'); return; }
    regionOp(cad, 'SUBTRACT', 'subtract', A, C);
  });

  /** Kết quả MASSPROP thành các dòng chữ, thứ tự như AutoCAD */
  const massText = (m, prec) => {
    const f = (v) => G.fmt(Math.abs(v) < 5e-10 ? 0 : v, prec), t = CAD.t, tiny = (v, k) => (Math.abs(v) <= 1e-12 * k ? 0 : v), I = m.ix + m.iy, c = Math.cos(m.ang), s = Math.sin(m.ang), row = (a, b) => `${(t(a) + ':').padEnd(30)}${b}`, v = (x, y) => `[${G.fmt(tiny(x, 1), 4)} ${G.fmt(tiny(y, 1), 4)}]`;
    return ['----------------   ' + t('VÙNG') + '   ----------------', row('Diện tích', f(m.area)), row('Chu vi', f(m.len)), row('Khung bao', `X: ${f(m.minx)}  --  ${f(m.maxx)}`), ''.padEnd(30) + `Y: ${f(m.miny)}  --  ${f(m.maxy)}`,
      row('Trọng tâm', `X: ${f(m.cx)}`), ''.padEnd(30) + `Y: ${f(m.cy)}`, row('Mô men quán tính', `X: ${f(m.ix)}`), ''.padEnd(30) + `Y: ${f(m.iy)}`, row('Mô men tích quán tính', `XY: ${f(tiny(m.ixy, I))}`),
      row('Bán kính quán tính', `X: ${f(m.kx)}`), ''.padEnd(30) + `Y: ${f(m.ky)}`, t('Mô men chính và hướng trục quanh trọng tâm') + ':', ''.padEnd(30) + `I: ${f(m.i1)} ${v(c, s)}`, ''.padEnd(30) + `J: ${f(m.i2)} ${v(-s, c)}`];
  };
  def('MASSPROP', ['DACTRUNGVUNG'], 'Diện tích, trọng tâm, mô men quán tính của vùng (Region)', function* (cad) {
    const ids = (yield S('Chọn vùng')) || []; if (!ids.length) return; const L = ids.map((id) => cad.doc.get(id)).filter((e) => e && e.type === 'region'); // chỉ đọc nên nhận cả vùng trên layer khoá
    if (!L.length) { cad.print('Không có vùng nào được chọn (dùng REGION để chuyển đối tượng kín thành vùng).', 'err'); return; }
    const m = E.regionMass(L); if (!m) { cad.print('Không tính được đặc trưng của vùng này.', 'err'); return; } const T = massText(m, cad.prec); for (const l of T) cad.print(l);
    if ((yield K('Ghi kết quả ra tệp?', ['Yes', 'No'], { def: 'No' })) !== 'Yes') return;
    const fn = (cad.doc.fileName || 'Drawing1').replace(/\.\w+$/, '') + '.mpr', txt = T.join('\r\n') + '\r\n'; vars.lastMpr = { name: fn, txt }; if (cad.saveCsv) cad.saveCsv(fn, txt, [{ name: 'MASSPROP', extensions: ['mpr', 'txt'] }]);
  });

  def('JOIN', ['J'], 'Nối các đường liền nhau (đoạn, cung, đa tuyến, cung elip, spline) thành một đối tượng', function* (cad) {
    const CV = CAD.Curves, d = cad.doc, ids = editableIds(cad, (yield S()) || []).filter((id) => CV.endsOf(d.get(id))); if (!ids.length) { cad.print('Không có đường hở nào để nối.'); return; }
    const L = ids.map((id) => d.get(id)), prop = (e) => ({ layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...(e.lts ? { lts: e.lts } : {}), ...E.trp(e) });
    if (L.length === 1) { // một cung: khép thành đường tròn / elip đủ
      const e = L[0]; if (e.type !== 'arc' && e.type !== 'ellipse') { cad.print('Cần chọn ít nhất 2 đối tượng để nối.'); return; }
      if ((yield K('Chỉ có một cung. Khép thành đường kín?', ['cLose', 'eXit'], { def: 'eXit' })) !== 'cLose') return;
      cad.commit('JOIN', () => { d.remove(ids); d.add({ ...CV.mergeSame(L), ...prop(e) }, true); d.emit('change'); }); cad.print('Đã khép cung thành đường kín.', 'ok'); return;
    }
    const one = CV.mergeSame(L); if (one) { cad.commit('JOIN', () => { d.remove(ids); d.add({ ...one, ...prop(L[0]) }, true); d.emit('change'); }); cad.print(`Đã gộp ${L.length} đối tượng thành một.`, 'ok'); return; }
    const made = [], used = []; let spl = 0;
    for (const C of CV.chains(L)) {
      if (C.length < 2) continue; const src = C.map((x) => x.e).sort((x, y) => L.indexOf(x) - L.indexOf(y))[0]; let r;
      if (C.some(({ e }) => e.type === 'spline' || e.type === 'ellipse')) { r = CV.joinToSpline(C); if (!r) continue; spl++; }
      else {
        const pts = []; for (const { e, rev } of C) { const t = { type: 'pline', pts: linePts(e), closed: false }; if (rev) reversePline(t); if (pts.length) { pts.pop(); } pts.push(...t.pts); }
        r = { type: 'pline', pts, closed: false }; if (pts.length > 2 && G.eq(pts[0], pts[pts.length - 1], 1e-6)) { pts.pop(); r.closed = true; }
      }
      made.push({ ...r, ...prop(src) }); used.push(...C.map((x) => x.e.id));
    }
    if (!made.length) { cad.print('Các đường không chạm đầu nhau nên không nối được (PEDIT Join nối được đường hở theo dung sai).', 'err'); return; }
    cad.commit('JOIN', () => { d.remove(used); for (const o of made) d.add(o, true); d.emit('change'); });
    cad.print(`Đã nối ${used.length} đối tượng thành ${made.length - spl} đa tuyến, ${spl} spline.`, 'ok'); if (L.length > used.length) cad.print(`${L.length - used.length} đối tượng không liền bị bỏ qua.`);
  });

  vars.blendCon = 'Tangent';
  def('BLEND', ['BLENDCURVE'], 'Nối trơn hai đường hở bằng một spline (Tangent: liền tiếp tuyến, Smooth: liền cả độ cong)', function* (cad) {
    const CV = CAD.Curves, filter = (e) => !!CV.endsOf(e); let a;
    for (;;) {
      cad.print(CAD.t('Kiểu nối: ') + vars.blendCon); a = yield ENT('Chọn đường thứ nhất, gần đầu cần nối', { filter, keywords: ['CONtinuity'] }); if (!a) return; if (a !== 'CONtinuity') break;
      const v = yield K('Kiểu nối', ['Tangent', 'Smooth'], { def: vars.blendCon }); if (v) vars.blendCon = v;
    }
    const I = CV.endInfo(a.e, a.pt); if (!I) return; const mk = (e, pt) => { const J = CV.endInfo(e, pt); return J && CV.blend(I, J, vars.blendCon === 'Smooth'); };
    const b = yield ENT('Chọn đường thứ hai, gần đầu cần nối', { filter, mark: (sc) => xMark(I.p, sc) }); if (!b) return; const r = mk(b.e, b.pt);
    if (!r) { cad.print('Hai đầu đường trùng nhau: dùng JOIN để nối.', 'err'); return; } cad.commit('BLEND', () => cad.doc.add(r));
  });

  def('BREAK', ['BR'], 'Bẻ gãy đối tượng giữa 2 điểm', function* (cad) {
    const r = yield ENT('Chọn đối tượng (điểm chọn là điểm gãy thứ nhất):', { filter: (e) => ['line', 'arc', 'circle', 'ellipse', 'spline', 'pline'].includes(e.type) }); if (!r) return;
    const p2 = yield P('Điểm gãy thứ hai (@ = cùng điểm)', { base: r.pt }); if (!isPt(p2)) return;
    if (r.e.type === 'pline') {
      const e = r.e; const out = breakPline(cad, e, r.pt, p2);
      if (!out) { cad.print('Không bẻ được đối tượng này.', 'err'); return; }
      cad.commit('BREAK', () => { cad.doc.remove([e.id]); out.forEach((x) => { delete x.id; cad.doc.add(x, true); }); cad.doc.emit('change'); });
      return;
    }
    if (CAD.Curves.isCurve(r.e)) {
      const CV = CAD.Curves; const e = r.e; let out = null;
      const a = r.pt;
      if (e.type === 'ellipse') {
        const ta = CV.eClosest(e, a).t, tb = CV.eClosest(e, p2).t;
        if (CV.eFull(e)) { if (Math.abs(ta - tb) < 1e-12) { cad.print('Elip kín cần 2 điểm khác nhau.'); return; } out = [Object.assign(E.clone(e), { t1: tb, t2: ta })]; }
        else {
          const ra = G.normAng(ta - e.t1), rb = G.normAng(tb - e.t1); const [lo, hi] = ra <= rb ? [ra, rb] : [rb, ra]; out = [];
          if (lo > 1e-9) out.push(Object.assign(E.clone(e), { t2: G.normAng(e.t1 + lo) }));
          if (hi < CV.eSweep(e) - 1e-9) out.push(Object.assign(E.clone(e), { t1: G.normAng(e.t1 + hi) }));
        }
      } else {
        const ua = CV.sParam(e, a), ub = CV.sParam(e, p2); const [u0, u1] = CV.sDom(e);
        if (CV.sClosedGeom(e)) {
          if (Math.abs(ua - ub) < 1e-12) { cad.print('Spline kín cần 2 điểm khác nhau.'); return; }
          const mid = ua < ub ? (ua + ub) / 2 : (ua + (ub + u1 - u0)) / 2; const um = mid > u1 ? mid - (u1 - u0) : mid;
          out = CV.trim(e, [CV.sPt(e, ua), CV.sPt(e, ub)], CV.sPt(e, um));
        } else {
          const [lo, hi] = ua <= ub ? [ua, ub] : [ub, ua]; out = [];
          if (lo > u0 + 1e-12) out.push(Object.assign({ type: 'spline', layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...E.trp(e) }, CV.subSpline(e, u0, lo)));
          if (hi < u1 - 1e-12) out.push(Object.assign({ type: 'spline', layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...E.trp(e) }, CV.subSpline(e, hi, u1)));
        }
      }
      if (!out) { cad.print('Không bẻ được đối tượng này.', 'err'); return; }
      cad.commit('BREAK', () => { cad.doc.remove([e.id]); out.forEach((x) => { delete x.id; cad.doc.add(x, true); }); cad.doc.emit('change'); });
      return;
    }
    const e = r.e; const proj = (p) => E.primClosest(E.prims(e)[0], p);
    const a = proj(r.pt), b = proj(p2);
    const fake = [{ id: -1, type: 'point', p: a }];
    // dùng TRIM với 2 "cạnh cắt" ảo là 2 đường tròn bán kính rất nhỏ? đơn giản hơn: tính trực tiếp
    let out = [];
    if (e.type === 'line') {
      const d = G.sub(e.p2, e.p1), L2 = G.dot(d, d); let t1 = G.dot(G.sub(a, e.p1), d) / L2, t2 = G.dot(G.sub(b, e.p1), d) / L2; if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > 1e-9) out.push(Object.assign(E.clone(e), { p2: G.lerp(e.p1, e.p2, t1) }));
      if (t2 < 1 - 1e-9) out.push(Object.assign(E.clone(e), { p1: G.lerp(e.p1, e.p2, Math.max(t2, t1)) }));
      if (G.eq(a, b)) out = [Object.assign(E.clone(e), { p2: a }), Object.assign(E.clone(e), { p1: a })];
    } else if (e.type === 'arc') {
      const sw = G.sweep(e.a1, e.a2); let t1 = G.normAng(G.ang(e.c, a) - e.a1), t2 = G.normAng(G.ang(e.c, b) - e.a1); if (t1 > t2) [t1, t2] = [t2, t1];
      if (G.eq(a, b)) out = [Object.assign(E.clone(e), { a2: G.normAng(e.a1 + t1) }), Object.assign(E.clone(e), { a1: G.normAng(e.a1 + t1) })];
      else { if (t1 > 1e-9) out.push(Object.assign(E.clone(e), { a2: G.normAng(e.a1 + t1) })); if (t2 < sw - 1e-9) out.push(Object.assign(E.clone(e), { a1: G.normAng(e.a1 + t2) })); }
    } else {
      if (G.eq(a, b)) { cad.print('Đường tròn cần 2 điểm khác nhau.'); return; }
      out = [Object.assign(E.clone(e), { type: 'arc', a1: G.normAng(G.ang(e.c, a)), a2: G.normAng(G.ang(e.c, b)) })];
    }
    void fake;
    cad.commit('BREAK', () => { cad.doc.remove([e.id]); out.forEach((x) => { delete x.id; cad.doc.add(x, true); }); cad.doc.emit('change'); });
  });

  def('STRETCH', ['S'], 'Kéo giãn (cửa sổ cắt ngang)', function* (cad) {
    const a = yield P('Góc thứ nhất của cửa sổ chọn:'); if (!isPt(a)) return;
    const b = yield P('Góc đối diện:', { rect: a }); if (!isPt(b)) return;
    const S = E.selWindow(a, b, cad.view && cad.view.rot, cad.doc), inR = S.has;
    const ents = CAD.Spatial.query(cad.doc, cad.doc.entities, S.box).filter((e) => cad.doc.isEditable(e) && S.cross(e));
    if (!ents.length) return;
    const all = new Set(ents.filter((e) => S.inside(e)).map((e) => e.id)); cad.setHighlight(ents.map((e) => e.id)); // nằm trọn trong cửa sổ: dời nguyên
    const base = yield P('Chỉ định điểm gốc:'); if (!isPt(base)) return;
    const apply = (list, d) => list.map((e0) => {
      const e = e0; const m = M.translate(d.x, d.y);
      if (all.has(e.id)) return E.transform(e, m);
      if (e.type === 'line') { if (inR(e.p1)) e.p1 = G.add(e.p1, d); if (inR(e.p2)) e.p2 = G.add(e.p2, d); }
      else if (e.type === 'pline') e.pts.forEach((p) => { if (inR(p)) { p.x += d.x; p.y += d.y; } });
      else if (CAD.Curves.isCurve(e)) E.stretchCurve(e, inR, d);
      else if (e.type === 'dim' && e.p1) { ['p1', 'p2', 'p3', 'tp'].forEach((k) => { if (e[k] && inR(e[k])) e[k] = G.add(e[k], d); }); }
      else if (e.type === 'arc') {
        const s = G.polar(e.c, e.a1, e.r), en = G.polar(e.c, e.a2, e.r), md = G.polar(e.c, e.a1 + G.sweep(e.a1, e.a2) / 2, e.r);
        const q = [s, md, en].map((p) => inR(p) ? G.add(p, d) : p); const ar = G.arc3P(q[0], q[1], q[2]); if (ar) Object.assign(e, ar);
      }
      return e;
    });
    const p2 = yield P('Chỉ định điểm thứ hai:', { base, preview: (c) => apply(ents.map((e) => Object.assign(E.clone(e), { _c: '#9fc5ff' })), G.sub(c, base)) });
    cad.setHighlight([]);
    if (!isPt(p2)) return;
    cad.commit('STRETCH', () => { apply(ents, G.sub(p2, base)); cad.doc.emit('change'); });
  });

  def('ARRAYRECT', ['AR', 'ARRAY'], 'Mảng chữ nhật', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return;
    const typ = yield K('Loại mảng', ['Rectangular', 'Polar'], { def: 'Rectangular' }); if (!typ) return;
    if (typ === 'Polar') { yield* polarArray(cad, ids); return; }
    const rows = yield N('Số hàng', { def: vars.arrRows }); if (typeof rows !== 'number' || rows < 1) return; vars.arrRows = Math.round(rows);
    const cols = yield N('Số cột', { def: vars.arrCols }); if (typeof cols !== 'number' || cols < 1) return; vars.arrCols = Math.round(cols);
    const dr = vars.arrRows > 1 ? yield D('Khoảng cách giữa các hàng (âm = xuống)', { def: vars.arrDr }) : 0; if (typeof dr !== 'number') return; vars.arrDr = dr || vars.arrDr;
    const dc = vars.arrCols > 1 ? yield D('Khoảng cách giữa các cột (âm = sang trái)', { def: vars.arrDc }) : 0; if (typeof dc !== 'number') return; vars.arrDc = dc || vars.arrDc;
    cad.commit('ARRAY', () => {
      for (let r = 0; r < vars.arrRows; r++) for (let c = 0; c < vars.arrCols; c++) {
        if (!r && !c) continue;
        const v = UC.vw(UC.cur(cad.doc), { x: c * dc, y: r * dr }), m = M.translate(v.x, v.y);
        copyEnts(cad.doc, ids, m);
      }
      cad.doc.emit('change');
    });
    cad.print(`Đã tạo mảng ${vars.arrRows} hàng × ${vars.arrCols} cột.`);
  });
  function* polarArray(cad, ids) {
    const c = yield P('Tâm mảng:'); if (!isPt(c)) return;
    const n = yield N('Số phần tử (kể cả bản gốc)', { def: vars.arrN }); if (typeof n !== 'number' || n < 2) return; vars.arrN = Math.round(n);
    const fill = yield A('Góc lấp đầy (+ = ngược chiều kim đồng hồ)', { def: vars.arrFill }); if (typeof fill !== 'number') return; vars.arrFill = fill;
    const full = Math.abs(Math.abs(fill) - 360) < 1e-9; const step = G.rad(fill) / (full ? vars.arrN : vars.arrN - 1);
    cad.commit('ARRAYPOLAR', () => {
      for (let i = 1; i < vars.arrN; i++) { copyEnts(cad.doc, ids, M.rotate(c, step * i)); }
      cad.doc.emit('change');
    });
  }
  def('ARRAYPOLAR', ['ARP'], 'Mảng tròn', function* (cad) { const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return; yield* polarArray(cad, ids); });

  /* ================= LAYOUT, KHUNG NHÌN, KHUNG TÊN ================= */
  const goSpace = (cad, n) => { if (cad.setSpace) cad.setSpace(n); else cad.doc.setSpace(n); };
  const STY_KW = { Mechanical: 'CK', Building: 'XD', Vertical: 'XDD', None: null };
  const leaveVp = (cad) => { if (!cad.doc.vpId) return; if (cad.exitVport) cad.exitVport(true); else cad.doc.setVport(null); };
  const needLayout = (cad) => { if (cad.doc.isPaper()) { leaveVp(cad); return true; } cad.print('Lệnh này dùng trong layout (không gian giấy). Chọn một tab layout hoặc gõ LAYOUT.', 'err'); return false; };
  def('LAYOUT', ['LO', 'LAYOUTS'], 'Tạo / chuyển / đổi tên / xoá layout (không gian giấy)', function* (cad) {
    const d = cad.doc; const LY = CAD.Layout;
    const k = yield K('Tuỳ chọn layout', ['New', 'Set', 'Rename', 'Delete', 'List'], { def: 'New' }); if (!k) return;
    if (k === 'List') { cad.print('Model, ' + d.layouts.map((l) => `${l.name} (${l.paper} ${l.orient === 'P' ? 'đứng' : 'ngang'})`).join(', ')); return; }
    if (k === 'New') {
      let i = d.layouts.length + 1; while (d.layoutByName('Layout' + i)) i++;
      const name = ((yield T('Tên layout mới:', { def: 'Layout' + i })) || '').trim(); if (!name) return;
      if (name.toUpperCase() === 'MODEL' || d.layoutByName(name)) { cad.print(`Tên "${name}" đã có.`, 'err'); return; }
      const paper = yield K('Khổ giấy', Object.keys(LY.PAPERS), { def: vars.paper || 'A3' }); if (!paper) return; vars.paper = paper;
      const o = yield K('Hướng giấy', ['Landscape', 'Portrait'], { def: vars.orient || 'Landscape' }); if (!o) return; vars.orient = o;
      const users = LY.userTB.list(); const kws = [...Object.keys(STY_KW), ...users];
      const st = yield K('Khung tên', kws, { def: kws.includes(vars.tbStyle) ? vars.tbStyle : 'Mechanical' }); if (!st) return; vars.tbStyle = st;
      const isU = users.includes(st);
      cad.commit('LAYOUT', () => {
        const L = LY.newLayout(d, name, { paper, orient: o === 'Portrait' ? 'P' : 'L', style: isU ? 'CK' : STY_KW[st] || 'CK', titleBlock: isU || STY_KW[st] !== null });
        if (isU) LY.userTB.place(d, L, st, { refit: true }); // khung nhìn vào vùng vẽ của mẫu, căn lại bản vẽ
      });
      goSpace(cad, name);
      const vp = d.layoutByName(name).ents.find((e) => e.type === 'vport');
      cad.print(`Đã tạo ${name}: khổ ${paper} ${o === 'Portrait' ? 'đứng' : 'ngang'}${vp ? `, khung nhìn tỉ lệ ${LY.scaleLabel(vp.scale)}` : ''}.`); if (cad.opt && cad.opt.psNew && cad.ui && cad.ui.pageSetupManager) setTimeout(() => cad.ui.pageSetupManager(), 0);
      return;
    }
    const name = ((yield T(k === 'Set' ? 'Chuyển tới (tên layout hoặc Model):' : 'Tên layout:', { def: d.isPaper() ? d.space : (d.layouts[0] || {}).name })) || '').trim(); if (!name) return;
    if (k === 'Set') { if (name.toUpperCase() !== 'MODEL' && !d.layoutByName(name)) { cad.print(`Không có layout "${name}".`, 'err'); return; } goSpace(cad, name); return; }
    const L = d.layoutByName(name); if (!L) { cad.print(`Không có layout "${name}".`, 'err'); return; }
    if (k === 'Rename') {
      const nn = ((yield T('Tên mới:', { def: L.name })) || '').trim(); if (!nn || nn === L.name) return;
      if (nn.toUpperCase() === 'MODEL' || d.layoutByName(nn)) { cad.print(`Tên "${nn}" đã có.`, 'err'); return; }
      const cur = d.space === L.name; cad.commit('LAYOUT', () => { L.name = nn; if (cur) d.space = nn; }); goSpace(cad, d.space); return;
    }
    if (k === 'Delete') { const cur = d.space === L.name; cad.commit('LAYOUT', () => { d.layouts.splice(d.layouts.indexOf(L), 1); }); goSpace(cad, cur ? 'MODEL' : d.space); cad.print(`Đã xoá ${name}.`); }
  });
  def('MODEL', ['MODELSPACE'], 'Chuyển về không gian mô hình', function* (cad) { goSpace(cad, 'MODEL'); });
  def('TBSETUP', ['KHUNGIAY'], 'Khổ giấy, khung tên và nội dung khung tên của layout', function* (cad) { if (needLayout(cad) && cad.ui && cad.ui.pageSetupDialog) cad.ui.pageSetupDialog(); });
  def('PAGESETUP', ['PSETUP'], 'Quản lý thiết lập trang: máy in, khổ giấy, vùng in, tỉ lệ, bảng nét của layout và mô hình', function* (cad) {
    if (cad.ui && cad.ui.pageSetupManager) { cad.ui.pageSetupManager(); return; }
    if (!needLayout(cad)) return; const L = cad.doc.curLayout();
    const paper = yield K('Khổ giấy', Object.keys(CAD.Layout.PAPERS), { def: L.paper }); if (!paper) return;
    const o = yield K('Hướng giấy', ['Landscape', 'Portrait'], { def: L.orient === 'P' ? 'Portrait' : 'Landscape' }); if (!o) return;
    cad.commit('PAGESETUP', () => { const s = CAD.Layout.snapLayout(L); CAD.Layout.setPaper(L, paper, o === 'Portrait' ? 'P' : 'L'); CAD.Layout.fitToSheet(L, s); });
    if (cad.view && cad.view.zoomExtents) cad.view.zoomExtents();
  });
  def('MVIEW', ['MV', 'VPORTS'], 'Tạo khung nhìn tỉ lệ trên layout', function* (cad) {
    if (!needLayout(cad)) return; const d = cad.doc; const LY = CAD.Layout; const L = d.curLayout();
    const p1 = yield P('Góc thứ nhất của khung nhìn', { keywords: ['Fit', 'Polygonal', 'Object'] }); if (p1 == null) return;
    let r;
    if (p1 === 'Polygonal' || p1 === 'Object') { // khung nhìn đa giác / theo đối tượng kín
      const pts = yield* clipPick(cad, p1); if (!pts) return;
      let b = G.bboxEmpty(); for (const q of pts) b = G.bboxUnion(b, { minx: q.x, miny: q.y, maxx: q.x, maxy: q.y });
      const v = LY.makeVport(d, b); LY.setClip(v, pts); // tỉ lệ chuẩn vừa bản vẽ, căn theo khung bao đa giác
      cad.commit('MVIEW', () => { if (pts.src) d.remove([pts.src]); d.add(v); });
      cad.print(`Đã tạo khung nhìn đa giác ${pts.length} đỉnh, tỉ lệ ${LY.scaleLabel(v.scale)}.`); return;
    }
    if (p1 === 'Fit') {
      const tb = L.ents.find((e) => e.type === 'tblock');
      if (tb) { const fv = LY.fullVportRect(tb); r = fv.r; if (fv.cut) r.miny += fv.cut.h; } // vùng vẽ không chạm khung tên
      else { const P = LY.sheet(L), m = 10 * P.k; r = { minx: P.minx + m, miny: P.miny + m, maxx: P.maxx - m, maxy: P.maxy - m }; }
    } else {
      if (!isPt(p1)) return;
      const p2 = yield P('Góc đối diện', { rect: p1 }); if (!isPt(p2)) return;
      r = { minx: Math.min(p1.x, p2.x), miny: Math.min(p1.y, p2.y), maxx: Math.max(p1.x, p2.x), maxy: Math.max(p1.y, p2.y) };
      if (r.maxx - r.minx < 1 || r.maxy - r.miny < 1) { cad.print('Khung nhìn quá nhỏ.', 'err'); return; }
    }
    const v = LY.makeVport(d, r); cad.commit('MVIEW', () => d.add(v));
    cad.print(`Đã tạo khung nhìn ${G.fmt(v.w, 1)}×${G.fmt(v.h, 1)} mm, tỉ lệ ${LY.scaleLabel(v.scale)}. Đổi tỉ lệ bằng VPSCALE hoặc bảng thuộc tính.`);
  });
  // INSERTVIEW (Insert View của AutoCAD): lấy một vùng của model (khung cửa sổ chọn trong model, hoặc toàn bộ) rồi đặt lên layout
  // thành khung nhìn đúng tỉ lệ; khung nhìn có kích thước = vùng × tỉ lệ, tâm nhìn = tâm vùng
  def('INSERTVIEW', ['VIEWINSERT', 'IV', 'CHENKN'], 'Đưa một vùng của model ra layout thành khung nhìn theo tỉ lệ', function* (cad) {
    if (!needLayout(cad)) return; const d = cad.doc; const LY = CAD.Layout; const lay = d.space;
    const k = yield K('Vùng model cần đưa ra layout', ['Window', 'Extents'], { def: 'Window' }); if (!k) return;
    let b = null;
    if (k === 'Extents') b = d.modelExtents();
    else {
      goSpace(cad, 'MODEL');
      try {
        const p1 = yield P('Góc thứ nhất của vùng trong model'); if (!isPt(p1)) return;
        const p2 = yield P('Góc đối diện', { rect: p1 }); if (!isPt(p2)) return;
        b = { minx: Math.min(p1.x, p2.x), miny: Math.min(p1.y, p2.y), maxx: Math.max(p1.x, p2.x), maxy: Math.max(p1.y, p2.y) };
      } finally { goSpace(cad, lay); }
    }
    if (!G.bboxValid(b) || b.maxx - b.minx < 1e-9 || b.maxy - b.miny < 1e-9) { cad.print('Vùng model rỗng.', 'err'); return; }
    const L = d.curLayout(); const sh = LY.sheet(L); const tb = L.ents.find((e) => e.type === 'tblock');
    let room = { minx: sh.minx, miny: sh.miny, maxx: sh.maxx, maxy: sh.maxy };
    if (tb) { const fv = LY.fullVportRect(tb); room = fv.r; if (fv.cut) room = Object.assign({}, room, { miny: room.miny + fv.cut.h }); }
    const auto = LY.fitScale(b, room.maxx - room.minx, room.maxy - room.miny);
    const t = yield T(`Tỉ lệ giấy:mô hình (vd 1:50, 1:100; Enter = ${LY.scaleLabel(auto)} vừa khổ giấy):`, { def: LY.scaleLabel(auto) }); if (t == null) return;
    const s = LY.parseScale(t || LY.scaleLabel(auto)); if (!s) { cad.print('Tỉ lệ không hợp lệ.', 'err'); return; }
    const w = (b.maxx - b.minx) * s, h = (b.maxy - b.miny) * s; const vc = { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 };
    const box = (c) => mk.pline([{ x: c.x - w / 2, y: c.y - h / 2 }, { x: c.x + w / 2, y: c.y - h / 2 }, { x: c.x + w / 2, y: c.y + h / 2 }, { x: c.x - w / 2, y: c.y + h / 2 }], true);
    const c = yield P('Điểm đặt (tâm khung nhìn) trên layout', { preview: (q) => [ghost(box(q))] }); if (!isPt(c)) return;
    const v = { type: 'vport', p: G.copy(c), w, h, vc, scale: s, locked: false };
    cad.commit('INSERTVIEW', () => d.add(v));
    cad.print(`Đã đặt khung nhìn ${G.fmt(w, 1)}×${G.fmt(h, 1)} mm, tỉ lệ ${LY.scaleLabel(s)}.`);
  });
  // VPLOCK: khoá / mở khoá khung nhìn (khoá thì phóng, kéo trong khung nhìn không đổi tỉ lệ)
  def('VPLOCK', ['KHOAKN'], 'Khoá hoặc mở khoá tỉ lệ khung nhìn', function* (cad) {
    if (!needLayout(cad)) return; const d = cad.doc;
    const k = yield K('Khung nhìn', ['ON', 'OFF'], { def: 'ON' }); if (!k) return;
    let ids = ((yield S('Chọn khung nhìn (Enter = tất cả)')) || []).filter((id) => (d.get(id) || {}).type === 'vport');
    if (!ids.length) ids = d.entities.filter((e) => e.type === 'vport').map((e) => e.id);
    if (!ids.length) { cad.print('Layout chưa có khung nhìn (dùng MVIEW).', 'err'); return; }
    cad.commit('VPLOCK', () => { for (const id of ids) d.get(id).locked = k === 'ON'; });
    cad.print(`${k === 'ON' ? 'Đã khoá' : 'Đã mở khoá'} ${ids.length} khung nhìn.`);
  });
  /** Đa giác cắt khung nhìn: chọn điểm (Polygonal) hoặc một đối tượng kín trên giấy (Object). Trả về mảng đỉnh (kèm .src = id đối tượng) */
  function* clipPick(cad, mode) {
    const d = cad.doc; const LY = CAD.Layout;
    if (mode === 'Object') {
      const r = yield ENT('Chọn đối tượng kín (đa tuyến kín, đường tròn, elip, spline kín) trên giấy:', { filter: (e) => !!LY.clipFromEntity(e, d) }); if (!r) return null;
      const pts = LY.clipFromEntity(r.e, d); if (!pts) { cad.print('Đối tượng phải kín.', 'err'); return null; }
      pts.src = r.e.id; return pts;
    }
    const pts = [];
    for (;;) {
      const q = yield P(pts.length < 3 ? 'Điểm của đa giác' : 'Điểm tiếp theo (Enter / Close để khép)', { base: pts[pts.length - 1], keywords: pts.length >= 3 ? ['Close', 'Undo'] : pts.length ? ['Undo'] : [], preview: (c) => (pts.length ? [ghost(mk.pline([...pts, c], true))] : []) });
      if (q === 'Undo') { pts.pop(); continue; }
      if (!isPt(q)) break; pts.push(G.copy(q));
    }
    if (pts.length < 3) { cad.print('Cần ít nhất 3 điểm.', 'err'); return null; }
    let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
    if (Math.abs(a) < 1e-6) { cad.print('Đa giác suy biến.', 'err'); return null; }
    return pts;
  }
  /** Khung nhìn được chọn sẵn / chỉ có một / hỏi chọn */
  function* pickVport(cad, msg) {
    const d = cad.doc; const av = d.activeVp && d.activeVp(); if (av) return av;
    const vps = d.entities.filter((e) => e.type === 'vport'); if (!vps.length) { cad.print('Layout chưa có khung nhìn (dùng MVIEW).', 'err'); return null; }
    const sel = [...(cad.selection || [])].map((id) => d.get(id)).find((e) => e && e.type === 'vport'); if (sel) return sel;
    if (vps.length === 1) return vps[0];
    const r = yield ENT(msg || 'Chọn khung nhìn:', { filter: (e) => e.type === 'vport' }); return r ? r.e : null;
  }
  def('VPCLIP', ['VPC', 'CATKN'], 'Cắt khung nhìn theo đa giác hoặc đối tượng kín (Delete = bỏ cắt)', function* (cad) {
    if (!needLayout(cad)) return; const d = cad.doc; const LY = CAD.Layout;
    const v = yield* pickVport(cad, 'Chọn khung nhìn cần cắt:'); if (!v) return;
    const k = yield K('Đường cắt', LY.vportClip(v) ? ['Polygonal', 'Object', 'Delete'] : ['Polygonal', 'Object'], { def: 'Polygonal' }); if (!k) return;
    if (k === 'Delete') {
      cad.commit('VPCLIP', () => { const ol = LY.vportOutline(v); let b = G.bboxEmpty(); for (const q of ol) b = G.bboxUnion(b, { minx: q.x, miny: q.y, maxx: q.x, maxy: q.y }); delete v.clip; const np = { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }; v.vc = LY.paperToModel(v, np); v.p = np; v.w = b.maxx - b.minx; v.h = b.maxy - b.miny; });
      cad.print('Đã bỏ đường cắt: khung nhìn chữ nhật bao quanh đường cắt cũ.'); return;
    }
    const pts = yield* clipPick(cad, k); if (!pts) return;
    cad.commit('VPCLIP', () => { if (pts.src) d.remove([pts.src]); LY.setClip(v, pts); });
    cad.print(`Đã cắt khung nhìn theo đa giác ${pts.length} đỉnh. Hình giữ nguyên tỉ lệ và vị trí trên giấy.`, 'ok');
  });
  def('VPROTATE', ['VPTWIST', 'XOAYKN'], 'Xoay hình trong khung nhìn (góc VIEWTWIST)', function* (cad) {
    if (!needLayout(cad)) return; const LY = CAD.Layout;
    const v = yield* pickVport(cad, 'Chọn khung nhìn cần xoay hình:'); if (!v) return;
    const cur = G.deg(LY.twistOf(v));
    const a = yield A(`Góc xoay hình trong khung nhìn (hiện ${G.fmt(cur, 2)}°; ngược chiều kim đồng hồ)`, { def: cur }); if (typeof a !== 'number') return;
    const t = G.normAng(G.rad(a));
    cad.commit('VPROTATE', () => { const c = LY.paperToModel(v, v.p); if (Math.abs(t) < 1e-12 || Math.abs(t - G.TAU) < 1e-12) delete v.twist; else v.twist = t; v.vc = c; });
    cad.print(`Hình trong khung nhìn xoay ${G.fmt(G.deg(t), 2)}° quanh tâm khung (khung giữ nguyên). Muốn xoay cả khung: lệnh ROTATE trên khung nhìn.`);
  });
  /** Danh sách layer khớp mẫu "A,B*,?C" (không phân biệt hoa thường) */
  const layerMatch = (d, pat) => { const res = String(pat || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => new RegExp('^' + x.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i')); return d.layers.filter((l) => res.some((r) => r.test(l.name))).map((l) => l.name); };
  /** Mô tả ghi đè layer của một khung nhìn (VPLAYER ?) */
  const lovText = (o) => [o.color != null ? CAD.t(`màu ${o.color}`) : '', o.lt ? CAD.t(`nét ${o.lt}`) : '', o.lw != null ? CAD.t(`độ dày ${o.lw}mm`) : '', o.tr != null ? CAD.t(`trong suốt ${o.tr}%`) : ''].filter(Boolean).join(', ');
  CAD.lovText = lovText;
  def('VPLAYER', ['VPL', 'VPFREEZE'], 'Layer theo khung nhìn: đóng băng / làm tan, màu, kiểu đường, độ dày nét riêng', function* (cad) {
    const d = cad.doc; if (!d.isPaper()) { cad.print('Lệnh này dùng trong layout (không gian giấy). Chọn một tab layout hoặc gõ LAYOUT.', 'err'); return; }
    const av = d.activeVp && d.activeVp();
    for (;;) {
      const k = yield K('Tuỳ chọn', ['?', 'Color', 'Ltype', 'LWeight', 'TRansparency', 'Freeze', 'Thaw', 'Reset', 'reMoveoverrides'], { def: 'Freeze' }); if (!k) return;
      if (k === '?') {
        const v = av || (yield* pickVport(cad, 'Chọn khung nhìn để liệt kê:')); if (!v) return;
        cad.print(v.frz && v.frz.length ? CAD.t(`Layer đóng băng trong khung nhìn: ${v.frz.join(', ')}`) : CAD.t('Khung nhìn không có layer đóng băng riêng.'));
        const ov = Object.entries(v.lov || {}).filter(([, o]) => o && Object.keys(o).length);
        cad.print(ov.length ? CAD.t(`Ghi đè layer: ${ov.map(([n, o]) => n + ' (' + lovText(o) + ')').join('; ')}`) : CAD.t('Khung nhìn không có ghi đè thuộc tính layer.'));
        continue;
      }
      // giá trị ghi đè
      let val = null; const OV = { Color: 'color', Ltype: 'lt', LWeight: 'lw', TRansparency: 'tr' }[k];
      if (k === 'Color') {
        const t = yield T('Màu mới (1-255, R,G,B hoặc #rrggbb):', { def: '' }); if (t == null) return;
        const c = /^\d{1,3}$/.test(t.trim()) && +t >= 1 && +t <= 255 ? +t : parseColor(t); if (!c) { cad.print('Màu không hợp lệ.', 'err'); continue; } val = c;
      } else if (k === 'Ltype') {
        const t = yield T('Tên kiểu đường:', { def: 'CONTINUOUS' }); if (t == null) return; const n = t.trim().toUpperCase();
        if (!CAD.LINETYPES[n]) { cad.print(CAD.t(`Không có kiểu đường "${n}".`), 'err'); continue; } val = n;
      } else if (k === 'LWeight') {
        const v = yield N('Độ dày nét (0 - 2.11 mm):', { def: 0.25 }); if (v == null) return; if (!(v >= 0 && v <= 2.11)) { cad.print('Độ dày nét không hợp lệ.', 'err'); continue; } val = v;
      } else if (k === 'TRansparency') {
        const v = yield N('Độ trong suốt (0-90):', { def: 0 }); if (v == null) return; if (!(v >= 0 && v <= 90)) { cad.print('Độ trong suốt không hợp lệ.', 'err'); continue; } val = Math.round(v);
      }
      let names = [];
      if (k !== 'Reset') {
        const t = yield T(k === 'Freeze' ? 'Tên layer cần đóng băng (dấu phẩy, * ?) hoặc Enter để chọn đối tượng:' : k === 'Thaw' ? 'Tên layer cần làm tan (dấu phẩy, * ?):' : 'Tên layer (dấu phẩy, * ?) hoặc Enter để chọn đối tượng:', { def: '' }); if (t == null) return;
        if (t.trim()) names = layerMatch(d, t);
        else if (k !== 'Thaw') {
          const r = yield ENT('Chọn đối tượng trong khung nhìn:', {}); if (!r) return; names = [d.layerOf(r.e).name];
        }
        if (!names.length) { cad.print('Không có layer nào khớp.', 'err'); continue; }
      }
      let vps;
      if (av) vps = [av];
      else {
        const w = yield K('Áp dụng cho khung nhìn', ['Current', 'All', 'Select'], { def: 'Select' }); if (!w) return;
        if (w === 'All') vps = d.entities.filter((e) => e.type === 'vport');
        else if (w === 'Current') { const v = yield* pickVport(cad); vps = v ? [v] : []; }
        else vps = ((yield S('Chọn khung nhìn')) || []).map((id) => d.get(id)).filter((e) => e && e.type === 'vport');
      }
      if (!vps.length) { cad.print('Chưa chọn khung nhìn nào.', 'err'); return; }
      cad.commit('VPLAYER', () => { for (const v of vps) {
        if (OV || k === 'reMoveoverrides') {
          const lov = Object.assign({}, v.lov || {});
          for (const n of names) { if (k === 'reMoveoverrides') delete lov[n]; else lov[n] = Object.assign({}, lov[n] || {}, { [OV]: val }); }
          if (Object.keys(lov).length) v.lov = lov; else delete v.lov;
          continue;
        }
        const set = new Set(v.frz || []);
        if (k === 'Reset') set.clear(); else for (const n of names) { if (k === 'Freeze') set.add(n); else set.delete(n); }
        if (set.size) v.frz = [...set]; else delete v.frz;
      } });
      if (OV) cad.print(CAD.t(`Đã ghi đè ${lovText({ [OV]: val })} cho ${names.join(', ')} trong ${vps.length} khung nhìn.`), 'ok');
      else if (k === 'reMoveoverrides') cad.print(CAD.t(`Đã bỏ ghi đè của ${names.join(', ')} trong ${vps.length} khung nhìn.`), 'ok');
      else cad.print(k === 'Reset' ? CAD.t(`Đã làm tan mọi layer trong ${vps.length} khung nhìn.`) : CAD.t(`${k === 'Freeze' ? 'Đã đóng băng' : 'Đã làm tan'} ${names.join(', ')} trong ${vps.length} khung nhìn.`), 'ok');
      return;
    }
  });
  def('VPSCALE', ['VS', 'ZOOMXP'], 'Đặt tỉ lệ khung nhìn (1:50, 1:100, 2:1…)', function* (cad) {
    const d = cad.doc;
    const av = d.activeVp && d.activeVp();
    if (av) { // đang sửa trong khung nhìn: đặt tỉ lệ cho chính nó, giữ tâm
      const cur = CAD.Layout.scaleLabel(av.scale);
      const t = yield T(`Tỉ lệ khung nhìn (hiện ${cur}):`, { def: cur }); if (!t) return;
      const s2 = CAD.Layout.parseScale(t); if (!s2) { cad.print('Tỉ lệ không hợp lệ.', 'err'); return; }
      cad.commit('VPSCALE', () => { av.scale = s2; }); if (cad.view && cad.view.setModelFrame) cad.view.setModelFrame();
      cad.print(`Tỉ lệ khung nhìn: ${CAD.Layout.scaleLabel(s2)}.`); return;
    }
    if (!needLayout(cad)) return;
    let ids = ((yield S('Chọn khung nhìn (Enter = tất cả)')) || []).filter((id) => (d.get(id) || {}).type === 'vport');
    if (!ids.length) ids = d.entities.filter((e) => e.type === 'vport').map((e) => e.id);
    if (!ids.length) { cad.print('Layout chưa có khung nhìn (dùng MVIEW).', 'err'); return; }
    const cur = CAD.Layout.scaleLabel(d.get(ids[0]).scale);
    const t = yield T(`Tỉ lệ giấy:mô hình (hiện ${cur}; vd 1:20, 1:100, 2:1):`, { def: cur }); if (!t) return;
    const s = CAD.Layout.parseScale(t); if (!s) { cad.print('Tỉ lệ không hợp lệ.', 'err'); return; }
    cad.commit('VPSCALE', () => { for (const id of ids) d.get(id).scale = s; });
    cad.print(`Đã đặt tỉ lệ ${CAD.Layout.scaleLabel(s)} cho ${ids.length} khung nhìn.`);
  });
  def('VPFULL', ['KNRONG', 'VPEXPAND'], 'Mở rộng khung nhìn phủ cả vùng vẽ, khuyết góc khung tên', function* (cad) {
    if (!needLayout(cad)) return; const d = cad.doc; const L = d.curLayout(); const LY = CAD.Layout;
    const tb = L.ents.find((e) => e.type === 'tblock'); if (!tb) { cad.print('Layout chưa có khung tên (dùng TITLEBLOCK).', 'err'); return; }
    const vps = L.ents.filter((e) => e.type === 'vport'); if (!vps.length) { cad.print('Layout chưa có khung nhìn (dùng MVIEW).', 'err'); return; }
    let v = [...(cad.selection || [])].map((id) => d.get(id)).find((e) => e && e.type === 'vport');
    if (!v && vps.length === 1) v = vps[0];
    if (!v) { const r = yield ENT('Chọn khung nhìn cần mở rộng:', { filter: (e) => e.type === 'vport' }); if (!r) return; v = r.e; }
    const { r, cut } = LY.fullVportRect(tb);
    const np = { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 };
    cad.commit('VPFULL', () => { v.vc = LY.paperToModel(v, np); v.p = np; v.w = r.maxx - r.minx; v.h = r.maxy - r.miny; if (cut) v.cut = cut; else delete v.cut; });
    cad.print('Đã mở rộng khung nhìn ra cả vùng vẽ, chừa góc khung tên. Hình giữ nguyên vị trí trên giấy.', 'ok');
  });
  def('TITLEBLOCK', ['TB', 'KHUNGTEN', 'FRAME'], 'Chèn khung bản vẽ & khung tên theo khổ giấy', function* (cad) {
    if (!needLayout(cad)) return; const d = cad.doc; const L = d.curLayout(); const LY = CAD.Layout;
    const users = LY.userTB.list(); const kws = ['Mechanical', 'Building', 'Vertical', ...users];
    const st = yield K('Kiểu khung tên', kws, { def: vars.tbStyle && kws.includes(vars.tbStyle) ? vars.tbStyle : 'Mechanical' }); if (!st) return; vars.tbStyle = st;
    if (users.includes(st)) { // mẫu riêng đã lưu bằng TBSAVE
      cad.commit('TITLEBLOCK', () => { LY.userTB.place(d, L, st); d.rebuildIndex(); });
      cad.print(`Đã đặt khung tên mẫu "${st}" vừa khổ ${L.paper || ''} (${G.fmt(L.w, 0)}×${G.fmt(L.h, 0)} mm).`); return;
    }
    const old = L.ents.find((e) => e.type === 'tblock');
    const title = yield T('Tên bản vẽ:', { def: old ? old.f.title : '' }); if (title == null) return;
    const sty = STY_KW[st]; const S0 = LY.STYLES[sty];
    const tb = { type: 'tblock', p: { x: 0, y: 0 }, w: L.w, h: L.h, style: sty, ml: S0.ml, mo: S0.mo, f: Object.assign({}, old ? old.f : { date: new Date().toLocaleDateString('vi-VN') }, { title }) };
    cad.commit('TITLEBLOCK', () => { const s = LY.snapLayout(L); const u = LY.userTB.find(L); if (old || u) d.remove([old && old.id, u && u.e.id].filter(Boolean)); d.add(tb); LY.fitToSheet(L, s); });
    cad.print('Đã chèn khung tên ' + S0.n + '. Sửa nội dung trong bảng Thuộc tính.');
  });
  def('TBSAVE', ['LUUKHUNG', 'TBS'], 'Lưu khung tên (một khối, hoặc các nét/chữ rời) thành mẫu riêng để chọn ở Khung tên / Thiết lập trang / Layout mới', function* (cad) {
    const d = cad.doc; const LY = CAD.Layout;
    let ids = [...(cad.selection || [])].filter((id) => d.get(id));
    if (!ids.length) ids = (yield S('Chọn khung tên: một khối, hoặc các nét/chữ rời (kéo khung cửa sổ bao cả khung)')) || [];
    const ents = ids.map((id) => d.get(id)).filter((e) => e && e.type !== 'vport' && e.type !== 'tblock'); if (!ents.length) return;
    const ins = ents.length === 1 && ents[0].type === 'insert' ? ents[0] : null;
    if (!ins && ents.length < 2) { cad.print('Hãy chọn một khối, hoặc nhiều nét/chữ tạo thành khung tên.', 'err'); return; }
    cad.setHighlight(ents.map((e) => e.id));
    const users = LY.userTB.list(); let i = users.length + 1; while (users.includes('KhungTen' + i)) i++;
    const name = LY.userTB.cleanName(yield T('Tên mẫu (không dấu cách):', { def: 'KhungTen' + i })); cad.setHighlight([]); if (!name) return;
    if (['MECHANICAL', 'BUILDING', 'VERTICAL', 'NONE'].includes(name.toUpperCase())) { cad.print(`Tên "${name}" trùng kiểu có sẵn.`, 'err'); return; }
    let blkName = ins && ins.name, tmp = null;
    if (!ins) { // nét/chữ rời: gom thành một khối tạm (gốc = góc dưới trái) chỉ để lưu mẫu, bản vẽ không đổi
      const bb = ents.reduce((b, e) => { const x = E.bbox(e, d); return G.bboxValid(x) ? G.bboxUnion(b, x) : b; }, G.bboxEmpty());
      if (!G.bboxValid(bb)) { cad.print('Các đối tượng đã chọn không có kích thước.', 'err'); return; }
      blkName = 'TB_' + name; let n = 1; while (d.blocks[blkName.toUpperCase()]) blkName = 'TB_' + name + '_' + (++n);
      tmp = blkName.toUpperCase(); CAD.Blocks.define(d, blkName, { x: bb.minx, y: bb.miny }, ents);
    }
    let r; try { r = LY.userTB.save(d, blkName, name); } finally { if (tmp) { delete d.blocks[tmp]; d.blockVer = (d.blockVer || 0) + 1; } }
    if (r.err) { cad.print(r.err, 'err'); return; }
    const b = r.box; cad.print(`${r.replaced ? 'Đã thay' : 'Đã lưu'} mẫu khung tên "${r.name}" (${ins ? 'khối ' + ins.name : ents.length + ' đối tượng'}, ${G.fmt(b.maxx - b.minx, 0)}×${G.fmt(b.maxy - b.miny, 0)}). Chọn nó trong Khung tên, Thiết lập trang hoặc Layout mới.`);
  });
  /** Khung tên (khối) để sửa nội dung: đang chọn, của layout đang mở, hoặc hỏi */
  function* tbPick(cad) {
    const d = cad.doc, X = CAD.Layout.TBT; const L = d.isPaper() && !d.vpId ? d.curLayout() : null;
    let e = [...(cad.selection || [])].map((id) => d.get(id)).find((x) => x && x.type === 'insert') || (L && X.find(d, L));
    if (!e) { if (L && L.ents.some((x) => x.type === 'tblock')) { cad.print('Khung tên có sẵn: chọn khung rồi sửa nội dung trong bảng Thuộc tính.'); return null; } const r = yield ENT('Chọn khối khung tên:', { filter: (x) => x.type === 'insert' }); if (!r) return null; e = r.e; }
    const why = X.deny(d, e); if (why) { cad.print(why, 'err'); return null; } return e;
  }
  def('TBEDIT', ['TBE', 'SUAKHUNG'], 'Sửa nội dung các ô của khung tên dạng khối (mẫu riêng, khung từ bản vẽ AutoCAD)', function* (cad) {
    const e = yield* tbPick(cad); if (!e) return;
    if (cad.ui && cad.ui.tbDialog) { cad.ui.tbDialog(e); return; }
    yield* tbPoints(cad, e);
  });
  def('-TBEDIT', ['TBTEXT'], 'Sửa / thêm chữ trong khung tên bằng cách bấm vào ô', function* (cad) { const e = yield* tbPick(cad); if (e) yield* tbPoints(cad, e); });
  def('TBFIT', [], 'Chữ dài hơn ô khung tên: tự co, xuống dòng hoặc giữ nguyên', function* (cad) {
    const k = yield K('Chữ dài hơn ô', ['Shrink', 'Wrap', 'None'], { def: { s: 'Shrink', w: 'Wrap', n: 'None' }[CAD.Layout.TBT.mode()] }); if (!k) return; vars.tbFit = String(k)[0].toLowerCase(); if (cad.saveSettings) cad.saveSettings();
  });
  function* tbPoints(cad, e) {
    const d = cad.doc, X = CAD.Layout.TBT;
    for (;;) {
      const p = yield P('Bấm vào chữ cần sửa hoặc ô cần thêm chữ (Enter: xong)', { nosnap: true }); if (!isPt(p)) return;
      const o = X.hit(d, e, p);
      if (o) {
        const v = yield T(`Nội dung mới (\\P = xuống dòng, . = để trống) <${CAD.Blocks.mlOut(o.text)}>:`, { def: CAD.Blocks.mlOut(o.text) }); if (v == null) continue;
        const nv = v === '.' ? '' : CAD.Blocks.mlIn(v); if (nv !== o.text) cad.commit('TBEDIT', () => X.set(d, e, [[o, nv]])); continue;
      }
      const s = X.spot(d, e, p); const v = yield T(`Chữ cần thêm vào ô "${s.label}" (\\P = xuống dòng):`); if (!v || !v.trim()) continue;
      cad.commit('TBEDIT', () => X.add(d, e, s, CAD.Blocks.mlIn(v)));
    }
  }
  def('TBDELETE', ['XOAKHUNG'], 'Xoá một mẫu khung tên riêng đã lưu', function* (cad) {
    const LY = CAD.Layout; const users = LY.userTB.list(); if (!users.length) { cad.print('Chưa có mẫu khung tên riêng nào (lưu bằng TBSAVE).'); return; }
    const n = yield K('Mẫu cần xoá', users); if (!n) return;
    LY.userTB.remove(n); cad.print(`Đã xoá mẫu khung tên "${n}". Bản vẽ đang dùng nó không bị đổi.`);
  });
  def('MSPACE', ['MS'], 'Mở mô hình tại vùng của khung nhìn để chỉnh sửa', function* (cad) {
    const d = cad.doc; if (!needLayout(cad)) return;
    const vps = d.entities.filter((e) => e.type === 'vport'); if (!vps.length) { cad.print('Layout chưa có khung nhìn.', 'err'); return; }
    let v = vps[0];
    if (vps.length > 1) {
      const sel = [...(cad.selection || [])].map((id) => d.get(id)).find((e) => e && e.type === 'vport');
      if (sel) v = sel; else { const r = yield ENT('Chọn khung nhìn để sửa bên trong:', { filter: (e) => e.type === 'vport' }); if (!r) return; v = r.e; }
    }
    if (cad.enterVport) cad.enterVport(v); else d.setVport(v.id);
  });
  def('MSPACEMODEL', ['MSM'], 'Mở vùng của khung nhìn trong tab Model', function* (cad) {
    const d = cad.doc; if (!needLayout(cad)) return;
    const vps = d.entities.filter((e) => e.type === 'vport'); if (!vps.length) { cad.print('Layout chưa có khung nhìn.', 'err'); return; }
    let v = [...(cad.selection || [])].map((id) => d.get(id)).find((e) => e && e.type === 'vport') || vps[0];
    if (vps.length > 1 && !(cad.selection || new Set()).size) { const r = yield ENT('Chọn khung nhìn:', { filter: (e) => e.type === 'vport' }); if (!r) return; v = r.e; }
    const win = CAD.Layout.vportWindow(v); vars.lastLayout = d.space; goSpace(cad, 'MODEL');
    if (cad.view && cad.view.zoomBox) cad.view.zoomBox(win, 0);
    cad.print(`Đang ở Model, vùng của khung nhìn ${CAD.Layout.scaleLabel(v.scale)}. Gõ PS để quay lại ${vars.lastLayout}.`);
  });
  def('PSPACE', ['PS'], 'Về không gian giấy / quay lại layout', function* (cad) {
    const d = cad.doc; if (d.vpId) { leaveVp(cad); if (cad.print) cad.print('Về không gian giấy.'); return; }
    const n = vars.lastLayout && d.layoutByName(vars.lastLayout) ? vars.lastLayout : (d.layouts[0] || {}).name;
    if (!n) { cad.print('Chưa có layout. Gõ LAYOUT → New.', 'err'); return; } goSpace(cad, n);
  });

  /* ================= DUNG SAI CƠ KHÍ ================= */
  const TOL_KW = { Symmetric: 'sym', Deviation: 'dev', Limits: 'limits', Fit: 'fit', Basic: 'basic', None: 'none' };
  /** Hỏi thông số dung sai kích thước; trả về đối tượng tol hoặc undefined khi huỷ */
  function* askDimTol(cad, sample) {
    const k = yield K('Kiểu dung sai', Object.keys(TOL_KW), { def: vars.tolKw || 'Deviation' }); if (!k) return undefined;
    vars.tolKw = k; const mode = TOL_KW[k]; const t = { mode };
    if (mode === 'sym') { const v = yield N('Dung sai ± (mm)', { def: vars.tolUp != null ? Math.abs(vars.tolUp) : 0.1 }); if (typeof v !== 'number') return undefined; t.up = Math.abs(v); vars.tolUp = t.up; }
    if (mode === 'dev' || mode === 'limits') {
      const u = yield N('Sai lệch trên (mm, vd +0.021)', { def: vars.tolUp != null ? vars.tolUp : 0.1 }); if (typeof u !== 'number') return undefined;
      const l = yield N('Sai lệch dưới (mm, vd -0.013 hoặc 0)', { def: vars.tolLo != null ? vars.tolLo : 0 }); if (typeof l !== 'number') return undefined;
      t.up = Math.max(u, l); t.lo = Math.min(u, l); vars.tolUp = t.up; vars.tolLo = t.lo;
    }
    if (mode === 'fit') {
      for (;;) {
        const c = yield T('Miền dung sai ISO 286 (lỗ: H7, F8, JS9…; trục: g6, k6, h7…; lắp ghép: H7/g6):', { def: vars.tolFit || 'H7' }); if (!c) return undefined;
        const code = c.trim(); const parts = code.split('/'); const D = sample ? E.dimValue(sample) : 10;
        const okCode = parts.length === 1 ? !!CAD.ISO286.deviations(code, D) : !!CAD.ISO286.fit(code, D);
        if (!okCode) { cad.print(`"${code}" không hợp lệ hoặc ngoài bảng ISO 286 cho kích thước ${G.fmt(D, 3)} mm.`, 'err'); continue; }
        t.fit = code; vars.tolFit = code; break;
      }
      if (!t.fit.includes('/')) { const s = yield K('Hiện giá trị sai lệch kèm ký hiệu?', ['Yes', 'No'], { def: vars.tolShow || 'Yes' }); vars.tolShow = s || 'Yes'; t.showDev = vars.tolShow === 'Yes'; }
    }
    return t;
  }
  def('DIMTOL', ['DTOL', 'DIMTOLERANCE', 'DUNGSAI'], 'Ghi dung sai cho kích thước (±, sai lệch, giới hạn, ISO 286, lý thuyết)', function* (cad) {
    const ids = editableIds(cad, (yield S('Chọn kích thước cần ghi dung sai')) || []).filter((id) => { const e = cad.doc.get(id); return e && e.type === 'dim' && e.dt !== 'angular'; });
    if (!ids.length) { cad.print('Không có kích thước dài/bán kính/đường kính nào được chọn.', 'err'); return; }
    const t = yield* askDimTol(cad, cad.doc.get(ids[0])); if (!t) return;
    cad.commit('DIMTOL', () => { for (const id of ids) { const e = cad.doc.get(id); if (t.mode === 'none') delete e.tol; else e.tol = Object.assign({}, t); } });
    const e0 = cad.doc.get(ids[0]); const dv = CAD.Tol.dimDeviation(e0);
    if (dv) { const v = E.dimValue(e0); cad.print(`Đã ghi dung sai cho ${ids.length} kích thước. Ví dụ ${G.fmt(v, 3)}: lớn nhất ${G.fmt(v + dv.up, 4)}, nhỏ nhất ${G.fmt(v + dv.lo, 4)}, dung sai ${G.fmt(dv.up - dv.lo, 4)} mm.`); }
    else cad.print(`Đã cập nhật ${ids.length} kích thước.`);
  });

  const GDT_KW = { Straightness: 'straightness', Flatness: 'flatness', Circularity: 'circularity', Cylindricity: 'cylindricity', ProfileLine: 'profileLine', ProfileSurface: 'profileSurface', Parallelism: 'parallelism', Perpendicularity: 'perpendicularity', Angularity: 'angularity', Position: 'position', Concentricity: 'concentricity', Symmetry: 'symmetry', Runout: 'circularRunout', TotalRunout: 'totalRunout' };
  const MOD_KW = { None: '', MMC: 'M', LMC: 'L', Projected: 'P', Free: 'F' };
  def('TOLERANCE', ['TOL', 'GDT', 'FCF'], 'Khung dung sai hình học GD&T (ISO 1101)', function* (cad) {
    let rows = vars.pendingFcf; vars.pendingFcf = null;
    if (!rows && cad.ui && cad.ui.tolDialog) { cad.ui.tolDialog(); return; } // giống AutoCAD: mở hộp thoại
    if (!rows) rows = yield* askTol(cad);
    if (!rows.length) return;
    const h = (cad.doc.dimStyle.dimtxt || 2.5) * (cad.doc.dimStyle.dimscale || 1);
    const mk = (p) => ({ type: 'fcf', p: G.copy(p), rot: 0, h, rows: rows.map((r) => Object.assign({}, r, { datums: (r.datums || []).slice() })) });
    const p = yield P('Chỉ định vị trí khung dung sai', { nofar: true, preview: (c) => [Object.assign(mk(c), { _c: '#9fc5ff' })] }); if (!isPt(p)) return;
    cad.commit('TOLERANCE', () => cad.doc.add(mk(p)));
    cad.print('Đã đặt khung: ' + rows.map((r) => `${CAD.Tol.GDT[r.sym].n} ${r.dia ? 'Ø' : ''}${r.tol}${r.mod ? ' (' + r.mod + ')' : ''}${r.datums.length ? ' | ' + r.datums.join('|') : ''}`).join(' / '));
  });

  def('ISOFIT', ['FIT', 'LAPGHEP'], 'Tra dung sai & lắp ghép ISO 286', function* (cad) {
    if (cad.ui && cad.ui.fitDialog && !cad.noDialog) { cad.ui.fitDialog(); return; }
    const c = yield T('Lắp ghép hoặc miền dung sai (vd H7/g6, H7, k6):', { def: vars.fitCode || 'H7/g6' }); if (!c) return; vars.fitCode = c.trim();
    const D = yield N('Kích thước danh nghĩa (mm, ≤ 3150)', { def: vars.fitD || 25 }); if (typeof D !== 'number') return; vars.fitD = D;
    const I = CAD.ISO286; const fm = (v) => (v > 0 ? '+' : '') + G.fmt(v, 0) + ' µm';
    if (vars.fitCode.includes('/')) {
      const f = I.fit(vars.fitCode, D); if (!f) { cad.print('Không tra được (kiểm tra ký hiệu và kích thước).', 'err'); return; }
      const [a, b] = vars.fitCode.split('/');
      cad.print(`Ø${D} ${a}: ES ${fm(f.hole.up)}, EI ${fm(f.hole.lo)} (IT ${f.hole.it} µm)  →  lỗ ${G.fmt(D + f.hole.lo / 1000, 3)} … ${G.fmt(D + f.hole.up / 1000, 3)}`);
      cad.print(`Ø${D} ${b}: es ${fm(f.shaft.up)}, ei ${fm(f.shaft.lo)} (IT ${f.shaft.it} µm)  →  trục ${G.fmt(D + f.shaft.lo / 1000, 3)} … ${G.fmt(D + f.shaft.up / 1000, 3)}`);
      const s = (v, pos, neg) => (v >= 0 ? `${pos} ${G.fmt(v, 0)} µm` : `${neg} ${G.fmt(-v, 0)} µm`);
      cad.print(`${f.typeName}: ${s(f.maxClearance, 'độ hở lớn nhất', 'độ dôi nhỏ nhất')}, ${s(f.minClearance, 'độ hở nhỏ nhất', 'độ dôi lớn nhất')}.`);
    } else {
      const d = I.deviations(vars.fitCode, D); if (!d) { cad.print('Không tra được (kiểm tra ký hiệu và kích thước).', 'err'); return; }
      cad.print(`Ø${D} ${vars.fitCode}: sai lệch trên ${fm(d.up)}, dưới ${fm(d.lo)}, dung sai IT ${d.it} µm → ${G.fmt(D + d.lo / 1000, 4)} … ${G.fmt(D + d.up / 1000, 4)} mm`);
    }
  });

  /* ================= CHUỖI KÍCH THƯỚC ================= */
  const fmm = (v, d = 3) => (v > 0 ? '+' : v < 0 ? '−' : '±') + G.fmt(Math.abs(v), d);
  /** Báo cáo chuỗi kích thước (các dòng chữ) */
  function stackReport(r) {
    const W = r.wc, R = r.rss, d = 4; const out = [];
    out.push(`Khâu khép kín A0: danh nghĩa ${G.fmt(W.nom, d)} mm (${r.links.length} khâu: ${r.links.filter((l) => l.dir > 0).length} tăng, ${r.links.filter((l) => l.dir < 0).length} giảm).`);
    out.push(`Cực đại–cực tiểu: A0 = ${G.fmt(W.nom, d)} ${fmm(W.up, d)}/${fmm(W.lo, d)} → ${G.fmt(W.min, d)} … ${G.fmt(W.max, d)} mm, T0 = ${G.fmt(W.T, d)} mm.`);
    out.push(`Xác suất (RSS${r.k !== 1 ? ' ×' + G.fmt(r.k, 2) : ''}, ±3σ): trung bình ${G.fmt(R.mean, d)}, T0 = ${G.fmt(R.T, d)} mm → ${G.fmt(R.min, d)} … ${G.fmt(R.max, d)} mm (σ = ${G.fmt(R.sigma, d)}).`);
    if (r.spec) {
      const S = r.spec; const lim = `${isFinite(S.min) ? G.fmt(S.min, d) : '−∞'} … ${isFinite(S.max) ? G.fmt(S.max, d) : '+∞'}`;
      out.push(`Yêu cầu ${lim}: cực đại–cực tiểu ${S.wcOk ? 'ĐẠT' : 'KHÔNG ĐẠT'}; xác suất ${S.rssOk ? 'ĐẠT' : 'KHÔNG ĐẠT'}; tỉ lệ đạt ước tính ${G.fmt(S.yield * 100, 4)} % (${G.fmt(S.ppm, 0)} ppm hỏng).`);
    }
    const top = r.links.reduce((a, b) => (b.T > a.T ? b : a), r.links[0]);
    if (top && top.T > 0) out.push(`Khâu ảnh hưởng nhiều nhất: ${top.name || '#' + (r.links.indexOf(top) + 1)} (${G.fmt(top.pWC, 1)} % theo cực đại–cực tiểu, ${G.fmt(top.pRSS, 1)} % theo xác suất).`);
    return out;
  }
  /** Bảng kết quả trên bản vẽ (đường + chữ), góc trên trái tại p */
  function stackTable(p, r, h) {
    const t = (s) => CAD.t(s);
    const cols = [[3, '#'], [14, t('Khâu')], [6, t('Hướng')], [10, t('Danh nghĩa')], [14, t('Sai lệch')], [9, t('Dung sai')], [15, t('Đóng góp % (WC | RSS)')]];
    const rows = [cols.map((c) => c[1])];
    r.links.forEach((l, i) => rows.push([String(i + 1), l.name || '', l.dir > 0 ? t('tăng') : t('giảm'), G.fmt(l.nom, 3), `${fmm(l.up)} / ${fmm(l.lo)}`, G.fmt(l.T, 3), `${G.fmt(l.pWC, 1)} | ${G.fmt(l.pRSS, 1)}`]));
    const W = r.wc, R = r.rss;
    rows.push(['A0', t('Cực đại–cực tiểu'), '', G.fmt(W.nom, 3), `${fmm(W.up)} / ${fmm(W.lo)}`, G.fmt(W.T, 3), `${G.fmt(W.min, 3)} … ${G.fmt(W.max, 3)}`]);
    rows.push(['A0', t('Xác suất (RSS)'), '', G.fmt(W.nom, 3), `${fmm(R.up)} / ${fmm(R.lo)}`, G.fmt(R.T, 3), `${G.fmt(R.min, 3)} … ${G.fmt(R.max, 3)}`]);
    if (r.spec) { const S = r.spec; rows.push(['', t('Yêu cầu'), '', '', `${isFinite(S.min) ? G.fmt(S.min, 3) : '−∞'} … ${isFinite(S.max) ? G.fmt(S.max, 3) : '+∞'}`, '', `${t(S.wcOk ? 'Đạt' : 'Không đạt')} | ${G.fmt(S.yield * 100, 2)} %`]); }
    const rh = 2 * h, ents = []; const wsum = cols.reduce((a, c) => a + c[0], 0) * h; const H = rows.length * rh;
    const L = (x1, y1, x2, y2) => ents.push({ type: 'line', p1: { x: p.x + x1, y: p.y - y1 }, p2: { x: p.x + x2, y: p.y - y2 } });
    for (let i = 0; i <= rows.length; i++) L(0, i * rh, wsum, i * rh);
    let x = 0; for (let j = 0; j <= cols.length; j++) { L(x, 0, x, H); if (j < cols.length) x += cols[j][0] * h; }
    rows.forEach((row, i) => { let cx = 0; row.forEach((s, j) => { const w = cols[j][0] * h; if (s) ents.push({ type: 'text', p: { x: p.x + cx + w / 2, y: p.y - (i + 0.5) * rh }, h: i === 0 ? h * 0.9 : h * 0.8, rot: 0, text: s, ha: 1, va: 2 }); cx += w; }); });
    return ents;
  }
  def('STACKUP', ['TOLSTACK', 'CHUOIKT', 'CHUOIKICHTHUOC'], 'Tính chuỗi kích thước (tolerance stack-up): cực đại–cực tiểu và xác suất', function* (cad) {
    let pend = vars.pendingStack; vars.pendingStack = null;
    if (!pend) {
      if (cad.ui && cad.ui.stackDialog && !cad.noDialog) { cad.ui.stackDialog(); return; }
      const ids = ((yield S('Chọn các kích thước của chuỗi (theo thứ tự)')) || []).filter((id) => { const e = cad.doc.get(id); return e && e.type === 'dim' && e.dt !== 'angular'; });
      if (ids.length < 2) { cad.print('Cần ít nhất 2 kích thước dài/đường kính.', 'err'); return; }
      const links = ids.map((id) => CAD.Tol.linkFromDim(cad.doc.get(id)));
      const noTol = links.filter((l) => !l.hasTol).length; if (noTol) cad.print(CAD.t(`Lưu ý: ${noTol} kích thước chưa ghi dung sai (tính là 0).`));
      for (let i = 0; i < links.length; i++) {
        const k = yield K(CAD.t(`Khâu ${i + 1} (${links[i].name}) là khâu`), ['Increase', 'Decrease'], { def: 'Increase' }); if (!k) return;
        links[i].dir = k === 'Decrease' ? -1 : 1;
      }
      const sp = yield T('Giới hạn khâu khép kín "nhỏ nhất,lớn nhất" (mm, Enter = bỏ qua):', { def: '' });
      let spec = null; if (sp && sp.trim()) { const m = sp.split(/[,;\s]+/).map(Number); if (m.length >= 2 && m.every(isFinite)) spec = { min: Math.min(m[0], m[1]), max: Math.max(m[0], m[1]) }; else cad.print('Giới hạn không hợp lệ — bỏ qua.', 'err'); }
      pend = { links, spec };
    }
    const r = CAD.Tol.stack(pend.links, { spec: pend.spec, k: pend.k }); if (!r) { cad.print('Chuỗi không có khâu nào.', 'err'); return; }
    vars.lastStack = r;
    for (const line of stackReport(r)) cad.print(CAD.t(line), r.spec && !r.spec.wcOk && line.includes('KHÔNG') ? 'err' : undefined);
    const place = pend.place != null ? pend.place : (yield K('Ghi bảng kết quả lên bản vẽ?', ['Yes', 'No'], { def: 'No' })) === 'Yes';
    if (!place) return r;
    const h = (cad.doc.dimStyle.dimtxt || 2.5) * (cad.doc.dimStyle.dimscale || 1);
    const p = yield P('Góc trên trái của bảng', { preview: (c) => stackTable(c, r, h).map((x) => Object.assign(x, { _c: '#9fc5ff' })) }); if (!isPt(p)) return r;
    cad.commit('STACKUP', () => { for (const x of stackTable(p, r, h)) cad.doc.add(x); });
    return r;
  });

  /* ================= MẶT CẮT ================= */
  vars.hatchPat = 'ANSI31'; vars.hatchScale = 1; vars.hatchAng = 0; vars.hatchAssoc = true; vars.hpIsl = 1; // kiểu đảo: 0 Normal, 1 Outer, 2 Ignore (HPISLANDDETECTION)
  const ISL = ['Normal', 'Outer', 'Ignore'];
  vars.hpSpace = 1; vars.hpDbl = false; vars.hatchBg = null; // mẫu User defined: bước nét (HPSPACE), hai chiều (HPDOUBLE); màu nền của mẫu (HPBACKGROUNDCOLOR), null: không
  /** Hỏi góc, bước nét, hai chiều của mẫu User defined. cur: { ang (độ), space, dbl } → như cur | null */
  function* askUser(cur) {
    const ang = yield A('Góc của các nét', { def: cur.ang }); if (typeof ang !== 'number') return null;
    const space = yield N('Bước nét (khoảng cách giữa các nét)', { def: cur.space }); if (typeof space !== 'number') return null;
    if (!(space > 0)) return { bad: true };
    const k = yield K('Tô hai chiều (thêm các nét vuông góc)?', ['Yes', 'No'], { def: cur.dbl ? 'Yes' : 'No' }); return k ? { ang, space, dbl: k === 'Yes' } : null;
  }
  const bgName = (c) => (c == null ? CAD.t('không') : String(c));
  /** Hỏi màu nền của mẫu → số ACI | '#rrggbb' | null (không có) | undefined (bỏ qua, nhập sai) */
  function* askBg(cad, cur) {
    const t = String((yield T('Màu nền của mẫu (số ACI, R,G,B hoặc #rrggbb; dấu chấm = không có)', { def: cur == null ? '.' : String(cur) })) || '').trim(); if (!t) return undefined;
    if (t === '.' || /^none$/i.test(t)) return null; if (/^\d{1,3}$/.test(t) && +t >= 1 && +t <= 255) return +t; const c = /^\d{1,3}$/.test(t) ? null : parseColor(t); if (c) return c; cad.print('Màu không hợp lệ.', 'err'); return undefined;
  }
  const isUserName = (u) => CAD.Hatch.isUser(u) || ((u === 'U' || u === 'USER') && !CAD.Hatch.PATTERNS[u]);
  /** Dung sai khe hở của đường bao (HPGAPTOL): tuỳ chọn của phần mềm, không lưu trong bản vẽ */
  const gapTol = (cad) => (cad.opt ? cad.opt.gapTol : vars.gapTol) || 0;
  function* askGap(cad) { const v = yield N('Dung sai khe hở của đường bao (0 = phải kín hẳn)', { def: gapTol(cad) }); if (typeof v !== 'number') return; if (v < 0 || v > 5000) { cad.print(CAD.t(`Phải nằm trong khoảng ${0}–${5000}.`), 'err'); return; } if (cad.opt) CAD.Options.set(cad, 'gapTol', v); else vars.gapTol = v; }
  const sayGap = (cad, r) => { if (r && r.gap) cad.print(CAD.t(`Đường bao chưa kín: đã nối khe hở trong dung sai ${G.fmt(r.gap, 4)}.`)); };
  const noRegion = (cad) => cad.print(gapTol(cad) ? 'Không tìm thấy vùng kín bao quanh điểm này (hãy kiểm tra các khe hở hoặc thu phóng để thấy toàn bộ biên).' : 'Không tìm thấy vùng kín bao quanh điểm này (hãy thu phóng để thấy toàn bộ biên; biên có khe hở thì đặt dung sai bằng từ khoá Gap hoặc HPGAPTOL).', 'err');
  function* askIsl(def) { const k = yield K('Kiểu đảo (Normal: tô xen kẽ; Outer: chỉ vùng ngoài cùng; Ignore: tô cả đảo)', ISL, { def: ISL[def || 0] }), i = ISL.indexOf(k); return i < 0 ? null : i; }
  /** Hỏi gốc mẫu tô → { x, y } | { c: góc khung biên } | null */
  function* askOrigin(cur) {
    const KW = { 'World zero': { x: 0, y: 0 }, 'bottom Left': { c: 'BL' }, 'bottom Right': { c: 'BR' }, 'top rIght': { c: 'TR' }, 'top lEft': { c: 'TL' }, Center: { c: 'C' } };
    const r = yield P(CAD.t('Gốc mẫu tô hiện tại: ') + (cur.c ? CAD.t('theo khung biên') : `${G.fmt(cur.x, 4)}, ${G.fmt(cur.y, 4)}`) + '. ' + CAD.t('Chọn gốc mới, hoặc góc của khung biên'), { keywords: Object.keys(KW) }); return isPt(r) ? { x: r.x, y: r.y } : KW[r] || null;
  }
  const orgOf = (o, loops) => (o.c ? CAD.Hatch.cornerOf(loops, o.c) : { x: o.x, y: o.y });
  /** Đối tượng có thể chứa chữ (chừa khung chữ khi tô) */
  const textCands = (L) => L.filter((e) => e.type === 'text' || e.type === 'dim' || e.type === 'insert');
  vars.grad = { name: 'LINEAR', c1: '#0000ff', c2: '#ffff00', shift: 0 }; vars.gradAng = 0;
  /** Màu nhập: #rrggbb | r,g,b | số ACI 1–255 */
  const parseColor = (s) => {
    const t = String(s || '').trim(); let m;
    if ((m = /^#?([0-9a-f]{6})$/i.exec(t))) return '#' + m[1].toLowerCase();
    if ((m = /^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/.exec(t)) && [m[1], m[2], m[3]].every((v) => +v <= 255)) return '#' + [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, '0')).join('');
    if (/^\d{1,3}$/.test(t) && +t >= 1 && +t <= 255) return CAD.ACI[+t];
    return null;
  };
  CAD.parseColor = parseColor;
  /** Gốc mẫu tô mặc định (HPORIGIN) tại điểm p của bản vẽ: lưu theo UCS như AutoCAD; null: về gốc */
  const putOrg = (d, p) => { const q = p ? UC.toL(UC.cur(d), p) : { x: 0, y: 0 }; if (Math.hypot(q.x, q.y) > 1e-12) d.hpOrg = { x: q.x, y: q.y }; else delete d.hpOrg; };
  function* hatchCmd(cad, grad) {
    const H = CAD.Hatch; let loops = []; const groups = []; let org = G.copy(UC.toW(UC.cur(cad.doc), cad.doc.hpOrg || { x: 0, y: 0 })); // HPORIGIN tính theo UCS
    const mkH = () => {
      const h = { type: 'hatch', loops: loops.map((l) => l.map((p) => ({ ...p }))), scale: vars.hatchScale, ang: G.rad(grad ? vars.gradAng : vars.hatchAng), org: grad || !loops.length ? { x: 0, y: 0 } : orgOf(org, loops) }; if (vars.hpIsl) h.isl = vars.hpIsl;
      if (grad) { h.pat = 'SOLID'; h.grad = Object.assign({}, vars.grad); } else { if (H.isUser(vars.hatchPat)) H.setUser(h, { space: vars.hpSpace, dbl: vars.hpDbl }); else H.setPattern(h, vars.hatchPat); H.setTurn(h, H.ucsTurn(cad.doc)); H.setBg(h, vars.hatchBg); }
      return h;
    };
    const candidates = () => {
      const vb = cad.view && cad.view.viewBox ? cad.view.viewBox() : null;
      return (vb ? CAD.Spatial.query(cad.doc, cad.doc.entities, vb) : cad.doc.entities).filter((e) => cad.doc.isVisible(e) && e.type !== 'hatch');
    };
    const status = () => cad.print(grad
      ? `Gradient: ${vars.grad.name} (${H.GRADS[vars.grad.name] || ''}), ${vars.grad.one ? `một màu ${vars.grad.c1}, độ sáng ${G.fmt(vars.grad.tint == null ? 0.75 : vars.grad.tint, 2)}` : `màu ${vars.grad.c1} → ${vars.grad.c2}`}, góc ${vars.gradAng}°, ${vars.grad.shift ? 'lệch tâm' : 'căn giữa'}, liên kết: ${vars.hatchAssoc ? 'có' : 'không'}, kiểu đảo: ${ISL[vars.hpIsl]}.`
      : H.isUser(vars.hatchPat) ? `Mẫu: User defined, bước nét: ${G.fmt(vars.hpSpace, 6)}, góc: ${vars.hatchAng}°, hai chiều: ${vars.hpDbl ? 'có' : 'không'}, màu nền: ${bgName(vars.hatchBg)}, liên kết: ${vars.hatchAssoc ? 'có' : 'không'}, kiểu đảo: ${ISL[vars.hpIsl]}.`
      : vars.hatchBg != null ? `Mẫu: ${vars.hatchPat}, tỉ lệ: ${vars.hatchScale}, góc: ${vars.hatchAng}°, màu nền: ${bgName(vars.hatchBg)}, liên kết: ${vars.hatchAssoc ? 'có' : 'không'}, kiểu đảo: ${ISL[vars.hpIsl]}.`
      : `Mẫu: ${vars.hatchPat}, tỉ lệ: ${vars.hatchScale}, góc: ${vars.hatchAng}°, liên kết: ${vars.hatchAssoc ? 'có' : 'không'}, kiểu đảo: ${ISL[vars.hpIsl]}.`);
    status();
    if (!grad) cad.print(`Mẫu có sẵn: ${Object.keys(H.PATTERNS).join(', ')}`);
    const kws = grad ? ['Select', 'Type', 'Color', 'One', 'Angle', 'Centered', 'Associative', 'Islands', 'Gap', 'Undo'] : ['Select', 'Pattern', 'usEr defined', 'Scale', 'Angle', 'Origin', 'baCkground color', 'Associative', 'Islands', 'Gap', 'Undo'];
    const user = function* () { const o = yield* askUser({ ang: vars.hatchAng, space: vars.hpSpace, dbl: vars.hpDbl }); if (o && o.bad) cad.print('Phải lớn hơn 0.', 'err'); else if (o) { vars.hatchPat = H.USER; vars.hatchAng = o.ang; vars.hpSpace = o.space; vars.hpDbl = o.dbl; status(); } };
    for (;;) {
      const r = yield P('Chọn điểm bên trong vùng kín (Enter để kết thúc)', { keywords: kws, nosnap: true, preview: () => (loops.length ? [Object.assign(mkH(), grad ? {} : { _c: '#9fc5ff' })] : []) });
      if (r == null) break;
      if (r === 'Pattern') {
        const k = yield T(`Tên mẫu (${Object.keys(H.PATTERNS).length} mẫu, PATLOAD để nạp file .pat)`, { def: vars.hatchPat });
        const u = String(k || '').trim().toUpperCase(); if (!u) continue; if (isUserName(u)) { yield* user(); continue; }
        if (H.PATTERNS[u]) { vars.hatchPat = u; status(); } else cad.print(`Không có mẫu "${u}". Dùng PATLOAD để nạp file .pat.`, 'err');
        continue;
      }
      if (r === 'Type') { const k = yield K('Kiểu gradient', Object.keys(H.GRADS), { def: vars.grad.name }); if (k) { vars.grad.name = k; status(); } continue; }
      if (r === 'Color') {
        for (const key of vars.grad.one ? ['c1'] : ['c1', 'c2']) {
          const t = yield T(`Màu ${key === 'c1' ? 1 : 2} (#rrggbb, R,G,B hoặc số ACI)`, { def: vars.grad[key] });
          const c = parseColor(t); if (c) vars.grad[key] = c; else if (t) cad.print('Màu không hợp lệ.', 'err');
        }
        if (vars.grad.one) { const v = yield N('Độ sáng 0…1 (0 = pha đen, 0.5 = giữ màu, 1 = pha trắng)', { def: vars.grad.tint == null ? 0.75 : vars.grad.tint }); if (typeof v === 'number') vars.grad.tint = Math.min(1, Math.max(0, v)); }
        status(); continue;
      }
      if (r === 'One') { vars.grad.one = !vars.grad.one; if (vars.grad.one && vars.grad.tint == null) vars.grad.tint = 0.75; status(); continue; }
      if (r === 'Centered') { vars.grad.shift = vars.grad.shift ? 0 : 0.25; status(); continue; }
      if (r === 'Associative') { vars.hatchAssoc = !vars.hatchAssoc; status(); continue; }
      if (r === 'usEr defined') { yield* user(); continue; }
      if (r === 'baCkground color') { const c = yield* askBg(cad, vars.hatchBg); if (c !== undefined) { vars.hatchBg = c; status(); } continue; }
      if (r === 'Scale' && H.isUser(vars.hatchPat)) { const k = yield N('Bước nét (khoảng cách giữa các nét)', { def: vars.hpSpace }); if (typeof k === 'number' && k > 0) vars.hpSpace = k; continue; }
      if (r === 'Scale') { const k = yield N('Tỉ lệ mẫu', { def: vars.hatchScale }); if (typeof k === 'number' && k > 0) vars.hatchScale = k; continue; }
      if (r === 'Angle') { const k = yield A(grad ? 'Góc gradient' : 'Góc mẫu', { def: grad ? vars.gradAng : vars.hatchAng }); if (typeof k === 'number') { if (grad) vars.gradAng = k; else vars.hatchAng = k; } continue; }
      if (r === 'Gap') { yield* askGap(cad); continue; }
      if (r === 'Undo') { const g = groups.pop(); if (g) loops = g.prev; continue; }
      if (r === 'Islands') { const v = yield* askIsl(vars.hpIsl); if (v != null) { vars.hpIsl = v; if (loops.length) loops = H.setIsl({ loops, isl: v ? 0 : 1 }, v).loops; for (const g of groups) if (g.prev.length) g.prev = H.setIsl({ loops: g.prev, isl: v ? 0 : 1 }, v).loops; status(); } continue; }
      if (r === 'Origin') { const o = yield* askOrigin(org); if (o) { org = o; if (!o.c && (yield K('Lưu làm gốc mặc định của bản vẽ này?', ['Yes', 'No'], { def: 'No' })) === 'Yes') cad.commit('HPORIGIN', () => putOrg(cad.doc, o)); } continue; }
      if (r === 'Select') {
        const ids = (yield S('Chọn đối tượng làm đường bao (đa tuyến kín, đường tròn, khối, các nét khép kín)', { noPre: true })) || [], s = H.selLoops(ids.map((id) => cad.doc.get(id)), cad.doc, gapTol(cad));
        sayGap(cad, s); if (s) { groups.push({ prev: loops, sel: [...s.ids], gap: s.gap }); loops = loops.concat(vars.hpIsl ? H.roles(s.loops).map((f, i) => H.setF(s.loops[i], f)) : s.loops); } cad.print(s ? `Đã thêm ${s.loops.length} đường bao.` : 'Không có đối tượng kín nào.'); continue;
      }
      if (!isPt(r)) continue;
      if (loops.length && H.inside(H.polys({ loops, isl: vars.hpIsl }), r)) { cad.print('Vùng này đã được chọn.'); continue; }
      const cs = candidates(), res = H.findRegion(cad.doc, r, cs.filter((e) => e.type !== 'text' && e.type !== 'dim'), { gap: gapTol(cad) }, textCands(cs));
      if (!res && H.findBoundary.tooBig) { cad.print(`Vùng quanh điểm này có quá nhiều nét (${H.findBoundary.tooBig} đoạn, kể cả nét trong khối) — hãy phóng to vào vùng cần tô rồi chọn lại.`, 'err'); continue; }
      if (!res) { noRegion(cad); continue; } sayGap(cad, res);
      groups.push({ prev: loops, gap: res.gap, seed: { x: r.x, y: r.y }, src: res.src, outer: res.outer, opt: res.opt }); loops = H.mergeLoops(loops, res.all, vars.hpIsl);
      cad.print(`Đã tìm thấy vùng: diện tích ${G.fmt(res.area, cad.prec)}${res.loops.length > 1 ? `, ${res.loops.length - 1} đảo` : ''}.`);
    }
    if (!loops.length) return;
    const h = mkH();
    if (vars.hatchAssoc) {
      const seeds = groups.filter((g) => g.seed).map((g) => g.seed), src = [...new Set(groups.flatMap((g) => g.src || []))], sel = [...new Set(groups.flatMap((g) => g.sel || []))];
      const outer = groups.filter((g) => g.seed).map((g) => g.outer || []);
      const req = new Set([...src, ...sel]), op = [...new Set(groups.flatMap((g) => g.opt || []))].filter((x) => !req.has(x));
      if (src.length || sel.length) { h.assoc = Object.assign({ seeds, outer, src, sel }, op.length ? { opt: op } : {}, groups.some((g) => g.gap) ? { gap: Math.max(...groups.map((g) => g.gap || 0)) } : {}); H.stampAssoc(h, new Map(cad.doc.entities.map((e) => [e.id, e])), cad.doc); }
    }
    // nằm ngay dưới đường bao của nó như AutoCAD (HPDRAWORDER = 3): không che nét biên, chữ trong vùng
    const near = new Set(groups.flatMap((g) => [...(g.src || []), ...(g.sel || []), ...(g.opt || [])]));
    cad.commit(grad ? 'GRADIENT' : 'HATCH', () => cad.doc.addAt(h, near.size ? cad.doc.entities.findIndex((e) => near.has(e.id)) : -1));
    cad.print(`Đã tạo ${grad ? 'mặt tô gradient ' + h.grad.name : 'mặt cắt ' + (H.isUser(h.pat) ? 'User defined' : h.pat)}${h.assoc ? ' (liên kết)' : ''}, diện tích = ${G.fmt(E.area(h), cad.prec)}`);
  }
  def('HATCH', ['H', 'BH', 'BHATCH'], 'Tô mặt cắt (chọn điểm trong vùng kín)', function* (cad) { yield* hatchCmd(cad, false); });
  /* BOUNDARY: bấm vào trong vùng kín → đa tuyến kín hoặc vùng, mỗi đường bao (kể cả đảo, đảo trong đảo) một đối tượng như AutoCAD; đối tượng gốc giữ nguyên */
  vars.boundType = 'Polyline'; vars.boundIsl = true;
  def('BOUNDARY', ['BO', 'BPOLY', '-BOUNDARY'], 'Tạo đa tuyến kín hoặc vùng từ đường bao quanh điểm chọn', function* (cad) {
    const H = CAD.Hatch, found = []; const say = () => cad.print(`Kiểu đối tượng: ${vars.boundType === 'Region' ? 'Region' : 'Polyline'}, dò đảo: ${vars.boundIsl ? 'có' : 'không'}.`); say();
    const near = () => { const vb = cad.view && cad.view.viewBox ? cad.view.viewBox() : null; return (vb ? CAD.Spatial.query(cad.doc, cad.doc.entities, vb) : cad.doc.entities).filter((e) => cad.doc.isVisible(e) && !['hatch', 'text', 'dim'].includes(e.type)); };
    for (;;) {
      const r = yield P('Chọn điểm bên trong vùng kín (Enter để kết thúc)', { keywords: ['Type', 'Islands', 'Gap', 'Undo'], nosnap: true, preview: () => found.flat().map((l) => Object.assign(mk.pline(l, true), { _c: '#9fc5ff' })) });
      if (r == null) break;
      if (r === 'Type') { const k = yield K('Kiểu đối tượng tạo ra', ['Polyline', 'Region'], { def: vars.boundType }); if (k) vars.boundType = k; say(); continue; }
      if (r === 'Islands') { vars.boundIsl = !vars.boundIsl; say(); continue; }
      if (r === 'Gap') { yield* askGap(cad); continue; }
      if (r === 'Undo') { found.pop(); continue; }
      if (!isPt(r)) continue;
      if (found.some((L) => H.inside(H.polys({ loops: L }), r))) { cad.print('Vùng này đã được chọn.'); continue; }
      const q = H.findRegion(cad.doc, r, near(), { gap: gapTol(cad) });
      if (!q && H.findBoundary.tooBig) { cad.print(`Vùng quanh điểm này có quá nhiều nét (${H.findBoundary.tooBig} đoạn, kể cả nét trong khối) — hãy phóng to vào vùng cần tô rồi chọn lại.`, 'err'); continue; }
      if (!q) { noRegion(cad); continue; } sayGap(cad, q);
      found.push((vars.boundIsl ? q.all : q.loops.slice(0, 1)).map((l) => l.map((p) => ({ x: p.x, y: p.y, b: p.b || 0 })))); cad.print(`Đã tìm thấy vùng: diện tích ${G.fmt(E.area(E.regionEnt(E.regionRecover(found[found.length - 1], near()))), cad.prec)}${q.all.length > 1 ? `, ${q.all.length - 1} đảo` : ''}.`);
    }
    if (!found.length) return; const reg = vars.boundType === 'Region', L = reg ? E.regionRecover(found.flat(), near()).map((l) => E.regionEnt([l])) : found.flat().map((l) => mk.pline(l, true));
    cad.commit('BOUNDARY', () => { for (const e of L) cad.doc.add(e, true); cad.doc.emit('change'); }); cad.print(reg ? `BOUNDARY đã tạo ${L.length} vùng.` : `BOUNDARY đã tạo ${L.length} đa tuyến.`, 'ok');
  });
  /** Chọn đường bao mới cho mặt cắt h: điểm trong vùng kín hoặc đối tượng. → { loops, assoc } | null */
  function* hatchBounds(cad, h) {
    const H = CAD.Hatch, doc = cad.doc, isl = h.isl || 0, a = { seeds: [], outer: [], src: [], sel: [], opt: [] }; let loops = []; const uni = (L, x) => { for (const i of x) if (!L.includes(i)) L.push(i); };
    for (;;) {
      const r = yield P('Chọn điểm bên trong vùng kín (Enter để kết thúc)', { keywords: ['Select', 'Gap'], nosnap: true, preview: () => (loops.length ? [Object.assign(E.clone(h), { loops, _c: '#9fc5ff' })] : []) });
      if (r == null) break; if (r === 'Gap') { yield* askGap(cad); continue; }
      if (r === 'Select') {
        const s = H.selLoops(((yield S('Chọn đối tượng làm đường bao (đa tuyến kín, đường tròn, khối, các nét khép kín)', { noPre: true })) || []).map((id) => doc.get(id)), doc, gapTol(cad));
        sayGap(cad, s); if (s) { if (s.gap) a.gap = s.gap; loops = loops.concat(isl ? H.roles(s.loops).map((f, i) => H.setF(s.loops[i], f)) : s.loops); uni(a.sel, s.ids); } cad.print(s ? `Đã thêm ${s.loops.length} đường bao.` : 'Không có đối tượng kín nào.'); continue;
      }
      if (!isPt(r)) continue; if (loops.length && H.inside(H.polys({ loops, isl }), r)) { cad.print('Vùng này đã được chọn.'); continue; }
      const vb = cad.view && cad.view.viewBox ? cad.view.viewBox() : null;
      const cs = (vb ? CAD.Spatial.query(doc, doc.entities, vb) : doc.entities).filter((e) => doc.isVisible(e) && e.type !== 'hatch'), res = H.findRegion(doc, r, cs.filter((e) => e.type !== 'text' && e.type !== 'dim'), { gap: gapTol(cad) }, textCands(cs));
      if (!res) { noRegion(cad); continue; } sayGap(cad, res); if (res.gap) a.gap = Math.max(a.gap || 0, res.gap);
      loops = H.mergeLoops(loops, res.all, isl); a.seeds.push({ x: r.x, y: r.y }); a.outer.push(res.outer); uni(a.src, res.src); uni(a.opt, res.opt); cad.print(`Đã tìm thấy vùng: diện tích ${G.fmt(res.area, cad.prec)}${res.loops.length > 1 ? `, ${res.loops.length - 1} đảo` : ''}.`);
    }
    a.opt = a.opt.filter((x) => !a.src.includes(x) && !a.sel.includes(x)); if (!a.opt.length) delete a.opt;
    return loops.length ? { loops, assoc: a } : null;
  }
  def('HATCHEDIT', ['HE', 'SUAMATCAT'], 'Sửa mặt cắt: đường bao, liên kết, tách vùng, mẫu', function* (cad) {
    const H = CAD.Hatch, doc = cad.doc; const ids = editableIds(cad, (yield S('Chọn mặt cắt cần sửa', { filter: (e) => e.type === 'hatch' })) || []).filter((id) => doc.get(id).type === 'hatch');
    if (!ids.length) { cad.print('Chưa chọn mặt cắt nào.', 'err'); return; }
    const hs = () => ids.map((id) => doc.get(id)).filter((e) => e && e.type === 'hatch'), byAll = () => new Map(doc.entities.map((e) => [e.id, e])); const lost = 'Mặt cắt không còn liên kết: các biên này không dò lại được đúng vùng đang tô.', sayN = (L) => { if (L.length > 1) cad.print(`Đã đổi ${L.length} mặt cắt.`); };
    const user = function* (L, h) { const is = H.isUser(h.pat), o = yield* askUser({ ang: +G.deg(h.ang || 0).toFixed(6), space: is ? h.scale || 1 : vars.hpSpace, dbl: is ? H.isDbl(h) : vars.hpDbl }); if (o && o.bad) cad.print('Phải lớn hơn 0.', 'err'); else if (o) { cad.commit('HATCHEDIT', () => H.setMany(L, { pat: H.USER, dbl: o.dbl, scale: o.space, ang: G.rad(o.ang) }, doc)); sayN(L); } };
    for (;;) {
      const L = hs(); if (!L.length) return; const h = L[0], one = L.length === 1;
      const k = yield K('Sửa mặt cắt', [...(one ? ['ADd', 'Remove', 'New boundary', 'recreate Boundary', 'ASsociate'] : []), 'DIsassociate', 'Pattern', 'usEr defined', 'Scale', 'ANgle', 'Origin', 'baCkground color', 'Islands', 'Match', 'separate Hatches'], { def: 'eXit' }); if (!k || k === 'eXit') return;
      if (k === 'DIsassociate') { const n = L.filter((e) => e.assoc).length; if (n) cad.commit('HATCHEDIT', () => { for (const e of L) delete e.assoc; }); cad.print(`Đã bỏ liên kết ${n} mặt cắt.`); continue; }
      if (k === 'separate Hatches') {
        const jobs = L.map((e) => [e, H.separate(e, doc)]).filter(([, x]) => x); if (!jobs.length) { cad.print('Mặt cắt chỉ có một vùng: không có gì để tách.'); continue; }
        let n = 0;
        cad.commit('HATCHEDIT', () => { for (const [e, parts] of jobs) { // phần đầu giữ đối tượng cũ, phần còn lại nằm ngay sau nó trong thứ tự vẽ
          e.loops = parts[0].loops; if (parts[0].assoc) e.assoc = parts[0].assoc; else delete e.assoc; if (doc.touch) doc.touch(e); n += parts.length;
          const list = doc.entities; let at = list.indexOf(e); for (const x of parts.slice(1)) { doc.add(x, true); list.pop(); list.splice(++at, 0, x); ids.push(x.id); }
        } });
        cad.print(`Đã tách thành ${n} mặt cắt.`); continue;
      }
      if (k === 'usEr defined') { yield* user(L, h); continue; }
      if (k === 'baCkground color') { const c = yield* askBg(cad, h.bgc); if (c !== undefined) { cad.commit('HATCHEDIT', () => H.setMany(L, { bgc: c }, doc)); sayN(L); if (c != null && L.every(H.isSolid)) cad.print('Tô đặc và gradient không hiện màu nền.'); } continue; }
      if (k === 'Pattern') {
        const u = String((yield T(`Tên mẫu (${Object.keys(H.PATTERNS).length} mẫu, PATLOAD để nạp file .pat)`, { def: h.pat })) || '').trim().toUpperCase(); if (!u) continue; if (isUserName(u)) { yield* user(L, h); continue; }
        if (!H.PATTERNS[u]) { cad.print(`Không có mẫu "${u}". Dùng PATLOAD để nạp file .pat.`, 'err'); continue; }
        cad.commit('HATCHEDIT', () => H.setMany(L, { pat: u }, doc)); sayN(L); continue;
      }
      if (k === 'Islands') { const v = yield* askIsl(h.isl); if (v != null) { cad.commit('HATCHEDIT', () => H.setMany(L, { isl: v }, doc)); cad.print(CAD.t(`Kiểu đảo: ${ISL[v]}, diện tích = ${G.fmt(L.reduce((s, e) => s + E.area(e), 0), cad.prec)}`)); sayN(L); } continue; }
      if (k === 'Origin') { const o = yield* askOrigin(h.org || { x: 0, y: 0 }); if (o) { cad.commit('HATCHEDIT', () => H.setMany(L, { org: o }, doc)); sayN(L); } continue; }
      if (k === 'Match') { const r = yield ENT('Chọn mặt cắt nguồn (lấy mẫu, tỉ lệ, góc, gốc mẫu, màu nền):', { filter: (e) => e.type === 'hatch' }); if (r) { cad.commit('HATCHEDIT', () => H.matchTo(r.e, L, doc, true)); sayN(L); } continue; }
      if (k === 'Scale') { const v = yield N(H.isUser(h.pat) ? 'Bước nét (khoảng cách giữa các nét)' : 'Tỉ lệ mẫu', { def: h.scale || 1 }); if (typeof v === 'number' && v > 0) { cad.commit('HATCHEDIT', () => H.setMany(L, { scale: v }, doc)); sayN(L); } continue; }
      if (k === 'ANgle') { const v = yield A('Góc mẫu', { def: +G.deg(h.ang || 0).toFixed(6) }); if (typeof v === 'number') { cad.commit('HATCHEDIT', () => H.setMany(L, { ang: G.rad(v) }, doc)); sayN(L); } continue; }
      if (k === 'ADd') {
        const r = yield* hatchBounds(cad, h); if (!r) continue; const cur = H.polys(h), fresh = r.loops;
        if (r.assoc.seeds.some((p) => H.inside(cur, p))) { cad.print('Vùng này đã được tô.', 'err'); continue; }
        // vòng mới trùng một vòng đang có (tô vào đảo của chính mặt cắt): hai vòng khử nhau
        const next = H.mergeLoops(h.loops, fresh, h.isl || 0);
        if (!next.length) { cad.print('Phải còn ít nhất một đường bao.', 'err'); continue; }
        const was = h.assoc, by = H.srcMap(h, doc); for (const id of [...r.assoc.src, ...r.assoc.sel, ...(r.assoc.opt || [])]) by.set(id, doc.get(id));
        cad.commit('HATCHEDIT', () => { h.loops = next; if (was) H.relink(h, by, doc); if (doc.touch) doc.touch(h); }); if (was && !h.assoc) cad.print(lost);
        cad.print(`Mặt cắt có ${h.loops.length} đường bao, diện tích = ${G.fmt(E.area(h), cad.prec)}`); continue;
      }
      if (k === 'Remove') {
        const p = yield P('Chọn đường bao cần bỏ (đảo hoặc vùng)', { nosnap: true }); if (!isPt(p)) continue;
        const pls = H.allPolys(h), eff = new Set(H.effLoops(h)); let bi = -1, bd = Infinity; pls.forEach((q, i) => { if (!eff.has(h.loops[i])) return; for (let j = 0; j < q.length; j++) { const d = G.distToSeg(p, q[j], q[(j + 1) % q.length]); if (d < bd) { bd = d; bi = i; } } });
        const nest = H.nesting(pls), rm = new Set([bi]); if (nest[bi].length % 2 === 0) nest.forEach((x, i) => { if (x.includes(bi)) rm.add(i); }); // bỏ một vùng: bỏ cả các đảo bên trong
        const next = H.setIsl({ loops: h.loops.filter((_, i) => !rm.has(i)), isl: h.isl ? 0 : 1 }, h.isl).loops; if (!next.length || next.every(H.isText)) { cad.print('Phải còn ít nhất một đường bao.', 'err'); continue; }
        const was = h.assoc, all = [...H.srcMap(h, doc).values()], keep = new Set(H.sourcesOf(next, all, doc).flat());
        cad.commit('HATCHEDIT', () => { h.loops = next; if (was) H.relink(h, new Map([...keep].map((e) => [e.id, e])), doc); if (doc.touch) doc.touch(h); }); if (was && !h.assoc) cad.print(lost);
        cad.print(`Mặt cắt có ${h.loops.length} đường bao, diện tích = ${G.fmt(E.area(h), cad.prec)}`); continue;
      }
      if (k === 'New boundary' || k === 'ASsociate') { // đổi hẳn đường bao; ASsociate: chọn đối tượng
        let r;
        if (k === 'ASsociate') { const s = H.selLoops(((yield S('Chọn đối tượng làm đường bao (đa tuyến kín, đường tròn, khối, các nét khép kín)', { noPre: true })) || []).map((id) => doc.get(id)), doc); r = s && { loops: s.loops, assoc: { seeds: [], outer: [], src: [], sel: [...s.ids] } }; if (!s) cad.print('Không có đối tượng kín nào.', 'err'); } else r = yield* hatchBounds(cad, h);
        if (!r) continue;
        cad.commit('HATCHEDIT', () => { h.loops = r.loops.map((l) => l.map((q) => ({ ...q }))); h.assoc = r.assoc; H.stampAssoc(h, byAll(), doc); if (doc.touch) doc.touch(h); });
        cad.print(`Mặt cắt có ${h.loops.length} đường bao, diện tích = ${G.fmt(E.area(h), cad.prec)}`); continue;
      }
      if (k === 'recreate Boundary') {
        const y = yield K('Liên kết mặt cắt với đường bao mới?', ['Yes', 'No'], { def: 'No' }); if (!y) continue; const made = [];
        cad.commit('HATCHEDIT', () => {
          for (const l of h.loops.filter((l) => !H.isText(l))) made.push(doc.add({ type: 'pline', closed: true, pts: l.map((q) => ({ x: q.x, y: q.y, b: q.b || 0 })) }, true));
          if (y === 'Yes') { h.assoc = { seeds: [], outer: [], src: [], sel: made.map((e) => e.id) }; H.stampAssoc(h, byAll(), doc); }
        });
        cad.print(`Đã tạo ${made.length} đa tuyến đường bao.`); continue;
      }
    }
  });
  def('HATCHSETORIGIN', ['DOIGOCMAU'], 'Đặt gốc mẫu cho các mặt cắt đã chọn', function* (cad) {
    const doc = cad.doc, L = editableIds(cad, (yield S('Chọn các mặt cắt', { filter: (e) => e.type === 'hatch' })) || []).map((id) => doc.get(id)).filter((e) => e.type === 'hatch'); if (!L.length) { cad.print('Chưa chọn mặt cắt nào.', 'err'); return; }
    const o = yield* askOrigin(L[0].org || { x: 0, y: 0 }); if (!o) return; cad.commit('HATCHSETORIGIN', () => CAD.Hatch.setMany(L, { org: o }, doc)); cad.print(`Đã đổi ${L.length} mặt cắt.`);
  });
  def('HPISLANDDETECTION', ['KIEUDAO'], 'Kiểu đảo của mặt cắt mới (Normal, Outer, Ignore)', function* (cad) { const v = yield* askIsl(vars.hpIsl); if (v != null) { vars.hpIsl = v; cad.print(CAD.t(`Kiểu đảo của mặt cắt mới: ${ISL[v]}.`)); } });
  def('HPSPACE', ['BUOCNET'], 'Bước nét của mẫu tô User defined mới', function* (cad) { const v = yield N('Bước nét (khoảng cách giữa các nét)', { def: vars.hpSpace }); if (typeof v !== 'number') return; if (v > 0) vars.hpSpace = v; else cad.print('Phải lớn hơn 0.', 'err'); });
  def('HPDOUBLE', ['HAICHIEU'], 'Mẫu tô User defined mới có tô hai chiều không', function* () { const k = yield K('Tô hai chiều (thêm các nét vuông góc)?', ['Yes', 'No'], { def: vars.hpDbl ? 'Yes' : 'No' }); if (k) vars.hpDbl = k === 'Yes'; });
  def('HPBACKGROUNDCOLOR', ['MAUNENMAU'], 'Màu nền của mẫu tô mới', function* (cad) { const c = yield* askBg(cad, vars.hatchBg); if (c !== undefined) vars.hatchBg = c; });
  def('HPORIGIN', ['GOCMAU'], 'Gốc mẫu tô mặc định của bản vẽ', function* (cad) {
    const o = cad.doc.hpOrg || { x: 0, y: 0 }, r = yield P(CAD.t('Gốc mẫu tô hiện tại: ') + `${G.fmt(o.x, 4)}, ${G.fmt(o.y, 4)}`, { keywords: ['World zero'] });
    if (r === 'World zero' || isPt(r)) cad.commit('HPORIGIN', () => putOrg(cad.doc, isPt(r) ? r : null));
  });
  def('GRADIENT', ['GD', 'TOMAU'], 'Tô chuyển màu (gradient) cho vùng kín', function* (cad) { yield* hatchCmd(cad, true); });
  def('PATLOAD', ['NAPMAU', 'HPLOAD'], 'Nạp mẫu mặt cắt từ file .pat', function* (cad) {
    const H = CAD.Hatch; const user = Object.keys(H.PATTERNS).filter((k) => H.PATTERNS[k].user);
    if (user.length) cad.print(`Mẫu đã nạp (${user.length}): ${user.join(', ')}`);
    const k = yield K('Nạp file .pat hoặc xoá mẫu đã nạp', ['Load', 'Clear'], { def: 'Load' });
    if (k === 'Clear') { const n = H.clearUserPatterns(); cad.print(`Đã xoá ${n} mẫu đã nạp (các mặt cắt đang dùng vẫn giữ định nghĩa mẫu).`); return; }
    if (k !== 'Load') return;
    if (cad.pickPatFiles) cad.pickPatFiles(); else cad.print('Không mở được hộp chọn file.', 'err');
  });

  def('SHXLOAD', ['NAPPHONG', 'FONTLOAD'], 'Nạp phông nét AutoCAD (.shx) để vẽ chữ như AutoCAD', function* (cad) {
    const S = CAD.SHX; if (!S) return;
    const st = S.status(cad.doc); const L = S.loaded();
    if (st.length) cad.print(`Bản vẽ dùng phông nét: ${st.map((x) => x.n + (x.ok ? ' ✓' : ' ✗')).join(', ')}`);
    if (L.length) cad.print(`Phông đã nạp: ${L.join(', ')}`);
    if (cad.pickShxFiles) cad.pickShxFiles(); else cad.print('Không mở được hộp chọn file.', 'err');
  });

  /* ================= KHỐI ================= */
  def('BLOCK', ['B', 'BMAKE'], 'Tạo khối từ các đối tượng', function* (cad) {
    const B = CAD.Blocks;
    const ids = editableIds(cad, (yield S('Chọn đối tượng cho khối')) || []); if (!ids.length) return;
    cad.setHighlight(ids);
    let name;
    for (;;) {
      name = yield T('Tên khối:'); if (!name) { cad.setHighlight([]); return; }
      name = name.trim();
      if (!/^[^<>/\\":;?*|,=`]{1,255}$/.test(name)) { cad.print('Tên khối không hợp lệ.', 'err'); continue; }
      if (cad.doc.blocks[name.toUpperCase()]) {
        const k = yield K(`Khối "${name}" đã tồn tại. Định nghĩa lại?`, ['Yes', 'No'], { def: 'No' }); if (k !== 'Yes') continue;
      }
      const ents = ids.map((id) => cad.doc.get(id));
      if (B.contains(cad.doc, ents, name)) { cad.print('Khối không thể chứa chính nó.', 'err'); continue; }
      break;
    }
    const base = yield P('Chỉ định điểm gốc chèn:'); cad.setHighlight([]); if (!isPt(base)) return;
    cad.commit('BLOCK', () => {
      const ents = ids.map((id) => cad.doc.get(id));
      const blk = B.define(cad.doc, name, base, ents); if (blk.cons) { const s = new Set(ids); const f = (q) => CAD.Cons.setCons(q, (q.cons || []).filter((c) => !c.r.every((r) => s.has(r[0])))); f(cad.doc); CAD.Cons.onSide(cad.doc, null, f); } // đã vào khối
      cad.doc.remove(ids);
      const ins = { type: 'insert', name, p: G.copy(base), sx: 1, sy: 1, rot: 0 };
      if (B.attDefs(blk).length) ins.atts = B.defaultAtts(blk);
      cad.doc.add(ins);
    });
    cad.print(`Đã tạo khối "${name}" gồm ${ids.length} đối tượng.`);
  });

  /** Hệ số đổi đơn vị khi chèn khối (khối và bản vẽ khác đơn vị), có báo cho người dùng */
  const unitF = (cad, name) => { const U = CAD.Units, b = cad.doc.blocks[String(name).toUpperCase()], f = U.insert(cad.doc, b); if (f !== 1) cad.print(CAD.t(`Đổi đơn vị ${CAD.t(U.name(U.ofBlock(cad.doc, b)))} → ${CAD.t(U.name(U.here(cad.doc)))}: nhân tỉ lệ ${G.fmt(f, 6)}.`)); return f; };
  def('INSERTFILE', ['CHENTEP'], 'Chèn bản vẽ khác (DWG, DXF) thành khối', function* (cad) { if (cad.pickXrefAttach) cad.pickXrefAttach(true); });
  def('INSERT', ['I', 'DDINSERT', 'CLASSICINSERT'], 'Chèn khối (kể cả thư viện ký hiệu)', function* (cad) {
    const B = CAD.Blocks, file = cad.insfile; cad.insfile = null;
    const listNames = () => {
      const own = Object.values(cad.doc.blocks).filter((b) => !b.name.startsWith('*') && !CAD.Xref.isDep(cad.doc, b.name)).map((b) => b.name);
      cad.print('Khối trong bản vẽ: ' + (own.length ? own.join(', ') : '(chưa có)'));
      const groups = {}; for (const [k, v] of Object.entries(B.LIBRARY)) (groups[v.group] = groups[v.group] || []).push(`${k} (${v.d})`);
      for (const [g, l] of Object.entries(groups)) cad.print(`Thư viện ${g}: ${l.join(', ')}`);
    };
    let name;
    if (file) { // chèn cả bản vẽ thành khối
      name = file.name; let use = false; const old = cad.doc.blocks[name.toUpperCase()];
      if (old) { const lk = CAD.Xref.isLocked(cad.doc, name), k = lk ? 'New' : yield K(CAD.t(`Khối "${name}" đã có trong bản vẽ`), ['Use', 'Redefine', 'New'], { def: 'Redefine' }); if (!k) return; if (k === 'Use') use = true; else if (k === 'New') name = CAD.Xref.freeName(cad.doc, name); }
      if (!use) { let b; cad.commit('INSERT', () => { b = CAD.Xref.importBlock(cad.doc, name, file.xd); }); name = b.name; if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry(); cad.print(CAD.t(`Đã đưa bản vẽ vào khối "${name}" (${b.ents.length} đối tượng).`), 'ok'); }
    } else for (;;) {
      name = yield T('Tên khối (? = liệt kê, ~ = chọn tệp):', { def: vars.lastBlock });
      if (!name) return; name = name.trim();
      if (name === '~') { if (cad.pickXrefAttach) cad.pickXrefAttach(true); return; }
      if (name === '?') { listNames(); continue; }
      if (CAD.Xref.isDep(cad.doc, name)) { cad.print(`Khối "${name}" thuộc bản vẽ tham chiếu, không chèn riêng được.`, 'err'); continue; }
      if (cad.doc.blocks[name.toUpperCase()]) break;
      if (B.LIBRARY[name.toUpperCase()]) { B.fromLibrary(cad.doc, name); break; }
      cad.print(`Không có khối "${name}". Gõ ? để xem danh sách.`, 'err');
    }
    vars.lastBlock = name;
    let sc = 1, rot = ua(cad); const uf = unitF(cad, name);
    const mkI = (p, s = sc, r = rot) => ({ type: 'insert', name, p: G.copy(p), sx: s * uf, sy: s * uf, rot: G.rad(r) });
    if (cad.view && cad.view.scale) B.setAlignTol(() => 14 / cad.view.scale); const near = (c) => B.alignInsert(mkI(c), cad.doc); // khối có tham số Alignment ở điểm gốc: xoay theo đối tượng gần con trỏ
    let p;
    for (;;) {
      p = yield P('Chỉ định điểm chèn', { keywords: ['Scale', 'Rotate'], preview: (c) => [Object.assign(near(c), { _c: '#9fc5ff' })] });
      if (p === 'Scale') { const k = yield N('Hệ số tỉ lệ', { def: sc }); if (typeof k === 'number' && k !== 0) sc = k; continue; }
      if (p === 'Rotate') { const k = yield A('Góc xoay', { def: rot, abs: true }); if (typeof k === 'number') rot = k; continue; }
      break;
    }
    if (!isPt(p)) return;
    { const q = near(p); p = q.p; if (q.rot !== G.rad(rot)) rot = G.deg(q.rot); }
    const k = yield N('Hệ số tỉ lệ', { def: sc }); if (typeof k === 'number' && k !== 0) sc = k;
    const r = yield A('Góc xoay', { base: p, def: rot, abs: true, preview: (c) => [Object.assign(mkI(p, sc, G.deg(G.ang(p, c))), { _c: '#9fc5ff' })] }); if (typeof r === 'number') rot = r;
    // Thuộc tính: hỏi giá trị từng thuộc tính (Enter = giá trị mặc định)
    const blk = cad.doc.blocks[name.toUpperCase()]; const defs = B.attDefs(blk).filter((a) => !a.constant);
    const atts = defs.length ? B.defaultAtts(blk) : null;
    for (const a of defs) { // nhiều dòng: gõ \P để xuống dòng (như AutoCAD)
      const ml = B.isML(a, a.def);
      const v = yield T(`${a.prompt || a.tag}${ml ? ' (\\P = xuống dòng)' : ''} <${B.mlOut(a.def || '')}>:`, { def: B.mlOut(a.def || '') });
      if (typeof v === 'string') atts[B.tagKey(a.tag)] = ml ? B.mlIn(v) : v;
    }
    const e = mkI(p); if (atts) e.atts = atts;
    const st = B.visState(blk, e); if (st) e.dyn = { vis: st.name };
    cad.commit('INSERT', () => cad.doc.add(e));
  });

  def('BLOCKLIB', ['BLIB', 'TOOLPALETTES', 'TP'], 'Thư viện khối & ký hiệu', function* (cad) { cad.ui.blockDialog(); });
  def('PURGE', ['PU'], 'Xoá định nghĩa khối không dùng', function* (cad) {
    if (cad.doc.edit) { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; }
    const used = CAD.Blocks.usedNames(cad.doc);
    const rm = Object.keys(cad.doc.blocks).filter((k) => !used.has(k));
    if (!rm.length) { cad.print('Không có khối nào cần xoá.'); return; }
    cad.commit('PURGE', () => { for (const k of rm) delete cad.doc.blocks[k]; cad.doc.blockVer++; });
    cad.print(`Đã xoá ${rm.length} khối: ${rm.join(', ')}`);
  });

  /* ---------- Sửa khối: BEDIT (Block Editor) / REFEDIT (tại chỗ) ---------- */
  const blkOf = (cad, e) => (e && e.type === 'insert' ? cad.doc.blocks[String(e.name).toUpperCase()] : null);
  const selInsert = (cad, ok) => {
    if (!cad.selection) return null;
    for (const id of cad.selection) { const e = cad.doc.get(id); if (e && e.type === 'insert' && (!ok || ok(e))) return e; }
    return null;
  };
  const BNAME = /^[^<>/\\":;?*|,=`]{1,255}$/;
  /** Hỏi tên tham chiếu: tham chiếu đang chọn → mặc định; chỉ có một → mặc định; * = tất cả. Trả về danh sách khối */
  function* askXref(cad, prompt) {
    const d = cad.doc, L = CAD.Xref.names(d); if (!L.length) { cad.print('Bản vẽ không có tham chiếu ngoài.'); return null; }
    if (d.edit) { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return null; }
    const s = selInsert(cad, (e) => CAD.Xref.isX(blkOf(cad, e))); const df = s ? blkOf(cad, s).name : L.length === 1 ? L[0].name : undefined;
    for (;;) {
      const n = yield T(prompt, { def: df }); if (!n) return null; const v = n.trim(); if (v === '*') return L;
      if (v === '?') { cad.print(CAD.t('Tham chiếu trong bản vẽ: ') + L.map((b) => b.name).join(', ')); continue; }
      const b = d.blocks[v.toUpperCase()]; if (CAD.Xref.isX(b)) return [b];
      if (CAD.Xref.isDep(d, v)) cad.print(`"${v}" nằm trong tham chiếu khác: hãy xử lý ở tham chiếu ngoài cùng.`, 'err'); else cad.print(`Không có tham chiếu "${v}". Gõ ? để xem danh sách.`, 'err');
    }
  }
  def('XATTACH', ['XA', 'ATTACH'], 'Gắn bản vẽ tham chiếu ngoài (DWG, DXF)', function* (cad) {
    const o = cad.xattach; cad.xattach = null; const d = cad.doc, X = CAD.Xref;
    if (!o) { if (d.edit) { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; } if (cad.pickXrefAttach) cad.pickXrefAttach(); return; }
    const have = d.blocks[o.name.toUpperCase()]; let bx, base;
    if (have) { base = have.base || { x: 0, y: 0 }; bx = E.bbox({ type: 'insert', name: o.name, p: base, sx: 1, sy: 1, rot: 0 }, d); } else { base = o.xd.insBase || { x: 0, y: 0 }; const cd = CAD.curDoc; CAD.curDoc = o.xd; try { bx = o.xd.modelExtents ? o.xd.modelExtents() : o.xd.extents(); } finally { CAD.curDoc = cd; } }
    let sc = 1, rot = ua(cad); const uf = have ? unitF(cad, o.name) : CAD.Units.factor(CAD.Units.of(o.xd), CAD.Units.of(d)); // khác đơn vị: tự nhân tỉ lệ
    if (!have && uf !== 1) cad.print(CAD.t(`Đổi đơn vị ${CAD.t(CAD.Units.name(CAD.Units.of(o.xd)))} → ${CAD.t(CAD.Units.name(CAD.Units.of(d)))}: nhân tỉ lệ ${G.fmt(uf, 6)}.`));
    const box = (p, s = sc * uf, r = rot) => { // khung bao của bản vẽ sẽ gắn
      if (!G.bboxValid(bx)) return []; const m = M.mul(M.translate(p.x, p.y), M.mul(M.rotate({ x: 0, y: 0 }, G.rad(r)), M.mul([s, 0, 0, s, 0, 0], M.translate(-base.x, -base.y))));
      return [ghost(mk.pline([[bx.minx, bx.miny], [bx.maxx, bx.miny], [bx.maxx, bx.maxy], [bx.minx, bx.maxy]].map(([x, y]) => M.apply(m, { x, y })), true))];
    };
    let p;
    for (;;) {
      p = yield P('Chỉ định điểm chèn', { keywords: ['Scale', 'Rotate'], def: '0,0', preview: (c) => box(c) });
      if (p === 'Scale') { const k = yield N('Hệ số tỉ lệ', { def: sc }); if (typeof k === 'number' && k !== 0) sc = k; continue; }
      if (p === 'Rotate') { const k = yield A('Góc xoay', { def: rot, abs: true }); if (typeof k === 'number') rot = k; continue; }
      break;
    }
    if (!isPt(p)) p = uOrg(cad); // Enter: chồng đúng toạ độ gốc
    cad.commit('XATTACH', () => { if (!have) X.attach(d, o, o.xd); d.add({ type: 'insert', name: o.name, p: G.copy(p), sx: sc * uf, sy: sc * uf, rot: G.rad(rot) }); });
    if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry(); if (CAD.SHX && CAD.SHX.prefetch && cad.view) CAD.SHX.prefetch(d);
    cad.print(`Đã gắn "${o.name}" (${d.blocks[o.name.toUpperCase()].ents.length} đối tượng).`, 'ok');
  });
  def('XDETACH', [], 'Gỡ bản vẽ tham chiếu khỏi bản vẽ', function* (cad) {
    const L = yield* askXref(cad, 'Tên tham chiếu cần gỡ (? = liệt kê, * = tất cả):'); if (!L) return; let n = 0;
    cad.commit('XDETACH', () => { for (const b of L) n += CAD.Xref.detach(cad.doc, b); });
    if (cad.selection) cad.selection.clear(); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
    cad.print(`Đã gỡ tham chiếu ${L.map((b) => b.name).join(', ')}: bỏ ${n} chỗ chèn. Tệp gốc không bị ảnh hưởng.`, 'ok');
  });
  def('XUNLOAD', [], 'Gỡ tạm bản vẽ tham chiếu: không hiện, vẫn giữ liên kết', function* (cad) {
    const L = yield* askXref(cad, 'Tên tham chiếu cần gỡ tạm (? = liệt kê, * = tất cả):'); if (!L) return; let n = 0; if (L.every((b) => b.xref.ul)) { cad.print('Tham chiếu này đang gỡ tạm rồi.'); return; }
    cad.commit('XUNLOAD', () => { n = CAD.Xref.unload(cad.doc, L); }); if (cad.selection) cad.selection.clear(); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
    cad.print(`Đã gỡ tạm ${n} tham chiếu. Dùng XRELOAD để hiện lại.`, 'ok');
  });
  def('XRELOAD', [], 'Nạp lại bản vẽ tham chiếu', function* (cad) {
    const L = yield* askXref(cad, 'Tên tham chiếu cần nạp lại (? = liệt kê, * = tất cả):'); if (!L || !cad.loadXrefs) return; cad.loadXrefs(null, false, L.map((b) => b.name));
  });
  def('XBIND', ['BINDXREF'], 'Nhập hẳn bản vẽ tham chiếu vào bản vẽ (BIND)', function* (cad) {
    const L0 = yield* askXref(cad, 'Tên tham chiếu cần nhập hẳn (? = liệt kê, * = tất cả):'); if (!L0) return;
    const L = L0.filter((b) => b.xref.st === 'ok'), bad = L0.filter((b) => b.xref.st !== 'ok');
    if (bad.length) cad.print(`Chưa nạp nên không nhập được: ${bad.map((b) => b.name).join(', ')}. Dùng XREF để nạp trước.`, 'err'); if (!L.length) return;
    cad.print('Bind: giữ riêng layer, khối, kiểu của tham chiếu (X$0$TÊN). Insert: bỏ tiền tố, tên trùng thì theo bản vẽ này.');
    const k = yield K('Kiểu nhập', ['Bind', 'Insert'], { def: 'Bind' });
    cad.commit('XBIND', () => { for (const b of L) CAD.Xref.bind(cad.doc, b, k === 'Insert'); });
    if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
    cad.print(`Đã nhập ${L.map((b) => b.name).join(', ')} thành khối của bản vẽ.`, 'ok');
  });

  /* ---------- Cắt vùng hiện (XCLIP) ---------- */
  const crosses = (P) => { // đường cắt tự cắt nhau?
    const n = P.length, o = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (j === i + 1 || (i === 0 && j === n - 1)) continue; const a = P[i], b = P[(i + 1) % n], c = P[j], e = P[(j + 1) % n]; if (o(a, b, c) * o(a, b, e) < 0 && o(c, e, a) * o(c, e, b) < 0) return true; }
    return false;
  };
  def('XCLIP', ['XC', 'CLIP'], 'Cắt vùng hiện của khối, bản vẽ tham chiếu', function* (cad) {
    const d = cad.doc, B = CAD.Blocks; const sel = yield S('Chọn khối hoặc tham chiếu cần cắt', { filter: (e) => e.type === 'insert' }); if (!sel || !sel.length) return;
    const ids = editableIds(cad, sel).filter((id) => { const e = d.get(id); return e.type === 'insert' && blkOf(cad, e); }); if (!ids.length) { cad.print('Không có khối hoặc tham chiếu nào sửa được trong các đối tượng đã chọn.', 'err'); return; }
    const E1 = ids.map((id) => d.get(id)), has = E1.filter((e) => e.clip); let k = yield K('Vùng cắt', ['ON', 'OFF', 'Clipdepth', 'Delete', 'Polyline', 'New'], { def: 'New' }); if (!k) k = 'New';
    const set = (list, fn) => { cad.commit('XCLIP', () => { for (const e of list) fn(e); }); };
    if (k !== 'New') {
      if (!has.length) { cad.print('Các đối tượng đã chọn chưa có vùng cắt.', 'err'); return; }
      if (k === 'ON' || k === 'OFF') set(has, (e) => { const c = Object.assign({}, e.clip); if (k === 'OFF') c.off = true; else delete c.off; e.clip = c; });
      else if (k === 'Clipdepth') {
        const s0 = Math.abs(has[0].sx) || 1, F = (has[0].clip.fb || [null, null]).map((v) => (v == null ? null : v * s0)), V = [];
        for (const [i, q] of [[0, 'Mặt cắt trước: cao độ Z, phần cao hơn bị ẩn'], [1, 'Mặt cắt sau: cao độ Z, phần thấp hơn bị ẩn']]) { const v = yield N(q, { keywords: ['Remove'], def: F[i] == null ? 'Remove' : F[i] }); V.push(typeof v === 'number' ? v : v === 'Remove' ? null : F[i]); }
        if (V[0] != null && V[1] != null && V[0] < V[1]) { cad.print('Mặt cắt trước nằm sau mặt cắt sau: không áp dụng.', 'err'); return; }
        set(has, (e) => { const s = Math.abs(e.sx) || 1; e.clip = CAD.XClip.setDepth(e.clip, V[0] == null ? null : V[0] / s, V[1] == null ? null : V[1] / s); });
      } else if (k === 'Delete') set(has, (e) => { delete e.clip; });
      else cad.commit('XCLIP', () => { for (const e of has) d.add(mk.pline(CAD.XClip.region(e.clip, B.insMatrix(e, blkOf(cad, e))).P, true)); });
      cad.print(k === 'Polyline' ? `Đã vẽ đường cắt của ${has.length} đối tượng thành đa tuyến.` : k === 'Delete' ? `Đã xoá vùng cắt của ${has.length} đối tượng.` : `Đã đổi vùng cắt của ${has.length} đối tượng.`, 'ok'); return;
    }
    let inv = false, pts = null;
    for (;;) {
      cad.print(inv ? 'Chế độ đảo: ẩn phần bên trong đường cắt.' : 'Ẩn phần bên ngoài đường cắt.');
      const w = (yield K('Đường cắt mới', ['Select polyline', 'Polygonal', 'Rectangular', 'Invert'], { def: 'Rectangular' })) || 'Rectangular';
      if (w === 'Invert') { inv = !inv; continue; }
      if (w === 'Rectangular') {
        const a = yield P('Góc thứ nhất:'); if (!isPt(a)) return; const rc = (c) => [{ x: a.x, y: a.y }, { x: c.x, y: a.y }, { x: c.x, y: c.y }, { x: a.x, y: c.y }];
        const c = yield P('Góc đối diện:', { base: a, preview: (q) => [ghost(mk.pline(rc(q), true))] }); if (!isPt(c)) return; pts = rc(c);
      } else if (w === 'Polygonal') {
        const L = []; for (;;) { const q = yield P(L.length ? 'Điểm tiếp theo' : 'Điểm đầu:', { base: L[L.length - 1], keywords: L.length ? ['Undo'] : undefined, preview: (z) => (L.length ? [ghost(mk.pline([...L, z], true))] : []) }); if (q === 'Undo') { L.pop(); continue; } if (!isPt(q)) break; if (!L.length || !G.eq(L[L.length - 1], q)) L.push(G.copy(q)); }
        pts = L;
      } else {
        const r = yield ENT('Chọn đa tuyến:', { filter: (x) => x.type === 'pline' }); if (!r) return; pts = [];
        const q = r.e.pts, n = q.length; q.forEach((p, i) => { pts.push({ x: p.x, y: p.y }); const nx = q[(i + 1) % n]; if (p.b && (r.e.closed || i < n - 1)) { const a = G.bulgeArc(p, nx, p.b), w4 = 4 * Math.atan(p.b), m = Math.max(1, Math.ceil(Math.abs(w4) / (Math.PI / 32))), a0 = G.ang(a.c, p); for (let j = 1; j < m; j++) pts.push(G.polar(a.c, a0 + w4 * j / m, a.r)); } }); // cung: chia nhỏ thành đoạn thẳng
        if (pts.length > 1 && G.eq(pts[0], pts[pts.length - 1])) pts.pop();
      }
      break;
    }
    let ar = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) ar += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
    if (crosses(pts)) { cad.print('Đường cắt tự cắt nhau, không dùng được.', 'err'); return; }
    if (pts.length < 3 || !(Math.abs(ar) > 1e-12)) { cad.print('Đường cắt phải bao một vùng (ít nhất 3 điểm không thẳng hàng).', 'err'); return; }
    let n = 0; set(E1, (e) => { const mi = B.minv(B.insMatrix(e, blkOf(cad, e))); if (!mi) return; e.clip = Object.assign({ pts: pts.map((p) => M.apply(mi, p)) }, inv ? { inv: true } : {}); n++; });
    cad.print(`Đã cắt vùng hiện của ${n} đối tượng.`, 'ok');
  });
  def('XCLIPFRAME', [], 'Hiện khung đường cắt XCLIP: 0 ẩn, 1 hiện và in, 2 hiện nhưng không in', function* (cad) {
    const d = cad.doc; const v = yield N('Khung XCLIP (0 = ẩn, 1 = hiện và in, 2 = hiện, không in)', { def: CAD.XClip.frameOf(d) }); if (typeof v !== 'number') return;
    if (![0, 1, 2].includes(v)) { cad.print('Chỉ nhận 0, 1 hoặc 2.', 'err'); return; }
    cad.commit('XCLIPFRAME', () => { if (v === 2) delete d.xclipFrame; else d.xclipFrame = v; d.blockVer = (d.blockVer || 0) + 1; }); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
  });

  /* ---------- Ảnh gắn ngoài ---------- */
  def('IMAGEATTACH', ['IAT', 'IMAGE', 'IM'], 'Gắn ảnh ngoài (PNG, JPG, BMP, GIF, TIFF…) vào bản vẽ', function* (cad) {
    const o = cad.imgfile; cad.imgfile = null; const d = cad.doc, I = CAD.Image; if (!o) { if (cad.pickImages) cad.pickImages(true); return; }
    const mm = I.mmPx(o.info), W = o.info.w, H = o.info.h, uf = CAD.Units.factor(4, CAD.Units.of(d)); let sc = 1, rot = ua(cad); // cỡ gốc: theo độ phân giải của ảnh, đổi từ mm sang đơn vị bản vẽ
    const make = (p, s = sc, r = rot) => { const k = mm * uf * s, a = G.rad(r); return { type: 'image', p: G.copy(p), u: { x: k * Math.cos(a), y: k * Math.sin(a) }, v: { x: -k * Math.sin(a), y: k * Math.cos(a) }, px: { x: W, y: H }, path: o.path, fl: o.info.al ? 15 : 7, br: 50, cn: 50, fd: 0, ps: [mm, mm], un: 2 }; };
    const box = (e) => [ghost(mk.pline(I.full(e), true))];
    cad.print(`Ảnh ${I.nameOf(o.path)}: ${W} × ${H} điểm ảnh, cỡ gốc ${G.fmt(W * mm * uf, 3)} × ${G.fmt(H * mm * uf, 3)}.`); let p;
    for (;;) {
      p = yield P('Chỉ định điểm chèn', { keywords: ['Rotate'], def: '0,0', preview: (c) => box(make(c)) }); if (p === 'Rotate') { const k = yield A('Góc xoay', { def: rot, abs: true }); if (typeof k === 'number') rot = k; continue; } break;
    }
    if (p === undefined || p === null || !isPt(p)) p = uOrg(cad);
    const diag = Math.hypot(W, H) * mm * uf, q = yield D('Hệ số tỉ lệ (gõ số, hoặc chỉ góc đối diện của ảnh)', { base: p, def: 1, preview: (c) => box(make(p, Math.max(1e-9, G.dist(p, c) / diag))) }); if (isPt(q)) sc = G.dist(p, q) / diag; else if (typeof q === 'number' && q > 0) sc = q;
    if (!(sc > 0)) { cad.print('Tỉ lệ phải lớn hơn 0.', 'err'); return; } cad.commit('IMAGEATTACH', () => { d.add(make(p)); }); cad.print(`Đã gắn ảnh "${I.nameOf(o.path)}".`, 'ok');
  });
  def('PDFATTACH', ['-PDFATTACH'], 'Gắn một trang PDF ngoài làm nền bản vẽ', function* (cad) {
    const o = cad.pdffile; cad.pdffile = null; const d = cad.doc, I = CAD.Image; if (!o) { if (cad.pickImages) cad.pickImages('pdf'); return; } let pg = 1, sc = 1, rot = ua(cad);
    if (o.pdf.n > 1) { const q = yield N(CAD.t(`Trang cần gắn (1…${o.pdf.n})`), { def: 1 }); if (typeof q !== 'number') return; pg = Math.round(q); if (!(pg >= 1 && pg <= o.pdf.n)) { cad.print('Không có trang này.', 'err'); return; } }
    const [W, H] = o.pdf.sz[pg - 1], make = (p, s = sc, r = rot) => { const k = s / 72, a = G.rad(r); return { type: 'image', p: G.copy(p), u: { x: k * Math.cos(a), y: k * Math.sin(a) }, v: { x: -k * Math.sin(a), y: k * Math.cos(a) }, px: { x: W, y: H }, path: o.path, pg: String(pg), fl: 9, ct: 100, fd: 0, adj: 1 }; }, box = (e) => [ghost(mk.pline(I.full(e), true))], mm = CAD.Units.factor(4, CAD.Units.of(d)) * 25.4;
    cad.print(`PDF ${I.nameOf(o.path)}, trang ${pg}: khổ ${G.fmt(W / 72 * 25.4, 1)} × ${G.fmt(H / 72 * 25.4, 1)} mm. Tỉ lệ 1: một inch trên trang là 1 đơn vị; đúng cỡ giấy: ${G.fmt(mm, 6)}.`); let p;
    for (;;) { p = yield P('Chỉ định điểm chèn', { keywords: ['Rotate'], def: '0,0', preview: (c) => box(make(c, mm)) }); if (p === 'Rotate') { const k = yield A('Góc xoay', { def: rot, abs: true }); if (typeof k === 'number') rot = k; continue; } break; }
    if (p === undefined || p === null || !isPt(p)) p = uOrg(cad); const diag = Math.hypot(W, H) / 72, q = yield D('Hệ số tỉ lệ (gõ số, hoặc chỉ góc đối diện của trang)', { base: p, def: +mm.toPrecision(9), preview: (c) => box(make(p, Math.max(1e-9, G.dist(p, c) / diag))) }); if (isPt(q)) sc = G.dist(p, q) / diag; else if (typeof q === 'number' && q > 0) sc = q;
    if (!(sc > 0)) { cad.print('Tỉ lệ phải lớn hơn 0.', 'err'); return; } cad.commit('PDFATTACH', () => { d.add(make(p)); }); cad.print(CAD.t(`Đã gắn trang ${pg} của "${I.nameOf(o.path)}".`), 'ok');
  });
  /** Xếp lại thứ tự vẽ của không gian đang mở theo danh sách O */
  const reorder = (cad, name, O) => { const d = cad.doc; cad.commit(name, () => { const L = d.entities; if (CAD.Spatial.drop) CAD.Spatial.drop(d, L); O.forEach((e, i) => { L[i] = e; }); }); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry(); };
  def('HATCHTOBACK', ['HTB'], 'Đưa mọi mặt cắt xuống dưới cùng', function* (cad) {
    const d = cad.doc, is = (e) => e.type === 'hatch' && !e.wipe && d.isEditable(e), L = d.entities, a = L.filter(is); if (!a.length) { cad.print('Không có mặt cắt nào sửa được.'); return; }
    reorder(cad, 'HATCHTOBACK', [...a, ...L.filter((e) => !is(e))]); cad.print(CAD.t(`Đã đưa ${a.length} đối tượng xuống dưới cùng.`), 'ok');
  });
  def('DRAWORDER', ['DR'], 'Đổi thứ tự vẽ: lên trên cùng, xuống dưới cùng, trên hoặc dưới đối tượng khác', function* (cad) {
    const d = cad.doc, sel = yield S('Chọn đối tượng cần đổi thứ tự vẽ'); if (!sel || !sel.length) return; const ids = new Set(editableIds(cad, sel)); if (!ids.size) return;
    const k = yield K('Đưa đối tượng', ['Front', 'Back', 'Above', 'Under'], { def: 'Back' }); if (!k) return;
    if (k === 'Above' || k === 'Under') {
      const ref = new Set(((yield S('Chọn đối tượng làm mốc', { noPre: true })) || []).filter((x) => !ids.has(x))); if (!ref.size) { cad.print('Chưa chọn đối tượng làm mốc.', 'err'); return; }
      const a = d.entities.filter((e) => ids.has(e.id)), b = d.entities.filter((e) => !ids.has(e.id)); let at = k === 'Under' ? b.findIndex((e) => ref.has(e.id)) : -1; if (k === 'Above') b.forEach((e, i) => { if (ref.has(e.id)) at = i + 1; }); // trên mốc cao nhất, dưới mốc thấp nhất
      reorder(cad, 'DRAWORDER', [...b.slice(0, at), ...a, ...b.slice(at)]); cad.print(CAD.t(k === 'Above' ? `Đã đưa ${ids.size} đối tượng lên trên đối tượng mốc.` : `Đã đưa ${ids.size} đối tượng xuống dưới đối tượng mốc.`), 'ok'); return;
    }
    { const a = d.entities.filter((e) => ids.has(e.id)), b = d.entities.filter((e) => !ids.has(e.id)); reorder(cad, 'DRAWORDER', k === 'Front' ? [...b, ...a] : [...a, ...b]); }
    cad.print(k === 'Front' ? `Đã đưa ${ids.size} đối tượng lên trên cùng.` : `Đã đưa ${ids.size} đối tượng xuống dưới cùng.`, 'ok');
  });
  def('IMAGECLIP', ['ICL', 'PDFCLIP'], 'Cắt vùng hiện của ảnh, PDF gắn ngoài', function* (cad) {
    const d = cad.doc, I = CAD.Image, r = yield ENT('Chọn ảnh cần cắt', { filter: (e) => e.type === 'image' }); if (!r) return; if (!d.isEditable(r.e)) { cad.print('Đối tượng nằm trên layer bị khoá.', 'err'); return; }
    const id = r.e.id, k = (yield K('Vùng cắt của ảnh', ['ON', 'OFF', 'Delete', 'New'], { def: 'New' })) || 'New', e = () => d.get(id);
    if (k !== 'New') { if (!e().clip) { cad.print('Ảnh chưa có vùng cắt.', 'err'); return; } cad.commit('IMAGECLIP', () => { const x = e(); if (k === 'Delete') { delete x.clip; delete x.con; delete x.inv; } else x.con = k === 'ON' ? 1 : 0; }); return; }
    let inv = false, w; for (;;) { w = (yield K('Đường cắt mới', ['Polygonal', 'Rectangular', 'Invert'], { def: 'Rectangular' })) || 'Rectangular'; if (w !== 'Invert') break; inv = !inv; cad.print(inv ? 'Chế độ đảo: ẩn phần bên trong đường cắt.' : 'Ẩn phần bên ngoài đường cắt.'); }
    let L = []; if (w === 'Rectangular') {
      const a = yield P('Góc thứ nhất:'); if (!isPt(a)) return; const A1 = I.toPx(e(), a), rc = (c) => { const B1 = I.toPx(e(), c); return [{ x: Math.min(A1.x, B1.x), y: Math.min(A1.y, B1.y) }, { x: Math.max(A1.x, B1.x), y: Math.max(A1.y, B1.y) }]; };
      const c = yield P('Góc đối diện:', { base: a, preview: (q) => [ghost(mk.pline(I.outline(Object.assign({}, e(), { clip: rc(q), con: 1 })), true))] }); if (!isPt(c)) return; L = rc(c); if (!(L[1].x - L[0].x > 1e-6 && L[1].y - L[0].y > 1e-6)) { cad.print('Đường cắt phải bao một vùng (ít nhất 3 điểm không thẳng hàng).', 'err'); return; }
    } else {
      const Q = []; for (;;) { const q = yield P(Q.length ? 'Điểm tiếp theo' : 'Điểm đầu:', { base: Q[Q.length - 1], keywords: Q.length ? ['Undo'] : undefined, preview: (z) => (Q.length ? [ghost(mk.pline([...Q, z], true))] : []) }); if (q === 'Undo') { Q.pop(); continue; } if (!isPt(q)) break; if (!Q.length || !G.eq(Q[Q.length - 1], q)) Q.push(G.copy(q)); }
      if (Q.length < 3 || !(Math.abs(G.polyArea(Q)) > 1e-12)) { cad.print('Đường cắt phải bao một vùng (ít nhất 3 điểm không thẳng hàng).', 'err'); return; } if (crosses(Q)) { cad.print('Đường cắt tự cắt nhau, không dùng được.', 'err'); return; } L = Q.map((q) => I.toPx(e(), q));
    }
    cad.commit('IMAGECLIP', () => { const x = e(); x.clip = L; x.con = 1; if (inv) x.inv = 1; else delete x.inv; }); cad.print('Đã cắt ảnh.', 'ok');
  });
  def('IMAGEFRAME', ['PDFFRAME'], 'Hiện khung ảnh, PDF gắn ngoài: 0 ẩn, 1 hiện và in, 2 hiện nhưng không in', function* (cad) {
    const d = cad.doc, v = yield N('Khung ảnh (0 = ẩn, 1 = hiện và in, 2 = hiện, không in)', { def: CAD.Image.frameOf(d) }); if (typeof v !== 'number') return; if (![0, 1, 2].includes(v)) { cad.print('Chỉ nhận 0, 1 hoặc 2.', 'err'); return; }
    cad.commit('IMAGEFRAME', () => { if (v === 1) delete d.imageFrame; else d.imageFrame = v; }); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
  });
  def('ULAYERS', [], 'Bật, tắt các lớp trong PDF gắn ngoài', function* (cad) {
    const d = cad.doc, L = CAD.Image.list(d).filter((q) => q.es.some((e) => e.pg != null)); if (!L.length) { cad.print('Bản vẽ không có PDF gắn ngoài.', 'err'); return; } if (cad.ui) cad.ui.uLayersDialog();
  });
  def('IMAGEUNLOAD', ['PDFUNLOAD'], 'Gỡ tạm hoặc nạp lại ảnh, PDF gắn ngoài mà vẫn giữ liên kết', function* (cad) {
    const d = cad.doc, I = CAD.Image, ids = editableIds(cad, (yield S('Chọn ảnh, PDF gắn ngoài')) || []); if (!ids.length) return; const L = ids.map((i) => d.get(i)).filter((e) => e && e.type === 'image'); if (!L.length) { cad.print('Chưa chọn ảnh hay PDF gắn ngoài nào.', 'err'); return; }
    const k = yield K('Gỡ tạm hay nạp lại', ['Unload', 'Reload'], { def: L.some((e) => !e.ul) ? 'Unload' : 'Reload' }); if (!k) return; let n = 0; cad.commit('IMAGEUNLOAD', () => { for (const e of L) n += I.setUnload(d, e, k === 'Unload'); }); d._imgRep = null; if (cad.loadImages) cad.loadImages(d); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
    cad.print(k === 'Unload' ? `Đã gỡ tạm ${n} đối tượng, chỉ hiện khung.` : `Đã nạp lại ${n} đối tượng.`, 'ok');
  });
  def('IMAGERELOAD', ['IRL'], 'Nạp lại ảnh gắn ngoài, chỉ tới tệp ảnh bị thiếu', function* (cad) {
    const d = cad.doc, I = CAD.Image, L = I.list(d); if (!L.length) { cad.print('Bản vẽ không có ảnh gắn ngoài.'); return; }
    for (const q of L) { const s = I.get(q.es[0], d).st; cad.print(`${q.path}: ${CAD.t(s === 'ok' ? 'đã nạp' : s === 'wait' ? 'đang nạp' : s === 'off' ? 'đang gỡ tạm' : I.get(q.es[0], d).pass ? 'có mật khẩu' : s === 'bad' ? 'không giải mã được' : 'không tìm thấy')} (${q.es.length})`); }
    const k = yield K('Nạp ảnh', ['Reload', 'Browse'], { def: 'Reload' }); if (k === 'Browse') { if (cad.pickImages) cad.pickImages(false); return; } I.forget(d); d._imgRep = null; if (cad.loadImages) cad.loadImages(d); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
  });

  def('MIRRTEXT', [], 'Chữ khi lật bằng MIRROR: 0 giữ đọc được, 1 soi gương theo hình', function* (cad) {
    const d = cad.doc, v = yield N('Chữ khi MIRROR (0 = vẫn đọc được, 1 = soi gương)', { def: d.mirrtext ? 1 : 0 }); if (v == null || typeof v !== 'number') return; if (v !== 0 && v !== 1) { cad.print('Chỉ nhận 0 hoặc 1.', 'err'); return; } if (!!v === !!d.mirrtext) return;
    cad.commit('MIRRTEXT', () => { if (v) d.mirrtext = 1; else delete d.mirrtext; });
  });
  def('MIRRHATCH', [], 'Mẫu mặt cắt khi lật bằng MIRROR: 0 giữ hướng mẫu, 1 soi gương theo hình', function* (cad) {
    const d = cad.doc, v = yield N('Mẫu mặt cắt khi MIRROR (0 = giữ hướng, 1 = soi gương)', { def: d.mirrhatch ? 1 : 0 }); if (v == null || typeof v !== 'number') return; if (v !== 0 && v !== 1) { cad.print('Chỉ nhận 0 hoặc 1.', 'err'); return; } if (!!v === !!d.mirrhatch) return;
    cad.commit('MIRRHATCH', () => { if (v) d.mirrhatch = 1; else delete d.mirrhatch; });
  });
  def('SPLFRAME', [], 'Hiện khung gốc của đường làm cong (PEDIT Fit/Spline) và đa giác điều khiển của spline: 0 ẩn, 1 hiện', function* (cad) {
    const d = cad.doc; const v = yield N('Hiện khung của đường làm cong (0 = ẩn, 1 = hiện, không in)', { def: d.splframe ? 1 : 0 }); if (v == null || typeof v !== 'number') return; if (v !== 0 && v !== 1) { cad.print('Chỉ nhận 0 hoặc 1.', 'err'); return; } if (!!v === !!d.splframe) return;
    cad.commit('SPLFRAME', () => { if (v) d.splframe = 1; else delete d.splframe; d.blockVer = (d.blockVer || 0) + 1; }); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
  });

  def('FILL', ['FILLMODE'], 'Bật/tắt phần tô: mặt cắt, đa tuyến có bề rộng, hình đặc, mũi tên', function* (cad) {
    const d = cad.doc, on = d.fillmode !== 0; const v = yield K('Hiện phần tô', ['ON', 'OFF'], { def: on ? 'ON' : 'OFF' }); if (!v || (v === 'ON') === on) return;
    cad.commit('FILL', () => { if (v === 'ON') delete d.fillmode; else d.fillmode = 0; d.blockVer = (d.blockVer || 0) + 1; }); if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry();
    cad.print(v === 'ON' ? 'Đã bật phần tô.' : 'Đã tắt phần tô: mặt cắt ẩn, đa tuyến có bề rộng và hình đặc chỉ còn viền (cả khi in).', 'ok');
  });

  def('XREF', ['XR', '-XREF', 'EXTERNALREFERENCES', 'THAMCHIEU'], 'Bản vẽ tham chiếu ngoài: gắn, gỡ, nhập hẳn, nạp lại, chọn tệp', function* (cad) {
    const L = CAD.Xref.names(cad.doc); if (!L.length) cad.print('Bản vẽ không có tham chiếu ngoài.');
    const used = CAD.Blocks.usedNames(cad.doc);
    for (const b of L) {
      const ok = b.xref.st === 'ok', s = !used.has(b.name.toUpperCase()) ? 'chưa chèn' : b.xref.ul ? 'đang gỡ tạm' : ok ? 'đã nạp' : 'chưa nạp được';
      cad.print(`${b.name} (${CAD.t ? CAD.t(s) : s}): ${b.xref.path}`, ok || b.xref.ul ? undefined : 'err');
    }
    const k = yield K('Tham chiếu ngoài', L.length ? ['Attach', 'Detach', 'Bind', 'Unload', 'Reload', 'Path'] : ['Attach'], { def: L.length ? 'Reload' : 'Attach' }); if (!k) return;
    if (k === 'Attach' || k === 'Detach' || k === 'Bind' || k === 'Unload' || (k === 'Reload' && L.some((b) => b.xref.ul))) { yield* COMMANDS['X' + k.toUpperCase()].fn(cad); return; }
    if (!cad.loadXrefs) return; if (k === 'Path') cad.pickXrefFiles(); else cad.loadXrefs();
  });

  def('BEDIT', ['BE'], 'Sửa định nghĩa khối (Block Editor)', function* (cad) {
    const B = CAD.Blocks, d = cad.doc;
    if (d.edit) { cad.print('Đang trong một phiên sửa khối. Dùng BCLOSE để đóng trước.', 'err'); return; }
    const s = selInsert(cad, (e) => !String(e.name).startsWith('*'));
    let name;
    for (;;) {
      name = yield T('Tên khối cần sửa (? = liệt kê):', { def: s ? s.name : vars.lastBlock });
      if (!name) return; name = name.trim();
      if (name === '?') { const own = Object.values(d.blocks).filter((b) => !b.name.startsWith('*') && !CAD.Xref.isLocked(d, b.name)).map((b) => b.name); cad.print('Khối trong bản vẽ: ' + (own.length ? own.join(', ') : '(chưa có)')); continue; }
      if (CAD.Xref.isLocked(d, name)) { cad.print(`"${name}" là bản vẽ tham chiếu: hãy mở và sửa tệp gốc.`, 'err'); continue; }
      if (!BNAME.test(name)) { cad.print('Tên khối không hợp lệ.', 'err'); continue; }
      break;
    }
    const isNew = !d.blocks[name.toUpperCase()] && !B.LIBRARY[name.toUpperCase()];
    let blk = null; cad.commit('BEDIT', () => { blk = B.beginBedit(d, name); });
    if (cad.selection) cad.selection.clear();
    if (cad.view && cad.view.zoomExtents) cad.view.zoomExtents();
    vars.lastBlock = blk.name;
    if (isNew) cad.print(`Tạo khối mới "${blk.name}" trong Block Editor (gốc chèn tại 0,0).`, 'ok');
    else cad.print(`Đang sửa khối "${blk.name}" (${blk.ents.length} đối tượng), gốc chèn tại ${G.fmt(blk.base ? blk.base.x : 0, cad.prec)},${G.fmt(blk.base ? blk.base.y : 0, cad.prec)}.`, 'ok');
    cad.print('BCLOSE: lưu hoặc huỷ thay đổi. ATTDEF: thêm thuộc tính. BPARAMETER: tham số khối động.');
  });
  def('REFEDIT', ['REFE'], 'Sửa khối tại chỗ trên bản vẽ', function* (cad) {
    const B = CAD.Blocks, d = cad.doc;
    if (d.edit) { cad.print('Đang trong một phiên sửa khối. Dùng BCLOSE để đóng trước.', 'err'); return; }
    let e = selInsert(cad);
    if (!e) { const r = yield ENT('Chọn tham chiếu khối cần sửa:', { filter: (x) => x.type === 'insert' }); if (!r) return; e = r.e; }
    const blk = blkOf(cad, e);
    if (!blk) { cad.print('Không tìm thấy định nghĩa khối.', 'err'); return; }
    if (String(e.name).startsWith('*')) { cad.print('Không sửa được khối vô danh.', 'err'); return; }
    if (CAD.Xref.isLocked(d, e.name)) { cad.print(`"${e.name}" là bản vẽ tham chiếu: hãy mở và sửa tệp gốc.`, 'err'); return; }
    if (!d.isEditable(e)) { cad.print('Đối tượng nằm trên layer bị khoá.', 'err'); return; }
    if (B.isDyn(blk)) cad.print('Khối động: REFEDIT sửa trên toàn bộ định nghĩa (tham số động của tham chiếu tạm bỏ qua).');
    cad.commit('REFEDIT', () => B.beginRefedit(d, e));
    if (cad.selection) cad.selection.clear();
    cad.print(`Đang sửa tại chỗ khối "${blk.name}": ${blk.ents.length} đối tượng trong tập làm việc, các đối tượng khác bị khoá. REFCLOSE: lưu hoặc huỷ.`, 'ok');
    if (d.edit.off) cad.print(CAD.t(`Tham chiếu này phóng X, Y khác nhau: ${d.edit.off.length} ràng buộc của khối được giữ theo toạ độ khối, nên góc vuông hay độ dài bằng nhau có thể trông lệch trên bản vẽ.`));
  });
  function* closeEdit(cad, label) {
    const d = cad.doc; const ed = d.edit;
    if (!ed) { cad.print('Không có phiên sửa khối nào đang mở.', 'err'); return; }
    const k = yield K(ed.kind === 'BEDIT' ? `Lưu thay đổi vào khối "${ed.name}"?` : `Lưu thay đổi tại chỗ vào khối "${ed.name}"?`, ['Save', 'Discard'], { def: 'Save' }); if (!k) return;
    let r = null; cad.commit(label, () => { r = CAD.Blocks.endEdit(d, k === 'Save'); });
    if (!r.ok) { d.cancelCheckpoint(); cad.print(r.err, 'err'); return; }
    if (cad.selection) cad.selection.clear();
    if (r.kind === 'BEDIT' && cad.view && cad.view.zoomExtents) cad.view.zoomExtents();
    const nRef = d.allEntities().filter((x) => x.type === 'insert' && String(x.name).toUpperCase() === String(r.name).toUpperCase()).length;
    if (r.saved) cad.print(`Đã lưu khối "${r.name}" (${r.n} đối tượng), cập nhật ${nRef} tham chiếu.`, 'ok');
    else cad.print(`Đã huỷ thay đổi của khối "${r.name}".`);
    if (r.lost) cad.print(CAD.t(`${r.lost} ràng buộc không còn đúng trong hệ trục của khối (tỉ lệ chèn lệch) nên đã bỏ.`));
  }
  def('BCLOSE', ['BC'], 'Đóng Block Editor (lưu / huỷ)', function* (cad) { yield* closeEdit(cad, 'BCLOSE'); });
  def('REFCLOSE', ['REFC'], 'Kết thúc sửa khối tại chỗ (lưu / huỷ)', function* (cad) { yield* closeEdit(cad, 'REFCLOSE'); });

  /* ---------- Thuộc tính khối: ATTDEF / ATTEDIT ---------- */
  function* attdefCmd(cad, o) {
    if (!o) {
      let tag = yield T('Tên thuộc tính (tag):'); if (!tag || !tag.trim()) return;
      tag = tag.trim().toUpperCase().replace(/\s+/g, '_');
      const prompt = yield T('Lời nhắc khi chèn:', { def: tag }); if (prompt == null) return;
      const dv = yield T('Giá trị mặc định (\\P = xuống dòng → thuộc tính nhiều dòng):', { def: '' }); if (dv == null) return;
      o = { tag, prompt: prompt || tag, def: CAD.Blocks.mlIn(dv || ''), h: vars.attH || cad.doc.textH || 2.5 };
      if (o.def.includes('\n')) o.ml = true;
    }
    for (;;) {
      const mkA = (p) => { const a = { type: 'attdef', tag: o.tag, prompt: o.prompt, def: o.def, p: G.copy(p), h: o.h, rot: 0, ha: 0, va: o.ml ? 3 : 0 }; if (o.hidden) a.hidden = true; if (o.constant) a.constant = true; if (o.ml) a.ml = true; return CAD.Syms.applyText(cad.doc, a, !o.ml); };
      const p = yield P(`Điểm đặt thuộc tính ${o.tag}${o.ml ? ' (góc trên trái)' : ''}`, { keywords: ['Height', 'Invisible', 'Constant', 'Multiline'], preview: (c) => [ghost(mkA(c))] });
      if (p === 'Multiline') { o.ml = !o.ml; cad.print(o.ml ? 'Thuộc tính nhiều dòng (giá trị gõ \\P để xuống dòng).' : 'Thuộc tính một dòng.'); continue; }
      if (p === 'Height') { const hh = yield D('Chiều cao chữ', { def: o.h }); if (typeof hh === 'number' && hh > 0) o.h = vars.attH = hh; continue; }
      if (p === 'Invisible') { o.hidden = !o.hidden; cad.print(o.hidden ? 'Thuộc tính ẩn (không hiện trên bản vẽ).' : 'Thuộc tính hiện.'); continue; }
      if (p === 'Constant') { o.constant = !o.constant; cad.print(o.constant ? 'Thuộc tính hằng (không hỏi khi chèn).' : 'Thuộc tính thay đổi được.'); continue; }
      if (!isPt(p)) return;
      cad.commit('ATTDEF', () => cad.doc.add(mkA(p)));
      cad.print(`Đã định nghĩa thuộc tính ${o.tag}.` + (cad.doc.edit && cad.doc.edit.kind === 'BEDIT' ? '' : ' Chọn thuộc tính cùng hình vẽ khi tạo khối (BLOCK).'));
      return;
    }
  }
  def('ATTDEF', ['ATT', 'DDATTDEF'], 'Định nghĩa thuộc tính khối', function* (cad) {
    const pend = vars.attPending; vars.attPending = null;
    if (!pend && cad.ui && cad.ui.attdefDialog) { cad.ui.attdefDialog(); return; }
    yield* attdefCmd(cad, pend);
  });
  def('-ATTDEF', [], 'Định nghĩa thuộc tính khối (dòng lệnh)', function* (cad) { yield* attdefCmd(cad, null); });
  const hasAtts = (cad, e) => CAD.Blocks.attDefs(blkOf(cad, e)).some((a) => !a.constant);
  function* atteditCmd(cad, dialog) {
    const B = CAD.Blocks;
    let e = selInsert(cad, (x) => hasAtts(cad, x));
    if (!e) { const r = yield ENT('Chọn tham chiếu khối có thuộc tính:', { filter: (x) => x.type === 'insert' && hasAtts(cad, x) }); if (!r) return; e = r.e; }
    if (!hasAtts(cad, e)) { cad.print('Khối này không có thuộc tính.', 'err'); return; }
    if (!cad.doc.isEditable(e)) { cad.print('Đối tượng nằm trên layer bị khoá.', 'err'); return; }
    if (dialog && cad.ui && cad.ui.attEditDialog) { cad.ui.attEditDialog(e); return; }
    const blk = blkOf(cad, e); const vals = Object.assign(B.defaultAtts(blk), e.atts || {});
    for (const a of B.attDefs(blk).filter((x) => !x.constant)) {
      const k = B.tagKey(a.tag); const ml = B.isML(a, vals[k]); const v = yield T(`${a.tag} <${B.mlOut(vals[k])}>:`, { def: B.mlOut(vals[k]) }); if (v == null) return; vals[k] = ml ? B.mlIn(v) : v;
    }
    cad.commit('ATTEDIT', () => { e.atts = vals; });
    cad.print(`Đã cập nhật thuộc tính của khối "${e.name}".`);
  }
  def('ATTEDIT', ['ATE', 'EATTEDIT', 'DDATTE'], 'Sửa giá trị thuộc tính của khối', function* (cad) { yield* atteditCmd(cad, true); });
  def('-ATTEDIT', [], 'Sửa giá trị thuộc tính (dòng lệnh)', function* (cad) { yield* atteditCmd(cad, false); });

  /* ---------- ATTSYNC / BATTMAN: đồng bộ & quản lý thuộc tính của khối ---------- */
  const attBlocks = (cad) => Object.values(cad.doc.blocks).filter((b) => b && !String(b.name).startsWith('*') && !CAD.Xref.isLocked(cad.doc, b.name) && CAD.Blocks.attDefs(b).length);
  function* pickAttBlock(cad, what) {
    const pre = selInsert(cad, (x) => !!blkOf(cad, x)); if (pre) return blkOf(cad, pre);
    for (;;) {
      const v = yield ENT(`${what}: chọn tham chiếu khối hoặc [Name/?]`, { keywords: ['Name', '?'], filter: (x) => x.type === 'insert' && !!blkOf(cad, x) });
      if (v == null) return null;
      if (v === '?') { const l = attBlocks(cad).map((b) => b.name); cad.print(l.length ? 'Khối có thuộc tính: ' + l.join(', ') : 'Không có khối nào có thuộc tính.'); continue; }
      if (v === 'Name') { const n = yield T('Tên khối:'); if (!n) return null; const b = cad.doc.blocks[String(n).trim().toUpperCase()]; if (!b) { cad.print(`Không có khối "${n}".`, 'err'); continue; } return b; }
      return v.e ? blkOf(cad, v.e) || null : null;
    }
  }
  def('ATTSYNC', [], 'Cập nhật thuộc tính của các tham chiếu theo định nghĩa khối', function* (cad) {
    if (cad.doc.edit) { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; }
    const blk = yield* pickAttBlock(cad, 'ATTSYNC'); if (!blk) return;
    const n = CAD.Blocks.insertsOf(cad.doc, blk.name).length; if (!n) { cad.print(`Khối "${blk.name}" chưa có tham chiếu nào.`); return; }
    cad.commit('ATTSYNC', () => CAD.Blocks.attSync(cad.doc, blk.name));
    cad.print(`ATTSYNC: đã cập nhật thuộc tính của ${n} tham chiếu khối "${blk.name}".`, 'ok');
  });
  def('BATTMAN', [], 'Quản lý thuộc tính của khối (thứ tự, lời nhắc, mặc định, chế độ)', function* (cad) {
    if (cad.doc.edit) { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; }
    if (!attBlocks(cad).length) { cad.print('Bản vẽ không có khối nào có thuộc tính.', 'err'); return; }
    const pre = selInsert(cad, (x) => !!blkOf(cad, x)); const b = pre ? blkOf(cad, pre) : null;
    if (cad.ui && cad.ui.battmanDialog) { cad.ui.battmanDialog(b && CAD.Blocks.attDefs(b).length ? b.name : null); return; }
    const blk = b || (yield* pickAttBlock(cad, 'BATTMAN')); if (!blk) return;
    for (const a of CAD.Blocks.attDefs(blk)) cad.print(`${a.tag}  "${a.prompt || ''}"  <${CAD.Blocks.mlOut(a.def || '')}>${a.hidden ? ' I' : ''}${a.constant ? ' C' : ''}${a.ml ? ' M' : ''}`);
  });

  /* ---------- WBLOCK: ghi khối / đối tượng ra file DXF riêng ---------- */
  def('WBLOCK', ['W'], 'Ghi khối hoặc đối tượng ra file DXF/DWG riêng', function* (cad) {
    const B = CAD.Blocks, d = cad.doc;
    if (d.edit) { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; }
    const pre = cad.selection ? [...cad.selection].filter((id) => d.get(id)) : [];
    const k = yield K('Nguồn ghi ra file', ['Block', 'Objects', 'Entire'], { def: pre.length ? 'Objects' : 'Block' }); if (!k) return;
    const ver = d.dxfVersion || 'R2018'; let out, fname;
    if (k === 'Block') {
      const s = selInsert(cad, (e) => !String(e.name).startsWith('*'));
      let name;
      for (;;) {
        name = yield T('Tên khối (? = liệt kê):', { def: s ? s.name : vars.lastBlock }); if (!name) return; name = name.trim();
        if (name === '?') { const own = Object.values(d.blocks).filter((b) => !b.name.startsWith('*') && !CAD.Xref.isLocked(d, b.name)).map((b) => b.name); cad.print('Khối trong bản vẽ: ' + (own.length ? own.join(', ') : '(chưa có)')); continue; }
        if (d.blocks[name.toUpperCase()]) break;
        if (B.LIBRARY[name.toUpperCase()]) { cad.commit('WBLOCK', () => B.fromLibrary(d, name)); break; }
        cad.print(`Không có khối "${name}". Gõ ? để xem danh sách.`, 'err');
      }
      out = B.wblockDoc(d, { block: name }); fname = d.blocks[name.toUpperCase()].name;
    } else if (k === 'Objects') {
      const ids = pre.length ? pre : ((yield S('Chọn đối tượng ghi ra file', { noPre: true })) || []); if (!ids.length) return;
      cad.setHighlight(ids);
      const base = yield P('Chỉ định điểm gốc:'); cad.setHighlight([]); if (!isPt(base)) return;
      out = B.wblockDoc(d, { ents: ids.map((id) => d.get(id)), base }); fname = (d.fileName || 'Drawing1').replace(/\.\w+$/, '') + '-wblock';
    } else { out = null; fname = (d.fileName || 'Drawing1').replace(/\.\w+$/, '') + '-copy'; }
    const txt = CAD.DXF.save(out || d, { version: ver });
    fname = fname.replace(/[<>/\\":;?*|,=`]/g, '_') + '.dxf';
    const n = out ? out.model.length : d.model.length, nb = Object.keys((out || d).blocks).filter((x) => !x.startsWith('*')).length;
    vars.lastWblock = { name: fname, txt, n };
    cad.print(`WBLOCK: ${n} đối tượng, ${nb} khối → ${fname} (DXF ${ver})`);
    if (cad.saveText) cad.saveText(fname, txt, ver, ver === 'R2018' ? null : () => CAD.DXF.save(out || d, { version: 'R2018' }));
  });

  /* ---------- Khối động (cơ bản) ---------- */
  const beditDyn = (cad) => {
    const ed = cad.doc.edit;
    if (!ed || ed.kind !== 'BEDIT') { cad.print('Lệnh này chỉ dùng khi đang sửa khối (BEDIT hoặc REFEDIT).', 'err'); return null; }
    if (!ed.dyn) ed.dyn = {}; return ed;
  };
  /** Chọn đối tượng trong Block Editor → khoá ổn định (bk) */
  function* pickKeys(cad, msg) {
    const ids = (yield S(msg)) || []; if (!ids.length) return null;
    CAD.Blocks.ensureKeys(cad.doc.model); return ids.map((id) => cad.doc.get(id)).filter(Boolean).map((e) => e.bk);
  }
  const agNew = (D) => 1 + Math.max(0, ...D.ag.params.map((q) => q.id), ...((D.cp && D.cp.vars) || []).map((q) => q.id || 0)); // id nút chưa dùng
  const hasAl = (D) => (D.ag ? D.ag.params.some((q) => q.t === 'al') : !!(D.al && D.al.length));
  /** Khung kéo giãn (hai góc) */
  function* askFrame() {
    const c1 = yield P('Góc thứ nhất của khung kéo giãn (Enter: không kéo giãn):'); if (c1 == null) return null; if (!isPt(c1)) return undefined;
    const c2 = yield P('Góc đối diện:', { rect: c1 }); if (!isPt(c2)) return undefined;
    return { minx: Math.min(c1.x, c2.x), maxx: Math.max(c1.x, c2.x), miny: Math.min(c1.y, c2.y), maxy: Math.max(c1.y, c2.y) };
  }
  /** Bảng tra: nhập các dòng (tên + giá trị từng tham số) */
  /** Bảng tra vừa đổi mà bảng thuộc tính đang trỏ tới */
  const tabWarn = (cad, D) => { if (CAD.Blocks.tabBad(D)) cad.print('Bảng thuộc tính đang trỏ tới dòng hoặc bảng tra vừa bỏ: hãy sửa lại bằng BTABLE.', 'err'); };
  function* askLookup(cad, D, others) {
    const rows = []; const B = CAD.Blocks;
    const has = { dist: !!D.stretch, ang: !!D.rot, flip: !!D.flip, vis: !!(D.vis && D.vis.states && D.vis.states.length), xy: !!D.xy, polar: !!D.polar };
    if (!Object.values(has).some(Boolean)) { cad.print('Bảng tra cần ít nhất một tham số khác (Linear, Rotation, Flip, Visibility, XY, Polar).', 'err'); return null; }
    if (others.length) { // khối đã có bảng khác: chọn tham số thuộc bảng này
      const KN = { Linear: 'dist', Rotation: 'ang', Flip: 'flip', Visibility: 'vis', XY: 'xy', Polar: 'polar' }, all = Object.keys(KN).filter((q) => has[KN[q]]), used = new Set(others.flatMap((T) => T.rows.flatMap((r) => Object.keys(r.v)))), free = all.filter((q) => !used.has(KN[q]));
      const t = yield T(CAD.t(`Các tham số thuộc bảng này, cách nhau dấu ; (${all.join(', ')}):`), { def: (free.length ? free : all).join('; ') }); if (typeof t !== 'string') return null;
      const pick = t.split(/[;,]/).map((s) => s.trim().toUpperCase()).filter(Boolean).map((s) => all.find((q) => q.toUpperCase() === s)); if (!pick.length || pick.some((q) => !q)) { cad.print('Tên tham số không đúng.', 'err'); return null; }
      for (const q of all) if (!pick.includes(q)) has[KN[q]] = false;
    }
    for (;;) {
      const label = yield T(CAD.t(`Tên dòng ${rows.length + 1} của bảng tra (Enter: xong):`), { def: '' }); if (label == null) return null; if (!label.trim()) break;
      const v = {};
      if (has.dist) { const x = yield D2('Khoảng cách kéo giãn', { def: G.dist(D.stretch.p1, D.stretch.p2) }); if (typeof x !== 'number' || !(x > 0)) return null; v.dist = x; }
      if (has.ang) { const x = yield A('Góc xoay (tham số)', { def: G.deg(D.rot.a0 || 0) }); if (typeof x !== 'number') return null; v.ang = G.normAng(G.rad(x)); }
      if (has.flip) { const x = yield K('Lật', ['Yes', 'No'], { def: 'No' }); if (!x) return null; v.flip = x === 'Yes'; }
      if (has.vis) { const t = yield T(CAD.t(`Trạng thái hiển thị (${D.vis.states.map((s) => s.name).join(', ')}):`), { def: D.vis.states[0].name }); if (t == null) return null;
        const st = D.vis.states.find((s) => s.name.toUpperCase() === t.trim().toUpperCase()); if (!st) { cad.print(CAD.t(`Không có trạng thái "${t}".`), 'err'); return null; } v.vis = st.name; }
      if (has.xy) { const d0 = G.sub(D.xy.p2, D.xy.p1); const t = yield T('Giá trị X,Y:', { def: G.fmt(d0.x, 6) + ',' + G.fmt(d0.y, 6) }); if (t == null) return null;
        const m = /^\s*(-?[\d.]+(?:e-?\d+)?)\s*[,;]\s*(-?[\d.]+(?:e-?\d+)?)\s*$/i.exec(t); if (!m) { cad.print('Cần nhập dạng X,Y.', 'err'); return null; } v.xy = { x: +m[1], y: +m[2] }; }
      if (has.polar) { const p0 = B.polarVal(D, null); const t = yield T('Khoảng cách<góc:', { def: G.fmt(p0.d, 6) + '<' + G.fmt(G.deg(p0.a), 6) }); if (t == null) return null;
        const m = /^\s*([\d.]+(?:e-?\d+)?)\s*<\s*(-?[\d.]+(?:e-?\d+)?)\s*$/i.exec(t); if (!m || !(+m[1] > 0)) { cad.print('Cần nhập dạng khoảng cách<góc.', 'err'); return null; } v.polar = { d: +m[1], a: G.normAng(G.rad(+m[2])) }; }
      rows.push({ label: label.trim(), v });
    }
    return rows;
  }
  def('BPARAMETER', ['BPARAM'], 'Thêm tham số khối động (hiển thị, lật, kéo giãn, xoay, XY, cực, mảng, căn theo đối tượng, điểm gốc, bảng tra, người dùng)', function* (cad) {
    const ed = beditDyn(cad); if (!ed) return;
    const k = yield K('Loại tham số', ['Visibility', 'Flip', 'Linear', 'Rotation', 'XY', 'Polar', 'Array', 'alIgnment', 'Base', 'Lookup', 'User', 'Remove'], { def: 'Visibility' }); if (!k) return;
    if (k === 'Visibility') {
      if (ed.dyn.vis && ed.dyn.vis.states.length) { cad.print('Khối đã có tham số hiển thị. Dùng BVSTATE để thêm trạng thái.'); return; }
      cad.commit('BPARAMETER', () => { ed.dyn.vis = { states: [{ name: 'VisibilityState0', hide: [] }] }; ed.vis = 'VisibilityState0'; });
      cad.print('Đã thêm tham số hiển thị (trạng thái "VisibilityState0"). BVSTATE: thêm/đổi trạng thái; BVHIDE / BVSHOW: ẩn/hiện đối tượng.', 'ok');
    } else if (k === 'Flip') {
      const a = yield P('Điểm đầu đường lật:'); if (!isPt(a)) return;
      const b = yield P('Điểm cuối đường lật:', { base: a }); if (!isPt(b) || G.eq(a, b)) return;
      cad.commit('BPARAMETER', () => { ed.dyn.flip = { p1: G.copy(a), p2: G.copy(b) }; });
      cad.print('Đã thêm tham số lật. Lật từng tham chiếu bằng DYNPROP hoặc bảng thuộc tính.', 'ok');
    } else if (k === 'Linear') {
      const a = yield P('Điểm đầu tham số kéo giãn:'); if (!isPt(a)) return;
      const b = yield P('Điểm cuối (khoảng cách mặc định):', { base: a }); if (!isPt(b) || G.eq(a, b)) return;
      const c1 = yield P('Góc thứ nhất của khung kéo giãn:'); if (!isPt(c1)) return;
      const c2 = yield P('Góc đối diện:', { rect: c1 }); if (!isPt(c2)) return;
      const frame = { minx: Math.min(c1.x, c2.x), maxx: Math.max(c1.x, c2.x), miny: Math.min(c1.y, c2.y), maxy: Math.max(c1.y, c2.y) };
      cad.commit('BPARAMETER', () => { ed.dyn.stretch = { p1: G.copy(a), p2: G.copy(b), frame }; });
      cad.print(`Đã thêm tham số kéo giãn, khoảng cách mặc định ${G.fmt(G.dist(a, b), cad.prec)}.`, 'ok');
    } else if (k === 'Rotation') {
      const c = yield P('Tâm xoay:'); if (!isPt(c)) return;
      const q = yield P('Bán kính và góc mặc định (vị trí grip xoay):', { base: c }); if (!isPt(q) || G.eq(c, q)) return;
      const keys = yield* pickKeys(cad, 'Chọn đối tượng sẽ xoay theo tham số'); if (!keys) return;
      cad.commit('BPARAMETER', () => { ed.dyn.rot = { c: G.copy(c), r: G.dist(c, q), a0: G.normAng(G.ang(c, q)), keys }; });
      cad.print(`Đã thêm tham số xoay (${keys.length} đối tượng), góc mặc định ${G.fmt(G.deg(G.normAng(G.ang(c, q))), 2)}°.`, 'ok');
    } else if (k === 'alIgnment') {
      let tan = false, a;
      for (;;) { a = yield P('Điểm căn (grip căn theo đối tượng khác):', { keywords: ['Type'] }); if (a !== 'Type') break; const t = yield K('Kiểu căn', ['Perpendicular', 'Tangent'], { def: tan ? 'Tangent' : 'Perpendicular' }); if (!t) return; tan = t === 'Tangent'; }
      if (!isPt(a)) return; const b = yield P('Hướng căn:', { base: a }); if (!isPt(b) || G.eq(a, b)) return;
      cad.commit('BPARAMETER', () => { const q = Object.assign({ p1: G.copy(a), p2: G.copy(b) }, tan ? { tan: true } : {}); if (ed.dyn.ag) ed.dyn.ag = Object.assign({}, ed.dyn.ag, { params: [...ed.dyn.ag.params, Object.assign({ id: agNew(ed.dyn), t: 'al', name: 'Alignment' }, q)] }); else ed.dyn.al = [...(ed.dyn.al || []), q]; });
      cad.print('Đã thêm tham số căn: kéo grip căn của tham chiếu tới gần một đối tượng thì khối xoay theo đối tượng đó.', 'ok');
    } else if (k === 'Base') {
      if (CAD.Blocks.basePt(ed.dyn)) cad.print('Khối đã có tham số điểm gốc, điểm mới thay điểm cũ.');
      const a = yield P('Vị trí điểm gốc của khối:'); if (!isPt(a)) return;
      cad.commit('BPARAMETER', () => { const o = ed.dyn.ag; if (!o) ed.dyn.bp = G.copy(a); else ed.dyn.ag = Object.assign({}, o, { params: o.params.some((q) => q.t === 'bp') ? o.params.map((q) => (q.t === 'bp' ? Object.assign({}, q, { p1: G.copy(a) }) : q)) : [...o.params, { id: agNew(ed.dyn), t: 'bp', p1: G.copy(a), name: 'Base Point' }] }); });
      cad.print('Đã đặt tham số điểm gốc: khi lưu khối, điểm chèn của mọi tham chiếu là điểm này.', 'ok');
    } else if (k === 'XY') {
      const a = yield P('Gốc tham số XY:'); if (!isPt(a)) return;
      const b = yield P('Góc đối diện (giá trị X, Y mặc định):', { base: a, rect: a }); if (!isPt(b) || G.eq(a, b)) return;
      const frame = yield* askFrame(); if (frame === undefined) return;
      cad.commit('BPARAMETER', () => { ed.dyn.xy = Object.assign({ p1: G.copy(a), p2: G.copy(b) }, frame ? { frame } : {}); });
      cad.print(CAD.t(`Đã thêm tham số XY: X = ${G.fmt(b.x - a.x, cad.prec)}, Y = ${G.fmt(b.y - a.y, cad.prec)}${frame ? ', có khung kéo giãn' : ''}.`), 'ok');
    } else if (k === 'Polar') {
      const a = yield P('Gốc tham số cực:'); if (!isPt(a)) return;
      const b = yield P('Điểm cuối (khoảng cách và góc mặc định):', { base: a }); if (!isPt(b) || G.eq(a, b)) return;
      const frame = yield* askFrame(); if (frame === undefined) return;
      const ids = (yield S('Chọn đối tượng chỉ xoay theo góc (Enter: không có)')) || [];
      if (ids.length) CAD.Blocks.ensureKeys(cad.doc.model); const keys = ids.map((id) => cad.doc.get(id)).filter(Boolean).map((e) => e.bk);
      cad.commit('BPARAMETER', () => { ed.dyn.polar = Object.assign({ p1: G.copy(a), p2: G.copy(b) }, frame ? { frame } : {}, keys.length ? { keys } : {}); });
      cad.print(CAD.t(`Đã thêm tham số cực: khoảng cách ${G.fmt(G.dist(a, b), cad.prec)}, góc ${G.fmt(G.deg(G.ang(a, b)), 2)}°.`), 'ok');
    } else if (k === 'Lookup') {
      const B = CAD.Blocks, LT = B.lookTables(ed.dyn); let at = 0, name = null; // đã có bảng: tên trùng thì thay bảng đó, tên mới thì thêm bảng
      if (LT.length) {
        cad.print(CAD.t('Bảng tra hiện có: ') + LT.map(B.lookName).join(', ')); const nw = (() => { for (let i = LT.length + 1; ; i++) if (!LT.some((q, j) => B.lookName(q, j).toUpperCase() === 'LOOKUP' + i)) return 'Lookup' + i; })();
        const t = yield T('Tên bảng tra (tên đang có: thay bảng đó):', { def: nw }); if (typeof t !== 'string' || !t.trim()) return; name = t.trim(); const i = LT.findIndex((q, j) => B.lookName(q, j).toUpperCase() === name.toUpperCase()); at = i < 0 ? LT.length : i;
      }
      const rows = yield* askLookup(cad, ed.dyn, LT.filter((_, i) => i !== at)); if (!rows) return; if (!rows.length) { cad.print('Bảng tra không có dòng nào.', 'err'); return; }
      cad.commit('BPARAMETER', () => { const L = LT.slice(), o = LT[at]; L[at] = Object.assign({}, o && o.id != null ? { id: o.id } : {}, o && o.at ? { at: o.at } : {}, name ? { name } : {}, { rows }); B.setLookTables(ed.dyn, L); }); tabWarn(cad, ed.dyn);
      cad.print(CAD.t(`Đã thêm bảng tra ${rows.length} dòng: ${rows.map((r) => r.label).join(', ')}.`), 'ok');
    } else if (k === 'User') {
      const nm0 = yield T('Tên tham số người dùng:'); if (!nm0) return; const nm = nm0.trim();
      if (!CAD.Blocks.userNameOk(nm)) { cad.print('Tên chỉ gồm chữ, số, dấu _ và không bắt đầu bằng số.', 'err'); return; }
      const old = (ed.dyn.user || []).find((p) => p.name.toUpperCase() === nm.toUpperCase());
      const KT = { Distance: 'dist', Area: 'area', Volume: 'vol', Real: 'real', Angle: 'ang', String: 'text' };
      const ty = yield K('Kiểu giá trị', Object.keys(KT), { def: old ? Object.keys(KT).find((q) => KT[q] === old.t) : 'Distance' }); if (!ty) return; const t = KT[ty]; const same = old && old.t === t;
      let v;
      if (t === 'text') { v = yield T('Giá trị mặc định:', { def: same ? old.v : '' }); if (typeof v !== 'string') return; }
      else if (t === 'ang') { v = yield A('Giá trị mặc định (độ)', { def: same ? G.deg(old.v) : 0 }); if (typeof v !== 'number') return; v = G.rad(v); }
      else { v = yield N('Giá trị mặc định', { def: same ? old.v : 1 }); if (typeof v !== 'number') return; }
      cad.commit('BPARAMETER', () => { const L = (ed.dyn.user || []).slice(); const q = { name: old ? old.name : nm, t, v }; const i = L.indexOf(old); if (i >= 0) L[i] = q; else L.push(q); ed.dyn.user = L; });
      cad.print(CAD.t(`Đã đặt tham số người dùng "${old ? old.name : nm}". Đổi giá trị từng tham chiếu bằng DYNPROP hoặc bảng thuộc tính.`), 'ok');
    } else if (k === 'Array' && ed.dyn.xy && (!ed.dyn.stretch || (yield K('Mảng theo', ['XY', 'Linear'], { def: 'XY' })) === 'XY')) {
      const keys = yield* pickKeys(cad, 'Chọn đối tượng sẽ lặp theo hàng / cột'); if (!keys) return;
      const d0 = G.sub(ed.dyn.xy.p2, ed.dyn.xy.p1);
      const gx = yield D2('Khoảng cách cột', { def: Math.abs(d0.x) }); if (typeof gx !== 'number' || !(gx > 0)) return;
      const gy = yield D2('Khoảng cách hàng', { def: Math.abs(d0.y) }); if (typeof gy !== 'number' || !(gy > 0)) return;
      cad.commit('BPARAMETER', () => { ed.dyn.xy = Object.assign({}, ed.dyn.xy, { array: { keys, gx, gy } }); });
      cad.print(CAD.t(`Đã thêm mảng XY: ${keys.length} đối tượng, cột cách ${G.fmt(gx, cad.prec)}, hàng cách ${G.fmt(gy, cad.prec)}.`), 'ok');
    } else if (k === 'Array') {
      if (!ed.dyn.stretch) { cad.print('Mảng chạy theo tham số kéo giãn: hãy thêm tham số Linear (hoặc XY) trước.', 'err'); return; }
      const keys = yield* pickKeys(cad, 'Chọn đối tượng sẽ lặp theo chiều kéo giãn'); if (!keys) return;
      const L0 = G.dist(ed.dyn.stretch.p1, ed.dyn.stretch.p2);
      const g = yield D('Khoảng cách giữa các phần tử', { def: L0 }); if (typeof g !== 'number' || !(g > 0)) return;
      cad.commit('BPARAMETER', () => { ed.dyn.array = { keys, gap: g }; });
      cad.print(`Đã thêm mảng: ${keys.length} đối tượng, cách ${G.fmt(g, cad.prec)} — số phần tử = phần nguyên(chiều dài / ${G.fmt(g, cad.prec)}).`, 'ok');
    } else {
      const r = yield K('Bỏ tham số', ['Visibility', 'Flip', 'Linear', 'Rotation', 'XY', 'Polar', 'Array', ...(hasAl(ed.dyn) ? ['alIgnment'] : []), ...(CAD.Blocks.basePt(ed.dyn) ? ['Base'] : []), 'Lookup', ...(ed.dyn.user && ed.dyn.user.length ? ['User'] : [])], {}); if (!r) return;
      if (r === 'alIgnment' || r === 'Base') { // bỏ khỏi đồ thị (kể cả tập chọn của hành động) hoặc mô hình đơn
        const t = r === 'Base' ? 'bp' : 'al'; cad.commit('BPARAMETER', () => { const o = ed.dyn.ag; if (!o) { delete ed.dyn[t]; return; } const rm = new Set(o.params.filter((q) => q.t === t).map((q) => q.id));
          ed.dyn.ag = { params: o.params.filter((q) => !rm.has(q.id)), acts: o.acts.map((a) => Object.assign({}, a, a.prm ? { prm: a.prm.filter((id) => !rm.has(id)) } : {}, a.pp ? { pp: a.pp.filter((q) => !rm.has(q[0])) } : {})) }; if (!ed.dyn.ag.params.length) delete ed.dyn.ag; });
        cad.print(r === 'Base' ? 'Đã bỏ tham số điểm gốc (điểm gốc của khối giữ nguyên chỗ hiện tại).' : 'Đã bỏ tham số căn.', 'ok'); return;
      }
      if (r === 'User') {
        const L = ed.dyn.user; cad.print(CAD.t('Tham số người dùng: ') + L.map((p) => p.name).join(', '));
        const n = L.length === 1 ? L[0].name : yield T('Tên tham số cần bỏ:'); if (!n) return; const i = L.findIndex((p) => p.name.toUpperCase() === n.trim().toUpperCase()); if (i < 0) { cad.print(CAD.t(`Không có tham số "${n}".`), 'err'); return; }
        cad.commit('BPARAMETER', () => { const R = L.filter((_, j) => j !== i); if (R.length) ed.dyn.user = R; else delete ed.dyn.user; }); return;
      }
      if (r === 'Lookup' && CAD.Blocks.lookTables(ed.dyn).length > 1) {
        const B = CAD.Blocks, LT = B.lookTables(ed.dyn); cad.print(CAD.t('Bảng tra hiện có: ') + LT.map(B.lookName).join(', '));
        const n = yield T('Tên bảng tra cần bỏ:', { def: B.lookName(LT[LT.length - 1], LT.length - 1) }); if (typeof n !== 'string') return; const i = LT.findIndex((q, j) => B.lookName(q, j).toUpperCase() === n.trim().toUpperCase()); if (i < 0) { cad.print(CAD.t(`Không có bảng tra "${n}".`), 'err'); return; }
        cad.commit('BPARAMETER', () => { B.setLookTables(ed.dyn, LT.filter((_, j) => j !== i)); }); tabWarn(cad, ed.dyn); return;
      }
      const key = { Visibility: 'vis', Flip: 'flip', Linear: 'stretch', Rotation: 'rot', XY: 'xy', Polar: 'polar', Array: 'array', Lookup: 'lookup' }[r];
      cad.commit('BPARAMETER', () => {
        if (key === 'array') { delete ed.dyn.array; if (ed.dyn.xy) delete ed.dyn.xy.array; } else delete ed.dyn[key];
        if (key === 'stretch') delete ed.dyn.array; if (key === 'vis') ed.vis = null;
        // dòng bảng tra bỏ giá trị của tham số đã xoá
        const lk = { stretch: 'dist', rot: 'ang', flip: 'flip', vis: 'vis', xy: 'xy', polar: 'polar' }[key];
        if (lk && ed.dyn.lookup) { const LT = CAD.Blocks.lookTables(ed.dyn); for (const q of LT) { for (const row of q.rows) delete row.v[lk]; q.rows = q.rows.filter((row) => Object.keys(row.v).length); } CAD.Blocks.setLookTables(ed.dyn, LT.filter((q) => q.rows.length)); }
      });
    }
  });
  def('BVSTATE', ['BVS'], 'Trạng thái hiển thị của khối động', function* (cad) {
    const ed = beditDyn(cad); if (!ed) return;
    const V = ed.dyn.vis; if (!V || !V.states.length) { cad.print('Khối chưa có tham số hiển thị (BPARAMETER → Visibility).', 'err'); return; }
    const cur = CAD.Blocks.editVis(cad.doc);
    cad.print('Trạng thái hiển thị: ' + V.states.map((s) => (s === cur ? '*' : '') + s.name).join(', '));
    const k = yield K('Trạng thái hiển thị', ['Set', 'New', 'Rename', 'Delete'], { def: 'Set' }); if (!k) return;
    const find = (n) => V.states.find((s) => s.name.toUpperCase() === String(n).trim().toUpperCase()) || V.states[parseInt(n, 10) - 1];
    if (k === 'Set') {
      const n = yield T('Tên trạng thái cần đặt hiện hành:'); if (!n) return; const st = find(n);
      if (!st) { cad.print(`Không có trạng thái "${n}".`, 'err'); return; }
      cad.commit('BVSTATE', () => { ed.vis = st.name; });
    } else if (k === 'New' || k === 'Rename') {
      let n = yield T(k === 'New' ? 'Tên trạng thái mới:' : 'Tên mới:'); if (!n || !n.trim()) return; n = n.trim();
      if (V.states.some((s) => s.name.toUpperCase() === n.toUpperCase())) { cad.print(`Trạng thái "${n}" đã có.`, 'err'); return; }
      cad.commit('BVSTATE', () => { if (k === 'New') V.states.push({ name: n, hide: cur ? cur.hide.slice() : [] }); else cur.name = n; ed.vis = n; });
    } else {
      if (V.states.length < 2) { cad.print('Phải còn ít nhất một trạng thái.', 'err'); return; }
      cad.commit('BVSTATE', () => { V.states.splice(V.states.indexOf(cur), 1); ed.vis = V.states[0].name; });
    }
    cad.print('Trạng thái hiện hành: ' + CAD.Blocks.editVis(cad.doc).name);
  });
  function* bvToggle(cad, hide) {
    const ed = beditDyn(cad); if (!ed) return;
    const st = CAD.Blocks.editVis(cad.doc); if (!st) { cad.print('Khối chưa có tham số hiển thị (BPARAMETER → Visibility).', 'err'); return; }
    const ids = (yield S(hide ? 'Chọn đối tượng cần ẩn ở trạng thái hiện hành' : 'Chọn đối tượng cần hiện ở trạng thái hiện hành')) || []; if (!ids.length) return;
    cad.commit(hide ? 'BVHIDE' : 'BVSHOW', () => {
      CAD.Blocks.ensureKeys(cad.doc.model);
      const set = new Set(st.hide); for (const id of ids) { const e = cad.doc.get(id); if (e) { if (hide) set.add(e.bk); else set.delete(e.bk); } }
      st.hide = [...set];
    });
    cad.print(`${hide ? 'Đã ẩn' : 'Đã hiện'} ${ids.length} đối tượng ở trạng thái "${st.name}".`);
  }
  def('BVHIDE', ['BVH'], 'Ẩn đối tượng ở trạng thái hiển thị hiện hành', function* (cad) { yield* bvToggle(cad, true); });
  def('BVSHOW', [], 'Hiện đối tượng ở trạng thái hiển thị hiện hành', function* (cad) { yield* bvToggle(cad, false); });
  def('DYNPROP', ['BDYN'], 'Đặt tham số động cho tham chiếu khối (hiển thị, lật, kéo giãn, xoay, XY, cực, bảng tra, người dùng)', function* (cad) {
    const B = CAD.Blocks; const dynOk = (x) => B.isDyn(blkOf(cad, x)) || !!B.cpRef(x, cad.doc);
    let e = selInsert(cad, dynOk);
    if (!e) { const r = yield ENT('Chọn tham chiếu khối động:', { filter: (x) => x.type === 'insert' && dynOk(x) }); if (!r) return; e = r.e; }
    if (!dynOk(e)) { cad.print('Đây không phải khối động.', 'err'); return; }
    if (!cad.doc.isEditable(e)) { cad.print('Đối tượng nằm trên layer bị khoá.', 'err'); return; }
    const e1 = B.linkRef(E.clone(e), cad.doc), DB = blkOf(cad, e1), DY = DB.dyn || {}; const kws = []; const CR = B.cpRef(e, cad.doc); if (CR) kws.push('Dimension'); // e1: khối *U xem như trỏ thẳng vào định nghĩa
    const AP = DY.ag ? DY.ag.params.filter((q) => q.t !== 'al' && q.t !== 'bp') : []; if (AP.length) kws.push('Parameter');
    if (DY.vis && DY.vis.states.length) kws.push('Visibility'); if (DY.flip) kws.push('Flip'); if (DY.stretch) kws.push('Stretch'); if (DY.rot) kws.push('Rotation');
    if (DY.xy) kws.push('XY'); if (DY.polar) kws.push('Polar'); if (B.lookTables(DY).length) kws.push('Lookup'); if (DY.user && DY.user.length) kws.push('User');
    if (!kws.length) { cad.print('Khối này không có tham số nào đổi được bằng lệnh (chỉ có grip căn hoặc điểm gốc).'); return; }
    const k = yield K('Tham số', kws, { def: kws[0] }); if (!k) return;
    if (k === 'Parameter') { // tham số theo đồ thị AutoCAD: gọi theo tên
      const nm = (q) => q.label || q.name || '#' + q.id, V = B.agRun(DB, e1, cad.doc, []).vals, F = (v) => G.fmt(v, 6);
      const tx = (q) => { const v = V[q.id]; return q.t === 'flip' ? CAD.t(v ? 'Có' : 'Không') : q.t === 'rot' ? F(G.deg(v)) + '°' : q.t === 'lin' ? F(v) : q.t === 'pol' ? F(v.d) + ' < ' + F(G.deg(v.a)) + '°' : q.t === 'xy' ? F(v.x * B.xySign(q, 'x')) + ',' + F(v.y * B.xySign(q, 'y')) : F(v.x) + ',' + F(v.y); }; cad.print(CAD.t('Tham số: ') + AP.map((q) => `${nm(q)} = ${tx(q)}`).join(', '));
      const n = AP.length === 1 ? nm(AP[0]) : yield T('Tên tham số:', { def: nm(AP[0]) }); if (typeof n !== 'string') return; const q = AP.find((x) => nm(x).toUpperCase() === n.trim().toUpperCase()); if (!q) { cad.print(CAD.t(`Không có tham số "${n}".`), 'err'); return; } let v = V[q.id];
      if (q.t === 'flip') v = !v; else if (q.t === 'lin') { v = yield D2('Khoảng cách', { def: v }); if (typeof v !== 'number' || !(v > 0)) return; } else if (q.t === 'rot') { v = yield A('Góc', { def: G.deg(v) }); if (typeof v !== 'number') return; v = G.normAng(G.rad(v)); }
      else if (q.t === 'pol') { const r = yield D2('Khoảng cách', { def: v.d }); if (typeof r !== 'number' || !(r > 0)) return; const a = yield A('Góc', { def: G.deg(v.a) }); if (typeof a !== 'number') return; v = { d: r, a: G.normAng(G.rad(a)) }; }
      else { const sx = q.t === 'xy' ? B.xySign(q, 'x') : 1, sy = q.t === 'xy' ? B.xySign(q, 'y') : 1, x = yield N('Giá trị X', { def: v.x * sx }); if (typeof x !== 'number') return; const y = yield N('Giá trị Y', { def: v.y * sy }); if (typeof y !== 'number') return; v = { x: x * sx, y: y * sy }; }
      cad.commit('DYNPROP', () => { cad.doc.touch(e); B.linkRef(e, cad.doc); B.keepPlace(e, cad.doc, () => { e.dyn = Object.assign({}, e.dyn || {}, { gv: Object.assign({}, (e.dyn && e.dyn.gv) || {}, { [q.id]: v }) }); }); }); return;
    }
    if (k === 'Dimension') { // tham số kích thước: giải lại ràng buộc của khối ở tham chiếu này
      const cp = CR.def.dyn.cp, V = B.cpVals(CR, e), L = cp.vars.filter((q) => q.id != null), tx = (v) => (typeof v === 'number' ? G.fmt(v, 6) : v); let set = null;
      cad.print(CAD.t('Tham số kích thước: ') + L.map((q) => `${q.n} = ${tx(V.get(q.n.toUpperCase()))}`).join(', '));
      if (cp.lock) { cad.print('Khối có bảng thuộc tính chưa đọc được: không đổi được tham số.', 'err'); return; }
      if (cp.table) {
        const cur = B.cpRow(CR, e), R = cp.table.rows; cad.print(CAD.t('Bảng thuộc tính: ') + R.map((r, i) => `${i + 1}. ${i === cur ? '*' : ''}${r.map(B.cellText).join(' · ')}`).join(', '));
        const t = yield T('Dòng của bảng (số thứ tự hoặc giá trị cột đầu):', { def: cur < 0 ? '1' : String(cur + 1) }); if (typeof t !== 'string' || !t.trim()) return; const r = R.find((q) => String(tx(q[0])).toUpperCase() === t.trim().toUpperCase()) || R[parseInt(t, 10) - 1]; if (!r) { cad.print(CAD.t(`Không có dòng "${t}".`), 'err'); return; } set = Object.fromEntries(cp.table.cols.map((n, i) => [n, r[i]]));
      } else {
        const n = L.length === 1 ? L[0].n : yield T('Tên tham số:', { def: L[0].n }); if (typeof n !== 'string') return; const q = L.find((x) => x.n.toUpperCase() === n.trim().toUpperCase()); if (!q) { cad.print(CAD.t(`Không có tham số "${n}".`), 'err'); return; }
        const v0 = V.get(q.n.toUpperCase()); if (q.list) cad.print(CAD.t('Giá trị cho phép: ') + q.list.map(tx).join(', ')); const v = q.t === 'text' ? yield T('Giá trị:', { def: v0 }) : yield N('Giá trị', { def: v0 }); if (typeof v !== (q.t === 'text' ? 'string' : 'number')) return; set = { [q.n]: v };
      }
      let er = null; cad.commit('DYNPROP', () => { cad.doc.touch(e); er = B.setCp(e, cad.doc, set); }); if (er) cad.print(er, 'err'); else cad.print('Đã giải lại khối theo tham số mới.', 'ok'); return;
    }
    const dyn = Object.assign({}, e1.dyn || {});
    if (k === 'Visibility') {
      const cur = B.visState(DB, e1);
      cad.print('Trạng thái hiển thị: ' + DY.vis.states.map((s, i) => `${i + 1}. ${s.name}`).join(', '));
      const n = yield T('Trạng thái hiển thị:', { def: cur.name }); if (!n) return;
      const st = DY.vis.states.find((s) => s.name.toUpperCase() === n.trim().toUpperCase()) || DY.vis.states[parseInt(n, 10) - 1];
      if (!st) { cad.print(`Không có trạng thái "${n}".`, 'err'); return; }
      dyn.vis = st.name;
    } else if (k === 'User') {
      const L = DY.user; const tx = (p) => { const v = B.userVal(p, e); return p.t === 'text' ? v : p.t === 'ang' ? G.fmt(G.deg(v), 4) + '°' : G.fmt(v, cad.prec); };
      cad.print(CAD.t('Tham số người dùng: ') + L.map((p) => `${p.name} = ${tx(p)}`).join(', '));
      const n = L.length === 1 ? L[0].name : yield T('Tên tham số người dùng:', { def: L[0].name }); if (!n) return;
      const p = L.find((q) => q.name.toUpperCase() === n.trim().toUpperCase()); if (!p) { cad.print(CAD.t(`Không có tham số "${n}".`), 'err'); return; }
      let v; const v0 = B.userVal(p, e);
      if (p.t === 'text') { v = yield T('Giá trị:', { def: v0 }); if (typeof v !== 'string') return; }
      else if (p.t === 'ang') { v = yield A('Giá trị (độ)', { def: G.deg(v0) }); if (typeof v !== 'number') return; v = G.rad(v); }
      else { v = yield N('Giá trị', { def: v0 }); if (typeof v !== 'number') return; }
      Object.assign(dyn, B.setUser(dyn, p.name, v));
    } else if (k === 'Flip') dyn.flip = !dyn.flip;
    else if (k === 'XY') {
      const v0 = B.xyVal(DY, e);
      const x = yield N('Giá trị X', { def: v0.x }); if (typeof x !== 'number') return;
      const y = yield N('Giá trị Y', { def: v0.y }); if (typeof y !== 'number') return;
      dyn.xy = { x, y };
    } else if (k === 'Polar') {
      const v0 = B.polarVal(DY, e);
      const dd = yield D2('Khoảng cách', { def: v0.d }); if (typeof dd !== 'number' || !(dd > 0)) return;
      const a = yield A('Góc', { def: G.deg(v0.a) }); if (typeof a !== 'number') return;
      dyn.polar = { d: dd, a: G.normAng(G.rad(a)) };
    } else if (k === 'Lookup') {
      const LT = B.lookTables(DY); let TB = LT[0];
      if (LT.length > 1) { const n = yield T(CAD.t(`Bảng tra nào (${LT.map(B.lookName).join(', ')}):`), { def: B.lookName(LT[0], 0) }); if (typeof n !== 'string') return; TB = LT.find((q, j) => B.lookName(q, j).toUpperCase() === n.trim().toUpperCase()); if (!TB) { cad.print(CAD.t(`Không có bảng tra "${n}".`), 'err'); return; } }
      const R = TB.rows; const cur = B.lookupRow(DB, e1, TB);
      cad.print(CAD.t('Bảng tra: ') + R.map((r, i) => `${i + 1}. ${r === cur ? '*' : ''}${r.label}`).join(', '));
      const t = yield T('Dòng bảng tra:', { def: cur ? cur.label : R[0].label }); if (!t) return;
      const r = R.find((x) => x.label.toUpperCase() === t.trim().toUpperCase()) || R[parseInt(t, 10) - 1]; if (!r) { cad.print(CAD.t(`Không có dòng "${t}".`), 'err'); return; }
      Object.assign(dyn, B.applyLookup({ dyn }, r).dyn);
    } else if (k === 'Rotation') {
      const v = yield A('Góc xoay (tham số)', { def: G.deg(typeof dyn.ang === 'number' ? dyn.ang : DY.rot.a0 || 0) }); if (typeof v !== 'number') return;
      dyn.ang = G.normAng(G.rad(v));
    } else {
      const L0 = G.dist(DY.stretch.p1, DY.stretch.p2);
      const v = yield D('Khoảng cách', { def: typeof dyn.dist === 'number' ? dyn.dist : L0 }); if (typeof v !== 'number' || !(v > 0)) return;
      dyn.dist = v;
    }
    cad.commit('DYNPROP', () => { B.linkRef(e, cad.doc); B.keepPlace(e, cad.doc, () => { e.dyn = dyn; }); });
  });

  /* ---------- Hiện thuộc tính (ATTDISP) & trích xuất thuộc tính (ATTEXT / DATAEXTRACTION) ---------- */
  def('ATTDISP', ['ATTDISPLAY'], 'Chế độ hiện thuộc tính khối (Normal / On / Off)', function* (cad) {
    const cur = { N: 'Normal', ON: 'On', OFF: 'Off' }[CAD.Blocks.attMode(cad.doc)];
    const k = yield K('Hiện thuộc tính', ['Normal', 'On', 'Off'], { def: cur }); if (!k) return;
    const v = { Normal: 'N', On: 'ON', Off: 'OFF' }[k];
    cad.commit('ATTDISP', () => { if (v === 'N') delete cad.doc.attMode; else cad.doc.attMode = v; cad.doc.blockVer = (cad.doc.blockVer || 0) + 1; });
    cad.print({ N: 'Thuộc tính hiện theo định nghĩa (thuộc tính ẩn không hiện).', ON: 'Hiện mọi thuộc tính, kể cả thuộc tính ẩn.', OFF: 'Ẩn mọi thuộc tính.' }[v]);
  });
  /** Bảng lưới (đường + chữ) góc trên trái tại p; độ rộng cột tự tính theo nội dung */
  function gridTable(p, rows, h) {
    const n = rows[0].length; const wch = (s) => [...String(s)].length;
    const cw = Array.from({ length: n }, (_, j) => Math.max(3, ...rows.map((r) => wch(r[j] || ''))) * 0.75 * h + 1.6 * h);
    const rh = 2 * h, ents = []; const W = cw.reduce((a, b) => a + b, 0), H = rows.length * rh;
    const L = (x1, y1, x2, y2) => ents.push({ type: 'line', p1: { x: p.x + x1, y: p.y - y1 }, p2: { x: p.x + x2, y: p.y - y2 } });
    for (let i = 0; i <= rows.length; i++) L(0, i * rh, W, i * rh);
    let x = 0; for (let j = 0; j <= n; j++) { L(x, 0, x, H); if (j < n) x += cw[j]; }
    rows.forEach((r, i) => { let cx = 0; r.forEach((s, j) => { if (s !== '' && s != null) ents.push({ type: 'text', p: { x: p.x + cx + cw[j] / 2, y: p.y - (i + 0.5) * rh }, h: i === 0 ? h : h * 0.85, rot: 0, text: String(s), ha: 1, va: 2 }); cx += cw[j]; }); });
    return ents;
  }
  def('ATTEXT', ['DATAEXTRACTION', 'DX', 'EATTEXT', 'TRICHXUAT'], 'Trích xuất thuộc tính khối ra bảng / CSV (thống kê vật tư)', function* (cad) {
    const B = CAD.Blocks, d = cad.doc;
    const pre = cad.selection ? [...cad.selection].filter((id) => d.get(id)) : [];
    let ids = pre;
    if (!ids.length) {
      const r = yield S('Chọn tham chiếu khối (Enter = mọi khối trong không gian hiện tại)', { noPre: true });
      ids = r && r.length ? r : d.entities.filter((e) => e.type === 'insert').map((e) => e.id);
    }
    const ents = ids.map((id) => d.get(id)).filter((e) => e && e.type === 'insert');
    if (!ents.length) { cad.print('Không có tham chiếu khối nào.', 'err'); return; }
    const k = yield K('Gộp các dòng giống nhau (đếm số lượng)?', ['Yes', 'No'], { def: vars.dxCombine === false ? 'No' : 'Yes' }); if (!k) return;
    vars.dxCombine = k === 'Yes';
    const t = B.extract(d, ents, { combine: vars.dxCombine, prec: cad.prec });
    const tr = { cols: t.cols.map((c) => CAD.t(c)), rows: t.rows };
    vars.lastExtract = tr;
    cad.print(CAD.t(`Trích xuất ${t.n} tham chiếu → ${t.rows.length} dòng, ${t.cols.length} cột: ${tr.cols.join(' | ')}`), 'ok');
    for (const r of t.rows.slice(0, 12)) cad.print('   ' + r.join(' | '));
    if (t.rows.length > 12) cad.print(CAD.t(`   … còn ${t.rows.length - 12} dòng`));
    const out = yield K('Xuất kết quả', ['Table', 'Csv', 'Both', 'None'], { def: 'Table' }); if (!out || out === 'None') return;
    if (out === 'Csv' || out === 'Both') {
      const fname = (d.fileName || 'Drawing1').replace(/\.\w+$/, '') + '-thuoctinh.csv'; vars.lastCsv = { name: fname, txt: B.toCSV(tr) };
      if (cad.saveCsv) cad.saveCsv(fname, vars.lastCsv.txt); else cad.print(CAD.t(`CSV: ${fname}`));
    }
    if (out === 'Table' || out === 'Both') {
      const h = vars.tblH || d.textH || 2.5;
      const p = yield P('Góc trên trái của bảng', { keywords: ['Height'], preview: (c) => (isPt(c) ? gridTable(c, [tr.cols, ...tr.rows], h).map(ghost) : []) });
      let pp = p; if (p === 'Height') { const v = yield D('Chiều cao chữ', { def: h }); if (typeof v === 'number' && v > 0) vars.tblH = v; pp = yield P('Góc trên trái của bảng', { preview: (c) => gridTable(c, [tr.cols, ...tr.rows], vars.tblH || h).map(ghost) }); }
      if (!isPt(pp)) return;
      const ents2 = gridTable(pp, [tr.cols, ...tr.rows], vars.tblH || h);
      cad.commit('ATTEXT', () => { for (const x of ents2) d.add(x); });
      cad.print(CAD.t(`Đã ghi bảng ${tr.rows.length} dòng lên bản vẽ.`), 'ok');
    }
  });

  def('MATCHPROP', ['MA'], 'Sao chép thuộc tính', function* (cad) {
    const r = yield ENT('Chọn đối tượng nguồn:'); if (!r) return; const src = r.e;
    const ids = editableIds(cad, (yield S('Chọn đối tượng đích', { noPre: true })) || []); if (!ids.length) return;
    cad.commit('MATCHPROP', () => { for (const id of ids) { const e = cad.doc.get(id); e.layer = src.layer; e.color = src.color; e.lt = src.lt; e.lw = src.lw; if (src.tr != null) e.tr = src.tr; else delete e.tr; if (src.pst) e.pst = src.pst; else delete e.pst; if (src.mat) e.mat = src.mat; else delete e.mat; if (e.type === 'text' && src.type === 'text') e.h = src.h; if (src.type === 'hatch') CAD.Hatch.matchTo(src, [e], cad.doc); if (e.type === 'pline' && src.type === 'pline') { const g = E.PW.global(src); if (g != null) e.pts.forEach((p) => E.PW.set(p, g, g)); } } cad.doc.emit('change'); });
  });

  /* ================= TRUY VẤN ================= */
  /* ================= HỆ TOẠ ĐỘ NGƯỜI DÙNG ================= */
  const ucsSay = (cad, q) => { const u = UC.cur(cad.doc), f = (v) => G.fmt(v, cad.prec); cad.print(u.w ? (UC.flat(cad.doc) ? CAD.t('Hệ toạ độ hiện hành: gốc của bản vẽ (World).') : CAD.t('UCS hiện hành nghiêng trong không gian: giữ trong tệp, nhập toạ độ theo hệ gốc.')) : CAD.t(`UCS hiện hành${u.n ? ' "' + u.n + '"' : ''}: gốc ${f(u.o.x)}, ${f(u.o.y)}, trục X quay ${G.fmt(G.deg(G.normAng(u.a)), 4)}°.`), q); if (cad.view && cad.view.redraw) cad.view.redraw(); };
  const ucsPut = (cad, c, n) => { cad.commit('UCS', () => UC.set(cad.doc, c, n)); ucsSay(cad, 'ok'); };
  function* ucsNamed(cad, k0) {
    const d = cad.doc, show = () => { const L = UC.list(d); if (!L.length) cad.print('Chưa có UCS nào được đặt tên.'); for (const q of L) cad.print(`${q.n}: ${G.fmt(q.c[0], cad.prec)}, ${G.fmt(q.c[1], cad.prec)}  ${G.fmt(G.deg(G.normAng(Math.atan2(q.c[4], q.c[3]))), 4)}°`); };
    const k = k0 || (yield K('UCS có tên', ['Restore', 'Save', 'Delete', 'List'], { def: UC.list(d).length ? 'Restore' : 'Save' })); if (!k) return; if (k === 'List') { show(); return; } if (k !== 'Save') { show(); if (!UC.list(d).length) return; }
    const s = yield T('Tên UCS:', k === 'Save' ? {} : { def: UC.raw(d).n || UC.list(d)[0].n }), n = String(s || '').trim(); if (!n) return;
    if (k === 'Save') { if (!BNAME.test(n) || /^world$/i.test(n)) { cad.print('Tên không hợp lệ.', 'err'); return; } if (UC.find(d, n)) { const y = yield K(CAD.t(`Đã có UCS "${n}". Ghi đè?`), ['Yes', 'No'], { def: 'No' }); if (y !== 'Yes') return; } cad.commit('UCS', () => UC.save(d, n)); cad.print(CAD.t(`Đã lưu UCS "${n}".`), 'ok'); return; }
    const q = UC.find(d, n); if (!q) { cad.print(CAD.t(`Không có UCS "${n}".`), 'err'); return; } if (k === 'Restore') ucsPut(cad, q.c.slice(), q.n); else { cad.commit('UCS', () => UC.drop(d, n)); cad.print(CAD.t(`Đã xoá UCS "${q.n}".`), 'ok'); }
  }
  def('UCS', ['HETOADO'], 'Hệ toạ độ người dùng: đặt gốc, xoay trục X, theo đối tượng, lưu theo tên', function* (cad) {
    const d = cad.doc; if (d.edit && d.edit.kind === 'BEDIT') { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; } const go = cad.ucsGo; cad.ucsGo = null; ucsSay(cad);
    const u = UC.cur(d), raw = UC.raw(d).c, tri = (o, a) => { const s = 40 / ((cad.view && cad.view.scale) || 1); return [ghost(mk.line(o, G.polar(o, a, s))), ghost(mk.line(o, G.polar(o, a + Math.PI / 2, s)))]; };
    const p = go || (yield P('Gốc của UCS', { keywords: ['NAmed', 'OBject', 'Previous', 'View', 'World', 'Z', 'Restore', 'Save', 'Delete'], def: 'World', preview: (c) => tri(c, u.a) })); if (p == null) return;
    if (p === 'World') { cad.commit('UCS', () => UC.world(d)); ucsSay(cad, 'ok'); return; }
    if (p === 'NAmed') { yield* ucsNamed(cad); return; } if (p === 'Restore' || p === 'Save' || p === 'Delete') { yield* ucsNamed(cad, p); return; }
    if (p === 'Previous') { if (!UC.hasPrev(d)) { cad.print('Không có UCS trước đó.', 'err'); return; } cad.commit('UCS', () => UC.prev(d)); ucsSay(cad, 'ok'); return; }
    if (p === 'View') { ucsPut(cad, UC.make(u.o, -((cad.view && cad.view.rot) || 0), raw[2])); return; }
    if (p === 'Z') { const a = yield A('Góc xoay quanh trục Z', { def: 90, base: u.o, rel: true, preview: (c) => tri(u.o, G.ang(u.o, c)) }); if (typeof a === 'number') ucsPut(cad, UC.make(u.o, u.a + G.rad(a), raw[2])); return; }
    if (p === 'OBject') { const r = yield ENT('Chọn đối tượng để đặt UCS theo'); if (!r) return; const q = UC.ofEnt(d, d.get(r.e.id) || r.e, r.pt); if (!q) { cad.print('Không đặt UCS theo đối tượng này được.', 'err'); return; } ucsPut(cad, UC.make(q.o, q.a, 0)); return; }
    if (!isPt(p)) return; const x = yield P('Điểm trên trục X (Enter: giữ hướng trục)', { base: p, preview: (c) => tri(p, G.ang(p, c)) }); ucsPut(cad, UC.make(p, isPt(x) && !G.eq(x, p) ? G.ang(p, x) : u.a, raw[2]));
  });
  def('PLAN', ['NHINTHANG'], 'Xoay màn hình cho trục X của UCS nằm ngang; World: về như ban đầu', function* (cad) {
    const d = cad.doc, L = d.curLayout(); if (d.edit && d.edit.kind === 'BEDIT') { cad.print('Hãy đóng phiên sửa khối (BCLOSE / REFCLOSE) trước.', 'err'); return; }
    if (L && !d.vpId) { cad.print('PLAN dùng trong mô hình hoặc khi đang sửa trong khung nhìn.', 'err'); return; } const v = L ? d.activeVp() : null; if (v && v.locked) { cad.print('Khung nhìn đang khoá tỉ lệ.', 'err'); return; }
    const k = yield K('Nhìn thẳng theo', ['Current', 'Ucs', 'World'], { def: 'Current' }); if (!k) return; let c = UC.raw(d).c;
    if (k === 'World') c = null; else if (k === 'Ucs') { const A = UC.list(d); if (!A.length) { cad.print('Chưa có UCS nào được đặt tên.'); return; } const s = yield T('Tên UCS:', { def: UC.raw(d).n || A[0].n }); if (s == null) return; const q = UC.find(d, String(s).trim()); if (!q) { cad.print(CAD.t(`Không có UCS "${s}".`), 'err'); return; } c = q.c; }
    if (c && !UC.isFlat(c)) { cad.print('UCS nghiêng trong không gian: không xoay màn hình theo được.', 'err'); return; } const a = c ? G.normAng(-UC.angOf(c)) : 0;
    if (v) { const LY = CAD.Layout; cad.commit('PLAN', () => { const q = LY.paperToModel(v, v.p); if (a < 1e-12 || G.TAU - a < 1e-12) delete v.twist; else v.twist = a; v.vc = q; }); }
    else { cad.commit('PLAN', () => UC.setTwist(d, a)); if (cad.view && cad.view.zoomExtents) cad.view.zoomExtents(); }
    cad.print(CAD.t(`Màn hình xoay ${G.fmt(G.deg(a), 4)}°.`), 'ok');
  });
  def('UCSMAN', ['UC', 'DDUCS'], 'UCS có tên: dùng lại, lưu, xoá, liệt kê', function* (cad) { yield* ucsNamed(cad); });
  def('DIST', ['DI'], 'Đo khoảng cách', function* (cad) {
    const a = yield P('Điểm thứ nhất:'); if (!isPt(a)) return;
    const b = yield P('Điểm thứ hai:', { base: a }); if (!isPt(b)) return;
    const d = UC.vl(UC.cur(cad.doc), G.sub(b, a));
    cad.print(`Khoảng cách = ${G.fmt(G.len(d), cad.prec)}, Góc trong XY = ${G.fmt(G.deg(G.normAng(Math.atan2(d.y, d.x))), 4)}°, ΔX = ${G.fmt(d.x, cad.prec)}, ΔY = ${G.fmt(d.y, cad.prec)}`);
  });
  def('ID', [], 'Toạ độ một điểm', function* (cad) { const a = yield P('Chỉ định điểm:'); if (isPt(a)) { const q = UC.toL(UC.cur(cad.doc), a); cad.print(`X = ${G.fmt(q.x, cad.prec)}   Y = ${G.fmt(q.y, cad.prec)}`); } });
  def('AREA', ['AA'], 'Đo diện tích & chu vi', function* (cad) {
    let first = yield P('Điểm góc thứ nhất', { keywords: ['Object', 'Add', 'Subtract'] }); if (first == null) return;
    if (first === 'Add' || first === 'Subtract') { // như AutoCAD: cộng, trừ dồn nhiều diện tích; đường hở tính như khép bằng đoạn thẳng
      let sum = 0, sg = first === 'Add' ? 1 : -1; const f = (v) => G.fmt(v, cad.prec), total = (a, l) => { sum += sg * a; cad.print(`Diện tích = ${f(a)}, Chu vi/Chiều dài = ${f(l)}`); cad.print(`Tổng diện tích = ${f(sum)}`, 'ok'); };
      for (;;) {
        const p = yield P(sg > 0 ? '(CỘNG) Điểm góc thứ nhất (Enter: xong)' : '(TRỪ) Điểm góc thứ nhất (Enter: xong)', { keywords: ['Object', sg > 0 ? 'Subtract' : 'Add'] }); if (p == null) break;
        if (p === 'Add' || p === 'Subtract') { sg = -sg; continue; }
        if (p === 'Object') {
          for (;;) { const r = yield ENT(sg > 0 ? '(CỘNG) Chọn đối tượng (Enter: xong):' : '(TRỪ) Chọn đối tượng (Enter: xong):', { filter: (e) => ['circle', 'pline', 'ellipse', 'spline', 'hatch', 'region'].includes(e.type) }); if (!r) break; const a = E.areaClosed(r.e); if (a == null) cad.print('Đối tượng này không có diện tích.', 'err'); else total(a, E.length(r.e)); }
          continue;
        }
        if (!isPt(p)) continue; const L = [p];
        for (;;) { const q = yield P('Điểm góc tiếp theo (Enter để tính):', { base: L[L.length - 1], keywords: ['Undo'], preview: (c) => [ghost(mk.pline([...L, c], true))] }); if (q === 'Undo') { if (L.length > 1) L.pop(); continue; } if (!isPt(q)) break; L.push(q); }
        if (L.length > 2) { const q = mk.pline(L, true); total(E.area(q), E.length(q)); }
      }
      cad.print(`Tổng diện tích = ${f(sum)}`, 'ok'); return;
    }
    if (first === 'Object') {
      const r = yield ENT('Chọn đối tượng kín:', { filter: (e) => ['circle', 'pline', 'ellipse', 'spline', 'hatch', 'region'].includes(e.type) }); if (!r) return;
      const ar = E.areaClosed(r.e); cad.print(`Diện tích = ${ar == null ? '(đối tượng hở)' : G.fmt(ar, cad.prec)}, Chu vi/Chiều dài = ${G.fmt(E.length(r.e), cad.prec)}`); return;
    }
    const pts = [first];
    for (;;) {
      const p = yield P('Điểm góc tiếp theo (Enter để tính):', { base: pts[pts.length - 1], preview: (c) => [ghost(mk.pline([...pts, c], true))] });
      if (!isPt(p)) break; pts.push(p);
    }
    if (pts.length < 3) return;
    const pl = mk.pline(pts, true);
    cad.print(`Diện tích = ${G.fmt(E.area(pl), cad.prec)}, Chu vi = ${G.fmt(E.length(pl), cad.prec)}`);
  });
  def('LIST', ['LI', 'LS'], 'Liệt kê thông tin đối tượng', function* (cad) {
    const ids = (yield S()) || [];
    for (const id of ids.slice(0, 50)) {
      const e = cad.doc.get(id); const f = (v) => G.fmt(v, cad.prec); const uc = UC.cur(cad.doc), pp = (p0) => { const p = UC.toL(uc, p0); return `(${f(p.x)}, ${f(p.y)})`; };
      let s = `${E.TYPE_NAMES[e.type]}  Layer: ${e.layer}  Màu: ${e.color}  Kiểu đường: ${e.lt}`;
      if (e.type === 'line') s += `\n   Từ ${pp(e.p1)} đến ${pp(e.p2)}  Dài = ${f(G.dist(e.p1, e.p2))}  Góc = ${G.fmt(G.deg(G.normAng(G.ang(e.p1, e.p2) - uc.a)), 4)}°`;
      if (e.type === 'circle') s += `\n   Tâm ${pp(e.c)}  R = ${f(e.r)}  Chu vi = ${f(G.TAU * e.r)}  Diện tích = ${f(Math.PI * e.r * e.r)}`;
      if (e.type === 'arc') s += `\n   Tâm ${pp(e.c)}  R = ${f(e.r)}  Góc đầu = ${G.fmt(G.deg(uc.w ? e.a1 : G.normAng(e.a1 - uc.a)), 4)}°  Góc cuối = ${G.fmt(G.deg(uc.w ? e.a2 : G.normAng(e.a2 - uc.a)), 4)}°  Dài = ${f(E.length(e))}`;
      if (e.type === 'pline') s += `\n   ${e.pts.length} đỉnh, ${e.closed ? 'kín' : 'hở'}${E.PW.has(e) ? `  Bề rộng = ${E.PW.global(e) != null ? f(E.PW.global(e)) : 'thay đổi'}` : ''}  Dài = ${f(E.length(e))}${e.closed ? '  Diện tích = ' + f(E.area(e)) : ''}`;
      if (e.type === 'ellipse') { const A = CAD.Curves.eAxes(e); s += `\n   Tâm ${pp(e.c)}  Bán trục lớn = ${f(A.a)}  Bán trục nhỏ = ${f(A.b)}  Góc trục = ${G.fmt(G.deg(G.normAng(Math.atan2(e.maj.y, e.maj.x) - uc.a)), 4)}°  Dài = ${f(E.length(e))}${CAD.Curves.eFull(e) ? '  Diện tích = ' + f(E.area(e)) : `  Tham số ${G.fmt(G.deg(e.t1), 4)}° → ${G.fmt(G.deg(e.t2), 4)}°`}`; }
      if (e.type === 'spline') s += `\n   Bậc ${e.deg}, ${e.ctrl.length} đỉnh điều khiển${e.fit ? `, ${e.fit.length} điểm đi qua` : ''}, ${CAD.Curves.sClosedGeom(e) ? 'kín' : 'hở'}  Dài = ${f(E.length(e))}${CAD.Curves.sClosedGeom(e) ? '  Diện tích = ' + f(E.area(e)) : ''}`;
      if (e.type === 'region') s += `\n   Diện tích = ${f(E.area(e))}, Chu vi = ${f(E.length(e))}`;
      if (e.type === 'text') s += `\n   "${e.text}"  Cao = ${f(e.h)}  Vị trí ${pp(e.p)}`;
      if (e.type === 'dim') s += `\n   Giá trị = ${E.dimText(e, E.dimVars(e, E.dimSt(cad.doc, e)))}${e.ov ? '\n   ' + CAD.t('Biến ghi đè') + ': ' + Object.entries(e.ov).map(([k, v]) => k.toUpperCase() + '=' + v).join(', ') : ''}`;
      cad.print(s);
    }
  });

  /* ================= HIỂN THỊ / TIỆN ÍCH ================= */
  def('ZOOM', ['Z'], 'Thu phóng', function* (cad) {
    const k = yield P('Góc cửa sổ hoặc', { keywords: ['All', 'Extents', 'Previous', 'Window', 'Scale'] });
    if (k === 'Extents' || k === 'All') { cad.view.zoomExtents(); return; }
    if (k === 'Previous') { cad.view.zoomPrev(); return; }
    if (k === 'Scale') { const f = yield N('Hệ số (vd 2 hoặc 0.5):', { def: 2 }); if (typeof f === 'number' && f > 0) cad.view.zoomAt(cad.view.w / 2, cad.view.h / 2, f); return; }
    let a = k; if (k === 'Window') a = yield P('Góc thứ nhất:');
    if (!isPt(a)) return;
    const b = yield P('Góc đối diện:', { rect: a }); if (!isPt(b)) return;
    const S = E.selWindow(a, b, cad.view.rot, cad.doc), m0 = G.mid(a, b), r = (!cad.doc.vpId && cad.view.rot) || 0, m = r ? G.rot(m0, { x: 0, y: 0 }, r) : m0; cad.view.zoomBox({ minx: m.x - S.w / 2, maxx: m.x + S.w / 2, miny: m.y - S.h / 2, maxy: m.y + S.h / 2 }, 0.02, true);
  });
  /** Mở khung nhìn đặt tên v: chuyển sang đúng không gian rồi thu phóng */
  const viewGo = (cad, v) => {
    const d = cad.doc, V = CAD.Views; if (!V.flat(v)) { cad.print(CAD.t(`Khung nhìn "${v.n}" nhìn theo hướng 3D: bản vẽ 2D không mở được.`), 'err'); return false; }
    if (v.ps) { if (!d.layouts.length) { cad.print('Khung nhìn của tờ giấy: bản vẽ chưa có layout.', 'err'); return false; } if (!d.curLayout()) cad.setSpace(d.layouts[0].name); else if (d.vpId && cad.exitVport) cad.exitVport(); } else if (d.curLayout() && !d.vpId) cad.setSpace('MODEL');
    if (v.ps || d.vpId || d.edit) { cad.view.zoomBox(V.world(V.frame(v)), 0); return true; }
    if (Math.abs(Math.sin(((v.tw || 0) - UC.twist(d)) / 2)) > 1e-9) cad.commit('VIEW', () => UC.setTwist(d, v.tw || 0)); // khung nhìn xoay: xoay màn hình như lúc lưu
    const t = v.tg || { x: 0, y: 0 }, q = G.rot(t, { x: 0, y: 0 }, v.tw || 0), x = v.c.x + q.x, y = v.c.y + q.y; cad.view.zoomBox({ minx: x - v.w / 2, maxx: x + v.w / 2, miny: y - v.h / 2, maxy: y + v.h / 2 }, 0, true); return true;
  };
  def('VIEW', ['V', 'NAMEDVIEWS', 'KHUNGNHIN'], 'Khung nhìn đặt tên: lưu, mở lại, đổi tên, xoá; dùng làm vùng in', function* (cad) { if (cad.ui && cad.ui.viewManager) cad.ui.viewManager(); });
  def('DWGPROPS', ['PROPS', 'THUOCTINHTEP'], 'Thuộc tính tệp: tiêu đề, tác giả, từ khoá, ghi chú, thuộc tính riêng', function* (cad) { if (cad.ui && cad.ui.docProps) cad.ui.docProps(); });
  def('-VIEW', ['-V'], 'Khung nhìn đặt tên bằng dòng lệnh', function* (cad) {
    const d = cad.doc, V = CAD.Views, ps = () => !!d.curLayout() && !d.vpId, k = yield K('Khung nhìn', ['?', 'Delete', 'Rename', 'Restore', 'Save', 'Window'], { def: 'Save' }); if (!k) return;
    if (k === '?') { const L = [...V.list(d, false), ...V.list(d, true)]; cad.print(L.length ? L.map((v) => `   "${v.n}"  ${v.ps ? CAD.t('tờ giấy') : 'Model'}  ${G.fmt(v.w, cad.prec)} × ${G.fmt(v.h, cad.prec)}`).join('\n') : 'Bản vẽ chưa có khung nhìn đặt tên.'); return; }
    const n = String((yield T('Tên khung nhìn')) || '').trim(); if (!n) return;
    if (k === 'Save' || k === 'Window') {
      if (!V.okName(n)) { cad.print('Tên khung nhìn không hợp lệ.', 'err'); return; } let b = cad.view.frameBox();
      if (k === 'Window') { const p = yield P('Góc thứ nhất:'); if (!isPt(p)) return; const q = yield P('Góc đối diện:', { rect: p }); if (!isPt(q)) return; { const r = (!d.vpId && cad.view.rot) || 0, O = { x: 0, y: 0 }, a = r ? G.rot(p, O, r) : p, c = r ? G.rot(q, O, r) : q; b = { minx: Math.min(a.x, c.x), miny: Math.min(a.y, c.y), maxx: Math.max(a.x, c.x), maxy: Math.max(a.y, c.y) }; if (r) b.tw = r; } if (!(b.maxx - b.minx > 1e-9 && b.maxy - b.miny > 1e-9)) { cad.print('Cửa sổ quá nhỏ.', 'err'); return; } }
      cad.commit('VIEW', () => V.save(d, n, b, ps())); cad.print(CAD.t(`Đã lưu khung nhìn "${n}".`), 'ok'); return;
    }
    const v = V.find(d, n); if (!v) { cad.print(CAD.t(`Không có khung nhìn "${n}".`), 'err'); return; }
    if (k === 'Restore') viewGo(cad, v); else if (k === 'Delete') { cad.commit('VIEW', () => V.remove(d, n)); cad.print(CAD.t(`Đã xoá khung nhìn "${v.n}".`), 'ok'); }
    else { const to = String((yield T('Tên mới')) || '').trim(); if (!to) return; if (!V.okName(to)) { cad.print('Tên khung nhìn không hợp lệ.', 'err'); return; } if (V.find(d, to) && V.find(d, to) !== v) { cad.print(CAD.t(`Đã có khung nhìn "${to}".`), 'err'); return; } cad.commit('VIEW', () => V.rename(d, n, to)); cad.print(CAD.t(`Đã đổi tên khung nhìn "${v.n}" thành "${to}".`), 'ok'); }
    if (cad._plotSync) cad._plotSync();
  });
  def('PAN', ['P'], 'Kéo màn hình', function* (cad) {
    const a = yield P('Điểm gốc:'); if (!isPt(a)) return;
    const b = yield P('Điểm đích:', { base: a }); if (!isPt(b)) return;
    cad.view.pan((b.x - a.x) * cad.view.scale, -(b.y - a.y) * cad.view.scale);
  });
  def('REGEN', ['RE', 'REGENALL', 'REA'], 'Tái tạo màn hình', function* (cad) { cad.view.invalidate(); });
  def('WEBGL', ['GPU'], 'Vẽ bằng GPU (WebGL): Tự động / Bật / Tắt', function* (cad) {
    const v = cad.view; const names = { auto: 'Tự động', on: 'Bật', off: 'Tắt' };
    const g = typeof CAD.GL !== 'undefined' && CAD.GL.layer();
    if (!g || !g.ok) { cad.print('Máy này không hỗ trợ WebGL: luôn vẽ bằng Canvas2D.', 'err'); return; }
    cad.print(CAD.t(`Vẽ GPU hiện tại: ${CAD.t(names[v.glMode] || v.glMode)}${v.glActive ? CAD.t(' (đang dùng)') : ''}. Tự động: dùng cho mọi bản vẽ, thiếu độ chính xác khi phóng rất to thì tạm vẽ bằng Canvas2D.`));
    const k = yield K('Chế độ vẽ GPU', ['Auto', 'On', 'Off'], { def: v.glMode === 'on' ? 'On' : v.glMode === 'off' ? 'Off' : 'Auto' }); if (!k) return;
    v.setGLMode(k.toLowerCase()); cad.print(CAD.t(`Vẽ GPU: ${CAD.t(names[v.glMode])}.`), 'ok');
    const gl0 = CAD.GL.layer(); if (v.glMode !== 'off' && v.showLwt && gl0 && !gl0.wide) cad.print('Lưu ý: card đồ hoạ không hỗ trợ instancing nên khi hiện bề dày nét (LWT) bản vẽ vẫn vẽ bằng Canvas2D.');
  });
  def('UNDO', ['U'], 'Hoàn tác', function* (cad) { cad.undo(); });
  def('REDO', ['MREDO'], 'Làm lại', function* (cad) { cad.redo(); });
  def('LAYER', ['LA', 'LAYERS'], 'Quản lý layer', function* (cad) { cad.ui.layerDialog(); });
  /** Đặt độ trong suốt của đối tượng (hoặc layer): 0–90, 'BYLAYER', 'BYBLOCK' */
  const setTr = (e, v) => { const s = String(v).toUpperCase(); if (s === 'BYBLOCK') e.tr = s; else if (isFinite(parseFloat(v))) e.tr = Math.max(0, Math.min(90, Math.round(parseFloat(v)))); else delete e.tr; };
  def('TRANSPARENCY', ['CETRANSPARENCY'], 'Độ trong suốt của đối tượng hoặc layer', function* (cad) {
    const s = yield S('Chọn đối tượng [Layer]', { keywords: ['Layer'] }); let ls = null, ids = [];
    if (s === 'Layer') { const n = yield T('Tên layer', { def: cad.doc.curLayer }); const l = n && cad.doc.layer(String(n).trim()); if (!l) { cad.print('Không có layer này.', 'err'); return; } ls = l; } else { ids = editableIds(cad, s || []); if (!ids.length) return; }
    const v = yield T(ls ? 'Độ trong suốt (0–90)' : 'Độ trong suốt (0–90, ByLayer, ByBlock)', { def: String(ls ? ls.tr || 0 : 50) }); if (v == null || v === '') return;
    if (!/^(\d+(\.\d+)?|bylayer|byblock)$/i.test(String(v).trim()) || parseFloat(v) > 90 || (ls && !/^\d/.test(String(v).trim()))) { cad.print('Nhập số từ 0 đến 90.', 'err'); return; }
    cad.commit('TRANSPARENCY', () => { if (ls) { setTr(ls, v); if (!ls.tr) delete ls.tr; } else for (const id of ids) setTr(cad.doc.get(id), String(v).trim()); cad.doc.emit('change'); });
  });
  /* ----- Ẩn, cô lập đối tượng (CAD.Keep.Iso) ----- */
  const hideObjs = (cad, label, f) => { let n = 0; cad.commit(label, () => { n = CAD.Keep.Iso.hide(cad.doc, f); cad.doc.emit('change'); }); if (cad.selection) { cad.selection.clear(); if (cad.onSelChange) cad.onSelChange(); } if (cad.view && cad.view.invalidate) cad.view.invalidate(); return n; };
  def('HIDEOBJECTS', ['HIDEOBJ', 'ANDT'], 'Ẩn các đối tượng được chọn (hiện lại bằng UNISOLATEOBJECTS)', function* (cad) {
    const ids = new Set((yield S('Chọn đối tượng cần ẩn')) || []); if (!ids.size) return; const n = hideObjs(cad, 'HIDEOBJECTS', (e) => ids.has(e.id)); cad.print(CAD.t(`Đã ẩn ${n} đối tượng. Hiện lại: UNISOLATEOBJECTS.`));
  });
  def('ISOLATEOBJECTS', ['ISOLATE', 'COLAP'], 'Cô lập: chỉ hiện các đối tượng được chọn, ẩn mọi đối tượng khác', function* (cad) {
    const ids = new Set((yield S('Chọn đối tượng cần cô lập')) || []); if (!ids.size) return; const n = hideObjs(cad, 'ISOLATEOBJECTS', (e) => !ids.has(e.id)); cad.print(CAD.t(`Chỉ hiện ${ids.size} đối tượng, đã ẩn ${n} đối tượng khác. Hiện lại: UNISOLATEOBJECTS.`));
  });
  def('UNISOLATEOBJECTS', ['UNISOLATE', 'UNHIDE', 'UNHIDEOBJECTS', 'HIENDT'], 'Hiện lại mọi đối tượng đang ẩn trong không gian hiện hành', function* (cad) {
    const d = cad.doc, I = CAD.Keep.Iso, c = I.count(d); if (!c.here) { cad.print(c.all ? CAD.t(`Không gian này không có đối tượng ẩn; còn ${c.all} đối tượng ẩn ở không gian khác.`) : 'Không có đối tượng nào đang ẩn.'); return; }
    let n = 0; cad.commit('UNISOLATEOBJECTS', () => { n = I.show(d); d.emit('change'); }); if (cad.view && cad.view.invalidate) cad.view.invalidate(); cad.print(CAD.t(`Đã hiện lại ${n} đối tượng.`), 'ok');
  });
  def('OBJECTISOLATIONMODE', [], 'Đối tượng ẩn khi lưu tệp: 0 hiện lại ở lần mở sau, 1 vẫn ẩn', function* (cad) {
    const v = yield N('Lưu đối tượng đang ẩn (0 = lần mở sau hiện lại, 1 = vẫn ẩn)', { def: CAD.vars.isoKeep ? 1 : 0 }); if (v == null || typeof v !== 'number') return; if (v !== 0 && v !== 1) { cad.print('Chỉ nhận 0 hoặc 1.', 'err'); return; } if (!!v === !!CAD.vars.isoKeep) return;
    CAD.vars.isoKeep = v; if (cad.saveSettings) cad.saveSettings(); if (CAD.Keep.Iso.count(cad.doc).all) cad.commit('OBJECTISOLATIONMODE', () => CAD.Keep.Iso.remode(cad.doc));
  });

  /* ----- Công cụ layer nhanh (như panel Layers của AutoCAD) ----- */
  const layerObj = (cad, name) => cad.doc.layers.find((l) => l.name === name);
  function* pickLayers(cad, prompt) { // layer của các đối tượng được chọn
    const ids = (yield S(prompt)) || []; const names = new Set();
    for (const id of ids) { const e = cad.doc.get(id); if (e) names.add(e.layer || '0'); }
    return [...names];
  }
  const setLayers = (cad, label, names, fn, msg) => {
    const ls = names.map((n) => layerObj(cad, n)).filter(Boolean); if (!ls.length) return;
    cad.commit(label, () => { for (const l of ls) fn(l); cad.doc.emit('change'); });
    cad.print(msg + ': ' + ls.map((l) => l.name).join(', '));
  };
  def('LAYMCUR', [], 'Đặt layer của đối tượng làm hiện hành', function* (cad) {
    const r = yield ENT('Chọn đối tượng có layer cần đặt hiện hành:'); if (!r) return; const l = layerObj(cad, r.e.layer || '0'); if (!l) return;
    cad.commit('LAYMCUR', () => { if (l.frozen) l.frozen = false; if (!l.on) l.on = true; cad.doc.curLayer = l.name; cad.doc.emit('change'); }); cad.print('Layer hiện hành: ' + l.name);
  });
  def('LAYMCH', [], 'Chuyển đối tượng sang layer của đối tượng mẫu', function* (cad) {
    const ids = editableIds(cad, (yield S('Chọn đối tượng cần đổi layer')) || []); if (!ids.length) return;
    const r = yield ENT('Chọn đối tượng trên layer đích:'); if (!r) return; const L = r.e.layer || '0';
    cad.commit('LAYMCH', () => { for (const id of ids) { const e = cad.doc.get(id); if (e) e.layer = L; } cad.doc.emit('change'); }); cad.print(`Đã chuyển ${ids.length} đối tượng sang layer ${L}.`);
  });
  def('LAYOFF', [], 'Tắt layer của đối tượng được chọn', function* (cad) {
    const ns = yield* pickLayers(cad, 'Chọn đối tượng trên layer cần tắt'); setLayers(cad, 'LAYOFF', ns, (l) => { l.on = false; }, 'Đã tắt layer');
  });
  def('LAYFRZ', [], 'Đóng băng layer của đối tượng được chọn', function* (cad) {
    const ns = (yield* pickLayers(cad, 'Chọn đối tượng trên layer cần đóng băng')).filter((n) => n !== cad.doc.curLayer);
    if (!ns.length) { cad.print('Không thể đóng băng layer hiện hành.', 'err'); return; }
    setLayers(cad, 'LAYFRZ', ns, (l) => { l.frozen = true; }, 'Đã đóng băng layer');
  });
  def('LAYLCK', [], 'Khoá layer của đối tượng', function* (cad) {
    const r = yield ENT('Chọn đối tượng trên layer cần khoá:'); if (!r) return; setLayers(cad, 'LAYLCK', [r.e.layer || '0'], (l) => { l.locked = true; }, 'Đã khoá layer');
  });
  def('LAYULK', [], 'Mở khoá layer của đối tượng', function* (cad) {
    const r = yield ENT('Chọn đối tượng trên layer cần mở khoá:', { any: true }); if (!r) return; setLayers(cad, 'LAYULK', [r.e.layer || '0'], (l) => { l.locked = false; }, 'Đã mở khoá layer');
  });
  def('LAYON', [], 'Bật mọi layer', function* (cad) { setLayers(cad, 'LAYON', cad.doc.layers.filter((l) => !l.on).map((l) => l.name), (l) => { l.on = true; }, 'Đã bật layer'); });
  def('LAYTHW', [], 'Rã băng mọi layer', function* (cad) { setLayers(cad, 'LAYTHW', cad.doc.layers.filter((l) => l.frozen).map((l) => l.name), (l) => { l.frozen = false; }, 'Đã rã băng layer'); });
  def('LAYISO', [], 'Chỉ giữ layer của đối tượng được chọn (tắt layer khác)', function* (cad) {
    const ns = yield* pickLayers(cad, 'Chọn đối tượng trên layer cần giữ lại'); if (!ns.length) return; const keep = new Set(ns);
    const d = cad.doc; const prev = d.layers.map((l) => [l.name, l.on]);
    cad.commit('LAYISO', () => { d._layIso = prev; for (const l of d.layers) l.on = keep.has(l.name); if (!keep.has(d.curLayer)) d.curLayer = ns[0]; d.emit('change'); });
    cad.print('Chỉ giữ layer: ' + ns.join(', '));
  });
  def('LAYUNISO', [], 'Trả lại các layer đã tắt bằng LAYISO', function* (cad) {
    const d = cad.doc; const prev = d._layIso; if (!prev) { cad.print('Chưa dùng LAYISO.', 'err'); return; }
    cad.commit('LAYUNISO', () => { for (const [n, on] of prev) { const l = layerObj(cad, n); if (l) l.on = on; } delete d._layIso; d.emit('change'); }); cad.print('Đã trả lại trạng thái layer.');
  });
  def('OSNAP', ['OS', 'DS', 'DSETTINGS'], 'Thiết lập bắt điểm', function* (cad) { cad.ui.osnapDialog(); });
  def('LTSCALE', ['LTS'], 'Tỉ lệ kiểu đường', function* (cad) {
    const v = yield N('Tỉ lệ kiểu đường mới', { def: cad.doc.ltscale }); if (typeof v === 'number' && v > 0) { cad.commit('LTSCALE', () => { cad.doc.ltscale = v; cad.doc.emit('change'); }); }
  });
  const askUnits = function* (cad) {
    const U = CAD.Units, d = cad.doc, cur = U.of(d), nm = Object.keys(U.list).find((k) => U.list[k] === cur) || Object.keys(U.list)[0]; cad.print(CAD.t('Đơn vị bản vẽ: ') + CAD.t(U.name(cur)));
    const k = yield K('Đơn vị bản vẽ (dùng khi chèn khối, gắn tham chiếu, dán giữa các bản vẽ)', Object.keys(U.list), { def: nm }); if (!k) return; const u = U.list[Object.keys(U.list).find((q) => q.toUpperCase() === String(k).toUpperCase())]; if (u == null || (u === cur || (k === nm && U.list[nm] !== cur))) return;
    cad.commit('UNITS', () => U.set(d, u)); cad.print(CAD.t('Đơn vị bản vẽ: ') + CAD.t(U.name(u)) + CAD.t(' (hình vẽ giữ nguyên số đo)'), 'ok');
  };
  def('UNITS', ['UN', 'LUPREC'], 'Độ chính xác hiển thị và đơn vị bản vẽ', function* (cad) {
    const v = yield N('Số chữ số thập phân (0-8)', { def: cad.prec }); if (typeof v === 'number' && v >= 0 && v <= 8) { cad.prec = Math.round(v); cad.print('Độ chính xác: ' + cad.prec); }
    yield* askUnits(cad);
  });
  def('INSUNITS', ['DONVI'], 'Đơn vị bản vẽ', askUnits);
  def('TEMPLATE', ['TPL', 'LAYERSET'], 'Nạp bộ layer theo chuyên ngành', function* (cad) {
    const k = yield K('Chuyên ngành', ['Mech', 'Arch', 'Elec'], { def: 'Mech' }); if (!k) return;
    cad.applyTemplate(k.toUpperCase());
  });
  def('SELECTALL', ['ALL'], 'Chọn tất cả', function* (cad) { cad.selectAll(); });
  def('HELP', ['?', 'COMMANDS'], 'Danh sách lệnh', function* (cad) { cad.ui.helpDialog(); });
  def('LANGUAGE', ['LANG', 'NGONNGU'], 'Chuyển ngôn ngữ giao diện (Việt / Anh)', function* (cad) {
    const cur = CAD.I18N ? CAD.I18N.lang : 'vi';
    const k = yield K('Ngôn ngữ', ['VI', 'EN'], { def: cur === 'en' ? 'VI' : 'EN' }); if (k && cad.setLang) cad.setLang(k.toLowerCase());
  });
  def('DWGSETUP', ['ODA', 'DWG'], 'Hỗ trợ mở/lưu DWG (ODA File Converter)', function* (cad) { cad.ui.odaDialog({}); });
  def('DONATE', ['UNGHO', 'SUPPORT'], 'Ủng hộ tác giả', function* (cad) { cad.ui.donateDialog(); });
  def('WHATSNEW', ['CHANGELOG', 'COGIMOI', 'RELEASENOTES'], 'Có gì mới (ghi chú phát hành)', function* (cad) { cad.ui.whatsNewDialog(); });
  def('FILEASSOC', ['MACDINH', 'DEFAULTAPP'], 'Đặt CADIQQ mở file DXF/DWG khi nhấp đúp', function* (cad) { cad.ui.assocDialog(); });
  def('NEW', ['QNEW'], 'Bản vẽ mới', function* (cad) { yield* cad.fileNew(); });
  /* ================= RÀNG BUỘC HÌNH HỌC (constraint.js) ================= */
  const consType = (e) => CAD.Cons.TYPES.includes(e.type);
  // hình bên trong tham chiếu khối cũng chọn được: bấm gần nét nào lấy nét đó
  const inIns = (f) => (e) => (e.type === 'insert' ? CAD.Blocks.expand(e, CAD.curDoc).some((x) => x.type !== 'insert' && f(x)) : f(e));
  const lineLike = inIns((e) => CAD.Cons.lineable(e)), segLike = (e) => lineLike(e) && e.type !== 'ellipse';
  const roundLike = inIns((e) => e.type === 'circle' || e.type === 'arc'), cenLike = inIns((e) => e.type === 'circle' || e.type === 'arc' || e.type === 'ellipse'), curveLike = inIns((e) => /^(line|circle|arc|pline|ellipse)$/.test(e.type));
  /** Chọn một điểm (gần chỗ bấm nhất) hoặc một nét của đối tượng → tham chiếu [id, phần] */
  const pickPt = function* (msg, o = {}) { const r = yield ENT(msg, Object.assign({ filter: consType }, o)); if (r && r.e) CAD.Cons.use(CAD.curDoc); return r && r.e ? CAD.Cons.pointRef(r.e, r.pt) : r; };
  const wantOf = (f) => (f === lineLike ? 'line' : f === segLike ? 'seg' : f === consType ? 'any' : undefined);
  const pickCv = function* (msg, filter, o = {}) { const r = yield ENT(msg, Object.assign({ filter }, o)); if (r && r.e) CAD.Cons.use(CAD.curDoc); return r && r.e ? CAD.Cons.curveRef(r.e, r.pt, o.want || wantOf(filter)) : r; };
  const kindOf = (cad, r) => { const C = CAD.Cons, e = C.finder(cad.doc, new Set([r[0]])).get(r[0]); return e && C.curveKind(e, r[1]); };
  const addCons = (cad, k, refs) => {
    if (refs.some((r) => !Array.isArray(r))) return false; let err = null; cad.commit('GEOMCONSTRAINT', () => { const c = { k, r: refs }, m = cad.doc.toBlock; err = CAD.Cons.add(cad.doc, m ? CAD.Cons.transformCons([c], m)[0] : c); /* ngang, đứng luôn theo trục của bản vẽ */ });
    if (err) { cad.print(err, 'err'); return false; } cad.print(CAD.t(`Đã thêm ràng buộc: ${CAD.t(CAD.Cons.NAMES[k])}`), 'ok'); return true;
  };
  const GC = {
    Coincident: function* (cad) {
      const a = yield* pickPt('Chọn điểm thứ nhất trên đối tượng', { keywords: ['Object', 'Autoconstrain'] }); if (!a) return;
      if (a === 'Autoconstrain') { yield* COMMANDS.AUTOCONSTRAIN.fn(cad); return; }
      if (a === 'Object') { const c = yield* pickCv('Chọn nét:', consType); if (!c) return; const p = yield* pickPt('Chọn điểm nằm trên nét đó:'); if (p) addCons(cad, 'pc', [p, c]); return; }
      const b = yield* pickPt('Chọn điểm thứ hai (điểm này dời tới điểm thứ nhất)', { keywords: ['Object'] }); if (!b) return;
      if (b === 'Object') { const c = yield* pickCv('Chọn nét:', consType); if (c) addCons(cad, 'pc', [a, c]); return; }
      addCons(cad, 'co', [a, b]);
    },
    Fix: function* (cad) { const a = yield* pickPt('Chọn điểm cần cố định', { keywords: ['Object'] }); if (a === 'Object') { const c = yield* pickCv('Chọn đối tượng cần cố định:', consType, { want: 'whole' }); if (c) addCons(cad, 'fix', [c]); } else if (a) addCons(cad, 'fix', [a]); },
    Symmetric: function* (cad) {
      let a = yield ENT('Chọn đối tượng thứ nhất', { filter: consType, keywords: ['2Points'] }); if (!a) return; let r;
      if (a === '2Points') { const p = yield* pickPt('Chọn điểm thứ nhất:'); if (!p) return; const q = yield* pickPt('Chọn điểm thứ hai:'); if (!q) return; r = [p, q]; }
      else { const p = CAD.Cons.curveRef(a.e, a.pt, 'any'), k = p && kindOf(cad, p); if (!p || !/^(line|circ)$/.test(k)) { cad.print('Đối tượng này chỉ đặt đối xứng được theo điểm (2Points).', 'err'); return; } const q = yield* pickCv('Chọn đối tượng thứ hai (cùng loại):', k === 'line' ? lineLike : roundLike); if (!q) return; r = [p, q]; }
      const l = yield* pickCv('Chọn đường đối xứng:', lineLike); if (l) addCons(cad, 'sym', [...r, l]);
    },
    SMooth: function* (cad) {
      const C = CAD.Cons, a = yield ENT('Chọn spline (gần đầu cần làm trơn):', { filter: (e) => e.type === 'spline' && C.clamped(e) }); if (!a) return; const p = C.pointRef(a.e, a.pt); if (!p) return;
      const b = yield ENT('Chọn đường thẳng, cung, đa tuyến hoặc spline nối vào (gần đầu cần nối):', { filter: (e) => e.type === 'line' || e.type === 'arc' || (e.type === 'pline' && lineLike(e)) || (e.type === 'spline' && C.clamped(e)) }); if (!b) return; let q;
      if (b.e.type === 'pline') { const s = C.curveRef(b.e, b.pt), i = +s[1].slice(1), n = b.e.pts.length; q = [b.e.id, `e${i}${G.dist(b.pt, b.e.pts[i]) <= G.dist(b.pt, b.e.pts[(i + 1) % n]) ? 'a' : 'b'}`]; }
      else { const w = (s) => G.dist(b.pt, C.partPos(b.e, s)); q = [b.e.id, w('a') <= w('b') ? 'a' : 'b']; }
      addCons(cad, 'smo', [p, q]);
    },
  };
  const oneOr2 = (k) => function* (cad) {
    const a = yield* pickCv('Chọn đoạn thẳng, cạnh đa tuyến, trục elip hoặc chữ', lineLike, { keywords: ['2Points'] }); if (!a) return;
    if (a === '2Points') { const p = yield* pickPt('Chọn điểm thứ nhất:'); if (!p) return; const q = yield* pickPt('Chọn điểm thứ hai:'); if (q) addCons(cad, k, [p, q]); } else addCons(cad, k, [a]);
  };
  const pair = (k, f, g) => function* (cad) {
    const r = yield ENT('Chọn đối tượng thứ nhất (giữ yên):', { filter: f }); if (!r) return; CAD.Cons.use(cad.doc); const a = CAD.Cons.curveRef(r.e, r.pt, wantOf(f)); if (!a) return;
    const b = yield* pickCv('Chọn đối tượng thứ hai:', g ? g(kindOf(cad, a)) : f); if (b) addCons(cad, k, [a, b]);
  };
  const roundish = inIns((e) => cenLike(e)), eqLike = inIns((e) => /^(line|pline|circle|arc)$/.test(e.type));
  Object.assign(GC, { Horizontal: oneOr2('hor'), Vertical: oneOr2('ver'), Parallel: pair('par', lineLike), Perpendicular: pair('per', lineLike), Tangent: pair('tan', curveLike, (k) => (k === 'line' ? roundish : curveLike)), cOLlinear: pair('col', lineLike), cONcentric: pair('conc', cenLike), Equal: pair('eq', eqLike, (k) => (k === 'line' ? segLike : roundLike)) });
  const gcDef = (name, al, desc, key) => def(name, al, desc, function* (cad) { yield* GC[key](cad); });
  gcDef('GCCOINCIDENT', [], 'Ràng buộc trùng điểm', 'Coincident'); gcDef('GCCOLLINEAR', [], 'Ràng buộc thẳng hàng', 'cOLlinear'); gcDef('GCCONCENTRIC', [], 'Ràng buộc đồng tâm', 'cONcentric'); gcDef('GCFIX', [], 'Ràng buộc cố định', 'Fix');
  gcDef('GCPARALLEL', [], 'Ràng buộc song song', 'Parallel'); gcDef('GCPERPENDICULAR', [], 'Ràng buộc vuông góc', 'Perpendicular'); gcDef('GCHORIZONTAL', [], 'Ràng buộc nằm ngang', 'Horizontal'); gcDef('GCVERTICAL', [], 'Ràng buộc thẳng đứng', 'Vertical');
  gcDef('GCTANGENT', [], 'Ràng buộc tiếp tuyến', 'Tangent'); gcDef('GCEQUAL', [], 'Ràng buộc bằng nhau', 'Equal'); gcDef('GCSYMMETRIC', [], 'Ràng buộc đối xứng', 'Symmetric'); gcDef('GCSMOOTH', [], 'Ràng buộc làm trơn (spline nối liền độ cong)', 'SMooth');
  def('GEOMCONSTRAINT', ['GCON'], 'Ràng buộc hình học', function* (cad) {
    const k = yield K('Loại ràng buộc', ['Horizontal', 'Vertical', 'Perpendicular', 'PArallel', 'Tangent', 'COincident', 'CONcentric', 'COLlinear', 'SMooth', 'Symmetric', 'Equal', 'Fix'], { def: vars.gcLast || 'COincident' }); if (!k) return; vars.gcLast = k;
    yield* GC[Object.keys(GC).find((q) => q.toUpperCase() === String(k).toUpperCase())](cad);
  });
  def('CONSTRAINTINFER', ['CINFER', 'INFER'], 'Tự suy ra ràng buộc hình học lúc vẽ, sửa: 0 tắt, 1 bật', function* (cad) {
    const v = yield N('CONSTRAINTINFER', { def: cad.tog.infer ? 1 : 0 }); if (v == null) return; if (v !== 0 && v !== 1) { cad.print('Chỉ nhận 0 hoặc 1.', 'err'); return; } if (!!v !== !!cad.tog.infer) cad.toggle('infer');
  });
  def('CONSTRAINTSETTINGS', ['CSETTINGS', 'CSET'], 'Thiết lập ràng buộc: loại tự suy ra, tự gắn, ký hiệu, dung sai', function* (cad) { cad.ui.consSetDialog(); });
  def('AUTOCONSTRAIN', ['ACON'], 'Tự gắn ràng buộc hình học', function* (cad) {
    const ids = yield S('Chọn đối tượng cần tự gắn ràng buộc:'); const L = editableIds(cad, ids || []).map((id) => cad.doc.get(id)).filter(consType); if (!L.length) return;
    if (L.length > 300) { cad.print('Chọn tối đa 300 đối tượng mỗi lần.', 'err'); return; } if (L.reduce((n, e) => n + (e.type === 'pline' ? e.pts.length : 1), 0) > 5000) { cad.print('Các đa tuyến đã chọn có quá nhiều cạnh (tối đa 5000 mỗi lần).', 'err'); return; }
    let r = null; cad.commit('AUTOCONSTRAIN', () => { const o = CAD.Cons.cset(); r = CAD.Cons.auto(cad.doc, L, o.tolD, G.rad(o.tolA), o); });
    if (r.bad) cad.print('Không giải được các ràng buộc tìm thấy: bản vẽ giữ nguyên.', 'err'); else cad.print(CAD.t(`Đã gắn ${r.n} ràng buộc cho ${L.length} đối tượng.`), r.n ? 'ok' : undefined);
  });
  /* ---------- Ràng buộc kích thước: trên bản vẽ và trong Block Editor ---------- */
  const inEdit = (cad) => { const ed = cad.doc.edit; if (ed) return true; cad.print('Bảng thuộc tính chỉ sửa khi đang sửa khối (BEDIT hoặc REFEDIT).', 'err'); return false; };
  const dimOk = (cad) => { if (CAD.Cons.cpOf(cad.doc)) return true; cad.print('Đang sửa khối tại chỗ (REFEDIT): hãy đặt ràng buộc kích thước trong Block Editor (BEDIT).', 'err'); return false; };
  const pickSeg = function* (msg) { const r = yield ENT(msg, { filter: lineLike }); if (!r) return null; CAD.Cons.use(CAD.curDoc); const a = CAD.Cons.curveRef(r.e, r.pt, 'line'); if (!a) return null; const [p, q] = CAD.Cons.segOf(r.e, a[1]); return { a, p, q, pt: r.pt }; };
  /** Hỏi tên = biểu thức rồi đặt kích thước */
  const askDim = function* (cad, c) {
    const C = CAD.Cons, d = cad.doc, ents = C.finder(d, C.idsOf([c])), m = C.measure(c, ents), n0 = C.freeName(d, c.k); const t = yield T(CAD.t('Tên = giá trị hoặc biểu thức:'), { def: `${n0} = ${G.fmt(m, 6)}` }); if (typeof t !== 'string') return;
    const s = t.trim(), i = s.indexOf('='); let n = n0, x = s; if (i >= 0) { n = s.slice(0, i).trim() || n0; x = s.slice(i + 1).trim(); } if (x === G.fmt(m, 6)) x = '';
    const show = d.edit ? yield K('Hiện tham số này ở bảng thuộc tính của tham chiếu', ['Yes', 'No'], { def: 'Yes' }) : 'No'; if (!show) return;
    let er = null; cad.commit('DIMCONSTRAINT', () => { er = C.addDim(d, c, { n, x, show: show === 'Yes' }); }); if (er) cad.print(er, 'err'); else cad.print(CAD.t(`Đã thêm kích thước ${n}.`), 'ok');
  };
  const DC = {
    Linear: function* (cad) {
      const a = yield* pickPt('Chọn điểm thứ nhất:'); if (!Array.isArray(a)) return; const b = yield* pickPt('Chọn điểm thứ hai:'); if (!Array.isArray(b)) return; const E1 = CAD.Cons.finder(cad.doc, new Set([a[0], b[0]])), p = CAD.Cons.partPos(E1.get(a[0]), a[1]), q = CAD.Cons.partPos(E1.get(b[0]), b[1]); if (!p || !q) return;
      const hz = Math.abs(q.x - p.x) >= Math.abs(q.y - p.y); let k = hz ? 'Horizontal' : 'Vertical'; if (Math.abs(q.x - p.x) > 1e-9 && Math.abs(q.y - p.y) > 1e-9) { k = yield K('Phương đo', ['Horizontal', 'Vertical'], { def: k }); if (!k) return; } yield* askDim(cad, { k: k === 'Horizontal' ? 'dh' : 'dv', r: [a, b] });
    },
    Aligned: function* (cad) { const a = yield* pickPt('Chọn điểm thứ nhất:'); if (!Array.isArray(a)) return; const b = yield* pickPt('Chọn điểm thứ hai:'); if (Array.isArray(b)) yield* askDim(cad, { k: 'da', r: [a, b] }); },
    Radius: function* (cad) { const a = yield* pickCv('Chọn cung hoặc đường tròn:', roundLike); if (a) yield* askDim(cad, { k: 'dr', r: [a] }); },
    Diameter: function* (cad) { const a = yield* pickCv('Chọn cung hoặc đường tròn:', roundLike); if (a) yield* askDim(cad, { k: 'dd', r: [a] }); },
    ANgular: function* (cad) {
      const a = yield* pickSeg('Chọn đường thứ nhất:'); if (!a) return; const b = yield* pickSeg('Chọn đường thứ hai:'); if (!b) return; const u = G.sub(a.q, a.p), w = G.sub(b.q, b.p), cr = u.x * w.y - u.y * w.x; if (Math.abs(cr) < 1e-9 * Math.hypot(u.x, u.y) * Math.hypot(w.x, w.y)) { cad.print('Hai đường song song.', 'err'); return; }
      const t = ((b.p.x - a.p.x) * w.y - (b.p.y - a.p.y) * w.x) / cr, O = { x: a.p.x + u.x * t, y: a.p.y + u.y * t }; const f1 = G.dot(G.sub(a.pt, O), u) < 0, f2 = G.dot(G.sub(b.pt, O), w) < 0; // góc giữa hai phía được chọn
      const opp = f1 !== f2, th = Math.atan2(cr, G.dot(u, w)); yield* askDim(cad, Object.assign({ k: 'an', r: [a.a, b.a], s: (th > 0) !== opp ? 1 : -1 }, opp ? { h: 1 } : {}));
    },
  };
  const dcDef = (name, desc, key) => def(name, [], desc, function* (cad) { if (dimOk(cad)) yield* DC[key](cad); });
  dcDef('DCLINEAR', 'Ràng buộc kích thước ngang hoặc đứng', 'Linear'); dcDef('DCALIGNED', 'Ràng buộc khoảng cách hai điểm', 'Aligned'); dcDef('DCRADIUS', 'Ràng buộc bán kính', 'Radius'); dcDef('DCDIAMETER', 'Ràng buộc đường kính', 'Diameter'); dcDef('DCANGULAR', 'Ràng buộc góc', 'ANgular');
  def('DIMCONSTRAINT', ['DCON'], 'Ràng buộc kích thước', function* (cad) { if (!dimOk(cad)) return; const k = yield K('Loại kích thước', Object.keys(DC), { def: 'Linear' }); if (k) yield* DC[Object.keys(DC).find((q) => q.toUpperCase() === String(k).toUpperCase())](cad); });
  def('DCCONVERT', ['DCC'], 'Đổi kích thước thường thành ràng buộc kích thước, hoặc ngược lại', function* (cad) {
    if (!dimOk(cad)) return; const C = CAD.Cons, d = cad.doc, has = (d.cons || []).filter(C.isDim); let k = 'Constraint'; if (has.length) { k = yield K('Đổi thành', ['Constraint', 'Dimension'], { def: 'Constraint' }); if (!k) return; }
    if (k === 'Constraint') {
      const ids = editableIds(cad, (yield S('Chọn kích thước cần đổi thành ràng buộc:', { filter: (e) => e.type === 'dim' })) || []).filter((id) => d.get(id).type === 'dim'); if (!ids.length) return; if (ids.length > 300) { cad.print('Chọn tối đa 300 đối tượng mỗi lần.', 'err'); return; }
      let r = null; cad.commit('DCCONVERT', () => { r = C.convertDims(d, ids); }); if (cad.selection) cad.selection.clear(); cad.print(CAD.t(`Đã đổi ${r.ok} kích thước thành ràng buộc, ${r.bad} không đổi được.`), r.ok ? 'ok' : 'err'); if (r.why) cad.print(r.why, 'err'); return;
    }
    const t = vars.parPick || (yield T('Tên các tham số cần đổi, cách nhau dấu ; (* = tất cả):', { def: '*' })); vars.parPick = null; if (typeof t !== 'string') return; const w = t.split(';').map((s) => s.trim().toUpperCase()).filter(Boolean), L = w.includes('*') ? has : has.filter((c) => w.includes(String(c.n).toUpperCase())); if (!L.length) { cad.print(CAD.t(`Không có tham số "${t}".`), 'err'); return; }
    let n = 0; cad.commit('DCCONVERT', () => { n = C.dimsOut(d, L); }); cad.print(CAD.t(`Đã đổi ${n} ràng buộc thành kích thước thường.`), 'ok');
  });
  def('PARAMETERS', ['PAR'], 'Tham số kích thước: đổi giá trị, biểu thức, tên, danh sách giá trị', function* (cad) {
    if (cad.ui && cad.ui.paramDialog && !vars.parPick && dimOk(cad)) { cad.ui.paramDialog(); return; }
    yield* parLine(cad);
  });
  def('-PARAMETERS', ['-PAR'], 'Tham số kích thước (nhập ở dòng lệnh)', function* (cad) { yield* parLine(cad); });
  const parLine = function* (cad) {
    if (!dimOk(cad)) return; const C = CAD.Cons, d = cad.doc; const get = () => { const cp = C.cpOf(d); return cp.vars; }; if (!get().length) { cad.print(d.edit ? 'Khối chưa có tham số kích thước. Dùng DIMCONSTRAINT để thêm.' : 'Bản vẽ chưa có tham số kích thước. Dùng DIMCONSTRAINT để thêm.', 'err'); return; }
    const pre = vars.parPick; vars.parPick = null; const show = (q) => `${q.n} = ${q.x ? q.x + ' = ' : ''}${typeof q.v === 'number' ? G.fmt(q.v, 6) : q.v}${q.id == null && d.edit ? CAD.t(' (ẩn)') : ''}`; cad.print(CAD.t('Tham số kích thước: ') + get().map(show).join(', '));
    const n = pre || (get().length === 1 ? get()[0].n : yield T('Tên tham số:', { def: get()[0].n })); if (typeof n !== 'string') return; const q = get().find((x) => x.n.toUpperCase() === n.trim().toUpperCase()); if (!q) { cad.print(CAD.t(`Không có tham số "${n}".`), 'err'); return; }
    const k = yield K(CAD.t(`Sửa ${q.n}`), d.edit ? ['Value', 'Rename', 'Show', 'List', 'raNge', 'Grip', 'grOup'] : ['Value', 'Rename', 'grOup'], { def: 'Value' }); if (!k) return; const kk = String(k).toUpperCase(); let nq = Object.assign({}, q), cons = d.cons || [], L = null, tb = null;
    if (kk === 'VALUE') { const t = yield T('Giá trị hoặc biểu thức:', { def: q.x || String(typeof q.v === 'number' ? G.fmt(q.v, 6) : q.v) }); if (typeof t !== 'string' || !t.trim()) return; const s = t.trim(); if (q.t === 'text') nq.v = s; else if (isFinite(+s)) { nq.x = ''; nq.v = +s; } else nq.x = s; }
    else if (kk === 'RENAME') {
      const t = yield T('Tên mới:', { def: q.n }); if (typeof t !== 'string') return; const m = t.trim(); if (!C.nameOk(m)) { cad.print('Tên tham số phải bắt đầu bằng chữ cái, chỉ gồm chữ, số và dấu _.', 'err'); return; } if (get().some((x) => x !== q && x.n.toUpperCase() === m.toUpperCase())) { cad.print('Tên tham số đã có.', 'err'); return; }
      const sub = (x) => String(x || '').replace(/[\p{L}_][\p{L}\p{N}_]*/gu, (w) => (w.toUpperCase() === q.n.toUpperCase() ? m : w)); nq.n = m; cons = cons.map((c) => (C.isDim(c) && c.n === q.n ? Object.assign({}, c, { n: m }) : c)); L = get().map((x) => (x === q ? nq : x.x ? Object.assign({}, x, { x: sub(x.x) }) : x)); nq.x = sub(nq.x); const TB = C.cpOf(d).table; if (TB) tb = Object.assign({}, TB, { cols: TB.cols.map((c) => (c === q.n ? m : c)) });
    } else if (kk === 'SHOW') { const s = yield K('Hiện tham số này ở bảng thuộc tính của tham chiếu', ['Yes', 'No'], { def: q.id == null ? 'Yes' : 'No' }); if (!s) return; if (s === 'Yes') { if (nq.id == null) { nq.id = C.freeId(C.cpOf(d)); if (!q.u) nq.g = 2; } } else delete nq.id; }
    else if (kk === 'GROUP') { const t = yield T('Tên nhóm (. = bỏ nhóm):', { def: q.grp || '.' }); if (typeof t !== 'string') return; const g = C.grpName(t); if (g && g !== '.') nq.grp = g; else delete nq.grp; }
    else if (kk === 'GRIP') { if (q.id == null || q.u) { cad.print('Chỉ tham số kích thước hiện ở tham chiếu mới có grip.', 'err'); return; } const s = yield K('Grip ở tham chiếu', ['None', 'Start', 'End', 'Both'], { def: ['None', 'Start', 'End', 'Both'][q.g || 0] }); if (!s) return; const v = ['None', 'Start', 'End', 'Both'].indexOf(s); if (v) nq.g = v; else delete nq.g; }
    else if (kk === 'LIST') { const t = yield T('Các giá trị cho phép, cách nhau dấu ; (trống = bỏ danh sách):', { def: (q.list || []).join('; ') }); if (typeof t !== 'string') return; const v = t.split(';').map((s) => s.trim()).filter(Boolean).map(Number); if (v.some((x) => !isFinite(x))) { cad.print('Danh sách phải gồm các số.', 'err'); return; } delete nq.rng; if (v.length) nq.list = [...new Set([...v, q.v])].sort((a, b) => a - b); else delete nq.list; }
    else { const t = yield T('Nhỏ nhất; lớn nhất; bước (để trống phần không giới hạn):', { def: (q.rng || []).map((x) => (x == null ? '' : x)).join('; ') }); if (typeof t !== 'string') return; const v = t.split(';').map((s) => (s.trim() === '' ? null : +s)); while (v.length < 3) v.push(null); if (v.some((x) => x != null && !isFinite(x)) || (v[0] != null && v[1] != null && v[0] > v[1])) { cad.print('Khoảng giá trị không hợp lệ.', 'err'); return; } delete nq.list; if (v.some((x) => x != null)) nq.rng = v.slice(0, 3); else delete nq.rng; }
    let er = null; cad.commit('PARAMETERS', () => { er = C.applyVars(d, L || get().map((x) => (x === q ? nq : x)), cons, tb); }); if (er) cad.print(er, 'err'); else cad.print(CAD.t('Tham số kích thước: ') + get().map(show).join(', '), 'ok');
  };
  const T_ = T;
  def('BTABLE', ['BANGTHUOCTINH'], 'Bảng thuộc tính của khối: mỗi dòng một bộ kích thước', function* (cad) {
    if (!inEdit(cad)) return; const C = CAD.Cons, d = cad.doc, AG = CAD.Blocks.agCols(d.edit.dyn); let cp = C.cpOf(d); const TD = d.edit.dyn; if (!cp.vars.length && !AG.length) { cad.print('Khối chưa có tham số kích thước. Dùng DIMCONSTRAINT để thêm.', 'err'); return; }
    if (!cp.vars.length) { cad.commit('BTABLE', () => { C.addText(d, 'Ten', ''); }); cad.print('Đã thêm cột chữ "Ten" để đặt tên cho từng dòng.'); cp = C.cpOf(d); }
    let T = cp.table;
    if (!T) { const p = yield P('Vị trí của bảng thuộc tính'); if (!isPt(p)) return; const g = yield K('Hiện grip chọn dòng ở tham chiếu', ['Yes', 'No'], { def: 'Yes' }); if (!g) return; T = Object.assign({ cols: [], rows: [], at: { x: p.x, y: p.y }, name: 'Block Table1' }, g === 'Yes' ? { gp: { x: p.x, y: p.y } } : {}); }
    if (cad.ui && cad.ui.btableDialog) { cad.ui.btableDialog(T); return; }
    const c = yield T_('Các cột (tên tham số), cách nhau dấu ;', { def: (T.cols.length ? T.cols.map((n) => CAD.Blocks.colName({ dyn: TD }, n)) : [...cp.vars.filter((q) => q.id != null).map((q) => q.n), ...AG.map((n) => CAD.Blocks.colName({ dyn: TD }, n))]).join('; ') }); if (typeof c !== 'string') return; const cols = c.split(';').map((s) => s.trim()).filter(Boolean), rows = [];
    for (;;) { const r = yield T_(CAD.t(`Dòng ${rows.length + 1}, các ô cách nhau dấu ; (Enter để kết thúc)`), { def: '' }); if (typeof r !== 'string' || !r.trim()) break; rows.push(r.split(';').map((s) => s.trim())); }
    let er = null; cad.commit('BTABLE', () => { er = C.setTable(d, rows.length ? Object.assign({}, T, { cols, rows }) : null); }); if (er) cad.print(er, 'err'); else cad.print(rows.length ? CAD.t(`Bảng thuộc tính: ${rows.length} dòng.`) : 'Đã bỏ bảng thuộc tính.', 'ok');
  });
  def('DELCONSTRAINT', ['DELCON'], 'Xoá mọi ràng buộc của đối tượng', function* (cad) {
    const ids = yield S('Chọn đối tượng cần bỏ ràng buộc:'); if (!ids || !ids.length) return; let n = 0;
    cad.commit('DELCONSTRAINT', () => { n = CAD.Cons.removeFor(cad.doc, ids); }); cad.print(CAD.t(`Đã xoá ${n} ràng buộc.`));
  });
  def('CONSTRAINTBAR', ['CBAR'], 'Hiện/ẩn ký hiệu ràng buộc', function* (cad) {
    const k = yield K('Ký hiệu ràng buộc', ['Show', 'Hide'], { def: vars.consBar === false ? 'Show' : 'Hide' }); if (!k) return; vars.consBar = k === 'Show'; cad.print(vars.consBar ? 'Đang hiện ký hiệu ràng buộc.' : 'Đã ẩn ký hiệu ràng buộc.'); if (cad.view && cad.view.redraw) cad.view.redraw();
  });
  def('CLOSE', ['DONG'], 'Đóng bản vẽ đang mở', function* (cad) { if (cad.closeTab) setTimeout(() => cad.closeTab(), 0); });
  def('CLOSEALL', ['DONGHET'], 'Đóng mọi bản vẽ', function* (cad) { if (cad.closeAllTabs) setTimeout(() => cad.closeAllTabs(), 0); });
  def('RECOVER', ['RECOVERAUTOSAVE'], 'Khôi phục bản tự lưu', function* (cad) { if (cad.restoreAutosave) cad.restoreAutosave(true); });
  def('OPEN', [], 'Mở bản vẽ (DWG/DXF)', function* (cad) { cad.fileOpen(); });
  def('SAVE', ['QSAVE'], 'Lưu DXF', function* (cad) { cad.fileSave(false); });
  def('SAVEAS', [], 'Lưu thành...', function* (cad) { cad.fileSave(true); });
  def('EXPORT', ['SVGOUT', 'EXP'], 'Xuất SVG', function* (cad) { cad.exportSVG(); });
  def('PNGOUT', [], 'Xuất ảnh PNG', function* (cad) { cad.exportPNG(); });
  def('PLOT', ['PRINT'], 'In bản vẽ', function* (cad) { cad.plot(); });
  def('PREVIEW', ['PRE'], 'Xem trước bản in', function* (cad) {
    if (!cad.ui || !cad.ui.plotPreview) return; const cfg = cad.plotCfg();
    (cfg.ctb && cfg.pf & 32 ? cad.plotTable(cfg.ctb) : Promise.resolve(null)).then((T) => { const pg = cad.plotPage(cfg, T); if (!pg) { cad.print('Không có gì để in.', 'err'); return; } cad.ui.plotPreview(pg, { cfg, back: (w) => { if (w === 'plot') cad.plotRun(cfg); else if (w === 'setup') cad.ui.plotDialog(); } }); });
  });
  def('STYLESMANAGER', ['CTB', 'STB', 'BANGNETIN'], 'Quản lý bảng kiểu nét in (.ctb, .stb): tạo, sửa, nhập, xuất', function* (cad) { if (cad.ui && cad.ui.ctbManager) cad.ui.ctbManager(); });
  /** Đặt kiểu nét in theo tên cho đối tượng (hoặc layer): tên, 'BYBLOCK', '' | 'BYLAYER' */
  const setPst = (e, v, layer) => { const s = String(v || '').trim(), u = s.toUpperCase(); if (layer) { if (!s || u === 'NORMAL') delete e.pst; else e.pst = s; } else if (!s || u === 'BYLAYER') delete e.pst; else e.pst = u === 'BYBLOCK' ? u : s; };
  def('PLOTSTYLE', ['KIEUNETIN'], 'Kiểu nét in theo tên của đối tượng, layer, hoặc kiểu hiện hành', function* (cad) {
    const d = cad.doc; if (!d.pst) { cad.print('Bản vẽ dùng kiểu nét in theo màu: màu quyết định cách in. Lệnh CONVERTPSTYLES đổi sang kiểu theo tên.'); if (cad.ui && cad.ui.ctbManager) cad.ui.ctbManager(); return; }
    const s = yield S('Chọn đối tượng [Layer/Current]', { keywords: ['Layer', 'Current'] }); let ls = null, ids = [];
    if (s === 'Layer') { const n = yield T('Tên layer', { def: d.curLayer }); ls = n && d.layer(String(n).trim()); if (!ls) { cad.print('Không có layer này.', 'err'); return; } } else if (s !== 'Current') { ids = editableIds(cad, s || []); if (!ids.length) return; }
    const N = cad.pstNames(), L = ls ? N : ['ByLayer', 'ByBlock', ...N]; cad.print(CAD.t('Kiểu nét in: ') + L.join(', '));
    const first = ids.length ? d.get(ids[0]).pst : ls ? ls.pst || 'Normal' : d.pst.cur, v = yield T('Tên kiểu nét in', { def: first === 'BYBLOCK' ? 'ByBlock' : first || 'ByLayer' }); if (v == null || v === '') return;
    const n = L.find((x) => CAD.PStyle.same(x, v)); if (!n) { cad.print(CAD.t(`Không có kiểu nét in "${v}" trong bảng của bản vẽ.`), 'err'); return; }
    cad.commit('PLOTSTYLE', () => { if (ls) setPst(ls, n, true); else if (s === 'Current') { const o = {}; setPst(o, n); d.pst = o.pst ? { cur: o.pst } : {}; } else for (const id of ids) setPst(d.get(id), n); d.emit('change'); });
  });
  /** Mọi đối tượng của bản vẽ, kể cả trong khối */
  const everyEnt = (d, fn) => { for (const e of d.model) fn(e); for (const L of d.layouts) for (const e of L.ents) fn(e); for (const b of Object.values(d.blocks)) for (const e of b.ents) fn(e); };
  def('CONVERTPSTYLES', ['DOIKIEUNETIN'], 'Đổi bản vẽ giữa kiểu nét in theo màu (.ctb) và theo tên (.stb)', function* (cad) {
    const d = cad.doc, P = CAD.PStyle, spaces = () => [...d.layouts, ...(d.msPlot ? [d.msPlot] : [])], done = () => { d.blockVer = (d.blockVer || 0) + 1; d.emit('change'); }, after = () => { if (cad.view && cad.view.refreshGeometry) cad.view.refreshGeometry(); if (cad.ui) cad.ui.refreshAll(); };
    if (d.pst) {
      if ((yield K('Đổi sang kiểu theo màu? Tên kiểu đã gán cho layer và đối tượng sẽ bị bỏ.', ['Yes', 'No'], { def: 'Yes' })) !== 'Yes') return;
      cad.commit('CONVERTPSTYLES', () => { everyEnt(d, (e) => { delete e.pst; }); for (const l of d.layers) delete l.pst; for (const q of spaces()) if (!P.fits({}, q.ctb)) delete q.ctb; delete d.pst; done(); }); after();
      cad.print('Bản vẽ nay dùng kiểu nét in theo màu. Hãy chọn bảng .ctb khi in.', 'ok'); return;
    }
    const cl = d.curLayout(), from = (cl && cl.ctb) || (spaces().find((q) => q.ctb) || {}).ctb || 'acad.ctb';
    if ((yield K(CAD.t(`Đổi sang kiểu theo tên, dựa vào bảng ${from}?`), ['Yes', 'No'], { def: 'Yes' })) !== 'Yes') return;
    (async () => {
      const T = await P.load(from).catch(() => null); if (!T) { cad.print(CAD.t(`Không đọc được bảng nét "${from}"`), 'err'); return; }
      const have = new Set((await P.list()).map((o) => o.name.toUpperCase())), base = from.replace(/\.ctb$/i, ''); let name = base + '.stb'; for (let i = 2; have.has(name.toUpperCase()); i++) name = `${base}-${i}.stb`;
      const N = P.toNamed(T, name); if (!(await P.save(N.T))) { cad.print(CAD.t(`Không lưu được bảng nét "${name}".`), 'err'); return; } if (cad.doc !== d) return;
      const nm = (c) => (typeof c === 'number' ? N.of(c) : 'Normal');
      cad.commit('CONVERTPSTYLES', () => {
        d.pst = {}; for (const l of d.layers) setPst(l, nm(l.color), true); everyEnt(d, (e) => { if (e.color == null || e.color === 'BYLAYER') delete e.pst; else e.pst = e.color === 'BYBLOCK' ? 'BYBLOCK' : nm(e.color); });
        for (const q of spaces()) if (q.ctb) q.ctb = name; done();
      }); after(); cad.print(CAD.t(`Bản vẽ nay dùng kiểu nét in theo tên, bảng "${name}" (${N.T.st.length} kiểu).`), 'ok');
    })();
  });
  def('OPTIONS', ['OP', 'PREFERENCES', 'TUYCHON'], 'Tuỳ chọn chương trình: tệp, hiển thị, lưu, in, thao tác, bắt điểm, chọn, hồ sơ', function* (cad) { if (cad.ui && cad.ui.optionsDialog) cad.ui.optionsDialog(); });
  // biến hệ thống tương ứng với tuỳ chọn trong OPTIONS
  if (CAD.Options) {
    for (const [v, [k, desc]] of Object.entries(CAD.Options.VARS)) def(v, [], desc, function* (cad) {
      if (!cad.opt) return; const b = CAD.Options.DEF[k][1] === 'b', cur = b ? (cad.opt[k] ? 1 : 0) : cad.opt[k];
      const n = yield N(`${CAD.t('Giá trị mới cho')} ${v}`, { def: cur }); if (typeof n !== 'number') return;
      if (b ? n !== 0 && n !== 1 : n < CAD.Options.DEF[k][1][0] || n > CAD.Options.DEF[k][1][1]) { cad.print(b ? 'Chỉ nhận 0 hoặc 1.' : CAD.t(`Phải nằm trong khoảng ${CAD.Options.DEF[k][1][0]}–${CAD.Options.DEF[k][1][1]}.`), 'err'); return; }
      CAD.Options.set(cad, k, b ? n === 1 : n);
    });
    def('SAVETIME', [], 'Tự lưu sau bao nhiêu phút ngừng sửa (0: tắt tự lưu)', function* (cad) {
      if (!cad.opt) return; const n = yield N(`${CAD.t('Giá trị mới cho')} SAVETIME`, { def: cad.opt.asOn ? +(cad.opt.asSec / 60).toFixed(3) : 0 }); if (typeof n !== 'number') return;
      if (n < 0 || n > 10) { cad.print(CAD.t(`Phải nằm trong khoảng ${0}–${10}.`), 'err'); return; } CAD.Options.set(cad, 'asOn', n > 0); if (n > 0) CAD.Options.set(cad, 'asSec', n * 60); else if (cad.asCancel) cad.asCancel();
    });
  }
  // chọn cửa sổ in cho hộp thoại thiết lập trang
  def('PSETUPWINDOW', [], 'Chọn cửa sổ in cho thiết lập trang', function* (cad) {
    const back = cad._psWin; cad._psWin = null; if (!back) return; let w = null;
    try { const p1 = yield P('Góc thứ nhất của vùng in'); if (isPt(p1)) { const p2 = yield P('Góc đối diện', { rect: p1 }); if (isPt(p2) && Math.abs(p2.x - p1.x) > 1e-9 && Math.abs(p2.y - p1.y) > 1e-9) w = { minx: Math.min(p1.x, p2.x), miny: Math.min(p1.y, p2.y), maxx: Math.max(p1.x, p2.x), maxy: Math.max(p1.y, p2.y) }; } }
    finally { setTimeout(() => back(w), 0); }
  });
  // chọn cửa sổ in (từ hộp thoại Plot) rồi mở lại hộp thoại
  def('PLOTWINDOW', [], 'Chọn cửa sổ cần in rồi mở lại hộp thoại in', function* (cad) {
    if (!cad.plotCfg) return; const cfg = cad.plotCfg();
    const p1 = yield P('Góc thứ nhất của vùng in'); if (isPt(p1)) {
      const p2 = yield P('Góc đối diện', { rect: p1 });
      if (isPt(p2) && Math.abs(p2.x - p1.x) > 1e-9 && Math.abs(p2.y - p1.y) > 1e-9) { cfg.win = { minx: Math.min(p1.x, p2.x), miny: Math.min(p1.y, p2.y), maxx: Math.max(p1.x, p2.x), maxy: Math.max(p1.y, p2.y) }; cfg.area = 'window'; }
    }
    if (cfg.area === 'window' && !cfg.win) cfg.area = cad.doc.curLayout() ? 'layout' : 'display';
    if (cad.ui && cad.ui.plotDialog) setTimeout(() => cad.ui.plotDialog(), 0);
  });
  def('PUBLISH', ['BATCHPLOT', 'INLOAT', 'EXPORTPDF'], 'In hàng loạt nhiều layout ra PDF (đúng khổ giấy từng layout)', function* (cad) {
    const d = cad.doc; let pend = vars.pendingPublish; vars.pendingPublish = null;
    if (!pend) {
      if (!d.layouts.length) { cad.print('Bản vẽ chưa có layout. Tạo layout bằng LAYOUT hoặc nút + ở thanh tab.', 'err'); return; }
      if (cad.ui && cad.ui.publishDialog) { cad.ui.publishDialog(); return; }
      cad.print(CAD.t(`Layout: ${d.layouts.map((L, i) => `${i + 1}. ${L.name} (${L.paper || ''} ${G.fmt(L.w, 0)}×${G.fmt(L.h, 0)})`).join(', ')}`));
      const k = yield K('In những trang nào', ['All', 'Current', 'Select'], { def: 'All' }); if (!k) return;
      let names;
      if (k === 'All') names = d.layouts.map((L) => L.name);
      else if (k === 'Current') { if (!d.isPaper()) { cad.print('Đang ở Model: chọn All hoặc Select.', 'err'); return; } names = [d.curLayout().name]; }
      else {
        const t = yield T('Tên hoặc số thứ tự layout, cách nhau dấu phẩy (Model = không gian mô hình):'); if (!t) return;
        names = [];
        for (const x of t.split(',').map((y) => y.trim()).filter(Boolean)) {
          if (x.toUpperCase() === 'MODEL') { names.push(''); continue; }
          const L = d.layoutByName(x) || d.layouts[parseInt(x, 10) - 1]; if (!L) { cad.print(`Không có layout "${x}".`, 'err'); return; } names.push(L.name);
        }
      }
      const f = yield K('Ghi ra', ['Single', 'Separate'], { def: 'Single' }); if (!f) return;
      pend = { names, separate: f === 'Separate' };
    }
    if (!pend.names.length) return;
    vars.lastPublish = pend;
    cad.print(CAD.t(`In ${pend.names.length} trang: ${pend.names.map((n) => n || 'Model').join(', ')}${pend.separate ? ' (mỗi trang một file)' : ' (một file)'}`));
    if (cad.publish) cad.publish(pend.names, { separate: pend.separate });
  });
  def('PROPERTIES', ['PR', 'CH', 'MO'], 'Bảng thuộc tính', function* (cad) { cad.ui.toggleProps(true); });

  CAD.Commands = { BNAME, COMMANDS, ALIASES, P, D, A, N, K, S, ENT, T, isPt, vars, setTr, setPst, viewGo };
})(globalThis.CAD = globalThis.CAD || {});
