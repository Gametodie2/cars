/* Life in town: people who live in a house, drive to work, to the shops, out for the evening and
   home again; and what happens after a crash.

   The driving is still all the cars' own neural networks. What this file adds is where they go:
   - Errand: the sat nav for a car with somewhere to be (the trucks have Delivery, trucks.js). It
     finds the shortest way (Route, trucks.js) to a spot by the kerb, and tells the network a
     "waiting line" is coming there, so the car brakes and stops at the spot.
   - Places: every spot a car can stop at, with a door to walk to: the drive of a house, the
     underground garage of an office (P), the car park of the shopping centre.
   - Life: the residents and their day. Night: at home. Weekdays: to work in the morning rush,
     home in the evening rush, now and then shopping or out on the way. Weekends: shopping and
     going out. When a car stops at its spot, it parks, the driver gets out and walks in; later
     they come out again (with shopping bags) and drive on. That is a schedule with chance in it,
     not a network: a network has to learn from something, and there is nothing to learn here
     that a timetable does not say better.
   - Incidents: a crash stays where it happened, with its hazard lights on. The road is closed
     for the sat navs, the drivers stand by their cars, the police and (when somebody is hurt)
     the ambulance come with their sirens on, and a tow truck takes the wreck away. */

class Errand {
  static REACH = 34; // this close to the spot (px, along the road) and standing still: there

  constructor() {
    this.goal = null; // { p, q, along, there(car), name }
    this.trips = []; // what Navigator reads: the piece of road it stops on
    this.bay = 0; // past the middle of that piece, where the spot is
    this.missed = 0;
  }

  go(goal) {
    this.goal = goal;
    this.trips = [];
    this.missed = 0;
  }

  // the way to the spot, from the road a -> b (Navigator asks when it plans ahead)
  plan(map, a, b) {
    const { goal } = this;
    if (!goal || this.trips.length) return null;
    const found = Route.shortest(map, a, b, { p: goal.p, q: goal.q, exact: true });
    if (!found) {
      if (++this.missed > 3) this.goal = null; // nowhere to go: drive around then
      return null;
    }
    this.trips.push({ a: found.way.at(-2) ?? b, b: found.way.at(-1) });
    this.bay = goal.along - map.length(goal.p, goal.q) / 2;
    return found.way;
  }

  replan() {
    this.trips = [];
  }

  // every step: is it there?
  update(car, away) {
    const { goal } = this;
    if (!goal || !this.trips.length || away == null) return;
    if (away < Errand.REACH && away > -40 && Math.abs(car.speed) < 0.12) {
      this.goal = null;
      this.trips = [];
      goal.there(car);
    } else if (away < -60) {
      // past it (it could not stop in time): round the block and try again
      this.trips = [];
      car.nav.reroute();
    }
  }
}

/* Somebody who just got out of a car, or is about to get in: walks straight to the door (or the
   car), no zebra crossings needed: it is a few steps over the drive or the car park. */
class Walker extends Person {
  constructor(footpaths, brain, who, look, from, to, doing, done) {
    super(footpaths, brain, who);
    if (look) Object.assign(this, look);
    Object.assign(this, { x: from.x, y: from.y, to, doingNow: doing, done, walker: true, state: "path", inside: 0 });
    this.heading = Math.atan2(to.y - from.y, to.x - from.x);
    this.pace = Math.max(this.pace, 0.09);
  }

  get doing() {
    return this.doingNow;
  }

  update() {
    const d = distance(this, this.to);
    this.walking = d > 3;
    if (!this.walking) {
      if (!this.finished) {
        this.finished = true;
        this.done(this);
      }
      return;
    }
    const want = Math.atan2(this.to.y - this.y, this.to.x - this.x);
    const turn = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
    this.heading += Math.max(-0.2, Math.min(0.2, turn));
    const step = Math.min(d, this.pace);
    this.x += Math.cos(this.heading) * step;
    this.y += Math.sin(this.heading) * step;
    this.step += 0.05 + this.pace * 0.55;
  }
}

class Life {
  static DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  static SHOPS = ["the supermarket", "the bakery", "the pharmacy", "the bookshop", "the hardware store", "the butcher's"];
  static OUT = ["the gym", "the cinema", "the café", "a restaurant", "the swimming pool", "a friend's house"];

