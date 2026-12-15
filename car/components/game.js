/* What there is to do while you drive yourself (freemode.js): take people around in a taxi, bring
   somebody to the hospital, stop a speeder, or take the driving exam. And the garage, where you pick
   your own car, and steering by tilting the phone.

   The town does not know about any of this: your car is one more car on the road, the others stop
   for it, and the traffic lights see it coming. */
class Garage {
  static MODELS = [["saloon", "Saloon"], ["hatchback", "Hatchback"], ["estate", "Estate"], ["suv", "SUV"], ["convertible", "Convertible"], ["sports", "Sports car"], ["van", "Van"]];
  static COLORS = ["#ff6a00", "#e23b3b", "#f2c230", "#16a085", "#2b5fb3", "#8e44ad", "#f5f5f5", "#7f8c8d", "#1c1c1e", "#e86aa6"];

  // what you picked last time (in this browser)
  static get choice() {
    const c = Garage.read("cars.mine", {});
    return {
      model: Garage.MODELS.some(([m]) => m == c.model) ? c.model : "sports",
      color: Garage.COLORS.includes(c.color) ? c.color : Garage.COLORS[0],
      chosen: !!c.model,
    };
  }

  static read(key, other) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? other;
    } catch {
      return other; // (nothing kept in this browser)
    }
  }

  static write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  constructor(dialog, onChange) {
    Object.assign(this, { dialog, onChange });
    this.models = dialog.querySelector(".models");
    this.colors = dialog.querySelector(".colors");
    for (const [model, name] of Garage.MODELS) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.model = model;
      b.append(document.createElement("canvas"), name);
      b.addEventListener("click", () => this.#pick({ model }));
      this.models.append(b);
    }
    for (const color of Garage.COLORS) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.color = color;
      b.style.background = color;
      b.setAttribute("aria-label", "Colour " + (Garage.COLORS.indexOf(color) + 1));
      b.addEventListener("click", () => this.#pick({ color }));
      this.colors.append(b);
    }
    dialog.querySelector(".close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => e.target == dialog && dialog.close());
  }

  open() {
    this.#show();
    this.dialog.showModal();
  }

  #pick(change) {
    const { model, color } = { ...Garage.choice, ...change };
    Garage.write("cars.mine", { model, color });
    this.#show();
    this.onChange({ model, color });
  }

  #show() {
    const { model, color } = Garage.choice;
    for (const b of this.models.children) {
      b.setAttribute("aria-pressed", b.dataset.model == model);
      const c = b.firstElementChild;
      const pic = Vehicles.picture(b.dataset.model, color);
      c.width = 80;
      c.height = 120;
      const k = Math.min(70 / pic.w, 114 / pic.h);
      c.getContext("2d").drawImage(pic.canvas, 40 - (pic.w * k) / 2, 60 - (pic.h * k) / 2, pic.w * k, pic.h * k);
    }
    for (const b of this.colors.children) b.setAttribute("aria-pressed", b.dataset.color == color);
  }
}

/* steer by tilting the phone: `keys.steer` goes from -1 (right) to 1 (left) */
class Tilt {
  static FULL = 24; // degrees for the sharpest turn
  static DEAD = 3; // and this much does nothing

  constructor(keys) {
    this.keys = keys;
    this.on = false;
    this.handler = (e) => this.#feel(e);
  }

  static get possible() {
    return typeof DeviceOrientationEvent != "undefined" && matchMedia("(pointer: coarse)").matches;
  }

  // has to be called from a tap: an iPhone asks for permission. Returns whether it is on now
  async toggle() {
    if (this.on) return this.stop();
    try {
      if (DeviceOrientationEvent.requestPermission && (await DeviceOrientationEvent.requestPermission()) != "granted") return false;
    } catch {
      return false;
    }
    this.on = true;
    this.middle = null; // how you hold it now is straight ahead
    window.addEventListener("deviceorientation", this.handler);
    return true;
  }

  stop() {
    this.on = false;
    this.keys.steer = 0;
    window.removeEventListener("deviceorientation", this.handler);
    return false;
  }

