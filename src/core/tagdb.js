// Tag dictionary (tag id -> [type, name]) for sites whose lists give tag ids
// only. Kept in IndexedDB, in its own database so the gallery DB
// needs no upgrade: one record per tag, so a new tag writes one record
// instead of rewriting the whole dictionary.
//
// Record: { k: "<site>:<id>", site, id, v: [type, name], at }
// Tag names don't expire. Ids the site didn't know (v[1] = "#<id>") are
// asked for again after UNKNOWN_TTL.
//
// Moves an old localStorage dictionary (Cache key "tags") over on first load.
// Falls back to that localStorage key if IndexedDB is blocked.

import { log } from "./log.js";

const DB_NAME = "hqolb-tags";
const STORE = "tags";
export const UNKNOWN_TTL = 30 * 24 * 3600 * 1000;
const LEGACY_KEY = "tags";
const LEGACY_TTL = 30 * 24 * 3600 * 1000;

const req = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

function openDb(idb) {
  return new Promise((resolve, reject) => {
    const r = idb.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "k" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

export const isUnknown = (id, v) => v?.[1] === `#${id}`;

export class TagDB {
  /** cache: the site's Cache (old dictionary, and the fallback). */
  constructor(site, { idb = globalThis.indexedDB, cache = null, now = Date.now } = {}) {
    this.site = site;
    this.idb = idb;
    this.cache = cache;
    this.now = now;
    this.dict = null;
    this.db = null;
    this._loading = null;
  }

  /** The dictionary as a plain object (the same object every time). */
  load() {
    return (this._loading ||= this._load());
  }

  async _load() {
    const dict = {};
    try {
      if (!this.idb) throw new Error("no IndexedDB");
      this.db = await openDb(this.idb);
      const range = IDBKeyRange.bound(`${this.site}:`, `${this.site}:￿`);
      const recs = await req(this.db.transaction(STORE).objectStore(STORE).getAll(range));
      const cutoff = this.now() - UNKNOWN_TTL;
      for (const r of recs) if (!(isUnknown(r.id, r.v) && r.at < cutoff)) dict[r.id] = r.v;
      const legacy = this.cache?.get(LEGACY_KEY);
      if (legacy) {
        const moved = Object.entries(legacy).filter(([id]) => !(id in dict));
        for (const [id, v] of moved) dict[id] = v;
        await this._write(moved);
        this.cache.delete(LEGACY_KEY);
        log.debug("tag dictionary moved to IndexedDB", moved.length);
      }
    } catch (e) {
      log.debug("tag dictionary: IndexedDB unavailable, using localStorage", e?.message);
      this.db = null;
      Object.assign(dict, this.cache?.get(LEGACY_KEY) || {});
    }
    this.dict = dict;
    return dict;
  }

  /** Add entries [[id, [type, name]], ...] to the dictionary and store them. */
  async put(entries) {
    const dict = await this.load();
    for (const [id, v] of entries) dict[id] = v;
    if (!entries.length) return;
    if (this.db) {
      try {
        await this._write(entries);
        return;
      } catch (e) {
        log.debug("tag dictionary write failed", e?.message);
      }
    }
    this.cache?.set(LEGACY_KEY, dict, LEGACY_TTL);
  }

  async _write(entries) {
    if (!entries.length) return;
    const tx = this.db.transaction(STORE, "readwrite");
    const st = tx.objectStore(STORE);
    const at = this.now();
    for (const [id, v] of entries) st.put({ k: `${this.site}:${id}`, site: this.site, id: String(id), v, at });
    await new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  }
}
