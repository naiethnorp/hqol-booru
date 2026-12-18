// Post media helpers shared by every site: resolution class, file type,
// duration, file size, rating.

const VIDEO_EXT = new Set(["mp4", "webm", "mkv", "mov", "m4v"]);
// zip: Pixiv ugoira (frames in a zip), as danbooru stores it.
const ANIMATED_EXT = new Set(["gif", "apng", "zip"]);

/** File extension of a URL or file name, lower case, without the dot ("jpg"), or null. */
export function extOf(url) {
  const m = String(url || "")
    .split(/[?#]/)[0]
    .match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : null;
}

/** "image" | "animated" | "video" from an extension (and the site's tags: animated png/webp). */
export function mediaOf(ext, { animated = false } = {}) {
  if (VIDEO_EXT.has(ext)) return "video";
  if (ANIMATED_EXT.has(ext) || animated) return "animated";
  return "image";
}

/** Resolution class of width × height, by the shorter side's usual names: LD SD HD FHD 2K 4K 8K. */
export function resClass(w, h) {
  if (!(w > 0 && h > 0)) return null;
  const lo = Math.min(w, h);
  const hi = Math.max(w, h);
  if (hi >= 7680 && lo >= 4320) return "8K";
  if (hi >= 3840 && lo >= 2160) return "4K";
  if (hi >= 2560 && lo >= 1440) return "2K";
  if (lo >= 1080) return "FHD";
  if (lo >= 720) return "HD";
  if (lo >= 480) return "SD";
  return "LD";
}

/** Seconds -> "m:ss" or "h:mm:ss". */
export function fmtDuration(s) {
  if (typeof s !== "number" || !(s >= 0)) return null;
  const t = Math.round(s);
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, "0");
  return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
}

/** Bytes -> "820 KB", "1.4 MB". */
export function fmtSize(bytes) {
  if (!(bytes > 0)) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** Ratings, normalized: g(eneral) s(ensitive / safe) q(uestionable) e(xplicit). */
export const RATINGS = { g: "General", s: "Sensitive", q: "Questionable", e: "Explicit" };

/**
 * A site's rating -> g | s | q | e, or null. Gelbooru 0.2 boards use
 * safe / questionable / explicit, where "safe" is the lowest: it maps to g.
 */
export function normRating(v) {
  const s = String(v ?? "")
    .trim()
    .toLowerCase();
  if (!s) return null;
  if (s === "general" || s === "g" || s === "safe") return "g";
  if (s === "sensitive" || s === "s") return "s";
  if (s.startsWith("q")) return "q";
  if (s.startsWith("e")) return "e";
  return null;
}
