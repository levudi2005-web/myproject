// Relation editor actions: quick-add dialog, drag-to-connect handler, deletion.

import * as commands from "../commands.js";
import { REFERENTIAL_ACTIONS, findTable, tableDisplayName } from "../model.js";
import { t } from "../i18n.js";
import { confirmDialog, el, notify, openModal } from "../ui.js";

export function relationErrorMessage(code) {
  const key = `err.${code}`;
  const message = t(key);
  return message === key ? t("err.unknown") : message;
}

function selectField(labelText, options, value = "") {
  const select = el("select", { class: "select-input" });
  for (const option of options) {
    const optionEl = el("option", { value: option.value, text: option.label });
    if (String(option.value) === String(value)) optionEl.selected = true;
    select.appendChild(optionEl);
  }
  return { select, field: el("label", { class: "field" }, [el("span", { class: "field-label", text: labelText }), select]) };
}

export async function openAddRelationDialog(store) {
  const tables = store.model.tables;
  if (tables.length < 2) {
    notify(t("dialog.addRelation.noColumns"), { kind: "warning" });
    return null;
  }
  const tableOptions = tables.map((table) => ({ value: table.id, label: tableDisplayName(table) }));
  const selected = store.getPrimarySelection();
  const defaultFrom = selected.table?.id || tables[0].id;
  const defaultTo = tables.find((table) => table.id !== defaultFrom)?.id || tables[0].id;

  const fromTableField = selectField(t("dialog.addRelation.fromTable"), tableOptions, defaultFrom);
  const toTableField = selectField(t("dialog.addRelation.toTable"), tableOptions, defaultTo);
  const fromColumnsSelect = el("select", { class: "select-input", multiple: true, size: 5 });
  const toColumnField = selectField(t("dialog.addRelation.toColumn"), [{ value: "", label: t("dialog.addRelation.targetPk") }]);
  const onDeleteField = selectField(
    t("dialog.addRelation.onDelete"),
    REFERENTIAL_ACTIONS.map((action) => ({ value: action, label: action || t("common.none") }))
  );
  const onUpdateField = selectField(
    t("dialog.addRelation.onUpdate"),
    REFERENTIAL_ACTIONS.map((action) => ({ value: action, label: action || t("common.none") }))
  );
  const createColumnsCheck = el("input", { type: "checkbox" });
  const createColumnsRow = el("label", { class: "checkbox-row" }, [
    createColumnsCheck,
    el("span", { text: t("dialog.addRelation.createColumns") })
  ]);
  const hint = el("p", { class: "field-hint", text: t("dialog.addRelation.createColumnsHint") });

  const fillFromColumns = () => {
    while (fromColumnsSelect.firstChild) fromColumnsSelect.removeChild(fromColumnsSelect.firstChild);
    const table = findTable(store.model, fromTableField.select.value);
    if (!table) return;
    for (const column of table.columns) {
      const option = el("option", {
        value: column.id,
        text: `${column.name} — ${column.type}${column.primaryKey ? " (PK)" : ""}`
      });
      if (selected.type === "column" && selected.column?.id === column.id) option.selected = true;
      fromColumnsSelect.appendChild(option);
    }
  };
  const fillToColumns = () => {
    const table = findTable(store.model, toTableField.select.value);
    const options = [{ value: "", label: t("dialog.addRelation.targetPk") }];
    for (const column of table?.columns || []) {
      options.push({
        value: column.id,
        label: `${column.name} — ${column.type}${column.primaryKey ? " (PK)" : column.unique ? " (UQ)" : ""}`
      });
    }
    while (toColumnField.select.firstChild) toColumnField.select.removeChild(toColumnField.select.firstChild);
    for (const option of options) {
      toColumnField.select.appendChild(el("option", { value: option.value, text: option.label }));
    }
  };
  fromTableField.select.addEventListener("change", fillFromColumns);
  toTableField.select.addEventListener("change", fillToColumns);
  fillFromColumns();
  fillToColumns();

  const content = el("div", { class: "form-stack" }, [
    fromTableField.field,
    el("label", { class: "field" }, [
      el("span", { class: "field-label", text: t("dialog.addRelation.fromColumns") }),
      fromColumnsSelect
    ]),
    createColumnsRow,
    hint,
    toTableField.field,
    toColumnField.field,
    el("div", { class: "form-grid-2" }, [onDeleteField.field, onUpdateField.field])
  ]);

  const result = await openModal({
    title: t("dialog.addRelation.title"),
    size: "medium",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("dialog.addRelation.submit"),
        kind: "primary",
        testId: "relation-submit",
        onClick: () => {
          const fromTableId = fromTableField.select.value;
          const toTableId = toTableField.select.value;
          if (!fromTableId || !toTableId) {
            notify(t("err.invalid_relation"), { kind: "error" });
            return false;
          }
          const options = {
            onDelete: onDeleteField.select.value,
            onUpdate: onUpdateField.select.value
          };
          const createColumns = createColumnsCheck.checked;
          const fromColumns = Array.from(fromColumnsSelect.selectedOptions).map((option) => option.value);
          const toColumnId = toColumnField.select.value;
          const commitResult = store.commit(
            "history.addRelation",
            (draft) => {
              if (createColumns) {
                const target = findTable(draft, toTableId);
                const targetColumns = toColumnId
                  ? [toColumnId]
                  : target.columns.filter((column) => column.primaryKey).map((column) => column.id);
                return commands.addRelation(draft, {
                  fromTableId,
                  toTableId,
                  toColumns: targetColumns,
                  createColumns: true,
                  options
                });
              }
              if (toColumnId) {
                if (fromColumns.length !== 1) throw new Error("column_count_mismatch");
                return commands.addRelation(draft, {
                  fromTableId,
                  fromColumns: [fromColumns[0]],
                  toTableId,
                  toColumns: [toColumnId],
                  options
                });
              }
              const target = findTable(draft, toTableId);
              const pkColumns = target.columns.filter((column) => column.primaryKey).map((column) => column.id);
              if (!pkColumns.length) throw new Error("target_has_no_primary_key");
              return commands.addRelation(draft, {
                fromTableId,
                fromColumns,
                toTableId,
                toColumns: pkColumns,
                options
              });
            },
            { reason: "relation" }
          );
          if (commitResult.error) {
            notify(t("notify.relationFailed", { reason: relationErrorMessage(commitResult.error.message) }), {
              kind: "error"
            });
            return false;
          }
          const relationId = commitResult.result?.relationId;
          if (relationId) store.selectRelation(relationId);
          notify(t("notify.relationCreated"), { kind: "success", timeout: 2500 });
          return true;
        }
      }
    ]
  });
  return result === true;
}

