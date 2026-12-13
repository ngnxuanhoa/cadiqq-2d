/* CADIQQ 2D - Hỗ trợ DWG qua ODA File Converter (Open Design Alliance).
   CADIQQ không đóng gói ODA; người dùng cài từ trang chính thức của ODA (miễn phí), CADIQQ tự tìm và gọi ngầm:
   DWG → DXF khi mở, DXF → DWG khi lưu. */
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');

const PAGE = 'https://www.opendesign.com/guestfiles/oda_file_converter';
const WIN_MSI = 'https://www.opendesign.com/guestfiles/get?filename=ODAFileConverter_QT6_vc16_amd64dll.msi';
const VERSIONS = ['ACAD2018', 'ACAD2013', 'ACAD2010', 'ACAD2007', 'ACAD2004', 'ACAD2000', 'ACAD14', 'ACAD12'];

let cfgFile = null; let cfg = {};
function init(userData) {
  cfgFile = path.join(userData, 'oda.json');
  try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) || {}; } catch (e) { cfg = {}; }
}
function saveCfg() { try { fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 1)); } catch (e) { /* bỏ qua */ } }

const verKey = (s) => (s.match(/\d+/g) || []).map((n) => n.padStart(6, '0')).join('.');
function listDir(d) { try { return fs.readdirSync(d); } catch (e) { return []; } }
/** Các vị trí cài đặt thường gặp của ODA File Converter */
function candidates() {
  const out = [];
  if (process.platform === 'win32') {
    for (const pf of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], 'C:\\Program Files']) {
      if (!pf) continue; const base = path.join(pf, 'ODA');
      listDir(base).filter((n) => /^ODAFileConverter/i.test(n)).sort((a, b) => verKey(b).localeCompare(verKey(a)))
        .forEach((n) => out.push(path.join(base, n, 'ODAFileConverter.exe')));
    }
  } else if (process.platform === 'darwin') {
    out.push('/Applications/ODAFileConverter.app/Contents/MacOS/ODAFileConverter');
    out.push(path.join(os.homedir(), 'Applications/ODAFileConverter.app/Contents/MacOS/ODAFileConverter'));
  } else {
    out.push('/usr/bin/ODAFileConverter', '/usr/local/bin/ODAFileConverter');
    listDir('/opt').filter((n) => /^ODAFileConverter/i.test(n)).forEach((n) => out.push(path.join('/opt', n, 'ODAFileConverter')));
  }
  return out;
}
const isFile = (p) => { try { return !!p && fs.statSync(p).isFile(); } catch (e) { return false; } };
function find() {
  if (isFile(process.env.CADIQQ_ODA)) return process.env.CADIQQ_ODA;
  if (isFile(cfg.path)) return cfg.path;
  return candidates().find(isFile) || null;
}
function status() { const p = find(); return { found: !!p, path: p, platform: process.platform, page: PAGE }; }
function setPath(p) { if (!isFile(p)) return false; cfg.path = p; saveCfg(); return true; }

