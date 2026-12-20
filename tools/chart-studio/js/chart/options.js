// Chart type registry and ECharts option builder for Chart Studio.
// Pure functions: table + chart spec -> ECharts option object.

import { aggregateValues, histogram, linearRegression, quartiles, correlation } from "../data/stats.js";
import { matchesFilter } from "../data/transform.js";
import { columnIndex, NUMERIC_TYPES } from "../model.js";

export const PALETTES = {
  usad: ["#2877f5", "#12c99c", "#ffc142", "#ae91f6", "#5b9bff", "#0f766e", "#e11d48", "#64748b"],
  ocean: ["#0f766e", "#0d9488", "#14b8a6", "#2dd4bf", "#0ea5e9", "#38bdf8", "#0284c7", "#155e75"],
  pastel: ["#7cc4ff", "#ffb3c6", "#ffd6a5", "#caffbf", "#9bf6ff", "#bdb2ff", "#ffc6ff", "#fdffb6"],
  nature: ["#166534", "#15803d", "#22c55e", "#84cc16", "#ca8a04", "#d97706", "#65a30d", "#0f766e"],
  warm: ["#9a3412", "#c2410c", "#ea580c", "#f97316", "#fbbf24", "#f59e0b", "#e11d48", "#facc15"],
  mono: ["#0f172a", "#1e293b", "#334155", "#475569", "#64748b", "#94a3b8", "#cbd5e1", "#e2e8f0"],
  contrast: ["#2563eb", "#e11d48", "#16a34a", "#facc15", "#7c3aed", "#f97316", "#0ea5e9", "#000000"],
  sunset: ["#7c2d12", "#c2410c", "#ea580c", "#f97316", "#fb923c", "#fbbf24", "#fde68a", "#fef3c7"],
  forest: ["#14532d", "#166534", "#15803d", "#16a34a", "#22c55e", "#4ade80", "#86efac", "#bbf7d0"],
  corporate: ["#0f172a", "#1e3a8a", "#2563eb", "#3b82f6", "#0d9488", "#14b8a6", "#64748b", "#94a3b8"],
  candy: ["#db2777", "#f472b6", "#a855f7", "#8b5cf6", "#38bdf8", "#2dd4bf", "#facc15", "#fb923c"],
  neon: ["#22d3ee", "#a3e635", "#f472b6", "#c084fc", "#fbbf24", "#fb7185", "#38bdf8", "#4ade80"]
};

export const CHART_TYPES = [
  { id: "bar", family: "cartesian", requires: ["x", "y"] },
  { id: "barH", family: "cartesian", requires: ["x", "y"], horizontal: true },
  { id: "barStacked", family: "cartesian", requires: ["x", "y"], stack: true },
  { id: "line", family: "cartesian", requires: ["x", "y"], kind: "line" },
  { id: "lineSmooth", family: "cartesian", requires: ["x", "y"], kind: "line", smooth: true },
  { id: "area", family: "cartesian", requires: ["x", "y"], kind: "area" },
  { id: "areaStacked", family: "cartesian", requires: ["x", "y"], kind: "area", stack: true },
  { id: "combo", family: "cartesian", requires: ["x", "y"], combo: true },
  { id: "pie", family: "category", requires: ["x", "y"] },
  { id: "doughnut", family: "category", requires: ["x", "y"], doughnut: true },
  { id: "funnel", family: "category", requires: ["x", "y"] },
  { id: "treemap", family: "category", requires: ["x", "y"] },
  { id: "gauge", family: "category", requires: ["y"] },
  { id: "scatter", family: "xy", requires: ["x", "y"], numericX: true },
  { id: "bubble", family: "xy", requires: ["x", "y", "size"], numericX: true },
  { id: "regression", family: "xy", requires: ["x", "y"], numericX: true },
  { id: "histogram", family: "special", requires: ["x"], numericX: true },
  { id: "boxplot", family: "special", requires: ["y"] },
  { id: "heatmap", family: "special", requires: ["x", "y"] },
  { id: "sunburst", family: "special", requires: ["x", "y"] },
  { id: "sankey", family: "flow", requires: ["x", "y"] },
  { id: "graph", family: "flow", requires: ["x", "y"] },
  { id: "tree", family: "special", requires: ["x", "y"] },
  { id: "parallel", family: "special", requires: ["y"] },
  { id: "calendar", family: "special", requires: ["x", "y"] },
  { id: "candlestick", family: "special", requires: ["x", "y"] },
  { id: "waterfall", family: "special", requires: ["x", "y"] },
  { id: "progress", family: "special", requires: ["x", "y"] },
  { id: "bullet", family: "special", requires: ["x", "y"] },
  { id: "correlation", family: "special", requires: [] },
  { id: "gantt", family: "special", requires: ["x", "y"] }
];

export const CHART_TYPE_IDS = CHART_TYPES.map((item) => item.id);

export function chartTypeMeta(id) {
  return CHART_TYPES.find((item) => item.id === id) || CHART_TYPES[0];
}

export function paletteColors(spec) {
  const options = spec?.options || {};
  if (options.palette === "custom" && Array.isArray(options.customColors) && options.customColors.length) return options.customColors;
  return PALETTES[options.palette] || PALETTES.usad;
}

