// MariaDB SQL generator.
import {
  addWarning,
  buildHeader,
  formatDefaultExpression,
  qualifiedName,
  referentialActionSql,
  indexNameFor,
  joinSql,
  quoteWith
} from "./common.js";

export const id = "mariadb";
export const label = "MariaDB";

function quote(name) {
  return quoteWith(name, "`");
}

function typeSql(column, ctx) {
  const { warnings, table, modelDialect } = ctx;
  const original = String(column.originalType || "").toUpperCase();
  const unsigned =
    (modelDialect === "mysql" || modelDialect === "mariadb") && original.includes("UNSIGNED") ? " UNSIGNED" : "";
  const length = column.length !== null && column.length !== undefined ? column.length : null;
  const precision = column.precision !== null && column.precision !== undefined ? column.precision : null;
  const scale = column.scale !== null && column.scale !== undefined ? column.scale : null;
  const numericArgs = precision !== null ? `(${precision}${scale !== null ? `,${scale}` : ""})` : "";
  const warn = (code) => addWarning(warnings, code, { table: table.name, column: column.name, type: column.type });

  switch (column.type) {
    case "INT":
      return `INT${length !== null ? `(${length})` : ""}${unsigned}`;
    case "SMALLINT":
      return `SMALLINT${unsigned}`;
    case "TINYINT":
      return `TINYINT${length !== null ? `(${length})` : ""}${unsigned}`;
    case "BIGINT":
      return `BIGINT${unsigned}`;
    case "DECIMAL":
      return `DECIMAL${numericArgs}`;
    case "FLOAT":
      return "FLOAT";
    case "DOUBLE":
      return "DOUBLE";
    case "VARCHAR":
      if (length === null) warn("length_defaulted");
      return `VARCHAR(${length ?? 255})`;
    case "NVARCHAR":
      if (length === null) warn("length_defaulted");
      return `NVARCHAR(${length ?? 255})`;
    case "CHAR":
      return `CHAR(${length ?? 1})`;
    case "NCHAR":
      return `NCHAR(${length ?? 1})`;
    case "TEXT":
    case "TINYTEXT":
    case "MEDIUMTEXT":
    case "LONGTEXT":
      return column.type;
    case "BOOLEAN":
      return "BOOLEAN";
    case "DATE":
      return "DATE";
    case "TIME":
      return "TIME";
    case "TIMETZ":
      warn("timezone_dropped");
      return "TIME";
    case "DATETIME":
      return `DATETIME${scale !== null ? `(${scale})` : ""}`;
    case "TIMESTAMP":
      return `TIMESTAMP${scale !== null ? `(${scale})` : ""}`;
    case "TIMESTAMPTZ":
      warn("timezone_dropped");
      return `TIMESTAMP${scale !== null ? `(${scale})` : ""}`;
    case "BLOB":
      return "LONGBLOB";
    case "VARBINARY":
      return `VARBINARY(${length ?? 255})`;
    case "BINARY":
      return `BINARY(${length ?? 1})`;
    case "UUID":
      warn("type_mapped");
      return "CHAR(36)";
    case "JSON":
      return "JSON";
    case "ENUM":
    case "SET":
      if ((modelDialect === "mysql" || modelDialect === "mariadb") && /^(ENUM|SET)\s*\(/i.test(original)) {
        return column.originalType;
      }
      warn("type_mapped");
      return "VARCHAR(255)";
    case "XML":
      warn("type_mapped");
      return "LONGTEXT";
    case "INTERVAL":
      warn("type_mapped");
      return "VARCHAR(64)";
    default:
      return column.type;
  }
}

function identityFor(column, ctx) {
  if (!column.autoIncrement) return "";
  const numeric = ["INT", "SMALLINT", "TINYINT", "BIGINT"].includes(column.type);
  if (!numeric) {
    addWarning(ctx.warnings, "identity_requires_integer", { table: ctx.table.name, column: column.name });
    return "";
  }
  return "AUTO_INCREMENT";
}

function columnSql(table, column, ctx) {
  const parts = [quote(column.name), typeSql(column, ctx)];
  const identity = identityFor(column, ctx);
  if (identity) parts.push(identity);
  if (!column.nullable || column.primaryKey) parts.push("NOT NULL");
  if (column.unique && !column.primaryKey) parts.push("UNIQUE");
  const defaultValue = formatDefaultExpression(column.defaultValue, ctx.modelDialect, id, ctx.warnings, {
    table: table.name,
    column: column.name
  });
  if (defaultValue !== null) parts.push(`DEFAULT ${defaultValue}`);
  if (column.note) parts.push(`COMMENT ${quoteString(column.note)}`);
  return parts.join(" ");
}

function quoteString(value) {
  return `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
}

function foreignKeyClause(relation, table, target, warnings) {
  const fromCols = relation.fromColumns
    .map((columnId) => table.columns.find((column) => column.id === columnId))
    .filter(Boolean)
    .map((column) => quote(column.name));
  const toCols = relation.toColumns
    .map((columnId) => target.columns.find((column) => column.id === columnId))
    .filter(Boolean)
    .map((column) => quote(column.name));
  if (!fromCols.length || !toCols.length || fromCols.length !== toCols.length) {
    addWarning(warnings, "invalid_relation", { table: table.name, relation: relation.id });
    return "";
  }
  const name = relation.constraintName || `fk_${table.name}_${target.name}`;
  const onDelete = referentialActionSql(relation.onDelete, id, warnings, {
    table: table.name,
    constraint: name,
    kind: "delete"
  });
  const onUpdate = referentialActionSql(relation.onUpdate, id, warnings, {
    table: table.name,
    constraint: name,
    kind: "update"
  });
  return `CONSTRAINT ${quote(name)} FOREIGN KEY (${fromCols.join(", ")}) REFERENCES ${qualifiedName(target, quote, { dialect: id })} (${toCols.join(", ")})${onDelete ? ` ON DELETE ${onDelete}` : ""}${onUpdate ? ` ON UPDATE ${onUpdate}` : ""}`;
}

export function generateSql(model, options = {}) {
  const warnings = [];
  const statements = [];
  const includeSchema = options.includeSchema !== false;
  const tableById = new Map(model.tables.map((table) => [table.id, table]));
  const created = new Set();
  const deferred = [];

  if (includeSchema) {
    for (const schema of model.meta?.schemas || []) {
      statements.push(`CREATE SCHEMA IF NOT EXISTS ${quote(schema)};`);
    }
  }

  for (const table of model.tables) {
    const ctx = { warnings, table, modelDialect: model.dialect };
    const autoIncrementColumns = table.columns.filter((column) => column.autoIncrement);
    if (autoIncrementColumns.length > 1) {
      addWarning(warnings, "multiple_auto_increment", { table: table.name });
    }
    const lines = table.columns.map((column) => `  ${columnSql(table, column, ctx)}`);
    const pkColumns = table.columns.filter((column) => column.primaryKey).map((column) => quote(column.name));
    if (pkColumns.length) lines.push(`  PRIMARY KEY (${pkColumns.join(", ")})`);

    for (const index of table.indexes) {
      if (!index.unique) continue;
      const columns = index.columns
        .map((columnId) => table.columns.find((column) => column.id === columnId))
        .filter(Boolean)
        .map((column) => quote(column.name));
      if (!columns.length) continue;
      lines.push(`  UNIQUE KEY ${quote(indexNameFor(table, index, quote))} (${columns.join(", ")})`);
    }
    for (const check of table.checks) {
      if (!check.expression) continue;
      lines.push(`  ${check.name ? `CONSTRAINT ${quote(check.name)} ` : ""}CHECK (${check.expression})`);
    }
    for (const relation of model.relations.filter((item) => item.fromTable === table.id)) {
      const target = tableById.get(relation.toTable);
      if (!target) continue;
      if (target.id !== table.id && !created.has(target.id)) {
        deferred.push({ relation, table, target });
        continue;
      }
      const clause = foreignKeyClause(relation, table, target, warnings);
      if (clause) lines.push(`  ${clause}`);
    }

    const tableName = qualifiedName(table, quote, { includeSchema, warnings, dialect: id });
    statements.push(`CREATE TABLE ${tableName} (\n${lines.join(",\n")}\n);`);
    created.add(table.id);

    for (const index of table.indexes) {
      if (index.unique) continue;
      const columns = index.columns
        .map((columnId) => table.columns.find((column) => column.id === columnId))
        .filter(Boolean)
        .map((column) => quote(column.name));
      if (!columns.length) continue;
      statements.push(
        `CREATE INDEX ${quote(indexNameFor(table, index, quote))} ON ${tableName} (${columns.join(", ")});`
      );
    }
  }

  for (const { relation, table, target } of deferred) {
    const clause = foreignKeyClause(relation, table, target, warnings);
    if (!clause) continue;
    const tableName = qualifiedName(table, quote, { includeSchema, warnings, dialect: id });
    statements.push(`ALTER TABLE ${tableName} ADD ${clause};`);
  }

  const header = options.header === false ? "" : buildHeader(label, model);
  return { sql: joinSql([header, ...statements]), warnings };
}
