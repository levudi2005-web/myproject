// Converts node-sql-parser AST nodes into the same normalized operations the
// built-in parser produces. Statements the converter does not fully understand
// throw so the adapter can fall back to the built-in parser.

import { buildType } from "./type-map.js";

function nodeName(node) {
  if (node === null || node === undefined) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeName).filter(Boolean).join(".");
  if (typeof node !== "object") return "";
  if (node.expr !== undefined) return nodeName(node.expr);
  if (node.type === "default" || node.type === "double_quote_string" || node.type === "single_quote_string") {
    return node.value === undefined || node.value === null ? "" : String(node.value);
  }
  if (typeof node.value === "string" || typeof node.value === "number") return String(node.value);
  if (node.column !== undefined && node.type === "column_ref") return nodeName(node.column);
  if (node.table !== undefined && node.type !== "column_ref") return nodeName(node.table);
  return "";
}

function columnRefName(ref) {
  if (!ref) return "";
  if (ref.column !== undefined) {
    const name = nodeName(ref.column);
    if (name) return name;
  }
  return nodeName(ref);
}

function tableOf(node) {
  const source = Array.isArray(node) ? node[0] : node;
  if (!source) return { schema: "", name: "" };
  if (typeof source === "string") return { schema: "", name: source };
  if (source.table !== undefined) {
    return { schema: String(source.db || source.schema || ""), name: nodeName(source.table) };
  }
  return { schema: String(source.db || source.schema || ""), name: nodeName(source) };
}

function quoteString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function formatAstValue(node) {
  if (node === null || node === undefined) return null;
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (Array.isArray(node)) return node.map(formatAstValue).filter((part) => part !== null).join(", ");
  if (typeof node !== "object") return null;
  switch (node.type) {
    case "default":
      return formatAstValue(node.value);
    case "number":
      return String(node.value);
    case "single_quote_string":
    case "double_quote_string":
    case "string":
      return quoteString(node.value ?? "");
    case "bool":
      return node.value === true || node.value === "true" || node.value === 1 ? "TRUE" : "FALSE";
    case "null":
      return "NULL";
    case "function":
    case "aggr_func": {
      const name =
        typeof node.name === "string"
          ? node.name
          : node.name && Array.isArray(node.name.name)
            ? node.name.name.map((part) => part.value ?? part).join(".")
            : node.name && node.name.value
              ? node.name.value
              : "";
      const args = node.args && Array.isArray(node.args.value) ? node.args.value.map(formatAstValue) : [];
      return `${name}(${args.filter((arg) => arg !== null).join(", ")})`;
    }
    case "expr": {
      const left = formatAstValue(node.left);
      const right = formatAstValue(node.right);
      if (left !== null && right !== null && node.operator) return `${left} ${node.operator} ${right}`;
      return left ?? right;
    }
    case "unary_expr": {
      const inner = formatAstValue(node.expr);
      return inner === null ? null : `${node.operator || ""}${inner}`;
    }
    case "parentheses": {
      const inner = formatAstValue(node.expr);
      return inner === null ? null : `(${inner})`;
    }
    case "cast": {
      const inner = formatAstValue(node.expr);
      const target = Array.isArray(node.target) && node.target[0] ? node.target[0].dataType : "";
      return inner === null ? null : `${inner}::${target}`;
    }
    case "expr_list":
      return Array.isArray(node.value) ? node.value.map(formatAstValue).join(", ") : null;
    case "origin":
      return node.value === undefined ? null : String(node.value);
    case "column_ref":
      return columnRefName(node);
    default:
      if (node.value !== undefined && (typeof node.value === "string" || typeof node.value === "number")) {
        return String(node.value);
      }
      return null;
  }
}

function actionName(value) {
  const raw = typeof value === "string" ? value : value && value.value !== undefined ? value.value : "";
  const upper = String(raw || "").trim().toUpperCase().replace(/\s+/g, " ");
  return ["CASCADE", "SET NULL", "RESTRICT", "NO ACTION", "SET DEFAULT"].includes(upper) ? upper : "";
}

function convertReference(reference) {
  if (!reference) return null;
  const table = tableOf(reference.table);
  const columns = (reference.definition || []).map(columnRefName).filter(Boolean);
  let onDelete = "";
  let onUpdate = "";
  for (const action of reference.on_action || []) {
    const type = String(action.type || "").toLowerCase();
    if (type === "on delete") onDelete = actionName(action.value);
    if (type === "on update") onUpdate = actionName(action.value);
  }
  return { refTable: table, refColumns: columns, onDelete, onUpdate };
}

