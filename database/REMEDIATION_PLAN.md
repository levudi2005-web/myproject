# USaD — Database Audit Remediation Plan

## 1. Tóm tắt điều hành

**Trạng thái triển khai:** baseline SQL, migration, tài liệu và các đặc tả đã
được cập nhật trong workspace. Các yêu cầu phụ thuộc Java vẫn là đặc tả bắt
buộc, chưa phải tính năng backend đã triển khai. Không có SQL nào được chạy
trên VPS hay production; SQL được chạy chỉ trong MariaDB 10.11 cô lập để kiểm thử
fresh-install và upgrade.

Kế hoạch này đề xuất xử lý toàn bộ 18 phát hiện trong
[`AUDIT_REPORT.md`](./AUDIT_REPORT.md): 3 High, 10 Medium và 5 Low. Đây là
tài liệu lập kế hoạch, không phải migration hay thay đổi thiết kế đã được
phê duyệt.

Các nguyên tắc giữ nguyên:

- Chỉ dùng một database MariaDB tên `usad`, engine InnoDB, charset `utf8mb4`.
- Giữ bốn Studio hiện có: Database, Diagram, Vector và Chart; nội dung dự án
  lớn và assets tiếp tục được lưu ngoài database thông qua metadata/storage
  abstraction.
- Không xây backend hoặc sửa frontend trong phạm vi tài liệu này.
- Dùng FK/UNIQUE/CHECK cho quy tắc có thể biểu diễn tin cậy ở database; dùng
  Java service cho authorization và các quy tắc xuyên nhiều hàng mà SQL hiện
  tại không bảo đảm.
- Không tạo bảng quyền trùng lặp, không dùng JSON thay cho quan hệ nghiệp vụ.
- Không thực thi SQL hoặc truy cập cơ sở dữ liệu VPS trong giai đoạn static
  remediation.

Ưu tiên trước khi triển khai thật: bảo vệ OTP (H-01), giới hạn quyền và vòng đời
share link (H-02), và hoàn thiện quy tắc cách ly dự án trong Java (H-03). Các
phát hiện còn lại chủ yếu là ràng buộc dữ liệu, xử lý giao dịch, cập nhật tài
liệu và vận hành migration. Khi hoàn tất, vẫn cần kiểm thử trên MariaDB staging
đúng phiên bản trước khi bất kỳ thay đổi nào được đưa lên môi trường thật.

### Phân loại tác động theo tầng

- **SQL**: thay đổi baseline/schema, constraint, index, view hoặc script cài
  đặt; không có nghĩa là được phép chạy ngay.
- **Java**: thay đổi bắt buộc ở backend tương lai để kiểm soát authorization,
  giao dịch, lưu trữ và trạng thái tài khoản.
- **Frontend**: chỉ cần đổi khi có luồng đăng nhập/chia sẻ/quản trị thực tế cần
  hiển thị trạng thái hoặc lựa chọn mới. Schema remediation không tự nó đòi hỏi
  redesign UI. Website hiện là static frontend; kế hoạch không giả định backend
  đã tồn tại.

## 2. Findings và cách khắc phục đề xuất

### High

#### H-01 — Digest OTP có thể bị dò ngoại tuyến

- **Tệp/bảng:** `02_tables.sql` / `auth_challenges`; `03_constraints.sql` /
  `chk_auth_challenges_*`; `DATA_DICTIONARY.md` / mô tả challenge.
- **Hiện trạng:** `challenge_hash` chứa SHA-256 thường cho cả OTP có entropy
  thấp lẫn các challenge khác. Có `attempt_count` nhưng không giới hạn số lần
  thử hoặc rate limit.
- **Đề xuất:** Backend lưu HMAC-SHA-256 của challenge bằng khóa bí mật ngoài
  database, Git và SQL; khóa chỉ được cấp cho ứng dụng qua secret manager hoặc
  cơ chế triển khai bảo mật. Có thể dùng HMAC cho mọi loại challenge để không
  phải phân biệt thuật toán trong cùng cột. Giữ nguyên dạng digest 64 ký tự
  hexadecimal. Hết hạn ngắn, tiêu thụ challenge một lần, khóa challenge sau
  ngưỡng thử; rate-limit độc lập theo tài khoản và nguồn yêu cầu. Không lưu OTP
  hoặc khóa HMAC dạng rõ.
- **SQL:** Không bắt buộc đổi kiểu cột nếu thống nhất HMAC trước khi có dữ liệu
  thật. Có thể bổ sung CHECK cho trần `attempt_count` sau khi chủ sở hữu duyệt
  ngưỡng; rate limit theo IP/tài khoản là logic ứng dụng, không nên giả lập bằng
  CHECK. Không thêm cột phiên bản khóa nếu chấp nhận hết hạn challenge đang
  hoạt động khi xoay khóa; nếu cần chuyển khóa không gián đoạn, cần thiết kế
  `key_id`/phiên bản rõ ràng trước khi triển khai.
- **Java:** Bắt buộc. So sánh digest theo cách an toàn, giới hạn lần thử trong
  giao dịch nguyên tử, không cho thử đồng thời vượt ngưỡng, đánh dấu
  `consumed_at`, xử lý rate limit phân tán, và không tiết lộ tài khoản tồn tại
  qua thông báo lỗi. Xoay khóa theo quy trình có thời gian lưu khóa cũ không
  vượt quá TTL, hoặc vô hiệu các challenge đang hoạt động.
- **Frontend:** Không cần đổi định dạng OTP. Nếu rate limit được kích hoạt, UI
  có thể cần thông báo thời gian chờ; không hiển thị chi tiết giúp dò tài khoản.
- **Rủi ro migration/tương thích:** Nếu dữ liệu cũ đã chứa SHA-256 của OTP thì
  không thể chuyển digest đó thành HMAC mà không biết OTP ban đầu. Phải vô hiệu
  các challenge cũ, hoặc đợi chúng hết hạn trước khi chuyển. Theo trạng thái
  được ghi nhận trước đây, chưa có schema `usad` để migrate; cần xác nhận trạng
  thái bằng quy trình triển khai được phê duyệt trước khi áp dụng.
- **Kiểm thử:** Dump database không đủ để suy ra OTP từ digest; OTP đúng chỉ
  dùng được một lần; OTP sai bị giới hạn đúng ngưỡng kể cả khi gửi đồng thời;
  hết hạn/revoked challenge bị từ chối; rate limit theo tài khoản và nguồn;
  xoay khóa và xử lý challenge của khóa cũ đúng chính sách.

