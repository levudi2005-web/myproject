// Shared project persistence: Dexie.js (IndexedDB) with a localStorage/memory fallback.
// Nothing is ever sent to a server; projects stay in the browser.

import { clone } from "./util.js";

export class ProjectStorage {
  constructor({ dbName, fallbackKey }) {
    if (!dbName || !fallbackKey) throw new Error("dbName and fallbackKey are required");
    this.dbName = dbName;
    this.fallbackKey = fallbackKey;
    this.backend = "memory";
    this.db = null;
    this.fallbackReason = "";
    this.fallbackData = { projects: {}, settings: {} };
    this.ready = false;
    this.opening = null;
  }

  async init() {
    if (this.ready) return this;
    if (this.opening) return this.opening;
    this.opening = this.#open();
    await this.opening;
    this.opening = null;
    return this;
  }

  async #open() {
    if (typeof indexedDB !== "undefined") {
      try {
        const module = await import("../vendor/dexie/dexie.js");
        const Dexie = module.default;
        const db = new Dexie(this.dbName);
        db.version(1).stores({
          projects: "id, updatedAt, name, studio",
          settings: "key"
        });
        await db.open();
        this.db = db;
        this.backend = "dexie";
        this.ready = true;
        return;
      } catch (error) {
        this.fallbackReason = String(error?.message || error);
      }
    } else {
      this.fallbackReason = "IndexedDB is not available";
    }
    this.#initFallback();
    this.ready = true;
  }

  #initFallback() {
    try {
      const testKey = `${this.fallbackKey}_test`;
      window.localStorage.setItem(testKey, "1");
      window.localStorage.removeItem(testKey);
      const raw = window.localStorage.getItem(this.fallbackKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.fallbackData = {
          projects: parsed.projects && typeof parsed.projects === "object" ? parsed.projects : {},
          settings: parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {}
        };
      }
      this.backend = "localStorage";
    } catch {
      this.backend = "memory";
      this.fallbackReason = this.fallbackReason || "Local storage is not available";
    }
  }

  #persistFallback() {
    if (this.backend !== "localStorage") return;
    try {
      window.localStorage.setItem(this.fallbackKey, JSON.stringify(this.fallbackData));
    } catch (error) {
      this.backend = "memory";
      this.fallbackReason = String(error?.message || error);
    }
  }

  info() {
    return {
      backend: this.backend,
      indexedDB: this.backend === "dexie",
      fallbackReason: this.fallbackReason
    };
  }

  async listProjects() {
    await this.init();
    let records = [];
    if (this.backend === "dexie") {
      records = await this.db.projects.toArray();
    } else {
      records = Object.values(this.fallbackData.projects).map((record) => clone(record));
    }
    return records
      .map((record) => ({
        id: record.id,
        name: record.name,
        studio: record.studio || "",
        format: record.format || "",
        createdAt: record.createdAt || 0,
        updatedAt: record.updatedAt || 0
      }))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async getProject(id) {
    await this.init();
    if (this.backend === "dexie") {
      return (await this.db.projects.get(id)) || null;
    }
    return this.fallbackData.projects[id] ? clone(this.fallbackData.projects[id]) : null;
  }

  async saveProject(project) {
    await this.init();
    const record = clone(project);
    if (this.backend === "dexie") {
      await this.db.projects.put(record);
      return clone(record);
    }
    if (this.backend === "localStorage") {
      this.fallbackData.projects[record.id] = record;
      this.#persistFallback();
      if (this.backend === "memory") throw new Error("storage_unavailable");
      return clone(record);
    }
    this.fallbackData.projects[record.id] = record;
    return clone(record);
  }

  async deleteProject(id) {
    await this.init();
    if (this.backend === "dexie") {
      await this.db.projects.delete(id);
      return;
    }
    delete this.fallbackData.projects[id];
    this.#persistFallback();
  }

  async deleteAllProjects() {
    await this.init();
    if (this.backend === "dexie") {
      await this.db.projects.clear();
      await this.db.settings.clear();
      return;
    }
    this.fallbackData.projects = {};
    this.fallbackData.settings = {};
    this.#persistFallback();
  }

  async getSetting(key, fallback = null) {
    await this.init();
    if (this.backend === "dexie") {
      const row = await this.db.settings.get(key);
      return row && row.value !== undefined ? row.value : fallback;
    }
    return this.fallbackData.settings[key] !== undefined ? clone(this.fallbackData.settings[key]) : fallback;
  }

  async setSetting(key, value) {
    await this.init();
    if (this.backend === "dexie") {
      await this.db.settings.put({ key, value: clone(value) });
      return;
    }
    this.fallbackData.settings[key] = clone(value);
    this.#persistFallback();
  }
}
