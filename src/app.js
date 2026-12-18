// App: wires the active site to the core, the router and the features.

import { installHooks } from "./core/hooks.js";
import { setChallengeCheck, Queue } from "./core/request.js";
import { SharedPace } from "./core/pace.js";
import { Cache } from "./core/storage.js";
import { GalleryDB } from "./core/gallerydb.js";
import { ReadDB } from "./core/readdb.js";
import { settings } from "./core/settings.js";
import { Emitter } from "./core/events.js";
import { FilterState } from "./core/store.js";
import { activeList, cleanList, siteHidden } from "./core/highlight.js";
import { authorKey } from "./core/model.js";
import { readView, writeView, linkWithView, openedByHistory } from "./core/viewstate.js";
import { domReady, h } from "./core/dom.js";
import { gmMenu, gmClipboard, pageWindow } from "./core/env.js";
import { log, setDebug } from "./core/log.js";
import { ensurePageStyle, createRoot } from "./view/root.js";
import { openSettings } from "./view/settings.js";
import { toast } from "./view/toast.js";
import { AreaController } from "./features/area.js";
import { initFavorites } from "./features/favorites.js";
import { onGalleryPage } from "./features/gallery.js";
import { ReaderController } from "./features/reader.js";
import { initShortcuts } from "./features/shortcuts.js";

const ROUTE_POLL_MS = 400;

/**
 * Put the app on the page's window (Tampermonkey runs us in a sandbox), only
 * while the Debug setting is on. That setting is in GM storage, which the site
 * can't write; the localStorage flag (which it can) only turns on logging.
 */
function exposeDebugHandle(app) {
  try {
    if (settings.get("debug")) pageWindow.hqolb = app;
    else if (pageWindow.hqolb === app) delete pageWindow.hqolb;
  } catch {
    /* ignore */
  }
}

