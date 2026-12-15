/* Building sites. On an empty plot along a street a new building goes up. Nothing happens by the clock:
   one job makes the next one possible.
   - The digger digs the pit bit by bit and puts the earth on heaps along the edge. The loader brings
     that to the dump truck, and when that is full it takes the earth out of town
   - Steel bars go in the pit, then the concrete mixer comes and pumps it full
   - Lorries bring pallets, the tower crane lifts them up, and with those the builders make the next
     storey. Then walls and windows
   The trucks are ordinary cars with a brain: they drive here over the road (Errand, life.js) and away
   again. Everybody has a job, walks round the pit, and goes home at night. Once a building has stood
   there a while and nobody looks, the next one starts.

   Everything is in the frame of the plot: u along the street, v away from the middle of the road. */
class Site {
  static PHASES = ["Digging the pit", "Pouring the floor", "Building the storeys", "Walls and windows", "Finished"];
  static WALLS = 110; // seconds for the walls and the windows
  static STANDS = 240; // and how long it is there before something new comes
  static LOADS = 9; // scoops of earth in a dump truck
  static PALLETS = 2; // for one storey
  static FLOOR = 42; // the height of a storey, like the towers (renderer.js)
  static V0 = 86; // the fence along the street
  static LAY = 112; // the middle of the strip where the trucks stop
  static JOBS = ["Foreman", "Banksman", "Concrete worker", "Steel fixer", "Rigger"];

  constructor({ p, q, along, o, h, n, w, d }) {
    Object.assign(this, { p, q, along, o, h, n, w, d });
    this.v1 = 216; // where the building starts: the loader needs room in front of it
    this.depth = this.v1 + d + 46 - Site.V0;
    this.half = w / 2 + 78;
    this.base = this.rect(-w / 2, this.v1, w, d);
    this.yard = this.rect(-this.half, Site.V0, this.half * 2, this.depth);
    this.middle = this.at(0, this.v1 + d / 2);
    this.crane = { ...this.at(-w / 2 - 42, this.v1 + d * 0.55), a: Math.random() * 6, r: 150, hook: 120, hold: false, k: 0, wait: 0 };
    this.stack = this.at(w / 2 + 42, this.v1 + d * 0.62);
    this.cols = Math.round(w / 34); // of the pit, and it is dug in three rows
    this.hut = { u: w / 2 + 40, v: this.v1 + d + 12 };
    this.spoilV = this.v1 - 23; // the heaps of earth lie along the front of the pit
    this.lay = this.at(-w * 0.12 + 6, Site.LAY);
    this.angle = Math.atan2(-h.x, -h.y); // of a truck on the strip
    this.truck = null; // on the strip: { model, t, load }
    this.coming = null; // a car on its way here
    this.next = 4; // seconds until the next truck is called
    this.t = 0;
    this.people = [];
  }

  at(u, v) {
    return new Point(this.o.x + this.h.x * u + this.n.x * v, this.o.y + this.h.y * u + this.n.y * v);
  }

  rect(u, v, w, d) {
    return [this.at(u, v), this.at(u + w, v), this.at(u + w, v + d), this.at(u, v + d)];
  }

  get phase() {
    const { step: i } = this;
    const k = [this.dug / (this.cols * 6), this.steel * 0.4 + this.concrete * 0.6, this.built / this.floors, this.t / Site.WALLS, this.t / Site.STANDS][i];
    return { i, name: Site.PHASES[i], k: Math.max(0, Math.min(1, k)) };
  }

  get done() {
    return this.step == 4;
  }

  get floors() {
    return Math.round(this.building.height / Site.FLOOR);
  }

  // how high it is now, and the floor the builders stand on
  get high() {
    return this.step < 2 ? 0 : this.step == 2 ? Math.max(0.2, this.built) * Site.FLOOR : this.building.height;
  }

  get deck() {
    return this.step == 2 ? Math.floor(this.built) * Site.FLOOR : 0;
  }

  get top() {
    return this.building.height + 105;
  }

  /* ---- finding a plot ---- */

  // up to `count` plots along ordinary streets with nothing on them; adds their buildings to the world
  static plan(world, map, scenery, count) {
    const houses = world.buildings.map((b) => ({ m: average(b.base.points[0], b.base.points[2]), pts: b.base.points, extra: b.garden ? b.garden.points : [], b }));
    const spots = [];
    const centre = world.graph.points.reduce((s, p) => add(s, scale(p, 1 / world.graph.points.length)), new Point(0, 0));
    for (const [x, y] of map.edges) {
      const key = RoadMap.key(x, y);
      if (!map.drives(x, y) || !map.drives(y, x) || [map.motorway, map.ramps, map.bridges, map.yards, map.wide, map.country, map.closed].some((s) => s && s.has(key))) continue;
      const len = map.length(x, y);
      if (len < 460) continue;
      for (const [a, b] of [[x, y], [y, x]]) {
        const h = map.heading(a, b);
        const n = new Point(-h.y, h.x);
        for (let along = 190; along < len - 190; along += 45) {
          const o = add(map.points[a], scale(h, along));
          for (const [w, d] of [[230, 160], [190, 140], [150, 120]]) {
            if (along < w / 2 + 115 || along > len - w / 2 - 115) continue;
            const site = new Site({ p: a, q: b, along, o, h, n, w, d });
            if (!Site.#free(site, world, houses, scenery)) continue;
            spots.push({ site, score: distance(o, centre) - w * 4 + site.razes.length * 250 + TownRenderer.hash(o.x, o.y) * 900 });
            break;
          }
        }
      }
    }
    spots.sort((a, b) => a.score - b.score);
    const sites = [];
    for (const { site } of spots) {
      if (sites.length == count) break;
      if (sites.some((s) => distance(s.middle, site.middle) < 1400)) continue;
      sites.push(site);
    }
    for (const [k, s] of sites.entries()) {
      s.building = Object.assign(new Building(new Polygon(s.base), 0), { tower: true, site: s });
      s.fresh();
      // one at the start, the other one half way up
      if (k) Object.assign(s, { step: 2, dug: s.cols * 6, steel: 1, concrete: 1, stock: 2, placed: 3, built: 1.4 });
      else s.dug = Math.floor(s.cols * 1.5);
      for (let c = 0; !k && c < s.dug; c++) s.spoil[c % 3] += 0.5;
      world.buildings.push(s.building);
      world.buildings = world.buildings.filter((b) => !s.razes.includes(b));
      const yard = new Polygon(s.rect(-s.half - 45, Site.V0 - 20, s.half * 2 + 90, s.depth + 65));
      world.trees = world.trees.filter((t) => !yard.containsPoint(t.center));
    }
    return (world.sites = sites);
  }

  static #free(site, world, houses, scenery) {
    const yard = new Polygon(site.rect(-site.half - 12, Site.V0, site.half * 2 + 24, site.depth + 14));
    const { middle } = site;
    // a few old houses may make room for it, no towers
    site.razes = [];
    for (const { m, pts, extra, b } of houses) {
      if (distance(m, middle) > 520) continue;
      if (![...pts, ...extra, m].some((p) => yard.containsPoint(p)) && !new Polygon(pts).intersectsPoly(yard)) continue;
      if (b.tower || site.razes.length == 7) return false;
      site.razes.push(b);
    }
    const dots = [];
    for (let i = 0; i <= 6; i++) for (let k = 0; k <= 5; k++) dots.push(site.at(lerp(-site.half, site.half, i / 6), lerp(Site.V0 + 24, Site.V0 + site.depth, k / 5)));
    if (scenery && dots.some((p) => scenery.wet(p, 40))) return false;
    if ((world.tunnels || []).some((t) => t.covers(middle, 260))) return false;
    if (world.graph.segments.some((s) => dots.some((p) => s.distanceToPoint(p) < 100))) return false;
    if (world.railway && world.railway.points.some(([x, y]) => Math.hypot(x - middle.x, y - middle.y) < site.half + 190)) return false;
    if ([...(world.depots || []), ...(world.mall ? [world.mall] : [])].some((d) => distance(d.door, middle) < 700)) return false;
    const { centre } = world;
    if (centre && centre.pond && distance(centre.pond, middle) < 600) return false;
    if (centre && centre.park && centre.park.points && dots.some((p) => inPolygon(p, centre.park.points))) return false;
    // (a truck turns in and out here: not by a light, a stop line or a crossing)
    return world.markings.every((m) => distance(m.center, site.o) > 175 || m instanceof SpeedLimit || m instanceof LaneArrow);
  }

