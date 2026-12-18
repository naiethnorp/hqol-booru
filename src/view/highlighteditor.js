// Settings → Highlight tags: a list editor.
//   [✓] tag name | shown as (text, emoji or image URL) | preview | color | ×
// with Add, Export, Import and Reset to defaults. Every change saves at once.
// The same editor serves Hide tags, Highlight authors and Hide authors (`kind`).
// Tag lists have a second line per entry: other tags that count as this one
// ("also matches") and tags that cancel it ("unless").

import { h, clear } from "../core/dom.js";
import { settings } from "../core/settings.js";
import { cleanList, cleanEntry, activeList, exportList, importList, siteHidden } from "../core/highlight.js";
import { authorKey } from "../core/model.js";
import { highlightBadge } from "./badge.js";
import { toast } from "./toast.js";

// key: the per-site setting and the filter's list; keyOf: an entry's tick key.
const KINDS = {
  highlightTags: { hide: false, noun: "tag", word: "highlight", defaults: (site) => site.highlightTags, keyOf: (n) => n, setList: "setHighlightTags" },
  hiddenTags: { hide: true, noun: "tag", word: "hide", defaults: (site) => siteHidden(site), keyOf: (n) => n, setList: "setHiddenTags" },
  highlightAuthors: { hide: false, noun: "author", word: "highlight", defaults: () => [], keyOf: authorKey, setList: "setHighlightAuthors" },
  hiddenAuthors: { hide: true, noun: "author", word: "hide", defaults: () => [], keyOf: authorKey, setList: "setHiddenAuthors" },
};

