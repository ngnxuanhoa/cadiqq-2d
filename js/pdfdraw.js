/* CADIQQ 2D - Vẽ danh sách lệnh của trang PDF (rust/media/src/pdraw.rs) lên Canvas, hoặc ghi thành SVG để in nét.
   Tệp này nạp cả ở trang chính lẫn ở luồng nền của js/media.js. Viết bằng JS vì chỉ chuyển lệnh sang Canvas2D của trình duyệt. */
(function (root) {
  'use strict';
  const BL = ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
  const CAP = ['butt', 'round', 'square'], JOIN = ['miter', 'round', 'bevel'], FAM = ['Arial, Helvetica, sans-serif', '"Times New Roman", Times, serif', '"Courier New", Courier, monospace'];
  const h2 = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  /** look: { mono: đơn sắc, inv: nền tối nên đảo sáng tối } → hàm đổi màu */
  function tone(look) {
    const m = look && look.mono, v = look && look.inv; return (r, g, b) => {
      if (m) r = g = b = 0.299 * r + 0.587 * g + 0.114 * b; if (v) { const s = 1 - Math.max(r, g, b) - Math.min(r, g, b); r += s; g += s; b += s; } // đảo độ sáng, giữ sắc màu
      return '#' + h2(r) + h2(g) + h2(b);
    };
  }
  const picFilter = (look) => [look && look.mono ? 'grayscale(1)' : '', look && look.inv ? 'invert(1) hue-rotate(180deg)' : ''].filter(Boolean).join(' ');
  const fontOf = (c) => `${c & 4 ? 'italic ' : ''}${c & 8 ? 'bold ' : ''}100px ${FAM[c & 3] || FAM[0]}`;

  /** Đọc luồng lệnh thành cây lệnh dùng lại được cho mọi lần vẽ. P: lớp dựng đường (Path2D hoặc chuỗi SVG) */
  function parse(f, a, b, P, glyphs) {
    const out = []; let p = null, run = null; const mk = () => p || (p = new P());
    for (let i = a; i < b;) {
      const o = f[i]; if (o !== 16 && o !== 22) run = null;
      switch (o) {
        case 1: mk().moveTo(f[i + 1], f[i + 2]); i += 3; break;
        case 2: p.lineTo(f[i + 1], f[i + 2]); i += 3; break;
        case 3: p.bezierCurveTo(f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5], f[i + 6]); i += 7; break;
        case 4: p.closePath(); i++; break;
        case 10: p = null; i++; break;
        case 11: out.push({ k: 'f', p: mk(), eo: f[i + 1] === 1, c: [f[i + 2], f[i + 3], f[i + 4]], a: f[i + 5] }); i += 6; break;
        case 12: { const n = f[i + 1]; out.push({ k: 's', p: mk(), c: [f[i + 2], f[i + 3], f[i + 4]], a: f[i + 5], w: f[i + 6], cap: f[i + 7], join: f[i + 8], mit: f[i + 9], ph: f[i + 10], d: n ? Array.from(f.subarray(i + 11, i + 11 + n)) : null }); i += 11 + n; break; }
        case 13: out.push({ k: 'c', p: mk(), eo: f[i + 1] === 1 }); i += 2; break;
        case 14: out.push({ k: '(' }); i++; break;
        case 15: out.push({ k: ')' }); i++; break;
        case 22: { const n = f[i + 2], q = new P(); for (let j = i + 3, e = j + n; j < e;) { const t = f[j]; if (t === 1) { q.moveTo(f[j + 1], f[j + 2]); j += 3; } else if (t === 2) { q.lineTo(f[j + 1], f[j + 2]); j += 3; } else if (t === 3) { q.bezierCurveTo(f[j + 1], f[j + 2], f[j + 3], f[j + 4], f[j + 5], f[j + 6]); j += 7; } else { q.closePath(); j++; } } glyphs[f[i + 1]] = q; i += 3 + n; break; }
        case 16: { const m = { a: f[i + 7], b: f[i + 8], c: f[i + 9], d: f[i + 10], e: f[i + 11], f: f[i + 12] }, st = f[i + 2] === 1, g = glyphs[f[i + 1]];
          if (!run || run.st !== st || run.a !== f[i + 6] || run.w !== f[i + 13] || run.n > 150 || run.c[0] !== f[i + 3] || run.c[1] !== f[i + 4] || run.c[2] !== f[i + 5]) { run = { k: st ? 's' : 'f', st, n: 0, p: new P(), eo: false, c: [f[i + 3], f[i + 4], f[i + 5]], a: f[i + 6], w: f[i + 13], cap: 0, join: 0, mit: 10, ph: 0, d: null }; out.push(run); }
          if (g) run.p.addPath(g, m); run.n++; i += 14; break; }
        case 17: out.push({ k: 't', s: String.fromCodePoint(Math.min(0x10ffff, f[i + 1]) || 32), cls: f[i + 2], c: [f[i + 3], f[i + 4], f[i + 5]], a: f[i + 6], m: Array.from(f.subarray(i + 7, i + 13)), w: f[i + 13] }); i += 14; break;
        case 18: out.push({ k: 'i', id: f[i + 1], a: f[i + 2], m: Array.from(f.subarray(i + 3, i + 9)) }); i += 9; break;
        case 19: out.push({ k: 'b', v: f[i + 1] }); i += 2; break;
        case 20: { const n = f[i + 1], s = []; for (let j = 0; j < n; j++) s.push([f[i + 18 + j * 4], f[i + 19 + j * 4], f[i + 20 + j * 4], f[i + 21 + j * 4]]); out.push({ k: 'g', rad: f[i + 2] === 3, x: [f[i + 3], f[i + 4]], a: f[i + 5], q: Array.from(f.subarray(i + 6, i + 12)), m: Array.from(f.subarray(i + 12, i + 18)), s }); i += 18 + n * 4; break; }
        case 21: { const n = f[i + 1]; out.push({ k: 'r', i0: f[i + 2], i1: f[i + 3], j0: f[i + 4], j1: f[i + 5], v: Array.from(f.subarray(i + 6, i + 10)), L: parse(f, i + 10, i + 10 + n, P, glyphs) }); i += 10 + n; break; }
        case 25: { const n = f[i + 2]; (glyphs.msk || (glyphs.msk = [])).push([f[i + 1], { id: f[i + 1], lum: f[i + 3] === 1, bc: f[i + 4], t: Array.from(f.subarray(i + 5, i + 22)), L: parse(f, i + 22, i + 22 + n, P, glyphs) }]); i += 22 + n; break; }
        case 23: { const q = (glyphs.msk || []).find((z) => z[0] === f[i + 1]); out.push({ k: '[', m: q ? q[1] : null, b: Array.from(f.subarray(i + 2, i + 6)) }); i += 6; break; }
        case 24: out.push({ k: ']' }); i++; break;
        default: return out; // luồng lỗi
      }
    }
    return out;
  }
  /** Các mốc màu; đầu không kéo dài thì trong suốt ngoài mốc */
  const stops = (g, T) => { const s = g.s.map((q) => [Math.max(0, Math.min(1, q[0])), T(q[1], q[2], q[3])]); if (!g.x[0]) s.unshift([0, '#00000000']); if (!g.x[1]) s.push([1, '#00000000']); return s; };
  const wide = new Map();
  const adv = (ctx, cls, s) => { const k = cls + s; let w = wide.get(k); if (w == null) { ctx.font = fontOf(cls); w = ctx.measureText(s).width / 100; if (wide.size > 5000) wide.clear(); wide.set(k, w); } return w; };

  /** Vẽ lên c; phép biến đổi hiện hành đổi từ điểm của trang (gốc dưới trái, y lên) sang điểm ảnh, tỉ lệ sc */
  function draw(c, L, pics, sc, look) {
    const T = tone(look), F = picFilter(look), st = { b: 0 }, lay = [], memo = new Map();
    /** Mặt nạ mờ thành ảnh chỉ có độ đục, khung w×h điểm ảnh, phép biến đổi t. Nhớ vài mặt nạ gần nhất */
    const maskOf = (m, t, w, h) => {
      const k = [m.id, t.a, t.b, t.c, t.d, t.e, t.f, w, h].join(); let v = memo.get(k); if (v) return v; v = new OffscreenCanvas(w, h); const x = v.getContext('2d', { willReadFrequently: true }); if (m.lum) { const g = Math.round(m.bc * 255); x.fillStyle = `rgb(${g},${g},${g})`; x.fillRect(0, 0, w, h); }
      x.setTransform(t); draw(x, m.L, pics, sc, null); const D = x.getImageData(0, 0, w, h), q = D.data, lut = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) { const u = i / 255 * 16, j = Math.min(15, Math.floor(u)); lut[i] = Math.round((m.t[j] + (m.t[j + 1] - m.t[j]) * (u - j)) * 255); }
      for (let i = 0; i < q.length; i += 4) q[i + 3] = lut[m.lum ? Math.round(q[i] * 0.3 + q[i + 1] * 0.59 + q[i + 2] * 0.11) : q[i + 3]]; x.putImageData(D, 0, 0); if (memo.size > 3) memo.delete(memo.keys().next().value); memo.set(k, v); return v;
    };
    const open = (o) => { // lớp vẽ riêng, chỉ rộng bằng phần nhìn thấy
      const t = c.getTransform(), X = [], Y = []; for (const x of [o.b[0], o.b[2]]) for (const y of [o.b[1], o.b[3]]) { X.push(t.a * x + t.c * y + t.e); Y.push(t.b * x + t.d * y + t.f); }
      const x0 = Math.max(0, Math.floor(Math.min(...X)) - 1), y0 = Math.max(0, Math.floor(Math.min(...Y)) - 1), w = Math.min(c.canvas.width, Math.ceil(Math.max(...X)) + 1) - x0, h = Math.min(c.canvas.height, Math.ceil(Math.max(...Y)) + 1) - y0, some = w > 0 && h > 0, n = new OffscreenCanvas(some ? w : 1, some ? h : 1).getContext('2d'), z = new DOMMatrix([t.a, t.b, t.c, t.d, some ? t.e - x0 : -1e6, some ? t.f - y0 : -1e6]);
      n.setTransform(z); lay.push({ c, b: st.b, o, x0, y0, z, some }); c = n; st.b = 0;
    };
    const shut = () => { const q = lay.pop(); if (!q) return; const n = c; c = q.c; st.b = q.b; if (!q.some) return; if (q.o.m) { n.setTransform(1, 0, 0, 1, 0, 0); n.globalAlpha = 1; n.globalCompositeOperation = 'destination-in'; n.drawImage(maskOf(q.o.m, q.z, n.canvas.width, n.canvas.height), 0, 0); } c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.drawImage(n.canvas, q.x0, q.y0); c.restore(); };
    const go = (L) => {
      let dep = 0; for (const o of L) switch (o.k) {
        case 'f': c.globalAlpha = o.a; c.fillStyle = T(...o.c); c.fill(o.p, o.eo ? 'evenodd' : 'nonzero'); break;
        case 's': c.globalAlpha = o.a; c.strokeStyle = T(...o.c); c.lineWidth = Math.max(o.w, 1 / sc); c.lineCap = CAP[o.cap] || 'butt'; c.lineJoin = JOIN[o.join] || 'miter'; c.miterLimit = Math.max(1, o.mit); if (o.d) { c.setLineDash(o.d); c.lineDashOffset = o.ph; } c.stroke(o.p); if (o.d) c.setLineDash([]); break;
        case 'c': c.clip(o.p, o.eo ? 'evenodd' : 'nonzero'); break;
        case '(': c.save(); dep++; break;
        case ')': if (dep > 0) { c.restore(); dep--; c.globalCompositeOperation = BL[st.b] || BL[0]; } break;
        case '[': open(o); break;
        case ']': shut(); break;
        case 'b': st.b = o.v; c.globalCompositeOperation = BL[o.v] || BL[0]; break;
        case 't': { const w = adv(c, o.cls, o.s); c.save(); c.transform(...o.m); c.scale(o.w > 0 && w > 0 && Math.abs(o.w / w - 1) > 0.02 ? o.w / w / 100 : 0.01, -0.01); c.globalAlpha = o.a; c.fillStyle = T(...o.c); c.font = fontOf(o.cls); c.fillText(o.s, 0, 0); c.restore(); break; }
        case 'i': { const p = pics[o.id]; if (!p) break; c.save(); c.globalAlpha = o.a; if (F) c.filter = F; c.imageSmoothingQuality = 'high'; const m = o.m; c.transform(m[0] / p.width, m[1] / p.width, -m[2] / p.height, -m[3] / p.height, m[4] + m[2], m[5] + m[3]); c.drawImage(p, 0, 0); c.restore(); break; }
        case 'g': { c.save(); c.globalAlpha = o.a; c.transform(...o.m); const q = o.q, g = o.rad ? c.createRadialGradient(q[0], q[1], Math.max(0, q[2]), q[3], q[4], Math.max(0, q[5])) : c.createLinearGradient(q[0], q[1], q[3], q[4]); for (const [t, k] of stops(o, T)) g.addColorStop(t, k); c.fillStyle = g; const z = c.getTransform().inverse(), W = c.canvas.width, H = c.canvas.height; c.beginPath(); [[0, 0], [W, 0], [W, H], [0, H]].forEach(([x, y], i) => { const X = z.a * x + z.c * y + z.e, Y = z.b * x + z.d * y + z.f; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); }); c.fill(); c.restore(); break; }
        case 'r': for (let j = o.j0; j <= o.j1; j++) for (let i = o.i0; i <= o.i1; i++) { c.save(); c.transform(1, 0, 0, 1, i * o.v[0] + j * o.v[2], i * o.v[1] + j * o.v[3]); go(o.L); c.restore(); c.globalCompositeOperation = BL[st.b] || BL[0]; } break;
      } while (dep-- > 0) c.restore();
    };
    c.save(); go(L); while (lay.length) shut(); c.restore();
  }

  /** Đường dạng chuỗi SVG, cùng giao diện với Path2D */
  const n5 = (v) => +(+v).toFixed(4);
  class SvgPath {
    constructor() { this.a = []; this.raw = []; }
    moveTo(x, y) { this.a.push('M', n5(x), n5(y)); this.raw.push([x, y]); } lineTo(x, y) { this.a.push('L', n5(x), n5(y)); this.raw.push([x, y]); }
    bezierCurveTo(a, b, c, d, e, f) { this.a.push('C', n5(a), n5(b), n5(c), n5(d), n5(e), n5(f)); this.raw.push([a, b, c, d, e, f]); } closePath() { this.a.push('Z'); this.raw.push(null); }
    addPath(p, m) { let j = 0; for (const q of p.a) { if (typeof q !== 'string') continue; const r = p.raw[j++]; if (!r) { this.a.push('Z'); this.raw.push(null); continue; } const o = []; for (let i = 0; i < r.length; i += 2) o.push(m.a * r[i] + m.c * r[i + 1] + m.e, m.b * r[i] + m.d * r[i + 1] + m.f); this.a.push(q, ...o.map(n5)); this.raw.push(o); } }
    toString() { return this.a.join(' '); }
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** Nội dung SVG của trang, toạ độ như Canvas (điểm, y lên). url(i): địa chỉ data: của ảnh i; id: tiền tố mã cho clipPath, gradient */
  function svg(L, pics, url, id, look) {
    let T = tone(look), F = picFilter(look), n = 0, bl = 0; const out = [], done = new Set(), T0 = tone(null), bs = []; const al = (a, k) => (a < 1 ? ` ${k}="${n5(a)}"` : ''), mb = () => (bl ? ` style="mix-blend-mode:${BL[bl] || 'normal'}"` : '');
    const go = (L) => {
      const st = [0]; for (const o of L) switch (o.k) {
        case 'f': out.push(`<path d="${o.p}" fill="${T(...o.c)}"${o.eo ? ' fill-rule="evenodd"' : ''}${al(o.a, 'fill-opacity')}${mb()}/>`); break;
        case 's': out.push(`<path d="${o.p}" fill="none" stroke="${T(...o.c)}" stroke-width="${n5(Math.max(o.w, 0.05))}"${o.cap ? ` stroke-linecap="${CAP[o.cap] || 'butt'}"` : ''}${o.join ? ` stroke-linejoin="${JOIN[o.join] || 'miter'}"` : ` stroke-miterlimit="${Math.max(1, o.mit)}"`}${o.d ? ` stroke-dasharray="${o.d.map(n5).join(' ')}" stroke-dashoffset="${n5(o.ph)}"` : ''}${al(o.a, 'stroke-opacity')}${mb()}/>`); break;
        case 'c': { const k = id + 'c' + n++; out.push(`<clipPath id="${k}"><path d="${o.p}"${o.eo ? ' clip-rule="evenodd"' : ''}/></clipPath><g clip-path="url(#${k})">`); st[st.length - 1]++; break; }
        case '(': st.push(0); break;
        case ')': if (st.length > 1) out.push('</g>'.repeat(st.pop())); break;
        case '[': { const m = o.m; if (m && !done.has(m.id)) { // mặt nạ mờ: độ sáng (hoặc độ đục) qua bảng chuyển thành độ đục
            done.add(m.id); const k = id + 'm' + m.id, v = Math.round(m.bc * 255), old = [T, F, bl], same = m.t.every((q, i) => Math.abs(q - i / 16) < 1e-3); T = T0; F = ''; bl = 0; if (!same) out.push(`<filter id="${k}f" x="-1e5" y="-1e5" width="2e5" height="2e5" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">${m.lum ? '<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .3 .59 .11 0 0"/>' : ''}<feComponentTransfer><feFuncA type="table" tableValues="${m.t.map(n5).join(' ')}"/></feComponentTransfer></filter>`);
            out.push(`<mask id="${k}" maskUnits="userSpaceOnUse" x="-1e5" y="-1e5" width="2e5" height="2e5" style="mask-type:${m.lum && same ? 'luminance' : 'alpha'}">${same ? '' : `<g filter="url(#${k}f)">`}${m.lum ? `<rect x="-1e5" y="-1e5" width="2e5" height="2e5" fill="rgb(${v},${v},${v})"/>` : ''}<g>`); go(m.L); out.push(`</g>${same ? '' : '</g>'}</mask>`); [T, F, bl] = old; }
          out.push(`<g${m ? ` mask="url(#${id}m${m.id})"` : ''}${mb()}>`); st.push(0); bs.push(bl); bl = 0; break; }
        case ']': if (st.length > 1) { out.push('</g>'.repeat(st.pop() + 1)); bl = bs.pop() || 0; } break;
        case 'b': bl = o.v; break;
        case 't': out.push(`<text transform="matrix(${o.m.map((v) => +v.toPrecision(7)).join(' ')}) scale(.01 -.01)" font-family='${FAM[o.cls & 3] || FAM[0]}' font-size="100"${o.cls & 4 ? ' font-style="italic"' : ''}${o.cls & 8 ? ' font-weight="bold"' : ''}${o.w > 0 ? ` textLength="${n5(o.w * 100)}" lengthAdjust="spacingAndGlyphs"` : ''} fill="${T(...o.c)}"${al(o.a, 'fill-opacity')}>${esc(o.s)}</text>`); break;
        case 'i': { const p = pics[o.id], u = p && url(o.id); if (!u) break; const m = o.m; out.push(`<image href="${u}" width="${p.width}" height="${p.height}" preserveAspectRatio="none" transform="matrix(${[m[0] / p.width, m[1] / p.width, -m[2] / p.height, -m[3] / p.height, m[4] + m[2], m[5] + m[3]].map((v) => +v.toPrecision(7)).join(' ')})"${al(o.a, 'opacity')}${F ? ` style="filter:${F}"` : mb()}/>`); break; }
        case 'g': { const k = id + 'g' + n++, q = o.q.map((v) => +v.toPrecision(7)), s = stops(o, T).map(([t, c]) => `<stop offset="${n5(t)}" stop-color="${c.slice(0, 7)}"${c.length > 7 ? ' stop-opacity="0"' : ''}/>`).join(''), gt = `gradientUnits="userSpaceOnUse" gradientTransform="matrix(${o.m.map((v) => +v.toPrecision(7)).join(' ')})"`;
          out.push(`<defs>${o.rad ? `<radialGradient id="${k}" ${gt} fx="${q[0]}" fy="${q[1]}" fr="${q[2]}" cx="${q[3]}" cy="${q[4]}" r="${q[5]}">${s}</radialGradient>` : `<linearGradient id="${k}" ${gt} x1="${q[0]}" y1="${q[1]}" x2="${q[3]}" y2="${q[4]}">${s}</linearGradient>`}</defs><rect x="-1e5" y="-1e5" width="2e5" height="2e5" fill="url(#${k})"${al(o.a, 'fill-opacity')}/>`); break; }
        case 'r': { const k = id + 'r' + n++; out.push(`<defs><g id="${k}">`); go(o.L); out.push('</g></defs>'); for (let j = o.j0; j <= o.j1; j++) for (let i = o.i0; i <= o.i1; i++) out.push(`<use href="#${k}" x="${n5(i * o.v[0] + j * o.v[2])}" y="${n5(i * o.v[1] + j * o.v[3])}"/>`); break; }
      } while (st.length) out.push('</g>'.repeat(st.pop()));
    };
    go(L); return out.join('');
  }
  root.CAD = root.CAD || {}; root.CAD.PdfDraw = { parse, draw, svg, SvgPath, tone };
})(globalThis);
