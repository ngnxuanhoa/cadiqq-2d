/* Bộ chuyển đổi giả lập ODA File Converter cho kiểm thử: "DWG" giả = tiền tố FAKEDWG + nội dung DXF */
'use strict';
const fs = require('fs'), path = require('path');
const [inDir, outDir, , type] = process.argv.slice(2);
const MAGIC = 'AC1032-FAKEDWG\n';
for (const f of fs.readdirSync(inDir)) {
  const src = fs.readFileSync(path.join(inDir, f), 'latin1'); const base = f.replace(/\.\w+$/, '');
  if (type === 'DXF') {
    if (!src.startsWith(MAGIC)) { fs.writeFileSync(path.join(outDir, base + '.err'), 'not a DWG'); continue; }
    fs.writeFileSync(path.join(outDir, base + '.dxf'), src.slice(MAGIC.length), 'latin1');
  } else fs.writeFileSync(path.join(outDir, base + '.dwg'), MAGIC + src, 'latin1');
}