export function highlightEditor({ site, ctx, kind = "highlightTags" }) {
  const K = KINDS[kind];
  const { hide, noun, word, keyOf } = K;
  // Shown when color is "": the theme's red (--warn), or black for hide lists.
  const DEFAULT_COLOR = hide ? "#000000" : "#e5484d";
  const key = kind;
  const defaults = () => K.defaults(site);
  const stored = () => settings.site(site.id)[key];
  // Editor rows: may hold half-typed entries (empty name, duplicate) that the
  // saved list leaves out.
  let rows = cleanList(stored() || defaults()).map((e) => ({ ...e }));

  // Update the open page: a tag that became active starts ticked (like the
  // defaults); one turned off, renamed or removed is unticked, so it doesn't
  // stay behind as an ordinary picked tag. Hide lists the same, as hidden.
  const apply = (list) => {
    const f = ctx.filter;
    if (!f) return;
    const before = new Set(f[key].map((e) => keyOf(e.name)));
    const active = activeList(list);
    const now = new Set(active.map((e) => keyOf(e.name)));
    f[K.setList](active);
    const set = (names, on) => (hide ? f.setHidden(names, on) : f.setTags(names, on));
    const added = [...now].filter((n) => !before.has(n));
    const gone = [...before].filter((n) => !now.has(n));
    if (gone.length) set(gone, false);
    if (added.length) set(added, true);
  };

  const save = () => {
    const list = cleanList(rows);
    settings.setSite(site.id, key, list);
    apply(list);
  };

  const body = h("div", { class: "hl-rows" });
  const render = () => {
    clear(body);
    const names = new Map();
    for (const r of rows) {
      const n = cleanEntry(r)?.name;
      if (n) names.set(n, (names.get(n) || 0) + 1);
    }
    body.append(
      h(
        "div",
        { class: "hl-row head" },
        h("span", { title: "In use", text: "On" }),
        h("span", { text: noun === "author" ? "Author name" : "Tag name" }),
        h("span", { text: "Shown as" }),
        h("span"),
        h("span", { text: "Color" }),
        h("span"),
      ),
      ...rows.map((r, i) => row(r, i, names)),
    );
    if (!rows.length) body.append(h("div", { class: "hint", text: `No ${word} ${noun}s. Add one below.` }));
  };

  const row = (r, i, names) => {
    const preview = h("span", { class: "hl-preview" });
    const showPreview = () => {
      const e = cleanEntry(r);
      clear(preview).append(e ? highlightBadge(e, { off: !r.enabled, hide }) : "");
    };
    showPreview();
    const name = cleanEntry(r)?.name;
    const dup = name && names.get(name) > 1;
    const colorIn = h("input", {
      type: "color",
      value: r.color || DEFAULT_COLOR,
      title: "Chip color",
      oninput: (e) => {
        r.color = e.target.value;
        showPreview();
      },
      onchange: () => {
        save();
        render();
      },
    });
    const listInput = (field, placeholder, title) =>
      h("input", {
        type: "text",
        value: (r[field] || []).join(", "),
        placeholder,
        title,
        onchange: (e) => {
          r[field] = e.target.value;
          save();
          render();
        },
      });
    const sub =
      noun === "tag"
        ? h(
            "div",
            { class: ["hl-sub", !r.enabled && "disabled"] },
            listInput("match", "also matches: other tags, comma-separated", "Posts with any of these tags count as this one (a tag group)"),
            listInput("unless", "unless: tags that cancel it", "Not when the post also has one of these tags"),
          )
        : null;
    return h(
      "div",
      { class: ["hl-row", !r.enabled && "disabled"] },
      h("input", {
        type: "checkbox",
        checked: r.enabled,
        title: "Use this tag (off = keep it in the list but don't show it)",
        onchange: (e) => {
          r.enabled = e.target.checked;
          save();
          render();
        },
      }),
      h("input", {
        type: "text",
        value: r.name,
        placeholder: `${noun} name`,
        class: [(!name || dup) && "bad"],
        title: dup ? "Listed twice: only the first one is used" : !name ? "Needs a tag name" : "",
        oninput: (e) => {
          r.name = e.target.value;
          showPreview();
        },
        onchange: () => {
          save();
          render();
        },
      }),
      h("input", {
        type: "text",
        value: r.code,
        placeholder: "(tag name)",
        title: "Text or emoji (up to 32 characters), or an image URL. Empty = the tag name",
        oninput: (e) => {
          r.code = e.target.value;
          showPreview();
        },
        onchange: () => {
          save();
          render();
        },
      }),
      preview,
      h(
        "span",
        { class: "hl-color" },
        colorIn,
        r.color
          ? h("button", {
              class: "link",
              text: "↺",
              title: "Default color",
              onclick: () => {
                r.color = "";
                save();
                render();
              },
            })
          : null,
      ),
      h("button", {
        class: "link x",
        text: "×",
        title: "Remove",
        onclick: () => {
          rows.splice(i, 1);
          save();
          render();
        },
      }),
      sub,
    );
  };

  const importFile = h("input", {
    type: "file",
    accept: "application/json,.json",
    hidden: true,
    onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      try {
        rows = importList(await f.text()).map((x) => ({ ...x }));
        save();
        render();
        toast(`Imported ${rows.length} ${word} ${noun}s`);
      } catch (err) {
        toast(`Import failed: ${err.message}`, { bad: true });
      }
    },
  });

  render();
  return h(
    "div",
    { class: "hl-editor" },
    body,
    h(
      "div",
      { class: "actions", style: { justifyContent: "flex-start", marginTop: "6px" } },
      h("button", {
        class: "btn",
        text: "+ Add",
        onclick: () => {
          rows.push({ name: "", code: "", color: "", enabled: true });
          render();
          body.querySelector(".hl-row:last-child input[type=text]")?.focus();
        },
      }),
      h("button", {
        class: "btn",
        text: "Export",
        onclick: () => {
          const blob = new Blob([exportList(site.id, rows, `${word}-${noun}s`)], { type: "application/json" });
          const a = h("a", { href: URL.createObjectURL(blob), download: `hqolb-${word}-${noun}s-${site.id}.json` });
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        },
      }),
      h("button", { class: "btn", text: "Import", onclick: () => importFile.click() }),
      importFile,
      h("button", {
        class: "btn ghost",
        text: defaults().length ? "Reset to defaults" : "Clear all",
        onclick: () => {
          settings.setSite(site.id, key, null);
          rows = cleanList(defaults()).map((e) => ({ ...e }));
          apply(defaults());
          render();
        },
      }),
    ),
  );
}