#### H-02 — Share link có thể nhận role owner và không hết hạn

- **Tệp/bảng:** `02_tables.sql` / `project_roles`, `project_share_links`;
  `03_constraints.sql` / constraint share-link; `05_seed_data.sql` / role
  `owner`, `editor`, `viewer`; `DATA_DICTIONARY.md` và
  `RELATIONSHIPS.md`.
- **Hiện trạng:** Share link tham chiếu bất kỳ `project_roles` nào; `expires_at`
  nullable. Role `owner` có quyền quản lý/xóa/chia sẻ dự án.
- **Đề xuất:** Không bao giờ cho bearer link dùng quyền owner. Thêm thuộc tính
  dữ liệu `is_shareable` (boolean) vào chính catalog `project_roles`, không tạo
  permission system mới. Seed `owner` là không shareable; các role khác chỉ
  shareable khi được chủ sở hữu sản phẩm duyệt. Backend chỉ tạo link nếu role
  đang active và được đánh dấu shareable. Bắt buộc expiry và giới hạn lifetime
  tối đa; mỗi request kiểm tra hash token, revoke, expiry, project còn hoạt động
  và quyền tương ứng. Ghi audit event cho tạo, thu hồi và sử dụng nhạy cảm.
- **SQL:** Có. Đổi `project_share_links.expires_at` thành NOT NULL; cập nhật
  CHECK phù hợp; thêm cột boolean vào `project_roles` cùng CHECK 0/1 và seed
  role. Quy tắc “role của link có `is_shareable=1`” liên bảng không thể được
  thể hiện bằng CHECK thông thường; trong phương án tối giản, backend enforce.
  Trigger chỉ nên cân nhắc nếu cần bảo đảm cả khi DML trực tiếp bypass ứng
  dụng, sau khi duyệt rõ chi phí vận hành và kiểm thử.
- **Java:** Bắt buộc. Xác thực role shareable ở thời điểm tạo và ở mọi request;
  quyền qua link chỉ có thể là quyền đã duyệt, không kế thừa quyền owner; so
  sánh expiry/revocation ở server. Token ngẫu nhiên đủ mạnh, chỉ lưu digest,
  không ghi token vào log.
- **Frontend:** Khi có UI chia sẻ, danh sách role phải lọc theo role
  shareable; UI cần thể hiện ngày hết hạn và kết quả revoke/expired. Nếu backend
  tự chọn expiry cố định thì không bắt buộc UI chọn expiry.
- **Rủi ro migration/tương thích:** `expires_at NOT NULL` cần xử lý link đang
  tồn tại bằng thời hạn được duyệt trước khi đổi cột; không được tự gán một
  thời hạn ngầm. Owner-level links phải revoke hoặc hạ quyền theo quyết định
  được duyệt. Seed cần đồng bộ mô hình PowerDesigner và tài liệu.
- **Kiểm thử:** Từ chối tạo link owner/inactive/non-shareable; viewer/editor
  chỉ theo chính sách đã duyệt; expiry thiếu/quá xa bị từ chối; link hết hạn
  hoặc revoke không truy cập được; role bị đổi thành non-shareable không cấp
  quyền mới; audit event không chứa token rõ.

#### H-03 — Cách ly dự án phải được bảo đảm trong backend

- **Tệp/bảng:** `02_tables.sql` / `users`, `projects`, `project_members`,
  `project_roles`, `project_role_permissions`, `project_object_permissions`,
  `project_versions`, `project_assets`, `project_share_links`; `README.md` /
  mô tả quyền ứng dụng; `RELATIONSHIPS.md`.
- **Hiện trạng:** Database ghi nhận ownership, membership, grants và share
  links nhưng không thực thi row-level security. Biết `project_id` không đồng
  nghĩa có quyền.
- **Đề xuất:** Tạo một authorization service Java duy nhất. Mọi endpoint và
  repository query phải xác minh user active, project chưa bị xóa, quyền
  owner/member hoặc share grant hợp lệ, và permission scope phù hợp. Mọi thao
  tác project/version/asset/object/import/export/autosave/share phải đi qua
  guard dùng cùng quy tắc. Không chỉ kiểm tra ở frontend hoặc ở một số endpoint.
  Dùng repository queries có điều kiện user/project khi phù hợp để giảm nguy cơ
  truy vấn thiếu filter.
- **SQL:** Không có row-level policy MariaDB được đề xuất; bảng/FK hiện tại đủ
  lưu quan hệ. Có thể bổ sung index khi query thực tế và `EXPLAIN` cho thấy cần,
  không tạo index chỉ để thay authorization.
- **Java:** Bắt buộc; đây là kiểm soát bảo mật chính. Quyền Admin phải đến từ
  role/permission global đã active, không chỉ từ tên role hay một cờ frontend.
- **Frontend:** Không thay đổi cấu trúc UI trong giai đoạn này. Khi có API, UI
  phải xử lý 401/403/404 và không coi ID hoặc trạng thái client là bằng chứng
  quyền. Có thể dùng 404 thay 403 để tránh tiết lộ tài nguyên, nhưng cần thống
  nhất chính sách API.
- **Rủi ro migration/tương thích:** Không phát sinh schema migration bắt buộc;
  rủi ro chính là thiếu một đường truy cập trong backend hoặc khác biệt quyền
  giữa API. Cần hoàn thành authorization trước khi mở bất kỳ API dự án nào ra
  môi trường thật.
- **Kiểm thử:** Ma trận owner/member/viewer/unrelated user/admin; project thuộc
  user khác; object/version/asset/export cùng project và khác project; user
  disabled/deleted; share link valid/expired/revoked; đo bảo đảm mọi route đều
  chạy guard; kiểm thử IDOR bằng integration test nội bộ, không dựa vào UI.

### Medium

#### M-01 — Xóa project xung đột với FK lineage và save-state

- **Tệp/bảng:** `03_constraints.sql` / FK của `projects`,
  `project_versions`, `project_save_states`; `RELATIONSHIPS.md`; dữ liệu file
  trong `storage_objects`.
- **Hiện trạng:** Project cascade đến versions/save state, trong khi lineage
  và `latest_version_id` dùng RESTRICT. File vật lý không nằm trong giao dịch
  MariaDB.
- **Đề xuất:** Giữ RESTRICT để không xóa nhầm lịch sử. Với hard purge, service
  khóa project, xóa liên kết `latest_version_id`, `based_on_version_id` và
  `restored_from_version_id` của chính project, xóa save-state và version rows
  theo thứ tự tường minh trong transaction, rồi xóa project và để các quan hệ
  con phù hợp cascade. Sau commit, chỉ đánh dấu/xóa storage object khi không
  còn reference nào; thao tác file phải idempotent, retry được và có job
  reconciliation. Soft delete không xóa file/version.
