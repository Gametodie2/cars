/* The countryside along the country road (cityGen.js): farms with fields, animals, greenhouses and
   orchards, and the power of the town: solar panels and wind turbines.

   - Land: which ground is still free
   - Plot: one piece of land with its own frame: x along the road, y away from it
   - Field: grows, is harvested, ploughed and sown again, row after row, by machines
   - Animal: walks about in its pen, eats, lies down, sleeps at night
   - Farms: plans it all, and moves it
   - Energy: how much sun and wind there is, and what the town uses
   The drawing is in farmRenderer.js. */
class Land {
  static CELL = 40;

  constructor(world, scenery, line) {
    const M = 1500;
    const { CELL } = Land;
    this.x0 = Math.min(...line.map((p) => p.x)) - M;
    this.y0 = Math.min(...line.map((p) => p.y)) - M;
    this.cols = Math.ceil((Math.max(...line.map((p) => p.x)) + M - this.x0) / CELL);
    this.rows = Math.ceil((Math.max(...line.map((p) => p.y)) + M - this.y0) / CELL);
    this.taken = new Uint8Array(this.cols * this.rows);
    const fast = new Set([...(world.motorways || []), ...(world.ramps || []), ...(world.bridges || [])].map(([a, b]) => RoadMap.key(a, b)));
    const index = new Map(world.graph.points.map((p, i) => [p, i]));
    for (const s of world.graph.segments) this.#line(s.p1, s.p2, fast.has(RoadMap.key(index.get(s.p1), index.get(s.p2))) ? 190 : 66);
    for (const b of world.buildings) {
      const p = b.base.points;
      const g = b.garden ? b.garden.points : p;
      for (const q of [p, g]) this.#line(average(q[0], q[1]), average(q[2], q[3]), distance(q[0], q[1]) / 2 + (b.tower ? 560 : 60)); // (no farm in the shadow of a block of flats)
    }
    for (const d of [...(world.depots || []), ...(world.mall ? [world.mall] : [])]) this.#line(average(d.yard[0], d.yard[1]), average(d.yard[2], d.yard[3]), distance(d.yard[0], d.yard[1]) / 2 + 50);
    for (const m of world.markings) {
      if (m.type != "busstop") continue;
      const p = add(m.center, scale(m.out, 70)); // the shelter
      this.#line(p, p, 85);
    }
    if (world.railway) {
      const r = world.railway.points;
      for (let i = 4; i < r.length; i += 4) this.#line({ x: r[i - 4][0], y: r[i - 4][1] }, { x: r[i][0], y: r[i][1] }, 135);
      for (const [x, y] of [r[0], r.at(-1)]) this.#line({ x, y }, { x, y }, 420); // the stations
    }
    for (let i = 0; i < this.taken.length; i++) {
      const p = this.place(i);
      if (!this.taken[i] && (scenery.wet(p, 55) || world.tunnels.some((t) => t.covers(p, 70)))) this.taken[i] = 1;
    }
  }

  place(i) {
    return new Point(this.x0 + ((i % this.cols) + 0.5) * Land.CELL, this.y0 + (Math.floor(i / this.cols) + 0.5) * Land.CELL);
  }

