// The reader: one page at a time or a strip, over the whole window, the same
// on every site. The controller (features/reader.js) owns the state; this
// draws it and reports clicks back.

import { h, clear } from "../core/dom.js";
import { createRoot } from "./root.js";

const BARS_IDLE_MS = 2000;
const BARS_IDLE_TOUCH_MS = 4000; // fingers are slower to reach a bar than a mouse
const CURSOR_IDLE_MS = 2000;
// The bars come back only when the mouse moves into these strips at the top
// and bottom of the window (not on page turns, not in the middle).
const EDGE_TOP_PX = 90;
const EDGE_BOTTOM_PX = 120;
// Touch: a swipe turns the page when it goes this far, mostly sideways.
const SWIPE_PX = 50;
// Swipe up from this close to the bottom to open the page grid; down on the grid closes it.
const GRID_SWIPE_ZONE_PX = 90;
const GRID_SWIPE_PX = 70;
// Strip on a phone: scrolling down hides the bars, scrolling up this far shows them.
const SCROLL_SHOW_PX = 40;
// Single page: how long a page turn may keep the old page up while the new
// one decodes (a big image drawn before it's decoded shows as a blank flash).
const DECODE_WAIT_MS = 400;
const DEFAULT_RATIO = 1.414; // page height / width until the image says
const FITS = ["width", "height", "original"];
const FIT_LABEL = { width: "Fit width", height: "Fit height", original: "Original" };

export class ReaderView {
  /** c: the controller (state: data, cur, mode, fit, dir, fav; actions: go, step, …). */
  constructor(c) {
    this.c = c;
    this.root = createRoot("reader");
    this.root.host.style.cssText = "position:fixed;inset:0;z-index:2147482000;margin:0;";
    this.slots = [];
    this.segs = [];
    this.decodes = new WeakMap(); // img -> decode() promise
    this.singleToken = 0; // the latest single-page render; an older pending swap is dropped
    this.build();
  }

  mount() {
    document.documentElement.append(this.root.host);
    this.render();
    this.poke();
    this.focusStage();
  }

  destroy() {
    clearTimeout(this.idleTimer);
    clearTimeout(this.cursorTimer);
    this.io?.disconnect();
    this.root.host.remove();
  }

  // ---------- build ----------

