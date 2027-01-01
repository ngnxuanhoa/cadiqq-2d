/* CADIQQ 2D - Danh sách phông có trên máy cho hộp STYLE: phông TrueType / OpenType của hệ thống và của người dùng, phông nét SHX.
   Chỉ đọc phần đầu và bảng tên của từng tệp; nhận diện bằng Rust (rust/media/src/flist.rs, nhúng ở js/media-wasm.js). */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const HEAD = 4096, CAP = 1 << 18, MAXF = 6000;

let mod = null; // dịch một lần
async function wasm() {
  if (!mod) { const C = globalThis.CAD = globalThis.CAD || {}; if (!C.MEDIA_WASM) require('../js/media-wasm.js'); mod = await WebAssembly.compile(Buffer.from(C.MEDIA_WASM, 'base64')); delete C.MEDIA_WASM; }
  return (await WebAssembly.instantiate(mod, {})).exports;
}
/** Hỏi Rust với các đoạn [[vị trí, dữ liệu]] → các dòng trả lời */
function ask(X, parts) {
  let n = 0; for (const [, b] of parts) n += 8 + b.length; const p = X.md_inp(n), u = Buffer.from(X.memory.buffer, p, n); let i = 0;
  for (const [o, b] of parts) { u.writeUInt32LE(o, i); u.writeUInt32LE(b.length, i + 4); b.copy(u, i + 8); i += 8 + b.length; }
  const k = X.font_run(); return Buffer.from(X.memory.buffer, X.pdf_txt(), k).toString('utf8').split('\n').filter(Boolean);
}
/** Nhận diện một tệp → các dòng kết quả; [] khi không phải phông hoặc không đọc được */
async function probe(X, file) {
  let h = null;
  try {
    h = await fs.promises.open(file, 'r'); const rd = async (o, n) => { const b = Buffer.alloc(n), r = await h.read(b, 0, n, o); return [o, b.subarray(0, r.bytesRead)]; }; const parts = [await rd(0, HEAD)];
    for (let t = 0; t < 4; t++) {
      const R = ask(X, parts); if (!R.length || R[0][0] !== '?') return R; let got = 0;
      for (const q of R.slice(0, 400)) { const [o, n] = q.slice(1).split(',').map(Number); if (!(n > 0 && n <= CAP)) return []; const p = await rd(o, n); if (p[1].length < n) return []; got++; parts.push(p); } if (!got) return [];
    }
  } catch (e) { /* tệp bị khoá, hỏng */ } finally { if (h) await h.close().catch(() => {}); }
  return [];
}
/** Thư mục phông của hệ điều hành và của người dùng */
function sysDirs() {
  const H = os.homedir();
  if (process.platform === 'win32') return [path.join(process.env.SystemRoot || 'C:\\Windows', 'Fonts'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')].filter(Boolean);
  if (process.platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', path.join(H, 'Library', 'Fonts')];
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(H, '.local', 'share', 'fonts'), path.join(H, '.fonts')];
}
async function walk(d, re, deep, out) {
  let L = []; try { L = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { return out; }
  for (const f of L) { if (out.length >= MAXF) break; const p = path.join(d, f.name); if (f.isDirectory()) { if (deep > 0) await walk(p, re, deep - 1, out); } else if (re.test(f.name)) out.push(p); } return out;
}
const seen = new Map(); // tệp đã nhận diện: đường dẫn → { k: cỡ + giờ sửa, R }
async function rows(X, files) {
  const out = new Array(files.length); let i = 0;
  const run = async () => { while (i < files.length) { const n = i++, f = files[n]; try { const s = await fs.promises.stat(f), k = s.size + '|' + s.mtimeMs; let c = seen.get(f); if (!c || c.k !== k) { c = { k, R: await probe(X, f) }; seen.set(f, c); } out[n] = c.R; } catch (e) { out[n] = []; } } };
  await Promise.all(Array.from({ length: 8 }, run)); return out;
}
/** → { tt: [{ f: tên tệp, n: họ, s: dáng, b, i, k: mã 1071 chưa kể đậm nghiêng, u: tên đầy đủ, r: họ gốc, w: độ đậm }], shx: [{ f, t: 'shapes' | 'unifont' | 'bigfont' }] }; dirs: thư mục có phông SHX theo thứ tự ưu tiên */
async function list(dirs, sys) {
  const X = await wasm(), T = [], S = [], tt = [], shx = [], had = new Set();
  for (const d of sys || sysDirs()) await walk(d, /\.(ttf|ttc|otf)$/i, process.platform === 'win32' ? 0 : 4, T);
  for (const d of dirs || []) await walk(d, /\.shx$/i, 0, S);
  const A = await rows(X, T), B = await rows(X, S);
  A.forEach((R, i) => { for (const l of R) { const [c, n, s, b, t, k, u, r, w] = l.split('\t'); if (c === 'T') tt.push({ f: path.basename(T[i]), n, s, b: +b, i: +t, k: +k, u, r, w: +w }); } });
  B.forEach((R, i) => { const f = path.basename(S[i]), q = f.toLowerCase(), t = R[0] && R[0].split('\t')[1]; if (had.has(q) || !t) return; had.add(q); if (t !== 'form') shx.push({ f, t }); });
  return { tt, shx };
}
module.exports = { list, sysDirs };
