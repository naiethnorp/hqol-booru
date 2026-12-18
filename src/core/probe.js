// Video length for sites that don't give it: load only the file's metadata in
// a detached <video> and read its duration.

const TIMEOUT_MS = 20000;

/** Seconds, or null if the file doesn't say (or doesn't load in time). */
export function probeDuration(url, { timeout = TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    let done = false;
    const finish = (d) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute("src");
      v.load(); // stop the download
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
