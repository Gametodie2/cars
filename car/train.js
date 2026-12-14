/* Headless genetic training for the traffic-light brain. Not part of the site (build.mjs only
   bundles what index.html loads). Open train.html?gens=40 and read window.__train.
   The brain is never told to stop at red: it gets the light as two inputs, and driving
   through red ends a car's run. Whatever keeps driving longest is what the next generation is built on. */
const params = new URLSearchParams(location.search);
const N = +params.get("n") || 100;
const STEPS = +params.get("steps") || 700;
const GENS = +params.get("gens") || 40;

const T = { gen: 0, log: [], best: null, done: false };
window.__train = T;

const lights = prepareLights(world);
const grid = new BorderGrid(world.roadBorders.map((s) => [s.p1, s.p2]));
const start = world.markings.find((m) => m instanceof Start);
const startAngle = -angle(start.directionVector) + Math.PI / 2;
const clone = (b) => JSON.parse(JSON.stringify(b));

// Transfer learning. The saved brain (2 rays + speed -> 4 hidden -> 4 outputs) already drives.
// It gets 2 light inputs and 2 extra hidden "light neurons" that only listen to those inputs.
// Its driving weights are frozen; evolution only changes the light neurons' wiring, so learning
// to stop can never make it a worse driver. What the light neurons do is up to the training.
const DRIVE_IN = 3, LIGHT_IN = 2, DRIVE_H = 4, LIGHT_H = 2;
function expand(brain) {
  const b = clone(brain);
  const L0 = b.levels[0];
  const L1 = b.levels[1];
  if (L0.inputs.length === DRIVE_IN + LIGHT_IN && L0.outputs.length === DRIVE_H + LIGHT_H) return b;
  // level 0: inputs 3 -> 5, outputs 4 -> 6
  for (let i = 0; i < LIGHT_IN; i++) L0.weights.push(new Array(DRIVE_H).fill(0));
  L0.inputs = new Array(DRIVE_IN + LIGHT_IN).fill(0);
  for (const row of L0.weights) for (let h = 0; h < LIGHT_H; h++) row.push(0);
  for (let h = 0; h < LIGHT_H; h++) L0.biases.push(1); // a light neuron starts silent (bias above any input it gets)
  L0.outputs = new Array(DRIVE_H + LIGHT_H).fill(0);
  // level 1: 2 more inputs (the light neurons), starting with no influence
  for (let h = 0; h < LIGHT_H; h++) L1.weights.push(new Array(L1.outputs.length).fill(0));
  L1.inputs = new Array(DRIVE_H + LIGHT_H).fill(0);
  return b;
}
const r = () => Math.random() * 2 - 1;
function mutateLights(b, amount) {
  const L0 = b.levels[0];
  const L1 = b.levels[1];
  for (let i = DRIVE_IN; i < DRIVE_IN + LIGHT_IN; i++)
    for (let h = DRIVE_H; h < DRIVE_H + LIGHT_H; h++) L0.weights[i][h] = lerp(L0.weights[i][h], r(), amount);
  for (let h = DRIVE_H; h < DRIVE_H + LIGHT_H; h++) L0.biases[h] = lerp(L0.biases[h], r(), amount);
  for (let h = DRIVE_H; h < DRIVE_H + LIGHT_H; h++)
    for (let o = 0; o < L1.outputs.length; o++) L1.weights[h][o] = lerp(L1.weights[h][o], r() * 2, amount);
}
let best = expand(window.__seed || carInfo.brain);

function makeCar(brain) {
  const c = new Car(start.center.x, start.center.y, 30, 50, "AI", startAngle);
  c.load(carInfo);
  c.brain = brain;
  c.redStops = 0;
  return c;
}

// Where a car approaching light `l` starts: D px before it, in its lane. Lanes run against the
// marking's directionVector (checked against the road centre line: right-hand traffic).
function spawnAt(l, D) {
  const d = l.directionVector;
  return { x: l.center.x + d.x * D, y: l.center.y + d.y * D, angle: -angle(d) + Math.PI / 2 };
}

// Every brain drives up to every light, each light starting at a random phase that all brains
// share, so they are compared on exactly the same situations. Score: distance driven, but a run
// that ends at a red light keeps only a quarter of it, so "ran the red" never beats "waited".
function evaluate(brains) {
  const stats = brains.map(() => ({ score: 0, ranRed: 0, metRed: 0, waited: 0, crashed: 0 }));
  for (const entry of lights) {
    world.frameCount = Math.floor(Math.random() * 3000);
    const D = 250 + Math.random() * 200;
    const s0 = spawnAt(entry.light, D);
    const cars = brains.map((b) => {
      const c = new Car(s0.x, s0.y, 30, 50, "AI", s0.angle);
      c.load(carInfo);
      c.brain = b;
      return c;
    });
    for (let step = 0; step < STEPS; step++) {
      world.tickLights();
      let alive = 0;
      for (const c of cars) {
        if (c.damaged) continue;
        c.update(grid.near(c.x, c.y), [], lights);
        if (!c.damaged) alive++;
        const [near, red] = c.lightReading || [0, 0];
        if (red == 1 && near > 0.3) c.metRed = true;
        if (red == 1 && near > 0.3 && Math.abs(c.speed) < 0.05) c.waited = true;
      }
      if (!alive) break;
    }
    cars.forEach((c, i) => {
      // ran a red light: keep a quarter. hit a wall: keep half. still driving at the end: all of it
      stats[i].score += c.ranRed ? c.fittness * 0.25 : c.damaged ? c.fittness * 0.5 : c.fittness;
      if (c.ranRed) stats[i].ranRed++;
      else if (c.damaged) stats[i].crashed++;
      if (c.metRed) stats[i].metRed++;
      if (c.waited) stats[i].waited++;
    });
  }
  return stats;
}

function generation() {
  const brains = [];
  for (let i = 0; i < N; i++) {
    const b = clone(best);
    if (i > 0) mutateLights(b, i < N / 2 ? 0.15 : 0.5);
    brains.push(b);
  }
  const stats = evaluate(brains);
  const order = stats.map((s, i) => i).sort((x, y) => stats[y].score - stats[x].score);
  const top = stats[order[0]];
  best = clone(brains[order[0]]);
  // the unmutated parent (brain 0) as a baseline: did this generation actually beat it?
  T.log.push({
    gen: T.gen,
    score: Math.round(top.score),
    parent: Math.round(stats[0].score),
    redsMet: top.metRed,
    crashed: top.crashed,
    ranRed: top.ranRed,
    waited: top.waited,
  });
  T.best = best;
  T.gen++;
}

function loop() {
  if (T.gen >= GENS) {
    T.done = true;
    return;
  }
  generation();
  setTimeout(loop, 0);
}
setTimeout(loop, 50);
