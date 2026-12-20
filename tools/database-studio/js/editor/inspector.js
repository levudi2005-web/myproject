// Inspector panel: edits the selected table, column or relation through commands.

import * as commands from "../commands.js";
import { REFERENTIAL_ACTIONS, tableDisplayName } from "../model.js";
import { t } from "../i18n.js";
import { clear, el } from "../ui.js";
import {
  addColumnAction,
  addIndexDialog,
  deleteColumnAction,
  deleteIndexAction,
  deleteTableAction,
  duplicateSelectedTable,
  moveColumnAction
} from "./table-editor.js";
import { deleteRelationAction } from "./relation-editor.js";

const COLUMN_TYPES = [
  "INT", "BIGINT", "SMALLINT", "TINYINT", "DECIMAL", "FLOAT", "DOUBLE", "VARCHAR", "NVARCHAR", "CHAR", "NCHAR",
  "TEXT", "BOOLEAN", "DATE", "TIME", "DATETIME", "TIMESTAMP", "TIMESTAMPTZ", "BLOB", "VARBINARY", "UUID", "JSON", "ENUM", "XML"
];
const COLOR_PALETTE = ["", "#e8f1ff", "#f3efff", "#e9faf5", "#fff2e9", "#ffe9ef", "#fff8d9", "#eef1f5"];

function field(labelText, control, hint) {
  return el("label", { class: "field" }, [
    el("span", { class: "field-label", text: labelText }),
    control,
    hint ? el("span", { class: "field-hint", text: hint }) : null
  ]);
}

function textInput({ value = "", type = "text", placeholder = "", onCommit, testId = "" }) {
  const input = el("input", {
    class: "text-input",
    type,
    value: value === null || value === undefined ? "" : String(value),
    placeholder,
    dataset: testId ? { testid: testId } : {}
  });
  if (onCommit) {
    input.addEventListener("change", () => onCommit(input.value));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        input.blur();
      }
    });
  }
  return input;
}

function textArea({ value = "", onCommit }) {
  const area = el("textarea", { class: "text-input text-area", rows: 3 });
  area.value = value || "";
  if (onCommit) area.addEventListener("change", () => onCommit(area.value));
  return area;
}

function checkbox(checked, onChange, labelText = "", testId = "") {
  const input = el("input", { type: "checkbox", dataset: testId ? { testid: testId } : {} });
  input.checked = Boolean(checked);
  input.addEventListener("change", () => onChange(input.checked));
  if (!labelText) return input;
  return el("label", { class: "checkbox-row" }, [input, el("span", { text: labelText })]);
}

function select(options, value, onChange, testId = "") {
  const element = el("select", { class: "select-input", dataset: testId ? { testid: testId } : {} });
  for (const option of options) {
    const optionEl = el("option", { value: option.value, text: option.label });
    if (String(option.value) === String(value ?? "")) optionEl.selected = true;
    element.appendChild(optionEl);
  }
  if (onChange) element.addEventListener("change", () => onChange(element.value));
  return element;
}

function actionButton(label, onClick, kind = "ghost", testId = "") {
  return el("button", {
    class: `button button-${kind}`,
    type: "button",
    text: label,
    dataset: testId ? { testid: testId } : {},
    on: { click: onClick }
  });
}

export class Inspector {
  constructor({ root, store }) {
    this.root = root;
    this.store = store;
  }

  commitTable(tableId, changes, mergeKey = null) {
    this.store.commit(
      "history.setTableProperties",
      (draft) => commands.setTableProperties(draft, { tableId, changes }),
      { mergeKey: mergeKey || `table:${tableId}:${Object.keys(changes).join(",")}`, reason: "table" }
    );
  }

  commitColumn(tableId, columnId, changes, mergeKey = null) {
    this.store.commit(
      "history.updateColumn",
      (draft) => commands.updateColumn(draft, { tableId, columnId, changes }),
      { mergeKey: mergeKey || `column:${tableId}:${columnId}:${Object.keys(changes).join(",")}`, reason: "column" }
    );
  }

  commitRelation(relationId, changes) {
    this.store.commit(
      "history.updateRelation",
      (draft) => commands.updateRelation(draft, { relationId, changes }),
      { mergeKey: `relation:${relationId}:${Object.keys(changes).join(",")}`, reason: "relation" }
    );
  }

