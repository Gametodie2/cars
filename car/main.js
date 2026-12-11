const carCanvas = document.getElementById("carCanvas");
const networkCanvas = document.getElementById("networkCanvas");
const miniMapCanvas = document.getElementById("miniMapCanvas");
const dashboardCanvas = document.getElementById("dashboardCanvas");

// ?embed=1 (inside an iframe) or a narrow screen: the network panel starts closed
const params = new URLSearchParams(location.search);
const EMBED = params.has("embed") || window.self !== window.top;
const OLD = params.has("old"); // ?old: how it was, to compare with
const DPR = () => (OLD ? 1 : Math.min(window.devicePixelRatio || 1, 2));
document.body.classList.toggle("old", OLD);
var viewport; // assigned below; layout() may run before it exists
const isNarrow = () => EMBED || window.innerWidth < 760;

function layout() {
  const narrow = isNarrow();
  document.body.classList.toggle("narrow", narrow);
  // every canvas at the screen's own resolution, so it all stays sharp
  const dpr = DPR();
  const fit = (canvas, w, h) => {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
  };
  const w = window.innerWidth - (OLD && !narrow ? 330 : 0);
  const h = window.innerHeight;
  fit(networkCanvas, OLD && !narrow ? 300 : 0, h);
  fit(carCanvas, w, h);
  const hud = narrow ? Math.max(120, Math.min(170, Math.round(window.innerHeight * 0.26))) : 240;
  dashboardCanvas.width = dashboardCanvas.height = Math.round(hud * Math.min(window.devicePixelRatio || 1, 2));
  dashboardCanvas.style.width = dashboardCanvas.style.height = hud + "px";
  if (viewport) {
    viewport.center = new Point(w / 2, h / 2);
    viewport.dpr = dpr;
  }
}
layout();
miniMapCanvas.width = 250;
miniMapCanvas.height = 250;

const carCtx = carCanvas.getContext("2d");
const networkCtx = networkCanvas.getContext("2d");

// const worldString = localStorage.getItem("world");
// const worldInfo = worldString ? JSON.parse(worldString) : null;
// const world = worldInfo ? World.load(worldInfo) : new World(new Graph());
viewport = new Viewport(carCanvas, world.zoom, world.offset);
layout();
const miniMap = new MiniMap(miniMapCanvas, world.graph, 200, DPR());

// lights and stop signs at random junctions, and a town full of cars that each pick their own way
// (signs.js, navigator.js, traffic.js)
const roadMap = new RoadMap(world.graph, world);
world.tunnels = OLD ? [] : Tunnel.find(world, roadMap);
placeSigns(world, roadMap);
// no new zebra crossings where you would not see people coming
world.markings = world.markings.filter((m) => !(m.extra && world.tunnels.some((t) => t.covers(m.center, 180))));
const town = new Town(world, roadMap, signsOf(world), [carInfo, { ...carInfo, brain: secondBrain }]);
const TRAFFIC = isNarrow() ? 16 : 24;
const COLORS = ["#e23b3b", "#f2c230", "#f5f5f5", "#1c1c1e", "#8e44ad", "#e67e22", "#16a085", "#7f8c8d"];
const randomOf = (list) => list[Math.floor(Math.random() * list.length)];
let bestCar = town.add("blue", carInfo); // the car you follow
for (let i = 1; i < TRAFFIC; i++) town.add(randomOf(COLORS), randomOf(town.carInfos));
if (town.depots.length) for (let i = 0; i < (isNarrow() ? 4 : 8); i++) town.add(randomOf(COLORS), randomOf(town.carInfos), true); // trucks

const dashboard = new Dashboard(dashboardCanvas, bestCar);
window.addEventListener("resize", layout);

// ?time=22 stops the clock there
const daylight = new Daylight(params.has("time") ? +params.get("time") || 0 : 14, params.has("time"));
const scenery = OLD ? null : new Scenery(world);
const renderer = OLD ? null : new TownRenderer(world, daylight, scenery);
if (scenery) miniMap.addWater(scenery);
const brainPanel = OLD ? null : new BrainPanel(document.getElementById("brain"), !isNarrow());
const bigMap = OLD ? null : new BigMap(world, miniMap);

/* ---- buttons ---- */

document.getElementById("dayNight").addEventListener("click", () => daylight.toggle());
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.toLowerCase() == "n") daylight.toggle();
});

/* ---- click a car, a truck or a person to go along with them ---- */

const glide = { x: 0, y: 0 }; // where the view still is, seen from the car you follow
function follow(car) {
  if (!car || car == bestCar) return;
  glide.x += bestCar.x - car.x;
  glide.y += bestCar.y - car.y;
  if (Math.hypot(glide.x, glide.y) > 3000) glide.x = glide.y = 0; // from the other side of town: no tour
  // closer by for people, and back again after that
  const isPerson = car instanceof Person;
  if (isPerson && !(bestCar instanceof Person)) [zoomBefore, zoomTo] = [viewport.zoom, 0.8];
  if (!isPerson && bestCar instanceof Person) zoomTo = zoomBefore;
  bestCar = car;
  document.body.classList.toggle("onFoot", isPerson);
}
let zoomTo = null;
let zoomBefore = 1;
carCanvas.addEventListener("wheel", () => (zoomTo = null), { passive: true });

