// Gallery page: save its info to the cache, so list pages don't need to fetch it.

import { log } from "../core/log.js";

export function onGalleryPage(app, route) {
  const { site } = app;
  if (!site.parseGalleryPage || !route.galleryId) return;
  try {
    const info = site.parseGalleryPage(document);
    if (info?.tags?.length) {
      app.galleries?.put(route.galleryId, { tags: info.tags, pages: info.pages ?? null, language: info.language ?? null });
      log.debug("cached gallery", route.galleryId, info.tags.length, "tags");
    }
    if (info?.fav != null && app.favIds) {
      if (info.fav) app.favIds.add(route.galleryId);
      else app.favIds.delete(route.galleryId);
    }
  } catch (e) {
    log.warn("gallery parse failed", e);
  }
}
