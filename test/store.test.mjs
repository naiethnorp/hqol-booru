import { test } from "node:test";
import assert from "node:assert/strict";

const { FilterState, AreaStore } = await import("../src/core/store.js");
const tag = (ns, name) => ({ ns, name });

test("classify is cached until the filter or the item's tags/language change", () => {
  const f = new FilterState({ mode: "only" });
  const it = { id: "1", tags: [tag("general", "glasses")], language: "en" };
  const a = f.classify(it);
  assert.equal(f.classify(it), a, "same result object while nothing changed");
  assert.equal(a.visible, false);

  f.toggleTag("glasses");
  const b = f.classify(it);
  assert.notEqual(b, a);
  assert.equal(b.visible, true);

  it.tags = [tag("general", "stockings")];
  assert.equal(f.classify(it).visible, false, "new tags array -> recomputed");

  // Code that edits the sets directly and then emits "change" also invalidates.
  f.languages.add("ja");
  f.emit("change", { what: "languages" });
  it.tags = [tag("general", "glasses")];
  assert.equal(f.classify(it).visible, false, "language filtered out");
  it.language = "ja";
  assert.equal(f.classify(it).visible, true, "language change -> recomputed");
});

test("tag and language counts are cached until the store changes", () => {
  const s = new AreaStore();
  s.add([{ id: "1", tags: [tag("tag", "x")], language: "en" }]);
  const a = s.tagCounts();
  assert.equal(s.tagCounts(), a);
  assert.equal(a.get("tag:x")?.count ?? [...a.values()][0].count, 1);

  s.add([{ id: "2", tags: [tag("tag", "x")], language: "ja" }]);
  const b = s.tagCounts();
  assert.notEqual(b, a);
  assert.equal([...b.values()][0].count, 2);
  assert.equal(s.languageCounts().get("ja"), 1);

  s.update("2", { tags: [] });
  assert.equal([...s.tagCounts().values()][0].count, 1);
  s.update("1", { tags: [], language: null });
  assert.equal(s.tagCounts().size, 0);
  assert.equal(s.languageCounts().get("en"), undefined);
});

test("hide tags: blocked lists the ticked ones present, as their entries", () => {
  const yaoi = { name: "yaoi", code: "Y", color: "", enabled: true };
  const f = new FilterState({ hiddenTags: [yaoi], hidden: ["yaoi"] });
  const it = { id: "1", tags: [tag("tag", "yaoi"), tag("general", "glasses")], language: "en" };
  assert.deepEqual(f.classify(it).blocked, [yaoi]);
  assert.equal(f.classify(it).visible, true, "blur: still shown");
  assert.deepEqual(f.classify({ id: "2", tags: [tag("general", "glasses")] }).blocked, []);
  assert.deepEqual(f.classify({ id: "3", tags: null }).blocked, [], "tags not loaded yet");
  f.toggleHidden("yaoi", false);
  assert.deepEqual(f.classify(it).blocked, [], "unticked");
  f.toggleHidden("glasses", true);
  assert.deepEqual(f.classify(it).blocked, [{ name: "glasses", code: "", color: "" }], "a picked tag gets a plain entry");
});

test("modes: all / only, old names read as all; hide mode removes", () => {
  assert.equal(new FilterState({ mode: "highlight" }).mode, "all");
  assert.equal(new FilterState({ mode: "hide" }).mode, "all");
  const f = new FilterState({ mode: "only", marked: ["glasses"], hidden: ["yaoi"] });
  const plain = { id: "1", tags: [tag("general", "stockings")] };
  const marked = { id: "2", tags: [tag("general", "glasses")] };
  const both = { id: "3", tags: [tag("general", "glasses"), tag("tag", "yaoi")] };
  assert.deepEqual([plain, marked, both].map((i) => f.classify(i).visible), [false, true, true]);
  assert.equal(f.classify(both).highlighted, true, "highlighted and blurred at once");
  f.setMode("all");
  assert.deepEqual([plain, marked, both].map((i) => f.classify(i).visible), [true, true, true]);
  f.setHideMode("remove");
  assert.deepEqual([plain, marked, both].map((i) => f.classify(i).visible), [true, true, false], "hidden wins");
  f.setHideMode("bogus");
  assert.equal(f.hideMode, "blur");
});