  #line(a, b, r) {
    const { CELL } = Land;
    const col = (x) => Math.floor((x - this.x0) / CELL);
    const row = (y) => Math.floor((y - this.y0) / CELL);
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const long = dx * dx + dy * dy || 1;
    for (let y = Math.max(0, row(Math.min(a.y, b.y) - r)); y <= Math.min(this.rows - 1, row(Math.max(a.y, b.y) + r)); y++) {
      for (let x = Math.max(0, col(Math.min(a.x, b.x) - r)); x <= Math.min(this.cols - 1, col(Math.max(a.x, b.x) + r)); x++) {
        const p = this.place(y * this.cols + x);
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long));
        if (Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t) < r) this.taken[y * this.cols + x] = 1;
      }
    }
  }

  // is everything inside this plot free?
  free(plot) {
    const nx = Math.ceil(plot.w / Land.CELL);
    const ny = Math.ceil(plot.d / Land.CELL);
    for (let i = 0; i <= nx; i++) {
      for (let k = 0; k <= ny; k++) if (this.isTaken(plot.at(-plot.w / 2 + (plot.w * i) / nx, (plot.d * k) / ny))) return false;
    }
    return true;
  }

  isTaken(p) {
    const x = Math.floor((p.x - this.x0) / Land.CELL);
    const y = Math.floor((p.y - this.y0) / Land.CELL);
    return x < 0 || y < 0 || x >= this.cols || y >= this.rows || !!this.taken[y * this.cols + x];
  }

  take(plot) {
    const { CELL } = Land;
    for (let x = -plot.w / 2; x <= plot.w / 2; x += CELL / 2) {
      for (let y = 0; y <= plot.d; y += CELL / 2) {
        const p = plot.at(x, y);
        const i = Math.floor((p.y - this.y0) / CELL) * this.cols + Math.floor((p.x - this.x0) / CELL);
        this.taken[i] = 1;
      }
    }
  }
}

class Plot {
  // o: on the middle of the road; h: along it; away: how far from the middle of the road it starts
  constructor(kind, { p, q, along, o, h, n, away }, w, d) {
    Object.assign(this, { kind, p, q, along, o, h, n, away, w, d });
    this.corner = add(o, scale(n, away));
    this.turn = Math.atan2(h.y, h.x);
    this.middle = this.at(0, d / 2);
    this.reach = Math.hypot(w, d) / 2;
  }

  at(x, y) {
    return new Point(this.corner.x + this.h.x * x + this.n.x * y, this.corner.y + this.h.y * x + this.n.y * y);
  }

  rect(x, y, w, d) {
    return [this.at(x, y), this.at(x + w, y), this.at(x + w, y + d), this.at(x, y + d)];
  }
}

class Field extends Plot {
  static ROW = 46; // how wide the machines work
  static EDGE = 34; // grass round it, where they turn
  static CROPS = {
    wheat: { name: "Wheat", machine: "combine", straw: true },
    maize: { name: "Maize", machine: "combine" },
    rape: { name: "Rapeseed", machine: "combine" },
    sunflower: { name: "Sunflowers", machine: "combine" },
    cabbage: { name: "Cabbages", machine: "harvester", water: true },
    potato: { name: "Potatoes", machine: "harvester", water: true },
    sprouts: { name: "Brussels sprouts", machine: "harvester" },
  };
  static STEPS = ["grow", "harvest", "wait", "plough", "wait", "sow"];
  static SPEED = { harvest: 46, plough: 62, sow: 70 }; // px a second

  constructor(place, w, d, crop) {
    const rows = Math.round((d - Field.EDGE * 2) / Field.ROW);
    super("field", place, w, rows * Field.ROW + Field.EDGE * 2);
    this.crop = crop;
    this.cw = w - Field.EDGE * 2;
    this.rows = rows;
    this.cd = this.rows * Field.ROW;
    this.turnLong = (Math.PI * Field.ROW) / 2;
    this.long = this.rows * (this.cw + this.turnLong);
    this.step = 0;
    this.t = 0; // seconds in this step
    this.s = 0; // how far the machine has driven
    this.load = 0;
    this.bales = [];
    if (Field.CROPS[crop].straw) for (let s = 200; s < this.long; s += 310) this.bales.push(s);
  }

  get job() {
    return Field.STEPS[this.step];
  }

  get busy() {
    return this.job in Field.SPEED;
  }

