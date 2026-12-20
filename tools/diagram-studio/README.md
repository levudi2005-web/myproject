# USaD Diagram Studio

Diagram Studio là công cụ vẽ sơ đồ chạy hoàn toàn trong trình duyệt tại
`/tools/diagram-studio/`. Toàn bộ thao tác vẽ, chỉnh sửa, tự động bố trí, lưu trữ và xuất tệp
đều thực hiện phía client bằng HTML5/CSS3/JavaScript thuần + ES Modules, **không có backend riêng,
không có bước build, không gửi sơ đồ hay tệp lên máy chủ** (chỉ tải tệp tĩnh từ chính website USaD).
Mọi dữ liệu dự án nằm trong IndexedDB/localStorage của trình duyệt và tệp do người dùng chủ động tải xuống.

## Tính năng chính

- **44 hình vẽ trong 5 nhóm** (`general`, `flowchart`, `uml`, `network`, `bpmn`): hình chữ nhật, bo góc,
  tròn, thoi, lục giác, text, group frame, terminator, process, decision, data, document, database,
  actor, use case, class, component, interface, note, server, router, switch, firewall, cloud,
  BPMN start/end/task/gateway/intermediate event/subprocess.
- **16 mẫu sơ đồ** (kèm trang trống): flowchart, decision tree, mind map, org chart, network,
  use case, class diagram, BPMN, cloud architecture, roadmap, SWOT, sequence, fishbone, customer journey,
  strategy pyramid; nhãn mẫu được bản địa hóa VI/EN,
  id và topology giữ ổn định khi đổi ngôn ngữ.
- **Khung vẽ SVG tương tác**: grid + snap (mặc định 8 px), zoom 15%–300%, pan (Space + kéo hoặc chuột giữa,
  cuộn), fit toàn bộ / fit vùng chọn, minimap điều hướng, marquee chọn nhiều, kéo di chuyển,
  8 resize handle, kéo từ 4 connect handle để nối hai hình, self-loop, nhãn nhiều dòng tự xuống dòng,
  sửa nhãn trực tiếp (F2/Enter hoặc double-click), context menu, khóa vị trí, thứ tự layer.
- **Kiểu kết nối**: 3 kiểu routing (straight, orthogonal, curved), 3 kiểu nét (solid, dashed, dotted),
  màu, độ dày, mũi tên đầu/cuối, nhãn cạnh; tự tạo cạnh khi thả vào hình đích.
- **Inspector thuộc tính** cho toàn sơ đồ / một hình / một cạnh / nhiều đối tượng: tên sơ đồ, nhãn,
  tọa độ & kích thước, màu fill/stroke/text, font size, màu & kiểu cạnh, căn lề và phân bố đều
  (trái/giữa/phải/trên/giữa dưới, khoảng cách ngang/dọc), bring to front/send to back,
  bật/tắt grid, snap, grid size, hướng auto layout.
- **Tự động bố trí** bằng dagre (4 hướng TB/LR/BT/RL, nodesep 46, ranksep 74), tự chuẩn hóa gốc tọa độ;
  nếu dagre thiếu hoặc lỗi sẽ fallback sang engine layered tất định viết trong `js/layout.js`.
- **Undo/Redo** tối đa 100 bước dựa trên snapshot; gộp thao tác kéo/resize/nudge liên tục và gộp
  các thay đổi thuộc tính nhanh thành một bước; undo/redo cũng khôi phục selection hợp lệ.
- **Lưu trữ cục bộ** qua `_shared/js/storage.js` + Dexie.js/IndexedDB (database `usad_diagram`):
  nhiều dự án, tự động lưu (debounce 700 ms), khôi phục dự án đang mở sau reload, tạo/mở/đổi tên/
  nhân bản/xóa/tìm kiếm dự án, cảnh báo khi IndexedDB không khả dụng; fallback localStorage
  (cùng khóa `usad_diagram`) hoặc bộ nhớ trong trang.
