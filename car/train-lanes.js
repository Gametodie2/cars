/* Breeds the part of the drivers' brains that picks a lane (4 neurons), and puts it into
   saves/city.car. Run: node train-lanes.js
     in:  the arrow on this lane says left, straight on, right; the sat nav says left, straight on, right
     out: go to the left lane, go to the right lane */
const fs = require("fs");
const rnd = (a, b) => a + Math.random() * (b - a);
const HIDDEN = 4;
const cases = [];
const ARROWS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1]];
for (const arrow of ARROWS) {
  for (let goal = -1; goal < 3; goal++) {
    const want = [0, 1, 2].map((i) => (i == goal ? 1 : 0));
    let out = [0, 0];
    // no arrow or no goal yet: stay. May it go there from this lane? Stay. Otherwise: that way
    if (goal >= 0 && arrow.some(Boolean) && !arrow[goal]) out = goal < arrow.indexOf(1) ? [1, 0] : [0, 1];
    cases.push({ x: [...arrow, ...want], out });
  }
}
const layer = (n, m) => ({ biases: Array.from({ length: m }, () => rnd(0.05, 1)), weights: Array.from({ length: n }, () => Array.from({ length: m }, () => rnd(-1, 1))) });
// how many it gets right, and by how wide a margin
const grade = ([a, b]) => {
  let right = 0;
  let margin = 1;
  for (const { x, out } of cases) {
    const sums = a.biases.map((v, j) => x.reduce((s, w, i) => s + w * a.weights[i][j], 0) - v);
    const h = sums.map((s) => (s > 0 ? 1 : 0));
    const last = b.biases.map((v, j) => h.reduce((s, w, i) => s + w * b.weights[i][j], 0) - v);
    last.forEach((s, j) => (right += (s > 0 ? 1 : 0) == out[j] ? 1 : 0));
    margin = Math.min(margin, ...sums.map(Math.abs), ...last.map(Math.abs));
  }
  return right + Math.min(0.9, margin * 3);
};
const breed = () => {
  let pop = Array.from({ length: 200 }, () => [layer(6, HIDDEN), layer(HIDDEN, 2)]);
  let best = null;
  for (let g = 0; g < 800; g++) {
    const graded = pop.map((b) => ({ b, score: grade(b) })).sort((x, y) => y.score - x.score);
    best = graded[0];
    if (best.score > cases.length * 2 + 0.15) break;
    const top = graded.slice(0, 15).map((o) => o.b);
    pop = [...top];
    while (pop.length < 200) {
      const b = JSON.parse(JSON.stringify(top[Math.floor(Math.random() * top.length)]));
      const a = [0.05, 0.2, 0.7][Math.floor(Math.random() * 3)];
      for (const l of b) {
        l.biases = l.biases.map((v) => (Math.random() < 0.2 ? Math.max(0.05, v + (rnd(0, 1) - v) * a) : v));
        l.weights = l.weights.map((r) => r.map((v) => (Math.random() < 0.2 ? v + (rnd(-1, 1) - v) * a : v)));
      }
      pop.push(b);
    }
  }
  return best;
};
let best = { score: 0 };
for (let i = 0; i < 12 && best.score < cases.length * 2; i++) best = breed();
console.log("right:", Math.floor(best.score), "of", cases.length * 2, "margin", ((best.score % 1) / 3).toFixed(2));
if (best.score < cases.length * 2) process.exit(1);
const [A, B] = best.b;

// into a brain: the new inputs go in front of the last one (the depot)
function splice(brain) {
  const [one, two] = brain.levels;
  if (one.inputs.length > 15) throw new Error("this brain can pick lanes already");
  const zeros = (n) => Array(n).fill(0);
  const old = one.outputs.length;
  one.weights = one.weights.map((r) => [...r, ...zeros(HIDDEN)]);
  one.weights.splice(14, 0, ...A.weights.map((r) => [...zeros(old), ...r]));
  one.biases.push(...A.biases);
  one.inputs = zeros(21);
  one.outputs = zeros(old + HIDDEN);
  two.weights = [...two.weights.map((r) => [...r, 0, 0]), ...B.weights.map((r) => [0, 0, 0, 0, ...r])];
  two.biases.push(...B.biases);
  two.inputs = zeros(old + HIDDEN);
  two.outputs = zeros(6);
}
const file = __dirname + "/saves/city.car";
const text = fs.readFileSync(file, "utf8");
const { carInfo, secondBrain } = new Function(text + ";return { carInfo, secondBrain }")();
splice(carInfo.brain);
splice(secondBrain);
fs.writeFileSync(file, text.replace(/let carInfo = .*;/, () => `let carInfo = ${JSON.stringify(carInfo)};`).replace(/const secondBrain = .*;/, () => `const secondBrain = ${JSON.stringify(secondBrain)};`));
