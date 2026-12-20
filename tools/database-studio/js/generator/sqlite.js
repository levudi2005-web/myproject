// SQLite SQL generator.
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

export const id = "sqlite";
export const label = "SQLite";

function quote(name) {
  return quoteWith(name, "\"");
}

function typeSql(column, ctx) {
  const { warnings, table, modelDialect } = ctx;
  const warn = (code) => addWarning(warnings, code, { table: table.name, column: column.name, type: column.type });
  const original = String(column.originalType || "");
  // Same-dialect export keeps SQLite's declared type names where they are valid.
  if (modelDialect === "sqlite" && /^[A-Za-z][A-Za-z0-9_ ]*$/i.test(original)) {
    if (["VARCHAR", "NVARCHAR", "CHAR", "NCHAR"].includes(original.toUpperCase())) {
      return column.length !== null ? `${original}(${column.length})` : original;
    }
    if (original.toUpperCase() === "DECIMAL" || original.toUpperCase() === "NUMERIC") {
      if (column.precision !== null) {
        return `${original}(${column.precision}${column.scale !== null ? `,${column.scale}` : ""})`;
      }
      return original;
    }
    return original;
  }
  switch (column.type) {
    case "INT":
    case "SMALLINT":
    case "TINYINT":
    case "BIGINT":
      return "INTEGER";
    case "DECIMAL":
      return "NUMERIC";
    case "FLOAT":
    case "DOUBLE":
      return "REAL";
    case "VARCHAR":
    case "NVARCHAR":
    case "CHAR":
    case "NCHAR":
    case "TEXT":
    case "TINYTEXT":
    case "MEDIUMTEXT":
    case "LONGTEXT":
      return "TEXT";
    case "BOOLEAN":
      warn("boolean_to_integer");
      return "INTEGER";
    case "DATE":
    case "TIME":
    case "DATETIME":
    case "TIMESTAMP":
      warn("datetime_to_text");
      return "TEXT";
    case "TIMETZ":
    case "TIMESTAMPTZ":
      warn("datetime_to_text");
      warn("timezone_dropped");
      return "TEXT";
    case "BLOB":
    case "VARBINARY":
    case "BINARY":
      return "BLOB";
    case "UUID":
    case "JSON":
    case "ENUM":
    case "SET":
    case "XML":
    case "INTERVAL":
      warn("type_mapped");
      return "TEXT";
    default:
      return column.type;
  }
}

function isIntegerAffinity(column) {
  return ["INT", "SMALLINT", "TINYINT", "BIGINT"].includes(column.type);
}

function columnSql(table, column, ctx) {
  const pkColumns = table.columns.filter((item) => item.primaryKey);
  const singlePk = pkColumns.length === 1 && pkColumns[0].id === column.id;
  const integerPk = singlePk && isIntegerAffinity(column);
  const parts = [quote(column.name)];
  if (column.autoIncrement && !integerPk) {
    addWarning(ctx.warnings, "sqlite_autoincrement_ignored", { table: table.name, column: column.name });
  }
  if (integerPk) {
    parts.push("INTEGER");
    parts.push(column.autoIncrement ? "PRIMARY KEY AUTOINCREMENT" : "PRIMARY KEY");
    ctx.inlinePrimaryKey = true;
  } else {
    parts.push(typeSql(column, ctx));
  }
  if (!column.nullable && !integerPk) parts.push("NOT NULL");
  if (column.unique && !column.primaryKey) parts.push("UNIQUE");
  const defaultValue = formatDefaultExpression(column.defaultValue, ctx.modelDialect, id, ctx.warnings, {
    table: table.name,
    column: column.name
  });
  if (defaultValue !== null && !integerPk) parts.push(`DEFAULT ${defaultValue}`);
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

  if (includeSchema && (model.meta?.schemas || []).length) {
    addWarning(warnings, "schema_create_not_supported", { dialect: id });
  }

  for (const table of model.tables) {
    const ctx = { warnings, table, modelDialect: model.dialect };
    const lines = [];
    for (const column of table.columns) lines.push(`  ${columnSql(table, column, ctx)}`);
    const pkColumns = table.columns.filter((column) => column.primaryKey).map((column) => quote(column.name));
    if (pkColumns.length && !ctx.inlinePrimaryKey) lines.push(`  PRIMARY KEY (${pkColumns.join(", ")})`);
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
      const clause = foreignKeyClause(relation, table, target, warnings);
      if (clause) lines.push(`  ${clause}`);
    }
    if (table.note) addWarning(warnings, "note_not_exported", { table: table.name, target: "table" });
    const tableName = qualifiedName(table, quote, { includeSchema, warnings, dialect: id });
    statements.push(`CREATE TABLE ${tableName} (\n${lines.join(",\n")}\n);`);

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

  const header = options.header === false ? "" : buildHeader(label, model);
  return { sql: joinSql([header, ...statements]), warnings };
}
