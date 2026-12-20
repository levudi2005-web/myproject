# USaD Database Studio

Database Studio là công cụ thiết kế cơ sở dữ liệu chạy hoàn toàn trong trình duyệt tại
`/tools/database-studio/`. Toàn bộ phân tích SQL, vẽ sơ đồ, chỉnh sửa mô hình, sinh SQL và lưu trữ
đều thực hiện phía client bằng HTML5/CSS3/JavaScript thuần + ES Modules; **không có backend riêng,
không gửi SQL hoặc sơ đồ lên máy chủ** (chỉ tải tệp tĩnh từ chính website USaD).

## Tính năng chính

- **Nhập SQL DDL** cho 6 DBMS: PostgreSQL, MariaDB, MySQL, Oracle Database, Microsoft SQL Server, SQLite.
  Hỗ trợ dán SQL, mở tệp `.sql`, chọn DBMS hoặc **Tự nhận diện** (có cảnh báo và yêu cầu chọn thủ công
  khi không chắc chắn, ví dụ MySQL/MariaDB).
- **Sơ đồ tương tác**: SVG renderer tự viết (bảng, cột, badge PK/FK/UQ/AI/NN, kiểu dữ liệu, crow's foot
  hoặc 1/N, connector trực giao bo góc, self-reference, composite key), zoom/pan (d3-zoom), kéo bảng
  (interact.js), marquee/multi-select, context menu, thu gọn bảng, highlight bảng liên quan.
- **Bố cục tự động** bằng ELK (elkjs) với 4 hướng RIGHT/LEFT/DOWN/UP, fallback layout tất định nếu ELK lỗi.
- **Chỉnh sửa thủ công**: thêm/xóa/đổi tên/nhân bản bảng, thêm/xóa/sắp xếp cột, đổi kiểu/thuộc tính,
  thêm quan hệ bằng hộp thoại hoặc kéo từ nút tròn cạnh cột sang bảng/cột đích (tự tạo cột FK sau khi xác nhận),
  hỗ trợ khóa chính/khóa ngoại ghép, chỉ mục, ràng buộc CHECK.
- **Đồng bộ hai chiều SQL ↔ sơ đồ** trên một canonical model duy nhất: sửa Canvas/Inspector tự sinh lại SQL;
  sửa SQL thủ công sẽ được giữ nguyên (đánh dấu “chưa đồng bộ”), không bị ghi đè khi sơ đồ thay đổi;
  nút “Sinh lại SQL” hỏi xác nhận trước khi ghi đè.
- **5 chế độ xem thực sự khác nhau**: ERD, MCD (Merise: ẩn khóa ngoại, bảng nối/quan hệ → association),
  MLD (ẩn kiểu vật lý, hiển thị PK/FK), MPD (kiểu đầy đủ, mặc định, chỉ mục), Chen (thực thể + hình thoi quan hệ + bản số 1/N).
- **SQL Generator riêng cho từng DBMS** với kiểu dữ liệu, quoting, identity/auto increment, ràng buộc tham chiếu
  và cảnh báo tương thích khi chuyển đổi (ví dụ BOOLEAN → NUMBER(1)/BIT/INTEGER, mất múi giờ, VARCHAR > 4000 → CLOB...).
- **Định dạng SQL** bằng sql-formatter cho cả 6 dialect.
- **Kiểm tra/Validation**: bảng không có PK, trùng tên, FK lệch kiểu, tham chiếu không hợp lệ,
  từ khóa dành riêng, bảng cô lập, cảnh báo tương thích xuất theo DBMS.
- **Lưu trữ cục bộ** bằng Dexie.js/IndexedDB: nhiều dự án, tự động lưu (debounce), khôi phục sau reload,
  quản lý dự án (tạo/đổi tên/nhân bản/xóa/xóa tất cả/nhập-xuất JSON); fallback localStorage/bộ nhớ
  kèm cảnh báo khi trình duyệt không hỗ trợ IndexedDB.
- **Undo/Redo** dựa trên command snapshot có giới hạn, gộp thao tác kéo liên tục thành một bước.
- **Nhập/Xuất tệp**: `.sql`, dự án JSON (`.usad.json`), JSON nén gzip (`.usad.json.gz` bằng fflate),
  SVG, PNG (tỉ lệ 1×/2×/3×), PDF (svg2pdf.js + jsPDF, fallback raster nếu cần), MLD text, Markdown.
