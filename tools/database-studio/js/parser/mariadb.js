// MariaDB dialect adapter.
import { parseStatementWithFallback } from "./adapter-common.js";

export const id = "mariadb";
export const label = "MariaDB";
export const capabilities = {
  library: "node-sql-parser/build/mariadb.js",
  nspDatabase: "MariaDB",
  dbmlFormat: "mysql",
  quote: "`",
  identity: "AUTO_INCREMENT",
  testedSyntax: [
    "CREATE TABLE with column/table constraints, ENGINE/CHARSET options",
    "PRIMARY KEY, UNIQUE KEY, KEY/INDEX, FOREIGN KEY with ON DELETE/ON UPDATE, CHECK",
    "AUTO_INCREMENT, DEFAULT values, quoted identifiers with backticks",
    "ALTER TABLE ADD/DROP/MODIFY/CHANGE/RENAME COLUMN and constraint changes",
    "CREATE [UNIQUE] INDEX, DROP TABLE/INDEX"
  ],
  knownLimits: [
    "System-versioned tables, sequences and Oracle-mode syntax are not modeled",
    "Generated columns and functional indexes are not represented in the canvas model",
    "Views, triggers, procedures and events are skipped with a warning"
  ]
};

export async function parseStatement(statementText, context = {}) {
  return parseStatementWithFallback(statementText, {
    dialect: id,
    nspDatabase: "MariaDB",
    dbmlFormat: "mysql",
    useLibraries: context.useLibraries !== false,
    nspParse: context.nspParse,
    dbmlParse: context.dbmlParse
  });
}
