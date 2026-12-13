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
      let n = this.build(items.slice(), 0, items.length - 1, 0);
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
  const f64 = new Float64Array(1), i32 = new Int32Array(f64.buffer);
  // Không băm tên khoá (cấu trúc mỗi loại đối tượng cố định) để nhanh gấp đôi: ~0,4 µs/đối tượng
  function hashVal(h, v, dp) {
    if (typeof v === 'number') { f64[0] = v; h = Math.imul(h ^ i32[0], 16777619); return Math.imul(h ^ i32[1], 16777619); }
    if (typeof v === 'string') { h = Math.imul(h ^ v.length, 16777619); for (let i = 0; i < v.length; i++) h = Math.imul(h ^ v.charCodeAt(i), 16777619); return h; }
    if (v === null || typeof v !== 'object') return Math.imul(h ^ (v === true ? 3 : v === false ? 5 : 11), 16777619);
    if (dp > 32) return h; // đủ sâu cho biên mặt cắt (loops → cạnh → điểm)
    if (Array.isArray(v)) { h = Math.imul(h ^ (v.length + 17), 16777619); for (let i = 0; i < v.length; i++) h = hashVal(h, v[i], dp + 1); return h; }
    let n = 0; for (const k in v) { if (k.charCodeAt(0) === 95) continue; n++; h = hashVal(h, v[k], dp + 1); } // bỏ khoá tạm "_..."
    return Math.imul(h ^ n, 16777619);
  }
  const sigOf = (o) => hashVal(2166136261, o, 0);

  /* ======================= Chỉ mục không gian của một danh sách đối tượng ======================= */
  const HEAVY = { insert: 1, dim: 1, fcf: 1, tblock: 1, text: 1, attdef: 1, hatch: 1 }; // hình bao phụ thuộc bảng khối / kiểu kích thước / phông
  let STAMP = 1;
  class SpatialIndex {
    constructor(doc, list) {
      this.doc = doc; this.list = list; this.tree = new RTree(9); this.map = new Map();
      this.rev = -1; this.len = -1; this.gsig = 0; this.ver = 0; this.log = []; this.stats = { syncs: 0, rebuilds: 0, last: 0 };
    }
    /** Chữ ký chung: thay đổi → hình bao của khối/kích thước/chữ cần tính lại, lớp GPU dựng lại toàn bộ */
    globalSig() { const d = this.doc; return sigOf([d.blockVer || 0, d.dimStyle || 0, d.ltscale || 1, d.layers || 0]); }
    sync() {
      const d = this.doc, L = this.list;
      if (this.rev === d.rev && this.len === L.length) return this;
      const t0 = Date.now(); const gs = this.globalSig(); const gch = gs !== this.gsig; this.gsig = gs;
      const stamp = ++STAMP; const changed = []; const fresh = []; let moved = 0;
      for (let i = 0; i < L.length; i++) {
        const e = L[i]; let en = this.map.get(e); const s = sigOf(e);
        if (!en) { en = { e, sig: s, ord: i, mark: stamp, minx: 0, miny: 0, maxx: 0, maxy: 0, ok: false }; this.box(en); this.map.set(e, en); fresh.push(en); changed.push(e); continue; }
        en.mark = stamp; en.ord = i;
        if (s !== en.sig || (gch && HEAVY[e.type])) {
          en.sig = s; const o = { minx: en.minx, miny: en.miny, maxx: en.maxx, maxy: en.maxy, ok: en.ok };
          const b = E.bbox(e, d); const ok = !!(b && isFinite(b.minx) && b.minx <= b.maxx);
          if (ok !== o.ok || (ok && (b.minx !== o.minx || b.miny !== o.miny || b.maxx !== o.maxx || b.maxy !== o.maxy))) {
            if (o.ok) this.tree.remove(en);
            en.ok = ok; if (ok) { en.minx = b.minx; en.miny = b.miny; en.maxx = b.maxx; en.maxy = b.maxy; this.tree.insert(en); }
            moved++;
          }
          changed.push(e);
        }
      }
      const gone = [];
      if (this.map.size > L.length) for (const [e, en] of this.map) if (en.mark !== stamp) { gone.push(en); changed.push(e); }
      for (const en of gone) this.map.delete(en.e);
      if (!this.tree.size || fresh.length + gone.length > L.length / 3) { // nhiều thay đổi: dựng lại cả cây (nhanh hơn)
        this.tree.clear(); const items = []; for (const en of this.map.values()) if (en.ok) items.push(en); this.tree.load(items); this.stats.rebuilds++;
      } else { for (const en of gone) if (en.ok) this.tree.remove(en); for (const en of fresh) if (en.ok) this.tree.insert(en); }
      this.ver++; const full = gch || fresh.length + gone.length > L.length / 3;
      this.log.push({ ver: this.ver, full, ents: full ? null : changed }); if (this.log.length > 64) this.log.shift();
      this.rev = d.rev; this.len = L.length; this.stats.syncs++; this.stats.last = Date.now() - t0; this.stats.moved = moved;
      return this;
    }
    /** Dựng dần (từng lát budgetMs) để luồng chính không bị treo sau khi mở bản vẽ lớn; trả về true khi xong.
     *  Nếu bản vẽ đổi giữa chừng, các mục đã tính vẫn dùng được: sync() bình thường sẽ hoàn tất. */
    prime(budgetMs = 12) {
      const d = this.doc, L = this.list;
      if (this.rev === d.rev && this.len === L.length) return true;
      if (this._pRev !== d.rev || this._pLen !== L.length) { this._pi = 0; this._pRev = d.rev; this._pLen = L.length; }
      const t0 = Date.now();
      while (this._pi < L.length) {
        const e = L[this._pi]; let en = this.map.get(e);
        if (!en) { en = { e, sig: sigOf(e), ord: this._pi, mark: 0, minx: 0, miny: 0, maxx: 0, maxy: 0, ok: false }; this.box(en); this.map.set(e, en); } else en.ord = this._pi;
        this._pi++;
        if ((this._pi & 511) === 0 && Date.now() - t0 > budgetMs) return false;
      }
      if (this.map.size !== L.length) { this.sync(); return true; } // có mục cũ không còn: để sync dọn
      this.tree.clear(); const items = []; for (const en of this.map.values()) if (en.ok) items.push(en); this.tree.load(items); this.stats.rebuilds++;
      this.gsig = this.globalSig(); this.ver++; this.log.push({ ver: this.ver, full: true, ents: null }); if (this.log.length > 64) this.log.shift();
      this.rev = d.rev; this.len = L.length; this._pi = 0; return true;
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
    /** Các đối tượng đã đổi kể từ phiên bản ver (null = cần dựng lại toàn bộ) */
    changesSince(ver) {
      this.sync(); if (ver === this.ver) return [];
      const first = this.log[0]; if (!first || ver < first.ver - 1) return null;
      const out = new Set(); for (const l of this.log) if (l.ver > ver) { if (l.full) return null; for (const e of l.ents) out.add(e); }
      return [...out];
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
  CAD.RTree = RTree;
  /** Chỉ mục của danh sách (tạo nếu chưa có) nhưng chưa đồng bộ — dùng với prime() */
  function lazyIndex(doc, list) {
    let m = doc._spatial; if (!m) { m = new WeakMap(); Object.defineProperty(doc, '_spatial', { value: m, writable: true, enumerable: false }); }
    let ix = m.get(list); if (!ix) { ix = new SpatialIndex(doc, list); m.set(list, ix); } return ix;
  }
  CAD.Spatial = { SpatialIndex, indexOf, lazyIndex, query, sigOf, MIN };
})(globalThis.CAD);
