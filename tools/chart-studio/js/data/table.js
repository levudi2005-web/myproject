// Virtualized, editable data table for Chart Studio.
// Renders only visible rows (absolute positioning + translated window) with
// sticky header, frozen columns, sorting, search, column filter, resizing,
// reordering, inline editing, copy/paste and hide/show columns.

import { el, clear } from "../../../_shared/js/ui.js";
import { copyText } from "../../../_shared/js/export-utils.js";
import { coerceValue } from "./transform.js";
import { columnIndex } from "../model.js";

const ROW_H = 30;
const ROW_NUM_W = 58;

function formatCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

function compareCells(a, b) {
  if (a === null || a === undefined || a === "") return b === null || b === undefined || b === "" ? 0 : -1;
  if (b === null || b === undefined || b === "") return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function parseClipboard(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n").filter((line, index, list) => !(index === list.length - 1 && line === ""));
  return lines.map((line) => (line.includes("\t") ? line.split("\t") : line.split(",").map((cell) => cell.trim())));
}

export function createDataTable({ container, store }) {
  const state = {
    tableId: null,
    sort: [],
    hidden: new Set(),
    widths: new Map(),
    frozen: 0,
    search: "",
    columnFilter: null,
    selection: null,
    rowSelected: null,
    editor: null,
    view: null
  };
  const root = el("div", { class: "dt-shell" });
  const scroll = el("div", { class: "dt-scroll", tabindex: "0", dataset: { testid: "data-table" } });
  const head = el("div", { class: "dt-head" });
  const body = el("div", { class: "dt-body" });
  scroll.append(head, body);
  root.appendChild(scroll);
  container.appendChild(root);
  let frame = 0;
  let ro = null;

  const table = () => store.table();

  function columnWidth(column) {
    if (state.widths.has(column.id)) return state.widths.get(column.id);
    if (["integer", "decimal", "percentage", "currency"].includes(column.type)) return 118;
    if (["date", "datetime"].includes(column.type)) return 130;
    return 150;
  }

  function visibleColumns(current) {
    return current.columns
      .map((column, index) => ({ column, index }))
      .filter((item) => !state.hidden.has(item.column.id));
  }

  function buildView() {
    const current = table();
    if (!current) {
      state.view = { table: null, columns: [], rows: [] };
      return state.view;
    }
    if (state.tableId !== current.id) {
      state.tableId = current.id;
      state.sort = [];
      state.hidden = new Set();
      state.selection = null;
      state.rowSelected = null;
      state.columnFilter = null;
      state.search = "";
    }
    const columns = visibleColumns(current);
    let rows = current.rows.map((row, original) => ({ row, original }));
    const query = state.search.trim().toLowerCase();
    if (query) {
      rows = rows.filter(({ row }) => row.some((cell) => cell !== null && cell !== undefined && String(cell).toLowerCase().includes(query)));
    }
    if (state.columnFilter && state.columnFilter.colId) {
      const index = columnIndex(current, state.columnFilter.colId);
      if (index >= 0) {
        const { op, value } = state.columnFilter;
        rows = rows.filter(({ row }) => {
          const cell = row[index];
          if (op === "isEmpty") return cell === null || cell === undefined || String(cell).trim() === "";
          if (op === "notEmpty") return !(cell === null || cell === undefined || String(cell).trim() === "");
          if (op === "contains") return String(cell ?? "").toLowerCase().includes(String(value).toLowerCase());
          if (op === "gt") return compareCells(cell, value) > 0;
          if (op === "gte") return compareCells(cell, value) >= 0;
          if (op === "lt") return compareCells(cell, value) < 0;
          if (op === "lte") return compareCells(cell, value) <= 0;
          if (op === "ne") return compareCells(cell, value) !== 0;
          return compareCells(cell, value) === 0;
        });
      }
    }
    if (state.sort.length) {
      const active = state.sort
        .map((item) => ({ index: columnIndex(current, item.colId), dir: item.dir === "desc" ? -1 : 1 }))
        .filter((item) => item.index >= 0);
      rows = rows.slice().sort((a, b) => {
        for (const item of active) {
          const result = compareCells(a.row[item.index], b.row[item.index]);
          if (result !== 0) return result * item.dir;
        }
        return a.original - b.original;
      });
    }
    state.view = { table: current, columns, rows };
    return state.view;
  }

  function frozenOffsets(view) {
    const offsets = new Map();
    let left = ROW_NUM_W;
    for (let i = 0; i < view.columns.length && i < state.frozen; i += 1) {
      const item = view.columns[i];
      offsets.set(item.column.id, left);
      left += columnWidth(item.column);
    }
    return offsets;
  }

  function totalWidth(view, offsets) {
    let width = ROW_NUM_W;
    for (const item of view.columns) {
      if (!offsets.has(item.column.id)) width += columnWidth(item.column);
    }
    // Include frozen widths once (they are part of the flow as well)
    for (const item of view.columns) width += 0;
    let flow = ROW_NUM_W;
    for (const item of view.columns) flow += columnWidth(item.column);
    return Math.max(width, flow);
  }

  function cycleSort(colId, additive) {
    const existing = state.sort.find((item) => item.colId === colId);
    if (additive) {
      if (!existing) state.sort.push({ colId, dir: "asc" });
      else if (existing.dir === "asc") existing.dir = "desc";
      else state.sort = state.sort.filter((item) => item.colId !== colId);
    } else if (!existing) {
      state.sort = [{ colId, dir: "asc" }];
    } else if (existing.dir === "asc") {
      state.sort = [{ colId, dir: "desc" }];
    } else {
      state.sort = [];
    }
    render();
  }

  function startHeaderRename(column, label) {
    const input = el("input", { type: "text", class: "dt-head-input", value: column.name, maxlength: 100 });
    label.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      if (save && input.value.trim()) store.renameColumn(table().id, column.id, input.value.trim());
      render();
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") finish(true);
      else if (event.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
  }

  function reorderColumn(fromId, toId) {
    const current = table();
    if (!current) return;
    store.mutateTable(
      current.id,
      "history.order",
      (target) => {
        const from = target.columns.findIndex((column) => column.id === fromId);
        const to = target.columns.findIndex((column) => column.id === toId);
        if (from < 0 || to < 0 || from === to) return;
        const move = (list) => {
          const [item] = list.splice(from, 1);
          list.splice(to, 0, item);
        };
        move(target.columns);
        for (const row of target.rows) move(row);
      },
      { source: "data" }
    );
  }

  function setHidden(columnId, hidden) {
    if (hidden) state.hidden.add(columnId);
    else state.hidden.delete(columnId);
    const count = table() ? visibleColumns(table()).length : 0;
    state.frozen = Math.min(state.frozen, Math.min(4, count));
    render();
  }

  function renderHead(view, offsets) {
    clear(head);
    head.style.width = `${totalWidth(view, offsets)}px`;
    head.appendChild(el("div", { class: "dt-cell dt-corner", style: { width: `${ROW_NUM_W}px`, flex: `0 0 ${ROW_NUM_W}px` } }, "#"));
    for (const item of view.columns) {
      const { column, index } = item;
      const width = columnWidth(column);
      const frozenLeft = offsets.get(column.id);
      const cell = el("div", {
        class: `dt-cell dt-head-cell${frozenLeft !== undefined ? " dt-frozen" : ""}`,
        draggable: "true",
        title: `${column.name} · ${column.type}`,
        dataset: { colId: column.id, colIndex: String(index), testid: "dt-header-cell" },
        style: { width: `${width}px`, flex: `0 0 ${width}px`, ...(frozenLeft !== undefined ? { left: `${frozenLeft}px` } : {}) }
      });
      const sortState = state.sort.find((entry) => entry.colId === column.id);
      const label = el("span", { class: "dt-head-label", text: column.name });
      const sortMark = el("span", { class: "dt-sort-mark", text: sortState ? (sortState.dir === "desc" ? "▼" : "▲") : "" });
      const hideBtn = el("button", {
        type: "button",
        class: "dt-head-btn",
        text: "×",
        title: "Hide column",
        dataset: { action: "hide-column" },
        on: {
          click: (event) => {
            event.stopPropagation();
            setHidden(column.id, true);
          }
        }
      });
      const resize = el("span", { class: "dt-resize", dataset: { action: "resize-column" } });
      resize.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startW = width;
        const onMove = (moveEvent) => {
          const next = Math.max(60, Math.min(600, startW + (moveEvent.clientX - startX)));
          state.widths.set(column.id, next);
          cell.style.width = `${next}px`;
          cell.style.flex = `0 0 ${next}px`;
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          render();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });
      cell.addEventListener("click", (event) => cycleSort(column.id, event.shiftKey));
      label.addEventListener("dblclick", (event) => {
        event.stopPropagation();
        startHeaderRename(column, label);
      });
      cell.addEventListener("dragstart", (event) => event.dataTransfer?.setData("text/dt-col", column.id));
      cell.addEventListener("dragover", (event) => {
        if (event.dataTransfer && [...event.dataTransfer.types].includes("text/dt-col")) event.preventDefault();
      });
      cell.addEventListener("drop", (event) => {
        event.preventDefault();
        const from = event.dataTransfer?.getData("text/dt-col");
        if (from && from !== column.id) reorderColumn(from, column.id);
      });
      cell.append(label, sortMark, hideBtn, resize);
      head.appendChild(cell);
    }
  }

  function setSelection(originalRow, colIndex) {
    state.selection = { original: originalRow, colIndex };
    state.rowSelected = originalRow;
    renderRows();
  }

  function closeEditor() {
    if (state.editor) {
      state.editor.remove();
      state.editor = null;
    }
  }

  function startEdit(viewRowIndex, columnIndexValue, column) {
    const view = state.view || buildView();
    const current = table();
    if (!current || !view.rows[viewRowIndex]) return;
    closeEditor();
    const width = columnWidth(column);
    let left = ROW_NUM_W;
    for (const item of view.columns) {
      if (item.column.id === column.id) break;
      left += columnWidth(item.column);
    }
    const entry = view.rows[viewRowIndex];
    const input = el("input", { type: "text", class: "dt-editor", value: formatCell(entry.row[columnIndexValue]) });
    input.style.top = `${viewRowIndex * ROW_H}px`;
    input.style.left = `${left}px`;
    input.style.width = `${width}px`;
    input.style.height = `${ROW_H}px`;
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      state.editor = null;
      input.remove();
      if (save) {
        const raw = input.value;
        const value = raw.trim() === "" ? null : coerceValue(raw, column.type);
        state.selection = { original: entry.original, colIndex: columnIndexValue };
        state.rowSelected = entry.original;
        store.setCell(current.id, entry.original, columnIndexValue, value);
      }
      render();
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    body.appendChild(input);
    state.editor = input;
    input.focus();
    input.select();
  }

  function renderRows() {
    const view = state.view || buildView();
    const offsets = frozenOffsets(view);
    const width = totalWidth(view, offsets);
    body.style.height = `${Math.max(0, view.rows.length * ROW_H)}px`;
    body.style.width = `${width}px`;
    clear(body);
    state.editor = null;
    if (!view.rows.length) return;
    const scrollTop = scroll.scrollTop || 0;
    const viewport = scroll.clientHeight || 400;
    const first = Math.max(0, Math.floor(scrollTop / ROW_H) - 4);
    const last = Math.min(view.rows.length - 1, Math.ceil((scrollTop + viewport) / ROW_H) + 4);
    const fragment = document.createDocumentFragment();
    for (let vi = first; vi <= last; vi += 1) {
      const entry = view.rows[vi];
      const rowEl = el("div", {
        class: `dt-row${entry.original === state.rowSelected ? " is-row-selected" : ""}`,
        style: { top: `${vi * ROW_H}px`, height: `${ROW_H}px`, width: `${width}px` },
        dataset: { rowIndex: String(entry.original) }
      });
      const num = el("div", { class: "dt-cell dt-row-num", text: String(entry.original + 1), dataset: { testid: "dt-row-num" } });
      num.addEventListener("click", () => {
        scroll.focus({ preventScroll: true });
        setSelection(entry.original, view.columns[0]?.index ?? 0);
      });
      rowEl.appendChild(num);
      for (const item of view.columns) {
        const { column, index } = item;
        const cellWidth = columnWidth(column);
        const frozenLeft = offsets.get(column.id);
        const selected = state.selection && state.selection.original === entry.original && state.selection.colIndex === index;
        const numeric = ["integer", "decimal", "percentage", "currency"].includes(column.type);
        const cell = el("div", {
          class: `dt-cell dt-data-cell${frozenLeft !== undefined ? " dt-frozen" : ""}${selected ? " is-selected" : ""}${numeric ? " is-numeric" : ""}`,
          text: formatCell(entry.row[index]),
          dataset: { testid: "dt-cell", row: String(entry.original), col: String(index) },
          style: { width: `${cellWidth}px`, flex: `0 0 ${cellWidth}px`, ...(frozenLeft !== undefined ? { left: `${frozenLeft}px` } : {}) }
        });
        cell.addEventListener("click", () => {
          scroll.focus({ preventScroll: true });
          setSelection(entry.original, index);
        });
        cell.addEventListener("dblclick", () => startEdit(vi, index, column));
        rowEl.appendChild(cell);
      }
      fragment.appendChild(rowEl);
    }
    body.appendChild(fragment);
  }

  function render() {
    const view = buildView();
    const offsets = frozenOffsets(view);
    renderHead(view, offsets);
    renderRows();
  }

  scroll.addEventListener("scroll", () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderRows();
    });
  });

  scroll.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLInputElement) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && (event.key === "c" || event.key === "C")) {
      const current = table();
      if (!current || !state.selection) return;
      event.preventDefault();
      const value = current.rows[state.selection.original]?.[state.selection.colIndex];
      copyText(formatCell(value)).catch(() => {});
    }
  });

  scroll.addEventListener("paste", (event) => {
    if (event.target instanceof HTMLInputElement) return;
    const current = table();
    if (!current || !state.selection) return;
    const text = event.clipboardData?.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    const matrix = parseClipboard(text);
    if (matrix.length) store.pasteMatrix(current.id, state.selection.original, state.selection.colIndex, matrix);
  });

  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => renderRows());
    ro.observe(scroll);
  }

  function visibleCount() {
    return table() ? visibleColumns(table()).length : 0;
  }

  const api = {
    refresh() {
      closeEditor();
      render();
    },
    dispose() {
      if (ro) ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    },
    focus() {
      scroll.focus({ preventScroll: true });
    },
    setSearch(value) {
      state.search = String(value || "");
      render();
    },
    setColumnFilter(filter) {
      state.columnFilter = filter && filter.colId ? filter : null;
      render();
    },
    getColumnFilter() {
      return state.columnFilter ? { ...state.columnFilter } : null;
    },
    setHidden(columnId, hidden) {
      setHidden(columnId, Boolean(hidden));
    },
    showAllColumns() {
      state.hidden.clear();
      render();
    },
    getHidden() {
      return new Set(state.hidden);
    },
    setFrozen(count) {
      state.frozen = Math.max(0, Math.min(Math.trunc(Number(count) || 0), Math.min(4, visibleCount())));
      render();
    },
    cycleFrozen() {
      const max = Math.min(4, visibleCount());
      api.setFrozen((state.frozen + 1) % (max + 1));
    },
    getFrozen() {
      return state.frozen;
    },
    sortBy(columnId, dir = "asc") {
      state.sort = [{ colId: columnId, dir: dir === "desc" ? "desc" : "asc" }];
      render();
    },
    clearSort() {
      state.sort = [];
      render();
    },
    getSort() {
      return state.sort.map((item) => ({ ...item }));
    },
    getSelection() {
      if (!state.selection) return null;
      const current = table();
      const column = current?.columns[state.selection.colIndex];
      return { ...state.selection, columnId: column?.id || null, columnName: column?.name || "" };
    },
    setSelection(rowIndex, colIndex) {
      state.selection = { original: rowIndex, colIndex };
      state.rowSelected = rowIndex;
      renderRows();
    },
    getSelectedRowIndexes() {
      const row = state.rowSelected ?? state.selection?.original ?? null;
      return row === null || row === undefined ? [] : [row];
    },
    getViewRowCount() {
      return state.view?.rows.length ?? 0;
    },
    getColumnInfo() {
      const current = table();
      return current ? current.columns.map((column, index) => ({ ...column, index })) : [];
    },
    scrollToTop() {
      scroll.scrollTop = 0;
      renderRows();
    },
    scrollToBottom() {
      scroll.scrollTop = scroll.scrollHeight;
      renderRows();
    },
    scrollElement: scroll,
    root
  };

  if (container.clientWidth) render();
  return api;
}



