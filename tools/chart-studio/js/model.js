// Chart Studio project model: tables, chart specs, dashboards and sanitisation.

import { uid, clamp } from "../../_shared/js/util.js";

export const CHART_FORMAT = "usad.chart/v1";
export const COLUMN_TYPES = ["text", "integer", "decimal", "boolean", "date", "datetime", "category", "geo", "percentage", "currency"];
export const NUMERIC_TYPES = new Set(["integer", "decimal", "percentage", "currency"]);
export const DATE_TYPES = new Set(["date", "datetime"]);
export const AGGREGATIONS = ["none", "sum", "avg", "count", "min", "max", "median", "distinct"];
export const FILTER_OPS = ["eq", "ne", "gt", "gte", "lt", "lte", "contains", "startsWith", "isEmpty", "notEmpty"];
export const WIDGET_TYPES = ["chart", "kpi", "text", "table", "divider", "filter"];

export const MAX_TABLES = 20;
export const MAX_COLUMNS = 60;
export const MAX_ROWS = 20000;
export const MAX_CHARTS = 40;
export const MAX_WIDGETS = 80;

export function createColumn(name = "Column", type = "text", id = null) {
  return {
    id: id || uid("col"),
    name: String(name || "Column").slice(0, 120),
    type: COLUMN_TYPES.includes(type) ? type : "text"
  };
}

export function createTable(name = "Table 1", columns = null, rows = null, id = null) {
  const cols = columns && columns.length ? columns : [createColumn("Category", "category"), createColumn("Value", "decimal")];
  return {
    id: id || uid("tbl"),
    name: String(name || "Table").slice(0, 120),
    columns: cols,
    rows: rows || []
  };
}

export function defaultTable() {
  const columns = [
    createColumn("Month", "category"),
    createColumn("Sales", "decimal"),
    createColumn("Profit", "decimal")
  ];
  const rows = [
    ["Jan", 128, 32],
    ["Feb", 165, 41],
    ["Mar", 152, 38],
    ["Apr", 198, 52],
    ["May", 224, 61],
    ["Jun", 246, 68]
  ];
  return createTable("Sales", columns, rows);
}

export function createChartSpec(overrides = {}) {
  const base = {
    id: uid("chart"),
    title: "",
    subtitle: "",
    type: "bar",
    tableId: null,
    mapping: { x: null, y: [], series: null, size: null },
    aggregation: "none",
    filters: [],
    options: {
      palette: "usad",
      customColors: [],
      legend: { show: true, position: "bottom" },
      tooltip: { show: true },
      titleAlign: "left",
      background: "#ffffff",
      transparentBackground: false,
      border: false,
      xAxis: { name: "", min: null, max: null, interval: null, rotate: 0, hide: false, grid: false },
      yAxis: { name: "", min: null, max: null, interval: null, rotate: 0, hide: false, grid: true },
      series: { smooth: false, stack: false, opacity: 1, lineWidth: 2, symbol: "circle", symbolSize: 6, label: false }
    }
  };
  return {
    ...base,
    ...overrides,
    mapping: { ...base.mapping, ...(overrides.mapping || {}) },
    options: {
      ...base.options,
      ...(overrides.options || {}),
      legend: { ...base.options.legend, ...(overrides.options?.legend || {}) },
      tooltip: { ...base.options.tooltip, ...(overrides.options?.tooltip || {}) },
      xAxis: { ...base.options.xAxis, ...(overrides.options?.xAxis || {}) },
      yAxis: { ...base.options.yAxis, ...(overrides.options?.yAxis || {}) },
      series: { ...base.options.series, ...(overrides.options?.series || {}) }
    }
  };
}

export function createWidget(type, overrides = {}) {
  const base = { id: uid("wid"), type, x: 0, y: 0, w: 6, h: 5, locked: false, hidden: false, config: {} };
  return { ...base, ...overrides, config: { ...base.config, ...(overrides.config || {}) } };
}

