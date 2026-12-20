// Model validation and export-compatibility checks.

import { getForeignKeyMap, tableDisplayName } from "./model.js";
import { generateSql } from "./generator/index.js";

const RESERVED_WORDS = new Set([
  "ADD", "ALL", "ALTER", "AND", "ANY", "AS", "ASC", "BETWEEN", "BY", "CASCADE", "CASE", "CHECK", "COLUMN",
  "CONSTRAINT", "CREATE", "CROSS", "CURRENT_DATE", "CURRENT_TIME", "CURRENT_TIMESTAMP", "CURRENT_USER", "DATABASE",
  "DEFAULT", "DELETE", "DESC", "DISTINCT", "DROP", "ELSE", "END", "EXISTS", "FALSE", "FOR", "FOREIGN", "FROM",
  "FULL", "GRANT", "GROUP", "HAVING", "IN", "INDEX", "INNER", "INSERT", "INTO", "IS", "JOIN", "KEY", "LEFT",
  "LIKE", "LIMIT", "NOT", "NULL", "ON", "OR", "ORDER", "OUTER", "PRIMARY", "REFERENCES", "RIGHT", "SCHEMA",
  "SELECT", "SET", "TABLE", "THEN", "TO", "TRUE", "UNION", "UNIQUE", "UPDATE", "USER", "USING", "VALUES",
  "VIEW", "WHEN", "WHERE", "WITH"
]);

const TYPE_COMPATIBILITY = {
  INT: ["INT", "INTEGER", "SMALLINT", "BIGINT", "TINYINT", "DECIMAL", "NUMBER"],
  SMALLINT: ["SMALLINT", "INT", "INTEGER", "BIGINT", "DECIMAL", "NUMBER"],
  TINYINT: ["TINYINT", "SMALLINT", "INT", "INTEGER", "DECIMAL", "NUMBER"],
  BIGINT: ["BIGINT", "INT", "INTEGER", "SMALLINT", "DECIMAL", "NUMBER"],
  DECIMAL: ["DECIMAL", "NUMERIC", "NUMBER", "INT", "INTEGER", "FLOAT", "DOUBLE"],
  FLOAT: ["FLOAT", "DOUBLE", "REAL", "DECIMAL", "NUMERIC"],
  DOUBLE: ["DOUBLE", "FLOAT", "REAL", "DECIMAL", "NUMERIC"],
  VARCHAR: ["VARCHAR", "VARCHAR2", "NVARCHAR", "NVARCHAR2", "CHAR", "TEXT", "CLOB"],
  NVARCHAR: ["NVARCHAR", "NVARCHAR2", "VARCHAR", "VARCHAR2", "TEXT", "NCHAR", "CLOB"],
  CHAR: ["CHAR", "NCHAR", "VARCHAR", "VARCHAR2"],
  TEXT: ["TEXT", "CLOB", "VARCHAR", "VARCHAR2", "NVARCHAR"],
  BOOLEAN: ["BOOLEAN", "BOOL", "BIT", "TINYINT", "NUMBER", "INTEGER"],
  DATE: ["DATE", "TIMESTAMP", "DATETIME"],
  DATETIME: ["DATETIME", "TIMESTAMP", "DATETIME2", "DATE"],
  TIMESTAMP: ["TIMESTAMP", "DATETIME", "DATETIME2", "TIMESTAMPTZ"],
  TIMESTAMPTZ: ["TIMESTAMPTZ", "TIMESTAMP", "DATETIME", "DATETIMEOFFSET"],
  BLOB: ["BLOB", "BYTEA", "VARBINARY", "RAW", "IMAGE", "LONGBLOB"],
  UUID: ["UUID", "UNIQUEIDENTIFIER", "CHAR", "VARCHAR", "VARCHAR2", "TEXT", "RAW"],
  JSON: ["JSON", "JSONB", "TEXT", "CLOB", "NVARCHAR"],
  ENUM: ["ENUM", "VARCHAR", "NVARCHAR", "TEXT", "NVARCHAR2"],
  SET: ["SET", "VARCHAR", "TEXT"]
};

function issue(severity, code, params = {}, target = {}) {
  return { severity, code, params, target };
}

