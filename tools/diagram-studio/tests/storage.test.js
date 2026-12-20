import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { ProjectStorage } from "../../_shared/js/storage.js";
import { buildTemplate } from "../js/templates.js";

function record(id, name, lang = "vi") {
  return {
    id,
    name,
    studio: "diagram",
    format: "usad.diagram/v1",
    createdAt: 1000,
    updatedAt: 2000,
    model: buildTemplate("flowchart", lang),
    language: lang
  };
}

test("ProjectStorage persists diagram projects with Dexie/IndexedDB", async () => {
  const storage = new ProjectStorage({ dbName: "usad_diagram_test", fallbackKey: "usad_diagram_test_fallback" });
  await storage.init();
  assert.equal(storage.backend, "dexie");
  assert.equal(storage.info().indexedDB, true);

  const first = await storage.saveProject(record("p1", "First"));
  assert.equal(first.id, "p1");
  await storage.saveProject(record("p2", "Second", "en"));
  const list = await storage.listProjects();
  assert.equal(list.length, 2);
  const loaded = await storage.getProject("p1");
  assert.equal(loaded.name, "First");
  assert.equal(loaded.studio, "diagram");
  assert.equal(loaded.model.format, "usad.diagram/v1");
  assert.equal(loaded.model.nodes.length > 0, true);

  await storage.saveProject({ ...loaded, name: "First renamed" });
  assert.equal((await storage.getProject("p1")).name, "First renamed");

  await storage.setSetting("lastProjectId", "p1");
  assert.equal(await storage.getSetting("lastProjectId"), "p1");
  assert.equal(await storage.getSetting("missing", "fallback"), "fallback");

  await storage.deleteProject("p1");
  assert.equal((await storage.listProjects()).length, 1);
  assert.equal(await storage.getProject("p1"), null);

  await storage.deleteAllProjects();
  assert.equal((await storage.listProjects()).length, 0);
});

test("ProjectStorage falls back to localStorage when IndexedDB is unavailable", async () => {
  const savedIndexedDB = globalThis.indexedDB;
  const savedWindow = globalThis.window;
  const store = new Map();
  const localStorageMock = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key)
  };
  globalThis.window = { localStorage: localStorageMock };
  globalThis.indexedDB = undefined;
  try {
    const storage = new ProjectStorage({ dbName: "usad_diagram_fallback", fallbackKey: "usad_diagram_fallback_data" });
    await storage.init();
    assert.equal(storage.backend, "localStorage");
    assert.equal(storage.info().indexedDB, false);
    assert.equal(typeof storage.info().fallbackReason, "string");

    await storage.saveProject(record("p1", "Fallback project"));
    await storage.setSetting("lastProjectId", "p1");
    assert.equal((await storage.listProjects()).length, 1);
    assert.equal((await storage.getProject("p1")).name, "Fallback project");
    assert.equal(await storage.getSetting("lastProjectId"), "p1");
    assert.equal(store.has("usad_diagram_fallback_data"), true);

    // A second instance reads the same localStorage payload.
    const second = new ProjectStorage({ dbName: "usad_diagram_fallback", fallbackKey: "usad_diagram_fallback_data" });
    await second.init();
    assert.equal(second.backend, "localStorage");
    assert.equal((await second.listProjects()).length, 1);
    assert.equal((await second.getProject("p1")).model.format, "usad.diagram/v1");
  } finally {
    globalThis.indexedDB = savedIndexedDB;
    globalThis.window = savedWindow;
  }
});
