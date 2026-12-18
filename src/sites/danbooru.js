// danbooru.donmai.us adapter: the JSON API gives every post of a page, with
// tags by type, file info and video length, in one request.
// Adapters must not touch the DOM at import time: build.mjs imports them in Node
// to read `meta` for the userscript header.

import { request } from "../core/request.js";
import { makeTag } from "../core/model.js";
import { mediaOf, normRating, extOf } from "../core/media.js";
import { withParam, maxPageFromLinks } from "./common.js";
import { defaultHighlights } from "../core/highlight.js";

const TAG_FIELDS = [
  ["artist", "tag_string_artist"],
  ["copyright", "tag_string_copyright"],
  ["character", "tag_string_character"],
  ["general", "tag_string_general"],
  ["meta", "tag_string_meta"],
];

/** Anonymous and basic accounts can't go past page 1000 (410 PaginationError). */
const PAGE_CAP = 1000;

/** One post of /posts.json -> Item. */
export function parsePost(p) {
  const tags = [];
  for (const [ns, field] of TAG_FIELDS) {
    for (const name of String(p[field] || "").split(" ")) if (name) tags.push(makeTag(ns, name));
  }
  const meta = new Set(String(p.tag_string_meta || "").split(" "));
  const ext = p.file_ext || p.media_asset?.file_ext || null;
  const media = mediaOf(ext, { animated: meta.has("animated") });
  // Preview sizes: 180, 360 (2x), 720 (webp). Restricted posts have none.
  const variants = (p.media_asset?.variants || []).filter((v) => /^\d+x\d+$/.test(v.type) && v.url);
  const thumbV = variants.find((v) => v.type === "360x360") || variants[0];
  return {
    id: String(p.id),
    url: `/posts/${p.id}`,
    title: "",
    thumb: thumbV?.url || p.preview_file_url || null,
    srcset: variants.length > 1 ? variants.map((v) => `${v.url} ${v.width}w`).join(", ") : null,
    w: p.image_width || null,
    h: p.image_height || null,
    width: p.image_width || null,
    height: p.image_height || null,
    ext,
    media,
    duration: p.media_asset?.duration ?? null,
    sound: media === "video" ? meta.has("sound") || null : null,
    rating: normRating(p.rating),
    score: p.score ?? null,
    favorites: p.fav_count ?? null,
    fileSize: p.file_size || null,
    file: p.file_url || null,
    sample: p.large_file_url || null,
    source: p.source || null,
    date: p.created_at || null,
    tags,
    fav: null,
    status: "ok",
  };
}

/** /posts.json (array) -> Items. */
export function parsePosts(json) {
  return (Array.isArray(json) ? json : []).filter((p) => p && p.id != null).map(parsePost);
}

const TYPE_NUM = { 0: "general", 1: "artist", 3: "copyright", 4: "character", 5: "meta" };

/** Post page (/posts/<id>) -> partial item: typed tags from the sidebar, file info from the image container. */
export function parsePostPage(doc) {
  const box = doc.querySelector(".image-container[data-id], section[data-id]");
  const tags = [];
  for (const li of doc.querySelectorAll("li[data-tag-name]")) {
    const ns = TYPE_NUM[(li.className.match(/tag-type-(\d)/) || [])[1]];
    if (ns) tags.push(makeTag(ns, li.getAttribute("data-tag-name")));
  }
  const file = box?.getAttribute("data-file-url") || null;
  const ext = extOf(file);
  const meta = new Set(tags.filter((t) => t.ns === "meta").map((t) => t.name));
  const media = mediaOf(ext, { animated: meta.has("animated") });
  const num = (a) => (box?.getAttribute(a) != null ? Number(box.getAttribute(a)) : null);
  return {
    tags,
    file,
    ext,
    media,
    width: num("data-width"),
    height: num("data-height"),
    w: num("data-width"),
    h: num("data-height"),
    rating: normRating(box?.getAttribute("data-rating")),
    score: num("data-score"),
    sound: media === "video" ? meta.has("sound") || null : null,
    status: "ok",
  };
}

/** Last page from a list page's paginator (its hidden last-page link), capped. */
export function lastPageOf(doc) {
  const n = maxPageFromLinks(doc, ".paginator a", /[?&]page=(\d+)/);
  return n ? Math.min(n, PAGE_CAP) : null;
}

