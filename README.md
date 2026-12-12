# CADIQQ 2D — Phần mềm thiết kế hỗ trợ máy tính 2D

Phần mềm CAD 2D cho **cơ khí chính xác, xây dựng, điện**. Đọc/ghi **DXF** (tương thích AutoCAD), có **dòng lệnh kiểu AutoCAD**, chạy trên **Windows, macOS, Linux** (Electron) hoặc ngay trong trình duyệt.

---

## 1. Cài đặt & chạy

| Việc cần làm | Lệnh |
|---|---|
| Cài thư viện (một lần) | `npm install` |
| Chạy bản desktop | `npm start` |
| Chạy trong trình duyệt (không cần Electron) | `node tools/serve.js` rồi mở http://localhost:5180 |
| Kiểm thử lõi (550 phép thử) | `npm test` |
| Kiểm thử mở/lưu DWG (bộ chuyển đổi giả lập) | `npm run smoke:dwg` |
| Kiểm tra bản desktop khởi động | `npm run smoke` |
| Đóng gói Windows (.exe cài đặt + bản portable) | `npm run dist:win` |
| Đóng gói macOS (.dmg, .zip) — chạy trên máy Mac | `npm run dist:mac` |
| Đóng gói Linux (.AppImage, .deb) — chạy trên Linux | `npm run dist:linux` |

Bộ cài nằm trong thư mục `dist/`. Workflow `.github/workflows/build.yml` tự đóng gói cả 3 hệ điều hành trên GitHub Actions khi gắn tag `v*`.
Bộ cài đăng ký `.dxf` và `.dwg` với Windows (ProgID `CADIQQ.DXF` / `CADIQQ.DWG`, mục "Mở bằng", và trang **Cài đặt → Ứng dụng mặc định → CADIQQ 2D**). Trên máy chưa có phần mềm CAD khác, nhấp đúp file sẽ mở bằng CADIQQ ngay. Nếu máy đã có AutoCAD/DWG TrueView…, Windows không cho bộ cài tự giành quyền: lần đầu chạy CADIQQ sẽ hiện hộp thoại (lệnh `FILEASSOC`, menu Công cụ) với nút mở thẳng trang Ứng dụng mặc định, hoặc nhấp phải file → Open with → CADIQQ 2D → Always.

Bộ cài cài cho **mọi người dùng** vào `C:\Program Files\CADIQQ 2D` nên tự hiện hộp hỏi quyền (UAC) — bấm **Yes**, không cần nhấp phải chọn "Run as administrator". Phần mềm sau khi cài chạy với quyền thường. Bản portable (`CADIQQ 2D 1.0.0.exe`) chạy ngay không cần cài và không cần quyền quản trị.

**Bộ cài không chạy?** Bộ cài chưa được ký số, nên khi chép qua mạng/USB/Zalo, Windows SmartScreen có thể hiện "Windows protected your PC": bấm **More info → Run anyway**. Nếu CADIQQ đang mở, hãy đóng trước khi cài bản mới. Muốn hết cảnh báo hẳn cần mua chứng thư ký mã (code signing certificate) và cấu hình `win.certificateFile` trong `package.json`.

> Lưu ý: với Node.js ≥ 26, `npm install` có thể chặn script tải Electron. Nếu `npx electron --version` báo lỗi, chạy `npm install-scripts approve electron` rồi `npm rebuild electron`.

---

## 2. Kiến trúc