  // the next building, another one than the last
  fresh() {
    this.building.height = Site.FLOOR * (3 + Math.floor(Math.random() * 3));
    Object.assign(this, {
      step: 0, t: 0, next: 4,
      dug: 0, // scoops out of the pit
      spoil: Array(Math.ceil(this.w / 38)).fill(0), // and what lies along the edge, per heap
      steel: 0, concrete: 0, // 0 .. 1
      stock: 0, placed: 0, built: 0, // pallets on the ground, pallets on the building, storeys
      digger: { u: -this.w / 2 + 80, v: this.v1 + this.d * 0.45, a: Math.PI, reach: 34, load: 0, k: 0, wait: 0, row: 0 },
      loader: { u: this.w / 2 + 34, v: this.v1 - 60, a: Math.PI, load: 0, lift: 0, legs: [], wait: 0 },
      machines: true,
    });
    if (this.item) Object.assign(this.item, { height: this.building.height, light: null, shadowKey: null });
  }
}

/* what happens on the sites: the machines, the trucks and the builders */
class Sites {
  constructor(sites, town, daylight = { hour: 10 }) {
    Object.assign(this, { list: sites, town, daylight });
    if (!town.footpaths.doors.length) return;
    for (const s of sites) {
      Site.JOBS.forEach((job, k) => {
        const who = Citizens.make(k ? "adult" : "senior");
        who.job = job;
        who.mood = "At work";
        const at = { u: s.hut.u - 30 + k * 12, v: s.hut.v - 14 };
        const w = new Walker(town.footpaths, walkerBrain, who, s.at(at.u, at.v));
        Object.assign(w, { builder: s, role: k, at, place: "ground", color: k ? (k == 1 ? "#e8e337" : "#ff7a1a") : "#e8e337", style: "cap", hair: k ? "#ffc21a" : "#f5f5f5", extra: null, pace: 0.34, rest: 30 + k * 40 });
        w.words = "Starting work";
        s.people.push(w);
        town.people.push(w);
      });
    }
  }

  update() {
    const dt = 1 / 60;
    const { town } = this;
    const { hour } = this.daylight;
    this.open = hour > 6.5 && hour < 19; // at night nobody works
    for (const s of this.list) {
      const seen = town.sees && town.sees(s.middle);
      if (this.open) this.#work(s, dt);
      if (s.step > 2 && this.open) s.t += dt;
      if (s.step == 3 && s.t > Site.WALLS) [s.step, s.t] = [4, 0];
      if (s.step == 4 && s.t > Site.STANDS && !s.truck && !s.coming && !seen) s.fresh();
      if (s.step > 1 && s.machines && !seen) s.machines = false; // the digger has gone to the next job
      this.#trucks(s, dt);
      this.#crane(s, dt);
      for (const p of s.people) this.#builder(s, p);
    }
    // the trucks that have been here leave town when nobody looks
    for (const c of [...town.cars]) if (c.siteTruck && c.home && c != town.world.bestCar && !(town.sees && town.sees(c))) town.remove(c);
  }

