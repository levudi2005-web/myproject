# USaD

USaD có trang chủ giới thiệu các công cụ thiết kế, trang đăng nhập người dùng tại `/auth.html` và không gian làm việc tại `/workspace.html`. Giao diện hỗ trợ tiếng Việt/tiếng Anh, chủ đề sáng/tối, đăng nhập, đăng ký và khôi phục mật khẩu. Biểu mẫu xác thực gọi API Node.js tại `/api/...` (thư mục `server/`) lưu dữ liệu trong MariaDB (schema `usad` trên VPS); không còn chế độ mô phỏng khi API không khả dụng. Mỗi tài khoản người dùng được cấp một Docker workspace riêng giới hạn 100 MB; tài khoản quản trị dùng cổng `/admin/` riêng và không sử dụng Docker. Footer chuyên nghiệp xuất hiện đồng nhất trên mọi trang công khai (trang chủ, đăng nhập, giới thiệu, pháp lý, thông báo, hỗ trợ); trang workspace và cổng quản trị có bố cục riêng, không dùng footer công khai. Hệ thống có Legal Center công khai, Consent Center lưu lịch sử đồng ý và hỗ trợ đăng nhập Google, Facebook, GitHub, Discord.

## Công nghệ

- Frontend: HTML5, CSS3 và JavaScript thuần.
- Backend: Node.js 18 (thư mục `server/`, không dùng framework), MariaDB 10.11 với connector `mariadb` và `bcryptjs`.
- Biểu mẫu đăng nhập/đăng ký/khôi phục gửi JSON tới `/api/auth/...`; mật khẩu chỉ lưu dạng hash bcrypt, OTP lưu dạng HMAC-SHA-256, token phiên lưu dạng SHA-256. Ngôn ngữ và chủ đề vẫn lưu trong `localStorage`. Chi tiết API, cấu hình và vận hành xem `server/README.md`.
- Dữ liệu nằm trong MariaDB `usad` (53 bảng, 3 view trên VPS hiện tại: baseline trong `database/` + migration V001–V007 cho hardening, workspace, OAuth, Legal Center/Consent và đồng bộ băm Cookie Policy).

## Cấu trúc

```text
index.html
auth.html
workspace.html           # Không gian làm việc: tài khoản + Docker workspace 100 MB + tệp
admin/index.html         # Cổng quản trị riêng (không liên kết từ trang người dùng)
about.html
terms.html
privacy.html
cookies.html
notifications.html
support.html
css/usad.css             # Design system dùng chung (tokens, dark mode, utilities, animation)
css/style.css            # Giao diện đăng nhập/đăng ký/khôi phục + OAuth
css/about.css            # Giao diện trang chủ
css/footer.css
css/info.css
css/dashboard.css        # Giao diện workspace và admin
js/effects.js            # Canvas 2D effects, scroll reveal, counters, tilt, mobile nav
js/github-auth.js
js/about.js
js/info.js
js/workspace.js
tests/footer.test.js
tests/registration.test.js
tests/backend.test.js
tests/platform.test.js
server/                  # API Node.js + kết nối MariaDB (xem server/README.md)
server/oauth-service.js  # OAuth 2.0 / OpenID Connect: Google, Facebook, GitHub, Discord (PKCE, state HMAC)
server/consent-service.js # Consent ledger: consent_records + consent_history (append-only)
server/account-deletion-service.js # Yêu cầu xóa dữ liệu cá nhân, xóa thật + duyệt ở admin
OAUTH_SETUP.md # Hướng dẫn lấy chứng chỉ và cấu hình đăng nhập xã hội
server/.env.example      # Mẫu biến môi trường đầy đủ (không chứa secret thật)
server/workspace/        # Dockerfile image workspace tối giản (Alpine, non-root)
database/                # Script SQL, migration, seed tài khoản và tài liệu thiết kế CSDL
tools/database-studio/   # Database Studio chạy client-side (xem tools/database-studio/README.md)
tools/diagram-studio/    # Diagram Studio chạy client-side (xem tools/diagram-studio/README.md)
tools/_shared/           # CSS/JS dùng chung cho các studio và vendor đã pin
logo.png
logo and words.png
README.md
```

