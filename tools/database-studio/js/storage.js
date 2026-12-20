// Project persistence: Dexie.js (IndexedDB) with a localStorage/memory fallback.
// Nothing is ever sent to a server; projects stay in the browser.

const DB_NAME = "usad-database-studio";
const FALLBACK_KEY = "usad_database_studio_v1";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export class ProjectStorage {
  constructor() {
    this.backend = "memory";
    this.db = null;
    this.fallbackReason = "";
    this.fallbackData = { projects: {}, settings: {} };
    this.ready = false;
  }

  async init() {
    if (this.ready) return this;
    this.ready = true;
    if (typeof indexedDB !== "undefined") {
      try {
        const module = await import("../vendor/dexie/dexie.js");
        const Dexie = module.default;
        const db = new Dexie(DB_NAME);
        db.version(1).stores({
          projects: "id, updatedAt, name",
          settings: "key"
        });
        await db.open();
        this.db = db;
        this.backend = "dexie";
        return this;
      } catch (error) {
        this.fallbackReason = String(error?.message || error);
      }
    } else {
      this.fallbackReason = "IndexedDB is not available";
    }
    this.initFallback();
    return this;
  }

  initFallback() {
    try {
      const testKey = `${FALLBACK_KEY}_test`;
      window.localStorage.setItem(testKey, "1");
      window.localStorage.removeItem(testKey);
      const raw = window.localStorage.getItem(FALLBACK_KEY);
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

  persistFallback() {
    if (this.backend !== "localStorage") return;
    try {
      window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(this.fallbackData));
    } catch (error) {
      this.backend = "memory";
      this.fallbackReason = String(error?.message || error);
    }
  }

  info() {
    return {
      backend: this.backend,
      indexPath: this.backend === "dexie",
      fallbackReason: this.fallbackReason
    };
  }

  async listProjects() {
    await this.init();
    let records = [];
    if (this.backend === "dexie") {
      records = await this.db.projects.toArray();
    } else {
      records = Object.values(this.fallbackData.projects);
    }
    return records
      .map((record) => ({
        id: record.id,
        name: record.name,
        dialect: record.dialect,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        tableCount: record.model?.tables?.length || 0
      }))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async getProject(id) {
    await this.init();
    let record = null;
    if (this.backend === "dexie") {
      record = (await this.db.projects.get(id)) || null;
    } else {
      record = this.fallbackData.projects[id] ? clone(this.fallbackData.projects[id]) : null;
    }
    return record;
  }

  async saveProject(project) {
    await this.init();
    const record = clone(project);
    if (this.backend === "dexie") {
      await this.db.projects.put(record);
      return record;
    }
    this.fallbackData.projects[record.id] = record;
    this.persistFallback();
    return record;
  }

  async deleteProject(id) {
    await this.init();
    if (this.backend === "dexie") {
      await this.db.projects.delete(id);
      return;
    }
    delete this.fallbackData.projects[id];
    this.persistFallback();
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
    this.persistFallback();
  }

  async getSetting(key, fallback = null) {
    await this.init();
    if (this.backend === "dexie") {
      const row = await this.db.settings.get(key);
      return row && row.value !== undefined ? row.value : fallback;
    }
    return this.fallbackData.settings[key] !== undefined ? this.fallbackData.settings[key] : fallback;
  }

  async setSetting(key, value) {
    await this.init();
    if (this.backend === "dexie") {
      await this.db.settings.put({ key, value });
      return;
    }
    this.fallbackData.settings[key] = value;
    this.persistFallback();
  }
}
