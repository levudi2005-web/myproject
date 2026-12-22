# USaD Vector Studio + Chart Studio — Implementation Status

> Refreshed after every phase. Last update: all phases (1–8) complete; Chart Studio
> styling, i18n parity, status bar, F1 help and Playwright E2E suites finished.
> Both studios run with **no build step**, **no CDN**, **no network calls** — pure
> HTML + CSS + vanilla ES modules on top of the existing USaD `_shared` layer.

## Phase status

| Phase | Description | Status |
| --- | --- | --- |
| 1 | Audit & library research | ✅ Complete |
| 2 | Vector Core (engine, artboards, selection, shapes, pen, path) | ✅ Complete |
| 3 | Vector Advanced (boolean, text, image, fill/stroke, layers, assets, templates, export) | ✅ Complete |
| 4 | Chart Data Core (import, table, cleaning, transform, validation) | ✅ Complete |
| 5 | Chart Engine (builder, chart types, series, axis, legend, tooltip, styling) | ✅ Complete |
| 6 | Dashboard & Analytics (dashboard builder, KPI, stats, templates, export) | ✅ Complete |
| 7 | Integration (projects, theme, i18n, cross-studio, home/workspace links) | ✅ Complete |
| 8 | Final QA (unit, E2E, responsive, security, regression) | ✅ Complete |

## Phase 1 — Audit & library research

### Existing USaD ecosystem (preserved, not rebuilt)

- Frontend: HTML5 + CSS3 + vanilla JavaScript ES Modules, **no build step**, no framework.
- Pages: `index.html`, `auth.html`, `workspace.html`, `admin/`, info pages.
- Completed studios (untouched functionally; regression-tested): `tools/database-studio/`
  (63 unit tests passing), `tools/diagram-studio/` (60 unit tests passing).
- Shared runtime: `tools/_shared/js/` — `storage.js` (Dexie/IndexedDB + localStorage/memory fallback),
  `projects.js` (`ProjectService`), `history.js` (`HistoryManager`), `i18n.js`, `i18n-common*.js`,
  `theme.js`, `ui.js`/`ui-core.js`/`ui-menu.js`, `icons*.js`, `sanitize.js` (guarded SVG sanitizer),
  `export-utils.js`, `io.js`, `util.js`, `handoff.js`.
- Shared UI kit: `tools/_shared/studio-base.css`, `studio-layout.css`, `studio-widgets.css`,
  `studio-overlays.css` (USaD blue/white/navy tokens, dotted canvas, Light/Dark).
- Diagrams export plain SVG (file import into Vector Studio is the cross-studio path).

### Vendored libraries already available and pinned (no CDN, no runtime install)

| Library | Version | License | File | Size |
| --- | --- | --- | --- | --- |
| fabric | 5.3.0 | MIT | `vendor/fabric/fabric.min.js` | 312 KB |
| echarts | 5.5.1 | Apache-2.0 | `vendor/echarts/echarts.min.js` | 1012 KB |
| d3 | 7.9.0 | ISC | `vendor/d3/d3.min.js` | 280 KB |
| papaparse | 5.4.1 | MIT | `vendor/papaparse/papaparse.min.js` | 24 KB |
| xlsx (SheetJS) | 0.18.5 | Apache-2.0 | `vendor/xlsx/xlsx.full.min.js` | 868 KB |
| polygon-clipping | UMD build (0.15 line) | MIT | `vendor/polygon-clipping/polygon-clipping.umd.min.js` | 36 KB |
| jspdf | 2.5.2 | MIT | `vendor/jspdf/jspdf.umd.min.js` | 364 KB |
| svg2pdf.js | 2.2.4 | MIT | `vendor/svg2pdf/svg2pdf.umd.min.js` | 88 KB |
| fflate | 0.8.2 | MIT | `vendor/fflate/browser.js` | 92 KB |
| dexie | 4.0.10 | Apache-2.0 | `vendor/dexie/dexie.js` | 244 KB |
| fuse.js | 7.x | Apache-2.0 | `vendor/fuse/fuse.min.js` | 48 KB |

License texts live in `tools/_shared/vendor/licenses/*.txt`.
In-house modules are not dependencies; only `dexie` (via `_shared/js/storage.js`),
`echarts` (Chart Studio), `fabric` + `polygon-clipping` (Vector Studio), `papaparse` + `xlsx`
(Chart import), `jspdf` + `svg2pdf` + `fflate` (exports/backups) are loaded at runtime, and each
one is injected lazily on first use (`js/loader.js` / `js/engine/loader.js`).

### Library decisions

