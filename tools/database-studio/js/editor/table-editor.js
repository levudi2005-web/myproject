// Table and column editing actions used by toolbar, context menu, inspector and shortcuts.

import * as commands from "../commands.js";
import { tableDisplayName } from "../model.js";
import { t } from "../i18n.js";
import { confirmDialog, el, notify, openModal } from "../ui.js";
import { deleteRelationAction } from "./relation-editor.js";

export function addTableAction(store) {
  const { result, error } = store.commit("history.addTable", (draft) => commands.addTable(draft));
  if (error) {
    notify(t("err.unknown"), { kind: "error" });
    return null;
  }
  if (result?.tableId) store.applyCanvasSelection({ type: "table", tableId: result.tableId });
  notify(t("notify.tableAdded"), { kind: "success", timeout: 2200 });
  return result;
}

export function duplicateSelectedTable(store, tableId = null) {
  const targetId = tableId || store.selection.tableIds[0];
  if (!targetId) return null;
  const { result, error } = store.commit(
    "history.duplicateTable",
    (draft) => commands.duplicateTable(draft, { tableId: targetId }),
    { mergeKey: null }
  );
  if (error) return null;
  if (result?.tableId) store.applyCanvasSelection({ type: "table", tableId: result.tableId });
  notify(t("notify.tableDuplicated"), { kind: "success", timeout: 2200 });
  return result;
}

export async function deleteTableAction(store, tableId = null) {
  const ids = tableId ? [tableId] : store.selection.tableIds.slice();
  if (!ids.length) return false;
  const first = store.model.tables.find((table) => table.id === ids[0]);
  if (!first) return false;
  const name = ids.length > 1 ? `${tableDisplayName(first)} (+${ids.length - 1})` : tableDisplayName(first);
  const confirmed = await confirmDialog({
    title: t("inspector.deleteTable"),
    message: t("dialog.confirmDeleteTable", { name }),
    confirmLabel: t("common.delete"),
    danger: true
  });
  if (!confirmed) return false;
  const { error } = store.commit(
    "history.deleteTable",
    (draft) => {
      for (const id of ids) commands.deleteTable(draft, { tableId: id });
    },
    { reason: "table" }
  );
  if (error) return false;
  store.clearSelection();
  notify(t("notify.tableDeleted"), { kind: "success", timeout: 2200 });
  return true;
}

export function addColumnAction(store, tableId) {
  if (!tableId) return null;
  const { result, error } = store.commit(
    "history.addColumn",
    (draft) => commands.addColumn(draft, { tableId }),
    { reason: "column" }
  );
  if (error) return null;
  if (result?.columnId) store.selectColumn(tableId, result.columnId);
  notify(t("notify.columnAdded"), { kind: "success", timeout: 2000 });
  return result;
}

export async function deleteColumnAction(store, tableId, columnId) {
  const table = store.model.tables.find((item) => item.id === tableId);
  const column = table?.columns.find((item) => item.id === columnId);
  if (!table || !column) return false;
  const confirmed = await confirmDialog({
    title: t("inspector.deleteColumn"),
    message: t("dialog.confirmDeleteColumn", { name: column.name }),
    confirmLabel: t("common.delete"),
    danger: true
  });
  if (!confirmed) return false;
  const { error } = store.commit(
    "history.deleteColumn",
    (draft) => commands.deleteColumn(draft, { tableId, columnId }),
    { reason: "column" }
  );
  if (error) return false;
  store.selectTable(tableId);
  notify(t("notify.columnDeleted"), { kind: "success", timeout: 2000 });
  return true;
}

export function moveColumnAction(store, tableId, columnId, direction) {
  store.commit(
    "history.moveColumn",
    (draft) => commands.moveColumn(draft, { tableId, columnId, direction }),
    { reason: "column" }
  );
}

export function toggleCollapseAction(store, tableId) {
  const table = store.model.tables.find((item) => item.id === tableId);
  if (!table) return;
  store.commit(
    "history.setTableProperties",
    (draft) => commands.setTableProperties(draft, { tableId, changes: { collapsed: !table.collapsed } }),
    { regenerateSql: false, reason: "table" }
  );
}

export function setTableColorAction(store, tableId, color) {
  store.commit(
    "history.setTableProperties",
    (draft) => commands.setTableProperties(draft, { tableId, changes: { color } }),
    { regenerateSql: false, mergeKey: `color:${tableId}`, reason: "table" }
  );
}

export async function addIndexDialog(store, tableId) {
  const table = store.model.tables.find((item) => item.id === tableId);
  if (!table || !table.columns.length) return null;
  const nameInput = el("input", { type: "text", class: "text-input", placeholder: `ix_${table.name}_cols` });
  const uniqueInput = el("input", { type: "checkbox" });
  const checkboxes = table.columns.map((column) => el("input", { type: "checkbox", value: column.id }));
  const list = el(
    "div",
    { class: "checkbox-list" },
    table.columns.map((column, index) =>
      el("label", { class: "checkbox-row" }, [
        checkboxes[index],
        el("span", { text: `${column.name} — ${column.type}${column.primaryKey ? " (PK)" : ""}` })
      ])
    )
  );
  const content = el("div", { class: "form-stack" }, [
    el("label", { class: "field" }, [
      el("span", { class: "field-label", text: t("dialog.index.name") }),
      nameInput
    ]),
    el("div", { class: "field-label", text: t("dialog.index.columns") }),
    list,
    el("label", { class: "checkbox-row" }, [uniqueInput, el("span", { text: t("dialog.index.unique") })])
  ]);
  const result = await openModal({
    title: t("dialog.index.title"),
    size: "small",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("dialog.index.submit"),
        kind: "primary",
        onClick: () => {
          const columns = checkboxes.filter((input) => input.checked).map((input) => input.value);
          if (!columns.length) {
            notify(t("dialog.index.columns"), { kind: "warning" });
            return false;
          }
          store.commit(
            "history.addIndex",
            (draft) =>
              commands.addIndex(draft, {
                tableId,
                name: nameInput.value.trim(),
                columns,
                unique: uniqueInput.checked
              }),
            { reason: "index" }
          );
          return true;
        }
      }
    ]
  });
  return result === true;
}

export async function deleteIndexAction(store, tableId, indexId) {
  const table = store.model.tables.find((item) => item.id === tableId);
  const index = table?.indexes.find((item) => item.id === indexId);
  if (!table || !index) return false;
  const confirmed = await confirmDialog({
    title: t("inspector.deleteIndex"),
    message: t("dialog.confirmDeleteIndex", { name: index.name || "—" }),
    confirmLabel: t("common.delete"),
    danger: true
  });
  if (!confirmed) return false;
  store.commit("history.deleteIndex", (draft) => commands.deleteIndex(draft, { tableId, indexId }), {
    reason: "index"
  });
  return true;
}

export async function deleteSelectionAction(store) {
  const selection = store.getPrimarySelection();
  if (selection.type === "relation") return deleteRelationAction(store, selection.relation.id);
  if (selection.type === "column") return deleteColumnAction(store, selection.table.id, selection.column.id);
  if (selection.type === "table") return deleteTableAction(store, selection.table.id);
  if (selection.type === "multi") return deleteTableAction(store);
  return false;
}
