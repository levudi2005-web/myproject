// Central application store: holds the canonical model, SQL text, selection,
// history, validation state and project persistence wiring.

import {
  DIALECTS,
  cloneModel,
  createModel,
  isAssociationPositionKey,
  reconcileModel,
  newId
} from "./model.js";
import * as commands from "./commands.js";
import { HistoryManager } from "./history.js";
import { buildView } from "./notations.js";
import { validateForDialect } from "./validator.js";
import { generateSql } from "./generator/index.js";
import { parseSql } from "./parser/index.js";
import { formatSql } from "./formatter.js";
import { computeLayout } from "./canvas/layout.js";

const EMPTY_SELECTION = () => ({ tableIds: [], columns: [], relationId: null });

export class AppStore {
  constructor({ storage = null, history = new HistoryManager() } = {}) {
    this.storage = storage;
    this.history = history;
    this.project = null;
    this.model = createModel();
    this.sql = "";
    this.sqlDirty = false;
    this.view = "erd";
    this.notation = "crowfoot";
    this.selection = EMPTY_SELECTION();
    this.diagnostics = [];
    this.parseStats = null;
    this.issues = [];
    this.exportWarnings = [];
    this.saveState = "saved";
    this.saveError = "";
    this.saveTimer = null;
    this.dragBefore = null;
    this.storageInfo = { backend: "memory", indexPath: false, fallbackReason: "" };
    this.listeners = new Map();
    this.commandErrorHandler = null;
  }

  on(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(listener);
    return () => this.listeners.get(event)?.delete(listener);
  }

  emit(event, payload = null) {
    for (const listener of this.listeners.get(event) || []) {
      try {
        listener(payload);
      } catch (error) {
        if (typeof console !== "undefined") console.error(`[store:${event}]`, error);
      }
    }
  }

  async initStorage() {
    if (!this.storage) return this.storageInfo;
    await this.storage.init();
    this.storageInfo = this.storage.info();
    this.emit("storage", this.storageInfo);
    return this.storageInfo;
  }

  get dialect() {
    return this.model.dialect;
  }

  snapshotProject() {
    const now = Date.now();
    return {
      id: this.project?.id || newId("p"),
      name: this.model.meta.name || this.project?.name || "",
      dialect: this.model.dialect,
      createdAt: this.project?.createdAt || now,
      updatedAt: now,
      model: cloneModel(this.model),
      sql: this.sql,
      sqlDirty: this.sqlDirty,
      format: "usad.database.project/1"
    };
  }

  applyProject(record, { resetHistory = true, labelKey = "history.openProject" } = {}) {
    const dialect = DIALECTS.includes(record.dialect) ? record.dialect : "postgres";
    const model = createModel({ ...(record.model || {}), dialect });
    model.meta.name = record.name || model.meta.name || "";
    model.dialect = dialect;
    this.project = {
      id: record.id,
      name: record.name || model.meta.name,
      dialect,
      createdAt: record.createdAt || Date.now(),
      updatedAt: record.updatedAt || Date.now()
    };
    this.model = reconcileModel(model);
    this.sql = typeof record.sql === "string" ? record.sql : "";
    this.sqlDirty = Boolean(record.sqlDirty);
    this.view = this.model.meta.view || "erd";
    this.notation = this.model.meta.notation || "crowfoot";
    this.selection = EMPTY_SELECTION();
    this.diagnostics = [];
    this.parseStats = null;
    this.saveState = "saved";
    this.saveError = "";
    if (!this.sql.trim() && this.model.tables.length) {
      const generated = generateSql(this.model, this.model.dialect);
      this.sql = generated.sql;
      this.exportWarnings = generated.warnings;
    }
    this.refreshIssues();
    if (resetHistory) this.history.reset(this.model, labelKey);
    this.emit("project");
    this.emit("view");
    this.emit("sql");
    this.emit("model", { reason: "project" });
    this.emit("selection");
    this.emit("issues");
    this.emit("status");
    this.emit("history");
  }

