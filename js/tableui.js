/* CADIQQ - Hộp thoại tạo bảng (TABLE) và sửa bảng (TABLEDIT, nhấp đúp vào bảng). Bảng sửa trên bản sao dữ liệu, bấm OK mới ghi vào bản vẽ. */
(function (CAD) {
  'use strict';
  if (!CAD.UI) return;
  const h = CAD.h, t = (s) => CAD.t(s), TE = CAD.TblEdit, F4 = (x) => String(+(+x || 0).toFixed(4));
  const num = (v, w, o = {}) => h('input', Object.assign({ type: 'number', step: 'any', value: F4(v), style: `width:${w}px` }, o));
  Object.assign(CAD.UI.prototype, {
    /** TABLE: kiểu, số hàng, số cột…; done(o) khi bấm OK */
    tableAsk(o0, done) {
      const d = this.app.doc, o = Object.assign({}, o0), st = h('select', { 'data-noi18n': true }, ...TE.styles(d).map((n) => h('option', { value: n }, n))); st.value = o.style;
      const cols = num(o.cols, 90, { min: 1, max: 500, step: 1 }), rows = num(o.rows, 90, { min: 1, max: 5000, step: 1 }), lines = num(o.lines || 1, 90, { min: 1, max: 50, step: 1 }), ti = h('input', { type: 'checkbox' }), he = h('input', { type: 'checkbox' }); ti.checked = o.title !== false; he.checked = o.head !== false;
      const size = () => { const p = TE.styleOf(d, 't:' + st.value); return p[p.indexOf(140) + 1]; }, hh = num(o.h > 0 ? o.h : size(), 90, { min: 0 }), ww = num(o.w > 0 ? o.w : TE.defWidth(d, st.value, +hh.value), 90, { min: 0 }); let own = o.w > 0;
      const auto = () => { if (!own) ww.value = F4(TE.defWidth(d, st.value, +hh.value)); }; st.addEventListener('change', () => { hh.value = F4(size()); auto(); }); hh.addEventListener('input', auto); ww.addEventListener('input', () => { own = true; });
      const row = (l, el) => h('div', { class: 'field' }, h('label', {}, l), el), chk = (l, el) => h('label', { class: 'tbChk' }, el, h('span', {}, l));
      const body = h('div', { class: 'tbNew' }, row('Kiểu bảng', st), row('Số cột', cols), row('Bề rộng cột', ww), row('Số hàng dữ liệu', rows), row('Số dòng chữ mỗi hàng', lines), row('Cao chữ dữ liệu', hh), chk('Hàng tiêu đề', ti), chk('Hàng đầu cột', he));
      this.modal('Tạo bảng (TABLE)', body, [['Huỷ'], ['OK', () => {
        const c = Math.round(+cols.value), r = Math.round(+rows.value), w = +ww.value, H = +hh.value; if (!(c >= 1 && c <= 500 && r >= 1 && r <= 5000 && w > 0 && H > 0)) { this.app.print('Số hàng, số cột hoặc kích thước không hợp lệ.', 'err'); return false; }
        const v = { style: st.value, cols: c, rows: r, w, lines: Math.min(50, Math.max(1, Math.round(+lines.value) || 1)), title: ti.checked, head: he.checked, h: Math.abs(H - size()) < 1e-9 ? 0 : H }; setTimeout(() => done(v), 0);
      }, true]]);
    },
    /** TABLEDIT: lưới các ô. q: ô mở sẵn */
    tableDialog(e, q0) {
      const app = this.app, d = app.doc; let tb = e.tb, last = null, J = TE.get(d, e); if (!J) { app.print('Không đọc được bảng này.', 'err'); return; }
      const sel = { r0: q0 ? q0.r : 0, c0: q0 ? q0.c : 0, r1: q0 ? q0.r : 0, c1: q0 ? q0.c : 0 }, hist = []; let ed = null, note = h('div', { class: 'muted tbNote' });
      const wrap = h('div', { class: 'tbWrap', tabindex: 0 }), rng = () => [Math.min(sel.r0, sel.r1), Math.min(sel.c0, sel.c1), Math.max(sel.r0, sel.r1), Math.max(sel.c0, sel.c1)], cellAt = (r, c) => J.cells.find((q) => r >= q.r && r < q.r + q.h && c >= q.c && c < q.c + q.w);
      const say = (s) => { note.textContent = t(s); };
      const run = (ops, f) => { const src = f ? Object.assign({}, tb, { f: Object.assign({}, tb.f, f) }) : tb; let R = null; try { R = TE.work(d, src, ops); if (R) R = TE.solve(d, R); } catch (err) { console.error(err); } if (!R) { say('Không làm được với vùng ô đang chọn.'); return false; } hist.push([tb, last, J]); tb = R.tb; last = R; J = R.J; say(''); return true; };
      const flush = () => { if (!ed) return true; const x = ed; ed = null; const v = x.el.value; if (v === x.t) { draw(); return true; } const s = TE.setOp(d, { tb }, x.q.r, x.q.c, v, x.raw); const r = run([s.op], s.f); draw(); return r; };
      const plain = (q) => (q.b ? `[${q.b.slice(2)}]` : CAD.DXF.mtextPlain(q.f ? CAD.Field.show((tb.f || {})[q.f.slice(2)] || { g: [] }) : q.t || ''));
      const open = (q) => { if (!q || q.b) { if (q) say('Ô này chứa khối, không sửa chữ được.'); return; } const o = TE.textOf(q, tb.f), td = wrap.querySelector(`td[data-k="${q.r},${q.c}"]`); if (!td) return; const el = h('textarea', { rows: Math.max(1, o.t.split('\n').length), 'data-noi18n': true, 'aria-label': t('Nội dung ô') }); el.value = o.t; td.textContent = ''; td.append(el); ed = { el, q, t: o.t, raw: o.raw }; if (o.raw) say('Chữ có định dạng riêng: giữ nguyên các mã trong ngoặc nhọn.'); el.addEventListener('keydown', key); el.addEventListener('blur', () => { if (ed && ed.el === el) flush(); }); el.focus(); el.select(); };
      const go = (r, c, edit) => { const q = cellAt(Math.max(0, Math.min(J.rows.length - 1, r)), Math.max(0, Math.min(J.cols.length - 1, c))); if (!q) return; Object.assign(sel, { r0: q.r, c0: q.c, r1: q.r + q.h - 1, c1: q.c + q.w - 1 }); mark(); if (edit) open(q); };
      const key = (ev) => {
        if (ev.isComposing) return; const q = ed && ed.q; if (!q) return;
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.altKey) { ev.preventDefault(); ev.stopPropagation(); if (flush()) go(q.r + q.h, q.c, q.r + q.h < J.rows.length); } else if (ev.key === 'Tab') { ev.preventDefault(); ev.stopPropagation(); if (!flush()) return; const L = J.cells.filter((x) => !x.b), i = L.findIndex((x) => x.r === q.r && x.c === q.c), n = L[(i + (ev.shiftKey ? L.length - 1 : 1)) % L.length]; go(n.r, n.c, true); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); ed = null; draw(); wrap.focus(); }
      };
      const mark = () => { const [a, b, c, f] = rng(); for (const td of wrap.querySelectorAll('td[data-k]')) { const [r, k] = td.dataset.k.split(',').map(Number), q = cellAt(r, k); td.classList.toggle('on', !!q && q.r <= c && q.r + q.h > a && q.c <= f && q.c + q.w > b); } const q = cellAt(a, b); if (q) { al.value = String(q.al); hh.value = F4(q.ht); } rh.value = F4(J.rows[a]); cw.value = F4(J.cols[b]); };
      const draw = () => {
        const name = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; }, sum = J.cols.reduce((a, b) => a + b, 0), top = wrap.scrollTop, left = wrap.scrollLeft, tbl = h('table', { class: 'tbGrid', 'data-noi18n': true });
        tbl.append(h('tr', {}, h('th', {}), ...J.cols.map((w, i) => h('th', { style: `min-width:${Math.max(50, Math.round(560 * w / sum))}px` }, name(i))))); const R = J.rows.map((_, r) => h('tr', {}, h('th', {}, String(r + 1))));
        for (const q of J.cells) { const td = h('td', { 'data-k': `${q.r},${q.c}`, colspan: q.w, rowspan: q.h, class: 'k' + J.k[q.r], style: `text-align:${['left', 'center', 'right'][(q.al - 1) % 3]};vertical-align:${['top', 'middle', 'bottom'][Math.floor((q.al - 1) / 3)]}` }, plain(q)); if (q.f) td.classList.add('fld'); R[q.r].append(td); }
        tbl.append(...R); wrap.innerHTML = ''; wrap.append(tbl); wrap.scrollTop = top; wrap.scrollLeft = left; const n = [J.rows.length, J.cols.length]; sel.r0 = Math.min(sel.r0, n[0] - 1); sel.r1 = Math.min(sel.r1, n[0] - 1); sel.c0 = Math.min(sel.c0, n[1] - 1); sel.c1 = Math.min(sel.c1, n[1] - 1); mark();
      };
      let drag = false; const hit = (ev) => { const td = ev.target.closest && ev.target.closest('td[data-k]'); return td ? td.dataset.k.split(',').map(Number) : null; };
      wrap.addEventListener('mousedown', (ev) => { if (ev.target.tagName === 'TEXTAREA') return; const k = hit(ev); if (!k) return; ev.preventDefault(); if (!flush()) return; if (ev.shiftKey) { sel.r1 = k[0]; sel.c1 = k[1]; } else { const q = cellAt(k[0], k[1]); Object.assign(sel, { r0: k[0], c0: k[1], r1: k[0] + (q ? q.h - 1 : 0), c1: k[1] + (q ? q.w - 1 : 0) }); } drag = true; mark(); wrap.focus(); });
      wrap.addEventListener('mouseover', (ev) => { if (!drag || !(ev.buttons & 1)) { drag = false; return; } const k = hit(ev); if (k) { sel.r1 = k[0]; sel.c1 = k[1]; mark(); } });
      wrap.addEventListener('dblclick', (ev) => { const k = hit(ev); if (k && ev.target.tagName !== 'TEXTAREA') open(cellAt(k[0], k[1])); });
      wrap.addEventListener('keydown', (ev) => {
        if (ed || ev.ctrlKey || ev.metaKey) { if (!ed && (ev.key === 'z' || ev.key === 'Z')) { ev.preventDefault(); undo(); } return; } const [a, b, c, f] = rng(), mv = { ArrowUp: [a - 1, b], ArrowDown: [c + 1, b], ArrowLeft: [a, b - 1], ArrowRight: [a, f + 1] }[ev.key];
        if (mv) { ev.preventDefault(); go(mv[0], mv[1]); } else if (ev.key === 'Enter' || ev.key === 'F2') { ev.preventDefault(); ev.stopPropagation(); open(cellAt(a, b)); } else if (ev.key === 'Delete') { ev.preventDefault(); const ops = []; for (const q of J.cells) if (q.r >= a && q.r <= c && q.c >= b && q.c <= f && (q.t || q.f)) ops.push(['set', q.r, q.c, '']); if (ops.length && run(ops)) draw(); } else if (ev.key.length === 1 && !ev.altKey) { open(cellAt(a, b)); }
      });
      const undo = () => { if (ed) { ed = null; draw(); return; } const p = hist.pop(); if (!p) return; [tb, last, J] = p; draw(); };
      const act = (fn) => () => { if (!flush()) return; const ops = fn(...rng()); if (ops && run(ops)) draw(); wrap.focus(); };
      const B = (l, title, fn) => { const b = h('button', { class: 'btn', type: 'button', title, onclick: fn }, l); b.addEventListener('mousedown', (ev) => ev.preventDefault()); return b; };
      const al = h('select', { title: 'Căn lề', onchange: () => act((a, b, c, f) => [['al', a, b, c, f, al.value]])() }, ...['Trên trái', 'Trên giữa', 'Trên phải', 'Giữa trái', 'Chính giữa', 'Giữa phải', 'Dưới trái', 'Dưới giữa', 'Dưới phải'].map((s, i) => h('option', { value: i + 1 }, s)));
      const set = (title, op) => { const i = num(0, 84, { min: 0, title }); i.addEventListener('change', () => { const v = +i.value; if (v > 0) act((...k) => [op(k, v)])(); }); i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); i.blur(); } }); return i; };
      const hh = set('Cao chữ', (k, v) => ['ht', ...k, v]), rh = set('Cao hàng', (k, v) => ['rowh', k[0], k[2], v]), cw = set('Rộng cột', (k, v) => ['colw', k[1], k[3], v]), lab = (s, el) => h('label', { class: 'tbLab' }, h('span', {}, s), el);
      const body = h('div', { class: 'tbEdit' },
        h('div', { class: 'mtBar' }, B('+ Hàng trên', 'Thêm hàng phía trên', act((a, b, c) => [['insr', a, c - a + 1, a]])), B('+ Hàng dưới', 'Thêm hàng phía dưới', act((a, b, c) => [['insr', c + 1, c - a + 1, c]])), B('− Hàng', 'Xoá các hàng đang chọn', act((a, b, c) => [['delr', a, c]])),
          B('+ Cột trái', 'Thêm cột bên trái', act((a, b, c, f) => [['insc', b, f - b + 1, b]])), B('+ Cột phải', 'Thêm cột bên phải', act((a, b, c, f) => [['insc', f + 1, f - b + 1, f]])), B('− Cột', 'Xoá các cột đang chọn', act((a, b, c, f) => [['delc', b, f]])),
          B('Gộp ô', 'Gộp các ô đang chọn', act((...k) => [['merge', ...k]])), B('Tách ô', 'Bỏ gộp', act((...k) => [['unmerge', ...k]])), B('↶', 'Hoàn tác', undo)),
        h('div', { class: 'mtBar' }, lab('Căn lề', al), lab('Cao chữ', hh), lab('Cao hàng', rh), lab('Rộng cột', cw)), wrap, note,
        h('div', { class: 'muted' }, 'Nhấp đúp hoặc Enter: sửa ô. Shift+Enter: xuống dòng. Tab: ô kế. Gõ =A2+B2, =SUM(C2:C9), =AVERAGE(…), =COUNT(…) để tính.'));
      const close = this.modal('Sửa bảng (TABLEDIT)', body, [['Huỷ'], ['OK', () => { if (!flush()) return false; if (tb !== e.tb && last) { const cur = d.get(e.id) || e; app.commit('TABLEDIT', () => TE.apply(d, cur, last)); this.refreshAll(); } }, true]]);
      draw(); setTimeout(() => { if (q0 && !q0.b) open(cellAt(q0.r, q0.c)); else wrap.focus(); }, 0); return close;
    },
  });
})(globalThis.CAD = globalThis.CAD || {});
