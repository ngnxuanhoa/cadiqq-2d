/* CADIQQ 2D - Bản vẽ tham chiếu ngoài (xref)
   Khối tham chiếu mang blk.xref = { path, ov (chồng – overlay), st: 'ok' | 'miss' | 'err' | 'net' | 'cyc', at (tệp đã nạp), msg }.
   Nội dung tệp được nạp vào định nghĩa khối để vẽ; layer, khối, kiểu chữ, kiểu kích thước của tệp mang tên "Xref|TÊN" như AutoCAD.
   Khi lưu chỉ ghi liên kết (đường dẫn), không ghi nội dung nạp từ tệp ngoài — xem forSave. */
(function (CAD) {
  'use strict';
  const U = (x) => String(x == null ? '' : x).toUpperCase();
  const isX = (b) => !!(b && b.xref);
  const names = (doc) => Object.values(doc.blocks || {}).filter(isX);
  /** Khối tham chiếu sở hữu tên "Xref|TÊN" (null: tên thường, hoặc tham chiếu không còn) */
  function ownerOf(doc, name) {
    const s = String(name == null ? '' : name), i = s.indexOf('|'); if (i <= 0) return null;
    const b = doc.blocks[U(s.slice(0, i))]; return isX(b) ? b : null;
  }
  const isDep = (doc, name) => !!ownerOf(doc, name);
  /** Khối không cho chèn / sửa / phá vỡ: khối tham chiếu và khối bên trong nó */
  const isLocked = (doc, name) => isX(doc.blocks[U(name)]) || isDep(doc, name);
  /** Tên ghi ra file: "A|B" chỉ hợp lệ khi A là tham chiếu của bản vẽ; còn lại đổi như BIND của AutoCAD (A$0$B) */
  const outName = (doc, name) => { const s = String(name == null ? '' : name); return s.includes('|') && !isDep(doc, s) ? s.replace(/\|/g, '$0$') : s; };
  /** Mã 70 của bản ghi bảng thuộc tham chiếu */
  const flag = (doc, name) => (isDep(doc, name) ? 16 : 0);
  const clash = (n) => n.indexOf('|') !== n.lastIndexOf('|'); // thuộc tham chiếu lồng: AutoCAD tự tạo lại khi nạp

  /** Bản vẽ như sẽ ghi ra file: khối tham chiếu rỗng, bỏ những gì chỉ có vì đã nạp tệp ngoài (bản vẽ gốc không đổi) */
  function forSave(doc) {
    if (!doc || doc._xsave || !names(doc).length) return doc;
    const o = Object.create(doc); o._xsave = true; o.blocks = {};
    for (const [k, b] of Object.entries(doc.blocks)) { if (isDep(doc, k)) continue; o.blocks[k] = isX(b) ? Object.assign({}, b, { ents: [] }) : b; }
    o.layers = doc.layers.filter((l) => !(clash(l.name) && isDep(doc, l.name)));
    if (doc.syms) { o.syms = Object.assign({}, doc.syms); for (const k of ['ts', 'ds']) if (o.syms[k]) o.syms[k] = o.syms[k].filter((x) => !x.xm); }
    o.blockVer = (doc.blockVer || 0) + 0.5; // khoá bộ nhớ đệm khác bản vẽ gốc (khối tham chiếu ở đây rỗng)
    o.modelExtents = (v) => doc.modelExtents(v);
    return o;
  }

  /** Bỏ nội dung đã nạp của một tham chiếu (giữ layer: trạng thái bật/tắt của bản vẽ chủ) */
  function clear(doc, b) {
    const P = U(b.name) + '|'; b.ents = [];
    for (const k of Object.keys(doc.blocks)) if (k.startsWith(P)) delete doc.blocks[k];
    if (doc.syms) for (const k of ['ts', 'ds']) if (doc.syms[k]) doc.syms[k] = doc.syms[k].filter((x) => !(x.xm && U(x.n).startsWith(P)));
  }

  /** Đưa bản vẽ xd (đã đọc, dùng một lần) vào định nghĩa khối tham chiếu b của doc */
  function merge(doc, b, xd) {
    clear(doc, b);
    const P = b.name + '|', pre = (n) => P + n;
    const lay = (n) => (!n || n === '0' || U(n) === 'DEFPOINTS' ? n : pre(n));
    const ts = (xd.syms && xd.syms.ts) || null; const std = ts && ts.some((t) => U(t.n) === 'STANDARD');
    const st = (n) => (n ? pre(n) : std ? pre('Standard') : n);
    const DL = CAD.Syms.dimList(xd); let dims = false;
    const fix = (e) => {
      delete e.id; delete e.assoc; if (e.layer) e.layer = lay(e.layer);
      if (e.type === 'text' || e.type === 'attdef') { const s = st(e.style); if (s) e.style = s; }
      else if (e.type === 'insert') { e.name = pre(e.name); for (const x of e.xatts || []) { if (x.layer) x.layer = lay(x.layer); const s = st(x.style); if (s) x.style = s; } }
      else if (e.type === 'dim') {
        dims = true; const same = e.bg && e.bsig === CAD.E.dimSig(e); e.dst = pre(e.dst || DL.cur || 'Standard');
        if (e.bg) for (const t of e.bg.texts || []) { const s = st(t.style); if (s) t.style = s; }
        if (same) e.bsig = CAD.E.dimSig(e);
      }
      return e;
    };
    for (const [k, x] of Object.entries(xd.blocks)) {
      x.name = pre(x.name); if (x.dynOf) x.dynOf = pre(x.dynOf); x.ents = (x.ents || []).map(fix); delete x.xref; doc.blocks[U(P + k)] = x;
    }
    b.ents = xd.model.map(fix); b.base = xd.insBase ? { x: xd.insBase.x, y: xd.insBase.y } : { x: 0, y: 0 };
    // layer đã có trong bản vẽ chủ: giữ thiết lập của bản vẽ chủ (VISRETAIN = 1)
    for (const l of xd.layers) { const n = lay(l.name); if (n !== l.name && !doc.layer(n)) doc.layers.push(Object.assign({}, l, { name: n })); }
    if (ts || dims) {
      const S = CAD.Syms.ensure(doc); const has = (L, n) => L.some((x) => U(x.n) === U(n));
      for (const t of ts || []) if (!has(S.ts, pre(t.n))) S.ts.push(Object.assign({}, t, { n: pre(t.n), xm: 1 }));
      const src = (xd.syms && xd.syms.ds) || [];
      if (dims) for (const d of DL.list) {
        const n = pre(d.n), o = src.find((x) => U(x.n) === U(d.n)) || {}; if (has(S.ds, n)) continue;
        const q = { n, p: Object.assign({}, d.p), g: o.g || [], xm: 1 }; for (const k of ['dimblk', 'dimblk1', 'dimblk2']) if (CAD.E.Arrows.isBlk(q.p[k])) q.p[k] = pre(q.p[k]); if (o.bk) { q.bk = {}; for (const [c, v] of Object.entries(o.bk)) q.bk[c] = v ? pre(v) : v; } S.ds.push(q);
      }
    }
  }

  /** Nạp mọi tham chiếu đang được chèn. read(path, base) → { path, data } | { net: true } | null.
   *  only: Set tên khối (chữ hoa) cần nạp lại. Trả về [{ name, path, st, n, at, msg }] (kể cả tham chiếu lồng bên trong). */
  async function resolve(doc, read, base, only, seen) {
    const res = []; const nested = !!seen; seen = seen || (base ? [U(base)] : []);
    const used = CAD.Blocks.usedNames(doc);
    for (const b of names(doc)) {
      const k = U(b.name); if (!used.has(k) || (only && !only.has(k)) || (nested && b.xref.ov)) continue; // tham chiếu chồng trong tệp khác: không hiện (như AutoCAD)
      const X = b.xref; const row = { name: b.name, path: X.path, st: 'miss', n: 0 };
      let r = null; try { r = await read(X.path, base); } catch (e) { row.msg = String(e.message || e); }
      if (doc.blocks[k] !== b) return res; // đã mở bản vẽ khác trong lúc chờ
      if (r && r.net) row.st = 'net';
      else if (r && r.data && seen.includes(U(r.path || r.name))) row.st = 'cyc';
      else if (r && r.data) {
        try {
          const xd = new CAD.Doc(); CAD.DXF.load(xd, r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data));
          const sub = await resolve(xd, read, r.path || base, null, seen.concat(U(r.path || r.name)));
          if (doc.blocks[k] !== b) return res;
          const save = doc.undo_; if (save) save.close();
          merge(doc, b, xd); row.st = 'ok'; row.n = b.ents.length; row.at = r.path || r.name || '';
          for (const s of sub) res.push(Object.assign(s, { name: b.name + '|' + s.name }));
          doc.blockVer = (doc.blockVer || 0) + 1; if (save) save.close(); // không phải thao tác của người dùng: nhập vào bản nền hoàn tác
        } catch (e) { row.st = 'err'; row.msg = String(e.message || e); }
      }
      if (row.st === 'ok' || X.st !== 'ok') { X.st = row.st; if (row.at) X.at = row.at; else delete X.at; } // nạp lại hỏng: giữ nội dung đang có
      res.push(row);
    }
    return res;
  }
  /** Tên tệp (không kể thư mục) của một đường dẫn Windows hoặc Unix */
  const fileOf = (p) => String(p || '').split(/[\\/]/).pop();

  CAD.Xref = { isX, names, ownerOf, isDep, isLocked, outName, flag, forSave, merge, clear, resolve, fileOf };
})(typeof globalThis !== 'undefined' ? (globalThis.CAD = globalThis.CAD || {}) : (self.CAD = self.CAD || {}));
