# USaD Backend API (Node.js + MariaDB)

Backend nhỏ gọn phục vụ xác thực tài khoản cho website USaD, kết nối trực tiếp
tới MariaDB trên VPS bằng tài khoản `root@localhost` **không mật khẩu** qua Unix
socket (`/run/mysqld/mysqld.sock`). Đây là cách đăng nhập mà MariaDB trên VPS
đang cho phép (`IDENTIFIED VIA mysql_native_password USING 'invalid' OR unix_socket`):
chỉ tiến trình chạy bằng OS user `root` trên chính VPS mới dùng được, không mở
quyền truy cập từ xa.

> Lưu ý vận hành: `root` chỉ dùng cho môi trường demo/nội bộ này. Khi triển khai
> thật, hãy tạo tài khoản ứng dụng riêng theo `database/08_app_user.sql`
> (`SELECT, INSERT, UPDATE, DELETE` trên `usad`) và trỏ `USAD_DB_USER` /
> `USAD_DB_PASSWORD` sang tài khoản đó.

## Cấu trúc

| Tệp | Vai trò |
| --- | --- |
| `index.js` | HTTP server (node:http), định tuyến `/api/...`, cookie, rate limit |
| `auth-service.js` | Nghiệp vụ đăng ký, OTP, đăng nhập, phiên, quên/đặt lại mật khẩu |
| `oauth-service.js` | OAuth 2.0 / OpenID Connect (Google, Facebook, GitHub, Discord): state HMAC, PKCE, xác minh token, tạo/liên kết/hủy liên kết tài khoản (không tự động hợp nhất theo email) |
| `consent-service.js` | Consent ledger: `consent_records` + `consent_history` append-only, từ chối bật mục phân tích/tiếp thị chưa triển khai |
| `account-deletion-service.js` | Yêu cầu xóa dữ liệu cá nhân: xóa OAuth tự phục vụ, xóa thật hồ sơ/credentials/liên kết/workspace và duyệt ở cổng quản trị |
| `../OAUTH_SETUP.md` | Hướng dẫn lấy chứng chỉ và cấu hình Google/Facebook/GitHub/Discord |
| `.env.example` | Mẫu biến môi trường đầy đủ (không chứa secret thật) |
| `db.js` | Pool MariaDB (`mariadb` connector) + helper transaction |
| `security.js` | bcrypt (cost 12), token ngẫu nhiên, SHA-256, HMAC-SHA-256 cho OTP |
| `validation.js` | Chuẩn hóa/kiểm tra username, email, mật khẩu, OTP |
| `rate-limit.js` | Giới hạn tần suất trong bộ nhớ (một tiến trình) |
| `config.js` | Đọc biến môi trường |
| `errors.js` | `ServiceError` (status, mã lỗi, thông điệp) |
| `admin-service.js` | Nghiệp vụ cổng quản trị: người dùng, phiên/IP/vị trí, giám sát, thông báo, insights, xóa mềm + purge workspace |
| `monitoring-service.js` | Đọc `/proc`, `statfs`: CPU, RAM, ổ đĩa VPS, phân vùng workspace, kho Docker; cảnh báo 80%/90% |
| `admin-card-service.js` | Thẻ bảo mật admin: CSC 4 số + MMD 6 số, chỉ lưu HMAC-SHA-256 |
| `presence-service.js` | Heartbeat hiện diện/chức năng dùng chung (workspace + 4 Studio), online/offline, thống kê giờ dùng |
| `security-event-service.js` | Ghi sự kiện bảo mật: rate limit, thẻ admin sai, đa phiên khác IP, dò mật khẩu |
| `notification-service.js` | Hộp thư trong ứng dụng, cảnh báo hạn mức 70/80/90/100% |
| `workspace-service.js` | Docker workspace 100 MB cho từng tài khoản thường (container, ext4 image, loop, file API, purge) |
| `workspace/Dockerfile` | Image Alpine tối giản, user `1000:1000`, dùng cho container workspace |
| `scripts/create-account.js` | CLI tạo tài khoản `active` (bootstrap admin / tài khoản test) |
| `scripts/issue-admin-card.js` | CLI cấp/xoay thẻ CSC/MMD cho admin, ghi vào `/etc/usad/admin-credentials.txt` (mode 600) |

## Cấu hình

Biến môi trường (đặt trong `/etc/usad/backend.env`, quyền `600`, ngoài repo):

