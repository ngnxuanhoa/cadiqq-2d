/* CADIQQ - Giao diện bảng kiểu nét in: trình sửa (.ctb), quản lý bảng, xem trước bản in */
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
      for (let c = 1; c <= 255; c++) list.append(h('option', { value: c, style: `border-left:16px solid ${CAD.ACI[c]};padding-left:6px` }, CAD.t('Màu') + ' ' + c));
      list.options[0].selected = true;
      const name = h('input', { type: 'text', value: T.name.replace(/\.ctb$/i, ''), maxlength: 100, 'data-noi18n': true }), desc = h('input', { type: 'text', value: T.desc || '', 'data-noi18n': true });
      const form = h('div', { class: 'ctbForm' }), sel = () => [...list.selectedOptions].map((o) => T.st[o.value - 1]);
      const same = (L, k) => (L.every((s) => s[k] === L[0][k]) ? L[0][k] : undefined);
      const put = (k, v) => { for (const s of sel()) s[k] = v; };
      const pick = (k, opts, fn) => { const s = h('select'); for (const [v, l, raw] of opts) s.append(h('option', { value: v, 'data-noi18n': !!raw }, l)); const v = same(sel(), k); s.value = v === undefined ? '' : String(v); s.addEventListener('change', () => { put(k, +s.value); if (fn) fn(); }); return s; };
      const mm = (p) => (p.length ? '' : ' ————'), row = I({}).row;
      const draw = () => {
        form.innerHTML = ''; const L = sel(); if (!L.length) { form.append(h('p', { class: 'muted' }, 'Chọn một hoặc nhiều màu ở danh sách bên trái.')); return; }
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
          row('Kiểu tô', pick('fill', [[73, 'Theo đối tượng'], ...P.FILLS.map((n, i) => [64 + i, n, 1])])), h('p', { class: 'muted' }, CAD.t(`Đang sửa ${L.length} màu. Ô trống: các màu chọn khác nhau.`)));
      };
      list.addEventListener('change', draw); draw();
      const all = h('button', { class: 'btn', type: 'button', onclick: () => { for (const o of list.options) o.selected = true; draw(); } }, 'Chọn mọi màu');
      const close = this.modal('Sửa bảng kiểu nét in', h('div', { class: 'ctbDlg' }, h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', {}, 'Tên bảng'), name), h('div', { class: 'field' }, h('label', {}, 'Ghi chú'), desc)), h('div', { class: 'ctbBody' }, h('div', {}, list, h('div', { style: 'margin-top:6px' }, all)), form),
        h('p', { class: 'muted' }, 'Bảng được lưu trong thư mục của CADIQQ, tệp của AutoCAD giữ nguyên. Đối tượng dùng màu RGB không theo bảng nét, như AutoCAD.')), [
        ['Huỷ', () => { done = null; }],
        ['Lưu', () => {
          const n = name.value.trim() + '.ctb'; if (!P.okName(n)) { app.print('Tên bảng nét không hợp lệ.', 'err'); return false; }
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
      const fresh = async () => { const T = await get(); if (!T) return; const U = P.clone(T); let i = 1; while (L.some((o) => o.name.toUpperCase() === `MYSTYLE${i}.CTB`)) i++; U.name = `MyStyle${i}.ctb`; U.fresh = true; this.ctbEditor(U, again); };
      const fi = h('input', { type: 'file', accept: '.ctb', multiple: true, style: 'display:none' }); fi.addEventListener('change', async () => { const n = await app.loadCtbFiles([...fi.files]); again(n); });
      const save = async () => { const T = await get(); if (!T) return; const u = await P.write(T); if (nat) { const r = await nat.saveFile({ name: T.name, data: u, filters: [{ name: 'CTB', extensions: ['ctb'] }] }); if (r && r.path) app.print(CAD.t(`Đã xuất ${r.name}`), 'ok'); } else app.download(new Blob([u]), T.name); };
      const del = async () => { const o = cur(); if (!o || o.src !== 'user') { app.print('Chỉ xoá được bảng nét của CADIQQ.', 'err'); return; } if (!confirm(CAD.t(`Xoá bảng nét "${o.name}"?`))) return; await P.remove(o.name); again(); };
      ls.addEventListener('dblclick', edit); ls.addEventListener('change', () => { this._ctbSel = ls.value; });
      this.modal('Bảng kiểu nét in (STYLESMANAGER)', h('div', { style: 'display:flex;gap:10px' }, ls, h('div', { class: 'optBtns' }, B('Sửa…', edit), B('Tạo từ bảng này…', fresh), B('Nhập tệp .ctb…', () => fi.click()), B('Xuất ra tệp…', save), B('Xoá', del), paths(nat))), [['Đóng', () => { if (back) setTimeout(back, 0); }, true]], () => { if (back) back(); });
      function paths(n) { return n && n.openDir ? B('Mở thư mục', () => n.openDir('ctb')) : null; }
    },
    /** Xem trước bản in: tờ giấy đúng tỉ lệ, lăn chuột để phóng; Esc / nhấp phải để đóng. back(in ngay?) */
    plotPreview(pg, o = {}) {
      const url = URL.createObjectURL(new Blob([pg.svg.replace(/^<svg([^>]*?) width="[^"]+" height="[^"]+"/, '<svg$1 width="' + pg.sw + 'mm" height="' + pg.sh + 'mm"')], { type: 'image/svg+xml' }));
      const W = window.innerWidth - 80, H = window.innerHeight - 110; let k = Math.min(W / pg.w, H / pg.h), ox = (window.innerWidth - pg.w * k) / 2, oy = 60 + (H - pg.h * k) / 2, drag = null;
      const im = h('img', { src: url, alt: '', draggable: false }), sheet = h('div', { class: 'pvSheet' }, im), box = h('div', { class: 'pvBox', role: 'dialog', tabindex: 0, 'aria-label': CAD.t('Xem trước bản in') });
      const lay = () => { const l = pg.off ? 5 + (+o.ox || 0) : (pg.w - pg.sw) / 2, b = pg.off ? 5 + (+o.oy || 0) : (pg.h - pg.sh) / 2; sheet.style.cssText = `left:${ox}px;top:${oy}px;width:${pg.w * k}px;height:${pg.h * k}px${o.flip ? ';transform:rotate(180deg)' : ''}`; im.style.cssText = `left:${l * k}px;bottom:${b * k}px;width:${pg.sw * k}px;height:${pg.sh * k}px`; };
      const end = (p) => { box.remove(); URL.revokeObjectURL(url); this.app.focusCanvas(); if (o.back) o.back(!!p); };
      box.append(sheet, h('div', { class: 'pvBar' }, h('b', {}, 'Xem trước bản in'), h('span', { class: 'muted' }, `${CAD.G.fmt(pg.w, 0)}×${CAD.G.fmt(pg.h, 0)} mm`), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary', onclick: () => end(true) }, 'In'), h('button', { class: 'btn', onclick: () => end(false) }, 'Đóng')));
      box.addEventListener('wheel', (e) => { e.preventDefault(); const f = Math.pow(1.0015, -e.deltaY), n = Math.max(0.2, Math.min(60, k * f)); ox = e.clientX - ((e.clientX - ox) * n) / k; oy = e.clientY - ((e.clientY - oy) * n) / k; k = n; lay(); }, { passive: false });
      box.addEventListener('mousedown', (e) => { if (e.target.closest('.pvBar')) return; e.preventDefault(); if (e.button === 2) return; drag = { x: e.clientX - ox, y: e.clientY - oy }; });
      box.addEventListener('mousemove', (e) => { if (drag) { ox = e.clientX - drag.x; oy = e.clientY - drag.y; lay(); } }); box.addEventListener('mouseup', () => { drag = null; }); box.addEventListener('contextmenu', (e) => { e.preventDefault(); end(false); });
      box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Enter') end(false); });
      document.body.append(box); lay(); box.focus();
    },
  });
})(globalThis.CAD = globalThis.CAD || {});
