// USaD Chart Studio — application bootstrap, views, panels, toolbar.

import { t, initI18n, onLanguageChange, messageFrom } from "./i18n.js";
import { initTheme, onThemeChange } from "../../_shared/js/theme.js";
import { ProjectStorage } from "../../_shared/js/storage.js";
import { ProjectService } from "../../_shared/js/projects.js";
import { initUi, setUiTranslator, injectIcons, notify, clear, el, promptDialog, confirmDialog, isTypingTarget } from "../../_shared/js/ui.js";
import { ChartStore } from "./store.js";
import { createProjectData, createTable, createColumn, createChartSpec, tableById, chartById, CHART_FORMAT } from "./model.js";
import { createDataTable } from "./data/table.js";
import { initECharts, createChart, applyOption, resizeChart, disposeChart } from "./chart/adapter.js";
import { buildChartOption, CHART_TYPES } from "./chart/options.js";
import { createConfigPanel, createTablePanel } from "./panels.js";
import { createDashboardView, chartTexts } from "./dashboard.js";
import { getTemplateList, buildChartTemplate } from "./templates.js";
import { getDatasetList, buildSampleDataset } from "./datasets.js";
import {
  openImportDialog, openPasteDialog, openProjectsDialog, openExportDialog, openHelpDialog
} from "./dialogs.js";
import { openCleanDialog, openTransformDialog, openStatsDialog, openWidgetDialog } from "./dialogs-data.js";

const $ = (id) => document.getElementById(id);
const VIEWS = ["data", "chart", "dashboard"];
let store = null;
let storage = null;
let projects = null;
let dataTable = null;
let configPanel = null;
let tablePanel = null;
let dashboardView = null;
let chart = null;
let chartObserver = null;
let currentView = "chart";
let saveState = "saved";
let loading = true;
const panelPrefs = { sidebar: null, inspector: null };
const chartView = { host: null, chart: null };

function projectName() {
  return store?.model?.meta?.name || projects?.current?.name || t("chart.untitled");
}

function themeKey() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function markDirty() {
  if (!loading) projects?.markDirty();
}

