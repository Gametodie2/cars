/* Who goes first. A junction lets cars from one road through at a time: whoever is ready first, plus
   the cars right behind it. A car at a red light isn't ready, nor is one that still has to stop at a
   stop sign, so the through road goes before the side road. A car only gets told "others have the
   junction" and how far off its waiting line is; braking for that is up to its network. */
class Junctions {
  static ASK = 270; // from this far (px, along the road) a car asks for the junction
  static LINE = 115; // where to wait, this far before the middle
  static GAP = 190;
  static CLEAR = 85; // and it lets go this far past the middle

  constructor(map) {
    this.map = map;
    this.busy = new Map(); // junction -> { from: the road they come from, cars: who may cross }
  }

  // call for every car, once per frame
  update(car, nav) {
    const pos = nav.ahead(car); // the junctions on its route: [{ j, from, away }], away < 0 once past it
    for (const [j, { cars }] of this.busy) {
      if (!cars.has(car)) continue;
      const here = pos.find((p) => p.j == j);
      // past it, or stopped in front of it for a light or a sign after all
      const stopped = here && here.away > 60 && Math.abs(car.speed) < 0.2 && !this.#ready(car, here.away);
      if (!here || here.away < -Junctions.CLEAR || stopped || car.damaged) this.#release(j, car);
    }
    car.wait = null;
    const next = pos.find((p) => p.away > -25);
    if (!next || next.away > Junctions.ASK || car.damaged) return;
    const now = this.busy.get(next.j);
    if (now && now.cars.has(car)) return;
    // behind another car: only with enough room not to have to stop halfway
    const follow = now && now.from == next.from && [...now.cars].every((c) => distance(c, car) > Junctions.GAP);
    if ((!now || follow) && this.#ready(car, next.away)) {
      if (now) now.cars.add(car);
      else this.busy.set(next.j, { from: next.from, cars: new Set([car]) });
    } else {
      // wait before the junction, and never on top of a light or a stop line
      const line = car.eyes.nearest("light") || car.eyes.nearest("stop");
      const wait = Math.min(next.away - Junctions.LINE, line && line.away < next.away ? line.away - 30 : Infinity);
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
    this.junctions = new Junctions(map);
    this.cars = [];
    const footpaths = new Footpaths(world);
    this.people = [];
    for (let i = 0; i < Town.PEOPLE && footpaths.doors.length; i++) this.people.push(new Person(footpaths, walkerBrain));
  }

  // a new car somewhere with nobody near
  add(color, info) {
    for (let i = 0; i < 80; i++) {
      const nav = new Navigator(this.map, this.world.roadWidth);
      const { start } = nav;
      if (this.cars.some((c) => distance(c, start) < 320)) continue;
      const car = new Car(start.x, start.y, 30, 50, "AI", start.angle, 3, color);
      car.load({ ...info, brain: JSON.parse(JSON.stringify(info.brain)) });
      Object.assign(car, { nav, info, color, still: 0, downtime: 0 });
      this.cars.push(car);
      return car;
    }
    return null;
  }

  remove(car) {
    this.junctions.forget(car);
    this.cars.splice(this.cars.indexOf(car), 1);
  }

  update() {
    for (const p of this.people) p.update(this.cars);
    for (const car of this.cars) {
      const borders = car.nav.update(car);
      this.junctions.update(car, car.nav);
      car.signal = car.nav.signal(car);
      car.update(borders, this.cars.filter((c) => c != car && distance(c, car) < 500), this.signs, this.people);
      car.still = Math.abs(car.speed) < 0.05 ? car.still + 1 : 0;
      if (car.damaged) car.downtime++;
    }
  }
}
