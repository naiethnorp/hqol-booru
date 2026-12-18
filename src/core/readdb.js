// Reading progress: the last page read per gallery, for the reader's "continue"
// and the "12/42" chip on cards. Its own IndexedDB database, not the gallery
// cache: that one forgets galleries not seen for a while, and this is the
// user's own data. Kept until it passes MAX_PER_SITE (oldest go first).
//
// Record: { k: "<site>:<id>", site, id, page, pages, at }
// Falls back to memory only (progress lasts for the tab) if IndexedDB is blocked.
// Other tabs of the site hear about changes through a BroadcastChannel, so their
// cards update without a reload. Emits "change" ({ id } or { all: true }).

import { log } from "./log.js";
import { Emitter } from "./events.js";

const DB_NAME = "hqolb-read";
const STORE = "read";
export const MAX_PER_SITE = 10000;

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

function done(tx) {
  return new Promise((res, rej) => {
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

export class ReadDB extends Emitter {
  constructor(site, { idb = globalThis.indexedDB, now = Date.now, max = MAX_PER_SITE, broadcast = typeof BroadcastChannel === "function" } = {}) {
    super();
    this.site = site;
    this.idb = idb;
    this.now = now;
    this.max = max;
    this.map = new Map();
    this.db = null;
    this._loading = null;
    this.channel = null;
    if (broadcast) {
      try {
        this.channel = new BroadcastChannel(`hqolb-read:${site}`);
        this.channel.onmessage = (e) => this._remote(e.data);
      } catch {
        this.channel = null;
      }
    }
  }

  /** A change made in another tab (already stored): take it into memory. */
  _remote(msg) {
    if (!msg) return;
    if (msg.clear) {
      this.map.clear();
      this.emit("change", { all: true });
    } else if (msg.id) {
      this.map.set(String(msg.id), { page: msg.page, pages: msg.pages, at: msg.at });
      this.emit("change", { id: String(msg.id) });
    }
  }

  _post(msg) {
    try {
      this.channel?.postMessage(msg);
    } catch {
      /* ignore */
    }
  }

  close() {
    this.channel?.close();
    this.channel = null;
  }

  /** Load this site's progress into memory (once). */
  load() {
    return (this._loading ||= this._load());
  }

  async _load() {
    try {
      if (!this.idb) throw new Error("no IndexedDB");
      this.db = await openDb(this.idb);
      const range = IDBKeyRange.bound(`${this.site}:`, `${this.site}:\uffff`);
      const recs = await req(this.db.transaction(STORE).objectStore(STORE).getAll(range));
      recs.sort((a, b) => b.at - a.at);
      for (const r of recs.slice(0, this.max)) this.map.set(r.id, { page: r.page, pages: r.pages, at: r.at });
      const old = recs.slice(this.max);
      if (old.length) {
        const tx = this.db.transaction(STORE, "readwrite");
        for (const r of old) tx.objectStore(STORE).delete(r.k);
        await done(tx);
      }
    } catch (e) {
      log.debug("reading progress: IndexedDB unavailable, keeping it in memory", e?.message);
      this.db = null;
    }
    return this.map;
  }

  /** { page, pages, at } or null. Call after load(). */
  get(id) {
    return this.map.get(String(id)) || null;
  }

  async set(id, page, pages) {
    await this.load();
    const rec = { page, pages, at: this.now() };
    this.map.set(String(id), rec);
    this.emit("change", { id: String(id) });
    if (this.db) {
      try {
        const tx = this.db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put({ k: `${this.site}:${id}`, site: this.site, id: String(id), ...rec });
        await done(tx);
      } catch (e) {
        log.debug("reading progress write failed", e?.message);
      }
    }
    this._post({ id: String(id), ...rec });
  }

  /** Forget this site's progress. */
  async clear() {
    await this.load();
    this.map.clear();
    this.emit("change", { all: true });
    if (this.db) {
      const tx = this.db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(IDBKeyRange.bound(`${this.site}:`, `${this.site}:\uffff`));
      await done(tx);
    }
    this._post({ clear: true });
  }
}

/** Card chip text for a progress record, or null. */
export function progressLabel(rec, pages) {
  if (!rec?.page) return null;
  const total = pages || rec.pages;
  if (total && rec.page >= total) return { text: `✓ ${total}p`, done: true };
  return { text: total ? `${rec.page}/${total}` : `p${rec.page}`, done: false };
}
