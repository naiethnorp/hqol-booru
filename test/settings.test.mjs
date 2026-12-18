// settings: stored values over defaults, retired settings dropped.
import { test } from "node:test";
import assert from "node:assert/strict";

const { fromStored, DEFAULTS } = await import("../src/core/settings.js");

test("retired settings are dropped, current ones kept", () => {
  const s = fromStored({ cacheDays: 7, autoRemove: true, galleryDays: 10, keys: { load: "n", remove: "r" }, sites: { danbooru: { languages: ["en"] } } });
  assert.equal("cacheDays" in s, false);
  assert.equal("autoRemove" in s, false);
  assert.equal("remove" in s.keys, false);
  assert.equal(s.galleryDays, 10);
  assert.equal(s.keys.load, "n");
  assert.equal(s.keys.view, DEFAULTS.keys.view);
  assert.deepEqual(s.sites.danbooru.languages, ["en"]);
});

test("nothing stored gives the defaults", () => {
  assert.deepEqual(fromStored(undefined), DEFAULTS);
});

test("card size, defaults, mode values", async () => {
  const { cardSizeNow, NARROW_PX } = await import("../src/core/settings.js");
  assert.equal(fromStored({}).cardSize, "auto");
  assert.equal(fromStored({}).version, 1);
  assert.equal(fromStored({}).lightboxPreload, 2);
  assert.equal(fromStored({}).lightbox, true);
  assert.equal(fromStored({}).infiniteScroll, false);
  assert.equal(cardSizeNow("auto", 390), "s");
  assert.equal(cardSizeNow("auto", NARROW_PX), "m");
  assert.equal(cardSizeNow("l", 390), "l");
  assert.equal(fromStored({ mode: "only" }).mode, "only");
  assert.equal(fromStored({ mode: "bogus", hideMode: "x" }).mode, "all");
  assert.equal(fromStored({ hideMode: "x" }).hideMode, "blur");
  assert.equal(fromStored({ hideMode: "remove" }).hideMode, "remove");
});
