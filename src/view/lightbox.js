// Lightbox view: one post over the list, full window. The controller
// (features/lightbox.js) gives the posts and handles the keys; this draws the
// post (image or video), the bar and the tags panel, and turns on swipes.

import { h, clear } from "../core/dom.js";
import { createRoot } from "./root.js";
import { settings } from "../core/settings.js";
import { fmtDuration, fmtSize, RATINGS, resClass } from "../core/media.js";
import { highlightBadge } from "./badge.js";

const NS_ORDER = ["artist", "copyright", "character", "general", "tag", "meta"];
const FITS = ["contain", "width", "original"];
const FIT_LABEL = { contain: "Fit", width: "Fit width", original: "Original" };
const SWIPE_PX = 50;

export class LightboxView {
  /** c: the controller ({ item(), index, count, more, go(), close(), … }). */
  constructor(c) {
    this.c = c;
    this.root = createRoot("lightbox");
    this.root.host.style.cssText = "position:fixed;inset:0;z-index:2147483000;";
    this.build();
    document.documentElement.append(this.root.host);
  }

  destroy() {
    this.stopMedia();
    this.root.host.remove();
  }

  build() {
    const c = this.c;
    this.pos = h("span", { class: "lb-pos" });
    this.fitBtn = h("button", { class: "btn", title: "Change fit (f)", onclick: () => c.cycleFit() });
    this.infoBtn = h("button", { class: "btn", text: "Tags", title: "Tags and details (i)", onclick: () => c.toggleInfo() });
    this.postLink = h("a", { class: "btn", text: "Post page ↗", title: "Open the post page (p)" });
    this.fileLink = h("a", { class: "btn", text: "Original", target: "_blank", rel: "noopener noreferrer", title: "The original file in a new tab" });
    this.bar = h(
      "div",
      { class: "lb-bar" },
      this.pos,
      h("span", { class: "grow" }),
      this.fitBtn,
      this.infoBtn,
      this.fileLink,
      this.postLink,
      h("button", { class: "btn", text: "✕", title: "Close (Esc)", onclick: () => c.close() }),
    );
    this.media = h("div", { class: "lb-media" });
    this.stage = h("div", { class: "lb-stage" }, this.media);
    // Click the empty area around the post: close. Side arrows turn.
    this.stage.addEventListener("click", (e) => {
      if (e.target === this.stage || e.target === this.media) c.close();
    });
    this.prevBtn = h("button", { class: "lb-nav prev", text: "‹", title: "Previous (←)", onclick: () => c.step(-1) });
    this.nextBtn = h("button", { class: "lb-nav next", text: "›", title: "Next (→)", onclick: () => c.step(1) });
    this.info = h("div", { class: "lb-info" });
    this.el = h("div", { class: "lb" }, this.bar, h("div", { class: "lb-main" }, this.stage, this.info), this.prevBtn, this.nextBtn);
    this.root.body.append(this.el);
    this.touch();
  }

