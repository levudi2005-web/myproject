// SQL formatting wrapper around the vendored sql-formatter (loaded as a classic script).
// Formatting never throws into the UI: on failure the original SQL is returned with an error code.

const LANGUAGE_BY_DIALECT = {
  postgres: "postgresql",
  mysql: "mysql",
  mariadb: "mariadb",
  oracle: "plsql",
  sqlserver: "transactsql",
  sqlite: "sqlite"
};

export function isFormatterAvailable() {
  return Boolean(globalThis.sqlFormatter && typeof globalThis.sqlFormatter.format === "function");
}

export function formatSql(sql, dialect = "postgres", options = {}) {
  const source = String(sql ?? "");
  if (!isFormatterAvailable()) {
    return { sql: source, formatted: false, error: "formatter_unavailable" };
  }
  try {
    const formatted = globalThis.sqlFormatter.format(source, {
      language: LANGUAGE_BY_DIALECT[dialect] || "sql",
      tabWidth: Number.isInteger(options.tabWidth) ? options.tabWidth : 2,
      useTabs: Boolean(options.useTabs),
      keywordCase: options.keywordCase || "upper",
      indentStyle: options.indentStyle || "standard",
      newlineBeforeSemicolon: false,
      linesBetweenQueries: 1
    });
    return { sql: formatted, formatted: true, error: null };
  } catch (error) {
    return { sql: source, formatted: false, error: String(error?.message || error) };
  }
}

export { LANGUAGE_BY_DIALECT };
