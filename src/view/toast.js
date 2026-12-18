// Short messages at the bottom of the screen.

import { h } from "../core/dom.js";
import { createRoot } from "./root.js";

let root = null;

export function toast(message, { bad = false, ms = 3500 } = {}) {
  if (!root || !root.host.isConnected) {
    root = createRoot("toast");
    root.host.style.cssText = "position:fixed;inset:auto 0 0 0;height:0;z-index:2147483002;";
    document.documentElement.append(root.host);
  }
  const el = h("div", { class: ["toast", bad && "bad"], text: message });
  root.body.append(el);
  setTimeout(() => el.remove(), ms);
}
