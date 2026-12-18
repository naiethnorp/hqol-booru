// Hover tooltip with tags grouped by namespace and an optional larger preview.

import { h, clear } from "../core/dom.js";
import { PLAIN_NS, tagKey } from "../core/model.js";
import { langName } from "./flags.js";
import { settings } from "../core/settings.js";
import { textOn } from "../core/highlight.js";
import { fmtDuration, fmtSize, RATINGS } from "../core/media.js";

const NS_ORDER = ["artist", "copyright", "character", "general", "tag", "meta"];

export class Tooltip {
  constructor(shadow) {
    // Backdrop behind the bottom sheet (touch screens): a tap on it closes the sheet.
    this.back = h("div", { class: "sheet-back", hidden: true, onclick: () => this.closeSheet() });
    this.el = h("div", { class: "tip", hidden: true });
    shadow.append(this.back, this.el);
    this.onKey = (e) => e.key === "Escape" && this.closeSheet();
    // Swipe down on the sheet (when scrolled to the top) closes it.
    let startY = null;
    this.el.addEventListener("touchstart", (e) => (startY = this.el.scrollTop <= 0 ? e.touches[0].clientY : null), { passive: true });
    this.el.addEventListener("touchend", (e) => {
      if (startY != null && e.changedTouches[0].clientY - startY > 60) this.closeSheet();
      startY = null;
    });
    this.timer = null;
    this.item = null;
    this.onMove = (e) => {
      this.last = [e.clientX, e.clientY];
      this.place(e.clientX, e.clientY);
    };
  }

  get isSheet() {
    return this.el.classList.contains("sheet");
  }

  /** Show `getInfo()`'s item as a bottom sheet (touch screens). */
  sheet(getInfo, onNeedInfo) {
    clearTimeout(this.timer);
    const { item } = getInfo();
    if (item.tags == null) onNeedInfo?.(item);
    this.el.classList.add("sheet");
    this.el.style.left = this.el.style.top = "";
    this.render(getInfo);
    this.el.hidden = false;
    this.back.hidden = false;
    this.el.scrollTop = 0;
    document.addEventListener("keydown", this.onKey);
  }

  closeSheet() {
    if (!this.isSheet) return;
    this.el.classList.remove("sheet");
    this.el.hidden = true;
    this.back.hidden = true;
    this.getInfo = null;
    document.removeEventListener("keydown", this.onKey);
  }

  /** Show for `item` after the hover delay. `getInfo` returns { item, cls }. */
  hover(cardEl, getInfo, onNeedInfo) {
    if (this.isSheet) return;
    clearTimeout(this.timer);
    this.card = cardEl;
    cardEl.addEventListener("mousemove", this.onMove);
    this.timer = setTimeout(() => {
      const { item } = getInfo();
      if (item.tags == null) onNeedInfo?.(item);
      this.render(getInfo);
      this.el.hidden = false;
      // Placed on mousemove while hidden (size unknown): place again at the real size.
      if (this.last) this.place(...this.last);
    }, settings.get("hoverDelay"));
  }

  leave(cardEl) {
    clearTimeout(this.timer);
    if (this.isSheet) return;
    cardEl.removeEventListener("mousemove", this.onMove);
    if (this.card === cardEl) {
      this.el.hidden = true;
      this.card = null;
      this.getInfo = null;
    }
  }

  /** Re-render if this item is showing (e.g. its tags just arrived). */
  refresh(id) {
    if (this.getInfo && !this.el.hidden && this.getInfo().item.id === id) {
      this.render(this.getInfo);
      if (this.last) this.place(...this.last);
    }
  }

