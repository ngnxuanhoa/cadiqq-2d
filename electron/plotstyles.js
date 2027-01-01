/* CADIQQ 2D - Tìm bảng kiểu nét in (.ctb, .stb) trên máy: thư mục của CADIQQ, thư mục thêm trong OPTIONS, thư mục Plot Styles của AutoCAD (chỉ đọc). */
'use strict';
const fs = require('fs'), path = require('path');
/** Tên tệp .ctb, .stb hợp lệ (không kèm đường dẫn) | null */
const okName = (n) => { n = String(n || ''); return /^[^\\/:*?"<>|\0]{1,120}\.[cs]tb$/i.test(n) && !/^\.+[cs]tb$/i.test(n) ? n : null; };
/** Danh sách thư mục lấy từ thiết lập: chỉ đường dẫn tuyệt đối */
const dirs = (a) => (Array.isArray(a) ? a.filter((p) => typeof p === 'string' && p.length < 1000 && !p.includes('\0') && path.isAbsolute(p)).slice(0, 20) : []);
const subs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name); } catch (e) { return []; } };
/** %APPDATA%\Autodesk\<AutoCAD năm>\R<bản>\<ngôn ngữ>\Plotters\Plot Styles, đời mới trước */
function acadDirs(appData) {
  const out = [], root = path.join(String(appData || ''), 'Autodesk');
  for (const p of subs(root).filter((n) => /autocad/i.test(n)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) for (const r of subs(path.join(root, p)).sort().reverse()) for (const l of subs(path.join(root, p, r))) {
    const d = path.join(root, p, r, l, 'Plotters', 'Plot Styles'); try { if (fs.statSync(d).isDirectory()) out.push(d); } catch (e) { /* không có */ }
  }
  return out;
}
/** where: [[nguồn, thư mục]] theo thứ tự ưu tiên → [{ name, src }], mỗi tên một lần */
function list(where) {
  const m = new Map();
  for (const [src, d] of where) { let L = []; try { L = fs.readdirSync(d); } catch (e) { continue; } for (const n of L) if (okName(n) && !m.has(n.toUpperCase())) m.set(n.toUpperCase(), { name: n, src }); }
  return [...m.values()];
}
/** Nội dung tệp theo tên (không phân biệt hoa thường) | null */
function read(where, name) {
  const n = okName(name); if (!n) return null; const U = n.toUpperCase();
  for (const [, d] of where) { let f = null; try { f = fs.readdirSync(d).find((x) => x.toUpperCase() === U); } catch (e) { continue; } if (!f) continue; try { const p = path.join(d, f), s = fs.statSync(p); if (s.isFile() && s.size > 0 && s.size < 4 * 1048576) return fs.readFileSync(p); } catch (e) { /* nơi khác */ } }
  return null;
}
module.exports = { okName, dirs, acadDirs, list, read };
