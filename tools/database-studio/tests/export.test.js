import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSql } from "../js/parser/index.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";
import {
  buildMarkdown,
  buildMldText,
  buildProjectExport,
  parseProjectBlob,
  projectGzipBytes,
  projectJsonText,
  sanitizeFilename
} from "../js/export.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = () => readFileSync(path.join(here, "fixtures", "postgres.sql"), "utf8");

async function sampleStore() {
  const parsed = await parseSql(fixture(), { dialect: "postgres", nspParse, dbmlParse });
  const snapshot = {
    id: "p_export",
    name: "Demo export",
    dialect: "postgres",
    createdAt: 1000,
    updatedAt: 2000,
    model: parsed.model,
    sql: "SELECT 1;",
    sqlDirty: false
  };
  return { model: parsed.model, snapshotProject: () => JSON.parse(JSON.stringify(snapshot)) };
}

test("project JSON export/import round-trips model, SQL and metadata (plain + gzip)", async () => {
  const store = await sampleStore();
  const exported = buildProjectExport(store);
  assert.equal(exported.format, "usad.database.project/1");
  assert.equal(exported.project.name, "Demo export");
  assert.equal(exported.project.model.tables.length, 4);

  const jsonText = projectJsonText(store);
  const parsedJson = JSON.parse(jsonText);
  assert.equal(parsedJson.project.model.format, "usad.database.model/1");

  const fromPlain = await parseProjectBlob(new TextEncoder().encode(jsonText));
  assert.equal(fromPlain.name, "Demo export");
  assert.equal(fromPlain.dialect, "postgres");
  assert.equal(fromPlain.model.tables.length, 4);
  assert.equal(fromPlain.model.relations.length, 4);
  assert.equal(fromPlain.sql, "SELECT 1;");

  const gzBytes = await projectGzipBytes(store);
  assert.ok(gzBytes.length > 2);
  const fromGzip = await parseProjectBlob(gzBytes.buffer.slice(gzBytes.byteOffset, gzBytes.byteOffset + gzBytes.byteLength));
  assert.equal(fromGzip.model.tables.length, 4);
  assert.equal(fromGzip.name, "Demo export");
  assert.ok(gzBytes.length < jsonText.length, "gzip is smaller than plain JSON");
});

test("invalid project blobs are rejected", async () => {
  await assert.rejects(() => parseProjectBlob(new TextEncoder().encode("not json")), /invalid_project/);
  await assert.rejects(() => parseProjectBlob(new TextEncoder().encode(JSON.stringify({ project: { name: "x" } }))), /invalid_project/);
});

test("MLD text and Markdown document tables, keys and relations", async () => {
  const store = await sampleStore();
  const mld = buildMldText(store.model);
  assert.match(mld, /APP\.TENANTS/);
  assert.match(mld, /Clé primaire:/);
  assert.match(mld, /Clé étrangère: \(tenant_id, user_id\) → APP\.USERS \(tenant_id, id\)/);
  assert.match(mld, /ON DELETE CASCADE/);

  const markdown = buildMarkdown(store.model);
  assert.match(markdown, /^# Demo|^# USaD/m);
  assert.match(markdown, /## app\.tenants/);
  assert.match(markdown, /\| id \| BIGINT/);
  assert.match(markdown, /\| PK, AI \|/);
  assert.match(markdown, /## Relations/);
  assert.match(markdown, /fk_users_tenant/);
});

test("sanitizeFilename removes unsafe characters", () => {
  assert.equal(sanitizeFilename("My / Project: 01?"), "My_Project_01");
  assert.equal(sanitizeFilename(""), "usad-studio");
  assert.equal(sanitizeFilename("..\\..\\etc/passwd"), ".._.._etc_passwd");
});