// the car at a place in the world, or null; `reach` is how far off you may click
function carAt(place, reach) {
  let best = null;
  for (const car of town.cars) {
    const away = Math.min(distance(car, place), car.trailer ? distance(car.trailer, place) : Infinity);
    if (away < reach) [best, reach] = [car, away];
  }
  return best;
}
function pointedAt(e) {
  const place = viewport.getMouse(e);
  const person = town.people.filter((p) => distance(p, place) < Math.max(14, 14 * viewport.zoom)).sort((a, b) => distance(a, place) - distance(b, place))[0];
  const car = carAt(place, Math.max(34, 24 * viewport.zoom));
  return person && (!car || distance(person, place) < distance(car, place)) ? person : car;
}
carCanvas.addEventListener("click", (e) => follow(pointedAt(e)));
carCanvas.addEventListener("mousemove", (e) => {
  const car = pointedAt(e);
  carCanvas.style.cursor = car && car != bestCar ? "pointer" : "";
});

/* ---- the clockwork ---- */

// one step of the town: always 1/60 second, however fast the screen is
const STEP = 1 / 60;
function step() {
  town.update();
  for (const car of [...town.cars]) {
    // crashed or hopelessly stuck: a moment to see what happened, then a new trip somewhere else
    if (car.downtime < 150 && car.still < 3600) continue;
    town.remove(car);
    const fresh = town.add(car.color, car.info, car.truck);
    if (car == bestCar) bestCar = fresh || randomOf(town.cars);
  }
  world.people = town.people;
  world.cars = town.cars;
  world.bestCar = bestCar;
}

/* A 144 Hz screen draws more often than the town steps, so cars are drawn part of the way between
   their last two places. `t` is how far; returns a function that puts everything back. */
const PLACE = ["x", "y", "angle", "heading"];
const movers = () => [...town.cars, ...town.cars.filter((c) => c.trailer).map((c) => c.trailer), ...town.people];
const placeOf = ({ x, y, angle, heading }) => ({ x, y, angle, heading });
function between(t) {
  const moved = movers().filter((o) => o.was);
  const now = moved.map(placeOf);
  for (const o of moved) {
    for (const k of PLACE) if (o[k] !== undefined) o[k] = lerp(o.was[k], o[k], t);
  }
  return () => moved.forEach((o, i) => Object.assign(o, now[i]));
}

let last = null;
let behind = 0; // seconds the town still has to catch up
function animate(time) {
  requestAnimationFrame(animate);
  const began = performance.now();
  // after a while in another tab: carry on from here instead of catching up
  const seconds = last === null ? STEP : Math.min(0.1, (time - last) / 1000);
  last = time;

  if (OLD) {
    step();
    drawFrame(time, seconds);
  } else {
    for (behind += seconds; behind >= STEP; behind -= STEP) {
      for (const o of movers()) o.was = placeOf(o);
      world.tickLights();
      step();
    }
    daylight.update(seconds);
    scenery.update(seconds);
    const putBack = between(behind / STEP);
    drawFrame(time, seconds);
    putBack();
  }
  if (!document.body.classList.contains("ready")) document.body.classList.add("ready");
  measure(time, performance.now() - began);
}

function drawFrame(time, seconds) {
  if (zoomTo != null) {
    viewport.zoom += (zoomTo - viewport.zoom) * (1 - Math.exp(-seconds * 5));
    if (Math.abs(zoomTo - viewport.zoom) < 0.01) [viewport.zoom, zoomTo] = [zoomTo, null];
  }
  const left = Math.exp(-seconds * 6);
  glide.x *= left;
  glide.y *= left;
  viewport.offset.x = -bestCar.x - glide.x;
  viewport.offset.y = -bestCar.y - glide.y;
  const viewPoint = scale(viewport.getOffset(), -1);
  viewport.reset();
  if (OLD) world.draw(carCtx, viewPoint, false);
  else renderer.draw(carCtx, viewport, { cars: town.cars, people: town.people, bestCar, dpr: viewport.dpr });
  miniMap.update(viewPoint, town.cars, bestCar.color, bestCar.truck ? bestCar.nav.path().map((i) => roadMap.points[i]) : null, town.depots);
  if (bigMap) bigMap.draw(town.cars, bestCar);
  if (!(bestCar instanceof Person)) {
    dashboard.car = bestCar;
    dashboard.update(seconds);
  }

  if (brainPanel) brainPanel.draw(bestCar, seconds);
  if (networkCanvas.width) {
    const dpr = DPR();
    networkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    networkCtx.lineDashOffset = -time / 50;
    networkCtx.clearRect(0, 0, networkCanvas.width, networkCanvas.height);
    Visualizer.drawNetwork(networkCtx, bestCar.brain, networkCanvas.width / dpr, networkCanvas.height / dpr);
  }
}

// ?stats: how fast it runs
const stats = document.getElementById("stats");
stats.hidden = !params.has("stats");
const tally = { from: 0, frames: 0, work: 0 };
function measure(time, work) {
  tally.frames++;
  tally.work += work;
  if (time - tally.from < 500) return;
  if (!stats.hidden) {
    const fps = (tally.frames * 1000) / (time - tally.from);
    const view = OLD ? "old" : "new";
    stats.textContent = `${view}  ${fps.toFixed(0)} fps  ${(tally.work / tally.frames).toFixed(2)} ms per frame`;
  }
  Object.assign(tally, { from: time, frames: 0, work: 0 });
}

requestAnimationFrame(animate);
