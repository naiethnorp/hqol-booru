// Caption lines under a card: copyright, character and artist names, cleaned
// for reading. Only the caption changes: filters and the tooltip use the real tags.

export const CAPTION_NS = ["copyright", "character", "artist"];

/** Qualifiers dropped per namespace: "x (artist)", "x (series)", any "(…)" on a character. */
const STRIP = {
  artist: /\s*\((?:artist|cosplay|voice actor)\)$/,
  copyright: /\s*\((?:series|game|franchise|anime|manga|comic|cartoon)\)$/,
  character: /\s*\([^()]*\)$/,
};

/**
 * Clean names of one namespace.
 * rules: { alias: { from: to }, drop: [names], collapse: [names] }, per namespace (all optional):
 *   alias maps a name to another ("" = drop it), drop removes names, and collapse
 *   turns any name containing one of its entries into that entry
 *   ("pokemon sv" -> "pokemon" with collapse ["pokemon"]).
 */
export function cleanNames(names, ns, rules = {}) {
  const alias = rules.alias || {};
  const drop = new Set(rules.drop || []);
  const collapse = rules.collapse || [];
  const out = [];
  for (let name of names) {
    const c = collapse.find((k) => name.includes(k));
    if (c) name = c;
    if (Object.hasOwn(alias, name)) name = alias[name];
    if (STRIP[ns]) name = name.replace(STRIP[ns], "");
    if (!name || drop.has(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

/**
 * Caption lines of an item: [{ ns, names, text }] for each namespace with names,
 * text cut at about `max` characters with "…".
 */
export function captionLines(item, { rules = {}, max = 45, ns = CAPTION_NS } = {}) {
  if (!item.tags) return [];
  const lines = [];
  for (const n of ns) {
    const names = cleanNames(
      item.tags.filter((t) => t.ns === n).map((t) => t.name),
      n,
      rules[n],
    );
    if (!names.length) continue;
    let text = "";
    let cut = false;
    for (const name of names) {
      const next = text ? `${text}, ${name}` : name;
      if (text && next.length > max) {
        cut = true;
        break;
      }
      text = next;
    }
    lines.push({ ns: n, names, text: cut ? `${text}, …` : text });
  }
  return lines;
}
