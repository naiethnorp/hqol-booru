// Settings dialog (opened from the toolbar or the Tampermonkey menu).

import { h } from "../core/dom.js";
import { createRoot } from "./root.js";
import { settings } from "../core/settings.js";
import { toast } from "./toast.js";
import { highlightEditor } from "./highlighteditor.js";

export const SHORTCUTS = [
  ["all", "Mode: all (highlight ticked tags)"],
  ["only", "Mode: only galleries with highlighted tags"],
  ["hideMode", "Hidden galleries: blur / remove"],
  ["panel", "Open or close the tag panel"],
  ["authors", "Open or close the author panel"],
  ["load", "Load the next page"],
  ["prev", "Previous page"],
  ["next", "Next page"],
  ["view", "Switch between HQoL Booru and the site's view"],
  ["settings", "Settings"],
  ["readerMode", "Reader: single page / strip"],
  ["readerFit", "Reader: change fit"],
  ["readerGrid", "Reader: page grid"],
  ["readerBack", "Reader: back to the gallery"],
];

const KEY_NAMES = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", " ": "Space" };

/** Input that records the next key pressed in it. Backspace/Delete clears. */
function keyInput(action) {
  const keys = () => settings.get("keys");
  const show = (k) => (k ? KEY_NAMES[k] || k : "—");
  const el = h("input", {
    type: "text",
    readonly: true,
    value: show(keys()[action]),
    title: "Click, then press a key (Backspace clears)",
    style: { width: "90px", textAlign: "center", cursor: "pointer" },
    onkeydown: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Tab" || e.key === "Escape") return;
      const k = e.key === "Backspace" || e.key === "Delete" ? "" : e.key;
      settings.set("keys", { ...keys(), [action]: k });
      el.value = show(k);
    },
  });
  return el;
}

