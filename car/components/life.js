/* Life in town: people who live in a house, drive to work, to the shops, out for the evening and
   home again.

   The driving is still all the cars' own neural networks. What this file adds is where they go:
   - Errand: the sat nav for a car with somewhere to be (the trucks have Delivery, trucks.js). It
     finds the shortest way (Route, trucks.js) to a spot by the kerb, and tells the network a
     "waiting line" is coming there, so the car brakes and stops at the spot.
   - Places: the drive of a house, the underground garage of an office (P), the car park of the
     shopping centre, each with a door to walk to.
   - Life: the residents and their day. Night: at home. Weekdays: to work in the morning rush, home
     in the evening rush, now and then shopping or out on the way. Weekends: shopping and going out.
     That is a schedule with chance in it, not a network: a network has to learn from something, and
     there is nothing to learn here that a timetable does not say better.
   What happens after a crash: crashes.js. */

class Errand {
  static REACH = 60; // this close to the spot (px, along the road) and standing still: there

  constructor() {
    this.goal = null; // { p, q, along, any: either way along p - q, before: stop this much earlier, near, there(car) }
    this.trips = []; // what Navigator reads: the piece of road it stops on
    this.bay = 0; // past the middle of that piece, where the spot is
    this.missed = 0;
  }

  go(goal) {
    Object.assign(this, { goal, trips: [], missed: 0 });
  }

  // the way to the spot, from the road a -> b (Navigator asks when it plans ahead)
  plan(map, a, b) {
    const { goal } = this;
    if (!goal || this.trips.length) return null;
    const found = Route.shortest(map, a, b, { p: goal.p, q: goal.q, exact: !goal.any });
    if (!found) {
      this.missed++; // no way there now (a road is closed...): drive on, and ask again
      return null;
    }
    const from = found.way.at(-2) ?? b;
    this.trips.push({ a: from, b: found.way.at(-1) });
    const len = map.length(goal.p, goal.q);
    this.bay = (from == goal.p ? goal.along : len - goal.along) - (goal.before || 0) - len / 2;
    return found.way;
  }

  replan() {
    this.trips = [];
  }

  // every step: is it there?
  update(car, away) {
    const { goal } = this;
    if (!goal) return;
    const close = goal.near && car.still > 90 && distance(car, goal.near.at) < goal.near.r;
    if (close || (away != null && away < Errand.REACH && away > -60 && Math.abs(car.speed) < 0.15)) {
      this.goal = null;
      this.trips = [];
      goal.there(car);
    } else if (this.trips.length && away != null && away < -60) {
      car.nav.reroute(); // past it (it could not stop in time, or it just left next to it): round the block
      const [trip] = this.trips;
      // (back to this same piece of road: then it is about the next time it gets here)
      if (trip && RoadMap.key(trip.a, trip.b) == car.nav.piece && trip.a == car.nav.route[car.nav.at]) trip.round = true;
    }
  }
}

/* Somebody who lives here, when not behind the wheel: walks straight from the car to the door and
   back (no zebra crossings needed: it is a few steps over the drive or the car park), and is inside
   the rest of the time. */
class Walker extends Person {
  constructor(footpaths, brain, who, at) {
    super(footpaths, brain, who);
    Object.assign(this, { x: at.x, y: at.y, walker: true, state: "path", inside: 0, trip: null, words: "", to: null, done: null, inputs: [0, 0, 0, 0, 0, 0] });
    this.pace = Math.max(this.pace, 0.28);
  }

  get doing() {
    return this.words;
  }

  // walk to a place, then `done`
  go(to, words, done = null) {
    Object.assign(this, { to, words, done, inside: 0 });
  }

