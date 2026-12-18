// Seen posts store, against fake-indexeddb. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";

globalThis.IDBKeyRange = IDBKeyRange;
const { SeenDB } = await import("../src/core/seendb.js");

test("seendb: a visit counts again only after the gap; a new instance loads it; sites are separate", async () => {
  const idb = new IDBFactory();
  const clock = { t: 1000 };
  const a = new SeenDB("danbooru", { idb, now: () => clock.t, broadcast: false });
  assert.equal((await a.visit("5", 100)).n, 1);
  clock.t += 50;
  assert.equal((await a.visit("5", 100)).n, 1, "within the gap");
  clock.t += 200;
  assert.equal((await a.visit("5", 100)).n, 2);
  await new SeenDB("gelbooru", { idb, broadcast: false }).visit("5");
  const b = new SeenDB("danbooru", { idb, broadcast: false });
  await b.load();
  assert.equal(b.get("5").n, 2);
  assert.equal(b.get("6"), null);
});

test("seendb: keeps the newest beyond the cap; clear forgets one site", async () => {
  const idb = new IDBFactory();
  let t = 0;
  const a = new SeenDB("s", { idb, now: () => ++t, broadcast: false });
  for (const id of ["1", "2", "3"]) await a.set(id, 1);
  await new SeenDB("other", { idb, broadcast: false }).set("1", 4);
  const b = new SeenDB("s", { idb, max: 2, broadcast: false });
  await b.load();
  assert.deepEqual([...b.map.keys()].sort(), ["2", "3"]);
  await b.clear();
  const c = new SeenDB("s", { idb, broadcast: false });
  await c.load();
  assert.equal(c.map.size, 0);
  const o = new SeenDB("other", { idb, broadcast: false });
  await o.load();
  assert.equal(o.get("1").n, 4);
});

test("seendb: another tab hears a change and a clear", async () => {
  const idb = new IDBFactory();
  const a = new SeenDB("x", { idb });
  const b = new SeenDB("x", { idb });
  await Promise.all([a.load(), b.load()]);
  const seen = [];
  b.on("change", (c) => seen.push(c));
  const next = () => new Promise((r) => b.on("change", r));
  let got = next();
  await a.set("7", 3);
  await got;
  assert.equal(b.get("7").n, 3, "taken into memory");
  got = next();
  await a.clear();
  await got;
  assert.equal(b.get("7"), null);
  assert.deepEqual(seen, [{ id: "7" }, { all: true }]);
  [a, b].forEach((d) => d.close());
});
