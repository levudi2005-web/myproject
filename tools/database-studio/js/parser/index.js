// Parser entry point: orchestrates splitter, dialect adapters and model application.

import { DIALECTS, DIALECT_LABELS } from "../model.js";
import { splitSqlStatements } from "../splitter.js";
import { OperationApplier } from "./apply.js";
import { nspParse as browserNspParse, dbmlParse as browserDbmlParse } from "./vendor-loader.js";
import * as mysql from "./mysql.js";
import * as mariadb from "./mariadb.js";
import * as postgres from "./postgres.js";
import * as oracle from "./oracle.js";
import * as sqlserver from "./sqlserver.js";
import * as sqlite from "./sqlite.js";
import * as fallback from "./fallback.js";

export const ADAPTERS = { mysql, mariadb, postgres, oracle, sqlserver, sqlite };

export function getAdapter(dialect) {
  return ADAPTERS[dialect] || fallback;
}

export function getCapabilities() {
  const out = {};
  for (const dialect of DIALECTS) {
    const adapter = ADAPTERS[dialect];
    out[dialect] = { ...adapter.capabilities, label: adapter.label };
  }
  return out;
}

function shorten(text, max = 140) {
  const compact = String(text).replace(/\s+/g, " ").trim();
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact;
}

/**
 * Parses SQL into the canonical model.
 * @param {string} sql
 * @param {object} options { dialect, existingModel, useLibraries, nspParse, dbmlParse }
 */
export async function parseSql(sql, options = {}) {
  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  const dialect = DIALECTS.includes(options.dialect) ? options.dialect : "postgres";
  const adapter = getAdapter(dialect);
  const useLibraries = options.useLibraries !== false;
  const context = {
    useLibraries,
    nspParse: options.nspParse || browserNspParse,
    dbmlParse: options.dbmlParse || browserDbmlParse
  };

  const split = splitSqlStatements(sql, dialect);
  const diagnostics = [];
  for (const error of split.errors) {
    diagnostics.push({ severity: "warning", code: "splitter_error", line: error.line, reason: error.message });
  }
  if (split.truncated) {
    diagnostics.push({ severity: "warning", code: "input_truncated", line: 1 });
  }

  const operations = [];
  const stats = {
    dialect,
    statements: split.statements.length,
    parsed: 0,
    skipped: 0,
    failed: 0,
    warnings: 0,
    errors: 0,
    parsers: { "node-sql-parser": 0, builtin: 0, "builtin-fallback": 0, dbml: 0 },
    durationMs: 0
  };

  for (const statement of split.statements) {
    let result;
    try {
      result = await adapter.parseStatement(statement.text, context);
    } catch (error) {
      result = {
        error: { code: "adapter_failure", reason: String(error?.message || error) },
        diagnostics: [],
        parser: "error",
        kind: "error"
      };
    }

    const base = {
      statementIndex: statement.index,
      statement: shorten(statement.text),
      line: statement.startLine
    };
    for (const diagnostic of result.diagnostics || []) {
      const entry = {
        ...base,
        ...diagnostic,
        severity: diagnostic.severity || "info",
        line: diagnostic.line ? statement.startLine + diagnostic.line - 1 : statement.startLine
      };
      diagnostics.push(entry);
      if (entry.severity === "error") stats.errors += 1;
      else if (entry.severity === "warning") stats.warnings += 1;
    }
    if (result.error) {
      stats.failed += 1;
      stats.errors += 1;
      diagnostics.push({
        ...base,
        severity: "error",
        code: result.error.code || "statement_parse_error",
        reason: result.error.reason || "Unable to parse statement",
        libraryReason: result.error.libraryReason || "",
        dbmlReason: result.error.dbmlReason || "",
        line: result.error.line ? statement.startLine + result.error.line - 1 : statement.startLine
      });
      continue;
    }
    stats.parsers[result.parser] = (stats.parsers[result.parser] || 0) + 1;
    if (result.kind === "skipped") stats.skipped += 1;
    else stats.parsed += 1;
    for (const operation of result.operations || []) operations.push(operation);
  }

  const applier = new OperationApplier(options.existingModel || null, dialect);
  const model = applier.applyAll(operations);
  for (const diagnostic of applier.diagnostics) {
    const entry = { line: 0, ...diagnostic, severity: diagnostic.severity || "warning" };
    diagnostics.push(entry);
    if (entry.severity === "warning") stats.warnings += 1;
    if (entry.severity === "error") stats.errors += 1;
  }
  if (options.existingModel) model.meta.name = options.existingModel.meta?.name || model.meta.name;

  const ended = typeof performance !== "undefined" ? performance.now() : Date.now();
  stats.durationMs = Math.max(0, Math.round(ended - started));
  return { model, diagnostics, stats, split: { truncated: split.truncated, errors: split.errors.length } };
}

export function sortDiagnostics(diagnostics) {
  const order = { error: 0, warning: 1, info: 2 };
  return diagnostics.slice().sort((a, b) => {
    const delta = (order[a.severity] ?? 3) - (order[b.severity] ?? 3);
    if (delta !== 0) return delta;
    return (a.line || 0) - (b.line || 0);
  });
}

export { fallback };
export { detectDialect } from "./detect.js";
