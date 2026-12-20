# USaD Vector Studio

Vector Studio là công cụ thiết kế vector chạy hoàn toàn trong trình duyệt tại
`/tools/vector-studio/`. Toàn bộ thao tác vẽ, chỉnh sửa, ghép hình boolean, quản lý lớp, lưu trữ và
xuất tệp đều thực hiện phía client bằng HTML5/CSS3/JavaScript thuần + ES Modules, **không có backend
riêng, không có bước build, không gửi tệp lên máy chủ** (chỉ tải tệp tĩnh từ chính website USaD).
Dự án nằm trong IndexedDB/localStorage của trình duyệt (database `usad_vector`); các thư viện
`fabric` 5.3.0, `polygon-clipping`, `jspdf`, `svg2pdf`, `fflate`, `dexie` được nạp lười từ
`tools/_shared/vendor/` khi dùng lần đầu, không dùng CDN.

## Tính năng chính

- **19 công cụ**: chọn, chỉnh điểm neo, di chuyển khung, bút vẽ (Bezier với điểm neo & tay nắm),
  cọ vẽ, chữ nhật, chữ nhật bo góc, elip, tròn, tam giác, đa giác, ngôi sao, đoạn thẳng, mũi tên,
  kim cương, lục giác, bong bóng hội thoại, văn bản, ảnh.
- **Artboard**: nhiều artboard, mẫu kích thước (vuông 1024, ngang 1280×720, dọc 720×1280, logo 800,
  icon 512, mạng xã hội), tên, rộng/cao, nền, nền trong suốt, bleed, vùng an toàn; thêm/xóa/chọn
  artboard.
- **Hình học boolean**: hợp, trừ, giao, loại trừ (polygon-clipping trên đa giác đã làm phẳng);
  kết quả là path mới, hoàn tác/redo được.
- **Sắp xếp & căn chỉnh**: group/ungroup, nhân bản/xóa, lật ngang/dọc, xoay ±90°, bring front/
  forward/backward/back, căn trái/giữa/phải/trên/giữa dưới, phân bố ngang/dọc.
- **Đường dẫn**: làm mượt điểm, chuyển điểm góc, xóa điểm neo, đơn giản hóa, đảo chiều, đóng/mở,
  chuyển đổi path.
- **Điền & nét**: solid / linear gradient / radial gradient / không tô; bảng màu USaD, màu tùy chỉnh,
  điểm dừng gradient, góc gradient, đảo chiều; nét: màu, độ dày, kiểu (liền/chấm/gạch), đầu nét
  (butt/round/square), nối nét (miter/bevel/round), độ mờ, bóng đổ (màu, lệch, blur).
- **Văn bản**: font, cỡ, đậm/nghiêng, căn lề, màu, chiều cao dòng, giãn chữ; chuyển text → path.
- **Ảnh**: nhúng base64 (từ chối URL từ xa), cắt (crop X/Y/W/H), blur, brightness, contrast,
  grayscale, invert, hue, saturation, sepia; **trace ảnh bitmap** thành vector (ngưỡng, đảo màu,
  đơn giản hóa, thay thế).
- **Layers**: chọn, đổi tên, ẩn/hiện, khóa/mở khóa, đổi thứ tự, nhân bản, xóa, tìm kiếm.
- **Thư viện asset**: nhóm shapes/icons/arrows/decorations/symbols/ui/user, yêu thích, chèn nhanh,
  lưu vùng chọn thành asset.
- **18 mẫu** dựng sẵn (`js/templates.js`), gồm áp phích, danh thiếp, vé sự kiện, hóa đơn, chứng nhận, màn hình ứng dụng và hero website.
- **Snapping & hướng dẫn**: lưới, bắt đối tượng, đường gióng, thước ngang/dọc, zoom 15%–… ,
  fit all / fit artboard, toàn màn hình.
- **Xuất tệp**: SVG (vector, chỉnh sửa tiếp), PNG, JPEG (chất lượng), PDF (một hoặc nhiều artboard),
  dự án JSON / JSON.gz; nhập SVG (đã sanitize qua `_shared/js/sanitize.js`) và ảnh.
- **Dự án & lưu trữ**: tự lưu, khôi phục sau reload, tạo/mở/đổi tên/nhân bản/xóa/tìm kiếm, fallback
  localStorage/bộ nhớ.
