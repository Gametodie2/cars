/* Who goes first. A junction lets cars from one road through at a time: whoever is ready first, plus
   the cars right behind it. A car at a red light isn't ready, nor is one that still has to stop at a
   stop sign, so the through road goes before the side road. A car only gets told "others have the
   junction" and how far off its waiting line is; braking for that is up to its network. */
class Junctions {
  static ASK = 270; // from this far (px, along the road) a car asks for the junction
  static LINE = 115; // where to wait, this far before the middle
  static GAP = 190;
  static MERGE = { ASK: 560, LINE: 300 }; // on the motorway: all of that earlier
  static CLEAR = 85; // and it lets go this far past the middle

  constructor(map) {
    this.map = map;
    this.busy = new Map(); // junction -> { from: the road they come from, cars: who may cross }
  }

  // call for every car, once per frame
  update(car, nav, cars = []) {
    const pos = nav.ahead(car); // the junctions on its route: [{ j, from, away }], away < 0 once past it
    for (const [j, { cars }] of this.busy) {
      if (!cars.has(car)) continue;
      const here = pos.find((p) => p.j == j);
      // past it, or stopped in front of it for a light or a sign after all
      const stopped = here && here.away > 60 && Math.abs(car.speed) < 0.2 && !this.#ready(car, here.away);
      // (and never for one it is far away from, or one it stands still in for a long time)
      const lost = distance(car, this.map.points[j]) > 420 || car.still > 300;
      if (lost || !here || here.away < -Junctions.CLEAR - (this.map.big(j) ? 50 : 0) - (car.trailer ? 75 : 0) || stopped || car.damaged) this.#release(j, car);
    }
    car.wait = null;
    const next = (car.next = pos.find((p) => p.away > -25));
    if (!next || car.damaged) return;
    const merge = this.map.merges.has(next.j);
    const big = this.map.big(next.j) ? 50 : 0;
    const ASK = (merge ? Junctions.MERGE : Junctions).ASK + big;
    const LINE = (merge ? Junctions.MERGE : Junctions).LINE + big;
    if (next.away > ASK || (nav.pass && nav.pass.on)) return;
    // joining the motorway: the cars on it go first
    const joins = merge && !this.map.motorway.has(RoadMap.key(next.from, next.j));
    // and onto a roundabout: the cars going round go first
    const ring = this.map.entries.has(next.j) && !this.map.oneWay.has(next.from + ">" + next.j);
    const p = this.map.points[next.j];
    const clear =
      (!joins || !cars.some((c) => c != car && c.nav.ahead(c).some((o) => o.j == next.j && o.from != next.from && o.away < 620 && o.away > -110) && distance(c, p) < 700)) &&
      (!ring || !cars.some((c) => c != car && Math.abs(c.speed) > 0.2 && distance(c, p) < 420 && c.nav.ahead(c).some((o) => o.j == next.j && o.from != next.from && o.away < 240 && o.away > -40)));
    const now = this.busy.get(next.j);
    if (now && now.cars.has(car)) return;
    // with the siren on: it goes, as soon as nobody is crossing right in front of it
    if (car.emergency && car.emergency.siren) {
      const crossing = cars.some((c) => c != car && distance(c, p) < 130 && Math.abs(c.speed) > 0.3 && Math.cos(c.angle - car.angle) < 0.7);
      if (!crossing) {
        if (now) now.cars.add(car);
        else this.busy.set(next.j, { from: next.from, cars: new Set([car]) });
        return;
      }
    }
    // behind another car: only with enough room not to have to stop halfway
    // whoever has it stands waiting for the next junction: no use waiting for each other
    const jam = now && car.still > 150 && [...now.cars].every((c) => c.wait != null && Math.abs(c.speed) < 0.05);
    const follow = now && now.from == next.from && [...now.cars].every((c) => distance(c, car) > Junctions.GAP || (car.wide && c.wide && c.nav.lane != nav.lane)); // (or next to it, in the other lane)
    if ((!now || follow || jam) && clear && this.#ready(car, next.away)) {
      if (now) now.cars.add(car);
      else this.busy.set(next.j, { from: next.from, cars: new Set([car]) });
    } else {
      // wait before the junction, and never on top of a light or a stop line
      const line = car.eyes.nearest("light") || car.eyes.nearest("stop");
      const wait = Math.min(next.away - LINE, line && line.away < next.away ? line.away - 30 : Infinity);
      const room = (car.speed * car.speed) / (2 * car.friction);
      if (wait > room - 8 || (wait > -20 && car.speed < 0.3)) car.wait = wait;
      // too late to stop in time: then don't stop halfway, but clear the junction
      else if (now) now.cars.add(car);
      else this.busy.set(next.j, { from: next.from, cars: new Set([car]) });
    }
  }

