// Data import for Chart Studio: CSV/TSV (Papa Parse), XLSX (SheetJS), JSON and
// pasted text. Libraries are loaded lazily on first import.

import { loadPapa, loadXlsx } from "../loader.js";
import { createColumn, MAX_COLUMNS, MAX_ROWS } from "../model.js";
import { coerceValue } from "./transform.js";

const MAX_IMPORT_ROWS = MAX_ROWS;
const MAX_IMPORT_COLUMNS = MAX_COLUMNS;

function cleanHeader(value, index) {
  const text = String(value ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120);
  return text || `Column ${index + 1}`;
}

export function uniqueHeaders(rawHeaders) {
  const used = new Map();
  return rawHeaders.map((value, index) => {
    const base = cleanHeader(value, index);
    const key = base.toLowerCase();
    const count = (used.get(key) || 0) + 1;
    used.set(key, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function looksBoolean(value) {
  if (typeof value === "boolean") return true;
  const lower = String(value).trim().toLowerCase();
  return ["true", "false", "yes", "no", "0", "1", "có", "không"].includes(lower);
}

export function detectColumnType(values) {
  const nonEmpty = values.filter((value) => value !== null && value !== undefined && String(value).trim() !== "");
  if (!nonEmpty.length) return "text";
  const sample = nonEmpty.slice(0, 200);
  if (sample.filter(looksBoolean).length / sample.length >= 0.9) return "boolean";
  const percentCount = sample.filter((v) => typeof v === "string" && /%\s*$/.test(v.trim())).length;
  const currencyCount = sample.filter((v) => typeof v === "string" && /[$€£¥₫]/.test(v)).length;
  const numericValues = sample.map((v) => coerceValue(v, "decimal")).filter((v) => v !== null);
  if (numericValues.length / sample.length >= 0.9) {
    if (percentCount / sample.length >= 0.7) return "percentage";
    if (currencyCount / sample.length >= 0.5) return "currency";
    return numericValues.every((num) => Number.isInteger(num)) ? "integer" : "decimal";
  }
  const dates = sample.map((v) => coerceValue(v, "datetime")).filter((v) => v !== null);
  if (dates.length / sample.length >= 0.9) {
    return sample.some((v) => /\d{1,2}:\d{2}/.test(String(v))) ? "datetime" : "date";
  }
  const distinct = new Set(sample.map((v) => String(v))).size;
  if (distinct <= Math.max(12, sample.length * 0.5)) return "category";
  return "text";
}

export function detectMatrixTypes(matrix, headerRow = 0) {
  const header = matrix[headerRow] || [];
  const width = Math.max(header.length, ...matrix.slice(headerRow + 1).map((row) => row.length), 1);
  const types = [];
  for (let col = 0; col < width; col += 1) {
    const values = matrix.slice(headerRow + 1, headerRow + 201).map((row) => row[col] ?? null);
    types.push(detectColumnType(values));
  }
  return types;
}

export async function matrixFromCsvText(text, { delimiter = "" } = {}) {
  const Papa = await loadPapa();
  const result = Papa.parse(String(text ?? ""), {
    delimiter,
    skipEmptyLines: "greedy",
    dynamicTyping: false,
    preview: MAX_IMPORT_ROWS + 200
  });
  const matrix = (result.data || []).map((row) => (Array.isArray(row) ? row.map((cell) => (cell === "" ? null : cell)) : []));
  const width = Math.max(0, ...matrix.map((row) => row.length));
  return {
    matrix: matrix.slice(0, MAX_IMPORT_ROWS + 1).map((row) => row.slice(0, MAX_IMPORT_COLUMNS)),
    errors: (result.errors || []).slice(0, 20).map((error) => ({ row: error.row, message: error.message })),
    truncated: width > MAX_IMPORT_COLUMNS || matrix.length > MAX_IMPORT_ROWS + 1,
    width: Math.min(width, MAX_IMPORT_COLUMNS)
  };
}

export function parsePastedText(text, { delimiter = "" } = {}) {
  return matrixFromCsvText(text, { delimiter });
}

export async function parseXlsxBuffer(buffer) {
  const XLSX = await loadXlsx();
  const workbook = XLSX.read(new Uint8Array(buffer), { type: "array", cellDates: false });
  const sheets = [];
  for (const name of workbook.SheetNames.slice(0, 12)) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const matrix = XLSX.utils
      .sheet_to_json(sheet, { header: 1, raw: true, defval: null, blankrows: false })
      .slice(0, MAX_IMPORT_ROWS + 1)
      .map((row) => row.slice(0, MAX_IMPORT_COLUMNS));
    sheets.push({ name, matrix });
  }
  return { sheets };
}

export function parseJsonText(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || ""));
  } catch {
    throw Object.assign(new Error("invalid_json"), { code: "invalid_json" });
  }
  if (Array.isArray(parsed)) {
    if (!parsed.length) return { matrix: [] };
    if (Array.isArray(parsed[0])) {
      return { matrix: parsed.slice(0, MAX_IMPORT_ROWS + 1).map((row) => (Array.isArray(row) ? row : [row]).slice(0, MAX_IMPORT_COLUMNS)) };
    }
    if (typeof parsed[0] === "object" && parsed[0] !== null) {
      const headers = [];
      for (const item of parsed.slice(0, 500)) {
        if (!item || typeof item !== "object") continue;
        for (const key of Object.keys(item)) {
          if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
          if (!headers.includes(key)) headers.push(key);
        }
      }
      const limited = headers.slice(0, MAX_IMPORT_COLUMNS);
      const rows = parsed.slice(0, MAX_IMPORT_ROWS).map((item) => limited.map((key) => (item && typeof item === "object" ? item[key] ?? null : null)));
      return { matrix: [limited, ...rows] };
    }
    return { matrix: parsed.slice(0, MAX_ROWS).map((value) => [value]) };
  }
  if (parsed && typeof parsed === "object" && Array.isArray(parsed.columns) && Array.isArray(parsed.rows)) {
    const headers = parsed.columns.slice(0, MAX_IMPORT_COLUMNS).map((column) => (typeof column === "object" ? column.name ?? column.id : String(column)));
    const rows = parsed.rows.slice(0, MAX_IMPORT_ROWS).map((row) => (Array.isArray(row) ? row.slice(0, MAX_IMPORT_COLUMNS) : []));
    return { matrix: [headers, ...rows] };
  }
  return { matrix: [[JSON.stringify(parsed).slice(0, 2000)]] };
}

