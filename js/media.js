/* CADIQQ 2D - Đọc ảnh TIFF (CCITT, JPEG, LZW, Deflate…) và trang PDF bằng Rust (rust/media, nhúng ở js/media-wasm.js).
   PDF: luồng nền giữ trang đã đọc, vẽ từng vùng theo độ phóng đang xem; khi in thì ghi thành SVG.
   Tệp này chạy hai nơi: ở trang chính là lớp gọi (CAD.Media); mở bằng new Worker thì là luồng nền, chỉ nạp WASM khi thật sự có ảnh cần đọc.
   Mỗi ảnh dùng một bộ nhớ WASM mới: bản quét khổ lớn cần hàng trăm MB, dùng xong phải trả lại. */
(function (root) {
  'use strict';
  const LIM = 1e8; // nhiều điểm ảnh hơn thì thu nhỏ theo số nguyên lần
  let mod = null; const inst = () => { const b64 = root.CAD && root.CAD.MEDIA_WASM; if (!b64) return null; if (!mod) mod = new WebAssembly.Module(typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64') : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); return new WebAssembly.Instance(mod, {}).exports; };
  const feed = (X, u8) => { const p = X.md_inp(u8.length); new Uint8Array(X.memory.buffer).set(u8, p); };
  /** Mở PDF → { n: số trang, sz: [[rộng, cao] điểm…], lay: [{ n: tên lớp, on: hiện mặc định }] } | { err: 'pass' | 'bad' } */
  const textOf = (X, n) => new TextDecoder().decode(new Uint8Array(X.memory.buffer, X.pdf_txt(), n).slice());
  /** Mở tệp; pw: mật khẩu. → số trang, 0: hỏng, -1: thiếu hoặc sai mật khẩu */
  const open = (X, u8, pw) => { if (pw) { feed(X, new TextEncoder().encode(pw)); X.pdf_pass(); } feed(X, u8); return X.pdf_open(); };
  /** Mở tệp và dựng trang k. lay: lớp bật, tắt riêng, mỗi dòng '1' hoặc '0' + tên */
  const openPage = (X, u8, k, lay, pw) => { if (open(X, u8, pw) < 1) return false; if (lay) { feed(X, new TextEncoder().encode(lay)); X.pdf_show(); } return !!X.pdf_page(k); };
  function pdfInfo(u8, pw) { try { const X = inst(); if (!X) return { err: 'bad' }; const n = open(X, u8, pw); if (n < 1) return { err: n < 0 ? 'pass' : 'bad' }; const sz = []; for (let i = 0; i < n; i++) sz.push([X.pdf_size(i, 0), X.pdf_size(i, 1)]); const lay = textOf(X, X.pdf_lays()).split('\n').filter((l) => l.length > 1).map((l) => ({ n: l.slice(1), on: l[0] === '1' })); return { n, sz, lay }; } catch (e) { return { err: 'bad' }; } }
  /** Danh sách lệnh vẽ và ảnh của trang k → { L, pics: [{ w, h, rgba }] } */
  function pdfPage(u8, k, P, lay, pw) {
    const X = inst(); if (!openPage(X, u8, k, lay, pw)) return null; const f = new Float32Array(X.memory.buffer, X.pdf_ops(), X.pdf_num(0)), L = root.CAD.PdfDraw.parse(f, 0, f.length, P, []), pics = [];
    for (let i = 0; i < X.pdf_num(1); i++) { const w = X.pdf_pic(i, 0), h = X.pdf_pic(i, 1); pics.push({ w, h, rgba: new Uint8ClampedArray(X.memory.buffer, X.pdf_pic(i, 2), w * h * 4).slice() }); } return { L, pics, bad: X.pdf_num(2) };
  }
  /** Hình của trang k cho bắt điểm: [đoạn thẳng, cung, đường cong] (rust/media/src/psnap.rs) */
  function pdfSegs(u8, k, lay, pw) { const X = inst(); if (!X || !openPage(X, u8, k, lay, pw)) return null; return [0, 1, 2].map((i) => { const n = X.pdf_snap(i); return new Float32Array(X.memory.buffer, X.pdf_geo(i), n).slice(); }); }
  function tiff(u8) {
    try {
      const X = inst(); if (!X) return null; feed(X, u8); if (X.tiff_run(LIM) !== 1) return null;
      const w = X.md_num(0), h = X.md_num(1); return { w, h, bi: X.md_num(2) === 1, rgba: new Uint8ClampedArray(X.memory.buffer, X.md_out(), w * h * 4).slice() };
    } catch (e) { return null; } // tệp hỏng nặng, hết bộ nhớ
  }
  /** Đọc trang tính Excel (rust/media/src/xlsx.rs). sheet: tên trang hay vùng đặt tên, '' = trang đầu; range: 'B2:F10', '' = cả trang */
  function xlsx(u8, sheet, range) { try { const X = inst(); if (!X) return { err: 'bad' }; feed(X, new TextEncoder().encode(sheet + (range ? '\x1f' + range : ''))); X.xl_ask(); feed(X, u8); return JSON.parse(textOf(X, X.xl_run())); } catch (e) { return { err: 'bad' }; } }
  if (typeof importScripts === 'function') { // luồng nền
    importScripts('media-wasm.js', 'pdfdraw.js'); const docs = new Map(); // khoá tệp → { u8, pw: mật khẩu, pg: Map(trang → danh sách lệnh) }
    async function pdf(q) {
      if (q.op === 'close') { docs.delete(q.key); return null; } if (q.buf) docs.set(q.key, { u8: new Uint8Array(q.buf), pg: new Map() }); const d = docs.get(q.key); if (!d) return { gone: true }; if (q.pw != null) d.pw = q.pw;
      if (q.op === 'open') return pdfInfo(d.u8, d.pw); if (q.op === 'segs') return pdfSegs(d.u8, q.page, q.lay, d.pw);
      const pk = q.page + '\x01' + (q.lay || ''); let g = d.pg.get(pk); if (!g) { g = pdfPage(d.u8, q.page, Path2D, q.lay, d.pw); if (!g) return null; g.pics = await Promise.all(g.pics.map((p) => createImageBitmap(new ImageData(p.rgba, p.w, p.h)))); if (d.pg.size > 8) d.pg.delete(d.pg.keys().next().value); d.pg.set(pk, g); }
      const c = new OffscreenCanvas(q.w, q.h), x = c.getContext('2d'); x.setTransform(q.sc, 0, 0, -q.sc, -q.x0 * q.sc, q.y1 * q.sc); root.CAD.PdfDraw.draw(x, g.L, g.pics, q.sc, q.look); return { img: c.transferToImageBitmap(), bad: g.bad };
    }
    let turn = Promise.resolve();
    root.onmessage = (ev) => { if (ev.data.op) { const q = ev.data; turn = turn.then(() => pdf(q)).then((r) => root.postMessage({ id: q.id, r }, r && r.img ? [r.img] : []), () => root.postMessage({ id: q.id, r: null })); return; } const { id, buf } = ev.data, r = tiff(new Uint8Array(buf)), no = () => root.postMessage({ id, r: null }); if (!r) { no(); return; }
      createImageBitmap(new ImageData(r.rgba, r.w, r.h)).then((img) => root.postMessage({ id, r: { w: r.w, h: r.h, bi: r.bi, img } }, [img]), no); }; return;
  }
  /* PDF dùng luồng riêng, giữ lại trang đã đọc; luồng hỏng (hết bộ nhớ) thì mở lại và gửi lại tệp */
  let pw = null, pseq = 0; const pwait = new Map(), sent = new Set(), pass = new Map();
  const pdrop = () => { if (pw) pw.terminate(); pw = null; sent.clear(); for (const f of pwait.values()) f(null); pwait.clear(); };
  function ask(key, u8, q) {
    if (!pw) { pw = new Worker('js/media.js'); pw.onerror = (e) => { e.preventDefault(); pdrop(); }; pw.onmessage = (ev) => { const f = pwait.get(ev.data.id); pwait.delete(ev.data.id); if (f) f(ev.data.r); }; }
    const id = ++pseq, m = Object.assign({ id, key }, q), tr = []; if (!sent.has(key)) { sent.add(key); const c = u8.slice(); m.buf = c.buffer; m.pw = pass.get(key); tr.push(c.buffer); } return new Promise((res) => { pwait.set(id, res); pw.postMessage(m, tr); });
  }
  /* In phải có ngay nên trang chính cũng cần bộ đọc: nạp khi bản vẽ có PDF đầu tiên */
  let lp = null; const local = () => lp || (lp = root.CAD.MEDIA_WASM ? Promise.resolve() : new Promise((ok) => { const s = document.createElement('script'); s.src = 'js/media-wasm.js'; s.onload = s.onerror = () => ok(); document.head.append(s); }));
  const Pdf = {
    open(key, u8, pw) { if (pw) pass.set(key, pw); return typeof Worker === 'undefined' ? Promise.resolve(pdfInfo(u8, pw)) : Promise.all([ask(key, u8, { op: 'open', pw: pw || '' }), local()]).then((r) => r[0]); },
    /** Vẽ vùng x0…x1, y0…y1 (điểm, gốc dưới trái) thành ảnh w×h, tỉ lệ sc */
    render: (key, u8, q) => ask(key, u8, Object.assign({ op: 'draw' }, q)),
    /** Hình của trang cho bắt điểm: [đoạn thẳng, cung, đường cong] | { gone } | null */
    segs: (key, u8, page, lay) => (typeof Worker === 'undefined' ? Promise.resolve(pdfSegs(u8, page, lay, pass.get(key))) : ask(key, u8, { op: 'segs', page, lay })),
    close(key) { pass.delete(key); if (pw && sent.delete(key)) pw.postMessage({ id: ++pseq, op: 'close', key }); },
    /** Nội dung SVG của trang, làm ngay (khi in); id: tiền tố mã */
    svg(u8, k, id, look, lay, pw) { let g; try { g = pdfPage(u8, k, root.CAD.PdfDraw.SvgPath, lay, pw); } catch (e) { g = null; } if (!g) return null; const U = new Map(), url = (i) => { if (!U.has(i)) { const p = g.pics[i]; if (typeof document === 'undefined') return null; const c = document.createElement('canvas'); c.width = p.w; c.height = p.h; c.getContext('2d').putImageData(new ImageData(p.rgba, p.w, p.h), 0, 0); U.set(i, c.toDataURL('image/png')); } return U.get(i); }; return root.CAD.PdfDraw.svg(g.L, g.pics.map((p) => ({ width: p.w, height: p.h })), url, id, look); },
  };
  let wk = null, seq = 0, idle = 0; const wait = new Map();
  const drop = () => { if (wk) wk.terminate(); wk = null; for (const f of wait.values()) f(null); wait.clear(); };
  /** Đọc TIFF → { w, h, bi, img } | null. bi: ảnh hai màu 1 bit, điểm ảnh là mặt nạ như CAD.Image.maskOf. Không có luồng nền (Node): rgba thay cho img */
  function readTiff(u8) {
    if (typeof Worker === 'undefined') return Promise.resolve(tiff(u8));
    clearTimeout(idle); if (!wk) { wk = new Worker('js/media.js'); wk.onerror = (e) => { e.preventDefault(); drop(); }; wk.onmessage = (ev) => { const f = wait.get(ev.data.id); wait.delete(ev.data.id); if (!wait.size) idle = setTimeout(drop, 3000); if (f) f(ev.data.r); }; }
    return new Promise((res) => { const id = ++seq, c = u8.slice(); wait.set(id, res); wk.postMessage({ id, buf: c.buffer }, [c.buffer]); });
  }
  root.CAD.Media = { tiff: readTiff, pdf: Pdf, xlsx, ready: local };
})(globalThis);