export function createDashboard(name = "Dashboard 1", overrides = {}) {
  return {
    id: uid("dash"),
    name,
    widgets: [],
    filters: [],
    settings: { cols: 12, rowHeight: 46 },
    ...overrides
  };
}

export function createProjectData(name = "") {
  const table = defaultTable();
  const chart = createChartSpec({
    title: "Sales by month",
    type: "bar",
    tableId: table.id,
    mapping: { x: table.columns[0].id, y: [{ col: table.columns[1].id, kind: "bar", axis: "left" }], series: null, size: null }
  });
  const dashboard = createDashboard("Overview", {
    widgets: [createWidget("chart", { chartId: chart.id, x: 0, y: 0, w: 8, h: 7, config: { chartId: chart.id } })]
  });
  return {
    format: CHART_FORMAT,
    meta: { name: String(name || "").slice(0, 120) },
    tables: [table],
    activeTableId: table.id,
    charts: [chart],
    activeChartId: chart.id,
    dashboards: [dashboard],
    activeDashboardId: dashboard.id
  };
}

export function activeTable(project) {
  return (project.tables || []).find((table) => table.id === project.activeTableId) || project.tables?.[0] || null;
}

export function activeChart(project) {
  return (project.charts || []).find((chart) => chart.id === project.activeChartId) || project.charts?.[0] || null;
}

export function activeDashboard(project) {
  return (project.dashboards || []).find((dash) => dash.id === project.activeDashboardId) || project.dashboards?.[0] || null;
}

export function tableById(project, id) {
  return (project.tables || []).find((table) => table.id === id) || null;
}

export function chartById(project, id) {
  return (project.charts || []).find((chart) => chart.id === id) || null;
}

export function columnIndex(table, columnId) {
  if (!table) return -1;
  return table.columns.findIndex((column) => column.id === columnId);
}

export function columnById(table, columnId) {
  if (!table) return null;
  return table.columns.find((column) => column.id === columnId) || null;
}

function cleanText(value, max = 200) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .slice(0, max);
}

function cleanId(value, prefix) {
  return typeof value === "string" && /^[\w-]{1,64}$/.test(value) ? value : uid(prefix);
}

function finiteOrNull(value, min = -1e12, max = 1e12) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return clamp(num, min, max);
}

function sanitizeCell(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = cleanText(value, 2000);
  return text === "" ? null : text;
}

function coerceSanitizedCell(value, type) {
  if (value === null) return null;
  if (NUMERIC_TYPES.has(type)) {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const cleaned = String(value).trim().replace(/[$€£¥₫,\s]/g, "").replace(/%$/, "");
    const num = Number(cleaned);
    if (!Number.isFinite(num)) return null;
    return type === "integer" ? Math.round(num) : num;
  }
  if (type === "boolean") {
    if (typeof value === "boolean") return value;
    const lower = String(value).trim().toLowerCase();
    if (["true", "1", "yes", "y", "có", "co"].includes(lower)) return true;
    if (["false", "0", "no", "n", "không", "khong"].includes(lower)) return false;
    return null;
  }
  if (DATE_TYPES.has(type)) {
    const parsed = Date.parse(String(value));
    if (!Number.isFinite(parsed)) return null;
    const iso = new Date(parsed).toISOString();
    return type === "date" ? iso.slice(0, 10) : iso.slice(0, 19);
  }
  return typeof value === "boolean" ? String(value) : value;
}

function sanitizeColumn(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = cleanText(raw.name, 120).trim() || "Column";
  return {
    id: cleanId(raw.id, "col"),
    name,
    type: COLUMN_TYPES.includes(raw.type) ? raw.type : "text"
  };
}

