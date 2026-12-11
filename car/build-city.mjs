/* Makes world/saves/city.world out of home.world: the same town, plus a motorway around it and depots
   for the trucks. Only needed again when one of those changes: node build-city.mjs
   (joining all the road sides takes a few seconds, too long to do on every visit) */
import fs from "fs";
import vm from "vm";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, f), "utf8").replace(/^﻿+/, "");
const el = () => ({ getContext: () => ({}), style: {}, addEventListener() {} });
const box = { console, Math, JSON, document: { createElement: el, getElementById: el }, Image: class {} };
box.window = box;
vm.createContext(box);
const scripts = [...read("index.html").matchAll(/<script src="\.\/(world\/js\/[^"]+)"/g)].map((m) => m[1]);
const out = vm.runInContext([...scripts.map(read), read("world/saves/home.world"), read("components/utils.js"), `(${city})()`].join("\n;\n"), box);
fs.writeFileSync(path.join(here, "world/saves/city.world"), out);
console.log("city.world", (out.length / 1e6).toFixed(1), "MB");

function city() {
  const { graph } = world;
  const at = (x, y) => graph.points.reduce((a, p) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(a.x - x, a.y - y) ? p : a));
  const point = (x, y) => {
    const p = new Point(x, y);
    graph.points.push(p);
    return p;
  };
  const added = [];
  const oneWay = []; // pairs of points: you may only drive from the first to the second
  const road = (points, kind) => {
    for (let i = 0; i < points.length - 1; i++) {
      const s = new Segment(points[i], points[i + 1]);
      s.kind = kind;
      graph.segments.push(s);
      added.push(s);
      if (kind == "motorway" || kind == "ramp") oneWay.push([points[i], points[i + 1]]);
    }
  };

  /* ---- the motorway: two carriageways, one each way, around the town ---- */

  const smooth = (stops) => {
    // a smooth line (Catmull-Rom) through all of them; the first and last only give the direction
    const line = [];
    for (let i = 1; i < stops.length - 2; i++) {
      const [p0, p1, p2, p3] = stops.slice(i - 1, i + 3);
      const n = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 5);
      for (let j = 0; j < n; j++) {
        const s = j / n;
        line.push(p1.map((_, k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * s + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * s * s + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * s ** 3)));
      }
    }
    line.push(stops.at(-2));
    return line;
  };
  const north = at(12862, 0);
  const west = at(1471, 6958);
  const xy2 = (p) => [p.x, p.y];
  const line = smooth([[12000, 500], xy2(north), [14000, -380], [14900, 500], [15000, 2000], [14500, 4000], [13500, 5900], [12200, 7400], [10890, 8600], [9500, 9350], [8000, 9720], [6500, 9760], [5300, 9760], [4200, 9620], [3000, 9150], [2200, 8450], [1650, 7700], xy2(west), [1493, 6356]]);
  const marks = [0];
  for (let i = 1; i < line.length; i++) marks.push(marks[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = marks.at(-1);
  // `off` px to the right of the middle, s px along it, for something that drives from north to west
  const spot = (s, off) => {
    let i = marks.findIndex((m) => m >= s);
    i = Math.max(4, Math.min(line.length - 5, i < 0 ? line.length : i));
    const j = Math.max(1, Math.min(line.length - 1, marks.findIndex((m) => m >= s)));
    const k = (s - marks[j - 1]) / (marks[j] - marks[j - 1]);
    const h = normalize(new Point(line[i + 4][0] - line[i - 4][0], line[i + 4][1] - line[i - 4][1]));
    const c = [0, 1].map((n) => line[j - 1][n] + (line[j][n] - line[j - 1][n]) * k);
    return [c[0] - h.y * off, c[1] + h.x * off];
  };
  const where = (x, y) => marks[line.reduce((b, p, i) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(line[b][0] - x, line[b][1] - y) ? i : b), 0)];
  const HALF = 78; // from the middle of the motorway to the middle of a carriageway
  const gap = (s) => {
    const k = Math.min(1, Math.min(s, total - s) / 750);
    return HALF * k * k * (3 - 2 * k);
  };

  const INTERCHANGES = [
    { s: where(10890, 8600), road: at(9889, 7596) }, // where the road to the south east ended
    { s: where(4250, 9620), road: at(4228, 6658) }, // and a new road out of the middle of town
  ];
  const SERVICE = where(5950, 9760); // a depot along the motorway
  const IN = 900;

  const exits = []; // where something joins or leaves, so there has to be a point there
  for (const { s } of INTERCHANGES) exits.push(s - IN, s + IN);
  const stops = [];
  for (let s = 150; s < total - 80; s += 150) stops.push(s);
  const cuts = (extra) => [...stops.filter((s) => extra.every((e) => Math.abs(e - s) > 80)), ...extra].sort((x, y) => x - y);
  const carriageway = (side, extra) => {
    const found = new Map();
    const pts = cuts(extra).map((s) => {
      const p = point(...spot(s, side * gap(s)));
      if (extra.includes(s)) found.set(s, p);
      return p;
    });
    const all = [north, ...pts, west];
    road(side > 0 ? all : all.reverse(), "motorway");
    return found;
  };
  const toWest = carriageway(1, [...exits, SERVICE - 560, SERVICE + 560]); // on the side of the town
  const toNorth = carriageway(-1, exits);

  // off the carriageway on the right, up to the crossroads, and down to the carriageway again
  const RAMP = [[-800, 88], [-700, 108], [-600, 138], [-500, 180], [-400, 234], [-310, 293], [-230, 348], [-150, 394], [-75, 422]];
  for (const { s, road: town } of INTERCHANGES) {
    const K1 = point(...spot(s, 430));
    const K2 = point(...spot(s, -430));
    const b1 = point(...spot(s, 200));
    const b2 = point(...spot(s, -200));
    road([town, K1], "road");
    road([K1, b1], "road");
    road([b1, b2], "bridge");
    road([b2, K2], "road");
    const down = [...RAMP].reverse().map(([u, v]) => [-u, v]);
    const make = (side) => (list) => list.map(([u, v]) => point(...spot(s + side * u, side * v)));
    const [near, far] = [make(1), make(-1)];
    road([toWest.get(s - IN), ...near(RAMP), K1], "ramp");
    road([K1, ...near(down), toWest.get(s + IN)], "ramp");
    road([toNorth.get(s + IN), ...far(RAMP), K2], "ramp");
    road([K2, ...far(down), toNorth.get(s - IN)], "ramp");
  }

  /* ---- the depots: a yard next to the road, with a way in at one end and out at the other ---- */

  const depots = [];
  const NAMES = ["North", "Hilltop", "East", "West", "Motorway", "South"];
  const depot = (x, y, side) => {
    // the piece of road it is at
    const near = graph.segments.reduce((a, s) => (s.distanceToPoint(new Point(x, y)) < a.distanceToPoint(new Point(x, y)) ? s : a));
    let h = normalize(subtract(near.p2, near.p1));
    if (near.length() < 720) throw new Error("not enough straight road for a depot at " + [x, y] + ": " + near.length());
    const mid = add(near.p1, scale(h, dot(subtract(new Point(x, y), near.p1), h)));
    let n = new Point(-h.y, h.x);
    if (dot(n, new Point(...side)) < 0) n = scale(n, -1);
    const place = (u, v) => add(add(mid, scale(h, u)), scale(n, v));
    const put = (u, v) => {
      const p = place(u, v);
      return point(p.x, p.y);
    };
    const A = put(-335, 0);
    const B = put(335, 0);
    const whole = near.p1;
    graph.segments.splice(graph.segments.indexOf(near), 1);
    for (const [p, q] of [[whole, A], [A, B], [B, near.p2]]) {
      const s = new Segment(p, q);
      s.kind = near.kind;
      if (added.includes(near)) added.push(s);
      graph.segments.push(s);
    }
    const P = put(-150, 235);
    const Q = put(150, 235);
    road([A, put(-272, 95), put(-222, 175), P, Q, put(222, 175), put(272, 95), B], "yard");
    finish(place, P, Q, n);
  };
  const finish = (place, P, Q, n) => {
    const base = [[-160, 305], [160, 305], [160, 435], [-160, 435]].map(([u, v]) => place(u, v));
    const yard = [[-235, 180], [235, 180], [235, 470], [-235, 470]].map(([u, v]) => place(u, v));
    depots.push({ name: NAMES[depots.length], p: P, q: Q, base, yard, door: place(0, 305), out: n });
  };
  depot(2790, 2070, [-1, 0]); // the long road in the north
  depot(11614, 910, [-1, -1]); // the hilltop, far to the north east
  depot(7370, 4830, [1, -1]); // the east side
  depot(2400, 6160, [0, 1]); // the west side
{
    // along the motorway: off it, past the warehouse and on again, in one direction
    const [x, y] = spot(SERVICE, HALF);
    const mid = new Point(x, y);
    const ahead = new Point(...spot(SERVICE + 50, HALF));
    const h = normalize(subtract(ahead, mid));
    const n = new Point(-h.y, h.x);
    const place = (u, v) => add(add(mid, scale(h, u)), scale(n, v));
    const put = (u, v) => {
      const p = place(u, v);
      return point(p.x, p.y);
    };
    const P = put(-150, 260);
    const Q = put(150, 260);
    const way = [toWest.get(SERVICE - 560), put(-450, 42), put(-345, 112), put(-250, 196), P, Q, put(250, 196), put(345, 112), put(450, 42), toWest.get(SERVICE + 560)];
    road(way, "yard");
    oneWay.push(...way.slice(1).map((p, i) => [way[i], p]));
    finish((u, v) => place(u, v + 25), P, Q, n);
  }
  depot(8274, 6899, [1, 1]); // the south east

  /* ---- and the world around them ---- */

  const bases = depots.map((d) => new Polygon(d.yard));
  const clear = (p, r) => added.every((s) => s.distanceToPoint(p) > r + (s.kind == "motorway" || s.kind == "ramp" ? 40 : 0)) && bases.every((b) => !b.containsPoint(p) && b.distanceToPoint(p) > r - 60);
  const housesBefore = world.buildings.length;
  world.buildings = world.buildings.filter(({ base: { points: p } }) => [...p, average(p[0], p[2]), ...p.map((q, i) => average(q, p[(i + 1) % 4]))].every((q) => clear(q, 75)));
  world.trees = world.trees.filter((t) => clear(t.center, 140));
  const hash = (i) => ((Math.sin(i * 91.17) * 43758.5) % 1 + 1) % 1;
  for (const [i, s] of added.filter((s) => s.kind == "motorway").entries()) {
    if (hash(i) < 0.35) continue;
    const d = normalize(subtract(s.p2, s.p1));
    const k = (hash(i + 500) < 0.5 ? -1 : 1) * (300 + hash(i + 900) * 260);
    const c = add(average(s.p1, s.p2), scale(new Point(-d.y, d.x), k));
    if (clear(c, 140) && graph.segments.every((g) => g.distanceToPoint(c) > 150) && world.trees.every((t) => distance(t.center, c) > 160)) world.trees.push({ center: c });
  }
  // motorway, ramps and bridges are drawn on their own (renderer.js), the rest is ordinary road
  const ordinary = graph.segments.filter((s) => !["motorway", "ramp", "bridge"].includes(s.kind));
  const slip = new Set(graph.segments.filter((s) => s.kind == "ramp").flatMap((s) => [s.p1, s.p2]));
  const envelopes = () => ordinary.map((s) => {
    // at a slip road the pavement stops a bit earlier, or it would stick out on the other side
    const cut = (p, q) => (slip.has(p) && s.kind != "yard" ? add(p, scale(normalize(subtract(q, p)), 42)) : p);
    const e = new Envelope(new Segment(cut(s.p1, s.p2), cut(s.p2, s.p1)), world.roadWidth, world.roadRoundness);
    e.skeleton = s;
    return e;
  });
  world.envelopes = envelopes();
  world.roadBorders = Polygon.union(envelopes().map((e) => e.poly));
  console.log("houses", housesBefore, "->", world.buildings.length, "road sides", world.roadBorders.length, "motorway px", Math.round(total));

  // only what World.load needs, with short numbers
  const xy = (p) => ({ x: p.x, y: p.y });
  const ends = (s) => ({ p1: xy(s.p1), p2: xy(s.p2) });
  const poly = (p) => ({ points: p.points.map(xy) });
  const short = (k, v) => (typeof v == "number" ? Math.round(v * 1000) / 1000 : v);
  const { roadWidth, roadRoundness, buildingWidth, buildingMinLength, spacing, treeSize, zoom, offset } = world;
  const info = {
    graph: { points: graph.points.map(xy), segments: graph.segments.map(ends) },
    roadWidth, roadRoundness, buildingWidth, buildingMinLength, spacing, treeSize, zoom, offset,
    envelopes: world.envelopes.map((e) => ({ skeleton: ends(e.skeleton), poly: poly(e.poly) })),
    roadBorders: world.roadBorders.map(ends),
    buildings: world.buildings.map((b) => ({ base: poly(b.base), height: b.height })),
    trees: world.trees.map((t) => ({ center: xy(t.center) })),
    laneGuides: [],
    markings: world.markings.filter((m) => m.type != "target").map((m) => ({ ...m })),
  };
  const kinds = (k) => graph.segments.filter((s) => s.kind == k).map((s) => [graph.points.indexOf(s.p1), graph.points.indexOf(s.p2)]);
  return [
    "// made by build-city.mjs",
    `const world = World.load(${JSON.stringify(info, short)});`,
    "// pairs of points of the graph: pieces of road of a special kind",
    ...["motorway", "ramp", "bridge", "yard"].map((k) => `world.${k}s = ${JSON.stringify(kinds(k))};`),
    "// and those you may only drive from the first to the second",
    `world.oneWay = ${JSON.stringify(oneWay.map((e) => e.map((p) => graph.points.indexOf(p))))};`,
    "// the end of the motorway: where it turns into an ordinary road",
    `world.motorwayEnds = ${JSON.stringify([north, west].map((p) => graph.points.indexOf(p)))};`,
    `world.depots = ${JSON.stringify(depots.map((d) => ({ ...d, p: graph.points.indexOf(d.p), q: graph.points.indexOf(d.q) })), short)};`,
    "",
  ].join("\n");
}
