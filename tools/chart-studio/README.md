# USaD Chart Studio

Chart Studio là công cụ phân tích & trực quan hóa dữ liệu chạy hoàn toàn trong trình duyệt tại
`/tools/chart-studio/`. Mọi thao tác nhập dữ liệu, làm sạch, biến đổi, vẽ biểu đồ, dựng dashboard,
tính thống kê, lưu trữ và xuất tệp đều thực hiện phía client bằng HTML5/CSS3/JavaScript thuần +
ES Modules, **không có backend riêng, không có bước build, không gửi dữ liệu lên máy chủ** (chỉ tải
tệp tĩnh từ chính website USaD). Dự án được lưu trong IndexedDB/localStorage của trình duyệt
(database `usad_chart`); thư viện `echarts`, `papaparse`, `xlsx`, `jspdf`, `svg2pdf`, `fflate`
được nạp lười từ `tools/_shared/vendor/` khi dùng lần đầu, không dùng CDN.

## Tính năng chính

- **Nhập dữ liệu**: tệp CSV/TSV/TXT, JSON, XLSX/XLS (nhiều sheet), hoặc dán trực tiếp văn bản;
  tự nhận dấu phân cách, chọn sheet, dòng tiêu đề, xem trước bảng và suy luận kiểu cột.
- **Bảng dữ liệu ảo hóa** (`js/data/table.js`): tiêu đề dính, cố định cột, kéo đổi độ rộng &
  đổi thứ tự cột, sắp xếp, tìm kiếm, sửa ô trực tiếp (double-click / Enter), sao chép/dán ô,
  chọn dòng/ô, thêm/xóa dòng, thêm/xóa cột, bộ lọc theo cột.
- **12 phép làm sạch** (`js/data/clean.js`): cắt khoảng trắng, xóa dòng/cột trống, xóa trùng lặp,
  tìm & thay thế, chuẩn hóa chữ, điền giá trị thiếu (giá trị/mean/median/mode/xóa dòng), tách cột,
  gộp cột, ép kiểu số, ép kiểu ngày, chuyển kiểu cột — có xem trước trực tiếp và hoàn tác được.
- **5 phép biến đổi** (`js/data/transform.js`): gom nhóm + tổng hợp (sum/avg/count/min/max/median/
  distinct), pivot, unpivot, join (inner/left), cột tính toán qua công thức an toàn
  (`js/data/formula.js`, không dùng `eval`) — mỗi phép tạo bảng mới.
- **Thống kê** (`js/data/stats.js`): mean, median, mode, min, max, range, variance, stddev,
  quartiles, correlation, covariance, R², slope, intercept — hiển thị kèm công thức.
- **31 loại biểu đồ** (`js/chart/options.js`): cột, cột ngang, cột xếp chồng, đường, đường cong,
  vùng, vùng xếp chồng, kết hợp, tròn, vành khuyên, phễu, treemap, đồng hồ đo, điểm, bong bóng,
  hồi quy, phân phối, boxplot, bản đồ nhiệt, sunburst, sankey, mạng, cây, tọa độ song song,
  lịch, nến, thác nước, tiến độ, bullet, tương quan, gantt — kèm thông báo hướng dẫn khi thiếu
  trường ánh xạ.
- **Inspector biểu đồ**: tiêu đề/phụ đề, loại, bảng nguồn, tổng hợp, ánh xạ X / nhiều chuỗi Y
  (loại, trục trái/phải) / Series / kích thước, bộ lọc, bảng màu & màu tùy chỉnh, legend, tooltip,
  trục X/Y (tên, min, max, xoay nhãn, ẩn, lưới), kiểu chuỗi (làm mượt, xếp chồng, độ mờ, độ dày,
  điểm, nhãn), nền & trong suốt.
- **Dashboard** (`js/dashboard.js`): lưới 12 cột, widget biểu đồ / KPI / văn bản / bảng / bộ lọc /
  phân cách; kéo di chuyển, kéo đổi kích thước, nhân bản, khóa, ẩn/hiện, xóa, cấu hình; KPI có
  delta phần trăm và sparkline; bộ lọc dashboard áp dụng cho mọi widget; nhiều dashboard
  (tạo/nhân bản/xóa).
