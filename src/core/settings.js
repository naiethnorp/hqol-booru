// User settings, stored with GM_setValue (shared across tabs).
// Global values plus a per-site section: settings.sites[siteId].

import { gmGet, gmSet, gmListen } from "./env.js";
import { Emitter } from "./events.js";

const KEY = "settings";
const SETTINGS_VERSION = 1;

export const DEFAULTS = {
  version: SETTINGS_VERSION,
  enabled: true, // use the HQoL Booru view (false = site's own view)
  mode: "all", // all (highlight ticked tags) | only (only posts with them)
  hideMode: "blur", // posts with a hidden tag: blur | remove
  cardSize: "auto", // auto (small on narrow screens, else medium) | s | m | l
  theme: "auto", // auto | dark | light
  showTitle: true, // caption lines (copyright, character, artist)
  hoverPreview: true,
  hoverDelay: 350,
  infiniteScroll: false,
  panelOpen: false,
  authorPanelOpen: false,
  shortcuts: true,
  keys: {
    all: "h",
    only: "o",
    hideMode: "x", // blur / remove hidden galleries
    panel: "t",
    authors: "a",
    load: "l",
    prev: "ArrowLeft",
    next: "ArrowRight",
    view: "v",
    settings: "s",
    lbFit: "f", // lightbox: change fit
    lbInfo: "i", // lightbox: tags and details
    lbPost: "p", // lightbox: open the post page
    back: "b", // post page: back to the list
  },
  lightbox: true, // click a card: view the post over the list (off: open the post page)
  lightboxFit: "contain", // contain (whole post on screen) | width | original
  lightboxPreload: 2, // posts loaded ahead in the lightbox
  lightboxInfo: true, // tags and details beside the post
  videoVolume: 100, // 0-100, lightbox and post page
  videoAutoplay: true,
  videoLoop: true,
  postFit: true, // post page: fit the image or video in the window
  postScroll: true, // post page: scroll to the image or video
  seenHours: 15, // a post page opened again after this many hours counts as seen again
  showSeen: true, // eye chip with the count on posts you opened
  sort: "default", // default | highlight-first | fav-first | score-desc | res-desc | newest | duration-desc
  galleryDays: 30, // forget post info not seen for this many days
  galleryMax: 50000, // per site; least recently seen go first
  queueDelay: 0, // extra ms between requests (added to the site default)
  debug: false,
  sites: {},
};

export const SITE_DEFAULTS = {
  highlightTags: null, // null = use the adapter's defaults; else [{name, code}]
  hiddenTags: null, // null = the adapter's hiddenTags, else defaultHidden(); same entries as highlightTags
  highlightAuthors: null, // authors (artist / group / circle names) to highlight; no defaults
  hiddenAuthors: null, // authors to hide; no defaults
  marked: null, // ticked keys (tag names, tagKeys, authorKeys); null = the highlight lists
  hidden: null, // hidden keys, the same way; null = the hide lists
  seenHidden: null, // hide list keys when `hidden` was saved: newer ones start hidden
  seenHighlights: null, // highlight list keys when `marked` was saved: newer ones start ticked
  languages: [], // [] = all
  ratings: [], // ratings shown (g s q e); [] = all
  media: [], // media types shown (image animated video); [] = all
  captionRules: {}, // per namespace (copyright, character, artist): rule text, see core/caption.js parseRules
  apiUser: "", // Gelbooru-style DAPI user_id (boards that need a key)
  apiKey: "", // and api_key
};

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object") out[k] = merge(base[k], v);
    else if (v !== undefined) out[k] = v;
  }
  return out;
}

/**
 * Stored settings over the defaults. Settings and shortcut keys that no
 * longer exist are dropped, and leave storage at the next save.
 */
export function fromStored(stored) {
  const data = merge(DEFAULTS, stored || {});
  for (const k of Object.keys(data)) if (!(k in DEFAULTS)) delete data[k];
  for (const k of Object.keys(data.keys)) if (!(k in DEFAULTS.keys)) delete data.keys[k];
  if (data.mode !== "only") data.mode = "all";
  if (data.hideMode !== "remove") data.hideMode = "blur";
  data.version = SETTINGS_VERSION;
  return data;
}

/** Below this width (px) the "auto" card size is small. */
export const NARROW_PX = 700;

/** The card size to show now: "auto" follows the window width. */
export function cardSizeNow(value, width = globalThis.innerWidth || 1024) {
  if (value === "auto") return width < NARROW_PX ? "s" : "m";
  return value || "m";
}

class Settings extends Emitter {
  constructor() {
    super();
    this.data = this._load();
    // Another tab saved: take its values and tell this tab what changed.
    gmListen(KEY, (value, remote) => {
      if (!remote) return;
      const before = this.data;
      this.data = fromStored(value);
      for (const k of Object.keys(this.data)) {
        if (JSON.stringify(before[k]) !== JSON.stringify(this.data[k])) this.emit("change", { key: k, value: this.data[k], remote: true });
      }
    });
  }

  _load() {
    return fromStored(gmGet(KEY, {}));
  }

  get(k) {
    return this.data[k];
  }

  // Writes re-read the stored settings first, so a tab never saves a stale copy
  // over changes made in another tab.
  set(k, v) {
    this.data = this._load();
    this.data[k] = v;
    this.save();
    this.emit("change", { key: k, value: v });
  }

  site(id) {
    return merge(SITE_DEFAULTS, this.data.sites[id]);
  }

  setSite(id, k, v) {
    this.data = this._load();
    this.data.sites[id] = { ...this.data.sites[id], [k]: v };
    this.save();
    this.emit("change", { key: `sites.${id}.${k}`, value: v });
  }

  save() {
    gmSet(KEY, this.data);
  }

  reset() {
    this.data = merge(DEFAULTS, {});
    this.save();
    this.emit("change", { key: "*" });
  }

  export() {
    return JSON.stringify(this.data, null, 2);
  }

  import(json) {
    const parsed = JSON.parse(json);
    this.data = fromStored(parsed);
    this.save();
    this.emit("change", { key: "*" });
  }
}

export const settings = new Settings();