  constructor(world, map, town, daylight, { carInfos, colors }) {
    Object.assign(this, { world, map, town, daylight, carInfos, colors });
    this.day = 0;
    this.lastHour = daylight.hour;
    this.places = this.#findPlaces();
    this.residents = [];
    this.walkers = []; // the people between a car and a door
    this.incidents = [];
    this.swaps = []; // [before, after]: who to follow now (a driver that got out, a car that left)
    this.most = 12; // residents on the road at once at most (settings: setMost)
    if (this.places.homes.length && this.places.work.length) this.#moveIn();
  }

  get weekend() {
    return this.day % 7 >= 5;
  }

  get dayName() {
    return Life.DAYS[this.day % 7];
  }

  // the time as one number: hours since the town began
  get now() {
    return this.day * 24 + this.daylight.hour;
  }

  setMost(n) {
    this.most = n;
  }

  /* ---- where you can stop ---- */

  // the piece of road beside p, with p on its right (where you stop), and how far along it
  #kerb(p, reach = 220) {
    const { map } = this;
    let best = null;
    for (const [x, y] of map.edges) {
      for (const [a, b] of [[x, y], [y, x]]) {
        const key = RoadMap.key(a, b);
        if (!map.drives(a, b) || map.oneWay.has(a + ">" + b) || map.motorway.has(key) || map.ramps.has(key) || map.bridges.has(key) || map.yards.has(key) || map.wide.has(key)) continue;
        const len = map.length(a, b);
        if (len < 160) continue;
        const h = map.heading(a, b);
        const rel = subtract(p, map.points[a]);
        const side = dot(rel, new Point(-h.y, h.x));
        if (side < 20 || side > reach) continue;
        const along = Math.max(70, Math.min(len - 70, dot(rel, h)));
        const spot = map.lane(a, b, along);
        if (distance(spot, p) > reach + 40) continue;
        // not on a zebra crossing, in a tunnel or right at a junction
        if (this.world.markings.some((m) => m instanceof Crossing && distance(m.center, spot) < 70)) continue;
        if ((this.world.tunnels || []).some((t) => t.covers(spot, 40))) continue;
        const score = distance(spot, p) + (along < 110 || along > len - 110 ? 80 : 0);
        if (!best || score < best.score) best = { p: a, q: b, along, spot, score };
      }
    }
    return best;
  }

  #findPlaces() {
    const { world } = this;
    const homes = [];
    for (const b of world.buildings) {
      if (!b.drive || !b.drive.fits) continue;
      const kerb = this.#kerb(b.drive.spot, 160);
      if (!kerb) continue;
      const mid = average(b.base.points[0], b.base.points[2]);
      homes.push({ kind: "home", name: "home", b, kerb, drive: b.drive, door: lerp2D(b.drive.spot, mid, 0.45) });
    }
    // offices downtown: an underground garage under some of them
    const work = [];
    const towers = world.buildings.filter((b) => b.tower).sort(() => Math.random() - 0.5);
    for (const b of towers) {
      if (work.length >= 14) break;
      const mid = average(b.base.points[0], b.base.points[2]);
      const kerb = this.#kerb(mid, 260);
      if (!kerb || work.some((w) => distance(w.kerb.spot, kerb.spot) < 160)) continue;
      // the door: the side of the tower nearest the street
      const door = b.base.points.map((q, i) => average(q, b.base.points[(i + 1) % 4])).sort((x, y) => distance(x, kerb.spot) - distance(y, kerb.spot))[0];
      work.push({ kind: "work", name: "work", b, kerb, door, garage: true });
    }
    // the shopping centre: a car park with bays, at one of the depots (cityGen.js marks it)
    const malls = [];
    for (const d of world.depots || []) {
      if (!d.mall) continue;
      const P = this.map.points[d.p];
      const Q = this.map.points[d.q];
      const len = distance(P, Q);
      const along = normalize(subtract(Q, P));
      const out = d.out;
      const at = (u, v) => add(add(d.door, scale(along, u)), scale(out, v));
      // bays in front, between the street and the yard road, nose to the shop
      const bays = [];
      for (let u = -120; u <= 120; u += 40) bays.push({ ...at(u, -205), angle: Math.atan2(-out.x, -out.y), car: null });
      // and along both ends of the shop
      for (const s of [-1, 1]) for (let v = -20; v <= 130; v += 38) bays.push({ ...at(s * 197, v), angle: Math.atan2(-along.x, -along.y) + (s > 0 ? Math.PI : 0), car: null });
      malls.push({ kind: "shop", name: "the shopping centre", depot: d, kerb: { p: d.p, q: d.q, along: len / 2 + 20, spot: lerp2D(P, Q, 0.55) }, door: d.door, bays });
    }
    return { homes, work, malls };
  }

  /* ---- who lives here ---- */

  #moveIn() {
    const { homes } = this.places;
    const count = Math.min(70, homes.length);
    const order = [...homes].sort(() => Math.random() - 0.5).slice(0, count);
    const hour = this.daylight.hour;
    for (const home of order) {
      const who = Citizens.make(Math.random() < 0.8 ? "adult" : "senior");
      const style = Math.random() < 0.25 ? "calm" : Math.random() < 0.7 ? "normal" : "sporty";
      const model = Vehicles.pick(style);
      const fixed = Vehicles.MODELS[model].color;
      const r = {
        who, style, model,
        color: fixed || this.colors[Math.floor(Math.random() * this.colors.length)],
        home,
        work: who.group == "adult" && who.job != "Retired" ? this.places.work[Math.floor(Math.random() * this.places.work.length)] : null,
        start: 6.3 + Math.random() * 2.6, // when they leave for work
        hours: 7.5 + Math.random() * 2,
        look: null, // what they look like, the first time they walk
        at: home, // the place they are at, or null on the road
        car: null,
        until: 0,
      };
      // where they are now: at work in the afternoon, at home otherwise, some out shopping
      if (r.work && !this.weekend && hour > r.start + 0.5 && hour < r.start + r.hours) r.at = r.work;
      else if (hour > 9 && hour < 20 && Math.random() < 0.15) r.at = this.#shop();
      r.until = this.#leaveAt(r);
      if (r.at == home) home.drive.car = { model: r.model, color: r.color };
      else home.drive.car = null;
      if (r.at && r.at.bays) this.#takeBay(r, r.at);
      home.resident = r;
      this.residents.push(r);
    }
    // and drives nobody lives at: no car on them
    for (const h of homes) if (!h.resident) h.drive.car = null;
  }

  #shop() {
    const { malls, work } = this.places;
    if (malls.length && Math.random() < 0.6) return malls[0];
    const w = work[Math.floor(Math.random() * work.length)];
    return { ...w, kind: "shop", name: Life.SHOPS[Math.floor(Math.random() * Life.SHOPS.length)] };
  }

  #outing() {
    const w = this.places.work[Math.floor(Math.random() * this.places.work.length)];
    return { ...w, kind: "out", name: Life.OUT[Math.floor(Math.random() * Life.OUT.length)] };
  }

  // when somebody leaves the place they are at (in hours since the town began)
  #leaveAt(r) {
    const { now } = this;
    const hour = this.daylight.hour;
    const today = now - hour;
    const at = r.at;
    if (at.kind == "work") return today + r.start + r.hours + (Math.random() - 0.5) * 0.6;
    if (at.kind == "shop") return now + 0.4 + Math.random() * 0.8;
    if (at.kind == "out") return now + 1 + Math.random() * 2;
    // at home: to work in the morning, or out later
    const weekend = this.weekend;
    if (r.work && !weekend && hour < r.start) return today + r.start;
    if (hour >= 22 || hour < 7) {
      // asleep: tomorrow morning (or later on a day off)
      const morning = hour >= 22 ? today + 24 : today;
      const tomorrowWeekend = hour >= 22 ? (this.day + 1) % 7 >= 5 : weekend;
      return morning + (r.work && !tomorrowWeekend ? r.start : 8.5 + Math.random() * 4);
    }
    return now + 1 + Math.random() * (weekend ? 3 : 5);
  }

  // where to go next, from where they are
  #next(r) {
    const hour = this.daylight.hour;
    const at = r.at;
    if (at.kind == "home") {
      if (r.work && !this.weekend && hour < r.start + 1.5 && hour >= r.start - 0.5) return r.work;
      if (hour > 18.5 || this.weekend) return Math.random() < 0.55 ? this.#outing() : this.#shop();
      return Math.random() < 0.7 ? this.#shop() : this.#outing();
    }
    if (at.kind == "work" && hour < 20) {
      const r2 = Math.random();
      if (r2 < 0.3) return this.#shop();
      if (r2 < 0.42) return this.#outing();
    }
    if (at.kind == "shop" && Math.random() < 0.15 && hour < 19) return this.#outing();
    return r.home;
  }

  #takeBay(r, place) {
    const bay = place.bays.find((b) => !b.car);
    if (!bay) return null;
    bay.car = { model: r.model, color: r.color, r };
    r.bay = bay;
    return bay;
  }

  /* ---- every step ---- */

  update() {
    const hour = this.daylight.hour;
    if (hour < this.lastHour - 12) this.day++;
    this.lastHour = hour;
    const { now } = this;
    const driving = this.residents.filter((r) => r.car).length;
    // time to go: walk out to the car (a few at a time, so it does not happen all in one step)
    let leaving = 0;
    for (const r of this.residents) {
      if (!r.at || r.walking || r.car || now < r.until || leaving > 2) continue;
      if (driving + leaving >= this.most) {
        r.until = now + 0.1 + Math.random() * 0.3; // the roads are full: a little later
        continue;
      }
      leaving++;
      this.#walkOut(r);
    }
    for (const w of [...this.walkers]) w.update();
    // cars that got lost or stuck for good: their driver gets home some other way
    for (const r of this.residents) {
      if (!r.car) continue;
      if (!this.town.cars.includes(r.car)) {
        if (r.car.handled) continue; // a crash: incidents take care of it
        r.car = null;
        r.at = r.home;
        r.until = now + 1 + Math.random() * 3;
        r.home.drive.car = { model: r.model, color: r.color };
      }
    }
    this.#incidents();
  }

  #walkOut(r) {
    const place = r.at;
    const from = place.door;
    const to = place.kind == "home" ? place.drive.spot : r.bay ? r.bay : place.kerb.spot;
    const bags = place.kind == "shop";
    const doing = place.kind == "home" ? "Walking to the car" : bags ? "Back to the car with the shopping" : "Walking back to the car";
    r.walking = this.#walker(r, from, to, doing, (w) => {
      this.#drop(w);
      r.walking = null;
      this.#drive(r, w);
    });
    if (bags) r.walking.extra = "bags";
  }

  #walker(r, from, to, doing, done) {
    const w = new Walker(this.town.footpaths, walkerBrain, r.who, r.look, from, to, doing, done);
    if (!r.look) r.look = { color: w.color, hair: w.hair, skin: w.skin, trousers: w.trousers, style: w.style, extra: w.extra == "bags" ? null : w.extra };
    w.resident = r;
    this.walkers.push(w);
    this.town.people.push(w);
    return w;
  }

  #drop(w) {
    this.walkers = this.walkers.filter((x) => x != w);
    this.town.people = this.town.people.filter((x) => x != w);
  }

  // in the car and off: a new car on the road by the place, with the way to the next one
  #drive(r, w) {
    const from = r.at;
    const to = this.#next(r);
    const errand = new Errand();
    const car = this.town.add(r.color, this.carInfos[Math.floor(Math.random() * this.carInfos.length)], false, null, null, {
      first: [from.kerb.p, from.kerb.q],
      along: from.kerb.along,
      errand,
    });
    if (!car) {
      // no room on the road just now: wait by the car a moment
      r.until = this.now + 0.05;
      r.walking = this.#walker(r, w, w, "Waiting to pull out", (x) => {
        this.#drop(x);
        r.walking = null;
      });
      r.walking.finished = true; // (stands there until the next try)
      setTimeout(() => {
        if (r.walking && r.walking.doingNow == "Waiting to pull out") {
          this.#drop(r.walking);
          r.walking = null;
        }
      }, 0);
      return;
    }
    // that car is theirs
    Object.assign(car, { model: r.model, color: r.color, style: r.style, driver: r.who, resident: r });
    car.maxSpeed *= Town.STYLES[r.style].speed;
    car.acceleration *= Town.STYLES[r.style].gas;
    if (from.kind == "home") from.drive.car = null;
    if (r.bay) {
      r.bay.car = null;
      r.bay = null;
    }
    r.at = null;
    r.car = car;
    this.#goTo(r, to);
    this.swaps.push([w, car]);
  }

  #goTo(r, place) {
    const { car } = r;
    car.purpose = place.kind == "home" ? "Driving home" : place.kind == "work" ? "Driving to work" : `On the way to ${place.name}`;
    car.nav.delivery.go({ p: place.kerb.p, q: place.kerb.q, along: place.kerb.along, name: place.name, there: () => this.#arrive(r, place) });
    car.nav.reroute();
  }

  // stopped at the spot: park (into the drive, the garage or a bay), get out, walk in
  #arrive(r, place) {
    const { car } = r;
    let to = place.door;
    let from = { x: car.x, y: car.y };
    if (place.kind == "home") {
      place.drive.car = { model: r.model, color: r.color };
      from = place.drive.spot;
    } else if (place.bays) {
      const bay = this.#takeBay(r, place);
      if (bay) from = bay;
    }
    this.town.remove(car);
    r.car = null;
    r.at = place;
    const doing = place.kind == "home" ? "Home: walking to the front door" : place.kind == "work" ? "Arrived at work" : `Walking into ${place.name}`;
    r.walking = this.#walker(r, from, to, doing, (w) => {
      this.#drop(w);
      r.walking = null;
      r.until = this.#leaveAt(r);
      r.inside = place.name;
      this.swaps.push([w, null]);
    });
    this.swaps.push([car, r.walking]);
  }

  // what the people at places are doing, for the numbers
  counts() {
    const c = { home: 0, work: 0, shop: 0, out: 0, road: 0 };
    for (const r of this.residents) {
      if (r.car) c.road++;
      else if (r.at) c[r.at.kind]++;
    }
    return c;
  }

  /* ---- crashes ---- */

  #incidents() {
    const { town } = this;
    // a new crash: a real one (not somebody who only drove through red: the rule breaker is sent
    // off, as before)
    for (const car of town.cars) {
      if (!car.damaged || car.handled || car.ran || car.player) continue;
      car.handled = true;
      const near = this.incidents.find((i) => distance(i.at, car) < 160 && !i.done);
      if (near) {
        near.cars.push(car);
        continue;
      }
      const piece = [car.nav.route[car.nav.at], car.nav.route[car.nav.at + 1]];
      const incident = { at: { x: car.x, y: car.y }, cars: [car], piece, time: 0, helpers: [], people: [], hurt: car.hitPerson || Math.random() < 0.4 };
      this.incidents.push(incident);
      // nobody plans a way past it
      this.#block(piece, true);
    }
    for (const i of this.incidents) {
      i.time++;
      // the drivers get out and stand beside their cars
      if (i.time == 50) {
        for (const car of i.cars) {
          const side = new Point(Math.cos(car.angle), -Math.sin(car.angle));
          const spot = add(car, scale(side, 38));
          const who = car.driver || ProfileCard.driverOf(car);
          const w = this.#walker({ who, look: null }, car, spot, "Waiting by the crashed car", () => {});
          w.resident = null;
          i.people.push(w);
        }
      }
      // help is on the way
      if (i.time == 120) {
        this.#send(i, "police");
        if (i.hurt) this.#send(i, "ambulance");
        this.#tow(i);
      }
      // the tow truck is there: a moment to load, then the road is free again
      const tow = i.helpers.find((h) => h.towTruck);
      if (tow && tow.arrived && !i.cleared && ++tow.loading > 240) this.#clear(i);
      if (!i.cleared && i.time > 60 * 75) this.#clear(i); // it could not get there: tidy up anyway
      if (i.cleared && ++i.after > 60 * 6) this.#end(i);
    }
    this.incidents = this.incidents.filter((i) => !i.done);
  }

  #block(piece, on) {
    const [a, b] = piece;
    const key = RoadMap.key(a, b);
    const { map } = this;
    map.blocked ||= new Set();
    if (!on) return map.blocked.delete(key);
    map.blocked.add(key);
    // who was going to come this way takes another road (who is on it already, waits)
    for (const car of this.town.cars) {
      const { nav } = car;
      const { route } = nav;
      for (let i = nav.at + 2; i < route.length - 1; i++) {
        if (RoadMap.key(route[i], route[i + 1]) != key) continue;
        route.length = i + 1;
        nav.todo = [];
        if (nav.delivery && nav.delivery.replan) nav.delivery.replan();
        break;
      }
    }
  }

  // where a helper stops: behind the crash, on the same road and lane
  #behind(i, back = 90) {
    const [a, b] = i.piece;
    const { map } = this;
    const len = map.length(a, b);
    const at = dot(subtract(i.at, map.points[a]), map.heading(a, b));
    if (at - back > 40) return { p: a, q: b, along: at - back };
    // too near the start of the piece: on the one before it
    const before = (map.next.get(a) || []).filter((c) => c != b && map.drives(c, a)).map((c) => ({ c, d: dot(map.heading(c, a), map.heading(a, b)) })).sort((x, y) => y.d - x.d)[0];
    if (!before) return { p: a, q: b, along: Math.max(20, at - back) };
    const l2 = map.length(before.c, a);
    return { p: before.c, q: a, along: Math.max(30, l2 - (back - at)) };
  }

  #send(i, kind) {
    const car = this.town.cars
      .filter((c) => c.emergency && c.emergency.kind == kind && !c.damaged && !c.emergency.call)
      .sort((x, y) => distance(x, i.at) - distance(y, i.at))[0];
    if (!car) return;
    const spot = this.#behind(i, kind == "police" ? 150 : 210);
    car.emergency.call = i;
    car.emergency.siren = true;
    car.emergency.timer = 1e9;
    car.purpose = "On the way to a crash";
    i.helpers.push(car);
    car.nav.delivery.go({
      ...spot,
      name: "the crash",
      there: () => {
        car.emergency.siren = false;
        car.emergency.scene = true; // lights on, no sound
        car.purpose = kind == "police" ? "At the crash: keeping the road safe" : "At the crash: helping the injured";
        car.arrived = true;
      },
    });
    car.nav.reroute();
  }

  #tow(i) {
    const errand = new Errand();
    const truck = this.town.add("#f39c12", this.carInfos[0], false, null, null, null);
    if (!truck) return;
    // (an ordinary new car, made a tow truck: it needs an errand of its own)
    truck.nav.delivery = errand;
    Object.assign(truck, { model: "tow", color: "#f39c12", towTruck: true, loading: 0, purpose: "On the way to a crash", driver: Citizens.make("adult") });
    truck.driver.job = "Tow truck driver";
    const spot = this.#behind(i, 70);
    errand.go({ ...spot, name: "the crash", there: () => (truck.arrived = true) });
    truck.nav.reroute();
    i.helpers.push(truck);
  }

  // the wreck goes onto the tow truck, the road opens again
  #clear(i) {
    i.cleared = true;
    i.after = 0;
    const tow = i.helpers.find((h) => h.towTruck);
    for (const car of i.cars) {
      if (car == world.bestCar && tow) this.swaps.push([car, tow]);
      this.town.remove(car);
      if (car.resident) {
        // they get home with the tow truck: their car is at the garage for a day
        const r = car.resident;
        r.car = null;
        r.at = r.home;
        r.until = this.now + 6 + Math.random() * 10;
      }
    }
    if (tow) {
      tow.load = i.cars[0] ? { model: i.cars[0].model || "saloon", color: i.cars[0].color } : null;
      tow.purpose = "Taking the wreck to the garage";
    }
    for (const w of i.people) this.#drop(w);
    this.#block(i.piece, false);
  }

  // everybody leaves: the police and the ambulance back on their rounds, the tow truck away
  #end(i) {
    i.done = true;
    for (const h of i.helpers) {
      if (h.emergency) {
        h.emergency.call = null;
        h.emergency.scene = false;
        h.emergency.timer = 60 * 20;
        h.purpose = null;
        h.arrived = false;
      }
      if (h.towTruck) {
        // off to the garage, and gone after a while
        h.goneIn = 60 * 40;
      }
    }
  }

  // tow trucks that are done drive off and leave the town after a while
  tidy() {
    for (const car of [...this.town.cars]) {
      if (car.towTruck && car.goneIn && --car.goneIn <= 0) {
        if (car == world.bestCar) continue;
        this.town.remove(car);
      }
    }
  }
}

