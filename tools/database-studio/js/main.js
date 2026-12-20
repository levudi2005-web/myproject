// USaD Database Studio — application bootstrap and UI wiring.

import { DIALECTS, DIALECT_LABELS, VIEWS, NOTATIONS, tableDisplayName } from "./model.js";
import { initI18n, t, onLanguageChange, messageFor, setLanguage } from "./i18n.js";
import { initTheme } from "./theme.js";
import { AppStore } from "./store.js";
import { ProjectStorage } from "./storage.js";
import { renderDiagram, applyHighlight } from "./canvas/render.js";
import { CanvasController } from "./canvas/interaction.js";
import { DIRECTIONS } from "./canvas/layout.js";
import { SqlEditor } from "./editor/sql-editor.js";
import { Inspector } from "./editor/inspector.js";
import { detectDialect } from "./parser/index.js";
import * as tableEditor from "./editor/table-editor.js";
import * as relationEditor from "./editor/relation-editor.js";
import {
  askDialectChoice,
  openExportDialog,
  openHelpDialog,
  openImportDialog,
  openProjectManager,
  openStarterDialog
} from "./dialogs.js";
import {
  clear,
  closeContextMenu,
  confirmDialog,
  el,
  iconSvg,
  initUi,
  notify,
  openModal,
  showContextMenu
} from "./ui.js";

const $ = (id) => document.getElementById(id);

let store = null;
let controller = null;
let sqlEditor = null;
let inspector = null;
let canvasResult = null;
let hoveredTableId = null;
let currentHighlight = null;
let fuseCtor = null;
let searchQuery = "";
let dirtyNoticeShown = false;
let lastNodeCount = 0;
const scriptCache = new Map();
const panelPrefs = { sidebar: null, sql: null, inspector: null };

function applyPanelVisibility() {
  const main = $("studio-main");
  if (!main) return;
  const width = window.innerWidth;
  const auto =
    width <= 900
      ? { sidebar: true, sql: true, inspector: true }
      : width <= 1180
        ? { sidebar: false, sql: true, inspector: false }
        : { sidebar: true, sql: true, inspector: true };
  const classes = { sidebar: "hide-sidebar", sql: "hide-sql", inspector: "hide-inspector" };
  for (const key of Object.keys(classes)) {
    const visible = panelPrefs[key] === null ? auto[key] : panelPrefs[key];
    main.classList.toggle(classes[key], !visible);
  }
  updateToolbar();
}

function loadScriptOnce(src) {
  if (scriptCache.has(src)) return scriptCache.get(src);
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)));
    document.head.appendChild(script);
  });
  scriptCache.set(src, promise);
  return promise;
}

function injectIcons() {
  for (const element of document.querySelectorAll("[data-icon]")) {
    if (element.querySelector(".ui-icon")) continue;
    const size = element.classList.contains("tool-button") ? 17 : 16;
    element.insertBefore(iconSvg(element.dataset.icon, size), element.firstChild);
  }
}

function fillSelect(select, options, value) {
  if (!select) return;
  clear(select);
  for (const option of options) {
    const optionEl = el("option", { value: option.value, text: option.label });
    if (String(option.value) === String(value)) optionEl.selected = true;
    select.appendChild(optionEl);
  }
}

function populateSelects() {
  fillSelect(
    $("layout-direction"),
    DIRECTIONS.map((direction) => ({ value: direction, label: t(`direction.${direction}`) })),
    store.model.meta.layoutDirection || "RIGHT"
  );
  fillSelect(
    $("view-select"),
    VIEWS.map((view) => ({ value: view, label: t(`view.${view}`) })),
    store.view
  );
  fillSelect(
    $("notation-select"),
    NOTATIONS.map((notation) => ({ value: notation, label: t(`notation.${notation}`) })),
    store.notation
  );
  fillSelect(
    $("sql-dialect"),
    DIALECTS.map((dialect) => ({ value: dialect, label: DIALECT_LABELS[dialect] })),
    store.model.dialect
  );
}

