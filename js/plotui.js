/* CADIQQ - Giao diện bảng kiểu nét in: trình sửa (.ctb, .stb), quản lý bảng, xem trước bản in */
(function (CAD) {
  'use strict';
  if (!CAD.UI) return;
  const h = CAD.h, S = () => CAD.PStyle;
  const SRC = { user: 'của CADIQQ', dir: 'thư mục thêm', acad: 'của AutoCAD', built: 'có sẵn' };
  Object.assign(CAD.UI.prototype, {
    /** Sửa bảng nét T; back(tên | null): gọi khi đóng (tên bảng vừa lưu) */
    ctbEditor(T0, back) {
      const app = this.app, P = S(), T = P.clone(T0), I = CAD.optInputs; let done = null;
      const list = h('select', { multiple: true, size: 18, class: 'ctbList', 'data-noi18n': true, 'aria-label': CAD.t('Màu') });
      const N = !!T.named, ext = N ? '.stb' : '.ctb', fill = (at) => { list.innerHTML = ''; if (N) T.st.forEach((s, i) => list.append(h('option', { value: i + 1 }, s.name))); else for (let c = 1; c <= 255; c++) list.append(h('option', { value: c, style: `border-left:16px solid ${CAD.ACI[c]};padding-left:6px` }, CAD.t('Màu') + ' ' + c)); list.options[Math.min(at, list.options.length - 1)].selected = true; };
      fill(N && T.st.length > 1 ? 1 : 0);
      const name = h('input', { type: 'text', value: T.name.replace(/\.[cs]tb$/i, ''), maxlength: 100, 'data-noi18n': true }), desc = h('input', { type: 'text', value: T.desc || '', 'data-noi18n': true });
      const form = h('div', { class: 'ctbForm' }), sel = () => [...list.selectedOptions].map((o) => T.st[o.value - 1]);
      const same = (L, k) => (L.every((s) => s[k] === L[0][k]) ? L[0][k] : undefined);
      const put = (k, v) => { for (const s of sel()) s[k] = v; };
      const pick = (k, opts, fn) => { const s = h('select'); for (const [v, l, raw] of opts) s.append(h('option', { value: v, 'data-noi18n': !!raw }, l)); const v = same(sel(), k); s.value = v === undefined ? '' : String(v); s.addEventListener('change', () => { put(k, +s.value); if (fn) fn(); }); return s; };
      const mm = (p) => (p.length ? '' : ' ————'), row = I({}).row;
      const draw = () => {
        form.innerHTML = ''; const L = sel(); if (!L.length) { form.append(h('p', { class: 'muted' }, N ? 'Chọn một hoặc nhiều kiểu ở danh sách bên trái.' : 'Chọn một hoặc nhiều màu ở danh sách bên trái.')); return; }
        if (N && L.includes(T.st[0])) { form.append(h('p', { class: 'muted' }, 'Kiểu Normal in đúng như đối tượng, không sửa được (như AutoCAD).')); return; }
        const col = same(L, 'col'), cs = h('select', {}, h('option', { value: 'o' }, 'Theo đối tượng'), h('option', { value: 'k' }, 'Đen'), h('option', { value: 'c' }, 'Màu khác')), cp = h('input', { type: 'color', value: col || '#000000' });
        cs.value = col === undefined ? '' : col === null ? 'o' : col === '#000000' ? 'k' : 'c'; cp.style.display = cs.value === 'c' ? '' : 'none';
        cs.addEventListener('change', () => { put('col', cs.value === 'o' ? null : cs.value === 'k' ? '#000000' : cp.value); cp.style.display = cs.value === 'c' ? '' : 'none'; }); cp.addEventListener('input', () => put('col', cp.value));
        const bit = (b) => { const s = h('select', {}, h('option', { value: 1 }, 'Bật'), h('option', { value: 0 }, 'Tắt')), v = L.every((q) => !!(q.pol & b) === !!(L[0].pol & b)); s.value = v ? (L[0].pol & b ? '1' : '0') : ''; s.addEventListener('change', () => { for (const q of sel()) q.pol = s.value === '1' ? q.pol | b : q.pol & ~b; }); return s; };
        const scr = same(L, 'scr'), sc = h('input', { type: 'number', min: 0, max: 100, step: 1, value: scr === undefined ? '' : scr, style: 'width:80px' }); sc.addEventListener('change', () => { const v = parseFloat(sc.value); if (isFinite(v)) { sc.value = Math.max(0, Math.min(100, Math.round(v))); put('scr', +sc.value); } });
        const lws = T.lws.map((v, i) => [v, i + 1]).sort((a, b) => a[0] - b[0]);
        form.append(row('Màu in', h('span', { class: 'optCol' }, cs, cp)), row('Hoà màu (dither)', bit(1)), row('Thang xám', bit(2)), row('Độ đậm (%)', sc),
          row('Kiểu nét', pick('lt', [[31, 'Theo đối tượng'], ...P.LT.map(([n, p], i) => [i, n + mm(p), 1])])),
          row('Bề dày nét', pick('lw', [[0, 'Theo đối tượng'], ...lws.map(([v, i]) => [i, v.toFixed(2) + ' mm', 1])])),
          row('Đầu nét', pick('end', [[4, 'Theo đối tượng'], ...P.ENDS.map((n, i) => [i, n, 1])])), row('Góc nối', pick('join', [[5, 'Theo đối tượng'], ...P.JOINS.map((n, i) => [i, n, 1])])),
          row('Kiểu tô', pick('fill', [[73, 'Theo đối tượng'], ...P.FILLS.map((n, i) => [64 + i, n, 1])])), h('p', { class: 'muted' }, CAD.t(N ? `Đang sửa ${L.length} kiểu. Ô trống: các kiểu chọn khác nhau.` : `Đang sửa ${L.length} màu. Ô trống: các màu chọn khác nhau.`)));
      };
      list.addEventListener('change', draw); draw();
      const all = h('button', { class: 'btn', type: 'button', onclick: () => { for (const o of list.options) o.selected = true; draw(); } }, 'Chọn mọi màu');
      // bảng theo tên: thêm, đổi tên, xoá kiểu
      const okSt = (n, s) => { const v = String(n || '').trim(); if (!v || v.length > 255 || /[^\x20-\xff]|[<>\/\\":;?*|,=`{}]/.test(v) || T.st.some((q) => q !== s && P.same(q.name, v)) || /^by(layer|block)$/i.test(v)) { app.print('Tên kiểu không hợp lệ hoặc đã có (chỉ dùng chữ không dấu, số, khoảng trắng).', 'err'); return null; } return v; };
      const nmI = h('input', { type: 'text', maxlength: 255, 'data-noi18n': true, style: 'width:100%' }), syncN = () => { const L = sel(); nmI.disabled = L.length !== 1 || L[0] === T.st[0]; nmI.value = L.length === 1 ? L[0].name : ''; };
      nmI.addEventListener('change', () => { const s = sel()[0], v = s && okSt(nmI.value, s); if (!v) { syncN(); return; } s.name = v; fill(T.st.indexOf(s)); draw(); });
      const addS = () => { let i = 1; while (T.st.some((q) => P.same(q.name, 'Style ' + i))) i++; const src = sel()[0]; T.st.push(Object.assign({}, src || P.makeNamed('a.stb').st[0], { name: 'Style ' + i })); fill(T.st.length - 1); draw(); syncN(); };
      const delS = () => { const L = new Set(sel()); L.delete(T.st[0]); if (!L.size) return; T.st = T.st.filter((s) => !L.has(s)); fill(0); draw(); syncN(); };
      const side = N ? h('div', { style: 'margin-top:6px;display:grid;gap:6px' }, nmI, h('div', { class: 'optRow' }, h('button', { class: 'btn', type: 'button', onclick: addS }, 'Thêm kiểu'), h('button', { class: 'btn', type: 'button', onclick: delS }, 'Xoá kiểu'))) : h('div', { style: 'margin-top:6px' }, all); if (N) { list.addEventListener('change', syncN); syncN(); }
      const close = this.modal('Sửa bảng kiểu nét in', h('div', { class: 'ctbDlg' }, h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', {}, 'Tên bảng'), name), h('div', { class: 'field' }, h('label', {}, 'Ghi chú'), desc)), h('div', { class: 'ctbBody' }, h('div', {}, list, side), form),
        h('p', { class: 'muted' }, N ? 'Bảng được lưu trong thư mục của CADIQQ, tệp của AutoCAD giữ nguyên. Gán kiểu cho layer ở hộp Layer, cho đối tượng ở bảng Thuộc tính hoặc lệnh PLOTSTYLE.' : 'Bảng được lưu trong thư mục của CADIQQ, tệp của AutoCAD giữ nguyên. Đối tượng dùng màu RGB không theo bảng nét, như AutoCAD.')), [
        ['Huỷ', () => { done = null; }],
        ['Lưu', () => {
          const n = name.value.trim() + ext; if (!P.okName(n)) { app.print('Tên bảng nét không hợp lệ.', 'err'); return false; }
          (async () => {
            if (n.toUpperCase() !== T0.name.toUpperCase() || T0.fresh) { const ex = (await P.list()).find((o) => o.name.toUpperCase() === n.toUpperCase()); if (ex && !confirm(CAD.t(`Đã có bảng nét "${ex.name}". Thay bằng bảng này?`))) return; }
            delete T.fresh; T.name = n; T.desc = desc.value; let r = null; try { r = await P.save(T); } catch (e) { r = null; }
            if (!r) { app.print(CAD.t(`Không lưu được bảng nét "${n}".`), 'err'); return; }
            app.print(CAD.t(`Đã lưu bảng nét "${n}".`), 'ok'); close(); if (back) back(n);
          })(); return false;
        }, true]], () => { if (back) back(null); });
    },
    /** Quản lý bảng nét: tạo, sửa, nhập, xuất, xoá */
    async ctbManager(back) {
      const app = this.app, P = S(), nat = window.cadNative || null; P.forget(); const L = await P.list();
      const ls = h('select', { size: 14, class: 'optList', style: 'width:340px', 'data-noi18n': true }); for (const o of L) ls.append(h('option', { value: o.name }, `${o.name}  —  ${CAD.t(SRC[o.src] || '')}`)); ls.value = this._ctbSel && L.some((o) => o.name === this._ctbSel) ? this._ctbSel : L[0].name;
      const again = (n) => { if (n) this._ctbSel = n; this.ctbManager(back); }, cur = () => L.find((o) => o.name === ls.value), B = (t, fn) => h('button', { class: 'btn', onclick: fn }, t);
      const get = async () => { try { const T = await P.load(ls.value, true); if (T) return T; } catch (e) { app.print(CAD.t(`Không đọc được bảng nét "${ls.value}"`) + ': ' + CAD.t(String(e.message || e)), 'err'); return null; } app.print(CAD.t(`Không đọc được bảng nét "${ls.value}"`), 'err'); return null; };
      const edit = async () => { const T = await get(); if (T) this.ctbEditor(T, again); };
      const fresh = async () => { const T = await get(); if (!T) return; const U = P.clone(T), x = T.named ? '.stb' : '.ctb'; let i = 1; while (L.some((o) => o.name.toUpperCase() === `MYSTYLE${i}${x}`.toUpperCase())) i++; U.name = `MyStyle${i}${x}`; U.fresh = true; this.ctbEditor(U, again); };
      const fi = h('input', { type: 'file', accept: '.ctb,.stb', multiple: true, style: 'display:none' }); fi.addEventListener('change', async () => { const n = await app.loadCtbFiles([...fi.files]); again(n); });
      const save = async () => { const T = await get(); if (!T) return; const u = await P.write(T); if (nat) { const r = await nat.saveFile({ name: T.name, data: u, filters: [T.named ? { name: 'STB', extensions: ['stb'] } : { name: 'CTB', extensions: ['ctb'] }] }); if (r && r.path) app.print(CAD.t(`Đã xuất ${r.name}`), 'ok'); } else app.download(new Blob([u]), T.name); };
      const del = async () => { const o = cur(); if (!o || o.src !== 'user') { app.print('Chỉ xoá được bảng nét của CADIQQ.', 'err'); return; } if (!confirm(CAD.t(`Xoá bảng nét "${o.name}"?`))) return; await P.remove(o.name); again(); };
      ls.addEventListener('dblclick', edit); ls.addEventListener('change', () => { this._ctbSel = ls.value; });
      this.modal('Bảng kiểu nét in (STYLESMANAGER)', h('div', { style: 'display:flex;gap:10px' }, ls, h('div', { class: 'optBtns' }, B('Sửa…', edit), B('Tạo từ bảng này…', fresh), B('Nhập tệp .ctb, .stb…', () => fi.click()), B('Xuất ra tệp…', save), B('Xoá', del), paths(nat))), [['Đóng', () => { if (back) setTimeout(back, 0); }, true]], () => { if (back) back(); });
      function paths(n) { return n && n.openDir ? B('Mở thư mục', () => n.openDir('ctb')) : null; }
    },
    /** Xem trước bản in như AutoCAD: thanh công cụ dưới thanh tiêu đề, tờ giấy đúng tỉ lệ. Lăn chuột: phóng; kéo: dời; nhấp phải: menu; Enter / Esc: đóng.
     *  o.cfg: thiết lập in (ghi ở thanh dưới); o.back(việc): 'plot' in ngay | 'setup' về hộp thoại in | '' đóng */
    plotPreview(pg, o = {}) {
      document.querySelectorAll('.pvBox').forEach((x) => x.remove()); const app = this.app, c = o.cfg || {}, G = CAD.G, t = (s) => CAD.t(s), LY = CAD.Layout, TRUE = 96 / 25.4; // px màn hình cho 1 mm: 100%
      const url = URL.createObjectURL(new Blob([pg.svg.replace(/^<svg([^>]*?) width="[^"]+" height="[^"]+"/, `<svg$1 width="${pg.sw}mm" height="${pg.sh}mm"`)], { type: 'image/svg+xml' }));
      const im = h('img', { src: url, alt: '', draggable: false }), sheet = h('div', { class: 'pvSheet' }, im), rub = h('div', { class: 'pvRub' }), area = h('div', { class: 'pvArea' }, sheet, rub);
      const IC = { print: '<path d="M7 9V3h10v6M7 17H4V9h16v8h-3"/><path d="M7 14h10v7H7z"/>', setup: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', pan: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>', win: '<path d="M3 3h12v9H3z" stroke-dasharray="2 2"/><circle cx="15" cy="14" r="4"/><path d="M18 17l3 4"/>', plus: '<circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6M7 10h6M10 7v6"/>', minus: '<circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6M7 10h6"/>', fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8.5" width="8" height="7"/>', close: '<path d="M5 5l14 14M19 5L5 19"/>' };
      const B = (ic, l, title, fn, cls = '') => h('button', { class: 'pvBtn ' + cls, type: 'button', title, onclick: () => { fn(); if (box.isConnected) box.focus(); } }, h('span', { class: 'pvIc', html: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${IC[ic]}</svg>` }), l ? h('span', {}, l) : null);
      const pct = h('button', { class: 'pvBtn pvPct', type: 'button', title: 'Cỡ thật (100%)', 'data-noi18n': true, onclick: () => { zoomTo(TRUE); box.focus(); } }), bPan = B('pan', 'Kéo', 'Kéo tờ giấy bằng chuột trái', () => setTool('pan')), bWin = B('win', 'Phóng cửa sổ', 'Quét một vùng để phóng to (W)', () => setTool('win'));
      const bar = h('div', { class: 'pvBar', role: 'toolbar' }, B('print', 'In', 'In theo thiết lập này', () => end('plot'), 'pri'), o.setup !== false ? B('setup', 'Thiết lập in…', 'Về hộp thoại in', () => end('setup')) : null, h('i', { class: 'pvSep' }), bPan, bWin, h('i', { class: 'pvSep' }),
        B('minus', '', 'Thu nhỏ (−)', () => step(1 / 1.25)), pct, B('plus', '', 'Phóng to (+)', () => step(1.25)), B('fit', 'Vừa trang', 'Hiện cả tờ giấy (F)', () => fit()), h('span', { class: 'pvTitle' }, 'Xem trước bản in'), B('close', 'Đóng', 'Đóng (Esc)', () => end('')));
      const L = app.doc.curLayout(), info = [L ? L.name : 'Model', `${G.fmt(pg.w, 0)}×${G.fmt(pg.h, 0)} mm`, `${t('Tỉ lệ')} ${LY.scaleLabel(pg.s)}`, `${t('Bảng nét in')}: ${c.ctb && (c.pf == null || c.pf & 32) ? c.ctb : t('Không dùng')}`, ...(c.mono ? [t('In đen trắng')] : []), `${t('Máy in')}: ${c.printer === '#PDF' ? t('Lưu ra file PDF') : c.printer || t('Máy in mặc định của Windows')}`];
      const box = h('div', { class: 'pvBox', role: 'dialog', tabindex: 0, 'aria-label': t('Xem trước bản in') }, bar, area, h('div', { class: 'pvInfo', 'data-noi18n': true }, ...info.map((x) => h('span', {}, x))));
      let k = 1, ox = 0, oy = 0, fitted = true, tool = 'pan', drag = null, idle = 0, k0 = 1; const R = () => area.getBoundingClientRect();
      /** Vẽ lại hẳn ở độ phóng hiện tại (nét sắc); trong lúc lăn chuột chỉ co giãn hình đang có cho mượt */
      const sharp = () => { k0 = k; const l = pg.x, b = pg.y; sheet.style.width = pg.w * k + 'px'; sheet.style.height = pg.h * k + 'px'; im.style.cssText = `left:${l * k}px;bottom:${b * k}px;width:${pg.sw * k}px;height:${pg.sh * k}px${c.flip ? `;transform-origin:${(pg.w / 2 - l) * k}px ${(pg.sh - (pg.h / 2 - b)) * k}px;transform:rotate(180deg)` : ''}`; place(); };
      const place = () => { sheet.style.transform = `translate(${ox}px,${oy}px)` + (k !== k0 ? ` scale(${k / k0})` : ''); pct.textContent = Math.round((k / TRUE) * 100) + '%'; };
      const zoomAt = (x, y, n) => { n = Math.max(0.1, Math.min(60, n)); ox = x - ((x - ox) * n) / k; oy = y - ((y - oy) * n) / k; k = n; fitted = false; place(); clearTimeout(idle); idle = setTimeout(sharp, 140); };
      const zoomTo = (n) => { const r = R(); zoomAt(r.width / 2, r.height / 2, n); }, step = (f) => zoomTo(k * f);
      const fit = () => { const r = R(), m = 28; k = Math.max(0.05, Math.min((r.width - 2 * m) / pg.w, (r.height - 2 * m) / pg.h)); ox = (r.width - pg.w * k) / 2; oy = (r.height - pg.h * k) / 2; fitted = true; clearTimeout(idle); sharp(); };
      const setTool = (n) => { tool = n; bPan.classList.toggle('on', n === 'pan'); bWin.classList.toggle('on', n === 'win'); area.classList.toggle('win', n === 'win'); };
      const onSize = () => { const b = document.getElementById('titlebar'), y = b && !b.classList.contains('hidden') ? b.getBoundingClientRect().bottom : 0; box.style.top = y + 'px'; if (fitted) fit(); }; // chừa thanh tiêu đề: nút của cửa sổ Windows nằm đè lên trang
      const end = (what) => { clearTimeout(idle); window.removeEventListener('resize', onSize); document.body.classList.remove('pvOpen'); document.querySelectorAll('.pickMenu').forEach((m) => m.remove()); box.remove(); URL.revokeObjectURL(url); app.focusCanvas(); if (o.back) o.back(what); };
      const at = (e) => { const r = R(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      area.addEventListener('wheel', (e) => { e.preventDefault(); const p = at(e); zoomAt(p.x, p.y, k * Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 33 : 1) * (app.opt && app.opt.zoomRev ? -1 : 1))); }, { passive: false });
      area.addEventListener('pointerdown', (e) => { if (e.button === 2) return; e.preventDefault(); box.focus(); const p = at(e); area.setPointerCapture(e.pointerId); drag = tool === 'win' && e.button === 0 ? { w: p } : { x: p.x - ox, y: p.y - oy }; if (!drag.w) area.classList.add('drag'); });
      area.addEventListener('pointermove', (e) => { if (!drag) return; const p = at(e); if (drag.w) rub.style.cssText = `display:block;left:${Math.min(p.x, drag.w.x)}px;top:${Math.min(p.y, drag.w.y)}px;width:${Math.abs(p.x - drag.w.x)}px;height:${Math.abs(p.y - drag.w.y)}px`; else { ox = p.x - drag.x; oy = p.y - drag.y; fitted = false; place(); } });
      area.addEventListener('pointerup', (e) => {
        const g = drag; drag = null; area.classList.remove('drag'); rub.style.display = 'none'; if (!g || !g.w) return; const p = at(e), w = Math.abs(p.x - g.w.x), hh = Math.abs(p.y - g.w.y); if (w < 6 || hh < 6) return;
        const r = R(), n = Math.min(60, k * Math.min(r.width / w, r.height / hh)), cx = (p.x + g.w.x) / 2, cy = (p.y + g.w.y) / 2; ox = r.width / 2 - ((cx - ox) * n) / k; oy = r.height / 2 - ((cy - oy) * n) / k; k = n; fitted = false; sharp(); setTool('pan');
      });
      area.addEventListener('dblclick', () => fit());
      box.addEventListener('contextmenu', (e) => {
        e.preventDefault(); const r = app.view.canvas.getBoundingClientRect(); this.pickMenu(e.clientX - r.left, e.clientY - r.top, [['Đóng', () => end('')], ['In', () => end('plot')], ['Kéo', () => setTool('pan'), tool === 'pan'], ['Phóng cửa sổ', () => setTool('win'), tool === 'win'], ['Vừa trang', () => fit()], ['Cỡ thật (100%)', () => zoomTo(TRUE)]].map(([l, act, on]) => ({ label: t(l), act, on })));
      });
      box.addEventListener('keydown', (e) => {
        e.stopPropagation(); if (e.key === 'Tab') return; const key = e.key.toLowerCase(), mv = { arrowleft: [60, 0], arrowright: [-60, 0], arrowup: [0, 60], arrowdown: [0, -60] }[key];
        if (key === 'escape' && tool === 'win') setTool('pan'); else if (key === 'escape' || (key === 'enter' && e.target === box)) end(''); else if (key === '+' || key === '=') step(1.25); else if (key === '-') step(1 / 1.25); else if (key === 'f' || key === 'home') fit(); else if (key === 'w') setTool('win'); else if ((e.ctrlKey || e.metaKey) && key === 'p') { e.preventDefault(); end('plot'); } else if (mv) { ox += mv[0]; oy += mv[1]; fitted = false; place(); } else if (key !== 'enter' && key !== ' ') return; else if (e.target !== box) return; e.preventDefault();
      });
      window.addEventListener('resize', onSize); document.body.classList.add('pvOpen'); document.body.append(box); setTool('pan'); onSize(); box.focus();
    },
  });
})(globalThis.CAD = globalThis.CAD || {});
