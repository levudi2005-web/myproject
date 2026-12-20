// Data cleaning operations. Each function returns { table, changed } without
// mutating the source table; callers decide whether to replace or add a table.

import { columnIndex, createColumn, NUMERIC_TYPES } from "../model.js";
import { coerceValue, cloneTable } from "./transform.js";
import { mean, median, mode, numericValues } from "./stats.js";

function isEmpty(value) {
  return value === null || value === undefined || String(value).trim() === "";
}

export function cleanTrim(table, { columns = [] } = {}) {
  const indexes = columns.length ? columns.map((id) => columnIndex(table, id)).filter((i) => i >= 0) : table.columns.map((_, i) => i);
  let changed = 0;
  const rows = table.rows.map((row) => {
    const copy = row.slice();
    for (const index of indexes) {
      if (typeof copy[index] === "string") {
        const trimmed = copy[index].trim();
        if (trimmed !== copy[index]) {
          copy[index] = trimmed;
          changed += 1;
        }
      }
    }
    return copy;
  });
  return { table: { ...cloneTable(table), rows }, changed };
}

export function cleanRemoveEmptyRows(table) {
  const rows = table.rows.filter((row) => row.some((value) => !isEmpty(value)));
  return { table: { ...cloneTable(table), rows }, changed: table.rows.length - rows.length };
}

export function cleanRemoveEmptyColumns(table) {
  const keep = [];
  table.columns.forEach((_, index) => {
    if (table.rows.some((row) => !isEmpty(row[index]))) keep.push(index);
  });
  const changed = table.columns.length - keep.length;
  if (!changed || !keep.length) return { table: cloneTable(table), changed: 0 };
  return {
    table: {
      id: table.id,
      name: table.name,
      columns: keep.map((index) => ({ ...table.columns[index] })),
      rows: table.rows.map((row) => keep.map((index) => row[index] ?? null))
    },
    changed
  };
}

export function cleanRemoveDuplicates(table, { columns = [] } = {}) {
  const indexes = columns.length ? columns.map((id) => columnIndex(table, id)).filter((i) => i >= 0) : table.columns.map((_, i) => i);
  const seen = new Set();
  const rows = [];
  for (const row of table.rows) {
    const key = indexes.map((index) => String(row[index] ?? "").trim().toLowerCase()).join("\u0001");
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(row.slice());
  }
  return { table: { ...cloneTable(table), rows }, changed: table.rows.length - rows.length };
}

export function cleanReplace(table, { column, find = "", replace = "", matchCase = false, wholeCell = false } = {}) {
  const index = columnIndex(table, column);
  if (index < 0 || find === "") return { table: cloneTable(table), changed: 0 };
  let changed = 0;
  const needle = matchCase ? String(find) : String(find).toLowerCase();
  const matcher = new RegExp(String(find).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "g" : "gi");
  const rows = table.rows.map((row) => {
    const value = row[index];
    if (value === null || value === undefined) return row.slice();
    const text = String(value);
    const haystack = matchCase ? text : text.toLowerCase();
    if (wholeCell) {
      if (haystack !== needle) return row.slice();
      changed += 1;
      const copy = row.slice();
      copy[index] = replace === "" ? null : replace;
      return copy;
    }
    if (!haystack.includes(needle)) return row.slice();
    const copy = row.slice();
    copy[index] = text.replace(matcher, String(replace));
    changed += 1;
    return copy;
  });
  return { table: { ...cloneTable(table), rows }, changed };
}

export function cleanNormalizeText(table, { column, mode = "lower" } = {}) {
  const index = columnIndex(table, column);
  if (index < 0) return { table: cloneTable(table), changed: 0 };
  let changed = 0;
  const rows = table.rows.map((row) => {
    const value = row[index];
    if (value === null || value === undefined) return row.slice();
    const text = String(value).trim().replace(/\s+/g, " ");
    let next = text;
    if (mode === "lower") next = text.toLowerCase();
    else if (mode === "upper") next = text.toUpperCase();
    else if (mode === "title") next = text.toLowerCase().replace(/(^|\s)\S/g, (char) => char.toUpperCase());
    if (next === value) return row.slice();
    const copy = row.slice();
    copy[index] = next;
    changed += 1;
    return copy;
  });
  return { table: { ...cloneTable(table), rows }, changed };
}

export function cleanFillMissing(table, { column, method = "value", value = "" } = {}) {
  const index = columnIndex(table, column);
  if (index < 0) return { table: cloneTable(table), changed: 0 };
  const values = table.rows.map((row) => row[index]).filter((item) => !isEmpty(item));
  let fill = value;
  if (method === "mean") fill = mean(values);
  else if (method === "median") fill = median(values);
  else if (method === "mode") fill = mode(values) ?? values[0] ?? "";
  if (method === "drop") {
    const rows = table.rows.filter((row) => !isEmpty(row[index]));
    return { table: { ...cloneTable(table), rows }, changed: table.rows.length - rows.length };
  }
  const coercedFill = coerceValue(fill, table.columns[index].type);
  let changed = 0;
  const rows = table.rows.map((row) => {
    if (!isEmpty(row[index])) return row.slice();
    changed += 1;
    const copy = row.slice();
    copy[index] = coercedFill;
    return copy;
  });
  return { table: { ...cloneTable(table), rows }, changed };
}

