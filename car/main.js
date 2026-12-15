const carCanvas = document.getElementById("carCanvas");
const networkCanvas = document.getElementById("networkCanvas");
const miniMapCanvas = document.getElementById("miniMapCanvas");
const dashboardCanvas = document.getElementById("dashboardCanvas");

// ?embed=1 (inside an iframe) or a narrow screen: the network panel starts closed
const params = new URLSearchParams(location.search);
const EMBED = params.has("embed") || window.self !== window.top;
const OLD = params.has("old"); // ?old: how it was, to compare with
const settings = new Settings(); // graphics, weather (settings.js)
const DPR = () => (OLD ? 1 : settings.dpr());
document.body.classList.toggle("old", OLD);
var viewport; // assigned below; layout() may run before it exists
const isNarrow = () => EMBED || window.innerWidth < 760;
const touchy = () => matchMedia("(pointer: coarse)").matches; // a finger, not a mouse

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
  // the speedometer: on a phone a third of the narrow side at most
  const hud = narrow ? Math.max(110, Math.min(170, Math.round(window.innerHeight * 0.26), Math.round(Math.min(window.innerWidth, window.innerHeight) * 0.34))) : 240;
  document.body.style.setProperty("--hud", hud + "px");
  dashboardCanvas.width = dashboardCanvas.height = Math.round(hud * Math.min(window.devicePixelRatio || 1, 2));
  dashboardCanvas.style.width = dashboardCanvas.style.height = hud + "px";
  dashboardCanvas.empty = true; // a new size wipes it: draw it again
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

/* A new town on every visit (cityGen.js), unless the link has a seed: ?seed=123 is always the
   same town. ?classic is the hand-made one. */
const CLASSIC = OLD || params.has("classic");
let SEED = params.has("seed") ? parseInt(params.get("seed"), 10) >>> 0 : Math.floor(Math.random() * 1e6);
let world = CLASSIC ? classicWorld() : CityGen.generate(SEED);
// a surprise: then one with a countryside and a railway, not every town has room for them
for (let i = 0; i < 6 && !CLASSIC && !params.has("seed") && (world.messy || !world.countrys.length || !world.railway); i++) {
  SEED = Math.floor(Math.random() * 1e6);
  world = CityGen.generate(SEED);
}
viewport = new Viewport(carCanvas, world.zoom, world.offset);
layout();
const miniMap = new MiniMap(miniMapCanvas, world.graph, 200, DPR());

// lights and stop signs at random junctions, and a town full of cars that each pick their own way
// (signs.js, navigator.js, traffic.js)
const roadMap = new RoadMap(world.graph, world);
// which junction gets lights, where the zebra crossings and bus stops are: the same for the same seed
withSeed(SEED + 1, () => {
  world.tunnels = OLD ? [] : Tunnel.find(world, roadMap);
  placeSigns(world, roadMap);
  placeRoundaboutSigns(world, roadMap);
  // no new zebra crossings where you would not see people coming
  world.markings = world.markings.filter((m) => !((m.extra || m.generated) && world.tunnels.some((t) => t.covers(m.center, 180))));
  world.busLines = OLD ? [] : placeBusStops(world, roadMap);
});
Town.PEOPLE = isNarrow() ? Math.min(60, settings.preset.people) : settings.preset.people;
const town = new Town(world, roadMap, signsOf(world), [carInfo, { ...carInfo, brain: secondBrain }]);
const traffic = () => (isNarrow() ? Math.min(16, settings.preset.cars) : settings.preset.cars);
const TRAFFIC = traffic();
const COLORS = ["#e23b3b", "#f2c230", "#f5f5f5", "#1c1c1e", "#8e44ad", "#e67e22", "#16a085", "#7f8c8d"];
const randomOf = (list) => list[Math.floor(Math.random() * list.length)];
let bestCar = town.add("blue", carInfo); // the car you follow
// the special ones first: when the town is full, the room on the roads runs out for the last ones
for (const line of town.lines) for (let i = 0; i < (isNarrow() ? 1 : 2); i++) town.add(null, randomOf(town.carInfos), false, line); // buses
if (!OLD) for (const kind of Object.keys(Town.EMERGENCY)) town.add(null, carInfo, false, null, kind); // one of each
if (town.depots.length) for (let i = 0; i < (isNarrow() ? 4 : 8); i++) town.add(randomOf(COLORS), randomOf(town.carInfos), true); // trucks
for (let i = 1; i < TRAFFIC; i++) town.add(randomOf(COLORS), randomOf(town.carInfos));

const dashboard = new Dashboard(dashboardCanvas, bestCar);
window.addEventListener("resize", layout);