export function buildTableFromMatrix(matrix, { headerRow = 0, types = null, name = "Imported table", id = null } = {}) {
  const source = Array.isArray(matrix) ? matrix : [];
  if (!source.length) {
    return { table: { id: id || undefined, name, columns: [createColumn("Column 1", "text")], rows: [] }, issues: [], stats: { rows: 0, columns: 1, issues: 0 } };
  }
  const safeHeaderRow = Math.max(0, Math.min(source.length - 1, Math.trunc(headerRow) || 0));
  const width = Math.max(1, ...source.slice(safeHeaderRow).map((row) => (Array.isArray(row) ? row.length : 0)));
  const limitedWidth = Math.min(width, MAX_IMPORT_COLUMNS);
  const rawHeaders = new Array(limitedWidth).fill(null).map((_, i) => (source[safeHeaderRow] ? source[safeHeaderRow][i] : null));
  const headers = uniqueHeaders(rawHeaders);
  const detected = types && types.length ? types : detectMatrixTypes(source, safeHeaderRow);
  const columns = headers.map((header, index) => createColumn(header, detected[index] || "text"));
  const rows = [];
  const issues = [];
  for (let r = safeHeaderRow + 1; r < source.length && rows.length < MAX_IMPORT_ROWS; r += 1) {
    const rawRow = Array.isArray(source[r]) ? source[r] : [];
    if (!rawRow.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== "")) continue;
    const out = new Array(limitedWidth);
    for (let c = 0; c < limitedWidth; c += 1) {
      const value = rawRow[c] === undefined ? null : rawRow[c];
      const coerced = value === null ? null : coerceValue(value, columns[c].type);
      if (value !== null && String(value).trim() !== "" && coerced === null && issues.length < 200) {
        issues.push({ row: r + 1, column: columns[c].name, message: "invalid_value" });
      }
      out[c] = coerced;
    }
    rows.push(out);
  }
  const table = { id: id || undefined, name, columns, rows };
  return { table, issues, stats: { rows: rows.length, columns: columns.length, issues: issues.length } };
}

