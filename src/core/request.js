// Request layer: one request() function plus a per-site queue with
// concurrency, spacing, priority, retry with backoff and cancel.

import { gmXhr, hasGMXhr } from "./env.js";
import { Emitter } from "./events.js";
import { parseHTML, sleep } from "./dom.js";
import { log } from "./log.js";

export class RequestError extends Error {
  /** kind: http | network | challenge | parse | aborted */
  constructor(message, { kind = "http", status = 0, retryAfter = 0, url = "" } = {}) {
    super(message);
    this.name = "RequestError";
    this.kind = kind;
    this.status = status;
    this.retryAfter = retryAfter;
    this.url = url;
  }

  get retryable() {
    return this.kind === "network" || this.status === 429 || this.status >= 500;
  }
}

/** Optional hook set by the active site: (text, url) => boolean. */
let challengeCheck = null;
export function setChallengeCheck(fn) {
  challengeCheck = fn;
}

function sameOrigin(url) {
  try {
    return new URL(url, location.href).origin === location.origin;
  } catch {
    return true;
  }
}

function parseRetryAfter(v) {
  if (!v) return 0;
  const n = Number(v);
  if (!Number.isNaN(n)) return n * 1000;
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : Math.max(0, t - Date.now());
}

/**
 * request(url, { method, headers, body, type: "text"|"json"|"doc", signal })
 * Same-origin goes through fetch (sends the site's cookies); other origins use
 * GM_xmlhttpRequest when available.
 */
export async function request(url, opts = {}) {
  const { method = "GET", headers = {}, body, type = "text", signal } = opts;
  const abs = new URL(url, location.href).href;
  let status, text, retryAfter;

  if (sameOrigin(abs) || !hasGMXhr) {
    let res;
    try {
      res = await fetch(abs, { method, headers, body, credentials: "include", signal });
    } catch (e) {
      if (e.name === "AbortError") throw new RequestError("aborted", { kind: "aborted", url: abs });
      throw new RequestError(e.message || "network error", { kind: "network", url: abs });
    }
    status = res.status;
    retryAfter = parseRetryAfter(res.headers.get("retry-after"));
    text = await res.text();
  } else {
    ({ status, text, retryAfter } = await new Promise((resolve, reject) => {
      const req = gmXhr({
        url: abs,
        method,
        headers,
        data: body,
        onload: (r) => {
          const m = /^retry-after:\s*(.+)$/im.exec(r.responseHeaders || "");
          resolve({ status: r.status, text: r.responseText, retryAfter: parseRetryAfter(m?.[1]) });
        },
        onerror: () => reject(new RequestError("network error", { kind: "network", url: abs })),
        ontimeout: () => reject(new RequestError("timeout", { kind: "network", url: abs })),
      });
      signal?.addEventListener("abort", () => {
        req?.abort?.();
        reject(new RequestError("aborted", { kind: "aborted", url: abs }));
      });
    }));
  }

  if (challengeCheck && typeof text === "string" && challengeCheck(text, abs)) {
    throw new RequestError("bot check page (open the site in a tab to pass it)", { kind: "challenge", status, url: abs });
  }
  if (status < 200 || status >= 300) {
    throw new RequestError(`HTTP ${status}`, { status, retryAfter, url: abs });
  }
  if (type === "json") {
    try {
      return JSON.parse(text);
    } catch {
      throw new RequestError("bad JSON", { kind: "parse", status, url: abs });
    }
  }
  if (type === "doc") return parseHTML(text);
  return text;
}

/**
 * Queue: tasks are async functions. Higher priority runs first; tasks with the
 * same key are merged (the second add returns the first promise and can raise
 * its priority).
 */
export class Queue extends Emitter {
  /** pace: a SharedPace, so the spacing and 429 pauses count across tabs. */
  constructor({ concurrency = 2, delay = 300, retries = 3, backoff = 1500, pace = null } = {}) {
    super();
    this.pace = pace;
    this.concurrency = concurrency;
    this.delay = delay;
    this.retries = retries;
    this.backoff = backoff;
    this.pending = [];
    this.byKey = new Map();
    this.running = 0;
    this.lastStart = 0;
    this.paused = new Map(); // bucket -> until (ms)
    this.done = 0;
    this.failed = 0;
    this.generation = 0;
    this.solving = null; // promise while a bot check is being solved
    this.onChallenge = null; // async (url) => boolean, set by the app
  }

  get size() {
    return this.pending.length + this.running;
  }

  stats() {
    return { pending: this.pending.length, running: this.running, done: this.done, failed: this.failed };
  }

  /**
   * add(fn, { priority, key, bucket, retries })
   * bucket: requests that share a server rate limit. A 429 pauses only its bucket.
   * retries: override the queue default (0 = give up at once).
   * keep: survives clear(), for background work that isn't tied to the page
   *   (loading favorites); clear() is meant for the page being left.
   */
  add(fn, { priority = 0, key, bucket = "default", retries, keep = false } = {}) {
    if (key && this.byKey.has(key)) {
      const t = this.byKey.get(key);
      if (keep) t.keep = true;
      if (priority > t.priority) {
        t.priority = priority;
        this._sort();
      }
      return t.promise;
    }
    const task = { fn, priority, key, bucket, retries: retries ?? this.retries, attempts: 0, gen: this.generation, keep };
    task.promise = new Promise((resolve, reject) => {
      task.resolve = resolve;
      task.reject = reject;
    });
    // Swallow unhandled rejections for fire-and-forget callers.
    task.promise.catch(() => {});
    if (key) this.byKey.set(key, task);
    this.pending.push(task);
    this._sort();
    this.emit("change", this.stats());
    this._pump();
    return task.promise;
  }

