// Builds car/dist: one minified script instead of ~40 separate ones.
// Why: Cloudflare's Rocket Loader rewrote every <script> and loaded them out of order,
// so the page showed empty canvases for seconds. One bundle with data-cfasync="false" loads straight away.
// usage: node build.mjs
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const dist = path.join(here, "dist");
const html = readFileSync(path.join(here, "index.html"), "utf8");

// keep the exact order of the <script> tags
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
// A saved world stores far more than World.load reads (every tree's full geometry, 15-decimal
// coordinates...). Keep only what the loaders use, rounded to 2 decimals: same world, a fraction of the bytes.
const r2 = (n) => Math.round(n * 100) / 100;
const pt = (p) => ({ x: r2(p.x), y: r2(p.y) });
const seg = (s) => ({ p1: pt(s.p1), p2: pt(s.p2) });
const poly = (p) => ({ points: p.points.map(pt) });
function slimWorld(src) {
  const start = src.indexOf("(") + 1;
  const w = JSON.parse(src.slice(start, src.lastIndexOf(")")));
  const slim = {
    graph: { points: w.graph.points.map(pt), segments: w.graph.segments.map(seg) },
    roadWidth: w.roadWidth,
    roadRoundness: w.roadRoundness,
    buildingWidth: w.buildingWidth,
    buildingMinLength: w.buildingMinLength,
    spacing: w.spacing,
    treeSize: w.treeSize,
    envelopes: w.envelopes.map((e) => ({ skeleton: seg(e.skeleton), poly: poly(e.poly) })),
    roadBorders: w.roadBorders.map(seg),
    buildings: w.buildings.map((b) => ({ base: poly(b.base), height: b.height })),
    trees: w.trees.map((t) => ({ center: pt(t.center) })),
    laneGuides: w.laneGuides.map(seg),
    markings: w.markings,
    zoom: w.zoom,
    offset: w.offset,
  };
  return src.slice(0, start) + JSON.stringify(slim) + src.slice(src.lastIndexOf(")"));
}
const read = (s) => {
  const txt = readFileSync(path.join(here, s), "utf8");
  if (!s.endsWith(".world")) return txt;
  const slim = slimWorld(txt);
  console.log(`world ${s}: ${(txt.length / 1048576).toFixed(2)}MB -> ${(slim.length / 1048576).toFixed(2)}MB`);
  return slim;
};
let code = srcs.map((s) => `/* ${s} */\n` + read(s)).join(";\n");

// the 3D view loads on demand and stays a file of its own, with a version in its name for the cache
const version = (src) => createHash("sha1").update(src).digest("hex").slice(0, 10);
const scenery3d = readFileSync(path.join(here, "scenery3d.js"), "utf8");
const view3d = readFileSync(path.join(here, "view3d.js"), "utf8").replace('"./scenery3d.js"', `"./scenery3d.js?v=${version(scenery3d)}"`);
const hash3d = version(view3d);
code = code.replace('import("./view3d.js")', `import("./view3d.js?v=${hash3d}")`);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
const raw = path.join(dist, "bundle.raw.js");
writeFileSync(raw, code);
// whitespace + syntax only: these are classic scripts that share globals, so names must stay
execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["--yes", "esbuild@0.24.0", raw, "--minify-whitespace", "--minify-syntax", "--charset=utf8", `--outfile=${path.join(dist, "bundle.js")}`],
  { stdio: "inherit", shell: process.platform === "win32" }
);
rmSync(raw);
const hash = createHash("sha1").update(readFileSync(path.join(dist, "bundle.js"))).digest("hex").slice(0, 10);

let out = html.replace(/\s*<script src="[^"]+"><\/script>/g, "");
out = out.replace("</body>", `    <script data-cfasync="false" src="bundle.js?v=${hash}"></script>\n  </body>`);
const cssHash = createHash("sha1").update(readFileSync(path.join(here, "main.css"))).digest("hex").slice(0, 10);
out = out.replace('href="main.css"', `href="main.css?v=${cssHash}"`);
out = out.replace("<head>", `<head>\n    <meta charset="utf-8" />`);
writeFileSync(path.join(dist, "index.html"), out);
for (const f of ["main.css", "favicon.ico"]) cpSync(path.join(here, f), path.join(dist, f));
writeFileSync(path.join(dist, "view3d.js"), view3d);
writeFileSync(path.join(dist, "scenery3d.js"), scenery3d);
cpSync(path.join(here, "vendor"), path.join(dist, "vendor"), { recursive: true });
cpSync(path.join(here, "assets"), path.join(dist, "assets"), { recursive: true });
cpSync(path.join(here, "world", "car.png"), path.join(dist, "car.png"));
console.log(`dist ready: ${srcs.length} scripts -> bundle.js?v=${hash}`);
