// Reader controller: the HQoL Booru reader on every site's reader page.
// The site's adapter gives the data (site.reader.load -> { title, gallery, dir,
// pages: [{ href, src, alts, w, h, thumb }] }); this keeps the state (page,
// mode, fit, direction), the keys, the URL and the ♥.

import { settings } from "../core/settings.js";
import { PageLoader } from "../core/pageloader.js";
import { log } from "../core/log.js";
import { toast } from "../view/toast.js";
import { ReaderView } from "../view/reader.js";

/**
 * A URL the page already fetched for the same image path, on any host. The
 * site's own (hidden) reader may have preloaded pages from other image servers
 *: reuse those so they come from the cache.
 */
function fetchedUrl(src) {
  try {
    const path = new URL(src).pathname;
    const hit = performance.getEntriesByType("resource").find((e) => e.initiatorType === "img" && new URL(e.name).pathname === path);
    return hit ? hit.name : null;
  } catch {
    return null;
  }
}

/** Keys the reader always takes, whatever the shortcut settings say. */
const FIXED = new Set([" ", "PageDown", "PageUp", "Home", "End", "Escape", "ArrowUp", "ArrowDown"]);

export class ReaderController {
  constructor(app, route) {
    this.app = app;
    this.route = route;
    this.site = app.site;
    this.dead = false;
  }

  /** Load the page list and show the reader. False if this page has no reader for us. */
  async mount() {
    const { site, route, app } = this;
    let data;
    try {
      data = await site.reader.load(app, route);
    } catch (e) {
      if (this.dead) return false;
      log.warn("reader load failed", e);
      app.fallback(`couldn't read the pages (${e.message || e}).`);
      return false;
    }
    if (this.dead || !data?.pages?.length) return false;
    this.data = data;
    this.mode = settings.get("readerMode") === "strip" ? "strip" : "single";
    this.dir = this.dirSetting();
    this.cur = this.indexFromRoute(route);
    this.loader = new PageLoader(data.pages, {
      preload: Math.max(0, Number(settings.get("readerPreload")) || 0),
      known: fetchedUrl,
      stallMs: site.reader.stallMs || 0,
      makeImage: () => {
        const img = document.createElement("img");
        img.decoding = "async";
        img.alt = "";
        return img;
      },
    });
    this.loader.on("status", ({ i }) => this.view?.onStatus(i));

    this.favAvailable = !!(site.favorites?.set && site.favorites.available?.());
    this.fav = app.favIds ? app.favIds.has(String(route.galleryId)) : false;
    this.offFavs = app.events.on("favs", () => {
      if (this.favBusy || !app.favIds) return;
      this.fav = app.favIds.has(String(route.galleryId));
      this.view?.renderFav();
    });
    if (!app.favIds && this.favAvailable && site.favorites.check) {
      site.favorites
        .check(app, route.galleryId)
        .then((on) => {
          if (on == null || this.dead || this.favBusy) return;
          this.fav = !!on;
          this.view?.renderFav();
        })
        .catch(() => {});
    }

    // Where we stopped last time: offer it when the reader opens at page 1.
    const remember = settings.get("readerRemember");
    const last = remember ? (await app.reading?.load(), app.reading?.get(route.galleryId)) : null;
    if (this.dead) return false;

    document.documentElement.setAttribute("data-hqolb-reader", "");
    this.view = new ReaderView(this);
    this.view.mount();
    this.loader.focus(this.cur);
    const n = data.pages.length;
    if (last && this.cur === 0 && last.page > 1 && last.page < n) {
      // Until it's answered (or a page is turned), keep the saved place: just
      // opening page 1 and leaving mustn't overwrite it.
      this.resumePending = true;
      this.view.offerResume(last.page - 1);
    } else this.saveProgress();
    this.onHide = () => this.saveProgress(true);
    addEventListener("pagehide", this.onHide);

    this.onKey = (e) => this.key(e);
    // Window, capture: before the site's own reader keys (some of them navigate).
    window.addEventListener("keydown", this.onKey, true);
    this.offSettings = settings.on("change", ({ key }) => {
      if (key === "readerDir" || key === "*") {
        this.dir = this.dirSetting();
        this.view.render();
      } else if (key === "readerMode" || key === "readerFit") {
        this.mode = settings.get("readerMode") === "strip" ? "strip" : "single";
        this.view.render();
      } else if (key === "readerPreload") {
        this.loader.preload = Math.max(0, Number(settings.get("readerPreload")) || 0);
        this.loader.pump();
        this.view.render();
      }
    });
    return true;
  }

  destroy() {
    if (this.data && !this.dead) this.saveProgress(true);
    if (this.onHide) removeEventListener("pagehide", this.onHide);
    clearTimeout(this.saveTimer);
    this.dead = true;
    this.loader?.stop();
    this.view?.destroy();
    this.offFavs?.();
    this.offSettings?.();
    if (this.onKey) window.removeEventListener("keydown", this.onKey, true);
    document.documentElement.removeAttribute("data-hqolb-reader");
  }

  dirSetting() {
    const s = settings.get("readerDir");
    return s === "ltr" || s === "rtl" ? s : this.data.dir || "ltr";
  }