  // where the machine is after s px, in the frame of the crop: up one row, down the next
  pose(s) {
    const { cw, turnLong } = this;
    const one = cw + turnLong;
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor(s / one)));
    const t = s - r * one;
    const dir = r % 2 ? -1 : 1;
    const y = (r + 0.5) * Field.ROW;
    if (t <= cw || r == this.rows - 1) return { x: dir * (t - cw / 2), y, a: dir > 0 ? 0 : Math.PI, r, dir, part: Math.max(0, Math.min(1, t / cw)) };
    const f = ((t - cw) / turnLong) * Math.PI;
    return { x: dir * (cw / 2 + (Math.sin(f) * Field.ROW) / 2), y: y + ((1 - Math.cos(f)) * Field.ROW) / 2, a: dir > 0 ? f : Math.PI - f, r, dir, part: 1 };
  }

  next() {
    this.step = (this.step + 1) % Field.STEPS.length;
    this.t = this.s = 0;
  }

  update(dt, growing) {
    this.t += dt;
    const { job } = this;
    if (job in Field.SPEED) {
      this.s += Field.SPEED[job] * dt;
      if (job == "harvest") this.load = (this.s / this.cw) % 2 / 2; // the trailer, emptied every two rows
      if (this.s > this.long - this.turnLong + 40) this.next();
    } else if (this.t > (job == "grow" ? 200 : 14) && (job != "grow" || growing)) this.next();
  }
}

class Animal {
  // how long, how fast (px a second), how much it lies down
  static KINDS = {
    cow: { name: "Cow", len: 31, wid: 13, speed: 9, rest: 0.35 },
    calf: { name: "Calf", len: 19, wid: 8, speed: 14, rest: 0.3 },
    sheep: { name: "Sheep", len: 17, wid: 10, speed: 10, rest: 0.25 },
    lamb: { name: "Lamb", len: 10, wid: 6, speed: 22, rest: 0.15 },
    pig: { name: "Pig", len: 19, wid: 10, speed: 12, rest: 0.4 },
    piglet: { name: "Piglet", len: 10, wid: 5.5, speed: 24, rest: 0.15 },
    chicken: { name: "Chicken", len: 8, wid: 5, speed: 15, rest: 0.05 },
    rooster: { name: "Rooster", len: 9, wid: 5.5, speed: 15, rest: 0.05 },
    horse: { name: "Horse", len: 32, wid: 10, speed: 20, rest: 0.05 },
    goat: { name: "Goat", len: 16, wid: 7.5, speed: 15, rest: 0.2 },
    alpaca: { name: "Alpaca", len: 18, wid: 9, speed: 11, rest: 0.2 },
    duck: { name: "Duck", len: 9, wid: 5, speed: 12, rest: 0.05 },
    dog: { name: "Farm dog", len: 14, wid: 5.5, speed: 42, rest: 0.3 },
    cat: { name: "Cat", len: 9, wid: 3.6, speed: 26, rest: 0.5 },
  };

  constructor(kind, pen) {
    Object.assign(this, { kind, pen, ...Animal.KINDS[kind] });
    const { x0, x1, y0, y1 } = pen;
    this.x = lerp(x0, x1, Math.random());
    this.y = lerp(y0, y1, Math.random());
    this.a = Math.random() * 6.28;
    this.look = Math.random(); // its colours
    this.state = "eat";
    this.wait = Math.random() * 9;
    this.walk = Math.random() * 9; // for its legs
  }

