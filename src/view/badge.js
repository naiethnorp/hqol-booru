// How a highlight tag looks: a colored chip with text/emoji, or a small image.
// The same element is used on cards, in the panel, the tooltip and the editor.
// Hide tags use it too (hide: true): black instead of red unless colored.

import { h } from "../core/dom.js";
import { isImageCode, textOn, shownAs } from "../core/highlight.js";

export function highlightBadge(w, { off = false, hide = false } = {}) {
  const img = isImageCode(w.code);
  // Emoji and images bring their own colors: no red behind them unless chosen.
  const plain = !w.color && (img || /\p{Extended_Pictographic}/u.test(w.code));
  const el = h("span", { class: ["chip", "badge", hide && "hide", img && "img", plain && "plain", off && "off"], title: hide ? `${w.name} (hide tag)` : w.name });
  if (w.color) {
    el.style.setProperty("--hl", w.color);
    el.style.setProperty("--hl-fg", textOn(w.color));
  }
  if (img) {
    el.append(
      h("img", {
        src: w.code,
        alt: w.name,
        referrerPolicy: "no-referrer",
        loading: "lazy",
        // A broken URL falls back to the tag name.
        onerror: (e) => e.target.replaceWith(w.name),
      }),
    );
  } else el.textContent = shownAs(w);
  return el;
}
