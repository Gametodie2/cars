/* Freemode: drive a car yourself among the others (W A S D or the arrow keys), or look around the
   town with a free camera (drag to move, wheel to zoom). */

// the keys you drive with
class PlayerControls {
  static KEYS = {
    forward: ["w", "z", "arrowup"],
    reverse: ["s", "arrowdown"],
    left: ["a", "q", "arrowleft"],
    right: ["d", "arrowright"],
  };

  constructor() {
    this.forward = this.reverse = this.left = this.right = false;
    this.held = new Set();
    const set = (e, on) => {
      const key = e.key.toLowerCase();
      for (const [what, keys] of Object.entries(PlayerControls.KEYS)) {
        if (!keys.includes(key)) continue;
        this[what] = on;
        if (this.active) e.preventDefault();
      }
    };
    window.addEventListener("keydown", (e) => !e.ctrlKey && !e.metaKey && !e.altKey && set(e, true));
    window.addEventListener("keyup", (e) => set(e, false));
    window.addEventListener("blur", () => (this.forward = this.reverse = this.left = this.right = false));
  }
}

class Freemode {
  constructor(world, town, map) {
    Object.assign(this, { world, town, map });
    this.keys = new PlayerControls();
    this.player = null;
    this.borders = new BorderGrid(world.roadBorders.map((s) => [s.p1, s.p2]));
    this.free = false; // free camera
    this.eye = { x: 0, y: 0 };
  }

  get driving() {
    return !!this.player;
  }

  /* ---- driving ---- */

  // a car of your own: instead of `takeOver` (a car you follow), or on the free road nearest to `place`
  drive(place, takeOver = null) {
    const { map } = this;
    let at = null;
    let angle = 0;
    if (takeOver) {
      at = { x: takeOver.x, y: takeOver.y };
      angle = takeOver.angle;
    } else {
      const spots = [];
      for (const [x, y] of map.edges) {
        for (const [a, b] of [[x, y], [y, x]]) {
          if (!map.drives(a, b) || map.length(a, b) < 160 || map.motorway.has(RoadMap.key(a, b))) continue;
          const away = new Segment(map.points[a], map.points[b]).distanceToPoint(place);
          if (away < 1500) spots.push({ a, b, away });
        }
      }
      spots.sort((p, q) => p.away - q.away);
      const busy = (p) => [...this.town.cars, ...this.town.cars.filter((c) => c.trailer).map((c) => c.trailer)].some((c) => distance(c, p) < 130);
      for (const { a, b } of spots) {
        const h = map.heading(a, b);
        const len = map.length(a, b);
        const s = Math.max(60, Math.min(len - 60, dot(subtract(place, map.points[a]), h)));
        for (const d of [s, len / 2, 60, len - 60]) {
          const p = map.lane(a, b, d);
          if (!busy(p)) {
            at = p;
            angle = Math.atan2(-h.x, -h.y);
            break;
          }
        }
        if (at) break;
      }
    }
    if (!at) return null;
    const car = new Car(at.x, at.y, 30, 50, "PLAYER", angle, 4, "#ff6a00");
    car.load({ ...carInfo, maxSpeed: 4, brain: JSON.parse(JSON.stringify(carInfo.brain)) });
    car.maxSpeed = 4;
    car.controls = this.keys;
    Object.assign(car, { player: true, color: takeOver ? takeOver.color : "#ff6a00", gone: 0, still: 0, downtime: 0, level: 0, info: carInfo });
    const mine = Garage.choice; // your own car (game.js)
    car.model = takeOver && takeOver.model && !mine.chosen ? takeOver.model : mine.model;
    if (!takeOver || mine.chosen) car.color = mine.color;
    if (takeOver && takeOver.model) car.taken = { model: car.model, color: car.color };
    if (takeOver) {
      car.speed = takeOver.speed;
      car.driver = takeOver.driver;
      this.town.remove(takeOver);
    }
    this.keys.active = true;
    this.player = car;
    this.world.player = car;
    this.free = false;
    return car;
  }

  stop() {
    this.player = null;
    this.world.player = null;
    this.keys.active = false;
    this.keys.steer = 0;
  }

  // is p on a road (or on the motorway)?
  onRoad(p) {
    for (const [a, b] of this.map.edges) {
      const [p1, p2] = [this.map.points[a], this.map.points[b]];
      if (Math.abs(p1.x - p.x) > 1500 && Math.abs(p2.x - p.x) > 1500) continue;
      const wide = this.map.wide.has(RoadMap.key(a, b)) ? 100 : this.map.motorway.has(RoadMap.key(a, b)) ? 60 : 50;
      if (new Segment(p1, p2).distanceToPoint(p) < wide + 8) return true;
    }
    return false;
  }

  // one step, like every other car: it bumps into cars and people, the road sides only slow it down
  update(cars, people, signs = []) {
    const car = this.player;
    if (!car) return;
    car.was = car.was || { x: car.x, y: car.y, angle: car.angle };
    const near = cars.filter((c) => c.ghost != car && distance(c, car) < 300).flatMap((c) => (c.trailer ? [c, c.trailer] : [c]));
    car.update([], near, signs, people);
    // off the road: grass and kerbs are slow
    car.offRoad = (car.offRoad || 0) + 1;
    if (car.offRoad > 10) {
      car.offRoad = 0;
      car.rough = !this.onRoad(car);
    }
    if (car.rough && Math.abs(car.speed) > 1.2) car.speed *= 0.96;
    car.gone += car.speed;
    car.still = Math.abs(car.speed) < 0.05 ? car.still + 1 : 0;
    if (car.damaged) car.downtime++;
  }

  // a fresh car where the crashed one is
  reset() {
    if (!this.player) return null;
    return this.drive(this.player);
  }

  /* ---- the free camera ---- */

  look(from, zoom) {
    this.free = true;
    this.eye = { x: from.x, y: from.y };
    this.zoom = zoom;
  }
}
