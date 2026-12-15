/* Building sites. On an empty plot along a street a new building goes up, in phases: digging the pit,
   pouring the floor, storey after storey of concrete, then the walls, the windows and the roof. A
   digger loads dump trucks, a concrete mixer comes by, a tower crane lifts pallets up, and the
   builders walk around. The trucks are ordinary cars with a brain: they drive here over the road
   (Errand, life.js) and away again. Once a building has stood there a while and nobody looks, the
   next one starts.

   Everything is in the frame of the plot: u along the street, v away from the middle of the road. */
class Site {
  static PHASES = [["Digging the pit", 130], ["Pouring the floor", 70], ["Building the storeys", 260], ["Walls and windows", 110], ["Finished", 240]]; // seconds
  static FLOOR = 42; // the height of a storey, like the towers (renderer.js)
  static V0 = 86; // the fence along the street
  static LAY = 112; // the middle of the strip where the trucks stop
  static JOBS = ["Bricklayer", "Concrete worker", "Crane signaller", "Foreman", "Steel fixer", "Digger's mate"];
  static WORK = [
    ["Guiding the digger", "Checking the depth of the pit", "Marking out the plot"],
    ["Smoothing the concrete", "Holding the concrete hose"],
    ["Tying steel bars", "Setting up the formwork", "Signalling to the crane"],
    ["Fitting windows", "Laying bricks", "Painting a wall"],
    ["Sweeping up", "Locking up the site"],
  ];

  constructor({ p, q, along, o, h, n, w, d }) {
    Object.assign(this, { p, q, along, o, h, n, w, d });
    this.v1 = 178; // where the building starts
    this.depth = this.v1 + d + 46 - Site.V0;
    this.half = w / 2 + 78;
    this.base = this.rect(-w / 2, this.v1, w, d);
    this.yard = this.rect(-this.half, Site.V0, this.half * 2, this.depth);
    this.middle = this.at(0, this.v1 + d / 2);
    this.crane = { ...this.at(-w / 2 - 42, this.v1 + d * 0.55), a: Math.random() * 6, r: 150, hook: 120, hold: false, k: 0, wait: 0 };
    this.stack = this.at(w / 2 + 42, this.v1 + d * 0.6);
    this.heap = this.at(w / 2 + 38, this.v1 + 20);
    this.digger = { ...this.at(-w * 0.12, this.v1 - 22), body: 0, arm: 0, t: 0 };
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
    let { t } = this;
    for (let i = 0; i < Site.PHASES.length; i++) {
      const [name, long] = Site.PHASES[i];
      if (t < long) return { i, name, k: t / long };
      t -= long;
    }
    return { i: 4, name: "Finished", k: 1 };
  }

  get done() {
    return this.phase.i == 4;
  }

  get floors() {
    return Math.round(this.building.height / Site.FLOOR);
  }

  // how high it is now
  get high() {
    const { i, k } = this.phase;
    return i < 2 ? 0 : i == 2 ? Math.max(0.2, k) * this.building.height : this.building.height;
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
      // one at the start, the other one half way
      s.t = k ? 215 + Math.random() * 120 : Math.random() * 40;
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
    Object.assign(this, { t: 0, mixed: false, next: 4 });
    if (this.item) Object.assign(this.item, { height: this.building.height, light: null, shadowKey: null });
  }
}

/* what happens on the sites: the machines, the trucks and the builders */
class Sites {
  constructor(sites, town) {
    Object.assign(this, { list: sites, town });
    if (!town.footpaths.doors.length) return;
    for (const s of sites) {
      for (let k = 0; k < 5; k++) {
        const who = Citizens.make("adult");
        who.job = Citizens.pick(Site.JOBS);
        who.mood = "At work";
        const w = new Walker(town.footpaths, walkerBrain, who, this.#spot(s));
        Object.assign(w, { builder: s, color: k % 2 ? "#ff7a1a" : "#e8e337", style: "cap", hair: k == 0 ? "#f5f5f5" : "#ffc21a", extra: null, pace: 0.22, rest: Math.random() * 300 });
        w.words = Citizens.pick(Site.WORK[s.phase.i]);
        s.people.push(w);
        town.people.push(w);
      }
    }
  }

  // somewhere on the site, next to the building
  #spot(s) {
    const side = Math.floor(Math.random() * 3);
    const { w, d, v1 } = s;
    if (s.phase.i >= 2 || side) {
      const u = (side == 1 ? -1 : 1) * (w / 2 + 14 + Math.random() * 12);
      return side ? s.at(u, v1 + Math.random() * d) : s.at((Math.random() - 0.5) * w, v1 - 14 - Math.random() * 22);
    }
    return s.at((Math.random() - 0.5) * w * 0.9, v1 + d + 12 + Math.random() * 14);
  }