| Biến | Mặc định | Ghi chú |
| --- | --- | --- |
| `USAD_API_HOST` / `USAD_API_PORT` | `127.0.0.1` / `3000` | Chỉ nghe nội bộ, Nginx proxy `/api/` |
| `USAD_DB_SOCKET` | `/run/mysqld/mysqld.sock` | Đặt rỗng (`USAD_DB_SOCKET=`) để dùng TCP |
| `USAD_DB_HOST` / `USAD_DB_PORT` | `127.0.0.1` / `3306` | Chỉ dùng khi `USAD_DB_SOCKET` rỗng |
| `USAD_DB_USER` / `USAD_DB_PASSWORD` | `root` / rỗng | Theo yêu cầu vận hành hiện tại |
| `USAD_DB_NAME` | `usad` | Schema đã tạo từ `database/01_create_database.sql` |
| `USAD_HMAC_SECRET` | (bắt buộc, ≥ 32 ký tự) | Khóa HMAC cho digest OTP/reset token; thiếu sẽ sinh tạm và cảnh báo |
| `USAD_BCRYPT_COST` | `12` | Chi phí bcrypt |
| `USAD_COOKIE_SECURE` | `1` | Cookie `Secure` (website chạy HTTPS) |
| `USAD_OTP_DEV_MODE` | `0` | `1` = trả `devOtp` trong phản hồi vì chưa có dịch vụ email; **tắt khi đã gửi mail thật** |
| `USAD_ADMIN_SESSION_TTL_SECONDS` | `14400` | Thời hạn phiên cổng quản trị (4 giờ) |
| `USAD_PUBLIC_URL` | `https://usad.duckdns.org` | Origin công khai dùng để tạo OAuth redirect URI mặc định (đổi khi dùng domain riêng) |
| `USAD_POLICY_VERSION` | `2026-12-21` | Phiên bản chính sách Legal Center/Consent Center; phải khớp `POLICY_VERSION` trong `js/consent.js` và phiên bản trên các trang pháp lý |
| `USAD_OAUTH_STATE_TTL_SECONDS` | `600` | Thời hạn cookie state OAuth (giây) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (hoặc `USAD_OAUTH_GOOGLE_CLIENT_ID` / `_SECRET`) | (trống) | Bật Google OIDC khi có đủ bộ ba với `USAD_OAUTH_GOOGLE_REDIRECT_URI` (mặc định `${USAD_PUBLIC_URL}/api/auth/oauth/google/callback`); xem `OAUTH_SETUP.md` |
| `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` (hoặc `USAD_OAUTH_FACEBOOK_CLIENT_ID` / `_SECRET`) | (trống) | Bật Facebook Login khi có đủ bộ ba; token được xác minh qua `debug_token` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` (hoặc `USAD_OAUTH_GITHUB_CLIENT_ID` / `_SECRET`) | (trống) | Bật GitHub OAuth App khi có đủ bộ ba; email chính lấy từ `/user/emails` |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` (hoặc `USAD_OAUTH_DISCORD_CLIENT_ID` / `_SECRET`) | (trống) | Bật Discord OAuth2 (PKCE S256) khi có đủ bộ ba; yêu cầu email `verified` |
| `USAD_DOCKER_ENABLED` | `1` | Bật/tắt Docker workspace (`0` để tắt) |
| `USAD_WORKSPACE_IMAGE` | `usad-workspace:1.0` | Image workspace đã build từ `server/workspace/Dockerfile` |
| `USAD_WORKSPACE_QUOTA_MB` | `100` | Dung lượng ảnh ext4/volume cho mỗi tài khoản thường (MiB) |
| `USAD_WORKSPACE_ROOT` | `/var/lib/usad/workspaces` | Nơi chứa `user-<id>.img` và symlink loop |
| `USAD_WORKSPACE_MAX_UPLOAD_MB` | `16` | Giới hạn mỗi tệp tải lên workspace |
| `USAD_WORKSPACE_MEMORY` / `USAD_WORKSPACE_CPUS` | `100m` / `0.50` | Giới hạn tài nguyên container |

## API