  #feel({ beta, gamma }) {
    if (beta == null || gamma == null) return;
    const turned = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0;
    const roll = turned == 90 ? beta : turned == 270 || turned == -90 ? -beta : gamma;
    if (this.middle == null || turned != this.turned) [this.middle, this.turned] = [turned % 180 ? 0 : roll, turned];
    const lean = roll - this.middle;
    const much = Math.max(0, Math.abs(lean) - Tilt.DEAD) / (Tilt.FULL - Tilt.DEAD);
    this.keys.steer = -Math.sign(lean) * Math.min(1, much);
  }
}

class Game {
  static MODES = {
    free: { name: "Just drive", about: "Go where you like. The lights see you coming." },
    taxi: { name: "Taxi", model: "taxi", about: "Pick up who is waiting and take them where they want to go." },
    ambulance: { name: "Ambulance", model: "ambulance", about: "Fetch the patient, then quickly to the hospital. The others make way." },
    police: { name: "Police", model: "police", about: "Stay close behind the speeder until it stops." },
    exam: { name: "Driving exam", about: "Follow the blue line. You start with 100 points and pass with 70." },
  };
  static EXAM = 6; // how many places the examiner sends you to
  static PASS = 70;

  // `ask`: { panel: the elements on the page }, `say(text)`: a short message
  constructor(world, town, map, freemode, panel, say) {
    Object.assign(this, { world, town, map, freemode, panel, say });
    this.mode = "free";
    this.best = Garage.read("cars.best", {});
    this.car = null;
    this.job = null;
    this.target = null; // { p, q, along, x, y, text }
    this.route = [];
    this.leaving = []; // passengers that got out
    this.lights = new Set(town.lights.places.map((p) => p.j));
    this.limits = new Map();
    for (const m of world.markings) if (m instanceof SpeedLimit && m.pieces) for (const k of m.pieces) if (!this.limits.has(k)) this.limits.set(k, m.limit);
    for (const b of panel.querySelectorAll("[data-mode]")) b.addEventListener("click", () => (this.start(b.dataset.mode), b.blur()));
  }

  /* ---- starting and stopping ---- */

  start(mode) {
    this.#drop();
    this.mode = mode;
    this.score = 0;
    this.done = 0;
    this.over = false;
    this.#dress();
    if (this.car) this.here = this.#place(this.car);
    if (mode == "taxi") this.#fare();
    if (mode == "ambulance") this.#patient();
    if (mode == "police") this.#speeder();
    if (mode == "exam") {
      this.points = 100;
      this.faults = [];
      this.wait = {};
      this.#examine();
    }
    this.say(Game.MODES[mode].about);
    this.show();
  }

  stop() {
    this.#drop();
    this.car = null;
    this.mode = "free";
    this.show();
  }

