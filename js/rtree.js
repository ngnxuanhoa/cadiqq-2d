/* CADIQQ - Chỉ mục không gian (R-tree) cho bản vẽ lớn.
   - RTree: cây R nạp hàng loạt kiểu OMT (Overlap Minimizing Top-down), chèn/xoá động, tách nút theo phân bố tốt nhất.
   - SpatialIndex: chỉ mục cho một danh sách đối tượng (không gian mô hình hoặc một layout). Tự đồng bộ khi bản vẽ đổi
     (doc.rev): mỗi đối tượng có "chữ ký" băm nhanh từ dữ liệu của nó; chữ ký không đổi thì không tính lại hình bao.
     Ghi nhật ký thay đổi để lớp vẽ GPU chỉ dựng lại phần bị sửa. */
(function (CAD) {
  'use strict';
  const E = CAD.E;

  /* ======================= Cây R ======================= */
  const bbExt = (a, b) => { if (b.minx < a.minx) a.minx = b.minx; if (b.miny < a.miny) a.miny = b.miny; if (b.maxx > a.maxx) a.maxx = b.maxx; if (b.maxy > a.maxy) a.maxy = b.maxy; return a; };
  const area = (a) => (a.maxx - a.minx) * (a.maxy - a.miny);
  const margin = (a) => (a.maxx - a.minx) + (a.maxy - a.miny);
  const enlarged = (a, b) => (Math.max(b.maxx, a.maxx) - Math.min(b.minx, a.minx)) * (Math.max(b.maxy, a.maxy) - Math.min(b.miny, a.miny));
  const interArea = (a, b) => { const w = Math.min(a.maxx, b.maxx) - Math.max(a.minx, b.minx), h = Math.min(a.maxy, b.maxy) - Math.max(a.miny, b.miny); return w > 0 && h > 0 ? w * h : 0; };
  const hits = (a, b) => b.minx <= a.maxx && b.miny <= a.maxy && b.maxx >= a.minx && b.maxy >= a.miny;
  const covers = (a, b) => a.minx <= b.minx && a.miny <= b.miny && b.maxx <= a.maxx && b.maxy <= a.maxy;
  const node = (children) => ({ children, height: 1, leaf: true, minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity });
  const calc = (n, k = 0, p = n.children.length, dest = n) => { dest.minx = dest.miny = Infinity; dest.maxx = dest.maxy = -Infinity; for (let i = k; i < p; i++) bbExt(dest, n.children[i]); return dest; };
  const byX = (a, b) => a.minx - b.minx, byY = (a, b) => a.miny - b.miny;
  /** Sắp xếp một phần mảng sao cho các nhóm cỡ n được phân tách (quickselect) */
  function multiSelect(arr, left, right, n, cmp) {
    const stack = [left, right];
    while (stack.length) {
      right = stack.pop(); left = stack.pop(); if (right - left <= n) continue;
      const mid = left + Math.ceil((right - left) / n / 2) * n;
      quickselect(arr, mid, left, right, cmp); stack.push(left, mid, mid, right);
    }
  }
  function quickselect(arr, k, left, right, cmp) {
    while (right > left) {
      if (right - left > 600) {
        const n = right - left + 1, m = k - left + 1, z = Math.log(n), s = 0.5 * Math.exp(2 * z / 3), sd = 0.5 * Math.sqrt(z * s * (n - s) / n) * (m - n / 2 < 0 ? -1 : 1);
        quickselect(arr, k, Math.max(left, Math.floor(k - m * s / n + sd)), Math.min(right, Math.floor(k + (n - m) * s / n + sd)), cmp);
      }
      const t = arr[k]; let i = left, j = right;
      swap(arr, left, k); if (cmp(arr[right], t) > 0) swap(arr, left, right);
      while (i < j) { swap(arr, i, j); i++; j--; while (cmp(arr[i], t) < 0) i++; while (cmp(arr[j], t) > 0) j--; }
      if (cmp(arr[left], t) === 0) swap(arr, left, j); else { j++; swap(arr, j, right); }
      if (j <= k) left = j + 1; if (k <= j) right = j - 1;
    }
  }
  const swap = (a, i, j) => { const t = a[i]; a[i] = a[j]; a[j] = t; };

  /* Thứ tự nạp hàng loạt bằng Rust (rust/glkern, rt_order): cùng multiSelect/quickselect, trùng từng phần tử với bản JS
     (phép thử trong tests/run.js). Trả về mảng phần tử đã sắp, null nếu nhân Rust chưa nạp (dùng bản JS). */
  const RS_MIN = 2000; const RT = { use: true };
  function orderRS(items, M) {
    const GLK = CAD.GL && CAD.GL.GLK, X = GLK && GLK.ex; if (!RT.use || !X || !GLK.use || !X.rt_order) return null;
    const n = items.length; const ptr = X.glk_inp(2 * n); const D = new Float64Array(X.memory.buffer, ptr, 2 * n);
    for (let i = 0, o = 0; i < n; i++) { const it = items[i]; D[o++] = it.minx; D[o++] = it.miny; }
    if (X.rt_order(n, M) !== 0) return null;
    const I = new Uint32Array(X.memory.buffer, X.rt_out(), n); const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = items[I[i]];
    return out;
  }
  class RTree {
    constructor(maxEntries = 9) { this.M = Math.max(4, maxEntries); this.m = Math.max(2, Math.ceil(this.M * 0.4)); this.clear(); }
    clear() { this.data = node([]); this.size = 0; return this; }
    /** Mọi phần tử giao với khung box */
    search(box, out = []) {
      let n = this.data; if (!hits(box, n)) return out;
      const stack = [];
      while (n) {
        for (const c of n.children) {
          if (!hits(box, c)) continue;
          if (n.leaf) out.push(c); else if (covers(box, c)) this.all(c, out); else stack.push(c);
        }
        n = stack.pop();
      }
      return out;
    }
    /** Có phần tử nào giao với box (dừng sớm) */
    any(box) {
      let n = this.data; if (!hits(box, n)) return false; const stack = [];
      while (n) { for (const c of n.children) if (hits(box, c)) { if (n.leaf || covers(box, c)) return true; stack.push(c); } n = stack.pop(); }
      return false;
    }
    all(n = this.data, out = []) { const st = []; while (n) { if (n.leaf) out.push(...n.children); else st.push(...n.children); n = st.pop(); } return out; }
    /** Nạp hàng loạt (nhanh hơn chèn từng phần tử nhiều lần) */
    load(items) {
      if (!items.length) return this;
      if (items.length < this.m) { for (const it of items) this.insert(it); return this; }
      const ord = items.length >= RS_MIN ? orderRS(items, this.M) : null;
      let n = ord ? this.buildSorted(ord, 0, ord.length - 1, 0) : this.build(items.slice(), 0, items.length - 1, 0);
      if (!this.data.children.length) this.data = n;
      else if (this.data.height === n.height) this.splitRoot(this.data, n);
      else { if (this.data.height < n.height) { const t = this.data; this.data = n; n = t; } this.insertNode(n, this.data.height - n.height - 1, true); }
      this.size += items.length;
      return this;
    }
    build(items, left, right, height) {
      const N = right - left + 1; let M = this.M, nd;
      if (N <= M) { nd = node(items.slice(left, right + 1)); calc(nd); return nd; }
      if (!height) { height = Math.ceil(Math.log(N) / Math.log(M)); M = Math.ceil(N / Math.pow(M, height - 1)); }
      nd = node([]); nd.leaf = false; nd.height = height;
      const N2 = Math.ceil(N / M), N1 = N2 * Math.ceil(Math.sqrt(M));
      multiSelect(items, left, right, N1, byX);
      for (let i = left; i <= right; i += N1) {
        const r2 = Math.min(i + N1 - 1, right); multiSelect(items, i, r2, N2, byY);
        for (let j = i; j <= r2; j += N2) nd.children.push(this.build(items, j, Math.min(j + N2 - 1, r2), height - 1));
      }
      calc(nd); return nd;
    }
    /** Như build nhưng mảng đã được Rust sắp sẵn (orderRS): chỉ dựng nút, cùng cách chia nhóm */
    buildSorted(items, left, right, height) {
      const N = right - left + 1; let M = this.M, nd;
      if (N <= M) { nd = node(items.slice(left, right + 1)); calc(nd); return nd; }
      if (!height) { height = Math.ceil(Math.log(N) / Math.log(M)); M = Math.ceil(N / Math.pow(M, height - 1)); }
      nd = node([]); nd.leaf = false; nd.height = height;
      const N2 = Math.ceil(N / M), N1 = N2 * Math.ceil(Math.sqrt(M));
      for (let i = left; i <= right; i += N1) {
        const r2 = Math.min(i + N1 - 1, right);
        for (let j = i; j <= r2; j += N2) nd.children.push(this.buildSorted(items, j, Math.min(j + N2 - 1, r2), height - 1));
      }
      calc(nd); return nd;
    }
    insert(item) { if (item) { this.insertNode(item, this.data.height - 1, false); this.size++; } return this; }
    insertNode(item, level, isNode) {
      const path = []; const nd = this.chooseSubtree(item, this.data, level, path);
      nd.children.push(item); bbExt(nd, item);
      while (level >= 0) { if (path[level].children.length > this.M) { this.split(path, level); level--; } else break; }
      for (let i = level; i >= 0; i--) bbExt(path[i], item);
    }
    chooseSubtree(b, n, level, path) {
      for (;;) {
        path.push(n); if (n.leaf || path.length - 1 === level) break;
        let best = null, minE = Infinity, minA = Infinity;
        for (const c of n.children) {
          const a = area(c), en = enlarged(b, c) - a;
          if (en < minE) { minE = en; minA = a < minA ? a : minA; best = c; } else if (en === minE && a < minA) { minA = a; best = c; }
        }
        n = best || n.children[0];
      }
      return n;
    }
    split(path, level) {
      const n = path[level], M = n.children.length, m = this.m;
      this.chooseSplitAxis(n, m, M); const at = this.chooseSplitIndex(n, m, M);
      const nn = node(n.children.splice(at, n.children.length - at)); nn.height = n.height; nn.leaf = n.leaf;
      calc(n); calc(nn);
      if (level) path[level - 1].children.push(nn); else this.splitRoot(n, nn);
    }
    splitRoot(a, b) { this.data = node([a, b]); this.data.height = a.height + 1; this.data.leaf = false; calc(this.data); }
    chooseSplitIndex(n, m, M) {
      let idx = M - m, minO = Infinity, minA = Infinity; const b1 = node(null), b2 = node(null);
      for (let i = m; i <= M - m; i++) {
        calc(n, 0, i, b1); calc(n, i, M, b2); const o = interArea(b1, b2), a = area(b1) + area(b2);
        if (o < minO) { minO = o; idx = i; minA = a < minA ? a : minA; } else if (o === minO && a < minA) { minA = a; idx = i; }
      }
      return idx || M - m;
    }
    chooseSplitAxis(n, m, M) {
      const xm = this.distMargin(n, m, M, byX), ym = this.distMargin(n, m, M, byY);
      if (xm < ym) n.children.sort(byX);
    }
    distMargin(n, m, M, cmp) {
      n.children.sort(cmp); const L = calc(n, 0, m, node(null)), R = calc(n, M - m, M, node(null)); let mg = margin(L) + margin(R);
      for (let i = m; i < M - m; i++) { bbExt(L, n.children[i]); mg += margin(L); }
      for (let i = M - m - 1; i >= m; i--) { bbExt(R, n.children[i]); mg += margin(R); }
      return mg;
    }
    /** Xoá phần tử (so khớp đúng đối tượng; hộp bao của phần tử phải còn như lúc chèn) */
    remove(item) {
      if (!item) return this;
      let n = this.data; const path = [], idx = []; let i = 0, parent = null, goingUp = false;
      while (n || path.length) {
        if (!n) { n = path.pop(); parent = path[path.length - 1]; i = idx.pop(); goingUp = true; }
        if (n.leaf) {
          const k = n.children.indexOf(item);
          if (k !== -1) { n.children.splice(k, 1); path.push(n); this.condense(path); this.size--; return this; }
        }
        if (!goingUp && !n.leaf && covers(n, item)) { path.push(n); idx.push(i); i = 0; parent = n; n = n.children[0]; }
        else if (parent) { i++; n = parent.children[i]; goingUp = false; }
        else n = null;
      }
      return this;
    }
    condense(path) {
      for (let i = path.length - 1; i >= 0; i--) {
        if (!path[i].children.length) { if (i > 0) { const s = path[i - 1].children; s.splice(s.indexOf(path[i]), 1); } else this.clear(); }
        else calc(path[i]);
      }
    }
  }

  /* ======================= Chữ ký đối tượng (băm nhanh, chính xác tới từng bit số thực) ======================= */
  const imul = Math.imul, f64 = new Float64Array(1), i32 = new Int32Array(f64.buffer);
  // Không băm tên khoá (cấu trúc mỗi loại đối tượng cố định) để nhanh gấp đôi: ~0,4 µs/đối tượng
  function hashVal(h, v, dp) {
    if (typeof v === 'number') { f64[0] = v; h = imul(h ^ i32[0], 16777619); return imul(h ^ i32[1], 16777619); }
    if (typeof v === 'string') { h = imul(h ^ v.length, 16777619); for (let i = 0; i < v.length; i++) h = imul(h ^ v.charCodeAt(i), 16777619); return h; }
    if (v === null || typeof v !== 'object') return imul(h ^ (v === true ? 3 : v === false ? 5 : 11), 16777619);
    if (dp > 32) return h; // đủ sâu cho biên mặt cắt (loops → cạnh → điểm)
    if (Array.isArray(v)) { h = imul(h ^ (v.length + 17), 16777619); for (let i = 0; i < v.length; i++) h = hashVal(h, v[i], dp + 1); return h; }
    let n = 0; for (const k in v) { if (k.charCodeAt(0) === 95) continue; n++; h = hashVal(h, v[k], dp + 1); } // bỏ khoá tạm "_..."
    return imul(h ^ n, 16777619);
  }
  const sigOf = (o) => hashVal(2166136261, o, 0);

  /* ======================= Chỉ mục không gian của một danh sách đối tượng ======================= */
  /* ----- Ai dùng khối / kiểu kích thước vừa đổi ----- */
  const UP = (s) => String(s == null ? '' : s).toUpperCase();
  /** Chữ ký từng kiểu kích thước (theo cách E.dimSt chọn kiểu); '\x00': kiểu hiện hành, dùng cho đối tượng không ghi tên kiểu hoặc tên không có */
  function dimSigs(d) {
    const S = d.syms, L = (S && S.ds) || [], cur = UP((S && S.cds) || 'Standard'), m = new Map(), of = (x) => sigOf([UP(x.n) === cur ? d.dimStyle || 0 : x.p, x.bk || 0]);
    for (const x of L) if (!m.has(UP(x.n))) m.set(UP(x.n), of(x)); const c = L.find((x) => UP(x.n) === cur); m.set('\x00', sigOf([d.dimStyle || 0, (c && c.bk) || 0])); return m;
  }
  /** o (tham số kiểu, đối tượng) có nhắc tên khối nào trong C không (mũi tên, khối của đường dẫn...) */
  function names(o, C, dp) { for (const k in o) { const v = o[k]; if (typeof v === 'string' ? C.has(v.toUpperCase()) : v && typeof v === 'object' && dp < 3 && !(Array.isArray(v) && v.length > 64) && names(v, C, dp + 1)) return true; } return false; }
  /** Hàm kiểm: đối tượng có đổi hình khi các khối C, kiểu kích thước D (tên HOA) đổi. C được mở rộng tới các khối chứa chúng */
  function userTest(d, C, D) {
    const S = d.syms, has = new Set(((S && S.ds) || []).map((x) => UP(x.n)));
    if (C.size) { for (const x of (S && S.ds) || []) if (names([x.p, x.bk], C, 0)) D.add(UP(x.n)); if (names(d.dimStyle, C, 0)) { D.add('\x00'); D.add(UP((S && S.cds) || 'Standard')); } }
    const test = (e) => {
      const t = e.type; if (t === 'insert') return C.has(UP(e.name)); if (t === 'mleader' || t === 'fcf' || t === 'tblock') return true;
      if (t !== 'dim' && !(t === 'pline' && (e.ldr || e.af))) return false;
      const n = UP(e.dst || (e.ldr && e.ldr.dst)); return D.has(has.has(n) ? n : '\x00') || (C.size > 0 && names(e, C, 0));
    };
    for (let more = true; more;) { more = false; for (const k of Object.keys(d.blocks || {})) if (!C.has(k) && (d.blocks[k].ents || []).some(test)) { C.add(k); more = true; } }
    return test;
  }
  const HEAVY = { insert: 1, dim: 1, fcf: 1, tblock: 1, text: 1, attdef: 1, hatch: 1, mleader: 1 }; // hình bao phụ thuộc bảng khối / kiểu kích thước / phông
  let STAMP = 1;
  const QUICK = 20000; // danh sách từ cỡ này: đồng bộ theo đối tượng được báo thay đổi + rà soát nền thay vì băm cả danh sách mỗi lần
  class SpatialIndex {
    constructor(doc, list) {
      this.doc = doc; this.list = list; this.tree = new RTree(9); this.map = new Map();
      this.rev = -1; this.len = -1; this.gsig = 0; this.ver = 0; this.log = []; this.stats = { syncs: 0, rebuilds: 0, quick: 0, audits: 0, late: 0, last: 0 };
      this.pend = new Set(); this.pendAll = false; this.arr = null; this.unver = false; this.aud = 0; this._tm = null;
      this.unsig = 0; // số mục chưa băm chữ ký (sau prime)
      this.geo = null; // kho hình học bên Rust (GeoStore trong doc.js), số ô của đối tượng nằm ở en.gs
      this.sv = 0; // phiên bản thành phần/thứ tự: tăng khi thêm, xoá, thay hoặc đổi chỗ đối tượng
      let L = doc._ixs; if (!L) { L = []; Object.defineProperty(doc, '_ixs', { value: L, writable: true, enumerable: false }); }
      const live = new Set([doc.model, ...(doc.layouts || []).map((l) => l.ents)]);
      for (let i = L.length - 1; i >= 0; i--) if (!live.has(L[i].list)) L.splice(i, 1); // bỏ chỉ mục của danh sách cũ
      L.push(this);
    }
    /** Chữ ký chung: thay đổi → hình bao của khối/kích thước/chữ cần tính lại, lớp GPU dựng lại toàn bộ */
    globalSig() { const d = this.doc; return sigOf([d.blockVer || 0, d.dimStyle || 0, (d.syms && [d.syms.ds, d.syms.cds]) || 0, d.ltscale || 1, d.layers || 0]); }
    /** So phần chung với lần trước: { lays: tên (HOA) các layer thêm/bỏ/đổi thuộc tính hiển thị, users: đối tượng dùng khối / kiểu kích thước đã đổi (null: không có) };
     *  null nếu không khoanh được phạm vi (biến chung như FILL, ATTDISP; blockVer tăng mà không khối nào đổi).
     *  Tỉ lệ dạng đường không cần xét: bộ vẽ đọc lúc vẽ. '\x00' trong tập: layer đầu (layer mặc định của tên không có) đã đổi */
    lookDiff() {
      const d = this.doc, lays = new Map(); (d.layers || []).forEach((l, i) => { const k = String(l.name).toUpperCase(); if (!lays.has(k)) lays.set(k, sigOf(Object.assign({}, l, { locked: 0, plot: 0 }))); if (!i) lays.set('\x00', hashVal(lays.get(k), k, 0)); });
      const bver = d.blockVer || 0, old = this.look, now = { g: sigOf([d.attMode || 0, d.fillmode === 0, d.splframe || 0, d.xclipFrame == null ? 2 : d.xclipFrame, d.wipeFrame, d.imageFrame, d.mls || 0, d.units]), lays, bver, ds: dimSigs(d), blk: null }; this.look = now;
      if (old && old.bver === bver && old.blocks === d.blocks) now.blk = old.blk; else { now.blk = new Map(); for (const k of Object.keys(d.blocks || {})) now.blk.set(k, sigOf(d.blocks[k])); }
      now.blocks = d.blocks; if (!old || old.g !== now.g) return null;
      const diff = (a, b) => { const s = new Set(); if (a !== b) { for (const [k, v] of b) if (a.get(k) !== v) s.add(k); for (const k of a.keys()) if (!b.has(k)) s.add(k); } return s; };
      const C = diff(old.blk, now.blk), D = diff(old.ds, now.ds); if (old.bver !== bver && !C.size) return null;
      let users = null; if (C.size || D.size) { const t = userTest(d, C, D); users = new Set(); for (const e of this.list) if (t(e)) users.add(e); }
      const r = new Set(); for (const [k, s] of lays) if (old.lays.get(k) !== s) r.add(k); for (const k of old.lays.keys()) if (!lays.has(k)) r.add(k);
      return { lays: r, users };
    }
    /** exact: bảo đảm mọi thay đổi (kể cả không được báo qua doc.touch) đã được ghi nhận — dùng cho hoàn tác */
    sync(exact) {
      const d = this.doc, L = this.list;
      if (this.rev !== d.rev || this.len !== L.length) {
        const gs = this.globalSig(); let lays, users = null; // lays: undefined: phần chung không đổi; null: đổi hình dạng mọi nơi; Set: layer đổi. users: đối tượng dùng khối / kiểu kích thước đã đổi
        if (gs !== this.gsig || !this.look) { const q = this.lookDiff(); lays = q && q.lays; users = q && q.users; this.gsig = gs; }
        if (lays !== null && !this.pendAll && this.arr && L.length >= QUICK && this.tree.size && this.quick(lays, users)) { /* đồng bộ nhanh xong */ }
        else this.full(lays, users);
        this.hint = null;
      }
      if (exact && this.unver) this.audit(Infinity);
      return this;
    }
    /** Đồng bộ đầy đủ: băm mọi đối tượng */
    full(lays, users) {
      const d = this.doc, L = this.list;
      const t0 = Date.now(); const gch = lays === null; // đổi chung về hình dạng (đổi layer / LTSCALE không làm đổi hình bao)
      const stamp = ++STAMP, H = this.hint, sure = this.trustNext && !gch; const changed = []; // sure: đối tượng đã có mục thì chắc chắn chưa đổi (hoàn tác chỉ đưa vào đối tượng mới)
      const fresh = []; const dirty = []; let moved = 0;
      for (let i = 0; i < L.length; i++) {
        const e = L[i]; let en = this.map.get(e); const s = en && sure && en.sig !== null ? en.sig : (H && H.get(e)) || sigOf(e);
        if (!en) { en = { e, sig: s, ord: i, mark: stamp, minx: 0, miny: 0, maxx: 0, maxy: 0, ok: false }; this.box(en); this.map.set(e, en); fresh.push(en); changed.push(e); continue; }
        en.mark = stamp; if (en.ord !== i) { en.ord = i; this.sv++; }
        if (s !== en.sig || (gch && HEAVY[e.type]) || (users && users.has(e))) { if (en.sig === null) this.unsig--; en.sig = s; dirty.push(en); changed.push(e); }
      }
      const bulk = dirty.length > Math.max(2000, L.length * 0.25); // trên ~25 % đối tượng đổi: tính hình bao rồi dựng lại cây một lượt (đo: gỡ+chèn từng mục chậm hơn từ đây)
      for (const en of dirty) if (this.rebox(en, bulk)) moved++;
      const gone = [];
      if (this.map.size > L.length) for (const [e, en] of this.map) if (en.mark !== stamp) { gone.push(en); changed.push(e); }
      for (const en of gone) { this.map.delete(en.e); if (this.geo) this.geo.gone(en); }
      if (fresh.length || gone.length) this.sv++;
      if (!this.tree.size || bulk || fresh.length + gone.length > L.length / 3) { // nhiều thay đổi: dựng lại cả cây (nhanh hơn)
        this.tree.clear(); const items = []; for (const en of this.map.values()) if (en.ok) items.push(en); this.tree.load(items); this.stats.rebuilds++;
      } else { for (const en of gone) if (en.ok) this.tree.remove(en); for (const en of fresh) if (en.ok) this.tree.insert(en); }
      this.logPush(gch ? null : changed, lays); // đổi chung → null (dựng lại); còn lại ghi đủ danh sách đổi (kể cả thay nhiều: lớp GPU cập nhật từng phần)
      this.done(L); this.unver = false; this.trustNext = false; this.stats.last = Date.now() - t0; this.stats.moved = moved;
    }
    /** Đồng bộ nhanh: thành phần/thứ tự so với ảnh chụp danh sách (so địa chỉ), nội dung chỉ xét đối tượng được báo (doc.touch).
     *  Thay đổi không được báo sẽ được rà soát nền (audit) tìm ra sau. Trả về false nếu thay đổi quá lớn (dùng đồng bộ đầy đủ). */
    quick(lays, users) {
      const L = this.list, A = this.arr, t0 = Date.now(), H = this.hint; const changed = []; let moved = 0;
      let i0 = 0; const n = Math.min(A.length, L.length); while (i0 < n && A[i0] === L[i0]) i0++;
      if (i0 < A.length || i0 < L.length) {
        let a1 = A.length, l1 = L.length; while (a1 > i0 && l1 > i0 && A[a1 - 1] === L[l1 - 1]) { a1--; l1--; }
        if ((a1 - i0) + (l1 - i0) > L.length / 3) return false;
        const inL = new Set(); for (let i = i0; i < l1; i++) inL.add(L[i]);
        for (let i = i0; i < a1; i++) {
          const e = A[i]; if (inL.has(e)) continue; const en = this.map.get(e); if (!en) continue;
          this.map.delete(e); if (this.geo) this.geo.gone(en); if (en.ok) this.tree.remove(en); changed.push(e); this.pend.delete(e);
        }
        for (let i = i0; i < l1; i++) {
          const e = L[i]; if (this.map.has(e)) continue;
          const en = { e, sig: (H && H.get(e)) || sigOf(e), ord: i, mark: 0, minx: 0, miny: 0, maxx: 0, maxy: 0, ok: false }; this.box(en); this.map.set(e, en);
          if (en.ok) this.tree.insert(en); changed.push(e); this.pend.delete(e);
        }
        // thứ tự vẽ: ord chỉ cần tăng dần theo danh sách → chỉ đánh số lại vùng giữa, nằm giữa ord hai bên (xoá không cần đánh lại)
        const cnt = l1 - i0;
        if (cnt) {
          const hi = l1 < L.length ? this.map.get(L[l1]).ord : Infinity; const lo = i0 > 0 ? this.map.get(L[i0 - 1]).ord : (isFinite(hi) ? hi - cnt - 1 : 0);
          const step = isFinite(hi) ? (hi - lo) / (cnt + 1) : 1;
          if (step > 1e-6 * Math.max(1, Math.abs(lo), isFinite(hi) ? Math.abs(hi) : 0)) for (let i = i0; i < l1; i++) this.map.get(L[i]).ord = lo + step * (i - i0 + 1);
          else for (let i = 0; i < L.length; i++) this.map.get(L[i]).ord = i; // hết khe: đánh số lại cả danh sách
        }
        moved = -1; this.sv++; // đánh dấu: thành phần đổi → chụp lại danh sách
      }
      const struct = moved < 0; moved = 0;
      if (users) for (const e of users) this.pend.add(e);
      const bulk = this.pend.size > Math.max(2000, L.length * 0.25);
      for (const e of this.pend) { const en = this.map.get(e); if (!en) continue; if (this.recheck(en, bulk)) { changed.push(e); moved++; } else if (users && users.has(e)) { this.rebox(en, bulk); changed.push(e); moved++; } }
      if (bulk && moved) { this.tree.clear(); const items = []; for (const en of this.map.values()) if (en.ok) items.push(en); this.tree.load(items); this.stats.rebuilds++; }
      this.logPush(changed, lays); this.done(L, !struct); this.stats.quick++; this.stats.last = Date.now() - t0; this.stats.moved = moved;
      if (this.trustNext && !this.unver) { /* thay đổi đã biết hết (hoàn tác/làm lại áp đối tượng mới): vẫn chính xác */ }
      else { this.unver = true; this.aud = 0; this.schedule(); }
      this.trustNext = false; return true;
    }
    /** lays: tên (HOA) các layer đổi thuộc tính ở phiên bản này — cho lớp GPU (lookSince) */
    logPush(ents, lays) {
      this.ver++; this.log.push({ ver: this.ver, full: !ents, ents, lays: lays || null }); this.logN = (this.logN || 0) + (ents ? ents.length : 0);
      // giới hạn bộ nhớ của nhật ký: bỏ mục cũ nhất (người hỏi phiên bản cũ hơn sẽ nhận null → dựng lại)
      while (this.log.length > 64 || (this.log.length > 1 && this.logN > Math.max(200000, this.list.length * 2))) { const o = this.log.shift(); this.logN -= o.ents ? o.ents.length : 0; }
    }
    done(L, keepArr) { this.pend.clear(); this.pendAll = false; if (!keepArr) this.arr = L.length >= QUICK ? L.slice() : null; this.rev = this.doc.rev; this.len = L.length; this.stats.syncs++; }
    /** Băm lại một mục; đổi thì tính lại hình bao. Trả về true nếu nội dung đổi.
     *  Mục chưa băm (sig null, sau prime): ghi chữ ký; được báo sửa (doc.touch) thì coi là đổi, còn rà soát nền chỉ báo đổi khi hình bao khác */
    recheck(en, bulk, audit) {
      const s = sigOf(en.e);
      if (en.sig === null) { en.sig = s; this.unsig--; const mv = this.rebox(en, bulk); return audit ? mv : true; }
      if (s === en.sig) return false; en.sig = s; this.rebox(en, bulk); return true;
    }
    /** Băm ngay mọi mục chưa có chữ ký (gọi trước khi một lệnh sửa bản vẽ: thay đổi không báo qua doc.touch vẫn được nhận ra) */
    fillSigs() {
      if (this.unsig <= 0) return;
      for (const en of this.map.values()) if (en.sig === null) en.sig = sigOf(en.e);
      this.unsig = 0;
    }
    /** Tính lại hình bao; bulk: không sửa cây (người gọi dựng lại cả cây) */
    rebox(en, bulk) {
      const o = { minx: en.minx, miny: en.miny, maxx: en.maxx, maxy: en.maxy, ok: en.ok };
      const b = E.bbox(en.e, this.doc); const ok = !!(b && isFinite(b.minx) && b.minx <= b.maxx);
      if (ok === o.ok && (!ok || (b.minx === o.minx && b.miny === o.miny && b.maxx === o.maxx && b.maxy === o.maxy))) return false;
      if (o.ok && !bulk) this.tree.remove(en);
      en.ok = ok; if (ok) { en.minx = b.minx; en.miny = b.miny; en.maxx = b.maxx; en.maxy = b.maxy; if (!bulk) this.tree.insert(en); }
      return true;
    }
    /** Rà soát (từng lát budgetMs): băm lại các đối tượng chưa được kiểm từ lần đồng bộ nhanh; thay đổi tìm thấy ghi thành phiên bản mới.
     *  Trả về true khi đã rà hết. */
    audit(budgetMs) {
      if (!this.unver) return true;
      const d = this.doc, L = this.list;
      if (this.rev !== d.rev || this.len !== L.length) { this.sync(); if (!this.unver) return true; }
      const t0 = Date.now(); const found = [];
      while (this.aud < L.length) {
        const en = this.map.get(L[this.aud++]); if (en && this.recheck(en, false, true)) found.push(en.e);
        if ((this.aud & 1023) === 0 && Date.now() - t0 > budgetMs) break;
      }
      if (found.length) { this.logPush(found); this.stats.late += found.length; const f = CAD.Spatial.onLate; if (f) try { f(this, found); } catch (err) { /* chỉ để vẽ lại */ } }
      if (this.aud < L.length) return false;
      this.unver = false; this.stats.audits++; return true;
    }
    /** Một lát việc nền: rà soát, xong thì chuẩn bị trước phần ghi hoàn tác. Trả về true khi hết việc */
    idle(ms) { const t0 = Date.now(); if (!this.audit(ms)) return false; const u = this.doc.undo_; return !u || !u.ahead || u.ahead(this, Math.max(2, ms - (Date.now() - t0))); }
    /** Lên lịch rà soát nền theo lát nhỏ (không chặn luồng chính): dùng hết thời gian rảnh của trình duyệt (requestIdleCallback), không có thì lát 6 ms */
    schedule() {
      if (this._tm || typeof setTimeout !== 'function') return;
      const ric = typeof requestIdleCallback === 'function' ? requestIdleCallback : null;
      const next = () => {
        if (ric) this._tm = ric((dl) => { this._tm = null; if (!this.idle(Math.max(4, dl.timeRemaining() - 1))) next(); }, { timeout: 500 });
        else { this._tm = setTimeout(() => { this._tm = null; if (!this.idle(6)) next(); }, 16); if (this._tm && this._tm.unref) this._tm.unref(); }
      };
      next();
    }
    /** Dựng dần (từng lát budgetMs) để luồng chính không bị treo sau khi mở bản vẽ lớn; trả về true khi xong.
     *  Nếu bản vẽ đổi giữa chừng, các mục đã tính vẫn dùng được: sync() bình thường sẽ hoàn tất. */
    prime(budgetMs = 12) {
      const d = this.doc, L = this.list;
      if (this.rev === d.rev && this.len === L.length) return true;
      if (this.pre && this.pre.length !== L.length * 4) this.pre = null; // pre: hình bao tính sẵn ở luồng nền
      if (this._pRev !== d.rev || this._pLen !== L.length) { this._pi = 0; this._pRev = d.rev; this._pLen = L.length; }
      const t0 = Date.now();
      while (this._pi < L.length) {
        const e = L[this._pi]; let en = this.map.get(e);
        // chữ ký (băm cả đối tượng, ~40 % thời gian dựng) để sau: rà soát nền tính khi rảnh (sig null = chưa băm)
        if (!en) { en = { e, sig: null, ord: this._pi, mark: 0, minx: 0, miny: 0, maxx: 0, maxy: 0, ok: false }; const P = this.pre; if (P) { const o = this._pi * 4; if (P[o] === P[o]) { en.ok = true; en.minx = P[o]; en.miny = P[o + 1]; en.maxx = P[o + 2]; en.maxy = P[o + 3]; } } else this.box(en); this.map.set(e, en); this.unsig++; } else en.ord = this._pi;
        this._pi++;
        if ((this._pi & 511) === 0 && Date.now() - t0 > budgetMs) return false;
      }
      if (this.map.size !== L.length) { this.pre = null; this.sync(); return true; } // có mục cũ không còn: để sync dọn
      this.sv++;
      this.tree.clear(); const items = []; for (const en of this.map.values()) if (en.ok) items.push(en); this.tree.load(items); this.stats.rebuilds++;
      this.gsig = this.globalSig(); this.lookDiff(); this.logPush(null); this.done(L); this._pi = 0; this.pre = null;
      this.unver = true; this.aud = 0; this.schedule(); // băm chữ ký các mục còn thiếu khi rảnh (đồng bộ chính xác thì băm ngay)
      return true;
    }
    box(en) {
      const b = E.bbox(en.e, this.doc); en.ok = !!(b && isFinite(b.minx) && b.minx <= b.maxx);
      if (en.ok) { en.minx = b.minx; en.miny = b.miny; en.maxx = b.maxx; en.maxy = b.maxy; }
    }
    /** Đối tượng có hình bao giao với box, theo thứ tự vẽ (thứ tự trong danh sách) */
    query(box, pad = 0) {
      this.sync();
      const q = pad ? { minx: box.minx - pad, miny: box.miny - pad, maxx: box.maxx + pad, maxy: box.maxy + pad } : box;
      const r = this.tree.search(q);
      if (r.length > 2000 && r.length > this.list.length / 8) { // kết quả lớn: lọc theo thứ tự danh sách thay vì sắp xếp
        const st = ++STAMP; for (const en of r) en.q = st; const out = [];
        for (const e of this.list) { const en = this.map.get(e); if (en && en.q === st) out.push(e); }
        return out;
      }
      r.sort((a, b) => a.ord - b.ord);
      return r.map((en) => en.e);
    }
    /** Số đối tượng có hình bao giao với box (không sắp xếp) */
    count(box) { this.sync(); return this.tree.search(box).length; }
    /** Hình bao đã lưu của đối tượng (null nếu không có) */
    bboxOf(e) { this.sync(); const en = this.map.get(e); return en && en.ok ? en : null; }
    /** Các đối tượng đã đổi kể từ phiên bản ver (null = cần dựng lại toàn bộ). exact=false: chấp nhận bỏ sót tạm thời thay đổi chưa rà soát (sẽ có ở phiên bản sau) */
    changesSince(ver, exact = true) {
      this.sync(exact); if (ver === this.ver) return [];
      const first = this.log[0]; if (!first || ver < first.ver - 1) return null;
      const out = new Set(); for (const l of this.log) if (l.ver > ver) { if (l.full) return null; for (const e of l.ents) out.add(e); }
      return [...out];
    }
    /** Như changesSince(ver, false) kèm layer đổi, cho lớp GPU: { ents: Set đối tượng tự đổi, lays: Set tên HOA layer đổi };
     *  null = khối, kiểu kích thước đổi hoặc nhật ký đã cắt */
    lookSince(ver) {
      this.sync(); const ents = new Set(), lays = new Set(); if (ver === this.ver) return { ents, lays };
      const first = this.log[0]; if (!first || ver < first.ver - 1) return null;
      for (const l of this.log) if (l.ver > ver) { if (l.full) return null; for (const e of l.ents) ents.add(e); if (l.lays) for (const k of l.lays) lays.add(k); }
      return { ents, lays };
    }
  }

  /** Chỉ mục của danh sách đối tượng (mỗi mảng một chỉ mục; chỉ dùng cho danh sách lớn) */
  const MIN = 400;
  function indexOf(doc, list) {
    if (!doc || !list) return null;
    let m = doc._spatial; if (!m) { m = new WeakMap(); Object.defineProperty(doc, '_spatial', { value: m, writable: true, enumerable: false }); }
    let ix = m.get(list); if (!ix) { ix = new SpatialIndex(doc, list); m.set(list, ix); }
    return ix.sync();
  }
  /** Lọc đối tượng của danh sách có hình bao giao với box: dùng chỉ mục khi danh sách lớn, ngược lại duyệt tuần tự */
  function query(doc, list, box, pad = 0) {
    if (list.length >= MIN) return indexOf(doc, list).query(box, pad);
    const q = { minx: box.minx - pad, miny: box.miny - pad, maxx: box.maxx + pad, maxy: box.maxy + pad }; const out = [];
    for (const e of list) { const b = E.bbox(e, doc); if (b && b.minx <= q.maxx && b.maxx >= q.minx && b.miny <= q.maxy && b.maxy >= q.miny) out.push(e); }
    return out;
  }
  CAD.RTree = RTree; RTree.RS = RT; // RTree.RS.use = false: nạp hàng loạt bằng JS (đối chiếu)
  /** Chỉ mục của danh sách (tạo nếu chưa có) nhưng chưa đồng bộ — dùng với prime() */
  function lazyIndex(doc, list) {
    let m = doc._spatial; if (!m) { m = new WeakMap(); Object.defineProperty(doc, '_spatial', { value: m, writable: true, enumerable: false }); }
    let ix = m.get(list); if (!ix) { ix = new SpatialIndex(doc, list); m.set(list, ix); } return ix;
  }
  /** Băm nốt chữ ký còn thiếu của mọi chỉ mục của bản vẽ (trước khi sửa) */
  function fillSigs(doc) { const L = doc && doc._ixs; if (L) for (const ix of L) ix.fillSigs(); }
  CAD.Spatial = { SpatialIndex, indexOf, lazyIndex, query, sigOf, fillSigs, MIN, QUICK, onLate: null };
})(globalThis.CAD);