/** Posts per page: the URL's limit, else the user's setting on the page, else 20. */
function perPage(loc, doc) {
  const q = parseInt(new URLSearchParams(loc.search).get("limit"), 10);
  if (q > 0) return Math.min(q, 200);
  const p = parseInt(doc?.body?.getAttribute("data-current-user-per-page"), 10);
  return p > 0 ? Math.min(p, 200) : 20;
}

/** Searches sorted by something other than id (order:score, …) can't use id cursors. */
export function canCursor(loc) {
  const tags = new URLSearchParams(loc.search).get("tags") || "";
  return !/(^|\s)(order|ordfav|ordpool|random):/i.test(tags);
}

/** API url for page n, or for the posts older than `before` (an id cursor, "b<id>"). */
export function apiUrl(loc, n, limit, before = null) {
  const sp = new URLSearchParams(loc.search);
  const out = new URLSearchParams();
  if (sp.get("tags")) out.set("tags", sp.get("tags"));
  out.set("page", before ? `b${before}` : String(n));
  out.set("limit", String(limit));
  return `/posts.json?${out}`;
}

export default {
  id: "danbooru",
  name: "Danbooru",
  meta: {
    matches: ["https://danbooru.donmai.us/*"],
    connect: ["danbooru.donmai.us", "cdn.donmai.us"],
  },
  match: (loc) => loc.host === "danbooru.donmai.us",
  queue: { concurrency: 2, delay: 300 },
  capabilities: { favorites: false, language: false, pageCount: false, pagination: true },
  highlightTags: defaultHighlights(),

  isChallenge(text) {
    return text.length < 30000 && /<title>Just a moment|cf-chl-/i.test(text);
  },

  route(loc) {
    const path = loc.pathname.replace(/\/+$/, "") || "/";
    let m;
    if ((m = path.match(/^\/posts\/(\d+)$/))) return { type: "post", galleryId: m[1], areas: [] };
    if (path === "/" || path === "/posts") {
      const raw = new URLSearchParams(loc.search).get("page") || "1";
      // Numbered pages only; "b123" / "a123" cursors (past page 1000) keep the site's view.
      if (!/^\d+$/.test(raw)) return { type: "other", areas: [] };
      return {
        type: "list",
        areas: [{ key: "main", kind: "grid", container: "#posts", hide: [".paginator"], paginate: true, page: parseInt(raw, 10) || 1 }],
      };
    }
    return { type: "other", areas: [] };
  },

  async loadArea(ctx, route, area, n) {
    const live = ctx.liveDocument;
    const limit = (area.limit ||= perPage(ctx.location, live));
    if (n === area.page && live) area.last = lastPageOf(live);
    // Pages after the first: the posts older than the oldest one loaded, so new
    // uploads between two loads don't push posts onto the next page twice, and
    // the page-1000 limit doesn't apply.
    const before = n > area.page && area.oldest && canCursor(ctx.location) ? area.oldest : null;
    const json = await ctx.queue.add(() => request(apiUrl(ctx.location, n, limit, before), { type: "json" }), { priority: 90 });
    const items = parsePosts(json);
    if (canCursor(ctx.location)) for (const it of items) area.oldest = Math.min(area.oldest || Infinity, Number(it.id));
    // A short page is the last one; else the paginator's last page, or at least one more.
    const last = items.length < limit ? n : before ? Math.max(area.last || 0, n + 1) : Math.min(Math.max(area.last || 0, n + 1), PAGE_CAP);
    return { items, page: { current: n, last } };
  },

  needsInfo: () => false,
  async fetchInfo(ctx, item, priority = 20) {
    const json = await ctx.queue.add(() => request(`/posts/${item.id}.json`, { type: "json" }), { priority, key: `g:${item.id}` });
    return parsePost(json);
  },

  pageHref(loc, n) {
    return withParam(loc, "page", n);
  },

  postHref: (id) => `/posts/${id}`,
  parseGalleryPage: (doc) => parsePostPage(doc),
  searchHref: (name) => `/posts?tags=${encodeURIComponent(name.replace(/ /g, "_"))}`,
};
