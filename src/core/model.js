// Post model shared by every site.
//
// Item: {
//   id, url, title, thumb, srcset?, w?, h?   (w / h: the file's size, for the card's shape)
//   tags: Tag[] | null   (null = not known yet),
//   fav: boolean | null,
//   ext?: "jpg" | "png" | "gif" | "mp4" | "webm" | …,  media?: "image" | "animated" | "video",
//   duration?: seconds, sound?: boolean | null, rating?: "g" | "s" | "q" | "e",
//   score?, favorites?: number (the site's favorite count), fileSize?: bytes,
//   file?, sample?: urls, source?, date?: ISO string, uploader?,
//   pages?, language?   (kept for the shared views; booru posts have neither),
//   status: "idle" | "loading" | "ok" | "error", error?: string
// }
// Tag: { ns: string, name: string }   ns: artist | copyright | character | general | meta,
//                                     or "tag" when the site doesn't say (untyped lists)

/** Namespaces that count as "plain" tags for highlight and hide tag matching. */
export const PLAIN_NS = new Set(["", "tag", "tags", "general", "meta"]);

/** Namespaces that name who made a post: author lists match them by name. */
export const AUTHOR_NS = new Set(["artist"]);

/** Filter key of an author-list entry ("author:<name>"): ticks artist tags of that name. */
export function authorKey(name) {
  return `author:${name}`;
}

/** Is this filter key the Authors panel's (an author-list entry or an artist tag)? */
export function isAuthorKey(key) {
  const ns = key.slice(0, Math.max(0, key.indexOf(":")));
  return ns === "author" || AUTHOR_NS.has(ns);
}

export function tagKey(t) {
  return !t.ns || t.ns === "tag" ? t.name : `${t.ns}:${t.name}`;
}

export function normName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function makeTag(ns, name) {
  return { ns: normName(ns) || "tag", name: normName(name) };
}

/** Plain tag names of an item, as a Set. */
export function plainNames(item) {
  return new Set((item.tags || []).filter((t) => PLAIN_NS.has(t.ns)).map((t) => t.name));
}

/**
 * Does a list entry apply to these plain tag names? Its name or one of its
 * `match` tags is there, and none of its `unless` tags.
 */
export function entryHits(w, names) {
  const name = normName(w.name);
  if (!(names.has(name) || (w.match || []).some((m) => names.has(m)))) return false;
  return !(w.unless || []).some((u) => names.has(u));
}

/** Entries of a tag list (highlight or hide tags) that apply to the item's plain tags. */
export function highlightsOf(item, highlightTags) {
  if (!item.tags) return [];
  const names = plainNames(item);
  return highlightTags.filter((w) => entryHits(w, names));
}

/** Entry names that are present as a tag but cancelled by their `unless` tags. */
export function cancelledOf(item, list) {
  if (!item.tags) return new Set();
  const names = plainNames(item);
  return new Set(list.filter((w) => w.unless?.length && names.has(normName(w.name)) && !entryHits(w, names)).map((w) => normName(w.name)));
}

/** Entries of an author list whose name appears among the item's artist tags. */
export function authorsOf(item, list) {
  if (!item.tags) return [];
  const names = new Set(item.tags.filter((t) => AUTHOR_NS.has(t.ns)).map((t) => t.name));
  return list.filter((w) => names.has(normName(w.name)));
}


export const LANGUAGES = {
  en: "English",
  ja: "Japanese",
  zh: "Chinese",
  ko: "Korean",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  ru: "Russian",
  vi: "Vietnamese",
  th: "Thai",
  id: "Indonesian",
  zxx: "No text",
  other: "Other",
};

/** Language -> country for its flag (none for zxx / other). */
export const LANG_COUNTRY = {
  en: "GB",
  ja: "JP",
  zh: "CN",
  ko: "KR",
  es: "ES",
  fr: "FR",
  de: "DE",
  pt: "BR",
  ru: "RU",
  vi: "VN",
  th: "TH",
  id: "ID",
};

/** Flag emoji for a language code, or null. */
export function flagOf(lang) {
  const cc = LANG_COUNTRY[lang];
  return cc ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : null;
}

const LANG_ALIASES = {
  english: "en",
  gb: "en",
  us: "en",
  japanese: "ja",
  jp: "ja",
  chinese: "zh",
  cn: "zh",
  korean: "ko",
  kr: "ko",
  spanish: "es",
  french: "fr",
  german: "de",
  portuguese: "pt",
  russian: "ru",
  vietnamese: "vi",
  thai: "th",
  indonesian: "id",
  "no text": "zxx",
  speechless: "zxx",
};

export function normLang(v) {
  const s = normName(v);
  if (!s) return null;
  if (LANG_ALIASES[s]) return LANG_ALIASES[s];
  if (LANGUAGES[s]) return s;
  return "other";
}
