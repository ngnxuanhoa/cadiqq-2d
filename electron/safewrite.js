/* CADIQQ 2D - Ghi file an toàn: ghi ra file tạm cạnh đích, đẩy xuống đĩa, kiểm tra kích thước,
   giữ bản cũ thành .bak (giống AutoCAD) rồi mới thay. Lỗi giữa chừng: file gốc còn nguyên. */
'use strict';
const fs = require('fs');
const path = require('path');

/** Tên bản sao lưu: Ban-ve.dwg → Ban-ve.bak (như AutoCAD); Ban-ve.dxf → Ban-ve.dxf.bak (khỏi đè .bak của file .dwg cùng tên) */
function bakPath(p) { return /\.dwg$/i.test(p) ? p.replace(/\.dwg$/i, '.bak') : p + '.bak'; }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Đổi tên có thử lại: trình diệt virus / bộ đồng bộ (OneDrive) hay khoá file trong chốc lát */
async function renameRetry(a, b) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(a, b); return; } catch (e) {
      if (i >= 8 || !/^(EPERM|EBUSY|EACCES)$/.test(e.code)) throw e;
      await sleep(50 * (i + 1));
    }
  }
}

/**
 * Ghi data (Buffer | string) vào p an toàn. opts.backup (mặc định true): giữ bản cũ thành .bak.
 * Trả về { bytes, bak } (bak: đường dẫn bản sao lưu nếu có).
 */
async function safeWrite(p, data, opts = {}) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const dir = path.dirname(p);
  const tmp = path.join(dir, '~' + path.basename(p) + '.' + process.pid + '.' + Date.now().toString(36) + '.tmp');
  let bak = null;
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      let off = 0; while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
      fs.fsyncSync(fd); // dữ liệu đã nằm trên đĩa trước khi thay file cũ
    } finally { fs.closeSync(fd); }
    const st = fs.statSync(tmp);
    if (st.size !== buf.length) throw new Error(`Ghi thiếu dữ liệu (${st.size}/${buf.length} byte)`);
    if (opts.backup !== false && fs.existsSync(p)) {
      bak = bakPath(p);
      try { fs.copyFileSync(p, bak); } catch (e) { bak = null; } // không tạo được .bak (ổ chỉ đọc…): vẫn lưu, file gốc chỉ bị thay ở bước đổi tên
    }
    await renameRetry(tmp, p); // thay file gốc trong một bước
    return { bytes: buf.length, bak };
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (e2) { /* bỏ qua */ }
    throw e;
  }
}

module.exports = { safeWrite, bakPath };