  update() {
    this.walking = false;
    if (this.inside || !this.to) return;
    const d = distance(this, this.to);
    if (d < 3) {
      const { done } = this;
      this.to = this.done = null;
      if (done) done(this);
      return;
    }
    this.walking = true;
    const want = Math.atan2(this.to.y - this.y, this.to.x - this.x);
    const turn = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
    this.heading += Math.max(-0.2, Math.min(0.2, turn));
    const step = Math.min(d, this.pace) * (Math.abs(turn) > 1 ? 0.3 : 1);
    this.x += Math.cos(want) * step;
    this.y += Math.sin(want) * step;
    this.step += 0.05 + this.pace * 0.55;
  }
}

/* A car that leaves the road for its parking place, or the other way round: a few metres over the
   pavement along a smooth line, slowly. (The network only knows roads, so it does not do this bit.) */
class Glide {
  static dir(angle) {
    return new Point(-Math.sin(angle), -Math.cos(angle));
  }

  // `free`: going out: may it drive onto the road yet?
  constructor(from, to, done, free = null) {
    const k = distance(from, to) * 0.45;
    const [a, b] = [Glide.dir(from.angle), Glide.dir(to.angle)];
    this.p = [from, add(from, scale(a, k)), subtract(to, scale(b, k)), to];
    Object.assign(this, { to, done, free, t: 0, length: distance(from, to) * 1.1 + 1 });
  }

  step(car) {
    if (this.free && this.t > 0.22 && this.t < 0.3 && !this.free()) {
      car.speed = 0;
      car.offGas = 99;
      return;
    }
    this.t = Math.min(1, this.t + 0.85 / this.length);
    const { t } = this;
    const u = 1 - t;
    const [p, q, r, s] = this.p;
    const at = (k) => u * u * u * p[k] + 3 * u * u * t * q[k] + 3 * u * t * t * r[k] + t * t * t * s[k];
    const slope = (k) => u * u * (q[k] - p[k]) + 2 * u * t * (r[k] - q[k]) + t * t * (s[k] - r[k]);
    car.x = at("x");
    car.y = at("y");
    const [dx, dy] = [slope("x"), slope("y")];
    if (Math.hypot(dx, dy) > 0.01) {
      const want = Math.atan2(-dx, -dy);
      car.angle += Math.atan2(Math.sin(want - car.angle), Math.cos(want - car.angle));
    }
    car.speed = 0.85;
    car.offGas = 0;
    if (t < 1) return;
    car.glide = null;
    this.done(car);
  }
}

class Life {
  static DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  static SHOPS = ["the supermarket", "the bakery", "the pharmacy", "the bookshop", "the hardware store", "the butcher's"];
  static OUT = ["the gym", "the cinema", "the café", "a restaurant", "the swimming pool", "a friend's house"];
  static BEFORE = 75; // px before (or after) its drive a car leaves (or joins) the road

  constructor(world, map, town, daylight, colors) {
    Object.assign(this, { world, map, town, daylight, colors });
    this.day = Math.floor(Math.random() * 5);
    this.lastHour = daylight.hour;
    this.t = 0; // hours since the town began
    this.residents = [];
    this.most = 12; // residents on the road at once at most
    this.places = this.#findPlaces();
    if (this.places.homes.length && this.places.work.length && town.footpaths.doors.length) this.#moveIn();
  }

  get weekend() {
    return this.day % 7 >= 5;
  }

  get dayName() {
    return Life.DAYS[this.day % 7];
  }

  // how busy it is on the road at this hour, 0 .. 1: two rush hours on a weekday
  get bustle() {
    const h = this.daylight.hour;
    const bump = (at, wide) => Math.exp(-(((h - at) / wide) ** 2));
    if (this.weekend) return 0.2 + 0.5 * bump(14.5, 4);
    return Math.min(1, 0.2 + 0.8 * bump(8, 1.2) + 0.8 * bump(17.3, 1.5) + 0.3 * bump(12.7, 3));
  }

  /* ---- where you can stop ---- */

