// Applies normalized parser operations to the canonical model while preserving
// stable ids, canvas positions, colors and notes from the previous model.

import {
  MODEL_FORMAT,
  cloneModel,
  createColumn,
  createTable,
  newId,
  reconcileModel,
  isUniqueColumnSet
} from "../model.js";

function tableKey(schema, name) {
  return `${String(schema || "").toLowerCase()}\u0000${String(name || "").toLowerCase()}`;
}

export class OperationApplier {
  constructor(existingModel, dialect) {
    const base = existingModel ? cloneModel(existingModel) : { tables: [], relations: [], positions: {}, meta: {} };
    this.model = {
      format: MODEL_FORMAT,
      dialect,
      tables: [],
      relations: [],
      positions: { ...(base.positions || {}) },
      meta: {
        ...base.meta,
        schemas: Array.isArray(base.meta?.schemas) ? base.meta.schemas.slice() : []
      }
    };
    this.existingTables = new Map();
    for (const table of base.tables) this.existingTables.set(tableKey(table.schema, table.name), table);
    this.existingRelations = new Map();
    for (const relation of base.relations) {
      const key = [relation.fromTable, relation.fromColumns.join(","), relation.toTable, relation.toColumns.join(",")].join("|");
      this.existingRelations.set(key, relation);
    }
    this.pendingForeignKeys = [];
    this.diagnostics = [];
  }

  findTableRef(ref, preferredTableId = null) {
    if (!ref) return null;
    const schema = String(ref.schema || "");
    const name = String(ref.name || "");
    const exact = this.model.tables.find(
      (table) => table.name.toLowerCase() === name.toLowerCase() && (table.schema || "").toLowerCase() === schema.toLowerCase()
    );
    if (exact) return exact;
    if (preferredTableId && !schema) {
      const preferred = this.model.tables.find((table) => table.id === preferredTableId);
      if (preferred && preferred.name.toLowerCase() === name.toLowerCase()) return preferred;
    }
    if (!schema) {
      const matches = this.model.tables.filter((table) => table.name.toLowerCase() === name.toLowerCase());
      if (matches.length >= 1) return matches[0];
    }
    return null;
  }

  findColumnByName(table, name) {
    if (!table || !name) return null;
    return table.columns.find((column) => column.name.toLowerCase() === String(name).toLowerCase()) || null;
  }

  resolveColumnIds(table, names, context) {
    const ids = [];
    for (const name of names || []) {
      const column = this.findColumnByName(table, name);
      if (!column) {
        this.diagnostics.push({
          severity: "warning",
          code: "unknown_column_in_constraint",
          table: table?.name || "",
          column: name,
          context
        });
        continue;
      }
      ids.push(column.id);
    }
    return ids;
  }

  applyAll(operations) {
    for (const operation of operations) {
      if (operation) this.apply(operation);
    }
    this.resolveForeignKeys();
    reconcileModel(this.model);
    for (const relation of this.model.relations) {
      const fromTable = this.model.tables.find((table) => table.id === relation.fromTable);
      if (isUniqueColumnSet(fromTable, relation.fromColumns)) {
        relation.relationType = "one-to-one";
        relation.cardinality = "1:1";
      } else {
        relation.relationType = "many-to-one";
        relation.cardinality = "1:N";
      }
    }
    return this.model;
  }

  apply(operation) {
    const handler = this[`op_${operation.op}`];
    if (typeof handler === "function") handler.call(this, operation);
    else this.diagnostics.push({ severity: "warning", code: "unknown_operation", operation: operation.op });
  }

  buildColumn(columnOp, existingColumn) {
    const column = createColumn({
      id: existingColumn?.id,
      name: columnOp.name,
      type: columnOp.type || "VARCHAR",
      length: columnOp.length,
      precision: columnOp.precision,
      scale: columnOp.scale,
      nullable: columnOp.nullable === undefined ? true : columnOp.nullable,
      primaryKey: Boolean(columnOp.primaryKey),
      unique: Boolean(columnOp.unique),
      autoIncrement: Boolean(columnOp.autoIncrement),
      defaultValue: columnOp.defaultValue,
      note: columnOp.note || existingColumn?.note || "",
      originalType: columnOp.originalType
    });
    if (columnOp.generatedExpression) column.generatedExpression = columnOp.generatedExpression;
    return column;
  }