Trang chủ dùng minh họa SVG nội tuyến, hiệu ứng Canvas 2D nhẹ (`js/effects.js`) và tận dụng các tài sản hình ảnh có sẵn trong repo (`logo.png`, `logo and words.png`) — không phụ thuộc thư viện ảnh/CDN bên ngoài. Toàn bộ trang dùng chung design system `css/usad.css` (token màu, dark mode thật, glassmorphism, animation tôn trọng `prefers-reduced-motion`).

## Quy chuẩn kiểu chữ

Toàn bộ chữ hiển thị trong dự án sử dụng **Barlow Semi Condensed** để tạo cảm giác cao, gọn và thon hơn. Quy chuẩn này áp dụng thống nhất cho trang chủ, trang đăng nhập/đăng ký, các trang thông tin, tiêu đề, nội dung, liên kết, nút bấm và trường nhập liệu.

- Font được nạp từ Google Fonts trong `css/usad.css` (design system dùng chung, được `css/about.css`, `css/style.css`, `css/info.css`, `css/dashboard.css` và `css/footer.css` import). Khi thêm trang mới, hãy dùng `css/usad.css` để giao diện tiếp tục đồng nhất.
- Các trọng lượng được khai báo gồm 400, 500, 600, 700 và 800. Hãy chọn trọng lượng phù hợp với cấp bậc nội dung thay vì thêm một font-family khác cho từng thành phần.
- Các phần tử giao diện nên kế thừa font từ `body` (đặc biệt là nút bấm và trường nhập liệu). Không đặt font riêng cho chữ giao diện trong component hoặc stylesheet mới; nếu cần ngoại lệ, chỉ áp dụng cho logo/wordmark để giữ nguyên nhận diện thương hiệu.
- Logo và wordmark hiện có là tài sản hình ảnh riêng, không thay thế hoặc dựng lại bằng Barlow Semi Condensed. Những ký hiệu/biểu tượng mang nhận diện thương hiệu cũng cần giữ đúng hình dạng.
- Nếu Google Fonts không tải được, trình duyệt sẽ dùng font sans-serif dự phòng; kiểu chữ dự phòng có thể khác đôi chút giữa các hệ điều hành.

## Quy chuẩn header toàn website

Header phải luôn cố định ở đầu màn hình trên tất cả trang, kể cả khi người dùng cuộn nội dung hoặc sử dụng chức năng. Quy tắc này áp dụng cho trang chủ (`.site-header`), trang đăng nhập (`.auth-topbar` và điều khiển ngôn ngữ/chủ đề), trang tổng quan/admin (`.dash-header`) cùng các trang thông tin (`.info-header`). Chỉ phần header được cố định; nội dung, biểu mẫu và footer vẫn cuộn bình thường. Header cần gọn, mỏng, không che nội dung và hoạt động tốt trên màn hình nhỏ. Quy tắc nằm trong các stylesheet `css/about.css`, `css/style.css` và `css/info.css`.

## Luồng và chức năng

