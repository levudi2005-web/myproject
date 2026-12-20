// Dashboard builder view: grid of widgets (charts, KPI cards, text, tables,
// filters, dividers) with drag/resize, per-widget actions and live data.

import { el, clear, iconSvg, notify } from "../../_shared/js/ui.js";
import { createChart, applyOption, resizeChart, disposeChart } from "./chart/adapter.js";
import { buildChartOption } from "./chart/options.js";
import { computeKpi } from "./dashboard-data.js";
import { chartById, tableById, columnIndex } from "./model.js";
import { distinctValues } from "./data/transform.js";
import { t, messageFrom } from "./i18n.js";

export function chartTexts() {
  return {
    selectFields: t("chart.placeholder.selectFields"),
    noRows: t("chart.placeholder.noRows"),
    noData: t("chart.placeholder.noData"),
    heatmapFields: t("chart.placeholder.heatmapFields"),
    flowFields: t("chart.placeholder.flowFields"),
    dateHint: t("chart.placeholder.dateHint"),
    candlestickFields: t("chart.placeholder.candlestickFields"),
    ganttFields: t("chart.placeholder.ganttFields"),
    unsupported: t("chart.placeholder.unsupported"),
    root: t("chart.placeholder.root"),
    waterfallUp: t("chart.legend.increase"),
    waterfallDown: t("chart.legend.decrease"),
    noChart: t("chart.placeholder.noChart")
  };
}

