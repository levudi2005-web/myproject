// SQL generator entry point — dispatches to the dedicated generator of each dialect.

import { DIALECTS } from "../model.js";
import * as mysql from "./mysql.js";
import * as mariadb from "./mariadb.js";
import * as postgres from "./postgres.js";
import * as oracle from "./oracle.js";
import * as sqlserver from "./sqlserver.js";
import * as sqlite from "./sqlite.js";

export const GENERATORS = { mysql, mariadb, postgres, oracle, sqlserver, sqlite };

export function getGenerator(dialect) {
  return GENERATORS[dialect] || null;
}

/**
 * Generates SQL for the requested dialect.
 * @returns {{ sql: string, warnings: Array, dialect: string }}
 */
export function generateSql(model, dialect = model.dialect || "postgres", options = {}) {
  const target = DIALECTS.includes(dialect) ? dialect : "postgres";
  const generator = getGenerator(target);
  if (!generator) throw new Error(`No SQL generator for dialect '${target}'`);
  const result = generator.generateSql(model, { header: options.header !== false, includeSchema: options.includeSchema !== false });
  return { sql: result.sql, warnings: result.warnings, dialect: target };
}

export function listGenerators() {
  return DIALECTS.map((dialect) => ({ id: dialect, label: GENERATORS[dialect].label }));
}
