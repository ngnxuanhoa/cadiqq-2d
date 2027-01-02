/* Lề thật của máy in: vùng mà máy không in tới được, theo từng khổ giấy.
   Electron không cho biết số này. Trên Windows hỏi trình điều khiển qua .NET có sẵn (System.Drawing.Printing, chạy trong PowerShell): chỉ đọc thông số,
   không tạo lệnh in. Viết bằng JS vì Rust của CADIQQ chạy trong WebAssembly, không gọi được Windows. macOS, Linux: trả null, dùng lề ghi trong bản vẽ. */
'use strict';
const { execFile } = require('child_process'), path = require('path'), { paperId } = require('./paper');

// Giấy đứng rồi giấy ngang. PrintableArea tính bằng 1/100 inch; khi giấy ngang .NET đổi chỗ X với Y, rộng với cao nên phải đổi lại.
const SCRIPT = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Drawing
$s=New-Object Drawing.Printing.PrinterSettings; if($env:CQ_PR){$s.PrinterName=$env:CQ_PR}; if(-not $s.IsValid){'{"err":1}';exit}
$w=[double]::Parse($env:CQ_W,[cultureinfo]::InvariantCulture)/0.254; $h=[double]::Parse($env:CQ_H,[cultureinfo]::InvariantCulture)/0.254; $z=$null; $b=8.0
foreach($p in $s.PaperSizes){ $d=[Math]::Max([Math]::Abs([Math]::Min($p.Width,$p.Height)-$w),[Math]::Abs([Math]::Max($p.Width,$p.Height)-$h)); if($d -lt 8 -and $p.RawKind -eq [int]$env:CQ_ID){$d=-1}; if($d -lt $b){$b=$d;$z=$p} }
if(-not $z){'{"miss":1}';exit}
$o=@(); foreach($l in $false,$true){ $g=New-Object Drawing.Printing.PageSettings $s; $g.PaperSize=$z; $g.Landscape=$l; $a=$g.PrintableArea; if($l){$o+=,@($a.Y,$a.X,$a.Height,$a.Width)}else{$o+=,@($a.X,$a.Y,$a.Width,$a.Height)} }
ConvertTo-Json -Compress -Depth 4 @{ a=$o; n=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($z.PaperName)) }`;
const CODE = Buffer.from(SCRIPT, 'utf16le').toString('base64');

/** Câu trả lời của PowerShell cho giấy w ≤ h (mm) → { m, ml: lề [trái, dưới, phải, trên] mm khi giấy đứng, ngang, n: tên khổ, w, h }, { miss } hoặc null */
// giữ JS: vài phép trừ trên câu trả lời của trình điều khiển, chạy ở tiến trình chính của Electron
function parse(txt, w, h) {
  let r; try { r = JSON.parse(String(txt).trim()); } catch (e) { return null; } if (r && r.miss) return { miss: true, w, h }; if (!r || !Array.isArray(r.a) || r.a.length !== 2) return null;
  const side = (a, W, H) => { const [x, y, pw, ph] = a.map((v) => v * 0.254), m = [x, H - y - ph, W - x - pw, y]; return pw > 0 && ph > 0 && m.every((v) => isFinite(v) && v > -1 && v < Math.min(W, H) / 2) ? m.map((v) => Math.max(0, Math.round(v * 100) / 100)) : null; };
  const m = side(r.a[0], w, h), ml = side(r.a[1], h, w); if (!m || !ml) return null;
  return { m, ml, w, h, n: Buffer.from(String(r.n || ''), 'base64').toString('utf8') };
}
const ask = (name, w, h) => new Promise((res) => {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  execFile(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', CODE], { windowsHide: true, timeout: 15000, env: Object.assign({}, process.env, { CQ_PR: name, CQ_W: String(w), CQ_H: String(h), CQ_ID: String(paperId(w, h)) }) }, (err, out) => res(err ? null : parse(out, w, h)));
});
const memo = new Map(), TTL = 300000; // mỗi lần hỏi mất khoảng 1 giây: nhớ 5 phút
/** Lề của máy in name ('': máy mặc định) cho giấy a × b mm, chiều nào cũng được */
function query(name, a, b) {
  const w = Math.min(+a, +b), h = Math.max(+a, +b); if (process.platform !== 'win32' || !(w > 10 && h < 20000)) return Promise.resolve(null);
  const k = `${name}|${w.toFixed(1)}|${h.toFixed(1)}`, c = memo.get(k); if (c && Date.now() - c.t < TTL) return c.p;
  const q = { t: Date.now(), p: ask(String(name || ''), w, h) }; memo.set(k, q); q.p.then((r) => { if (!r) memo.delete(k); }); return q.p;
}
module.exports = { query, parse };
