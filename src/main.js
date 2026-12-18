import { findSite } from "./sites/index.js";
import { start } from "./app.js";

const VERSION = __HQOLB_VERSION__;
const BUILD = __HQOLB_BUILD__;

const site = findSite(window.location);
if (site) {
  console.info(`[hqolb] v${VERSION} (${BUILD}) on ${site.id}`);
  start(site, { version: VERSION, build: BUILD });
}