- **VI/EN** đầy đủ (cùng khóa `usad_language`) và **Light/Dark** đồng bộ với phần còn lại của USaD (`usad_theme`),
  phong cách Barlow Semi Condensed + bảng màu xanh USaD.
- **Responsive**: desktop ≥1181px, tablet 901–1180px (tự ẩn sidebar/inspector để ưu tiên canvas),
  mobile ≤900px có thanh tab riêng (Sơ đồ / SQL / Đối tượng / Thuộc tính).
- **Bảo mật**: mọi dữ liệu người dùng được ghi bằng `textContent`/`createElement`/`createElementNS`;
  không dùng `innerHTML`, `insertAdjacentHTML`, `eval`, `Function`, `alert/confirm/prompt` gốc của trình duyệt,
  không gọi mạng từ mã Studio (có test tĩnh kiểm chứng); giới hạn 2 MB / 5000 câu lệnh khi nhập.

## Thư viện sử dụng (pinned, self-hosted trong `vendor/`)

| Thư viện | Phiên bản | License | Mục đích |
| --- | --- | --- | --- |
| node-sql-parser | 5.3.12 | Apache-2.0 | Parser chính cho MySQL, MariaDB, PostgreSQL, SQLite, SQL Server (nạp lazy theo dialect) |
| @dbml/core | 13.1.1 | Apache-2.0 | Fallback cuối cho `CREATE TABLE` (chủ yếu Oracle) — nạp lazy |
| big-integer | 1.6.52 | MIT | Phụ thuộc của node-sql-parser |
| sql-formatter | 15.4.11 | MIT | Định dạng SQL 6 dialect |
| elkjs | 0.9.3 | EPL-2.0 OR GPL-3.0-or-later | Layout tự động (nạp lazy khi bấm Tự động bố trí) |
| interact.js | 1.10.27 | MIT | Kéo bảng trên canvas |
| d3 | 7.9.0 | ISC | d3-zoom/d3-selection cho zoom/pan |
| Dexie.js | 4.0.10 | Apache-2.0 | IndexedDB cho lưu trữ dự án |
| Fuse.js | 7.1.0 | Apache-2.0 | Tìm kiếm mờ bảng/cột |
| fflate | 0.8.2 | MIT | Nén/giải nén gzip cho dự án JSON |
| jsPDF | 2.5.2 | MIT | Xuất PDF |
| svg2pdf.js | 2.2.4 | MIT | Chuyển SVG → PDF vector |

Đã **đánh giá nhưng không đưa vào** (tránh trùng chức năng): `selecto` (tự hiện thực marquee bằng pointer event
trên SVG), `zod` (validator chuyên biệt cho model + cảnh báo xuất SQL), `jsondiffpatch`
(undo/redo dùng snapshot có giới hạn). Chi tiết license và liên kết: `licenses.html` và `vendor/licenses/*.txt`.

Không có bước build; không phụ thuộc CDN lúc chạy. Mọi tệp thư viện là `.js`/`.mjs` đã đổi tên `.js`
(vì Nginx chỉ phục vụ MIME JavaScript cho `.js`). `vendor/package.json` (`type: module`) chỉ phục vụ Node test.

## Kiến trúc mã nguồn