function getIssueCounts() {
  let errors = 0;
  let warnings = 0;
  for (const diagnostic of store.diagnostics || []) {
    if (diagnostic.severity === "error") errors += 1;
    else if (diagnostic.severity === "warning") warnings += 1;
  }
  for (const issue of store.issues || []) {
    if (issue.severity === "error") errors += 1;
    else if (issue.severity === "warning") warnings += 1;
  }
  return { errors, warnings, total: errors + warnings };
}

let canvasRenderFrame = 0;

function renderCanvas() {
  if (canvasRenderFrame) return;
  canvasRenderFrame = window.requestAnimationFrame(() => {
    canvasRenderFrame = 0;
    renderCanvasNow();
  });
}

function renderCanvasNow() {
  if (!controller) return;
  const viewModel = store.getView();
  currentHighlight = null;
  hoveredTableId = null;
  canvasResult = renderDiagram($("diagram-svg"), viewModel, {
    positions: store.getPositions(),
    selection: store.selection,
    highlight: null,
    t
  });
  controller.setView(canvasResult);
  const empty = viewModel.nodes.length === 0;
  $("canvas-empty").hidden = !empty;
  $("diagram-svg").classList.toggle("is-empty", empty);
  const nodeCountChanged = viewModel.nodes.length !== lastNodeCount;
  lastNodeCount = viewModel.nodes.length;
  if (!empty && nodeCountChanged) {
    window.requestAnimationFrame(() => controller?.fitToContent());
  }
  updateStatusBar();
  updateToolbar();
}

function getMatchedTableIds(query) {
  if (!query) return null;
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const docs = store.model.tables.map((table) => ({
    id: table.id,
    name: table.name,
    schema: table.schema || "",
    columnsText: table.columns.map((column) => column.name).join(" ")
  }));
  const ids = new Set();
  if (fuseCtor) {
    try {
      const fuse = new fuseCtor(docs, { keys: ["name", "schema", "columnsText"], threshold: 0.45, ignoreLocation: true });
      for (const result of fuse.search(q)) ids.add(result.item.id);
    } catch {
      /* fall back to substring matching */
    }
  }
  if (!ids.size) {
    for (const doc of docs) {
      if (`${doc.name} ${doc.schema} ${doc.columnsText}`.toLowerCase().includes(q)) ids.add(doc.id);
    }
  }
  return ids;
}

function renderSidebar() {
  const query = searchQuery.trim();
  const matchedIds = getMatchedTableIds(query);
  const tableList = $("table-list");
  clear(tableList);
  const tables = matchedIds ? store.model.tables.filter((table) => matchedIds.has(table.id)) : store.model.tables;
  if (!tables.length) {
    tableList.appendChild(el("p", { class: "empty-hint small", text: query ? t("sidebar.noResults") : t("sidebar.empty") }));
  }
  for (const table of tables) {
    const active = store.selection.tableIds.includes(table.id);
    tableList.appendChild(
      el(
        "button",
        {
          class: `object-item${active ? " is-active" : ""}`,
          type: "button",
          dataset: { tableId: table.id, testid: "table-item" },
          on: { click: () => store.selectTable(table.id) }
        },
        [
          el("span", { class: "object-name", text: tableDisplayName(table) }),
          el("span", { class: "object-meta", text: t("sidebar.columns", { count: table.columns.length }) })
        ]
      )
    );
  }

  const relationList = $("relation-list");
  clear(relationList);
  const relations = store.model.relations.filter((relation) => {
    if (!matchedIds) return true;
    if (matchedIds.has(relation.fromTable) || matchedIds.has(relation.toTable)) return true;
    return query && relation.constraintName.toLowerCase().includes(query.toLowerCase());
  });
  if (!relations.length) {
    relationList.appendChild(el("p", { class: "empty-hint small", text: t("common.none") }));
  }
  for (const relation of relations) {
    const fromTable = store.model.tables.find((table) => table.id === relation.fromTable);
    const toTable = store.model.tables.find((table) => table.id === relation.toTable);
    if (!fromTable || !toTable) continue;
    const active = store.selection.relationId === relation.id;
    relationList.appendChild(
      el(
        "button",
        {
          class: `object-item${active ? " is-active" : ""}`,
          type: "button",
          dataset: { relationId: relation.id, testid: "relation-item" },
          on: { click: () => store.selectRelation(relation.id) }
        },
        [
          el("span", { class: "object-name", text: `${fromTable.name} → ${toTable.name}` }),
          el("span", { class: "object-meta", text: relation.constraintName || relation.cardinality })
        ]
      )
    );
  }
}