  update(dt, night, all) {
    const { pen } = this;
    if (this.state == "walk") {
      const [dx, dy] = [this.to.x - this.x, this.to.y - this.y];
      const d = Math.hypot(dx, dy);
      const want = Math.atan2(dy, dx);
      const off = Math.atan2(Math.sin(want - this.a), Math.cos(want - this.a));
      this.a += Math.max(-2.4 * dt, Math.min(2.4 * dt, off));
      const go = this.speed * (this.hurry || 1) * Math.max(0.15, Math.cos(off)) * dt;
      this.x += Math.cos(this.a) * go;
      this.y += Math.sin(this.a) * go;
      this.walk += go * (24 / this.len) * 0.3;
      if (d < this.len * 0.6 || (this.wait -= dt) < -25) [this.state, this.wait] = ["eat", 3 + Math.random() * 9];
    } else if ((this.wait -= dt) < 0) {
      const r = Math.random();
      if (night ? r < 0.93 : r < this.rest * 0.6) [this.state, this.wait] = ["lie", 14 + Math.random() * 30];
      else {
        this.state = "walk";
        this.wait = 0;
        this.hurry = r > 0.94 ? 2 : 1;
        this.to = { x: lerp(pen.x0, pen.x1, Math.random()), y: lerp(pen.y0, pen.y1, Math.random()) };
        // mostly not far, or to the food
        if (pen.food && r < 0.75 && r > 0.6) this.to = { x: pen.food.x + (Math.random() - 0.5) * 60, y: pen.food.y + (Math.random() < 0.5 ? -1 : 1) * (this.len * 0.5 + 12) };
        else if (r > 0.3) this.to = { x: lerp(this.x, this.to.x, 0.3), y: lerp(this.y, this.to.y, 0.3) };
      }
    }
    // not through each other
    for (const o of all) {
      if (o == this) continue;
      const [dx, dy] = [this.x - o.x, this.y - o.y];
      const room = (this.len + o.len) * 0.42;
      const d = Math.hypot(dx, dy) || 1;
      if (d > room || this.state == "lie") continue;
      const push = ((room - d) / room) * 14 * dt;
      this.x += (dx / d) * push;
      this.y += (dy / d) * push;
    }
    this.x = Math.max(pen.x0, Math.min(pen.x1, this.x));
    this.y = Math.max(pen.y0, Math.min(pen.y1, this.y));
  }
}

/* How much sun and wind there is now, what they make, and what the town uses (MW) */
class Energy {
  constructor({ turbines, panels, roofs, homes, towers }) {
    Object.assign(this, { turbines, panels, roofs });
    this.size = 0.6 + homes * 0.022 + towers * 0.09; // what the town uses at most
    this.store = 0.5; // the battery, 0 .. 1
    this.water = 0.6; // the rainwater tanks, 0 .. 1
    this.t = Math.random() * 900;
    this.dir = Math.random() * 6.28;
    this.turn = 0; // of the blades
    this.update(0, { sun: 0.5, hour: 9 }, { rain: 0, fog: 0 });
  }

  update(dt, daylight, weather) {
    this.t += dt;
    const { t } = this;
    const waves = 0.5 + 0.28 * Math.sin(t / 47) + 0.16 * Math.sin(t / 19 + 2) + 0.06 * Math.sin(t / 5.3);
    this.wind = Math.max(0.04, Math.min(1, waves * (1 - 0.6 * weather.fog) + 0.3 * weather.rain)); // a shower brings wind
    this.dir += (Math.sin(t / 130) * 0.5 - Math.sin(t / 61) * 0.3) * 0.01 * dt;
    this.turn += dt * (0.25 + this.wind * 1.9);
    this.sun = daylight.sun * (1 - 0.75 * weather.rain) * (1 - 0.55 * weather.fog);
    this.fromWind = this.turbines * 0.9 * Math.min(1, this.wind * 1.15) ** 1.6;
    this.fromSun = (this.panels * 0.012 + this.roofs * 0.02) * this.sun;
    const { hour } = daylight;
    const bump = (at, wide) => Math.exp(-(((hour - at) / wide) ** 2));
    this.use = this.size * (0.35 + 0.35 * bump(8, 1.8) + 0.25 * bump(13, 3) + 0.6 * bump(19, 2.4));
    this.made = this.fromWind + this.fromSun;
    const over = this.made - this.use;
    const before = this.store;
    this.store = Math.max(0, Math.min(1, this.store + (over * dt) / 260));
    const flow = dt ? ((before - this.store) * 260) / dt : 0; // out of the battery
    this.green = Math.min(1, (Math.min(this.made, this.use) + Math.max(0, flow)) / this.use);
    this.water = Math.max(0.08, Math.min(1, this.water + (weather.rain * 0.012 - 0.0009 * (0.4 + this.sun)) * dt));
  }
}

