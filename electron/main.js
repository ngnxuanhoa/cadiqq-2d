/* CADIQQ 2D - Tiến trình chính Electron (Windows / macOS / Linux) */
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const oda = require('./oda');

const isMac = process.platform === 'darwin';
let win = null;
let dirty = false;
let pendingOpen = null;

function fileFromArgv(argv) {
  const f = argv.slice(app.isPackaged ? 1 : 2).find((a) => /\.(dxf|dwg)$/i.test(a) && fs.existsSync(a));
  return f || null;
}
function sendOpen(p) {
  if (!win) { pendingOpen = p; return; }
  readDrawing(p).then((r) => { win.webContents.send('open-path', r); if (r.data) app.addRecentDocument(p); })
    .catch((e) => dialog.showErrorBox(L('Lỗi mở file'), String(e.message || e)));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    backgroundColor: '#1b1f26', title: 'CADIQQ 2D', show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, '..', 'index.html'));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('did-finish-load', () => {
    if (pendingOpen) { const p = pendingOpen; pendingOpen = null; sendOpen(p); }
    if (process.env.CADIQQ_SMOKE) { // kiểm tra tự động: npm run smoke
      const dwgIn = process.env.CADIQQ_SMOKE_DWG, dwgOut = process.env.CADIQQ_SMOKE_OUT;
      const js = process.env.CADIQQ_SMOKE_JS ? process.env.CADIQQ_SMOKE_JS : dwgIn
        ? `(async () => { const a = CAD.app, N = window.cadNative; const st = await N.odaStatus(); a.openResult(await N.openFile(${JSON.stringify(dwgIn)}));
            const r = { oda: st.found, fmt: a.doc.fileFormat, name: a.doc.fileName, ents: a.doc.model.length, layouts: a.doc.layouts.length };
            const s = await N.saveFile({ path: ${JSON.stringify(dwgOut || '')}, name: 'x.dwg', data: CAD.DXF.save(a.doc), dwgVer: 'ACAD2018' }); r.saved = s && !s.error; r.saveErr = s && s.error; return JSON.stringify(r); })()`
        : `(() => { const a = CAD.app; a.runScript('REC 0,0 @50,30'); return JSON.stringify({ ok: !!a, native: !!window.cadNative, ents: a.doc.entities.length, cmds: Object.keys(CAD.Commands.COMMANDS).length }); })()`;
      win.webContents.executeJavaScript(js)
        .then((r) => { console.log('SMOKE ' + r); dirty = false; app.exit(0); })
        .catch((e) => { console.log('SMOKE FAIL ' + e); app.exit(1); });
    }
  });
  win.webContents.on('render-process-gone', (_e, d) => console.log('renderer gone:', d.reason, d.exitCode));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: [L('Thoát không lưu'), L('Huỷ')], defaultId: 1, cancelId: 1,
      title: 'CADIQQ 2D', message: L('Bản vẽ có thay đổi chưa lưu.'), detail: L('Chọn Huỷ rồi nhấn Ctrl+S để lưu trước khi thoát.'),
    });
    if (r === 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; });
}


