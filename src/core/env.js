// Access to Tampermonkey APIs with safe fallbacks, so modules also load in
// Node tests and in a plain page.

/* global GM_getValue, GM_setValue, GM_deleteValue, GM_xmlhttpRequest, GM_registerMenuCommand, GM_addValueChangeListener, GM_setClipboard, unsafeWindow */

export const hasGM = typeof GM_getValue === "function";
export const hasGMXhr = typeof GM_xmlhttpRequest === "function";

export const pageWindow =
  typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis;

export function gmGet(key, fallback) {
  try {
    if (hasGM) return GM_getValue(key, fallback);
    const raw = localStorage.getItem("hqolb:gm:" + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function gmSet(key, value) {
  try {
    if (hasGM) return GM_setValue(key, value);
    localStorage.setItem("hqolb:gm:" + key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

export function gmDelete(key) {
  try {
    if (typeof GM_deleteValue === "function") return GM_deleteValue(key);
    localStorage.removeItem("hqolb:gm:" + key);
  } catch {
    /* ignore */
  }
}

/** cb(newValue, remote) when `key` changes; remote = written by another tab. */
export function gmListen(key, cb) {
  try {
    if (typeof GM_addValueChangeListener === "function") {
      GM_addValueChangeListener(key, (_name, _old, value, remote) => cb(value, remote));
    } else if (typeof addEventListener === "function") {
      // localStorage fallback: the storage event only fires in other tabs.
      addEventListener("storage", (e) => {
        if (e.key === "hqolb:gm:" + key) cb(e.newValue == null ? undefined : JSON.parse(e.newValue), true);
      });
    }
  } catch {
    /* no sync */
  }
}

export function gmXhr(details) {
  return typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest(details) : null;
}

export function gmMenu(label, fn) {
  if (typeof GM_registerMenuCommand === "function") GM_registerMenuCommand(label, fn);
}

/** Copy text; true on success. GM_setClipboard works even when the page lacks focus (menu clicks). */
export async function gmClipboard(text) {
  try {
    if (typeof GM_setClipboard === "function") {
      GM_setClipboard(text, "text");
      return true;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