function run(fn) {
  return async () => {
    try {
      await fn();
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  };
}

function updateProjectDisplay() {
  const name = projectName();
  const chip = $("project-name");
  if (chip) chip.textContent = name;
  document.title = `${name} — ${t("app.title")}`;
}

function updateStorageDisplay() {
  const info = storage?.info?.();
  const element = $("status-backend");
  if (!info || !element) return;
  const key = info.backend === "dexie" ? "status.backendIndexedDB" : info.backend === "localStorage" ? "status.backendLocal" : "status.backendMemory";
  element.textContent = t(key);
  element.classList.toggle("is-warning", info.backend !== "dexie");
}

function setToggle(id, active) {
  const button = $(id);
  if (!button) return;
  button.classList.toggle("is-active", Boolean(active));
  button.setAttribute("aria-pressed", String(Boolean(active)));
}

function updateToolbar() {
  if (!store) return;
  $("btn-undo").disabled = !store.history.canUndo();
  $("btn-redo").disabled = !store.history.canRedo();
  for (const view of VIEWS) setToggle(`btn-view-${view}`, currentView === view);
  const main = $("studio-main");
  setToggle("btn-toggle-sidebar", !main.classList.contains("hide-sidebar"));
  setToggle("btn-toggle-inspector", !main.classList.contains("hide-inspector"));
}

function updateStatusBar() {
  if (!store) return;
  const table = store.table();
  const spec = store.chart();
  $("status-project").textContent = t("status.project", { name: projectName() });
  $("status-table").textContent = table ? t("status.table", { rows: table.rows.length, cols: table.columns.length, name: table.name }) : "";
  $("status-chart").textContent = spec ? t("status.chart", { type: t(`chart.type.${spec.type}`) }) : "";
  const saveEl = $("status-save");
  const saveKey = saveState === "saving" ? "status.saving" : saveState === "dirty" ? "status.dirty" : saveState === "error" ? "status.error" : "status.saved";
  saveEl.textContent = t(saveKey);
  saveEl.dataset.state = saveState;
  updateStorageDisplay();
}

function updateAll() {
  updateProjectDisplay();
  updateToolbar();
  updateStatusBar();
}

function refreshConfigPanels({ skipChart = false } = {}) {
  if (!skipChart) configPanel?.render();
  tablePanel?.render();
}

function ensureChart() {
  if (!chartView.chart && $("chart-host")) {
    chartView.host = $("chart-host");
    chartView.chart = createChart(chartView.host);
    chart = chartView.chart;
    if (typeof ResizeObserver === "function") {
      chartObserver = new ResizeObserver(() => resizeChart(chartView.chart));
      chartObserver.observe(chartView.host);
    }
  }
  return chartView.chart;
}

function renderChart() {
  if (!store) return;
  const instance = ensureChart();
  if (!instance) return;
  const spec = store.chart();
  const table = spec ? tableById(store.model, spec.tableId) : null;
  const option = buildChartOption(table, spec, { theme: themeKey(), extraFilters: [], text: chartTexts() });
  applyOption(instance, option);
  const empty = $("chart-empty");
  if (empty) empty.hidden = Boolean(spec);
  const label = $("chart-view-title");
  if (label) label.textContent = spec?.title || t("chart.untitledChart");
  requestAnimationFrame(() => resizeChart(instance));
}

function renderDashboard() {
  updateDashboardToolbar();
  if (currentView === "dashboard") dashboardView?.render();
}

function setView(view) {
  if (!VIEWS.includes(view)) return;
  if (currentView === "dashboard" && view !== "dashboard") dashboardView?.dispose();
  currentView = view;
  for (const name of VIEWS) {
    const pane = $(`view-${name}`);
    if (pane) pane.hidden = name !== view;
  }
  updateToolbar();
  if (view === "data") dataTable.refresh();
  if (view === "chart") {
    ensureChart();
    requestAnimationFrame(() => {
      resizeChart(chartView.chart);
      renderChart();
    });
  }
  if (view === "dashboard") renderDashboard();
  refreshConfigPanels();
}

function handleChange(source) {
  updateAll();
  if (currentView === "data" || source === "data" || source === "template") dataTable.refresh();
  if (currentView === "chart") renderChart();
  if (currentView === "dashboard") renderDashboard();
  if (source === "template" || source === "view") {
    renderDataPane();
    renderChartsPane();
    refreshConfigPanels();
  } else if (source !== "chart") {
    refreshConfigPanels();
  }
  if (source !== "view") markDirty();
}

function paneSectionTitle(key) {
  return el("p", { class: "pane-section-title", text: t(key) });
}

function renderDataPane() {
  const host = $("pane-data");
  if (!host) return;
  clear(host);
  const pad = el("div", { class: "pane-pad" });
  pad.appendChild(paneSectionTitle("data.tables"));
  const list = el("div", { class: "table-list", dataset: { testid: "table-list" } });
  for (const table of store.model.tables) {
    const active = table.id === store.model.activeTableId;
    list.appendChild(
      el("div", { class: `list-item table-row-item${active ? " is-selected" : ""}`, dataset: { tableId: table.id, testid: "table-row-item" } }, [
        el("button", {
          type: "button",
          class: "table-select-btn",
          text: `${table.name} (${table.rows.length}×${table.columns.length})`,
          on: { click: () => { store.setActiveTable(table.id); dataTable.refresh(); renderDataPane(); updateStatusBar(); } }
        }),
        el("button", {
          type: "button",
          class: "icon-button small is-danger",
          text: "×",
          title: t("data.deleteTable"),
          disabled: store.model.tables.length <= 1,
          on: {
            click: run(async () => {
              const ok = await confirmDialog({ title: t("data.deleteTable"), message: t("data.deleteTableBody", { name: table.name }), confirmLabel: t("common.delete"), danger: true });
              if (!ok) return;
              store.deleteTable(table.id);
              dataTable.refresh();
              renderDataPane();
            })
          }
        })
      ])
    );
  }
  pad.appendChild(list);
  pad.appendChild(
    el("button", {
      type: "button", class: "button button-small", text: t("data.newTable"), dataset: { testid: "new-table" },
      on: {
        click: () => {
          const table = createTable(t("data.tableName", { n: store.model.tables.length + 1 }), [createColumn("Category", "category"), createColumn("Value", "decimal")], []);
          store.addTable(table);
          dataTable.refresh();
          renderDataPane();
          setView("data");
        }
      }
    })
  );
  pad.appendChild(paneSectionTitle("data.importTitle"));
  pad.appendChild(
    el("div", { class: "inline-row" }, [
      el("button", { type: "button", class: "button button-small", text: t("data.importFile"), dataset: { testid: "open-import" }, on: { click: () => openImportDialog({ store }) } }),
      el("button", { type: "button", class: "button button-small", text: t("data.paste"), dataset: { testid: "open-paste" }, on: { click: () => openPasteDialog({ store }) } })
    ])
  );
  pad.appendChild(paneSectionTitle("data.toolsTitle"));
  const tools = [
    ["clean", "data.clean", () => openCleanDialog({ store })],
    ["group", "data.group", () => openTransformDialog({ store, kind: "group" })],
    ["pivot", "data.pivot", () => openTransformDialog({ store, kind: "pivot" })],
    ["unpivot", "data.unpivot", () => openTransformDialog({ store, kind: "unpivot" })],
    ["join", "data.join", () => openTransformDialog({ store, kind: "join" })],
    ["formula", "data.formula", () => openTransformDialog({ store, kind: "formula" })],
    ["stats", "data.stats", () => openStatsDialog({ store })]
  ];
  pad.appendChild(
    el("div", { class: "pane-tools-grid" }, tools.map(([id, key, fn]) =>
      el("button", { type: "button", class: "button button-small", text: t(key), dataset: { testid: `tool-${id}` }, on: { click: () => fn() } })
    ))
  );
  host.appendChild(pad);
}

function renderChartsPane() {
  const host = $("pane-charts");
  if (!host) return;
  clear(host);
  const pad = el("div", { class: "pane-pad" });
  pad.appendChild(paneSectionTitle("charts.saved"));
  const list = el("div", { class: "chart-list", dataset: { testid: "chart-list" } });
  for (const spec of store.model.charts) {
    const active = spec.id === store.model.activeChartId;
    list.appendChild(
      el("button", {
        type: "button",
        class: `list-item chart-row-item${active ? " is-selected" : ""}`,
        dataset: { chartId: spec.id, testid: "chart-row-item" },
        text: `${spec.title || t("chart.untitledChart")} · ${t(`chart.type.${spec.type}`)}`,
        on: { click: () => { store.setActiveChart(spec.id); setView("chart"); refreshConfigPanels(); renderChartsPane(); } }
      })
    );
  }
  pad.appendChild(list);
  pad.appendChild(paneSectionTitle("charts.types"));
  const grid = el("div", { class: "chart-type-grid", dataset: { testid: "chart-type-grid" } });
  for (const meta of CHART_TYPES) {
    grid.appendChild(
      el("button", {
        type: "button",
        class: "chart-type-btn",
        text: t(`chart.type.${meta.id}`),
        title: t(`chart.type.${meta.id}`),
        dataset: { chartType: meta.id, testid: `chart-type-${meta.id}` },
        on: {
          click: () => {
            const spec = store.chart();
            if (spec) store.updateChart(spec.id, "history.property", (target) => { target.type = meta.id; }, { source: "chart" });
            setView("chart");
            configPanel.render();
          }
        }
      })
    );
  }
  pad.appendChild(grid);
  host.appendChild(pad);
}

function applyTemplateById(id) {
  const template = buildChartTemplate(id);
  if (!template) return;
  const info = getTemplateList().find((item) => item.id === id);
  store.commit(
    "history.template",
    (model) => {
      Object.assign(model, JSON.parse(JSON.stringify(template)));
      model.meta = { name: info ? t(info.nameKey) : model.meta.name };
    },
    { source: "template" }
  );
  notify(t("msg.templateApplied"), { kind: "success", timeout: 2400 });
  setView("dashboard");
  renderDataPane();
  renderChartsPane();
}

function renderTemplatesPane() {
  const host = $("pane-templates");
  if (!host) return;
  clear(host);
  const pad = el("div", { class: "pane-pad" });
  pad.appendChild(el("p", { class: "field-help", text: t("templates.hint") }));
  const grid = el("div", { class: "template-grid", dataset: { testid: "template-grid" } });
  for (const info of getTemplateList()) {
    grid.appendChild(
      el("button", {
        type: "button",
        class: "template-card",
        title: t(info.nameKey),
        dataset: { templateId: info.id, testid: "template-card" },
        on: { click: () => applyTemplateById(info.id) }
      }, [el("span", { class: "template-name", text: t(info.nameKey) })])
    );
  }
  pad.appendChild(grid);
  pad.appendChild(el("h3", { class: "inspector-subtitle", text: t("templates.datasetsTitle") }));
  pad.appendChild(el("p", { class: "field-help", text: t("templates.datasetsHint") }));
  const datasetGrid = el("div", { class: "template-grid", dataset: { testid: "dataset-grid" } });
  for (const info of getDatasetList()) {
    datasetGrid.appendChild(
      el("button", {
        type: "button",
        class: "template-card",
        title: t(info.nameKey),
        dataset: { datasetId: info.id, testid: "dataset-card" },
        on: { click: () => addDatasetById(info.id) }
      }, [el("span", { class: "template-name", text: t(info.nameKey) })])
    );
  }
  pad.appendChild(datasetGrid);
  host.appendChild(pad);
}

function addDatasetById(id) {
  const table = buildSampleDataset(id);
  if (!table) return;
  const info = getDatasetList().find((item) => item.id === id);
  store.addTable(table);
  notify(t("msg.datasetAdded", { name: info ? t(info.nameKey) : table.name }), { kind: "success", timeout: 2400 });
  setView("data");
  renderDataPane();
}

function updateDashboardToolbar() {
  const select = $("dashboard-select");
  if (!select || !store) return;
  clear(select);
  for (const dashboard of store.model.dashboards) {
    select.appendChild(el("option", { value: dashboard.id, text: dashboard.name, selected: dashboard.id === store.model.activeDashboardId }));
  }
  $("btn-dashboard-delete").disabled = store.model.dashboards.length <= 1;
}

function openWidgetConfig(widget) {
  return openWidgetDialog({ store, widget }).then((saved) => {
    if (saved) renderDashboard();
  });
}

function setupTabs() {
  document.querySelectorAll("[data-left-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.leftTab;
      document.querySelectorAll("[data-left-tab]").forEach((item) => {
        item.classList.toggle("is-active", item === button);
        item.setAttribute("aria-selected", String(item === button));
      });
      for (const name of ["charts", "data", "templates"]) {
        const pane = $(`pane-${name}`);
        if (pane) pane.hidden = name !== tab;
      }
    });
  });
  document.querySelectorAll("[data-right-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.rightTab;
      document.querySelectorAll("[data-right-tab]").forEach((item) => {
        item.classList.toggle("is-active", item === button);
        item.setAttribute("aria-selected", String(item === button));
      });
      $("pane-chart-config").hidden = tab !== "chart";
      $("pane-table-config").hidden = tab !== "table";
      if (tab === "chart") configPanel.render();
      else tablePanel.render();
    });
  });
}

