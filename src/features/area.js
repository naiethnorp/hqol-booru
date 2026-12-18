// Controller for one list area: finds + hides the site's list, mounts our
// view, loads pages, fetches missing info and applies the filters.

import { AreaStore } from "../core/store.js";
import { AreaView } from "../view/area.js";
import { waitFor } from "../core/dom.js";
import { settings } from "../core/settings.js";
import { log } from "../core/log.js";
import { toast } from "../view/toast.js";
import { probeDuration } from "../core/probe.js";
import { rememberList } from "./post.js";

/** Item fields that are per-user or per-view, not post info to cache. */
const NOT_INFO = new Set(["fav", "status", "error", "seen", "id"]);
const infoOf = (it) => Object.fromEntries(Object.entries(it).filter(([k]) => !NOT_INFO.has(k)));

const HIDDEN = "data-hqolb-hidden";
const WIDE = "data-hqolb-wide"; // an ancestor of our host whose max-width we lifted (area.widen)
const GROW = "data-hqolb-grow"; // an ancestor that is a flex item: it takes the free width

export class AreaController {
  constructor(ctx, route, area, { primary, restore }) {
    this.ctx = ctx;
    this.route = route;
    this.area = area;
    this.primary = primary;
    this.restore = restore; // saved view state (sessionStorage / #hqolb= anchor) for the primary area
    this.store = new AreaStore();
    this.store.pageFirst = this.store.pageLoaded = this.store.pageMax = area.page || 1;
    this.inflight = new Set();
    this.infoTotal = 0;
    this.infoDone = 0;
    this.hiddenEls = new Set();
    this.wideEls = new Set();
    this.dead = false;
  }

  resolveContainer() {
    const c = this.area.container;
    return typeof c === "function" ? c(document) : document.querySelector(c);
  }

  async mount() {
    let container = this.resolveContainer();
    if (!container && typeof this.area.container === "string") container = await waitFor(this.area.container, { timeout: 8000 });
    if (this.dead) return false;
    if (!container) {
      log.debug("no container for area", this.area.key);
      return false;
    }
    const { ctx, store } = this;
    this.view = new AreaView({
      area: this.area,
      store,
      filter: ctx.filter,
      site: ctx.site,
      primary: this.primary,
      actions: {
        setMode: (m) => {
          ctx.filter.setMode(m);
          settings.set("mode", m);
        },
        toggleHideMode: () => ctx.toggleHideMode(),
        loadMore: (n) => this.loadMore(n),
        retry: (it) => this.needInfo(it, 100, true),
        needInfo: (it, p) => this.needInfo(it, p),
        onReachEnd: () => settings.get("infiniteScroll") && !this.view.busy && this.loadMore(1),
        openSettings: () => ctx.openSettings(),
        toggleView: () => ctx.toggleView(),
        open: (id) => ctx.openLightbox?.(this, id),
      },
    });
    this.place(container);
    this.keepAlive = setInterval(() => this.place(), 700);
    this.unsubs = [
      ctx.filter.on("change", () => this.primary && ctx.saveView()),
      // The list shown, for ← / → on the post pages opened from it.
      ...(this.primary ? [store.on("add", () => this.saveList()), ctx.filter.on("change", () => this.saveList())] : []),
      ctx.events.on("favs", () => this.applyFavs()),
      ...(ctx.seen ? [ctx.seen.on("change", (c) => this.applySeen(c))] : []),
      settings.on("change", ({ key }) => (key === "showSeen" || key === "*") && ctx.seen && this.applySeen({ all: true })),
    ];

    await this.loadPage(this.store.pageLoaded, true);
    const want = this.restore?.p;
    if (this.area.paginate && want > this.store.pageLoaded) await this.loadMore(want - this.store.pageLoaded, { quiet: true });
    return true;
  }

  /** Put our host before the site's container and hide the site's elements. Re-run if the site re-renders. */
  place(container = this.resolveContainer()) {
    if (this.dead || !container) return;
    const host = this.view.host;
    if (host.nextElementSibling !== container) container.before(host);
    this.hide(container);
    if (this.area.widen) this.widen(host);
    this.grow(host);
    for (const sel of this.area.hide || []) document.querySelectorAll(sel).forEach((el) => this.hide(el));
  }

