// Shared project lifecycle (create/open/save/rename/duplicate/delete + autosave).
// Studio-specific data is opaque to this service: callers provide getData/setData/createData.

import { uid, debounce, clone } from "./util.js";

export class ProjectService {
  constructor({
    storage,
    studio,
    format,
    defaultName,
    getData,
    setData,
    createData,
    onStatus = () => {},
    autosaveMs = 700
  }) {
    this.storage = storage;
    this.studio = studio;
    this.format = format;
    this.defaultName = defaultName;
    this.getData = getData;
    this.setData = setData;
    this.createData = createData;
    this.onStatus = onStatus;
    this.current = null;
    this.dirty = false;
    this.saving = false;
    this.#autosave = debounce(() => {
      this.saveNow().catch(() => {});
    }, autosaveMs);
  }

  #autosave = null;

  async init() {
    await this.storage.init();
    const activeId = await this.storage.getSetting("activeProjectId", null);
    let record = activeId ? await this.storage.getProject(activeId) : null;
    if (!record) {
      const list = await this.storage.listProjects();
      if (list.length) record = await this.storage.getProject(list[0].id);
    }
    if (record && record.data) {
      this.current = record;
      this.setData(clone(record.data));
      this.onStatus("saved", record);
    } else {
      await this.createProject({
        name: this.defaultName,
        data: this.createData(),
        activate: true,
        save: true
      });
    }
    return this.current;
  }

  snapshotMeta() {
    if (!this.current) return null;
    return {
      id: this.current.id,
      name: this.current.name,
      studio: this.current.studio,
      createdAt: this.current.createdAt,
      updatedAt: this.current.updatedAt
    };
  }

  async createProject({ name, data, activate = true, save = true }) {
    const now = Date.now();
    const record = {
      id: uid("prj"),
      name: String(name || this.defaultName || "Untitled").slice(0, 120),
      studio: this.studio,
      format: this.format,
      version: 1,
      data: data === undefined ? this.createData() : clone(data),
      createdAt: now,
      updatedAt: now
    };
    if (activate) {
      await this.saveNow({ force: true, silent: true });
      this.current = record;
      this.setData(clone(record.data));
      this.dirty = false;
      await this.storage.setSetting("activeProjectId", record.id);
    }
    if (save) {
      // Save without switching active data when not activating.
      const toSave = activate ? { ...record, data: this.getData() } : record;
      await this.storage.saveProject(toSave);
      if (activate) this.current.updatedAt = toSave.updatedAt || now;
    }
    if (activate) this.onStatus("saved", this.current);
    return record;
  }

  async openProject(id) {
    const record = await this.storage.getProject(id);
    if (!record || !record.data) throw new Error("project_not_found");
    await this.saveNow({ silent: true }).catch(() => {});
    this.current = record;
    this.setData(clone(record.data));
    this.dirty = false;
    await this.storage.setSetting("activeProjectId", record.id);
    this.onStatus("saved", record);
    return record;
  }

  markDirty() {
    this.dirty = true;
    this.onStatus("dirty", this.current);
    this.#autosave();
  }

  async saveNow({ force = false, silent = false } = {}) {
    if (!this.current) return false;
    if (!this.dirty && !force) return true;
    if (this.saving) return false;
    this.saving = true;
    if (!silent) this.onStatus("saving", this.current);
    try {
      const now = Date.now();
      const record = {
        ...this.current,
        data: clone(this.getData()),
        updatedAt: now
      };
      const saved = await this.storage.saveProject(record);
      this.current = { ...this.current, updatedAt: saved?.updatedAt || now };
      this.dirty = false;
      this.onStatus("saved", this.current);
      return true;
    } catch (error) {
      this.onStatus("error", this.current, error);
      throw error;
    } finally {
      this.saving = false;
    }
  }

  async renameProject(name) {
    const clean = String(name || "").trim().slice(0, 120);
    if (!clean || !this.current) return false;
    this.current.name = clean;
    this.dirty = true;
    await this.saveNow({ force: true });
    return true;
  }

  async duplicateProject(id, name) {
    const source = await this.storage.getProject(id || this.current?.id);
    if (!source) throw new Error("project_not_found");
    const now = Date.now();
    const copy = {
      ...clone(source),
      id: uid("prj"),
      name: String(name || `${source.name} (copy)`).slice(0, 120),
      createdAt: now,
      updatedAt: now
    };
    await this.storage.saveProject(copy);
    return copy;
  }

  async deleteProject(id) {
    const targetId = id || this.current?.id;
    if (!targetId) return;
    await this.storage.deleteProject(targetId);
    if (this.current?.id === targetId) {
      this.current = null;
      this.dirty = false;
      const list = await this.storage.listProjects();
      if (list.length) {
        await this.openProject(list[0].id);
      } else {
        await this.createProject({
          name: this.defaultName,
          data: this.createData(),
          activate: true,
          save: true
        });
      }
    }
  }

  listProjects() {
    return this.storage.listProjects();
  }

  async importAsNewProject({ name, data }) {
    const record = await this.createProject({
      name: name || `${this.defaultName} (import)`,
      data,
      activate: true,
      save: true
    });
    return record;
  }
}
