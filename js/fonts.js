/* CADIQQ 2D - Phông TrueType của chữ: vẽ và đo đúng phông mà kiểu chữ (STYLE) hoặc đoạn MTEXT (\f) đã chọn, khi máy có phông đó.
   Cỡ chữ của AutoCAD là chiều cao chữ hoa: cỡ phông (em) = cao chữ × (em / chiều cao chữ "A" của phông).
   Không có phông: trả về null, nơi gọi dùng phông chung như trước. Chạy được cả ở luồng nền (OffscreenCanvas). */
(function (CAD) {
  'use strict';
  const GEN = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
  // tệp phông Windows → họ phông; hậu tố: đậm, nghiêng, đậm nghiêng
  const FILES = {}; const add = (fam, r, b, i, z) => { [r, b, i, z].forEach((f, k) => { if (f) FILES[f] = { n: fam, b: k === 1 || k === 3, i: k > 1 }; }); };
  for (const l of ['Arial|arial|arialbd|ariali|arialbi', 'Arial Narrow|arialn|arialnb|arialni|arialnbi', 'Arial Black|ariblk', 'Times New Roman|times|timesbd|timesi|timesbi', 'Courier New|cour|courbd|couri|courbi', 'Calibri|calibri|calibrib|calibrii|calibriz', 'Calibri Light|calibril||calibrili',
    'Cambria|cambria|cambriab|cambriai|cambriaz', 'Candara|candara|candarab|candarai|candaraz', 'Consolas|consola|consolab|consolai|consolaz', 'Constantia|constan|constanb|constani|constanz', 'Corbel|corbel|corbelb|corbeli|corbelz', 'Verdana|verdana|verdanab|verdanai|verdanaz', 'Tahoma|tahoma|tahomabd',
    'Trebuchet MS|trebuc|trebucbd|trebucit|trebucbi', 'Georgia|georgia|georgiab|georgiai|georgiaz', 'Segoe UI|segoeui|segoeuib|segoeuii|segoeuiz', 'Segoe UI Light|segoeuil', 'Segoe UI Semibold|seguisb', 'Comic Sans MS|comic|comicbd|comici|comicz', 'Impact|impact', 'Lucida Console|lucon', 'Lucida Sans Unicode|l_10646',
    'Microsoft Sans Serif|micross', 'Palatino Linotype|pala|palab|palai|palabi', 'Franklin Gothic Medium|framd||framdit', 'Century Gothic|gothic|gothicb|gothici|gothicbi', 'Garamond|gara|garabd|garait', 'Book Antiqua|bkant|antquab|antquai|antquabi', 'Bookman Old Style|bookos|bookosb|bookosi|bookosbi', 'Century|century',
    'Symbol|symbol', 'Wingdings|wingding', 'Webdings|webdings', 'SimSun|simsun', 'SimHei|simhei', 'Microsoft YaHei|msyh|msyhbd', 'MS Gothic|msgothic', 'Malgun Gothic|malgun|malgunbd', 'ISOCPEUR|isocpeur', 'ISOCTEUR|isocteur', 'ISOCP|isocp', 'ISOCT|isoct', 'RomanS|romans__', 'Txt|txt_____', 'Stylus BT|stylu', 'SansSerif|sanss___',
    '.VnTime|vntime|vntimeb|vntimei|vntimebi', '.VnArial|vnarial|vnarialb|vnariali|vnarialbi', '.VnArialH|vnarialh', 'VNI-Times|vtimes', 'VNI-Helve|vhelve', 'Roboto|roboto-regular|roboto-bold|roboto-italic|roboto-bolditalic', 'Open Sans|opensans-regular|opensans-bold|opensans-italic|opensans-bolditalic']) add(...l.split('|'));
  const fileOf = (f) => FILES[String(f || '').trim().replace(/^.*[\\/]/, '').toLowerCase().replace(/\.(ttf|ttc|otf)$/, '')] || null;

  let cx; const ctx = () => { if (cx === undefined) { cx = null; try { cx = (typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(8, 8)).getContext('2d'); if (cx && !cx.measureText) cx = null; } catch (e) { cx = null; } } return cx; };
  const faces = new Map(); const PROBE = 'mwilMWIL@#%&(0123456789)AaGgQq';
  /** Họ phông + đậm, nghiêng → { n, b, i, k: em / cao chữ hoa, css(px), w(s, h) } hoặc null khi máy không có */
  function face(n, b, i) {
    n = String(n || '').trim().replace(/^@/, '').replace(/["\\;{}<>]/g, ''); if (!n) return null; const key = n.toLowerCase() + (b ? '|b' : '|') + (i ? 'i' : ''); let F = faces.get(key); if (F !== undefined) return F;
    F = null; const c = ctx();
    if (c) try {
      const W = (f) => { c.font = `100px ${f}`; return c.measureText(PROBE).width; }; // có phông: bề rộng không theo phông dự phòng
      if (Math.abs(W(`"${n}", monospace`) - W(`"${n}", serif`)) < 1e-6 && Math.abs(W('monospace') - W('serif')) > 1e-6) {
        const pre = (i ? 'italic ' : '') + (b ? 'bold ' : ''), css = (px) => `${pre}${px}px "${n}", ${GEN}`; c.font = css(1000); const up = c.measureText('A').actualBoundingBoxAscent, k = up > 200 ? 1000 / up : 1.4, m = new Map(); c.font = css(100);
        F = { n, b: !!b, i: !!i, k, key, css, w: (s, h) => { let w = m.get(s); if (w === undefined) { c.font = css(100); w = c.measureText(s).width / 100 * k; if (m.size > 5000) m.clear(); m.set(s, w); } return w * h; } };
      }
    } catch (e) { F = null; }
    faces.set(key, F); return F;
  }
  const byStyle = new WeakMap(); const ofFile = (f, fam) => { const q = fileOf(f); return q ? face(q.n, q.b, q.i) : fam ? face(fam.n, fam.b, fam.i) : null; };
  /** Phông TrueType của đối tượng chữ (e.fnt: phông riêng của đoạn MTEXT; không có thì theo kiểu chữ) hoặc null */
  function of(e, doc) {
    if (CAD.Fonts.off || !CAD.SHX) return null; const f = e && e.fnt; if (f) return f.tt ? face(f.tt, f.bo, f.it) : CAD.SHX.isShx(f.f) ? null : ofFile(f.f);
    const s = CAD.SHX.styleOf(e, doc); if (!s || !s.f) return null; let r = byStyle.get(s); if (r && r.f === s.f) return r.F; r = { f: s.f, F: CAD.SHX.isShx(s.f) ? null : ofFile(s.f, s.fam) }; byStyle.set(s, r); return r.F;
  }
  /** Bề rộng dòng chữ s cao h của đối tượng e (không tính hệ số rộng) */
  CAD.textW = (e, s, h, doc) => { const F = of(e, doc); return F ? F.w(s, h) : CAD.measureText(s, h); };
  /** Nét mực của dòng chữ s cao h so với điểm bắt đầu trên đường chân chữ: [trái, phải, đáy, đỉnh] (không tính hệ số rộng); null: không đo được */
  CAD.textInk = (e, s, h, doc) => { const c = ctx(); if (!c || !s) return null; const F = of(e, doc), M = F ? null : CAD.textFace; if (!F && !M) return null; c.font = F ? F.css(100) : `100px ${M[0]}`; const q = c.measureText(s), k = h * (F ? F.k : M[1]) / 100; if (q.actualBoundingBoxAscent == null || !(q.actualBoundingBoxRight > -q.actualBoundingBoxLeft)) return null; return [-q.actualBoundingBoxLeft * k, q.actualBoundingBoxRight * k, -q.actualBoundingBoxDescent * k, q.actualBoundingBoxAscent * k]; };
  CAD.Fonts = { face, of, fileOf, GEN, off: false };
})(globalThis.CAD = globalThis.CAD || {});