  /** Lift max-width on the site's wrappers around our host, so the grid can use the page width. */
  widen(host) {
    const want = new Set();
    for (let el = host.parentElement; el && el !== document.body; el = el.parentElement) {
      const max = getComputedStyle(el).maxWidth;
      // Fixed caps only (1200px, 90rem, ...): a percentage cap follows its parent anyway.
      if (el.hasAttribute(WIDE) || (max !== "none" && !max.endsWith("%"))) want.add(el);
    }
    for (const el of this.wideEls) if (!want.has(el)) el.removeAttribute(WIDE);
    for (const el of want) el.setAttribute(WIDE, "");
    this.wideEls = want;
  }

  /**
   * Ancestors that sit in a row flexbox size to their content; with the site's
   * thumbnails hidden that's almost nothing, and the grid shrinks to one column.
   * Let them take the free width instead.
   */
  grow(host) {
    const want = new Set();
    for (let el = host.parentElement; el && el !== document.body; el = el.parentElement) {
      const p = el.parentElement && getComputedStyle(el.parentElement);
      if (p && /flex/.test(p.display) && !/column/.test(p.flexDirection)) want.add(el);
    }
    for (const el of this.growEls || []) if (!want.has(el)) el.removeAttribute(GROW);
    for (const el of want) if (!el.hasAttribute(GROW)) el.setAttribute(GROW, "");
    this.growEls = want;
  }

  hide(el) {
    if (!el.hasAttribute(HIDDEN)) el.setAttribute(HIDDEN, "");
    this.hiddenEls.add(el);
  }

  destroy() {
    this.dead = true;
    clearInterval(this.keepAlive);
    this.unsubs?.forEach((u) => u());
    for (const el of this.hiddenEls) el.removeAttribute(HIDDEN);
    this.hiddenEls.clear();
    for (const el of this.wideEls) el.removeAttribute(WIDE);
    for (const el of this.growEls || []) el.removeAttribute(GROW);
    this.wideEls.clear();
    this.view?.destroy();
  }

  async loadPage(n, first = false) {
    const { ctx, store, view } = this;
    view.setBusy(true, first ? "Loading posts…" : `Loading page ${n}…`);
    view.setError(null);
    try {
      const { items, page } = await ctx.site.loadArea(ctx, this.route, this.area, n);
      if (this.dead) return false;
      await Promise.all([ctx.galleries?.load(items.map((it) => it.id)), ctx.seen?.load()]);
      if (this.dead) return false;
      for (const it of items) this.prepare(it);
      if (this.route.favoritesPage) ctx.addFavorites?.(items.map((it) => it.id));
      store.pageMax = Math.max(page.last || n, n);
      store.pageLoaded = Math.max(store.pageLoaded, n);
      const added = store.add(items);
      this.queueInfo(added);
      this.probeVideos(added);
      for (const it of added) if (this.stale?.has(it.id)) this.needInfo(it, 1, true, true);
      return true;
    } catch (e) {
      if (this.dead) return false;
      log.warn("load failed", e);
      const msg = e.kind === "challenge" ? "The site is showing a bot check. Open any page of the site in a tab, then reload." : `Couldn't load page ${n}: ${e.message}`;
      view.setError(msg);
      if (first && !store.order.length) ctx.fallback?.(msg);
      return false;
    } finally {
      if (!this.dead) view.setBusy(false);
    }
  }

  async loadMore(count = 1, { quiet = false } = {}) {
    if (this.loadingMore || this.dead) return;
    this.loadingMore = true;
    try {
      for (let i = 0; i < count; i++) {
        const n = this.store.pageLoaded + 1;
        if (n > this.store.pageMax) {
          if (!quiet && i === 0) toast("No more pages");
          break;
        }
        if (!(await this.loadPage(n))) break;
      }
      if (this.primary) this.ctx.saveView();
    } finally {
      this.loadingMore = false;
    }
  }

