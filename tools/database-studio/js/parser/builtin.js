// Built-in DDL parser used for Oracle (not covered by node-sql-parser) and as a
// fallback whenever a library parser rejects or cannot normalize a statement.
// It produces normalized operations consumed by parser/index.js.

import { tokenize, SqlSyntaxError, readParenthesized, rawTokens } from "./tokenizer.js";
import { buildType } from "./type-map.js";

const TYPE_CONTINUATIONS = new Set([
  "PRECISION", "VARYING", "UNSIGNED", "SIGNED", "ZEROFILL", "WITHOUT", "WITH", "TIME", "ZONE", "LARGE",
  "OBJECT", "RAW", "DOUBLE", "INT", "INTEGER", "CHARACTER", "CHAR", "BYTE", "NATIONAL", "DAY", "SECOND",
  "YEAR", "MONTH", "TO"
]);

const CONSTRAINT_KEYWORDS = new Set([
  "NOT", "NULL", "PRIMARY", "UNIQUE", "DEFAULT", "REFERENCES", "CHECK", "CONSTRAINT", "AUTO_INCREMENT",
  "AUTOINCREMENT", "IDENTITY", "GENERATED", "COLLATE", "COMMENT", "CHARACTER", "CHARSET", "ON", "KEY",
  "ENCODE", "DISTKEY", "SORTKEY", "ENABLE", "DISABLE", "VALIDATE", "NOVALIDATE", "DEFERRABLE", "INITIALLY",
  "VISIBLE", "INVISIBLE", "STORED", "VIRTUAL", "MASKED", "ENCRYPT"
]);

const TABLE_CONSTRAINT_STARTERS = new Set([
  "CONSTRAINT", "PRIMARY", "UNIQUE", "FOREIGN", "CHECK", "INDEX", "KEY", "FULLTEXT", "SPATIAL", "EXCLUDE"
]);

const IGNORED_STATEMENTS = new Set([
  "SELECT", "INSERT", "UPDATE", "DELETE", "REPLACE", "MERGE", "CALL", "GRANT", "REVOKE", "ANALYZE", "VACUUM",
  "BEGIN", "COMMIT", "ROLLBACK", "START", "SAVEPOINT", "SET", "USE", "PRAGMA", "DELIMITER", "LOCK", "UNLOCK",
  "FLUSH", "TRUNCATE", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "WITH"
]);

const UNSUPPORTED_CREATE = new Set([
  "VIEW", "TRIGGER", "SEQUENCE", "FUNCTION", "PROCEDURE", "PACKAGE", "TYPE", "DATABASE", "EXTENSION", "USER",
  "ROLE", "TABLESPACE", "SYNONYM", "MATERIALIZED", "RULE", "DOMAIN", "AGGREGATE", "OPERATOR", "EVENT", "SERVER",
  "PUBLICATION", "SUBSCRIPTION", "POLICY"
]);

export class Cursor {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  get current() {
    return this.tokens[this.pos] || this.tokens[this.tokens.length - 1];
  }

