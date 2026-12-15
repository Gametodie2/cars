/* Who goes first. A junction is for whoever is ready first, plus the cars right behind it and everybody
   whose way does not touch theirs: straight on while somebody from the side road turns into the other
   lane is fine. A car at a red light isn't ready, nor is one that still has to stop at a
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

  // the way a car takes over junction j: { from, to }
  static #way(car, j) {
    const { route, at } = car.nav;
    for (let i = Math.max(1, at - 1); i < route.length - 1; i++) if (route[i] == j) return { from: route[i - 1], to: route[i + 1] };
    return null;
  }

  /* do two ways over a junction stay clear of each other? Both are drawn as the curve a car drives,
     from the right-hand lane to the right-hand lane */
  #apart(j, a, b) {
    if (!a || !b || a.to == b.to || this.map.big(j)) return false;
    this.ways ||= new Map();
    const key = [j, a.from, a.to, b.from, b.to].join();
    if (!this.ways.has(key)) {
      const [p, q] = [a, b].map(({ from, to }) => {
        const { map } = this;
        const m = map.points[j];
        const lane = (h, along) => add(add(m, scale(h, along)), scale(new Point(-h.y, h.x), LANE_OFFSET));
        const [i, o] = [map.heading(from, j), map.heading(j, to)];
        const [s, e] = [lane(i, -62), lane(o, 62)];
        const [c, d] = [lane(i, -14), lane(o, 14)];
        const dots = [130, 110, 90, 74].map((x) => lane(i, -x));
        for (let t = 0; t <= 1; t += 0.1) dots.push(lerp2D(lerp2D(lerp2D(s, c, t), lerp2D(c, d, t), t), lerp2D(lerp2D(c, d, t), lerp2D(d, e, t), t), t));
        return [...dots, ...[74, 90, 110, 130].map((x) => lane(o, x))];
      });
      this.ways.set(key, p.every((x) => q.every((y) => distance(x, y) > 38)));
    }
    return this.ways.get(key);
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
    // (or next to it, in the other lane; or on a way that has nothing to do with this one)
    const mine = now && Junctions.#way(car, next.j);
    const follow = now && [...now.cars].every((c) => {
      const way = Junctions.#way(c, next.j);
      if (way ? way.from == next.from : now.from == next.from) return distance(c, car) > Junctions.GAP || (car.wide && c.wide && c.nav.lane != nav.lane);
      // (a lorry with a trailer needs all the room there is to turn)
      return !merge && !ring && !c.trailer && !car.trailer && !c.damaged && this.#apart(next.j, mine, way);
    });
    if ((!now || follow || jam) && clear && this.#ready(car, next.away) && (merge || ring || car.still > 2400 || this.#room(car, next, pos, cars))) {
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

  /* keep the junction clear: is there room for the whole car on the other side? Two junctions close
     together count as one: nobody stops in between, where a lorry would block the first */
  #room(car, next, pos, cars) {
    const long = car.trailer ? 175 : 70;
    const after = pos.find((p) => p.away > next.away + 1);
    if (after && after.away - next.away < long + 2 * Junctions.CLEAR) {
      const there = this.busy.get(after.j);
      if (there && !there.cars.has(car) && there.from != after.from && car.still < 900) return false;
    }
    // the last of a queue on the road it goes to
    const path = car.nav.route.slice(car.nav.at + 1);
    const i = path.indexOf(next.j);
    const out = path[i + 1];
    if (i < 0 || out === undefined) return true;
    const p = this.map.points[next.j];
    const h = this.map.heading(next.j, out);
    for (const c of cars) {
      if (c == car || c.glide || Math.abs(c.speed) > 0.5 || (c.level || 0) != (car.level || 0)) continue;
      for (const o of c.trailer ? [c, c.trailer] : [c]) {
        const d = subtract(o, p);
        const ahead = dot(d, h);
        const right = -d.x * h.y + d.y * h.x;
        if (ahead < 20 || ahead > Junctions.CLEAR + long || right < 4 || right > (car.wide ? 95 : 48)) continue;
        if (-Math.sin(c.angle) * h.x - Math.cos(c.angle) * h.y > 0.3) return false;
      }
    }
    return true;
  }

  #release(j, car) {
    const { cars } = this.busy.get(j);
    cars.delete(car);
    if (!cars.size) return void this.busy.delete(j);
    const way = Junctions.#way([...cars][0], j);
    if (way) this.busy.get(j).from = way.from;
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