```
index.html            Khung giao diện (ribbon, vùng vẽ, bảng thuộc tính, dòng lệnh, thanh trạng thái)
css/style.css         Giao diện tối kiểu phần mềm CAD
js/geom.js            Hình học 2D: vector, giao điểm đường/tròn, cung 3 điểm, bulge, diện tích
js/entities.js        Đối tượng: line, circle, arc, pline (có cung), text, point, solid, dim
js/curves.js          Elip & spline gốc (NURBS hữu tỉ): toán đường cong, dựng spline qua điểm, cắt/nối/offset
js/rtree.js           Chỉ mục không gian R-tree: chọn, bắt điểm, vẽ chỉ xét đối tượng trong vùng; tự đồng bộ khi bản vẽ đổi
js/gl.js              Lớp vẽ GPU (WebGL) cho bản vẽ rất lớn: nét đơn giản nằm sẵn trên GPU, nét đứt tính trong bộ tô
                      → bao, chọn, bắt điểm, grip, biến đổi affine, phá vỡ, hình học kích thước
                      → bảng màu ACI 256 màu, kiểu đường (acadiso), bề dày nét
js/hatch.js           Mặt cắt: 14 mẫu (acadiso.pat) + mẫu .pat nạp thêm, tô đặc, gradient, dò đường bao kín quanh điểm, đảo, mặt cắt liên kết
js/blocks.js          Khối: định nghĩa, tham chiếu (lồng nhau, tỉ lệ âm/đối xứng), khối động, thư viện ký hiệu cơ bản
js/symbols.js         Thư viện ký hiệu mở rộng (~280): điện IEC 60617 (dân dụng + công nghiệp), bulông/đai ốc/vòng đệm/vít & ổ lăn ISO, cửa/cột kiến trúc
js/layout.js          Layout: khổ giấy ISO 216, khung nhìn tỉ lệ, khung bản vẽ & khung tên
js/tolerance.js       Dung sai: bảng ISO 286 (IT1–IT18, sai lệch cơ bản), dung sai kích thước, khung GD&T
js/doc.js             Bản vẽ: layer, đối tượng, hoàn tác/làm lại (200 bước), bộ layer mẫu theo ngành
js/dxf.js             Đọc DXF R12→R2018 / ghi DXF R12 (AC1009)
js/dxf2018.js         Ghi DXF R2018 (AC1032)
js/i18n.js            Song ngữ: dịch tự động mọi chữ hiển thị (DOM, lời nhắc, canvas)
js/lang-en.js         Từ điển tiếng Anh (khoá = câu tiếng Việt, "{}" = giá trị thay đổi)
js/view.js            Khung nhìn canvas: pan/zoom, lưới động, vẽ theo kiểu đường & bề dày, xuất SVG
js/snap.js            OSNAP (10 chế độ), ORTHO, POLAR
js/commands.js        Bộ máy lệnh dạng generator + 57 lệnh
js/ui.js              Ribbon, bảng thuộc tính, quản lý layer, hộp thoại
js/app.js             Bộ điều khiển: chuột, bàn phím, chọn đối tượng, tệp tin, tự lưu
electron/main.js      Cửa sổ desktop, menu gốc, hộp thoại mở/lưu, in, liên kết file .dxf
electron/preload.js   Cầu nối an toàn (contextIsolation + sandbox)
tests/run.js          Kiểm thử tự động lõi hình học / lệnh / DXF
```

**Nguyên tắc thiết kế**

- **Lõi không phụ thuộc giao diện**: `geom / entities / doc / dxf / commands` chạy được trong Node (dùng cho kiểm thử, có thể dùng cho xử lý hàng loạt phía máy chủ).
- **Lệnh = generator**: mỗi lệnh `yield` một yêu cầu nhập (điểm, khoảng cách, góc, chọn đối tượng, từ khoá, chữ). Bộ điều khiển trả về giá trị từ chuột hoặc bàn phím — giống cơ chế prompt của AutoCAD, dễ viết thêm lệnh mới.
- **Đối tượng là dữ liệu thuần (JSON)**: sao chép, hoàn tác, tự lưu đều đơn giản và an toàn.
- **Đơn vị**: mm (ISO), độ chính xác hiển thị chỉnh bằng `UNITS` (0–8 chữ số), tính toán số thực 64-bit.

---

## 3. Chức năng

### Vẽ
`LINE (L)` · `PLINE (PL)` đoạn + cung tiếp tuyến · `CIRCLE (C)` tâm-bán kính / đường kính / 2P / 3P · `ARC (A)` 3 điểm / đầu-tâm-cuối / góc / dây cung / đầu-cuối-góc, hướng, bán kính / Enter = cung tiếp nối · `RECTANG (REC)` kèm bo góc, nhập kích thước · `POLYGON (POL)` nội/ngoại tiếp · `ELLIPSE (EL)` elip gốc: hai đầu trục / Center, Arc = cung elip · `SPLINE (SPL)` đường cong trơn: Method Fit (đi qua điểm) / CV (đỉnh điều khiển), Close = spline kín · `POINT (PO)` · `TEXT (DT, T, MT)` nhiều dòng, căn lề 13 kiểu

