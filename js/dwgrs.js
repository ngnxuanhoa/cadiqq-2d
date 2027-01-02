/* CADIQQ 2D - Nạp bộ đọc DWG viết bằng Rust (WebAssembly, mã nguồn ở rust/dwgread).
   CAD.DWGRS.read(u8, ver, cp, decodeAnsi) đọc cả file và trả về đúng kết quả mà CAD.DWG.parse của bộ đọc JS trả về
   ({ layers, blocks, entities, header, … }), hoặc null khi chưa sẵn sàng; { err } khi file hỏng.
   Mỗi lần đọc dùng một phiên bản (instance) mới để bộ nhớ WebAssembly của file trước được giải phóng. */
(function (CAD) {
  'use strict';
  let mod = null; let spare = null; let pending = null; let failed = '';
  /** Hàm giải mã chữ ANSI theo bảng mã cho lần đọc đang chạy (Rust gọi sang khi chữ có ký tự ngoài ASCII) */
  let ansiFn = null;

  function wasmBytes() {
    const b64 = CAD.DWGRS_WASM; if (!b64) return null;
    if (typeof Buffer !== 'undefined' && Buffer.from) return new Uint8Array(Buffer.from(b64, 'base64'));
    const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u;
  }
  /** Hàm nhập cho một phiên bản: cần bộ nhớ của chính phiên bản đó */
  function imports(box) {
    return { env: {
      ansi(src, len, cp, dst, cap) {
        const mem = box.inst.exports.memory.buffer;
        const raw = new Uint8Array(mem, src, len);
        const s = ansiFn ? ansiFn(raw, cp) : String.fromCharCode.apply(null, raw);
        const n = Math.min(s.length, cap); const out = new Uint16Array(box.inst.exports.memory.buffer, dst, n);
        for (let i = 0; i < n; i++) out[i] = s.charCodeAt(i);
        return n;
      },
      now: () => performance.now(),
      js_atan2: Math.atan2, js_cos: Math.cos, js_sin: Math.sin, js_tan: Math.tan, js_hypot: (x, y) => Math.hypot(x, y), js_hypot3: (x, y, z) => Math.hypot(x, y, z), js_atan: Math.atan,
    } };
  }
  /** Tạo sẵn một phiên bản: đồng bộ nếu được (Node, worker), không thì bất đồng bộ (luồng chính của trình duyệt chặn biên dịch đồng bộ > 4 KB) */
  function prepare() {
    if (spare || pending || failed || typeof WebAssembly === 'undefined') return;
    try {
      if (!mod) { const b = wasmBytes(); if (!b) { failed = 'no-wasm'; return; } mod = new WebAssembly.Module(b); }
      const box = {}; box.inst = new WebAssembly.Instance(mod, imports(box)); spare = box.inst; return;
    } catch (e) { /* luồng chính: chuyển sang bất đồng bộ */ }
    const b = mod ? null : wasmBytes(); if (!mod && !b) { failed = 'no-wasm'; return; }
    const box = {};
    pending = (mod ? Promise.resolve(mod) : WebAssembly.compile(b))
      .then((m) => { mod = m; return WebAssembly.instantiate(m, imports(box)); })
      .then((i) => { box.inst = i; spare = i; pending = null; })
      .catch((e) => { failed = String(e && e.message || e); pending = null; });
  }
  /** Chờ bộ đọc sẵn sàng (dùng khi kiểm thử) */
  function ready() { prepare(); return pending ? pending.then(() => !!spare) : Promise.resolve(!!spare); }

  let KEYS = null;
  function keysOf(ex) { if (!KEYS) KEYS = new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.keys_ptr(), ex.keys_len())).split(','); return KEYS; }

  const ENT = ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POINT', 'SOLID', 'TEXT', 'ELLIPSE', '3DFACE', 'MTEXT', 'INSERT', 'SPLINE', 'HATCH', 'DIMENSION', 'LEADER', 'ATTDEF', 'MLINE']; // loại bản ghi theo số trên băng (ent.rs)
  /** Dựng lại giá trị từ băng nhị phân (định dạng: xem Out trong rust/dwgread/src/lib.rs) */
  function decode(buf, keys, cp, ansi) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let p = 0;
    const names = []; // chữ Latin-1 theo thứ tự xuất hiện
    const strs = []; // chữ lặp lại (tên lớp, kiểu đường, khối…)
    const W = buf.byteOffset & 1 ? null : new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength >> 1);
    const u16 = (n) => {
      if (p & 1) p++;
      if (n <= 8 && W) { // handle, tên ngắn: rất nhiều, khỏi tạo mảng tạm cho từng chuỗi
        const i = p >> 1; p += n * 2; const f = String.fromCharCode;
        switch (n) {
          case 0: return ''; case 1: return f(W[i]); case 2: return f(W[i], W[i + 1]); case 3: return f(W[i], W[i + 1], W[i + 2]); case 4: return f(W[i], W[i + 1], W[i + 2], W[i + 3]);
          case 5: return f(W[i], W[i + 1], W[i + 2], W[i + 3], W[i + 4]); case 6: return f(W[i], W[i + 1], W[i + 2], W[i + 3], W[i + 4], W[i + 5]);
          case 7: return f(W[i], W[i + 1], W[i + 2], W[i + 3], W[i + 4], W[i + 5], W[i + 6]); default: return f(W[i], W[i + 1], W[i + 2], W[i + 3], W[i + 4], W[i + 5], W[i + 6], W[i + 7]);
        }
      }
      const a = new Uint16Array(buf.buffer, buf.byteOffset + p, n); p += n * 2;
      if (n <= 8192) return String.fromCharCode.apply(null, a);
      let s = ''; for (let k = 0; k < n; k += 8192) s += String.fromCharCode.apply(null, a.subarray(k, Math.min(n, k + 8192))); return s;
    };
    const f64 = () => { const x = dv.getFloat64(p, true); p += 8; return x; };
    const u32 = () => { const n = dv.getUint32(p, true); p += 4; return n; };
    const RGB = new Map(); const rgb = (n) => { let s = RGB.get(n); if (s === undefined) RGB.set(n, s = '#' + n.toString(16).padStart(6, '0')); return s; };
    /** Biến ghi đè riêng của kích thước, đường dẫn (Over trong ent.rs) */
    const over = (o) => { const b = buf[p++]; if (b & 1) o.ov = val(); if (b & 2) o.ovx = val(); if (b & 4) { const h = val(); o._ova = { h, sah: f64() }; } };
    /** Thuộc tính ATTRIB, ATTDEF (Att trong ent.rs) → [vị trí, cỡ, kiểu; chữ; cờ ẩn, cố định] */
    const att = () => {
      const b = buf[p++], g = { p: { x: f64(), y: f64() }, h: f64(), rot: f64(), ha: dv.getInt32(p, true), va: dv.getInt32(p + 4, true) }; p += 8;
      if (b & 4) g.wf = f64(); if (b & 8) g.ob = f64(); if (b & 16) g.style = val(); const s = val(), f = {}; if (b & 1) f.hidden = true; if (b & 2) f.constant = true; return [g, s, f];
    };
    /** Hình khối *D của kích thước (Geo trong dimg.rs) → { g: hình, ins: tên các khối mũi tên (s: cỡ) } */
    const geo = () => {
      const b = buf[p++], P = () => ({ x: f64(), y: f64() }), col = () => { const c = buf[p++]; return c === 0 ? null : c === 1 ? 'BYLAYER' : c === 2 ? 'BYBLOCK' : c === 3 ? f64() : rgb(f64()); }, cl = b & 1 ? (o) => { const c = col(); if (c !== null) o.cl = c; return o; } : (o) => o;
      const list = (f) => { const A = new Array(u32()); for (let k = 0; k < A.length; k++) A[k] = f(); return A; }; let lc = null;
      const lines = list(() => [P(), P()]); if (b & 2) { lc = new Array(lines.length); for (let k = 0; k < lc.length; k++) lc[k] = col() ?? 0; }
      const arcs = list(() => cl({ c: P(), r: f64(), a1: f64(), a2: f64() })), arrows = list(() => cl(buf[p++] ? { dot: true, c: P(), r: f64() } : { pts: [P(), P(), P()] }));
      const texts = list(() => { const f = buf[p++], t = { p: P(), rot: f64(), s: '', h: f64(), ha: dv.getInt32(p, true), va: dv.getInt32(p + 4, true) }; p += 8; t.wf = f & 1 ? f64() : undefined; t.s = val(); t.style = f & 2 ? val() : undefined; return cl(t); });
      const g = { lines, arcs, arrows, texts }; if (b & 4) g.lc = lc; if (b & 1) g.hasCl = true; if (lc && !(b & 4)) g.lc = lc;
      const ins = list(val); ins.s = f64(); return { g, ins };
    };
    const lay = (o, fl) => { // layer, màu, nét (Com trong ent.rs)
      o.layer = val(); o.color = 'BYLAYER'; if (fl & 2) { const c = buf[p++]; o.color = c === 1 ? 'BYBLOCK' : c === 2 ? f64() : rgb(f64()); }
      o.lt = fl & 4 ? val() : 'BYLAYER'; o.lw = fl & 8 ? f64() : -1; if (fl & 16) { const t = buf[p++]; o.tr = t === 255 ? 'BYBLOCK' : t; } if (fl & 32) o.lts = f64();
    };
    /** Đối tượng Rust đã dựng sẵn (rust/dwgread/src/ent.rs) → { type, h: handle, e: đối tượng, pa: trên giấy, et, vid }; thứ tự trường của e như convert của dxf.js */
    function ent() {
      const kind = buf[p++], fl = buf[p] | buf[p + 1] << 8; p += 2; const h = fl & 1 ? val() : '', layer = val(); let color = 'BYLAYER', style;
      if (fl & 2) { const c = buf[p++]; color = c === 1 ? 'BYBLOCK' : c === 2 ? f64() : rgb(f64()); }
      const lt = fl & 4 ? val() : 'BYLAYER'; if (kind === 10 || (kind === 13 ? buf[p++] : (kind === 6 || kind === 9) && fl & 1024)) style = val();
      const o = { layer, color, lt, lw: fl & 8 ? f64() : -1 };
      if (fl & 16) { const t = buf[p++]; o.tr = t === 255 ? 'BYBLOCK' : t; }
      if (fl & 32) o.lts = f64();
      const zr = fl & 64 ? [f64(), f64()] : null; let zv = null; const R = { type: ENT[kind], h, e: o, pa: !!(fl & 256), et: fl & 128 ? f64() : -1, vid: null };
      switch (kind) {
        case 0: o.type = 'line'; o.p1 = { x: f64(), y: f64() }; o.p2 = { x: f64(), y: f64() }; break;
        case 1: o.type = 'circle'; o.c = { x: f64(), y: f64() }; o.r = f64(); break;
        case 2: o.type = 'arc'; o.c = { x: f64(), y: f64() }; o.r = f64(); o.a1 = f64(); o.a2 = f64(); break;
        case 3: {
          const n = dv.getUint32(p, true); p += 4; const P = new Array(n); if (fl & 2048) o.ltgen = true;
          if (fl & 4096) for (let k = 0; k < n; k++) { const q = P[k] = { x: f64(), y: f64(), b: f64() }, s = f64(), w = f64(); if (s > 0) q.sw = s; if (w > 0) q.ew = w; }
          else for (let k = 0; k < n; k++) P[k] = { x: f64(), y: f64(), b: 0 };
          o.type = 'pline'; o.pts = P; o.closed = !!(fl & 1024); if (fl & 512) { const V = R.vid = new Array(n); for (let k = 0; k < n; k++) V[k] = f64(); }
          if (fl & 8192) { zv = new Array(n); for (let k = 0; k < n; k++) zv[k] = f64(); } if (fl & 16384) R.type = 'POLYLINE'; break;
        }
        case 4: o.type = 'point'; o.p = { x: f64(), y: f64() }; break;
        case 5: o.type = 'solid'; o.pts = [{ x: f64(), y: f64() }, { x: f64(), y: f64() }, { x: f64(), y: f64() }, { x: f64(), y: f64() }]; o.closed = true; break;
        case 6: {
          if (style !== undefined) o.style = style; const x = f64(), y = f64(), th = f64(), rot = f64(), wf = f64(); if (fl & 2048) o.ob = f64();
          const ha = dv.getInt32(p, true), va = dv.getInt32(p + 4, true); p += 8; o.type = 'text'; o.p = { x, y }; o.h = th; o.rot = rot; o.text = val(); o.ha = ha; o.va = va; o.wf = wf; break;
        }
        case 7: o.type = 'ellipse'; o.c = { x: f64(), y: f64() }; o.maj = { x: f64(), y: f64() }; o.ratio = f64(); o.t1 = f64(); o.t2 = f64(); if (fl & 1024) o.tz = [f64(), f64(), f64()]; break; // tz: tròn, cung, elip trên mặt phẳng nghiêng
        case 8: o.type = 'pline'; o.pts = [{ x: f64(), y: f64(), b: 0 }, { x: f64(), y: f64(), b: 0 }, { x: f64(), y: f64(), b: 0 }, { x: f64(), y: f64(), b: 0 }]; o.closed = true; break;
        case 9: {
          if (style !== undefined) o.style = style; const x = f64(), y = f64(), th = f64(), rot = f64(), w = f64(), wf = fl & 2048 ? f64() : 1;
          const ha = dv.getInt32(p, true), va = dv.getInt32(p + 4, true); p += 8; const b = buf[p++], m = { s: '', w, h: th };
          if (b & 1) m.rh = f64(); if (b & 2) m.dir = f64(); if (b & 4) m.ls = f64(); if (b & 8) m.lsf = f64();
          const s = val(), raw = val(); m.s = raw === null ? s : raw;
          if (b & 64) { const k = buf[p++]; m.bg = { f: f64(), s: f64(), c: f64() }; if (k & 1) m.bg.tc = f64(); if (k & 2) m.bg.tr = f64(); } // nền che
          const cols = () => { const c = { t: f64(), n: f64(), H: f64(), w: f64(), g: f64(), a: f64(), f: f64(), h: new Array(u32()) }; for (let k = 0; k < c.h.length; k++) c.h[k] = f64(); return c; };
          if (b & 16) m.col = cols(); if (b & 32) { const c = cols(), hs = new Array(u32()); for (let k = 0; k < hs.length; k++) hs[k] = val(); m._cols = { c, hs }; R.cols = true; } // tệp trước 2018: dxf.js gộp các cột (joinCols)
          o.type = 'text'; o.p = { x, y }; o.h = th; o.rot = rot; o.text = s; o.ha = ha; o.va = va; if (fl & 2048) o.wf = wf; o.mt = m; if (fl & 4096) o.sk = [-1, 0]; break;
        }
        case 10: o.type = 'insert'; o.name = style; o.p = { x: f64(), y: f64() }; o.sx = f64(); o.sy = f64(); o.rot = f64();
          if (fl & 1024) { // thuộc tính theo tag: giá trị, và vị trí riêng (_attW)
            o.atts = {}; let W = null; for (let n = u32(); n > 0; n--) { const t = val(), af = buf[p] | buf[p + 1] << 8; p += 2; const c = {}; lay(c, af); const [g, s, f] = att(); o.atts[t] = s; (W || (W = {}))[t] = Object.assign(g, c, f); }
            if (W) o._attW = W;
          }
          break;
        case 11: {
          o.type = 'spline'; o.deg = u32(); const K = o.knots = new Array(u32()); for (let k = 0; k < K.length; k++) K[k] = f64();
          const C = o.ctrl = new Array(u32()); for (let k = 0; k < C.length; k++) C[k] = { x: f64(), y: f64() };
          if (fl & 1024) { const Q = o.w = new Array(C.length); for (let k = 0; k < Q.length; k++) Q[k] = f64(); }
          if (fl & 2048) { zv = new Array(C.length); for (let k = 0; k < zv.length; k++) zv[k] = f64(); }
          if (fl & 4096) { // đi qua điểm
            const b = buf[p++], kp = b & 4 ? buf[p++] : null, P = () => ({ x: f64(), y: f64() }), t0 = b & 8 ? P() : null, t1 = b & 16 ? P() : null, F = new Array(u32()); for (let k = 0; k < F.length; k++) F[k] = P();
            if (b & 1) o.closed = true; if (F.length) o.fit = F; if (b & 2) o.periodic = true; if (kp !== null) o.kp = kp; if (t0) o.t0 = t0; if (t1) o.t1 = t1;
          }
          break;
        }
        case 12: {
          const pat = val(), scale = f64(), ang = f64(); if (fl & 1024) o.isl = buf[p++]; const loops = new Array(u32());
          for (let i = 0; i < loops.length; i++) {
            const L = loops[i] = new Array(u32()), b = buf[p++], f = b & 2 ? buf[p++] : -1;
            if (b & 1) for (let k = 0; k < L.length; k++) L[k] = { x: f64(), y: f64(), b: f64() }; else for (let k = 0; k < L.length; k++) L[k] = { x: f64(), y: f64(), b: 0 };
            if (f >= 0) L[0].f = f;
          }
          o.type = 'hatch'; o.loops = loops; o.pat = pat; o.scale = scale; o.ang = ang;
          if (fl & 2048) { // liên kết: handle đối tượng nguồn từng vòng, điểm chọn
            const loopsH = [], ext = [], seeds = []; for (let i = 0; i < loops.length; i++) { ext.push(!!buf[p++]); const H = new Array(u32()); for (let k = 0; k < H.length; k++) H[k] = val(); loopsH.push(H); }
            for (let n = u32(); n > 0; n--) seeds.push({ x: f64(), y: f64() }); o._natAssoc = { loopsH, ext, seeds };
          }
          if (fl & 4096) {
            const D = new Array(u32()); for (let i = 0; i < D.length; i++) { const l = D[i] = new Array(u32()); for (let k = 0; k < l.length; k++) l[k] = f64(); l[0] = +l[0].toFixed(8); }
            o.pdef = D; const q = CAD.Hatch.splitOrigin(pat, D, scale, ang); if (q) { o.org = q.org; o.pdef = q.pdef; } // gốc mẫu tách khỏi định nghĩa
          }
          if (fl & 16384) CAD.Hatch.setCst(o, !CAD.Hatch.isUser(pat)); // mẫu Custom
          if (fl & 8192) CAD.Hatch.setBg(o, CAD.Hatch.bgIn(f64())); // màu nền
          break;
        }
        case 13: { // R.bn: khối hình *D; R.rd: đường kính, bán kính — điểm trên đường tròn, chỗ chữ (dxf.js gắn tiếp)
          const b = buf[p++], t = b & 7, q = new Array(t === 2 ? 9 : 8); for (let k = 0; k < q.length; k++) q[k] = f64(); const tm = fl & 1024 ? { x: f64(), y: f64() } : null, ta = fl & 16384 ? f64() : 0;
          o.type = 'dim'; o.txt = val(); if (b & 32) o.dst = val(); over(o); if (fl & 2048 && tm && t <= 2) o.tp = tm; if (ta) o.ta = ta; R.bn = style;
          if (t < 2) { o.dt = t ? 'aligned' : 'linear'; o.p1 = { x: q[0], y: q[1] }; o.p2 = { x: q[2], y: q[3] }; o.p3 = { x: q[4], y: q[5] }; o.rot = q[6]; CAD.E.obIn(o, q[7]); }
          else if (t === 2) { o.dt = 'angular'; o.c = { x: q[0], y: q[1] }; o.r = q[2]; o.a1 = q[3]; o.a2 = q[4]; o.q1 = { x: q[5], y: q[6] }; o.q2 = { x: q[7], y: q[8] }; }
          else { o.dt = t === 4 ? 'radius' : 'diameter'; o.c = { x: q[0], y: q[1] }; o.r = q[2]; o.tp = { x: q[3], y: q[4] }; if (fl & 4096) R.rd = { p: { x: q[5], y: q[6] }, ll: q[7], tm, tu: !!(fl & 2048) }; }
          const g = buf[p++]; R.bg = g === 2 ? geo() : g ? undefined : null; // undefined: dxf.js tự lấy từ khối
          break;
        }
        case 14: {
          const L = { path: f64(), ann: f64(), arr: f64(), hk: f64(), xd: { x: f64(), y: f64() }, io: { x: f64(), y: f64() }, ep: { x: f64(), y: f64() } }, th = f64(), tw = f64();
          if (fl & 1024) L.nz = -1; if (th) L.th = th; if (tw) L.tw = tw; const P = new Array(u32()); for (let k = 0; k < P.length; k++) P[k] = { x: f64(), y: f64(), b: 0 };
          if (fl & 2048) { zv = new Array(P.length); for (let k = 0; k < zv.length; k++) zv[k] = f64(); }
          const d = val(); if (d !== null) L.dst = d; over(L); if (fl & 4096) L._ah = val(); o.type = 'pline'; o.pts = P; o.closed = false; o.ldr = L; break;
        }
        case 15: { const tag = val(), prompt = val(), [g, s, f] = att(); Object.assign(o, g, { type: 'attdef', tag, prompt, def: s }, f); break; }
        case 16: { // R.ml: các nét của khối ẩn danh (dxf.js đặt tên khối); rust/dwgread/src/mln.rs
          const P = () => ({ x: f64(), y: f64() }), M = { sc: f64(), just: f64(), oc: f64(), v: null }, S = { n: val() }, b = buf[p++]; if (b & 1) M.flip = true; if (b & 2) S.ds = val(); S.f = f64(); S.c = f64(); if (b & 4) S.tc = f64(); if (b & 8) S.a1 = f64(); if (b & 16) S.a2 = f64();
          S.els = new Array(u32()); for (let k = 0; k < S.els.length; k++) { const q = S.els[k] = { o: f64(), c: f64(), lt: val() }; if (buf[p++]) q.tc = f64(); }
          M.v = new Array(u32()); for (let k = 0; k < M.v.length; k++) { const q = M.v[k] = { p: P(), d: P(), m: P(), e: new Array(u32()) }; for (let i = 0; i < q.e.length; i++) { const l = q.e[i] = new Array(u32()); for (let j = 0; j < l.length; j++) l[j] = f64(); } } M.st = S;
          const E = R.ml = new Array(u32()), L = () => { const l = new Array(u32()); for (let k = 0; k < l.length; k++) l[k] = { x: f64(), y: f64(), b: 0 }; return l; };
          for (let k = 0; k < E.length; k++) {
            const c = buf[p++], q = { layer: '0', color: c === 0 ? 'BYBLOCK' : c === 1 ? f64() : rgb(f64()), lt: val(), lw: -2 }, t = buf[p++]; E[k] = q;
            if (t < 2) { q.type = 'pline'; q.closed = t === 1; q.pts = L(); } else if (t === 2) { q.type = 'line'; q.p1 = P(); q.p2 = P(); } else if (t === 3) { q.type = 'arc'; q.c = P(); q.r = f64(); q.a1 = f64(); q.a2 = f64(); } else { q.type = 'hatch'; q.loops = [L()]; q.pat = 'SOLID'; q.scale = 1; q.ang = 0; }
          }
          Object.assign(o, { type: 'insert', name: '', p: { x: 0, y: 0 }, sx: 1, sy: 1, rot: 0 }, M.flip ? null : { mln: M }); break;
        }
        default: throw new Error('DWGRS: loại đối tượng lạ (' + kind + ')');
      }
      if (zr) { o.zr = zr; if (kind === 8 && fl & 1024) o.zv = [f64(), f64(), f64(), f64()]; else if (zv) o.zv = zv; }
      return R;
    }
    function val() {
      const t = buf[p++];
      switch (t) {
        case 1: { const o = {}; for (;;) { const k = buf[p++]; if (k === 255) break; o[keys[k]] = val(); } return o; }
        case 3: { const n = dv.getUint32(p, true); p += 4; const a = new Array(n); for (let k = 0; k < n; k++) a[k] = val(); return a; }
        case 6: { const x = dv.getFloat64(p, true); p += 8; return x; }
        case 8: return true;
        case 9: return false;
        case 10: return null;
        case 11: { const n = dv.getUint32(p, true); p += 4; const s = ansi(buf.subarray(p, p + n), cp); p += n; return s; }
        case 12: { const n = dv.getUint32(p, true); p += 4; return u16(n); }
        case 13: { const n = dv.getUint32(p, true); p += 4; const b = buf.slice(p, p + n); p += n; return b; }
        case 14: { const x = dv.getFloat64(p, true), y = dv.getFloat64(p + 8, true); p += 16; return { x, y }; }
        case 15: { const x = dv.getFloat64(p, true), y = dv.getFloat64(p + 8, true), z = dv.getFloat64(p + 16, true); p += 24; return { x, y, z }; }
        case 16: { const n = dv.getUint32(p, true); p += 4; const s = String.fromCharCode.apply(null, buf.subarray(p, p + n)); p += n; names.push(s); return s; }
        case 17: { const k = dv.getUint32(p, true); p += 4; return names[k]; }
        case 18: { const n = dv.getUint32(p, true); p += 4; const o = {}; for (let k = 0; k < n; k++) { const key = val(); o[key] = val(); } return o; }
        case 19: { const n = dv.getUint32(p, true); p += 4; const a = new Array(n); for (let k = 0; k < n; k++) { const c = dv.getInt32(p, true); p += 4; a[k] = [c, val()]; } return a; }
        case 20: { const s = val(); strs.push(s); return s; }
        case 21: { const k = dv.getUint32(p, true); p += 4; return strs[k]; }
        case 22: return ent();
        default: throw new Error('DWGRS: băng hỏng (' + t + ' tại ' + (p - 1) + ')');
      }
    }
    return val();
  }

  /** Đọc file DWG bằng Rust → kết quả như CAD.DWG.parse. ansi(raw, cp) giải mã chữ theo bảng mã (decodeAnsi của dwg.js).
   *  conv: loại đơn giản (ENT) trả về đối tượng dựng sẵn { type, h, e, … } thay cho bản ghi { type, g } */
  function read(u8, ver, cp, ansi, conv) {
    prepare();
    const inst = spare; if (!inst) return null;
    spare = null;
    ansiFn = ansi;
    try {
      const ex = inst.exports; const n = u8.length;
      const p = ex.alloc(n); new Uint8Array(ex.memory.buffer, p, n).set(u8);
      const code = ex.parse(p, n, ver, cp, conv ? 1 : 0);
      const tape = new Uint8Array(ex.memory.buffer, ex.out_ptr(), ex.out_len()).slice();
      const top = decode(tape, keysOf(ex), cp, ansi);
      if (code !== 0) return { err: top.err || 'lỗi' };
      const an = ex.acds_len(); if (an) Object.defineProperty(top, 'acds', { value: new Uint8Array(ex.memory.buffer, ex.acds_ptr(), an).slice(), configurable: true }); // kho ACIS của REGION (DWG 2013+)
      return top;
    } finally { ansiFn = null; prepare(); }
  }

  /** Đọc file DXF (byte UTF-8) bằng Rust → kết quả như CAD.DXF.parse (mã số trả về dạng số).
   *  null: chưa sẵn sàng; { need: 'text' }: không phải UTF-8 (gọi lại với byte đã giải mã, force = true). */
  function readDxf(u8, force, conv) {
    prepare();
    const inst = spare; if (!inst) return null;
    spare = null;
    try {
      const ex = inst.exports; if (!ex.parse_dxf) return null; const n = u8.length;
      const p = ex.alloc(n); new Uint8Array(ex.memory.buffer, p, n).set(u8);
      const code = ex.parse_dxf(p, n, force ? 1 : 0, conv ? 1 : 0);
      if (code === 2) return { need: 'text' };
      const tape = new Uint8Array(ex.memory.buffer, ex.out_ptr(), ex.out_len());
      return decode(tape, keysOf(ex), 0, null);
    } finally { prepare(); }
  }

  /** Bảng, trường (rust/dwgread/src/tbe.rs, fle.rs): chữ vào, chữ ra. k: 0 sửa, dàn bảng; 1 tính trường. null khi chưa sẵn sàng */
  function table(s, k) {
    prepare(); const inst = spare; if (!inst) return null; const ex = inst.exports; if (!ex.table) return null;
    const b = new TextEncoder().encode(s), p = ex.alloc(b.length || 1); new Uint8Array(ex.memory.buffer, p, b.length).set(b); const n = ex.table(p, b.length, k);
    const r = new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.out_ptr(), n)); ex.out_free(); ex.dealloc(p, b.length || 1); return r; // dùng lại phiên bản này: mỗi lần gọi trả hết bộ nhớ
  }

  /** Ghép văn bản DXF 2018 bằng Rust (rust/dwgread/src/dxfw.rs) từ băng dòng: K loại (Uint8Array), V giá trị (Float64Array),
   *  n số dòng, strs bảng chữ. Trả về chuỗi như all.join('\r\n') + '\r\n' của bản JS; null khi chưa sẵn sàng. */
  function dxfText(K, V, n, strs, ver = 32) { // ver: 15 (2000) | 18 | 21 | 24 | 27 | 32 (2018)
    prepare();
    const inst = spare; if (!inst) return null;
    spare = null;
    try {
      const ex = inst.exports; if (!ex.dxf_text) return null;
      let sn = 0; for (let i = 0; i < strs.length; i++) sn += strs[i].length;
      const kp = ex.alloc(n || 1), vp = ex.alloc(n * 8 || 8), sp = ex.alloc(sn * 2 || 2), lp = ex.alloc(strs.length * 4 || 4);
      if ((vp & 7) || (sp & 1) || (lp & 3)) return null;
      const mem = ex.memory.buffer;
      new Uint8Array(mem, kp, n).set(K.subarray(0, n)); new Float64Array(mem, vp, n).set(V.subarray(0, n));
      const S = new Uint16Array(mem, sp, sn), L = new Uint32Array(mem, lp, strs.length); let o = 0;
      for (let i = 0; i < strs.length; i++) { const s = strs[i]; L[i] = s.length; for (let j = 0; j < s.length; j++) S[o++] = s.charCodeAt(j); }
      const m = ex.dxf_text(kp, vp, n, sp, sn, lp, strs.length, ver);
      const s = new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.out_ptr(), m)); ex.out_free(); return s;
    } finally { prepare(); if (!spare) spare = inst; }
  }

  /** Ghi DWG bằng Rust (rust/dwgread/src/dwgw.rs) từ băng dòng DXF (K, V, n, strs như dxfText) và khối tuỳ chọn opt (Uint8Array).
   *  Trả về byte DWG; null khi chưa sẵn sàng. */
  function dwgWrite(K, V, n, strs, opt) {
    prepare();
    const inst = spare; if (!inst) return null;
    spare = null;
    try {
      const ex = inst.exports; if (!ex.dwg_write) return null;
      let sn = 0; for (let i = 0; i < strs.length; i++) sn += strs[i].length;
      const kp = ex.alloc(n || 1), vp = ex.alloc(n * 8 || 8), sp = ex.alloc(sn * 2 || 2), lp = ex.alloc(strs.length * 4 || 4), op = ex.alloc(opt.length || 1);
      if ((vp & 7) || (sp & 1) || (lp & 3)) return null;
      const mem = ex.memory.buffer;
      new Uint8Array(mem, kp, n).set(K.subarray(0, n)); new Float64Array(mem, vp, n).set(V.subarray(0, n)); new Uint8Array(mem, op, opt.length).set(opt);
      const S = new Uint16Array(mem, sp, sn), L = new Uint32Array(mem, lp, strs.length); let o = 0;
      for (let i = 0; i < strs.length; i++) { const s = strs[i]; L[i] = s.length; for (let j = 0; j < s.length; j++) S[o++] = s.charCodeAt(j); }
      const m = ex.dwg_write(kp, vp, n, sp, sn, lp, strs.length, op, opt.length);
      if (!m) throw new Error('DWGRS: tuỳ chọn ghi DWG hỏng');
      const u = new Uint8Array(ex.memory.buffer, ex.out_ptr(), m).slice(); ex.out_free();
      return u;
    } finally {
      // luồng chính tạo phiên bản mới bất đồng bộ: ngay sau khi ghi còn đọc lại kiểm tra (CAD.DWG.verify) → dùng lại phiên bản này nếu chưa có
      prepare(); if (!spare) spare = inst;
    }
  }

  CAD.DWGRS = { table, read, readDxf, dxfText, dwgWrite, ready, prepare, get failed() { return failed; }, get available() { return !!(spare || mod); } };
  if (CAD.DWGRS_WASM) prepare();
})(globalThis.CAD = globalThis.CAD || {});
