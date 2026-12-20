// Data transformation engine: filtering, sorting, grouping, pivoting, joining
// and calculated columns. Pure functions operating on table descriptors.

import { aggregateValues, toNumber } from "./stats.js";
import { compileFormula, evaluateFormula } from "./formula.js";
import { columnIndex, createColumn, NUMERIC_TYPES, DATE_TYPES } from "../model.js";

export function cellAt(table, row, columnId) {
  const index = columnIndex(table, columnId);
  return index < 0 ? null : row[index];
}

export function columnValues(table, columnId) {
  const index = columnIndex(table, columnId);
  return index < 0 ? [] : table.rows.map((row) => row[index] ?? null);
}

export function rowObject(table, row) {
  const record = {};
  table.columns.forEach((column, index) => {
    record[column.id] = row[index] ?? null;
  });
  return record;
}

export function cloneTable(table) {
  return {
    id: table.id,
    name: table.name,
    columns: table.columns.map((column) => ({ ...column })),
    rows: table.rows.map((row) => row.slice())
  };
}

export function distinctValues(table, columnId, limit = 2000) {
  const index = columnIndex(table, columnId);
  if (index < 0) return [];
  const seen = new Set();
  const out = [];
  for (const row of table.rows) {
    const value = row[index];
    if (value === null || value === undefined || value === "") continue;
    const key = String(value);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}

export function coerceValue(value, type) {
  if (value === null || value === undefined || value === "") return null;
  if (NUMERIC_TYPES.has(type)) {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const text = String(value).trim();
    const cleaned = text.replace(/[$€£¥₫,\s]/g, "").replace(/%$/, "");
    let num = Number(cleaned);
    if (!Number.isFinite(num)) {
      const alt = text.replace(/\./g, "").replace(",", ".");
      num = Number(alt);
    }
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
    if (value instanceof Date) return value.toISOString().slice(0, type === "date" ? 10 : 23);
    const text = String(value).trim();
    const parsed = Date.parse(text);
    if (!Number.isFinite(parsed)) {
      const match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
      if (!match) return null;
      const [, d, m, y] = match;
      const iso = `${y.length === 2 ? `20${y}` : y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
      const fallback = Date.parse(iso);
      if (!Number.isFinite(fallback)) return null;
      return type === "date" ? iso : `${iso}T00:00:00`;
    }
    const iso = new Date(parsed).toISOString();
    return type === "date" ? iso.slice(0, 10) : iso.slice(0, 19);
  }
  return String(value).slice(0, 2000);
}

function smartCompare(a, b) {
  if (a === null || a === undefined || a === "") return b === null || b === undefined || b === "" ? 0 : -1;
  if (b === null || b === undefined || b === "") return 1;
  const na = toNumber(a);
  const nb = toNumber(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

export function matchesFilter(value, op, target) {
  const text = value === null || value === undefined ? "" : String(value).trim().toLowerCase();
  const wanted = String(target ?? "").trim().toLowerCase();
  switch (op) {
    case "eq":
      return smartCompare(value, target) === 0 || text === wanted;
    case "ne":
      return !(smartCompare(value, target) === 0 || text === wanted);
    case "gt":
      return smartCompare(value, target) > 0;
    case "gte":
      return smartCompare(value, target) >= 0;
    case "lt":
      return smartCompare(value, target) < 0;
    case "lte":
      return smartCompare(value, target) <= 0;
    case "contains":
      return text.includes(wanted);
    case "startsWith":
      return text.startsWith(wanted);
    case "isEmpty":
      return text === "";
    case "notEmpty":
      return text !== "";
    default:
      return true;
  }
}

export function filterTable(table, filters = []) {
  if (!table) return { id: "tbl", name: "Filtered", columns: [], rows: [] };
  const active = filters.filter((filter) => filter && filter.col && columnIndex(table, filter.col) >= 0);
  if (!active.length) return cloneTable(table);
  const indexes = active.map((filter) => ({ ...filter, index: columnIndex(table, filter.col) }));
  const rows = table.rows.filter((row) => indexes.every((filter) => matchesFilter(row[filter.index], filter.op, filter.value)));
  return { ...cloneTable(table), name: `${table.name} (filtered)`, rows };
}

export function sortTableRows(table, sorts = []) {
  const active = (sorts || [])
    .map((sort) => ({ index: columnIndex(table, sort.col), dir: sort.dir === "desc" ? -1 : 1 }))
    .filter((sort) => sort.index >= 0);
  if (!active.length) return table.rows.map((row) => row.slice());
  return table.rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      for (const sort of active) {
        const result = smartCompare(a.row[sort.index], b.row[sort.index]);
        if (result !== 0) return result * sort.dir;
      }
      return a.index - b.index;
    })
    .map((item) => item.row);
}

export function groupAggregate(table, { groupCols = [], aggs = [] } = {}) {
  const groupIndexes = groupCols.map((id) => columnIndex(table, id)).filter((index) => index >= 0);
  const columns = [];
  groupIndexes.forEach((index) => columns.push({ ...table.columns[index] }));
  for (const agg of aggs) {
    const source = table.columns[columnIndex(table, agg.col)];
    const fn = agg.fn || "sum";
    const baseName = agg.as || `${fn} of ${source ? source.name : "rows"}`;
    columns.push(createColumn(baseName, agg.fn === "distinct" || agg.fn === "count" ? "integer" : NUMERIC_TYPES.has(source?.type) ? "decimal" : "text"));
  }
  if (!columns.length) return { id: table.id, name: `${table.name} summary`, columns: [createColumn("Rows", "integer")], rows: [[table.rows.length]] };
  const groups = new Map();
  for (const row of table.rows) {
    const key = groupIndexes.map((index) => String(row[index] ?? "")).join("\u0001");
    if (!groups.has(key)) groups.set(key, { groupValues: groupIndexes.map((index) => row[index] ?? null), rows: [] });
    groups.get(key).rows.push(row);
  }
  const rows = [];
  for (const group of groups.values()) {
    const out = [...group.groupValues];
    for (const agg of aggs) {
      const index = columnIndex(table, agg.col);
      if (agg.fn === "count" && index < 0) { out.push(group.rows.length); continue; }
      const values = index < 0 ? [] : group.rows.map((row) => row[index]);
      out.push(aggregateValues(values, agg.fn || "sum"));
    }
    rows.push(out);
  }
  if (!groupIndexes.length && !rows.length) {
    rows.push(aggs.map((agg) => aggregateValues(agg.col ? columnValues(table, agg.col) : table.rows.map(() => 1), agg.fn || "sum")));
  }
  return { id: table.id, name: `${table.name} summary`, columns, rows };
}

export function pivotTable(table, { rowCol, colCol, valueCol, agg = "sum" } = {}) {
  const rowIndex = columnIndex(table, rowCol);
  const colIndex = columnIndex(table, colCol);
  const valueIndex = columnIndex(table, valueCol);
  if (rowIndex < 0 || colIndex < 0 || valueIndex < 0) {
    throw Object.assign(new Error("pivot_columns_required"), { code: "pivot_columns_required" });
  }
  const rowKeys = [];
  const rowSeen = new Set();
  const colKeys = [];
  const colSeen = new Set();
  const buckets = new Map();
  for (const row of table.rows) {
    const rk = String(row[rowIndex] ?? "");
    const ck = String(row[colIndex] ?? "");
    if (!rowSeen.has(rk)) { rowSeen.add(rk); rowKeys.push({ key: rk, value: row[rowIndex] ?? null }); }
    if (!colSeen.has(ck)) { colSeen.add(ck); colKeys.push({ key: ck, value: row[colIndex] ?? null }); }
    const bucketKey = `${rk}\u0002${ck}`;
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    buckets.get(bucketKey).push(row[valueIndex]);
  }
  const used = new Set([String(table.columns[rowIndex].name || "Row").toLowerCase()]);
  const columns = [{ ...table.columns[rowIndex], name: table.columns[rowIndex].name || "Row" }];
  for (const col of colKeys) {
    let name = String(col.value ?? "(blank)").slice(0, 80) || "(blank)";
    while (used.has(name.toLowerCase())) name = `${name}*`;
    used.add(name.toLowerCase());
    columns.push(createColumn(name, "decimal"));
  }
  const rows = rowKeys.map((rowKey) => {
    const out = [rowKey.value];
    for (const col of colKeys) {
      const values = buckets.get(`${rowKey.key}\u0002${col.key}`) || [];
      out.push(values.length ? aggregateValues(values, agg) : null);
    }
    return out;
  });
  return { id: table.id, name: `${table.name} pivot`, columns, rows };
}

export function unpivotTable(table, { idCols = [], valueCols = [] } = {}) {
  const idIndexes = idCols.map((id) => columnIndex(table, id)).filter((index) => index >= 0);
  const valueIndexes = valueCols.map((id) => columnIndex(table, id)).filter((index) => index >= 0);
  if (!valueIndexes.length) throw Object.assign(new Error("unpivot_columns_required"), { code: "unpivot_columns_required" });
  const columns = [...idIndexes.map((index) => ({ ...table.columns[index] })), createColumn("Variable", "text"), createColumn("Value", "text")];
  const rows = [];
  for (const row of table.rows) {
    const ids = idIndexes.map((index) => row[index] ?? null);
    for (const index of valueIndexes) rows.push([...ids, table.columns[index].name, row[index] ?? null]);
  }
  return { id: table.id, name: `${table.name} unpivot`, columns, rows };
}

export function joinTables(left, right, { leftKey, rightKey, how = "inner", suffix = " (right)" } = {}) {
  const li = columnIndex(left, leftKey);
  const ri = columnIndex(right, rightKey);
  if (li < 0 || ri < 0) throw Object.assign(new Error("join_keys_required"), { code: "join_keys_required" });
  const leftNames = new Set(left.columns.map((column) => column.name.toLowerCase()));
  const rightColumns = right.columns.map((column, index) => {
    if (index === ri) return null;
    let name = column.name;
    while (leftNames.has(name.toLowerCase())) name = `${name}${suffix}`;
    leftNames.add(name.toLowerCase());
    return { ...column, id: createColumn(name, column.type).id, name };
  });
  const rightKeep = right.columns.map((_, index) => index).filter((index) => rightColumns[index]);
  const columns = [...left.columns.map((column) => ({ ...column })), ...rightKeep.map((index) => rightColumns[index])];
  const index = new Map();
  for (const row of right.rows) {
    const key = String(row[ri] ?? "");
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(row);
  }
  const rows = [];
  for (const leftRow of left.rows) {
    const matches = index.get(String(leftRow[li] ?? "")) || [];
    if (matches.length) for (const match of matches) rows.push([...leftRow, ...rightKeep.map((i) => match[i] ?? null)]);
    else if (how === "left") rows.push([...leftRow, ...rightKeep.map(() => null)]);
  }
  return { id: left.id, name: `${left.name} + ${right.name}`, columns, rows };
}

export function calculateColumn(table, { name = "Calculated", type = "decimal", formula = "" } = {}) {
  const compiled = compileFormula(formula, table.columns);
  const column = createColumn(name, type);
  const rows = table.rows.map((row) => {
    const record = rowObject(table, row);
    let value = null;
    try {
      value = evaluateFormula(compiled, record);
    } catch {
      value = null;
    }
    return [...row, coerceValue(value, type)];
  });
  return {
    table: { id: table.id, name: table.name, columns: [...table.columns.map((item) => ({ ...item })), column], rows },
    column
  };
}

export function convertColumnType(table, columnId, type) {
  const index = columnIndex(table, columnId);
  if (index < 0) return cloneTable(table);
  const columns = table.columns.map((column, i) => (i === index ? { ...column, type } : { ...column }));
  const rows = table.rows.map((row) => {
    const copy = row.slice();
    copy[index] = coerceValue(row[index], type);
    return copy;
  });
  return { ...cloneTable(table), columns, rows };
}

export function tableFromMatrix(headers, rows, types = []) {
  const columns = headers.map((name, index) => createColumn(name, types[index] || "text"));
  const width = columns.length;
  const normalized = rows.map((row) => {
    const out = new Array(width);
    for (let i = 0; i < width; i += 1) out[i] = row[i] === undefined ? null : row[i];
    return out;
  });
  return { columns, rows: normalized };
}


