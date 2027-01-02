/* CADIQQ - Tuỳ chọn chương trình (lệnh OPTIONS): giá trị, kiểm tra, áp dụng, hồ sơ. Hộp thoại: optionsui.js.
   app.opt = giá trị đang dùng (lưu cùng 'cadiqq.settings'); hồ sơ (Profiles) ở 'cadiqq.profiles' = { tên: opt }. */
(function (CAD) {
  'use strict';
  /** khoá: [mặc định, 'b' | [nhỏ nhất, lớn nhất, nguyên?] | [danh sách chọn] | 'c' màu | 'c0' màu hoặc rỗng | 's' chữ | 'd' thư mục | 'k' phím tắt] */
  const DEF = {
    theme: ['dark', { in: ['dark', 'light', 'auto'] }], keys: [null, 'k'],
    bg: ['', 'c0'], bgPaper: ['', 'c0'], cross: [100, [1, 100, 1]], crossCol: ['', 'c0'],
    saveFmt: ['R2018', { in: ['R2018', 'R2013', 'R2010', 'R2007', 'R2004', 'R2000', 'R12', 'DWG:ACAD2018', 'DWG:ACAD2013', 'DWG:ACAD2010', 'DWG:ACAD2007', 'DWG:ACAD2004', 'DWG:ACAD2000'] }], asOn: [true, 'b'], asSec: [1.5, [0.5, 600]], bak: [true, 'b'], restore: [true, 'b'],
    ctb: ['', 's'], printer: ['', 's'], psNew: [false, 'b'], paper: ['A3', { in: ['A0', 'A1', 'A2', 'A3', 'A4'] }],
    rclick: ['enter', { in: ['enter', 'cancel'] }], dbl: [true, 'b'], zoomK: [60, [3, 100, 1]], zoomRev: [false, 'b'],
    snap: [7, [3, 20, 1]], snapCol: ['#ffd400', 'c'], mark: [true, 'b'], tip: [true, 'b'], aper: [14, [2, 50, 1]], far: [true, 'b'],
    pick: [5, [1, 20, 1]], grip: [4, [2, 20, 1]], gripCol: ['#2f7cf6', 'c'], gripHot: ['#ff4d4d', 'c'], grips: [true, 'b'], pickadd: [true, 'b'], hover: [true, 'b'],
    gapTol: [0, [0, 5000]],
    dirCtb: [[], 'd'], dirFont: [[], 'd'], dirSup: [[], 'd'],
  };
  /** Nền [mô hình, quanh tờ giấy] khi để "theo bảng màu" */
  const BG = { dark: ['#1e232b', '#3b4048'], light: ['#ffffff', '#c3c9d1'] };
  const isCol = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  /** Lọc giá trị lạ (tệp hồ sơ nhập vào, thiết lập cũ): khoá không biết bỏ, giá trị sai về mặc định, số ngoài khoảng kẹp lại */
  function clean(o) {
    const r = {}; o = o && typeof o === 'object' ? o : {};
    if (!('theme' in o)) { o = Object.assign({}, o); if (o.bg === BG.dark[0]) o.bg = ''; if (o.bgPaper === BG.dark[1]) o.bgPaper = ''; } // thiết lập trước 1.6.175: nền mặc định ghi thẳng mã màu
    for (const [k, [d, t]] of Object.entries(DEF)) {
      let v = o[k]; const def = Array.isArray(d) ? [] : d;
      if (t === 'k') v = CAD.Keys.clean(v); else if (t === 'b') v = typeof v === 'boolean' ? v : def; else if (t === 'c') v = isCol(v) ? v.toLowerCase() : def; else if (t === 'c0') v = isCol(v) ? v.toLowerCase() : ''; else if (t === 's') v = typeof v === 'string' ? v.slice(0, 260) : def;
      else if (t === 'd') v = Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x && x.length < 1000).slice(0, 20) : []; else if (t.in) v = t.in.includes(v) ? v : def;
      else { v = typeof v === 'number' && isFinite(v) ? Math.max(t[0], Math.min(t[1], v)) : def; if (t[2]) v = Math.round(v); }
      r[k] = v;
    }
    return r;
  }
  const KEY = 'cadiqq.profiles';
  const Prof = {
    all() { try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } },
    put(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); return true; } catch (e) { return false; } },
  };
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
  /** Bảng màu đang hiện: 'dark' | 'light' */
  const themeOf = (o) => (o.theme === 'light' || (o.theme === 'auto' && mq && mq.matches) ? 'light' : 'dark');
  const bgOf = (o) => { const b = BG[themeOf(o)]; return [o.bg || b[0], o.bgPaper || b[1]]; };
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (CAD.app && CAD.app.opt.theme === 'auto') apply(CAD.app); });
  /** Đưa tuỳ chọn vào khung nhìn, tiến trình chính */
  function apply(app) {
    const o = app.opt, v = app.view, n = typeof window !== 'undefined' && window.cadNative;
    const th = themeOf(o); [v.bg, v.bgPaper] = bgOf(o);
    if (typeof document !== 'undefined' && document.documentElement) document.documentElement.dataset.theme = th;
    if (n && n.setTheme) n.setTheme(o.theme, th); if (n && n.setKeys) n.setKeys(CAD.Keys.accel(o.keys)); if (app.syncKeys) app.syncKeys();
    Object.assign(v.ui0, { cross: o.cross, crossCol: o.crossCol, pick: o.pick, grip: o.grip, gripCol: o.gripCol, gripHot: o.gripHot, grips: o.grips, snap: o.snap, snapCol: o.snapCol === DEF.snapCol[0] && v.lightBg ? '#c46a00' : o.snapCol, /* vàng mặc định không thấy trên nền sáng */ mark: o.mark, tip: o.tip });
    CAD.Layout.defCtb = o.ctb || '';
    if (n && n.setDirs) n.setDirs({ ctb: o.dirCtb, font: o.dirFont, sup: o.dirSup });
    if (v.invalidate) v.invalidate();
  }
  /** Biến hệ thống gõ ở dòng lệnh → khoá tuỳ chọn */
  const VARS = { CURSORSIZE: ['cross', 'Cỡ dấu cộng của con trỏ (% màn hình)'], PICKBOX: ['pick', 'Cỡ ô chọn (điểm ảnh)'], GRIPSIZE: ['grip', 'Cỡ nút kéo (điểm ảnh)'], GRIPS: ['grips', 'Hiện nút kéo khi chọn đối tượng'], APERTURE: ['aper', 'Tầm bắt điểm quanh con trỏ (điểm ảnh)'], ZOOMFACTOR: ['zoomK', 'Tốc độ thu phóng của con lăn (3–100)'],
    HPGAPTOL: ['gapTol', 'Dung sai khe hở của đường bao mặt cắt (đơn vị bản vẽ, 0 = phải kín hẳn)'],
    PICKADD: ['pickadd', 'Chọn thêm vào tập đang chọn'], ISAVEBAK: ['bak', 'Giữ bản cũ (.bak) khi lưu'], DBLCLKEDIT: ['dbl', 'Nhấp đúp để sửa đối tượng'] };
  CAD.Options = { DEF, clean, apply, Prof, VARS, themeOf, bgOf, set(app, k, v) { app.opt = clean(Object.assign({}, app.opt, { [k]: v })); apply(app); app.saveSettings(); } };
})(globalThis.CAD = globalThis.CAD || {});
