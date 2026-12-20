// Lazily loads the vendored parser libraries inside the browser.
// Failures are reported to callers so adapters can fall back to the built-in parser.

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

const DBML_FORMAT = {
  postgres: "postgres",
  mysql: "mysql",
  mariadb: "mysql",
  sqlserver: "mssql",
  oracle: "oracle"
};

const loadedScripts = new Map();
const nspModules = new Map();
let sequentialQueue = Promise.resolve();
let shimInstalled = false;
let dbmlModule = null;

function vendorUrl(relativePath) {
  return new URL(`../../vendor/${relativePath}`, import.meta.url).href;
}

function loadScript(url) {
  if (loadedScripts.has(url)) return loadedScripts.get(url);
  const promise = new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("Browser document is not available"));
      return;
    }
    const script = document.createElement("script");
    script.src = url;
    script.async = false;
    script.dataset.vendor = "database-studio";
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error(`Failed to load library: ${url}`)));
    document.head.appendChild(script);
  });
  loadedScripts.set(url, promise);
  return promise;
}

async function installShims() {
  if (shimInstalled) return;
  await loadScript(vendorUrl("big-integer/BigInteger.js"));
  const bigInt = globalThis.bigInt;
  if (typeof bigInt !== "function") throw new Error("big-integer failed to initialize");
  const previousRequire = globalThis.require;
  globalThis.require = function shimRequire(name) {
    if (name === "big-integer") return bigInt;
    if (typeof previousRequire === "function") return previousRequire(name);
    throw new Error(`Unsupported module requested by vendored library: ${name}`);
  };
  if (typeof globalThis.exports === "undefined") globalThis.exports = {};
  shimInstalled = true;
}

export async function loadNspModule(dialect) {
  const build = NSP_BUILD[dialect];
  if (!build) return null;
  if (nspModules.has(dialect)) return nspModules.get(dialect);
  const task = sequentialQueue.then(async () => {
    await installShims();
    globalThis.NodeSQLParser = undefined;
    await loadScript(vendorUrl(`node-sql-parser/${build}.js`));
    const module = globalThis.NodeSQLParser;
    if (!module || typeof module.Parser !== "function") {
      throw new Error(`node-sql-parser build '${build}' did not expose a Parser`);
    }
    nspModules.set(dialect, module);
    return module;
  });
  sequentialQueue = task.catch(() => {});
  return task;
}

export async function nspParse(statementText, dialect) {
  const module = await loadNspModule(dialect);
  if (!module) throw new Error(`No node-sql-parser build for dialect '${dialect}'`);
  const parser = new module.Parser();
  const database = NSP_DATABASE[dialect];
  const ast = parser.astify(statementText, { database });
  return Array.isArray(ast) ? ast : [ast];
}

export async function dbmlParse(statementText, dialect) {
  const format = DBML_FORMAT[dialect];
  if (!format) throw new Error(`DBML importer does not support dialect '${dialect}'`);
  if (!dbmlModule) {
    dbmlModule = await import(vendorUrl("dbml-core/dbml-core.browser.js"));
  }
  const parser = new dbmlModule.Parser();
  return parser.parse(statementText, format);
}

export function isDialectLibrarySupported(dialect) {
  return Boolean(NSP_BUILD[dialect]);
}

export function libraryInfo() {
  return {
    nodeSqlParser: { version: "5.3.12", builds: Object.keys(NSP_BUILD) },
    dbmlCore: { version: "13.1.1", formats: Object.keys(DBML_FORMAT) }
  };
}