class Farms {
  // the plots, in the order in which they choose their place: [kind, w, d, crop]
  static WISHES = [
    ["yard", 680, 420], ["field", 780, 390, "wheat"], ["cows", 540, 370], ["glass", 480, 350], ["pigs", 320, 240],
    ["sheep", 440, 320], ["solar", 620, 360], ["chickens", 250, 220], ["field", 700, 350, "maize"], ["orchard", 440, 330],
    ["horses", 420, 300], ["field", 640, 340, "cabbage"], ["field", 720, 390, "sunflower"], ["goats", 280, 230],
    ["field", 700, 350, "rape"], ["ducks", 260, 230], ["field", 640, 340, "potato"], ["solar", 520, 320], ["field", 760, 390, "wheat"],
    ["cows", 460, 330], ["field", 640, 340, "maize"], ["glass", 480, 350], ["field", 700, 390, "wheat"], ["field", 560, 300, "rape"], ["sheep", 400, 300],
  ];
  static HERDS = {
    cows: [["cow", 9], ["calf", 3]], sheep: [["sheep", 11], ["lamb", 4], ["alpaca", 2]], pigs: [["pig", 7], ["piglet", 7]],
    chickens: [["chicken", 17], ["rooster", 1]], horses: [["horse", 4]], goats: [["goat", 7]], ducks: [["duck", 10]],
  };
  static WORK = ["Feeding the animals", "Looking after the cows", "Mending the fence", "Carrying hay", "Checking the tractor", "Cleaning the yard", "Collecting the eggs"];

  // finds the places; the world gets them in world.farms. Call it before the renderer is made
  static plan(world, map, scenery) {
    const farms = { plots: [], turbines: [] };
    world.farms = farms;
    const { points } = world.graph;
    const road = (world.countrys || []).filter(([a, b]) => map.drives(a, b));
    if (!road.length || !scenery) return farms;
    const line = [...new Set(road.flat())].map((i) => points[i]);
    const land = new Land(world, scenery, line);
    // every place along the road where a plot could start, on both sides
    const places = [];
    for (const [x, y] of road) {
      const len = distance(points[x], points[y]);
      if (len < 300) continue;
      for (const [p, q] of [[x, y], [y, x]]) {
        const h = normalize(subtract(points[q], points[p]));
        const n = new Point(-h.y, h.x);
        for (let along = 60; along < len - 60; along += 50) places.push({ p, q, along, len, o: add(points[p], scale(h, along)), h, n });
      }
    }
    const { hash } = TownRenderer;
    let yard = null;
    const winter = Seasons.of(world).snow;
    for (const [kind, w, d, crop] of Farms.WISHES) {
      const near = kind == "yard" ? [94, 120] : [94, 150, 260, 380, 440, 500, 560, 640, 720, 800, 880, 960, 1040];
      const tries = [];
      places.forEach((place, i) => {
        if (kind == "yard" && (place.along < 200 || place.along > place.len - 200)) return; // (lorries stop there)
        for (const away of near) {
          const home = yard ? distance(add(place.o, scale(place.n, away + d / 2)), yard.middle) : 0;
          tries.push({ place, away, cost: away * 0.9 + home * (Farms.HERDS[kind] || kind == "glass" ? 0.8 : 0.35) + hash(i, w + away) * 160 });
        }
      });
      tries.sort((a, b) => a.cost - b.cost);
      for (const { place, away } of tries) {
        const at = { ...place, away };
        const plot = kind == "field" ? new Field(at, w, d, winter ? "sprouts" : crop) : new Plot(kind, at, w, d);
        if (!land.free(plot)) continue;
        land.take(plot);
        farms.plots.push(plot);
        if (kind == "yard") yard = plot;
        break;
      }
    }
    farms.yard = yard;
    // the wind turbines: in the open, well away from houses and roads
    const open = [];
    for (let i = 0; i < land.taken.length; i += 3) {
      const p = land.place(i);
      if ([[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70]].some(([x, y]) => land.isTaken({ x: p.x + x, y: p.y + y }))) continue;
      const away = Math.min(...line.map((q) => distance(p, q)), ...road.map(([a, b]) => new Segment(points[a], points[b]).distanceToPoint(p)));
      if (away < 260 || away > 1250) continue;
      open.push({ p, cost: Math.abs(away - 620) + hash(p.x, p.y) * 500 });
    }
    open.sort((a, b) => a.cost - b.cost);
    for (const { p } of open) {
      if (farms.turbines.length == 8) break;
      if (farms.turbines.some((t) => distance(t, p) < 470)) continue;
      farms.turbines.push({ x: p.x, y: p.y, start: hash(p.x, p.y) * 6 });
    }
    const keep = farms.plots.map((p) => ({ p, poly: new Polygon(p.rect(-p.w / 2 - 40, -30, p.w + 80, p.d + 70)) }));
    world.trees = world.trees.filter((t) => !keep.some(({ p, poly }) => distance(p.middle, t.center) < p.reach + 90 && poly.containsPoint(t.center)) && !farms.turbines.some((q) => distance(q, t.center) < 110));
    return farms;
  }

