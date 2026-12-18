// Reading progress store, against fake-indexeddb. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";

globalThis.IDBKeyRange = IDBKeyRange;
const { ReadDB, progressLabel } = await import("../src/core/readdb.js");

test("readdb: set, then a new instance loads it; sites are separate", async () => {
  const idb = new IDBFactory();
  await new ReadDB("danbooru", { idb, broadcast: false }).set("5", 12, 42);
  await new ReadDB("gelbooru", { idb, broadcast: false }).set("5", 3, 10);
  const db = new ReadDB("danbooru", { idb, broadcast: false });
  await db.load();
  assert.equal(db.get("5").page, 12);
  assert.equal(db.get("5").pages, 42);
  assert.equal(db.get("6"), null);
});

test("readdb: keeps the newest beyond the cap; clear forgets one site", async () => {
  const idb = new IDBFactory();
  let t = 0;
  const a = new ReadDB("s", { idb, now: () => ++t, broadcast: false });
  for (const id of ["1", "2", "3"]) await a.set(id, 2, 9);
  await new ReadDB("other", { idb, broadcast: false }).set("1", 4, 9);
  const b = new ReadDB("s", { idb, max: 2, broadcast: false });
  await b.load();
  assert.deepEqual([...b.map.keys()].sort(), ["2", "3"]);
  await b.clear();
  const c = new ReadDB("s", { idb, broadcast: false });
  await c.load();
  assert.equal(c.map.size, 0);
  const o = new ReadDB("other", { idb, broadcast: false });
  await o.load();
  assert.equal(o.get("1").page, 4);
});

test("progress label", () => {
  assert.equal(progressLabel(null, 10), null);
  assert.deepEqual(progressLabel({ page: 3, pages: 10 }, 10), { text: "3/10", done: false });
  assert.deepEqual(progressLabel({ page: 10, pages: 10 }, null), { text: "✓ 10p", done: true });
});

test("readdb: another tab hears a change and a clear", async () => {
  const idb = new IDBFactory();
  const a = new ReadDB("x", { idb });
  const b = new ReadDB("x", { idb });
  const other = new ReadDB("y", { idb });
  await Promise.all([a.load(), b.load(), other.load()]);
  const seen = [];
  b.on("change", (c) => seen.push(c));
  other.on("change", (c) => seen.push({ wrongSite: c }));
  const next = () => new Promise((r) => b.on("change", r));
  let got = next();
  await a.set("7", 12, 42);
  await got;
  assert.equal(b.get("7").page, 12, "taken into memory");
  got = next();
  await a.clear();
  await got;
  assert.equal(b.get("7"), null);
  assert.deepEqual(seen, [{ id: "7" }, { all: true }]);
  [a, b, other].forEach((d) => d.close());
});