- **Vector engine:** `fabric` 5.3.0 as the single canvas object model / interaction / transform /
  serialization engine. Adapter `tools/vector-studio/js/engine/fabric-adapter.js` isolates Fabric
  calls from business logic. No competing second canvas engine is loaded.
- **Vector geometry:** `polygon-clipping` for boolean geometry (union, difference, intersection,
  exclusion) on world-space polygons produced by our own SVG path parser/sampler. Path parsing,
  normalization, Bezier sampling, anchor conversion and simplification live in `js/engine/path.js`
  and `js/engine/geometry.js` (pure JS, unit-tested) — no duplicate parser libraries.
- **Vector export:** native Fabric SVG serialization + `jsPDF`/`svg2pdf.js` (PDF), `fflate` (gzip backup).
- **Chart engine:** `echarts` 5.5.1 only (Canvas for live charts/dashboards, SVG renderer on demand
  for SVG/PDF export). D3 is not loaded because every supported chart type is rendered by ECharts.
- **Data import:** `papaparse` (CSV/TSV/paste) and SheetJS `xlsx` (XLSX + multi-sheet), loaded lazily.
- **Data processing/stats/formula/table:** implemented in-house (`data/transform.js`, `data/formula.js`,
  `data/stats.js`, `data/clean.js`, `data/table.js`) — no extra dependencies, no `eval`/`Function`.
- **Libraries named in the brief but not vendored** (`bezier-js`, `flatten-js`, `clipper2-js`,
  `svg-pathdata`, `opentype.js`, `culori`, `pica`, `cropperjs`, `UPNG.js`, `gifuct-js`, `gif.js`,
  `svgson`, `canvg`, `arquero`, `simple-statistics`, `mathjs`, `decimal.js`, Tabulator/AG Grid,
  `pdfmake`, `d3-*`) were evaluated: the required capabilities are covered by the vendored
  libraries or by tested in-house modules, so no duplicated/overlapping dependency was added.

### Security baseline (both studios)

- No `eval`, no `new Function`, no `innerHTML`/`insertAdjacentHTML` with data, no `alert/confirm/prompt`.
- SVG imports pass through `_shared/js/sanitize.js`; project JSON through allow-list sanitizers.
- Formula engine uses a custom tokenizer/parser (`data/formula.js`) with a whitelisted function set.
- Images are embedded as base64 data URLs only; remote URLs are rejected.
- No network calls; data stays in IndexedDB/localStorage.

## Phases 2–3 — USaD Vector Studio (`tools/vector-studio/`)

Entry: `tools/vector-studio/index.html` (format `usad.vector/v1`, storage DB `usad_vector`).
~8,100 lines of ES modules; 100% i18n (VI/EN, 311 keys each, 0 missing); Light/Dark; autosave via
`ProjectService` (studio `vector`).

**Modules**

| Module | Role |
| --- | --- |
| `js/main.js` | bootstrap, toolbar, left/right panels, tabs, splitters, keyboard (F1 help), store wiring |
| `js/model.js`, `js/store.js` | project model (`usad.vector/v1`), allow-list sanitizer, undo/redo commands |
| `js/engine/loader.js`, `fabric-adapter.js` | lazy Fabric load + the only place touching the Fabric API |
| `js/engine/path.js`, `geometry.js`, `shapes.js` | SVG path parser/normalizer, Bezier sampling/simplify, boolean polygon ops, shape factories |
| `js/canvas-controller.js` | tools, selection/marquee, transforms, snapping (grid/objects/guides), zoom/pan, rulers, anchor overlay |
| `js/commands.js` | command registry: bool ops, group/ungroup, arrange, align/distribute, path ops, duplicate/delete |
| `js/artboard-layer.js` | multi-artboard rendering, presets (1024, 1280×720, 720×1280, logo, icon, social), bleed |
| `js/inspector.js` | transform, fill (solid / linear / radial + palettes + gradient stops), stroke (width, dash, cap, join), effects (shadow), opacity, corner radius, text, image (crop, blur, brightness, contrast, grayscale, invert, hue, saturation, sepia), bitmap trace, mask, path editing, artboard/document settings |
| `js/layers.js` | layer list: select, rename, reorder, show/hide, lock/unlock, duplicate, delete, search |
| `js/assets.js` | asset library (shapes/icons/arrows/decorations/symbols/ui/user), favourites, insert, save selection |
| `js/templates.js` | 18 built-in templates (`getTemplateList`, `instantiateTemplate`) |
| `js/export.js` | SVG, PNG, JPEG, PDF (incl. multi-artboard), project JSON / JSON.gz |
| `js/image-tools.js`, `js/color.js` | image crop/filter/trace helpers, colour parsing & conversion |
| `js/dialogs.js` | projects, import (SVG/image, sanitized), export, templates, artboards, trace, help |
| `js/i18n*.js` | studio dictionaries + shared common keys |