  render() {
    if (!this.root) return;
    clear(this.root);
    const selection = this.store.getPrimarySelection();
    if (selection.type === "none") {
      this.root.appendChild(el("p", { class: "empty-hint", text: t("inspector.empty") }));
      return;
    }
    if (selection.type === "multi") {
      this.root.appendChild(
        el("div", { class: "inspector-section" }, [
          el("h3", { class: "inspector-name", text: t("inspector.multi", { count: selection.tableIds.length }) }),
          el("div", { class: "inspector-actions" }, [
            actionButton(t("inspector.deleteTable"), () => deleteTableAction(this.store), "danger")
          ])
        ])
      );
      return;
    }
    if (selection.type === "table") this.renderTable(selection.table);
    else if (selection.type === "column") this.renderColumn(selection.table, selection.column);
    else if (selection.type === "relation") this.renderRelation(selection.relation);
  }

  renderTable(table) {
    const tableId = table.id;
    const section = el("div", { class: "inspector-section" });
    section.appendChild(
      el("div", { class: "inspector-heading" }, [
        el("span", { class: "type-badge", text: t("inspector.table") }),
        el("h3", { class: "inspector-name", text: tableDisplayName(table) })
      ])
    );
    section.appendChild(
      el("div", { class: "form-stack" }, [
        field(
          t("inspector.name"),
          textInput({
            value: table.name,
            testId: "table-name",
            onCommit: (value) => {
              if (value.trim()) this.commitTable(tableId, { name: value.trim() }, `table:${tableId}:name`);
            }
          })
        ),
        field(
          t("inspector.schema"),
          textInput({
            value: table.schema,
            testId: "table-schema",
            onCommit: (value) => this.commitTable(tableId, { schema: value.trim() }, `table:${tableId}:schema`)
          })
        ),
        field(
          t("common.note"),
          textArea({ value: table.note, onCommit: (value) => this.commitTable(tableId, { note: value }, `table:${tableId}:note`) })
        ),
        el("div", { class: "field" }, [
          el("span", { class: "field-label", text: t("inspector.color") }),
          el(
            "div",
            { class: "color-swatches" },
            COLOR_PALETTE.map((color) =>
              el("button", {
                class: `color-swatch${(table.color || "") === color ? " is-selected" : ""}`,
                type: "button",
                title: color || t("common.none"),
                "aria-label": color || t("common.none"),
                style: { background: color || "transparent" },
                dataset: { color },
                on: {
                  click: () =>
                    this.store.commit(
                      "history.setTableProperties",
                      (draft) => commands.setTableProperties(draft, { tableId, changes: { color } }),
                      { regenerateSql: false, reason: "table" }
                    )
                }
              })
            )
          )
        ]),
        checkbox(
          table.collapsed,
          (checked) => this.commitTable(tableId, { collapsed: checked }, `table:${tableId}:collapsed`),
          t("inspector.collapsed")
        )
      ])
    );
    section.appendChild(
      el("div", { class: "inspector-actions" }, [
        actionButton(t("inspector.addColumn"), () => addColumnAction(this.store, tableId), "primary", "add-column"),
        actionButton(t("inspector.duplicateTable"), () => duplicateSelectedTable(this.store, tableId), "ghost"),
        actionButton(t("inspector.deleteTable"), () => deleteTableAction(this.store, tableId), "danger")
      ])
    );

    section.appendChild(el("h4", { class: "inspector-subtitle", text: `${t("inspector.column")} (${table.columns.length})` }));
    const columnsList = el("div", { class: "inspector-columns" });
    const relations = this.store.model.relations;
    for (const column of table.columns) {
      const key = `${tableId}:${column.id}`;
      const isFk = relations.some((relation) => relation.fromTable === tableId && relation.fromColumns.includes(column.id));
      const badges = [];
      if (column.primaryKey) badges.push("PK");
      if (isFk) badges.push("FK");
      if (column.unique) badges.push("UQ");
      if (column.autoIncrement) badges.push("AI");
      if (!column.nullable && !column.primaryKey) badges.push("NN");
      const item = el("div", { class: `inspector-column-item${this.store.selection.columns.includes(key) ? " is-selected" : ""}` }, [
        el(
          "button",
          {
            class: "inspector-column-main",
            type: "button",
            title: t("sidebar.focus"),
            on: { click: () => this.store.selectColumn(tableId, column.id) }
          },
          [
            el("span", { class: "col-item-badges", text: badges.join(" ") }),
            el("span", { class: "col-item-name", text: column.name }),
            el("span", { class: "col-item-type", text: `${column.type}${column.length !== null ? `(${column.length})` : ""}` })
          ]
        ),
        el("span", { class: "row-actions" }, [
          el("button", { class: "icon-button small", type: "button", title: t("inspector.moveUp"), "aria-label": t("inspector.moveUp"), on: { click: () => moveColumnAction(this.store, tableId, column.id, "up") } }, "↑"),
          el("button", { class: "icon-button small", type: "button", title: t("inspector.moveDown"), "aria-label": t("inspector.moveDown"), on: { click: () => moveColumnAction(this.store, tableId, column.id, "down") } }, "↓"),
          el("button", { class: "icon-button small is-danger", type: "button", title: t("inspector.deleteColumn"), "aria-label": t("inspector.deleteColumn"), on: { click: () => deleteColumnAction(this.store, tableId, column.id) } }, "×")
        ])
      ]);
      columnsList.appendChild(item);
    }
    section.appendChild(columnsList);

    section.appendChild(
      el("div", { class: "inspector-subhead" }, [
        el("span", { class: "inspector-subtitle", text: `${t("inspector.indexes")} (${table.indexes.length})` }),
        el("button", {
          class: "button button-ghost button-small",
          type: "button",
          text: t("inspector.addIndex"),
          on: { click: () => addIndexDialog(this.store, tableId) }
        })
      ])
    );
    if (!table.indexes.length) {
      section.appendChild(el("p", { class: "empty-hint small", text: t("inspector.noIndexes") }));
    } else {
      for (const index of table.indexes) {
        const names = index.columns
          .map((id) => table.columns.find((column) => column.id === id)?.name || "?")
          .join(", ");
        section.appendChild(
          el("div", { class: "inspector-index-item" }, [
            el("span", { class: "index-name", text: `${index.unique ? "UNIQUE " : ""}${index.name || "(auto)"}` }),
            el("span", { class: "index-columns", text: names }),
            el("button", {
              class: "icon-button small is-danger",
              type: "button",
              title: t("common.delete"),
              "aria-label": t("common.delete"),
              on: { click: () => deleteIndexAction(this.store, tableId, index.id) }
            }, "×")
          ])
        );
      }
    }
    if (table.checks.length) {
      section.appendChild(el("h4", { class: "inspector-subtitle", text: `${t("inspector.checks")} (${table.checks.length})` }));
      for (const check of table.checks) {
        section.appendChild(el("div", { class: "inspector-check-item", text: `${check.name || "CHECK"}: ${check.expression}` }));
      }
    }
    this.root.appendChild(section);
  }

