// One post card, rendered from an Item + its classification.

import { h, clear } from "../core/dom.js";
import { highlightBadge } from "./badge.js";
import { settings, cardSizeNow } from "../core/settings.js";
import { resClass, fmtDuration, RATINGS } from "../core/media.js";
import { captionLines } from "../core/caption.js";

const SIZES_PX = { s: 200, m: 260, l: 340 };
/** Tallest and widest card thumbnail, as height / width: very tall or wide posts are cropped. */
const MAX_TALL = 1.6;
const MAX_WIDE = 0.6;

export function createCard(item, { onRetry, onInfo, captionRules } = {}) {
  const img = h("img", { loading: "lazy", decoding: "async", alt: "", referrerpolicy: "no-referrer-when-downgrade" });
  const tl = h("div", { class: "ov tl" });
  // Top right: the ♥, then the info button (touch screens only, see styles: no hover there).
  const heartSlot = h("span", { class: "heart-slot" });
  const info = h("button", {
    class: "info",
    type: "button",
    text: "i",
    title: "Tags and details",
    "aria-label": "Tags and details",
    onclick: (e) => {
      // Inside the card's link: don't open the gallery.
      e.preventDefault();
      e.stopPropagation();
      onInfo?.(current);
    },
  });
  const tr = h("div", { class: "ov tr" }, heartSlot, info);
  const bl = h("div", { class: "ov bl" });
  const br = h("div", { class: "ov br" });
  const state = h("div", { class: "state", hidden: true });
  // Caption: copyright, character, artist lines (the posts have no title).
  const title = h("div", { class: "title cap" });
  const thumb = h("div", { class: "thumb" }, img, tl, tr, bl, br, state);
  const el = h("a", { class: "card", href: item.url, dataset: { id: item.id } }, thumb, title);

  let lastThumb = null;
  let altIndex = 0;
  let current = item;
  // Try other image servers if the thumbnail fails (sites with several CDNs).
  img.addEventListener("error", () => {
    const alts = current.thumbAlts || [];
    if (altIndex < alts.length) img.src = alts[altIndex++];
  });
  function update(it, cls) {
    current = it;
    el.href = it.url;
    clear(title);
    for (const line of captionLines(it, { rules: captionRules?.() || {} })) title.append(h("div", { class: ["cap-line", line.ns], text: line.text, title: line.names.join(", ") }));
    el.title = "";
    if (it.thumb !== lastThumb) {
      lastThumb = it.thumb;
      altIndex = 0;
      if (it.thumb) img.src = it.thumb;
      if (it.srcset) {
        // sizes can't use CSS variables. "auto" = the rendered width (lazy images,
        // newer browsers); others take the fallback, a bit above the card width
        // because grid columns stretch.
        img.sizes = `auto, ${SIZES_PX[cardSizeNow(settings.get("cardSize"))] || SIZES_PX.m}px`;
        img.srcset = it.srcset;
      }
    }
    // Follow the cover's shape, but cap tall ones (long strips) so one card can't
    // stretch the whole row; object-fit: cover crops the rest.
    if (it.w && it.h) {
      const r = it.h / it.w;
      thumb.style.aspectRatio = r > MAX_TALL ? `1 / ${MAX_TALL}` : r < MAX_WIDE ? `1 / ${MAX_WIDE}` : `${it.w} / ${it.h}`;
    }

    // top-left: hide-tag chips, highlight chips, then the other ticked tags by name
    clear(tl);
    for (const w of cls.blocked) tl.append(highlightBadge(w, { hide: true }));
    for (const w of cls.highlights) {
      const on = cls.markedHighlights.includes(w);
      tl.append(highlightBadge(w, { off: !on }));
    }
    for (const name of cls.picked) tl.append(h("span", { class: "chip code", text: name }));

    // top-right: ♥, resolution class
    clear(heartSlot);
    if (it.fav) heartSlot.append(h("span", { class: "heart", text: "♥", title: "In your favorites" }));
    const res = resClass(it.width, it.height);
    if (res) heartSlot.append(h("span", { class: ["chip", "res", `res-${res.toLowerCase()}`], text: res, title: `${it.width} × ${it.height}` }));

    // bottom-left: rating, score
    clear(bl);
    if (it.rating) bl.append(h("span", { class: ["chip", "rating", `r-${it.rating}`], text: it.rating.toUpperCase(), title: RATINGS[it.rating] }));
    if (it.score != null) bl.append(h("span", { class: "chip score", text: `${it.score > 0 ? "+" : ""}${it.score}`, title: "Score" }));
    if (it.seen) bl.append(h("span", { class: "chip seen", text: `👁 ${it.seen}`, title: `You opened this post ${it.seen === 1 ? "once" : `${it.seen} times`}` }));

    // bottom-right: video length (or type), file type
    clear(br);
    if (it.media === "video") {
      const d = fmtDuration(it.duration);
      br.append(h("span", { class: "chip media video", text: `▶ ${d || it.ext || "video"}`, title: it.sound === false ? "Video, no sound" : "Video" }));
      if (it.sound) br.append(h("span", { class: "chip media", text: "♪", title: "With sound" }));
    } else if (it.ext) {
      br.append(h("span", { class: ["chip", "media", it.media === "animated" && "anim"], text: it.ext.toUpperCase() }));
    }

    el.classList.toggle("hl", cls.highlighted);
    // A hide tag: blurred and faded like the sites' own blacklist, clear on hover.
    el.classList.toggle("blocked", cls.blocked.length > 0);
    el.classList.toggle("hidden", !cls.visible);

    if (it.status === "loading") {
      state.hidden = false;
      clear(state).append(h("span", { class: "spin" }), "Loading tags…");
    } else if (it.status === "error") {
      state.hidden = false;
      clear(state).append(
        h("span", { text: it.error || "Failed" }),
        h("button", {
          class: "retry",
          text: "Retry",
          onclick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            onRetry?.(it);
          },
        }),
      );
    } else {
      state.hidden = true;
    }
  }

  return { el, update };
}
