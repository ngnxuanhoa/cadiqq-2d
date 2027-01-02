/* CADIQQ 2D - Bản vẽ tham chiếu ngoài (xref)
   Khối tham chiếu mang blk.xref = { path, ov (chồng – overlay), st: 'ok' | 'miss' | 'err' | 'net' | 'cyc' | 'off', ul (gỡ tạm – Unload), at (tệp đã nạp), msg }.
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
      delete e.id; delete e.assoc; if (e.xd) e.xd = CAD.Keep.xfree(e.xd); if (e.xk) e.xk = CAD.Keep.xkfree(e.xk); CAD.Tbl.free(e); if (e.layer) e.layer = lay(e.layer);
      if (e.type === 'text' || e.type === 'attdef') { const s = st(e.style); if (s) e.style = s; }
      else if (e.type === 'insert') { e.name = pre(e.name); for (const x of e.xatts || []) { if (x.layer) x.layer = lay(x.layer); const s = st(x.style); if (s) x.style = s; } }
      else if (e.type === 'dim') {
        dims = true; const same = e.bg && e.bsig === CAD.E.dimSig(e); if (e.ov) { e.ov = Object.assign({}, e.ov); for (const f of ['dimblk', 'dimblk1', 'dimblk2']) if (CAD.E.Arrows.isBlk(e.ov[f])) e.ov[f] = pre(e.ov[f]); } e.dst = pre(e.dst || DL.cur || 'Standard');
        if (e.bg) for (const t of e.bg.texts || []) { const s = st(t.style); if (s) t.style = s; }
        if (same) e.bsig = CAD.E.dimSig(e);
      }
      return e;
    };
    for (const [k, x] of Object.entries(xd.blocks)) {
      x.name = pre(x.name); if (x.dynOf) x.dynOf = pre(x.dynOf); x.ents = (x.ents || []).map(fix); if (x.xref && x.xref.st !== 'ok') x.xmiss = 1; delete x.xref; doc.blocks[U(P + k)] = CAD.Units.stamp(doc, x, CAD.Units.of(xd));
    }
    delete b.u; CAD.Units.stamp(doc, b, CAD.Units.of(xd)); b.ents = xd.model.map(fix); b.base = xd.insBase ? { x: xd.insBase.x, y: xd.insBase.y } : { x: 0, y: 0 };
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
      if (b.xref.ul && !only) { b.xref.st = 'off'; continue; } // đang gỡ tạm: chỉ nạp khi người dùng chọn đúng nó, kể cả khi nằm trong tệp khác (như AutoCAD)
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
      if (row.st === 'ok' || X.st !== 'ok') { X.st = row.st; if (row.at) X.at = row.at; else delete X.at; } if (X.ul) { delete X.ul; X.st = row.st; doc.dirty = true; } // nạp lại hỏng: giữ nội dung đang có
      res.push(row);
    }
    return res;
  }
  /** Mọi danh sách đối tượng của bản vẽ: mô hình, các layout, nội dung khối */
  const lists = (doc) => [doc.model, ...(doc.layouts || []).map((l) => l.ents).filter(Boolean), ...Object.values(doc.blocks).map((b) => b.ents || (b.ents = []))];
  /** Bỏ mọi tham chiếu tới các khối có tên trong names (Set chữ hoa). Trả về số đối tượng đã bỏ */
  function dropInserts(doc, set) {
    let n = 0; for (const L of lists(doc)) { let j = 0; for (let i = 0; i < L.length; i++) { const e = L[i]; if (e.type === 'insert' && set.has(U(e.name))) { n++; continue; } L[j++] = e; } L.length = j; }
    return n;
  }
  const done = (doc) => { doc.rebuildIndex(); doc.blockVer = (doc.blockVer || 0) + 1; doc.rev = (doc.rev || 0) + 1; doc.dirty = true; };

  /* ---------- Gắn ---------- */
  const sepOf = (p) => (/^[A-Za-z]:|\\/.test(p) ? '\\' : '/');
  /** Đường dẫn của tệp to tính từ thư mục chứa bản vẽ from (".\\A.dwg", "..\\KC\\B.dwg"); null khi khác ổ đĩa / khác máy chủ */
  function relPath(from, to) {
    if (!from || !to) return null; const win = sepOf(to) === '\\'; const cut = (p) => String(p).split(/[\\/]/), same = (a, b) => (win ? U(a) === U(b) : a === b);
    const a = cut(from), b = cut(to); a.pop(); const net = (s) => s[0] === '' && s[1] === '' && s.length > 3; if (net(a) !== net(b)) return null; const root = net(a) ? 4 : 1;
    for (let i = 0; i < root; i++) if (!same(a[i] == null ? '' : a[i], b[i])) return null;
    let k = 0; while (k < a.length && k < b.length - 1 && same(a[k], b[k])) k++;
    const up = a.length - k; return [...(up ? Array(up).fill('..') : ['.']), ...b.slice(k)].join(sepOf(to));
  }
  const isRel = (p) => /^\.{1,2}[\\/]/.test(String(p || ''));
  /** Tên khối cho tệp gắn vào: tên tệp, bỏ ký tự không hợp lệ, thêm số khi trùng */
  function freeName(doc, file) {
    const s = fileOf(file).replace(/\.\w+$/, '').replace(/[<>/\\":;?*|,=`]/g, '_').trim().slice(0, 240) || 'Xref'; let n = s; for (let i = 1; doc.blocks[U(n)]; i++) n = s + i; return n;
  }
  /** Tham chiếu đã có của cùng một tệp */
  const sameFile = (doc, at) => (at ? names(doc).find((b) => b.xref.st === 'ok' && U(b.xref.at) === U(at)) || null : null);
  /** Tạo khối tham chiếu từ bản vẽ xd đã đọc. o: { name, path (ghi vào tệp), at (tệp đã đọc), ov } */
  function attach(doc, o, xd) {
    const b = { name: o.name, base: { x: 0, y: 0 }, ents: [], xref: { path: o.path, ov: !!o.ov, st: 'ok' } }; if (o.at) b.xref.at = o.at;
    doc.blocks[U(o.name)] = b; merge(doc, b, xd); doc.blockVer = (doc.blockVer || 0) + 1; return b;
  }
  /** Đưa cả bản vẽ xd vào doc thành khối tên name (như INSERT một tệp): layer, khối, kiểu trùng tên thì theo bản vẽ này. Khối đã có tên đó được thay bằng nội dung mới */
  function importBlock(doc, name, xd) {
    const own = xd.blocks[U(name)]; // khối trong tệp trùng tên với khối sẽ tạo: đổi tên khối bên trong
    if (own) { let n = name; for (let i = 1; xd.blocks[U(n)] || doc.blocks[U(n)]; i++) n = name + '_' + i; for (const l of lists(xd)) for (const e of l) if (e.type === 'insert' && U(e.name) === U(name)) e.name = n; for (const x of Object.values(xd.blocks)) if (U(x.dynOf) === U(name)) x.dynOf = n; delete xd.blocks[U(name)]; own.name = n; xd.blocks[U(n)] = own; }
    const t = freeName(doc, '__' + name); bind(doc, attach(doc, { name: t, path: '' }, xd), true); const b = doc.blocks[U(t)]; delete doc.blocks[U(t)];
    let old = doc.blocks[U(name)]; if (old && CAD.Blocks.contains(doc, b.ents, name)) { name = freeName(doc, name); old = null; } // tránh khối tự chứa chính nó
    if (old) { for (const k of ['dyn', 'cons', 'xg', 'u', 'dynOf', 'cpv', 'agv']) delete old[k]; old.ents = b.ents; old.base = b.base; if (b.u != null) old.u = b.u; } else { b.name = name; doc.blocks[U(name)] = b; }
    done(doc); return doc.blocks[U(name)];
  }
  /** Bản vẽ chuyển sang thư mục khác: tính lại đường dẫn tương đối theo tệp đã nạp. Trả về số tham chiếu đã đổi */
  function rebase(doc, to) {
    let n = 0; for (const b of names(doc)) { const X = b.xref; if (!isRel(X.path)) continue; let at = X.at; if (X.ul && !at && doc.filePath) { const a = String(doc.filePath).split(/[\\/]/); a.pop(); for (const q of X.path.split(/[\\/]/)) if (q === '..') a.pop(); else if (q !== '.') a.push(q); at = a.join(sepOf(doc.filePath)); } if ((X.st !== 'ok' && !X.ul) || !at) continue; const r = relPath(to, at) || at; if (U(r) !== U(X.path)) { X.path = r; n++; } }
    if (n) doc.blockVer = (doc.blockVer || 0) + 1; return n;
  }

  /* ---------- Gỡ tạm (Unload): bỏ nội dung đã nạp, giữ liên kết, chỗ chèn và layer ---------- */
  function unload(doc, L) { let n = 0; for (const b of L) { if (!isX(b) || b.xref.ul) continue; clear(doc, b); doc.blocks[U(b.name)] = Object.assign({}, b, { ents: [], xref: Object.assign({}, b.xref, { ul: 1, st: 'off' }) }); n++; } if (n) done(doc); return n; }

  /* ---------- Gỡ ---------- */
  /** Gỡ tham chiếu: bỏ mọi chỗ chèn, định nghĩa, layer và kiểu của nó. Trả về số chỗ chèn đã bỏ */
  function detach(doc, b) {
    const k = U(b.name), P = k + '|'; const set = new Set([k]); for (const x of Object.keys(doc.blocks)) if (x.startsWith(P)) set.add(x);
    const n = dropInserts(doc, set); clear(doc, b); delete doc.blocks[k];
    const L = (x) => U(x).startsWith(P); // đối tượng của bản vẽ chủ lỡ nằm trên layer của tham chiếu: về layer 0
    for (const l of lists(doc)) for (const e of l) { if (e.layer && L(e.layer)) e.layer = '0'; if (e.lt && L(e.lt)) e.lt = 'BYLAYER'; if (e.style && L(e.style)) delete e.style; if (e.dst && L(e.dst)) delete e.dst; if (e.frz) { e.frz = e.frz.filter((x) => !L(x)); if (!e.frz.length) delete e.frz; } if (e.lov) for (const x of Object.keys(e.lov)) if (L(x)) delete e.lov[x]; }
    doc.layers = doc.layers.filter((l) => !L(l.name)); for (const l of doc.layers) if (l.lt && L(l.lt)) l.lt = 'CONTINUOUS';
    if (L(doc.curLayer)) doc.curLayer = '0';
    done(doc); return n;
  }

  /* ---------- Nhập hẳn (BIND) ---------- */
  /** Nội dung tham chiếu thành của bản vẽ. ins = false: "X|TÊN" → "X$0$TÊN" (Bind); true: bỏ tiền tố, tên đã có thì theo bản vẽ chủ (Insert) */
  function bind(doc, b, ins) {
    const k = U(b.name), P = k + '|'; const dep = (x) => typeof x === 'string' && U(x).startsWith(P);
    // tham chiếu lồng chưa nạp được (hoặc chồng): không có nội dung để nhập
    const miss = new Set(Object.keys(doc.blocks).filter((x) => x.startsWith(P) && doc.blocks[x].xmiss)); if (miss.size) { dropInserts(doc, miss); for (const x of miss) delete doc.blocks[x]; }
    const S = doc.syms || {}; const has = {
      block: (n) => !!doc.blocks[U(n)], layer: (n) => !!doc.layer(n), lt: (n) => !!CAD.LINETYPES[U(n)],
      ts: (n) => (S.ts || []).some((t) => U(t.n) === U(n)), ds: (n) => (S.ds || []).some((t) => U(t.n) === U(n)) || U(n) === U(S.dcur) };
    const old = { block: Object.keys(doc.blocks).filter(dep), layer: doc.layers.map((l) => l.name).filter(dep), ts: (S.ts || []).map((t) => t.n).filter(dep), ds: (S.ds || []).map((t) => t.n).filter(dep), lt: Object.keys(CAD.LINETYPES).filter(dep) };
    let i = 0; const long = (n) => n.replace(/\|/g, '$' + i + '$'); while (Object.keys(old).some((t) => t !== 'lt' && old[t].some((n) => has[t](long(n))))) i++;
    const M = { block: new Map(), layer: new Map(), ts: new Map(), ds: new Map(), lt: new Map() }, keep = { block: new Set(), layer: new Set(), ts: new Set(), ds: new Set() };
    for (const t of Object.keys(old)) {
      const taken = new Set();
      for (const n of old[t]) {
        const nm = t === 'block' ? doc.blocks[n].name : n; let to = long(nm);
        if (ins) {
          const s = nm.slice(nm.lastIndexOf('|') + 1), host = doc.blocks[U(s)];
          const loop = t === 'block' && (U(s) === k || (host && CAD.Blocks.contains(doc, host.ents || [], b.name))); // tránh khối tự chứa chính nó
          if (!loop) { to = s; if (has[t](s) || taken.has(U(s))) { M[t].set(U(n), t === 'block' && host ? host.name : s); continue; } taken.add(U(s)); }
        }
        M[t].set(U(n), to); if (keep[t]) keep[t].add(U(n)); if (t === 'lt') CAD.LINETYPES[U(to)] = CAD.LINETYPES[n];
      }
    }
    const re = (t, v) => (dep(v) ? M[t].get(U(v)) || long(v) : v); const put = (o, f, t) => { if (o[f] && dep(o[f])) o[f] = re(t, o[f]); };
    const style = (o) => { put(o, 'layer', 'layer'); put(o, 'lt', 'lt'); put(o, 'style', 'ts'); };
    for (const l of lists(doc)) for (const e of l) {
      const same = e.type === 'dim' && e.bg && e.bsig === CAD.E.dimSig(e); style(e);
      if (e.type === 'insert') { put(e, 'name', 'block'); for (const x of e.xatts || []) style(x); }
      else if (e.type === 'dim') { put(e, 'dst', 'ds'); if (e.ov) for (const f of ['dimblk', 'dimblk1', 'dimblk2']) put(e.ov, f, 'block'); if (e.bg) for (const t of e.bg.texts || []) style(t); if (same) e.bsig = CAD.E.dimSig(e); }
      if (e.frz) e.frz = [...new Set(e.frz.map((x) => re('layer', x)))]; if (e.lov) for (const x of Object.keys(e.lov)) if (dep(x)) { const y = re('layer', x); if (!e.lov[y]) e.lov[y] = e.lov[x]; delete e.lov[x]; }
    }
    for (const n of old.block) { const x = doc.blocks[n]; delete doc.blocks[n]; if (!keep.block.has(n)) continue; x.name = M.block.get(n); put(x, 'dynOf', 'block'); doc.blocks[U(x.name)] = x; }
    for (const x of Object.values(doc.blocks)) put(x, 'dynOf', 'block');
    doc.layers = doc.layers.filter((l) => !dep(l.name) || keep.layer.has(U(l.name))); for (const l of doc.layers) { put(l, 'name', 'layer'); put(l, 'lt', 'lt'); } put(doc, 'curLayer', 'layer');
    for (const t of ['ts', 'ds']) if (S[t]) S[t] = S[t].filter((x) => !dep(x.n) || keep[t].has(U(x.n))).map((x) => { if (!dep(x.n)) return x; const y = Object.assign({}, x, { n: M[t].get(U(x.n)) }); delete y.xm; return y; });
    for (const d of [{ p: doc.dimStyle }, ...(S.ds || [])]) { for (const f of ['dimblk', 'dimblk1', 'dimblk2']) if (d.p) put(d.p, f, 'block'); if (d.p) put(d.p, 'dimtxsty', 'ts'); for (const c of Object.keys(d.bk || {})) put(d.bk, c, 'block'); }
    delete b.xref; done(doc);
  }

  /** Tên tệp (không kể thư mục) của một đường dẫn Windows hoặc Unix */
  const fileOf = (p) => String(p || '').split(/[\\/]/).pop();

  CAD.Xref = { unload, isX, names, ownerOf, isDep, isLocked, outName, flag, forSave, merge, clear, resolve, fileOf, relPath, isRel, freeName, sameFile, attach, importBlock, rebase, detach, bind };
})(typeof globalThis !== 'undefined' ? (globalThis.CAD = globalThis.CAD || {}) : (self.CAD = self.CAD || {}));
