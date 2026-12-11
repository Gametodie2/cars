/* Breeds the little brain of the people (people.js). Run: node train-people.js saves/walker.js 90
   Lessons: follow a winding path, step around whatever stands on it, and at the kerb only step out
   when no car is coming. */
const fs = require("fs");
const [out, secs] = [process.argv[2], +process.argv[3]];
const TURN = 0.06, REACH = 42, ROOM = 6, AHEAD = 42; // as in Person
const rnd = (a, b) => a + Math.random() * (b - a);
const clone = (b) => JSON.parse(JSON.stringify(b));
const layer = (n, m) => ({
  inputs: Array(n).fill(0),
  outputs: Array(m).fill(0),
  biases: Array.from({ length: m }, () => rnd(-1, 1)),
  weights: Array.from({ length: n }, () => Array.from({ length: m }, () => rnd(-1, 1))),
});
const fresh = () => ({ levels: [layer(6, 8), layer(8, 3)] });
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

// a winding path of points 4 px apart, with things on and next to it
function lesson() {
  const path = [];
  let [x, y, a, bend] = [0, 0, rnd(-3, 3), 0];
  for (let i = 0; i < 150; i++) {
    if (i % 22 == 0) bend = Math.random() < 0.4 ? rnd(-0.09, 0.09) : rnd(-0.01, 0.01);
    a += bend;
    x += Math.cos(a) * 4;
    y += Math.sin(a) * 4;
    path.push([x, y]);
  }
  const things = [];
  for (let i = 24; i < 140; i += 18 + Math.floor(rnd(0, 20))) {
    const [px, py] = path[i];
    const [qx, qy] = path[i + 1];
    const aside = rnd(-14, 14);
    const r = Math.random() < 0.6 ? 4 : 9;
    // some of them walk towards you
    const v = r == 4 && Math.random() < 0.4 ? rnd(0.2, 0.8) : 0;
    things.push({ x: px - ((qy - py) / 4) * aside, y: py + ((qx - px) / 4) * aside, r, i, v, aside });
  }
  return { path, things, h: Math.atan2(path[1][1], path[1][0]) + rnd(-3.1, 3.1) };
}
function walk(b, { path, things: list, h }) {
  const things = list.map((t) => ({ ...t }));
  let [x, y, k, score, hits] = [0, 0, 0, 0, 0];
  for (let t = 0; t < 1100; t++) {
    for (const o of things) {
      if (!o.v) continue;
      o.i = Math.max(0, o.i - o.v / 4);
      const n = Math.floor(o.i);
      const [p, q] = [path[n], path[n + 1]];
      o.x = p[0] - ((q[1] - p[1]) / 4) * o.aside;
      o.y = p[1] + ((q[0] - p[0]) / 4) * o.aside;
    }
    while (k < path.length - 1 && Math.hypot(path[k][0] - x, path[k][1] - y) < 34) k++;
    if (k >= path.length - 1) return { score: score + (1100 - t) * 0.5, hits };
    const q = Math.atan2(path[k][1] - y, path[k][0] - x) - h;
    const bend = Math.atan2(Math.sin(q), Math.cos(q)) / Math.PI;
    const feel = [0, 0];
    for (const o of things) {
      const dx = o.x - x;
      const dy = o.y - y;
      const far = dx * Math.cos(h) + dy * Math.sin(h);
      const aside = dy * Math.cos(h) - dx * Math.sin(h);
      if (Math.hypot(dx, dy) < o.r + 2.5) {
        hits++;
        score -= 6;
      }
      if (far < -2 || far > REACH || Math.abs(aside) > o.r + ROOM) continue;
      const side = aside < 1.5 ? 0 : 1;
      feel[side] = Math.max(feel[side], 1 - Math.max(0, far) / REACH);
    }
    const [l, r, w] = ff([Math.max(0, -bend), Math.max(0, bend), 0, 0, ...feel], b);
    if (l) h -= TURN;
    if (r) h += TURN;
    if (l && r) score -= 0.5;
    if (l != r && !feel[0] && !feel[1] && Math.abs(bend) < 0.04) score -= 0.15; // no wobbling
    if (w) {
      x += Math.cos(h) * 0.7;
      y += Math.sin(h) * 0.7;
      score += Math.cos(bend * Math.PI) * 0.7;
    } else score -= 0.3;
  }
  return { score: score - 300, hits };
}
function kerb(b) {
  let s = 0;
  for (let i = 0; i < 40; i++) {
    const car = i % 2 ? rnd(0.02, 1) : 0;
    const bend = rnd(-0.05, 0.05);
    const side = i % 4 < 2 ? [0, 0] : [Math.random() < 0.5 ? rnd(0, 1) : 0, Math.random() < 0.5 ? rnd(0, 1) : 0];
    const w = ff([Math.max(0, -bend), Math.max(0, bend), 1, car, ...side], b)[2];
    const want = car < 0.25 ? 1 : 0;
    s += w == want ? 25 : -60;
  }
  return s;
}
// turn the right way, also when it has to go back
function turning(b) {
  let s = 0;
  for (let i = 0; i < 40; i++) {
    const bend = (i % 2 ? 1 : -1) * rnd(0.07, 1);
    const [l, r, w] = ff([Math.max(0, -bend), Math.max(0, bend), i % 4 < 2 ? 1 : 0, 0, 0, 0], b);
    s += (bend < 0 ? l && !r : r && !l) ? 10 : -30;
    if (!w && i % 4 < 2) s -= 30;
  }
  return s;
}

let pop = Array.from({ length: 150 }, fresh);
const T = Date.now();
let g = 0;
while (Date.now() - T < secs * 1000) {
  const lessons = [lesson(), lesson(), lesson(), lesson()];
  const score = pop.map((b) => lessons.reduce((s, l) => s + walk(b, l).score, 0) + kerb(b) * 2 + turning(b) * 2);
  const order = score.map((_, i) => i).sort((x, y) => score[y] - score[x]);
  const top = order.slice(0, 12).map((i) => pop[i]);
  g++;
  pop = [...top];
  while (pop.length < 150) {
    const b = clone(top[Math.floor(Math.random() * 12)]);
    const a = [0.05, 0.2, 0.6][Math.floor(Math.random() * 3)];
    const change = (v) => (Math.random() < 0.2 ? v + (rnd(-1, 1) - v) * a : v);
    for (const l of b.levels) {
      l.biases = l.biases.map(change);
      l.weights = l.weights.map((r) => r.map(change));
    }
    pop.push(b);
  }
}
// the best of the last ones, over many lessons
const exam = Array.from({ length: 60 }, lesson);
const graded = pop.slice(0, 12).map((b) => ({ b, hits: exam.reduce((s, l) => s + walk(b, l).hits, 0), score: exam.reduce((s, l) => s + walk(b, l).score, 0) + (kerb(b) + turning(b)) * 30 }));
graded.sort((x, y) => y.score - x.score);
const best = graded[0].b;
let wrong = 0;
for (let i = 0; i < 2000; i++) {
  const car = Math.random() < 0.5 ? 0 : rnd(0.3, 1);
  if (ff([0, rnd(0, 0.05), 1, car, 0, 0], best)[2] != (car ? 0 : 1)) wrong++;
}
let turned = 0;
for (let i = 0; i < 100; i++) turned += turning(best) / 100;
console.log("turns", turned, "generations", g, "frames touching something", graded[0].hits, "in 60 walks, wrong at the kerb", wrong, "of 2000, score", graded[0].score | 0);
fs.writeFileSync(out, "// the little brain of the people (train-people.js)\nconst walkerBrain = " + JSON.stringify(best) + ";\n");