### Hiệu chỉnh
`MOVE (M)` · `COPY (CO)` · `ROTATE (RO)` có Copy/Reference · `SCALE (SC)` có Copy/Reference · `MIRROR (MI)` · `STRETCH (S)` · `OFFSET (O)` khoảng cách / Through, hỗ trợ đa tuyến có cung, elip/spline (ra spline) · `TRIM (TR)` / `EXTEND (EX)` chế độ nhanh (cắt cả elip/spline, giao điểm tinh chỉnh lên đường cong thật) · `FILLET (F)` / `CHAMFER (CHA)` cho đoạn thẳng và cạnh đa tuyến (góc hình chữ nhật), tuỳ chọn Polyline (mọi góc) / Multiple · `ARRAY (AR)` chữ nhật / `ARRAYPOLAR` · `JOIN (J)` · `BREAK (BR)` · `EXPLODE (X)` · `ERASE (E)` · `MATCHPROP (MA)` · kéo **grip** trực tiếp

### Mặt cắt (HATCH)
`HATCH (H, BH)`: **nhấp điểm bên trong vùng kín** — phần mềm tự dò đường bao từ đoạn thẳng, cung, đường tròn, đa tuyến, cả cạnh nằm trong khối; tự nhận **đảo** (lỗ, chi tiết bên trong không bị tô). Tuỳ chọn `Select` (chọn đa tuyến kín/đường tròn), `Pattern`, `Scale` (gõ SC), `Angle`, `Associative` (gõ AS), `Undo`; nhấp nhiều vùng để gộp vào một mặt cắt.

**Mặt cắt liên kết** (mặc định bật, tắt/bật bằng tuỳ chọn `Associative`): mặt cắt nhớ các đối tượng biên và tự dò lại đường bao mỗi khi biên bị sửa — kéo đỉnh/grip, `MOVE`, `STRETCH`, `SCALE`, `ROTATE`, sửa trong bảng thuộc tính, dời hay đổi cỡ đảo bên trong. Dời cả biên lẫn mặt cắt thì vẫn liên kết; chỉ dời/sửa riêng mặt cắt, xoá biên hoặc biên bị hở thì mặt cắt giữ nguyên hình và bỏ liên kết (dòng lệnh báo). `COPY` cả biên lẫn mặt cắt: bản sao không liên kết. Bảng thuộc tính có mục *Liên kết* để bỏ liên kết. Liên kết được lưu trong DXF R2018 và DWG (XDATA `CADIQQ` tham chiếu handle của biên); DXF R12 không lưu liên kết.

**Tô chuyển màu** `GRADIENT (GD)`: cùng cách chọn vùng như HATCH; tuỳ chọn `Type` (LINEAR, CYLINDER, INVCYLINDER, SPHERICAL, INVSPHERICAL, HEMISPHERICAL, INVHEMISPHERICAL, CURVED, INVCURVED), `Color` (2 màu: `#rrggbb`, `R,G,B` hoặc số ACI), `Angle`, `Centered`. Bảng thuộc tính đổi qua lại *Mẫu mặt cắt ↔ Gradient*, chọn màu bằng bảng màu. Lưu DXF R2018/DWG bằng mã gradient chuẩn của AutoCAD (450–470) nên AutoCAD mở ra vẫn là gradient; xuất SVG/in dùng gradient vector.

**Mẫu .pat tuỳ chọn** `PATLOAD (NAPMAU)`: nạp một hay nhiều file `.pat` định dạng AutoCAD (vd. `acadiso.pat`, file mẫu của hãng gạch/đá) — hoặc kéo thả file `.pat` vào cửa sổ, hoặc nút *Nạp mẫu .pat…* trong bảng thuộc tính. Mẫu đã nạp được nhớ cho các lần mở sau (`PATLOAD` → `Clear` để xoá); mẫu gốc không bị ghi đè. Mặt cắt dùng mẫu nạp thêm **mang theo định nghĩa mẫu** trong bản vẽ, nên mở trên máy khác vẫn đúng hình. Khi mở DXF/DWG của AutoCAD có mẫu lạ, CADIQQ dựng lại mẫu từ các đường mẫu ghi trong HATCH.
Mẫu: `SOLID` (tô đặc), `ANSI31` kim loại chung, `ANSI32` thép, `ANSI33` đồng, `ANSI34` nhựa/cao su, `ANSI37` chì/cách điện, `ANSI38` nhôm, `NET`, `LINE`, `DOTS`, `BRICK` gạch xây, `EARTH` đất, `CROSS`, `AR-CONC` bê tông. Bảng thuộc tính sửa mẫu/tỉ lệ/góc và hiện diện tích, chu vi. Di chuyển/xoay/tỉ lệ/đối xứng giữ đúng mẫu; `EXPLODE` → đường thẳng / miền tô.

