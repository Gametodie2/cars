const carCanvas = document.getElementById("carCanvas");
const networkCanvas = document.getElementById("networkCanvas");
const miniMapCanvas = document.getElementById("miniMapCanvas");
const dashboardCanvas = document.getElementById("dashboardCanvas");

// ?embed=1 (inside an iframe) or a narrow screen: drop the network panel, keep the drive
const params = new URLSearchParams(location.search);
const EMBED = params.has("embed") || window.self !== window.top;
var viewport; // assigned below; layout() may run before it exists
const isNarrow = () => EMBED || window.innerWidth < 760;

function layout() {
  const narrow = isNarrow();
  document.body.classList.toggle("narrow", narrow);
  networkCanvas.width = narrow ? 0 : 300;
  networkCanvas.height = window.innerHeight;
  carCanvas.width = window.innerWidth - (narrow ? 0 : 330);
  carCanvas.height = window.innerHeight;
  const hud = narrow ? Math.max(120, Math.min(170, Math.round(window.innerHeight * 0.26))) : 240;
  // drawn at the screen's own resolution, so it stays sharp
  dashboardCanvas.width = dashboardCanvas.height = Math.round(hud * Math.min(window.devicePixelRatio || 1, 2));
  dashboardCanvas.style.width = dashboardCanvas.style.height = hud + "px";
  if (viewport) {
    viewport.center = new Point(carCanvas.width / 2, carCanvas.height / 2);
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
const miniMap = new MiniMap(miniMapCanvas, world.graph, 200);

// every car has the same trained brain, so one is enough
const N = 1;
// a random route through town, and lights and stop signs in random places (navigator.js, signs.js)
const roadMap = new RoadMap(world.graph);
placeSigns(world, roadMap);
let satNav = new Navigator(roadMap, world.roadWidth);
const cars = generateCars(N);
let bestCar = cars[0];
// a brain saved in this browser is only reused if it has the same shape as the current one
// (an older save without the traffic-light inputs would otherwise replace the trained brain)
const saved = JSON.parse(localStorage.getItem("bestBrain") || "null");
const sameShape = (a, b) =>
  a && a.levels.length == b.levels.length &&
  a.levels.every((l, i) => l.inputs.length == b.levels[i].inputs.length && l.outputs.length == b.levels[i].outputs.length);
if (saved && sameShape(saved, carInfo.brain)) {
  for (let i = 0; i < cars.length; i++) {
    cars[i].brain = JSON.parse(localStorage.getItem("bestBrain"));
    if (i != 0) {
      NeuralNetwork.mutate(cars[i].brain, 0.1);
    }
  }
}

const traffic = [];
const roadBorders = world.roadBorders.map((s) => [s.p1, s.p2]);

// what there is to see for the car's eyes (components/signSensor.js)
const signs = signsOf(world);
const dashboard = new Dashboard(dashboardCanvas, bestCar);
window.addEventListener("resize", layout);
animate();

function save() {
  localStorage.setItem("bestBrain", JSON.stringify(bestCar.brain));
}

function discard() {
  localStorage.removeItem("bestBrain");
}

function generateCars(N) {
  const startPoint = satNav.start;
  const startAngle = satNav.start.angle;

  const cars = [];
  for (let i = 1; i <= N; i++) {
    const car = new Car(startPoint.x, startPoint.y, 30, 50, "AI", startAngle);
    car.load(carInfo);
    cars.push(car);
  }
  return cars;
}

function animate(time) {
  for (let i = 0; i < traffic.length; i++) {
    traffic[i].update(roadBorders, []);
  }
  for (let i = 0; i < cars.length; i++) {
    cars[i].update(satNav.update(cars[i]), traffic, signs);
  }
  // crashed? a moment to see what happened, then a new trip from another place
  if (cars[0].damaged && (cars[0].downtime = (cars[0].downtime || 0) + 1) > 150) {
    satNav = new Navigator(roadMap, world.roadWidth);
    cars.splice(0, cars.length, ...generateCars(N));
  }
  cars[0].signal = satNav.signal(cars[0]);
  bestCar = cars.find(
    (c) => c.fittness == Math.max(...cars.map((c) => c.fittness))
  );

  world.cars = cars;
  world.bestCar = bestCar;

  viewport.offset.x = -bestCar.x;
  viewport.offset.y = -bestCar.y;

  viewport.reset();
  const viewPoint = scale(viewport.getOffset(), -1);
  world.draw(carCtx, viewPoint, false);
  miniMap.update(viewPoint);
  dashboard.car = bestCar;
  dashboard.update();

  for (let i = 0; i < traffic.length; i++) {
    traffic[i].draw(carCtx);
  }

  if (networkCanvas.width) {
    networkCtx.lineDashOffset = -time / 50;
    networkCtx.clearRect(0, 0, networkCanvas.width, networkCanvas.height);
    Visualizer.drawNetwork(networkCtx, bestCar.brain);
  }
  if (!document.body.classList.contains("ready")) document.body.classList.add("ready");
  requestAnimationFrame(animate);
}
