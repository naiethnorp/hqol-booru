// Builds dist/hqolb.user.js (release) and two dev loader stubs:
//   dist/hqolb.dev.user.js       @require file://…  (Chromium + Tampermonkey with file access)
//   dist/hqolb.dev.http.user.js  @require http://localhost:<HQOLB_SERVE_PORT, 8124>/…  (Firefox-based
//                               browsers, which can't read file:// URLs; serve dist/ there)
// Usage: node build.mjs [--watch]
import * as esbuild from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { sites } from "./src/sites/index.js";

const root = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const watch = process.argv.includes("--watch");
const outFile = join(root, "dist/hqolb.user.js");
const devFile = join(root, "dist/hqolb.dev.user.js");
const devHttpFile = join(root, "dist/hqolb.dev.http.user.js");
const servePort = process.env.HQOLB_SERVE_PORT || 8124;

const GRANTS = [
  "GM_xmlhttpRequest",
  "GM_getValue",
  "GM_setValue",
  "GM_deleteValue",
  "GM_registerMenuCommand",
  "GM_setClipboard",
  "GM_addValueChangeListener",
];

function header({ dev = false, require = `file://${outFile}` } = {}) {
  const lines = [
    ["@name", dev ? "HQoL Booru (dev)" : "HQoL Booru"],
    ["@namespace", "https://greasyfork.org/users/801832"],
    // The dev stub shows the package version (e.g. 1.0.3, or 1.0.4-rc.1 while
    // working towards a release); HQOLB_DEV_VERSION overrides it.
    ["@version", dev ? process.env.HQOLB_DEV_VERSION || pkg.version : pkg.version],
    ["@description", "Your QoL Booru Tools"],
    ["@author", "Naieth"],
    ["@license", "AGPL-3.0-or-later"],
    ...sites.flatMap((s) => s.meta.matches.map((m) => ["@match", m])),
    ...sites.flatMap((s) => s.meta.connect.map((c) => ["@connect", c])),
    ...GRANTS.map((g) => ["@grant", g]),
    ["@run-at", "document-start"],
    // Not in iframes: the bot-check solver frames the site, and a second copy would mount and fetch in there.
    ["@noframes", ""],
  ];
  if (dev) lines.push(["@require", require]);
  const w = Math.max(...lines.map(([k]) => k.length)) + 1;
  return [
    "// ==UserScript==",
    ...lines.map(([k, v]) => (v ? `// ${k.padEnd(w)}${v}` : `// ${k}`)),
    "// ==/UserScript==",
    "",
  ].join("\n");
}

const writeDevStub = {
  name: "hqolb-dev-stub",
  setup(build) {
    build.onEnd((r) => {
      if (r.errors.length) return;
      writeFileSync(devFile, header({ dev: true }));
      writeFileSync(devHttpFile, header({ dev: true, require: `http://localhost:${servePort}/hqolb.user.js` }));
      console.log(`[hqolb] built ${new Date().toLocaleTimeString()}`);
    });
  },
};

mkdirSync(join(root, "dist"), { recursive: true });

const options = {
  entryPoints: [join(root, "src/main.js")],
  outfile: outFile,
  bundle: true,
  format: "iife",
  target: "es2020",
  charset: "utf8",
  legalComments: "none",
  loader: { ".css": "text" },
  define: {
    __HQOLB_VERSION__: JSON.stringify(pkg.version),
    __HQOLB_BUILD__: JSON.stringify(new Date().toISOString()),
  },
  banner: { js: header() },
  plugins: [writeDevStub],
  logLevel: "warning",
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log("[hqolb] watching src/ ...");
} else {
  await esbuild.build(options);
}
