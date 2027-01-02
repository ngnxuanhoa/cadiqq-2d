/* CADIQQ 2D - Tiến trình chính Electron (Windows / macOS / Linux) */
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, net, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { mergePdf } = require('./pdfmerge');
const oda = require('./oda');
const { safeWrite } = require('./safewrite');
const { printSized } = require('./paper');

const isMac = process.platform === 'darwin';
const OWN_BAR = !isMac; // Windows / Linux: tự vẽ thanh tiêu đề + menu (nút Ủng hộ, Cập nhật bên phải); macOS giữ menu hệ thống
const BAR_H = 32;
/* Bảng màu: màu nền cửa sổ và ba nút góc phải phải trùng --bg, --bar, --barTx trong css/style.css */
const LOOK = { dark: { back: '#1b1f26', bar: { color: '#20252d', symbolColor: '#c9d1da', height: BAR_H } }, light: { back: '#e9ecf0', bar: { color: '#dfe3e9', symbolColor: '#2b333e', height: BAR_H } } };
let look = 'dark';
const RELEASES = 'https://github.com/ngnxuanhoa/cadiqq-2d/releases/latest';
const REL_TAG = (v) => 'https://github.com/ngnxuanhoa/cadiqq-2d/releases/tag/v' + v;
let win = null;
let dirty = false;
let pendingOpen = []; // tệp chờ mở khi trang nạp xong
let dirtyNames = [];
let closeTimer = null; // đã bấm đóng: hẹn giờ thoát hẳn nếu việc đóng bị kẹt

const filesFromArgv = (argv) => argv.slice(app.isPackaged ? 1 : 2).filter((a) => /\.(dxf|dwg)$/i.test(a) && fs.existsSync(a));
let sendChain = Promise.resolve(); // nhiều tệp: gửi đúng thứ tự
function sendOpen(p) {
  if (!win) { pendingOpen.push(p); return; }
  sendChain = sendChain.then(() => readDrawing(p)).then((r) => { if (!win) return; win.webContents.send('open-path', r); if (r.data) app.addRecentDocument(p); })
    .catch((e) => dialog.showErrorBox(L('Lỗi mở file'), String(e.message || e)));
}