// ?time=22 stops the clock there
const daylight = new Daylight(params.has("time") ? +params.get("time") || 0 : 7.6, params.has("time")); // (just before the morning rush)
const scenery = OLD ? null : new Scenery(world);
// plots where a new building goes up (sites.js)
withSeed(SEED + 2, () => Site.plan(world, roadMap, scenery, OLD ? 0 : 2));
// the farms, the greenhouses, the solar panels and the wind turbines (farms.js)
withSeed(SEED + 3, () => Farms.plan(world, roadMap, scenery));
const renderer = OLD ? null : new TownRenderer(world, daylight, scenery);
if (renderer) renderer.bikeLanes = Cyclist.lanesOf(town.bikePaths);
if (renderer) renderer.map = roadMap; // for the traffic flow and the roadworks
if (scenery) miniMap.addWater(scenery);
if (world.railway && !OLD) miniMap.addRails(world.railway.points);
const brainPanel = OLD ? null : new BrainPanel(document.getElementById("brain"), false); // folded: open it to look inside
const profile = OLD ? null : new ProfileCard(document.getElementById("profile"));
const bigMap = OLD ? null : new BigMap(world, miniMap);
const weather = new Weather(settings.weather);
if (renderer) weather.snow = renderer.season.snow; // in winter it snows
const sound = new CitySound(settings.sound);
const freemode = new Freemode(world, town, roadMap);
// who lives here, and what happens after a crash (life.js, crashes.js)
if (!OLD) {
  town.life = new Life(world, roadMap, town, daylight, COLORS);
  town.accidents = new Crashes(world, roadMap, town, replace);
  renderer.life.life = town.life;
  town.sites = new Sites(world.sites, town, daylight);
  town.farms = new Farms(world, town, daylight, weather);
}
// what to do while you drive yourself, and your own car (game.js)
const game = OLD ? null : new Game(world, town, roadMap, freemode, document.getElementById("game"), toast);
const garage = OLD ? null : new Garage(document.getElementById("garage"), () => freemode.player && game.repaint());
const tilt = new Tilt(freemode.keys);
const tiltButton = document.getElementById("tiltButton");
function showTilt() {
  tiltButton.setAttribute("aria-pressed", tilt.on);
  document.body.classList.toggle("tilting", tilt.on);
}
if (game) {
  renderer.game = game;
  tiltButton.hidden = !Tilt.possible;
  tiltButton.addEventListener("click", async () => {
    const was = tilt.on;
    const on = await tilt.toggle();
    showTilt();
    toast(on ? "Tilt the phone to steer. How you hold it now is straight ahead" : was ? "Steer with the buttons again" : "The phone does not let this page feel how you hold it");
  });
  document.getElementById("garageButton").addEventListener("click", () => garage.open());
  document.querySelector("#game .again").addEventListener("click", () => (game.car && game.car.damaged ? follow(freemode.reset(), true) : game.start(game.mode)));
}
// nobody pops up (or is gone) where you are looking
town.sees = (p) => {
  const eye = freemode.free ? freemode.eye : bestCar;
  return Math.abs(p.x - eye.x) < (window.innerWidth / 2) * viewport.zoom + 60 && Math.abs(p.y - eye.y) < (window.innerHeight / 2) * viewport.zoom + 60;
};
// another car in the place of one that crashed or got stuck; null when that is not needed
function replace(car) {
  if (car.resident || car.towTruck || car.siteTruck) return null;
  return town.add(car.color, car.info, car.truck, car.bus, car.emergency && car.emergency.kind);
}

/* how many ordinary cars are just passing through now: more in the rush hours, few at night. The
   others on the road live here (life.js) and come and go by themselves */
function crowd() {
  const most = traffic();
  if (!town.life || !town.life.residents.length) return most;
  const { bustle } = town.life;
  town.life.most = Math.round(most * (0.25 + 0.75 * bustle));
  return Math.round(most * (0.2 + 0.4 * bustle));
}
const passing = () => town.cars.filter((c) => !c.truck && !c.bus && !c.emergency && !c.resident && !c.towTruck && !c.siteTruck && c.model != "farmTractor");
function tideOfCars() {
  const want = crowd();
  const now = passing();
  if (now.length < want) town.add(randomOf(COLORS), randomOf(town.carInfos));
  else if (now.length > want) {
    const gone = now.find((c) => c != bestCar && !c.damaged && !town.sees(c));
    if (gone) town.remove(gone);
  }
}

/* ---- graphics: fewer details, cars and people on a slower computer (settings.js) ---- */