  op_createSchema(operation) {
    const name = String(operation.name || "");
    if (name && !this.model.meta.schemas.includes(name)) this.model.meta.schemas.push(name);
  }

  op_createTable(operation) {
    const spec = operation.table;
    const key = tableKey(spec.schema, spec.name);
    if (this.model.tables.some((table) => tableKey(table.schema, table.name) === key)) {
      this.diagnostics.push({
        severity: "error",
        code: "duplicate_table",
        table: spec.name,
        schema: spec.schema || ""
      });
      return;
    }
    const existing = this.existingTables.get(key);
    const table = createTable({
      id: existing?.id,
      schema: spec.schema || "",
      name: spec.name,
      color: existing?.color || "",
      note: spec.note || existing?.note || "",
      external: existing?.external || false,
      collapsed: existing?.collapsed || false,
      columns: [],
      indexes: [],
      checks: []
    });
    const existingColumns = new Map();
    if (existing) for (const column of existing.columns) existingColumns.set(column.name.toLowerCase(), column);

    for (const columnOp of spec.columns || []) {
      const existingColumn = existingColumns.get(String(columnOp.name).toLowerCase());
      table.columns.push(this.buildColumn(columnOp, existingColumn));
    }
    for (const pkName of spec.primaryKeys || []) {
      const column = this.findColumnByName(table, pkName);
      if (column) {
        column.primaryKey = true;
        column.nullable = false;
      } else {
        this.diagnostics.push({ severity: "warning", code: "unknown_column_in_constraint", table: table.name, column: pkName });
      }
    }
    for (const unique of spec.uniques || []) {
      const ids = this.resolveColumnIds(table, unique.columns, "unique");
      if (ids.length === 1) {
        const column = table.columns.find((item) => item.id === ids[0]);
        if (column) column.unique = true;
      } else if (ids.length > 1) {
        table.indexes.push({ id: newId("i"), name: unique.name || "", columns: ids, unique: true });
      }
    }
    for (const index of spec.indexes || []) {
      const ids = this.resolveColumnIds(table, index.columns, "index");
      if (ids.length) {
        table.indexes.push({ id: newId("i"), name: index.name || "", columns: ids, unique: Boolean(index.unique) });
      }
    }
    for (const check of spec.checks || []) {
      if (check.expression) table.checks.push({ id: newId("k"), name: check.name || "", expression: check.expression });
    }
    this.model.tables.push(table);
    for (const fk of spec.foreignKeys || []) {
      this.pendingForeignKeys.push({
        tableId: table.id,
        tableName: table.name,
        columns: fk.columns,
        refTable: fk.refTable,
        refColumns: fk.refColumns,
        name: fk.name,
        onDelete: fk.onDelete,
        onUpdate: fk.onUpdate
      });
    }
  }

