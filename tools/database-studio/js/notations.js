// Builds view-models for ERD, MCD, MLD, MPD and Chen notation.
// Each view is a genuine transformation of the canonical model:
//  - MCD/Chen hide foreign keys and turn junction tables + relations into associations
//  - MLD hides physical types and shows only logical columns with PK/FK markers
//  - MPD/ERD show physical types, defaults, nullability and indexes.

import { getForeignKeyMap, isJunctionTable, isUniqueColumnSet, tableDisplayName, findTable } from "./model.js";

export const VIEW_ORDER = ["erd", "mcd", "mld", "mpd", "chen"];

export function formatColumnType(column) {
  const type = column.type || "";
  const length = column.length !== null && column.length !== undefined ? `(${column.length})` : "";
  const precision =
    column.precision !== null && column.precision !== undefined
      ? `(${column.precision}${column.scale !== null && column.scale !== undefined ? `,${column.scale}` : ""})`
      : "";
  if (["VARCHAR", "NVARCHAR", "CHAR", "NCHAR", "VARBINARY", "BINARY"].includes(type)) return `${type}${length}`;
  if (["DECIMAL", "FLOAT", "DOUBLE"].includes(type)) return `${type}${precision}`;
  if (type === "TINYINT" && column.length !== null && column.length !== undefined) return `${type}${length}`;
  return type;
}

function columnView(column, table, fkMap, options = {}) {
  const fkEntries = fkMap.get(`${table.id}:${column.id}`) || [];
  return {
    id: column.id,
    name: column.name,
    typeText: options.showTypes === false ? "" : formatColumnType(column),
    defaultValue: options.showDefaults ? column.defaultValue : null,
    note: column.note || "",
    labels: {
      pk: Boolean(column.primaryKey),
      fk: fkEntries.length > 0,
      uq: Boolean(column.unique),
      nn: !column.nullable,
      ai: Boolean(column.autoIncrement)
    }
  };
}

function tableNode(table, model, fkMap, view) {
  const showTypes = view === "erd" || view === "mpd";
  const showDefaults = view === "mpd";
  return {
    id: table.id,
    kind: view === "mcd" || view === "chen" ? "entity" : "table",
    shape: view === "chen" ? "rectangle" : "table",
    tableId: table.id,
    name: table.name,
    schema: table.schema || "",
    displayName: tableDisplayName(table),
    color: table.color || "",
    note: table.note || "",
    collapsed: Boolean(table.collapsed),
    external: Boolean(table.external),
    indexCount: table.indexes.length,
    checkCount: table.checks.length,
    columns: table.columns.map((column) => columnView(column, table, fkMap, { showTypes, showDefaults }))
  };
}

function buildTableEdges(model, view) {
  const edges = [];
  for (const relation of model.relations) {
    const fromTable = findTable(model, relation.fromTable);
    const toTable = findTable(model, relation.toTable);
    if (!fromTable || !toTable) continue;
    const composite = relation.fromColumns.length > 1;
    const fromNames = relation.fromColumns.map((id) => fromTable.columns.find((column) => column.id === id)?.name || "").filter(Boolean);
    const toNames = relation.toColumns.map((id) => toTable.columns.find((column) => column.id === id)?.name || "").filter(Boolean);
    const oneToOne = relation.cardinality === "1:1" || relation.relationType === "one-to-one";
    const edge = {
      id: relation.id,
      kind: "fk",
      relationId: relation.id,
      fromNode: fromTable.id,
      toNode: toTable.id,
      fromColumns: relation.fromColumns.slice(),
      toColumns: relation.toColumns.slice(),
      label: `${fromNames.join(", ")} → ${toNames.join(", ")}`,
      constraintName: relation.constraintName || "",
      fromCard: view === "mld" ? "N" : oneToOne ? "1" : "N",
      toCard: "1",
      cardinality: oneToOne ? "1:1" : "1:N",
      notation: view === "mld" ? "1n" : undefined,
      nullable: relation.nullable,
      onDelete: relation.onDelete,
      onUpdate: relation.onUpdate,
      composite
    };
    edges.push(edge);
  }
  return edges;
}