function setupSplitters() {
  const main = $("studio-main");
  const bind = (splitterId, cssVar, min, max, invert) => {
    const splitter = $(splitterId);
    if (!splitter) return;
    splitter.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const computed = parseFloat(getComputedStyle(main).getPropertyValue(cssVar)) || (invert ? 300 : 250);
      const onMove = (moveEvent) => {
        const delta = (moveEvent.clientX - startX) * (invert ? -1 : 1);
        main.style.setProperty(cssVar, `${Math.max(min, Math.min(max, computed + delta))}px`);
        if (chartView.chart) resizeChart(chartView.chart);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        splitter.classList.remove("is-dragging");
        if (currentView === "dashboard") renderDashboard();
      };
      splitter.classList.add("is-dragging");
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  };
  bind("splitter-sidebar", "--sidebar-width", 190, 420, false);
  bind("splitter-inspector", "--inspector-width", 240, 480, true);
}

function applyPanelVisibility() {
  const main = $("studio-main");
  if (!main) return;
  const width = window.innerWidth;
  const narrow = width <= 900;
  const auto = width <= 1180 ? { sidebar: false, inspector: false } : { sidebar: true, inspector: true };
  const classes = { sidebar: "hide-sidebar", inspector: "hide-inspector" };
  for (const key of Object.keys(classes)) {
    const visible = panelPrefs[key] === null ? auto[key] : panelPrefs[key];
    main.classList.toggle(classes[key], !visible);
    main.classList.toggle(`mobile-show-${key}`, narrow && visible);
  }
  updateToolbar();
}