let crashes = 0;
/** Việc trang đang làm (file đang mở, lệnh gần nhất) — ghi kèm khi trang bị dừng để biết nguyên nhân */
let crumb = '';
ipcMain.on('crumb', (_e, s) => { crumb = String(s || '').slice(0, 300); });
/** Ghi lần trang bị dừng vào crash.log (thư mục dữ liệu của ứng dụng; giữ phần cuối, tối đa ~64 KB) */
function logCrash(d) {
  try {
    const f = path.join(app.getPath('userData'), 'crash.log');
    const line = `${new Date().toISOString()} v${app.getVersion()} reason=${d.reason} exit=${d.exitCode} | ${crumb}\n`;
    let old = ''; try { old = fs.readFileSync(f, 'utf8'); } catch (e) { /* chưa có */ }
    fs.writeFileSync(f, (old + line).slice(-65536));
  } catch (e) { /* bỏ qua */ }
}
/** Ghi một sự kiện vòng đời (đóng kẹt, trang dừng khi ẩn, lỗi tiến trình chính) vào crash.log */
const logEvt = (what) => logCrash({ reason: what, exitCode: '-' });
process.on('uncaughtException', (e) => { logEvt('main: ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' / ')); });
/** Trang của cửa sổ chính còn sống không (đã dừng: không còn tiến trình giao diện) */
const pageAlive = () => !!(win && !win.isDestroyed() && !win.webContents.isDestroyed() && !win.webContents.isCrashed());
/** Hiện cửa sổ chính (một lần): gọi từ 'ready-to-show' và các mốc dự phòng */
function showWin() { if (win && !win.isDestroyed() && !win.isVisible()) { win.maximize(); win.show(); } }
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    backgroundColor: LOOK[look].back, title: 'CADIQQ 2D', show: false,
    ...(OWN_BAR ? { titleBarStyle: 'hidden', titleBarOverlay: LOOK[look].bar } : {}),
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  // mở kèm file (nhấp đúp .dwg/.dxf): báo trang biết để không tự khôi phục bản tự lưu trước khi file tới
  win.loadFile(path.join(__dirname, '..', 'index.html'), pendingOpen.length ? { query: { open: '1' } } : undefined);
  win.once('ready-to-show', showWin);
  // Dự phòng: 'ready-to-show' có thể không đến (trang bận hoặc dừng trước lần vẽ đầu) → cửa sổ ẩn mãi, mở lại cũng không thấy gì
  win.webContents.once('did-finish-load', () => setTimeout(showWin, 2000));
  setTimeout(showWin, 10000);
  win.webContents.on('did-finish-load', () => {
    for (const p of pendingOpen.splice(0)) sendOpen(p);
    if (!process.env.CADIQQ_SMOKE) checkWhatsNew();
    if (process.env.CADIQQ_SMOKE) { // kiểm tra tự động: npm run smoke
      const dwgIn = process.env.CADIQQ_SMOKE_DWG, dwgOut = process.env.CADIQQ_SMOKE_OUT;
      const js = process.env.CADIQQ_SMOKE_JS ? process.env.CADIQQ_SMOKE_JS : dwgIn
        ? `(async () => { const a = CAD.app, N = window.cadNative; const st = await N.odaStatus(); await a.openResult(await N.openFile(${JSON.stringify(dwgIn)}));
            const r = { oda: st.found, fmt: a.doc.fileFormat, name: a.doc.fileName, ents: a.doc.model.length, layouts: a.doc.layouts.length };
            const s = await N.saveFile({ path: ${JSON.stringify(dwgOut || '')}, name: 'x.dwg', data: CAD.DXF.save(a.doc), dwgVer: 'ACAD2018' }); r.saved = s && !s.error; r.saveErr = s && s.error; return JSON.stringify(r); })()`
        : `(() => { const a = CAD.app; a.runScript('REC 0,0 @50,30'); return JSON.stringify({ ok: !!a, native: !!window.cadNative, ents: a.doc.entities.length, cmds: Object.keys(CAD.Commands.COMMANDS).length }); })()`;
      win.webContents.executeJavaScript(js)
        .then(async (r) => {
          console.log('SMOKE ' + r); dirty = false;
          if (process.env.CADIQQ_SMOKE_SHOT) { await new Promise((ok) => setTimeout(ok, 800)); fs.writeFileSync(process.env.CADIQQ_SMOKE_SHOT, (await win.webContents.capturePage()).toPNG()); }
          app.exit(0);
        })
        .catch((e) => { console.log('SMOKE FAIL ' + e); app.exit(1); });
    }
  });
  win.webContents.on('render-process-gone', (_e, d) => {
    console.log('renderer gone:', d.reason, d.exitCode); // hết bộ nhớ JS: reason 'crashed', mã -36861 (hoặc 'oom')
    if (!win || win.isDestroyed()) return;
    if (d.reason === 'clean-exit') { if (!win.isVisible() && !closeTimer) logEvt('page-exit-hidden'); return; }
    logCrash(d);
    showWin();
    // Nạp lại trang ở chế độ an toàn (không tự khôi phục bản tự lưu — có thể chính nó làm dừng); tối đa 3 lần mỗi phiên
    if (++crashes <= 3) win.loadFile(path.join(__dirname, '..', 'index.html'), { query: { safe: '1', why: d.exitCode === -36861 ? 'oom' : String(d.reason || '') } });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => {
    if (dirty && pageAlive()) {
      const r = dialog.showMessageBoxSync(win, {
        type: 'warning', buttons: [L('Thoát không lưu'), L('Huỷ')], defaultId: 1, cancelId: 1,
        title: 'CADIQQ 2D', message: L('Bản vẽ có thay đổi chưa lưu.'), detail: (dirtyNames.length ? dirtyNames.slice(0, 10).join('\n') + (dirtyNames.length > 10 ? '\n…' : '') + '\n\n' : '') + L('Chọn Huỷ rồi nhấn Ctrl+S để lưu trước khi thoát.'),
      });
      if (r === 1) { e.preventDefault(); return; }
    }
    // Dự phòng: có lúc Windows đã ẩn cửa sổ, trang đã dừng mà việc đóng không xong → tiến trình chạy ẩn mãi, giữ khoá
    // "chỉ một bản" nên mở lại CADIQQ không lên gì. Quá 5 giây chưa đóng xong thì thoát hẳn.
    if (!closeTimer) closeTimer = setTimeout(() => { logEvt('close-stuck'); app.exit(0); }, 5000);
  });
  win.on('closed', () => {
    win = null; if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.destroy(); // cửa sổ ẩn còn sót (in…) không được giữ tiến trình
    if (!isMac) app.quit();
  });
}

/* ---------- Thanh menu tự vẽ: nhãn + bật menu con gốc tại chỗ ---------- */
ipcMain.handle('menu-labels', () => { const m = Menu.getApplicationMenu(); return m ? m.items.map((it) => it.label) : []; });
ipcMain.on('menu-popup', (_e, i, x, y) => {
  const m = Menu.getApplicationMenu(); const it = m && m.items[i];
  if (win && it && it.submenu) it.submenu.popup({ window: win, x: Math.round(x), y: Math.round(y), callback: () => win && win.webContents.send('menu-closed', i) });
});

/* ---------- Tự cập nhật (GitHub Releases, electron-updater) ---------- */
let updater = null;
let upd = { state: 'idle' };
const setUpd = (s) => { upd = Object.assign({ cur: app.getVersion() }, s); if (win) win.webContents.send('update-state', upd); };
/* Cách cài bản mới theo hệ điều hành:
   - Windows: bộ cài NSIS (tự tải, cài im lặng); bản portable chỉ mở trang tải.
   - Linux: AppImage (thay file) và .deb (qua pkexec) tự cài; chạy từ thư mục giải nén thì mở trang tải.
   - macOS: Squirrel.Mac chỉ cài bản có chữ ký Developer ID; chưa ký thì vẫn kiểm tra và báo bản mới, bấm là mở trang tải .dmg. */
function updateMode() {
  if (process.platform === 'win32') return process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'auto';
  if (process.platform === 'linux') return process.env.APPIMAGE || fs.existsSync(path.join(process.resourcesPath, 'package-type')) ? 'auto' : 'portable';
  if (process.platform === 'darwin') {
    // codesign -dv ghi thông tin chữ ký ra stderr; bản ad-hoc (chưa ký thật) không có "Developer ID Application"
    const r = require('child_process').spawnSync('codesign', ['-dv', '--verbose=2', path.join(process.execPath, '..', '..', '..')], { encoding: 'utf8', timeout: 10000 });
    return /Authority=Developer ID Application/.test(String(r.stderr || '') + String(r.stdout || '')) ? 'auto' : 'notify';
  }
  return 'portable';
}
let updMode = 'auto';
function initUpdater() {
  if (process.env.CADIQQ_SMOKE) { setUpd({ state: 'off' }); return; }
  if (!app.isPackaged) { setUpd({ state: 'dev' }); return; }
  updMode = updateMode();
  if (updMode === 'portable') { setUpd({ state: 'portable' }); return; } // bản chạy trực tiếp: không tự cài được, mở trang tải
  try { updater = require('electron-updater').autoUpdater; } catch (e) { setUpd({ state: 'off', error: e.message }); return; }
  updater.autoDownload = false; updater.autoInstallOnAppQuit = updMode === 'auto';
  let offered = '';
  updater.on('checking-for-update', () => { if (!/downloading|ready/.test(upd.state)) setUpd({ state: 'checking', manual: upd.manual }); });
  updater.on('update-available', (i) => {
    const manual = upd.manual; setUpd({ state: 'available', version: i.version, mode: updMode });
    // macOS không có nút Cập nhật trên thanh tiêu đề: mở hộp ghi chú phát hành (mỗi phiên một lần cho mỗi bản); nơi khác chỉ khi người dùng tự kiểm tra
    if (win && (manual || (isMac && offered !== i.version))) { offered = i.version; win.webContents.send('update-offer', upd); }
  });
  updater.on('update-not-available', () => { const manual = upd.manual; setUpd({ state: 'latest' }); if (manual && win) dialog.showMessageBox(win, { title: 'CADIQQ 2D', message: L('Bạn đang dùng bản mới nhất') + ` (v${app.getVersion()}).` }); });
  updater.on('download-progress', (p) => setUpd({ state: 'downloading', version: upd.version, percent: p.percent }));
  updater.on('update-downloaded', (i) => { setUpd({ state: 'ready', version: i.version }); installNow(); });
  updater.on('error', (e) => { const manual = upd.manual; setUpd({ state: 'error', version: upd.version, error: String((e && e.message) || e).split('\n')[0] });
    if (manual && win) dialog.showMessageBox(win, { type: 'warning', title: 'CADIQQ 2D', message: L('Không kiểm tra / tải được bản cập nhật.'), detail: upd.error }); });
  // Kiểm tra lúc mở, mỗi giờ, và khi quay lại cửa sổ (cách lần trước ≥ 15 phút) — máy để CADIQQ mở cả ngày vẫn sớm thấy bản mới
  let last = 0;
  const check = () => { if (/available|downloading|ready/.test(upd.state)) return; /* đã biết có bản mới: giữ nút xanh */ last = Date.now(); updater.checkForUpdates().catch(() => { /* lỗi đã báo qua sự kiện error */ }); };
  setTimeout(check, 6000); setInterval(check, 3600 * 1000);
  app.on('browser-window-focus', () => { if (Date.now() - last > 15 * 60 * 1000) check(); });
}
/** Cài bản đã tải: thoát, chạy bộ cài (im lặng, tự xin quyền quản trị) rồi mở lại CADIQQ */
function installNow() {
  if (!updater || upd.state !== 'ready') return;
  if (dirty) {
    const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: [L('Cài ngay, bỏ thay đổi'), L('Để sau')], defaultId: 1, cancelId: 1, title: 'CADIQQ 2D',
      message: L('Bản cập nhật đã tải xong') + ` (v${upd.version}).`, detail: L('Bản vẽ có thay đổi chưa lưu. Hãy lưu (Ctrl+S) rồi bấm lại nút Cập nhật; nếu để sau, bản mới tự cài khi bạn thoát CADIQQ.') });
    if (r !== 0) return;
  }
  dirty = false; setImmediate(() => updater.quitAndInstall(true, true));
}
ipcMain.handle('update-state', () => upd);
/* Ghi chú phát hành: lấy từ GitHub Releases (nội dung thô dạng Markdown, trang tự hiển thị) — giữ 10 phút */
let relCache = null;
ipcMain.handle('release-notes', async () => {
  if (relCache && Date.now() - relCache.t < 600000) return relCache.list;
  try {
    const r = await net.fetch('https://api.github.com/repos/ngnxuanhoa/cadiqq-2d/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CADIQQ-2D' } });
    if (!r.ok) return { error: 'HTTP ' + r.status };
    const list = (await r.json()).filter((x) => !x.draft && !x.prerelease).map((x) => ({ v: String(x.tag_name || '').replace(/^v/, ''), date: x.published_at, body: String(x.body || ''), url: x.html_url }));
    relCache = { t: Date.now(), list }; return list;
  } catch (e) { return { error: String((e && e.message) || e) }; }
});
/* Lần đầu chạy sau khi lên phiên bản (tự cập nhật hay cài tay): báo "Có gì mới" từ bản cũ tới bản này */
function checkWhatsNew() {
  if (!app.isPackaged) return;
  const f = path.join(app.getPath('userData'), 'last-version.txt'), cur = app.getVersion();
  let prev = ''; try { prev = fs.readFileSync(f, 'utf8').trim(); } catch (e) { /* lần đầu cài: không báo */ }
  if (prev === cur) return;
  try { fs.writeFileSync(f, cur); } catch (e) { /* không ghi được: lần sau báo lại, không sao */ }
  const num = (v) => v.split('.').map((x) => parseInt(x, 10) || 0), older = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
  if (prev && older(prev, cur) && win) setTimeout(() => win && !win.isDestroyed() && win.webContents.send('whats-new', { from: prev, to: cur }), 1500);
}
ipcMain.handle('update-action', () => {
  const s = upd.state;
  if (s === 'portable' || s === 'dev' || s === 'off') shell.openExternal(RELEASES);
  else if (updMode === 'notify' && (s === 'available' || s === 'error') && upd.version) shell.openExternal(REL_TAG(upd.version));
  else if (s === 'available' || (s === 'error' && upd.version)) { setUpd({ state: 'downloading', version: upd.version, percent: 0 }); updater.downloadUpdate().catch(() => { /* báo qua sự kiện error */ }); }
  else if (s === 'ready') installNow();
  else if (s !== 'downloading' && s !== 'checking') { upd.manual = true; updater.checkForUpdates().catch(() => { /* báo qua sự kiện error */ }); }
  return upd;
});


