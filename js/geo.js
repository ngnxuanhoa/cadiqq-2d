/* CADIQQ - Dựng hình bao và đỉnh GPU song song khi mở bản vẽ lớn: luồng đọc tệp (dxfworker.js) còn giữ cả bản vẽ trong bộ nhớ nên làm luôn một phần.
   Đối tượng mô hình chia thành khúc; luồng nền làm từ đầu danh sách, luồng chính làm từ cuối lên, gặp nhau thì xong. Hai lượt:
   1) hình bao từng đối tượng (cho chỉ mục không gian); 2) khi biết tỉ lệ khung nhìn: chia nét bằng đúng bộ chia của gl.js (GLLayer.baker).
   Sau đó luồng chính cấp số thứ tự vẽ đầu tiên của từng khúc và ô ký tự trong atlas chữ, luồng nền sửa vào đỉnh rồi chuyển quyền bộ nhớ về.
   Ghép các khúc theo thứ tự bản vẽ → đỉnh, lô, thứ tự như dựng một mạch. Có trục trặc (phông tới muộn, atlas đầy, quá nhiều nét mặt cắt...): bỏ, luồng chính tự dựng như cũ. */
(function (CAD) {
  'use strict';
  const E = CAD.E, ZTOP = 3e6;
  const okBox = (b) => !!(b && isFinite(b.minx) && b.minx <= b.maxx);
  const grow = (u, a, b, c, d) => { if (a < u[0]) u[0] = a; if (b < u[1]) u[1] = b; if (c > u[2]) u[2] = c; if (d > u[3]) u[3] = d; };
  const none = () => [Infinity, Infinity, -Infinity, -Infinity];

  /* ---------- Phía luồng nền ---------- */
  /** Hình bao các đối tượng i0…i1 của M (NaN: không có); vis: hình bao chung của các đối tượng đang hiện. Ngắt quãng được (CAD.Slice) */
  function* boxesG(doc, M, i0, i1) {
    const bb = new Float64Array((i1 - i0) * 4), vis = none(), SL = CAD.Slice;
    for (let i = i0, o = 0; i < i1; i++, o += 4) { const e = M[i], b = E.bbox(e, doc); if (!okBox(b)) bb.fill(NaN, o, o + 4); else { bb[o] = b.minx; bb[o + 1] = b.miny; bb[o + 2] = b.maxx; bb[o + 3] = b.maxy; if (isFinite(b.maxx) && doc.isVisible(e)) grow(vis, b.minx, b.miny, b.maxx, b.maxy); } if (SL.due()) yield; }
    return { bb, vis };
  }
  /** Lớp GPU không có ngữ cảnh: chỉ để dùng bộ chia nét. o.cap: khả năng của lớp thật */
  function layer(o) { const g = new CAD.GL.GLLayer(null, true), c = o.cap; for (const k of ['fill', 'img', 'cross', 'dashW', 'txt']) g[k] = c[k] ? {} : null; g.atlas = c.txt ? new CAD.GL.VAtlas() : null; g.nEnt = o.nEnt; return g; }
  /** Chia nét một khúc → dữ liệu phẳng, gửi được giữa các luồng. Số thứ tự vẽ tính từ 0. Ngắt quãng được */
  function* bakeG(g, doc, ents, o) {
    const job = { arr: ents, i: 0, rest: [], hz: 0, ms: 0, zOf: new Map(), gap: o.gap, fin: { next: () => ({ done: true }) } }, at = new Map(ents.map((e, i) => [e, i])), imgs = [];
    const bk = job.bk = g.baker(doc, 0.25 / o.scale, o.ox, o.oy, (e, n) => { const z = job.hz; job.zOf.set(e, [z, n]); job.hz = Math.min(ZTOP, z + n - 1 + o.gap); return z; }, 0);
    const one = bk.one; bk.one = (e, u) => { g.sawImg = false; const r = one(e, u); if (g.sawImg) imgs.push(at.get(e)); return r; };
    { const SL = CAD.Slice; for (;;) { const u = SL.until; let ok; try { ok = g.stepBuild(job, u ? Math.max(1, u - Date.now()) : Infinity); } finally { SL.until = u; } if (ok) break; yield; } }
    const L = [...bk.styles.values(), ...bk.tstyles.values()], no = new Map(L.map((s, i) => [s, i])); let len = 0; for (const s of L) len += s.n * s.stride;
    const F = new Float32Array(len); let p = 0; const styles = L.map((s) => {
      const q = { key: s.key, kind: s.kind, color: s.color, lt: s.lt, lts: s.lts, lw: s.lw, n: s.n, stride: s.stride, ly: s.ly, x0: s.x0, run: s.run, nd: s.nd, pat: s.pat, z: s.z, at: p }; if (s.src) { q.src = Object.assign({}, s.src); delete q.src.make; }
      for (const c of s.chunks) { F.set(c.f.subarray(0, c.n), p); p += c.n; } s.chunks = null; s.cur = null; return q;
    });
    let nr = 0; for (const r of bk.rec.values()) nr += r.length; const RN = new Int32Array(ents.length).fill(-1), RD = new Float64Array(nr * 5), ZN = new Int32Array(ents.length * 2).fill(-1); p = 0;
    ents.forEach((e, i) => { const r = bk.rec.get(e), z = job.zOf.get(e); if (z) { ZN[i * 2] = z[0]; ZN[i * 2 + 1] = z[1]; } if (!r) return; RN[i] = r.length; for (const x of r) { RD[p++] = no.get(x[0]); RD[p++] = x[1]; RD[p++] = x[2]; RD[p++] = x[4]; RD[p++] = x[5] === undefined ? NaN : x[5]; } });
    return { styles, nt: bk.tstyles.size, F, RN, RD, ZN, rest: job.rest.map((e) => at.get(e)), part: [...bk.part].map(([e, l]) => [at.get(e), l]), imgs, cnt: bk.cnt, hz: job.hz, hsegs: bk.hsegOf() };
  }
  const drain = (it) => CAD.Slice.drain(it), boxes = (doc, L) => drain(boxesG(doc, L, 0, L.length)), bake = (g, doc, L, o) => drain(bakeG(g, doc, L, o));
  /** Sửa đỉnh: cộng số thứ tự đầu của khúc, đổi ô ký tự tạm (4·số + 0…1) thành toạ độ trong atlas (uv: [u0, v0, u1, v1] từng ký tự; không có: toạ độ đã đúng) */
  function fix(b, base, uv) {
    const F = b.F; for (const s of b.styles) {
      const st = s.stride, end = s.at + s.n * st; if (s.kind === 'tex') { s.z = Math.min(ZTOP, s.z + base); continue; } // ảnh vân: thứ tự nằm ở lô
      if (uv && s.kind === 't') for (let i = s.at + 2; i < end; i += st) { const k = Math.floor(F[i] / 4), u = F[i] - 4 * k, v = F[i + 1], o = k * 4; F[i] = u === 0 ? uv[o] : u === 1 ? uv[o + 2] : uv[o] + u * (uv[o + 2] - uv[o]); F[i + 1] = v === 0 ? uv[o + 1] : v === 1 ? uv[o + 3] : uv[o + 1] + v * (uv[o + 3] - uv[o + 1]); }
      if (base) for (let i = s.at + st - 1; i < end; i += st) F[i] = Math.min(ZTOP, F[i] + base);
    }
    if (base) { const R = b.RD, Z = b.ZN; for (let i = 3; i < R.length; i += 5) R[i] = Math.min(ZTOP, R[i] + base); for (let i = 0; i < Z.length; i += 2) if (Z[i] >= 0) Z[i] = Math.min(ZTOP, Z[i] + base); }
    return b;
  }

  /* ---------- Phía luồng chính ---------- */
  /** Xếp ô cho các ký tự luồng nền cần: [[phông [họ, đậm, nghiêng] | null, ký tự, bề rộng ô]…] → [u0, v0, u1, v1]…; null: atlas đầy hoặc phông đo khác nhau */
  function place(atlas, list) {
    const uv = new Float64Array(list.length * 4); for (let i = 0; i < list.length; i++) { const [f, ch, w] = list[i], T = f && CAD.Fonts.face(...f); if (f && !T) return null; const g = (T ? atlas.sub(T) : atlas).glyph(ch); if (!g || g.w !== w) return null; uv.set([g.u0, g.v0, g.u1, g.v1], i * 4); }
    return uv;
  }
  /** Ghép các khúc (đúng thứ tự) thành một lần dựng của lớp g, chia lát theo CAD.Slice; sau đó gọi g.endBuild(job) */
  function* merge(g, job, outs) {
    const styles = new Map(), tstyles = new Map(), rec = new Map(), part = new Map(), cnt = {}, SL = CAD.Slice, M = job.arr; let hsegs = 0, k = 0, i0 = 0;
    for (const b of outs) {
      const nt = b.styles.length - b.nt, S = [], at = []; b.styles.forEach((q, i) => {
        const m = i < nt ? styles : tstyles; let s = m.get(q.key); if (!s) { s = Object.assign({}, q, { n: 0, chunks: [] }); delete s.at; if (s.src) s.src.make = CAD.GL.gradMake(s.src.st); m.set(q.key, s); }
        S.push(s); at.push(s.n); const len = q.n * q.stride; if (len) s.chunks.push({ f: b.F.subarray(q.at, q.at + len), n: len }); s.n += q.n;
      });
      const { RN, RD, ZN } = b; for (let i = 0, p = 0; i < RN.length; i++) {
        const e = M[i0 + i]; if (ZN[i * 2] >= 0) job.zOf.set(e, [ZN[i * 2], ZN[i * 2 + 1]]);
        if (RN[i] >= 0) { const r = new Array(RN[i]); for (let j = 0; j < r.length; j++, p += 5) { const sp = RD[p + 4]; r[j] = [S[RD[p]], RD[p + 1] + at[RD[p]], RD[p + 2], null, RD[p + 3], sp !== sp ? undefined : sp]; } rec.set(e, r); }
        if ((++k & 255) === 0 && SL.due()) yield;
      }
      for (const i of b.rest) job.rest.push(M[i0 + i]); for (const [i, l] of b.part) part.set(M[i0 + i], l); for (const c in b.cnt) cnt[c] = (cnt[c] || 0) + b.cnt[c]; hsegs += b.hsegs; i0 += RN.length;
    }
    job.i = M.length; job.bk = { styles, tstyles, rec, part, cnt, hsegOf: () => hsegs }; yield* g.finish(job);
  }

  /** Hai luồng cùng dựng: w là luồng đọc tệp */
  class Pair {
    constructor(w) { this.w = w; this.dead = false; this.gen = 0; this.st = 'fonts'; this.names = []; this.wake = null; this.t = Date.now(); this.poke = () => { const f = this.wake; this.wake = null; if (f) f(); }; }
    post(m) { this.t = Date.now(); m.gen = this.gen; this.w.postMessage(m); }
    fail(why) { if (this.dead) return; this.why = String((why && why.stack) || why); console.warn('Dựng hình song song:', this.why); this.kill(); this.poke(); }
    kill() { this.dead = true; if (this.tm) clearTimeout(this.tm); }
    /** Quá lâu không có tin (luồng nền treo, hết bộ nhớ) */
    late() { return Date.now() - this.t > 30000; }
    /** Đã có bảng của bản vẽ: đọc phông nét (chờ tối đa 1,5 s), xong thì cho luồng nền bắt đầu ngay khi nó gửi xong đối tượng */
    begin(M) { const X = CAD.SHX; this.n = M.nModel; this.size = Math.max(64, Math.ceil(this.n / 48)); this.N = Math.ceil(this.n / this.size); X.retry(); this.names = X.needed({ syms: M.syms }); for (const n of this.names) X.want(n); this.fonts(Date.now()); }
    fonts(t0) {
      if (this.dead) return; const X = CAD.SHX; if (this.names.some((n) => X.fonts.get(n) === 'wait') && Date.now() - t0 < 1500) { this.tm = setTimeout(() => this.fonts(t0), 8); return; }
      if (this.gen && X.ver() === this.shx) { this.st = 'boxed'; this.poke(); return; } // phông gọi trong MTEXT không có trên máy: hình bao đã đúng
      this.gen++; this.shx = X.ver(); this.post({ t: 'fonts', list: this.names.map((n) => [n, X.raw.get(n) || null]) }); this.open('box'); this.poke();
    }
    /** Mở một lượt: R[k] kết quả khúc k; luồng nền lấy khúc từ đầu, luồng chính từ cuối */
    open(st) { this.st = st; this.R = new Array(this.N); this.lo = 0; this.hi = this.N; this.out = 0; this.left = this.N; this.it = null; this.feed(); }
    feed() { while (this.out < 6 && this.lo < this.hi) { const k = this.lo++; this.out++; this.post({ t: this.st, k, i0: k * this.size, i1: Math.min(this.n, (k + 1) * this.size), o: this.o }); } }
    on(m) {
      if (this.dead) return; this.t = Date.now(); if (m.t === 'gerr') { this.fail(m.msg); return; } if (m.gen !== this.gen) return;
      if (m.t === 'fixed') { this.R[m.k] = m.b; if (--this.left === 0) { this.st = 'done'; this.poke(); } return; }
      if (m.t !== this.st) return; this.out--; if (m.t === 'bake') this.far.push(m.k); this.put(m.k, m.b); this.feed();
    }
    put(k, b) { this.R[k] = b; if (--this.left === 0) { if (this.st === 'box') this.boxed(); else this.settle(); this.poke(); } }
    boxed() {
      const X = CAD.SHX, a = this.whole = none(), v = this.vis = none(), bb = this.bb = new Float64Array(this.n * 4); let p = 0; const more = new Set([...X.fonts].filter(([, q]) => q === 'wait').map(([k]) => k));
      for (const b of this.R) { grow(v, ...b.vis); const q = b.bb; bb.set(q, p); p += q.length; for (let i = 0; i < q.length; i += 4) if (q[i] === q[i]) grow(a, q[i], q[i + 1], q[i + 2], q[i + 3]); for (const n of b.wants || []) if (!this.names.includes(n)) more.add(n); }
      this.st = 'boxed'; if (!more.size || this.gen > 3) return; this.st = 'fonts'; for (const n of more) { X.want(n); if (!this.names.includes(n)) this.names.push(n); } this.fonts(Date.now()); // MTEXT gọi phông riêng: đọc rồi tính lại
    }
    extents(d) { if (d.curLayout()) return d.extents(); const v = this.vis; return { minx: v[0], miny: v[1], maxx: v[2], maxy: v[3] }; }
    /** Lượt chia nét ở tỉ lệ scale cho lớp g */
    bake(d, g, scale) {
      const a = this.whole; this.g = g; this.far = []; this.uv = null; g.cancelJob();
      this.o = { scale, ox: isFinite(a[0]) ? (a[0] + a[2]) / 2 : 0, oy: isFinite(a[1]) ? (a[1] + a[3]) / 2 : 0, gap: CAD.GL.gapOf(this.n), nEnt: d.entities.length, lts: CAD.LINETYPES, cap: { fill: !!g.fill, img: !!g.img, cross: !!g.cross, dashW: !!g.dashW, txt: !!g.txt } }; this.open('bake');
    }
    settle() {
      let z = 0, hs = 0; const base = this.R.map((b) => { const q = z; z = Math.min(ZTOP, z + b.hz); hs += b.hsegs; return q; }); this.hz = z; if (hs > CAD.GL.HSEG_MAX) { this.fail('quá nhiều nét mặt cắt'); return; }
      const far = new Set(this.far), L = this.far.length ? this.R[this.far[this.far.length - 1]].glyphs : [], uv = place(this.g.atlas, L); if (!uv) { this.fail('atlas chữ'); return; }
      this.R.forEach((b, k) => { if (!far.has(k)) fix(b, base[k], null); }); this.left = far.size; this.st = far.size ? 'fix' : 'done'; if (far.size) this.post({ t: 'fix', uv, base });
    }
    /** Phần của luồng chính, tối đa ms: true: còn việc (gọi tiếp ngay); false: đang chờ luồng nền (đặt wake) */
    work(d, ms) {
      if (this.st !== 'box' && this.st !== 'bake') return false; const SL = CAD.Slice, until = Date.now() + ms, st = this.st;
      do {
        if (!this.it) { if (this.lo >= this.hi) return false; const k = this.k = --this.hi, i0 = k * this.size, i1 = Math.min(this.n, i0 + this.size); this.it = st === 'box' ? boxesG(d, d.model, i0, i1) : bakeG(this.g, d, d.model.slice(i0, i1), this.o); }
        SL.until = until; let r; try { r = this.it.next(); } finally { SL.until = 0; } if (r.done) { this.it = null; this.put(this.k, r.value); }
      } while (this.st === st && Date.now() < until); return true;
    }
    /** Ghép và nạp lên GPU, làm dần (ms) như View.prebuildGL; ix: chỉ mục đã dựng xong. true: hết việc */
    finisher(d, ix) {
      const g = this.g, o = this.o, outs = this.R, job = { doc: d, list: d.model, arr: d.model.slice(), scale: o.scale, ver: ix.ver, ox: o.ox, oy: o.oy, i: 0, rest: [], hz: this.hz, ms: 0, zOf: new Map(), gap: o.gap }, it = merge(g, job, outs), SL = CAD.Slice; this.R = [];
      const imgs = []; for (const k of this.far) for (const i of outs[k].imgs) imgs.push(job.arr[k * this.size + i]);
      return (ms) => {
        const t = Date.now(); if (!g.ok) return true; SL.until = t + ms; let r; try { r = it.next().done; } finally { SL.until = 0; } job.ms += Date.now() - t; if (!r) return false;
        g.lastWhy = ''; g.endBuild(job); g.stats.far = this.far.length / this.N; // phần việc luồng nền đã làm
        // ảnh: luồng nền coi như đang chờ; ảnh đã có sẵn trong bộ nhớ (bản vẽ khác cùng dùng) thì ghi lại đúng đối tượng đó
        if (imgs.length && CAD.Image.known(d) && !g.patch(d, ix, imgs)) g.release(); return true;
      };
    }
  }

  /** Phía luồng đọc tệp: nhận việc sau khi đã gửi hết đối tượng. meta: chuỗi JSON bảng của bản vẽ; d: bản vẽ vừa đọc */
  function serve(d, meta) {
    const M = JSON.parse(meta); M.cons = M.cp = null; const doc = CAD.docOf({ meta: M, blocks: d.blocks, model: [] }), L = d.model, X = CAD.SHX, out = new Map(); let lay = null; CAD.curDoc = doc;
    const never = () => new Promise(() => {}); X.setLoader(never, null); CAD.Image.setLoader(never, null); // phông, ảnh do luồng chính đọc: ở đây chỉ ghi nhận là cần
    return (m, send) => {
      if (m.t === 'fonts') { for (const [n, u] of m.list) if (u) X.register(n, u); else X.fonts.set(n, null); doc.blockVer = (doc.blockVer || 0) + 1; lay = null; out.clear(); }
      else if (m.t === 'box') { const b = drain(boxesG(doc, L, m.i0, m.i1)); b.wants = [...X.fonts].filter(([, v]) => v === 'wait').map(([k]) => k); send({ t: 'box', gen: m.gen, k: m.k, b }, [b.bb.buffer]); }
      else if (m.t === 'bake') { if (!lay) { Object.assign(CAD.LINETYPES, m.o.lts); lay = layer(m.o); } const b = bake(lay, doc, L.slice(m.i0, m.i1), m.o); out.set(m.k, b); send({ t: 'bake', gen: m.gen, k: m.k, b: { hz: b.hz, hsegs: b.hsegs, glyphs: lay.atlas ? lay.atlas.list : [] } }); }
      else if (m.t === 'fix') { for (const [k, b] of out) send({ t: 'fixed', gen: m.gen, k, b: fix(b, m.base[k], m.uv) }, [b.F.buffer, b.RN.buffer, b.RD.buffer, b.ZN.buffer]); out.clear(); }
    };
  }
  CAD.Geo = { boxes, layer, bake, fix, place, merge, Pair, serve, off: false };
})(globalThis.CAD);
