const carCanvas = document.getElementById("carCanvas");
const networkCanvas = document.getElementById("networkCanvas");
const miniMapCanvas = document.getElementById("miniMapCanvas");
const dashboardCanvas = document.getElementById("dashboardCanvas");

// ?embed=1 (inside an iframe) or a narrow screen: drop the network panel, keep the drive
const params = new URLSearchParams(location.search);
const EMBED = params.has("embed") || window.self !== window.top;
const OLD = params.has("old"); // ?old: how it was, to compare with
const DPR = () => (OLD ? 1 : Math.min(window.devicePixelRatio || 1, 2));
document.body.classList.toggle("old", OLD);
var view3d = null; // the 3D view, once somebody asks for it (view3d.js)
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
  const w = window.innerWidth - (narrow ? 0 : 330);
  const h = window.innerHeight;
  fit(networkCanvas, narrow ? 0 : 300, h);
  fit(carCanvas, w, h);
  const hud = narrow ? Math.max(120, Math.min(170, Math.round(window.innerHeight * 0.26))) : 240;
  dashboardCanvas.width = dashboardCanvas.height = Math.round(hud * Math.min(window.devicePixelRatio || 1, 2));
  dashboardCanvas.style.width = dashboardCanvas.style.height = hud + "px";
  if (viewport) {
    viewport.center = new Point(w / 2, h / 2);
    viewport.dpr = dpr;
  }
  if (view3d) view3d.resize(carCanvas.offsetLeft, w, h, dpr);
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
const roadMap = new RoadMap(world.graph);
placeSigns(world, roadMap);
const town = new Town(world, roadMap, signsOf(world), [carInfo, { ...carInfo, brain: secondBrain }]);
const TRAFFIC = isNarrow() ? 16 : 24;
const COLORS = ["#e23b3b", "#f2c230", "#f5f5f5", "#1c1c1e", "#8e44ad", "#e67e22", "#16a085", "#7f8c8d"];
const randomOf = (list) => list[Math.floor(Math.random() * list.length)];
let bestCar = town.add("blue", carInfo); // the car you follow
for (let i = 1; i < TRAFFIC; i++) town.add(randomOf(COLORS), randomOf(town.carInfos));

const dashboard = new Dashboard(dashboardCanvas, bestCar);
window.addEventListener("resize", layout);

// ?time=22 stops the clock there
const daylight = new Daylight(params.has("time") ? +params.get("time") || 0 : 14, params.has("time"));
const scenery = OLD ? null : new Scenery(world);
const renderer = OLD ? null : new TownRenderer(world, daylight, scenery);
if (scenery) miniMap.addWater(scenery);
const bigMap = OLD ? null : new BigMap(world, miniMap);

/* ---- 3D, and the buttons ---- */

let in3D = false;
const button3D = document.getElementById("view3d");
async function toggle3D() {
  if (OLD || button3D.disabled) return;
  if (!view3d) {
    button3D.disabled = true;
    try {
      const { View3D } = await import("./view3d.js"); // three.js only loads when you ask for it
      view3d = new View3D({ world, daylight, lamps: renderer.lamps, scenery });
      carCanvas.after(view3d.canvas);
      layout();
      button3D.disabled = false;
    } catch (e) {
      console.error(e);
      button3D.textContent = "No 3D here";
      return;
    }
  }
  in3D = !in3D;
  view3d.canvas.hidden = !in3D;
  carCanvas.style.visibility = in3D ? "hidden" : "";
  button3D.textContent = in3D ? "2D" : "3D";
}
button3D.addEventListener("click", toggle3D);
document.getElementById("dayNight").addEventListener("click", () => daylight.toggle());
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key == "3") toggle3D();
  if (e.key == "n" || e.key == "N") daylight.toggle();
});
if (params.get("view") == "3d") toggle3D();

/* ---- the clockwork ---- */

// one step of the town: always 1/60 second, however fast the screen is
const STEP = 1 / 60;
function step() {
  town.update();
  for (const car of [...town.cars]) {
    // crashed or hopelessly stuck: a moment to see what happened, then a new trip somewhere else
    if (car.downtime < 150 && car.still < 2400) continue;
    town.remove(car);
    const fresh = town.add(car.color, car.info);
    if (car == bestCar) bestCar = fresh || randomOf(town.cars);
  }
  world.people = town.people;
  world.cars = town.cars;
  world.bestCar = bestCar;
}

/* A 144 Hz screen draws more often than the town steps, so cars are drawn part of the way between
   their last two places. `t` is how far; returns a function that puts everything back. */
const PLACE = ["x", "y", "angle", "heading"];
const placeOf = ({ x, y, angle, heading }) => ({ x, y, angle, heading });
function between(t) {
  const moved = [...town.cars, ...town.people].filter((o) => o.was);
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
      for (const o of [...town.cars, ...town.people]) o.was = placeOf(o);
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
  viewport.offset.x = -bestCar.x;
  viewport.offset.y = -bestCar.y;
  const viewPoint = scale(viewport.getOffset(), -1);
  if (in3D) {
    view3d.draw({ cars: town.cars, people: town.people, bestCar, seconds });
  } else {
    viewport.reset();
    if (OLD) world.draw(carCtx, viewPoint, false);
    else renderer.draw(carCtx, viewport, { cars: town.cars, people: town.people, bestCar, dpr: viewport.dpr });
  }
  miniMap.update(viewPoint, town.cars);
  if (bigMap) bigMap.draw(town.cars, bestCar);
  dashboard.car = bestCar;
  dashboard.update(seconds);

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
    const view = OLD ? "old" : in3D ? "3D" : "new";
    stats.textContent = `${view}  ${fps.toFixed(0)} fps  ${(tally.work / tally.frames).toFixed(2)} ms per frame`;
  }
  Object.assign(tally, { from: time, frames: 0, work: 0 });
}

requestAnimationFrame(animate);