function setupToolbar() {
  $("btn-projects").addEventListener("click", () => openProjectsDialog({ projects, store, onFit: () => updateAll() }).then(() => updateAll()));
  $("btn-import").addEventListener("click", () => openImportDialog({ store }));
  $("btn-export").addEventListener("click", () =>
    openExportDialog({
      store,
      getChart: () => chartView.chart,
      getThemeKey: themeKey,
      getChartSize: () => ({ width: chartView.host?.clientWidth || 900, height: chartView.host?.clientHeight || 560 })
    })
  );
  $("btn-undo").addEventListener("click", () => store.undo());
  $("btn-redo").addEventListener("click", () => store.redo());
  for (const view of VIEWS) $(`btn-view-${view}`).addEventListener("click", () => setView(view));
  $("btn-stats").addEventListener("click", run(() => openStatsDialog({ store })));
  $("btn-help").addEventListener("click", () => openHelpDialog());
  $("btn-toggle-sidebar").addEventListener("click", () => {
    panelPrefs.sidebar = $("studio-main").classList.contains("hide-sidebar");
    applyPanelVisibility();
    setTimeout(() => {
      if (chartView.chart) resizeChart(chartView.chart);
      if (currentView === "dashboard") renderDashboard();
    }, 20);
  });
  $("btn-toggle-inspector").addEventListener("click", () => {
    panelPrefs.inspector = $("studio-main").classList.contains("hide-inspector");
    applyPanelVisibility();
    setTimeout(() => {
      if (chartView.chart) resizeChart(chartView.chart);
      if (currentView === "dashboard") renderDashboard();
    }, 20);
  });
  $("table-search").addEventListener("input", (event) => dataTable.setSearch(event.target.value || ""));
  $("btn-add-row").addEventListener("click", () => {
    const table = store.table();
    if (!table) return;
    const index = store.addRow(table.id);
    dataTable.setSelection(index, 0);
    dataTable.scrollToBottom();
  });
  $("btn-delete-row").addEventListener(
    "click",
    run(async () => {
      const rows = dataTable.getSelectedRowIndexes();
      if (!rows.length) {
        notify(t("table.selectRowFirst"), { kind: "warning", timeout: 2200 });
        return;
      }
      store.deleteRows(store.table().id, rows);
    })
  );
  $("btn-add-column").addEventListener(
    "click",
    run(async () => {
      const name = await promptDialog({ title: t("table.addColumn"), label: t("dialog.projects.nameLabel"), value: "" });
      if (!name) return;
      store.addColumn(store.table().id, name, "text");
    })
  );
  $("btn-delete-column").addEventListener(
    "click",
    run(async () => {
      const selection = dataTable.getSelection();
      if (!selection?.columnId) {
        notify(t("table.selectCellFirst"), { kind: "warning", timeout: 2200 });
        return;
      }
      store.deleteColumn(store.table().id, selection.columnId);
    })
  );
  $("btn-clear-sort").addEventListener("click", () => {
    dataTable.clearSort();
    tablePanel.render();
  });
}