- Chuyển đổi tiếng Việt/tiếng Anh và giao diện sáng/tối.
- Footer chuyên nghiệp dùng chung trên mọi trang công khai, gồm 5 khu vực (thương hiệu + phiên bản + HTTPS, Giới thiệu, Pháp lý, Thông báo, Hỗ trợ & liên hệ), tự cập nhật năm, hiển thị ngôn ngữ hiện tại, sao chép thông tin liên hệ và mở Consent Center từ nút Cookie Preferences. Trang workspace và admin không dùng footer công khai.
- Legal Center (Điều khoản, Quyền riêng tư, Cookie, Session & bảo mật, Xóa dữ liệu cá nhân), Consent Center và kênh liên hệ (`levudi2005@gmail.com`, `0829893181`) đã được cập nhật; nội dung đối chiếu nguyên tắc Luật BDTTPCN 91/2025/QH15 và Nghị định 356/2025/NĐ-CP nhưng chưa phải chứng nhận tuân thủ — chủ dự án cần rà soát với tư vấn pháp lý trước khi phát hành chính thức.
- Trang chủ giới thiệu Database Studio, Diagram Studio, Vector Studio và Chart Studio; nút bắt đầu mở `/workspace.html` (chuyển tới đăng nhập nếu chưa có phiên), thẻ Database Studio mở trực tiếp `/tools/database-studio/`, thẻ Diagram Studio mở trực tiếp `/tools/diagram-studio/`, hai thẻ còn lại mở workspace. Khu vực **Thư viện** (`#gallery`) trưng bày 4 minh họa SVG gốc cho sơ đồ, dashboard, ấn phẩm vector và lược đồ dữ liệu với hiệu ứng hover/reveal, có bản địa hóa VI/EN.
- Nhập tên đăng nhập, nhập mật khẩu và hiện/ẩn mật khẩu.
- Nút đăng nhập gửi `POST /api/auth/login`; thành công sẽ tạo phiên trong `auth_sessions` và cookie `usad_session` (hoặc 30 ngày khi chọn “Ghi nhớ tôi”), đồng thời khởi động Docker workspace 100 MB của tài khoản và chuyển thẳng tới `/workspace.html` (hoặc tham số `next` an toàn).
- Tài khoản có vai trò `admin`/`super_admin` bị từ chối tại `POST /api/auth/login` (`403 admin_portal_required`); trang `/auth.html` không có biểu mẫu hay liên kết đăng nhập quản trị. Admin đăng nhập tại cổng riêng `/admin/` qua `POST /api/admin/login`.
- Màn hình đăng ký kiểm tra trường bắt buộc, email, độ mạnh/độ khớp mật khẩu rồi gửi `POST /api/auth/register`; tài khoản mới ở trạng thái `pending_verification`.
- Màn hình khôi phục mật khẩu gọi `/api/auth/password/forgot`, xác thực OTP và đặt lại mật khẩu qua `/api/auth/password/reset`.
- Các nút Google, Facebook, GitHub và Discord trên đăng nhập/đăng ký gọi luồng OAuth 2.0 / OpenID Connect thật (`/api/auth/oauth/{provider}/start` → callback), dùng state HMAC + cookie HttpOnly, PKCE S256 cho Google/Discord, xác minh ID token Google qua JWKS, xác minh token Facebook qua `debug_token`, lấy email đã xác minh từ GitHub `/user/emails` và Discord `verified`, tạo hoặc liên kết `user_external_identities` và phiên người dùng. Không tạo email giả: thiếu email đã xác minh sẽ báo `oauth_email_missing`. Khi chưa điền client ID/secret, nút hiển thị trạng thái “chưa được cấu hình”. Xem hướng dẫn lấy chứng chỉ tại `OAUTH_SETUP.md` và mẫu biến môi trường `server/.env.example`.
- Trang `/workspace.html` có thẻ **Tài khoản liên kết** để xem, liên kết và hủy liên kết Google/Facebook/GitHub/Discord (`GET /api/auth/linked-accounts`, `POST|DELETE /api/auth/oauth/{provider}/link`); không thể hủy liên kết phương thức đăng nhập cuối cùng.
- Sau khi đăng ký, người dùng nhập OTP 6 số đã tạo trong `auth_challenges` (HMAC-SHA-256, hạn 5 phút, tối đa 5 lần thử); xác thực thành công sẽ kích hoạt tài khoản. Chưa có dịch vụ gửi email nên API trả OTP trong trường `devOtp` khi bật `USAD_OTP_DEV_MODE=1`.
- Khi API không khả dụng, biểu mẫu hiển thị lỗi kết nối; không tạo tài khoản hay đăng nhập giả trong `localStorage`.
- Liên kết tạo tài khoản, quên mật khẩu và quay lại đăng nhập chuyển giữa các màn hình tĩnh bằng URL hash.
- Khối đăng nhập, đăng ký và khôi phục mật khẩu dùng bố cục tập trung, sạch và nhất quán.
- Giao diện tương thích màn hình nhỏ, cho phép cuộn dọc khi nội dung vượt chiều cao cửa sổ và tôn trọng cài đặt giảm chuyển động.
- Biểu mẫu dùng `method="post"` và chặn submit trong JavaScript; nếu URL có tham số `username` hoặc `password`, trang xóa các tham số đó khi khởi tạo.

## Database Studio (`/tools/database-studio/`)

Database Studio là công cụ thiết kế cơ sở dữ liệu chạy hoàn toàn trong trình duyệt, đặt tại
`tools/database-studio/` và phục vụ tại `https://usad.duckdns.org/tools/database-studio/`
(không cần đăng nhập, không có backend riêng, không gửi SQL/sơ đồ lên server).

