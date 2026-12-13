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
  const THIN = { lw: 0.13 }, HID = { lt: 'HIDDEN', lts: 0.25 }, CEN = { lt: 'CENTER', lts: 0.25 }, DASH = { lt: 'DASHED', lts: 0.1 }; // tỉ lệ nét riêng: ký hiệu nhỏ vẫn thấy rõ nét đứt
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

  /* =====================================================================
     ĐIỆN CÔNG NGHIỆP (IEC 60617, tên thiết bị theo IEC 81346)
     Vẽ dọc như sơ đồ điều khiển/động lực: chân trên (0,0), chân dưới (0,-10); thiết bị 3 cực: cực cách nhau 10 mm.
     Mỗi ký hiệu có thuộc tính TAG (tên thiết bị, ví dụ -K1) — hỏi khi chèn.
     ===================================================================== */
  const CM = CAD.M, CE = CAD.E;
  const tf = (list, m) => list.map((e) => CE.transform(e, m));
  /** Từ khung ngang (chân x=0 và x=10) sang dọc: chân x=10 → (0,0) trên, x=0 → (0,-10) dưới; tác động nằm bên trái */
  const V = (list) => tf(list, CM.mul(CM.translate(0, -10), CM.rotate({ x: 0, y: 0 }, Math.PI / 2)));
  const mv = (list, dx, dy = 0) => tf(list, CM.translate(dx, dy));
  /** Tiếp điểm khung ngang. kind: no | nc; fn: chức năng tại tiếp điểm tĩnh */
  function hc(kind, fn) {
    const out = [L(0, 0, 3.5, 0)];
    if (kind === 'no') out.push(L(3.5, 0, 6.9, 2.3)); else out.push(L(6.5, 0, 6.5, -2), L(3.5, 0, 7.2, -2.1));
    if (fn === 'contactor') out.push(Ar(7.1, 0, 0.6, kind === 'no' ? 0 : 180, kind === 'no' ? 180 : 360), L(7.7, 0, 10, 0)); else out.push(L(6.5, 0, 10, 0));
    if (fn === 'cb') out.push(L(5.8, -0.7, 7.2, 0.7), L(5.8, 0.7, 7.2, -0.7));
    if (fn === 'disc' || fn === 'lbs') out.push(L(6.5, -1, 6.5, 1));
    if (fn === 'lbs') out.push(Ci(7.4, 0, 0.5));
    if (fn === 'fuse') { // cầu chì nằm trên lưỡi dao
      const a = { x: 3.5, y: 0 }, b = { x: 6.9, y: 2.3 }, u = G.norm(G.sub(b, a)), n = { x: -u.y, y: u.x }; const P = (t, k) => { const q = G.add(a, G.mul(u, G.dist(a, b) * t)); return [q.x + n.x * k, q.y + n.y * k]; };
      out.push(Pl([P(0.2, -0.6), P(0.8, -0.6), P(0.8, 0.6), P(0.2, 0.6)], true), L(6.5, -1, 6.5, 1));
    }
    return out;
  }
  const mid = (kind) => (kind === 'no' ? [5.2, 1.15] : [5.35, -1.05]);
  /** Cơ cấu tác động (khung ngang, phía y > 0) nối với lưỡi tiếp điểm */
  function act(kind, a) {
    const [mx, my] = mid(kind); const dl = (y1 = 4) => L(mx, my, 5.2, y1, DASH);
    switch (a) {
      case 'push': return [dl(), Pl([[4, 5], [4, 4], [6.4, 4], [6.4, 5]])];
      case 'estop': return [dl(4.2), L(3.4, 4.2, 7, 4.2), Ar(5.2, 4.2, 1.8, 0, 180), Pl([[4.6, 2.4], [5.2, 3.1], [5.8, 2.4]])];
      case 'turn': return [dl(4.5), Pl([[3.8, 5.2], [3.8, 4.5], [6.6, 4.5], [6.6, 3.8]])];
      case 'key': return [dl(4.2), L(4.4, 4.2, 6, 4.2), Ci(5.2, 5.2, 1)];
      case 'limit': return [dl(3.2), Pl([[4.4, 4.6], [5.2, 3.2], [6, 4.6]], true)];
      case 'pressure': return [dl(4), Pl(rect(4, 4, 6.4, 6.4), true), Tx(5.2, 5.2, 1.6, 'p')];
      case 'temp': return [dl(4), Pl(rect(4, 4, 6.4, 6.4), true), Tx(5.2, 5.2, 1.6, 'θ')];
      case 'float': return [dl(5), Ci(5.2, 6, 1)];
      case 'level': return [dl(4), Pl(rect(4, 4, 6.4, 6.4), true), Tx(5.2, 5.2, 1.6, 'L')];
      case 'flow': return [dl(4), Pl(rect(4, 4, 6.4, 6.4), true), Tx(5.2, 5.2, 1.6, 'Q')];
      case 'ton': return [L(mx - 0.5, my - 0.25 * (kind === 'no' ? 1 : -1), mx - 0.5, 3), L(mx + 0.5, my + 0.25 * (kind === 'no' ? 1 : -1), mx + 0.5, 3), Ar(mx, 3, 1.3, 0, 180)];
      case 'tof': return [L(mx - 0.5, my - 0.25 * (kind === 'no' ? 1 : -1), mx - 0.5, 4.2), L(mx + 0.5, my + 0.25 * (kind === 'no' ? 1 : -1), mx + 0.5, 4.2), Ar(mx, 4.2, 1.3, 180, 360)];
      case 'prox': case 'cap': case 'photo': {
        const R = [dl(4), Pl([[5.2, 4], [6.9, 5.7], [5.2, 7.4], [3.5, 5.7]], true)];
        if (a === 'prox') R.push(Pl(rect(4.6, 5.3, 5.8, 6.1), true)); else if (a === 'cap') R.push(L(4.8, 5, 4.8, 6.4), L(5.6, 5, 5.6, 6.4));
        else R.push(...arrowLine(7.6, 7.6, 6.2, 6.2, 0.8, 0.3));
        return R;
      }
      default: return [];
    }
  }
  const vc = (kind, fn, a) => V([...hc(kind, fn), ...act(kind, a)]);
  /** Gắn thuộc tính TAG bên trái hình (căn phải) */
  const withTag = (ents, def, at) => {
    const b = G.bboxEmpty(); for (const e of ents) { const q = CE.bbox(e); if (G.bboxValid(q)) { G.bboxAdd(b, { x: q.minx, y: q.miny }); G.bboxAdd(b, { x: q.maxx, y: q.maxy }); } }
    const p = at || { x: b.minx - 1.5, y: (b.miny + b.maxy) / 2 };
    return [...ents, base({ type: 'attdef', tag: 'TAG', prompt: 'Tên thiết bị', def, p, h: 2.5, rot: 0, ha: 2, va: 2 })];
  };
  const pins = (labels, xs, y, below) => labels.map((t, i) => Tx(xs[i] + 0.6, y + (below ? -1.6 : 1.6), 1.6, t, 0, 2));
  const P3 = [0, 10, 20], P4 = [0, 10, 20, 30];
  const poles = (n, one) => Array.from({ length: n }, (_, i) => mv(one(), i * 10)).flat();
  const link = (n, y = -4.8, x0 = -1.15) => L(x0, y, (n - 1) * 10 - 1.15, y, DASH);

  // ---------- Động lực ----------
  const GW = 'Điện công nghiệp — động lực';
  add('E-APTOMAT-3P', GW, 'Aptomat 3 cực (MCB/MCCB)', withTag([...poles(3, () => vc('no', 'cb')), link(3)], '-Q1'));
  add('E-APTOMAT-1P', GW, 'Aptomat 1 cực (dọc)', withTag(vc('no', 'cb'), '-F1'));
  add('E-APTOMAT-2P', GW, 'Aptomat 2 cực', withTag([...poles(2, () => vc('no', 'cb')), link(2)], '-F1'));
  add('E-APTOMAT-4P', GW, 'Aptomat 4 cực (3P+N)', withTag([...poles(4, () => vc('no', 'cb')), link(4), ...pins(['L1', 'L2', 'L3', 'N'], P4, 0)], '-Q1'));
  {
    const box = (x1, x2, inner) => [Pl(rect(x1, -3.3, x2, -6.3), true), ...inner];
    const th = (x) => Pl([[x + 0.6, -5.6], [x + 2, -5.6], [x + 2, -4], [x + 3.6, -4], [x + 3.6, -5.6], [x + 5, -5.6]]);
    add('E-MPCB-3P', GW, 'Aptomat bảo vệ động cơ 3 cực (MPCB)', withTag([...poles(3, () => vc('no', 'cb')), ...box(-16, -10.4, [th(-16)]), ...box(-9.4, -3.8, [Tx(-6.6, -4.8, 1.8, 'I>')]), L(-3.8, -4.8, 18.85, -4.8, DASH)], '-Q1'));
  }
  {
    const lead = (x) => L(x, -10, x, -16); const n = 4;
    const ents = [...poles(n, () => vc('no', 'cb')), ...P4.map(lead), base({ type: 'ellipse', c: { x: 15, y: -13 }, maj: { x: 19, y: 0 }, ratio: 0.16, t1: 0, t2: Math.PI * 2 }),
      Pl(rect(-12, -11.5, -6, -14.5), true), Tx(-9, -13, 1.8, 'IΔ'), L(-6, -13, -4, -13), L(-9, -11.5, -9, -4.8, DASH), L(-9, -4.8, 28.85, -4.8, DASH), ...pins(['L1', 'L2', 'L3', 'N'], P4, 0)];
    add('E-RCBO-4P', GW, 'Aptomat chống dòng rò 4 cực (RCBO/ELCB)', withTag(ents, '-Q1', { x: -13.5, y: -6 }));
    const ents2 = [...poles(2, () => vc('no', 'cb')), L(0, -10, 0, -16), L(10, -10, 10, -16), base({ type: 'ellipse', c: { x: 5, y: -13 }, maj: { x: 9, y: 0 }, ratio: 0.3, t1: 0, t2: Math.PI * 2 }),
      Pl(rect(-12, -11.5, -6, -14.5), true), Tx(-9, -13, 1.8, 'IΔ'), L(-6, -13, -4, -13), L(-9, -11.5, -9, -4.8, DASH), L(-9, -4.8, 8.85, -4.8, DASH), ...pins(['L', 'N'], [0, 10], 0)];
    add('E-RCBO-2P', GW, 'Aptomat chống dòng rò 2 cực (RCBO)', withTag(ents2, '-F1', { x: -13.5, y: -6 }));
  }
  add('E-CAUDAO-3P', GW, 'Cầu dao cách ly 3 cực', withTag([...poles(3, () => vc('no', 'disc')), link(3)], '-Q1'));
  add('E-CAUDAOPT-3P', GW, 'Cầu dao phụ tải 3 cực', withTag([...poles(3, () => vc('no', 'lbs')), link(3)], '-Q1'));
  add('E-CAUDAOCC-3P', GW, 'Cầu dao cầu chì 3 cực', withTag([...poles(3, () => vc('no', 'fuse')), link(3)], '-Q1'));
  add('E-CAUCHI-3P', GW, 'Cầu chì 3 cực', withTag(poles(3, () => [L(0, 0, 0, -10), Pl(rect(-1, -2, 1, -8), true)]), '-F1'));
  add('E-CONTACTOR-3P', GW, 'Công tắc tơ 3 cực (tiếp điểm chính)', withTag([...poles(3, () => vc('no', 'contactor')), link(3), ...pins(['1', '3', '5'], P3, 0), ...pins(['2', '4', '6'], P3, -10, true)], '-K1'));
  {
    const te = () => [L(0, 0, 0, -3), Pl(rect(-2, -3, 2, -7), true), Pl([[0, -3], [0, -4.2], [1, -4.2], [1, -5.8], [0, -5.8], [0, -7]]), L(0, -7, 0, -10)];
    add('E-ROLENHIET-3P', GW, 'Rơle nhiệt 3 cực', withTag([...poles(3, te), L(-2, -5, -4, -5, DASH), L(2, -5, 8, -5, DASH), L(12, -5, 18, -5, DASH), ...pins(['2', '4', '6'], P3, -10, true)], '-F2'));
  }
  add('E-BIENDONG', GW, 'Biến dòng (CT)', withTag([L(0, 0, 0, -10), Ci(0, -5, 2), L(1.73, -4, 6, -4), L(1.73, -6, 6, -6), Tx(6.5, -3.4, 1.4, 'S1', 0, 2), Tx(6.5, -6.6, 1.4, 'S2', 0, 2)], '-T1'));
  {
    const motor = (labels, sub, extra) => {
      const ents = [Ci(10, -17, 11.2), ...[0, 10, 20].map((x) => L(x, 0, x, x === 10 ? -5.8 : -11.96)), Tx(10, -15.5, 4, labels), Tx(10, -20.5, 2.6, sub), ...pins(['U1', 'V1', 'W1'], P3, 0), ...(extra || [])];
      return ents;
    };
    const pe = [L(21.2, -17, 27, -17), L(27, -17, 27, -19), L(25, -19, 29, -19), L(25.7, -20, 28.3, -20), L(26.4, -21, 27.6, -21), Tx(27.6, -15.6, 1.4, 'PE', 0, 2)];
    add('E-DONGCO-3P-D', GW, 'Động cơ 3 pha (U1 V1 W1, PE)', withTag(motor('M', '3~', pe), '-M1'));
    add('E-DONGCO-3P-6', GW, 'Động cơ 3 pha 6 đầu dây (sao–tam giác)', withTag(motor('M', '3~', [...[0, 10, 20].map((x) => L(x, -34, x, x === 10 ? -28.2 : -22.04)), ...pins(['W2', 'U2', 'V2'], P3, -34, true), ...pe]), '-M1'));
    add('E-DONGCO-1P-D', GW, 'Động cơ 1 pha', withTag([Ci(5, -12, Math.hypot(5, 5)), L(0, 0, 0, -7), L(10, 0, 10, -7), Tx(5, -11, 3.4, 'M'), Tx(5, -15, 2.2, '1~')], '-M1'));
    add('E-DONGCO-DC', GW, 'Động cơ một chiều', withTag([Ci(5, -12, Math.hypot(5, 5)), L(0, 0, 0, -7), L(10, 0, 10, -7), Tx(5, -11, 3.4, 'M'), L(3.4, -14.6, 6.6, -14.6), Tx(-0.4, 1.6, 1.6, '+'), Tx(10.6, 1.6, 1.6, '−')], '-M1'));
    add('E-MAYPHAT-3P', GW, 'Máy phát 3 pha', withTag(motor('G', '3~'), '-G1'));
  }
  add('E-MBA-3P', GW, 'Máy biến áp 3 pha (Δ/Y)', withTag([L(0, 0, 0, -3), Ci(0, -7, 4), Ci(0, -13, 4), L(0, -17, 0, -20), Tx(0, -6, 2.2, 'Δ'), Tx(0, -14, 2.2, 'Y')], '-T1'));
  {
    const hump = (y, up) => [1.25, 3.75, 6.25, 8.75].map((x) => Ar(x, y, 1.25, up ? 0 : 180, up ? 180 : 360));
    add('E-MBA-DK', GW, 'Biến áp điều khiển 1 pha', withTag([L(0, 0, 0, -8), L(10, 0, 10, -8), ...hump(-8, false), L(0, -10.2, 10, -10.2, { lw: 0.35 }), L(0, -11, 10, -11, { lw: 0.35 }), ...hump(-13.2, true), L(0, -13.2, 0, -21), L(10, -13.2, 10, -21)], '-T1'));
  }
  {
    const conv = (top, bot, topL, botL, inner) => [Pl(rect(-5, -5, 25, -25), true), ...P3.slice(0, top.length).map((x) => L(x, 0, x, -5)), ...P3.slice(0, bot.length).map((x) => L(x, -25, x, -30)), ...pins(topL, P3, 0), ...pins(botL, P3, -30, true), ...inner];
    add('E-BIENTAN', GW, 'Biến tần (VFD)', withTag(conv([0, 1, 2], [0, 1, 2], ['L1', 'L2', 'L3'], ['U', 'V', 'W'], [L(-5, -25, 25, -5), Tx(2, -9.5, 2.6, '3~'), Tx(18, -20.5, 2.6, 'f~')]), '-T1'));
    add('E-KHOIDONGMEM', GW, 'Khởi động mềm (soft starter)', withTag(conv([0, 1, 2], [0, 1, 2], ['L1', 'L2', 'L3'], ['T1', 'T2', 'T3'], [Pl([[0, -21], [8, -9], [20, -9]])]), '-T1'));
    add('E-NGUON-24VDC', GW, 'Bộ nguồn AC/DC 24 V', withTag(conv([0, 1], [0, 1], ['L', 'N'], ['+', '−'], [L(-5, -25, 25, -5), Tx(3, -10, 3, '~'), Tx(17, -20, 3, '='), Tx(17, -9, 2, '24V', 1, 2)]), '-G1'));
  }
  add('E-TUBU-3P', GW, 'Tụ bù 3 pha (đấu sao)', withTag([...P3.map((x) => L(x, 0, x, -4.5)), ...P3.flatMap((x) => [L(x - 2.5, -4.5, x + 2.5, -4.5), L(x - 2.5, -5.5, x + 2.5, -5.5), L(x, -5.5, x, -9)]), L(0, -9, 20, -9)], '-C1'));
  add('E-CHONGSET', GW, 'Chống sét lan truyền (SPD)', withTag([L(0, 0, 0, -3), Pl(rect(-1.5, -3, 1.5, -9), true), Pl([[-2.6, -8], [-1.2, -8], [1.2, -4], [2.6, -4]]), L(0, -9, 0, -12), L(-3, -12, 3, -12), L(-2, -13, 2, -13), L(-1, -14, 1, -14)], '-F3'));
  add('E-THANHCAI', GW, 'Thanh cái L1 L2 L3 N PE', [...['L1', 'L2', 'L3', 'N', 'PE'].flatMap((t, i) => [L(0, -i * 5, 60, -i * 5, { lw: 0.7, lt: t === 'PE' ? 'DASHDOT' : 'BYLAYER' }), Tx(-1.5, -i * 5, 2, t, 2, 2)])]);
  add('E-CAUDAU', GW, 'Cầu đấu dây (terminal)', withTag([L(0, 0, 0, -3), Pl(rect(-1.5, -3, 1.5, -7), true), Ci(0, -5, 0.8), L(0, -7, 0, -10)], '-X1'));
  add('E-OCAM-CN', GW, 'Ổ cắm – phích cắm công nghiệp', withTag([L(0, 0, 0, -4), Ar(0, -6, 2, 0, 180), Pl(rect(-0.6, -5.4, 0.6, -7.6), true), Ha([rect(-0.6, -5.4, 0.6, -7.6)], 'SOLID', 1), L(0, -7.6, 0, -10)], '-X1'));

  // ---------- Điều khiển ----------
  const GK = 'Điện công nghiệp — điều khiển';
  add('E-TD-NO', GK, 'Tiếp điểm phụ thường mở (dọc)', withTag([...vc('no'), ...pins(['13'], [0], 0), ...pins(['14'], [0], -10, true)], '-K1'));
  add('E-TD-NC', GK, 'Tiếp điểm phụ thường đóng (dọc)', withTag([...vc('nc'), ...pins(['21'], [0], 0), ...pins(['22'], [0], -10, true)], '-K1'));
  add('E-TD-DAO', GK, 'Tiếp điểm chuyển mạch (dọc)', withTag(V([L(0, 0, 3.5, 0), L(3.5, 0, 7, 1.6), L(6.5, 2.5, 10, 2.5), L(6.5, 2.5, 6.5, 1.2), L(6.5, -2.5, 10, -2.5), L(6.5, -2.5, 6.5, 0.2)]), '-K1'));
  add('E-NN-NO', GK, 'Nút nhấn thường mở (Start)', withTag(vc('no', null, 'push'), '-S1'));
  add('E-NN-NC', GK, 'Nút nhấn thường đóng (Stop)', withTag(vc('nc', null, 'push'), '-S2'));
  add('E-DUNGKHAN', GK, 'Nút dừng khẩn cấp (nấm, có chốt)', withTag(vc('nc', null, 'estop'), '-S0'));
  add('E-CTXOAY', GK, 'Công tắc xoay (chuyển mạch tay)', withTag(vc('no', null, 'turn'), '-S3'));
  add('E-CTXOAY-3VT', GK, 'Công tắc xoay 3 vị trí (Tay–0–Tự động)', withTag([...vc('no', null, 'turn'), ...mv(vc('no'), 10), L(-1.15, -4.8, 8.85, -4.8, DASH), Tx(0.6, 1.6, 1.4, 'MAN', 0, 2), Tx(10.6, 1.6, 1.4, 'AUTO', 0, 2)], '-S3'));
  add('E-CTCHIAKHOA', GK, 'Công tắc chìa khoá', withTag(vc('no', null, 'key'), '-S4'));
  add('E-HANHTRINH-NO', GK, 'Công tắc hành trình thường mở', withTag(vc('no', null, 'limit'), '-B1'));
  add('E-HANHTRINH-NC', GK, 'Công tắc hành trình thường đóng', withTag(vc('nc', null, 'limit'), '-B1'));
  add('E-TD-TON-NO', GK, 'Tiếp điểm thường mở đóng chậm (TON)', withTag(vc('no', null, 'ton'), '-K2'));
  add('E-TD-TON-NC', GK, 'Tiếp điểm thường đóng mở chậm (TON)', withTag(vc('nc', null, 'ton'), '-K2'));
  add('E-TD-TOF-NO', GK, 'Tiếp điểm thường mở mở chậm (TOF)', withTag(vc('no', null, 'tof'), '-K2'));
  add('E-TD-TOF-NC', GK, 'Tiếp điểm thường đóng đóng chậm (TOF)', withTag(vc('nc', null, 'tof'), '-K2'));
  const coil = (extra, labels = true) => [L(0, 0, 0, -3.5), Pl(rect(-3, -3.5, 3, -6.5), true), L(0, -6.5, 0, -10), ...(labels ? [Tx(0.6, -1.6, 1.4, 'A1', 0, 2), Tx(0.6, -8.4, 1.4, 'A2', 0, 2)] : []), ...(extra || [])];
  add('E-CUONDAY-K', GK, 'Cuộn dây công tắc tơ / rơle (dọc)', withTag(coil(), '-K1', { x: -4.5, y: -5 }));
  add('E-CUONDAY-TON', GK, 'Cuộn dây rơle thời gian đóng chậm (TON)', withTag(coil([Pl(rect(-6.5, -3.5, -3, -6.5), true), L(-6.5, -3.5, -3, -6.5), L(-6.5, -6.5, -3, -3.5)]), '-K2'));
  add('E-CUONDAY-TOF', GK, 'Cuộn dây rơle thời gian mở chậm (TOF)', withTag(coil([Pl(rect(-6.5, -3.5, -3, -6.5), true), Ha([rect(-6.5, -3.5, -3, -6.5)], 'SOLID', 1)]), '-K2'));
  add('E-VANDIENTU', GK, 'Cuộn van điện từ', withTag(coil([L(-3, -6.5, 3, -3.5)]), '-Y1', { x: -4.5, y: -5 }));
  add('E-PHANH', GK, 'Phanh điện từ', withTag(coil([Pl(rect(3, -3.5, 6.5, -6.5), true), Tx(4.75, -5, 1.8, 'B')]), '-Y2', { x: -4.5, y: -5 }));
  add('E-DIENTROSUOI', GK, 'Điện trở sưởi (gia nhiệt)', withTag([L(0, 0, 0, -2), Pl(rect(-2, -2, 2, -8), true), L(-2, -3.5, 2, -3.5), L(-2, -5, 2, -5), L(-2, -6.5, 2, -6.5), L(0, -8, 0, -10)], '-E1'));
  add('E-DENBAO-D', GK, 'Đèn báo (dọc, X1/X2)', withTag([L(0, 0, 0, -2.5), Ci(0, -5, 2.5), L(-1.77, -3.23, 1.77, -6.77), L(-1.77, -6.77, 1.77, -3.23), L(0, -7.5, 0, -10), Tx(0.6, -1.4, 1.4, 'X1', 0, 2), Tx(0.6, -8.6, 1.4, 'X2', 0, 2)], '-H1', { x: -4, y: -5 }));
  add('E-COI-D', GK, 'Còi báo (dọc)', withTag([L(0, 0, 0, -3), Pl([[-3, -3], [3, -3], [1.5, -7], [-1.5, -7]], true), L(0, -7, 0, -10)], '-H2'));
  add('E-CHUONG-D', GK, 'Chuông báo (dọc)', withTag([L(0, 0, 0, -3), L(-3, -3, 3, -3), Ar(0, -3, 3, 180, 360), L(0, -6, 0, -10)], '-H3'));

  // ---------- Cảm biến & thiết bị trường ----------
  const GS = 'Điện công nghiệp — cảm biến';
  add('E-CB-TIEMCAN', GS, 'Cảm biến tiệm cận điện cảm (NO)', withTag(vc('no', null, 'prox'), '-B2'));
  add('E-CB-DIENDUNG', GS, 'Cảm biến tiệm cận điện dung (NO)', withTag(vc('no', null, 'cap'), '-B3'));
  add('E-CB-QUANG', GS, 'Cảm biến quang điện (NO)', withTag(vc('no', null, 'photo'), '-B4'));
  add('E-CB-APSUAT', GS, 'Công tắc áp suất (NO)', withTag(vc('no', null, 'pressure'), '-B5'));
  add('E-CB-NHIET', GS, 'Công tắc nhiệt độ / thermostat (NC)', withTag(vc('nc', null, 'temp'), '-B6'));
  add('E-CB-PHAO', GS, 'Công tắc phao (NO)', withTag(vc('no', null, 'float'), '-B7'));
  add('E-CB-MUC', GS, 'Công tắc mức (NO)', withTag(vc('no', null, 'level'), '-B8'));
  add('E-CB-LUULUONG', GS, 'Công tắc lưu lượng (NO)', withTag(vc('no', null, 'flow'), '-B9'));
  {
    const tx3 = (label) => [Pl(rect(-4, -2, 4, -10), true), Tx(0, -6, 2.4, label), ...[-2, 0, 2].map((x, i) => L(x, -10, x, -14)), Tx(-2, -15.4, 1.2, 'BN'), Tx(0, -15.4, 1.2, 'BK'), Tx(2, -15.4, 1.2, 'BU')];
    add('E-CB-4-20MA', GS, 'Bộ chuyển đổi tín hiệu 4–20 mA (2 dây)', withTag([Pl(rect(-4, -2, 4, -10), true), Tx(0, -5, 1.8, '4–20'), Tx(0, -7.5, 1.6, 'mA'), L(-2, -10, -2, -14), L(2, -10, 2, -14), Tx(-2, -15.4, 1.4, '+'), Tx(2, -15.4, 1.4, '−')], '-B10'));
    add('E-CB-PNP', GS, 'Cảm biến 3 dây PNP (BN/BK/BU)', withTag(tx3('PNP'), '-B11'));
    add('E-CB-NPN', GS, 'Cảm biến 3 dây NPN (BN/BK/BU)', withTag(tx3('NPN'), '-B12'));
  }
  add('E-ENCODER', GS, 'Bộ mã hoá vòng quay (encoder)', withTag([Ci(0, -6, 4), Tx(0, -6, 2.4, 'G'), L(-4.5, -6, -6.5, -6), ...[-2, 0, 2].map((x) => L(x, -9.5 - (x === 0 ? 0.5 : 0), x, -14)), Tx(-2, -15.4, 1.2, 'A'), Tx(0, -15.4, 1.2, 'B'), Tx(2, -15.4, 1.2, 'Z')], '-B13'));

  // ---------- Đo lường & PLC ----------
  const GM = 'Điện công nghiệp — đo lường & PLC';
  const meter = (t, h = 2.2) => [L(0, 0, 0, -2), Ci(0, -5, 3), Tx(0, -5, h, t), L(0, -8, 0, -10)];
  add('E-DH-AMPE', GM, 'Ampe kế (dọc)', withTag(meter('A'), '-P1'));
  add('E-DH-VON', GM, 'Vôn kế (dọc)', withTag(meter('V'), '-P2'));
  add('E-DH-TANSO', GM, 'Tần số kế (Hz)', withTag(meter('Hz', 1.8), '-P3'));
  add('E-DH-COSPHI', GM, 'Đồng hồ hệ số công suất (cos φ)', withTag(meter('cosφ', 1.3), '-P4'));
  add('E-DH-GIO', GM, 'Bộ đếm giờ chạy (h)', withTag([L(0, 0, 0, -2), Pl(rect(-3, -2, 3, -8), true), Tx(0, -5, 2.2, 'h'), L(0, -8, 0, -10)], '-P5'));
  add('E-DH-DANANG', GM, 'Đồng hồ đa năng (power meter)', withTag([...P4.map((x) => L(x, 0, x, -4)), Pl(rect(-3, -4, 33, -14), true), Tx(15, -9, 2.6, 'PM  U I P Q cosφ'), ...pins(['L1', 'L2', 'L3', 'N'], P4, 0)], '-P6'));
  add('E-ROLE-PHA', GM, 'Rơle bảo vệ mất pha / điện áp', withTag([...P3.map((x) => L(x, 0, x, -4)), Pl(rect(-3, -4, 23, -12), true), Tx(10, -8, 2.4, '3~  U<  U>'), L(5, -12, 5, -16), L(15, -12, 15, -16), Tx(5.6, -17.4, 1.4, '11', 0, 2), Tx(15.6, -17.4, 1.4, '14', 0, 2)], '-K9'));
  {
    const plc = (title, n, prefix, left, extra) => {
      const H = 8 + n * 5, out = [Pl(rect(0, 0, 26, -H), true), Tx(13, -3, 2.4, title)];
      for (let i = 0; i < n; i++) {
        const y = -7 - i * 5; const t = prefix(i);
        if (left) out.push(L(-6, y, 0, y), Tx(1.2, y, 1.8, t, 0, 2), Ci(-6, y, 0.6)); else out.push(L(26, y, 32, y), Tx(24.8, y, 1.8, t, 2, 2), Ci(32, y, 0.6));
      }
      return [...out, ...(extra || [])];
    };
    add('E-PLC-DI8', GM, 'PLC – mô-đun vào số 8 kênh (DI)', withTag(plc('DI 8×24VDC', 8, (i) => 'I0.' + i, true, [L(26, -7, 32, -7), Tx(24.8, -7, 1.8, 'M', 2, 2)]), '-A1', { x: -8, y: 1.5 }));
    add('E-PLC-DO8', GM, 'PLC – mô-đun ra số 8 kênh (DO)', withTag(plc('DO 8×24VDC', 8, (i) => 'Q0.' + i, false, [L(-6, -7, 0, -7), Tx(1.2, -7, 1.8, 'L+', 0, 2), L(-6, -12, 0, -12), Tx(1.2, -12, 1.8, 'M', 0, 2)]), '-A2', { x: -8, y: 1.5 }));
    add('E-PLC-AI4', GM, 'PLC – mô-đun vào tương tự 4 kênh (AI)', withTag(plc('AI 4×4–20mA', 8, (i) => 'AI' + (i >> 1) + (i % 2 ? '−' : '+'), true), '-A3', { x: -8, y: 1.5 }));
    add('E-PLC-AO2', GM, 'PLC – mô-đun ra tương tự 2 kênh (AO)', withTag(plc('AO 2×0–10V', 4, (i) => 'AO' + (i >> 1) + (i % 2 ? '−' : '+'), false), '-A4', { x: -8, y: 1.5 }));
    add('E-PLC-CPU', GM, 'PLC – CPU (nguồn 24 VDC, mạng)', withTag([Pl(rect(0, 0, 30, -26), true), Tx(15, -4, 2.6, 'CPU'), L(-6, -10, 0, -10), Tx(1.2, -10, 1.8, 'L+', 0, 2), L(-6, -15, 0, -15), Tx(1.2, -15, 1.8, 'M', 0, 2), L(-6, -20, 0, -20), Tx(1.2, -20, 1.8, 'PE', 0, 2),
      Pl(rect(24, -14, 30, -20), true), Tx(27, -17, 1.4, 'ETH'), Pl(rect(24, -21, 30, -25), true), Tx(27, -23, 1.3, 'RS485')], '-A0', { x: -8, y: 1.5 }));
    add('E-HMI', GM, 'Màn hình HMI', withTag([Pl(rect(0, 0, 30, -20), true), Pl(rect(3, -3, 27, -15), true), Tx(15, -9, 2.6, 'HMI'), Tx(15, -17.5, 1.4, '24VDC  ETH')], '-A5', { x: -2, y: 1.5 }));
  }

  /* =====================================================================
     CẤP THOÁT NƯỚC
     – Sơ đồ (van, phụ kiện, thiết bị trên ống): vẽ ngang, đầu ống vào (0,0), ra (10,0); thiết bị gắn trên ống (đồng hồ, xả khí…) chân tại (0,0).
     – Thiết bị vệ sinh mặt bằng: kích thước thật (mm), điểm chèn giữa cạnh áp tường (tường ở y = 0, thiết bị nhô về phía +y).
     ===================================================================== */
  const Att = (tag, prompt, def, x, y, h, ha = 0, va = 2) => base({ type: 'attdef', tag, prompt, def, p: { x, y }, h, rot: 0, ha, va });
  const El = (cx, cy, mx, my, ratio, o) => base(Object.assign({ type: 'ellipse', c: { x: cx, y: cy }, maj: { x: mx, y: my }, ratio, t1: 0, t2: Math.PI * 2 }, o));
  const K90 = Math.tan(Math.PI / 8); // độ phình cung 90°
  const rrect = (x1, y1, x2, y2, r) => [[x1 + r, y1], [x2 - r, y1, K90], [x2, y1 + r], [x2, y2 - r, K90], [x2 - r, y2], [x1 + r, y2, K90], [x1, y2 - r], [x1, y1 + r, K90]];
  const TA = [[2.5, 2], [2.5, -2], [5, 0]], TB = [[7.5, 2], [7.5, -2], [5, 0]], TD = [[3, -2.5], [7, -2.5], [5, 0]];
  /** Thân van hai tam giác (nơ) + ống hai đầu; fa/fb: tô đặc tam giác trái/phải */
  const bow = (fa, fb) => [L(0, 0, 2.5, 0), L(7.5, 0, 10, 0), Pl(TA, true), Pl(TB, true), ...(fa ? [Ha([TA], 'SOLID', 1)] : []), ...(fb ? [Ha([TB], 'SOLID', 1)] : [])];
  const stem = (h = 2.5) => L(5, 0, 5, h);
  const GV = 'Cấp thoát nước — van (sơ đồ)';
  add('W-VAN-CONG', GV, 'Van cổng (van chặn)', [...bow(), stem(3), L(3.5, 3, 6.5, 3)]);
  add('W-VAN-CAU', GV, 'Van cầu (van điều chỉnh lưu lượng)', [...bow(), ...dot(5, 0, 0.75)]);
  add('W-VAN-BI', GV, 'Van bi', [...bow(), Ci(5, 0, 1.3), stem(3), L(5, 3, 7.5, 3)]);
  add('W-VAN-BUOM', GV, 'Van bướm', [L(0, 0, 3, 0), L(7, 0, 10, 0), L(3, -2.5, 3, 2.5), L(7, -2.5, 7, 2.5), L(3.6, -2.1, 6.4, 2.1), ...dot(5, 0, 0.5), stem(3.8), L(4, 3.8, 6, 3.8)]);
  add('W-VAN-1CHIEU', GV, 'Van một chiều (dòng chảy trái → phải)', [...bow(false, true), ...arrowLine(3, 3.2, 7, 3.2, 1.2, 0.45)]);
  add('W-VAN-GIAMAP', GV, 'Van giảm áp', [...bow(), ...arrowLine(3, -3, 7.3, 3.2, 1.2, 0.45), Tx(5, -4.4, 1.4, 'PRV')]);
  add('W-VAN-ANTOAN', GV, 'Van an toàn (xả áp, lò xo)', [L(0, 0, 2.5, 0), Pl(TA, true), Pl(TD, true), L(5, -2.5, 5, -5), L(5, 0, 5, 1), Pl([[5, 1], [4, 1.6], [6, 2.4], [4, 3.2], [6, 4], [5, 4.6]]), L(3.8, 4.6, 6.2, 4.6)]);
  add('W-VAN-GOC', GV, 'Van góc', [L(0, 0, 2.5, 0), Pl(TA, true), Pl(TD, true), L(5, -2.5, 5, -5), stem(3), L(3.5, 3, 6.5, 3)]);
  add('W-VAN-3NGA', GV, 'Van ba ngả', [...bow(), Pl(TD, true), L(5, -2.5, 5, -5)]);
  add('W-VAN-PHAO', GV, 'Van phao (cấp nước bể)', [...bow(), stem(3), L(5, 3, 8.6, 5), Ci(10.2, 5.8, 1.6)]);
  add('W-VAN-DIENTU', GV, 'Van điện từ', [...bow(), stem(2.5), Pl(rect(3, 2.5, 7, 6), true), Tx(5, 4.25, 2, 'S')]);
  add('W-VAN-DONGCO', GV, 'Van điều khiển bằng động cơ', [...bow(), stem(2.5), Ci(5, 4.5, 2), Tx(5, 4.5, 2, 'M')]);
  add('W-VAN-XAKHI', GV, 'Van xả khí tự động', [L(0, 0, 0, 2), Pl(rect(-1.5, 2, 1.5, 5.5), true), Tx(0, 3.75, 1.6, 'A'), ...arrowLine(0, 5.5, 0, 8.5, 1.2, 0.45)]);
  add('W-VOI', GV, 'Vòi nước / vòi xả', [L(0, 0, 4, 0), Pl([[4, 0.8], [7.5, 0.8], [7.5, -2.5], [6.5, -2.5], [6.5, -0.8], [4, -0.8]], true), L(5.5, 0.8, 5.5, 2.5), L(4.3, 2.5, 6.7, 2.5)]);

  const GF = 'Cấp thoát nước — phụ kiện & thiết bị (sơ đồ)';
  add('W-YLOC', GF, 'Y lọc (lọc rác đường ống)', [L(0, 0, 3, 0), L(7, 0, 10, 0), Pl(rect(3, -1.5, 7, 1.5), true), L(4.5, -1.5, 7, -4), L(6.5, -1.5, 9, -4), L(7, -4, 9, -4), L(5.5, -1.5, 8, -4, DASH)]);
  add('W-DONGHO-NUOC', GF, 'Đồng hồ đo nước', [L(0, 0, 2.5, 0), L(7.5, 0, 10, 0), Ci(5, 0, 2.5), Tx(5, 0, 1.6, 'm³')]);
  add('W-DONGHO-AP', GF, 'Đồng hồ áp lực (gắn trên ống)', [L(0, 0, 0, 2.5), L(-0.8, 1.2, 0.8, 1.2), Ci(0, 5, 2.5), ...arrowLine(0, 5, 1.5, 6.5, 0.9, 0.35), Tx(0, 3.6, 1.2, 'P')]);
  add('W-NHIETKE', GF, 'Nhiệt kế (gắn trên ống)', [L(0, 0, 0, 2.5), Ci(0, 5, 2.5), Tx(0, 5, 2, 'T')]);
  add('W-CONGTAC-AP', GF, 'Công tắc áp lực (rơle áp)', [L(0, 0, 0, 2.5), Pl(rect(-2.5, 2.5, 2.5, 7.5), true), Tx(0, 5, 2, 'PS')]);
  add('W-KHOP-MEM', GF, 'Khớp nối mềm (chống rung)', [L(0, 0, 3, 0), L(7, 0, 10, 0), L(3, -2, 3, 2), L(7, -2, 7, 2), Pl([[3, 1.4, 0.45], [4.333, 1.4, -0.45], [5.667, 1.4, 0.45], [7, 1.4]]), Pl([[3, -1.4, 0.45], [4.333, -1.4, -0.45], [5.667, -1.4, 0.45], [7, -1.4]])]);
  add('W-MATBICH', GF, 'Mối nối mặt bích', [L(0, 0, 10, 0), L(4.5, -2.5, 4.5, 2.5), L(5.5, -2.5, 5.5, 2.5)]);
  add('W-RACCO', GF, 'Rắc co (mối nối ren tháo được)', [L(0, 0, 10, 0), L(4, -1.5, 4, 1.5), L(5, -2.2, 5, 2.2), L(6, -1.5, 6, 1.5)]);
  add('W-CONTHU', GF, 'Côn thu (nối chuyển bậc)', [L(0, 0, 3.5, 0), Pl([[3.5, 2], [6.5, 1], [6.5, -1], [3.5, -2]], true), L(6.5, 0, 10, 0)]);
  add('W-NUTBIT', GF, 'Nút bịt đầu ống', [L(0, 0, 5, 0), Pl(rect(5, -2, 5.8, 2), true), Ha([rect(5, -2, 5.8, 2)], 'SOLID', 1)]);
  add('W-BOM', GF, 'Bơm nước (dòng chảy trái → phải)', [L(0, 0, 2, 0), L(8, 0, 10, 0), Ci(5, 0, 3), Pl([[3.5, 2.598], [3.5, -2.598], [8, 0]], true)]);
  add('W-BOM-CHIM', GF, 'Bơm chìm (đặt trong bể/hố)', [L(0, 0, 2, 0), L(8, 0, 10, 0), Ci(5, 0, 3), Pl([[3.5, 2.598], [3.5, -2.598], [8, 0]], true), ...[-4.2, -5.2].map((y) => Pl([[1, y, 0.4], [3, y, -0.4], [5, y, 0.4], [7, y, -0.4], [9, y]]))]);
  add('W-BINH-TICHAP', GF, 'Bình tích áp (màng)', [L(0, 0, 0, 3), Pl([[-3, 6], [-3, 12, -1], [3, 12], [3, 6, -1]], true), L(-3, 9, 3, 9, DASH)]);
  add('W-CHIEU-DONG', GF, 'Mũi tên chiều dòng chảy', arrowLine(0, 0, 10, 0, 2.5, 0.9));
  add('W-DODOC', GF, 'Độ dốc ống (mũi tên + ghi chú)', [...arrowLine(0, 0, 14, 0, 2.5, 0.9), Att('DOC', 'Độ dốc', 'i = 2%', 7, 1.2, 2.5, 1, 0)]);
  add('W-ONG-LEN', GF, 'Ống đi lên (hướng về người nhìn)', [L(0, 0, 7.5, 0), Ci(10, 0, 2.5), ...dot(10, 0, 0.6)]);
  add('W-ONG-XUONG', GF, 'Ống đi xuống (ra xa người nhìn)', [L(0, 0, 10, 0), Ci(10, 0, 2.5)]);
  const riser = (k, d, def, mark) => add('W-ONGDUNG-' + k, GF, d, [Ci(0, 0, 2.5), ...(mark || []), Att('TAG', 'Số hiệu ống đứng', def, 3.5, 0, 2.5, 0, 2)]);
  riser('CN', 'Ống đứng cấp nước lạnh', 'CN1');
  riser('NN', 'Ống đứng cấp nước nóng', 'NN1', [Ci(0, 0, 1.4)]);
  riser('TX', 'Ống đứng thoát nước xí (nước đen)', 'TX1', [...dot(0, 0, 1.2)]);
  riser('TR', 'Ống đứng thoát nước rửa (nước xám)', 'TR1', [L(-1.77, -1.77, 1.77, 1.77)]);
  riser('TM', 'Ống đứng thoát nước mưa', 'TM1', [L(-2.5, 0, 2.5, 0)]);
  riser('TH', 'Ống đứng thông hơi', 'TH1', [L(-1.77, -1.77, 1.77, 1.77), L(-1.77, 1.77, 1.77, -1.77)]);

  // ---------- Thiết bị vệ sinh, mặt bằng (mm) ----------
  const GT = 'Cấp thoát nước — thiết bị vệ sinh (mặt bằng)';
  add('W-XI-BET', GT, 'Bồn cầu bệt 380×700', [Pl(rrect(-250, 0, 250, 180, 30), true), El(0, 430, 0, 270, 0.7), El(0, 455, 0, 195, 0.66, THIN)]);
  add('W-XI-XOM', GT, 'Xí xổm 430×560', [Pl([[-215, 0], [215, 0], [215, 345, 1], [-215, 345]], true), El(0, 340, 0, 160, 0.56), Pl(rrect(-175, 110, -95, 300, 20), true, THIN), Pl(rrect(95, 110, 175, 300, 20), true, THIN)]);
  add('W-LAVABO', GT, 'Chậu rửa mặt (lavabo) 550×450', [Pl([[-275, 0], [275, 0], [275, 175, 1], [-275, 175]], true), El(0, 240, 205, 0, 0.72), Ci(0, 70, 22), Ci(0, 240, 18, THIN)]);
  add('W-LAVABO-BAN', GT, 'Bàn đá lavabo 1200×550 (chậu âm, kéo giãn bề rộng)', { ents: [Pl(rect(-600, 0, 600, 550), true), El(0, 300, 220, 0, 0.7), Ci(0, 80, 22), Ci(0, 300, 18, THIN)], dyn: { stretch: { p1: { x: -600, y: 0 }, p2: { x: 600, y: 0 }, frame: { minx: 400, maxx: 601, miny: -1, maxy: 551 } } } });
  add('W-TIEU-NAM', GT, 'Bồn tiểu nam treo tường 360×350', [Pl([[-180, 0], [180, 0], [180, 170, 1], [-180, 170]], true), Pl([[-130, 40], [130, 40], [130, 170, 1], [-130, 170]], true, THIN), Ci(0, 200, 15, THIN)]);
  add('W-TIEU-NU', GT, 'Bồn vệ sinh nữ (bidet) 360×560', [Pl(rrect(-180, 0, 180, 100, 20), true), El(0, 340, 0, 220, 0.8), El(0, 360, 0, 150, 0.7, THIN), Ci(0, 220, 18, THIN)]);
  for (const [w, dpt] of [[1500, 700], [1700, 750]]) {
    const a = w / 2; add(`W-BONTAM-${w}`, GT, `Bồn tắm ${w}×${dpt}`, [Pl(rect(-a, 0, a, dpt), true), Pl(rrect(-a + 60, 60, a - 60, dpt - 60, 150), true), Ci(-a + 200, dpt / 2, 25, THIN), Ci(-a + 30, dpt / 2, 18)]);
  }
  for (const s of [800, 900, 1000]) {
    const a = s / 2; add(`W-KHAYTAM-${s}`, GT, `Khay tắm đứng ${s}×${s}`, [Pl(rect(-a, 0, a, s), true), L(-a, 0, a, s, THIN), L(a, 0, -a, s, THIN), Ci(0, a, 40), Ci(0, 80, 30)]);
  }
  add('W-SEN', GT, 'Sen tắm (bát sen)', [Ci(0, 0, 60), ...Array.from({ length: 8 }, (_, i) => { const t = i * Math.PI / 4; return L(75 * Math.cos(t), 75 * Math.sin(t), 105 * Math.cos(t), 105 * Math.sin(t), THIN); })]);
  add('W-CHAUBEP-1', GT, 'Chậu rửa bát một hố 800×500', [Pl(rect(-400, 0, 400, 500), true), Pl(rrect(-330, 90, 230, 450, 50), true), Ci(-50, 270, 30, THIN), Ci(320, 120, 22), Pl(rect(260, 200, 370, 450), true, THIN)]);
  add('W-CHAUBEP-2', GT, 'Chậu rửa bát hai hố 1200×500', [Pl(rect(-600, 0, 600, 500), true), Pl(rrect(-540, 90, -40, 450, 50), true), Pl(rrect(40, 90, 540, 450, 50), true), Ci(-290, 270, 30, THIN), Ci(290, 270, 30, THIN), Ci(0, 50, 22)]);
  add('W-MAYGIAT', GT, 'Máy giặt 600×600', [Pl(rect(-300, 0, 300, 600), true), Ci(0, 320, 220), Ci(0, 320, 170, THIN), L(-300, 80, 300, 80, THIN)]);
  add('W-BINHNL-30', GT, 'Bình nóng lạnh 30 L (treo tường)', [Pl(rrect(-370, 0, 370, 330, 140), true), Tx(0, 165, 90, 'BNL')]);
  add('W-BONNUOC-1000', GT, 'Bồn nước inox 1000 L nằm ngang (Ø960×1600)', [Pl(rect(-800, 0, 800, 960), true), L(-760, 0, -760, 960), L(760, 0, 760, 960), Ci(0, 480, 150, THIN), L(-800, 480, 800, 480, CEN)]);
  add('W-PHEUTHU', GT, 'Phễu thu sàn 150×150', [Pl(rect(-75, -75, 75, 75), true), Ci(0, 0, 50), L(-50, 0, 50, 0, THIN), L(0, -50, 0, 50, THIN), L(-35, -35, 35, 35, THIN), L(-35, 35, 35, -35, THIN)]);
  add('W-CAUCHANRAC', GT, 'Cầu chắn rác / phễu thu mái Ø200', [Ci(0, 0, 100), Ci(0, 0, 60, THIN), ...Array.from({ length: 8 }, (_, i) => { const t = i * Math.PI / 4; return L(60 * Math.cos(t), 60 * Math.sin(t), 100 * Math.cos(t), 100 * Math.sin(t), THIN); })]);
  add('W-THONGTAC', GT, 'Ống kiểm tra / thông tắc (CO)', [Ci(0, 0, 55), L(-39, -39, 39, 39), L(-39, 39, 39, -39), Tx(0, -110, 60, 'CO')]);
  for (const a of [600, 800, 1000]) {
    const o = a / 2 + 110, i = a / 2;
    add(`W-HOGA-${a}`, GT, `Hố ga ${a}×${a} (tường 110)`, [Pl(rect(-o, -o, o, o), true), Pl(rect(-i, -i, i, i), true), Ha([rect(-o, -o, o, o), rect(-i, -i, i, i)], 'ANSI31', 10), L(-i, -i, i, i, THIN), L(-i, i, i, -i, THIN)]);
  }
  {
    const Lx = 2500, W = 1500, t = 220; const xo = Lx + 2 * t, yo = W + 2 * t;
    const p1 = t + Lx / 2, p2 = t + Lx * 3 / 4;
    const ents = [Pl(rect(0, 0, xo, yo), true), Pl(rect(t, t, t + Lx, t + W), true), Pl(rect(p1, t, p1 + 110, t + W), true), Pl(rect(p2, t, p2 + 110, t + W), true),
      Ha([rect(0, 0, xo, yo), rect(t, t, t + Lx, t + W)], 'ANSI31', 20), L(p1, t + W / 2 - 100, p1 + 110, t + W / 2 + 100, THIN), L(p2, t + W / 2 - 100, p2 + 110, t + W / 2 + 100, THIN),
      ...arrowLine(-400, yo / 2, 0, yo / 2, 120, 45), Tx(t + Lx / 4, t + W / 2, 150, '1'), Tx(p1 + 110 + (p2 - p1 - 110) / 2, t + W / 2, 150, '2'), Tx(p2 + 110 + (t + Lx - p2 - 110) / 2, t + W / 2, 150, '3')];
    add('W-BETUHOAI-3N', GT, 'Bể tự hoại 3 ngăn 2500×1500 (thông thuỷ, tường 220)', ents);
  }

  /** Số ký hiệu theo nhóm (để kiểm tra) */
  CAD.Symbols = { count: () => Object.keys(LIB).length, groups: () => [...new Set(Object.values(LIB).map((v) => v.group))] };
})(globalThis.CAD);