function selectIssueTarget(target) {
  if (!target) return;
  if (target.relationId) store.selectRelation(target.relationId);
  else if (target.columnId && target.tableId) store.selectColumn(target.tableId, target.columnId);
  else if (target.tableId) store.selectTable(target.tableId);
}

function renderIssues() {
  const container = $("issues-list");
  clear(container);
  const entries = [];
  for (const diagnostic of store.diagnostics || []) {
    entries.push({
      severity: diagnostic.severity || "info",
      message: messageFor(diagnostic.code, diagnostic, "diag"),
      code: diagnostic.code,
      line: diagnostic.line,
      target: null
    });
  }
  for (const issue of store.issues || []) {
    entries.push({
      severity: issue.severity || "warning",
      message: messageFor(issue.code, issue.params, "issue"),
      code: issue.code,
      line: 0,
      target: issue.target
    });
  }
  const order = { error: 0, warning: 1, info: 2 };
  entries.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3) || (a.line || 0) - (b.line || 0));

  const counts = getIssueCounts();
  const badge = $("issues-badge");
  const issuesCount = $("issues-count");
  const text = counts.total ? String(counts.total) : "";
  if (badge) {
    badge.textContent = text;
    badge.classList.toggle("is-error", counts.errors > 0);
    badge.classList.toggle("is-warning", counts.errors === 0 && counts.warnings > 0);
    badge.hidden = counts.total === 0;
  }
  if (issuesCount) {
    issuesCount.textContent = text;
    issuesCount.hidden = counts.total === 0;
  }
  if (!entries.length) {
    container.appendChild(el("p", { class: "empty-hint small", text: t("issues.clean") }));
    return;
  }
  for (const entry of entries) {
    const button = el(
      "button",
      {
        class: `issue-item is-${entry.severity}`,
        type: "button",
        dataset: { severity: entry.severity, code: entry.code || "", testid: "issue-item" },
        title: entry.code || ""
      },
      [
        el("span", { class: "severity-dot", "aria-hidden": "true" }),
        el("span", { class: "issue-message", text: entry.message }),
        entry.line ? el("span", { class: "issue-line", text: `${t("sql.lines")} ${entry.line}` }) : null
      ]
    );
    button.addEventListener("click", () => {
      if (entry.target) selectIssueTarget(entry.target);
      else if (entry.line && sqlEditor) sqlEditor.focusLine(entry.line);
    });
    container.appendChild(button);
  }
}

function renderInspector() {
  if (inspector) inspector.render();
}

function updateProjectDisplay() {
  const name = store.model.meta.name || store.project?.name || t("common.untitled");
  $("project-name").textContent = name;
  document.title = `${name} — ${t("app.title")}`;
}

function updateStorageDisplay(info) {
  if (!info) return;
  const backendKey =
    info.backend === "dexie"
      ? "status.backendDexie"
      : info.backend === "localStorage"
        ? "status.backendLocal"
        : "status.backendMemory";
  const element = $("status-backend");
  element.textContent = t("status.backend", { backend: t(backendKey) });
  element.title = t("status.localOnly");
  element.classList.toggle("is-warning", info.backend !== "dexie");
}

function updateToolbar() {
  if (!store) return;
  $("btn-undo").disabled = !store.history.canUndo();
  $("btn-redo").disabled = !store.history.canRedo();
  $("view-select").value = store.view;
  $("view-select").title = t(`view.${store.view}.hint`);
  $("notation-select").value = store.notation;
  $("notation-select").disabled = store.view === "mcd" || store.view === "chen" || store.view === "mld";
  $("layout-direction").value = store.model.meta.layoutDirection || "RIGHT";
  $("sql-dialect").value = store.model.dialect;
  const main = $("studio-main");
  for (const [id, cls] of [
    ["btn-toggle-sidebar", "hide-sidebar"],
    ["btn-toggle-sql", "hide-sql"],
    ["btn-toggle-inspector", "hide-inspector"]
  ]) {
    const hidden = main.classList.contains(cls);
    const button = $(id);
    button.classList.toggle("is-active", !hidden);
    button.setAttribute("aria-pressed", String(!hidden));
  }
  const badge = $("issues-badge");
  if (badge) {
    const counts = getIssueCounts();
    badge.textContent = counts.total ? String(counts.total) : "";
    badge.classList.toggle("is-error", counts.errors > 0);
    badge.classList.toggle("is-warning", counts.errors === 0 && counts.warnings > 0);
    badge.hidden = counts.total === 0;
  }
}

