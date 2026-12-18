// ==UserScript==
// @name        HQoL Booru
// @namespace   https://greasyfork.org/users/801832
// @version     1.0.1
// @description Your QoL Booru Tools
// @author      Naieth
// @license     AGPL-3.0-or-later
// @match       https://danbooru.donmai.us/*
// @match       https://gelbooru.com/*
// @match       https://rule34.xxx/*
// @match       https://xbooru.com/*
// @connect     danbooru.donmai.us
// @connect     cdn.donmai.us
// @connect     gelbooru.com
// @connect     img2.gelbooru.com
// @connect     img3.gelbooru.com
// @connect     img4.gelbooru.com
// @connect     video-cdn1.gelbooru.com
// @connect     video-cdn2.gelbooru.com
// @connect     video-cdn3.gelbooru.com
// @connect     video-cdn4.gelbooru.com
// @connect     rule34.xxx
// @connect     api.rule34.xxx
// @connect     wimg.rule34.xxx
// @connect     xbooru.com
// @connect     img.xbooru.com
// @grant       GM_xmlhttpRequest
// @grant       GM_getValue
// @grant       GM_setValue
// @grant       GM_deleteValue
// @grant       GM_registerMenuCommand
// @grant       GM_setClipboard
// @grant       GM_addValueChangeListener
// @run-at      document-start
// @noframes
// ==/UserScript==

