/* CADIQQ - Sửa bảng ACAD_TABLE, tạo bảng mới, cập nhật trường (FIELD).
   Phép tính (sửa hàng, cột, ô ở cả hai dạng dữ liệu; chia ô; nét kẻ; công thức, định dạng trường) nằm ở Rust: rust/dwgread/src/tbe.rs, fle.rs.
   Phần ở đây viết bằng JS vì phải dùng bộ đo chữ (js/mtext.js), sửa đối tượng của bản vẽ và khối *T. Dữ liệu của bảng: xem đầu js/tbl.js. */
(function (CAD) {
  'use strict';
  const G = CAD.G, T = CAD.Tbl, U = T.U, RS = '\x1e', US = '\x1f', GS = '\x1d';
  const enc = (g) => { const o = []; for (let i = 0; i < g.length; i += 2) o.push(g[i], (typeof g[i + 1] === 'number' ? '#' : '$') + String(g[i + 1]).replace(/[\x1d-\x1f]/g, ' ')); return o.join(US); };
  const val = (v) => String(v == null ? '' : v).replace(/[\x1d-\x1f]/g, ' ');
  const isObj = (h) => typeof h === 'string' && h.startsWith('f:');
  /** Cặp mã của kiểu bảng */
  const styleOf = (doc, s) => { const L = (doc.keep && doc.keep.tbs) || [], n = U(String(s || '').slice(2)); const q = L.find((x) => U(x.n) === n) || L.find((x) => U(x.n) === 'STANDARD') || L[0]; return q ? q.o : T.std(); };
  /** Gọi Rust: ops = [[lệnh, tham số…]]; null khi không làm được */
  const call = (doc, tb, ops, need, tight, st) => {
    const s = CAD.DWGRS && CAD.DWGRS.table([ops.map((a) => a.map(val).join(US)).join(GS), enc(tb.o || []), enc(tb.c || []), enc(st || styleOf(doc, tb.s)), (need || []).join(US), (tight || []).join(US)].join(RS), 0);
    return s ? JSON.parse(s) : null;
  };
  const color = (c) => { const a = Array.isArray(c) ? c : [c]; return a.length > 1 ? '#' + (a[1] & 0xffffff).toString(16).padStart(6, '0') : a[0] === 0 ? 'BYBLOCK' : a[0] === 256 ? 'BYLAYER' : a[0]; };
  const base = (c) => ({ layer: '0', color: color(c), lt: 'BYLAYER', lw: -1, tr: 'BYBLOCK' });
  const quarter = (a) => { const q = Math.round((a || 0) / (Math.PI / 2)); return Math.abs((a || 0) - q * Math.PI / 2) < 1e-6 ? ((q % 4) + 4) % 4 : -1; };
  /** Chữ của một ô (đối tượng MTEXT trong khối *T); null: ô trống */
  function textEnt(doc, q, J, F) {
    const f = q.f ? F && F[q.f.slice(2)] : null, s = f ? CAD.Field.show(f) : q.t || ''; if (!s) return null;
    const rot = q.rot || 0, k = quarter(rot), side = k === 1 || k === 3, W = (side ? q.y[0] - q.y[1] : q.x[1] - q.x[0]) - 2 * (side ? J.mv : J.mh);
    const hx = (q.al - 1) % 3, vy = Math.floor((q.al - 1) / 3), x = [q.x[0] + J.mh, (q.x[0] + q.x[1]) / 2, q.x[1] - J.mh][hx], y = [q.y[0] - J.mv, (q.y[0] + q.y[1]) / 2, q.y[1] + J.mv][vy];
    const [ha, vt] = k === 1 ? [2 - vy, hx] : k === 2 ? [2 - hx, 2 - vy] : k === 3 ? [vy, 2 - hx] : [hx, vy]; // góc của chữ nằm ở góc ô tương ứng khi chữ xoay 90, 180, 270 độ
    const e = Object.assign(base(q.tc), { type: 'text', p: { x, y }, h: q.ht, rot, text: CAD.DXF.mtextPlain(s), va: 3 - vt, mt: { s, w: Math.max(W, 0), h: q.ht, dir: 5 } }); if (ha) e.ha = ha;
    if (/^s:/.test(q.sty) && U(q.sty.slice(2)) !== 'STANDARD') e.style = q.sty.slice(2); const S = (doc.syms && doc.syms.ts || []).find((x) => U(x.n) === U(e.style || 'STANDARD')) || {}, lead = /^\{?\\W([\d.]+)x?;/i.exec(s), wf = lead && +lead[1] > 0 ? +lead[1] : S.wf > 0 ? S.wf : 1;
    if (Math.abs(wf - 1) > 1e-9) e.wf = wf; if (+S.ob) e.ob = +S.ob; if (f) e.fld = { t: T.textOf(e), f }; return e;
  }
  /** Chiều cao cả khung chữ: mỗi dòng 4/3 cỡ chữ, dòng sau cách dòng trước 5/3 */
  const tall = (e0, doc) => { const e = Object.assign({}, e0, { mt: Object.assign({}, e0.mt, { w: e0.mt.w * (1 - 1e-5) }) }), R = CAD.MText.of(e, doc); // chữ rộng đúng bằng ô: AutoCAD tính là phải xuống dòng
    if (R && R.full > 0) return R.full; const n = R ? R.n : e.text.split('\n').length; return e.h * (4 / 3 + (n - 1) * 5 / 3); };
  /** Khối nằm trong ô: đặt tâm khung bao theo căn lề */
  function blockEnt(doc, q, J, keep) {
    const n = String(q.b).slice(2), b = doc.blocks[U(n)]; if (!b) return null; const e = Object.assign(base(0), { type: 'insert', name: b.name || n, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: q.rot || 0 }); if (q.att.length) { e.atts = {}; for (const [a, t] of q.att) e.atts[a.replace(/^a:/, '')] = t; }
    const B0 = CAD.E.bbox(e, doc), W = q.x[1] - q.x[0] - 2 * J.mh, H = q.y[0] - q.y[1] - 2 * J.mv; if (!B0 || !(B0.maxx >= B0.minx)) return e; const w = B0.maxx - B0.minx, h = B0.maxy - B0.miny;
    const k = q.fit && !(keep && q.sc > 0) ? Math.min(w > 0 ? W / w : Infinity, h > 0 ? H / h : Infinity) : q.sc; e.sx = e.sy = k > 0 && isFinite(k) ? k : 1; const s = e.sx, hx = (q.al - 1) % 3, vy = Math.floor((q.al - 1) / 3);
    const x = [q.x[0] + J.mh, (q.x[0] + q.x[1] - w * s) / 2, q.x[1] - J.mh - w * s][hx], y = [q.y[0] - J.mv - h * s, (q.y[0] + q.y[1] - h * s) / 2, q.y[1] + J.mv][vy]; e.p = { x: x - B0.minx * s, y: y - B0.miny * s }; return e;
  }
  /** Các đối tượng của khối *T từ bảng đã dàn */
  function draw(doc, J, F, old) {
    const at = (q) => JSON.stringify([q.b, q.rot, +(q.x[1] - q.x[0]).toPrecision(9), +(q.y[0] - q.y[1]).toPrecision(9)]), K = new Set(old ? old.cells.filter((q) => q.b).map(at) : []), L = []; for (const [x0, y0, x1, y1, c] of J.bg) L.push(Object.assign(base(c), { type: 'solid', pts: [{ x: x0, y: y1 }, { x: x0, y: y0 }, { x: x1, y: y1 }, { x: x1, y: y0 }] }));
    for (const q of J.cells) { const e = q.b ? blockEnt(doc, q, J, K.has(at(q))) : textEnt(doc, q, J, F); if (e) L.push(e); }
    for (const [x1, y1, x2, y2, w, c] of J.ln) L.push(Object.assign(base(c), { lw: w >= 0 ? w / 100 : -1, type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } })); return L;
  }
  const sig = (q, F, J) => JSON.stringify([J.mh, J.mv, q.b || 0, q.f ? CAD.Field.show((F || {})[q.f.slice(2)] || { g: [] }) : q.t, +(q.x[1] - q.x[0]).toPrecision(9), q.ht, q.sty, q.rot, q.h]);
  /** Chiều cao cần cho từng ô */
  const need1 = (doc, J, q, F) => { if (quarter(q.rot) !== 0) return 0; if (q.b) { if (q.fit) return 0; const e = blockEnt(doc, q, J), b = e && CAD.E.bbox(e, doc); return b ? b.maxy - b.miny + 2 * J.mv : 0; } const e = textEnt(doc, q, J, F); return e ? tall(e, doc) + 2 * J.mv : 0; };
  /** Sửa và dàn lại: { tb, ents, J } hoặc null. Hàng chỉ cao thêm khi ô vừa đổi cần; hàng đang vừa khít chữ thì co theo.
   *  was: { tb, st } bảng và kiểu bảng trước khi đổi (khi đổi kiểu bảng) */
  function work(doc, tb, ops, was) {
    const fresh = ops[0] && ops[0][0] === 'new', J0 = fresh ? null : was ? call(doc, was.tb, [], null, null, was.st) : call(doc, tb, []), F = tb.f || {}; if (!J0 && !fresh) return null; const J1 = call(doc, tb, ops); if (!J1) return null;
    const old = new Set(J0 ? J0.cells.map((q) => sig(q, F, J0)) : []), need = [], tight = []; let hit = new Set(); for (const q of J1.cells) if (!old.has(sig(q, F, J1))) { need.push(q.r, q.h, need1(doc, J1, q, F)); if (q.h === 1) hit.add(q.r); }
    if (J0 && J0.rows.length === J1.rows.length) for (const r of hit) { let m = 0; for (const q of J0.cells) if (q.r === r && q.h === 1) m = Math.max(m, need1(doc, J0, q, F)); if (m > 0 && Math.abs(m - J0.rows[r]) < 1e-6 * m && Math.abs(J1.rows[r] - J0.rows[r]) < 1e-9 * m) { tight.push(r); for (const q of J1.cells) if (q.r === r && q.h === 1) need.push(r, 1, need1(doc, J1, q, F)); } }
    const J = need.length ? call(doc, tb, ops, need, tight) : J1; if (!J) return null; const n = { s: tb.s, o: J.o }; if (J.c) n.c = J.c; if (tb.f) { const f = {}, F = CAD.Field.shift(tb.f, ops); for (const g of [J.o, J.c || []]) for (let i = 1; i < g.length; i += 2) if (isObj(g[i]) && F[g[i].slice(2)]) f[g[i].slice(2)] = F[g[i].slice(2)]; if (Object.keys(f).length) n.f = f; }
    return { tb: n, ents: draw(doc, J, n.f, J0), J };
  }
  const freeName = (doc) => { let n = 1; while (doc.blocks['*T' + n]) n++; return '*T' + n; };
  const users = (doc, n) => { let k = 0; const go = (L) => { for (const e of L || []) if (e.type === 'insert' && U(e.name) === n) k++; }; go(doc.model); for (const L of doc.layouts) go(L.ents); for (const b of Object.values(doc.blocks)) go(b.ents); return k; };
  const set = (doc, e, R) => {
    let n = U(e.name); const b0 = doc.blocks[n]; if (!/^\*T\d/.test(n) || users(doc, n) > 1) n = freeName(doc); if (doc.touch) doc.touch(e);
    const b = { name: n, base: { x: 0, y: 0 }, ents: R.ents }; if (b0 && b0.units != null) b.units = b0.units; doc.blocks[n] = b; doc.blockVer = (doc.blockVer || 0) + 1; e.name = n; R.tb.sg = CAD.Blocks.geomSig(b); e.tb = R.tb; return e;
  };
  const TE = {
    call, work, draw, styleOf,
    is: (e, doc) => !!(e && e.type === 'insert' && e.tb && T.intact(e, doc)),
    /** Trạng thái bảng: { cells: [{ r, c, h, w, x, y, t | f | b, al, ht… }], cols, rows, k } */
    get: (doc, e) => call(doc, e.tb, []),
    /** Đặt dữ liệu, khối mới cho bảng (gọi trong commit); công thức tính lại */
    apply(doc, e, R) { return set(doc, e, TE.solve(doc, R)); },
    /** Tính lại công thức của bảng vừa sửa */
    solve(doc, R) { const q = CAD.Field.calc(doc, R.tb, { only: 'AcExpr' }); return (q && work(doc, Object.assign({}, R.tb, { f: Object.assign({}, R.tb.f, q.f) }), q.ops)) || R; },
    /** Sửa bảng theo danh sách lệnh (gọi trong commit); false khi không làm được */
    edit(doc, e, ops, f) { const tb = f ? Object.assign({}, e.tb, { f: Object.assign({}, e.tb.f, f) }) : e.tb, R = work(doc, tb, ops); if (!R) return false; TE.apply(doc, e, R); return true; },
    /** Bảng mới, chưa thêm vào bản vẽ. o: { style, rows (hàng dữ liệu), cols, w, lines, title, head, h (cỡ chữ), data: [[chữ…]…] } */
    make(doc, p, o, rot) {
      const s = 't:' + (o.style || TE.defStyle(doc)), st = styleOf(doc, s), hd = st[st.indexOf(140) + 1], ti = o.title !== false, he = o.head !== false, nr = o.rows + ti + he, ops = [['new', nr, o.cols, o.w, o.lines || 1, +ti, +he, o.h > 0 ? o.h / hd : 1]];
      (o.ws || []).forEach((w, i) => ops.push(['colw', i, i, w])); (o.data || []).forEach((R, r) => R.forEach((t, c) => { if (t !== '' && t != null && r < nr && c < o.cols) ops.push(['set', r, c, t]); }));
      const R = work(doc, { s }, ops); if (!R) return null; return { e: { type: 'insert', name: '', p: G.copy(p), sx: 1, sy: 1, rot: rot || 0, tb: R.tb }, R };
    },
    /** Thêm bảng vào bản vẽ (gọi trong commit) */
    add(doc, p, o, rot) {
      const q = TE.make(doc, p, o, rot); if (!q) return null; if (!((doc.keep && doc.keep.tbs) || []).some((x) => 'T:' + U(x.n) === U(q.R.tb.s))) doc.keep = Object.assign({}, doc.keep, { tbs: [...((doc.keep && doc.keep.tbs) || []), { n: 'Standard', o: T.std() }] });
      q.e.name = freeName(doc); TE.apply(doc, q.e, q.R); return doc.add(q.e);
    },
    /** Bề rộng cột gợi ý: 12 lần cỡ chữ */
    defWidth(doc, s, h) { const st = styleOf(doc, 't:' + s); return +((h > 0 ? h : st[st.indexOf(140) + 1]) * 12).toPrecision(3); },
    defStyle(doc) { const L = (doc.keep && doc.keep.tbs) || [], c = doc.keep && doc.keep.ctbs; return ((c && L.find((x) => U(x.n) === U(c))) || L.find((x) => U(x.n) === 'STANDARD') || L[0] || { n: 'Standard' }).n; },
    styles(doc) { const L = ((doc.keep && doc.keep.tbs) || []).map((x) => x.n); return L.length ? L : ['Standard']; },
    /* ---------- Kiểu bảng (TABLESTYLE) ---------- */
    /** Sửa kiểu bảng q = { n, o, m? }: trả về { o, m?, up, mh, mv, d, k: [dữ liệu, tiêu đề, đầu cột] } hoặc null */
    style(q, ops) { const s = CAD.DWGRS && CAD.DWGRS.table([(ops || []).map((a) => a.map(val).join(US)).join(GS), enc(q.o || []), enc(q.m || [])].join(RS), 2); return s ? JSON.parse(s) : null; },
    /** Bản sao các kiểu bảng của bản vẽ; from: tên đang dùng trong bản vẽ */
    list(doc) { const L = (doc.keep && doc.keep.tbs) || []; return (L.length ? L : [{ n: 'Standard', o: T.std() }]).map((q) => Object.assign(JSON.parse(JSON.stringify(q)), { from: q.n })); },
    /** Mọi bảng dùng kiểu n: [đối tượng, nằm trong khối] */
    using(doc, n) { const k = 'T:' + U(n), L = [], go = (A, b) => { for (const e of A || []) if (e.tb && U(e.tb.s) === k) L.push([e, b]); }; go(doc.model, false); for (const l of doc.layouts) go(l.ents, false); for (const b of Object.values(doc.blocks)) go(b.ents, true); return L; },
    /** Gắn bảng vào kiểu n rồi dàn lại (gọi trong commit). st: cặp mã của kiểu cũ */
    restyle(doc, e, n, st) {
      const t = 't:' + n, sw = (g) => g.map((v, i) => (i % 2 && g[i - 1] >= 320 && g[i - 1] < 370 && typeof v === 'string' && v.startsWith('t:') ? t : v)), was = { tb: e.tb, st: st || styleOf(doc, e.tb.s) }, tb = Object.assign({}, e.tb, { s: t, o: sw(e.tb.o) }); if (e.tb.c) tb.c = sw(e.tb.c);
      const R = TE.is(e, doc) ? work(doc, tb, [], was) : null; if (R) set(doc, e, R); else { if (doc.touch) doc.touch(e); e.tb = tb; } return !!R;
    },
    /** Lưu danh sách kiểu bảng (gọi trong commit), dàn lại các bảng dùng kiểu đã đổi; trả về số bảng đã dàn lại */
    saveStyles(doc, L, cur) {
      const key = (q) => JSON.stringify([q.o, q.m || 0]), old = TE.list(doc), todo = []; let n = 0, inB = false;
      for (const q of old) { const x = L.find((y) => y.from === q.n); if (x && (x.n !== q.n || key(x) !== key(q))) for (const [e, b] of TE.using(doc, q.n)) todo.push([e, x.n, q.o, b]); }
      doc.keep = Object.assign({}, doc.keep, { tbs: L.map((q) => (q.m ? { n: q.n, o: q.o, m: q.m } : { n: q.n, o: q.o })) }); if (cur && L.some((q) => q.n === cur)) doc.keep.ctbs = cur;
      for (const [e, to, st, b] of todo) { if (TE.restyle(doc, e, to, st)) n++; if (b) inB = true; } if (inB) doc.blockVer = (doc.blockVer || 0) + 1; return n;
    },
    /** Lệnh kẻ viền cho vùng ô. how: all, out, in, t, b, l, r; lw: 1/100 mm, '' giữ nguyên, 'x' theo kiểu bảng; hide: '' | 0 | 1; col: '' | số màu | [số màu, màu thật] */
    edgeOp(k, how, lw, hide, col) { const c = Array.isArray(col) ? col : [col == null ? '' : col, '']; return ['edge', ...k, { all: 'tblrhv', out: 'tblr', in: 'hv' }[how] || how, lw, hide, c[0], c[1]]; },
    LWS: [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211],
    /** Ô chứa điểm p (toạ độ bản vẽ) */
    at(doc, e, p) { const J = TE.get(doc, e), q = J && CAD.M.apply(CAD.Blocks.minv(CAD.Blocks.insMatrix(e, doc.blocks[U(e.name)])), p); return (q && J.cells.find((c) => q.x >= c.x[0] && q.x <= c.x[1] && q.y <= c.y[0] && q.y >= c.y[1])) || null; },
    /** Chữ của ô để sửa: xuống dòng \n; chữ có định dạng riêng giữ nguyên mã MTEXT (raw) */
    textOf(q, F) { if (q.f) { const f = (F || {})[q.f.slice(2)]; return { t: f ? CAD.Field.source(f) : '', fld: true }; } const s = q.t || '', p = s.replace(/\\P/g, '\n'); return /[\\{}]/.test(p) ? { t: s, raw: true } : { t: p }; },
    /** Chữ người dùng gõ → mã MTEXT */
    toCode: (t, raw) => (raw ? String(t).replace(/\r?\n/g, '\\P') : String(t).replace(/\r/g, '').replace(/[\\{}]/g, '\\$&').replace(/\n/g, '\\P')),
    /** Lệnh đặt nội dung ô; '=…' là công thức. Trả về { op, f } */
    setOp(doc, e, r, c, t, raw) {
      const m = /^=\s*(\S.*)$/.exec(t); if (!m) return { op: ['set', r, c, TE.toCode(t, raw)] };
      const F = (e.tb && e.tb.f) || {}; let n = 1; while (F['Q' + n]) n++; return { op: ['fld', r, c, 'f:Q' + n], f: { ['Q' + n]: CAD.Field.expr(m[1]) } };
    },
  };
  CAD.TblEdit = TE;
})(globalThis.CAD = globalThis.CAD || {});
