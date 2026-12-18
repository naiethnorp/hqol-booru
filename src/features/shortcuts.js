// Keyboard shortcuts on list pages.

import { settings } from "../core/settings.js";

export function initShortcuts(app) {
  document.addEventListener("keydown", (e) => {
    if (!settings.get("shortcuts") || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const path = e.composedPath();
    if (path.some((el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
    const page = app.page;
    const main = page?.primary;
    const keys = settings.get("keys");
    const action = Object.keys(keys).find((a) => keys[a] && keys[a].toLowerCase() === e.key.toLowerCase());
    let handled = true;
    if (action === "view") app.toggleView();
    else if (action === "settings") app.openSettings();
    else if (!main || !action) handled = false;
    else if (action === "all" || action === "only") {
      app.filter.setMode(action);
      settings.set("mode", action);
    } else if (action === "hideMode") app.toggleHideMode();
    else if (action === "panel") main.view.togglePanel();
    else if (action === "authors") main.view.togglePanel(undefined, "authors");
    else if (action === "load") main.loadMore(1);
    else if ((action === "next" || action === "prev") && main.area.paginate && app.site.pageHref) {
      const s = main.store;
      const n = action === "next" ? s.pageLoaded + 1 : s.pageFirst - 1;
      if (n >= 1 && n <= s.pageMax) location.assign(app.site.pageHref(location, n));
    } else handled = false;
    if (handled) e.preventDefault();
  });
}