function setupDashboardToolbar() {
  $("dashboard-select").addEventListener("change", (event) => store.setActiveDashboard(event.target.value));
  $("btn-dashboard-new").addEventListener("click", () => {
    store.addDashboard();
    updateDashboardToolbar();
    renderDashboard();
  });
  $("btn-dashboard-duplicate").addEventListener("click", () => {
    store.duplicateDashboard(store.model.activeDashboardId);
    updateDashboardToolbar();
    renderDashboard();
  });
  $("btn-dashboard-delete").addEventListener(
    "click",
    run(async () => {
      if (store.model.dashboards.length <= 1) return;
      const dashboard = store.dashboard();
      const ok = await confirmDialog({ title: t("dashboard.delete"), message: t("dashboard.deleteBody", { name: dashboard.name }), confirmLabel: t("common.delete"), danger: true });
      if (!ok) return;
      store.deleteDashboard(dashboard.id);
      updateDashboardToolbar();
      renderDashboard();
    })
  );
  $("add-chart-widget").addEventListener("click", () => {
    const spec = store.chart();
    store.addWidget("chart", { chartId: spec?.id || null });
    renderDashboard();
  });
  $("add-kpi-widget").addEventListener(
    "click",
    run(async () => {
      const table = store.table();
      const numeric = table?.columns.find((column) => ["integer", "decimal", "percentage", "currency"].includes(column.type)) || table?.columns[0];
      const widget = store.addWidget("kpi", { title: t("widget.kpiUntitled"), tableId: table?.id || null, columnId: numeric?.id || null, aggregation: "sum", decimals: 0, compareMode: "none" });
      renderDashboard();
      if (widget) await openWidgetConfig(widget);
    })
  );
  $("add-text-widget").addEventListener("click", () => {
    store.addWidget("text", { text: t("dash.textPlaceholder"), align: "left", size: 16 }, { w: 6, h: 3 });
    renderDashboard();
  });
  $("add-table-widget").addEventListener("click", () => {
    store.addWidget("table", { tableId: store.table()?.id || null });
    renderDashboard();
  });
  $("add-filter-widget").addEventListener(
    "click",
    run(async () => {
      const table = store.table();
      const widget = store.addWidget("filter", { tableId: table?.id || null, colId: table?.columns[0]?.id || null, label: table?.columns[0]?.name || "" }, { w: 3, h: 2 });
      renderDashboard();
      if (widget) await openWidgetConfig(widget);
    })
  );
  $("add-divider-widget").addEventListener("click", () => {
    store.addWidget("divider", {});
    renderDashboard();
  });
}

