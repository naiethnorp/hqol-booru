// DOM helpers. Elements are built with h(), never with innerHTML, so text
// from sites (titles, tags) can't inject markup.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = Array.isArray(v) ? v.filter(Boolean).join(" ") : v;
      else if (k === "style" && typeof v === "object") {
        // CSS variables ("--x") need setProperty; Object.assign skips them.
        for (const [p, pv] of Object.entries(v)) p.startsWith("--") ? el.style.setProperty(p, pv) : (el.style[p] = pv);
      }
      else if (k === "dataset") Object.assign(el.dataset, v);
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

/** SVG element helper (namespace-aware). */
export function svg(tag, attrs, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  for (const c of children.flat()) if (c) el.append(c);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

/** Resolve when `selector` matches inside `root`, or null after `timeout` ms. */
export function waitFor(selector, { root = document, timeout = 10000 } = {}) {
  const found = root.querySelector(selector);
  if (found) return Promise.resolve(found);
  return new Promise((resolve) => {
    const obs = new MutationObserver(() => {
      const el = root.querySelector(selector);
      if (el) {
        obs.disconnect();
        clearTimeout(timer);
        resolve(el);
      }
    });
    obs.observe(root === document ? document.documentElement : root, { childList: true, subtree: true });
    const timer = setTimeout(() => {
      obs.disconnect();
      resolve(null);
    }, timeout);
  });
}

export function domReady() {
  if (document.readyState !== "loading") return Promise.resolve();
  return new Promise((r) => document.addEventListener("DOMContentLoaded", r, { once: true }));
}

export function parseHTML(text) {
  return new DOMParser().parseFromString(text, "text/html");
}

export function text(el) {
  return (el?.textContent || "").replace(/\s+/g, " ").trim();
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
