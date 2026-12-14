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

  /* ---- the centre: wide streets with two lanes each way, see downtown.js ----
         A === B === C        === wide
         |     |     |        --- ordinary
         D === E --- F  */
  const middle = at(4228, 6658);
  const [A, B, C, E, F] = [[3340, 7500], [4268, 7500], [5200, 7500], [4309, 8350], [5220, 8350]].map((p) => point(...p));
  road([A, B], "wide");
  road([B, C], "wide");
  road([A, ...[[3368, 8080], [3392, 8180], [3455, 8270], [3555, 8327], [3680, 8345]].map((p) => point(...p)), E], "wide");
  road([E, F], "road");
  road([C, F], "road");
  road([at(3388, 6441), A], "road");
  road([at(5099, 6810), C], "road");
  road([F, at(6950, 8099)], "road");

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
    if (town == middle) {
      road([town, B], "road");
      road([B, E], "wide");
      road([E, K1], "road");
    } else road([town, K1], "road");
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
  const clear = (p, r) => added.every((s) => s.distanceToPoint(p) > r + ({ motorway: 40, ramp: 40, wide: 50 }[s.kind] || 0)) && bases.every((b) => !b.containsPoint(p) && b.distanceToPoint(p) > r - 60);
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

  /* what stands in the centre */
  const park = [[4420, 7650], [5110, 7650], [5128, 8260], [4452, 8260]].map(([x, y]) => new Point(x, y));
  const plaza = [[3790, 7890], [4150, 7890], [4165, 8200], [3790, 8200]].map(([x, y]) => new Point(x, y));
  const inPlace = (p, poly, more) => new Polygon(poly).containsPoint(p) || new Polygon(poly).distanceToPoint(p) < more;
  world.buildings = world.buildings.filter(({ base: { points: p } }) => !p.some((q) => inPlace(q, park, 30) || inPlace(q, plaza, 30)));
  world.trees = world.trees.filter((t) => !(t.center.x > 3000 && t.center.x < 5600 && t.center.y > 7100 && t.center.y < 8750));
  // buildings in a row along the road from p to q, on its right-hand side
  let seed = 0;
  const row = (p, q, { edge = 100, depth = 150, tower = false, sizes = [170, 220, 150, 250], from = 190, to = 190 }) => {
    const h = normalize(subtract(q, p));
    const n = new Point(-h.y, h.x);
    const end = distance(p, q) - to;
    for (let u = from; ; ) {
      const len = sizes[Math.floor(hash(++seed) * sizes.length)];
      if (u + len > end) break;
      const v = edge + (tower ? 78 : 62) + hash(seed + 40) * 14;
      const deep = depth + hash(seed + 80) * 30;
      const corner = (a, b) => add(add(p, scale(h, a)), scale(n, b));
      const base = new Polygon([corner(u, v), corner(u, v + deep), corner(u + len, v + deep), corner(u + len, v)]);
      const { points: c } = base;
      const around = [...c, average(c[0], c[2]), ...c.map((q, i) => average(q, c[(i + 1) % 4]))];
      const free = around.every((q) => clear(q, 75) && graph.segments.every((s) => s.distanceToPoint(q) > 85) && !inPlace(q, park, 20) && !inPlace(q, plaza, 20)) && world.buildings.every((b) => !b.base.intersectsPoly(base) && distance(average(b.base.points[0], b.base.points[2]), average(c[0], c[2])) > 120);
      if (free) world.buildings.push({ base, height: tower ? 170 + hash(seed + 120) * 110 : 200, tower });
      u += free ? len + 26 + hash(seed + 160) * 30 : 20;
    }
  };
  const D = new Point(3400, 8350);
  const tall = { tower: true };
  row(B, A, tall); // the north side
  row(C, B, tall);
  row(A, B, { ...tall, depth: 110 }); // around the square
  row(D, A, { ...tall, from: 330, depth: 120 });
  row(A, D, { ...tall, to: 330 }); // the west side
  row(E, D, { ...tall, to: 380 }); // the south side
  row(F, E, { ...tall, edge: 50 });
  row(F, C, { ...tall, edge: 50 }); // the east side
  row(C, F, { ...tall, edge: 50 });
  row(E, F, { ...tall, edge: 50 });
  // and a second row behind those
  for (const [p, q, more] of [[B, A], [C, B], [A, D, { to: 100 }], [E, D], [F, E], [F, C], [B, middle], [middle, B]]) row(p, q, { ...tall, edge: 300, from: 120, to: 120, ...more });
  const house = { edge: 50, sizes: [170, 190, 150], depth: 130, from: 150, to: 200 };
  for (const [p, q] of [[at(3388, 6441), A], [at(5099, 6810), C], [F, at(6950, 8099)], [middle, B]]) row(p, q, house), row(q, p, { ...house, from: 200, to: 150 });
  /* ---- a new quarter in the fields in the east, inside the motorway ----
     off the Hilltop road, and back to it over the railway (a level crossing)
     N0 (on the Hilltop road)
       \
          J1 ---- E1
          |       |
     ==== W1 ---- E2        ==== to the Hilltop road, over the railway
          |       |
          J3 ---- E3
          |       |
          J4 ---- E4      */
  const split = (p, q, x, y) => {
    const s = graph.segments.find((g) => (g.p1 == p && g.p2 == q) || (g.p1 == q && g.p2 == p));
    graph.segments.splice(graph.segments.indexOf(s), 1);
    const m = point(x, y);
    road([p, m], "road");
    road([m, q], "road");
    return m;
  };
  const N0 = at(10982, 1437); // on the Hilltop road, between the level crossing and the depot
  const [J1, W1, J3, J4, E1, E2, E3, E4] = [[12330, 2200], [12350, 3200], [12250, 4200], [11950, 5100], [13250, 2250], [13350, 3250], [13150, 4300], [12700, 5300]].map((p) => point(...p));
  const bend = (...pts) => pts.map((p) => point(...p));
  const quarter = [
    [N0, ...bend([11650, 1650]), J1], [J1, W1], [W1, J3], [J3, J4],
    [J1, E1], [E1, E2], [E2, E3], [E3, E4],
    [W1, E2], [J3, E3], [J4, E4],
    [W1, ...bend([11600, 3300], [10500, 3250], [10150, 2700]), at(10065, 1998)],
  ];
  for (const way of quarter) road(way, "road");
  const fresh = added.slice(-quarter.reduce((n, w) => n + w.length - 1, 0));
  world.buildings = world.buildings.filter(({ base: { points: p } }) => p.every((q) => fresh.every((s) => s.distanceToPoint(q) > 80)));
  world.trees = world.trees.filter((t) => fresh.every((s) => s.distanceToPoint(t.center) > 120));
  // houses along both sides of every street
  const homes = { edge: 50, sizes: [170, 190, 150, 210], depth: 130, from: 130, to: 130 };
  for (const way of quarter) {
    for (let i = 0; i < way.length - 1; i++) {
      row(way[i], way[i + 1], homes);
      row(way[i + 1], way[i], homes);
    }
  }
  // and trees in the gardens behind them
  for (let i = 0; i < 700; i++) {
    const c = new Point(11500 + hash(i + 5000) * 2000, 1200 + hash(i + 6000) * 4300);
    const room = fresh.every((s) => s.distanceToPoint(c) > 300) && world.buildings.every((b) => !b.base.containsPoint(c) && b.base.distanceToPoint(c) > 60);
    if (room && world.trees.every((t) => distance(t.center, c) > 150)) world.trees.push({ center: c });
  }

  // trees in the park
  const pond = { x: 4780, y: 7950, r: 125 };
  for (let i = 0; i < 400; i++) {
    const c = new Point(4420 + hash(i + 2000) * 710, 7650 + hash(i + 3000) * 610);
    const inside = new Polygon(park);
    if (!inside.containsPoint(c) || inside.distanceToPoint(c) < 60 || distance(c, pond) < pond.r + 105 || Math.abs(c.x - pond.x) < 60 || Math.abs(c.y - pond.y) < 60) continue;
    if (world.trees.every((t) => distance(t.center, c) > 125)) world.trees.push({ center: c });
  }

  // motorway, ramps and bridges are drawn on their own (renderer.js), the rest is ordinary road
  const ordinary = graph.segments.filter((s) => !["motorway", "ramp", "bridge"].includes(s.kind));
  const slip = new Set(graph.segments.filter((s) => s.kind == "ramp").flatMap((s) => [s.p1, s.p2]));
  const envelopes = () => ordinary.map((s) => {
    // at a slip road the pavement stops a bit earlier, or it would stick out on the other side
    // and where a wide road ends at a narrow one, or it would stick out there
    const wides = (p) => graph.segments.filter((o) => o.kind == "wide" && (o.p1 == p || o.p2 == p)).length;
    const cut = (p, q) => (s.kind == "wide" && wides(p) == 1 ? add(p, scale(normalize(subtract(q, p)), 50)) : slip.has(p) && s.kind != "yard" ? add(p, scale(normalize(subtract(q, p)), 42)) : p);
    const e = new Envelope(new Segment(cut(s.p1, s.p2), cut(s.p2, s.p1)), world.roadWidth + (s.kind == "wide" ? 100 : 0), world.roadRoundness);
    e.skeleton = s;
    return e;
  });
  /* ---- the railway: through the fields inside the motorway, see rails.js ----
     a smooth line through these points, from the station by the Hilltop road to the one in the south */
  const knots = [[8950, 1760], [9500, 1520], [10050, 1300], [10450, 1350], [10650, 1750], [10850, 2500], [11150, 3500], [11250, 4500],
    [10900, 5400], [10500, 6100], [9660, 7370], [9250, 8050], [8950, 8560]].map(([x, y]) => new Point(x, y));
  const curve = [];
  for (let i = 0; i < knots.length - 1; i++) {
    const [p0, p1, p2, p3] = [knots[Math.max(0, i - 1)], knots[i], knots[i + 1], knots[Math.min(knots.length - 1, i + 2)]];
    for (let k = 0; k < 40; k++) {
      const u = k / 40;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
      curve.push(new Point(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y)));
    }
  }
  curve.push(knots.at(-1));
  // the same line, a point every 20 px
  const rails = [curve[0]];
  for (let i = 1, left = 0; i < curve.length; i++) {
    const [p, q] = [curve[i - 1], curve[i]];
    const d = distance(p, q);
    let at = 20 - left;
    while (at <= d) {
      rails.push(lerp2D(p, q, at / d));
      at += 20;
    }
    left = d - (at - 20);
  }
  const railSegments = rails.slice(1).map((q, i) => new Segment(rails[i], q));
  const nearRails = (p, r) => railSegments.some((s) => Math.abs(s.p1.x - p.x) < r + 30 && Math.abs(s.p1.y - p.y) < r + 30 && s.distanceToPoint(p) < r);
  world.buildings = world.buildings.filter(({ base: { points: p } }) => [...p, average(p[0], p[2])].every((q) => !nearRails(q, 130)));
  world.trees = world.trees.filter((t) => !nearRails(t.center, 150));
  // the stations: a building next to the platform needs room, on the side away from the road
  for (const end of [rails.slice(0, 36), rails.slice(-36)]) {
    world.buildings = world.buildings.filter(({ base: { points: p } }) => p.every((q) => end.every((r) => distance(q, r) > 330)));
    world.trees = world.trees.filter((t) => end.every((r) => distance(t.center, r) > 340));
  }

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
    "// made by build-city.mjs: the hand-made town, for ?classic (main.js makes a new one on every visit)",
    "function classicWorld() {",
    `const world = World.load(${JSON.stringify(info, short)});`,
    "// pairs of points of the graph: pieces of road of a special kind",
    ...["motorway", "ramp", "bridge", "yard", "wide"].map((k) => `world.${k}s = ${JSON.stringify(kinds(k))};`),
    "// and those you may only drive from the first to the second",
    `world.oneWay = ${JSON.stringify(oneWay.map((e) => e.map((p) => graph.points.indexOf(p))))};`,
    "// the end of the motorway: where it turns into an ordinary road",
    `world.motorwayEnds = ${JSON.stringify([north, west].map((p) => graph.points.indexOf(p)))};`,
    "// the tall buildings in the centre, and the park and the square there",
    `for (const i of ${JSON.stringify(world.buildings.map((b, i) => (b.tower ? i : -1)).filter((i) => i >= 0))}) world.buildings[i].tower = true;`,
    `world.centre = ${JSON.stringify({ x0: 2900, y0: 7050, x1: 5650, y1: 8800, park: park.map(xy), plaza: plaza.map(xy), pond })};`,
    "// the railway: a point every 20 px, from one station to the other (rails.js)",
    `world.railway = ${JSON.stringify({ points: rails.map((p) => [Math.round(p.x), Math.round(p.y)]) })};`,
    `world.depots = ${JSON.stringify(depots.map((d) => ({ ...d, p: graph.points.indexOf(d.p), q: graph.points.indexOf(d.q) })), short)};`,
    "return world;",
    "}",
    "",
  ].join("\n");
}
