/* The sat nav. At every junction it picks a random way on, and closes off the other roads for the
   car's rays (as if there were a fence). It only decides WHERE to go: steering, braking and
   stopping stay up to the neural network. Dead ends are left out. */
class RoadMap {
  constructor(graph, { motorways = [], ramps = [], bridges = [], yards = [], wides = [], countrys = [], oneWay = [], motorwayEnds = [], closed = CLOSED, roundabouts = [] } = {}) {
    const keys = (list) => new Set(list.map(([a, b]) => RoadMap.key(a, b)));
    this.motorway = keys(motorways);
    this.ramps = keys(ramps);
    this.bridges = keys(bridges);
    this.oneWay = new Set(oneWay.map(([a, b]) => a + ">" + b));
    this.yards = keys(yards); // of the depots: only for trucks that have to be there
    this.motorwayEnds = motorwayEnds;
    this.wide = keys(wides); // two lanes each way
    this.country = keys(countrys); // out along the farms (farms.js)
    this.points = graph.points;
    const id = (p) => this.points.findIndex((q) => q.x == p.x && q.y == p.y);
    const seen = new Set(); // the map has a few roads that were drawn twice
    let edges = graph.segments
      .map((s) => [id(s.p1), id(s.p2)].sort((x, y) => x - y))
      .filter((e) => e[0] != e[1] && !seen.has(e.join()) && seen.add(e.join()));
    this.arms = RoadMap.#links(edges); // every road, dead ends too: what is at each point
    // two roads that overlap without being connected, and two corners too tight for two cars: closed
    edges = edges.filter((e) => !e.some((i) => closed.some((c) => distance(c, this.points[i]) < 20)));
    for (let before = -1; before != edges.length; ) {
      before = edges.length;
      const degree = {};
      for (const i of edges.flat()) degree[i] = (degree[i] || 0) + 1;
      edges = edges.filter(([a, b]) => degree[a] > 1 && degree[b] > 1);
    }
    this.edges = edges;
    this.next = RoadMap.#links(edges, (a, b) => this.drives(a, b)); // point -> the points you can drive to from there
    // where one-way roads come together you have to mind each other, where they part you don't
    const ins = {};
    const outs = {};
    for (const [a, b] of oneWay) {
      (outs[a] ||= []).push(b);
      (ins[b] ||= []).push(a);
    }
    const onlyOneWay = (i) => (ins[i] || []).length + (outs[i] || []).length == this.arms.get(i).length;
    this.merges = new Set(Object.keys(ins).map(Number).filter((i) => ins[i].length > 1 && onlyOneWay(i)));
    this.blocked = new Set(); // roads with a crash on them (crashes.js): only who has to be there goes there
    this.closed = new Set(); // roads closed for roadworks (freemode tools): nobody plans a way over them
    // where you drive onto a roundabout: the cars already on it go first
    this.entries = new Set(roundabouts.flatMap((r) => r.entries));
    this.free = new Set([...motorwayEnds, ...Object.keys(outs).map(Number).filter((i) => outs[i].length > 1 && onlyOneWay(i))]);
  }

  static key(a, b) {
    return a < b ? a + "," + b : b + "," + a;
  }

  // a junction where a wide road ends up: lights, and more room
  big(j) {
    this.bigOnes ||= new Map();
    if (!this.bigOnes.has(j)) {
      const arms = this.arms.get(j);
      this.bigOnes.set(j, arms.length > 2 && arms.some((n) => this.wide.has(RoadMap.key(j, n))));
    }
    return this.bigOnes.get(j);
  }

  // which way it is from a over b to c
  turn(a, b, c) {
    const h = this.heading(a, b);
    const o = this.heading(b, c);
    const bend = Math.atan2(h.x * o.y - h.y * o.x, dot(h, o)); // clockwise on screen: right
    return Math.abs(bend) < 0.6 ? "straight" : bend > 0 ? "right" : "left";
  }