test("a tag is highlighted or hidden, never both", () => {
  const f = new FilterState({ marked: ["a", "b"], hidden: ["b"] });
  assert.deepEqual([...f.marked], ["a"], "hidden wins when both are given");
  f.toggleHidden("a", true);
  assert.deepEqual([[...f.marked], [...f.hidden].sort()], [[], ["a", "b"]]);
  f.setTags(["a", "b"], true);
  assert.deepEqual([[...f.marked], [...f.hidden]], [["a", "b"], []]);
  assert.deepEqual(f.toJSON().hidden, []);
});

test("authors: a list entry matches the artist tag; picked authors by their tag", async () => {
  const { authorKey, isAuthorKey } = await import("../src/core/model.js");
  const foo = { name: "foo", code: "", color: "", enabled: true };
  const bar = { name: "bar", code: "B", color: "", enabled: true };
  const f = new FilterState({ highlightAuthors: [foo], hiddenAuthors: [bar], marked: [authorKey("foo")], hidden: [authorKey("bar")] });
  const byArtist = { id: "1", tags: [tag("artist", "foo"), tag("general", "glasses")] };
  const c = f.classify(byArtist);
  assert.equal(c.highlighted, true);
  assert.deepEqual(c.highlights, [foo]);
  assert.deepEqual(c.markedHighlights, [foo]);
  assert.deepEqual(c.picked, [], "shown as its list chip, not again by name");
  assert.equal(f.classify({ id: "4", tags: [tag("general", "foo")] }).highlighted, false, "a general tag of that name isn't an author");
  assert.equal(f.classify({ id: "5", tags: [tag("character", "foo")] }).highlighted, false, "nor a character");
  assert.deepEqual(f.classify({ id: "6", tags: [tag("artist", "bar")] }).blocked, [bar]);
  f.toggleTag("artist:baz", true);
  assert.equal(f.classify({ id: "7", tags: [tag("artist", "baz")] }).highlighted, true);
  assert.deepEqual(["author:foo", "artist:x", "character:x", "tag", "general:x"].map(isAuthorKey), [true, true, false, false, false]);
});

test("tag groups: match tags count as the entry, unless tags cancel it", () => {
  const ntr = { name: "netorare", code: "N", color: "", enabled: true, match: ["cuckold"], unless: ["vanilla"] };
  const evil = { name: "evil", code: "E", color: "", enabled: true, match: ["rape", "blackmail"] };
  const f = new FilterState({ mode: "only", highlightTags: [ntr], hiddenTags: [evil], marked: ["netorare"], hidden: ["evil"] });
  const byName = f.classify({ id: "1", tags: [tag("general", "netorare")] });
  const byMatch = f.classify({ id: "2", tags: [tag("tag", "cuckold")] });
  const cancelled = f.classify({ id: "3", tags: [tag("general", "netorare"), tag("general", "vanilla")] });
  assert.deepEqual([byName.highlighted, byMatch.highlighted, cancelled.highlighted], [true, true, false]);
  assert.deepEqual(byMatch.highlights, [ntr]);
  assert.deepEqual(byMatch.picked, [], "shown as the entry's chip");
  assert.deepEqual(cancelled.highlights, []);
  assert.equal(cancelled.visible, false, "only mode: not highlighted");
  const hidden = f.classify({ id: "4", tags: [tag("general", "blackmail")] });
  assert.deepEqual(hidden.blocked, [evil]);
  f.toggleHidden("evil", false);
  assert.deepEqual(f.classify({ id: "5", tags: [tag("general", "blackmail")] }).blocked, []);
});