- **SQL:** Chưa cần đổi FK nếu Java áp dụng đúng thứ tự. Chỉ đổi action FK sau
  khi có quyết định chính thức về retention version. Không xóa metadata/file
  chỉ vì project bị soft delete.
- **Java:** Bắt buộc cho hard purge và xử lý file ngoài transaction; transaction
  dữ liệu phải xác định, cleanup file chạy bất đồng bộ và có thể retry.
- **Frontend:** Chỉ cần xác nhận thao tác xóa và hiển thị trạng thái xóa/khôi
  phục theo chính sách; không cần đổi cho việc điều chỉnh FK.
- **Rủi ro migration/tương thích:** Không đổi schema trong phương án mặc định.
  Thay FK action có thể làm lịch sử biến mất ngoài ý muốn; tránh thay nếu chưa
  duyệt thời hạn lưu phiên bản. Xóa file có thể không rollback cùng SQL.
- **Kiểm thử:** Purge project không có version; có nhiều version và chuỗi
  lineage; save-state trỏ latest; asset dùng chung/không dùng chung storage
  object; lỗi giữa DB và file cleanup; retry cleanup; soft delete vẫn giữ được
  khôi phục.

#### M-02 — Khóa autosave giả định save-state đã tồn tại

- **Tệp/bảng:** `project_save_states`, `project_versions`;
  `README.md` / autosave; `MODELS.md`.
- **Hiện trạng:** Project có thể chưa có hàng `project_save_states`, do đó khóa
  hàng này không tuần tự hóa hai lần lưu đầu tiên.
- **Đề xuất:** Ưu tiên khóa hàng cha `projects` trong transaction trước khi
  so sánh hash và cấp version number; tạo/cập nhật save state cùng transaction.
  Có thể khởi tạo save-state lúc tạo project nếu mọi luồng tạo đều bảo đảm điều
  này. Unique `(project_id, version_number)` vẫn là lớp bảo vệ cuối; retry có
  giới hạn khi conflict.
- **SQL:** Không cần thay đổi schema.
- **Java:** Bắt buộc cho transaction, lock/upsert, so sánh nội dung, cập nhật
  trạng thái và retry có giới hạn; không tạo phiên bản trùng do autosave.
- **Frontend:** Không cần; API có thể trả trạng thái save hiện có.
- **Rủi ro migration/tương thích:** Không có thay đổi schema; cần tránh deadlock
  bằng thứ tự lock nhất quán và giới hạn retry.
- **Kiểm thử:** Hai autosave đồng thời cho project mới; hai autosave cùng hash;
  hash khác nhau; xung đột version number; rollback giữa lưu storage và cập
  nhật metadata; lỗi save không tạo trạng thái `saved` giả.

#### M-03 — Chưa có liên kết định danh OAuth bên ngoài

- **Tệp/bảng:** `02_tables.sql` / `users`, `user_credentials`;
  `DATA_DICTIONARY.md`; `RELATIONSHIPS.md`; MCD/MLD/MPD trong `MODELS.md`.
- **Hiện trạng:** Chỉ có user cục bộ/credential; không có mapping provider và
  subject ổn định.
- **Đề xuất:** Trước khi triển khai OAuth, thêm quan hệ `user_external_identities`
  với PK riêng; FK `user_id`; `provider_code`; `provider_subject` bất biến;
  `linked_at`, `last_used_at`, tùy chọn `unlinked_at`; UNIQUE toàn cục
  `(provider_code, provider_subject)` và index `user_id`. Không dùng email làm
  identity key và không lưu provider access/refresh token nếu không có yêu cầu
  rõ. Nếu cần lưu token, phải mã hóa bằng khóa ngoài database.
- **SQL:** Có, thêm bảng và FK/index/UNIQUE; cập nhật data dictionary, các mô
  hình và seed/catalog nếu sau này cần provider catalog. Không cần thêm bảng
  provider riêng trong giai đoạn đầu nếu `provider_code` được kiểm soát bởi
  backend.
- **Java:** Chỉ cần khi OAuth/account linking được triển khai. Xác minh issuer,
  audience, chữ ký, nonce/state và provider subject; linking chỉ từ phiên đã
  xác thực; không tự ghép tài khoản theo email.
- **Frontend:** Không cần hiện tại; cần luồng link/unlink và xác thực bổ sung
  khi bật OAuth.
- **Rủi ro migration/tương thích:** Thêm quan hệ mới không làm thay đổi user
  hiện tại. Không được tự liên kết user cũ bằng email. Chính sách unlink và
  nhiều identity cùng provider phải được quyết định trước khi bật.
- **Kiểm thử:** Provider subject không thể gắn vào hai user; account linking
  yêu cầu phiên đăng nhập; issuer/email không khớp không tự merge; unlink không
  xóa user hoặc credential cục bộ; subject được lookup chính xác theo provider.

#### M-04 — Trạng thái soft-delete và session có thể không đồng bộ

- **Tệp/bảng:** `users`, `account_statuses`, `auth_sessions`,
  `remembered_devices`, `refresh_tokens`; FK liên quan trong
  `03_constraints.sql`.
- **Hiện trạng:** `users.status_code` và `deleted_at` độc lập; xóa mềm user
  không tự revoke session/device.
- **Đề xuất:** Chốt `account_statuses.can_authenticate`/status là nguồn quyết
  định có được xác thực hay không; `deleted_at` là dấu thời gian soft-delete,
  không thay thế status. Khi disable/delete, cùng service transaction đặt
  status/timestamp, revoke toàn bộ session/refresh token/remembered device và
  ghi security event. Mọi request xác minh trạng thái account hiện tại. Reactivate
  không làm sống lại session cũ.
- **SQL:** Không bắt buộc đổi bảng. CHECK đồng bộ status và `deleted_at` chỉ nên
  thêm nếu chốt tập trạng thái terminal và cách restore; CHECK có thể hạn chế
  thêm status sau này.
- **Java:** Bắt buộc; thay đổi status và revoke phải nguyên tử. Cache xác thực
  phải invalidation được; không chỉ kiểm tra expiry của session.
- **Frontend:** Không cần đổi cấu trúc; khi có đăng nhập cần xử lý session bị
  revoke bằng yêu cầu đăng nhập lại, không lặp retry im lặng.
