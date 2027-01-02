/* CADIQQ 2D - Đa tuyến có bề rộng → đường bao: các đa tuyến kín viền đúng phần tô (đoạn thẳng, cung thật), phần chồng nhau được hợp lại. Phần tính: rust/glkern/src/wop.rs */
(function (CAD) {
  'use strict';
  const E = CAD.E;
  /** Đường bao của đa tuyến có bề rộng: { loops: [đa tuyến kín], thin: [đa tuyến nét mảnh của các cạnh bề rộng 0], bad: số vòng hỏng }, null: không có bề rộng */
  function outline(e) {
    if (!E.PW.has(e)) return null; const R = CAD.Curves.kern(E.PW.pack([5], e), 'wid_run'); if (!R.length) throw new Error('WebAssembly: glkern'); let i = 1;
    const list = (closed) => Array.from({ length: R[i++] }, () => { const pts = []; for (let n = R[i++]; n--; i += 3) pts.push({ x: R[i], y: R[i + 1], b: R[i + 2] }); return { type: 'pline', closed, pts }; }), loops = list(true), thin = list(false);
    return { loops: loops.map((l) => [E.area(l), l]).sort((a, b) => b[0] - a[0]).map((x) => x[1]), thin, bad: R[0] };
  }
  CAD.WidePath = { outline };
})(globalThis.CAD = globalThis.CAD || {});
