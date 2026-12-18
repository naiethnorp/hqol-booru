// Bot-check solver: load the URL in a hidden same-origin iframe so the
// browser runs the challenge (e.g. Anubis proof-of-work) and stores its
// cookie. The real page may refuse to be framed afterwards; that's fine,
// leaving the challenge page is the signal that it passed.

import { log } from "./log.js";

export function solveInIframe(url, { isChallengeTitle = (t) => /not a bot/i.test(t), timeout = 45000 } = {}) {
  return new Promise((resolve) => {
    const f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true");
    f.tabIndex = -1;
    f.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;right:0;bottom:0;border:0;";
    f.src = url;
    let sawChallenge = false;
    const started = Date.now();
    const done = (ok) => {
      clearInterval(timer);
      f.remove();
      log.debug("challenge", ok ? "passed" : "not passed", `${Date.now() - started}ms`);
      resolve(ok);
    };
    const timer = setInterval(() => {
      let title = null;
      try {
        title = f.contentDocument?.title ?? null;
      } catch {
        title = null;
      }
      if (title && isChallengeTitle(title)) sawChallenge = true;
      else if (sawChallenge || (title && f.contentDocument?.readyState === "complete")) done(true);
      if (Date.now() - started > timeout) done(false);
    }, 400);
    (document.body || document.documentElement).append(f);
  });
}
