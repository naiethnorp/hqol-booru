// Highlight tags: tags the user wants to see at a glance on cards.
// Each entry: { name, code, color, enabled }
//   name     tag name ("netorare"); matched against plain tags
//   code     what the card shows: text or emoji ("ntr", "💔"), an image URL or data: image,
//            or "" for the tag name itself
//   color    chip color "#rrggbb", or "" for the theme's default red
//   enabled  false = kept in the list but not used (no chip, not in the panel)
// Stored per site in settings.sites[id].highlightTags (null = the site's
// defaults; "warningTags" before settings v5). Old entries were { name, code } only.
// Hide tags use the same entries (settings.sites[id].hiddenTags): a card with
// one is blurred out like a blacklisted gallery, its chip black by default.

import { normName } from "./model.js";

export const MAX_CODE = 32; // characters of text: room for a whole tag name

const HEART = "M50 88C20 66 0 48 0 26C0 11 12 0 26 0C37 0 45 6 50 14C55 6 63 0 74 0C88 0 100 11 100 26C100 48 80 66 50 88Z";

/** Netorare chip icon: a crescent moon carrying off a broken heart (寝 sleep + 取られ taken). */
export const NTR_ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">`,
      `<mask id="moon">`,
      `<rect width="64" height="64" fill="#fff"/>`,
      `<circle cx="38" cy="25" r="24.5" fill="#000"/>`,
      `<path transform="translate(21.5 7) scale(.41)" d="${HEART}" fill="#000" stroke="#000" stroke-width="12" stroke-linejoin="round"/>`,
      `</mask>`,
      `<mask id="crack">`,
      `<rect width="64" height="64" fill="#fff"/>`,
      `<polyline points="42,2 42,12 36.5,19 45,26 37.5,35 41,48" fill="none" stroke="#000" stroke-width="4.5"/>`,
      `</mask>`,
      `<g fill="#fff">`,
      `<circle cx="27" cy="35" r="26" mask="url(#moon)"/>`,
      `<g mask="url(#crack)">`,
      `<path transform="translate(21.5 7) scale(.41)" d="${HEART}"/>`,
      `</g>`,
      `</g>`,
      `</svg>`,
    ].join(""),
  );

/**
 * Default highlight tags, all on: a short example (an icon chip); users make their own list in Settings. An empty code
 * shows the tag name itself.
 */
export function defaultHighlights(extra = []) {
  return [
    { name: "netorare", code: NTR_ICON, color: "#e5484d" }, // white icon: needs a colored chip
    ...extra,
  ];
}

/** Default hide tags, for sites that don't set their own. */
export function defaultHidden() {
  return [{ name: "yaoi", code: "" }];
}

/** A site's default hide tags: its own, or the common ones. */
export function siteHidden(site) {
  return site.hiddenTags || defaultHidden();
}

/** What a chip shows for an entry: its code, or the whole tag name. */
export function shownAs(e) {
  return e.code || e.name;
}

const COLOR = /^#[0-9a-f]{6}$/i;

/** An image to show instead of text: http(s) URL or a data: image. */
export function isImageCode(code) {
  return /^(https?:\/\/\S+|data:image\/[a-z+.-]+[;,]\S*)$/i.test(code || "");
}

/** One entry, cleaned up; null if it has no tag name. */
export function cleanEntry(e) {
  const name = normName(e?.name || "");
  if (!name) return null;
  let code = String(e.code ?? "").trim();
  if (!isImageCode(code)) code = [...code].slice(0, MAX_CODE).join("");
  const color = COLOR.test(e.color || "") ? e.color.toLowerCase() : "";
  const out = { name, code, color, enabled: e.enabled !== false };
  // Tag groups: other tags that count as this entry, and tags that cancel it.
  const names = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[,\n]/)).map(normName).filter((n) => n && n !== name))];
  const match = names(e.match);
  const unless = names(e.unless);
  if (match.length) out.match = match;
  if (unless.length) out.unless = unless;
  return out;
}

/** A whole list: cleaned, first entry wins for a repeated name. */
export function cleanList(list) {
  const out = [];
  const seen = new Set();
  for (const e of Array.isArray(list) ? list : []) {
    const c = cleanEntry(e);
    if (c && !seen.has(c.name)) {
      seen.add(c.name);
      out.push(c);
    }
  }
  return out;
}

/** The entries in use (enabled). */
export function activeList(list) {
  return cleanList(list).filter((e) => e.enabled);
}

/** Black or white text, whichever reads better on this color. */
export function textOn(color) {
  if (!COLOR.test(color || "")) return "";
  const n = parseInt(color.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#000" : "#fff";
}

/** File format for export/import. Accepts a bare array too. */
export function exportList(site, list, kind = "highlight-tags") {
  return JSON.stringify({ hqolb: kind, site, tags: cleanList(list) }, null, 2);
}

export function importList(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data?.tags;
  if (!Array.isArray(list)) throw new Error("no tag list in the file");
  return cleanList(list);
}