  async createProject({ name, dialect = "postgres", activate = true, model = null, sql = "", sqlDirty = false, save = true }) {
    const now = Date.now();
    const record = {
      id: newId("p"),
      name: name || "",
      dialect: DIALECTS.includes(dialect) ? dialect : "postgres",
      createdAt: now,
      updatedAt: now,
      model: model ? cloneModel(model) : createModel({ dialect, meta: { name: name || "" } }),
      sql: sql || "",
      sqlDirty: Boolean(sqlDirty)
    };
    if (!record.model.meta.name) record.model.meta.name = record.name;
    if (save && this.storage) await this.storage.saveProject(record);
    if (activate) {
      this.applyProject(record, { resetHistory: true, labelKey: "history.newProject" });
      if (this.storage) await this.storage.setSetting("lastProjectId", record.id);
    } else {
      this.emit("projects");
    }
    return record;
  }

  async openProject(id) {
    if (!this.storage) return null;
    const record = await this.storage.getProject(id);
    if (!record) return null;
    this.applyProject(record, { resetHistory: true, labelKey: "history.openProject" });
    await this.storage.setSetting("lastProjectId", id);
    return record;
  }

  async saveNow({ silent = false } = {}) {
    if (!this.project || !this.storage) return null;
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.saveState = "saving";
    this.emit("status");
    try {
      const snapshot = this.snapshotProject();
      await this.storage.saveProject(snapshot);
      this.project.updatedAt = snapshot.updatedAt;
      this.project.name = snapshot.name;
      this.project.dialect = snapshot.dialect;
      this.saveState = "saved";
      this.saveError = "";
      this.emit("status");
      if (!silent) this.emit("saved", { backend: this.storageInfo.backend });
      return snapshot;
    } catch (error) {
      this.saveState = "error";
      this.saveError = String(error?.message || error);
      this.emit("status");
      this.emit("saveError", { reason: this.saveError });
      return null;
    }
  }