function updateStatusBar() {
  if (!store) return;
  const counts = store.counts();
  $("status-project").textContent = t("status.project", {
    name: store.model.meta.name || store.project?.name || t("common.untitled")
  });
  $("status-counts").textContent = `${t("status.tables", { count: counts.tables })} · ${t("status.columns", { count: counts.columns })} · ${t("status.relations", { count: counts.relations })}`;
  const issueCounts = getIssueCounts();
  $("status-issues").textContent = t("status.issues", { errors: issueCounts.errors, warnings: issueCounts.warnings });
  $("status-zoom").textContent = t("canvas.zoom", { percent: Math.round((controller?.transform?.k || 1) * 100) });
  const saveKey =
    store.saveState === "saving"
      ? "status.saving"
      : store.saveState === "dirty"
        ? "status.dirty"
        : store.saveState === "error"
          ? "status.error"
          : "status.saved";
  const saveEl = $("status-save");
  saveEl.textContent = t(saveKey);
  saveEl.dataset.state = store.saveState;
  if (store.storageInfo) updateStorageDisplay(store.storageInfo);
}

function openCanvasContextMenu(clientX, clientY, target) {
  const items = [];
  if (target.type === "column" && target.tableId && target.columnId) {
    store.selectColumn(target.tableId, target.columnId);
    items.push(
      { label: t("inspector.addColumn"), action: () => tableEditor.addColumnAction(store, target.tableId) },
      {
        label: t("inspector.deleteColumn"),
        danger: true,
        action: () => tableEditor.deleteColumnAction(store, target.tableId, target.columnId)
      },
      { separator: true },
      { label: t("toolbar.addRelation"), action: () => relationEditor.openAddRelationDialog(store) }
    );
  } else if ((target.type === "node" || target.type === "collapse") && target.tableId) {
    store.selectTable(target.tableId);
    items.push(
      { label: t("inspector.addColumn"), action: () => tableEditor.addColumnAction(store, target.tableId) },
      { label: t("toolbar.addRelation"), action: () => relationEditor.openAddRelationDialog(store) },
      { label: t("inspector.collapsed"), action: () => tableEditor.toggleCollapseAction(store, target.tableId) },
      { label: t("inspector.duplicateTable"), action: () => tableEditor.duplicateSelectedTable(store, target.tableId) },
      { separator: true },
      { label: t("inspector.deleteTable"), danger: true, action: () => tableEditor.deleteTableAction(store, target.tableId) }
    );
  } else if (target.relationId) {
    store.selectRelation(target.relationId);
    items.push({
      label: t("inspector.deleteRelation"),
      danger: true,
      action: () => relationEditor.deleteRelationAction(store, target.relationId)
    });
  } else {
    items.push(
      { label: t("toolbar.newTable"), action: () => tableEditor.addTableAction(store) },
      { label: t("toolbar.addRelation"), action: () => relationEditor.openAddRelationDialog(store) },
      { separator: true },
      { label: t("toolbar.autoLayout"), action: () => runAutoLayout() },
      { label: t("toolbar.fit"), action: () => controller?.fitToContent() },
      { separator: true },
      { label: t("toolbar.starters"), action: () => openStarterDialog(store) },
      { label: t("toolbar.import"), action: () => openImportDialog(store) },
      { label: t("toolbar.export"), action: () => openExportDialog(store, { getCanvasResult: () => canvasResult }) }
    );
  }
  showContextMenu({ x: clientX, y: clientY, items });
}