  peek(offset = 0) {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)] || this.tokens[this.tokens.length - 1];
  }

  atEnd() {
    return this.pos >= this.tokens.length || this.current.type === "eof";
  }

  next() {
    const token = this.current;
    if (this.pos < this.tokens.length) this.pos += 1;
    return token;
  }

  isWord(word, offset = 0) {
    const token = this.peek(offset);
    return Boolean(token && token.type === "word" && !token.quoted && token.value.toUpperCase() === word);
  }

  matchWord(word) {
    if (this.isWord(word)) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  expectWord(word) {
    if (!this.matchWord(word)) throw new SqlSyntaxError(`Expected ${word}`, this.current);
  }

  isPunct(value, offset = 0) {
    const token = this.peek(offset);
    return Boolean(token && (token.type === "punct" || token.type === "op") && token.value === value);
  }

  matchPunct(value) {
    if (this.isPunct(value)) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  expectPunct(value) {
    if (!this.matchPunct(value)) throw new SqlSyntaxError(`Expected '${value}'`, this.current);
  }

  readIdentifier(what = "identifier") {
    const token = this.current;
    if (!token || token.type !== "word") {
      throw new SqlSyntaxError(`Expected ${what}`, token);
    }
    this.pos += 1;
    return { name: token.value, quoted: Boolean(token.quoted) };
  }

  readQualifiedName() {
    const parts = [this.readIdentifier("table name")];
    while (this.matchPunct(".")) {
      parts.push(this.readIdentifier("name"));
    }
    const last = parts[parts.length - 1];
    return {
      schema: parts.length > 1 ? parts[parts.length - 2].name : "",
      name: last.name,
      rawParts: parts.map((part) => part.name)
    };
  }
}

function splitTopLevel(tokens, separator = ",") {
  const groups = [];
  let current = [];
  let depth = 0;
  for (const token of tokens) {
    if (token.value === "(") depth += 1;
    if (token.value === ")") depth -= 1;
    if (depth === 0 && token.type === "punct" && token.value === separator) {
      if (current.length) groups.push(current);
      current = [];
      continue;
    }
    current.push(token);
  }
  if (current.length) groups.push(current);
  return groups;
}

function wordOf(token) {
  return token && token.type === "word" && !token.quoted ? token.value.toUpperCase() : "";
}

function parseColumnNameList(tokens) {
  const names = [];
  for (const group of splitTopLevel(tokens)) {
    const first = group[0];
    if (!first) continue;
    if (first.type === "word") names.push({ name: first.value, expression: false });
    else names.push({ name: rawTokens(group), expression: true });
  }
  return names;
}

function parseReferentialAction(cursor) {
  if (cursor.matchWord("SET")) {
    if (cursor.matchWord("NULL")) return "SET NULL";
    cursor.matchWord("DEFAULT");
    return "SET DEFAULT";
  }
  if (cursor.matchWord("NO")) {
    cursor.matchWord("ACTION");
    return "NO ACTION";
  }
  if (cursor.matchWord("CASCADE")) return "CASCADE";
  if (cursor.matchWord("RESTRICT")) return "RESTRICT";
  return "";
}

function parseReferenceTail(cursor) {
  const result = { onDelete: "", onUpdate: "" };
  while (!cursor.atEnd()) {
    if (cursor.isWord("ON") && cursor.isWord("DELETE", 1)) {
      cursor.pos += 2;
      result.onDelete = parseReferentialAction(cursor);
      continue;
    }
    if (cursor.isWord("ON") && cursor.isWord("UPDATE", 1)) {
      cursor.pos += 2;
      result.onUpdate = parseReferentialAction(cursor);
      continue;
    }
    if (cursor.matchWord("MATCH")) {
      cursor.next();
      continue;
    }
    if (cursor.matchWord("DEFERRABLE") || cursor.isWord("NOT") && cursor.isWord("DEFERRABLE", 1)) {
      if (cursor.isWord("DEFERRABLE")) cursor.next();
      else cursor.pos += 2;
      if (cursor.matchWord("INITIALLY")) cursor.next();
      continue;
    }
    if (cursor.isWord("NOT") && cursor.isWord("FOR", 1)) {
      cursor.pos += 2;
      if (cursor.isWord("REPLICATION")) cursor.next();
      continue;
    }
    if (cursor.matchWord("ENABLE") || cursor.matchWord("DISABLE") || cursor.matchWord("VALIDATE") || cursor.matchWord("NOVALIDATE")) {
      continue;
    }
    break;
  }
  return result;
}

function parseReferences(cursor) {
  cursor.expectWord("REFERENCES");
  const refTable = cursor.readQualifiedName();
  const columns = [];
  if (cursor.isPunct("(")) {
    const group = readParenthesized(cursor.tokens, cursor.pos);
    cursor.pos = group.next;
    for (const entry of parseColumnNameList(group.tokens)) columns.push(entry.name);
  }
  const tail = parseReferenceTail(cursor);
  return {
    refTable: { schema: refTable.schema, name: refTable.name },
    refColumns: columns,
    onDelete: tail.onDelete,
    onUpdate: tail.onUpdate
  };
}

function parseTypeSpec(cursor, dialect) {
  const first = cursor.readIdentifier("data type");
  const parts = [first.name];
  while (!cursor.atEnd()) {
    const token = cursor.current;
    if (token.type !== "word" || token.quoted) break;
    const up = token.value.toUpperCase();
    if (up === "CHARACTER" || up === "CHAR" || up === "CHARSET") {
      if (cursor.isWord("SET", 1)) break;
    }
    if ((up === "WITH" || up === "WITHOUT") && cursor.isWord("TIME", 1)) {
      parts.push(up);
      cursor.next();
      parts.push(cursor.next().value.toUpperCase());
      if (cursor.isWord("ZONE")) parts.push(cursor.next().value.toUpperCase());
      continue;
    }
    if (TYPE_CONTINUATIONS.has(up) && (up === "CHARACTER" || up === "CHAR" || !CONSTRAINT_KEYWORDS.has(up))) {
      parts.push(up);
      cursor.next();
      continue;
    }
    break;
  }
  let args = [];
  if (cursor.isPunct("(")) {
    const group = readParenthesized(cursor.tokens, cursor.pos);
    cursor.pos = group.next;
    args = group.tokens;
  }
  // Handle "TIMESTAMP(6) WITH TIME ZONE" where the timezone clause follows the precision.
  while (cursor.isWord("WITH") || cursor.isWord("WITHOUT")) {
    if (!cursor.isWord("TIME", 1)) break;
    parts.push(cursor.next().value.toUpperCase());
    parts.push(cursor.next().value.toUpperCase());
    if (cursor.isWord("ZONE")) parts.push(cursor.next().value.toUpperCase());
  }
  if (cursor.isWord("UNSIGNED") || cursor.isWord("SIGNED") || cursor.isWord("ZEROFILL")) {
    parts.push(cursor.next().value.toUpperCase());
  }
  const typeInfo = buildType(parts.join(" "), args, dialect);
  return typeInfo;
}

function skipAtomAndSuffix(cursor) {
  let text = "";
  if (cursor.isPunct("+") || cursor.isPunct("-")) text += cursor.next().value;
  const token = cursor.current;
  if (!token) return text;
  if (token.type === "punct" && token.value === "(") {
    const group = readParenthesized(cursor.tokens, cursor.pos);
    cursor.pos = group.next;
    return `${text}(${rawTokens(group.tokens)})`;
  }
  cursor.next();
  text += token.raw;
  if (token.type === "word" && cursor.isPunct("(")) {
    const group = readParenthesized(cursor.tokens, cursor.pos);
    cursor.pos = group.next;
    text += `(${rawTokens(group.tokens)})`;
  }
  return text;
}

function readDefaultExpression(cursor) {
  let text = skipAtomAndSuffix(cursor);
  while (!cursor.atEnd()) {
    if (cursor.isPunct("::")) {
      cursor.next();
      const typeToken = cursor.current;
      if (typeToken && typeToken.type === "word") {
        cursor.next();
        text += `::${typeToken.raw}`;
        while (cursor.isWord("VARYING") || cursor.isWord("PRECISION") || cursor.isWord("WITH") || cursor.isWord("WITHOUT")) {
          text += ` ${cursor.next().raw}`;
        }
        if (cursor.isPunct("(")) {
          const group = readParenthesized(cursor.tokens, cursor.pos);
          cursor.pos = group.next;
          text += `(${rawTokens(group.tokens)})`;
        }
      }
      continue;
    }
    if (cursor.isPunct("(")) {
      text += skipAtomAndSuffix(cursor);
      continue;
    }
    if (cursor.isPunct(".")) {
      cursor.next();
      text += `.${skipAtomAndSuffix(cursor)}`;
      continue;
    }
    if (cursor.isPunct("||") || cursor.isPunct("+") || cursor.isPunct("-")) {
      text += ` ${cursor.next().value} ${skipAtomAndSuffix(cursor)}`;
      continue;
    }
    break;
  }
  return text;
}

function withEof(tokens) {
  return tokens.concat([{ type: "eof", value: "", raw: "", line: tokens[tokens.length - 1]?.line || 1 }]);
}

function parseColumnSegment(tokens, dialect, diagnostics) {
  const cursor = new Cursor(withEof(tokens));
  const nameIdent = cursor.readIdentifier("column name");
  const typeInfo = parseTypeSpec(cursor, dialect);
  const column = {
    name: nameIdent.name,
    quoted: nameIdent.quoted,
    type: typeInfo.type,
    length: typeInfo.length,
    precision: typeInfo.precision,
    scale: typeInfo.scale,
    originalType: typeInfo.originalType,
    nullable: true,
    primaryKey: false,
    unique: false,
    autoIncrement: Boolean(typeInfo.serial),
    defaultValue: null,
    note: "",
    references: [],
    checks: []
  };
  let pendingName = "";
  while (!cursor.atEnd()) {
    if (cursor.matchWord("CONSTRAINT")) {
      pendingName = cursor.readIdentifier("constraint name").name;
      continue;
    }
    if (cursor.isWord("PRIMARY") && cursor.isWord("KEY", 1)) {
      cursor.pos += 2;
      column.primaryKey = true;
      column.nullable = false;
      while (cursor.isWord("ASC") || cursor.isWord("DESC") || cursor.isWord("CLUSTERED") || cursor.isWord("NONCLUSTERED") || cursor.isWord("AUTOINCREMENT")) {
        if (cursor.isWord("AUTOINCREMENT")) column.autoIncrement = true;
        cursor.next();
      }
      continue;
    }
    if (cursor.isWord("NOT") && cursor.isWord("NULL", 1)) {
      cursor.pos += 2;
      column.nullable = false;
      continue;
    }
    if (cursor.matchWord("NULL")) {
      column.nullable = true;
      continue;
    }
    if (cursor.matchWord("UNIQUE")) {
      column.unique = true;
      cursor.matchWord("KEY");
      continue;
    }
    if (cursor.matchWord("DEFAULT")) {
      column.defaultValue = readDefaultExpression(cursor);
      continue;
    }
    if (cursor.isWord("REFERENCES")) {
      const reference = parseReferences(cursor);
      reference.name = pendingName;
      column.references.push(reference);
      pendingName = "";
      continue;
    }
    if (cursor.matchWord("CHECK")) {
      const group = readParenthesized(cursor.tokens, cursor.pos);
      cursor.pos = group.next;
      column.checks.push({ name: pendingName, expression: rawTokens(group.tokens) });
      pendingName = "";
      continue;
    }
    if (cursor.matchWord("AUTO_INCREMENT") || cursor.matchWord("AUTOINCREMENT")) {
      column.autoIncrement = true;
      continue;
    }
    if (cursor.matchWord("IDENTITY")) {
      column.autoIncrement = true;
      if (cursor.isPunct("(")) {
        const group = readParenthesized(cursor.tokens, cursor.pos);
        cursor.pos = group.next;
      }
      continue;
    }
    if (cursor.matchWord("GENERATED")) {
      if (cursor.matchWord("ALWAYS")) {
        // optional "ALWAYS"
      } else if (cursor.matchWord("BY")) {
        cursor.matchWord("DEFAULT");
      }
      if (cursor.matchWord("AS")) {
        if (cursor.matchWord("IDENTITY")) {
          column.autoIncrement = true;
          if (cursor.isPunct("(")) {
            const group = readParenthesized(cursor.tokens, cursor.pos);
            cursor.pos = group.next;
          }
        } else if (cursor.isPunct("(")) {
          const group = readParenthesized(cursor.tokens, cursor.pos);
          cursor.pos = group.next;
          column.generatedExpression = rawTokens(group.tokens);
          cursor.matchWord("STORED");
          cursor.matchWord("VIRTUAL");
        }
      }
      continue;
    }
    if (cursor.matchWord("COLLATE")) {
      cursor.next();
      continue;
    }
    if (cursor.isWord("CHARACTER") && cursor.isWord("SET", 1)) {
      cursor.pos += 2;
      cursor.next();
      continue;
    }
    if (cursor.matchWord("CHARSET")) {
      cursor.next();
      continue;
    }
    if (cursor.matchWord("COMMENT")) {
      const token = cursor.next();
      if (token && token.type === "string") column.note = token.value;
      continue;
    }
    if (cursor.isWord("ON") && cursor.isWord("UPDATE", 1)) {
      cursor.pos += 2;
      readDefaultExpression(cursor);
      continue;
    }
    if (cursor.matchWord("ENCODE") || cursor.matchWord("DISTKEY") || cursor.matchWord("SORTKEY")) {
      cursor.next();
      continue;
    }
    if (
      cursor.matchWord("ENABLE") || cursor.matchWord("DISABLE") || cursor.matchWord("VALIDATE") ||
      cursor.matchWord("NOVALIDATE") || cursor.matchWord("VISIBLE") || cursor.matchWord("INVISIBLE") ||
      cursor.matchWord("STORED") || cursor.matchWord("VIRTUAL") || cursor.matchWord("MASKED") ||
      cursor.matchWord("ENCRYPT") || cursor.matchWord("DEFERRABLE") || cursor.matchWord("KEY")
    ) {
      continue;
    }
    if (cursor.isWord("NOT") && cursor.isWord("DEFERRABLE", 1)) {
      cursor.pos += 2;
      if (cursor.matchWord("INITIALLY")) cursor.next();
      continue;
    }
    if (cursor.matchWord("INITIALLY")) {
      cursor.next();
      continue;
    }
    const unexpected = cursor.next();
    if (diagnostics) {
      diagnostics.push({
        severity: "warning",
        code: "column_option_ignored",
        token: unexpected.raw,
        line: unexpected.line,
        column: nameIdent.name
      });
    }
  }
  return column;
}

function readColumnList(cursor) {
  if (!cursor.isPunct("(")) return { columns: [], hasExpression: false, empty: true };
  const group = readParenthesized(cursor.tokens, cursor.pos);
  cursor.pos = group.next;
  const parsed = parseColumnNameList(group.tokens);
  return {
    columns: parsed.filter((entry) => !entry.expression).map((entry) => entry.name),
    hasExpression: parsed.some((entry) => entry.expression),
    empty: parsed.length === 0
  };
}

function skipIndexOptions(cursor) {
  while (!cursor.atEnd()) {
    if (cursor.matchWord("USING")) {
      cursor.next();
      continue;
    }
    if (cursor.matchWord("COMMENT")) {
      cursor.next();
      continue;
    }
    if (cursor.matchWord("KEY_BLOCK_SIZE") || cursor.matchWord("WITH")) {
      if (cursor.isPunct("(")) {
        const group = readParenthesized(cursor.tokens, cursor.pos);
        cursor.pos = group.next;
      } else {
        cursor.next();
      }
      continue;
    }
    if (
      cursor.matchWord("VISIBLE") || cursor.matchWord("INVISIBLE") || cursor.matchWord("CLUSTERED") ||
      cursor.matchWord("NONCLUSTERED") || cursor.matchWord("ONLINE") || cursor.matchWord("TABLESPACE") ||
      cursor.matchWord("STORAGE") || cursor.matchWord("COMPUTE") || cursor.matchWord("STATISTICS") ||
      cursor.matchWord("WHERE") || cursor.matchWord("INCLUDE") || cursor.matchWord("WITH")
    ) {
      if (cursor.isPunct("(")) {
        const group = readParenthesized(cursor.tokens, cursor.pos);
        cursor.pos = group.next;
      } else if (cursor.current.type === "word" && !cursor.atEnd()) {
        cursor.next();
      }
      continue;
    }
    cursor.next();
  }
}

function parseTableConstraint(tokens, dialect, diagnostics) {
  const cursor = new Cursor(withEof(tokens));
  let name = "";
  if (cursor.matchWord("CONSTRAINT")) {
    name = cursor.readIdentifier("constraint name").name;
  }
  if (cursor.matchWord("PRIMARY")) {
    cursor.matchWord("KEY");
    while (cursor.isWord("CLUSTERED") || cursor.isWord("NONCLUSTERED")) cursor.next();
    const list = readColumnList(cursor);
    return { kind: "primaryKey", name, columns: list.columns, hasExpression: list.hasExpression };
  }
  if (cursor.matchWord("UNIQUE")) {
    cursor.matchWord("KEY");
    cursor.matchWord("INDEX");
    if (cursor.current.type === "word" && !cursor.isPunct("(")) {
      const maybeName = cursor.readIdentifier().name;
      if (!name) name = maybeName;
    }
    if (cursor.matchWord("NULLS")) {
      cursor.matchWord("NOT");
      cursor.matchWord("DISTINCT");
    }
    const list = readColumnList(cursor);
    return { kind: "unique", name, columns: list.columns, hasExpression: list.hasExpression };
  }
  if (cursor.matchWord("FOREIGN")) {
    cursor.matchWord("KEY");
    if (cursor.current.type === "word" && !cursor.isPunct("(")) {
      const maybeName = cursor.readIdentifier().name;
      if (!name) name = maybeName;
    }
    const list = readColumnList(cursor);
    const reference = parseReferences(cursor);
    return {
      kind: "foreignKey",
      name,
      columns: list.columns,
      hasExpression: list.hasExpression,
      refTable: reference.refTable,
      refColumns: reference.refColumns,
      onDelete: reference.onDelete,
      onUpdate: reference.onUpdate
    };
  }
  if (cursor.matchWord("CHECK")) {
    let expression = "";
    if (cursor.isPunct("(")) {
      const group = readParenthesized(cursor.tokens, cursor.pos);
      cursor.pos = group.next;
      expression = rawTokens(group.tokens);
    }
    return { kind: "check", name, expression };
  }
  if (cursor.isWord("INDEX") || cursor.isWord("KEY") || cursor.isWord("FULLTEXT") || cursor.isWord("SPATIAL")) {
    if (cursor.isWord("FULLTEXT") || cursor.isWord("SPATIAL")) {
      cursor.next();
      cursor.matchWord("INDEX");
      cursor.matchWord("KEY");
    } else {
      cursor.next();
    }
    if (cursor.current.type === "word" && !cursor.isPunct("(")) {
      const maybeName = cursor.readIdentifier().name;
      if (!name) name = maybeName;
    }
    if (cursor.matchWord("USING")) cursor.next();
    const list = readColumnList(cursor);
    skipIndexOptions(cursor);
    return { kind: "index", name, columns: list.columns, unique: false, hasExpression: list.hasExpression };
  }
  if (cursor.matchWord("EXCLUDE")) {
    if (diagnostics) diagnostics.push({ severity: "warning", code: "exclude_constraint_ignored" });
    return null;
  }
  throw new SqlSyntaxError("Unsupported table constraint", cursor.current);
}

function parseCreateTable(cursor, dialect, diagnostics, line) {
  if (cursor.matchWord("IF")) {
    cursor.matchWord("NOT");
    cursor.matchWord("EXISTS");
  }
  const tableName = cursor.readQualifiedName();
  if (cursor.isWord("LIKE")) {
    throw new SqlSyntaxError("CREATE TABLE ... LIKE is not supported", cursor.current);
  }
  if (!cursor.isPunct("(")) {
    throw new SqlSyntaxError("Expected '(' with column definitions after table name", cursor.current);
  }
  const group = readParenthesized(cursor.tokens, cursor.pos);
  cursor.pos = group.next;
  const segments = splitTopLevel(group.tokens);
  if (!segments.length) throw new SqlSyntaxError("Table has no column definitions", { line });

  const columns = [];
  const primaryKeys = [];
  const uniques = [];
  const foreignKeys = [];
  const indexes = [];
  const checks = [];

  for (const segment of segments) {
    const first = segment[0];
    if (!first) continue;
    const firstWord = wordOf(first);
    if (TABLE_CONSTRAINT_STARTERS.has(firstWord)) {
      const constraint = parseTableConstraint(segment, dialect, diagnostics);
      if (!constraint) continue;
      if (constraint.hasExpression) {
        diagnostics.push({
          severity: "warning",
          code: "constraint_expression_ignored",
          line: first.line,
          constraint: constraint.name || ""
        });
        continue;
      }
      if (constraint.kind === "primaryKey") primaryKeys.push(...constraint.columns);
      else if (constraint.kind === "unique") uniques.push({ name: constraint.name, columns: constraint.columns });
      else if (constraint.kind === "foreignKey") {
        foreignKeys.push({
          name: constraint.name,
          columns: constraint.columns,
          refTable: constraint.refTable,
          refColumns: constraint.refColumns,
          onDelete: constraint.onDelete,
          onUpdate: constraint.onUpdate
        });
      } else if (constraint.kind === "check") checks.push({ name: constraint.name, expression: constraint.expression });
      else if (constraint.kind === "index") indexes.push({ name: constraint.name, columns: constraint.columns, unique: false });
      continue;
    }
    const column = parseColumnSegment(segment, dialect, diagnostics);
    columns.push(column);
    if (column.primaryKey) primaryKeys.push(column.name);
    for (const reference of column.references || []) {
      foreignKeys.push({
        name: reference.name || "",
        columns: [column.name],
        refTable: reference.refTable,
        refColumns: reference.refColumns,
        onDelete: reference.onDelete,
        onUpdate: reference.onUpdate
      });
    }
    for (const check of column.checks || []) checks.push(check);
  }

  let note = "";
  while (!cursor.atEnd()) {
    if (cursor.matchWord("COMMENT")) {
      cursor.matchPunct("=");
      const token = cursor.next();
      if (token && token.type === "string") note = token.value;
      continue;
    }
    if (cursor.isWord("AS") || cursor.isWord("SELECT")) {
      throw new SqlSyntaxError("CREATE TABLE ... AS SELECT is not supported", cursor.current);
    }
    cursor.next();
  }

  return {
    op: "createTable",
    table: {
      schema: tableName.schema,
      name: tableName.name,
      note,
      columns,
      primaryKeys,
      uniques,
      foreignKeys,
      indexes,
      checks
    }
  };
}

function parseCreateIndex(cursor, unique, dialect, diagnostics) {
  if (cursor.matchWord("IF")) {
    cursor.matchWord("NOT");
    cursor.matchWord("EXISTS");
  }
  let indexName = "";
  if (!cursor.isWord("ON")) {
    indexName = cursor.readIdentifier("index name").name;
  }
  if (cursor.matchWord("USING")) cursor.next();
  if (cursor.matchWord("ON")) {
    if (cursor.isWord("USE") || cursor.isWord("WAIT") || cursor.isWord("ERROR")) {
      // Oracle index attributes before target table are not supported.
    }
  } else {
    throw new SqlSyntaxError("Expected ON after index name", cursor.current);
  }
  const tableName = cursor.readQualifiedName();
  if (cursor.matchWord("USING")) cursor.next();
  if (!cursor.isPunct("(")) {
    throw new SqlSyntaxError("Expected column list for index", cursor.current);
  }
  const list = readColumnList(cursor);
  skipIndexOptions(cursor);
  if (!list.columns.length) {
    diagnostics.push({ severity: "warning", code: "index_expression_skipped", index: indexName });
    return [];
  }
  if (list.hasExpression) {
    diagnostics.push({ severity: "warning", code: "index_expression_part_skipped", index: indexName });
  }
  return [
    {
      op: "addIndex",
      table: { schema: tableName.schema, name: tableName.name },
      index: { name: indexName, columns: list.columns, unique: Boolean(unique) }
    }
  ];
}

function constraintToOperation(constraint, table) {
  if (!constraint) return [];
  if (constraint.kind === "primaryKey") {
    return [{ op: "addPrimaryKey", table, columns: constraint.columns, name: constraint.name }];
  }
  if (constraint.kind === "unique") {
    return [{ op: "addUnique", table, columns: constraint.columns, name: constraint.name }];
  }
  if (constraint.kind === "foreignKey") {
    return [
      {
        op: "addForeignKey",
        table,
        columns: constraint.columns,
        refTable: constraint.refTable,
        refColumns: constraint.refColumns,
        name: constraint.name,
        onDelete: constraint.onDelete,
        onUpdate: constraint.onUpdate
      }
    ];
  }
  if (constraint.kind === "check") {
    return [{ op: "addCheck", table, check: { name: constraint.name, expression: constraint.expression } }];
  }
  if (constraint.kind === "index") {
    return [{ op: "addIndex", table, index: { name: constraint.name, columns: constraint.columns, unique: false } }];
  }
  return [];
}

function parseAlterAction(tokens, table, dialect, diagnostics) {
  const cursor = new Cursor(withEof(tokens));
  if (cursor.isWord("WITH") && (cursor.isWord("CHECK", 1) || cursor.isWord("NOCHECK", 1))) {
    cursor.pos += 2;
  }

  if (cursor.matchWord("ADD")) {
    cursor.matchWord("COLUMN");
    if (cursor.isWord("IF")) {
      cursor.matchWord("NOT");
      cursor.matchWord("EXISTS");
    }
    const nextWord = wordOf(cursor.current);
    if (nextWord && ["CONSTRAINT", "PRIMARY", "UNIQUE", "FOREIGN", "CHECK", "INDEX", "KEY", "FULLTEXT", "SPATIAL"].includes(nextWord)) {
      const remaining = tokens.slice(cursor.pos);
      const constraint = parseTableConstraint(remaining, dialect, diagnostics);
      if (constraint && constraint.hasExpression) {
        diagnostics.push({ severity: "warning", code: "constraint_expression_ignored" });
        return [];
      }
      return constraintToOperation(constraint, table);
    }
    if (cursor.isPunct("(")) {
      const group = readParenthesized(cursor.tokens, cursor.pos);
      const operations = [];
      for (const segment of splitTopLevel(group.tokens)) {
        const column = parseColumnSegment(segment, dialect, diagnostics);
        operations.push(...columnToOperations(column, table));
      }
      return operations;
    }
    const column = parseColumnSegment(tokens.slice(cursor.pos), dialect, diagnostics);
    return columnToOperations(column, table);
  }

  if (cursor.matchWord("DROP")) {
    if (cursor.matchWord("COLUMN")) {
      cursor.matchWord("IF");
      cursor.matchWord("EXISTS");
      const name = cursor.readIdentifier("column name").name;
      return [{ op: "dropColumn", table, column: name }];
    }
    if (cursor.matchWord("CONSTRAINT")) {
      cursor.matchWord("IF");
      cursor.matchWord("EXISTS");
      const name = cursor.readIdentifier("constraint name").name;
      return [{ op: "dropConstraint", table, name }];
    }
    if (cursor.isWord("PRIMARY") && cursor.isWord("KEY", 1)) {
      cursor.pos += 2;
      return [{ op: "dropPrimaryKey", table }];
    }
    if (cursor.isWord("FOREIGN") && cursor.isWord("KEY", 1)) {
      cursor.pos += 2;
      const name = cursor.readIdentifier("constraint name").name;
      return [{ op: "dropConstraint", table, name }];
    }
    if (cursor.isWord("INDEX") || cursor.isWord("KEY")) {
      cursor.next();
      const name = cursor.readIdentifier("index name").name;
      return [{ op: "dropIndex", table, name }];
    }
    cursor.matchWord("IF");
    cursor.matchWord("EXISTS");
    const name = cursor.readIdentifier("column name").name;
    return [{ op: "dropColumn", table, column: name }];
  }

  if (cursor.matchWord("MODIFY")) {
    cursor.matchWord("COLUMN");
    if (cursor.isPunct("(")) {
      const group = readParenthesized(cursor.tokens, cursor.pos);
      const operations = [];
      for (const segment of splitTopLevel(group.tokens)) {
        const column = parseColumnSegment(segment, dialect, diagnostics);
        operations.push({ op: "alterColumn", table, column: column.name, changes: column });
        for (const reference of column.references || []) {
          operations.push({
            op: "addForeignKey",
            table,
            columns: [column.name],
            refTable: reference.refTable,
            refColumns: reference.refColumns,
            name: reference.name,
            onDelete: reference.onDelete,
            onUpdate: reference.onUpdate
          });
        }
      }
      return operations;
    }
    const column = parseColumnSegment(tokens.slice(cursor.pos), dialect, diagnostics);
    const operations = [{ op: "alterColumn", table, column: column.name, changes: column }];
    for (const reference of column.references || []) {
      operations.push({
        op: "addForeignKey",
        table,
        columns: [column.name],
        refTable: reference.refTable,
        refColumns: reference.refColumns,
        name: reference.name,
        onDelete: reference.onDelete,
        onUpdate: reference.onUpdate
      });
    }
    return operations;
  }

  if (cursor.matchWord("CHANGE")) {
    cursor.matchWord("COLUMN");
    const oldName = cursor.readIdentifier("column name").name;
    const column = parseColumnSegment(tokens.slice(cursor.pos), dialect, diagnostics);
    return [{ op: "alterColumn", table, column: oldName, renameTo: column.name, changes: column }];
  }

  if (cursor.matchWord("ALTER")) {
    cursor.matchWord("COLUMN");
    const name = cursor.readIdentifier("column name").name;
    if (cursor.matchWord("SET")) {
      if (cursor.matchWord("DATA")) cursor.matchWord("TYPE");
      if (cursor.matchWord("TYPE")) {
        const typeInfo = parseTypeSpec(cursor, dialect);
        return [{ op: "alterColumn", table, column: name, changes: typeInfo }];
      }
      if (cursor.matchWord("NOT")) {
        cursor.matchWord("NULL");
        return [{ op: "alterColumn", table, column: name, changes: { nullable: false } }];
      }
      if (cursor.matchWord("DEFAULT")) {
        return [{ op: "alterColumn", table, column: name, changes: { defaultValue: readDefaultExpression(cursor) } }];
      }
      return [];
    }
    if (cursor.matchWord("DROP")) {
      if (cursor.matchWord("NOT")) {
        cursor.matchWord("NULL");
        return [{ op: "alterColumn", table, column: name, changes: { nullable: true } }];
      }
      if (cursor.matchWord("DEFAULT")) {
        return [{ op: "alterColumn", table, column: name, changes: { defaultValue: null } }];
      }
      if (cursor.matchWord("IDENTITY")) {
        return [{ op: "alterColumn", table, column: name, changes: { autoIncrement: false } }];
      }
      return [];
    }
    if (cursor.matchWord("TYPE")) {
      const typeInfo = parseTypeSpec(cursor, dialect);
      return [{ op: "alterColumn", table, column: name, changes: typeInfo }];
    }
    if (cursor.isWord("ADD") && cursor.isWord("GENERATED", 1)) {
      return [{ op: "alterColumn", table, column: name, changes: { autoIncrement: true } }];
    }
    // SQL Server: ALTER COLUMN name TYPE [NULL | NOT NULL]
    if (cursor.current && cursor.current.type === "word") {
      const typeInfo = parseTypeSpec(cursor, dialect);
      const changes = { ...typeInfo };
      if (cursor.isWord("NOT") && cursor.isWord("NULL", 1)) {
        cursor.pos += 2;
        changes.nullable = false;
      } else if (cursor.matchWord("NULL")) {
        changes.nullable = true;
      }
      return [{ op: "alterColumn", table, column: name, changes }];
    }
    return [];
  }

  if (cursor.matchWord("RENAME")) {
    if (cursor.matchWord("COLUMN")) {
      const from = cursor.readIdentifier("column name").name;
      cursor.matchWord("TO");
      const to = cursor.readIdentifier("column name").name;
      return [{ op: "renameColumn", table, from, to }];
    }
    if (cursor.matchWord("CONSTRAINT")) {
      const from = cursor.readIdentifier("constraint name").name;
      cursor.matchWord("TO");
      const to = cursor.readIdentifier("constraint name").name;
      return [{ op: "renameConstraint", table, from, to }];
    }
    if (cursor.matchWord("TO")) {
      const to = cursor.readIdentifier("table name").name;
      return [{ op: "renameTable", table, to }];
    }
    return [];
  }

  if (
    cursor.matchWord("OWNER") || cursor.matchWord("ENABLE") || cursor.matchWord("DISABLE") ||
    cursor.matchWord("NOCHECK") || cursor.matchWord("CHECK") || cursor.matchWord("VALIDATE") ||
    cursor.matchWord("CLUSTER") || cursor.matchWord("SET") || cursor.matchWord("RESET") ||
    cursor.matchWord("ALGORITHM") || cursor.matchWord("LOCK") || cursor.matchWord("FORCE") ||
    cursor.matchWord("ATTACH") || cursor.matchWord("DETACH") || cursor.matchWord("REPLICA") ||
    cursor.matchWord("REPLICATE") || cursor.matchWord("CONVERT") || cursor.matchWord("DEFAULT")
  ) {
    if (diagnostics) diagnostics.push({ severity: "info", code: "alter_option_ignored", action: tokens[0]?.value || "" });
    return [];
  }

  throw new SqlSyntaxError(`Unsupported ALTER TABLE action '${tokens[0]?.value || ""}'`, tokens[0]);
}

function columnToOperations(column, table) {
  const operations = [{ op: "addColumn", table, column }];
  for (const reference of column.references || []) {
    operations.push({
      op: "addForeignKey",
      table,
      columns: [column.name],
      refTable: reference.refTable,
      refColumns: reference.refColumns,
      name: reference.name || "",
      onDelete: reference.onDelete,
      onUpdate: reference.onUpdate
    });
  }
  for (const check of column.checks || []) {
    operations.push({ op: "addCheck", table, check: { name: check.name || "", expression: check.expression } });
  }
  return operations;
}

function parseAlterTable(cursor, dialect, diagnostics) {
  if (cursor.matchWord("IF")) cursor.matchWord("EXISTS");
  cursor.matchWord("ONLY");
  const tableName = cursor.readQualifiedName();
  const table = { schema: tableName.schema, name: tableName.name };
  const remaining = cursor.tokens.slice(cursor.pos).filter((token) => token.type !== "eof");
  const operations = [];
  for (const actionTokens of splitTopLevel(remaining)) {
    if (actionTokens.length) operations.push(...parseAlterAction(actionTokens, table, dialect, diagnostics));
  }
  return operations;
}

function parseCommentOn(cursor) {
  cursor.expectWord("ON");
  if (cursor.matchWord("TABLE")) {
    const target = cursor.readQualifiedName();
    cursor.matchWord("IS");
    const token = cursor.next();
    return [
      {
        op: "setNote",
        target: "table",
        table: { schema: target.schema, name: target.name },
        note: token && token.type === "string" ? token.value : ""
      }
    ];
  }
  if (cursor.matchWord("COLUMN")) {
    const parts = [cursor.readIdentifier("column reference").name];
    while (cursor.matchPunct(".")) parts.push(cursor.readIdentifier("name").name);
    cursor.matchWord("IS");
    const token = cursor.next();
    const column = parts[parts.length - 1];
    const tableName = parts[parts.length - 2] || "";
    const schema = parts.length >= 3 ? parts[parts.length - 3] : "";
    return [
      {
        op: "setNote",
        target: "column",
        table: { schema, name: tableName },
        column,
        note: token && token.type === "string" ? token.value : ""
      }
    ];
  }
  return [];
}

function parseDrop(cursor, dialect, diagnostics) {
  if (cursor.matchWord("TABLE")) {
    if (cursor.matchWord("IF")) cursor.matchWord("EXISTS");
    const remaining = cursor.tokens.slice(cursor.pos).filter((token) => token.type !== "eof");
    const operations = [];
    for (const group of splitTopLevel(remaining)) {
      const filtered = group.filter((token) => {
        const upper = wordOf(token);
        return !(upper === "CASCADE" || upper === "RESTRICT" || upper === "PURGE");
      });
      const tableCursor = new Cursor(withEof(filtered));
      try {
        const target = tableCursor.readQualifiedName();
        operations.push({ op: "dropTable", table: { schema: target.schema, name: target.name } });
      } catch {
        diagnostics.push({ severity: "warning", code: "drop_table_unparsed" });
      }
    }
    return operations;
  }
  if (cursor.matchWord("INDEX")) {
    if (cursor.matchWord("IF")) cursor.matchWord("EXISTS");
    const name = cursor.readIdentifier("index name").name;
    if (cursor.matchWord("ON")) {
      const target = cursor.readQualifiedName();
      return [{ op: "dropIndex", table: { schema: target.schema, name: target.name }, name }];
    }
    return [{ op: "dropIndex", table: null, name }];
  }
  const objectWord = wordOf(cursor.current);
  if (objectWord && ["VIEW", "TRIGGER", "SEQUENCE", "SCHEMA", "TYPE", "FUNCTION", "PROCEDURE"].includes(objectWord)) {
    cursor.next();
    diagnostics.push({ severity: "info", code: "unsupported_drop_object", objectType: objectWord });
    return [];
  }
  throw new SqlSyntaxError("Unsupported DROP statement", cursor.current);
}

/**
 * Parses one SQL statement with the built-in DDL parser.
 * @returns {{operations: Array, diagnostics: Array, kind: string}}
 */
export function parseBuiltinStatement(statementText, dialect = "postgres") {
  const diagnostics = [];
  const tokens = tokenize(statementText, dialect);
  const cursor = new Cursor(tokens);
  const first = wordOf(cursor.current);
  const firstToken = cursor.current;

  if (firstToken.type === "word" && !firstToken.quoted && IGNORED_STATEMENTS.has(first)) {
    return {
      operations: [],
      diagnostics: [{ severity: "info", code: "skipped_non_ddl", statementType: first }],
      kind: "skipped"
    };
  }
  if (first === "CREATE") {
    cursor.next();
    if (cursor.matchWord("OR")) cursor.matchWord("REPLACE");
    let unique = false;
    let guard = 0;
    while (!cursor.atEnd() && guard < 12) {
      guard += 1;
      if (
        cursor.matchWord("TEMP") || cursor.matchWord("TEMPORARY") || cursor.matchWord("UNLOGGED") ||
        cursor.matchWord("GLOBAL") || cursor.matchWord("LOCAL")
      ) {
        continue;
      }
      if (cursor.matchWord("UNIQUE")) {
        unique = true;
        continue;
      }
      if (
        cursor.matchWord("BITMAP") || cursor.matchWord("CLUSTERED") || cursor.matchWord("NONCLUSTERED") ||
        cursor.matchWord("FULLTEXT") || cursor.matchWord("SPATIAL")
      ) {
        continue;
      }
      if (cursor.matchWord("TABLE")) {
        return {
          operations: [parseCreateTable(cursor, dialect, diagnostics, firstToken.line)],
          diagnostics,
          kind: "createTable"
        };
      }
      if (cursor.matchWord("INDEX")) {
        return { operations: parseCreateIndex(cursor, unique, dialect, diagnostics), diagnostics, kind: "createIndex" };
      }
      if (cursor.matchWord("SCHEMA")) {
        if (cursor.matchWord("IF")) {
          cursor.matchWord("NOT");
          cursor.matchWord("EXISTS");
        }
        if (cursor.matchWord("AUTHORIZATION")) {
          const owner = cursor.readIdentifier("owner name").name;
          return { operations: [{ op: "createSchema", name: owner }], diagnostics, kind: "createSchema" };
        }
        const name = cursor.readIdentifier("schema name").name;
        return { operations: [{ op: "createSchema", name }], diagnostics, kind: "createSchema" };
      }
      const objectWord = wordOf(cursor.current);
      if (objectWord && UNSUPPORTED_CREATE.has(objectWord)) {
        diagnostics.push({ severity: "warning", code: "unsupported_create_object", objectType: objectWord });
        return { operations: [], diagnostics, kind: "unsupported" };
      }
      break;
    }
    throw new SqlSyntaxError("Unsupported CREATE statement", cursor.current);
  }
  if (first === "ALTER") {
    cursor.next();
    if (cursor.matchWord("TABLE")) {
      return { operations: parseAlterTable(cursor, dialect, diagnostics), diagnostics, kind: "alterTable" };
    }
    if (
      cursor.matchWord("INDEX") || cursor.matchWord("VIEW") || cursor.matchWord("SEQUENCE") ||
      cursor.matchWord("SCHEMA") || cursor.matchWord("TYPE")
    ) {
      const objectType = cursor.tokens[cursor.pos - 1].value.toUpperCase();
      diagnostics.push({ severity: "warning", code: "unsupported_alter_object", objectType });
      return { operations: [], diagnostics, kind: "unsupported" };
    }
    throw new SqlSyntaxError("Unsupported ALTER statement", cursor.current);
  }
  if (first === "DROP") {
    cursor.next();
    return { operations: parseDrop(cursor, dialect, diagnostics), diagnostics, kind: "drop" };
  }
  if (first === "COMMENT") {
    cursor.next();
    return { operations: parseCommentOn(cursor), diagnostics, kind: "comment" };
  }
  if (first === "EXEC" || first === "EXECUTE") {
    diagnostics.push({ severity: "warning", code: "unsupported_exec_statement" });
    return { operations: [], diagnostics, kind: "unsupported" };
  }
  if (first === "IF") {
    diagnostics.push({ severity: "warning", code: "unsupported_procedural_block" });
    return { operations: [], diagnostics, kind: "unsupported" };
  }
  throw new SqlSyntaxError(`Unsupported statement '${firstToken.raw}'`, firstToken);
}
