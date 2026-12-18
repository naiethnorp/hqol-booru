// Settings dialog (opened from the toolbar or the Tampermonkey menu).

import { h } from "../core/dom.js";
import { createRoot } from "./root.js";
import { settings } from "../core/settings.js";
import { toast } from "./toast.js";
import { highlightEditor } from "./highlighteditor.js";
import { CAPTION_NS, parseRules } from "../core/caption.js";

export const SHORTCUTS = [
  ["all", "Mode: all (highlight ticked tags)"],
  ["only", "Mode: only posts with highlighted tags"],
  ["hideMode", "Hidden posts: blur / remove"],
  ["panel", "Open or close the tag panel"],
  ["authors", "Open or close the artist panel"],
  ["load", "Load the next page"],
  ["prev", "Previous page / post"],
  ["next", "Next page / post"],
  ["view", "Switch between HQoL Booru and the site's view"],
  ["settings", "Settings"],
  ["lbFit", "Change fit (lightbox, post page)"],
  ["lbInfo", "Lightbox: tags and details"],
  ["lbPost", "Lightbox: open the post page"],
  ["back", "Post page: back to the list"],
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
        cacheStats.textContent = `${count.toLocaleString()} posts on ${site.name} (~${mb < 0.1 ? "<0.1" : mb.toFixed(1)} MB)`;
      })
      .catch(() => (cacheStats.textContent = "unavailable"));
  showStats();

  // Per-site text settings (caption rules, API key): saved on change.
  const siteText = (key, { area = false, placeholder = "", type = "text" } = {}) =>
    h(area ? "textarea" : "input", {
      type: area ? null : type,
      rows: area ? 4 : null,
      placeholder,
      value: settings.site(site.id)[key] || "",
      class: "wide-input",
      onchange: (e) => settings.setSite(site.id, key, e.target.value.trim()),
    });
  const ruleBox = (ns) =>
    h("textarea", {
      rows: 4,
      class: "wide-input",
      placeholder: { copyright: "fate/grand order = fate\nnintendo =\npokemon*", character: "original character = oc", artist: "" }[ns],
      value: settings.site(site.id).captionRules?.[ns] || "",
      onchange: (e) => {
        const all = { ...(settings.site(site.id).captionRules || {}) };
        const text = e.target.value.trim();
        if (text) all[ns] = text;
        else delete all[ns];
        settings.setSite(site.id, "captionRules", all);
        const r = parseRules(text);
        toast(`${ns}: ${Object.keys(r.alias).length} renamed, ${r.drop.length} hidden, ${r.collapse.length} grouped`);
      },
    });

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
    field("Caption lines", check("showTitle"), "Copyright, character and artist under each post."),
    field("Seen count on cards", check("showSeen"), "An eye with how often you opened the post."),
    field("Large preview on hover", check("hoverPreview")),
    field("Hover delay (ms)", number("hoverDelay", 0, 3000, 50)),
    field("Infinite scroll", check("infiniteScroll"), "Load the next page by itself when you scroll near the end of the list, instead of pressing Load more."),

    h("h3", { text: "Lightbox" }),
    field("Open posts in the lightbox", check("lightbox"), "A click on a card shows the post over the list (← → for the next ones). Off = the post page. Middle-click always opens the post page."),
    field("Fit", select("lightboxFit", [["contain", "Whole post on screen"], ["width", "Fit width"], ["original", "Original size"]])),
    field("Tags beside the post", check("lightboxInfo")),
    field("Posts to load ahead", number("lightboxPreload", 0, 10)),

    h("h3", { text: "Videos" }),
    field("Volume (%)", number("videoVolume", 0, 100, 5)),
    field("Play when opened", check("videoAutoplay")),
    field("Loop", check("videoLoop")),

    h("h3", { text: "Post page" }),
    field("Fit the image or video in the window", check("postFit")),
    field("Scroll to it", check("postScroll")),
    field(
      "Count a post as seen again after (hours)",
      h(
        "span",
        null,
        number("seenHours", 0, 720),
        " ",
        h("button", {
          class: "btn",
          text: "Forget seen posts",
          onclick: async () => {
            if (!confirm(`Forget which posts you opened on ${site.name}?`)) return;
            await ctx.seen?.clear();
            toast("Seen posts cleared");
          },
        }),
      ),
      "← → go through the list the post was opened from; b goes back to it.",
    ),

    h("h3", { text: "Filtering" }),
    field("Default mode", select("mode", [["all", "All (highlight ticked tags)"], ["only", "Only posts with highlighted tags"]])),
    field("Posts with a hidden tag", select("hideMode", [["blur", "Blur (hover to see)"], ["remove", "Remove"]])),

    h("h3", { text: `Highlight tags (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Shown as chips on cards and ticked by default. \"Shown as\" can be text, an emoji or an image URL (shown small); empty shows the tag name. \"Also matches\" makes a group: any of those tags counts as this one; \"unless\" tags cancel it. Changes save at once.",
    }),
    highlightEditor({ site, ctx }),

    h("h3", { text: `Hide tags (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Posts with one of these tags are blurred out (hover to see them) or removed, with a black chip on the card. Ticked by default; tick or untick them in the tag panel. Same fields as highlight tags.",
    }),
    highlightEditor({ site, ctx, kind: "hiddenTags" }),

    h("h3", { text: `Highlight artists (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Artist tags, by name. Highlighted like highlight tags, with a chip on the card. Empty by default.",
    }),
    highlightEditor({ site, ctx, kind: "highlightAuthors" }),

    h("h3", { text: `Hide artists (${site.name})` }),
    h("div", {
      class: "hint",
      text: "Posts by these artists are blurred out or removed, like hide tags. Empty by default.",
    }),
    highlightEditor({ site, ctx, kind: "hiddenAuthors" }),

    h("h3", { text: `Caption lines (${site.name})` }),
    h("div", {
      class: "hint",
      text: "How names show under the cards, one rule a line: \"from = to\" renames, \"name =\" leaves it out, \"name*\" shows any name containing it as that name, # starts a note. Tags, filters and searches keep the real names.",
    }),
    CAPTION_NS.map((ns) => field(ns[0].toUpperCase() + ns.slice(1), ruleBox(ns))),

    site.capabilities?.apiKey
      ? [
          h("h3", { text: `API key (${site.name})` }),
          h("div", { class: "hint" }, `${site.name} answers its API only with a key. Without one, HQoL Booru reads the list pages and opens each post's page for its details, which is slower. Your user ID and key are on `, h("a", { href: site.apiKeyHelp, target: "_blank", rel: "noopener", text: "your account's options page" }), ". They stay in this browser and go only to the site."),
          field("User ID", siteText("apiUser", { placeholder: "user_id" })),
          field("API key", siteText("apiKey", { placeholder: "api_key", type: "password" })),
        ]
      : null,

    h("h3", { text: "Network & cache" }),
    field("Forget post info not seen for (days)", number("galleryDays", 1, 365)),
    field("Max posts per site", number("galleryMax", 500, 200000, 500), "Least recently seen are removed first."),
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
