/* Phát hành bản mới lên GitHub Releases (để bản cài tự cập nhật).
   Dùng: npm run dist:win  →  node tools/release.js ["ghi chú phát hành"]
   Ghi chú viết mỗi ý một dòng "- …" thì trong CADIQQ (Trợ giúp → Có gì mới) hiện thành danh sách.
   Bản macOS / Linux do GitHub Actions (.github/workflows/build.yml) đóng gói và đưa lên bản phát hành này sau vài phút.
   Cần: gh đã đăng nhập; kho ngnxuanhoa/cadiqq-2d công khai (máy người dùng tải latest.yml + bộ cài không cần đăng nhập). */
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'); const pkg = require(path.join(root, 'package.json'));
const v = pkg.version, dist = path.join(root, 'dist');
const files = [`CADIQQ-2D-Setup-${v}.exe`, `CADIQQ-2D-Setup-${v}.exe.blockmap`, 'latest.yml', `CADIQQ-2D-Portable-${v}.exe`].map((f) => path.join(dist, f));
const miss = files.filter((f) => !fs.existsSync(f)); if (miss.length) { console.error('Thiếu file (chạy build trước):\n' + miss.join('\n')); process.exit(1); }
const yml = fs.readFileSync(path.join(dist, 'latest.yml'), 'utf8'); if (!yml.includes(`version: ${v}`)) { console.error('latest.yml không khớp phiên bản ' + v); process.exit(1); }
// Chữ ký số của bộ cài: ký khi đóng gói nếu có chứng thư (biến môi trường CSC_LINK + CSC_KEY_PASSWORD, xem README mục Phân phối)
if (process.platform === 'win32') {
  for (const f of [files[0], files[3]]) {
    let st = '?'; try { st = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${f.replace(/'/g, "''")}').Status`], { encoding: 'utf8' }).trim(); } catch (e) { /* không kiểm được */ }
    console.log(path.basename(f) + ': ' + (st === 'Valid' ? 'đã ký số' : st === 'NotSigned' ? 'CHƯA ký số (Windows SmartScreen sẽ cảnh báo)' : 'chữ ký: ' + st));
    if (st !== 'Valid' && st !== 'NotSigned' && st !== '?') { console.error('Chữ ký không hợp lệ — dừng phát hành.'); process.exit(1); }
  }
}
const notes = process.argv[2] || `CADIQQ 2D ${v}`;
execFileSync('gh', ['release', 'create', 'v' + v, ...files, '--repo', 'ngnxuanhoa/cadiqq-2d', '--title', `CADIQQ 2D ${v}`, '--notes', notes], { stdio: 'inherit' });
console.log('Đã phát hành v' + v);
