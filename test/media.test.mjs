import { test } from "node:test";
import assert from "node:assert/strict";

const { resClass, fmtDuration, fmtSize, extOf, mediaOf, normRating } = await import("../src/core/media.js");
const { cleanNames, captionLines } = await import("../src/core/caption.js");

test("resolution class by the shorter side, either orientation", () => {
  assert.deepEqual(
    [[320, 240], [640, 480], [1280, 720], [1920, 1080], [1080, 1920], [2560, 1440], [3840, 2160], [7680, 4320], [0, 0]].map(([w, h]) => resClass(w, h)),
    ["LD", "SD", "HD", "FHD", "FHD", "2K", "4K", "8K", null],
  );
});

test("duration, size, extension, media type, rating", () => {
  assert.deepEqual([fmtDuration(7.4), fmtDuration(65), fmtDuration(3725), fmtDuration(null)], ["0:07", "1:05", "1:02:05", null]);
  assert.deepEqual([fmtSize(1413816), fmtSize(820 * 1024), fmtSize(25 * 1024 * 1024), fmtSize(0)], ["1.3 MB", "820 KB", "25 MB", null]);
  assert.equal(extOf("https://x/images/a/b.MP4?123"), "mp4");
  assert.equal(extOf("noext"), null);
  assert.deepEqual([mediaOf("webm"), mediaOf("gif"), mediaOf("zip"), mediaOf("png", { animated: true }), mediaOf("jpg")], ["video", "animated", "animated", "animated", "image"]);
  assert.deepEqual(["general", "safe", "sensitive", "s", "questionable", "Explicit", "e", "", "x"].map(normRating), ["g", "g", "s", "s", "q", "e", "e", null, null]);
});

test("caption names: qualifiers, aliases, drop list, collapse, duplicates", () => {
  assert.deepEqual(cleanNames(["foo (artist)", "bar"], "artist"), ["foo", "bar"]);
  assert.deepEqual(cleanNames(["toga himiko (cosplay)", "toga himiko"], "character"), ["toga himiko"]);
  assert.deepEqual(cleanNames(["persona 5 (series)", "nintendo"], "copyright", { drop: ["nintendo"] }), ["persona 5"]);
  assert.deepEqual(cleanNames(["fate/grand order", "disney"], "copyright", { alias: { "fate/grand order": "fate", disney: "" } }), ["fate"]);
  assert.deepEqual(cleanNames(["pokemon sv", "pokemon (game)", "dragon ball z"], "copyright", { collapse: ["pokemon", "dragon ball"] }), ["pokemon", "dragon ball"]);
});

test("caption lines are cut with … past the limit; no tags, no lines", () => {
  const tags = ["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd", "eeeeeeeeee"].map((name) => ({ ns: "character", name }));
  const [line] = captionLines({ tags }, { max: 30 });
  assert.equal(line.text, "aaaaaaaaaa, bbbbbbbbbb, …");
  assert.equal(line.names.length, 5);
  assert.deepEqual(captionLines({ tags: null }), []);
});

test("caption rules: text form both ways", async () => {
  const { parseRules, rulesText } = await import("../src/core/caption.js");
  const r = parseRules("# copyright\nfate/grand_order = fate\nNintendo =\npokemon*\n\nbad line");
  assert.deepEqual(r, { alias: { "fate/grand order": "fate" }, drop: ["nintendo"], collapse: ["pokemon"] });
  assert.equal(parseRules("fate/grand order = FGO").alias["fate/grand order"], "FGO");
  assert.deepEqual(parseRules(rulesText(r)), r);
  assert.equal(rulesText(null), "");
});
