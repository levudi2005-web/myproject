# USaD — Cấu trúc và chức năng

Tài liệu này mô tả các trang, stylesheet, script và tài sản chính của USaD. Frontend là HTML, CSS và JavaScript thuần; phần xác thực gọi API Node.js (`server/`) lưu dữ liệu trong MariaDB `usad` trên VPS. Khi API không khả dụng, giao diện hiển thị lỗi kết nối (không còn chế độ mô phỏng).

## 1. Cấu trúc thư mục

```text
myproject/
├── index.html                 # Trang chủ
├── auth.html                  # Đăng nhập, đăng ký và khôi phục mật khẩu (người dùng)
├── workspace.html             # Không gian làm việc: tài khoản + Docker workspace 100 MB + tệp
├── admin/index.html           # Cổng quản trị riêng cho admin (không dùng Docker)
├── about.html                 # Giới thiệu USaD
├── terms.html                 # Điều khoản sử dụng (Legal Center)
├── security-policy.html       # Chính sách Session và bảo mật
├── data-deletion.html         # Yêu cầu xóa dữ liệu cá nhân + hủy liên kết OAuth
├── privacy.html               # Thông tin quyền riêng tư
├── cookies.html               # Thông tin lưu trữ và cookie
├── notifications.html         # Thông báo, cập nhật và thay đổi chính sách
├── support.html               # Hướng dẫn và thông tin hỗ trợ
├── css/
│   ├── usad.css               # Design system dùng chung: tokens, dark mode, utilities, animation
│   ├── about.css              # Giao diện trang chủ
│   ├── style.css              # Giao diện trang xác thực
│   ├── info.css               # Giao diện dùng chung cho các trang thông tin
│   ├── dashboard.css          # Giao diện workspace (KPI, Studio, tệp, chuông thông báo, cảnh báo 80%)
│   ├── admin.css              # Giao diện riêng cổng quản trị: sidebar, KPI, biểu đồ, modal chi tiết
│   ├── footer.css             # Footer công khai dùng chung (5 khu vực)
│   └── consent.css            # Consent Center (banner + hộp thoại tùy chọn)
├── assets/illustrations/      # 4 minh họa 2D SVG: database.svg, diagram.svg, vector.svg, chart.svg
├── js/
│   ├── effects.js             # Canvas 2D effects, scroll reveal, counters, tilt, mobile nav
│   ├── about.js               # Ngôn ngữ và chủ đề trên trang chủ
│   ├── github-auth.js         # Điều hướng, biểu mẫu xác thực và nút OAuth
│   ├── workspace.js           # Không gian làm việc: quota, tệp, tổng quan, chuông thông báo, đăng xuất
│   ├── presence.js            # Heartbeat hiện diện/chức năng dùng chung cho workspace + 4 Studio
│   └── info.js                # Ngôn ngữ, chủ đề và thao tác ngoài nội dung trang thông tin
├── admin/
│   ├── index.html             # Cổng quản trị riêng: đăng nhập thẻ CSC/MMD, sidebar 6 khu vực
│   ├── admin.css              # Giao diện command center
│   └── admin.js               # Dashboard, người dùng, giám sát, bảo mật/audit, thông báo, insights
├── tests/
│   ├── footer.test.js         # Kiểm tra liên kết footer và cấu trúc trang
│   ├── registration.test.js   # Kiểm tra biểu mẫu đăng ký và đặc tả tài khoản
│   ├── backend.test.js        # Kiểm tra validation, HMAC, bcrypt, kết nối DB
│   ├── oauth.test.js          # Kiểm tra OAuth state, PKCE, authorize URL, tài liệu cấu hình
│   ├── legal.test.js          # Kiểm tra Legal Center, policy version, consent/deletion backend
│   ├── command-center.test.js # Giám sát host, thẻ CSC/MMD, presence, endpoint admin mới
│   └── platform.test.js       # Kiểm tra workspace 100 MB, admin riêng, seed/RBAC, giao diện
├── server/                    # API Node.js + MariaDB (xem server/README.md)
├── server/monitoring-service.js # CPU/RAM/ổ đĩa VPS, workspace, Docker; cảnh báo 80%/90%
├── server/admin-card-service.js # Thẻ bảo mật admin CSC 4 số + MMD 6 số (HMAC-SHA-256)
├── server/presence-service.js   # Heartbeat chức năng, online/offline, thống kê sử dụng
├── server/security-event-service.js # Sự kiện bảo mật, dò mật khẩu, đa phiên
├── server/oauth-service.js    # Google / Facebook / GitHub / Discord OAuth 2.0 + PKCE
├── server/consent-service.js  # Consent records + append-only history
├── server/account-deletion-service.js # Yêu cầu xóa dữ liệu cá nhân thật
├── OAUTH_SETUP.md # Hướng dẫn lấy chứng chỉ và cấu hình OAuth
├── server/workspace/Dockerfile # Image workspace Alpine non-root
├── database/                  # Script SQL, migration và tài liệu thiết kế CSDL
├── logo.png                   # Biểu tượng trang/fav icon
├── logo and words.png         # Logo kèm wordmark
├── README.md                  # Giới thiệu dự án và quy chuẩn giao diện
└── di.md                      # Tài liệu cấu trúc và chức năng này
```

