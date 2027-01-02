/* CADIQQ - Trường tự động (FIELD): chữ hiện ra, cập nhật giá trị (UPDATEFIELD), công thức trong ô của bảng.
   Tính công thức, định dạng số, ngày, chữ: Rust (rust/dwgread/src/fle.rs). Phần ở đây viết bằng JS vì chỉ lấy giá trị từ bản vẽ (tên tệp, thuộc tính tệp, đối tượng) và gắn chữ mới vào đối tượng.
   Trường = { g: [mã, giá trị…], k?: [trường con] } (js/tbl.js). Không hiểu loại trường, định dạng thì giữ nguyên. */
(function (CAD) {
  'use strict';
  const T = CAD.Tbl, U = T.U, RS = '\x1e', US = '\x1f';
  const at = (g, c, i = 0) => { for (; i < g.length; i += 2) if (g[i] === c) return i; return -1; };
  const kind = (f) => { const i = at(f.g, 1); return i < 0 ? '' : String(f.g[i + 1]); }, code = (f) => { const i = at(f.g, 2); return i < 0 ? '' : String(f.g[i + 1]); };
  const rust = (...a) => (CAD.DWGRS && CAD.DWGRS.table(a.map((x) => String(x == null ? '' : x).replace(/\x1e/g, ' ')).join(RS), 1)) || '';
  const sum = (s) => { let n = 0; for (let i = 0; i < s.length; i++) n += s.charCodeAt(i) * (i + 1); return n; }; // dấu kiểm của AutoCAD: tổng mã ký tự nhân vị trí
  const esc = (s) => String(s).replace(/[\\{}]/g, '\\$&');
  /** Chữ (mã MTEXT) của trường theo giá trị đang lưu; raw: chữ thường của TEXT. Giá trị của biến (đường dẫn…) là chữ thường nên dấu \ phải viết gấp đôi; dấu { } thì AutoCAD để nguyên nên thành dấu nhóm */
  const show = (f, raw) => { if (kind(f) === '_text') return code(f).replace(/%<\\_FldIdx (\d+)>%/g, (m, i) => (f.k && f.k[+i] ? show(f.k[+i], raw) : '####')); const i = at(f.g, 301), s = i < 0 ? '' : String(f.g[i + 1]); return raw || (kind(f) !== 'AcVar' && kind(f) !== 'AcSm') ? s : s.replace(/\\/g, '\\\\'); };
  const fmtOf = (c) => { const m = /\\f\s*"([^"]*)"\s*$/.exec(c); return m ? [c.slice(0, m.index).trim(), m[1]] : [c.trim(), '']; };
  /** Trường với giá trị mới: v = [loại, mã, giá trị…], t: chữ hiện ra */
  const put = (f, v, t, fmt) => {
    const g = f.g, a = at(g, 7), b = at(g, 304, a), c = at(g, 301, b), o = g.slice(0, a + 2); for (let i = 0; i < o.length; i += 2) { if (o[i] === 94) o[i + 1] = 59; else if (o[i] === 95) o[i + 1] = 2; else if (o[i] === 96) o[i + 1] = 0; else if (o[i] === 300) o[i + 1] = ''; }
    o.push(93, 4, 90, ...v, 94, 0, 300, fmt, 302, t, 304, 'ACVALUE_END', 301, t, 98, t.length, ...g.slice(at(g, 98, c) + 2)); return Object.assign({}, f, { g: o });
  };
  const bad = (f) => { const g = f.g, a = at(g, 7), o = g.slice(); for (let i = 0; i < a; i += 2) if (o[i] === 95) o[i + 1] = 16; const c = at(o, 301, a); o[c + 1] = '####'; o[at(o, 98, c) + 1] = 4; const v = at(o, 302, a); if (v > 0 && v < c) o[v + 1] = '####'; return Object.assign({}, f, { g: o }); };
  const le = (v) => { const s = (v & 0xffff).toString(16).padStart(4, '0').toUpperCase(); return s.slice(2) + s.slice(0, 2); };
  const hexDate = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDay(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), 0].map(le).join('');
  const jd = (x) => new Date(Math.round((x - 2440587.5) * 864e5));
  const hv = (doc, n) => { const q = ((doc.keep && doc.keep.hv) || []).find((x) => x[0] === n); return q ? q[2] : undefined; };
  const NONE = ['s', '']; // thuộc tính tệp để trống: AutoCAD hiện ----
  /** Giá trị của biến: [loại, giá trị] hoặc null (không biết, giữ nguyên) */
  function variable(doc, name) {
    const I = (doc.keep && doc.keep.info) || {}, n = U(name), s = (x) => (x == null ? null : ['s', String(x)]);
    if (/^CUSTOMDP\./.test(n)) { const q = (I.cust || []).find((x) => 'CUSTOMDP.' + U(x[0]) === n); return q ? s(q[1]) || NONE : null; }
    switch (n) {
      case 'FILENAME': return doc.filePath || doc.fileName ? s(doc.filePath || doc.fileName) : NONE; case 'DWGNAME': return doc.fileName ? s(doc.fileName) : null;
      case 'TITLE': case 'SUBJECT': case 'AUTHOR': case 'KEYWORDS': case 'COMMENTS': return s(I[n.toLowerCase()] || null) || NONE; case 'REVISIONNUMBER': return s(I.rev || null) || NONE; case 'HYPERLINKBASE': return s(I.link || null) || NONE;
      case 'DATE': return ['d', CAD.Field.now()]; case 'CREATEDATE': { const t = +hv(doc, 'TDUCREATE'); return ['d', t > 0 ? jd(t) : CAD.Field.now()]; }
      case 'CTAB': return s(doc.space === 'MODEL' ? 'Model' : doc.space); case 'CLAYER': return s(doc.curLayer); case 'LTSCALE': return doc.ltscale > 0 ? ['n', doc.ltscale] : null; default: return null;
    }
  }
  /** Đặc tính của đối tượng */
  function prop(doc, e, name) {
    const E = CAD.E, n = U(name), s = (x) => ['s', String(x)], v = (x) => (typeof x === 'number' && isFinite(x) ? ['n', x] : null);
    switch (n) {
      case 'AREA': return v(E.areaClosed(e)); case 'LENGTH': case 'PERIMETER': case 'CIRCUMFERENCE': case 'ARCLENGTH': return v(E.length(e)); case 'RADIUS': return v(e.r); case 'DIAMETER': return v(e.r * 2);
      case 'LAYER': return s(e.layer || '0'); case 'LINETYPE': return s(e.lt === 'BYLAYER' || e.lt == null ? 'ByLayer' : e.lt === 'BYBLOCK' ? 'ByBlock' : e.lt); case 'TEXTSTRING': return e.type === 'text' ? s((e.mt && e.mt.s) || e.text) : null; case 'HEIGHT': return e.type === 'text' ? v(e.h) : null;
      case 'NAME': case 'EFFECTIVENAME': return e.type === 'insert' ? s(e.name) : null; default: return null;
    }
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** Tính lại một trường. cx: { cells?: [hàng, cột, chữ…] của bảng chứa nó, n: đếm trường không tính được }. Trả về trường mới (chính nó nếu không đổi) */
  function evaluate(doc, f, cx) {
    const c0 = code(f), ty = kind(f); if (cx.only && ty !== '_text' && ty !== cx.only) return f; const lu = hv(doc, 'LUNITS') || 2, pr = hv(doc, 'LUPREC'), P = pr == null ? 4 : pr; const k = (f.k || []).map((q) => evaluate(doc, q, cx)), kids = k.some((q, i) => q !== f.k[i]); const f1 = kids ? Object.assign({}, f, { k }) : f;
    if (ty === '_text') {
      if (!kids) return f; const g = f1.g.slice(), i = g.indexOf('ACFD_FIELDTEXT_CHECKSUM'); if (i > 0) { const a = at(g, 90, i + 1); if (a > 0 && g[a + 1] === 2 && g[a + 2] === 140) g[a + 3] = sum(show(f1)); } return Object.assign({}, f1, { g });
    }
    const [c, fmt] = fmtOf(c0), fail = () => { cx.n = (cx.n || 0) + 1; return f1; }; if (/\\href\s/.test(c0)) return f1; let v = null, m;
    if (ty === 'AcVar') { m = /^\\AcVar(?:\.\S+)?\s+(\S.*)$/.exec(c); v = m && variable(doc, m[1]); }
    else if (ty === 'AcObjProp') {
      m = /^\\AcObjProp(?:\.\S+)?\s+Object\(%<\\_ObjIdx (\d+)>%(?:,\s*\d+)?\)\.(\w+)$/.exec(c); const H = []; for (let i = at(f.g, 97) + 2; f.g[i] === 331; i += 2) H.push(f.g[i + 1]);
      const h = m && H[+m[1]], X = h && ((doc.keep && doc.keep.xh) || {})[String(h).slice(2)], e = X && X[0] === 'e' ? doc.get(X[1]) : null; if (m && h && !e) { cx.n = (cx.n || 0) + 1; return bad(f1); } v = e && prop(doc, e, m[2]);
    } else if (ty === 'AcExpr') {
      let s = c.replace(/^\\AcExpr(?:\.\S+)?\s*/, '').replace(/%<\\_FldIdx (\d+)>%/g, (q, i) => `(${k[+i] ? CAD.DXF.mtextPlain(show(k[+i])) : '?'})`); const r = rust('x', s, fmt, lu, P, (cx.cells || []).join(US));
      if (r === '!') { cx.n = (cx.n || 0) + 1; return bad(f1); } if (!r) return fail(); const [t, x] = r.slice(1).split(RS), q = put(f1, [2, 140, +x], t, fmt); return same(q, f) ? f : q;
    }
    if (!v) return fail(); let t, q; if (v === NONE) { q = put(f1, [4, 1, ''], '----', fmt); return same(q, f) ? f : q; }
    if (v[0] === 'n') { t = rust('n', v[1], fmt, lu, P); q = [2, 140, v[1]]; } else if (v[0] === 's') { t = rust('s', v[1], fmt); q = [4, 1, v[1]]; } else { const d = v[1]; t = rust('d', [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getDay()].join(), fmt); q = [8, 92, 16, 310, hexDate(d)]; }
    if (!t) return fail(); const r = put(f1, q, t.slice(1), fmt); return same(r, f) ? f : r;
  }
  /** Mọi công thức trong bảng, ô này dùng kết quả ô kia: lặp đến khi không đổi */
  function calc(doc, tb, cx) {
    const TE = CAD.TblEdit; if (!tb.f) return null; const F = Object.assign({}, tb.f), J = TE.get(doc, { tb }); if (!J) return null; const L = J.cells.filter((q) => q.f && F[q.f.slice(2)]), old = Object.assign({}, F); let n = 0;
    for (let i = 0; i <= L.length; i++) {
      const cells = []; for (const q of J.cells) if (!q.b) cells.push(q.r, q.c, CAD.DXF.mtextPlain(q.f ? (F[q.f.slice(2)] ? show(F[q.f.slice(2)]) : '') : q.t || '').replace(/[\x1d-\x1f]/g, ' ')); let ch = false; n = 0;
      for (const q of L) { const h = q.f.slice(2), x = { cells, only: cx.only }, r = evaluate(doc, F[h], x); n += x.n || 0; if (r !== F[h]) { if (show(r) !== show(F[h])) ch = true; F[h] = r; } } if (!ch) break;
    }
    cx.n = (cx.n || 0) + n; const ids = Object.keys(F).filter((h) => F[h] !== old[h]); if (!ids.length) return null; const ops = [], f = {};
    for (const q of L) if (F[q.f.slice(2)] !== old[q.f.slice(2)]) { const h = q.f.slice(2); f[h] = F[h]; ops.push(['fld', q.r, q.c, q.f]); } return ops.length ? { ops, f } : null;
  }
  const table = (doc, e, cx) => { const q = e.tb.f && CAD.TblEdit.is(e, doc) ? calc(doc, e.tb, cx) : null; return !!q && CAD.TblEdit.edit(doc, e, q.ops, q.f); };
  const sub = (n, v) => [6, n, ...v, 94, 0, 300, '', 302, '', 304, 'ACVALUE_END'];
  /** Trường chưa tính. H: đối tượng trỏ tới */
  const blank = (ty, c, fmt, H, ev, tail) => ({ g: [100, 'AcDbField', 1, ty, 2, c + (fmt ? ` \\f "${fmt}"` : ''), 90, 0, 97, H.length, ...H.flatMap((h) => [331, h]), 91, ev, 92, 0, 94, 59, 95, 2, 96, 0, 300, '', 7, 'ACFD_FIELD_VALUE', 93, 4, 90, 4, 1, '', 94, 0, 300, fmt || '', 302, '####', 304, 'ACVALUE_END', 301, '####', 98, 4, ...tail] });
  const raw = (doc, o) => (o.k === 'prop' ? CAD.Field.newProp(doc, o.id, o.name, o.fmt) : o.k === 'expr' ? CAD.Field.expr(String(o.s || '0'), o.fmt) : CAD.Field.newVar(o.name, o.fmt));
  CAD.Field = {
    show, kind, code, sum, evaluate, table, calc, now: () => new Date(),
    /** Chữ để sửa trong ô: công thức hiện dạng =…, trường khác hiện kết quả */
    source(f) { if (kind(f) === 'AcExpr') return '=' + fmtOf(code(f))[0].replace(/^\\AcExpr(?:\.\S+)?\s*/, '').replace(/^\((.*)\)$/, (m, a) => { let d = 0; for (const c of a) { if (c === '(') d++; else if (c === ')' && --d < 0) return m; } return a; }); return CAD.DXF.mtextPlain(show(f)); },
    /** Trường công thức mới, chưa tính */
    expr(s, fmt) { const F = fmt == null ? '%lu2%zs8' : fmt; return { g: [100, 'AcDbField', 1, 'AcExpr', 2, `\\AcExpr (${s.trim()})` + (F ? ` \\f "${F}"` : ''), 90, 0, 97, 0, 91, 0, 92, 0, 94, 59, 95, 2, 96, 0, 300, '', 7, 'ACFD_FIELD_VALUE', 93, 4, 90, 2, 140, 0, 94, 0, 300, F, 302, '####', 304, 'ACVALUE_END', 301, '####', 98, 4, 93, 1, 6, 'ACAD_ROUNDTRIP_2008_FIELD_EVALOPTION', 93, 2, 90, 1, 91, 63, 94, 0, 300, '', 302, '', 304, 'ACVALUE_END'] }; },
    esc,
    /* ---------- Trường mới (lệnh FIELD) ---------- */
    /** Biến: tên tệp, ngày, thuộc tính tệp… */
    newVar: (name, fmt) => blank('AcVar', `\\AcVar ${name}`, fmt, [], name === 'Date' ? 32 : 63, [93, 1, ...sub('Variable', [93, 0, 90, 4, 1, name])]),
    /** Đặc tính của đối tượng có số id; doc.keep.xh ghi khoá → đối tượng */
    newProp(doc, id, name, fmt) {
      const X = Object.assign({}, doc.keep && doc.keep.xh); let k = Object.keys(X).find((h) => X[h][0] === 'e' && X[h][1] === id); if (!k) { let n = 1; while (X['Z' + n]) n++; k = 'Z' + n; X[k] = ['e', id]; doc.keep = Object.assign({}, doc.keep, { xh: X }); }
      return blank('AcObjProp', `\\AcObjProp Object(%<\\_ObjIdx 0>%).${name}`, fmt, ['e:' + k], 63, [93, 2, ...sub('ObjectPropertyId', [93, 2, 90, 64, 330, 'e:' + k]), ...sub('ObjectPropertyName', [93, 2, 90, 4, 1, name])]);
    },
    /** Trường gắn vào chữ: chữ đứng trước, sau; mt: MTEXT hay ô của bảng */
    wrap(f, a, b, mt) { const q = (s) => (mt ? esc(s || '').replace(/\r?\n/g, '\\P') : String(s || '')); return CAD.Field.join(q(a) + '%<\\_FldIdx 0>%' + q(b), [f], mt); },
    /** Trường của cả đoạn chữ: code là chữ (mã MTEXT nếu mt), chỗ của trường con thứ i viết %<\_FldIdx i>%; mt = 'ml': chữ của MLEADER, AutoCAD không ghi dấu kiểm */
    join(code, k, mt) { const o = { g: [100, 'AcDbField', 1, '_text', 2, code, 90, k.length, 97, 0, 91, 63, 92, 0, 94, mt && mt !== 'ml' ? 13 : 9, 95, 2, 96, 0, 300, '', 7, 'ACFD_FIELD_VALUE', 93, 3, 90, 0, 94, 0, 300, '', 302, '', 304, 'ACVALUE_END', 301, '', 98, 0, 93, 1, 6, 'ACFD_FIELDTEXT_CHECKSUM', 93, 2, 90, 2, 140, 0, 94, 0, 300, '', 302, '', 304, 'ACVALUE_END'], k }; const g = o.g; if (mt === 'ml') { g.length = g.indexOf('ACFD_FIELDTEXT_CHECKSUM') - 3; g.push(93, 0); return o; } g[at(g, 140) + 1] = sum(show(o)); return o; },
    /** Trường theo lựa chọn của người dùng, đã tính. o = { k: 'var' | 'prop' | 'expr', name, id, s, fmt, a, b }; cx như evaluate */
    from(doc, o, mt, cx) { return evaluate(doc, CAD.Field.wrap(raw(doc, o), o.a, o.b, mt), cx || {}); },
    /** Chỉ riêng trường đó, không có chữ trước, sau (ô soạn chữ nhiều dòng) */
    one: (doc, o) => evaluate(doc, raw(doc, o), {}),
    /** Trường đã tính để hiện trong ô soạn; bản vẽ giữ nguyên */
    look(doc, o) { const k = doc.keep; try { return CAD.Field.one(doc, o); } finally { if (k) doc.keep = k; else delete doc.keep; } },
    /** Trường đang có → lựa chọn của hộp thoại { k, name, id, s, fmt }; null: loại chưa hỗ trợ sửa */
    choice(doc, f) {
      const [c, fmt] = fmtOf(code(f)), ty = kind(f); let m; if (/\\href\s/.test(c) || (f.k && f.k.length)) return null;
      if (ty === 'AcVar' && (m = /^\\AcVar(?:\.\S+)?\s+(\S.*)$/.exec(c))) { const q = CAD.Field.vars(doc).find((x) => U(x[0]) === U(m[1])); return q ? { k: 'var', name: q[0], fmt } : null; }
      if (ty === 'AcExpr') return { k: 'expr', s: CAD.Field.source(f).slice(1), fmt };
      if (ty !== 'AcObjProp' || !(m = /^\\AcObjProp(?:\.\S+)?\s+Object\(%<\\_ObjIdx (\d+)>%(?:,\s*\d+)?\)\.(\w+)$/.exec(c))) return null;
      const H = []; for (let i = at(f.g, 97) + 2; f.g[i] === 331; i += 2) H.push(f.g[i + 1]); const X = H[+m[1]] && ((doc.keep && doc.keep.xh) || {})[String(H[+m[1]]).slice(2)], e = X && X[0] === 'e' ? doc.get(X[1]) : null, q = e && CAD.Field.props(doc, e).find((x) => U(x[0]) === U(m[2])); return q ? { k: 'prop', id: e.id, name: q[0], fmt } : null;
    },
    /** Định dạng số → các ô của hộp thoại; null: có mã mà hộp thoại không có */
    numOf(s) { const o = { pr: '', th: false, k: 1, a: '', b: '' }; let t = String(s || ''), m; if (!t) return null; t = t.replace(/^%lu2/, ''); while (t) { if ((m = /^%pr(\d)/.exec(t))) o.pr = +m[1]; else if ((m = /^%ps\[([^,\]]*),([^\]]*)\]/.exec(t))) { o.a = m[1]; o.b = m[2]; } else if ((m = /^%th44/.exec(t))) o.th = true; else if ((m = /^%ct8\[([\d.eE+-]+)\]/.exec(t))) o.k = +m[1]; else return null; t = t.slice(m[0].length); } return o; },
    /** Chữ hiện ra của lựa chọn đó, không đổi bản vẽ */
    preview(doc, o, cx) { const k = doc.keep; try { return CAD.DXF.mtextPlain(show(CAD.Field.from(doc, o, true, cx))); } finally { if (k) doc.keep = k; else delete doc.keep; } },
    /** Chữ nhiều dòng mang trường (gọi trong commit khi thêm vào bản vẽ) */
    textEnt(doc, p, h, o) { const f = CAD.Field.from(doc, o, true), s = show(f), e = CAD.Syms.applyText(doc, { type: 'text', p: { x: p.x, y: p.y }, h, rot: o.rot || 0, text: CAD.DXF.mtextPlain(s), va: 3 }); e.mt = { s, w: 0, h }; e.fld = { t: T.textOf(e), f }; return e; },
    /** Biến dùng được: [tên, nhãn, loại: f tên tệp, s chữ, d ngày, n số] */
    vars(doc) { const I = (doc.keep && doc.keep.info) || {}; return [['Filename', 'Tên tệp', 'f'], ['Date', 'Ngày hôm nay', 'd'], ['CreateDate', 'Ngày tạo bản vẽ', 'd'], ['Title', 'Tiêu đề bản vẽ', 's'], ['Subject', 'Chủ đề', 's'], ['Author', 'Tác giả', 's'], ['Keywords', 'Từ khoá', 's'], ['Comments', 'Ghi chú', 's'], ['RevisionNumber', 'Số hiệu sửa đổi', 's'], ['HyperlinkBase', 'Gốc liên kết', 's'], ['CTab', 'Tên layout', 's'], ['clayer', 'Layer hiện hành', 's'], ['ltscale', 'Tỉ lệ kiểu đường', 'n'], ...(I.cust || []).map((x) => ['CustomDP.' + x[0], x[0], 's'])]; },
    /** Đặc tính dùng được của đối tượng: [tên, nhãn, loại] */
    props(doc, e) { const P = { circle: 'Area Circumference Diameter Radius', arc: 'ArcLength Area Radius', line: 'Length', pline: 'Area Length', ellipse: 'Area', spline: 'Area', region: 'Area Perimeter', hatch: 'Area', text: 'TextString Height', insert: 'EffectiveName' }[e.type] || '', N = { Area: 'Diện tích', Circumference: 'Chu vi', Perimeter: 'Chu vi', Diameter: 'Đường kính', Radius: 'Bán kính', ArcLength: 'Chiều dài cung', Length: 'Chiều dài', TextString: 'Nội dung chữ', Height: 'Chiều cao chữ', EffectiveName: 'Tên khối', Layer: 'Layer', Linetype: 'Kiểu đường' }; return [...P.split(' ').filter(Boolean), 'Layer', 'Linetype'].map((n) => [n, N[n], prop(doc, e, n)]).filter((x) => x[2]).map(([a, b, v]) => [a, b, v[0]]); },
    /** Định dạng số: o = { pr: số chữ số thập phân ('' = theo bản vẽ), th: tách hàng nghìn, k: hệ số nhân, a, b: chữ trước, sau } */
    numFmt: (o) => '%lu2' + (o.pr === '' || o.pr == null ? '' : '%pr' + o.pr) + (o.a || o.b ? `%ps[${String(o.a || '').replace(/[\[\],"]/g, '')},${String(o.b || '').replace(/[\[\],"]/g, '')}]` : '') + (o.th ? '%th44' : '') + (o.k > 0 && o.k !== 1 ? `%ct8[${o.k}]` : ''),
    /** Trường của bảng sau khi chèn, xoá hàng, cột: đổi địa chỉ ô trong công thức */
    shift(F, ops) {
      const L = []; for (const a of ops) if (a[0] === 'insr' || a[0] === 'insc') L.push([a[0][3], a[1], Math.max(1, +a[2] || 1)]); else if (a[0] === 'delr' || a[0] === 'delc') L.push([a[0][3], a[1], -(a[2] - a[1] + 1)]); if (!L.length) return F;
      const go = (f) => { let q = f; if (f.k && f.k.length) { const k = f.k.map(go); if (k.some((x, i) => x !== f.k[i])) q = Object.assign({}, f, { k }); } if (kind(f) !== 'AcExpr') return q; const [c, fm] = fmtOf(code(f)), m = /^(\\AcExpr(?:\.\S+)?\s*)([\s\S]*)$/.exec(c); if (!m) return q; let s = m[2]; for (const [x, i, n] of L) s = rust('m', s, x, i, n).slice(1); if (s === m[2]) return q; const g = q.g.slice(); g[at(g, 2) + 1] = m[1] + s + code(f).slice(c.length); return Object.assign({}, q, { g }); };
      const o = {}; for (const h of Object.keys(F)) o[h] = go(F[h]); return o;
    },
    has: (e) => !!(e.fld || e.af || (e.tb && e.tb.f)),
    /** Cập nhật mọi trường của đối tượng (gọi trong commit): true khi có đổi */
    update(doc, e, cx) {
      let ch = false; const touch = () => { if (!ch && doc.touch) doc.touch(e); ch = true; };
      if (e.fld && e.fld.t === T.textOf(e)) { const f = evaluate(doc, e.fld.f, cx); if (f !== e.fld.f) { touch(); const ml = e.type === 'mleader', s = show(f, !ml && !e.mt); if (ml) e.tx = Object.assign({}, e.tx, { s }); else if (e.type === 'attdef') e.def = s; else if (e.mt) { e.mt = Object.assign({}, e.mt, { s }); e.text = CAD.DXF.mtextPlain(s); } else e.text = s; e.fld = { t: T.textOf(e), f }; } }
      if (e.af) { const A = {}, V = {}; for (const [k, q] of Object.entries(e.af)) { const x = CAD.Blocks.attribs(e, doc).find(({ a }) => U(a.tag) === k); A[k] = q; if (!x || T.textOf(x.t) !== q.t) continue; const f = evaluate(doc, q.f, cx); if (f !== q.f) V[k] = [x.a.tag, f]; }
        if (Object.keys(V).length) { touch(); e.atts = Object.assign({}, e.atts); for (const [tag, f] of Object.values(V)) { const key = Object.keys(e.atts).find((z) => U(z) === U(tag)) || tag; e.atts[key] = CAD.DXF.mtextPlain(show(f)); } for (const k of Object.keys(V)) { const x = CAD.Blocks.attribs(e, doc).find(({ a }) => U(a.tag) === k); A[k] = { t: T.textOf(x.t), f: V[k][1] }; } e.af = A; } }
      if (e.tb && e.tb.f && table(doc, e, cx)) ch = true; return ch;
    },
  };
})(globalThis.CAD = globalThis.CAD || {});
