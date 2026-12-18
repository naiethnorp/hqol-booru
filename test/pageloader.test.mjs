// Reader page loader: order, limit, fallbacks, preload counts. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";

const { PageLoader } = await import("../src/core/pageloader.js");

/** Fake images: a test decides when each one loads or fails. */
function setup(n, opts = {}) {
  const imgs = [];
  const pages = Array.from({ length: n }, (_, i) => ({ src: `p${i}`, alts: opts.alts ? [`p${i}-alt`] : [] }));
  const loader = new PageLoader(pages, {
    preload: opts.preload ?? 3,
    maxActive: opts.maxActive ?? 2,
    makeImage: () => {
      const img = { src: "" };
      imgs.push(img);
      return img;
    },
  });
  const started = () => imgs.map((m) => m.src);
  return { loader, imgs, started };
}

test("loads the current page first, then ahead, a few at a time", () => {
  const { loader, imgs, started } = setup(10);
  loader.focus(4);
  assert.deepEqual(started(), ["p4", "p5"]);
  imgs[0].onload();
  assert.deepEqual(started(), ["p4", "p5", "p6"]);
  imgs[1].onload();
  imgs[2].onload();
  assert.deepEqual(started(), ["p4", "p5", "p6", "p7", "p3"], "then the page before");
  assert.deepEqual(loader.ahead(4), { loaded: 2, failed: 0, total: 3 });
});

test("the current page doesn't wait behind preloads", () => {
  const { loader, started } = setup(20);
  loader.focus(0);
  loader.focus(15);
  assert.deepEqual(started(), ["p0", "p1", "p15"]);
});

test("tries alts, then reports an error; retry starts over", () => {
  const { loader, imgs } = setup(3, { alts: true, preload: 0 });
  loader.focus(0);
  imgs[0].onerror();
  assert.equal(imgs[0].src, "p0-alt");
  imgs[0].onerror();
  assert.equal(loader.status(0), "error");
  loader.retry(0);
  assert.equal(imgs[0].src, "p0");
  imgs[0].onload();
  assert.equal(loader.status(0), "ok");
});

test("preload window ends at the last page", () => {
  const { loader } = setup(5, { preload: 30 });
  assert.equal(loader.ahead(3).total, 1);
  assert.equal(loader.ahead(4).total, 0);
});

test("a stalled URL moves on to the next one", () => {
  const pending = [];
  const timers = { setTimeout: (fn) => (pending.push(fn), pending.length), clearTimeout: () => {} };
  const imgs = [];
  const loader = new PageLoader([{ src: "a", alts: ["b"] }], {
    preload: 0,
    stallMs: 1000,
    timers,
    makeImage: () => (imgs.push({ src: "" }), imgs.at(-1)),
  });
  loader.focus(0);
  assert.equal(imgs[0].src, "a");
  pending[0]();
  assert.equal(imgs[0].src, "b");
  assert.equal(pending.length, 1, "no timer on the last URL");
});

test("reuses a URL already fetched for the same image", () => {
  const imgs = [];
  const loader = new PageLoader([{ src: "https://i1/x/1.webp", alts: ["https://i2/x/1.webp"] }], {
    preload: 0,
    known: () => "https://i3/x/1.webp",
    makeImage: () => (imgs.push({ src: "" }), imgs.at(-1)),
  });
  loader.focus(0);
  assert.equal(imgs[0].src, "https://i3/x/1.webp");
});