function applyGraphics() {
  const preset = settings.preset;
  if (renderer) Object.assign(renderer.quality, preset);
  layout();
  const people = isNarrow() ? Math.min(60, preset.people) : preset.people;
  town.setPeople(people);
  town.setBikes(Math.round(people / 5));
  // as many ordinary cars as the setting says (trucks and buses stay)
  while (passing().length > crowd()) {
    const car = passing().reverse().find((c) => c != bestCar);
    if (!car) break;
    town.remove(car);
  }
  for (let i = passing().length; i < crowd(); i++) town.add(randomOf(COLORS), randomOf(town.carInfos));
}
applyGraphics();

const panel = new SettingsPanel(settings, {
  onGraphics: applyGraphics,
  onWeather: (mode) => {
    weather.set(mode);
    showWeather();
  },
  // a new town: the same page with another seed
  onTown: (seed) => {
    const next = new URLSearchParams(location.search);
    next.delete("classic");
    next.set("seed", seed ?? Math.floor(Math.random() * 1e6));
    location.search = next.toString();
  },
  link: () => {
    const next = new URLSearchParams(location.search);
    if (!CLASSIC) next.set("seed", SEED);
    return location.origin + location.pathname + "?" + next.toString();
  },
});
panel.showSeed(SEED, CLASSIC);

/* ---- buttons ---- */

const buttons = {
  weather: document.getElementById("weatherButton"),
  sound: document.getElementById("soundButton"),
  drive: document.getElementById("driveButton"),
  free: document.getElementById("freeButton"),
};
function showWeather() {
  buttons.weather.textContent = "Weather: " + weather.label;
}
showWeather();
function nextWeather() {
  const order = ["changing", "clear", "rain", "fog"];
  settings.weather = order[(order.indexOf(settings.weather) + 1) % order.length];
  settings.save();
  weather.set(settings.weather);
  document.getElementById("weatherPick").value = settings.weather;
  showWeather();
}
function toggleSound() {
  settings.sound = sound.toggle();
  settings.save();
  showSound();
}
function showSound() {
  buttons.sound.textContent = sound.want ? "Sound on" : "Sound off";
  buttons.sound.setAttribute("aria-pressed", sound.want);
}
showSound();
// browsers play sound only after you clicked, tapped or pressed a key: start it then
// (not for the sound button itself: that one switches it on or off)
for (const type of ["pointerdown", "keydown", "touchend"]) {
  window.addEventListener(type, (e) => e.target != buttons.sound && !(type == "keydown" && e.key.toLowerCase() == "v") && sound.wake(), { capture: true });
}
document.addEventListener("visibilitychange", () => !document.hidden && sound.on && sound.ctx && sound.ctx.resume());
function showModes() {
  buttons.drive.setAttribute("aria-pressed", freemode.driving);
  buttons.drive.textContent = freemode.driving ? (isNarrow() ? "Get out" : "Stop driving") : "Drive";
  buttons.free.setAttribute("aria-pressed", freemode.free);
  document.body.classList.toggle("freeCam", freemode.free);
  document.body.classList.toggle("driving", freemode.driving);
  // on a touch screen (or a small one) you drive with the buttons on the screen
  pad.hidden = !(freemode.driving && (isNarrow() || matchMedia("(pointer: coarse)").matches));
  if (pad.hidden) for (const b of pad.querySelectorAll("button")) release(b);
}

/* ---- the touch pad: hold a button to steer, to give gas or to brake ---- */
const pad = document.getElementById("pad");
function release(b) {
  freemode.keys[b.dataset.key] = false;
  b.classList.remove("on");
}
for (const b of pad.querySelectorAll("button")) {
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try {
      b.setPointerCapture(e.pointerId); // the finger may slide a bit: it still holds this button
    } catch {}
    freemode.keys[b.dataset.key] = true;
    b.classList.add("on");
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(type, () => release(b));
  b.addEventListener("contextmenu", (e) => e.preventDefault()); // a long press is not a menu
}

/* ---- More: on a phone the buttons you need less fold away under it ---- */
const moreButton = document.getElementById("moreButton");
function showMore(open) {
  document.body.classList.toggle("moreOpen", open);
  moreButton.setAttribute("aria-expanded", open);
}
moreButton.addEventListener("click", () => showMore(!document.body.classList.contains("moreOpen")));
// a choice made, or a tap on the map: it folds away again
document.getElementById("more").addEventListener("click", (e) => e.target.closest("button") && showMore(false));
carCanvas.addEventListener("pointerdown", () => showMore(false));