export function sanitizeTable(raw, fallbackName = "Table") {
  if (!raw || typeof raw !== "object") return createTable(fallbackName);
  let columns = Array.isArray(raw.columns) ? raw.columns.slice(0, MAX_COLUMNS) : [];
  const seen = new Set();
  columns = columns
    .map(sanitizeColumn)
    .filter((column) => {
      if (!column) return false;
      if (seen.has(column.id)) column.id = uid("col");
      seen.add(column.id);
      return true;
    });
  if (!columns.length) columns = [createColumn("Category", "category"), createColumn("Value", "decimal")];
  const width = columns.length;
  const maxRows = Math.max(0, Math.min(MAX_ROWS, Math.floor(400000 / Math.max(1, width))));
  const rows = [];
  for (const rawRow of Array.isArray(raw.rows) ? raw.rows.slice(0, maxRows) : []) {
    if (!Array.isArray(rawRow)) continue;
    const row = new Array(width);
    for (let i = 0; i < width; i += 1) row[i] = coerceSanitizedCell(sanitizeCell(rawRow[i]), columns[i].type);
    rows.push(row);
  }
  return {
    id: cleanId(raw.id, "tbl"),
    name: cleanText(raw.name, 120).trim() || fallbackName,
    columns,
    rows
  };
}

function sanitizeAxis(rawAxis) {
  const axis = rawAxis && typeof rawAxis === "object" ? rawAxis : {};
  return {
    name: cleanText(axis.name, 80),
    min: finiteOrNull(axis.min),
    max: finiteOrNull(axis.max),
    interval: finiteOrNull(axis.interval, 0, 1e9),
    rotate: clamp(Number(axis.rotate) || 0, -90, 90),
    hide: Boolean(axis.hide),
    grid: Boolean(axis.grid)
  };
}

function sanitizeChartOptions(raw) {
  const options = raw && typeof raw === "object" ? raw : {};
  const legend = options.legend && typeof options.legend === "object" ? options.legend : {};
  const tooltip = options.tooltip && typeof options.tooltip === "object" ? options.tooltip : {};
  const series = options.series && typeof options.series === "object" ? options.series : {};
  const colors = Array.isArray(options.customColors)
    ? options.customColors.slice(0, 16).filter((c) => typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c))
    : [];
  return {
    palette: typeof options.palette === "string" && /^[\w-]{1,32}$/.test(options.palette) ? options.palette : "usad",
    customColors: colors,
    legend: {
      show: legend.show === undefined ? true : Boolean(legend.show),
      position: ["top", "bottom", "left", "right"].includes(legend.position) ? legend.position : "bottom"
    },
    tooltip: { show: tooltip.show === undefined ? true : Boolean(tooltip.show) },
    titleAlign: ["left", "center", "right"].includes(options.titleAlign) ? options.titleAlign : "left",
    background: typeof options.background === "string" && /^#[0-9a-fA-F]{3,8}$/.test(options.background) ? options.background : "#ffffff",
    transparentBackground: Boolean(options.transparentBackground),
    border: Boolean(options.border),
    xAxis: { ...sanitizeAxis(options.xAxis), grid: Boolean(options.xAxis?.grid) },
    yAxis: { ...sanitizeAxis(options.yAxis), grid: options.yAxis?.grid === undefined ? true : Boolean(options.yAxis.grid) },
    series: {
      smooth: Boolean(series.smooth),
      stack: Boolean(series.stack),
      opacity: clamp(Number(series.opacity) || 1, 0.1, 1),
      lineWidth: clamp(Number(series.lineWidth) || 2, 0.5, 20),
      symbol: ["circle", "rect", "roundRect", "triangle", "diamond", "pin", "arrow", "none"].includes(series.symbol) ? series.symbol : "circle",
      symbolSize: clamp(Number(series.symbolSize) || 6, 2, 40),
      label: Boolean(series.label)
    }
  };
}