/* The places drawn: a P at the garages under the offices, and the shopping centre with its car
   park and the cars in the bays */
class LifeRenderer {
  constructor(life, raised) {
    this.life = life;
    this.raised = raised;
  }

  drawGround(ctx, near) {
    if (!this.life) return;
    for (const m of this.life.places.malls) {
      if (!near(m.door, 700)) continue;
      // the lines of the bays
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 2;
      for (const b of m.bays) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(-b.angle);
        ctx.strokeRect(-18, -30, 36, 60);
        ctx.restore();
      }
      for (const b of m.bays) if (b.car) LifeRenderer.#car(ctx, b, b.car);
    }
    // the garages: a blue P by the kerb
    for (const w of this.life.places.work) {
      if (!near(w.kerb.spot, 80)) continue;
      const { map } = this.life;
      const h = map.heading(w.kerb.p, w.kerb.q);
      const p = add(w.kerb.spot, scale(new Point(-h.y, h.x), 52));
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

  static #car(ctx, at, { model, color }) {
    const pic = Vehicles.picture(model, color);
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(-at.angle);
    ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
    ctx.beginPath();
    ctx.roundRect(-pic.wid / 2 + 3, -pic.len / 2 + 4, pic.wid, pic.len, 6);
    ctx.fill();
    ctx.drawImage(pic.canvas, -pic.w / 2, -pic.h / 2, pic.w, pic.h);
    ctx.restore();
  }

