/* CADIQQ - Không gian giấy (Layout): khổ giấy ISO 216, khung nhìn tỉ lệ (viewport), khung bản vẽ & khung tên */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;

  /** Khổ giấy (mm, đặt ngang) */
  const PAPERS = { A0: [1189, 841], A1: [841, 594], A2: [594, 420], A3: [420, 297], A4: [297, 210] };
  /** Tỉ lệ chuẩn (giấy : mô hình) */
  const SCALES = [10, 5, 2, 1, 1 / 2, 1 / 2.5, 1 / 5, 1 / 10, 1 / 15, 1 / 20, 1 / 25, 1 / 30, 1 / 40, 1 / 50, 1 / 75, 1 / 100, 1 / 150, 1 / 200, 1 / 250, 1 / 300, 1 / 500, 1 / 1000, 1 / 2000, 1 / 5000];
  const scaleLabel = (s) => { if (!(s > 0)) return '?'; return s >= 1 ? `${+(+s).toFixed(4)}:1` : `1:${+(1 / s).toFixed(4)}`; };
  const parseScale = (str) => {
    const t = String(str).trim(); let m;
    if ((m = /^([\d.]+)\s*[:/]\s*([\d.]+)$/.exec(t))) { const a = +m[1], b = +m[2]; return a > 0 && b > 0 ? a / b : null; }
    if ((m = /^([\d.]+)\s*x$/i.exec(t))) return +m[1] > 0 ? +m[1] : null;
    const v = parseFloat(t); return v > 0 ? v : null;
  };
  /** Tỉ lệ chuẩn lớn nhất để khung mô hình b vừa vào w×h */
  const fitScale = (b, w, h) => {
    if (!G.bboxValid(b)) return 1;
    const need = Math.min(w / Math.max(b.maxx - b.minx, 1e-9), h / Math.max(b.maxy - b.miny, 1e-9)) * 0.92;
    return SCALES.find((s) => s <= need + 1e-12) || need;
  };

  /* ================== Khung tên ================== */
  const FIELDS = {
    title: 'Tên bản vẽ', number: 'Số / ký hiệu bản vẽ', company: 'Đơn vị', scale: 'Tỉ lệ (trống = tự động)', sheet: 'Tờ (trống = tự động)',
    material: 'Vật liệu', qty: 'Số lượng', mass: 'Khối lượng', owner: 'Chủ đầu tư', project: 'Công trình', item: 'Hạng mục',
    lead: 'Chủ trì', designer: 'Thiết kế', drawer: 'Người vẽ', checker: 'Kiểm tra', approver: 'Duyệt', date: 'Ngày',
  };
  const sign = (rows) => {
    const c = [{ r: [0, 40, 18, 50] }, { r: [18, 40, 45, 50], t: 'Họ và tên' }, { r: [45, 40, 58, 50], t: 'Chữ ký' }, { r: [58, 40, 70, 50], t: 'Ngày' }];
    rows.forEach(([lbl, key], i) => {
      const y = 30 - i * 10;
      c.push({ r: [0, y, 18, y + 10], t: lbl, th: 2.2 }, { r: [18, y, 45, y + 10], k: key }, { r: [45, y, 58, y + 10] }, { r: [58, y, 70, y + 10], k: i === 0 ? 'date' : null, vh: 2.2 });
    });
    return c;
  };
  const STYLES = {
    CK: {
      n: 'Cơ khí (TCVN 7285 / ISO 7200)', w: 180, h: 50, ml: 25, mo: 10,
      cells: [...sign([['Thiết kế', 'designer'], ['Người vẽ', 'drawer'], ['Kiểm tra', 'checker'], ['Duyệt', 'approver']]),
        { r: [70, 22, 140, 50], k: 'title', vh: 5 }, { r: [70, 11, 140, 22], lb: 'Vật liệu', k: 'material' }, { r: [70, 0, 140, 11], k: 'company', vh: 3.5 },
        { r: [140, 40, 160, 50], lb: 'Số lượng', k: 'qty' }, { r: [160, 40, 180, 50], lb: 'Khối lượng', k: 'mass' },
        { r: [140, 30, 160, 40], lb: 'Tỉ lệ', k: 'scale' }, { r: [160, 30, 180, 40], lb: 'Tờ', k: 'sheet' },
        { r: [140, 0, 180, 30], lb: 'Số bản vẽ', k: 'number', vh: 5 }],
    },
    XD: {
      n: 'Xây dựng / Điện (TCVN 5571)', w: 180, h: 50, ml: 25, mo: 10,
      cells: [...sign([['Chủ trì', 'lead'], ['Thiết kế', 'designer'], ['Vẽ', 'drawer'], ['Kiểm tra', 'checker']]),
        { r: [70, 40, 140, 50], lb: 'Chủ đầu tư', k: 'owner' }, { r: [70, 30, 140, 40], lb: 'Công trình', k: 'project' },
        { r: [70, 20, 140, 30], lb: 'Hạng mục', k: 'item' }, { r: [70, 0, 140, 20], k: 'title', vh: 4.5 },
        { r: [140, 30, 180, 50], k: 'company', vh: 3 }, { r: [140, 20, 160, 30], lb: 'Tỉ lệ', k: 'scale' }, { r: [160, 20, 180, 30], lb: 'Tờ', k: 'sheet' },
        { r: [140, 0, 180, 20], lb: 'Ký hiệu bản vẽ', k: 'number', vh: 4.5 }],
    },
  };

  /* Khung tên dọc bên phải (xây dựng): dải cao bằng cả khung, rộng 60 mm ở A3/A4, nở theo khổ lớn.
     top: toạ độ y tính từ mép trên xuống; bot: tính từ mép dưới lên; ô "Ghi chú" giãn ở giữa. */
  const VSIGN = [['Chủ trì', 'lead'], ['Thiết kế', 'designer'], ['Vẽ', 'drawer'], ['Kiểm tra', 'checker']];
  STYLES.XDD = {
    n: 'Xây dựng — khung tên dọc bên phải (TCVN 5571)', vert: true, w: 60, ml: 25, mo: 10,
    top: [{ r: [0, 0, 60, 22], lb: 'Đơn vị thiết kế', k: 'company', vh: 3 }, { r: [0, 22, 60, 32], lb: 'Chủ đầu tư', k: 'owner', vh: 2.5 },
      { r: [0, 32, 60, 42], lb: 'Công trình', k: 'project', vh: 2.5 }, { r: [0, 42, 60, 52], lb: 'Hạng mục', k: 'item', vh: 2.5 },
      { r: [0, 52, 16, 58] }, { r: [16, 52, 44, 58], t: 'Họ và tên', th: 1.8 }, { r: [44, 52, 60, 58], t: 'Chữ ký', th: 1.8 },
      ...VSIGN.flatMap(([t, k], i) => { const y = 58 + i * 8; return [{ r: [0, y, 16, y + 8], t, th: 2 }, { r: [16, y, 44, y + 8], k, vh: 2.2 }, { r: [44, y, 60, y + 8] }]; })],
    topH: 90, botH: 62, mid: { lb: 'Ghi chú' },
    bot: [{ r: [0, 32, 60, 62], lb: 'Tên bản vẽ', k: 'title', vh: 4 }, { r: [0, 24, 60, 32], lb: 'Ngày', k: 'date', vh: 2.2 },
      { r: [0, 14, 30, 24], lb: 'Tỉ lệ', k: 'scale', vh: 3 }, { r: [30, 14, 60, 24], lb: 'Tờ', k: 'sheet', vh: 3 },
      { r: [0, 0, 60, 14], lb: 'Ký hiệu bản vẽ', k: 'number', vh: 4.5 }],
  };
  STYLES.XDD.cells = [...STYLES.XDD.top, ...STYLES.XDD.bot]; // để liệt kê trường nhập

  const layoutOf = (doc, e) => (doc && doc.layouts ? doc.layouts.find((L) => L.ents.includes(e)) : null);
  /** Giá trị hiển thị của trường (tỉ lệ / số tờ tự động) */
  function fieldValue(e, k, doc) {
    const v = (e.f || {})[k];
    if (v != null && String(v).trim() !== '') return String(v);
    const L = layoutOf(doc, e);
    if (k === 'scale' && L) { const vs = [...new Set(L.ents.filter((x) => x.type === 'vport').map((x) => scaleLabel(x.scale)))]; return vs.join(', '); }
    if (k === 'sheet' && L) return `${doc.layouts.indexOf(L) + 1}/${doc.layouts.length}`;
    return '';
  }
  /** Khung trong (vùng vẽ) của khung tên */
  const innerFrame = (e) => ({ minx: e.p.x + (e.ml ?? 25), miny: e.p.y + (e.mo ?? 10), maxx: e.p.x + e.w - (e.mo ?? 10), maxy: e.p.y + e.h - (e.mo ?? 10) });

  /** Vùng khung tên trên giấy {x, y, w, h, k, cells}: góc dưới phải, hoặc dải dọc bên phải (k = hệ số phóng theo khổ) */
  // giữ JS: vài chục phép tính cho một khung tên, tờ giấy, khung nhìn
  function tbArea(e) {
    const st = STYLES[e.style] || STYLES.CK; const f = innerFrame(e);
    if (!st.vert) return { x: f.maxx - st.w, y: f.miny, w: st.w, h: st.h, k: 1, cells: st.cells };
    const H = f.maxy - f.miny; const k = Math.min(Math.max(H / 277, 1), 2); const w = st.w * k;
    const cells = [];
    for (const c of st.top) { const [x1, y1, x2, y2] = c.r; cells.push(Object.assign({}, c, { r: [x1 * k, H - y2 * k, x2 * k, H - y1 * k] })); }
    for (const c of st.bot) cells.push(Object.assign({}, c, { r: c.r.map((v) => v * k) }));
    if (H - (st.topH + st.botH) * k > 2) cells.push(Object.assign({ r: [0, st.botH * k, w, H - st.topH * k] }, st.mid));
    return { x: f.maxx - w, y: f.miny, w, h: H, k, cells };
  }

  /** Hình học khung bản vẽ + khung tên: {lines:[[a,b,thick]], arcs:[], arrows:[], texts:[]} */
  // giữ JS: vài chục phép tính cho một khung tên, tờ giấy, khung nhìn
  function tblockGeom(e, doc) {
    const st = STYLES[e.style] || STYLES.CK; const g = { lines: [], arcs: [], arrows: [], texts: [] };
    const f = innerFrame(e); const seen = new Set();
    const L = (a, b, thick) => {
      const k = [a.x, a.y, b.x, b.y].map((v) => v.toFixed(4)).join(); const k2 = [b.x, b.y, a.x, a.y].map((v) => v.toFixed(4)).join();
      if (seen.has(k) || seen.has(k2)) return; seen.add(k); const l = [a, b]; l.thick = !!thick; g.lines.push(l);
    };
    const rect = (x1, y1, x2, y2, thick) => { L({ x: x1, y: y1 }, { x: x2, y: y1 }, thick); L({ x: x2, y: y1 }, { x: x2, y: y2 }, thick); L({ x: x2, y: y2 }, { x: x1, y: y2 }, thick); L({ x: x1, y: y2 }, { x: x1, y: y1 }, thick); };
    rect(f.minx, f.miny, f.maxx, f.maxy, true);
    // Dấu tâm (ISO 5457): ở giữa 4 cạnh
    const cx = e.p.x + e.w / 2, cy = e.p.y + e.h / 2, mk = 5;
    L({ x: cx, y: e.p.y + Math.max(0, (e.mo ?? 10) - mk) }, { x: cx, y: f.miny }); L({ x: cx, y: f.maxy }, { x: cx, y: e.p.y + e.h - Math.max(0, (e.mo ?? 10) - mk) });
    L({ x: e.p.x + Math.max(0, (e.ml ?? 25) - mk), y: cy }, { x: f.minx, y: cy }); L({ x: f.maxx, y: cy }, { x: e.p.x + e.w - Math.max(0, (e.mo ?? 10) - mk), y: cy });
    // Khung tên ở góc dưới phải (hoặc dải dọc bên phải)
    const A = tbArea(e); const ox = A.x, oy = A.y, kk = A.k;
    const fit = (s, h, wmax) => { const w = CAD.textW ? CAD.textW({}, s, h) : CAD.measureText(s, h); return w > wmax && w > 0 ? Math.max(h * wmax / w, 1) : h; };
    for (const c of A.cells) {
      const [x1, y1, x2, y2] = c.r; const thickBox = false;
      rect(ox + x1, oy + y1, ox + x2, oy + y2, thickBox);
      const W = x2 - x1, Hc = y2 - y1;
      if (c.t) g.texts.push({ p: { x: ox + (x1 + x2) / 2, y: oy + (y1 + y2) / 2 }, rot: 0, s: c.t, h: fit(c.t, (c.th || 2) * kk, W - 2), ha: 1, va: 2 });
      if (c.lb) g.texts.push({ p: { x: ox + x1 + kk, y: oy + y2 - kk }, rot: 0, s: c.lb, h: 1.8 * kk, ha: 0, va: 3 });
      if (c.k) {
        const v = fieldValue(e, c.k, doc); if (!v) continue;
        const vh = (c.vh || 3) * kk; const yc = c.lb ? (y1 + y2 - 2.6 * kk) / 2 : (y1 + y2) / 2;
        const h = Math.min(fit(v, vh, W - 2), (c.lb ? Hc - 3 * kk : Hc - 2) * 0.8);
        g.texts.push({ p: { x: ox + (x1 + x2) / 2, y: oy + yc }, rot: 0, s: v, h, ha: 1, va: 2 });
      }
    }
    rect(ox, oy, ox + A.w, oy + A.h, true);
    return g;
  }

  /* ================== Khung nhìn (viewport) ================== */
  /** Góc xoay hình trong khung nhìn (VIEWTWIST, radian; hình mô hình quay ngược chiều kim đồng hồ trên giấy) */
  const twistOf = (v) => (v && v.twist ? v.twist : 0);
  /** Cửa sổ mô hình mà khung nhìn hiển thị (khung bao, đã tính góc xoay) */
  const vportWindow = (v) => {
    if (!twistOf(v)) return { minx: v.vc.x - v.w / 2 / v.scale, maxx: v.vc.x + v.w / 2 / v.scale, miny: v.vc.y - v.h / 2 / v.scale, maxy: v.vc.y + v.h / 2 / v.scale };
    let b = G.bboxEmpty(); for (const q of vportCorners(v)) { const m = paperToModel(v, q); b = G.bboxUnion(b, { minx: m.x, miny: m.y, maxx: m.x, maxy: m.y }); } return b;
  };
  /** Đường cắt đa giác hợp lệ của khung nhìn (toạ độ giấy) hoặc null */
  const vportClip = (v) => (v && Array.isArray(v.clip) && v.clip.length >= 3 ? v.clip : null);
  /** Đặt đường cắt đa giác: khung bao (p, w, h) theo đa giác; bỏ chỗ khuyết chữ L */
  function setClip(v, pts) {
    if (!pts || pts.length < 3) { delete v.clip; return v; }
    let b = G.bboxEmpty(); for (const q of pts) b = G.bboxUnion(b, { minx: q.x, miny: q.y, maxx: q.x, maxy: q.y });
    const np = { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }; v.vc = paperToModel(v, np); // hình giữ nguyên chỗ trên giấy
    v.clip = pts.map((q) => ({ x: q.x, y: q.y })); v.p = np; v.w = b.maxx - b.minx; v.h = b.maxy - b.miny; delete v.cut; return v;
  }
  const vportCorners = (v) => [{ x: v.p.x - v.w / 2, y: v.p.y - v.h / 2 }, { x: v.p.x + v.w / 2, y: v.p.y - v.h / 2 }, { x: v.p.x + v.w / 2, y: v.p.y + v.h / 2 }, { x: v.p.x - v.w / 2, y: v.p.y + v.h / 2 }];
  /** Chỗ khuyết góc dưới phải (nhường khung tên): v.cut = {w, h}. Trả về cỡ hợp lệ hoặc null */
  const vportCut = (v) => (v.cut && v.cut.w > 0 && v.cut.h > 0 && v.cut.w < v.w && v.cut.h < v.h ? v.cut : null);
  /** Đường bao khung nhìn: chữ nhật, hoặc hình chữ L khi có chỗ khuyết */
  function vportOutline(v) {
    const cl = vportClip(v); if (cl) return cl;
    const c = vportCorners(v); const k = vportCut(v); if (!k) return c;
    const x0 = v.p.x - v.w / 2, y0 = v.p.y - v.h / 2, x1 = v.p.x + v.w / 2, y1 = v.p.y + v.h / 2;
    return [{ x: x0, y: y0 }, { x: x1 - k.w, y: y0 }, { x: x1 - k.w, y: y0 + k.h }, { x: x1, y: y0 + k.h }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  }
  /** Điểm giấy q nằm trong vùng hiển thị của khung nhìn (lề trong tol)? */
  // giữ JS: vài chục phép tính cho một khung tên, tờ giấy, khung nhìn
  function inVport(v, q, tol = 0) {
    const cl = vportClip(v);
    if (cl) { // đa giác: chẵn-lẻ, cách cạnh hơn tol
      let ins = false; for (let i = 0, j = cl.length - 1; i < cl.length; j = i++) { const a = cl[i], b = cl[j]; if ((a.y > q.y) !== (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x) ins = !ins; }
      if (!ins) return false; if (tol > 0) for (let i = 0; i < cl.length; i++) if (G.distToSeg(q, cl[i], cl[(i + 1) % cl.length]) < tol) return false;
      return true;
    }
    const x0 = v.p.x - v.w / 2, y0 = v.p.y - v.h / 2, x1 = v.p.x + v.w / 2, y1 = v.p.y + v.h / 2;
    if (!(q.x > x0 + tol && q.x < x1 - tol && q.y > y0 + tol && q.y < y1 - tol)) return false;
    const k = vportCut(v); return !(k && q.x > x1 - k.w - tol && q.y < y0 + k.h + tol);
  }
  /** Tạo đường cắt (path) của khung nhìn trên ngữ cảnh canvas */
  function vportPath(c, v) { const o = vportOutline(v); c.moveTo(o[0].x, o[0].y); for (let i = 1; i < o.length; i++) c.lineTo(o[i].x, o[i].y); c.closePath(); }
  /** Đường bao khung nhìn trong toạ độ mô hình (cắt hình khi đang sửa trong khung nhìn) */
  function vportModelPath(c, v) { const o = vportOutline(v).map((q) => paperToModel(v, q)); c.moveTo(o[0].x, o[0].y); for (let i = 1; i < o.length; i++) c.lineTo(o[i].x, o[i].y); c.closePath(); }
  /** Ma trận canvas/SVG mô hình → giấy của khung nhìn [a, b, c, d, e, f] */
  function vportMatrix(v) {
    const s = v.scale, t = twistOf(v), co = Math.cos(t) * s, si = Math.sin(t) * s;
    return [co, si, -si, co, v.p.x - (co * v.vc.x - si * v.vc.y), v.p.y - (si * v.vc.x + co * v.vc.y)];
  }
  /** Căn toàn bản vẽ vào khung nhìn v (khung chữ L: căn vào phần trên chỗ khuyết, hình không lấn khung tên) */
  function fitVport(doc, v) {
    const b = { minx: v.p.x - v.w / 2, miny: v.p.y - v.h / 2, maxx: v.p.x + v.w / 2, maxy: v.p.y + v.h / 2 };
    const k = vportCut(v); if (k) b.miny += k.h;
    const nv = makeVport(doc, b); // tâm mô hình ứng với tâm giấy v.p (khác tâm vùng căn nv.p khi có chỗ khuyết)
    return { scale: nv.scale, vc: paperToModel(nv, v.p) };
  }
  /** Khung nhìn phủ cả vùng vẽ của khung tên tb, chừa góc khung tên (lề a mm) */
  function fullVportRect(tb, a = 5) {
    const A = tbArea(tb); const fr = innerFrame(tb);
    const r = { minx: fr.minx + a, miny: fr.miny + a, maxx: fr.maxx - a, maxy: fr.maxy - a };
    if ((STYLES[tb.style] || {}).vert) { r.maxx = A.x - a; return { r, cut: null }; } // dải dọc: khung nhìn chữ nhật bên trái
    return { r, cut: { w: A.w + a, h: A.h } };
  }
  /** Đổi điểm mô hình → giấy qua khung nhìn */
  function modelToPaper(v, q) {
    const dx = (q.x - v.vc.x) * v.scale, dy = (q.y - v.vc.y) * v.scale; const t = twistOf(v);
    if (!t) return { x: v.p.x + dx, y: v.p.y + dy };
    const c = Math.cos(t), s = Math.sin(t); return { x: v.p.x + c * dx - s * dy, y: v.p.y + s * dx + c * dy };
  }
  function paperToModel(v, q) {
    const dx = (q.x - v.p.x) / v.scale, dy = (q.y - v.p.y) / v.scale; const t = twistOf(v);
    if (!t) return { x: v.vc.x + dx, y: v.vc.y + dy };
    const c = Math.cos(t), s = Math.sin(t); return { x: v.vc.x + c * dx + s * dy, y: v.vc.y - s * dx + c * dy };
  }
  /** Đa giác / đường tròn / elip / spline kín → đỉnh đường cắt khung nhìn (toạ độ giấy) */
  function clipFromEntity(e, doc) {
    if (!e) return null;
    if (e.type === 'pline' && e.closed && e.pts.length >= 3) { const t = E.tess(e, doc)[0]; return t && t.length >= 3 ? dedupe(t) : null; }
    if (e.type === 'circle' || (e.type === 'ellipse' && CAD.Curves && CAD.Curves.eFull(e)) || (e.type === 'spline' && CAD.Curves && CAD.Curves.sClosedGeom(e))) { const t = E.tess(e, doc)[0]; return t && t.length >= 3 ? dedupe(t) : null; }
    return null;
  }
  const dedupe = (t) => { const o = []; for (const q of t) if (!o.length || G.dist(o[o.length - 1], q) > 1e-9) o.push({ x: q.x, y: q.y }); if (o.length > 1 && G.dist(o[0], o[o.length - 1]) <= 1e-9) o.pop(); return o; };
  /** Tạo khung nhìn trong khung chữ nhật giấy r, tự căn bản vẽ */
  function makeVport(doc, r, scale) {
    const w = r.maxx - r.minx, h = r.maxy - r.miny; const mb = doc.modelExtents();
    const s = scale || fitScale(mb, w, h);
    const vc = G.bboxValid(mb) ? { x: (mb.minx + mb.maxx) / 2, y: (mb.miny + mb.maxy) / 2 } : { x: w / 2 / s, y: h / 2 / s };
    return { type: 'vport', p: { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 }, w, h, vc, scale: s, locked: false, ...(CAD.UCS ? CAD.UCS.forVport(doc) : {}) };
  }

  /** Tạo layout mới (khổ giấy + khung tên + 1 khung nhìn) */
  function newLayout(doc, name, o = {}) {
    const paper = PAPERS[o.paper] ? o.paper : 'A3'; const port = o.orient === 'P';
    let [w, h] = PAPERS[paper]; if (port) [w, h] = [h, w];
    const L = { name, paper, orient: port ? 'P' : 'L', w, h, ents: [] }; if (CAD.Layout.defCtb) L.ctb = CAD.Layout.defCtb;
    doc.layouts.push(L);
    if (o.titleBlock !== false) {
      const sty = STYLES[o.style] ? o.style : 'CK';
      const tb = { type: 'tblock', p: { x: 0, y: 0 }, w, h, style: sty, ml: STYLES[sty].ml, mo: STYLES[sty].mo, f: Object.assign({ title: o.title || '', company: '', date: new Date().toLocaleDateString('vi-VN') }, o.fields || {}) };
      // khung nhìn phủ cả vùng vẽ, khuyết góc khung tên (như AutoCAD: vùng bên trái khung tên vẫn vẽ được)
      const { r, cut } = fullVportRect(tb);
      const vp = makeVport(doc, r, o.scale); if (cut) vp.cut = cut;
      if (!o.scale) Object.assign(vp, fitVport(doc, vp)); else vp.vc = paperToModel(makeVport(doc, { minx: r.minx, miny: r.miny + (cut ? cut.h : 0), maxx: r.maxx, maxy: r.maxy }, o.scale), vp.p);
      for (const e of [vp, tb]) { e.id = doc.nextId++; e.layer = e.layer || '0'; e.color = 'BYLAYER'; e.lt = 'BYLAYER'; e.lw = -1; L.ents.push(e); }
    }
    return L;
  }
  /** Ảnh chụp bố cục trước khi đổi khổ / lề / kiểu khung tên (để khung nhìn đi theo) */
  function snapLayout(L) {
    const tb = L.ents.find((e) => e.type === 'tblock');
    const fr = tb ? innerFrame(tb) : { minx: 0, miny: 0, maxx: L.w, maxy: L.h };
    return { fr, w0: L.w, h0: L.h, tb: tb ? JSON.stringify([tb.style, tb.ml, tb.mo, tb.w, tb.h]) : '' };
  }
  /** Sau khi đổi khổ giấy: đưa khung nhìn vào trang mới.
   *  Một khung nhìn + khung tên → phủ vùng vẽ mới (như VPFULL), giữ tỉ lệ và tâm hình.
   *  Nhiều khung nhìn → co giãn vị trí, kích thước theo vùng vẽ mới, giữ tỉ lệ. */
  // giữ JS: vài chục phép tính cho một khung tên, tờ giấy, khung nhìn
  function fitToSheet(L, s) {
    const tb = L.ents.find((e) => e.type === 'tblock'); const now = snapLayout(L);
    if (now.tb === s.tb && L.w === s.w0 && L.h === s.h0) return;
    const vps = L.ents.filter((e) => e.type === 'vport'); if (!vps.length) return;
    if (vps.length === 1 && tb) {
      const v = vps[0]; const { r, cut } = fullVportRect(tb);
      const k0 = vportCut(v); const c = paperToModel(v, k0 ? { x: v.p.x, y: v.p.y + k0.h / 2 } : v.p); // tâm phần nhìn thấy cũ
      v.p = { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 }; v.w = r.maxx - r.minx; v.h = r.maxy - r.miny;
      if (cut) v.cut = cut; else delete v.cut;
      // tâm hình đặt vào giữa phần nhìn thấy (trên chỗ khuyết)
      const vis = cut ? { x: v.p.x, y: v.p.y + cut.h / 2 } : v.p;
      v.vc = { x: c.x - (vis.x - v.p.x) / v.scale, y: c.y - (vis.y - v.p.y) / v.scale };
      return;
    }
    const a = s.fr, b = now.fr; const sx = (b.maxx - b.minx) / (a.maxx - a.minx), sy = (b.maxy - b.miny) / (a.maxy - a.miny);
    for (const v of vps) {
      v.p = { x: b.minx + (v.p.x - a.minx) * sx, y: b.miny + (v.p.y - a.miny) * sy }; v.w *= sx; v.h *= sy;
      if (v.cut) v.cut = { w: v.cut.w * sx, h: v.cut.h * sy };
    }
  }
  /** Khung tờ giấy trong toạ độ layout {minx, miny, maxx, maxy, k}: mặc định (0,0)–(w,h);
   *  layout AutoCAD in theo cửa sổ / phạm vi / giới hạn thì giấy nằm quanh vùng in (sx, sy: góc dưới trái; pk: đơn vị layout mỗi mm giấy) */
  function sheet(L) { const k = L.pk > 0 ? L.pk : 1, x = +L.sx || 0, y = +L.sy || 0; return { minx: x, miny: y, maxx: x + L.w * k, maxy: y + L.h * k, k }; }
  /** Thiết lập in AutoCAD → vị trí tờ giấy như AutoCAD hiện trong layout; null: in theo layout (giấy ở gốc toạ độ).
   *  ps = [cờ 70, lề 40–43, gốc in 46/47, đơn vị 72, loại in 74, cửa sổ 48/49–140/141, tỉ lệ 142/143, giới hạn 10/20–11/21, phạm vi 14/24–15/25];
   *  W, H: khổ giấy theo hướng bản vẽ (mm); rot: xoay in 73; extB: khung bao các đối tượng (khi thiếu phạm vi) */
  // giữ JS: vài chục phép tính cho một khung tên, tờ giấy, khung nhìn
  function sheetFromPlot(ps, W, H, rot, extB) {
    if (!Array.isArray(ps) || ps.length < 23 || !(W > 0 && H > 0)) return null;
    const v = ps.map((x) => (typeof x === 'number' && isFinite(x) ? x : 0));
    const [fl, m40, m41, m42, m43, ox, oy, units, type, wx0, wy0, wx1, wy1, num, den, lx0, ly0, lx1, ly1, ex0, ey0, ex1, ey1] = v;
    const box = (a, b, c, d) => ({ minx: Math.min(a, c), miny: Math.min(b, d), maxx: Math.max(a, c), maxy: Math.max(b, d) });
    let k = num > 0 && den > 0 ? den / num : 1; if (units === 0) k /= 25.4; // 142 đơn vị giấy = 143 đơn vị bản vẽ (giấy theo inch: đổi ra mm)
    if (!(k > 0 && isFinite(k))) return null;
    const M = [m40, m41, m42, m43].map((x) => (x > 0 ? x : 0)); const r = ((Math.round(rot) % 4) + 4) % 4, dx = r & 1 ? oy : ox, dy = r & 1 ? ox : oy; // gốc in lưu theo khổ chưa xoay
    const [mL, mB, mR, mT] = r === 1 ? [M[3], M[0], M[1], M[2]] : r === 2 ? [M[2], M[3], M[0], M[1]] : r === 3 ? [M[1], M[2], M[3], M[0]] : M; // lề lưu theo khổ chưa xoay (xoay 1: cạnh dưới bản vẽ là cạnh trái tờ giấy, như bản in của AutoCAD)
    if (type === 5) return mL || mB || dx || dy || k !== 1 ? { sx: -(mL + dx) * k, sy: -(mB + dy) * k, pk: k } : null; // in theo layout: gốc toạ độ ở góc vùng in được
    let A = null;
    if (type === 4) A = box(wx0, wy0, wx1, wy1); // cửa sổ
    else if (type === 2) A = box(lx0, ly0, lx1, ly1); // giới hạn
    else if (type === 1) A = ex1 > ex0 && ey1 > ey0 ? box(ex0, ey0, ex1, ey1) : extB; // phạm vi
    if (!A || !(A.maxx - A.minx > 1e-9) || !(A.maxy - A.miny > 1e-9)) return null;
    let sx, sy;
    if (fl & 4) { const pw = W - mL - mR, ph = H - mB - mT; sx = (A.minx + A.maxx) / 2 - (mL + pw / 2) * k; sy = (A.miny + A.maxy) / 2 - (mB + ph / 2) * k; } // in canh giữa
    else { sx = A.minx - (mL + dx) * k; sy = A.miny - (mB + dy) * k; } // góc vùng in tại gốc in (46/47) tính từ góc vùng in được
    return isFinite(sx) && isFinite(sy) ? { sx, sy, pk: k } : null;
  }
  /** Đổi khổ giấy: co giãn khung tên theo khổ mới */
  function setPaper(L, paper, orient) {
    if (!PAPERS[paper]) return; const port = orient === 'P'; let [w, h] = PAPERS[paper]; if (port) [w, h] = [h, w];
    L.paper = paper; L.orient = port ? 'P' : 'L'; L.w = w; L.h = h;
    for (const e of L.ents) if (e.type === 'tblock') { e.w = w; e.h = h; e.p = { x: 0, y: 0 }; }
    if (CAD.PageSetup) CAD.PageSetup.follow(L);
  }

  /* ================== Gắn vào hệ thống đối tượng ================== */
  const geomOf = (e, doc) => (e.type === 'tblock' ? tblockGeom(e, doc) : null);
  const geomTess = (g) => {
    const out = g.lines.map((l) => l.slice());
    g.texts.forEach((t) => { const c = E.textCorners({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }); out.push([...c, c[0]]); });
    return out;
  };
  const base = Object.assign({}, E);
  const OWN = new Set(['vport', 'tblock']);
  E.tess = (e, doc) => { if (e.type === 'vport') { const c = vportOutline(e); return [[...c, c[0]]]; } if (e.type === 'tblock') return geomTess(tblockGeom(e, doc)); return base.tess(e, doc); };
  E.bbox = (e, doc) => {
    if (e.type === 'tblock') return { minx: e.p.x, miny: e.p.y, maxx: e.p.x + e.w, maxy: e.p.y + e.h };
    if (e.type === 'vport') return { minx: e.p.x - e.w / 2, miny: e.p.y - e.h / 2, maxx: e.p.x + e.w / 2, maxy: e.p.y + e.h / 2 };
    return base.bbox(e, doc);
  };
  E.prims = (e, doc) => (OWN.has(e.type) ? [] : base.prims(e, doc));
  E.hitDist = (e, p, doc) => {
    if (e.type === 'vport') { const c = vportOutline(e); let d = Infinity; for (let i = 0; i < c.length; i++) d = Math.min(d, G.distToSeg(p, c[i], c[(i + 1) % c.length])); return d; }
    if (e.type === 'tblock') {
      let d = Infinity; for (const l of tblockGeom(e, doc).lines) d = Math.min(d, G.distToSeg(p, l[0], l[1]));
      const A = tbArea(e); // bên trong khung tên = chọn được
      if (p.x >= A.x && p.x <= A.x + A.w && p.y >= A.y && p.y <= A.y + A.h) d = 0;
      return d;
    }
    return base.hitDist(e, p, doc);
  };
  E.snapPts = (e, doc) => {
    if (e.type === 'vport') { const c = vportOutline(e); return { end: c, mid: c.map((q, i) => G.mid(q, c[(i + 1) % c.length])), cen: [e.p], qua: [], node: [], ins: [] }; }
    if (e.type === 'tblock') { const f = innerFrame(e); return { end: [{ x: f.minx, y: f.miny }, { x: f.maxx, y: f.miny }, { x: f.maxx, y: f.maxy }, { x: f.minx, y: f.maxy }], mid: [], cen: [], qua: [], node: [], ins: [e.p] }; }
    return base.snapPts(e, doc);
  };
  E.grips = (e, doc) => (e.type === 'vport' ? [...(vportClip(e) || vportCorners(e)), e.p] : e.type === 'tblock' ? [e.p] : base.grips(e, doc));
  // giữ JS: sửa một khung nhìn, khung tên
  E.moveGrip = (e, i, p, doc) => {
    if (e.type === 'tblock') { e.p = G.copy(p); return e; }
    if (e.type !== 'vport') return base.moveGrip(e, i, p, doc);
    const cl = vportClip(e);
    if (cl) { // khung đa giác: kéo đỉnh (hình giữ nguyên chỗ trên giấy), grip cuối dời cả khung
      if (i === cl.length) { const dx = p.x - e.p.x, dy = p.y - e.p.y; e.clip = cl.map((q) => ({ x: q.x + dx, y: q.y + dy })); e.p = G.copy(p); return e; }
      const n = cl.map((q) => ({ x: q.x, y: q.y })); n[i] = { x: p.x, y: p.y }; return setClip(e, n);
    }
    if (i === 4) { e.p = G.copy(p); return e; }
    const c = vportCorners(e); const o = c[(i + 2) % 4];
    const w = Math.abs(p.x - o.x), h = Math.abs(p.y - o.y); if (w < 1e-6 || h < 1e-6) return e;
    const np = G.mid(o, p); e.vc = paperToModel(e, np); e.p = np; e.w = w; e.h = h; return e;
  };
  // giữ JS: sửa một khung nhìn, khung tên
  E.transform = (e, m) => {
    if (!OWN.has(e.type)) return base.transform(e, m);
    const k = Math.sqrt(Math.abs(CAD.M.det(m)));
    if (e.type === 'vport') {
      // xoay khung nhìn (ROTATE): khung thành đa giác, hình xoay theo (như VPROTATEASSOC = 1)
      const xv = CAD.M.vec(m, { x: 1, y: 0 }); const da = Math.atan2(xv.y, xv.x); const mir = CAD.M.det(m) < 0;
      if (Math.abs(da) > 1e-12 && !mir) {
        const ol = vportOutline(e).map((q) => CAD.M.apply(m, q)); const c0 = paperToModel(e, e.p);
        e.p = CAD.M.apply(m, e.p); e.scale *= k; e.vc = c0; e.twist = G.normAng(twistOf(e) + da); if (Math.abs(e.twist) < 1e-12 || Math.abs(e.twist - G.TAU) < 1e-12) delete e.twist;
        setClip(e, ol); return e;
      }
      const cl = vportClip(e);
      e.p = CAD.M.apply(m, e.p); e.w *= k; e.h *= k; if (e.cut) e.cut = { w: e.cut.w * k, h: e.cut.h * k };
      if (cl) e.clip = cl.map((q) => CAD.M.apply(m, q));
      return e;
    }
    const c = CAD.M.apply(m, { x: e.p.x + e.w / 2, y: e.p.y + e.h / 2 }); e.p = { x: c.x - e.w / 2, y: c.y - e.h / 2 }; return e;
  };
  E.explode = (e, doc) => {
    if (e.type === 'vport') return null;
    if (e.type !== 'tblock') return base.explode(e, doc);
    const g = tblockGeom(e, doc); const pr = { layer: e.layer, color: e.color, lt: e.lt, ...E.trp(e) };
    return [...g.lines.map((l) => Object.assign({ type: 'line', p1: l[0], p2: l[1], lw: l.thick ? 0.5 : 0.18 }, pr)),
      ...g.texts.map((t) => Object.assign({ type: 'text', p: t.p, rot: 0, text: t.s, h: t.h, ha: t.ha, va: t.va, lw: -1 }, pr))];
  };
  const polyArea = (o) => { let a = 0; for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; };
  const polyLen = (o) => { let s = 0; for (let i = 0; i < o.length; i++) s += G.dist(o[i], o[(i + 1) % o.length]); return s; };
  E.area = (e) => (e.type === 'vport' ? polyArea(vportOutline(e)) : e.type === 'tblock' ? e.w * e.h : base.area(e));
  E.length = (e) => (e.type === 'vport' ? polyLen(vportOutline(e)) : e.type === 'tblock' ? 0 : base.length(e));
  E.TYPE_NAMES.vport = 'Khung nhìn (viewport)'; E.TYPE_NAMES.tblock = 'Khung bản vẽ & khung tên';

  /* ================== In hàng loạt (PUBLISH) ================== */
  /** Một tài liệu HTML nhiều trang, mỗi trang đúng khổ giấy của layout (CSS @page có tên) — in ra một file PDF.
   *  pages: [{svg, w, h}] (mm); trang không có khổ (Model) in vừa A3 ngang. */
  function publishHTML(pages) {
    const css = ['html,body{margin:0;padding:0;background:#fff}', '.pg{overflow:hidden;break-after:page;page-break-after:always}', '.pg:last-child{break-after:auto;page-break-after:auto}', '.pg>svg{display:block;width:100%;height:100%}'];
    const body = pages.map((pg, i) => {
      const ok = pg.w > 0 && pg.h > 0; const w = ok ? pg.w : 420, h = ok ? pg.h : 297;
      const sz = `${+w.toFixed(3)}mm ${+h.toFixed(3)}mm`, dim = `width:${+w.toFixed(3)}mm;height:${+h.toFixed(3)}mm`;
      // một trang: @page thường (chắc chắn đúng khổ); nhiều trang (bản web): @page có tên cho từng trang
      css.push(pages.length === 1 ? `@page{size:${sz};margin:0}\n.pg${i}{${dim}}` : `@page p${i}{size:${sz};margin:0}\n.pg${i}{page:p${i};${dim}}`);
      const svg = ok ? pg.svg : String(pg.svg).replace(/width="[^"]+" height="[^"]+"/, 'width="100%" height="100%" preserveAspectRatio="xMidYMid meet"');
      return `<div class="pg pg${i}">${svg}</div>`;
    });
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>CADIQQ</title><style>${css.join('\n')}</style></head><body>${body.join('\n')}</body></html>`;
  }
  /** Tên file an toàn cho từng layout */
  const fileSafe = (s) => String(s).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+$/, '') || 'Layout';

  /* ---------- Mẫu khung tên riêng: khối khung lấy từ bản vẽ, lưu trên máy này (không ghi vào mã nguồn) ---------- */
  const UTB_KEY = 'cadiqq.tblocks';
  let utbMem = null;
  const utbAll = () => {
    if (utbMem) return utbMem; utbMem = {};
    try { const raw = typeof localStorage !== 'undefined' && localStorage.getItem(UTB_KEY); if (raw) utbMem = JSON.parse(raw) || {}; } catch (e) { /* hỏng: bỏ */ }
    return utbMem;
  };
  const utbSave = () => { try { if (typeof localStorage !== 'undefined') localStorage.setItem(UTB_KEY, JSON.stringify(utbMem)); return true; } catch (e) { return false; } };
  const noId = (x) => { const c = E.clone(x); delete c.id; return c; };
  /** Vùng vẽ của khung (toạ độ khối): khung trong = các đường ngang/dọc dài nhất; đáy = mép trên dải khung tên ở nửa dưới */
  // giữ JS: một lần cho mỗi lần bấm, đặt khung tên; đi theo thuộc tính, khối của bản vẽ
  function tbDrawArea(blk, box) {
    const bw = box.maxx - box.minx, bh = box.maxy - box.miny; const xs = [], ys = [];
    const seg = (a, b) => { if (Math.abs(a.y - b.y) < 1e-6 * bh + 1e-9 && Math.abs(a.x - b.x) >= 0.8 * bw) ys.push(a.y); else if (Math.abs(a.x - b.x) < 1e-6 * bw + 1e-9 && Math.abs(a.y - b.y) >= 0.5 * bh) xs.push(a.x); };
    for (const e of blk.ents) {
      if (e.type === 'line') seg(e.p1, e.p2);
      else if (e.type === 'pline' && e.pts) { const n = e.pts.length; for (let i = 0; i < n - (e.closed ? 0 : 1); i++) seg(e.pts[i], e.pts[(i + 1) % n]); }
    }
    const bx = blk.base || { x: 0, y: 0 }; const sh = (v, o) => v - o;
    if (xs.length < 2 || ys.length < 2) return null;
    const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
    // dải khung tên: đường ngang dài cao nhất nằm trong nửa dưới (bỏ cạnh đáy khung)
    const strip = ys.filter((y) => y > miny + 1e-6 * bh && y < miny + (maxy - miny) / 2); const bot = strip.length ? Math.max(...strip) : miny;
    if (maxx - minx < 0.3 * bw || maxy - bot < 0.3 * bh) return null;
    return { minx: sh(minx, bx.x), miny: sh(bot, bx.y), maxx: sh(maxx, bx.x), maxy: sh(maxy, bx.y) };
  }
  const userTB = {
    list() { return Object.keys(utbAll()).sort((a, b) => a.localeCompare(b)); },
    get(n) { return Object.prototype.hasOwnProperty.call(utbAll(), n) ? utbAll()[n] : null; },
    /** Tên hợp lệ làm từ khoá lệnh: không dấu cách, không trùng kiểu có sẵn */
    cleanName(n) { return String(n || '').trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_.-]/gu, ''); },
    /** Lưu khối `block` của bản vẽ (kèm khối lồng, layer dùng tới) thành mẫu `name` */
    save(doc, block, name) {
      const root = String(block || '').toUpperCase(); if (!doc.blocks[root]) return { err: `Không có khối "${block}".` };
      name = userTB.cleanName(name); if (!name) return { err: 'Tên mẫu không hợp lệ.' };
      const need = [root], seen = new Set(need);
      for (let i = 0; i < need.length; i++) for (const x of doc.blocks[need[i]].ents) if (x.type === 'insert') { const k = String(x.name).toUpperCase(); if (!seen.has(k) && doc.blocks[k]) { seen.add(k); need.push(k); } }
      const blocks = {}, lay = new Set();
      for (const k of need) { const b = E.clone(doc.blocks[k]); b.ents = b.ents.map(noId); for (const x of b.ents) if (x.layer) lay.add(x.layer); blocks[k] = b; }
      const box = E.bbox({ type: 'insert', name: root, p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }, doc);
      if (!G.bboxValid(box)) return { err: 'Khối rỗng.' };
      const layers = [...lay].map((n) => doc.layer(n)).filter(Boolean).map((l) => E.clone(l));
      const area = tbDrawArea(doc.blocks[root], box);
      const all = utbAll(); const old = all[name]; all[name] = { root, blocks, box, area, layers, n: doc.blocks[root].ents.length, t: Date.now() };
      if (!utbSave()) { if (old) all[name] = old; else delete all[name]; return { err: 'Không lưu được mẫu (bộ nhớ của ứng dụng đầy?).' }; }
      return { ok: true, name, box, replaced: !!old };
    },
    remove(n) { const all = utbAll(); if (!all[n]) return false; delete all[n]; utbSave(); return true; },
    /** Mẫu riêng đang đặt trong layout L (đối tượng chèn khối của một mẫu đã lưu) */
    find(L) {
      const roots = new Map(); for (const n of userTB.list()) roots.set(utbAll()[n].root, n);
      for (const e of L.ents) if (e.type === 'insert') { if (e.tbu && userTB.get(e.tbu)) return { e, name: e.tbu }; const n = roots.get(String(e.name).toUpperCase()); if (n) return { e, name: n }; }
      return null;
    },
    /** Đặt mẫu `name` vào layout L: bỏ khung tên cũ (có sẵn hoặc mẫu riêng), co vừa khổ giấy và căn giữa */
    // giữ JS: một lần cho mỗi lần bấm, đặt khung tên; đi theo thuộc tính, khối của bản vẽ
    place(doc, L, name, o = {}) {
      const t = userTB.get(name); if (!t) return null;
      for (const k of Object.keys(t.blocks)) if (!doc.blocks[k]) doc.blocks[k] = E.clone(t.blocks[k]); // khối cùng tên đã có trong bản vẽ: dùng lại
      for (const l of t.layers || []) doc.ensureLayer(l.name, l);
      const drop = new Set(L.ents.filter((e) => e.type === 'tblock').map((e) => e.id)); const f = userTB.find(L); if (f) drop.add(f.e.id);
      if (drop.size) { let j = 0; for (const e of L.ents) if (!drop.has(e.id)) L.ents[j++] = e; L.ents.length = j; } // tại chỗ: chỉ mục không gian gắn với mảng
      const b = t.box, bw = b.maxx - b.minx, bh = b.maxy - b.miny; const s = Math.min(L.w / bw, L.h / bh);
      const ins = { type: 'insert', name: t.blocks[t.root].name || t.root, p: { x: L.w / 2 - (b.minx + b.maxx) / 2 * s, y: L.h / 2 - (b.miny + b.maxy) / 2 * s }, sx: s, sy: s, rot: 0, tbu: name,
        id: doc.nextId++, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 };
      if (f && String(f.e.name).toUpperCase() === t.root) for (const k of ['atts', 'attPos', 'attFit', 'xatts']) if (f.e[k]) ins[k] = E.clone(f.e[k]); // đổi khổ giấy: giữ nội dung các ô
      L.ents.push(ins); doc.blockVer = (doc.blockVer || 0) + 1; doc.dirty = true;
      // Một khung nhìn: đặt vào vùng vẽ của khung (trên dải khung tên); giữ tỉ lệ + tâm hình, hoặc căn lại (layout mới)
      const vps = L.ents.filter((e) => e.type === 'vport');
      if (vps.length === 1 && t.area) {
        const v = vps[0], A = t.area, a = 3; const k0 = vportCut(v); const c = paperToModel(v, k0 ? { x: v.p.x, y: v.p.y + k0.h / 2 } : v.p);
        const r = { minx: ins.p.x + A.minx * s + a, miny: ins.p.y + A.miny * s + a, maxx: ins.p.x + A.maxx * s - a, maxy: ins.p.y + A.maxy * s - a };
        v.p = { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 }; v.w = r.maxx - r.minx; v.h = r.maxy - r.miny; delete v.cut;
        if (o.refit) Object.assign(v, fitVport(doc, v)); else v.vc = c;
      }
      return ins;
    },
  };

  /* ---------- Nội dung các ô của khung tên dạng khối (TBEDIT, nhấp đúp vào ô) ----------
   * Chữ tĩnh trong khối khi được sửa lần đầu trở thành thuộc tính (ATTDEF, giá trị mặc định = chữ cũ): mỗi tham chiếu giữ nội dung riêng,
   * các layout khác không đổi, AutoCAD sửa tiếp được bằng EATTEDIT. */
  const TBT = {
    blk: (doc, e) => (e && e.type === 'insert' ? doc.blocks[String(e.name).toUpperCase()] || null : null),
    /** Khối khung tên trong layout L: mẫu riêng, hoặc khối phủ gần hết tờ giấy (khung có sẵn trong bản vẽ AutoCAD) */
    find(doc, L) {
      const u = userTB.find(L); if (u) return u.e;
      let best = null, ba = 0;
      for (const e of L.ents) if (e.type === 'insert' && TBT.blk(doc, e)) {
        const b = E.bbox(e, doc); if (!G.bboxValid(b)) continue; const w = b.maxx - b.minx, h = b.maxy - b.miny;
        if (w >= 0.6 * L.w && h >= 0.6 * L.h && w * h > ba) { best = e; ba = w * h; }
      }
      return best;
    },
    /** Lý do không sửa được (null = sửa được) */
    deny(doc, e) {
      const blk = TBT.blk(doc, e); if (!blk) return 'Hãy chọn một khối khung tên.';
      if (CAD.Xref && CAD.Xref.isLocked(doc, e.name)) return 'Khung tên này là bản vẽ tham chiếu ngoài: hãy nhập hẳn (XREF, Bind) trước khi sửa.';
      if (!doc.isEditable(e)) return 'Đối tượng nằm trên layer bị khoá.';
      return null;
    },
    /** Mọi chữ của khung tên, theo thứ tự đọc: { t: chữ (toạ độ giấy), text, tag, label, src, path } — tag: thuộc tính, không có: chữ tĩnh */
    // giữ JS: một lần cho mỗi lần bấm, đặt khung tên; đi theo thuộc tính, khối của bản vẽ
    items(doc, e) {
      const B = CAD.Blocks, out = [];
      const see = (t) => doc.isVisible(t);
      const walk = (ins, path) => {
        const blk = TBT.blk(doc, ins); if (!blk || path.length > 8) return; const m = B.insMatrix(ins, blk);
        for (const { a, t } of B.attribs(ins, doc)) if (!a.hidden && see(t)) out.push(path.length ? { t, text: t.text, src: a, path } : { t, text: t.text, src: a, path, tag: B.tagKey(a.tag), label: a.prompt || a.tag });
        blk.ents.forEach((x, i) => {
          if (x.type !== 'text' && x.type !== 'insert') return;
          if (x.type === 'insert' && CAD.Xref && CAD.Xref.isLocked(doc, x.name)) return;
          const c = E.transform(E.clone(x), m); if (!c.layer || c.layer === '0') c.layer = ins.layer; if (c.color === 'BYBLOCK') c.color = ins.color; if (c.tr === 'BYBLOCK') c.tr = ins.tr;
          if (x.type === 'insert') walk(c, path.concat(i)); else if (String(x.text || '').trim() && see(c)) out.push({ t: c, text: x.text, src: x, path: path.concat(i) });
        });
      };
      walk(e, []);
      for (const o of out) { o.box = E.bbox(o.t, doc); if (!o.label) o.label = String(o.text).split('\n')[0].trim(); }
      const cy = (o) => (G.bboxValid(o.box) ? (o.box.miny + o.box.maxy) / 2 : o.t.p.y), cx = (o) => (G.bboxValid(o.box) ? o.box.minx : o.t.p.x);
      return out.sort((a, b) => (Math.abs(cy(a) - cy(b)) > 0.5 * Math.min(a.t.h, b.t.h) ? cy(b) - cy(a) : cx(a) - cx(b)));
    },
    /** Chữ nằm dưới điểm p */
    hit(doc, e, p, tol = 0) {
      let best = null, bd = Infinity;
      for (const o of TBT.items(doc, e)) { const k = E.hitDist(o.t, p, doc); if (k <= tol && (k < bd || (k === bd && o.t.h < best.t.h))) { best = o; bd = k; } }
      return best;
    },
    /** Ô (hình chữ nhật giữa các nét ngang/dọc gần nhất) chứa điểm p; null: không có ô kín */
    // giữ JS: một lần cho mỗi lần bấm, đặt khung tên; đi theo thuộc tính, khối của bản vẽ
    cell(doc, e, p) {
      const c = { minx: -Infinity, miny: -Infinity, maxx: Infinity, maxy: Infinity }, b = E.bbox(e, doc), tx = 1e-4 * (b.maxx - b.minx), eps = 1e-6 * (b.maxx - b.minx);
      const seg = (q, r) => {
        if (Math.abs(q.x - r.x) <= tx * 0.1 && Math.min(q.y, r.y) - eps <= p.y && Math.max(q.y, r.y) + eps >= p.y) { if (q.x <= p.x) c.minx = Math.max(c.minx, q.x); if (q.x >= p.x) c.maxx = Math.min(c.maxx, q.x); }
        else if (Math.abs(q.y - r.y) <= tx * 0.1 && Math.min(q.x, r.x) - eps <= p.x && Math.max(q.x, r.x) + eps >= p.x) { if (q.y <= p.y) c.miny = Math.max(c.miny, q.y); if (q.y >= p.y) c.maxy = Math.min(c.maxy, q.y); }
      };
      for (const x of CAD.Blocks.expand(e, doc)) {
        if (!doc.isVisible(x)) continue;
        if (x.type === 'line') seg(x.p1, x.p2);
        else if (x.type === 'pline') { const n = x.pts.length; for (let i = 0; i < n - (x.closed ? 0 : 1); i++) if (!x.pts[i].b) seg(x.pts[i], x.pts[(i + 1) % n]); }
      }
      return isFinite(c.minx) && isFinite(c.maxx) && isFinite(c.miny) && isFinite(c.maxy) && c.maxx > c.minx && c.maxy > c.miny ? c : null;
    },
    /** Mọi cạnh nét của khối khung tên (cung, đường cong đã chia nhỏ), toạ độ giấy: [[a, b]…] */
    edges(doc, e) {
      const out = []; for (const x of CAD.Blocks.expand(e, doc)) { if (!/^(line|pline|arc|circle|ellipse|spline)$/.test(x.type) || !doc.isVisible(x)) continue; for (const L of E.tess(x, doc)) for (let i = 1; i < L.length; i++) if (!G.eq(L[i - 1], L[i], 1e-9)) out.push([L[i - 1], L[i]]); }
      return out;
    },
    /** Có nét nào đi vào bên trong hình chữ nhật c không (ô không phải hình chữ nhật: cạnh xiên, cạnh cong, chữ L…) */
    odd(c, Q) {
      const t = 2e-3 * Math.min(c.maxx - c.minx, c.maxy - c.miny), R = [c.minx + t, c.miny + t, c.maxx - t, c.maxy - t];
      return Q.some(([a, b]) => { let u = 0, v = 1; const d = [b.x - a.x, b.y - a.y], o = [a.x, a.y]; for (let k = 0; k < 2; k++) { if (Math.abs(d[k]) < 1e-12) { if (o[k] <= R[k] || o[k] >= R[k + 2]) return false; continue; } const p = (R[k] - o[k]) / d[k], q = (R[k + 2] - o[k]) / d[k]; u = Math.max(u, Math.min(p, q)); v = Math.min(v, Math.max(p, q)); } return (v - u) * Math.hypot(d[0], d[1]) > t; });
    },
    /** Khoảng trống [trái, phải] quanh x0 của dải ngang lo…hi giữa các cạnh Q; null: hở một phía hoặc có cạnh chắn ngay x0 */
    gap(Q, x0, lo, hi) {
      let l = -Infinity, r = Infinity;
      for (const [a, b] of Q) {
        const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y); if (y1 <= lo || y0 >= hi) continue; let p = a.x, q = b.x;
        if (y1 - y0 > 1e-12) { const at = (y) => a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y), u = at(Math.max(lo, y0)), v = at(Math.min(hi, y1)); p = u; q = v; } const n = Math.min(p, q), m = Math.max(p, q);
        if (m <= x0) l = Math.max(l, m); else if (n >= x0) r = Math.min(r, n); else return null;
      }
      return isFinite(l) && isFinite(r) && r > l ? [l, r] : null;
    },
    /** Phía canh lề nhìn thấy trên giấy: chữ soi gương canh trái thì chạy sang trái */
    side: (t) => { const a = t.ha || 0; return E.backward(t) && (a === 0 || a === 2) ? 2 - a : a; },
    /** Khoảng trống [dưới, trên] tại x quanh y */
    lift(Q, x, y) { const g = TBT.gap(Q.map(([a, b]) => [{ x: a.y, y: a.x }, { x: b.y, y: b.x }]), y, x - 1e-9, x + 1e-9); return g; },
    /** Ô hình bất kỳ của chữ o: { at(k, dy): khoảng trống ngang khi chữ phóng k lần và dời lên dy, y: [dưới, trên] }; null: ô chữ nhật (dùng room) hoặc không kín */
    // giữ JS: chạy một lần khi người dùng sửa một ô khung tên (dưới 10 ms trên bản vẽ thật); phần nặng là bung khối, đo chữ đã ở Rust
    shape(doc, e, o) {
      const F = TBT.along(o.t), b = F.box(o); if (!G.bboxValid(b)) return null; const h = o.t.h, px = o.t.p.x, py = o.t.p.y, ha = TBT.side(o.t), x0 = px + (ha === 2 ? -0.2 : ha ? 0 : 0.2) * h, ym = (b.miny + b.maxy) / 2, Q0 = TBT.edges(doc, e);
      const c = TBT.cell(doc, e, F.from({ x: Math.min(b.maxx, Math.max(b.minx, x0)), y: ym })); if (c && !TBT.odd(c, Q0)) return null;
      const Q = F.r ? Q0.map(([p, q]) => [F.to(p), F.to(q)]) : Q0, V = TBT.lift(Q, x0, ym); if (!V || !TBT.gap(Q, x0, ym - 1e-6 * h, ym + 1e-6 * h)) return null;
      const all = TBT.items(doc, e).filter((q) => !(q.tag && q.tag === o.tag) && String(q.text).trim() && G.bboxValid(q.box)).map((q) => F.box(q)), up = b.maxy - py, dn = b.miny - py;
      // chữ khác trong ô cũng chắn chỗ
      const band = (lo, hi) => {
        const g = TBT.gap(Q, x0, lo, hi) || TBT.gap(Q, x0, lo + 0.2 * Math.min(h, hi - lo), hi); if (!g) return null; const m = Math.min(0.3 * h, 0.06 * (g[1] - g[0])); g[0] += m; g[1] -= m;
        for (const k of all) { if (Math.min(k.maxy, hi) - Math.max(k.miny, lo) <= 0.35 * Math.min(k.maxy - k.miny, hi - lo)) continue; if (k.minx > px) g[1] = Math.min(g[1], k.minx - 0.3 * h); else if (k.maxx <= px + 0.2 * h) g[0] = Math.max(g[0], k.maxx + 0.3 * h); else return null; }
        return g[1] > g[0] ? g : null;
      };
      return { band, y: V, x: px, py, at: (k) => band(py + dn * k, py + up * k), from: F.from };
    },
    /** Tự co, xuống dòng trong ô hình bất kỳ. Trả về true nếu đã đổi cỡ, ngắt dòng */
    // giữ JS: chạy một lần khi người dùng sửa một ô khung tên (dưới 10 ms trên bản vẽ thật); phần nặng là bung khối, đo chữ đã ở Rust
    fitShape(doc, e, tag, o, C, mode, MINW, set, up, put) {
      const t = o.t, ha = TBT.side(t), x = t.p.x, w = E.textLayout(t).w, ob = Math.tan((CAD.SHX ? CAD.SHX.obliqueOf(t, doc) : t.ob || 0) * Math.PI / 180) * t.h;
      // bề rộng dòng chữ cho phép (tính theo cỡ k) trong khoảng g: phần thò ra của chữ nghiêng đã trừ
      const wide = (g, k) => (g ? (ha === 2 ? x - g[0] - Math.max(0, -ob) * k : ha === 1 || ha === 4 ? 2 * Math.min(x - g[0] - Math.max(0, -ob) * k, g[1] - x - Math.max(0, ob) * k) : g[1] - x - Math.max(0, ob) * k) : 0), one = (k) => wide(C.at(k), k);
      if (w <= one(1) * (1 + 1e-6)) return false;
      if (mode !== 'w') {
        const r = one(1) / w; if (r >= MINW) return put({ wf: r });
        let lo = 0, hi = 1; for (let i = 1; i <= 40; i++) { const k = 1 - i * 0.0225; if (w * MINW * k <= one(k)) { lo = k; hi = k + 0.0225; break; } } if (!lo) return put(null); // không có cỡ nào vừa ở chỗ cũ
        for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (w * MINW * k <= one(k)) lo = k; else hi = k; } return put({ wf: MINW, h: lo });
      }
      // xuống dòng: cỡ chữ lớn nhất có chỗ đặt cả khối chữ, gần chỗ cũ nhất
      for (let k = 1; k > 0.3; k *= 0.95) {
        const u = Object.assign({}, t, { h: t.h * k }), H = C.y[1] - C.y[0]; let best = null;
        for (let i = 0; i <= 32; i++) {
          const mid = C.y[0] + H * i / 32; for (let n = 1; n <= 12; n++) {
            const L0 = E.textLayout(Object.assign({}, u, { text: Array(n).fill('X').join('\n') })), hh = L0.top - L0.bottom, sp = hh / 2 + 0.2 * u.h; if (2 * sp > H) break; const W = wide(C.band(mid - sp, mid + sp), k); if (!(W > u.h)) break;
            const L = TBT.wrap(u, o.text, W); if (L.length > n) continue; if (L.length < n || L.some((s) => E.textLayout(Object.assign({}, u, { text: s })).w > W * (1 + 1e-6))) break;
            const now = L0.top + L0.bottom, d = Math.abs(mid - (C.py + (now / 2))); if (!best || d < best.d - 1e-9) best = { d, L, mid }; break;
          }
        }
        if (!best) continue;
        e.atts = Object.assign({}, e.atts || {}, { [tag]: best.L.join('\n') }); if (k < 1) set({ h: k }); up();
        const q = TBT.items(doc, e).find((z) => z.tag === tag), F = q && TBT.along(q.t), b = q && F.box(q);
        if (b && G.bboxValid(b)) { const blk = TBT.blk(doc, e), z = CAD.M.apply(CAD.Blocks.minv(CAD.Blocks.insMatrix(e, blk)), F.from({ x, y: q.t.p.y + best.mid - (b.miny + b.maxy) / 2 })), old = (e.attPos || {})[tag]; e.attPos = Object.assign({}, e.attPos || {}, { [tag]: Object.assign({}, old, { x: z.x, y: z.y }) }); up(); }
        return true;
      }
      return false;
    },
    /** Hệ toạ độ dọc theo dòng chữ t (gốc ở điểm đặt): { r: góc (0: chữ nằm ngang), to, from: giấy ↔ hệ chữ, box(chữ): khung bao trong hệ đó } */
    along(t) {
      const a = G.normAng(t.rot || 0), r = Math.min(a, G.TAU - a) > 1e-3 ? a : 0, to = r ? (q) => G.rot(q, t.p, -r) : (q) => q, from = r ? (q) => G.rot(q, t.p, r) : (q) => q;
      return { r, to, from, box: (o) => { if (!r || !G.bboxValid(o.box)) return o.box; const b = G.bboxEmpty(); for (const q of E.textCorners(o.t)) G.bboxAdd(b, to(q)); return b; } };
    },
    /** Khoảng trống dành cho chữ o trong ô của nó (hệ dọc theo dòng chữ — along, đã chừa lề, không chạm chữ khác); null: không có ô. tilt: chữ xoay góc bất kỳ, chỉ xét đúng dải của dòng chữ */
    // giữ JS: chạy một lần khi người dùng sửa một ô khung tên (dưới 10 ms trên bản vẽ thật); phần nặng là bung khối, đo chữ đã ở Rust
    room(doc, e, o) {
      const F = TBT.along(o.t), b = F.box(o); if (!G.bboxValid(b)) return null; const h = o.t.h, x = o.t.p.x, y = (b.miny + b.maxy) / 2;
      let c = TBT.cell(doc, e, F.from({ x: Math.min(b.maxx, Math.max(b.minx, x + (o.t.ha === 2 ? -1 : o.t.ha ? 0 : 1) * h * 0.2)), y })); if (!c) return null; const tilt = Math.abs(Math.sin(2 * F.r)) > 2e-3;
      if (F.r) {
        const P = [[c.minx, c.miny], [c.maxx, c.miny], [c.maxx, c.maxy], [c.minx, c.maxy]].map(([px, py]) => F.to({ x: px, y: py })), z = G.bboxEmpty(); for (const q of P) G.bboxAdd(z, q); c = z;
        if (tilt) { // ô là hình chữ nhật nghiêng so với dòng chữ: phần chung của hai mép trên, dưới dòng chữ với ô
          c = { minx: -Infinity, maxx: Infinity, miny: b.miny, maxy: b.maxy };
          for (const v of [b.miny, b.maxy]) { const X = P.flatMap((q, i) => { const w = P[(i + 1) % 4]; return (q.y - v) * (w.y - v) <= 0 && q.y !== w.y ? [q.x + (w.x - q.x) * (v - q.y) / (w.y - q.y)] : []; }); if (X.length < 2) return null; c.minx = Math.max(c.minx, Math.min(...X)); c.maxx = Math.min(c.maxx, Math.max(...X)); }
          if (!(c.maxx > c.minx)) return null;
        }
      } const m = Math.min(0.3 * h, 0.06 * (c.maxx - c.minx)), R = { minx: c.minx + m, maxx: c.maxx - m, miny: c.miny + 0.1 * h, maxy: c.maxy - 0.1 * h };
      const all = TBT.items(doc, e).map((q) => (F.r ? Object.assign({}, q, { box: F.box(q) }) : q)), side = []; for (const q of all) {
        if ((q.tag && q.tag === o.tag) || !G.bboxValid(q.box) || !String(q.text).trim()) continue; const k = q.box, cx = (k.minx + k.maxx) / 2, cy = (k.miny + k.maxy) / 2; if (cx < c.minx || cx > c.maxx || cy < c.miny || cy > c.maxy) continue;
        if (Math.min(k.maxy, b.maxy) - Math.max(k.miny, b.miny) > 0.35 * Math.min(k.maxy - k.miny, b.maxy - b.miny)) { side.push(k); if (k.minx > x) R.maxx = Math.min(R.maxx, k.minx - 0.3 * h); else if (k.maxx <= x + 0.2 * h) R.minx = Math.max(R.minx, k.maxx + 0.3 * h); }
      }
      for (const q of all) {
        if ((q.tag && q.tag === o.tag) || !G.bboxValid(q.box) || !String(q.text).trim() || side.includes(q.box)) continue; const k = q.box; if (k.minx > R.maxx || k.maxx < R.minx || k.maxy < c.miny || k.miny > c.maxy || side.some((s) => Math.abs(s.minx - k.minx) < 1e-9 && Math.abs(s.miny - k.miny) < 1e-9)) continue;
        if ((k.miny + k.maxy) / 2 > y) R.maxy = Math.min(R.maxy, k.miny - 0.05 * h); else R.miny = Math.max(R.miny, k.maxy + 0.05 * h);
      }
      if (tilt) { R.miny = c.miny; R.maxy = c.maxy; R.tilt = true; } return R.maxx > R.minx && R.maxy > R.miny ? R : null;
    },
    /** Tự co f = { wf, h } cho chữ o: dời chữ sang chỗ rộng nhất của ô nếu nhờ thế chữ to hơn ít nhất 10 %. Trả về { f, p: điểm đặt mới trên giấy } hoặc null (đứng yên) */
    // giữ JS: gom cạnh, khung chữ của bản vẽ; phần dò chỗ ở Rust (cel.rs)
    widest(doc, e, o, f, MINW) {
      const t = o.t, ha = TBT.side(t); if (ha === 3 || ha === 5) return null; const F = TBT.along(t), b = F.box(o); if (!G.bboxValid(b)) return null; const h = t.h, px = t.p.x, py = t.p.y, c = ha === 1 || ha === 4;
      const ob = Math.tan((CAD.SHX ? CAD.SHX.obliqueOf(t, doc) : t.ob || 0) * Math.PI / 180) * h, L = [px, py, px + (ha === 2 ? -0.2 : c ? 0 : 0.2) * h, (b.miny + b.maxy) / 2, b.miny - py, b.maxy - py, E.textLayout(t).w, ha === 2 ? 1 : c ? 0.5 : 0, ha === 2 ? 0 : c ? 0.5 : 1, Math.max(0, -ob), Math.max(0, ob), MINW, h];
      const Q = TBT.edges(doc, e), T = []; for (const q of TBT.items(doc, e)) { // thuộc tính còn trống: chừa chỗ bốn chữ
        if (q.tag && q.tag === o.tag) continue; const z = String(q.text).trim() ? q : { t: Object.assign({}, q.t, { text: 'XXXX' }) }; if (z !== q) { z.box = G.bboxEmpty(); for (const k of E.textCorners(z.t)) G.bboxAdd(z.box, k); } const k = F.box(z); if (G.bboxValid(k)) T.push(k);
      }
      L.push(Q.length, T.length); for (const q of Q) for (const p of q) { const r = F.to(p); L.push(r.x, r.y); } for (const k of T) L.push(k.minx, k.miny, k.maxx, k.maxy);
      const [q, x, y] = CAD.Curves.kern(L, 'cel_run'); if (!(q > 1.1 * (f ? (f.wf || 1) * (f.h || 1) : 0))) return null; return { f: q >= 1 ? {} : q >= MINW ? { wf: q } : { wf: MINW, h: q / MINW }, p: F.from({ x, y }) };
    },
    /** Ngắt chữ s thành các dòng không rộng hơn w (đơn vị giấy) với kiểu chữ của t */
    wrap(t, s, w) {
      const len = (x) => E.textLayout(Object.assign({}, t, { text: x })).w, out = [];
      for (const ln of String(s).split('\n')) { let cur = ''; for (const k of ln.split(/ +/)) { const n = cur ? cur + ' ' + k : k; if (cur && len(n) > w) { out.push(cur); cur = k; } else cur = n; } out.push(cur); }
      return out;
    },
    /** Chữ dài hơn ô: mode 's' tự co (bớt bề rộng chữ tới 0,7 rồi mới hạ cao chữ; dời sang chỗ rộng nhất của ô), 'w' xuống dòng, 'n' giữ nguyên. Gọi trong commit, sau khi đổi nội dung */
    // giữ JS: chạy một lần khi người dùng sửa một ô khung tên (dưới 10 ms trên bản vẽ thật); phần nặng là bung khối, đo chữ đã ở Rust
    fit(doc, e, tags, mode) {
      const MINW = 0.7; let n = 0; const up = () => { doc.blockVer = (doc.blockVer || 0) + 1; doc.dirty = true; };
      // chữ đã tự dời (at: chỗ đã dời tới, was: vị trí riêng trước đó, 0: theo định nghĩa) mà chưa ai kéo đi nơi khác: trở về chỗ cũ rồi mới tính lại
      const back = (tag) => { const f = e.attFit[tag], q = (e.attPos || {})[tag]; if (!f.at || !q || Math.hypot(q.x - f.at.x, q.y - f.at.y) > 1e-6 * (1 + Math.abs(q.x) + Math.abs(q.y))) return; const P = Object.assign({}, e.attPos); if (f.was) P[tag] = f.was; else delete P[tag]; if (Object.keys(P).length) e.attPos = P; else delete e.attPos; };
      const drop = (tag) => { if (e.attFit && e.attFit[tag]) { back(tag); const f = Object.assign({}, e.attFit); delete f[tag]; if (Object.keys(f).length) e.attFit = f; else delete e.attFit; up(); } };
      for (const tag of tags) {
        if (mode !== 'n') drop(tag); else continue; let o = TBT.items(doc, e).find((x) => x.tag === tag); if (!o || !String(o.text).trim()) continue;
        const set = (f) => { e.attFit = Object.assign({}, e.attFit || {}, { [tag]: f }); up(); }, put = (f) => { // tự co: dời sang chỗ rộng hơn nếu có. f null: chỗ cũ không cỡ nào vừa
          const z = TBT.widest(doc, e, o, f, MINW); if (!z) { if (f) set(f); return !!f; }
          const was = (e.attPos || {})[tag] || 0, q = CAD.M.apply(CAD.Blocks.minv(CAD.Blocks.insMatrix(e, TBT.blk(doc, e))), z.p), at = { x: q.x, y: q.y }; e.attPos = Object.assign({}, e.attPos || {}, { [tag]: Object.assign({}, was || {}, at) }); set(Object.assign(z.f, { at, was })); return true;
        }, C = TBT.shape(doc, e, o); if (C) { if (TBT.fitShape(doc, e, tag, o, C, mode, MINW, set, up, put)) n++; continue; }
        const R = TBT.room(doc, e, o); if (!R) continue;
        const ha = o.t.ha || 0, x = o.t.p.x, W = ha === 2 ? x - R.minx : ha === 1 || ha === 4 ? 2 * Math.min(x - R.minx, R.maxx - x) : R.maxx - x, H = R.maxy - R.miny, w = E.textLayout(o.t).w, wrap = mode === 'w' && !R.tilt;
        // chữ có góc nghiêng: đầu chữ thò ra ov khỏi dòng chữ ở một phía. S: từng phía bị chặn [khoảng trống, phần bề rộng chữ ở phía đó, phần thò ra]
        const ob = Math.tan((CAD.SHX ? CAD.SHX.obliqueOf(o.t, doc) : o.t.ob || 0) * Math.PI / 180) * o.t.h, S = ha === 2 ? [[x - R.minx, 1, Math.max(0, -ob)]] : ha === 1 || ha === 4 ? [[x - R.minx, 0.5, Math.max(0, -ob)], [R.maxx - x, 0.5, Math.max(0, ob)]] : [[R.maxx - x, 1, Math.max(0, ob)]];
        if (!S.some(([d, f, v]) => f * w + v > d * (1 + 1e-6))) continue; if (!(W > o.t.h)) { if (mode === 's' && put(null)) n++; continue; } const Wk = (k) => Math.min(...S.map(([d, f, v]) => (d - v * k) / f));
        if (wrap) {
          let k = 1, L = null; for (; k > 0.35; k *= 0.95) { const t = Object.assign({}, o.t, { h: o.t.h * k }); L = TBT.wrap(t, o.text, Wk(k)); const y = E.textLayout(Object.assign({}, t, { text: L.join('\n') })); if (y.w <= Wk(k) * (1 + 1e-6) && (L.length < 2 || y.top - y.bottom <= H)) break; }
          e.atts = Object.assign({}, e.atts || {}, { [tag]: L.join('\n') }); if (k < 1) set({ h: k }); up();
          o = TBT.items(doc, e).find((q) => q.tag === tag); const F = o && TBT.along(o.t), b = o && F.box(o); // giữ khối chữ trong khoảng trống của ô
          if (b && G.bboxValid(b) && (b.miny < R.miny || b.maxy > R.maxy)) { const dy = b.maxy - b.miny > H ? (R.miny + R.maxy - b.miny - b.maxy) / 2 : b.miny < R.miny ? R.miny - b.miny : R.maxy - b.maxy, blk = TBT.blk(doc, e), q = CAD.M.apply(CAD.Blocks.minv(CAD.Blocks.insMatrix(e, blk)), F.from({ x, y: o.t.p.y + dy })); e.attPos = Object.assign({}, e.attPos || {}, { [tag]: { x: q.x, y: q.y } }); up(); }
        } else { const k = Wk(1) / w; (mode === 's' ? put : set)(k >= MINW ? { wf: k } : { wf: MINW, h: Math.min(...S.map(([d, f, v]) => d / (f * w * MINW + v))) }); }
        n++;
      }
      return n;
    },
    /** Cách xử lý chữ dài đang chọn: 's' | 'w' | 'n' */
    mode: () => (/^[swn]$/.test(CAD.Commands.vars.tbFit) ? CAD.Commands.vars.tbFit : 's'),
    /** Ô nhỏ (không phải vùng vẽ) */
    isSmall(doc, e, c) { const b = E.bbox(e, doc); return !!c && (c.maxx - c.minx) * (c.maxy - c.miny) < 0.12 * (b.maxx - b.minx) * (b.maxy - b.miny); },
    /** Tag hợp lệ, không trùng, đặt theo nhãn của ô */
    newTag(blk, e, label) {
      const s = String(label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'D').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30).replace(/_+$/, '') || 'O_CHU';
      const used = new Set(CAD.Blocks.attDefs(blk).map((a) => CAD.Blocks.tagKey(a.tag))); for (const x of e.xatts || []) used.add(CAD.Blocks.tagKey(x.tag));
      let t = s, i = 1; while (used.has(t)) t = s + '_' + (++i); return t;
    },
    /** Đặt nội dung cho nhiều chữ: list = [[mục của items(), chữ mới]]. Gọi trong commit. Trả về số ô đã đổi */
    set(doc, e, list) {
      const B = CAD.Blocks, blk = TBT.blk(doc, e); let n = 0; const sync = TBT.watch(doc, e);
      const vals = Object.assign({}, B.defaultAtts(blk), e.atts || {});
      const todo = list.filter(([o, v]) => String(v) !== String(o.text)), done = [];
      for (const [o, v0] of todo) {
        const v = String(v0).replace(/\r/g, ''); if (o.tag) { vals[o.tag] = v; done.push(o.tag); n++; continue; }
        // chữ trong khối lồng: phá khối lồng tại chỗ (hình không đổi) cho tới khi chữ nằm ở khối khung tên
        let src = o.src, guard = 0;
        while (!blk.ents.includes(src) && guard++ < 10) {
          const cur = TBT.items(doc, e).find((x) => !x.tag && x.text === o.text && Math.abs(x.t.h - o.t.h) < 1e-6 * o.t.h && G.dist(x.t.p, o.t.p) < 1e-3 * o.t.h); if (!cur) break;
          src = cur.src; if (blk.ents.includes(src)) break;
          const i = cur.path[0], kids = E.explode(blk.ents[i], doc); if (!kids) break;
          blk.ents.splice(i, 1, ...kids); B.ensureKeys(blk.ents); doc.blockVer = (doc.blockVer || 0) + 1;
        }
        const i = blk.ents.indexOf(src); if (i < 0) continue;
        const tag = TBT.newTag(blk, e, o.label), a = E.clone(src); a.type = 'attdef'; a.tag = tag; a.prompt = o.label.slice(0, 80) || tag; a.def = src.text; delete a.text; if (String(a.def).includes('\n')) a.ml = true;
        blk.ents[i] = a; vals[tag] = v; done.push(tag); doc.blockVer = (doc.blockVer || 0) + 1; n++;
      }
      if (n) { e.atts = vals; doc.blockVer = (doc.blockVer || 0) + 1; doc.dirty = true; TBT.fit(doc, e, done, TBT.mode()); sync(); }
      return n;
    },
    /** Chỗ đặt chữ mới khi bấm vào p: { p, h, ref, label } (toạ độ giấy) */
    // giữ JS: một lần cho mỗi lần bấm, đặt khung tên; đi theo thuộc tính, khối của bản vẽ
    spot(doc, e, p) {
      const items = TBT.items(doc, e), Q = TBT.edges(doc, e); let c = TBT.cell(doc, e, p), odd = false;
      if (!c || TBT.odd(c, Q)) { const V = TBT.lift(Q, p.x, p.y), g = V && TBT.gap(Q, p.x, p.y - 1e-9, p.y + 1e-9); if (g) { c = { minx: g[0], maxx: g[1], miny: V[0], maxy: V[1] }; odd = true; } } // ô hình bất kỳ: khoảng trống ngang, dọc quanh điểm bấm
      const mid = (o) => ({ x: (o.box.minx + o.box.maxx) / 2, y: (o.box.miny + o.box.maxy) / 2 });
      const inC = c ? items.filter((o) => { const q = mid(o); return q.x > c.minx && q.x < c.maxx && q.y > c.miny && q.y < c.maxy; }) : [];
      const gap = (o) => Math.hypot(Math.max(o.box.minx - p.x, 0, p.x - o.box.maxx), Math.max(o.box.miny - p.y, 0, p.y - o.box.maxy));
      const near = (L) => L.reduce((b, o) => (!b || gap(o) < gap(b) ? o : b), null);
      // nhãn: chữ cùng ô ở bên trái / phía trên điểm bấm, rồi ô liền bên trái, rồi chữ gần nhất
      const row = (L) => L.filter((o) => o.box.minx <= p.x && o.box.maxy >= (c ? c.miny : p.y) && o.box.miny <= (c ? c.maxy : p.y));
      const same = inC.filter((o) => Math.abs(mid(o).y - p.y) < o.t.h && o.box.maxx <= p.x + o.t.h), ref = near(inC) || near(row(items)) || near(items);
      const lab = near(same) || (inC.length ? inC[0] : near(row(items))) || ref;
      let h = ref ? ref.t.h : 2.5; const q = G.copy(p);
      if (c) { h = Math.min(h, 0.7 * (c.maxy - c.miny)); if (!inC.length) { q.x = c.minx + Math.min(0.6 * h, 0.1 * (c.maxx - c.minx)); q.y = (c.miny + c.maxy) / 2; const g = odd && TBT.gap(Q, p.x, q.y - 0.6 * h, q.y + 0.6 * h); if (g) q.x = g[0] + Math.min(0.6 * h, 0.1 * (g[1] - g[0])); } }
      if (same.length) q.y = mid(near(same)).y;
      else if (c && inC.length) { // hàng còn trống trong ô có nhãn: thẳng lề trái với nhãn, không chạm nét
        q.y = Math.min(Math.max(p.y, c.miny + 0.6 * h), c.maxy - 0.6 * h);
        if (!inC.some((o) => Math.abs(mid(o).y - q.y) < 0.5 * (h + o.box.maxy - o.box.miny))) q.x = Math.min(...inC.map((o) => o.box.minx));
      }
      return { p: q, h, ref, label: lab ? lab.label : '' };
    },
    /** Thêm chữ mới vào khung tên (thuộc tính, mặc định trống nên layout khác không hiện gì). Gọi trong commit. Trả về tag */
    // giữ JS: một lần cho mỗi lần bấm, đặt khung tên; đi theo thuộc tính, khối của bản vẽ
    add(doc, e, s, text, h) {
      const B = CAD.Blocks, blk = TBT.blk(doc, e), sync = TBT.watch(doc, e); const m = B.insMatrix(e, blk), D = m[0] * m[3] - m[1] * m[2]; if (!D) return null;
      const im = [m[3] / D, -m[1] / D, -m[2] / D, m[0] / D, (m[2] * m[5] - m[3] * m[4]) / D, (m[1] * m[4] - m[0] * m[5]) / D];
      const r = s.ref ? s.ref.t : {}, t = E.transform({ type: 'text', p: G.copy(s.p), h: h || s.h, rot: e.rot || 0, text, ha: 0, va: 2 }, im); const tag = TBT.newTag(blk, e, s.label);
      const a = { type: 'attdef', tag, prompt: (s.label || tag).slice(0, 80), def: '', p: t.p, h: t.h, rot: t.rot || 0, ha: 0, va: 2, layer: r.layer || '0', color: r.color == null ? 'BYLAYER' : r.color, lt: 'BYLAYER', lw: -1 };
      for (const k of ['wf', 'style', 'ob']) if (r[k]) a[k] = r[k];
      blk.ents.push(a); B.ensureKeys(blk.ents); e.atts = Object.assign({}, B.defaultAtts(blk), e.atts || {}, { [tag]: String(text).replace(/\r/g, '') });
      doc.blockVer = (doc.blockVer || 0) + 1; doc.dirty = true; TBT.fit(doc, e, [tag], TBT.mode()); sync(); return tag;
    },
    /** Mẫu đã lưu (TBSAVE) giống hệt khối trong bản vẽ thì cập nhật theo: lần dùng sau có sẵn các ô sửa được */
    watch(doc, e) {
      const K = String(e.name).toUpperCase(), sig = (b) => JSON.stringify((b && b.ents || []).map((x) => [x.type, x.p || x.p1 || (x.pts && x.pts[0]) || x.c || 0, x.text || x.tag || x.name || '']));
      const names = userTB.list().filter((n) => userTB.get(n).root === K && sig(userTB.get(n).blocks[K]) === sig(doc.blocks[K]));
      return () => { for (const n of names) userTB.save(doc, K, n); };
    },
  };

  /** Đổi kiểu khung tên của layout L: kiểu có sẵn (khoá STYLES) hoặc mẫu riêng 'U:tên'. Giữ nội dung ô (f) khi đổi giữa các kiểu có sẵn;
   *  khung nhìn đi theo vùng vẽ mới. Trả về đối tượng khung tên mới (tblock hoặc insert). */
  function setTBStyle(doc, L, style) {
    if (/^U:/.test(style)) { const r = userTB.place(doc, L, style.slice(2)); if (doc.rebuildIndex) doc.rebuildIndex(); return r; }
    const S0 = STYLES[style]; if (!S0) return null;
    const snap = snapLayout(L); let tb = L.ents.find((e) => e.type === 'tblock'); const u = userTB.find(L);
    if (u) L.ents.splice(L.ents.indexOf(u.e), 1);
    if (tb) tb.style = style;
    else { tb = { type: 'tblock', p: { x: 0, y: 0 }, w: L.w, h: L.h, style, ml: S0.ml, mo: S0.mo, f: { date: new Date().toLocaleDateString('vi-VN') }, id: doc.nextId++, layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }; L.ents.push(tb); }
    // từ mẫu riêng về kiểu có sẵn: khung nhìn chưa theo khung tên nào → phủ vùng vẽ của kiểu mới
    fitToSheet(L, u ? { fr: { minx: 0, miny: 0, maxx: L.w, maxy: L.h }, w0: L.w, h0: L.h, tb: 'user' } : snap);
    doc.dirty = true; if (doc.rebuildIndex) doc.rebuildIndex();
    return tb;
  }
  /** Danh sách kiểu khung tên cho ô chọn: [giá trị, nhãn] */
  const tbStyleOptions = () => [...Object.entries(STYLES).map(([k, v]) => [k, v.n]), ...userTB.list().map((n) => ['U:' + n, `★ ${n} (${CAD.t ? CAD.t('mẫu riêng') : 'mẫu riêng'})`])];

  CAD.Layout = { TBT, setTBStyle, tbStyleOptions, publishHTML, userTB, fileSafe, PAPERS, SCALES, FIELDS, STYLES, scaleLabel, parseScale, fitScale, fieldValue, innerFrame, tbArea, tblockGeom, geomOf, vportWindow, vportCorners, vportCut, vportOutline, inVport, vportPath, vportModelPath, vportMatrix, vportClip, setClip, clipFromEntity, twistOf, fullVportRect, fitVport, sheet, sheetFromPlot, modelToPaper, paperToModel, makeVport, newLayout, setPaper, snapLayout, fitToSheet };
})(globalThis.CAD = globalThis.CAD || {});
