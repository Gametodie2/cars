/* The sat nav. At every junction it picks a random way on, and closes off the other roads for the
   car's rays (as if there were a fence). It only decides WHERE to go: steering, braking and
   stopping stay up to the neural network. Dead ends are left out. */
class RoadMap {
  constructor(graph) {
    this.points = graph.points;
    const id = (p) => this.points.findIndex((q) => q.x == p.x && q.y == p.y);
    const seen = new Set(); // the map has a few roads that were drawn twice
    let edges = graph.segments
      .map((s) => [id(s.p1), id(s.p2)].sort((x, y) => x - y))
      .filter((e) => e[0] != e[1] && !seen.has(e.join()) && seen.add(e.join()));
    this.arms = RoadMap.#links(edges); // every road, dead ends too: what is at each point
    // two roads that overlap without being connected, and two corners too tight for two cars: closed
    edges = edges.filter((e) => !e.some((i) => CLOSED.some((c) => distance(c, this.points[i]) < 20)));
    for (let before = -1; before != edges.length; ) {
      before = edges.length;
      const degree = {};
      for (const i of edges.flat()) degree[i] = (degree[i] || 0) + 1;
      edges = edges.filter(([a, b]) => degree[a] > 1 && degree[b] > 1);
    }
    this.edges = edges;
    this.next = RoadMap.#links(edges); // point -> the points you can drive to from there
    this.junctions = [...this.next.keys()].filter((i) => this.next.get(i).length > 2);
  }

  static #links(edges) {
    const links = new Map();
    for (const [a, b] of edges) {
      for (const [f, t] of [[a, b], [b, a]]) {
        if (!links.has(f)) links.set(f, []);
        links.get(f).push(t);
      }
    }
    return links;
  }

  heading(a, b) {
    return normalize(subtract(this.points[b], this.points[a]));
  }

  // where you can go at b when you come from a: never back, and no hairpins
  exits(a, b) {
    const h = this.heading(a, b);
    return this.next.get(b).filter((c) => c != a && dot(h, this.heading(b, c)) > -0.5);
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
const CLOSED = [{ x: 1355, y: 6352 }, { x: 1340, y: 6133 }, { x: 1713, y: 5200 }, { x: 1254, y: 2246 }];

class Navigator {
  static AHEAD = 1000; // how far ahead (px) the route is planned: further than the rays and signs reach
  static BEHIND = 3; // road pieces kept behind the car

  constructor(map, roadWidth = 100, first = null) {
    this.map = map;
    this.roadWidth = roadWidth;
    this.visits = new Map();
    // start somewhere halfway a long straight road
    const long = map.edges.filter(([x, y]) => map.length(x, y) > 400);
    let [a, b] = first || long[Math.floor(Math.random() * long.length)];
    if (!first && Math.random() < 0.5) [a, b] = [b, a];
    this.route = [a, b];
    this.at = 0; // the car is on the piece route[at] -> route[at + 1]
    this.start = { ...map.lane(a, b, map.length(a, b) * 0.4), angle: this.#angle(a, b) };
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
      let exits = map.exits(a, b);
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
    for (let i = 0; i < route.length - 1; i++) {
      const key = [route[i], route[i + 1]].sort((x, y) => x - y).join();
      if (!pieces.has(key)) pieces.set(key, new Segment(map.points[route[i]], map.points[route[i + 1]]));
    }
    const polys = [...pieces.values()].map((s) => new Envelope(new Segment(new Point(s.p1.x, s.p1.y), new Point(s.p2.x, s.p2.y)), this.roadWidth, 10).poly);
    this.borders = Polygon.union(polys).map((s) => [s.p1, s.p2]);
  }

  // the junctions around on its route, with how far along the road they are (negative: behind)
  ahead(car) {
    const { map, route } = this;
    const out = [];
    const isJunction = (i) => map.arms.get(i).length > 2;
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
    for (let i = this.at + 1; i < route.length && d < 400; i++) {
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
      return Math.abs(bend) < 0.5 ? null : bend > 0 ? "right" : "left";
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
      if (dot(subtract(car, p), into) < 0 || distance(car, p) > 90) break;
      this.at++;
      this.#plan();
    }
    return this.borders;
  }
}