  // the shopping centre itself, over the depot's warehouse: a shop with a sign
  drawMalls(ctx, near, eye) {
    if (!this.life) return;
    for (const m of this.life.places.malls) {
      const d = m.depot;
      if (!near(d.door, 700)) continue;
      const up = (p, k = 70) => this.raised(p, eye, k);
      const middle = average(d.base[0], d.base[2]);
      const sides = d.base.map((p, i) => ({ p, q: d.base[(i + 1) % 4], i })).filter(({ p, q }) => dot(subtract(average(p, q), middle), subtract(eye, average(p, q))) > 0);
      for (const { p, q, i } of sides) {
        ctx.fillStyle = i % 2 ? "#d9d2c3" : "#e8e1d2";
        ctx.beginPath();
        for (const r of [p, q, up(q), up(p)]) ctx.lineTo(r.x, r.y);
        ctx.fill();
        if (i) continue;
        // glass front and a red awning
        ctx.fillStyle = "#6f8fa8";
        const [a, b] = [lerp2D(p, q, 0.2), lerp2D(p, q, 0.8)];
        ctx.beginPath();
        for (const r of [a, b, up(b, 36), up(a, 36)]) ctx.lineTo(r.x, r.y);
        ctx.fill();
        ctx.fillStyle = "#c0392b";
        ctx.beginPath();
        for (const r of [up(a, 36), up(b, 36), up(b, 46), up(a, 46)]) ctx.lineTo(r.x, r.y);
        ctx.fill();
      }
      const roof = d.base.map((p) => up(p));
      ctx.fillStyle = "#cfd5da";
      ctx.strokeStyle = "#9aa3ab";
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (const r of roof) ctx.lineTo(r.x, r.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // the name on the roof
      const c = average(roof[0], roof[2]);
      const along = normalize(subtract(d.base[1], d.base[0]));
      ctx.save();
      ctx.translate(c.x, c.y);
      let turn = Math.atan2(along.y, along.x);
      if (Math.cos(turn) < 0) turn += Math.PI;
      ctx.rotate(turn);
      ctx.fillStyle = "#c0392b";
      ctx.font = "bold 34px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("SHOPPING", 0, 0);
      ctx.restore();
    }
  }
}
