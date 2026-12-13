'use strict';
/* Ghép nhiều file PDF (đầu ra printToPDF của Chromium: bảng xref cổ điển, không object stream) thành một file.
   Mỗi trang giữ nguyên khổ giấy của nó — cách này thay cho @page có tên của CSS, vốn chưa ổn định trong Chromium
   khi các trang khác khổ. Xử lý chuỗi byte bằng 'latin1' để không đụng tới dữ liệu nhị phân của stream. */

function parse(buf) {
  const s = buf.toString('latin1');
  const sx = s.lastIndexOf('startxref'); if (sx < 0) throw new Error('PDF: thiếu startxref');
  const xo = parseInt(s.slice(sx + 9).trim(), 10);
  if (s.slice(xo, xo + 4) !== 'xref') throw new Error('PDF: xref dạng stream chưa hỗ trợ');
  const tIdx = s.indexOf('trailer', xo); if (tIdx < 0) throw new Error('PDF: thiếu trailer');
  if (/\/Prev\s+\d+/.test(s.slice(tIdx, sx))) throw new Error('PDF: có cập nhật nối tiếp, chưa hỗ trợ');
  const offs = new Map(); // số đối tượng → vị trí
  const lines = s.slice(xo + 4, tIdx).split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
  for (let k = 0; k < lines.length;) {
    const [a, n] = lines[k++].split(/\s+/).map(Number);
    for (let j = 0; j < n; j++, k++) { const m = /^(\d{10})\s+(\d{5})\s+([nf])/.exec(lines[k] || ''); if (m && m[3] === 'n') offs.set(a + j, +m[1]); }
  }
  const sorted = [...offs.values()].sort((x, y) => x - y);
  const objs = new Map();
  for (const [n, o] of offs) {
    const i = sorted.indexOf(o); const end = i + 1 < sorted.length ? sorted[i + 1] : xo;
    let body = s.slice(o, end); const e = body.lastIndexOf('endobj'); if (e >= 0) body = body.slice(0, e + 6);
    const h = /^\s*(\d+)\s+(\d+)\s+obj/.exec(body); if (!h || +h[1] !== n) throw new Error('PDF: xref lệch ở đối tượng ' + n);
    const st = body.search(/\bstream\r?\n/);
    objs.set(n, { dict: st >= 0 ? body.slice(h[0].length, st) : body.slice(h[0].length), tail: st >= 0 ? body.slice(st) : '' });
  }
  const root = +(/\/Root\s+(\d+)\s+\d+\s+R/.exec(s.slice(tIdx, sx)) || [])[1];
  return { objs, root };
}

const ref = (d, key) => { const m = new RegExp('/' + key + '\\s+(\\d+)\\s+\\d+\\s+R').exec(d); return m ? +m[1] : null; };

/** Các trang lá theo thứ tự, kèm thuộc tính kế thừa (MediaBox, Resources, Rotate, CropBox) lấy từ nút cha nếu trang thiếu */
function pages(p) {
  const out = [];
  const walk = (n, inh, depth) => {
    const o = p.objs.get(n); if (!o || depth > 50) return;
    const d = o.dict;
    if (/\/Type\s*\/Pages\b/.test(d)) {
      const own = Object.assign({}, inh);
      for (const k of ['MediaBox', 'CropBox', 'Resources', 'Rotate']) { const m = new RegExp('/' + k + '\\s*(\\[[^\\]]*\\]|\\d+\\s+\\d+\\s+R|-?\\d+)').exec(d); if (m) own[k] = m[1]; }
      const kids = /\/Kids\s*\[([^\]]*)\]/.exec(d); if (!kids) return;
      for (const m of kids[1].matchAll(/(\d+)\s+\d+\s+R/g)) walk(+m[1], own, depth + 1);
    } else out.push({ n, inh });
  };
  walk(ref(p.objs.get(p.root).dict, 'Pages'), {}, 0);
  return out;
}

/** buffers: mảng Buffer PDF → Buffer PDF ghép */
function mergePdf(buffers) {
  if (buffers.length === 1) return buffers[0];
  const kids = []; let base = 0; const all = []; // [số mới, từ điển, phần stream]
  const renum = (d, off) => d.replace(/(\d+)(\s+)(\d+)(\s+)R\b/g, (m0, a, s1, g, s2) => `${+a + off}${s1}${g}${s2}R`);
  for (const b of buffers) {
    const p = parse(b); const off = base; let max = 0;
    const leaf = new Map(pages(p).map((x) => [x.n, x.inh]));
    for (const [n, o] of p.objs) {
      max = Math.max(max, n);
      let d = renum(o.dict, off);
      if (leaf.has(n)) {
        const inh = leaf.get(n);
        for (const k of Object.keys(inh)) if (!new RegExp('/' + k + '\\b').test(d)) d = d.replace(/<</, `<</${k} ${renum(inh[k], off)} `);
        d = d.replace(/\/Parent\s+\d+\s+\d+\s+R/, '/Parent __PAGES__ 0 R');
        kids.push(n + off);
      }
      all.push([n + off, d, o.tail]);
    }
    base += max;
  }
  const pagesN = base + 1, catN = pagesN + 1;
  let out = '%PDF-1.4\n%\xd3\xeb\xe9\xe1\n'; const offs = new Map();
  for (const [n, d, tail] of all) { offs.set(n, out.length); out += `${n} 0 obj${d.replace(/__PAGES__/g, String(pagesN))}${tail}\n`; }
  offs.set(pagesN, out.length); out += `${pagesN} 0 obj\n<</Type /Pages\n/Count ${kids.length}\n/Kids [${kids.map((k) => k + ' 0 R').join(' ')}]>>\nendobj\n`;
  offs.set(catN, out.length); out += `${catN} 0 obj\n<</Type /Catalog\n/Pages ${pagesN} 0 R>>\nendobj\n`;
  const xo = out.length; out += `xref\n0 ${catN + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= catN; n++) out += offs.has(n) ? `${String(offs.get(n)).padStart(10, '0')} 00000 n \n` : '0000000000 00000 f \n';
  out += `trailer\n<</Size ${catN + 1}\n/Root ${catN} 0 R>>\nstartxref\n${xo}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

module.exports = { mergePdf };