function wireStore() {
  store.on("restore", ({ source }) => {
    dataTable.refresh();
    renderDataPane();
    renderChartsPane();
    refreshConfigPanels();
    updateDashboardToolbar();
    updateAll();
    if (currentView === "dashboard") renderDashboard();
    if (currentView === "chart") renderChart();
    if (source !== "load") markDirty();
  });
  store.on("change", ({ source }) => handleChange(source));
  store.on("history", () => updateToolbar());
}

function setupKeyboard() {
  document.addEventListener("keydown", (event) => {
    if (event.key === "F1") {
      event.preventDefault();
      run(openHelpDialog)();
      return;
    }
    if (isTypingTarget(event.target)) return;
    if (document.querySelector(".modal-overlay")) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && (event.key === "z" || event.key === "Z")) {
      event.preventDefault();
      if (event.shiftKey) store.redo();
      else store.undo();
    } else if (ctrl && (event.key === "y" || event.key === "Y")) {
      event.preventDefault();
      store.redo();
    } else if (ctrl && (event.key === "s" || event.key === "S")) {
      event.preventDefault();
      projects.saveNow({ force: true }).catch(() => {});
    }
  });
}

async function init() {
  initUi({});
  setUiTranslator(t);
  initI18n();
  initTheme();
  injectIcons(document);
  await initECharts();
  store = new ChartStore();
  dataTable = createDataTable({ container: $("data-table-host"), store });
  dashboardView = createDashboardView({
    container: $("dashboard-host"),
    store,
    onConfigureWidget: (widget) => openWidgetConfig(widget)
  });
  configPanel = createConfigPanel({
    container: $("chart-config-body"),
    store,
    onStructural: () => {
      renderChart();
      renderChartsPane();
      updateAll();
    }
  });
  tablePanel = createTablePanel({ container: $("table-config-body"), store, tableApi: dataTable });
  renderDataPane();
  renderChartsPane();
  renderTemplatesPane();
  setupTabs();
  setupSplitters();
  setupToolbar();
  setupDashboardToolbar();
  setupKeyboard();
  applyPanelVisibility();
  window.addEventListener("resize", () => applyPanelVisibility());

  storage = new ProjectStorage({ dbName: "usad_chart", fallbackKey: "usad_chart" });
  projects = new ProjectService({
    storage,
    studio: "chart",
    format: CHART_FORMAT,
    defaultName: t("chart.untitled"),
    getData: () => store.model,
    setData: (data) => store.loadProject(data, { resetHistory: true, source: "load" }),
    createData: () => createProjectData(t("chart.untitled")),
    onStatus: (state) => {
      saveState = state;
      if ($("status-save")) updateStatusBar();
    },
    autosaveMs: 800
  });
  wireStore();
  onThemeChange(() => {
    if (currentView === "chart") renderChart();
    if (currentView === "dashboard") renderDashboard();
  });
  onLanguageChange(() => {
    renderDataPane();
    renderChartsPane();
    renderTemplatesPane();
    refreshConfigPanels();
    renderChart();
    if (currentView === "dashboard") renderDashboard();
    updateAll();
  });
  await projects.init();
  loading = false;
  dataTable.refresh();
  renderDataPane();
  renderChartsPane();
  refreshConfigPanels();
  updateDashboardToolbar();
  setView("chart");
  updateAll();
  window.usadStudio = { store, projects, storage, table: dataTable, dashboardView, view: () => currentView, chart: () => chartView.chart };
  document.documentElement.dataset.studioReady = "1";
}

init().catch((error) => {
  const message = messageFrom(error);
  notify(message, { kind: "error" });
  const target = $("status-save");
  if (target) target.textContent = message;
});






