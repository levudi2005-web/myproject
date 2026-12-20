import test from "node:test";
import assert from "node:assert/strict";
import { createModel } from "../js/model.js";

function memoryLocalStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key)
  };
}

function record(id, name) {
  return {
    id,
    name,
    dialect: "mysql",
    createdAt: 1,
    updatedAt: 2,
    model: createModel({ dialect: "mysql", meta: { name } }),
    sql: "",
    sqlDirty: false
  };
}

test("ProjectStorage falls back to localStorage when IndexedDB is unavailable", async () => {
  globalThis.window = { localStorage: memoryLocalStorage() };
  const originalIndexedDB = globalThis.indexedDB;
  globalThis.indexedDB = undefined;
  try {
    const module = await import("../js/storage.js?fallback-test");
    const storage = new module.ProjectStorage();
    await storage.init();
    assert.equal(storage.backend, "localStorage");
    assert.match(storage.info().fallbackReason, /IndexedDB/);
    await storage.saveProject(record("p1", "Local project"));
    await storage.setSetting("lastProjectId", "p1");
    const list = await storage.listProjects();
    assert.equal(list.length, 1);
    assert.equal(list[0].name, "Local project");
    assert.equal((await storage.getProject("p1")).dialect, "mysql");
    assert.equal(await storage.getSetting("lastProjectId"), "p1");

    // A fresh instance reads the persisted JSON payload.
    const second = new module.ProjectStorage();
    await second.init();
    assert.equal((await second.listProjects()).length, 1);
    await second.deleteProject("p1");
    assert.equal((await second.listProjects()).length, 0);
    await second.deleteAllProjects();
  } finally {
    globalThis.indexedDB = originalIndexedDB;
    delete globalThis.window;
  }
});

test("ProjectStorage degrades to memory when localStorage is blocked", async () => {
  globalThis.window = {
    localStorage: {
      getItem: () => null,
      setItem: () => {
        throw new Error("storage blocked");
      },
      removeItem: () => {}
    }
  };
  const originalIndexedDB = globalThis.indexedDB;
  globalThis.indexedDB = undefined;
  try {
    const module = await import("../js/storage.js?memory-test");
    const storage = new module.ProjectStorage();
    await storage.init();
    assert.ok(["localStorage", "memory"].includes(storage.backend));
    await storage.saveProject(record("p1", "Memory project"));
    assert.equal((await storage.listProjects()).length, 1);
    if (storage.backend === "localStorage") {
      // persistFailure flips backend to memory on first failed write
      assert.equal(storage.backend, "memory");
    }
  } finally {
    globalThis.indexedDB = originalIndexedDB;
    delete globalThis.window;
  }
});
