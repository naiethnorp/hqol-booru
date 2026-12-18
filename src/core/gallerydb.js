// Gallery info cache (tags, pages, language) in IndexedDB, with a memory layer
// in front so list code can read it synchronously after one batch load.
//
// Record: { k: "<site>:<id>", site, id, v, seen, fetched, gone? }
//   seen     last time the gallery appeared in a list or tooltip (sliding expiry)
//   fetched  when the info was fetched (refreshed quietly after REFRESH_AFTER)
//   gone     the site answered 404; kept for GONE_TTL so it isn't re-requested
//
// Falls back to localStorage (old layout, hqolb:<site>:g:<id>) if IndexedDB is
// blocked, and to memory only if that fails too.

import { log } from "./log.js";

const DB_NAME = "hqolb";
const DB_VERSION = 1;
const STORE = "galleries";
const DAY = 24 * 3600 * 1000;
export const REFRESH_AFTER = 90 * DAY;
export const GONE_TTL = DAY;
const TOUCH_EVERY = 12 * 3600 * 1000; // don't rewrite `seen` more often than this
const PRUNE_EVERY = DAY;

const req = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

function openDb(idb) {
  return new Promise((resolve, reject) => {
    const r = idb.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: "k" });
        s.createIndex("site_seen", ["site", "seen"]);
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

/** IndexedDB backend. */
class IdbBackend {
  constructor(idb) {
    this.ready = openDb(idb);
  }
  async getMany(keys) {
    const db = await this.ready;
    const st = db.transaction(STORE).objectStore(STORE);
    return Promise.all(keys.map((k) => req(st.get(k))));
  }
  async putMany(recs) {
    const db = await this.ready;
    const tx = db.transaction(STORE, "readwrite");
    const st = tx.objectStore(STORE);
    for (const r of recs) st.put(r);
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  }
  /** Delete this site's records not seen since `cutoff`, then the least recently seen beyond `max`. */
  async prune(site, cutoff, max) {
    const db = await this.ready;
    const tx = db.transaction(STORE, "readwrite");
    const idx = tx.objectStore(STORE).index("site_seen");
    let removed = 0;
    await new Promise((res, rej) => {
      const c = idx.openCursor(IDBKeyRange.bound([site, 0], [site, cutoff]));
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return res();
        cur.delete();
        removed++;
        cur.continue();
      };
      c.onerror = () => rej(c.error);
    });
    const range = IDBKeyRange.bound([site, -Infinity], [site, Infinity]);
    const count = await req(idx.count(range));
    let extra = count - max;
    if (extra > 0) {
      await new Promise((res, rej) => {
        const c = idx.openCursor(range);
        c.onsuccess = () => {
          const cur = c.result;
          if (!cur || extra <= 0) return res();
          cur.delete();
          removed++;
          extra--;
          cur.continue();
        };
        c.onerror = () => rej(c.error);
      });
    }
    return removed;
  }
  async stats(site) {
    const db = await this.ready;
    const idx = db.transaction(STORE).objectStore(STORE).index("site_seen");
    let count = 0;
    let bytes = 0;
    await new Promise((res, rej) => {
      const c = idx.openCursor(IDBKeyRange.bound([site, -Infinity], [site, Infinity]));
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return res();
        count++;
        bytes += JSON.stringify(cur.value).length;
        cur.continue();
      };
      c.onerror = () => rej(c.error);
    });
    return { count, bytes };
  }
  async clear(site) {
    const db = await this.ready;
    const tx = db.transaction(STORE, "readwrite");
    const idx = tx.objectStore(STORE).index("site_seen");
    await new Promise((res, rej) => {
      const c = idx.openCursor(IDBKeyRange.bound([site, -Infinity], [site, Infinity]));
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return res();
        cur.delete();
        cur.continue();
      };
      c.onerror = () => rej(c.error);
    });
  }
}

/** localStorage backend: one key per gallery, for browsers that block IndexedDB. */
class LsBackend {
  constructor(site) {
    this.prefix = `hqolb:${site}:g:`;
  }
  _key(k) {
    return this.prefix + k.slice(k.indexOf(":") + 1);
  }
  _all() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(this.prefix)) out.push(k);
    }
    return out;
  }
  async getMany(keys) {
    return keys.map((k) => {
      try {
        return JSON.parse(localStorage.getItem(this._key(k)) || "null") || undefined;
      } catch {
        return undefined;
      }
    });
  }
  async putMany(recs) {
    for (const r of recs) {
      try {
        localStorage.setItem(this._key(r.k), JSON.stringify(r));
      } catch {
        await this.prune(r.site, Infinity, Math.floor(this._all().length / 2));
        try {
          localStorage.setItem(this._key(r.k), JSON.stringify(r));
        } catch {
          /* full */
        }
      }
    }
  }
  async prune(site, cutoff, max) {
    const live = [];
    let removed = 0;
    for (const k of this._all()) {
      let seen = 0;
      try {
        seen = JSON.parse(localStorage.getItem(k)).seen || 0;
      } catch {
        /* broken: drop */
      }
      if (seen <= cutoff) {
        localStorage.removeItem(k);
        removed++;
      } else live.push([k, seen]);
    }
    live.sort((a, b) => a[1] - b[1]);
    for (const [k] of live.slice(0, Math.max(0, live.length - max))) {
      localStorage.removeItem(k);
      removed++;
    }
    return removed;
  }
  async stats() {
    const keys = this._all();
    return { count: keys.length, bytes: keys.reduce((n, k) => n + (localStorage.getItem(k)?.length || 0), 0) };
  }
  async clear() {
    this._all().forEach((k) => localStorage.removeItem(k));
  }
}