```text
tools/database-studio/
├── index.html                  # Trang ứng dụng (header, toolbar, sidebar, SQL editor, canvas, inspector, status)
├── licenses.html               # Trang license thư viện
├── style.css                   # Giao diện USaD + style SVG canvas + responsive
├── js/
│   ├── main.js                 # Bootstrap, wiring sự kiện, render UI, store events, keyboard shortcuts
│   ├── store.js                # AppStore: model canonical, SQL, selection, history, autosave, layout, sync
│   ├── model.js                # Canonical model {tables, relations, positions, meta}, reconcile
│   ├── commands.js             # Mutation commands thuần (add/update/delete table/column/relation/index...)
│   ├── history.js              # Undo/redo snapshot có giới hạn + gộp mergeKey (drag)
│   ├── validator.js            # Validation model + cảnh báo tương thích theo dialect
│   ├── notations.js            # buildView(model, view): ERD/MCD/MLD/MPD/Chen
│   ├── splitter.js             # Tách câu lệnh SQL (quote/comment/bracket/dollar/GO, số dòng)
│   ├── formatter.js            # Bọc sql-formatter (không ném lỗi ra UI)
│   ├── storage.js              # Dexie/IndexedDB + fallback localStorage/memory
│   ├── export.js               # JSON, gzip, SVG, PNG, PDF, MLD, Markdown, tải tệp
│   ├── dialogs.js              # Quản lý dự án, nhập, xuất, trợ giúp
│   ├── i18n.js, i18n-vi.js, i18n-en.js, theme.js, ui.js, licenses.js
│   ├── parser/
│   │   ├── index.js            # parseSql(), auto-detect export, capabilities
│   │   ├── mysql.js, mariadb.js, postgres.js, oracle.js, sqlserver.js, sqlite.js, fallback.js
│   │   ├── adapter-common.js   # Thứ tự thử: node-sql-parser → built-in → DBML fallback
│   │   ├── tokenizer.js        # Tokenizer SQL (6 dialect)
│   │   ├── builtin.js          # Parser DDL nội bộ (CREATE/ALTER/INDEX/COMMENT/DROP...)
│   │   ├── nsp-convert.js      # AST node-sql-parser → operations
│   │   ├── type-map.js         # Chuẩn hóa kiểu dữ liệu
│   │   ├── dbml-convert.js     # Database @dbml/core → operations
│   │   ├── detect.js           # Nhận diện dialect có độ tin cậy + lý do
│   │   └── vendor-loader.js    # Nạp lazy vendor script trong browser
│   ├── generator/              # index.js, common.js + mysql/mariadb/postgres/oracle/sqlserver/sqlite.js
│   ├── canvas/
│   │   ├── render.js           # SVG renderer (createElementNS, textContent)
│   │   ├── connectors.js       # Routing trực giao + crow's foot + điểm nối
│   │   ├── layout.js           # ELK layout + fallback layered
│   │   └── interaction.js      # d3-zoom, interact.js drag, marquee, connect gesture, context menu
│   └── editor/
│       ├── sql-editor.js       # Textarea + gutter lỗi/cảnh báo, Ctrl+Enter, Tab
│       ├── inspector.js        # Thuộc tính bảng/cột/quan hệ
│       ├── table-editor.js     # Action bảng/cột/chỉ mục + dialog
│       └── relation-editor.js  # Dialog thêm quan hệ, xử lý drag-connect, xóa quan hệ
├── vendor/                     # Thư viện pin + license
├── tests/                      # Node tests (node --test tests/) + fixtures SQL 6 DBMS
│   └── helpers/node-libs.js    # Nạp vendor UMD/ESM trong Node cho test
└── package.json                # type: module, script test, devDependency fake-indexeddb
```

### Canonical model (`usad.database.model/1`)

```json
{
  "format": "usad.database.model/1",
  "dialect": "postgres",
  "tables": [{
    "id": "t_...", "schema": "", "name": "users", "color": "", "note": "", "external": false,
    "collapsed": false,
    "columns": [{
      "id": "c_...", "name": "id", "type": "INT", "length": null, "precision": null, "scale": null,
      "nullable": false, "notNull": true, "primaryKey": true, "unique": false, "autoIncrement": true,
      "defaultValue": null, "note": "", "originalType": "SERIAL"
    }],
    "indexes": [{ "id": "i_...", "name": "ix_users_email", "columns": ["c_..."], "unique": false }],
    "checks": [{ "id": "k_...", "name": "", "expression": "age >= 0" }]
  }],
  "relations": [{
    "id": "r_...", "fromTable": "t_child", "fromColumns": ["c_a", "c_b"],
    "toTable": "t_parent", "toColumns": ["c_x", "c_y"],
    "relationType": "many-to-one", "cardinality": "1:N", "nullable": true,
    "onDelete": "CASCADE", "onUpdate": "", "constraintName": "fk_child_parent"
  }],
  "positions": { "t_...": { "x": 80, "y": 80 } },
  "meta": { "name": "Project", "view": "erd", "notation": "crowfoot", "layoutDirection": "RIGHT", "schemas": ["app"] }
}
```

- Mọi tham chiếu dùng **ID ổn định** (`t_`, `c_`, `r_`, `i_`, `k_`), không dùng tên bảng làm khóa → đổi tên không làm mất quan hệ.
- Khi nhập lại SQL trên model hiện có, `OperationApplier` khớp theo schema+tên để giữ ID, vị trí, màu, ghi chú
  và `constraintName` cũ; màu/ghi chú/vị trí không có trong SQL vẫn được bảo toàn.
