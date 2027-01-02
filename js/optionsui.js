/* CADIQQ - Hộp thoại OPTIONS: nhiều thẻ như AutoCAD (giá trị và cách áp dụng: options.js) */
(function (CAD) {
  'use strict';
  if (!CAD.UI) return; const DEF = CAD.Options.DEF;
  /* ================== Hộp thoại ================== */
  const h = CAD.h;
  /** Các ô nhập gắn với bản nháp o (đối tượng giá trị) */
  const inputs = (o) => {
    const T = {
      row: (l, el, note) => h('div', { class: 'optRow' }, h('label', {}, l), el, note ? h('small', { class: 'muted' }, note) : null),
      chk: (l, k, cb) => { const c = h('input', { type: 'checkbox' }); c.checked = !!o[k]; c.addEventListener('change', () => { o[k] = c.checked; if (cb) cb(); }); return h('label', { class: 'chk' }, c, l); },
      sel: (k, L, cb) => { const s = h('select'); for (const [v, l, raw] of L) s.append(h('option', { value: v, 'data-noi18n': !!raw }, l)); s.value = String(o[k]); s.addEventListener('change', () => { o[k] = s.value; if (cb) cb(); }); return s; },
      num: (k, unit) => { const [a, b, i] = (DEF[k] || [0, [0, 1e9]])[1], x = h('input', { type: 'number', min: a, max: b, step: i ? 1 : 'any', value: o[k], style: 'width:80px' }); x.addEventListener('change', () => { const v = parseFloat(x.value); o[k] = isFinite(v) ? Math.max(a, Math.min(b, i ? Math.round(v) : v)) : o[k]; x.value = o[k]; }); return h('span', {}, x, unit ? ' ' : null, unit || null); },
      rng: (k) => { const [a, b] = DEF[k][1], x = h('input', { type: 'range', min: a, max: b, value: o[k] }), n = h('span', { class: 'optNum' }, String(o[k])); x.addEventListener('input', () => { o[k] = +x.value; n.textContent = x.value; }); return h('span', { class: 'optRng' }, x, n); },
      col: (k, L, auto) => { const none = () => (auto ? auto() : '#e6edf3'), p = h('input', { type: 'color', value: o[k] || none() }); p.addEventListener('input', () => { o[k] = p.value; }); return h('span', { class: 'optCol' }, p, ...(L || []).map(([c, t]) => h('button', { class: 'btn', type: 'button', onclick: () => { o[k] = c; p.value = c || none(); } }, t))); },
      box: (t, ...k) => h('fieldset', { class: 'optBox' }, h('legend', {}, t), ...k),
    };
    return T;
  };
  CAD.optInputs = inputs;

  Object.assign(CAD.UI.prototype, {
    /** Thẻ Phím tắt: sửa thẳng vào bản nháp o.keys */
    keysPane(o) {
      const Ky = CAD.Keys, C = CAD.Commands, box = h('div', {}), tb = h('table', { class: 'keyTbl' }), msg = h('p', { class: 'keyMsg' }), extra = []; let stop = null;
      const say = (s, bad) => { msg.textContent = s ? CAD.t(s) : ''; msg.classList.toggle('err', !!bad); };
      const name = (a) => CAD.t(Ky.ACTS[a] || a.replace('!', ''));
      /** Chờ người dùng bấm tổ hợp mới; old: tổ hợp được thay */
      const wait = (b, a, old) => {
        if (stop) stop(); const was = b.textContent; b.classList.add('wait'); b.textContent = CAD.t('Bấm phím…'); say('Bấm tổ hợp phím muốn dùng, Esc để thôi.');
        const key = (ev) => {
          ev.preventDefault(); ev.stopImmediatePropagation(); if (ev.key === 'Escape') { stop(); say(''); return; } if (ev.repeat || ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(ev.key)) return;
          const c = Ky.of(ev), no = Ky.why(c); if (no) { say(no, true); return; } stop();
          if (old && old !== c) Ky.bind(o.keys, old, ''); const prev = Ky.bind(o.keys, c, a); draw(); say(prev ? `Phím ${Ky.show(c)} trước đó dùng cho "${name(prev)}", nay chuyển sang "${name(a)}".` : '');
        };
        stop = () => { window.removeEventListener('keydown', key, true); b.removeEventListener('blur', stop); b.classList.remove('wait'); b.textContent = was; stop = null; };
        window.addEventListener('keydown', key, true); b.addEventListener('blur', stop); b.focus();
      };
      const draw = () => {
        if (stop) stop(); tb.textContent = ''; const use = Ky.all(o.keys).map((x) => x[1]);
        for (const a of new Set([...extra, ...use.filter((x) => !Ky.ACTS[x]), ...Object.keys(Ky.ACTS)])) {
          const L = Ky.combos(o.keys, a), cell = h('td', {}), n = a.replace('!', '').split(' ')[0], d = !Ky.ACTS[a] && C.COMMANDS[n] ? C.COMMANDS[n].desc : '';
          for (const c of L) { const b = h('button', { class: 'btn keyBtn', type: 'button', title: 'Bấm để đổi phím', onclick: () => wait(b, a, c) }, h('span', { 'data-noi18n': true }, Ky.show(c))); cell.append(b, h('button', { class: 'btn keyX', type: 'button', title: 'Bỏ phím này', 'aria-label': 'Bỏ phím này', onclick: () => { Ky.bind(o.keys, c, ''); if (!Ky.ACTS[a] && !extra.includes(a)) extra.unshift(a); draw(); say(''); } }, '×')); }
          const add = h('button', { class: 'btn keyBtn', type: 'button', title: 'Thêm một phím tắt', onclick: () => wait(add, a, null) }, L.length ? '+' : 'Đặt phím'); if (L.length) add.style.minWidth = '0'; cell.append(add);
          tb.append(h('tr', { 'data-act': a }, h('td', {}, h('span', { 'data-noi18n': true }, name(a)), d ? h('small', {}, d) : null), cell));
        }
      };
      const inp = h('input', { type: 'text', list: 'keyCmds', placeholder: 'Lệnh muốn gắn phím, ví dụ LINE hoặc ZOOM W' }), dl = h('datalist', { id: 'keyCmds', 'data-noi18n': true }, ...Object.keys(C.COMMANDS).sort().map((n) => h('option', { value: n })));
      const more = () => { const a = Ky.parse(inp.value); if (!a) { say('Không có lệnh này.', true); return; } if (!Ky.ACTS[a] && !extra.includes(a)) extra.unshift(a); inp.value = ''; draw(); const r = [...tb.rows].find((x) => x.dataset.act === a); r.scrollIntoView({ block: 'nearest' }); const b = r.querySelectorAll('.keyBtn'); wait(b[b.length - 1], a, null); };
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); more(); } });
      draw(); box.append(h('div', { class: 'keyTop' }, inp, dl, h('button', { class: 'btn', type: 'button', onclick: more }, 'Thêm phím cho lệnh'), h('button', { class: 'btn', type: 'button', onclick: () => { o.keys = {}; extra.length = 0; draw(); say('Đã lấy lại bảng phím gốc. Bấm OK hoặc Áp dụng để dùng.'); } }, 'Về mặc định')), msg, tb);
      return box;
    },
    /** OPTIONS: tab = thẻ mở đầu tiên */
    async optionsDialog(tab) {
      const app = this.app, nat = window.cadNative || null, O = CAD.Options; let o = JSON.parse(JSON.stringify(app.opt));
      const st = { grid: app.tog.grid, lwt: app.tog.lwt, osnap: app.tog.osnap, grp: app.pickGroup !== false, prec: +app.prec, step: app.snapSpacing, polar: String(app.polarInc), gl: app.view.glMode, lang: CAD.I18N ? CAD.I18N.lang : 'vi' };
      // hồ sơ = tuỳ chọn + các thiết lập ngoài app.opt (lưới, bắt điểm, ngôn ngữ…)
      const pack = () => Object.assign(O.clean(o), { st: Object.assign({}, st) }), unpack = (p) => { o = O.clean(p); for (const k of Object.keys(st)) if (p && p.st && typeof p.st[k] === typeof st[k]) st[k] = p.st[k]; };
      const paths = nat && nat.appPaths ? await nat.appPaths() : null, printers = nat && nat.printers ? await nat.printers() : [], ctbs = await CAD.PStyle.list({});
      let cur = tab || this._optTab || 'files'; const bar = h('div', { class: 'optTabs', role: 'tablist' }), pane = h('div', { class: 'optPane' });
      const commit = () => {
        o = O.clean(o); app.opt = JSON.parse(JSON.stringify(o)); app.pickGroup = st.grp; st.prec = +st.prec; if (st.prec >= 0) app.prec = Math.max(0, Math.min(8, Math.round(st.prec))); if (st.step > 0) app.snapSpacing = st.step; if (+st.polar > 0) app.polarInc = +st.polar;
        for (const k of ['grid', 'lwt', 'osnap']) app.tog[k] = st[k]; O.apply(app); app.applyToggles(); app.saveSettings(); if (app.view.glMode !== st.gl) app.view.setGLMode(['on', 'off'].includes(st.gl) ? st.gl : 'auto'); if (!o.asOn) app.asCancel(); CAD.PStyle.forget();
        if (CAD.I18N && st.lang !== CAD.I18N.lang) app.setLang(st.lang); if (!o.grips) app.view.hoverGrip = null; app.view.redraw(); this.refreshAll();
      };
      const dirList = (k, title, fixed) => {
        const T = h('div', {}); const draw = () => {
          T.innerHTML = ''; (fixed || []).forEach((p) => T.append(h('div', { class: 'optDir' }, h('span', { 'data-noi18n': true }, p), h('small', { class: 'muted' }, 'tự tìm'))));
          o[k].forEach((p, i) => T.append(h('div', { class: 'optDir' }, h('span', { 'data-noi18n': true }, p), h('button', { class: 'btn', title: 'Đưa lên', disabled: !i, onclick: () => { o[k].splice(i - 1, 0, o[k].splice(i, 1)[0]); draw(); } }, '↑'), h('button', { class: 'btn', title: 'Bỏ thư mục', onclick: () => { o[k].splice(i, 1); draw(); } }, '×'))));
          if (nat && nat.pickDir) T.append(h('button', { class: 'btn', onclick: async () => { const p = await nat.pickDir(); if (p && !o[k].includes(p)) { o[k].push(p); draw(); } } }, 'Thêm thư mục…'));
        };
        draw(); return h('details', { class: 'optTree', open: true }, h('summary', {}, title), T);
      };
      const place = (which, title) => h('details', { class: 'optTree', open: true }, h('summary', {}, title), h('div', { class: 'optDir' }, h('span', { 'data-noi18n': true }, paths[which]), h('button', { class: 'btn', onclick: () => nat.openDir(which) }, 'Mở thư mục')));
      const own = (k, l) => { const c = h('input', { type: 'checkbox' }); c.checked = !!st[k]; c.addEventListener('change', () => { st[k] = c.checked; }); return h('label', { class: 'chk' }, c, l); };
      const TABS = {
        files: ['Tệp', (I) => (paths ? h('div', { class: 'optFiles' }, dirList('dirCtb', 'Thư mục bảng nét in (.ctb, .stb)', paths.acadCtb), place('ctb', 'Bảng nét in lưu từ CADIQQ'), dirList('dirFont', 'Thư mục phông nét SHX', paths.acadFonts), place('fonts', 'Phông SHX đã nạp vào CADIQQ'), dirList('dirSup', 'Thư mục tìm bản vẽ tham chiếu và ảnh'), place('autosave', 'Thư mục tự lưu'), place('data', 'Thư mục dữ liệu của CADIQQ'))
          : h('p', { class: 'muted' }, 'Bản web không truy cập thư mục trên máy. Bảng nét in và phông nạp vào được giữ trong trình duyệt.'))],
        display: ['Hiển thị', (I) => h('div', { class: 'optGrid' }, I.box('Màu', I.row('Bảng màu giao diện', I.sel('theme', [['dark', 'Tối'], ['light', 'Sáng'], ['auto', 'Theo hệ điều hành']], () => show())), I.row('Nền mô hình', I.col('bg', [['', 'Theo bảng màu'], ['#1e232b', 'Tối'], ['#000000', 'Đen'], ['#ffffff', 'Trắng']], () => O.bgOf(o)[0])), I.row('Nền quanh tờ giấy', I.col('bgPaper', [['', 'Theo bảng màu']], () => O.bgOf(o)[1])), I.row('Con trỏ', I.col('crossCol', [['', 'Tự động']], () => app.view.ink))),
          I.box('Con trỏ', I.row('Cỡ dấu cộng (% màn hình)', I.rng('cross'))), I.box('Vùng vẽ', own('grid', CAD.Keys.tip(o.keys, 'Hiện lưới (F7)')), own('lwt', 'Hiện bề dày nét'), inputs(st).row('Số chữ số thập phân', inputs(st).sel('prec', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i, String(i), 1])))),
          I.box('Màn hình', h('button', { class: 'btn', onclick: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); } }, 'Bật / tắt toàn màn hình')))],
        save: ['Mở và lưu', (I) => h('div', { class: 'optGrid' }, I.box('Lưu tệp', I.row('Định dạng của bản vẽ mới', I.sel('saveFmt', [...[2018, 2013, 2010, 2007, 2004, 2000].map((y) => ['R' + y, `AutoCAD ${y} DXF`, 1]), ['R12', 'AutoCAD R12 DXF', 1], ...[2018, 2013, 2010, 2007, 2004, 2000].map((y) => ['DWG:ACAD' + y, `AutoCAD ${y} DWG`, 1])])), nat ? I.chk('Giữ bản cũ (.bak) mỗi lần lưu', 'bak') : null),
          I.box('An toàn tệp', I.chk('Tự lưu', 'asOn'), I.row('Tự lưu sau khi ngừng sửa', I.num('asSec', 'giây')), h('p', { class: 'muted' }, 'Tắt tự lưu thì lệnh RECOVER không lấy lại được bản vẽ khi máy tắt đột ngột.')), I.box('Khởi động', I.chk('Mở lại các bản vẽ của lần trước', 'restore'), h('p', { class: 'muted' }, 'Bản vẽ có thay đổi chưa lưu luôn được khôi phục.')),
          I.box('Mở tệp', h('button', { class: 'btn', onclick: () => leave(() => this.assocDialog()) }, 'Mở file DXF/DWG bằng CADIQQ…')))],
        plot: ['In và xuất', (I) => h('div', { class: 'optGrid' }, I.box('Mặc định cho bản vẽ mới', I.row('Bảng kiểu nét in', I.sel('ctb', [['', 'Không dùng'], ...ctbs.map((c) => [c.name, c.name, 1])])), I.row('Khổ giấy của mô hình', I.sel('paper', Object.keys(CAD.Layout.PAPERS).map((k) => [k, k, 1])))),
          I.box('Máy in', I.row('Máy in mặc định', I.sel('printer', [['', 'Máy in mặc định của Windows'], ['#PDF', 'Lưu ra file PDF'], ...printers.map((p) => [p.name, p.label, 1])]))),
          I.box('Bảng kiểu nét in', h('button', { class: 'btn', onclick: () => leave(() => this.ctbManager()) }, 'Quản lý bảng nét…'), paths ? h('button', { class: 'btn', style: 'margin-left:6px', onclick: () => nat.openDir('ctb') }, 'Mở thư mục') : null))],
        system: ['Hệ thống', (I) => h('div', { class: 'optGrid' }, I.box('Đồ hoạ', inputs(st).row('Vẽ bằng GPU (WebGL)', inputs(st).sel('gl', [['auto', 'Tự động'], ['on', 'Bật'], ['off', 'Tắt']]))), I.box('Ngôn ngữ', inputs(st).row('Ngôn ngữ giao diện', inputs(st).sel('lang', [['vi', 'Tiếng Việt', 1], ['en', 'English', 1]]))),
          nat ? I.box('Hỗ trợ DWG', h('button', { class: 'btn', onclick: () => leave(() => this.odaDialog({})) }, 'ODA File Converter…')) : null)],
        user: ['Thao tác', (I) => h('div', { class: 'optGrid' }, I.box('Chuột', I.row('Nhấp phải trong vùng vẽ', I.sel('rclick', [['enter', 'Như Enter (kết thúc / lặp lệnh)'], ['cancel', 'Huỷ lệnh đang chạy']])), I.chk('Nhấp đúp để sửa đối tượng', 'dbl'), I.row('Tốc độ thu phóng của con lăn', I.rng('zoomK')), I.chk('Đảo chiều con lăn', 'zoomRev')),
          I.box('Đơn vị', h('p', { class: 'muted' }, 'Đơn vị của bản vẽ đang mở, dùng khi chèn khối và tham chiếu.'), h('button', { class: 'btn', onclick: () => leave(() => app.runCommand('UNITS')) }, 'Đổi đơn vị…')))],
        draft: ['Vẽ chính xác', (I) => h('div', { class: 'optGrid' }, I.box('Dấu bắt điểm', own('osnap', CAD.Keys.tip(o.keys, 'Bắt điểm đối tượng (F3)')), I.chk('Hiện dấu bắt điểm', 'mark'), I.chk('Hiện tên điểm bắt', 'tip'), I.row('Màu dấu', I.col('snapCol', [['#ffd400', 'Mặc định']])), I.row('Cỡ dấu', I.rng('snap'))), I.box('Tầm bắt điểm', I.row('Quanh con trỏ (điểm ảnh)', I.rng('aper')), I.chk('Bắt cả khi con trỏ chạm vào đối tượng, còn cách xa điểm bắt', 'far')), I.box('Đường bao mặt cắt', I.row('Dung sai khe hở (HPGAPTOL)', I.num('gapTol'))),
          I.box('Lưới và góc', inputs(st).row('Bước lưới/SNAP', (() => { const x = h('input', { type: 'number', step: 'any', min: 0, value: st.step, style: 'width:80px' }); x.addEventListener('change', () => { const v = parseFloat(x.value); if (v > 0) st.step = v; else x.value = st.step; }); return x; })()), inputs(st).row('Góc POLAR', inputs(st).sel('polar', [5, 10, 15, 18, 22.5, 30, 45, 90].map((a) => [a, a + '°', 1])))), I.box('Chế độ bắt điểm', h('button', { class: 'btn', onclick: () => leave(() => this.osnapDialog()) }, 'Thiết lập bắt điểm…')))],
        select: ['Chọn đối tượng', (I) => h('div', { class: 'optGrid' }, I.box('Ô chọn', I.row('Cỡ ô chọn', I.rng('pick')), I.chk('Sáng đối tượng dưới con trỏ', 'hover')), I.box('Nút kéo (grip)', I.chk('Hiện nút kéo khi chọn đối tượng', 'grips'), I.row('Cỡ nút', I.rng('grip')), I.row('Màu nút', I.col('gripCol', [['#2f7cf6', 'Mặc định']])), I.row('Màu nút đang kéo', I.col('gripHot', [['#ff4d4d', 'Mặc định']]))),
          I.box('Cách chọn', I.chk('Chọn thêm vào tập đang chọn (tắt: giữ Shift để thêm)', 'pickadd'), own('grp', 'Chọn cả nhóm (GROUP)')))],
        keys: ['Phím tắt', () => this.keysPane(o)],
        profiles: ['Hồ sơ', () => {
          const box = h('div', {}); const draw = () => {
            const all = O.Prof.all(), names = Object.keys(all).sort((a, b) => a.localeCompare(b)), ls = h('select', { size: 9, class: 'optList', 'data-noi18n': true }); for (const n of names) ls.append(h('option', { value: n }, n)); if (names.length) ls.value = names[0];
            const nm = h('input', { type: 'text', maxlength: 60, placeholder: 'Tên hồ sơ mới', style: 'width:200px' }), need = () => { if (!ls.value) { app.print('Hãy chọn một hồ sơ.', 'err'); return null; } return ls.value; };
            const B = (t, fn) => h('button', { class: 'btn', onclick: fn }, t);
            const fi = h('input', { type: 'file', accept: '.json', style: 'display:none' }); fi.addEventListener('change', async () => { const f = fi.files[0]; if (!f) return; try { const j = JSON.parse(await f.text()); if (!j || j.cadiqq !== 'profile') throw new Error('x'); all[String(j.name || f.name.replace(/\.\w+$/, '')).slice(0, 60)] = Object.assign(O.clean(j.opt), j.opt && j.opt.st && typeof j.opt.st === 'object' ? { st: j.opt.st } : {}); O.Prof.put(all); draw(); } catch (e) { app.print('Tệp này không phải hồ sơ CADIQQ.', 'err'); } });
            box.innerHTML = ''; box.append(h('p', { class: 'muted' }, 'Hồ sơ giữ mọi tuỳ chọn trong hộp thoại này để đổi nhanh giữa các cách làm việc.'), h('div', { style: 'display:flex;gap:10px' }, ls, h('div', { class: 'optBtns' }, B('Dùng hồ sơ này', () => { const n = need(); if (n) { unpack(all[n]); show(); app.print(CAD.t(`Đã lấy hồ sơ "${n}". Bấm Áp dụng hoặc OK để dùng.`)); } }),
              B('Ghi đè bằng thiết lập đang chọn', () => { const n = need(); if (n) { all[n] = pack(); O.Prof.put(all); app.print(CAD.t(`Đã lưu hồ sơ "${n}".`), 'ok'); } }), B('Xoá hồ sơ', () => { const n = need(); if (n && confirm(CAD.t(`Xoá hồ sơ "${n}"?`))) { delete all[n]; O.Prof.put(all); draw(); } }),
              B('Xuất ra tệp…', async () => { const n = need(); if (!n) return; const t = JSON.stringify({ cadiqq: 'profile', name: n, opt: all[n] }, null, 1), f = CAD.Layout.fileSafe(n) + '.json'; if (nat) await nat.saveFile({ name: f, data: t, filters: [{ name: 'JSON', extensions: ['json'] }] }); else app.download(t, f, 'application/json'); }), B('Nhập từ tệp…', () => fi.click()), B('Về mặc định', () => { o = O.clean({}); show(); }))),
              h('div', { style: 'display:flex;gap:6px;margin-top:10px' }, nm, B('Lưu thành hồ sơ mới', () => { const n = nm.value.trim(); if (!n) { app.print('Hãy nhập tên hồ sơ.', 'err'); return; } all[n] = pack(); O.Prof.put(all); draw(); })), fi);
          };
          draw(); return box;
        }],
      };
      const show = () => { bar.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.k === cur); b.setAttribute('aria-selected', b.dataset.k === cur); }); pane.innerHTML = ''; pane.append(TABS[cur][1](inputs(o))); this._optTab = cur; };
      for (const [k, [t]] of Object.entries(TABS)) bar.append(h('button', { type: 'button', role: 'tab', 'data-k': k, onclick: () => { cur = k; show(); } }, t));
      if (!TABS[cur]) cur = 'files'; show();
      const close = this.modal('Tuỳ chọn (OPTIONS)', h('div', { class: 'optDlg' }, bar, pane), [['OK', () => commit(), true], ['Huỷ'], ['Áp dụng', () => { commit(); return false; }]]);
      const leave = (fn) => { commit(); close(); setTimeout(fn, 0); };
    },
  });
})(globalThis.CAD = globalThis.CAD || {});
