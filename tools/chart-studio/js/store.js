// Chart Studio store: project model + snapshot history. UI-agnostic.

import { HistoryManager } from "../../_shared/js/history.js";
import { clone, uid } from "../../_shared/js/util.js";
import {
  createProjectData,
  sanitizeProject,
  createColumn,
  createChartSpec,
  createWidget,
  createDashboard,
  activeTable,
  activeChart,
  activeDashboard,
  tableById,
  chartById,
  columnIndex
} from "./model.js";
import { coerceValue } from "./data/transform.js";

export class ChartStore {
  constructor() {
    this.model = createProjectData();
    this.listeners = new Map();
    this.history = new HistoryManager({ limit: 40 });
    this.history.onChange(() => this.emit("history"));
    this.history.reset(this.model, "history.initial");
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  emit(event, payload = null) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch {
        /* listeners must never break the store */
      }
    }
  }

  loadProject(input, { resetHistory = true, source = "load" } = {}) {
    this.model = sanitizeProject(input);
    if (resetHistory) this.history.reset(this.model, "history.initial");
    else this.history.record({ labelKey: "history.import", before: createProjectData(), after: this.model });
    this.emit("restore", { source });
    this.emit("history");
  }

  commit(labelKey, mutator, { mergeKey = null, source = "edit" } = {}) {
    const before = clone(this.model);
    const next = clone(this.model);
    mutator(next);
    this.model = next;
    this.history.record({ labelKey, before, after: this.model, mergeKey });
    this.emit("change", { source, labelKey });
    this.emit("history");
  }

  undo() {
    const entry = this.history.undo();
    if (!entry) return false;
    this.model = entry.state;
    this.emit("restore", { source: "history" });
    return true;
  }

  redo() {
    const entry = this.history.redo();
    if (!entry) return false;
    this.model = entry.state;
    this.emit("restore", { source: "history" });
    return true;
  }

  table() {
    return activeTable(this.model);
  }

  chart() {
    return activeChart(this.model);
  }

  dashboard() {
    return activeDashboard(this.model);
  }

  mutateTable(tableId, labelKey, mutator, options = {}) {
    this.commit(
      labelKey,
      (model) => {
        const table = tableById(model, tableId || model.activeTableId);
        if (table) mutator(table, model);
      },
      options
    );
  }

  setActiveTable(id) {
    this.model = { ...this.model, activeTableId: id };
    this.emit("change", { source: "view" });
  }

  addTable(table, { activate = true } = {}) {
    const record = { ...table, id: table.id || uid("tbl") };
    this.commit(
      "history.data",
      (model) => {
        model.tables.push(record);
        if (activate) model.activeTableId = record.id;
      },
      { source: "data" }
    );
    return record;
  }

  renameTable(tableId, name) {
    this.mutateTable(tableId, "history.rename", (table) => {
      table.name = String(name || "").trim().slice(0, 120) || table.name;
    }, { mergeKey: `table-name-${tableId}` });
  }

  deleteTable(tableId) {
    this.commit("history.data", (model) => {
      if (model.tables.length <= 1) return;
      model.tables = model.tables.filter((table) => table.id !== tableId);
      if (model.activeTableId === tableId) model.activeTableId = model.tables[0].id;
      for (const chart of model.charts) if (chart.tableId === tableId) chart.tableId = null;
    }, { source: "data" });
  }

  replaceTable(newTable, { tableId = null, addAsNew = false, name = null } = {}) {
    this.commit(
      "history.data",
      (model) => {
        if (addAsNew || !tableId) {
          const record = { ...newTable, id: newTable.id || uid("tbl"), name: (name || newTable.name || "Table").slice(0, 120) };
          model.tables.push(record);
          model.activeTableId = record.id;
        } else {
          const index = model.tables.findIndex((table) => table.id === tableId);
          if (index >= 0) {
            model.tables[index] = { ...newTable, id: tableId, name: name || newTable.name || model.tables[index].name };
          }
        }
      },
      { source: "data" }
    );
  }

  setCell(tableId, rowIndex, colIndex, value, { mergeKey = null } = {}) {
    this.mutateTable(tableId, "history.data", (table) => {
      if (!table.rows[rowIndex]) return;
      table.rows[rowIndex][colIndex] = value === "" ? null : value;
    }, { mergeKey: mergeKey || `cell-${tableId}-${rowIndex}-${colIndex}` });
  }

  addRow(tableId, values = null) {
    let index = -1;
    this.mutateTable(tableId, "history.data", (table) => {
      table.rows.push(values ? values.slice(0, table.columns.length) : new Array(table.columns.length).fill(null));
      index = table.rows.length - 1;
    }, { source: "data" });
    return index;
  }

  deleteRows(tableId, rowIndexes) {
    const remove = new Set((rowIndexes || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0));
    if (!remove.size) return;
    this.mutateTable(tableId, "history.data", (table) => {
      table.rows = table.rows.filter((_, index) => !remove.has(index));
    }, { source: "data" });
  }

  addColumn(tableId, name, type = "text") {
    const column = createColumn(name, type);
    this.mutateTable(tableId, "history.data", (table) => {
      table.columns.push(column);
      for (const row of table.rows) row.push(null);
    }, { source: "data" });
    return column;
  }

  duplicateColumn(tableId, columnId) {
    this.mutateTable(tableId, "history.data", (table) => {
      const index = columnIndex(table, columnId);
      if (index < 0) return;
      const source = table.columns[index];
      const copy = createColumn(`${source.name} copy`, source.type);
      table.columns.splice(index + 1, 0, copy);
      for (const row of table.rows) row.splice(index + 1, 0, row[index] ?? null);
    }, { source: "data" });
  }

  renameColumn(tableId, columnId, name) {
    this.mutateTable(tableId, "history.rename", (table) => {
      const column = table.columns.find((item) => item.id === columnId);
      if (column) column.name = String(name || "").trim().slice(0, 120) || column.name;
    }, { mergeKey: `col-name-${columnId}` });
  }

  setColumnType(tableId, columnId, type) {
    this.mutateTable(tableId, "history.data", (table) => {
      const column = table.columns.find((item) => item.id === columnId);
      if (column) column.type = type;
    }, { source: "data" });
  }

  deleteColumn(tableId, columnId) {
    this.commit(
      "history.data",
      (model) => {
        const table = tableById(model, tableId);
        if (!table || table.columns.length <= 1) return;
        const index = columnIndex(table, columnId);
        if (index < 0) return;
        table.columns.splice(index, 1);
        for (const row of table.rows) row.splice(index, 1);
        for (const chart of model.charts) {
          if (chart.tableId !== tableId) continue;
          if (chart.mapping.x === columnId) chart.mapping.x = null;
          if (chart.mapping.series === columnId) chart.mapping.series = null;
          if (chart.mapping.size === columnId) chart.mapping.size = null;
          chart.mapping.y = chart.mapping.y.filter((entry) => entry.col !== columnId);
          chart.filters = chart.filters.filter((filter) => filter.col !== columnId);
        }
        for (const dashboard of model.dashboards) {
          dashboard.filters = dashboard.filters.filter((filter) => filter.colId !== columnId);
          for (const widget of dashboard.widgets) {
            const config = widget.config || {};
            if (config.columnId === columnId) config.columnId = null;
            if (config.colId === columnId) config.colId = null;
          }
        }
      },
      { source: "data" }
    );
  }

  pasteMatrix(tableId, startRow, startCol, matrix) {
    if (!Array.isArray(matrix) || !matrix.length) return;
    this.mutateTable(
      tableId,
      "history.paste",
      (table) => {
        matrix.slice(0, 500).forEach((values, r) => {
          const rowIndex = startRow + r;
          while (table.rows.length <= rowIndex) table.rows.push(new Array(table.columns.length).fill(null));
          values.slice(0, table.columns.length).forEach((raw, c) => {
            const colIndex = startCol + c;
            if (colIndex >= table.columns.length) return;
            const text = raw === null || raw === undefined ? "" : String(raw);
            table.rows[rowIndex][colIndex] = text === "" ? null : coerceValue(text, table.columns[colIndex].type);
          });
        });
      },
      { source: "data" }
    );
  }

  // ---- charts -------------------------------------------------------------

  setActiveChart(id) {
    this.model = { ...this.model, activeChartId: id };
    this.emit("change", { source: "view" });
  }

  addChart(overrides = {}) {
    const table = this.table();
    const chart = createChartSpec({
      type: overrides.type || "bar",
      tableId: overrides.tableId || table?.id || null,
      ...overrides
    });
    if (table && !chart.mapping.x && table.columns[0]) chart.mapping.x = table.columns[0].id;
    if (table && !chart.mapping.y.length) {
      const yCol = table.columns.find((column) => column.type !== "category" && column.type !== "text") || table.columns[1] || table.columns[0];
      if (yCol) chart.mapping.y = [{ col: yCol.id, kind: "bar", axis: "left" }];
    }
    this.commit("history.add", (model) => {
      model.charts.push(chart);
      model.activeChartId = chart.id;
    }, { source: "chart" });
    return chart;
  }

  duplicateChart(chartId) {
    let copy = null;
    this.commit("history.duplicate", (model) => {
      const source = model.charts.find((chart) => chart.id === chartId);
      if (!source) return;
      copy = { ...clone(source), id: uid("chart"), title: `${source.title || "Chart"} (copy)` };
      model.charts.push(copy);
      model.activeChartId = copy.id;
    }, { source: "chart" });
    return copy;
  }

  deleteChart(chartId) {
    this.commit("history.data", (model) => {
      if (model.charts.length <= 1) return;
      model.charts = model.charts.filter((chart) => chart.id !== chartId);
      if (model.activeChartId === chartId) model.activeChartId = model.charts[0].id;
      for (const dashboard of model.dashboards) {
        for (const widget of dashboard.widgets) {
          if (widget.type === "chart" && widget.config.chartId === chartId) widget.config.chartId = model.charts[0]?.id || null;
        }
      }
    }, { source: "chart" });
  }

  updateChart(chartId, labelKey, mutator, options = {}) {
    this.commit(
      labelKey,
      (model) => {
        const chart = chartById(model, chartId || model.activeChartId);
        if (chart) mutator(chart, model);
      },
      { source: options.source || "chart", mergeKey: options.mergeKey || null }
    );
  }

  // ---- dashboards ---------------------------------------------------------

  addDashboard(name = "") {
    const dashboard = createDashboard(name || `Dashboard ${this.model.dashboards.length + 1}`);
    this.commit("history.add", (model) => {
      model.dashboards.push(dashboard);
      model.activeDashboardId = dashboard.id;
    }, { source: "dashboard" });
    return dashboard;
  }

  duplicateDashboard(dashboardId) {
    let copy = null;
    this.commit("history.duplicate", (model) => {
      const source = model.dashboards.find((dash) => dash.id === dashboardId);
      if (!source) return;
      copy = clone(source);
      copy.id = uid("dash");
      copy.name = `${source.name} (copy)`;
      copy.widgets = copy.widgets.map((widget) => ({ ...widget, id: uid("wid") }));
      model.dashboards.push(copy);
      model.activeDashboardId = copy.id;
    }, { source: "dashboard" });
    return copy;
  }

  deleteDashboard(dashboardId) {
    this.commit("history.data", (model) => {
      if (model.dashboards.length <= 1) return;
      model.dashboards = model.dashboards.filter((dash) => dash.id !== dashboardId);
      if (model.activeDashboardId === dashboardId) model.activeDashboardId = model.dashboards[0].id;
    }, { source: "dashboard" });
  }

  setActiveDashboard(id) {
    this.model = { ...this.model, activeDashboardId: id };
    this.emit("change", { source: "view" });
  }

  updateDashboard(labelKey, mutator, options = {}) {
    this.commit(
      labelKey,
      (model) => {
        const dashboard = model.dashboards.find((dash) => dash.id === model.activeDashboardId) || model.dashboards[0];
        if (dashboard) mutator(dashboard, model);
      },
      { source: options.source || "dashboard", mergeKey: options.mergeKey || null }
    );
  }

  addWidget(type, config = {}, overrides = {}) {
    let widget = null;
    this.updateDashboard("history.add", (dashboard) => {
      const y = dashboard.widgets.reduce((max, item) => Math.max(max, item.y + item.h), 0);
      const base = { x: 0, y, w: type === "kpi" ? 3 : type === "divider" ? 12 : 6, h: type === "divider" ? 1 : type === "kpi" ? 4 : 6, ...overrides };
      widget = createWidget(type, { ...base, config });
      dashboard.widgets.push(widget);
    });
    return widget;
  }

  updateWidget(widgetId, labelKey, mutator, options = {}) {
    this.updateDashboard(labelKey, (dashboard) => {
      const widget = dashboard.widgets.find((item) => item.id === widgetId);
      if (widget) mutator(widget, dashboard);
    }, options);
  }

  removeWidget(widgetId) {
    this.updateDashboard("history.delete", (dashboard) => {
      dashboard.widgets = dashboard.widgets.filter((widget) => widget.id !== widgetId);
    });
  }

  duplicateWidget(widgetId) {
    this.updateDashboard("history.duplicate", (dashboard) => {
      const source = dashboard.widgets.find((widget) => widget.id === widgetId);
      if (!source) return;
      dashboard.widgets.push({ ...clone(source), id: uid("wid"), y: source.y + 1 });
    });
  }
}