/* ---------- Song ngữ: menu & hộp thoại hệ thống ---------- */
let lang = 'vi';
const EN = {
  'Ràng buộc': 'Constraints', 'Tự gắn ràng buộc': 'Auto constrain', 'Trùng điểm': 'Coincident', 'Thẳng hàng': 'Collinear', 'Đồng tâm': 'Concentric', 'Cố định': 'Fix', 'Song song': 'Parallel', 'Vuông góc': 'Perpendicular', 'Nằm ngang': 'Horizontal', 'Thẳng đứng': 'Vertical', 'Tiếp tuyến': 'Tangent', 'Đối xứng': 'Symmetric', 'Bằng nhau': 'Equal', 'Xoá ràng buộc của đối tượng': 'Delete constraints of objects', 'Hiện/ẩn ký hiệu ràng buộc': 'Show/hide constraint markers',
  'Tệp': 'File', 'Đóng bản vẽ': 'Close drawing', 'Đóng mọi bản vẽ': 'Close all drawings', 'Bản vẽ mới': 'New drawing', 'Mở DXF…': 'Open DXF…', 'Lưu': 'Save', 'Lưu thành…': 'Save as…', 'Xuất SVG…': 'Export SVG…', 'Xuất PNG…': 'Export PNG…',
  'In / PDF…': 'Print / PDF…', 'In hàng loạt ra PDF…': 'Publish layouts to PDF…', 'Chọn thư mục lưu PDF': 'Choose a folder for the PDF files', 'Thoát': 'Exit', 'Chỉnh sửa': 'Edit', 'Hoàn tác': 'Undo', 'Làm lại': 'Redo', 'Cắt': 'Cut', 'Chép': 'Copy', 'Dán': 'Paste',
  'Chọn tất cả': 'Select all', 'Xoá': 'Erase', 'Thuộc tính': 'Properties', 'Vẽ': 'Draw', 'Đoạn thẳng': 'Line', 'Đa tuyến': 'Polyline', 'Đường tròn': 'Circle',
  'Chép kèm điểm gốc': 'Copy with Base Point', 'Dán thành khối': 'Paste as Block', 'Dán đúng toạ độ cũ': 'Paste to Original Coordinates', 'Chọn nhanh…': 'Quick Select…', 'Chọn đối tượng giống mẫu': 'Select Similar', 'Tìm và thay chữ…': 'Find and Replace…', 'Đường đôi (MLINE)': 'Multiline', 'Vành khăn (DONUT)': 'Donut', 'Miền tô đặc (SOLID)': '2D Solid', 'Đám mây đánh dấu (REVCLOUD)': 'Revision Cloud', 'Vùng che (WIPEOUT)': 'Wipeout', 'Đường dựng (XLINE)': 'Construction Line', 'Tia (RAY)': 'Ray', 'Canh theo điểm (ALIGN)': 'Align', 'Mảng theo đường dẫn': 'Path Array', 'Đảo chiều (REVERSE)': 'Reverse', 'Chép đối tượng trong khối (NCOPY)': 'Copy Nested Objects', 'Đổi không gian (CHSPACE)': 'Change Space', 'Nối tiếp': 'Continue', 'Chung gốc': 'Baseline', 'Ghi nhanh (QDIM)': 'Quick Dimension', 'Giãn đều (DIMSPACE)': 'Adjust Space', 'Dấu tâm (CENTERMARK)': 'Center Mark', 'Đường tâm (CENTERLINE)': 'Centerline', 'Đếm khối (COUNT)': 'Count Blocks',
  'Chia đều (DIVIDE)': 'Divide', 'Chia theo độ dài (MEASURE)': 'Measure Points', 'Đổi độ dài (LENGTHEN)': 'Lengthen', 'Xoá nét trùng, chồng (OVERKILL)': 'Delete Duplicates (OVERKILL)', 'Đa tuyến rộng → đường bao (PLOUTLINE)': 'Wide Polyline to Outline (PLOUTLINE)', 'Cung tròn': 'Arc', 'Hình chữ nhật': 'Rectangle', 'Đa giác': 'Polygon', 'Elip': 'Ellipse', 'Đường cong trơn (Spline)': 'Spline', 'Điểm': 'Point', 'Chữ': 'Text', 'Mặt cắt (Hatch)': 'Hatch', 'Tô chuyển màu (Gradient)': 'Gradient', 'Nạp mẫu mặt cắt (.pat)…': 'Load hatch patterns (.pat)…',
  'Khối': 'Block', 'Tạo khối…': 'Create block…', 'Chèn khối…': 'Insert block…', 'Thư viện ký hiệu…': 'Symbol library…', 'Xoá khối không dùng': 'Purge unused blocks',
  'Ghi khối ra file DXF/DWG (WBLOCK)…': 'Write block to DXF/DWG file (WBLOCK)…', 'Hiện / ẩn thuộc tính (ATTDISP)…': 'Attribute display (ATTDISP)…', 'Trích xuất thuộc tính ra bảng / CSV…': 'Extract attributes to table / CSV…', 'Thêm tham số (hiển thị / lật / kéo giãn / xoay / mảng)': 'Add parameter (visibility / flip / stretch / rotation / array)', 'Sửa khối (Block Editor)…': 'Edit block (Block Editor)…', 'Sửa khối tại chỗ (REFEDIT)': 'Edit block in place (REFEDIT)',
  'Đóng sửa khối (lưu / huỷ)': 'Close block editing (save / discard)', 'Định nghĩa thuộc tính (ATTDEF)…': 'Define attributes (ATTDEF)…', 'Sửa giá trị thuộc tính (ATTEDIT)…': 'Edit attribute values (ATTEDIT)…',
  'Khối động': 'Dynamic blocks', 'Thêm tham số (hiển thị / lật / kéo giãn)': 'Add parameter (visibility / flip / stretch)', 'Trạng thái hiển thị…': 'Visibility states…',
  'Ẩn đối tượng ở trạng thái hiện hành': 'Hide objects in current state', 'Hiện đối tượng ở trạng thái hiện hành': 'Show objects in current state', 'Đặt tham số cho tham chiếu…': 'Set reference parameters…',
  'Hiệu chỉnh': 'Modify', 'Di chuyển': 'Move', 'Sao chép': 'Copy', 'Xoay': 'Rotate', 'Tỉ lệ': 'Scale', 'Đối xứng': 'Mirror', 'Kéo giãn': 'Stretch',
  'Mảng chữ nhật': 'Rectangular array', 'Mảng tròn': 'Polar array', 'Sao chép thuộc tính': 'Match properties', 'Kích thước': 'Dimension',
  'Ngang/Đứng': 'Linear', 'Thẳng hàng': 'Aligned', 'Bán kính': 'Radius', 'Đường kính': 'Diameter', 'Góc': 'Angular', 'Kiểu kích thước…': 'Dimension style…', 'Kiểu chữ…': 'Text style…', 'Nhóm đối tượng': 'Group objects', 'Rã nhóm': 'Ungroup',
  'Mô hình (Model)': 'Model', 'Layout mới…': 'New layout…', 'Thiết lập trang…': 'Page setup…', 'Trang & khung tên…': 'Page & title block…', 'Tạo khung nhìn': 'Create viewport',
  'Tỉ lệ khung nhìn': 'Viewport scale', 'Mở rộng khung nhìn ra vùng vẽ': 'Expand viewport to drawing area', 'Chèn khung tên': 'Insert title block', 'Dung sai': 'Tolerance', 'Dung sai kích thước': 'Dimension tolerance',
  'Dung sai hình học (GD&T)…': 'Geometric tolerance (GD&T)…', 'Tra lắp ghép ISO 286…': 'ISO 286 fits table…', 'Chuỗi kích thước (stack-up)…': 'Tolerance stack-up…', 'Công cụ': 'Tools', 'Quản lý Layer…': 'Layer manager…',
  'Thiết lập bắt điểm…': 'Object snap settings…', 'Bộ layer Cơ khí': 'Mechanical layer set', 'Bộ layer Xây dựng': 'Building layer set', 'Bộ layer Điện': 'Electrical layer set',
  'Phím tắt…': 'Keyboard shortcuts…', 'Bảng màu': 'Color theme', 'Tối': 'Dark', 'Sáng': 'Light', 'Theo hệ điều hành': 'Match system',
  'Bảng kiểu nét in…': 'Plot style tables…', 'Tuỳ chọn… (OPTIONS)': 'Options…', 'Xem trước bản in': 'Plot preview', 'Chọn thư mục': 'Choose a folder',
  'Đo khoảng cách': 'Measure distance', 'Đo diện tích': 'Measure area', 'Liệt kê': 'List', 'Hiển thị': 'View', 'Toàn màn hình': 'Full screen',
  'Công cụ nhà phát triển': 'Developer tools', 'Trợ giúp': 'Help', 'Danh sách lệnh': 'Command list', 'Giới thiệu': 'About', 'Ủng hộ tác giả ♥': 'Support the author ♥', 'Ngôn ngữ / Language': 'Language / Ngôn ngữ',
  'Phần mềm CAD 2D cho cơ khí, xây dựng, điện.\nĐịnh dạng: DXF (R12 → R2018).': '2D CAD software for mechanical, building and electrical drawings.\nFormat: DXF (R12 → R2018).',
  'Kiểm tra cập nhật…': 'Check for updates…', 'Có gì mới…': "What's new…", 'Bạn đang dùng bản mới nhất': 'You are using the latest version', 'Không kiểm tra / tải được bản cập nhật.': 'Could not check for / download the update.',
  'Cài ngay, bỏ thay đổi': 'Install now, discard changes', 'Để sau': 'Later', 'Bản cập nhật đã tải xong': 'The update has been downloaded',
  'Bản vẽ có thay đổi chưa lưu. Hãy lưu (Ctrl+S) rồi bấm lại nút Cập nhật; nếu để sau, bản mới tự cài khi bạn thoát CADIQQ.': 'The drawing has unsaved changes. Save it (Ctrl+S) and press Update again; if you choose Later, the new version installs when you exit CADIQQ.',
  'Thoát không lưu': 'Exit without saving', 'Huỷ': 'Cancel', 'Bản vẽ có thay đổi chưa lưu.': 'The drawing has unsaved changes.',
  'Chọn Huỷ rồi nhấn Ctrl+S để lưu trước khi thoát.': 'Choose Cancel, then press Ctrl+S to save before exiting.',
  'Mở bản vẽ': 'Open drawing', 'Mở bản vẽ (DWG/DXF)…': 'Open drawing (DWG/DXF)…', 'Bản vẽ CAD (DWG, DXF)': 'CAD drawings (DWG, DXF)', 'Bản vẽ DWG': 'DWG drawings', 'Hỗ trợ DWG (ODA File Converter)…': 'DWG support (ODA File Converter)…', 'Mở file DXF/DWG bằng CADIQQ…': 'Open DXF/DWG files with CADIQQ…', 'Bản vẽ DXF': 'DXF drawings', 'Tất cả': 'All files', 'Lỗi mở file': 'Error opening file',
};
const L = (s) => (lang === 'en' && EN[s]) || s;
const localize = (items) => items.map((it) => { const o = Object.assign({}, it); if (o.label) o.label = L(o.label); if (Array.isArray(o.submenu)) o.submenu = localize(o.submenu); return o; });
ipcMain.on('set-lang', (_e, l) => { const n = l === 'en' ? 'en' : 'vi'; if (n !== lang) { lang = n; buildMenu(); } });

