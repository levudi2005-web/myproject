// MySQL dialect adapter.
import { parseStatementWithFallback } from "./adapter-common.js";

export const id = "mysql";
export const label = "MySQL";
export const capabilities = {
  library: "node-sql-parser/build/mysql.js",
  nspDatabase: "MySQL",
  dbmlFormat: "mysql",
  quote: "`",
  identity: "AUTO_INCREMENT",
  testedSyntax: [
    "CREATE TABLE with column/table constraints, ENGINE/CHARSET options",
    "PRIMARY KEY, UNIQUE KEY, KEY/INDEX, FOREIGN KEY with ON DELETE/ON UPDATE, CHECK",
    "AUTO_INCREMENT, column COMMENT, DEFAULT with expressions",
    "ALTER TABLE ADD/DROP/MODIFY/CHANGE/RENAME COLUMN, ADD/DROP constraints, RENAME TO",
    "CREATE [UNIQUE] INDEX with prefix-free column lists, DROP TABLE/INDEX"
  ],
  knownLimits: [
    "CREATE TABLE ... AS SELECT / LIKE are reported as unsupported",
    "Functional index and generated-column expressions are parsed but not represented in the canvas model",
    "FULLTEXT/SPATIAL indexes are imported as plain indexes",
    "Triggers, views, routines and events are skipped with a warning"
  ]
};

export async function parseStatement(statementText, context = {}) {
  return parseStatementWithFallback(statementText, {
    dialect: id,
    nspDatabase: "MySQL",
    dbmlFormat: "mysql",
    useLibraries: context.useLibraries !== false,
    nspParse: context.nspParse,
    dbmlParse: context.dbmlParse
  });
}