- **15 mẫu** (`js/templates.js`) dựng sẵn bảng + biểu đồ + dashboard, kèm **5 bộ dữ liệu mẫu** (`js/datasets.js`) có thể thêm vào dự án hiện tại.
- **Xuất tệp** (`js/export.js`): biểu đồ PNG (1×–3×), SVG, PDF; dữ liệu CSV, XLSX, JSON;
  dashboard PNG, PDF; dự án JSON / JSON.gz.
- **Dự án & lưu trữ** (`_shared/js/storage.js`, `projects.js`): tự lưu (debounce 800 ms), khôi phục
  sau reload, tạo/mở/đổi tên/nhân bản/xóa/tìm kiếm dự án, fallback localStorage/bộ nhớ.
- **VI/EN đầy đủ** (392 khóa mỗi ngôn ngữ), **Light/Dark**, undo/redo (Ctrl+Z / Ctrl+Y / Shift+Z),
  Ctrl+S lưu ngay, F1 trợ giúp, phím tắt trong bảng, panel trái/phải bật/tắt được, responsive
  ≤1180 / ≤900 / ≤768 / ≤520 px.

## Cấu trúc thư mục

```
chart-studio/
├── index.html              # khung ứng dụng (toolbar, 3 view, panel, status bar)
├── style.css               # CSS riêng (bảng dữ liệu, dashboard, inspector, dialog, responsive)
├── js/
│   ├── main.js             # bootstrap, view, toolbar, panel, phím tắt, đồng bộ store
│   ├── model.js            # model dự án (usad.chart/v1), giới hạn, factory
│   ├── store.js            # ChartStore: commit/undo/redo + thao tác dữ liệu/biểu đồ/dashboard
│   ├── panels.js           # inspector biểu đồ & bảng
│   ├── dashboard.js        # dựng dashboard + widget
│   ├── dashboard-data.js   # tính KPI (giá trị, delta, sparkline)
│   ├── dialogs.js          # dự án, nhập tệp, dán, xuất, mẫu, trợ giúp
│   ├── dialogs-data.js     # làm sạch, biến đổi, thống kê, cấu hình widget
│   ├── templates.js        # 15 mẫu
│   ├── datasets.js         # 5 bộ dữ liệu mẫu
│   ├── export.js           # xuất PNG/SVG/PDF/CSV/XLSX/JSON/JSON.gz
│   ├── loader.js           # nạp lười thư viện từ _shared/vendor (không CDN)
│   ├── chart/adapter.js    # nơi duy nhất chạm API ECharts
│   ├── chart/options.js    # 31 loại biểu đồ → ECharts option
│   ├── data/               # import, clean, transform, formula, stats, table
│   └── i18n*.js            # từ điển VI/EN + khóa dùng chung
└── tests/                  # unit (node --test) + e2e (Playwright)
```

## Giới hạn đã biết

- Giới hạn: 20 bảng, 60 cột/bảng, 20.000 dòng/bảng, 40 biểu đồ, 80 widget/dashboard.
- Biểu đồ & widget chạy bằng ECharts Canvas; xuất SVG/PDF biểu đồ đơn dùng renderer SVG.
  Xuất dashboard là ảnh raster (PNG 1×–3× / PDF nhúng ảnh).
- Thống kê: variance/stddev mẫu (n−1), correlation Pearson, hồi quy bình phương nhỏ nhất.
- Công thức chỉ hỗ trợ whitelist hàm/toán tử (không thực thi JS tùy ý).
- Không đồng bộ máy chủ; xóa dữ liệu trình duyệt sẽ xóa dự án.

## Chạy & kiểm thử

Cần một static server trỏ vào thư mục gốc repo (ví dụ `http://127.0.0.1:8137/`), sau đó mở
`/tools/chart-studio/`.

```bash
node --test tests/              # 25 unit tests (formula, stats, transform, model, options, content)
node tests/e2e/smoke.mjs        # 20 kiểm tra: boot, sửa bảng, stats, loại biểu đồ, dashboard, dialog, reload
node tests/e2e/features.mjs     # 15 kiểm tra: dán CSV, sửa ô, làm sạch, group, 26 loại biểu đồ, xuất PNG/CSV, mẫu
node tests/e2e/layout.mjs       # 11 kiểm tra: tràn ngang desktop/mobile, dark theme, modal mobile
```

E2E dùng Playwright; đặt `CHART_URL` nếu server chạy địa chỉ khác. `tests/e2e/*.mjs` cần
`playwright` (đã có trong `devDependencies`; trong repo hiện tại `chart-studio/node_modules` trỏ
tới bản cài của `vector-studio` để không tải trùng).