// take the wheel of a car of your own, where you are looking now; or give it back
let followedBefore = null;
function toggleDrive() {
  if (freemode.driving) {
    const car = freemode.player;
    if (game) game.stop();
    tilt.stop();
    showTilt();
    freemode.stop();
    if (game) game.show();
    const fresh = town.add(car.color, carInfo); // somebody else takes the car's place in town
    if (bestCar == car) follow(town.cars.includes(followedBefore) ? followedBefore : fresh || randomOf(town.cars), true);
    toast("You got out of the car");
  } else {
    followedBefore = bestCar;
    // the car you follow: you take the wheel. Otherwise a car on the road near where you look
    const mine = !freemode.free && !(bestCar instanceof Person) && !bestCar.truck && !bestCar.bus && !bestCar.damaged && town.cars.includes(bestCar);
    const eye = freemode.free ? freemode.eye : bestCar;
    const car = freemode.drive(eye, mine ? bestCar : null);
    if (mine) {
      followedBefore = null;
      bestCar = car; // the same place: no glide
    }
    if (!car) return;
    follow(car, true);
    if (game) game.start("free");
    toast(touchy() ? "Steer with the buttons below: gas, brake, left and right" : "Drive with W A S D or the arrow keys. R: a new car. C: get out");
  }
  showModes();
}
function toggleFree() {
  if (freemode.free) {
    freemode.free = false;
    glide.x = freemode.eye.x - bestCar.x;
    glide.y = freemode.eye.y - bestCar.y;
  } else {
    freemode.look({ x: bestCar.x + glide.x, y: bestCar.y + glide.y }, viewport.zoom);
    toast(touchy() ? "Drag to look around, pinch to zoom. Tap a car or a person to follow them" : "Drag to look around, wheel to zoom. Click a car or a person to follow them");
  }
  showModes();
}

document.getElementById("dayNight").addEventListener("click", () => daylight.toggle());
buttons.weather.addEventListener("click", nextWeather);
buttons.sound.addEventListener("click", toggleSound);
buttons.drive.addEventListener("click", (e) => {
  toggleDrive();
  e.currentTarget.blur(); // or the space bar / Enter would press it again while driving
});
buttons.free.addEventListener("click", toggleFree);
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, dialog")) return;
  const key = e.key.toLowerCase();
  if (key == "n") daylight.toggle();
  if (key == "c") toggleDrive();
  if (key == "f") toggleFree();
  if (key == "v") toggleSound();
  if (key == "i" && profile) profile.show(profile.closed);
  if (key == "l" && !farmButton.hidden) visitFarm();
  if (key == "g" && garage && freemode.driving) garage.open();
  if (key == "r" && freemode.driving) follow(freemode.reset(), true);
  if (key == "escape" && freemode.driving) toggleDrive();
  if (OLD) return;
  if (key == " " && !freemode.driving) {
    e.preventDefault();
    togglePause();
  }
  if (["1", "2", "4"].includes(key)) setSpeed(+key);
  if (key == "h") toggleHeat();
  if (key == "x") toggleWorks();
  if (key == "e") sendEmergency();
  if (key == "t") toggleNumbers();
  if (key == "p") showFps(stats.hidden);
});
// in the free camera the keys move the view, when you are not driving
const panKeys = new Set();
window.addEventListener("keydown", (e) => panKeys.add(e.key.toLowerCase()));
window.addEventListener("keyup", (e) => panKeys.delete(e.key.toLowerCase()));
window.addEventListener("blur", () => panKeys.clear());

/* ---- click a car, a truck or a person to go along with them ---- */

const glide = { x: 0, y: 0 }; // where the view still is, seen from the car you follow
function follow(car, keep = false) {
  if (!car || car == bestCar) return;
  // from the free camera: glide from where you were looking
  if (freemode.free) {
    freemode.free = false;
    glide.x = freemode.eye.x - car.x;
    glide.y = freemode.eye.y - car.y;
    bestCar = car;
    document.body.classList.toggle("onFoot", car instanceof Person);
    showModes();
    return;
  }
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
let zoomPace = 5; // how fast it gets there
// the wheel: glides to the new zoom instead of jumping, and twice as far when you turn twice as much
viewport.ownWheel = !OLD;
carCanvas.addEventListener("wheel", (e) => {
  if (OLD) return;
  const turned = Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 33 : 1)));
  zoomTo = Math.max(0.5, Math.min(5, (zoomTo ?? viewport.zoom) * Math.exp(turned * 0.0013)));
  zoomPace = 13;
}, { passive: true });

