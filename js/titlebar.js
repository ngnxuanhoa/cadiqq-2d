/* CADIQQ 2D - Thanh tiêu đề + menu tự vẽ (bản cài trên Windows / Linux)
   Menu thả xuống vẫn là menu gốc của hệ thống (bật tại chỗ); bên phải: nút Ủng hộ và nút Cập nhật (tự biết khi có bản mới). */
'use strict';
(function () {
  const N = window.cadNative;
  if (!N || !N.ownTitleBar) return;
  const t = (s) => (CAD.t ? CAD.t(s) : s);
  const h = (tag, attrs, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); } for (const c of kids) el.append(c); return el; };

  function init() {
    const bar = document.getElementById('titlebar'); if (!bar) return;
    document.body.classList.add('ownTitle'); bar.classList.remove('hidden'); bar.setAttribute('data-noi18n', ''); // tự dịch bằng t()
    const menus = h('nav', { class: 'tbMenus', 'data-noi18n': '' });
    const title = h('div', { class: 'tbTitle', 'data-noi18n': '' });
    const donTxt = h('span', {}, t('Ủng hộ')); const donate = h('button', { class: 'tbBtn tbDonate', title: t('Ủng hộ tác giả') }, h('span', { class: 'tbIco' }, '♥'), donTxt);
    const updTxt = h('span', {}, 'Cập nhật'); const updIco = h('span', { class: 'tbIco' }, '⟳');
    const upd = h('button', { class: 'tbBtn tbUpd' }, updIco, updTxt);
    bar.append(h('img', { class: 'tbLogo', src: 'build/icon.png', alt: '' }), menus, title, h('div', { class: 'tbRight' }, donate, upd), h('div', { class: 'tbCtl' }));

    // ----- menu -----
    let open = -1;
    const fill = async () => {
      const labels = await N.menuLabels(); menus.textContent = '';
      labels.forEach((l, i) => menus.append(h('button', { class: 'tbMenu', 'data-i': i, onmousedown: (ev) => { ev.preventDefault(); pop(i); } }, String(l || '').replace(/&/g, ''))));
    };
    const pop = (i) => {
      const b = menus.children[i]; if (!b) return;
      if (open === i) return; // bấm lại khi đang mở: menu gốc tự đóng
      [...menus.children].forEach((x) => x.classList.toggle('on', x === b)); open = i;
      const r = b.getBoundingClientRect(); N.menuPopup(i, r.left, r.bottom);
    };
    N.onMenuClosed(() => { open = -1; [...menus.children].forEach((x) => x.classList.remove('on')); });
    N.onMenuChanged(fill); fill();
    // Alt (thả ra) hoặc F10 khi chưa có lệnh: mở menu đầu tiên như menu gốc
    let altOnly = false;
    window.addEventListener('keydown', (e) => { altOnly = e.key === 'Alt' && !e.ctrlKey && !e.shiftKey; }, true);
    window.addEventListener('keyup', (e) => { if (e.key === 'Alt' && altOnly) { e.preventDefault(); pop(0); } altOnly = false; }, true);

    // ----- tiêu đề -----
    const sync = () => { title.textContent = document.title; };
    new MutationObserver(sync).observe(document.querySelector('title'), { childList: true, characterData: true, subtree: true }); sync();

    // ----- ủng hộ -----
    donate.addEventListener('click', () => { if (CAD.app) CAD.app.runCommand('DONATE'); });

    // ----- cập nhật -----
    let st = { state: 'idle' };
    const show = (s) => {
      st = s || st; const v = st.version ? ' v' + st.version : '';
      upd.className = 'tbBtn tbUpd'; updIco.textContent = '⟳'; let txt = t('Cập nhật'), tip = t('Kiểm tra bản cập nhật') + (st.cur ? ` (${t('đang dùng')} v${st.cur})` : '');
      switch (st.state) {
        case 'checking': upd.classList.add('busy'); tip = t('Đang kiểm tra bản cập nhật…'); break;
        case 'available': upd.classList.add('new'); updIco.textContent = '⬇'; txt = t('Cập nhật') + v; tip = t('Có bản mới') + v + ' — ' + t('bấm để xem có gì mới và cài đặt'); break;
        case 'downloading': upd.classList.add('new', 'busy'); updIco.textContent = '⬇'; txt = t('Đang tải') + ' ' + Math.round(st.percent || 0) + '%'; tip = t('Đang tải bản') + v + '…'; break;
        case 'ready': upd.classList.add('new'); updIco.textContent = '↻'; txt = t('Cài đặt') + v; tip = t('Đã tải xong — bấm để cài đặt và khởi động lại'); break;
        case 'error': if (st.version) { upd.classList.add('new'); txt = t('Thử lại') + v; } tip = t('Lỗi cập nhật') + ': ' + (st.error || ''); break;
        case 'portable': tip = t('Bản chạy trực tiếp (portable) không tự cài được — bấm để mở trang tải bản mới'); break;
        case 'dev': case 'off': tip = t('Mở trang tải bản mới'); break;
        default: break;
      }
      updTxt.textContent = txt; upd.title = tip;
    };
    // Có bản mới: xem ghi chú phát hành trước rồi mới tải/cài
    upd.addEventListener('click', async () => {
      if (st.state === 'available' && CAD.app && CAD.app.ui && CAD.app.ui.whatsNewDialog) { CAD.app.ui.whatsNewDialog({ offer: st, install: async () => show(await N.updateAction()) }); return; }
      show(await N.updateAction());
    });
    N.onUpdateState(show); N.updateState().then(show);
    if (CAD.I18N && CAD.I18N.onChange) CAD.I18N.onChange(() => { show(); donate.title = t('Ủng hộ tác giả'); donTxt.textContent = t('Ủng hộ'); });
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init); else init();
})();
