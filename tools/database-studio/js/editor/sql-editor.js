// SQL editor panel: textarea + line-number gutter with diagnostic markers.

import { t } from "../i18n.js";
import { clear } from "../ui.js";

export class SqlEditor {
  constructor({ textarea, gutter, statusEl, syncEl, store, onApplyRequested }) {
    this.textarea = textarea;
    this.gutter = gutter;
    this.statusEl = statusEl;
    this.syncEl = syncEl;
    this.store = store;
    this.onApplyRequested = onApplyRequested;
    this.bind();
  }

  bind() {
    this.gutterFrame = 0;
    this.gutterKey = "";
    this.textarea.addEventListener("input", () => {
      this.store.setSqlText(this.textarea.value);
      this.scheduleRender();
    });
    this.textarea.addEventListener("scroll", () => {
      if (this.gutter) this.gutter.scrollTop = this.textarea.scrollTop;
    });
    this.textarea.addEventListener("keydown", (event) => {
      if (event.key === "Tab") {
        event.preventDefault();
        const start = this.textarea.selectionStart;
        const end = this.textarea.selectionEnd;
        this.textarea.setRangeText("  ", start, end, "end");
        this.store.setSqlText(this.textarea.value);
        this.scheduleRender();
        return;
      }
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (typeof this.onApplyRequested === "function") this.onApplyRequested();
      }
    });
  }

  scheduleRender() {
    if (this.gutterFrame) return;
    this.gutterFrame = window.requestAnimationFrame(() => {
      this.gutterFrame = 0;
      this.renderGutter();
      this.renderStatus();
    });
  }

  syncFromStore() {
    if (this.textarea.value !== this.store.sql) {
      this.textarea.value = this.store.sql;
    }
    this.renderGutter();
    this.renderStatus();
  }

  renderGutter() {
    if (!this.gutter) return;
    const lines = this.textarea.value.split("\n");
    const errorLines = new Set();
    const warningLines = new Set();
    for (const diagnostic of this.store.diagnostics || []) {
      if (!diagnostic.line) continue;
      if (diagnostic.severity === "error") errorLines.add(diagnostic.line);
      else if (diagnostic.severity === "warning") warningLines.add(diagnostic.line);
    }
    const gutterKey = `${lines.length}|${Array.from(errorLines).join(",")}|${Array.from(warningLines).join(",")}`;
    if (gutterKey === this.gutterKey && this.gutter.childElementCount === Math.max(lines.length, 1)) return;
    this.gutterKey = gutterKey;
    clear(this.gutter);
    for (let index = 0; index < Math.max(lines.length, 1); index += 1) {
      const lineNumber = index + 1;
      const row = document.createElement("div");
      row.className = "gutter-line";
      if (errorLines.has(lineNumber)) row.classList.add("is-error");
      else if (warningLines.has(lineNumber)) row.classList.add("is-warning");
      row.textContent = String(lineNumber);
      row.dataset.line = String(lineNumber);
      row.addEventListener("click", () => this.focusLine(lineNumber));
      this.gutter.appendChild(row);
    }
  }

  renderStatus() {
    if (this.syncEl) {
      this.syncEl.textContent = this.store.sqlDirty ? t("sql.dirty") : t("sql.synced");
      this.syncEl.classList.toggle("is-warning", this.store.sqlDirty);
      this.syncEl.classList.toggle("is-success", !this.store.sqlDirty);
    }
    if (this.statusEl) {
      const stats = this.store.parseStats;
      if (stats) {
        let text = t("sql.stats", {
          statements: stats.statements,
          parsed: stats.parsed,
          skipped: stats.skipped,
          failed: stats.failed,
          ms: stats.durationMs
        });
        const mix = Object.entries(stats.parsers || {})
          .filter(([, count]) => count > 0)
          .map(([name, count]) => `${t(`parser.${name}`)}×${count}`)
          .join(", ");
        if (mix) text += ` · ${t("sql.parserMix", { mix })}`;
        this.statusEl.textContent = text;
      } else {
        this.statusEl.textContent = t("app.subtitle");
      }
    }
  }

  focusLine(line) {
    const lines = this.textarea.value.split("\n");
    let offset = 0;
    for (let index = 0; index < line - 1 && index < lines.length; index += 1) {
      offset += lines[index].length + 1;
    }
    const end = offset + (lines[line - 1]?.length || 0);
    this.textarea.focus();
    this.textarea.setSelectionRange(offset, end);
    const lineHeight = 20;
    this.textarea.scrollTop = Math.max(0, (line - 1) * lineHeight - this.textarea.clientHeight / 2);
  }
}