// the car at a place in the world, or null; `reach` is how far off you may click
function carAt(place, reach) {
  let best = null;
  for (const car of allCars()) {
    const away = Math.min(distance(car, place), car.trailer ? distance(car.trailer, place) : Infinity);
    if (away < reach) [best, reach] = [car, away];
  }
  return best;
}
function pointedAt(e) {
  const place = viewport.getMouse(e);
  const person = town.people.filter((p) => !p.inside && distance(p, place) < Math.max(14, 14 * viewport.zoom)).sort((a, b) => distance(a, place) - distance(b, place))[0];
  const car = carAt(place, Math.max(34, 24 * viewport.zoom));
  return person && (!car || distance(person, place) < distance(car, place)) ? person : car;
}
/* drag the map: the free camera, from where you are looking. Two fingers: pinch to zoom */
const drag = { on: false, x: 0, y: 0, moved: 0 };
const fingers = new Map(); // pointer -> where it is now
let pinch = null; // { d: how far apart the fingers were, zoom: the zoom then }
const apart = () => {
  const [a, b] = [...fingers.values()];
  return Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
};
carCanvas.addEventListener("pointerdown", (e) => {
  if (e.button != 0) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size == 2) {
    pinch = { d: apart(), zoom: viewport.zoom };
    zoomTo = null;
    drag.moved = 99; // and no click when the fingers come off
    return;
  }
  Object.assign(drag, { on: true, x: e.clientX, y: e.clientY, moved: 0 });
});
const lift = (e) => {
  fingers.delete(e.pointerId);
  if (fingers.size < 2) pinch = null;
  if (!fingers.size) return (drag.on = false);
  const [left] = fingers.values(); // one finger stays: it drags on from where it is
  Object.assign(drag, { x: left.x, y: left.y });
};
window.addEventListener("pointercancel", lift);
window.addEventListener("pointermove", (e) => {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && fingers.size >= 2) {
    // fingers apart: closer by (a smaller zoom), together: further away
    viewport.zoom = Math.max(0.5, Math.min(5, (pinch.zoom * pinch.d) / apart()));
    return;
  }
  if (!drag.on) return;
  const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
  drag.moved += Math.abs(dx) + Math.abs(dy);
  Object.assign(drag, { x: e.clientX, y: e.clientY });
  if (drag.moved < 6) return;
  if (!freemode.free) {
    freemode.look({ x: bestCar.x + glide.x, y: bestCar.y + glide.y }, viewport.zoom);
    showModes();
  }
  freemode.eye.x -= dx * viewport.zoom;
  freemode.eye.y -= dy * viewport.zoom;
});
window.addEventListener("pointerup", lift);
carCanvas.addEventListener("click", (e) => {
  if (drag.moved >= 6) return; // that was a drag, not a click
  if (works) return roadworks(viewport.getMouse(e));
  follow(pointedAt(e));
});
carCanvas.addEventListener("mousemove", (e) => {
  if (drag.on) return;
  const car = pointedAt(e);
  carCanvas.style.cursor = car && car != bestCar ? "pointer" : "";
});

/* ---- the clockwork ---- */

// every car, yours too
const allCars = () => (freemode.player ? [...town.cars, freemode.player] : town.cars);

// one step of the town: always 1/60 second, however fast the screen is
const STEP = 1 / 60;
function step() {
  town.extra = freemode.player; // so the others see you, and stop for you
  town.update();
  if (freemode.player) {
    const you = freemode.player;
    freemode.update(town.cars, town.outdoors, town.signs);
    if (game) game.update();
    if (you.damaged && !you.told) {
      you.told = true;
      toast(you.hitPerson ? "You hit somebody! R: a new car" : "Crash! R: a new car");
    }
  }
  for (const car of [...town.cars]) {
    // crashed or hopelessly stuck: a moment to see what happened, then a new trip somewhere else
    // (a real crash: help comes first, crashes.js)
    if (car.handled || car.call || (car.downtime < 150 && car.still < 5400)) continue;
    town.remove(car);
    const fresh = replace(car);
    if (car == bestCar) bestCar = fresh || randomOf(town.cars);
  }
  if (town.accidents) {
    town.life.update();
    town.accidents.update();
    town.sites.update();
    town.farms.update();
    if (town.time % 60 == 0) tideOfCars();
    // the driver you follow got out of the car, or in
    for (const [from, to] of town.swaps) {
      if (bestCar != from) continue;
      if (to) follow(to);
      else if (!town.cars.includes(from) && !town.people.includes(from)) bestCar = randomOf(town.cars);
    }
    town.swaps.length = 0;
  }
  world.people = town.people;
  world.cars = allCars();
  world.bestCar = bestCar;
}

/* A 144 Hz screen draws more often than the town steps, so cars are drawn part of the way between
   their last two places. `t` is how far; returns a function that puts everything back. */
