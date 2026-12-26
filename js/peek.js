/* CADIQQ 2D - Hiện dần bản vẽ trong lúc đọc tệp lớn.
   Luồng đọc tệp (Maker) rút mỗi đối tượng vừa chuyển thành vài đoạn thẳng có màu, gửi về từng đợt; luồng chính (Painter) vẽ lên một canvas
   tạm nằm sau hộp tiến độ. Chỉ để nhìn sơ bộ: mở xong thì bỏ, bản vẽ thật vẽ lại từ đầu. */
(function (CAD) {
  'use strict';
  const FLUSH = 6000; // số đoạn mỗi đợt
  const BLK = 160, CAP = 1500000; // số đoạn tối đa của một khối, của cả bản vẽ

  /** Ở luồng đọc tệp. send(Float32Array [x0, y0, x1, y1, màu]…, gốc {x, y}): toạ độ đã trừ gốc */
  class Maker {
    constructor(doc, send) { this.doc = doc; this.send = send; this.F = new Float32Array(FLUSH * 5); this.n = 0; this.total = 0; this.o = null; this.t = Date.now(); this.k = 0; this.bc = new Map(); this.lc = new Map(); }
    rgb(c) { const h = typeof c === 'string' && c[0] === '#' ? c : CAD.ACI[Math.abs(c) || 7] || '#ffffff'; return parseInt(h.slice(1, 7), 16) || 0; }
    /** Màu của layer; -1: tắt hoặc đóng băng */
    lay(n) { let r = this.lc.get(n); if (r === undefined) { const l = this.doc.layer(n); r = l ? (l.on === false || l.frozen ? -1 : this.rgb(l.color)) : 0xffffff; this.lc.set(n, r); } return r; }
    seg(x0, y0, x1, y1, c) {
      if (!(Math.abs(x0) < 1e15 && Math.abs(y0) < 1e15 && Math.abs(x1) < 1e15 && Math.abs(y1) < 1e15)) return; if (!this.o) this.o = { x: x0, y: y0 };
      const F = this.F, i = this.n * 5; F[i] = x0 - this.o.x; F[i + 1] = y0 - this.o.y; F[i + 2] = x1 - this.o.x; F[i + 3] = y1 - this.o.y; F[i + 4] = c; if (++this.n === FLUSH) this.flush();
    }
    flush() { if (this.n) { this.total += this.n; this.send(this.F.slice(0, this.n * 5), this.o); this.n = 0; } this.t = Date.now(); }
    add(e) {
      if (this.total > CAP) return; const L = this.lay(e.layer); if (L < 0) return;
      const c = e.color === 'BYLAYER' || e.color == null || e.color === 'BYBLOCK' ? L : this.rgb(e.color);
      if (e.type === 'insert') this.insert(e, c, L); else shape(e, (a, b, x, y) => this.seg(a, b, x, y, c));
      if ((++this.k & 255) === 0 && Date.now() - this.t > 120) this.flush();
    }
    /** Đoạn của khối, toạ độ khối: [x0, y0, x1, y1, màu | -1: theo tham chiếu | -2: theo layer của tham chiếu] */
    block(e, depth) {
      const d = this.doc, blk = d.blocks[String(e.name).toUpperCase()]; if (!blk) return null; const key = blk.name + '|' + (e.dyn ? JSON.stringify(e.dyn) : ''); let r = this.bc.get(key); if (r) return r;
      r = []; this.bc.set(key, r); let L = blk.ents; if (e.dyn && this.bc.size < 2000) try { L = CAD.Blocks.dynEnts(blk, e, d) || L; } catch (err) { L = blk.ents; }
      for (const x of L) {
        if (r.length >= BLK * 5) break; if (x.type === 'attdef') continue; const l0 = String(x.layer) === '0', lc = l0 ? -2 : this.lay(x.layer); if (lc === -1) continue; const c = x.color === 'BYBLOCK' ? -1 : x.color === 'BYLAYER' || x.color == null ? lc : this.rgb(x.color);
        if (x.type === 'insert') { if (depth > 6) continue; const S = this.block(x, depth + 1), b = d.blocks[String(x.name).toUpperCase()]; if (!S || !b) continue; const m = CAD.Blocks.insMatrix(x, b); for (let i = 0; i < S.length && r.length < BLK * 5; i += 5) r.push(m[0] * S[i] + m[2] * S[i + 1] + m[4], m[1] * S[i] + m[3] * S[i + 1] + m[5], m[0] * S[i + 2] + m[2] * S[i + 3] + m[4], m[1] * S[i + 2] + m[3] * S[i + 3] + m[5], S[i + 4] === -1 ? c : S[i + 4] === -2 ? lc : S[i + 4]); } else shape(x, (a, b, u, v) => { r.push(a, b, u, v, c); });
      }
      return r;
    }
    insert(e, c, L) {
      const S = this.block(e, 0), blk = this.doc.blocks[String(e.name).toUpperCase()]; if (!S || !blk) return; const m = CAD.Blocks.insMatrix(e, blk);
      for (let i = 0; i < S.length; i += 5) this.seg(m[0] * S[i] + m[2] * S[i + 1] + m[4], m[1] * S[i] + m[3] * S[i + 1] + m[5], m[0] * S[i + 2] + m[2] * S[i + 3] + m[4], m[1] * S[i + 2] + m[3] * S[i + 3] + m[5], S[i + 4] === -1 ? c : S[i + 4] === -2 ? L : S[i + 4]);
    }
  }
  /** Vài đoạn thẳng thay cho hình của đối tượng (thô, rẻ) */
  function shape(e, out) {
    const poly = (P, closed) => { const n = P.length; if (n < 2) return; const st = Math.max(1, Math.ceil(n / 40)); let a = P[0]; for (let i = st; i < n + st - 1; i += st) { const b = P[Math.min(i, n - 1)]; out(a.x, a.y, b.x, b.y); a = b; } if (closed) out(a.x, a.y, P[0].x, P[0].y); };
    const arc = (c, r, a1, a2, n) => { let x = c.x + r * Math.cos(a1), y = c.y + r * Math.sin(a1); for (let i = 1; i <= n; i++) { const t = a1 + (a2 - a1) * i / n, u = c.x + r * Math.cos(t), v = c.y + r * Math.sin(t); out(x, y, u, v); x = u; y = v; } };
    switch (e.type) {
      case 'line': out(e.p1.x, e.p1.y, e.p2.x, e.p2.y); break;
      case 'circle': arc(e.c, e.r, 0, Math.PI * 2, 12); break;
      case 'arc': arc(e.c, e.r, e.a1, e.a2 > e.a1 ? e.a2 : e.a2 + Math.PI * 2, 6); break;
      case 'ellipse': { const t1 = e.t1 || 0; let t2 = e.t2 == null ? Math.PI * 2 : e.t2; if (t2 <= t1) t2 += Math.PI * 2; const P = []; for (let i = 0; i <= 12; i++) { const t = t1 + (t2 - t1) * i / 12, c = Math.cos(t), s = Math.sin(t) * e.ratio; P.push({ x: e.c.x + e.maj.x * c - e.maj.y * s, y: e.c.y + e.maj.y * c + e.maj.x * s }); } poly(P); break; }
      case 'pline': poly(e.pts, e.closed); break;
      case 'spline': poly(e.fit && e.fit.length > 1 ? e.fit : e.ctrl); break;
      case 'region': for (const l of e.loops) poly(l, true); break;
      case 'hatch': if (!e.wipe) for (let i = 0; i < e.loops.length && i < 8; i++) if (Array.isArray(e.loops[i])) poly(e.loops[i], true); break;
      case 'text': case 'mtext': { const s = String(e.text || ''), nl = s.indexOf('\n'), w = Math.min(200, nl < 0 ? s.length : nl) * e.h * 0.6 * (e.wf || 1), r = e.rot || 0; if (e.ha || !(w > 0)) break; out(e.p.x, e.p.y, e.p.x + w * Math.cos(r), e.p.y + w * Math.sin(r)); break; }
      case 'dim': if (e.bg && e.bg.lines) for (const l of e.bg.lines) out(l[0].x, l[0].y, l[1].x, l[1].y); break;
      default:
    }
  }

  /** Ở luồng chính: canvas tạm phủ vùng vẽ. host: phần tử chứa hộp tiến độ */
  class Painter {
    constructor(host, bg, light) {
      this.host = host; this.bg = bg; this.light = light; this.L = []; this.at = 0; this.b = [Infinity, Infinity, -Infinity, -Infinity]; this.v = null; this.raf = 0; this.dead = false; this.o = null;
    }
    add(F, o) {
      if (this.dead) return; this.o = this.o || o; const b = this.b; for (let i = 0; i < F.length; i += 5) for (let k = 0; k < 4; k += 2) { const x = F[i + k], y = F[i + k + 1]; if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; }
      this.L.push(F); this.ask();
    }
    ask() { if (!this.raf && !this.dead) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(8); }); }
    open() {
      const w = this.host.clientWidth, h = this.host.clientHeight; if (!(w > 0 && h > 0)) return false; const c = this.cv = document.createElement('canvas'), r = Math.min(2, window.devicePixelRatio || 1);
      c.className = 'loadPeek'; c.width = Math.round(w * r); c.height = Math.round(h * r); this.c = c.getContext('2d', { alpha: false }); this.c.fillStyle = this.bg; this.c.fillRect(0, 0, c.width, c.height); this.c.lineWidth = r; this.host.prepend(c); this.host.classList.add('peek'); this.hit = new Uint8Array(c.width * c.height); return true;
    }
    /** Khung nhìn vừa phạm vi đã nhận (lề như ZOOM Extents); đổi khung: phóng hình cũ làm nền tạm rồi vẽ lại */
    fit() {
      this.fb = this.b.join(); const [x0, y0, x1, y1] = this.b, W = this.cv.width, H = this.cv.height, s = Math.min(W / Math.max(x1 - x0, 1e-6), H / Math.max(y1 - y0, 1e-6)) * 0.88, v = { s, x: W / 2 - (x0 + x1) / 2 * s, y: H / 2 + (y0 + y1) / 2 * s }, p = this.v;
      if (p && Math.abs(p.s - v.s) < 1e-3 * v.s && Math.abs(p.x - v.x) < 1 && Math.abs(p.y - v.y) < 1) return; this.v = v; this.at = 0; this.hit.fill(0); if (!p) return;
      const k = v.s / p.s, t = document.createElement('canvas'); t.width = W; t.height = H; t.getContext('2d').drawImage(this.cv, 0, 0); this.c.fillRect(0, 0, W, H); this.c.drawImage(t, v.x - p.x * k, v.y - p.y * k, W * k, H * k);
    }
    /** Vẽ tiếp trong khoảng ms */
    paint(ms) {
      if (this.dead || !this.L.length || (!this.cv && !this.open())) return; const t0 = performance.now(), c = this.c; if (!this.v || (this.at >= this.L.length - 1 && t0 - this.tf > 250) || t0 - this.tf > 900) { this.c.fillStyle = this.bg; this.fit(); this.tf = t0; }
      const { s, x: ox, y: oy } = this.v, W = this.cv.width, H = this.cv.height, hit = this.hit;
      while (this.at < this.L.length) {
        const F = this.L[this.at++], by = new Map();
        for (let i = 0; i < F.length; i += 5) {
          const x0 = ox + F[i] * s, y0 = oy - F[i + 1] * s; let x1 = ox + F[i + 2] * s, y1 = oy - F[i + 3] * s;
          if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 1) { const px = x0 | 0, py = y0 | 0; if (px < 0 || py < 0 || px >= W || py >= H) continue; const q = py * W + px; if (hit[q]) continue; hit[q] = 1; x1 = x0 + 1; y1 = y0; } // nét dưới một điểm ảnh: mỗi điểm ảnh chỉ vẽ một lần
          let p = by.get(F[i + 4]); if (!p) by.set(F[i + 4], p = new Path2D()); p.moveTo(x0, y0); p.lineTo(x1, y1);
        }
        for (const [k, p] of by) { c.strokeStyle = this.light && k === 0xffffff ? '#000000' : '#' + k.toString(16).padStart(6, '0'); c.stroke(p); }
        if (performance.now() - t0 > ms) break;
      }
      if (this.at < this.L.length) this.ask(); else if (this.fb !== this.b.join() && !this.last) this.last = setTimeout(() => { this.last = 0; this.ask(); }, 260); // phạm vi còn đổi so với lần căn trước: căn lại lần cuối
    }
    close() { this.dead = true; if (this.raf) cancelAnimationFrame(this.raf); clearTimeout(this.last); if (this.cv) this.cv.remove(); this.host.classList.remove('peek'); this.L = []; this.hit = null; }
  }
  CAD.Peek = { Maker, Painter, shape };
})(globalThis.CAD = globalThis.CAD || {});