- Composite PK: tập cột `primaryKey: true`; composite FK: mảng `fromColumns`/`toColumns` cùng độ dài.
- Dự án lưu trong IndexedDB có format `usad.database.project/1` gồm `{id, name, dialect, createdAt, updatedAt, model, sql, sqlDirty}`;
  tệp xuất JSON bọc trong `{format: "usad.database.project/1", exportedAt, app, project}`.

## Phạm vi cú pháp đã kiểm thử và giới hạn

Fixture thật cho từng DBMS nằm tại `tests/fixtures/*.sql`, được kiểm thử ở cả nhánh thư viện và
nhánh built-in fallback (`parser-fixtures.test.js`, `parser-details.test.js`, `generator-roundtrip.test.js`).
Cùng thông tin hiển thị trong hộp thoại Trợ giúp của ứng dụng.

| DBMS | Parser chính | Đã kiểm thử | Giới hạn đã biết |
| --- | --- | --- | --- |
| PostgreSQL | node-sql-parser 5.3.12 | CREATE TABLE có schema/quote, SERIAL & GENERATED AS IDENTITY, DEFAULT có cast, composite PK/UNIQUE/FK, ON DELETE/UPDATE, ALTER TABLE ADD/ALTER COLUMN/SET DEFAULT, COMMENT ON TABLE/COLUMN, CREATE [UNIQUE] INDEX, DROP, dollar-quoted string | CREATE TABLE AS/LIKE/PARTITION báo unsupported; array type giữ base + `originalType`; partial/expression index bỏ qua kèm cảnh báo; view/function/trigger/extension bỏ qua kèm cảnh báo |
| MySQL | node-sql-parser 5.3.12 | CREATE TABLE, ENGINE/CHARSET, AUTO_INCREMENT, ENUM/SET, COMMENT cột, UNIQUE KEY/KEY/INDEX, FK actions, ALTER ADD/DROP/MODIFY/CHANGE/RENAME, CREATE [UNIQUE] INDEX, DROP | CREATE TABLE AS/LIKE unsupported; generated column & functional index không biểu diễn; FULLTEXT/SPATIAL thành index thường; trigger/view/routine bỏ qua |
| MariaDB | node-sql-parser 5.3.12 | Như MySQL + marker MariaDB; ENUM/JSON/DATETIME(6); CREATE SEQUENCE bị bỏ qua kèm cảnh báo | System-versioned table/sequence không mô hình hóa; generated column/functional index không biểu diễn; view/trigger bỏ qua |
| Oracle | Built-in parser (DBML fallback cho CREATE TABLE) | NUMBER(p,s), VARCHAR2/NVARCHAR2, CLOB, RAW, TIMESTAMP WITH TIME ZONE, GENERATED BY DEFAULT AS IDENTITY, DEFAULT SYSTIMESTAMP, composite PK/UNIQUE/FK, ALTER ADD (...)/MODIFY/ADD CONSTRAINT, CREATE INDEX, COMMENT ON, DROP | PL/SQL, package, trigger, materialized view bỏ qua kèm cảnh báo; CREATE TABLE AS SELECT/ORGANIZATION INDEX/PARTITION unsupported; storage clauses bị bỏ qua |
| SQL Server | node-sql-parser 5.3.12 + built-in fallback | `[bracket]`, IDENTITY(1,1), NVARCHAR/DECIMAL/DATETIME2, composite PK CLUSTERED, FK ON DELETE/UPDATE (ALTER ... WITH CHECK ADD CONSTRAINT → built-in xử lý), ALTER COLUMN, GO batch | Computed column/filtered index/temporal không biểu diễn; EXEC sp_addextendedproperty/sp_rename bỏ qua kèm cảnh báo; view/trigger/procedure bỏ qua |
| SQLite | node-sql-parser 5.3.12 | quoted identifier (kể cả tên có khoảng trắng), INTEGER PRIMARY KEY AUTOINCREMENT, composite PK/FK, RENAME/ADD/DROP COLUMN, CREATE [UNIQUE] INDEX | STRICT/WITHOUT ROWID không lưu; CHECK/generated column không biểu diễn; PRAGMA bị bỏ qua (info); ALTER constraint unsupported |