export function validateModel(model) {
  const issues = [];
  const tableNameCount = new Map();
  for (const table of model.tables) {
    const key = tableDisplayName(table).toLowerCase();
    tableNameCount.set(key, (tableNameCount.get(key) || 0) + 1);
  }
  for (const [key, count] of tableNameCount) {
    if (count > 1) {
      const table = model.tables.find((item) => tableDisplayName(item).toLowerCase() === key);
      issues.push(issue("error", "duplicate_table_name", { table: key }, { type: "table", tableId: table?.id }));
    }
  }
  const fkMap = getForeignKeyMap(model);
  const connected = new Set();
  for (const relation of model.relations) {
    connected.add(relation.fromTable);
    connected.add(relation.toTable);
  }

  for (const table of model.tables) {
    const name = tableDisplayName(table);
    if (!table.name || !table.name.trim()) {
      issues.push(issue("error", "empty_table_name", {}, { type: "table", tableId: table.id }));
    } else if (RESERVED_WORDS.has(table.name.toUpperCase())) {
      issues.push(issue("warning", "reserved_keyword", { object: "table", name: table.name }, { type: "table", tableId: table.id }));
    }
    if (!table.columns.length) {
      issues.push(issue("warning", "empty_table", { table: name }, { type: "table", tableId: table.id }));
      continue;
    }
    if (!table.columns.some((column) => column.primaryKey)) {
      issues.push(issue("warning", "table_without_pk", { table: name }, { type: "table", tableId: table.id }));
    }
    const columnNames = new Map();
    for (const column of table.columns) {
      const lower = column.name.toLowerCase();
      columnNames.set(lower, (columnNames.get(lower) || 0) + 1);
      if (!column.name || !column.name.trim()) {
        issues.push(issue("error", "empty_column_name", { table: name }, { type: "column", tableId: table.id, columnId: column.id }));
      } else if (RESERVED_WORDS.has(column.name.toUpperCase())) {
        issues.push(
          issue(
            "warning",
            "reserved_keyword",
            { object: "column", name: column.name, table: name },
            { type: "column", tableId: table.id, columnId: column.id }
          )
        );
      }
      if (column.primaryKey && column.nullable) {
        issues.push(
          issue("warning", "pk_nullable", { table: name, column: column.name }, { type: "column", tableId: table.id, columnId: column.id })
        );
      }
      if (column.autoIncrement && !["INT", "BIGINT", "SMALLINT", "TINYINT", "DECIMAL"].includes(column.type)) {
        issues.push(
          issue("warning", "identity_type", { table: name, column: column.name }, { type: "column", tableId: table.id, columnId: column.id })
        );
      }
    }
    for (const [lower, count] of columnNames) {
      if (count > 1) {
        const column = table.columns.find((item) => item.name.toLowerCase() === lower);
        issues.push(
          issue(
            "error",
            "duplicate_column_name",
            { table: name, column: column?.name || lower },
            { type: "table", tableId: table.id, columnId: column?.id }
          )
        );
      }
    }
    if (!connected.has(table.id)) {
      issues.push(issue("info", "orphan_table", { table: name }, { type: "table", tableId: table.id }));
    }
  }

  for (const relation of model.relations) {
    const fromTable = model.tables.find((table) => table.id === relation.fromTable);
    const toTable = model.tables.find((table) => table.id === relation.toTable);
    if (!fromTable || !toTable) {
      issues.push(issue("error", "invalid_fk_reference", {}, { type: "relation", relationId: relation.id }));
      continue;
    }
    const fromColumns = relation.fromColumns
      .map((id) => fromTable.columns.find((column) => column.id === id))
      .filter(Boolean);
    const toColumns = relation.toColumns
      .map((id) => toTable.columns.find((column) => column.id === id))
      .filter(Boolean);
    const invalid =
      !fromColumns.length ||
      !toColumns.length ||
      fromColumns.length !== toColumns.length ||
      fromColumns.length !== relation.fromColumns.length ||
      toColumns.length !== relation.toColumns.length;
    if (invalid) {
      issues.push(
        issue(
          "error",
          "invalid_fk_reference",
          { constraint: relation.constraintName || `${fromTable.name} → ${toTable.name}` },
          { type: "relation", relationId: relation.id }
        )
      );
      continue;
    }
    for (let index = 0; index < fromColumns.length; index += 1) {
      const fromColumn = fromColumns[index];
      const toColumn = toColumns[index];
      const allowed = TYPE_COMPATIBILITY[toColumn.type];
      if (allowed && !allowed.includes(fromColumn.type)) {
        issues.push(
          issue(
            "warning",
            "fk_type_mismatch",
            {
              constraint: relation.constraintName || "",
              from: `${fromTable.name}.${fromColumn.name}`,
              to: `${toTable.name}.${toColumn.name}`,
              fromType: fromColumn.type,
              toType: toColumn.type
            },
            { type: "relation", relationId: relation.id }
          )
        );
      }
    }
    if (relation.fromTable === relation.toTable && relation.fromColumns.some((id) => relation.toColumns.includes(id))) {
      issues.push(issue("warning", "self_relation_without_distinct_columns", {}, { type: "relation", relationId: relation.id }));
    }
  }
  return issues;
}

export function validateForDialect(model, dialect) {
  const issues = validateModel(model);
  try {
    const generated = generateSql(model, dialect, { header: false });
    for (const warning of generated.warnings) {
      const targetTable = warning.table ? model.tables.find((table) => table.name === warning.table) : null;
      const targetColumn =
        targetTable && warning.column ? targetTable.columns.find((column) => column.name === warning.column) : null;
      issues.push(
        issue(
          warning.severity || "warning",
          warning.code,
          { ...warning },
          {
            type: targetColumn ? "column" : targetTable ? "table" : "model",
            tableId: targetTable?.id,
            columnId: targetColumn?.id
          }
        )
      );
    }
  } catch (error) {
    issues.push(issue("error", "export_failed", { reason: String(error?.message || error) }, { type: "model" }));
  }
  return issues;
}

export function summarizeIssues(issues) {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const item of issues) counts[item.severity] = (counts[item.severity] || 0) + 1;
  return counts;
}