export function start(site, { version, build }) {
  // Must run before the site's scripts: hooks see the site's requests.
  installHooks();
  setChallengeCheck((text) => !!site.isChallenge?.(text));
  setDebug(settings.get("debug"));

  const app = {
    site,
    version,
    build,
    cache: new Cache(site.id),
    galleries: new GalleryDB(site.id),
    reading: new ReadDB(site.id),
    queue: new Queue({ ...site.queue, delay: (site.queue?.delay ?? 300) + (settings.get("queueDelay") || 0), pace: new SharedPace(site.id) }),
    events: new Emitter(),
    favIds: null,
    page: null,
    filter: null,
    get location() {
      return location;
    },
  };
  app.ctx = app; // adapters receive `ctx` = app
  addEventListener("pagehide", () => app.galleries.flush());
  if (site.solveChallenge) {
    app.queue.onChallenge = (url) => {
      toast("Passing the site's bot check…", { ms: 2500 });
      return site.solveChallenge(url);
    };
  }
  bind(app);
  initFavorites(app);

  app.openSettings = () => openSettings({ site, ctx: app, onClose: () => app.remount() });
  // Blur or remove galleries with a hidden tag; the choice is also the default.
  app.toggleHideMode = () => {
    if (!app.filter) return;
    const m = app.filter.hideMode === "blur" ? "remove" : "blur";
    app.filter.setHideMode(m);
    settings.set("hideMode", m);
  };
  app.toggleView = () => {
    settings.set("enabled", !settings.get("enabled"));
    app.remount();
  };
  app.viewState = () => {
    const main = app.page?.primary;
    if (!main || !app.filter) return null;
    const f = app.filter.toJSON();
    const state = { m: f.mode, b: f.hideMode, t: f.marked, x: f.hidden, l: f.languages };
    if (main.store.pageLoaded > main.store.pageFirst) state.p = main.store.pageLoaded;
    return state;
  };
  app.saveView = () => {
    const state = app.viewState();
    if (!state) return;
    const f = app.filter.toJSON();
    writeView(state);
    settings.setSite(site.id, "marked", f.marked);
    const seenKeys = (tags, authors) => [...tags.map((w) => w.name), ...authors.map((w) => authorKey(w.name))];
    settings.setSite(site.id, "seenHighlights", seenKeys(app.filter.highlightTags, app.filter.highlightAuthors));
    settings.setSite(site.id, "hidden", f.hidden);
    settings.setSite(site.id, "seenHidden", seenKeys(app.filter.hiddenTags, app.filter.hiddenAuthors));
    settings.setSite(site.id, "languages", f.languages);
  };
  app.fallback = (msg) => {
    toast(`HQoL Booru: ${msg} Showing the site's view.`, { bad: true, ms: 6000 });
    app.unmount();
    showFloatingToggle(app);
  };

  gmMenu("HQoL Booru settings", () => app.openSettings());
  gmMenu("HQoL Booru: switch view", () => app.toggleView());
  gmMenu("HQoL Booru: copy link with current view", async () => {
    const url = linkWithView(app.viewState());
    if (await gmClipboard(url)) toast("Link copied: bookmark it to come back to this view");
    else prompt("Copy this link:", url);
  });
  settings.on("change", ({ key }) => {
    if (key === "debug" || key === "*") {
      setDebug(settings.get("debug"));
      exposeDebugHandle(app);
    }
    if (key === "queueDelay") app.queue.delay = (site.queue?.delay ?? 300) + settings.get("queueDelay");
  });

  window.hqolb = app;
  exposeDebugHandle(app);

  domReady().then(async () => {
    ensurePageStyle();
    // Some sites build their page in JS over the server's HTML (single-page apps: their
    // hydration). Our elements in their tree before that make it fail and redraw.
    await site.ready?.();
    initShortcuts(app);
    // The first mount can read the page that's already loaded; after an SPA
    // route change the DOM may be stale, so adapters fetch instead.
    app.liveDocument = document;
    // Pages loaded come back only when this document was opened with Back/Forward.
    app.remount({ keepPages: openedByHistory() });
    watchRoutes(app);
    setTimeout(() => {
      app.cache.prune();
      app.galleries.prune({ days: settings.get("galleryDays"), max: settings.get("galleryMax") });
      // Not on the favorites page itself: the site needs that rate limit there.
      if (!app.page?.route.favoritesPage) app.loadFavorites?.();
    }, 4000);
  });
  return app;
}

function routeKey() {
  return location.pathname + location.search;
}

function watchRoutes(app) {
  let last = routeKey();
  // An in-page route change from popstate is Back/Forward; from polling, a link.
  let popped = false;
  const check = () => {
    const k = routeKey();
    if (k === last) return;
    last = k;
    // The reader puts each page's URL in the address bar itself.
    if (k === app.expectRoute) {
      app.expectRoute = null;
      return;
    }
    app.liveDocument = null;
    log.debug("route change", k, popped ? "(back/forward)" : "");
    app.remount({ keepPages: popped });
  };
  setInterval(check, ROUTE_POLL_MS);
  window.addEventListener("popstate", () => {
    popped = true;
    setTimeout(() => {
      check();
      popped = false;
    }, 0);
  });
}

function unmount(app) {
  app.queue.clear();
  app.page?.controllers.forEach((c) => c.destroy());
  app.page?.cleanup?.();
  app.page = null;
  app.floating?.remove();
  app.floating = null;
}

/**
 * Build the page's view. keepPages: restore the pages loaded from the saved
 * view (false after a reload or a link, so those start at one page again).
 */