  render(getInfo) {
    this.getInfo = getInfo;
    const { item, cls, isMarked, isHidden } = getInfo();
    clear(this.el);
    // Title on top; cover on the left, details on the right (wide, not tall).
    // A landscape cover goes on top at the full width instead, or it'd be tiny.
    const preview = settings.get("hoverPreview") && item.thumb;
    this.el.classList.toggle("wide", !!preview);
    this.el.classList.toggle("landscape", !!preview && isLandscape(item.w, item.h));
    this.el.append(h("div", { class: "t", text: item.title || `#${item.id}` }));
    const side = h("div", { class: "side" });
    this.el.append(
      h(
        "div",
        { class: "cols" },
        preview
          ? h("img", {
              class: "preview",
              src: item.thumb,
              srcset: item.srcset || null,
              alt: "",
              // Size unknown until it loads (no w/h from the list): check then.
              onload: (e) => {
                const land = isLandscape(e.target.naturalWidth, e.target.naturalHeight);
                if (land === this.el.classList.contains("landscape")) return;
                this.el.classList.toggle("landscape", land);
                if (this.last) this.place(...this.last);
              },
            })
          : null,
        side,
      ),
    );
    const meta = [
      item.width && item.height && `${item.width} × ${item.height}`,
      item.ext && item.ext.toUpperCase(),
      item.media === "video" && fmtDuration(item.duration),
      fmtSize(item.fileSize),
      item.rating && RATINGS[item.rating],
      item.score != null && `score ${item.score}`,
      item.favorites != null && `♥ ${item.favorites.toLocaleString()}`,
      item.fav && "in your favorites",
      item.pages && `${item.pages} pages`,
      item.language && langName(item.language),
    ].filter(Boolean);
    if (meta.length) side.append(h("div", { class: "meta", text: meta.join(" · ") }));

    if (item.tags == null) {
      side.append(h("div", { class: "muted", text: item.status === "error" ? `Couldn't load tags: ${item.error}` : "Loading tags…" }));
      return;
    }
    if (!item.tags.length) {
      side.append(h("div", { class: "muted", text: "No tags" }));
      return;
    }
    const hlNames = new Set([...cls.highlights, ...cls.blocked].map((w) => w.name));
    const groups = new Map();
    for (const t of item.tags) {
      const ns = !t.ns || t.ns === "tags" ? "tag" : t.ns;
      if (!groups.has(ns)) groups.set(ns, []);
      groups.get(ns).push(t);
    }
    const order = [...groups.keys()].sort((a, b) => rank(a) - rank(b));
    // Hide tags first, then highlight tags, each as their own row.
    if (cls.blocked.length) {
      side.append(h("div", { class: "ns-row" }, cls.blocked.map((w) =>
            h("span", { class: "tg hide", text: w.name, title: "Hide tag", style: w.color ? { "--hl": w.color, "--hl-fg": textOn(w.color) } : null }),
          )));
    }
    if (cls.highlights.length) {
      side.append(h("div", { class: "ns-row" }, cls.highlights.map((w) =>
            h("span", { class: "tg hl", text: w.name, style: w.color ? { "--hl": w.color, "--hl-fg": textOn(w.color) } : null }),
          )));
    }
    for (const ns of order) {
      const tags = groups.get(ns).filter((t) => !(PLAIN_NS.has(t.ns) && hlNames.has(t.name)));
      if (!tags.length) continue;
      tags.sort((a, b) => a.name.localeCompare(b.name));
      side.append(
        h(
          "div",
          { class: "ns-row" },
          h("span", { class: "ns-name", text: `${ns}:` }),
          tags.map((t) => h("span", { class: ["tg", isMarked?.(t) && "mark", isHidden?.(t) && "hide"], text: t.name })),
        ),
      );
    }
  }

  place(x, y) {
    const el = this.el;
    if (this.isSheet) return;
    const pad = 14;
    const w = el.offsetWidth || (el.classList.contains("wide") ? 600 : 340);
    const hgt = el.offsetHeight || 200;
    let left = x + pad;
    let top = y + pad;
    if (left + w > innerWidth - 8) left = x - pad - w;
    if (top + hgt > innerHeight - 8) top = Math.max(8, innerHeight - 8 - hgt);
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${Math.max(8, top)}px`;
  }
}

function isLandscape(w, h) {
  return w > 0 && h > 0 && w > h * 1.1;
}

function rank(ns) {
  const i = NS_ORDER.indexOf(ns);
  return i < 0 ? NS_ORDER.length : i;
}
