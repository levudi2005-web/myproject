# USaD — Cấu hình đăng nhập Google, Facebook và X (OAuth 2.0 / OpenID Connect)

Tài liệu này hướng dẫn lấy chứng chỉ (client ID/secret) và kích hoạt đăng nhập xã hội
trên USaD. Luồng đăng nhập đã được lập trình đầy đủ trong `server/oauth-service.js` và
`server/index.js`; khi chưa điền biến môi trường, nút tương ứng trên `/auth.html` sẽ
hiển thị trạng thái “chưa được cấu hình” và không gửi người dùng ra ngoài.

## 1. Luồng hoạt động

1. Người dùng bấm **Google / Facebook / X** tại `/auth.html?next=/workspace.html`.
2. `GET /api/auth/oauth/providers` cho giao diện biết nhà cung cấp nào đang bật.
3. `GET /api/auth/oauth/{provider}/start?next=...` tạo `state` ngẫu nhiên, PKCE S256
   (Google, X) và cookie ký HMAC `usad_oauth_state` (HttpOnly, Secure, SameSite=Lax,
   Path=/api/auth/oauth, 10 phút), sau đó chuyển hướng 302 tới nhà cung cấp.
4. Nhà cung cấp gọi lại `GET /api/auth/oauth/{provider}/callback?code=...&state=...`.
5. Backend kiểm tra state + cookie, đổi `code` lấy access token, đọc hồ sơ công khai,
   tìm/tạo tài khoản trong `users`, liên kết `user_external_identities`, tạo
   `auth_sessions` (scope `user`), ghi `login_events` + `audit_logs`, rồi chuyển hướng
   về `next` (mặc định `/workspace.html`).
6. Cookie `usad_session` (HttpOnly, Secure, SameSite=Lax) được thiết lập; người dùng vào
   thẳng trang tổng quan. Access token của nhà cung cấp **không** được lưu vào DB.

### Quy tắc tài khoản

- Định danh lưu theo `(provider_code, provider_subject)` — subject là user id bất biến của
  nhà cung cấp, không dùng email làm khóa.
- Nếu subject đã liên kết: đăng nhập vào tài khoản đó (tài khoản quản trị bị từ chối tại
  cổng người dùng).
- Nếu email do nhà cung cấp trả về đã tồn tại và email được xác minh (Google
  `email_verified=true`, Facebook có email hồ sơ): liên kết identity vào tài khoản hiện có
  và đăng nhập; tài khoản `pending_verification` sẽ được kích hoạt.
- Nếu email đã tồn tại nhưng không xác minh được: trả lỗi `oauth_account_exists` để tránh
  chiếm tài khoản.
- Nếu chưa có tài khoản: tạo tài khoản `active`, role `user`, đồng ý 3 chính sách mới nhất,
  workspace được cấp khi vào `/workspace.html`.
- X không trả email qua OAuth 2.0: tài khoản mới dùng email nội bộ dạng
  `x_<subject>@oauth.usad.local`, hiển thị “Chưa liên kết email” trên trang tổng quan.
  Người dùng vẫn đăng nhập bằng X bình thường.
- Nếu tài khoản quản trị trùng email/subject: callback trả `admin_portal_required`.

## 2. Biến môi trường

Thêm vào `/etc/usad/backend.env` (quyền `600`, ngoài repo) và khởi động lại
`systemctl restart usad-backend`. Mẫu đầy đủ nằm tại `server/.env.example`.

```env
USAD_PUBLIC_URL=https://usad.duckdns.org
USAD_OAUTH_STATE_TTL_SECONDS=600

USAD_OAUTH_GOOGLE_CLIENT_ID=
USAD_OAUTH_GOOGLE_CLIENT_SECRET=
USAD_OAUTH_GOOGLE_REDIRECT_URI=https://usad.duckdns.org/api/auth/oauth/google/callback

USAD_OAUTH_FACEBOOK_CLIENT_ID=
USAD_OAUTH_FACEBOOK_CLIENT_SECRET=
USAD_OAUTH_FACEBOOK_REDIRECT_URI=https://usad.duckdns.org/api/auth/oauth/facebook/callback

USAD_OAUTH_X_CLIENT_ID=
USAD_OAUTH_X_CLIENT_SECRET=
USAD_OAUTH_X_REDIRECT_URI=https://usad.duckdns.org/api/auth/oauth/x/callback
```

Một nhà cung cấp chỉ được bật khi có đủ `CLIENT_ID`, `CLIENT_SECRET` và `REDIRECT_URI`.
`REDIRECT_URI` phải trùng khớp tuyệt đối với URI khai báo ở nhà cung cấp (giao thức,
domain, đường dẫn, không có dấu `/` cuối).

> Lưu ý domain: cấu hình mẫu dùng domain đang chạy là `https://usad.duckdns.org`.
> Nếu bạn chuyển sang domain riêng (ví dụ `https://usad.io.vn`), hãy đổi `USAD_PUBLIC_URL`,
> cả ba `*_REDIRECT_URI` và URL callback trong bảng điều khiển của Google/Facebook/X
> trước khi restart backend.

## 3. Google (Google Identity / OAuth 2.0)

