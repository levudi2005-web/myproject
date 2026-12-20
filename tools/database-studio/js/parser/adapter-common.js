// Shared execution pipeline for dialect adapters:
// 1. node-sql-parser (when the dialect has a build and libraries are enabled)
// 2. built-in DDL parser (all six dialects)
// 3. @dbml/core importer (optional last resort for CREATE TABLE, e.g. Oracle)

import { parseBuiltinStatement } from "./builtin.js";
import { convertNspAst } from "./nsp-convert.js";
import { convertDbmlDatabase } from "./dbml-convert.js";

const SKIP_KEYWORDS = new Set([
  "SELECT", "INSERT", "UPDATE", "DELETE", "REPLACE", "MERGE", "CALL", "GRANT", "REVOKE", "ANALYZE", "VACUUM",
  "BEGIN", "COMMIT", "ROLLBACK", "START", "SAVEPOINT", "SET", "USE", "PRAGMA", "DELIMITER", "LOCK", "UNLOCK",
  "FLUSH", "TRUNCATE", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "WITH"
]);

export function firstKeyword(statementText) {
  const match = /^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/|\s)*([A-Za-z_]+)/.exec(statementText);
  return match ? match[1].toUpperCase() : "";
}

export async function parseStatementWithFallback(statementText, options) {
  const {
    dialect,
    nspDatabase = null,
    dbmlFormat = null,
    useLibraries = true,
    nspParse = null,
    dbmlParse = null
  } = options;

  const diagnostics = [];
  const first = firstKeyword(statementText);

  if (SKIP_KEYWORDS.has(first)) {
    return {
      operations: [],
      diagnostics: [{ severity: "info", code: "skipped_non_ddl", statementType: first }],
      parser: "builtin",
      kind: "skipped"
    };
  }

  let libraryError = null;
  if (useLibraries && nspDatabase && nspParse && (first === "CREATE" || first === "ALTER")) {
    try {
      const ast = await nspParse(statementText, dialect);
      const converted = convertNspAst(ast, dialect);
      return {
        operations: converted.operations,
        diagnostics: converted.diagnostics,
        parser: "node-sql-parser",
        kind: first.toLowerCase()
      };
    } catch (error) {
      libraryError = error;
    }
  }

  let builtinError = null;
  try {
    const result = parseBuiltinStatement(statementText, dialect);
    return {
      operations: result.operations,
      diagnostics: result.diagnostics,
      parser: libraryError ? "builtin-fallback" : "builtin",
      kind: result.kind,
      libraryError: libraryError ? String(libraryError.message || libraryError) : undefined
    };
  } catch (error) {
    builtinError = error;
  }

  if (
    useLibraries && dbmlFormat && dbmlParse && first === "CREATE" && /^CREATE\s+(?:TEMPORARY\s+|TEMP\s+|GLOBAL\s+TEMPORARY\s+)?TABLE\b/i.test(statementText.trim())
  ) {
    try {
      const database = await dbmlParse(statementText, dialect);
      const converted = convertDbmlDatabase(database, dialect);
      return {
        operations: converted.operations,
        diagnostics: converted.diagnostics,
        parser: "dbml",
        kind: "createTable",
        libraryError: libraryError ? String(libraryError.message || libraryError) : undefined
      };
    } catch (dbmlError) {
      return {
        error: {
          code: "statement_parse_error",
          reason: builtinError?.message || "Unable to parse statement",
          libraryReason: libraryError ? String(libraryError.message || libraryError) : "",
          dbmlReason: String(dbmlError.message || dbmlError)
        },
        parser: "error",
        kind: "error"
      };
    }
  }

  return {
    error: {
      code: "statement_parse_error",
      reason: builtinError?.message || "Unable to parse statement",
      libraryReason: libraryError ? String(libraryError.message || libraryError) : "",
      line: builtinError?.token?.line
    },
    parser: "error",
    kind: "error"
  };
}
