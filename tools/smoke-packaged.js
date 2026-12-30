/* Chạy thử bản đã đóng gói (dist/…-unpacked, .app) ở chế độ tự kiểm tra: vẽ, ghi DWG/DXF rồi đọc lại bằng bộ đọc Rust/WASM.
   Dùng: node tools/smoke-packaged.js [đường dẫn file chạy]  — không đưa đường dẫn thì tự tìm trong dist theo hệ điều hành.
   Trên Linux không màn hình (CI): xvfb-run -a node tools/smoke-packaged.js */
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const dist = path.join(__dirname, '..', 'dist');
function findExe() {
  if (process.platform === 'win32') return path.join(dist, 'win-unpacked', 'CADIQQ 2D.exe');
  if (process.platform === 'darwin') {
    const dirs = fs.readdirSync(dist).filter((d) => /^mac/.test(d)).sort((a, b) => (b.includes(process.arch) ? 1 : 0) - (a.includes(process.arch) ? 1 : 0));
    for (const d of dirs) { const p = path.join(dist, d, 'CADIQQ 2D.app', 'Contents', 'MacOS', 'CADIQQ 2D'); if (fs.existsSync(p)) return p; }
    return null;
  }
  const d = path.join(dist, 'linux-unpacked'); if (!fs.existsSync(d)) return null;
  const f = fs.readdirSync(d).find((x) => /^cadiqq/i.test(x) && !/\./.test(x)); return f && path.join(d, f);
}
const exe = process.argv[2] || findExe();
if (!exe || !fs.existsSync(exe)) { console.error('Không thấy file chạy đã đóng gói:', exe); process.exit(1); }
const js = `(async () => { const a = CAD.app, N = window.cadNative;
  a.runScript('REC 0,0 @50,30'); a.runScript('CIRCLE 25,15 8');
  if (CAD.DWGRS && CAD.DWGRS.ready) await CAD.DWGRS.ready();
  const back = (bytes) => { const d = new CAD.Doc(); CAD.DXF.load(d, bytes); return d.model.length; };
  const dwg = CAD.DWG.write(a.doc, { version: 'AC1032' }), dxf = new TextEncoder().encode(CAD.DXF.save2018(a.doc));
  return JSON.stringify({ platform: N && N.platform, ents: a.doc.model.length, cmds: Object.keys(CAD.Commands.COMMANDS).length, dwg: back(dwg), dxf: back(dxf), notes: typeof a.ui.whatsNewDialog }); })()`;
const args = process.platform === 'linux' ? ['--no-sandbox'] : [];
const r = spawnSync(exe, args, { encoding: 'utf8', timeout: 120000, env: { ...process.env, CADIQQ_SMOKE: '1', CADIQQ_SMOKE_JS: js } });
const out = (r.stdout || '') + (r.stderr || '');
// AppImage tự giải nén in tên tệp ra cùng luồng, theo khối: kết quả có thể nối vào giữa dòng tên tệp, nên tìm ở bất kỳ đâu
const m = /SMOKE (?:FAIL .*|\{.*?\})/.exec(out), line = m && m[0];
const noise = /shared_image|raster_buffer|StagingBuffer|dbus|Fontconfig|gpu_init|viz_main|command_buffer|gles2|angle|GPU process/i;
console.log(line || [`exit=${r.status} signal=${r.signal || ''} error=${r.error ? r.error.message : ''}`, ...out.split(/\r?\n/).filter((l) => l.trim() && !noise.test(l)).slice(-40)].join('\n'));
let ok = false; try { const j = JSON.parse(line.slice(6)); ok = j.ents === 2 && j.dwg === 2 && j.dxf === 2 && j.notes === 'function'; } catch (e) { /* không có kết quả */ }
console.log(ok ? 'Bản đóng gói chạy tốt.' : 'Bản đóng gói LỖI.');
process.exit(ok ? 0 : 1);
