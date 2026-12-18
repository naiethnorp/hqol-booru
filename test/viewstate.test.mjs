// viewstate: #hqolb= anchor as input -> sessionStorage, clean URL, bookmark link.
import { test } from "node:test";
import assert from "node:assert/strict";

function fakeBrowser(href) {
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const set = (u) => {
    const url = new URL(u, globalThis.location?.href || href);
    globalThis.location = { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, hash: url.hash };
  };
  set(href);
  const routerState = { sveltekit: 1 };
  globalThis.history = { state: routerState, replaceState: (s, _t, u) => ((globalThis.history.state = s), set(u)) };
  return { store, set, routerState };
}

const { readView, writeView, linkWithView } = await import("../src/core/viewstate.js");
const state = { m: "all", t: ["netorare"], l: ["en"], p: 3 };
const { p: _p, ...noPages } = state;

test("viewstate: anchor is read once, saved, and removed from the URL", () => {
  const b = fakeBrowser("https://x.test/search?q=a#foo&hqolb=" + encodeURIComponent(JSON.stringify(state)));
  assert.deepEqual(readView(), state);
  assert.equal(location.hash, "#foo", "other hash parts stay");
  assert.equal(history.state, b.routerState, "router state kept");
  assert.deepEqual(readView({ back: true }), state, "back: from sessionStorage, pages too");
});

test("viewstate: pages loaded come back only on Back/Forward, and a reload forgets them", () => {
  fakeBrowser("https://x.test/page/2");
  writeView(state);
  assert.deepEqual(readView({ back: true }), state, "back/forward: all of it");
  assert.deepEqual(readView(), noPages, "reload or link: one page, the rest kept");
  assert.deepEqual(readView({ back: true }), noPages, "a later Back doesn't bring them back");
  writeView(null);
});

test("viewstate: per path + search; writes update the saved state", () => {
  fakeBrowser("https://x.test/page/2");
  assert.equal(readView(), null);
  writeView(state);
  assert.deepEqual(readView({ back: true }), state);
  globalThis.location = { ...location, pathname: "/page/3", search: "" };
  assert.equal(readView(), null, "other list: no state");
  writeView(null);
});

test("viewstate: bookmark link round-trips and a bad anchor is dropped", () => {
  fakeBrowser("https://x.test/?q=tag:x");
  const link = linkWithView(state);
  assert.match(link, /^https:\/\/x\.test\/\?q=tag:x#hqolb=/);
  fakeBrowser(link);
  assert.deepEqual(readView(), state);
  assert.equal(location.hash, "");
  fakeBrowser("https://x.test/#hqolb=%7Bbroken");
  assert.equal(readView(), null);
  assert.equal(location.hash, "", "broken anchor removed too");
});
