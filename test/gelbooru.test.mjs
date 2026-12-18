// Gelbooru-style boards (gelbooru.com, rule34.xxx, xbooru) against saved fixtures (anonymous).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DOMParser } from "linkedom";

globalThis.DOMParser = DOMParser;

const read = (p) => readFileSync(new URL(`./fixtures/${p}`, import.meta.url), "utf8");
const doc = (p) => new DOMParser().parseFromString(read(p), "text/html");
const json = (p) => JSON.parse(read(p));

const g = await import("../src/sites/gelbase.js");
const { captionLines } = await import("../src/core/caption.js");
const sites = Object.fromEntries((await import("../src/sites/index.js")).sites.map((s) => [s.id, s]));

test("thumbnail titles: tags, score, rating; HTML entities decoded", () => {
  const t = g.parseThumbTitle("1boy tolkien&#039;s_legendarium video  score:12 rating:explicit");
  assert.deepEqual(t, { names: ["1boy", "tolkien's_legendarium", "video"], score: 12, rating: "e" });
  assert.equal(g.parseThumbTitle("a score:0 rating:Safe").rating, "g");
  assert.equal(g.parseThumbTitle("a rating:sensitive").rating, "s");
});

for (const site of ["rule34", "xbooru", "gelbooru"]) {
  test(`${site}: list HTML -> 42 items with tags, score, rating; video thumbs marked`, () => {
    const d = doc(`${site}/list.html`);
    const { items, last } = g.parseListHtml(d, { base: `https://${site === "rule34" ? "rule34.xxx" : site + ".com"}/` });
    assert.equal(items.length, 42);
    const it = items[0];
    assert.match(it.id, /^\d+$/);
    assert.equal(it.url, `/index.php?page=post&s=view&id=${it.id}`);
    assert.ok(it.tags.length > 0 && it.tags.every((t) => t.ns === "tag"), "untyped without the cache");
    assert.ok(it.rating);
    assert.equal(typeof it.score, "number");
    assert.match(it.thumb, /^https:\/\//);
    assert.equal(it.width, null, "no size in the list");
    assert.ok(last > 1);
    assert.equal(sites[site].needsInfo(it), true);
  });

  test(`${site}: post page -> typed tags, size, file, rating`, () => {
    const { info, types } = g.parsePostPage(doc(`${site}/post.html`), { base: "https://example.com/" });
    assert.ok(info.tags.length > 3);
    assert.ok(info.tags.some((t) => t.ns === "general"));
    assert.ok(info.tags.some((t) => t.ns === "copyright" || t.ns === "character"));
    assert.ok(info.width > 0 && info.height > 0);
    assert.match(info.file, /^https:\/\/[^/]+\/[^/]/, "no double slash after the host");
    assert.ok(["jpg", "jpeg", "png", "gif"].includes(info.ext), info.ext);
    assert.equal(info.media, info.ext === "gif" ? "animated" : "image");
    assert.ok(info.rating);
    assert.equal(typeof info.score, "number");
    assert.equal(types.length, info.tags.length);
    assert.equal(sites[site].needsInfo({ ...info, id: "1" }), false);
  });
}

test("rule34: video post page and video thumbnails", () => {
  const { info } = g.parsePostPage(doc("rule34/post-video.html"), { base: "https://rule34.xxx/" });
  assert.equal(info.media, "video");
  assert.equal(info.ext, "mp4");
  const vids = g.parseListHtml(doc("rule34/list.html")).items.filter((i) => i.media === "video");
  assert.ok(vids.length > 0);
});

test("gelbooru: video thumbnails (img.webm) and video post page", () => {
  const { items } = g.parseListHtml(doc("gelbooru/list-video.html"));
  assert.ok(items.filter((i) => i.media === "video").length >= 40);
  const { info } = g.parsePostPage(doc("gelbooru/post-video.html"), { base: "https://gelbooru.com/" });
  assert.equal(info.media, "video");
  assert.ok(["mp4", "webm"].includes(info.ext));
});

test("rule34 post page: artist, character, copyright captions", () => {
  const { info } = g.parsePostPage(doc("rule34/post.html"));
  const lines = captionLines(info);
  assert.deepEqual(lines.map((l) => l.ns), ["copyright", "character", "artist"]);
  assert.equal(lines.find((l) => l.ns === "artist").text, "aiwaifuhub");
  assert.match(lines.find((l) => l.ns === "character").text, /^fubuki\b/);
  assert.equal(info.date, "2026-12-18T09:59:31");
});

test("xbooru DAPI: posts with file info; tag types from the cache", () => {
  const posts = g.dapiPosts(json("xbooru/dapi-posts.json"));
  assert.equal(posts.length, 42);
  const types = { breasts: ["general", "breasts"], "big hero 6": ["copyright", "big hero 6"] };
  const it = g.parseDapiPost(posts[0], { types });
  assert.equal(it.id, "1303641");
  assert.equal(it.ext, "jpeg");
  assert.equal(it.media, "image");
  assert.deepEqual([it.width, it.height], [850, 1275]);
  assert.equal(it.rating, "e");
  assert.equal(it.tags.find((t) => t.name === "breasts").ns, "general");
  assert.equal(it.tags.find((t) => t.name === "big hero 6").ns, "copyright");
  assert.equal(g.allTyped(it), false, "other tags still untyped");
  const v = g.parseDapiPost(g.dapiPosts(json("xbooru/dapi-video.json"))[0]);
  assert.equal(v.media, "video");
});

test("rule34 DAPI without a key: an error, not an empty page", () => {
  assert.throws(() => g.dapiPosts(json("rule34/dapi-noauth.json")), /Missing authentication/);
  assert.deepEqual(g.dapiPosts({ "@attributes": { count: 0 } }), []);
  assert.equal(g.dapiPosts({ post: [{ id: 1 }] }).length, 1);
});

test("sidebar types and routes", () => {
  const t = g.sidebarTypes(doc("rule34/list.html"));
  assert.ok(t.length > 20);
  assert.ok(t.some(([, [ns]]) => ns === "copyright"));
  const r = (u) => sites.rule34.route(new URL(u));
  assert.equal(r("https://rule34.xxx/index.php?page=post&s=list&tags=all").type, "list");
  assert.equal(r("https://rule34.xxx/index.php?page=post&s=list&tags=all&pid=84").areas[0].page, 3);
  assert.deepEqual(r("https://rule34.xxx/index.php?page=post&s=view&id=5"), { type: "post", galleryId: "5", areas: [] });
  assert.equal(r("https://rule34.xxx/index.php?page=favorites&s=view&id=1").type, "favorites");
  assert.equal(r("https://rule34.xxx/index.php?page=forum").type, "other");
  assert.equal(sites.rule34.pageHref(new URL("https://rule34.xxx/index.php?page=post&s=list&tags=cat&pid=0"), 3), "/index.php?page=post&s=list&tags=cat&pid=84");
  assert.equal(sites.xbooru.capabilities.apiKey, false);
  assert.equal(sites.gelbooru.capabilities.apiKey, true);
});