  update() {
    const dt = 1 / 60;
    const { town } = this;
    for (const s of this.list) {
      s.t += dt;
      const { i, k } = s.phase;
      if (i == 4 && k >= 1 && !s.truck && !s.coming && !(town.sees && town.sees(s.middle))) s.fresh();
      this.#trucks(s, i, k, dt);
      this.#digger(s, i, dt);
      this.#crane(s, i, dt);
      for (const p of s.people) {
        if (i == 4 && k > 0.12) {
          p.inside = 1; // home: it is finished
          continue;
        }
        p.inside = 0;
        if (p.to || --p.rest > 0) continue;
        p.rest = 120 + Math.random() * 360;
        p.go(this.#spot(s), "Walking across the site", (q) => (q.words = Citizens.pick(Site.WORK[s.phase.i])));
      }
    }
    // the trucks that have been here leave town when nobody looks
    for (const c of [...town.cars]) if (c.siteTruck && c.home && c != town.world.bestCar && !(town.sees && town.sees(c))) town.remove(c);
  }

  /* ---- the trucks ---- */

  static TRUCKS = {
    tipper: { color: "#ffffff", full: "#8a6f4d", job: "Dump truck driver", comes: "Coming to fetch earth", goes: "Taking the earth away" },
    mixer: { color: "#eef0f2", job: "Concrete mixer driver", comes: "Bringing concrete", goes: "Back to the concrete plant" },
    milk: { color: "#ffffff", job: "Milk lorry driver", comes: "Coming to fetch the milk", goes: "Taking the milk to the dairy" }, // (farms.js)
  };

  #trucks(s, i, k, dt) {
    const want = i == 0 && k < 0.92 ? "tipper" : i == 1 && k < 0.5 && !s.mixed ? "mixer" : null;
    if (this.visit(s, want, want == "tipper" ? 16 : 24, dt) == "mixer") s.mixed = true;
  }