ipcMain.on('set-theme', (_e, src, now) => {
  look = now === 'light' ? 'light' : 'dark'; const s = src === 'auto' ? 'system' : src === 'light' ? 'light' : 'dark';
  if (nativeTheme.themeSource !== s) nativeTheme.themeSource = s; // menu gốc, hộp thoại của hệ điều hành
  if (!win || win.isDestroyed()) return; win.setBackgroundColor(LOOK[look].back);
  if (OWN_BAR && win.setTitleBarOverlay) try { win.setTitleBarOverlay(LOOK[look].bar); } catch (e) { /* hệ thống không hỗ trợ */ }
});
/* Phím hiện trong menu: { lệnh: phím }, giao diện gửi sang khi nạp xong và mỗi khi đổi (js/keys.js) */
let accel = { NEW: 'CmdOrCtrl+N', OPEN: 'CmdOrCtrl+O', SAVE: 'CmdOrCtrl+S', SAVEAS: 'CmdOrCtrl+Shift+S', PLOT: 'CmdOrCtrl+P', CLOSE: 'CmdOrCtrl+W', HATCH: 'CmdOrCtrl+H', '!ZOOM E': 'CmdOrCtrl+Shift+E', HELP: 'F1' };
const ACCEL = /^(CmdOrCtrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F\d{1,2}|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Delete|Backspace|Tab|[,./\\;'[\]\-=`])$/;
ipcMain.on('set-keys', (_e, o) => {
  const r = {}; for (const [c, k] of Object.entries(o || {})) if (typeof k === 'string' && ACCEL.test(k) && !(isMac && ['UNDO', 'REDO', 'SELECTALL', 'ERASE'].includes(c))) r[c] = k; // macOS: menu giành phím trước ô nhập, để các phím sửa chữ cho ô nhập
  if (JSON.stringify(r) !== JSON.stringify(accel)) { accel = r; buildMenu(); }
});

/* ---------- Menu gốc ---------- */
function buildMenu() {
  // Thanh menu tự vẽ: phím tắt do giao diện tự xử lý (app.js onKeyDown), menu chỉ hiển thị phím để tránh chạy lệnh hai lần
  const cmd = (label, c) => ({ label, accelerator: Object.prototype.hasOwnProperty.call(accel, c) ? accel[c] : undefined, registerAccelerator: !OWN_BAR, click: () => win && win.webContents.send('menu', c) });
  const tpl = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'Tệp', submenu: [
      cmd('Bản vẽ mới', 'NEW'), cmd('Mở bản vẽ (DWG/DXF)…', 'OPEN'), { role: 'recentDocuments', submenu: [{ role: 'clearRecentDocuments' }] }, { type: 'separator' },
      cmd('Lưu', 'SAVE'), cmd('Lưu thành…', 'SAVEAS'), { type: 'separator' },
      cmd('Xuất SVG…', 'EXPORT'), cmd('Xuất PNG…', 'PNGOUT'), cmd('In / PDF…', 'PLOT'), cmd('Xem trước bản in', 'PREVIEW'), cmd('In hàng loạt ra PDF…', 'PUBLISH'), { type: 'separator' },
      cmd('Đóng bản vẽ', 'CLOSE'), cmd('Đóng mọi bản vẽ', 'CLOSEALL'), ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit', label: 'Thoát' }]),
    ] },
    { label: 'Chỉnh sửa', submenu: [
      cmd('Hoàn tác', 'UNDO'), cmd('Làm lại', 'REDO'), { type: 'separator' },
      { role: 'cut', label: 'Cắt' }, { role: 'copy', label: 'Chép' }, { role: 'paste', label: 'Dán' }, cmd('Chép kèm điểm gốc', 'COPYBASE'), cmd('Dán thành khối', 'PASTEBLOCK'), cmd('Dán đúng toạ độ cũ', 'PASTEORIG'), { type: 'separator' },
      cmd('Chọn tất cả', 'SELECTALL'), cmd('Chọn nhanh…', 'QSELECT'), cmd('Chọn đối tượng giống mẫu', 'SELECTSIMILAR'), cmd('Tìm và thay chữ…', 'FIND'), { type: 'separator' }, cmd('Xoá', 'ERASE'), cmd('Thuộc tính', 'PROPERTIES'),
    ] },
    { label: 'Vẽ', submenu: [cmd('Đoạn thẳng', 'LINE'), cmd('Đường dựng (XLINE)', 'XLINE'), cmd('Tia (RAY)', 'RAY'), cmd('Đa tuyến', 'PLINE'), cmd('Đường tròn', 'CIRCLE'), cmd('Cung tròn', 'ARC'), cmd('Hình chữ nhật', 'RECTANG'), cmd('Đa giác', 'POLYGON'), cmd('Elip', 'ELLIPSE'), cmd('Đường cong trơn (Spline)', 'SPLINE'), cmd('Điểm', 'POINT'), cmd('Đường đôi (MLINE)', 'MLINE'), cmd('Vành khăn (DONUT)', 'DONUT'), cmd('Miền tô đặc (SOLID)', 'SOLID'), cmd('Đám mây đánh dấu (REVCLOUD)', 'REVCLOUD'), cmd('Vùng che (WIPEOUT)', 'WIPEOUT'), cmd('Chia đều (DIVIDE)', 'DIVIDE'), cmd('Chia theo độ dài (MEASURE)', 'MEASURE'), cmd('Chữ', 'TEXT'), { type: 'separator' }, cmd('Mặt cắt (Hatch)', 'HATCH'), cmd('Tô chuyển màu (Gradient)', 'GRADIENT'), cmd('Nạp mẫu mặt cắt (.pat)…', 'PATLOAD')] },
    { label: 'Khối', submenu: [cmd('Tạo khối…', 'BLOCK'), cmd('Chèn khối…', 'INSERT'), cmd('Thư viện ký hiệu…', 'BLOCKLIB'), cmd('Ghi khối ra file DXF/DWG (WBLOCK)…', 'WBLOCK'), { type: 'separator' },
      cmd('Sửa khối (Block Editor)…', 'BEDIT'), cmd('Sửa khối tại chỗ (REFEDIT)', 'REFEDIT'), cmd('Đóng sửa khối (lưu / huỷ)', 'BCLOSE'), { type: 'separator' },
      cmd('Định nghĩa thuộc tính (ATTDEF)…', 'ATTDEF'), cmd('Sửa giá trị thuộc tính (ATTEDIT)…', 'ATTEDIT'), cmd('Hiện / ẩn thuộc tính (ATTDISP)…', 'ATTDISP'), cmd('Trích xuất thuộc tính ra bảng / CSV…', 'ATTEXT'), { type: 'separator' },
      { label: 'Khối động', submenu: [cmd('Thêm tham số (hiển thị / lật / kéo giãn / xoay / mảng)', 'BPARAMETER'), cmd('Trạng thái hiển thị…', 'BVSTATE'), cmd('Ẩn đối tượng ở trạng thái hiện hành', 'BVHIDE'), cmd('Hiện đối tượng ở trạng thái hiện hành', 'BVSHOW'), { type: 'separator' }, cmd('Đặt tham số cho tham chiếu…', 'DYNPROP')] },
      { type: 'separator' }, cmd('Xoá khối không dùng', 'PURGE')] },
    { label: 'Hiệu chỉnh', submenu: [cmd('Di chuyển', 'MOVE'), cmd('Sao chép', 'COPY'), cmd('Xoay', 'ROTATE'), cmd('Tỉ lệ', 'SCALE'), cmd('Đối xứng', 'MIRROR'), cmd('Kéo giãn', 'STRETCH'), cmd('Canh theo điểm (ALIGN)', 'ALIGN'), cmd('Mảng theo đường dẫn', 'ARRAYPATH'), cmd('Đảo chiều (REVERSE)', 'REVERSE'), cmd('Chép đối tượng trong khối (NCOPY)', 'NCOPY'), cmd('Đổi không gian (CHSPACE)', 'CHSPACE'), { type: 'separator' }, cmd('Offset', 'OFFSET'), cmd('Đổi độ dài (LENGTHEN)', 'LENGTHEN'), cmd('Xoá nét trùng, chồng (OVERKILL)', 'OVERKILL'), cmd('Đa tuyến rộng → đường bao (PLOUTLINE)', 'PLOUTLINE'), cmd('Trim', 'TRIM'), cmd('Extend', 'EXTEND'), cmd('Fillet', 'FILLET'), cmd('Chamfer', 'CHAMFER'), cmd('Break', 'BREAK'), cmd('Join', 'JOIN'), cmd('Explode', 'EXPLODE'), { type: 'separator' }, cmd('Mảng chữ nhật', 'ARRAYRECT'), cmd('Mảng tròn', 'ARRAYPOLAR'), cmd('Sao chép thuộc tính', 'MATCHPROP')] },
    { label: 'Kích thước', submenu: [cmd('Ngang/Đứng', 'DIMLINEAR'), cmd('Thẳng hàng', 'DIMALIGNED'), cmd('Bán kính', 'DIMRADIUS'), cmd('Đường kính', 'DIMDIAMETER'), cmd('Góc', 'DIMANGULAR'), { type: 'separator' }, cmd('Nối tiếp', 'DIMCONTINUE'), cmd('Chung gốc', 'DIMBASELINE'), cmd('Ghi nhanh (QDIM)', 'QDIM'), cmd('Giãn đều (DIMSPACE)', 'DIMSPACE'), cmd('Dấu tâm (CENTERMARK)', 'CENTERMARK'), cmd('Đường tâm (CENTERLINE)', 'CENTERLINE'), { type: 'separator' }, cmd('Kiểu kích thước…', 'DIMSTYLE'), cmd('Kiểu chữ…', 'STYLE')] },
    { label: 'Layout', submenu: [cmd('Mô hình (Model)', 'MODEL'), cmd('Layout mới…', 'LAYOUT'), cmd('Thiết lập trang…', 'PAGESETUP'), cmd('Trang & khung tên…', 'TBSETUP'), { type: 'separator' }, cmd('Tạo khung nhìn', 'MVIEW'), cmd('Tỉ lệ khung nhìn', 'VPSCALE'), cmd('Mở rộng khung nhìn ra vùng vẽ', 'VPFULL'), cmd('Chèn khung tên', 'TITLEBLOCK')] },
    { label: 'Ràng buộc', submenu: [cmd('Tự gắn ràng buộc', 'AUTOCONSTRAIN'), { type: 'separator' }, cmd('Trùng điểm', 'GCCOINCIDENT'), cmd('Thẳng hàng', 'GCCOLLINEAR'), cmd('Đồng tâm', 'GCCONCENTRIC'), cmd('Cố định', 'GCFIX'), cmd('Song song', 'GCPARALLEL'), cmd('Vuông góc', 'GCPERPENDICULAR'), cmd('Nằm ngang', 'GCHORIZONTAL'), cmd('Thẳng đứng', 'GCVERTICAL'), cmd('Tiếp tuyến', 'GCTANGENT'), cmd('Đối xứng', 'GCSYMMETRIC'), cmd('Bằng nhau', 'GCEQUAL'), { type: 'separator' }, cmd('Xoá ràng buộc của đối tượng', 'DELCONSTRAINT'), cmd('Hiện/ẩn ký hiệu ràng buộc', 'CONSTRAINTBAR')] },
    { label: 'Dung sai', submenu: [cmd('Dung sai kích thước', 'DIMTOL'), cmd('Dung sai hình học (GD&T)…', 'TOLERANCE'), cmd('Tra lắp ghép ISO 286…', 'ISOFIT'), cmd('Chuỗi kích thước (stack-up)…', 'STACKUP')] },
    { label: 'Công cụ', submenu: [cmd('Quản lý Layer…', 'LAYER'), cmd('Nhóm đối tượng', 'GROUP'), cmd('Rã nhóm', 'UNGROUP'), cmd('Thiết lập bắt điểm…', 'OSNAP'), cmd('Hỗ trợ DWG (ODA File Converter)…', 'DWGSETUP'), cmd('Mở file DXF/DWG bằng CADIQQ…', 'FILEASSOC'), { type: 'separator' },
      cmd('Bộ layer Cơ khí', '!TEMPLATE M'), cmd('Bộ layer Xây dựng', '!TEMPLATE A'), cmd('Bộ layer Điện', '!TEMPLATE E'), { type: 'separator' },
      cmd('Đo khoảng cách', 'DIST'), cmd('Đo diện tích', 'AREA'), cmd('Liệt kê', 'LIST'), cmd('Đếm khối (COUNT)', 'COUNT'), { type: 'separator' }, cmd('Bảng kiểu nét in…', 'STYLESMANAGER'), cmd('Phím tắt…', 'SHORTCUTS'), cmd('Tuỳ chọn… (OPTIONS)', 'OPTIONS')] },
    { label: 'Hiển thị', submenu: [{ label: 'Bảng màu', submenu: [['Tối', 'Dark'], ['Sáng', 'Light'], ['Theo hệ điều hành', 'System']].map(([l, k]) => cmd(l, '!COLORTHEME ' + k)) }, { type: 'separator' }, cmd('Zoom Extents', '!ZOOM E'), cmd('Zoom Window', '!ZOOM W'), cmd('Zoom Previous', '!ZOOM P'), cmd('Regen', 'REGEN'), { type: 'separator' }, { role: 'togglefullscreen', label: 'Toàn màn hình' }, { role: 'toggleDevTools', label: 'Công cụ nhà phát triển' }] },
    { label: 'Trợ giúp', submenu: [cmd('Danh sách lệnh', 'HELP'), cmd('Ủng hộ tác giả ♥', 'DONATE'), cmd('Có gì mới…', 'WHATSNEW'), { label: 'Kiểm tra cập nhật…', click: () => { upd.manual = true; if (updater) updater.checkForUpdates().catch(() => {}); else shell.openExternal(RELEASES); } }, { label: 'Giới thiệu', click: () => dialog.showMessageBox(win, { title: 'CADIQQ 2D', message: `CADIQQ 2D v${app.getVersion()}`, detail: L('Phần mềm CAD 2D cho cơ khí, xây dựng, điện.\nĐịnh dạng: DXF (R12 → R2018).') }) },
      { type: 'separator' }, { label: 'Ngôn ngữ / Language', submenu: [
        { label: 'Tiếng Việt', type: 'radio', checked: lang === 'vi', click: () => win && win.webContents.send('menu', '!LANGUAGE VI') },
        { label: 'English', type: 'radio', checked: lang === 'en', click: () => win && win.webContents.send('menu', '!LANGUAGE EN') }] }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(localize(tpl)));
  if (win) win.webContents.send('menu-changed');
}

/** Đọc bản vẽ: DXF và DWG gửi nguyên byte (giao diện tự đọc DWG bằng mã riêng).
 *  opts.oda (mã riêng lỗi) → chuyển sang DXF qua ODA (thiếu ODA → needOda) */
async function readDrawing(p, opts) {
  const name = path.basename(p);
  const data = new Uint8Array(fs.readFileSync(p));
  const ver = String.fromCharCode(...data.subarray(0, 6));
  if (!/\.dwg$/i.test(p) && !/^AC1\d{3}$/.test(ver)) return { path: p, name, data };
  if (!(opts && opts.oda)) return { path: p, name, data };
  if (!oda.find()) return { path: p, name, needOda: true };
  const buf = await oda.dwgToDxf(p);
  return { path: p, name, data: new Uint8Array(buf), dwg: true };
}

/* ---------- IPC ---------- */
/* ---------- Phông nét AutoCAD (.shx): CADIQQ không kèm tệp phông, tìm trên máy ----------
   Thứ tự: thư mục bản vẽ (và Fonts con), thư mục phông của CADIQQ (lệnh SHXLOAD chép vào), thư mục Fonts của AutoCAD/Autodesk đã cài. */
const optDirs = { ctb: [], font: [], sup: [] }; // thư mục người dùng thêm trong OPTIONS
const shxName = (n) => { const b = path.basename(String(n || '')); return /^[^\\/:*?"<>|]{1,120}\.shx$/i.test(b) ? b : null; };
const shxUserDir = () => path.join(app.getPath('userData'), 'fonts');
let shxSys = null; // thư mục phông của phần mềm Autodesk đã cài (tìm một lần)
function shxSysDirs() {
  if (shxSys) return shxSys; shxSys = [];
  const roots = process.platform === 'win32' ? [process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((p) => path.join(p, 'Autodesk')) : process.platform === 'darwin' ? ['/Applications/Autodesk'] : [];
  for (const r of [...new Set(roots)]) {
    let subs = []; try { subs = fs.readdirSync(r, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse(); } catch (e) { continue; } // bản mới trước
    for (const s of subs) for (const f of ['Fonts', 'fonts']) { const p = path.join(r, s, f); try { if (fs.statSync(p).isDirectory()) { shxSys.push(p); break; } } catch (e) { /* không có */ } }
  }
  return shxSys;
}
function shxFind(dir, name) { // tìm không phân biệt hoa thường
  try { const low = name.toLowerCase(); const f = fs.readdirSync(dir).find((x) => x.toLowerCase() === low); return f ? path.join(dir, f) : null; } catch (e) { return null; }
}
const shxDirs = (docPath) => { const d = docPath ? path.dirname(String(docPath)) : ''; return [...(d ? [d, path.join(d, 'Fonts')] : []), shxUserDir(), ...optDirs.font, ...shxSysDirs()]; };
ipcMain.handle('font-list', async (_e, docPath) => { try { return await require('./fontlist').list(shxDirs(docPath)); } catch (e) { return null; } }); // phông có trên máy, cho hộp STYLE
ipcMain.handle('shx-read', async (_e, name, docPath) => {
  const n = shxName(name); if (!n) return null;
  for (const d of shxDirs(docPath)) { const p = shxFind(d, n); if (!p) continue; try { const st = fs.statSync(p); if (st.size > 0 && st.size < 64 * 1048576) return fs.readFileSync(p); } catch (e) { /* bỏ qua */ } }
  return null;
});
/* ---------- Bản vẽ tham chiếu ngoài (xref) ---------- */
const { xrefFind, IMG, EXCEL } = require('./xreffind');
/* ---------- Thư mục đặt trong OPTIONS, bảng kiểu nét in (.ctb) ---------- */
const PS = require('./plotstyles');
ipcMain.on('set-dirs', (_e, o) => { for (const k of Object.keys(optDirs)) optDirs[k] = PS.dirs(o && o[k]); });
const ctbDir = () => path.join(app.getPath('userData'), 'Plot Styles');
const ctbWhere = () => [['user', ctbDir()], ...optDirs.ctb.map((d) => ['dir', d]), ...PS.acadDirs(app.getPath('appData')).map((d) => ['acad', d])];
ipcMain.handle('ctb-list', () => PS.list(ctbWhere()));
ipcMain.handle('ctb-read', (_e, name) => PS.read(ctbWhere(), name));
ipcMain.handle('ctb-save', async (_e, name, bytes) => { const n = PS.okName(name); if (!n || !bytes || bytes.length > 4 * 1048576) return null; try { fs.mkdirSync(ctbDir(), { recursive: true }); const p = path.join(ctbDir(), n); await safeWrite(p, Buffer.from(bytes), { backup: false }); return { path: p }; } catch (e) { return null; } });
ipcMain.handle('ctb-del', async (_e, name) => { const n = PS.okName(name), p = n && shxFind(ctbDir(), n); if (!p) return false; try { await shell.trashItem(p); return true; } catch (e) { return false; } });
const appDirs = () => ({ ctb: ctbDir(), fonts: shxUserDir(), autosave: asDir(), data: app.getPath('userData') });
ipcMain.handle('app-paths', () => Object.assign(appDirs(), { acadCtb: PS.acadDirs(app.getPath('appData')), acadFonts: shxSysDirs() }));
ipcMain.handle('open-dir', async (_e, which) => { const d = Object.prototype.hasOwnProperty.call(appDirs(), which) ? appDirs()[which] : null; if (!d) return false; try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* báo khi mở */ } return !(await shell.openPath(d)); });
ipcMain.handle('pick-dir', async () => { const r = await dialog.showOpenDialog(win, { title: L('Chọn thư mục'), properties: ['openDirectory'] }); return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]; });
ipcMain.handle('image-read', async (_e, p, base) => {
  const r = xrefFind(p, base, IMG, optDirs.sup); if (!r || r.net) return r;
  return { path: r.path, name: path.basename(r.path), data: new Uint8Array(await fs.promises.readFile(r.path)) };
});
ipcMain.handle('excel-read', async (_e, p, base) => { // bảng liên kết với Excel (DATALINKUPDATE)
  const r = xrefFind(p, base, EXCEL, optDirs.sup); if (!r || r.net) return r; const s = await fs.promises.stat(r.path);
  return { path: r.path, name: path.basename(r.path), time: s.mtimeMs, data: new Uint8Array(await fs.promises.readFile(r.path)) };
});
ipcMain.handle('xref-read', async (_e, p, base) => {
  const r = xrefFind(p, base, undefined, optDirs.sup); if (!r || r.net) return r;
  return { path: r.path, name: path.basename(r.path), data: new Uint8Array(await fs.promises.readFile(r.path)) };
});
ipcMain.handle('shx-save', async (_e, name, bytes) => {
  const n = shxName(name); if (!n || !bytes || bytes.length > 64 * 1048576) return false;
  try { fs.mkdirSync(shxUserDir(), { recursive: true }); fs.writeFileSync(path.join(shxUserDir(), n), Buffer.from(bytes)); return true; } catch (e) { return false; }
});

ipcMain.handle('pick-files', async () => {
  const r = await dialog.showOpenDialog(win, { title: L('Mở bản vẽ'), properties: ['openFile', 'multiSelections'], filters: [{ name: L('Bản vẽ CAD (DWG, DXF)'), extensions: ['dwg', 'dxf'] }, { name: L('Bản vẽ DXF'), extensions: ['dxf'] }, { name: L('Bản vẽ DWG'), extensions: ['dwg'] }, { name: L('Tất cả'), extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('open-file', async (_e, given, opts) => {
  let p = given;
  if (!p) {
    const r = await dialog.showOpenDialog(win, { title: L('Mở bản vẽ'), filters: [{ name: L('Bản vẽ CAD (DWG, DXF)'), extensions: ['dwg', 'dxf'] }, { name: L('Bản vẽ DXF'), extensions: ['dxf'] }, { name: L('Bản vẽ DWG'), extensions: ['dwg'] }, { name: L('Tất cả'), extensions: ['*'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return null; p = r.filePaths[0];
  }
  try { const res = await readDrawing(p, opts); if (res.data && !(opts && opts.peek)) app.addRecentDocument(p); return res; } catch (e) { return { path: p, name: path.basename(p), error: String(e.message || e) }; }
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
/* Tự lưu ra đĩa: <dữ liệu ứng dụng>/autosave/<băm khoá>.json — mỗi bản vẽ một file, giữ 40 file mới nhất trong 30 ngày */
const AS_KEEP = 40, AS_DAYS = 30;
const asDir = () => path.join(app.getPath('userData'), 'autosave');
const asFile = (key) => path.join(asDir(), require('crypto').createHash('sha1').update(String(key)).digest('hex').slice(0, 16) + '.json');
function asList() {
  try { return fs.readdirSync(asDir()).filter((n) => /\.json$/i.test(n)).map((n) => { const p = path.join(asDir(), n); return { p, t: fs.statSync(p).mtimeMs }; }).sort((a, b) => b.t - a.t); } catch (e) { return []; }
}
let asChain = Promise.resolve(); // ghi lần lượt: hai lần tự lưu không chen nhau
ipcMain.handle('autosave-write', (_e, key, json) => (asChain = asChain.then(async () => {
  try {
    fs.mkdirSync(asDir(), { recursive: true });
    await safeWrite(asFile(key), json, { backup: false });
    const old = Date.now() - AS_DAYS * 864e5;
    asList().forEach((f, i) => { if (i >= AS_KEEP || f.t < old) { try { fs.rmSync(f.p, { force: true }); } catch (e) { /* bỏ qua */ } } });
    return true;
  } catch (e) { return false; }
})));
ipcMain.handle('autosave-read', (_e, key) => { try { return fs.readFileSync(asFile(key), 'utf8'); } catch (e) { return null; } });
ipcMain.handle('autosave-latest', () => { const f = asList()[0]; if (!f) return null; try { return fs.readFileSync(f.p, 'utf8'); } catch (e) { return null; } });
/** Hỏi chỗ lưu: { path, name } | { error: 'BUSY', name } (tệp đang mở ở thẻ khác) | null (huỷ) */
async function askSavePath(o) {
  const r = await dialog.showSaveDialog(win, { title: L('Lưu'), defaultPath: o.name, filters: o.filters });
  if (r.canceled || !r.filePath) return null; const p = r.filePath;
  const lc = (x) => (process.platform === 'linux' ? path.resolve(x) : path.resolve(x).toLowerCase());
  if ((o.busy || []).some((x) => lc(String(x)) === lc(p))) return { error: 'BUSY', name: path.basename(p) };
  return { path: p, name: path.basename(p) };
}
ipcMain.handle('save-path', (_e, o) => askSavePath(o));
ipcMain.handle('save-file', async (_e, o) => {
  let p = o.path;
  if (!p) { const r = await askSavePath(o); if (!r || r.error) return r; p = r.path; }
  // Mọi đường ghi đều qua safeWrite: file tạm → đĩa → .bak → thay; lỗi giữa chừng thì file gốc còn nguyên
  let w;
  try {
    if (/\.dwg$/i.test(p) && (o.raw || o.dwgData)) w = await safeWrite(p, Buffer.from(o.raw ? o.data : o.dwgData), { backup: o.bak !== false }); // DWG 2000/2004/2018 do mã riêng ghi sẵn
    else if (/\.dwg$/i.test(p)) {
      if (!oda.find()) return { error: 'NO_ODA' };
      w = await safeWrite(p, await oda.dxfToDwg(typeof o.data === 'string' ? o.data : Buffer.from(o.data), null, o.dwgVer), { backup: o.bak !== false });
    } else w = await safeWrite(p, typeof o.data === 'string' ? o.data : Buffer.from(o.data), { backup: o.bak !== false });
  } catch (e) { return { error: String(e.message || e) }; }
  if (/\.(dxf|dwg)$/i.test(p)) app.addRecentDocument(p);
  return { path: p, name: path.basename(p), bak: w.bak };
});
ipcMain.on('set-dirty', (_e, d) => { dirtyNames = Array.isArray(d) ? d.map(String) : []; dirty = Array.isArray(d) ? d.length > 0 : !!d; if (win) win.setDocumentEdited(dirty); });
/* ---------- In ra máy in (hộp thoại Plot) ----------
   Trang HTML ghi ra file tạm rồi nạp (URL data: chỉ chứa được ~2 MB — bản vẽ lớn trước đây không bao giờ nạp xong nên không in được).
   o: { html, page: {w,h} mm, deviceName, copies, dialog (true = hộp thoại in của Windows), color } → { ok, reason } */
ipcMain.handle('printers', async (e) => {
  try { const list = await e.sender.getPrintersAsync(); return list.map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: !!p.isDefault })); }
  catch (err) { return []; }
});
/** Lề thật của máy in cho một khổ giấy (electron/printcaps.js); máy mặc định: tìm tên trước để nhớ đúng máy */
ipcMain.handle('printer-caps', async (e, name, w, h) => {
  let n = String(name || ''); if (!n) { try { n = ((await e.sender.getPrintersAsync()).find((p) => p.isDefault) || {}).name || ''; } catch (err) { /* hỏi máy mặc định của Windows */ } }
  return require('./printcaps').query(n, w, h);
});
ipcMain.handle('print-html', async (_e, o) => {
  const tmp = path.join(os.tmpdir(), `cadiqq-print-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    fs.writeFileSync(tmp, o.html, 'utf8'); await pw.loadFile(tmp);
    const pg = o.page && o.page.w > 0 && o.page.h > 0 ? o.page : null;
    const opts = { silent: !o.dialog, printBackground: true, color: o.color !== false, copies: Math.max(1, Math.min(99, o.copies | 0 || 1)), margins: { marginType: 'none' } };
    if (o.deviceName) opts.deviceName = o.deviceName;
    if (pg) { opts.landscape = pg.w > pg.h; opts.pageSize = { width: Math.round(Math.min(pg.w, pg.h) * 1000), height: Math.round(Math.max(pg.w, pg.h) * 1000) }; }
    return await new Promise((res) => printSized(pw.webContents, opts, pg, (ok, reason) => res({ ok: !!ok, reason: ok ? '' : String(reason || '') })));
  } catch (err) { return { ok: false, reason: String(err.message || err) }; }
  finally { pw.destroy(); try { fs.unlinkSync(tmp); } catch (e) { /* bỏ qua */ } }
});

/* ---------- In hàng loạt ra PDF (PUBLISH) ----------
   o.docs: [{name, pages: [html một trang]}] — một mục = một file PDF; o.separate: ghi vào một thư mục.
   Mỗi trang in riêng (@page thường, luôn đúng khổ) rồi ghép — @page có tên của Chromium chưa ổn định khi các trang khác khổ.
   o.path: đường dẫn sẵn (một file) / o.dir: thư mục sẵn (nhiều file); không có thì hỏi người dùng. */
async function htmlToPdf(html) {
  const tmp = path.join(os.tmpdir(), `cadiqq-publish-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await pw.loadFile(tmp);
    return await pw.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  } finally { pw.destroy(); try { fs.unlinkSync(tmp); } catch (e) { /* bỏ qua */ } }
}
ipcMain.handle('print-pdf', async (_e, o) => {
  const docs = (o && o.docs) || []; if (!docs.length) return { error: 'EMPTY' };
  let out = [];
  if (!o.separate && docs.length === 1) {
    let p = o.path;
    if (!p) { const r = await dialog.showSaveDialog(win, { title: L('Lưu'), defaultPath: docs[0].name + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] }); if (r.canceled || !r.filePath) return null; p = r.filePath; }
    out = [{ p, pages: docs[0].pages }];
  } else {
    let dir = o.dir;
    if (!dir) { const r = await dialog.showOpenDialog(win, { title: L('Chọn thư mục lưu PDF'), properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths || !r.filePaths[0]) return null; dir = r.filePaths[0]; }
    out = docs.map((d) => ({ p: path.join(dir, d.name + '.pdf'), pages: d.pages }));
  }
  try {
    for (const f of out) { const bufs = []; for (const h of f.pages) bufs.push(await htmlToPdf(h)); fs.writeFileSync(f.p, mergePdf(bufs)); }
  } catch (e) { return { error: String(e.message || e) }; }
  return { paths: out.map((f) => f.p) };
});

/* ---------- Vòng đời ---------- */
// Chế độ kiểm thử (CADIQQ_SMOKE): chạy riêng, không đụng cửa sổ/thiết lập của người dùng đang mở CADIQQ
if (process.env.CADIQQ_SMOKE) app.setPath('userData', path.join(app.getPath('temp'), 'cadiqq-smoke'));
if (!process.env.CADIQQ_SMOKE && !app.requestSingleInstanceLock()) app.quit();
else {
  // Mở CADIQQ lần nữa (hoặc nhấp đúp file) khi đã có bản đang chạy: đưa cửa sổ lên; cửa sổ đã mất hoặc trang đã dừng
  // (cửa sổ ẩn không còn giao diện) thì dựng lại, không chỉ gọi "hiện" vô ích
  app.on('second-instance', (_e, argv) => {
    const f = filesFromArgv(argv);
    if (closeTimer) return; // đang thoát
    if (!win || win.isDestroyed()) { pendingOpen.push(...f); createWindow(); return; }
    if (!pageAlive()) { logEvt('reload-dead-page'); pendingOpen.push(...f); f.length = 0; win.loadFile(path.join(__dirname, '..', 'index.html'), { query: { safe: '1', why: 'gone' } }); }
    showWin(); if (win.isMinimized()) win.restore(); win.focus();
    for (const p of f) if (win.webContents.isLoading()) pendingOpen.push(p); else sendOpen(p);
  });
  app.on('open-file', (e, p) => { e.preventDefault(); sendOpen(p); }); // macOS
  app.whenReady().then(() => {
    pendingOpen.push(...filesFromArgv(process.argv)); // trước khi tạo cửa sổ (xem createWindow)
    oda.init(app.getPath('userData')); buildMenu(); createWindow(); initUpdater();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
}