  build() {
    const c = this.c;
    const n = c.data.pages.length;
    const btn = (text, title, onclick, cls = "") => h("button", { class: `btn ${cls}`, text, title, onclick });

    this.pageInput = h("input", {
      class: "num r-num",
      type: "number",
      min: "1",
      max: String(n),
      title: "Go to page",
      onchange: (e) => c.go(Number(e.target.value) - 1),
      onkeydown: (e) => e.key === "Enter" && this.focusStage(),
    });
    this.heart = h("button", { class: "btn icon r-heart", hidden: true, onclick: () => c.toggleFav() });
    this.top = h(
      "div",
      { class: "r-bar r-top" },
      h("a", { class: "btn", href: c.data.gallery, title: "Back to the gallery (b)", text: "← Gallery" }),
      h("div", { class: "r-title", title: c.data.title, text: c.data.title }),
      this.heart,
      h("span", { class: "r-pos" }, this.pageInput, h("span", { class: "stats", text: ` / ${n}` })),
      btn("⚙", "Settings (s)", () => c.app.openSettings(), "icon"),
    );

    this.navFirst = btn("«", "", () => c.edge(-1), "icon");
    this.navPrev = btn("‹", "", () => c.side(-1), "icon");
    this.navNext = btn("›", "", () => c.side(1), "icon");
    this.navLast = btn("»", "", () => c.edge(1), "icon");
    this.slider = h("input", { class: "r-slider", type: "range", min: "1", max: String(n), oninput: (e) => c.go(Number(e.target.value) - 1) });
    this.track = h("div", { class: "r-track", title: "Loaded pages" });
    for (let i = 0; i < n; i++) this.segs.push(this.track.appendChild(h("i")));
    this.chip = h("span", { class: "r-chip", title: "Pages loaded ahead" });
    this.modeBtn = btn("", "Single page / strip (m)", () => c.setMode(c.mode === "single" ? "strip" : "single"));
    this.fitBtn = btn("", "Fit (f)", () => c.setFit(FITS[(FITS.indexOf(c.fitNow()) + 1) % FITS.length]));
    this.dirBtn = btn("", "Reading direction", () => c.setDir(c.dir === "rtl" ? "ltr" : "rtl"));
    this.bottom = h(
      "div",
      { class: "r-bar r-bottom" },
      h("div", { class: "r-nav" }, this.navFirst, this.navPrev, h("div", { class: "r-slide" }, this.slider, this.track), this.navNext, this.navLast),
      this.chip,
      h("div", { class: "r-opts" }, this.modeBtn, this.fitBtn, this.dirBtn, btn("▦", "Page grid (g)", () => this.toggleGrid(), "icon")),
    );
    this.edgeLine = h("div", { class: "r-edge" });
    // Focusable, and focused on open: with the site's page hidden, Firefox
    // drops key presses after a click on the page unless something visible
    // has the focus.
    this.stage = h("div", { class: "r-stage", tabindex: "-1", onclick: (e) => this.onStageClick(e) });
    this.stage.addEventListener("scroll", () => this.onScroll(), { passive: true });
    this.grid = h("div", { class: "r-grid", hidden: true, onclick: (e) => e.target === this.grid && this.toggleGrid(false) });

    this.el = h("div", { class: "reader" }, this.stage, this.top, this.bottom, this.edgeLine, this.grid);
    for (const bar of [this.top, this.bottom]) {
      bar.addEventListener("mouseenter", () => (this.overBars = true));
      bar.addEventListener("mouseleave", () => (this.overBars = false));
    }
    this.el.addEventListener("mousemove", (e) => this.onMouseMove(e));
    // A click on something that can't take the focus (a bar's background, the
    // grid) would leave it on the hidden page: keep it in the reader.
    this.el.addEventListener("mousedown", (e) => {
      if (!e.composedPath().some((el) => el instanceof HTMLElement && (el.tabIndex >= 0 || el === this.stage))) setTimeout(() => this.focusStage());
    });
    // Touch: swipes on the stage and the grid; a finger on a bar keeps the bars.
    this.el.addEventListener("touchstart", (e) => this.onTouchStart(e), { passive: true });
    this.el.addEventListener("touchmove", (e) => this.onTouchMove(e), { passive: true });
    this.el.addEventListener("touchend", (e) => this.onTouchEnd(e), { passive: true });
    this.el.addEventListener("touchcancel", () => this.onTouchCancel(), { passive: true });
    this.root.body.append(this.el);
  }

  // ---------- bars ----------

  onMouseMove(e) {
    // Touch screens send a mousemove with each tap: that isn't a mouse.
    if (performance.now() - (this.touchAt || -1e9) < 800) return;
    this.touchMode = false;
    // The pointer hides when the mouse is still, not when the bars hide.
    this.el.classList.remove("still");
    clearTimeout(this.cursorTimer);
    this.cursorTimer = setTimeout(() => this.el.classList.add("still"), CURSOR_IDLE_MS);
    const h = this.el.clientHeight;
    if (e.clientY <= EDGE_TOP_PX || e.clientY >= h - EDGE_BOTTOM_PX || this.overBars) this.poke();
  }

