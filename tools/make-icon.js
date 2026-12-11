/* Tạo build/icon.png (1024×1024) không cần thư viện ngoài */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const S = 1024, px = Buffer.alloc(S * S * 4);
const blend = (x, y, r, g, b, a) => {
  if (x < 0 || y < 0 || x >= S || y >= S) return; const i = (y * S + x) * 4; const k = a / 255;
  px[i] = px[i] * (1 - k) + r * k; px[i + 1] = px[i + 1] * (1 - k) + g * k; px[i + 2] = px[i + 2] * (1 - k) + b * k; px[i + 3] = Math.max(px[i + 3], a);
};
// Nền bo góc
const R = 190, M = 40;
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const dx = Math.max(M + R - x, 0, x - (S - M - R)), dy = Math.max(M + R - y, 0, y - (S - M - R));
  const d = Math.hypot(dx, dy) - R; const a = Math.max(0, Math.min(1, 0.5 - d));
  if (a > 0) { const t = y / S; blend(x, y, 30 + 10 * t, 60 + 30 * t, 110 + 60 * t, 255 * a); }
}
// Lưới
for (let k = M + 64; k < S - M; k += 64) for (let t = M + 20; t < S - M - 20; t++) { blend(k, t, 255, 255, 255, 22); blend(t, k, 255, 255, 255, 22); }
// Nét vẽ (đoạn thẳng & đường tròn) có khử răng cưa
const seg = (x1, y1, x2, y2, w, c) => {
  const minx = Math.min(x1, x2) - w, maxx = Math.max(x1, x2) + w, miny = Math.min(y1, y2) - w, maxy = Math.max(y1, y2) + w;
  for (let y = miny | 0; y <= maxy; y++) for (let x = minx | 0; x <= maxx; x++) {
    const vx = x2 - x1, vy = y2 - y1; let t = ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy); t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(x - (x1 + t * vx), y - (y1 + t * vy)) - w / 2; const a = Math.max(0, Math.min(1, 0.5 - d)); if (a > 0) blend(x, y, c[0], c[1], c[2], 255 * a);
  }
};
const ring = (cx, cy, r, w, c) => {
  for (let y = cy - r - w | 0; y <= cy + r + w; y++) for (let x = cx - r - w | 0; x <= cx + r + w; x++) {
    const d = Math.abs(Math.hypot(x - cx, y - cy) - r) - w / 2; const a = Math.max(0, Math.min(1, 0.5 - d)); if (a > 0) blend(x, y, c[0], c[1], c[2], 255 * a);
  }
};
const W = [240, 246, 252], B = [90, 176, 255], Y = [255, 212, 0];
seg(200, 800, 820, 800, 26, W); seg(200, 800, 200, 260, 26, W); seg(200, 260, 560, 260, 26, W); seg(560, 260, 820, 520, 26, W); seg(820, 520, 820, 800, 26, W);
ring(470, 560, 130, 24, B);
seg(470, 360, 470, 760, 8, [255, 90, 90]); seg(270, 560, 670, 560, 8, [255, 90, 90]);
seg(200, 900, 820, 900, 10, Y); seg(200, 870, 200, 930, 10, Y); seg(820, 870, 820, 930, 10, Y);
// Ghi PNG
const raw = Buffer.alloc((S * 4 + 1) * S); for (let y = 0; y < S; y++) { raw[y * (S * 4 + 1)] = 0; px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4); }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
const out = path.join(__dirname, '..', 'build', 'icon.png'); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, png);
console.log('Đã tạo', out, png.length, 'bytes');