/* ---------- Song ngữ: menu & hộp thoại hệ thống ---------- */
let lang = 'vi';
const EN = {
  'Tệp': 'File', 'Bản vẽ mới': 'New drawing', 'Mở DXF…': 'Open DXF…', 'Lưu': 'Save', 'Lưu thành…': 'Save as…', 'Xuất SVG…': 'Export SVG…', 'Xuất PNG…': 'Export PNG…',
  'In / PDF…': 'Print / PDF…', 'Thoát': 'Exit', 'Chỉnh sửa': 'Edit', 'Hoàn tác': 'Undo', 'Làm lại': 'Redo', 'Cắt': 'Cut', 'Chép': 'Copy', 'Dán': 'Paste',
  'Chọn tất cả': 'Select all', 'Xoá': 'Erase', 'Thuộc tính': 'Properties', 'Vẽ': 'Draw', 'Đoạn thẳng': 'Line', 'Đa tuyến': 'Polyline', 'Đường tròn': 'Circle',
  'Cung tròn': 'Arc', 'Hình chữ nhật': 'Rectangle', 'Đa giác': 'Polygon', 'Elip': 'Ellipse', 'Đường cong trơn (Spline)': 'Spline', 'Điểm': 'Point', 'Chữ': 'Text', 'Mặt cắt (Hatch)': 'Hatch', 'Tô chuyển màu (Gradient)': 'Gradient', 'Nạp mẫu mặt cắt (.pat)…': 'Load hatch patterns (.pat)…',
  'Khối': 'Block', 'Tạo khối…': 'Create block…', 'Chèn khối…': 'Insert block…', 'Thư viện ký hiệu…': 'Symbol library…', 'Xoá khối không dùng': 'Purge unused blocks',
  'Ghi khối ra file DXF (WBLOCK)…': 'Write block to DXF file (WBLOCK)…', 'Sửa khối (Block Editor)…': 'Edit block (Block Editor)…', 'Sửa khối tại chỗ (REFEDIT)': 'Edit block in place (REFEDIT)',
  'Đóng sửa khối (lưu / huỷ)': 'Close block editing (save / discard)', 'Định nghĩa thuộc tính (ATTDEF)…': 'Define attributes (ATTDEF)…', 'Sửa giá trị thuộc tính (ATTEDIT)…': 'Edit attribute values (ATTEDIT)…',
  'Khối động': 'Dynamic blocks', 'Thêm tham số (hiển thị / lật / kéo giãn)': 'Add parameter (visibility / flip / stretch)', 'Trạng thái hiển thị…': 'Visibility states…',
  'Ẩn đối tượng ở trạng thái hiện hành': 'Hide objects in current state', 'Hiện đối tượng ở trạng thái hiện hành': 'Show objects in current state', 'Đặt tham số cho tham chiếu…': 'Set reference parameters…',
  'Hiệu chỉnh': 'Modify', 'Di chuyển': 'Move', 'Sao chép': 'Copy', 'Xoay': 'Rotate', 'Tỉ lệ': 'Scale', 'Đối xứng': 'Mirror', 'Kéo giãn': 'Stretch',
  'Mảng chữ nhật': 'Rectangular array', 'Mảng tròn': 'Polar array', 'Sao chép thuộc tính': 'Match properties', 'Kích thước': 'Dimension',
  'Ngang/Đứng': 'Linear', 'Thẳng hàng': 'Aligned', 'Bán kính': 'Radius', 'Đường kính': 'Diameter', 'Góc': 'Angular', 'Kiểu kích thước…': 'Dimension style…',
  'Mô hình (Model)': 'Model', 'Layout mới…': 'New layout…', 'Thiết lập trang & khung tên…': 'Page setup & title block…', 'Tạo khung nhìn': 'Create viewport',
  'Tỉ lệ khung nhìn': 'Viewport scale', 'Mở rộng khung nhìn ra vùng vẽ': 'Expand viewport to drawing area', 'Chèn khung tên': 'Insert title block', 'Dung sai': 'Tolerance', 'Dung sai kích thước': 'Dimension tolerance',
  'Dung sai hình học (GD&T)…': 'Geometric tolerance (GD&T)…', 'Tra lắp ghép ISO 286…': 'ISO 286 fits table…', 'Công cụ': 'Tools', 'Quản lý Layer…': 'Layer manager…',
  'Thiết lập bắt điểm…': 'Object snap settings…', 'Bộ layer Cơ khí': 'Mechanical layer set', 'Bộ layer Xây dựng': 'Building layer set', 'Bộ layer Điện': 'Electrical layer set',
  'Đo khoảng cách': 'Measure distance', 'Đo diện tích': 'Measure area', 'Liệt kê': 'List', 'Hiển thị': 'View', 'Toàn màn hình': 'Full screen',
  'Công cụ nhà phát triển': 'Developer tools', 'Trợ giúp': 'Help', 'Danh sách lệnh': 'Command list', 'Giới thiệu': 'About', 'Ủng hộ tác giả ♥': 'Support the author ♥', 'Ngôn ngữ / Language': 'Language / Ngôn ngữ',
  'Phần mềm CAD 2D cho cơ khí, xây dựng, điện.\nĐịnh dạng: DXF (R12 → R2018).': '2D CAD software for mechanical, building and electrical drawings.\nFormat: DXF (R12 → R2018).',
  'Thoát không lưu': 'Exit without saving', 'Huỷ': 'Cancel', 'Bản vẽ có thay đổi chưa lưu.': 'The drawing has unsaved changes.',
  'Chọn Huỷ rồi nhấn Ctrl+S để lưu trước khi thoát.': 'Choose Cancel, then press Ctrl+S to save before exiting.',
  'Mở bản vẽ': 'Open drawing', 'Mở bản vẽ (DWG/DXF)…': 'Open drawing (DWG/DXF)…', 'Bản vẽ CAD (DWG, DXF)': 'CAD drawings (DWG, DXF)', 'Bản vẽ DWG': 'DWG drawings', 'Hỗ trợ DWG (ODA File Converter)…': 'DWG support (ODA File Converter)…', 'Mở file DXF/DWG bằng CADIQQ…': 'Open DXF/DWG files with CADIQQ…', 'Bản vẽ DXF': 'DXF drawings', 'Tất cả': 'All files', 'Lỗi mở file': 'Error opening file',
};
const L = (s) => (lang === 'en' && EN[s]) || s;
const localize = (items) => items.map((it) => { const o = Object.assign({}, it); if (o.label) o.label = L(o.label); if (Array.isArray(o.submenu)) o.submenu = localize(o.submenu); return o; });
ipcMain.on('set-lang', (_e, l) => { const n = l === 'en' ? 'en' : 'vi'; if (n !== lang) { lang = n; buildMenu(); } });