async function applySqlFromEditor() {
  const result = await store.applySqlText();
  if (!result.ok) {
    notify(t("notify.emptySql"), { kind: "warning" });
    return;
  }
  const parsed = result.stats?.parsed || 0;
  const failed = result.stats?.failed || 0;
  notify(t("notify.sqlApplied", { parsed, failed }), { kind: failed ? "warning" : "success", timeout: 3200 });
  if (failed) notify(t("notify.sqlApplyErrors", { count: failed }), { kind: "warning" });
}

async function handleAutoDetect() {
  const text = $("sql-editor").value || store.sql;
  if (!text.trim()) {
    notify(t("notify.emptySql"), { kind: "warning" });
    return;
  }
  const detection = detectDialect(text);
  const applyDialect = (dialect) => {
    if (!dialect) return;
    if (dialect !== store.model.dialect) {
      store.setDialect(dialect);
      notify(t("notify.dialectChanged", { dialect: DIALECT_LABELS[dialect] }), { kind: "success", timeout: 2200 });
    }
    updateToolbar();
  };
  if (detection.dialect && detection.confident) {
    applyDialect(detection.dialect);
    return;
  }
  const title = t(detection.dialect ? "dialog.import.detectUncertainTitle" : "dialog.import.detectFailedTitle");
  const body = t(detection.dialect ? "dialog.import.detectUncertainBody" : "dialog.import.detectFailedBody");
  const chosen = await askDialectChoice(title, body, detection.dialect || "postgres");
  if (chosen) applyDialect(chosen);
  else notify(t("notify.autoDetectUncertain"), { kind: "warning" });
}

function handleFormat() {
  const result = store.formatCurrentSql();
  if (result.ok) {
    notify(t("notify.formatted"), { kind: "success", timeout: 1800 });
  } else if (result.error === "formatter_unavailable") {
    notify(t("notify.formatterUnavailable"), { kind: "error" });
  } else {
    notify(t("notify.formatFailed", { reason: result.error }), { kind: "error" });
  }
}

async function handleRegenerate() {
  if (store.sqlDirty) {
    const confirmed = await confirmDialog({
      title: t("dialog.conflict.title"),
      message: t("dialog.conflict.message"),
      confirmLabel: t("dialog.conflict.overwriteSql"),
      cancelLabel: t("dialog.conflict.keepSql")
    });
    if (!confirmed) return;
  }
  const generated = store.regenerateSqlFromModel();
  if (generated.warnings.length) {
    notify(t("notify.sqlRegenerateWarnings", { count: generated.warnings.length }), { kind: "warning", timeout: 3000 });
  } else {
    notify(t("notify.sqlRegenerated"), { kind: "success", timeout: 2000 });
  }
}

async function runAutoLayout() {
  if (!store.model.tables.length) {
    notify(t("notify.layoutEmpty"), { kind: "info", timeout: 2000 });
    return;
  }
  if (typeof globalThis.ELK !== "function") {
    try {
      await loadScriptOnce("vendor/elkjs/elk.bundled.js");
    } catch {
      /* layout falls back to the deterministic algorithm */
    }
  }
  const result = await store.autoLayout();
  if (result.engine === "elkjs") notify(t("notify.layoutDone", { engine: "ELK" }), { kind: "success", timeout: 2200 });
  else notify(t("notify.layoutFallback"), { kind: "warning", timeout: 3000 });
  window.requestAnimationFrame(() => controller?.fitToContent());
}

function setupSplitters() {
  const main = $("studio-main");
  const configs = [
    { id: "splitter-sidebar", varName: "--sidebar-width", min: 170, max: 460, sign: 1 },
    { id: "splitter-sql", varName: "--sql-width", min: 220, max: 760, sign: 1 },
    { id: "splitter-inspector", varName: "--inspector-width", min: 220, max: 540, sign: -1 }
  ];
  for (const config of configs) {
    const splitter = $(config.id);
    if (!splitter) continue;
    splitter.addEventListener("pointerdown", (downEvent) => {
      if (downEvent.button !== 0) return;
      downEvent.preventDefault();
      splitter.classList.add("is-dragging");
      const startX = downEvent.clientX;
      const startWidth = parseFloat(getComputedStyle(main).getPropertyValue(config.varName)) || 260;
      const move = (moveEvent) => {
        const delta = (moveEvent.clientX - startX) * config.sign;
        const next = Math.max(config.min, Math.min(config.max, startWidth + delta));
        main.style.setProperty(config.varName, `${Math.round(next)}px`);
      };
      const up = () => {
        splitter.classList.remove("is-dragging");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });
  }
}

function setupMobileTabs() {
  const main = $("studio-main");
  const tabs = document.querySelectorAll(".mobile-tab");
  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const name = tab.getAttribute("data-mobile-tab");
      main.dataset.mobileTab = name;
      for (const other of tabs) other.classList.toggle("is-active", other === tab);
    });
  }
}