  constructor(world, town, daylight, weather) {
    Object.assign(this, { world, town, daylight, weather, ...world.farms });
    this.fields = this.plots.filter((p) => p instanceof Field);
    // every field somewhere else in its year; the first one is being harvested right now
    this.fields.forEach((f, i) => {
      f.step = [1, 0, 3, 1, 0, 5, 1, 0][i % 8];
      if (f.step) f.s = f.long * (0.12 + 0.5 * Math.random());
      else f.t = 60 + Math.random() * 120;
    });
    for (const p of this.plots) {
      if (p.kind == "yard") p.pen = { x0: -p.w / 2 + 30, x1: p.w / 2 - 30, y0: 190, y1: 250 };
      else if (Farms.HERDS[p.kind]) p.pen = { x0: -p.w / 2 + 24, x1: p.w / 2 - 24, y0: 24, y1: p.d - 24, food: { x: p.w * 0.22, y: p.d * 0.72 } };
      else continue;
      p.animals = (p.kind == "yard" ? [["dog", 1], ["cat", 2], ["chicken", 4]] : Farms.HERDS[p.kind]).flatMap(([k, n]) => Array.from({ length: n }, () => new Animal(k, p.pen)));
    }
    const { buildings } = world;
    this.energy = new Energy({
      turbines: this.turbines.length,
      panels: this.plots.filter((p) => p.kind == "solar").reduce((s, p) => s + (p.w * p.d) / 3000, 0),
      roofs: buildings.filter((b) => Farms.roofPanels(b)).length,
      homes: buildings.filter((b) => !b.tower).length,
      towers: buildings.filter((b) => b.tower).length,
    });
    world.energy = this.energy;
    const { yard } = this;
    if (!yard) return;
    // where the lorry for the milk stops (sites.js lets it come and go)
    const lay = yard.at(0, 24);
    yard.stop = { p: yard.p, q: yard.q, along: yard.along, o: yard.o, h: yard.h, lay, angle: Math.atan2(-yard.h.x, -yard.h.y), truck: null, coming: null, next: 12, people: [] };
    if (!town.footpaths.doors.length) return;
    for (let k = 0; k < 5; k++) {
      const who = Citizens.make(k == 1 ? "senior" : "adult");
      who.job = k < 2 ? "Farmer" : "Farmhand";
      who.mood = "At work";
      const plot = k < 2 ? yard : Citizens.pick(this.plots.filter((p) => p.pen || p.kind == "glass" || p.kind == "orchard"));
      const w = new Walker(town.footpaths, walkerBrain, who, this.#spot(plot));
      Object.assign(w, { farmer: plot, color: Citizens.pick(["#2b5fa8", "#3c7a3f", "#a8402b"]), style: "cap", hair: Citizens.pick(["#d9b65a", "#4d7a3a"]), extra: null, pace: 0.24, rest: Math.random() * 300 });
      w.words = Citizens.pick(Farms.WORK);
      yard.stop.people.push(w);
      town.people.push(w);
    }
  }

  // which houses have solar panels on the roof
  static roofPanels(b) {
    if (b.tower) return false;
    const c = b.base ? b.base.points[0] : b.points[0];
    return TownRenderer.hash(c.x * 1.7, c.y * 0.9) < 0.42;
  }

  #spot(p) {
    const m = 30;
    if (p.kind == "yard") return p.at((Math.random() - 0.5) * (p.w - 90), 185 + Math.random() * 70);
    return p.at((Math.random() - 0.5) * (p.w - m * 2), m * 0.4 + Math.random() * m);
  }