  bump(key, priority) {
    const t = this.byKey.get(key);
    if (t && priority > t.priority) {
      t.priority = priority;
      this._sort();
    }
  }

  /**
   * Drop everything waiting except `keep` tasks; running tasks finish but
   * their results are ignored by callers that check generation.
   */
  clear() {
    this.generation++;
    const kept = [];
    for (const t of this.pending) {
      if (t.keep) kept.push(t);
      else t.reject(new RequestError("cancelled", { kind: "aborted" }));
    }
    this.pending = kept;
    for (const [k, t] of this.byKey) if (!t.keep) this.byKey.delete(k);
    this.emit("change", this.stats());
  }

  /** Still wanted: queued since the last clear(), or kept across it. */
  _live(task) {
    return task.keep || task.gen === this.generation;
  }

  _sort() {
    this.pending.sort((a, b) => b.priority - a.priority);
  }

  _pauseOf(bucket) {
    const until = Math.max(this.paused.get(bucket) || 0, this.pace?.pauseOf(bucket) || 0);
    return until > Date.now() ? until : 0;
  }

  /** Next runnable task (its bucket isn't paused), or the time to wait. */
  _next() {
    let soonest = Infinity;
    for (let i = 0; i < this.pending.length; i++) {
      const until = this._pauseOf(this.pending[i].bucket);
      if (!until) return { index: i };
      soonest = Math.min(soonest, until);
    }
    return { wait: soonest - Date.now() };
  }

  async _pump() {
    if (this._pumping) return;
    this._pumping = true;
    try {
      while (this.pending.length && this.running < this.concurrency) {
        if (this.solving) await this.solving;
        const spacing = this.lastStart + this.delay - Date.now();
        if (spacing > 0) await sleep(spacing);
        if (!this.pending.length) break;
        let next = this._next();
        if (next.index != null && this.pace) {
          // Wait for this tab's turn among every tab of the site; the queue can change meanwhile.
          await this.pace.claim(this.delay);
          if (this.solving || !this.pending.length) continue;
          next = this._next();
        }
        if (next.index == null) {
          // Everything waiting is paused: come back when the first pause ends.
          clearTimeout(this._wake);
          this._wake = setTimeout(() => this._pump(), Math.max(50, next.wait));
          break;
        }
        const [task] = this.pending.splice(next.index, 1);
        this.lastStart = Date.now();
        this.running++;
        this._run(task);
      }
    } finally {
      this._pumping = false;
    }
  }

  async _run(task) {
    try {
      const value = await task.fn();
      this.done++;
      this._finish(task);
      task.resolve(value);
    } catch (e) {
      const err = e instanceof RequestError ? e : new RequestError(e?.message || String(e), { kind: "parse" });
      // Bot check: solve it once (shared by every task), then retry this task.
      if (err.kind === "challenge" && this.onChallenge && !task.challengeTried && this._live(task)) {
        task.challengeTried = true;
        if (!this.solving) {
          this.emit("challenge", { url: err.url });
          this.solving = Promise.resolve(this.onChallenge(err.url))
            .catch(() => false)
            .finally(() => (this.solving = null));
        }
        this.running--;
        this.solving.then(() => this._requeue(task));
        return;
      }
      if (err.status === 429) {
        const pause = Math.max(err.retryAfter || 0, this.backoff * 2 ** task.attempts);
        this.paused.set(task.bucket, Date.now() + pause);
        this.pace?.pause(task.bucket, Date.now() + pause);
        this.emit("ratelimit", { bucket: task.bucket, ms: pause });
      }
      if (err.retryable && task.attempts < task.retries && this._live(task)) {
        task.attempts++;
        const wait = err.status === 429 ? 0 : Math.max(err.retryAfter, this.backoff * 2 ** (task.attempts - 1));
        log.debug("retry", err.url, err.status, `in ${wait}ms`);
        this.running--;
        setTimeout(() => this._requeue(task), wait);
        return;
      }
      this.failed++;
      this._finish(task);
      task.reject(err);
    }
    this.running--;
    this.emit("change", this.stats());
    this._pump();
  }

  /** Put a retrying task back, unless the queue was cleared meanwhile (the page it was for is gone). */
  _requeue(task) {
    if (!this._live(task)) {
      this._finish(task);
      task.reject(new RequestError("cancelled", { kind: "aborted" }));
      this.emit("change", this.stats());
      return;
    }
    this.pending.push(task);
    this._sort();
    this._pump();
  }

  _finish(task) {
    if (task.key && this.byKey.get(task.key) === task) this.byKey.delete(task.key);
  }
}
