/* Bộ giải mã TIFF bản JS cũ (không nén, PackBits, LZW, theo dải), trước 1.6.124. Chỉ để đối chiếu với rust/media trong tests/run.js */
module.exports = (() => {
  'use strict';
  function tags(u) {
    const L = u[0] === 0x49, r = (i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + (u[L ? i + n - 1 - k : i + k] || 0); return v; }, o = r(4, 4), c = r(o, 2), T = new Map(); if (!(o > 7) || o + 2 + c * 12 > u.length) return null;
    const SZ = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
    for (let i = 0; i < c; i++) { const a = o + 2 + i * 12, t = r(a + 2, 2), n = r(a + 4, 4), z = SZ[t] || 1, b = z * n <= 4 ? a + 8 : r(a + 8, 4); if (n > 1e6 || b + z * n > u.length) continue; const v = []; for (let k = 0; k < n; k++) v.push(t === 5 ? r(b + k * 8, 4) / (r(b + k * 8 + 4, 4) || 1) : r(b + k * z, z)); T.set(r(a, 2), v); }
    return { all: (k) => T.get(k) || [], n: (k, d = 0) => (T.has(k) ? T.get(k)[0] : d) };
  }
  function unlzw(s, need) {
    const out = new Uint8Array(need); let n = 0, bits = 9, acc = 0, nb = 0, prev = null, next = 258; const tb = new Array(4096); for (let i = 0; i < 256; i++) tb[i] = [i];
    for (let i = 0; ;) { while (nb < bits) { if (i >= s.length) return out; acc = ((acc << 8) | s[i++]) >>> 0; nb += 8; } const c = (acc >>> (nb - bits)) & ((1 << bits) - 1); nb -= bits; acc &= (1 << nb) - 1; if (c === 257) return out; if (c === 256) { bits = 9; next = 258; prev = null; continue; } const w = c < next && (c < 256 || c >= 258) ? tb[c] : prev && prev.concat(prev[0]); if (!w) return out; for (const b of w) if (n < need) out[n++] = b; if (prev && next < 4096) tb[next++] = prev.concat(w[0]); prev = w; if (next >= 2047) bits = 12; else if (next >= 1023) bits = 11; else if (next >= 511) bits = 10; else bits = 9; }
  }
  function tiff(u) {
    const t = tags(u); if (!t) return null; const w = t.n(256), h = t.n(257), bps = t.n(258, 1), spp = t.n(277, 1), cmp = t.n(259, 1), ph = t.n(262, 1), rps = Math.min(t.n(278, h), h), O = t.all(273), C = t.all(279), cm = t.all(320), pred = t.n(317, 1);
    if (!(w > 0 && h > 0 && w * h <= 1e8) || !O.length || t.n(284, 1) !== 1 || !(cmp === 1 || cmp === 5 || cmp === 32773) || !(bps === 8 || (bps === 1 && spp === 1)) || ph > 3) return null;
    const row = Math.ceil((w * spp * bps) / 8), rgba = new Uint8ClampedArray(w * h * 4);
    for (let s = 0; s < O.length; s++) {
      const y0 = s * rps, rows = Math.min(rps, h - y0); if (rows <= 0) break; const raw = u.subarray(O[s], O[s] + (C[s] || u.length)), need = row * rows; let d = raw;
      if (cmp === 5) d = unlzw(raw, need); else if (cmp === 32773) { d = new Uint8Array(need); let n = 0; for (let i = 0; i < raw.length && n < need;) { const c = raw[i++]; if (c < 128) { for (let k = 0; k <= c && n < need; k++) d[n++] = raw[i++]; } else if (c > 128) { const v = raw[i++]; for (let k = 0; k < 257 - c && n < need; k++) d[n++] = v; } } }
      if (pred === 2 && bps === 8) for (let y = 0; y < rows; y++) for (let x = spp; x < row; x++) d[y * row + x] = (d[y * row + x] + d[y * row + x - spp]) & 255;
      for (let y = 0; y < rows; y++) for (let x = 0; x < w; x++) {
        const o = ((y0 + y) * w + x) * 4; let r, g, b, a = 255; if (bps === 1) { const v = (d[y * row + (x >> 3)] >> (7 - (x & 7))) & 1; r = g = b = (ph === 0 ? !v : v) ? 255 : 0; if (ph === 3) { r = cm[v] >> 8; g = cm[2 + v] >> 8; b = cm[4 + v] >> 8; } }
        else { const i = y * row + x * spp, v = d[i]; if (ph === 2) { r = v; g = d[i + 1]; b = d[i + 2]; if (spp > 3) a = d[i + 3]; } else if (ph === 3) { r = cm[v] >> 8; g = cm[256 + v] >> 8; b = cm[512 + v] >> 8; } else r = g = b = ph === 0 ? 255 - v : v; }
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
      }
    }
    return { w, h, rgba };
  }
  return tiff;
})();