/** Memory only (no storage at all). */
class MemBackend {
  async getMany(keys) {
    return keys.map(() => undefined);
  }
  async putMany() {}
  async prune() {
    return 0;
  }
  async stats() {
    return { count: 0, bytes: 0 };
  }
  async clear() {}
}

function pickBackend(site, idb) {
  try {
    if (idb) return new IdbBackend(idb);
  } catch (e) {
    log.warn("IndexedDB unavailable", e);
  }
  try {
    localStorage.length;
    return new LsBackend(site);
  } catch {
    return new MemBackend();
  }
}

export class GalleryDB {
  /** @param site site id; @param opts.idb indexedDB factory (tests); opts.now clock (tests) */
  constructor(site, { idb = globalThis.indexedDB, now = () => Date.now(), backend } = {}) {
    this.site = site;
    this.now = now;
    this.mem = new Map(); // id -> record (null = known missing)
    this.dirty = new Map();
    this.backend = backend || pickBackend(site, idb);
    if (this.backend instanceof IdbBackend) {
      // Blocked or broken IndexedDB (e.g. private mode in some browsers): switch to localStorage.
      this.backend.ready.catch((e) => {
        log.warn("IndexedDB failed, using localStorage", e?.message || e);
        this.backend = pickBackend(site, null);
      });
    }
  }

  _k(id) {
    return `${this.site}:${id}`;
  }

  /** Load records for these ids into memory (and mark them seen). */
  async load(ids) {
    const want = [...new Set(ids.map(String))].filter((id) => !this.mem.has(id));
    if (want.length) {
      let recs = [];
      try {
        recs = await this.backend.getMany(want.map((id) => this._k(id)));
      } catch (e) {
        log.warn("gallery cache read failed", e?.message || e);
      }
      want.forEach((id, i) => {
        if (!this.mem.has(id)) this.mem.set(id, recs[i] || null);
      });
    }
    this.touch(ids);
  }

  /** Sync read after load(): { info, stale } | { gone: true } | undefined. */
  peek(id) {
    const r = this.mem.get(String(id));
    if (!r) return undefined;
    const now = this.now();
    if (r.gone) return now - r.fetched < GONE_TTL ? { gone: true } : undefined;
    return { info: r.v, stale: now - r.fetched > REFRESH_AFTER };
  }

  put(id, info) {
    const now = this.now();
    this._write({ k: this._k(id), site: this.site, id: String(id), v: info, seen: now, fetched: now });
  }

  putGone(id) {
    const now = this.now();
    this._write({ k: this._k(id), site: this.site, id: String(id), v: null, gone: true, seen: now, fetched: now });
  }

  /** Restart the expiry clock of records that showed up again. */
  touch(ids) {
    const now = this.now();
    for (const id of ids) {
      const r = this.mem.get(String(id));
      if (r && !r.gone && now - r.seen > TOUCH_EVERY) this._write({ ...r, seen: now });
    }
  }

  _write(rec) {
    this.mem.set(rec.id, rec);
    this.dirty.set(rec.k, rec);
    if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 300);
  }

  async flush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.dirty.size) return;
    const recs = [...this.dirty.values()];
    this.dirty.clear();
    try {
      await this.backend.putMany(recs);
    } catch (e) {
      log.warn("gallery cache write failed", e?.message || e);
    }
  }

  /** Drop records not seen for `days`, then the least recently seen beyond `max`. */
  async prune({ days, max, force = false } = {}) {
    const mark = `hqolb:${this.site}:pruned`;
    const now = this.now();
    try {
      if (!force && now - Number(localStorage.getItem(mark) || 0) < PRUNE_EVERY) return 0;
      localStorage.setItem(mark, String(now));
    } catch {
      /* no localStorage: prune every time */
    }
    await this.flush();
    try {
      const n = await this.backend.prune(this.site, now - days * DAY, max);
      if (n) log.debug("gallery cache pruned", n);
      return n;
    } catch (e) {
      log.warn("gallery cache prune failed", e?.message || e);
      return 0;
    }
  }

  async stats() {
    await this.flush();
    return this.backend.stats(this.site);
  }

  async clear() {
    this.mem.clear();
    this.dirty.clear();
    await this.backend.clear(this.site);
  }
}