- **Nhập/Xuất tệp hoàn toàn client-side**:
  - Xuất SVG vector (bỏ các hook tương tác `data-*`, escape nhãn), PNG tỉ lệ 1×/2×/3×,
    PDF vector (svg2pdf.js + jsPDF), JSON dự án và JSON nén gzip (`.json.gz` bằng fflate).
  - Nhập `.json` / `.json.gz` xuất từ Diagram Studio (chấp nhận cả envelope lẫn model trần),
    giới hạn 2 MB, sanitize toàn bộ trước khi đưa vào model.
  - Nền xuất: màu tùy chọn hoặc trong suốt (PNG giữ alpha; PDF dùng nền trắng).
- **VI/EN đầy đủ** (khóa `usad_language`) và **Light/Dark** đồng bộ với phần còn lại của USaD
  (`usad_theme`), phong cách Barlow Semi Condensed + bảng màu xanh USaD.
- **Responsive**: desktop hiển thị sidebar + canvas + inspector; ≤1180 px tự ẩn hai panel để ưu tiên canvas;
  ≤900 px panel mở dạng overlay với nút đóng/Esc; toolbar cuộn ngang trên màn hình nhỏ.
- **Bảo mật**: mọi dữ liệu người dùng được ghi bằng `textContent`/`createElement`/`createElementNS`;
  không dùng `innerHTML`, `insertAdjacentHTML`, `eval`, `Function`, `alert/confirm/prompt` gốc của trình duyệt
  và không có lời gọi mạng (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`) trong mã Studio;
  màu, kiểu hình, tọa độ, kích thước, font size và nhãn đều được kiểm tra/giới hạn khi nhập.

## Thư viện sử dụng

Các thư viện được vendor dùng chung tại `tools/_shared/vendor/` (không CDN, không `node_modules` lúc chạy).
Bản đồ giấy phép đầy đủ nằm ở [`licenses.html`](licenses.html) và `../_shared/vendor/licenses/*.txt`.

| Thư viện | Phiên bản | Giấy phép | Vai trò |
| --- | --- | --- | --- |
| dagre | 0.8.5 | MIT | Tự động bố trí layered graph; có fallback nội bộ |
| jsPDF | 2.5.2 | MIT | Xuất PDF |
| svg2pdf.js | 2.2.4 | MIT | Chuyển SVG vector sang PDF |
| Dexie.js | 4.0.10 | Apache-2.0 | IndexedDB cho lưu dự án |
| fflate | 0.8.2 | MIT | Nén/giải nén gzip cho JSON `.json.gz` |

`index.html` nạp `dagre`, `jspdf`, `svg2pdf` bằng thẻ script cục bộ. Dexie và fflate được nạp động
từ `_shared` (`storage.js` dùng `../vendor/dexie/dexie.js`; `export-utils.js` dùng fflate
`browser.js`) nên khi thiếu vẫn có fallback localStorage hoặc thông báo lỗi thân thiện.

Các module nội bộ dùng chung: `_shared/js/storage.js`, `projects.js`, `history.js`, `i18n.js`,
`i18n-common.js`, `ui.js`, `theme.js`, `util.js`, `export-utils.js`; khung giao diện
`_shared/studio-base.css`, `studio-layout.css`, `studio-widgets.css`, `studio-overlays.css`.
Font Barlow Semi Condensed được tải ở cấp site (Google Fonts), không nằm trong gói vendor.

## Kiến trúc mã nguồn

```text
tools/diagram-studio/
├── index.html               # SVG canvas, palette, inspector, modal root, script vendor
├── licenses.html            # Trang giấy phép bên thứ ba (js/licenses.js đồng bộ theme)
├── style.css                # Style riêng: canvas, minimap, inspector, dialog dự án/mẫu
├── package.json             # "type": "module", script test, devDependencies cho test
├── README.md
├── js/
│   ├── main.js              # Bootstrap, toolbar, dự án hiện tại, phím tắt, panel responsive
│   ├── model.js             # Schema usad.diagram/v1, thao tác model, sanitizeImportedModel
│   ├── store.js             # Store + selection + HistoryManager(limit 100)
│   ├── shapes.js            # 30 định nghĩa hình, màu mặc định/an toàn, nhóm hình
│   ├── geometry.js          # Neo cạnh, arrow, self-loop, midpoint, wrapLabel, snap
│   ├── viewport.js          # world/screen, zoom 0.15–3, fitBox, vùng nhìn thấy
│   ├── canvas.js            # CanvasController: scene/overlay/minimap, handle resize/connect
│   ├── canvas-input.js      # Pointer, marquee, kéo/resize/nối cạnh, menu chuột phải, clipboard
│   ├── scene.js             # Dựng scene thuần từ model (dùng chung canvas + export)
│   ├── scene-base.js        # Helper nền/tọa độ dùng chung cho các renderer scene
│   ├── scene-shapes.js      # Renderer hình chung + flowchart
│   ├── scene-shapes-extra.js # Renderer UML, network, BPMN
│   ├── scene-svg.js         # Xuất scene thành SVG string + kiểm tra scene có nội dung
│   ├── render.js            # Scene node -> DOM/SVG; sceneNodeToDom/sceneToSvgDom
│   ├── layout.js            # autoLayout: dagre + fallback layered tất định
│   ├── templates.js         # Registry mẫu theo ngôn ngữ + buildTemplate/findTemplate
│   ├── templates-core.js    # Helper dựng node/cạnh/nhãn cho template
│   ├── templates-part1.js   # Blank, flowchart, decision tree, mind map
│   ├── templates-part2.js   # Org chart, network, use case, class diagram
│   ├── templates-part3.js   # BPMN, cloud, roadmap
│   ├── templates-part4.js   # SWOT, sequence, fishbone, journey, pyramid
│   ├── inspector.js         # Nhãn, hình học, màu, cạnh, align/distribute, layer, grid/snap
│   ├── dialogs.js           # Modal mẫu, dự án, nhập/xuất, trợ giúp, xác nhận, toast
│   ├── export.js            # SVG/PNG/PDF/JSON/JSON.gz, parseDiagramText/Bytes
│   ├── i18n.js              # Ghép common + Diagram VI/EN, messageFrom
│   ├── i18n-vi.js           # Chuỗi tiếng Việt
│   ├── i18n-en.js           # Chuỗi tiếng Anh
│   └── licenses.js          # Chỉ đồng bộ nút Light/Dark của licenses.html qua usad_theme
└── tests/
    ├── *.test.js            # Unit test Node (node:test + fake-indexeddb)
    └── e2e/                 # Playwright: helpers.mjs + 8 kịch bản .mjs
```


### Định dạng dữ liệu `usad.diagram/v1`

```json
{
  "format": "usad.diagram/v1",
  "meta": { "name": "Quy trình xử lý đơn", "category": "flowchart" },
  "settings": { "grid": true, "snap": 8, "gridSize": 22, "layoutDirection": "TB" },
  "nodes": [
    {
      "id": "n_1",
      "type": "process",
      "label": "Tiếp nhận đơn",
      "x": 120,
      "y": 80,
      "w": 150,
      "h": 64,
      "fill": "#eef4ff",
      "stroke": "#2f6fed",
      "textColor": "#162033",
      "fontSize": 13,
      "locked": false
    }
  ],
  "edges": [
    {
      "id": "e_1",
      "from": "n_1",
      "to": "n_2",
      "label": "Hợp lệ",
      "color": "#5b6b84",
      "width": 1.8,
      "style": "solid",
      "routing": "orthogonal",
      "arrowStart": false,
      "arrowEnd": true
    }
  ]
}
```

- Tệp JSON xuất ra là envelope `{ format, exportedAt, app: "USaD Diagram Studio", model }`.
  Khi nhập, `parseDiagramText` chấp nhận cả envelope (bóc `model`) lẫn model trần, rồi đưa qua
  `sanitizeImportedModel`: kiểm tra `format`, bỏ phần tử không phải object, chuẩn hóa id trùng,
  đưa kiểu hình lạ về `rect`, màu sai về mặc định, tọa độ ±100000, kích thước 24–2400,
  font 8–48, nhãn node ≤300 ký tự, nhãn cạnh ≤160 ký tự, cạnh mồ côi bị loại; vượt
  `MAX_NODES=4000` hoặc `MAX_EDGES=8000` báo lỗi `too_large`.
- `settings.snap = 0` tắt snap; `gridSize` trong 8–80 px; `layoutDirection` thuộc `TB/LR/BT/RL`.
- Dự án lưu cục bộ qua `ProjectStorage`/`ProjectService` với `dbName` và `fallbackKey` đều là
  `usad_diagram`; bản ghi gồm model + metadata tên/thời gian do `ProjectService` quản lý.

## Sử dụng nhanh

1. Mở `/tools/diagram-studio/` (đi từ thẻ **Diagram Studio** trên trang chủ hoặc từ workspace).
2. Chọn **Mẫu sơ đồ** để bắt đầu từ 1 trong 16 mẫu, hoặc kéo/chọn hình trong palette bên trái.
3. Kéo hình để di chuyển, kéo 8 handle để resize, kéo từ chấm tròn ở 4 cạnh để nối sang hình khác;
   double-click / `Enter` / `F2` để sửa nhãn, dùng inspector bên phải để tinh chỉnh style và căn chỉnh.
4. **Tự động bố trí** dùng dagre theo hướng đã chọn; **Xuất** để tải SVG/PNG/PDF/JSON/JSON.gz;
   **Nhập** để mở lại `.json`/`.json.gz` (tối đa 2 MB).
5. Dự án tự lưu sau 700 ms kể từ thay đổi cuối; `Ctrl/Cmd+S` lưu ngay, **Dự án** để đổi tên,
   nhân bản, xóa hoặc mở dự án khác. Nút **Trợ giúp** (`F1`) liệt kê toàn bộ phím tắt.

Phím tắt chính: `Ctrl/Cmd+Z` / `Ctrl/Cmd+Y` (hoặc `Ctrl/Cmd+Shift+Z`) undo/redo,
`Ctrl/Cmd+C/V/D` copy-paste-nhân bản, `Ctrl/Cmd+A` chọn tất cả, `Delete/Backspace` xóa,
`Ctrl/Cmd+wheel` hoặc nút zoom (15%–300%), `Space` + kéo / chuột giữa để pan, phím mũi tên để nudge
(`Shift` nudge xa hơn), `Esc` hủy thao tác/selection/đóng modal. Mọi phím tắt tôn trọng ngôn ngữ hiện tại
và không chặn khi đang gõ trong ô nhập liệu.



## Kiểm thử

Yêu cầu Node.js 18+; unit test không cần trình duyệt. `package.json` giữ `"type": "module"` và
chỉ khai báo devDependencies (`fake-indexeddb`, `playwright`), không có dependency runtime/build.

```sh
cd tools/diagram-studio
npm install        # chỉ cài devDependencies cho test
npm test           # 66 unit tests: node --test tests/
```

Các file unit test: `model.test.js` (schema/sanitize/giới hạn), `store.test.js` (history/selection/clipboard),
`geometry.test.js` (neo cạnh, nhãn, snap), `viewport.test.js` (zoom/fit/chuyển đổi), `layout.test.js`
(dagre + fallback), `export.test.js` (SVG/JSON/envelope/gzip/lỗi), `storage.test.js` (`ProjectStorage`
với fake-indexeddb + fallback), `templates.test.js` (16 mẫu, category/id ổn định, bản địa hóa),
`i18n.test.js` (khóa VI/EN khớp nhau, `messageFrom`) và `i18n-licenses.test.js` (trang giấy phép,
script vendor cục bộ, không script remote/node_modules lúc chạy).

E2E Playwright nằm trong `tests/e2e/` (cần `npx playwright install chromium`). Helper mặc định trỏ
`https://usad.duckdns.org/tools/diagram-studio/index.html`; đặt `DIAGRAM_URL` để chạy với server tĩnh local:

```sh
# Terminal 1: từ thư mục gốc repo
python3 -m http.server 8123 --bind 127.0.0.1

# Terminal 2: trong tools/diagram-studio
export DIAGRAM_URL=http://127.0.0.1:8123/tools/diagram-studio/index.html
for t in tests/e2e/e2e-*.mjs; do node "$t" || break; done
```

Tám kịch bản E2E: `e2e-editing` (thêm/kéo/resize/nối cạnh, undo/redo, clipboard, phím tắt),
`e2e-templates-layout` (11 mẫu, VI/EN, dagre + hướng), `e2e-export` (SVG/PNG/PDF/JSON/JSON.gz và import lại),
`e2e-storage` (IndexedDB, tự lưu, reload, quản lý nhiều dự án), `e2e-storage-fallback` (tắt IndexedDB,
fallback localStorage), `e2e-ui` (toolbar, inspector, i18n, theme, trợ giúp, dialog), `e2e-responsive`
(mobile 390px/tablet 1024px, panel overlay, dialog vừa màn hình) và `e2e-security-performance`
(nhãn độc hại không chèn HTML, nhập tệp lỗi/quá lớn bị chặn, sơ đồ lớn vẫn phản hồi). Mỗi kịch bản tự
kiểm tra console error/warning, pageerror và request thất bại.

## Quyền riêng tư và bảo mật

- Diagram Studio là trang tĩnh client-side: không có API riêng, không upload sơ đồ, không telemetry.
  Mã trong `js/` không chứa `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `eval`, `Function`,
  `innerHTML`, `insertAdjacentHTML` hay `alert/confirm/prompt`; kiểm tra bằng grep trong CI/review.
- Tên dự án, nhãn hình/cạnh, tọa độ, màu, font và toàn bộ cấu trúc sơ đồ chỉ được lưu trong
  IndexedDB/localStorage của trình duyệt. Tệp xuất được tạo bằng Blob và tải xuống cục bộ.
- Dữ liệu nhập được coi là không tin cậy: giới hạn 2 MB, `MAX_NODES`/`MAX_EDGES`, id/chuỗi cắt độ dài,
  màu chỉ nhận mã hex hợp lệ, kiểu hình/cạnh/routing nằm trong allowlist, tọa độ/kích thước/font bị clamp;
  text luôn gán qua `textContent` và SVG dựng bằng `createElementNS`.
- Trang dùng chung tài nguyên tĩnh của USaD (logo, CSS/JS `_shared`, font Google) nên máy chủ web vẫn
  ghi nhận request tải tài nguyên như mọi trang khác; nội dung sơ đồ không nằm trong các request đó.
  Trang `licenses.html` chỉ dùng `usad_theme` qua `js/licenses.js` để đồng bộ sáng/tối.

## Giới hạn và ghi chú triển khai

- Không có đồng bộ đám mây hay cộng tác nhiều người; dữ liệu gắn với trình duyệt/hồ sơ hiện tại.
  Xóa dữ liệu trang sẽ xóa dự án cục bộ, vì vậy nên xuất JSON/JSON.gz để sao lưu.
- Khi IndexedDB bị chặn (chế độ riêng tư, chính sách trình duyệt), Studio tự chuyển sang localStorage
  với cùng khóa `usad_diagram` và hiển thị cảnh báo; nếu cả hai không dùng được, dữ liệu chỉ tồn tại
  trong bộ nhớ trang cho tới khi reload.
- Tự động bố trí dùng dagre khi globals `dagre` có sẵn; nếu thiếu hoặc lỗi sẽ dùng engine layered nội bộ
  (không tối ưu số giao cắt như dagre nhưng tất định và không làm mất sơ đồ). Sơ đồ rất lớn có thể chậm
  khi kéo/nối; giới hạn nhập giúp giữ hiệu năng ở mức an toàn.
- Xuất PDF dùng bản vẽ vector qua svg2pdf.js/jsPDF và luôn có nền (trong suốt được đổi thành trắng);
  xuất PNG giữ kênh alpha nếu chọn nền trong suốt. Nhập/xuất không hỗ trợ định dạng ngoài
  `usad.diagram/v1` (không đọc `.drawio`, `.mmd`, `.vsdx`).
- Không có bước build: chỉ cần phục vụ thư mục tĩnh qua HTTP(S) (không mở bằng `file://` vì ES Modules
  và IndexedDB cần origin). Không cần cài `npm install` để chạy ứng dụng; chỉ cần vendor trong
  `tools/_shared/vendor/` và các module `tools/_shared/js/`.
- Danh sách thư viện, phiên bản và giấy phép: xem [`licenses.html`](licenses.html). Khi cập nhật vendor,
  cập nhật đồng thời `licenses.html` và test `tests/i18n-licenses.test.js`.
