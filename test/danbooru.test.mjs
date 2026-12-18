// danbooru adapter against saved fixtures (anonymous). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DOMParser } from "linkedom";

globalThis.DOMParser = DOMParser;

const read = (p) => readFileSync(new URL(`./fixtures/${p}`, import.meta.url), "utf8");
const doc = (p) => new DOMParser().parseFromString(read(p), "text/html");
const json = (p) => JSON.parse(read(p));

const db = await import("../src/sites/danbooru.js");
const site = db.default;
const { captionLines } = await import("../src/core/caption.js");

test("danbooru: posts.json -> items with typed tags, file info and rating", () => {
  const items = db.parsePosts(json("danbooru/posts.json"));
  assert.equal(items.length, 20);
  const it = items[0];
  assert.equal(it.id, "12790127");
  assert.equal(it.url, "/posts/12790127");
  assert.equal(it.rating, "g");
  assert.equal(it.ext, "jpg");
  assert.equal(it.media, "image");
  assert.ok(it.width > 0 && it.height > 0);
  assert.match(it.thumb, /\/360x360\//);
  assert.match(it.srcset, /180x180\/\S+ \d+w, .*360x360/);
  assert.deepEqual(
    it.tags.filter((t) => t.ns === "artist").map((t) => t.name),
    ["amano (amano miko)"],
  );
  assert.ok(it.tags.some((t) => t.ns === "copyright" && t.name === "umamusume"));
  assert.ok(it.tags.some((t) => t.ns === "general"));
  assert.equal(it.status, "ok");
});

test("danbooru: video posts get media, length and sound from tags", () => {
  const v = db.parsePosts(json("danbooru/posts-video.json"))[0];
  assert.equal(v.media, "video");
  assert.equal(v.ext, "mp4");
  assert.ok(Math.abs(v.duration - 7.37) < 0.01);
  assert.equal(v.sound, null, "no sound tag: unknown");
  assert.equal(v.rating, "e");
});

test("danbooru: one post (posts/<id>.json) parses the same way", () => {
  const p = db.parsePost(json("danbooru/post.json"));
  assert.equal(p.id, "12790114");
  assert.equal(p.media, "video");
});

test("danbooru: captions drop qualifiers", () => {
  const it = db.parsePosts(json("danbooru/posts.json"))[0];
  const lines = captionLines(it);
  assert.deepEqual(lines.map((l) => l.ns), ["copyright", "character", "artist"]);
  assert.equal(lines.find((l) => l.ns === "character").text, "t.m. opera o, trainer");
  assert.equal(lines.find((l) => l.ns === "artist").text, "amano (amano miko)", "a name qualifier stays, only (artist) goes");
});

test("danbooru: routes and last page", () => {
  const r = (url) => site.route(new URL(url));
  assert.equal(r("https://danbooru.donmai.us/").type, "list");
  assert.equal(r("https://danbooru.donmai.us/posts?tags=cat&page=3").areas[0].page, 3);
  assert.equal(r("https://danbooru.donmai.us/posts?page=b123").type, "other", "cursor pages keep the site's view");
  assert.deepEqual(r("https://danbooru.donmai.us/posts/12790114"), { type: "post", galleryId: "12790114", areas: [] });
  assert.equal(r("https://danbooru.donmai.us/wiki_pages/cat").type, "other");
  assert.equal(db.lastPageOf(doc("danbooru/list.html")), 1000, "the hidden last-page link, capped at 1000");
  assert.equal(site.pageHref(new URL("https://danbooru.donmai.us/posts?tags=cat"), 2), "/posts?tags=cat&page=2");
});

test("danbooru: id cursors for later pages, not for other orders", () => {
  const loc = (q) => new URL(`https://danbooru.donmai.us/posts${q}`);
  assert.equal(db.apiUrl(loc("?tags=cat"), 2, 20), "/posts.json?tags=cat&page=2&limit=20");
  assert.equal(db.apiUrl(loc("?tags=cat"), 2, 20, 12790100), "/posts.json?tags=cat&page=b12790100&limit=20");
  assert.equal(db.canCursor(loc("?tags=cat")), true);
  assert.equal(db.canCursor(loc("?tags=cat+order:score")), false);
  assert.equal(db.canCursor(loc("?tags=random:20")), false);
});

test("danbooru: post page -> typed tags and file info", () => {
  const p = db.parsePostPage(doc("danbooru/post.html"));
  assert.equal(p.media, "video");
  assert.equal(p.ext, "mp4");
  assert.deepEqual([p.width, p.height, p.rating, p.score], [1280, 720, "e", 3]);
  assert.ok(p.tags.some((t) => t.ns === "artist" && t.name === "pink pet bottle"));
  assert.ok(p.tags.some((t) => t.ns === "meta" && t.name === "animated"));
  assert.equal(site.postHref("5"), "/posts/5");
  assert.equal(site.searchHref("blue archive"), "/posts?tags=blue_archive");
});