export function openSettings({ site, ctx, onClose }) {
  const root = createRoot("dialog");
  document.documentElement.append(root.host);
  const close = () => {
    root.host.remove();
    document.removeEventListener("keydown", onKey, true);
    onClose?.();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener("keydown", onKey, true);

  const s = settings.data;
  const select = (key, options) =>
    h(
      "select",
      { onchange: (e) => settings.set(key, e.target.value) },
      options.map(([v, label]) => h("option", { value: v, text: label, selected: s[key] === v })),
    );
  const check = (key) => h("input", { type: "checkbox", checked: !!s[key], onchange: (e) => settings.set(key, e.target.checked) });
  const number = (key, min, max, step = 1) =>
    h("input", {
      type: "number",
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(s[key]),
      onchange: (e) => settings.set(key, Math.min(max, Math.max(min, Number(e.target.value) || 0))),
    });
  const field = (label, control, hint) => h("div", { class: "field" }, h("label", { text: label }), h("div", null, control, hint ? h("div", { class: "hint", text: hint }) : null));

  const cacheStats = h("span", { class: "hint", text: "…" });
  const showStats = () =>
    ctx.galleries
      ?.stats()
      .then(({ count, bytes }) => {
        const mb = bytes / 1048576;
        cacheStats.textContent = `${count.toLocaleString()} galleries on ${site.name} (~${mb < 0.1 ? "<0.1" : mb.toFixed(1)} MB)`;
      })
      .catch(() => (cacheStats.textContent = "unavailable"));
  showStats();

  const importFile = h("input", {
    type: "file",
    accept: "application/json",
    hidden: true,
    onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        settings.import(await f.text());
        toast("Settings imported");
        close();
      } catch (err) {
        toast(`Import failed: ${err.message}`, { bad: true });
      }
    },
  });

  const dialog = h(
    "div",
    { class: "dialog", role: "dialog", "aria-label": "HQoL Booru settings" },
    h("h2", { text: "HQoL Booru settings" }),

    h("h3", { text: "View" }),
    field("Use the HQoL Booru view", check("enabled"), "Off = the site's own list, with no HQoL Booru changes."),
    field("Card size", select("cardSize", [["auto", "Auto (small on narrow screens)"], ["s", "Small"], ["m", "Medium"], ["l", "Large"]])),
    field("Theme", select("theme", [["auto", "Follow system"], ["dark", "Dark"], ["light", "Light"]])),
    field("Show titles", check("showTitle")),
    field("Large preview on hover", check("hoverPreview")),
    field("Hover delay (ms)", number("hoverDelay", 0, 3000, 50)),
    field("Infinite scroll", check("infiniteScroll"), "Load the next page by itself when you scroll near the end of the list, instead of pressing Load more."),

    h("h3", { text: "Reader" }),
    field("Mode", select("readerMode", [["single", "Single page"], ["strip", "Strip (scroll)"]])),
    field("Fit", select("readerFit", [["auto", "Auto (height, or width in strip)"], ["width", "Width"], ["height", "Height"], ["original", "Original size"]])),
    field("Direction", select("readerDir", [["auto", "As the site says"], ["ltr", "Left to right"], ["rtl", "Right to left"]])),
    field("Pages to load ahead", number("readerPreload", 0, 200)),
    field(
      "Remember the last page read",
      h(
        "span",
        null,
        check("readerRemember"),
        " ",
        h("button", {
          class: "btn",
          text: "Forget reading progress",
          onclick: async () => {
            if (!confirm(`Forget the last page read of every gallery on ${site.name}?`)) return;
            await ctx.reading?.clear();
            toast("Reading progress cleared");
          },
        }),
      ),
      "Offers to continue where you stopped, and shows \"12/42\" on the cards.",
    ),

    h("h3", { text: "Filtering" }),
    field("Default mode", select("mode", [["all", "All (highlight ticked tags)"], ["only", "Only galleries with highlighted tags"]])),
    field("Galleries with a hidden tag", select("hideMode", [["blur", "Blur (hover to see)"], ["remove", "Remove"]])),

    h("h3", { text: `Highlight tags (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Shown as chips on cards and ticked by default. \"Shown as\" can be text, an emoji or an image URL (shown small); empty shows the tag name. Changes save at once.",
    }),
    highlightEditor({ site, ctx }),

    h("h3", { text: `Hide tags (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Galleries with one of these tags are blurred out (hover to see them) or removed, with a black chip on the card. Ticked by default; tick or untick them in the tag panel. Same fields as highlight tags.",
    }),
    highlightEditor({ site, ctx, kind: "hiddenTags" }),

    h("h3", { text: `Highlight authors (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Artists, groups and circles, by name: one entry matches all three. Highlighted like highlight tags, with a chip on the card. Empty by default.",
    }),
    highlightEditor({ site, ctx, kind: "highlightAuthors" }),

    h("h3", { text: `Hide authors (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Galleries by these artists, groups or circles are blurred out or removed, like hide tags. Empty by default.",
    }),
    highlightEditor({ site, ctx, kind: "hiddenAuthors" }),

    h("h3", { text: "Network & cache" }),
    field("Forget galleries not seen for (days)", number("galleryDays", 1, 365)),
    field("Max galleries per site", number("galleryMax", 500, 200000, 500), "Least recently seen are removed first."),
    field("Stored", cacheStats),
    field("Extra delay between requests (ms)", number("queueDelay", 0, 5000, 50), "Raise this if the site starts refusing requests."),
    field("Keyboard shortcuts", check("shortcuts")),
    field("Debug logging", check("debug")),

    h("h3", { text: "Shortcuts" }),
    h("div", { class: "hint", text: "Click a box and press the key to use. Backspace removes it." }),
    SHORTCUTS.map(([action, label]) => field(label, keyInput(action))),

    h(
      "div",
      { class: "actions" },
      h("button", {
        class: "btn",
        text: "Clear cache",
        onclick: async () => {
          ctx.cache?.clearAll();
          await ctx.galleries?.clear();
          toast("Cache cleared");
          showStats();
        },
      }),
      h("button", {
        class: "btn",
        text: "Export",
        onclick: () => {
          const blob = new Blob([settings.export()], { type: "application/json" });
          const a = h("a", { href: URL.createObjectURL(blob), download: "hqolb-settings.json" });
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        },
      }),
      h("button", { class: "btn", text: "Import", onclick: () => importFile.click() }),
      importFile,
      h("button", {
        class: "btn",
        text: "Reset all",
        onclick: () => {
          if (confirm("Reset all HQoL Booru settings?")) {
            settings.reset();
            close();
          }
        },
      }),
      h("span", { class: "grow" }),
      h("button", { class: "btn primary", text: "Close", onclick: close }),
    ),
  );

  const back = h("div", { class: "dialog-back", onclick: (e) => e.target === back && close() }, dialog);
  root.body.append(back);
  return close;
}