function wireStaticEvents() {
  for (const button of document.querySelectorAll("[data-language]")) {
    button.addEventListener("click", () => setLanguage(button.getAttribute("data-language")));
  }
  $("btn-new-table").addEventListener("click", () => tableEditor.addTableAction(store));
  $("btn-empty-add-table").addEventListener("click", () => tableEditor.addTableAction(store));
  $("btn-empty-import").addEventListener("click", () => openImportDialog(store));
  $("btn-empty-starters").addEventListener("click", () => openStarterDialog(store));
  $("btn-add-relation").addEventListener("click", () => relationEditor.openAddRelationDialog(store));
  $("btn-auto-layout").addEventListener("click", () => runAutoLayout());
  $("layout-direction").addEventListener("change", (event) => store.setDirection(event.target.value));
  $("btn-undo").addEventListener("click", () => {
    const result = store.undo();
    if (result) notify(t("notify.undo", { label: t(result.labelKey) }), { kind: "info", timeout: 1600 });
    else notify(t("notify.nothingToUndo"), { kind: "info", timeout: 1600 });
  });
  $("btn-redo").addEventListener("click", () => {
    const result = store.redo();
    if (result) notify(t("notify.redo", { label: t(result.labelKey) }), { kind: "info", timeout: 1600 });
    else notify(t("notify.nothingToRedo"), { kind: "info", timeout: 1600 });
  });
  $("view-select").addEventListener("change", (event) => {
    store.setView(event.target.value);
    updateToolbar();
  });
  $("notation-select").addEventListener("change", (event) => store.setNotation(event.target.value));
  $("btn-zoom-in").addEventListener("click", () => controller.zoomBy(1.18));
  $("btn-zoom-out").addEventListener("click", () => controller.zoomBy(0.85));
  $("btn-fit").addEventListener("click", () => controller.fitToContent());
  $("btn-zoom-selection").addEventListener("click", () => controller.zoomToSelection(store.selection));
  for (const [id, key, cls] of [
    ["btn-toggle-sidebar", "sidebar", "hide-sidebar"],
    ["btn-toggle-sql", "sql", "hide-sql"],
    ["btn-toggle-inspector", "inspector", "hide-inspector"]
  ]) {
    $(id).addEventListener("click", () => {
      const main = $("studio-main");
      const hidden = main.classList.contains(cls);
      panelPrefs[key] = hidden;
      applyPanelVisibility();
    });
  }
  $("btn-projects").addEventListener("click", async () => {
    const result = await openProjectManager(store);
    if (result?.action === "import") await openImportDialog(store, { initialTab: "project" });
  });
  $("btn-import").addEventListener("click", () => openImportDialog(store));
  $("btn-starters").addEventListener("click", () => openStarterDialog(store));
  $("btn-export").addEventListener("click", () => openExportDialog(store, { getCanvasResult: () => canvasResult }));
  $("btn-issues").addEventListener("click", () => {
    const main = $("studio-main");
    panelPrefs.sidebar = true;
    applyPanelVisibility();
    main.dataset.mobileTab = "objects";
    for (const tab of document.querySelectorAll(".mobile-tab")) {
      tab.classList.toggle("is-active", tab.getAttribute("data-mobile-tab") === "objects");
    }
    $("issues-section").scrollIntoView({ block: "start" });
  });
  $("btn-help").addEventListener("click", () => openHelpDialog());
  $("sql-dialect").addEventListener("change", (event) => {
    const dialect = event.target.value;
    store.setDialect(dialect);
    notify(t("notify.dialectChanged", { dialect: DIALECT_LABELS[dialect] }), { kind: "success", timeout: 2200 });
    if (store.sqlDirty) notify(t("notify.sqlDirtyKept"), { kind: "warning", timeout: 2600 });
    updateToolbar();
  });
  $("btn-auto-detect").addEventListener("click", () => handleAutoDetect());
  $("btn-format").addEventListener("click", () => handleFormat());
  $("btn-regenerate").addEventListener("click", () => handleRegenerate());
  $("btn-apply-sql").addEventListener("click", () => applySqlFromEditor());
  $("sidebar-search").addEventListener("input", (event) => {
    searchQuery = event.target.value;
    renderSidebar();
  });
}

