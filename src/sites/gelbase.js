// Shared adapter for Gelbooru-style boards (Gelbooru 0.2 and its forks):
// gelbooru.com, rule34.xxx, xbooru.com.
//
// Two ways to get a page of posts:
//   - the DAPI (index.php?page=dapi&s=post&q=index&json=1), on boards where it
//     works without a key, or with the user's api_key + user_id (Settings);
//   - the list page's HTML: the thumbnail's title has the tags (untyped), the
//     score and the rating, and video thumbnails carry a class.
// Neither gives tag types, and the HTML gives no file size or type: those come
// from the post page (one request per post, through the queue). Tag types
// are kept in a tag-type cache, so a tag's type is looked up once.
//
// Adapters must not touch the DOM at import time.

import { request } from "../core/request.js";
import { makeTag, normName } from "../core/model.js";
import { mediaOf, normRating, extOf } from "../core/media.js";
import { absUrl, intFrom } from "./common.js";
import { defaultHighlights } from "../core/highlight.js";
import { settings } from "../core/settings.js";
import { TagDB } from "../core/tagdb.js";

export const PER_PAGE = 42;

/** DAPI tag type numbers (Gelbooru 0.2): 2 is "deprecated" on gelbooru.com. */
const DAPI_TYPES = { 0: "general", 1: "artist", 2: "general", 3: "copyright", 4: "character", 5: "meta", 6: "general" };
/** Sidebar classes "tag-type-<x>" -> namespace. */
const CLASS_TYPES = { general: "general", artist: "artist", copyright: "copyright", character: "character", metadata: "meta", meta: "meta", deprecated: "general" };

const htmlDecode = (s) =>
  String(s || "")
    .replace(/&#0*39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** A thumbnail's title: "tag1 tag2 … score:N rating:Explicit" -> { names, score, rating }. */
export function parseThumbTitle(title) {
  const names = [];
  let score = null;
  let rating = null;
  for (const w of htmlDecode(title).trim().split(/\s+/)) {
    if (!w) continue;
    let m;
    if ((m = w.match(/^score:(-?\d+)$/))) score = parseInt(m[1], 10);
    else if ((m = w.match(/^rating:(\w+)$/))) rating = normRating(m[1]);
    else names.push(w);
  }
  return { names, score, rating };
}

/** Tags of a post: typed where the tag-type cache knows them, else ns "tag". */
export function typeTags(names, types = {}) {
  return names.map((n) => {
    const t = types[normName(n)];
    return makeTag(t?.[0] || "tag", n);
  });
}

/** Are all tags of an item typed (so captions can be drawn)? */
export const allTyped = (it) => !!it.tags && it.tags.every((t) => t.ns !== "tag");

/** List page (HTML) -> { items, last } (last page number, or null). */
export function parseListHtml(doc, { base, perPage = PER_PAGE, types } = {}) {
  const items = [];
  for (const img of doc.querySelectorAll(".thumb img, .thumbnail-preview img")) {
    const a = img.closest("a");
    const id = (a?.id || "").replace(/^p/, "") || a?.getAttribute("href")?.match(/[?&]id=(\d+)/)?.[1];
    if (!id || !/^\d+$/.test(id)) continue;
    const { names, score, rating } = parseThumbTitle(img.getAttribute("title") || img.getAttribute("alt") || "");
    const cls = img.getAttribute("class") || "";
    const video = /\bwebm/.test(cls) || names.includes("video");
    items.push({
      id,
      url: `/index.php?page=post&s=view&id=${id}`,
      title: "",
      thumb: absUrl(img.getAttribute("src") || img.getAttribute("data-original"), base),
      w: null,
      h: null,
      width: null,
      height: null,
      ext: null,
      media: video ? "video" : names.includes("animated") || names.includes("animated_gif") ? "animated" : null,
      duration: null,
      sound: soundOf(names, video),
      rating,
      score,
      tags: names.length ? typeTags(names, types) : null,
      fav: null,
      status: "idle",
    });
  }
  return { items, last: lastPage(doc, perPage) };
}

function soundOf(names, video) {
  if (!video) return null;
  if (names.includes("sound") || names.includes("has_audio")) return true;
  if (names.includes("no_sound")) return false;
  return null;
}

/** Last page from the paginator's pid= offsets. */
export function lastPage(doc, perPage = PER_PAGE) {
  let max = null;
  for (const a of doc.querySelectorAll("#paginator a[href], .pagination a[href]")) {
    const m = (a.getAttribute("href") || "").match(/[?&]pid=(\d+)/);
    if (m) max = Math.max(max || 0, Math.floor(parseInt(m[1], 10) / perPage) + 1);
  }
  return max;
}

/** Tag types on a page's sidebar (list or post): [[name, [ns, name]]]. */
export function sidebarTypes(doc) {
  const out = [];
  for (const li of doc.querySelectorAll('li[class*="tag-type-"]')) {
    const type = CLASS_TYPES[(li.className.match(/tag-type-(\w+)/) || [])[1]];
    const a = [...li.querySelectorAll("a[href]")].find((x) => /[?&]tags=/.test(x.getAttribute("href")));
    if (!type || !a) continue;
    const raw = new URLSearchParams(htmlDecode(a.getAttribute("href")).split("?")[1] || "").get("tags");
    if (!raw) continue;
    const name = normName(raw);
    out.push([name, [type, name]]);
  }
  return out;
}

/** Post page -> partial item (typed tags, size, file, rating, score, …). */
export function parsePostPage(doc, { base } = {}) {
  const types = sidebarTypes(doc);
  const out = { tags: types.map(([, [ns, name]]) => makeTag(ns, name)), status: "ok" };
  for (const li of doc.querySelectorAll("#stats li, #tag-list li, .sidebar li, li")) {
    const t = li.textContent.replace(/\s+/g, " ").trim();
    let m;
    if (out.width == null && (m = t.match(/^Size: (\d+)\s*x\s*(\d+)/))) {
      out.width = out.w = parseInt(m[1], 10);
      out.height = out.h = parseInt(m[2], 10);
    } else if (out.rating == null && (m = t.match(/^Rating: (\w+)/))) out.rating = normRating(m[1]);
    else if (out.score == null && (m = t.match(/^Score: (-?\d+)/))) out.score = parseInt(m[1], 10);
    else if (out.date == null && (m = t.match(/Posted: (\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)?)/))) {
      out.date = m[1].replace(" ", "T");
      const up = li.querySelector('a[href*="s=profile"]')?.textContent.trim();
      if (up) out.uploader = up;
    } else if (out.source == null && /^Source:/.test(t)) {
      out.source = li.querySelector("a[href]")?.getAttribute("href") || t.replace(/^Source:\s*/, "") || null;
    }
  }
  const video = doc.querySelector("video source[src], video[src]");
  const orig = [...doc.querySelectorAll("a[href]")].find((a) => /^\s*Original image\s*$/i.test(a.textContent));
  const img = doc.querySelector("#image");
  const file = video?.getAttribute("src") || orig?.getAttribute("href") || img?.getAttribute("src") || null;
  if (file) {
    out.file = absUrl(file.replace(/([^:])\/\/+/g, "$1/"), base);
    out.ext = extOf(out.file);
  }
  if (img?.getAttribute("width") && out.width == null) {
    out.width = out.w = intFrom(img.getAttribute("width"));
    out.height = out.h = intFrom(img.getAttribute("height"));
  }
  const names = out.tags.map((t) => t.name);
  out.media = video ? "video" : mediaOf(out.ext, { animated: names.includes("animated") });
  out.sound = soundOf(names.map((n) => n.replace(/ /g, "_")), out.media === "video");
  return { info: out, types };
}