Quy ước xử lý:
- Câu lệnh ngoài DDL (SELECT/INSERT/.../PRAGMA) → chẩn đoán `info` “bỏ qua non-DDL”.
- Object chưa hỗ trợ (view/trigger/sequence/...) → cảnh báo rõ ràng, không âm thầm bỏ qua.
- Một câu lệnh lỗi → chẩn đoán `error` kèm dòng/câu lệnh/lý do; các câu lệnh hợp lệ khác vẫn được nhập.
  Nếu **toàn bộ** script lỗi (0 câu hợp lệ) model hiện tại được giữ nguyên và SQL đánh dấu chưa đồng bộ.
- Xuất khác DBMS: chuyển đổi kiểu có cảnh báo (BOOLEAN→NUMBER(1)/BIT/INTEGER, mất múi giờ, RAW/UNSIGNED/ENUM...),
  ON UPDATE không hỗ trợ ở Oracle, schema bị bỏ ở SQLite, ghi chú không xuất sang SQL Server/SQLite, v.v.
- MCD dùng quy ước Merise: bảng nối (PK ghép toàn bộ là FK) → association; quan hệ thường → association với bản số
  `0,1/1,1` phía chủ sở hữu FK và `0,N/1,N` phía được tham chiếu; kiểu vật lý và cột FK bị ẩn.
- Chen: thực thể là hình chữ nhật chứa danh sách thuộc tính (không vẽ oval thuộc tính rời), quan hệ là hình thoi,
  bản số 1/N; đây là biến thể Chen gọn, đã ghi rõ trong Trợ giúp.
- MLD ẩn kiểu vật lý, hiển thị PK/FK, dùng ký hiệu 1/N; MPD hiển thị kiểu đầy đủ, default, số chỉ mục/check.
- Sơ đồ ERD/MPD dùng crow's foot hoặc 1/N (chuyển trong toolbar); MLD luôn 1/N; MCD/Chen dùng bản số Merise/Chen.

## Sử dụng nhanh

1. Mở `https://usad.duckdns.org/tools/database-studio/` (hoặc `tools/database-studio/index.html`). Không cần đăng nhập;
   dữ liệu lưu cục bộ trong trình duyệt.
2. Dán SQL vào **Trình soạn SQL** (hoặc **Nhập** để dán/chọn tệp `.sql`/nhập dự án JSON), chọn DBMS hoặc để **Tự nhận diện**,
   bấm **Áp dụng** (hoặc Ctrl+Enter).
3. Kéo bảng để sắp xếp; kéo nút tròn cạnh cột sang bảng/cột đích để tạo khóa ngoại; chọn bảng/cột/quan hệ để sửa trong
   **Thuộc tính** hoặc dùng chuột phải để mở menu ngữ cảnh.
4. Chuyển **chế độ xem** ERD/MCD/MLD/MPD/Chen; bấm **Tự động bố trí** (ELK) và chọn hướng.
5. **Dự án** để tạo/mở/đổi tên/nhân bản/xóa dự án; **Xuất** để tải SQL, JSON, JSON gz, SVG, PNG, PDF, MLD, Markdown.

Phím tắt: Ctrl+Z / Ctrl+Y (hoặc Ctrl+Shift+Z) hoàn tác/làm lại; Ctrl+S lưu ngay; Ctrl+K tìm kiếm; Ctrl+D nhân bản bảng;
Delete xóa đối tượng đang chọn; Ctrl+Enter áp dụng SQL; Ctrl+Shift+F định dạng SQL; F1 trợ giúp; +/- zoom; 0 vừa màn hình;
Space hoặc chuột giữa + kéo để pan; kéo nền để chọn nhiều bảng; Esc bỏ chọn/đóng hộp thoại.

## Kiểm thử

```sh
cd tools/database-studio
npm install            # cài devDependency fake-indexeddb cho test lưu trữ
npm test               # node --test tests/
```

Kết quả hiện tại: **63/63 test PASS** (splitter, model/commands, history, parser 6 DBMS với cả nhánh thư viện và built-in,
DBML fallback, auto-detect, generators 6 DBMS + round-trip chéo, formatter, validator, store sync, storage Dexie + fallback,
export JSON/gzip/MLD/Markdown, views ERD/MCD/MLD/MPD/Chen, kiểm tra bảo mật tĩnh + i18n parity + licenses).

