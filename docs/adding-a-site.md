# Adding a site

A site is one adapter file in `src/sites/` plus its entry in `src/sites/index.js`. The view and the features never change for a new site.

## 1. Look at the site first
Open it in a browser and answer:
- Is there a **JSON API** that works without a key? Danbooru has `/posts.json`; Gelbooru-style boards have the DAPI (`index.php?page=dapi&s=post&q=index&json=1`), which some boards lock behind `api_key` + `user_id`.
- Does the **list** give tags **with their types** (artist, copyright, character, general, meta)? If it gives them untyped (one `tags` string, or the thumbnail's `title`), the types need the post page or a tag lookup.
- What does the list give per post: file size, extension, rating, score, video length, sound?
- How do **pages** work (`?page=n`, `pid=` offsets, id cursors)? Is there a page limit?
- **Rate limits** (`x-ratelimit-*`, `Retry-After`) and **bot checks** (Cloudflare).

Save sample pages and API answers to `test/fixtures/<site>/` (anything fetched while logged in stays local).

## 2. Write the adapter
Copy `src/sites/danbooru.js` and change what differs. `ctx` is the app: `ctx.queue`, `ctx.cache` (small values, localStorage), `ctx.galleries` (post info, IndexedDB: the area controller fills items from it), `ctx.location`, `ctx.liveDocument` (the already-loaded page on first mount, else null), `ctx.favIds`.

```js
export default {
  id: "example",                        // used in storage keys
  name: "Example",
  meta: { matches: ["https://example.com/*"], connect: ["example.com"] }, // userscript header
  match: (loc) => loc.host === "example.com",
  queue: { concurrency: 2, delay: 300 }, // stay under the site's limits
  capabilities: { favorites: false, language: false, pageCount: false, pagination: true },
  highlightTags: defaultHighlights(),
  isChallenge: (text) => /Just a moment/.test(text), // bot-check page -> clear error, not bad data

  route(loc) {                           // which page is this; areas are the lists we replace
    return { type: "list", areas: [{ key: "main", kind: "grid", container: "#posts", hide: [".paginator"], paginate: true, page: 1 }] };
  },
  async loadArea(ctx, route, area, n) {  // one page -> { items, page: { current, last } }
  },
  needsInfo: (item) => item.tags == null, // items missing data get fetchInfo() (visible ones first)
  async fetchInfo(ctx, item, priority) {}, // -> partial item (tags, width, height, …)
  pageHref: (loc, n) => `/?page=${n}`,   // for the ← / → shortcuts
};
```

Item shape (see `src/core/model.js`): `{ id, url, thumb, srcset?, w, h, width, height, ext, media, duration?, sound?, rating, score, favorites?, fileSize?, file?, sample?, source?, date?, tags, fav, status }`. Tags are `{ ns, name }` made with `makeTag(ns, name)`, ns one of `artist`, `copyright`, `character`, `general`, `meta`, or `tag` when the site doesn't say. Use `core/media.js` for `mediaOf()`, `normRating()` and `extOf()`.

Rules:
- **Don't touch the DOM at import time**: `build.mjs` imports adapters in Node to build the header.
- The adapter only returns data; the view builds every element.
- Every request goes through `ctx.queue.add(fn, { priority, key, bucket, retries })`. Endpoints with their own rate limit get their own `bucket`.

## 3. Register, test, install
1. Add it to `src/sites/index.js`.
2. Add a `test/<site>.test.mjs` against your fixtures; `npm test`.
3. `npm run build`, then reinstall the dev stub (the header gained a `@match`).
4. Check every page type in the browser: list, tag search, page 2, load more, reload (the view state comes back), a `#hqolb=` link.
