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
      if (!here || here.away < -Junctions.CLEAR - (car.trailer ? 75 : 0) || stopped || car.damaged) this.#release(j, car);
    }
    car.wait = null;
    const next = pos.find((p) => p.away > -25);
    if (!next || car.damaged) return;
    const merge = this.map.merges.has(next.j);
    const { ASK, LINE } = merge ? Junctions.MERGE : Junctions;
    if (next.away > ASK || (nav.pass && nav.pass.on)) return;
    // joining the motorway: the cars on it go first
    const joins = merge && !this.map.motorway.has(RoadMap.key(next.from, next.j));
    const p = this.map.points[next.j];
    const clear = !joins || !cars.some((c) => c != car && c.nav.ahead(c).some((o) => o.j == next.j && o.from != next.from && o.away < 620 && o.away > -110) && distance(c, p) < 700);
    const now = this.busy.get(next.j);
    if (now && now.cars.has(car)) return;
    // behind another car: only with enough room not to have to stop halfway
    // whoever has it stands waiting for the next junction: no use waiting for each other
    const jam = now && car.still > 150 && [...now.cars].every((c) => c.wait != null && Math.abs(c.speed) < 0.05);
    const follow = now && now.from == next.from && [...now.cars].every((c) => distance(c, car) > Junctions.GAP);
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

/* All the cars in town, each with a brain, a route and eyes of its own. */
class Town {
  static PEOPLE = 120;

  constructor(world, map, signs, carInfos) {
    Object.assign(this, { world, map, signs, carInfos });
    this.depots = world.depots || [];
    this.junctions = new Junctions(map);
    this.cars = [];
    const footpaths = new Footpaths(world);
    // what people had better walk around
    footpaths.posts = [
      ...TownRenderer.lampsOf(world).map(({ x, y }) => ({ x, y, r: 4 })),
      ...world.markings.filter((m) => m instanceof SpeedLimit).map(({ center: { x, y } }) => ({ x, y, r: 9 })),
    ];
    this.people = [];
    for (let i = 0; i < Town.PEOPLE && footpaths.doors.length; i++) this.people.push(new Person(footpaths, walkerBrain));
  }

  // a new car somewhere with nobody near
  add(color, info, truck = false) {
    for (let i = 0; i < 80; i++) {
      const others = this.cars.map((c) => c.nav.delivery).filter(Boolean);
      const nav = new Navigator(this.map, this.world.roadWidth, null, truck ? new Delivery(this.depots, others) : null);
      const { start } = nav;
      if (this.cars.some((c) => distance(c, start) < 320)) continue;
      const car = new Car(start.x, start.y, 30, 50, "AI", start.angle, 3, color);
      car.load({ ...info, brain: JSON.parse(JSON.stringify(info.brain)) });
      if (!truck) {
        // a car has no business at a depot: without that sense
        const { inputs, weights } = car.brain.levels[0];
        while (inputs.length > 14) inputs.pop(), weights.pop();
      }
      Object.assign(car, { nav, info, color, truck, still: 0, downtime: 0, level: 0, gone: 0 });
      if (truck) car.trailer = new Trailer(car);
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
      if (car.truck || left < 2200 || !car.eyes.carHit || car.eyes.carHit.away > 330 || car.eyes.limit < 120) return;
      const slow = around.find(({ ahead, right, c }) => ahead > 60 && ahead < 420 && Math.abs(right) < 45 && c.speed < 2.6);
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

  remove(car) {
    this.junctions.forget(car);
    this.cars.splice(this.cars.indexOf(car), 1);
  }

  update() {
    const trailers = this.cars.filter((c) => c.trailer).map((c) => c.trailer);
    for (const p of this.people) p.update([...this.cars, ...trailers], this.people);
    for (const car of this.cars) {
      const borders = car.nav.update(car);
      this.junctions.update(car, car.nav, this.cars);
      car.signal = car.nav.signal(car);
      this.#overtake(car);
      car.above = this.map.byBridge(car.nav.piece); // drawn over the bridge, so also while driving up
      car.level = this.map.bridges.has(car.nav.piece) ? 1 : 0; // on the bridge or under it
      car.fast = this.map.motorway.has(car.nav.piece);
      if (car.truck) {
        car.bay = car.nav.bayAway(car);
        car.nav.delivery.update(car, car.bay);
      }
      car.update(borders, this.cars.filter((c) => c != car && (c.level || 0) == car.level && distance(c, car) < 500).flatMap((c) => (c.trailer ? [c, c.trailer] : [c])), this.signs, this.people);
      if (car.trailer) car.trailer.update();
      car.gone += car.speed;
      car.still = Math.abs(car.speed) < 0.05 ? car.still + 1 : 0;
      if (car.damaged) car.downtime++;
    }
  }
}
