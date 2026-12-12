/* CADIQQ - Thư viện ký hiệu mở rộng:
   - Điện: ký hiệu mạch nguyên lý & mặt bằng theo IEC 60617 (cỡ ~10 mm, chân nối tại (0,0) và (10,0))
   - Cơ khí: bulông ISO 4014, đai ốc ISO 4032, vòng đệm ISO 7089, vít đầu trụ ISO 4762 (M3–M36),
     ổ bi đỡ một dãy ISO 15 (dãy 60, 62, 63) — kích thước thật (mm), khối động có trạng thái hiển thị & kéo giãn chiều dài
   - Kiến trúc: cửa đi (lật hướng mở), cửa trượt, cửa sổ (kéo giãn bề rộng), cột BTCT vuông/chữ nhật/tròn, cột thép H */
(function (CAD) {
  'use strict';
  const G = CAD.G; const B = CAD.Blocks;
  const LIB = B.LIBRARY;

  /* ---------- Hàm dựng hình (toạ độ khối) ---------- */
  const base = (o) => Object.assign({ layer: '0', color: 'BYBLOCK', lt: 'BYLAYER', lw: -1 }, o);
  const L = (x1, y1, x2, y2, o) => base(Object.assign({ type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } }, o));
  const Ci = (x, y, r, o) => base(Object.assign({ type: 'circle', c: { x, y }, r }, o));
  const Ar = (x, y, r, a1, a2, o) => base(Object.assign({ type: 'arc', c: { x, y }, r, a1: G.rad(a1), a2: G.rad(a2) }, o));
  const Pl = (pts, closed, o) => base(Object.assign({ type: 'pline', pts: pts.map(([x, y, b]) => ({ x, y, b: b || 0 })), closed: !!closed }, o));
  const Tx = (x, y, h, s, ha = 1, va = 2) => base({ type: 'text', p: { x, y }, h, rot: 0, text: s, ha, va });
  const Ha = (loops, pat, scale, ang = 0) => base({ type: 'hatch', loops: loops.map((l) => l.map(([x, y, b]) => ({ x, y, b: b || 0 }))), pat, scale, ang: G.rad(ang) });
  const rect = (x1, y1, x2, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
  const circLoop = (x, y, r) => [[x + r, y, 1], [x - r, y, 1]];
  const dot = (x, y, r) => [Ha([circLoop(x, y, r)], 'SOLID', 1), Ci(x, y, r)];
  const THIN = { lw: 0.13 }, HID = { lt: 'HIDDEN' }, CEN = { lt: 'CENTER' }, DASH = { lt: 'DASHED' };
  /** Mũi tên tô đặc, đỉnh tại (x,y), hướng góc a (độ) */
  const arrow = (x, y, a, len = 1.5, w = 0.55) => {
    const t = G.rad(a), u = { x: Math.cos(t), y: Math.sin(t) }, n = { x: -u.y, y: u.x };
    const b = { x: x - u.x * len, y: y - u.y * len }; const P = [[x, y], [b.x + n.x * w, b.y + n.y * w], [b.x - n.x * w, b.y - n.y * w]];
    return [Ha([P], 'SOLID', 1), Pl(P, true)];
  };
  /** Mũi tên có thân từ (x1,y1) tới (x2,y2) */
  const arrowLine = (x1, y1, x2, y2, len, w) => [L(x1, y1, x2, y2), ...arrow(x2, y2, G.deg(Math.atan2(y2 - y1, x2 - x1)), len, w)];
  /** Lục giác cạnh song song trục x (khoảng cách hai mặt s) */
  const hexPts = (s, cx = 0, cy = 0) => { const R = s / Math.sqrt(3); return [0, 1, 2, 3, 4, 5].map((k) => [cx + R * Math.cos(k * Math.PI / 3), cy + R * Math.sin(k * Math.PI / 3)]); };

  /** Khối động: danh sách đối tượng theo trạng thái hiển thị → { ents, dyn } */
  function visBlock(views, extra) {
    const ents = []; const keys = views.map(() => []); let n = 1;
    views.forEach(([, list], i) => list.forEach((e) => { e.bk = 'k' + (n++); keys[i].push(e.bk); ents.push(e); }));
    const states = views.map(([name], i) => ({ name, hide: keys.flatMap((k, j) => (j === i ? [] : k)) }));
    return { ents, dyn: Object.assign({ vis: { states } }, extra || {}) };
  }
  const add = (key, group, d, def) => { LIB[key] = Array.isArray(def) ? { group, d, ents: def } : Object.assign({ group, d }, def); };

  /* =====================================================================
     ĐIỆN — MẠCH NGUYÊN LÝ (IEC 60617)
     ===================================================================== */
  const GE = 'Điện — nguyên lý (IEC 60617)';
  const leads = (a, b, end = 10) => [L(0, 0, a, 0), L(b, 0, end, 0)];
  add('E-DIENTRO', GE, 'Điện trở', [...leads(2, 8), Pl(rect(2, -1, 8, 1), true)]);
  add('E-BIENTRO', GE, 'Biến trở', [...leads(2, 8), Pl(rect(2, -1, 8, 1), true), ...arrowLine(2.6, -2.6, 7.6, 2.6)]);
  add('E-TUDIEN', GE, 'Tụ điện', [...leads(4.5, 5.5), L(4.5, -2.5, 4.5, 2.5), L(5.5, -2.5, 5.5, 2.5)]);
  add('E-TUDIEN-PC', GE, 'Tụ điện phân cực', [...leads(4.5, 5.5), L(4.5, -2.5, 4.5, 2.5), Pl(rect(5.5, -2.5, 6.1, 2.5), true), L(2.6, 2.4, 3.8, 2.4), L(3.2, 1.8, 3.2, 3)]);
  add('E-CUONCAM', GE, 'Cuộn cảm', [...leads(2, 8), ...[2.75, 4.25, 5.75, 7.25].map((x) => Ar(x, 0, 0.75, 0, 180))]);
  add('E-CUONCAM-LOI', GE, 'Cuộn cảm có lõi từ', [...leads(2, 8), ...[2.75, 4.25, 5.75, 7.25].map((x) => Ar(x, 0, 0.75, 0, 180)), L(2, 1.4, 8, 1.4)]);
  const diode = () => [L(0, 0, 3.5, 0), Pl([[3.5, -1.75], [3.5, 1.75], [6.5, 0]], true), L(6.5, 0, 10, 0)];
  add('E-DIOT', GE, 'Điốt', [...diode(), L(6.5, -1.75, 6.5, 1.75)]);
  add('E-DIOT-ZENER', GE, 'Điốt Zener', [...diode(), Pl([[5.9, -2.2], [6.5, -1.75], [6.5, 1.75], [7.1, 2.2]])]);
  add('E-LED', GE, 'Điốt phát quang (LED)', [...diode(), L(6.5, -1.75, 6.5, 1.75), ...arrowLine(4.6, 2.1, 6.1, 3.6, 1, 0.4), ...arrowLine(5.9, 1.4, 7.4, 2.9, 1, 0.4)]);
  add('E-QUANGDIOT', GE, 'Điốt quang (photodiode)', [...diode(), L(6.5, -1.75, 6.5, 1.75), ...arrowLine(6.1, 3.6, 4.6, 2.1, 1, 0.4), ...arrowLine(7.4, 2.9, 5.9, 1.4, 1, 0.4)]);
  const bjt = (pnp) => [Ci(5, 0, 3.8), L(0, 0, 3.5, 0), L(3.5, -2.2, 3.5, 2.2), L(3.5, 0.9, 6.5, 3), L(6.5, 3, 6.5, 5), L(3.5, -0.9, 6.5, -3), L(6.5, -3, 6.5, -5),
    ...(pnp ? arrow(3.6, -0.97, G.deg(Math.atan2(2.1, -3)), 1.4, 0.5) : arrow(6.5, -3, G.deg(Math.atan2(-2.1, 3)), 1.4, 0.5))];
  add('E-TRANSISTOR-NPN', GE, 'Tranzito NPN', bjt(false));
  add('E-TRANSISTOR-PNP', GE, 'Tranzito PNP', bjt(true));
  add('E-PIN', GE, 'Pin (một ngăn)', [...leads(4.5, 5.5), L(4.5, -3, 4.5, 3), L(5.5, -1.5, 5.5, 1.5, { lw: 0.5 })]);
  add('E-ACQUY', GE, 'Ắc quy (bộ pin)', [L(0, 0, 3, 0), L(3, -3, 3, 3), L(4, -1.5, 4, 1.5, { lw: 0.5 }), L(4, 0, 6, 0, DASH), L(6, -3, 6, 3), L(7, -1.5, 7, 1.5, { lw: 0.5 }), L(7, 0, 10, 0)]);
  add('E-NGUON-AP', GE, 'Nguồn áp lý tưởng', [...leads(2, 8), Ci(5, 0, 3), L(2, 0, 8, 0)]);
  add('E-NGUON-DONG', GE, 'Nguồn dòng lý tưởng', [...leads(2, 8), Ci(5, 0, 3), L(5, -3, 5, 3)]);
  add('E-NGUON-AC', GE, 'Nguồn xoay chiều', [...leads(2, 8), Ci(5, 0, 3), Ar(4.25, 0, 0.75, 0, 180), Ar(5.75, 0, 0.75, 180, 360)]);
  add('E-BIENAP', GE, 'Máy biến áp (hai cuộn dây)', [L(0, 0, 1, 0), Ci(4, 0, 3), Ci(8, 0, 3), L(11, 0, 12, 0)]);
  const machine = (t1, t2) => [...leads(1.5, 8.5), Ci(5, 0, 3.5), ...(t2 ? [Tx(5, 0.9, 2.2, t1), Tx(5, -1.5, 1.6, t2)] : [Tx(5, 0, 2.5, t1)])];
  add('E-DONGCO', GE, 'Động cơ điện', machine('M'));
  add('E-DONGCO-3P', GE, 'Động cơ ba pha', machine('M', '3~'));
  add('E-MAYPHAT', GE, 'Máy phát điện', machine('G'));
  add('E-AMPE', GE, 'Ampe kế', [...leads(2, 8), Ci(5, 0, 3), Tx(5, 0, 2.5, 'A')]);
  add('E-VON', GE, 'Vôn kế', [...leads(2, 8), Ci(5, 0, 3), Tx(5, 0, 2.5, 'V')]);
  add('E-OAT', GE, 'Oát kế', [...leads(2, 8), Ci(5, 0, 3), Tx(5, 0, 2.5, 'W')]);
  add('E-CONGTO', GE, 'Công tơ điện (kWh)', [...leads(1.5, 8.5), Pl(rect(1.5, -3, 8.5, 3), true), L(1.5, 1.5, 8.5, 1.5), Tx(5, -0.7, 2, 'kWh')]);
  add('E-DENBAO', GE, 'Đèn báo / đèn tín hiệu', [...leads(2.5, 7.5), Ci(5, 0, 2.5), L(3.23, -1.77, 6.77, 1.77), L(3.23, 1.77, 6.77, -1.77)]);
  const make = () => [L(0, 0, 3.5, 0), L(3.5, 0, 6.9, 2.3), L(6.5, 0, 10, 0)];
  const brk = () => [L(0, 0, 3.5, 0), L(6.5, 0, 6.5, -2), L(3.5, 0, 7.2, -2.1), L(6.5, 0, 10, 0)];
  add('E-TIEPDIEM-NO', GE, 'Tiếp điểm thường mở (NO)', make());
  add('E-TIEPDIEM-NC', GE, 'Tiếp điểm thường đóng (NC)', brk());
  add('E-TIEPDIEM-DAO', GE, 'Tiếp điểm chuyển mạch', [L(0, 0, 3.5, 0), L(3.5, 0, 7, 1.6), L(6.5, 2.5, 10, 2.5), L(6.5, 2.5, 6.5, 1.2), L(6.5, -2.5, 10, -2.5), L(6.5, -2.5, 6.5, 0.2)]);
  const push = (y0) => [L(5.2, y0, 5.2, 4, DASH), Pl([[4, 5], [4, 4], [6.4, 4], [6.4, 5]])];
  add('E-NUTNHAN-NO', GE, 'Nút nhấn thường mở', [...make(), ...push(1.15)]);
  add('E-NUTNHAN-NC', GE, 'Nút nhấn thường đóng', [...brk(), ...push(-1.1)]);
  add('E-CONTACTOR-NO', GE, 'Tiếp điểm chính công tắc tơ', [L(0, 0, 3.5, 0), L(3.5, 0, 6.9, 2.3), Ar(7.1, 0, 0.6, 0, 180), L(7.7, 0, 10, 0)]);
  add('E-CAUDAO', GE, 'Cầu dao cách ly', [...make(), L(6.5, -1, 6.5, 1)]);
  add('E-CUONDAY', GE, 'Cuộn dây rơle / công tắc tơ', [...leads(3, 7), Pl(rect(3, -2, 7, 2), true)]);
  add('E-ROLENHIET', GE, 'Phần tử nhiệt (rơle nhiệt)', [...leads(3, 7), Pl(rect(3, -2, 7, 2), true), Pl([[3, -0.8], [4.4, -0.8], [4.4, 0.8], [5.6, 0.8], [5.6, -0.8], [7, -0.8]])]);
  add('E-CAUCHI-NGANG', GE, 'Cầu chì (nằm ngang)', [L(0, 0, 10, 0), Pl(rect(2, -1, 8, 1), true)]);
  add('E-APTOMAT-NGANG', GE, 'Aptomat (nằm ngang)', [...make(), L(5.8, -0.7, 7.2, 0.7), L(5.8, 0.7, 7.2, -0.7)]);
  add('E-DAUNOI', GE, 'Đầu nối dây (terminal)', [Ci(0, 0, 0.8)]);
  add('E-NUTNOI', GE, 'Điểm nối dây', dot(0, 0, 0.6));
  add('E-NOIMASS', GE, 'Nối vỏ (mass)', [L(0, 0, 0, -3), L(-3, -3, 3, -3), L(-3, -3, -4.2, -4.6), L(0, -3, -1.2, -4.6), L(3, -3, 1.8, -4.6)]);
  add('E-NOIDAT-BV', GE, 'Nối đất bảo vệ (PE)', [L(0, 0, 0, -2), Ci(0, -5, 3), L(0, -3, 0, -5), L(-2, -5, 2, -5), L(-1.3, -6, 1.3, -6), L(-0.6, -7, 0.6, -7)]);
  add('E-CHUONG', GE, 'Chuông điện', [L(-2, 3, -2, 0), L(2, 3, 2, 0), L(-4, 0, 4, 0), Ar(0, 0, 4, 180, 360)]);
  add('E-COI', GE, 'Còi', [L(-2, 3, -2, 0), L(2, 3, 2, 0), L(-4, 0, 4, 0), Ar(0, 0, 4, 180, 360), L(-4, -4, 4, -4)]);
  add('E-LOA', GE, 'Loa', [L(0, 1, -3, 1), L(0, -1, -3, -1), Pl(rect(0, -2, 2, 2), true), Pl([[2, -2], [5, -4.5], [5, 4.5], [2, 2]])]);
  add('E-MICRO', GE, 'Micrô', [Ci(3, 0, 3), L(0, -3, 0, 3), L(6, 0, 9, 0)]);
  add('E-ANTEN', GE, 'Ăng-ten', [L(0, 0, 0, 8), L(0, 8, -3, 12), L(0, 8, 3, 12), L(0, 8, 0, 12)]);

  /* ---------- Điện — mặt bằng (đặt chung nhóm với các ký hiệu mặt bằng có sẵn) ---------- */
  const GP = 'Điện — mặt bằng (IEC 60617)';
  for (const k of ['E-OCAM', 'E-OCAM-DOI', 'E-CONGTAC', 'E-DEN', 'E-DEN-HUYNHQUANG', 'E-NOIDAT', 'E-CB', 'E-CAUCHI', 'E-TU']) if (LIB[k]) LIB[k].group = GP;
  const sock = () => [Ar(0, 0, 4, 0, 180), L(-4, 0, 4, 0)];
  add('E-OCAM-TIEPDIA', GP, 'Ổ cắm có tiếp địa', [...sock(), L(0, 4, 0, 7), L(-4, 4, 4, 4)]);
  add('E-OCAM-BA', GP, 'Ổ cắm ba', [...sock(), L(-2, 3.46, -2, 7), L(0, 4, 0, 7), L(2, 3.46, 2, 7)]);
  add('E-OCAM-TV', GP, 'Ổ cắm ăng-ten TV', [Ci(0, 0, 4), L(-4, 0, -6, 0), Tx(0, 0, 3, 'TV')]);
  add('E-OCAM-MANG', GP, 'Ổ cắm mạng (dữ liệu)', [...sock(), L(0, 4, 0, 7), Tx(0, -2.5, 2.2, 'TD')]);
  const sw = (n) => [Ci(0, 0, 1.5), L(1.06, 1.06, 6.4, 6.4), ...Array.from({ length: n }, (_, i) => { const t = 6.4 - i * 1.4; return L(t, t, t + 1.6, t - 1.6); })];
  add('E-CONGTAC-2CUC', GP, 'Công tắc hai cực', sw(2));
  add('E-CONGTAC-DAO', GP, 'Công tắc hai chiều (đảo chiều)', [Ci(0, 0, 1.5), L(1.06, 1.06, 6.4, 6.4), L(6.4, 6.4, 8, 4.8), L(-1.06, -1.06, -6.4, -6.4), L(-6.4, -6.4, -8, -4.8)]);
  add('E-CONGTAC-DIMMER', GP, 'Công tắc điều chỉnh độ sáng (dimmer)', [...sw(1), ...arrowLine(-2.6, -0.6, 2.6, 4.4, 1, 0.4)]);
  add('E-NUTCHUONG', GP, 'Nút bấm chuông', [Ci(0, 0, 3), Ci(0, 0, 1.4)]);
  add('E-DEN-TUONG', GP, 'Đèn gắn tường', [Ci(0, 0, 5), L(-3.54, -3.54, 3.54, 3.54), L(-3.54, 3.54, 3.54, -3.54), L(-5, -6.5, 5, -6.5)]);
  add('E-DEN-HQ-DOI', GP, 'Đèn huỳnh quang đôi', [L(-10, 0.8, 10, 0.8), L(-10, -0.8, 10, -0.8), L(-10, -2.5, -10, 2.5), L(10, -2.5, 10, 2.5)]);
  add('E-QUAT-TRAN', GP, 'Quạt trần', [Ci(0, 0, 5), Ci(0, 0, 1), ...[90, 210, 330].map((a) => { const t = G.rad(a); return L(Math.cos(t), Math.sin(t), 4.6 * Math.cos(t), 4.6 * Math.sin(t)); })]);
  add('E-DAY-LEN', GP, 'Dây đi lên', [Ci(0, 0, 0.8), ...arrowLine(0.57, 0.57, 6, 6)]);
  add('E-DAY-XUONG', GP, 'Dây đi xuống', [...dot(0, 0, 0.8), ...arrowLine(6, 6, 0.9, 0.9)]);
  add('E-HOPNOI', GP, 'Hộp nối dây', [Ci(0, 0, 3), ...dot(0, 0, 0.8)]);

  /* =====================================================================
     CƠ KHÍ — BULÔNG / ĐAI ỐC / VÒNG ĐỆM / VÍT (ISO) — kích thước thật, mm
     ===================================================================== */
  // d, bước ren P, s (cỡ chìa ISO 4017/4032), k (cao đầu bulông), m (cao đai ốc ISO 4032),
  // vòng đệm ISO 7089 d1/d2/h, vít ISO 4762: dk, s lục giác chìm
  const ISO_M = [
    [3, 0.5, 5.5, 2, 2.4, 3.2, 7, 0.5, 5.5, 2.5], [4, 0.7, 7, 2.8, 3.2, 4.3, 9, 0.8, 7, 3], [5, 0.8, 8, 3.5, 4.7, 5.3, 10, 1, 8.5, 4],
    [6, 1, 10, 4, 5.2, 6.4, 12, 1.6, 10, 5], [8, 1.25, 13, 5.3, 6.8, 8.4, 16, 1.6, 13, 6], [10, 1.5, 16, 6.4, 8.4, 10.5, 20, 2, 16, 8],
    [12, 1.75, 18, 7.5, 10.8, 13, 24, 2.5, 18, 10], [14, 2, 21, 8.8, 12.8, 15, 28, 2.5, 21, 12], [16, 2, 24, 10, 14.8, 17, 30, 3, 24, 14],
    [20, 2.5, 30, 12.5, 18, 21, 37, 3, 30, 17], [24, 3, 36, 15, 21.5, 25, 44, 4, 36, 19], [30, 3.5, 46, 18.7, 25.6, 31, 56, 4, 45, 22],
    [36, 4, 55, 22.5, 31, 37, 66, 5, 54, 27],
  ].map(([d, P, s, k, m, w1, w2, wh, dk, ss]) => ({ d, P, s, k, m, w1, w2, wh, dk, ss }));
  CAD.ISO_FASTENERS = ISO_M;
  const r5 = (x) => Math.ceil(x / 5) * 5;
  /** Thân ren ngoài (trục đứng, mặt tựa tại y=0, đầu mút tại y=-Lg, ren dài b) + tham số kéo giãn chiều dài */
  function shank(d, P, Lg, b) {
    const d3 = d - 1.22687 * P, c = P, out = [];
    out.push(L(-d / 2, 0, -d / 2, -Lg + c), L(d / 2, 0, d / 2, -Lg + c), L(-d / 2, -Lg + c, -d3 / 2, -Lg), L(d / 2, -Lg + c, d3 / 2, -Lg), L(-d3 / 2, -Lg, d3 / 2, -Lg));
    const yt = b >= Lg ? 0 : -(Lg - b);
    out.push(L(-d3 / 2, yt, -d3 / 2, -Lg, THIN), L(d3 / 2, yt, d3 / 2, -Lg, THIN));
    if (yt < 0) out.push(L(-d / 2, yt, d / 2, yt));
    out.push(L(0, 2, 0, -Lg - 2, CEN));
    const frame = { minx: -d, maxx: d, miny: -Lg - d, maxy: (yt < 0 ? yt : -Lg / 2) + 1e-6 };
    return { ents: out, stretch: { p1: { x: 0, y: 0 }, p2: { x: 0, y: -Lg }, frame } };
  }
  /** Ren ngoài nhìn từ đầu mút: đỉnh ren nét liền, chân ren 3/4 vòng nét mảnh */
  const extEnd = (d, P) => [Ci(0, 0, d / 2), Ar(0, 0, (d - 1.22687 * P) / 2, 0, 270, THIN)];
  /** Ren trong nhìn bằng: chân ren (lỗ) nét liền, đỉnh ren 3/4 vòng nét mảnh */
  const intEnd = (d, P) => [Ci(0, 0, (d - 1.0825 * P) / 2), Ar(0, 0, d / 2, 0, 270, THIN)];
  const crossCL = (r) => [L(-r, 0, r, 0, CEN), L(0, -r, 0, r, CEN)];
  const GB = 'Cơ khí — bulông, đai ốc, vòng đệm (ISO)';
  for (const f of ISO_M) {
    const { d, P, s, k, m } = f; const e = s / Math.cos(Math.PI / 6); const M = 'M' + d;
    // Bulông lục giác ISO 4014 (ren lửng b = 2d + 6)
    const b = 2 * d + 6, Lg = r5(b + 2 * d); const sh = shank(d, P, Lg, b);
    const side = [Pl(rect(-e / 2, 0, e / 2, k), true), L(-e / 4, 0, -e / 4, k), L(e / 4, 0, e / 4, k), ...sh.ents];
    const head = [Pl(hexPts(s), true), Ci(0, 0, 0.95 * s / 2, THIN), ...crossCL(e / 2 + 2)];
    const tail = [Pl(hexPts(s), true), ...extEnd(d, P), ...crossCL(e / 2 + 2)];
    add('M-BULONG-' + M, GB, `Bulông lục giác ${M} (ISO 4014)`, visBlock([['Nhìn đứng', side], ['Nhìn từ đầu', head], ['Nhìn từ đuôi', tail]], { stretch: sh.stretch }));
    // Đai ốc lục giác ISO 4032
    const nTop = [Pl(hexPts(s), true), Ci(0, 0, 0.95 * s / 2, THIN), ...intEnd(d, P), ...crossCL(e / 2 + 2)];
    const nSide = [Pl(rect(-e / 2, 0, e / 2, m), true), L(-e / 4, 0, -e / 4, m), L(e / 4, 0, e / 4, m), L(-d / 2, 0, -d / 2, m, HID), L(d / 2, 0, d / 2, m, HID), L(0, -2, 0, m + 2, CEN)];
    add('M-DAIOC-' + M, GB, `Đai ốc lục giác ${M} (ISO 4032)`, visBlock([['Nhìn bằng', nTop], ['Nhìn đứng', nSide]]));
    // Vòng đệm phẳng ISO 7089
    const wTop = [Ci(0, 0, f.w2 / 2), Ci(0, 0, f.w1 / 2), ...crossCL(f.w2 / 2 + 2)];
    const wSide = [Pl(rect(-f.w2 / 2, 0, f.w2 / 2, f.wh), true), L(-f.w1 / 2, 0, -f.w1 / 2, f.wh, HID), L(f.w1 / 2, 0, f.w1 / 2, f.wh, HID), L(0, -2, 0, f.wh + 2, CEN)];
    add('M-LONGDEN-' + M, GB, `Vòng đệm phẳng ${M} (ISO 7089)`, visBlock([['Nhìn bằng', wTop], ['Nhìn đứng', wSide]]));
    // Vít đầu trụ lục giác chìm ISO 4762 (ren lửng b = 2d + 12)
    const bv = 2 * d + 12, Lv = r5(bv + 2 * d); const sv = shank(d, P, Lv, bv); const kk = d, tt = 0.6 * d;
    const sockR = f.ss / Math.sqrt(3);
    const vSide = [Pl([[-f.dk / 2, 0], [f.dk / 2, 0], [f.dk / 2, kk - 0.06 * d], [f.dk / 2 - 0.06 * d, kk], [-f.dk / 2 + 0.06 * d, kk], [-f.dk / 2, kk - 0.06 * d]], true),
      L(-sockR, kk, -sockR, kk - tt, HID), L(sockR, kk, sockR, kk - tt, HID), L(-sockR, kk - tt, sockR, kk - tt, HID), ...sv.ents];
    const vTop = [Ci(0, 0, f.dk / 2), Ci(0, 0, f.dk / 2 - 0.06 * d, THIN), Pl(hexPts(f.ss).map(([x, y]) => [y, x]), true), ...crossCL(f.dk / 2 + 2)];
    add('M-VIT-' + M, GB, `Vít đầu trụ lục giác chìm ${M} (ISO 4762)`, visBlock([['Nhìn đứng', vSide], ['Nhìn từ đầu', vTop]], { stretch: sv.stretch }));
  }

  /* ---------- Ổ bi đỡ một dãy ISO 15 ---------- */
  const BEAR = {
    60: [[10, 26, 8], [12, 28, 8], [15, 32, 9], [17, 35, 10], [20, 42, 12], [25, 47, 12], [30, 55, 13], [35, 62, 14], [40, 68, 15], [45, 75, 16], [50, 80, 16], [55, 90, 18], [60, 95, 18]],
    62: [[10, 30, 9], [12, 32, 10], [15, 35, 11], [17, 40, 12], [20, 47, 14], [25, 52, 15], [30, 62, 16], [35, 72, 17], [40, 80, 18], [45, 85, 19], [50, 90, 20], [55, 100, 21], [60, 110, 22]],
    63: [[10, 35, 11], [12, 37, 12], [15, 42, 13], [17, 47, 14], [20, 52, 15], [25, 62, 17], [30, 72, 19], [35, 80, 21], [40, 90, 23], [45, 100, 25], [50, 110, 27], [55, 120, 29], [60, 130, 31]],
  };
  CAD.ISO15 = BEAR;
  const GBR = 'Cơ khí — ổ lăn (ISO 15)';
  const flipY = (pts) => pts.map(([x, y, b]) => [x, -y, -(b || 0)]);
  for (const [ser, list] of Object.entries(BEAR)) list.forEach(([d, D, Bw], i) => {
    const code = ser + String(i).padStart(2, '0'); const name = code;
    const dm = (d + D) / 2, Dw = 0.3 * (D - d), yi = dm / 2 - 0.3 * Dw, yo = dm / 2 + 0.3 * Dw, xg = 0.4 * Dw, h = Bw / 2;
    const inner = [[-h, d / 2], [h, d / 2], [h, yi], [xg, yi, -0.5], [-xg, yi], [-h, yi]];
    const outer = [[-h, yo], [-xg, yo, -0.5], [xg, yo], [h, yo], [h, D / 2], [-h, D / 2]];
    const sc = Math.max(0.15, (D - d) / 2 / 3.175 / 5);
    const sec = [];
    for (const half of [(p) => p, flipY]) {
      const I = half(inner), O = half(outer); const yb = half([[0, dm / 2]])[0][1];
      sec.push(Pl(I, true), Pl(O, true), Ha([I], 'ANSI31', sc, 0), Ha([O], 'ANSI31', sc, 90), Ci(0, yb, Dw / 2), L(-h - 2, yb, h + 2, yb, CEN));
    }
    sec.push(L(-h - 3, 0, h + 3, 0, CEN));
    const top = [Ci(0, 0, D / 2), Ci(0, 0, d / 2), Ci(0, 0, yo + 0.1 * Dw, THIN), Ci(0, 0, yi - 0.1 * Dw, THIN), Ci(0, 0, dm / 2, CEN), ...crossCL(D / 2 + 3)];
    add('M-OBI-' + name, GBR, `Ổ bi đỡ ${name} (d${d}×D${D}×B${Bw})`, visBlock([['Mặt cắt', sec], ['Nhìn bằng', top]]));
  });

  /* =====================================================================
     KIẾN TRÚC — CỬA, CỘT (kích thước thật, mm)
     ===================================================================== */
  const GD = 'Kiến trúc — cửa';
  const flipAt = (w) => ({ flip: { p1: { x: w / 2, y: 0 }, p2: { x: w / 2, y: 1 } } });
  for (const w of [600, 700, 800, 900, 1000, 1100]) {
    const ents = [Pl(rect(0, 0, 40, w), true), Ar(0, 0, w, 0, 90, { lw: 0.13 }), L(-50, 0, 0, 0), L(w, 0, w + 50, 0)];
    add('A-CUA-' + w, GD, `Cửa đi một cánh ${w}`, { ents, dyn: flipAt(w) });
  }
  for (const w of [1200, 1400, 1600, 1800, 2000]) {
    const a = w / 2; const ents = [Pl(rect(0, 0, 40, a), true), Pl(rect(w - 40, 0, w, a), true), Ar(0, 0, a, 0, 90, THIN), Ar(w, 0, a, 90, 180, THIN), L(-50, 0, 0, 0), L(w, 0, w + 50, 0)];
    add('A-CUA2-' + w, GD, `Cửa đi hai cánh ${w}`, ents);
  }
  for (const w of [1600, 2000, 2400]) {
    const a = w / 2; const ents = [Pl(rect(0, 60, a + 50, 100), true), Pl(rect(a - 50, 120, w, 160), true), L(-50, 0, 0, 0), L(w, 0, w + 50, 0), L(-50, 220, 0, 220), L(w, 220, w + 50, 220),
      ...arrowLine(a - 250, 30, a - 50, 30, 60, 22), ...arrowLine(a + 250, 190, a + 50, 190, 60, 22)];
    add('A-CUATRUOT-' + w, GD, `Cửa trượt hai cánh ${w} (tường 220)`, ents);
  }
  for (const t of [110, 220]) {
    const w = 1200; const g = Math.min(20, t / 6);
    const ents = [Pl(rect(0, 0, w, t), true), L(0, t / 2 - g, w, t / 2 - g), L(0, t / 2 + g, w, t / 2 + g)];
    add('A-CUASO-T' + t, GD, `Cửa sổ (tường ${t}, kéo giãn bề rộng)`, { ents, dyn: { stretch: { p1: { x: 0, y: 0 }, p2: { x: w, y: 0 }, frame: { minx: w / 2, maxx: w + 1, miny: -1, maxy: t + 1 } } } });
  }
  const GC = 'Kiến trúc — cột';
  if (LIB['A-CUASO-1200']) LIB['A-CUASO-1200'].group = GD;
  if (LIB['A-COT-400']) LIB['A-COT-400'].group = GC;
  for (const [a, bb] of [[200, 200], [220, 220], [250, 250], [300, 300], [350, 350], [400, 400], [500, 500], [600, 600], [220, 300], [220, 400], [300, 400], [300, 500], [400, 600]]) {
    const R = rect(-a / 2, -bb / 2, a / 2, bb / 2);
    add(`A-COT-${a}X${bb}`, GC, `Cột BTCT ${a}×${bb}`, [Pl(R, true), Ha([R], 'ANSI31', 10)]);
  }
  for (const D of [250, 300, 400, 500, 600, 800]) add('A-COT-D' + D, GC, `Cột BTCT tròn Ø${D}`, [Ci(0, 0, D / 2), Ha([circLoop(0, 0, D / 2)], 'ANSI31', 10)]);
  for (const [H, Bf, tw, tf] of [[150, 150, 7, 10], [200, 200, 8, 12], [250, 250, 9, 14], [300, 300, 10, 15], [350, 350, 12, 19], [400, 400, 13, 21]]) {
    const x = Bf / 2, y = H / 2, w = tw / 2;
    const P = [[-x, -y], [x, -y], [x, -y + tf], [w, -y + tf], [w, y - tf], [x, y - tf], [x, y], [-x, y], [-x, y - tf], [-w, y - tf], [-w, -y + tf], [-x, -y + tf]];
    add(`A-COT-H${H}`, GC, `Cột thép H${H}×${Bf}×${tw}×${tf}`, [Pl(P, true), Ha([P], 'SOLID', 1)]);
  }

  /** Số ký hiệu theo nhóm (để kiểm tra) */
  CAD.Symbols = { count: () => Object.keys(LIB).length, groups: () => [...new Set(Object.values(LIB).map((v) => v.group))] };
})(globalThis.CAD);