  /* what the arrows say on the wide road from a to junction b: [left lane, right lane], each a list
     of ways. The left lane never goes right, the right one never left; straight on from the right
     lane needs two lanes on the other side. */
  arrows(a, b) {
    const exits = this.exits(a, b);
    const ways = exits.map((c) => this.turn(a, b, c));
    const left = ["left", "straight"].filter((w) => ways.includes(w));
    const right = ["straight", "right"].filter((w) => exits.some((c, i) => ways[i] == w && (w == "right" || this.wide.has(RoadMap.key(b, c)))));
    // both lanes straight on and a way to the left: at some of those the left lane is for that only
    if (left.length == 2 && right.includes("straight") && (a + b) % 2) left.pop();
    return [left, right];
  }

  // is this piece of road a bridge, or right next to one?
  byBridge(piece) {
    this.near ||= new Set([...this.bridges].flatMap((k) => k.split(",")).flatMap((i) => this.arms.get(+i).map((n) => RoadMap.key(+i, n))));
    return this.near.has(piece);
  }

  // may you drive from a to b?
  drives(a, b) {
    return !this.oneWay.has(b + ">" + a);
  }

  static #links(edges, drives = () => true) {
    const links = new Map();
    for (const [a, b] of edges) {
      for (const [f, t] of [[a, b], [b, a]]) {
        if (!links.has(f)) links.set(f, []);
        if (drives(f, t)) links.get(f).push(t);
      }
    }
    return links;
  }

  heading(a, b) {
    return normalize(subtract(this.points[b], this.points[a]));
  }

  // where you can go at b when you come from a: never back, no hairpins, and into no yards but these
  exits(a, b, yards = null) {
    const h = this.heading(a, b);
    return this.next.get(b).filter((c) => {
      const key = RoadMap.key(b, c);
      return c != a && dot(h, this.heading(b, c)) > -0.5 && !this.closed.has(key) && (!this.blocked.has(key) || (yards && yards.goal == key)) && (!this.yards.has(key) || (yards && yards.has(key)));
    });
  }

  // the middle of the right-hand lane, `along` px from a towards b
  lane(a, b, along) {
    const h = this.heading(a, b);
    return add(add(this.points[a], scale(h, along)), scale(new Point(-h.y, h.x), LANE_OFFSET));
  }

  length(a, b) {
    return distance(this.points[a], this.points[b]);
  }
}
const LANE_OFFSET = 25;
// in the hand-made town: two roads that overlap without being connected, and two corners too tight
const CLOSED = [{ x: 1355, y: 6352 }, { x: 1340, y: 6133 }, { x: 1713, y: 5200 }, { x: 1254, y: 2246 }];

class Navigator {
  static AHEAD = 1400; // how far ahead (px) the route is planned: further than the rays and signs reach
  static BAY = 66; // past the middle of the bay: that's where a driver has to aim to park the whole truck in it
  static LEFT = 4; // where the wall is while it is in the left lane
  static BEHIND = 3; // road pieces kept behind the car

  // with a delivery (trucks.js) it goes to depots, otherwise just anywhere
  // `along`: where on the first piece to start (px from its start), instead of a bit before halfway
  constructor(map, roadWidth = 100, first = null, delivery = null, along = null) {
    this.delivery = delivery;
    this.lane = 0; // on a road with two lanes each way: 0 the left one, 1 the right one
    this.todo = []; // the rest of the way to the depot, after the route
    this.map = map;
    this.roadWidth = roadWidth;
    this.visits = new Map();
    // start somewhere halfway a long straight road
    const long = map.edges.filter(([x, y]) => map.length(x, y) > 400 && !map.yards.has(RoadMap.key(x, y)) && !map.closed.has(RoadMap.key(x, y)) && map.drives(x, y) && map.drives(y, x));
    let [a, b] = first || long[Math.floor(Math.random() * long.length)];
    if (!first && Math.random() < 0.5) [a, b] = [b, a];
    this.route = [a, b];
    this.at = 0; // the car is on the piece route[at] -> route[at + 1]
    this.start = { ...map.lane(a, b, along ?? map.length(a, b) * 0.4), angle: this.#angle(a, b) };
    // some road behind the car, so it never sees an open end there
    const back = map.next.get(a).filter((c) => c != b);
    back.sort((x, y) => dot(map.heading(x, a), map.heading(a, b)) < dot(map.heading(y, a), map.heading(a, b)) ? 1 : -1);
    if (back.length) {
      this.route.unshift(back[0]);
      this.at = 1;
    }
    this.#plan();
  }

  #angle(a, b) {
    const h = this.map.heading(a, b);
    return Math.atan2(-h.x, -h.y);
  }