export function cleanSplitColumn(table, { column, delimiter = ",", names = [] } = {}) {
  const index = columnIndex(table, column);
  if (index < 0) return { table: cloneTable(table), changed: 0 };
  const source = table.columns[index];
  const splitRows = table.rows.map((row) => {
    const raw = row[index];
    if (raw === null || raw === undefined) return [""];
    return String(raw).split(delimiter || ",").map((part) => part.trim());
  });
  const parts = Math.max(1, ...splitRows.map((items) => items.length));
  const newColumns = [];
  for (let i = 0; i < parts; i += 1) newColumns.push(createColumn((names[i] || `${source.name} ${i + 1}`).slice(0, 100), "text"));
  const columns = [...table.columns.slice(0, index).map((c) => ({ ...c })), ...newColumns, ...table.columns.slice(index + 1).map((c) => ({ ...c }))];
  const rows = table.rows.map((row, rowIndex) => {
    const partsRow = splitRows[rowIndex];
    const middle = new Array(parts).fill(null).map((_, i) => partsRow[i] ?? null);
    return [...row.slice(0, index), ...middle, ...row.slice(index + 1)];
  });
  return { table: { id: table.id, name: table.name, columns, rows }, changed: table.rows.length };
}

export function cleanMergeColumns(table, { columns = [], separator = " ", name = "Merged" } = {}) {
  const indexes = columns.map((id) => columnIndex(table, id)).filter((i) => i >= 0);
  if (indexes.length < 2) return { table: cloneTable(table), changed: 0 };
  const newColumn = createColumn(name || "Merged", "text");
  const rows = table.rows.map((row) => [...row, indexes.map((index) => row[index] ?? "").join(separator) || null]);
  return {
    table: { id: table.id, name: table.name, columns: [...table.columns.map((c) => ({ ...c })), newColumn], rows },
    changed: table.rows.length
  };
}

export function cleanParseNumbers(table, { column } = {}) {
  const index = columnIndex(table, column);
  if (index < 0) return { table: cloneTable(table), changed: 0 };
  let changed = 0;
  const columns = table.columns.map((item, i) => (i === index ? { ...item, type: "decimal" } : { ...item }));
  const rows = table.rows.map((row) => {
    const copy = row.slice();
    const raw = row[index];
    let num = null;
    if (typeof raw === "number") num = raw;
    else if (raw !== null && raw !== undefined) {
      const text = String(raw).trim().replace(/%/g, "");
      let cleaned = text.replace(/[^\d.,+-]/g, "");
      if (cleaned.includes(",") && cleaned.includes(".")) cleaned = cleaned.replace(/,/g, "");
      else if (cleaned.includes(",") && /,\d{1,2}$/.test(cleaned)) cleaned = cleaned.replace(/,/g, ".");
      else cleaned = cleaned.replace(/,/g, "");
      const parsed = Number(cleaned);
      num = Number.isFinite(parsed) ? parsed : null;
    }
    if (num !== raw) changed += 1;
    copy[index] = num;
    return copy;
  });
  return { table: { id: table.id, name: table.name, columns, rows }, changed };
}

export function cleanParseDates(table, { column } = {}) {
  const index = columnIndex(table, column);
  if (index < 0) return { table: cloneTable(table), changed: 0 };
  let changed = 0;
  const columns = table.columns.map((item, i) => (i === index ? { ...item, type: "date" } : { ...item }));
  const rows = table.rows.map((row) => {
    const copy = row.slice();
    const parsed = coerceValue(row[index], "date");
    if (parsed !== row[index]) changed += 1;
    copy[index] = parsed;
    return copy;
  });
  return { table: { id: table.id, name: table.name, columns, rows }, changed };
}

export function cleanConvertType(table, { column, type } = {}) {
  const index = columnIndex(table, column);
  if (index < 0 || typeof type !== "string") return { table: cloneTable(table), changed: 0 };
  let changed = 0;
  const columns = table.columns.map((item, i) => (i === index ? { ...item, type } : { ...item }));
  const rows = table.rows.map((row) => {
    const copy = row.slice();
    const converted = coerceValue(row[index], type);
    if (converted !== row[index]) changed += 1;
    copy[index] = converted;
    return copy;
  });
  return { table: { id: table.id, name: table.name, columns, rows }, changed };
}

export { NUMERIC_TYPES, numericValues };

