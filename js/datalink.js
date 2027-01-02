/* CADIQQ - Liên kết dữ liệu (DATALINK): bảng lấy số liệu từ tệp Excel (.xlsx, .xlsm).
   Đọc tệp Excel, định dạng số, ngày: Rust (rust/media/src/xlsx.rs). Sửa hàng, cột, ô của bảng: Rust (rust/dwgread/src/tbe.rs).
   Phần ở đây viết bằng JS vì chỉ so ô cũ với ô mới, lập danh sách lệnh sửa và ghi bản ghi liên kết.
   doc.keep.lks = [{ n: tên, o: [mã, giá trị…] }]: bản ghi DATALINK. Ô góc của vùng liên kết trong bảng: get(…).lk = [[hàng, cột, [340, 'd:tên', 93, số hàng, 94, số cột]]…] */
(function (CAD) {
  'use strict';
  const T = CAD.Tbl, U = T.U, TE = CAD.TblEdit;
  const list = (doc) => (doc.keep && doc.keep.lks) || [], find = (doc, n) => list(doc).find((q) => U(q.n) === U(n));
  const at = (o, c, i = 0) => { for (; i < o.length; i += 2) if (o[i] === c) return i; return -1; };
  /** 'đường dẫn!trang!vùng' → { path, sheet, range } */
  const split = (s) => { const m = /^(.*?\.(?:xl\w+|csv))(?:!([^!]*))?(?:!(.*))?$/i.exec(String(s)); return m ? { path: m[1], sheet: m[2] || '', range: m[3] || '' } : { path: String(s), sheet: '', range: '' }; };
  const join = (q) => q.path + (q.sheet || q.range ? '!' + q.sheet : '') + (q.range ? '!' + q.range : '');
  const info = (q) => { const i = at(q.o, 302), k = q.o.indexOf('ACEXCEL_CONNECTION_STRING'), j = k > 0 ? at(q.o, 1, k + 1) : -1; return Object.assign({ n: q.n, excel: q.o[at(q.o, 1) + 1] === 'AcExcel' }, split((i >= 0 && q.o[i + 1]) || (j > 0 && q.o[j + 1]) || '')); };
  const le = (v) => { const s = (v & 0xffff).toString(16).padStart(4, '0').toUpperCase(); return s.slice(2) + s.slice(0, 2); };
  const hex = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDay(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), 0].map(le).join('');
  const date = (d) => [170, d.getFullYear(), 171, d.getMonth() + 1, 172, d.getDate(), 173, d.getHours(), 174, d.getMinutes(), 175, d.getSeconds(), 176, 0];
  const desc = (n, q) => `Data Link\n${n}\n${q.path}\nLink details: ${q.range ? 'Range: ' + (q.sheet ? q.sheet + '!' : '') + q.range : 'Entire sheet: ' + q.sheet}`;
  /** Bản ghi DATALINK mới. q: { path, sheet, range }; src: ngày của tệp Excel */
  const record = (n, q, src) => { const s = join(q), now = new Date(), v = (k, t) => [300, k, 301, 'DATAMAP_VALUE', 93, 2, ...t, 94, 0, 300, '', 302, '', 304, 'ACVALUE_END']; return { n, o: [100, 'AcDbDataLink', 1, 'AcExcel', 300, '', 301, desc(n, q), 302, s, 90, 0, 91, 1835009, 92, 1, ...date(now), 177, 1, 93, 0, 304, '', 94, 0, 360, '0', 305, 'CUSTOMDATA', 1, 'DATAMAP_BEGIN', 90, 3, ...v('ACEXCEL_CONNECTION_STRING', [90, 4, 1, s]), ...v('ACEXCEL_SOURCEDATE', [90, 8, 92, 16, 310, hex(src || now)]), ...v('ACEXCEL_UPDATEOPTIONS', [90, 1, 91, 1835009]), 309, 'DATAMAP_END'] }; };
  /** Ghi ngày cập nhật vào bản ghi */
  const stamp = (q, src) => { const o = q.o.slice(), i = at(o, 170); if (i > 0 && o[i + 12] === 176) o.splice(i, 14, ...date(new Date())); const k = o.indexOf('ACEXCEL_SOURCEDATE'), j = k > 0 ? at(o, 310, k + 1) : -1; if (j > 0 && src) { o[j + 1] = hex(src); if (o[j - 2] === 92) o[j - 1] = 16; } return { n: q.n, o }; };
  const put = (doc, L) => { const k = Object.assign({}, doc.keep); if (L.length) k.lks = L; else delete k.lks; doc.keep = k; };
  /** Vùng liên kết của bảng: [{ r, c, n: tên, h: số hàng, w: số cột }] */
  const blocks = (J) => ((J && J.lk) || []).map(([r, c, g]) => ({ r, c, n: String(g[1]).slice(2), h: g[3], w: g[5] }));
  /** Mọi bảng còn nguyên có liên kết: [[bảng, vùng…]] */
  const tables = (doc, n) => { const L = []; for (const e of [doc.model, ...doc.layouts.map((l) => l.ents)].flat()) if (e.tb && e.tb.c && e.tb.c.some((v) => typeof v === 'string' && v.startsWith('d:')) && TE.is(e, doc)) { const B = blocks(TE.get(doc, e)).filter((b) => !n || U(b.n) === U(n)); if (B.length) L.push([e, B]); } return L; };
  /** Mã định dạng đứng đầu chữ của ô: giữ lại khi thay chữ */
  const lead = (t) => { const m = /^(\{?(?:\\[ACFHQTWfpc][^;\\{}]*;)+)/.exec(t || ''); return m ? [m[1], m[1][0] === '{' && /\}$/.test(t) ? '}' : ''] : ['', '']; };
  const code = (t) => TE.toCode(String(t), false);
  /** Đưa dữ liệu X (kết quả đọc Excel) vào vùng B của bảng. Trả về { tb, ents, J, n: số ô đổi } hoặc null. B đứng theo thứ tự từ dưới lên khi bảng có nhiều vùng */
  function fill(doc, tb, B, X) {
    const R = X.ref[2] - X.ref[0] + 1, C = X.ref[3] - X.ref[1] + 1, ops = [], h = B.h || 1, w = B.w || 1;
    if (R > h) ops.push(['insr', B.r + h, R - h, B.r + h - 1]); else if (R < h) ops.push(['delr', B.r + R, B.r + h - 1]); if (C > w) ops.push(['insc', B.c + w, C - w, B.c + w - 1]); else if (C < w) ops.push(['delc', B.c + C, B.c + w - 1]); if (ops.length) ops.push(['link', B.r, B.c, 'd:' + B.n, R, C]);
    let n = ops.length ? 1 : 0, Q = null, t = tb; if (ops.length) { Q = TE.work(doc, tb, ops); if (!Q) return null; t = Q.tb; } const J = Q ? Q.J : TE.get(doc, { tb }); if (!J) return null;
    const M = new Map(); for (const [r, c, s] of X.cells) M.set(r + ',' + c, s); const set = [];
    for (const q of J.cells) {
      if (q.b || q.r < B.r || q.c < B.c || q.r >= B.r + R || q.c >= B.c + C) continue; const s = M.get(q.r - B.r + ',' + (q.c - B.c)) || '', was = q.f ? null : CAD.DXF.mtextPlain(q.t || ''); if (was === s) continue;
      const [a, z] = lead(q.t); set.push(['set', q.r, q.c, s ? a + code(s) + z : '']); n++;
    }
    if (set.length) { const Q2 = TE.work(doc, t, set); if (!Q2) return null; Q = Q2; } return Q ? { tb: Q.tb, ents: Q.ents, J: Q.J, n } : { tb, n: 0 };
  }
  const DL = {
    list, find, info, split, join, blocks, tables, fill,
    /** Đọc tệp Excel. → kết quả của rust/media/src/xlsx.rs */
    parse: (u8, sheet, range) => CAD.Media.xlsx(u8, sheet || '', range || ''),
    /** Lý do không đọc được, để báo cho người dùng */
    why: (e) => ({ old: 'Tệp .xls đời cũ: mở bằng Excel rồi lưu thành .xlsx.', bad: 'Không đọc được tệp Excel này (hỏng hoặc có mật khẩu).', sheet: 'Không có trang tính hay vùng đặt tên này trong tệp.', range: 'Vùng ô không hợp lệ.', empty: 'Vùng này không có dữ liệu.', big: 'Vùng dữ liệu quá lớn (tối đa 5000 hàng, 500 cột).' }[e] || 'Không đọc được tệp Excel này (hỏng hoặc có mật khẩu).'),
    /** Thêm hoặc thay liên kết (gọi trong commit); src: ngày của tệp */
    save(doc, n, q, src) { const L = list(doc).slice(), i = L.findIndex((x) => U(x.n) === U(n)), R = record(n, q, src); if (i >= 0) { const a = at(L[i].o, 94), b = at(R.o, 94), old = []; for (let k = a + 2; L[i].o[k] === 330; k += 2) old.push(330, L[i].o[k + 1]); R.o.splice(b + 2, 0, ...old); L[i] = R; } else L.push(R); put(doc, L); },
    /** Xoá liên kết; các bảng giữ nguyên chữ */
    drop(doc, n) { for (const [e, B] of tables(doc, n)) TE.edit(doc, e, B.map((b) => ['link', b.r, b.c, ''])); put(doc, list(doc).filter((x) => U(x.n) !== U(n))); },
    /** Cập nhật các bảng theo dữ liệu đã đọc D: Map tên (chữ hoa) → { X, t: ngày của tệp } (gọi trong commit). only: các bảng chọn. → { tables, cells, bad } */
    refresh(doc, D, only) {
      const o = { tables: 0, cells: 0, bad: 0 };
      for (const [e, B0] of tables(doc)) {
        if (only && !only.includes(e.id)) continue; let tb = e.tb, R = null, n = 0; const B = B0.filter((b) => D.has(U(b.n))).sort((a, b) => b.r - a.r || b.c - a.c); if (!B.length) continue;
        for (const b of B) { const q = fill(doc, tb, b, D.get(U(b.n)).X); if (!q) { o.bad++; continue; } if (q.n) { R = q; tb = q.tb; n += q.n; } } if (R) { TE.apply(doc, e, R); o.tables++; o.cells += n; }
      }
      put(doc, list(doc).map((q) => (D.has(U(q.n)) ? stamp(q, D.get(U(q.n)).t) : q))); return o;
    },
    /** Dữ liệu, cỡ ô và lệnh tạo bảng từ X. h: cỡ chữ */
    plan(doc, X, style, h) {
      const R = X.ref[2] - X.ref[0] + 1, C = X.ref[3] - X.ref[1] + 1, st = TE.style({ o: TE.styleOf(doc, 't:' + style) }), H = h > 0 ? h : st ? st.k[0].ht : 4.5, mh = st ? st.mh : 1.5, data = Array.from({ length: R }, () => Array(C).fill('')), ops = [];
      for (const [r, c, s, ty, ha, va] of X.cells) { if (r >= R || c >= C) continue; data[r][c] = code(s); ops.push(['al', r, c, r, c, (va === 0 ? 0 : va === 1 ? 3 : 6) + (ha || (ty === 1 ? 3 : ty === 2 ? 2 : 1))]); }
      for (const [a, b, c, d] of X.merges || []) if (a !== c || b !== d) ops.push(['merge', a, b, c, d]); const ws = Array.from({ length: C }, (_, i) => +(Math.max(1, (X.cols && X.cols[i]) || 8.43) * H * 0.9 + 2 * mh).toPrecision(6)); return { rows: R, cols: C, data, ops, ws, h: H };
    },
    /** Bảng mới lấy từ liên kết n (gọi trong commit) */
    add(doc, p, n, X, o, rot) {
      const P = DL.plan(doc, X, o.style, o.h), e = TE.add(doc, p, { style: o.style, rows: P.rows, cols: P.cols, w: P.ws[0], ws: P.ws, h: P.h, title: false, head: false, data: P.data }, rot); if (!e) return null; TE.edit(doc, e, [...P.ops, ['link', 0, 0, 'd:' + n, P.rows, P.cols]]); return e;
    },
  };
  CAD.DataLink = DL;
})(globalThis.CAD = globalThis.CAD || {});
