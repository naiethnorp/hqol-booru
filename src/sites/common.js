// Helpers shared by site adapters.

export function cookie(name) {
  try {
    const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}

/** Current URL with one query parameter set (path + search, no hash). */
export function withParam(loc, key, value) {
  const sp = new URLSearchParams(loc.search);
  if (value == null) sp.delete(key);
  else sp.set(key, String(value));
  const q = sp.toString();
  return loc.pathname + (q ? `?${q}` : "");
}

export function intFrom(s) {
  const m = String(s ?? "").replace(/[,.\s](?=\d{3}\b)/g, "").match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
}

export function absUrl(href, base) {
  try {
    return new URL(href, base || location.href).href;
  } catch {
    return href;
  }
}

/** Largest page number among pagination links matching `re` (group 1 = page). */
export function maxPageFromLinks(root, selector, re) {
  let max = 0;
  for (const a of root.querySelectorAll(selector)) {
    const m = (a.getAttribute("href") || "").match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
    const t = parseInt((a.textContent || "").trim(), 10);
    if (!Number.isNaN(t) && /^\d+$/.test((a.textContent || "").trim())) max = Math.max(max, t);
  }
  return max || null;
}