function convertConstraint(def) {
  const type = String(def.constraint_type || "").toLowerCase();
  const name = nodeName(def.constraint || def.index || "");
  const columns = (def.definition || []).map(columnRefName).filter(Boolean);
  if (type.includes("primary key")) return { kind: "primaryKey", name, columns };
  if (type.includes("unique")) return { kind: "unique", name, columns };
  if (type.includes("foreign key")) {
    const reference = convertReference(def.reference_definition);
    if (!reference) return null;
    return { kind: "foreignKey", name, columns, ...reference };
  }
  if (type.includes("check")) {
    const expression = typeof def.definition === "string" ? def.definition : formatAstValue(def.definition);
    return expression ? { kind: "check", name, expression } : null;
  }
  return null;
}

function buildColumnFields(entry, dialect) {
  const definition = entry.definition || {};
  const columnNode = entry.column;
  const name = columnNode && columnNode.column !== undefined ? columnRefName(columnNode) : columnRefName(entry);
  if (!name) throw new Error("Column definition without a name");

  let typeName = String(definition.dataType || "VARCHAR");
  const isArray = typeName.endsWith("[]");
  if (isArray) typeName = typeName.slice(0, -2);
  const suffix = [];
  if (Array.isArray(definition.suffix)) {
    for (const item of definition.suffix) {
      if (typeof item === "string") suffix.push(item);
      else if (item && item.value) suffix.push(String(item.value));
    }
  } else if (typeof definition.suffix === "string" && definition.suffix) {
    suffix.push(definition.suffix);
  }
  let argTokens = [];
  if (definition.length !== undefined && definition.length !== null) {
    argTokens.push({ type: "number", value: String(definition.length), raw: String(definition.length) });
    if (definition.scale !== undefined && definition.scale !== null) {
      argTokens.push({ type: "number", value: String(definition.scale), raw: String(definition.scale) });
    }
  } else if (definition.scale !== undefined && definition.scale !== null) {
    argTokens.push({ type: "number", value: String(definition.scale), raw: String(definition.scale) });
  }
  let typeInfo;
  if (typeName.toUpperCase() === "ENUM" || typeName.toUpperCase() === "SET") {
    const values =
      definition.expr && Array.isArray(definition.expr.value)
        ? definition.expr.value.map((item) => item.value ?? "").filter((item) => item !== "")
        : [];
    const args = values.map((value) => ({ type: "string", value, raw: quoteString(value) }));
    typeInfo = buildType(typeName, args, dialect);
  } else {
    typeInfo = buildType([typeName, ...suffix].join(" "), argTokens, dialect);
  }
  if (isArray) typeInfo.originalType = `${typeInfo.originalType}[]`;

  const notNull = Boolean(entry.nullable && (entry.nullable.type === "not null" || entry.nullable.value === "not null"));
  const primaryKey = Boolean(entry.primary_key);
  const generatedIdentity = Boolean(
    entry.generated_by_default &&
      /as\s+identity/i.test(String(entry.generated_by_default.value || entry.generated_by_default.type || ""))
  );
  const autoIncrement = Boolean(entry.auto_increment) || Boolean(typeInfo.serial) || generatedIdentity;

  const references = [];
  if (entry.reference_definition) {
    const reference = convertReference(entry.reference_definition);
    if (reference) references.push(reference);
  }

  let note = "";
  if (entry.comment && typeof entry.comment === "object" && entry.comment.value !== undefined) {
    note = String(entry.comment.value);
  }

  return {
    name,
    type: typeInfo.type,
    length: typeInfo.length,
    precision: typeInfo.precision,
    scale: typeInfo.scale,
    originalType: typeInfo.originalType,
    nullable: primaryKey ? false : !notNull,
    primaryKey,
    unique: entry.unique === "unique" || entry.unique === true,
    autoIncrement,
    defaultValue: entry.default_val ? formatAstValue(entry.default_val) : null,
    note,
    references
  };
}

function columnFieldsToOps(fields, table) {
  const operations = [{ op: "addColumn", table, column: fields }];
  for (const reference of fields.references || []) {
    operations.push({
      op: "addForeignKey",
      table,
      columns: [fields.name],
      refTable: reference.refTable,
      refColumns: reference.refColumns,
      name: reference.name || "",
      onDelete: reference.onDelete,
      onUpdate: reference.onUpdate
    });
  }
  return operations;
}

