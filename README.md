# CADIQQ 2D — Phần mềm thiết kế hỗ trợ máy tính 2D

Phần mềm CAD 2D cho **cơ khí chính xác, xây dựng, điện**. Đọc/ghi **DXF và DWG** (tương thích AutoCAD, không cần phần mềm ngoài), có **dòng lệnh kiểu AutoCAD**, chạy trên **Windows, macOS, Linux** (Electron) hoặc ngay trong trình duyệt.

---

## 1. Cài đặt

### Windows (khuyên dùng)
1. Vào trang **[Releases](https://github.com/ngnxuanhoa/cadiqq-2d/releases/latest)**, tải `CADIQQ-2D-Setup-<phiên bản>.exe`.
2. Chạy bộ cài. Windows hỏi quyền (UAC) vì phần mềm cài cho mọi người dùng vào `C:\Program Files\CADIQQ 2D`: bấm **Yes**. Sau khi cài, CADIQQ chạy với quyền thường.
3. Nếu Windows báo *"Windows protected your PC"* (SmartScreen, do bộ cài chưa ký số): bấm **More info → Run anyway**.

**Tự cập nhật**: bản cài từ 1.1.0 trở đi tự kiểm tra bản mới lúc mở, mỗi giờ và khi bạn quay lại cửa sổ CADIQQ (cách lần trước từ 15 phút). Khi có bản mới, nút **⟳ Cập nhật** ở góc phải thanh menu chuyển màu xanh và ghi số phiên bản; bấm vào là CADIQQ tự tải (hiện % trên nút), tự cài rồi mở lại. Bản vẽ chưa lưu thì CADIQQ hỏi trước; chọn *Để sau* thì bản mới tự cài khi bạn thoát. Kiểm tra thủ công: bấm nút Cập nhật hoặc menu **Trợ giúp → Kiểm tra cập nhật…**. Máy đang dùng bản 1.0.0 cần cài tay bản mới một lần.

**Bản chạy trực tiếp** `CADIQQ-2D-Portable-<phiên bản>.exe`: không cần cài, không cần quyền quản trị, chạy được từ USB; không tự cập nhật (nút Cập nhật mở trang tải).

**Mở file bằng nhấp đúp**: bộ cài đăng ký `.dxf` và `.dwg` (mục "Mở bằng" và **Cài đặt → Ứng dụng mặc định → CADIQQ 2D**). Nếu máy đã có AutoCAD/DWG TrueView…, Windows không cho bộ cài tự giành quyền: lần đầu chạy CADIQQ hiện hộp thoại (lệnh `FILEASSOC`, menu Công cụ) có nút mở thẳng trang Ứng dụng mặc định; hoặc nhấp phải file → *Open with* → CADIQQ 2D → *Always*.

**Mở / lưu DWG** không cần phần mềm ngoài: CADIQQ tự đọc DWG R14 → 2018 (gồm cả 2007) và ghi DWG 2000, 2004, 2010, 2013, 2018. **ODA File Converter** (miễn phí) chỉ còn là dự phòng — khi gặp file DWG lỗi (xem mục *Tệp tin* ở phần 3).

### macOS, Linux, trình duyệt
- macOS (`.dmg`) và Linux (`.AppImage`, `.deb`): đóng gói từ mã nguồn (mục 2). Trên macOS dùng menu của hệ thống; chưa có tự cập nhật.
- Trình duyệt: chạy `node tools/serve.js` rồi mở http://localhost:5180 — mở/lưu DXF và DWG (lưu DWG 2000/2004/2010/2013/2018); in và in hàng loạt đi qua hộp thoại in của trình duyệt.

---

## 2. Dành cho người phát triển

### Lệnh

| Việc cần làm | Lệnh |
|---|---|
| Cài thư viện (một lần) | `npm install` |
| Chạy bản desktop từ mã nguồn | `npm start` |
| Chạy trong trình duyệt | `node tools/serve.js` → http://localhost:5180 |
| Kiểm thử lõi (~1350 phép thử) | `npm test` |
| Kiểm tra bản desktop khởi động / mở-lưu DWG (bộ chuyển đổi giả lập) | `npm run smoke` · `npm run smoke:dwg` |
| Đo hiệu năng | `node tools/bench.js [--file ban-ve.dwg]` |
| Dựng lại phần Rust (bộ đọc DWG/DXF và nhân hình học; cần Rust + đích `wasm32-unknown-unknown`) | `node tools/build-wasm.js` |
| Đóng gói Windows (bộ cài + portable + `latest.yml`) | `npm run dist:win` |
| Đóng gói macOS (chạy trên Mac) / Linux (chạy trên Linux) | `npm run dist:mac` · `npm run dist:linux` |
| Phát hành lên GitHub Releases | `npm run release -- "ghi chú phát hành"` |

Kết quả đóng gói nằm trong `dist/`.

> Với Node.js ≥ 26, `npm install` có thể chặn script tải Electron. Nếu `npx electron --version` báo lỗi: `npm install-scripts approve electron` rồi `npm rebuild electron`.

### Phát hành bản mới (để người dùng tự cập nhật)
1. Tăng `version` trong `package.json` (vd. 1.1.0 → 1.2.0) — bộ cập nhật chỉ nhận bản có số lớn hơn bản đang cài.
2. `npm test`, rồi `npm run dist:win`.
3. `npm run release -- "Có gì mới…"` — tạo tag `v<phiên bản>` và bản phát hành gồm bộ cài, `.blockmap`, `latest.yml`, bản portable (cần `gh` đã đăng nhập). Kho phải để **công khai** để máy người dùng tải được mà không cần đăng nhập.

Workflow `.github/workflows/build.yml` (GitHub Actions) đóng gói thử cả 3 hệ điều hành khi đẩy tag `v*` và lưu kết quả dạng artifact — không đăng lên Releases.

**Ký số**: bộ cài chưa ký nên SmartScreen cảnh báo. Muốn hết cảnh báo cần chứng thư ký mã (code signing certificate) và cấu hình `win.certificateFile` trong `package.json`.

### JavaScript và Rust

Giao diện, lệnh, bản vẽ và bộ ghi file viết bằng **JavaScript**. Các phần nặng viết bằng **Rust**, biên dịch ra WebAssembly (nhúng sẵn trong `js/*-wasm.js`, không cần cài gì thêm, chạy cả trong trình duyệt):

| Việc | Rust (đang dùng) | JavaScript |
|---|---|---|
| Đọc DWG | `rust/dwgread/src/lib.rs` | Chỉ còn phần dùng chung (giải nén, đọc vỏ file) trong `js/dwg.js`; bộ đọc JS cũ đã chuyển vào `backup/` |
| Đọc DXF | `rust/dwgread/src/dxf.rs` | Bộ đọc JS cũ đã chuyển vào `backup/`; `js/dxf.js` chuyển bản ghi thành đối tượng |
| Ghép văn bản DXF R2018 khi lưu | `rust/dwgread/src/dxfw.rs` | `js/dxf2018.js` dựng nội dung (có bản ghép JS dự phòng) |
| Chia nét spline, tam giác hoá và cắt đường mẫu mặt cắt, ảnh chữ SDF, dò đường bao HATCH, sắp xếp R-tree | `rust/glkern/` | Có bản JS song song vì luồng nền (đọc/lưu file) không nạp nhân đồ hoạ; hai bản cho kết quả trùng từng bit (có kiểm thử) |

Thư mục **`backup/`** giữ mã cũ đã được Rust thay thế: ứng dụng không nạp và không đóng gói nó; `npm test` vẫn nạp để so kết quả bộ đọc JS cũ với Rust. Nếu bộ đọc Rust không nạp được, CADIQQ báo lỗi rõ ràng thay vì âm thầm đọc chậm bằng JS.

### Cấu trúc mã nguồn

```
index.html            Khung giao diện (ribbon, vùng vẽ, bảng thuộc tính, dòng lệnh, thanh trạng thái)
css/style.css         Giao diện tối kiểu phần mềm CAD
js/i18n.js            Song ngữ: dịch tự động mọi chữ hiển thị (DOM, lời nhắc, canvas)
js/lang-en.js         Từ điển tiếng Anh (khoá = câu tiếng Việt, "{}" = giá trị thay đổi)
js/geom.js            Hình học 2D: vector, giao điểm đường/tròn, cung 3 điểm, bulge, diện tích, ma trận affine
js/entities.js        Đối tượng (line, circle, arc, pline, text, dim…): bao, chọn, bắt điểm, grip, biến đổi, phá vỡ;
                      bảng màu ACI 256 màu, kiểu đường (acadiso), bề dày nét
js/curves.js          Elip & spline gốc (NURBS hữu tỉ): toán đường cong, dựng spline qua điểm, cắt/nối/offset
js/rtree.js           Chỉ mục không gian R-tree: chọn, bắt điểm, vẽ chỉ xét đối tượng trong vùng; đồng bộ theo đối tượng thay đổi + rà soát nền
js/gl.js              Vẽ GPU (WebGL) cho bản vẽ lớn: nét đơn/đứt, nét có bề dày (instancing), chữ bằng atlas SDF, mặt cắt, kích thước
js/hatch.js           Mặt cắt: mẫu acadiso + .pat nạp thêm, tô đặc, gradient, dò đường bao quanh điểm, đảo, liên kết
js/blocks.js          Khối: định nghĩa, tham chiếu lồng nhau, khối động, thuộc tính, trích xuất, thư viện ký hiệu cơ bản
js/symbols.js         Thư viện ký hiệu mở rộng (~350): điện IEC 60617, cấp thoát nước, bulông/ổ lăn ISO, cửa/cột
js/tolerance.js       Dung sai: ISO 286 đến 3150 mm, dung sai kích thước, khung GD&T, chuỗi kích thước
js/layout.js          Layout: khổ giấy ISO 216, khung nhìn (đa giác, xoay, đóng băng layer), khung tên
js/doc.js             Bản vẽ: layer, đối tượng, hoàn tác/làm lại theo phần thay đổi (200 bước), bộ layer mẫu
js/dxf.js             Đọc DXF (bằng bộ đọc Rust) → bản ghi → đối tượng; ghi DXF R12
js/dxf2018.js         Ghi DXF R2018 (AC1032), kể cả REGION (dữ liệu ACIS trong mục ACDSDATA)
js/acis.js            Hình ACIS của REGION: đọc SAT/SAB (ACIS 400 → ASM 2013+) thành đường bao, dựng lại SAT/SAB khi ghi
js/region.js          Đối tượng vùng (REGION): vẽ, chọn, biến đổi, diện tích, phá vỡ
js/ploffset.js        OFFSET đa tuyến có cung
js/glk-wasm.js        Nhân hình học viết bằng Rust (rust/glkern, base64 — không sửa tay)
js/dxfworker.js       Luồng nền (Web Worker) đọc DXF lớn (≥ 2 MB) — giao diện không bị treo, có tiến độ và nút Huỷ
js/view.js            Khung nhìn canvas: pan/zoom, lưới, vẽ theo kiểu đường & bề dày, chọn Canvas2D/GPU, xuất SVG
js/snap.js            OSNAP, ORTHO, POLAR
js/commands.js        Bộ máy lệnh dạng generator và toàn bộ lệnh
js/donate.js          Hộp Ủng hộ tác giả (mã QR)
js/ui.js              Ribbon, bảng thuộc tính, quản lý layer, hộp thoại
js/app.js             Bộ điều khiển: chuột, bàn phím, chọn đối tượng, mở/lưu tệp, tự lưu
js/titlebar.js        Thanh tiêu đề + menu tự vẽ của bản desktop (Windows/Linux): nút Ủng hộ, Cập nhật
electron/main.js      Cửa sổ desktop, menu, hộp thoại mở/lưu, in, liên kết file, tự cập nhật (electron-updater)
electron/preload.js   Cầu nối an toàn giữa giao diện và hệ điều hành (contextIsolation + sandbox)
js/dwg.js             Đọc DWG: nhận đời file, gọi bộ đọc Rust; phần dùng chung (vỏ file 2000/2004/2007, giải nén LZ77, Reed-Solomon, luồng bit)
rust/dwgread/         Bộ đọc DWG và DXF, bộ ghi DWG, bộ ghép văn bản DXF viết bằng Rust (WebAssembly, không thư viện ngoài)
rust/glkern/          Nhân hình học viết bằng Rust: spline, tam giác hoá, SDF, dò đường bao HATCH, R-tree
js/dwgrs-wasm.js      Mã WebAssembly của bộ đọc Rust (base64, do tools/build-wasm.js sinh ra — không sửa tay)
js/dwgrs.js           Nạp mã Rust: chuyển kết quả đọc nhị phân thành bản ghi, gửi dữ liệu cho bộ ghi DWG / DXF
js/dwgw.js            Ghi DWG 2000/2004/2010/2013/2018 (AC1015…AC1032): chuẩn bị dữ liệu cho bộ ghi Rust, đọc lại kiểm tra
electron/oda.js       Gọi ODA File Converter (dự phòng): DWG ↔ DXF
electron/pdfmerge.js  Ghép nhiều trang PDF khi in hàng loạt (PUBLISH)
tests/run.js          Kiểm thử tự động lõi hình học / lệnh / DXF / DWG / hoàn tác / ký hiệu
backup/js/            Mã cũ đã được Rust thay thế (bộ đọc DWG/DXF và bộ ghi DWG bằng JS) — chỉ dùng trong kiểm thử, không đóng gói
tests/dwg/            File DWG mẫu R14…2018 + bản DXF tham chiếu (ODA) cho kiểm thử DWG
tools/                Máy chủ thử (serve), đo hiệu năng (bench), smoke test, tạo icon, phát hành (release)
```

**Nguyên tắc thiết kế**

- **Lõi không phụ thuộc giao diện**: `geom / entities / doc / dxf / commands` chạy được trong Node (dùng cho kiểm thử, xử lý hàng loạt, luồng nền).
- **Lệnh = generator**: mỗi lệnh `yield` một yêu cầu nhập (điểm, khoảng cách, góc, chọn đối tượng, từ khoá, chữ). Bộ điều khiển trả về giá trị từ chuột hoặc bàn phím — giống cơ chế prompt của AutoCAD, dễ viết thêm lệnh mới.
- **Đối tượng là dữ liệu thuần (JSON)**: sao chép, hoàn tác, tự lưu đều đơn giản và an toàn. Hoàn tác chỉ ghi phần đối tượng thay đổi (một lệnh MOVE trên bản vẽ 300.000 đối tượng tốn vài trăm byte).
- **Đơn vị**: mm (ISO), độ chính xác hiển thị chỉnh bằng `UNITS` (0–8 chữ số), tính toán số thực 64-bit.

---

## 3. Chức năng

### Vẽ
`LINE (L)` · `PLINE (PL)` đoạn + cung tiếp tuyến · `CIRCLE (C)` tâm-bán kính / đường kính / 2P / 3P · `ARC (A)` 3 điểm / đầu-tâm-cuối / góc / dây cung / đầu-cuối-góc, hướng, bán kính / Enter = cung tiếp nối · `RECTANG (REC)` kèm bo góc, nhập kích thước · `POLYGON (POL)` nội/ngoại tiếp · `ELLIPSE (EL)` elip gốc: hai đầu trục / Center, Arc = cung elip · `SPLINE (SPL)` đường cong trơn: Method Fit (đi qua điểm) / CV (đỉnh điều khiển), Close = spline kín · `POINT (PO)` · `TEXT (DT, T, MT)` nhiều dòng, căn lề 13 kiểu · `REGION (REG)` chuyển đa tuyến kín, đường tròn, elip, spline kín thành **vùng** (đối tượng REGION thật: chọn, biến đổi, diện tích/chu vi trừ lỗ, phá vỡ thành đoạn/cung)

### Hiệu chỉnh
`MOVE (M)` · `COPY (CO)` · `ROTATE (RO)` có Copy/Reference · `SCALE (SC)` có Copy/Reference · `MIRROR (MI)` · `STRETCH (S)` · `OFFSET (O)` khoảng cách / Through, hỗ trợ đa tuyến có cung, elip/spline (ra spline) · `TRIM (TR)` / `EXTEND (EX)` chế độ nhanh (cắt cả elip/spline, giao điểm tinh chỉnh lên đường cong thật) · `FILLET (F)` / `CHAMFER (CHA)` cho đoạn thẳng và cạnh đa tuyến (góc hình chữ nhật), tuỳ chọn Polyline (mọi góc) / Multiple · `ARRAY (AR)` / `ARRAYRECT` mảng chữ nhật, `ARRAYPOLAR` mảng tròn · `JOIN (J)` · `BREAK (BR)` · `EXPLODE (X)` · `ERASE (E)` · `MATCHPROP (MA)` · kéo **grip** trực tiếp

### Mặt cắt (HATCH)
`HATCH (H, BH)`: **nhấp điểm bên trong vùng kín** — phần mềm tự dò đường bao từ đoạn thẳng, cung, đường tròn, đa tuyến, cả cạnh nằm trong khối; tự nhận **đảo** (lỗ, chi tiết bên trong không bị tô). Tuỳ chọn `Select` (chọn đa tuyến kín/đường tròn), `Pattern`, `Scale` (gõ SC), `Angle`, `Associative` (gõ AS), `Undo`; nhấp nhiều vùng để gộp vào một mặt cắt.

**Mặt cắt liên kết** (mặc định bật, tắt/bật bằng tuỳ chọn `Associative`): mặt cắt nhớ các đối tượng biên và tự dò lại đường bao mỗi khi biên bị sửa — kéo đỉnh/grip, `MOVE`, `STRETCH`, `SCALE`, `ROTATE`, sửa trong bảng thuộc tính, dời hay đổi cỡ đảo bên trong. Dời cả biên lẫn mặt cắt thì vẫn liên kết; chỉ dời/sửa riêng mặt cắt, xoá biên hoặc biên bị hở thì mặt cắt giữ nguyên hình và bỏ liên kết (dòng lệnh báo). `COPY` cả biên lẫn mặt cắt: bản sao không liên kết. Bảng thuộc tính có mục *Liên kết* để bỏ liên kết. Liên kết được lưu trong DXF R2018 và DWG **theo cách của AutoCAD**: HATCH mã 71 = 1, mỗi vòng biên ghi số đối tượng nguồn (97) và handle của chúng (330), đối tượng biên có nhóm `{ACAD_REACTORS` trỏ về mặt cắt. Vòng do một đa tuyến tạo nên ghi dạng đa tuyến; vòng gồm nhiều đối tượng (đoạn, cung, đường tròn…) ghi dạng cạnh như AutoCAD. Nhờ vậy AutoCAD/BricsCAD mở ra vẫn thấy mặt cắt liên kết; ngược lại, mặt cắt liên kết do AutoCAD tạo khi mở trong CADIQQ cũng giữ liên kết (dựng lại từ 330 và điểm chọn 98). Kèm XDATA `CADIQQ` để giữ chính xác cách chọn vùng của CADIQQ. Đã kiểm bằng ezdxf (audit 0 lỗi) và qua DXF → DWG → DXF bằng ODA File Converter: liên kết, nguồn từng vòng và reactor được giữ nguyên. DXF R12 không lưu liên kết.

**Tô chuyển màu** `GRADIENT (GD)`: cùng cách chọn vùng như HATCH; tuỳ chọn `Type` (LINEAR, CYLINDER, INVCYLINDER, SPHERICAL, INVSPHERICAL, HEMISPHERICAL, INVHEMISPHERICAL, CURVED, INVCURVED), `Color` (2 màu: `#rrggbb`, `R,G,B` hoặc số ACI), `One` (bật/tắt **gradient một màu**: màu 2 là màu 1 pha đen hoặc pha trắng theo *độ sáng* 0…1, như thanh Shade/Tint của AutoCAD), `Angle`, `Centered`. Bảng thuộc tính đổi qua lại *Mẫu mặt cắt ↔ Gradient*, chọn *Hai màu / Một màu*, thanh *Độ sáng*, chọn màu bằng bảng màu. Lưu DXF R2018/DWG bằng mã gradient chuẩn của AutoCAD (450–470; một màu: 452 = 1, 462 = độ sáng) nên AutoCAD mở ra vẫn là gradient; xuất SVG/in dùng gradient vector.

**Mẫu .pat tuỳ chọn** `PATLOAD (NAPMAU)`: nạp một hay nhiều file `.pat` định dạng AutoCAD (vd. `acadiso.pat`, file mẫu của hãng gạch/đá) — hoặc kéo thả file `.pat` vào cửa sổ, hoặc nút *Nạp mẫu .pat…* trong bảng thuộc tính. Mẫu đã nạp được nhớ cho các lần mở sau (`PATLOAD` → `Clear` để xoá); mẫu gốc không bị ghi đè. Mặt cắt dùng mẫu nạp thêm **mang theo định nghĩa mẫu** trong bản vẽ, nên mở trên máy khác vẫn đúng hình. Khi mở DXF/DWG của AutoCAD có mẫu lạ, CADIQQ dựng lại mẫu từ các đường mẫu ghi trong HATCH.
Mẫu: `SOLID` (tô đặc), `ANSI31` kim loại chung, `ANSI32` thép, `ANSI33` đồng, `ANSI34` nhựa/cao su, `ANSI37` chì/cách điện, `ANSI38` nhôm, `NET`, `LINE`, `DOTS`, `BRICK` gạch xây, `EARTH` đất, `CROSS`, `AR-CONC` bê tông. Bảng thuộc tính sửa mẫu/tỉ lệ/góc và hiện diện tích, chu vi. Di chuyển/xoay/tỉ lệ/đối xứng giữ đúng mẫu; `EXPLODE` → đường thẳng / miền tô.

### Khối (BLOCK)
`BLOCK (B)` tạo khối từ đối tượng đã chọn (thay bằng tham chiếu) · `INSERT (I)` chèn với điểm, tỉ lệ, góc (gõ `?` để liệt kê) · `BLOCKLIB` thư viện có hình xem trước · `PURGE` xoá khối không dùng · `EXPLODE` bung một cấp.
Khối lồng nhau, đối tượng layer `0` lấy layer của tham chiếu, màu/kiểu đường **ByBlock**, bắt điểm và TRIM/EXTEND theo hình học bên trong khối.

**Sửa khối**: `BEDIT (BE)` mở Block Editor (sửa định nghĩa, tạo khối mới), `REFEDIT` sửa tại chỗ một tham chiếu trên bản vẽ (đối tượng khác bị khoá, vẽ mờ), `BCLOSE` / `REFCLOSE` lưu hoặc huỷ — mọi tham chiếu cập nhật, hoàn tác đi xuyên qua phiên sửa. `WBLOCK (W)` ghi một khối, các đối tượng chọn hoặc cả bản vẽ ra file riêng: DXF, hoặc **DWG** nếu chọn đuôi `.dwg` trong hộp thoại (bản desktop, cần ODA File Converter).

**Thuộc tính khối**: `ATTDEF` (hộp thoại; `-ATTDEF` dòng lệnh, `-ATTEDIT` sửa bằng dòng lệnh) — tag, lời nhắc, giá trị mặc định, ẩn, hằng số. `INSERT` hỏi giá trị từng thuộc tính; `ATTEDIT` / nhấp đúp hoặc bảng thuộc tính để sửa. **Kéo grip thuộc tính** để dời riêng chữ của một tham chiếu (vị trí đi theo tham chiếu khi dời/xoay; bảng thuộc tính có nút *Đặt lại vị trí thuộc tính*). `ATTDISP` — *Normal* (theo định nghĩa), *On* (hiện cả thuộc tính ẩn), *Off* (ẩn hết), lưu trong DXF (`$ATTMODE`). DXF R12/R2018 ghi ATTDEF / ATTRIB / SEQEND chuẩn; thuộc tính đã dời trong AutoCAD được nhận ra khi mở file (so vị trí ATTRIB với ATTDEF).

**Trích xuất thuộc tính** `ATTEXT (DATAEXTRACTION, DX)` — thống kê vật tư từ các khối có thuộc tính (vd. danh mục thiết bị điện theo tên IEC 81346): chọn khối (Enter = tất cả), *gộp dòng giống nhau* (cột **Số lượng**) hoặc liệt kê từng tham chiếu (kèm Layer, X, Y, Góc). Kết quả ra **bảng trên bản vẽ** và/hoặc **file CSV** (UTF-8 có BOM, Excel mở đúng tiếng Việt), sắp theo tên khối và giá trị (số tự nhiên: Q2 trước Q10).

**Khối động**: trong Block Editor, `BPARAMETER` thêm tham số — *Visibility* (trạng thái hiển thị: `BVSTATE`, `BVHIDE`, `BVSHOW`), *Flip* (lật qua một đường), *Linear* (kéo giãn các điểm trong khung), *Rotation* (xoay các đối tượng chọn quanh một tâm), *Array* (lặp các đối tượng chọn theo chiều kéo giãn, số phần tử = phần nguyên chiều dài / khoảng cách — vd. bàn dài thêm thì thêm ghế; có tham số XY thì lặp theo cột × hàng), *XY* (kéo giãn khung theo hai trục X, Y), *Polar* (kéo giãn cực: điểm trong khung quay quanh gốc và dài ra, kèm các đối tượng chỉ xoay), *Lookup* (bảng tra: mỗi dòng một tên và bộ giá trị cho các tham số khác — chọn tên là đặt cả bộ). Trên tham chiếu, **grip động** như AutoCAD: ▶ kéo giãn, ● xoay, ■ XY, ◆ cực, ⇄ bấm để lật, ▼ bấm để chọn trạng thái hiển thị hoặc dòng bảng tra từ menu; hoặc đặt trong bảng thuộc tính / `DYNPROP`. Khi lưu DXF/DWG, mỗi tham chiếu động còn được ghi thành khối thể hiện `*U…`, nên AutoCAD và phần mềm khác thấy đúng hình đang hiển thị; CADIQQ đọc lại đầy đủ tham số. **Khối động gốc của AutoCAD** (DXF): đồ thị `ACAD_ENHANCEDBLOCK` được đọc và đổi thành tham số CADIQQ khi gồm các loại đã hỗ trợ (mỗi loại một tham số): *Linear* + *Stretch* / *Move* / *Array*, *Rotation* + *Rotate*, *Flip*, *Visibility*, *XY* + *Stretch* / *Array*, *Polar* + *Polar Stretch*, *Lookup* (cột khoảng cách, trạng thái hiển thị); giá trị riêng của từng tham chiếu lấy từ `ACAD_ENHANCEDBLOCKDATA`. Tham chiếu chỉ chuyển từ `*U…` về khối gốc khi hình tính lại trùng hình AutoCAD lưu; khối có tham số khác (Scale, Point, ràng buộc, bảng thuộc tính…) hoặc nhiều tham số cùng loại giữ hình thể hiện `*U` như trước.

**Thuộc tính**: `ATTDEF` có tuỳ chọn *Multiline* (thuộc tính nhiều dòng — gõ `\P` để xuống dòng, hộp thoại có ô nhiều dòng); đọc/ghi đúng dạng của AutoCAD ở DXF/DWG 2018 (MTEXT nhúng), DWG/DXF cũ ghi một dòng kèm XDATA để CADIQQ đọc lại đủ. `BATTMAN` (quản lý thuộc tính khối: sửa tag, lời nhắc, mặc định, chế độ, thứ tự, xoá, đổi tên giữ giá trị) và `ATTSYNC` (đồng bộ các tham chiếu theo định nghĩa: thêm tag mới, bỏ tag đã xoá, đưa vị trí về định nghĩa).
**Thư viện ký hiệu có sẵn** (~350 ký hiệu; hộp `BLOCKLIB` có ô tìm kiếm theo tên/mô tả, ví dụ `M12`, `6205`, `cửa 900`, và lọc theo nhóm):
- **Điện — nguyên lý (IEC 60617)**, cỡ ~10 mm, chân nối tại (0,0) và (10,0): điện trở, biến trở, tụ (thường/phân cực), cuộn cảm (có lõi), điốt, Zener, LED, điốt quang, tranzito NPN/PNP, pin, ắc quy, nguồn áp/dòng/xoay chiều, máy biến áp, động cơ (một pha/ba pha), máy phát, ampe/vôn/oát kế, công tơ, đèn báo, tiếp điểm NO/NC/chuyển mạch, nút nhấn NO/NC, tiếp điểm công tắc tơ, cầu dao cách ly, cuộn dây rơle, phần tử nhiệt, cầu chì, aptomat, đầu nối, điểm nối, nối vỏ, nối đất PE, chuông, còi, loa, micrô, ăng-ten.
- **Điện — mặt bằng (IEC 60617)**: ổ cắm (đơn, đôi, ba, có tiếp địa, TV, mạng), công tắc (1 cực, 2 cực, hai chiều, dimmer), nút chuông, đèn, đèn tường, đèn huỳnh quang đơn/đôi, quạt trần, dây đi lên/xuống, hộp nối, nối đất, aptomat, cầu chì, tủ điện.
- **Điện công nghiệp (IEC 60617, tên thiết bị theo IEC 81346)** — vẽ dọc như sơ đồ điều khiển: chân trên (0,0), chân dưới (0,-10), thiết bị nhiều cực cách nhau 10 mm. Mỗi thiết bị có thuộc tính **TAG** (tên thiết bị, mặc định -Q1, -K1, -S1, -F1, -M1…) được hỏi khi chèn và sửa trong bảng Thuộc tính.
  - *Động lực*: aptomat 1/2/3/4 cực, aptomat bảo vệ động cơ (MPCB), aptomat chống dòng rò 2/4 cực (RCBO), cầu dao cách ly / phụ tải / cầu chì 3 cực, cầu chì 3 cực, công tắc tơ 3 cực (1-3-5 / 2-4-6), rơle nhiệt 3 cực, biến dòng, động cơ 3 pha (3 đầu và 6 đầu sao–tam giác, PE), động cơ 1 pha, động cơ DC, máy phát 3 pha, máy biến áp 3 pha Δ/Y, biến áp điều khiển, biến tần, khởi động mềm, bộ nguồn 24 VDC, tụ bù 3 pha, chống sét lan truyền (SPD), thanh cái L1-L2-L3-N-PE, cầu đấu, ổ cắm/phích cắm công nghiệp.
  - *Điều khiển*: tiếp điểm phụ NO/NC/chuyển mạch (đánh số 13-14, 21-22), nút nhấn Start/Stop, dừng khẩn cấp (nấm, có chốt), công tắc xoay 2 và 3 vị trí, công tắc chìa khoá, công tắc hành trình NO/NC, tiếp điểm thời gian đóng/mở chậm (TON/TOF), cuộn dây công tắc tơ (A1/A2), cuộn dây rơle thời gian TON/TOF, van điện từ, phanh điện từ, điện trở sưởi, đèn báo (X1/X2), còi, chuông.
  - *Cảm biến*: tiệm cận điện cảm/điện dung, quang điện, công tắc áp suất, nhiệt độ, phao, mức, lưu lượng, cảm biến 3 dây PNP/NPN (BN/BK/BU), bộ chuyển đổi 4–20 mA, encoder.
  - *Đo lường & PLC*: ampe/vôn kế, tần số kế, cos φ, bộ đếm giờ, đồng hồ đa năng, rơle bảo vệ mất pha; PLC CPU, mô-đun DI 8, DO 8, AI 4, AO 2, màn hình HMI.
- **Cơ khí — bulông, đai ốc, vòng đệm (ISO)**, M3 → M36, kích thước thật: bulông lục giác **ISO 4014** (ren lửng b = 2d+6), đai ốc **ISO 4032**, vòng đệm phẳng **ISO 7089**, vít đầu trụ lục giác chìm **ISO 4762**. Đây là **khối động**: trạng thái hiển thị *Nhìn đứng / Nhìn từ đầu / Nhìn từ đuôi* (đai ốc, vòng đệm: *Nhìn bằng / Nhìn đứng*), bulông và vít có **tham số kéo giãn chiều dài** (chiều dài ren giữ nguyên) — đổi trong bảng Thuộc tính. Ren vẽ theo quy ước ISO 6410 (chân ren nét mảnh, ren trong/ngoài nhìn đầu mút 3/4 vòng).
- **Cơ khí — ổ lăn (ISO 15)**: ổ bi đỡ một dãy dãy 60, 62, 63 (d 10 → 60 mm, D, B theo tiêu chuẩn), trạng thái *Mặt cắt* (vành trong/ngoài gạch mặt cắt ngược chiều, bi trong rãnh) và *Nhìn bằng*. Ngoài ra: dấu tâm lỗ, ký hiệu độ nhám, ký hiệu chuẩn (datum).
- **Kiến trúc — cửa** (mm): cửa đi một cánh 600–1100 (tham số **lật** đổi phía bản lề), hai cánh 1200–2000, cửa trượt 1600/2000/2400, cửa sổ tường 110/220 (**kéo giãn bề rộng**).
- **Kiến trúc — cột**: cột BTCT vuông/chữ nhật 200×200 → 400×600, cột tròn Ø250–Ø800 (có mặt cắt), cột thép H150 → H400. Xây dựng: đầu trục định vị, cốt cao độ.
- **Cấp thoát nước — van (sơ đồ)**, cỡ ~10 mm, ống vào (0,0), ra (10,0): van cổng, van cầu, van bi, van bướm, van một chiều, van giảm áp, van an toàn (lò xo), van góc, van ba ngả, van phao, van điện từ, van động cơ, van xả khí, vòi nước.
- **Cấp thoát nước — phụ kiện & thiết bị (sơ đồ)**: Y lọc, đồng hồ nước, đồng hồ áp lực, nhiệt kế, công tắc áp lực, khớp nối mềm, mặt bích, rắc co, côn thu, nút bịt, bơm, bơm chìm, bình tích áp, mũi tên chiều dòng chảy, độ dốc (thuộc tính `DOC`, mặc định *i = 2%*), ống đi lên/xuống; ống đứng cấp nước lạnh/nóng, thoát xí, thoát rửa, nước mưa, thông hơi (thuộc tính số hiệu, ví dụ CN1, TX1).
- **Cấp thoát nước — thiết bị vệ sinh (mặt bằng)**, kích thước thật (mm), điểm chèn ở giữa cạnh áp tường: bồn cầu bệt, xí xổm, lavabo, bàn đá lavabo (**kéo giãn bề rộng**), bồn tiểu nam, bidet, bồn tắm 1500/1700, khay tắm 800/900/1000, sen, chậu rửa bát 1 và 2 hố, máy giặt, bình nóng lạnh, bồn nước inox 1000 L, phễu thu sàn, cầu chắn rác, ống thông tắc, hố ga 600/800/1000, bể tự hoại 3 ngăn.

### Ghi kích thước
`DIMLINEAR (DLI)` ngang/đứng/xoay, tự nhận hướng · `DIMALIGNED (DAL)` · `DIMRADIUS (DRA)` · `DIMDIAMETER (DDI)` · `DIMANGULAR (DAN)` cạnh đoạn thẳng, đa tuyến, hình chữ nhật, đa giác, trong block; cung; đường tròn; Enter = 3 điểm · `DIMSTYLE (D)`: cao chữ, mũi tên (đặc cho cơ khí / gạch chéo cho kiến trúc / chấm), số thập phân, DIMSCALE, hậu tố, ghi đè chữ `<>`

### Dung sai cơ khí
- **Dung sai kích thước** `DIMTOL (DTOL)` hoặc bảng thuộc tính → nhóm *Dung sai*:
  - Đối xứng `60 ±0.1`, sai lệch trên/dưới xếp chồng `60⁺⁰·⁰⁵₋₀.₀₂`, kích thước giới hạn `60.05 / 59.98`.
  - Lắp ghép ISO 286 `Ø20H7`, có thể kèm sai lệch tự tra `Ø20H7(+0.021/0)`, hoặc ghi lắp ghép `Ø20H7/g6`.
  - Kích thước lý thuyết (đóng khung) cho GD&T.
  - Bảng thuộc tính hiện kích thước lớn nhất / nhỏ nhất và miền dung sai.
- **Tra ISO 286** `ISOFIT (FIT)`: chọn kích thước, miền lỗ và miền trục, hoặc một trong 10 lắp ghép thông dụng (H7/g6, H7/k6, H7/p6, H7/s6…).
  - Hiện ES/EI/es/ei, IT, kích thước giới hạn, độ hở/độ dôi lớn nhất và nhỏ nhất, kiểu lắp (lỏng, trung gian, chặt) và sơ đồ miền dung sai.
  - Nếu chọn sẵn kích thước thì gán thẳng miền lỗ, trục hoặc lắp ghép cho chúng.
  - Bảng theo ISO 286-1/-2:1988, kích thước danh nghĩa đến **3150 mm**, IT1–IT18 (IT1–IT5 trên 500 mm là giá trị "dùng thử" theo tiêu chuẩn).
  - Sai lệch cơ bản **a, b, c, cd, d, e, ef, f, fg, g, h, js, k, m, n, p, r, s, t, u, v, x, y, z, za, zb, zc** và chữ hoa tương ứng; lỗ K…ZC đến 500 mm có số hiệu chỉnh Δ.
  - Phạm vi theo tiêu chuẩn: trên 500 mm chỉ có d…u (lỗ K = 0, M…U = −ei, không cộng Δ); a, b, c, v…zc chỉ đến 500 mm; cd, ef, fg chỉ đến 10 mm; t từ 24 mm, v từ 14 mm, y từ 18 mm. Ngoài phạm vi thì báo không tra được.
  - Có phép thử đối chiếu bảng IT và các lỗ A, B, C, CD, D, E của ISO 286-2; các giá trị khác kiểm chéo bằng công thức của ISO 286-1.
- **Chuỗi kích thước** `STACKUP (TOLSTACK, CHUOIKT)` — ribbon *Chú thích → Dung sai → Chuỗi KT*:
  - Chọn các kích thước của chuỗi rồi chạy lệnh: giá trị và dung sai (±, sai lệch, giới hạn, miền ISO 286) được lấy tự động. Có thể thêm khâu nhập tay, nhập miền ISO (vd `h9`) để tự tra sai lệch.
  - Mỗi khâu là khâu tăng (+) hoặc giảm (−); mặc định kích thước lớn nhất là khâu tăng, các kích thước còn lại là khâu giảm.
  - Kết quả khâu khép kín A0 theo hai phương pháp: **cực đại–cực tiểu** (T0 = ΣTᵢ, lắp được 100 %) và **xác suất RSS** (T0 = √ΣTᵢ², mỗi khâu phân bố chuẩn ±3σ; tuỳ chọn hệ số Bender k = 1,5).
  - Nhập yêu cầu nhỏ nhất/lớn nhất của khâu khép kín → báo Đạt/Không đạt và tỉ lệ đạt ước tính (ppm hỏng); thanh tỉ lệ đóng góp của từng khâu.
  - **Ghi bảng lên bản vẽ**: bảng các khâu và kết quả (đường + chữ). Không có hộp thoại (lệnh dòng) thì hỏi hướng từng khâu và giới hạn yêu cầu.
- **Dung sai hình học GD&T** `TOLERANCE (TOL)`: hộp thoại có xem trước.
  - Đủ 14 đặc tính theo ISO 1101: thẳng, phẳng, tròn, trụ, profin đường/mặt, song song, vuông góc, nghiêng, vị trí, đồng trục, đối xứng, độ đảo, độ đảo toàn phần.
  - Ô Ø cho miền tròn, điều kiện vật liệu Ⓜ Ⓛ Ⓟ Ⓕ Ⓔ, tối đa 3 chuẩn, khung kép 2 hàng.
  - Khung di chuyển, xoay và đối xứng được; sửa lại bằng bảng thuộc tính.
- **DXF**:
  - Dung sai kích thước ghi thành chữ thay thế theo cú pháp AutoCAD (`<>%%p0.1`, `<>\S+0.05^-0.02;`, `<>H7`) kèm XDATA. Khi mở file AutoCAD có các cú pháp này, CADIQQ tự nhận thành dung sai.
  - Đọc được thực thể `TOLERANCE` của AutoCAD.

### Layout, khung nhìn & khung tên
Vẽ trong **Model** theo kích thước thật, trình bày lên **Layout** (tờ giấy) để in — như AutoCAD.
- **Tab Model / Layout** ở góc dưới vùng vẽ:
  - `+` tạo layout mới: A3 ngang, khung tên cơ khí, một khung nhìn tự chọn tỉ lệ chuẩn vừa bản vẽ.
  - Nhấp đúp tab để đổi tên; nhấp phải để mở *Thiết lập trang*.
  - Mỗi không gian nhớ vị trí thu phóng riêng.
- `LAYOUT (LO)`: New / Set / Rename / Delete / List. `MODEL` về mô hình.
- `PAGESETUP`: khổ A0–A4, hướng ngang/đứng, kiểu khung tên, lề, toàn bộ nội dung khung tên.
- Ba kiểu khung tên: cơ khí (ISO 7200, góc dưới phải), xây dựng/điện (TCVN 5571, góc dưới phải), xây dựng khung tên dọc bên phải (dải cao bằng khung, rộng 60 mm ở A3/A4, nở tới 120 mm ở A1/A0; khung nhìn nằm bên trái dải). `TITLEBLOCK` → `Vertical` để đổi sang kiểu dọc.
- **Mẫu khung tên riêng** `TBSAVE (LUUKHUNG)`: chọn khung tên có sẵn trong bản vẽ (một khối, ví dụ khung của công ty) và đặt tên; mẫu được lưu trên máy (kèm khối lồng, layer) và hiện thêm trong `TITLEBLOCK`, *Thiết lập trang* (★ … mẫu riêng) và `LAYOUT` → New. Khi chọn, khung được co vừa khổ giấy, căn giữa; khung nhìn tự đặt vào vùng vẽ phía trên dải khung tên. `TBDELETE` xoá mẫu.
- **Khung nhìn**:
  - `MVIEW (MV)` vẽ khung nhìn bằng 2 góc hoặc `Fit` (vừa vùng vẽ); tỉ lệ tự chọn từ dãy chuẩn 10:1 … 1:5000.
  - **Insert View** `INSERTVIEW (IV)` (nút lớn nhóm *Khung nhìn*, tab Bố cục): chọn một vùng trong Model (`Window`, CADIQQ tự chuyển sang Model rồi quay lại) hoặc cả bản vẽ (`Extents`), nhập tỉ lệ (Enter = tỉ lệ chuẩn vừa khổ giấy), rồi đặt khung nhìn lên layout — khung có đúng kích thước vùng × tỉ lệ.
  - `VPLOCK (KHOAKN)` khoá / mở khoá tỉ lệ khung nhìn (ON / OFF, Enter = mọi khung nhìn).
  - `VPSCALE (VS)` đặt tỉ lệ bất kỳ như 1:50, 1:7, 2:1. Ô *Tỉ lệ* trong bảng thuộc tính vừa chọn tỉ lệ chuẩn (có 1:15, 1:30, 1:40, 1:150, 1:300) vừa gõ tuỳ ý (1:30, 1/75, 3:1), Enter để áp dụng. Bảng còn chỉnh kích thước, tâm mô hình, có nút *Căn toàn bản vẽ*.
  - Đổi khổ giấy, lề hoặc kiểu khung tên: khung nhìn tự đi theo trang mới, giữ tỉ lệ và tâm hình.
  - Khung nhìn của layout mới phủ cả vùng vẽ, khuyết góc khung tên (hình chữ L, AutoCAD cũng hiện đúng). `VPFULL (KNRONG)` mở rộng khung nhìn của layout cũ theo cách này, giữ nguyên vị trí hình trên giấy.
  - Kéo grip góc để đổi khung, grip giữa để di chuyển.
  - **Khung nhìn đa giác**: `MVIEW` → `Polygonal` (bấm các đỉnh, `Close` để khép) hoặc `Object` (biến đa tuyến kín, đường tròn, elip, spline kín trên giấy thành viền khung nhìn). `VPCLIP (VPC, CATKN)` cắt lại khung nhìn có sẵn theo đa giác/đối tượng, `Delete` bỏ đường cắt. Hình giữ nguyên tỉ lệ và vị trí trên giấy; kéo grip đỉnh để sửa đường cắt.
  - **Khung nhìn xoay**: `VPROTATE (XOAYKN)` xoay hình bên trong khung (góc VIEWTWIST của AutoCAD), khung đứng yên. Lệnh `ROTATE` trên khung nhìn xoay cả khung lẫn hình. Khung nhìn xoay hiện và in đúng; nhấp đúp / `MS` vào khung xoay thì màn hình xoay theo (con trỏ, khung chọn theo trục mô hình), vẽ và sửa trực tiếp như khung thường.
  - **Đóng băng layer theo khung nhìn** `VPLAYER (VPL)`: `Freeze` / `Thaw` (tên layer, dấu phẩy, ký tự đại diện `*` `?`, hoặc chọn đối tượng trong khung nhìn), `Reset`, `?` liệt kê; áp dụng cho khung nhìn đang sửa, khung được chọn hoặc mọi khung. Bảng thuộc tính khung nhìn có danh sách tích chọn layer đóng băng. Layer đóng băng không hiện, không bắt điểm, không chọn được và không in trong khung nhìn đó; các khung khác vẫn thấy.
  - **Ghi đè thuộc tính layer theo khung nhìn** `VPLAYER` → `Color` / `Ltype` / `LWeight` / `TRansparency` (màu, kiểu đường, độ dày nét, độ trong suốt riêng cho từng khung), `reMoveoverrides` bỏ ghi đè; bảng thuộc tính khung nhìn liệt kê các ghi đè. Hình hiện và in theo màu/nét riêng của từng khung. Đọc/ghi như AutoCAD (từ điển mở rộng của layer `ADSK_XREC_LAYER_*_OVR`) ở DXF R2018 và DWG 2000–2018, đã kiểm bằng AutoCAD 2027; DXF R12 lưu bằng XDATA. Độ trong suốt mới được lưu, chưa vẽ mờ.
  - Khung nhìn đa giác, góc xoay và layer đóng băng được ghi vào DXF R2018 theo cách của AutoCAD (đường bao cắt mã 340, VIEWTWIST mã 51, layer đóng băng mã 331) và đọc lại được từ file AutoCAD; đã kiểm tra qua ezdxf và chuyển DWG ↔ DXF bằng ODA.
  - Kiểu đường trong khung nhìn tính theo mm giấy (như PSLTSCALE = 1).
- **Sửa trong khung nhìn**: **nhấp đúp vào trong khung nhìn** (hoặc `MS`) để vẽ và sửa mô hình ngay trên layout.
  - Khung nhìn đang sửa có viền xanh. Mọi lệnh vẽ, sửa, bắt điểm, ghi kích thước đều làm việc theo toạ độ mô hình.
  - Lăn chuột hoặc kéo nút giữa sẽ đổi vùng nhìn và tỉ lệ của khung nhìn; `ZOOM E` làm vừa bản vẽ vào khung.
  - Bật **Khoá tỉ lệ** trong bảng thuộc tính thì thu phóng chỉ phóng to tờ giấy, giữ nguyên tỉ lệ đã chọn.
  - Nhấp đúp sang khung nhìn khác để chuyển; nhấp đúp ra ngoài hoặc gõ `PS` để về giấy.
  - `MSM` (`MSPACEMODEL`) mở vùng của khung nhìn trong tab Model. `MS` / `PS` là `MSPACE` / `PSPACE`.
- **Khung bản vẽ & khung tên** `TITLEBLOCK (TB)`:
  - Khung vẽ nét đậm, lề trái 25 mm để đóng tập, các lề khác 10 mm (chỉnh được), có dấu tâm.
  - Khung tên 180×50 mm ở góc dưới phải, hai mẫu:
    - *Cơ khí*: thiết kế, vẽ, kiểm tra, duyệt, tên bản vẽ, vật liệu, số lượng, khối lượng, tỉ lệ, tờ, số bản vẽ, đơn vị.
    - *Xây dựng / Điện*: chủ trì, chủ đầu tư, công trình, hạng mục, ký hiệu bản vẽ…
  - Ô **Tỉ lệ** và **Tờ** để trống thì tự điền theo các khung nhìn và thứ tự layout.
- **In / xuất từ layout** đúng khổ giấy: SVG 420×297 mm cho A3, in/PDF không lề theo khổ của layout (hộp thoại in: xem `PLOT` ở mục *Tệp tin*).
  - **In hàng loạt** `PUBLISH (BATCHPLOT, INLOAT)` hoặc nút *In loạt PDF*: chọn các layout (và Model) trong hộp thoại, ghi **một file PDF nhiều trang** hoặc **mỗi layout một file**. Mỗi trang đúng khổ giấy của layout (A4 đứng, A3, A1… trộn lẫn được), nét vector. Bản desktop ghi thẳng file PDF; bản web mở hộp thoại in (chọn *Lưu dưới dạng PDF*).
  - Viền khung nhìn không in; màu trắng (ACI 7) hiện và in thành màu đen trên giấy.

### Đo & truy vấn
`DIST (DI)` · `AREA (AA)` theo điểm hoặc đối tượng · `ID` · `LIST (LI)` · bảng thuộc tính hiện chiều dài, góc, diện tích, chu vi… và **sửa trực tiếp số liệu** (ví dụ gõ chiều dài chính xác cho đoạn thẳng)

### Layer & thuộc tính
Quản lý layer đầy đủ: bật/tắt, đóng băng, khoá, in/không in, màu ACI 255 màu, kiểu đường (CONTINUOUS, DASHED, HIDDEN, CENTER, PHANTOM, DASHDOT, DOT, DIVIDE, BORDER), bề dày nét theo chuẩn. Màu/kiểu đường/bề dày ByLayer hoặc riêng từng đối tượng, `LTSCALE`.

**Bộ layer mẫu theo chuyên ngành** (`TEMPLATE` hoặc menu Công cụ):
- **Cơ khí (ISO 128)**: OUTLINE 0.5, THIN, HIDDEN, CENTER, PHANTOM, DIM, HATCH, TEXT, TITLE
- **Xây dựng (AIA)**: A-GRID, A-WALL, S-COLS, S-BEAM, A-DOOR, A-GLAZ, A-FURN, A-HATC, A-DIMS, A-ANNO (kích thước dạng gạch chéo)
- **Điện (IEC 60617)**: E-POWR, E-LITE, E-CABL, E-GRND, E-CTRL, E-SYMB, E-PANL, E-ANNO, E-DIMS

### Hỗ trợ vẽ chính xác
- **OSNAP (F3)**: điểm cuối, trung điểm, tâm, góc phần tư, giao điểm, vuông góc, tiếp tuyến, gần nhất, nút, điểm chèn. Giữ **Shift** để tạm đảo trạng thái OSNAP.
- **ORTHO (F8)**, **POLAR (F10)** bước 5°–90°, **SNAP (F9)** lưới, **GRID (F7)** tự thích ứng theo mức zoom, **DYN (F12)** hiển thị khoảng cách/góc tại con trỏ.
- **Nhập toạ độ**: `x,y` tuyệt đối · `@dx,dy` tương đối · `@d<góc` cực tương đối · `d<góc` cực tuyệt đối · gõ **một số** = khoảng cách theo hướng con trỏ (kết hợp ORTHO/POLAR).

### Tệp tin
- **Mở DXF** R12 → R2018: LINE, CIRCLE, ARC, LWPOLYLINE, POLYLINE (có bulge), TEXT, MTEXT (bỏ mã định dạng), POINT, SOLID/TRACE/3DFACE, **ELLIPSE, SPLINE thành thực thể gốc** (cung elip, NURBS hữu tỉ, spline tuần hoàn, giữ điểm đi qua), LEADER, DIMENSION (tuyến tính, thẳng hàng, bán kính, đường kính, góc), **BLOCK/INSERT giữ nguyên khối** (tỉ lệ, xoay, MINSERT, lồng nhau, đối xứng), **HATCH** (biên đa tuyến, đoạn, cung, elip, spline; mẫu, tỉ lệ, góc), xử lý OCS lật gương (extrusion Z=-1), bảng mã tiếng Việt (ANSI_1258) và `\U+XXXX`. Đối tượng chưa hỗ trợ được liệt kê trên dòng lệnh.
  - File từ 2 MB được **đọc ở luồng nền**: cửa sổ vẫn phản hồi, hộp tiến độ (đọc file → chuyển đối tượng → nạp vào bản vẽ → dựng chỉ mục) có nút **Huỷ**; bản vẽ đang mở giữ nguyên cho tới khi file mới nạp xong. Thử với DXF 41 MB (300.000 đối tượng): khoảng treo dài nhất của giao diện giảm từ ~3,5 s xuống ~1,5 s.
- **Lưu DXF R2018 (AC1032) — mặc định**: handle + liên kết chủ sở hữu, bảng BLOCK_RECORD, mục OBJECTS (từ điển, đối tượng LAYOUT), **mọi layout** (mỗi layout một khối `*Paper_Space…`, đúng tên, khổ giấy, thứ tự tab), VIEWPORT gốc (tâm/chiều cao nhìn, khoá tỉ lệ), LWPOLYLINE, **HATCH gốc** (biên có cung, mẫu ANSI/ISO, tỉ lệ, góc), **ELLIPSE/SPLINE gốc** (spline kín ghi dạng kẹp hai đầu; điểm đi qua giữ trong XDATA), MTEXT nhiều dòng, **TOLERANCE** (GD&T), DIMENSION có chữ dung sai theo cú pháp AutoCAD, **bề dày nét** (370) và **màu RGB** (420) của layer và đối tượng, chữ Unicode UTF-8. File được kiểm tra bằng thư viện ezdxf (audit 0 lỗi).
- **Mở & lưu DWG bằng mã riêng** (cả bản cài đặt lẫn trình duyệt, không cần phần mềm ngoài):
  - **Đọc** DWG R13/R14, 2000, 2004, 2010, 2013, 2018 (AC1012…AC1032): layer, kiểu đường, kiểu chữ, kiểu kích thước, khối (kể cả khối động, thuộc tính), mọi layout và khung nhìn, LINE/ARC/CIRCLE/ELLIPSE/SPLINE/LWPOLYLINE/POLYLINE, TEXT/MTEXT, DIMENSION (7 loại), HATCH, REGION, TOLERANCE, màu RGB, bề dày nét, XDATA. Đọc ở luồng nền như DXF. Kết quả được so với bản DXF do ODA chuyển từ cùng file: khớp hoàn toàn (R14 không lưu bề dày nét).
  - **Bộ đọc DWG viết bằng Rust** (WebAssembly); bộ đọc JS cũ nằm trong `backup/` và chỉ dùng để kiểm thử so khớp (hai bộ đọc cho kết quả giống hệt nhau). Bản vẽ 158.000 đối tượng (DWG 2018, 19 MB) mở trong khoảng 5 s (trước đây không mở được, sửa giải nén xong vẫn mất gần 50 s): bộ đọc nhanh hơn, spline/ellipse đưa lên GPU theo sai số khung nhìn (không còn hàng chục triệu đỉnh khi khối chứa spline được chèn hàng trăm lần), bung khối sao chép đối tượng nhanh hơn.
  - **Đọc DWG 2007** (AC1021: vỏ Reed-Solomon xen kẽ, nén riêng của đời 2007) cũng bằng mã riêng. Nếu mã riêng gặp file lỗi, bản cài đặt tự thử lại bằng ODA.
  - **Ghi** DWG 2000 (AC1015), **2004** (AC1018), **2010** (AC1024), **2013** (AC1027) và **2018** (AC1032) bằng **bộ ghi viết bằng Rust** (bộ ghi JS cũ trong `backup/` cho kết quả giống hệt từng byte, chỉ dùng để kiểm thử). 2004+: vỏ chia trang, nén LZ, đầu trang mã hoá, có tổng kiểm; 2010+: chữ UTF-16 ở luồng chữ riêng, handle ở luồng riêng. Đã kiểm: ODA File Converter đọc lại các file thật (tới 1,6 MB) không cần sửa chữa và ra đúng nội dung bản gốc; từng đối tượng được so bit với file ODA ghi; AutoCAD 2027 mở file ghi ra, lệnh AUDIT báo 0 lỗi.
  - **REGION** được ghi lại đúng là REGION: DWG 2000 (ACIS 400 dạng SAT), 2004/2010 (SAB "ACIS BinaryFile"), 2013/2018 (SAB trong mục `AcDb:AcDsPrototype_1b`), DXF 2018 (mục ACDSDATA). AutoCAD đọc ra đúng diện tích (vùng có lỗ, cạnh cung, cạnh spline).
  - Mở DWG đời nào thì Lưu (Ctrl+S) giữ đời đó; R13/R14 được lưu lại thành DWG 2000, DWG 2007 thành DWG 2004 (mọi AutoCAD từ 2004 đều mở được).
- **ODA File Converter (dự phòng, bản cài đặt)**: để đọc file DWG mà mã riêng không đọc được.
  - CADIQQ **không đóng gói sẵn** ODA (điều khoản của ODA không cho phép phân phối lại). Lần đầu chạy, hoặc khi mở DWG mà máy chưa có ODA, hộp thoại **Hỗ trợ DWG** (lệnh `DWGSETUP`, menu Công cụ) cho phép: *Tải & cài ODA* (Windows: tải bộ cài từ opendesign.com rồi mở trình cài, người dùng tự đồng ý điều khoản; macOS/Linux: mở trang tải), *Kiểm tra lại*, *Chỉ đường dẫn…* tới `ODAFileConverter`.
  - Vị trí tự tìm: Windows `C:\Program Files\ODA\ODAFileConverter*\`, macOS `/Applications/ODAFileConverter.app`, Linux `/usr/bin`, `/usr/local/bin`, `/opt/ODAFileConverter*`.
- **Lưu thành** (Ctrl+Shift+S) hỏi định dạng: DXF R2018 (khuyên dùng), DXF R12, DWG 2018/2004/2000 (ghi trực tiếp) hoặc DWG 2013/2010 (qua ODA, bản cài đặt); R12 dành cho phần mềm/máy CNC cũ. Lệnh Lưu (Ctrl+S) giữ định dạng đã chọn; file mở từ DXF R12 được lưu lại R12.
- **Lưu DXF R12 (AC1009)** — định dạng mọi phần mềm CAD đều đọc được (AutoCAD, BricsCAD, ZWCAD, GstarCAD, LibreCAD, DraftSight, QCAD); kích thước được ghi thành DIMENSION + khối `*Dn`; khối được ghi thành BLOCK + INSERT; layout được ghi thành không gian giấy R12 (đối tượng `67=1`, thực thể VIEWPORT với XDATA `MVIEW` của AutoCAD, `$PLIMMAX` = khổ giấy). Khi mở, CADIQQ đọc không gian giấy R12 và R2000+ (kể cả các khối `*Paper_Space0…`) thành layout và tự nhận khổ giấy. R12 không có thực thể HATCH nên mặt cắt được ghi như AutoCAD R12 (khối vô danh `*X` chứa đường mẫu/miền tô), kèm dữ liệu mở rộng XDATA `CADIQQ` để khi mở lại bằng CADIQQ vẫn là mặt cắt sửa được. Tương tự, elip/spline (R12 chưa có) được ghi thành POLYLINE xấp xỉ kèm XDATA để CADIQQ khôi phục đúng đường cong.
- **Xuất SVG** `EXPORT` (đúng tỉ lệ mm), **PNG** `PNGOUT` 3000 px.
- **In** `PLOT (PRINT)`, Ctrl+P hoặc nút máy in: hộp thoại in kiểu AutoCAD — chọn **máy in** (danh sách máy in của Windows, máy in mặc định, hoặc *Lưu ra file PDF*), số bản, khổ giấy A0–A4, hướng giấy, **vùng in** (Model: màn hình hiện tại / toàn bộ bản vẽ / cửa sổ chọn bằng 2 góc; layout: cả tờ giấy), **tỉ lệ** (vừa khổ giấy hoặc 1:50, 1:100…), **in đen trắng**. Hộp thoại báo trước kích thước hình in và tỉ lệ. Nút *Hộp thoại Windows…* mở hộp thoại in của hệ điều hành. Thiết lập được nhớ trong phiên làm việc. Chỉ đối tượng trong vùng in được gửi đi nên in nhanh cả với bản vẽ lớn. In nhiều layout một lần: `PUBLISH` ở mục Layout.
- `NEW` (Ctrl+N), `OPEN` (Ctrl+O), `SAVE` (Ctrl+S), `SAVEAS` (Ctrl+Shift+S). Kéo-thả file DXF, DWG (bản cài: cả `.pat`) vào cửa sổ, danh sách file gần đây (menu Tệp), **tự lưu** sau mỗi thay đổi (bản vẽ dưới 200.000 đối tượng) và khôi phục khi mở lại. `RECOVER`: khôi phục bản tự lưu bất cứ lúc nào (khi phần mềm vừa bị dừng đột ngột, bản tự lưu không tự nạp mà chờ lệnh này).
- **Lưu an toàn** (bản cài đặt): ghi ra file tạm cạnh file đích, đẩy xuống đĩa rồi mới thay file cũ — mất điện hay lỗi giữa chừng thì file gốc vẫn nguyên. Bản trước khi lưu được giữ thành `.bak` (`Ban-ve.dwg` → `Ban-ve.bak`, `Ban-ve.dxf` → `Ban-ve.dxf.bak`). DWG ghi bằng mã riêng được đọc lại và đối chiếu (số đối tượng theo loại ở từng không gian, layer, khối, toạ độ) trước khi thay file; lệch thì không lưu. Lưu đè lên file có đối tượng chưa hỗ trợ (bị bỏ qua khi mở) sẽ hỏi trước. Tự lưu ghi ra thư mục dữ liệu của ứng dụng, mỗi bản vẽ một file (giữ 10 file gần nhất). Bản vẽ từ 3.000 đối tượng (kể cả trong khối) được ghi và kiểm tra ở luồng nền (`js/saveworker.js`), giao diện không đứng khi lưu.
- **Thuộc tính "mồ côi"**: ATTRIB trên tham chiếu khối mà định nghĩa khối không có ATTDEF tương ứng (khối đã định nghĩa lại…) vẫn được hiển thị và ghi lại như AutoCAD (`xatts`, toạ độ khối).

### Hoàn tác
`UNDO (U)` / Ctrl+Z · `REDO` / Ctrl+Y — tối đa 200 bước. Mỗi bước chỉ ghi **phần thay đổi** (đối tượng được thêm/xoá/sửa, thứ tự, khối, layout, layer, kiểu kích thước) thay vì chụp cả bản vẽ: với bản vẽ 300.000 đối tượng, 31 bước hoàn tác tốn ~8 KB (cách cũ ~40 MB **mỗi bước**). Hoàn tác đi xuyên qua phiên sửa khối (BEDIT/REFEDIT) và đổi không gian Model/Layout. Bản vẽ lớn: đối tượng đổi được lấy từ nhật ký của chỉ mục không gian, định nghĩa khối chỉ băm lại khi có thao tác sửa khối, mặt cắt liên kết được theo dõi theo tập riêng — nên chốt một bước không phải duyệt cả bản vẽ.

### Giao diện bản cài (desktop)
- **Thanh menu trên cùng** (Windows/Linux): Tệp, Chỉnh sửa, Vẽ, Khối, Hiệu chỉnh, Kích thước, Layout, Dung sai, Công cụ, Hiển thị, Trợ giúp — bấm để mở menu, hoặc nhấn **Alt**. Giữa thanh là tên bản vẽ; bên phải có nút **♥ Ủng hộ** (`DONATE`, mã QR ủng hộ tác giả) và **⟳ Cập nhật** (xem *Tự cập nhật* ở mục 1). macOS dùng thanh menu của hệ thống.
- Các lệnh hệ thống: `HELP` (F1, danh sách lệnh), `PROPERTIES` (bảng thuộc tính), `LAYER` (quản lý layer), `SELECTALL` (Ctrl+A), `ZOOM` (Extents / Window / Previous…), `PAN`, `REGEN`, `WEBGL` (vẽ GPU, xem mục 5).

### Song ngữ Việt / Anh
- Nút **VI | EN** ở góc phải thanh tab, lệnh `LANGUAGE` (`LANG`, `NGONNGU`), hoặc menu **Trợ giúp → Ngôn ngữ / Language** trong bản cài đặt. Đổi ngay không cần khởi động lại; lựa chọn được ghi nhớ.
- Dịch toàn bộ giao diện: ribbon, chú thích nút, bảng thuộc tính, hộp thoại, lời nhắc và thông báo dòng lệnh, nhãn bắt điểm trên màn vẽ, tên ký hiệu trong thư viện, menu, nút cập nhật và hộp thoại hệ thống của bản cài.
- Tên lệnh và từ khoá tuỳ chọn vẫn theo AutoCAD (LINE, [Undo], ...), nên dùng được như nhau ở cả hai ngôn ngữ.
- Nội dung bản vẽ (chữ, tên layer, tên layout, nhãn khung tên TCVN) không bị dịch.

### Phím tắt
Enter / Space = xác nhận hoặc lặp lệnh trước · Esc = huỷ / bỏ chọn · nhấp phải = Enter · Ctrl+Z/Y · Ctrl+C/V · Ctrl+A · Ctrl+S / Ctrl+Shift+S · Ctrl+O · Ctrl+N · Ctrl+P · Ctrl+H (HATCH) · F1 danh sách lệnh · F3/F7/F8/F9/F10/F12 bật/tắt OSNAP/GRID/ORTHO/SNAP/POLAR/DYN · Alt mở thanh menu (bản cài) · Delete · ↑↓ lịch sử lệnh · Tab chọn gợi ý lệnh · F2 mở rộng lịch sử.
Chuột: lăn = zoom tại con trỏ · giữ nút giữa = pan · nhấp đúp nút giữa = Zoom Extents · kéo trái→phải = cửa sổ chọn (xanh dương), phải→trái = cắt ngang (xanh lá) · Shift+nhấp = bỏ chọn · nhấp đúp đối tượng = mở thuộc tính.

---

## 4. Giới hạn hiện tại & lộ trình

| Hạng mục | Trạng thái | Hướng phát triển |
|---|---|---|
| DWG | Đọc R13–2018 và ghi DWG 2000/2004/2010/2013/2018 bằng mã riêng (Rust); file ghi ra đã kiểm bằng ODA và AutoCAD 2027 (AUDIT); khi ghi, tên khối vô danh được giữ nguyên (`*U12`…); DWG 2018 chưa ghi vật liệu / kiểu hiển thị (AutoCAD tự tạo khi mở) | Ghi DWG 2007 |
| Khối | BEDIT/REFEDIT, WBLOCK (DXF/DWG), thuộc tính (dời riêng, ATTDISP, trích xuất CSV/bảng), khối động (hiển thị, lật, kéo giãn, xoay, mảng, grip động); XY, cực, bảng tra, BATTMAN/ATTSYNC, thuộc tính nhiều dòng; đọc khối động gốc AutoCAD từ DXF (các loại tham số đã hỗ trợ). Khi ghi, tham số động chỉ CADIQQ hiểu — AutoCAD thấy hình thể hiện `*U` chứ không sửa được tham số; DWG của AutoCAD mới đọc hình thể hiện (chưa giải mã tham số/hành động trong DWG); khối có Scale/Point/ràng buộc hoặc nhiều tham số cùng loại giữ `*U` | Đọc tham số khối động từ DWG; ghi đồ thị ACAD_ENHANCEDBLOCK để AutoCAD sửa được tham số; nhiều tham số cùng loại, Scale/Move theo điểm |
| HATCH | Liên kết gốc AutoCAD (71/97/330 + reactor) trong DXF R2018/DWG, GRADIENT hai màu/một màu, mẫu .pat; DXF R12 không lưu liên kết; mới kiểm bằng ezdxf và ODA, chưa mở thử trên AutoCAD thật; biên nằm trong khối (INSERT) vẫn tô được nhưng không liên kết; | Liên kết với biên là khối/đối tượng trong khối, HATCHEDIT đổi đường bao, tách mặt cắt nhiều vùng thành nhiều mặt cắt |
| Layout | DXF R12 chỉ lưu 1 layout (R2018 lưu tất cả); thao tác của lệnh đang chạy không bị giới hạn trong khung; ghi đè độ trong suốt layer theo khung nhìn chưa vẽ mờ | Vẽ độ trong suốt; chọn khung theo màn hình khi khung nhìn xoay |
| Elip, spline | Thực thể gốc; R12 ghi đa tuyến xấp xỉ; OFFSET cho ra spline xấp xỉ (sai số rất nhỏ); FILLET/CHAMFER/JOIN chưa áp dụng cho elip/spline | FILLET với elip/spline, chỉnh tiếp tuyến đầu/cuối khi dựng spline (SPLINEDIT) |
| Lưu DXF/DWG | DXF R2018 và R12, DWG 2000/2004/2010/2013/2018 (mã riêng); chưa thử mở trên AutoCAD thật (đã kiểm bằng ezdxf và ODA) | Ghi DIMSTYLE/STYLE theo bản vẽ, nhóm (GROUP) |
| Thư viện ký hiệu | ~350 ký hiệu IEC 60617 / ISO / kiến trúc / cấp thoát nước; ổ lăn mới có ổ bi đỡ; ký hiệu vẽ theo cách đơn giản hoá; chưa có tham chiếu chéo cuộn dây ↔ tiếp điểm, đánh số dây tự động | Bảng tham chiếu chéo tiếp điểm (cross-reference), đánh số dây/cầu đấu tự động; ổ đũa, ổ côn (ISO 355), then, vòng chặn, chốt; ký hiệu thuỷ lực/khí nén (ISO 1219); nhập thư viện từ file DXF |
| Cơ khí chính xác | Dung sai kích thước, ISO 286 đến 3150 mm (a…zc), chuỗi kích thước 1 chiều (cực đại–cực tiểu, RSS), GD&T, ký hiệu nhám (khối); bảng ISO 286 chưa có miền j/J (trục j5–j8, lỗ J6–J8 — chỉ có js/JS); chuỗi kích thước chưa tính dung sai hình học và chuỗi góc/2D | Chuỗi kích thước có dung sai hình học (vị trí, độ đảo) và mô phỏng Monte Carlo; dung sai chung ISO 2768 |
| Phân phối | Bộ cài Windows chưa ký số (SmartScreen cảnh báo); tự cập nhật chỉ có trên bản cài Windows (macOS/Linux và bản portable tải tay) | Ký số bộ cài; chạy thử bản macOS/Linux trên máy thật (hiện chỉ đóng gói tự động trên GitHub Actions); tự cập nhật cho macOS/Linux; ghi chú phát hành hiện trong ứng dụng |
| Hiệu năng | R-tree + WebGL: thử tới 500.000 đối tượng; GPU vẽ nét (kể cả có bề dày), chữ, mặt cắt và kích thước, nhưng chỉ trong Model — layout/khung nhìn và lúc sửa khối (BEDIT/REFEDIT) vẫn vẽ Canvas2D; mặt cắt gradient và mẫu quá dày vẫn vẽ Canvas2D; mẫu mặt cắt rất dày sát ngưỡng tô mờ hơi đậm hơn Canvas2D (nét GPU không hoà màu điểm ảnh lẻ); lệnh sửa rất nhiều đối tượng cùng lúc (100.000 trên bản vẽ 300.000) vẫn mất ~0,7–1 s vì phải ghi hoàn tác và dựng lại bộ đệm GPU; thay đổi không qua lệnh/chọn/biến đổi (hiếm) được chỉ mục tìm ra sau vài trăm mili giây; DXF lớn đọc ở luồng nền nhưng DWG vẫn chờ ODA chuyển đổi | Cập nhật bộ đệm GPU từng phần khi sửa nhiều đối tượng |

## 5. Hiệu năng

- Bản vẽ được vẽ một lần vào ảnh đệm; di chuột chỉ vẽ lại con trỏ, nét bắt điểm và hình xem trước.
- Khi kéo (pan) hoặc lăn chuột (zoom), ảnh đệm được dịch/phóng ngay; dừng tay 0,15 giây thì vẽ lại sắc nét.
- Nét mảnh cùng màu/kiểu được gộp thành một lần vẽ theo điểm ảnh màn hình; khối (block) lồng nhau được bung một lần và lưu sẵn khung bao.
- Canvas chính dùng chế độ độ trễ thấp (desynchronized): hình đưa thẳng lên màn hình nên dấu cộng bám sát chuột hơn.
- Bắt điểm trên giấy (layout) bắt được cả hình mô hình hiện trong khung nhìn; vùng dày nét chọn 60 nét gần con trỏ nhất.
- **Chỉ mục không gian (R-tree)** cho danh sách từ 400 đối tượng: chọn bằng nhấp/khung, bắt điểm, TRIM, STRETCH, HATCH và việc vẽ chỉ xét đối tượng nằm trong vùng cần xét. Chỉ mục tự đồng bộ sau mỗi thay đổi (kể cả UNDO/REDO, đổi không gian): đối tượng nào dữ liệu không đổi thì không tính lại khung bao. Từ 20.000 đối tượng, chỉ mục **đồng bộ theo đối tượng thay đổi**: thành phần/thứ tự so bằng địa chỉ, nội dung chỉ xét đối tượng được báo (đang chọn, vừa nhấp vào, vừa biến đổi, mặt cắt liên kết vừa cập nhật); phần còn lại được **rà soát nền** theo lát nhỏ lúc rảnh — thay đổi không được báo vẫn được tìm ra (vẽ lại tự động), và trước khi chốt một bước hoàn tác chỉ mục luôn rà đủ nên hoàn tác không bao giờ bỏ sót.
- **Vẽ GPU (WebGL)** — lệnh `WEBGL` (`GPU`): *Tự động* (mặc định: dùng khi khung nhìn mô hình chứa từ 20.000 đối tượng), *Bật*, *Tắt*. Đoạn, tròn, cung, đa tuyến, elip, spline, **chữ** (TEXT, thuộc tính), **mặt cắt** (đặc và theo mẫu, có lỗ, có cung), **kích thước** và dung sai hình học, cùng khối chỉ gồm các loại đó được chia nhỏ một lần, nạp lên GPU theo màu/dạng đường/bề dày; mỗi khung hình chỉ đổi ma trận. Khi bật **LWT**, nét có bề dày vẫn vẽ trên GPU (instancing, đầu nét vuông) — card đồ hoạ không hỗ trợ thì tự về Canvas2D. Chữ vẽ từ bảng ký tự SDF (có dấu tiếng Việt, xoay, nhiều dòng, hệ số rộng) nên phóng to vẫn sắc; lệch so với Canvas2D dưới 1 điểm ảnh. Sửa ít đối tượng thì chỉ tắt phần cũ trên GPU (bản mới vẽ bằng Canvas2D); sửa nhiều, đổi layer hoặc phóng to quá 4 lần thì dựng lại. Mặt cắt: vùng chia tam giác theo quy tắc chẵn–lẻ, đường mẫu cắt sẵn theo vùng; khi thu nhỏ tới mức mẫu dày hơn 2 điểm ảnh thì tô mờ như Canvas2D — quyết định ngay trong bộ tô nên thu phóng không phải dựng lại; thứ tự chồng giữa các mặt cắt giữ đúng thứ tự bản vẽ (bộ đệm độ sâu). Mặt cắt gradient, mẫu quá dày (trên 200.000 đoạn) hoặc chữ kích thước có ký tự ngoài bảng thì vẫn vẽ Canvas2D. Khi vẽ nền nhanh (dưới 25 ms), kéo/lăn chuột vẽ thật luôn thay vì phóng ảnh đệm.
- Số đo trên máy phát triển (Chromium, 300.000 đoạn/tròn/cung/đa tuyến):

  | Thao tác | Trước | Sau |
  |---|---|---|
  | Vẽ lại toàn bản vẽ (xem toàn bộ) | ~510 ms | ~24 ms (GPU) |
  | Vẽ lại khi phóng to một vùng | ~82 ms | ~0,5 ms |
  | Nhấp chọn một đối tượng | ~97 ms | ~0,01 ms |
  | Tìm điểm bắt (OSNAP) | ~92 ms | ~0,02 ms |
  | Đồng bộ chỉ mục sau một lệnh sửa | ~470 ms | ~5 ms |
  | Cả lệnh MOVE một đối tượng | ~520 ms | ~20–30 ms |
  | UNDO / REDO một bước nhỏ | ~180–320 ms | ~15–25 ms |
  | Lệnh đầu tiên sau khi mở bản vẽ | ~400 ms | ~30–55 ms |
  | UNDO một lệnh ERASE 10.000 đối tượng | ~2,7 s | ~0,1 s |
  | Chốt hoàn tác khi bản vẽ có 500 khối × 100 đối tượng | ~42 ms | ~0,6 ms |

  Với 500.000 đối tượng, vẽ lại bằng GPU còn ~5 ms; lần dựng bộ đệm GPU đầu tiên ~0,7 s. Bản vẽ 160.000 đối tượng có 60.000 chữ, bật LWT: ~1 ms/khung hình bằng GPU so với ~1.000 ms bằng Canvas2D.
- **Hoàn tác theo phần thay đổi** và **đọc DXF ở luồng nền**: xem mục *Hoàn tác* và *Tệp tin* ở phần 3. Sau khi mở bản vẽ lớn, dữ liệu nền cho hoàn tác và chỉ mục không gian được dựng dần lúc rảnh để lệnh đầu tiên không phải chờ.
- Đo: `node tools/bench.js` (bản vẽ thử ~42.000 đối tượng) hoặc `node tools/bench.js --file ban-ve.dwg [--view x1,y1,x2,y2 | --view layout:Tên]`.