**Feature checklist (implemented & exercised by E2E)**

- 19 tools: select, node edit, move-frame, pen (Bezier with anchors/handles), pencil, rectangle,
  rounded rectangle, ellipse, circle, triangle, polygon, star, line, arrow, diamond, hexagon,
  speech bubble, text, image.
- Boolean geometry: union / difference / intersection / exclude — undo/redo covered.
- Arrange (front/forward/backward/back), group/ungroup, duplicate/delete, flip H/V, rotate ±90°,
  align (left/H-center/right/top/V-middle/bottom) and distribute (H/V).
- Layers panel, assets library (incl. UI kit), 18 templates, 4 shadow presets, multi-artboard + presets + bleed + safe area.
- Path editing: smooth/corner anchors, delete anchor, simplify, reverse, close, convert.
- Text: font family/size/weight/italic, align, line-height, letter-spacing, colour.
- Export: SVG, PNG, JPEG (quality), PDF (single/multi-artboard), JSON, JSON.gz; import SVG (sanitized) & images.
- Projects dialog: new/open/rename/duplicate/delete/search, autosave, IndexedDB → localStorage → memory fallback.

## Phases 4–6 — USaD Chart Studio (`tools/chart-studio/`)

Entry: `tools/chart-studio/index.html` (format `usad.chart/v1`, storage DB `usad_chart`).
~7,700 lines of ES modules; 100% i18n (VI/EN, 392 keys each, 0 missing); Light/Dark; autosave via
`ProjectService` (studio `chart`, 800 ms debounce).

**Modules**

| Module | Role |
| --- | --- |
| `js/main.js` | bootstrap, views (Data / Chart / Dashboard), toolbar, tabs, splitters, keyboard (Ctrl+Z/Y/S, F1), ECharts adapter wiring, store sync |
| `js/model.js`, `js/store.js` | project model + limits (20 tables, 60 cols, 20,000 rows, 40 charts, 80 widgets), undo/redo, table/chart/dashboard/widget mutations |
| `js/data/import.js` | CSV/TSV/JSON/XLSX parsing via lazily-loaded PapaParse/SheetJS, header row & type inference |
| `js/data/clean.js` | 12 clean ops: trim, remove empty rows, remove empty columns, dedupe, find/replace, normalize text, fill missing (value/mean/median/mode/drop), split column, merge columns, parse numbers, parse dates, convert type |
| `js/data/transform.js` | group + aggregate, pivot, unpivot, join (inner/left), distinct values |
| `js/data/formula.js` | safe tokenizer/parser (`testFormula`) + calculated column; whitelisted functions, no `eval` |
| `js/data/stats.js` | mean, median, mode, min, max, range, variance, stddev, quartiles, correlation, covariance, linear regression (R², slope, intercept) |
| `js/data/table.js` | virtualized data grid: sticky header, frozen columns, column resize & drag-reorder, sort, inline edit (double-click/Enter), copy/paste, row/cell selection, search |
| `js/chart/options.js`, `adapter.js` | 31 chart types → ECharts option builder (themes, palette, legend, tooltip, axes, labels, stacking, combo, placeholders); the only place touching ECharts |
| `js/panels.js` | right inspector: chart config (type, table, aggregation, mappings with drag zones, filters, palette, legend, tooltip, axes, series, background, title) + table config (name, columns, type, visibility, freeze, filters, sort) |
| `js/dashboard.js`, `dashboard-data.js` | 12-column grid, widget drag/resize, widget chrome actions (configure, duplicate, lock, hide, delete), KPI computation with delta + sparkline, filter & divider widgets, table widget |
| `js/templates.js`, `js/datasets.js` | 15 built-in chart/dashboard templates + 5 ready-made sample datasets |
| `js/export.js` | chart PNG (1×–3×), chart SVG, chart PDF, data CSV/XLSX/JSON, dashboard PNG/PDF, project JSON/JSON.gz |
| `js/dialogs.js`, `dialogs-data.js` | projects, import file, paste, clean, transform (group/pivot/unpivot/join/formula), stats, widget config, export, templates, help |
| `js/i18n*.js` | studio dictionaries + shared common keys |

**Feature checklist (implemented & exercised by E2E)**

