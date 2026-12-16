/* Dịch bộ đọc DWG viết bằng Rust (rust/dwgread) ra WebAssembly và nhúng vào js/dwgrs-wasm.js (base64).
   Cần bộ công cụ Rust + đích wasm32-unknown-unknown:  rustup target add wasm32-unknown-unknown
   Chạy:  node tools/build-wasm.js
   Tệp js/dwgrs-wasm.js được commit sẵn nên người build ứng dụng không cần cài Rust. */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), crate = path.join(root, 'rust', 'dwgread');
const env = { ...process.env };
const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
if (fs.existsSync(cargoBin)) env.PATH = cargoBin + path.delimiter + (env.PATH || env.Path || '');
const cargo = fs.existsSync(path.join(cargoBin, process.platform === 'win32' ? 'cargo.exe' : 'cargo')) ? path.join(cargoBin, process.platform === 'win32' ? 'cargo.exe' : 'cargo') : 'cargo';
const r = spawnSync(cargo, ['build', '--release', '--target', 'wasm32-unknown-unknown'], { cwd: crate, env, stdio: 'inherit' });
if (r.status !== 0) { console.error('cargo build lỗi'); process.exit(1); }
const wasm = fs.readFileSync(path.join(crate, 'target', 'wasm32-unknown-unknown', 'release', 'dwgread.wasm'));
const out = path.join(root, 'js', 'dwgrs-wasm.js');
fs.writeFileSync(out, '/* Tệp sinh tự động bởi tools/build-wasm.js từ rust/dwgread — đừng sửa tay. */\n' +
  '(function (CAD) { CAD.DWGRS_WASM = \'' + wasm.toString('base64') + '\'; })(globalThis.CAD = globalThis.CAD || {});\n');
console.log('Đã ghi', path.relative(root, out), (wasm.length / 1024).toFixed(0) + ' KB wasm');
