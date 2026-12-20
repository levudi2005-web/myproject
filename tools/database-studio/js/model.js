// USaD Database Studio — canonical data model (usad.database.model/1)
// All DBMS dialects are normalized into this single browser-side model.

export const MODEL_FORMAT = "usad.database.model/1";
export const PROJECT_FORMAT = "usad.database.project/1";

export const DIALECTS = ["postgres", "mariadb", "mysql", "oracle", "sqlserver", "sqlite"];

export const DIALECT_LABELS = {
  postgres: "PostgreSQL",
  mariadb: "MariaDB",
  mysql: "MySQL",
  oracle: "Oracle Database",
  sqlserver: "Microsoft SQL Server",
  sqlite: "SQLite"
};

export const VIEWS = ["erd", "mcd", "mld", "mpd", "chen"];
export const NOTATIONS = ["crowfoot", "1n"];
export const RELATION_TYPES = ["one-to-one", "one-to-many", "many-to-one", "many-to-many"];
export const CARDINALITIES = ["1:1", "1:N", "N:1", "N:M"];
export const REFERENTIAL_ACTIONS = ["", "CASCADE", "SET NULL", "RESTRICT", "NO ACTION", "SET DEFAULT"];

let counter = 0;

export function newId(prefix) {
  counter += 1;
  let random = "";
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      random = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
    }
  } catch {
    random = "";
  }
  if (!random) random = Math.random().toString(36).slice(2, 12);
  return `${prefix}_${random}${counter.toString(36)}`;
}

function normalizeNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeAction(value) {
  const upper = String(value ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  return REFERENTIAL_ACTIONS.includes(upper) ? upper : "";
}

export function createColumn(input = {}) {
  const nullable = input.nullable !== undefined ? Boolean(input.nullable) : !input.notNull;
  return {
    id: input.id || newId("c"),
    name: String(input.name ?? ""),
    type: String(input.type ?? "VARCHAR").toUpperCase(),
    length: normalizeNumber(input.length),
    precision: normalizeNumber(input.precision),
    scale: normalizeNumber(input.scale),
    nullable,
    notNull: !nullable,
    primaryKey: Boolean(input.primaryKey),
    unique: Boolean(input.unique),
    autoIncrement: Boolean(input.autoIncrement),
    defaultValue: input.defaultValue === undefined || input.defaultValue === null ? null : String(input.defaultValue),
    note: String(input.note ?? ""),
    originalType: input.originalType ? String(input.originalType) : ""
  };
}

export function createTable(input = {}) {
  return {
    id: input.id || newId("t"),
    schema: String(input.schema ?? ""),
    name: String(input.name ?? "new_table"),
    color: String(input.color ?? ""),
    note: String(input.note ?? ""),
    external: Boolean(input.external),
    collapsed: Boolean(input.collapsed),
    columns: Array.isArray(input.columns) ? input.columns.map(createColumn) : [],
    indexes: Array.isArray(input.indexes)
      ? input.indexes.map((index) => ({
          id: index.id || newId("i"),
          name: String(index.name ?? ""),
          columns: Array.isArray(index.columns) ? index.columns.slice() : [],
          unique: Boolean(index.unique)
        }))
      : [],
    checks: Array.isArray(input.checks)
      ? input.checks.map((check) => ({
          id: check.id || newId("k"),
          name: String(check.name ?? ""),
          expression: String(check.expression ?? "")
        }))
      : []
  };
}

export function createRelation(input = {}) {
  return {
    id: input.id || newId("r"),
    fromTable: String(input.fromTable ?? ""),
    fromColumns: Array.isArray(input.fromColumns) ? input.fromColumns.slice() : [],
    toTable: String(input.toTable ?? ""),
    toColumns: Array.isArray(input.toColumns) ? input.toColumns.slice() : [],
    relationType: RELATION_TYPES.includes(input.relationType) ? input.relationType : "many-to-one",
    cardinality: CARDINALITIES.includes(input.cardinality) ? input.cardinality : "1:N",
    nullable: input.nullable === undefined ? true : Boolean(input.nullable),
    onDelete: normalizeAction(input.onDelete),
    onUpdate: normalizeAction(input.onUpdate),
    constraintName: String(input.constraintName ?? "")
  };
}

function normalizePositions(positions) {
  const out = {};
  if (!positions || typeof positions !== "object") return out;
  for (const [id, position] of Object.entries(positions)) {
    if (!position) continue;
    const x = Number(position.x);
    const y = Number(position.y);
    if (Number.isFinite(x) && Number.isFinite(y)) out[id] = { x, y };
  }
  return out;
}

export function createModel(input = {}) {
  const model = {
    format: MODEL_FORMAT,
    dialect: DIALECTS.includes(input.dialect) ? input.dialect : "postgres",
    tables: Array.isArray(input.tables) ? input.tables.map(createTable) : [],
    relations: Array.isArray(input.relations) ? input.relations.map(createRelation) : [],
    positions: normalizePositions(input.positions),
    associationPositions: normalizePositions(input.associationPositions),
    meta: {
      name: String(input.meta?.name ?? ""),
      view: VIEWS.includes(input.meta?.view) ? input.meta.view : "erd",
      notation: NOTATIONS.includes(input.meta?.notation) ? input.meta.notation : "crowfoot",
      showTypes: input.meta?.showTypes !== false,
      layoutDirection: ["RIGHT", "LEFT", "DOWN", "UP"].includes(input.meta?.layoutDirection)
        ? input.meta.layoutDirection
        : "RIGHT"
    }
  };
  return reconcileModel(model);
}

// Keeps derived flags consistent (notNull <-> nullable, primary keys imply not null,
// dangling relations and positions are removed, missing positions are filled).
export function reconcileModel(model) {
  const tables = model.tables;
  const tableById = new Map(tables.map((table) => [table.id, table]));
  const columnIds = new Map(tables.map((table) => [table.id, new Set(table.columns.map((column) => column.id))]));

  for (const table of tables) {
    const seenNames = new Set();
    for (const column of table.columns) {
      column.notNull = !column.nullable;
      if (column.primaryKey) {
        column.notNull = true;
        column.nullable = false;
      }
      if (!column.name) column.name = "column";
      if (seenNames.has(column.name.toLowerCase())) {
        let suffix = 2;
        const base = column.name;
        while (seenNames.has(`${base}_${suffix}`.toLowerCase())) suffix += 1;
        column.name = `${base}_${suffix}`;
      }
      seenNames.add(column.name.toLowerCase());
    }
    table.indexes = table.indexes.filter((index) => {
      index.columns = index.columns.filter((columnId) => columnIds.get(table.id).has(columnId));
      return index.columns.length > 0;
    });
  }

  model.relations = model.relations.filter((relation) => {
    if (!tableById.has(relation.fromTable) || !tableById.has(relation.toTable)) return false;
    relation.fromColumns = relation.fromColumns.filter((cid) => columnIds.get(relation.fromTable)?.has(cid));
    relation.toColumns = relation.toColumns.filter((cid) => columnIds.get(relation.toTable)?.has(cid));
    return relation.fromColumns.length > 0 && relation.toColumns.length > 0;
  });

  const gridColumns = tables.length <= 4 ? 2 : 3;
  for (const table of tables) {
    if (!model.positions[table.id]) {
      const index = tables.indexOf(table);
      model.positions[table.id] = {
        x: 80 + (index % gridColumns) * 330,
        y: 80 + Math.floor(index / gridColumns) * 280
      };
    }
  }
  for (const id of Object.keys(model.positions)) {
    if (!tableById.has(id)) delete model.positions[id];
  }

  if (!model.associationPositions || typeof model.associationPositions !== "object") {
    model.associationPositions = {};
  }
  model.associationPositions = normalizePositions(model.associationPositions);
  const relationIds = new Set(model.relations.map((relation) => relation.id));
  for (const id of Object.keys(model.associationPositions)) {
    const junctionMatch = /^assoc_t_(.+)$/.exec(id);
    const relationMatch = /^assoc_r_(.+)$/.exec(id);
    if (junctionMatch && tableById.has(junctionMatch[1])) continue;
    if (relationMatch && relationIds.has(relationMatch[1])) continue;
    delete model.associationPositions[id];
  }

  for (const relation of model.relations) {
    const fromTable = tableById.get(relation.fromTable);
    const uniqueSet = isUniqueColumnSet(fromTable, relation.fromColumns);
    if (uniqueSet) {
      relation.relationType = "one-to-one";
      relation.cardinality = "1:1";
    } else {
      relation.relationType = "many-to-one";
      relation.cardinality = "1:N";
    }
    relation.nullable = relation.fromColumns.some((cid) => {
      const column = fromTable.columns.find((item) => item.id === cid);
      return !column || column.nullable;
    });
  }

  return model;
}

export function isUniqueColumnSet(table, columnIds) {
  if (!table || !columnIds.length) return false;
  const set = new Set(columnIds);
  const pk = table.columns.filter((column) => column.primaryKey).map((column) => column.id);
  if (pk.length === set.size && pk.every((id) => set.has(id))) return true;
  if (columnIds.length === 1) {
    const column = table.columns.find((item) => item.id === columnIds[0]);
    if (column && column.unique) return true;
  }
  return table.indexes.some(
    (index) => index.unique && index.columns.length === set.size && index.columns.every((id) => set.has(id))
  );
}

export function cloneModel(model) {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(model);
    } catch {
      /* fall through to JSON clone */
    }
  }
  return JSON.parse(JSON.stringify(model));
}