  /** Show the bars, and hide them again after a while without input. */
  poke() {
    this.el.classList.remove("idle");
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.overBars || this.holdingBar || !this.grid.hidden || this.root.shadow.activeElement === this.pageInput) return this.poke();
      this.el.classList.add("idle");
    }, this.touchMode ? BARS_IDLE_TOUCH_MS : BARS_IDLE_MS);
  }

  toggleBars() {
    if (this.el.classList.contains("idle")) this.poke();
    else {
      clearTimeout(this.idleTimer);
      this.el.classList.add("idle");
    }
  }

  focusStage() {
    this.stage.focus({ preventScroll: true });
  }

  // ---------- touch ----------

  /** The page is pinch-zoomed in: swipes and side taps are for panning then. */
  zoomed() {
    return (window.visualViewport?.scale || 1) > 1.05;
  }

  onTouchStart(e) {
    this.touchAt = performance.now();
    this.touchMode = true;
    const path = e.composedPath();
    this.holdingBar = path.includes(this.top) || path.includes(this.bottom);
    if (e.touches.length !== 1) {
      this.gesture = null; // two fingers: a pinch, never a swipe
      return;
    }
    const t = e.touches[0];
    const where = path.includes(this.grid) ? "grid" : path.includes(this.stage) ? "stage" : null;
    const s = this.stage;
    this.gesture = where && {
      where,
      x: t.clientX,
      y: t.clientY,
      dx: 0,
      dy: 0,
      // Swipes turn only once the page can't scroll further that way.
      left: s.scrollLeft <= 1,
      right: s.scrollLeft >= s.scrollWidth - s.clientWidth - 1,
      bottom: s.scrollTop >= s.scrollHeight - s.clientHeight - 1,
      gridTop: this.grid.scrollTop <= 0,
    };
  }

  onTouchMove(e) {
    const g = this.gesture;
    if (!g) return;
    if (e.touches.length !== 1) return void (this.gesture = null);
    g.dx = e.touches[0].clientX - g.x;
    g.dy = e.touches[0].clientY - g.y;
  }

  onTouchEnd(e) {
    this.touchAt = performance.now();
    if (this.holdingBar && !e.touches.length) {
      this.holdingBar = false;
      this.poke(); // the full wait again from when the finger left the bar
    }
    const g = this.gesture;
    this.gesture = null;
    if (!g || e.touches.length || this.zoomed()) return;
    const { dx, dy } = g;
    const sideways = Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5;
    const vertical = Math.abs(dy) >= GRID_SWIPE_PX && Math.abs(dy) > Math.abs(dx) * 1.5;
    if (g.where === "grid") {
      if (vertical && dy > 0 && g.gridTop) this.toggleGrid(false);
      return;
    }
    if (sideways && (dx < 0 ? g.right : g.left)) {
      this.swipedAt = performance.now(); // no tap-zone click after a swipe
      this.c.side(dx < 0 ? 1 : -1); // the finger pulls the next page in from that side
    } else if (vertical && dy < 0 && g.bottom && g.y >= this.el.clientHeight - GRID_SWIPE_ZONE_PX) {
      this.swipedAt = performance.now();
      this.toggleGrid(true);
    }
  }

  onTouchCancel() {
    this.gesture = null;
    this.holdingBar = false;
  }

  /** Strip on a touch screen: bars hide while reading down, come back on a scroll up. */
  scrollBars() {
    const top = this.stage.scrollTop;
    const last = this.lastTop ?? top;
    this.lastTop = top;
    if (!this.touchMode || this.scrolling || this.c.mode !== "strip") return;
    const d = top - last;
    if (d > 0) {
      this.upBy = 0;
      if (d > 4 && !this.el.classList.contains("idle") && !this.holdingBar) {
        clearTimeout(this.idleTimer);
        this.el.classList.add("idle");
      }
    } else if (d < 0) {
      this.upBy = (this.upBy || 0) - d;
      if (this.upBy >= SCROLL_SHOW_PX) {
        this.upBy = 0;
        this.poke();
      }
    }
  }

  // ---------- render ----------

  /** Everything that depends on mode / fit / direction. */
  render() {
    const c = this.c;
    this.el.dataset.mode = c.mode;
    this.el.dataset.fit = c.fitNow();
    this.el.dataset.dir = c.dir;
    this.modeBtn.textContent = c.mode === "single" ? "Single" : "Strip";
    this.fitBtn.textContent = FIT_LABEL[c.fitNow()];
    this.dirBtn.textContent = c.dir === "rtl" ? "RTL" : "LTR";
    this.dirBtn.title = c.dir === "rtl" ? "Right to left: click to read left to right" : "Left to right: click to read right to left";
    // In RTL the nav row is mirrored: "next" sits on the left.
    const rtl = c.dir === "rtl";
    this.slider.dir = rtl ? "rtl" : "ltr";
    this.track.dir = rtl ? "rtl" : "ltr";
    this.navFirst.title = rtl ? "Last page (End)" : "First page (Home)";
    this.navLast.title = rtl ? "First page (Home)" : "Last page (End)";
    this.navPrev.title = rtl ? "Next page" : "Previous page";
    this.navNext.title = rtl ? "Previous page" : "Next page";
    this.buildStage();
    this.renderPos();
    this.renderFav();
    for (let i = 0; i < this.segs.length; i++) this.renderSeg(i);
    this.renderChip();
  }

  buildStage() {
    const c = this.c;
    this.io?.disconnect();
    clear(this.stage);
    this.slots = [];
    if (c.mode === "single") {
      this.single = h("div", { class: "r-page" });
      this.stage.append(this.single);
      this.renderSingle();
      return;
    }
    const strip = h("div", { class: "r-strip" });
    this.io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) c.loader.want(Number(e.target.dataset.i));
      },
      { root: this.stage, rootMargin: "100% 0px" },
    );
    c.data.pages.forEach((p, i) => {
      const slot = h("div", { class: "r-slot", dataset: { i: String(i) } }, h("span", { class: "r-num-label", text: String(i + 1) }));
      this.sizeSlot(slot, p);
      this.slots.push(slot);
      strip.append(slot);
      this.io.observe(slot);
      this.fillSlot(i);
    });
    this.stage.append(strip);
    requestAnimationFrame(() => this.scrollToSlot(c.cur));
  }

  sizeSlot(slot, p) {
    slot.style.aspectRatio = p.w && p.h ? `${p.w} / ${p.h}` : `1 / ${DEFAULT_RATIO}`;
    if (p.w) slot.style.setProperty("--w", `${p.w}px`);
  }

  /** Put page i's image (and its loading / error state) in its strip slot. */
  fillSlot(i) {
    const slot = this.slots[i];
    if (!slot) return;
    const img = this.c.loader.image(i);
    if (img && img.parentNode !== slot) slot.append(img);
    slot.dataset.status = this.c.loader.status(i);
    slot.querySelector(".r-fail")?.remove();
    if (slot.dataset.status === "error") slot.append(this.failBox(i));
  }

  /** Decode an image ahead of drawing it; the same promise for each image. */
  decode(img) {
    let p = this.decodes.get(img);
    if (!p) {
      p = img.decode ? img.decode().catch(() => {}) : Promise.resolve();
      this.decodes.set(img, p);
    }
    return p;
  }

  /** Decode the pages next to the current one, so turning to them doesn't flash. */
  decodeNear() {
    const c = this.c;
    if (c.mode !== "single") return;
    for (const i of [c.cur + 1, c.cur - 1]) {
      const img = c.loader.image(i);
      if (img && c.loader.status(i) === "ok") this.decode(img);
    }
  }

  renderSingle(resetScroll = false) {
    if (!this.single) return;
    const c = this.c;
    const token = ++this.singleToken;
    const img = c.loader.image(c.cur);
    const shown = this.single.querySelector(":scope > img");
    // Turning to a loaded page: keep the old page up until the new one is
    // decoded (or a short wait is over), so it never flashes blank.
    if (img && shown && shown !== img && c.loader.status(c.cur) === "ok") {
      const wait = new Promise((r) => setTimeout(r, DECODE_WAIT_MS));
      Promise.race([this.decode(img), wait]).then(() => token === this.singleToken && this.fillSingle(resetScroll));
      return;
    }
    this.fillSingle(resetScroll);
  }

  fillSingle(resetScroll) {
    const c = this.c;
    clear(this.single);
    const i = c.cur;
    const img = c.loader.image(i);
    const status = c.loader.status(i);
    this.single.dataset.status = status;
    if (img) this.single.append(img);
    if (status === "loading") this.single.append(h("div", { class: "r-wait", text: `Loading page ${i + 1}…` }));
    if (status === "error") this.single.append(this.failBox(i));
    if (resetScroll) {
      this.stage.scrollTop = 0;
      this.stage.scrollLeft = c.dir === "rtl" ? this.stage.scrollWidth : 0;
    }
  }

  failBox(i) {
    return h(
      "div",
      { class: "r-fail" },
      h("div", { text: `Page ${i + 1} didn't load.` }),
      h("button", {
        class: "btn primary",
        text: "Retry",
        onclick: (e) => {
          e.stopPropagation();
          this.c.loader.retry(i);
        },
      }),
    );
  }

  renderPos() {
    const c = this.c;
    if (this.root.shadow.activeElement !== this.pageInput) this.pageInput.value = String(c.cur + 1);
    this.slider.value = String(c.cur + 1);
    this.renderChip();
    this.markGrid();
  }

  renderFav() {
    const { fav, favBusy, favAvailable } = this.c;
    this.heart.hidden = !favAvailable;
    this.heart.textContent = fav ? "♥" : "♡";
    this.heart.classList.toggle("on", !!fav);
    this.heart.classList.toggle("busy", !!favBusy);
    this.heart.disabled = !!favBusy;
    this.heart.title = favBusy ? "Saving…" : fav ? "In your favorites: click to remove" : "Add to favorites";
  }

  renderSeg(i) {
    const s = this.c.loader.status(i);
    this.segs[i].className = s === "ok" ? "ok" : s === "loading" ? "load" : s === "error" ? "err" : "";
  }

  renderChip() {
    const { loaded, failed, total } = this.c.loader.ahead(this.c.cur);
    const done = loaded === total;
    this.chip.textContent = total ? `▾ ${loaded}/${total}${failed ? ` · ${failed}!` : ""}` : "▾ end";
    this.chip.className = `r-chip${done ? " done" : ""}${failed ? " bad" : ""}`;
    this.chip.title = total ? `${loaded} of the next ${total} pages loaded${failed ? `, ${failed} failed` : ""}` : "Last page";
    const pct = total ? (loaded / total) * 100 : 100;
    this.edgeLine.style.setProperty("--p", `${pct}%`);
    this.edgeLine.classList.toggle("done", done);
  }

  /** A page's load state changed. */
  onStatus(i) {
    this.renderSeg(i);
    this.renderChip();
    const p = this.c.data.pages[i];
    const img = this.c.loader.image(i);
    // Pages without a known size: take it from the image, and keep
    // the view still if a slot above the current page changes height.
    if (img?.naturalWidth && !p.w) {
      p.w = img.naturalWidth;
      p.h = img.naturalHeight;
      const slot = this.slots[i];
      if (slot) {
        const before = slot.offsetHeight;
        this.sizeSlot(slot, p);
        if (slot.offsetTop < this.stage.scrollTop) this.stage.scrollTop += slot.offsetHeight - before;
      }
    }
    if (this.c.mode === "single" && i === this.c.cur) this.renderSingle();
    if (this.c.mode === "single" && Math.abs(i - this.c.cur) === 1) this.decodeNear();
    if (this.c.mode === "strip") this.fillSlot(i);
    this.gridThumb(i);
  }

  // ---------- continue where you stopped ----------

  offerResume(i) {
    this.dropResume();
    this.resume = h(
      "div",
      { class: "r-resume" },
      h("button", {
        class: "btn primary",
        text: `Continue at page ${i + 1}`,
        onclick: (e) => {
          e.stopPropagation();
          this.c.go(i);
        },
      }),
      h("button", {
        class: "btn icon",
        text: "×",
        title: "Start from page 1",
        onclick: (e) => {
          e.stopPropagation();
          this.dropResume();
          this.c.resumePending = false;
          this.c.saveProgress();
        },
      }),
    );
    this.el.append(this.resume);
    this.resumeTimer = setTimeout(() => this.dropResume(), 15000);
  }

  dropResume() {
    clearTimeout(this.resumeTimer);
    this.resume?.remove();
    this.resume = null;
  }

  // ---------- moving ----------

  /** The controller moved to page cur. fromScroll: the strip scrolled there itself. */
  showPage(fromScroll = false) {
    const c = this.c;
    if (c.mode === "single") {
      this.renderSingle(true);
      this.decodeNear();
    } else if (!fromScroll) this.scrollToSlot(c.cur);
    this.renderPos();
  }

  scrollToSlot(i) {
    const slot = this.slots[i];
    if (!slot) return;
    this.scrolling = true;
    this.stage.scrollTop = slot.offsetTop;
    requestAnimationFrame(() => (this.scrolling = false));
  }

  /** Strip: the page at the middle of the screen is the current one. */
  onScroll() {
    this.scrollBars();
    if (this.c.mode !== "strip" || this.scrolling || this.scrollRaf) return;
    this.scrollRaf = requestAnimationFrame(() => {
      this.scrollRaf = 0;
      const mid = this.stage.scrollTop + this.stage.clientHeight / 2;
      let lo = 0;
      let hi = this.slots.length - 1;
      while (lo < hi) {
        const m = (lo + hi + 1) >> 1;
        if (this.slots[m].offsetTop <= mid) lo = m;
        else hi = m - 1;
      }
      if (lo !== this.c.cur) this.c.go(lo, { fromScroll: true });
    });
  }

  /** Scroll the stage by a screen; false if it was already at that end. */
  scrollScreen(dir) {
    const s = this.stage;
    const before = s.scrollTop;
    const max = s.scrollHeight - s.clientHeight;
    if ((dir > 0 && before >= max - 2) || (dir < 0 && before <= 2)) return false;
    s.scrollTop = before + dir * s.clientHeight * 0.9;
    return true;
  }

  onStageClick(e) {
    if (e.composedPath().some((el) => el instanceof HTMLElement && /^(BUTTON|A|INPUT)$/.test(el.tagName))) return;
    if (performance.now() - (this.swipedAt || -1e9) < 300) return;
    // Zoomed in on a phone: a tap is part of looking around, not a page turn.
    if (this.zoomed() && this.touchMode) return this.toggleBars();
    if (this.c.mode !== "single") return this.toggleBars();
    const x = e.clientX / this.stage.clientWidth;
    if (x < 1 / 3) this.c.side(-1);
    else if (x > 2 / 3) this.c.side(1);
    else this.toggleBars();
  }

  // ---------- page grid ----------

  toggleGrid(show = this.grid.hidden) {
    if (show && !this.grid.firstChild) this.buildGrid();
    this.grid.hidden = !show;
    if (!show) this.focusStage();
    if (show) {
      this.markGrid();
      this.gridItems[this.c.cur]?.scrollIntoView({ block: "center" });
    }
    this.poke();
  }

  buildGrid() {
    const c = this.c;
    this.gridItems = c.data.pages.map((p, i) => {
      const img = h("img", { loading: "lazy", decoding: "async", alt: "", src: p.thumb || p.src });
      if (!p.thumb && p.alts?.length) img.addEventListener("error", () => img.src !== p.alts[0] && (img.src = p.alts[0]), { once: true });
      return h(
        "a",
        {
          class: "r-thumb",
          href: p.href,
          dataset: { i: String(i) },
          onclick: (e) => {
            e.preventDefault();
            this.toggleGrid(false);
            c.go(i);
          },
        },
        img,
        h("span", { text: String(i + 1) }),
      );
    });
    this.grid.append(h("div", { class: "r-grid-in" }, this.gridItems));
    this.gridItems.forEach((_, i) => this.gridThumb(i));
  }

  gridThumb(i) {
    this.gridItems?.[i]?.classList.toggle("ok", this.c.loader.status(i) === "ok");
  }

  markGrid() {
    if (!this.gridItems || this.grid.hidden) return;
    this.gridItems.forEach((a, i) => a.classList.toggle("cur", i === this.c.cur));
  }
}
