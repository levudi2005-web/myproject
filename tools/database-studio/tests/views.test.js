import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSql } from "../js/parser/index.js";
import { buildView, formatColumnType } from "../js/notations.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = () => readFileSync(path.join(here, "fixtures", "postgres.sql"), "utf8");

async function model() {
  const parsed = await parseSql(fixture(), { dialect: "postgres", nspParse, dbmlParse });
  return parsed.model;
}

test("formatColumnType renders lengths, precision and scale", () => {
  assert.equal(formatColumnType({ type: "VARCHAR", length: 255, precision: null, scale: null }), "VARCHAR(255)");
  assert.equal(formatColumnType({ type: "DECIMAL", precision: 12, scale: 2, length: null }), "DECIMAL(12,2)");
  assert.equal(formatColumnType({ type: "INT", length: null, precision: null, scale: null }), "INT");
});

test("ERD and MPD expose physical columns with types; MLD hides types", async () => {
  const parsed = await model();
  const erd = buildView(parsed, "erd");
  assert.equal(erd.conceptual, false);
  assert.equal(erd.nodes.length, 4);
  assert.equal(erd.edges.length, 4);
  assert.equal(erd.notation, "crowfoot");
  const erdColumn = erd.nodes[0].columns[0];
  assert.ok(erdColumn.typeText.length > 0);
  assert.equal(Object.prototype.hasOwnProperty.call(erdColumn.labels, "pk"), true);

  const mpd = buildView(parsed, "mpd");
  const usersMpd = mpd.nodes.find((node) => node.name === "users");
  assert.ok(usersMpd.columns.some((column) => column.defaultValue !== null));
  assert.equal(usersMpd.indexCount, 4);

  const mld = buildView(parsed, "mld");
  assert.equal(mld.notation, "1n");
  assert.equal(mld.nodes.length, 4);
  assert.ok(mld.nodes.every((node) => node.columns.every((column) => column.typeText === "")));
  assert.equal(mld.edges[0].fromCard, "N");
  assert.equal(mld.edges[0].toCard, "1");
});

test("MCD transforms relations into associations and hides foreign keys", async () => {
  const parsed = await model();
  const mcd = buildView(parsed, "mcd");
  assert.equal(mcd.conceptual, true);
  assert.equal(mcd.notation, "conceptual");
  const entities = mcd.nodes.filter((node) => node.kind === "entity");
  const associations = mcd.nodes.filter((node) => node.kind === "association");
  assert.equal(entities.length, 3, "junction table is not an entity");
  assert.equal(associations.length, 3, "junction + 2 relation associations");
  const users = entities.find((node) => node.name === "users");
  assert.equal(users.columns.some((column) => column.name === "tenant_id"), false, "FK columns hidden in MCD");
  assert.equal(users.columns.some((column) => column.name === "manager_id"), false, "self FK hidden in MCD");
  assert.equal(users.columns.some((column) => column.name === "email"), true);
  assert.equal(users.columns.every((column) => column.typeText === ""), true, "MCD hides physical types");
  const junction = associations.find((node) => node.associationType === "junction");
  assert.equal(junction.tableId !== null, true);
  assert.equal(junction.columns.some((column) => column.name === "granted_at"), true, "junction attribute kept");
  assert.equal(mcd.edges.length, 6);
  assert.ok(mcd.edges.some((edge) => edge.card === "1,N" || edge.card === "0,N"));
  assert.ok(mcd.edges.some((edge) => edge.card === "1,1" || edge.card === "0,1"));
});

test("Chen notation uses rectangles and simplified cardinalities", async () => {
  const parsed = await model();
  const chen = buildView(parsed, "chen");
  assert.equal(chen.conceptual, true);
  const entities = chen.nodes.filter((node) => node.kind === "entity");
  assert.ok(entities.every((node) => node.shape === "rectangle"));
  const associations = chen.nodes.filter((node) => node.kind === "association");
  assert.equal(associations.length, 3);
  assert.ok(associations.every((node) => node.shape === "diamond"));
  assert.ok(chen.edges.some((edge) => edge.card === "N"));
  assert.ok(chen.edges.some((edge) => edge.card === "1"));
});