const num = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const parsed = Number(String(value).replace(/[,$%\s]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
};

function columnName(table, columnId) {
  const column = table?.columns.find((item) => item.id === columnId);
  return column ? column.name : "";
}

function filterRows(table, filters) {
  if (!table) return [];
  const active = (filters || [])
    .map((filter) => ({ ...filter, index: columnIndex(table, filter.col) }))
    .filter((filter) => filter.index >= 0);
  if (!active.length) return table.rows;
  return table.rows.filter((row) => active.every((filter) => matchesFilter(row[filter.index], filter.op, filter.value)));
}

function distinctColumn(rows, index) {
  const seen = new Map();
  for (const row of rows) {
    const value = row[index];
    if (value === null || value === undefined || value === "") continue;
    const key = String(value);
    if (!seen.has(key)) seen.set(key, value);
  }
  return [...seen.values()];
}

function aggregate(values, fn, fallback = "sum") {
  return aggregateValues(values, fn && fn !== "none" ? fn : fallback);
}

function placeholderOption(text, colors) {
  return {
    backgroundColor: "transparent",
    graphic: [
      {
        type: "text",
        left: "center",
        top: "middle",
        style: {
          text: String(text || ""),
          fill: colors.muted,
          font: '600 14px "Barlow Semi Condensed", sans-serif',
          textAlign: "center",
          width: 360,
          overflow: "break"
        }
      }
    ],
    xAxis: { show: false },
    yAxis: { show: false },
    series: []
  };
}

function themeColors(theme) {
  return theme === "dark"
    ? { text: "#dfe7f5", muted: "#93a1bf", split: "#2a3448", axis: "#3a4863" }
    : { text: "#101f68", muted: "#596b9e", split: "#e4ebff", axis: "#c9d8f5" };
}

function baseOption(spec, colors) {
  const options = spec.options || {};
  const palette = paletteColors(spec);
  const align = options.titleAlign || "left";
  const titleLeft = align === "center" ? "center" : align === "right" ? "right" : 0;
  const legend = options.legend || {};
  const legendPos = legend.position || "bottom";
  const legendOption = {
    show: legend.show !== false,
    type: "scroll",
    textStyle: { color: colors.text, fontSize: 12 },
    pageTextStyle: { color: colors.text }
  };
  if (legendPos === "top") Object.assign(legendOption, { top: 8, left: "center" });
  else if (legendPos === "left") Object.assign(legendOption, { left: 4, top: "middle", orient: "vertical" });
  else if (legendPos === "right") Object.assign(legendOption, { right: 4, top: "middle", orient: "vertical" });
  else Object.assign(legendOption, { bottom: 6, left: "center" });
  const option = {
    backgroundColor: options.transparentBackground ? "transparent" : options.background || "#ffffff",
    color: palette,
    animationDuration: 450,
    // Unquoted family names keep ECharts' SVG renderer XML-valid (it emits
    // font-family inside a double-quoted style attribute).
    textStyle: { fontFamily: "Barlow Semi Condensed, Segoe UI, sans-serif", color: colors.text },
    title: {
      text: spec.title || "",
      subtext: spec.subtitle || "",
      left: titleLeft,
      top: 8,
      textStyle: { color: colors.text, fontSize: 16, fontWeight: 700 },
      subtextStyle: { color: colors.muted, fontSize: 12 }
    },
    legend: legendOption,
    tooltip: options.tooltip?.show === false ? { show: false } : { show: true, confine: true }
  };
  return { option, legendPos, hasTitle: Boolean(spec.title || spec.subtitle) };
}

function gridOption(spec, legendPos, hasTitle, hasRightAxis = false) {
  return {
    left: legendPos === "left" ? 88 : 56,
    right: legendPos === "right" ? 88 : hasRightAxis ? 58 : 28,
    top: hasTitle ? 62 : 26,
    bottom: legendPos === "bottom" ? 44 : 26,
    containLabel: true
  };
}

function valueAxis(axis, colors, extra = {}) {
  const settings = axis || {};
  return {
    type: "value",
    name: settings.name || "",
    nameTextStyle: { color: colors.muted, fontSize: 11 },
    min: settings.min ?? null,
    max: settings.max ?? null,
    interval: settings.interval ?? null,
    show: !settings.hide,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: colors.muted, fontSize: 11 },
    splitLine: { show: settings.grid !== false, lineStyle: { color: colors.split } },
    ...extra
  };
}

function categoryAxis(axis, colors, data, extra = {}) {
  const settings = axis || {};
  return {
    type: "category",
    data,
    name: settings.name || "",
    nameTextStyle: { color: colors.muted, fontSize: 11 },
    show: !settings.hide,
    axisLine: { lineStyle: { color: colors.axis } },
    axisTick: { show: false },
    axisLabel: { color: colors.muted, fontSize: 11, rotate: Number(settings.rotate) || 0, hideOverlap: true },
    splitLine: { show: Boolean(settings.grid), lineStyle: { color: colors.split } },
    ...extra
  };
}

function resolveKind(meta, entry) {
  if (meta.combo) return ["line", "area", "scatter"].includes(entry.kind) ? entry.kind : "bar";
  return meta.kind || "bar";
}