- **VI/EN đầy đủ** (311 khóa mỗi ngôn ngữ), **Light/Dark**, undo/redo toàn bộ thao tác, F1 trợ giúp,
  phím tắt, responsive.

## Cấu trúc thư mục

```
vector-studio/
├── index.html              # khung ứng dụng (toolbar, panel trái/phải, canvas, status bar)
├── style.css               # CSS riêng (tools palette, assets, layers, dialogs, responsive)
├── js/
│   ├── main.js             # bootstrap, toolbar, panel, tab, splitter, phím tắt, đồng bộ store
│   ├── model.js            # model dự án (usad.vector/v1), sanitize allow-list
│   ├── store.js            # store + undo/redo (HistoryManager)
│   ├── canvas-controller.js# công cụ, chọn, transform, snapping, zoom/pan, thước, anchor overlay
│   ├── commands.js         # bool ops, group/ungroup, arrange, align/distribute, path ops
│   ├── artboard-layer.js   # dựng nhiều artboard, preset, bleed, safe area
│   ├── inspector.js        # inspector thuộc tính (fill/stroke/effects/text/image/path/artboard)
│   ├── layers.js           # panel lớp
│   ├── assets.js           # thư viện asset
│   ├── templates.js        # 18 mẫu
│   ├── export.js           # xuất SVG/PNG/JPEG/PDF/JSON/JSON.gz
│   ├── image-tools.js      # crop, filter, trace bitmap
│   ├── color.js            # xử lý & chuyển đổi màu
│   ├── dialogs.js          # dự án, nhập, xuất, mẫu, artboard, trace, trợ giúp
│   ├── engine/loader.js    # nạp lười thư viện từ _shared/vendor (không CDN)
│   ├── engine/fabric-adapter.js # nơi duy nhất chạm API Fabric
│   ├── engine/path.js      # parser/normalize SVG path, lấy mẫu Bezier, simplify
│   ├── engine/geometry.js  # đa giác, boolean (polygon-clipping), hình học
│   ├── engine/shapes.js    # factory hình vẽ
│   └── i18n*.js            # từ điển VI/EN + khóa dùng chung
└── tests/                  # unit (node --test) + e2e (Playwright)
```

## Giới hạn đã biết

- Fabric 5.3.0 là engine canvas duy nhất; artboard rất lớn với rất nhiều đối tượng phụ thuộc hiệu
  năng canvas của trình duyệt (không chia tile, không WebGL).
- Boolean chạy trên đa giác đã làm phẳng đường cong nên kết quả là đa giác (tăng điểm neo); dùng
  "đơn giản hóa" để giảm điểm.
- Ảnh chỉ nhúng dạng base64, từ chối URL từ xa; trace bitmap theo ngưỡng (không trace màu, không OCR).
- Nhập SVG được sanitize và chỉ chuyển các phần tử hỗ trợ; filter/CSS class/script bị bỏ qua.
- Không xuất ảnh động (GIF/APNG/WebP); các thư viện `UPNG.js`, `gif.js`, `gifuct-js` đã được đánh
  giá nhưng không thêm vì đầu ra yêu cầu (SVG/PNG/JPEG/PDF/JSON) đã được đáp ứng.
- Chữ dùng font của trình duyệt; "text → path" là xấp xỉ (có ghi chú trong inspector).
- Không đồng bộ máy chủ; xóa dữ liệu trình duyệt sẽ xóa dự án.

## Chạy & kiểm thử

Cần một static server trỏ vào thư mục gốc repo (ví dụ `http://127.0.0.1:8137/`), sau đó mở
`/tools/vector-studio/`.

```bash
node --test tests/                # 18 unit tests (model, path, geometry)
node tests/e2e/smoke.mjs          # boot sạch: 0 lỗi console/page/network
node tests/e2e/vector-check.mjs   # 11 kiểm tra: rect, ellipse, union, undo/redo, pen, template, SVG export, reload
node tests/e2e/vector-check2.mjs  # 10 kiểm tra: inspector, fill/gradient, text, layers, artboard, asset, undo
```

E2E dùng Playwright (đã khai báo trong `devDependencies`); đặt `VECTOR_URL` nếu server chạy địa chỉ
khác.