  renderColumn(table, column) {
    const tableId = table.id;
    const columnId = column.id;
    const section = el("div", { class: "inspector-section" });
    section.appendChild(
      el("div", { class: "inspector-heading" }, [
        el("span", { class: "type-badge", text: t("inspector.column") }),
        el("h3", { class: "inspector-name", text: `${table.name}.${column.name}` }),
        el("button", {
          class: "button button-ghost button-small",
          type: "button",
          text: `← ${table.name}`,
          on: { click: () => this.store.selectTable(tableId) }
        })
      ])
    );
    const types = COLUMN_TYPES.includes(column.type) ? COLUMN_TYPES : [...COLUMN_TYPES, column.type];
    section.appendChild(
      el("div", { class: "form-stack" }, [
        field(
          t("inspector.name"),
          textInput({
            value: column.name,
            testId: "column-name",
            onCommit: (value) => {
              if (value.trim()) this.commitColumn(tableId, columnId, { name: value.trim() }, `column:${tableId}:${columnId}:name`);
            }
          })
        ),
        field(
          t("inspector.type"),
          select(
            types.map((type) => ({ value: type, label: type })),
            column.type,
            (value) => this.commitColumn(tableId, columnId, { type: value }, `column:${tableId}:${columnId}:type`),
            "column-type"
          )
        ),
        el("div", { class: "form-grid-3" }, [
          field(
            t("inspector.length"),
            textInput({
              value: column.length ?? "",
              type: "number",
              onCommit: (value) => this.commitColumn(tableId, columnId, { length: value }, `column:${tableId}:${columnId}:length`)
            })
          ),
          field(
            t("inspector.precision"),
            textInput({
              value: column.precision ?? "",
              type: "number",
              onCommit: (value) => this.commitColumn(tableId, columnId, { precision: value }, `column:${tableId}:${columnId}:precision`)
            })
          ),
          field(
            t("inspector.scale"),
            textInput({
              value: column.scale ?? "",
              type: "number",
              onCommit: (value) => this.commitColumn(tableId, columnId, { scale: value }, `column:${tableId}:${columnId}:scale`)
            })
          )
        ]),
        field(
          t("inspector.defaultValue"),
          textInput({
            value: column.defaultValue ?? "",
            placeholder: "NULL / 0 / 'value' / CURRENT_TIMESTAMP",
            testId: "column-default",
            onCommit: (value) => this.commitColumn(tableId, columnId, { defaultValue: value }, `column:${tableId}:${columnId}:default`)
          })
        ),
        field(
          t("common.note"),
          textArea({ value: column.note, onCommit: (value) => this.commitColumn(tableId, columnId, { note: value }, `column:${tableId}:${columnId}:note`) })
        ),
        el("div", { class: "checkbox-grid" }, [
          checkbox(column.primaryKey, (checked) => this.commitColumn(tableId, columnId, { primaryKey: checked }), t("inspector.primaryKey"), "column-pk"),
          checkbox(column.nullable, (checked) => this.commitColumn(tableId, columnId, { nullable: checked }), t("inspector.nullable"), "column-nullable"),
          checkbox(column.unique, (checked) => this.commitColumn(tableId, columnId, { unique: checked }), t("inspector.unique"), "column-unique"),
          checkbox(column.autoIncrement, (checked) => this.commitColumn(tableId, columnId, { autoIncrement: checked }), t("inspector.autoIncrement"), "column-ai")
        ])
      ])
    );
    section.appendChild(
      el("div", { class: "inspector-actions" }, [
        actionButton(t("inspector.moveUp"), () => moveColumnAction(this.store, tableId, columnId, "up"), "ghost"),
        actionButton(t("inspector.moveDown"), () => moveColumnAction(this.store, tableId, columnId, "down"), "ghost"),
        actionButton(t("inspector.deleteColumn"), () => deleteColumnAction(this.store, tableId, columnId), "danger", "delete-column")
      ])
    );
    this.root.appendChild(section);
  }