  /* lets a truck come to a strip next to the road and go again. `s`: { p, q, along, o, h: where the
     road is; lay, angle: where it stands }, `want`: which one is needed, `stay`: how many seconds.
     Returns the model of the one that is sent on its way now */
  visit(s, want, stay, dt) {
    const { town } = this;
    if (s.coming && (!town.cars.includes(s.coming) || s.coming.damaged)) s.coming = null;
    if (s.truck) {
      const t = s.truck;
      t.t += dt;
      if (t.model == "tipper") t.load = Math.min(1, t.t / 14);
      if (t.t > stay) this.#leave(s);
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
    Object.assign(car, { model: t.model, color: Sites.TRUCKS[t.model].full || Sites.TRUCKS[t.model].color, siteTruck: true, home: true, style: null, driver: t.driver, purpose: Sites.TRUCKS[t.model].goes, x: s.lay.x, y: s.lay.y, angle: s.angle });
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

  // digs, and swings round to load a truck
  #digger(s, i, dt) {
    const g = s.digger;
    g.t += dt;
    const along = Math.atan2(s.n.y, s.n.x);
    const loads = s.truck && s.truck.model == "tipper";
    const swing = Math.sin(g.t * 0.9);
    const want = along + (i > 0 ? 0.6 : loads && swing > 0 ? Math.PI : swing * 0.5);
    g.body += Math.atan2(Math.sin(want - g.body), Math.cos(want - g.body)) * Math.min(1, dt * 2.2);
    g.arm = i == 0 ? (Math.sin(g.t * 2.1) + 1) / 2 : 0.2;
  }

  // lifts pallets from the pile onto the building
  #crane(s, i, dt) {
    const c = s.crane;
    const idle = s.top - 30;
    if (i != 2) {
      c.hook += (idle - c.hook) * Math.min(1, dt);
      c.hold = false;
      c.k = 0;
      return;
    }
    const to = (p) => ({ a: Math.atan2(p.y - c.y, p.x - c.x), r: distance(c, p) });
    if (!c.drop) c.drop = s.at((Math.random() - 0.3) * s.w * 0.6, s.v1 + s.d * (0.25 + Math.random() * 0.5));
    const steps = [
      { ...to(s.stack) }, { hook: 10 }, { wait: 1.4, hold: true }, { hook: idle },
      { ...to(c.drop) }, { hook: s.high + 6 }, { wait: 1.2, hold: false }, { hook: idle, next: true },
    ];
    const g = steps[c.k % steps.length];
    let there = true;
    const move = (key, want, speed, turn = false) => {
      if (want === undefined) return;
      const d = turn ? Math.atan2(Math.sin(want - c[key]), Math.cos(want - c[key])) : want - c[key];
      if (Math.abs(d) <= speed * dt) return (c[key] = want);
      c[key] += Math.sign(d) * speed * dt;
      there = false;
    };
    move("a", g.a, 0.32, true);
    move("r", g.r, 55);
    move("hook", g.hook, 45);
    if (g.wait && there) {
      c.wait += dt;
      if (c.wait < g.wait) there = false;
      else [c.wait, c.hold] = [0, g.hold];
    }
    if (!there) return;
    c.k = (c.k + 1) % steps.length;
    if (g.next) c.drop = null;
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

  // what lies flat and changes: the pit, the floor, the heap of earth, the machines. Under the people
  drawFlat(ctx, near) {
    for (const s of this.sites) {
      if (!near(s.middle, 420)) continue;
      const { i, k } = s.phase;
      const { w, d, v1 } = s;
      SiteRenderer.#frame(ctx, s, () => {
        if (i < 2) {
          ctx.fillStyle = "#8f7450";
          ctx.fillRect(-w / 2 - 10, v1 - 10, w + 20, d + 20);
          // the pit: deeper (darker) while they dig, with its steep sides
          const deep = i ? 1 : k;
          const part = i ? w : w * Math.min(1, 0.25 + k * 0.8);
          for (let e = 0; e < 4; e++) {
            ctx.fillStyle = `rgba(${92 - e * 10}, ${70 - e * 8}, ${46 - e * 6}, ${0.35 + 0.65 * deep})`;
            ctx.fillRect(-w / 2 + e * 3, v1 + e * 3, part - e * 6, d - e * 6);
          }
          if (i == 1) {
            ctx.fillStyle = "#bdbab2";
            ctx.fillRect(-w / 2 + 4, v1 + 4, (w - 8) * k, d - 8);
            ctx.strokeStyle = "rgba(130, 84, 60, 0.5)"; // the steel bars, until the concrete covers them
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let u = -w / 2 + 4 + (w - 8) * k; u < w / 2 - 4; u += 9) {
              ctx.moveTo(u, v1 + 6);
              ctx.lineTo(u, v1 + d - 6);
            }
            for (let v = v1 + 10; v < v1 + d - 6; v += 9) {
              ctx.moveTo(-w / 2 + 4 + (w - 8) * k, v);
              ctx.lineTo(w / 2 - 6, v);
            }
            ctx.stroke();
          }
        }
        // bags, pipes and a cabin for the builders
        if (i < 4) {
          for (let p = 0; p < 5; p++) SiteRenderer.#box(ctx, -s.half + 10 + p * 5, v1 + d - 30, 3.6, 44, 1.8, p % 2 ? "#d87f3a" : "#c26d2c");
          SiteRenderer.#box(ctx, w / 2 + 19, v1 + d + 4, 48, 24, 2, "rgba(0, 0, 0, 0.2)");
          SiteRenderer.#box(ctx, w / 2 + 16, v1 + d, 48, 24, 2, "#dfe4e8");
          SiteRenderer.#box(ctx, w / 2 + 18, v1 + d + 2, 44, 20, 1, "#3f7fb5");
          for (let p = 1; p < 5; p++) SiteRenderer.#box(ctx, w / 2 + 18 + p * 9, v1 + d + 2, 1, 20, 0, "#356d9c");
        }
      });
      if (i < 3) this.#heap(ctx, s, i, k);
      if (i < 4) this.#stack(ctx, s);
      if (i < 4) {
        ctx.save();
        ctx.translate(s.crane.x, s.crane.y);
        ctx.rotate(Math.atan2(s.h.y, s.h.x));
        SiteRenderer.#box(ctx, -19, -19, 38, 38, 3, "#8b8f95");
        SiteRenderer.#box(ctx, -16, -16, 32, 32, 2, "#a2a6ab");
        ctx.restore();
      }
      if (s.truck) this.#truck(ctx, s);
      if (i < 2) this.#digger(ctx, s.digger);
    }
  }

  #heap(ctx, s, i, k) {
    const size = i == 0 ? 0.35 + k * 0.65 : i == 1 ? 1 : Math.max(0, 1 - k * 2.2);
    if (size < 0.05) return;
    const { x, y } = s.heap;
    const turn = Math.atan2(s.n.y, s.n.x);
    for (const [r, color] of [[34, "#7d6343"], [29, "#8d7150"], [21, "#9c8059"], [11, "#ad916a"]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let a = 0; a < 12; a++) {
        const b = turn + (a / 12) * 6.283;
        const far = r * size * (0.85 + 0.3 * TownRenderer.hash(a, r));
        ctx.lineTo(x - (34 - r) * 0.15 + Math.cos(b) * far * (a % 6 ? 1 : 1.15), y - (34 - r) * 0.2 + Math.sin(b) * far);
      }
      ctx.fill();
    }
  }

  #stack(ctx, s) {
    ctx.save();
    ctx.translate(s.stack.x, s.stack.y);
    ctx.rotate(Math.atan2(s.n.y, s.n.x));
    for (let k = 0; k < 6; k++) {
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
    const pic = Vehicles.picture(t.model, t.load > 0.35 ? "#8a6f4d" : t.model == "tipper" ? "#ffffff" : "#eef0f2", { brake: true, blink: Car.blink() ? "right" : null });
    ctx.save();
    ctx.translate(s.lay.x, s.lay.y);
    ctx.rotate(-s.angle);
    ctx.fillStyle = "rgba(16, 22, 48, 0.25)";
    ctx.beginPath();
    ctx.roundRect(-pic.wid / 2 + 4, -pic.len / 2 + 5, pic.wid, pic.len, 5);
    ctx.fill();
    ctx.drawImage(pic.canvas, -pic.w / 2, -pic.h / 2, pic.w, pic.h);
    ctx.restore();
    if (t.model != "mixer") return;
    // the hose, from the mixer into the pit
    const end = s.at(-s.w / 2 + 10 + (s.w - 20) * s.phase.k, s.v1 + s.d / 2);
    const mid = s.at(-s.w * 0.3, s.v1 - 14);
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

  #digger(ctx, g) {
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.save();
    ctx.rotate(g.body * 0.15);
    for (const y of [-17, 8]) {
      SiteRenderer.#box(ctx, -21, y, 42, 9.5, 3, "#24272d");
      ctx.fillStyle = "#3a3e46";
      for (let x = -18; x < 19; x += 5) ctx.fillRect(x, y + 1, 2, 7.5);
    }
    ctx.restore();
    ctx.rotate(g.body);
    SiteRenderer.#box(ctx, -15, -11, 32, 28, 4, "rgba(0, 0, 0, 0.2)");
    const reach = 32 + g.arm * 27;
    ctx.lineCap = "round";
    for (const [w, c] of [[8, "#b98608"], [5, "#f0b81c"]]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(8, 4);
      ctx.lineTo(8 + reach, 4);
      ctx.stroke();
    }
    SiteRenderer.#box(ctx, 8 + reach * 0.5 - 3, 0.5, 6, 7, 2, "#8a8f96");
    SiteRenderer.#box(ctx, 6 + reach, -3, 11, 14, 2.5, "#50545b");
    ctx.fillStyle = "#c9ced4";
    for (let y = -1.5; y < 10; y += 3.4) ctx.fillRect(16 + reach, y, 3, 1.6);
    SiteRenderer.#box(ctx, -18, -14, 32, 28, 4, "#d99f0d");
    SiteRenderer.#box(ctx, -16.5, -12.5, 29, 25, 3, "#ffc630");
    SiteRenderer.#box(ctx, -20, -12, 8, 24, 2.5, "#3b4048");
    SiteRenderer.#box(ctx, -1, -13, 13, 11, 2.5, "#1d2a38");
    SiteRenderer.#box(ctx, 1, -11.4, 7, 7.6, 1.6, "#3a5874");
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
    const { i, k } = s.phase;
    const { FLOOR } = Site;
    const { w, d, v1 } = s;
    if (i != 2) return;
    const built = Math.max(0.15, k) * s.floors;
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
      if (!near(s.middle, 700) || s.phase.i > 3 || (s.phase.i == 3 && s.phase.k > 0.6)) continue;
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
      if (!near(s.middle, 700) || s.phase.i > 2) continue;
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