/** DAPI post (JSON: gelbooru.com wraps it as { post: [...] }; XML attributes the same) -> item. */
export function parseDapiPost(p, { types } = {}) {
  const names = String(p.tags || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(htmlDecode);
  const file = p.file_url || null;
  const ext = extOf(file) || extOf(p.image);
  const media = mediaOf(ext, { animated: names.includes("animated") });
  return {
    id: String(p.id),
    url: `/index.php?page=post&s=view&id=${p.id}`,
    title: "",
    thumb: p.preview_url || null,
    w: Number(p.width) || null,
    h: Number(p.height) || null,
    width: Number(p.width) || null,
    height: Number(p.height) || null,
    ext,
    media,
    duration: null,
    sound: soundOf(names, media === "video"),
    rating: normRating(p.rating),
    score: p.score != null && p.score !== "" ? Number(p.score) : null,
    file,
    sample: p.sample_url || null,
    source: p.source || null,
    date: p.created_at ? new Date(p.created_at).toISOString?.() || null : null,
    uploader: p.owner || null,
    tags: typeTags(names, types),
    fav: null,
    status: "ok",
  };
}

/** DAPI answer -> posts array, or throws with the board's message (missing key, …). */
export function dapiPosts(json) {
  if (Array.isArray(json)) return json;
  if (json && Array.isArray(json.post)) return json.post;
  if (json && json.post && typeof json.post === "object") return [json.post];
  if (json && json["@attributes"]) return []; // no results
  if (typeof json === "string" && json) {
    const e = new Error(json);
    e.kind = "auth";
    throw e;
  }
  return [];
}

/** Page number <-> the list's pid offset. */
export const pidOf = (n, perPage = PER_PAGE) => (n - 1) * perPage;
export const pageOfPid = (pid, perPage = PER_PAGE) => Math.floor((parseInt(pid, 10) || 0) / perPage) + 1;

/**
 * Build an adapter. cfg: { id, name, host, hosts: [matches], connect, dapi: "open" | "key" }
 * "open": the DAPI works without a key; "key": it needs api_key + user_id.
 */
export function gelbooruSite(cfg) {
  const keyOf = () => {
    const s = settings.site(cfg.id);
    return s.apiKey && s.apiUser ? { api_key: s.apiKey, user_id: s.apiUser } : null;
  };
  const useDapi = () => cfg.dapi === "open" || !!keyOf();
  const tagDb = (ctx) => (ctx.tagTypes ||= new TagDB(cfg.id, { cache: ctx.cache }));

  function listParams(loc) {
    const sp = new URLSearchParams(loc.search);
    return { tags: sp.get("tags") || "", favUser: sp.get("page") === "favorites" ? sp.get("id") : null };
  }

  function htmlUrl(loc, n) {
    const sp = new URLSearchParams(loc.search);
    sp.set("pid", String(pidOf(n)));
    return `${loc.pathname}?${sp}`;
  }

  function dapiUrl(tags, n) {
    const sp = new URLSearchParams({ page: "dapi", s: "post", q: "index", json: "1", limit: String(PER_PAGE), pid: String(n - 1) });
    if (tags && tags !== "all") sp.set("tags", tags);
    const key = keyOf();
    if (key) for (const [k, v] of Object.entries(key)) sp.set(k, v);
    return `/index.php?${sp}`;
  }

  async function addTypes(ctx, entries) {
    if (entries.length) await tagDb(ctx).put(entries);
  }

  return {
    id: cfg.id,
    name: cfg.name,
    meta: { matches: cfg.hosts.map((h) => `https://${h}/*`), connect: cfg.connect },
    match: (loc) => cfg.hosts.includes(loc.host),
    queue: cfg.queue || { concurrency: 2, delay: 400 },
    capabilities: { favorites: false, language: false, pageCount: false, pagination: true, apiKey: cfg.dapi === "key" },
    apiKeyHelp: cfg.apiKeyHelp,
    highlightTags: defaultHighlights(),

    isChallenge(text) {
      return text.length < 30000 && /<title>Just a moment|cf-chl-/i.test(text);
    },

    route(loc) {
      if (loc.pathname !== "/index.php" && loc.pathname !== "/") return { type: "other", areas: [] };
      const sp = new URLSearchParams(loc.search);
      const page = sp.get("page");
      const s = sp.get("s");
      if (page === "post" && s === "view" && /^\d+$/.test(sp.get("id") || "")) return { type: "post", galleryId: sp.get("id"), areas: [] };
      const list = (page === "post" && s === "list") || (page === "favorites" && s === "view" && sp.get("id"));
      if (!list) return { type: "other", areas: [] };
      return {
        type: page === "favorites" ? "favorites" : "list",
        areas: [
          {
            key: "main",
            kind: "grid",
            container: (d) => d.querySelector(".image-list, .thumbnail-container") || d.querySelector(".thumb, .thumbnail-preview")?.parentElement,
            hide: ["#paginator", ".pagination"],
            paginate: true,
            page: pageOfPid(sp.get("pid")),
          },
        ],
      };
    },

    async loadArea(ctx, route, area, n) {
      const types = await tagDb(ctx).load();
      const { tags, favUser } = listParams(ctx.location);
      const live = n === area.page ? ctx.liveDocument : null;
      if (live) await addTypes(ctx, sidebarTypes(live));
      // Favorites lists have no DAPI: always the HTML.
      if (useDapi() && !favUser) {
        if (live) area.last = lastPage(live);
        const json = await ctx.queue.add(() => request(dapiUrl(tags, n), { type: "json" }), { priority: 90 });
        const items = dapiPosts(json).map((p) => parseDapiPost(p, { types }));
        const last = items.length < PER_PAGE ? n : Math.max(area.last || 0, n + 1);
        return { items, page: { current: n, last } };
      }
      const doc = live || (await ctx.queue.add(() => request(htmlUrl(ctx.location, n), { type: "doc" }), { priority: 90 }));
      if (!live) await addTypes(ctx, sidebarTypes(doc));
      const { items, last } = parseListHtml(doc, { base: location.href, types });
      return { items, page: { current: n, last: last || n } };
    },

    /** Missing file info (HTML lists) or tags of unknown type (for the captions). */
    needsInfo: (it) => it.tags == null || it.width == null || !allTyped(it),

    async fetchInfo(ctx, item, priority = 20) {
      const doc = await ctx.queue.add(() => request(item.url, { type: "doc" }), { priority, key: `g:${item.id}` });
      const { info, types } = parsePostPage(doc, { base: location.href });
      await addTypes(ctx, types);
      return info;
    },

    /** Cache what the open post page shows. */
    parseGalleryPage(doc) {
      return parsePostPage(doc, { base: location.href }).info;
    },
    onPage(ctx, route) {
      if (route.type === "post" && ctx.liveDocument) addTypes(ctx, sidebarTypes(ctx.liveDocument)).catch(() => {});
    },

    pageHref(loc, n) {
      return htmlUrl(loc, n);
    },

    postHref: (id) => `/index.php?page=post&s=view&id=${id}`,
    searchHref: (name) => `/index.php?page=post&s=list&tags=${encodeURIComponent(name.replace(/ /g, "_"))}`,
  };
}