  op_addColumn(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) {
      this.diagnostics.push({ severity: "warning", code: "unknown_table", table: operation.table?.name || "", operation: "addColumn" });
      return;
    }
    if (this.findColumnByName(table, operation.column.name)) {
      this.diagnostics.push({ severity: "warning", code: "duplicate_column", table: table.name, column: operation.column.name });
      return;
    }
    const existing = this.existingTables.get(tableKey(table.schema, table.name));
    const existingColumn = existing ? this.findColumnByName(existing, operation.column.name) : null;
    table.columns.push(this.buildColumn(operation.column, existingColumn));
    for (const reference of operation.column.references || []) {
      this.pendingForeignKeys.push({
        tableId: table.id,
        tableName: table.name,
        columns: [operation.column.name],
        refTable: reference.refTable,
        refColumns: reference.refColumns,
        name: reference.name,
        onDelete: reference.onDelete,
        onUpdate: reference.onUpdate
      });
    }
    for (const check of operation.column.checks || []) {
      if (check.expression) table.checks.push({ id: newId("k"), name: check.name || "", expression: check.expression });
    }
  }

  op_alterColumn(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) {
      this.diagnostics.push({ severity: "warning", code: "unknown_table", table: operation.table?.name || "", operation: "alterColumn" });
      return;
    }
    const column = this.findColumnByName(table, operation.column);
    if (!column) {
      this.diagnostics.push({ severity: "warning", code: "unknown_column", table: table.name, column: operation.column });
      return;
    }
    const changes = operation.changes || {};
    for (const key of ["type", "length", "precision", "scale", "originalType", "defaultValue", "note", "generatedExpression"]) {
      if (changes[key] !== undefined && changes[key] !== null) column[key] = changes[key];
    }
    if (changes.nullable !== undefined) {
      column.nullable = Boolean(changes.nullable);
      column.notNull = !column.nullable;
    }
    if (changes.autoIncrement !== undefined) column.autoIncrement = Boolean(changes.autoIncrement);
    if (changes.primaryKey !== undefined) column.primaryKey = Boolean(changes.primaryKey);
    if (changes.unique === true) column.unique = true;
    if (column.primaryKey) column.nullable = false;
    if (operation.renameTo && operation.renameTo !== column.name) {
      const clash = this.findColumnByName(table, operation.renameTo);
      if (!clash || clash === column) column.name = operation.renameTo;
    }
  }

  op_renameColumn(operation) {
    const table = this.findTableRef(operation.table);
    const column = table ? this.findColumnByName(table, operation.from) : null;
    if (!column) {
      this.diagnostics.push({ severity: "warning", code: "unknown_column", table: operation.table?.name || "", column: operation.from });
      return;
    }
    column.name = operation.to;
  }

  op_renameTable(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) {
      this.diagnostics.push({ severity: "warning", code: "unknown_table", table: operation.table?.name || "" });
      return;
    }
    table.name = operation.to;
  }

  op_dropColumn(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) return;
    const column = this.findColumnByName(table, operation.column);
    if (!column) return;
    table.columns = table.columns.filter((item) => item.id !== column.id);
    table.indexes = table.indexes
      .map((index) => ({ ...index, columns: index.columns.filter((id) => id !== column.id) }))
      .filter((index) => index.columns.length > 0);
    this.model.relations = this.model.relations.filter(
      (relation) => !relation.fromColumns.includes(column.id) && !relation.toColumns.includes(column.id)
    );
  }

  op_addPrimaryKey(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) {
      this.diagnostics.push({ severity: "warning", code: "unknown_table", table: operation.table?.name || "" });
      return;
    }
    const ids = this.resolveColumnIds(table, operation.columns, "primary key");
    for (const column of table.columns) {
      if (ids.includes(column.id)) {
        column.primaryKey = true;
        column.nullable = false;
      }
    }
  }

  op_dropPrimaryKey(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) return;
    for (const column of table.columns) column.primaryKey = false;
  }

  op_addUnique(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) {
      this.diagnostics.push({ severity: "warning", code: "unknown_table", table: operation.table?.name || "" });
      return;
    }
    const ids = this.resolveColumnIds(table, operation.columns, "unique");
    if (ids.length === 1) {
      const column = table.columns.find((item) => item.id === ids[0]);
      if (column) column.unique = true;
    } else if (ids.length > 1) {
      table.indexes.push({ id: newId("i"), name: operation.name || "", columns: ids, unique: true });
    }
  }

  op_addForeignKey(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) {
      this.diagnostics.push({ severity: "warning", code: "unknown_table", table: operation.table?.name || "" });
      return;
    }
    this.pendingForeignKeys.push({
      tableId: table.id,
      tableName: table.name,
      columns: operation.columns,
      refTable: operation.refTable,
      refColumns: operation.refColumns,
      name: operation.name,
      onDelete: operation.onDelete,
      onUpdate: operation.onUpdate
    });
  }

  op_addIndex(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) {
      this.diagnostics.push({ severity: "warning", code: "unknown_table", table: operation.table?.name || "" });
      return;
    }
    const ids = this.resolveColumnIds(table, operation.index.columns, "index");
    if (!ids.length) return;
    const name = operation.index.name || "";
    if (name && table.indexes.some((index) => index.name.toLowerCase() === name.toLowerCase())) return;
    table.indexes.push({ id: newId("i"), name, columns: ids, unique: Boolean(operation.index.unique) });
  }

  op_addCheck(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) return;
    if (!operation.check?.expression) return;
    table.checks.push({ id: newId("k"), name: operation.check.name || "", expression: operation.check.expression });
  }

  op_dropConstraint(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) return;
    const name = String(operation.name || "").toLowerCase();
    if (!name) return;
    const before = this.model.relations.length;
    this.model.relations = this.model.relations.filter(
      (relation) => !(relation.fromTable === table.id && relation.constraintName.toLowerCase() === name)
    );
    table.indexes = table.indexes.filter((index) => index.name.toLowerCase() !== name);
    table.checks = table.checks.filter((check) => check.name.toLowerCase() !== name);
    if (this.model.relations.length === before && !table.indexes.some((index) => index.name.toLowerCase() === name)) {
      this.diagnostics.push({ severity: "info", code: "constraint_not_found", table: table.name, constraint: operation.name });
    }
  }

  op_renameConstraint(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) return;
    const from = String(operation.from || "").toLowerCase();
    for (const relation of this.model.relations) {
      if (relation.fromTable === table.id && relation.constraintName.toLowerCase() === from) relation.constraintName = operation.to;
    }
    for (const index of table.indexes) {
      if (index.name.toLowerCase() === from) index.name = operation.to;
    }
  }

  op_dropIndex(operation) {
    const name = String(operation.name || "").toLowerCase();
    if (!name) return;
    const tables = operation.table ? [this.findTableRef(operation.table)].filter(Boolean) : this.model.tables;
    for (const table of tables) {
      table.indexes = table.indexes.filter((index) => index.name.toLowerCase() !== name);
    }
  }

  op_dropTable(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) return;
    this.model.tables = this.model.tables.filter((item) => item.id !== table.id);
    this.model.relations = this.model.relations.filter(
      (relation) => relation.fromTable !== table.id && relation.toTable !== table.id
    );
    delete this.model.positions[table.id];
  }

  op_setNote(operation) {
    const table = this.findTableRef(operation.table);
    if (!table) return;
    if (operation.target === "column") {
      const column = this.findColumnByName(table, operation.column);
      if (column) column.note = String(operation.note ?? "");
    } else {
      table.note = String(operation.note ?? "");
    }
  }

  resolveForeignKeys() {
    for (const pending of this.pendingForeignKeys) {
      const fromTable = this.model.tables.find((table) => table.id === pending.tableId);
      if (!fromTable) continue;
      const refTable = this.findTableRef(pending.refTable, pending.tableId);
      if (!refTable) {
        this.diagnostics.push({
          severity: "warning",
          code: "foreign_key_table_not_found",
          table: pending.tableName,
          refTable: pending.refTable?.name || ""
        });
        continue;
      }
      const fromColumns = this.resolveColumnIds(fromTable, pending.columns, "foreign key");
      let refColumnNames = pending.refColumns || [];
      if (!refColumnNames.length) {
        refColumnNames = refTable.columns.filter((column) => column.primaryKey).map((column) => column.name);
      }
      const toColumns = this.resolveColumnIds(refTable, refColumnNames, "foreign key reference");
      if (!fromColumns.length || !toColumns.length) continue;
      if (fromColumns.length !== toColumns.length) {
        this.diagnostics.push({
          severity: "warning",
          code: "foreign_key_columns_mismatch",
          table: fromTable.name,
          refTable: refTable.name
        });
        continue;
      }
      const signature = [fromTable.id, fromColumns.join(","), refTable.id, toColumns.join(",")].join("|");
      const existing = this.existingRelations.get(signature);
      const duplicate = this.model.relations.some(
        (relation) =>
          relation.fromTable === fromTable.id &&
          relation.toTable === refTable.id &&
          relation.fromColumns.join(",") === fromColumns.join(",") &&
          relation.toColumns.join(",") === toColumns.join(",")
      );
      if (duplicate) continue;
      this.model.relations.push({
        id: existing?.id || newId("r"),
        fromTable: fromTable.id,
        fromColumns,
        toTable: refTable.id,
        toColumns,
        relationType: "many-to-one",
        cardinality: "1:N",
        nullable: true,
        onDelete: normalizeActionSafe(pending.onDelete),
        onUpdate: normalizeActionSafe(pending.onUpdate),
        constraintName: pending.name || ""
      });
    }
    this.pendingForeignKeys = [];
  }
}

function normalizeActionSafe(value) {
  const upper = String(value ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  return ["CASCADE", "SET NULL", "RESTRICT", "NO ACTION", "SET DEFAULT"].includes(upper) ? upper : "";
}
