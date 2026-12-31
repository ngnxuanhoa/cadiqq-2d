/* Dịch mã Rust ra WebAssembly và nhúng (base64): rust/dwgread → js/dwgrs-wasm.js, rust/glkern → js/glk-wasm.js, rust/media → js/media-wasm.js.
   Cần bộ công cụ Rust + đích wasm32-unknown-unknown:  rustup target add wasm32-unknown-unknown
   Chạy:  node tools/build-wasm.js [dwgread | glkern | media]   (không ghi tên: dựng cả ba)
   Các tệp js/*-wasm.js được commit sẵn nên người build ứng dụng không cần cài Rust. */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
const env = { ...process.env };
const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
if (fs.existsSync(cargoBin)) env.PATH = cargoBin + path.delimiter + (env.PATH || env.Path || '');
const cargo = fs.existsSync(path.join(cargoBin, process.platform === 'win32' ? 'cargo.exe' : 'cargo')) ? path.join(cargoBin, process.platform === 'win32' ? 'cargo.exe' : 'cargo') : 'cargo';
// mỗi crate → một tệp JS nhúng base64: bộ đọc DWG và nhân tính hình của lớp GPU
for (const [name, file, key, what] of [['dwgread', 'dwgrs-wasm.js', 'DWGRS_WASM', 'bộ đọc DWG'], ['glkern', 'glk-wasm.js', 'GLK_WASM', 'nhân tính hình GPU'], ['media', 'media-wasm.js', 'MEDIA_WASM', 'bộ đọc ảnh TIFF']].filter((c) => process.argv.length < 3 || process.argv.includes(c[0]))) {
  const crate = path.join(root, 'rust', name);
  const r = spawnSync(cargo, ['build', '--release', '--target', 'wasm32-unknown-unknown'], { cwd: crate, env, stdio: 'inherit' });
  if (r.status !== 0) { console.error('cargo build lỗi:', name); process.exit(1); }
  const wasm = fs.readFileSync(path.join(crate, 'target', 'wasm32-unknown-unknown', 'release', name + '.wasm'));
  const out = path.join(root, 'js', file);
  fs.writeFileSync(out, '/* Tệp sinh tự động bởi tools/build-wasm.js từ rust/' + name + ' (' + what + ') — đừng sửa tay. */\n' +
    '(function (CAD) { CAD.' + key + ' = \'' + wasm.toString('base64') + '\'; })(globalThis.CAD = globalThis.CAD || {});\n');
  console.log('Đã ghi', path.relative(root, out), (wasm.length / 1024).toFixed(0) + ' KB wasm');
}