export function sanitizeChart(raw, tables = []) {
  const defaults = createChartSpec();
  if (!raw || typeof raw !== "object") return defaults;
  const table = tables.find((item) => item.id === raw.tableId) || null;
  const hasColumn = (columnId) => Boolean(table && columnId && table.columns.some((column) => column.id === columnId));
  const mapping = raw.mapping && typeof raw.mapping === "object" ? raw.mapping : {};
  const yList = Array.isArray(mapping.y) ? mapping.y.slice(0, 12) : [];
  const filters = Array.isArray(raw.filters)
    ? raw.filters
        .slice(0, 20)
        .filter((filter) => filter && typeof filter === "object" && hasColumn(filter.col))
        .map((filter) => ({
          col: filter.col,
          op: FILTER_OPS.includes(filter.op) ? filter.op : "eq",
          value: cleanText(filter.value, 200)
        }))
    : [];
  return {
    id: cleanId(raw.id, "chart"),
    title: cleanText(raw.title, 200),
    subtitle: cleanText(raw.subtitle, 300),
    type: typeof raw.type === "string" && /^[a-z][a-z0-9]{1,30}$/.test(raw.type) ? raw.type : "bar",
    tableId: table ? table.id : null,
    mapping: {
      x: hasColumn(mapping.x) ? mapping.x : null,
      y: yList
        .filter((entry) => entry && typeof entry === "object" && hasColumn(entry.col))
        .map((entry) => ({
          col: entry.col,
          kind: ["bar", "line", "area", "scatter"].includes(entry.kind) ? entry.kind : "bar",
          axis: entry.axis === "right" ? "right" : "left"
        })),
      series: hasColumn(mapping.series) ? mapping.series : null,
      size: hasColumn(mapping.size) ? mapping.size : null
    },
    aggregation: AGGREGATIONS.includes(raw.aggregation) ? raw.aggregation : "none",
    filters,
    options: sanitizeChartOptions(raw.options)
  };
}

function sanitizeWidgetConfig(type, raw, tables) {
  const cfg = raw && typeof raw === "object" ? raw : {};
  if (type === "chart") return { chartId: typeof cfg.chartId === "string" ? cfg.chartId : null };
  if (type === "kpi") {
    const table = tables.find((item) => item.id === cfg.tableId) || null;
    const hasCol = (id) => Boolean(table && id && table.columns.some((column) => column.id === id));
    return {
      title: cleanText(cfg.title, 120),
      description: cleanText(cfg.description, 240),
      tableId: table ? table.id : null,
      columnId: hasCol(cfg.columnId) ? cfg.columnId : null,
      aggregation: ["sum", "avg", "count", "min", "max", "median", "distinct"].includes(cfg.aggregation) ? cfg.aggregation : "sum",
      prefix: cleanText(cfg.prefix, 20),
      suffix: cleanText(cfg.suffix, 20),
      decimals: clamp(Math.trunc(Number(cfg.decimals) || 0), 0, 6),
      percentage: Boolean(cfg.percentage),
      compareMode: cfg.compareMode === "target" ? "target" : "none",
      target: finiteOrNull(cfg.target),
      trend: Boolean(cfg.trend),
      sparkCategoryCol: hasCol(cfg.sparkCategoryCol) ? cfg.sparkCategoryCol : null,
      sparkValueCol: hasCol(cfg.sparkValueCol) ? cfg.sparkValueCol : null
    };
  }
  if (type === "text") {
    return {
      text: cleanText(cfg.text, 2000),
      align: ["left", "center", "right"].includes(cfg.align) ? cfg.align : "left",
      size: clamp(Number(cfg.size) || 16, 10, 72)
    };
  }
  if (type === "table") {
    const table = tables.find((item) => item.id === cfg.tableId);
    return { tableId: table ? table.id : null };
  }
  if (type === "filter") {
    const table = tables.find((item) => item.id === cfg.tableId);
    const hasCol = (id) => Boolean(table && id && table.columns.some((column) => column.id === id));
    return {
      tableId: table ? table.id : null,
      colId: hasCol(cfg.colId) ? cfg.colId : null,
      label: cleanText(cfg.label, 80)
    };
  }
  return {};
}