/* ---------- Menu gốc ---------- */
function buildMenu() {
  const cmd = (label, c, accelerator) => ({ label, accelerator, click: () => win && win.webContents.send('menu', c) });
  const tpl = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'Tệp', submenu: [
      cmd('Bản vẽ mới', 'NEW', 'CmdOrCtrl+N'), cmd('Mở bản vẽ (DWG/DXF)…', 'OPEN', 'CmdOrCtrl+O'), { role: 'recentDocuments', submenu: [{ role: 'clearRecentDocuments' }] }, { type: 'separator' },
      cmd('Lưu', 'SAVE', 'CmdOrCtrl+S'), cmd('Lưu thành…', 'SAVEAS', 'CmdOrCtrl+Shift+S'), { type: 'separator' },
      cmd('Xuất SVG…', 'EXPORT'), cmd('Xuất PNG…', 'PNGOUT'), cmd('In / PDF…', 'PLOT', 'CmdOrCtrl+P'), { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit', label: 'Thoát' },
    ] },
    { label: 'Chỉnh sửa', submenu: [
      cmd('Hoàn tác', 'UNDO'), cmd('Làm lại', 'REDO'), { type: 'separator' },
      { role: 'cut', label: 'Cắt' }, { role: 'copy', label: 'Chép' }, { role: 'paste', label: 'Dán' }, { type: 'separator' },
      cmd('Chọn tất cả', 'SELECTALL'), cmd('Xoá', 'ERASE'), cmd('Thuộc tính', 'PROPERTIES'),
    ] },
    { label: 'Vẽ', submenu: [cmd('Đoạn thẳng', 'LINE'), cmd('Đa tuyến', 'PLINE'), cmd('Đường tròn', 'CIRCLE'), cmd('Cung tròn', 'ARC'), cmd('Hình chữ nhật', 'RECTANG'), cmd('Đa giác', 'POLYGON'), cmd('Elip', 'ELLIPSE'), cmd('Đường cong trơn (Spline)', 'SPLINE'), cmd('Điểm', 'POINT'), cmd('Chữ', 'TEXT'), { type: 'separator' }, cmd('Mặt cắt (Hatch)', 'HATCH', 'CmdOrCtrl+H'), cmd('Tô chuyển màu (Gradient)', 'GRADIENT'), cmd('Nạp mẫu mặt cắt (.pat)…', 'PATLOAD')] },
    { label: 'Khối', submenu: [cmd('Tạo khối…', 'BLOCK'), cmd('Chèn khối…', 'INSERT'), cmd('Thư viện ký hiệu…', 'BLOCKLIB'), cmd('Ghi khối ra file DXF (WBLOCK)…', 'WBLOCK'), { type: 'separator' },
      cmd('Sửa khối (Block Editor)…', 'BEDIT'), cmd('Sửa khối tại chỗ (REFEDIT)', 'REFEDIT'), cmd('Đóng sửa khối (lưu / huỷ)', 'BCLOSE'), { type: 'separator' },
      cmd('Định nghĩa thuộc tính (ATTDEF)…', 'ATTDEF'), cmd('Sửa giá trị thuộc tính (ATTEDIT)…', 'ATTEDIT'), { type: 'separator' },
      { label: 'Khối động', submenu: [cmd('Thêm tham số (hiển thị / lật / kéo giãn)', 'BPARAMETER'), cmd('Trạng thái hiển thị…', 'BVSTATE'), cmd('Ẩn đối tượng ở trạng thái hiện hành', 'BVHIDE'), cmd('Hiện đối tượng ở trạng thái hiện hành', 'BVSHOW'), { type: 'separator' }, cmd('Đặt tham số cho tham chiếu…', 'DYNPROP')] },
      { type: 'separator' }, cmd('Xoá khối không dùng', 'PURGE')] },
    { label: 'Hiệu chỉnh', submenu: [cmd('Di chuyển', 'MOVE'), cmd('Sao chép', 'COPY'), cmd('Xoay', 'ROTATE'), cmd('Tỉ lệ', 'SCALE'), cmd('Đối xứng', 'MIRROR'), cmd('Kéo giãn', 'STRETCH'), { type: 'separator' }, cmd('Offset', 'OFFSET'), cmd('Trim', 'TRIM'), cmd('Extend', 'EXTEND'), cmd('Fillet', 'FILLET'), cmd('Chamfer', 'CHAMFER'), cmd('Break', 'BREAK'), cmd('Join', 'JOIN'), cmd('Explode', 'EXPLODE'), { type: 'separator' }, cmd('Mảng chữ nhật', 'ARRAYRECT'), cmd('Mảng tròn', 'ARRAYPOLAR'), cmd('Sao chép thuộc tính', 'MATCHPROP')] },
    { label: 'Kích thước', submenu: [cmd('Ngang/Đứng', 'DIMLINEAR'), cmd('Thẳng hàng', 'DIMALIGNED'), cmd('Bán kính', 'DIMRADIUS'), cmd('Đường kính', 'DIMDIAMETER'), cmd('Góc', 'DIMANGULAR'), { type: 'separator' }, cmd('Kiểu kích thước…', 'DIMSTYLE')] },
    { label: 'Layout', submenu: [cmd('Mô hình (Model)', 'MODEL'), cmd('Layout mới…', 'LAYOUT'), cmd('Thiết lập trang & khung tên…', 'PAGESETUP'), { type: 'separator' }, cmd('Tạo khung nhìn', 'MVIEW'), cmd('Tỉ lệ khung nhìn', 'VPSCALE'), cmd('Mở rộng khung nhìn ra vùng vẽ', 'VPFULL'), cmd('Chèn khung tên', 'TITLEBLOCK')] },
    { label: 'Dung sai', submenu: [cmd('Dung sai kích thước', 'DIMTOL'), cmd('Dung sai hình học (GD&T)…', 'TOLERANCE'), cmd('Tra lắp ghép ISO 286…', 'ISOFIT')] },
    { label: 'Công cụ', submenu: [cmd('Quản lý Layer…', 'LAYER'), cmd('Thiết lập bắt điểm…', 'OSNAP'), cmd('Hỗ trợ DWG (ODA File Converter)…', 'DWGSETUP'), cmd('Mở file DXF/DWG bằng CADIQQ…', 'FILEASSOC'), { type: 'separator' },
      cmd('Bộ layer Cơ khí', '!TEMPLATE M'), cmd('Bộ layer Xây dựng', '!TEMPLATE A'), cmd('Bộ layer Điện', '!TEMPLATE E'), { type: 'separator' },
      cmd('Đo khoảng cách', 'DIST'), cmd('Đo diện tích', 'AREA'), cmd('Liệt kê', 'LIST')] },
    { label: 'Hiển thị', submenu: [cmd('Zoom Extents', '!ZOOM E', 'CmdOrCtrl+Shift+E'), cmd('Zoom Window', '!ZOOM W'), cmd('Zoom Previous', '!ZOOM P'), cmd('Regen', 'REGEN'), { type: 'separator' }, { role: 'togglefullscreen', label: 'Toàn màn hình' }, { role: 'toggleDevTools', label: 'Công cụ nhà phát triển' }] },
    { label: 'Trợ giúp', submenu: [cmd('Danh sách lệnh', 'HELP', 'F1'), cmd('Ủng hộ tác giả ♥', 'DONATE'), { label: 'Giới thiệu', click: () => dialog.showMessageBox(win, { title: 'CADIQQ 2D', message: `CADIQQ 2D v${app.getVersion()}`, detail: L('Phần mềm CAD 2D cho cơ khí, xây dựng, điện.\nĐịnh dạng: DXF (R12 → R2018).') }) },
      { type: 'separator' }, { label: 'Ngôn ngữ / Language', submenu: [
        { label: 'Tiếng Việt', type: 'radio', checked: lang === 'vi', click: () => win && win.webContents.send('menu', '!LANGUAGE VI') },
        { label: 'English', type: 'radio', checked: lang === 'en', click: () => win && win.webContents.send('menu', '!LANGUAGE EN') }] }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(localize(tpl)));
}

/** Đọc bản vẽ: DXF trực tiếp; DWG chuyển sang DXF qua ODA (thiếu ODA → needOda) */
async function readDrawing(p) {
  const name = path.basename(p);
  if (!/\.dwg$/i.test(p)) return { path: p, name, data: new Uint8Array(fs.readFileSync(p)) };
  if (!oda.find()) return { path: p, name, needOda: true };
  const buf = await oda.dwgToDxf(p);
  return { path: p, name, data: new Uint8Array(buf), dwg: true };
}

/* ---------- IPC ---------- */
ipcMain.handle('open-file', async (_e, given) => {
  let p = given;
  if (!p) {
    const r = await dialog.showOpenDialog(win, { title: L('Mở bản vẽ'), filters: [{ name: L('Bản vẽ CAD (DWG, DXF)'), extensions: ['dwg', 'dxf'] }, { name: L('Bản vẽ DXF'), extensions: ['dxf'] }, { name: L('Bản vẽ DWG'), extensions: ['dwg'] }, { name: L('Tất cả'), extensions: ['*'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return null; p = r.filePaths[0];
  }
  try { const res = await readDrawing(p); if (res.data) app.addRecentDocument(p); return res; } catch (e) { return { path: p, name: path.basename(p), error: String(e.message || e) }; }
});
ipcMain.handle('oda-status', () => oda.status());
ipcMain.handle('oda-install', async () => oda.install(shell, (got, total) => { if (win) win.webContents.send('oda-progress', { got, total }); }));
ipcMain.handle('oda-locate', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'ODA File Converter', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'ODAFileConverter.exe', extensions: ['exe'] }] : [] });
  if (r.canceled || !r.filePaths.length) return oda.status();
  let p = r.filePaths[0]; if (/\.app$/i.test(p)) p = path.join(p, 'Contents', 'MacOS', 'ODAFileConverter');
  oda.setPath(p); return oda.status();
});
ipcMain.handle('oda-page', () => shell.openExternal(oda.PAGE));

/* ---------- Liên kết file (.dxf/.dwg) với CADIQQ ---------- */
function regQuery(key, value) {
  return new Promise((resolve) => {
    require('child_process').execFile('reg', ['query', key, ...(value ? ['/v', value] : ['/ve'])], { windowsHide: true }, (err, out) => {
      if (err) { resolve(null); return; }
      const m = /REG_\w+\s+(.*)$/m.exec(String(out)); resolve(m ? m[1].trim() : null);
    });
  });
}
ipcMain.handle('assoc-status', async () => {
  if (process.platform !== 'win32') return { supported: false };
  const res = { supported: true, packaged: app.isPackaged, exts: {} };
  for (const ext of ['.dxf', '.dwg']) {
    const choice = await regQuery(`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${ext}\\UserChoice`, 'ProgId');
    const cls = await regQuery(`HKCR\\${ext}`, null); // HKCR = HKCU + HKLM (cài cho mọi người dùng)
    const prog = choice || cls;
    res.exts[ext] = { prog, ours: !!prog && /^CADIQQ\./i.test(prog) };
  }
  res.isDefault = Object.values(res.exts).every((x) => x.ours);
  return res;
});
ipcMain.handle('assoc-settings', async () => {
  if (process.platform !== 'win32') return false;
  const machine = !!(await regQuery('HKLM\\Software\\RegisteredApplications', 'CADIQQ 2D'));
  try { await shell.openExternal(`ms-settings:defaultapps?${machine ? 'registeredAppMachine' : 'registeredAppUser'}=` + encodeURIComponent('CADIQQ 2D')); } catch (e) { await shell.openExternal('ms-settings:defaultapps'); }
  return true;
});
ipcMain.handle('save-file', async (_e, o) => {
  let p = o.path;
  if (!p) {
    const r = await dialog.showSaveDialog(win, { title: L('Lưu'), defaultPath: o.name, filters: o.filters });
    if (r.canceled || !r.filePath) return null; p = r.filePath;
  }
  if (/\.dwg$/i.test(p)) {
    if (!oda.find()) return { error: 'NO_ODA' };
    try { await oda.dxfToDwg(typeof o.data === 'string' ? o.data : Buffer.from(o.data), p, o.dwgVer); } catch (e) { return { error: String(e.message || e) }; }
  } else fs.writeFileSync(p, typeof o.data === 'string' ? o.data : Buffer.from(o.data));
  if (/\.(dxf|dwg)$/i.test(p)) app.addRecentDocument(p);
  return { path: p, name: path.basename(p) };
});
ipcMain.on('set-dirty', (_e, d) => { dirty = !!d; if (win) win.setDocumentEdited(dirty); });
ipcMain.on('print-svg', (_e, svg, page) => {
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  const ok = page && page.w > 0 && page.h > 0;
  const css = ok ? `@page{size:${page.w}mm ${page.h}mm;margin:0}html,body{margin:0}svg{display:block}` : '@page{size:A3 landscape;margin:8mm}html,body{margin:0;height:100%}svg{width:100%;height:100%}';
  const body = ok ? svg : svg.replace(/width="[^"]+" height="[^"]+"/, 'width="100%" height="100%"');
  pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`));
  const opts = ok
    ? { landscape: page.w > page.h, printBackground: true, margins: { marginType: 'none' }, pageSize: { width: Math.round(Math.min(page.w, page.h) * 1000), height: Math.round(Math.max(page.w, page.h) * 1000) } }
    : { landscape: true, printBackground: true };
  pw.webContents.once('did-finish-load', () => pw.webContents.print(opts, () => pw.close()));
});

/* ---------- Vòng đời ---------- */
// Chế độ kiểm thử (CADIQQ_SMOKE): chạy riêng, không đụng cửa sổ/thiết lập của người dùng đang mở CADIQQ
if (process.env.CADIQQ_SMOKE) app.setPath('userData', path.join(app.getPath('temp'), 'cadiqq-smoke'));
if (!process.env.CADIQQ_SMOKE && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } const f = fileFromArgv(argv); if (f) sendOpen(f); });
  app.on('open-file', (e, p) => { e.preventDefault(); sendOpen(p); }); // macOS
  app.whenReady().then(() => {
    oda.init(app.getPath('userData')); buildMenu(); createWindow();
    const f = fileFromArgv(process.argv); if (f) pendingOpen = f;
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
}