- **Rủi ro migration/tương thích:** Nếu có account cũ không nhất quán, cần
  báo cáo/chuẩn hóa trước khi áp dụng CHECK. Không khôi phục session khi account
  được mở lại.
- **Kiểm thử:** Disabled/deleted account không đăng nhập hoặc dùng session cũ;
  revoke refresh token/device; restore account yêu cầu đăng nhập mới; lỗi giữa
  đổi status và revoke phải rollback; endpoint kiểm tra status kể cả khi token
  chưa hết hạn.

#### M-05 — Tài liệu cardinality thể hiện FK nullable như bắt buộc

- **Tệp/bảng:** `RELATIONSHIPS.md`, ERD trong `MODELS.md`, hướng dẫn
  `POWERDESIGNER_GUIDE.md`; liên quan các nullable FK như challenge user,
  event actor, remembered device, category và latest version.
- **Hiện trạng:** Legend/đường ERD có thể được hiểu là mọi child luôn có đúng
  một parent, kể cả FK nullable.
- **Đề xuất:** Ghi optionality riêng cho mỗi FK nullable, sửa Mermaid cardinality
  liên quan và nêu rõ diagram tổng quan không thay thế mô hình vật lý. Đối chiếu
  từng FK với NULL/NOT NULL trong `02_tables.sql` và ON DELETE trong
  `03_constraints.sql`.
- **SQL:** Không.
- **Java:** Không; chỉ cần tuân theo nullable type/optional relation trong
  model.
- **Frontend:** Không.
- **Rủi ro migration/tương thích:** Không có; rủi ro là PowerDesigner model
  được dựng sai nếu tài liệu không nhất quán.
- **Kiểm thử:** Checklist tự so nullable FK, cardinality và ON DELETE; review
  MCD/MLD/MPD sau cập nhật; kiểm tra không đổi cấu trúc SQL khi chỉ sửa docs.

#### M-06 — Hash remembered-device chỉ unique trong từng user

- **Tệp/bảng:** `remembered_devices`; `03_constraints.sql` /
  `uq_remembered_devices_token`; `04_indexes.sql`.
- **Hiện trạng:** UNIQUE `(user_id, device_token_hash)` cho phép cùng hash
  thuộc user khác.
- **Quyết định hiện tại:** giữ UNIQUE `(user_id, device_token_hash)` vì flow
  cũ nhất quán với lookup luôn theo user. Token không được lookup toàn cục.
- **SQL:** Giữ composite unique; index user/expiry vẫn hỗ trợ lookup theo user.
- **Java:** Lookup phải luôn nhận `user_id`, sau đó kiểm tra digest, expiry,
  revocation và account status/deleted state.
- **Frontend:** Không.
- **Rủi ro migration/tương thích:** Trước khi đổi unique, phải phát hiện hash
  trùng giữa nhiều user; nếu có, revoke các token trùng và yêu cầu đăng ký lại.
  Không ảnh hưởng token mới có entropy đủ cao.
- **Kiểm thử:** Cùng hash không thể gắn hai user; lookup hash duy nhất; revoked,
  expired và token sai không khôi phục phiên; rotation token không làm lộ token
  rõ.

#### M-07 — Quy tắc authorization xuyên nhiều hàng chưa được bảo đảm

- **Tệp/bảng:** `projects`, `project_members`, `project_tags`,
  `project_tag_assignments`, `permissions`, `role_permissions`,
  `project_role_permissions`, `project_object_permissions`;
  `RELATIONSHIPS.md`, `DATA_DICTIONARY.md`.
- **Hiện trạng:** FK bảo đảm hàng tham chiếu tồn tại nhưng không bảo đảm owner
  có membership owner, tag thuộc cùng owner của project, hoặc permission scope
  khớp với loại bảng grant.
- **Đề xuất:** Giữ `projects.owner_user_id` là nguồn sự thật về ownership; không
  bắt buộc duplicate owner thành membership row trừ khi backend chọn mô hình đó
  một cách nhất quán. Java service kiểm tra project owner trước khi gán tag,
  cấp/thu hồi permission; chỉ chấp nhận permission có scope đúng với bảng
  mapping; cập nhật nhiều hàng trong cùng transaction. FK tiếp tục bảo đảm
  toàn vẹn tham chiếu.
- **SQL:** Không bắt buộc. Không thêm bảng permission mới. Trigger chỉ xem xét
  nếu yêu cầu enforcement cho cả DML trực tiếp được duyệt; trigger không thay
  authorization ở API.
- **Java:** Bắt buộc cho các thao tác tạo project, membership, tag, role grants
  và object permissions.
- **Frontend:** Không cần để bảo đảm an toàn; UI chỉ phản ánh kết quả server.
- **Rủi ro migration/tương thích:** Nếu đã có dữ liệu không nhất quán, cần
  audit và sửa có phê duyệt trước khi bật validation nghiêm ngặt. Không tự tạo
  membership owner hàng loạt vì có thể thay đổi semantics.
- **Kiểm thử:** Gán tag của user A vào project user B bị từ chối; permission
  global không dùng trong project grant và ngược lại; owner/member thay đổi
  đồng bộ; transaction rollback khi một phần thao tác lỗi.

#### M-08 — Xóa user làm mất bằng chứng chấp nhận policy

- **Tệp/bảng:** `user_policy_acceptances`, `policy_versions`, FK trong
  `03_constraints.sql`; `RELATIONSHIPS.md`.
- **Hiện trạng:** Xóa user hard-delete theo cascade và xóa toàn bộ acceptance
  rows.
- **Đề xuất:** Chưa chọn retention thay chủ sở hữu. Hai phương án cần đánh giá
  quyền riêng tư/pháp lý:
  1. Dùng soft-delete/anonymize user; giữ acceptance liên kết với tombstone
     không định danh, xóa credential/contact/token và lọc PII khỏi evidence.
  2. Nếu bắt buộc hard-delete user nhưng giữ evidence, đổi acceptance sang PK
     riêng, user FK nullable `ON DELETE SET NULL`, giữ policy version/thời gian
     và loại bỏ hoặc ẩn danh IP/metadata nhận diện.
  Nếu luật/chính sách yêu cầu xóa cả evidence, giữ cascade hiện tại và ghi rõ
  thời hạn xóa.
- **SQL:** Có nếu chọn giữ evidence sau hard-delete; phương án 2 cần thay PK,
  nullability, FK và index/unique phù hợp. Không cần thay SQL nếu chọn cascade
  hoặc soft-delete user.
- **Java:** Cần theo lựa chọn: workflow erase/anonymize hoặc purge evidence
  đúng thời hạn; bảo đảm không để PII trong `audit_logs`/security events ngoài
  quyết định lưu trữ.
