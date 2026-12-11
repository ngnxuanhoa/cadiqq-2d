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
    const fit = (s, h, wmax) => { const w = CAD.measureText(s, h); return w > wmax && w > 0 ? Math.max(h * wmax / w, 1) : h; };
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
  /** Cửa sổ mô hình mà khung nhìn hiển thị */
  const vportWindow = (v) => ({ minx: v.vc.x - v.w / 2 / v.scale, maxx: v.vc.x + v.w / 2 / v.scale, miny: v.vc.y - v.h / 2 / v.scale, maxy: v.vc.y + v.h / 2 / v.scale });
  const vportCorners = (v) => [{ x: v.p.x - v.w / 2, y: v.p.y - v.h / 2 }, { x: v.p.x + v.w / 2, y: v.p.y - v.h / 2 }, { x: v.p.x + v.w / 2, y: v.p.y + v.h / 2 }, { x: v.p.x - v.w / 2, y: v.p.y + v.h / 2 }];
  /** Chỗ khuyết góc dưới phải (nhường khung tên): v.cut = {w, h}. Trả về cỡ hợp lệ hoặc null */
  const vportCut = (v) => (v.cut && v.cut.w > 0 && v.cut.h > 0 && v.cut.w < v.w && v.cut.h < v.h ? v.cut : null);
  /** Đường bao khung nhìn: chữ nhật, hoặc hình chữ L khi có chỗ khuyết */
  function vportOutline(v) {
    const c = vportCorners(v); const k = vportCut(v); if (!k) return c;
    const x0 = v.p.x - v.w / 2, y0 = v.p.y - v.h / 2, x1 = v.p.x + v.w / 2, y1 = v.p.y + v.h / 2;
    return [{ x: x0, y: y0 }, { x: x1 - k.w, y: y0 }, { x: x1 - k.w, y: y0 + k.h }, { x: x1, y: y0 + k.h }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  }
  /** Điểm giấy q nằm trong vùng hiển thị của khung nhìn (lề trong tol)? */
  function inVport(v, q, tol = 0) {
    const x0 = v.p.x - v.w / 2, y0 = v.p.y - v.h / 2, x1 = v.p.x + v.w / 2, y1 = v.p.y + v.h / 2;
    if (!(q.x > x0 + tol && q.x < x1 - tol && q.y > y0 + tol && q.y < y1 - tol)) return false;
    const k = vportCut(v); return !(k && q.x > x1 - k.w - tol && q.y < y0 + k.h + tol);
  }
  /** Tạo đường cắt (path) của khung nhìn trên ngữ cảnh canvas */
  function vportPath(c, v) { const o = vportOutline(v); c.moveTo(o[0].x, o[0].y); for (let i = 1; i < o.length; i++) c.lineTo(o[i].x, o[i].y); c.closePath(); }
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
  const modelToPaper = (v, q) => ({ x: v.p.x + (q.x - v.vc.x) * v.scale, y: v.p.y + (q.y - v.vc.y) * v.scale });
  const paperToModel = (v, q) => ({ x: v.vc.x + (q.x - v.p.x) / v.scale, y: v.vc.y + (q.y - v.p.y) / v.scale });
  /** Tạo khung nhìn trong khung chữ nhật giấy r, tự căn bản vẽ */
  function makeVport(doc, r, scale) {
    const w = r.maxx - r.minx, h = r.maxy - r.miny; const mb = doc.modelExtents();
    const s = scale || fitScale(mb, w, h);
    const vc = G.bboxValid(mb) ? { x: (mb.minx + mb.maxx) / 2, y: (mb.miny + mb.maxy) / 2 } : { x: w / 2 / s, y: h / 2 / s };
    return { type: 'vport', p: { x: (r.minx + r.maxx) / 2, y: (r.miny + r.maxy) / 2 }, w, h, vc, scale: s, locked: false };
  }

  /** Tạo layout mới (khổ giấy + khung tên + 1 khung nhìn) */
  function newLayout(doc, name, o = {}) {
    const paper = PAPERS[o.paper] ? o.paper : 'A3'; const port = o.orient === 'P';
    let [w, h] = PAPERS[paper]; if (port) [w, h] = [h, w];
    const L = { name, paper, orient: port ? 'P' : 'L', w, h, ents: [] };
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
  /** Đổi khổ giấy: co giãn khung tên theo khổ mới */
  function setPaper(L, paper, orient) {
    if (!PAPERS[paper]) return; const port = orient === 'P'; let [w, h] = PAPERS[paper]; if (port) [w, h] = [h, w];
    L.paper = paper; L.orient = port ? 'P' : 'L'; L.w = w; L.h = h;
    for (const e of L.ents) if (e.type === 'tblock') { e.w = w; e.h = h; e.p = { x: 0, y: 0 }; }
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
  E.grips = (e, doc) => (e.type === 'vport' ? [...vportCorners(e), e.p] : e.type === 'tblock' ? [e.p] : base.grips(e, doc));
  E.moveGrip = (e, i, p) => {
    if (e.type === 'tblock') { e.p = G.copy(p); return e; }
    if (e.type !== 'vport') return base.moveGrip(e, i, p);
    if (i === 4) { e.p = G.copy(p); return e; }
    const c = vportCorners(e); const o = c[(i + 2) % 4];
    const w = Math.abs(p.x - o.x), h = Math.abs(p.y - o.y); if (w < 1e-6 || h < 1e-6) return e;
    const np = G.mid(o, p); e.vc = paperToModel(e, np); e.p = np; e.w = w; e.h = h; return e;
  };
  E.transform = (e, m) => {
    if (!OWN.has(e.type)) return base.transform(e, m);
    const k = Math.sqrt(Math.abs(CAD.M.det(m)));
    if (e.type === 'vport') { e.p = CAD.M.apply(m, e.p); e.w *= k; e.h *= k; if (e.cut) e.cut = { w: e.cut.w * k, h: e.cut.h * k }; return e; }
    const c = CAD.M.apply(m, { x: e.p.x + e.w / 2, y: e.p.y + e.h / 2 }); e.p = { x: c.x - e.w / 2, y: c.y - e.h / 2 }; return e;
  };
  E.explode = (e, doc) => {
    if (e.type === 'vport') return null;
    if (e.type !== 'tblock') return base.explode(e, doc);
    const g = tblockGeom(e, doc); const pr = { layer: e.layer, color: e.color, lt: e.lt };
    return [...g.lines.map((l) => Object.assign({ type: 'line', p1: l[0], p2: l[1], lw: l.thick ? 0.5 : 0.18 }, pr)),
      ...g.texts.map((t) => Object.assign({ type: 'text', p: t.p, rot: 0, text: t.s, h: t.h, ha: t.ha, va: t.va, lw: -1 }, pr))];
  };
  E.area = (e) => (e.type === 'vport' ? e.w * e.h - (vportCut(e) ? e.cut.w * e.cut.h : 0) : e.type === 'tblock' ? e.w * e.h : base.area(e));
  E.length = (e) => (e.type === 'vport' ? 2 * (e.w + e.h) : e.type === 'tblock' ? 0 : base.length(e));
  E.TYPE_NAMES.vport = 'Khung nhìn (viewport)'; E.TYPE_NAMES.tblock = 'Khung bản vẽ & khung tên';

  CAD.Layout = { PAPERS, SCALES, FIELDS, STYLES, scaleLabel, parseScale, fitScale, fieldValue, innerFrame, tbArea, tblockGeom, geomOf, vportWindow, vportCorners, vportCut, vportOutline, inVport, vportPath, fullVportRect, fitVport, modelToPaper, paperToModel, makeVport, newLayout, setPaper, snapLayout, fitToSheet };
})(globalThis.CAD = globalThis.CAD || {});