// Association nodes in conceptual (MCD/Chen) views have synthetic ids such as
// assoc_r_<relationId> and assoc_t_<tableId>; their positions live outside the
// table position map but travel with the model for undo/redo/persistence.
export function isAssociationPositionKey(id) {
  return typeof id === "string" && /^assoc_[rt]_/.test(id);
}

export function findTable(model, tableId) {
  return model.tables.find((table) => table.id === tableId) || null;
}

export function findColumn(model, tableId, columnId) {
  const table = findTable(model, tableId);
  if (!table) return null;
  return table.columns.find((column) => column.id === columnId) || null;
}

export function findTableByName(model, name, schema = "") {
  const lower = String(name).toLowerCase();
  const lowerSchema = String(schema || "").toLowerCase();
  return (
    model.tables.find(
      (table) => table.name.toLowerCase() === lower && (table.schema || "").toLowerCase() === lowerSchema
    ) ||
    model.tables.find((table) => table.name.toLowerCase() === lower && !table.schema) ||
    model.tables.find((table) => table.name.toLowerCase() === lower) ||
    null
  );
}

export function getPosition(model, tableId) {
  return model.positions[tableId] || { x: 0, y: 0 };
}

export function getPrimaryKeyColumns(table) {
  return table ? table.columns.filter((column) => column.primaryKey) : [];
}

// Returns a map: "tableId:columnId" -> [{ relation, index }, ...] for FK columns.
export function getForeignKeyMap(model) {
  const map = new Map();
  for (const relation of model.relations) {
    relation.fromColumns.forEach((columnId, index) => {
      const key = `${relation.fromTable}:${columnId}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({ relation, index });
    });
  }
  return map;
}

// A junction table holds a composite PK that is entirely made of FK columns.
export function isJunctionTable(model, table) {
  if (!table) return false;
  const pk = getPrimaryKeyColumns(table);
  if (pk.length < 2) return false;
  const fkColumns = new Set();
  for (const relation of model.relations) {
    if (relation.fromTable === table.id) relation.fromColumns.forEach((id) => fkColumns.add(id));
  }
  return pk.every((column) => fkColumns.has(column.id));
}

export function tableDisplayName(table) {
  return table.schema ? `${table.schema}.${table.name}` : table.name;
}

export function countModel(model) {
  return {
    tables: model.tables.length,
    columns: model.tables.reduce((sum, table) => sum + table.columns.length, 0),
    relations: model.relations.length
  };
}

export function isValidModelShape(value) {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof value.format === "string" &&
      Array.isArray(value.tables) &&
      Array.isArray(value.relations)
  );
}

export function normalizeImportedModel(value) {
  if (!isValidModelShape(value)) throw new Error("Invalid model");
  const model = createModel(value);
  model.meta.name = String(value.meta?.name ?? "");
  model.meta.view = VIEWS.includes(value.meta?.view) ? value.meta.view : "erd";
  model.meta.notation = NOTATIONS.includes(value.meta?.notation) ? value.meta.notation : "crowfoot";
  model.meta.showTypes = value.meta?.showTypes !== false;
  return model;
}