  #release(j, car) {
    const { cars } = this.busy.get(j);
    cars.delete(car);
    if (!cars.size) this.busy.delete(j);
  }

  #ready(car, away) {
    const { eyes } = car;
    // not the first in line
    if (eyes.carHit && eyes.carHit.away < away - 40) return false;
    const light = eyes.nearest("light");
    if (light && light.color == "red" && light.away < 250) return false;
    if (light && light.color == "yellow" && light.away < 250 && (light.away > 66 || car.speed < 0.5)) return false;
    const stop = eyes.nearest("stop");
    return !(stop && !eyes.stopped && stop.away < 250);
  }

  forget(car) {
    for (const [j, { cars }] of this.busy) if (cars.has(car)) this.#release(j, car);
  }
}

/* The traffic lights: one road at a time is green, and only roads with somebody waiting. Green lasts longer while more cars come. */
class SmartLights {
  static GREEN = [210, 420]; // frames: at least, at most
  static YELLOW = 120;
  static RED = 70; // everybody waits a moment, so the junction is empty

  constructor(markings) {
    const places = new Map();
    for (const m of markings) {
      if (!(m instanceof Light) || m.j === undefined) continue;
      if (!places.has(m.junction)) places.set(m.junction, { j: m.j, arms: new Map(), now: 0, phase: "green", frames: 0 });
      const { arms } = places.get(m.junction);
      arms.set(m.arm, [...(arms.get(m.arm) || []), m]);
    }
    this.places = [...places.values()];
  }

  update(cars) {
    for (const p of this.places) {
      const arms = [...p.arms.keys()];
      const waiting = (arm) => cars.some(({ next }) => next && next.j == p.j && next.from == arm && next.away > -60 && next.away < 480);
      p.frames++;
      if (p.phase == "green") {
        const others = arms.some((a, i) => i != p.now && waiting(a));
        const [least, most] = SmartLights.GREEN;
        if (others && p.frames > least && (p.frames > most || !waiting(arms[p.now]))) [p.phase, p.frames] = ["yellow", 0];
      } else if (p.phase == "yellow") {
        if (p.frames > SmartLights.YELLOW) [p.phase, p.frames] = ["red", 0];
      } else if (p.frames > SmartLights.RED) {
        for (let k = 1; k <= arms.length; k++) {
          const i = (p.now + k) % arms.length;
          if (k < arms.length && !waiting(arms[i])) continue;
          p.now = i;
          break;
        }
        [p.phase, p.frames] = ["green", 0];
      }
      arms.forEach((a, i) => p.arms.get(a).forEach((light) => (light.state = i == p.now ? p.phase : "red")));
    }
  }
}

/* All the cars in town, each with a brain, a route and eyes of its own. */
class Town {
  static PEOPLE = 120;

  constructor(world, map, signs, carInfos) {
    Object.assign(this, { world, map, signs, carInfos });
    this.depots = world.depots || [];
    this.junctions = new Junctions(map);
    this.railway = world.railway ? new Railway(world) : null;
    this.lines = world.busLines || [];
    this.stops = [...new Set(this.lines.flatMap((l) => l.stops))];
    this.lights = new SmartLights(world.markings);
    this.cars = [];
    this.crashes = []; // when (step) each crash happened
    const footpaths = new Footpaths(world);
    // what people had better walk around
    footpaths.posts = [
      ...TownRenderer.lampsOf(world).map(({ x, y }) => ({ x, y, r: 4 })),
      ...world.markings.filter((m) => m instanceof SpeedLimit).map(({ center: { x, y } }) => ({ x, y, r: 9 })),
    ];
    this.footpaths = footpaths;
    this.people = [];
    this.setPeople(Town.PEOPLE);
  }

  /* about `count` grown-ups, some of them with a child or two by the hand */
  setPeople(count) {
    const { footpaths } = this;
    if (!footpaths.doors.length) return;
    const adults = () => this.people.filter((p) => !p.leader);
    while (adults().length > count) {
      const p = adults().at(-1);
      this.people = this.people.filter((q) => q != p && q.leader != p);
    }
    while (adults().length < count) {
      const parent = new Person(footpaths, walkerBrain);
      parent.plan();
      this.people.push(parent);
      const { who } = parent;
      if (who.group != "adult" || who.age < 24 || who.age > 52 || who.jogger || Math.random() > 0.3) continue;
      const kids = Math.random() < 0.6 ? 1 : 2;
      for (let k = 0; k < kids; k++) {
        const child = new Person(footpaths, walkerBrain, Citizens.make("child", who.last), parent);
        child.side = k ? -1 : 1;
        Object.assign(child, { x: parent.x, y: parent.y, heading: parent.heading });
        this.people.push(child);
      }
    }
  }

