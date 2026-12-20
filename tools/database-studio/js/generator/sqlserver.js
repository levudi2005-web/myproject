// Microsoft SQL Server SQL generator.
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

export const id = "sqlserver";
export const label = "Microsoft SQL Server";

function quote(name) {
  return quoteWith(name, "]", "[", "]");
}

function typeSql(column, ctx) {
  const { warnings, table, modelDialect } = ctx;
  const length = column.length !== null && column.length !== undefined ? column.length : null;
  const precision = column.precision !== null && column.precision !== undefined ? column.precision : null;
  const scale = column.scale !== null && column.scale !== undefined ? column.scale : null;
  const numericArgs = precision !== null ? `(${precision}${scale !== null ? `,${scale}` : ""})` : "";
  const warn = (code) => addWarning(warnings, code, { table: table.name, column: column.name, type: column.type });
  const original = String(column.originalType || "").toUpperCase();

  if (column.type === "TIMESTAMP" && modelDialect === "sqlserver" && original === "TIMESTAMP") {
    return "ROWVERSION";
  }

  switch (column.type) {
    case "INT":
      return "INT";
    case "SMALLINT":
      return "SMALLINT";
    case "TINYINT":
      return "TINYINT";
    case "BIGINT":
      return "BIGINT";
    case "DECIMAL":
      return `DECIMAL${numericArgs}`;
    case "FLOAT":
      return "FLOAT";
    case "DOUBLE":
      warn("type_mapped");
      return "FLOAT";
    case "VARCHAR":
      if (length === null) {
        warn("length_defaulted");
        return "VARCHAR(255)";
      }
      return `VARCHAR(${length})`;
    case "NVARCHAR":
      return length === null ? "NVARCHAR(MAX)" : `NVARCHAR(${length})`;
    case "CHAR":
      return `CHAR(${length ?? 1})`;
    case "NCHAR":
      return `NCHAR(${length ?? 1})`;
    case "TEXT":
    case "TINYTEXT":
    case "MEDIUMTEXT":
    case "LONGTEXT":
      warn("type_mapped");
      return "NVARCHAR(MAX)";
    case "BOOLEAN":
      if (modelDialect === "sqlserver" && original === "BIT") return "BIT";
      warn("boolean_to_bit");
      return "BIT";
    case "DATE":
      return "DATE";
    case "TIME":
      return scale !== null ? `TIME(${scale})` : "TIME";
    case "TIMETZ":
      warn("timezone_dropped");
      return "TIME";
    case "DATETIME":
      return scale !== null ? `DATETIME2(${scale})` : "DATETIME2";
    case "TIMESTAMP":
      return scale !== null ? `DATETIME2(${scale})` : "DATETIME2";
    case "TIMESTAMPTZ":
      return "DATETIMEOFFSET";
    case "BLOB":
      return "VARBINARY(MAX)";
    case "VARBINARY":
      return length === null ? "VARBINARY(MAX)" : `VARBINARY(${length})`;
    case "BINARY":
      return `BINARY(${length ?? 1})`;
    case "UUID":
      return "UNIQUEIDENTIFIER";
    case "JSON":
      warn("type_mapped");
      return "NVARCHAR(MAX)";
    case "ENUM":
    case "SET":
      warn("type_mapped");
      return "NVARCHAR(255)";
    case "XML":
      return "XML";
    case "INTERVAL":
      warn("type_mapped");
      return "VARCHAR(64)";
    default:
      return column.type;
  }
}

function numericIdentity(column) {
  if (["INT", "SMALLINT", "TINYINT", "BIGINT"].includes(column.type)) return true;
  return column.type === "DECIMAL" && (column.scale === null || column.scale === 0);
}

function columnSql(table, column, ctx) {
  const parts = [quote(column.name), typeSql(column, ctx)];
  let identity = "";
  if (column.autoIncrement) {
    if (numericIdentity(column)) identity = "IDENTITY(1,1)";
    else addWarning(ctx.warnings, "identity_requires_integer", { table: table.name, column: column.name });
  }
  if (identity) parts.push(identity);
  if (!column.nullable && !identity) parts.push("NOT NULL");
  if (column.unique && !column.primaryKey) parts.push("UNIQUE");
  const defaultValue = formatDefaultExpression(column.defaultValue, ctx.modelDialect, id, ctx.warnings, {
    table: table.name,
    column: column.name
  });
  if (defaultValue !== null && !identity) parts.push(`DEFAULT ${defaultValue}`);
  return parts.join(" ");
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

  if (includeSchema && (model.meta?.schemas || []).length) {
    addWarning(warnings, "schema_create_not_supported", { dialect: id });
  }

  for (const table of model.tables) {
    const ctx = { warnings, table, modelDialect: model.dialect };
    const lines = table.columns.map((column) => `  ${columnSql(table, column, ctx)}`);
    const pkColumns = table.columns.filter((column) => column.primaryKey).map((column) => quote(column.name));
    if (pkColumns.length) lines.push(`  CONSTRAINT ${quote(`PK_${table.name}`)} PRIMARY KEY (${pkColumns.join(", ")})`);
    for (const index of table.indexes) {
      if (!index.unique) continue;
      const columns = index.columns
        .map((columnId) => table.columns.find((column) => column.id === columnId))
        .filter(Boolean)
        .map((column) => quote(column.name));
      if (!columns.length) continue;
      const name = indexNameFor(table, index, quote);
      lines.push(`  CONSTRAINT ${quote(name)} UNIQUE (${columns.join(", ")})`);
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
    if (table.note) addWarning(warnings, "note_not_exported", { table: table.name, target: "table" });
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
    statements.push(`ALTER TABLE ${tableName} WITH CHECK ADD ${clause};`);
  }

  const header = options.header === false ? "" : buildHeader(label, model);
  return { sql: joinSql([header, ...statements]), warnings };
}
