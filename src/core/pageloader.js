// Loads the reader's page images: the current page first, then the next
// `preload` pages, then the one before; a few at a time. Each page tries its
// `src`, then its `alts`. Image hosts aren't the rate-limited APIs, so this
// doesn't go through the request queue.

import { Emitter } from "./events.js";

export const MAX_ACTIVE = 3;

export class PageLoader extends Emitter {
  /**
   * pages: [{ src, alts? }]. makeImage() -> an object with src/onload/onerror
   * (an HTMLImageElement in the page; a fake in tests).
   */
  constructor(pages, { preload = 30, maxActive = MAX_ACTIVE, makeImage, known, stallMs = 0, timers = globalThis } = {}) {
    super();
    this.pages = pages;
    this.preload = preload;
    this.maxActive = maxActive;
    this.makeImage = makeImage || (() => new Image());
    // known(url) -> a URL already fetched for the same image (another host), or null.
    this.known = known || (() => null);
    // A URL still loading after stallMs moves on to the next one (0 = wait).
    this.stallMs = stallMs;
    this.timers = timers;
    this.state = pages.map(() => ({ status: "idle", img: null, tries: 0 }));
    this.cur = 0;
    this.active = 0;
    this.stopped = false;
  }

  /** Page indexes in the order they should load, from page `cur`. */
  order(cur = this.cur) {
    const n = this.pages.length;
    const out = [cur];
    for (let i = cur + 1; i <= Math.min(n - 1, cur + this.preload); i++) out.push(i);
    if (cur > 0) out.push(cur - 1);
    return out;
  }

  focus(cur) {
    this.cur = Math.max(0, Math.min(this.pages.length - 1, cur));
    this.pump();
  }

  /** Make sure page i loads (strip mode: pages scrolled into view). */
  want(i) {
    if (this.state[i]?.status === "idle") this.start(i);
  }

  pump() {
    if (this.stopped) return;
    for (const i of this.order()) {
      const st = this.state[i];
      if (st.status !== "idle") continue;
      // The current page never waits behind preloads.
      if (this.active >= this.maxActive && i !== this.cur) break;
      this.start(i);
    }
  }

  start(i) {
    const st = this.state[i];
    const page = this.pages[i];
    const urls = [page.src, ...(page.alts || [])].filter(Boolean);
    const seen = this.known(page.src);
    if (seen && !urls.includes(seen)) urls.unshift(seen);
    else if (seen) urls.unshift(...urls.splice(urls.indexOf(seen), 1));
    const img = st.img || this.makeImage();
    st.img = img;
    st.status = "loading";
    this.active++;
    this.emit("status", { i, status: "loading" });
    let timer = null;
    const arm = () => {
      this.timers.clearTimeout(timer);
      if (this.stallMs && st.tries < urls.length - 1) timer = this.timers.setTimeout(() => img.onerror(), this.stallMs);
    };
    const done = (status) => {
      this.timers.clearTimeout(timer);
      this.active--;
      st.status = status;
      this.emit("status", { i, status });
      this.pump();
    };
    img.onload = () => done("ok");
    img.onerror = () => {
      st.tries++;
      if (st.tries < urls.length) {
        img.src = urls[st.tries];
        arm();
      } else done("error");
    };
    st.tries = 0;
    img.src = urls[0];
    arm();
  }

  /** Try a failed page again from its first URL. */
  retry(i) {
    const st = this.state[i];
    if (st?.status !== "error") return;
    st.status = "idle";
    this.start(i);
  }

  status(i) {
    return this.state[i]?.status || "idle";
  }

  image(i) {
    return this.state[i]?.img || null;
  }

  /** The preload window after page `cur`: { loaded, failed, total }. */
  ahead(cur = this.cur) {
    let loaded = 0;
    let failed = 0;
    let total = 0;
    for (let i = cur + 1; i <= Math.min(this.pages.length - 1, cur + this.preload); i++) {
      total++;
      const s = this.state[i].status;
      if (s === "ok") loaded++;
      else if (s === "error") failed++;
    }
    return { loaded, failed, total };
  }

  stop() {
    this.stopped = true;
  }
}