- **Frontend:** Chỉ cần nếu có chức năng yêu cầu xóa tài khoản và phải hiển thị
  phạm vi dữ liệu được giữ/xóa; không tự quyết định qua UI.
- **Rủi ro migration/tương thích:** Giữ evidence có thể mâu thuẫn với yêu cầu
  xóa dữ liệu; xóa evidence có thể mâu thuẫn với nghĩa vụ chứng minh. Không
  thay đổi trước khi có quyết định pháp lý/chính sách.
- **Kiểm thử:** Xác minh hành vi sau xóa theo phương án; không còn PII ngoài
  chính sách; acceptance vẫn truy vấn được nếu phải giữ; cascade hoạt động nếu
  chọn xóa; log không chứa credential hoặc token.

#### M-09 — Baseline DDL không an toàn để chạy lại sau lỗi một phần

- **Tệp:** `README.md`; `01_create_database.sql` đến `08_app_user.sql`, đặc biệt
  `03_constraints.sql` và `04_indexes.sql`.
- **Hiện trạng:** Baseline có các ALTER/CREATE INDEX một lần; chạy lại sau khi
  một phần thành công sẽ báo duplicate và không tự xác định trạng thái dở dang.
- **Đề xuất:** Định nghĩa các file hiện tại là fresh-install baseline only.
  Trước production, chọn migration runner cho Java (đề xuất Flyway vì dùng
  versioned SQL migrations đơn giản) hoặc phương án tương đương; giữ migration
  bất biến, có version/checksum ledger, migration mới chỉ tiến về phía trước.
  Tách provisioning tài khoản DB khỏi schema migration. Có runbook backup,
  kiểm tra trạng thái và xử lý lỗi một phần; không chữa bằng rerun toàn bộ
  baseline.
- **SQL:** Có ở các migration tương lai, nhưng không sửa/generate trong nhiệm
  vụ này. Không thêm `IF NOT EXISTS` một cách máy móc để che drift.
- **Java:** Có nếu chọn Flyway/Liquibase phụ thuộc tích hợp build/startup và
  quản lý quyền migrate tách khỏi quyền runtime.
- **Frontend:** Không.
- **Rủi ro migration/tương thích:** Tooling chọn sai có thể khiến startup tự ý
  thay schema; migration account có quyền rộng hơn runtime. Chỉ chạy migration
  với phê duyệt, backup và staging; không chạy baseline lên database hiện hữu.
- **Kiểm thử:** Fresh install theo đúng thứ tự; migration upgrade từ baseline;
  cố tình lỗi giữa chừng trên staging cô lập và xác minh recovery; checksum
  mismatch bị chặn; chạy lại runner không áp dụng migration hai lần.

#### M-10 — Workload, index project-list và retention chưa được xác thực

- **Tệp/bảng:** `projects`, `audit_logs`, `login_events`, `security_events`,
  `project_activity_logs`, `project_versions`; `04_indexes.sql`; view/report
  liên quan.
- **Hiện trạng:** Chưa có index `(owner_user_id, updated_at)` cho query phổ
  biến “project của tôi, mới cập nhật trước”; bảng event/history không có chính
  sách retention/archive được chốt.
- **Đề xuất:** Chốt query Java thực tế, phân trang ổn định theo
  `(updated_at, project_id)`, chạy `EXPLAIN` và load test trên staging. Chỉ thêm
  index `(owner_user_id, updated_at)` nếu plan cho thấy cải thiện phù hợp; cân
  nhắc deleted/status filter sau khi đo query thật. Chốt retention theo từng
  loại event, cách archive và thời hạn backup trước production; không partition
  sớm nếu chưa có workload.
- **SQL:** Có thể có index mới sau đo đạc; retention có thể cần index timestamp
  theo query purge/archive đã định. Chưa thêm index nào chỉ theo suy đoán.
- **Java:** Có cho pagination/keyset, truy vấn có filter phù hợp và công việc
  archive/purge có giới hạn batch, checkpoint, audit.
- **Frontend:** Có thể cần hỗ trợ cursor/page khi API trả danh sách phân trang;
  không liên quan đến cấu trúc UI hiện tại.
- **Rủi ro migration/tương thích:** Index làm tăng dung lượng và write cost;
  thay retention có thể xóa bằng chứng cần thiết. Purge phải giới hạn batch và
  đo ảnh hưởng lock/replication/backup.
- **Kiểm thử:** `EXPLAIN` trên dữ liệu đại diện; benchmark query theo quy mô
  dự kiến; phân trang không thiếu/trùng khi updated_at giống nhau; retention
  chỉ xóa đúng loại và thời hạn; backup/restore và archive được kiểm chứng.

### Low

#### L-01 — Index owner của project_tags dư thừa

- **Tệp/bảng:** `04_indexes.sql` / `ix_project_tags_owner`;
  `03_constraints.sql` / unique `(owner_user_id, tag_name)`; FK tag owner.
- **Hiện trạng:** Index một cột `owner_user_id` được index UNIQUE hai cột bao
  phủ theo prefix.
- **Đề xuất:** Bỏ index đơn sau khi xác nhận MariaDB dùng leading prefix của
  unique index cho FK và truy vấn owner. Giữ unique `(owner_user_id, tag_name)`.
- **SQL:** Có, migration drop index được review; không chỉnh trực tiếp schema
  thật ngoài migration.
- **Java:** Không.
- **Frontend:** Không.
- **Rủi ro migration/tương thích:** Có thể làm chậm query nếu có workload đặc
  thù hoặc optimizer chọn khác; đo `EXPLAIN` trước/sau.
- **Kiểm thử:** FK vẫn được hỗ trợ bởi index phù hợp; benchmark truy vấn owner
  tag; xác nhận không có query phụ thuộc index hint.

#### L-02 — Mô hình ghi ProjectShareLink sai loại quan hệ và version cũ

- **Tệp:** `MODELS.md`, đối chiếu `README.md` và `POWERDESIGNER_GUIDE.md`.
- **Hiện trạng:** `ProjectShareLink` bị mô tả như N:N bridge dù là thực thể
  grant/bearer link thuộc project; version MariaDB trong tài liệu mô hình đã
  lỗi thời.
- **Đề xuất:** Mô tả Project 1:N ShareLink; mỗi link thuộc đúng một project,
  không có user endpoint ở phía người nhận. Sửa vị trí trong nhóm entity,
  Mermaid/cardinality/UML liên quan và đồng bộ phiên bản mục tiêu
  MariaDB 10.11.14 theo trạng thái đã ghi nhận.
