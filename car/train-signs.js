/* Breeds the four sign neurons (red/green, yellow, yellow + speed, stop line) of the brain. Run:
     node train-signs.js saves/stop_signs.car out.car 140      (in, out, seconds)
   The driving neurons stay frozen. Every brain drives thousands of random approaches to lights and
   stop signs on a simulated straight road, with the car's own physics (car.js), sensors
   (signSensor.js) and light cycle (world.js). Points are lost for running a sign, driving backwards,
   speeding, waiting far from the line, and for touching the steering: signs are about the pedals. */
const fs = require("fs");
const info = new Function(
  fs.readFileSync(process.argv[2], "utf8") + ";return carInfo",
)();
const seed = info.brain;
const out = process.argv[3],
  secs = +process.argv[4];
const rnd = (a, b) => a + Math.random() * (b - a),
  clone = (b) => JSON.parse(JSON.stringify(b)),
  lerp = (a, b, t) => a + (b - a) * t;
const HEARS = { 4: [3, 5], 5: [4], 6: [4, 2], 7: [6] };
function ff(x, b) {
  for (const l of b.levels) {
    const y = [];
    for (let j = 0; j < l.biases.length; j++) {
      let s = 0;
      for (let i = 0; i < x.length; i++) s += x[i] * l.weights[i][j];
      y.push(s > l.biases[j] ? 1 : 0);
    }
    x = y;
  }
  return x;
}
const RAYS = [
  [0.15, 0.9],
  [0, 0.895],
  [0.3, 0.9],
  [0.1, 0.8],
  [0, 0.92],
  [0.5, 0.93],
];
function lesson() {
  const kind = Math.random() < 0.3 ? "stop" : "light";
  const n = Math.random() < 0.5 ? 3 : 4,
    cyc = n * 4;
  const v = Math.random() < 0.5 ? rnd(0, 1.64) : 1.6;
  const L = {
    kind,
    n,
    cyc,
    d: rnd(200, 345),
    v,
    ray: RAYS[(Math.random() * RAYS.length) | 0],
    t0: rnd(0, cyc * 60) | 0,
  };
  if (kind == "light" && Math.random() < 0.6) {
    const reach = (L.d - 25) / 1.58;
    L.t0 = ((120 - (reach + rnd(-90, 30))) | 0) + cyc * 60 * 20;
  }
  return L;
}
function run(b, L) {
  let d = L.d,
    v = L.v,
    stood = 0,
    stopped = false,
    pen = 0,
    ray = L.ray,
    o = [1, 0, 0, 0];
  for (let t = 0; t < 1500; t++) {
    if (o[0]) v += 0.08;
    if (o[3]) v -= 0.08;
    v = Math.max(-4, Math.min(8, v));
    if (v > 0) v -= 0.04;
    if (v < 0) v += 0.04;
    if (Math.abs(v) < 0.04) v = 0;
    d -= v;
    if (v > 1.75) return 1e4;
    if (v < 0) pen += 2;
    const c = Math.floor((L.t0 + t) / 60) % L.cyc,
      col = c < 2 ? 2 : c < 4 ? 1 : 0;
    if (L.kind == "light") {
      if (col == 0 && d < 31 && d > -25) return 1e4;
    } else if (!stopped && d < 42) return 1e4;
    if (d < -30) return t + pen;
    if (v == 0 && d > 80) pen += 1;
    const x = [L.ray[0], L.ray[1], v / 8, 0, 0, 0, 0];
    const near = d > 0 && d < 350 ? 1 - (d * L.n2) / 350 : 0;
    if (L.kind == "light") x[3 + col] = near;
    else {
      if (d > 0 && d < 80 && Math.abs(v) < 0.05) {
        if (++stood >= 60) stopped = true;
      } else stood = 0;
      if (!stopped) x[6] = near;
    }
    if (t % 7 == 0) ray = RAYS[(Math.random() * RAYS.length) | 0];
    x[0] = ray[0];
    x[1] = ray[1];
    o = ff(x, b);
    if (v != 0 && (x[3] || x[4] || x[5] || x[6])) {
      const base = ff([ray[0], ray[1], v / 8, 0, 0, 0, 0], b);
      if (base[1] != o[1] || base[2] != o[2]) pen += 4;
    }
  }
  return 1e4;
}
function mut(b, a) {
  const P = [[4], [5], [6], [7], [5, 6], [4, 5, 6, 7]];
  for (const h of P[(Math.random() * 6) | 0]) {
    for (const i of HEARS[h])
      b.levels[0].weights[i][h] = lerp(
        b.levels[0].weights[i][h],
        rnd(-1, 1),
        a,
      );
    b.levels[0].biases[h] = lerp(b.levels[0].biases[h], rnd(-0.2, 1), a);
    const only = Math.random();
    for (let o = 0; o < 4; o++) {
      if (only < 0.3 && (o == 0 || o == 3)) continue;
      b.levels[1].weights[h][o] =
        only < 0.3 || ((o == 1 || o == 2) && Math.random() < 0.5)
          ? rnd(-0.1, 0.1)
          : lerp(b.levels[1].weights[h][o], rnd(-1, 1), a);
    }
  }
  return b;
}
let pop = [seed];
const T = Date.now();
let g = 0;
const mk = (n) =>
  Array.from({ length: n }, () => {
    const L = lesson();
    L.n2 = rnd(0.97, 1.03);
    return L;
  });
while (Date.now() - T < secs * 1000) {
  const k = pop.length;
  const all = [...pop];
  while (all.length < 120) {
    const p = pop[(Math.random() * k) | 0];
    all.push(mut(clone(p), [0.05, 0.15, 0.4, 1][(Math.random() * 4) | 0]));
  }
  const Ls = mk(80);
  const sc = all.map((b) => Ls.reduce((s, L) => s + run(b, L), 0));
  const ord = sc.map((_, i) => i).sort((x, y) => sc[x] - sc[y]);
  pop = ord.slice(0, 8).map((i) => all[i]);
  g++;
}
const Ls = mk(4000);
let best = null;
for (const b of pop) {
  const r = Ls.map((L) => run(b, L));
  const f = r.filter((x) => x >= 1e4).length;
  const s = r.reduce((a, c) => a + c, 0);
  if (!best || s < best.s) best = { b, s, f };
}
const r = Ls.map((L) => [L.kind, run(best.b, L)]);
console.log(
  out,
  "gens",
  g,
  "failed of 4000:",
  best.f,
  "mean frames",
  (
    r.filter((x) => x[1] < 1e4).reduce((a, c) => a + c[1], 0) /
    (4000 - best.f)
  ).toFixed(0),
  "light fails",
  r.filter((x) => x[0] == "light" && x[1] >= 1e4).length,
);
info.brain = best.b;
fs.writeFileSync(out, "let carInfo = " + JSON.stringify(info) + ";\n");
