// Computes KPI values and sparkline series from real project data.

import { aggregateValues, formatNumber } from "./data/stats.js";
import { columnIndex, tableById } from "./model.js";

export function filterTableRows(table, filters = []) {
  if (!table) return [];
  const active = (filters || [])
    .map((filter) => ({ index: columnIndex(table, filter.colId ?? filter.col), value: filter.value }))
    .filter((filter) => filter.index >= 0 && filter.value !== undefined && filter.value !== null && filter.value !== "");
  if (!active.length) return table.rows;
  return table.rows.filter((row) =>
    active.every((filter) => {
      const value = row[filter.index];
      if (value === null || value === undefined) return false;
      return String(value).toLowerCase() === String(filter.value).toLowerCase();
    })
  );
}

export function formatKpiNumber(value, config = {}) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const decimals = Math.max(0, Math.min(6, Number(config.decimals) || 0));
  const num = Number(value);
  if (config.percentage) return `${num.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}%`;
  const text = Math.abs(num) >= 1e6
    ? formatNumber(num, decimals)
    : num.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
  return `${config.prefix || ""}${text}${config.suffix || ""}`;
}

export function computeKpi(config, model, dashboardFilters = []) {
  const table = tableById(model, config.tableId) || model.tables[0] || null;
  if (!table) return { ok: false, value: null, display: "—", title: config.title || "", description: config.description || "", spark: [] };
  const rows = filterTableRows(table, dashboardFilters);
  const columnIdx = config.columnId ? columnIndex(table, config.columnId) : -1;
  const agg = config.aggregation || "sum";
  const values = rows.map((row) => (columnIdx >= 0 ? row[columnIdx] : 1));
  const value = columnIdx < 0 && agg !== "count" && agg !== "distinct" ? null : aggregateValues(values, agg);
  let delta = null;
  if (config.compareMode === "target" && config.target !== null && config.target !== undefined && Number(config.target) !== 0 && Number.isFinite(Number(value))) {
    delta = ((Number(value) - Number(config.target)) / Math.abs(Number(config.target))) * 100;
  }
  const spark = [];
  if (config.sparkCategoryCol && config.sparkValueCol) {
    const catIdx = columnIndex(table, config.sparkCategoryCol);
    const valIdx = columnIndex(table, config.sparkValueCol);
    if (catIdx >= 0 && valIdx >= 0) {
      const groups = new Map();
      for (const row of rows) {
        const key = String(row[catIdx] ?? "");
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row[valIdx]);
      }
      for (const list of groups.values()) {
        const aggregated = aggregateValues(list, agg === "distinct" ? "distinct" : agg);
        if (Number.isFinite(Number(aggregated))) spark.push(Number(aggregated));
      }
      if (spark.length > 60) spark.length = 60;
    }
  }
  return {
    ok: true,
    value,
    delta,
    spark,
    display: formatKpiNumber(value, config),
    title: config.title || "",
    description: config.description || "",
    rowCount: rows.length
  };
}