function remount(app, { keepPages = true } = {}) {
  unmount(app);
  ensurePageStyle();
  const { site } = app;
  const route = site.route(location);
  log.debug("route", route.type, route);
  const restore = readView({ back: keepPages });
  const siteCfg = settings.site(site.id);
  // The lists: highlight / hide tags (keyed by name) and authors (authorKey).
  const lists = {
    highlightTags: cleanList(siteCfg.highlightTags || site.highlightTags),
    highlightAuthors: cleanList(siteCfg.highlightAuthors || []),
    hiddenTags: cleanList(siteCfg.hiddenTags || siteHidden(site)),
    hiddenAuthors: cleanList(siteCfg.hiddenAuthors || []),
  };
  // Ticks: entries turned off aren't ticked, even from a saved view; ones
  // added since the ticks were saved start ticked.
  const ticks = (saved, seenList, tagList, authorList) => {
    const entries = [...tagList.map((w) => [w.name, w]), ...authorList.map((w) => [authorKey(w.name), w])];
    const off = new Set(entries.filter(([, w]) => !w.enabled).map(([k]) => k));
    const seen = new Set(seenList || []);
    const fresh = entries.filter(([k, w]) => w.enabled && !seen.has(k)).map(([k]) => k);
    return [...new Set([...saved, ...fresh])].filter((k) => !off.has(k));
  };
  app.filter = new FilterState({
    mode: restore?.m || settings.get("mode"),
    hideMode: restore?.b || settings.get("hideMode"),
    marked: ticks(restore?.t || siteCfg.marked || [], siteCfg.seenHighlights, lists.highlightTags, lists.highlightAuthors),
    hidden: ticks(restore?.x || siteCfg.hidden || [], siteCfg.seenHidden, lists.hiddenTags, lists.hiddenAuthors),
    languages: restore?.l || siteCfg.languages || [],
    highlightTags: activeList(lists.highlightTags),
    hiddenTags: activeList(lists.hiddenTags),
    highlightAuthors: activeList(lists.highlightAuthors),
    hiddenAuthors: activeList(lists.hiddenAuthors),
  });
  const page = { route, controllers: [], primary: null };
  app.page = page;

  if (route.type === "gallery" || route.type === "post") onGalleryPage(app, route);
  page.cleanup = site.onPage?.(app, route) || null;

  if (route.type === "reader" && site.reader) {
    mountReader(app, page, route);
    return;
  }

  if (!route.areas.length) return;
  if (!settings.get("enabled")) {
    showFloatingToggle(app);
    return;
  }
  const primaryKey = (route.areas.find((a) => a.key === "main") || route.areas[0]).key;
  for (const area of route.areas) {
    const isPrimary = area.key === primaryKey;
    const c = new AreaController(app, route, area, { primary: isPrimary, restore: isPrimary ? restore : null });
    page.controllers.push(c);
    if (isPrimary) page.primary = c;
    c.mount().then((ok) => {
      if (!ok && app.page === page) {
        page.controllers = page.controllers.filter((x) => x !== c);
        if (page.primary === c) page.primary = null;
      }
    });
  }
}

/**
 * The HQoL Booru reader, once the site's reader is really there (a bot check can show a
 * "Quick check" page first, at the same URL).
 */
function mountReader(app, page, route) {
  const { site } = app;
  if (site.reader.ready && !site.reader.ready(document)) {
    log.debug("reader: the site's reader isn't there (bot check?)");
    return;
  }
  if (!settings.get("enabled")) {
    showFloatingToggle(app);
    return;
  }
  const c = new ReaderController(app, route);
  page.controllers.push(c);
  c.mount().then((ok) => {
    if (!ok && app.page === page) page.controllers = page.controllers.filter((x) => x !== c);
  });
}

/** Small pill to switch the HQoL Booru view back on. */
function showFloatingToggle(app) {
  const route = app.page?.route;
  if (!route?.areas.length && !(route?.type === "reader" && app.site.reader)) return;
  const root = createRoot("floating");
  root.host.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:2147483000;";
  root.body.append(
    h("button", { class: "btn primary", text: "HQoL Booru view", title: "Switch to the HQoL Booru view (v)", onclick: () => app.toggleView() }),
  );
  document.documentElement.append(root.host);
  app.floating = root.host;
}

// Attach as methods (they need the app).
export function bind(app) {
  app.remount = (opts) => remount(app, opts);
  app.unmount = () => unmount(app);
}