- Nhập SQL DDL cho 6 DBMS (PostgreSQL, MariaDB, MySQL, Oracle Database, Microsoft SQL Server, SQLite),
  tự nhận diện DBMS (hỏi xác nhận khi không chắc chắn), báo lỗi/cảnh báo theo câu lệnh và số dòng.
- Thư viện 5 schema mẫu (thương mại điện tử, blog/CMS, trường học, nhân sự, phòng khám) nạp thành dự án mới chỉ với một cú nhấp.
- Sơ đồ SVG tương tác (zoom/pan, kéo bảng, chọn nhiều, kéo cột để tạo khóa ngoại, menu ngữ cảnh, undo/redo),
  tự động bố trí bằng ELK, 5 chế độ xem ERD/MCD/MLD/MPD/Chen, inspector sửa bảng/cột/quan hệ.
- Đồng bộ hai chiều SQL ↔ sơ đồ trên một canonical model, sinh SQL riêng cho từng DBMS kèm cảnh báo chuyển đổi,
  định dạng SQL bằng sql-formatter, validation đầy đủ.
- Lưu dự án cục bộ bằng Dexie/IndexedDB (tự động lưu, khôi phục sau reload, quản lý nhiều dự án, fallback localStorage),
  xuất/nhập SQL, JSON, JSON gzip, SVG, PNG, PDF, MLD, Markdown.
- Giao diện đồng bộ với USaD (Barlow Semi Condensed, VI/EN, Light/Dark) và bố cục responsive có tab riêng cho mobile.
- Thư viện mã nguồn mở pinned trong `tools/database-studio/vendor/` kèm trang `licenses.html`;
  tài liệu kiến trúc, phạm vi cú pháp từng DBMS và giới hạn xem `tools/database-studio/README.md`.

```sh
cd tools/database-studio
npm install        # devDependencies: fake-indexeddb, playwright (chỉ dùng cho test)
npm test           # 67 unit tests (node --test tests/)
```

E2E Playwright nằm trong `tools/database-studio/tests/e2e/` (xem README tại đó; cần `npx playwright install chromium`).
Nginx đã chặn `/tools/database-studio/tests/` và `/tools/database-studio/node_modules/` khỏi web.

## Diagram Studio (`/tools/diagram-studio/`)

Diagram Studio là công cụ vẽ sơ đồ chạy hoàn toàn trong trình duyệt, đặt tại `tools/diagram-studio/`
và phục vụ tại `https://usad.duckdns.org/tools/diagram-studio/` (không cần đăng nhập, không có backend
riêng, không upload sơ đồ hay tệp lên máy chủ). Trang chủ và workspace đều liên kết trực tiếp tới Studio.

- 44 hình trong 5 nhóm (general, flowchart, UML, network, BPMN) và 16 mẫu sơ đồ (flowchart, decision tree,
  mind map, org chart, network, use case, class diagram, BPMN, cloud, roadmap, SWOT, sequence, fishbone,
  customer journey, strategy pyramid, blank) có nhãn VI/EN.
- Khung vẽ SVG tương tác: grid/snap, zoom 15%–300%, pan, marquee, kéo/resize, nối cạnh bằng handle,
  nhãn nhiều dòng, sửa nhãn trực tiếp, menu chuột phải, minimap, undo/redo 100 bước.
- Inspector thuộc tính, align/distribute, layer, tự động bố trí bằng dagre (4 hướng, fallback tất định).
- Lưu nhiều dự án cục bộ bằng Dexie/IndexedDB (tự động lưu, khôi phục sau reload, fallback localStorage);
  nhập/xuất JSON, JSON gzip, SVG, PNG (1×/2×/3×) và PDF vector; giới hạn nhập 2 MB / 4000 node / 8000 cạnh.
- Giao diện đồng bộ USaD (Barlow Semi Condensed, VI/EN, Light/Dark), responsive mobile/tablet;
  thư viện vendor dùng chung trong `tools/_shared/vendor/` kèm trang `licenses.html`.
- Chi tiết tính năng, định dạng `usad.diagram/v1` và hướng dẫn kiểm thử xem `tools/diagram-studio/README.md`.

```sh
cd tools/diagram-studio
npm install        # devDependencies: fake-indexeddb, playwright (chỉ dùng cho test)
npm test           # 66 unit tests (node --test tests/)
```

