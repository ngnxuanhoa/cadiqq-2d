/* CADIQQ 2D - Tìm tệp của bản vẽ tham chiếu ngoài (xref).
   Thứ tự như AutoCAD: đường dẫn ghi trong bản vẽ, đường dẫn tương đối theo thư mục bản vẽ chủ, rồi tên tệp trong chính thư mục đó, trong các thư mục thêm (more).
   Đường dẫn do bản vẽ (có thể nhận từ người lạ) quyết định: chỉ đọc .dwg/.dxf (ảnh gắn ngoài: chỉ đuôi ảnh) và không tự kết nối tới máy chủ mạng lạ
   (\\máy\thư-mục: Windows gửi thông tin đăng nhập khi mở), trừ khi bản vẽ chủ cũng nằm trên máy chủ đó. */
'use strict';
const fs = require('fs'), path = require('path');
const host = (p) => { const m = /^[\\/]{2}([^\\/]+)/.exec(String(p || '')); return m ? m[1].toLowerCase() : null; };
/** → { path } | { net: true } | null */
function xrefFind(given, base, ext = /\.(dwg|dxf)$/i, more = []) {
  let p = String(given || '').trim(); if (!p || p.includes('\0') || !ext.test(p)) return null;
  const win = process.platform === 'win32'; if (!win) p = p.replace(/\\/g, '/');
  const dir = base ? path.dirname(base) : null; const name = p.split(/[\\/]/).pop(); const list = []; let net = false;
  const add = (q) => { const h = host(q); if (h && h !== host(base)) { net = true; return; } list.push(q); };
  const drive = /^[A-Za-z]:/.test(p);
  if (host(p)) add(p); else if (path.isAbsolute(p) || (win && drive)) add(path.resolve(p)); else if (dir && !drive) add(path.resolve(dir, p));
  if (dir) add(path.join(dir, name));
  for (const d of more) list.push(path.join(d, name)); // thư mục người dùng thêm trong OPTIONS
  for (const q of list) { try { const s = fs.statSync(q); if (s.isFile() && s.size > 0 && s.size < 512 * 1048576) return { path: q }; } catch (e) { /* thử nơi khác */ } }
  return net ? { net: true } : null;
}
/** Tệp ảnh gắn ngoài: chỉ đọc các đuôi ảnh */
const IMG = /\.(png|jpe?g|jfif|bmp|dib|gif|webp|tiff?|pdf)$/i;
/** Bảng tính Excel của liên kết dữ liệu */
const EXCEL = /\.(xlsx|xlsm|xls)$/i;
module.exports = { xrefFind, IMG, EXCEL };
