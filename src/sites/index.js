// Site registry: add a new site by importing its adapter here.
import danbooru from "./danbooru.js";

export const sites = [danbooru];

export function findSite(loc) {
  return sites.find((s) => s.match(loc)) || null;
}