  update() {
    const dt = 1 / 60;
    const { town } = this;
    const night = this.daylight.dark > 0.6;
    this.energy.update(dt, this.daylight, this.weather.amount);
    for (const f of this.fields) f.update(dt, true);
    for (const p of this.plots) {
      // (nobody watches: then they can wait)
      if (!p.animals || !this.near(p)) continue;
      for (const a of p.animals) a.update(dt, night && a.kind != "dog", p.animals);
    }
    const { yard } = this;
    if (!yard) return;
    const { stop } = yard;
    for (const w of stop.people) {
      w.inside = night ? 1 : 0;
      if (night || w.to || --w.rest > 0) continue;
      w.rest = 160 + Math.random() * 420;
      w.go(this.#spot(w.farmer), "Walking over the farm", (q) => (q.words = Citizens.pick(Farms.WORK)));
    }
    if (town.sites) town.sites.visit(stop, night || stop.rest > 0 ? null : "milk", 22, dt);
    if (stop.truck) stop.rest = 150;
    else if (stop.rest > 0) stop.rest -= dt;
    // now and then a tractor on the road
    if ((this.road = (this.road ?? 8) - dt) > 0) return;
    this.road = 20;
    if (night || town.cars.some((c) => c.model == "farmTractor")) return;
    const car = town.add("#2f7d32", town.carInfos[0], false, null, null, { close: yard.o });
    if (!car) return;
    const who = Citizens.make("adult");
    who.job = "Farmer";
    Object.assign(car, { model: "farmTractor", color: Citizens.pick(["#2f7d32", "#c0392b", "#2b5fb3"]), style: "calm", maxSpeed: car.maxSpeed * 0.75, driver: who, purpose: "Driving to the next field" });
  }

  near(p) {
    const { sees } = this.town;
    if (!sees) return true;
    const eye = freemode.free ? freemode.eye : bestCar;
    const z = viewport.zoom;
    return Math.abs(p.middle.x - eye.x) < (window.innerWidth / 2) * z + p.reach && Math.abs(p.middle.y - eye.y) < (window.innerHeight / 2) * z + p.reach;
  }

  // a tour: the next thing worth looking at
  tour() {
    const stops = [];
    const one = (kind, words) => {
      const p = this.plots.find((o) => o.kind == kind);
      if (p) stops.push({ p: p.middle, zoom: 0.9, words });
    };
    one("yard", "The farm");
    const f = this.fields.find((o) => o.job == "harvest") || this.fields[0];
    if (f) stops.push({ p: f.middle, zoom: 0.9, words: `${Field.CROPS[f.crop].name}: ${{ harvest: "harvest time", plough: "ploughing", sow: "sowing", grow: "growing", wait: "harvested" }[f.job]}` });
    one("cows", "The cows");
    one("sheep", "Sheep, lambs and alpacas");
    one("pigs", "The pigs");
    one("chickens", "The chickens");
    one("horses", "The horses");
    one("goats", "The goats");
    one("ducks", "The duck pond");
    one("glass", "The greenhouses");
    one("orchard", "The orchard");
    one("solar", "The solar farm");
    if (this.turbines.length) stops.push({ p: this.turbines[0], zoom: 1.1, words: "The wind farm" });
    if (!stops.length) return null;
    this.at = ((this.at ?? -1) + 1) % stops.length;
    return stops[this.at];
  }
}
