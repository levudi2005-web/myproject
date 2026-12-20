import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { ProjectStorage } from "../js/storage.js";
import { createModel } from "../js/model.js";

function record(id, name) {
  return {
    id,
    name,
    dialect: "postgres",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    model: createModel({ meta: { name } }),
    sql: "",
    sqlDirty: false
  };
}

test("ProjectStorage uses Dexie/IndexedDB and supports CRUD + settings", async () => {
  const storage = new ProjectStorage();
  await storage.init();
  assert.equal(storage.backend, "dexie");
  assert.equal(storage.info().indexPath, true);

  await storage.saveProject(record("p1", "First"));
  await storage.saveProject(record("p2", "Second"));
  const list = await storage.listProjects();
  assert.equal(list.length, 2);
  assert.equal(list.some((item) => item.name === "First"), true);
  const loaded = await storage.getProject("p1");
  assert.equal(loaded.name, "First");
  assert.equal(loaded.model.format, "usad.database.model/1");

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
  assert.equal(await storage.getSetting("lastProjectId"), null);
});