/* The traffic lights. They look at who is there:
   - one road at a time is green, and only roads with somebody waiting. Next is the road with the
     longest queue, but the longer you wait the more you count
   - green lasts as long as cars keep coming, not when they could not drive on anyway (a jam behind it)
   - an ambulance, a police car or a fire engine with the siren on gets green
   - people at a zebra crossing get a green man while the cars on that road have red, and the cars
     stay red until everybody is across
   Half way some roads there are lights just for a crossing: green for the cars until somebody is there. */
class SmartLights {
  static GREEN = [210, 540]; // frames: at least, at most
  static YELLOW = 120;
  static RED = 70; // everybody waits a moment, so the junction is empty
  static WALK = 260; // the green man, at least
  static ACROSS = 1500; // and this long for the slowest to get to the other side

  constructor(markings) {
    const places = new Map();
    const crossings = markings.filter((m) => m instanceof Crossing);
    this.walks = [];
    for (const m of markings) {
      if (!(m instanceof Light)) continue;
      if (m.crossing) {
        let w = this.walks.find((w) => w.crossing == m.crossing);
        if (!w) this.walks.push((w = { crossing: m.crossing, lights: [], phase: "cars", frames: 999 }));
        w.lights.push(m);
        continue;
      }
      if (m.j === undefined) continue;
      if (!places.has(m.junction)) places.set(m.junction, { j: m.j, at: m.junction, arms: new Map(), zebras: new Map(), waited: new Map(), now: 0, phase: "green", frames: 0 });
      const place = places.get(m.junction);
      place.arms.set(m.arm, [...(place.arms.get(m.arm) || []), m]);
      // the zebra crossing over that road, if it has one right by the lights
      const ahead = scale(m.directionVector, -1);
      const zebra = crossings.find((c) => {
        const v = subtract(c.center, m.center);
        return dot(v, ahead) > 0 && dot(v, ahead) < 130 && Math.abs(v.x * ahead.y - v.y * ahead.x) < 90;
      });
      if (zebra) place.zebras.set(m.arm, zebra);
    }
    this.places = [...places.values()];
    for (const w of this.walks) WalkLight.on(w.crossing);
    for (const p of this.places) for (const z of p.zebras.values()) WalkLight.on(z);
  }

  update(cars, people = []) {
    // who stands at, or is on, which crossing
    const at = new Map();
    for (const p of people) {
      if (p.state == "path" || !p.door || p.inside) continue;
      const c = p.door.crossing;
      if (c.man === undefined) continue;
      const here = at.get(c) || { waits: 0, crosses: 0 };
      if (p.state == "walks") here.crosses++;
      else here.waits++;
      at.set(c, here);
    }
    const none = { waits: 0, crosses: 0 };
    for (const p of this.places) this.#junction(p, cars, (c) => at.get(c) || none);
    for (const w of this.walks) this.#crossing(w, cars, at.get(w.crossing) || none);
  }