export async function createRelationFromConnect(store, payload) {
  const fromTable = findTable(store.model, payload.fromTableId);
  const toTable = findTable(store.model, payload.toTableId);
  if (!fromTable || !toTable) {
    notify(t("notify.relationFailed", { reason: relationErrorMessage("unknown_table") }), { kind: "error" });
    return null;
  }
  const fromColumns = (payload.fromColumns || []).filter(Boolean);
  if (!fromColumns.length) return null;

  try {
    let commitResult;
    if (payload.toColumnId) {
      if (fromColumns.length !== 1) {
        notify(t("notify.relationFailed", { reason: relationErrorMessage("column_count_mismatch") }), { kind: "error" });
        return null;
      }
      commitResult = store.commit(
        "history.addRelation",
        (draft) =>
          commands.addRelationByColumn(draft, {
            fromTableId: payload.fromTableId,
            fromColumnId: fromColumns[0],
            toTableId: payload.toTableId,
            toColumnId: payload.toColumnId
          }),
        { reason: "relation" }
      );
    } else {
      const pkColumns = toTable.columns.filter((column) => column.primaryKey).map((column) => column.id);
      if (!pkColumns.length) throw new Error("target_has_no_primary_key");
      const draggedColumn = fromTable.columns.find((column) => column.id === fromColumns[0]);
      const draggedIsSourcePk = fromColumns.length === 1 && Boolean(draggedColumn?.primaryKey);
      if (fromColumns.length === pkColumns.length && !draggedIsSourcePk) {
        commitResult = store.commit(
          "history.addRelation",
          (draft) =>
            commands.addRelation(draft, {
              fromTableId: payload.fromTableId,
              fromColumns,
              toTableId: payload.toTableId,
              toColumns: pkColumns
            }),
          { reason: "relation" }
        );
      } else if (fromColumns.length !== pkColumns.length || draggedIsSourcePk) {
        const confirmed = await confirmDialog({
          title: t("dialog.addRelation.title"),
          message: t("dialog.addRelation.confirmCreateColumns", { count: pkColumns.length }),
          confirmLabel: t("dialog.addRelation.createColumns")
        });
        if (!confirmed) return null;
        commitResult = store.commit(
          "history.addRelation",
          (draft) =>
            commands.addRelation(draft, {
              fromTableId: payload.fromTableId,
              toTableId: payload.toTableId,
              toColumns: pkColumns,
              createColumns: true
            }),
          { reason: "relation" }
        );
      } else {
        throw new Error("column_count_mismatch");
      }
    }
    if (commitResult.error) throw commitResult.error;
    const relationId = commitResult.result?.relationId;
    if (relationId) store.selectRelation(relationId);
    notify(t("notify.relationCreated"), { kind: "success", timeout: 2500 });
    return commitResult.result;
  } catch (error) {
    notify(t("notify.relationFailed", { reason: relationErrorMessage(error.message) }), { kind: "error" });
    return null;
  }
}

export async function deleteRelationAction(store, relationId) {
  const relation = store.model.relations.find((item) => item.id === relationId);
  if (!relation) return false;
  const from = findTable(store.model, relation.fromTable);
  const to = findTable(store.model, relation.toTable);
  const name = relation.constraintName || `${from?.name || "?"} → ${to?.name || "?"}`;
  const confirmed = await confirmDialog({
    title: t("inspector.deleteRelation"),
    message: t("dialog.confirmDeleteRelation", { name }),
    confirmLabel: t("common.delete"),
    danger: true
  });
  if (!confirmed) return false;
  store.commit("history.deleteRelation", (draft) => commands.deleteRelation(draft, { relationId }), {
    reason: "relation"
  });
  notify(t("notify.relationDeleted"), { kind: "success", timeout: 2200 });
  return true;
}