- **SQL:** Không.
- **Java:** Không phát sinh từ sửa tài liệu.
- **Frontend:** Không.
- **Rủi ro migration/tương thích:** Không; cần giữ các sơ đồ MCD/MLD/MPD nhất
  quán và không làm hiểu nhầm share link là membership.
- **Kiểm thử:** Review quan hệ với `02_tables.sql`; xác nhận không có endpoint
  user/bridge giả; kiểm tra version docs đồng nhất.

#### L-03 — Script app-user có placeholder password chạy được

- **Tệp:** `08_app_user.sql`, `README.md` / hướng dẫn triển khai.
- **Hiện trạng:** Chạy script unchanged có thể tạo credential dễ đoán dù có
  cảnh báo trong file.
- **Đề xuất:** Không đưa file này vào baseline tự động. Tài khoản runtime phải
  được cấp secret ngẫu nhiên qua quy trình bảo mật tại máy triển khai/secret
  manager; tuyệt đối không ghi secret vào Git, tài liệu, shell history hay
  log. Chuyển script thành hướng dẫn/manual template không thể vô tình chạy
  placeholder, hoặc quy trình triển khai sinh nội dung cục bộ được bảo vệ và
  dọn sau khi dùng. Runtime account chỉ có quyền database cần thiết, không dùng
  root.
- **SQL:** Chỉ cần chỉnh script provisioning khi remediation được duyệt; không
  thay đổi schema. Không thay placeholder bằng một mật khẩu thật trong repo.
- **Java:** Cấu hình credential từ secret provider/environment an toàn; không
  ghi credential ra log.
- **Frontend:** Không.
- **Rủi ro migration/tương thích:** Nếu placeholder từng được dùng, phải rotate
  ngay và kiểm tra quyền/account access; không giả định nó chưa từng chạy nếu
  không có xác nhận.
- **Kiểm thử:** Automated baseline không tạo account có placeholder; runtime
  không dùng root; secret không xuất hiện trong Git/log/process output; quyền
  account giới hạn đúng database.

#### L-04 — Quy ước Java cho `BIGINT UNSIGNED` chưa được chọn

- **Tệp:** `02_tables.sql`; `MODELS.md`; tương lai là Java/JDBC entities.
- **Hiện trạng:** `BIGINT UNSIGNED` vượt quá miền `Long` có dấu của Java.
- **Đề xuất:** Ưu tiên map sang `BigInteger` cho đúng miền SQL. Nếu ORM hoặc
  thiết kế API chọn `Long`, phải áp dụng miền signed-range có kiểm tra và ghi
  thành invariant; không ép kiểu âm thầm. JSON/API ID phải serialize nhất quán.
- **SQL:** Không đổi theo khuyến nghị `BigInteger`. Đổi tất cả PK/FK sang signed
  chỉ khi chủ sở hữu chọn giới hạn signed và đã đánh giá phạm vi migration.
- **Java:** Bắt buộc chọn một mapping thống nhất trước khi tạo entity/DTO.
- **Frontend:** Không đổi ngay; API phải định nghĩa ID dạng string hoặc number
  an toàn theo khả năng của client.
- **Rủi ro migration/tương thích:** `BigInteger` có thể cần converter/serializer;
  đổi PK/FK signed sau khi có dữ liệu là thay đổi lớn. Không trộn kiểu giữa các
  quan hệ.
- **Kiểm thử:** Mapping round-trip JDBC; biên `Long.MAX_VALUE` và giá trị
  `UNSIGNED` lớn hơn; JSON không mất chính xác; FK Java có cùng kiểu.

#### L-05 — View storage usage không trả project có 0 file

- **Tệp/bảng:** `06_views.sql` / `v_project_storage_usage`; `projects`,
  `project_versions`, `project_assets`, `storage_objects`.
- **Hiện trạng:** View bắt đầu từ tập versions/assets nên project không có file
  không có hàng kết quả.
- **Đề xuất:** Nếu đây là báo cáo “mọi project”, sửa view bắt đầu từ project
  chưa xóa rồi LEFT JOIN tập storage đã aggregate, trả `storage_bytes=0` và
  `storage_object_count=0`. Nếu chỉ cần thống kê project có storage, giữ view
  và yêu cầu consumer LEFT JOIN. Chọn một semantics duy nhất, đặt tên/mô tả rõ.
- **SQL:** Có nếu yêu cầu inventory đầy đủ: `CREATE OR REPLACE VIEW` trong
  migration; không thay schema bảng.
- **Java:** Không nếu query view đúng semantics; consumer cần xử lý zero rows
  nếu giữ view hiện tại.
- **Frontend:** Chỉ cập nhật dashboard/monitoring nếu nó cần hiển thị mọi
  project với số 0; không thay đổi UI khác.
- **Rủi ro migration/tương thích:** Sửa view có thể làm số hàng tăng và ảnh
  hưởng báo cáo hiện tại; `UNION` hiện loại duplicate storage ID trong cùng
  project, cần giữ nguyên ý nghĩa đếm object duy nhất.
- **Kiểm thử:** Project không file trả 0; project có version, asset, cùng một
  storage object được tham chiếu ở cả hai nơi vẫn đếm đúng một lần; deleted
  storage object không tính; project soft-deleted theo đúng semantics được
  chọn.

## 3. Các thay đổi schema và đặc tả

Các thay đổi SQL đã có trong baseline hoặc migration có phiên bản; các yêu cầu
đầu Java vẫn chưa được triển khai runtime:

1. H-01: tùy chọn CHECK giới hạn `auth_challenges.attempt_count` sau khi duyệt
   ngưỡng. HMAC không cần đổi kiểu `challenge_hash` nếu dùng cùng 64 ký tự hex.
2. H-02: `project_roles.is_shareable` với CHECK boolean; seed role theo chính
   sách; `project_share_links.expires_at NOT NULL` và constraint expiry phù
   hợp. Backend vẫn là nơi kiểm tra role eligibility và lifetime tối đa.
3. M-03: bảng `user_external_identities` với FK, UNIQUE provider/subject và
   index user, chỉ trước khi bật OAuth.
4. M-06: giữ UNIQUE remembered-device `(user_id, device_token_hash)` và quy
   định lookup chỉ theo user. Global lookup là phương án khác cần đổi schema.
5. M-08: chỉ nếu giữ acceptance sau hard-delete, thiết kế lại PK/FK để có thể
   detach user mà vẫn lưu evidence đã giảm định danh.
