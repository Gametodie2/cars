/* What happens after a crash. The wreck stays where it is, with its hazard lights on, and the driver
   gets out and waits on the pavement. The sat navs take other roads. The police come with the siren
   on, and the ambulance when somebody is hurt; a tow truck loads the wreck, and then the road is free
   again. All of them drive there with their own networks: this only says where to (Errand, life.js). */
class Crashes {
  static HELP = { police: "Police officer", ambulance: "Paramedic", tow: "Tow truck driver" };
  static WORK = { police: "Keeping the road safe", ambulance: "Helping the driver", tow: "Loading the wreck" };
  static JACKET = { police: "#1f4fa3", ambulance: "#ff7a1a", tow: "#f2e21b" };
  static LOADING = 420; // steps the tow truck needs
  static PATIENCE = 60 * 85; // steps until it is cleared anyway, when nobody could get there

  // `respawn(car)`: a wreck was taken away, another car may come in its place
  constructor(world, map, town, respawn) {
    Object.assign(this, { world, map, town, respawn });
    this.list = []; // { at, cars, piece: the road, time, helpers, people, hurt, cleared }
  }

  update() {
    const { town } = this;
    for (const car of town.cars) {
      // (somebody who only drove through red is sent off, as before)
      if (!car.damaged || car.handled || car.ran) continue;
      car.handled = true;
      car.purpose = null;
      let i = this.list.find((i) => distance(i.at, car) < 260 && !i.cleared);
      if (!i) {
        const piece = [car.nav.route[car.nav.at], car.nav.route[car.nav.at + 1]];
        i = { at: { x: car.x, y: car.y }, cars: [], piece, time: 0, after: 0, helpers: [], people: [], hurt: !!car.hitPerson || Math.random() < 0.5 };
        this.list.push(i);
        this.#block(piece, true);
      }
      i.cars.push(car);
      const side = new Point(Math.cos(car.angle), -Math.sin(car.angle));
      this.#stand(i, car, add(car, scale(side, 46)), car.driver || ProfileCard.driverOf(car), "Waiting by the crashed car");
    }
    for (const i of this.list) {
      i.time++;
      if (i.time == 120) {
        this.#send(i, "police");
        if (i.hurt) this.#send(i, "ambulance");
      }
      if (i.time == 260) this.#tow(i);
      const tow = i.helpers.find((h) => h.towTruck);
      if (!i.cleared && ((tow && tow.arrived && ++tow.loading > Crashes.LOADING) || i.time > Crashes.PATIENCE)) this.#clear(i);
      if (i.cleared && ++i.after == 150) this.#end(i);
    }
    this.list = this.list.filter((i) => !i.done);
    // tow trucks on their way back leave town when nobody looks
    for (const car of [...town.cars]) if (car.towTruck && car.home && car != this.world.bestCar && !(town.sees && town.sees(car))) town.remove(car);
  }

  // somebody walks from here to there and stays
  #stand(i, from, to, who, words) {
    if (!this.town.footpaths.doors.length) return null;
    const w = new Walker(this.town.footpaths, walkerBrain, who, from);
    w.go(to, words);
    i.people.push(w);
    this.town.people.push(w);
    return w;
  }

  // the sat navs know: who was going to come this way takes another road
  #block([a, b], on) {
    const key = RoadMap.key(a, b);
    if (!on) return this.map.blocked.delete(key);
    this.map.blocked.add(key);
    this.town.avoid(key);
  }

  /* where a helper stops: in the other lane, a bit before the crash (the cars behind the crash stand
     in its own lane), or when there is no other lane: behind it */
  #beside(i, back) {
    let [a, b] = i.piece;
    const { map } = this;
    if (map.drives(b, a) && !map.motorway.has(RoadMap.key(a, b))) [a, b] = [b, a];
    const at = dot(subtract(i.at, map.points[a]), map.heading(a, b));
    return { p: a, q: b, along: Math.max(20, at - back) };
  }

  #go(i, car, kind, back, there) {
    Object.assign(car, { call: i, arrived: false, purpose: "On the way to a crash" });
    i.helpers.push(car);
    const arrive = () => {
      car.arrived = true;
      there();
      const side = new Point(Math.cos(car.angle), -Math.sin(car.angle));
      const who = Citizens.make("adult");
      who.job = Crashes.HELP[kind];
      const spread = () => (Math.random() - 0.5) * 60;
      const w = this.#stand(i, add(car, scale(side, -20)), { x: i.at.x + spread(), y: i.at.y + spread() }, who, Crashes.WORK[kind]);
      if (w) Object.assign(w, { color: Crashes.JACKET[kind], pace: 0.5 });
    };
    // near enough counts too: it may have to stop behind others
    car.nav.delivery.go({ ...this.#beside(i, back), near: { at: i.at, r: 420 }, there: arrive });
    car.nav.reroute();
  }

  #send(i, kind) {
    const car = this.town.cars
      .filter((c) => c.emergency && c.emergency.kind == kind && !c.damaged && !c.call)
      .sort((x, y) => distance(x, i.at) - distance(y, i.at))[0];
    if (!car) return;
    Object.assign(car.emergency, { siren: true, timer: Infinity });
    this.#go(i, car, kind, kind == "police" ? 170 : 250, () => {
      car.emergency.siren = false;
      car.scene = true; // the blue lights stay on
      car.purpose = kind == "police" ? "At the crash: keeping the road safe" : "At the crash: helping the driver";
    });
  }

  #tow(i) {
    const truck = this.town.add("#f39c12", this.town.carInfos[0], false, null, null, { errand: new Errand(), close: i.at });
    if (!truck) return;
    Object.assign(truck, { model: "tow", color: "#f39c12", towTruck: true, loading: 0, style: null, driver: Citizens.make("adult") });
    truck.driver.job = Crashes.HELP.tow;
    this.#go(i, truck, "tow", 85, () => (truck.purpose = "Loading the wreck"));
  }

  // the wreck goes onto the tow truck, the road opens again
  #clear(i) {
    const { town } = this;
    i.cleared = true;
    const tow = i.helpers.find((h) => h.towTruck && h.arrived) || null;
    for (const car of i.cars) {
      if (!town.cars.includes(car)) continue;
      if (tow && !tow.cargo) tow.cargo = { model: car.truck || car.bus ? "van" : car.model || "saloon", color: car.color };
      town.remove(car);
      const fresh = car.resident ? town.life.home(car.resident) : this.respawn(car);
      town.swaps.push([car, tow || fresh || null]);
    }
    if (tow) tow.purpose = "Taking the wreck to the garage";
    town.people = town.people.filter((p) => !i.people.includes(p));
    for (const p of i.people) town.swaps.push([p, tow]);
    this.#block(i.piece, false);
  }

  // everybody leaves: the police and the ambulance back on their rounds, the tow truck out of town
  #end(i) {
    i.done = true;
    for (const h of i.helpers) {
      Object.assign(h, { call: null, scene: false, purpose: null });
      Object.assign(h.nav.delivery, { goal: null, trips: [] });
      if (h.emergency) Object.assign(h.emergency, { siren: false, timer: 60 * 40 });
      if (h.towTruck) Object.assign(h, { home: true, purpose: h.cargo ? "Taking the wreck to the garage" : null });
    }
  }
}