/** Chạy ODA cho một file: type 'DXF' | 'DWG', ver vd 'ACAD2018'. Trả về Buffer của file kết quả. */
function convert(inFile, type, ver = 'ACAD2018') {
  const exe = find(); if (!exe) return Promise.reject(Object.assign(new Error('ODA File Converter chưa được cài.'), { code: 'NO_ODA' }));
  if (!VERSIONS.includes(ver)) ver = 'ACAD2018';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadiqq-oda-'));
  const inDir = path.join(tmp, 'in'), outDir = path.join(tmp, 'out'); fs.mkdirSync(inDir); fs.mkdirSync(outDir);
  const ext = path.extname(inFile).toLowerCase() || '.dxf';
  fs.copyFileSync(inFile, path.join(inDir, 'drawing' + ext));
  const args = [inDir, outDir, ver, type, '0', '1', '*' + ext];
  return new Promise((resolve, reject) => {
    let log = '';
    // Bộ chuyển đổi giả lập (.js) chỉ dùng cho kiểm thử tự động
    const ch = /\.js$/i.test(exe)
      ? spawn(process.execPath, [exe, ...args], { windowsHide: true, env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }) })
      : spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe) });
    ch.stdout && ch.stdout.on('data', (d) => { log += d; }); ch.stderr && ch.stderr.on('data', (d) => { log += d; });
    const timer = setTimeout(() => { try { ch.kill(); } catch (e) { /* bỏ qua */ } }, 180000);
    ch.on('error', (e) => { clearTimeout(timer); cleanup(); reject(e); });
    ch.on('close', () => {
      clearTimeout(timer);
      const want = '.' + type.toLowerCase();
      const outs = listDir(outDir);
      const f = outs.find((n) => n.toLowerCase().endsWith(want));
      const errs = outs.filter((n) => /\.err$/i.test(n)).map((n) => { try { return fs.readFileSync(path.join(outDir, n), 'utf8'); } catch (e) { return ''; } }).join('\n');
      if (!f) { cleanup(); reject(new Error(('ODA không tạo được file ' + type + '. ' + (errs || log)).trim())); return; }
      const buf = fs.readFileSync(path.join(outDir, f)); cleanup(); resolve(buf);
    });
    function cleanup() { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* bỏ qua */ } }
  });
}
/** DWG → DXF (đọc) */
async function dwgToDxf(file) { return convert(file, 'DXF', 'ACAD2018'); }
/** Nội dung DXF → DWG. target: ghi thẳng vào đó; null: chỉ trả về nội dung (Buffer) để người gọi ghi an toàn */
async function dxfToDwg(dxfText, target, ver) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadiqq-dxf-'));
  try {
    const src = path.join(tmp, 'drawing.dxf'); fs.writeFileSync(src, dxfText);
    const buf = await convert(src, 'DWG', ver || 'ACAD2018'); if (!target) return buf; fs.writeFileSync(target, buf); return buf.length;
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* bỏ qua */ } }
}

/** Tải tệp (theo chuyển hướng) */
function download(url, dest, onProgress, depth = 0) {
  return new Promise((resolve, reject) => {
    if (depth > 6) { reject(new Error('Quá nhiều chuyển hướng')); return; }
    const req = https.get(url, { headers: { 'User-Agent': 'CADIQQ-2D' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); resolve(download(new URL(res.headers.location, url).toString(), dest, onProgress, depth + 1)); return; }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      const ct = String(res.headers['content-type'] || ''); if (/text\/html/i.test(ct)) { res.resume(); reject(new Error('Trang tải trả về HTML thay vì bộ cài')); return; }
      const total = +res.headers['content-length'] || 0; let got = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', (c) => { got += c.length; if (onProgress) onProgress(got, total); });
      res.pipe(out); out.on('finish', () => out.close(() => resolve(dest))); out.on('error', reject);
    });
    req.on('error', reject); req.setTimeout(60000, () => req.destroy(new Error('Hết thời gian chờ')));
  });
}
/** Windows: tải bộ cài .msi từ trang ODA rồi mở trình cài (người dùng tự đồng ý điều khoản của ODA). Hệ khác: mở trang tải. */
async function install(shell, onProgress) {
  if (process.platform !== 'win32') { await shell.openExternal(PAGE); return { mode: 'page' }; }
  const dest = path.join(os.tmpdir(), 'ODAFileConverter_setup.msi');
  try {
    await download(WIN_MSI, dest, onProgress);
    if (fs.statSync(dest).size < 1e6) throw new Error('Tệp tải về quá nhỏ');
    const err = await shell.openPath(dest); if (err) throw new Error(err);
    return { mode: 'installer' };
  } catch (e) {
    await shell.openExternal(PAGE);
    return { mode: 'page', error: String(e.message || e) };
  }
}

module.exports = { init, find, status, setPath, convert, dwgToDxf, dxfToDwg, install, PAGE, VERSIONS };
