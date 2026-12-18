// Root container: a host element with a shadow root holding our styles.

import css from "./styles.css";
import { h } from "../core/dom.js";
import { settings, cardSizeNow } from "../core/settings.js";

const PAGE_CSS = `
[data-hqolb-hidden] { display: none !important; }
[data-hqolb-wide] { max-width: none !important; }
hqolb-root { display: block; }
/* The HQoL Booru reader covers the window; the site's page under it is hidden. */
html[data-hqolb-reader] { overflow: hidden !important; }
html[data-hqolb-reader] > body { display: none !important; }
`;

let pageStyle = null;
export function ensurePageStyle() {
  if (pageStyle?.isConnected) return;
  pageStyle = document.createElement("style");
  pageStyle.dataset.hqolb = "page";
  pageStyle.textContent = PAGE_CSS;
  (document.head || document.documentElement).append(pageStyle);
}

/** Create <hqolb-root> with an open shadow root. Returns { host, shadow, body }. */
export function createRoot(kind = "area") {
  const host = document.createElement("hqolb-root");
  host.dataset.kind = kind;
  const shadow = host.attachShadow({ mode: "open" });
  shadow.append(h("style", { text: css }));
  const body = h("div", { class: "body" });
  shadow.append(body);
  applyTheme(host);
  return { host, shadow, body };
}

export function applyTheme(host) {
  host.setAttribute("data-theme", settings.get("theme"));
  host.setAttribute("data-size", cardSizeNow(settings.get("cardSize")));
  host.setAttribute("data-titles", settings.get("showTitle") ? "on" : "off");
}