1. Vào [Google Cloud Console](https://console.cloud.google.com/) → tạo/chọn project.
2. **APIs & Services → OAuth consent screen**: chọn External (hoặc Internal nếu dùng
   Workspace), điền tên ứng dụng USaD, email hỗ trợ, domain `usad.duckdns.org`; thêm scope
   `openid`, `email`, `profile`. Khi phát hành chính thức, nhấn **Publish app** để người
   dùng ngoài danh sách test đăng nhập được.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. **Authorized JavaScript origins**: `https://usad.duckdns.org`
   **Authorized redirect URIs**: `https://usad.duckdns.org/api/auth/oauth/google/callback`.
5. Sao chép Client ID và Client secret vào `USAD_OAUTH_GOOGLE_CLIENT_ID` /
   `USAD_OAUTH_GOOGLE_CLIENT_SECRET`.
6. Scope mặc định: `openid email profile`; có thể đổi bằng
   `USAD_OAUTH_GOOGLE_SCOPES` (giữ `openid email` để có email xác minh).

## 4. Facebook (Meta for Developers)

1. Vào [Meta for Developers](https://developers.facebook.com/apps/) → **Create app** →
   chọn loại **Consumer** (hoặc Business nếu cần).
2. Thêm sản phẩm **Facebook Login** → **Settings**.
3. **Valid OAuth Redirect URIs**: `https://usad.duckdns.org/api/auth/oauth/facebook/callback`.
4. Trong **App settings → Basic**, lấy **App ID** (Client ID) và **App Secret**
   (Client secret) điền vào `USAD_OAUTH_FACEBOOK_CLIENT_ID` /
   `USAD_OAUTH_FACEBOOK_CLIENT_SECRET`.
5. Scope mặc định: `email,public_profile`; phiên bản Graph mặc định `v23.0` (đổi bằng
   `USAD_OAUTH_FACEBOOK_GRAPH_VERSION` nếu Meta yêu cầu phiên bản mới hơn). Ứng dụng ở chế độ Development chỉ cho tài
   khoản có vai trò trong app đăng nhập; chuyển **Live** sau khi hoàn tất App Review /
   Business verification nếu cần phát hành công khai.
6. Yêu cầu **Data Deletion Instructions URL** / **Privacy Policy URL** trỏ tới
   `https://usad.duckdns.org/privacy.html` khi cấu hình app.

## 5. X (X Developer Platform, OAuth 2.0)

1. Vào [X Developer Platform](https://developer.x.com/) → tạo Project/App.
2. Trong **User authentication settings** → **Set up**:
   - App permissions: **Read**
   - Type of App: **Web App, Automated App or Bot** (confidential client)
   - Callback URI / Redirect URL: `https://usad.duckdns.org/api/auth/oauth/x/callback`
   - Website URL: `https://usad.duckdns.org`
3. Lấy **OAuth 2.0 Client ID** và **Client Secret** điền vào `USAD_OAUTH_X_CLIENT_ID` /
   `USAD_OAUTH_X_CLIENT_SECRET`.
4. Scope mặc định: `users.read`. USaD dùng PKCE S256 + Basic auth cho token
   exchange; không lưu token X. Có thể đổi bằng `USAD_OAUTH_X_SCOPES`.
5. X không cung cấp email người dùng qua OAuth 2.0; xem quy tắc email nội bộ ở trên.
6. Nếu app dùng endpoint khác (staging), có thể đặt `USAD_OAUTH_X_AUTHORIZE_URL`,
   `USAD_OAUTH_X_TOKEN_URL`, `USAD_OAUTH_X_USERINFO_URL`.

## 6. Kiểm tra sau khi cấu hình

```sh
# 1) Xem nhà cung cấp nào đang bật (không lộ secret)
curl -sS https://usad.duckdns.org/api/auth/oauth/providers

# 2) Kiểm tra redirect + cookie state (thay google bằng provider đã bật)
curl -sS -D - -o /dev/null \
  'https://usad.duckdns.org/api/auth/oauth/google/start?next=/workspace.html'

# 3) Kiểm tra callback thiếu state phải trả lỗi an toàn
curl -sS -D - -o /dev/null \
  'https://usad.duckdns.org/api/auth/oauth/google/callback?code=test&state=invalid'
```

Kỳ vọng:
- `/api/auth/oauth/providers` trả `{ "providers": { "google": { "enabled": true }, ... } }`.
- `/start` trả `302` tới `accounts.google.com` / `facebook.com` / `x.com` kèm
  `Set-Cookie: usad_oauth_state=...` và `code_challenge_method=S256` với Google/X.
- Callback thiếu/sai state chuyển về `/auth.html?oauth_error=oauth_state_invalid` (hoặc
  lỗi tương ứng) và xóa cookie state.
- Sau khi đăng nhập thành công: `/api/auth/session` trả user; `/workspace.html` mở được;
  bảng `user_external_identities` có dòng mới; `audit_logs` có `auth.oauth_login`
  (và `account.oauth_created` / `auth.oauth_linked` nếu phát sinh).

## 7. Vận hành & bảo mật

- Không commit `CLIENT_SECRET` hay `/etc/usad/backend.env`; repo chỉ chứa `.env.example`.
- Cookie state được ký HMAC bằng `USAD_HMAC_SECRET`, hết hạn sau 10 phút, xóa ngay sau
  callback; state so sánh constant-time.
- Google/X dùng PKCE S256; X dùng Basic auth cho token endpoint.
- Endpoint nhà cung cấp được gọi với timeout 10 giây; token không ghi log/DB.
- Rate limit OAuth: 60 yêu cầu / 15 phút / IP cho start + callback.
- Nếu đổi domain, cập nhật `USAD_PUBLIC_URL`, 3 `REDIRECT_URI` và cấu hình tương ứng ở
  Google/Facebook/X trước khi restart service.
- Tài khoản OAuth không có mật khẩu cục bộ; đăng nhập bằng mật khẩu sẽ thất bại cho đến
  khi quản trị viên đặt mật khẩu (chức năng đặt lại mật khẩu trong `/admin/`).