function sanitizeWidget(raw, tables) {
  if (!raw || typeof raw !== "object") return null;
  const type = WIDGET_TYPES.includes(raw.type) ? raw.type : null;
  if (!type) return null;
  return {
    id: cleanId(raw.id, "wid"),
    type,
    x: clamp(Math.trunc(Number(raw.x) || 0), 0, 11),
    y: clamp(Math.trunc(Number(raw.y) || 0), 0, 400),
    w: clamp(Math.trunc(Number(raw.w) || 4), 1, 12),
    h: clamp(Math.trunc(Number(raw.h) || 4), 1, 60),
    locked: Boolean(raw.locked),
    hidden: Boolean(raw.hidden),
    config: sanitizeWidgetConfig(type, raw.config, tables)
  };
}

function sanitizeDashboard(raw, tables, index) {
  if (!raw || typeof raw !== "object") return createDashboard(`Dashboard ${index + 1}`);
  const widgets = [];
  for (const item of Array.isArray(raw.widgets) ? raw.widgets.slice(0, MAX_WIDGETS) : []) {
    const widget = sanitizeWidget(item, tables);
    if (widget) widgets.push(widget);
  }
  const filters = Array.isArray(raw.filters)
    ? raw.filters
        .slice(0, 30)
        .filter((filter) => filter && typeof filter === "object" && typeof filter.colId === "string")
        .map((filter) => ({ colId: filter.colId, value: cleanText(filter.value, 200) }))
    : [];
  return {
    id: cleanId(raw.id, "dash"),
    name: cleanText(raw.name, 120).trim() || `Dashboard ${index + 1}`,
    widgets,
    filters,
    settings: { cols: 12, rowHeight: clamp(Number(raw.settings?.rowHeight) || 46, 32, 80) }
  };
}

export function sanitizeProject(input, { name = "" } = {}) {
  const fresh = createProjectData(name);
  const source = input && typeof input === "object" ? input.project || input.data || input : null;
  if (!source || typeof source !== "object") return fresh;
  const project = fresh;
  project.meta.name = cleanText(source.meta?.name || source.name || name || "", 120);

  const tables = [];
  for (const rawTable of Array.isArray(source.tables) ? source.tables.slice(0, MAX_TABLES) : []) {
    const table = sanitizeTable(rawTable, `Table ${tables.length + 1}`);
    if (tables.some((item) => item.id === table.id)) table.id = uid("tbl");
    tables.push(table);
  }
  project.tables = tables.length ? tables : fresh.tables;
  project.activeTableId = project.tables.some((table) => table.id === source.activeTableId)
    ? source.activeTableId
    : project.tables[0].id;

  const charts = [];
  for (const rawChart of Array.isArray(source.charts) ? source.charts.slice(0, MAX_CHARTS) : []) {
    const chart = sanitizeChart(rawChart, project.tables);
    if (charts.some((item) => item.id === chart.id)) chart.id = uid("chart");
    charts.push(chart);
  }
  project.charts = charts.length ? charts : fresh.charts;
  project.activeChartId = project.charts.some((chart) => chart.id === source.activeChartId)
    ? source.activeChartId
    : project.charts[0].id;

  const dashboards = [];
  for (const [index, rawDashboard] of (Array.isArray(source.dashboards) ? source.dashboards.slice(0, 12) : []).entries()) {
    const dashboard = sanitizeDashboard(rawDashboard, project.tables, index);
    if (dashboards.some((item) => item.id === dashboard.id)) dashboard.id = uid("dash");
    dashboards.push(dashboard);
  }
  project.dashboards = dashboards.length ? dashboards : fresh.dashboards;
  project.activeDashboardId = project.dashboards.some((dashboard) => dashboard.id === source.activeDashboardId)
    ? source.activeDashboardId
    : project.dashboards[0].id;
  return project;
}



