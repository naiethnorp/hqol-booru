// Post page: fit the image or video in the window and scroll to it, set the
// video's volume, add the file when the site shows none, count the visit, and
// ← / → through the list the post was opened from (b: back to it, f: fit).

import { settings } from "../core/settings.js";
import { h } from "../core/dom.js";
import { log } from "../core/log.js";

const LIST_KEY = "lastList";
const LIST_TTL = 6 * 3600 * 1000; // ms

const MEDIA_SEL = "video#gelcomVideoPlayer, video#image, #image, .image-container video, .image-container img";

/** Remember the list shown (ids in order, its URL), for ← / → on post pages. */
export function rememberList(app, ids) {
  if (!ids.length) return;
  app.cache?.set(LIST_KEY, { url: location.pathname + location.search, ids }, LIST_TTL);
}

export function onPostPage(app, route) {
  const { site } = app;
  const id = String(route.galleryId);
  let dead = false;
  const cleanups = [];

  const media = () => document.querySelector(MEDIA_SEL);

  /** Fit, scroll, volume: once the element is there. */
  const FIT = { maxWidth: "95vw", maxHeight: "95vh", width: "auto", height: "auto", objectFit: "contain" };
  let fitted = false;
  const fit = (el, on) => {
    fitted = on;
    for (const [k, v] of Object.entries(FIT)) el.style[k] = on ? v : "";
  };
  const setUp = (el) => {
    if (!el || el.dataset.hqolb) return;
    el.dataset.hqolb = "1";
    if (settings.get("postFit")) fit(el, true);
    // The player may be a wrapper around the <video> (danbooru's video component).
    const video = el instanceof HTMLVideoElement ? el : el.querySelector("video");
    if (video) {
      video.volume = Math.max(0, Math.min(1, (Number(settings.get("videoVolume")) || 0) / 100));
      video.loop = !!settings.get("videoLoop");
      if (settings.get("videoAutoplay") && video.paused) video.play().catch(() => {});
    }
    if (settings.get("postScroll")) {
      const scroll = () => !dead && window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 2 });
      scroll();
      // The image's size may change the layout once it loads.
      (video || el).addEventListener(video ? "loadedmetadata" : "load", scroll, { once: true });
    }
  };

  /** No image or video on the page (some posts hide it): add the file ourselves. */
  const fallback = () => {
    if (media() || !site.parseGalleryPage) return;
    const info = site.parseGalleryPage(document);
    if (!info?.file) return;
    const where = document.querySelector("#fit-screen, .image-container, #image-container, #right-col, #content, main");
    if (!where) return;
    const el =
      info.media === "video"
        ? h("video", { id: "hqolb-media", src: info.file, controls: true, playsinline: true })
        : h("img", { id: "hqolb-media", src: info.file, alt: "" });
    where.prepend(el);
    log.debug("post: added the file the page didn't show");
    setUp(el);
  };

  const el = media();
  if (el) setUp(el);
  else {
    // Some boards draw the player late.
    const t = setTimeout(() => (media() ? setUp(media()) : fallback()), 1500);
    cleanups.push(() => clearTimeout(t));
  }

  // The visit counts as seeing the post.
  const gap = Math.max(0, Number(settings.get("seenHours")) || 0) * 3600 * 1000;
  app.seen?.visit(id, gap).catch((e) => log.debug("seen failed", e));

  // ← / → through the list this post was in; b back to it.
  const list = app.cache?.get(LIST_KEY);
  const at = list?.ids?.indexOf(id) ?? -1;
  const onKey = (e) => {
    if (!settings.get("shortcuts") || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const path = e.composedPath();
    if (path.some((x) => x instanceof HTMLElement && (x.isContentEditable || /^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(x.tagName)))) return;
    if (document.querySelector('hqolb-root[data-kind="dialog"]')) return;
    const keys = settings.get("keys");
    const is = (a) => keys[a] && keys[a].toLowerCase() === e.key.toLowerCase();
    let to = null;
    if (at >= 0 && (is("next") || e.key === "ArrowRight") && at + 1 < list.ids.length) to = site.postHref?.(list.ids[at + 1]);
    else if (at >= 0 && (is("prev") || e.key === "ArrowLeft") && at > 0) to = site.postHref?.(list.ids[at - 1]);
    else if (is("back")) to = list?.url || null;
    else if (is("lbFit") && media()) {
      // f: fit to the window or back to the site's own size.
      e.preventDefault();
      e.stopImmediatePropagation();
      fit(media(), !fitted);
      return;
    }
    if (!to) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    location.assign(to);
  };
  window.addEventListener("keydown", onKey, true);
  cleanups.push(() => window.removeEventListener("keydown", onKey, true));

  return {
    destroy() {
      dead = true;
      cleanups.forEach((f) => f());
    },
  };
}