const PLACE = ["x", "y", "angle", "heading"];
const movers = () => [...allCars(), ...town.cars.filter((c) => c.trailer).map((c) => c.trailer), ...town.people];
// remember where o is, in the same object every time
function keepPlace(o, name) {
  const p = (o[name] ||= { x: 0, y: 0, angle: 0, heading: 0 });
  p.x = o.x;
  p.y = o.y;
  p.angle = o.angle;
  p.heading = o.heading;
}
function between(t) {
  const moved = movers().filter((o) => o.was);
  for (const o of moved) {
    keepPlace(o, "now");
    const to = o.soft || o;
    for (const k of PLACE) if (o[k] !== undefined) o[k] = lerp(o.was[k], to[k], t);
  }
  const trains = town.railway ? town.railway.trains.map((r) => [r, r.s, r.cars]) : [];
  for (const [r] of trains) {
    if (!r.speed) continue;
    r.s -= r.dir * r.speed * (1 - t);
    r.place();
  }
  return () => {
    for (const o of moved) for (const k of PLACE) o[k] = o.now[k];
    for (const [r, s, cars] of trains) Object.assign(r, { s, cars });
  };
}

/* A network only knows gas or no gas, and steering all the way or not at all: in a bend a car turns in
   jerks of a degree and a half. What you see is that with the springs and the tyres in between: the
   same way, without the jerks. Call after every step: `soft` is where a car is drawn */
const turned = (d) => Math.atan2(Math.sin(d), Math.cos(d));
function settle(car) {
  const aside = car.aside || 0;
  for (const o of car.trailer ? [car, car.trailer] : [car]) {
    // (to the side for a fire engine, or the fire engine itself: traffic.js)
    const x = o.x + Math.cos(o.angle) * aside;
    const y = o.y - Math.sin(o.angle) * aside;
    const angle = o.angle - (car.lean || 0);
    const p = o.soft;
    if (!p || Math.hypot(x - p.x, y - p.y) > 45) {
      o.soft = { x, y, angle };
      o.was = { x, y, angle, heading: 0 };
      continue;
    }
    Object.assign(o.was, p);
    p.x += (x - p.x) * 0.35;
    p.y += (y - p.y) * 0.35;
    // (the same turn as the car itself, also after a whole turn round)
    p.angle += turned(angle - p.angle) * 0.22;
  }
}

/* ---- the tools: time, traffic flow, roadworks, emergencies, numbers ---- */

const clock = { speed: 1, paused: false };
const timeButtons = [...document.querySelectorAll("#viewButtons [data-speed]")];
const pauseButton = document.getElementById("pause");
function setSpeed(speed) {
  Object.assign(clock, { speed, paused: false });
  showClock();
}
function togglePause() {
  clock.paused = !clock.paused;
  showClock();
}
function showClock() {
  pauseButton.setAttribute("aria-pressed", clock.paused);
  pauseButton.textContent = clock.paused ? "Play" : "Pause";
  for (const b of timeButtons) b.setAttribute("aria-pressed", !clock.paused && +b.dataset.speed == clock.speed);
}
pauseButton.addEventListener("click", togglePause);
for (const b of timeButtons) b.addEventListener("click", () => setSpeed(+b.dataset.speed));

const heatButton = document.getElementById("heatButton");
function toggleHeat() {
  if (!renderer) return;
  renderer.heat = renderer.heat ? null : town.heat || (town.heat = new Map());
  heatButton.setAttribute("aria-pressed", !!renderer.heat);
  if (renderer.heat) toast("Traffic flow: green where cars drive the limit, red where they stand still");
}
heatButton.addEventListener("click", toggleHeat);

const worksButton = document.getElementById("worksButton");
let works = false;
function toggleWorks() {
  works = !works;
  worksButton.setAttribute("aria-pressed", works);
  document.body.classList.toggle("works", works);
  if (works) toast("Click a road to close it for roadworks, click it again to open it. X: done");
}
worksButton.addEventListener("click", toggleWorks);
// the road nearest to where you clicked: close it, or open it again
function roadworks(place) {
  let best = null;
  for (const [a, b] of roadMap.edges) {
    const key = RoadMap.key(a, b);
    if (roadMap.motorway.has(key) || roadMap.yards.has(key)) continue;
    const away = new Segment(roadMap.points[a], roadMap.points[b]).distanceToPoint(place);
    if (away < 60 && (!best || away < best.away)) best = { a, b, away };
  }
  if (!best) return toast("No street there (the motorway stays open)");
  const closed = town.close(best.a, best.b);
  toast(closed ? "Road closed: the traffic takes another way" : "Road open again");
}

