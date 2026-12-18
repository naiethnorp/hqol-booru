// Site registry: add a new site by importing its adapter here.
import danbooru from "./danbooru.js";
import gelbooru from "./gelbooru.js";
import rule34 from "./rule34.js";
import xbooru from "./xbooru.js";

export const sites = [danbooru, gelbooru, rule34, xbooru];

export function findSite(loc) {
  return sites.find((s) => s.match(loc)) || null;
}
