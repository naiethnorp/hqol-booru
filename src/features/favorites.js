// Favorites: load the user's favorite ids in the background (cached), and
// keep them in sync when the user uses the site's own favorite button.

import { onSiteResponse } from "../core/hooks.js";
import { log } from "../core/log.js";

const FAV_TTL = 6 * 3600 * 1000;

export function initFavorites(app) {
  const fav = app.site.favorites;
  if (!fav) return;

  const cached = app.cache.get("favs") || app.cache.get("favs-partial")?.ids;
  if (cached) app.favIds = new Set(cached);

  // Full list: refreshed every FAV_TTL. Partial progress survives 429s and reloads.
  app.loadFavorites = async (force = false) => {
    if (!fav.loadAll || !fav.available?.()) return;
    if (!force && app.cache.get("favs")) return;
    if (app.favLoading) return;
    app.favLoading = true;
    const state = force ? null : app.cache.get("favs-partial");
    try {
      const ids = await fav.loadAll(app, {
        state,
        onPage: ({ ids, page, done }) => {
          app.favIds = new Set([...(app.favIds || []), ...ids]);
          if (!done) app.cache.set("favs-partial", { page, ids: [...ids] }, FAV_TTL);
          app.events.emit("favs");
        },
      });
      if (!ids) return; // not logged in
      app.favIds = ids;
      app.cache.set("favs", [...ids], FAV_TTL);
      app.cache.delete("favs-partial");
      app.events.emit("favs");
      log.debug("favorites loaded", ids.size);
    } catch (e) {
      log.debug("favorites paused", e?.status || e?.message);
    } finally {
      app.favLoading = false;
    }
  };

  /** Galleries seen on the site's favorites page are favorites. */
  app.addFavorites = (ids) => {
    if (!ids.length) return;
    app.favIds = new Set([...(app.favIds || []), ...ids]);
  };

  const set = (id, on) => {
    if (!app.favIds) app.favIds = new Set();
    if (on) app.favIds.add(id);
    else app.favIds.delete(id);
    app.cache.set("favs", [...app.favIds], FAV_TTL);
    app.events.emit("favs");
  };

  /** Add or remove a favorite with the site's own endpoint (no button uses it yet). Returns the new state. */
  app.setFavorite = async (id, on) => {
    if (!fav.set) throw new Error("not supported on this site");
    const now = await fav.set(app, id, on);
    set(String(id), !!now);
    return !!now;
  };

  onSiteResponse(
    (url, method) => !!fav.watch?.(url, method),
    async ({ url, method, status, text }) => {
      if (status < 200 || status >= 300) return;
      const hit = fav.watch(url, method);
      if (!hit) return;
      if (!hit.id) return app.loadFavorites(true);
      let on = hit.fav;
      if (on === undefined && fav.fromResponse) on = fav.fromResponse(text);
      if (on === undefined && fav.check) {
        try {
          on = await fav.check(app, hit.id);
        } catch {
          return;
        }
      }
      if (on !== undefined) set(String(hit.id), !!on);
    },
  );
}