- 31 chart types (bar, barH, barStacked, line, lineSmooth, area, areaStacked, combo, pie, doughnut,
  funnel, treemap, gauge, scatter, bubble, regression, histogram, boxplot, heatmap, sunburst, sankey,
  graph, tree, parallel, calendar, candlestick, waterfall, progress, bullet, correlation, gantt) with
  contextual placeholder messages when required fields are missing.
- Data grid editing, add/delete row & column, sort, search, filter, frozen columns, CSV/XLSX/JSON
  import and paste import, 12 clean ops, 5 transforms, calculated columns, descriptive statistics +
  correlation/regression with formulas shown.
- Dashboard: chart/KPI/text/table/filter/divider widgets, 12-col drag & resize grid, lock/hide/
  duplicate/configure/delete, dashboard-level filter widgets, multi-dashboard (new/duplicate/delete).
- Exports: chart PNG/SVG/PDF, data CSV/XLSX/JSON, dashboard PNG/PDF, project JSON/JSON.gz (1×–3×).
- Projects: new/open/rename/duplicate/delete/search, autosave, IndexedDB → localStorage → memory fallback.

## Phase 7 — Integration

- `index.html`: Vector Studio and Chart Studio tool cards now open `tools/vector-studio/` and
  `tools/chart-studio/` (previously `workspace.html`).
- `workspace.html`: nav links + two new workspace cards for Vector Studio and Chart Studio.
- `js/workspace.js`: VI/EN keys `nav.studioVector`, `nav.studioChart`, `studioVector.*`,
  `studioChart.*` (checked: 40/40 `data-i18n` keys in `workspace.html` resolve).
- Both studios share `_shared/js` (`storage.js`, `projects.js`, `history.js`, `theme.js`, `ui.js`,
  `i18n.js`, `i18n-common*.js`, `sanitize.js`, `export-utils.js`) and `_shared/studio-*.css`.
- Cross-studio path: Diagram Studio SVG export → Vector Studio SVG import (sanitized).
- Status bar (`studio-status`), Light/Dark theme, VI/EN switching, F1 help dialog and keyboard
  shortcuts are consistent across the existing studios and the two new ones.

## Phase 8 — Final QA

All suites were executed on the current tree (headless Chromium via Playwright for E2E; Node
test runner for unit tests).

| Suite | Command | Result |
| --- | --- | --- |
| Chart Studio unit | `cd tools/chart-studio && node --test tests/` | **22 pass / 0 fail** |
| Chart Studio E2E smoke | `node tests/e2e/smoke.mjs` | **20 pass / 0 fail** |
| Chart Studio E2E features | `node tests/e2e/features.mjs` | **15 pass / 0 fail** |
| Chart Studio E2E layout/responsive | `node tests/e2e/layout.mjs` | **11 pass / 0 fail** |
| Vector Studio unit | `cd tools/vector-studio && node --test tests/` | **17 pass / 0 fail** |
| Vector Studio E2E smoke | `node tests/e2e/smoke.mjs` | clean boot: 0 console errors, 0 page errors, 0 failed requests |
| Vector Studio E2E check 1 | `node tests/e2e/vector-check.mjs` | **11 checks pass** (rect, ellipse, boolean union, undo/redo, pen path, template, SVG export, reload restore) |
| Vector Studio E2E check 2 | `node tests/e2e/vector-check2.mjs` | **10 checks pass** (inspector, fill/gradient, text, layers, artboards, assets, asset undo) |
| Regression — Diagram Studio | `cd tools/diagram-studio && node --test tests/` | **60 pass / 0 fail** (untouched) |
| Regression — Database Studio | `cd tools/database-studio && node --test tests/` | **63 pass / 0 fail** (untouched) |

Additional static verification (scripts in `/tmp`, re-runnable):

- Relative import resolution: Chart Studio 90 imports / 29 files → 0 missing;
  Vector Studio 79 imports / 31 files → 0 missing.
- i18n parity: Chart VI = EN = 392 keys; every `t("…")`, `data-i18n*` key in HTML/JS resolves
  (0 missing, including dynamic prefixes `agg.`, `chart.type.`, `clean.`, `dash.type.`, `dtype.`,
  `filterop.`, `stats.`, `transform.`); Vector VI = EN = 311 keys, 0 missing.
