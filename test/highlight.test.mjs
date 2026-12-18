// highlight tags: cleaning, image codes, colors, export/import.
import { test } from "node:test";
import assert from "node:assert/strict";

const { cleanList, activeList, isImageCode, textOn, exportList, importList, defaultHidden, siteHidden } = await import("../src/core/highlight.js");

test("old { name, code } entries still load", () => {
  assert.deepEqual(cleanList([{ name: "Netorare", code: "N" }]), [{ name: "netorare", code: "N", color: "", enabled: true }]);
});

test("cleaning: names, duplicates, empty code, bad color, emoji", () => {
  const list = cleanList([
    { name: "  big_breasts ", code: "", color: "red" },
    { name: "Big Breasts", code: "X" },
    { name: "", code: "Z" },
    { name: "rape", code: "💔🔥", color: "#AABBCC", enabled: false },
    { name: "long", code: "x".repeat(40) },
  ]);
  assert.deepEqual(list.map((e) => e.name), ["big breasts", "rape", "long"]);
  assert.equal(list[0].code, ""); // empty: the chip shows the tag name
  assert.equal(list[0].color, "");
  assert.equal(list[1].code, "💔🔥");
  assert.equal(list[1].color, "#aabbcc");
  assert.equal(list[2].code, "x".repeat(32));
  assert.equal(cleanList([{ name: "b", code: "blackmail" }])[0].code, "blackmail");
  assert.deepEqual(activeList(list).map((e) => e.name), ["big breasts", "long"]);
});

test("image codes are kept whole and recognised", () => {
  const url = "https://example.com/icons/a-very-long-path/heart.png";
  assert.equal(cleanList([{ name: "x", code: url }])[0].code, url);
  assert.ok(isImageCode(url));
  assert.ok(isImageCode("data:image/png;base64,AAAA"));
  assert.ok(!isImageCode("javascript:alert(1)"));
  assert.ok(!isImageCode("N"));
});

test("text color picks contrast", () => {
  assert.equal(textOn("#ffff00"), "#000");
  assert.equal(textOn("#202020"), "#fff");
  assert.equal(textOn(""), "");
});

test("export and import round trip; a bare array imports too", () => {
  const list = [{ name: "netorare", code: "N", color: "#112233", enabled: false }];
  assert.deepEqual(importList(exportList("danbooru", list)), list);
  assert.deepEqual(importList(JSON.stringify(list)), list);
  assert.throws(() => importList('{"foo":1}'), /no tag list/);
});

test("defaults: netorare as its icon, on; extras go after it", async () => {
  const { defaultHighlights, shownAs, NTR_ICON, isImageCode, cleanEntry } = await import("../src/core/highlight.js");
  const list = activeList(defaultHighlights([{ name: "forced", code: "" }]));
  assert.deepEqual(list.map(shownAs), [NTR_ICON, "forced"]);
  assert.deepEqual(activeList(defaultHighlights()).map((e) => e.name), ["netorare"]);
  assert.ok(isImageCode(NTR_ICON));
  assert.equal(cleanEntry({ name: "netorare", code: NTR_ICON }).code, NTR_ICON); // not cut to MAX_CODE
});

test("hide tags: yaoi by default, a site's own list wins, export names the kind", () => {
  assert.deepEqual(cleanList(defaultHidden()).map((e) => e.name), ["yaoi"]);
  assert.deepEqual(siteHidden({}), defaultHidden());
  assert.deepEqual(siteHidden({ hiddenTags: [{ name: "x" }] }), [{ name: "x" }]);
  const text = exportList("danbooru", defaultHidden(), "hide-tags");
  assert.equal(JSON.parse(text).hqolb, "hide-tags");
  assert.deepEqual(importList(text), cleanList(defaultHidden()));
});

test("entries keep match / unless lists, cleaned; none when empty", async () => {
  const { cleanEntry } = await import("../src/core/highlight.js");
  assert.deepEqual(cleanEntry({ name: "Netorare", match: ["cuckold", "Netorare", " ", "cuckold"], unless: "vanilla, wholesome" }), {
    name: "netorare", code: "", color: "", enabled: true, match: ["cuckold"], unless: ["vanilla", "wholesome"],
  });
  assert.equal("match" in cleanEntry({ name: "x", match: [] }), false);
});
