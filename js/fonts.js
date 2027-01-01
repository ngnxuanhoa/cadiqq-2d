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

  /* Bảng phông có trên máy (bản cài đặt: electron/fontlist.js đọc; luồng nền nhận từ trang chính). Chưa có thì dùng bảng viết sẵn ở trên */
  const BX = 0x2000000, IX = 0x1000000; for (const f of ['ariblk', 'seguisb']) FILES[f].k = 34 | BX; const CORE = Object.assign({}, FILES); let tab = null, shx = [], verF = 0; const alias = new Map(), low = (x) => String(x == null ? '' : x).trim().toLowerCase();
  const fkey = (n, b, i) => low(n) + (b ? '|b' : '|') + (i ? 'i' : ''), stem = (f) => low(String(f || '').replace(/^.*[\\/]/, '')).replace(/\.(ttf|ttc|otf)$/, '');
  /** T: [{ f, n, s, b, i, k, u, r, w }], S: [{ f, t }] (xem fontlist.js) */
  function setTable(T, S) {
    tab = (T || []).filter((x) => x && x.f && x.n).map((x) => (x.w > 400 && !x.b ? Object.assign({}, x, { k: (x.k & 0xffffff) | BX }) : x)); /* phông nét dày (Arial Black, Semibold): AutoCAD ghi cờ đậm */ shx = S || []; verF++; alias.clear(); for (const k of Object.keys(FILES)) delete FILES[k]; Object.assign(FILES, CORE); const own = new Set();
    for (const x of tab) { const k = stem(x.f); if (!own.has(k)) { own.add(k); FILES[k] = { n: x.n, b: !!x.b, i: !!x.i, k: x.k }; }
      const cut = /^(.+?) (thin|extralight|light|semilight|book|medium|semibold|demi|bold|heavy|black)$/i.exec(x.n), r = x.r && low(x.r) !== low(x.n) ? x.r : cut ? cut[1] : null; if (r) alias.set(fkey(x.n, x.b, x.i), [r, x.w]); }
    for (const [k, v] of [...faces]) if (v === null) faces.delete(k); if (CAD.SHX && CAD.SHX.bump) CAD.SHX.bump(); // phông mới thấy: bố cục chữ đã nhớ phải tính lại
  }
  /** Họ phông TrueType xếp theo tên → [{ n, st: [{ f, s, b, i, k }] }] (dáng thường trước). Không có bảng của máy: các họ trong bảng viết sẵn mà máy vẽ được */
  function families() {
    const L = tab || Object.entries(CORE).filter(([, q]) => face(q.n, q.b, q.i)).map(([f, q]) => ({ f: f + '.ttf', n: q.n, b: +q.b, i: +q.i, k: 0 })), m = new Map();
    for (const x of L) { let F = m.get(low(x.n)); if (!F) m.set(low(x.n), F = { n: x.n, st: [] }); if (!F.st.some((y) => !!y.b === !!x.b && !!y.i === !!x.i)) F.st.push({ f: x.f, s: x.s || '', b: !!x.b, i: !!x.i, k: x.k || 0 }); }
    for (const F of m.values()) F.st.sort((a, b) => a.b - b.b || a.i - b.i); return [...m.values()].sort((a, b) => a.n.localeCompare(b.n, 'en', { sensitivity: 'base' }));
  }
  /** Đặt phông TrueType cho kiểu chữ: họ n, đậm, nghiêng. Tệp phông đúng dáng; không có dáng đó thì tệp dáng đầu tiên, hệ thống tự làm đậm, nghiêng. false: máy không có họ này */
  function pick(t, n, b, i) {
    const F = families().find((x) => low(x.n) === low(n)); if (!F) return false; const q = F.st.find((x) => x.b === !!b && x.i === !!i) || F.st[0];
    t.f = q.f; t.b = ''; t.fam = { n: F.n, b: !!b, i: !!i, k: q.k }; t.fl = (t.fl || 0) & ~4; return true;
  }
  /** Đặt phông theo chữ người dùng gõ: tên họ, tên họ kèm dáng ("Arial Bold"), tên tệp .ttf / .shx (có thể bỏ đuôi), "txt.shx,gbcbig.shx" → true khi máy có phông đó */
  function setFont(t, s) {
    s = String(s || '').trim(); const two = /^([^,]+),([^,]+)$/.exec(s), ext = (x) => (/\.\w{2,4}$/.test(x) ? x : x + '.shx'); if (two) { const a = ext(two[1].trim()), b = ext(two[2].trim()); t.f = a; t.b = b; delete t.fam; return hasShx(a) && hasShx(b); }
    if (!/\.(shx|ttf|ttc|otf)$/i.test(s)) {
      if (pick(t, s, false, false)) return true; const u = (tab || []).find((x) => low(x.u) === low(s)); if (u && pick(t, u.n, u.b, u.i)) return true;
      if (hasShx(s + '.shx')) s += '.shx'; else { t.f = s; delete t.fam; return false; }
    }
    if (/\.shx$/i.test(s)) { t.f = s; delete t.fam; return hasShx(s); }
    const q = fileOf(s); t.b = ''; t.fl = (t.fl || 0) & ~4; t.f = s; if (q && (tab ? tab.some((x) => stem(x.f) === stem(s)) : face(q.n, q.b, q.i))) { t.fam = { n: q.n, b: q.b, i: q.i, k: q.k || 0 }; return true; } delete t.fam; return false;
  }
  const hasShx = (f) => { const b = low(String(f || '').replace(/^.*[\\/]/, '')); return shx.some((x) => low(x.f) === b) || !!(CAD.SHX && CAD.SHX.loaded().includes(b.replace(/\.shx$/, ''))); };
  /** Phông TrueType của kiểu chữ → { n, b, i } | null (phông nét, không rõ) */
  const famOf = (t) => (!t || !t.f || (CAD.SHX && CAD.SHX.isShx(t.f)) ? null : t.fam || fileOf(t.f));
  /** Mã 1071 của XDATA STYLE: bước chữ, họ phông GDI, đậm, nghiêng */
  const flagsOf = (q) => ((q.k || 0) & 0xffffff) + (q.b || (q.k || 0) & BX ? BX : 0) + (q.i ? IX : 0);
  /** Dáng để hiện trong hộp thoại: [đậm, nghiêng]. Tệp của AutoCAD ghi "đậm" cho phông vốn nét dày mà họ chỉ có dáng thường */
  const shape = (q, F) => { const has = (b, k) => F && F.st.some((x) => x.b === b && x.i === !!q.i && (!k || x.k & BX)); return [!!q.b && !(!has(true) && has(false, true)), !!q.i]; };
  /** Phông AutoCAD không cho chọn làm kiểu chữ: bản TrueType thay phông SHX, marlett, phông .otf nét bậc ba (thử từng phông bằng AutoCAD 2026) */
  const noAcad = (f) => /\.otf$/i.test(f) || /^(marlett|complex_|gdt_____|gothic[egi]_|greek[cs]__|iso(cp|ct)(___|[23]__)|italic([ct]_|__)|monotxt_|mtproxy\d|roman[cdst]__|script[cs]_|simplex_|syastro_|symap___|symath__|symeteo_|symusic_|txt_____)\.ttf$/i.test(f);

  let cx; const ctx = () => { if (cx === undefined) { cx = null; try { cx = (typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(8, 8)).getContext('2d'); if (cx && !cx.measureText) cx = null; } catch (e) { cx = null; } } return cx; };
  const faces = new Map(); const PROBE = 'mwilMWIL@#%&(0123456789)AaGgQq';
  /** Họ phông + đậm, nghiêng → { n, b, i, k: em / cao chữ hoa, css(px), w(s, h) } hoặc null khi máy không có */
  function face(n, b, i) {
    n = String(n || '').trim().replace(/^@/, '').replace(/["\\;{}<>]/g, ''); if (!n) return null; const key = fkey(n, b, i); let F = faces.get(key); if (F !== undefined) return F;
    F = null; const c = ctx();
    if (c) try {
      const W = (f) => { c.font = `100px ${f}`; return c.measureText(PROBE).width; }; // có phông: bề rộng không theo phông dự phòng
      const can = (x) => Math.abs(W(`"${x}", monospace`) - W(`"${x}", serif`)) < 1e-6 && Math.abs(W('monospace') - W('serif')) > 1e-6; let cn = can(n) ? n : null, wt = b ? 700 : 400;
      if (!cn) { const a = alias.get(key), r = a && String(a[0]).replace(/["\\;{}<>]/g, ''); if (r && can(r)) { cn = r; wt = Math.min(1000, Math.max(1, a[1] || wt)); } } // vd "Segoe UI Semilight": trình duyệt chỉ biết họ "Segoe UI", độ đậm 350
      if (cn) {
        const pre = (i ? 'italic ' : '') + (wt === 700 ? 'bold ' : wt === 400 ? '' : wt + ' '), css = (px) => `${pre}${px}px "${cn}", ${GEN}`; c.font = css(1000); const up = c.measureText('A').actualBoundingBoxAscent, k = up > 200 ? 1000 / up : 1.4, m = new Map(); c.font = css(100);
        F = { n, cn, wt, b: !!b, i: !!i, k, key, css, w: (s, h) => { let w = m.get(s); if (w === undefined) { c.font = css(100); w = c.measureText(s).width / 100 * k; if (m.size > 5000) m.clear(); m.set(s, w); } return w * h; } };
      }
    } catch (e) { F = null; }
    faces.set(key, F); return F;
  }
  const byStyle = new WeakMap(); const ofFile = (f, fam) => { const q = fileOf(f), thick = fam && fam.b && q && !q.b && (q.k || 0) & BX && low(q.n) === low(fam.n); /* cờ đậm của phông vốn nét dày: không làm đậm thêm */ return (fam && face(fam.n, fam.b && !thick, fam.i)) || (q ? face(q.n, q.b, q.i) : null); }; // tên họ phông ghi trong kiểu được ưu tiên, như AutoCAD
  /** Phông TrueType của đối tượng chữ (e.fnt: phông riêng của đoạn MTEXT; không có thì theo kiểu chữ) hoặc null */
  function of(e, doc) {
    if (CAD.Fonts.off || !CAD.SHX) return null; const f = e && e.fnt; if (f) return f.tt ? face(f.tt, f.bo, f.it) : CAD.SHX.isShx(f.f) ? null : ofFile(f.f);
    const s = CAD.SHX.styleOf(e, doc); if (!s || !s.f) return null; let r = byStyle.get(s); if (r && r.f === s.f && r.m === s.fam && r.v === verF) return r.F; r = { f: s.f, m: s.fam, v: verF, F: CAD.SHX.isShx(s.f) ? null : ofFile(s.f, s.fam) }; byStyle.set(s, r); return r.F;
  }
  /** Bề rộng dòng chữ s cao h của đối tượng e (không tính hệ số rộng) */
  CAD.textW = (e, s, h, doc) => { const F = of(e, doc); return F ? F.w(s, h) : CAD.measureText(s, h); };
  /** Nét mực của dòng chữ s cao h so với điểm bắt đầu trên đường chân chữ: [trái, phải, đáy, đỉnh] (không tính hệ số rộng); null: không đo được */
  CAD.textInk = (e, s, h, doc) => { const c = ctx(); if (!c || !s) return null; const F = of(e, doc), M = F ? null : CAD.textFace; if (!F && !M) return null; c.font = F ? F.css(100) : `100px ${M[0]}`; const q = c.measureText(s), k = h * (F ? F.k : M[1]) / 100; if (q.actualBoundingBoxAscent == null || !(q.actualBoundingBoxRight > -q.actualBoundingBoxLeft)) return null; return [-q.actualBoundingBoxLeft * k, q.actualBoundingBoxRight * k, -q.actualBoundingBoxDescent * k, q.actualBoundingBoxAscent * k]; };
  CAD.Fonts = { face, of, fileOf, setTable, table: () => tab, shxList: () => shx, families, pick, setFont, famOf, flagsOf, shape, noAcad, hasShx, GEN, off: false };
})(globalThis.CAD = globalThis.CAD || {});
