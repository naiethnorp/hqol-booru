// Watch the site's own requests (fetch + XHR) so features can react, e.g.
// when the user favorites a gallery with the site's button.
// Must be installed at document-start, before the site's scripts run.

import { pageWindow } from "./env.js";
import { log } from "./log.js";

const listeners = new Set();
let installed = false;

/** cb({ url, method, status, text }) for every finished site request whose URL matches `test`. */
export function onSiteResponse(test, cb) {
  const entry = { test, cb };
  listeners.add(entry);
  return () => listeners.delete(entry);
}

/** Listeners interested in this request; checked before any body is read. */
function matching(url, method) {
  const out = [];
  for (const l of listeners) {
    try {
      if (typeof l.test === "function" ? l.test(url, method) : l.test.test(url)) out.push(l);
    } catch (e) {
      log.error("hook test", e);
    }
  }
  return out;
}

function dispatch(hits, info) {
  for (const { cb } of hits) {
    try {
      cb(info);
    } catch (e) {
      log.error("hook listener", e);
    }
  }
}

export function installHooks() {
  if (installed) return;
  installed = true;
  const w = pageWindow;
  try {
    const origFetch = w.fetch;
    w.fetch = function (input, init) {
      const p = origFetch.apply(this, arguments);
      try {
        const url = typeof input === "string" ? input : input?.url || String(input);
        const method = (init?.method || input?.method || "GET").toUpperCase();
        p.then((res) => {
          const abs = new URL(url, location.href).href;
          log.debug("site request", method, abs, res.status);
          const hits = matching(abs, method);
          if (!hits.length) return; // only copy + read the body when someone wants it
          res
            .clone()
            .text()
            .then((text) => dispatch(hits, { url: abs, method, status: res.status, text }))
            .catch(() => {});
        }).catch(() => {});
      } catch {
        /* never break the site */
      }
      return p;
    };
  } catch (e) {
    log.warn("fetch hook failed", e);
  }
  try {
    const X = w.XMLHttpRequest.prototype;
    const origOpen = X.open;
    X.open = function (method, url) {
      try {
        this.addEventListener("load", () => {
          const abs = new URL(url, location.href).href;
          const m = String(method).toUpperCase();
          log.debug("site request", m, abs, this.status);
          const hits = matching(abs, m);
          if (!hits.length) return;
          let text = "";
          try {
            text = this.responseType === "" || this.responseType === "text" ? this.responseText : "";
          } catch {
            /* ignore */
          }
          dispatch(hits, { url: abs, method: m, status: this.status, text });
        });
      } catch {
        /* ignore */
      }
      return origOpen.apply(this, arguments);
    };
  } catch (e) {
    log.warn("xhr hook failed", e);
  }
}