  // whoever is in the game leaves it
  #drop() {
    const { job } = this;
    if (job && job.person) this.#out(job.person, false);
    if (job && job.thief) Object.assign(job.thief, { arrested: false, purpose: null, maxSpeed: job.was });
    Object.assign(this, { job: null, target: null, route: [] });
  }

  // the car that goes with it
  #dress() {
    const car = (this.car = this.freemode.player);
    if (!car) return;
    const { model } = Game.MODES[this.mode];
    const mine = Garage.choice;
    const own = car.taken && !mine.chosen ? car.taken : mine; // (a car you took over stays as it is)
    car.model = model || own.model;
    car.color = (model && Vehicles.MODELS[model].color) || (this.mode == "police" ? "#f5f5f5" : this.mode == "ambulance" ? "#f2d21b" : own.color);
    car.emergency = this.mode == "police" || this.mode == "ambulance" ? { kind: this.mode, siren: false, timer: Infinity } : null;
  }

  repaint() {
    this.#dress();
  }

  /* ---- where you are, and the way ---- */

  // the piece of road under p, in the direction it points: { a, b, along, side, len }
  #place(car) {
    const { map } = this;
    const dir = new Point(-Math.sin(car.angle), -Math.cos(car.angle));
    let best = null;
    for (const [x, y] of map.edges) {
      const [p, q] = [map.points[x], map.points[y]];
      const away = new Segment(p, q).distanceToPoint(car);
      if (away > 130 || (best && away >= best.away)) continue;
      const [a, b] = dot(map.heading(x, y), dir) >= 0 ? [x, y] : [y, x];
      best = { a, b, away };
    }
    if (!best) return null;
    const { a, b } = best;
    const h = map.heading(a, b);
    const rel = subtract(car, map.points[a]);
    return { ...best, along: dot(rel, h), side: dot(rel, new Point(-h.y, h.x)), len: map.length(a, b) };
  }

  // the first junction ahead, for the traffic lights (traffic.js)
  #ahead(here) {
    const { map } = this;
    let [a, b] = [here.a, here.b];
    let away = here.len - here.along;
    for (let k = 0; k < 12 && away < 600; k++) {
      const arms = map.arms.get(b) || [];
      if (arms.length > 2) return { j: b, from: a, away };
      const on = arms.find((n) => n != a);
      if (on === undefined) return null;
      away += map.length(b, on);
      [a, b] = [b, on];
    }
    return null;
  }

  // somewhere to go, so far from p (px, as the crow flies)
  #spot(p, least, most, text) {
    const { map } = this;
    const list = [];
    for (const [x, y] of map.edges) {
      const key = RoadMap.key(x, y);
      if (!map.drives(x, y) || !map.drives(y, x) || map.length(x, y) < 320) continue;
      if ([map.motorway, map.ramps, map.bridges, map.yards, map.closed].some((s) => s.has(key))) continue;
      for (const [a, b] of [[x, y], [y, x]]) {
        const along = map.length(a, b) * (0.35 + Math.random() * 0.3);
        const at = map.lane(a, b, along);
        if (this.world.tunnels.some((t) => t.covers(at, 40))) continue;
        if (this.world.markings.some((m) => m instanceof Crossing && distance(m.center, at) < 110)) continue;
        const d = distance(at, p);
        list.push({ p: a, q: b, along, x: at.x, y: at.y, text, off: d < least ? least - d : d > most ? d - most : 0 });
      }
    }
    const fine = list.filter((s) => !s.off);
    return fine.length ? Citizens.pick(fine) : list.sort((s, t) => s.off - t.off)[0] || null;
  }

  #findWay() {
    const { target, here, map } = this;
    this.route = [];
    this.far = null;
    if (!target || !here) return;
    const beside = target.any && distance(this.car, target) < 320; // (the speeder is right here)
    if (beside || (here.a == target.p && here.b == target.q && target.along > here.along - 20)) {
      this.route = [target];
      this.far = distance(this.car, target);
      return;
    }
    const found = Route.shortest(map, here.a, here.b, { p: target.p, q: target.q, exact: !target.any });
    if (!found) return;
    const way = [here.a, here.b, ...found.way];
    for (let i = 0; i < way.length - 1; i++) {
      const [a, b] = [way[i], way[i + 1]];
      const len = map.length(a, b);
      const r = Math.min(30, len / 3);
      const last = i == way.length - 2;
      const end = last ? (a == target.p ? target.along : len - target.along) : len - r;
      const from = i ? r : Math.min(len - r, here.along + 50);
      if (from < end) this.route.push(map.lane(a, b, from));
      this.route.push(map.lane(a, b, Math.max(2, end)));
    }
    this.far = this.route.reduce((s, p, i, all) => s + (i ? distance(p, all[i - 1]) : distance(p, this.car)), 0);
  }

  #goal(target) {
    this.target = target;
    this.stood = 0;
    this.#findWay();
  }

  /* ---- people ---- */

  #someone(spot, words) {
    const { p, q } = spot;
    const h = this.map.heading(p, q);
    const at = add(spot, scale(new Point(-h.y, h.x), 42)); // on the pavement
    const w = new Walker(this.town.footpaths, walkerBrain, Citizens.make(), at);
    w.heading = Math.atan2(h.x, -h.y); // looks at the road
    w.words = words;
    this.town.people.push(w);
    return w;
  }

  // into your car
  #board(person, then) {
    person.go({ x: this.car.x, y: this.car.y }, "Getting in", () => {
      person.inside = 1;
      then();
    });
  }

  // out of the car, and away
  #out(person, walks = true) {
    const { car } = this;
    if (walks && car) {
      const side = new Point(Math.cos(car.angle), -Math.sin(car.angle));
      Object.assign(person, add(car, scale(side, 18)));
      person.go(add(car, scale(side, 62)), "Arrived");
    }
    this.leaving.push({ person, time: walks ? 420 : 0 });
  }

  /* ---- the jobs ---- */

  #fare() {
    const spot = this.#spot(this.car, 350, 1600, "Pick up");
    if (!spot) return;
    const person = this.#someone(spot, "Waiting for a taxi");
    this.job = { person, riding: false };
    this.#goal(spot);
  }

  #patient() {
    const spot = this.#spot(this.car, 700, 2600, "Patient");
    if (!spot) return;
    const person = this.#someone(spot, "Hurt: waiting for the ambulance");
    this.job = { person, riding: false };
    this.#goal(spot);
    this.car.emergency.siren = true;
    this.#clock(1.15);
  }

  #speeder() {
    const { town, car } = this;
    const list = town.cars.filter((c) => c.model && !c.truck && !c.bus && !c.emergency && !c.towTruck && !c.siteTruck && !c.glide && !c.damaged && !c.resident);
    list.sort((a, b) => Math.abs(distance(a, car) - 900) - Math.abs(distance(b, car) - 900));
    const thief = list[0];
    if (!thief) return (this.job = null);
    this.job = { thief, was: thief.maxSpeed, close: 0 };
    thief.maxSpeed *= 1.12;
    thief.purpose = "Driving too fast, with the police behind it";
    this.car.emergency.siren = true;
    this.#chase();
  }

  #chase() {
    const { thief } = this.job;
    const { route, at } = thief.nav;
    const [p, q] = [route[at], route[at + 1]];
    this.target = { p, q, any: true, x: thief.x, y: thief.y, along: Math.max(5, dot(subtract(thief, this.map.points[p]), this.map.heading(p, q))), text: "Speeder" };
    this.#findWay();
  }

  #examine() {
    const last = this.done == Game.EXAM - 1;
    this.#goal(this.#spot(this.car, 600, 1800, last ? "Park here" : "Via"));
  }

  // seconds you get: the way at 50 km/h, and a bit
  #clock(slack) {
    this.left = this.far ? (this.far / 1.39 / 60) * slack + 22 : 90;
    this.full = this.left;
  }

  #win(points, words) {
    this.score += points;
    this.done++;
    this.say(`${words} +${points} points`);
    this.#keep(this.score);
  }

  #keep(score) {
    if (score <= (this.best[this.mode] || 0)) return;
    this.best[this.mode] = score;
    Garage.write("cars.best", this.best);
  }

  // you stand still at the place to be
  #there() {
    const { car, target } = this;
    const at = target && distance(car, target) < 80 && Math.abs(car.speed) < 0.12;
    this.stood = at ? this.stood + 1 : 0;
    return this.stood > 25;
  }

  /* ---- every step ---- */

  update() {
    const { freemode, town } = this;
    for (const l of this.leaving) if (--l.time <= 0 && (l.time < -1200 || !town.sees(l.person))) l.gone = true;
    if (this.leaving.some((l) => l.gone)) {
      const gone = new Set(this.leaving.filter((l) => l.gone).map((l) => l.person));
      town.people = town.people.filter((p) => !gone.has(p));
      this.leaving = this.leaving.filter((l) => !l.gone);
    }
    const car = freemode.player;
    if (!car) return;
    const t = (this.t = (this.t || 0) + 1);
    if (car != this.car) {
      // another car after a crash: a ride with somebody in it starts again
      const first = !this.car;
      this.car = car;
      if (first) this.#dress();
      else this.start(this.mode);
    }
    if (t % 12 == 0 || !this.here) {
      this.here = this.#place(car);
      car.next = this.here ? this.#ahead(this.here) : null;
      const limit = this.here && this.limits.get(RoadMap.key(this.here.a, this.here.b));
      if (limit) car.eyes.limit = limit;
    } else if (car.next) car.next.away -= car.speed;
    if (t % 45 == 0 && this.target && !this.over) this.#findWay();
    if (car.damaged && !this.over && this.mode != "free") {
      this.over = true;
      if (this.mode == "exam") this.#fault(100, "Crash");
      this.show();
    }
    if (!this.over) {
      if (this.mode == "taxi") this.#taxi();
      if (this.mode == "ambulance") this.#ambulance();
      if (this.mode == "police") this.#police();
      if (this.mode == "exam") this.#exam();
    }
    if (t % 15 == 0) this.show();
  }

  #taxi() {
    const { job, car } = this;
    if (!job) return;
    if (job.riding) this.left -= 1 / 60;
    if (job.boards || !this.#there()) return;
    if (!job.riding) {
      job.boards = true;
      this.#board(job.person, () => {
        job.boards = false;
        job.riding = true;
        job.place = Citizens.pick(Citizens.PLACES.adult);
        this.#goal(this.#spot(car, 900, 3200, "Drop off"));
        this.#clock(1.5);
        job.fare = Math.round((this.far || 1500) / 60);
        this.say(`${job.person.who.first}: "To ${job.place}, please."`);
      });
      return;
    }
    this.#out(job.person);
    const tip = Math.max(0, Math.round((this.left / this.full) * job.fare));
    this.job = null;
    this.#win(job.fare + tip, tip > job.fare / 3 ? "Fast and friendly: a good tip." : "Delivered.");
    this.#fare();
  }

  #ambulance() {
    const { job } = this;
    if (!job) return;
    this.left -= 1 / 60;
    if (this.left <= 0) {
      this.over = true;
      this.say("Too late. The other ambulance took over.");
      this.#drop();
      return this.show();
    }
    if (job.boards || !this.#there()) return;
    if (!job.riding) {
      job.boards = true;
      this.#board(job.person, () => {
        job.boards = false;
        job.riding = true;
        this.hospital ||= this.#spot(average(...this.#corners()), 0, 900, "Hospital");
        const left = this.left;
        this.#goal(this.hospital);
        this.#clock(1.05);
        this.left += left * 0.5;
        this.say("Patient on board. To the hospital!");
      });
      return;
    }
    this.#out(job.person);
    this.job = null;
    this.#win(100 + Math.round(this.left * 3), "Just in time!");
    this.#patient();
  }

  #corners() {
    const { points } = this.map;
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    return [new Point(Math.min(...xs), Math.min(...ys)), new Point(Math.max(...xs), Math.max(...ys))];
  }

  #police() {
    const { job, car, town } = this;
    if (!job) return this.t % 120 == 0 && this.#speeder();
    const { thief } = job;
    if (!town.cars.includes(thief)) {
      this.job = null;
      return this.say("It got away. Another one comes up.");
    }
    if (this.t % 20 == 0) this.#chase();
    if (job.stopped) {
      if (++job.stopped < 260) return;
      Object.assign(thief, { arrested: false, purpose: null, maxSpeed: job.was });
      this.job = null;
      return this.#speeder();
    }
    const near = distance(car, thief) < 230 || (distance(car, thief) < 300 && thief.still > 30);
    job.close = Math.max(0, job.close + (near ? 1 / 420 : -1 / 1500));
    if (job.close < 1 && !thief.damaged) return;
    job.stopped = 1;
    thief.arrested = true;
    thief.purpose = "Stopped by the police";
    car.emergency.siren = false;
    this.#win(150, thief.damaged ? "It crashed. That is the end of the chase." : "Pulled over!");
  }

  /* ---- the exam ---- */

  #fault(points, words) {
    this.points = Math.max(0, this.points - points);
    this.faults.unshift({ points, words });
    this.say(`${words}: -${points}`);
    this.show();
  }

  // once, and then not again for a while
  #once(key, points, words, pause = 300) {
    if (this.t < (this.wait[key] || 0)) return;
    this.wait[key] = this.t + pause;
    this.#fault(points, words);
  }

  // true for this many steps on end
  #long(key, is, steps) {
    const k = "~" + key;
    this.wait[k] = is ? (this.wait[k] || 0) + 1 : 0;
    return this.wait[k] > steps;
  }

  #exam() {
    const { car, here, town } = this;
    const fast = Math.abs(car.speed) * 36;
    if (car.polygon && this.t >= (this.wait.line || 0)) {
      const broke = brokeRule(car, town.signs);
      if (broke) this.#once("line", broke == "light" ? 25 : 15, broke == "light" ? "Drove through a red light" : "Did not stop at the stop line");
    }
    const limit = car.eyes.limit || 50;
    if (this.#long("fast", fast > limit + 6, 50)) this.#once("fast", fast > limit + 25 ? 10 : 5, `Too fast: ${Math.round(fast)} where ${limit} is allowed`, 480);
    if (this.#long("rough", car.rough && fast > 6, 25)) this.#once("rough", 5, "Off the road", 300);
    if (here) {
      const between = here.along > 110 && here.along < here.len - 110;
      const oneWay = !this.map.drives(here.a, here.b);
      if (this.#long("side", between && fast > 8 && (here.side < -8 || oneWay) && here.away < 100, 45)) this.#once("side", 10, oneWay ? "Wrong way in a one way street" : "On the wrong side of the road", 300);
    }
    // people who are crossing go first
    for (const p of town.outdoors || []) {
      if (p.state != "walks" || fast < 9 || !p.door) continue;
      if (distance(p.door.crossing.center, car) < 48) this.#once("person", 20, "Did not let somebody cross", 420);
    }
    // and whoever has the junction (with lights, those decide)
    const { next } = car;
    if (next && next.away < 55 && next.away > -20 && fast > 10 && !this.lights.has(next.j)) {
      const busy = town.junctions.busy.get(next.j);
      const p = this.map.points[next.j];
      if (busy && busy.from != next.from && [...busy.cars].some((c) => distance(c, p) < 110 && Math.abs(c.speed) > 0.4)) this.#once("way", 10, "Did not give way at the junction", 420);
    }
    const last = this.done == Game.EXAM - 1;
    const through = this.target && distance(car, this.target) < 75;
    if (!this.target || (last ? this.#there() : through)) {
      this.done++;
      if (this.done < Game.EXAM) return this.#examine();
      this.over = true;
      this.#keep(this.points);
      Object.assign(this, { target: null, route: [] });
      this.say(this.points >= Game.PASS ? `Passed with ${this.points} points!` : `Not passed: ${this.points} points. Try again`);
      this.show();
    }
  }

  /* ---- on the screen ---- */

  #left() {
    const s = Math.max(0, Math.ceil(this.left || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  show() {
    const { panel, mode } = this;
    panel.hidden = !this.freemode.driving;
    if (panel.hidden) return;
    for (const b of panel.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", b.dataset.mode == mode);
    const far = this.far != null && this.target ? `${Math.max(0, Math.round(this.far / 100) * 10)} m` : "";
    const best = this.best[mode] ? `best ${this.best[mode]}` : "";
    let head = "";
    let line = "";
    let bar = null;
    const job = this.job || {};
    if (mode == "taxi") {
      head = job.boards ? "Getting in..." : job.riding ? `To ${job.place}` : "Pick up your passenger";
      line = [far, job.riding && `tip until ${this.#left()}`, `${this.score} points`, best];
    } else if (mode == "ambulance") {
      head = job.boards ? "Helping the patient in..." : job.riding ? "To the hospital" : "To the patient";
      line = [far, this.#left(), `${this.score} points`, best];
      bar = this.left / this.full;
    } else if (mode == "police") {
      head = job.stopped ? "Stopped. Well done" : job.thief ? "Stay close behind it" : "Looking for a speeder";
      line = [far, `${this.score} points`, best];
      bar = job.close || 0;
    } else if (mode == "exam") {
      head = this.over ? (this.points >= Game.PASS && !this.car.damaged ? "You passed" : "Not passed") : this.done == Game.EXAM - 1 ? "Stop at the last marker" : `Place ${this.done + 1} of ${Game.EXAM}`;
      line = [!this.over && far, `${this.points} points left`, best];
      bar = this.points / 100;
    }
    if (this.over && mode != "exam") head = this.car && this.car.damaged ? "Crash" : "Too late";
    const job0 = panel.querySelector(".job");
    job0.hidden = mode == "free";
    const set = (sel, text) => {
      const el = panel.querySelector(sel);
      if (el.textContent != text) el.textContent = text;
    };
    set(".job b", head);
    set(".job span", (line || []).filter(Boolean).join(" · "));
    const gauge = panel.querySelector(".job i");
    gauge.parentElement.hidden = bar == null;
    gauge.style.width = Math.max(0, Math.min(1, bar || 0)) * 100 + "%";
    set(".job p", mode == "exam" ? (this.faults || []).slice(0, 3).map((f) => `${f.words} (-${f.points})`).join("\n") : "");
    const again = panel.querySelector(".again");
    again.hidden = !this.over;
    again.textContent = this.car && this.car.damaged ? "New car" : "Again";
  }

  // under the cars: the blue line to where you have to be, and a marker there
  drawUnder(ctx) {
    const { car, target, route } = this;
    if (!car || !target || this.over) return;
    if (route.length) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = "round";
      for (const [w, c] of [[15, "rgba(20, 70, 190, 0.35)"], [9, "rgba(64, 140, 255, 0.75)"]]) {
        ctx.lineWidth = w;
        ctx.strokeStyle = c;
        ctx.beginPath();
        ctx.moveTo(car.x, car.y);
        const dir = { x: -Math.sin(car.angle), y: -Math.cos(car.angle) };
        route.forEach((p, i) => (i || dot(subtract(p, car), dir) > 0 || route.length == 1) && ctx.lineTo(p.x, p.y));
        ctx.stroke();
      }
      ctx.restore();
    }
    const t = (performance.now() / 1400) % 1;
    const at = this.job && this.job.thief ? this.job.thief : target;
    const color = this.mode == "police" ? "255, 70, 60" : "255, 196, 60";
    ctx.save();
    ctx.lineWidth = 5;
    ctx.strokeStyle = `rgba(${color}, 0.95)`;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 42, 0, 7);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = `rgba(${color}, ${0.8 * (1 - t)})`;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 42 + t * 46, 0, 7);
    ctx.stroke();
    ctx.fillStyle = `rgba(${color}, 0.16)`;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 42, 0, 7);
    ctx.fill();
    ctx.restore();
  }

  // over everything: an arrow by your car, and the name of the place
  drawOver(ctx) {
    const { car, target } = this;
    if (!car || !target || this.over) return;
    const at = this.job && this.job.thief ? this.job.thief : target;
    const d = distance(car, at);
    if (d > 260) {
      const a = Math.atan2(at.y - car.y, at.x - car.x);
      ctx.save();
      ctx.translate(car.x + Math.cos(a) * 78, car.y + Math.sin(a) * 78);
      ctx.rotate(a);
      ctx.fillStyle = "#ffc43c";
      ctx.strokeStyle = "rgba(20, 22, 28, 0.75)";
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-9, -11);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-9, 11);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.font = "700 17px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(target.text).width + 20;
    ctx.fillStyle = "rgba(16, 18, 24, 0.88)";
    ctx.beginPath();
    ctx.roundRect(at.x - w / 2, at.y - 82, w, 28, 14);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(target.text, at.x, at.y - 67);
    ctx.restore();
  }
}