function sendEmergency() {
  const car = town.cars.filter((c) => c.emergency && !c.damaged).sort((p, q) => p.emergency.siren - q.emergency.siren)[0];
  if (!car) return;
  car.emergency.siren = true;
  car.emergency.timer = 60 * 45;
  follow(car);
  toast(`The ${Town.EMERGENCY[car.emergency.kind].name.toLowerCase()} is on its way: watch the others make way`);
}
document.getElementById("sirenButton").addEventListener("click", sendEmergency);

const numbersButton = document.getElementById("numbersButton");
const numbers = document.getElementById("numbers");
function toggleNumbers() {
  numbers.hidden = !numbers.hidden;
  numbersButton.setAttribute("aria-pressed", !numbers.hidden);
}
numbersButton.addEventListener("click", toggleNumbers);
let numbersAt = 0;

// a look at the countryside: every click the next thing
const farmButton = document.getElementById("farmButton");
function visitFarm() {
  const stop = town.farms && !freemode.driving && town.farms.tour();
  if (!stop) return toast(freemode.driving ? "Stop driving first" : "This town has no countryside: try another town");
  zoomTo = null;
  freemode.look(stop.p, stop.zoom * (isNarrow() ? 1.5 : 1));
  viewport.zoom = freemode.zoom;
  showModes();
  toast(stop.words);
}
farmButton.hidden = OLD || !world.farms || !(world.farms.plots.length || world.farms.turbines.length);
farmButton.addEventListener("click", visitFarm);
function showNumbers(time) {
  if (numbers.hidden || time - numbersAt < 500) return;
  numbersAt = time;
  const s = town.stats();
  const set = (id, text) => (document.getElementById(id).textContent = text);
  set("numKmh", `${Math.round(s.kmh)} km/h`);
  set("numWaiting", `${Math.round(s.waiting * 100)}%`);
  set("numCrashes", s.crashes);
  set("numWalk", s.walk == null ? "-" : s.walk < 60 ? `${Math.round(s.walk)} s` : `${(s.walk / 60).toFixed(1)} min`);
  set("numSirens", s.sirens);
  set("numClosed", roadMap.closed.size);
  const e = world.energy;
  if (!e) return;
  set("numWind", `${e.fromWind.toFixed(1)} MW`);
  set("numSun", `${e.fromSun.toFixed(1)} MW`);
  set("numUse", `${e.use.toFixed(1)} MW`);
  set("numGreen", `${Math.round(e.green * 100)}%`);
  set("numStore", `${Math.round(e.store * 100)}%`);
  set("numWater", `${Math.round(e.water * 100)}%`);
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
    // a slow computer can't do all the steps: then the town goes a bit slower instead of the
    // screen freezing up, trying to catch up (at most 4 steps a frame: 15 frames a second)
    // (paused: no steps, and everything stays where it is drawn now; 2x and 4x: more steps a frame)
    if (!clock.paused) behind = Math.min(behind + seconds * clock.speed, STEP * 4 * clock.speed);
    for (; behind >= STEP; behind -= STEP) {
      for (const p of town.people) keepPlace(p, "was");
      world.tickLights();
      step();
      for (const car of allCars()) settle(car);
    }
    const passed = clock.paused ? 0 : seconds * clock.speed;
    daylight.update(passed);
    scenery.update(passed);
    weather.update(passed);
    const putBack = between(behind / STEP);
    drawFrame(time, seconds);
    putBack();
  }
  if (!document.body.classList.contains("ready")) document.body.classList.add("ready");
  const work = performance.now() - began;
  measure(time, work);
  const changed = settings.measure(time, work);
  if (changed) {
    applyGraphics();
    panel.refresh();
    if (!changed.up) toast(`Graphics set to ${changed.level} to keep it smooth (Settings)`);
  }
}

