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

/**
 * Caption rules as text, one line each (per namespace):
 *   from = to     show "from" as "to"
 *   name =        don't show it
 *   name*         any name containing "name" shows as "name"
 *   # note        ignored
 * -> { alias, drop, collapse }
 */
export function parseRules(text) {
  const out = { alias: {}, drop: [], collapse: [] };
  for (let line of String(text || "").split("\n")) {
    line = line.replace(/#.*$/, "").trim();
    if (!line) continue;
    const norm = (s) => s.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
    const eq = line.indexOf("=");
    if (eq >= 0) {
      const from = norm(line.slice(0, eq));
      const to = line.slice(eq + 1).replace(/\s+/g, " ").trim(); // shown as written
      if (!from) continue;
      if (to) out.alias[from] = to;
      else out.drop.push(from);
    } else if (line.endsWith("*")) {
      const c = norm(line.slice(0, -1));
      if (c) out.collapse.push(c);
    }
  }
  return out;
}

/** Rules object -> the text form (for the editor). */
export function rulesText(rules) {
  if (!rules) return "";
  return [
    ...(rules.collapse || []).map((c) => `${c}*`),
    ...Object.entries(rules.alias || {}).map(([a, b]) => `${a} = ${b}`),
    ...(rules.drop || []).map((d) => `${d} =`),
  ].join("\n");
}