  renderRelation(relation) {
    const relationId = relation.id;
    const fromTable = this.store.model.tables.find((table) => table.id === relation.fromTable);
    const toTable = this.store.model.tables.find((table) => table.id === relation.toTable);
    if (!fromTable || !toTable) return;
    const fromNames = relation.fromColumns
      .map((id) => fromTable.columns.find((column) => column.id === id)?.name || "?")
      .join(", ");
    const toNames = relation.toColumns
      .map((id) => toTable.columns.find((column) => column.id === id)?.name || "?")
      .join(", ");
    const section = el("div", { class: "inspector-section" });
    section.appendChild(
      el("div", { class: "inspector-heading" }, [
        el("span", { class: "type-badge", text: t("inspector.relation") }),
        el("h3", { class: "inspector-name", text: relation.constraintName || `${fromTable.name} → ${toTable.name}` })
      ])
    );
    section.appendChild(
      el("div", { class: "relation-summary" }, [
        el("div", { class: "relation-side" }, [
          el("span", { class: "field-label", text: t("inspector.from") }),
          el("strong", { text: tableDisplayName(fromTable) }),
          el("span", { class: "relation-columns", text: fromNames })
        ]),
        el("span", { class: "relation-arrow", text: "→" }),
        el("div", { class: "relation-side" }, [
          el("span", { class: "field-label", text: t("inspector.to") }),
          el("strong", { text: tableDisplayName(toTable) }),
          el("span", { class: "relation-columns", text: toNames })
        ])
      ])
    );
    section.appendChild(
      el("div", { class: "form-stack" }, [
        field(
          t("inspector.constraintName"),
          textInput({
            value: relation.constraintName,
            onCommit: (value) => this.commitRelation(relationId, { constraintName: value.trim() })
          })
        ),
        el("div", { class: "form-grid-2" }, [
          field(
            t("inspector.onDelete"),
            select(
              REFERENTIAL_ACTIONS.map((action) => ({ value: action, label: action || t("common.none") })),
              relation.onDelete,
              (value) => this.commitRelation(relationId, { onDelete: value })
            )
          ),
          field(
            t("inspector.onUpdate"),
            select(
              REFERENTIAL_ACTIONS.map((action) => ({ value: action, label: action || t("common.none") })),
              relation.onUpdate,
              (value) => this.commitRelation(relationId, { onUpdate: value })
            )
          )
        ]),
        el("div", { class: "field-readonly" }, [
          el("span", { class: "field-label", text: t("inspector.cardinality") }),
          el("span", { class: "readonly-value", text: relation.cardinality })
        ])
      ])
    );
    section.appendChild(
      el("div", { class: "inspector-actions" }, [
        actionButton(t("inspector.deleteRelation"), () => deleteRelationAction(this.store, relationId), "danger", "delete-relation")
      ])
    );
    this.root.appendChild(section);
  }
}
