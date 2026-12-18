// Small values (favorites, …) in localStorage with expiry, namespaced
// per site. Gallery info and tag dictionaries live in IndexedDB: see gallerydb.js, tagdb.js.
//   hqolb:<site>:<key> = {"v": value, "e": expiresAt|0}
// Data format version: bump CACHE_VERSION to drop old entries on load.

import { log } from "./log.js";

const CACHE_VERSION = 2; // 2: gallery info moved to IndexedDB (gallerydb.js)
const VERSION_KEY = "hqolb:cache-version";

export class Cache {
  constructor(site) {
    this.prefix = `hqolb:${site}:`;
    try {
      if (localStorage.getItem(VERSION_KEY) !== String(CACHE_VERSION)) {
        this.clearAll();
        localStorage.setItem(VERSION_KEY, String(CACHE_VERSION));
      }
    } catch {
      /* no storage */
    }
  }

  get(key) {
    try {
      const raw = localStorage.getItem(this.prefix + key);
      if (raw == null) return undefined;
      const { v, e } = JSON.parse(raw);
      if (e && e < Date.now()) {
        localStorage.removeItem(this.prefix + key);
        return undefined;
      }
      return v;
    } catch {
      return undefined;
    }
  }

  /** ttl in ms; 0 = no expiry. */
  set(key, value, ttl = 0) {
    const raw = JSON.stringify({ v: value, e: ttl ? Date.now() + ttl : 0 });
    try {
      localStorage.setItem(this.prefix + key, raw);
    } catch (e) {
      log.warn("cache full, pruning", e?.name);
      this.prune(true);
      try {
        localStorage.setItem(this.prefix + key, raw);
      } catch {
        /* give up */
      }
    }
  }

  delete(key) {
    try {
      localStorage.removeItem(this.prefix + key);
    } catch {
      /* ignore */
    }
  }

  keys() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(this.prefix)) out.push(k);
      }
    } catch {
      /* ignore */
    }
    return out;
  }

  /** Remove expired entries; with `aggressive`, also the oldest half of the rest. */
  prune(aggressive = false) {
    const now = Date.now();
    const live = [];
    for (const k of this.keys()) {
      try {
        const { e } = JSON.parse(localStorage.getItem(k));
        if (e && e < now) localStorage.removeItem(k);
        else if (!k.startsWith(this.prefix + "g:")) live.push([k, e || Infinity]);
      } catch {
        localStorage.removeItem(k);
      }
    }
    if (aggressive) {
      live.sort((a, b) => a[1] - b[1]);
      live.slice(0, Math.ceil(live.length / 2)).forEach(([k]) => localStorage.removeItem(k));
    }
  }

  clearAll() {
    try {
      const all = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith("hqolb:") && k !== VERSION_KEY && !k.startsWith("hqolb:gm:") && k !== "hqolb:debug") all.push(k);
      }
      all.forEach((k) => localStorage.removeItem(k));
    } catch {
      /* ignore */
    }
  }
}