## 2. Các trang và thành phần giao diện

### `index.html` — Trang chủ

- **Header:** logo, chọn tiếng Việt/tiếng Anh và chủ đề sáng/tối. Header cố định ở đầu màn hình khi cuộn.
- **Hero:** giới thiệu USaD; nút chính mở trang đăng nhập, nút phụ cuộn đến danh sách công cụ.
- **Các công cụ:** bốn thẻ Database Studio, Diagram Studio, Vector Studio và Chart Studio. Thẻ Database Studio mở trực tiếp `/tools/database-studio/`, thẻ Diagram Studio mở trực tiếp `/tools/diagram-studio/`; hai thẻ còn lại mở `/workspace.html`. Nút bắt đầu cũng mở `/workspace.html` (chuyển tới `/auth.html?next=...` nếu chưa đăng nhập).
- **Ưu điểm:** trình bày ba điểm nổi bật của nền tảng.
- **Footer:** nhóm liên kết Giới thiệu, Pháp lý, Thông báo và Hỗ trợ; logo và bản quyền. Các nhóm liên kết được căn giữa.
- Minh họa 4 Studio dùng bộ SVG 2D riêng trong `assets/illustrations/` (phong cách UI-card đồng nhất, không dùng ảnh AI).

### `auth.html` — Đăng nhập, đăng ký và khôi phục

- **Header cố định:** logo cùng các nút ngôn ngữ/chủ đề luôn ở đầu màn hình; phần biểu mẫu cuộn độc lập.
- **Đăng nhập:** tên đăng nhập/email, mật khẩu, hiện/ẩn mật khẩu, lựa chọn “Ghi nhớ tôi” và phản hồi trạng thái thực từ API.
- **Đăng ký:** tên đăng nhập, email, mật khẩu, xác nhận mật khẩu và checkbox đồng ý với chính sách/điều khoản. Mỗi trường có chú thích quy tắc ngay bên dưới và kiểm tra trực tiếp (3–32 ký tự cho username; mật khẩu ≥ 12 ký tự gồm hoa/thường/số/ký tự đặc biệt), báo lỗi cụ thể khi thiếu.
- **Khôi phục mật khẩu:** các bước nhập email, nhập OTP sáu số và đặt lại mật khẩu, gọi API `/api/auth/password/forgot`, `/api/auth/password/verify-otp`, `/api/auth/password/reset`. Chưa có dịch vụ gửi email nên OTP được trả trong `devOtp` khi bật `USAD_OTP_DEV_MODE=1`.
- **Đăng nhập mạng xã hội:** Google, Facebook, GitHub và Discord gọi `/api/auth/oauth/{provider}/start`; trạng thái bật/tắt lấy từ `/api/auth/oauth/providers`. Khi chưa cấu hình client ID/secret, nút báo “chưa được cấu hình”. X đã bị loại bỏ.
- Các màn hình đăng nhập, đăng ký và khôi phục chuyển đổi bằng URL hash như `#signup` và `#forgot-password`; nút Back/Forward của trình duyệt được đồng bộ với màn hình.
- Footer trên trang này giống footer trang chủ.
- Tài khoản thật được tạo qua API: `users`, `user_credentials` (hash bcrypt), `user_roles`, `auth_challenges` (OTP HMAC-SHA-256), `auth_sessions` (SHA-256 token), `login_events`, `audit_logs`, `user_policy_acceptances`; OAuth lưu liên kết tại `user_external_identities`. Đăng nhập thành công đặt cookie `usad_session` (HttpOnly, Secure, SameSite=Lax). Khi API không khả dụng, biểu mẫu hiển thị lỗi kết nối; không tạo tài khoản cục bộ.

### Các trang thông tin

`about.html`, `terms.html`, `privacy.html`, `cookies.html`, `security-policy.html`, `data-deletion.html`, `notifications.html` và `support.html` dùng chung bố cục trong `css/info.css` và footer công khai.