### Khối (BLOCK)
`BLOCK (B)` tạo khối từ đối tượng đã chọn (thay bằng tham chiếu) · `INSERT (I)` chèn với điểm, tỉ lệ, góc (gõ `?` để liệt kê) · `BLOCKLIB` thư viện có hình xem trước · `PURGE` xoá khối không dùng · `EXPLODE` bung một cấp.
Khối lồng nhau, đối tượng layer `0` lấy layer của tham chiếu, màu/kiểu đường **ByBlock**, bắt điểm và TRIM/EXTEND theo hình học bên trong khối.
**Thư viện ký hiệu có sẵn** (~290 ký hiệu; hộp `BLOCKLIB` có ô tìm kiếm theo tên/mô tả, ví dụ `M12`, `6205`, `cửa 900`, và lọc theo nhóm):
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
  - Bảng tính theo công thức của ISO 286-1 (IT1–IT18, đến 500 mm; sai lệch cơ bản c, d, e, f, g, h, js, k, m, n, p, r, s, t, u và chữ hoa tương ứng có số hiệu chỉnh Δ). Có phép thử so với các giá trị chuẩn.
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
- **Khung nhìn**:
  - `MVIEW (MV)` vẽ khung nhìn bằng 2 góc hoặc `Fit` (vừa vùng vẽ); tỉ lệ tự chọn từ dãy chuẩn 10:1 … 1:5000.
  - `VPSCALE (VS)` đặt tỉ lệ bất kỳ như 1:50, 1:7, 2:1. Ô *Tỉ lệ* trong bảng thuộc tính vừa chọn tỉ lệ chuẩn (có 1:15, 1:30, 1:40, 1:150, 1:300) vừa gõ tuỳ ý (1:30, 1/75, 3:1), Enter để áp dụng. Bảng còn chỉnh kích thước, tâm mô hình, có nút *Căn toàn bản vẽ*.
  - Đổi khổ giấy, lề hoặc kiểu khung tên: khung nhìn tự đi theo trang mới, giữ tỉ lệ và tâm hình.
  - Khung nhìn của layout mới phủ cả vùng vẽ, khuyết góc khung tên (hình chữ L, AutoCAD cũng hiện đúng). `VPFULL (KNRONG)` mở rộng khung nhìn của layout cũ theo cách này, giữ nguyên vị trí hình trên giấy.
  - Kéo grip góc để đổi khung, grip giữa để di chuyển.
  - Kiểu đường trong khung nhìn tính theo mm giấy (như PSLTSCALE = 1).
- **Sửa trong khung nhìn**: **nhấp đúp vào trong khung nhìn** (hoặc `MS`) để vẽ và sửa mô hình ngay trên layout.
  - Khung nhìn đang sửa có viền xanh. Mọi lệnh vẽ, sửa, bắt điểm, ghi kích thước đều làm việc theo toạ độ mô hình.
  - Lăn chuột hoặc kéo nút giữa sẽ đổi vùng nhìn và tỉ lệ của khung nhìn; `ZOOM E` làm vừa bản vẽ vào khung.
  - Bật **Khoá tỉ lệ** trong bảng thuộc tính thì thu phóng chỉ phóng to tờ giấy, giữ nguyên tỉ lệ đã chọn.
  - Nhấp đúp sang khung nhìn khác để chuyển; nhấp đúp ra ngoài hoặc gõ `PS` để về giấy.
  - `MSM` mở vùng của khung nhìn trong tab Model.
- **Khung bản vẽ & khung tên** `TITLEBLOCK (TB)`:
  - Khung vẽ nét đậm, lề trái 25 mm để đóng tập, các lề khác 10 mm (chỉnh được), có dấu tâm.
  - Khung tên 180×50 mm ở góc dưới phải, hai mẫu:
    - *Cơ khí*: thiết kế, vẽ, kiểm tra, duyệt, tên bản vẽ, vật liệu, số lượng, khối lượng, tỉ lệ, tờ, số bản vẽ, đơn vị.
    - *Xây dựng / Điện*: chủ trì, chủ đầu tư, công trình, hạng mục, ký hiệu bản vẽ…
  - Ô **Tỉ lệ** và **Tờ** để trống thì tự điền theo các khung nhìn và thứ tự layout.