function convertCreateTable(ast, dialect) {
  const tableName = tableOf(ast.table);
  if (!tableName.name) throw new Error("Table name missing");
  const spec = {
    op: "createTable",
    table: {
      schema: tableName.schema,
      name: tableName.name,
      note: "",
      columns: [],
      primaryKeys: [],
      uniques: [],
      foreignKeys: [],
      indexes: [],
      checks: []
    }
  };
  const definitions = ast.create_definitions || [];
  if (!definitions.length) throw new Error("No column definitions");
  for (const definition of definitions) {
    if (definition.resource === "column") {
      const column = buildColumnFields(definition, dialect);
      spec.table.columns.push(column);
      if (column.primaryKey) spec.table.primaryKeys.push(column.name);
      for (const reference of column.references || []) {
        spec.table.foreignKeys.push({
          name: reference.name || "",
          columns: [column.name],
          refTable: reference.refTable,
          refColumns: reference.refColumns,
          onDelete: reference.onDelete,
          onUpdate: reference.onUpdate
        });
      }
    } else if (definition.resource === "constraint") {
      const constraint = convertConstraint(definition);
      if (!constraint) continue;
      if (constraint.kind === "primaryKey") spec.table.primaryKeys.push(...constraint.columns);
      else if (constraint.kind === "unique") {
        spec.table.uniques.push({ name: constraint.name, columns: constraint.columns });
      } else if (constraint.kind === "foreignKey") {
        spec.table.foreignKeys.push({
          name: constraint.name,
          columns: constraint.columns,
          refTable: constraint.refTable,
          refColumns: constraint.refColumns,
          onDelete: constraint.onDelete,
          onUpdate: constraint.onUpdate
        });
      } else if (constraint.kind === "check") {
        spec.table.checks.push({ name: constraint.name, expression: constraint.expression });
      }
    } else if (definition.resource === "index") {
      const columns = (definition.definition || []).map(columnRefName).filter(Boolean);
      if (columns.length) {
        spec.table.indexes.push({
          name: nodeName(definition.index || ""),
          columns,
          unique: String(definition.index_type || "").toLowerCase() === "unique"
        });
      }
    }
  }
  if (!spec.table.columns.length) throw new Error("No columns parsed");
  return [spec];
}

function convertCreateIndex(ast, diagnostics) {
  const table = tableOf(ast.table);
  const indexName = nodeName(ast.index && ast.index.name !== undefined ? ast.index.name : ast.index);
  const columns = [];
  let skippedExpression = false;
  for (const entry of ast.index_columns || []) {
    if (entry && entry.type === "column_ref") {
      const name = columnRefName(entry);
      if (name) columns.push(name);
      else skippedExpression = true;
    } else if (
      entry &&
      (entry.type === "double_quote_string" || entry.type === "single_quote_string") &&
      typeof entry.value === "string"
    ) {
      columns.push(entry.value);
    } else {
      skippedExpression = true;
    }
  }
  if (!columns.length) {
    diagnostics.push({ severity: "warning", code: "index_expression_skipped", index: indexName });
    return [];
  }
  if (skippedExpression) {
    diagnostics.push({ severity: "warning", code: "index_expression_part_skipped", index: indexName });
  }
  return [
    {
      op: "addIndex",
      table,
      index: { name: indexName, columns, unique: String(ast.index_type || "").toLowerCase() === "unique" }
    }
  ];
}

