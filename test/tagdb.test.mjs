// TagDB against fake-indexeddb, with a fake Cache for the old localStorage dictionary.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";

globalThis.IDBKeyRange = IDBKeyRange;
const { TagDB, UNKNOWN_TTL } = await import("../src/core/tagdb.js");

const fakeCache = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { get: (k) => m.get(k), set: (k, v) => m.set(k, v), delete: (k) => m.delete(k), m };
};

test("tagdb: put, then a new instance loads it; sites are separate", async () => {
  const idb = new IDBFactory();
  const a = new TagDB("danbooru", { idb });
  await a.put([["1", ["tag", "glasses"]], ["2", ["artist", "x"]]]);
  await new TagDB("other", { idb }).put([["1", ["tag", "elsewhere"]]]);
  const dict = await new TagDB("danbooru", { idb }).load();
  assert.deepEqual(dict, { 1: ["tag", "glasses"], 2: ["artist", "x"] });
});

test("tagdb: moves the old localStorage dictionary over once", async () => {
  const idb = new IDBFactory();
  const cache = fakeCache({ tags: { 5: ["tag", "old"] } });
  const dict = await new TagDB("danbooru", { idb, cache }).load();
  assert.deepEqual(dict, { 5: ["tag", "old"] });
  assert.equal(cache.m.has("tags"), false, "old key removed");
  assert.deepEqual(await new TagDB("danbooru", { idb }).load(), { 5: ["tag", "old"] });
});

test("tagdb: unknown ids are asked for again after UNKNOWN_TTL, names never expire", async () => {
  const idb = new IDBFactory();
  const clock = { t: 1e12 };
  await new TagDB("danbooru", { idb, now: () => clock.t }).put([["7", ["tag", "#7"]], ["8", ["tag", "kept"]]]);
  clock.t += UNKNOWN_TTL + 1;
  const dict = await new TagDB("danbooru", { idb, now: () => clock.t }).load();
  assert.deepEqual(dict, { 8: ["tag", "kept"] });
});

test("tagdb: without IndexedDB it uses the localStorage key", async () => {
  const cache = fakeCache({ tags: { 1: ["tag", "a"] } });
  const db = new TagDB("danbooru", { idb: null, cache });
  await db.put([["2", ["tag", "b"]]]);
  assert.deepEqual(cache.m.get("tags"), { 1: ["tag", "a"], 2: ["tag", "b"] });
});