function drawFrame(time, seconds) {
  if (zoomTo != null) {
    viewport.zoom += (zoomTo - viewport.zoom) * (1 - Math.exp(-seconds * zoomPace));
    if (Math.abs(zoomTo - viewport.zoom) < 0.004) [viewport.zoom, zoomTo, zoomPace] = [zoomTo, null, 5];
  }
  const left = Math.exp(-seconds * 6);
  glide.x *= left;
  glide.y *= left;
  if (freemode.free) {
    // the keys move the view, as fast as the screen is wide
    const pan = 900 * seconds * viewport.zoom;
    if (!freemode.driving) {
      if (["w", "z", "arrowup"].some((k) => panKeys.has(k))) freemode.eye.y -= pan;
      if (["s", "arrowdown"].some((k) => panKeys.has(k))) freemode.eye.y += pan;
      if (["a", "q", "arrowleft"].some((k) => panKeys.has(k))) freemode.eye.x -= pan;
      if (["d", "arrowright"].some((k) => panKeys.has(k))) freemode.eye.x += pan;
    }
    viewport.offset.x = -freemode.eye.x;
    viewport.offset.y = -freemode.eye.y;
  } else {
    viewport.offset.x = -bestCar.x - glide.x;
    viewport.offset.y = -bestCar.y - glide.y;
  }
  const viewPoint = scale(viewport.getOffset(), -1);
  viewport.reset(!OLD, !OLD && Settings.withoutCard()); // (the new town fills the whole screen by itself)
  if (OLD) world.draw(carCtx, viewPoint, false);
  else renderer.draw(carCtx, viewport, { cars: allCars(), people: town.people, bestCar, dpr: viewport.dpr, railway: town.railway, senses: !!brainPanel && !brainPanel.panel.classList.contains("closed") });
  if (!OLD) {
    const css = { w: carCanvas.width / viewport.dpr, h: carCanvas.height / viewport.dpr };
    weather.draw(carCtx, css.w, css.h, viewport.dpr, seconds, viewport.zoom, settings.preset.rain);
    sound.update(seconds, { eye: viewPoint, zoom: viewport.zoom, width: css.w * viewport.zoom, cars: allCars(), rain: weather.snow ? weather.amount.rain * 0.15 : weather.amount.rain, day: 1 - daylight.dark, follow: (freemode.free && !freemode.driving) || bestCar instanceof Person ? null : bestCar, paused: clock.paused });
    if (profile) profile.update(bestCar, time);
    showNumbers(time);
  }
  miniMap.update(viewPoint, allCars(), bestCar.color, bestCar.truck || bestCar.bus ? bestCar.nav.path().map((i) => roadMap.points[i]) : null, town.depots);
  if (bigMap) bigMap.draw(allCars(), bestCar);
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

// ?stats, or the FPS button: how fast it runs. "work" is what the town itself needs for a frame; few
// frames with little work means something else is slow (graphics card, browser, remote desktop)
const stats = document.getElementById("stats");
const fpsButton = document.getElementById("fpsButton");
function showFps(on) {
  stats.hidden = !on;
  if (on) stats.textContent = "measuring...";
  fpsButton.setAttribute("aria-pressed", on);
}
showFps(params.has("stats"));
fpsButton.addEventListener("click", () => showFps(stats.hidden));
const tally = { from: 0, frames: 0, work: 0, last: 0, worst: 0 };
function measure(time, work) {
  tally.frames++;
  tally.work += work;
  if (tally.last) tally.worst = Math.max(tally.worst, time - tally.last);
  tally.last = time;
  if (time - tally.from < 500) return;
  if (!stats.hidden) {
    const fps = (tally.frames * 1000) / (time - tally.from);
    const view = OLD ? "old" : "new";
    stats.textContent = `${view}  ${fps.toFixed(0)} fps  ${(tally.work / tally.frames).toFixed(2)} ms work  slowest frame ${tally.worst.toFixed(0)} ms  ${OLD ? "" : settings.level} ${carCanvas.width}x${carCanvas.height}${Settings.withoutCard() ? "  NO GRAPHICS CARD: turn on hardware acceleration in the browser" : ""}`;
  }
  Object.assign(tally, { from: time, frames: 0, work: 0, worst: 0 });
}

requestAnimationFrame(animate);

// the card and the numbers line sit just under the buttons, however many rows those take
const toolbar = document.getElementById("viewButtons");
if (toolbar && window.ResizeObserver) {
  new ResizeObserver(() => document.body.style.setProperty("--below-bar", toolbar.offsetTop + toolbar.offsetHeight + 10 + "px")).observe(toolbar);
}

/* ---- out of the way: after a few quiet seconds the buttons and panels fade (main.css, .idle).
   Not while a menu, the settings or the big map is open, or the mouse rests on a panel. ---- */
const QUIET = 4000;
let quietTimer = 0;
function wakeUp() {
  document.body.classList.remove("idle");
  clearTimeout(quietTimer);
  quietTimer = setTimeout(() => {
    const busy = document.body.classList.contains("moreOpen") || document.querySelector("dialog[open]") || document.querySelector("#viewButtons:hover, #profile:hover, #brain:hover, #numbers:hover, #pad:hover");
    if (busy) return wakeUp();
    document.body.classList.add("idle");
  }, QUIET);
}
for (const type of ["pointermove", "pointerdown", "keydown", "wheel"]) window.addEventListener(type, wakeUp, { passive: true, capture: true });
wakeUp();
