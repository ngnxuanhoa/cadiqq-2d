/* CADIQQ 2D - Đóng gói đối tượng bản vẽ thành mảng nhị phân để chuyển giữa luồng đọc tệp và luồng chính (thay cho chuỗi JSON).
   Mỗi đối tượng: số hiệu "dạng" (danh sách khoá + loại giá trị) rồi tới giá trị; số thực vào F, chuỗi vào bảng chung S.
   Kết quả mở gói như JSON.parse(JSON.stringify(x)): bỏ undefined và hàm, NaN/vô cực thành null, -0 thành 0, giữ thứ tự khoá. */
(function (CAD) {
  'use strict';
  // loại giá trị: 0 số, 1 chuỗi, 2 đối tượng, 3 mảng, 4 true, 5 false, 6 null
  const kind = (v) => { switch (typeof v) { case 'number': return v - v === 0 ? 0 : 6; case 'string': return 1; case 'object': return v === null ? 6 : Array.isArray(v) ? 3 : 2; case 'boolean': return v ? 4 : 5; default: return -1; } };
  class Node { constructor(up, k, c) { if (k === '__proto__') throw new Error(k); this.up = up; this.k = k; this.c = c; this.id = -1; this.lk = null; this.lc = -1; this.ln = null; this.m = null; } }
  /** Bộ gói nhiều lô: bảng dạng và bảng chuỗi dùng chung, mỗi lô chỉ kèm phần mới. (L) → { I: Int32Array, F: Float64Array, S: [chuỗi mới], D: [[khoá…, loại…] mới…], n } */
  function encoder() {
    let I = new Int32Array(1 << 14), F = new Float64Array(1 << 15), ni = 0, nf = 0, S = [], D = [], ns = 0, nd = 0; const si = new Map(), root = new Node(null, '', 0);
    const putI = (v) => { if (ni === I.length) { const q = new Int32Array(ni * 2); q.set(I); I = q; } I[ni++] = v; };
    const putF = (v) => { if (nf === F.length) { const q = new Float64Array(nf * 2); q.set(F); F = q; } F[nf++] = v + 0; }; // + 0: -0 → 0 như JSON
    const str = (s) => { let i = si.get(s); if (i === undefined) { i = ns++; si.set(s, i); S.push(s); } putI(i); };
    const val = (c, v) => { if (c === 0) putF(v); else if (c === 1) str(v); else if (c === 2) obj(v); else if (c === 3) arr(v); };
    const arr = (a) => { // mảng: độ dài, loại chung (hoặc -1 rồi loại từng phần tử)
      const n = a.length; putI(n); if (!n) return; let c = kind(a[0]); if (c < 0) c = 6; for (let i = 1; i < n; i++) if (kind(a[i]) !== c) { c = -1; break; }
      putI(c); if (c >= 0) for (let i = 0; i < n; i++) val(c, a[i]); else for (let i = 0; i < n; i++) { let q = kind(a[i]); if (q < 0) q = 6; putI(q); val(q, a[i]); }
    };
    const obj = (o) => {
      if (typeof o.toJSON === 'function') throw new Error('toJSON'); let t = root; const at = ni; putI(0);
      for (const k in o) {
        const v = o[k], c = kind(v); if (c < 0) continue;
        if (t.lk === k && t.lc === c) t = t.ln; else { const q = t.m || (t.m = new Map()), key = c + k; let x = q.get(key); if (!x) q.set(key, x = new Node(t, k, c)); t.lk = k; t.lc = c; t.ln = x; t = x; }
        val(c, v);
      }
      if (t.id < 0) { const ks = [], cs = []; for (let x = t; x !== root; x = x.up) { ks.push(x.k); cs.push(x.c); } t.id = nd++; D.push([ks.reverse(), cs.reverse()]); } I[at] = t.id;
    };
    return (L) => { ni = nf = 0; S = []; D = []; for (let i = 0; i < L.length; i++) obj(L[i]); return { I: I.slice(0, ni), F: F.slice(0, nf), S, D, n: L.length }; };
  }
  /** Mở gói → danh sách đối tượng. Đối tượng chép từ mẫu của dạng nên cùng dạng thì cùng bố cục trong bộ nhớ (đọc nhanh như JSON.parse) */
  function decoder() {
    let pi = 0, pf = 0, I = null, F = null; const S = [], T = [], shape = ([ks, cs]) => { const t = {}; ks.forEach((k, i) => { t[k] = [0.5, '', null, null, true, false, null][cs[i]]; }); return { k: ks, c: cs, n: ks.length, t: JSON.parse(JSON.stringify(t)), xy: ks.join() === 'x,y' && !cs[0] && !cs[1] ? 2 : ks.join() === 'x,y,b' && !cs[0] && !cs[1] && !cs[2] ? 3 : 0 }; };
    const num = () => { const v = F[pf++], i = v | 0; return i === v ? i : v; };
    const val = (c) => { switch (c) { case 0: return num(); case 1: return S[I[pi++]]; case 2: return obj(); case 3: return arr(); case 4: return true; case 5: return false; default: return null; } };
    const arr = () => { const m = I[pi++]; if (!m) return []; const c = I[pi++], a = []; if (c === 2) for (let i = 0; i < m; i++) a.push(obj()); else if (c >= 0) for (let i = 0; i < m; i++) a.push(val(c)); else for (let i = 0; i < m; i++) a.push(val(I[pi++])); return a; };
    const obj = () => {
      const q = T[I[pi++]]; if (q.xy === 2) return { x: num(), y: num() }; if (q.xy === 3) return { x: num(), y: num(), b: num() };
      const o = { ...q.t }, ks = q.k, cs = q.c; for (let i = 0; i < q.n; i++) { const c = cs[i]; if (c < 4) o[ks[i]] = c === 0 ? num() : c === 1 ? S[I[pi++]] : c === 2 ? obj() : arr(); } return o;
    };
    return (m) => { for (const x of m.S) S.push(x); for (const d of m.D) T.push(shape(d)); I = m.I; F = m.F; pi = pf = 0; const L = new Array(m.n); for (let i = 0; i < m.n; i++) L[i] = obj(); return L; };
  }
  /** Phía gửi: post(nhãn, danh sách, phần kèm). Gói được thì chuyển thẳng bộ nhớ, dữ liệu lạ thì gửi chuỗi JSON (từ đó về sau) */
  function sender(send) {
    let en = encoder(); return (t, L, more) => { let p = null; if (en) try { p = en(L); } catch (e) { en = null; } if (p) send(Object.assign({ t, p }, more), [p.I.buffer, p.F.buffer]); else send(Object.assign({ t, json: JSON.stringify(L) }, more)); };
  }
  /** Phía nhận: tin → danh sách đối tượng */
  function receiver() { const de = decoder(); return (m) => (m.p ? de(m.p) : JSON.parse(m.json)); }
  CAD.Pack = { sender, receiver, encoder, decoder };
})(globalThis.CAD = globalThis.CAD || {});
