// Lightbox controller: click a card to view the post over the list, ← → through
// the posts shown (the next page loads at the end), Esc or Back closes.
// Posts the list gave without a file (HTML lists) get their info fetched first.

import { settings } from "../core/settings.js";
import { log } from "../core/log.js";
import { LightboxView } from "../view/lightbox.js";

const FITS = ["contain", "width", "original"];

export function initLightbox(app) {
  /** Open on a card's post. False when the lightbox is off (the link opens normally). */
  app.openLightbox = (controller, id) => {
    if (!settings.get("lightbox")) return false;
    app.lightbox?.close();
    app.lightbox = new Lightbox(app, controller, String(id));
    return true;
  };
}

class Lightbox {
  constructor(app, controller, id) {
    this.app = app;
    this.ctl = controller;
    this.ids = controller.view.visibleIds();
    if (!this.ids.includes(id)) this.ids.push(id);
    this.index = this.ids.indexOf(id);
    this.view = new LightboxView(this);
    document.documentElement.setAttribute("data-hqolb-lightbox", "");

    this.offStore = controller.store.on("update", (it) => {
      if (it.id === this.ids[this.index]) this.view.render();
    });
    this.onKey = (e) => this.key(e);
    // Window, capture: before the list's own shortcuts and the site's keys.
    window.addEventListener("keydown", this.onKey, true);
    // Back closes the lightbox instead of leaving the page.
    history.pushState({ ...(history.state || {}), hqolbLightbox: true }, "");
    this.pushed = true;
    this.onPop = () => {
      this.pushed = false;
      this.close();
    };
    window.addEventListener("popstate", this.onPop);
    this.show();
  }

  get count() {
    return this.ids.length;
  }

  /** More pages to load after the last post shown. */
  get more() {
    const { area, store } = this.ctl;
    return !!area.paginate && store.pageLoaded < store.pageMax;
  }

  item() {
    return this.ctl.store.items.get(this.ids[this.index]);
  }

  classify(it) {
    return this.app.filter.classify(it);
  }

  isMarked(t) {
    return this.app.filter.isMarked(t);
  }

  isHidden(t) {
    return this.app.filter.isHidden(t);
  }

  searchHref(t) {
    return this.app.site.searchHref?.(t.name) || "#";
  }

  /** Make sure a post has its file and tags: fetch its info (now, or ahead at a lower priority). */
  ensure(it, priority) {
    if (it && this.app.site.needsInfo(it) && it.status !== "error") this.ctl.needInfo(it, priority, true);
  }

  show() {
    const it = this.item();
    if (!it) return this.close();
    this.ensure(it, 100);
    this.view.render();
    this.preload();
    // Opening a post here counts as seeing it.
    const gap = Math.max(0, Number(settings.get("seenHours")) || 0) * 3600 * 1000;
    this.app.seen
      ?.visit(it.id, gap)
      .then((rec) => settings.get("showSeen") && rec && this.ctl.store.items.has(it.id) && this.ctl.store.update(it.id, { seen: rec.n }))
      .catch((e) => log.debug("seen failed", e));
  }

  /** Load the next posts' images (and info) ahead. */
  preload() {
    const n = Math.max(0, Number(settings.get("lightboxPreload")) || 0);
    for (let k = 1; k <= n; k++) {
      const it = this.ctl.store.items.get(this.ids[this.index + k]);
      if (!it) break;
      this.ensure(it, 60 - k);
      const src = it.media === "video" ? null : it.sample || it.file;
      if (src) new Image().src = src;
    }
  }

  async go(i) {
    if (i < 0) return;
    if (i >= this.count) {
      if (!this.more || this.loading) return;
      this.loading = true;
      await this.ctl.loadMore(1);
      this.loading = false;
      if (this.dead) return;
      const ids = this.ctl.view.visibleIds();
      // Keep our order; add what the new page brought.
      for (const id of ids) if (!this.ids.includes(id)) this.ids.push(id);
      if (i >= this.count) {
        this.view.render();
        return;
      }
    }
    this.index = i;
    this.show();
  }

  step(d) {
    this.go(this.index + d);
  }

  cycleFit() {
    const f = settings.get("lightboxFit");
    settings.set("lightboxFit", FITS[(FITS.indexOf(f) + 1) % FITS.length]);
    this.view.render();
  }

  toggleInfo() {
    settings.set("lightboxInfo", !settings.get("lightboxInfo"));
    this.view.render();
  }

  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('hqolb-root[data-kind="dialog"]')) return;
    const path = e.composedPath();
    if (path.some((el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
    const keys = settings.get("shortcuts") ? settings.get("keys") : {};
    const is = (a) => keys[a] && keys[a].toLowerCase() === e.key.toLowerCase();
    // Space and arrows stay with a focused video's controls.
    const inVideo = path.some((el) => el instanceof HTMLVideoElement);
    let handled = true;
    if (e.key === "Escape") this.close();
    else if (!inVideo && (e.key === "ArrowRight" || is("next"))) this.step(1);
    else if (!inVideo && (e.key === "ArrowLeft" || is("prev"))) this.step(-1);
    else if (e.key === "Home") this.go(0);
    else if (e.key === "End") this.go(this.count - 1);
    else if (is("lbFit")) this.cycleFit();
    else if (is("lbInfo")) this.toggleInfo();
    else if (is("lbPost")) location.assign(this.item().url);
    else if (is("settings")) this.app.openSettings();
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if (!inVideo && e.key.length === 1) e.stopImmediatePropagation(); // list shortcuts stay off while open
  }

  close() {
    if (this.dead) return;
    this.dead = true;
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("popstate", this.onPop);
    this.offStore?.();
    this.view.destroy();
    document.documentElement.removeAttribute("data-hqolb-lightbox");
    if (this.pushed) history.back();
    // Leave the list where the last post shown is.
    this.ctl.view.cards.get(this.ids[this.index])?.el.scrollIntoView({ block: "nearest" });
    if (this.app.lightbox === this) this.app.lightbox = null;
  }
}