  /** Swipe left / right turns (not while zoomed in or when the post scrolls that way). */
  touch() {
    let start = null;
    this.stage.addEventListener(
      "touchstart",
      (e) => {
        start = e.touches.length === 1 && (!window.visualViewport || window.visualViewport.scale <= 1.01) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      },
      { passive: true },
    );
    this.stage.addEventListener("touchend", (e) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      start = null;
      if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const s = this.stage;
      if (dx < 0 && s.scrollLeft + s.clientWidth < s.scrollWidth - 2) return;
      if (dx > 0 && s.scrollLeft > 2) return;
      this.c.step(dx < 0 ? 1 : -1);
    });
  }

  stopMedia() {
    const v = this.media.querySelector("video");
    if (v) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
  }

  /** Draw the current post (again: its info may have just arrived). */
  render() {
    const c = this.c;
    const it = c.item();
    if (!it) return;
    this.pos.textContent = `${c.index + 1} / ${c.count}${c.more ? "+" : ""} · #${it.id}`;
    this.prevBtn.hidden = c.index <= 0;
    this.nextBtn.hidden = c.index >= c.count - 1 && !c.more;
    this.postLink.href = it.url;
    this.fileLink.href = it.file || it.url;
    this.fileLink.hidden = !it.file;
    const fit = settings.get("lightboxFit");
    this.fitBtn.textContent = FIT_LABEL[fit] || FIT_LABEL.contain;
    this.el.dataset.fit = FITS.includes(fit) ? fit : "contain";
    this.el.classList.toggle("with-info", !!settings.get("lightboxInfo"));
    this.renderMedia(it);
    this.renderInfo(it);
  }

  renderMedia(it) {
    const src = it.media === "video" ? it.file : it.sample || it.file;
    const key = `${it.id}|${src || ""}|${it.media}`;
    if (this.mediaKey === key) return;
    this.mediaKey = key;
    this.stopMedia();
    clear(this.media);
    this.stage.scrollTo(0, 0);
    if (!src) {
      // The file isn't known yet (lists without file info): the thumbnail, then the post when it comes.
      this.media.append(
        it.thumb ? h("img", { class: "lb-img wait", src: it.thumb, alt: "" }) : null,
        h("div", { class: "lb-wait" }, h("span", { class: "spin" }), it.status === "error" ? `Couldn't load: ${it.error || "failed"}` : "Loading the post…"),
      );
      return;
    }
    if (it.media === "video") {
      const v = h("video", { class: "lb-img", src, controls: true, playsinline: true, poster: it.thumb || null });
      v.loop = !!settings.get("videoLoop");
      v.volume = Math.max(0, Math.min(1, (Number(settings.get("videoVolume")) || 0) / 100));
      if (settings.get("videoAutoplay")) v.autoplay = true;
      this.media.append(v);
    } else {
      const img = h("img", { class: "lb-img", alt: "", decoding: "async" });
      // The thumbnail until the full image is there.
      if (it.thumb) {
        img.src = it.thumb;
        img.classList.add("wait");
        const full = new Image();
        full.onload = () => {
          if (this.mediaKey !== key) return;
          img.src = src;
          img.classList.remove("wait");
        };
        full.onerror = () => {
          if (this.mediaKey !== key) return;
          img.src = src; // let the <img> show its own error
          img.classList.remove("wait");
        };
        full.src = src;
      } else img.src = src;
      this.media.append(img);
    }
  }

  renderInfo(it) {
    const box = clear(this.info);
    if (!settings.get("lightboxInfo")) return;
    const cls = this.c.classify(it);
    const meta = [
      it.width && it.height && `${it.width} × ${it.height} (${resClass(it.width, it.height)})`,
      it.ext && it.ext.toUpperCase(),
      it.media === "video" && fmtDuration(it.duration),
      fmtSize(it.fileSize),
      it.rating && RATINGS[it.rating],
      it.score != null && `score ${it.score}`,
      it.favorites != null && `♥ ${it.favorites.toLocaleString()}`,
      it.seen && `seen ${it.seen}×`,
      it.date && it.date.slice(0, 10),
    ].filter(Boolean);
    box.append(h("div", { class: "lb-meta", text: meta.join(" · ") }));
    if (it.source) {
      const isUrl = /^https?:\/\//.test(it.source);
      box.append(h("div", { class: "lb-src" }, "Source: ", isUrl ? h("a", { href: it.source, target: "_blank", rel: "noopener noreferrer", text: it.source.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60) }) : it.source));
    }
    const chips = [...cls.blocked.map((w) => highlightBadge(w, { hide: true })), ...cls.highlights.map((w) => highlightBadge(w, { off: !cls.markedHighlights.includes(w) }))];
    if (chips.length) box.append(h("div", { class: "lb-chips" }, chips));
    if (it.tags == null) {
      box.append(h("div", { class: "muted", text: "Loading tags…" }));
      return;
    }
    const groups = new Map();
    for (const t of it.tags) {
      const ns = !t.ns || t.ns === "tags" ? "tag" : t.ns;
      if (!groups.has(ns)) groups.set(ns, []);
      groups.get(ns).push(t);
    }
    const rank = (ns) => (NS_ORDER.indexOf(ns) + 1 || NS_ORDER.length + 1);
    for (const ns of [...groups.keys()].sort((a, b) => rank(a) - rank(b))) {
      const tags = groups.get(ns).sort((a, b) => a.name.localeCompare(b.name));
      box.append(
        h("div", { class: "lb-ns" }, ns === "tag" ? "tags" : ns),
        h(
          "div",
          { class: "lb-tags" },
          tags.map((t) =>
            h("a", {
              class: ["tg", this.c.isMarked(t) && "mark", this.c.isHidden(t) && "hide"],
              href: this.c.searchHref(t),
              text: t.name,
              title: `Search ${t.name}`,
            }),
          ),
        ),
      );
    }
  }
}
