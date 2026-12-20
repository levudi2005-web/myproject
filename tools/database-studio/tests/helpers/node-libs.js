// Node-side loader for the vendored parser libraries. Browsers load the same
// files through js/parser/vendor-loader.js (script tags + dynamic import).

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const vendorRoot = path.resolve(here, "../../vendor/");

const NSP_BUILD = {
  mysql: "mysql",
  mariadb: "mariadb",
  postgres: "postgresql",
  sqlite: "sqlite",
  sqlserver: "transactsql"
};
const NSP_DATABASE = {
  mysql: "MySQL",
  mariadb: "MariaDB",
  postgres: "PostgreSQL",
  sqlite: "SQLite",
  sqlserver: "TransactSQL"
};
const DBML_FORMAT = { postgres: "postgres", mysql: "mysql", mariadb: "mysql", sqlserver: "mssql", oracle: "oracle" };

let bigIntCache = null;
const nspCache = new Map();
let dbmlModule = null;

function loadUmdContext(file) {
  const ctx = { console };
  ctx.self = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(path.join(vendorRoot, file), "utf8"), ctx, { filename: file });
  return ctx;
}

export function loadBigInteger() {
  if (!bigIntCache) bigIntCache = loadUmdContext("big-integer/BigInteger.js").bigInt;
  return bigIntCache;
}

export function loadNspModule(dialect) {
  if (nspCache.has(dialect)) return nspCache.get(dialect);
  const build = NSP_BUILD[dialect];
  if (!build) throw new Error(`No node-sql-parser build for ${dialect}`);
  const ctx = { console, setTimeout, clearTimeout, BigInt };
  ctx.self = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  const bigInt = loadBigInteger();
  ctx.require = (name) => {
    if (name === "big-integer") return bigInt;
    throw new Error(`Unexpected module: ${name}`);
  };
  ctx.exports = {};
  const file = `node-sql-parser/${build}.js`;
  vm.runInContext(readFileSync(path.join(vendorRoot, file), "utf8"), ctx, { filename: file });
  const module = ctx.NodeSQLParser || ctx.exports;
  nspCache.set(dialect, module);
  return module;
}

export async function nspParse(statementText, dialect) {
  const module = loadNspModule(dialect);
  const parser = new module.Parser();
  const ast = parser.astify(statementText, { database: NSP_DATABASE[dialect] });
  return Array.isArray(ast) ? ast : [ast];
}

export async function dbmlParse(statementText, dialect) {
  const format = DBML_FORMAT[dialect];
  if (!format) throw new Error(`No DBML format for ${dialect}`);
  if (!dbmlModule) {
    dbmlModule = await import(pathToFileURL(path.join(vendorRoot, "dbml-core/dbml-core.browser.js")).href);
  }
  const parser = new dbmlModule.Parser();
  return parser.parse(statementText, format);
}

export const TEST_LIBRARIES = { nspParse, dbmlParse };