function isEditableTarget(target) {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function setupKeyboard() {
  document.addEventListener("keydown", (event) => {
    const editable = isEditableTarget(event.target);
    const mod = event.ctrlKey || event.metaKey;
    const modalOpen = Boolean(document.querySelector(".modal-overlay"));
    if (mod && event.key.toLowerCase() === "s") {
      event.preventDefault();
      store.saveNow();
      return;
    }
    if (modalOpen) return;
    if (mod && event.key.toLowerCase() === "k") {
      event.preventDefault();
      panelPrefs.sidebar = true;
      applyPanelVisibility();
      $("sidebar-search").focus();
      return;
    }
    if (event.key === "F1") {
      event.preventDefault();
      openHelpDialog();
      return;
    }
    if (editable) return;
    if (mod && event.key.toLowerCase() === "z" && !event.shiftKey) {
      event.preventDefault();
      $("btn-undo").click();
      return;
    }
    if ((mod && event.key.toLowerCase() === "y") || (mod && event.shiftKey && event.key.toLowerCase() === "z")) {
      event.preventDefault();
      $("btn-redo").click();
      return;
    }
    if (mod && event.key.toLowerCase() === "d") {
      event.preventDefault();
      tableEditor.duplicateSelectedTable(store);
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      tableEditor.deleteSelectionAction(store);
      return;
    }
    if (event.key === "Escape") {
      closeContextMenu();
      if (store.selection.tableIds.length || store.selection.columns.length || store.selection.relationId) {
        store.clearSelection();
      }
      return;
    }
    if (event.key === "+" || event.key === "=") {
      controller.zoomBy(1.18);
      return;
    }
    if (event.key === "-" || event.key === "_") {
      controller.zoomBy(0.85);
      return;
    }
    if (event.key === "0") {
      controller.fitToContent();
    }
  });
}

function wireStoreEvents() {
  store.on("model", (payload) => {
    if (payload?.positionsOnly) {
      renderCanvas();
      return;
    }
    renderCanvas();
    renderSidebar();
    renderInspector();
    updateToolbar();
    updateStatusBar();
    if (payload?.sqlConflict && !dirtyNoticeShown) {
      dirtyNoticeShown = true;
      notify(t("notify.sqlDirtyKept"), { kind: "warning", timeout: 3000 });
    }
  });
  store.on("sql", () => {
    sqlEditor.syncFromStore();
    updateToolbar();
  });
  store.on("selection", () => {
    renderCanvas();
    renderSidebar();
    renderInspector();
    updateToolbar();
  });
  store.on("issues", () => {
    renderIssues();
    updateToolbar();
    updateStatusBar();
  });
  store.on("view", () => {
    populateSelects();
    renderCanvas();
    updateToolbar();
    updateStatusBar();
  });
  store.on("project", () => {
    updateProjectDisplay();
    updateToolbar();
  });
  store.on("status", () => {
    if (!store.sqlDirty) dirtyNoticeShown = false;
    updateStatusBar();
    updateToolbar();
    sqlEditor.renderStatus();
  });
  store.on("history", () => updateToolbar());
  store.on("parsed", () => {
    sqlEditor.renderGutter();
    sqlEditor.renderStatus();
    renderIssues();
    updateToolbar();
    updateStatusBar();
  });
  store.on("storage", (info) => updateStorageDisplay(info));
  store.on("saved", () => notify(t("notify.saved"), { kind: "success", timeout: 1800 }));
  store.on("saveError", ({ reason }) => notify(t("notify.saveFailed", { reason }), { kind: "error" }));
  store.on("autosaved", () => updateStatusBar());
  onLanguageChange(() => {
    populateSelects();
    renderCanvas();
    renderSidebar();
    renderInspector();
    renderIssues();
    updateToolbar();
    updateStatusBar();
    updateProjectDisplay();
    sqlEditor.renderStatus();
  });
}

function createController() {
  controller = new CanvasController({
    svg: $("diagram-svg"),
    callbacks: {
      onSelect: (info) => store.applyCanvasSelection(info),
      onToggleCollapse: (tableId) => tableEditor.toggleCollapseAction(store, tableId),
      onHover: (tableId) => {
        hoveredTableId = tableId;
        currentHighlight = tableId ? store.getHighlightFor(tableId) : null;
        applyHighlight($("diagram-svg"), currentHighlight);
      },
      onDragStart: () => {
        store.beginDrag();
        currentHighlight = null;
        applyHighlight($("diagram-svg"), null);
      },
      onDragMove: ({ positions }) => store.updateDragPositions(positions),
      onDragEnd: () => {
        store.endDrag();
      },
      onConnect: (payload) => relationEditor.createRelationFromConnect(store, payload),
      onContextMenu: ({ clientX, clientY, target }) => openCanvasContextMenu(clientX, clientY, target),
      onZoom: () => updateStatusBar(),
      getSelection: () => store.selection,
      getSelectedColumns: () => store.getSelectedColumnRefs()
    }
  });
}

function initSearch() {
  import("../vendor/fuse/fuse.js")
    .then((module) => {
      fuseCtor = module.default;
      if (searchQuery) renderSidebar();
    })
    .catch(() => {
      fuseCtor = null;
    });
}

async function boot() {
  initI18n();
  initTheme();
  initUi({ toastContainer: $("toast-container") });
  injectIcons();
  store = new AppStore({ storage: new ProjectStorage() });
  window.usadStudio = {
    store,
    get controller() {
      return controller;
    },
    get canvasResult() {
      return canvasResult;
    }
  };
  store.commandErrorHandler = (error) => {
    notify(t("notify.relationFailed", { reason: String(error?.message || error) }), { kind: "error" });
  };
  createController();
  inspector = new Inspector({ root: $("inspector-body"), store });
  sqlEditor = new SqlEditor({
    textarea: $("sql-editor"),
    gutter: $("sql-gutter"),
    statusEl: $("sql-status"),
    syncEl: $("sql-sync"),
    store,
    onApplyRequested: () => applySqlFromEditor()
  });
  populateSelects();
  wireStaticEvents();
  wireStoreEvents();
  setupSplitters();
  setupMobileTabs();
  setupKeyboard();
  initSearch();
  let resizeFrame = 0;
  window.addEventListener("resize", () => {
    if (resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = 0;
      applyPanelVisibility();
    });
  });
  applyPanelVisibility();

  await store.initStorage();
  let opened = null;
  try {
    const lastId = await store.storage.getSetting("lastProjectId", null);
    if (lastId) opened = await store.openProject(lastId);
  } catch {
    opened = null;
  }
  if (!opened) {
    try {
      const list = await store.storage.listProjects();
      if (list.length) opened = await store.openProject(list[0].id);
    } catch {
      opened = null;
    }
  }
  if (!opened) {
    await store.createProject({ name: t("common.untitled"), dialect: "postgres", activate: true });
  }
  updateStorageDisplay(store.storageInfo);
  populateSelects();
  renderCanvas();
  renderSidebar();
  renderInspector();
  renderIssues();
  updateToolbar();
  updateStatusBar();
  updateProjectDisplay();
  sqlEditor.syncFromStore();
  if (store.model.tables.length) {
    window.requestAnimationFrame(() => controller.fitToContent());
  }
  if (store.storageInfo.backend !== "dexie") {
    notify(t("dialog.projects.storageWarning"), { kind: "warning", timeout: 7000 });
  }
}

boot().catch((error) => {
  if (typeof console !== "undefined") console.error("[USaD Studio] boot failed", error);
  const container = document.getElementById("toast-container");
  if (container) {
    const box = document.createElement("div");
    box.className = "toast toast-error";
    box.textContent = `USaD Database Studio failed to start: ${String(error?.message || error)}`;
    container.appendChild(box);
  }
});
