// Generic fallback adapter: built-in parser only, no library dependency.
import { parseStatementWithFallback } from "./adapter-common.js";

export const id = "fallback";
export const label = "Generic SQL";
export const capabilities = {
  library: "built-in parser",
  nspDatabase: null,
  dbmlFormat: null,
  testedSyntax: ["CREATE TABLE", "ALTER TABLE", "CREATE INDEX", "COMMENT ON", "DROP TABLE/INDEX"],
  knownLimits: ["Dialect-specific syntax outside the shared DDL subset is reported as an error"]
};

export async function parseStatement(statementText, context = {}) {
  return parseStatementWithFallback(statementText, {
    dialect: context.dialect || "postgres",
    nspDatabase: null,
    dbmlFormat: null,
    useLibraries: false
  });
}