  /** The route's page number -> index. */
  indexFromRoute(route) {
    const pages = this.data.pages;
    const href = location.pathname.replace(/\/+$/, "");
    const byHref = pages.findIndex((p) => p.href.replace(/\/+$/, "") === href);
    if (byHref >= 0) return byHref;
    return Math.max(0, Math.min(pages.length - 1, (route.page || 1) - 1));
  }

  fitNow() {
    const f = settings.get("readerFit");
    if (f === "width" || f === "height" || f === "original") return f;
    return this.mode === "strip" ? "width" : "height";
  }

  // ---------- actions ----------

  go(i, { fromScroll = false } = {}) {
    i = Math.max(0, Math.min(this.data.pages.length - 1, Math.round(i)));
    if (Number.isNaN(i)) return;
    if (i === this.cur) {
      this.view.renderPos();
      return;
    }
    this.cur = i;
    this.loader.focus(i);
    this.view.showPage(fromScroll);
    this.view.dropResume();
    this.resumePending = false;
    this.syncUrl();
    this.saveProgress();
  }

  /** Remember the current page (after a short pause, or now). */
  saveProgress(now = false) {
    if (!settings.get("readerRemember") || !this.app.reading || this.resumePending) return;
    clearTimeout(this.saveTimer);
    const write = () => this.app.reading.set(String(this.route.galleryId), this.cur + 1, this.data.pages.length);
    if (now) write();
    else this.saveTimer = setTimeout(write, 800);
  }

  /** Forward (+1) or back (-1) in reading order. */
  step(d) {
    this.go(this.cur + d);
  }

  /** A turn toward the left (-1) or right (+1) side of the screen: depends on direction. */
  side(d) {
    this.step(this.dir === "rtl" ? -d : d);
  }

  /** The left (-1) or right (+1) end of the nav row. */
  edge(d) {
    const toEnd = this.dir === "rtl" ? d < 0 : d > 0;
    this.go(toEnd ? this.data.pages.length - 1 : 0);
  }

  setMode(m) {
    settings.set("readerMode", m); // the settings listener re-renders
  }

  setFit(f) {
    settings.set("readerFit", f);
  }

  setDir(d) {
    settings.set("readerDir", d);
  }

  /** Put the site's own URL for this page in the address bar (replace, not push). */
  syncUrl() {
    const href = this.data.pages[this.cur]?.href;
    if (!href) return;
    const url = new URL(href, location.href);
    if (url.pathname === location.pathname) return;
    // Our own change: the route watcher must not remount for it.
    this.app.expectRoute = url.pathname + url.search;
    try {
      history.replaceState(history.state, "", url.pathname + url.search);
    } catch (e) {
      log.debug("replaceState failed", e);
    }
  }

  async toggleFav() {
    if (this.favBusy || !this.favAvailable) return;
    const want = !this.fav;
    this.favBusy = true;
    this.view.renderFav();
    try {
      const on = await this.app.setFavorite(String(this.route.galleryId), want);
      this.fav = on;
      toast(on ? "Added to favorites" : "Removed from favorites");
    } catch (e) {
      log.warn("favorite failed", e);
      toast(`Favorite not saved: ${e.message || e}`, { bad: true });
    } finally {
      this.favBusy = false;
      if (!this.dead) this.view.renderFav();
    }
  }

  // ---------- keys ----------

  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    // The settings dialog has its own keys.
    if (document.querySelector('hqolb-root[data-kind="dialog"]')) return;
    const path = e.composedPath();
    if (path.some((el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
    const keys = settings.get("shortcuts") ? settings.get("keys") : {};
    const is = (action) => keys[action] && keys[action].toLowerCase() === e.key.toLowerCase();
    const v = this.view;
    const strip = this.mode === "strip";
    let handled = true;
    if (e.key === "Escape") {
      if (!v.grid.hidden) v.toggleGrid(false);
      else location.assign(this.data.gallery);
    } else if (is("next") || e.key === "ArrowRight") this.side(1);
    else if (is("prev") || e.key === "ArrowLeft") this.side(-1);
    else if (e.key === " " || e.key === "PageDown") {
      if (!v.scrollScreen(e.shiftKey && e.key === " " ? -1 : 1) && !strip) this.step(e.shiftKey && e.key === " " ? -1 : 1);
    } else if (e.key === "PageUp") {
      if (!v.scrollScreen(-1) && !strip) this.step(-1);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      v.stage.scrollTop += (e.key === "ArrowDown" ? 1 : -1) * 80;
    } else if (e.key === "Home") this.go(0);
    else if (e.key === "End") this.go(this.data.pages.length - 1);
    else if (is("readerMode")) this.setMode(strip ? "single" : "strip");
    else if (is("readerFit")) {
      const fits = ["width", "height", "original"];
      this.setFit(fits[(fits.indexOf(this.fitNow()) + 1) % fits.length]);
    } else if (is("readerGrid")) v.toggleGrid();
    else if (is("readerBack")) location.assign(this.data.gallery);
    else if (is("view")) this.app.toggleView();
    else if (is("settings")) this.app.openSettings();
    else handled = false;
    // The site's reader is hidden but still listening: it gets no plain keys
    // (sites that turn pages with a full page load).
    e.stopImmediatePropagation();
    if (handled || FIXED.has(e.key)) e.preventDefault();
  }
}
