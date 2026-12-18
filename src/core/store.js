// Stores: FilterState (one per page, shared by all list areas) and
// AreaStore (one per list area: its items, order and page range).

import { Emitter } from "./events.js";
import { tagKey, highlightsOf, cancelledOf, authorsOf, authorKey, PLAIN_NS, AUTHOR_NS } from "./model.js";

/**
 * Two modes: "all" shows every gallery, "only" just those with a highlighted
 * tag. Older values ("highlight", "hide") read as "all".
 */
export function normMode(m) {
  return m === "only" ? "only" : "all";
}

/** Galleries with a hidden tag: "blur" (shown faded) or "remove" (not shown). */
export function normHideMode(m) {
  return m === "remove" ? "remove" : "blur";
}

export class FilterState extends Emitter {
  // marked: tags to highlight; hidden: tags whose galleries are blurred or
  // removed. Keys as tagKey() gives them, a bare name for plain tags. A key is
  // in one set at most.
  // Author lists (highlightAuthors, hiddenAuthors) tick with authorKey(name).
  constructor({ mode = "all", hideMode = "blur", marked = [], hidden = [], languages = [], ratings = [], media = [], highlightTags = [], hiddenTags = [], highlightAuthors = [], hiddenAuthors = [] } = {}) {
    super();
    this.mode = normMode(mode);
    this.hideMode = normHideMode(hideMode);
    this.hidden = new Set(hidden);
    this.marked = new Set([...marked].filter((k) => !this.hidden.has(k)));
    this.languages = new Set(languages);
    // Ratings (g s q e) and media types (image animated video) shown; empty = all.
    this.ratings = new Set(ratings);
    this.media = new Set(media);
    this.highlightTags = highlightTags;
    this.hiddenTags = hiddenTags;
    this.highlightAuthors = highlightAuthors;
    this.hiddenAuthors = hiddenAuthors;
    // classify() results, per item. Valid while the filter's rev and the
    // item's tags array and language are the ones they were computed from.
    this.rev = 0;
    this._cls = new WeakMap();
  }

  /** Every filter change goes through "change" (also code that edits the sets directly). */
  emit(event, data) {
    if (event === "change") this.rev++;
    return super.emit(event, data);
  }

  setMode(mode) {
    mode = normMode(mode);
    if (this.mode === mode) return;
    this.mode = mode;
    this.emit("change", { what: "mode" });
  }

  setHideMode(m) {
    m = normHideMode(m);
    if (this.hideMode === m) return;
    this.hideMode = m;
    this.emit("change", { what: "hideMode" });
  }

  toggleTag(key, on = !this.marked.has(key)) {
    this.setTags([key], on);
  }

  setTags(keys, on) {
    for (const k of keys) {
      if (on) {
        this.marked.add(k);
        this.hidden.delete(k);
      } else this.marked.delete(k);
    }
    this.emit("change", { what: "tags" });
  }

  toggleHidden(key, on = !this.hidden.has(key)) {
    this.setHidden([key], on);
  }

  setHidden(keys, on) {
    for (const k of keys) {
      if (on) {
        this.hidden.add(k);
        this.marked.delete(k);
      } else this.hidden.delete(k);
    }
    this.emit("change", { what: "tags" });
  }

  /** Show or stop showing a rating or media type ("ratings" | "media"). */
  toggleIn(field, value, on = !this[field].has(value)) {
    if (on) this[field].add(value);
    else this[field].delete(value);
    this.emit("change", { what: field });
  }

  toggleLanguage(code, on = !this.languages.has(code)) {
    if (on) this.languages.add(code);
    else this.languages.delete(code);
    this.emit("change", { what: "languages" });
  }

  setHighlightTags(list) {
    this.highlightTags = list;
    this.emit("change", { what: "highlights" });
  }

  setHiddenTags(list) {
    this.hiddenTags = list;
    this.emit("change", { what: "hidden" });
  }

  setHighlightAuthors(list) {
    this.highlightAuthors = list;
    this.emit("change", { what: "highlights" });
  }

  setHiddenAuthors(list) {
    this.hiddenAuthors = list;
    this.emit("change", { what: "hidden" });
  }

  /** Is this tag ticked? A bare name also matches plain namespaces (female:x, male:x, ...). */
  isMarked(t) {
    return this._in(this.marked, t);
  }

  _in(set, t) {
    return set.has(tagKey(t)) || (PLAIN_NS.has(t.ns) && set.has(t.name)) || (AUTHOR_NS.has(t.ns) && set.has(authorKey(t.name)));
  }

  /** Is this tag hidden? Same matching as isMarked. */
  isHidden(t) {
    return this._in(this.hidden, t);
  }

  /** How an item should look right now (cached until the filter or the item's tags/language change). */
  classify(item) {
    const hit = this._cls.get(item);
    if (hit && hit.rev === this.rev && hit.tags === item.tags && hit.language === item.language && hit.rating === item.rating && hit.media === item.media) return hit.result;
    const result = this._classify(item);
    this._cls.set(item, { rev: this.rev, tags: item.tags, language: item.language, rating: item.rating, media: item.media, result });
    return result;
  }

