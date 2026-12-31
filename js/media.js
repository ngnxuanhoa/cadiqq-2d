/* CADIQQ 2D - Đọc ảnh TIFF (CCITT, JPEG, LZW, Deflate…) bằng Rust (rust/media, nhúng ở js/media-wasm.js).
   Tệp này chạy hai nơi: ở trang chính là lớp gọi (CAD.Media); mở bằng new Worker thì là luồng nền, chỉ nạp WASM khi thật sự có ảnh cần đọc.
   Mỗi ảnh dùng một bộ nhớ WASM mới: bản quét khổ lớn cần hàng trăm MB, dùng xong phải trả lại. */
(function (root) {
  'use strict';
  const LIM = 1e8; // nhiều điểm ảnh hơn thì thu nhỏ theo số nguyên lần
  let mod = null;
  function tiff(u8) {
    const b64 = root.CAD && root.CAD.MEDIA_WASM; if (!b64) return null;
    if (!mod) mod = new WebAssembly.Module(typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64') : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    try {
      const X = new WebAssembly.Instance(mod, {}).exports, p = X.md_inp(u8.length); new Uint8Array(X.memory.buffer).set(u8, p); if (X.tiff_run(LIM) !== 1) return null;
      const w = X.md_num(0), h = X.md_num(1); return { w, h, bi: X.md_num(2) === 1, rgba: new Uint8ClampedArray(X.memory.buffer, X.md_out(), w * h * 4).slice() };
    } catch (e) { return null; } // tệp hỏng nặng, hết bộ nhớ
  }
  if (typeof importScripts === 'function') { // luồng nền
    importScripts('media-wasm.js'); root.onmessage = (ev) => { const { id, buf } = ev.data, r = tiff(new Uint8Array(buf)), no = () => root.postMessage({ id, r: null }); if (!r) { no(); return; }
      createImageBitmap(new ImageData(r.rgba, r.w, r.h)).then((img) => root.postMessage({ id, r: { w: r.w, h: r.h, bi: r.bi, img } }, [img]), no); }; return;
  }
  let wk = null, seq = 0, idle = 0; const wait = new Map();
  const drop = () => { if (wk) wk.terminate(); wk = null; for (const f of wait.values()) f(null); wait.clear(); };
  /** Đọc TIFF → { w, h, bi, img } | null. bi: ảnh hai màu 1 bit, điểm ảnh là mặt nạ như CAD.Image.maskOf. Không có luồng nền (Node): rgba thay cho img */
  function readTiff(u8) {
    if (typeof Worker === 'undefined') return Promise.resolve(tiff(u8));
    clearTimeout(idle); if (!wk) { wk = new Worker('js/media.js'); wk.onerror = (e) => { e.preventDefault(); drop(); }; wk.onmessage = (ev) => { const f = wait.get(ev.data.id); wait.delete(ev.data.id); if (!wait.size) idle = setTimeout(drop, 3000); if (f) f(ev.data.r); }; }
    return new Promise((res) => { const id = ++seq, c = u8.slice(); wait.set(id, res); wk.postMessage({ id, buf: c.buffer }, [c.buffer]); });
  }
  root.CAD.Media = { tiff: readTiff };
})(globalThis);
