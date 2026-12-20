// Model mutation commands. Every command mutates a cloned model draft; the store
// wraps them with history snapshots (undo/redo) and reconciliation.

import {
  createColumn,
  createRelation,
  createTable,
  findTable,
  isAssociationPositionKey,
  newId
} from "./model.js";

function writePosition(model, id, x, y) {
  const clean = { x: Math.round(Number(x) || 0), y: Math.round(Number(y) || 0) };
  if (findTable(model, id)) {
    model.positions[id] = clean;
    return true;
  }
  if (isAssociationPositionKey(id)) {
    if (!model.associationPositions) model.associationPositions = {};
    model.associationPositions[id] = clean;
    return true;
  }
  return false;
}

function uniqueName(existingNames, base) {
  const taken = new Set(existingNames.map((name) => name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let suffix = 2;
  while (taken.has(`${base}_${suffix}`.toLowerCase())) suffix += 1;
  return `${base}_${suffix}`;
}

function singularize(name) {
  const text = String(name || "ref");
  if (/ies$/i.test(text)) return text.replace(/ies$/i, "y");
  if (/ses$/i.test(text)) return text.replace(/es$/i, "");
  if (/s$/i.test(text) && !/ss$/i.test(text)) return text.slice(0, -1);
  return text;
}

export function nextTableName(model, base = "new_table") {
  return uniqueName(model.tables.map((table) => table.name), base);
}

export function nextColumnName(table, base = "column") {
  return uniqueName(table.columns.map((column) => column.name), base);
}

function nextPosition(model) {
  const count = model.tables.length;
  return { x: 80 + (count % 4) * 340 + Math.floor(count / 4) * 20, y: 80 + Math.floor(count / 4) * 260 };
}

export function addTable(model, payload = {}) {
  const table = createTable({
    name: payload.name ? String(payload.name) : nextTableName(model),
    schema: payload.schema || "",
    columns: payload.columns || [
      createColumn({ name: "id", type: "INT", primaryKey: true, nullable: false, autoIncrement: true })
    ]
  });
  const position = payload.x !== undefined && payload.y !== undefined ? { x: payload.x, y: payload.y } : nextPosition(model);
  model.positions[table.id] = position;
  model.tables.push(table);
  return { tableId: table.id, columnId: table.columns[0]?.id };
}

export function deleteTable(model, { tableId }) {
  model.tables = model.tables.filter((table) => table.id !== tableId);
  model.relations = model.relations.filter((relation) => relation.fromTable !== tableId && relation.toTable !== tableId);
  delete model.positions[tableId];
  if (model.associationPositions) delete model.associationPositions[`assoc_t_${tableId}`];
}

export function renameTable(model, { tableId, name }) {
  const table = findTable(model, tableId);
  if (table && String(name).trim()) table.name = String(name).trim();
}

export function duplicateTable(model, { tableId }) {
  const source = findTable(model, tableId);
  if (!source) return null;
  const copy = JSON.parse(JSON.stringify(source));
  copy.id = newId("t");
  copy.name = uniqueName(model.tables.map((table) => table.name), `${source.name}_copy`);
  const columnIdMap = new Map();
  for (const column of copy.columns) {
    const newColumnId = newId("c");
    columnIdMap.set(column.id, newColumnId);
    column.id = newColumnId;
  }
  for (const index of copy.indexes) {
    index.id = newId("i");
    index.columns = index.columns.map((id) => columnIdMap.get(id)).filter(Boolean);
  }
  for (const check of copy.checks) check.id = newId("k");
  const sourcePosition = model.positions[source.id] || { x: 80, y: 80 };
  model.positions[copy.id] = { x: sourcePosition.x + 48, y: sourcePosition.y + 48 };
  model.tables.push(copy);
  for (const relation of model.relations.filter((item) => item.fromTable === source.id)) {
    model.relations.push({
      ...relation,
      id: newId("r"),
      fromTable: copy.id,
      fromColumns: relation.fromColumns.map((id) => columnIdMap.get(id)).filter(Boolean),
      constraintName: ""
    });
  }
  return { tableId: copy.id };
}

export function addColumn(model, { tableId, column = {}, afterColumnId = null }) {
  const table = findTable(model, tableId);
  if (!table) return null;
  const created = createColumn({
    name: column.name || nextColumnName(table),
    type: column.type || "VARCHAR",
    length: column.length !== undefined ? column.length : column.type ? undefined : 255,
    precision: column.precision,
    scale: column.scale,
    nullable: column.nullable === undefined ? true : column.nullable,
    primaryKey: Boolean(column.primaryKey),
    unique: Boolean(column.unique),
    autoIncrement: Boolean(column.autoIncrement),
    defaultValue: column.defaultValue
  });
  if (column.name && table.columns.some((item) => item.name === created.name)) {
    created.name = uniqueName(table.columns.map((item) => item.name), created.name);
  }
  const index = afterColumnId ? table.columns.findIndex((item) => item.id === afterColumnId) : -1;
  if (index >= 0) table.columns.splice(index + 1, 0, created);
  else table.columns.push(created);
  return { columnId: created.id };
}

export function deleteColumn(model, { tableId, columnId }) {
  const table = findTable(model, tableId);
  if (!table) return;
  table.columns = table.columns.filter((column) => column.id !== columnId);
  table.indexes = table.indexes
    .map((index) => ({ ...index, columns: index.columns.filter((id) => id !== columnId) }))
    .filter((index) => index.columns.length > 0);
  model.relations = model.relations.filter(
    (relation) => !relation.fromColumns.includes(columnId) && !relation.toColumns.includes(columnId)
  );
}

export function updateColumn(model, { tableId, columnId, changes = {} }) {
  const table = findTable(model, tableId);
  const column = table?.columns.find((item) => item.id === columnId);
  if (!column) return;
  const allowed = [
    "name", "type", "length", "precision", "scale", "nullable", "primaryKey", "unique", "autoIncrement", "defaultValue", "note"
  ];
  for (const key of allowed) {
    if (changes[key] === undefined) continue;
    if (["length", "precision", "scale"].includes(key)) {
      column[key] = changes[key] === null || changes[key] === "" ? null : Number(changes[key]);
      if (column[key] !== null && !Number.isFinite(column[key])) column[key] = null;
    } else if (["nullable", "primaryKey", "unique", "autoIncrement"].includes(key)) {
      column[key] = Boolean(changes[key]);
    } else if (key === "defaultValue") {
      column.defaultValue = changes.defaultValue === "" || changes.defaultValue === null ? null : String(changes.defaultValue);
    } else {
      column[key] = String(changes[key]);
    }
  }
  if (column.primaryKey) column.nullable = false;
  column.notNull = !column.nullable;
}

export function toggleColumnFlag(model, { tableId, columnId, flag }) {
  const table = findTable(model, tableId);
  const column = table?.columns.find((item) => item.id === columnId);
  if (!column) return;
  if (flag === "nullable") {
    column.nullable = column.primaryKey ? false : !column.nullable;
  } else if (["primaryKey", "unique", "autoIncrement"].includes(flag)) {
    column[flag] = !column[flag];
  }
  if (column.primaryKey) column.nullable = false;
  column.notNull = !column.nullable;
}

export function moveColumn(model, { tableId, columnId, direction }) {
  const table = findTable(model, tableId);
  if (!table) return;
  const index = table.columns.findIndex((column) => column.id === columnId);
  const target = index + (direction === "up" ? -1 : 1);
  if (index < 0 || target < 0 || target >= table.columns.length) return;
  const [column] = table.columns.splice(index, 1);
  table.columns.splice(target, 0, column);
}

export function addRelation(model, payload) {
  const fromTable = findTable(model, payload.fromTableId);
  const toTable = findTable(model, payload.toTableId);
  if (!fromTable || !toTable) throw new Error("unknown_table");
  const toColumns =
    Array.isArray(payload.toColumns) && payload.toColumns.length
      ? payload.toColumns
      : toTable.columns.filter((column) => column.primaryKey).map((column) => column.id);
  if (!toColumns.length) throw new Error("target_has_no_primary_key");
  const fromColumns = Array.isArray(payload.fromColumns) ? payload.fromColumns.slice() : [];
  const createdColumns = [];

  if (payload.createColumns || !fromColumns.length) {
    for (const targetColumnId of toColumns) {
      const targetColumn = toTable.columns.find((column) => column.id === targetColumnId);
      if (!targetColumn) continue;
      const base = `${singularize(toTable.name)}_${targetColumn.name}`;
      const name = uniqueName(fromTable.columns.map((column) => column.name), base);
      const created = createColumn({
        name,
        type: targetColumn.type,
        length: targetColumn.length,
        precision: targetColumn.precision,
        scale: targetColumn.scale,
        nullable: payload.options?.nullable !== undefined ? payload.options.nullable : true
      });
      fromTable.columns.push(created);
      createdColumns.push(created.id);
      fromColumns.push(created.id);
    }
  }
  if (!fromColumns.length || fromColumns.length !== toColumns.length) throw new Error("column_count_mismatch");

  const existing = model.relations.find(
    (relation) =>
      relation.fromTable === fromTable.id &&
      relation.toTable === toTable.id &&
      relation.fromColumns.join(",") === fromColumns.join(",") &&
      relation.toColumns.join(",") === toColumns.join(",")
  );
  if (existing) return { relationId: existing.id, createdColumns };

  const relation = createRelation({
    fromTable: fromTable.id,
    fromColumns,
    toTable: toTable.id,
    toColumns,
    constraintName: payload.options?.constraintName || "",
    onDelete: payload.options?.onDelete || "",
    onUpdate: payload.options?.onUpdate || "",
    nullable: payload.options?.nullable
  });
  model.relations.push(relation);
  return { relationId: relation.id, createdColumns };
}

export function addRelationByColumn(model, { fromTableId, fromColumnId, toTableId, toColumnId = null }) {
  const toTable = findTable(model, toTableId);
  if (!toTable) throw new Error("unknown_table");
  let toColumns;
  if (toColumnId) toColumns = [toColumnId];
  else {
    const pk = toTable.columns.filter((column) => column.primaryKey);
    if (pk.length !== 1) throw new Error("composite_target_requires_columns");
    toColumns = [pk[0].id];
  }
  return addRelation(model, { fromTableId, fromColumns: [fromColumnId], toTableId, toColumns });
}

export function updateRelation(model, { relationId, changes = {} }) {
  const relation = model.relations.find((item) => item.id === relationId);
  if (!relation) return;
  if (changes.constraintName !== undefined) relation.constraintName = String(changes.constraintName);
  if (changes.onDelete !== undefined) relation.onDelete = String(changes.onDelete).toUpperCase();
  if (changes.onUpdate !== undefined) relation.onUpdate = String(changes.onUpdate).toUpperCase();
  if (changes.nullable !== undefined) relation.nullable = Boolean(changes.nullable);
  if (changes.cardinality !== undefined) relation.cardinality = String(changes.cardinality);
  if (changes.relationType !== undefined) relation.relationType = String(changes.relationType);
  if (Array.isArray(changes.fromColumns) && changes.fromColumns.length) relation.fromColumns = changes.fromColumns.slice();
  if (Array.isArray(changes.toColumns) && changes.toColumns.length) relation.toColumns = changes.toColumns.slice();
}

export function deleteRelation(model, { relationId }) {
  model.relations = model.relations.filter((relation) => relation.id !== relationId);
  if (model.associationPositions) delete model.associationPositions[`assoc_r_${relationId}`];
}

export function setPosition(model, { tableId, x, y }) {
  writePosition(model, tableId, x, y);
}

export function setPositions(model, { positions }) {
  if (!positions || typeof positions !== "object") return;
  for (const [id, position] of Object.entries(positions)) {
    if (!position) continue;
    writePosition(model, id, position.x, position.y);
  }
}

export function setTableProperties(model, { tableId, changes = {} }) {
  const table = findTable(model, tableId);
  if (!table) return;
  if (changes.name !== undefined && String(changes.name).trim()) table.name = String(changes.name).trim();
  if (changes.schema !== undefined) table.schema = String(changes.schema).trim();
  if (changes.color !== undefined) table.color = String(changes.color);
  if (changes.note !== undefined) table.note = String(changes.note);
  if (changes.collapsed !== undefined) table.collapsed = Boolean(changes.collapsed);
}

export function addIndex(model, { tableId, name = "", columns = [], unique = false }) {
  const table = findTable(model, tableId);
  if (!table || !columns.length) return null;
  const valid = columns.filter((id) => table.columns.some((column) => column.id === id));
  if (!valid.length) return null;
  const index = { id: newId("i"), name: String(name || ""), columns: valid, unique: Boolean(unique) };
  table.indexes.push(index);
  return { indexId: index.id };
}

export function deleteIndex(model, { tableId, indexId }) {
  const table = findTable(model, tableId);
  if (!table) return;
  table.indexes = table.indexes.filter((index) => index.id !== indexId);
}

export function setModelMeta(model, { changes = {} }) {
  if (changes.name !== undefined) model.meta.name = String(changes.name);
  if (changes.dialect !== undefined) model.dialect = String(changes.dialect);
  if (changes.view !== undefined) model.meta.view = String(changes.view);
  if (changes.notation !== undefined) model.meta.notation = String(changes.notation);
  if (changes.layoutDirection !== undefined) model.meta.layoutDirection = String(changes.layoutDirection);
}

export function replaceModelContent(model, nextModel) {
  model.tables = nextModel.tables;
  model.relations = nextModel.relations;
  model.positions = nextModel.positions;
  model.associationPositions = nextModel.associationPositions || {};
  model.meta = { ...model.meta, ...nextModel.meta };
}
