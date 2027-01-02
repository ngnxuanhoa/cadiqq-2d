/* CADIQQ - Phím tắt tự đặt: bảng phím gốc, phần người dùng đổi (app.opt.keys), đọc phím từ bàn phím. Hộp thoại: optionsui.js, thẻ "Phím tắt".
   Tổ hợp viết theo thứ tự cố định "Ctrl+Alt+Shift+Phím" (trên macOS, Ctrl là phím Cmd).
   Việc gắn với phím: tên lệnh ("LINE"), "!" + lệnh kèm tham số ("!ZOOM E"), hoặc "@…" cho việc không phải lệnh (bật tắt OSNAP, đổi thẻ).
   opt.keys chỉ giữ phần khác bảng gốc: { tổ hợp: việc }, việc rỗng = bỏ phím gốc. */
(function (CAD) {
  'use strict';
  const DEF = {
    F1: 'HELP', F2: '@hist', F3: '@osnap', F7: '@grid', F8: '@ortho', F9: '@snap', F10: '@polar', F12: '@dyn',
    'Ctrl+N': 'NEW', 'Ctrl+O': 'OPEN', 'Ctrl+S': 'SAVE', 'Ctrl+Shift+S': 'SAVEAS', 'Ctrl+P': 'PLOT', 'Ctrl+W': 'CLOSE', 'Ctrl+F4': 'CLOSE',
    'Ctrl+Z': 'UNDO', 'Ctrl+Y': 'REDO', 'Ctrl+C': 'COPYCLIP', 'Ctrl+X': 'CUTCLIP', 'Ctrl+Shift+C': 'COPYBASE', 'Ctrl+V': 'PASTECLIP', 'Ctrl+Shift+V': 'PASTEBLOCK', 'Ctrl+A': 'SELECTALL', 'Ctrl+H': 'HATCH', 'Ctrl+Shift+E': '!ZOOM E',
    'Ctrl+Tab': '@tab+', 'Ctrl+F6': '@tab+', 'Ctrl+Shift+Tab': '@tab-', 'Ctrl+Shift+F6': '@tab-',
  };
  /** Việc luôn có dòng trong hộp thoại, kể cả khi chưa gắn phím */
  const ACTS = {
    NEW: 'Bản vẽ mới', OPEN: 'Mở bản vẽ', SAVE: 'Lưu', SAVEAS: 'Lưu thành', PLOT: 'In', CLOSE: 'Đóng bản vẽ', '@tab+': 'Thẻ bản vẽ kế tiếp', '@tab-': 'Thẻ bản vẽ trước',
    UNDO: 'Hoàn tác', REDO: 'Làm lại', COPYCLIP: 'Chép', CUTCLIP: 'Cắt vào bộ nhớ tạm', COPYBASE: 'Chép kèm điểm gốc', PASTECLIP: 'Dán', PASTEBLOCK: 'Dán thành khối', SELECTALL: 'Chọn tất cả', HATCH: 'Mặt cắt', '!ZOOM E': 'Thu phóng vừa bản vẽ',
    '@osnap': 'Bật / tắt OSNAP', '@grid': 'Bật / tắt GRID', '@ortho': 'Bật / tắt ORTHO', '@snap': 'Bật / tắt SNAP', '@polar': 'Bật / tắt POLAR', '@dyn': 'Bật / tắt DYN', '@lwt': 'Bật / tắt LWT', '@infer': 'Bật / tắt INFER',
    '@hist': 'Mở rộng / thu gọn vùng lịch sử lệnh', HELP: 'Danh sách lệnh',
  };
  const NAMED = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete', Backspace: 'Backspace', Tab: 'Tab' };
  const PUNCT = { Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`' };
  const KEYS = new Set([...Object.values(NAMED), ...Object.values(PUNCT)]), RE = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(\S+)$/;
  const isKey = (k) => /^([A-Z0-9]|F([1-9]|1[0-2]))$/.test(k) || KEYS.has(k);
  const isMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || '');
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /** Sự kiện bàn phím → tổ hợp; '' khi mới bấm phím phụ hoặc phím không dùng được. Chữ cái lấy theo bố cục bàn phím, bộ gõ che mất thì lấy theo vị trí phím */
  function of(ev) {
    if (ev.getModifierState && ev.getModifierState('AltGraph')) return ''; // AltGr là phím gõ ký tự
    const c = ev.code || '', k = ev.key || ''; let b = '';
    if (/^F([1-9]|1[0-2])$/.test(k)) b = k; else if (has(NAMED, k)) b = NAMED[k]; else if (/^Digit\d$/.test(c)) b = c[5]; else if (/^[a-z]$/i.test(k)) b = k.toUpperCase();
    else if (has(PUNCT, c)) b = PUNCT[c]; else if (/^Key[A-Z]$/.test(c)) b = c[3];
    return b && `${ev.ctrlKey || ev.metaKey ? 'Ctrl+' : ''}${ev.altKey ? 'Alt+' : ''}${ev.shiftKey ? 'Shift+' : ''}${b}`;
  }
  /** Vì sao không gắn được tổ hợp này ('' = gắn được) */
  function why(combo) {
    const m = RE.exec(combo); if (!m || !isKey(m[4])) return 'Phím này không dùng làm phím tắt được.';
    if (m[2] && !m[1] && (m[4] === 'F4' || m[4] === 'Tab')) return 'Hệ điều hành giữ phím này.';
    return m[1] || m[2] || /^F\d/.test(m[4]) ? '' : 'Phím đơn dùng để gõ lệnh: hãy kèm Ctrl hoặc Alt, hoặc dùng F1–F12.';
  }
  const okAct = (a) => typeof a === 'string' && a.length <= 80 && !/[\x00-\x1f]/.test(a) && (a === '' || has(ACTS, a) || /^!?[^\s@!]/.test(a));
  /** Lọc bảng phím (tệp hồ sơ nhập vào, thiết lập cũ) */
  function clean(o) { const r = {}; if (o && typeof o === 'object' && !Array.isArray(o)) for (const [c, a] of Object.entries(o).slice(0, 300)) if (!why(c) && okAct(a) && a !== (DEF[c] || '')) r[c] = a; return r; }
  /** Việc gắn với tổ hợp, '' khi không có */
  const get = (keys, c) => (keys && has(keys, c) ? keys[c] : has(DEF, c) ? DEF[c] : '');
  /** Bảng đang dùng: [[tổ hợp, việc]…] */
  const all = (keys) => [...new Set([...Object.keys(DEF), ...Object.keys(keys || {})])].map((c) => [c, get(keys, c)]).filter((x) => x[1]);
  /** Các tổ hợp của một việc */
  const combos = (keys, a) => all(keys).filter((x) => x[1] === a).map((x) => x[0]);
  /** Gắn (a rỗng: bỏ) ngay vào keys; trả về việc trước đó của tổ hợp */
  function bind(keys, c, a) { const was = get(keys, c); if (a === (DEF[c] || '')) delete keys[c]; else keys[c] = a; return was === a ? '' : was; }
  const show = (c) => (isMac() ? c.replace('Ctrl+', 'Cmd+') : c);
  /** Chữ người dùng gõ trong hộp thoại ("line", "zoom e") → việc; null khi không có lệnh đó */
  function parse(s) {
    const p = String(s || '').trim().replace(/^!/, '').split(/\s+/), A = CAD.Commands ? CAD.Commands.ALIASES : {}, n = p[0].toUpperCase(); if (!n || !has(A, n)) return null;
    const a = p.length > 1 ? '!' + [A[n], ...p.slice(1)].join(' ') : A[n], z = a.toUpperCase(); return has(ACTS, z) ? z : okAct(a) ? a : null;
  }
  /** Câu có ghi phím chức năng gốc ("Lưới (F7)", "F9/F8 để tắt"): dịch rồi thay bằng phím đang dùng; đã bỏ phím thì bỏ ngoặc, hoặc ghi tên chế độ */
  const tip = (keys, s) => CAD.t(s).replace(/ ?\((F\d+)\)|\bF\d+\b/g, (m, p) => { const a = DEF[p || m]; if (!a) return m; const c = combos(keys, a)[0]; return p ? (c ? ` (${show(c)})` : '') : c ? show(c) : a.replace('@', '').toUpperCase(); });
  /** Phím hiện trong menu gốc: { việc: 'CmdOrCtrl+…' } */
  function accel(keys) { const r = {}; for (const [c, a] of all(keys)) if (a[0] !== '@' && !has(r, a)) r[a] = c.replace('Ctrl+', 'CmdOrCtrl+'); return r; }

  CAD.Keys = { DEF, ACTS, of, why, clean, get, all, combos, bind, show, parse, tip, accel };
})(globalThis.CAD = globalThis.CAD || {});
