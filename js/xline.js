/* CADIQQ 2D - Đường thẳng vô hạn: XLINE (hai phía), RAY (một phía).
   Là đối tượng 'line' có cờ inf ('x' | 'r') và điểm gốc o; đầu vô hạn đặt cách gốc INF nên cắt, offset, bắt giao điểm dùng chung mã với đoạn thẳng.
   Khung bao bản vẽ bỏ qua; khi vẽ thì cắt quanh vùng nhìn thấy (số thực 32 bit, nét đứt).
   giữ JS: vài phép cộng vectơ cho từng đối tượng, gọi lẻ khi vẽ và sửa; gọi sang Rust tốn hơn chính phép tính */
(function (CAD) {
  'use strict';
  const E = CAD.E, G = CAD.G, INF = 1e8, BIG = 0.6 * INF;
  const X = CAD.Xline = {
    INF, seen: false, // seen: phiên này đã gặp đường vô hạn (chỉ khi đó mới phải lọc khung bao)
    make: (o, u, ray) => { const d = G.norm(u); X.seen = true; return { type: 'line', inf: ray ? 'r' : 'x', o: G.copy(o), p1: ray ? G.copy(o) : G.add(o, G.mul(d, -INF)), p2: G.add(o, G.mul(d, INF)) }; },
    dir: (e) => G.norm(G.sub(e.p2, e.p1)),
    /** Khung quá lớn: của đường vô hạn, hoặc khối có đường vô hạn bên trong */
    big: (b) => X.seen && (b.maxx - b.minx > BIG || b.maxy - b.miny > BIG),
    set(e, o, u) { const q = X.make(o, u, e.inf === 'r'); e.o = q.o; e.p1 = q.p1; e.p2 = q.p2; return e; },
    /** Sau khi sửa hai đầu: còn mấy đầu vô hạn thì là XLINE, RAY hay đoạn thẳng. true: có đổi */
    fix(e) {
      if (!e.inf) return false; const a = G.dist(e.p1, e.o) > INF / 4, b = G.dist(e.p2, e.o) > INF / 4, u = X.dir(e), was = [e.inf, e.o.x, e.o.y, e.p1.x, e.p1.y, e.p2.x, e.p2.y].join();
      if (a && b) { const m = G.mid(e.p1, e.p2); e.inf = 'x'; X.set(e, Math.abs(G.dist(e.p1, e.o) - G.dist(e.p2, e.o)) < 1e-3 && G.dist(m, e.o) < 1e-6 ? e.o : m, u); }
      else if (a || b) { e.inf = 'r'; X.set(e, a ? e.p2 : e.p1, a ? G.mul(u, -1) : u); }
      else { delete e.inf; delete e.o; return true; }
      return [e.inf, e.o.x, e.o.y, e.p1.x, e.p1.y, e.p2.x, e.p2.y].join() !== was;
    },
    /** Cuối mỗi lệnh: đường vô hạn vừa bị cắt ngắn đổi thành tia hoặc đoạn thẳng */
    tidy(d) { if (!X.seen) return; for (const e of d.entities) if (e.inf) { const c = E.clone(e); if (X.fix(c)) { if (d.touch) d.touch(e); delete e.inf; delete e.o; Object.assign(e, c); } } },
    /** Các đường gấp khúc thẳng [x, y…] để gửi GPU, từ gốc ra từng phía (nét đứt chạy liên tục từ gốc): gần gốc dày, xa thưa, nên sai số 32 bit không lớn hơn của đối tượng khác ở cùng chỗ */
    cut(e) { const u = X.dir(e), half = (k) => { const L = [e.o.x, e.o.y]; for (let s = 100; s <= INF * 1.5; s *= 10) L.push(e.o.x + k * s * u.x, e.o.y + k * s * u.y); return L; }; return e.inf === 'x' ? [half(1), half(-1)] : [half(1)]; },
    /** Đoạn nằm trong vùng nhìn b (rộng gấp vài lần), đầu đoạn rơi đúng chu kỳ nét đứt tot tính từ gốc; null: không thấy */
    seg(e, b, tot) {
      const u = X.dir(e), c = { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2 }, h = 2 * Math.hypot(b.maxx - b.minx, b.maxy - b.miny), t = G.dot(G.sub(c, e.o), u); if (!isFinite(t)) return null;
      let t0 = t - h; const t1 = t + h; if (tot > 0) t0 = Math.floor(t0 / tot) * tot; if (e.inf === 'r') { if (t1 <= 0) return null; t0 = Math.max(0, t0); } return Object.assign({}, e, { inf: undefined, p1: G.add(e.o, G.mul(u, t0)), p2: G.add(e.o, G.mul(u, t1)) });
    },
  };
  /** Đoạn để in, xuất SVG trong vùng b: nét đứt chạy từ gốc theo chu kỳ của kiểu đường */
  X.plot = (e, b, d) => { const l = CAD.LINETYPES[d.ltOf(e)]; return X.seg(e, b, l && l.pat.length ? l.pat.reduce((a, v) => a + Math.max(Math.abs(v) * d.ltscale * (e.lts || 1), 0.1), 0) : 0); };
  /** Tên loại đối tượng để hiện cho người dùng */
  E.typeName = (e) => (e.inf === 'x' ? 'Đường dựng (XLINE)' : e.inf ? 'Tia (RAY)' : E.TYPE_NAMES[e.type]);
  const b0 = { bbox: E.bbox, transform: E.transform, snapPts: E.snapPts, grips: E.grips, moveGrip: E.moveGrip, inRect: E.inRect };
  E.bbox = (e, doc) => { if (e.inf) X.seen = true; return b0.bbox(e, doc); };
  E.transform = (e, m) => { if (!e.inf) return b0.transform(e, m); const o = CAD.M.apply(m, e.o); b0.transform(e, m); return X.set(e, o, X.dir(e)); };
  E.snapPts = (e, doc) => { if (!e.inf) return b0.snapPts(e, doc); const s = { end: [], mid: [], cen: [], qua: [], node: [], ins: [] }; s[e.inf === 'r' ? 'end' : 'mid'].push(e.o); return s; };
  E.grips = (e, doc) => (e.inf ? [e.o] : b0.grips(e, doc));
  E.moveGrip = (e, i, p, doc) => (e.inf ? X.set(e, p, X.dir(e)) : b0.moveGrip(e, i, p, doc));
})(globalThis.CAD = globalThis.CAD || {});