  #plan() {
    const { map, route } = this;
    const ahead = () => {
      let d = 0;
      for (let i = this.at; i < route.length - 1; i++) d += map.length(route[i], route[i + 1]);
      return d;
    };
    while (ahead() < Navigator.AHEAD || route.length < this.at + 4) {
      const a = route[route.length - 2];
      const b = route[route.length - 1];
      if (this.delivery) {
        if (!this.todo.length) this.todo = this.delivery.plan(map, a, b) || [];
        if (this.todo.length) {
          route.push(this.todo.shift());
          continue;
        }
      }
      let exits = map.exits(a, b);
      if (!exits.length) exits = map.next.get(b).filter((c) => c != a && !map.yards.has(RoadMap.key(b, c)) && !map.closed.has(RoadMap.key(b, c)));
      if (!exits.length) exits = map.next.get(b).filter((c) => c != a && !map.yards.has(RoadMap.key(b, c)));
      if (!exits.length) exits = map.next.get(b).filter((c) => c != a);
      // random, but roads it has seen less often are more likely
      const weight = exits.map((c) => 1 / (1 + (this.visits.get(b + ">" + c) || 0)) ** 2);
      let pick = Math.random() * weight.reduce((s, w) => s + w, 0);
      let k = 0;
      while (k < exits.length - 1 && (pick -= weight[k]) > 0) k++;
      const key = b + ">" + exits[k];
      this.visits.set(key, (this.visits.get(key) || 0) + 1);
      route.push(exits[k]);
    }
    const drop = this.at - Navigator.BEHIND;
    if (drop > 0) {
      route.splice(0, drop);
      this.at -= drop;
    }
    const pieces = new Map();
    const lanes = this.#lanes();
    const wide = (i) => i >= 0 && i < route.length - 1 && map.wide.has(RoadMap.key(route[i], route[i + 1])) && lanes[i] == 1;
    // the road ahead, and a bit of the road behind: but nothing that touches the road ahead again, or a
    // junction it comes back to would have a way open that it isn't going to take
    const later = new Set(route.slice(this.at + 1));
    const behind = [];
    for (let i = this.at - 1, d = 0; i >= 0 && d < 300; d += map.length(route[i], route[i + 1]), i--) {
      if (i < this.at - 1 && (later.has(route[i]) || later.has(route[i + 1]))) break;
      behind.push(i);
    }
    for (const i of [...[...route.keys()].slice(this.at, -1), ...behind]) {
      const key = RoadMap.key(route[i], route[i + 1]);
      if (pieces.has(key)) continue;
      // in the left lane the car drives as on an ordinary road: the right lane is out of bounds
      let [p, q] = [map.points[route[i]], map.points[route[i + 1]]];
      if (wide(i)) {
        const h = map.heading(route[i], route[i + 1]);
        if (!wide(i - 1)) p = add(p, scale(h, 50));
        if (!wide(i + 1)) q = subtract(q, scale(h, 50));
      }
      pieces.set(key, { p, q, width: this.roadWidth + (wide(i) ? 100 : 0) });
    }
    const polys = [...pieces.values()].map(({ p, q, width }) => new Envelope(new Segment(new Point(p.x, p.y), new Point(q.x, q.y)), width, 10).poly);
    this.borders = Polygon.union(polys).map((s) => [s.p1, s.p2]);
  }

  // the lane for every piece of the route: turn right and you end up in the right one, left in the left one
  #lanes() {
    const { map, route, at } = this;
    const wide = (i) => map.wide.has(RoadMap.key(route[i], route[i + 1]));
    const lanes = route.map(() => this.lane);
    for (let i = at + 1; i < route.length - 1; i++) {
      lanes[i] = lanes[i - 1];
      if (map.arms.get(route[i]).length < 3) continue;
      const turn = map.turn(route[i - 1], route[i], route[i + 1]);
      lanes[i] = turn == "right" ? 1 : turn == "left" || !wide(i - 1) ? 0 : lanes[i - 1];
    }
    // the way it came
    for (let i = at - 1; i >= 0; i--) lanes[i] = lanes[i + 1];
    return lanes;
  }

  /* on a wide road: the junction ahead, how far it is, which way the car has to go there and what
     its lane allows */
  lanesAhead(car) {
    const { map, route } = this;
    if (!map.wide.has(this.piece)) return null;
    let away = -dot(subtract(car, map.points[route[this.at]]), map.heading(route[this.at], route[this.at + 1]));
    for (let i = this.at; i < route.length - 2; i++) {
      if (!map.wide.has(RoadMap.key(route[i], route[i + 1]))) return null;
      away += map.length(route[i], route[i + 1]);
      if (map.arms.get(route[i + 1]).length < 3) continue;
      const turn = map.turn(route[i], route[i + 1], route[i + 2]);
      return { i: i + 1, away, turn, allowed: map.arrows(route[i], route[i + 1])[this.lane] };
    }
    return null;
  }

  // to the other lane: a wall again, that moves over (see overtake)
  changeLane(car, lane) {
    this.shift = { lane, to: car.gone + 310, walls: [] };
    if (lane == 0) this.shift.walls = [...this.#wall(car, [50, 100], [240, 50]), ...this.#wall(car, [240, 50], [460, 50])];
    else {
      this.shift.walls = [...this.#wall(car, [-80, 50], [50, 50]), ...this.#wall(car, [50, 50], [240, 100])];
      this.lane = 1;
      this.#plan();
    }
  }

  // call every frame on a wide road
  keepLane(car) {
    const { shift } = this;
    if (shift && car.gone > shift.to) {
      this.shift = null;
      if (this.lane != shift.lane) {
        this.lane = shift.lane;
        this.#plan();
      }
    }
    // too late to change lanes: then do what the arrow says, and find another way from there
    const ahead = this.lanesAhead(car);
    if (!ahead || this.shift || ahead.away > 260 || ahead.allowed.includes(ahead.turn)) return;
    const { map, route } = this;
    const [a, b] = [route[ahead.i - 1], route[ahead.i]];
    const ways = map.exits(a, b).filter((c) => ahead.allowed.includes(map.turn(a, b, c)));
    if (!ways.length) return;
    this.missed = (this.missed || 0) + 1;
    route.splice(ahead.i + 1, Infinity, ways[Math.floor(Math.random() * ways.length)]);
    this.todo = [];
    if (this.delivery) this.delivery.replan();
    this.#plan();
  }

  // where on the route the depot is it goes to now: the piece that starts at this index, or -1
  #bay() {
    const trip = this.delivery && this.delivery.trips[0];
    if (!trip) return -1;
    const { route } = this;
    for (let i = this.at + (trip.round ? 1 : 0); i < route.length - 1; i++) if (route[i] == trip.a && route[i + 1] == trip.b) return i;
    return -1;
  }

  // how far it still is to the bay of the depot, along the road (px); null if it isn't on the route yet
  bayAway(car) {
    const i = this.#bay();
    if (i < 0) return null;
    const { map, route } = this;
    const half = map.length(route[i], route[i + 1]) / 2;
    const on = route[this.at + 1];
    const along = dot(subtract(car, map.points[route[this.at]]), map.heading(route[this.at], on));
    let away = half + (this.delivery.bay ?? Navigator.BAY) - along;
    for (let k = this.at; k < i; k++) away += map.length(route[k], route[k + 1]);
    return away;
  }

  // the points it will pass: up to the depot, or as far as is planned
  path() {
    const i = this.#bay();
    return i < 0 ? [...this.route.slice(this.at), ...this.todo] : this.route.slice(this.at, i + 2);
  }

  // the junctions around on its route, with how far along the road they are (negative: behind)
  ahead(car) {
    const { map, route } = this;
    const out = [];
    const isJunction = (i) => map.arms.get(i).length > 2 && !map.free.has(i);
    const a = route[this.at];
    const b = route[this.at + 1];
    let along = dot(subtract(car, map.points[a]), map.heading(a, b));
    let d = -along;
    for (let i = this.at; i >= 0 && d > -300; i--) {
      if (isJunction(route[i])) out.push({ j: route[i], from: route[i - 1], away: d });
      if (i > 0) d -= map.length(route[i - 1], route[i]);
    }
    out.reverse();
    d = map.length(a, b) - along;
    for (let i = this.at + 1; i < route.length && d < 600; i++) {
      if (isJunction(route[i]) && !out.some((o) => o.j == route[i])) out.push({ j: route[i], from: route[i - 1], away: d });
      if (i < route.length - 1) d += map.length(route[i], route[i + 1]);
    }
    return out;
  }

  /* which way to indicate: "left", "right" or null. On from 300 px before a junction until the
     car has turned into the new road */
  signal(car) {
    const { map, route } = this;
    const turnAt = (i) => {
      const [a, b, c] = [route[i - 1], route[i], route[i + 1]];
      if (a === undefined || c === undefined || map.arms.get(b).length < 3) return null;
      const h = map.heading(a, b);
      // the road may only bend a little further on, so look at where it goes after 120 px
      let k = i + 1;
      for (let d = map.length(b, c); d < 120 && k < route.length - 1; k++) d += map.length(route[k], route[k + 1]);
      const out = map.heading(b, route[k]);
      const bend = Math.atan2(h.x * out.y - h.y * out.x, dot(h, out)); // clockwise on screen: right
      return Math.abs(bend) < (map.free.has(b) || map.merges.has(b) ? 0.12 : 0.5) ? null : bend > 0 ? "right" : "left";
    };
    if (this.at > 0 && distance(car, map.points[route[this.at]]) < 60) {
      const now = turnAt(this.at);
      if (now) return now;
    }
    let d = distance(car, map.points[route[this.at + 1]]);
    for (let i = this.at + 1; i < route.length - 1 && d < 300; i++) {
      if (map.arms.get(route[i]).length > 2) return turnAt(i);
      d += map.length(route[i], route[i + 1]);
    }
    return null;
  }

  /* call every frame; the road borders the car's rays can see */
  update(car) {
    // on to the next piece once the car is past the point where this one ends
    for (;;) {
      const b = this.route[this.at + 1];
      const c = this.route[this.at + 2];
      const p = this.map.points[b];
      const into = normalize(add(this.map.heading(this.route[this.at], b), this.map.heading(b, c)));
      if (dot(subtract(car, p), into) < 0 || distance(car, p) > (this.map.big(b) || this.map.wide.has(this.piece) ? 170 : 90)) break;
      this.lane = this.#lanes()[this.at + 1];
      this.at++;
      const trip = this.delivery && this.delivery.trips[0];
      if (trip) trip.round = false;
      this.#plan();
    }
    if (this.shift) return [...this.borders, ...this.shift.walls];
    return this.pass ? [...this.borders, ...this.pass.walls] : this.borders;
  }

  // is the car nowhere near the road it should be on?
  lost(car) {
    const { map, route, at } = this;
    const [a, b] = [map.points[route[at]], map.points[route[at + 1]]];
    if (distance(car, a) < 200 || distance(car, b) < 200) return false;
    return new Segment(a, b).distanceToPoint(car) > 130;
  }

  // a new route from where the car is now
  relocate(car) {
    const { map } = this;
    const heading = new Point(-Math.sin(car.angle), -Math.cos(car.angle));
    let best = null;
    for (const [x, y] of map.edges) {
      for (const [a, b] of [[x, y], [y, x]]) {
        if (!map.drives(a, b) || dot(map.heading(a, b), heading) < 0.6) continue;
        const away = new Segment(map.points[a], map.points[b]).distanceToPoint(car);
        if (away < 130 && (!best || away < best.away)) best = { a, b, away };
      }
    }
    if (!best) return;
    this.relocated = (this.relocated || 0) + 1;
    const h = map.heading(best.a, best.b);
    const aside = dot(subtract(car, map.points[best.a]), new Point(-h.y, h.x));
    this.lane = map.wide.has(RoadMap.key(best.a, best.b)) && aside > 50 ? 1 : 0;
    this.route = [best.a, best.b];
    this.at = 0;
    const back = map.arms.get(best.a).find((c) => c != best.b);
    if (back !== undefined) {
      this.route.unshift(back);
      this.at = 1;
    }
    this.todo = [];
    this.pass = this.shift = null;
    if (this.delivery) this.delivery.replan();
    this.#plan();
  }

  // somewhere else to go, now (an errand, an emergency): forget the road planned ahead
  reroute() {
    this.route.splice(this.at + 2);
    this.todo = [];
    if (this.delivery) this.delivery.replan();
    this.#plan();
  }

  get nextPiece() {
    return RoadMap.key(this.route[this.at + 1], this.route[this.at + 2]);
  }

  get piece() {
    return RoadMap.key(this.route[this.at], this.route[this.at + 1]);
  }

  // how far it is along the motorway to the first place where roads join or part (0: not on the motorway)
  motorwayLeft(car) {
    const { map, route } = this;
    if (!map.motorway.has(this.piece)) return 0;
    let d = -dot(subtract(car, map.points[route[this.at]]), map.heading(route[this.at], route[this.at + 1]));
    for (let i = this.at; i < route.length - 1; i++) {
      d += map.length(route[i], route[i + 1]);
      if (map.arms.get(route[i + 1]).length != 2) return d;
    }
    // and on past what is planned
    let [a, b] = route.slice(-2);
    while (d < 4000 && map.motorway.has(RoadMap.key(a, b)) && map.arms.get(b).length == 2) {
      [a, b] = [b, map.next.get(b)[0]];
      d += map.length(a, b);
    }
    return d;
  }

  /* Overtaking. The motorway has two lanes; a car drives by the road side on its right, so a
     (virtual) wall between the lanes is enough to get it into the left one: its rays feel it. */
  #wall(car, from, to) {
    // [along, to the right of the middle of the carriageway] -> places
    const { map, route } = this;
    const place = (s, off) => {
      let left = dot(subtract(car, map.points[route[this.at]]), map.heading(route[this.at], route[this.at + 1])) + s;
      let i = this.at;
      while (i < route.length - 2 && left > map.length(route[i], route[i + 1])) left -= map.length(route[i], route[i + 1]), i++;
      return add(map.lane(route[i], route[i + 1], left), scale(new Point(-map.heading(route[i], route[i + 1]).y, map.heading(route[i], route[i + 1]).x), off - LANE_OFFSET));
    };
    const walls = [];
    for (let s = from[0]; s < to[0]; s += 60) {
      const off = (z) => lerp(from[1], to[1], Math.min(1, (z - from[0]) / (to[0] - from[0])));
      walls.push([place(s, off(s)), place(Math.min(to[0], s + 60), off(Math.min(to[0], s + 60)))]);
    }
    return walls;
  }

  overtake(car) {
    this.pass = { on: true, walls: [...this.#wall(car, [70, 50], [370, Navigator.LEFT]), ...this.#wall(car, [370, Navigator.LEFT], [900, Navigator.LEFT])], to: car.gone + 900 };
  }

  // call now and then while overtaking: the wall has to go on
  keepLeft(car) {
    const left = this.pass.to - car.gone;
    if (left > 400) return;
    this.pass.walls = [...this.pass.walls.slice(-12), ...this.#wall(car, [left, Navigator.LEFT], [left + 500, Navigator.LEFT])];
    this.pass.to += 500;
  }

  moveBack(car) {
    this.pass = { on: false, walls: [...this.#wall(car, [-80, Navigator.LEFT], [50, Navigator.LEFT]), ...this.#wall(car, [50, Navigator.LEFT], [350, 50])], to: car.gone + 420 };
  }
}
