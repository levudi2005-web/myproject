# Database Studio E2E tests (Playwright)

Bộ kiểm thử trình duyệt thật cho `/tools/database-studio/`. Các script này **không** nằm trong
`npm test` (Node unit tests) vì cần Playwright + Chromium và một site đang chạy.

## Chuẩn bị

```sh
# Playwright là devDependency của tools/database-studio; chỉ cần tải Chromium một lần:
cd tools/database-studio
npm install
npx playwright install --with-deps chromium

# Ứng dụng phải đang được phục vụ tại https://usad.duckdns.org/tools/database-studio/
# (hoặc sửa URL trong helpers.mjs nếu chạy môi trường khác; context đã bật ignoreHTTPSErrors).
# Các script ghi tệp tải xuống vào /tmp/e2e/downloads và ảnh chụp vào /tmp/e2e/shots.
mkdir -p /tmp/e2e/downloads /tmp/e2e/shots
```

Lưu ý: các script import `./helpers.mjs` và trỏ tới fixture tại
`/var/www/usad/myproject/tools/database-studio/tests/fixtures/*.sql`.
Các script có tiền tố `e2e-` nên `npm test` (node --test) không chạy nhầm.

## Chạy

Chạy lần lượt (thứ tự quan trọng: `e2e-export` tạo tệp JSON/GZ mà `e2e-import-project` dùng lại):

```sh
cd tools/database-studio
for t in import views editing layout security storage export import-dialog import-project ui responsive storage-fallback performance; do
  node "tests/e2e/e2e-$t.mjs" || break
done
```

## E2E nền tảng (workspace + admin)

Sau khi deploy backend/Docker trên VPS, chạy thêm smoke test cho toàn bộ luồng tài khoản:

```sh
cd tools/database-studio
node tests/e2e/e2e-platform.mjs
```

Script kiểm tra: link trang chủ, trang đăng nhập user không có UI admin, đăng nhập user chuyển
thẳng tới `/workspace.html`, upload/xóa tệp trong Docker workspace 100 MB, admin bị từ chối ở
trang user, đăng nhập cổng `/admin/` riêng, admin thấy quota workspace và admin không dùng Docker.
Script đọc thông tin đăng nhập từ các tệp root-only trên VPS (không lưu mật khẩu trong repo):
`/etc/usad/admin-credentials.txt`, `/etc/usad/demo-credentials.txt`.

## Phạm vi kiểm thử

| Script | Nội dung |
| --- | --- |
| `e2e-import.mjs` | Import fixture SQL cho cả 6 DBMS: counts bảng/cột/quan hệ, parser thực tế (node-sql-parser/built-in), render node/edge, không NaN |
| `e2e-views.mjs` | Chuyển ERD/MCD/MLD/MPD/Chen: cấu trúc node/edge, ẩn FK/type, 1/N, footer index, auto-fit lần đầu |
| `e2e-editing.mjs` | Tạo bảng/cột, sửa Inspector, đồng bộ SQL, thêm quan hệ bằng dialog, drag-connect tạo cột FK, undo/redo, kéo bảng, Ctrl+D, xóa xác nhận, xung đột SQL dirty |
| `e2e-layout.mjs` | ELK auto layout (hướng DOWN), zoom/pan/fit/zoom-selection, kéo splitter, ẩn/hiện panel |
| `e2e-security.mjs` | Tên bảng/cột chứa HTML/script, quoting/round-trip, SQL lỗi không phá model, batch 20 bảng |
| `e2e-storage.mjs` | Quản lý dự án (tạo, autosave, reload, nhân bản, đổi tên, mở, xóa), IndexedDB |
| `e2e-storage-fallback.mjs` | Ẩn `indexedDB` → fallback localStorage + cảnh báo, ứng dụng vẫn hoạt động |
| `e2e-export.mjs` | Tải và kiểm tra SQL, JSON, JSON.gz, SVG, PNG, PDF, MLD, Markdown; đổi DBMS đích + cảnh báo |
| `e2e-import-dialog.mjs` | Nhập SQL dán, auto-detect chắc chắn, trường hợp MySQL/MariaDB không chắc chắn (chọn thủ công), nhập tệp `.sql` Oracle |
| `e2e-import-project.mjs` | Nhập dự án JSON + gzip, nút auto-detect trên SQL panel, format SQL, hộp thoại Trợ giúp, trang licenses |
| `e2e-ui.mjs` | Empty state, context menu, Esc đóng modal, Light/Dark, VI/EN + localStorage |
| `e2e-responsive.mjs` | 1920×1080, 1366×768, 1024×768, 768×1024, 390×844 (không tràn ngang, canvas dùng được), mobile tabs |
| `e2e-performance.mjs` | 100 bảng / 200 câu lệnh / 99 FK: thời gian parse + render, ELK layout 100 bảng, kéo bảng |

Kết quả lần chạy gần nhất: **tất cả PASS** (xem báo cáo trong `../README.md`).