function buildCartesian(ctx) {
  const { table, spec, rows, colors, option, legendPos, hasTitle, meta, text } = ctx;
  const mapping = spec.mapping || {};
  if (!mapping.x || !Array.isArray(mapping.y) || !mapping.y.length) {
    return placeholderOption(text.selectFields || "Select X and Y fields", colors);
  }
  const xIndex = columnIndex(table, mapping.x);
  if (xIndex < 0) return placeholderOption(text.selectFields || "Select X and Y fields", colors);
  const aggFn = spec.aggregation || "none";
  const sIndex = mapping.series ? columnIndex(table, mapping.series) : -1;
  const horizontal = Boolean(meta.horizontal);
  const stack = Boolean(meta.stack || spec.options.series?.stack);
  const seriesOptions = spec.options.series || {};
  const wantsAgg = aggFn !== "none" || sIndex >= 0;
  const categories = wantsAgg ? distinctColumn(rows, xIndex) : rows.map((row) => row[xIndex] ?? "");
  const yEntries = mapping.y;
  const rightAxis = yEntries.some((entry) => entry.axis === "right");
  const list = [];
  if (sIndex >= 0) {
    const groups = distinctColumn(rows, sIndex);
    yEntries.forEach((entry) => {
      const yIndex = columnIndex(table, entry.col);
      groups.forEach((groupValue) => {
        const data = categories.map((cat) => {
          const values = rows
            .filter((row) => String(row[xIndex]) === String(cat) && String(row[sIndex]) === String(groupValue))
            .map((row) => row[yIndex]);
          if (!values.length) return null;
          return yIndex < 0 ? values.length : aggregate(values, aggFn, "sum");
        });
        list.push({
          name: yEntries.length > 1 ? `${groupValue} · ${columnName(table, entry.col)}` : String(groupValue),
          type: resolveKind(meta, entry),
          data,
          axis: entry.axis
        });
      });
    });
  } else {
    yEntries.forEach((entry) => {
      const yIndex = columnIndex(table, entry.col);
      let data;
      if (!wantsAgg) {
        data = rows.map((row) => num(row[yIndex]));
      } else {
        data = categories.map((cat) => {
          const values = rows.filter((row) => String(row[xIndex]) === String(cat)).map((row) => row[yIndex]);
          if (!values.length) return null;
          return yIndex < 0 ? values.length : aggregate(values, aggFn, "sum");
        });
      }
      list.push({ name: columnName(table, entry.col) || "Value", type: resolveKind(meta, entry), data, axis: entry.axis });
    });
  }
  const echartsSeries = list.map((item) => {
    const kind = item.type;
    const echartsType = kind === "line" || kind === "area" ? "line" : kind === "scatter" ? "scatter" : "bar";
    const base = {
      name: item.name,
      type: echartsType,
      yAxisIndex: item.axis === "right" ? 1 : 0,
      data: item.data
    };
    if (echartsType === "line") {
      base.smooth = Boolean(meta.smooth || seriesOptions.smooth || kind === "area" && seriesOptions.smooth);
      base.symbol = seriesOptions.symbol || "circle";
      base.symbolSize = seriesOptions.symbolSize || 6;
      base.lineStyle = { width: seriesOptions.lineWidth || 2 };
      base.connectNulls = false;
      if (kind === "area") base.areaStyle = { opacity: 0.22 * (seriesOptions.opacity ?? 1) };
      if (stack) base.stack = "total";
    } else if (echartsType === "scatter") {
      base.symbolSize = seriesOptions.symbolSize || 8;
      base.itemStyle = { opacity: seriesOptions.opacity ?? 0.85 };
    } else {
      base.itemStyle = { opacity: seriesOptions.opacity ?? 1, borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] };
      if (stack) base.stack = "total";
      if (horizontal) base.barMaxWidth = 46;
    }
    if (seriesOptions.label) base.label = { show: true, position: horizontal ? "right" : "top", fontSize: 11, color: colors.text };
    return base;
  });
  const catAxis = categoryAxis(spec.options.xAxis, colors, categories);
  const leftAxis = valueAxis(spec.options.yAxis, colors);
  if (horizontal) {
    option.xAxis = leftAxis;
    option.yAxis = catAxis;
  } else {
    option.xAxis = catAxis;
    option.yAxis = rightAxis
      ? [leftAxis, valueAxis({ ...spec.options.yAxis, name: spec.options.yAxis?.name || "", grid: false }, colors)]
      : leftAxis;
  }
  option.grid = gridOption(spec, legendPos, hasTitle, rightAxis);
  option.tooltip = { ...option.tooltip, trigger: "axis", axisPointer: { type: horizontal ? "shadow" : "line" } };
  option.series = echartsSeries;
  return option;
}

function buildChartOption(table, spec, { theme = "light", extraFilters = [], text = {} } = {}) {
  const colors = themeColors(theme);
  if (!spec) return placeholderOption(text.noChart || "No chart selected", colors);
  if (!table) return placeholderOption(text.noData || "No data table", colors);
  const rows = filterRows(table, [...(spec.filters || []), ...(extraFilters || [])]);
  if (!rows.length) return placeholderOption(text.noRows || "No rows match the current filters", colors);
  const meta = chartTypeMeta(spec.type);
  const { option, legendPos, hasTitle } = baseOption(spec, colors);
  const ctx = { table, spec, rows, colors, option, legendPos, hasTitle, theme, text, meta };
  switch (meta.family) {
    case "cartesian":
      return buildCartesian(ctx);
    case "category":
      return buildCategory(ctx);
    case "xy":
      return buildXY(ctx);
    case "flow":
      return buildFlow(ctx);
    default:
      return buildSpecial(ctx);
  }
}

function categoryPairs(ctx, { fallbackAgg = "sum" } = {}) {
  const { table, spec, rows } = ctx;
  const mapping = spec.mapping || {};
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  const yIndex = mapping.y?.[0] ? columnIndex(table, mapping.y[0].col) : -1;
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : fallbackAgg;
  if (xIndex < 0 && yIndex < 0) return null;
  if (xIndex < 0) {
    const value = yIndex < 0 ? rows.length : aggregate(rows.map((row) => row[yIndex]), aggFn, fallbackAgg);
    return { pairs: [{ name: columnName(table, mapping.y?.[0]?.col) || "Total", value: num(value) ?? 0 }] };
  }
  const cats = distinctColumn(rows, xIndex);
  const pairs = cats.map((cat) => {
    const matching = rows.filter((row) => String(row[xIndex]) === String(cat));
    const value = yIndex < 0 ? matching.length : aggregate(matching.map((row) => row[yIndex]), aggFn, fallbackAgg);
    return { name: String(cat), value: num(value) ?? 0 };
  });
  return { pairs };
}

function buildCategory(ctx) {
  const { spec, colors, option, meta, text } = ctx;
  const data = categoryPairs(ctx);
  if (!data) return placeholderOption(text.selectFields || "Select fields", colors);
  if (spec.type === "gauge") {
    const value = num(data.pairs[0]?.value) ?? 0;
    const max = Math.max(100, Math.ceil(Math.abs(value) * 1.25));
    option.series = [
      {
        type: "gauge",
        progress: { show: true, width: 16 },
        axisLine: { lineStyle: { width: 16 } },
        axisLabel: { color: colors.muted },
        detail: { formatter: "{value}", color: colors.text, fontSize: 24 },
        data: [{ value, name: data.pairs[0]?.name || "" }],
        max
      }
    ];
    option.tooltip = { ...option.tooltip, trigger: "item" };
    return option;
  }
  if (spec.type === "funnel") {
    option.series = [
      {
        type: "funnel",
        left: "10%",
        right: "10%",
        top: ctx.hasTitle ? 64 : 28,
        bottom: 32,
        sort: "descending",
        label: { show: true, color: colors.text },
        data: data.pairs
      }
    ];
    option.tooltip = { ...option.tooltip, trigger: "item" };
    return option;
  }
  if (spec.type === "treemap") {
    option.series = [
      {
        type: "treemap",
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        label: { show: true, formatter: "{b}\n{c}", color: "#fff" },
        data: data.pairs
      }
    ];
    option.tooltip = { ...option.tooltip, trigger: "item" };
    return option;
  }
  const doughnut = Boolean(meta.doughnut);
  option.series = [
    {
      type: "pie",
      radius: doughnut ? ["42%", "68%"] : ["0%", "66%"],
      center: ["50%", "54%"],
      avoidLabelOverlap: true,
      itemStyle: { borderRadius: 4, borderColor: option.backgroundColor === "transparent" ? "#ffffff" : option.backgroundColor, borderWidth: 1 },
      label: { show: true, color: colors.text, fontSize: 11, formatter: "{b}: {d}%" },
      labelLine: { length: 8, length2: 8 },
      emphasis: { scale: true, scaleSize: 4 },
      data: data.pairs
    }
  ];
  option.tooltip = { ...option.tooltip, trigger: "item" };
  return option;
}

