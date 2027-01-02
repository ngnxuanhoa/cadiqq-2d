/* CADIQQ 2D - Tự suy ra ràng buộc hình học lúc vẽ, sửa (CONSTRAINTINFER): điểm bấm bằng bắt điểm → trùng điểm, điểm trên nét, vuông góc, tiếp tuyến;
   nét vẽ nối tiếp → trùng điểm; nét nằm đúng ngang, đứng → ngang, đứng; RECTANG → song song, vuông góc; FILLET → trùng điểm, tiếp tuyến (bán kính 0: trùng điểm); CHAMFER → trùng điểm.
   Loại nào được suy ra: CONSTRAINTSETTINGS (Cons.cset().inf).
   Chỉ dò quanh điểm vừa bấm và đối tượng vừa tạo; xét thừa, thiếu bằng bộ giải Rust (Cons.addSure). Hình không đổi. */
(function (CAD) {
  'use strict';
  const G = CAD.G, TOUCH = new Set(['end', 'mid', 'cen', 'ins', 'nea', 'per', 'tan']);
  const DRAW = new Set(['LINE', 'PLINE', 'RECTANG', 'CIRCLE', 'ARC', 'ELLIPSE', 'SPLINE', 'POLYGON', 'FILLET', 'CHAMFER', 'MOVE', 'COPY', 'STRETCH', 'GRIP']); // AutoCAD không suy ra ở SCALE, MIRROR, OFFSET, BREAK, TRIM, EXTEND, ARRAY
  let log = [], made = [], sharp = null; // của lệnh đang chạy: { p, k: loại điểm bắt }; id các đối tượng lệnh đã tạo; góc nhọn FILLET, CHAMFER vừa nối: [id, id, điểm]
  const begin = () => { log = []; made = []; sharp = null; };
  /** FILLET bán kính 0, CHAMFER khoảng vát 0: hai đối tượng vừa được cắt hoặc kéo dài tới gặp nhau ở p */
  const joint = (a, b, p) => { sharp = [a, b, { x: p.x, y: p.y }]; };
  /** Người dùng vừa bấm điểm p; mark: điểm bắt đang dùng (null: không bắt) */
  const note = (p, mark) => { if (mark && TOUCH.has(mark.type) && G.dist(mark.pt, p) <= 1e-9 * (1 + Math.abs(p.x) + Math.abs(p.y))) { log.push({ p: { x: p.x, y: p.y }, k: mark.type }); if (log.length > 64) log.shift(); } };
  const tolAt = (p) => 1e-8 * (1 + Math.abs(p.x) + Math.abs(p.y));
  const near = (doc, p) => { const t = tolAt(p); return CAD.Spatial.query(doc, doc.entities, { minx: p.x, miny: p.y, maxx: p.x, maxy: p.y }, t).filter((e) => !e.inf && CAD.Cons.TYPES.includes(e.type) && doc.isVisible(e)); };
  const WANT = { end: /^[abvk]/, mid: /^m/, cen: /^o/, ins: /^i/ };
  /** Các đối tượng có điểm ràng buộc được nằm đúng tại p: Map(id → phần). k: loại điểm bắt, để chọn phần khi một đối tượng có nhiều điểm trùng nhau */
  function pointsAt(doc, p, k) {
    const C = CAD.Cons, t = tolAt(p), out = new Map(); C.use(doc);
    for (const e of near(doc, p)) {
      const L = (e.type === 'insert' ? [[e.p, 'i'], ...C.nestParts(e).pts] : C.parts(e).map(([s, q]) => [q, s])).filter(([q]) => G.dist(q, p) <= t).map((q) => q[1]); if (!L.length) continue;
      const tail = (s) => s.slice(s.lastIndexOf(':') + 1); out.set(e.id, (WANT[k] && L.find((s) => WANT[k].test(tail(s)))) || L[0]);
    }
    return out;
  }
  /** Điểm đầu, cuối của một nét vừa vẽ */
  const tips = (e) => (/^(line|arc|spline|ellipse)$/.test(e.type) ? CAD.Cons.parts(e).filter(([s]) => s === 'a' || s === 'b').map((q) => q[1]) : []);
  /** Trước khi lệnh sửa bản vẽ: đối tượng nào đã có mặt tại các điểm bấm */
  function before(doc, label, on) {
    sharp = null;
    if (!on || !DRAW.has(label) || !doc || CAD.Cons.live(doc)) return null; const L = [];
    for (const q of log) L.push({ p: q.p, k: q.k, had: pointsAt(doc, q.p, q.k) });
    if (label === 'LINE') for (const id of [made[0], made[made.length - 1]]) { const e = id && doc.get(id); if (!e) continue; for (const p of tips(e)) if (!L.some((q) => G.dist(q.p, p) <= tolAt(p))) L.push({ p, k: 'end', had: new Map([...pointsAt(doc, p, 'end')].filter(([i]) => made.includes(i))) }); } // gõ toạ độ: đoạn sau vẫn nối vào đoạn trước
    return { nid: doc.nextId, L };
  }
  /** Sau khi lệnh sửa bản vẽ: thêm các ràng buộc suy ra. Trả về số đã thêm */
  function after(doc, s, label) {
    if (!s) return 0; const C = CAD.Cons, cand = [], fresh = []; for (let id = s.nid; id < doc.nextId && fresh.length < 200; id++) { const e = doc.get(id); if (e && !e.inf && C.TYPES.includes(e.type)) fresh.push(e); }
    const isNew = (id) => id >= s.nid, out = doc.edit && doc.edit.kind === 'REFEDIT' ? new Set(doc.edit.others) : null, put = (k, ...r) => { if (r.every((q) => q && !(out && out.has(q[0]))) && !(r[1] && r[0][0] === r[1][0] && k !== 'par' && k !== 'per')) cand.push({ k, r }); };
    /** Cạnh thẳng của e có đầu ở phần s */
    const edge = (e, w) => { if (e.type === 'line') return [e.id, 'c']; if (e.type !== 'pline' || w[0] !== 'v') return null; const i = +w.slice(1), n = e.pts.length; for (const j of [i - 1, i]) { const z = (j + n) % n; if (C.hasPart(e, 's' + z)) return [e.id, 's' + z]; } return null; };
    for (const q of s.L) {
      const now = pointsAt(doc, q.p, q.k), add = [...now].filter(([id]) => isNew(id) || !q.had.has(id)); if (!add.length) continue; const old = [...q.had].filter(([id]) => !isNew(id) && now.has(id));
      if (WANT[q.k]) { const t = old.find(([, w]) => WANT[q.k].test(w.slice(w.lastIndexOf(':') + 1))) || old[0]; if (t) for (const f of add.slice(0, 4)) put('co', t, f); continue; }
      // bắt vào thân nét: vuông góc, tiếp tuyến, gần nhất
      let c = null, bd = 1e-6 * (1 + Math.abs(q.p.x) + Math.abs(q.p.y)); for (const e of near(doc, q.p)) { if (isNew(e.id) || now.has(e.id) || e.type === 'text') continue; const r = C.curveRef(e, q.p, undefined); if (!r) continue; const w = C.real(e, r[1])[0], d = CAD.E.hitDist(w, q.p, doc); if (d < bd) { bd = d; c = [e, r]; } } if (!c) continue;
      const kind = C.curveKind(c[0], c[1][1]); for (const f of add.slice(0, 4)) { put('pc', f, c[1]); const g = isNew(f[0]) && edge(doc.get(f[0]), f[1]); if (g && q.k === 'per' && kind === 'line') put('per', c[1], g); if (g && q.k === 'tan' && (kind === 'circ' || kind === 'ell')) put('tan', g, c[1]); }
    }
    const flat = (e, w) => { const [a, b] = C.segOf(e, w), x = Math.abs(b.x - a.x), y = Math.abs(b.y - a.y), l = Math.hypot(x, y), t = 1e-9 * l; if (!l) return; if (y <= t) put('hor', [e.id, w]); else if (x <= t) put('ver', [e.id, w]); };
    const sides = (e) => e.pts.map((_, i) => 's' + i).filter((w) => C.hasPart(e, w));
    if (label === 'RECTANG') for (const e of fresh) { const S = e.type === 'pline' ? sides(e) : []; if (S.length === 4) { const r = S.map((w) => [e.id, w]); put('par', r[0], r[2]); put('par', r[1], r[3]); put('per', r[0], r[1]); } }
    if (sharp && (label === 'FILLET' || label === 'CHAMFER')) { // không có cung, đoạn vát: hai đầu nét gặp nhau; đường tròn, elip kín thì đầu nét nằm trên nó
      const [i, j, p] = sharp, at = pointsAt(doc, p, 'end'), tip = (id) => { const w = at.get(id); return w && /^[abv]/.test(w) ? [id, w] : null; }, x = tip(i), y = tip(j), whole = (id) => { const e = doc.get(id); return e && (e.type === 'circle' || e.type === 'ellipse') ? [id, 'c'] : null; };
      if (x && y) put('co', x, y); else if (x || y) put('pc', x || y, whole(x ? j : i));
    }
    if (label === 'FILLET' || label === 'CHAMFER') for (const e of fresh) {
      if (e.type !== (label === 'FILLET' ? 'arc' : 'line')) continue;
      for (const [w, p] of C.parts(e)) { if (w !== 'a' && w !== 'b') continue; for (const [id, z] of pointsAt(doc, p, 'end')) { if (id === e.id) continue; put('co', [id, z], [e.id, w]); const o = doc.get(id); if (label === 'CHAMFER') continue; if (o.type === 'arc') put('tan', [id, 'c'], [e.id, 'c']); else { const g = edge(o, z); if (g) put('tan', g, [e.id, 'c']); } } }
    }
    if (label === 'LINE') for (const e of fresh) if (e.type === 'line') flat(e, 'c'); if (label === 'PLINE') for (const e of fresh) if (e.type === 'pline') for (const w of sides(e).slice(0, 200)) flat(e, w);
    for (const e of fresh) made.push(e.id); sharp = null; const no = C.cset().inf, L = no.length ? cand.filter((c) => !no.includes(C.kindKey(c.k))) : cand; return L.length ? C.addSure(doc, L) : 0;
  }
  CAD.Infer = { begin, note, joint, before, after, DRAW };
})(globalThis.CAD = globalThis.CAD || {});
