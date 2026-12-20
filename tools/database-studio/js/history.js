// Command-based undo/redo history. Snapshots are bounded and rapid repeated
// actions with the same mergeKey (e.g. a drag session) collapse into one step.

import { cloneModel } from "./model.js";

export class HistoryManager {
  constructor({ limit = 80, mergeWindowMs = 1200 } = {}) {
    this.limit = limit;
    this.mergeWindowMs = mergeWindowMs;
    this.entries = [];
    this.index = -1;
    this.listeners = new Set();
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) {
      try {
        listener({ canUndo: this.canUndo(), canRedo: this.canRedo(), size: this.entries.length });
      } catch {
        /* listeners must never break history */
      }
    }
  }

  reset(model, labelKey = "history.initial") {
    this.entries = [{ labelKey, before: null, after: cloneModel(model), mergeKey: null, time: Date.now() }];
    this.index = 0;
    this.emit();
  }

  record({ labelKey, before, after, mergeKey = null }) {
    if (!before || !after) return;
    if (this.index < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.index + 1);
    }
    const current = this.entries[this.index];
    const now = Date.now();
    if (
      mergeKey &&
      current &&
      current.mergeKey === mergeKey &&
      now - current.time <= this.mergeWindowMs &&
      this.index > 0
    ) {
      current.after = cloneModel(after);
      current.time = now;
    } else {
      this.entries.push({ labelKey, before: cloneModel(before), after: cloneModel(after), mergeKey, time: now });
      this.index += 1;
      while (this.entries.length > this.limit) {
        this.entries.shift();
        this.index -= 1;
      }
    }
    this.emit();
  }

  canUndo() {
    return this.index > 0;
  }

  canRedo() {
    return this.index < this.entries.length - 1;
  }

  undo() {
    if (!this.canUndo()) return null;
    this.index -= 1;
    const state = cloneModel(this.entries[this.index].after);
    this.emit();
    return { model: state, labelKey: this.entries[this.index].labelKey };
  }

  redo() {
    if (!this.canRedo()) return null;
    this.index += 1;
    const state = cloneModel(this.entries[this.index].after);
    this.emit();
    return { model: state, labelKey: this.entries[this.index].labelKey };
  }

  currentLabelKey() {
    return this.entries[this.index]?.labelKey || "";
  }
}
