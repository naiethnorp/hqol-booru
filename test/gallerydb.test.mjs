// GalleryDB against fake-indexeddb with a fake clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";

globalThis.IDBKeyRange = IDBKeyRange;
const { GalleryDB, REFRESH_AFTER, GONE_TTL } = await import("../src/core/gallerydb.js");

const DAY = 24 * 3600 * 1000;
const make = (site = "t", idb = new IDBFactory()) => {
  const clock = { t: 1e12 };
  const db = new GalleryDB(site, { idb, now: () => clock.t });
  return { db, clock, idb };
};
const info = (n) => ({ tags: [{ ns: "tag", name: `t${n}` }], pages: n, language: "en" });

test("gallerydb: put, flush, reload in a new instance", async () => {
  const { db, idb } = make();
  db.put("1", info(1));
  db.put(2, info(2));
  assert.deepEqual(db.peek("1").info, info(1), "memory read before flush");
  await db.flush();
  const fresh = new GalleryDB("t", { idb });
  await fresh.load(["1", "2", "3"]);
  assert.equal(fresh.peek("1").info.pages, 1);
  assert.equal(fresh.peek("2").info.pages, 2);
  assert.equal(fresh.peek("3"), undefined);
});

test("gallerydb: sites don't see each other", async () => {
  const idb = new IDBFactory();
  const a = new GalleryDB("a", { idb });
  a.put("1", info(1));
  await a.flush();
  const b = new GalleryDB("b", { idb });
  await b.load(["1"]);
  assert.equal(b.peek("1"), undefined);
  await b.clear();
  const a2 = new GalleryDB("a", { idb });
  await a2.load(["1"]);
  assert.ok(a2.peek("1"), "clearing b keeps a");
});

test("gallerydb: stale after REFRESH_AFTER, gone expires after GONE_TTL", async () => {
  const { db, clock } = make();
  db.put("1", info(1));
  db.putGone("2");
  assert.equal(db.peek("1").stale, false);
  assert.equal(db.peek("2").gone, true);
  clock.t += GONE_TTL + 1;
  assert.equal(db.peek("2"), undefined);
  clock.t += REFRESH_AFTER;
  assert.equal(db.peek("1").stale, true);
});

test("gallerydb: prune by last seen; seeing an entry again keeps it", async () => {
  const { db, clock, idb } = make();
  for (let i = 0; i < 5; i++) db.put(String(i), info(i));
  await db.flush();
  clock.t += 20 * DAY;
  await db.load(["0", "1"]); // seen again: expiry restarts
  await db.flush();
  clock.t += 15 * DAY; // 35 days since put, 15 since seen
  const removed = await db.prune({ days: 30, max: 1000, force: true });
  assert.equal(removed, 3);
  const fresh = new GalleryDB("t", { idb });
  await fresh.load(["0", "1", "2", "3", "4"]);
  assert.deepEqual(["0", "1", "2", "3", "4"].filter((id) => fresh.peek(id)), ["0", "1"]);
});

test("gallerydb: prune to max drops the least recently seen", async () => {
  const { db, clock } = make();
  for (let i = 0; i < 10; i++) {
    db.put(String(i), info(i));
    clock.t += 1000;
  }
  await db.flush();
  await db.prune({ days: 30, max: 4, force: true });
  const { count } = await db.stats();
  assert.equal(count, 4);
  const fresh = new GalleryDB("t", { backend: db.backend });
  await fresh.load(["5", "6", "9"]);
  assert.equal(fresh.peek("5"), undefined);
  assert.ok(fresh.peek("6") && fresh.peek("9"));
});

test("gallerydb: stats count and size", async () => {
  const { db } = make();
  for (let i = 0; i < 3; i++) db.put(String(i), info(i));
  const s = await db.stats();
  assert.equal(s.count, 3);
  assert.ok(s.bytes > 100);
});