  /** Fill an item from the cache and the known favorites. */
  prepare(it) {
    const { ctx } = this;
    const hit = ctx.galleries?.peek(it.id);
    if (hit?.gone) Object.assign(it, { status: "error", error: "Not found" });
    else if (hit && ctx.site.needsInfo(it)) {
      // The list gave less than the cache has (untyped tags, no file size): use the cache.
      Object.assign(it, hit.info, { status: "ok" });
      if (hit.stale) (this.stale ||= new Set()).add(it.id);
    } else if (hit && it.media === "video" && it.duration == null && hit.info?.duration != null) it.duration = hit.info.duration;
    if (it.fav == null && ctx.favIds) it.fav = ctx.favIds.has(it.id);
    it.seen = settings.get("showSeen") ? ctx.seen?.get(it.id)?.n || 0 : 0;
  }

  applyFavs() {
    const ids = this.ctx.favIds;
    if (!ids) return;
    for (const it of this.store.items.values()) {
      const fav = ids.has(it.id);
      if (it.fav !== fav && !(this.route.favoritesPage && it.fav)) this.store.update(it.id, { fav });
    }
  }

  /** Seen counts changed (here or in another tab): update those cards. */
  applySeen({ id, all } = {}) {
    const on = settings.get("showSeen");
    const ids = all ? [...this.store.items.keys()] : id && this.store.items.has(id) ? [id] : [];
    for (const k of ids) {
      const seen = on ? this.ctx.seen.get(k)?.n || 0 : 0;
      if (seen !== (this.store.items.get(k).seen || 0)) this.store.update(k, { seen });
    }
  }

  saveList() {
    clearTimeout(this.listTimer);
    this.listTimer = setTimeout(() => !this.dead && rememberList(this.ctx, this.view.visibleIds()), 500);
  }

  /** Background info fetch for every item that needs it. */
  queueInfo(items) {
    for (const it of items) if (this.ctx.site.needsInfo(it)) this.needInfo(it, 10);
    this.updateProgress();
  }

  /** quiet: background refresh of cached info; the card keeps its state and errors are ignored. */
  async needInfo(it, priority = 10, force = false, quiet = false) {
    const { ctx, store } = this;
    if (!force && (!ctx.site.needsInfo(it) || it.status === "error")) return;
    if (this.inflight.has(it.id)) {
      ctx.queue.bump(`g:${it.id}`, priority);
      return;
    }
    this.inflight.add(it.id);
    if (!quiet) this.infoTotal++;
    if (!quiet && it.status !== "loading") store.update(it.id, { status: "loading", error: null });
    try {
      const info = await ctx.site.fetchInfo(ctx, it, priority);
      if (this.dead) return;
      // Everything the site gave, except per-user state and the card's status.
      const { fav, status, error, ...keep } = info;
      ctx.galleries?.put(it.id, keep);
      this.stale?.delete(it.id);
      const patch = { ...keep, status: "ok" };
      if (info.fav != null) patch.fav = info.fav;
      if (it.duration != null && patch.duration == null) delete patch.duration;
      store.update(it.id, patch);
      this.probeVideos([store.items.get(it.id)]);
    } catch (e) {
      if (this.dead || e.kind === "aborted") return;
      if (e.status === 404) ctx.galleries?.putGone(it.id);
      if (quiet) return;
      store.update(it.id, { status: "error", error: e.kind === "challenge" ? "Bot check" : e.status ? `HTTP ${e.status}` : "Failed" });
    } finally {
      this.inflight.delete(it.id);
      if (!quiet) this.infoDone++;
      this.updateProgress();
    }
  }

  /** Read the length of videos the site gives none for, one at a time, and cache it. */
  probeVideos(items) {
    for (const it of items) {
      if (it?.media === "video" && it.duration == null && it.file && !this.probed?.has(it.id)) {
        (this.probed ||= new Set()).add(it.id);
        (this.probeList ||= []).push(it.id);
      }
    }
    if (this.probing || !this.probeList?.length) return;
    this.probing = true;
    const next = async () => {
      const id = this.probeList.shift();
      if (this.dead || id == null) {
        this.probing = false;
        return;
      }
      const it = this.store.items.get(id);
      const d = it?.file ? await probeDuration(it.file) : null;
      if (d != null && !this.dead) {
        this.store.update(id, { duration: d });
        this.ctx.galleries?.put(id, infoOf(this.store.items.get(id)));
      }
      next();
    };
    next();
  }

  updateProgress() {
    this.view?.setProgress(this.infoDone, this.infoTotal);
  }
}