Bộ kiểm thử E2E Playwright thật (Chromium headless, tải ứng dụng thật qua HTTPS) đã chạy và PASS:
- Import SQL cả 6 DBMS (counts, node/edge, parser thực tế chạy trong trình duyệt), 5 chế độ xem, ELK layout, zoom/pan/fit,
  splitter kéo, Inspector sửa bảng/cột/quan hệ, drag-connect + tạo cột FK, undo/redo, kéo bảng, Ctrl+D, xóa có xác nhận,
  xung đột SQL dirty, lưu/khôi phục IndexedDB sau reload, quản lý dự án, export SQL/JSON/GZ/SVG/PNG/PDF/MLD/Markdown
  (kiểm tra chữ ký/định dạng/kích thước tệp thật), import JSON/GZ/.sql, auto-detect (kể cả trường hợp không chắc chắn),
  security (XSS trong tên bảng/cột, escaped quotes, SQL lỗi), theme/language, responsive 5 kích thước + mobile tabs,
  fallback khi không có IndexedDB, hiệu năng 100 bảng.
- Kịch bản E2E lưu tại `tests/e2e/` kèm hướng dẫn trong `tests/e2e/README.md` (không nằm trong `npm test`).
  Playwright là devDependency; cần chạy `npx playwright install --with-deps chromium` một lần trước khi chạy E2E.

Hiệu năng đo trên Chromium headless (VPS):
- Nhập 100 bảng / 200 câu lệnh (99 FK): parser ~190 ms; thời gian từ click Áp dụng đến render đủ 100 node + 99 cạnh ~0,9 s; không có NaN.
- ELK layered layout 100 bảng: ~0,7–1,1 s.
- Kéo bảng trong sơ đồ 100 bảng: ~0,7 s cho toàn bộ gesture (cập nhật DOM + reroute chỉ cạnh liên quan bằng rAF).

## Bảo mật & quyền riêng tư

- Không có lời gọi mạng nào trong mã Studio (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` bị test tĩnh cấm);
  SQL/sơ đồ chỉ nằm trong bộ nhớ trình duyệt, IndexedDB/localStorage và tệp người dùng tải xuống.
- DOM dựng bằng `textContent`/`createElement`/`createElementNS`; không dùng `innerHTML`, `insertAdjacentHTML`, `eval`, `Function`,
  không dùng `alert/confirm/prompt` gốc (dùng modal/toast/context menu tự viết).
- Đã kiểm thử E2E với tên bảng/cột chứa `<img onerror=...>`, `<svg onload=...>`, dấu ngoặc kép/backtick/semicolon:
  không có phần tử lạ được chèn, không có script thực thi; SQL sinh ra escape đúng (double quote nhân đôi, backtick nhân đôi,
  bracket `]` nhân đôi) và round-trip lại đúng tên gốc.
- Import giới hạn 2 MB và 5000 câu lệnh; tệp không hợp lệ bị từ chối với thông báo rõ.
- `licenses.html` liệt kê thư viện/phiên bản/license/trang chủ/mục đích và liên kết tệp license cục bộ trong `vendor/licenses/`.

## Giới hạn & ghi chú triển khai

- Nginx phục vụ MIME JavaScript cho `.js`; vì vậy các gói ESM `.mjs` (Dexie, Fuse) được lưu đuôi `.js` trong `vendor/`.
  Cần chặn `/tools/database-studio/tests/` khỏi web (đã thêm `location` trong Nginx).
- Routing cạnh dùng hai bước (16 cặp cạnh thô + tinh chỉnh 2 cặp tốt nhất) kèm cắt tỉa obstacle theo bounding box.
- PDF: svg2pdf.js có thể cảnh báo font-weight trong console (fallback helvetica) nhưng PDF vẫn được tạo (>2 KB);
  nếu svg2pdf lỗi, hệ thống tự nhúng PNG raster 2× để không xuất tệp rỗng.
- Font Google (Barlow Semi Condensed) giống các trang USaD; khi mở SVG/PNG/PDF ngoài trình duyệt, font dự phòng sans-serif được dùng.
- Trang chủ/đăng nhập không bị sửa theo yêu cầu; Database Studio mở trực tiếp tại `/tools/database-studio/` (có link về trang chủ).
- Các hạn chế parsing theo từng DBMS được liệt kê ở bảng phía trên và trong hộp thoại Trợ giúp; không tuyên bố hỗ trợ
  đầy đủ ngoài phạm vi đã kiểm thử.