  _classify(item) {
    const tagHits = highlightsOf(item, this.highlightTags);
    const authorHits = authorsOf(item, this.highlightAuthors);
    const highlights = [...tagHits, ...authorHits];
    const hlKeys = new Set(tagHits.map((w) => w.name));
    const hlAuthors = new Set(authorHits.map((w) => w.name));
    // A tag that is a list entry's name but cancelled by its unless tags doesn't count.
    const cancelled = cancelledOf(item, [...this.highlightTags, ...this.hiddenTags]);
    const live = (t) => !(PLAIN_NS.has(t.ns) && cancelled.has(t.name));
    const markedTags = (item.tags || []).filter((t) => live(t) && this.isMarked(t));
    const markedHighlights = [
      ...tagHits.filter((w) => this.marked.has(w.name)),
      ...authorHits.filter((w) => this.marked.has(authorKey(w.name))),
    ];
    // Ticked tags a list entry already shows as a chip aren't repeated by name.
    const listed = (t) => (PLAIN_NS.has(t.ns) && hlKeys.has(t.name)) || (AUTHOR_NS.has(t.ns) && hlAuthors.has(t.name));
    const markedOther = markedTags.filter((t) => !listed(t));
    // Group entries (match tags) are ticked by the entry's name.
    const isMarked = markedTags.length > 0 || markedHighlights.length > 0;
    const known = item.tags != null;
    const langOk =
      (!this.languages.size || this.languages.has(item.language || "other")) &&
      (!this.ratings.size || !item.rating || this.ratings.has(item.rating)) &&
      (!this.media.size || !item.media || this.media.has(item.media));

    // Hidden tags present, as entries for chips: the hide list's own entry
    // (code, color) or a plain one for a picked tag; one chip per name.
    const hideByName = new Map(this.hiddenTags.map((e) => [e.name, e]));
    const hideAuthorByName = new Map(this.hiddenAuthors.map((e) => [e.name, e]));
    const entryFor = (t) =>
      (PLAIN_NS.has(t.ns) && hideByName.get(t.name)) ||
      (AUTHOR_NS.has(t.ns) && this.hidden.has(authorKey(t.name)) && hideAuthorByName.get(t.name)) || { name: t.name, code: "", color: "" };
    const hiddenGroups = highlightsOf(item, this.hiddenTags).filter((e) => this.hidden.has(e.name));
    const blocked = [
      ...new Map([
        ...(item.tags || [])
          .filter((t) => live(t) && this.isHidden(t))
          .map((t) => entryFor(t))
          .map((e) => [e.name, e]),
        ...hiddenGroups.map((e) => [e.name, e]),
      ]).values(),
    ];

    let visible = langOk;
    if (known && this.mode === "only") visible = visible && isMarked;
    if (blocked.length && this.hideMode === "remove") visible = false;

    return {
      visible,
      known,
      highlighted: isMarked,
      highlights, // all highlight tags and authors present (shown as chips even if not ticked)
      markedHighlights,
      picked: markedOther.map((t) => t.name), // other ticked tags, shown by name
      blocked, // hidden tags present: the card is blurred out (or removed, see hideMode)
    };
  }

  toJSON() {
    return { mode: this.mode, hideMode: this.hideMode, marked: [...this.marked], hidden: [...this.hidden], languages: [...this.languages], ratings: [...this.ratings], media: [...this.media] };
  }
}

export class AreaStore extends Emitter {
  constructor() {
    super();
    this.items = new Map();
    this.order = [];
    this.pageFirst = 1; // first page shown
    this.pageLoaded = 1; // last page loaded
    this.pageMax = 1; // last page that exists
    this.rev = 0; // bumped on add/update: the counts below are cached by it
    this._counts = {};
  }

  emit(event, data) {
    if (event === "add" || event === "update") this.rev++;
    return super.emit(event, data);
  }

  _cached(name, fn) {
    const c = this._counts[name];
    if (c && c.rev === this.rev) return c.value;
    const value = fn();
    this._counts[name] = { rev: this.rev, value };
    return value;
  }

  /** Add items (dedupe by id). Returns the newly added items. */
  add(items) {
    const added = [];
    for (const it of items) {
      if (this.items.has(it.id)) continue;
      this.items.set(it.id, it);
      this.order.push(it.id);
      added.push(it);
    }
    if (added.length) this.emit("add", added);
    return added;
  }

  update(id, patch) {
    const it = this.items.get(id);
    if (!it) return;
    Object.assign(it, patch);
    this.emit("update", it);
  }


  list() {
    return this.order.map((id) => this.items.get(id));
  }

  /** Map tagKey -> { tag, count } over current items. */
  tagCounts() {
    return this._cached("tags", () => this._tagCounts());
  }

  _tagCounts() {
    const counts = new Map();
    for (const it of this.items.values()) {
      for (const t of it.tags || []) {
        const k = tagKey(t);
        const c = counts.get(k);
        if (c) c.count++;
        else counts.set(k, { tag: t, key: k, count: 1 });
      }
    }
    return counts;
  }

  languageCounts() {
    return this._cached("languages", () => this._languageCounts());
  }

  /** Map value -> count of a field over current items (rating, media); unknown values left out. */
  fieldCounts(field) {
    return this._cached(`field:${field}`, () => {
      const counts = new Map();
      for (const it of this.items.values()) if (it[field]) counts.set(it[field], (counts.get(it[field]) || 0) + 1);
      return counts;
    });
  }

  _languageCounts() {
    const counts = new Map();
    for (const it of this.items.values()) {
      const l = it.language || "other";
      counts.set(l, (counts.get(l) || 0) + 1);
    }
    return counts;
  }
}