function buildConceptualView(model, view) {
  const fkMap = getForeignKeyMap(model);
  const junctionTables = new Set(model.tables.filter((table) => isJunctionTable(model, table)).map((table) => table.id));
  const nodes = [];
  const edges = [];
  const nodeIdByTable = new Map();

  for (const table of model.tables) {
    if (junctionTables.has(table.id)) {
      const nodeId = `assoc_t_${table.id}`;
      nodeIdByTable.set(table.id, nodeId);
      const attributes = table.columns.filter((column) => {
        if (column.primaryKey) return false;
        const fk = fkMap.get(`${table.id}:${column.id}`) || [];
        return fk.length === 0;
      });
      nodes.push({
        id: nodeId,
        kind: "association",
        shape: "diamond",
        tableId: table.id,
        associationType: "junction",
        name: table.name,
        schema: table.schema || "",
        displayName: tableDisplayName(table),
        color: table.color || "",
        note: table.note || "",
        columns: attributes.map((column) => columnView(column, table, fkMap, { showTypes: false, showDefaults: false }))
      });
    } else {
      nodeIdByTable.set(table.id, table.id);
      const attributes = table.columns.filter((column) => {
        const fk = fkMap.get(`${table.id}:${column.id}`) || [];
        return fk.length === 0;
      });
      nodes.push({
        id: table.id,
        kind: "entity",
        shape: view === "chen" ? "rectangle" : "entity",
        tableId: table.id,
        name: table.name,
        schema: table.schema || "",
        displayName: tableDisplayName(table),
        color: table.color || "",
        note: table.note || "",
        collapsed: Boolean(table.collapsed),
        columns: attributes.map((column) => columnView(column, table, fkMap, { showTypes: false, showDefaults: false }))
      });
    }
  }

  const maxCard = (card) => {
    if (view !== "chen") return card;
    return card.endsWith(",1") || card === "1,1" ? (card.startsWith("0") ? "0,1" : "1") : card.startsWith("0") ? "0,N" : "N";
  };

  for (const relation of model.relations) {
    const fromTable = findTable(model, relation.fromTable);
    const toTable = findTable(model, relation.toTable);
    if (!fromTable || !toTable) continue;
    const fromNode = nodeIdByTable.get(fromTable.id);
    const toNode = nodeIdByTable.get(toTable.id);
    if (!fromNode || !toNode) continue;

    if (junctionTables.has(fromTable.id)) {
      const nullable = relation.fromColumns.some((id) => {
        const column = fromTable.columns.find((item) => item.id === id);
        return !column || column.nullable;
      });
      const unique = isUniqueColumnSet(fromTable, relation.fromColumns);
      const card = `${nullable ? "0" : "1"},${unique ? "1" : "N"}`;
      edges.push({
        id: `ce_t_${relation.id}`,
        kind: "conceptual",
        relationId: relation.id,
        fromNode,
        toNode,
        card: maxCard(card),
        cardinality: card,
        columnLabel: relation.fromColumns
          .map((id) => fromTable.columns.find((column) => column.id === id)?.name || "")
          .filter(Boolean)
          .join(", ")
      });
      continue;
    }

    const associationId = `assoc_r_${relation.id}`;
    const relationName =
      relation.constraintName ||
      (relation.fromTable === relation.toTable ? `${fromTable.name}_self` : `${fromTable.name}_${toTable.name}`);
    nodes.push({
      id: associationId,
      kind: "association",
      shape: "diamond",
      tableId: null,
      associationType: "relation",
      relationId: relation.id,
      name: relationName,
      schema: "",
      displayName: relationName,
      color: "",
      note: "",
      columns: [],
      anchorFromTable: fromTable.id,
      anchorToTable: toTable.id
    });
    const unique = isUniqueColumnSet(fromTable, relation.fromColumns);
    const nullable = relation.fromColumns.some((id) => {
      const column = fromTable.columns.find((item) => item.id === id);
      return !column || column.nullable;
    });
    const fromCard = `${nullable ? "0" : "1"},1`;
    const toCard = unique ? "0,1" : nullable ? "0,N" : "1,N";
    edges.push({
      id: `ce_r_${relation.id}_from`,
      kind: "conceptual",
      relationId: relation.id,
      fromNode: associationId,
      toNode: fromNode,
      card: maxCard(fromCard),
      cardinality: fromCard,
      columnLabel: relation.fromColumns
        .map((id) => fromTable.columns.find((column) => column.id === id)?.name || "")
        .filter(Boolean)
        .join(", ")
    });
    edges.push({
      id: `ce_r_${relation.id}_to`,
      kind: "conceptual",
      relationId: relation.id,
      fromNode: associationId,
      toNode: toNode,
      card: maxCard(toCard),
      cardinality: toCard,
      columnLabel: relation.toColumns
        .map((id) => toTable.columns.find((column) => column.id === id)?.name || "")
        .filter(Boolean)
        .join(", ")
    });
  }

  return { view, notation: "conceptual", conceptual: true, nodes, edges, junctionTables };
}

export function buildView(model, view) {
  const normalizedView = VIEW_ORDER.includes(view) ? view : "erd";
  if (normalizedView === "mcd" || normalizedView === "chen") {
    return buildConceptualView(model, normalizedView);
  }
  const fkMap = getForeignKeyMap(model);
  const notation = normalizedView === "mld" ? "1n" : model.meta.notation || "crowfoot";
  return {
    view: normalizedView,
    notation,
    conceptual: false,
    nodes: model.tables.map((table) => tableNode(table, model, fkMap, normalizedView)),
    edges: buildTableEdges(model, normalizedView)
  };
}

export function viewTitleKey(view) {
  return `view.${view}`;
}