- **In / xuất từ layout** đúng khổ giấy: SVG 420×297 mm cho A3, in/PDF không lề theo khổ của layout.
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
- **Lưu DXF R2018 (AC1032) — mặc định**: handle + liên kết chủ sở hữu, bảng BLOCK_RECORD, mục OBJECTS (từ điển, đối tượng LAYOUT), **mọi layout** (mỗi layout một khối `*Paper_Space…`, đúng tên, khổ giấy, thứ tự tab), VIEWPORT gốc (tâm/chiều cao nhìn, khoá tỉ lệ), LWPOLYLINE, **HATCH gốc** (biên có cung, mẫu ANSI/ISO, tỉ lệ, góc), **ELLIPSE/SPLINE gốc** (spline kín ghi dạng kẹp hai đầu; điểm đi qua giữ trong XDATA), MTEXT nhiều dòng, **TOLERANCE** (GD&T), DIMENSION có chữ dung sai theo cú pháp AutoCAD, **bề dày nét** (370) và **màu RGB** (420) của layer và đối tượng, chữ Unicode UTF-8. File được kiểm tra bằng thư viện ezdxf (audit 0 lỗi).
- **Mở & lưu DWG** (bản cài đặt): CADIQQ gọi ngầm **ODA File Converter** (miễn phí, của Open Design Alliance) để chuyển DWG → DXF khi mở và DXF → DWG (2018 / 2013 / 2010) khi lưu. Mở file `.dwg` bằng Ctrl+O, kéo-thả hoặc nhấp đúp; lệnh Lưu giữ nguyên định dạng DWG.
  - CADIQQ **không đóng gói sẵn** ODA (điều khoản của ODA không cho phép phân phối lại). Lần đầu chạy, hoặc khi mở DWG mà máy chưa có ODA, hộp thoại **Hỗ trợ DWG** (lệnh `DWGSETUP`, menu Công cụ) cho phép: *Tải & cài ODA* (Windows: tải bộ cài từ opendesign.com rồi mở trình cài, người dùng tự đồng ý điều khoản; macOS/Linux: mở trang tải), *Kiểm tra lại*, *Chỉ đường dẫn…* tới `ODAFileConverter`.
  - Vị trí tự tìm: Windows `C:\Program Files\ODA\ODAFileConverter*\`, macOS `/Applications/ODAFileConverter.app`, Linux `/usr/bin`, `/usr/local/bin`, `/opt/ODAFileConverter*`.
  - Bản chạy trong trình duyệt chỉ mở DXF.
- **Lưu thành** (Ctrl+Shift+S) hỏi định dạng: DXF R2018 (khuyên dùng), DXF R12, hoặc DWG 2018/2013/2010 (bản cài đặt); R12 dành cho phần mềm/máy CNC cũ. Lệnh Lưu (Ctrl+S) giữ định dạng đã chọn; file mở từ DXF R12 được lưu lại R12.
- **Lưu DXF R12 (AC1009)** — định dạng mọi phần mềm CAD đều đọc được (AutoCAD, BricsCAD, ZWCAD, GstarCAD, LibreCAD, DraftSight, QCAD); kích thước được ghi thành DIMENSION + khối `*Dn`; khối được ghi thành BLOCK + INSERT; layout được ghi thành không gian giấy R12 (đối tượng `67=1`, thực thể VIEWPORT với XDATA `MVIEW` của AutoCAD, `$PLIMMAX` = khổ giấy). Khi mở, CADIQQ đọc không gian giấy R12 và R2000+ (kể cả các khối `*Paper_Space0…`) thành layout và tự nhận khổ giấy. R12 không có thực thể HATCH nên mặt cắt được ghi như AutoCAD R12 (khối vô danh `*X` chứa đường mẫu/miền tô), kèm dữ liệu mở rộng XDATA `CADIQQ` để khi mở lại bằng CADIQQ vẫn là mặt cắt sửa được. Tương tự, elip/spline (R12 chưa có) được ghi thành POLYLINE xấp xỉ kèm XDATA để CADIQQ khôi phục đúng đường cong.
- **Xuất SVG** (đúng tỉ lệ mm), **PNG** 3000 px, **In / PDF** (A3 ngang trên desktop).
- Kéo-thả file DXF vào cửa sổ, danh sách file gần đây, **tự lưu** và khôi phục khi mở lại.

### Song ngữ Việt / Anh
- Nút **VI | EN** ở góc phải thanh tab, lệnh `LANGUAGE` (`LANG`, `NGONNGU`), hoặc menu **Trợ giúp → Ngôn ngữ / Language** trong bản cài đặt. Đổi ngay không cần khởi động lại; lựa chọn được ghi nhớ.
- Dịch toàn bộ giao diện: ribbon, chú thích nút, bảng thuộc tính, hộp thoại, lời nhắc và thông báo dòng lệnh, nhãn bắt điểm trên màn vẽ, menu và hộp thoại hệ thống của Electron.
- Tên lệnh và từ khoá tuỳ chọn vẫn theo AutoCAD (LINE, [Undo], ...), nên dùng được như nhau ở cả hai ngôn ngữ.
- Nội dung bản vẽ (chữ, tên layer, tên layout, nhãn khung tên TCVN) không bị dịch.

### Phím tắt
Enter / Space = xác nhận hoặc lặp lệnh trước · Esc = huỷ / bỏ chọn · nhấp phải = Enter · Ctrl+Z/Y · Ctrl+C/V · Ctrl+A · Ctrl+S / Ctrl+Shift+S · Ctrl+O · Ctrl+N · Ctrl+P · Delete · ↑↓ lịch sử lệnh · Tab chọn gợi ý lệnh · F2 mở rộng lịch sử.
Chuột: lăn = zoom tại con trỏ · giữ nút giữa = pan · nhấp đúp nút giữa = Zoom Extents · kéo trái→phải = cửa sổ chọn (xanh dương), phải→trái = cắt ngang (xanh lá) · Shift+nhấp = bỏ chọn · nhấp đúp đối tượng = mở thuộc tính.

---

## 4. Giới hạn hiện tại & lộ trình

| Hạng mục | Trạng thái | Hướng phát triển |
|---|---|---|
| DWG | Mở/lưu qua ODA File Converter (người dùng cài một lần); chưa thử với bản ODA thật trên máy phát triển | Gói kèm ODA nếu có giấy phép phân phối lại của ODA |
| Khối | Có BLOCK/INSERT/thư viện; ATTRIB đọc thành chữ rời | Sửa khối tại chỗ (BEDIT/REFEDIT), WBLOCK, thuộc tính khối (ATTDEF), khối động |
| HATCH | Liên kết với biên, GRADIENT, mẫu .pat; liên kết không lưu được trong DXF R12; AutoCAD mở ra thấy mặt cắt không liên kết (liên kết chỉ có tác dụng trong CADIQQ) | Ghi liên kết gốc của AutoCAD (mã 71/97/330 + reactor), gradient một màu |
| Layout | DXF R12 chỉ lưu 1 layout (R2018 lưu tất cả); khung nhìn chữ nhật; thao tác của lệnh đang chạy không bị giới hạn trong khung | Khung nhìn đa giác/xoay, đóng băng layer theo khung nhìn, in hàng loạt nhiều layout ra PDF |
| Elip, spline | Thực thể gốc; R12 ghi đa tuyến xấp xỉ; OFFSET cho ra spline xấp xỉ (sai số rất nhỏ); FILLET/CHAMFER/JOIN chưa áp dụng cho elip/spline | FILLET với elip/spline, chỉnh tiếp tuyến đầu/cuối khi dựng spline (SPLINEDIT) |
| Lưu DXF | R2018 và R12; chưa thử mở trên AutoCAD thật (đã kiểm bằng ezdxf) | Ghi DIMSTYLE/STYLE theo bản vẽ, nhóm (GROUP), lưu DWG qua ODA File Converter |
| Thư viện ký hiệu | ~290 ký hiệu IEC 60617 / ISO / kiến trúc; ổ lăn mới có ổ bi đỡ; ký hiệu vẽ theo cách đơn giản hoá; chưa có tham chiếu chéo cuộn dây ↔ tiếp điểm, đánh số dây tự động | Bảng tham chiếu chéo tiếp điểm (cross-reference), đánh số dây/cầu đấu tự động; ổ đũa, ổ côn (ISO 355), then, vòng chặn, chốt; ký hiệu thuỷ lực/khí nén (ISO 1219); nhập thư viện từ file DXF |
| Cơ khí chính xác | Có dung sai kích thước, ISO 286 ≤ 500 mm, GD&T, ký hiệu nhám (khối) | ISO 286 đến 3150 mm và các miền a, b, v–zc; chuỗi kích thước (tolerance stack-up) |
| Hiệu năng | R-tree + WebGL: thử tới 500.000 đối tượng; GPU chỉ vẽ nét đơn giản 1 điểm ảnh (chữ, mặt cắt, kích thước, khối có chữ vẫn vẽ Canvas2D); khi hiện bề dày nét (LWT) không dùng GPU; mỗi lần sửa vẫn tốn ~0,4 µs/đối tượng để đồng bộ chỉ mục và chụp trạng thái hoàn tác (UNDO) toàn bản vẽ | Hoàn tác theo phần thay đổi thay vì chụp cả bản vẽ; nét có bề dày và chữ trên GPU; tải DWG/DXF lớn theo luồng nền |

## Hiệu năng

- Bản vẽ được vẽ một lần vào ảnh đệm; di chuột chỉ vẽ lại con trỏ, nét bắt điểm và hình xem trước.
- Khi kéo (pan) hoặc lăn chuột (zoom), ảnh đệm được dịch/phóng ngay; dừng tay 0,15 giây thì vẽ lại sắc nét.
- Nét mảnh cùng màu/kiểu được gộp thành một lần vẽ theo điểm ảnh màn hình; khối (block) lồng nhau được bung một lần và lưu sẵn khung bao.
- Canvas chính dùng chế độ độ trễ thấp (desynchronized): hình đưa thẳng lên màn hình nên dấu cộng bám sát chuột hơn.
- Bắt điểm trên giấy (layout) bắt được cả hình mô hình hiện trong khung nhìn; vùng dày nét chọn 60 nét gần con trỏ nhất.
- **Chỉ mục không gian (R-tree)** cho danh sách từ 400 đối tượng: chọn bằng nhấp/khung, bắt điểm, TRIM, STRETCH, HATCH và việc vẽ chỉ xét đối tượng nằm trong vùng cần xét. Chỉ mục tự đồng bộ sau mỗi thay đổi (kể cả UNDO/REDO, đổi không gian): đối tượng nào dữ liệu không đổi thì không tính lại khung bao.
- **Vẽ GPU (WebGL)** — lệnh `WEBGL` (`GPU`): *Tự động* (mặc định: dùng khi khung nhìn mô hình chứa từ 20.000 đối tượng), *Bật*, *Tắt*. Đoạn, tròn, cung, đa tuyến, elip, spline và khối chỉ gồm các loại đó được chia nhỏ một lần, nạp lên GPU theo màu/dạng đường; mỗi khung hình chỉ đổi ma trận. Sửa ít đối tượng thì chỉ tắt phần cũ trên GPU (bản mới vẽ bằng Canvas2D); sửa nhiều, đổi layer hoặc phóng to quá 4 lần thì dựng lại. Khi vẽ nền nhanh (dưới 25 ms), kéo/lăn chuột vẽ thật luôn thay vì phóng ảnh đệm.
- Số đo trên máy phát triển (Chromium, 300.000 đoạn/tròn/cung/đa tuyến):

  | Thao tác | Trước | Sau |
  |---|---|---|
  | Vẽ lại toàn bản vẽ (xem toàn bộ) | ~510 ms | ~24 ms (GPU) |
  | Vẽ lại khi phóng to một vùng | ~82 ms | ~0,5 ms |
  | Nhấp chọn một đối tượng | ~97 ms | ~0,01 ms |
  | Tìm điểm bắt (OSNAP) | ~92 ms | ~0,02 ms |

  Với 500.000 đối tượng, vẽ lại bằng GPU còn ~5 ms; lần dựng bộ đệm GPU đầu tiên ~0,7 s.
- Đo: `node tools/bench.js` (bản vẽ thử ~42.000 đối tượng) hoặc `node tools/bench.js --file ban-ve.dwg [--view x1,y1,x2,y2 | --view layout:Tên]`.

