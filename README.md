# CADIQQ 2D — Phần mềm thiết kế hỗ trợ máy tính 2D

Phần mềm CAD 2D cho **cơ khí chính xác, xây dựng, điện**. Đọc/ghi **DXF và DWG** (tương thích AutoCAD, không cần phần mềm ngoài), có **dòng lệnh kiểu AutoCAD**, chạy trên **Windows, macOS, Linux** (Electron) hoặc ngay trong trình duyệt.

---

## 1. Cài đặt

### Windows (khuyên dùng)
1. Vào trang **[Releases](https://github.com/ngnxuanhoa/cadiqq-2d/releases/latest)**, tải `CADIQQ-2D-Setup-<phiên bản>.exe`.
2. Chạy bộ cài. Windows hỏi quyền (UAC) vì phần mềm cài cho mọi người dùng vào `C:\Program Files\CADIQQ 2D`: bấm **Yes**. Sau khi cài, CADIQQ chạy với quyền thường.
3. Nếu Windows báo *"Windows protected your PC"* (SmartScreen, do bộ cài chưa ký số): bấm **More info → Run anyway**.

**Tự cập nhật**: bản cài từ 1.1.0 trở đi tự kiểm tra bản mới lúc mở, mỗi giờ và khi bạn quay lại cửa sổ CADIQQ (cách lần trước từ 15 phút). Khi có bản mới, nút **⟳ Cập nhật** ở góc phải thanh menu chuyển màu xanh và ghi số phiên bản; bấm vào là CADIQQ tự tải (hiện % trên nút), tự cài rồi mở lại. Bản vẽ chưa lưu thì CADIQQ hỏi trước; chọn *Để sau* thì bản mới tự cài khi bạn thoát. Trước khi tải, CADIQQ hiện **ghi chú phát hành** của bản mới; lần đầu mở sau khi lên bản, CADIQQ hiện *Có gì mới* từ bản cũ tới bản đang dùng. Xem lại lúc nào cũng được: menu **Trợ giúp → Có gì mới…** (lệnh `WHATSNEW`). Kiểm tra thủ công: bấm nút Cập nhật hoặc menu **Trợ giúp → Kiểm tra cập nhật…**. Máy đang dùng bản 1.0.0 cần cài tay bản mới một lần.

**Bản chạy trực tiếp** `CADIQQ-2D-Portable-<phiên bản>.exe`: không cần cài, không cần quyền quản trị, chạy được từ USB; không tự cập nhật (nút Cập nhật mở trang tải).

**Nhiều bản vẽ cùng lúc**: mỗi bản vẽ một thẻ. Chọn nhiều tệp khi mở hoặc kéo thả nhiều tệp; Ctrl+Tab đổi thẻ, Ctrl+W đóng (lệnh CLOSE, CLOSEALL); sao chép và dán được giữa các bản vẽ. Lần khởi động sau mở lại các bản vẽ đang mở.

**Mở file bằng nhấp đúp**: bộ cài đăng ký `.dxf` và `.dwg` (mục "Mở bằng" và **Cài đặt → Ứng dụng mặc định → CADIQQ 2D**). Nếu máy đã có AutoCAD/DWG TrueView…, Windows không cho bộ cài tự giành quyền: lần đầu chạy CADIQQ hiện hộp thoại (lệnh `FILEASSOC`, menu Công cụ) có nút mở thẳng trang Ứng dụng mặc định; hoặc nhấp phải file → *Open with* → CADIQQ 2D → *Always*.

**Mở / lưu DWG** không cần phần mềm ngoài: CADIQQ tự đọc DWG R13 → 2018 (gồm cả 2007) và ghi DWG 2000, 2004, 2010, 2013, 2018. **ODA File Converter** (miễn phí) chỉ còn là dự phòng — khi gặp file DWG lỗi.

### macOS, Linux, trình duyệt
- **macOS** (Intel `x64` và Apple silicon `arm64`): tải `CADIQQ-2D-<phiên bản>-<arm64|x64>.dmg` ở trang Releases. Bản chưa ký số nên lần đầu mở: nhấp phải ứng dụng → **Open** (hoặc *System Settings → Privacy & Security → Open Anyway*). CADIQQ tự kiểm tra bản mới và hiện ghi chú phát hành; vì chưa có chữ ký Apple Developer ID nên bấm cập nhật sẽ mở trang tải `.dmg` (bản đã ký thì tự tải và cài). Trên macOS dùng menu của hệ thống.
- **Linux**: file `CADIQQ-2D-<phiên bản>-….AppImage` (chạy trực tiếp, `chmod +x` trước) hoặc gói `.deb` (`sudo apt install ./CADIQQ-2D-<phiên bản>-….deb`). Cả hai **tự cập nhật** như bản Windows (gói `.deb` hỏi mật khẩu quản trị khi cài bản mới).
- Bản macOS / Linux được GitHub Actions đóng gói, chạy thử (mở app đã đóng gói, vẽ, ghi rồi đọc lại DWG/DXF) và đưa lên trang Releases vài phút sau bản Windows. Tự đóng gói từ mã nguồn: `npm run dist:mac` (trên Mac), `npm run dist:linux` (trên Linux); chạy thử bản đã đóng gói: `npm run smoke:packaged`.
- Trình duyệt: chạy `node tools/serve.js` rồi mở http://localhost:5180 — mở/lưu DXF và DWG (lưu DWG 2000/2004/2010/2013/2018); in và in hàng loạt đi qua hộp thoại in của trình duyệt.

---

## 2. Tiến trình

Bản mới nhất: **1.6.32** (24/12/2026). Ghi chú đầy đủ của từng bản ở trang [Releases](https://github.com/ngnxuanhoa/cadiqq-2d/releases) hoặc trong phần mềm: **Trợ giúp → Có gì mới…**

| Phiên bản | Ngày | Nội dung chính |
|---|---|---|
| **1.6.32** | 24/12/2026 | Sửa được tham số của khối mẫu Autodesk Hex Head Bolt (ràng buộc dựa vào đường phụ ẩn) và Parking (chọn số ô đỗ trong bảng thuộc tính); AutoCAD mở lại tệp và đổi tiếp vẫn đúng |
| 1.6.31 | 24/12/2026 | Sửa được tham số của khối mẫu Autodesk (Road Section, Roller Bearing…) sau khi AutoCAD đổi số làn, bề rộng, chiều dài; AutoCAD mở lại tệp và đổi tiếp vẫn đúng |
| 1.6.30 | 23/12/2026 | Ràng buộc kích thước ngay trên bản vẽ, làm trơn (smooth), ràng buộc cho elip, spline, chữ và khối, COPY chép ràng buộc; khối động có nhiều bảng tra; tự đổi đơn vị khi chèn khối; đọc/ghi gốc trong DXF 2018 và DWG 2000–2018 |
| 1.6.29 | 23/12/2026 | Đối chiếu khối động trực tiếp trong AutoCAD 2027: đổi tham số, lật, kéo giãn, mảng, tham số kích thước trên tệp CADIQQ ghi đều chạy; sửa chiều căn Tangent và lỗi khối bị phóng to 25,4 lần khi chèn trong AutoCAD |
| 1.6.28 | 23/12/2026 | Đo bán kính, đường kính, góc của đối tượng trong khối; bản vẽ có khối rất lớn (hàng vạn nét, có vùng che) phóng to, thu nhỏ, tô sáng nhanh hơn nhiều nhờ GPU |
| 1.6.27 | 23/12/2026 | Khối động: tham số Alignment (căn theo đối tượng) và Base Point (điểm gốc); hành động dùng chung với tham số kích thước trong một khối; đọc/ghi trong DXF và DWG |
| 1.6.26 | 23/12/2026 | Vị trí chữ dọc đường kích thước (DIMJUST); kéo chữ kích thước thẳng, góc bằng grip, lệnh DIMTEDIT; biến ghi đè riêng từng kích thước (DIMOVERRIDE, bảng thuộc tính); đọc/ghi trong DXF và DWG |
| 1.6.25 | 23/12/2026 | Chữ dài hơn ô khung tên tự co hoặc xuống dòng (TBFIT); vẽ, in và sửa độ trong suốt của đối tượng, layer (lệnh TRANSPARENCY, bảng thuộc tính, bảng layer), đọc/ghi trong DXF và DWG; khung chọn, STRETCH, ZOOM Window theo màn hình khi khung nhìn xoay |
| 1.6.24 | 23/12/2026 | Bảng thuộc tính của khối (BTABLE, dán được từ Excel); kéo grip để đổi tham số kích thước ở tham chiếu, grip chọn dòng của bảng; sửa định nghĩa khối AutoCAD giữ được grip, bảng và giá trị của từng tham chiếu; sửa lỗi AutoCAD bỏ tham số kích thước khi chạy AUDIT trên DWG |
| 1.6.23 | 23/12/2026 | Mặt cắt liên kết với khối và đối tượng trong khối (dời, xoay, sửa định nghĩa khối thì mặt cắt theo đúng ô); lệnh HATCHEDIT: thêm, bỏ, đổi, dựng lại đường bao, gắn/bỏ liên kết, tách mặt cắt nhiều vùng |
| 1.6.22 | 23/12/2026 | Ràng buộc kích thước trong khối (DIMCONSTRAINT, PARAMETERS: giá trị, biểu thức, danh sách, khoảng); đổi tham số ở từng tham chiếu thì giải lại hình, kể cả khối AutoCAD có bảng thuộc tính; đọc/ghi trong DXF và DWG |
| 1.6.21 | 23/12/2026 | Tạo và giải ràng buộc hình học trong định nghĩa khối (BEDIT, REFEDIT); BLOCK, EXPLODE, WBLOCK mang theo ràng buộc; đọc/ghi trong DXF và DWG |
| 1.6.20 | 23/12/2026 | Chữ kích thước thẳng và góc nằm ngang (DIMTIH, DIMTOH) như AutoCAD, kể cả khi chật; chữ đặt phía trên (DIMTMOVE) theo phía con trỏ; sửa hướng chữ kích thước góc ở nửa dưới, số 0 thừa khi AutoCAD dựng lại kích thước từ DXF |
| 1.6.19 | 23/12/2026 | Kích thước bán kính, đường kính xếp chữ và mũi tên như AutoCAD khi chật; chữ dọc theo đường kích thước hoặc nằm ngang (DIMTIH, DIMTOH) |
| 1.6.18 | 23/12/2026 | Sửa nội dung các ô của khung tên dạng khối (mẫu riêng TBSAVE hoặc khung có sẵn trong bản vẽ AutoCAD): nhấp đúp vào ô, lệnh TBEDIT; mỗi layout giữ nội dung riêng |
| 1.6.17 | 23/12/2026 | Bề rộng đa tuyến (PLINE, RECTANG, lệnh mới PEDIT, bảng thuộc tính), đọc/ghi trong DXF và DWG; chữ kích thước tự ra ngoài khi chật như AutoCAD |
| 1.6.16 | 23/12/2026 | Gắn, gỡ, nhập hẳn (BIND) bản vẽ tham chiếu; cắt vùng hiện của khối và tham chiếu (XCLIP), đọc/ghi trong DXF và DWG |
| 1.6.15 | 23/12/2026 | Bộ đệm GPU cập nhật từng phần khi sửa nhiều đối tượng, đổi layer, đổi LTSCALE; sửa lỗi mặt cắt mẫu dày bị tô đậm hai lần |
| 1.6.14 | 23/12/2026 | Mũi tên kích thước bằng khối riêng, mỗi đầu một kiểu; bigfont SHX mở rộng |
| 1.6.13 | 23/12/2026 | Tạo và giải ràng buộc hình học; đọc/ghi ràng buộc gốc của AutoCAD; lưu DWG giữ thứ tự vẽ |
| 1.6.12 | 22/12/2026 | Mở nhiều bản vẽ theo thẻ, sao chép giữa các bản vẽ, khôi phục phiên làm việc |
| 1.6.11 | 22/12/2026 | Bản vẽ tham chiếu ngoài (xref): nạp, báo tệp thiếu, giữ liên kết khi lưu |
| 1.6.10 | 19/12/2026 | Khối động ghi ra AutoCAD sửa được; tham số người dùng; phông SHX; STYLE, DIMSTYLE, GROUP theo bản vẽ |
| 1.6.9 | 18/12/2026 | Sửa chữ vẽ bằng GPU bị vỡ nét, mất dấu tiếng Việt |
| 1.6.0 – 1.6.8 | 18/12/2026 | Ribbon kiểu AutoCAD, layout đủ chi tiết, REGION, mẫu khung tên riêng, bộ ghi DWG viết bằng Rust, đọc khối động AutoCAD |
| 1.5.0 | 18/12/2026 | Chuyển phần tính toán nặng sang Rust (WebAssembly); OFFSET/TRIM/EXTEND/BREAK cho đa tuyến |

Tiến trình chuyển sang Rust (cả 7 giai đoạn đã xong) và tính năng còn thiếu: [docs/LO-TRINH-RUST.md](docs/LO-TRINH-RUST.md).

## 3. Giới hạn hiện tại & lộ trình

| Hạng mục | Trạng thái | Hướng phát triển |
|---|---|---|
| DWG | Đọc R13–2018 và ghi DWG 2000/2004/2010/2013/2018 bằng mã riêng (Rust); file ghi ra đã kiểm bằng ODA và AutoCAD 2027 (AUDIT); khi ghi, tên khối vô danh được giữ nguyên (`*U12`…); DWG 2018 chưa ghi vật liệu / kiểu hiển thị (AutoCAD tự tạo khi mở) | Ghi DWG 2007 |
| Khối | BEDIT/REFEDIT, WBLOCK (DXF/DWG), thuộc tính (dời riêng, ATTDISP, trích xuất CSV/bảng), khối động (hiển thị, lật, kéo giãn, xoay, mảng, grip động); XY, cực, bảng tra, BATTMAN/ATTSYNC, thuộc tính nhiều dòng; đọc tham số khối động AutoCAD từ DXF và DWG, kể cả nhiều tham số cùng loại, Point, Scale/Move theo điểm; tham số người dùng (số, góc, chữ); khi ghi DXF/DWG có đồ thị `ACAD_ENHANCEDBLOCK` cho mọi tham số, kể cả cực và bảng tra, nên AutoCAD sửa được (đã kiểm AUDIT và dựng lại bằng AutoCAD 2027). Khối có ràng buộc hình học / kích thước của AutoCAD: giữ nguyên đồ thị và ghi lại ở DXF 2018, DWG 2000–2018; ràng buộc hình học trong khối tạo, sửa và giải được ngay khi BEDIT/REFEDIT, đi theo khối qua BLOCK, EXPLODE, WBLOCK (đã kiểm AUDIT bằng AutoCAD 2027). Ràng buộc kích thước (ngang, đứng, thẳng, bán kính, đường kính, góc) đặt trong BEDIT, có biểu thức và danh sách giá trị; đổi tham số ở bảng thuộc tính hoặc DYNPROP thì hình của tham chiếu được giải lại, cả với khối AutoCAD có bảng thuộc tính (hình khớp 7 tham chiếu mẫu của Autodesk); kéo giãn khối động thì đối tượng có ràng buộc hình học đi theo. Bảng thuộc tính tạo và sửa bằng BTABLE; tham chiếu có grip kéo đổi kích thước và grip chọn dòng của bảng; sửa định nghĩa khối AutoCAD thì ràng buộc, tham số, grip và bảng được ghi lại (AutoCAD 2027 AUDIT không lỗi, lưu lại còn đủ). Tham số Alignment: kéo grip hoặc chèn khối gần một đối tượng thì khối tự xoay nằm dọc theo, thân khối ở phía con trỏ; tham số Base Point đặt điểm chèn; lật, kéo giãn, xoay… dùng chung với tham số kích thước trong một khối. Như AutoCAD, tham số kích thước không điều khiển trực tiếp hành động. Đã đối chiếu thao tác trực tiếp trong AutoCAD 2027 trên tệp CADIQQ ghi: hàng trăm lần đổi tham số không lỗi, CADIQQ đọc lại đúng; kéo grip căn và chèn khối cạnh đường thẳng, đường tròn cho cùng kết quả. Một khối có thể có nhiều bảng tra cùng lúc; chèn khối có đơn vị khác bản vẽ thì tự đổi tỉ lệ như AutoCAD (khối không ghi đơn vị thì giữ nguyên). Khối mẫu có các tham số kéo theo lẫn nhau (Road Section, Roller Bearing) sửa tiếp được sau khi AutoCAD đổi số làn, kích thước. Ràng buộc dựa vào đường phụ ẩn (khối mẫu Hex Head Bolt) giải được, đường phụ hiện ra khi BEDIT; bảng thuộc tính lái được tham số thẳng và XY, nên khối mẫu Parking đổi được số ô đỗ. Còn hạn chế: bảng thuộc tính chưa lái được tham số xoay, lật, cực | Bảng thuộc tính lái tham số xoay, lật, cực của khối |
| HATCH | Liên kết gốc AutoCAD (71/97/330 + reactor) trong DXF R2018/DWG, GRADIENT hai màu/một màu, mẫu .pat; DXF R12 không lưu liên kết. Biên là khối, khối lồng hoặc khối ghép với nét rời: liên kết với tham chiếu khối như AutoCAD, khối dời/xoay/co giãn hay sửa định nghĩa thì mặt cắt cập nhật (đã kiểm AUDIT và dời khối bằng AutoCAD 2027: mặt cắt đi theo). HATCHEDIT: thêm, bỏ, đổi, dựng lại đường bao (đa tuyến), gắn/bỏ liên kết, mẫu, tỉ lệ, góc, tách nhiều vùng thành nhiều mặt cắt. Chưa làm được: lấp một đảo nằm cùng khối với biên ngoài thì mặt cắt mất liên kết (có báo) | Kiểu đảo (Normal/Outer/Ignore), gốc mẫu (HPORIGIN), mặt cắt liên kết bên trong định nghĩa khối |
| Layout | Khung tên có sẵn hoặc mẫu riêng (TBSAVE); khung tên dạng khối sửa được chữ từng ô (nhấp đúp, TBEDIT), mỗi layout giữ nội dung riêng, AutoCAD sửa tiếp bằng EATTEDIT; DXF R12 chỉ lưu 1 layout (R2018 lưu tất cả); chữ dài hơn ô tự co (bề rộng chữ tới 0,7 rồi mới hạ cao chữ) hoặc xuống dòng; độ trong suốt của đối tượng, layer và ghi đè theo khung nhìn được vẽ và in; khung chọn theo màn hình khi khung nhìn xoay; thao tác của lệnh đang chạy không bị giới hạn trong khung; DWG 2000 và DXF R12 không lưu được độ trong suốt riêng của đối tượng (như AutoCAD) | Chữ nghiêng trong ô khung tên tự co; độ trong suốt cho ảnh và OLE |
| Elip, spline | Thực thể gốc; R12 ghi đa tuyến xấp xỉ; OFFSET cho ra spline xấp xỉ (sai số rất nhỏ); FILLET/CHAMFER/JOIN chưa áp dụng cho elip/spline | FILLET với elip/spline, chỉnh tiếp tuyến đầu/cuối khi dựng spline (SPLINEDIT) |
| Đa tuyến có bề rộng | Bề rộng đầu/cuối từng cạnh: nhập bằng PLINE (Width, Halfwidth), RECTANG (Width), sửa bằng PEDIT (bề rộng chung, thuôn đều, đảo chiều) hoặc bảng thuộc tính; góc nối vát như AutoCAD, nét đứt cắt thành từng khối; giữ khi OFFSET, TRIM, FILLET, JOIN; đọc/ghi trong DXF R12/2018 và DWG, đã thử trên AutoCAD 2027. Đa tuyến có bề rộng và nét đứt vẽ bằng Canvas2D | PEDIT sửa từng đỉnh, Fit/Spline; tắt tô (FILL) |
| Chữ kích thước khi chật | Chữ và mũi tên tự ra ngoài theo DIMATFIT, DIMTIX, DIMSOXD, DIMTMOVE, DIMTOFL, DIMTAD của kiểu kích thước (đo theo AutoCAD 2027), chỉnh trong hộp thoại DIMSTYLE; đủ cho kích thước thẳng, góc, bán kính, đường kính; chữ dọc theo đường kích thước hoặc nằm ngang (DIMTIH, DIMTOH); chữ ở giữa, cạnh hoặc dọc đường gióng (DIMJUST); kéo chữ bằng grip hay DIMTEDIT, đường kích thước đi theo, có đường dẫn hoặc để tự do theo DIMTMOVE; biến ghi đè riêng từng kích thước (DIMOVERRIDE); đo bán kính, đường kính, góc của đối tượng trong khối, kể cả elip và spline tròn. Khác AutoCAD: DIMTMOVE 1 kèm chữ nằm ngang và mũi tên lớn hơn chữ, hoặc chữ kéo ra ngoài cùng hàng; gạch chéo ngắn hơn; màu ghi đè riêng (DIMCLRD, DIMCLRE, DIMCLRT) được giữ khi lưu nhưng chưa vẽ khi dựng lại | Màu đường, chữ của kích thước (DIMCLRD, DIMCLRE, DIMCLRT); xoay chữ kích thước; bỏ đường gióng (DIMSE1, DIMSE2) |
| Ràng buộc hình học | Trùng điểm, điểm trên nét, thẳng hàng, đồng tâm, cố định, song song, vuông góc, ngang, đứng, tiếp tuyến, đối xứng, bằng nhau (thẻ Tham số, GEOMCONSTRAINT, AUTOCONSTRAIN, DELCONSTRAINT); áp cho đoạn thẳng, đường tròn, cung, cạnh thẳng của đa tuyến, elip, spline, chữ, khối và đối tượng bên trong khối; làm trơn (smooth) đầu spline với đoạn thẳng, cung; ràng buộc kích thước (ngang, đứng, thẳng, góc, bán kính, đường kính) và tham số có biểu thức ngay trên bản vẽ; COPY chép theo ràng buộc; EXPLODE bỏ ràng buộc kích thước như AutoCAD; đặt được cả trên bản vẽ và trong khối; ngang/đứng theo hệ trục xoay (khối chèn xoay bị phá vỡ, UCS) như AutoCAD; đọc/ghi mạng ràng buộc gốc của AutoCAD trong DXF 2018 và DWG 2000–2018, đã thử trên AutoCAD 2027: tệp mẫu 20 ràng buộc giữ đủ và tính lại đúng khi đổi tham số; DXF R12 không lưu được | Đổi qua lại giữa kích thước thường và ràng buộc kích thước (DCCONVERT); trình quản lý tham số dạng bảng |
| Tham chiếu ngoài (xref) | Nạp và vẽ bản vẽ tham chiếu (DWG/DXF, kể cả lồng nhau): theo đường dẫn ghi trong bản vẽ, đường dẫn tương đối, rồi cùng thư mục; báo tên và đường dẫn tệp thiếu, chọn tệp bằng lệnh XREF; lưu giữ nguyên liên kết. Gắn (XATTACH), gỡ (XDETACH), nhập hẳn (XBIND, kiểu Bind hoặc Insert). Cắt vùng hiện (XCLIP) cho khối và tham chiếu: chữ nhật, đa giác, theo đa tuyến, cắt đảo, bật/tắt; đọc/ghi trong DXF, DWG | Chưa tự đổi tỉ lệ theo đơn vị bản vẽ khi gắn; chưa đặt được mặt cắt trước/sau (Clipdepth); lưu sang thư mục khác phải lưu thêm một lần để ghi đường dẫn tương đối mới |
| Lưu DXF/DWG | DXF R2018 và R12, DWG 2000/2004/2010/2013/2018 (mã riêng), đã kiểm bằng ezdxf, ODA và AutoCAD 2027 (AUDIT); giữ kiểu chữ (STYLE), kiểu kích thước có tên (DIMSTYLE, kể cả biến CADIQQ chưa dùng, khối mũi tên riêng DIMBLK/DIMBLK1/DIMBLK2/DIMLDRBLK) và nhóm (GROUP) của bản vẽ. Chữ vẽ bằng phông nét SHX (shapes, unifont, bigfont Trung/Hàn/Nhật) như AutoCAD khi có tệp phông: bản cài đặt tự tìm trong thư mục bản vẽ, thư mục phông của CADIQQ và AutoCAD đã cài, hoặc nạp bằng lệnh SHXLOAD / kéo thả tệp .shx (CADIQQ không kèm tệp phông của Autodesk); góc nghiêng chữ theo kiểu chữ và từng dòng TEXT. Ký tự phông SHX không có hiện "?" như AutoCAD; bigfont mở rộng (extfont, extfont2) đúng nét và bước chữ như AutoCAD; kích thước vẽ đủ các khối mũi tên chuẩn của AutoCAD và khối riêng trong bản vẽ, hai đầu khác nhau (DIMBLK1/DIMBLK2). Bề rộng đa tuyến được giữ, kể cả trong khối mũi tên riêng; kiểu kích thước giữ cách xếp chữ khi chật (DIMTAD, DIMATFIT, DIMTIX, DIMTMOVE, DIMTOFL, DIMSOXD, DIMTIH, DIMTOH). DXF R12 không có nhóm, mũi tên đường dẫn, tên kiểu bỏ dấu, và AutoCAD không nạp lại DIMBLK của kiểu từ DXF R12 | Biến ghi đè riêng từng kích thước |
| Thư viện ký hiệu | ~350 ký hiệu IEC 60617 / ISO / kiến trúc / cấp thoát nước; ổ lăn mới có ổ bi đỡ; ký hiệu vẽ theo cách đơn giản hoá; chưa có tham chiếu chéo cuộn dây ↔ tiếp điểm, đánh số dây tự động | Bảng tham chiếu chéo tiếp điểm (cross-reference), đánh số dây/cầu đấu tự động; ổ đũa, ổ côn (ISO 355), then, vòng chặn, chốt; ký hiệu thuỷ lực/khí nén (ISO 1219); nhập thư viện từ file DXF |
| Cơ khí chính xác | Dung sai kích thước, ISO 286 đến 3150 mm (a…zc), chuỗi kích thước 1 chiều (cực đại–cực tiểu, RSS), GD&T, ký hiệu nhám (khối); bảng ISO 286 chưa có miền j/J (trục j5–j8, lỗ J6–J8 — chỉ có js/JS); chuỗi kích thước chưa tính dung sai hình học và chuỗi góc/2D | Chuỗi kích thước có dung sai hình học (vị trí, độ đảo) và mô phỏng Monte Carlo; dung sai chung ISO 2768 |
| Phân phối | Tự cập nhật: Windows (bộ cài), Linux (AppImage, .deb); macOS báo bản mới và mở trang tải. Ghi chú phát hành hiện trong ứng dụng. Bản macOS/Linux mới chạy thử tự động trên máy ảo GitHub Actions, chưa thử trên máy Mac / máy Linux thật. Bộ cài chưa ký số: SmartScreen (Windows) và Gatekeeper (macOS) cảnh báo — đã sẵn chỗ ký (xem dưới bảng), chỉ thiếu chứng thư | Có chứng thư ký số cho Windows và Apple Developer ID (ký + công chứng macOS → tự cập nhật trên Mac); thử trên máy Mac/Linux thật |
| Hiệu năng | R-tree + WebGL: thử tới 500.000 đối tượng; GPU vẽ nét (kể cả có bề dày), chữ, mặt cắt và kích thước, nhưng chỉ trong Model — layout/khung nhìn và lúc sửa khối (BEDIT/REFEDIT) vẫn vẽ Canvas2D; mặt cắt gradient và mẫu quá dày vẫn vẽ Canvas2D; mẫu mặt cắt rất dày sát ngưỡng tô mờ hơi đậm hơn Canvas2D (nét GPU không hoà màu điểm ảnh lẻ); sửa 100.000 trong 300.000 đối tượng vẫn mất ~1 s (ghi hoàn tác ~0,4 s, chỉ mục và bộ đệm GPU ~0,6 s, bộ đệm cập nhật từng phần), sửa quá 3/4 bản vẽ hoặc đổi định nghĩa khối / kiểu kích thước thì dựng lại cả bộ đệm; thay đổi không qua lệnh/chọn/biến đổi (hiếm) được chỉ mục tìm ra sau vài trăm mili giây; DXF và DWG đều đọc ở luồng nền bằng mã riêng | Đổi định nghĩa khối / kiểu kích thước chỉ cập nhật đối tượng dùng nó; giảm thời gian ghi hoàn tác khi sửa nhiều đối tượng |

**Ký số bộ cài** (khi có chứng thư): `electron-builder` tự ký nếu có biến môi trường `CSC_LINK` (đường dẫn hoặc base64 file `.pfx`/`.p12`) và `CSC_KEY_PASSWORD`.
- Windows, ký trên máy phát hành: đặt hai biến trên rồi đóng gói như thường; `tools/release.js` báo bộ cài đã ký hay chưa và dừng nếu chữ ký hỏng. Chứng thư có thể là OV/EV mua của CA, hoặc dịch vụ ký miễn phí cho dự án mã nguồn mở (SignPath Foundation) / Azure Trusted Signing. Sau khi đã phát hành bản có chữ ký, mọi bản sau phải ký cùng tên nhà phát hành (bản cài kiểm tra chữ ký trước khi tự cập nhật).
- macOS / Windows trên GitHub Actions: khai báo secrets `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` (chứng thư *Developer ID Application*), `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` (công chứng — notarize), hoặc `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`. Chưa khai báo thì đóng gói không ký như hiện nay.

## 4. Hiệu năng

- Bản vẽ được vẽ một lần vào ảnh đệm; di chuột chỉ vẽ lại con trỏ, nét bắt điểm và hình xem trước.
- Khi kéo (pan) hoặc lăn chuột (zoom), ảnh đệm được dịch/phóng ngay; dừng tay 0,15 giây thì vẽ lại sắc nét.
- Nét mảnh cùng màu/kiểu được gộp thành một lần vẽ theo điểm ảnh màn hình; khối (block) lồng nhau được bung một lần và lưu sẵn khung bao.
- Canvas chính dùng chế độ độ trễ thấp (desynchronized): hình đưa thẳng lên màn hình nên dấu cộng bám sát chuột hơn.
- Bắt điểm trên giấy (layout) bắt được cả hình mô hình hiện trong khung nhìn; vùng dày nét chọn 60 nét gần con trỏ nhất.
- **Chỉ mục không gian (R-tree)** cho danh sách từ 400 đối tượng: chọn bằng nhấp/khung, bắt điểm, TRIM, STRETCH, HATCH và việc vẽ chỉ xét đối tượng nằm trong vùng cần xét. Chỉ mục tự đồng bộ sau mỗi thay đổi (kể cả UNDO/REDO, đổi không gian): đối tượng nào dữ liệu không đổi thì không tính lại khung bao. Từ 20.000 đối tượng, chỉ mục **đồng bộ theo đối tượng thay đổi**: thành phần/thứ tự so bằng địa chỉ, nội dung chỉ xét đối tượng được báo (đang chọn, vừa nhấp vào, vừa biến đổi, mặt cắt liên kết vừa cập nhật); phần còn lại được **rà soát nền** theo lát nhỏ lúc rảnh — thay đổi không được báo vẫn được tìm ra (vẽ lại tự động), và trước khi chốt một bước hoàn tác chỉ mục luôn rà đủ nên hoàn tác không bao giờ bỏ sót.
- **Vẽ GPU (WebGL)** — lệnh `WEBGL` (`GPU`): *Tự động* (mặc định: dùng khi khung nhìn mô hình chứa từ 20.000 đối tượng, tính cả đối tượng trong khối), *Bật*, *Tắt*. Đoạn, tròn, cung, đa tuyến, elip, spline, **chữ** (TEXT, thuộc tính), **mặt cắt** (đặc và theo mẫu, có lỗ, có cung), **kích thước** và dung sai hình học, cùng khối chỉ gồm các loại đó được chia nhỏ một lần, nạp lên GPU theo màu/dạng đường/bề dày; mỗi khung hình chỉ đổi ma trận. Khi bật **LWT**, nét có bề dày vẫn vẽ trên GPU (instancing, đầu nét vuông) — card đồ hoạ không hỗ trợ thì tự về Canvas2D. Chữ vẽ từ bảng ký tự SDF (có dấu tiếng Việt, xoay, nhiều dòng, hệ số rộng) nên phóng to vẫn sắc; lệch so với Canvas2D dưới 1 điểm ảnh. Sửa đối tượng (kể cả hàng loạt, hoàn tác) chỉ cập nhật phần đỉnh của chúng, ghi đè tại chỗ khi số đỉnh không đổi; đổi layer (màu, bật/tắt, đóng băng...) chỉ cập nhật đối tượng thuộc layer đó; đổi LTSCALE, khoá hay thêm layer không đụng bộ đệm. Sửa quá 3/4 bản vẽ, đổi định nghĩa khối / kiểu kích thước hoặc phóng to quá 4 lần thì dựng lại. Mặt cắt: vùng chia tam giác theo quy tắc chẵn–lẻ, đường mẫu cắt sẵn theo vùng; khi thu nhỏ tới mức mẫu dày hơn 2 điểm ảnh thì tô mờ như Canvas2D — quyết định ngay trong bộ tô nên thu phóng không phải dựng lại; thứ tự chồng giữa các mặt cắt giữ đúng thứ tự bản vẽ (bộ đệm độ sâu). Mặt cắt gradient, mẫu quá dày (trên 200.000 đoạn) hoặc chữ kích thước có ký tự ngoài bảng thì vẫn vẽ Canvas2D. Khi vẽ nền nhanh (dưới 25 ms), kéo/lăn chuột vẽ thật luôn thay vì phóng ảnh đệm.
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
- Sửa hàng loạt từ bản 1.6.15 (Electron, 300.000 đối tượng gồm nét, chữ, khối, mặt cắt; thời gian vẽ lại sau lệnh, chưa tính lúc chạy lệnh và ghi hoàn tác):

  | Thao tác | 1.6.14 | 1.6.15 |
  |---|---|---|
  | Đổi màu một layer (60.000 đối tượng) | ~920 ms | ~240 ms |
  | Tắt / bật một layer | ~710 / ~780 ms | ~250 ms |
  | Đổi LTSCALE | ~760 ms | ~45 ms |
  | Di chuyển 100.000 đối tượng nằm xen kẽ | ~540–720 ms | ~580–820 ms (nhiều lần liên tiếp không còn phải dựng lại) |
  | Di chuyển cả 300.000 đối tượng | dựng lại, ~1 s | dựng lại, ~1,1 s |

- **Hoàn tác theo phần thay đổi** và **đọc bản vẽ ở luồng nền**: hoàn tác chỉ ghi phần đối tượng thay đổi, DXF và DWG lớn đọc ở luồng nền (có hộp tiến độ, huỷ được). Sau khi mở bản vẽ lớn, dữ liệu nền cho hoàn tác và chỉ mục không gian được dựng dần lúc rảnh để lệnh đầu tiên không phải chờ.
- Đo: `node tools/bench.js` (bản vẽ thử ~42.000 đối tượng) hoặc `node tools/bench.js --file ban-ve.dwg [--view x1,y1,x2,y2 | --view layout:Tên]`.

