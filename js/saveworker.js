/* CADIQQ - Lưu file ở luồng nền (Web Worker): giao diện không đứng khi ghi bản vẽ lớn.
   Nhận { state (chuỗi JSON của Doc.state()), lts (kiểu đường của bản vẽ), dwgVer ('AC1015' | 'AC1018' | 'AC1032' | null), ver (phiên bản DXF) }.
   Dựng lại Doc từ bản chụp, ghi DWG (rồi đọc lại đối chiếu) hoặc DXF, gửi về { data, bad, warnings } hoặc { error }.
   Bản chụp → ghi ra đúng từng byte như ghi trực tiếp từ bản vẽ đang mở (đã kiểm). */
/* global importScripts, OffscreenCanvas */
'use strict';
self.CAD = self.CAD || {};
importScripts('i18n.js', 'lang-en.js', 'geom.js', 'entities.js', 'xline.js', 'shx.js', 'fonts.js', 'curves.js', 'rtree.js', 'glk-wasm.js', 'gl.js', 'hatch.js', 'blocks.js', 'xclip.js', 'symbols.js', 'tolerance.js', 'image.js', 'ole.js', 'layout.js', 'pagesetup.js', 'tbl.js', 'doc.js', 'constraint.js', 'xref.js', 'acis.js', 'region.js', 'mtext.js', 'mtedit.js', 'leader.js', 'mleader.js', 'mltools.js', 'dimbreak.js', 'dxf.js', 'dxf2018.js', 'dwg.js', 'dwgw.js', 'dwgrs-wasm.js', 'dwgrs.js');
(function () {
  // Đo chữ giống luồng chính (view.js)
  try {
    const c = new OffscreenCanvas(8, 8).getContext('2d'); c.font = '100px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
    const cache = new Map();
    CAD.measureText = (s, h) => { let w = cache.get(s); if (w === undefined) { w = c.measureText(s).width / 100 * 1.4; if (cache.size > 5000) cache.clear(); cache.set(s, w); } return w * h; };
  } catch (e) { /* không có OffscreenCanvas: dùng ước lượng sẵn có */ }
})();
self.onmessage = (ev) => {
  const { state, lts, dwgVer, ver, fonts, tt } = ev.data || {}; if (tt) CAD.Fonts.setTable(tt);
  try {
    for (const [n, u] of fonts || []) CAD.SHX.register(n, u);
    Object.assign(CAD.LINETYPES, JSON.parse(lts || '{}'));
    const d = new CAD.Doc(); CAD.curDoc = d; d.load(JSON.parse(state));
    if (dwgVer) {
      const data = CAD.DWG.write(d, { version: dwgVer }); const bad = CAD.DWG.verify(d, data);
      self.postMessage({ data, bad }, [data.buffer]);
    } else {
      const data = CAD.DXF.save(d, { version: ver }); self.postMessage({ data, bad: [], warnings: CAD.DXF.lastWarnings || [] });
    }
  } catch (err) { self.postMessage({ error: String(err && err.message || err) }); }
};
