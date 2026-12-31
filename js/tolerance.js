/* CADIQQ - Dung sai cơ khí: ISO 286 (lắp ghép), dung sai kích thước, khung dung sai hình học (GD&T, ISO 1101) */
(function (CAD) {
  'use strict';
  const mtw = (s, h) => (CAD.textW ? CAD.textW({}, s, h) : CAD.measureText(s, h)); // chữ kích thước: phông của kiểu Standard
  const G = CAD.G, E = CAD.E;

  /* ================== ISO 286-1/2 (kích thước danh nghĩa đến 3150 mm, đơn vị µm) ==================
     Bảng IT1–IT18 và sai lệch cơ bản a…zc lấy theo ISO 286-1/-2:1988. Trên 500 mm tiêu chuẩn chỉ định nghĩa
     d, e, f, g, h, js, k, m, n, p, r, s, t, u (a, b, c, cd, ef, fg, v…zc chỉ có đến 500 mm; cd/ef/fg đến 10 mm). */
  const MAIN = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150];
  const SUB = [3, 6, 10, 14, 18, 24, 30, 40, 50, 65, 80, 100, 120, 140, 160, 180, 200, 225, 250, 280, 315, 355, 400, 450, 500,
    560, 630, 710, 800, 900, 1000, 1120, 1250, 1400, 1600, 1800, 2000, 2240, 2500, 2800, 3150];
  const DMAX = 3150, BIG = 13; // chỉ số khoảng chính đầu tiên trên 500 mm
  const IT = {
    1: [0.8, 1, 1, 1.2, 1.5, 1.5, 2, 2.5, 3.5, 4.5, 6, 7, 8, 9, 10, 11, 13, 15, 18, 22, 26],
    2: [1.2, 1.5, 1.5, 2, 2.5, 2.5, 3, 4, 5, 7, 8, 9, 10, 11, 13, 15, 18, 21, 25, 30, 36],
    3: [2, 2.5, 2.5, 3, 4, 4, 5, 6, 8, 10, 12, 13, 15, 16, 18, 21, 24, 29, 35, 41, 50],
    4: [3, 4, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 33, 39, 46, 55, 68],
    5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27, 32, 36, 40, 47, 55, 65, 78, 96],
    6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40, 44, 50, 56, 66, 78, 92, 110, 135],
    7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63, 70, 80, 90, 105, 125, 150, 175, 210],
    8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97, 110, 125, 140, 165, 195, 230, 280, 330],
    9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155, 175, 200, 230, 260, 310, 370, 440, 540],
    10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250, 280, 320, 360, 420, 500, 600, 700, 860],
    11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400, 440, 500, 560, 660, 780, 920, 1100, 1350],
    12: [100, 120, 150, 180, 210, 250, 300, 350, 400, 460, 520, 570, 630, 700, 800, 900, 1050, 1250, 1500, 1750, 2100],
    13: [140, 180, 220, 270, 330, 390, 460, 540, 630, 720, 810, 890, 970, 1100, 1250, 1400, 1650, 1950, 2300, 2800, 3300],
    14: [250, 300, 360, 430, 520, 620, 740, 870, 1000, 1150, 1300, 1400, 1550, 1750, 2000, 2300, 2600, 3100, 3700, 4400, 5400],
    15: [400, 480, 580, 700, 840, 1000, 1200, 1400, 1600, 1850, 2100, 2300, 2500, 2800, 3200, 3600, 4200, 5000, 6000, 7000, 8600],
    16: [600, 750, 900, 1100, 1300, 1600, 1900, 2200, 2500, 2900, 3200, 3600, 4000, 4400, 5000, 5600, 6600, 7800, 9200, 11000, 13500],
    17: [1000, 1200, 1500, 1800, 2100, 2500, 3000, 3500, 4000, 4600, 5200, 5700, 6300, 7000, 8000, 9000, 10500, 12500, 15000, 17500, 21000],
    18: [1400, 1800, 2200, 2700, 3300, 3900, 4600, 5400, 6300, 7200, 8100, 8900, 9700, 11000, 12500, 14000, 16500, 19500, 23000, 28000, 33000],
  };
  const _ = null;
  // Sai lệch cơ bản của trục: es (a…h, âm) hoặc ei (k…zc, dương). sub: theo khoảng phụ SUB, ngược lại theo MAIN.
  const SHAFT = {
    a: { sub: true, v: [-270, -270, -280, -290, -290, -300, -300, -310, -320, -340, -360, -380, -410, -460, -520, -580, -660, -740, -820, -920, -1050, -1200, -1350, -1500, -1650] },
    b: { sub: true, v: [-140, -140, -150, -150, -150, -160, -160, -170, -180, -190, -200, -220, -240, -260, -280, -310, -340, -380, -420, -480, -540, -600, -680, -760, -840] },
    c: { sub: true, v: [-60, -70, -80, -95, -95, -110, -110, -120, -130, -140, -150, -170, -180, -200, -210, -230, -240, -260, -280, -300, -330, -360, -400, -440, -480] },
    cd: { v: [-34, -46, -56] },
    d: { v: [-20, -30, -40, -50, -65, -80, -100, -120, -145, -170, -190, -210, -230, -260, -290, -320, -350, -390, -430, -480, -520] },
    e: { v: [-14, -20, -25, -32, -40, -50, -60, -72, -85, -100, -110, -125, -135, -145, -160, -170, -195, -220, -240, -260, -290] },
    ef: { v: [-10, -14, -18] },
    f: { v: [-6, -10, -13, -16, -20, -25, -30, -36, -43, -50, -56, -62, -68, -76, -80, -86, -98, -110, -120, -130, -145] },
    fg: { v: [-4, -6, -8] },
    g: { v: [-2, -4, -5, -6, -7, -9, -10, -12, -14, -15, -17, -18, -20, -22, -24, -26, -28, -30, -32, -34, -38] },
    h: { v: new Array(21).fill(0) },
    k: { lower: true, v: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5, 0, 0, 0, 0, 0, 0, 0, 0] },
    m: { lower: true, v: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23, 26, 30, 34, 40, 48, 58, 68, 76] },
    n: { lower: true, v: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40, 44, 50, 56, 66, 78, 92, 110, 135] },
    p: { lower: true, v: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68, 78, 88, 100, 120, 140, 170, 195, 240] },
    r: { lower: true, sub: true, v: [10, 15, 19, 23, 23, 28, 28, 34, 34, 41, 43, 51, 54, 63, 65, 68, 77, 80, 84, 94, 98, 108, 114, 126, 132,
      150, 155, 175, 185, 210, 220, 250, 260, 300, 330, 370, 400, 440, 460, 550, 580] },
    s: { lower: true, sub: true, v: [14, 19, 23, 28, 28, 35, 35, 43, 43, 53, 59, 71, 79, 92, 100, 108, 122, 130, 140, 158, 170, 190, 208, 232, 252,
      280, 310, 340, 380, 430, 470, 520, 580, 640, 720, 820, 920, 1000, 1100, 1250, 1400] },
    t: { lower: true, sub: true, v: [_, _, _, _, _, _, 41, 48, 54, 66, 75, 91, 104, 122, 134, 146, 166, 180, 196, 218, 240, 268, 294, 330, 360,
      400, 450, 500, 560, 620, 680, 780, 840, 960, 1050, 1200, 1350, 1500, 1650, 1900, 2100] },
    u: { lower: true, sub: true, v: [18, 23, 28, 33, 33, 41, 48, 60, 70, 87, 102, 124, 144, 170, 190, 210, 236, 258, 284, 315, 350, 390, 435, 490, 540,
      600, 660, 740, 840, 940, 1050, 1150, 1300, 1450, 1600, 1850, 2000, 2300, 2500, 2900, 3200] },
    v: { lower: true, sub: true, v: [_, _, _, _, 39, 47, 55, 68, 81, 102, 120, 146, 172, 202, 228, 252, 284, 310, 340, 385, 425, 475, 530, 595, 660] },
    x: { lower: true, sub: true, v: [20, 28, 34, 40, 45, 54, 64, 80, 97, 122, 146, 178, 210, 248, 280, 310, 350, 385, 425, 475, 525, 590, 660, 740, 820] },
    y: { lower: true, sub: true, v: [_, _, _, _, _, 63, 75, 94, 114, 144, 174, 214, 254, 300, 340, 380, 425, 470, 520, 580, 650, 730, 820, 920, 1000] },
    z: { lower: true, sub: true, v: [26, 35, 42, 50, 60, 73, 88, 112, 136, 172, 210, 258, 310, 365, 415, 465, 520, 575, 640, 710, 790, 900, 1000, 1100, 1250] },
    za: { lower: true, sub: true, v: [32, 42, 52, 64, 77, 98, 118, 148, 180, 226, 274, 335, 400, 470, 535, 600, 670, 740, 820, 920, 1000, 1150, 1300, 1450, 1600] },
    zb: { lower: true, sub: true, v: [40, 50, 67, 90, 108, 136, 160, 200, 242, 300, 360, 445, 525, 620, 700, 780, 880, 960, 1050, 1200, 1300, 1500, 1650, 1850, 2100] },
    zc: { lower: true, sub: true, v: [60, 80, 97, 130, 150, 188, 218, 274, 325, 405, 480, 585, 690, 800, 900, 1000, 1150, 1250, 1350, 1550, 1700, 1900, 2100, 2400, 2600] },
  };
  const rangeIdx = (D, arr) => (D > 0 && D <= DMAX + 1e-9 ? arr.findIndex((u) => D <= u + 1e-9) : -1);
  const parseClass = (code) => {
    const m = /^\s*([A-Za-z]{1,2})\s*(\d{1,2})\s*$/.exec(String(code || '')); if (!m) return null;
    const L = m[1].toLowerCase(); if (L !== 'js' && !SHAFT[L]) return null;
    if (m[1] !== m[1].toUpperCase() && m[1] !== m[1].toLowerCase() && m[1] !== 'Js') return null; // H7, js6, ZA7, za6 (không trộn hoa/thường)
    const g = +m[2]; if (g < 1 || g > 18) return null;
    return { letter: m[1], grade: g, hole: m[1][0] === m[1][0].toUpperCase() };
  };
  /** Sai lệch giới hạn (µm) của một miền dung sai, vd "H7", "g6", "JS9", "ZC8". → {up, lo, it, hole} hoặc null */
  function deviations(code, D) {
    const c = parseClass(code); if (!c) return null;
    const i = rangeIdx(D, MAIN), si = rangeIdx(D, SUB); if (i < 0) return null;
    const it = IT[c.grade][i]; const L = c.letter.toLowerCase(); const big = i >= BIG;
    const delta = c.grade >= 3 && i > 0 && !big ? IT[c.grade][i] - IT[c.grade - 1][i] : 0; // Δ chỉ áp dụng đến 500 mm
    if (L === 'js') return { up: it / 2, lo: -it / 2, it, hole: c.hole };
    const S = SHAFT[L]; if (!S) return null;
    const fv = S.sub ? S.v[si] : S.v[i]; if (fv == null) return null;
    if (!c.hole) {
      if (!S.lower) return { up: fv, lo: fv - it, it, hole: false };
      const ei = L === 'k' ? (c.grade >= 4 && c.grade <= 7 ? fv : 0) : fv;
      return { up: ei + it, lo: ei, it, hole: false };
    }
    if (!S.lower) { const EI = -fv; return { up: EI + it, lo: EI, it, hole: true }; }
    let ES;
    if (big) ES = L === 'k' ? 0 : -fv; // trên 500 mm: K = 0, M…U = −ei, không cộng Δ
    else if (L === 'k') ES = c.grade <= 8 ? -fv + delta : 0;
    else if (L === 'm') ES = c.grade <= 8 ? -fv + delta : -fv;
    else if (L === 'n') ES = i === 0 ? -4 : c.grade <= 8 ? -fv + delta : 0;
    else ES = c.grade <= 7 ? -fv + delta : -fv;
    return { up: ES, lo: ES - it, it, hole: true };
  }
  /** Phân tích lắp ghép "H7/g6" tại kích thước D (µm) */
  function fit(code, D) {
    const [a, b] = String(code).split('/'); if (!b) return null;
    const ho = deviations(a, D), sh = deviations(b, D); if (!ho || !sh || !ho.hole || sh.hole) return null;
    const maxC = ho.up - sh.lo, minC = ho.lo - sh.up;
    const type = minC >= 0 ? 'clearance' : maxC <= 0 ? 'interference' : 'transition';
    return { hole: ho, shaft: sh, maxClearance: maxC, minClearance: minC, type, typeName: { clearance: 'Lắp lỏng (có độ hở)', transition: 'Lắp trung gian', interference: 'Lắp chặt (có độ dôi)' }[type] };
  }
  const HOLE_CLASSES = ['A11', 'B11', 'B12', 'C11', 'D9', 'D10', 'E8', 'E9', 'F7', 'F8', 'G6', 'G7', 'H6', 'H7', 'H8', 'H9', 'H10', 'H11', 'JS6', 'JS7', 'K6', 'K7', 'M6', 'M7', 'N6', 'N7', 'P6', 'P7', 'R7', 'S7', 'T7', 'U7', 'X7', 'Z7', 'ZA8', 'ZB8', 'ZC8'];
  const SHAFT_CLASSES = ['a11', 'b11', 'b12', 'c11', 'd9', 'd10', 'e7', 'e8', 'e9', 'f6', 'f7', 'f8', 'g5', 'g6', 'h5', 'h6', 'h7', 'h8', 'h9', 'h11', 'js5', 'js6', 'js7', 'k5', 'k6', 'm5', 'm6', 'n5', 'n6', 'p5', 'p6', 'r6', 's6', 't6', 'u6', 'v6', 'x6', 'y6', 'z6', 'za7', 'zb8', 'zc8'];
  const COMMON_FITS = [
    ['H11/c11', 'Lỏng nhiều — chi tiết lắp lỏng, giãn nở nhiệt lớn'],
    ['H9/d9', 'Lỏng — quay tự do, ổ trượt tốc độ thấp'],
    ['H8/f7', 'Chạy — ổ trượt, trục quay chính xác vừa'],
    ['H7/g6', 'Trượt — dẫn hướng chính xác, chốt định vị tháo lắp'],
    ['H7/h6', 'Định vị có khe hở — lắp/tháo bằng tay'],
    ['H7/k6', 'Trung gian — định vị chính xác (bánh răng, puly)'],
    ['H7/n6', 'Trung gian chặt — lắp bằng búa nhẹ'],
    ['H7/p6', 'Ép nhẹ — truyền mô-men nhỏ, ống lót'],
    ['H7/s6', 'Ép — truyền mô-men, lắp ép nóng/ép thủy lực'],
    ['H7/u6', 'Ép mạnh — mối ghép cố định vĩnh viễn'],
  ];
  CAD.ISO286 = { deviations, fit, parseClass, IT, MAIN, SUB, DMAX, HOLE_CLASSES, SHAFT_CLASSES, COMMON_FITS };

  /* ================== Dung sai trên kích thước ================== */
  Object.assign(CAD.DEFAULT_DIMSTYLE, { dimtdec: 3, dimtfac: 0.7 });
  const TOL_MODES = { none: 'Không', sym: 'Đối xứng ±', dev: 'Sai lệch trên/dưới', limits: 'Kích thước giới hạn', fit: 'Lắp ghép ISO 286', basic: 'Kích thước lý thuyết (khung)' };
  const fmtDev = (v, dec) => (Math.abs(v) < 0.5 * Math.pow(10, -dec) ? '0' : (v > 0 ? '+' : '-') + Math.abs(v).toFixed(dec));
  /** Sai lệch (mm) hiệu lực của một kích thước có dung sai, hoặc null */
  function dimDeviation(e) {
    const t = e.tol; if (!t) return null;
    if (t.mode === 'sym') return { up: +t.up || 0, lo: -(+t.up || 0) };
    if (t.mode === 'dev' || t.mode === 'limits') return { up: +t.up || 0, lo: +t.lo || 0 };
    if (t.mode === 'fit') { const code = String(t.fit || '').split('/')[0]; const d = deviations(code, E.dimValue(e)); return d ? { up: d.up / 1000, lo: d.lo / 1000 } : null; }
    return null;
  }
  /** Các thành phần chữ: main, up, lo (xếp chồng), box */
  function tolParts(e, st) {
    const t = e.tol; const dec = st.dimtdec == null ? 3 : st.dimtdec;
    const main = E.dimText(e, st); const val = E.dimShown(e, st);
    const prefix = e.dt === 'radius' ? 'R' : e.dt === 'diameter' ? 'Ø' : '';
    switch (t.mode) {
      case 'sym': return { main: `${main} ±${(+t.up || 0).toFixed(dec)}` };
      case 'dev': return { main, up: fmtDev(+t.up || 0, dec), lo: fmtDev(+t.lo || 0, dec) };
      case 'limits': { const d2 = Math.max(st.dimdec, dec); return { main: prefix, up: (val + (+t.up || 0)).toFixed(d2), lo: (val + (+t.lo || 0)).toFixed(d2) }; }
      case 'fit': {
        const code = String(t.fit || '').trim(); const m = main + code;
        if (!t.showDev || code.includes('/')) return { main: m };
        const d = deviations(code, val); if (!d) return { main: m };
        return { main: m, up: fmtDev(d.up / 1000, dec), lo: fmtDev(d.lo / 1000, dec), paren: true };
      }
      case 'basic': return { main, box: true };
    }
    return { main };
  }
  const base = Object.assign({}, E);
  /** Bề rộng chữ kể cả phần dung sai (để biết chữ có vừa giữa hai đường gióng không) */
  E.dimTextWidth = (e, st, s, th) => {
    if (!e.tol || !e.tol.mode || e.tol.mode === 'none') return base.dimTextWidth(e, st, s, th);
    const P = tolParts(e, st), h2 = th * (st.dimtfac || 0.7), gap = st.dimgap * (st.dimscale || 1); const w = P.main ? mtw(P.main, th) : 0;
    return w + (P.up != null ? gap * 0.6 + (P.paren ? 2 * mtw('(', th) : 0) + Math.max(mtw(P.up, h2), mtw(P.lo, h2)) : 0) + (P.box ? 2 * gap : 0);
  };
  E.dimGeom = (e, st0) => {
    const g = base.dimGeom(e, st0);
    const st = E.dimVars(e, st0);
    if (!e.tol || !e.tol.mode || e.tol.mode === 'none' || !g.texts.length || g === e.bg) return E.dimFill(g, st); // hình đọc từ khối *D của tệp đã có sẵn chữ dung sai
    const k = st.dimscale || 1, th = st.dimtxt * k, h2 = th * (st.dimtfac || 0.7), gap = st.dimgap * k;
    const t0 = g.texts[0]; const P = tolParts(e, st);
    const stack = P.up != null;
    const wMain = P.main ? mtw(P.main, th) : 0;
    const op = P.paren ? '(' : '', cp = P.paren ? ')' : '';
    const wOp = op ? mtw(op, th) : 0;
    const wS = stack ? Math.max(mtw(P.up, h2), mtw(P.lo, h2)) : 0;
    const total = wMain + (stack ? gap * 0.6 + wOp * 2 + wS : 0);
    const x0 = t0.ha === 1 ? -total / 2 : t0.ha === 2 ? -total : 0;
    let yb = t0.va === 2 ? -th / 2 : 0;
    if (stack && t0.va !== 2) yb += th * 0.32;
    const L = (x, y) => G.add(t0.p, G.rot({ x, y }, { x: 0, y: 0 }, t0.rot || 0));
    const out = [];
    if (P.main) out.push({ p: L(x0, yb), rot: t0.rot, s: P.main, h: th, ha: 0, va: 0 });
    if (stack) {
      let x = x0 + wMain + gap * 0.6;
      if (op) { out.push({ p: L(x, yb), rot: t0.rot, s: op, h: th, ha: 0, va: 0 }); x += wOp; }
      out.push({ p: L(x, yb + th * 0.58), rot: t0.rot, s: P.up, h: h2, ha: 0, va: 0 });
      out.push({ p: L(x, yb - th * 0.32), rot: t0.rot, s: P.lo, h: h2, ha: 0, va: 0 });
      if (cp) out.push({ p: L(x + wS, yb), rot: t0.rot, s: cp, h: th, ha: 0, va: 0 });
    }
    if (P.box) {
      const a = x0 - gap, b = x0 + wMain + gap, lo = yb - gap - th * 0.15, hi = yb + th + gap;
      const c = [L(a, lo), L(b, lo), L(b, hi), L(a, hi)];
      for (let q = 0; q < 4; q++) g.lines.push([c[q], c[(q + 1) % 4]]);
    }
    g.texts.splice(0, 1, ...out);
    return E.dimFill(g, st);
  };

  /* ================== Khung dung sai hình học (Feature Control Frame) ================== */
  const GDT = {
    straightness: { n: 'Độ thẳng', ch: 'u', kind: 'Hình dạng' },
    flatness: { n: 'Độ phẳng', ch: 'c', kind: 'Hình dạng' },
    circularity: { n: 'Độ tròn', ch: 'e', kind: 'Hình dạng' },
    cylindricity: { n: 'Độ trụ', ch: 'g', kind: 'Hình dạng' },
    profileLine: { n: 'Profin đường', ch: 'k', kind: 'Profin' },
    profileSurface: { n: 'Profin mặt', ch: 'd', kind: 'Profin' },
    parallelism: { n: 'Độ song song', ch: 'f', kind: 'Định hướng', datum: true },
    perpendicularity: { n: 'Độ vuông góc', ch: 'b', kind: 'Định hướng', datum: true },
    angularity: { n: 'Độ nghiêng', ch: 'a', kind: 'Định hướng', datum: true },
    position: { n: 'Vị trí', ch: 'j', kind: 'Vị trí', datum: true },
    concentricity: { n: 'Độ đồng tâm / đồng trục', ch: 'r', kind: 'Vị trí', datum: true },
    symmetry: { n: 'Độ đối xứng', ch: 'i', kind: 'Vị trí', datum: true },
    circularRunout: { n: 'Độ đảo hướng kính / mặt mút', ch: 'h', kind: 'Độ đảo', datum: true },
    totalRunout: { n: 'Độ đảo toàn phần', ch: 't', kind: 'Độ đảo', datum: true },
  };
  const BY_CH = Object.fromEntries(Object.entries(GDT).map(([k, v]) => [v.ch, k]));
  const MODS = { '': 'Không', M: 'Ⓜ Vật liệu cực đại (MMC)', L: 'Ⓛ Vật liệu cực tiểu (LMC)', P: 'Ⓟ Miền dung sai chiếu', F: 'Ⓕ Trạng thái tự do', E: 'Ⓔ Yêu cầu bao' };

  /** Vẽ ký hiệu trong ô (toạ độ cục bộ) */
  function glyph(g, sym, cx, cy, s) {
    const P = (x, y) => ({ x: cx + x * s, y: cy + y * s });
    const ln = (x1, y1, x2, y2) => g.lines.push([P(x1, y1), P(x2, y2)]);
    const circ = (r, x = 0, y = 0) => g.arcs.push({ c: P(x, y), r: r * s, a1: 0, a2: G.TAU });
    const arrow = (x1, y1, x2, y2) => {
      ln(x1, y1, x2, y2); const tip = P(x2, y2); const d = G.norm(G.sub(tip, P(x1, y1))); const b = G.sub(tip, G.mul(d, s * 0.28)); const n = G.mul(G.perp(d), s * 0.1);
      g.arrows.push({ pts: [tip, G.add(b, n), G.sub(b, n)] });
    };
    switch (sym) {
      case 'straightness': ln(-0.5, 0, 0.5, 0); break;
      case 'flatness': ln(-0.5, -0.25, 0.25, -0.25); ln(0.25, -0.25, 0.5, 0.25); ln(0.5, 0.25, -0.25, 0.25); ln(-0.25, 0.25, -0.5, -0.25); break;
      case 'circularity': circ(0.42); break;
      case 'cylindricity': circ(0.3); ln(-0.55, -0.5, -0.15, 0.5); ln(0.15, -0.5, 0.55, 0.5); break;
      case 'profileLine': g.arcs.push({ c: P(0, -0.2), r: 0.45 * s, a1: 0, a2: Math.PI }); break;
      case 'profileSurface': g.arcs.push({ c: P(0, -0.2), r: 0.45 * s, a1: 0, a2: Math.PI }); ln(-0.45, -0.2, 0.45, -0.2); break;
      case 'parallelism': ln(-0.45, -0.45, -0.05, 0.45); ln(0.05, -0.45, 0.45, 0.45); break;
      case 'perpendicularity': ln(-0.5, -0.45, 0.5, -0.45); ln(0, -0.45, 0, 0.45); break;
      case 'angularity': ln(-0.5, -0.45, 0.5, -0.45); ln(-0.5, -0.45, 0.45, 0.35); break;
      case 'position': circ(0.32); ln(-0.5, 0, 0.5, 0); ln(0, -0.5, 0, 0.5); break;
      case 'concentricity': circ(0.45); circ(0.22); break;
      case 'symmetry': ln(-0.3, 0.3, 0.3, 0.3); ln(-0.5, 0, 0.5, 0); ln(-0.3, -0.3, 0.3, -0.3); break;
      case 'circularRunout': arrow(-0.35, -0.45, 0.35, 0.45); break;
      case 'totalRunout': arrow(-0.5, -0.4, 0.05, 0.45); arrow(-0.05, -0.4, 0.5, 0.45); ln(-0.5, -0.4, -0.05, -0.4); break;
    }
  }
  /** Hình học khung dung sai: e = {p (giữa cạnh trái hàng 1), rot, h, rows:[{sym, dia, tol, mod, datums:[]}]} */
  function fcfGeom(e) {
    const g = { lines: [], arcs: [], arrows: [], texts: [] };
    const h = e.h || 2.5, H = h * 2, pad = h * 0.5;
    (e.rows || []).forEach((r, i) => {
      const yc = -i * H, top = yc + H / 2, bot = yc - H / 2;
      const xs = [0]; let x = 0;
      // Ô ký hiệu
      glyph(g, r.sym, H / 2, yc, h * 1.05); x += H; xs.push(x);
      // Ô dung sai
      const s = (r.dia ? 'Ø' : '') + (r.tol || '');
      const w = mtw(s || ' ', h) + 2 * pad + (r.mod ? h * 1.4 : 0);
      g.texts.push({ p: { x: x + pad, y: yc }, rot: 0, s, h, ha: 0, va: 2 });
      if (r.mod) {
        const mc = { x: x + w - pad - h * 0.6, y: yc }; g.arcs.push({ c: mc, r: h * 0.62, a1: 0, a2: G.TAU });
        g.texts.push({ p: mc, rot: 0, s: r.mod, h: h * 0.78, ha: 1, va: 2 });
      }
      x += w; xs.push(x);
      // Ô chuẩn
      for (const dt of (r.datums || []).filter(Boolean)) { const wd = Math.max(H, mtw(dt, h) + 2 * pad); g.texts.push({ p: { x: x + wd / 2, y: yc }, rot: 0, s: dt, h, ha: 1, va: 2 }); x += wd; xs.push(x); }
      g.lines.push([{ x: 0, y: top }, { x, y: top }], [{ x: 0, y: bot }, { x, y: bot }]);
      for (const xx of xs) g.lines.push([{ x: xx, y: top }, { x: xx, y: bot }]);
    });
    // Sang toạ độ thế giới
    const rot = e.rot || 0; const T = (q) => G.add(e.p, G.rot(q, { x: 0, y: 0 }, rot));
    g.lines = g.lines.map(([a, b]) => [T(a), T(b)]);
    g.arcs = g.arcs.map((a) => ({ c: T(a.c), r: a.r, a1: a.a2 - a.a1 >= G.TAU - 1e-9 ? 0 : a.a1 + rot, a2: a.a2 - a.a1 >= G.TAU - 1e-9 ? G.TAU : a.a2 + rot }));
    g.arrows = g.arrows.map((a) => ({ pts: a.pts.map(T) }));
    g.texts = g.texts.map((t) => Object.assign(t, { p: T(t.p), rot }));
    return g;
  }
  /** Chuỗi TOLERANCE của AutoCAD ↔ hàng khung */
  function parseAcadTol(s) {
    return String(s).split('^J').map((row) => {
      const cells = row.split('%%v'); const sym = /\{\\Fgdt;(\w)\}/.exec(cells[0] || ''); if (!sym || !BY_CH[sym[1]]) return null;
      const t = cells[1] || ''; const dia = /\\Fgdt;n\}/.test(t); const mm = /\{\\Fgdt;([lmp])\}/.exec(t.replace(/\{\\Fgdt;n\}/, ''));
      const tol = t.replace(/\{\\Fgdt;\w\}/g, '').replace(/[{}]/g, '').trim();
      const datums = cells.slice(2).map((d) => d.replace(/\{\\Fgdt;\w\}/g, '').replace(/[{}]/g, '').trim()).filter(Boolean);
      return { sym: BY_CH[sym[1]], dia, tol, mod: mm ? mm[1].toUpperCase() : '', datums };
    }).filter(Boolean);
  }
  function toAcadTol(rows) {
    return rows.map((r) => `{\\Fgdt;${GDT[r.sym].ch}}%%v${r.dia ? '{\\Fgdt;n}' : ''}${r.tol || ''}${r.mod && 'LMP'.includes(r.mod) ? `{\\Fgdt;${r.mod.toLowerCase()}}` : ''}${(r.datums || []).filter(Boolean).map((d) => '%%v' + d).join('')}`).join('^J');
  }

  /* ---------- Gắn khung GD&T vào hệ thống đối tượng ---------- */
  const geomTess = (g) => {
    const out = g.lines.map((l) => l.slice());
    g.arcs.forEach((a) => out.push(E.arcPts(a.c, a.r, a.a1, a.a2, a.a2 - a.a1 >= G.TAU - 1e-9)));
    g.texts.forEach((t) => { const c = E.textCorners({ p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }); out.push([...c, c[0]]); });
    return out;
  };
  const b2 = Object.assign({}, E), flipOf = (e) => (e.bw ? CAD.M.mirror(e.p, G.polar(e.p, (e.rot || 0) + Math.PI / 2, 1)) : null); // e.bw: khung soi gương (MIRROR với MIRRTEXT = 1), sang trái điểm đặt
  E.tess = (e, doc) => { if (e.type !== 'fcf') return b2.tess(e, doc); const L = geomTess(fcfGeom(e)), m = flipOf(e); return m ? L.map((l) => l.map((q) => CAD.M.apply(m, q))) : L; };
  E.prims = (e, doc) => (e.type === 'fcf' ? [] : b2.prims(e, doc));
  E.hitDist = (e, p, doc) => {
    if (e.type !== 'fcf') return b2.hitDist(e, p, doc);
    const b = E.bbox(e, doc); if (p.x >= b.minx && p.x <= b.maxx && p.y >= b.miny && p.y <= b.maxy) {
      const loc = G.rot(G.sub(p, e.p), { x: 0, y: 0 }, -(e.rot || 0)); if (e.bw) loc.x = -loc.x; const H = (e.h || 2.5) * 2;
      if (loc.y <= H / 2 && loc.y >= -H * ((e.rows || []).length - 0.5) && loc.x >= 0) return 0;
    }
    let d = Infinity; for (const pl of E.tess(e, doc)) for (let i = 0; i < pl.length - 1; i++) d = Math.min(d, G.distToSeg(p, pl[i], pl[i + 1])); return d;
  };
  E.snapPts = (e, doc) => (e.type === 'fcf' ? { end: [], mid: [], cen: [], qua: [], node: [], ins: [e.p] } : b2.snapPts(e, doc));
  E.grips = (e, doc) => (e.type === 'fcf' ? [e.p] : b2.grips(e, doc));
  E.moveGrip = (e, i, p, doc) => { if (e.type !== 'fcf') return b2.moveGrip(e, i, p, doc); e.p = G.copy(p); return e; };
  E.transform = (e, m) => {
    if (e.type !== 'fcf') return b2.transform(e, m);
    if (e.bw || (E.exact() && CAD.M.det(m) < 0)) { const k0 = e.bw ? -1 : 1, bw = E.exact() && CAD.M.det(m) < 0 ? !e.bw : !!e.bw, k = bw ? -1 : 1, v = CAD.M.vec(m, { x: k0 * Math.cos(e.rot || 0), y: k0 * Math.sin(e.rot || 0) }); e.p = CAD.M.apply(m, e.p); e.rot = G.normAng(Math.atan2(k * v.y, k * v.x)); e.h = (e.h || 2.5) * Math.sqrt(Math.abs(CAD.M.det(m))); if (bw) e.bw = 1; else delete e.bw; return e; }
    const v = CAD.M.vec(m, { x: Math.cos(e.rot || 0), y: Math.sin(e.rot || 0) }); e.p = CAD.M.apply(m, e.p);
    let r = G.normAng(Math.atan2(v.y, v.x)); if (CAD.M.det(m) < 0 && r > Math.PI / 2 + 1e-6 && r <= Math.PI * 1.5 + 1e-6) r -= Math.PI;
    e.rot = G.normAng(r); e.h = (e.h || 2.5) * Math.sqrt(Math.abs(CAD.M.det(m))); return e;
  };
  E.explode = (e, doc) => {
    if (e.type !== 'fcf') return b2.explode(e, doc);
    const g = fcfGeom(e); const pr = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw, ...CAD.E.trp(e) }; const out = [];
    g.lines.forEach(([a, b]) => out.push(Object.assign({ type: 'line', p1: a, p2: b }, pr)));
    g.arcs.forEach((a) => out.push(Object.assign(a.a2 - a.a1 >= G.TAU - 1e-9 ? { type: 'circle', c: a.c, r: a.r } : { type: 'arc', c: a.c, r: a.r, a1: G.normAng(a.a1), a2: G.normAng(a.a2) }, pr)));
    g.arrows.forEach((a) => out.push(Object.assign({ type: 'solid', pts: [a.pts[0], a.pts[1], a.pts[2], a.pts[2]] }, pr)));
    g.texts.forEach((t) => out.push(Object.assign({ type: 'text', p: t.p, rot: t.rot, text: t.s, h: t.h, ha: t.ha, va: t.va }, pr)));
    const fm = flipOf(e); return fm ? out.map((x) => E.place(x, fm)) : out;
  };
  /** Bật, tắt khung soi gương, khung đứng yên */
  function setBack(e, on) {
    if (!!e.bw === !!on) return e; const L = E.tess(e).flat().map((q) => G.rot(G.sub(q, e.p), { x: 0, y: 0 }, -(e.rot || 0)).x), c = G.polar(e.p, e.rot || 0, (Math.min(...L) + Math.max(...L)) / 2);
    return E.place(e, CAD.M.mirror(c, G.polar(c, (e.rot || 0) + Math.PI / 2, 1)));
  }
  E.TYPE_NAMES.fcf = 'Khung dung sai hình học (GD&T)';

  /* ================== Chuỗi kích thước (tolerance stack-up) ==================
     Khâu khép kín A0 = Σ hướng·Aᵢ (khâu tăng +1, khâu giảm −1). Hai phương pháp:
     - Cực đại – cực tiểu (worst case): T0 = Σ Tᵢ, chắc chắn lắp được 100 %.
     - Xác suất (RSS): mỗi khâu phân bố chuẩn, ±3σ = ±Tᵢ/2 → σ0 = √Σ(Tᵢ/6)², T0 = 6σ0 (tỉ lệ đạt 99,73 %).
     Đơn vị mm. links: [{name, nom, up, lo, dir}] */
  const erf = (x) => { // Abramowitz–Stegun 7.1.26 (sai số < 1,5e-7)
    const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return x >= 0 ? y : -y;
  };
  const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
  function stack(links, opt = {}) {
    const L = (links || []).filter((l) => l && isFinite(l.nom)).map((l) => {
      const up = +l.up || 0, lo = +l.lo || 0; const hi = Math.max(up, lo), low = Math.min(up, lo);
      return { name: l.name || '', nom: +l.nom, up: hi, lo: low, dir: l.dir < 0 ? -1 : 1, T: hi - low, mid: (hi + low) / 2 };
    });
    if (!L.length) return null;
    let nom = 0, up = 0, lo = 0, T = 0, mean = 0, T2 = 0;
    for (const l of L) {
      nom += l.dir * l.nom; T += l.T; T2 += l.T * l.T; mean += l.dir * (l.nom + l.mid);
      if (l.dir > 0) { up += l.up; lo += l.lo; } else { up -= l.lo; lo -= l.up; }
    }
    const k = opt.k > 0 ? opt.k : 1; // hệ số hiệu chỉnh RSS (vd 1,5 theo Bender); 1 = RSS chuẩn
    const Trss = Math.sqrt(T2) * k, sigma = Trss / 6;
    const wc = { nom, up, lo, T, min: nom + lo, max: nom + up };
    const rss = { nom, mean, T: Trss, sigma, up: mean - nom + Trss / 2, lo: mean - nom - Trss / 2, min: mean - Trss / 2, max: mean + Trss / 2 };
    L.forEach((l) => { l.pWC = T > 0 ? l.T / T * 100 : 0; l.pRSS = T2 > 0 ? l.T * l.T / T2 * 100 : 0; });
    const r = { links: L, wc, rss, k };
    const sp = opt.spec;
    if (sp && (isFinite(sp.min) || isFinite(sp.max))) {
      const mn = isFinite(sp.min) ? +sp.min : -Infinity, mx = isFinite(sp.max) ? +sp.max : Infinity;
      const yieldP = sigma > 0 ? Phi((mx - mean) / sigma) - Phi((mn - mean) / sigma) : (mean >= mn && mean <= mx ? 1 : 0);
      r.spec = { min: mn, max: mx, wcOk: wc.min >= mn - 1e-12 && wc.max <= mx + 1e-12, rssOk: rss.min >= mn - 1e-12 && rss.max <= mx + 1e-12,
        yield: yieldP, ppm: Math.max(0, (1 - yieldP) * 1e6) };
    }
    return r;
  }
  /** Khâu từ một kích thước trên bản vẽ (giá trị đo + dung sai đã ghi; không có dung sai → 0) */
  function linkFromDim(e, dir = 1) {
    const dv = dimDeviation(e) || { up: 0, lo: 0 };
    const v = E.dimValue(e); const pre = e.dt === 'diameter' ? 'Ø' : e.dt === 'radius' ? 'R' : '';
    const code = e.tol && e.tol.mode === 'fit' ? String(e.tol.fit || '').split('/')[0] : '';
    return { name: pre + G.fmt(v, 3) + (code ? ' ' + code : ''), nom: v, up: dv.up, lo: dv.lo, dir, id: e.id, hasTol: !!dimDeviation(e) };
  }

  CAD.Tol = { setBack, stack, linkFromDim, Phi, TOL_MODES, tolParts, dimDeviation, fmtDev, GDT, MODS, fcfGeom, parseAcadTol, toAcadTol, glyph };
})(globalThis.CAD = globalThis.CAD || {});
