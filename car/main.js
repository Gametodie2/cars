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
animate();

function animate(time) {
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

  viewport.offset.x = -bestCar.x;
  viewport.offset.y = -bestCar.y;

  viewport.reset();
  const viewPoint = scale(viewport.getOffset(), -1);
  world.draw(carCtx, viewPoint, false);
  miniMap.update(viewPoint, town.cars);
  dashboard.car = bestCar;
  dashboard.update();

  if (networkCanvas.width) {
    networkCtx.lineDashOffset = -time / 50;
    networkCtx.clearRect(0, 0, networkCanvas.width, networkCanvas.height);
    Visualizer.drawNetwork(networkCtx, bestCar.brain);
  }
  if (!document.body.classList.contains("ready")) document.body.classList.add("ready");
  requestAnimationFrame(animate);
}