  scheduleAutosave() {
    if (!this.project) return;
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.saveNow({ silent: true }).then((saved) => {
        if (saved) this.emit("autosaved", { backend: this.storageInfo.backend });
      });
    }, 650);
  }

  markChanged() {
    this.saveState = "dirty";
    this.emit("status");
    this.scheduleAutosave();
  }

  async renameProject(name) {
    if (!this.project || !String(name).trim()) return;
    const clean = String(name).trim();
    this.project.name = clean;
    this.model.meta.name = clean;
    this.emit("project");
    await this.saveNow({ silent: true });
    this.emit("autosaved", { backend: this.storageInfo.backend });
  }

  commit(labelKey, mutator, options = {}) {
    const before = cloneModel(this.model);
    const draft = cloneModel(this.model);
    let result;
    try {
      result = mutator(draft);
    } catch (error) {
      if (typeof this.commandErrorHandler === "function") this.commandErrorHandler(error);
      return { error };
    }
    reconcileModel(draft);
    this.model = draft;
    this.history.record({ labelKey, before, after: draft, mergeKey: options.mergeKey || null });
    this.afterModelChange({
      regenerateSql: options.regenerateSql !== false,
      reason: options.reason || "command"
    });
    this.emit("history");
    return { result };
  }

  afterModelChange({ regenerateSql = true, reason = "command" } = {}) {
    this.sanitizeSelection();
    this.refreshIssues();
    let sqlConflict = false;
    if (regenerateSql) {
      if (!this.sqlDirty) {
        const generated = generateSql(this.model, this.model.dialect);
        this.sql = generated.sql;
        this.exportWarnings = generated.warnings;
        this.emit("sql");
      } else {
        sqlConflict = true;
      }
    }
    this.emit("model", { reason, sqlConflict });
    this.emit("selection");
    this.emit("issues");
    this.markChanged();
    return sqlConflict;
  }

  refreshIssues() {
    try {
      this.issues = validateForDialect(this.model, this.model.dialect);
    } catch (error) {
      this.issues = [
        {
          severity: "error",
          code: "export_failed",
          params: { reason: String(error?.message || error) },
          target: { type: "model" }
        }
      ];
    }
    return this.issues;
  }

  sanitizeSelection() {
    const tableIds = new Set(this.model.tables.map((table) => table.id));
    const relationIds = new Set(this.model.relations.map((relation) => relation.id));
    this.selection.tableIds = this.selection.tableIds.filter((id) => tableIds.has(id));
    this.selection.columns = this.selection.columns.filter((key) => {
      const [tableId, columnId] = String(key).split(":");
      const table = this.model.tables.find((item) => item.id === tableId);
      return Boolean(table && table.columns.some((column) => column.id === columnId));
    });
    if (this.selection.relationId && !relationIds.has(this.selection.relationId)) {
      this.selection.relationId = null;
    }
  }

  applyCanvasSelection(info) {
    if (!info) return;
    if (info.type === "canvas") {
      this.selection = EMPTY_SELECTION();
    } else if (info.type === "marquee") {
      this.selection = { tableIds: (info.tableIds || []).slice(), columns: [], relationId: null };
    } else if (info.type === "table" && info.tableId) {
      if (info.multi) {
        const exists = this.selection.tableIds.includes(info.tableId);
        this.selection.tableIds = exists
          ? this.selection.tableIds.filter((id) => id !== info.tableId)
          : [...this.selection.tableIds, info.tableId];
        this.selection.relationId = null;
      } else {
        this.selection = { tableIds: [info.tableId], columns: [], relationId: null };
      }
    } else if (info.type === "column" && info.tableId && info.columnId) {
      const key = `${info.tableId}:${info.columnId}`;
      if (info.multi) {
        const exists = this.selection.columns.includes(key);
        this.selection.columns = exists
          ? this.selection.columns.filter((item) => item !== key)
          : [...this.selection.columns, key];
        this.selection.tableIds = [info.tableId];
        this.selection.relationId = null;
      } else {
        this.selection = { tableIds: [info.tableId], columns: [key], relationId: null };
      }
    } else if (info.type === "relation" && info.relationId) {
      this.selection = { tableIds: [], columns: [], relationId: info.relationId };
    }
    this.emit("selection");
  }

  selectTable(tableId, { additive = false } = {}) {
    this.applyCanvasSelection({ type: "table", tableId, multi: additive });
  }

  selectColumn(tableId, columnId) {
    this.applyCanvasSelection({ type: "column", tableId, columnId, multi: false });
  }

  selectRelation(relationId) {
    this.applyCanvasSelection({ type: "relation", relationId, multi: false });
  }

  clearSelection() {
    this.selection = EMPTY_SELECTION();
    this.emit("selection");
  }

  getSelectedColumnRefs() {
    return this.selection.columns
      .map((key) => {
        const [tableId, columnId] = String(key).split(":");
        return { tableId, columnId };
      })
      .filter((item) => item.tableId && item.columnId);
  }

  getPrimarySelection() {
    if (this.selection.relationId) {
      const relation = this.model.relations.find((item) => item.id === this.selection.relationId);
      if (relation) return { type: "relation", relation };
    }
    const refs = this.getSelectedColumnRefs();
    if (refs.length === 1 && this.selection.tableIds.length === 1 && refs[0].tableId === this.selection.tableIds[0]) {
      const table = this.model.tables.find((item) => item.id === refs[0].tableId);
      const column = table?.columns.find((item) => item.id === refs[0].columnId);
      if (table && column) return { type: "column", table, column };
    }
    if (this.selection.tableIds.length === 1) {
      const table = this.model.tables.find((item) => item.id === this.selection.tableIds[0]);
      if (table) return { type: "table", table };
    }
    if (this.selection.tableIds.length > 1) return { type: "multi", tableIds: this.selection.tableIds.slice() };
    return { type: "none" };
  }

  setView(view) {
    this.view = view;
    this.model.meta.view = view;
    this.emit("view");
    this.markChanged();
  }

  setNotation(notation) {
    this.notation = notation;
    this.model.meta.notation = notation;
    this.emit("view");
    this.markChanged();
  }

  setDirection(direction) {
    this.model.meta.layoutDirection = direction;
    this.emit("view");
    this.markChanged();
  }

  setDialect(dialect) {
    if (!DIALECTS.includes(dialect) || dialect === this.model.dialect) return;
    this.model.dialect = dialect;
    if (this.project) this.project.dialect = dialect;
    if (!this.sqlDirty) {
      this.regenerateSqlFromModel({ silent: true });
    }
    this.refreshIssues();
    this.emit("view");
    this.emit("model", { reason: "dialect", sqlConflict: this.sqlDirty });
    this.emit("issues");
    this.markChanged();
  }

  setSqlText(text) {
    this.sql = String(text ?? "");
    this.sqlDirty = true;
    this.saveState = "dirty";
    this.scheduleAutosave();
    if (!this.inputStatusScheduled) {
      this.inputStatusScheduled = true;
      const emitStatus = () => {
        this.inputStatusScheduled = false;
        this.emit("status");
      };
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(emitStatus);
      } else {
        setTimeout(emitStatus, 16);
      }
    }
  }

  regenerateSqlFromModel({ silent = false } = {}) {
    const generated = generateSql(this.model, this.model.dialect);
    this.sql = generated.sql;
    this.sqlDirty = false;
    this.exportWarnings = generated.warnings;
    this.emit("sql");
    this.emit("status");
    this.markChanged();
    return { ...generated, silent };
  }

  formatCurrentSql() {
    const result = formatSql(this.sql, this.model.dialect);
    if (!result.formatted) return { ok: false, error: result.error };
    this.sql = result.sql;
    this.sqlDirty = true;
    this.emit("sql");
    this.emit("status");
    this.markChanged();
    return { ok: true };
  }

  async applySqlText({ useLibraries = true, nspParse, dbmlParse, sqlText } = {}) {
    const text = sqlText === undefined ? this.sql : String(sqlText);
    if (!text.trim()) {
      this.diagnostics = [];
      this.parseStats = null;
      this.emit("issues");
      return { ok: false, error: "emptySql" };
    }
    const before = cloneModel(this.model);
    let result;
    try {
      result = await parseSql(text, {
        dialect: this.model.dialect,
        existingModel: this.model,
        useLibraries,
        nspParse,
        dbmlParse
      });
    } catch (error) {
      result = {
        model: before,
        diagnostics: [
          {
            severity: "error",
            code: "statement_parse_error",
            line: 1,
            statement: "",
            reason: String(error?.message || error)
          }
        ],
        stats: null
      };
    }
    this.diagnostics = result.diagnostics || [];
    this.parseStats = result.stats || null;
    if (
      this.parseStats &&
      this.parseStats.parsed === 0 &&
      this.parseStats.failed > 0 &&
      this.parseStats.skipped === 0
    ) {
      // A fully broken script must not wipe the current diagram.
      this.sql = text;
      this.sqlDirty = true;
      this.refreshIssues();
      this.emit("status");
      this.emit("issues");
      this.emit("parsed", { diagnostics: this.diagnostics, stats: this.parseStats });
      this.markChanged();
      return { ok: true, model: this.model, diagnostics: this.diagnostics, stats: this.parseStats, keptModel: true };
    }
    const nextModel = result.model || before;
    nextModel.dialect = before.dialect;
    nextModel.meta = { ...nextModel.meta, name: before.meta.name };
    const changed = JSON.stringify(before.tables) !== JSON.stringify(nextModel.tables) ||
      JSON.stringify(before.relations) !== JSON.stringify(nextModel.relations);
    if (changed) {
      this.model = reconcileModel(nextModel);
      this.history.record({ labelKey: "history.importSql", before, after: cloneModel(this.model) });
      this.sql = text;
      this.sqlDirty = false;
      this.afterModelChange({ regenerateSql: false, reason: "importSql" });
      this.emit("history");
    } else {
      this.sql = text;
      this.sqlDirty = false;
      this.refreshIssues();
      this.emit("status");
      this.emit("issues");
      this.markChanged();
    }
    this.emit("parsed", { diagnostics: this.diagnostics, stats: this.parseStats });
    return { ok: true, model: this.model, diagnostics: this.diagnostics, stats: this.parseStats };
  }

  getView() {
    return buildView(this.model, this.view);
  }

  getPositions() {
    return { ...this.model.positions, ...(this.model.associationPositions || {}) };
  }

  getHighlightFor(tableId) {
    if (!tableId) return null;
    const tableIds = new Set([tableId]);
    const relationIds = new Set();
    for (const relation of this.model.relations) {
      if (relation.fromTable === tableId || relation.toTable === tableId) {
        relationIds.add(relation.id);
        tableIds.add(relation.fromTable);
        tableIds.add(relation.toTable);
      }
    }
    return { tableIds, relationIds };
  }

  counts() {
    return {
      tables: this.model.tables.length,
      columns: this.model.tables.reduce((total, table) => total + table.columns.length, 0),
      relations: this.model.relations.length
    };
  }

  async autoLayout() {
    const viewModel = this.getView();
    if (!viewModel.nodes.length) return { empty: true };
    const result = await computeLayout(viewModel, { direction: this.model.meta.layoutDirection || "RIGHT" });
    const positions = result.positions || {};
    const committedPositions = {};
    for (const node of viewModel.nodes) {
      const position = positions[node.id];
      if (!position) continue;
      if (node.tableId) committedPositions[node.tableId] = position;
      else if (node.kind === "association") committedPositions[node.id] = position;
    }
    this.commit("history.autoLayout", (draft) => commands.setPositions(draft, { positions: committedPositions }), {
      regenerateSql: false,
      reason: "layout"
    });
    return result;
  }

  beginDrag() {
    this.dragBefore = cloneModel(this.model);
  }

  updateDragPositions(positions) {
    if (!positions) return;
    for (const [id, position] of Object.entries(positions)) {
      if (!position) continue;
      const clean = { x: Math.round(Number(position.x) || 0), y: Math.round(Number(position.y) || 0) };
      if (isAssociationPositionKey(id)) {
        if (!this.model.associationPositions) this.model.associationPositions = {};
        this.model.associationPositions[id] = clean;
      } else {
        this.model.positions[id] = clean;
      }
    }
  }

  endDrag() {
    if (!this.dragBefore) return false;
    const before = this.dragBefore;
    this.dragBefore = null;
    const after = cloneModel(this.model);
    if (
      JSON.stringify(before.positions) === JSON.stringify(after.positions) &&
      JSON.stringify(before.associationPositions || {}) === JSON.stringify(after.associationPositions || {})
    ) {
      return false;
    }
    this.history.record({ labelKey: "history.moveTables", before, after, mergeKey: "move" });
    this.emit("history");
    this.emit("model", { reason: "move", positionsOnly: true });
    this.markChanged();
    return true;
  }

  undo() {
    const result = this.history.undo();
    if (!result) return null;
    this.model = reconcileModel(result.model);
    this.afterModelChange({ regenerateSql: true, reason: "undo" });
    this.emit("history");
    return result;
  }

  redo() {
    const result = this.history.redo();
    if (!result) return null;
    this.model = reconcileModel(result.model);
    this.afterModelChange({ regenerateSql: true, reason: "redo" });
    this.emit("history");
    return result;
  }
}