function scatterSeries(points, hasSize, name, seriesOptions) {
  const data = points.map((point) => (hasSize ? [point.x, point.y, point.size ?? 8] : [point.x, point.y]));
  const base = { name, type: "scatter", data, itemStyle: { opacity: seriesOptions.opacity ?? 0.82 } };
  base.symbolSize = hasSize ? (value) => Math.max(8, Math.min(60, Math.sqrt(Math.abs(value[2] ?? 1)) * 4)) : seriesOptions.symbolSize || 10;
  return base;
}

function buildXY(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  if (!mapping.x || !mapping.y?.length) return placeholderOption(text.selectFields || "Select X and Y fields", colors);
  const xIndex = columnIndex(table, mapping.x);
  const yIndex = columnIndex(table, mapping.y[0].col);
  if (xIndex < 0 || yIndex < 0) return placeholderOption(text.selectFields || "Select X and Y fields", colors);
  const sizeIndex = mapping.size ? columnIndex(table, mapping.size) : -1;
  const sIndex = mapping.series ? columnIndex(table, mapping.series) : -1;
  const seriesOptions = spec.options.series || {};
  const points = rows
    .map((row) => ({
      x: num(row[xIndex]),
      y: num(row[yIndex]),
      size: sizeIndex >= 0 ? num(row[sizeIndex]) : null,
      group: sIndex >= 0 ? String(row[sIndex]) : null
    }))
    .filter((point) => point.x !== null && point.y !== null);
  if (!points.length) return placeholderOption(text.noRows || "No numeric rows", colors);
  const hasSize = Boolean(mapping.size) && sizeIndex >= 0;
  const echartsSeries = [];
  if (sIndex >= 0) {
    for (const group of [...new Set(points.map((point) => point.group))]) {
      const subset = points.filter((point) => point.group === group);
      echartsSeries.push(scatterSeries(subset, hasSize, `${columnName(table, mapping.y[0].col)} · ${group}`, seriesOptions));
    }
  } else {
    echartsSeries.push(scatterSeries(points, hasSize, columnName(table, mapping.y[0].col), seriesOptions));
  }
  if (spec.type === "regression") {
    const reg = linearRegression(points.map((point) => point.x), points.map((point) => point.y));
    if (reg) {
      const xs = points.map((point) => point.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      echartsSeries.push({
        name: `y = ${reg.slope.toFixed(3)}x + ${reg.intercept.toFixed(2)} (R²=${reg.r2.toFixed(3)})`,
        type: "line",
        data: [
          [minX, reg.predict(minX)],
          [maxX, reg.predict(maxX)]
        ],
        symbol: "none",
        lineStyle: { width: 2, type: "dashed" },
        z: 5
      });
    }
  }
  option.xAxis = valueAxis({ ...spec.options.xAxis, name: spec.options.xAxis?.name || columnName(table, mapping.x) }, colors, { nameLocation: "middle", nameGap: 26 });
  option.yAxis = valueAxis({ ...spec.options.yAxis, name: spec.options.yAxis?.name || columnName(table, mapping.y[0].col) }, colors, { nameLocation: "middle", nameGap: 40 });
  option.grid = gridOption(spec, ctx.legendPos, ctx.hasTitle);
  option.tooltip = { ...option.tooltip, trigger: "item" };
  option.series = echartsSeries;
  return option;
}

function flowLinks(ctx) {
  const { table, spec, rows } = ctx;
  const mapping = spec.mapping || {};
  if (!mapping.x || !mapping.series || !mapping.y?.length) return null;
  const sourceIndex = columnIndex(table, mapping.x);
  const targetIndex = columnIndex(table, mapping.series);
  const valueIndex = columnIndex(table, mapping.y[0].col);
  if (sourceIndex < 0 || targetIndex < 0) return null;
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const map = new Map();
  for (const row of rows) {
    const source = String(row[sourceIndex] ?? "").trim();
    const target = String(row[targetIndex] ?? "").trim();
    if (!source || !target || source === target) continue;
    const key = `${source}\u0001${target}`;
    if (!map.has(key)) map.set(key, { source, target, values: [] });
    map.get(key).values.push(valueIndex >= 0 ? row[valueIndex] : 1);
  }
  const links = [...map.values()].map((item) => ({ source: item.source, target: item.target, value: Math.max(0, num(aggregate(item.values, aggFn, "sum")) ?? 0) })).slice(0, 500);
  const nodes = [...new Set(links.flatMap((link) => [link.source, link.target]))].map((name) => ({ name }));
  return { nodes, links };
}

function buildFlow(ctx) {
  const { table, spec, colors, option, text, meta } = ctx;
  const flow = flowLinks(ctx);
  if (!flow || !flow.links.length) {
    return placeholderOption(text.flowFields || "Select source (X), target (Series) and value (Y) fields", colors);
  }
  if (spec.type === "sankey") {
    option.series = [
      {
        type: "sankey",
        data: flow.nodes,
        links: flow.links,
        emphasis: { focus: "adjacency" },
        label: { color: colors.text, fontSize: 11 },
        lineStyle: { curveness: 0.5, opacity: 0.4 }
      }
    ];
  } else {
    const names = flow.nodes.map((node) => node.name);
    option.series = [
      {
        type: "graph",
        layout: "force",
        roam: true,
        draggable: true,
        force: { repulsion: 240, edgeLength: [70, 160] },
        label: { show: true, position: "right", color: colors.text, fontSize: 11 },
        lineStyle: { opacity: 0.45, curveness: 0.15 },
        edgeSymbol: ["none", "arrow"],
        edgeSymbolSize: [0, 7],
        data: flow.nodes.map((node) => ({ name: node.name, symbolSize: 20 + Math.min(40, names.length ? 30 : 0) })),
        links: flow.links
      }
    ];
  }
  option.tooltip = { ...option.tooltip, trigger: "item" };
  return option;
}

function binLabel(value) {
  return String(Math.round(value * 100) / 100);
}

function buildHistogram(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const xIndex = spec.mapping?.x ? columnIndex(table, spec.mapping.x) : -1;
  if (xIndex < 0) return placeholderOption(text.selectFields || "Select a numeric X field", colors);
  const values = rows.map((row) => row[xIndex]).filter((value) => value !== null && value !== undefined && value !== "");
  const result = histogram(values, 12);
  if (!result.bins.length) return placeholderOption(text.noRows || "No numeric rows", colors);
  option.xAxis = categoryAxis(spec.options.xAxis, colors, result.bins.map((bin) => `${binLabel(bin.from)}–${binLabel(bin.to)}`));
  option.yAxis = valueAxis({ ...spec.options.yAxis, name: spec.options.yAxis?.name || "Count" }, colors);
  option.grid = gridOption(spec, ctx.legendPos, ctx.hasTitle);
  option.tooltip = { ...option.tooltip, trigger: "axis", axisPointer: { type: "shadow" } };
  option.series = [
    {
      type: "bar",
      name: columnName(table, spec.mapping.x),
      data: result.bins.map((bin) => bin.count),
      barCategoryGap: "8%",
      itemStyle: { borderRadius: [4, 4, 0, 0] }
    }
  ];
  return option;
}

function buildBoxplot(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const yIndex = spec.mapping?.y?.[0] ? columnIndex(table, spec.mapping.y[0].col) : -1;
  if (yIndex < 0) return placeholderOption(text.selectFields || "Select a numeric Y field", colors);
  const xIndex = spec.mapping?.x ? columnIndex(table, spec.mapping.x) : -1;
  let groups;
  if (xIndex >= 0) {
    groups = distinctColumn(rows, xIndex).map((cat) => ({
      name: String(cat),
      values: rows.filter((row) => String(row[xIndex]) === String(cat)).map((row) => num(row[yIndex])).filter((v) => v !== null)
    }));
  } else {
    groups = [{ name: columnName(table, spec.mapping.y[0].col), values: rows.map((row) => num(row[yIndex])).filter((v) => v !== null) }];
  }
  groups = groups.filter((group) => group.values.length);
  if (!groups.length) return placeholderOption(text.noRows || "No numeric rows", colors);
  const data = groups.map((group) => {
    const q = quartiles(group.values);
    const sorted = [...group.values].sort((a, b) => a - b);
    return [sorted[0], q.q1 ?? sorted[0], q.q2 ?? sorted[0], q.q3 ?? sorted[0], sorted[sorted.length - 1]];
  });
  option.xAxis = categoryAxis(spec.options.xAxis, colors, groups.map((group) => group.name));
  option.yAxis = valueAxis(spec.options.yAxis, colors);
  option.grid = gridOption(spec, ctx.legendPos, ctx.hasTitle);
  option.tooltip = { ...option.tooltip, trigger: "item" };
  option.series = [{ type: "boxplot", name: columnName(table, spec.mapping.y[0].col), data, itemStyle: { borderWidth: 1.5 } }];
  return option;
}

function buildHeatmap(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  if (!mapping.x || !mapping.series) {
    return placeholderOption(text.heatmapFields || "Select X, Series (second category) and Value fields", colors);
  }
  const xIndex = columnIndex(table, mapping.x);
  const yIndex = columnIndex(table, mapping.series);
  const vIndex = mapping.y?.[0] ? columnIndex(table, mapping.y[0].col) : -1;
  if (xIndex < 0 || yIndex < 0) return placeholderOption(text.heatmapFields || "", colors);
  const xs = distinctColumn(rows, xIndex);
  const ys = distinctColumn(rows, yIndex);
  if (!xs.length || !ys.length) return placeholderOption(text.noRows || "No rows", colors);
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const data = [];
  let minV = Infinity;
  let maxV = -Infinity;
  xs.forEach((x, xi) => {
    ys.forEach((y, yi) => {
      const matching = rows.filter((row) => String(row[xIndex]) === String(x) && String(row[yIndex]) === String(y));
      if (!matching.length) return;
      const value = vIndex < 0 ? matching.length : num(aggregate(matching.map((row) => row[vIndex]), aggFn, "sum"));
      if (value === null) return;
      data.push([xi, yi, value]);
      minV = Math.min(minV, value);
      maxV = Math.max(maxV, value);
    });
  });
  if (!data.length) return placeholderOption(text.noRows || "No rows", colors);
  option.xAxis = categoryAxis(spec.options.xAxis, colors, xs.map(String), { splitArea: { show: true } });
  option.yAxis = categoryAxis({ ...spec.options.yAxis, rotate: 0 }, colors, ys.map(String), { inverse: true, splitArea: { show: true } });
  option.grid = { ...gridOption(spec, ctx.legendPos, ctx.hasTitle), right: 78, bottom: ctx.legendPos === "bottom" ? 58 : 36 };
  option.visualMap = { min: minV, max: maxV, calculable: true, orient: "vertical", right: 8, top: "middle", textStyle: { color: colors.muted } };
  option.tooltip = { ...option.tooltip, trigger: "item" };
  option.series = [
    {
      type: "heatmap",
      data,
      label: { show: data.length <= 120, color: colors.text, fontSize: 10 },
      emphasis: { itemStyle: { shadowBlur: 6, shadowColor: "rgba(0,0,0,.25)" } }
    }
  ];
  return option;
}

function buildSunburst(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  if (xIndex < 0) return placeholderOption(text.selectFields || "Select X and Series fields", colors);
  const sIndex = mapping.series ? columnIndex(table, mapping.series) : -1;
  const vIndex = mapping.y?.[0] ? columnIndex(table, mapping.y[0].col) : -1;
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const groups = new Map();
  for (const row of rows) {
    const x = String(row[xIndex] ?? "").trim();
    if (!x) continue;
    if (!groups.has(x)) groups.set(x, new Map());
    const s = sIndex >= 0 ? String(row[sIndex] ?? "").trim() || "(blank)" : "(all)";
    const map = groups.get(x);
    if (!map.has(s)) map.set(s, []);
    map.get(s).push(vIndex >= 0 ? row[vIndex] : 1);
  }
  const data = [...groups.entries()].map(([name, childrenMap]) => {
    if (sIndex < 0) {
      const values = [...childrenMap.values()].flat();
      return { name, value: Math.max(0, num(aggregate(values, aggFn, "sum")) ?? 0) };
    }
    const children = [...childrenMap.entries()].map(([childName, values]) => ({
      name: childName,
      value: Math.max(0, num(aggregate(values, aggFn, "sum")) ?? 0)
    }));
    return { name, children };
  });
  if (!data.length) return placeholderOption(text.noRows || "No rows", colors);
  option.series = [
    {
      type: "sunburst",
      radius: ["0%", "82%"],
      center: ["50%", "54%"],
      data,
      label: { color: colors.text, fontSize: 11 },
      levels: [{}, { r0: "18%", r: "52%", label: { rotate: "tangential" } }]
    }
  ];
  option.tooltip = { ...option.tooltip, trigger: "item" };
  return option;
}

function buildSpecial(ctx) {
  switch (ctx.spec.type) {
    case "histogram":
      return buildHistogram(ctx);
    case "boxplot":
      return buildBoxplot(ctx);
    case "heatmap":
      return buildHeatmap(ctx);
    case "sunburst":
      return buildSunburst(ctx);
    case "tree":
      return buildTree(ctx);
    case "parallel":
      return buildParallel(ctx);
    case "calendar":
      return buildCalendar(ctx);
    case "candlestick":
      return buildCandlestick(ctx);
    case "waterfall":
      return buildWaterfall(ctx);
    case "progress":
      return buildProgress(ctx);
    case "bullet":
      return buildBullet(ctx);
    case "correlation":
      return buildCorrelation(ctx);
    case "gantt":
      return buildGantt(ctx);
    default:
      return placeholderOption(ctx.text.unsupported || "Chart type not supported", ctx.colors);
  }
}

function buildTree(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  if (xIndex < 0) return placeholderOption(text.selectFields || "Select X (parent) and Series (child)", colors);
  const sIndex = mapping.series ? columnIndex(table, mapping.series) : -1;
  const vIndex = mapping.y?.[0] ? columnIndex(table, mapping.y[0].col) : -1;
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const groups = new Map();
  for (const row of rows) {
    const parent = String(row[xIndex] ?? "").trim() || "(blank)";
    if (!groups.has(parent)) groups.set(parent, new Map());
    const map = groups.get(parent);
    const child = sIndex >= 0 ? String(row[sIndex] ?? "").trim() || "(blank)" : "__self__";
    if (!map.has(child)) map.set(child, []);
    map.get(child).push(vIndex >= 0 ? row[vIndex] : 1);
  }
  const children = [...groups.entries()].map(([parent, map]) => {
    if (sIndex < 0) {
      const values = [...map.values()].flat();
      return { name: parent, value: Math.max(0, num(aggregate(values, aggFn, "sum")) ?? 0) };
    }
    return {
      name: parent,
      children: [...map.entries()].map(([child, values]) => ({ name: child, value: Math.max(0, num(aggregate(values, aggFn, "sum")) ?? 0) }))
    };
  });
  if (!children.length) return placeholderOption(text.noRows || "No rows", colors);
  option.series = [
    {
      type: "tree",
      data: [{ name: text.root || "Root", children }],
      top: "8%",
      left: "8%",
      bottom: "8%",
      right: "18%",
      symbolSize: 9,
      label: { position: "left", verticalAlign: "middle", align: "right", color: colors.text, fontSize: 11 },
      leaves: { label: { position: "right", verticalAlign: "middle", align: "left", color: colors.text, fontSize: 11 } },
      emphasis: { focus: "descendant" },
      expandAndCollapse: true,
      initialTreeDepth: 2
    }
  ];
  option.tooltip = { ...option.tooltip, trigger: "item" };
  return option;
}

function buildParallel(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  let cols = (mapping.y || []).map((entry) => entry.col).filter((id) => columnIndex(table, id) >= 0);
  if (!cols.length) cols = table.columns.filter((column) => NUMERIC_TYPES.has(column.type)).map((column) => column.id);
  if (!cols.length) return placeholderOption(text.selectFields || "Select numeric Y fields", colors);
  const indexes = cols.map((id) => columnIndex(table, id));
  const data = rows
    .slice(0, 400)
    .map((row) => indexes.map((index) => num(row[index])))
    .filter((values) => values.some((value) => value !== null));
  if (!data.length) return placeholderOption(text.noRows || "No numeric rows", colors);
  option.parallelAxis = indexes.map((_, i) => ({
    dim: i,
    name: columnName(table, cols[i]),
    nameTextStyle: { color: colors.muted },
    axisLabel: { color: colors.muted, fontSize: 10 }
  }));
  option.parallel = {
    left: 50,
    right: 50,
    top: ctx.hasTitle ? 64 : 30,
    bottom: 30,
    parallelAxisDefault: { type: "value", axisLine: { lineStyle: { color: colors.axis } }, splitLine: { show: false } }
  };
  option.series = [{ type: "parallel", data, lineStyle: { width: 1.4, opacity: 0.55 }, smooth: Boolean(spec.options.series?.smooth) }];
  option.tooltip = { ...option.tooltip, trigger: "item" };
  return option;
}

function buildCalendar(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const xIndex = spec.mapping?.x ? columnIndex(table, spec.mapping.x) : -1;
  if (xIndex < 0) return placeholderOption(text.dateHint || "Select a date X field", colors);
  const vIndex = spec.mapping?.y?.[0] ? columnIndex(table, spec.mapping.y[0].col) : -1;
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const map = new Map();
  for (const row of rows) {
    const date = String(row[xIndex] ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!map.has(date)) map.set(date, []);
    map.get(date).push(vIndex >= 0 ? row[vIndex] : 1);
  }
  if (!map.size) return placeholderOption(text.dateHint || "X must be a date column (YYYY-MM-DD)", colors);
  const dates = [...map.keys()].sort();
  const range = [dates[0].slice(0, 7), dates[dates.length - 1].slice(0, 7)];
  const data = [...map.entries()].map(([date, values]) => [date, num(aggregate(values, aggFn, "sum")) ?? 0]);
  const maxV = Math.max(...data.map((item) => item[1]));
  option.visualMap = { min: 0, max: maxV || 1, orient: "horizontal", left: "center", bottom: 4, textStyle: { color: colors.muted } };
  option.calendar = {
    range,
    top: ctx.hasTitle ? 74 : 40,
    left: 50,
    right: 30,
    cellSize: ["auto", 18],
    yearLabel: { color: colors.muted },
    dayLabel: { color: colors.muted, fontSize: 10 },
    monthLabel: { color: colors.muted },
    itemStyle: {
      color: colors.split,
      borderWidth: 1,
      borderColor: option.backgroundColor === "transparent" ? "#ffffff" : option.backgroundColor
    },
    splitLine: { show: false }
  };
  option.series = [{ type: "heatmap", coordinateSystem: "calendar", data }];
  option.tooltip = { ...option.tooltip, trigger: "item" };
  return option;
}

function buildCandlestick(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  const yCols = (mapping.y || []).map((entry) => entry.col).filter((id) => columnIndex(table, id) >= 0);
  if (yCols.length < 4) return placeholderOption(text.candlestickFields || "Requires 4 Y fields: open, high, low, close", colors);
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  const indexes = yCols.slice(0, 4).map((id) => columnIndex(table, id));
  const categories = [];
  const values = [];
  rows.forEach((row, index) => {
    const open = num(row[indexes[0]]);
    const high = num(row[indexes[1]]);
    const low = num(row[indexes[2]]);
    const close = num(row[indexes[3]]);
    if ([open, high, low, close].some((value) => value === null)) return;
    categories.push(xIndex >= 0 ? String(row[xIndex] ?? index + 1) : String(index + 1));
    values.push([open, close, low, high]);
  });
  if (!values.length) return placeholderOption(text.noRows || "No rows", colors);
  option.xAxis = categoryAxis(spec.options.xAxis, colors, categories);
  option.yAxis = valueAxis(spec.options.yAxis, colors, { scale: true });
  option.grid = gridOption(spec, ctx.legendPos, ctx.hasTitle);
  option.tooltip = { ...option.tooltip, trigger: "axis", axisPointer: { type: "cross" } };
  option.series = [
    {
      type: "candlestick",
      name: text.candlestickName || "OHLC",
      data: values,
      itemStyle: { color: "#16a34a", color0: "#e11d48", borderColor: "#16a34a", borderColor0: "#e11d48" }
    }
  ];
  return option;
}

function buildWaterfall(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  const yIndex = mapping.y?.[0] ? columnIndex(table, mapping.y[0].col) : -1;
  if (xIndex < 0 || yIndex < 0) return placeholderOption(text.selectFields || "Select X and Y fields", colors);
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const categories = distinctColumn(rows, xIndex);
  if (!categories.length) return placeholderOption(text.noRows || "No rows", colors);
  const values = categories.map((cat) => {
    const matching = rows.filter((row) => String(row[xIndex]) === String(cat));
    return num(aggregate(matching.map((row) => row[yIndex]), aggFn, "sum")) ?? 0;
  });
  let cumulative = 0;
  const base = [];
  const up = [];
  const down = [];
  for (const value of values) {
    if (value >= 0) {
      base.push(cumulative);
      up.push(value);
      down.push(null);
      cumulative += value;
    } else {
      cumulative += value;
      base.push(cumulative);
      up.push(null);
      down.push(-value);
    }
  }
  option.xAxis = categoryAxis(spec.options.xAxis, colors, categories.map(String));
  option.yAxis = valueAxis(spec.options.yAxis, colors);
  option.grid = gridOption(spec, ctx.legendPos, ctx.hasTitle);
  option.tooltip = { ...option.tooltip, trigger: "axis", axisPointer: { type: "shadow" } };
  option.series = [
    { name: "__base", type: "bar", stack: "total", silent: true, itemStyle: { color: "transparent", borderColor: "transparent" }, emphasis: { itemStyle: { color: "transparent", borderColor: "transparent" } }, tooltip: { show: false }, data: base },
    { name: text.waterfallUp || "Increase", type: "bar", stack: "total", data: up, itemStyle: { color: "#16a34a", borderRadius: [4, 4, 0, 0] } },
    { name: text.waterfallDown || "Decrease", type: "bar", stack: "total", data: down, itemStyle: { color: "#e11d48", borderRadius: [4, 4, 0, 0] } }
  ];
  option.legend = { ...option.legend, data: [text.waterfallUp || "Increase", text.waterfallDown || "Decrease"] };
  return option;
}

function buildProgress(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  const yIndex = mapping.y?.[0] ? columnIndex(table, mapping.y[0].col) : -1;
  if (xIndex < 0 || yIndex < 0) return placeholderOption(text.selectFields || "Select X and Y fields", colors);
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const categories = distinctColumn(rows, xIndex);
  if (!categories.length) return placeholderOption(text.noRows || "No rows", colors);
  const values = categories.map((cat) => {
    const matching = rows.filter((row) => String(row[xIndex]) === String(cat));
    return Math.max(0, Math.min(100, num(aggregate(matching.map((row) => row[yIndex]), aggFn, "sum")) ?? 0));
  });
  option.xAxis = valueAxis({ ...spec.options.xAxis, min: 0, max: 100 }, colors);
  option.yAxis = categoryAxis({ ...spec.options.yAxis, rotate: 0 }, colors, categories.map(String), { inverse: true });
  option.grid = { ...gridOption(spec, ctx.legendPos, ctx.hasTitle), left: 110, right: 50 };
  option.tooltip = { ...option.tooltip, trigger: "axis", axisPointer: { type: "shadow" } };
  option.series = [
    {
      type: "bar",
      name: columnName(table, mapping.y[0].col),
      data: values,
      barMaxWidth: 26,
      showBackground: true,
      backgroundStyle: { color: colors.split, borderRadius: 9 },
      itemStyle: { borderRadius: 9 },
      label: { show: true, position: "right", formatter: "{c}%", color: colors.text, fontSize: 11 }
    }
  ];
  return option;
}

function buildBullet(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  const actualIndex = mapping.y?.[0] ? columnIndex(table, mapping.y[0].col) : -1;
  if (xIndex < 0 || actualIndex < 0) return placeholderOption(text.selectFields || "Select X (category), Y actual and Y target", colors);
  const targetIndex = mapping.y?.[1] ? columnIndex(table, mapping.y[1].col) : -1;
  const aggFn = spec.aggregation && spec.aggregation !== "none" ? spec.aggregation : "sum";
  const categories = distinctColumn(rows, xIndex);
  if (!categories.length) return placeholderOption(text.noRows || "No rows", colors);
  const actual = categories.map((cat) => {
    const matching = rows.filter((row) => String(row[xIndex]) === String(cat));
    return num(aggregate(matching.map((row) => row[actualIndex]), aggFn, "sum")) ?? 0;
  });
  const target = targetIndex < 0
    ? categories.map(() => null)
    : categories.map((cat) => {
        const matching = rows.filter((row) => String(row[xIndex]) === String(cat));
        return num(aggregate(matching.map((row) => row[targetIndex]), aggFn, "sum"));
      });
  option.xAxis = valueAxis(spec.options.xAxis, colors);
  option.yAxis = categoryAxis({ ...spec.options.yAxis, rotate: 0 }, colors, categories.map(String), { inverse: true });
  option.grid = { ...gridOption(spec, ctx.legendPos, ctx.hasTitle), left: 110 };
  option.tooltip = { ...option.tooltip, trigger: "axis", axisPointer: { type: "shadow" } };
  option.series = [
    { name: columnName(table, mapping.y[0].col), type: "bar", data: actual, barWidth: 22, itemStyle: { borderRadius: [0, 6, 6, 0] } }
  ];
  if (targetIndex >= 0) {
    option.series.push({
      name: columnName(table, mapping.y[1].col),
      type: "bar",
      data: target,
      barWidth: 6,
      barGap: "-100%",
      silent: true,
      z: 4,
      itemStyle: { color: "#e11d48", borderRadius: 3 }
    });
  }
  return option;
}

function buildCorrelation(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  let cols = (spec.mapping?.y || []).map((entry) => entry.col).filter((id) => columnIndex(table, id) >= 0);
  if (!cols.length) cols = table.columns.filter((column) => NUMERIC_TYPES.has(column.type)).map((column) => column.id);
  cols = cols.slice(0, 12);
  if (cols.length < 2) return placeholderOption(text.selectFields || "Select at least two numeric fields", colors);
  const names = cols.map((id) => columnName(table, id));
  const vectors = cols.map((id) => {
    const index = columnIndex(table, id);
    return rows.map((row) => row[index] ?? null);
  });
  const data = [];
  for (let i = 0; i < cols.length; i += 1) {
    for (let j = 0; j < cols.length; j += 1) {
      const value = correlation(vectors[i], vectors[j]);
      if (value !== null) data.push([i, j, Number(value.toFixed(3))]);
    }
  }
  if (!data.length) return placeholderOption(text.noRows || "No numeric rows", colors);
  option.xAxis = categoryAxis(spec.options.xAxis, colors, names, { splitArea: { show: true } });
  option.yAxis = categoryAxis({ ...spec.options.yAxis, rotate: 0 }, colors, names, { inverse: true, splitArea: { show: true } });
  option.grid = { ...gridOption(spec, ctx.legendPos, ctx.hasTitle), right: 74, bottom: ctx.legendPos === "bottom" ? 58 : 36 };
  option.visualMap = {
    min: -1,
    max: 1,
    calculable: true,
    orient: "vertical",
    right: 8,
    top: "middle",
    inRange: { color: ["#e11d48", "#ffffff", "#2877f5"] },
    textStyle: { color: colors.muted }
  };
  option.tooltip = { ...option.tooltip, trigger: "item" };
  option.series = [
    {
      type: "heatmap",
      data,
      label: { show: true, color: colors.text, fontSize: 10, formatter: (params) => Number(params.value[2]).toFixed(2) }
    }
  ];
  return option;
}

function buildGantt(ctx) {
  const { table, spec, rows, colors, option, text } = ctx;
  const mapping = spec.mapping || {};
  if (!mapping.y || mapping.y.length < 2) return placeholderOption(text.ganttFields || "Select X (task), Y start date and Y end date", colors);
  const startIndex = columnIndex(table, mapping.y[0].col);
  const endIndex = columnIndex(table, mapping.y[1].col);
  if (startIndex < 0 || endIndex < 0) return placeholderOption(text.ganttFields || "Select X (task), Y start date and Y end date", colors);
  const xIndex = mapping.x ? columnIndex(table, mapping.x) : -1;
  const tasks = [];
  const data = [];
  let minTime = Infinity;
  let maxTime = -Infinity;
  rows.slice(0, 300).forEach((row, index) => {
    const start = Date.parse(String(row[startIndex] ?? ""));
    const end = Date.parse(String(row[endIndex] ?? ""));
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const name = xIndex >= 0 ? String(row[xIndex] ?? `Task ${index + 1}`) : `Task ${index + 1}`;
    tasks.push(name);
    const from = Math.min(start, end);
    const to = Math.max(start, end);
    data.push([tasks.length - 1, from, to]);
    minTime = Math.min(minTime, from);
    maxTime = Math.max(maxTime, to);
  });
  if (!data.length) return placeholderOption(text.ganttFields || "Start/end columns must contain dates", colors);
  const color = paletteColors(spec)[0];
  option.xAxis = {
    type: "time",
    min: minTime,
    max: maxTime + 86400000,
    axisLabel: { color: colors.muted, fontSize: 11, hideOverlap: true },
    axisLine: { lineStyle: { color: colors.axis } },
    splitLine: { show: true, lineStyle: { color: colors.split } }
  };
  option.yAxis = categoryAxis({ ...spec.options.yAxis, rotate: 0 }, colors, tasks, { inverse: true, splitLine: { show: false } });
  option.grid = { ...gridOption(spec, ctx.legendPos, ctx.hasTitle), left: 140 };
  option.tooltip = { ...option.tooltip, trigger: "item" };
  option.series = [
    {
      type: "custom",
      name: text.ganttName || "Timeline",
      renderItem: (params, api) => {
        const category = api.value(0);
        const start = api.coord([api.value(1), category]);
        const end = api.coord([api.value(2), category]);
        const height = Math.max(8, api.size([0, 1])[1] * 0.55);
        return {
          type: "rect",
          shape: { x: start[0], y: start[1] - height / 2, width: Math.max(3, end[0] - start[0]), height, r: 4 },
          style: api.style()
        };
      },
      encode: { x: [1, 2], y: 0 },
      data,
      itemStyle: { color }
    }
  ];
  return option;
}

export { num, filterRows, distinctColumn, columnName, aggregate, placeholderOption, themeColors, baseOption, gridOption, valueAxis, categoryAxis, buildChartOption };










