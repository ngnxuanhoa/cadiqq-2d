/* CADIQQ - Đọc DXF ở luồng nền (Web Worker): giao diện không bị treo khi mở bản vẽ lớn.
   Nhận { buf: ArrayBuffer }, đọc vào một Doc riêng bằng đúng bộ đọc CAD.DXF.load, rồi gửi về luồng chính:
   'progress' (tiến độ), 'pre' (hình sơ bộ để hiện dần, xem peek.js), 'meta' (bảng layer, kiểu, layout...), 'blocks' (định nghĩa khối), 'early' (đối tượng gửi trước trong lúc còn đang chuyển, xem geo.js), 'ents' (đối tượng mô hình theo khúc), 'done'. Sau đó giữ bản vẽ để dựng hình bao và đỉnh GPU cùng luồng chính ('box', 'bake', 'fix': xem geo.js).
   Mỗi khúc là chuỗi JSON: luồng chính giải mã từng khúc trong một tác vụ riêng nên vẫn phản hồi được. */
/* global importScripts, OffscreenCanvas */
'use strict';
self.CAD = self.CAD || {};
importScripts('i18n.js', 'lang-en.js', 'geom.js', 'entities.js', 'xline.js', 'shx.js', 'fonts.js', 'curves.js', 'rtree.js', 'glk-wasm.js', 'gl.js', 'hatch.js', 'pack.js', 'geo.js', 'blocks.js', 'xclip.js', 'symbols.js', 'tolerance.js', 'image.js', 'ole.js', 'layout.js', 'pagesetup.js', 'tbl.js', 'doc.js', 'constraint.js', 'xref.js', 'acis.js', 'region.js', 'mtext.js', 'leader.js', 'mleader.js', 'mltools.js', 'dimbreak.js', 'peek.js', 'dxf.js', 'dwg.js', 'dwgrs-wasm.js', 'dwgrs.js');
try { CAD.DWGRS.prepare(); } catch (e) { /* không có WebAssembly: báo lỗi khi đọc tệp */ } // dịch sẵn bộ đọc Rust (luồng dự phòng tạo trước lúc rảnh)
(function () {
  // Đo chữ giống luồng chính (view.js) để hình bao chữ khi đọc file khớp nhau
  try {
    const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif', c = new OffscreenCanvas(8, 8).getContext('2d'); c.font = '100px ' + FONT; CAD.textFace = [FONT, 1.4];
    const cache = new Map();
    CAD.measureText = (s, h) => { let w = cache.get(s); if (w === undefined) { w = c.measureText(s).width / 100 * 1.4; if (cache.size > 5000) cache.clear(); cache.set(s, w); } return w * h; };
  } catch (e) { /* không có OffscreenCanvas: dùng ước lượng sẵn có */ }
})();
const CHUNK = 8192;
let serve = null; // sau khi đọc: dựng hình bao, đỉnh GPU cùng luồng chính (geo.js)
self.onmessage = (ev) => {
  if (ev.data && ev.data.t) { try { if (serve) serve(ev.data, (m, tr) => self.postMessage(m, tr || [])); } catch (err) { self.postMessage({ t: 'gerr', msg: String((err && err.stack) || err) }); } return; }
  const { buf, tt } = ev.data || {}; if (tt) CAD.Fonts.setTable(tt); // phông có trên máy
  try {
    const d = new CAD.Doc(); CAD.curDoc = d;
    const lt0 = new Set(Object.keys(CAD.LINETYPES));
    let last = 0; const pk = ev.data.peek && CAD.Peek ? new CAD.Peek.Maker(d, (F, o, P, X) => self.postMessage({ t: 'pre', F, o, P, X }, X ? [F.buffer, X.T.buffer, X.H.buffer] : [F.buffer])) : null; let bad = false; const post = CAD.Pack.sender((m, tr) => self.postMessage(m, tr || []));
    const sd = ev.data.ahead ? new CAD.Geo.Sender(post) : null; // gửi dần đối tượng đã chuyển xong
    const st = CAD.DXF.load(d, new Uint8Array(buf), { ahead: sd, progress: (p, s) => { const now = Date.now(); if (now - last > 100) { last = now; self.postMessage({ t: 'progress', p, s }); } }, peek: pk && { styles: (ts) => pk.styles(ts), add: (e) => { if (!bad) try { pk.add(e); } catch (err) { bad = true; } }, paper: (P, L) => { try { pk.paper(P, L); } catch (err) { bad = true; } } } });
    if (pk) pk.flush();
    self.postMessage({ t: 'progress', p: 0.92, s: 'send' });
    const lts = {}; for (const k of Object.keys(CAD.LINETYPES)) if (!lt0.has(k)) lts[k] = CAD.LINETYPES[k];
    const meta = JSON.stringify({ layers: d.layers, curLayer: d.curLayer, dimStyle: d.dimStyle, dimOv: d.dimOv, ltscale: d.ltscale, nextId: d.nextId, textH: d.textH,
      attMode: d.attMode == null ? null : d.attMode, xclipFrame: d.xclipFrame, wipeFrame: d.wipeFrame, imageFrame: d.imageFrame, mls: d.mls, cmls: d.cmls, msPlot: d.msPlot, pageSetups: d.pageSetups, views: d.views, fillmode: d.fillmode, splframe: d.splframe, hpOrg: d.hpOrg, pst: d.pst, keep: d.keep, mirrtext: d.mirrtext, mirrhatch: d.mirrhatch, syms: d.syms, cons: d.cons, cp: d.cp, units: d.units, cur: [d.curColor, d.curLt, d.curLw], space: d.space, layouts: d.layouts, dxfVersion: d.dxfVersion, lts, st, nModel: d.model.length, blockNames: Object.keys(d.blocks) });
    self.postMessage({ t: 'meta', json: meta });
    { const N = Object.keys(d.blocks); if (N.length) post('blocks', N.map((n) => d.blocks[n]), { names: N }); }
    const { ord, rest: M } = sd ? sd.end(d.model) : { ord: null, rest: d.model }; for (let i = 0; i < M.length; i += CHUNK) post('ents', M.slice(i, i + CHUNK));
    self.postMessage({ t: 'done', ord }); try { serve = CAD.Geo.serve(d, meta, ord); } catch (err) { self.postMessage({ t: 'gerr', msg: String((err && err.stack) || err) }); }
  } catch (err) { self.postMessage({ t: 'error', msg: String(err && err.message || err) }); }
};