  #junction(p, cars, on) {
    const arms = [...p.arms.keys()];
    const queue = new Map(arms.map((a) => [a, 0]));
    let siren = null;
    for (const c of cars) {
      const { next } = c;
      if (!next || next.j != p.j || !queue.has(next.from) || next.away < -60 || next.away > 480) continue;
      // (who has stood there for ages stands in a jam: green does not help)
      queue.set(next.from, queue.get(next.from) + (next.away < 130 && c.still > 900 ? 0.2 : 1));
      if (c.emergency && c.emergency.siren) siren = next.from;
    }
    const on0 = (a) => (p.zebras.has(a) ? on(p.zebras.get(a)) : { waits: 0, crosses: 0 });
    for (const a of arms) p.waited.set(a, a == arms[p.now] || !queue.get(a) ? 0 : (p.waited.get(a) || 0) + 1);
    const here = arms[p.now];
    p.frames++;
    if (p.phase == "green") {
      const others = arms.some((a) => a != here && queue.get(a)) || on0(here).waits;
      const [least, most] = SmartLights.GREEN;
      if (siren && siren != here) {
        if (p.frames > 60) [p.phase, p.frames] = ["yellow", 0];
      } else if (!siren && others && p.frames > least && (p.frames > most || !queue.get(here))) [p.phase, p.frames] = ["yellow", 0];
    } else if (p.phase == "yellow") {
      if (p.frames > SmartLights.YELLOW) [p.phase, p.frames, p.held] = ["red", 0, on0(here).waits ? SmartLights.WALK : 0];
    } else if (p.frames > Math.max(SmartLights.RED, siren ? 0 : Math.min(p.held, SmartLights.WALK)) || (siren && p.frames > SmartLights.RED)) {
      const score = (a) => (a == siren ? 1e6 : 0) + queue.get(a) * 2 + p.waited.get(a) / 150;
      const order = arms.filter((a) => queue.get(a)).sort((x, y) => score(y) - score(x));
      const next = order.find((a) => a != here) ?? order[0] ?? here;
      // somebody is still crossing there: a little longer
      if (!on0(next).crosses || p.frames > SmartLights.ACROSS) {
        p.now = arms.indexOf(next);
        [p.phase, p.frames] = ["green", 0];
      }
    }
    for (const [i, a] of arms.entries()) {
      const state = i == p.now ? p.phase : "red";
      for (const light of p.arms.get(a)) light.state = state;
      const z = p.zebras.get(a);
      if (z) z.man = state != "red" || (i == p.now && p.frames < 40) ? "red" : "green";
    }
  }

  #crossing(w, cars, { waits, crosses }) {
    w.frames++;
    const { center } = w.crossing;
    if (w.phase == "cars") {
      const siren = waits && cars.some((c) => c.emergency && c.emergency.siren && distance(c, center) < 600);
      if (waits && w.frames > 420 && !siren) [w.phase, w.frames] = ["yellow", 0];
    } else if (w.phase == "yellow") {
      if (w.frames > SmartLights.YELLOW) [w.phase, w.frames] = ["wait", 0];
    } else if (w.phase == "wait") {
      if (w.frames > 50) [w.phase, w.frames] = ["walk", 0];
    } else if (w.phase == "walk") {
      if (w.frames > SmartLights.WALK) [w.phase, w.frames] = ["clear", 0];
    } else if ((!crosses && w.frames > 60) || w.frames > SmartLights.ACROSS) [w.phase, w.frames] = ["cars", 0];
    const state = { cars: "green", yellow: "yellow" }[w.phase] || "red";
    for (const l of w.lights) l.state = state;
    w.crossing.man = w.phase == "walk" ? "green" : w.phase == "clear" ? "blink" : "red";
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
    this.swaps = []; // [before, after]: who to follow now (a driver that got out, a car that left)
    this.sees = null; // is this place on the screen? (main.js)
    const footpaths = new Footpaths(world);
    // what people had better walk around
    footpaths.posts = [
      ...TownRenderer.lampsOf(world).map(({ x, y }) => ({ x, y, r: 4 })),
      ...world.markings.filter((m) => m instanceof SpeedLimit).map(({ center: { x, y } }) => ({ x, y, r: 9 })),
    ];
    this.footpaths = footpaths;
    this.people = [];
    this.setPeople(Town.PEOPLE);
    // the cyclists, on their own strip along the kerb (bikes.js)
    this.bikePaths = new Footpaths(world, Cyclist.OUT);
    this.setBikes(Math.round(Town.PEOPLE / 5));
  }

  setBikes(count) {
    const paths = this.bikePaths;
    if (!paths.doors.length) return;
    const bikes = () => this.people.filter((p) => p.bike);
    while (bikes().length > count) this.people.splice(this.people.indexOf(bikes().at(-1)), 1);
    while (bikes().length < count) {
      const c = new Cyclist(paths, walkerBrain);
      c.plan();
      this.people.push(c);
    }
  }

  /* about `count` grown-ups, some of them with a child or two by the hand */
  setPeople(count) {
    const { footpaths } = this;
    if (!footpaths.doors.length) return;
    const adults = () => this.people.filter((p) => !p.leader && !p.walker && !p.bike);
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
        if (list) for (const o of list) if (o != p && !!o.bike == !!p.bike) out.push(o); // (each on their own strip)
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
     at all when that is not free; `always`: even then; only an errand: anywhere */
  add(color, info, truck = false, line = null, emergency = null, at = null) {
    if (emergency) color = Town.EMERGENCY[emergency].color;
    const fixed = at && at.first;
    for (let i = 0; i < (fixed ? 1 : 80); i++) {
      const others = this.cars.map((c) => c.nav.delivery).filter(Boolean);
      const job = at && at.errand ? at.errand : line ? new BusRide(line) : truck ? new Delivery(this.depots, others) : emergency ? new Errand() : null;
      const nav = new Navigator(this.map, this.world.roadWidth, fixed || null, job, fixed ? at.along : null);
      const { start } = nav;
      if (!(at && at.always) && this.cars.some((c) => distance(c, start) < (fixed ? 110 : 320))) continue;
      if (at && at.close && i < 70 && distance(start, at.close) > 2400) continue;
      if (!fixed && i < 50 && this.sees && this.sees(start)) continue; // not out of nowhere on the screen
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
      if (car.truck || car.bus || car.siteTruck || car.style == "calm" || left < (car.style == "sporty" ? 1600 : 2200) || !car.eyes.carHit || car.eyes.carHit.away > 330 || car.eyes.limit < 120) return;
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
    this.avoid(key);
    return true;
  }

  // who was going to drive over this piece of road takes another way
  avoid(key) {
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
  }

  remove(car) {
    this.junctions.forget(car);
    this.cars.splice(this.cars.indexOf(car), 1);
  }

  update() {
    const trailers = this.cars.filter((c) => c.trailer).map((c) => c.trailer);
    this.lights.update(this.extra ? [...this.cars, this.extra] : this.cars, this.people); // (they see you coming too)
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
    const wrecks = this.cars.filter((c) => c.handled);
    const all = this.extra ? [...this.cars, this.extra] : this.cars;
    for (const car of [...this.cars]) {
      // on its way between the road and a parking place (life.js)
      if (car.glide) {
        car.polygon = null;
        car.signal = null;
        car.still = 0;
        car.glide.step(car);
        if (car.trailer) car.trailer.update();
        continue;
      }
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
      // a crash further on, in either lane: stop well before it
      if (!car.damaged && !car.towTruck) {
        const sin = Math.sin(car.angle);
        const cos = Math.cos(car.angle);
        // (and something that stands right across its way: its eyes only see cars that go the same way)
        for (const c of this.cars) {
          if (c == car || c.glide || c.handled || Math.abs(c.speed) > 0.25 || Math.abs(c.x - car.x) > 170 || Math.abs(c.y - car.y) > 170 || (c.level || 0) != car.level || c == car.ghost || c.ghost == car) continue;
          for (const o of c.trailer ? [c, c.trailer] : [c]) {
            const across = Math.abs(Math.sin(o.angle - car.angle));
            if (across < 0.35) continue;
            const [dx, dy] = [o.x - car.x, o.y - car.y];
            const ahead = -dx * sin - dy * cos;
            if (ahead > 30 && ahead < 160 && Math.abs(dx * cos - dy * sin) < 14 + across * (o == c ? 24 : 38)) car.wait = Math.min(car.wait ?? Infinity, Math.max(0, ahead - 65));
          }
        }
        for (const w of wrecks) {
          const [dx, dy] = [w.x - car.x, w.y - car.y];
          const ahead = -dx * Math.sin(car.angle) - dy * Math.cos(car.angle);
          if (ahead > 20 && ahead < 330 && Math.abs(dx * Math.cos(car.angle) - dy * Math.sin(car.angle)) < 34) car.wait = Math.min(car.wait ?? Infinity, Math.max(0, ahead - 80));
        }
      }
      // making way: stop, and a car with its siren on goes past (it and those cars don't bump)
      if (car.arrested) car.wait = 0; // (pulled over: game.js)
      if (car.yields) car.wait = Math.min(car.wait ?? Infinity, 30);
      const siren = car.emergency && car.emergency.siren;
      if (car.emergency) car.emergency.late = siren ? 300 : car.emergency.late - 1; // (the siren just went off: it may still be on a junction)
      const others = [];
      for (const c of all) {
        if (c == car || (c.level || 0) != car.level || (c.x - car.x) ** 2 + (c.y - car.y) ** 2 >= 250000 || c == car.ghost || c.ghost == car || (car.call && (c.handled || c.call)) || (siren && c.emergency && c.emergency.siren) || c.glide) continue;
        others.push(c);
        if (c.trailer) others.push(c.trailer);
      }
      car.update(borders, others, siren || car.scene || (car.emergency && car.emergency.late > 0) ? this.quiet : this.signs, crossing);
      // with the siren on, through a junction: carefully, the others may not have seen it
      if (siren && car.next && car.next.away < 220 && car.next.away > -40) car.speed = Math.min(car.speed, 1.1);
      if (car.trailer) car.trailer.update();
      car.gone += car.speed;
      car.still = Math.abs(car.speed) < 0.05 ? car.still + 1 : 0;
      if (car.damaged && !car.handled && this.#scrape(car)) continue;
      if (car.damaged) car.downtime++;
      if (car.damaged && !car.counted) {
        car.counted = true;
        this.crashes.push(this.time);
      }
    }
    this.time = (this.time || 0) + 1;
    if (this.time % 10 == 0) this.#measure();
  }

  /* a wheel against the kerb in a tight bend: mostly nothing worse than that. The driver steers back
     to the lane and goes on. Returns whether that went well */
  #scrape(car) {
    if (car.hitCar || car.hitPerson || car.hitTrain || car.ran || Math.random() < 0.12) return false;
    const { map } = this;
    const { route, at } = car.nav;
    const [a, b, c] = [route[at], route[at + 1], route[at + 2]];
    let along = dot(subtract(car, map.points[a]), map.heading(a, b)) + 80;
    let on = [a, b];
    if (along > map.length(a, b) - 20 && c !== undefined) [on, along] = [[b, c], Math.max(90, along - map.length(a, b))];
    const h = map.heading(...on);
    const spot = { ...map.lane(...on, Math.max(20, along)), angle: Math.atan2(-h.x, -h.y) };
    if (distance(spot, car) > 260 || Math.cos(spot.angle - car.angle) < -0.3) return false;
    car.damaged = false;
    car.glide = new Glide({ x: car.x, y: car.y, angle: car.angle }, spot, () => (car.speed = 0.6));
    car.glide.road = spot;
    return true;
  }

  /* ---- the sirens: on for a while (on its way somewhere), then off again ---- */

  #sirens() {
    const loud = [];
    const all = this.extra ? [...this.cars, this.extra] : this.cars;
    for (const e of all) {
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
      if (c.ghost && (distance(c, c.ghost) > 90 || !all.includes(c.ghost))) c.ghost = null;
    }
    this.#aside(loud);
    if (!loud.length) return;
    for (const c of this.cars) {
      if (c.emergency || c.damaged) continue;
      for (const e of loud) {
        const d = distance(c, e);
        if (d > 360 || (c.level || 0) != (e.level || 0)) continue;
        // in front of it, the same way or coming towards it: behind it, you just carry on
        const ahead = (c.x - e.x) * -Math.sin(e.angle) + (c.y - e.y) * -Math.cos(e.angle);
        if (ahead < -30) continue;
        // across its way on a junction: drive on and get off it
        const across = Math.abs(Math.cos(c.angle - e.angle)) < 0.75;
        if (across && c.still < 240 && c.next && Math.abs(c.next.away) < 80) continue;
        c.yields = e;
        // it passes next to them (#aside), so they don't bump; only who stands across its way for long is let through
        if (d < 140 && (!across || c.still > 240)) c.ghost = e;
        if (ahead < 160 && Math.cos(c.angle - e.angle) > 0.5) e.emergency.passing = true;
        break;
      }
    }
  }

  /* Room for the siren: the others go to the side of the road as far as they can while they roll, and it
     goes over the middle, or past them on the other side when nobody comes from there. The network keeps
     driving in its lane; `aside` is how far to the right of that the car really is (drawn: main.js) */
  #aside(loud) {
    for (const c of this.cars) {
      let want = 0;
      if (loud.includes(c)) {
        const sin = Math.sin(c.angle);
        const cos = Math.cos(c.angle);
        let [same, against] = [false, false];
        for (const o of this.cars) {
          if (o == c || o.glide || (o.level || 0) != (c.level || 0) || Math.abs(o.x - c.x) > 420 || Math.abs(o.y - c.y) > 420) continue;
          const [dx, dy] = [o.x - c.x, o.y - c.y];
          const ahead = -dx * sin - dy * cos;
          const right = dx * cos - dy * sin;
          const way = Math.cos(o.angle - c.angle);
          if (way > 0.6 && ahead > -110 && ahead < 300 && Math.abs(right) < 40) same = true;
          if (way < -0.6 && ahead > -110 && ahead < 420 && right < 0 && right > -95) against = true;
        }
        if (same) want = against || c.fast ? -28 : -42;
      } else if (c.yields && Math.abs(Math.cos(c.angle - c.yields.angle)) > 0.6) want = c.truck || c.bus ? 7 : 13;
      const now = c.aside || 0;
      if (want == now) {
        c.lean = 0;
        continue;
      }
      // only a car that rolls can go sideways
      const step = Math.min(Math.abs(want - now), Math.min(0.5, Math.abs(c.speed) * 0.24)) * Math.sign(want - now);
      c.aside = now + step;
      c.lean = Math.abs(c.speed) > 0.1 ? Math.atan2(step, Math.abs(c.speed)) : 0;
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