Mọi phản hồi là JSON; lỗi có dạng `{ "error": "<mã>", "message": "<thông điệp>" }`.
Cookie phiên: `usad_session` (HttpOnly, Secure, SameSite=Lax); khi chọn “Ghi nhớ tôi”
thêm `usad_device` và thời hạn 30 ngày (mặc định 12 giờ).

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/api/health` | Kiểm tra kết nối DB (`VERSION()`, database, giờ máy chủ) |
| POST | `/api/auth/register` | `{username,email,password,consent}` → tạo `users` (`pending_verification`), `user_profiles`, `user_credentials` (bcrypt), `user_roles` (`user`), `auth_challenges` (`email_otp`, HMAC-SHA-256, hạn 5 phút), `user_policy_acceptances`, `audit_logs` |
| POST | `/api/auth/verify-otp` | `{username|email,otp}` → xác thực email, chuyển trạng thái `active`, ghi `email_verified_at`, audit |
| POST | `/api/auth/resend-otp` | Gửi lại OTP (cooldown 60 giây, tối đa 5 lần thử) |
| POST | `/api/auth/login` | `{identifier,password,remember}` → chỉ tài khoản thường; tạo `auth_sessions` (`session_scope='user'`), `remembered_devices`, `login_events`, `audit_logs`; khởi động workspace 100 MB và trả `{user, workspace, expiresInSeconds}`. Tài khoản admin bị từ chối `403 admin_portal_required`. |
| POST | `/api/auth/logout` | Thu hồi phiên user + thiết bị ghi nhớ, xóa cookie, audit |
| GET | `/api/auth/session` | Trả thông tin người dùng đang đăng nhập (scope user) hoặc `401` |
| POST | `/api/auth/password/forgot` | Tạo OTP `password_reset` (phản hồi chung, không lộ email tồn tại) |
| POST | `/api/auth/password/verify-otp` | `{email,otp}` → trả `resetToken` (32 byte ngẫu nhiên, HMAC, hạn 10 phút) |
| POST | `/api/auth/password/reset` | `{email,resetToken,password}` → cập nhật hash, thu hồi mọi phiên/thiết bị, audit |
| GET | `/api/auth/oauth/providers` | Danh sách nhà cung cấp (`google`, `facebook`, `github`, `discord`) và trạng thái bật/tắt (không lộ secret) |
| GET | `/api/auth/oauth/{provider}/start?next=...` | Tạo state + PKCE (Google/Discord), set cookie ký HMAC `usad_oauth_state` (HttpOnly, 10 phút), redirect 302 tới nhà cung cấp |
| GET | `/api/auth/oauth/{provider}/callback` | Kiểm tra state, đổi code lấy token, xác minh token (Google JWKS, Facebook `debug_token`), đọc hồ sơ + email đã xác minh, tạo/liên kết `user_external_identities`, tạo phiên user + audit, redirect về `next` |
| GET | `/api/auth/linked-accounts` | (phiên user) Danh sách Google/Facebook/GitHub/Discord kèm trạng thái liên kết, email/username/avatar nhà cung cấp, `canUnlink` |
| POST | `/api/consent` | (công khai, gắn user nếu đã đăng nhập) Lưu lựa chọn Consent Center `{consentId,policyVersion,choices,source}`; ghi `consent_records` + thêm dòng `consent_history`; từ chối phiên bản sai (`policy_version_mismatch`) hoặc bật analytics/marketing (`consent_category_unavailable`) |
| GET | `/api/consent` | (phiên user) Bản ghi đồng ý hiện tại + 50 sự kiện lịch sử gần nhất |
| GET | `/api/account/deletion-requests` | (phiên user) 20 yêu cầu xóa dữ liệu gần nhất của tài khoản |
| POST | `/api/account/deletion-requests` | (phiên user) `{scope,confirmUsername,note}` với scope `account`/`personal_data`/`oauth_data`; `oauth_data` xử lý ngay, scope khác tạo yêu cầu `pending` chờ quản trị viên duyệt |
| GET | `/api/admin/deletion-requests` | (quyền `admin.users.manage`) Danh sách yêu cầu xóa dữ liệu (`?status=pending|all&limit=`) |
| POST | `/api/admin/deletion-requests/review` | (quyền `admin.users.manage`, header `X-USaD-Admin: 1`) `{requestId,action,note}`; duyệt sẽ xóa thật hồ sơ/credentials/liên kết/workspace và giả định danh tài khoản |
| POST | `/api/auth/oauth/{provider}/link` | (phiên user) Bắt đầu luồng liên kết; state ký HMAC gắn user id + SHA-256 của session token, trả `authorizeUrl` + set cookie state |
| DELETE | `/api/auth/oauth/{provider}/link` | (phiên user) Hủy liên kết (`unlinked_at`); từ chối `409 oauth_last_method` nếu là phương thức đăng nhập cuối cùng |
| GET | `/api/workspace` | Thông tin workspace Docker của tài khoản thường (tự cấp/khởi động nếu cần); admin nhận `403 admin_no_workspace` |
| GET | `/api/workspace/files` | Liệt kê tệp/thư mục trong `/workspace` của container + dung lượng đã dùng |
| GET | `/api/workspace/file?path=...` | Tải tệp xuống (stream từ container) |
| PUT | `/api/workspace/file?path=...` | Tải tệp lên (raw body ≤ 16 MB; tổng > 100 MB → `413`) |
| DELETE | `/api/workspace/file?path=...` | Xóa tệp/thư mục trong workspace |
| POST | `/api/workspace/mkdir` | `{path}` → tạo thư mục trong workspace |
| POST | `/api/admin/login` | Cổng quản trị riêng: chỉ `admin`/`super_admin`; header `X-USaD-Admin: 1`; cookie `usad_admin_session` (`Path=/api/admin`, `SameSite=Strict`); rate limit 8/15 phút |
| POST | `/api/admin/logout` | Thu hồi phiên admin + xóa cookie admin |
| GET | `/api/admin/session` | Thông tin admin đang đăng nhập (scope admin) hoặc `401` |
| GET | `/api/admin/overview` | Thống kê tài khoản, Docker runtime, danh sách user + workspace và đăng nhập gần đây |
| GET | `/api/admin/users` | Danh sách tài khoản (hỗ trợ `?query=`) |
| POST | `/api/admin/users` | Tạo tài khoản thường `active` + cấp Docker workspace 100 MB |
| POST | `/api/admin/users/status` | `{userId,status}` (`active`/`suspended`/`disabled`); khóa sẽ thu hồi phiên và dừng container |
| POST | `/api/admin/users/password` | `{userId,password}` → đặt lại mật khẩu, thu hồi mọi phiên |
| POST | `/api/admin/workspaces/action` | `{userId,action}` (`start`/`stop`/`restart`) cho workspace của tài khoản thường |

Chính sách mật khẩu và tên đăng nhập theo `database/ACCOUNT_REGISTRATION_SPEC.md`.
OTP 6 chữ số, tối đa 5 lần thử, hạn 5 phút, cooldown gửi lại 60 giây; digest OTP
là HMAC-SHA-256 có khóa, so sánh bằng `timingSafeEqual`.

## Workspace Docker 100 MB & cổng quản trị riêng

- Mỗi tài khoản **không phải admin** có một container `usad-ws-<user_id>` dựng từ
  `usad-workspace:1.0` (Alpine, ~12 MB), chạy user `1000:1000`, root filesystem
  read-only, không mạng, `--cap-drop ALL`, `--pids-limit 64`, `--memory 100m`.
- Ổ đĩa là ảnh ext4 `user-<id>.img` đúng 100 MiB (hard limit), gắn làm Docker
  volume local qua symlink loop `user-<id>.loop`. Ảnh tồn tại ngoài container nên
  dữ liệu còn sau khi dừng/khởi động lại; khi loop bị mất (reboot) backend tự gắn
  lại loop và cập nhật symlink trước khi start container.
- File API thực hiện bằng `docker exec` trong container; tên tệp được kiểm tra
  chống path traversal (`..`, đường dẫn tuyệt đối, ký tự điều khiển), mỗi tệp tối
  đa 16 MB, tổng dung lượng vượt 100 MB bị từ chối `413`.
- Admin (`admin`/`super_admin`) không được cấp container/volume; API workspace trả
  `403 admin_no_workspace`. Cổng `/admin/` dùng cookie riêng `usad_admin_session`
  (`Path=/api/admin`, `SameSite=Strict`, 4 giờ), rate limit đăng nhập riêng
  (8/15 phút) và bắt buộc header `X-USaD-Admin: 1` cho thao tác ghi. Session có
  `session_scope` (`user`/`admin`) nên cookie portal này không dùng được cho portal kia.
- Đăng nhập admin yêu cầu thêm **thẻ bảo mật** CSC (4 số) + MMD (6 số) khi thẻ đã
  được phát hành (`POST /api/admin/security-card/issue` hoặc CLI
  `server/scripts/issue-admin-card.js admin`). MFA TOTP 6 số vẫn hoạt động như lớp
  bổ sung nếu trước đó đã bật.
- API command center bổ sung: `POST /api/presence/heartbeat`,
  `GET /api/admin/users/activity?userId=`, `POST /api/admin/users/delete`,
  `GET|POST /api/admin/notifications`, `GET /api/admin/insights`,
  `GET /api/admin/security-events`, `GET /api/admin/security-card/status`,
  `POST /api/admin/security-card/issue`.
- Nginx dùng `auth_request` tới `/api/auth/session` cho `/workspace.html` và
  `/tools/`; khách chưa đăng nhập nhận `302 /auth.html?next=...`. Admin không thể
  dùng khu vực người dùng và người dùng không thể vào cổng admin.
- Xóa người dùng (`POST /api/admin/users/delete`) là xóa mềm nhưng xóa hàng
  `user_workspaces` để giải phóng hạn mức 20 GB và purge container/volume/ảnh ext4;
  audit log bất biến vẫn giữ nguyên.
- Chạy kiểm thử backend: `node --test tests/` từ thư mục gốc repo.
- `/api/auth/login` từ chối tài khoản admin (`403 admin_portal_required`); admin chỉ
  đăng nhập tại `/admin/` qua `/api/admin/login`.

```sh
# Cài Docker và build image (chạy với quyền root trên VPS)
apt-get install -y docker.io
docker build -t usad-workspace:1.0 /var/www/usad/myproject/server/workspace