6. M-10: index owner/sort hoặc timestamp chỉ sau `EXPLAIN`/load test.
7. L-01: drop index tag-owner dư thừa sau xác thực query plan.
8. L-05: thay view nếu đã chọn inventory có project zero-byte.

Không có thay đổi SQL mặc định cho H-03, M-01, M-02, M-04, M-05, M-07, L-02
hoặc L-04; các mục này chủ yếu là quy tắc Java/tài liệu. Không thêm trigger mặc
định; chỉ đề xuất trigger khi một invariant liên bảng cần được bảo vệ cả với
DML trực tiếp và chủ sở hữu phê duyệt chi phí tương ứng.

## 4. Quy tắc authorization backend Java đề xuất

1. Tạo một authorization service trung tâm; không để controller/repository tự
   suy diễn quyền theo tên role.
2. Mọi yêu cầu xác thực kiểm tra session/token còn hạn, chưa revoke và tài khoản
   có trạng thái cho phép xác thực; kiểm tra account state hiện tại, không chỉ
   trạng thái lúc phát hành token.
3. Mọi thao tác project bắt đầu bằng xác minh project tồn tại, chưa soft-delete
   và caller là owner, thành viên active có permission cần thiết, hoặc có share
   grant hợp lệ với scope giới hạn. `project_id`, object ID hay storage key
   không phải authorization.
4. Áp dụng cùng guard cho versions, assets, object tree, import/export,
   autosave, restore, delete, share creation/revocation và download.
5. Share link là bearer capability hẹp: hash token, expiry bắt buộc, không
   revoked, project active, role shareable. Không bao giờ cấp owner hoặc quyền
   quản lý thành viên qua link.
6. Trước khi ghi role/permission, kiểm tra active state, scope, resource và
   action; chặn inheritance cycle ở tầng service.
7. Tag/project ownership và owner/member lifecycle được kiểm tra và cập nhật
   trong cùng transaction. `projects.owner_user_id` là nguồn sự thật mặc định.
8. Dùng deny-by-default; admin privilege phải có permission global explicit,
   audit đầy đủ và không bypass kiểm tra trạng thái account.
9. Trả lỗi nhất quán; cân nhắc 404 cho resource không được phép để giảm
   enumeration. Không ghi password, OTP, HMAC key, session/refresh/share token
   vào log.
10. Các hoạt động storage dùng checksum, schema version và idempotent cleanup;
    database transaction không được giả định atomic với filesystem.

## 5. Yêu cầu bảo mật

- Password tiếp tục lưu bằng password hash phù hợp, không plaintext.
- OTP/challenge dùng HMAC key nằm ngoài DB/Git; TTL, attempt cap và rate limit
  bắt buộc. Share/session/refresh/device tokens chỉ lưu digest; token nguồn có
  entropy cao.
- Secrets cấp cho runtime qua secret manager/protected deployment, không đưa
  vào SQL, tài liệu hoặc Git. Không dùng MariaDB root cho backend.
- Phân quyền project luôn server-side; DB account không được xem là ranh giới
  tenant.
- Mọi thay đổi trạng thái account, role, permission, share và xóa dữ liệu nhạy
  cảm có audit event, nhưng log không chứa bearer secret.
- Hạn chế dữ liệu PII trong event/audit; retention và xóa/anonymize phải theo
  chính sách được duyệt.
- Dùng parameterized query; migration account riêng với runtime account; chỉ
  cấp quyền cần thiết.
- Không đưa HMAC key, OAuth client secret, DB password hoặc token thật vào
  sample/seed.

## 6. Chiến lược migration và tương thích

1. **Phê duyệt chính sách:** Chốt các quyết định ở mục 9 trước khi tạo DDL hoặc
   backend rules.
2. **Xác nhận trạng thái triển khai:** Trạng thái được ghi nhận từ công việc
   trước là chưa tạo schema `usad`; kế hoạch này không kết nối VPS để xác minh.
   Trước triển khai phải kiểm tra inventory bằng quy trình được chủ sở hữu cho
   phép. Nếu chưa có schema/dữ liệu, cập nhật fresh-install baseline và tài
   liệu cùng một change review. Nếu đã có dữ liệu, chỉ dùng migration forward,
   không chạy lại baseline.
3. **Versioning:** Duyệt một migration runner (đề xuất Flyway) và versioned,
   immutable migrations. Provisioning DB account nằm ngoài migration runtime.
4. **Thứ tự thiết kế:** Sửa mô hình và data dictionary trước; cập nhật MCD/MLD/
   MPD; sau đó tạo migration; review generated diff với SQL; cuối cùng thử trên
   MariaDB staging cô lập phiên bản 10.11 tương thích với mục tiêu VPS.
5. **Backfill có kiểm soát:** Với expiry/unique change, đo dữ liệu trùng hoặc
   NULL trước; xây dựng backfill/revoke theo chính sách đã duyệt; xác minh
   counts trước và sau. Không gán expiry tùy ý.
6. **Rollout ứng dụng:** Deploy schema tương thích trước hoặc theo expand/contract
   đã kiểm thử; deploy Java guard/HMAC logic; xác minh audit/metrics; loại bỏ
   tương thích cũ sau khi dữ liệu/challenge cũ hết hạn.
7. **Recovery:** Backup trước migration, lưu checksum/version, ghi rõ bước
   recovery. Vì DDL MariaDB có thể commit riêng, rollback không được giả định
   chỉ bằng transaction; ưu tiên forward-fix đã review.
8. **Production gate:** Không triển khai nếu thiếu test matrix, backup/restore
   đã thử, chủ sở hữu policy approval hoặc xác nhận quyền DB runtime.

## 7. Kế hoạch kiểm thử

### Unit và service tests

- H-01: digest HMAC, expiry, consume-once, attempt limit, concurrent attempt,
  account/source throttling, key rotation.
- H-02: allow/deny role, expiry, revoke, token secrecy, audit event.
- H-03/M-04/M-07: ma trận quyền, trạng thái user, scope, owner/tag/project
  invariants và deny-by-default.
- M-02: concurrent first save, dedup cùng hash, version retry và trạng thái lỗi.
- M-01: hard purge sequencing, soft delete, idempotent external cleanup.
- M-03: external identity uniqueness, verified linking, unlink và không auto
  merge theo email.

### MariaDB integration tests (staging cô lập, chỉ sau phê duyệt)

- Tạo toàn bộ schema mới theo thứ tự runner; kiểm tra PK/FK/UNIQUE/CHECK và
  nullable constraints.
