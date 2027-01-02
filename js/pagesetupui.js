/* CADIQQ - Giao diện thiết lập trang như AutoCAD: Page Setup Manager (danh sách, đặt hiện hành, tạo, sửa, nhập) và hộp thoại Page Setup */
(function (CAD) {
  'use strict';
  if (!CAD.UI) return;
  const h = CAD.h, G = CAD.G, PS = CAD.PageSetup, LY = CAD.Layout, F = PS.F, t = (s) => CAD.t(s);
  const AREAS = { 5: 'Layout', 0: 'Màn hình', 1: 'Phạm vi (Extents)', 4: 'Cửa sổ', 2: 'Giới hạn (Limits)', 3: 'Khung nhìn (View)' };
  const row = (l, ...el) => h('div', { class: 'psRow' }, h('label', {}, l), h('span', { class: 'psCtl' }, ...el));
  const box = (title, ...el) => h('fieldset', { class: 'psBox' }, h('legend', {}, title), ...el);
  const mm = (v, n = 1) => G.fmt(v, n);
  const devLabel = (dev) => (dev === PS.NONE || !dev ? t('Không') : dev === PS.PDF ? `${t('Lưu ra file PDF')} (${dev})` : dev);
  const where = (S) => { const d = PS.dims(S); return `${mm(d.w, 2)} × ${mm(d.h, 2)} mm (${t(d.w >= d.h ? 'Ngang' : 'Đứng')})`; };
  /** Hình tờ giấy thu nhỏ: khổ, lề máy in (nét đứt), vùng in (gạch chéo) */
  function thumb(S, B) {
    const d = PS.dims(S), M = PS.margins(S), k = 120 / Math.max(d.w, d.h, 1), W = d.w * k, H = d.h * k, r = { x: M[0] * k, y: M[3] * k, w: Math.max(0, W - (M[0] + M[2]) * k), h: Math.max(0, H - (M[1] + M[3]) * k) }; let a = r, over = false;
    if (B && G.bboxValid(B)) { const s = PS.ratio(S), w = (B.maxx - B.minx) * s, hh = (B.maxy - B.miny) * s, o = PS.offset(S), c = S.fl & F.center, x = c ? M[0] + (d.w - M[0] - M[2] - w) / 2 : M[0] + o.x, y = c ? M[1] + (d.h - M[1] - M[3] - hh) / 2 : M[1] + o.y; over = x < M[0] - 0.1 || y < M[1] - 0.1 || x + w > d.w - M[2] + 0.1 || y + hh > d.h - M[3] + 0.1; const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(d.w, x + w), y1 = Math.min(d.h, y + hh); a = { x: x0 * k, y: (d.h - y1) * k, w: Math.max(0, x1 - x0) * k, h: Math.max(0, y1 - y0) * k }; }
    const R = (q, st) => `<rect x="${q.x.toFixed(1)}" y="${q.y.toFixed(1)}" width="${q.w.toFixed(1)}" height="${q.h.toFixed(1)}" ${st}/>`;
    return h('div', { class: 'psThumb', 'data-noi18n': true, html: `<svg width="190" height="160" viewBox="-35 -20 190 160"><defs><pattern id="psHa" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V6" stroke="#4d8fe0" stroke-width="1.6"/></pattern></defs><g transform="translate(${((120 - W) / 2).toFixed(1)} ${((120 - H) / 2).toFixed(1)})">${R({ x: 0, y: 0, w: W, h: H }, 'fill="#fff" stroke="#888"')}${R(a, `fill="url(#psHa)" stroke="${over ? '#e04040' : '#4d8fe0'}"`)}${R(r, 'fill="none" stroke="#999" stroke-dasharray="3 2"')}<text x="${(W / 2).toFixed(1)}" y="-6" text-anchor="middle" fill="currentColor" font-size="11">${mm(d.w)} mm</text><text transform="translate(${(W + 12).toFixed(1)} ${(H / 2).toFixed(1)}) rotate(90)" text-anchor="middle" fill="currentColor" font-size="11">${mm(d.h)} mm</text></g></svg>` });
  }

  Object.assign(CAD.UI.prototype, {
    /** Quản lý khung nhìn đặt tên (VIEW) */
    viewManager(sel0) {
      const app = this.app, d = app.doc, V = CAD.Views, L = d.curLayout(), ps = !!L && !d.vpId; let close = null; const again = (s) => { if (close) close(); this.viewManager(s); };
      const list = h('select', { size: 11, class: 'psList', 'data-noi18n': true, 'aria-label': t('Khung nhìn đặt tên') }), all = [...V.list(d, false), ...V.list(d, true)]; for (const v of all) list.append(h('option', { value: v.n }, `${v.n}  (${v.ps ? t('tờ giấy') : 'Model'})`)); list.value = sel0 || (all[0] || {}).n || '';
      const det = h('div', { class: 'psDet', 'data-noi18n': true }), nm = h('input', { type: 'text', maxlength: 255, 'data-noi18n': true, 'aria-label': t('Tên') }), cur = () => V.find(d, list.value), B = (l, fn) => h('button', { class: 'btn', type: 'button', onclick: fn }, l), f = (x) => CAD.G.fmt(x, app.prec);
      const fresh = () => { let i = 1; while (V.find(d, 'View' + i)) i++; const n = nm.value.trim(); return n && !V.find(d, n) ? n : 'View' + i; };
      const bad = (n, v) => { if (!V.okName(n)) { app.print('Tên khung nhìn không hợp lệ.', 'err'); return true; } const o = V.find(d, n); if (o && o !== v) { app.print(CAD.t(`Đã có khung nhìn "${n}".`), 'err'); return true; } return false; };
      const bGo = B('Xem', () => { const v = cur(); if (v) { if (close) close(); CAD.Commands.viewGo(app, v); } }), bRen = B('Đổi tên', () => { const v = cur(), n = nm.value.trim(); if (!v || n === v.n || bad(n, v)) return; app.commit('VIEW', () => V.rename(d, v.n, n)); app._plotSync(); again(n); }), bDel = B('Xoá', () => { const v = cur(); if (!v || !confirm(CAD.t(`Xoá khung nhìn "${v.n}"?`))) return; app.commit('VIEW', () => V.remove(d, v.n)); app._plotSync(); again(); });
      const show = () => { const v = cur(); for (const b of [bGo, bRen, bDel]) b.disabled = !v; det.innerHTML = ''; nm.value = v ? v.n : ''; if (!v) return; for (const [a, b] of [['Tâm', `${f(v.c.x)}, ${f(v.c.y)}`], ['Rộng × cao', `${f(v.w)} × ${f(v.h)}`], ...(v.tw ? [['Góc xoay', CAD.G.fmt(CAD.G.deg(v.tw), 4) + '°']] : []), ...(V.flat(v) ? [] : [['Hướng nhìn', '3D']])]) det.append(h('div', {}, h('span', { class: 'muted' }, t(a) + ':'), h('span', {}, b)));
        const UC = CAD.UCS, s = h('select', { 'aria-label': t('UCS kèm theo') }, h('option', { value: '' }, t('Không gắn')), ...UC.opts(d, v.uc).map(([k, l]) => h('option', { value: k }, l))); s.value = v.uc ? UC.keyOf(d, v.uc) : ''; s.addEventListener('change', () => { if (s.value !== 'S') app.commit('VIEW', () => V.setUcs(d, v.n, s.value ? UC.ofKey(d, s.value) : null)); show(); }); det.append(h('div', {}, h('span', { class: 'muted' }, t('UCS kèm theo') + ':'), s)); };
      list.addEventListener('change', show); list.addEventListener('dblclick', () => bGo.click()); show();
      const body = h('div', { class: 'psMgr' }, h('div', { class: 'psCols' }, list, h('div', { class: 'optBtns' }, bGo, B('Lưu màn hình hiện tại', () => { const n = fresh(); app.commit('VIEW', () => V.save(d, n, app.view.frameBox(), ps)); again(n); }), B('Theo cửa sổ <', () => { const n = fresh(); if (close) close(); app.runCommand('-VIEW'); app.submit('Window'); app.submit(n); }), h('hr', { class: 'psHr' }), nm, bRen, bDel)), box('Chi tiết khung nhìn đang chọn', det));
      close = this.modal('Khung nhìn đặt tên (VIEW)', body, [['Đóng', null, true]]); setTimeout(() => list.focus(), 0); return close;
    },
    /** Thuộc tính tệp (DWGPROPS) */
    docProps() {
      const app = this.app, d = app.doc, K = CAD.Keep, I = (d.keep && d.keep.info) || {}, LB = { title: 'Tiêu đề', subject: 'Chủ đề', author: 'Tác giả', keywords: 'Từ khoá', comments: 'Ghi chú', rev: 'Số lần sửa đổi', link: 'Liên kết gốc' }, IN = {}, rows = [];
      const grid = h('div', { class: 'docProps' }); for (const [k] of K.INFO) { IN[k] = k === 'comments' ? h('textarea', { rows: 3, 'data-noi18n': true }) : h('input', { type: 'text', 'data-noi18n': true }); IN[k].value = (I[k] || '').replace(/\r\n?/g, '\n'); IN[k].setAttribute('aria-label', t(LB[k])); grid.append(h('label', {}, LB[k]), IN[k]); }
      const tb = h('div', { class: 'docCust' }), add = (n, v) => { const a = h('input', { type: 'text', 'data-noi18n': true, 'aria-label': t('Tên') }), b = h('input', { type: 'text', 'data-noi18n': true, 'aria-label': t('Giá trị') }), r = [a, b], x = h('button', { class: 'btn', type: 'button', onclick: () => { rows.splice(rows.indexOf(r), 1); for (const q of [a, b, x]) q.remove(); } }, 'Xoá'); a.value = n; b.value = v; rows.push(r); tb.append(a, b, x); return a; };
      for (const [n, v] of I.cust || []) add(n, v);
      const hv = (k) => { const q = ((d.keep && d.keep.hv) || []).find((x) => x[0] === k); return q ? q[2] : 0; }, cr = hv('TDUCREATE'), ed = hv('TDINDWG'), det = [...(cr ? [`${t('Tạo lúc')}: ${new Date((cr - 2440587.5) * 864e5).toLocaleString()}`] : []), ...(ed ? [`${t('Tổng thời gian sửa')}: ${Math.floor(ed * 24)}:${String(Math.floor((ed * 1440) % 60)).padStart(2, '0')}`] : [])];
      const body = h('div', {}, grid, box('Thuộc tính riêng', h('div', {}, tb, h('button', { class: 'btn', type: 'button', onclick: () => add('', '').focus() }, 'Thêm'))), ...(det.length ? [h('p', { class: 'muted', 'data-noi18n': true }, det.join(' · '))] : []));
      const close = this.modal('Thuộc tính tệp (DWGPROPS)', body, [['Huỷ', null], ['OK', () => { const o = { cust: rows.map(([a, b]) => [a.value, b.value]) }; for (const k in IN) o[k] = IN[k].value.replace(/\r?\n/g, '\r\n'); app.commit('DWGPROPS', () => K.setInfo(d, o)); }, true]]); setTimeout(() => IN.title.focus(), 0); return close;
    },
    /** Page Setup Manager. o.fresh: vừa tạo layout */
    pageSetupManager(o = {}) {
      const app = this.app, d = app.doc, L = d.curLayout(), model = !L, vb = app.view.viewBox(), cur = PS.of(d, L), curName = L ? L.name : 'Model'; let close = null, sel = o.sel || (cur.n && PS.find(d, cur.n, model) ? 'S:' + cur.n : 'L:' + curName);
      const again = (s) => { if (close) close(); this.pageSetupManager({ sel: s || sel }); };
      const list = h('select', { size: 11, class: 'psList', 'data-noi18n': true, 'aria-label': t('Thiết lập trang') });
      const spaces = L ? d.layouts.map((x) => [x.name, x]) : [['Model', null]]; // mô hình chỉ dùng thiết lập của mô hình, như AutoCAD
      for (const [n, x] of spaces) { const p = PS.of(d, x); list.append(h('option', { value: 'L:' + n }, `*${n}${p.n ? ` (${p.n})` : ''}*`)); }
      for (const S of PS.named(d, model).slice().sort((a, b) => a.n.localeCompare(b.n))) list.append(h('option', { value: 'S:' + S.n }, S.n));
      list.value = sel; if (!list.value) list.selectedIndex = 0;
      const pick = () => { const v = list.value, n = v.slice(2); return v[0] === 'S' ? { n, S: PS.find(d, n, model) } : { n, L: L ? d.layoutByName(n) : null, S: PS.of(d, L ? d.layoutByName(n) : null) }; };
      const B = (l, fn, title) => h('button', { class: 'btn', type: 'button', title: title || '', onclick: fn }, l);
      const setCur = () => { const p = pick(); if (!p.S) return; if ('L' in p && p.L === L) return; app.commit('PAGESETUP', () => { const S = PS.copy(p.S); PS.put(d, L, S, vb); }); app._plotSync(); this.refreshSpaceTabs(); if (L) app.view.zoomExtents(); app.print(CAD.t(`Đã dùng thiết lập trang "${p.n}" cho ${curName}.`), 'ok'); again('L:' + curName); };
      const modify = () => { const p = pick(); if (!p.S) return; if (close) close(); const isL = 'L' in p, X = isL ? p.L : L; this.pageSetupEdit(p.S, { L: X, title: p.n, back: (S) => {
        if (S) { if (isL) { S.n = ''; app.commit('PAGESETUP', () => PS.put(d, X, S, vb)); } else { S.n = p.S.n; app.commit('PAGESETUP', () => { PS.save(d, S, vb); }); } app._plotSync(); this.refreshSpaceTabs(); if (L) app.view.zoomExtents(); } this.pageSetupManager({ sel: list.value }); } }); };
      const fresh = () => {
        const i = h('input', { type: 'text', maxlength: 250, 'data-noi18n': true }), from = h('select', { size: 8, class: 'psList', 'data-noi18n': true }); let k = 1; while (PS.find(d, `Setup${k}`, model)) k++; i.value = `Setup${k}`;
        from.append(h('option', { value: '' }, `<${t('Không')}>`)); for (const q of list.options) from.append(h('option', { value: q.value }, q.textContent)); from.value = list.value;
        if (close) close(); this.modal('Thiết lập trang mới', h('div', { style: 'min-width:320px' }, h('p', { class: 'muted' }, 'Tên thiết lập trang mới:'), i, h('p', { class: 'muted' }, 'Bắt đầu từ:'), from), [['Huỷ', () => { setTimeout(() => this.pageSetupManager({ sel }), 0); }], ['OK', () => {
          const n = i.value.trim(); if (!PS.okName(n)) { app.print('Tên thiết lập trang không hợp lệ.', 'err'); return false; } if (PS.find(d, n, model)) { app.print(CAD.t(`Đã có thiết lập trang "${n}".`), 'err'); return false; }
          const v = from.value, m = v.slice(2), S = !v ? PS.of({ msPlot: null }, L ? { w: L.w, h: L.h } : null) : v[0] === 'S' ? PS.copy(PS.find(d, m, model)) : PS.of(d, L ? d.layoutByName(m) : null); S.n = n; S.fl = model ? S.fl | F.model : S.fl & ~F.model;
          setTimeout(() => this.pageSetupEdit(S, { L, title: n, back: (R) => { if (R) { R.n = n; app.commit('PAGESETUP', () => PS.save(d, R, vb)); } this.pageSetupManager({ sel: R ? 'S:' + n : sel }); } }), 0);
        }, true]], () => { setTimeout(() => this.pageSetupManager({ sel }), 0); });
      };
      const ren = () => { const p = pick(); if ('L' in p) return; const n = i0.value.trim(); if (n === p.n) return; if (!PS.okName(n)) { app.print('Tên thiết lập trang không hợp lệ.', 'err'); return; } let r = false; app.commit('PAGESETUP', () => { r = PS.rename(d, p.n, n, model); }); if (!r) { app.print(CAD.t(`Đã có thiết lập trang "${n}".`), 'err'); return; } again('S:' + n); };
      const del = () => { const p = pick(); if ('L' in p || !confirm(CAD.t(`Xoá thiết lập trang "${p.n}"?`))) return; app.commit('PAGESETUP', () => PS.remove(d, p.n, model)); again('L:' + curName); };
      const bSet = B('Đặt hiện hành', setCur, 'Dùng thiết lập đang chọn cho layout hiện hành'), bRen = B('Đổi tên', ren), bDel = B('Xoá', del), i0 = h('input', { type: 'text', 'data-noi18n': true, 'aria-label': t('Tên') }), det = h('div', { class: 'psDet', 'data-noi18n': true });
      const show = () => {
        sel = list.value; const p = pick(), isL = 'L' in p, S = p.S; if (!S) return; bSet.disabled = isL && p.L === L; bRen.disabled = bDel.disabled = i0.disabled = isL; i0.value = isL ? '' : p.n; det.innerHTML = '';
        const ctb = S.ctb || t('Không dùng'), ar = `${t(AREAS[S.t] || '')}, ${PS.isFit(S) ? t('vừa khổ giấy') : LY.scaleLabel(PS.ratio(S))}`;
        for (const [a, b] of [['Máy in', devLabel(S.dev)], ['Khổ giấy', where(S)], ['Tên khổ', S.med || '—'], ['Vùng in', ar], ['Bảng nét in', ctb]]) det.append(h('div', {}, h('span', { class: 'muted' }, t(a) + ':'), h('span', {}, b)));
      };
      list.addEventListener('change', show); list.addEventListener('dblclick', () => (pick().S && !('L' in pick()) ? setCur() : modify())); show();
      const nw = h('input', { type: 'checkbox' }); nw.checked = !!(app.opt && app.opt.psNew); nw.addEventListener('change', () => { if (app.opt) { app.opt.psNew = nw.checked; app.saveSettings(); } });
      const body = h('div', { class: 'psMgr' }, h('p', { style: 'margin:0 0 6px' }, h('span', { class: 'muted' }, t(L ? 'Layout hiện hành' : 'Không gian') + ': '), h('b', { 'data-noi18n': true }, curName), h('span', { class: 'muted' }, '   ' + t('Thiết lập đang dùng') + ': '), h('b', { 'data-noi18n': true }, cur.n || `<${t('Không')}>`)),
        h('div', { class: 'psCols' }, list, h('div', { class: 'optBtns' }, bSet, B('Mới…', fresh), B('Sửa…', modify), B('Nhập từ tệp…', () => this.pageSetupImport(model, () => again())), h('hr', { class: 'psHr' }), i0, bRen, bDel, L ? B('Khung tên…', () => { if (close) close(); this.pageSetupDialog(); }, 'Khổ giấy, khung tên và nội dung khung tên của layout') : null)),
        box('Chi tiết thiết lập đang chọn', det), h('label', { class: 'chk', style: 'margin-top:8px' }, nw, 'Hiện bảng này khi tạo layout mới'));
      close = this.modal('Quản lý thiết lập trang (Page Setup Manager)', body, [['Đóng', null, true]]); setTimeout(() => list.focus(), 0); return close;
    },

    /** Nhập thiết lập trang có tên từ tệp DWG / DXF khác */
    async pageSetupImport(model, done) {
      const app = this.app, d = app.doc, nat = window.cadNative; let r = null;
      if (nat && nat.openFile) r = await nat.openFile(null, { peek: true });
      else r = await new Promise((res) => { const fi = h('input', { type: 'file', accept: '.dwg,.dxf' }); fi.addEventListener('change', async () => { const f = fi.files[0]; res(f ? { name: f.name, data: new Uint8Array(await f.arrayBuffer()) } : null); }); fi.addEventListener('cancel', () => res(null)); fi.click(); });
      if (!r) return; if (r.error || !r.data) { app.print(CAD.t(`Không đọc được tệp "${r.name}"`) + ': ' + (r.error || ''), 'err'); return; }
      let L = []; try { L = PS.readNamed(r.data); } catch (e) { app.print(CAD.t(`Không đọc được tệp "${r.name}"`) + ': ' + CAD.t(String(e.message || e)), 'err'); return; }
      L = L.filter((S) => !!(S.fl & F.model) === model); if (!L.length) { app.print(CAD.t(`Tệp "${r.name}" không có thiết lập trang có tên cho ${model ? 'mô hình' : 'layout'}.`), 'err'); return; }
      const cs = L.map((S) => { const c = h('input', { type: 'checkbox' }); c.checked = true; return [S, c]; });
      this.modal('Nhập thiết lập trang', h('div', { class: 'psImp' }, ...cs.map(([S, c]) => h('label', { class: 'chk' }, c, h('span', { 'data-noi18n': true }, `${S.n} — ${S.dev === PS.NONE ? t('Không') : S.dev}, ${where(S)}`)))), [['Huỷ', () => { setTimeout(done, 0); }], ['Nhập', () => {
        const G2 = cs.filter(([, c]) => c.checked).map(([S]) => S), dup = G2.filter((S) => PS.find(d, S.n, model)); if (dup.length && !confirm(CAD.t(`Đã có ${dup.length} thiết lập trùng tên. Thay bằng bản trong tệp?`))) return false;
        if (G2.length) { app.commit('PAGESETUP', () => { for (const S of G2) PS.save(d, S, app.view.viewBox()); }); app._plotSync(); app.print(CAD.t(`Đã nhập ${G2.length} thiết lập trang.`), 'ok'); } setTimeout(done, 0);
      }, true]], () => { setTimeout(done, 0); });
    },

    /** Hộp thoại Page Setup. S0: thiết lập đang sửa; o.L: layout (null: mô hình); o.back(S | null) */
    pageSetupEdit(S0, o) {
      const app = this.app, d = app.doc, L = o.L || null, nat = window.cadNative, S = o.S || PS.copy(S0), vb = L && d.space !== L.name ? null : app.view.viewBox(); let close = null;
      const reopen = () => this.pageSetupEdit(S0, Object.assign({}, o, { S })), area = () => PS.area(d, L, S, vb);
      const pickSel = (opts, v, on, raw) => { const x = h('select', raw ? { 'data-noi18n': true } : {}); for (const [k, l] of opts) x.append(h('option', { value: k }, l)); x.value = String(v); x.addEventListener('change', () => { on(x.value); sync(); }); return x; };
      const chk = (l, v, on, dis) => { const c = h('input', { type: 'checkbox' }); c.checked = !!v; c.disabled = !!dis; c.addEventListener('change', () => { on(c.checked); sync(); }); const e = h('label', { class: 'chk' }, c, l); e.c = c; return e; };
      const num = (v, on, w = 78) => { const x = h('input', { type: 'number', step: 'any', style: `width:${w}px` }); x.value = v; x.addEventListener('input', () => { const n = parseFloat(x.value); if (isFinite(n)) { on(n); sync(x); } }); return x; };
      const bit = (b, l, dis) => chk(l, S.fl & b, (v) => { S.fl = v ? S.fl | b : S.fl & ~b; }, dis);
      // máy in
      const pr = h('select', { 'data-noi18n': true, style: 'flex:1;min-width:0' }), dv = h('div', { class: 'psDet', 'data-noi18n': true }); let info = [];
      const fillPr = (L0) => { info = L0; pr.innerHTML = ''; pr.append(h('option', { value: PS.NONE }, t('Không')), h('option', { value: PS.PDF }, devLabel(PS.PDF))); for (const p of L0) pr.append(h('option', { value: p.name }, p.label + (p.isDefault ? ' ✓' : ''))); if (![...pr.options].some((q) => q.value === S.dev)) pr.append(h('option', { value: S.dev }, `${S.dev} (${t('không có trên máy')})`)); pr.value = S.dev; };
      fillPr([]); if (nat && nat.printers) nat.printers().then((l) => { fillPr(l || []); sync(); }); pr.addEventListener('change', () => { PS.setDevice(S, pr.value); sync(); });
      // lề thật của máy in: hỏi trình điều khiển khi đổi máy, khổ giấy
      let asked = '', busy = null, src = ''; const real = () => { const k = PS.isWin(S.dev) ? [S.dev, S.w, S.h].join('|') : ''; if (k === asked) return; asked = k; src = ''; busy = k ? app.printerCaps(S.dev, S.w, S.h).then((C) => { busy = null; if (k !== asked || !C) return; src = C.miss ? 'máy in không có khổ này' : 'đọc từ máy in'; PS.useCaps(S, C); sync(); }) : null; };
      // khổ giấy
      const pap = h('select', { 'data-noi18n': true, style: 'flex:1' }), cw = num(S.w, () => cust()), ch = num(S.h, () => cust()), cBox = h('span', { class: 'psCtl' }, cw, '×', ch, 'mm');
      const cust = () => { const a = parseFloat(cw.value), b = parseFloat(ch.value); if (a >= 10 && b >= 10 && a <= 20000 && b <= 20000) { const f = S.rot > 1; PS.setPaper(S, 'CUSTOM', a, b); PS.setOrient(S, a >= b ? 'L' : 'P', f); } };
      let isCust = !PS.paperKey(S.w, S.h); for (const [k, [a, b]] of Object.entries(PS.papers())) pap.append(h('option', { value: k }, `${k} (${mm(a)} × ${mm(b)} mm)`)); pap.append(h('option', { value: 'CUSTOM' }, t('Khổ riêng…'))); pap.addEventListener('change', () => { isCust = pap.value === 'CUSTOM'; if (!isCust) PS.setPaper(S, pap.value); sync(); });
      // vùng in
      const vws = CAD.Views.list(d, L).filter(CAD.Views.flat), types = L ? [5, 0, 1, 4] : [0, 1, 4]; if (vws.length) types.push(3); if (!types.includes(S.t)) types.push(S.t); if (o.win) { S.t = 4; S.win = o.win; }
      const what = pickSel(types.map((k) => [k, AREAS[k]]), S.t, (v) => { if (PS.atCorner(S)) PS.setOffset(S, 0, 0); S.t = +v; if (S.t === 3 && !CAD.Views.find(d, S.vw)) S.vw = vws[0].n; if (S.t === 4 && !S.win) win(); });
      const vwS = pickSel([...vws.map((v) => [v.n, v.n]), ...(S.vw && !vws.some((v) => v.n.toUpperCase() === S.vw.toUpperCase()) ? [[S.vw, `${S.vw} (${t('không có trong bản vẽ')})`]] : [])], S.vw || (vws[0] || {}).n || '', (v) => { S.vw = v; }, true);
      const win = () => { if (close) close(); app._psWin = (w) => { if (w) { S.win = [w.minx, w.miny, w.maxx, w.maxy]; S.t = 4; } else if (S.t === 4 && !S.win) S.t = L ? 5 : 0; reopen(); }; if (L ? d.space !== L.name : d.isPaper()) app.setSpace(L ? L.name : 'MODEL'); app.runCommand('PSETUPWINDOW'); };
      const bWin = h('button', { class: 'btn', type: 'button', onclick: win }, 'Cửa sổ <');
      // gốc in
      const o0 = PS.offset(S), ox = num(+o0.x.toFixed(4), (v) => PS.setOffset(S, v, PS.offset(S).y)), oy = num(+o0.y.toFixed(4), (v) => PS.setOffset(S, PS.offset(S).x, v)), cen = bit(F.center, 'Canh giữa trang');
      // tỉ lệ
      const fit = chk('Vừa khổ giấy', PS.isFit(S), (v) => { if (v) { S.std = 0; S.fl |= F.std; } else { const r = LY.SCALES.find((q) => q <= PS.ratio(S) + 1e-9) || 1; if (r >= 1) PS.setScale(S, r, 1); else PS.setScale(S, 1, 1 / r); } });
      const scs = h('select', {}); for (const s of LY.SCALES) scs.append(h('option', { value: LY.scaleLabel(s) }, LY.scaleLabel(s))); scs.append(h('option', { value: '' }, 'Tự đặt')); scs.addEventListener('change', () => { if (scs.value) { const [a, b] = scs.value.split(':').map(Number); PS.setScale(S, a, b); } sync(); });
      const nu = num(1, (v) => PS.setScale(S, v, S.den)), de = num(1, (v) => PS.setScale(S, S.num, v)), un = pickSel([[1, 'mm'], [0, 'inch']], S.u === 0 ? 0 : 1, (v) => { S.u = +v; }); un.className = 'psUn'; nu.style.width = de.style.width = '62px';
      const slw = bit(F.scaleLw, 'Co bề dày nét theo tỉ lệ in', !L);
      // bảng nét
      const st = h('select', { 'data-noi18n': true, style: 'flex:1;min-width:0' }); const fillSt = (N) => { st.innerHTML = ''; st.append(h('option', { value: '' }, t('Không dùng'))); const A = N.slice(); if (S.ctb && !A.some((n) => n.toUpperCase() === S.ctb.toUpperCase())) A.push(S.ctb); for (const n of A) st.append(h('option', { value: n }, N.includes(n) || !N.length ? n : `${n} (${t('không có trên máy')})`)); st.value = A.find((n) => n.toUpperCase() === (S.ctb || '').toUpperCase()) || ''; };
      fillSt([]); CAD.PStyle.forget(); CAD.PStyle.list(d).then((l) => fillSt(l.map((x) => x.name))); st.addEventListener('change', () => { S.ctb = st.value; });
      const edSt = h('button', { class: 'btn', type: 'button', title: 'Sửa bảng kiểu nét in', onclick: async () => { if (!S.ctb) { app.print('Hãy chọn một bảng nét trước.', 'err'); return; } let T = null; try { T = await CAD.PStyle.load(S.ctb); } catch (e) { /* báo dưới */ } if (!T) { app.print(CAD.t(`Không đọc được bảng nét "${S.ctb}"`), 'err'); return; } if (close) close(); this.ctbEditor(T, (n) => { if (n) S.ctb = n; reopen(); }); } }, 'Sửa…');
      const shp = bit(F.styles, 'Hiện kiểu in trên màn hình');
      // tô bóng: chỉ có nghĩa với khung nhìn 3D của AutoCAD, giữ để ghi lại vào tệp
      if (!S.sh) S.sh = [0, 2, 300]; const s3 = 'Chỉ dùng cho khung nhìn 3D trong AutoCAD; CADIQQ lưu lại trong tệp', dpi = num(S.sh[2], (v) => { S.sh[2] = Math.max(50, Math.min(9600, Math.round(v))); }), sha = pickSel([[0, 'Như đang hiện'], [1, 'Khung dây'], [2, 'Ẩn nét khuất'], [3, 'Kết xuất'], ...(S.sh[0] > 3 ? [[S.sh[0], 'Theo tệp']] : [])], S.sh[0], (v) => { S.sh[0] = +v; }), qu = pickSel([[0, 'Nháp'], [1, 'Xem trước'], [2, 'Thường'], [3, 'Đẹp'], [4, 'Cao nhất'], [5, 'Tự đặt']], S.sh[1], (v) => { S.sh[1] = +v; });
      for (const x of [dpi, sha, qu]) x.title = t(s3);
      // cách in
      const oLw = bit(F.lw, 'In bề dày nét của đối tượng'), oTr = chk('In độ trong suốt', S.tr !== 0, (v) => { S.tr = v ? 1 : 0; }), oSt = bit(F.plotStyles, 'In theo bảng kiểu nét'), oLast = chk('In không gian giấy sau cùng', !(S.fl & F.vpFirst) ? false : true, (v) => { S.fl = v ? S.fl | F.vpFirst : S.fl & ~F.vpFirst; }, !L), oHide = bit(F.hide, 'Ẩn nét khuất của đối tượng trên giấy', !L);
      for (const x of [oLast, oHide]) x.title = t('CADIQQ lưu lại cho AutoCAD; bản in của CADIQQ không đổi');
      // hướng giấy
      const rd = (v, l) => { const x = h('input', { type: 'radio', name: 'psOr' }); x.checked = PS.orient(S) === v; x.addEventListener('change', () => { PS.setOrient(S, v, flip.c.checked); if (isCust) { cw.value = PS.dims(S).w; ch.value = PS.dims(S).h; } sync(); }); return h('label', { class: 'chk' }, x, l); };
      const flip = chk('In lộn ngược', S.rot > 1, (v) => PS.setOrient(S, PS.orient(S), v)), rP = rd('P', 'Đứng'), rL = rd('L', 'Ngang');
      const th = h('div', {}), note = h('p', { class: 'muted psNote', 'data-noi18n': true });
      const sync = (from) => { real();
        const lay = L && S.t === 5; if (lay) { S.fl &= ~F.center; if (PS.isFit(S)) PS.setScale(S, 1, 1); } if (S.fl & F.plotStyles) S.fl |= F.lw; const B0 = area(); PS.refit(S, B0);
        cen.c.disabled = lay; cen.c.checked = !!(S.fl & F.center); fit.c.disabled = lay; fit.c.checked = PS.isFit(S); oLw.c.disabled = oSt.c.checked; oLw.c.checked = !!(S.fl & F.lw);
        if (cen.c.checked && B0) { const D = PS.dims(S), M = PS.margins(S), s = PS.ratio(S); PS.setOffset(S, (D.w - M[0] - M[2] - (B0.maxx - B0.minx) * s) / 2, (D.h - M[1] - M[3] - (B0.maxy - B0.miny) * s) / 2); }
        const q = PS.offset(S); ox.disabled = oy.disabled = cen.c.checked; if (from !== ox) ox.value = +q.x.toFixed(4); if (from !== oy) oy.value = +q.y.toFixed(4);
        const f = PS.isFit(S); scs.disabled = f; const lb = `${+(+S.num).toFixed(6)}:${+(+S.den).toFixed(6)}`; scs.value = [...scs.options].some((x) => x.value === lb) ? lb : ''; nu.disabled = de.disabled = f; if (from !== nu) nu.value = +S.num.toFixed(6); if (from !== de) de.value = +S.den.toFixed(6);
        what.value = String(S.t); bWin.style.display = S.t === 4 ? '' : 'none'; vwS.style.display = S.t === 3 ? '' : 'none'; pap.value = isCust ? 'CUSTOM' : PS.paperKey(S.w, S.h); cBox.style.display = isCust ? '' : 'none'; if (from !== cw && from !== ch) { const D = PS.dims(S); cw.value = +D.w.toFixed(2); ch.value = +D.h.toFixed(2); }
        dv.innerHTML = ''; const pi = info.find((p) => p.name === S.dev); for (const [a, b] of [['Loại', S.dev === PS.NONE ? t('Chưa gắn máy in: khi in dùng máy in mặc định') : /\.pc3$/i.test(S.dev) ? t('Tệp') : pi || !info.length ? t('Máy in của Windows') : t('không có trên máy')], ['Tên khổ', S.med || '—'], ['Lề máy in', PS.margins(S).map((v) => mm(v)).join(' / ') + ' mm' + (src ? ` (${t(src)})` : '')]]) dv.append(h('div', {}, h('span', { class: 'muted' }, t(a) + ':'), h('span', {}, b)));
        th.innerHTML = ''; th.append(thumb(S, B0)); const D = PS.dims(S), r = PS.ratio(S); note.textContent = B0 && G.bboxValid(B0) ? CAD.t(`Khổ ${mm(D.w, 0)}×${mm(D.h, 0)} mm; hình in ${mm((B0.maxx - B0.minx) * r, 0)}×${mm((B0.maxy - B0.miny) * r, 0)} mm, tỉ lệ ${LY.scaleLabel(r)}.`) : L ? CAD.t(`Khổ ${mm(D.w, 0)}×${mm(D.h, 0)} mm, tỉ lệ ${LY.scaleLabel(r)}.`) : CAD.t('Không có gì để in.');
      };
      oSt.c.addEventListener('change', () => sync());
      const preview = async () => { const T = S.ctb && S.fl & F.plotStyles ? await app.plotTable(S.ctb) : null, c = PS.toCfg(d, L, S); if (c.area === 'layout') c.sheet = PS.sheet(d, L, S); if (c.area === 'display' && !vb) c.area = 'extents'; await app.plotReal(c, L); const pg = app.plotPage(c, T, L); if (!pg) { app.print('Không có gì để in.', 'err'); return; } if (close) close(); this.plotPreview(pg, { cfg: c, back: (w) => { if (w === 'plot') app.plotRun(c, pg); else reopen(); } }); };
      const body = h('div', { class: 'psDlg' },
        h('div', { class: 'psTop' }, h('span', { class: 'muted' }, t('Thiết lập trang') + ':'), h('b', { 'data-noi18n': true }, S0.n || `<${t('Không')}>`)),
        h('div', { class: 'psGrid' },
          h('div', {}, box('Máy in', h('div', { class: 'psPr' }, h('div', { style: 'flex:1;min-width:0' }, row('Tên', pr), dv), th)),
            h('div', { class: 'psTwo' }, box('Khổ giấy', h('div', { class: 'psCtl' }, pap), cBox), box('Vùng in', row('In phần', what, vwS, bWin))),
            h('div', { class: 'psTwo' }, box('Gốc in (từ góc vùng in được)', row('X', ox, 'mm'), row('Y', oy, 'mm'), cen), box('Tỉ lệ in', fit, row('Tỉ lệ', scs), h('div', { class: 'psCtl' }, nu, un, '=', de, h('span', { class: 'psNw' }, 'đơn vị')), slw))),
          h('div', {}, box('Bảng kiểu nét in (CTB)', h('div', { class: 'psCtl' }, st, edSt), shp), box('Khung nhìn tô bóng', row('Kiểu in', sha), row('Chất lượng', qu), row('DPI', dpi)), box('Cách in', oLw, oTr, oSt, oLast, oHide), box('Hướng giấy', h('div', { class: 'psCtl' }, rP, rL), flip))), note);
      sync(); close = this.modal(CAD.t('Thiết lập trang') + ' — ' + o.title, body, [['Xem trước…', () => { preview(); return false; }], ['Huỷ', () => { setTimeout(() => o.back(null), 0); }], ['OK', () => { if (S.t === 4 && !S.win) { app.print('Chưa chọn cửa sổ in.', 'err'); return false; } Promise.race([busy, new Promise((r) => { setTimeout(r, busy ? 4000 : 0); })]).then(() => { asked = '-'; o.back(S); }); }, true]], () => { setTimeout(() => o.back(null), 0); });
      return close;
    },
  });
})(globalThis.CAD = globalThis.CAD || {});