# Migration + seed 2 tài khoản thực tế
mysql < /var/www/usad/myproject/database/11_workspaces_and_admin.sql
mysql < /var/www/usad/myproject/database/10_seed_accounts.sql
```

Mật khẩu của 2 tài khoản seed không lưu trong repo: trên VPS xem
`/etc/usad/admin-credentials.txt` (cổng `/admin/`) và
`/etc/usad/demo-credentials.txt` (cổng người dùng), quyền `600`.

## Chạy thủ công

```sh
cd /var/www/usad/myproject/server
npm install --omit=dev
USAD_HMAC_SECRET="$(openssl rand -hex 32)" USAD_OTP_DEV_MODE=1 node index.js
```

## Tạo tài khoản active (CLI)

Đăng ký thường qua `/api/auth/register` cần OTP email. Với tài khoản bootstrap
(admin đầu tiên) hoặc tài khoản test, dùng:

```sh
cd /var/www/usad/myproject/server
node scripts/create-account.js --username example_admin --email admin@example.com \
  --password '<STRONG_ADMIN_PASSWORD>' --role admin --display-name "Quản trị USaD"
node scripts/create-account.js --username example_user --email user@example.com \
  --password '<STRONG_USER_PASSWORD>' --role user --granted-by example_admin
```

Tài khoản được tạo ở trạng thái `active` (`email_verified_at` đã đặt) với đủ
`users`, `user_profiles`, `user_credentials` (bcrypt cost 12), `user_roles`,
`user_policy_acceptances` (3 phiên bản chính sách mới nhất) và một dòng
`audit_logs` (`account.provisioned`). Script bỏ qua tên đăng nhập/email trùng và
từ chối vai trò không có trong `roles`.

## Chạy nền bằng systemd

- Unit: `/etc/systemd/system/usad-backend.service` (chạy bằng `root` vì cần
  `unix_socket`, `Restart=always`, `After=docker.service`).
- Cấu hình: `/etc/usad/backend.env` (quyền `600`).
- Quyền ghi bổ sung cho Docker workspace: `ReadWritePaths=/run/mysqld /run/docker.sock /var/lib/usad`
  và `Environment="DOCKER_CONFIG=/tmp/usad-docker"`.
- Lệnh: `systemctl status|restart usad-backend`, xem log `journalctl -u usad-backend -f`.

## Nginx

Trong `/etc/nginx/sites-available/default` (server HTTPS):

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Các thư mục nội bộ (`server/`, `database/`, `tests/`, `.github/`, `.tsupgrader/`)
và phần mở rộng `.md .sql .py .json .env .bak .log` bị `deny all` để không bị
phục vụ như tệp tĩnh.

## Kiểm thử

```sh
cd /var/www/usad/myproject
node --test tests/           # gồm tests/backend.test.js và các test giao diện
```

`tests/backend.test.js` kiểm tra validation, bcrypt, HMAC, rate limit và (nếu
socket MariaDB truy cập được) truy vấn thật vào schema `usad`.

## Giới hạn hiện tại

- Chưa gửi email thật: OTP được trả trong trường `devOtp` khi `USAD_OTP_DEV_MODE=1`.
- Rate limit lưu trong bộ nhớ tiến trình (đủ cho một instance).
- Chưa có refresh token hay phân quyền dự án theo `BACKEND_AUTHORIZATION_SPEC.md`.
- OAuth Google/Facebook/GitHub/Discord đã hoàn thiện ở backend + UI (đăng nhập, liên kết/hủy liên kết); cần điền client ID/secret thật theo `OAUTH_SETUP.md` để bật. Không còn email nội bộ `@oauth.usad.local`: nhà cung cấp phải trả email đã xác minh, nếu không sẽ báo `oauth_email_missing`.
- Frontend không còn chế độ mô phỏng: khi API không phản hồi, người dùng thấy lỗi kết nối.
- Workspace dùng Docker local trên cùng VPS; ảnh ext4 100 MiB có khoảng 95.8 MiB dung lượng
  khả dụng sau metadata filesystem. Container không có mạng và không chạy ứng dụng bên trong;
  backend quản lý tệp qua `docker exec`.
