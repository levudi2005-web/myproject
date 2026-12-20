// SQLite dialect adapter.
import { parseStatementWithFallback } from "./adapter-common.js";

export const id = "sqlite";
export const label = "SQLite";
export const capabilities = {
  library: "node-sql-parser/build/sqlite.js",
  nspDatabase: "SQLite",
  dbmlFormat: null,
  quote: "\"",
  identity: "INTEGER PRIMARY KEY AUTOINCREMENT",
  testedSyntax: [
    "CREATE TABLE with quoted identifiers and type affinity names",
    "INTEGER PRIMARY KEY AUTOINCREMENT, NOT NULL, UNIQUE, DEFAULT",
    "Composite PRIMARY KEY, FOREIGN KEY ... REFERENCES with ON DELETE/ON UPDATE",
    "ALTER TABLE RENAME TO, ADD COLUMN, RENAME COLUMN, DROP COLUMN (modern SQLite)",
    "CREATE [UNIQUE] INDEX, DROP TABLE/INDEX"
  ],
  knownLimits: [
    "STRICT tables and WITHOUT ROWID options are parsed but not preserved",
    "CHECK expressions and generated columns are not represented in the canvas model",
    "PRAGMA statements are skipped as non-DDL",
    "SQLite cannot ALTER constraints; such statements are reported as unsupported errors"
  ]
};

export async function parseStatement(statementText, context = {}) {
  return parseStatementWithFallback(statementText, {
    dialect: id,
    nspDatabase: "SQLite",
    dbmlFormat: null,
    useLibraries: context.useLibraries !== false,
    nspParse: context.nspParse,
    dbmlParse: context.dbmlParse
  });
}