- CSS class coverage: every class emitted from JS/HTML has a rule in studio or shared CSS
  (`toast-container` is styled by the shared `#toast-container` id selector; Vector's `status-save`
  is styled by `#status-save[data-state]`; `canvas-fabric` is managed by Fabric's `.canvas-container`).
- E2E screenshots reviewed for Chart Studio (chart/data/dashboard, dark theme, 1440×900 and
  390×844) and Vector Studio — no overflow, no console/page/network errors.

Fixes applied during this QA pass:

- Completed `tools/chart-studio/style.css` (dashboard grid & widgets, KPI cards, inspector extras,
  dialogs, status bar, responsive breakpoints ≤1180/≤900/≤768/≤520) — previous build left the file
  truncated after the data-table block.
- Added 21 missing Chart Studio i18n keys × 2 languages (`toolbar.*`, `view.*`, `panel.templates`,
  `table.addRow/deleteRow`, `dashboard.new/add*`) + `shortcut.help`.
- Wired `F1` → help dialog in Chart Studio (matches Diagram/Vector) and listed it in the help dialog.
- Chart transform "group" now preselects the first group column, so grouping no longer silently
  produces a single aggregate row without a key column.

## Platform hardening — verification matrix (2026-12-20)

Scope: authentication/RBAC, admin portal MFA, hash-chained append-only audit log,
20 GB shared workspace pool with per-account quotas and threshold notifications, and
hardening migration `V003__hardening_audit_mfa_storage.sql`.

| Area | Check | Result |
| --- | --- | --- |
| Auth / RBAC | Admin roles blocked from user login; admin portal uses separate cookie (`usad_admin_session`, `Path=/api/admin`, `SameSite=Strict`); mutations require `X-USaD-Admin: 1` | ✅ PASS |
| OTP hardening | `USAD_OTP_DEV_MODE=0` in `/etc/usad/backend.env`; live `/api/auth/register` and `/api/auth/resend-otp` responses omit `devOtp`; password-reset responses use the same flag guard; `/api/admin/security-center` returns `otpDevMode: false` | ✅ PASS |
| Admin portal MFA | `/api/admin/mfa/{status,enroll,confirm,disable}` wired in `admin/index.html` + `admin/admin.js`; status shows disabled; seed admin has a security card (CSC/MMD) whose values exist only in the root-only host credential file | ✅ PASS |
| Audit log | 5 triggers present (`trg_audit_logs_no_update`, `_no_delete`, `_require_chain`, `trg_audit_chain_no_delete`, `_guard_update`); `verifyChain()` → `valid: true`, 24 chained + 54 legacy entries, head `audit_id=96`, `chainHeadMatches: true` | ✅ PASS |
| Audit actor immutability | `fk_audit_logs_actor` removed from schema and V003; registering and deleting a test account left the chain valid with the historical actor id intact | ✅ PASS |
| Login outcome constraint | `chk_login_events_outcome` includes `mfa_failed` in `03_constraints.sql` and V003 §7; verified in `information_schema.CHECK_CONSTRAINTS` | ✅ PASS |
| Workspace pool | `USAD_WORKSPACE_TOTAL_GB=20`, default quota 100 MB/account; overview/monitoring expose pool totals; quota API enforces ≥16 MB, grow-only resize, pool guard returns 507 | ✅ PASS |
| Admin UI sections | Pool usage, MFA, security centre, audit-log table and per-user quota controls present and element ids match between `admin/index.html` and `admin/admin.js` | ✅ PASS |
| Database shape | 47 base tables + 3 views in schema `usad`; 78 audit rows (54 legacy + 24 chained, ids 17–96); no smoke users/workspaces/notifications left | ✅ PASS |
| Backup / rollback | `/var/backups/usad/usad_pre_hardening_2026-12-20_234025.sql.gz` (root-only, outside webroot) passes `gzip -t` | ✅ PASS |
| Credential rotation / webroot seal | Admin and demo passwords rotated (bcrypt cost 12) and all prior sessions revoked; seed SQL holds only hashes; nginx returns 403 for backups, credential paths, docs, tests, dependencies and metadata; public login no longer names an admin role | ✅ PASS |

### Test suites (all green after the FK drop and UI completion)

| Suite | Tests | Result |
| --- | --- | --- |
| Root `node --test tests/` | 27 | ✅ PASS |
| Server `cd server && npm test` | 7 | ✅ PASS |
| Database Studio | 63 | ✅ PASS |
| Diagram Studio | 60 | ✅ PASS |
| Vector Studio | 17 | ✅ PASS |
| Chart Studio | 22 | ✅ PASS |

No failing checks. Retained audit rows 73–96 include the deliberate chain tests
(`chain_smoke_test`, `chain_test_*`) and rows whose actors (user ids 12, 13, 14) were
smoke/test accounts removed by design; those ids are historical and intentionally not
re-linked.

## Known limitations

**Chart Studio**

- Hard limits: 20 tables, 60 columns/table, 20,000 rows/table, 40 charts, 80 widgets per dashboard.
  Larger files are rejected or truncated with a user-facing message; everything is processed in memory.
- Chart types with specific field requirements (scatter/regression need numeric X, bubble needs a
  size field, heatmap needs X + Series + Value, sankey/graph need source/target/value, candlestick
  needs 4 Y fields, gantt needs start/end, calendar needs date X, correlation needs ≥2 numeric series)
  show a contextual placeholder until those fields are mapped — this is intentional, not an error.
- Live charts and dashboard widgets render with the ECharts Canvas renderer; SVG/PDF export re-renders
  the option with the SVG renderer (single chart). Dashboard export is raster (PNG 1×–3×, PDF embeds
  the raster image), so dashboard PDF text is not selectable.
- Statistics use sample variance/stddev (n−1); correlation is Pearson; regression is ordinary least
  squares. No hypothesis tests, distributions or time-series models (no `simple-statistics`/`mathjs`).
- Formulas support a whitelist of functions/operators only; arbitrary JS is never evaluated.
- XLSX import uses vendored SheetJS 0.18.5 (Apache-2.0); sheet formatting/styles are not preserved,
  values only. JSON import accepts arrays of objects or arrays.
- The chart spec's background defaults to `#ffffff`; switch to "transparent background" or a custom
  colour in the inspector for dark-theme dashboards.

**Vector Studio**

- Fabric 5.3.0 (MIT) is the single canvas engine; very large artboards with many objects are limited
  by browser canvas performance (no tiling or WebGL renderer).
- Boolean operations run on polygons from a flattened/sampled curve approximation, so results are
  polygonal (anchors increase after complex booleans); use "simplify path" to reduce anchors.
- Images are embedded as base64 data URLs; remote image URLs are rejected. Bitmap tracing is a
  threshold-based tracer (no colour tracing or OCR).
- SVG import is sanitized (`_shared/js/sanitize.js`) and converts supported elements; unsupported
  SVG features (filters, embedded scripts, CSS classes) are dropped or ignored.
- No animated GIF/APNG/WebP animation export: evaluated libraries (`UPNG.js`, `gif.js`, `gifuct-js`)
  were not added because the brief's required outputs (SVG/PNG/JPEG/PDF/JSON) are covered natively.
- Text is rendered with browser fonts; "text to path" is approximate (noted in the inspector).

**Both studios**

- Offline-first: no server sync, no cloud storage; data lives in IndexedDB (`usad_chart` /
  `usad_vector`) with localStorage or memory fallback. Clearing browser storage deletes projects.
- No build step / bundler; modules are served as-is, so a static server is required (file:// is not
  supported for ES modules) and CDN/network access is never used.
- Automated E2E tests need Playwright (`devDependencies` in `tools/vector-studio/package.json`;
  `tools/chart-studio/node_modules` is a symlink to the same install to avoid a second download).

## Usage

Serve the repository root with any static server (dev example: `http://127.0.0.1:8137/`), then:

- Home: `/index.html` → Vector Studio / Chart Studio cards.
- Workspace (signed in): `/workspace.html` → studio cards and navigation.
- Vector Studio: `/tools/vector-studio/index.html`
- Chart Studio: `/tools/chart-studio/index.html`

Run tests:

```bash
# Unit tests (no browser needed)
cd tools/chart-studio  && node --test tests/      # 22 tests
cd tools/vector-studio && node --test tests/      # 17 tests
cd tools/diagram-studio && node --test tests/     # 60 tests (regression)
cd tools/database-studio && node --test tests/    # 63 tests (regression)

# E2E (requires a static server on 127.0.0.1:8137 and Playwright installed)
cd tools/chart-studio  && node tests/e2e/smoke.mjs && node tests/e2e/features.mjs && node tests/e2e/layout.mjs
cd tools/vector-studio && node tests/e2e/smoke.mjs && node tests/e2e/vector-check.mjs && node tests/e2e/vector-check2.mjs
# Override the base URL with CHART_URL=... / VECTOR_URL=...
```

## Deliverables

- `tools/vector-studio/` — USaD Vector Studio (`index.html`, `style.css`, `js/` modules, unit + E2E tests)
- `tools/chart-studio/` — USaD Chart Studio (`index.html`, `style.css`, `js/` modules, unit + E2E tests)
- Updated links in `index.html` and `workspace.html` (+ `js/workspace.js` VI/EN strings)
- This status report



---

# UI/UX modernization + Google/Facebook/X OAuth (2026-12-20)

## Completed

- **Shared design system** — `css/usad.css`: light/dark tokens (true dark theme), glass surfaces,
  gradient brand, focus rings, scroll-reveal utilities, keyframes and `prefers-reduced-motion`
  support; imported by `about.css`, `style.css`, `dashboard.css`, `info.css` and `footer.css`.
- **2D effects layer** — `js/effects.js`: Canvas 2D particles/flow lines with DPR cap, resize and
  IntersectionObserver pause, tab-visibility pause, theme palette refresh and pointer parallax;
  scroll reveal, animated counters, subtle tilt and mobile nav toggle. No external image/CDN
  libraries; reuses repository brand assets (`logo.png`, `logo and words.png`) and inline SVG art.
- **Landing page** (`index.html`, `css/about.css`, `js/about.js`): commercial hero with 2D canvas,
  product dashboard mock, trust strip, 4 Studio cards, overview showcase, bento features,
  3-step workflow, security chain panel, CTA and upgraded footer. Existing test hooks preserved
  (`#start-link`, `#tools`, tool-card classes/hrefs, footer links).
- **Authentication page** (`auth.html`, `css/style.css`, `js/github-auth.js`): split-screen visual
  + form card, OAuth provider buttons with availability indicator, OAuth error query handling,
  consent gate for signup social buttons, all existing login/signup/OTP/reset IDs preserved.
- **User overview** (`workspace.html`, `js/workspace.js`, `css/dashboard.css`): fixed glass header,
  hero with canvas/avatar, 4 KPI cards (files, storage, workspace status, unread notifications),
  4 Studio cards, file manager, account card, quota card, notification centre and security tip;
  all legacy selectors/IDs preserved and new stats populated live (GB formatting supported).
- **Admin + info pages**: admin inherits upgraded `dashboard.css` (v3); all six info pages use
  redesigned `info.css` and production-facing VI/EN content (support/legal/cookie/notification
  policies updated; no remaining `[CẦN BỔ SUNG]` placeholders).
- **OAuth backend** — `server/oauth-service.js`, routes in `server/index.js`, config in
  `server/config.js`:
  - `GET /api/auth/oauth/providers` (public flags only)
  - `GET /api/auth/oauth/{google|facebook|x}/start` → HMAC-signed HttpOnly state cookie (10 min) + PKCE S256 for Google/X → 302 to provider
  - `GET /api/auth/oauth/{provider}/callback` → state check, code exchange, profile fetch (timeout 10s), account create/link, session cookie, login event, audit
  - Account rules: identity by `(provider, subject)`, verified-email linking only, admin accounts rejected on user portal, X/Facebook-without-email gets internal `@oauth.usad.local` address; provider tokens never persisted.
- **OAuth configuration & docs** — `server/OAUTH_SETUP.md` (step-by-step Google Cloud Console, Meta for Developers, X Developer Platform + redirect URIs + test commands + security notes), `server/.env.example`, comments in `/etc/usad/backend.env` with `USAD_PUBLIC_URL=https://usad.duckdns.org` and commented provider credentials. Service restarted; `/api/auth/oauth/providers` returns all providers disabled until secrets are supplied; `/api/auth/oauth/google/start` returns `503 oauth_not_configured`; invalid callback redirects to `/auth.html?oauth_error=...`.

## Verification

- `node --test tests/` → **37/37 pass** (added `tests/oauth.test.js` — 7 tests; extended
  `tests/platform.test.js` with design-system/effects/overview/OAuth-doc assertions).
- `node --check` clean for `js/effects.js`, `js/about.js`, `js/github-auth.js`,
  `js/workspace.js`, `server/oauth-service.js`, `server/index.js`, `server/config.js`.
- HTML balance and selector audit: workspace.js 36/36 IDs present, admin.js 64/64 IDs present.
- Nginx (Host `usad.duckdns.org`): `/index.html`, `/css/dashboard.css?v=3`, `/js/effects.js?v=2`
  return 200.
- Playwright live smoke on `https://usad.duckdns.org`: desktop + 390×844 mobile had no horizontal
  overflow (index, auth, workspace, support, admin); demo-user login rendered workspace stats;
  admin login rendered dashboard; light/dark screenshots reviewed. OAuth live test with a fake
  Google provider verified state/PKCE, account + identity + session creation, `audit_logs`
  `account.oauth_created`/`auth.oauth_login`, valid hash chain, then cleaned the test user.

## Configuration needed to go live with social login

Fill in `/etc/usad/backend.env` and run `systemctl restart usad-backend`:

```env
USAD_OAUTH_GOOGLE_CLIENT_ID=...
USAD_OAUTH_GOOGLE_CLIENT_SECRET=...
USAD_OAUTH_GOOGLE_REDIRECT_URI=https://usad.duckdns.org/api/auth/oauth/google/callback
USAD_OAUTH_FACEBOOK_CLIENT_ID=...
USAD_OAUTH_FACEBOOK_CLIENT_SECRET=...
USAD_OAUTH_FACEBOOK_REDIRECT_URI=https://usad.duckdns.org/api/auth/oauth/facebook/callback
USAD_OAUTH_X_CLIENT_ID=...
USAD_OAUTH_X_CLIENT_SECRET=...
USAD_OAUTH_X_REDIRECT_URI=https://usad.duckdns.org/api/auth/oauth/x/callback
```

Redirect URIs must match each provider dashboard exactly. Details and console walkthroughs are in
`server/OAUTH_SETUP.md`.

## Assumptions / follow-ups

- Support/legal contact email `support@usad.duckdns.org` was chosen for production-facing pages; update
  it if the official mailbox differs.
- Email delivery is still not connected (`USAD_OTP_DEV_MODE=0`), so OTP signup/reset currently
  requires a future mail provider; OAuth sign-in does not depend on email delivery.
- X accounts created via OAuth have no real email until a future email-link flow is added.
- Admin seed permission rows in `database/05_seed_data.sql` were reconciled with
  `server/rbac.js` (all 10 admin permissions + role grants) and applied live; a parity test was
  added to `tests/platform.test.js`.


---

# Footer, Legal Center, Consent Center & OAuth 4 nhà cung cấp (2026-12-21)

Phần này thay thế các ghi chú cũ còn nhắc tới X/Twitter và `THIRD_PARTY_OAUTH_SETUP.md`.

- **Footer:** 5 khu vực dùng chung trên 10 trang công khai (`index`, `auth`, `about`, `terms`, `privacy`, `cookies`, `security-policy`, `data-deletion`, `notifications`, `support`); không có ở `workspace.html` và `admin/`. Tự cập nhật năm, badge HTTPS khi `https:` + secure context, nhãn ngôn ngữ hiện tại, nút sao chép liên hệ (`0829893181`, `levudi2005@gmail.com`, `usad.duckdns.org`), nút Cookie Preferences mở Consent Center.
- **Legal Center:** `terms.html`, `privacy.html`, `cookies.html`, `security-policy.html`, `data-deletion.html` (song ngữ VI/EN, phiên bản `2026-12-21`). `policy_versions` có bản published mới cho terms/privacy/cookies; hash SHA-256 của cả 5 trang được ghi trong V006.
- **Consent Center:** `js/consent.js` + `css/consent.css`; banner 3 lựa chọn, hộp thoại không tick sẵn mục tùy chọn, lưu `usad_cookie_consent`, gửi `POST /api/consent`; bảng `consent_records` + `consent_history` (granted/updated/withdrawn). Mặc định từ chối lưu trữ tùy chọn; `theme-sync.js`, `info.js`, `about.js`, `github-auth.js`, `workspace.js` và các Studio kiểm tra trạng thái đồng ý trước khi đọc/ghi `usad_language`/`usad_theme`.
- **Xóa dữ liệu cá nhân:** `data-deletion.html` + `js/data-deletion.js` dùng API thật; `oauth_data` xử lý ngay, `account`/`personal_data` tạo yêu cầu `pending`; quản trị viên duyệt/từ chối ở panel “Dữ liệu & xóa” trong `/admin/`. Duyệt xóa thật hồ sơ, credentials, liên kết OAuth, phiên, thông báo, thống kê, workspace và giả định danh `users`; audit/consent history được giả định danh.
- **OAuth:** chỉ còn Google, Facebook, GitHub, Discord. Bỏ tự động hợp nhất theo email — trùng email trả `oauth_account_exists`, buộc đăng nhập và liên kết trong workspace (state liên kết gắn user + hash phiên). Tài liệu cấu hình đổi tên thành `OAUTH_SETUP.md`.
- **Hạ tầng:** migration V006 đã áp dụng trên `usad`; `USAD_POLICY_VERSION=2026-12-21` trong `/etc/usad/backend.env`; `usad-backend` active; bộ test `node --test tests/` pass 51/51.
- **Chờ chủ dự án:** tạo 4 ứng dụng OAuth và điền client ID/secret thật để chuyển provider từ `CREDENTIALS_PENDING` sang `PRODUCTION_VERIFIED`; xác nhận pháp lý/chủ thể vận hành, đăng ký xử lý dữ liệu/đánh giá tác động, lịch xóa log/sao lưu.
