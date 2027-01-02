/* Đo phần JavaScript / Rust, liệt kê hàm tính toán còn bằng JS và chặn phát hành khi thêm hàm tính toán JS mà không ghi lý do.
   node tools/rust-ratio.js [mốc git]     so với mốc (không ghi: thẻ phiên bản gần nhất); mã thoát 1 khi có hàm chưa ghi lý do
   node tools/rust-ratio.js --list        danh sách hàm tính toán JS hiện có, theo tệp (để cập nhật docs/LO-TRINH-RUST.md)
   Ghi lý do: chú thích có chữ "giữ JS:" trong hàm, hoặc ở một trong ba dòng ngay trên hàm.
   "Hàm tính toán" là ước lượng: từ 600 byte, từ 8 phép số học / Math. / G. trở lên và từ 6 phép mỗi KB, không đụng DOM, không hỏi người dùng. */
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'); let ts;
try { ts = require('typescript'); } catch (e) { console.error('Cần gói typescript trong node_modules (electron-builder thường kéo theo).'); process.exit(2); }
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const isJs = (f) => /^js\/[^/]+\.js$/.test(f) && !/-wasm\.js$|lang-en\.js$/.test(f), isRs = (f) => /^rust\/[^/]+\/src\/.+\.rs$/.test(f);
const UI = /document\.|addEventListener|innerHTML|createElement|ctx\.|cad\.(print|echo|ask)|type: '(select|point|keyword|entity|number|dist)'/;
const OPS = new Set([ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.AsteriskAsteriskToken, ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken]);

function scan(file, src) {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS), rows = src.split('\n'), out = [];
  const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
  const nameOf = (n) => { if (n.name) return n.name.getText(); const p = n.parent; return ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) ? p.name.getText() : ts.isBinaryExpression(p) ? p.left.getText() : ''; };
  const ops = (n) => { let k = 0; const go = (x) => { if (ts.isBinaryExpression(x) && OPS.has(x.operatorToken.kind) || ts.isPropertyAccessExpression(x) && /^(Math|G)$/.test(x.expression.getText())) k++; ts.forEachChild(x, go); }; go(n); return k; };
  const go = (n) => {
    if (isFn(n) && nameOf(n)) {
      const t = n.getText(), b = Buffer.byteLength(t);
      if (b <= 30000) { // lớn hơn: coi như vỏ bọc, xét các hàm bên trong
        const m = b >= 600 && !UI.test(t) ? ops(n) : 0;
        if (m >= 8 && m / (b / 1024) >= 6) { const line = sf.getLineAndCharacterOfPosition(n.getStart()).line; out.push({ file, name: nameOf(n), line: line + 1, b, why: /giữ JS:/.test(t) || /giữ JS:/.test(rows.slice(Math.max(0, line - 3), line + 1).join('\n')) }); }
        return;
      }
    }
    ts.forEachChild(n, go);
  };
  go(sf); return out;
}
const now = (ok, dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map((f) => dir + '/' + String(f).replace(/\\/g, '/')).filter(ok), read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n'); // như trong git
const kb = (n) => (n / 1024).toFixed(1), sum = (L, f) => L.reduce((a, x) => a + f(x), 0), size = (f) => Buffer.byteLength(read(f));
const js = now(isJs, 'js'), rs = now(isRs, 'rust'), cur = js.flatMap((f) => scan(f, read(f))), J = sum(js, size), R = sum(rs, size);
console.log(`JavaScript ${kb(J)} KB, Rust ${kb(R)} KB (Rust ${(100 * R / (J + R)).toFixed(1)} %); hàm tính toán còn bằng JS (ước lượng): ${cur.length} hàm, ${kb(sum(cur, (r) => r.b))} KB`);
if (process.argv.includes('--list')) {
  const by = new Map(); for (const r of cur) by.set(r.file, (by.get(r.file) || []).concat(r));
  for (const [f, L] of [...by].sort((a, b) => sum(b[1], (r) => r.b) - sum(a[1], (r) => r.b))) console.log(`${f} ${kb(sum(L, (r) => r.b))} KB: ` + L.sort((a, b) => b.b - a.b).map((r) => `${r.name}:${r.line} ${kb(r.b)}`).join(', '));
  process.exit(0);
}
const ref = process.argv[2] || git('describe', '--tags', '--abbrev=0').trim(), memo = new Map(), len = new Map(); let old, diff;
try { for (const l of git('ls-tree', '-r', '-l', ref).split('\n')) { const m = /^\S+ blob \S+ +(\d+)\t(.+)$/.exec(l); if (m) len.set(m[2], +m[1]); } old = [...len.keys()]; diff = new Set(git('diff', '--name-only', ref, '--', 'js').split('\n')); } catch (e) { console.error('Không có mốc ' + ref + ' trong kho trên máy: chạy "git fetch --tags" hoặc ghi mã commit.'); process.exit(2); }
const was = (f) => { if (!memo.has(f)) memo.set(f, git('show', ref + ':' + f)); return memo.get(f); };
const J0 = sum(old.filter(isJs), (f) => len.get(f)), R0 = sum(old.filter(isRs), (f) => len.get(f)), sg = (n) => (n >= 0 ? '+' : '') + kb(n) + ' KB';
console.log(`So với ${ref}: JavaScript ${sg(J - J0)}, Rust ${sg(R - R0)}`);
const had = new Map(); for (const f of old.filter(isJs)) if (js.includes(f) && diff.has(f)) for (const r of scan(f, was(f))) { const k = f + ' ' + r.name; had.set(k, (had.get(k) || []).concat(r.b)); }
const same = new Set(js.filter((f) => old.includes(f) && !diff.has(f))); let bad = 0;
for (const r of cur) {
  if (same.has(r.file)) continue; const L = had.get(r.file + ' ' + r.name); let b0 = 0;
  if (L && L.length) { let i = 0; L.forEach((b, j) => { if (Math.abs(b - r.b) < Math.abs(L[i] - r.b)) i = j; }); b0 = L.splice(i, 1)[0]; }
  if (r.b - b0 < 300) continue; if (!r.why) bad++;
  console.log(`  ${r.why ? 'có lý do ' : 'CHƯA GHI LÝ DO'}  ${r.file}:${r.line} ${r.name} ${b0 ? 'lớn thêm' : 'mới'} ${kb(r.b - b0)} KB`);
}
console.log(bad ? `${bad} hàm tính toán JS mới hoặc lớn thêm chưa ghi lý do: chuyển sang Rust, hoặc thêm chú thích "giữ JS: …".` : 'Không có hàm tính toán JS mới thiếu lý do.');
process.exitCode = bad ? 1 : 0;
