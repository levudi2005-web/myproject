// Normalizes dialect-specific SQL data types into canonical type names.

const TYPE_SYNONYMS = {
  INT: "INT",
  INTEGER: "INT",
  INT4: "INT",
  MEDIUMINT: "INT",
  PLS_INTEGER: "INT",
  BINARY_INTEGER: "INT",
  SMALLINT: "SMALLINT",
  INT2: "SMALLINT",
  TINYINT: "TINYINT",
  BYTEINT: "TINYINT",
  BIGINT: "BIGINT",
  INT8: "BIGINT",
  SERIAL: "INT",
  SERIAL4: "INT",
  BIGSERIAL: "BIGINT",
  SERIAL8: "BIGINT",
  SMALLSERIAL: "SMALLINT",
  DECIMAL: "DECIMAL",
  NUMERIC: "DECIMAL",
  NUMBER: "DECIMAL",
  DEC: "DECIMAL",
  FIXED: "DECIMAL",
  MONEY: "DECIMAL",
  SMALLMONEY: "DECIMAL",
  FLOAT: "FLOAT",
  REAL: "FLOAT",
  DOUBLE: "DOUBLE",
  "DOUBLE PRECISION": "DOUBLE",
  BINARY_FLOAT: "FLOAT",
  BINARY_DOUBLE: "DOUBLE",
  VARCHAR: "VARCHAR",
  VARCHAR2: "VARCHAR",
  NVARCHAR: "NVARCHAR",
  NVARCHAR2: "NVARCHAR",
  "CHARACTER VARYING": "VARCHAR",
  "CHAR VARYING": "VARCHAR",
  "NATIONAL CHARACTER VARYING": "NVARCHAR",
  "NATIONAL CHAR VARYING": "NVARCHAR",
  STRING: "VARCHAR",
  CHAR: "CHAR",
  CHARACTER: "CHAR",
  NCHAR: "NCHAR",
  "NATIONAL CHARACTER": "NCHAR",
  "NATIONAL CHAR": "NCHAR",
  BPCHAR: "CHAR",
  TEXT: "TEXT",
  TINYTEXT: "TINYTEXT",
  MEDIUMTEXT: "MEDIUMTEXT",
  LONGTEXT: "LONGTEXT",
  CLOB: "TEXT",
  NCLOB: "TEXT",
  NTEXT: "TEXT",
  BOOLEAN: "BOOLEAN",
  BOOL: "BOOLEAN",
  BIT: "BOOLEAN",
  DATE: "DATE",
  TIME: "TIME",
  "TIME WITHOUT TIME ZONE": "TIME",
  "TIME WITH TIME ZONE": "TIMETZ",
  TIMETZ: "TIMETZ",
  DATETIME: "DATETIME",
  DATETIME2: "DATETIME",
  SMALLDATETIME: "DATETIME",
  TIMESTAMP: "TIMESTAMP",
  "TIMESTAMP WITHOUT TIME ZONE": "TIMESTAMP",
  "TIMESTAMP WITH TIME ZONE": "TIMESTAMPTZ",
  TIMESTAMPTZ: "TIMESTAMPTZ",
  DATETIMEOFFSET: "TIMESTAMPTZ",
  BLOB: "BLOB",
  BYTEA: "BLOB",
  VARBINARY: "VARBINARY",
  BINARY: "BINARY",
  IMAGE: "BLOB",
  RAW: "BLOB",
  "LONG RAW": "BLOB",
  LONGBLOB: "BLOB",
  MEDIUMBLOB: "BLOB",
  TINYBLOB: "BLOB",
  UUID: "UUID",
  UNIQUEIDENTIFIER: "UUID",
  JSON: "JSON",
  JSONB: "JSON",
  ENUM: "ENUM",
  SET: "SET",
  XML: "XML",
  INTERVAL: "INTERVAL"
};

const SERIAL_TYPES = new Set(["SERIAL", "SERIAL4", "BIGSERIAL", "SERIAL8", "SMALLSERIAL"]);

const LENGTH_TYPES = new Set(["VARCHAR", "NVARCHAR", "CHAR", "NCHAR", "VARBINARY", "BINARY", "TINYTEXT", "MEDIUMTEXT", "LONGTEXT", "TINYBLOB", "MEDIUMBLOB", "LONGBLOB"]);
const NUMERIC_TYPES = new Set(["DECIMAL", "FLOAT", "DOUBLE"]);

export function normalizeTypeName(rawName) {
  const cleaned = String(rawName ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
  if (!cleaned) return { type: "VARCHAR", key: "VARCHAR" };
  const withoutModifiers = cleaned
    .replace(/\s+(UNSIGNED|SIGNED|ZEROFILL|PRECISION)$/g, "")
    .trim();
  const key = withoutModifiers;
  if (TYPE_SYNONYMS[key]) return { type: TYPE_SYNONYMS[key], key: cleaned };
  if (TYPE_SYNONYMS[cleaned]) return { type: TYPE_SYNONYMS[cleaned], key: cleaned };
  // Fall back to the first word for unknown parameterized types.
  const first = cleaned.split(" ")[0];
  return { type: TYPE_SYNONYMS[first] || first, key: cleaned };
}

/**
 * Builds canonical column type fields.
 * @param {string} rawName e.g. "VARCHAR", "NUMBER", "DOUBLE PRECISION"
 * @param {Array<{value:string,type:string}>} args tokens inside parentheses
 * @param {string} dialect
 */
export function buildType(rawName, args = [], dialect = "postgres") {
  const { type, key } = normalizeTypeName(rawName);
  const numbers = args.filter((arg) => arg.type === "number").map((arg) => Number(arg.value));
  const result = {
    type,
    length: null,
    precision: null,
    scale: null,
    originalType: key
  };
  const isSerial = SERIAL_TYPES.has(key);
  if (isSerial) {
    result.originalType = key;
  }
  if (type === "ENUM" || type === "SET") {
    const raw = `(${args.map((arg) => arg.raw).join(", ")})`;
    result.originalType = `${key}${raw.replace(/\s+,/g, ",")}`;
    result.length = args.filter((arg) => arg.type === "string").length || null;
    return result;
  }
  if (NUMERIC_TYPES.has(type)) {
    if (numbers.length >= 1) result.precision = numbers[0];
    if (numbers.length >= 2) result.scale = numbers[1];
    if (type === "FLOAT" && numbers.length === 1) result.precision = numbers[0];
  } else if (LENGTH_TYPES.has(type)) {
    if (numbers.length >= 1) result.length = numbers[0];
  } else if (type === "TIMESTAMP" || type === "TIME" || type === "TIMETZ" || type === "TIMESTAMPTZ" || type === "DATETIME") {
    if (numbers.length >= 1) result.scale = numbers[0];
  } else if (type === "INT" || type === "BIGINT" || type === "SMALLINT" || type === "TINYINT") {
    if (numbers.length >= 1) result.length = numbers[0];
  } else if (numbers.length >= 1) {
    result.precision = numbers[0];
    if (numbers.length >= 2) result.scale = numbers[1];
  }
  if (isSerial) result.serial = true;
  return result;
}

export const TYPE_SYNONYM_KEYS = Object.keys(TYPE_SYNONYMS);
