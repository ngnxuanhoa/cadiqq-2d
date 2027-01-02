/* CADIQQ 2D — Thiết lập trang (PAGESETUP) như AutoCAD: máy in, khổ giấy, vùng in, tỉ lệ, gốc in, bảng nét, cờ in.
   Mỗi layout giữ ở L.plot (+ L.ctb, L.pf); mô hình ở doc.msPlot.plot; thiết lập có tên ở doc.pageSetups.
   Bản ghi S đúng dạng AcDbPlotSettings của DXF:
     n tên | dev máy in | med tên khổ | vw khung nhìn đặt tên | w, h khổ giấy chưa xoay (mm) | m lề máy in chưa xoay [trái, dưới, phải, trên]
     rot xoay 0–3 | u đơn vị (0 inch, 1 mm) | t vùng in (0 màn hình, 1 phạm vi, 2 giới hạn, 3 khung nhìn, 4 cửa sổ, 5 layout) | win [x0, y0, x1, y1]
     ox, oy gốc in theo khổ chưa xoay | num:den tỉ lệ | std số tỉ lệ chuẩn (0 = vừa khổ) | sf hệ số | fl cờ | ctb | sh [tô bóng, chất lượng, dpi] | tr in độ trong suốt */
(function (CAD) {
  'use strict';
  const LY = CAD.Layout, G = CAD.G, E = CAD.E;
  const F = { styles: 2, center: 4, hide: 8, std: 16, plotStyles: 32, scaleLw: 64, lw: 128, vpFirst: 512, model: 1024 };
  const KEEP = 226; // cờ nằm ở pf của layout: hiện kiểu in, in theo bảng nét, co bề dày, in bề dày
  /** Khổ giấy ngoài dãy A (mm, đặt ngang): [rộng, cao, chữ của tên khổ ANSI] */
  const EXTRA = { Letter: [279.4, 215.9, 'A'], Tabloid: [431.8, 279.4, 'B'], 'ANSI C': [558.8, 431.8, 'C'], 'ANSI D': [863.6, 558.8, 'D'], 'ANSI E': [1117.6, 863.6, 'E'], Legal: [355.6, 215.9], B4: [364, 257], B5: [257, 182] };
  /* ---------- Khung nhìn đặt tên ----------
     doc.views = [{ n tên, ps (1: của tờ giấy), c tâm, w, h rộng, cao (trong hệ của màn hình đã xoay), tw góc xoay (rad), tg điểm ngắm, uc UCS lưu kèm { n, c }, x mã khác của bản ghi VIEW }] */
  const num0 = (v) => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
  const Views = {
    find: (doc, n) => (doc.views || []).find((v) => v.n.toUpperCase() === String(n || '').trim().toUpperCase()) || null,
    list: (doc, ps) => (doc.views || []).filter((v) => !!v.ps === !!ps).sort((a, b) => a.n.localeCompare(b.n)),
    okName: (n) => !!n && n.length <= 255 && !/[<>\/\\":;?*|,=`]/.test(n),
    /** Nhìn thẳng từ trên xuống: mới in, mở lại được trong bản vẽ 2D */
    flat: (v) => { const a = (v.x || []).filter((q) => q[0] === 11 || q[0] === 21 || q[0] === 31), g = (c, d) => { const q = a.find((y) => y[0] === c); return q ? q[1] : d; }; return Math.abs(g(11, 0)) < 1e-9 && Math.abs(g(21, 0)) < 1e-9 && g(31, 1) > 0; },
    /** Khung in: hộp trong hệ đã xoay, tw và tg để đổi toạ độ bản vẽ sang hệ đó */
    frame: (v) => { const b = { minx: v.c.x - v.w / 2, miny: v.c.y - v.h / 2, maxx: v.c.x + v.w / 2, maxy: v.c.y + v.h / 2 }, t = v.tg || { x: 0, y: 0 }; if (!v.tw) return { minx: b.minx + t.x, miny: b.miny + t.y, maxx: b.maxx + t.x, maxy: b.maxy + t.y }; b.tw = v.tw; b.tg = t; return b; },
    /** Hộp thẳng trong bản vẽ chứa hết khung f */
    world: (f) => { if (!f.tw) return f; const c = Math.cos(f.tw), s = Math.sin(f.tw); let b = G.bboxEmpty(); for (const [x, y] of [[f.minx, f.miny], [f.maxx, f.miny], [f.maxx, f.maxy], [f.minx, f.maxy]]) { const X = c * x + s * y + f.tg.x, Y = -s * x + c * y + f.tg.y; b = G.bboxUnion(b, { minx: X, miny: Y, maxx: X, maxy: Y }); } return b; },
    save(doc, n, b, ps) { const v = { n, c: { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }, w: b.maxx - b.minx, h: b.maxy - b.miny }; if (b.tw) v.tw = b.tw; if (ps) v.ps = 1; if (CAD.UCS && !(doc.edit && doc.edit.kind === 'BEDIT')) { const q = CAD.UCS.raw(doc); v.uc = { n: q.n || '', c: q.c.slice() }; } doc.views = (doc.views || []).filter((q) => q.n.toUpperCase() !== n.toUpperCase()).concat(v); return v; },
    /** Gắn UCS q = { n, c } vào khung nhìn n; null: bỏ */
    setUcs(doc, n, q) { const v = Views.find(doc, n); if (!v) return; const o = Object.assign({}, v); if (q) o.uc = q; else delete o.uc; doc.views = doc.views.map((y) => (y === v ? o : y)); },
    remove(doc, n) { const v = Views.find(doc, n); if (!v) return false; doc.views = doc.views.filter((q) => q !== v); if (!doc.views.length) delete doc.views; return true; },
    /** Đổi tên, kèm các thiết lập trang đang trỏ tới */
    rename(doc, n, to) { const v = Views.find(doc, n), o = Views.find(doc, to); if (!v || (o && o !== v)) return false; doc.views = doc.views.map((q) => (q === v ? Object.assign({}, v, { n: to }) : q)); for (const S of [...doc.layouts.map((L) => L.plot), doc.msPlot && doc.msPlot.plot, ...(doc.pageSetups || [])]) if (S && S.vw && S.vw.toUpperCase() === v.n.toUpperCase()) S.vw = to; return true; },
    load(doc, recs, ucs) {
      const L = []; for (const r of recs || []) {
        if (r.type !== 'VIEW') continue; const g = (c, d = 0) => { const q = r.g.find((y) => +y[0] === c); return q ? num0(q[1]) : d; }, nm = (r.g.find((y) => +y[0] === 2) || [])[1], n = String(nm == null ? '' : nm).trim(); if (!n || n.includes('|') || !(g(40) > 0 && g(41) > 0)) continue;
        const v = { n, c: { x: g(10), y: g(20) }, w: g(41), h: g(40) }; if (g(70) & 1) v.ps = 1; const tw = (g(50) * Math.PI) / 180; if (Math.abs(tw) > 1e-9) v.tw = tw; if (g(12) || g(22)) v.tg = { x: g(12), y: g(22) };
        const x = [[11, 0], [21, 0], [31, 1], [32, 0], [42, 50], [43, 0], [44, 0], [71, 0], [281, 0]].map(([c, d]) => [c, g(c, d), d]); if (x.some((q) => q[1] !== q[2])) v.x = x.map((q) => [q[0], q[1]]); if (g(72) === 1) v.uc = Keep.ucsOf((c) => (r.g.find((y) => +y[0] === c) || [])[1], ucs) || undefined; if (!v.uc) delete v.uc; L.push(v);
      }
      if (L.length) doc.views = L; else delete doc.views;
    },
    /** Cặp mã DXF của bản ghi VIEW (sau tên và cờ) */
    // giữ JS: phát mã nhóm DXF, không có tính toán
    codes(v, ucsH) { const x = (c, d) => { const q = (v.x || []).find((y) => y[0] === c); return q ? q[1] : d; }, t = v.tg || { x: 0, y: 0 }; return [[40, v.h], [10, v.c.x], [20, v.c.y], [41, v.w], [11, x(11, 0)], [21, x(21, 0)], [31, x(31, 1)], [12, t.x], [22, t.y], [32, x(32, 0)], [42, x(42, 50)], [43, x(43, 0)], [44, x(44, 0)], [50, ((v.tw || 0) * 180) / Math.PI], [71, x(71, 0)], [281, x(281, 0)], ...(v.uc ? [[72, 1], ...Keep.ucs9(v.uc.c).map((y, i) => [110 + Math.floor(i / 3) + 10 * (i % 3), y]), ...(ucsH && ucsH.has(v.uc.n.toUpperCase()) ? [[345, ucsH.get(v.uc.n.toUpperCase())]] : []), [79, v.uc.c[10] || 0], [146, v.uc.c[9] || 0]] : [[72, 0]])]; },
    /** 23 số của sheetFromPlot: vùng in theo khung nhìn n đổi thành cửa sổ cùng chỗ */
    win(doc, ps, n) { const v = ps && ps[8] === 3 && Views.find(doc, n); if (!v) return ps; const f = Views.world(Views.frame(v)), q = ps.slice(); q[8] = 4; q[9] = f.minx; q[10] = f.miny; q[11] = f.maxx; q[12] = f.maxy; return q; }
  };
  CAD.Views = Views;

  /* ---------- Những thứ của tệp mà CADIQQ không dùng tới nhưng phải giữ khi lưu lại (bằng JS: chỉ chép giữa bản vẽ và bảng đọc / ghi, không có tính toán) ----------
     doc.keep = { hv: [[biến, mã DXF, giá trị] | [LIMMIN / LIMMAX, 10, x, y]], info: { title, subject, author, keywords, comments, rev, link, cust: [[tên, giá trị]] }, mat: [{ n, g }], vst: [{ n, g }] }
     Vật liệu của layer, đối tượng: l.mat, e.mat (tên); kiểu hiển thị của khung nhìn: e.vs (tên). */
  const HV = {}; // biến → [mã, giá trị mặc định khi ghi]
  for (const [c, s] of [[70, 'LUNITS 2 LUPREC 4 AUNITS 0 AUPREC 0 ANGDIR 0 LIMCHECK 0 PSLTSCALE 1 PLINEGEN 0 VISRETAIN 1 MEASUREMENT 1 ORTHOMODE 0 QTEXTMODE 0 REGENMODE 1 DISPSILH 0 SKPOLY 0 PDMODE 0 SPLINETYPE 6 SPLINESEGS 8 SURFTAB1 6 SURFTAB2 6 SURFTYPE 6 SURFU 6 SURFV 6 CMLJUST 0 ISOLINES 4 MAXACTVP 64 UNITMODE 0 USERI1 0 USERI2 0 USERI3 0 USERI4 0 USERI5 0 SHADEDIF 70 SHADEDGE 3'],
    [40, 'PDSIZE 0 CMLSCALE 1 USERR1 0 USERR2 0 USERR3 0 USERR4 0 USERR5 0 CELTSCALE 1 TRACEWID 0.05 SKETCHINC 0.1 FILLETRAD 0 PLINEWID 0 CHAMFERA 0 CHAMFERB 0 CHAMFERC 0 CHAMFERD 0 FACETRES 0.5 THICKNESS 0 ELEVATION 0 TDUCREATE -1 TDINDWG 0'], [50, 'ANGBASE 0'], [370, 'CELWEIGHT -1'], [290, 'LWDISPLAY 0'], [280, 'ENDCAPS 0 JOINSTYLE 0 SORTENTS 127 HIDETEXT 1 DIMASSOC 2']]) { const a = s.split(' '); for (let i = 0; i < a.length; i += 2) HV[a[i]] = [c, +a[i + 1]]; }
  const INFO = [['title', '$TITLE', 2], ['subject', '$SUBJECT', 3], ['author', '$AUTHOR', 4], ['keywords', '$KEYWORDS', 7], ['comments', '$COMMENTS', 6], ['rev', '$REVISIONNUMBER', 9], ['link', '$HYPERLINKBASE', 1]]; // tên, biến DXF, mã trong XRECORD DWGPROPS (đời 2000)
  const LIM = { LIMMIN: [0, 0], LIMMAX: [420, 297] }, MATC = new Set([1, 2, 70, 40, 90, 71, 41, 91, 42, 73, 74, 75, 43, 72, 3, 76, 45, 92, 46, 78, 79, 170, 47, 77, 4, 44, 48, 172, 173, 174, 49, 171, 6, 140, 141, 176, 177, 178, 142, 175, 7, 143, 270, 271, 272, 144, 179, 8, 145, 146, 274, 275, 276, 147, 273, 9, 148, 468, 93, 94]);
  const U = (s) => String(s == null ? '' : s).trim().toUpperCase(), MAT0 = ['ByBlock', 'ByLayer', 'Global'];
  const zone = (jd) => -new Date((jd - 2440587.5) * 864e5).getTimezoneOffset() / 1440; // giờ địa phương − giờ quốc tế, tính bằng ngày
  const raw = (s) => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' '); // thuộc tính tệp: giữ xuống dòng
  const Keep = {
    HV, INFO, zone,
    /* XDATA của phần mềm khác: đối tượng, layer, khối giữ ở .xd = [[tên phần mềm, [mã, giá trị, mã, giá trị…]]…].
       Mã 1005 giữ handle của tệp gốc; doc.keep.xh: handle đó → ['e', id] đối tượng, ['l', tên] layer, ['b', tên] khối */
    /** Kết quả của bộ đọc → handle → xd (null khi không có) */
    xread(r) {
      const L = r.fxd; if (!L || !L.length) return null; const m = new Map(), refs = new Set();
      for (const o of L) {
        let h = '', a = null; const xd = [];
        for (const [c0, v] of o.g) { const c = +c0; if (c === 5 && !a) h = U(v); else if (c === 1001) xd.push([String(v).trim(), (a = [])]); else if (a) { a.push(c, c >= 1010 ? +v || 0 : c === 1005 ? U(v) : String(v)); if (c === 1005 && !/^0*$/.test(U(v))) refs.add(U(v)); } }
        if (h && xd.length) m.set(h, xd);
      }
      return m.size ? { of: (x) => m.get(x), refs } : null;
    },
    /** Đích của các mã 1005, sau khi đối tượng đã có id */
    xrefs(doc, X, hmap, layerByH, brs) {
      const o = {}; for (const h of X.refs) { const e = hmap.get(h), l = layerByH.get(h), b = brs && brs[h]; if (e && e.id != null) o[h] = ['e', e.id]; else if (l) o[h] = ['l', l]; else if (b) o[h] = ['b', b]; }
      if (Object.keys(o).length) doc.keep = Object.assign({}, doc.keep, { xh: o });
    },
    /* ----- Dữ liệu riêng của phần mềm khác trong từ điển mở rộng (DICTIONARY, XRECORD) -----
       Đọc: Rust (rust/dwgread/src/xrk.rs) cho JSON; ở đây (JS) chỉ gắn chuỗi vào đối tượng, không có tính toán.
       e.xk, layer.xk, khối.xk, layout.xk, doc.keep.xm (không gian mô hình), doc.keep.xr (từ điển gốc): chuỗi JSON [["tên", nút], …], nút xem ở xrk.rs */
    xkread(r) { if (!r.xdj) return null; let j; try { j = JSON.parse(r.xdj); } catch (e) { return null; } return { of: new Map(Object.entries(j.o).map(([h, L]) => [h, JSON.stringify(L)])), refs: j.h, root: j.r }; },
    /** Từ điển gốc, không gian mô hình, layout (những chỗ không phải đối tượng, layer, khối) */
    xkdone(doc, X, r) {
      const K = Object.assign({}, doc.keep), by = new Map(doc.layouts.map((l) => [l.name, l])); if (X.root.length) K.xr = JSON.stringify(X.root);
      for (const lo of r.layoutObjs || []) { if (lo.tab === -1) continue; const s = X.of.get(U(lo.br)); if (!s) continue; if (/^MODEL$/i.test(lo.name)) K.xm = s; else if (by.has(lo.name)) by.get(lo.name).xk = s; }
      if (Object.keys(K).length) doc.keep = K;
    },
    /** Bỏ các liên kết tới đối tượng của bản vẽ cũ (dán, chèn sang bản vẽ khác) */
    xkfree(s) { const L = JSON.parse(s), own = new Set(), go = (q, f) => { f(q); for (const [, x] of q.d || []) go(x, f); for (const x of q.k || []) go(x, f); }, all = (f) => { for (const [, q] of L) go(q, f); }; all((q) => own.add(q.i)); all((q) => { const g = q.g; if (g) for (let i = 0; i < g.length; i += 2) if (Keep.xkh(g[i]) && !own.has(g[i + 1])) g[i + 1] = '0'; }); return JSON.stringify(L); },
    /** Khung nhìn *Active của mô hình để ghi: tâm (hệ của màn hình đã xoay), cao, góc xoay (độ); b: khung bao bản vẽ */
    vport(doc, b) {
      const tw = (doc.keep && doc.keep.tw) || 0, ok = G.bboxValid(b); let q = b; if (tw && ok) { const c = Math.cos(tw), s = Math.sin(tw); q = G.bboxEmpty(); for (const x of [b.minx, b.maxx]) for (const y of [b.miny, b.maxy]) { const X = c * x - s * y, Y = s * x + c * y; q = G.bboxUnion(q, { minx: X, miny: Y, maxx: X, maxy: Y }); } }
      return { c: ok ? { x: (q.minx + q.maxx) / 2, y: (q.miny + q.maxy) / 2 } : { x: 0, y: 0 }, h: ok ? Math.max(q.maxy - q.miny, (q.maxx - q.minx) * 0.6) * 1.1 || 100 : 297, tw: tw ? G.deg(tw) : 0 };
    },
    /** 9 số gốc, trục X, trục Y của một UCS để ghi: trục dài đúng 1, ghi đủ chữ số (AutoCAD báo lỗi khi trục bị làm tròn 10 chữ số) */
    ucs9(c) {
      const o = c.slice(0, 3); for (const k of [3, 6]) { const L = Math.hypot(c[k], c[k + 1], c[k + 2]), m = Math.abs(L - 1) > 1e-14 ? L : 1; for (let i = 0; i < 3; i++) { const x = c[k + i] / m; o.push(Math.abs(x) < 1e-15 ? 0 : Number.isInteger(x) ? x : String(x)); } }
      return o;
    },
    /** UCS gắn với khung nhìn từ các mã 110–132, 146, 79, 345; get(mã) → giá trị, hs: handle → tên. null: trục hỏng */
    ucsOf(get, hs) { const c = [[110, 0], [120, 0], [130, 0], [111, 1], [121, 0], [131, 0], [112, 0], [122, 1], [132, 0], [146, 0], [79, 0]].map(([k, d]) => { const x = get(k); return x == null || !isFinite(+x) ? d : +x; }); return Math.hypot(c[3], c[4], c[5]) > 1e-9 && Math.hypot(c[6], c[7], c[8]) > 1e-9 ? { n: (hs && hs.get(U(get(345)))) || '', c } : null; },
    /** Số màu gần nhất của một màu thật: biến CECOLOR của DXF chỉ chứa số màu (như AutoCAD ghi) */
    aciNear(hex) { const v = parseInt(hex.slice(1), 16); let b = 7, d = Infinity; for (let i = 1; i < 256; i++) { const q = parseInt(String(CAD.ACI[i]).slice(1), 16), k = ((q >> 16) - (v >> 16)) ** 2 + (((q >> 8) & 255) - ((v >> 8) & 255)) ** 2 + ((q & 255) - (v & 255)) ** 2; if (k < d) { d = k; b = i; } } return b; },
    /** Mã trỏ tới đối tượng khác trong XRECORD */
    xkh: (c) => c === 105 || (c >= 320 && c < 370) || (c >= 390 && c < 400) || c === 480 || c === 481 || c === 1005,
    /** Bỏ liên kết 1005 (dán sang bản vẽ khác) */
    xfree: (xd) => xd.map(([n, a]) => [n, a.map((v, i) => (i % 2 && a[i - 1] === 1005 ? '0' : v))]),
    /** Dời, xoay, phóng: 1011 vị trí, 1012 độ dời, 1013 hướng, 1041 khoảng cách, 1042 hệ số; các mã khác giữ nguyên. Trả mảng mới */
    xmove(xd, m) {
      const M = CAD.M, k = Math.sqrt(Math.abs(M.det(m))); if (!xd.some(([, a]) => a.some((c, i) => i % 2 === 0 && (c === 1041 || c === 1042 || (c >= 1011 && c <= 1013))))) return xd;
      return xd.map(([n, a]) => { const b = a.slice(); for (let i = 0; i < a.length; i += 2) { const c = a[i]; if (c === 1041 || c === 1042) b[i + 1] = a[i + 1] * k; else if (c >= 1011 && c <= 1013 && a[i + 2] === c + 10) { const p = { x: a[i + 1], y: a[i + 3] }, q = c === 1011 ? M.apply(m, p) : M.vec(m, p), s = c === 1013 && k > 0 ? Math.hypot(p.x, p.y) / (Math.hypot(q.x, q.y) || 1) : 1; b[i + 1] = q.x * s; b[i + 3] = q.y * s; } } return [n, b]; });
    },
    /** Đọc từ kết quả của bộ đọc (r.header, r.tblObjs). Trả về { mat, vs }: handle → tên */
    load(doc, r) {
      const h = r.header || {}, K = {}, hv = [], m = { mat: new Map(), vs: new Map(), uc: new Map() };
      for (const k of Object.keys(HV)) { const q = h['$' + k]; if (!q) continue; const [c, d] = HV[k], v = +(q[c] !== undefined ? q[c] : Object.values(q)[0]); if (isFinite(v) && v !== d && !(k.startsWith('TD') && !(v > 0))) hv.push([k, c, v]); }
      for (const k of ['LIMMIN', 'LIMMAX']) { const q = h['$' + k], x = q && +q[10], y = q && +q[20]; if (q && isFinite(x) && isFinite(y) && (x !== LIM[k][0] || y !== LIM[k][1])) hv.push([k, 10, x, y]); }
      { const s = h.$PROJECTNAME && String(h.$PROJECTNAME[1] || '').trim(); if (s) hv.push(['PROJECTNAME', 1, s]); }
      if (!h.$TDUCREATE && h.$TDCREATE && +h.$TDCREATE[40] > 0) hv.push(['TDUCREATE', 40, +h.$TDCREATE[40] - zone(+h.$TDCREATE[40])]); // DXF cũ chỉ có giờ địa phương
      // màu, kiểu đường, bề dày hiện hành: biến của bản vẽ (doc.curColor, curLt, curLw); hệ toạ độ người dùng: K.ucs = { l: [{ n, c }] có tên, c, p: { n, c } hiện hành của mô hình, giấy }, c: 9 số gốc, X, Y rồi cao độ, hướng chuẩn
      { const q = h.$CECOLOR; if (q) { const t = q[420], a = parseInt(q[62], 10); if (t != null && isFinite(+t)) doc.curColor = '#' + (+t & 0xffffff).toString(16).padStart(6, '0'); else if (a === 0) doc.curColor = 'BYBLOCK'; else if (a > 0 && a < 256) doc.curColor = a; } }
      { const n = U(h.$CELTYPE && h.$CELTYPE[6]); if (n && n !== 'BYLAYER' && (n === 'BYBLOCK' || n === 'CONTINUOUS' || r.ltypes[n] || r.r12T && r.r12T.has(n))) doc.curLt = n; }
      { const i = hv.findIndex((x) => x[0] === 'CELWEIGHT'); if (i >= 0) { const v = hv[i][2]; hv.splice(i, 1); doc.curLw = v < 0 ? v : v / 100; } }
      { const P0 = [0, 0, 0, 1, 0, 0, 0, 1, 0], o = {}, L = [], g3 = (q, c) => [c, c + 10, c + 20].map((k) => (q && isFinite(+q[k]) ? +q[k] : 0)), ok = (c) => c.every(isFinite) && Math.hypot(c[3], c[4], c[5]) > 1e-9 && Math.hypot(c[6], c[7], c[8]) > 1e-9;
        for (const t of r.tblObjs || []) { if (t.type !== 'UCS') continue; const q = {}; for (const [c, v] of t.g) if (!(c in q)) q[c] = v; const n = String(q[2] == null ? '' : q[2]).trim(), c = [...g3(q, 10), ...g3(q, 11), ...g3(q, 12), +q[146] || 0, +q[79] || 0]; if (n && ok(c) && !L.some((x) => U(x.n) === U(n))) { L.push({ n, c }); if (q[5] != null) m.uc.set(U(q[5]), n); } }
        if (L.length) o.l = L;
        for (const [k, p] of [['c', '$UCS'], ['p', '$PUCS']]) { if (!h[p + 'ORG'] || !h[p + 'XDIR'] || !h[p + 'YDIR']) continue; const c = [...g3(h[p + 'ORG'], 10), ...g3(h[p + 'XDIR'], 10), ...g3(h[p + 'YDIR'], 10)], n = String((h[p + 'NAME'] && h[p + 'NAME'][2]) || '').trim(); if (ok(c) && (n || c.some((x, i) => x !== P0[i]))) { o[k] = { n: L.some((x) => U(x.n) === U(n)) ? n : '', c: [...c, 0, +(h[p + 'ORTHOVIEW'] && h[p + 'ORTHOVIEW'][70]) || 0] }; } }
        if (Object.keys(o).length) K.ucs = o; }
      { const t = (r.tblObjs || []).find((x) => x.type === 'VPORT' && U((x.g.find((q) => +q[0] === 2) || [])[1]) === '*ACTIVE'), g = (c, d) => { const q = t && t.g.find((x) => +x[0] === c), v = q ? +q[1] : d; return isFinite(v) ? v : d; }; if (t && Math.abs(g(16, 0)) < 1e-9 && Math.abs(g(26, 0)) < 1e-9 && g(36, 1) > 0) { const a = G.normAng(G.rad(g(51, 0))); if (a > 1e-9 && G.TAU - a > 1e-9) K.tw = a; } } // màn hình mô hình đang xoay (PLAN)
      if (hv.length) K.hv = hv;
      const I = {}; for (const [k, v] of INFO) { const s = h[v] && h[v][1]; if (s != null && String(s) !== '') I[k] = String(s); }
      { const a = Object.values(h.$CUSTOMPROPERTYTAG || {}), b = Object.values(h.$CUSTOMPROPERTY || {}), L = a.map((n, i) => [String(n), String(b[i] == null ? '' : b[i])]).filter((x) => x[0]); if (L.length) I.cust = L; }
      if (Object.keys(I).length) K.info = I;
      for (const o of r.tblObjs || []) {
        const mt = o.type === 'MATERIAL'; if (!mt && o.type !== 'VISUALSTYLE') continue;
        let hh = '', on = false, skip = false; const g = [];
        for (const [c0, v] of o.g) {
          const c = +c0; if (c >= 1000) break; if (c === 5) { hh = U(v); continue; } if (c === 102) { skip = String(v).trim()[0] === '{'; continue; } if (skip || c === 330 || c === 360 || c === 100) continue;
          if (!on) { if (c !== (mt ? 1 : 2)) continue; on = true; } if (mt && !MATC.has(c)) continue;
          if (c < 10) g.push([c, String(v)]); else { const x = +v; if (isFinite(x)) g.push([c, x]); }
        }
        const n = g.length ? g[0][1].trim() : ''; if (!n) continue; const L = mt ? K.mat || (K.mat = []) : K.vst || (K.vst = []); if (!L.some((q) => U(q.n) === U(n))) L.push({ n, g }); if (hh) (mt ? m.mat : m.vs).set(hh, n);
      }
      if (Object.keys(K).length) doc.keep = K; else delete doc.keep; return m;
    },
    /** Biến đầu tệp và thuộc tính tệp → 7 nhóm cặp mã chèn vào khuôn HEADER (5 nhóm đầu: biến luôn ghi, đúng chỗ của nó; nhóm cuối: thuộc tính, AutoCAD chỉ nhận khi đứng ngay sau DWGCODEPAGE); `cl`: làm sạch chữ; `dxf`: bỏ hai biến DXF không có */
    head(doc, cl, dxf) {
      const K = doc.keep || {}, out = [], got = new Map((K.hv || []).filter((x) => HV[x[0]] || LIM[x[0]] || x[0] === 'PROJECTNAME').map((x) => [x[0], x]));
      if (doc.curLw != null && doc.curLw !== -1) got.set('CELWEIGHT', ['CELWEIGHT', 370, doc.curLw < 0 ? doc.curLw : Math.round(doc.curLw * 100)]);
      const A = [['LIMMIN', 'LIMMAX'], ['PSLTSCALE'], ['CELWEIGHT'], ['LUNITS', 'LUPREC', 'MEASUREMENT'], ['LWDISPLAY']].map((L) => L.flatMap((k) => { const q = got.get(k); got.delete(k); if (LIM[k]) return [[9, '$' + k], [10, q ? q[2] : LIM[k][0]], [20, q ? q[3] : LIM[k][1]]]; return [[9, '$' + k], [HV[k][0], q ? q[2] : HV[k][1]]]; }));
      if (dxf) { got.delete('ISOLINES'); got.delete('FACETRES'); }
      if (got.has('TDUCREATE')) { const x = got.get('TDUCREATE')[2]; out.push([9, '$TDCREATE'], [40, x + zone(x)]); }
      for (const q of got.values()) out.push([9, '$' + q[0]], [q[1], typeof q[2] === 'string' ? cl(q[2]) : q[2]]);
      for (const [k, p] of [['c', '$UCS'], ['p', '$PUCS']]) { const q = K.ucs && K.ucs[k]; if (!q) continue; const u = CAD.Keep.ucs9(q.c), P = (i) => [[10, u[i]], [20, u[i + 1]], [30, u[i + 2]]]; out.push([9, p + 'NAME'], [2, cl(q.n)], [9, p + 'ORG'], ...P(0), [9, p + 'XDIR'], ...P(3), [9, p + 'YDIR'], ...P(6)); if (q.c[10]) out.push([9, p + 'ORTHOVIEW'], [70, q.c[10]]); }
      const inf = [], I = K.info || {}; for (const [k, v] of INFO) if (I[k]) (k === 'link' ? out : inf).push([9, v], [1, raw(I[k])]);
      for (const [n, v] of I.cust || []) inf.push([9, '$CUSTOMPROPERTYTAG'], [1, raw(n)], [9, '$CUSTOMPROPERTY'], [1, raw(v)]);
      return [...A, out, inf];
    },
    /** Thuộc tính tệp đời 2000: XRECORD "DWGPROPS" (tối đa 10 thuộc tính riêng); null = không có */
    props(doc) {
      const I = doc.keep && doc.keep.info; if (!I) return null; const td = (k) => { const q = (doc.keep.hv || []).find((x) => x[0] === k); return q ? q[2] : 0; }, now = Date.now() / 864e5 + 2440587.5;
      const s = (c) => raw(I[INFO.find((x) => x[2] === c)[0]] || ''), out = [[1, 'DWGPROPS COOKIE']]; for (const c of [2, 3, 4, 6, 7]) out.push([c, s(c)]); out.push([8, ''], [9, s(9)]);
      for (let i = 0; i < 10; i++) { const q = (I.cust || [])[i]; out.push([300 + i, q ? raw(q[0].replace(/=/g, '-') + '=' + q[1]) : '=']); }
      return [...out, [40, td('TDINDWG')], [41, td('TDUCREATE') || now], [42, now], [1, s(1)], [90, 0]];
    },
    /** Vật liệu (kèm ba vật liệu bản vẽ nào cũng có) và kiểu hiển thị cần ghi cho đời `ver` (15…32) */
    defs(doc, ver, cl) {
      const K = doc.keep || {}, G = (o) => o.g.map(([c, v]) => [c, typeof v === 'string' ? cl(v) : v]), mat = (K.mat || []).map((o) => { let g = G(o); if (ver < 21) { const i = g.findIndex((x) => x[0] === 148 || x[0] === 468 || x[0] === 93 || x[0] === 94); if (i >= 0) g = g.slice(0, i); } return { n: o.n, g }; });
      if (mat.length) for (const n of MAT0) if (!mat.some((o) => U(o.n) === U(n))) mat.push({ n, g: [[1, n], [2, '']] });
      return { mat, vst: ver >= 27 ? (K.vst || []).map((o) => ({ n: o.n, g: G(o) })) : [] }; // đời trước 2013 có bộ thuộc tính khác: AutoCAD dùng kiểu mặc định
    },
    /** Đặt lại thuộc tính tệp (hộp DWGPROPS) */
    setInfo(doc, I) {
      const o = {}; for (const [k] of INFO) { const s = String(I[k] == null ? '' : I[k]).trim(); if (s) o[k] = s; }
      const C = (I.cust || []).map(([n, v]) => [String(n || '').trim(), String(v == null ? '' : v).trim()]).filter((x, i, a) => x[0] && a.findIndex((y) => U(y[0]) === U(x[0])) === i); if (C.length) o.cust = C;
      const K = Object.assign({}, doc.keep); if (Object.keys(o).length) K.info = o; else delete K.info; if (Object.keys(K).length) doc.keep = K; else delete doc.keep;
    },
  };
  /* Đối tượng ẩn của tệp (mã 60 = 1, lệnh HIDEOBJECTS của AutoCAD): không hiện, không chọn được, chỉ giữ để ghi lại.
     Chuỗi JSON của danh sách đối tượng ở doc.keep.inv (mô hình), layout.inv, khối.inv: để nguyên chuỗi cho nhẹ bước hoàn tác và luồng nền. */
  const hosts = (doc) => [doc.keep, ...(doc.layouts || []), ...Object.values(doc.blocks || {})].filter((o) => o && o.inv);
  Keep.Inv = {
    put(doc, o, L) { if (!L.length) return; const s = JSON.stringify(L, (k, v) => (k[0] === '_' ? undefined : v)); if (o === doc) doc.keep = Object.assign({}, doc.keep, { inv: s }); else o.inv = s; },
    count: (doc) => hosts(doc).reduce((n, o) => n + JSON.parse(o.inv).length, 0),
    /** Sửa tại chỗ từng danh sách (đổi tên layer, kiểu…): f(danh sách) */
    edit(doc, f) { for (const o of hosts(doc)) { const L = JSON.parse(o.inv); f(L); const s = JSON.stringify(L); if (s === o.inv) continue; if (o === doc.keep) doc.keep = Object.assign({}, o, { inv: s }); else o.inv = s; } },
    /** Bản vẽ kèm cả đối tượng ẩn (dùng lúc ghi, lúc tìm khối đang dùng); _inv: tập đối tượng ẩn. Không có thì trả lại chính nó */
    full(doc) {
      if (!doc || doc._inv) return doc; const H = CAD.Keep.Iso.kept(doc); if (!H.length && !hosts(doc).length) return doc;
      const o = Object.create(doc), S = new Set(H), add = (L, s) => { const X = JSON.parse(s); for (const e of X) S.add(e); return (L || []).concat(X); };
      o._inv = S; o.blockVer = (doc.blockVer || 0) + 0.25; o.modelExtents = (v) => doc.modelExtents(v);
      if (doc.keep && doc.keep.inv) o.model = add(doc.model, doc.keep.inv);
      o.layouts = doc.layouts.map((l) => (l.inv ? Object.assign({}, l, { ents: add(l.ents, l.inv) }) : l));
      o.blocks = {}; for (const [k, b] of Object.entries(doc.blocks)) o.blocks[k] = b && b.inv ? Object.assign({}, b, { ents: add(b.ents, b.inv), _inv: S }) : b;
      return o;
    },
  };
  /* Ẩn, cô lập đối tượng (HIDEOBJECTS, ISOLATEOBJECTS): đánh dấu tại chỗ e.hid nên thứ tự vẽ, ràng buộc, liên kết không đổi.
     e.hid = 1: chỉ trong lúc mở (OBJECTISOLATIONMODE 0), lưu ra tệp vẫn hiện; 2: lưu ở trạng thái ẩn (mã 60 = 1).
     Bằng JS: chỉ đặt cờ trên đối tượng của bản vẽ, không có tính toán. */
  Keep.Iso = {
    spaces: (doc) => [doc.model, ...(doc.layouts || []).map((l) => l.ents)],
    kept: (doc) => { const o = []; for (const L of Keep.Iso.spaces(doc)) for (const e of L || []) if (e.hid === 2) o.push(e); return o; },
    mode: () => (CAD.vars && CAD.vars.isoKeep ? 2 : 1),
    /** Ẩn các đối tượng của không gian hiện hành thoả f → số đối tượng vừa ẩn */
    hide(doc, f) { const m = Keep.Iso.mode(); let n = 0; for (const e of doc.entities) if (!e.hid && f(e)) { doc.touch(e); e.hid = m; n++; } doc._hidc = null; return n; },
    /** Chỗ giữ đối tượng ẩn sẵn trong tệp của không gian hiện hành (đang sửa khối: không động tới) */
    host: (doc) => { if (doc.edit) return null; const L = doc.curLayout(); return L && !doc.vpId ? L : doc.keep || null; },
    /** Số đối tượng ẩn: here = không gian hiện hành, all = cả mô hình và layout */
    count(doc) { const h = (o) => (o && o.inv ? JSON.parse(o.inv).length : 0), c = (L) => L.reduce((n, e) => n + (e.hid ? 1 : 0), 0); const all = Keep.Iso.spaces(doc).reduce((n, L) => n + c(L || []), 0) + h(doc.keep) + (doc.layouts || []).reduce((n, l) => n + h(l), 0); return { here: c(doc.entities) + h(Keep.Iso.host(doc)), all }; },
    /** Hiện lại mọi đối tượng ẩn của không gian hiện hành, kể cả đối tượng ẩn sẵn trong tệp → số đối tượng */
    show(doc) {
      let n = 0; for (const e of doc.entities) if (e.hid) { doc.touch(e); delete e.hid; n++; }
      const o = Keep.Iso.host(doc); if (o && o.inv) {
        const L = JSON.parse(o.inv), at = new Map(); if (o === doc.keep) { doc.keep = Object.assign({}, o); delete doc.keep.inv; if (!Object.keys(doc.keep).length) delete doc.keep; } else delete o.inv;
        for (const e of L) { const z = e.zp; delete e.zp; if (e.id == null || doc.get(e.id)) e.id = doc.nextId++; doc.ensureLayer(e.layer || '0'); const k = z == null ? -1 : z; if (!at.has(k)) at.set(k, []); at.get(k).push(e); doc.index.set(e.id, e); n++; }
        // đặt lại đúng chỗ trong thứ tự vẽ: ngay sau đối tượng đứng trước nó trong tệp (zp: id, 0: dưới cùng)
        const A = doc.entities, B = [...(at.get(0) || [])]; at.delete(0); for (const e of A) { B.push(e); const q = at.get(e.id); if (q) { B.push(...q); at.delete(e.id); } } for (const q of at.values()) B.push(...q); A.length = 0; for (const e of B) A.push(e); // giữ nguyên mảng: chỉ mục không gian gắn với mảng
      }
      doc._hidc = null; return n;
    },
    /** Đổi OBJECTISOLATIONMODE: đối tượng đang ẩn theo chế độ mới */
    remode(doc) { const m = Keep.Iso.mode(); for (const L of Keep.Iso.spaces(doc)) for (const e of L || []) if (e.hid && e.hid !== m) { doc.touch(e); e.hid = m; } },
  };
  CAD.Keep = Keep;

  const papers = () => Object.assign({}, LY.PAPERS, EXTRA);
  /** Số tỉ lệ chuẩn của AutoCAD (mã 75) → giấy : bản vẽ */
  const STD = { 16: [1, 1], 17: [1, 2], 18: [1, 4], 19: [1, 8], 20: [1, 10], 21: [1, 16], 22: [1, 20], 23: [1, 30], 24: [1, 40], 25: [1, 50], 26: [1, 100], 27: [2, 1], 28: [4, 1], 29: [8, 1], 30: [10, 1], 31: [100, 1], 32: [1000, 1] };
  const NONE = 'none_device', PDF = 'DWG To PDF.pc3';
  const cp = (o) => JSON.parse(JSON.stringify(o));
  const nz = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
  const odd = (S) => (S.rot & 1) === 1;

  /** Bộ đọc DWG/DXF → S (null khi thiếu) */
  function from(lo) {
    if (!lo || !lo.ps || !lo.plt) return null; const p = lo.ps, q = lo.plt;
    const S = { n: q[0] || '', dev: q[1] || NONE, med: q[2] || '', w: nz(lo.w), h: nz(lo.h), m: [1, 2, 3, 4].map((i) => Math.max(0, nz(p[i]))), rot: ((Math.round(nz(lo.rot)) % 4) + 4) % 4, u: nz(p[7]), t: nz(p[8]), ox: nz(p[5]), oy: nz(p[6]), num: nz(p[13], 1), den: nz(p[14], 1), std: nz(q[4]), sf: nz(q[5], 1), fl: nz(p[0]), ctb: lo.ctb || '', sh: [nz(q[8]), nz(q[9], 2), nz(q[10], 300)] };
    if (p[9] !== p[11] || p[10] !== p[12]) S.win = [p[9], p[10], p[11], p[12]].map((v) => nz(v));
    if (q[3]) S.vw = q[3]; if (q[6] || q[7]) S.io = [nz(q[6]), nz(q[7])]; if (q[11] >= 0) S.tr = q[11] ? 1 : 0;
    if (S.t === 2) S.lim = [p[15], p[16], p[17], p[18]].map((v) => nz(v));
    return S;
  }
  /** Phần thiết lập in do chính CADIQQ ghi cho layout chưa đặt gì: không coi là thiết lập trang */
  const blank = (S) => !S || (S.dev === NONE && !S.n && !(S.w > 0 && S.h > 0 && (S.t !== 1 || S.m.some((v) => v > 0) || !/^(ISO_full_bleed_|$)/.test(S.med))));
  /** Bỏ phần đã giữ riêng ở layout (bảng nét, cờ pf) */
  const strip = (S) => { const o = cp(S); delete o.ctb; return o; };

  const mediaOf = (dev, key, w, h) => {
    if (dev !== NONE && !/\.pc3$/i.test(dev)) return key && key !== 'CUSTOM' ? key : `${+w.toFixed(1)} x ${+h.toFixed(1)} mm`;
    if (LY.PAPERS[key]) return `ISO_full_bleed_${key}_(${w.toFixed(2)}_x_${h.toFixed(2)}_MM)`;
    if (EXTRA[key] && EXTRA[key][2]) return `ANSI_full_bleed_${EXTRA[key][2]}_(${(w / 25.4).toFixed(2)}_x_${(h / 25.4).toFixed(2)}_Inches)`;
    return `UserDefinedMetric (${w.toFixed(2)} x ${h.toFixed(2)}MM)`;
  };
  /** Tên khổ (A3, Letter…) theo kích thước; '' khi là khổ riêng */
  function paperKey(w, h, tol = 2) { const a = Math.max(w, h), b = Math.min(w, h); for (const [k, [x, y]] of Object.entries(papers())) if (Math.abs(a - x) < tol && Math.abs(b - y) < tol) return k; return ''; }

  /** Khổ giấy, lề, gốc in theo hướng bản vẽ */
  const dims = (S) => (odd(S) ? { w: S.h, h: S.w } : { w: S.w, h: S.h });
  const margins = (S) => { const M = S.m || [0, 0, 0, 0]; return S.rot === 1 ? [M[3], M[0], M[1], M[2]] : S.rot === 2 ? [M[2], M[3], M[0], M[1]] : S.rot === 3 ? [M[1], M[2], M[3], M[0]] : M.slice(); };
  /** Lề thật của máy in (C của electron/printcaps.js) cho trang in: giấy ngang hay đứng, in lộn ngược */
  const realM = (C, land, flip) => { const M = land ? C.ml : C.m; return flip ? [M[2], M[3], M[0], M[1]] : M.slice(); };
  const isWin = (dev) => !!dev && dev !== NONE && !/\.pc3$/i.test(dev);
  /** In theo layout với gốc toạ độ ở đúng góc tờ giấy (gốc in bù lề máy in) */
  const atCorner = (S) => { if (S.t !== 5) return false; const m = margins(S), o = offset(S); return (m[0] > 0 || m[1] > 0) && Math.abs(m[0] + o.x) < 1e-6 && Math.abs(m[1] + o.y) < 1e-6; };
  /** Đặt lề m [trái, dưới, phải, trên] của tờ giấy chưa xoay. In theo layout: gốc in dời ngược lại để hình đứng yên trên giấy. Lệch dưới 0,1 mm: coi như không đổi */
  function setMargins(S, m) {
    const M = S.m || [0, 0, 0, 0]; if (m.every((v, i) => Math.abs(v - M[i]) < 0.1)) return false; const a = margins(S), o = offset(S); S.m = m.slice(); if (S.t !== 5) return true;
    const b = margins(S), r = (v) => Math.round(v * 1e6) / 1e6 + 0; setOffset(S, r(a[0] + o.x - b[0]), r(a[1] + o.y - b[1])); return true;
  }
  /** Lề thật C vào thiết lập trang; C phải đúng khổ giấy của S */
  const useCaps = (S, C) => !!(C && C.m && isWin(S.dev) && Math.abs(Math.min(S.w, S.h) - C.w) < 2 && Math.abs(Math.max(S.w, S.h) - C.h) < 2) && setMargins(S, S.w > S.h ? C.ml : C.m);
  const offset = (S) => (odd(S) ? { x: nz(S.oy), y: nz(S.ox) } : { x: nz(S.ox), y: nz(S.oy) });
  const setOffset = (S, x, y) => { if (odd(S)) { S.ox = y; S.oy = x; } else { S.ox = x; S.oy = y; } };
  const isFit = (S) => !!(S.fl & F.std) && !S.std;
  /** mm giấy cho 1 đơn vị bản vẽ */
  const ratio = (S) => { const r = (S.num > 0 ? S.num : 1) / (S.den > 0 ? S.den : 1); return S.u === 0 ? r * 25.4 : r; };
  /** Đặt tỉ lệ num:den; trùng tỉ lệ chuẩn thì ghi số chuẩn */
  function setScale(S, num, den) {
    if (!(num > 0 && den > 0 && isFinite(num) && isFinite(den))) return false;
    S.num = num; S.den = den; S.sf = num / den; const k = Object.keys(STD).find((q) => Math.abs((STD[q][0] / STD[q][1] / S.sf) - 1) < 1e-9);
    if (k) { S.std = +k; S.fl |= F.std; } else { S.std = 0; S.fl &= ~F.std; }
    return true;
  }
  const orient = (S) => { const d = dims(S); return d.w >= d.h ? 'L' : 'P'; };
  /** Hướng giấy, in lộn ngược → số lần xoay */
  function setOrient(S, o, flip) { const o0 = S.w >= S.h ? 'L' : 'P', c = offset(S), z = atCorner(S); S.rot = (o === o0 ? 0 : 1) + (flip ? 2 : 0); if (z) { const m = margins(S); setOffset(S, -m[0] + 0, -m[1] + 0); } else setOffset(S, c.x, c.y); }
  /** Đổi khổ giấy, giữ hướng. key: A3, Letter… hoặc CUSTOM với w, h */
  function setPaper(S, key, w, h) {
    const o = orient(S), flip = S.rot > 1, win = S.dev !== NONE && !/\.pc3$/i.test(S.dev); let a, b;
    if (papers()[key]) [a, b] = papers()[key]; else { key = 'CUSTOM'; a = Math.max(w, h); b = Math.min(w, h); } if (!(a > 0 && b > 0)) return false;
    if (win || o === 'P') { S.w = b; S.h = a; } else { S.w = a; S.h = b; } // máy in Windows: khổ luôn khai đứng rồi xoay
    S.med = mediaOf(S.dev, key, S.w, S.h); setOrient(S, o, flip); return true;
  }
  function setDevice(S, dev) {
    if (S.dev === dev) return; const was = (d) => d === NONE || /\.pc3$/i.test(d); const o = was(S.dev) !== was(dev); S.dev = dev;
    if (o) { if (!isWin(dev)) setMargins(S, S.fl & F.model && dev === NONE ? [5, 5, 5, 5] : [0, 0, 0, 0]); setPaper(S, paperKey(S.w, S.h) || 'CUSTOM', S.w, S.h); } // thôi dùng máy in: lề của nó không còn đúng
  }

  /** Thiết lập hiện có của layout L (null: mô hình), đầy đủ; layout chưa đặt thì suy ra từ khổ giấy */
  function of(doc, L) {
    const q = L || doc.msPlot || {}, pf = q.pf == null ? 160 : q.pf & KEEP; let S = q.plot ? cp(q.plot) : null;
    if (!S) { const w = L ? L.w : 420, h = L ? L.h : 297; S = { n: '', dev: NONE, med: mediaOf(NONE, paperKey(w, h) || 'CUSTOM', w, h), w, h, m: L ? [0, 0, 0, 0] : [5, 5, 5, 5], rot: 0, u: 1, t: L ? 5 : 0, ox: 0, oy: 0, num: 1, den: 1, std: L ? 16 : 0, sf: 1, fl: F.std | F.vpFirst | (L ? 0 : F.model | F.center), sh: [0, 2, 300] }; }
    S.fl = (S.fl & ~KEEP) | pf; S.ctb = q.ctb || ''; return S;
  }
  /** 23 số của LY.sheetFromPlot */
  const ps23 = (S, B) => { const w = S.win || [0, 0, 0, 0], l = S.lim || [0, 0, 0, 0], x = B && G.bboxValid(B) ? [B.minx, B.miny, B.maxx, B.maxy] : [0, 0, 0, 0]; return [S.fl, ...S.m, S.ox, S.oy, S.u, S.t, ...w, S.num, S.den, ...l, ...x]; };
  function extents(doc, L) {
    if (L) { let b = G.bboxEmpty(); for (const e of L.ents) { const q = E.bbox(e, doc); if (q && G.bboxValid(q)) b = G.bboxUnion(b, q); } return b; }
    const s0 = doc.space, v0 = doc.vpId; doc.space = 'MODEL'; doc.vpId = null; try { return doc.extents(); } finally { doc.space = s0; doc.vpId = v0; }
  }
  /** Vùng in (đơn vị bản vẽ); null: cả tờ giấy của layout. vb: vùng đang thấy trên màn hình */
  function area(doc, L, S, vb) {
    if (S.t === 3) { const v = Views.find(doc, S.vw); if (v && !v.ps === !L && Views.flat(v)) return Views.frame(v); }
    const B = (a) => ({ minx: Math.min(a[0], a[2]), miny: Math.min(a[1], a[3]), maxx: Math.max(a[0], a[2]), maxy: Math.max(a[1], a[3]) });
    if (S.t === 4 && S.win) return B(S.win); if (S.t === 2 && S.lim && S.lim[2] > S.lim[0]) return B(S.lim); if (S.t === 5 && L) return null;
    if (S.t === 0 && vb && G.bboxValid(vb)) return vb; return extents(doc, L);
  }
  /** Tính lại tỉ lệ khi chọn "vừa khổ giấy" */
  function refit(S, box) {
    if (!isFit(S) || !box) return; const d = dims(S), M = margins(S), bw = Math.max(box.maxx - box.minx, 1e-9), bh = Math.max(box.maxy - box.miny, 1e-9); const s = Math.min((d.w - M[0] - M[2]) / bw, (d.h - M[1] - M[3]) / bh);
    if (s > 0 && isFinite(s)) { S.num = 1; S.den = (S.u === 0 ? 25.4 : 1) / s; S.sf = 1 / S.den; }
  }
  /** Tờ giấy của layout theo S: { minx, miny, maxx, maxy, k } trong toạ độ layout */
  function sheet(doc, L, S) { const d = dims(S), r = LY.sheetFromPlot(Views.win(doc, ps23(S, extents(doc, L)), S.vw), d.w, d.h, S.rot, null) || {}; return Object.assign(LY.sheet({ w: d.w, h: d.h, sx: r.sx, sy: r.sy, pk: r.pk }), { at: r }); }

  /** Ghi S vào layout (L) hoặc mô hình (null). Khung tên của CADIQQ co theo khổ mới */
  function put(doc, L, S0, vb) {
    const S = cp(S0); if (S.t !== 5 || !L) refit(S, area(doc, L, S, vb));
    if (L && S.t === 5 && isFit(S)) setScale(S, 1, 1); // in theo layout: AutoCAD không cho "vừa khổ giấy"
    S.fl = L ? S.fl & ~F.model : S.fl | F.model; const pf = S.fl & KEEP, plot = strip(S), o = L || (doc.msPlot = Object.assign({}, doc.msPlot));
    if (S.ctb) o.ctb = S.ctb; else delete o.ctb; if (pf !== 160) o.pf = pf; else delete o.pf; o.plot = plot; if (!L) return;
    const d = dims(S), tb = L.ents.some((e) => e.type === 'tblock'), ut = !tb && LY.userTB.find(L), snap = LY.snapLayout(L), same = Math.abs(L.w - d.w) < 1e-6 && Math.abs(L.h - d.h) < 1e-6;
    L.w = d.w; L.h = d.h; L.orient = d.w >= d.h ? 'L' : 'P'; const key = paperKey(d.w, d.h); L.paper = LY.PAPERS[key] ? key : key || 'CUSTOM';
    if (!same && tb) { for (const e of L.ents) if (e.type === 'tblock') { e.w = d.w; e.h = d.h; e.p = { x: 0, y: 0 }; } LY.fitToSheet(L, snap); }
    else if (!same && ut) LY.userTB.place(doc, L, ut.name);
    const at = sheet(doc, L, S).at; for (const k of ['sx', 'sy', 'pk']) if (at[k] != null && at[k] !== (k === 'pk' ? 1 : 0)) L[k] = at[k]; else delete L[k];
  }
  /** Khổ giấy của layout vừa đổi ở nơi khác (hộp thoại khung tên, lệnh): khổ trong thiết lập in đi theo */
  function follow(L) {
    const S = L.plot; if (!S) return; const d = dims(S); if (Math.abs(d.w - L.w) < 0.01 && Math.abs(d.h - L.h) < 0.01) return;
    const f = S.rot > 1; S.w = L.w; S.h = L.h; S.rot = 0; setPaper(S, paperKey(L.w, L.h) || 'CUSTOM', L.w, L.h); setOrient(S, L.w >= L.h ? 'L' : 'P', f); S.m = [0, 0, 0, 0]; S.n = '';
    if (L.sx || L.sy || (L.pk && L.pk !== 1)) return; S.t = 5; S.ox = S.oy = 0; S.fl &= ~F.center; setScale(S, 1, 1); delete S.win; // giấy ở gốc toạ độ: in theo layout 1:1
  }

  /* ---------- Thiết lập có tên ---------- */
  const named = (doc, model) => (doc.pageSetups || []).filter((S) => !!(S.fl & F.model) === !!model);
  const find = (doc, n, model) => named(doc, model).find((S) => S.n.toUpperCase() === String(n).toUpperCase()) || null;
  const users = (doc, n, model) => (model ? [doc.msPlot].filter(Boolean) : doc.layouts).filter((o) => o.plot && o.plot.n && o.plot.n.toUpperCase() === String(n).toUpperCase());
  /** Lưu / thay thiết lập có tên; layout đang dùng tên đó đổi theo */
  function save(doc, S0, vb) {
    const S = cp(S0), model = !!(S.fl & F.model), L = (doc.pageSetups || []).slice(), i = L.findIndex((q) => !!(q.fl & F.model) === model && q.n.toUpperCase() === S.n.toUpperCase());
    if (i >= 0) L[i] = S; else L.push(S); doc.pageSetups = L; const us = users(doc, S.n, model); for (const o of us) put(doc, model ? null : o, S, vb); return us.length;
  }
  function remove(doc, n, model) { const S = find(doc, n, model); if (!S) return false; doc.pageSetups = doc.pageSetups.filter((q) => q !== S); if (!doc.pageSetups.length) delete doc.pageSetups; for (const o of users(doc, n, model)) o.plot.n = ''; return true; }
  function rename(doc, n, to, model) { const S = find(doc, n, model); if (!S || !to || (find(doc, to, model) && to.toUpperCase() !== n.toUpperCase())) return false; const us = users(doc, n, model); doc.pageSetups = doc.pageSetups.map((q) => (q === S ? Object.assign(cp(S), { n: to }) : q)); for (const o of us) o.plot.n = to; return true; }
  /** Áp dụng thiết lập có tên cho layout / mô hình */
  function assign(doc, L, n, vb) { const S = find(doc, n, !L); if (!S) return false; put(doc, L, S, vb); return true; }

  /* ---------- Sang thiết lập của hộp thoại in ---------- */
  const printerOf = (dev) => (dev === NONE || !dev || /Default Windows System Printer\.pc3$/i.test(dev) ? '' : /\.pc3$/i.test(dev) ? (/pdf/i.test(dev) ? '#PDF' : '') : dev);
  const deviceOf = (pr) => (pr === '#PDF' ? PDF : pr || NONE);
  const AREA = ['display', 'extents', 'limits', 'view', 'window', 'layout'];
  /** S → cfg của App.plotPage */
  function toCfg(doc, L, S) {
    const d = dims(S), o = atCorner(S) ? { x: 0, y: 0 } : offset(S), c = { printer: printerOf(S.dev), n: S.n || '', area: AREA[S.t] || 'extents', pw: d.w, ph: d.h, paper: L ? 'layout' : LY.PAPERS[paperKey(d.w, d.h)] ? paperKey(d.w, d.h) : 'setup', orient: orient(S), flip: S.rot > 1, m: margins(S), ox: o.x, oy: o.y, center: !!(S.fl & F.center), scale: isFit(S) ? 'fit' : String(ratio(S)), ctb: S.ctb || '', pf: S.fl & KEEP, noTr: S.tr === 0 };
    if (S.t === 4 && S.win) c.win = area(doc, L, S); if (S.t === 3) { if (Views.find(doc, S.vw)) c.view = S.vw; else c.area = L ? 'layout' : 'extents'; } if (S.t === 2) c.lim = area(doc, L, S); if (c.area === 'layout' && !L) c.area = 'extents'; if (c.area === 'window' && !c.win) c.area = L ? 'layout' : 'extents';
    if (!isFit(S)) { const q = LY.SCALES.find((s) => Math.abs(s / ratio(S) - 1) < 1e-9); if (q) c.scale = LY.scaleLabel(q); }
    return c;
  }
  /** cfg của hộp thoại in → S (để "Lưu vào layout", "Thêm thiết lập") */
  function fromCfg(doc, L, c, vb) {
    const S = of(doc, L); S.n = c.n || ''; setDevice(S, deviceOf(c.printer));
    if (!(L && c.paper === 'layout') && c.paper !== 'setup' && LY.PAPERS[c.paper]) { const d = dims(S), p = LY.PAPERS[c.paper]; if (Math.abs(Math.max(d.w, d.h) - p[0]) > 2 || Math.abs(Math.min(d.w, d.h) - p[1]) > 2) setPaper(S, c.paper); }
    setOrient(S, L && c.paper === 'layout' ? orient(S) : c.orient, c.flip); S.t = Math.max(0, AREA.indexOf(c.area)); if (S.t === 3) S.vw = c.view || ''; else delete S.vw; if (c.win) S.win = [c.win.minx, c.win.miny, c.win.maxx, c.win.maxy]; if (!L || S.t !== 5) { S.fl = c.center !== false ? S.fl | F.center : S.fl & ~F.center; setOffset(S, nz(+c.ox), nz(+c.oy)); }
    if (c.scale === 'fit' || !LY.parseScale(c.scale)) { S.std = 0; S.fl |= F.std; } else { const r = LY.parseScale(c.scale); if (Math.abs(r / ratio(S) - 1) > 1e-9 || isFit(S)) { S.u = 1; if (r >= 1) setScale(S, r, 1); else setScale(S, 1, 1 / r); } }
    useCaps(S, c.rc); S.ctb = c.ctb || ''; S.fl = (S.fl & ~KEEP) | (c.pf & KEEP); if (c.noTr) S.tr = 0; else if (S.tr === 0) S.tr = 1; refit(S, area(doc, L, S, vb)); return S;
  }

  /* ---------- Ghi DXF (mã nhóm sau AcDbPlotSettings) ---------- */
  function codes(S, model) {
    const w = S.win || [0, 0, 0, 0], io = S.io || [0, 0], sh = S.sh || [0, 2, 300]; let fl = S.fl; if (model != null) fl = model ? fl | F.model : fl & ~F.model;
    return [[1, S.n || ''], [2, S.dev || NONE], [4, S.med || ''], [6, S.vw || ''], [40, S.m[0]], [41, S.m[1]], [42, S.m[2]], [43, S.m[3]], [44, S.w], [45, S.h], [46, S.ox], [47, S.oy], [48, w[0]], [49, w[1]], [140, w[2]], [141, w[3]], [142, S.num], [143, S.den],
      [70, fl], [72, S.u], [73, S.rot], [74, S.t], [7, S.ctb || ''], [75, S.std], [76, sh[0]], [77, sh[1]], [78, sh[2]], [147, S.sf], [148, io[0]], [149, io[1]]];
  }
  const label = (S) => { const d = dims(S), k = paperKey(S.w, S.h); return `${k ? k + ' — ' : ''}${G.fmt(d.w, 1)} × ${G.fmt(d.h, 1)} mm`; };

  /** Thiết lập trang có tên trong dữ liệu một tệp DWG / DXF */
  function readNamed(u8) { const u = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8), dwg = u[0] === 65 && u[1] === 67 && u[2] > 47 && u[2] < 58, r = dwg ? CAD.DWG.parse(u) : CAD.DXF.parse(u); return r.layoutObjs.filter((x) => x.tab === -1).map(from).filter((S) => S && S.n && S.w > 0 && S.h > 0); }

  CAD.PageSetup = { F, KEEP, EXTRA, STD, NONE, PDF, papers, from, blank, strip, dims, margins, realM, isWin, atCorner, setMargins, useCaps, offset, setOffset, isFit, ratio, setScale, orient, setOrient, setPaper, setDevice, paperKey, mediaOf, of, area, refit, sheet, put, follow, named, find, users, save, remove, rename, assign, printerOf, deviceOf, toCfg, fromCfg, codes, label, readNamed, okName: (n) => !!n && !/[<>\/\\":;?*|,=\x60]/.test(n), copy: cp };
})(globalThis.CAD = globalThis.CAD || {});
