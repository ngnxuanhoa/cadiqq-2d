/* CADIQQ 2D - Lệnh bổ sung theo AutoCAD: vẽ (DONUT, SOLID, REVCLOUD, WIPEOUT, MLINE, CENTERMARK, CENTERLINE), kích thước (DIMCONTINUE, DIMBASELINE,
   DIMSPACE, QDIM, DIM, DIMCENTER), sửa (ALIGN, ARRAYPATH, REVERSE, NCOPY, CHSPACE, OOPS, XPLODE), chọn, tìm (QSELECT, SELECTSIMILAR, FIND, COUNT), bộ nhớ tạm.
   Phần tính hình: rust/glkern/src/mkc.rs; tra cứu: js/finder.js */
(function (CAD) {
  'use strict';
  const C = CAD.Commands, G = CAD.G, E = CAD.E, M = CAD.M, UC = CAD.UCS, { P, D, A, N, K, S, ENT, T, isPt, vars, COMMANDS } = C;
  const { def, ghost, mk, editableIds, copyEnts, circOf, picked, pickIn, angEdge, dimOpt, dimSpot, gridTable, canEdit } = C._, U = (s) => String(s || '').toUpperCase();
  const ask = (...L) => CAD.Curves.peek(L, 'mkc_run'), xy = (...L) => L.flatMap((p) => [p.x, p.y]), at = (R, i) => ({ x: R[i], y: R[i + 1] });
  const say = (cad, s, k) => cad.print(CAD.t(s), k), YN = ['Yes', 'No'], clone1 = (e, o) => Object.assign(E.clone(e), o);
  const PROPS = ['layer', 'color', 'lt', 'lw', 'lts', 'tr', 'pst', 'mat'], propsOf = (e) => { const o = {}; for (const k of PROPS) if (e[k] !== undefined) o[k] = e[k]; return o; };
  /** Đặt tập chọn cho lệnh sau */
  const choose = (cad, ids) => { cad.selection.clear(); for (const id of ids) cad.selection.add(id); if (cad.onSelChange) cad.onSelChange(); };

  /* ================= BỘ NHỚ TẠM ================= */
  C.freeBlock = (d, pre = 'A$C') => { let n; do n = pre + Math.floor(Math.random() * 0x7fffffff).toString(16).toUpperCase(); while (d.blocks[U(n)]); return n; };
  def('COPYCLIP', [], 'Chép đối tượng vào bộ nhớ tạm', function* (cad) { const ids = yield S(); if (ids && ids.length) { choose(cad, ids); cad.copyClip(); } });
  def('CUTCLIP', [], 'Cắt đối tượng vào bộ nhớ tạm', function* (cad) { const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return; choose(cad, ids); cad.copyClip(); choose(cad, []); cad.commit('CUTCLIP', () => cad.doc.remove(ids)); });
  def('COPYBASE', [], 'Chép đối tượng kèm điểm gốc vào bộ nhớ tạm', function* (cad) {
    const pre = cad.selection && cad.selection.size ? [...cad.selection] : null, p = yield P('Chỉ định điểm gốc:'); if (!isPt(p)) return; const ids = pre || (yield S()); if (ids && ids.length) { choose(cad, ids); cad.copyClip(p); }
  });
  for (const [n, how, t] of [['PASTECLIP', '', 'Dán từ bộ nhớ tạm'], ['PASTEORIG', 'orig', 'Dán đúng toạ độ cũ'], ['PASTEBLOCK', 'block', 'Dán thành một khối']]) def(n, [], t, function* (cad) { if (!cad.clip) { cad.print('Bộ nhớ tạm đang trống.', 'err'); return; } yield* cad.pasteClip(how, true); });
  def('OOPS', [], 'Lấy lại các đối tượng vừa xoá bằng ERASE', function* (cad) {
    const o = cad.doc._oops, d = cad.doc; if (!o || !o.L.length || o.sp !== d.entities) { cad.print('Không có gì để lấy lại.', 'err'); return; } const L = o.L.filter((e) => !d.index.has(e.id)); d._oops = null; if (!L.length) { cad.print('Không có gì để lấy lại.', 'err'); return; }
    cad.commit('OOPS', () => { for (const e of L) d.add(E.clone(e), true); d.emit('change'); }); say(cad, `Đã lấy lại ${L.length} đối tượng.`, 'ok');
  });

  /* ================= TÊN LỆNH CHO CHỨC NĂNG CÓ SẴN ================= */
  for (const [n, k, t] of [['SNAP', 'snap', 'Bật / tắt SNAP'], ['GRID', 'grid', 'Bật / tắt GRID'], ['ORTHO', 'ortho', 'Bật / tắt ORTHO']]) def(n, [], t, function* (cad) { const on = !!cad.tog[k], r = yield K(n, ['ON', 'OFF'], { def: on ? 'OFF' : 'ON' }); if (r && (r === 'ON') !== on && cad.toggle) cad.toggle(k); });
  def('DXFIN', [], 'Mở tệp DXF', function* (cad) { if (cad.fileOpen) setTimeout(() => cad.fileOpen(), 0); });
  def('DXFOUT', [], 'Lưu ra tệp DXF', function* (cad) { if (cad.fileSave) setTimeout(() => cad.fileSave(true), 0); });
  const setCur = (cad, k, v) => { cad.doc[k] = v; if (cad.ui && cad.ui.refreshAll) cad.ui.refreshAll(); };
  def('COLOR', ['COL', 'COLOUR', 'DDCOLOR'], 'Màu hiện hành cho đối tượng vẽ mới', function* (cad) {
    const d = cad.doc, s = yield T('Màu mới (1–255, ByLayer, ByBlock, #rrggbb; ? = bảng màu):', { def: String(d.curColor) }); if (s == null) return; const t = String(s).trim(), u = U(t);
    if (t === '?') { if (cad.ui.aciPicker) cad.ui.aciPicker((c) => setCur(cad, 'curColor', c)); return; }
    const c = u === 'BYLAYER' || u === 'BYBLOCK' ? u : /^#[0-9a-f]{6}$/i.test(t) ? t.toLowerCase() : /^\d+$/.test(t) && +t >= 1 && +t <= 255 ? +t : null; if (c == null) { cad.print('Giá trị không hợp lệ.', 'err'); return; } setCur(cad, 'curColor', c);
  });
  def('LINETYPE', ['LT', 'LTYPE', 'DDLTYPE'], 'Kiểu đường hiện hành cho đối tượng vẽ mới', function* (cad) {
    for (;;) {
      const s = yield T('Kiểu đường mới (? = liệt kê):', { def: cad.doc.curLt }); if (s == null) return; const u = U(String(s).trim()); if (u === '?') { cad.print(['BYLAYER', 'BYBLOCK', ...Object.keys(CAD.LINETYPES)].join(', ')); continue; }
      const k = u === 'BYLAYER' || u === 'BYBLOCK' ? u : Object.keys(CAD.LINETYPES).find((x) => U(x) === u); if (!k) { say(cad, `Không có kiểu đường "${s}".`, 'err'); continue; } setCur(cad, 'curLt', k); return;
    }
  });
  def('LWEIGHT', ['LW', 'LINEWEIGHT'], 'Bề dày nét hiện hành cho đối tượng vẽ mới', function* (cad) {
    const v = yield N('Bề dày nét mới, mm (-1 = ByLayer, -2 = ByBlock, -3 = mặc định)', { def: cad.doc.curLw }); if (typeof v !== 'number') return; const L = [-1, -2, -3, ...CAD.LINEWEIGHTS];
    if (v < 0 ? !L.includes(v) : v > 2.11) { cad.print('Giá trị không hợp lệ.', 'err'); return; } setCur(cad, 'curLw', L.filter((x) => (x < 0) === (v < 0)).reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)));
  });

  /* ================= CHỌN, TÌM ================= */
  def('SELECT', [], 'Chọn đối tượng cho lệnh sau', function* (cad) { const ids = yield S(); if (ids) { choose(cad, ids); say(cad, `Đã chọn ${ids.length} đối tượng.`); } });
  def('SELECTSIMILAR', [], 'Chọn mọi đối tượng giống đối tượng mẫu (loại, layer, tên)', function* (cad) {
    const ids = yield S('Chọn đối tượng mẫu'); if (!ids || !ids.length) return; const d = cad.doc, L = CAD.QSel.similar(d, d.entities, ids.map((id) => d.get(id)).filter(Boolean)); choose(cad, L.map((e) => e.id)); say(cad, `Đã chọn ${L.length} đối tượng.`, 'ok');
  });
  def('QSELECT', ['FILTER', 'FI', 'CHONNHANH'], 'Chọn nhanh theo loại đối tượng và thuộc tính', function* (cad) {
    const d = cad.doc, Q = CAD.QSel, pre = cad.selection && cad.selection.size ? [...cad.selection].map((id) => d.get(id)).filter(Boolean) : null, src = pre || d.entities; if (!src.length) { cad.print('Bản vẽ chưa có đối tượng nào.', 'err'); return; }
    if (canEdit(cad) && cad.ui.qselectDialog) { cad.ui.qselectDialog(pre); return; }
    const ty = Q.types(src).map((x) => x[0]), t = yield T(`Loại đối tượng (${['*', ...ty].join(', ')}):`, { def: '*' }); if (t == null) return; const type = t === '*' ? '' : String(t).trim().toLowerCase(); if (type && !ty.includes(type)) { cad.print('Giá trị không hợp lệ.', 'err'); return; }
    const pr = Object.keys(Q.props(type)), p = yield T(`Thuộc tính (${pr.join(', ')}):`, { def: 'layer' }); if (!pr.includes(String(p).trim())) { cad.print('Giá trị không hợp lệ.', 'err'); return; }
    const op = yield K('Phép so sánh', Object.keys(Q.OPS), { def: '=' }); if (!op) return; const val = op === '*' ? '' : yield T('Giá trị:'); const L = Q.run(d, src, { type, prop: String(p).trim(), op, val }); if (!L) { cad.print('Giá trị không hợp lệ.', 'err'); return; }
    choose(cad, L.map((e) => e.id)); say(cad, `Đã chọn ${L.length} đối tượng.`, 'ok');
  });
  def('FIND', ['TIM', 'TIMCHU'], 'Tìm và thay chữ: chữ, thuộc tính khối, đường dẫn, kích thước', function* (cad) {
    if (canEdit(cad) && cad.ui.findDialog) { cad.ui.findDialog(); return; } const d = cad.doc, F = CAD.Find;
    const s = yield T('Chữ cần tìm:', { def: vars.findS }); if (!s) return; vars.findS = s; const o = { s }, H = F.all(d, d.entities, o); say(cad, `Tìm thấy ${H.reduce((a, h) => a + h.n, 0)} chỗ trong ${H.length} chữ.`); if (!H.length) return;
    const r = yield K('Thay bằng chữ khác?', YN, { def: 'No' }); if (r !== 'Yes') return; const to = yield T('Thay bằng:', { def: '' }); if (to == null) return; let n = 0; cad.commit('FIND', () => { for (const h of H) n += F.put(d, h, Object.assign(o, { to })); }); say(cad, `Đã thay ${n} chỗ.`, 'ok');
  });
  def('COUNT', ['BCOUNT', 'DEMKHOI'], 'Đếm khối theo tên', function* (cad) {
    const d = cad.doc, sel = yield S('Chọn vùng cần đếm (Enter = cả bản vẽ)'), L = CAD.QSel.count(d, sel && sel.length ? sel.map((id) => d.get(id)).filter(Boolean) : d.entities); if (!L.length) { cad.print('Không có khối nào.', 'err'); return; }
    cad.print(L.map(([n, c]) => `   ${n}: ${c}`).join('\n')); say(cad, `Tổng cộng ${L.reduce((a, q) => a + q[1], 0)} khối, ${L.length} tên.`, 'ok'); const k = yield K('Ghi bảng lên bản vẽ?', YN, { def: 'No' }); if (k !== 'Yes') return;
    const rows = [[CAD.t('Tên khối'), CAD.t('Số lượng')], ...L.map(([n, c]) => [n, String(c)])], h = d.textH || 2.5, p = yield P('Góc trên trái của bảng', { preview: (c) => gridTable(c, rows, h).map((e) => ghost(e)) }); if (isPt(p)) cad.commit('COUNT', () => { for (const e of gridTable(p, rows, h)) d.add(e, true); });
  });
  const MAKE = { line: 'LINE', circle: 'CIRCLE', arc: 'ARC', pline: 'PLINE', ellipse: 'ELLIPSE', spline: 'SPLINE', point: 'POINT', text: 'TEXT', hatch: 'HATCH', insert: 'INSERT', mleader: 'MLEADER', solid: 'SOLID', region: 'REGION' }, DK = { linear: 'DIMLINEAR', aligned: 'DIMALIGNED', angular: 'DIMANGULAR', radius: 'DIMRADIUS', diameter: 'DIMDIAMETER' };
  def('ADDSELECTED', [], 'Vẽ đối tượng mới cùng loại, cùng thuộc tính với đối tượng mẫu', function* (cad) {
    const r = yield ENT('Chọn đối tượng mẫu:'); if (!r) return; const e = r.e, d = cad.doc, n = e.inf ? (e.inf === 'r' ? 'RAY' : 'XLINE') : e.type === 'dim' ? DK[e.dt] : e.mln ? 'MLINE' : e.type === 'text' && e.mt ? 'MTEXT' : e.wipe ? 'WIPEOUT' : MAKE[e.type]; if (!n) { cad.print('Không có lệnh vẽ cho loại đối tượng này.', 'err'); return; }
    const k0 = [d.curLayer, d.curColor, d.curLt, d.curLw]; if (d.layer(e.layer)) d.curLayer = e.layer; d.curColor = e.color == null ? 'BYLAYER' : e.color; d.curLt = e.lt || 'BYLAYER'; d.curLw = e.lw == null ? -1 : e.lw; if (e.type === 'insert' && !e.mln) vars.lastBlock = e.name;
    try { say(cad, `Lệnh: ${n}`, 'cmd'); yield* COMMANDS[n].fn(cad); } finally { [d.curLayer, d.curColor, d.curLt, d.curLw] = k0; }
  });

  /* ================= VẼ ================= */
  def('DONUT', ['DO', 'DOUGHNUT'], 'Vẽ vành khăn, chấm tròn đặc', function* (cad) {
    const a = yield D('Đường kính trong', { def: vars.donA == null ? 5 : vars.donA }); if (typeof a !== 'number' || a < 0) return; const b = yield D('Đường kính ngoài', { def: vars.donB == null ? 10 : vars.donB }); if (typeof b !== 'number') return; if (!(Math.abs(b - a) > 1e-9)) { cad.print('Hai đường kính phải khác nhau.', 'err'); return; }
    const lo = Math.min(a, b), hi = Math.max(a, b); vars.donA = lo; vars.donB = hi; const r = (lo + hi) / 4, w = (hi - lo) / 2, make = (c) => ({ type: 'pline', closed: true, pts: [-r, r].map((x) => E.PW.set({ x: c.x + x, y: c.y, b: 1 }, w, w)) });
    for (;;) { const c = yield P('Tâm vành khăn (Enter để thoát):', { preview: (q) => [ghost(make(q))] }); if (!isPt(c)) return; cad.commit('DONUT', () => cad.doc.add(make(c))); }
  });
  def('SOLID', ['SO'], 'Vẽ tam giác, tứ giác tô đặc', function* (cad) {
    let a = yield P('Điểm thứ nhất:'); if (!isPt(a)) return; let b = yield P('Điểm thứ hai:', { base: a }); if (!isPt(b)) return; const so = (...L) => ({ type: 'solid', pts: L.map(G.copy) });
    for (;;) {
      const c = yield P('Điểm thứ ba (đối diện điểm thứ hai theo đường chéo):', { base: a, preview: (q) => [ghost(so(a, b, q, q))] }); if (!isPt(c)) return;
      const d = yield P('Điểm thứ tư (Enter = tam giác):', { base: b, preview: (q) => [ghost(so(a, b, c, q))] }); cad.commit('SOLID', () => cad.doc.add(so(a, b, c, isPt(d) ? d : c))); if (!isPt(d)) return; a = c; b = d;
    }
  });
  /** Đỉnh của đường e để dựng đám mây: cạnh thẳng giữ góc, cung và đường cong chia theo độ dài cung */
  const outline = (e, len) => { const W = CAD.Along, cv = (x) => { const p = W.path(x), n = p ? Math.max(3, Math.min(W.MAX, Math.round(p.L / len))) : 0; return n ? { closed: p.closed, L: Array.from({ length: p.closed ? n : n + 1 }, (_, i) => p.at(p.L * i / n).p) } : null; }; if (e.type === 'line') return { closed: false, L: [e.p1, e.p2] }; return e.type === 'pline' && !e.pts.some((p) => p.b) ? { closed: !!e.closed, L: e.pts } : cv(e); };
  const cloud = (q, len, flip) => { const R = ask(2, len, q.closed ? 1 : 0, flip ? 1 : 0, ...xy(...q.L)), P1 = []; for (let i = 0; i < R.length; i += 3) P1.push({ x: R[i], y: R[i + 1], b: R[i + 2] }); return P1.length ? { type: 'pline', closed: q.closed, pts: P1 } : null; };
  def('REVCLOUD', ['DAMMAY'], 'Vẽ đám mây đánh dấu chỗ sửa', function* (cad) {
    let len = vars.cloudL || (cad.view && cad.view.scale > 0 ? +(40 / cad.view.scale).toPrecision(1) : 5), mode = vars.cloudM || 'Rectangular'; const show = (q) => { const e = q && cloud(q, len); return e ? [ghost(e)] : []; }, box = (a, b) => ({ closed: true, L: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] });
    for (;;) {
      const a = yield P(mode === 'Polygonal' ? 'Điểm đầu của đa giác' : 'Góc thứ nhất', { keywords: ['Arclength', 'Object', 'Rectangular', 'Polygonal'] }); if (a == null) return;
      if (a === 'Arclength') { const v = yield D('Chiều dài cung', { def: len }); if (typeof v === 'number' && v > 0) len = vars.cloudL = v; continue; } if (a === 'Rectangular' || a === 'Polygonal') { mode = vars.cloudM = a; continue; }
      if (a === 'Object') {
        const r = yield ENT('Chọn đường cần đổi thành đám mây:', { filter: (e) => CAD.Along.TYPES.includes(e.type) && cad.doc.isEditable(e) }); if (!r) return; const q = outline(r.e, len); let e = q && cloud(q, len); if (!e) { cad.print('Không dựng được đám mây từ đối tượng này.', 'err'); return; }
        const k = yield K('Đảo chiều cung?', YN, { def: 'No', preview: () => [ghost(e)] }); if (!k) return; if (k === 'Yes') e = cloud(q, len, true); cad.commit('REVCLOUD', () => { const p = propsOf(r.e); cad.doc.remove([r.e.id]); cad.doc.add(Object.assign(e, p)); }); return;
      }
      let q; if (mode === 'Rectangular') { const b = yield P('Góc đối diện:', { rect: a, preview: (c) => show(box(a, c)) }); if (!isPt(b)) return; q = box(a, b); }
      else { const L = [a]; for (;;) { const b = yield P('Điểm tiếp theo (Enter: xong)', { base: L[L.length - 1], keywords: L.length > 1 ? ['Undo'] : [], preview: (c) => show(L.length > 1 ? { closed: true, L: [...L, c] } : { closed: false, L: [a, c] }) }); if (b === 'Undo') { L.pop(); continue; } if (!isPt(b)) break; L.push(b); } if (L.length < 3) return; q = { closed: true, L }; }
      const e = cloud(q, len); if (!e) { cad.print('Không dựng được đám mây với các điểm này.', 'err'); return; } cad.commit('REVCLOUD', () => cad.doc.add(e)); return;
    }
  });
  def('WIPEOUT', ['VUNGCHE'], 'Vẽ vùng che nền', function* (cad) {
    const d = cad.doc, put = (L, rm) => cad.commit('WIPEOUT', () => { if (rm) d.remove([rm]); d.add({ type: 'hatch', wipe: true, loops: [L.map((p) => ({ x: p.x, y: p.y, b: 0 }))], pat: 'SOLID', scale: 1, ang: 0 }); }), a = yield P('Điểm đầu', { keywords: ['Frames', 'Polyline'] }); if (a == null) return;
    if (a === 'Frames') { const k = yield K('Khung của vùng che', ['ON', 'OFF', 'Display'], { def: d.wipeFrame === 0 ? 'OFF' : d.wipeFrame === 2 ? 'Display' : 'ON' }); if (!k) return; cad.commit('WIPEOUT', () => { d.wipeFrame = k === 'OFF' ? 0 : k === 'ON' ? 1 : 2; d.blockVer = (d.blockVer || 0) + 1; }); if (cad.view.refreshGeometry) cad.view.refreshGeometry(); return; }
    if (a === 'Polyline') { const r = yield ENT('Chọn đa tuyến kín gồm các cạnh thẳng:', { filter: (e) => e.type === 'pline' && e.closed && e.pts.length > 2 && !e.pts.some((p) => p.b) }); if (!r) return; const k = yield K('Xoá đa tuyến?', YN, { def: 'No' }); if (k) put(r.e.pts, k === 'Yes' ? r.e.id : 0); return; }
    const L = [a]; for (;;) { const b = yield P('Điểm tiếp theo (Enter: xong)', { base: L[L.length - 1], keywords: L.length > 1 ? ['Undo'] : [], preview: (c) => [ghost(mk.pline([...L, c], true))] }); if (b === 'Undo') { L.pop(); continue; } if (!isPt(b)) break; if (!G.eq(b, L[L.length - 1])) L.push(b); } if (L.length > 2) put(L);
  });

  /* ---------- XLINE, RAY ---------- */
  const INF = (o, q, ray) => CAD.Xline.make(o, G.sub(q, o), ray), addInf = (cad, n, e) => cad.commit(n, () => cad.doc.add(e));
  def('RAY', ['TIA'], 'Vẽ tia: đường thẳng vô hạn một phía', function* (cad) { const o = yield P('Điểm gốc của tia:'); if (!isPt(o)) return; for (;;) { const q = yield P('Điểm đi qua (Enter để thoát):', { base: o, preview: (c) => (G.eq(c, o) ? [] : [ghost(INF(o, c, true))]) }); if (!isPt(q)) return; if (!G.eq(q, o)) addInf(cad, 'RAY', INF(o, q, true)); } });
  def('XLINE', ['XL', 'DUONGDUNG'], 'Vẽ đường dựng: đường thẳng vô hạn hai phía', function* (cad) {
    const u0 = UC.cur(cad.doc).a, edge = (x, p) => { const g = angEdge(x, p); return !!g && !!g.seg; }, pick = function* (msg) { const r = yield ENT(msg, pickIn(edge)), x = r && picked(cad, r, edge), g = x && angEdge(x, r.pt); return g && g.seg; };
    const o = yield P('Điểm trên đường dựng', { keywords: ['Hor', 'Ver', 'Ang', 'Bisect', 'Offset'] }); if (o == null) return;
    const along = function* (a) { const at = (c) => CAD.Xline.make(c, G.polar({ x: 0, y: 0 }, a, 1)); for (;;) { const q = yield P('Điểm đi qua (Enter để thoát):', { preview: (c) => [ghost(at(c))] }); if (!isPt(q)) return; addInf(cad, 'XLINE', at(q)); } };
    if (isPt(o)) { for (;;) { const q = yield P('Điểm đi qua (Enter để thoát):', { base: o, preview: (c) => (G.eq(c, o) ? [] : [ghost(INF(o, c))]) }); if (!isPt(q)) return; if (!G.eq(q, o)) addInf(cad, 'XLINE', INF(o, q)); } }
    if (o === 'Hor') { yield* along(u0); return; } if (o === 'Ver') { yield* along(u0 + Math.PI / 2); return; }
    if (o === 'Ang') { const a = yield A('Góc của đường dựng', { keywords: ['Reference'], def: 0 }); if (a === 'Reference') { const s = yield* pick('Chọn cạnh tham chiếu:'); if (!s) return; const b = yield A('Góc so với cạnh tham chiếu', { def: 0 }); if (typeof b === 'number') yield* along(G.ang(s[0], s[1]) + G.rad(b)); } else if (typeof a === 'number') yield* along(G.rad(a)); return; }
    if (o === 'Bisect') {
      const v = yield P('Đỉnh của góc:'); if (!isPt(v)) return; const a = yield P('Điểm trên cạnh thứ nhất của góc:', { base: v }); if (!isPt(a) || G.eq(a, v)) return; const mk2 = (q) => { const x = G.ang(v, a); return CAD.Xline.make(v, G.polar({ x: 0, y: 0 }, x + G.normAng(G.ang(v, q) - x) / 2, 1)); };
      for (;;) { const q = yield P('Điểm trên cạnh thứ hai (Enter để thoát):', { base: v, preview: (c) => (G.eq(c, v) ? [] : [ghost(mk2(c))]) }); if (!isPt(q)) return; if (!G.eq(q, v)) addInf(cad, 'XLINE', mk2(q)); }
    }
    const d = yield D('Khoảng cách offset', { keywords: ['Through'], def: vars.xlOff || 'Through' }); if (d == null) return; if (typeof d === 'number') { if (!(d > 0)) return; vars.xlOff = d; }
    for (;;) { const s = yield* pick('Chọn cạnh thẳng (Enter để thoát):'); if (!s) return; const u = G.norm(G.sub(s[1], s[0])), n = G.perp(u), at = (q) => { const h = G.dot(G.sub(q, s[0]), n); return CAD.Xline.make(G.add(s[0], G.mul(n, typeof d === 'number' ? (h < 0 ? -d : d) : h)), u); }, q = yield P(typeof d === 'number' ? 'Phía cần offset:' : 'Cho đường đi qua điểm:', { preview: (c) => [ghost(at(c))] }); if (!isPt(q)) return; addInf(cad, 'XLINE', at(q)); }
  });

  /* ---------- MLINE ---------- */
  const STD = { n: 'STANDARD', f: 0, c: 256, els: [{ o: 0.5, c: 256, lt: 'BYLAYER' }, { o: -0.5, c: 256, lt: 'BYLAYER' }] }, mlUser = () => { if (!vars.mlSt) { let L = null; try { L = JSON.parse(localStorage.getItem('cadiqq.mlstyles')); } catch (e) { /* chưa lưu */ } vars.mlSt = Array.isArray(L) ? L.filter((s) => s && s.n && Array.isArray(s.els) && s.els.length) : []; } return vars.mlSt; };
  /** Kiểu đường đôi: của các đường đang có trong bản vẽ, rồi kiểu tự tạo */
  const mlStyles = (d) => { const m = new Map(); for (const s of [STD, ...mlUser()]) m.set(U(s.n), s); for (const L of [d.model, ...d.layouts.map((l) => l.ents), ...Object.values(d.blocks).map((b) => b.ents || [])]) for (const e of L) if (e.mln) m.set(U(e.mln.st.n), e.mln.st); return m; };
  /** Dữ liệu đường đôi qua các đỉnh L (như đọc từ MLINE của AutoCAD) */
  function mlData(L, closed, o) {
    const n = o.st.els.length, R = ask(3, closed ? 1 : 0, o.just, o.sc, n, ...o.st.els.map((e) => e.o), ...xy(...L)), v = []; for (let i = 0; i < R.length; i += 6 + n) v.push({ p: at(R, i), d: at(R, i + 2), m: at(R, i + 4), e: Array.from({ length: n }, (_, k) => [R[i + 6 + k], 0]) });
    return v.length ? { sc: o.sc, just: o.just, oc: closed ? 3 : 1, v, st: JSON.parse(JSON.stringify(o.st)) } : null;
  }
  const mlEnts = (q) => (q ? CAD.Native.mlineEnts(q) : []);
  def('MLINE', ['ML', 'DUONGDOI'], 'Vẽ đường đôi (nhiều đường song song)', function* (cad) {
    const d = cad.doc, o = vars.ml || (vars.ml = { just: 0, sc: 20, st: STD }), J = ['Top', 'Zero', 'Bottom']; let a;
    for (;;) {
      cad.print(`${CAD.t('Căn')} = ${J[o.just]}, ${CAD.t('Tỉ lệ')} = ${G.fmt(o.sc, 4)}, ${CAD.t('Kiểu')} = ${o.st.n}`); a = yield P('Chỉ định điểm đầu', { keywords: ['Justification', 'Scale', 'STyle'] }); if (a == null) return; if (isPt(a)) break;
      if (a === 'Justification') { const k = yield K('Kiểu căn', J, { def: J[o.just] }); if (k) o.just = J.indexOf(k); } else if (a === 'Scale') { const v = yield N('Tỉ lệ đường đôi', { def: o.sc }); if (typeof v === 'number' && v) o.sc = Math.abs(v); }
      else { const m = mlStyles(d), s = yield T(`Tên kiểu đường đôi (${[...m.values()].map((x) => x.n).join(', ')}):`, { def: o.st.n }); if (s == null) continue; const q = m.get(U(String(s).trim())); if (q) o.st = q; else say(cad, `Không có kiểu đường đôi "${s}".`, 'err'); }
    }
    const L = [a]; let closed = false; const g = (Q, c) => mlEnts(mlData(Q, c, o)).map((e) => ghost(E.clone(e)));
    for (;;) { const b = yield P('Chỉ định điểm tiếp theo', { base: L[L.length - 1], keywords: L.length > 2 ? ['Close', 'Undo'] : L.length > 1 ? ['Undo'] : [], preview: (c) => (G.eq(c, L[L.length - 1]) ? g(L, false) : g([...L, c], false)) }); if (b === 'Undo') { L.pop(); continue; } if (b === 'Close') { closed = true; break; } if (!isPt(b)) break; if (!G.eq(b, L[L.length - 1])) L.push(b); }
    const q = L.length > 1 && mlData(L, closed, o); if (q) cad.commit('MLINE', () => mlAdd(d, q));
  });
  const mlAdd = (d, q, pr) => { let n = 1; while (d.blocks['*U' + n]) n++; d.blocks['*U' + n] = { name: '*U' + n, base: { x: 0, y: 0 }, ents: mlEnts(q) }; d.blockVer = (d.blockVer || 0) + 1; return d.add(Object.assign({ type: 'insert', name: '*U' + n, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0, mln: q }, pr)); };
  C.mlData = mlData; C.mlStyles = mlStyles;
  def('MLSTYLE', [], 'Tạo kiểu đường đôi', function* (cad) {
    const d = cad.doc, m = mlStyles(d); cad.print([...m.values()].map((s) => `   ${s.n}: ${s.els.map((e) => G.fmt(e.o, 4)).join(' / ')}`).join('\n')); const s = yield T('Tên kiểu (có sẵn: đặt hiện hành):', { def: (vars.ml && vars.ml.st.n) || 'STANDARD' }), n = String(s || '').trim(); if (!n) return; const cur = (st) => { vars.ml = Object.assign({ just: 0, sc: 20 }, vars.ml, { st }); say(cad, `Kiểu đường đôi hiện hành: ${st.n}`, 'ok'); };
    if (m.has(U(n))) { cur(m.get(U(n))); return; } if (!C.BNAME.test(n)) { cad.print('Tên không hợp lệ.', 'err'); return; }
    const t = yield T('Độ lệch từng đường, kèm màu nếu cần (vd 0.5, 0:1, -0.5):', { def: '0.5, -0.5' }); if (t == null) return; const els = String(t).split(/[,;]/).map((x) => { const [o, c] = x.trim().split(':'), v = parseFloat(o), k = c == null ? 256 : parseInt(c, 10); return isFinite(v) && k >= 0 && k <= 256 ? { o: v, c: k, lt: 'BYLAYER' } : null; });
    if (els.length > 16 || els.includes(null)) { cad.print('Giá trị không hợp lệ.', 'err'); return; } els.sort((a, b) => b.o - a.o); const cap = yield K('Nắp hai đầu', ['None', 'Line', 'Round', 'Both'], { def: 'None' }); if (!cap) return; const fl = yield N('Màu tô bên trong (0 = không tô)', { def: 0 }); if (typeof fl !== 'number') return;
    const st = { n, f: (cap === 'Line' || cap === 'Both' ? 272 : 0) | (cap === 'Round' || cap === 'Both' ? 1088 : 0) | (fl >= 1 && fl <= 255 ? 1 : 0), c: fl >= 1 && fl <= 255 ? Math.round(fl) : 256, els }; mlUser().push(st); try { localStorage.setItem('cadiqq.mlstyles', JSON.stringify(vars.mlSt)); } catch (e) { /* không lưu được */ } cur(st);
  });

  /* ---------- Dấu tâm, đường tâm ---------- */
  const CENTER = () => (CAD.LINETYPES.CENTER ? { lt: 'CENTER' } : {}), lines = (R, o) => { const L = []; for (let i = 0; i < R.length; i += 4) L.push(Object.assign({ type: 'line', p1: at(R, i), p2: at(R, i + 2) }, o)); return L; }, okC = (x, p) => !!circOf(x, p);
  function* marks(cad, name, make) { for (;;) { const r = yield ENT('Chọn cung hoặc đường tròn (Enter để thoát):', pickIn(okC)); if (!r) return; const x = picked(cad, r, okC), c = x && circOf(x, r.pt), L = c ? make(c) : []; if (!L.length) { cad.print('Đối tượng này không phải cung hay đường tròn.', 'err'); continue; } cad.commit(name, () => { for (const e of L) cad.doc.add(e, true); cad.doc.emit('change'); }); } }
  def('CENTERMARK', ['CM', 'DAUTAM'], 'Dấu tâm kèm đường tâm cho cung, đường tròn', function* (cad) { yield* marks(cad, 'CENTERMARK', (c) => lines(ask(5, c.c.x, c.c.y, c.r, UC.cur(cad.doc).a, c.r * 0.1, c.r * 0.1, 3.5), CENTER())); });
  def('DIMCENTER', ['DCE'], 'Dấu cộng ở tâm cung, đường tròn', function* (cad) { const st = E.dimNow(cad.doc), h = st.dimtxt * (st.dimscale || 1); yield* marks(cad, 'DIMCENTER', (c) => lines(ask(5, c.c.x, c.c.y, c.r, UC.cur(cad.doc).a, Math.min(h, c.r), 0, -1))); });
  def('CENTERLINE', ['CL', 'DUONGTAM'], 'Đường tâm giữa hai cạnh thẳng', function* (cad) {
    const ok = (x, p) => { const g = angEdge(x, p); return !!g && !!g.seg; }, seg = (r) => { const x = picked(cad, r, ok), g = x && angEdge(x, r.pt); return g && g.seg; }; const r1 = yield ENT('Chọn cạnh thứ nhất:', pickIn(ok)); if (!r1) return; const r2 = yield ENT('Chọn cạnh thứ hai:', pickIn(ok)); if (!r2) return;
    const a = seg(r1), b = seg(r2), L = a && b ? lines(ask(4, ...xy(...a, ...b), 3.5), CENTER()) : []; if (!L.length) { cad.print('Không dựng được đường tâm từ hai cạnh này.', 'err'); return; } cad.commit('CENTERLINE', () => cad.doc.add(L[0]));
  });

  /* ================= SỬA ================= */
  def('ALIGN', ['AL', 'CANHHANG'], 'Dời, xoay, co giãn đối tượng theo các cặp điểm', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []); if (!ids.length) return; const s1 = yield P('Điểm nguồn thứ nhất:'); if (!isPt(s1)) return; const d1 = yield P('Điểm đích thứ nhất:', { base: s1 }); if (!isPt(d1)) return; let m = M.translate(d1.x - s1.x, d1.y - s1.y);
    const s2 = yield P('Điểm nguồn thứ hai (Enter = chỉ dời):'); if (isPt(s2)) { const d2 = yield P('Điểm đích thứ hai:', { base: s2 }); if (!isPt(d2)) return; const k = yield K('Co giãn đối tượng theo các điểm?', YN, { def: 'No' }); if (!k) return; const R = ask(1, ...xy(s1, d1, s2, d2), k === 'Yes' ? 1 : 0); if (!R.length) { cad.print('Hai điểm trùng nhau.', 'err'); return; } m = Array.from(R); }
    cad.commit('ALIGN', () => { for (const id of ids) E.transform(cad.doc.get(id), m); cad.doc.emit('change'); });
  });
  C.pathArray = function* (cad, ids) {
    const W = CAD.Along, r = yield ENT('Chọn đường dẫn:', { filter: (e) => W.TYPES.includes(e.type) && !ids.includes(e.id) }); if (!r) return; const Q = W.path(r.e); if (!Q || !(Q.L > 0)) return; const back = !Q.closed && W.atEnd(r.e, r.pt), pos = (s) => { const q = Q.at(back ? Q.L - s : s); return back ? { p: q.p, a: q.a + Math.PI } : q; };
    const md = yield K('Cách xếp', ['Divide', 'Measure'], { def: vars.apM || 'Divide' }); if (!md) return; vars.apM = md; let n, step; if (md === 'Divide') { n = yield N('Số phần tử (kể cả bản gốc)', { def: vars.arrN }); if (typeof n !== 'number' || n < 2) return; n = Math.round(n); step = Q.L / (Q.closed ? n : n - 1); } else { step = yield D('Khoảng cách dọc theo đường', { def: vars.apD || undefined }); if (typeof step !== 'number' || !(step > 0)) return; vars.apD = step; n = Math.floor(Q.L / step + 1e-9) + (Q.closed && Math.abs(Q.L / step - Math.round(Q.L / step)) < 1e-9 ? 0 : 1); }
    if (n > 10000) { cad.print('Quá nhiều phần tử.', 'err'); return; } if (n < 2) { cad.print('Đối tượng ngắn hơn độ dài đã cho.', 'err'); return; } const al = yield K('Xoay phần tử theo hướng của đường?', YN, { def: 'Yes' }); if (!al) return; const o = pos(0), d = cad.doc;
    cad.commit('ARRAYPATH', () => { for (let i = 1; i < n; i++) { const q = pos(Math.min(Q.L, i * step)), t = M.translate(q.p.x - o.p.x, q.p.y - o.p.y); copyEnts(d, ids, al === 'Yes' ? M.mul(M.rotate(q.p, q.a - o.a), t) : t); } d.emit('change'); }); say(cad, `Đã tạo ${n} phần tử dọc theo đường.`, 'ok');
  };
  def('ARRAYPATH', ['ARPA'], 'Mảng dọc theo đường dẫn', function* (cad) { const ids = editableIds(cad, (yield S()) || []); if (ids.length) yield* C.pathArray(cad, ids); });
  def('REVERSE', ['DAOCHIEU'], 'Đảo chiều đoạn thẳng, đa tuyến, spline', function* (cad) {
    const ids = editableIds(cad, (yield S()) || []).filter((id) => /^(line|pline|spline)$/.test(cad.doc.get(id).type)); if (!ids.length) { cad.print('Không có đối tượng nào đảo chiều được.', 'err'); return; }
    cad.commit('REVERSE', () => { for (const id of ids) { const e = cad.doc.get(id); if (e.type === 'line') [e.p1, e.p2] = [e.p2, e.p1]; else if (e.type === 'spline') CAD.Curves.reverseSpline(e); else CAD.Along.rev(e); } cad.doc.emit('change'); }); say(cad, `Đã đảo chiều ${ids.length} đối tượng.`, 'ok');
  });
  def('NCOPY', ['CHEPTRONGKHOI'], 'Chép đối tượng nằm trong khối, tham chiếu ngoài', function* (cad) {
    const ok = () => true, L = []; for (;;) { const r = yield ENT('Chọn đối tượng trong khối (Enter: xong):', { any: true, nest: ok, filter: (e) => e.type === 'insert' }); if (!r) break; const n = r.sub || (CAD.Blocks.nearChild(r.e, r.pt, cad.doc, ok) || {}).x; if (!n) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); continue; } const x = CAD.Curves.unaf(E.clone(n)); for (const k of ['id', 'bk', 'assoc', 'clipP', 'xd', 'xk']) delete x[k]; if (!x.layer || x.layer === '0') x.layer = r.e.layer; if (x.color === 'BYBLOCK') x.color = r.e.color; if (x.lt === 'BYBLOCK') x.lt = r.e.lt; L.push(x); say(cad, `Đã chọn ${L.length} đối tượng.`); }
    if (!L.length) return; const a = yield P('Chỉ định điểm gốc', { keywords: ['Inplace'], def: 'Inplace' }); if (a == null) return; let m = [1, 0, 0, 1, 0, 0]; if (isPt(a)) { const b = yield P('Chỉ định điểm thứ hai', { base: a, preview: (c) => L.map((e) => ghost(E.transform(E.clone(e), M.translate(c.x - a.x, c.y - a.y)))) }); if (!isPt(b)) return; m = M.translate(b.x - a.x, b.y - a.y); }
    cad.commit('NCOPY', () => { for (const e of L) cad.doc.add(E.transform(E.clone(e), m), true); cad.doc.emit('change'); });
  });
  def('CHSPACE', ['DOIKHONGGIAN'], 'Chuyển đối tượng giữa mô hình và tờ giấy, giữ nguyên chỗ nhìn thấy', function* (cad) {
    const d = cad.doc, Lo = d.curLayout(); if (!Lo) { cad.print('Lệnh này dùng trong layout.', 'err'); return; } const inV = d.activeVp(), ids = editableIds(cad, (yield S()) || []).filter((id) => !/^(vport|tblock)$/.test(d.get(id).type)); if (!ids.length) return; let v = inV;
    if (!v) { const V = Lo.ents.filter((e) => e.type === 'vport'); if (!V.length) { cad.print('Layout này chưa có khung nhìn.', 'err'); return; } if (V.length === 1) v = V[0]; else { const r = yield ENT('Chọn khung nhìn nhận đối tượng:', { filter: (e) => e.type === 'vport' }); if (!r) return; v = d.get(r.e.id); } }
    const f = (q) => (inV ? CAD.Layout.modelToPaper(v, q) : CAD.Layout.paperToModel(v, q)), o = f({ x: 0, y: 0 }), a = f({ x: 1, y: 0 }), b = f({ x: 0, y: 1 }), m = [a.x - o.x, a.y - o.y, b.x - o.x, b.y - o.y, o.x, o.y];
    cad.commit('CHSPACE', () => { const L = ids.map((id) => { const e = E.transform(E.clone(d.get(id)), m); delete e.id; delete e.assoc; return e; }), to = inV ? Lo.ents : d.model; d.remove(ids); for (const e of L) { e.id = d.nextId++; to.push(e); } d.rebuildIndex(); d.emit('change'); }); say(cad, `Đã chuyển ${ids.length} đối tượng sang ${inV ? CAD.t('tờ giấy') : CAD.t('mô hình')}, nhân tỉ lệ ${G.fmt(Math.hypot(m[0], m[1]), 6)}.`, 'ok');
  });
  def('XPLODE', ['XP'], 'Phá vỡ đối tượng, đặt thuộc tính cho các mảnh', function* (cad) {
    const d = cad.doc, ids = editableIds(cad, (yield S()) || []); if (!ids.length) return; const k = yield K('Thuộc tính của các mảnh', ['Color', 'LAyer', 'LType', 'LWeight', 'Inherit', 'Explode'], { def: 'Explode' }); if (!k) return; let f = null;
    if (k === 'Color') { const s = yield T('Màu (1–255, ByLayer, ByBlock):', { def: 'BYLAYER' }), u = U(s).trim(); if (!/^(BYLAYER|BYBLOCK|\d+)$/.test(u) || +u > 255 || +u === 0) { cad.print('Giá trị không hợp lệ.', 'err'); return; } f = (x) => { x.color = /^\d/.test(u) ? +u : u; }; }
    else if (k === 'LAyer') { const s = yield T('Tên layer:', { def: d.curLayer }), l = d.layer(String(s || '').trim()); if (!l) { cad.print(CAD.t(`Không có layer "${s}".`), 'err'); return; } f = (x) => { x.layer = l.name; }; }
    else if (k === 'LType') { const s = U(yield T('Kiểu đường:', { def: 'BYLAYER' })).trim(), q = /^BY(LAYER|BLOCK)$/.test(s) ? s : Object.keys(CAD.LINETYPES).find((x) => U(x) === s); if (!q) { say(cad, `Không có kiểu đường "${s}".`, 'err'); return; } f = (x) => { x.lt = q; }; }
    else if (k === 'LWeight') { const v = yield N('Bề dày nét mới, mm (-1 = ByLayer, -2 = ByBlock, -3 = mặc định)', { def: -1 }); if (![-1, -2, -3, ...CAD.LINEWEIGHTS].includes(v)) { cad.print('Giá trị không hợp lệ.', 'err'); return; } f = (x) => { x.lw = v; }; } else if (k === 'Inherit') f = (x, e) => Object.assign(x, propsOf(e));
    let n = 0; cad.commit('XPLODE', () => { for (const id of ids) { const e = d.get(id), L = E.explode(e, d); if (!L) continue; d.remove([id]); for (const x of L) { delete x.id; if (f) f(x, e); d.add(x, true); } CAD.Blocks.explodeCons(d, e, L); n++; } d.emit('change'); }); say(cad, `Đã phá vỡ ${n} đối tượng.`);
  });

  /* ================= KÍCH THƯỚC ================= */
  const CHAIN = /^(linear|aligned|angular)$/, isDim = (e) => e.type === 'dim' && CHAIN.test(e.dt), scaleOf = (d, e) => { const v = E.dimVars(e, E.dimSt(d, e)); return (v.dimscale || 1) * v.dimtxt; };
  /** Bước giữa các hàng kích thước: DIMDLI người dùng đặt, không thì 1,5 lần cao chữ (3,75 với chữ 2,5 như ISO-25) */
  const dli = (d, e) => { const v = E.dimVars(e, E.dimSt(d, e)); return vars.dimdli > 0 ? vars.dimdli * (v.dimscale || 1) : 1.5 * v.dimtxt * (v.dimscale || 1); };
  def('DIMDLI', [], 'Bước giữa các đường kích thước chung gốc (0 = 1,5 lần cao chữ)', function* (cad) { const v = yield N(`${CAD.t('Giá trị mới cho')} DIMDLI`, { def: vars.dimdli || 0 }); if (typeof v === 'number' && v >= 0) vars.dimdli = v; });
  // giữ JS: vài phép cộng vectơ cho một kích thước, phần còn lại là chép thuộc tính đối tượng
  /** Kích thước nối tiếp / chung gốc từ kích thước B (đầu đang dùng: k = 1, 2) tới điểm q */
  function nextDim(d, B, k, q, base, lev) {
    const o = Object.assign({ type: 'dim' }, propsOf(B), B.dst ? { dst: B.dst } : {}, B.ov ? { ov: JSON.parse(JSON.stringify(B.ov)) } : {});
    if (B.dt === 'angular') {
      const an = G.normAng(G.ang(B.c, q)), a0 = base ? (k === 1 ? B.a1 : B.a2) : k === 1 ? B.a1 : B.a2, ccw = k === 2 ? !base : base, r = B.r + (base ? lev * dli(d, B) : 0), q0 = (k === 1 ? B.q1 : B.q2) || G.polar(B.c, a0, B.r); // chạy tiếp ra xa kích thước trước (nối tiếp) hoặc cùng phía (chung gốc)
      return Object.assign(o, { dt: 'angular', c: G.copy(B.c), r, ...(ccw ? { a1: a0, a2: an, q1: G.copy(q0), q2: G.copy(q) } : { a1: an, a2: a0, q1: G.copy(q), q2: G.copy(q0) }) });
    }
    const u = E.dimDir(B), n = G.perp(u), p = B['p' + k], h = G.dot(G.sub(B.p3, p), n); return Object.assign(o, { dt: 'linear', rot: Math.atan2(u.y, u.x), p1: G.copy(p), p2: G.copy(q), p3: base ? G.add(B.p3, G.mul(n, (h < 0 ? -1 : 1) * lev * dli(d, B))) : G.copy(B.p3) });
  }
  const nearEnd = (B, q) => { const p = (k) => (B.dt === 'angular' ? G.polar(B.c, B['a' + k], B.r) : B['p' + k]), f = (k) => (B.dt === 'angular' ? G.dist(q, p(k)) : Math.abs(G.dot(G.sub(q, p(k)), E.dimDir(B)))); return f(1) < f(2) ? 1 : 2; };
  function* chain(cad, name, base) {
    const d = cad.doc; let B = null, k = base ? 1 : 2, lev = 0; const pick = function* () { const r = yield ENT(base ? 'Chọn kích thước gốc:' : 'Chọn kích thước cần nối tiếp:', { filter: isDim }); if (!r) return false; B = d.get(r.e.id); k = nearEnd(B, r.pt); lev = 0; return true; };
    const L = d.entities, last = cad.doc._lastDim && d.get(cad.doc._lastDim); if (last && isDim(last)) B = last; else for (let i = L.length; i-- && !B;) if (isDim(L[i])) { B = L[i]; break; } if (!B && !(yield* pick())) return; const made = [];
    for (;;) {
      const cur = B, kk = k, lv = lev + 1, q = yield P('Gốc đường gióng tiếp theo', { keywords: made.length ? ['Select', 'Undo'] : ['Select'], preview: (c) => [ghost(nextDim(d, cur, kk, c, base, lv))] }); if (q == null) return;
      if (q === 'Undo') { const m = made.pop(); cad.commit(name, () => d.remove([m.id])); [B, k, lev] = [d.get(m.B), m.k, m.lev]; if (!B) return; continue; } if (q === 'Select') { if (!(yield* pick())) return; continue; }
      const e = cad.commit(name, () => d.add(nextDim(d, B, k, q, base, lv))); made.push({ id: e.id, B: B.id, k, lev }); d._lastDim = e.id; if (base) lev++; else { k = e.dt === 'angular' ? (G.eq(e.q2, q) ? 2 : 1) : 2; B = e; }
    }
  }
  def('DIMCONTINUE', ['DCO', 'DIMCONT', 'NOITIEP'], 'Kích thước nối tiếp', function* (cad) { yield* chain(cad, 'DIMCONTINUE', false); });
  def('DIMBASELINE', ['DBA', 'DIMBASE', 'CHUNGGOC'], 'Kích thước chung gốc', function* (cad) { yield* chain(cad, 'DIMBASELINE', true); });
  def('DIMSPACE', ['GIANKT'], 'Giãn đều các đường kích thước song song', function* (cad) {
    const d = cad.doc, r = yield ENT('Chọn kích thước gốc:', { filter: isDim }); if (!r) return; const B = d.get(r.e.id), ang = B.dt === 'angular', u = ang ? null : E.dimDir(B), n = ang ? null : G.perp(u);
    const ids = editableIds(cad, (yield S('Chọn các kích thước cần giãn', { noPre: true })) || []).filter((id) => { const e = d.get(id); return id !== B.id && isDim(e) && (ang ? e.dt === 'angular' && G.dist(e.c, B.c) < 1e-6 * Math.max(1, B.r) : e.dt !== 'angular' && Math.abs(G.dot(E.dimDir(e), n)) < 1e-6); }); if (!ids.length) { cad.print('Không có kích thước nào song song với kích thước gốc.', 'err'); return; }
    const v = yield N('Khoảng cách (0 = thẳng hàng)', { keywords: ['Auto'], def: 'Auto' }); if (v == null) return; const s = v === 'Auto' ? 2 * scaleOf(d, B) : v; if (!(s >= 0)) return; const off = (e) => (ang ? e.r - B.r : G.dot(G.sub(e.p3, B.p3), n)), H = ids.map((id) => off(d.get(id))), R = Array.from(ask(6, s, ...H));
    cad.commit('DIMSPACE', () => ids.forEach((id, i) => { const e = d.get(id), k = R[i] - H[i]; if (Math.abs(k) < 1e-12) return; E.dimOwn(d, e); if (ang) { const r0 = e.r; e.r = Math.max(1e-9, e.r + k); if (e.tp) e.tp = G.add(e.c, G.mul(G.sub(e.tp, e.c), e.r / r0)); } else { const m = G.mul(n, k); e.p3 = G.add(e.p3, m); if (e.tp) e.tp = G.add(e.tp, m); } })); say(cad, `Đã giãn ${ids.length} kích thước.`, 'ok');
  });
  /** Kích thước ngang, đứng theo UCS: q nằm trên dưới → ngang, hai bên → đứng */
  const placeRot = (d, L, q) => { const u = UC.cur(d), a = UC.toL(u, q), b = L.map((p) => UC.toL(u, p)), x0 = Math.min(...b.map((p) => p.x)), x1 = Math.max(...b.map((p) => p.x)), y0 = Math.min(...b.map((p) => p.y)), y1 = Math.max(...b.map((p) => p.y)), side = Math.max(x0 - a.x, a.x - x1), up = Math.max(y0 - a.y, a.y - y1); return u.a + (side > up ? Math.PI / 2 : 0); };
  const lin = (d, p1, p2, p3, rot) => E.dimNew(d, { type: 'dim', dt: 'linear', p1: G.copy(p1), p2: G.copy(p2), p3: G.copy(p3), rot });
  def('QDIM', ['GHINHANH'], 'Ghi nhanh chuỗi kích thước cho nhiều đối tượng', function* (cad) {
    const d = cad.doc, ids = yield S('Chọn hình cần ghi kích thước'); if (!ids || !ids.length) return; const X = ids.map((id) => d.get(id)).filter(Boolean), Q = [], R = [];
    for (const e of X) { if (e.type === 'line') Q.push(e.p1, e.p2); else if (e.type === 'pline') Q.push(...e.pts); else if (e.type === 'circle' || e.type === 'arc') { Q.push(e.c); R.push(e); } else if (e.type === 'insert' || e.type === 'point') Q.push(e.p); else if (e.type === 'solid') Q.push(...e.pts); } if (Q.length < 2 && !R.length) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); return; }
    let mode = vars.qdim || 'Continuous'; const KW = ['Continuous', 'Baseline', 'Radius', 'Diameter'];
    // giữ JS: xếp vài chục điểm theo một trục rồi dựng đối tượng kích thước
    const make = (q) => {
      if (mode === 'Radius' || mode === 'Diameter') return R.map((e) => { const a = e.type === 'arc' ? e.a1 + G.sweep(e.a1, e.a2) / 2 : G.ang(e.c, q); return E.dimNew(d, { type: 'dim', dt: mode.toLowerCase(), c: G.copy(e.c), r: e.r, tp: G.polar(e.c, a, e.r + 2 * scaleOf(d, {})) }); });
      const rot = placeRot(d, Q, q), u = { x: Math.cos(rot), y: Math.sin(rot) }, n = G.perp(u), s = (p) => G.dot(p, u), h = (p) => Math.abs(G.dot(G.sub(q, p), n)), L = []; for (const p of Q.slice().sort((a, b) => s(a) - s(b) || h(a) - h(b))) { const z = L[L.length - 1]; if (!z || s(p) - s(z) > 1e-6) L.push(p); else if (h(p) < h(z)) L[L.length - 1] = p; }
      if (mode === 'Continuous') return L.slice(1).map((p, i) => lin(d, L[i], p, q, rot)); const sg = G.dot(G.sub(q, Q[0]), n) < 0 ? -1 : 1, st = dli(d, {}); return L.slice(1).map((p, i) => lin(d, L[0], p, G.add(q, G.mul(n, sg * i * st)), rot));
    };
    for (;;) { const q = yield P(CAD.t('Vị trí đường kích thước') + ` (${mode})`, { nofar: true, keywords: KW, preview: (c) => make(c).slice(0, 100).map((e) => ghost(e)) }); if (q == null) return; if (!isPt(q)) { mode = vars.qdim = q; continue; } const L = make(q); if (!L.length) { cad.print('Không có gì để ghi kích thước.', 'err'); return; } cad.commit('QDIM', () => { for (const e of L) d.add(e, true); d.emit('change'); }); say(cad, `Đã ghi ${L.length} kích thước.`, 'ok'); return; }
  });
  def('DIM', ['KICHTHUOC'], 'Ghi kích thước theo đối tượng được chọn', function* (cad) {
    const ok = (x, p) => !!angEdge(x, p), KW = { ANgular: 'DIMANGULAR', Baseline: 'DIMBASELINE', Continue: 'DIMCONTINUE', Distribute: 'DIMSPACE', aliGned: 'DIMALIGNED', Linear: 'DIMLINEAR', Radius: 'DIMRADIUS', Diameter: 'DIMDIAMETER' };
    for (;;) {
      const r = yield ENT('Chọn cạnh, cung, đường tròn hoặc loại kích thước (Enter để thoát)', Object.assign(pickIn(ok), { keywords: Object.keys(KW) })); if (!r) return; if (typeof r === 'string') { yield* COMMANDS[KW[r]].fn(cad); continue; }
      const x = picked(cad, r, ok), g = x && angEdge(x, r.pt); if (!g) { cad.print('Không chọn được đối tượng phù hợp.', 'err'); continue; } const O = {}, d = cad.doc, c = g.arc || g.circle;
      const make = c ? (q) => dimOpt({ type: 'dim', dt: g.arc ? 'radius' : 'diameter', c: G.copy(c.c), r: c.r, tp: G.copy(q) }, O) : (q) => { const [a, b] = g.seg, t = G.dot(G.sub(q, a), G.sub(b, a)) / (G.dist(a, b) ** 2 || 1); return dimOpt(t >= 0 && t <= 1 ? { type: 'dim', dt: 'aligned', p1: G.copy(a), p2: G.copy(b), p3: G.copy(q) } : { type: 'dim', dt: 'linear', p1: G.copy(a), p2: G.copy(b), p3: G.copy(q), rot: placeRot(d, [a, b], q) }, O); }; // vuông góc với cạnh: thẳng hàng; ra ngoài hai đầu: ngang, đứng
      const q = yield* dimSpot('Vị trí đường kích thước', make, O); if (!isPt(q)) continue; const e = make(q); cad.commit('DIM', () => d.add(e)); if (isDim(e)) d._lastDim = e.id;
    }
  });
})(globalThis.CAD = globalThis.CAD || {});