  #work(s, dt) {
    if (s.machines) {
      this.#digger(s, dt);
      this.#loader(s, dt);
    }
    const busy = (place) => s.people.filter((p) => p.place == place && !p.to).length; // who is at work there
    if (s.step == 0 && s.dug >= s.cols * 6 && s.spoil.every((x) => x < 0.1) && !s.loader.load) s.step = 1;
    if (s.step == 1) {
      if (s.steel < 1) s.steel = Math.min(1, s.steel + (busy("pit") * dt) / 55);
      else if (s.truck && s.truck.model == "mixer" && s.truck.t > 4) s.concrete = Math.min(1, s.concrete + dt / 48);
      if (s.concrete >= 1 && !s.truck && s.people.every((p) => p.place != "pit")) s.step = 2;
    }
    if (s.step == 2) {
      // a storey grows as far as there is material for it, and only with builders up there
      const most = Math.min(s.floors, s.placed / Site.PALLETS);
      if (s.built < most) s.built = Math.min(most, s.built + (busy("deck") * dt) / 42);
      if (s.built >= s.floors - 0.001) [s.step, s.t] = [3, 0];
    }
  }

  /* ---- the builders: who has to be where, and how to get there ---- */

  // { u, v, place, words, stay (seconds) }
  #task(s, p) {
    const { w, d, v1 } = s;
    const R = Math.random;
    const out = { u: s.hut.u - 26 + p.role * 13, v: s.hut.v - 13, place: "ground", stay: 20 };
    const { hour } = this.daylight;
    if (!this.open) return { ...out, words: "Going home", home: true };
    if (hour > 12 && hour < 12.7) return { ...out, words: "Lunch break", stay: 12 };
    const layU = -w * 0.12 + 6;
    if (p.role == 1 && (s.truck || s.coming)) {
      // the banksman guides the trucks in, and stays next to them
      return { u: layU + 58, v: Site.LAY + 20, place: "ground", stay: 4, words: s.truck ? { tipper: "Watching the dump truck being loaded", mixer: "Watching the concrete mixer", supply: "Watching the lorry being unloaded" }[s.truck.model] : "Waiting for the next lorry" };
    }
    if (p.role == 0) {
      const spots = [[-w / 2 - 22, v1 + d * 0.2, "Looking at the drawings"], [w / 2 + 16, v1 + d * 0.3, "Checking the work"], [w / 2 + 20, v1 + d + 4, "Phoning for the next delivery"]];
      const [u, v, words] = spots[Math.floor(R() * 3)];
      return { u, v, words, place: "ground", stay: 14 + R() * 14 };
    }
    if (s.step == 0) {
      // measuring how deep it is, from the side that is done
      const done = Math.floor(s.dug / 6) / s.cols;
      const u = -w / 2 + Math.max(0.06, done - 0.1) * w;
      if (p.role == 2) return { u: -w / 2 - 18, v: v1 + d + 14, place: "ground", stay: 18, words: "Looking through the level" };
      if (p.role == 3) return { u, v: v1 + d + 15, place: "ground", stay: 9 + R() * 8, words: "Holding the measuring staff at the pit" };
      return { u: s.hut.u - 20 + R() * 14, v: s.hut.v - 15, place: "ground", stay: 22, words: "Getting the steel bars ready" };
    }
    if (s.step == 1) {
      if (s.steel < 1 && p.role > 1) {
        const k = Math.min(0.95, s.steel + 0.04);
        return { u: -w / 2 + 14 + k * (w - 28), v: v1 + 16 + ((p.role - 2 + R() * 0.7) / 3) * (d - 30), place: "pit", stay: 5 + R() * 5, words: "Tying steel bars" };
      }
      if (p.role == 2 && s.truck && s.truck.model == "mixer" && s.concrete < 0.94) return { u: -w / 2 + 24 + s.concrete * (w - 34), v: v1 - 14, place: "ground", stay: 1.5, words: "Holding the concrete hose", hose: true };
      return { u: w / 2 + 16, v: v1 + d * 0.3 + p.role * 14, place: "ground", stay: 8, words: s.steel < 1 ? "Carrying steel bars" : "Smoothing the edge of the concrete" };
    }
    if (s.step == 2) {
      if (p.role == 4) return { u: w / 2 + 14, v: v1 + d * 0.62 + (R() < 0.5 ? -22 : 22), place: "ground", stay: 10, words: s.stock ? "Hooking pallets onto the crane" : "Waiting for bricks" };
      const work = s.built < s.placed / Site.PALLETS;
      if (p.role == 1 && !work) return { u: w / 2 + 16, v: v1 - 12, place: "ground", stay: 8, words: "Keeping people away from under the crane" };
      return { u: (R() - 0.5) * (w - 40), v: v1 + 18 + R() * (d - 36), place: "deck", stay: 5 + R() * 6, words: work ? ["Setting up the formwork", "Laying bricks", "Tying steel bars"][Math.floor(R() * 3)] : "Waiting for the crane" };
    }
    const u = (R() - 0.5) * w;
    return { u, v: v1 - 17, place: "ground", stay: 9 + R() * 9, words: ["Fitting windows", "Painting a wall", "Taking down the scaffold"][Math.floor(R() * 3)] };
  }

  #builder(s, p) {
    if (p.place == "deck") p.up = s.step == 2 ? s.deck : 0;
    if (s.step != 2 && p.place == "deck") Object.assign(p, { place: "ground", up: 0, to: null, way: null, rest: 0, at: { u: s.w / 2 + 18, v: s.v1 + 24 }, ...s.at(s.w / 2 + 18, s.v1 + 24) });
    if (s.step == 4 && s.t > 25) return void (p.inside = 1); // home: it is finished
    if (p.home) {
      if (!this.open || s.step == 4) return void (p.inside = 1);
      Object.assign(p, { home: false, inside: 0, rest: p.role * 60 });
    }
    p.inside = 0;
    if (p.to || --p.rest > 0) return;
    const task = this.#task(s, p);
    p.hose = !!task.hose;
    // the ladder into the pit, the stairs to the floor the others are on
    const door = { pit: [{ u: s.w / 2 + 13, v: s.v1 + s.d - 16 }, { u: s.w / 2 - 12, v: s.v1 + s.d - 16 }], deck: [{ u: s.w / 2 + 18, v: s.v1 + 24 }, { u: s.w / 2 - 14, v: s.v1 + 24 }] };
    const way = [];
    if (task.place != p.place) {
      let from = p.at;
      if (p.place != "ground") {
        way.push({ ...door[p.place][1] }, { ...door[p.place][0], place: "ground" });
        from = door[p.place][0];
      }
      if (task.place != "ground") {
        const [a, b] = door[task.place];
        way.push(...Sites.round(s, from, a), { ...b, place: task.place }, task);
      } else way.push(...Sites.round(s, from, task));
    } else if (p.place == "ground") way.push(...Sites.round(s, p.at, task));
    else way.push(task);
    const next = () => {
      const q = way.shift();
      if (!q) {
        p.words = task.words;
        p.rest = task.stay * 60;
        p.home = !!task.home;
        return;
      }
      p.go(s.at(q.u, q.v), task.place == p.place ? task.words : `On the way: ${task.words.toLowerCase()}`, () => {
        p.at = { u: q.u, v: q.v };
        if (q.place) p.place = q.place;
        p.up = p.place == "deck" ? s.deck : 0;
        next();
      });
    };
    next();
  }

  // from a to b without falling into the pit or walking through the building: round its corners
  static round(s, a, b) {
    const m = 11;
    const [u0, u1, v0, v1] = [-s.w / 2 - m, s.w / 2 + m, s.v1 - m, s.v1 + s.d + m];
    const clear = (p, q) => {
      for (let k = 0; k <= 24; k++) {
        const [u, v] = [lerp(p.u, q.u, k / 24), lerp(p.v, q.v, k / 24)];
        if (u > u0 + 1 && u < u1 - 1 && v > v0 + 1 && v < v1 - 1) return false;
      }
      return true;
    };
    if (clear(a, b)) return [b];
    const corners = [{ u: u0, v: v0 }, { u: u1, v: v0 }, { u: u1, v: v1 }, { u: u0, v: v1 }];
    const ways = [];
    for (const c of corners) {
      if (clear(a, c) && clear(c, b)) ways.push([c, b]);
      for (const e of corners) if (e != c && clear(a, c) && clear(c, e) && clear(e, b)) ways.push([c, e, b]);
    }
    const long = (w) => [a, ...w].slice(1).reduce((t, q, i) => t + Math.hypot(q.u - [a, ...w][i].u, q.v - [a, ...w][i].v), 0);
    return ways.sort((x, y) => long(x) - long(y))[0] || [b];
  }

  /* ---- the trucks ---- */

  static TRUCKS = {
    tipper: { color: "#ffffff", full: "#8a6f4d", job: "Dump truck driver", comes: "Coming to fetch earth", goes: "Taking the earth away" },
    mixer: { color: "#eef0f2", job: "Concrete mixer driver", comes: "Bringing concrete", goes: "Back to the concrete plant" },
    supply: { color: "#2f7d52", job: "Lorry driver", comes: "Bringing bricks and steel", goes: "Back to the builder's yard", empty: "supplyEmpty" },
    milk: { color: "#ffffff", job: "Milk lorry driver", comes: "Coming to fetch the milk", goes: "Taking the milk to the dairy" }, // (farms.js)
  };

  #trucks(s, dt) {
    const left = s.cols * 6 - s.dug + s.spoil.reduce((a, b) => a + b, 0) + s.loader.load;
    let want = null;
    if (!this.open) want = null;
    else if (s.step == 0 && left > 0.1) want = "tipper";
    else if (s.step == 1 && s.steel > 0.75 && s.concrete < 1) want = "mixer";
    else if (s.step == 2 && s.stock < 2 && s.placed + s.stock < s.floors * Site.PALLETS) want = "supply";
    const { truck: t } = s;
    if (t && t.model == "supply" && t.pallets === undefined) t.pallets = Math.min(4, s.floors * Site.PALLETS - s.placed - s.stock);
    // it goes when it is full, or empty
    const ready = () => {
      if (s.loader.over) return false; // (the bucket is over it)
      if (t.model == "tipper") return t.load >= 1 || left < 0.1 || (!this.open && t.t > 30);
      if (t.model == "mixer") return s.concrete >= 1 || s.step != 1 || t.t > 34;
      return (t.pallets < 1 && !s.crane.hold && t.t > 6) || s.step != 2;
    };
    this.visit(s, want, ready, dt);
  }

  /* lets a truck come to a strip next to the road and go again. `s`: { p, q, along, o, h: where the
     road is; lay, angle: where it stands }, `want`: which one is needed, `stay`: how many seconds, or a
     function that says when it can go.
     Returns the model of the one that is sent on its way now */
  visit(s, want, stay, dt) {
    const { town } = this;
    if (s.coming && (!town.cars.includes(s.coming) || s.coming.damaged)) s.coming = null;
    if (s.truck) {
      const t = s.truck;
      t.t += dt;
      if (typeof stay == "function" ? stay() : t.t > stay) this.#leave(s);
      return;
    }
    if (!want || s.coming || (s.next -= dt) > 0) return;
    s.next = 6;
    const car = town.add("#e9e6df", town.carInfos[0], false, null, null, { errand: new Errand(), close: s.o });
    if (!car) return;
    const kind = Sites.TRUCKS[want];
    s.coming = car;
    Object.assign(car, { model: want, color: kind.color, siteTruck: true, style: null, driver: Citizens.make("adult"), purpose: kind.comes });
    car.driver.job = kind.job;
    const there = () => {
      const spot = { x: s.lay.x, y: s.lay.y, angle: s.angle };
      const road = { x: car.x, y: car.y };
      car.glide = new Glide({ x: car.x, y: car.y, angle: car.angle }, spot, () => {
        town.remove(car);
        s.coming = null;
        s.truck = { model: want, t: 0, load: 0, driver: car.driver, color: car.color };
        town.swaps.push([car, s.people[0] || null]);
      });
      car.glide.road = road;
    };
    car.nav.delivery.go({ p: s.p, q: s.q, along: s.along + dot(subtract(s.lay, s.o), s.h), before: 95, there });
    car.nav.reroute();
    return want;
  }

  #leave(s) {
    const { town } = this;
    const along = s.along + dot(subtract(s.lay, s.o), s.h) + 95;
    if (town.cars.some((c) => c.glide && distance(c.glide.road, s.o) < 320)) return;
    const car = town.add("#e9e6df", town.carInfos[0], false, null, null, { first: [s.p, s.q], along, errand: new Errand(), always: true });
    if (!car) return;
    const road = { x: car.x, y: car.y, angle: car.angle };
    const t = s.truck;
    s.truck = null;
    Object.assign(car, { model: Sites.TRUCKS[t.model].empty || t.model, color: (t.load > 0.3 && Sites.TRUCKS[t.model].full) || Sites.TRUCKS[t.model].color, siteTruck: true, home: true, style: null, driver: t.driver, purpose: Sites.TRUCKS[t.model].goes, x: s.lay.x, y: s.lay.y, angle: s.angle });
    const h = Glide.dir(road.angle);
    const free = () =>
      town.cars.every((c) => {
        if (c == car || c.glide) return true;
        const d = subtract(c, road);
        const ahead = dot(d, h);
        if (Math.abs(dot(d, new Point(-h.y, h.x))) > 55 || ahead > 100) return true;
        return ahead < -300 || (ahead < -105 && c.still > 30);
      });
    car.glide = new Glide({ x: car.x, y: car.y, angle: car.angle }, road, () => {}, free);
    car.glide.road = road;
  }

  /* ---- the machines ---- */

  // turns g[key] (and so on) to what is asked; true when it is there
  static #to(g, want, speed, dt) {
    let there = true;
    for (const key in want) {
      const d = key == "a" ? Math.atan2(Math.sin(want.a - g.a), Math.cos(want.a - g.a)) : want[key] - g[key];
      const step = speed[key] * dt;
      if (Math.abs(d) <= step) g[key] = want[key];
      else {
        g[key] += Math.sign(d) * step;
        there = false;
      }
    }
    return there;
  }

  /* digs the pit column by column, standing on the ground that is still there, and drives back a bit
     for every next one. What it digs goes on the heap along the edge */
  #digger(s, dt) {
    const g = s.digger;
    const { w, d, v1, cols } = s;
    const speed = { a: 1.9, reach: 75, u: 26, v: 26 };
    const col = Math.floor(s.dug / 6);
    if (col >= cols) return void Sites.#to(g, { u: w / 2 + 44, a: -Math.PI / 2, reach: 30 }, speed, dt);
    const cw = w / cols;
    const u = -w / 2 + (col + 0.5) * cw;
    if (!Sites.#to(g, { u: u + cw / 2 + 36 }, speed, dt)) return;
    const row = (s.dug % 6) % 3;
    const aim = (tu, tv) => ({ a: Math.atan2(tv - g.v, tu - g.u), reach: Math.hypot(tu - g.u, tv - g.v) - 14 });
    const heap = Math.max(0, Math.min(s.spoil.length - 1, Math.floor((g.u + w / 2) / 38)));
    const heapU = -w / 2 + (heap + 0.5) * 38;
    if (g.k == 0) {
      if (s.spoil[heap] > 7) return; // no room for more: wait for the loader
      if (Sites.#to(g, aim(u, v1 + (d * (row + 0.5)) / 3), speed, dt)) g.k = 1;
    } else if (g.k == 1) {
      // the bucket through the ground, towards it
      if ((g.wait += dt) > 0.7) Object.assign(g, { k: 2, wait: 0, load: 1 }), s.dug++;
    } else if (g.k == 2) {
      if (Sites.#to(g, aim(heapU, s.spoilV), speed, dt) && (g.wait += dt) > 0.35) {
        Object.assign(g, { k: 0, wait: 0, load: 0 });
        s.spoil[heap]++;
      }
    }
  }

  // from the heaps to the dump truck and back
  #loader(s, dt) {
    const g = s.loader;
    const { truck: t } = s;
    if (g.wait > 0) return void (g.wait -= dt);
    // nobody in front of the wheels
    const front = s.at(g.u + Math.cos(g.a) * 34, g.v + Math.sin(g.a) * 34);
    if (s.people.some((p) => !p.inside && !p.up && distance(p, front) < 20)) return;
    const leg = g.legs[0];
    if (leg) {
      const { done, u, v, a, lift } = leg;
      const far = Math.hypot(u - g.u, v - g.v);
      // it gets there and is turned at the same time
      const turn = Math.abs(Math.atan2(Math.sin(a - g.a), Math.cos(a - g.a)));
      const secs = Math.max(far / 38, turn / 1.7, 0.05);
      const there = Sites.#to(g, { u, v, a, lift }, { u: Math.abs(u - g.u) / secs + 0.5, v: Math.abs(v - g.v) / secs + 0.5, a: turn / secs + 0.05, lift: 1.4 }, dt);
      if (!there) return;
      g.legs.shift();
      if (done) done();
      return;
    }
    g.over = false;
    const [pi, vi] = [Math.PI / 2, s.spoilV - 34];
    if (g.load) {
      if (!t || t.model != "tipper" || t.t < 1 || t.load >= 1) return; // wait with a full bucket
      const u = -s.w * 0.12 + 6 - 12;
      g.over = true;
      g.legs = [
        { u: g.u, v: vi - 10, a: g.a, lift: 0.3 },
        { u, v: vi - 2, a: -pi, lift: 1 },
        { u, v: Site.LAY + 42, a: -pi, lift: 1, done: () => {
          t.load = Math.min(1, t.load + g.load / Site.LOADS);
          g.load = 0;
          g.wait = 0.6;
        } },
        { u, v: vi - 4, a: -pi, lift: 0.4, done: () => (g.over = false) },
      ];
      return;
    }
    const best = s.spoil.reduce((b, x, i) => (x > s.spoil[b] ? i : b), 0);
    if (s.spoil[best] < (s.dug >= s.cols * 6 ? 0.05 : 2)) {
      // nothing to do: out of the way
      const u = s.w / 2 + 40;
      if (Math.abs(g.u - u) > 2) g.legs = [{ u, v: vi - 6, a: Math.PI, lift: 0.1 }];
      return;
    }
    const u = -s.w / 2 + (best + 0.5) * 38;
    g.legs = [
      { u, v: vi - 10, a: pi, lift: 0 },
      { u, v: vi + 8, a: pi, lift: 0, done: () => {
        g.load = Math.min(3, s.spoil[best]);
        s.spoil[best] -= g.load;
        g.wait = 0.5;
      } },
      { u, v: vi - 8, a: pi, lift: 0.4 },
    ];
  }

  // lifts pallets from the lorry onto the pile, and from there onto the building
  #crane(s, dt) {
    const c = s.crane;
    const idle = s.top - 30;
    const to = (p) => ({ a: Math.atan2(p.y - c.y, p.x - c.x), r: distance(c, p) });
    if (!c.job) {
      const { truck: t } = s;
      if (s.step == 2 && this.open) {
        const up = s.placed < Math.min(s.floors * Site.PALLETS, Math.floor(s.built + 1.01) * Site.PALLETS);
        if (s.stock > 0 && up) c.job = { from: s.stack, low: 10, to: s.at((Math.random() - 0.5) * s.w * 0.5, s.v1 + s.d * (0.3 + Math.random() * 0.4)), high: true, take: () => s.stock--, put: () => s.placed++ };
        else if (t && t.model == "supply" && t.pallets > 0 && t.t > 2) c.job = { from: add(s.lay, scale(s.h, 12)), low: 20, to: s.stack, take: () => t.pallets--, put: () => s.stock++ };
      }
      if (!c.job) return void (c.hook += (idle - c.hook) * Math.min(1, dt));
      c.k = 0;
    }
    const { job } = c;
    const steps = [
      { ...to(job.from) }, { hook: job.low }, { wait: 1.2, hold: true }, { hook: idle },
      { ...to(job.to) }, { hook: job.high ? s.high + 8 : 12 }, { wait: 1, hold: false }, { hook: idle },
    ];
    const { wait, hold, ...want } = steps[c.k];
    if (wait) {
      c.wait += dt;
      if (c.wait < wait) return;
      [c.wait, c.hold] = [0, hold];
      (hold ? job.take : job.put)();
    } else if (!Sites.#to(c, want, { a: 0.5, r: 85, hook: 80 }, dt)) return;
    if (++c.k == steps.length) c.job = null;
  }
}