- Các trang này có footer công khai dùng chung; điều hướng nhanh về trang chủ/công cụ nằm trong header.
- **Header cố định:** logo, liên kết về trang chủ/công cụ và điều khiển ngôn ngữ/chủ đề.
- **Thẻ nội dung:** tiêu đề, mô tả, thông báo phạm vi và các mục nội dung của từng trang.
- Bấm vùng nền bên ngoài thẻ nội dung sẽ quay về trang trước; nếu không có trang trước, trang chủ được mở. Liên kết, nút và phần nội dung không kích hoạt thao tác thoát này.
- **Giới thiệu:** mô tả nền tảng hoàn chỉnh, bốn Studio, workspace 20 GB, bảo mật và OAuth.
- **Điều khoản:** điều khoản sử dụng áp dụng cho website, tài khoản, nội dung và hỗ trợ.
- **Bảo mật:** dữ liệu tài khoản, OAuth, MFA, audit log, quyền truy cập và liên hệ quyền riêng tư.
- **Cookie/Consent:** cookie phiên `usad_session`, `usad_device`, `usad_oauth_state`, `usad_admin_session`; lưu trữ tùy chọn chỉ bật khi đồng ý; Consent Center ghi lịch sử vào `consent_records`/`consent_history`.
- **Session & bảo mật:** mô tả phiên, OAuth, MFA/thẻ bảo mật, audit chain và hạ tầng Docker.
- **Xóa dữ liệu cá nhân:** hủy liên kết Google/Facebook/GitHub/Discord, xóa dữ liệu OAuth và gửi yêu cầu xóa tài khoản/dữ liệu (duyệt tại cổng quản trị).
- **Thông báo:** thông báo hệ thống, cập nhật phiên bản và thay đổi chính sách.
- **Hỗ trợ:** hướng dẫn sử dụng, xử lý sự cố và liên hệ `levudi2005@gmail.com` / `0829893181`.
- Các trang này là nội dung tĩnh, đã được cập nhật theo hướng sản phẩm thương mại; nên rà soát pháp lý trước khi phát hành chính thức.

## 3. Vai trò của stylesheet

- `css/usad.css` chứa design system dùng chung: token màu light/dark, glassmorphism, utilities, animation, `prefers-reduced-motion`; được các stylesheet trang import.
- `css/about.css` định dạng trang chủ, hero 2D, cửa sổ sản phẩm, thẻ công cụ, overview, bento, workflow, bảo mật và CTA.
- `css/style.css` định dạng trang xác thực split-screen, các trường nhập, trạng thái biểu mẫu, OTP, nút OAuth và header cố định.
- `css/info.css` định dạng sáu trang thông tin, thẻ nội dung, header cố định và bố cục responsive.
- `css/dashboard.css` định dạng workspace tổng quan (KPI, Studio, tệp, thông báo) và cổng quản trị.
- `css/footer.css` định dạng footer công khai dùng chung; `css/consent.css` định dạng banner/hộp thoại Consent Center.
- Font chữ giao diện dùng **Barlow Semi Condensed**; logo và ký hiệu nhận diện được giữ nguyên. Nếu font ngoài không tải được, CSS dùng sans-serif dự phòng.
- Quy tắc về font và header được ghi chi tiết trong `README.md`.

## 4. Vai trò của JavaScript

### `js/about.js`

- Chuyển nội dung trang chủ giữa tiếng Việt và tiếng Anh.
- Chuyển giao diện sáng/tối.
- Lưu lựa chọn ngôn ngữ (`usad_language`) và chủ đề (`usad_theme`) trong `localStorage` khi mục Preferences được đồng ý (mặc định không lưu).

### `js/github-auth.js`

- Điều khiển các màn hình đăng nhập, đăng ký và khôi phục mật khẩu dựa trên hash.
- Cập nhật nội dung tiếng Việt/tiếng Anh, chủ đề và thuộc tính trạng thái truy cập như `aria-pressed`.
- Hiện/ẩn mật khẩu, kiểm tra dữ liệu biểu mẫu và gọi API `/api/auth/...` (`apiRequest`, `tryApi`).
- Luồng đăng ký: `POST /api/auth/register` → nhập OTP 6 số → `POST /api/auth/verify-otp`; gửi lại OTP qua `/api/auth/resend-otp` (cooldown 60 giây).
- Luồng đăng nhập: `POST /api/auth/login` (cookie `usad_session`), kiểm tra phiên bằng `GET /api/auth/session` khi tải trang.
- Luồng khôi phục: `/api/auth/password/forgot` → `/api/auth/password/verify-otp` → `/api/auth/password/reset`.
- Nếu API không khả dụng, script hiển thị lỗi kết nối; không tạo tài khoản hay đăng nhập cục bộ.
- Các nút mạng xã hội gọi `/api/auth/oauth/providers` để biết trạng thái bật/tắt, rồi chuyển tới `/api/auth/oauth/{provider}/start?next=...`; lỗi callback hiển thị qua `?oauth_error=...`.

### `js/effects.js`