function convertAlter(ast, dialect, diagnostics) {
  const table = tableOf(ast.table);
  const operations = [];
  for (const expr of ast.expr || []) {
    const action = String(expr.action || "").toLowerCase();
    if (action === "add") {
      if (expr.resource === "column") {
        operations.push(...columnFieldsToOps(buildColumnFields(expr, dialect), table));
        continue;
      }
      if (expr.resource === "constraint") {
        const constraint = convertConstraint(expr.create_definitions || expr);
        if (!constraint) continue;
        if (constraint.kind === "primaryKey") {
          operations.push({ op: "addPrimaryKey", table, columns: constraint.columns, name: constraint.name });
        } else if (constraint.kind === "unique") {
          operations.push({ op: "addUnique", table, columns: constraint.columns, name: constraint.name });
        } else if (constraint.kind === "foreignKey") {
          operations.push({
            op: "addForeignKey",
            table,
            columns: constraint.columns,
            refTable: constraint.refTable,
            refColumns: constraint.refColumns,
            name: constraint.name,
            onDelete: constraint.onDelete,
            onUpdate: constraint.onUpdate
          });
        } else if (constraint.kind === "check") {
          operations.push({ op: "addCheck", table, check: { name: constraint.name, expression: constraint.expression } });
        }
        continue;
      }
      if (expr.resource === "index") {
        const columns = (expr.definition || []).map(columnRefName).filter(Boolean);
        if (columns.length) {
          operations.push({
            op: "addIndex",
            table,
            index: {
              name: nodeName(expr.index || ""),
              columns,
              unique: String(expr.index_type || "").toLowerCase() === "unique"
            }
          });
        }
        continue;
      }
      throw new Error("Unsupported ALTER TABLE ADD action");
    }
    if (action === "drop") {
      if (expr.resource === "column") {
        operations.push({ op: "dropColumn", table, column: columnRefName(expr.column) });
        continue;
      }
      if (expr.resource === "index") {
        operations.push({ op: "dropIndex", table, name: nodeName(expr.index || "") });
        continue;
      }
      if (expr.resource === "key") {
        const keyword = String(expr.keyword || "").toLowerCase();
        const keyName = nodeName(expr.key || "");
        if (keyword.includes("primary")) operations.push({ op: "dropPrimaryKey", table });
        else if (keyword.includes("foreign")) operations.push({ op: "dropConstraint", table, name: keyName });
        else operations.push({ op: "dropIndex", table, name: keyName });
        continue;
      }
      if (expr.resource === "constraint") {
        operations.push({ op: "dropConstraint", table, name: nodeName(expr.constraint || "") });
        continue;
      }
      throw new Error("Unsupported ALTER TABLE DROP action");
    }
    if (action === "alter") {
      const column = columnRefName(expr.column);
      const changes = {};
      if (expr.definition && expr.definition.dataType) {
        const fields = buildColumnFields({ ...expr, column: expr.column }, dialect);
        Object.assign(changes, {
          type: fields.type,
          length: fields.length,
          precision: fields.precision,
          scale: fields.scale,
          originalType: fields.originalType
        });
      }
      if (expr.nullable) changes.nullable = expr.nullable.action === "drop";
      if (expr.default_val) {
        const kind = String(expr.default_val.type || "").toLowerCase();
        changes.defaultValue = kind === "drop default" ? null : formatAstValue(expr.default_val);
      }
      if (expr.auto_increment !== undefined) changes.autoIncrement = Boolean(expr.auto_increment);
      operations.push({ op: "alterColumn", table, column, changes });
      continue;
    }
    if (action === "modify") {
      const fields = buildColumnFields(expr, dialect);
      operations.push({ op: "alterColumn", table, column: fields.name, changes: fields });
      continue;
    }
    if (action === "change") {
      const oldName = columnRefName(expr.old_column);
      const fields = buildColumnFields(expr, dialect);
      operations.push({ op: "alterColumn", table, column: oldName, renameTo: fields.name, changes: fields });
      continue;
    }
    if (action === "rename") {
      if (expr.resource === "table") {
        operations.push({ op: "renameTable", table, to: nodeName(expr.table) });
        continue;
      }
      if (expr.resource === "column") {
        operations.push({
          op: "renameColumn",
          table,
          from: columnRefName(expr.old_column),
          to: columnRefName(expr.column)
        });
        continue;
      }
    }
    diagnostics.push({ severity: "warning", code: "unsupported_alter_action", action });
  }
  return operations;
}

export function convertNspAst(ast, dialect) {
  const node = Array.isArray(ast) ? ast[0] : ast;
  if (!node || typeof node !== "object") throw new Error("Empty AST");
  const diagnostics = [];
  if (node.type === "create") {
    const keyword = String(node.keyword || "").toLowerCase();
    if (keyword === "table") return { operations: convertCreateTable(node, dialect), diagnostics };
    if (keyword === "index") return { operations: convertCreateIndex(node, diagnostics), diagnostics };
    if (keyword === "database" || keyword === "schema") {
      const name = nodeName(node.db || node.schema || node.database || "");
      if (!name) throw new Error("Schema name missing");
      return { operations: [{ op: "createSchema", name }], diagnostics };
    }
    throw new Error(`Unsupported CREATE ${keyword}`);
  }
  if (node.type === "alter") {
    return { operations: convertAlter(node, dialect, diagnostics), diagnostics };
  }
  throw new Error(`Unsupported statement type ${node.type}`);
}