- Test cascade/restrict lineage và các thay đổi expiry/identity/device index.
- Test view storage usage với 0/1/nhiều file và tham chiếu storage object lặp.
- Chạy migration upgrade/recovery trên fixture; xác nhận checksum và trạng thái
  partial failure.
- Dùng `EXPLAIN`/benchmark cho owner project listing và retention query trước
  khi thêm index.

### Security/integration tests

- Bảng kiểm mọi endpoint dùng authorization guard; thử caller không thuộc
  project, ID thay thế, link expired/revoked, user disabled/deleted.
- Xác nhận response không tiết lộ existence theo chính sách API; log không có
  token/password/OTP/secret.
- Kiểm tra OAuth issuer/subject khi tính năng được bật; không tự ghép tài khoản
  theo email.

### Documentation/model checks

- Đối chiếu mỗi nullable FK với optionality trên ERD.
- Đối chiếu entity, PK/FK, cardinality, identifying status và ON DELETE giữa
  SQL, `DATA_DICTIONARY.md`, `RELATIONSHIPS.md`, `MODELS.md` và PowerDesigner.
- Xác nhận mọi project vẫn tham chiếu một trong bốn Studio hiện có hoặc Studio
  được đăng ký mới; không tạo database riêng theo Studio.

## 8. Thứ tự thực hiện sau khi được duyệt

1. Chốt quyết định owner và chính sách bảo mật/retention.
2. Cập nhật thiết kế khái niệm và tài liệu: M-05, L-02, L-04, các quan hệ mới.
3. Chốt H-01/H-02 schema và security contract; chuẩn hóa HMAC, share roles và
   expiry trước khi bật API.
4. Tạo/duyệt schema changes cho M-03/M-06/M-08 (nếu được chọn), L-01 và L-05;
   M-10 chỉ sau workload review.
5. Chọn migration tool; xây baseline hoặc forward migrations có versioning.
6. Triển khai Java auth/session/authorization services: H-03, M-04, M-07.
7. Triển khai autosave và deletion/storage lifecycle: M-01, M-02.
8. Chạy unit, integration, security, migration và performance tests trên staging.
9. Review quyền runtime, backup, monitoring và recovery; chỉ sau đó mới xem xét
   triển khai production theo phê duyệt riêng.

## 9. Các quyết định cần chủ sở hữu phê duyệt

Không mục nào dưới đây được coi là đã được chủ sở hữu lựa chọn. Các khuyến nghị
trong ngoặc là phương án đề xuất để duyệt:

1. **H-01 — OTP policy:** TTL cho từng purpose, số lần thử tối đa, rate-limit
   theo tài khoản/IP và thời gian khóa (đề xuất mặc định ban đầu: OTP ngắn hạn,
   tối đa 5 lần thử, có giới hạn theo cả tài khoản và IP; cần chọn giá trị cuối).
2. **H-01 — HMAC key rotation:** Khi xoay khóa, chấp nhận vô hiệu challenge đang
   hoạt động hay cần hỗ trợ nhiều key version đồng thời (đề xuất: TTL ngắn và
   hết hạn challenge cũ; thêm key ID chỉ nếu cần chuyển không gián đoạn).
3. **H-02 — Role được chia sẻ:** Chỉ viewer hay viewer và editor; owner luôn bị
   cấm (đề xuất: viewer mặc định, editor chỉ bật sau phê duyệt).
4. **H-02 — Expiry:** Lifetime mặc định/tối đa và người tạo link có được chọn
   expiry hay không (đề xuất expiry bắt buộc, server đặt mặc định và có trần;
   giá trị cụ thể cần duyệt).
5. **H-03 — Authorization contract:** Quyền chính xác của owner/member/share,
   quyền Admin toàn cục, và phản hồi 403 hay 404 cho resource không được phép
   (đề xuất deny-by-default, share role hẹp, 404 khi cần tránh enumeration).
6. **M-01 — Project/version deletion:** Soft-delete hay hard-delete, thời hạn
   giữ versions/assets và thời điểm purge storage (đề xuất soft-delete trước,
   hard purge chỉ qua job có thể kiểm toán).
7. **M-03 — OAuth:** Provider nào sẽ hỗ trợ đầu tiên, có cho nhiều identity
   cùng provider trên một user hay không, và chính sách unlink (đề xuất khóa
   định danh toàn cục theo `(provider_code, provider_subject)`; không auto-link
   theo email).
8. **M-04 — Account lifecycle:** Status nào được đăng nhập, trạng thái terminal
   nào tương ứng `deleted_at`, và restore account có bắt buộc đăng nhập lại
   không (đề xuất status là nguồn xác thực, session cũ không được khôi phục).
9. **M-08 — Policy acceptance:** Có cần giữ evidence sau khi xóa tài khoản,
   retention duration, và mức anonymization/IP/user-agent được phép (cần quyết
   định theo chính sách/pháp lý trước khi đổi FK).
10. **M-09 — Migration runner:** Flyway, Liquibase hay quy trình versioned SQL
    khác (đề xuất Flyway; runtime account không có quyền migrate).
11. **M-10 — Performance/retention:** Quy mô dự kiến, query project-list,
    retention/archive duration cho audit/login/security/activity/version và
    yêu cầu báo cáo (index chỉ thêm sau staging `EXPLAIN`/load test).
12. **L-04 — Java unsigned IDs:** Chọn `BigInteger` end-to-end hay giới hạn
    signed-range có kiểm tra (đề xuất `BigInteger` để khớp chính xác SQL).
13. **L-05 — Storage view:** View phải trả mọi project với `0` byte, hay chỉ
    trả project có storage và consumer tự LEFT JOIN (đề xuất inventory monitoring
    trả đủ mọi project).
14. **H-02 — Database enforcement:** Chấp nhận Java service là nơi enforce
    `is_shareable`, hay yêu cầu trigger MariaDB để chặn DML trực tiếp (đề xuất
    service enforcement, không thêm trigger nếu không có nhu cầu trực tiếp).

## 10. Kết luận

Thiết kế hiện có có nền tảng quan hệ phù hợp để giữ một database MariaDB và mở
rộng cả Database, Diagram, Vector, Chart Studio. Tuy nhiên, chưa nên coi schema
đủ điều kiện production cho tới khi H-01/H-02 được chốt và kiểm chứng, H-03
được triển khai đầy đủ trong backend, trạng thái xóa/retention được quyết định,
và migration/recovery được thử trên staging. Các đề xuất trong file này chưa
được triển khai; cần chủ sở hữu duyệt các mục tại phần 9 trước khi bắt đầu sửa
SQL hoặc xây backend.