export function createDashboardView({ container, store, onConfigureWidget }) {
  const shell = el("div", { class: "dash-shell", dataset: { testid: "dashboard-canvas" } });
  container.appendChild(shell);
  let charts = new Map();
  let chartObservers = [];
  let renderSeq = 0;

  function dispose() {
    for (const chart of charts.values()) disposeChart(chart);
    charts = new Map();
    for (const observer of chartObservers) observer.disconnect();
    chartObservers = [];
    clear(shell);
  }

  function themeKey() {
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  }

  function sparklineSvg(values, width = 120, height = 30) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("class", "kpi-sparkline");
    svg.setAttribute("aria-hidden", "true");
    if (!values || values.length < 2) return svg;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const points = values.map((value, index) => {
      const x = (index / (values.length - 1)) * (width - 4) + 2;
      const y = height - 3 - (max === min ? 0.5 : (value - min) / (max - min)) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const poly = document.createElementNS(ns, "polyline");
    poly.setAttribute("points", points.join(" "));
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke", "#2877f5");
    poly.setAttribute("stroke-width", "2");
    poly.setAttribute("stroke-linecap", "round");
    poly.setAttribute("stroke-linejoin", "round");
    svg.appendChild(poly);
    return svg;
  }

  function widgetActions(widget) {
    const button = (icon, titleKey, onClick, extraClass = "", testid = "") =>
      el(
        "button",
        {
          type: "button",
          class: `dash-widget-btn ${extraClass}`.trim(),
          title: t(titleKey),
          "aria-label": t(titleKey),
          dataset: testid ? { testid } : {},
          on: {
            click: (event) => {
              event.stopPropagation();
              try {
                onClick();
              } catch (error) {
                notify(messageFrom(error), { kind: "error" });
              }
            }
          }
        },
        iconSvg(icon, 13)
      );
    return [
      button("inspector", "dash.configureWidget", () => onConfigureWidget?.(widget), "", "widget-configure"),
      button("duplicate", "dash.duplicateWidget", () => store.duplicateWidget(widget.id), "", "widget-duplicate"),
      button(widget.locked ? "lock" : "unlock", widget.locked ? "dash.unlockWidget" : "dash.lockWidget", () => store.updateWidget(widget.id, "history.property", (target) => { target.locked = !target.locked; })),
      button(widget.hidden ? "eye" : "eyeOff", widget.hidden ? "dash.showWidget" : "dash.hideWidget", () => store.updateWidget(widget.id, "history.property", (target) => { target.hidden = !target.hidden; })),
      button("trash", "dash.deleteWidget", () => store.removeWidget(widget.id), "is-danger", "widget-delete")
    ];
  }

  function buildChartContent(widget, model, dashboard) {
    const spec = chartById(model, widget.config.chartId);
    const host = el("div", { class: "dash-chart-host", dataset: { testid: "dash-chart" } });
    if (!spec) {
      host.appendChild(el("p", { class: "inspector-empty", text: t("dash.noChart") }));
      return { host, option: null };
    }
    const table = tableById(model, spec.tableId);
    const option = buildChartOption(table, spec, { theme: themeKey(), extraFilters: dashboard.filters || [], text: chartTexts() });
    return { host, option };
  }

  function buildKpiContent(widget, model, dashboard) {
    const data = computeKpi(widget.config, model, dashboard.filters || []);
    const wrap = el("div", { class: "dash-kpi" });
    wrap.appendChild(el("span", { class: "dash-kpi-title", text: data.title || t("dash.kpiUntitled") }));
    const valueRow = el("div", { class: "dash-kpi-value-row" }, [
      el("strong", { class: "dash-kpi-value", text: data.display, dataset: { testid: "kpi-value" } })
    ]);
    if (data.delta !== null) {
      valueRow.appendChild(
        el("span", {
          class: `dash-kpi-delta ${data.delta >= 0 ? "is-up" : "is-down"}`,
          text: `${data.delta >= 0 ? "▲" : "▼"} ${Math.abs(data.delta).toFixed(1)}%`
        })
      );
    }
    wrap.appendChild(valueRow);
    if (data.description) wrap.appendChild(el("span", { class: "dash-kpi-desc", text: data.description }));
    if (data.spark.length > 1) wrap.appendChild(sparklineSvg(data.spark));
    return wrap;
  }

  function buildTextContent(widget) {
    const config = widget.config || {};
    return el("div", {
      class: "dash-text",
      text: config.text || t("dash.textPlaceholder"),
      style: { textAlign: config.align || "left", fontSize: `${Math.max(10, Math.min(72, Number(config.size) || 16))}px` }
    });
  }

  function buildTableContent(widget, model, dashboard) {
    const table = tableById(model, widget.config.tableId) || model.tables[0];
    const wrap = el("div", { class: "dash-table-wrap" });
    if (!table) {
      wrap.appendChild(el("p", { class: "inspector-empty", text: t("chart.placeholder.noData") }));
      return wrap;
    }
    const filters = dashboard.filters || [];
    const rows = filters.length
      ? table.rows.filter((row) =>
          filters.every((filter) => {
            const index = columnIndex(table, filter.colId);
            return index < 0 || String(row[index] ?? "").toLowerCase() === String(filter.value ?? "").toLowerCase();
          })
        )
      : table.rows;
    const tableEl = el("table", { class: "dash-table" });
    const thead = el("thead");
    const headRow = el("tr");
    for (const column of table.columns.slice(0, 8)) headRow.appendChild(el("th", { text: column.name }));
    thead.appendChild(headRow);
    tableEl.appendChild(thead);
    const tbody = el("tbody");
    const visible = rows.slice(0, 40);
    for (const row of visible) {
      const tr = el("tr");
      table.columns.slice(0, 8).forEach((column) => {
        const index = columnIndex(table, column.id);
        const value = row[index];
        tr.appendChild(el("td", { text: value === null || value === undefined ? "" : String(value) }));
      });
      tbody.appendChild(tr);
    }
    tableEl.appendChild(tbody);
    wrap.appendChild(tableEl);
    if (rows.length > visible.length) wrap.appendChild(el("p", { class: "dash-more", text: t("dash.moreRows", { count: rows.length - visible.length }) }));
    return wrap;
  }

  function buildFilterContent(widget, model, dashboard) {
    const config = widget.config || {};
    const table = tableById(model, config.tableId) || model.tables[0];
    const wrap = el("div", { class: "dash-filter" });
    wrap.appendChild(el("span", { class: "dash-filter-label", text: config.label || t("dash.filterLabel") }));
    const select = el("select", { class: "select-input select-small", dataset: { testid: "dash-filter-select" } });
    select.appendChild(el("option", { value: "__all__", text: t("dash.filterAll") }));
    const current = (dashboard.filters || []).find((item) => item.colId === config.colId);
    const index = table && config.colId ? columnIndex(table, config.colId) : -1;
    if (index >= 0) {
      for (const value of distinctValues(table, config.colId, 200)) {
        select.appendChild(el("option", { value: String(value), text: String(value), selected: Boolean(current && String(current.value) === String(value)) }));
      }
    }
    select.addEventListener("change", () => {
      const value = select.value;
      store.updateDashboard(
        "history.property",
        (dash) => {
          dash.filters = (dash.filters || []).filter((item) => item.colId !== config.colId);
          if (value !== "__all__") dash.filters.push({ colId: config.colId, value });
        },
        { mergeKey: `dash-filter-${config.colId}` }
      );
    });
    wrap.appendChild(select);
    return wrap;
  }

  function startDrag(widget, node) {
    return (event) => {
      if (event.target.closest("button, select, input, textarea, a")) return;
      if (widget.locked || event.button !== 0) return;
      event.preventDefault();
      const rowH = Math.max(32, Number(store.dashboard()?.settings?.rowHeight) || 46);
      const unit = (shell.clientWidth || 1) / 12;
      const shellRect = shell.getBoundingClientRect();
      const nodeRect = node.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      let nextX = widget.x;
      let nextY = widget.y;
      let moved = false;
      const onMove = (moveEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (!moved) return;
        nextX = Math.max(0, Math.min(12 - widget.w, Math.round((nodeRect.left - shellRect.left + dx) / unit)));
        nextY = Math.max(0, Math.round((nodeRect.top - shellRect.top + dy) / rowH));
        node.style.left = `${(nextX / 12) * 100}%`;
        node.style.top = `${nextY * rowH}px`;
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        node.classList.remove("is-dragging");
        if (moved && (nextX !== widget.x || nextY !== widget.y)) {
          store.updateWidget(widget.id, "history.move", (target) => {
            target.x = nextX;
            target.y = nextY;
          });
        }
      };
      node.classList.add("is-dragging");
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };
  }

  function startResize(widget, node) {
    return (event) => {
      if (event.button !== 0 || widget.locked) return;
      event.preventDefault();
      event.stopPropagation();
      const rowH = Math.max(32, Number(store.dashboard()?.settings?.rowHeight) || 46);
      const unit = (shell.clientWidth || 1) / 12;
      const startX = event.clientX;
      const startY = event.clientY;
      let nextW = widget.w;
      let nextH = widget.h;
      let moved = false;
      const onMove = (moveEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (!moved) return;
        nextW = Math.max(1, Math.min(12 - widget.x, Math.round((widget.w * unit + dx) / unit)));
        nextH = Math.max(1, Math.min(40, Math.round((widget.h * rowH + dy) / rowH)));
        node.style.width = `${(nextW / 12) * 100}%`;
        node.style.height = `${nextH * rowH}px`;
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        if (moved && (nextW !== widget.w || nextH !== widget.h)) {
          store.updateWidget(widget.id, "history.resize", (target) => {
            target.w = nextW;
            target.h = nextH;
          });
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };
  }

  function render() {
    const token = ++renderSeq;
    const dashboard = store.dashboard();
    const model = store.model;
    dispose();
    if (!dashboard) return;
    const rowH = Math.max(32, Number(dashboard.settings?.rowHeight) || 46);
    const widgets = (dashboard.widgets || []).filter((widget) => !widget.hidden);
    const maxY = widgets.reduce((max, widget) => Math.max(max, widget.y + widget.h), 6);
    shell.style.height = `${Math.max(340, 20 + maxY * rowH)}px`;
    const pending = [];
    const sorted = [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const widget of sorted) {
      const node = el("article", {
        class: `dash-widget${widget.locked ? " is-locked" : ""}`,
        dataset: { widgetId: widget.id, widgetType: widget.type, testid: "dash-widget" },
        style: { left: `${(widget.x / 12) * 100}%`, top: `${widget.y * rowH}px`, width: `${(widget.w / 12) * 100}%`, height: `${widget.h * rowH}px` }
      });
      if (widget.type === "divider") {
        node.appendChild(el("div", { class: "dash-divider" }));
        shell.appendChild(node);
        continue;
      }
      const card = el("div", { class: "dash-card" });
      const head = el("header", { class: "dash-widget-head" }, [
        el("span", { class: "dash-drag-grip", text: "⋮⋮", title: t("dash.dragHint") }),
        el("span", { class: "dash-widget-type", text: t(`dash.type.${widget.type}`) }),
        el("span", { class: "dash-widget-actions" }, widgetActions(widget))
      ]);
      head.addEventListener("pointerdown", startDrag(widget, node));
      card.appendChild(head);
      const body = el("div", { class: "dash-widget-body" });
      if (widget.type === "chart") {
        const content = buildChartContent(widget, model, dashboard);
        if (content.option) pending.push({ widget, host: content.host, option: content.option });
        body.appendChild(content.host);
      } else if (widget.type === "kpi") {
        body.appendChild(buildKpiContent(widget, model, dashboard));
      } else if (widget.type === "text") {
        body.appendChild(buildTextContent(widget));
      } else if (widget.type === "table") {
        body.appendChild(buildTableContent(widget, model, dashboard));
      } else if (widget.type === "filter") {
        body.appendChild(buildFilterContent(widget, model, dashboard));
      }
      card.appendChild(body);
      if (!widget.locked) {
        const handle = el("span", { class: "dash-resize-handle", title: t("dash.resizeHint"), dataset: { testid: "widget-resize" } });
        handle.addEventListener("pointerdown", startResize(widget, node));
        card.appendChild(handle);
      }
      node.appendChild(card);
      shell.appendChild(node);
    }
    for (const item of pending) {
      const chart = createChart(item.host);
      applyOption(chart, item.option);
      charts.set(item.widget.id, chart);
      if (typeof ResizeObserver === "function") {
        const observer = new ResizeObserver(() => resizeChart(chart));
        observer.observe(item.host);
        chartObservers.push(observer);
      }
    }
    if (token !== renderSeq) return;
  }

  return { render, dispose, shell };
}