- Canvas 2D particles/flow lines cho hero/auth/dashboard, tự tạm dừng khi off-screen hoặc tab ẩn, tôn trọng `prefers-reduced-motion`.
- Scroll reveal, animated counters, tilt nhẹ và mobile nav toggle; dùng chung cho các trang public.

### `js/info.js`

- Dùng chung cho các trang thông tin.
- Cập nhật ngôn ngữ, tiêu đề trang và chủ đề; lưu lựa chọn vào `localStorage`.
- Trên các trang thông tin, xử lý bấm vùng ngoài thẻ nội dung để quay lại trang trước hoặc về trang chủ khi không có lịch sử phù hợp.

## 5. Tài sản và kiểm thử

- `logo.png` được dùng làm favicon; `logo and words.png` dùng làm logo/wordmark trong giao diện.
- `tests/footer.test.js` kiểm tra footer chỉ xuất hiện ở trang chủ và trang xác thực, đích liên kết tồn tại, các trang thông tin có điều khiển ngôn ngữ/chủ đề và hành vi lưu lựa chọn.
- `tests/registration.test.js` kiểm tra các trường đăng ký, bước OTP, cooldown và đặc tả đăng ký trong `database/`.
- `tests/backend.test.js` kiểm tra validation, HMAC-SHA-256, bcrypt, rate limit và kết nối MariaDB `usad` qua socket (bỏ qua nếu không có socket).
- `tests/oauth.test.js` kiểm tra state HMAC, PKCE, next path, authorize URL, trạng thái provider và tài liệu cấu hình OAuth.
- Chạy kiểm thử bằng Node.js:

```sh
node --test tests/
```

## 6. Chạy website cục bộ

Có thể chạy một máy chủ tĩnh tại thư mục dự án:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Sau đó mở <http://127.0.0.1:8000>. Khi triển khai trên VPS hiện tại, Nginx phục vụ trực tiếp thư mục dự án; không cần bước build frontend.

## 7. Backend và cơ sở dữ liệu trên VPS

- Backend Node.js nằm ở `server/`, chạy bằng systemd (`usad-backend.service`), nghe `127.0.0.1:3000`, cấu hình trong `/etc/usad/backend.env`.
- Backend kết nối MariaDB `usad` bằng `root@localhost` không mật khẩu qua Unix socket `/run/mysqld/mysqld.sock` (đúng cơ chế `unix_socket` đang bật trên VPS).
- Nginx proxy `/api/` tới backend và chặn phục vụ tĩnh `server/`, `database/`, `tests/` cùng các tệp `.md`, `.sql`, `.py`, `.json`, `.env`.
- Schema `usad` gồm 50 bảng (sau migration V004), 70+ khóa ngoại, 3 view; tạo bằng các script `database/01..06`, `database/09_policy_versions.sql` và các migration trong `database/migrations/` (V004 đã áp dụng trên VPS).
- API command center mới: `/api/presence/heartbeat`, `/api/admin/users/activity`, `/api/admin/users/delete`, `/api/admin/notifications` (GET/POST), `/api/admin/insights`, `/api/admin/security-events`, `/api/admin/security-card/issue|status`; đăng nhập admin nhận thêm `cscCode` (4 số) + `mmdCode` (6 số) và trả `cardRequired` khi thiếu.
- Nginx dùng `auth_request = /_usad_auth` trỏ `/api/auth/session` để chặn khách chưa đăng nhập truy cập `/workspace.html` và toàn bộ `/tools/` (redirect 302 về `/auth.html?next=...`); cookie admin scoped `/api/admin` không thể dùng cho khu vực người dùng.
- Cổng admin có 6 khu vực: Tổng quan (CPU/RAM/ổ đĩa/VPS/Docker, kho 20 GB, biểu đồ đăng nhập 24h), Người dùng (online/offline, chức năng đang dùng, IP/vị trí/trình duyệt, cảnh báo vàng khi đăng nhập nhiều IP, chi tiết + quota/workspace/reset mật khẩu/xóa mềm có purge), Giám sát hạ tầng, Bảo mật & Audit (thẻ CSC/MMD, MFA, chuỗi hash bất biến, sự kiện bảo mật), Gửi thông báo (tới tất cả hoặc một người), Luồng & Thống kê.
- Xóa tài khoản là xóa mềm: khóa đăng nhập, thu hồi phiên, xóa hàng `user_workspaces` để giải phóng quota, dừng/xóa container + volume + ảnh ext4; audit log vẫn giữ nguyên.
- Studio: Diagram có waypoint kéo thả, neo cạnh, preview khớp toạ độ màn hình khi zoom/pan; Database có connector căn thẳng (không còn zig-zag nhỏ), PDF raster 2x ổn định; Chart sửa xuất PDF (font-family SVG hợp lệ + raster fallback); Vector giữ bộ 19 công cụ/13 mẫu và PDF export.
