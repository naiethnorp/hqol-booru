// Request pacing shared by every tab of a site. A site's rate limit counts per
// IP, not per tab, so each tab's queue takes its start times from one clock in
// localStorage, under a Web Lock so two tabs can't take the same slot. A 429
// seen in one tab pauses that bucket in all of them.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class SharedPace {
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
    } catch {}
  }

  /** Wait until `delay` ms have passed since the last start in any tab, then take the slot. */
  claim(delay) {
    const take = async () => {
      const wait = this._get("next") - Date.now();
      // Capped at `delay`, so a bad stored value or a clock change can't stall the queue.
      if (wait > 0) await sleep(Math.min(wait, delay));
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
}