class SiteRenderer {
  constructor(sites, raised) {
    Object.assign(this, { sites, raised });
  }

  static #path(ctx, points) {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }

  static #box(ctx, x, y, w, h, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  // a picture in the frame of the plot
  static #frame(ctx, s, paint) {
    ctx.save();
    ctx.transform(s.h.x, s.h.y, s.n.x, s.n.y, s.o.x, s.o.y);
    paint();
    ctx.restore();
  }

  // the bare earth, with tyre tracks; kept as a picture (groundCache.js)
  drawGround(ctx, near) {
    const { hash } = TownRenderer;
    for (const s of this.sites) {
      if (!near(s.middle, 420)) continue;
      SiteRenderer.#frame(ctx, s, () => {
        const { V0 } = Site;
        const { half, depth } = s;
        SiteRenderer.#box(ctx, -half - 5, V0 - 2, half * 2 + 10, depth + 7, 8, "rgba(96, 78, 50, 0.55)");
        ctx.fillStyle = "#a88f6b";
        ctx.fillRect(-half, V0, half * 2, depth);
        for (let i = 0; i < 520; i++) {
          ctx.fillStyle = i % 3 ? "rgba(90, 66, 40, 0.17)" : "rgba(222, 202, 164, 0.24)";
          ctx.fillRect(-half + hash(i, 8) * (half * 2 - 8), V0 + hash(i, 9) * (depth - 3), 3 + hash(i, 4) * 5, 2);
        }
        // the strip of concrete where the trucks stop, and the way in and out over the pavement
        ctx.fillStyle = "#a19c92";
        ctx.fillRect(-half + 4, V0 - 8, half * 2 - 8, 42);
        ctx.strokeStyle = "rgba(70, 60, 46, 0.28)";
        ctx.lineWidth = 5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        for (const y of [Site.LAY - 8, Site.LAY + 8]) {
          ctx.moveTo(-half + 4, y - 18);
          ctx.bezierCurveTo(-half + 50, y, half - 50, y, half - 4, y - 18);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(70, 52, 32, 0.22)";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(-half + 24, V0 + 40);
        ctx.bezierCurveTo(-half + 10, 260, -half + 40, depth, 0, V0 + depth - 18);
        ctx.stroke();
      });
    }
  }

  /* what lies flat and changes: the pit, the heaps of earth, the machines. Under the people */
  drawFlat(ctx, near, eye) {
    for (const s of this.sites) {
      if (!near(s.middle, 420)) continue;
      const { w, d, v1, step } = s;
      if (step < 2) this.#pit(ctx, s, eye);
      SiteRenderer.#frame(ctx, s, () => {
        if (step < 4) {
          // pipes, and the hut of the builders with a bench
          for (let p = 0; p < 5; p++) SiteRenderer.#box(ctx, -s.half + 10 + p * 5, v1 + d - 30, 3.6, 44, 1.8, p % 2 ? "#d87f3a" : "#c26d2c");
          SiteRenderer.#box(ctx, w / 2 + 19, v1 + d + 10, 48, 24, 2, "rgba(0, 0, 0, 0.2)");
          SiteRenderer.#box(ctx, w / 2 + 16, v1 + d + 6, 48, 24, 2, "#dfe4e8");
          SiteRenderer.#box(ctx, w / 2 + 18, v1 + d + 8, 44, 20, 1, "#3f7fb5");
          for (let p = 1; p < 5; p++) SiteRenderer.#box(ctx, w / 2 + 18 + p * 9, v1 + d + 8, 1, 20, 0, "#356d9c");
          SiteRenderer.#box(ctx, w / 2 + 24, v1 + d - 2, 30, 4, 1, "#8a6746");
        }
        if (step == 1 && s.steel < 1) {
          // the steel that still has to go in
          ctx.fillStyle = "#8d5a3f";
          for (let k = 0; k < Math.ceil((1 - s.steel) * 12); k++) ctx.fillRect(w / 2 + 22, v1 + 30 + k * 3, 46, 1.6);
        }
        if (step == 0) {
          // the level on its three legs
          const [u, v] = [-w / 2 - 26, v1 + d + 14];
          ctx.strokeStyle = "#e0a21b";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          for (const a of [0.4, 2.5, 4.6]) ctx.moveTo(u, v), ctx.lineTo(u + Math.cos(a) * 8, v + Math.sin(a) * 8);
          ctx.stroke();
          SiteRenderer.#box(ctx, u - 3, v - 2, 6, 4, 1, "#2c3036");
        }
        // the earth along the edge: as much as there is
        s.spoil.forEach((much, k) => {
          if (much < 0.05) return;
          const r = 8 + Math.sqrt(much) * 6;
          const u = -w / 2 + (k + 0.5) * 38;
          for (const [f, color] of [[1, "#7d6343"], [0.82, "#8d7150"], [0.58, "#9c8059"], [0.3, "#ad916a"]]) {
            ctx.fillStyle = color;
            ctx.beginPath();
            for (let a = 0; a < 11; a++) {
              const far = r * f * (0.86 + 0.28 * TownRenderer.hash(a + k * 5, Math.round(f * 10)));
              ctx.lineTo(u + Math.cos(a * 0.571) * far * 1.15, s.spoilV + Math.sin(a * 0.571) * far * 0.92);
            }
            ctx.fill();
          }
        });
        if (step > 0 && step < 4) {
          SiteRenderer.#box(ctx, -w / 2 - 61, v1 + d * 0.55 - 19, 38, 38, 3, "#8b8f95");
          SiteRenderer.#box(ctx, -w / 2 - 58, v1 + d * 0.55 - 16, 32, 32, 2, "#a2a6ab");
        }
      });
      if (step > 1 && step < 4) this.#stack(ctx, s);
      if (s.truck) this.#truck(ctx, s);
      if (s.machines) {
        SiteRenderer.#frame(ctx, s, () => {
          this.#loader(ctx, s.loader);
          this.#digger(ctx, s.digger);
        });
      }
    }
  }

  // the pit: you look down into it, so you see the walls on the side that faces you
  #pit(ctx, s, eye) {
    const { w, d, v1, cols } = s;
    const all = cols * 6;
    if (!s.dug) return;
    const cw = w / cols;
    const full = Math.floor(s.dug / 6);
    const DEEP = 34 * (1 - s.concrete);
    const hole = (u0, v0, uw, vd, deep) => {
      const top = s.rect(u0, v0, uw, vd);
      const down = top.map((p) => this.raised(p, eye, -deep * 1.6));
      ctx.save();
      SiteRenderer.#path(ctx, top);
      ctx.clip();
      ctx.fillStyle = "#6b5236";
      ctx.fill();
      for (let i = 0; i < 4; i++) {
        const k = (i + 1) % 4;
        ctx.fillStyle = ["#7d6141", "#8f7150", "#a07f5a", "#86684a"][i];
        SiteRenderer.#path(ctx, [top[i], top[k], down[k], down[i]]);
        ctx.fill();
      }
      ctx.restore();
      return down;
    };
    if (full) {
      const down = hole(-w / 2, v1, full * cw, d, Math.max(2, DEEP));
      if (s.steel || s.concrete) {
        // on the bottom: steel bars, and the concrete that covers them
        ctx.save();
        SiteRenderer.#path(ctx, s.rect(-w / 2, v1, w, d));
        ctx.clip();
        const at = (u, v) => lerp2D(lerp2D(down[0], down[1], u), lerp2D(down[3], down[2], u), v);
        ctx.strokeStyle = "rgba(150, 88, 58, 0.9)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        const n = Math.round(w / 8);
        for (let i = 1; i < n * s.steel; i++) {
          const [a, b] = [at(i / n, 0.02), at(i / n, 0.98)];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        for (let i = 1; i < 14; i++) {
          const [a, b] = [at(0.01, i / 14), at(0.99 * s.steel, i / 14)];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
        if (s.concrete) {
          const c = Math.min(1, s.concrete * 1.02);
          SiteRenderer.#path(ctx, [at(0, 0), at(c, 0), at(Math.min(1, c + 0.03), 0.3), at(c, 0.6), at(Math.min(1, c + 0.02), 1), at(0, 1)]);
          ctx.fillStyle = "#bdbab2";
          ctx.fill();
          ctx.strokeStyle = "#a6a39b";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      }
      if (s.dug >= all) {
        // the ladder
        const [a, b] = [s.at(w / 2 + 4, v1 + d - 16), lerp2D(s.at(w / 2 - 16, v1 + d - 16), down[2], 0.1)];
        for (const k of [-3, 3]) {
          const o = scale(s.n, k);
          ctx.strokeStyle = "#d8dde2";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(a.x + o.x, a.y + o.y);
          ctx.lineTo(b.x + o.x, b.y + o.y);
          ctx.stroke();
        }
      }
    }
    // the column it is digging now: first a bit, then all the way down
    const rest = s.dug - full * 6;
    for (let r = 0; r < 3 && rest; r++) {
      const times = (rest > r ? 1 : 0) + (rest > r + 3 ? 1 : 0);
      if (times) hole(-w / 2 + full * cw, v1 + (d * r) / 3, cw, d / 3, times * 15);
    }
  }

  #stack(ctx, s) {
    ctx.save();
    ctx.translate(s.stack.x, s.stack.y);
    ctx.rotate(Math.atan2(s.n.y, s.n.x));
    for (let k = 0; k < Math.min(6, s.stock); k++) {
      const [x, y] = [-30 + (k % 3) * 24, -20 + Math.floor(k / 3) * 22];
      SiteRenderer.#box(ctx, x + 2, y + 3, 20, 17, 1, "rgba(0, 0, 0, 0.22)");
      SiteRenderer.#box(ctx, x, y, 20, 17, 1, "#b5542f");
      ctx.fillStyle = "rgba(255, 214, 180, 0.25)";
      for (let r = 0; r < 3; r++) ctx.fillRect(x + 1 + r * 6.4, y + 1, 5, 15);
    }
    ctx.restore();
  }

  #truck(ctx, s) {
    const t = s.truck;
    const kind = Sites.TRUCKS[t.model];
    const pic = Vehicles.picture(kind.empty || t.model, kind.color, { brake: true, blink: Car.blink() ? "right" : null });
    ctx.save();
    ctx.translate(s.lay.x, s.lay.y);
    ctx.rotate(-s.angle);
    ctx.fillStyle = "rgba(16, 22, 48, 0.25)";
    ctx.beginPath();
    ctx.roundRect(-pic.wid / 2 + 4, -pic.len / 2 + 5, pic.wid, pic.len, 5);
    ctx.fill();
    ctx.drawImage(pic.canvas, -pic.w / 2, -pic.h / 2, pic.w, pic.h);
    // what is on it now (the front is up)
    if (t.model == "tipper" && t.load > 0.02) {
      const long = 34 * Math.min(1, 0.35 + t.load * 0.65);
      for (const [f, c] of [[1, "#7d6343"], [0.75, "#8d7150"], [0.45, "#a1845d"]]) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.ellipse(0, 9, 9.5 * f * Math.min(1, 0.5 + t.load), (long / 2) * f, 0, 0, 7);
        ctx.fill();
      }
    }
    for (let k = 0; k < (t.pallets || 0); k++) SiteRenderer.#box(ctx, -8.5, -11 + k * 11.3, 17, 10.5, 1, "#b5542f");
    ctx.restore();
    if (t.model != "mixer" || t.t < 3 || s.step != 1) return;
    // the hose, from the mixer to where the concrete is now; somebody holds it
    const end = s.at(-s.w / 2 + 10 + (s.w - 20) * s.concrete, s.v1 + s.d / 2);
    const holder = s.people.find((p) => p.hose);
    const mid = holder ? { x: holder.x, y: holder.y } : s.at(-s.w * 0.3, s.v1 - 14);
    for (const [w, c] of [[7, "#3b3f46"], [3.6, "#6d747d"]]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.lineCap = "round";
      ctx.beginPath();
      const from = add(s.lay, scale(s.h, -38));
      ctx.moveTo(from.x, from.y);
      ctx.quadraticCurveTo(mid.x, mid.y, end.x, end.y);
      ctx.stroke();
    }
  }

  // (in the frame of the plot)
  #digger(ctx, g) {
    ctx.save();
    ctx.translate(g.u, g.v);
    for (const y of [-17, 8]) {
      SiteRenderer.#box(ctx, -21, y, 42, 9.5, 3, "#24272d");
      ctx.fillStyle = "#3a3e46";
      for (let x = -18; x < 19; x += 5) ctx.fillRect(x + ((g.u % 5) + 5) % 5 - 2, y + 1, 2, 7.5);
    }
    ctx.rotate(g.a);
    SiteRenderer.#box(ctx, -15, -11, 32, 28, 4, "rgba(0, 0, 0, 0.2)");
    const { reach } = g;
    ctx.lineCap = "round";
    for (const [w, c] of [[8, "#b98608"], [5, "#f0b81c"]]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(8, 4);
      ctx.lineTo(reach, 0);
      ctx.stroke();
    }
    SiteRenderer.#box(ctx, reach * 0.55, -1.5, 6, 7, 2, "#8a8f96");
    SiteRenderer.#box(ctx, reach - 2, -7.5, 14, 15, 2.5, "#50545b");
    if (g.load) SiteRenderer.#box(ctx, reach, -5.5, 10, 11, 4, "#8d7150");
    ctx.fillStyle = "#c9ced4";
    for (let y = -6; y < 7; y += 3.4) ctx.fillRect(reach + 11, y, 3, 1.6);
    SiteRenderer.#box(ctx, -18, -14, 32, 28, 4, "#d99f0d");
    SiteRenderer.#box(ctx, -16.5, -12.5, 29, 25, 3, "#ffc630");
    SiteRenderer.#box(ctx, -20, -12, 8, 24, 2.5, "#3b4048");
    SiteRenderer.#box(ctx, -1, -13, 13, 11, 2.5, "#1d2a38");
    SiteRenderer.#box(ctx, 1, -11.4, 7, 7.6, 1.6, "#3a5874");
    ctx.restore();
  }

  #loader(ctx, g) {
    ctx.save();
    ctx.translate(g.u, g.v);
    ctx.rotate(g.a);
    SiteRenderer.#box(ctx, -20, -10, 46, 25, 4, "rgba(0, 0, 0, 0.2)");
    for (const x of [-13, 9]) for (const y of [-14, 7]) SiteRenderer.#box(ctx, x - 6.5, y, 13, 7, 2, "#24272d");
    const out = 20 + g.lift * 5;
    for (const y of [-6, 4]) SiteRenderer.#box(ctx, 6, y, out - 2, 2.6, 1, "#b98608");
    SiteRenderer.#box(ctx, out, -14, 11, 28, 2, "#50545b");
    if (g.load) {
      SiteRenderer.#box(ctx, out + 1, -12, 9, 24, 4, "#7d6343");
      SiteRenderer.#box(ctx, out + 2.5, -9, 5, 17, 3, "#a1845d");
    }
    SiteRenderer.#box(ctx, -21, -9, 20, 18, 3, "#d99f0d");
    SiteRenderer.#box(ctx, -20, -8, 18, 16, 2, "#ffc630");
    SiteRenderer.#box(ctx, -3, -8, 14, 16, 2.5, "#1d2a38");
    SiteRenderer.#box(ctx, -1, -6.5, 8, 13, 2, "#ffc630");
    SiteRenderer.#box(ctx, -18, -4, 4, 8, 1, "#3b4048");
    ctx.restore();
  }

  // the fence round it: panels in yellow and white, open along the strip of the trucks
  drawFence(ctx, near, eye) {
    for (const s of this.sites) {
      if (!near(s.middle, 420) || s.done) continue;
      const { half, depth } = s;
      const { V0 } = Site;
      const up = (p, h) => this.raised(p, eye, h);
      const lines = [[-half, V0 + 34, -half, V0 + depth], [-half, V0 + depth, half, V0 + depth], [half, V0 + depth, half, V0 + 34]];
      for (const [u0, v0, u1, v1] of lines) {
        const n = Math.max(1, Math.round(Math.hypot(u1 - u0, v1 - v0) / 26));
        for (let k = 0; k < n; k++) {
          const [p, q] = [k, k + 1].map((j) => s.at(lerp(u0, u1, j / n), lerp(v0, v1, j / n)));
          ctx.fillStyle = k % 2 ? "#e9ebee" : "#f2b417";
          SiteRenderer.#path(ctx, [p, q, up(q, 24), up(p, 24)]);
          ctx.fill();
          const [a, b] = [up(p, 24), up(q, 24)];
          ctx.strokeStyle = k % 2 ? "#c5c9ce" : "#c8920a";
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
      // cones along the street
      for (let u = -half + 10; u < half; u += 34) {
        const p = s.at(u, V0 + 36);
        if (distance(p, s.lay) < 60) continue;
        for (const [r, c] of [[4.2, "#d8511a"], [2.8, "#fff"], [1.7, "#f26a21"]]) {
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, 7);
          ctx.fill();
        }
      }
    }
  }

  // a floor, a block...: the walls that face you, then the top
  #prism(ctx, base, h0, h1, eye, side, top) {
    const middle = average(base[0], base[2]);
    for (let i = 0; i < 4; i++) {
      const [p, q] = [base[i], base[(i + 1) % 4]];
      const m = average(p, q);
      const n = subtract(m, middle);
      if (dot(n, subtract(eye, m)) <= 0) continue;
      const k = 0.86 + 0.14 * Math.sign(n.x - n.y) * (i % 2 ? 0.6 : 1);
      ctx.fillStyle = `rgb(${side.map((v) => Math.round(v * k))})`;
      SiteRenderer.#path(ctx, [this.raised(p, eye, h0), this.raised(q, eye, h0), this.raised(q, eye, h1), this.raised(p, eye, h1)]);
      ctx.fill();
    }
    if (!top) return;
    ctx.fillStyle = top;
    SiteRenderer.#path(ctx, base.map((p) => this.raised(p, eye, h1)));
    ctx.fill();
  }

  // the building while it goes up (the finished one is an ordinary building: renderer.js)
  drawBuilding(ctx, s, eye) {
    const { i } = s.phase;
    const { FLOOR } = Site;
    const { w, d, v1 } = s;
    if (i != 2) return;
    const built = Math.max(0.15, s.built);
    for (let f = 0; f < Math.ceil(built); f++) {
      const part = Math.min(1, built - f);
      this.#prism(ctx, s.base, f * FLOOR, f * FLOOR + 6, eye, [178, 175, 168], f + 1 > built ? "#c9c6be" : "#aaa79f");
      const cols = [];
      const nu = Math.max(2, Math.round(w / 55));
      for (let a = 0; a <= nu; a++) for (const v of [8, d / 2, d - 8]) cols.push(s.at(lerp(-w / 2 + 8, w / 2 - 8, a / nu), v1 + v));
      cols.sort((a, b) => distance(b, eye) - distance(a, eye));
      for (const c of cols) {
        const box = [[-4.5, -4.5], [4.5, -4.5], [4.5, 4.5], [-4.5, 4.5]].map(([u, v]) => add(add(c, scale(s.h, u)), scale(s.n, v)));
        this.#prism(ctx, box, f * FLOOR + 6, f * FLOOR + 6 + (FLOOR - 6) * part, eye, [160, 157, 150], "#b4b1a9");
      }
      if (part >= 1) {
        this.#prism(ctx, s.base, (f + 1) * FLOOR - 1, (f + 1) * FLOOR, eye, [178, 175, 168], "rgba(201, 198, 190, 0.96)");
        // steel bars that stick out, for the next storey
        if (f + 1 >= Math.floor(built)) {
          ctx.strokeStyle = "rgba(120, 72, 48, 0.75)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (const c of cols) {
            const [a, b] = [this.raised(c, eye, (f + 1) * FLOOR), this.raised(c, eye, (f + 1) * FLOOR + 14)];
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y + 0.5);
          }
          ctx.stroke();
        }
      }
    }
    // the builders at work up there
    for (const p of s.people) {
      if (!p.up && p.place != "deck") continue;
      const q = this.raised(p, eye, s.deck + 2);
      ctx.save();
      ctx.translate(q.x - p.x, q.y - p.y);
      p.draw(ctx, false);
      ctx.restore();
    }
    this.scaffold(ctx, s, eye, Math.max(1, built) * FLOOR);
  }

  scaffold(ctx, s, eye, high) {
    const m = 9;
    const ring = s.rect(-s.w / 2 - m, s.v1 - m, s.w + 2 * m, s.d + 2 * m);
    const up = (p, h) => this.raised(p, eye, h);
    ctx.strokeStyle = "rgba(214, 221, 228, 0.85)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let z = 0; z <= high; z += 21) {
      ring.map((p) => up(p, z)).forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    }
    ring.forEach((p, k) => {
      const q = ring[(k + 1) % 4];
      const n = Math.round(distance(p, q) / 34);
      for (let j = 0; j < n; j++) {
        const g = lerp2D(p, q, j / n);
        const [a, b] = [g, up(g, high)];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    });
    ctx.stroke();
    ctx.strokeStyle = "rgba(245, 130, 32, 0.85)"; // the net round the top
    ctx.lineWidth = 2.6;
    SiteRenderer.#path(ctx, ring.map((p) => up(p, high)));
    ctx.stroke();
  }

  // over a building that gets its walls: the scaffold, until it comes down
  drawFinish(ctx, s, eye) {
    const { i, k } = s.phase;
    if (i == 3 && k < 0.95) this.scaffold(ctx, s, eye, s.building.height * (1 - Math.max(0, (k - 0.6) / 0.35)) + 4);
  }

  drawCranes(ctx, near, eye, shadow) {
    for (const s of this.sites) {
      if (!near(s.middle, 700) || s.phase.i < 1 || s.phase.i > 3 || (s.phase.i == 3 && s.phase.k > 0.6)) continue;
      const c = s.crane;
      const h = s.top;
      const up = (p, z) => this.raised(p, eye, z);
      const dir = { x: Math.cos(c.a), y: Math.sin(c.a) };
      const at = (t, z) => up({ x: c.x + dir.x * t, y: c.y + dir.y * t }, z);
      const corners = [[-7, -7], [7, -7], [7, 7], [-7, 7]].map(([u, v]) => add(add(c, scale(s.h, u)), scale(s.n, v)));
      // the mast
      ctx.lineCap = "round";
      ctx.strokeStyle = "#e8ad14";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (const p of corners) {
        const b = up(p, h);
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(b.x, b.y);
      }
      for (let z = 0, f = 0; z < h; z += 16, f++) {
        corners.map((p) => up(p, z)).forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        const [a, b] = [up(corners[f % 4], z), up(corners[(f + 1) % 4], z + 16)];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      // the long arm, with its cross bars, and the weights at the short end
      const LONG = Math.max(290, distance(c, s.stack) + 30);
      for (const [w, color] of [[9, "#b98608"], [6, "#ffc630"]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        const [a, b] = [at(-86, h), at(LONG, h)];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.strokeStyle = "#8d6603";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let t = -76, f = 1; t < LONG - 12; t += 12, f = -f) {
        const [p, q] = [at(t, h), at(t + 12, h)];
        ctx.moveTo(p.x - dir.y * 3 * f, p.y + dir.x * 3 * f);
        ctx.lineTo(q.x + dir.y * 3 * f, q.y - dir.x * 3 * f);
      }
      ctx.stroke();
      const put = (p, paint) => {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(c.a);
        paint();
        ctx.restore();
      };
      put(at(-74, h), () => SiteRenderer.#box(ctx, -12, -10, 24, 20, 2, "#646a73"));
      put(at(0, h), () => {
        SiteRenderer.#box(ctx, -8, -10, 22, 20, 3, "#e9e6df");
        SiteRenderer.#box(ctx, 7, -8, 6, 16, 2, "#1d2a38");
      });
      const [trolley, hook] = [at(c.r, h), at(c.r, c.hook)];
      ctx.strokeStyle = "#24272d";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(trolley.x, trolley.y);
      ctx.lineTo(hook.x, hook.y);
      ctx.stroke();
      put(trolley, () => SiteRenderer.#box(ctx, -6, -6, 12, 12, 2, "#3b4048"));
      put(hook, () => {
        if (!c.hold) return SiteRenderer.#box(ctx, -3, -3, 6, 6, 2, "#15171b");
        SiteRenderer.#box(ctx, -12, -10, 24, 20, 1.5, "#8a6f4d");
        SiteRenderer.#box(ctx, -10, -8, 20, 16, 1, "#b5542f");
      });
    }
  }

  // the shadows of the cranes on the ground
  drawShadows(ctx, near, shadow) {
    if (shadow.alpha < 0.02) return;
    ctx.strokeStyle = `rgba(16, 22, 48, ${shadow.alpha * 0.8})`;
    ctx.lineCap = "butt";
    ctx.lineWidth = 7;
    for (const s of this.sites) {
      if (!near(s.middle, 700) || s.step < 1 || s.step > 2) continue;
      const c = s.crane;
      const top = { x: c.x + shadow.x * s.top, y: c.y + shadow.y * s.top };
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(top.x, top.y);
      ctx.moveTo(top.x - Math.cos(c.a) * 86, top.y - Math.sin(c.a) * 86);
      ctx.lineTo(top.x + Math.cos(c.a) * 290, top.y + Math.sin(c.a) * 290);
      ctx.stroke();
    }
  }
}
