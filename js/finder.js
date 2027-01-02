/* CADIQQ 2D - Chọn theo điều kiện (QSELECT, SELECTSIMILAR), tìm và thay chữ (FIND), đếm khối (COUNT): phần tra cứu, không vẽ giao diện */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E, U = (s) => String(s == null ? '' : s).toUpperCase(), deg = (a) => G.deg(G.normAng(a || 0));
  /* ---------- QSELECT ---------- */
  const COMMON = {
    color: ['Màu', 's', (e) => e.color == null ? 'BYLAYER' : e.color], layer: ['Layer', 's', (e) => e.layer], lt: ['Kiểu đường', 's', (e) => e.lt || 'BYLAYER'],
    lts: ['Tỉ lệ kiểu đường', 'n', (e) => e.lts || 1], lw: ['Bề dày', 'n', (e) => e.lw == null ? -1 : e.lw], tr: ['Trong suốt', 'n', (e) => +e.tr || 0],
  };
  const len = ['Chiều dài', 'n', (e) => E.length(e)], area = ['Diện tích', 'n', (e) => E.areaClosed(e)], rad = ['Bán kính', 'n', (e) => e.r], dia = ['Đường kính', 'n', (e) => 2 * e.r], rot = ['Góc xoay', 'n', (e) => deg(e.rot)], scl = (k) => (e) => (e[k] == null ? 1 : e[k]);
  const OWN = {
    line: { len, ang: ['Góc', 'n', (e) => deg(G.ang(e.p1, e.p2))] }, circle: { rad, dia, area }, arc: { rad, len }, ellipse: { len, area }, spline: { len, area }, region: { area, len },
    pline: { closed: ['Kín', 'b', (e) => !!e.closed], len, area, n: ['Số đỉnh', 'n', (e) => e.pts.length], w: ['Bề rộng', 'n', (e) => E.PW.global(e)] },
    text: { text: ['Nội dung', 's', (e) => e.text], h: ['Chiều cao chữ', 'n', (e) => e.h], style: ['Kiểu chữ', 's', (e) => e.style || 'Standard'], rot },
    insert: { name: ['Tên khối', 's', (e) => e.name], sx: ['Tỉ lệ X', 'n', scl('sx')], sy: ['Tỉ lệ Y', 'n', scl('sy')], rot },
    dim: { dst: ['Kiểu kích thước', 's', (e, d) => e.dst || CAD.Syms.dimList(d).cur], val: ['Giá trị đo', 'n', (e) => E.dimValue(e)], txt: ['Ghi đè chữ', 's', (e) => e.txt || ''] },
    hatch: { pat: ['Mẫu', 's', (e) => (e.wipe ? '' : e.pat)], sc: ['Tỉ lệ mẫu', 'n', (e) => e.scale || 1], area },
  };
  const OPS = { '=': 'Bằng', '<>': 'Khác', '>': 'Lớn hơn', '<': 'Nhỏ hơn', '*': 'Chọn tất cả' };
  /** Chuỗi có * ? thành biểu thức so khớp cả chuỗi, không phân biệt hoa thường */
  const wild = (s) => new RegExp('^' + String(s).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[\\s\\S]*').replace(/\?/g, '[\\s\\S]') + '$', 'iu');
  const QSel = {
    OPS, props: (type) => Object.assign({}, COMMON, OWN[type] || {}),
    /** Các loại đối tượng có trong danh sách → [[loại, số lượng]] */
    types(list) { const m = new Map(); for (const e of list) m.set(e.type, (m.get(e.type) || 0) + 1); return [...m]; },
    /** Các giá trị khác nhau của thuộc tính chữ (để gợi ý), tối đa 500 */
    values(d, list, type, prop) { const P = QSel.props(type)[prop], S = new Set(); if (!P || P[1] === 'n') return []; for (const e of list) if ((!type || e.type === type) && S.size < 500) { const v = P[2](e, d); if (v != null && v !== '') S.add(String(v)); } return [...S].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })); },
    // giữ JS: so chuỗi, thuộc tính của đối tượng JS; không có phép tính hình
    /** q: { type ('' = mọi loại), prop, op, val } → các đối tượng khớp; null: giá trị không hợp lệ */
    run(d, list, q) {
      const P = QSel.props(q.type)[q.prop]; let test = () => true;
      if (q.op !== '*') {
        if (!P) return null;
        if (P[1] === 'n') { const v = parseFloat(String(q.val).replace(',', '.')); if (!isFinite(v)) return null; const t = 1e-6 * Math.max(1, Math.abs(v)); test = (x) => x != null && isFinite(x) && (q.op === '=' ? Math.abs(x - v) <= t : q.op === '<>' ? Math.abs(x - v) > t : q.op === '>' ? x > v + t : x < v - t); }
        else if (P[1] === 'b') { const v = /^(1|y|yes|có|true)$/i.test(String(q.val).trim()); test = (x) => (x === v) === (q.op !== '<>'); }
        else { const r = wild(String(q.val == null ? '' : q.val).trim()); test = (x) => (q.op === '<>' ? !r.test(String(x)) : q.op === '>' ? String(x).localeCompare(q.val) > 0 : q.op === '<' ? String(x).localeCompare(q.val) < 0 : r.test(String(x))); }
      }
      return list.filter((e) => (!q.type || e.type === q.type) && d.isEditable(e) && (q.op === '*' || test(P[2](e, d))));
    },
    /** Các đối tượng giống những đối tượng mẫu: cùng loại, cùng layer, cùng tên (khối, kiểu chữ, kiểu kích thước, mẫu tô), như SELECTSIMILARMODE = 130 */
    similar(d, list, src) { const key = (e) => [e.type, U(e.layer), e.type === 'insert' ? U(e.name) : e.type === 'text' ? U(e.style || 'Standard') : e.type === 'dim' ? U(e.dst || CAD.Syms.dimList(d).cur) : e.type === 'hatch' ? (e.wipe ? '*' : U(e.pat)) : ''].join('\n'), K = new Set(src.map(key)); return list.filter((e) => K.has(key(e)) && d.isEditable(e)); },
    /** Đếm tham chiếu khối theo tên (khối vô danh: bỏ qua) → [[tên, số lượng, [mã]]] xếp theo tên */
    count(d, list) { const m = new Map(); for (const e of list) { if (e.type !== 'insert') continue; const b = d.blocks[U(e.name)], n = (b && b.dynOf) || (b && b.name) || e.name; if (n[0] === '*' || e.tb) continue; const q = m.get(U(n)) || [n, 0, []]; q[1]++; q[2].push(e.id); m.set(U(n), q); } return [...m.values()].sort((a, b) => a[0].localeCompare(b[0], 'vi', { numeric: true })); },
  };

  /* ---------- FIND ---------- */
  const LET = '[\\p{L}\\p{N}_]';
  /** o: { s: chữ cần tìm, cs: phân biệt hoa thường, word: cả từ, wild: dùng * ? } → biểu thức; null: chưa có gì để tìm */
  function rx(o) { if (!o.s) return null; let r = String(o.s).replace(/[.+^${}()|[\]\\]/g, '\\$&'); r = o.wild ? r.replace(/\*/g, '[^\\n]*?').replace(/\?/g, '[^\\n]') : r.replace(/[*?]/g, '\\$&'); if (o.word) r = `(?<!${LET})${r}(?!${LET})`; return new RegExp(r, o.cs ? 'gu' : 'giu'); }
  /** Các ô chữ của đối tượng: [{ get, set(chuỗi mới) }] */
  function fields(d, e) {
    if (e.type === 'text') return [{ get: e.text || '', set: (s, r, to) => setText(e, s, r, to) }];
    if (e.type === 'mleader' && e.tx) return [{ get: (CAD.MLeader.textOf(e, d) || {}).text || '', set: (s) => CAD.MLeader.setText(e, { text: s }) }];
    if (e.type === 'dim' && e.txt) return [{ get: e.txt, set: (s) => { E.dimOwn(d, e); e.txt = s === '<>' ? '' : s; } }];
    if (e.type === 'attdef') return [{ get: e.def || '', set: (s) => { e.def = s; } }];
    if (e.type === 'insert' && !e.tb && !e.mln && !e.ole) return CAD.Blocks.attribs(e, d).map(({ a, t }) => ({ tag: a.tag, get: t.text || '', set: (s) => { e.atts = Object.assign({}, e.atts, { [U(a.tag)]: s }); } }));
    return [];
  }
  /** Chữ nhiều dòng: thay ngay trong chuỗi định dạng khi được, để giữ định dạng từng đoạn */
  function setText(e, s, r, to) { if (e.mt && typeof e.mt.s === 'string' && r) { const k = e.mt.s.replace(r, () => to.replace(/[\\{}]/g, '\\$&')); if (CAD.DXF.mtextPlain(k) === s) e.mt = Object.assign({}, e.mt, { s: k }); } e.text = s; }
  const Find = {
    rx,
    /** Mọi chỗ khớp trong danh sách → [{ e, i: ô thứ mấy, text, n: số lần }] */
    all(d, list, o) { const r = rx(o), out = []; if (!r) return out; for (const e of list) { if (!d.isVisible(e)) continue; fields(d, e).forEach((f, i) => { const m = f.get.match(r); if (m && m[0] !== '') out.push({ e, i, text: f.get, n: m.length }); }); } return out; },
    /** Thay mọi chỗ khớp trong một ô chữ → số chỗ đã thay. Gọi trong commit */
    put(d, h, o) { const r = rx(o), f = r && fields(d, h.e)[h.i]; if (!f || !d.isEditable(h.e)) return 0; const to = String(o.to == null ? '' : o.to), m = f.get.match(r); if (!m) return 0; if (d.touch) d.touch(h.e); f.set(f.get.replace(r, () => to), r, to); return m.length; },
  };
  CAD.QSel = QSel; CAD.Find = Find;
})(globalThis.CAD = globalThis.CAD || {});