(() => {
  // src/core/env.js
  var hasGM = typeof GM_getValue === "function";
  var hasGMXhr = typeof GM_xmlhttpRequest === "function";
  var pageWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : typeof window !== "undefined" ? window : globalThis;
  function gmGet(key, fallback) {
    try {
      if (hasGM) return GM_getValue(key, fallback);
      const raw = localStorage.getItem("hqolb:gm:" + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  function gmSet(key, value) {
    try {
      if (hasGM) return GM_setValue(key, value);
      localStorage.setItem("hqolb:gm:" + key, JSON.stringify(value));
    } catch {
    }
  }
  function gmListen(key, cb) {
    try {
      if (typeof GM_addValueChangeListener === "function") {
        GM_addValueChangeListener(key, (_name, _old, value, remote) => cb(value, remote));
      } else if (typeof addEventListener === "function") {
        addEventListener("storage", (e) => {
          if (e.key === "hqolb:gm:" + key) cb(e.newValue == null ? void 0 : JSON.parse(e.newValue), true);
        });
      }
    } catch {
    }
  }
  function gmXhr(details) {
    return typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest(details) : null;
  }
  function gmMenu(label, fn) {
    if (typeof GM_registerMenuCommand === "function") GM_registerMenuCommand(label, fn);
  }
  async function gmClipboard(text) {
    try {
      if (typeof GM_setClipboard === "function") {
        GM_setClipboard(text, "text");
        return true;
      }
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  // src/core/events.js
  var Emitter = class {
    constructor() {
      this._handlers = /* @__PURE__ */ new Map();
    }
    on(type, fn) {
      if (!this._handlers.has(type)) this._handlers.set(type, /* @__PURE__ */ new Set());
      this._handlers.get(type).add(fn);
      return () => this.off(type, fn);
    }
    off(type, fn) {
      this._handlers.get(type)?.delete(fn);
    }
    emit(type, payload) {
      for (const fn of this._handlers.get(type) || []) {
        try {
          fn(payload);
        } catch (e) {
          console.error("[hqolb] handler error", type, e);
        }
      }
    }
  };

  // src/core/dom.js
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === "class") el.className = Array.isArray(v) ? v.filter(Boolean).join(" ") : v;
        else if (k === "style" && typeof v === "object") {
          for (const [p, pv] of Object.entries(v)) p.startsWith("--") ? el.style.setProperty(p, pv) : el.style[p] = pv;
        } else if (k === "dataset") Object.assign(el.dataset, v);
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "text") el.textContent = v;
        else if (k === "value" || k === "checked" || k === "selected" || k === "disabled" || k === "hidden") el[k] = v;
        else if (k in el && typeof v !== "string") el[k] = v;
        else el.setAttribute(k, v === true ? "" : v);
      }
    }
    append(el, children);
    return el;
  }
  function append(el, children) {
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  function svg(tag, attrs, ...children) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    for (const c of children.flat()) if (c) el.append(c);
    return el;
  }
  function clear(el) {
    while (el.firstChild) el.firstChild.remove();
    return el;
  }
  function waitFor(selector, { root: root2 = document, timeout = 1e4 } = {}) {
    const found = root2.querySelector(selector);
    if (found) return Promise.resolve(found);
    return new Promise((resolve) => {
      const obs = new MutationObserver(() => {
        const el = root2.querySelector(selector);
        if (el) {
          obs.disconnect();
          clearTimeout(timer);
          resolve(el);
        }
      });
      obs.observe(root2 === document ? document.documentElement : root2, { childList: true, subtree: true });
      const timer = setTimeout(() => {
        obs.disconnect();
        resolve(null);
      }, timeout);
    });
  }
  function domReady() {
    if (document.readyState !== "loading") return Promise.resolve();
    return new Promise((r) => document.addEventListener("DOMContentLoaded", r, { once: true }));
  }
  function parseHTML(text) {
    return new DOMParser().parseFromString(text, "text/html");
  }
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // src/core/log.js
  function storageFlag() {
    try {
      return localStorage.getItem("hqolb:debug") === "1";
    } catch {
      return false;
    }
  }
  var debug = storageFlag();
  function setDebug(on) {
    debug = !!on || storageFlag();
  }
  var log = {
    debug: (...a) => debug && console.debug("[hqolb]", ...a),
    info: (...a) => console.info("[hqolb]", ...a),
    warn: (...a) => console.warn("[hqolb]", ...a),
    error: (...a) => console.error("[hqolb]", ...a)
  };

  // src/core/request.js
  var RequestError = class extends Error {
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
  };
  var challengeCheck = null;
  function setChallengeCheck(fn) {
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
    if (!Number.isNaN(n)) return n * 1e3;
    const t = Date.parse(v);
    return Number.isNaN(t) ? 0 : Math.max(0, t - Date.now());
  }
  async function request(url, opts = {}) {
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
        const req4 = gmXhr({
          url: abs,
          method,
          headers,
          data: body,
          onload: (r) => {
            const m = /^retry-after:\s*(.+)$/im.exec(r.responseHeaders || "");
            resolve({ status: r.status, text: r.responseText, retryAfter: parseRetryAfter(m?.[1]) });
          },
          onerror: () => reject(new RequestError("network error", { kind: "network", url: abs })),
          ontimeout: () => reject(new RequestError("timeout", { kind: "network", url: abs }))
        });
        signal?.addEventListener("abort", () => {
          req4?.abort?.();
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
  var Queue = class extends Emitter {
    /** pace: a SharedPace, so the spacing and 429 pauses count across tabs. */
    constructor({ concurrency = 2, delay = 300, retries = 3, backoff = 1500, pace = null } = {}) {
      super();
      this.pace = pace;
      this.concurrency = concurrency;
      this.delay = delay;
      this.retries = retries;
      this.backoff = backoff;
      this.pending = [];
      this.byKey = /* @__PURE__ */ new Map();
      this.running = 0;
      this.lastStart = 0;
      this.paused = /* @__PURE__ */ new Map();
      this.done = 0;
      this.failed = 0;
      this.generation = 0;
      this.solving = null;
      this.onChallenge = null;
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
      task.promise.catch(() => {
      });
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
            await this.pace.claim(this.delay);
            if (this.solving || !this.pending.length) continue;
            next = this._next();
          }
          if (next.index == null) {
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
        if (err.kind === "challenge" && this.onChallenge && !task.challengeTried && this._live(task)) {
          task.challengeTried = true;
          if (!this.solving) {
            this.emit("challenge", { url: err.url });
            this.solving = Promise.resolve(this.onChallenge(err.url)).catch(() => false).finally(() => this.solving = null);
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
  };

  // src/core/model.js
  var PLAIN_NS = /* @__PURE__ */ new Set(["", "tag", "tags", "general", "meta"]);
  var AUTHOR_NS = /* @__PURE__ */ new Set(["artist"]);
  function authorKey(name) {
    return `author:${name}`;
  }
  function isAuthorKey(key) {
    const ns = key.slice(0, Math.max(0, key.indexOf(":")));
    return ns === "author" || AUTHOR_NS.has(ns);
  }
  function tagKey(t) {
    return !t.ns || t.ns === "tag" ? t.name : `${t.ns}:${t.name}`;
  }
  function normName(s) {
    return String(s || "").toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
  }
  function makeTag(ns, name) {
    return { ns: normName(ns) || "tag", name: normName(name) };
  }
  function plainNames(item) {
    return new Set((item.tags || []).filter((t) => PLAIN_NS.has(t.ns)).map((t) => t.name));
  }
  function entryHits(w, names) {
    const name = normName(w.name);
    if (!(names.has(name) || (w.match || []).some((m) => names.has(m)))) return false;
    return !(w.unless || []).some((u) => names.has(u));
  }
  function highlightsOf(item, highlightTags) {
    if (!item.tags) return [];
    const names = plainNames(item);
    return highlightTags.filter((w) => entryHits(w, names));
  }
  function cancelledOf(item, list) {
    if (!item.tags) return /* @__PURE__ */ new Set();
    const names = plainNames(item);
    return new Set(list.filter((w) => w.unless?.length && names.has(normName(w.name)) && !entryHits(w, names)).map((w) => normName(w.name)));
  }
  function authorsOf(item, list) {
    if (!item.tags) return [];
    const names = new Set(item.tags.filter((t) => AUTHOR_NS.has(t.ns)).map((t) => t.name));
    return list.filter((w) => names.has(normName(w.name)));
  }
  var LANGUAGES = {
    en: "English",
    ja: "Japanese",
    zh: "Chinese",
    ko: "Korean",
    es: "Spanish",
    fr: "French",
    de: "German",
    pt: "Portuguese",
    ru: "Russian",
    vi: "Vietnamese",
    th: "Thai",
    id: "Indonesian",
    zxx: "No text",
    other: "Other"
  };
  var LANG_COUNTRY = {
    en: "GB",
    ja: "JP",
    zh: "CN",
    ko: "KR",
    es: "ES",
    fr: "FR",
    de: "DE",
    pt: "BR",
    ru: "RU",
    vi: "VN",
    th: "TH",
    id: "ID"
  };
  function flagOf(lang) {
    const cc = LANG_COUNTRY[lang];
    return cc ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : null;
  }

  // src/core/media.js
  var VIDEO_EXT = /* @__PURE__ */ new Set(["mp4", "webm", "mkv", "mov", "m4v"]);
  var ANIMATED_EXT = /* @__PURE__ */ new Set(["gif", "apng", "zip"]);
  function extOf(url) {
    const m = String(url || "").split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i);
    return m ? m[1].toLowerCase() : null;
  }
  function mediaOf(ext, { animated = false } = {}) {
    if (VIDEO_EXT.has(ext)) return "video";
    if (ANIMATED_EXT.has(ext) || animated) return "animated";
    return "image";
  }
  function resClass(w, h2) {
    if (!(w > 0 && h2 > 0)) return null;
    const lo = Math.min(w, h2);
    const hi = Math.max(w, h2);
    if (hi >= 7680 && lo >= 4320) return "8K";
    if (hi >= 3840 && lo >= 2160) return "4K";
    if (hi >= 2560 && lo >= 1440) return "2K";
    if (lo >= 1080) return "FHD";
    if (lo >= 720) return "HD";
    if (lo >= 480) return "SD";
    return "LD";
  }
  function fmtDuration(s) {
    if (typeof s !== "number" || !(s >= 0)) return null;
    const t = Math.round(s);
    const hh = Math.floor(t / 3600);
    const mm = Math.floor(t % 3600 / 60);
    const ss = String(t % 60).padStart(2, "0");
    return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
  }
  function fmtSize(bytes) {
    if (!(bytes > 0)) return null;
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    const mb = bytes / (1024 * 1024);
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  }
  var RATINGS = { g: "General", s: "Sensitive", q: "Questionable", e: "Explicit" };
  function normRating(v) {
    const s = String(v ?? "").trim().toLowerCase();
    if (!s) return null;
    if (s === "general" || s === "g" || s === "safe") return "g";
    if (s === "sensitive" || s === "s") return "s";
    if (s.startsWith("q")) return "q";
    if (s.startsWith("e")) return "e";
    return null;
  }

  // src/sites/common.js
  function withParam(loc, key, value) {
    const sp = new URLSearchParams(loc.search);
    if (value == null) sp.delete(key);
    else sp.set(key, String(value));
    const q = sp.toString();
    return loc.pathname + (q ? `?${q}` : "");
  }
  function intFrom(s) {
    const m = String(s ?? "").replace(/[,.\s](?=\d{3}\b)/g, "").match(/\d+/);
    return m ? parseInt(m[0], 10) : null;
  }
  function absUrl(href, base) {
    try {
      return new URL(href, base || location.href).href;
    } catch {
      return href;
    }
  }
  function maxPageFromLinks(root2, selector, re) {
    let max = 0;
    for (const a of root2.querySelectorAll(selector)) {
      const m = (a.getAttribute("href") || "").match(re);
      if (m) max = Math.max(max, parseInt(m[1], 10));
      const t = parseInt((a.textContent || "").trim(), 10);
      if (!Number.isNaN(t) && /^\d+$/.test((a.textContent || "").trim())) max = Math.max(max, t);
    }
    return max || null;
  }

  // src/core/highlight.js
  var MAX_CODE = 32;
  var HEART = "M50 88C20 66 0 48 0 26C0 11 12 0 26 0C37 0 45 6 50 14C55 6 63 0 74 0C88 0 100 11 100 26C100 48 80 66 50 88Z";
  var NTR_ICON = "data:image/svg+xml," + encodeURIComponent(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">`,
      `<mask id="moon">`,
      `<rect width="64" height="64" fill="#fff"/>`,
      `<circle cx="38" cy="25" r="24.5" fill="#000"/>`,
      `<path transform="translate(21.5 7) scale(.41)" d="${HEART}" fill="#000" stroke="#000" stroke-width="12" stroke-linejoin="round"/>`,
      `</mask>`,
      `<mask id="crack">`,
      `<rect width="64" height="64" fill="#fff"/>`,
      `<polyline points="42,2 42,12 36.5,19 45,26 37.5,35 41,48" fill="none" stroke="#000" stroke-width="4.5"/>`,
      `</mask>`,
      `<g fill="#fff">`,
      `<circle cx="27" cy="35" r="26" mask="url(#moon)"/>`,
      `<g mask="url(#crack)">`,
      `<path transform="translate(21.5 7) scale(.41)" d="${HEART}"/>`,
      `</g>`,
      `</g>`,
      `</svg>`
    ].join("")
  );
  function defaultHighlights(extra = []) {
    return [
      { name: "netorare", code: NTR_ICON, color: "#e5484d" },
      // white icon: needs a colored chip
      ...extra
    ];
  }
  function defaultHidden() {
    return [{ name: "yaoi", code: "" }];
  }
  function siteHidden(site2) {
    return site2.hiddenTags || defaultHidden();
  }
  function shownAs(e) {
    return e.code || e.name;
  }
  var COLOR = /^#[0-9a-f]{6}$/i;
  function isImageCode(code) {
    return /^(https?:\/\/\S+|data:image\/[a-z+.-]+[;,]\S*)$/i.test(code || "");
  }
  function cleanEntry(e) {
    const name = normName(e?.name || "");
    if (!name) return null;
    let code = String(e.code ?? "").trim();
    if (!isImageCode(code)) code = [...code].slice(0, MAX_CODE).join("");
    const color = COLOR.test(e.color || "") ? e.color.toLowerCase() : "";
    const out = { name, code, color, enabled: e.enabled !== false };
    const names = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[,\n]/)).map(normName).filter((n) => n && n !== name))];
    const match = names(e.match);
    const unless = names(e.unless);
    if (match.length) out.match = match;
    if (unless.length) out.unless = unless;
    return out;
  }
  function cleanList(list) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const e of Array.isArray(list) ? list : []) {
      const c = cleanEntry(e);
      if (c && !seen.has(c.name)) {
        seen.add(c.name);
        out.push(c);
      }
    }
    return out;
  }
  function activeList(list) {
    return cleanList(list).filter((e) => e.enabled);
  }
  function textOn(color) {
    if (!COLOR.test(color || "")) return "";
    const n = parseInt(color.slice(1), 16);
    const lum = (0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.6 ? "#000" : "#fff";
  }
  function exportList(site2, list, kind = "highlight-tags") {
    return JSON.stringify({ hqolb: kind, site: site2, tags: cleanList(list) }, null, 2);
  }
  function importList(text) {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : data?.tags;
    if (!Array.isArray(list)) throw new Error("no tag list in the file");
    return cleanList(list);
  }

  // src/sites/danbooru.js
  var TAG_FIELDS = [
    ["artist", "tag_string_artist"],
    ["copyright", "tag_string_copyright"],
    ["character", "tag_string_character"],
    ["general", "tag_string_general"],
    ["meta", "tag_string_meta"]
  ];
  var PAGE_CAP = 1e3;
  function parsePost(p) {
    const tags = [];
    for (const [ns, field] of TAG_FIELDS) {
      for (const name of String(p[field] || "").split(" ")) if (name) tags.push(makeTag(ns, name));
    }
    const meta = new Set(String(p.tag_string_meta || "").split(" "));
    const ext = p.file_ext || p.media_asset?.file_ext || null;
    const media = mediaOf(ext, { animated: meta.has("animated") });
    const variants = (p.media_asset?.variants || []).filter((v) => /^\d+x\d+$/.test(v.type) && v.url);
    const thumbV = variants.find((v) => v.type === "360x360") || variants[0];
    return {
      id: String(p.id),
      url: `/posts/${p.id}`,
      title: "",
      thumb: thumbV?.url || p.preview_file_url || null,
      srcset: variants.length > 1 ? variants.map((v) => `${v.url} ${v.width}w`).join(", ") : null,
      w: p.image_width || null,
      h: p.image_height || null,
      width: p.image_width || null,
      height: p.image_height || null,
      ext,
      media,
      duration: p.media_asset?.duration ?? null,
      sound: media === "video" ? meta.has("sound") || null : null,
      rating: normRating(p.rating),
      score: p.score ?? null,
      favorites: p.fav_count ?? null,
      fileSize: p.file_size || null,
      file: p.file_url || null,
      sample: p.large_file_url || null,
      source: p.source || null,
      date: p.created_at || null,
      tags,
      fav: null,
      status: "ok"
    };
  }
  function parsePosts(json) {
    return (Array.isArray(json) ? json : []).filter((p) => p && p.id != null).map(parsePost);
  }
  var TYPE_NUM = { 0: "general", 1: "artist", 3: "copyright", 4: "character", 5: "meta" };
  function parsePostPage(doc) {
    const box = doc.querySelector(".image-container[data-id], section[data-id]");
    const tags = [];
    for (const li of doc.querySelectorAll("li[data-tag-name]")) {
      const ns = TYPE_NUM[(li.className.match(/tag-type-(\d)/) || [])[1]];
      if (ns) tags.push(makeTag(ns, li.getAttribute("data-tag-name")));
    }
    const file = box?.getAttribute("data-file-url") || null;
    const ext = extOf(file);
    const meta = new Set(tags.filter((t) => t.ns === "meta").map((t) => t.name));
    const media = mediaOf(ext, { animated: meta.has("animated") });
    const num = (a) => box?.getAttribute(a) != null ? Number(box.getAttribute(a)) : null;
    return {
      tags,
      file,
      ext,
      media,
      width: num("data-width"),
      height: num("data-height"),
      w: num("data-width"),
      h: num("data-height"),
      rating: normRating(box?.getAttribute("data-rating")),
      score: num("data-score"),
      sound: media === "video" ? meta.has("sound") || null : null,
      status: "ok"
    };
  }
  function lastPageOf(doc) {
    const n = maxPageFromLinks(doc, ".paginator a", /[?&]page=(\d+)/);
    return n ? Math.min(n, PAGE_CAP) : null;
  }
  function perPage(loc, doc) {
    const q = parseInt(new URLSearchParams(loc.search).get("limit"), 10);
    if (q > 0) return Math.min(q, 200);
    const p = parseInt(doc?.body?.getAttribute("data-current-user-per-page"), 10);
    return p > 0 ? Math.min(p, 200) : 20;
  }
  function canCursor(loc) {
    const tags = new URLSearchParams(loc.search).get("tags") || "";
    return !/(^|\s)(order|ordfav|ordpool|random):/i.test(tags);
  }
  function apiUrl(loc, n, limit, before = null) {
    const sp = new URLSearchParams(loc.search);
    const out = new URLSearchParams();
    if (sp.get("tags")) out.set("tags", sp.get("tags"));
    out.set("page", before ? `b${before}` : String(n));
    out.set("limit", String(limit));
    return `/posts.json?${out}`;
  }
  var danbooru_default = {
    id: "danbooru",
    name: "Danbooru",
    meta: {
      matches: ["https://danbooru.donmai.us/*"],
      connect: ["danbooru.donmai.us", "cdn.donmai.us"]
    },
    match: (loc) => loc.host === "danbooru.donmai.us",
    queue: { concurrency: 2, delay: 300 },
    capabilities: { favorites: false, language: false, pageCount: false, pagination: true },
    highlightTags: defaultHighlights(),
    isChallenge(text) {
      return text.length < 3e4 && /<title>Just a moment|cf-chl-/i.test(text);
    },
    route(loc) {
      const path = loc.pathname.replace(/\/+$/, "") || "/";
      let m;
      if (m = path.match(/^\/posts\/(\d+)$/)) return { type: "post", galleryId: m[1], areas: [] };
      if (path === "/" || path === "/posts") {
        const raw = new URLSearchParams(loc.search).get("page") || "1";
        if (!/^\d+$/.test(raw)) return { type: "other", areas: [] };
        return {
          type: "list",
          areas: [{ key: "main", kind: "grid", container: "#posts", hide: [".paginator"], paginate: true, page: parseInt(raw, 10) || 1 }]
        };
      }
      return { type: "other", areas: [] };
    },
    async loadArea(ctx, route, area, n) {
      const live = ctx.liveDocument;
      const limit = area.limit || (area.limit = perPage(ctx.location, live));
      if (n === area.page && live) area.last = lastPageOf(live);
      const before = n > area.page && area.oldest && canCursor(ctx.location) ? area.oldest : null;
      const json = await ctx.queue.add(() => request(apiUrl(ctx.location, n, limit, before), { type: "json" }), { priority: 90 });
      const items = parsePosts(json);
      if (canCursor(ctx.location)) for (const it of items) area.oldest = Math.min(area.oldest || Infinity, Number(it.id));
      const last = items.length < limit ? n : before ? Math.max(area.last || 0, n + 1) : Math.min(Math.max(area.last || 0, n + 1), PAGE_CAP);
      return { items, page: { current: n, last } };
    },
    needsInfo: () => false,
    async fetchInfo(ctx, item, priority = 20) {
      const json = await ctx.queue.add(() => request(`/posts/${item.id}.json`, { type: "json" }), { priority, key: `g:${item.id}` });
      return parsePost(json);
    },
    pageHref(loc, n) {
      return withParam(loc, "page", n);
    },
    postHref: (id) => `/posts/${id}`,
    parseGalleryPage: (doc) => parsePostPage(doc),
    searchHref: (name) => `/posts?tags=${encodeURIComponent(name.replace(/ /g, "_"))}`
  };

  // src/core/settings.js
  var KEY = "settings";
  var SETTINGS_VERSION = 1;
  var DEFAULTS = {
    version: SETTINGS_VERSION,
    enabled: true,
    // use the HQoL Booru view (false = site's own view)
    mode: "all",
    // all (highlight ticked tags) | only (only posts with them)
    hideMode: "blur",
    // posts with a hidden tag: blur | remove
    cardSize: "auto",
    // auto (small on narrow screens, else medium) | s | m | l
    theme: "auto",
    // auto | dark | light
    showTitle: true,
    // caption lines (copyright, character, artist)
    hoverPreview: true,
    hoverDelay: 350,
    infiniteScroll: false,
    panelOpen: false,
    authorPanelOpen: false,
    shortcuts: true,
    keys: {
      all: "h",
      only: "o",
      hideMode: "x",
      // blur / remove hidden galleries
      panel: "t",
      authors: "a",
      load: "l",
      prev: "ArrowLeft",
      next: "ArrowRight",
      view: "v",
      settings: "s",
      lbFit: "f",
      // lightbox: change fit
      lbInfo: "i",
      // lightbox: tags and details
      lbPost: "p",
      // lightbox: open the post page
      back: "b"
      // post page: back to the list
    },
    lightbox: true,
    // click a card: view the post over the list (off: open the post page)
    lightboxFit: "contain",
    // contain (whole post on screen) | width | original
    lightboxPreload: 2,
    // posts loaded ahead in the lightbox
    lightboxInfo: true,
    // tags and details beside the post
    videoVolume: 100,
    // 0-100, lightbox and post page
    videoAutoplay: true,
    videoLoop: true,
    postFit: true,
    // post page: fit the image or video in the window
    postScroll: true,
    // post page: scroll to the image or video
    seenHours: 15,
    // a post page opened again after this many hours counts as seen again
    showSeen: true,
    // eye chip with the count on posts you opened
    sort: "default",
    // default | highlight-first | fav-first | score-desc | res-desc | newest | duration-desc
    galleryDays: 30,
    // forget post info not seen for this many days
    galleryMax: 5e4,
    // per site; least recently seen go first
    queueDelay: 0,
    // extra ms between requests (added to the site default)
    debug: false,
    sites: {}
  };
  var SITE_DEFAULTS = {
    highlightTags: null,
    // null = use the adapter's defaults; else [{name, code}]
    hiddenTags: null,
    // null = the adapter's hiddenTags, else defaultHidden(); same entries as highlightTags
    highlightAuthors: null,
    // authors (artist / group / circle names) to highlight; no defaults
    hiddenAuthors: null,
    // authors to hide; no defaults
    marked: null,
    // ticked keys (tag names, tagKeys, authorKeys); null = the highlight lists
    hidden: null,
    // hidden keys, the same way; null = the hide lists
    seenHidden: null,
    // hide list keys when `hidden` was saved: newer ones start hidden
    seenHighlights: null,
    // highlight list keys when `marked` was saved: newer ones start ticked
    languages: [],
    // [] = all
    ratings: [],
    // ratings shown (g s q e); [] = all
    media: [],
    // media types shown (image animated video); [] = all
    captionRules: {},
    // per namespace (copyright, character, artist): rule text, see core/caption.js parseRules
    apiUser: "",
    // Gelbooru-style DAPI user_id (boards that need a key)
    apiKey: ""
    // and api_key
  };
  function merge(base, over) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over || {})) {
      if (v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object") out[k] = merge(base[k], v);
      else if (v !== void 0) out[k] = v;
    }
    return out;
  }
  function fromStored(stored) {
    const data = merge(DEFAULTS, stored || {});
    for (const k of Object.keys(data)) if (!(k in DEFAULTS)) delete data[k];
    for (const k of Object.keys(data.keys)) if (!(k in DEFAULTS.keys)) delete data.keys[k];
    if (data.mode !== "only") data.mode = "all";
    if (data.hideMode !== "remove") data.hideMode = "blur";
    data.version = SETTINGS_VERSION;
    return data;
  }
  var NARROW_PX = 700;
  function cardSizeNow(value, width = globalThis.innerWidth || 1024) {
    if (value === "auto") return width < NARROW_PX ? "s" : "m";
    return value || "m";
  }
  var Settings = class extends Emitter {
    constructor() {
      super();
      this.data = this._load();
      gmListen(KEY, (value, remote) => {
        if (!remote) return;
        const before = this.data;
        this.data = fromStored(value);
        for (const k of Object.keys(this.data)) {
          if (JSON.stringify(before[k]) !== JSON.stringify(this.data[k])) this.emit("change", { key: k, value: this.data[k], remote: true });
        }
      });
    }
    _load() {
      return fromStored(gmGet(KEY, {}));
    }
    get(k) {
      return this.data[k];
    }
    // Writes re-read the stored settings first, so a tab never saves a stale copy
    // over changes made in another tab.
    set(k, v) {
      this.data = this._load();
      this.data[k] = v;
      this.save();
      this.emit("change", { key: k, value: v });
    }
    site(id) {
      return merge(SITE_DEFAULTS, this.data.sites[id]);
    }
    setSite(id, k, v) {
      this.data = this._load();
      this.data.sites[id] = { ...this.data.sites[id], [k]: v };
      this.save();
      this.emit("change", { key: `sites.${id}.${k}`, value: v });
    }
    save() {
      gmSet(KEY, this.data);
    }
    reset() {
      this.data = merge(DEFAULTS, {});
      this.save();
      this.emit("change", { key: "*" });
    }
    export() {
      return JSON.stringify(this.data, null, 2);
    }
    import(json) {
      const parsed = JSON.parse(json);
      this.data = fromStored(parsed);
      this.save();
      this.emit("change", { key: "*" });
    }
  };
  var settings = new Settings();

  // src/core/tagdb.js
  var DB_NAME = "hqolb-tags";
  var STORE = "tags";
  var UNKNOWN_TTL = 30 * 24 * 3600 * 1e3;
  var LEGACY_KEY = "tags";
  var LEGACY_TTL = 30 * 24 * 3600 * 1e3;
  var req = (r) => new Promise((resolve, reject) => {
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
  var isUnknown = (id, v) => v?.[1] === `#${id}`;
  var TagDB = class {
    /** cache: the site's Cache (old dictionary, and the fallback). */
    constructor(site2, { idb = globalThis.indexedDB, cache = null, now = Date.now } = {}) {
      this.site = site2;
      this.idb = idb;
      this.cache = cache;
      this.now = now;
      this.dict = null;
      this.db = null;
      this._loading = null;
    }
    /** The dictionary as a plain object (the same object every time). */
    load() {
      return this._loading || (this._loading = this._load());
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
  };

  // src/sites/gelbase.js
  var PER_PAGE = 42;
  var CLASS_TYPES = { general: "general", artist: "artist", copyright: "copyright", character: "character", metadata: "meta", meta: "meta", deprecated: "general" };
  var htmlDecode = (s) => String(s || "").replace(/&#0*39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  function parseThumbTitle(title) {
    const names = [];
    let score = null;
    let rating = null;
    for (const w of htmlDecode(title).trim().split(/\s+/)) {
      if (!w) continue;
      let m;
      if (m = w.match(/^score:(-?\d+)$/)) score = parseInt(m[1], 10);
      else if (m = w.match(/^rating:(\w+)$/)) rating = normRating(m[1]);
      else names.push(w);
    }
    return { names, score, rating };
  }
  function typeTags(names, types = {}) {
    return names.map((n) => {
      const t = types[normName(n)];
      return makeTag(t?.[0] || "tag", n);
    });
  }
  var allTyped = (it) => !!it.tags && it.tags.every((t) => t.ns !== "tag");
  function parseListHtml(doc, { base, perPage: perPage2 = PER_PAGE, types } = {}) {
    const items = [];
    for (const img of doc.querySelectorAll(".thumb img, .thumbnail-preview img")) {
      const a = img.closest("a");
      const id = (a?.id || "").replace(/^p/, "") || a?.getAttribute("href")?.match(/[?&]id=(\d+)/)?.[1];
      if (!id || !/^\d+$/.test(id)) continue;
      const { names, score, rating } = parseThumbTitle(img.getAttribute("title") || img.getAttribute("alt") || "");
      const cls = img.getAttribute("class") || "";
      const video = /\bwebm/.test(cls) || names.includes("video");
      items.push({
        id,
        url: `/index.php?page=post&s=view&id=${id}`,
        title: "",
        thumb: absUrl(img.getAttribute("src") || img.getAttribute("data-original"), base),
        w: null,
        h: null,
        width: null,
        height: null,
        ext: null,
        media: video ? "video" : names.includes("animated") || names.includes("animated_gif") ? "animated" : null,
        duration: null,
        sound: soundOf(names, video),
        rating,
        score,
        tags: names.length ? typeTags(names, types) : null,
        fav: null,
        status: "idle"
      });
    }
    return { items, last: lastPage(doc, perPage2) };
  }
  function soundOf(names, video) {
    if (!video) return null;
    if (names.includes("sound") || names.includes("has_audio")) return true;
    if (names.includes("no_sound")) return false;
    return null;
  }
  function lastPage(doc, perPage2 = PER_PAGE) {
    let max = null;
    for (const a of doc.querySelectorAll("#paginator a[href], .pagination a[href]")) {
      const m = (a.getAttribute("href") || "").match(/[?&]pid=(\d+)/);
      if (m) max = Math.max(max || 0, Math.floor(parseInt(m[1], 10) / perPage2) + 1);
    }
    return max;
  }
  function sidebarTypes(doc) {
    const out = [];
    for (const li of doc.querySelectorAll('li[class*="tag-type-"]')) {
      const type = CLASS_TYPES[(li.className.match(/tag-type-(\w+)/) || [])[1]];
      const a = [...li.querySelectorAll("a[href]")].find((x) => /[?&]tags=/.test(x.getAttribute("href")));
      if (!type || !a) continue;
      const raw = new URLSearchParams(htmlDecode(a.getAttribute("href")).split("?")[1] || "").get("tags");
      if (!raw) continue;
      const name = normName(raw);
      out.push([name, [type, name]]);
    }
    return out;
  }
  function parsePostPage2(doc, { base } = {}) {
    const types = sidebarTypes(doc);
    const out = { tags: types.map(([, [ns, name]]) => makeTag(ns, name)), status: "ok" };
    for (const li of doc.querySelectorAll("#stats li, #tag-list li, .sidebar li, li")) {
      const t = li.textContent.replace(/\s+/g, " ").trim();
      let m;
      if (out.width == null && (m = t.match(/^Size: (\d+)\s*x\s*(\d+)/))) {
        out.width = out.w = parseInt(m[1], 10);
        out.height = out.h = parseInt(m[2], 10);
      } else if (out.rating == null && (m = t.match(/^Rating: (\w+)/))) out.rating = normRating(m[1]);
      else if (out.score == null && (m = t.match(/^Score: (-?\d+)/))) out.score = parseInt(m[1], 10);
      else if (out.date == null && (m = t.match(/Posted: (\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)?)/))) {
        out.date = m[1].replace(" ", "T");
        const up = li.querySelector('a[href*="s=profile"]')?.textContent.trim();
        if (up) out.uploader = up;
      } else if (out.source == null && /^Source:/.test(t)) {
        out.source = li.querySelector("a[href]")?.getAttribute("href") || t.replace(/^Source:\s*/, "") || null;
      }
    }
    const video = doc.querySelector("video source[src], video[src]");
    const orig = [...doc.querySelectorAll("a[href]")].find((a) => /^\s*Original image\s*$/i.test(a.textContent));
    const img = doc.querySelector("#image");
    const file = video?.getAttribute("src") || orig?.getAttribute("href") || img?.getAttribute("src") || null;
    if (file) {
      out.file = absUrl(file.replace(/([^:])\/\/+/g, "$1/"), base);
      out.ext = extOf(out.file);
    }
    if (img?.getAttribute("width") && out.width == null) {
      out.width = out.w = intFrom(img.getAttribute("width"));
      out.height = out.h = intFrom(img.getAttribute("height"));
    }
    const names = out.tags.map((t) => t.name);
    out.media = video ? "video" : mediaOf(out.ext, { animated: names.includes("animated") });
    out.sound = soundOf(names.map((n) => n.replace(/ /g, "_")), out.media === "video");
    return { info: out, types };
  }
  function parseDapiPost(p, { types } = {}) {
    const names = String(p.tags || "").trim().split(/\s+/).filter(Boolean).map(htmlDecode);
    const file = p.file_url || null;
    const ext = extOf(file) || extOf(p.image);
    const media = mediaOf(ext, { animated: names.includes("animated") });
    return {
      id: String(p.id),
      url: `/index.php?page=post&s=view&id=${p.id}`,
      title: "",
      thumb: p.preview_url || null,
      w: Number(p.width) || null,
      h: Number(p.height) || null,
      width: Number(p.width) || null,
      height: Number(p.height) || null,
      ext,
      media,
      duration: null,
      sound: soundOf(names, media === "video"),
      rating: normRating(p.rating),
      score: p.score != null && p.score !== "" ? Number(p.score) : null,
      file,
      sample: p.sample_url || null,
      source: p.source || null,
      date: p.created_at ? new Date(p.created_at).toISOString?.() || null : null,
      uploader: p.owner || null,
      tags: typeTags(names, types),
      fav: null,
      status: "ok"
    };
  }
  function dapiPosts(json) {
    if (Array.isArray(json)) return json;
    if (json && Array.isArray(json.post)) return json.post;
    if (json && json.post && typeof json.post === "object") return [json.post];
    if (json && json["@attributes"]) return [];
    if (typeof json === "string" && json) {
      const e = new Error(json);
      e.kind = "auth";
      throw e;
    }
    return [];
  }
  var pidOf = (n, perPage2 = PER_PAGE) => (n - 1) * perPage2;
  var pageOfPid = (pid, perPage2 = PER_PAGE) => Math.floor((parseInt(pid, 10) || 0) / perPage2) + 1;
  function gelbooruSite(cfg) {
    const keyOf = () => {
      const s = settings.site(cfg.id);
      return s.apiKey && s.apiUser ? { api_key: s.apiKey, user_id: s.apiUser } : null;
    };
    const useDapi = () => cfg.dapi === "open" || !!keyOf();
    const tagDb = (ctx) => ctx.tagTypes || (ctx.tagTypes = new TagDB(cfg.id, { cache: ctx.cache }));
    function listParams(loc) {
      const sp = new URLSearchParams(loc.search);
      return { tags: sp.get("tags") || "", favUser: sp.get("page") === "favorites" ? sp.get("id") : null };
    }
    function htmlUrl(loc, n) {
      const sp = new URLSearchParams(loc.search);
      sp.set("pid", String(pidOf(n)));
      return `${loc.pathname}?${sp}`;
    }
    function dapiUrl(tags, n) {
      const sp = new URLSearchParams({ page: "dapi", s: "post", q: "index", json: "1", limit: String(PER_PAGE), pid: String(n - 1) });
      if (tags && tags !== "all") sp.set("tags", tags);
      const key = keyOf();
      if (key) for (const [k, v] of Object.entries(key)) sp.set(k, v);
      return `/index.php?${sp}`;
    }
    async function addTypes(ctx, entries) {
      if (entries.length) await tagDb(ctx).put(entries);
    }
    return {
      id: cfg.id,
      name: cfg.name,
      meta: { matches: cfg.hosts.map((h2) => `https://${h2}/*`), connect: cfg.connect },
      match: (loc) => cfg.hosts.includes(loc.host),
      queue: cfg.queue || { concurrency: 2, delay: 400 },
      capabilities: { favorites: false, language: false, pageCount: false, pagination: true, apiKey: cfg.dapi === "key" },
      apiKeyHelp: cfg.apiKeyHelp,
      highlightTags: defaultHighlights(),
      isChallenge(text) {
        return text.length < 3e4 && /<title>Just a moment|cf-chl-/i.test(text);
      },
      route(loc) {
        if (loc.pathname !== "/index.php" && loc.pathname !== "/") return { type: "other", areas: [] };
        const sp = new URLSearchParams(loc.search);
        const page = sp.get("page");
        const s = sp.get("s");
        if (page === "post" && s === "view" && /^\d+$/.test(sp.get("id") || "")) return { type: "post", galleryId: sp.get("id"), areas: [] };
        const list = page === "post" && s === "list" || page === "favorites" && s === "view" && sp.get("id");
        if (!list) return { type: "other", areas: [] };
        return {
          type: page === "favorites" ? "favorites" : "list",
          areas: [
            {
              key: "main",
              kind: "grid",
              container: (d) => d.querySelector(".image-list, .thumbnail-container") || d.querySelector(".thumb, .thumbnail-preview")?.parentElement,
              hide: ["#paginator", ".pagination"],
              paginate: true,
              page: pageOfPid(sp.get("pid"))
            }
          ]
        };
      },
      async loadArea(ctx, route, area, n) {
        const types = await tagDb(ctx).load();
        const { tags, favUser } = listParams(ctx.location);
        const live = n === area.page ? ctx.liveDocument : null;
        if (live) await addTypes(ctx, sidebarTypes(live));
        if (useDapi() && !favUser) {
          if (live) area.last = lastPage(live);
          const json = await ctx.queue.add(() => request(dapiUrl(tags, n), { type: "json" }), { priority: 90 });
          const items2 = dapiPosts(json).map((p) => parseDapiPost(p, { types }));
          const last2 = items2.length < PER_PAGE ? n : Math.max(area.last || 0, n + 1);
          return { items: items2, page: { current: n, last: last2 } };
        }
        const doc = live || await ctx.queue.add(() => request(htmlUrl(ctx.location, n), { type: "doc" }), { priority: 90 });
        if (!live) await addTypes(ctx, sidebarTypes(doc));
        const { items, last } = parseListHtml(doc, { base: location.href, types });
        return { items, page: { current: n, last: last || n } };
      },
      /** Missing file info (HTML lists) or tags of unknown type (for the captions). */
      needsInfo: (it) => it.tags == null || it.width == null || !allTyped(it),
      async fetchInfo(ctx, item, priority = 20) {
        const doc = await ctx.queue.add(() => request(item.url, { type: "doc" }), { priority, key: `g:${item.id}` });
        const { info, types } = parsePostPage2(doc, { base: location.href });
        await addTypes(ctx, types);
        return info;
      },
      /** Cache what the open post page shows. */
      parseGalleryPage(doc) {
        return parsePostPage2(doc, { base: location.href }).info;
      },
      onPage(ctx, route) {
        if (route.type === "post" && ctx.liveDocument) addTypes(ctx, sidebarTypes(ctx.liveDocument)).catch(() => {
        });
      },
      pageHref(loc, n) {
        return htmlUrl(loc, n);
      },
      postHref: (id) => `/index.php?page=post&s=view&id=${id}`,
      searchHref: (name) => `/index.php?page=post&s=list&tags=${encodeURIComponent(name.replace(/ /g, "_"))}`
    };
  }

  // src/sites/gelbooru.js
  var gelbooru_default = gelbooruSite({
    id: "gelbooru",
    name: "Gelbooru",
    hosts: ["gelbooru.com"],
    connect: ["gelbooru.com", "img2.gelbooru.com", "img3.gelbooru.com", "img4.gelbooru.com", "video-cdn1.gelbooru.com", "video-cdn2.gelbooru.com", "video-cdn3.gelbooru.com", "video-cdn4.gelbooru.com"],
    dapi: "key",
    apiKeyHelp: "https://gelbooru.com/index.php?page=account&s=options"
  });

  // src/sites/rule34.js
  var rule34_default = gelbooruSite({
    id: "rule34",
    name: "Rule 34",
    hosts: ["rule34.xxx"],
    connect: ["rule34.xxx", "api.rule34.xxx", "wimg.rule34.xxx"],
    dapi: "key",
    apiKeyHelp: "https://rule34.xxx/index.php?page=account&s=options"
  });

  // src/sites/xbooru.js
  var xbooru_default = gelbooruSite({
    id: "xbooru",
    name: "Xbooru",
    hosts: ["xbooru.com"],
    connect: ["xbooru.com", "img.xbooru.com"],
    dapi: "open"
  });

  // src/sites/index.js
  var sites = [danbooru_default, gelbooru_default, rule34_default, xbooru_default];
  function findSite(loc) {
    return sites.find((s) => s.match(loc)) || null;
  }

  // src/core/hooks.js
  var listeners = /* @__PURE__ */ new Set();
  var installed = false;
  function onSiteResponse(test, cb) {
    const entry = { test, cb };
    listeners.add(entry);
    return () => listeners.delete(entry);
  }
  function matching(url, method) {
    const out = [];
    for (const l of listeners) {
      try {
        if (typeof l.test === "function" ? l.test(url, method) : l.test.test(url)) out.push(l);
      } catch (e) {
        log.error("hook test", e);
      }
    }
    return out;
  }
  function dispatch(hits, info) {
    for (const { cb } of hits) {
      try {
        cb(info);
      } catch (e) {
        log.error("hook listener", e);
      }
    }
  }
  function installHooks() {
    if (installed) return;
    installed = true;
    const w = pageWindow;
    try {
      const origFetch = w.fetch;
      w.fetch = function(input, init) {
        const p = origFetch.apply(this, arguments);
        try {
          const url = typeof input === "string" ? input : input?.url || String(input);
          const method = (init?.method || input?.method || "GET").toUpperCase();
          p.then((res) => {
            const abs = new URL(url, location.href).href;
            log.debug("site request", method, abs, res.status);
            const hits = matching(abs, method);
            if (!hits.length) return;
            res.clone().text().then((text) => dispatch(hits, { url: abs, method, status: res.status, text })).catch(() => {
            });
          }).catch(() => {
          });
        } catch {
        }
        return p;
      };
    } catch (e) {
      log.warn("fetch hook failed", e);
    }
    try {
      const X = w.XMLHttpRequest.prototype;
      const origOpen = X.open;
      X.open = function(method, url) {
        try {
          this.addEventListener("load", () => {
            const abs = new URL(url, location.href).href;
            const m = String(method).toUpperCase();
            log.debug("site request", m, abs, this.status);
            const hits = matching(abs, m);
            if (!hits.length) return;
            let text = "";
            try {
              text = this.responseType === "" || this.responseType === "text" ? this.responseText : "";
            } catch {
            }
            dispatch(hits, { url: abs, method: m, status: this.status, text });
          });
        } catch {
        }
        return origOpen.apply(this, arguments);
      };
    } catch (e) {
      log.warn("xhr hook failed", e);
    }
  }

  // src/core/pace.js
  var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
  var SharedPace = class {
    constructor(name, { storage = globalThis.localStorage, locks = globalThis.navigator?.locks } = {}) {
      this.key = `hqolb:${name}:pace`;
      this.storage = storage;
      this.locks = locks;
    }
    _get(k) {
      try {
        return Number(this.storage?.getItem(`${this.key}:${k}`)) || 0;
      } catch {
        return 0;
      }
    }
    _set(k, v) {
      try {
        this.storage?.setItem(`${this.key}:${k}`, String(v));
      } catch {
      }
    }
    /** Wait until `delay` ms have passed since the last start in any tab, then take the slot. */
    claim(delay) {
      const take = async () => {
        const wait = this._get("next") - Date.now();
        if (wait > 0) await sleep2(Math.min(wait, delay));
        this._set("next", Date.now() + delay);
      };
      return this.locks ? this.locks.request(this.key, take) : take();
    }
    /** The time the bucket's pause ends, or 0 if it isn't paused. */
    pauseOf(bucket) {
      const until = this._get(`pause:${bucket}`);
      return until > Date.now() ? until : 0;
    }
    pause(bucket, until) {
      if (until > this._get(`pause:${bucket}`)) this._set(`pause:${bucket}`, until);
    }
  };

  // src/core/storage.js
  var CACHE_VERSION = 2;
  var VERSION_KEY = "hqolb:cache-version";
  var Cache = class {
    constructor(site2) {
      this.prefix = `hqolb:${site2}:`;
      try {
        if (localStorage.getItem(VERSION_KEY) !== String(CACHE_VERSION)) {
          this.clearAll();
          localStorage.setItem(VERSION_KEY, String(CACHE_VERSION));
        }
      } catch {
      }
    }
    get(key) {
      try {
        const raw = localStorage.getItem(this.prefix + key);
        if (raw == null) return void 0;
        const { v, e } = JSON.parse(raw);
        if (e && e < Date.now()) {
          localStorage.removeItem(this.prefix + key);
          return void 0;
        }
        return v;
      } catch {
        return void 0;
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
        }
      }
    }
    delete(key) {
      try {
        localStorage.removeItem(this.prefix + key);
      } catch {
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
      }
    }
  };

  // src/core/gallerydb.js
  var DB_NAME2 = "hqolb";
  var DB_VERSION = 1;
  var STORE2 = "galleries";
  var DAY = 24 * 3600 * 1e3;
  var REFRESH_AFTER = 90 * DAY;
  var GONE_TTL = DAY;
  var TOUCH_EVERY = 12 * 3600 * 1e3;
  var PRUNE_EVERY = DAY;
  var req2 = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  function openDb2(idb) {
    return new Promise((resolve, reject) => {
      const r = idb.open(DB_NAME2, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(STORE2)) {
          const s = db.createObjectStore(STORE2, { keyPath: "k" });
          s.createIndex("site_seen", ["site", "seen"]);
        }
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error("IndexedDB blocked"));
    });
  }
  var IdbBackend = class {
    constructor(idb) {
      this.ready = openDb2(idb);
    }
    async getMany(keys) {
      const db = await this.ready;
      const st = db.transaction(STORE2).objectStore(STORE2);
      return Promise.all(keys.map((k) => req2(st.get(k))));
    }
    async putMany(recs) {
      const db = await this.ready;
      const tx = db.transaction(STORE2, "readwrite");
      const st = tx.objectStore(STORE2);
      for (const r of recs) st.put(r);
      await new Promise((res, rej) => {
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error);
      });
    }
    /** Delete this site's records not seen since `cutoff`, then the least recently seen beyond `max`. */
    async prune(site2, cutoff, max) {
      const db = await this.ready;
      const tx = db.transaction(STORE2, "readwrite");
      const idx = tx.objectStore(STORE2).index("site_seen");
      let removed = 0;
      await new Promise((res, rej) => {
        const c = idx.openCursor(IDBKeyRange.bound([site2, 0], [site2, cutoff]));
        c.onsuccess = () => {
          const cur = c.result;
          if (!cur) return res();
          cur.delete();
          removed++;
          cur.continue();
        };
        c.onerror = () => rej(c.error);
      });
      const range = IDBKeyRange.bound([site2, -Infinity], [site2, Infinity]);
      const count = await req2(idx.count(range));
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
    async stats(site2) {
      const db = await this.ready;
      const idx = db.transaction(STORE2).objectStore(STORE2).index("site_seen");
      let count = 0;
      let bytes = 0;
      await new Promise((res, rej) => {
        const c = idx.openCursor(IDBKeyRange.bound([site2, -Infinity], [site2, Infinity]));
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
    async clear(site2) {
      const db = await this.ready;
      const tx = db.transaction(STORE2, "readwrite");
      const idx = tx.objectStore(STORE2).index("site_seen");
      await new Promise((res, rej) => {
        const c = idx.openCursor(IDBKeyRange.bound([site2, -Infinity], [site2, Infinity]));
        c.onsuccess = () => {
          const cur = c.result;
          if (!cur) return res();
          cur.delete();
          cur.continue();
        };
        c.onerror = () => rej(c.error);
      });
    }
  };
  var LsBackend = class {
    constructor(site2) {
      this.prefix = `hqolb:${site2}:g:`;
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
          return JSON.parse(localStorage.getItem(this._key(k)) || "null") || void 0;
        } catch {
          return void 0;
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
          }
        }
      }
    }
    async prune(site2, cutoff, max) {
      const live = [];
      let removed = 0;
      for (const k of this._all()) {
        let seen = 0;
        try {
          seen = JSON.parse(localStorage.getItem(k)).seen || 0;
        } catch {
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
  };
  var MemBackend = class {
    async getMany(keys) {
      return keys.map(() => void 0);
    }
    async putMany() {
    }
    async prune() {
      return 0;
    }
    async stats() {
      return { count: 0, bytes: 0 };
    }
    async clear() {
    }
  };
  function pickBackend(site2, idb) {
    try {
      if (idb) return new IdbBackend(idb);
    } catch (e) {
      log.warn("IndexedDB unavailable", e);
    }
    try {
      localStorage.length;
      return new LsBackend(site2);
    } catch {
      return new MemBackend();
    }
  }
  var GalleryDB = class {
    /** @param site site id; @param opts.idb indexedDB factory (tests); opts.now clock (tests) */
    constructor(site2, { idb = globalThis.indexedDB, now = () => Date.now(), backend } = {}) {
      this.site = site2;
      this.now = now;
      this.mem = /* @__PURE__ */ new Map();
      this.dirty = /* @__PURE__ */ new Map();
      this.backend = backend || pickBackend(site2, idb);
      if (this.backend instanceof IdbBackend) {
        this.backend.ready.catch((e) => {
          log.warn("IndexedDB failed, using localStorage", e?.message || e);
          this.backend = pickBackend(site2, null);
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
      if (!r) return void 0;
      const now = this.now();
      if (r.gone) return now - r.fetched < GONE_TTL ? { gone: true } : void 0;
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
  };

  // src/core/seendb.js
  var DB_NAME3 = "hqolb-seen";
  var STORE3 = "seen";
  var MAX_PER_SITE = 5e4;
  var req3 = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  function openDb3(idb) {
    return new Promise((resolve, reject) => {
      const r = idb.open(DB_NAME3, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE3, { keyPath: "k" });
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
  var SeenDB = class extends Emitter {
    constructor(site2, { idb = globalThis.indexedDB, now = Date.now, max = MAX_PER_SITE, broadcast = typeof BroadcastChannel === "function" } = {}) {
      super();
      this.site = site2;
      this.idb = idb;
      this.now = now;
      this.max = max;
      this.map = /* @__PURE__ */ new Map();
      this.db = null;
      this._loading = null;
      this.channel = null;
      if (broadcast) {
        try {
          this.channel = new BroadcastChannel(`hqolb-seen:${site2}`);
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
      }
    }
    close() {
      this.channel?.close();
      this.channel = null;
    }
    /** Load this site's counts into memory (once). */
    load() {
      return this._loading || (this._loading = this._load());
    }
    async _load() {
      try {
        if (!this.idb) throw new Error("no IndexedDB");
        this.db = await openDb3(this.idb);
        const range = IDBKeyRange.bound(`${this.site}:`, `${this.site}:￿`);
        const recs = await req3(this.db.transaction(STORE3).objectStore(STORE3).getAll(range));
        recs.sort((a, b) => b.at - a.at);
        for (const r of recs.slice(0, this.max)) this.map.set(r.id, { n: r.n, at: r.at });
        const old = recs.slice(this.max);
        if (old.length) {
          const tx = this.db.transaction(STORE3, "readwrite");
          for (const r of old) tx.objectStore(STORE3).delete(r.k);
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
    async visit(id, gapMs = 15 * 3600 * 1e3) {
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
          const tx = this.db.transaction(STORE3, "readwrite");
          tx.objectStore(STORE3).put({ k: `${this.site}:${id}`, site: this.site, id: String(id), ...rec });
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
        const tx = this.db.transaction(STORE3, "readwrite");
        tx.objectStore(STORE3).delete(IDBKeyRange.bound(`${this.site}:`, `${this.site}:￿`));
        await done(tx);
      }
      this._post({ clear: true });
    }
  };

  // src/core/store.js
  function normMode(m) {
    return m === "only" ? "only" : "all";
  }
  function normHideMode(m) {
    return m === "remove" ? "remove" : "blur";
  }
  var FilterState = class extends Emitter {
    // marked: tags to highlight; hidden: tags whose galleries are blurred or
    // removed. Keys as tagKey() gives them, a bare name for plain tags. A key is
    // in one set at most.
    // Author lists (highlightAuthors, hiddenAuthors) tick with authorKey(name).
    constructor({ mode = "all", hideMode = "blur", marked = [], hidden = [], languages = [], ratings = [], media = [], highlightTags = [], hiddenTags = [], highlightAuthors = [], hiddenAuthors = [] } = {}) {
      super();
      this.mode = normMode(mode);
      this.hideMode = normHideMode(hideMode);
      this.hidden = new Set(hidden);
      this.marked = new Set([...marked].filter((k) => !this.hidden.has(k)));
      this.languages = new Set(languages);
      this.ratings = new Set(ratings);
      this.media = new Set(media);
      this.highlightTags = highlightTags;
      this.hiddenTags = hiddenTags;
      this.highlightAuthors = highlightAuthors;
      this.hiddenAuthors = hiddenAuthors;
      this.rev = 0;
      this._cls = /* @__PURE__ */ new WeakMap();
    }
    /** Every filter change goes through "change" (also code that edits the sets directly). */
    emit(event, data) {
      if (event === "change") this.rev++;
      return super.emit(event, data);
    }
    setMode(mode) {
      mode = normMode(mode);
      if (this.mode === mode) return;
      this.mode = mode;
      this.emit("change", { what: "mode" });
    }
    setHideMode(m) {
      m = normHideMode(m);
      if (this.hideMode === m) return;
      this.hideMode = m;
      this.emit("change", { what: "hideMode" });
    }
    toggleTag(key, on = !this.marked.has(key)) {
      this.setTags([key], on);
    }
    setTags(keys, on) {
      for (const k of keys) {
        if (on) {
          this.marked.add(k);
          this.hidden.delete(k);
        } else this.marked.delete(k);
      }
      this.emit("change", { what: "tags" });
    }
    toggleHidden(key, on = !this.hidden.has(key)) {
      this.setHidden([key], on);
    }
    setHidden(keys, on) {
      for (const k of keys) {
        if (on) {
          this.hidden.add(k);
          this.marked.delete(k);
        } else this.hidden.delete(k);
      }
      this.emit("change", { what: "tags" });
    }
    /** Show or stop showing a rating or media type ("ratings" | "media"). */
    toggleIn(field, value, on = !this[field].has(value)) {
      if (on) this[field].add(value);
      else this[field].delete(value);
      this.emit("change", { what: field });
    }
    toggleLanguage(code, on = !this.languages.has(code)) {
      if (on) this.languages.add(code);
      else this.languages.delete(code);
      this.emit("change", { what: "languages" });
    }
    setHighlightTags(list) {
      this.highlightTags = list;
      this.emit("change", { what: "highlights" });
    }
    setHiddenTags(list) {
      this.hiddenTags = list;
      this.emit("change", { what: "hidden" });
    }
    setHighlightAuthors(list) {
      this.highlightAuthors = list;
      this.emit("change", { what: "highlights" });
    }
    setHiddenAuthors(list) {
      this.hiddenAuthors = list;
      this.emit("change", { what: "hidden" });
    }
    /** Is this tag ticked? A bare name also matches plain namespaces (female:x, male:x, ...). */
    isMarked(t) {
      return this._in(this.marked, t);
    }
    _in(set, t) {
      return set.has(tagKey(t)) || PLAIN_NS.has(t.ns) && set.has(t.name) || AUTHOR_NS.has(t.ns) && set.has(authorKey(t.name));
    }
    /** Is this tag hidden? Same matching as isMarked. */
    isHidden(t) {
      return this._in(this.hidden, t);
    }
    /** How an item should look right now (cached until the filter or the item's tags/language change). */
    classify(item) {
      const hit = this._cls.get(item);
      if (hit && hit.rev === this.rev && hit.tags === item.tags && hit.language === item.language && hit.rating === item.rating && hit.media === item.media) return hit.result;
      const result = this._classify(item);
      this._cls.set(item, { rev: this.rev, tags: item.tags, language: item.language, rating: item.rating, media: item.media, result });
      return result;
    }
    _classify(item) {
      const tagHits = highlightsOf(item, this.highlightTags);
      const authorHits = authorsOf(item, this.highlightAuthors);
      const highlights = [...tagHits, ...authorHits];
      const hlKeys = new Set(tagHits.map((w) => w.name));
      const hlAuthors = new Set(authorHits.map((w) => w.name));
      const cancelled = cancelledOf(item, [...this.highlightTags, ...this.hiddenTags]);
      const live = (t) => !(PLAIN_NS.has(t.ns) && cancelled.has(t.name));
      const markedTags = (item.tags || []).filter((t) => live(t) && this.isMarked(t));
      const markedHighlights = [
        ...tagHits.filter((w) => this.marked.has(w.name)),
        ...authorHits.filter((w) => this.marked.has(authorKey(w.name)))
      ];
      const listed = (t) => PLAIN_NS.has(t.ns) && hlKeys.has(t.name) || AUTHOR_NS.has(t.ns) && hlAuthors.has(t.name);
      const markedOther = markedTags.filter((t) => !listed(t));
      const isMarked = markedTags.length > 0 || markedHighlights.length > 0;
      const known = item.tags != null;
      const langOk = (!this.languages.size || this.languages.has(item.language || "other")) && (!this.ratings.size || !item.rating || this.ratings.has(item.rating)) && (!this.media.size || !item.media || this.media.has(item.media));
      const hideByName = new Map(this.hiddenTags.map((e) => [e.name, e]));
      const hideAuthorByName = new Map(this.hiddenAuthors.map((e) => [e.name, e]));
      const entryFor = (t) => PLAIN_NS.has(t.ns) && hideByName.get(t.name) || AUTHOR_NS.has(t.ns) && this.hidden.has(authorKey(t.name)) && hideAuthorByName.get(t.name) || { name: t.name, code: "", color: "" };
      const hiddenGroups = highlightsOf(item, this.hiddenTags).filter((e) => this.hidden.has(e.name));
      const blocked = [
        ...new Map([
          ...(item.tags || []).filter((t) => live(t) && this.isHidden(t)).map((t) => entryFor(t)).map((e) => [e.name, e]),
          ...hiddenGroups.map((e) => [e.name, e])
        ]).values()
      ];
      let visible = langOk;
      if (known && this.mode === "only") visible = visible && isMarked;
      if (blocked.length && this.hideMode === "remove") visible = false;
      return {
        visible,
        known,
        highlighted: isMarked,
        highlights,
        // all highlight tags and authors present (shown as chips even if not ticked)
        markedHighlights,
        picked: markedOther.map((t) => t.name),
        // other ticked tags, shown by name
        blocked
        // hidden tags present: the card is blurred out (or removed, see hideMode)
      };
    }
    toJSON() {
      return { mode: this.mode, hideMode: this.hideMode, marked: [...this.marked], hidden: [...this.hidden], languages: [...this.languages], ratings: [...this.ratings], media: [...this.media] };
    }
  };
  var AreaStore = class extends Emitter {
    constructor() {
      super();
      this.items = /* @__PURE__ */ new Map();
      this.order = [];
      this.pageFirst = 1;
      this.pageLoaded = 1;
      this.pageMax = 1;
      this.rev = 0;
      this._counts = {};
    }
    emit(event, data) {
      if (event === "add" || event === "update") this.rev++;
      return super.emit(event, data);
    }
    _cached(name, fn) {
      const c = this._counts[name];
      if (c && c.rev === this.rev) return c.value;
      const value = fn();
      this._counts[name] = { rev: this.rev, value };
      return value;
    }
    /** Add items (dedupe by id). Returns the newly added items. */
    add(items) {
      const added = [];
      for (const it of items) {
        if (this.items.has(it.id)) continue;
        this.items.set(it.id, it);
        this.order.push(it.id);
        added.push(it);
      }
      if (added.length) this.emit("add", added);
      return added;
    }
    update(id, patch) {
      const it = this.items.get(id);
      if (!it) return;
      Object.assign(it, patch);
      this.emit("update", it);
    }
    list() {
      return this.order.map((id) => this.items.get(id));
    }
    /** Map tagKey -> { tag, count } over current items. */
    tagCounts() {
      return this._cached("tags", () => this._tagCounts());
    }
    _tagCounts() {
      const counts = /* @__PURE__ */ new Map();
      for (const it of this.items.values()) {
        for (const t of it.tags || []) {
          const k = tagKey(t);
          const c = counts.get(k);
          if (c) c.count++;
          else counts.set(k, { tag: t, key: k, count: 1 });
        }
      }
      return counts;
    }
    languageCounts() {
      return this._cached("languages", () => this._languageCounts());
    }
    /** Map value -> count of a field over current items (rating, media); unknown values left out. */
    fieldCounts(field) {
      return this._cached(`field:${field}`, () => {
        const counts = /* @__PURE__ */ new Map();
        for (const it of this.items.values()) if (it[field]) counts.set(it[field], (counts.get(it[field]) || 0) + 1);
        return counts;
      });
    }
    _languageCounts() {
      const counts = /* @__PURE__ */ new Map();
      for (const it of this.items.values()) {
        const l = it.language || "other";
        counts.set(l, (counts.get(l) || 0) + 1);
      }
      return counts;
    }
  };

  // src/core/viewstate.js
  var PREFIX = "hqolb=";
  var KEY2 = "hqolb:view:";
  var here = () => location.pathname + location.search;
  function parse(raw) {
    try {
      const v = JSON.parse(decodeURIComponent(raw));
      return v && typeof v === "object" ? v : null;
    } catch {
      return null;
    }
  }
  function stripHash() {
    const others = location.hash.slice(1).split("&").filter((p) => p && !p.startsWith(PREFIX));
    const url = here() + (others.length ? "#" + others.join("&") : "");
    if (url !== here() + location.hash) history.replaceState(history.state, "", url);
  }
  function load(path) {
    try {
      return parse(sessionStorage.getItem(KEY2 + path) || "null");
    } catch {
      return null;
    }
  }
  function save(path, state) {
    try {
      if (state) sessionStorage.setItem(KEY2 + path, JSON.stringify(state));
      else sessionStorage.removeItem(KEY2 + path);
    } catch {
    }
  }
  function readView({ back = false } = {}) {
    const part = location.hash.slice(1).split("&").find((p) => p.startsWith(PREFIX));
    if (part) {
      const state2 = parse(part.slice(PREFIX.length));
      if (state2) save(here(), state2);
      stripHash();
      if (state2) return state2;
    }
    const state = load(here());
    if (state?.p && !back) {
      delete state.p;
      save(here(), state);
    }
    return state;
  }
  function openedByHistory() {
    try {
      return performance.getEntriesByType("navigation")[0]?.type === "back_forward";
    } catch {
      return false;
    }
  }
  function writeView(state) {
    save(here(), state);
  }
  function linkWithView(state) {
    const url = location.origin + here();
    return state ? `${url}#${PREFIX}${encodeURIComponent(JSON.stringify(state))}` : url;
  }

  // src/view/styles.css
  var styles_default = `/* HQoL Booru view styles. Lives inside a shadow root, so nothing leaks either way. */

:host {
  all: initial;
  display: block;
  --bg: #16171b;
  --bg-2: #1f2127;
  --bg-3: #2a2d35;
  --fg: #e8e9ec;
  --fg-2: #a4a8b3;
  --fg-3: #6f7480;
  --line: #343843;
  --accent: #ec4f6b;
  --accent-2: #ff8aa0;
  --warn: #e5484d;
  --ok: #3fb950;
  --chip: rgba(0, 0, 0, 0.72);
  --scroll: #4a4f5c;
  --radius: 8px;
  --c-artist: #ff8a8b;
  --c-copyright: #c797ff;
  --c-character: #35c64a;
  /* native controls (scrollbars, color/number inputs) follow the theme */
  color-scheme: dark;
  --card-w: 200px;
  --gap: 12px;
  --font: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif;
  font-family: var(--font);
  font-size: 13px;
  line-height: 1.35;
  color: var(--fg);
  text-align: left;
  margin: 0 auto 16px;
  max-width: 100%;
}

:host([data-theme="light"]) {
  --bg: #f6f7f9;
  --bg-2: #ffffff;
  --bg-3: #eceef2;
  --fg: #1d2026;
  --fg-2: #4e5462;
  --fg-3: #858b98;
  --line: #d9dce3;
  --chip: rgba(20, 20, 24, 0.78);
  --scroll: #b9bec9;
  --c-artist: #c00004;
  --c-copyright: #a800aa;
  --c-character: #00ab2c;
  color-scheme: light;
}

@media (prefers-color-scheme: light) {
  :host([data-theme="auto"]) {
    --bg: #f6f7f9;
    --bg-2: #ffffff;
    --bg-3: #eceef2;
    --fg: #1d2026;
    --fg-2: #4e5462;
    --fg-3: #858b98;
    --line: #d9dce3;
    --chip: rgba(20, 20, 24, 0.78);
    --scroll: #b9bec9;
    color-scheme: light;
  }
}

/* thin themed scrollbars on everything that scrolls (dialog, tag list, rows) */
* { scrollbar-width: thin; scrollbar-color: var(--scroll) transparent; }

:host([data-size="s"]) { --card-w: 150px; --gap: 8px; }
:host([data-size="m"]) { --card-w: 200px; }
:host([data-size="l"]) { --card-w: 260px; --gap: 16px; }

* { box-sizing: border-box; }
button, input, select, textarea { font: inherit; color: inherit; }
a { color: inherit; }

.area {
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: calc(var(--radius) + 4px);
  padding: 10px 12px 14px;
}

.area-title {
  font-size: 15px;
  font-weight: 700;
  margin: 2px 2px 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ---------- toolbar ---------- */
/* One row everywhere: the area is a size container, and the @container rules
   below shorten the toolbar as the area narrows. */
.area { container: area / inline-size; }
.toolbar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
  padding: 8px;
  margin: -2px -4px 10px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.brand { font-weight: 800; letter-spacing: 0.3px; color: var(--accent); margin-right: 2px; }
.sep { width: 1px; align-self: stretch; background: var(--line); }
.grow { flex: 1; }

.btn {
  appearance: none;
  border: 1px solid var(--line);
  background: var(--bg-3);
  border-radius: 6px;
  padding: 4px 10px;
  cursor: pointer;
  white-space: nowrap;
  line-height: 1.4;
}
.btn:hover:not(:disabled) { border-color: var(--fg-3); }
.btn:disabled { opacity: 0.45; cursor: default; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn.ghost { background: transparent; }
.btn.on { border-color: var(--accent); color: var(--accent-2); }
.btn.icon { padding: 4px 8px; }

.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.seg button { border: 0; border-radius: 0; background: var(--bg-3); padding: 4px 10px; cursor: pointer; }
.seg button + button { border-left: 1px solid var(--line); }
.seg button.on { background: var(--accent); color: #fff; }

.num { width: 52px; padding: 3px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); }
label.check { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; color: var(--fg-2); }
label.check input { accent-color: var(--accent); margin: 0; }

.stats { color: var(--fg-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.stats b { color: var(--fg); font-weight: 600; }
.stats .bad { color: var(--warn); }

.progress { position: relative; width: 90px; height: 6px; border-radius: 3px; background: var(--bg-3); overflow: hidden; }
.progress > i { position: absolute; inset: 0 auto 0 0; background: var(--accent); transition: width 0.2s; }
.progress[hidden] { display: none; }

.toolbar > * { flex-shrink: 0; }
/* Every button has an icon beside its label; narrow toolbars drop the labels. */
.toolbar .ic { display: inline; line-height: 1; }
.toolbar .btn:has(.ic) { gap: 5px; }
.toolbar .tagsbtn .ic { display: inline-flex; }
.toolbar .tagsbtn .ic svg { display: block; }
.toolbar .seg button { display: inline-flex; align-items: center; gap: 4px; }
.toolbar .count { margin-left: 5px; padding: 0 5px; border-radius: 8px; background: var(--accent); color: #fff; font-size: 0.85em; font-weight: 700; }
.toolbar .count[hidden] { display: none; }
.toolbar .sort { position: relative; display: inline-flex; align-items: center; padding: 0; }
.toolbar .btn, .toolbar .seg, .toolbar .num, .toolbar label.check { box-sizing: border-box; height: 30px; }
.toolbar .btn { display: inline-flex; align-items: center; }
.toolbar .sort .ic { line-height: 1; padding-left: 9px; }
.toolbar .sort select { appearance: auto; border: 0; background: transparent; color: inherit; font: inherit; padding: 4px 6px; cursor: pointer; }
.toolbar .sort select option { background: var(--bg-2); color: var(--fg); }
.toolbar .wide { display: contents; }
.toolbar .stats.short, .toolbar .more, .menu .sort-row { display: none; }
.toolbar .stats.short { cursor: default; }
.toolbar .stats.full { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }

.menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 6;
  min-width: 220px;
  padding: 6px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.menu[hidden] { display: none; }
.menu-head { padding: 4px 8px 8px; border-bottom: 1px solid var(--line); margin-bottom: 4px; }
.menu-head .brand { display: block; }
.menu-head .stats { display: block; margin-top: 4px; white-space: normal; font-weight: 400; }
.menu-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; padding: 8px; border-radius: 6px; color: var(--fg); }
.menu-row.item { appearance: none; border: 0; background: transparent; font: inherit; cursor: pointer; justify-content: flex-start; text-align: left; }
.menu-row.item:hover { background: var(--bg-3); }
.menu-row.item kbd { margin-left: auto; color: var(--fg-3); font: inherit; font-size: 0.85em; }
.menu-row label.check { color: var(--fg); }

/* Medium: short stats; extras go into the ⋯ menu. */
@container area (max-width: 1180px) {
  .toolbar .wide, .toolbar .stats.full { display: none; }
  .toolbar .stats.short, .toolbar .more { display: inline-block; }
}
/* Narrow (phones): icons instead of labels, no brand. */
@container area (max-width: 900px) {
  .toolbar { gap: 5px; padding: 6px; }
  .toolbar > .brand { display: none; }
  .toolbar .seg button { justify-content: center; min-width: 30px; padding: 4px 6px; }
  .toolbar .count { margin-left: 4px; padding: 0 4px; }
  .toolbar .lbl { display: none; }
  .toolbar .btn:has(.ic) { gap: 0; }
  .toolbar .load .ic { font-size: 1.2em; }
  .toolbar .sort .ic { padding: 4px 8px; }
  .toolbar .sort select { position: absolute; inset: 0; width: 100%; opacity: 0; }
  .toolbar .progress { width: 36px; }
  .toolbar .btn { padding: 4px 8px; }
}
/* Very narrow: the stats and the sort live only in the ⋯ menu. */
@container area (max-width: 380px) {
  .toolbar .stats.short, .toolbar .sort { display: none; }
  .menu .sort-row { display: flex; }
}

/* ---------- panel ---------- */
.panel {
  margin: 0 0 12px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-2);
  display: grid;
  gap: 10px;
}
.panel[hidden] { display: none; }
.group-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; color: var(--fg-2); font-weight: 600; }
.group-head .grow { flex: 1; }
.link { background: none; border: 0; padding: 0; color: var(--accent-2); cursor: pointer; font-size: 12px; }
.tags { display: flex; flex-wrap: wrap; gap: 4px 6px; max-height: 260px; overflow: auto; }
.tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px 2px 6px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--bg-3);
  cursor: pointer;
  user-select: none;
}
.tag input { accent-color: var(--accent); margin: 0; }
.tag .ns { color: var(--fg-3); }
.tag .count { color: var(--fg-3); font-variant-numeric: tabular-nums; }
.tag.on { border-color: var(--accent); }
.tag.hl .name { color: var(--accent-2); font-weight: 600; }
.search { padding: 3px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); min-width: 180px; }
.tags.picked { overflow: visible; max-height: none; align-items: center; }
.tag.pill { cursor: default; padding-right: 2px; }
.tag.pill .x {
  margin-left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  line-height: 16px;
  font-size: 14px;
  color: var(--fg-2);
  background: none;
  border: 0;
  cursor: pointer;
}
.tag.pill .x:hover { background: var(--bg-3); color: var(--fg); }
/* picked tags: click flips highlight / hide; a hidden one is black and struck through */
.tag.pill[role="button"] { cursor: pointer; }
.tag.pill.hide { background: #000; border-color: #000; color: #fff; }
.tag.pill.hide .name { text-decoration: line-through; }
.tag.pill.hide .ns, .tag.pill.hide .count, .tag.pill.hide .x { color: #bbb; }
.tag.pill.hide .x:hover { background: #333; color: #fff; }
.sug .sug-hide {
  margin-left: 6px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: none;
  color: var(--fg-3);
  cursor: pointer;
  align-self: center;
}
.sug .sug-hide:hover { background: #000; border-color: #000; color: #fff; }
.finder { position: relative; }
.sugs {
  position: absolute;
  z-index: 5;
  top: calc(100% + 4px);
  left: 0;
  min-width: 260px;
  max-height: 320px;
  overflow: auto;
  padding: 4px;
  border-radius: var(--radius);
  background: var(--bg-2);
  border: 1px solid var(--line);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.sug { display: flex; gap: 4px; align-items: baseline; padding: 4px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
.sug.sel { background: var(--bg-3); }
.sug .ns { color: var(--fg-3); }
.sug .count { margin-left: auto; padding-left: 12px; color: var(--fg-3); font-size: 11px; }
.sug.none { color: var(--fg-3); cursor: default; }
.muted { color: var(--fg-3); }

/* ---------- grid ---------- */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--card-w), 1fr));
  gap: var(--gap);
}
.row {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: var(--card-w);
  gap: var(--gap);
  overflow-x: auto;
  padding-bottom: 6px;
  scroll-snap-type: x proximity;
}
.row > .card { scroll-snap-align: start; }

.card {
  position: relative;
  display: flex;
  flex-direction: column;
  text-decoration: none;
  border-radius: var(--radius);
  background: var(--bg-2);
  border: 2px solid transparent;
  overflow: hidden;
  transition: border-color 0.15s, opacity 0.15s, transform 0.15s;
}
.card:hover { transform: translateY(-2px); }
.card.hl { border-color: var(--warn); box-shadow: 0 0 0 1px var(--warn); }
/* hide tags: like the sites' own blacklists (faded and blurred, clearer
   on hover), but on the parts of the card, so the hide-tag chip stays sharp */
.card.blocked { background: color-mix(in srgb, var(--bg-2) 10%, transparent); }
.card.blocked .thumb { background: none; }
.card.blocked .thumb > img,
.card.blocked .title,
.card.blocked .ov:not(.tl),
.card.blocked .ov.tl > :not(.hide) { opacity: 0.1; filter: blur(5px); will-change: filter; }
.card.blocked:hover .thumb > img,
.card.blocked:hover .title,
.card.blocked:hover .ov:not(.tl),
.card.blocked:hover .ov.tl > :not(.hide) { opacity: 0.2; filter: blur(0); }
.card.hidden { display: none; }
.card.dim { opacity: 0.35; }

.thumb { position: relative; aspect-ratio: 7 / 10; background: var(--bg-3); overflow: hidden; }
.thumb > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }

.ov { position: absolute; display: flex; gap: 4px; flex-wrap: wrap; pointer-events: none; }
.ov.tl { top: 6px; left: 6px; right: 40px; }
.ov.tr { top: 6px; right: 6px; }
.ov.bl { bottom: 6px; left: 6px; }
.ov.br { bottom: 6px; right: 6px; }

.chip {
  --chip-bg: var(--chip);
  background: var(--chip-bg);
  color: #fff;
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 11px;
  font-weight: 700;
  line-height: 16px;
  white-space: nowrap;
}
.chip.badge { --chip-bg: var(--hl, var(--warn)); color: var(--hl-fg, #fff); }
.chip.badge.off { opacity: 0.55; }
.chip.badge.hide { --chip-bg: var(--hl, #000); }
.chip.badge.plain { --chip-bg: rgba(0, 0, 0, 0.6); }
/* image code: fixed small size, whatever the image is */
.chip.badge.img { padding: 1px 2px; display: inline-flex; align-items: center; }
.chip.badge.img img { height: 16px; width: auto; max-width: 32px; object-fit: contain; display: block; }
.chip.code { --chip-bg: var(--accent); }
/* On the cover (highlight and ticked-tag chips, page count): background at
   70%, text / emoji / image at 90%. Opacity covers both, so the background
   moves to a layer behind at 0.7 / 0.9 of the chip's 0.9. */
.card .ov.tl .chip,
.card .ov.bl .chip,
.card .ov.br .chip,
.card .ov.tr .chip { position: relative; z-index: 0; background: none; opacity: 0.9; }
.card .ov.tl .chip::before,
.card .ov.bl .chip::before,
.card .ov.br .chip::before,
.card .ov.tr .chip::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--chip-bg);
  opacity: 0.7778;
}
.card .ov.tl .chip.badge.off { opacity: 0.55; }
.chip.lang { text-transform: uppercase; font-weight: 600; }
.chip.lang.flag {
  background: none;
  padding: 0;
  font-size: 18px;
  line-height: 18px;
  font-family: "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Twemoji Mozilla", var(--font);
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8));
}
/* Info button: touch screens only (no hover to show the tooltip there). */
.card .info { display: none; }
@media (hover: none) {
  .card .info {
    display: inline-flex; align-items: center; justify-content: center;
    width: 26px; height: 26px; padding: 0; border: 0; border-radius: 50%;
    background: rgba(0, 0, 0, 0.6); color: #fff;
    font: italic 700 15px/1 Georgia, serif;
    pointer-events: auto;
  }
}
.ov.tr { align-items: center; }
.heart { color: #ff4d6d; font-size: 26px; line-height: 1; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.7); }

.card .title {
  padding: 6px 8px 8px;
  font-size: 12px;
  line-height: 16px;
  color: var(--fg);
}
.card .title > span {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  height: 32px;
}
:host([data-titles="off"]) .card .title { display: none; }
/* Caption lines: copyright, character, artist; three lines kept so rows line up. */
.card .title.cap { min-height: 48px; padding: 5px 8px 7px; }
.card .cap-line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card .cap-line.copyright { color: var(--c-copyright); }
.card .cap-line.character { color: var(--c-character); }
.card .cap-line.artist { color: var(--c-artist); }

/* Post badges */
.chip.res { font-weight: 700; letter-spacing: 0.02em; }
.chip.res.res-ld, .chip.res.res-sd { --chip-bg: rgba(90, 90, 90, 0.85); }
.chip.res.res-4k, .chip.res.res-8k { --chip-bg: color-mix(in srgb, var(--accent) 85%, transparent); }
.chip.rating { min-width: 12px; text-align: center; }
.chip.rating.r-g { --chip-bg: #2f9e44; }
.chip.rating.r-s { --chip-bg: #1c7ed6; }
.chip.rating.r-q { --chip-bg: #e8590c; }
.chip.rating.r-e { --chip-bg: #e03131; }
.chip.media.video { --chip-bg: rgba(0, 0, 0, 0.75); }
.chip.media.anim { --chip-bg: #7048e8; }
.ov.tr .heart-slot { display: inline-flex; align-items: center; gap: 4px; }

.state {
  position: absolute;
  inset: auto 0 0 0;
  padding: 3px 6px;
  font-size: 11px;
  color: #fff;
  background: var(--chip);
  display: flex;
  align-items: center;
  gap: 6px;
}
.state[hidden] { display: none; }
.state .retry { pointer-events: auto; background: var(--accent); border: 0; border-radius: 4px; color: #fff; padding: 0 6px; cursor: pointer; }
.spin { width: 10px; height: 10px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, 0.35); border-top-color: #fff; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.footer { display: flex; justify-content: center; align-items: center; gap: 10px; margin-top: 14px; color: var(--fg-2); }
.sentinel { height: 1px; }
.empty { padding: 30px; text-align: center; color: var(--fg-3); }
.error-box { padding: 10px 12px; border: 1px solid var(--warn); border-radius: var(--radius); color: var(--fg); background: rgba(229, 72, 77, 0.12); margin-bottom: 10px; }

/* ---------- tooltip ---------- */
.tip {
  position: fixed;
  z-index: 2147483000;
  width: 340px;
  max-width: calc(100vw - 16px);
  padding: 10px;
  border-radius: var(--radius);
  background: var(--bg-2);
  border: 1px solid var(--line);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  pointer-events: none;
  font-size: 12px;
}
.tip[hidden] { display: none; }
.tip.wide { width: 600px; }
.tip .t { font-weight: 700; font-size: 13px; margin-bottom: 6px; }
.tip .cols { display: flex; gap: 10px; align-items: flex-start; }
.tip .side { flex: 1; min-width: 0; }
.tip .meta { color: var(--fg-2); margin-bottom: 6px; }
.tip .preview { flex: 0 0 200px; width: 200px; max-height: 300px; object-fit: contain; object-position: top; border-radius: 6px; background: var(--bg-3); display: block; }
.tip .ns-row { margin-top: 4px; }
.tip .ns-row:first-child { margin-top: 0; }
.tip.landscape .cols { flex-direction: column; }
.tip.landscape .preview { flex: none; width: auto; max-width: 100%; height: auto; max-height: 200px; object-position: left; }
/* Bottom sheet (touch screens): the tooltip's content, full width, scrollable. */
.sheet-back { position: fixed; inset: 0; z-index: 2147482999; background: rgba(0, 0, 0, 0.45); }
.sheet-back[hidden] { display: none; }
.tip.sheet {
  left: 0 !important; right: 0; top: auto !important; bottom: 0;
  width: auto; max-width: none; max-height: 70vh; overflow-y: auto; overscroll-behavior: contain;
  border-radius: 14px 14px 0 0;
  padding: 10px 14px calc(14px + env(safe-area-inset-bottom));
}
.tip.sheet::before { content: ""; display: block; width: 40px; height: 4px; margin: 0 auto 10px; border-radius: 2px; background: var(--fg-3); }
.tip.sheet .cols { flex-direction: row; }
.tip.sheet .preview { flex: 0 0 auto; width: auto; max-width: 40%; max-height: 160px; }
.tip.sheet.landscape .cols { flex-direction: column; }
.tip.sheet.landscape .preview { max-width: 100%; max-height: 160px; }
@media (max-width: 640px) {
  .tip .cols { flex-direction: column; }
  .tip .preview { width: 100%; flex-basis: auto; }
}
.tip .ns-name { color: var(--fg-3); text-transform: capitalize; margin-right: 4px; }
.tip .tg { display: inline-block; margin: 1px 3px 1px 0; padding: 0 5px; border-radius: 4px; background: var(--bg-3); }
.tip .tg.hl { background: var(--hl, var(--warn)); color: var(--hl-fg, #fff); font-weight: 700; }
.tag .chip.badge { margin-right: 2px; }
.tip .tg.mark { outline: 1px solid var(--accent); }
.tip .tg.hide, .tip .tg.mark.hide { background: var(--hl, #000); color: var(--hl-fg, #fff); font-weight: 700; text-decoration: line-through; }

/* ---------- dialog ---------- */
.dialog-back {
  position: fixed;
  inset: 0;
  z-index: 2147483001;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
}
.dialog {
  /* 640px on small screens, growing with the window (60vw) up to 960px */
  width: min(calc(100vw - 24px), max(640px, min(960px, 60vw)));
  max-height: calc(100vh - 40px);
  overflow: auto;
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 16px 18px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
}
.dialog h2 { font-size: 16px; margin: 0 0 12px; }
.dialog h3 { font-size: 13px; margin: 16px 0 6px; color: var(--fg-2); text-transform: uppercase; letter-spacing: 0.5px; }
.field { display: grid; grid-template-columns: 180px 1fr; gap: 8px; align-items: center; margin: 6px 0; }
.field select, .field input[type="number"], .field input[type="text"], .dialog textarea {
  padding: 4px 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--bg);
}
.dialog textarea { width: 100%; min-height: 90px; font-family: ui-monospace, monospace; font-size: 12px; }
.dialog .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 16px; }
.hint { color: var(--fg-3); font-size: 12px; }
kbd { border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 4px; padding: 0 5px; font-family: var(--font); font-size: 11px; background: var(--bg-3); }

.wide-input { width: 100%; box-sizing: border-box; padding: 4px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); font: 12px/1.4 ui-monospace, monospace; }
textarea.wide-input { resize: vertical; }

/* ---------- toast ---------- */
.toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  z-index: 2147483002;
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 8px 14px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}
.toast.bad { border-color: var(--warn); }

/* ---------- highlight tag editor ---------- */
/* one grid for all rows, so columns line up; rows are display: contents */
.hl-rows { display: grid; grid-template-columns: 28px minmax(0, 1fr) minmax(0, 1fr) minmax(44px, max-content) 64px 24px; gap: 4px 6px; align-items: center; }
.hl-row { display: contents; }
.hl-rows > .hint { grid-column: 1 / -1; }
.hl-row.head { color: var(--fg-3); font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; }
.hl-row input[type="text"] { width: 100%; min-width: 0; padding: 3px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); }
.hl-row input.bad { border-color: var(--warn); }
.hl-row.disabled input[type="text"] { opacity: 0.55; }
.hl-row input[type="color"] { width: 32px; height: 24px; padding: 0; border: 1px solid var(--line); border-radius: 4px; background: none; cursor: pointer; }
.hl-color { display: flex; align-items: center; gap: 2px; }
.hl-preview { display: flex; justify-content: flex-start; }
.hl-row .x { font-size: 16px; }
.hl-sub { grid-column: 2 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: -2px 0 6px; }
.hl-sub input { width: 100%; min-width: 0; padding: 2px 6px; font-size: 11px; border: 1px dashed var(--line); border-radius: 6px; background: var(--bg); color: var(--fg-2); }
.hl-sub.disabled input { opacity: 0.55; }

/* ---------- lightbox ---------- */
:host([data-kind="lightbox"]) { margin: 0; height: 100%; }
.lb { position: absolute; inset: 0; display: flex; flex-direction: column; background: rgba(8, 9, 12, 0.96); color: var(--fg); font: 13px/1.4 var(--font); }
.lb-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: rgba(20, 21, 26, 0.9); border-bottom: 1px solid var(--line); }
.lb-bar .btn { height: 30px; display: inline-flex; align-items: center; text-decoration: none; }
.lb-bar .btn[hidden] { display: none; }
.lb-pos { color: var(--fg-2); font-variant-numeric: tabular-nums; }
.lb-main { flex: 1; min-height: 0; display: flex; }
.lb-stage { flex: 1; min-width: 0; overflow: auto; display: flex; }
.lb-media { margin: auto; display: flex; align-items: center; justify-content: center; position: relative; min-width: 100%; min-height: 100%; }
.lb-img { display: block; }
.lb[data-fit="contain"] .lb-img { max-width: 100%; max-height: calc(100vh - 44px); object-fit: contain; }
.lb[data-fit="width"] .lb-img { width: 100%; height: auto; }
.lb[data-fit="width"] .lb-media { align-items: flex-start; }
.lb[data-fit="original"] .lb-img { max-width: none; max-height: none; }
.lb[data-fit="original"] .lb-media { align-items: flex-start; justify-content: flex-start; }
.lb-img.wait { filter: blur(2px); opacity: 0.6; min-width: 40%; }
.lb-wait { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-radius: 8px; background: rgba(0, 0, 0, 0.7); }
.lb-info { display: none; width: 300px; flex: 0 0 300px; overflow: auto; padding: 10px 12px; border-left: 1px solid var(--line); background: rgba(20, 21, 26, 0.92); }
.lb.with-info .lb-info { display: block; }
.lb-meta { color: var(--fg-2); margin-bottom: 6px; }
.lb-src { color: var(--fg-2); margin-bottom: 6px; overflow-wrap: anywhere; }
.lb-src a, .lb-tags a { color: inherit; }
.lb-chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; }
.lb-ns { margin-top: 8px; color: var(--fg-3); font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; }
.lb-tags .tg { display: inline-block; margin: 2px 3px 0 0; padding: 0 5px; border-radius: 4px; background: var(--bg-3); text-decoration: none; }
.lb-tags .tg:hover { background: var(--line); }
.lb-tags .tg.mark { outline: 1px solid var(--accent); }
.lb-tags .tg.hide { background: #000; color: #fff; text-decoration: line-through; }
.lb-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 44px; height: 88px; border: 0; border-radius: 8px; background: rgba(0, 0, 0, 0.45); color: #fff; font-size: 34px; line-height: 1; cursor: pointer; opacity: 0.6; }
.lb-nav:hover { opacity: 1; }
.lb-nav.prev { left: 8px; }
.lb-nav.next { right: 8px; }
.lb.with-info .lb-nav.next { right: 312px; }
.lb-nav[hidden] { display: none; }
@media (max-width: 760px) {
  .lb-info { position: absolute; left: 0; right: 0; bottom: 0; top: auto; width: auto; max-height: 45%; border-left: 0; border-top: 1px solid var(--line); }
  .lb.with-info .lb-nav.next { right: 8px; }
  .lb-bar .btn { padding: 4px 8px; }
}
@media (hover: none) { .lb-nav { display: none; } }
.chip.seen { --chip-bg: rgba(40, 40, 48, 0.85); font-weight: 600; }
`;

  // src/view/root.js
  var PAGE_CSS = `
[data-hqolb-hidden] { display: none !important; }
[data-hqolb-wide] { max-width: none !important; }
[data-hqolb-grow] { flex: 1 1 0 !important; min-width: 0 !important; }
hqolb-root { display: block; }
/* The lightbox covers the window: the page under it doesn't scroll. */
html[data-hqolb-lightbox] { overflow: hidden !important; }
`;
  var pageStyle = null;
  function ensurePageStyle() {
    if (pageStyle?.isConnected) return;
    pageStyle = document.createElement("style");
    pageStyle.dataset.hqolb = "page";
    pageStyle.textContent = PAGE_CSS;
    (document.head || document.documentElement).append(pageStyle);
  }
  function createRoot(kind = "area") {
    const host = document.createElement("hqolb-root");
    host.dataset.kind = kind;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.append(h("style", { text: styles_default }));
    const body = h("div", { class: "body" });
    shadow.append(body);
    applyTheme(host);
    return { host, shadow, body };
  }
  function applyTheme(host) {
    host.setAttribute("data-theme", settings.get("theme"));
    host.setAttribute("data-size", cardSizeNow(settings.get("cardSize")));
    host.setAttribute("data-titles", settings.get("showTitle") ? "on" : "off");
  }

  // src/view/toast.js
  var root = null;
  function toast(message, { bad = false, ms = 3500 } = {}) {
    if (!root || !root.host.isConnected) {
      root = createRoot("toast");
      root.host.style.cssText = "position:fixed;inset:auto 0 0 0;height:0;z-index:2147483002;";
      document.documentElement.append(root.host);
    }
    const el = h("div", { class: ["toast", bad && "bad"], text: message });
    root.body.append(el);
    setTimeout(() => el.remove(), ms);
  }

  // src/view/badge.js
  function highlightBadge(w, { off = false, hide = false } = {}) {
    const img = isImageCode(w.code);
    const plain = !w.color && (img || /\p{Extended_Pictographic}/u.test(w.code));
    const el = h("span", { class: ["chip", "badge", hide && "hide", img && "img", plain && "plain", off && "off"], title: hide ? `${w.name} (hide tag)` : w.name });
    if (w.color) {
      el.style.setProperty("--hl", w.color);
      el.style.setProperty("--hl-fg", textOn(w.color));
    }
    if (img) {
      el.append(
        h("img", {
          src: w.code,
          alt: w.name,
          referrerPolicy: "no-referrer",
          loading: "lazy",
          // A broken URL falls back to the tag name.
          onerror: (e) => e.target.replaceWith(w.name)
        })
      );
    } else el.textContent = shownAs(w);
    return el;
  }

  // src/view/highlighteditor.js
  var KINDS = {
    highlightTags: { hide: false, noun: "tag", word: "highlight", defaults: (site2) => site2.highlightTags, keyOf: (n) => n, setList: "setHighlightTags" },
    hiddenTags: { hide: true, noun: "tag", word: "hide", defaults: (site2) => siteHidden(site2), keyOf: (n) => n, setList: "setHiddenTags" },
    highlightAuthors: { hide: false, noun: "author", word: "highlight", defaults: () => [], keyOf: authorKey, setList: "setHighlightAuthors" },
    hiddenAuthors: { hide: true, noun: "author", word: "hide", defaults: () => [], keyOf: authorKey, setList: "setHiddenAuthors" }
  };
  function highlightEditor({ site: site2, ctx, kind = "highlightTags" }) {
    const K = KINDS[kind];
    const { hide, noun, word, keyOf } = K;
    const DEFAULT_COLOR = hide ? "#000000" : "#e5484d";
    const key = kind;
    const defaults = () => K.defaults(site2);
    const stored = () => settings.site(site2.id)[key];
    let rows = cleanList(stored() || defaults()).map((e) => ({ ...e }));
    const apply = (list) => {
      const f = ctx.filter;
      if (!f) return;
      const before = new Set(f[key].map((e) => keyOf(e.name)));
      const active = activeList(list);
      const now = new Set(active.map((e) => keyOf(e.name)));
      f[K.setList](active);
      const set = (names, on) => hide ? f.setHidden(names, on) : f.setTags(names, on);
      const added = [...now].filter((n) => !before.has(n));
      const gone = [...before].filter((n) => !now.has(n));
      if (gone.length) set(gone, false);
      if (added.length) set(added, true);
    };
    const save2 = () => {
      const list = cleanList(rows);
      settings.setSite(site2.id, key, list);
      apply(list);
    };
    const body = h("div", { class: "hl-rows" });
    const render = () => {
      clear(body);
      const names = /* @__PURE__ */ new Map();
      for (const r of rows) {
        const n = cleanEntry(r)?.name;
        if (n) names.set(n, (names.get(n) || 0) + 1);
      }
      body.append(
        h(
          "div",
          { class: "hl-row head" },
          h("span", { title: "In use", text: "On" }),
          h("span", { text: noun === "author" ? "Author name" : "Tag name" }),
          h("span", { text: "Shown as" }),
          h("span"),
          h("span", { text: "Color" }),
          h("span")
        ),
        ...rows.map((r, i) => row(r, i, names))
      );
      if (!rows.length) body.append(h("div", { class: "hint", text: `No ${word} ${noun}s. Add one below.` }));
    };
    const row = (r, i, names) => {
      const preview = h("span", { class: "hl-preview" });
      const showPreview = () => {
        const e = cleanEntry(r);
        clear(preview).append(e ? highlightBadge(e, { off: !r.enabled, hide }) : "");
      };
      showPreview();
      const name = cleanEntry(r)?.name;
      const dup = name && names.get(name) > 1;
      const colorIn = h("input", {
        type: "color",
        value: r.color || DEFAULT_COLOR,
        title: "Chip color",
        oninput: (e) => {
          r.color = e.target.value;
          showPreview();
        },
        onchange: () => {
          save2();
          render();
        }
      });
      const listInput = (field, placeholder, title) => h("input", {
        type: "text",
        value: (r[field] || []).join(", "),
        placeholder,
        title,
        onchange: (e) => {
          r[field] = e.target.value;
          save2();
          render();
        }
      });
      const sub = noun === "tag" ? h(
        "div",
        { class: ["hl-sub", !r.enabled && "disabled"] },
        listInput("match", "also matches: other tags, comma-separated", "Posts with any of these tags count as this one (a tag group)"),
        listInput("unless", "unless: tags that cancel it", "Not when the post also has one of these tags")
      ) : null;
      return h(
        "div",
        { class: ["hl-row", !r.enabled && "disabled"] },
        h("input", {
          type: "checkbox",
          checked: r.enabled,
          title: "Use this tag (off = keep it in the list but don't show it)",
          onchange: (e) => {
            r.enabled = e.target.checked;
            save2();
            render();
          }
        }),
        h("input", {
          type: "text",
          value: r.name,
          placeholder: `${noun} name`,
          class: [(!name || dup) && "bad"],
          title: dup ? "Listed twice: only the first one is used" : !name ? "Needs a tag name" : "",
          oninput: (e) => {
            r.name = e.target.value;
            showPreview();
          },
          onchange: () => {
            save2();
            render();
          }
        }),
        h("input", {
          type: "text",
          value: r.code,
          placeholder: "(tag name)",
          title: "Text or emoji (up to 32 characters), or an image URL. Empty = the tag name",
          oninput: (e) => {
            r.code = e.target.value;
            showPreview();
          },
          onchange: () => {
            save2();
            render();
          }
        }),
        preview,
        h(
          "span",
          { class: "hl-color" },
          colorIn,
          r.color ? h("button", {
            class: "link",
            text: "↺",
            title: "Default color",
            onclick: () => {
              r.color = "";
              save2();
              render();
            }
          }) : null
        ),
        h("button", {
          class: "link x",
          text: "×",
          title: "Remove",
          onclick: () => {
            rows.splice(i, 1);
            save2();
            render();
          }
        }),
        sub
      );
    };
    const importFile = h("input", {
      type: "file",
      accept: "application/json,.json",
      hidden: true,
      onchange: async (e) => {
        const f = e.target.files[0];
        e.target.value = "";
        if (!f) return;
        try {
          rows = importList(await f.text()).map((x) => ({ ...x }));
          save2();
          render();
          toast(`Imported ${rows.length} ${word} ${noun}s`);
        } catch (err) {
          toast(`Import failed: ${err.message}`, { bad: true });
        }
      }
    });
    render();
    return h(
      "div",
      { class: "hl-editor" },
      body,
      h(
        "div",
        { class: "actions", style: { justifyContent: "flex-start", marginTop: "6px" } },
        h("button", {
          class: "btn",
          text: "+ Add",
          onclick: () => {
            rows.push({ name: "", code: "", color: "", enabled: true });
            render();
            body.querySelector(".hl-row:last-child input[type=text]")?.focus();
          }
        }),
        h("button", {
          class: "btn",
          text: "Export",
          onclick: () => {
            const blob = new Blob([exportList(site2.id, rows, `${word}-${noun}s`)], { type: "application/json" });
            const a = h("a", { href: URL.createObjectURL(blob), download: `hqolb-${word}-${noun}s-${site2.id}.json` });
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1e3);
          }
        }),
        h("button", { class: "btn", text: "Import", onclick: () => importFile.click() }),
        importFile,
        h("button", {
          class: "btn ghost",
          text: defaults().length ? "Reset to defaults" : "Clear all",
          onclick: () => {
            settings.setSite(site2.id, key, null);
            rows = cleanList(defaults()).map((e) => ({ ...e }));
            apply(defaults());
            render();
          }
        })
      )
    );
  }

  // src/core/caption.js
  var CAPTION_NS = ["copyright", "character", "artist"];
  var STRIP = {
    artist: /\s*\((?:artist|cosplay|voice actor)\)$/,
    copyright: /\s*\((?:series|game|franchise|anime|manga|comic|cartoon)\)$/,
    character: /\s*\([^()]*\)$/
  };
  function cleanNames(names, ns, rules = {}) {
    const alias = rules.alias || {};
    const drop = new Set(rules.drop || []);
    const collapse = rules.collapse || [];
    const out = [];
    for (let name of names) {
      const c = collapse.find((k) => name.includes(k));
      if (c) name = c;
      if (Object.hasOwn(alias, name)) name = alias[name];
      if (STRIP[ns]) name = name.replace(STRIP[ns], "");
      if (!name || drop.has(name) || out.includes(name)) continue;
      out.push(name);
    }
    return out;
  }
  function captionLines(item, { rules = {}, max = 45, ns = CAPTION_NS } = {}) {
    if (!item.tags) return [];
    const lines = [];
    for (const n of ns) {
      const names = cleanNames(
        item.tags.filter((t) => t.ns === n).map((t) => t.name),
        n,
        rules[n]
      );
      if (!names.length) continue;
      let text = "";
      let cut = false;
      for (const name of names) {
        const next = text ? `${text}, ${name}` : name;
        if (text && next.length > max) {
          cut = true;
          break;
        }
        text = next;
      }
      lines.push({ ns: n, names, text: cut ? `${text}, …` : text });
    }
    return lines;
  }
  function parseRules(text) {
    const out = { alias: {}, drop: [], collapse: [] };
    for (let line of String(text || "").split("\n")) {
      line = line.replace(/#.*$/, "").trim();
      if (!line) continue;
      const norm = (s) => s.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
      const eq = line.indexOf("=");
      if (eq >= 0) {
        const from = norm(line.slice(0, eq));
        const to = line.slice(eq + 1).replace(/\s+/g, " ").trim();
        if (!from) continue;
        if (to) out.alias[from] = to;
        else out.drop.push(from);
      } else if (line.endsWith("*")) {
        const c = norm(line.slice(0, -1));
        if (c) out.collapse.push(c);
      }
    }
    return out;
  }

  // src/view/settings.js
  var SHORTCUTS = [
    ["all", "Mode: all (highlight ticked tags)"],
    ["only", "Mode: only posts with highlighted tags"],
    ["hideMode", "Hidden posts: blur / remove"],
    ["panel", "Open or close the tag panel"],
    ["authors", "Open or close the artist panel"],
    ["load", "Load the next page"],
    ["prev", "Previous page / post"],
    ["next", "Next page / post"],
    ["view", "Switch between HQoL Booru and the site's view"],
    ["settings", "Settings"],
    ["lbFit", "Change fit (lightbox, post page)"],
    ["lbInfo", "Lightbox: tags and details"],
    ["lbPost", "Lightbox: open the post page"],
    ["back", "Post page: back to the list"]
  ];
  var KEY_NAMES = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", " ": "Space" };
  function keyInput(action) {
    const keys = () => settings.get("keys");
    const show = (k) => k ? KEY_NAMES[k] || k : "—";
    const el = h("input", {
      type: "text",
      readonly: true,
      value: show(keys()[action]),
      title: "Click, then press a key (Backspace clears)",
      style: { width: "90px", textAlign: "center", cursor: "pointer" },
      onkeydown: (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Tab" || e.key === "Escape") return;
        const k = e.key === "Backspace" || e.key === "Delete" ? "" : e.key;
        settings.set("keys", { ...keys(), [action]: k });
        el.value = show(k);
      }
    });
    return el;
  }
  function openSettings({ site: site2, ctx, onClose }) {
    const root2 = createRoot("dialog");
    document.documentElement.append(root2.host);
    const close = () => {
      root2.host.remove();
      document.removeEventListener("keydown", onKey, true);
      onClose?.();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("keydown", onKey, true);
    const s = settings.data;
    const select = (key, options) => h(
      "select",
      { onchange: (e) => settings.set(key, e.target.value) },
      options.map(([v, label]) => h("option", { value: v, text: label, selected: s[key] === v }))
    );
    const check = (key) => h("input", { type: "checkbox", checked: !!s[key], onchange: (e) => settings.set(key, e.target.checked) });
    const number = (key, min, max, step = 1) => h("input", {
      type: "number",
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(s[key]),
      onchange: (e) => settings.set(key, Math.min(max, Math.max(min, Number(e.target.value) || 0)))
    });
    const field = (label, control, hint) => h("div", { class: "field" }, h("label", { text: label }), h("div", null, control, hint ? h("div", { class: "hint", text: hint }) : null));
    const cacheStats = h("span", { class: "hint", text: "…" });
    const showStats = () => ctx.galleries?.stats().then(({ count, bytes }) => {
      const mb = bytes / 1048576;
      cacheStats.textContent = `${count.toLocaleString()} posts on ${site2.name} (~${mb < 0.1 ? "<0.1" : mb.toFixed(1)} MB)`;
    }).catch(() => cacheStats.textContent = "unavailable");
    showStats();
    const siteText = (key, { area = false, placeholder = "", type = "text" } = {}) => h(area ? "textarea" : "input", {
      type: area ? null : type,
      rows: area ? 4 : null,
      placeholder,
      value: settings.site(site2.id)[key] || "",
      class: "wide-input",
      onchange: (e) => settings.setSite(site2.id, key, e.target.value.trim())
    });
    const ruleBox = (ns) => h("textarea", {
      rows: 4,
      class: "wide-input",
      placeholder: { copyright: "fate/grand order = fate\nnintendo =\npokemon*", character: "original character = oc", artist: "" }[ns],
      value: settings.site(site2.id).captionRules?.[ns] || "",
      onchange: (e) => {
        const all = { ...settings.site(site2.id).captionRules || {} };
        const text = e.target.value.trim();
        if (text) all[ns] = text;
        else delete all[ns];
        settings.setSite(site2.id, "captionRules", all);
        const r = parseRules(text);
        toast(`${ns}: ${Object.keys(r.alias).length} renamed, ${r.drop.length} hidden, ${r.collapse.length} grouped`);
      }
    });
    const importFile = h("input", {
      type: "file",
      accept: "application/json",
      hidden: true,
      onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          settings.import(await f.text());
          toast("Settings imported");
          close();
        } catch (err) {
          toast(`Import failed: ${err.message}`, { bad: true });
        }
      }
    });
    const dialog = h(
      "div",
      { class: "dialog", role: "dialog", "aria-label": "HQoL Booru settings" },
      h("h2", { text: "HQoL Booru settings" }),
      h("h3", { text: "View" }),
      field("Use the HQoL Booru view", check("enabled"), "Off = the site's own list, with no HQoL Booru changes."),
      field("Card size", select("cardSize", [["auto", "Auto (small on narrow screens)"], ["s", "Small"], ["m", "Medium"], ["l", "Large"]])),
      field("Theme", select("theme", [["auto", "Follow system"], ["dark", "Dark"], ["light", "Light"]])),
      field("Caption lines", check("showTitle"), "Copyright, character and artist under each post."),
      field("Seen count on cards", check("showSeen"), "An eye with how often you opened the post."),
      field("Large preview on hover", check("hoverPreview")),
      field("Hover delay (ms)", number("hoverDelay", 0, 3e3, 50)),
      field("Infinite scroll", check("infiniteScroll"), "Load the next page by itself when you scroll near the end of the list, instead of pressing Load more."),
      h("h3", { text: "Lightbox" }),
      field("Open posts in the lightbox", check("lightbox"), "A click on a card shows the post over the list (← → for the next ones). Off = the post page. Middle-click always opens the post page."),
      field("Fit", select("lightboxFit", [["contain", "Whole post on screen"], ["width", "Fit width"], ["original", "Original size"]])),
      field("Tags beside the post", check("lightboxInfo")),
      field("Posts to load ahead", number("lightboxPreload", 0, 10)),
      h("h3", { text: "Videos" }),
      field("Volume (%)", number("videoVolume", 0, 100, 5)),
      field("Play when opened", check("videoAutoplay")),
      field("Loop", check("videoLoop")),
      h("h3", { text: "Post page" }),
      field("Fit the image or video in the window", check("postFit")),
      field("Scroll to it", check("postScroll")),
      field(
        "Count a post as seen again after (hours)",
        h(
          "span",
          null,
          number("seenHours", 0, 720),
          " ",
          h("button", {
            class: "btn",
            text: "Forget seen posts",
            onclick: async () => {
              if (!confirm(`Forget which posts you opened on ${site2.name}?`)) return;
              await ctx.seen?.clear();
              toast("Seen posts cleared");
            }
          })
        ),
        "← → go through the list the post was opened from; b goes back to it."
      ),
      h("h3", { text: "Filtering" }),
      field("Default mode", select("mode", [["all", "All (highlight ticked tags)"], ["only", "Only posts with highlighted tags"]])),
      field("Posts with a hidden tag", select("hideMode", [["blur", "Blur (hover to see)"], ["remove", "Remove"]])),
      h("h3", { text: `Highlight tags (${site2.name})` }),
      h("div", {
        class: "hint",
        text: 'Shown as chips on cards and ticked by default. "Shown as" can be text, an emoji or an image URL (shown small); empty shows the tag name. "Also matches" makes a group: any of those tags counts as this one; "unless" tags cancel it. Changes save at once.'
      }),
      highlightEditor({ site: site2, ctx }),
      h("h3", { text: `Hide tags (${site2.name})` }),
      h("div", {
        class: "hint",
        text: "Posts with one of these tags are blurred out (hover to see them) or removed, with a black chip on the card. Ticked by default; tick or untick them in the tag panel. Same fields as highlight tags."
      }),
      highlightEditor({ site: site2, ctx, kind: "hiddenTags" }),
      h("h3", { text: `Highlight artists (${site2.name})` }),
      h("div", {
        class: "hint",
        text: "Artist tags, by name. Highlighted like highlight tags, with a chip on the card. Empty by default."
      }),
      highlightEditor({ site: site2, ctx, kind: "highlightAuthors" }),
      h("h3", { text: `Hide artists (${site2.name})` }),
      h("div", {
        class: "hint",
        text: "Posts by these artists are blurred out or removed, like hide tags. Empty by default."
      }),
      highlightEditor({ site: site2, ctx, kind: "hiddenAuthors" }),
      h("h3", { text: `Caption lines (${site2.name})` }),
      h("div", {
        class: "hint",
        text: 'How names show under the cards, one rule a line: "from = to" renames, "name =" leaves it out, "name*" shows any name containing it as that name, # starts a note. Tags, filters and searches keep the real names.'
      }),
      CAPTION_NS.map((ns) => field(ns[0].toUpperCase() + ns.slice(1), ruleBox(ns))),
      site2.capabilities?.apiKey ? [
        h("h3", { text: `API key (${site2.name})` }),
        h("div", { class: "hint" }, `${site2.name} answers its API only with a key. Without one, HQoL Booru reads the list pages and opens each post's page for its details, which is slower. Your user ID and key are on `, h("a", { href: site2.apiKeyHelp, target: "_blank", rel: "noopener", text: "your account's options page" }), ". They stay in this browser and go only to the site."),
        field("User ID", siteText("apiUser", { placeholder: "user_id" })),
        field("API key", siteText("apiKey", { placeholder: "api_key", type: "password" }))
      ] : null,
      h("h3", { text: "Network & cache" }),
      field("Forget post info not seen for (days)", number("galleryDays", 1, 365)),
      field("Max posts per site", number("galleryMax", 500, 2e5, 500), "Least recently seen are removed first."),
      field("Stored", cacheStats),
      field("Extra delay between requests (ms)", number("queueDelay", 0, 5e3, 50), "Raise this if the site starts refusing requests."),
      field("Keyboard shortcuts", check("shortcuts")),
      field("Debug logging", check("debug")),
      h("h3", { text: "Shortcuts" }),
      h("div", { class: "hint", text: "Click a box and press the key to use. Backspace removes it." }),
      SHORTCUTS.map(([action, label]) => field(label, keyInput(action))),
      h(
        "div",
        { class: "actions" },
        h("button", {
          class: "btn",
          text: "Clear cache",
          onclick: async () => {
            ctx.cache?.clearAll();
            await ctx.galleries?.clear();
            toast("Cache cleared");
            showStats();
          }
        }),
        h("button", {
          class: "btn",
          text: "Export",
          onclick: () => {
            const blob = new Blob([settings.export()], { type: "application/json" });
            const a = h("a", { href: URL.createObjectURL(blob), download: "hqolb-settings.json" });
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1e3);
          }
        }),
        h("button", { class: "btn", text: "Import", onclick: () => importFile.click() }),
        importFile,
        h("button", {
          class: "btn",
          text: "Reset all",
          onclick: () => {
            if (confirm("Reset all HQoL Booru settings?")) {
              settings.reset();
              close();
            }
          }
        }),
        h("span", { class: "grow" }),
        h("button", { class: "btn primary", text: "Close", onclick: close })
      )
    );
    const back = h("div", { class: "dialog-back", onclick: (e) => e.target === back && close() }, dialog);
    root2.body.append(back);
    return close;
  }

  // src/view/card.js
  var SIZES_PX = { s: 200, m: 260, l: 340 };
  var MAX_TALL = 1.6;
  var MAX_WIDE = 0.6;
  function createCard(item, { onRetry, onInfo, captionRules } = {}) {
    const img = h("img", { loading: "lazy", decoding: "async", alt: "", referrerpolicy: "no-referrer-when-downgrade" });
    const tl = h("div", { class: "ov tl" });
    const heartSlot = h("span", { class: "heart-slot" });
    const info = h("button", {
      class: "info",
      type: "button",
      text: "i",
      title: "Tags and details",
      "aria-label": "Tags and details",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        onInfo?.(current);
      }
    });
    const tr = h("div", { class: "ov tr" }, heartSlot, info);
    const bl = h("div", { class: "ov bl" });
    const br = h("div", { class: "ov br" });
    const state = h("div", { class: "state", hidden: true });
    const title = h("div", { class: "title cap" });
    const thumb = h("div", { class: "thumb" }, img, tl, tr, bl, br, state);
    const el = h("a", { class: "card", href: item.url, dataset: { id: item.id } }, thumb, title);
    let lastThumb = null;
    let altIndex = 0;
    let current = item;
    img.addEventListener("error", () => {
      const alts = current.thumbAlts || [];
      if (altIndex < alts.length) img.src = alts[altIndex++];
    });
    function update(it, cls) {
      current = it;
      el.href = it.url;
      clear(title);
      for (const line of captionLines(it, { rules: captionRules?.() || {} })) title.append(h("div", { class: ["cap-line", line.ns], text: line.text, title: line.names.join(", ") }));
      el.title = "";
      if (it.thumb !== lastThumb) {
        lastThumb = it.thumb;
        altIndex = 0;
        if (it.thumb) img.src = it.thumb;
        if (it.srcset) {
          img.sizes = `auto, ${SIZES_PX[cardSizeNow(settings.get("cardSize"))] || SIZES_PX.m}px`;
          img.srcset = it.srcset;
        }
      }
      if (it.w && it.h) {
        const r = it.h / it.w;
        thumb.style.aspectRatio = r > MAX_TALL ? `1 / ${MAX_TALL}` : r < MAX_WIDE ? `1 / ${MAX_WIDE}` : `${it.w} / ${it.h}`;
      }
      clear(tl);
      for (const w of cls.blocked) tl.append(highlightBadge(w, { hide: true }));
      for (const w of cls.highlights) {
        const on = cls.markedHighlights.includes(w);
        tl.append(highlightBadge(w, { off: !on }));
      }
      for (const name of cls.picked) tl.append(h("span", { class: "chip code", text: name }));
      clear(heartSlot);
      if (it.fav) heartSlot.append(h("span", { class: "heart", text: "♥", title: "In your favorites" }));
      const res = resClass(it.width, it.height);
      if (res) heartSlot.append(h("span", { class: ["chip", "res", `res-${res.toLowerCase()}`], text: res, title: `${it.width} × ${it.height}` }));
      clear(bl);
      if (it.rating) bl.append(h("span", { class: ["chip", "rating", `r-${it.rating}`], text: it.rating.toUpperCase(), title: RATINGS[it.rating] }));
      if (it.score != null) bl.append(h("span", { class: "chip score", text: `${it.score > 0 ? "+" : ""}${it.score}`, title: "Score" }));
      if (it.seen) bl.append(h("span", { class: "chip seen", text: `👁 ${it.seen}`, title: `You opened this post ${it.seen === 1 ? "once" : `${it.seen} times`}` }));
      clear(br);
      if (it.media === "video") {
        const d = fmtDuration(it.duration);
        br.append(h("span", { class: "chip media video", text: `▶ ${d || it.ext || "video"}`, title: it.sound === false ? "Video, no sound" : "Video" }));
        if (it.sound) br.append(h("span", { class: "chip media", text: "♪", title: "With sound" }));
      } else if (it.ext) {
        br.append(h("span", { class: ["chip", "media", it.media === "animated" && "anim"], text: it.ext.toUpperCase() }));
      }
      el.classList.toggle("hl", cls.highlighted);
      el.classList.toggle("blocked", cls.blocked.length > 0);
      el.classList.toggle("hidden", !cls.visible);
      if (it.status === "loading") {
        state.hidden = false;
        clear(state).append(h("span", { class: "spin" }), "Loading tags…");
      } else if (it.status === "error") {
        state.hidden = false;
        clear(state).append(
          h("span", { text: it.error || "Failed" }),
          h("button", {
            class: "retry",
            text: "Retry",
            onclick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              onRetry?.(it);
            }
          })
        );
      } else {
        state.hidden = true;
      }
    }
    return { el, update };
  }

  // src/view/flags.js
  var supported;
  function flagsSupported() {
    if (supported !== void 0) return supported;
    supported = false;
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 24;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.textBaseline = "top";
      g.font = '20px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Twemoji Mozilla", sans-serif';
      g.fillText(flagOf("ja"), 0, 0);
      const d = g.getImageData(0, 0, 24, 24).data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 100 && d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 90) {
          supported = true;
          break;
        }
      }
    } catch {
    }
    return supported;
  }
  function langName(lang) {
    const name = LANGUAGES[lang] || lang;
    const f = flagOf(lang);
    return f && flagsSupported() ? `${f} ${name}` : name;
  }

  // src/view/tooltip.js
  var NS_ORDER = ["artist", "copyright", "character", "general", "tag", "meta"];
  var Tooltip = class {
    constructor(shadow) {
      this.back = h("div", { class: "sheet-back", hidden: true, onclick: () => this.closeSheet() });
      this.el = h("div", { class: "tip", hidden: true });
      shadow.append(this.back, this.el);
      this.onKey = (e) => e.key === "Escape" && this.closeSheet();
      let startY = null;
      this.el.addEventListener("touchstart", (e) => startY = this.el.scrollTop <= 0 ? e.touches[0].clientY : null, { passive: true });
      this.el.addEventListener("touchend", (e) => {
        if (startY != null && e.changedTouches[0].clientY - startY > 60) this.closeSheet();
        startY = null;
      });
      this.timer = null;
      this.item = null;
      this.onMove = (e) => {
        this.last = [e.clientX, e.clientY];
        this.place(e.clientX, e.clientY);
      };
    }
    get isSheet() {
      return this.el.classList.contains("sheet");
    }
    /** Show `getInfo()`'s item as a bottom sheet (touch screens). */
    sheet(getInfo, onNeedInfo) {
      clearTimeout(this.timer);
      const { item } = getInfo();
      if (item.tags == null) onNeedInfo?.(item);
      this.el.classList.add("sheet");
      this.el.style.left = this.el.style.top = "";
      this.render(getInfo);
      this.el.hidden = false;
      this.back.hidden = false;
      this.el.scrollTop = 0;
      document.addEventListener("keydown", this.onKey);
    }
    closeSheet() {
      if (!this.isSheet) return;
      this.el.classList.remove("sheet");
      this.el.hidden = true;
      this.back.hidden = true;
      this.getInfo = null;
      document.removeEventListener("keydown", this.onKey);
    }
    /** Show for `item` after the hover delay. `getInfo` returns { item, cls }. */
    hover(cardEl, getInfo, onNeedInfo) {
      if (this.isSheet) return;
      clearTimeout(this.timer);
      this.card = cardEl;
      cardEl.addEventListener("mousemove", this.onMove);
      this.timer = setTimeout(() => {
        const { item } = getInfo();
        if (item.tags == null) onNeedInfo?.(item);
        this.render(getInfo);
        this.el.hidden = false;
        if (this.last) this.place(...this.last);
      }, settings.get("hoverDelay"));
    }
    leave(cardEl) {
      clearTimeout(this.timer);
      if (this.isSheet) return;
      cardEl.removeEventListener("mousemove", this.onMove);
      if (this.card === cardEl) {
        this.el.hidden = true;
        this.card = null;
        this.getInfo = null;
      }
    }
    /** Re-render if this item is showing (e.g. its tags just arrived). */
    refresh(id) {
      if (this.getInfo && !this.el.hidden && this.getInfo().item.id === id) {
        this.render(this.getInfo);
        if (this.last) this.place(...this.last);
      }
    }
    render(getInfo) {
      this.getInfo = getInfo;
      const { item, cls, isMarked, isHidden } = getInfo();
      clear(this.el);
      const preview = settings.get("hoverPreview") && item.thumb;
      this.el.classList.toggle("wide", !!preview);
      this.el.classList.toggle("landscape", !!preview && isLandscape(item.w, item.h));
      this.el.append(h("div", { class: "t", text: item.title || `#${item.id}` }));
      const side = h("div", { class: "side" });
      this.el.append(
        h(
          "div",
          { class: "cols" },
          preview ? h("img", {
            class: "preview",
            src: item.thumb,
            srcset: item.srcset || null,
            alt: "",
            // Size unknown until it loads (no w/h from the list): check then.
            onload: (e) => {
              const land = isLandscape(e.target.naturalWidth, e.target.naturalHeight);
              if (land === this.el.classList.contains("landscape")) return;
              this.el.classList.toggle("landscape", land);
              if (this.last) this.place(...this.last);
            }
          }) : null,
          side
        )
      );
      const meta = [
        item.width && item.height && `${item.width} × ${item.height}`,
        item.ext && item.ext.toUpperCase(),
        item.media === "video" && fmtDuration(item.duration),
        fmtSize(item.fileSize),
        item.rating && RATINGS[item.rating],
        item.score != null && `score ${item.score}`,
        item.favorites != null && `♥ ${item.favorites.toLocaleString()}`,
        item.fav && "in your favorites",
        item.language && langName(item.language)
      ].filter(Boolean);
      if (meta.length) side.append(h("div", { class: "meta", text: meta.join(" · ") }));
      if (item.tags == null) {
        side.append(h("div", { class: "muted", text: item.status === "error" ? `Couldn't load tags: ${item.error}` : "Loading tags…" }));
        return;
      }
      if (!item.tags.length) {
        side.append(h("div", { class: "muted", text: "No tags" }));
        return;
      }
      const hlNames = new Set([...cls.highlights, ...cls.blocked].map((w) => w.name));
      const groups = /* @__PURE__ */ new Map();
      for (const t of item.tags) {
        const ns = !t.ns || t.ns === "tags" ? "tag" : t.ns;
        if (!groups.has(ns)) groups.set(ns, []);
        groups.get(ns).push(t);
      }
      const order = [...groups.keys()].sort((a, b) => rank(a) - rank(b));
      if (cls.blocked.length) {
        side.append(h("div", { class: "ns-row" }, cls.blocked.map(
          (w) => h("span", { class: "tg hide", text: w.name, title: "Hide tag", style: w.color ? { "--hl": w.color, "--hl-fg": textOn(w.color) } : null })
        )));
      }
      if (cls.highlights.length) {
        side.append(h("div", { class: "ns-row" }, cls.highlights.map(
          (w) => h("span", { class: "tg hl", text: w.name, style: w.color ? { "--hl": w.color, "--hl-fg": textOn(w.color) } : null })
        )));
      }
      for (const ns of order) {
        const tags = groups.get(ns).filter((t) => !(PLAIN_NS.has(t.ns) && hlNames.has(t.name)));
        if (!tags.length) continue;
        tags.sort((a, b) => a.name.localeCompare(b.name));
        side.append(
          h(
            "div",
            { class: "ns-row" },
            h("span", { class: "ns-name", text: `${ns}:` }),
            tags.map((t) => h("span", { class: ["tg", isMarked?.(t) && "mark", isHidden?.(t) && "hide"], text: t.name }))
          )
        );
      }
    }
    place(x, y) {
      const el = this.el;
      if (this.isSheet) return;
      const pad = 14;
      const w = el.offsetWidth || (el.classList.contains("wide") ? 600 : 340);
      const hgt = el.offsetHeight || 200;
      let left = x + pad;
      let top = y + pad;
      if (left + w > innerWidth - 8) left = x - pad - w;
      if (top + hgt > innerHeight - 8) top = Math.max(8, innerHeight - 8 - hgt);
      el.style.left = `${Math.max(8, left)}px`;
      el.style.top = `${Math.max(8, top)}px`;
    }
  };
  function isLandscape(w, h2) {
    return w > 0 && h2 > 0 && w > h2 * 1.1;
  }
  function rank(ns) {
    const i = NS_ORDER.indexOf(ns);
    return i < 0 ? NS_ORDER.length : i;
  }

  // src/view/area.js
  var MODES = [
    ["all", "All", "▦", "All posts, ticked tags highlighted (h)"],
    ["only", "Only", "◎", "Only posts with a highlighted tag (o)"]
  ];
  var HIDE_MODES = {
    blur: ["Blur", "▒", "Posts with a hidden tag are blurred (x: remove them instead)"],
    remove: ["Remove", "⊘", "Posts with a hidden tag are removed (x: blur them instead)"]
  };
  var MAX_SUGGESTIONS = 12;
  var PANELS = {
    tags: {
      setting: "panelOpen",
      languages: true,
      authors: false,
      noun: "tag",
      hlTitle: "Highlight tags",
      hideTitle: "Hide tags",
      pickedTitle: "Tags",
      find: "Find a tag…",
      lists: (f) => [f.highlightTags, f.hiddenTags],
      keyOf: (name) => name,
      count: (counts, name) => nsCount(counts, PLAIN_NS, name),
      listedTag: (t, hl, hide) => PLAIN_NS.has(t.ns) && (hl.has(t.name) || hide.has(t.name))
    },
    authors: {
      setting: "authorPanelOpen",
      languages: false,
      authors: true,
      noun: "author",
      hlTitle: "Highlight authors",
      hideTitle: "Hide authors",
      pickedTitle: "Authors",
      find: "Find an author…",
      lists: (f) => [f.highlightAuthors, f.hiddenAuthors],
      keyOf: authorKey,
      count: (counts, name) => nsCount(counts, AUTHOR_NS, name),
      listedTag: (t, hl, hide) => AUTHOR_NS.has(t.ns) && (hl.has(t.name) || hide.has(t.name))
    }
  };
  function groupIcon() {
    return svg(
      "svg",
      { viewBox: "0 0 24 24", width: "16", height: "16", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
      svg("circle", { cx: "9", cy: "8", r: "3.5" }),
      svg("path", { d: "M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" }),
      svg("path", { d: "M16 4.6a3.5 3.5 0 0 1 0 6.8" }),
      svg("path", { d: "M18 13.8c2.1.8 3.5 3 3.5 6.2" })
    );
  }
  function tagIcon() {
    return svg(
      "svg",
      { viewBox: "0 0 24 24", width: "15", height: "15", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linejoin": "round", "aria-hidden": "true" },
      svg("path", { d: "M3 4.5V11l9.5 9.5a1.5 1.5 0 0 0 2.1 0l5.9-5.9a1.5 1.5 0 0 0 0-2.1L11 3H4.5A1.5 1.5 0 0 0 3 4.5Z" }),
      svg("circle", { cx: "7.5", cy: "7.5", r: "1.5", fill: "currentColor", stroke: "none" })
    );
  }
  var SORTS = [
    ["default", "Site order"],
    ["highlight-first", "Highlighted first"],
    ["fav-first", "Favorites first"],
    ["score-desc", "Highest score"],
    ["res-desc", "Largest size"],
    ["newest", "Newest"],
    ["duration-desc", "Longest video"]
  ];
  var AreaView = class {
    constructor({ area, store, filter, site: site2, actions, primary }) {
      this.area = area;
      this.store = store;
      this.filter = filter;
      this.site = site2;
      this.actions = actions;
      this.primary = primary;
      this.cards = /* @__PURE__ */ new Map();
      this.pstate = { tags: { query: "", sug: 0, keepFocus: false }, authors: { query: "", sug: 0, keepFocus: false } };
      this.panelKey = {};
      this.busy = false;
      const { host, shadow, body } = createRoot("area");
      this.host = host;
      this.shadow = shadow;
      this.tooltip = new Tooltip(shadow);
      this.errorBox = h("div", { class: "error-box", hidden: true });
      this.grid = h("div", { class: area.kind === "row" ? "row" : "grid" });
      this.empty = h("div", { class: "empty", text: "Loading…" });
      this.sentinel = h("div", { class: "sentinel" });
      this.footer = h("div", { class: "footer" });
      const wrap = h("div", { class: "area" });
      if (area.title) wrap.append(h("div", { class: "area-title" }, area.title, this.miniStats = h("span", { class: "stats" })));
      if (primary) {
        wrap.append(this.buildToolbar());
        this.panels = {
          tags: h("div", { class: "panel", hidden: !settings.get("panelOpen") }),
          authors: h("div", { class: "panel authors", hidden: !settings.get("authorPanelOpen") })
        };
        wrap.append(this.panels.tags, this.panels.authors);
      }
      wrap.append(this.errorBox, this.empty, this.grid);
      if (area.paginate) wrap.append(this.footer, this.sentinel);
      body.append(wrap);
      this.visObserver = new IntersectionObserver((entries) => this.onVisible(entries), { rootMargin: "300px 0px" });
      this.endObserver = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) this.actions.onReachEnd?.();
      }, { rootMargin: "800px 0px" });
      if (area.paginate) this.endObserver.observe(this.sentinel);
      this.unsubs = [
        store.on("add", (items) => this.onAdd(items)),
        store.on("update", (it) => this.onUpdate(it)),
        filter.on("change", () => {
          this.refreshAll();
          this.syncToolbar();
        }),
        settings.on("change", ({ key }) => {
          applyTheme(this.host);
          if (key === "sort" || key === "*") this.applySort();
          if (key === `sites.${this.site.id}.captionRules` || key === "showTitle") this.refreshAll();
        })
      ];
      const onResize = () => {
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => applyTheme(this.host), 150);
      };
      addEventListener("resize", onResize);
      this.unsubs.push(() => removeEventListener("resize", onResize));
      this.shadow.addEventListener("mouseover", (e) => this.onHover(e));
      this.shadow.addEventListener("mouseout", (e) => this.onLeave(e));
    }
    destroy() {
      this.unsubs.forEach((u) => u());
      if (this.onDocDown) {
        document.removeEventListener("pointerdown", this.onDocDown, true);
        document.removeEventListener("keydown", this.onDocKey, true);
      }
      this.visObserver.disconnect();
      this.endObserver.disconnect();
      this.host.remove();
    }
    // ---------- toolbar ----------
    // One row on every screen. The area is a size container: as it narrows, the
    // stats get short, the extras (pages per load, settings, site view)
    // move into the ⋯ menu, and then the labels go, leaving each button's icon,
    // the same one it shows beside its label on wide screens (styles.css).
    buildToolbar() {
      const paginate = this.area.paginate;
      this.modeBtns = MODES.map(
        ([m, label, icon, title]) => h(
          "button",
          { title, "aria-label": label, onclick: () => this.actions.setMode(m) },
          h("span", { class: "ic", text: icon }),
          h("span", { class: "lbl", text: label })
        )
      );
      this.hideBtn = h(
        "button",
        { class: "btn hidemode", onclick: () => this.actions.toggleHideMode() },
        this.hideIc = h("span", { class: "ic" }),
        this.hideLbl = h("span", { class: "lbl" })
      );
      this.statsEl = h("span", { class: "stats full" });
      this.statsShort = h("span", { class: "stats short", title: "Shown / loaded" });
      this.progress = h("div", { class: "progress", hidden: true }, this.progressBar = h("i"));
      this.tagCount = h("b", { class: "count" });
      this.panelBtn = h(
        "button",
        { class: "btn tagsbtn", title: "Tag panel (t)", "aria-label": "Tags", onclick: () => this.togglePanel() },
        h("span", { class: "ic" }, tagIcon()),
        h("span", { class: "lbl", text: "Tags" }),
        this.tagCount
      );
      this.authorCount = h("b", { class: "count" });
      this.authorBtn = h(
        "button",
        { class: "btn tagsbtn", title: "Author panel: artists, groups, circles (a)", "aria-label": "Authors", onclick: () => this.togglePanel(void 0, "authors") },
        h("span", { class: "ic" }, groupIcon()),
        h("span", { class: "lbl", text: "Authors" }),
        this.authorCount
      );
      const sortSelect = () => h(
        "select",
        { title: "Sort the loaded posts", "aria-label": "Sort", onchange: (e) => settings.set("sort", e.target.value) },
        SORTS.map(([v, label]) => h("option", { value: v, text: label, selected: settings.get("sort") === v }))
      );
      this.sortSel = sortSelect();
      this.menuSort = sortSelect();
      const sort = h("label", { class: "btn sort" }, h("span", { class: "ic", text: "⇅" }), this.sortSel);
      const pages = () => parseInt(this.loadInput.value, 10) || 1;
      const syncPages = (from, to) => to.value = from.value;
      this.loadInput = h("input", { class: "num", type: "number", min: "1", value: "1", title: "Pages to load", oninput: () => syncPages(this.loadInput, this.menuPages) });
      this.menuPages = h("input", { class: "num", type: "number", min: "1", value: "1", oninput: () => syncPages(this.menuPages, this.loadInput) });
      this.loadBtn = h(
        "button",
        { class: "btn load", title: "Load more pages (l)", onclick: () => this.actions.loadMore(pages()) },
        h("span", { class: "ic", text: "+" }),
        h("span", { class: "lbl", text: "Load more" })
      );
      const settingsBtn = () => h("button", { class: "btn icon", text: "⚙", title: "Settings (s)", onclick: () => {
        this.closeMenu();
        this.actions.openSettings();
      } });
      const viewBtn = () => h("button", { class: "btn icon", text: "⇄", title: "Switch to the site's own view (v)", onclick: () => {
        this.closeMenu();
        this.actions.toggleView();
      } });
      this.menu = h(
        "div",
        { class: "menu", hidden: true },
        h("div", { class: "menu-head" }, h("span", { class: "brand", text: "HQoL Booru – Your QoL Booru Tools" }), this.menuStats = h("span", { class: "stats" })),
        paginate ? h("label", { class: "menu-row" }, "Pages per load", this.menuPages) : null,
        h("label", { class: "menu-row sort-row" }, "Sort", this.menuSort),
        h("button", { class: "menu-row item", onclick: () => {
          this.closeMenu();
          this.actions.openSettings();
        } }, h("span", { text: "⚙" }), "Settings", h("kbd", { text: "s" })),
        h("button", { class: "menu-row item", onclick: () => {
          this.closeMenu();
          this.actions.toggleView();
        } }, h("span", { text: "⇄" }), "Site's own view", h("kbd", { text: "v" }))
      );
      this.menuBtn = h("button", { class: "btn icon more", text: "⋯", title: "More", "aria-haspopup": "menu", onclick: () => this.toggleMenu() });
      const bar = h(
        "div",
        { class: "toolbar" },
        h("span", { class: "brand", text: "HQoL Booru", title: "HQoL Booru – Your QoL Booru Tools" }),
        h("div", { class: "seg" }, this.modeBtns),
        this.hideBtn,
        this.panelBtn,
        this.authorBtn,
        sort,
        h("span", { class: "sep wide" }),
        this.statsEl,
        h("span", { class: "grow" }),
        this.statsShort,
        this.progress,
        paginate ? [h("span", { class: "wide" }, this.loadInput), this.loadBtn] : null,
        h("span", { class: "sep wide" }),
        h("span", { class: "wide" }, settingsBtn()),
        h("span", { class: "wide" }, viewBtn()),
        this.menuBtn,
        this.menu
      );
      this.onDocDown = (e) => {
        if (!this.menu.hidden && !e.composedPath().some((el) => el === this.menu || el === this.menuBtn)) this.closeMenu();
      };
      this.onDocKey = (e) => {
        if (e.key === "Escape" && !this.menu.hidden) this.closeMenu();
      };
      document.addEventListener("pointerdown", this.onDocDown, true);
      document.addEventListener("keydown", this.onDocKey, true);
      this.syncToolbar();
      return bar;
    }
    toggleMenu(force) {
      if (!this.menu) return;
      this.menu.hidden = force != null ? !force : !this.menu.hidden;
      this.menuBtn.classList.toggle("on", !this.menu.hidden);
    }
    closeMenu() {
      this.toggleMenu(false);
    }
    syncToolbar() {
      if (!this.primary) return;
      this.modeBtns.forEach((b, i) => b.classList.toggle("on", MODES[i][0] === this.filter.mode));
      const [label, icon, title] = HIDE_MODES[this.filter.hideMode];
      this.hideLbl.textContent = label;
      this.hideIc.textContent = icon;
      this.hideBtn.title = title;
      this.hideBtn.setAttribute("aria-label", `Hidden posts: ${label}`);
      this.hideBtn.classList.toggle("on", this.filter.hideMode === "remove");
      this.panelBtn.classList.toggle("on", !this.panels?.tags.hidden);
      this.authorBtn.classList.toggle("on", !this.panels?.authors.hidden);
      const keys = [...this.filter.marked, ...this.filter.hidden];
      const authors = keys.filter(isAuthorKey).length;
      for (const [el, n] of [[this.tagCount, keys.length - authors], [this.authorCount, authors]]) {
        el.textContent = n ? String(n) : "";
        el.hidden = !n;
      }
      const remaining = this.store.pageMax - this.store.pageLoaded;
      if (this.area.paginate) {
        this.loadBtn.disabled = this.busy || remaining <= 0;
        for (const input of [this.loadInput, this.menuPages]) {
          input.max = String(Math.max(1, remaining));
          input.disabled = remaining <= 0;
        }
      }
    }
    togglePanel(force, kind = "tags") {
      const panel = this.panels?.[kind];
      if (!panel) return;
      panel.hidden = force != null ? !force : !panel.hidden;
      settings.set(PANELS[kind].setting, !panel.hidden);
      if (!panel.hidden) this.renderPanel(kind);
      this.syncToolbar();
    }
    // ---------- panels ----------
    // Two panels, Tags and Authors, drawn by one renderer from PANELS; both can
    // be open (Tags above Authors).
    schedulePanel() {
      clearTimeout(this.panelTimer);
      this.panelTimer = setTimeout(() => {
        for (const kind of Object.keys(PANELS)) if (this.panelKey[kind] !== this.panelStateKey()) this.renderPanel(kind);
      }, 150);
    }
    /** Ids of the cards shown, in the order shown (sort and filters applied). */
    visibleIds() {
      const cards = [...this.grid.children].filter((el) => el.classList.contains("card") && !el.classList.contains("hidden"));
      const pos = new Map(cards.map((el, i) => [el, i]));
      const ord = (el) => el.style.order === "" ? 0 : Number(el.style.order);
      cards.sort((a, b) => ord(a) - ord(b) || pos.get(a) - pos.get(b));
      return cards.map((el) => el.dataset.id);
    }
    /** The site's caption rules, parsed once per change of the setting. */
    captionRules() {
      const raw = settings.site(this.site.id).captionRules || {};
      const key = JSON.stringify(raw);
      if (key !== this._rulesKey) {
        this._rulesKey = key;
        this._rules = Object.fromEntries(Object.entries(raw).map(([ns, text]) => [ns, parseRules(text)]));
      }
      return this._rules;
    }
    panelStateKey() {
      return `${this.store.rev}:${this.filter.rev}`;
    }
    /** Render one panel, or every open one. */
    renderPanel(kind) {
      if (!kind) return Object.keys(PANELS).forEach((k) => this.renderPanel(k));
      const panel = this.panels?.[kind];
      if (!panel || panel.hidden) return;
      const P = PANELS[kind];
      const st = this.pstate[kind];
      this.panelKey[kind] = this.panelStateKey();
      const active = this.shadow.activeElement;
      const focused = active?.classList.contains("search") && panel.contains(active);
      clear(panel);
      const counts = this.store.tagCounts();
      const f = this.filter;
      if (P.languages) {
        const group = (field, setName, title, labels, order) => {
          const counts2 = this.store.fieldCounts(field);
          const values = order.filter((v) => counts2.has(v));
          if (!values.length) return null;
          const set = f[setName];
          return h(
            "div",
            null,
            h(
              "div",
              { class: "group-head" },
              title,
              h("span", { class: "muted", text: set.size ? "" : "(all shown)" }),
              h("span", { class: "grow" }),
              set.size ? h("button", { class: "link", text: "Show all", onclick: () => {
                set.clear();
                f.emit("change", { what: setName });
              } }) : null
            ),
            h("div", { class: "tags" }, values.map((v) => this.tagChip({ label: labels[v], count: counts2.get(v), on: set.has(v), onchange: (on) => f.toggleIn(setName, v, on) })))
          );
        };
        const rg = group("rating", "ratings", "Rating", RATINGS, ["g", "s", "q", "e"]);
        const md = group("media", "media", "Type", { image: "Image", animated: "Animated", video: "Video" }, ["image", "animated", "video"]);
        if (rg) panel.append(rg);
        if (md) panel.append(md);
      }
      if (P.languages && this.site.capabilities?.language) {
        const langs = [...this.store.languageCounts()].sort((a, b) => b[1] - a[1]);
        if (langs.length) {
          panel.append(
            h(
              "div",
              null,
              h(
                "div",
                { class: "group-head" },
                "Language",
                h("span", { class: "muted", text: f.languages.size ? "" : "(all shown)" }),
                h("span", { class: "grow" }),
                f.languages.size ? h("button", { class: "link", text: "Show all", onclick: () => {
                  f.languages.clear();
                  f.emit("change", { what: "languages" });
                } }) : null
              ),
              h(
                "div",
                { class: "tags" },
                langs.map(
                  ([code, n]) => this.tagChip({
                    label: langName(code),
                    count: n,
                    on: f.languages.has(code),
                    onchange: (on) => f.toggleLanguage(code, on)
                  })
                )
              )
            )
          );
        }
      }
      const listGroup = (title, entries, hide) => {
        const keys = entries.map((w) => P.keyOf(w.name));
        const set = hide ? f.hidden : f.marked;
        const setAll = (on) => hide ? f.setHidden(keys, on) : f.setTags(keys, on);
        return h(
          "div",
          null,
          h(
            "div",
            { class: "group-head" },
            title,
            keys.length ? null : h("span", { class: "muted", text: "(none: add them in settings)" }),
            h("span", { class: "grow" }),
            keys.length ? h("button", { class: "link", text: "All", onclick: () => setAll(true) }) : null,
            keys.length ? h("button", { class: "link", text: "None", onclick: () => setAll(false) }) : null
          ),
          h(
            "div",
            { class: "tags" },
            entries.map(
              (w) => this.tagChip({
                // Name only when the badge reads differently ("ntr" → netorare).
                label: shownAs(w) === w.name ? "" : w.name,
                badge: highlightBadge(w, { hide }),
                count: P.count(counts, w.name),
                on: set.has(P.keyOf(w.name)),
                hl: true,
                onchange: (on) => hide ? f.toggleHidden(P.keyOf(w.name), on) : f.toggleTag(P.keyOf(w.name), on)
              })
            )
          )
        );
      };
      const [hlList, hideList] = P.lists(f);
      panel.append(listGroup(P.hlTitle, hlList, false), listGroup(P.hideTitle, hideList, true));
      const hlSet = new Set(hlList.map((w) => P.keyOf(w.name)));
      const hideSet = new Set(hideList.map((w) => P.keyOf(w.name)));
      const mine = (key) => isAuthorKey(key) === P.authors;
      const listedTag = (c) => P.listedTag(c.tag, new Set(hlList.map((w) => w.name)), new Set(hideList.map((w) => w.name)));
      const picked = [
        ...[...f.marked].filter((k) => mine(k) && !hlSet.has(k)).map((key) => ({ key, hide: false })),
        ...[...f.hidden].filter((k) => mine(k) && !hideSet.has(k)).map((key) => ({ key, hide: true }))
      ].sort((a, b) => a.key.localeCompare(b.key));
      const q = st.query.trim().toLowerCase();
      let sugs = [];
      if (q) {
        sugs = [...counts.values()].filter((c) => mine(c.key) && !f.marked.has(c.key) && !f.hidden.has(c.key) && !listedTag(c)).map((c) => ({ c, at: c.tag.name.startsWith(q) || c.key.startsWith(q) ? 0 : c.key.includes(q) ? 1 : -1 })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at || b.c.count - a.c.count || a.c.key.localeCompare(b.c.key)).slice(0, MAX_SUGGESTIONS).map((x) => x.c);
      }
      st.sug = Math.min(st.sug || 0, Math.max(0, sugs.length - 1));
      const add = (key, hide = false) => {
        st.query = "";
        st.sug = 0;
        st.keepFocus = true;
        hide ? f.toggleHidden(key, true) : f.toggleTag(key, true);
        this.renderPanel(kind);
      };
      const search = h("input", {
        class: "search",
        type: "search",
        placeholder: P.find,
        title: `Enter: highlight the ${P.noun}. Shift+Enter: hide posts with it`,
        autocomplete: "off",
        value: st.query,
        oninput: (e) => {
          st.query = e.target.value;
          st.sug = 0;
          this.renderPanel(kind);
        },
        onkeydown: (e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!sugs.length) return;
            st.sug = (st.sug + (e.key === "ArrowDown" ? 1 : -1) + sugs.length) % sugs.length;
            this.renderPanel(kind);
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (sugs[st.sug]) add(sugs[st.sug].key, e.shiftKey);
          } else if (e.key === "Escape") {
            e.stopPropagation();
            st.query = "";
            this.renderPanel(kind);
          }
        }
      });
      const nsOf = (key) => {
        const i = key.indexOf(":");
        return i > 0 ? [key.slice(0, i), key.slice(i + 1)] : [null, key];
      };
      panel.append(
        h(
          "div",
          null,
          h(
            "div",
            { class: "group-head" },
            P.pickedTitle,
            h("span", { class: "muted", text: picked.length ? "" : "(none picked)" }),
            h("span", { class: "grow" }),
            picked.length ? h("button", {
              class: "link",
              text: "Clear",
              onclick: () => {
                f.setTags(picked.filter((p) => !p.hide).map((p) => p.key), false);
                f.setHidden(picked.filter((p) => p.hide).map((p) => p.key), false);
              }
            }) : null
          ),
          h(
            "div",
            { class: "tags picked" },
            picked.map(({ key, hide }) => {
              const [ns, name] = nsOf(key);
              const n = counts.get(key)?.count;
              const flip = () => hide ? f.toggleTag(key, true) : f.toggleHidden(key, true);
              return h(
                "span",
                {
                  class: ["tag on pill", hide && "hide"],
                  role: "button",
                  tabindex: "0",
                  title: hide ? `Hidden: ${key}. Click to highlight it instead` : `Highlighted: ${key}. Click to hide it instead`,
                  onclick: flip,
                  onkeydown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), flip())
                },
                hide ? h("span", { class: "ic", text: "⊘" }) : null,
                ns ? h("span", { class: "ns", text: `${ns}:` }) : null,
                h("span", { class: "name", text: name }),
                n != null ? h("span", { class: "count", text: String(n) }) : null,
                h("button", {
                  class: "x",
                  text: "×",
                  title: `Remove ${key}`,
                  "aria-label": `Remove ${key}`,
                  onclick: (e) => {
                    e.stopPropagation();
                    hide ? f.toggleHidden(key, false) : f.toggleTag(key, false);
                  }
                })
              );
            }),
            h(
              "div",
              { class: "finder" },
              search,
              q ? h(
                "div",
                { class: "sugs", role: "listbox" },
                sugs.length ? sugs.map(
                  (c, i) => h(
                    "div",
                    {
                      class: ["sug", i === st.sug && "sel"],
                      role: "option",
                      onmousedown: (e) => {
                        e.preventDefault();
                        add(c.key);
                      },
                      // mousemove, not mouseenter: a list opening under a resting pointer must not move the selection.
                      onmousemove: () => {
                        if (st.sug === i) return;
                        st.sug = i;
                        panel.querySelectorAll(".sug").forEach((el, j) => el.classList.toggle("sel", j === i));
                      }
                    },
                    c.tag.ns !== "tag" ? h("span", { class: "ns", text: `${c.tag.ns}:` }) : null,
                    h("span", { class: "name", text: c.tag.name }),
                    h("span", { class: "count", text: String(c.count) }),
                    h("button", {
                      class: "sug-hide",
                      text: "⊘",
                      title: "Hide posts with this (Shift+Enter)",
                      "aria-label": `Hide ${c.key}`,
                      onmousedown: (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        add(c.key, true);
                      }
                    })
                  )
                ) : h("div", { class: "sug none", text: counts.size ? `No ${P.noun} matches` : `${P.pickedTitle} appear as posts load` })
              ) : null
            )
          )
        )
      );
      if (focused || st.keepFocus) {
        st.keepFocus = false;
        search.focus();
        search.setSelectionRange(search.value.length, search.value.length);
      }
    }
    tagChip({ ns, label, badge, count, on, hl, onchange }) {
      const box = h("input", { type: "checkbox", checked: on, onchange: (e) => onchange(e.target.checked) });
      return h(
        "label",
        { class: ["tag", on && "on", hl && "hl"] },
        box,
        ns ? h("span", { class: "ns", text: `${ns}:` }) : null,
        badge || null,
        label ? h("span", { class: "name", text: label }) : null,
        count != null ? h("span", { class: "count", text: String(count) }) : null
      );
    }
    // ---------- grid ----------
    info(item) {
      return { item, cls: this.filter.classify(item), isMarked: (t) => this.filter.isMarked(t), isHidden: (t) => this.filter.isHidden(t) };
    }
    onAdd(items) {
      const frag = document.createDocumentFragment();
      for (const it of items) {
        const card = createCard(it, { onRetry: (x) => this.actions.retry(x), onInfo: (x) => this.openSheet(x.id), captionRules: () => this.captionRules() });
        card.el.addEventListener("click", (e) => {
          if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.defaultPrevented) return;
          if (this.actions.open?.(card.el.dataset.id)) e.preventDefault();
        });
        card.update(it, this.filter.classify(it));
        this.cards.set(it.id, card);
        frag.append(card.el);
        this.visObserver.observe(card.el);
      }
      this.grid.append(frag);
      this.applySort();
      this.afterChange();
    }
    onUpdate(it) {
      const card = this.cards.get(it.id);
      if (card) card.update(it, this.filter.classify(it));
      if (settings.get("sort") !== "default") this.applySort();
      this.tooltip.refresh(it.id);
      this.afterChange();
    }
    /** Sort with CSS `order`, so cards never move in the DOM. */
    applySort() {
      clearTimeout(this.sortTimer);
      this.sortTimer = setTimeout(() => {
        const mode = settings.get("sort");
        const list = this.store.list();
        if (this.sortSel) this.sortSel.value = this.menuSort.value = mode;
        const idx = new Map(list.map((it, i) => [it.id, i]));
        const key = {
          default: () => 0,
          "highlight-first": (it) => this.filter.classify(it).highlighted ? 0 : 1,
          "fav-first": (it) => it.fav ? 0 : 1,
          "score-desc": (it) => -(it.score ?? -1e9),
          "res-desc": (it) => -((it.width || 0) * (it.height || 0)),
          newest: (it) => -(Number(it.id) || 0),
          "duration-desc": (it) => -(it.media === "video" ? it.duration || 0.1 : 0)
        }[mode] || (() => 0);
        const sorted = [...list].sort((a, b) => key(a) - key(b) || idx.get(a.id) - idx.get(b.id));
        sorted.forEach((it, i) => {
          const c = this.cards.get(it.id);
          if (c) c.el.style.order = mode === "default" ? "" : String(i);
        });
      }, 50);
    }
    refreshAll() {
      this.applySort();
      for (const it of this.store.list()) this.cards.get(it.id)?.update(it, this.filter.classify(it));
      this.syncToolbar();
      this.afterChange(true);
    }
    afterChange(panelNow = false) {
      this.empty.hidden = this.store.order.length > 0 || this.busy;
      if (!this.store.order.length && !this.busy) this.empty.textContent = "Nothing here.";
      clearTimeout(this.statsTimer);
      this.statsTimer = setTimeout(() => this.renderStats(), 60);
      if (panelNow) this.renderPanel();
      else this.schedulePanel();
    }
    setBusy(busy, label) {
      this.busy = busy;
      if (busy && !this.store.order.length) {
        this.empty.hidden = false;
        this.empty.textContent = label || "Loading…";
      }
      this.syncToolbar();
      this.renderFooter();
      this.afterChange();
    }
    setError(msg) {
      this.errorBox.hidden = !msg;
      this.errorBox.textContent = msg || "";
    }
    setProgress(done2, total) {
      if (!this.progress) return;
      this.progress.hidden = !total || done2 >= total;
      this.progressBar.style.width = total ? `${Math.round(done2 / total * 100)}%` : "0";
      this.progress.title = `Tags: ${done2} / ${total}`;
    }
    renderStats() {
      let shown = 0, hidden = 0, blurred = 0, pending = 0, failed = 0;
      for (const it of this.store.items.values()) {
        const c = this.filter.classify(it);
        if (c.visible) shown++;
        else hidden++;
        if (c.visible && c.blocked.length) blurred++;
        if (it.tags == null) it.status === "error" ? failed++ : pending++;
      }
      const s = this.store;
      const pages = s.pageLoaded > s.pageFirst ? `${s.pageFirst}–${s.pageLoaded}` : `${s.pageLoaded}`;
      const parts = [
        ["Shown", shown],
        ["Hidden", hidden],
        ...blurred ? [["Blurred", blurred]] : []
      ];
      const el = this.statsEl || this.miniStats;
      if (!el) return;
      clear(el);
      if (!this.primary) {
        el.textContent = `${shown} shown${hidden ? `, ${hidden} hidden` : ""}`;
        return;
      }
      parts.forEach(([k, v], i) => el.append(i ? " · " : "", `${k} `, h("b", { text: String(v) })));
      if (this.area.paginate) el.append(" · Page ", h("b", { text: pages }), ` of ${s.pageMax}`);
      if (pending) el.append(" · ", h("span", { text: `${pending} loading` }));
      if (failed) el.append(" · ", h("span", { class: "bad", text: `${failed} failed` }));
      const short = this.statsShort;
      if (short) {
        clear(short);
        short.append(h("b", { text: String(shown) }), `/${shown + hidden}`);
        if (failed) short.append(" ", h("span", { class: "bad", text: `${failed}✕` }));
        short.title = el.title = el.textContent;
        this.menuStats.textContent = el.textContent;
      }
    }
    renderFooter() {
      if (!this.area.paginate) return;
      clear(this.footer);
      const s = this.store;
      const remaining = s.pageMax - s.pageLoaded;
      if (this.busy) this.footer.append(h("span", { class: "spin" }), "Loading…");
      else if (remaining > 0) {
        this.footer.append(
          h("button", { class: "btn primary", text: `Load page ${s.pageLoaded + 1}`, onclick: () => this.actions.loadMore(1) }),
          h("span", { class: "muted", text: `${remaining} more page${remaining > 1 ? "s" : ""}` })
        );
      } else if (s.order.length) this.footer.append(h("span", { class: "muted", text: "End of the list" }));
      const href = this.site.pageHref;
      if (href && !this.busy) {
        if (s.pageFirst > 1) this.footer.prepend(h("a", { class: "btn ghost", href: href(location, s.pageFirst - 1), text: `← Page ${s.pageFirst - 1}` }));
        if (remaining > 0) this.footer.append(h("a", { class: "btn ghost", href: href(location, s.pageLoaded + 1), text: `Go to page ${s.pageLoaded + 1} →`, title: "Open the next page instead of adding it here" }));
      }
    }
    onVisible(entries) {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const id = e.target.dataset.id;
        const it = this.store.items.get(id);
        if (it && it.tags == null && it.status !== "error") this.actions.needInfo(it, 30);
      }
    }
    /** Touch screens: the info button shows the tooltip's content as a bottom sheet. */
    openSheet(id) {
      this.tooltip.sheet(
        () => this.info(this.store.items.get(id) || { id, title: "", tags: [] }),
        (it) => this.actions.needInfo(it, 100)
      );
    }
    onHover(e) {
      if (NO_HOVER()) return;
      const card = e.target.closest?.(".card");
      if (!card || card === this.hoverCard) return;
      if (this.hoverCard) this.tooltip.leave(this.hoverCard);
      this.hoverCard = card;
      const id = card.dataset.id;
      this.tooltip.hover(
        card,
        () => this.info(this.store.items.get(id) || { id, title: "", tags: [] }),
        (it) => this.actions.needInfo(it, 100)
      );
    }
    onLeave(e) {
      const card = e.target.closest?.(".card");
      if (!card || card.contains(e.relatedTarget)) return;
      this.tooltip.leave(card);
      if (this.hoverCard === card) this.hoverCard = null;
    }
  };
  var NO_HOVER = () => matchMedia("(hover: none)").matches;
  function nsCount(counts, nsSet, name) {
    let n = 0;
    for (const c of counts.values()) if (nsSet.has(c.tag.ns) && c.tag.name === name) n += c.count;
    return n;
  }

  // src/core/probe.js
  var TIMEOUT_MS = 2e4;
  function probeDuration(url, { timeout = TIMEOUT_MS } = {}) {
    return new Promise((resolve) => {
      const v = document.createElement("video");
      let done2 = false;
      const finish = (d) => {
        if (done2) return;
        done2 = true;
        clearTimeout(timer);
        v.removeAttribute("src");
        v.load();
        resolve(Number.isFinite(d) && d > 0 ? d : null);
      };
      const timer = setTimeout(() => finish(null), timeout);
      v.preload = "metadata";
      v.muted = true;
      v.onloadedmetadata = () => finish(v.duration);
      v.onerror = () => finish(null);
      v.src = url;
    });
  }

  // src/features/post.js
  var LIST_KEY = "lastList";
  var LIST_TTL = 6 * 3600 * 1e3;
  var MEDIA_SEL = "video#gelcomVideoPlayer, video#image, #image, .image-container video, .image-container img";
  function rememberList(app, ids) {
    if (!ids.length) return;
    app.cache?.set(LIST_KEY, { url: location.pathname + location.search, ids }, LIST_TTL);
  }
  function onPostPage(app, route) {
    const { site: site2 } = app;
    const id = String(route.galleryId);
    let dead = false;
    const cleanups = [];
    const media = () => document.querySelector(MEDIA_SEL);
    const FIT = { maxWidth: "95vw", maxHeight: "95vh", width: "auto", height: "auto", objectFit: "contain" };
    let fitted = false;
    const fit = (el2, on) => {
      fitted = on;
      for (const [k, v] of Object.entries(FIT)) el2.style[k] = on ? v : "";
    };
    const setUp = (el2) => {
      if (!el2 || el2.dataset.hqolb) return;
      el2.dataset.hqolb = "1";
      if (settings.get("postFit")) fit(el2, true);
      const video = el2 instanceof HTMLVideoElement ? el2 : el2.querySelector("video");
      if (video) {
        video.volume = Math.max(0, Math.min(1, (Number(settings.get("videoVolume")) || 0) / 100));
        video.loop = !!settings.get("videoLoop");
        if (settings.get("videoAutoplay") && video.paused) video.play().catch(() => {
        });
      }
      if (settings.get("postScroll")) {
        const scroll = () => !dead && window.scrollTo({ top: window.scrollY + el2.getBoundingClientRect().top - 2 });
        scroll();
        (video || el2).addEventListener(video ? "loadedmetadata" : "load", scroll, { once: true });
      }
    };
    const fallback = () => {
      if (media() || !site2.parseGalleryPage) return;
      const info = site2.parseGalleryPage(document);
      if (!info?.file) return;
      const where = document.querySelector("#fit-screen, .image-container, #image-container, #right-col, #content, main");
      if (!where) return;
      const el2 = info.media === "video" ? h("video", { id: "hqolb-media", src: info.file, controls: true, playsinline: true }) : h("img", { id: "hqolb-media", src: info.file, alt: "" });
      where.prepend(el2);
      log.debug("post: added the file the page didn't show");
      setUp(el2);
    };
    const el = media();
    if (el) setUp(el);
    else {
      const t = setTimeout(() => media() ? setUp(media()) : fallback(), 1500);
      cleanups.push(() => clearTimeout(t));
    }
    const gap = Math.max(0, Number(settings.get("seenHours")) || 0) * 3600 * 1e3;
    app.seen?.visit(id, gap).catch((e) => log.debug("seen failed", e));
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
      if (at >= 0 && (is("next") || e.key === "ArrowRight") && at + 1 < list.ids.length) to = site2.postHref?.(list.ids[at + 1]);
      else if (at >= 0 && (is("prev") || e.key === "ArrowLeft") && at > 0) to = site2.postHref?.(list.ids[at - 1]);
      else if (is("back")) to = list?.url || null;
      else if (is("lbFit") && media()) {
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
      }
    };
  }

  // src/features/area.js
  var NOT_INFO = /* @__PURE__ */ new Set(["fav", "status", "error", "seen", "id"]);
  var infoOf = (it) => Object.fromEntries(Object.entries(it).filter(([k]) => !NOT_INFO.has(k)));
  var HIDDEN = "data-hqolb-hidden";
  var WIDE = "data-hqolb-wide";
  var GROW = "data-hqolb-grow";
  var AreaController = class {
    constructor(ctx, route, area, { primary, restore }) {
      this.ctx = ctx;
      this.route = route;
      this.area = area;
      this.primary = primary;
      this.restore = restore;
      this.store = new AreaStore();
      this.store.pageFirst = this.store.pageLoaded = this.store.pageMax = area.page || 1;
      this.inflight = /* @__PURE__ */ new Set();
      this.infoTotal = 0;
      this.infoDone = 0;
      this.hiddenEls = /* @__PURE__ */ new Set();
      this.wideEls = /* @__PURE__ */ new Set();
      this.dead = false;
    }
    resolveContainer() {
      const c = this.area.container;
      return typeof c === "function" ? c(document) : document.querySelector(c);
    }
    async mount() {
      let container = this.resolveContainer();
      if (!container && typeof this.area.container === "string") container = await waitFor(this.area.container, { timeout: 8e3 });
      if (this.dead) return false;
      if (!container) {
        log.debug("no container for area", this.area.key);
        return false;
      }
      const { ctx, store } = this;
      this.view = new AreaView({
        area: this.area,
        store,
        filter: ctx.filter,
        site: ctx.site,
        primary: this.primary,
        actions: {
          setMode: (m) => {
            ctx.filter.setMode(m);
            settings.set("mode", m);
          },
          toggleHideMode: () => ctx.toggleHideMode(),
          loadMore: (n) => this.loadMore(n),
          retry: (it) => this.needInfo(it, 100, true),
          needInfo: (it, p) => this.needInfo(it, p),
          onReachEnd: () => settings.get("infiniteScroll") && !this.view.busy && this.loadMore(1),
          openSettings: () => ctx.openSettings(),
          toggleView: () => ctx.toggleView(),
          open: (id) => ctx.openLightbox?.(this, id)
        }
      });
      this.place(container);
      this.keepAlive = setInterval(() => this.place(), 700);
      this.unsubs = [
        ctx.filter.on("change", () => this.primary && ctx.saveView()),
        // The list shown, for ← / → on the post pages opened from it.
        ...this.primary ? [store.on("add", () => this.saveList()), ctx.filter.on("change", () => this.saveList())] : [],
        ctx.events.on("favs", () => this.applyFavs()),
        ...ctx.seen ? [ctx.seen.on("change", (c) => this.applySeen(c))] : [],
        settings.on("change", ({ key }) => (key === "showSeen" || key === "*") && ctx.seen && this.applySeen({ all: true }))
      ];
      await this.loadPage(this.store.pageLoaded, true);
      const want = this.restore?.p;
      if (this.area.paginate && want > this.store.pageLoaded) await this.loadMore(want - this.store.pageLoaded, { quiet: true });
      return true;
    }
    /** Put our host before the site's container and hide the site's elements. Re-run if the site re-renders. */
    place(container = this.resolveContainer()) {
      if (this.dead || !container) return;
      const host = this.view.host;
      if (host.nextElementSibling !== container) container.before(host);
      this.hide(container);
      if (this.area.widen) this.widen(host);
      this.grow(host);
      for (const sel of this.area.hide || []) document.querySelectorAll(sel).forEach((el) => this.hide(el));
    }
    /** Lift max-width on the site's wrappers around our host, so the grid can use the page width. */
    widen(host) {
      const want = /* @__PURE__ */ new Set();
      for (let el = host.parentElement; el && el !== document.body; el = el.parentElement) {
        const max = getComputedStyle(el).maxWidth;
        if (el.hasAttribute(WIDE) || max !== "none" && !max.endsWith("%")) want.add(el);
      }
      for (const el of this.wideEls) if (!want.has(el)) el.removeAttribute(WIDE);
      for (const el of want) el.setAttribute(WIDE, "");
      this.wideEls = want;
    }
    /**
     * Ancestors that sit in a row flexbox size to their content; with the site's
     * thumbnails hidden that's almost nothing, and the grid shrinks to one column.
     * Let them take the free width instead.
     */
    grow(host) {
      const want = /* @__PURE__ */ new Set();
      for (let el = host.parentElement; el && el !== document.body; el = el.parentElement) {
        const p = el.parentElement && getComputedStyle(el.parentElement);
        if (p && /flex/.test(p.display) && !/column/.test(p.flexDirection)) want.add(el);
      }
      for (const el of this.growEls || []) if (!want.has(el)) el.removeAttribute(GROW);
      for (const el of want) if (!el.hasAttribute(GROW)) el.setAttribute(GROW, "");
      this.growEls = want;
    }
    hide(el) {
      if (!el.hasAttribute(HIDDEN)) el.setAttribute(HIDDEN, "");
      this.hiddenEls.add(el);
    }
    destroy() {
      this.dead = true;
      clearInterval(this.keepAlive);
      this.unsubs?.forEach((u) => u());
      for (const el of this.hiddenEls) el.removeAttribute(HIDDEN);
      this.hiddenEls.clear();
      for (const el of this.wideEls) el.removeAttribute(WIDE);
      for (const el of this.growEls || []) el.removeAttribute(GROW);
      this.wideEls.clear();
      this.view?.destroy();
    }
    async loadPage(n, first = false) {
      const { ctx, store, view } = this;
      view.setBusy(true, first ? "Loading posts…" : `Loading page ${n}…`);
      view.setError(null);
      try {
        const { items, page } = await ctx.site.loadArea(ctx, this.route, this.area, n);
        if (this.dead) return false;
        await Promise.all([ctx.galleries?.load(items.map((it) => it.id)), ctx.seen?.load()]);
        if (this.dead) return false;
        for (const it of items) this.prepare(it);
        if (this.route.favoritesPage) ctx.addFavorites?.(items.map((it) => it.id));
        store.pageMax = Math.max(page.last || n, n);
        store.pageLoaded = Math.max(store.pageLoaded, n);
        const added = store.add(items);
        this.queueInfo(added);
        this.probeVideos(added);
        for (const it of added) if (this.stale?.has(it.id)) this.needInfo(it, 1, true, true);
        return true;
      } catch (e) {
        if (this.dead) return false;
        log.warn("load failed", e);
        const msg = e.kind === "challenge" ? "The site is showing a bot check. Open any page of the site in a tab, then reload." : `Couldn't load page ${n}: ${e.message}`;
        view.setError(msg);
        if (first && !store.order.length) ctx.fallback?.(msg);
        return false;
      } finally {
        if (!this.dead) view.setBusy(false);
      }
    }
    async loadMore(count = 1, { quiet = false } = {}) {
      if (this.loadingMore || this.dead) return;
      this.loadingMore = true;
      try {
        for (let i = 0; i < count; i++) {
          const n = this.store.pageLoaded + 1;
          if (n > this.store.pageMax) {
            if (!quiet && i === 0) toast("No more pages");
            break;
          }
          if (!await this.loadPage(n)) break;
        }
        if (this.primary) this.ctx.saveView();
      } finally {
        this.loadingMore = false;
      }
    }
    /** Fill an item from the cache and the known favorites. */
    prepare(it) {
      const { ctx } = this;
      const hit = ctx.galleries?.peek(it.id);
      if (hit?.gone) Object.assign(it, { status: "error", error: "Not found" });
      else if (hit && ctx.site.needsInfo(it)) {
        Object.assign(it, hit.info, { status: "ok" });
        if (hit.stale) (this.stale || (this.stale = /* @__PURE__ */ new Set())).add(it.id);
      } else if (hit && it.media === "video" && it.duration == null && hit.info?.duration != null) it.duration = hit.info.duration;
      if (it.fav == null && ctx.favIds) it.fav = ctx.favIds.has(it.id);
      it.seen = settings.get("showSeen") ? ctx.seen?.get(it.id)?.n || 0 : 0;
    }
    applyFavs() {
      const ids = this.ctx.favIds;
      if (!ids) return;
      for (const it of this.store.items.values()) {
        const fav = ids.has(it.id);
        if (it.fav !== fav && !(this.route.favoritesPage && it.fav)) this.store.update(it.id, { fav });
      }
    }
    /** Seen counts changed (here or in another tab): update those cards. */
    applySeen({ id, all } = {}) {
      const on = settings.get("showSeen");
      const ids = all ? [...this.store.items.keys()] : id && this.store.items.has(id) ? [id] : [];
      for (const k of ids) {
        const seen = on ? this.ctx.seen.get(k)?.n || 0 : 0;
        if (seen !== (this.store.items.get(k).seen || 0)) this.store.update(k, { seen });
      }
    }
    saveList() {
      clearTimeout(this.listTimer);
      this.listTimer = setTimeout(() => !this.dead && rememberList(this.ctx, this.view.visibleIds()), 500);
    }
    /** Background info fetch for every item that needs it. */
    queueInfo(items) {
      for (const it of items) if (this.ctx.site.needsInfo(it)) this.needInfo(it, 10);
      this.updateProgress();
    }
    /** quiet: background refresh of cached info; the card keeps its state and errors are ignored. */
    async needInfo(it, priority = 10, force = false, quiet = false) {
      const { ctx, store } = this;
      if (!force && (!ctx.site.needsInfo(it) || it.status === "error")) return;
      if (this.inflight.has(it.id)) {
        ctx.queue.bump(`g:${it.id}`, priority);
        return;
      }
      this.inflight.add(it.id);
      if (!quiet) this.infoTotal++;
      if (!quiet && it.status !== "loading") store.update(it.id, { status: "loading", error: null });
      try {
        const info = await ctx.site.fetchInfo(ctx, it, priority);
        if (this.dead) return;
        const { fav, status, error, ...keep } = info;
        ctx.galleries?.put(it.id, keep);
        this.stale?.delete(it.id);
        const patch = { ...keep, status: "ok" };
        if (info.fav != null) patch.fav = info.fav;
        if (it.duration != null && patch.duration == null) delete patch.duration;
        store.update(it.id, patch);
        this.probeVideos([store.items.get(it.id)]);
      } catch (e) {
        if (this.dead || e.kind === "aborted") return;
        if (e.status === 404) ctx.galleries?.putGone(it.id);
        if (quiet) return;
        store.update(it.id, { status: "error", error: e.kind === "challenge" ? "Bot check" : e.status ? `HTTP ${e.status}` : "Failed" });
      } finally {
        this.inflight.delete(it.id);
        if (!quiet) this.infoDone++;
        this.updateProgress();
      }
    }
    /** Read the length of videos the site gives none for, one at a time, and cache it. */
    probeVideos(items) {
      for (const it of items) {
        if (it?.media === "video" && it.duration == null && it.file && !this.probed?.has(it.id)) {
          (this.probed || (this.probed = /* @__PURE__ */ new Set())).add(it.id);
          (this.probeList || (this.probeList = [])).push(it.id);
        }
      }
      if (this.probing || !this.probeList?.length) return;
      this.probing = true;
      const next = async () => {
        const id = this.probeList.shift();
        if (this.dead || id == null) {
          this.probing = false;
          return;
        }
        const it = this.store.items.get(id);
        const d = it?.file ? await probeDuration(it.file) : null;
        if (d != null && !this.dead) {
          this.store.update(id, { duration: d });
          this.ctx.galleries?.put(id, infoOf(this.store.items.get(id)));
        }
        next();
      };
      next();
    }
    updateProgress() {
      this.view?.setProgress(this.infoDone, this.infoTotal);
    }
  };

  // src/features/favorites.js
  var FAV_TTL = 6 * 3600 * 1e3;
  function initFavorites(app) {
    const fav = app.site.favorites;
    if (!fav) return;
    const cached = app.cache.get("favs") || app.cache.get("favs-partial")?.ids;
    if (cached) app.favIds = new Set(cached);
    app.loadFavorites = async (force = false) => {
      if (!fav.loadAll || !fav.available?.()) return;
      if (!force && app.cache.get("favs")) return;
      if (app.favLoading) return;
      app.favLoading = true;
      const state = force ? null : app.cache.get("favs-partial");
      try {
        const ids = await fav.loadAll(app, {
          state,
          onPage: ({ ids: ids2, page, done: done2 }) => {
            app.favIds = /* @__PURE__ */ new Set([...app.favIds || [], ...ids2]);
            if (!done2) app.cache.set("favs-partial", { page, ids: [...ids2] }, FAV_TTL);
            app.events.emit("favs");
          }
        });
        if (!ids) return;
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
    app.addFavorites = (ids) => {
      if (!ids.length) return;
      app.favIds = /* @__PURE__ */ new Set([...app.favIds || [], ...ids]);
    };
    const set = (id, on) => {
      if (!app.favIds) app.favIds = /* @__PURE__ */ new Set();
      if (on) app.favIds.add(id);
      else app.favIds.delete(id);
      app.cache.set("favs", [...app.favIds], FAV_TTL);
      app.events.emit("favs");
    };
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
        if (on === void 0 && fav.fromResponse) on = fav.fromResponse(text);
        if (on === void 0 && fav.check) {
          try {
            on = await fav.check(app, hit.id);
          } catch {
            return;
          }
        }
        if (on !== void 0) set(String(hit.id), !!on);
      }
    );
  }

  // src/features/gallery.js
  function onGalleryPage(app, route) {
    const { site: site2 } = app;
    if (!site2.parseGalleryPage || !route.galleryId) return;
    try {
      const info = site2.parseGalleryPage(document);
      if (info?.tags?.length) {
        const { fav, status, error, ...keep } = info;
        app.galleries?.put(route.galleryId, keep);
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

  // src/view/lightbox.js
  var NS_ORDER2 = ["artist", "copyright", "character", "general", "tag", "meta"];
  var FITS = ["contain", "width", "original"];
  var FIT_LABEL = { contain: "Fit", width: "Fit width", original: "Original" };
  var SWIPE_PX = 50;
  var LightboxView = class {
    /** c: the controller ({ item(), index, count, more, go(), close(), … }). */
    constructor(c) {
      this.c = c;
      this.root = createRoot("lightbox");
      this.root.host.style.cssText = "position:fixed;inset:0;z-index:2147483000;";
      this.build();
      document.documentElement.append(this.root.host);
    }
    destroy() {
      this.stopMedia();
      this.root.host.remove();
    }
    build() {
      const c = this.c;
      this.pos = h("span", { class: "lb-pos" });
      this.fitBtn = h("button", { class: "btn", title: "Change fit (f)", onclick: () => c.cycleFit() });
      this.infoBtn = h("button", { class: "btn", text: "Tags", title: "Tags and details (i)", onclick: () => c.toggleInfo() });
      this.postLink = h("a", { class: "btn", text: "Post page ↗", title: "Open the post page (p)" });
      this.fileLink = h("a", { class: "btn", text: "Original", target: "_blank", rel: "noopener noreferrer", title: "The original file in a new tab" });
      this.bar = h(
        "div",
        { class: "lb-bar" },
        this.pos,
        h("span", { class: "grow" }),
        this.fitBtn,
        this.infoBtn,
        this.fileLink,
        this.postLink,
        h("button", { class: "btn", text: "✕", title: "Close (Esc)", onclick: () => c.close() })
      );
      this.media = h("div", { class: "lb-media" });
      this.stage = h("div", { class: "lb-stage" }, this.media);
      this.stage.addEventListener("click", (e) => {
        if (e.target === this.stage || e.target === this.media) c.close();
      });
      this.prevBtn = h("button", { class: "lb-nav prev", text: "‹", title: "Previous (←)", onclick: () => c.step(-1) });
      this.nextBtn = h("button", { class: "lb-nav next", text: "›", title: "Next (→)", onclick: () => c.step(1) });
      this.info = h("div", { class: "lb-info" });
      this.el = h("div", { class: "lb" }, this.bar, h("div", { class: "lb-main" }, this.stage, this.info), this.prevBtn, this.nextBtn);
      this.root.body.append(this.el);
      this.touch();
    }
    /** Swipe left / right turns (not while zoomed in or when the post scrolls that way). */
    touch() {
      let start2 = null;
      this.stage.addEventListener(
        "touchstart",
        (e) => {
          start2 = e.touches.length === 1 && (!window.visualViewport || window.visualViewport.scale <= 1.01) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        },
        { passive: true }
      );
      this.stage.addEventListener("touchend", (e) => {
        if (!start2) return;
        const dx = e.changedTouches[0].clientX - start2.x;
        const dy = e.changedTouches[0].clientY - start2.y;
        start2 = null;
        if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const s = this.stage;
        if (dx < 0 && s.scrollLeft + s.clientWidth < s.scrollWidth - 2) return;
        if (dx > 0 && s.scrollLeft > 2) return;
        this.c.step(dx < 0 ? 1 : -1);
      });
    }
    stopMedia() {
      const v = this.media.querySelector("video");
      if (v) {
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    }
    /** Draw the current post (again: its info may have just arrived). */
    render() {
      const c = this.c;
      const it = c.item();
      if (!it) return;
      this.pos.textContent = `${c.index + 1} / ${c.count}${c.more ? "+" : ""} · #${it.id}`;
      this.prevBtn.hidden = c.index <= 0;
      this.nextBtn.hidden = c.index >= c.count - 1 && !c.more;
      this.postLink.href = it.url;
      this.fileLink.href = it.file || it.url;
      this.fileLink.hidden = !it.file;
      const fit = settings.get("lightboxFit");
      this.fitBtn.textContent = FIT_LABEL[fit] || FIT_LABEL.contain;
      this.el.dataset.fit = FITS.includes(fit) ? fit : "contain";
      this.el.classList.toggle("with-info", !!settings.get("lightboxInfo"));
      this.renderMedia(it);
      this.renderInfo(it);
    }
    renderMedia(it) {
      const src = it.media === "video" ? it.file : it.sample || it.file;
      const key = `${it.id}|${src || ""}|${it.media}`;
      if (this.mediaKey === key) return;
      this.mediaKey = key;
      this.stopMedia();
      clear(this.media);
      this.stage.scrollTo(0, 0);
      if (!src) {
        this.media.append(
          it.thumb ? h("img", { class: "lb-img wait", src: it.thumb, alt: "" }) : null,
          h("div", { class: "lb-wait" }, h("span", { class: "spin" }), it.status === "error" ? `Couldn't load: ${it.error || "failed"}` : "Loading the post…")
        );
        return;
      }
      if (it.media === "video") {
        const v = h("video", { class: "lb-img", src, controls: true, playsinline: true, poster: it.thumb || null });
        v.loop = !!settings.get("videoLoop");
        v.volume = Math.max(0, Math.min(1, (Number(settings.get("videoVolume")) || 0) / 100));
        if (settings.get("videoAutoplay")) v.autoplay = true;
        this.media.append(v);
      } else {
        const img = h("img", { class: "lb-img", alt: "", decoding: "async" });
        if (it.thumb) {
          img.src = it.thumb;
          img.classList.add("wait");
          const full = new Image();
          full.onload = () => {
            if (this.mediaKey !== key) return;
            img.src = src;
            img.classList.remove("wait");
          };
          full.onerror = () => {
            if (this.mediaKey !== key) return;
            img.src = src;
            img.classList.remove("wait");
          };
          full.src = src;
        } else img.src = src;
        this.media.append(img);
      }
    }
    renderInfo(it) {
      const box = clear(this.info);
      if (!settings.get("lightboxInfo")) return;
      const cls = this.c.classify(it);
      const meta = [
        it.width && it.height && `${it.width} × ${it.height} (${resClass(it.width, it.height)})`,
        it.ext && it.ext.toUpperCase(),
        it.media === "video" && fmtDuration(it.duration),
        fmtSize(it.fileSize),
        it.rating && RATINGS[it.rating],
        it.score != null && `score ${it.score}`,
        it.favorites != null && `♥ ${it.favorites.toLocaleString()}`,
        it.seen && `seen ${it.seen}×`,
        it.date && it.date.slice(0, 10)
      ].filter(Boolean);
      box.append(h("div", { class: "lb-meta", text: meta.join(" · ") }));
      if (it.source) {
        const isUrl = /^https?:\/\//.test(it.source);
        box.append(h("div", { class: "lb-src" }, "Source: ", isUrl ? h("a", { href: it.source, target: "_blank", rel: "noopener noreferrer", text: it.source.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60) }) : it.source));
      }
      const chips = [...cls.blocked.map((w) => highlightBadge(w, { hide: true })), ...cls.highlights.map((w) => highlightBadge(w, { off: !cls.markedHighlights.includes(w) }))];
      if (chips.length) box.append(h("div", { class: "lb-chips" }, chips));
      if (it.tags == null) {
        box.append(h("div", { class: "muted", text: "Loading tags…" }));
        return;
      }
      const groups = /* @__PURE__ */ new Map();
      for (const t of it.tags) {
        const ns = !t.ns || t.ns === "tags" ? "tag" : t.ns;
        if (!groups.has(ns)) groups.set(ns, []);
        groups.get(ns).push(t);
      }
      const rank2 = (ns) => NS_ORDER2.indexOf(ns) + 1 || NS_ORDER2.length + 1;
      for (const ns of [...groups.keys()].sort((a, b) => rank2(a) - rank2(b))) {
        const tags = groups.get(ns).sort((a, b) => a.name.localeCompare(b.name));
        box.append(
          h("div", { class: "lb-ns" }, ns === "tag" ? "tags" : ns),
          h(
            "div",
            { class: "lb-tags" },
            tags.map(
              (t) => h("a", {
                class: ["tg", this.c.isMarked(t) && "mark", this.c.isHidden(t) && "hide"],
                href: this.c.searchHref(t),
                text: t.name,
                title: `Search ${t.name}`
              })
            )
          )
        );
      }
    }
  };

  // src/features/lightbox.js
  var FITS2 = ["contain", "width", "original"];
  function initLightbox(app) {
    app.openLightbox = (controller, id) => {
      if (!settings.get("lightbox")) return false;
      app.lightbox?.close();
      app.lightbox = new Lightbox(app, controller, String(id));
      return true;
    };
  }
  var Lightbox = class {
    constructor(app, controller, id) {
      this.app = app;
      this.ctl = controller;
      this.ids = controller.view.visibleIds();
      if (!this.ids.includes(id)) this.ids.push(id);
      this.index = this.ids.indexOf(id);
      this.view = new LightboxView(this);
      document.documentElement.setAttribute("data-hqolb-lightbox", "");
      this.offStore = controller.store.on("update", (it) => {
        if (it.id === this.ids[this.index]) this.view.render();
      });
      this.onKey = (e) => this.key(e);
      window.addEventListener("keydown", this.onKey, true);
      history.pushState({ ...history.state || {}, hqolbLightbox: true }, "");
      this.pushed = true;
      this.onPop = () => {
        this.pushed = false;
        this.close();
      };
      window.addEventListener("popstate", this.onPop);
      this.show();
    }
    get count() {
      return this.ids.length;
    }
    /** More pages to load after the last post shown. */
    get more() {
      const { area, store } = this.ctl;
      return !!area.paginate && store.pageLoaded < store.pageMax;
    }
    item() {
      return this.ctl.store.items.get(this.ids[this.index]);
    }
    classify(it) {
      return this.app.filter.classify(it);
    }
    isMarked(t) {
      return this.app.filter.isMarked(t);
    }
    isHidden(t) {
      return this.app.filter.isHidden(t);
    }
    searchHref(t) {
      return this.app.site.searchHref?.(t.name) || "#";
    }
    /** Make sure a post has its file and tags: fetch its info (now, or ahead at a lower priority). */
    ensure(it, priority) {
      if (it && this.app.site.needsInfo(it) && it.status !== "error") this.ctl.needInfo(it, priority, true);
    }
    show() {
      const it = this.item();
      if (!it) return this.close();
      this.ensure(it, 100);
      this.view.render();
      this.preload();
      const gap = Math.max(0, Number(settings.get("seenHours")) || 0) * 3600 * 1e3;
      this.app.seen?.visit(it.id, gap).then((rec) => settings.get("showSeen") && rec && this.ctl.store.items.has(it.id) && this.ctl.store.update(it.id, { seen: rec.n })).catch((e) => log.debug("seen failed", e));
    }
    /** Load the next posts' images (and info) ahead. */
    preload() {
      const n = Math.max(0, Number(settings.get("lightboxPreload")) || 0);
      for (let k = 1; k <= n; k++) {
        const it = this.ctl.store.items.get(this.ids[this.index + k]);
        if (!it) break;
        this.ensure(it, 60 - k);
        const src = it.media === "video" ? null : it.sample || it.file;
        if (src) new Image().src = src;
      }
    }
    async go(i) {
      if (i < 0) return;
      if (i >= this.count) {
        if (!this.more || this.loading) return;
        this.loading = true;
        await this.ctl.loadMore(1);
        this.loading = false;
        if (this.dead) return;
        const ids = this.ctl.view.visibleIds();
        for (const id of ids) if (!this.ids.includes(id)) this.ids.push(id);
        if (i >= this.count) {
          this.view.render();
          return;
        }
      }
      this.index = i;
      this.show();
    }
    step(d) {
      this.go(this.index + d);
    }
    cycleFit() {
      const f = settings.get("lightboxFit");
      settings.set("lightboxFit", FITS2[(FITS2.indexOf(f) + 1) % FITS2.length]);
      this.view.render();
    }
    toggleInfo() {
      settings.set("lightboxInfo", !settings.get("lightboxInfo"));
      this.view.render();
    }
    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('hqolb-root[data-kind="dialog"]')) return;
      const path = e.composedPath();
      if (path.some((el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
      const keys = settings.get("shortcuts") ? settings.get("keys") : {};
      const is = (a) => keys[a] && keys[a].toLowerCase() === e.key.toLowerCase();
      const inVideo = path.some((el) => el instanceof HTMLVideoElement);
      let handled = true;
      if (e.key === "Escape") this.close();
      else if (!inVideo && (e.key === "ArrowRight" || is("next"))) this.step(1);
      else if (!inVideo && (e.key === "ArrowLeft" || is("prev"))) this.step(-1);
      else if (e.key === "Home") this.go(0);
      else if (e.key === "End") this.go(this.count - 1);
      else if (is("lbFit")) this.cycleFit();
      else if (is("lbInfo")) this.toggleInfo();
      else if (is("lbPost")) location.assign(this.item().url);
      else if (is("settings")) this.app.openSettings();
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (!inVideo && e.key.length === 1) e.stopImmediatePropagation();
    }
    close() {
      if (this.dead) return;
      this.dead = true;
      window.removeEventListener("keydown", this.onKey, true);
      window.removeEventListener("popstate", this.onPop);
      this.offStore?.();
      this.view.destroy();
      document.documentElement.removeAttribute("data-hqolb-lightbox");
      if (this.pushed) history.back();
      this.ctl.view.cards.get(this.ids[this.index])?.el.scrollIntoView({ block: "nearest" });
      if (this.app.lightbox === this) this.app.lightbox = null;
    }
  };

  // src/features/shortcuts.js
  function initShortcuts(app) {
    document.addEventListener("keydown", (e) => {
      if (!settings.get("shortcuts") || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const path = e.composedPath();
      if (path.some((el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
      const page = app.page;
      const main = page?.primary;
      const keys = settings.get("keys");
      const action = Object.keys(keys).find((a) => keys[a] && keys[a].toLowerCase() === e.key.toLowerCase());
      let handled = true;
      if (action === "view") app.toggleView();
      else if (action === "settings") app.openSettings();
      else if (!main || !action) handled = false;
      else if (action === "all" || action === "only") {
        app.filter.setMode(action);
        settings.set("mode", action);
      } else if (action === "hideMode") app.toggleHideMode();
      else if (action === "panel") main.view.togglePanel();
      else if (action === "authors") main.view.togglePanel(void 0, "authors");
      else if (action === "load") main.loadMore(1);
      else if ((action === "next" || action === "prev") && main.area.paginate && app.site.pageHref) {
        const s = main.store;
        const n = action === "next" ? s.pageLoaded + 1 : s.pageFirst - 1;
        if (n >= 1 && n <= s.pageMax) location.assign(app.site.pageHref(location, n));
      } else handled = false;
      if (handled) e.preventDefault();
    });
  }

  // src/app.js
  var ROUTE_POLL_MS = 400;
  function exposeDebugHandle(app) {
    try {
      if (settings.get("debug")) pageWindow.hqolb = app;
      else if (pageWindow.hqolb === app) delete pageWindow.hqolb;
    } catch {
    }
  }
  function start(site2, { version, build }) {
    installHooks();
    setChallengeCheck((text) => !!site2.isChallenge?.(text));
    setDebug(settings.get("debug"));
    const app = {
      site: site2,
      version,
      build,
      cache: new Cache(site2.id),
      galleries: new GalleryDB(site2.id),
      seen: new SeenDB(site2.id),
      queue: new Queue({ ...site2.queue, delay: (site2.queue?.delay ?? 300) + (settings.get("queueDelay") || 0), pace: new SharedPace(site2.id) }),
      events: new Emitter(),
      favIds: null,
      page: null,
      filter: null,
      get location() {
        return location;
      }
    };
    app.ctx = app;
    addEventListener("pagehide", () => app.galleries.flush());
    if (site2.solveChallenge) {
      app.queue.onChallenge = (url) => {
        toast("Passing the site's bot check…", { ms: 2500 });
        return site2.solveChallenge(url);
      };
    }
    bind(app);
    initFavorites(app);
    initLightbox(app);
    app.openSettings = () => openSettings({ site: site2, ctx: app, onClose: () => app.remount() });
    app.toggleHideMode = () => {
      if (!app.filter) return;
      const m = app.filter.hideMode === "blur" ? "remove" : "blur";
      app.filter.setHideMode(m);
      settings.set("hideMode", m);
    };
    app.toggleView = () => {
      settings.set("enabled", !settings.get("enabled"));
      app.remount();
    };
    app.viewState = () => {
      const main = app.page?.primary;
      if (!main || !app.filter) return null;
      const f = app.filter.toJSON();
      const state = { m: f.mode, b: f.hideMode, t: f.marked, x: f.hidden, l: f.languages, r: f.ratings, md: f.media };
      if (main.store.pageLoaded > main.store.pageFirst) state.p = main.store.pageLoaded;
      return state;
    };
    app.saveView = () => {
      const state = app.viewState();
      if (!state) return;
      const f = app.filter.toJSON();
      writeView(state);
      settings.setSite(site2.id, "marked", f.marked);
      const seenKeys = (tags, authors) => [...tags.map((w) => w.name), ...authors.map((w) => authorKey(w.name))];
      settings.setSite(site2.id, "seenHighlights", seenKeys(app.filter.highlightTags, app.filter.highlightAuthors));
      settings.setSite(site2.id, "hidden", f.hidden);
      settings.setSite(site2.id, "seenHidden", seenKeys(app.filter.hiddenTags, app.filter.hiddenAuthors));
      settings.setSite(site2.id, "languages", f.languages);
      settings.setSite(site2.id, "ratings", f.ratings);
      settings.setSite(site2.id, "media", f.media);
    };
    app.fallback = (msg) => {
      toast(`HQoL Booru: ${msg} Showing the site's view.`, { bad: true, ms: 6e3 });
      app.unmount();
      showFloatingToggle(app);
    };
    gmMenu("HQoL Booru settings", () => app.openSettings());
    gmMenu("HQoL Booru: switch view", () => app.toggleView());
    gmMenu("HQoL Booru: copy link with current view", async () => {
      const url = linkWithView(app.viewState());
      if (await gmClipboard(url)) toast("Link copied: bookmark it to come back to this view");
      else prompt("Copy this link:", url);
    });
    settings.on("change", ({ key }) => {
      if (key === "debug" || key === "*") {
        setDebug(settings.get("debug"));
        exposeDebugHandle(app);
      }
      if (key === "queueDelay") app.queue.delay = (site2.queue?.delay ?? 300) + settings.get("queueDelay");
    });
    window.hqolb = app;
    exposeDebugHandle(app);
    domReady().then(async () => {
      ensurePageStyle();
      await site2.ready?.();
      initShortcuts(app);
      app.liveDocument = document;
      app.remount({ keepPages: openedByHistory() });
      watchRoutes(app);
      setTimeout(() => {
        app.cache.prune();
        app.galleries.prune({ days: settings.get("galleryDays"), max: settings.get("galleryMax") });
        if (!app.page?.route.favoritesPage) app.loadFavorites?.();
      }, 4e3);
    });
    return app;
  }
  function routeKey() {
    return location.pathname + location.search;
  }
  function watchRoutes(app) {
    let last = routeKey();
    let popped = false;
    const check = () => {
      const k = routeKey();
      if (k === last) return;
      last = k;
      if (k === app.expectRoute) {
        app.expectRoute = null;
        return;
      }
      app.liveDocument = null;
      log.debug("route change", k, popped ? "(back/forward)" : "");
      app.remount({ keepPages: popped });
    };
    setInterval(check, ROUTE_POLL_MS);
    window.addEventListener("popstate", () => {
      popped = true;
      setTimeout(() => {
        check();
        popped = false;
      }, 0);
    });
  }
  function unmount(app) {
    app.queue.clear();
    app.page?.controllers.forEach((c) => c.destroy());
    app.page?.cleanup?.();
    app.page = null;
    app.floating?.remove();
    app.floating = null;
  }
  function remount(app, { keepPages = true } = {}) {
    unmount(app);
    ensurePageStyle();
    const { site: site2 } = app;
    const route = site2.route(location);
    log.debug("route", route.type, route);
    const restore = readView({ back: keepPages });
    const siteCfg = settings.site(site2.id);
    const lists = {
      highlightTags: cleanList(siteCfg.highlightTags || site2.highlightTags),
      highlightAuthors: cleanList(siteCfg.highlightAuthors || []),
      hiddenTags: cleanList(siteCfg.hiddenTags || siteHidden(site2)),
      hiddenAuthors: cleanList(siteCfg.hiddenAuthors || [])
    };
    const ticks = (saved, seenList, tagList, authorList) => {
      const entries = [...tagList.map((w) => [w.name, w]), ...authorList.map((w) => [authorKey(w.name), w])];
      const off = new Set(entries.filter(([, w]) => !w.enabled).map(([k]) => k));
      const seen = new Set(seenList || []);
      const fresh = entries.filter(([k, w]) => w.enabled && !seen.has(k)).map(([k]) => k);
      return [.../* @__PURE__ */ new Set([...saved, ...fresh])].filter((k) => !off.has(k));
    };
    app.filter = new FilterState({
      mode: restore?.m || settings.get("mode"),
      hideMode: restore?.b || settings.get("hideMode"),
      marked: ticks(restore?.t || siteCfg.marked || [], siteCfg.seenHighlights, lists.highlightTags, lists.highlightAuthors),
      hidden: ticks(restore?.x || siteCfg.hidden || [], siteCfg.seenHidden, lists.hiddenTags, lists.hiddenAuthors),
      languages: restore?.l || siteCfg.languages || [],
      ratings: restore?.r || siteCfg.ratings || [],
      media: restore?.md || siteCfg.media || [],
      highlightTags: activeList(lists.highlightTags),
      hiddenTags: activeList(lists.hiddenTags),
      highlightAuthors: activeList(lists.highlightAuthors),
      hiddenAuthors: activeList(lists.hiddenAuthors)
    });
    const page = { route, controllers: [], primary: null };
    app.page = page;
    if (route.type === "gallery" || route.type === "post") onGalleryPage(app, route);
    page.cleanup = site2.onPage?.(app, route) || null;
    if (route.type === "post" && settings.get("enabled")) page.controllers.push(onPostPage(app, route));
    if (!route.areas.length) return;
    if (!settings.get("enabled")) {
      showFloatingToggle(app);
      return;
    }
    const primaryKey = (route.areas.find((a) => a.key === "main") || route.areas[0]).key;
    for (const area of route.areas) {
      const isPrimary = area.key === primaryKey;
      const c = new AreaController(app, route, area, { primary: isPrimary, restore: isPrimary ? restore : null });
      page.controllers.push(c);
      if (isPrimary) page.primary = c;
      c.mount().then((ok) => {
        if (!ok && app.page === page) {
          page.controllers = page.controllers.filter((x) => x !== c);
          if (page.primary === c) page.primary = null;
        }
      });
    }
  }
  function showFloatingToggle(app) {
    const route = app.page?.route;
    if (!route?.areas.length) return;
    const root2 = createRoot("floating");
    root2.host.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:2147483000;";
    root2.body.append(
      h("button", { class: "btn primary", text: "HQoL Booru view", title: "Switch to the HQoL Booru view (v)", onclick: () => app.toggleView() })
    );
    document.documentElement.append(root2.host);
    app.floating = root2.host;
  }
  function bind(app) {
    app.remount = (opts) => remount(app, opts);
    app.unmount = () => unmount(app);
  }

  // src/main.js
  var VERSION = "1.0.1";
  var BUILD = "2026-12-18T11:50:46.605Z";
  var site = findSite(window.location);
  if (site) {
    console.info(`[hqolb] v${VERSION} (${BUILD}) on ${site.id}`);
    start(site, { version: VERSION, build: BUILD });
  }
})();
