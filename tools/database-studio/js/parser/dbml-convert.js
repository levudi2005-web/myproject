// Converts an @dbml/core Database object into normalized operations.
// Used as the last-resort fallback (mainly Oracle CREATE TABLE).

import { buildType } from "./type-map.js";

function parseDbmlType(typeString, dialect) {
  let raw = String(typeString || "VARCHAR").trim();
  let autoIncrement = false;
  const identity = /\bIDENTITY\s*(?:\([^)]*\))?/i;
  if (identity.test(raw)) {
    autoIncrement = true;
    raw = raw.replace(identity, "").trim();
  }
  if (/\bAUTO_INCREMENT\b/i.test(raw)) {
    autoIncrement = true;
    raw = raw.replace(/\bAUTO_INCREMENT\b/i, "").trim();
  }
  let base = raw;
  let argText = "";
  const open = raw.indexOf("(");
  if (open !== -1) {
    const close = raw.lastIndexOf(")");
    base = raw.slice(0, open).trim();
    argText = close > open ? raw.slice(open + 1, close) : "";
  }
  const args = [];
  for (const part of argText.split(",").map((item) => item.trim()).filter(Boolean)) {
    if (/^-?\d+$/.test(part)) args.push({ type: "number", value: part, raw: part });
  }
  const info = buildType(base.replace(/\[\]$/, ""), args, dialect);
  if (raw.includes("[]")) info.originalType = `${info.originalType}[]`;
  return { ...info, autoIncrement };
}

function fieldName(columnRef) {
  if (!columnRef) return "";
  if (typeof columnRef === "string") return columnRef;
  if (columnRef.value !== undefined && typeof columnRef.value === "string") return columnRef.value;
  if (columnRef.name !== undefined) return String(columnRef.name);
  return String(columnRef);
}

function noteText(note) {
  if (!note) return "";
  if (typeof note === "string") return note;
  if (typeof note === "object") {
    if (typeof note.value === "string") return note.value;
    if (typeof note.content === "string") return note.content;
  }
  return "";
}

function defaultValueText(field) {
  const value = field.default;
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (typeof value === "object") {
    if (typeof value.value === "string" || typeof value.value === "number") return String(value.value);
  }
  return null;
}

export function convertDbmlDatabase(database, dialect) {
  const diagnostics = [];
  const operations = [];
  const schemas = database?.schemas || [];
  if (!schemas.length) throw new Error("DBML fallback returned no schema");

  for (const schema of schemas) {
    const schemaName = schema.name || "";
    for (const table of schema.tables || []) {
      const tableSchema = table.schema?.name || schemaName || "";
      const normalizedSchema =
        (dialect === "postgres" || dialect === "oracle") && tableSchema === "public" ? "" : tableSchema;
      const columns = [];
      const primaryKeys = [];
      const uniques = [];
      const indexes = [];
      const pkFromIndexes = new Set();
      const uniqueFromIndexes = new Set();
      for (const index of table.indexes || []) {
        const cols = (index.columns || []).map(fieldName).filter(Boolean);
        if (index.pk) cols.forEach((name) => pkFromIndexes.add(name.toLowerCase()));
        if (index.unique && cols.length === 1 && !index.pk) uniqueFromIndexes.add(cols[0].toLowerCase());
      }
      for (const field of table.fields || []) {
        const typeInfo = parseDbmlType(field.type?.type_name || field.type, dialect);
        const primaryKey = Boolean(field.pk) || pkFromIndexes.has(String(field.name).toLowerCase());
        const unique = Boolean(field.unique) || uniqueFromIndexes.has(String(field.name).toLowerCase());
        columns.push({
          name: field.name,
          type: typeInfo.type,
          length: typeInfo.length,
          precision: typeInfo.precision,
          scale: typeInfo.scale,
          originalType: typeInfo.originalType,
          nullable: primaryKey ? false : field.not_null !== true,
          primaryKey,
          unique,
          autoIncrement: Boolean(field.auto_increment || field.increment || typeInfo.autoIncrement),
          defaultValue: defaultValueText(field),
          note: noteText(field.note),
          references: []
        });
        if (primaryKey) primaryKeys.push(field.name);
        if (unique) uniques.push({ name: "", columns: [field.name] });
      }
      for (const index of table.indexes || []) {
        if (index.pk) continue;
        const cols = (index.columns || []).map(fieldName).filter(Boolean);
        if (cols.length > 1 && index.unique) uniques.push({ name: index.name || "", columns: cols });
        else if (cols.length && !index.unique) indexes.push({ name: index.name || "", columns: cols, unique: false });
      }
      operations.push({
        op: "createTable",
        table: {
          schema: normalizedSchema,
          name: table.name,
          note: noteText(table.note),
          columns,
          primaryKeys,
          uniques,
          foreignKeys: [],
          indexes,
          checks: []
        }
      });
    }
  }
  if (!operations.length) diagnostics.push({ severity: "warning", code: "dbml_no_tables" });
  return { operations, diagnostics };
}