  // the people near p: they are sorted into squares of 50 px once per step
  #crowdAround(p) {
    const S = 50;
    const x = Math.floor(p.x / S);
    const y = Math.floor(p.y / S);
    const out = [];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = this.crowd.get((x + i) * 65536 + (y + j));
        if (list) for (const o of list) if (o != p) out.push(o);
      }
    }
    return out;
  }

  // a new car somewhere with nobody near
  static EMERGENCY = {
    ambulance: { color: "#f2d21b", name: "Ambulance" },
    police: { color: "#f5f5f5", name: "Police car" },
    fire: { color: "#c0392b", name: "Fire engine" },
  };
  // (gas: never below 1, or a car could not get past its own friction)
  static STYLES = { calm: { speed: 0.9, gas: 1 }, normal: { speed: 1, gas: 1 }, sporty: { speed: 1, gas: 1.15 } }; // (faster than the limit: the brains brake too late for red)

  /* `emergency`: ambulance, police or fire: with the siren on it may go through red, and the
     others make way for it */
  /* `at`: { first: [a, b], along, errand }: start right there (somebody leaving home...), or not
     at all when that is not free */
  add(color, info, truck = false, line = null, emergency = null, at = null) {
    if (emergency) color = Town.EMERGENCY[emergency].color;
    for (let i = 0; i < (at ? 1 : 80); i++) {
      const others = this.cars.map((c) => c.nav.delivery).filter(Boolean);
      const job = at && at.errand ? at.errand : line ? new BusRide(line) : truck ? new Delivery(this.depots, others) : emergency ? new Errand() : null;
      const nav = new Navigator(this.map, this.world.roadWidth, at ? at.first : null, job, at ? at.along : null);
      const { start } = nav;
      if (this.cars.some((c) => distance(c, start) < (at ? 110 : 320))) continue;
      const car = new Car(start.x, start.y, 30, 50, "AI", start.angle, 3, line ? line.color : color);
      car.load({ ...info, brain: JSON.parse(JSON.stringify(info.brain)) });
      if (!truck && !line) {
        // a car has no business at a depot: without that sense
        const { inputs, weights } = car.brain.levels[0];
        while (inputs.length > 20) inputs.pop(), weights.pop();
      }
      Object.assign(car, { nav, info, color: line ? line.color : color, truck, bus: line, still: 0, downtime: 0, level: 0, gone: 0 });
      car.model = emergency || null;
      if (emergency) {
        car.emergency = { kind: emergency, siren: Math.random() < 0.5, timer: 60 * (10 + Math.random() * 30) };
        car.maxSpeed *= 1.1;
        car.acceleration *= 1.15;
      } else if (!truck && !line) {
        // not everybody drives the same
        const r = Math.random();
        car.style = r < 0.25 ? "calm" : r < 0.78 ? "normal" : "sporty";
        car.maxSpeed *= Town.STYLES[car.style].speed;
        car.acceleration *= Town.STYLES[car.style].gas;
        car.model = Vehicles.pick(car.style);
        const fixed = Vehicles.MODELS[car.model].color; // a taxi is black
        if (fixed) car.color = fixed;
      }
      if (truck || line) car.trailer = new Trailer(car); // a bus bends in the middle
      this.cars.push(car);
      return car;
    }
    return null;
  }

  // on the motorway: pass slower traffic, in the left lane
  #overtake(car) {
    const { nav } = car;
    const left = nav.motorwayLeft(car);
    if (nav.pass && !nav.pass.on) {
      if (car.gone > nav.pass.to) nav.pass = null;
      else car.signal = "right";
      return;
    }
    if (!left) return (nav.pass = null);
    // who is where, seen from this car: px ahead, px to the right
    const sin = Math.sin(car.angle);
    const cos = Math.cos(car.angle);
    const around = [];
    for (const c of this.cars) {
      if (c == car || distance(c, car) > 700 || Math.cos(c.angle - car.angle) < 0.5) continue;
      const dx = c.x - car.x;
      const dy = c.y - car.y;
      around.push({ c, ahead: -dx * sin - dy * cos, right: dx * cos - dy * sin });
    }
    if (!nav.pass) {
      if (car.truck || car.bus || car.style == "calm" || left < (car.style == "sporty" ? 1600 : 2200) || !car.eyes.carHit || car.eyes.carHit.away > 330 || car.eyes.limit < 120) return;
      const slow = around.find(({ ahead, right, c }) => ahead > 60 && ahead < 420 && Math.abs(right) < 45 && c.speed < (car.style == "sporty" ? 2.8 : 2.6));
      const free = around.every(({ c, ahead, right }) => ahead > 450 || ahead < -420 || (!(c.nav.pass && c.nav.pass.on) && right > -30));
      if (!slow || !free) return;
      nav.overtake(car);
      car.blinks = 100;
      return;
    }
    nav.keepLeft(car);
    if (car.blinks-- > 0) car.signal = "left";
    if (car.blinks > 0) return;
    const room = around.every(({ ahead, right }) => right < 18 || right > 130 || ahead > 260 || ahead < -190);
    if (room) nav.moveBack(car);
    else if (left < 700) car.wait = Math.max(0, left - 500); // the end comes close: slow down and fit in behind
  }

  // on a wide road: the neural network picks a lane, here is where it gets there
  #pickLane(car) {
    const { nav } = car;
    nav.keepLane(car);
    if (nav.shift) {
      car.signal = nav.shift.lane ? "right" : "left";
      return;
    }
    const want = car.controls.laneLeft ? 0 : car.controls.laneRight ? 1 : nav.lane;
    const junction = nav.lanesAhead(car);
    if (want == nav.lane || !junction || junction.away < 480) return;
    car.signal = want ? "right" : "left";
    if (Math.abs(car.speed) < 0.6) return;
    // look in the mirror first
    const sin = Math.sin(car.angle);
    const cos = Math.cos(car.angle);
    const free = this.cars.every((c) => {
      if (c == car || distance(c, car) > 300 || Math.cos(c.angle - car.angle) < 0.5) return true;
      const [dx, dy] = [c.x - car.x, c.y - car.y];
      const ahead = -dx * sin - dy * cos;
      const right = dx * cos - dy * sin;
      if (ahead > 190 || ahead < -150) return true;
      return !c.nav.shift && (want ? right < 18 : right > -18);
    });
    if (free) nav.changeLane(car, want);
  }

  /* roadworks: close the road a - b (or open it again). Who was going to drive over it takes
     another way; who is on it already drives on. Returns whether it is closed now. */
  close(a, b) {
    const key = RoadMap.key(a, b);
    const { closed } = this.map;
    if (closed.has(key)) {
      closed.delete(key);
      return false;
    }
    closed.add(key);
    for (const car of this.cars) {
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
    return true;
  }

  remove(car) {
    this.junctions.forget(car);
    this.cars.splice(this.cars.indexOf(car), 1);
  }

  update() {
    const trailers = this.cars.filter((c) => c.trailer).map((c) => c.trailer);
    this.lights.update(this.cars);
    if (this.railway) this.railway.update(this.cars, this.outdoors || this.people);
    // now and then somebody comes to wait at a bus stop
    for (const s of this.stops) if (s.waiting < 7 && Math.random() < 1 / 500) s.waiting++;
    // (people indoors are not in anybody's way)
    this.crowd = new Map();
    for (const p of this.people) {
      if (p.inside) continue;
      const k = Math.floor(p.x / 50) * 65536 + Math.floor(p.y / 50);
      if (!this.crowd.has(k)) this.crowd.set(k, []);
      this.crowd.get(k).push(p);
    }
    const traffic = [...this.cars, ...trailers];
    // (children follow their parent, and at the zebra crossing you just go on: they mind nobody)
    for (const p of this.people) p.update(traffic, p.leader || p.inside || p.state != "path" ? [] : this.#crowdAround(p));
    this.outdoors = this.people.filter((p) => !p.inside);
    this.#sirens();
    this.quiet ||= this.signs.filter((s) => s.kind != "light" && s.kind != "stop"); // what a siren may drive past
    const crossing = this.outdoors.filter((p) => p.onRoad); // the only ones a car has to mind
    const all = this.extra ? [...this.cars, this.extra] : this.cars;
    for (const car of this.cars) {
      // off the road it thought it was on (it took another way at a junction): where is it?
      if (car.nav.lost(car)) car.nav.relocate(car);
      const borders = car.nav.update(car);
      this.junctions.update(car, car.nav, this.cars);
      car.signal = car.nav.signal(car);
      this.#overtake(car);
      car.wide = this.map.wide.has(car.nav.piece);
      const lanes = car.wide && car.nav.lanesAhead(car);
      car.goal = lanes ? lanes.turn : null;
      if (car.wide) this.#pickLane(car);
      else car.nav.shift = null;
      car.above = this.map.byBridge(car.nav.piece); // drawn over the bridge, so also while driving up
      car.level = this.map.bridges.has(car.nav.piece) ? 1 : 0; // on the bridge or under it
      car.fast = this.map.motorway.has(car.nav.piece);
      if (car.nav.delivery) {
        car.bay = car.nav.bayAway(car);
        car.nav.delivery.update(car, car.bay);
        // somewhere to stop (errands, life.js): that is like a waiting line to the network
        if (car.nav.delivery instanceof Errand && car.bay != null && car.bay < 300) car.wait = Math.min(car.wait ?? Infinity, Math.max(0, car.bay - 6));
      }
      // making way: stop, and a car with its siren on goes past (it and those cars don't bump)
      if (car.yields) car.wait = Math.min(car.wait ?? Infinity, 30);
      const siren = car.emergency && car.emergency.siren;
      const others = [];
      for (const c of all) {
        if (c == car || (c.level || 0) != car.level || (c.x - car.x) ** 2 + (c.y - car.y) ** 2 >= 250000 || c == car.ghost || c.ghost == car) continue;
        others.push(c);
        if (c.trailer) others.push(c.trailer);
      }
      car.update(borders, others, siren ? this.quiet : this.signs, crossing);
      // with the siren on, through a junction: carefully, the others may not have seen it
      if (siren && car.next && car.next.away < 220 && car.next.away > -40) car.speed = Math.min(car.speed, 1.1);
      if (car.trailer) car.trailer.update();
      car.gone += car.speed;
      car.still = Math.abs(car.speed) < 0.05 ? car.still + 1 : 0;
      if (car.damaged) car.downtime++;
      if (car.damaged && !car.counted) {
        car.counted = true;
        this.crashes.push(this.time);
      }
    }
    this.time = (this.time || 0) + 1;
    if (this.time % 10 == 0) this.#measure();
  }

  /* ---- the sirens: on for a while (on its way somewhere), then off again ---- */

  #sirens() {
    const loud = [];
    for (const e of this.cars) {
      if (!e.emergency) continue;
      const em = e.emergency;
      if (--em.timer <= 0) {
        em.siren = !em.siren;
        em.timer = 60 * (em.siren ? 30 + Math.random() * 25 : 35 + Math.random() * 50);
      }
      if (em.siren && !e.damaged) loud.push(e);
      em.passing = false;
    }
    for (const c of this.cars) {
      c.yields = null;
      // (passing through each other: until they are apart again)
      if (c.ghost && (distance(c, c.ghost) > 90 || !this.cars.includes(c.ghost))) c.ghost = null;
    }
    if (!loud.length) return;
    for (const c of this.cars) {
      if (c.emergency || c.damaged) continue;
      for (const e of loud) {
        const d = distance(c, e);
        if (d > 360 || (c.level || 0) != (e.level || 0)) continue;
        // in front of it, the same way or coming towards it: behind it, you just carry on
        const ahead = (c.x - e.x) * -Math.sin(e.angle) + (c.y - e.y) * -Math.cos(e.angle);
        if (ahead < -30) continue;
        c.yields = e;
        if (d < 140) c.ghost = e;
        if (ahead < 160 && Math.cos(c.angle - e.angle) > 0.5) e.emergency.passing = true;
        break;
      }
    }
  }

  /* ---- how the traffic flows: per piece of road, how fast the cars go compared to the limit ---- */

  #measure() {
    this.heat ||= new Map();
    for (const h of this.heat.values()) h.flow += (1 - h.flow) * 0.004; // nobody there: it clears up again
    for (const car of this.cars) {
      if (car.truck || car.bus) continue;
      const key = car.nav.piece;
      const limit = (car.eyes.limit || 50) / 36; // px per step
      const flow = Math.min(1.1, Math.abs(car.speed) / limit);
      const h = this.heat.get(key) || { flow: 1 };
      h.flow += (flow - h.flow) * (car.damaged ? 0.2 : 0.06);
      this.heat.set(key, h);
    }
  }

  // a few numbers about the town, now
  stats() {
    const moving = this.cars.filter((c) => !c.damaged);
    const kmh = moving.reduce((s, c) => s + Math.abs(c.speed) * 36, 0) / (moving.length || 1);
    const waiting = moving.filter((c) => Math.abs(c.speed) < 0.1).length / (moving.length || 1);
    const crashes = this.crashes.filter((t) => this.time - t < 60 * 300).length;
    const walks = Person.trips.slice(-40);
    const walk = walks.length ? walks.reduce((s, t) => s + t, 0) / walks.length / 60 : null;
    return { kmh, waiting, crashes, walk, sirens: this.cars.filter((c) => c.emergency && c.emergency.siren).length };
  }
}