E2E Playwright nằm trong `tools/diagram-studio/tests/e2e/` (xem README Studio; đặt `DIAGRAM_URL` khi chạy local,
cần `npx playwright install chromium`). Nginx cần chặn `/tools/diagram-studio/tests/` và
`/tools/diagram-studio/node_modules/` tương tự Database Studio.

## Tài khoản, Docker workspace 100 MB và cổng quản trị

- **Tài khoản người dùng** (`admin` bị loại trừ): mỗi tài khoản có một container Docker riêng
  (`usad-ws-<user_id>`, image `usad-workspace:1.0`, Alpine ~12 MB) chạy non-root `1000:1000`,
  root filesystem read-only, không có mạng, `--memory=100m`, `--pids-limit=64`, `--cap-drop ALL`.
- **Ổ đĩa 100 MB**: mỗi tài khoản có một ảnh ext4 riêng `user-<id>.img` kích thước đúng
  100 MiB (hard limit), được gắn qua Docker volume local + loop device ổn định
  (`user-<id>.loop`). Backend thực hiện mọi thao tác tệp bằng `docker exec` trong container;
  giới hạn tải lên mỗi tệp là 16 MB, tổng dung lượng vượt 100 MB bị từ chối (`413`).
- **Admin không dùng Docker**: tài khoản `admin`/`super_admin` không được tạo container hay
  volume; API workspace trả `403 admin_no_workspace`. Admin chỉ quản lý tại cổng riêng
  `/admin/` (cookie `usad_admin_session`, `Path=/api/admin`, `SameSite=Strict`, phiên 4 giờ,
  rate limit riêng, bắt buộc header `X-USaD-Admin: 1` cho thao tác ghi).
- **Đăng nhập xong dùng ngay**: `POST /api/auth/login` của người dùng tự tạo/khởi động workspace
  và trả thông tin workspace; trang `/auth.html` chuyển tới `/workspace.html` (hoặc `next` hợp lệ).
  `/workspace.html` hiển thị tài khoản, trạng thái container, thanh dung lượng 100 MB, quản lý tệp
  và nút mở Database Studio / Diagram Studio.
- **Tài khoản thực tế**: `database/10_seed_accounts.sql` nạp `admin` (admin) và `demo_user` (user)
  với bcrypt hash, hồ sơ, vai trò và chấp thuận chính sách; `database/11_workspaces_and_admin.sql`
  thêm `session_scope` và bảng `user_workspaces`. Mật khẩu thực tế không nằm trong repo; trên VPS
  được lưu trong `/etc/usad/admin-credentials.txt` và `/etc/usad/demo-credentials.txt` (quyền `600`).

```sh
# Cài Docker (Ubuntu) và build image workspace
apt-get install -y docker.io
docker build -t usad-workspace:1.0 server/workspace

# Áp migration (V001–V007; V006 tạo bảng consent/deletion + policy 2026-12-21, V007 đồng bộ băm Cookie Policy) + seed tài khoản (idempotent)
mysql < database/11_workspaces_and_admin.sql
mysql < database/10_seed_accounts.sql
```

Biến môi trường workspace/admin nằm trong `/etc/usad/backend.env` (xem `server/README.md`);
`usad-backend.service` được cấp quyền ghi `/run/docker.sock` và `/var/lib/usad`.

## Chạy dự án

Mở `index.html` trong trình duyệt hoặc chạy máy chủ tĩnh tại thư mục dự án:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Sau đó mở <http://localhost:8000>.

Chạy backend API (cần MariaDB đã có schema `usad`, Docker daemon đang chạy và image workspace đã build):

```sh
cd server
npm install --omit=dev
USAD_HMAC_SECRET="$(openssl rand -hex 32)" USAD_OTP_DEV_MODE=1 node index.js
```

Trên VPS, backend chạy nền bằng `usad-backend.service` và được Nginx proxy tại `/api/`
(xem `server/README.md`).

Chạy kiểm thử bằng Node.js tích hợp sẵn:

```sh
node --test tests/          # 51 test: footer/legal/consent, đăng ký, backend, OAuth, nền tảng/workspace
cd tools/database-studio && npm test   # 63 test Database Studio
cd tools/diagram-studio && npm test    # 60 test Diagram Studio
```
