/* Khổ giấy gửi cho máy in.
   Chromium chỉ ghi chiều rộng, chiều dài vào thiết lập in (DEVMODE). Nhiều trình điều khiển (Brother…) bỏ qua hai số đó khi không có
   mã khổ giấy của Windows (dmPaperSize), rồi in theo khổ mặc định, thường là A4. Mã khổ nằm ở mediaSize.vendor_id; Electron không cho truyền nên chèn ở đây. */
'use strict';
/** Khổ chuẩn của Windows (DMPAPER_…): [mã, cạnh ngắn, cạnh dài] mm. A1, A0 không có mã chuẩn: gửi theo kích thước */
const SIZES = [[9, 210, 297], [8, 297, 420], [66, 420, 594], [11, 148, 210], [70, 105, 148], [12, 257, 364], [13, 182, 257], [1, 215.9, 279.4], [5, 215.9, 355.6], [3, 279.4, 431.8]];
/** Mã khổ giấy của trang w × h (mm, chiều nào cũng được); 0: không phải khổ chuẩn */
const paperId = (w, h) => { const a = Math.min(w, h), b = Math.max(w, h), q = SIZES.find((s) => Math.abs(s[1] - a) <= 1 && Math.abs(s[2] - b) <= 1); return q ? q[0] : 0; };
/** webContents.print kèm mã khổ giấy của trang pg = { w, h } (mm) */
function printSized(wc, opts, pg, cb) {
  const id = process.platform === 'win32' && pg ? paperId(pg.w, pg.h) : 0, base = wc._print;
  if (id && typeof base === 'function') wc._print = function (o, f) { delete wc._print; if (o && o.mediaSize) o.mediaSize.vendor_id = String(id); return base.call(wc, o, f); };
  wc.print(opts, cb);
}
module.exports = { paperId, printSized };