  // the piece of road beside p, with p on its right (where you stop), and how far along it
  #kerb(p, reach = 220) {
    const { map } = this;
    let best = null;
    for (const [x, y] of map.edges) {
      for (const [a, b] of [[x, y], [y, x]]) {
        const key = RoadMap.key(a, b);
        if (!map.drives(a, b) || !map.drives(b, a) || [map.motorway, map.ramps, map.bridges, map.yards, map.wide].some((s) => s.has(key))) continue;
        const len = map.length(a, b);
        if (len < 320) continue;
        const h = map.heading(a, b);
        const rel = subtract(p, map.points[a]);
        const side = dot(rel, new Point(-h.y, h.x));
        if (side < 60 || side > reach || (best && side >= best.side)) continue;
        const along = dot(rel, h);
        if (along < 170 || along > len - 170) continue; // (not by a junction: you would stop in its way)
        const spot = map.lane(a, b, along);
        if (this.world.markings.some((m) => (m instanceof Crossing || m instanceof Stop || m instanceof Light || m.type == "busstop") && distance(m.center, spot) < 130)) continue;
        if ((this.world.tunnels || []).some((t) => t.covers(spot, 60))) continue;
        best = { p: a, q: b, along, spot, side, h, angle: Math.atan2(-h.x, -h.y) };
      }
    }
    return best;
  }

  #findPlaces() {
    const { world } = this;
    const homes = [];
    for (const b of world.buildings) {
      if (!b.drive) continue;
      if (b.drive.fits) {
        const kerb = this.#kerb(b.drive.spot, 160);
        if (kerb) {
          b.drive.spot.angle = kerb.angle; // parked the way you drive in
          homes.push({ kind: "home", name: "home", kerb, drive: b.drive, spot: b.drive.spot, door: average(b.drive.points[2], b.drive.points[3]) });
        }
      }
    }
    // offices: an underground garage under some of the towers
    const work = [];
    for (const b of world.buildings.filter((b) => b.tower && !b.site).sort(() => Math.random() - 0.5)) {
      if (work.length >= 14) break;
      const pts = b.base.points;
      const kerb = this.#kerb(average(pts[0], pts[2]), 300);
      if (!kerb || work.some((w) => distance(w.kerb.spot, kerb.spot) < 300)) continue;
      // the way in: the middle of the wall on the street
      const door = pts.map((q, i) => average(q, pts[(i + 1) % 4])).sort((x, y) => distance(x, kerb.spot) - distance(y, kerb.spot))[0];
      const n = new Point(-kerb.h.y, kerb.h.x);
      work.push({ kind: "work", name: "work", garage: true, kerb, door, spot: { ...add(door, scale(n, 34)), angle: Math.atan2(-n.x, -n.y) } });
    }
    // the shopping centre, with a car park of its own (cityGen.js)
    const malls = [];
    const m = world.mall;
    if (m) malls.push({ kind: "shop", name: "the shopping centre", kerb: { p: m.p, q: m.q, any: true, len: this.map.length(m.p, m.q) }, door: m.door, bays: m.bays.map((b) => ({ ...b, car: null, taken: false })) });
    // a town with hardly any houses: people live in the flats, with their car in the garage under it
    for (let k = 0; work.length && homes.length < 18; k++) homes.push({ ...work[k % work.length], kind: "home", name: "home", drive: { car: null } });
    return { homes, work, malls };
  }

  /* ---- who lives here ---- */

  #moveIn() {
    const { homes, work } = this.places;
    const pick = Citizens.pick;
    const { hour } = this.daylight;
    for (const b of this.world.buildings) if (b.drive) b.drive.car = null; // only who lives there has a car there
    for (const home of [...homes].sort(() => Math.random() - 0.5).slice(0, 70)) {
      const who = Citizens.make(Math.random() < 0.85 ? "adult" : "senior");
      const style = Math.random() < 0.25 ? "calm" : Math.random() < 0.7 ? "normal" : "sporty";
      const model = Vehicles.pick(style);
      const r = {
        who, style, model, home,
        color: Vehicles.MODELS[model].color || pick(this.colors),
        work: who.group == "adult" ? pick(work) : null,
        start: 6.6 + Math.random() * 2.2, // when they leave for work
        hours: 7.8 + Math.random() * 1.6,
        at: home, // the place they are at, or null on the road
        car: null,
        until: 0,
      };
      if (r.work && !this.weekend && hour > r.start && hour < r.start + r.hours) r.at = r.work;
      r.person = new Walker(this.town.footpaths, walkerBrain, who, r.at.door);
      r.person.resident = r;
      r.person.inside = 1;
      this.town.people.push(r.person);
      if (r.at == home) home.drive.car = { model: r.model, color: r.color };
      this.#stay(r);
      this.residents.push(r);
    }
  }

  // the next time it is that late, in hours since the town began
  #later(hour) {
    return this.t + ((((hour - this.daylight.hour) % 24) + 24) % 24);
  }

  // inside the place they are at now, until...
  #stay(r) {
    const { hour } = this.daylight;
    const { kind, name } = r.at;
    const morning = () => {
      const day = this.day + (hour > 12 ? 1 : 0);
      return this.#later(r.work && day % 7 < 5 ? r.start : 8.5 + Math.random() * 4);
    };
    const asleep = hour < 6 || hour > 22.5;
    if (kind == "work") r.until = hour < r.start + r.hours ? this.#later(Math.min(22, r.start + r.hours)) : this.t + 0.3;
    else if (kind == "shop") r.until = this.t + 0.7 + Math.random() * 1.2;
    else if (kind == "out") r.until = this.t + 1.2 + Math.random() * 2;
    else if (asleep || (r.work && !this.weekend && hour < r.start)) r.until = morning();
    else {
      r.until = this.t + 1 + Math.random() * 6;
      if (hour + r.until - this.t > 22) r.until = morning(); // nobody leaves in the middle of the night
    }
    r.person.words = kind == "home" ? (asleep ? "Asleep at home" : "At home") : kind == "work" ? "At work" : "At " + name;
  }

  #garage() {
    return Citizens.pick(this.places.work);
  }

  #shop() {
    const mall = this.places.malls[0];
    if (mall && mall.bays.some((b) => !b.taken) && Math.random() < 0.75) return mall;
    return { ...this.#garage(), kind: "shop", name: Citizens.pick(Life.SHOPS) };
  }

  #outing() {
    return { ...this.#garage(), kind: "out", name: Citizens.pick(Life.OUT) };
  }

  // where to go next, from where they are
  #next(r) {
    const { hour } = this.daylight;
    const luck = Math.random();
    if (r.at.kind == "home") {
      if (r.work && !this.weekend && hour > 5.5 && hour < r.start + 2.5) return r.work;
      return luck < (hour > 18.5 ? 0.3 : 0.65) ? this.#shop() : this.#outing();
    }
    if (r.at.kind == "work" && hour < 20) return luck < 0.28 ? this.#shop() : luck < 0.4 ? this.#outing() : r.home;
    if (r.at.kind == "shop" && hour < 19 && luck < 0.15) return this.#outing();
    return r.home;
  }

  /* ---- every step ---- */

  update() {
    const { hour } = this.daylight;
    const passed = hour - this.lastHour;
    if (passed < -0.3) this.day++;
    this.t += 24 / (60 * Daylight.DAY);
    // somebody pressed day / night: everybody looks at the clock again
    if (Math.abs(passed) > 0.3 && passed > -23) for (const r of this.residents) if (r.at && r.person.inside) this.#stay(r);
    this.lastHour = hour;
    let driving = 0;
    for (const r of this.residents) if (!r.at) driving++;
    for (const r of this.residents) {
      if (r.car && !this.town.cars.includes(r.car)) this.home(r); // (stuck for good, or somebody took the car: home by bus)
      if (!r.at || !r.person.inside || this.t < r.until) continue;
      if (driving >= this.most) {
        r.until = this.t + 0.05 + Math.random() * 0.2; // busy enough on the road: a little later
        continue;
      }
      driving++;
      this.#leave(r);
    }
  }

  // back home without driving there
  home(r) {
    if (r.car && r.car.bay0) r.car.bay0.taken = false;
    r.car = null;
    r.at = r.home;
    Object.assign(r.person, { x: r.home.door.x, y: r.home.door.y, inside: 1, to: null });
    r.home.drive.car = { model: r.model, color: r.color };
    this.#stay(r);
  }

  // out of the door, to the car
  #leave(r) {
    const { at: place, person } = r;
    const bags = place.kind == "shop";
    person.extra = bags ? "bags" : person.extra == "bags" ? null : person.extra;
    if (place.garage) return this.#drive(r); // (the lift down to the garage)
    person.x = place.door.x;
    person.y = place.door.y;
    person.go(place.bays ? r.bay : place.spot, bags ? "Back to the car with the shopping" : "Walking to the car", () => this.#drive(r));
  }

  // in the car and off, with the way to the next place
  #drive(r) {
    const { town } = this;
    const from = r.at;
    const spot = from.bays ? r.bay : from.spot;
    // one at a time: somebody else is just pulling out or parking here
    if (town.cars.some((c) => c.glide && distance(c.glide.road, spot) < 320)) {
      if (from.garage) r.until = this.t + 0.06;
      else r.person.go({ x: r.person.x, y: r.person.y }, "Getting into the car", () => this.#drive(r));
      return;
    }
    const to = this.#next(r);
    const { p, q, len } = from.kerb;
    const along = from.bays ? Math.min(len - 20, spot.along + 70) : from.kerb.along + (from.garage ? 60 : Life.BEFORE);
    const car = town.add(r.color, town.carInfos[Math.random() < 0.5 ? 0 : 1], false, null, null, { first: [p, q], along, errand: new Errand(), always: true });
    const road = { x: car.x, y: car.y, angle: car.angle };
    Object.assign(car, { model: r.model, color: r.color, style: r.style, driver: r.who, resident: r, x: spot.x, y: spot.y, angle: spot.angle + (from.garage ? Math.PI : 0) });
    // onto the road when nobody comes
    const h = Glide.dir(road.angle);
    const free = () =>
      town.cars.every((c) => {
        if (c == car || c.glide) return true;
        const d = subtract(c, road);
        const ahead = dot(d, h);
        if (Math.abs(dot(d, new Point(-h.y, h.x))) > 55 || ahead > 90) return true;
        return ahead < -300 || (ahead < -95 && c.still > 30);
      });
    car.glide = new Glide({ x: car.x, y: car.y, angle: car.angle }, road, () => {}, free);
    car.glide.road = road;
    car.fade = from.garage ? 1 : 0;
    if (from.kind == "home") from.drive.car = null;
    if (r.bay) {
      r.bay.car = null;
      r.bay.taken = false;
      r.bay = null;
    }
    r.person.inside = 1;
    r.at = null;
    r.car = car;
    town.swaps.push([r.person, car]);
    this.#goTo(r, to);
  }

  #goTo(r, place) {
    const { car } = r;
    const { kerb } = place;
    let { along } = kerb;
    let bay = null;
    if (place.bays) {
      bay = Citizens.pick(place.bays.filter((b) => !b.taken));
      if (!bay) return this.#goTo(r, r.home);
      bay.taken = true;
      car.bay0 = bay;
      along = bay.along;
    }
    car.purpose = place.kind == "home" ? "Driving home" : place.kind == "work" ? "Driving to work" : `On the way to ${place.name}`;
    const before = place.bays ? 60 : place.garage ? 55 : Life.BEFORE;
    car.nav.delivery.go({ p: kerb.p, q: kerb.q, any: kerb.any, along, before, there: () => this.#arrive(r, place, bay) });
    car.nav.reroute();
  }

  // stopped by the place: off the road, get out and walk in
  #arrive(r, place, bay) {
    const { car, person } = r;
    const spot = bay || place.spot;
    car.fade = place.garage ? -1 : 0;
    const road = { x: car.x, y: car.y };
    car.glide = new Glide({ x: car.x, y: car.y, angle: car.angle }, spot, () => {
      this.town.remove(car);
      car.bay0 = null;
      r.car = null;
      r.at = place;
      const inside = () => {
        person.inside = 1;
        this.#stay(r);
      };
      const start = place.garage ? place.door : spot;
      person.x = start.x;
      person.y = start.y;
      this.town.swaps.push([car, person]);
      if (place.garage) return inside();
      const picture = { model: r.model, color: r.color };
      if (bay) {
        bay.car = picture;
        r.bay = bay;
      } else place.drive.car = picture;
      person.go(place.door, place.kind == "home" ? "Home again: to the front door" : `Walking into ${place.name}`, inside);
    });
    car.glide.road = road;
  }

  // at what time they leave, in words
  leaves(r) {
    const h = (this.daylight.hour + Math.max(0, r.until - this.t)) % 24;
    return `at ${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;
  }

  // where everybody is, for the numbers
  counts() {
    const c = { home: 0, work: 0, shop: 0, out: 0, road: 0 };
    for (const r of this.residents) c[r.at ? r.at.kind : "road"]++;
    return c;
  }
}

/* The places drawn: the way into the garages under the offices, and the shopping centre with its
   car park and the cars in the bays */
class LifeRenderer {
  constructor(world, raised) {
    Object.assign(this, { world, raised, life: null });
  }

  static #path(ctx, points) {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.closePath();
  }

  // the car park, before the roads
  drawGround(ctx, near) {
    const m = this.world.mall;
    if (!m || !near(m.door, 800)) return;
    LifeRenderer.#path(ctx, m.yard);
    ctx.lineJoin = "round";
    for (const [w, c] of [[22, "rgba(30, 50, 20, 0.14)"], [15, "#a9a294"], [11, "#d3cdbf"]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke();
    }
    ctx.fillStyle = "#676c74";
    ctx.fill();
    ctx.save();
    ctx.clip();
    const { hash } = TownRenderer;
    const [xs, ys] = [m.yard.map((p) => p.x), m.yard.map((p) => p.y)];
    const [x0, y0, w, h] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    for (let k = 0; k < 900; k++) {
      ctx.fillStyle = k % 2 ? "rgba(20, 22, 28, 0.13)" : "rgba(220, 225, 232, 0.1)";
      ctx.fillRect(x0 + hash(k, 1) * w, y0 + hash(k, 2) * h, 2, 2);
    }
    ctx.restore();
    // a light pavement along the shop fronts, and flower beds on it
    const [A, B, C, D] = m.base;
    const out = normalize(subtract(A, D));
    const along = normalize(subtract(B, A));
    LifeRenderer.#path(ctx, [A, B, add(B, scale(out, 20)), add(A, scale(out, 20))]);
    ctx.fillStyle = "#d8d2c5";
    ctx.fill();
    ctx.strokeStyle = "#a9a294";
    ctx.lineWidth = 2;
    ctx.stroke();
    const long = distance(A, B);
    for (let u = 30; u < long - 20; u += 52) {
      if (Math.abs(u - long / 2) < 30) continue;
      const p = add(add(A, scale(along, u)), scale(out, 11));
      for (const [r, c] of [[7.5, "#8b6f55"], [6, "#4c8a41"], [4, "#6fb05b"]]) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, 7);
        ctx.fill();
      }
    }
  }

  // after the roads: the lines of the bays, and the ramps of the garages
  drawLines(ctx, near) {
    const m = this.world.mall;
    if (m && near(m.door, 800)) {
      ctx.lineCap = "butt";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 2;
      for (const b of m.bays) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(-b.angle);
        ctx.fillStyle = "#6f747c";
        ctx.fillRect(-19, -29, 38, 59);
        ctx.beginPath();
        ctx.moveTo(-20, 30);
        ctx.lineTo(-20, -30);
        ctx.lineTo(20, -30);
        ctx.lineTo(20, 30);
        ctx.stroke();
        ctx.restore();
      }
    }
    for (const { kerb, door } of this.life ? this.life.places.work : []) {
      if (!near(door, 260)) continue;
      const n = new Point(-kerb.h.y, kerb.h.x);
      const from = add(kerb.spot, scale(n, 28)); // the edge of the road
      const deep = Math.max(10, dot(subtract(door, from), n));
      ctx.save();
      ctx.translate(door.x, door.y);
      ctx.rotate(Math.atan2(n.y, n.x));
      const down = ctx.createLinearGradient(-deep + 30, 0, 0, 0);
      down.addColorStop(0, "#8d9096");
      down.addColorStop(1, "#1b1d22");
      ctx.fillStyle = down;
      ctx.fillRect(-deep, -21, deep + 4, 42);
      ctx.fillStyle = "#f2c230";
      ctx.fillRect(-deep + 30, -23, deep - 30, 3);
      ctx.fillRect(-deep + 30, 20, deep - 30, 3);
      ctx.restore();
      // the blue P
      const p = add(add(from, scale(n, 38)), scale(kerb.h, 36));
      ctx.fillStyle = "#1e5bb8";
      ctx.beginPath();
      ctx.roundRect(p.x - 9, p.y - 9, 18, 18, 3);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("P", p.x, p.y + 1);
    }
  }

  // the cars in the bays
  drawParked(ctx, near) {
    for (const m of this.life ? this.life.places.malls : []) {
      for (const b of m.bays) {
        if (!b.car || !near(b, 60)) continue;
        const pic = Vehicles.picture(b.car.model, b.car.color);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(-b.angle);
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
        ctx.beginPath();
        ctx.roundRect(-pic.wid / 2 + 3, -pic.len / 2 + 4, pic.wid, pic.len, 6);
        ctx.fill();
        ctx.drawImage(pic.canvas, -pic.w / 2, -pic.h / 2, pic.w, pic.h);
        ctx.restore();
      }
    }
  }

  // the shopping centre itself: two halls, the shop fronts under a canopy, plant and solar panels on top
  drawMall(ctx, near, eye) {
    const d = this.world.mall;
    if (!d || !near(d.door, 800)) return;
    const [A, B, C, D] = d.base;
    const at = (x, y) => lerp2D(lerp2D(A, B, x), lerp2D(D, C, x), y);
    const block = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
    const up = (p, k) => this.raised(p, eye, k);
    const fill = (color, pts) => {
      ctx.fillStyle = color;
      LifeRenderer.#path(ctx, pts);
      ctx.fill();
    };
    // walls that face you, then the roof with its edge
    const hall = (base, high, wall, roof, front = null) => {
      const middle = average(base[0], base[2]);
      base.forEach((p, i) => {
        const q = base[(i + 1) % 4];
        const m = average(p, q);
        if (dot(subtract(m, middle), subtract(eye, m)) <= 0) return;
        fill(i % 2 ? wall[1] : wall[0], [p, q, up(q, high), up(p, high)]);
        if (i == 0 && front) front(p, q);
        else {
          // a band of cladding
          const part = (z0, z1, c) => fill(c, [up(p, z0), up(q, z0), up(q, z1), up(p, z1)]);
          part(0, 8, "rgba(70, 76, 84, 0.5)");
          part(high - 12, high - 7, "#c0392b");
        }
      });
      const top = base.map((p) => up(p, high));
      fill("#f4f5f6", top);
      ctx.strokeStyle = "#aeb5bc";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const c = average(top[0], top[2]);
      fill(roof, top.map((p) => lerp2D(p, c, 0.05)));
      return (x, y) => lerp2D(lerp2D(lerp2D(top[0], top[1], x), lerp2D(top[3], top[2], x), y), c, 0);
    };
    const SHOPS = [["#2f7d4f", "#eaf4ee"], ["#c0392b", "#fbeceb"], ["#1f6fb5", "#e8f1f9"], ["#d98a1c", "#fbf2e2"], ["#7d3c98", "#f3eaf7"]];
    const front = (p, q) => {
      const l = (u) => lerp2D(p, q, u);
      const slab = (u0, u1, z0, z1, c) => fill(c, [up(l(u0), z0), up(l(u1), z0), up(l(u1), z1), up(l(u0), z1)]);
      SHOPS.forEach(([dark, light], k) => {
        const u0 = 0.03 + k * 0.19;
        slab(u0, u0 + 0.17, 0, 30, k == 2 ? "#22303c" : "#86a9c2");
        slab(u0 + 0.005, u0 + 0.165, 18, 28, "rgba(255, 255, 255, 0.3)");
        slab(u0, u0 + 0.17, 32, 44, dark);
        slab(u0 + 0.03, u0 + 0.14, 35, 41, light);
        for (const m of [0.055, 0.11]) slab(u0 + m, u0 + m + 0.004, 0, 30, "#e9eef2");
      });
    };
    const back = hall(block(0.02, 0.36, 0.98, 1), 78, ["#e3ddcf", "#cfc8b8"], "#c6ccd2");
    const roof = hall(block(0, 0, 1, 0.46), 56, ["#ece6d9", "#d6cfbf"], "#d3d8dc", front);
    const quad = (f, x, y, w, h) => [f(x, y), f(x + w, y), f(x + w, y + h), f(x, y + h)];
    // on the back hall: solar panels and the air conditioning
    for (let r = 0; r < 2; r++) {
      for (let k = 0; k < 7; k++) {
        fill("#24406b", quad(back, 0.07 + k * 0.075, 0.16 + r * 0.36, 0.068, 0.28));
        ctx.strokeStyle = "rgba(180, 205, 235, 0.45)";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
    for (const [x, y] of [[0.68, 0.2], [0.68, 0.58], [0.84, 0.2], [0.84, 0.58]]) {
      fill("rgba(40, 50, 60, 0.2)", quad(back, x + 0.008, y + 0.04, 0.1, 0.24));
      fill("#e6eaed", quad(back, x, y, 0.1, 0.24));
      const m = back(x + 0.05, y + 0.12);
      ctx.fillStyle = "#8d969f";
      ctx.beginPath();
      ctx.arc(m.x, m.y, 8, 0, 7);
      ctx.fill();
      ctx.strokeStyle = "#5f6871";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const t = performance.now() / 160 + x * 9;
      for (let b = 0; b < 3; b++) {
        ctx.moveTo(m.x - Math.cos(t + b * 1.05) * 7, m.y - Math.sin(t + b * 1.05) * 7);
        ctx.lineTo(m.x + Math.cos(t + b * 1.05) * 7, m.y + Math.sin(t + b * 1.05) * 7);
      }
      ctx.stroke();
    }
    // a glass roof along the middle of the front hall, and the name
    for (const x of [0.03, 0.8]) {
      for (let k = 0; k < 4; k++) {
        fill("#8fbcd6", quad(roof, x + k * 0.043, 0.2, 0.039, 0.6));
        fill("rgba(255, 255, 255, 0.25)", quad(roof, x + k * 0.043, 0.2, 0.039, 0.22));
      }
    }
    const c = roof(0.5, 0.52);
    const along = subtract(roof(1, 0.5), roof(0, 0.5));
    let turn = Math.atan2(along.y, along.x);
    if (Math.cos(turn) < 0) turn += Math.PI;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(turn);
    ctx.font = "800 38px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(40, 20, 20, 0.22)";
    ctx.fillText("SHOPPING", 2.5, 3.5);
    ctx.fillStyle = "#c0392b";
    ctx.fillText("SHOPPING", 0, 0);
    ctx.restore();
  }
}
