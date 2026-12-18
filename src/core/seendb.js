// Seen posts: how often each post page was opened (a visit counts again only
// after a gap, see visit()), for the eye chip on cards. Its own IndexedDB
// database, not the post cache: that one forgets posts not seen for a while,
// and this is the user's own data. Kept until it passes MAX_PER_SITE (oldest go first).
//
// Record: { k: "<site>:<id>", site, id, n, at }
// Falls back to memory only (counts last for the tab) if IndexedDB is blocked.
// Other tabs of the site hear about changes through a BroadcastChannel, so their
// cards update without a reload. Emits "change" ({ id } or { all: true }).

import { log } from "./log.js";
import { Emitter } from "./events.js";

const DB_NAME = "hqolb-seen";
const STORE = "seen";
export const MAX_PER_SITE = 50000;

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

export class SeenDB extends Emitter {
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
        this.channel = new BroadcastChannel(`hqolb-seen:${site}`);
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
      this.map.set(String(msg.id), { n: msg.n, at: msg.at });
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

  /** Load this site's counts into memory (once). */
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
      for (const r of recs.slice(0, this.max)) this.map.set(r.id, { n: r.n, at: r.at });
      const old = recs.slice(this.max);
      if (old.length) {
        const tx = this.db.transaction(STORE, "readwrite");
        for (const r of old) tx.objectStore(STORE).delete(r.k);
        await done(tx);
      }
    } catch (e) {
      log.debug("seen posts: IndexedDB unavailable, keeping them in memory", e?.message);
      this.db = null;
    }
    return this.map;
  }

  /** { n, at } or null. Call after load(). */
  get(id) {
    return this.map.get(String(id)) || null;
  }

  /**
   * A visit to a post page: counts when the last one is more than `gapMs` ago
   * (a reload or coming back from the next post doesn't count again).
   * Returns the record.
   */
  async visit(id, gapMs = 15 * 3600 * 1000) {
    await this.load();
    const old = this.get(id);
    if (old && this.now() - old.at < gapMs) return old;
    return this.set(id, (old?.n || 0) + 1);
  }

  async set(id, n) {
    await this.load();
    const rec = { n, at: this.now() };
    this.map.set(String(id), rec);
    this.emit("change", { id: String(id) });
    if (this.db) {
      try {
        const tx = this.db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put({ k: `${this.site}:${id}`, site: this.site, id: String(id), ...rec });
        await done(tx);
      } catch (e) {
        log.debug("seen write failed", e?.message);
      }
    }
    this._post({ id: String(id), ...rec });
    return rec;
  }

  /** Forget this site's counts. */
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
