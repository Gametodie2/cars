/* A new town on every visit. Everything follows from one number, the seed, so a town you like can be
   shared as a link (?seed=…) and comes back exactly the same.

   How it is made:
     1. a grid of junctions, shaken up a bit, with some streets left out and a corner cut off
     2. in the middle the centre: two wide avenues that cross, a park and a square
     3. the streets between junctions as smooth lines: some bend, corners are rounded
     4. a few junctions become roundabouts
     5. a motorway all the way round, with interchanges to the town, depots for the trucks along the
        edge of town and a railway between the town and the motorway
     6. houses along the streets, towers in the centre, trees in the gardens, woods in the fields
   The result looks to the rest of the code just like the hand-made town (world/saves/city.world). */

// a small, fast random number generator with a seed
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// runs fn with Math.random replaced by a seeded one, so everything it places is the same every time
function withSeed(seed, fn) {
  const was = Math.random;
  Math.random = seededRandom(seed);
  try {
    return fn();
  } finally {
    Math.random = was;
  }
}

// a line segment index: which pieces of road are near a place
class SegmentIndex {
  constructor(cell = 300) {
    this.cell = cell;
    this.cells = new Map();
    this.query = 0;
  }

  add(item, p1, p2) {
    const { cell } = this;
    Object.assign(item, { q: 0 });
    for (let x = Math.floor(Math.min(p1.x, p2.x) / cell); x <= Math.floor(Math.max(p1.x, p2.x) / cell); x++) {
      for (let y = Math.floor(Math.min(p1.y, p2.y) / cell); y <= Math.floor(Math.max(p1.y, p2.y) / cell); y++) {
        const k = x * 100003 + y;
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(item);
      }
    }
  }

  // everything that may be within r of p
  near(p, r) {
    const { cell } = this;
    const out = [];
    const q = ++this.query;
    for (let x = Math.floor((p.x - r) / cell); x <= Math.floor((p.x + r) / cell); x++) {
      for (let y = Math.floor((p.y - r) / cell); y <= Math.floor((p.y + r) / cell); y++) {
        const list = this.cells.get(x * 100003 + y);
        if (!list) continue;
        for (const item of list) {
          if (item.q == q) continue;
          item.q = q;
          out.push(item);
        }
      }
    }
    return out;
  }
}

// a nice, wavy number between 0 and 1 for every place: for woods and fields
function fieldNoise(rand) {
  const waves = Array.from({ length: 5 }, (_, i) => ({ a: rand() * 6.28, f: (0.00035 + rand() * 0.0004) * (1 + i * 0.35), p: rand() * 6.28 }));
  return (p) => {
    let v = 0;
    for (const w of waves) v += Math.sin((p.x * Math.cos(w.a) + p.y * Math.sin(w.a)) * w.f + w.p);
    return 0.5 + v / (2 * waves.length) * 1.6;
  };
}

// a give-way line: shark's teeth across the lane
class GiveWay extends Yield {
  draw(ctx) {
    const { center: c, directionVector: d, width } = this;
    const across = perpendicular(d);
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    const n = Math.round(width / 12);
    for (let k = 0; k < n; k++) {
      const off = -width / 2 + (k + 0.5) * (width / n);
      const base = add(c, scale(across, off));
      const tip = add(base, scale(d, -11));
      ctx.beginPath();
      ctx.moveTo(base.x + across.x * 4.5, base.y + across.y * 4.5);
      ctx.lineTo(base.x - across.x * 4.5, base.y - across.y * 4.5);
      ctx.lineTo(tip.x, tip.y);
      ctx.fill();
    }
  }
}

class CityGen {
  static RING = 190; // the middle of the road around a roundabout, from its centre
  static MARGIN = 1400; // from the edge of town to the middle of the motorway

  static generate(seed) {
    return new CityGen(seed).build();
  }

  constructor(seed) {
    this.seed = seed >>> 0;
    this.rand = seededRandom(this.seed);
  }

  R(a, b) {
    return a + this.rand() * (b - a);
  }

  int(a, b) {
    return a + Math.floor(this.rand() * (b - a + 1));
  }

  build() {
    const began = performance.now();
    this.world = new World(new Graph());
    this.world.closed = [];
    this.#grid();
    this.#streets();
    this.#motorway();
    this.#toGraph();
    this.#depots();
    this.#country();
    this.#railway();
    this.#roads();
    this.#buildings();
    this.#trees();
    this.#crossings();
    const w = this.world;
    w.season = ["spring", "summer", "summer", "autumn", "winter"][this.int(0, 4)];
    w.seed = this.seed;
    w.messy = !!this.messy; // a road runs across another one: main.js rather takes another town
    w.look = { ...this.look, ring: !this.arc };
    w.zoom = 2;
    w.offset = { x: -this.middle.x, y: -this.middle.y };
    w.generatedIn = Math.round(performance.now() - began);
    return w;
  }

  /* ---- 1. the grid ---- */

  #grid() {
    /* every town its own: a village or a city, square, round, an L, a cross or cut off on one side,
       neat or crooked */
    const kind = ["village", "town", "town", "city"][this.int(0, 3)];
    const C = kind == "village" ? this.int(4, 5) : kind == "city" ? this.int(8, 9) : this.int(5, 7);
    const ROWS = kind == "village" ? 4 : kind == "city" ? this.int(6, 7) : this.int(4, 6);
    const SX = this.R(1060, 1300);
    const SY = this.R(1000, 1240);
    const crooked = this.R(0.5, 1.7); // how much the streets wander
    this.look = { kind, shape: null, crooked };
    const O = { x: CityGen.MARGIN + 2600, y: CityGen.MARGIN + 2600 }; // everything on the map is positive
    const ci = Math.floor((C - 1) / 2) + (C % 2 == 0 && this.rand() < 0.5 ? 1 : 0);
    const cj = Math.floor((ROWS - 1) / 2) + (ROWS % 2 == 0 && this.rand() < 0.5 ? 1 : 0);
    this.size = { C, ROWS, SX, SY, ci, cj };
    const downtown = (i, j) => Math.abs(i - ci) <= 1 && Math.abs(j - cj) <= 1;
    const nodes = [];
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < C; i++) {
        const edge = i == 0 || j == 0 || i == C - 1 || j == ROWS - 1;
        const shake = downtown(i, j) ? 0.02 : (edge ? 0.06 : 0.13) * crooked;
        nodes.push({ i, j, x: O.x + i * SX + this.R(-shake, shake) * SX, y: O.y + j * SY + this.R(-shake, shake) * SY, id: nodes.length, edge });
      }
    }
    // a slow wave through the whole town, nothing in the middle: some towns lie along a curve
    const waves = Array.from({ length: 2 }, () => ({ k: this.R(0.6, 1.4) / Math.max(SX, SY), a: this.R(0, 6.3), b: this.R(0, 6.3), dir: this.R(0, 6.3) }));
    const amp = this.R(0, 0.22) * crooked;
    const mid0 = nodes[cj * C + ci];
    for (const n of nodes) {
      const g = Math.max(Math.abs(n.i - ci), Math.abs(n.j - cj));
      const fade = Math.max(0, Math.min(1, (g - 1) / 2)); // the centre stays as it is
      for (const w of waves) {
        const u = Math.sin((n.x - mid0.x) * w.k + w.a) * Math.cos((n.y - mid0.y) * w.k + w.b);
        n.x += Math.cos(w.dir) * u * amp * SX * fade;
        n.y += Math.sin(w.dir) * u * amp * SY * fade;
      }
    }
    const node = (i, j) => (i >= 0 && j >= 0 && i < C && j < ROWS ? nodes[j * C + i] : null);
    const edges = [];
    const link = (a, b, kind = "road") => {
      const e = { a, b, kind, keep: false };
      edges.push(e);
      return e;
    };
    for (const n of nodes) {
      if (node(n.i + 1, n.j)) link(n, node(n.i + 1, n.j));
      if (node(n.i, n.j + 1)) link(n, node(n.i, n.j + 1));
    }
    const find = (p, q) => edges.find((e) => (e.a == p && e.b == q) || (e.a == q && e.b == p));
    const c = node(ci, cj);
    this.hub = c;
    // the centre: two wide avenues that cross, the park to the south-east, the square to the north-west
    for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const e = find(c, node(ci + di, cj + dj));
      if (e) Object.assign(e, { kind: "wide", keep: true, straight: true });
    }
    const block = (i, j) => [node(i, j), node(i + 1, j), node(i + 1, j + 1), node(i, j + 1)];
    // the park in one of the four blocks round the middle, the square across from it
    const [pi, pj] = [this.int(-1, 0), this.int(-1, 0)];
    this.parkBlock = block(ci + pi, cj + pj);
    this.plazaBlock = block(ci - 1 - pi, cj - 1 - pj);
    for (const b of [this.parkBlock, this.plazaBlock]) {
      b.forEach((p, k) => {
        const e = find(p, b[(k + 1) % 4]);
        if (e) Object.assign(e, { keep: true, straight: true });
      });
    }
    // a corner of town that was never built
    const corners = [[0, 0], [C - 1, 0], [C - 1, ROWS - 1], [0, ROWS - 1]];
    const shapes = ["square", "round", "L", "cross", "cut", "ragged"];
    const shape = shapes[this.int(0, shapes.length - 1)];
    this.look.shape = shape;
    const gone = new Set();
    const [qi, qj] = corners[this.int(0, 3)];
    const fromCorner = (n) => Math.max(Math.abs(n.i - qi), Math.abs(n.j - qj)); // in steps
    const slope = this.rand() < 0.5;
    for (const n of nodes) {
      if (downtown(n.i, n.j)) continue;
      const u = (n.i - (C - 1) / 2) / ((C - 1) / 2);
      const v = (n.j - (ROWS - 1) / 2) / ((ROWS - 1) / 2);
      const out =
        shape == "round" ? u * u + v * v > 1.25 :
        shape == "L" ? Math.abs(n.i - qi) < Math.floor(C / 2) - 1 + (C > 6 ? 1 : 0) && Math.abs(n.j - qj) < Math.floor(ROWS / 2) - 1 + (ROWS > 5 ? 1 : 0) && fromCorner(n) < 3 :
        shape == "cross" ? (Math.abs(u) > 0.6 && Math.abs(v) > 0.6) :
        shape == "cut" ? (slope ? (n.i - qi) * (qi ? -1 : 1) + (n.j - qj) * (qj ? -1 : 1) < Math.min(C, ROWS) / 2 - 0.5 : false) :
        shape == "ragged" ? n.edge && this.rand() < 0.35 :
        false;
      if (out) gone.add(n);
    }
    if (shape == "square" && this.rand() < 0.75) {
      gone.add(node(qi, qj));
      if (this.rand() < 0.5) gone.add(this.rand() < 0.5 ? node(qi == 0 ? 1 : qi - 1, qj) : node(qi, qj == 0 ? 1 : qj - 1));
    }
    // nothing left hanging: a junction with only one street goes too
    for (let again = true; again; ) {
      again = false;
      const left = edges.filter((e) => !gone.has(e.a) && !gone.has(e.b));
      for (const n of nodes) {
        if (gone.has(n) || downtown(n.i, n.j)) continue;
        if (left.filter((e) => e.a == n || e.b == n).length < 2) gone.add(n), (again = true);
      }
    }
    // the edge of town is where a neighbour is missing
    const edgeOf = () => {
      for (const n of nodes) n.edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => !node(n.i + di, n.j + dj) || gone.has(node(n.i + di, n.j + dj)));
    };
    edgeOf();
    let alive = edges.filter((e) => !gone.has(e.a) && !gone.has(e.b));
    // some streets were never built: bigger blocks. Never so that a junction ends up a dead end
    const degree = (n, list) => list.filter((e) => e.a == n || e.b == n).length;
    const connected = (list) => {
      const live = new Set(list.flatMap((e) => [e.a, e.b]));
      const start = [...live][0];
      const seen = new Set([start]);
      const todo = [start];
      while (todo.length) {
        const n = todo.pop();
        for (const e of list) {
          const o = e.a == n ? e.b : e.b == n ? e.a : null;
          if (o && !seen.has(o)) seen.add(o), todo.push(o);
        }
      }
      return seen.size == live.size;
    };
    if (!connected(alive)) {
      // the shape cut the town in two: then a plain one
      gone.clear();
      this.look.shape = "square";
      edgeOf();
      alive = [...edges];
    }
    const order = alive.filter((e) => !e.keep).sort(() => this.rand() - 0.5);
    let remove = Math.round(alive.length * this.R(0.06, 0.22));
    for (const e of order) {
      if (!remove) break;
      const rest = alive.filter((o) => o != e);
      if (degree(e.a, rest) < 2 || degree(e.b, rest) < 2 || !connected(rest)) continue;
      // no two corners next to each other: a node that would be left with two streets at right
      // angles gets a rounded corner, but not too many of them
      if ((degree(e.a, rest) == 2 && e.a.edge) || (degree(e.b, rest) == 2 && e.b.edge)) continue;
      alive = rest;
      remove--;
    }
    this.nodes = nodes.filter((n) => !gone.has(n) && degree(n, alive) > 0);
    this.edges = alive;
    const xs = this.nodes.map((n) => n.x);
    const ys = this.nodes.map((n) => n.y);
    this.box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    this.middle = new Point((this.box.x0 + this.box.x1) / 2, (this.box.y0 + this.box.y1) / 2);
    // the town's own roundabouts: junctions away from the centre and from each other
    const arms = (n) => this.edges.filter((e) => e.a == n || e.b == n);
    const candidates = this.nodes.filter((n) => !downtown(n.i, n.j) && arms(n).length >= 3 && arms(n).every((e) => e.kind == "road"));
    candidates.sort(() => this.rand() - 0.5);
    this.roundabouts = [];
    const want = this.int(kind == "village" ? 0 : 1, kind == "city" ? 5 : 3);
    for (const n of candidates) {
      if (this.roundabouts.length >= want) break;
      if (this.roundabouts.some((r) => Math.abs(r.i - n.i) + Math.abs(r.j - n.j) < 2)) continue;
      this.roundabouts.push(n);
    }
    for (const r of this.roundabouts) for (const e of arms(r)) e.toRing = true;
  }

  /* ---- 2. the streets: smooth lines from junction to junction ---- */

  #streets() {
    const arms = new Map(this.nodes.map((n) => [n, []]));
    for (const e of this.edges) arms.get(e.a).push(e), arms.get(e.b).push(e);
    this.arms = arms;
    const isEnd = (n) => arms.get(n).length != 2 || this.roundabouts.includes(n);
    const used = new Set();
    const streets = [];
    // walk from every junction along each of its streets, through the bends, to the next junction
    for (const start of this.nodes.filter(isEnd)) {
      for (const first of arms.get(start)) {
        if (used.has(first)) continue;
        const nodes = [start];
        const edges = [];
        let e = first;
        let n = start;
        for (;;) {
          used.add(e);
          edges.push(e);
          n = e.a == n ? e.b : e.a;
          nodes.push(n);
          if (isEnd(n)) break;
          e = arms.get(n).find((o) => o != e);
          if (!e || used.has(e)) break;
        }
        streets.push({ nodes, edges, kind: edges.some((x) => x.kind == "wide") ? "wide" : "road", straight: edges.some((x) => x.straight) });
      }
    }
    // the shape of each: a bend in some, and rounded corners where it turns
    for (const s of streets) {
      let pts = [new Point(s.nodes[0].x, s.nodes[0].y)];
      s.edges.forEach((e, k) => {
        const [p, q] = [s.nodes[k], s.nodes[k + 1]];
        const len = distance(p, q);
        const bend = !e.straight && !e.depot && this.rand() < 0.45 ? this.R(-0.07, 0.07) * len : 0;
        const h = normalize(subtract(q, p));
        const n = new Point(-h.y, h.x);
        const pieces = bend ? Math.max(3, Math.round(len / 200)) : 1;
        for (let t = 1; t <= pieces; t++) {
          const u = t / pieces;
          pts.push(add(lerp2D(p, q, u), scale(n, bend * Math.sin(Math.PI * u))));
        }
      });
      s.points = CityGen.#round(pts, 300);
    }
    this.streets = streets;
  }

  // rounds every corner of a line where it turns more than a little: an arc of (at most) radius r
  static #round(pts, r) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, b, c] = [out[out.length - 1], pts[i], pts[i + 1]];
      const h1 = normalize(subtract(b, a));
      const h2 = normalize(subtract(c, b));
      const turn = Math.acos(Math.max(-1, Math.min(1, dot(h1, h2))));
      if (turn < 0.22) {
        out.push(b);
        continue;
      }
      const cut = Math.min(r * Math.tan(turn / 2), distance(a, b) * 0.45, distance(b, c) * 0.45);
      const from = subtract(b, scale(h1, cut));
      const to = add(b, scale(h2, cut));
      const n = Math.max(3, Math.ceil(turn / 0.2));
      // a quadratic curve through the corner: close enough to an arc, and smooth
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        out.push(lerp2D(lerp2D(from, b, t), lerp2D(b, to, t), t));
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  /* ---- 3. the motorway all the way round, and where the town joins it ---- */

  #motorway() {
    const { box } = this;
    const M = CityGen.MARGIN;
    const c = this.middle;
    const rx = (box.x1 - box.x0) / 2 + M;
    const ry = (box.y1 - box.y0) / 2 + M;
    // a rounded rectangle, a little wobbly: clockwise on screen, so the town is on the right
    const knots = [];
    const N = 16;
    this.square ??= this.R(0.35, 0.75); // from almost a rectangle to almost an oval
    this.wobble ??= this.R(0.5, 2.5);
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const [cx, cy] = [Math.cos(a), Math.sin(a)];
      const f = (v) => Math.sign(v) * Math.abs(v) ** this.square;
      const wob = 1 + this.R(-0.03, 0.04) * this.wobble;
      knots.push(new Point(c.x + rx * f(cx) * wob, c.y + ry * f(cy) * wob));
    }
    const line = [];
    for (let i = 0; i < N; i++) {
      const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((d) => knots[(i + d + N) % N]);
      const n = Math.ceil(distance(p1, p2) / 5);
      for (let j = 0; j < n; j++) {
        const u = j / n;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
        line.push(new Point(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y)));
      }
    }
    const L = line.length;
    const marks = [0];
    for (let i = 1; i <= L; i++) marks.push(marks[i - 1] + distance(line[i - 1], line[i % L]));
    const total = marks[L];
    const spot = (s, off) => {
      s = ((s % total) + total) % total;
      let lo = 0;
      let hi = L - 1;
      while (lo < hi) {
        const m = (lo + hi + 1) >> 1;
        if (marks[m] <= s) lo = m;
        else hi = m - 1;
      }
      const k = (s - marks[lo]) / (marks[lo + 1] - marks[lo] || 1);
      const p = lerp2D(line[lo], line[(lo + 1) % L], k);
      const h = normalize(subtract(line[(lo + 4) % L], line[(lo - 4 + L) % L]));
      return new Point(p.x - h.y * off, p.y + h.x * off);
    };
    const where = (p) => marks[line.reduce((b, q, i) => (distance(q, p) < distance(line[b], p) ? i : b), 0)];
    this.motorwayLine = line;
    this.spot = spot;

    // the interchanges: from a junction at the edge of town straight on, outwards
    const outward = [];
    for (const n of this.nodes) {
      const arms = this.arms.get(n);
      if (!n.edge || arms.length != 3 || this.roundabouts.includes(n)) continue;
      const inner = arms.find((e) => !(e.a.edge && e.b.edge));
      if (!inner) continue;
      const from = inner.a == n ? inner.b : inner.a;
      outward.push({ n, h: normalize(subtract(n, from)) });
    }
    outward.sort(() => this.rand() - 0.5);
    const chosen = [];
    const want = this.int(2, 3);
    for (const o of outward) {
      if (chosen.length >= want) break;
      const a = Math.atan2(o.n.y - c.y, o.n.x - c.x);
      if (chosen.some((x) => Math.abs(Math.atan2(Math.sin(a - x.a), Math.cos(a - x.a))) < (Math.PI * 2) / 3 - 0.3)) continue;
      chosen.push({ ...o, a });
    }
    this.interchanges = chosen.map((o) => {
      // where the motorway is straight out from that junction
      let s = where(add(o.n, scale(o.h, M)));
      const K1 = spot(s, 430);
      return { ...o, s, K1 };
    });
    // they must not be close to each other along the motorway
    this.interchanges = this.interchanges.filter((x, i, all) => all.slice(0, i).every((y) => Math.min(Math.abs(x.s - y.s), total - Math.abs(x.s - y.s)) > 3000));
    this.total = total;
    /* not every town has a motorway all the way round: most have one along a part of it, that
       ends in an ordinary road into town at both ends (cars turn there, like anywhere in town) */
    this.arc = null;
    if (this.rand() < 0.85) {
      // along one side of town, or round a corner: try a few places until one has a way in
      for (let tries = 0; tries < 12 && !this.arc; tries++) {
        const len = total * this.R(0.2, 0.42);
        const s0 = this.R(0, total);
        const along = (x) => (((x - s0) % total) + total) % total; // how far past the start
        const inside = this.interchanges.filter((x) => along(x.s) > 1400 && along(x.s) < len - 1400);
        if (inside.length) {
          this.interchanges = inside;
          this.arc = { s0, len, along };
        }
      }
    }
  }

  /* ---- 4. everything into the world's graph ---- */

  #toGraph() {
    const { graph } = this.world;
    const byPlace = new Map();
    const point = (p) => {
      const x = Math.round(p.x * 100) / 100;
      const y = Math.round(p.y * 100) / 100;
      const k = x + "," + y;
      if (!byPlace.has(k)) {
        const q = new Point(x, y);
        byPlace.set(k, q);
        graph.points.push(q);
      }
      return byPlace.get(k);
    };
    this.point = point;
    const kinds = { motorway: [], ramp: [], bridge: [], yard: [], wide: [], country: [] };
    const oneWay = [];
    this.kinds = kinds;
    this.oneWay = oneWay;
    const road = (pts, kind, single = false) => {
      const list = pts.map(point);
      const out = [];
      for (let i = 0; i < list.length - 1; i++) {
        if (list[i] == list[i + 1]) continue;
        const s = new Segment(list[i], list[i + 1]);
        s.kind = kind;
        graph.segments.push(s);
        out.push(s);
        if (kinds[kind]) kinds[kind].push(s);
        if (single) oneWay.push(s);
      }
      return out;
    };
    this.road = road;

    // the roundabouts: every street that comes to one ends at the ring, straight towards its middle
    const RING = CityGen.RING;
    this.rings = [];
    for (const r of this.roundabouts) {
      const angles = [];
      for (const s of this.streets) {
        for (const end of [0, 1]) {
          if ((end ? s.nodes[s.nodes.length - 1] : s.nodes[0]) != r) continue;
          let pts = end ? [...s.points].reverse() : s.points; // from the roundabout outwards
          while (pts.length > 2 && distance(pts[1], r) < RING + 160) pts = pts.slice(1);
          const a = Math.atan2(pts[1].y - r.y, pts[1].x - r.x);
          pts = [new Point(r.x + Math.cos(a) * RING, r.y + Math.sin(a) * RING), ...pts.slice(1)];
          angles.push(a);
          s.points = end ? pts.reverse() : pts;
        }
      }
      // and the ring itself, a point at least every 18 degrees
      const all = [...angles].sort((a, b) => a - b);
      const ring = [];
      all.forEach((a, k) => {
        const next = k + 1 < all.length ? all[k + 1] : all[0] + Math.PI * 2;
        const n = Math.max(1, Math.ceil((next - a) / 0.32));
        for (let t = 0; t < n; t++) ring.push(a + ((next - a) * t) / n);
      });
      const pts = ring.map((a) => point(new Point(r.x + Math.cos(a) * RING, r.y + Math.sin(a) * RING)));
      // anticlockwise on screen: in right-hand traffic you go round to the right of the island
      for (let k = 0; k < pts.length; k++) road([pts[(k + 1) % pts.length], pts[k]], "road", true);
      this.rings.push({ x: r.x, y: r.y, r: RING, entries: angles.map((a) => point(new Point(r.x + Math.cos(a) * RING, r.y + Math.sin(a) * RING))) });
    }
    for (const s of this.streets) s.segments = road(s.points, s.kind);

    /* the motorway: two carriageways, two lanes each, round and round */
    const { spot, total } = this;
    const HALF = 78;
    const IN = 900;
    const exits = this.interchanges.flatMap(({ s }) => [s - IN, s + IN].map((x) => ((x % total) + total) % total));
    const stops = [];
    for (let s = 0; s < total - 75; s += 150) if (exits.every((e) => Math.abs(e - s) > 80 && Math.abs(e - s) < total - 80)) stops.push(s);
    const arc = this.arc;
    const TAPER = 360; // where the two carriageways come together at an end
    // round the whole town, or only along the arc, in the order you drive it
    let cuts = [...stops, ...exits];
    if (arc) cuts = cuts.filter((s) => arc.along(s) > TAPER && arc.along(s) < arc.len - TAPER).sort((a, b) => arc.along(a) - arc.along(b));
    else cuts.sort((a, b) => a - b);
    const ends = arc ? [point(spot(arc.s0, 0)), point(spot(arc.s0 + arc.len, 0))] : [];
    const carriageway = (side) => {
      const found = new Map();
      const pts = cuts.map((s) => {
        const p = point(spot(s, side * HALF));
        if (exits.includes(s)) found.set(Math.round(s), p);
        return p;
      });
      const all = arc ? [ends[0], ...pts, ends[1]] : [...pts, pts[0]];
      road(side > 0 ? all : all.reverse(), "motorway", true);
      return (s) => found.get(Math.round(((s % total) + total) % total));
    };
    const inner = carriageway(1); // on the side of the town, the way the line goes
    const outer = carriageway(-1);
    const RAMP = [[-800, 88], [-700, 108], [-600, 138], [-500, 180], [-400, 234], [-310, 293], [-230, 348], [-150, 394], [-75, 422]];
    const down = [...RAMP].reverse().map(([u, v]) => [-u, v]);
    for (const x of this.interchanges) {
      const { s } = x;
      const K1 = point(x.K1);
      const K2 = point(spot(s, -430));
      const b1 = point(spot(s, 200));
      const b2 = point(spot(s, -200));
      // to the town: straight on from the junction at the edge
      const from = x.n;
      const len = distance(from, K1);
      const mid = Math.max(1, Math.round(len / 260));
      road(Array.from({ length: mid + 1 }, (_, k) => lerp2D(from, K1, k / mid)), "road");
      road([K1, b1], "road");
      road([b1, b2], "bridge");
      road([b2, K2], "road");
      const make = (side) => (list) => list.map(([u, v]) => spot(s + side * u, side * v));
      const [near, far] = [make(1), make(-1)];
      road([inner(s - IN), ...near(RAMP), K1], "ramp", true);
      road([K1, ...near(down), inner(s + IN)], "ramp", true);
      road([outer(s + IN), ...far(RAMP), K2], "ramp", true);
      road([K2, ...far(down), outer(s - IN)], "ramp", true);
      x.connector = [from, K1];
    }
    // at each end of the arc: an ordinary road to the nearest corner of town that has room, and
    // that gets there without crossing another road
    this.motorwayEndPoints = ends;
    const taken = new Set([...this.interchanges.map((x) => x.n), ...this.roundabouts]);
    ends.forEach((e, k) => {
      // straight on from the motorway first, then round in a smooth bend to the town
      const s = k ? arc.s0 + arc.len : arc.s0;
      const h = normalize(subtract(spot(s, 0), spot(s + (k ? -60 : 60), 0)));
      const curve = (n, far = 0.55) => {
        const len = distance(e, n);
        const c = add(e, scale(h, Math.min(1600 * far, len * far)));
        const steps = Math.max(6, Math.round(len / 110));
        return Array.from({ length: steps + 1 }, (_, t) => lerp2D(lerp2D(e, c, t / steps), lerp2D(c, n, t / steps), t / steps));
      };
      const all = this.#gates(170, false);
      const free = all.filter((g) => ![...taken].some((n) => distance(n, g.p) < 300));
      const near = (free.length ? free : all.length ? all : this.nodes.filter((n) => n.edge && this.arms.get(n).length > 2).map((n) => ({ p: point(n) })))
        .map((g) => ({ ...g, cost: distance(g.p, e) - dot(subtract(g.p, e), h) * 0.6 })) // ahead is better
        .sort((a, b) => a.cost - b.cost);
      // (no road across another one, and not right along one either)
      const clear = ({ p, split }, room, far) => {
        const pts = curve(p, far);
        return pts.slice(1).every((q, i) =>
          graph.segments.every((g) => {
            if (g == split || g.p1 == e || g.p2 == e) return true;
            if (distance(g.p1, p) < 0.1 || distance(g.p2, p) < 0.1) return true;
            return !getIntersection(pts[i], q, g.p1, g.p2) && (distance(q, p) < 260 || distance(q, e) < 500 || g.distanceToPoint(q) > room);
          })
        );
      };
      let [g, far] = [null, 0.55];
      for (const room of [170, 0]) for (const f of [0.55, 0.3, 0.85, 0.12]) if (!g && (g = near.find((g) => clear(g, room, f)))) far = f;
      if (!g) [g, this.messy] = [near[0], true];
      taken.add(g.p);
      const line = curve(g.p, far);
      this.#cut([g]);
      road(line, "road");
    });
  }

  /* ---- 5. depots along the edge of town ---- */

  #depots() {
    const { graph } = this.world;
    const NAMES = ["North", "Mill", "Harbour", "East", "Quarry", "West", "Orchard", "South"];
    const names = [...NAMES].sort(() => this.rand() - 0.5);
    this.depots = [];
    const point = (p) => this.point(p);
    // a long straight street at the edge of town, with nothing in the way on the outside
    this.mall = null;
    const straight = this.streets.filter((s) => s.kind == "road" && s.points.length == 2);
    const candidates = straight.filter((s) => s.nodes.every((n) => n.edge));
    candidates.sort(() => this.rand() - 0.5);
    // first a place for the shopping centre with its car park (it needs the most room), then the depots
    // (if the edge has no room for the shops, a straight street further in may have it, on either side)
    const inner = straight.filter((s) => !candidates.includes(s)).sort(() => this.rand() - 0.5);
    const tries = [
      ...candidates.map((s) => [s, true, 1]),
      ...[1, -1].flatMap((side) => inner.map((s) => [s, true, side])),
      ...candidates.map((s) => [s, false, 1]),
    ];
    for (const [s, big, side] of tries) {
      if (this.depots.length >= 4) break;
      if (s.points.length != 2 || (big && this.mall)) continue;
      const [p, q] = s.points;
      const len = distance(p, q);
      if (len < 820) continue;
      const seg = s.segments[0];
      if (!seg || graph.segments.indexOf(seg) < 0) continue;
      const h = normalize(subtract(q, p));
      let n = new Point(-h.y, h.x);
      const mid = average(p, q);
      if (dot(n, subtract(mid, this.middle)) < 0) n = scale(n, -1); // away from the middle of town
      n = scale(n, side);
      const place = (u, v) => add(add(mid, scale(h, u)), scale(n, v));
      const yard = (big ? [[-245, 100], [245, 100], [245, 580], [-245, 580]] : [[-235, 180], [235, 180], [235, 470], [-235, 470]]).map(([u, v]) => place(u, v));
      const yardPoly = new Polygon(yard);
      const roomy = graph.segments.every((g) => g == seg || g.distanceToPoint(place(0, big ? 400 : 330)) > (big ? 340 : 420)) &&
        yard.every((c) => graph.segments.every((g) => g == seg || g.distanceToPoint(c) > 160)) &&
        [...this.depots, ...(this.mall ? [this.mall] : [])].every((d) => distance(d.door, place(0, 305)) > 1500) &&
        !this.rings.some((r) => yardPoly.distanceToPoint(new Point(r.x, r.y)) < 500);
      if (!roomy) continue;
      // the street in three, the middle part next to the yard
      const A = point(place(-335, 0));
      const B = point(place(335, 0));
      graph.segments.splice(graph.segments.indexOf(seg), 1);
      const parts = [[seg.p1, A], [A, B], [B, seg.p2]].map(([x, y]) => {
        const t = new Segment(x, y);
        t.kind = "road";
        graph.segments.push(t);
        return t;
      });
      s.segments = parts;
      s.points = [seg.p1, A, B, seg.p2];
      const P = point(place(-150, 235));
      const Q = point(place(150, 235));
      this.road([A, place(-272, 95), place(-222, 175), P, Q, place(222, 175), place(272, 95), B], "yard");
      if (big) {
        const bay = (u, v, k) => ({ ...place(u, v), angle: Math.atan2(-n.x * k, -n.y * k), along: u + 150 }); // along: from P
        const bays = [];
        for (let u = -140; u <= 140; u += 40) {
          bays.push(bay(u, 345, 1)); // by the shop
          if (Math.abs(u) < 130) bays.push(bay(u, 125, -1)); // and by the street
        }
        this.mall = { p: P, q: Q, base: [[-200, 400], [200, 400], [200, 560], [-200, 560]].map(([u, v]) => place(u, v)), yard, door: place(0, 398), out: n, bays };
        continue;
      }
      const base = [[-160, 305], [160, 305], [160, 435], [-160, 435]].map(([u, v]) => place(u, v));
      this.depots.push({ name: names[this.depots.length], p: P, q: Q, base, yard, door: place(0, 305), out: n });
    }
  }

  /* ---- 5b. a country road: out of town, along the fields and back. The farms stand along it (farms.js) ---- */

  /* where a new road can begin: free junctions at the edge of town, and places halfway along straight
     streets there (`every`: one every so many px, instead of only in the middle) */
  #gates(every = 0, out = true) {
    const { graph } = this.world;
    const at = new Map(); // point of the graph -> its pieces of road
    for (const s of graph.segments) for (const p of [s.p1, s.p2]) at.set(p, [...(at.get(p) || []), s]);
    const ends = this.nodes
      .filter((n) => n.edge && !this.roundabouts.includes(n))
      .map((n) => ({ n, p: this.point(n) }))
      .filter(({ p }) => at.has(p) && at.get(p).length < 4 && at.get(p).every((s) => s.kind == "road"));
    // or halfway along a straight street at the edge: a new junction there
    for (const t of this.streets) {
      if (t.kind != "road" || !t.nodes.every((n) => n.edge)) continue;
      // in a bend: at one of its points
      const [p0, p1] = [t.points[0], t.points.at(-1)];
      for (const g of t.segments) {
        const p = g.p2;
        if (graph.segments.includes(g) && at.get(p).length == 2 && distance(p, p0) > 330 && distance(p, p1) > 330) ends.push({ p });
      }
      for (const g of t.segments) {
        const len = g.length();
        if (!graph.segments.includes(g) || g.kind != "road" || len <= 720) continue;
        const n = every ? Math.floor((len - 640) / every) : 0;
        for (let k = -n / 2; k <= n / 2; k++) ends.push({ split: g, p: lerp2D(g.p1, g.p2, 0.5 + (k * every) / len) });
      }
    }
    if (!out) return ends;
    // the ones where you can leave the town this way
    return (out) =>
      ends.filter(({ p, split }) => (split ? [split.directionVector(), scale(split.directionVector(), -1)] : at.get(p).map((s) => normalize(subtract(s.p1 == p ? s.p2 : s.p1, p)))).every((h) => dot(h, out) < 0.5));
  }

  // cuts the streets where the new road begins and ends
  #cut(gates) {
    const { graph } = this.world;
    for (const g of gates) {
      let { split } = g;
      if (!split) continue;
      // (cut before, for the other end? Then the half it is on)
      if (!graph.segments.includes(split)) split = this.streets.flatMap((s) => s.segments).find((s) => s.distanceToPoint(g.p) < 1);
      graph.segments.splice(graph.segments.indexOf(split), 1);
      const m = this.point(g.p);
      const parts = [[split.p1, m], [m, split.p2]].map(([x, y]) => Object.assign(new Segment(x, y), { kind: "road" }));
      graph.segments.push(...parts);
      const street = this.streets.find((s) => s.segments.includes(split));
      street.segments.splice(street.segments.indexOf(split), 1, ...parts);
    }
  }

  // the roads so far, to look up quickly what is close to a place
  #near() {
    const idx = new SegmentIndex(400);
    for (const s of this.world.graph.segments) idx.add({ s }, s.p1, s.p2);
    return (p, r) => idx.near(p, r).map((o) => o.s);
  }

  // not every place to begin: there are too many pairs to try otherwise
  static #thin(gates, room) {
    const out = [];
    for (const g of gates) if (out.every((o) => distance(o.p ?? o.from, g.p ?? g.from) > room)) out.push(g);
    return out;
  }

  #country() {
    const { graph } = this.world;
    const close = this.#near();
    const { box } = this;
    const yards = [...this.depots, ...(this.mall ? [this.mall] : [])].map((d) => new Polygon(d.yard));
    const leaves = this.#gates();
    const SIDES = [new Point(0, -1), new Point(1, 0), new Point(0, 1), new Point(-1, 0)];
    const edge = (out) => (out.x ? (out.x > 0 ? box.x1 : -box.x0) : out.y > 0 ? box.y1 : -box.y0); // how far the town goes on this side
    // where you can leave the town on this side
    const gates = SIDES.map((out) => CityGen.#thin(leaves(out), 420));
    const tries = [];
    const level = (p, out, top) => add(p, scale(out, top - dot(p, out)));
    SIDES.forEach((out, i) => {
      const along = new Point(-out.y, out.x);
      for (const far of [2100, 1750, 1400, 1050, 800]) {
        const top = edge(out) + far;
        for (const a of gates[i]) {
          // out and back on the same side
          for (const b of gates[i]) {
            const wide = dot(subtract(b.p, a.p), along);
            if (wide < 1300 || wide > 5200) continue;
            const [c, d] = [level(a.p, out, top), level(b.p, out, top)];
            for (const k of [0, 350]) {
              const [c1, d1] = [add(c, scale(along, -k)), add(d, scale(along, k))];
              tries.push({ a, b, line: [c1, add(average(c1, d1), scale(out, this.R(-130, 130))), d1], score: far + Math.min(wide, 3200) * 0.7 + this.rand() * 700 - k });
            }
          }
          // or round a corner of town
          const next = SIDES[(i + 1) % 4];
          for (const b of gates[(i + 1) % 4]) {
            const c = level(a.p, out, top);
            const d = level(b.p, next, edge(next) + far);
            const corner = level(c, next, edge(next) + far);
            if (distance(c, corner) < 900 || distance(d, corner) < 900) continue;
            tries.push({ a, b, line: [c, corner, d], score: far + 900 + this.rand() * 700 - (distance(c, corner) + distance(d, corner)) * 0.2 });
          }
        }
      }
    });
    tries.sort((x, y) => y.score - x.score);
    this.countryside = null;
    for (const t of tries) {
      const [a, b] = [t.a.p, t.b.p];
      const line = CityGen.#round([a, ...t.line, b], 520);
      const clear = line.slice(1).every((q, i) => {
        const p = line[i];
        const n = Math.ceil(distance(p, q) / 50);
        for (let k = 0; k <= n; k++) {
          const t = lerp2D(p, q, k / n);
          const near = Math.min(distance(t, a), distance(t, b));
          if (near < 320) continue;
          if (close(t, 400).some((s) => s.distanceToPoint(t) < (["motorway", "ramp", "bridge"].includes(s.kind) ? 400 : near < 900 ? 220 : 300))) return false;
          if (yards.some((y) => y.containsPoint(t) || y.distanceToPoint(t) < 120)) return false;
        }
        return true;
      });
      if (!clear) continue;
      this.#cut([t.a, t.b]);
      this.road(line, "country");
      this.countryside = { line };
      return;
    }
  }

  /* ---- 6. the railway: from a station in a street at the edge of town, out through the fields, to
     a station in another street ---- */

  static STATION = 275; // from the middle of the street to the end of the track: the station is in between

  #railway() {
    const { box } = this;
    const { graph } = this.world;
    const { STATION } = CityGen;
    this.rails = null;
    const yards = [...this.depots, ...(this.mall ? [this.mall] : [])].map((d) => new Polygon(d.yard));
    const SIDES = [new Point(0, -1), new Point(1, 0), new Point(0, 1), new Point(-1, 0)];
    const edge = (out) => (out.x ? (out.x > 0 ? box.x1 : -box.x0) : out.y > 0 ? box.y1 : -box.y0);
    const level = (p, out, top) => add(p, scale(out, top - dot(p, out)));
    const arms = new Map();
    for (const s of graph.segments) for (const p of [s.p1, s.p2]) arms.set(p, (arms.get(p) || 0) + 1);
    // where the track can come in: straight up to a straight street, with nothing in the way
    const leaves = this.#gates(180);
    const close = this.#near();
    const gates = SIDES.map((out) => CityGen.#thin(
      leaves(out)
        .filter((g) => g.split)
        .map(({ split, p }) => {
          let n = split.directionVector();
          n = new Point(-n.y, n.x);
          if (dot(n, out) < 0) n = scale(n, -1);
          return { split, n, from: add(p, scale(n, STATION)), to: add(p, scale(n, STATION + 1050)) };
        })
        .filter(({ split, n, from, to }) => {
          if (dot(n, out) < 0.85) return false;
          for (let k = 0; k <= 22; k++) {
            const q = lerp2D(from, to, k / 22);
            if (close(q, 190).some((s) => s != split && s.distanceToPoint(q) < 190)) return false;
            if (yards.some((y) => y.containsPoint(q) || y.distanceToPoint(q) < 230)) return false;
          }
          return true;
        }), 500)
    );
    const tries = [];
    SIDES.forEach((out, i) => {
      const along = new Point(-out.y, out.x);
      const next = SIDES[(i + 1) % 4];
      for (const far of [1900, 2300, 2700]) {
        const top = edge(out) + far;
        for (const a of gates[i]) {
          for (const b of gates[i]) {
            const wide = dot(subtract(b.from, a.from), along);
            if (wide > 1500) tries.push({ a, b, line: [level(a.to, out, top), level(b.to, out, top)], cost: far * 0.5 + Math.abs(wide - 3500) * 0.5 + this.rand() * 900 });
          }
          for (const b of gates[(i + 1) % 4]) {
            const c = level(a.to, out, top);
            const d = level(b.to, next, edge(next) + far);
            const corner = level(c, next, edge(next) + far);
            if (distance(c, corner) > 900 && distance(d, corner) > 900) tries.push({ a, b, line: [c, corner, d], cost: far * 0.5 + this.rand() * 900 });
          }
        }
      }
    });
    // or to another town: into a tunnel in a hill, far out in the fields
    for (const a of gates.flat()) {
      for (const far of [3000, 2300]) {
        for (const side of [0, -1200, 1200]) {
          const n = new Point(-a.n.y, a.n.x);
          const tip = add(add(a.to, scale(a.n, far)), scale(n, side));
          tries.push({ a, b: null, line: [add(a.to, scale(a.n, far * 0.45)), tip, add(tip, scale(a.n, 900))], cost: 9000 - far + this.rand() * 900 });
        }
      }
    }
    tries.sort((x, y) => x.cost - y.cost);
    for (const { a, b, line } of tries) {
      const curve = CityGen.#round([a.from, a.to, ...line, ...(b ? [b.to, b.from] : [])], 700);
      const rails = [curve[0]];
      for (let i = 1, left = 0; i < curve.length; i++) {
        const [p, q] = [curve[i - 1], curve[i]];
        const d = distance(p, q);
        let at = 20 - left;
        while (at <= d) {
          rails.push(lerp2D(p, q, at / d));
          at += 20;
        }
        left = d - (at - 20);
      }
      const special = (s) => ["motorway", "ramp", "bridge"].includes(s.kind);
      const ok = rails.every((r, i) =>
        yards.every((y) => !y.containsPoint(r) && y.distanceToPoint(r) > 140) &&
        // only roads that cross it, and not where they meet other roads
        close(r, 330).every((s) => {
          if (special(s)) return s.distanceToPoint(r) > 330;
          if (s == a.split || (b && s == b.split) || s.distanceToPoint(r) > 140) return true;
          if (i < 52 || i > rails.length - 53 || !this.#crosses(s, rails, i)) return false;
          const hit = getIntersection(s.p1, s.p2, rails[Math.max(0, i - 8)], rails[Math.min(rails.length - 1, i + 8)]);
          return [s.p1, s.p2].every((p) => arms.get(p) < 3 || distance(p, hit) > 190);
        })
      );
      if (!ok) continue;
      this.rails = rails;
      this.railAway = !b;
      return;
    }
  }

  // does this road cross the railway near rail point i, at a decent angle?
  #crosses(s, rails, i) {
    const a = rails[Math.max(0, i - 8)];
    const b = rails[Math.min(rails.length - 1, i + 8)];
    if (!getIntersection(s.p1, s.p2, a, b)) return false;
    const h = normalize(subtract(b, a));
    return Math.abs(dot(h, s.directionVector())) < 0.6;
  }

  /* ---- 7. the road surface and its edges ---- */

  #roads() {
    const w = this.world;
    const { graph } = w;
    const ordinary = graph.segments.filter((s) => !["motorway", "ramp", "bridge"].includes(s.kind));
    const slip = new Set(graph.segments.filter((s) => s.kind == "ramp").flatMap((s) => [s.p1, s.p2]));
    const wideAt = new Map();
    for (const s of graph.segments) if (s.kind == "wide") for (const p of [s.p1, s.p2]) wideAt.set(p, (wideAt.get(p) || 0) + 1);
    const envelopes = () =>
      ordinary.map((s) => {
        // where a wide road ends at a narrow one, and at a slip road, the pavement stops a bit
        // earlier: or it would stick out on the other side
        const cut = (p, q) => (s.kind == "wide" && wideAt.get(p) == 1 ? add(p, scale(normalize(subtract(q, p)), 50)) : slip.has(p) && s.kind != "yard" ? add(p, scale(normalize(subtract(q, p)), 42)) : p);
        const e = new Envelope(new Segment(cut(s.p1, s.p2), cut(s.p2, s.p1)), w.roadWidth + (s.kind == "wide" ? 100 : 0), w.roadRoundness);
        e.skeleton = s;
        return e;
      });
    w.envelopes = envelopes();
    w.roadBorders = Polygon.union(envelopes().map((e) => e.poly));
    // what the rest of the code reads: pairs of points of the graph
    const index = new Map(graph.points.map((p, i) => [p, i]));
    const pairs = (list) => list.map((s) => [index.get(s.p1), index.get(s.p2)]);
    for (const k of Object.keys(this.kinds)) w[k + "s"] = pairs(this.kinds[k]);
    w.oneWay = pairs(this.oneWay);
    w.motorwayEnds = (this.motorwayEndPoints || []).map((p) => index.get(p));
    w.depots = this.depots.map((d) => ({ ...d, p: index.get(d.p), q: index.get(d.q) }));
    if (this.mall) w.mall = { ...this.mall, p: index.get(this.mall.p), q: index.get(this.mall.q) };
    w.roundabouts = this.rings.map(({ x, y, r, entries }) => ({ x, y, r, entries: entries.map((p) => index.get(p)) }));
    if (this.rails) w.railway = { points: this.rails.map((p) => [Math.round(p.x), Math.round(p.y)]), away: this.railAway };
    // the index of what is where, for houses and trees
    const idx = new SegmentIndex(300);
    for (const s of graph.segments) idx.add({ s, kind: s.kind }, s.p1, s.p2);
    this.segIndex = idx;
  }

  // how far p is from the nearest road, counting wide and fast roads as further out
  #roadRoom(p, r = 220) {
    const extra = { wide: 50, motorway: 60, ramp: 40, bridge: 40 };
    let best = Infinity;
    for (const { s, kind } of this.segIndex.near(p, r)) best = Math.min(best, s.distanceToPoint(p) - (extra[kind] || 0));
    return best;
  }

  /* ---- 8. houses, and towers in the centre ---- */

  #buildings() {
    const w = this.world;
    const rand = this.rand;
    const hub = this.hub;
    const inset = (block, by) => {
      const c = block.reduce((s, p) => add(s, scale(p, 0.25)), new Point(0, 0));
      return block.map((p) => {
        const d = subtract(c, p);
        return add(p, new Point(Math.sign(d.x) * by, Math.sign(d.y) * by));
      });
    };
    const park = inset(this.parkBlock, 160);
    const pc = park.reduce((s, p) => add(s, scale(p, 0.25)), new Point(0, 0));
    const plazaMid = this.plazaBlock.reduce((s, p) => add(s, scale(p, 0.25)), new Point(0, 0));
    const plaza = [[-185, -160], [185, -160], [185, 160], [-185, 160]].map(([x, y]) => new Point(plazaMid.x + x, plazaMid.y + y));
    const pond = { x: Math.round(pc.x), y: Math.round(pc.y), r: 125 };
    const all = [...this.parkBlock, ...this.plazaBlock];
    w.centre = {
      x0: Math.min(...all.map((p) => p.x)), y0: Math.min(...all.map((p) => p.y)),
      x1: Math.max(...all.map((p) => p.x)), y1: Math.max(...all.map((p) => p.y)),
      park, plaza, pond, hub: { x: hub.x, y: hub.y },
    };
    const parkPoly = new Polygon(park);
    const plazaPoly = new Polygon(plaza);
    const yards = [...this.depots, ...(this.mall ? [this.mall] : [])].map((d) => new Polygon(d.yard));
    const rails = this.rails || [];
    const railIdx = new SegmentIndex(300);
    for (let i = 1; i < rails.length; i++) railIdx.add({ s: new Segment(rails[i - 1], rails[i]) }, rails[i - 1], rails[i]);
    const nearRails = (p, r) => railIdx.near(p, r).some(({ s }) => s.distanceToPoint(p) < r);
    this.nearRails = nearRails;
    const inPlace = (p, poly, more) => poly.containsPoint(p) || poly.distanceToPoint(p) < more;
    const houses = new SegmentIndex(300);
    w.buildings = [];
    // (the gardens need these while the houses go up)
    Object.assign(this, { houses, parkPoly, plazaPoly, yards, gardens: new SegmentIndex(300) });
    const free = (base, c) => {
      const pts = c.points;
      const around = [...pts, average(pts[0], pts[2]), ...pts.map((q, i) => average(q, pts[(i + 1) % 4]))];
      if (!around.every((q) => this.#roadRoom(q) > 85)) return false;
      if (around.some((q) => yards.some((y) => y.containsPoint(q) || y.distanceToPoint(q) < 40))) return false;
      if (around.some((q) => inPlace(q, parkPoly, 20) || inPlace(q, plazaPoly, 20) || nearRails(q, 130))) return false;
      if (this.rings.some((r) => around.some((q) => distance(q, r) < r.r + 150))) return false;
      const mid = average(pts[0], pts[2]);
      if (this.gardens.near(mid, 260).some(({ g }) => g.intersectsPoly(base) || g.containsPoint(mid))) return false;
      return houses.near(mid, 260).every(({ b }) => !b.base.intersectsPoly(base) && distance(average(b.base.points[0], b.base.points[2]), mid) > 120);
    };
    const put = (b) => {
      w.buildings.push(b);
      const [x0, x1] = [Math.min(...b.base.points.map((p) => p.x)), Math.max(...b.base.points.map((p) => p.x))];
      const [y0, y1] = [Math.min(...b.base.points.map((p) => p.y)), Math.max(...b.base.points.map((p) => p.y))];
      houses.add({ b }, new Point(x0, y0), new Point(x1, y1));
    };
    const fields = fieldNoise(rand);
    this.fields = fields;
    const far = Math.hypot(this.box.x1 - this.box.x0, this.box.y1 - this.box.y0) / 2;
    // buildings in a row along a line of points, on its right-hand side
    const row = (pts, { edge = 50, depth = 130, tower = false, sizes = [170, 190, 150, 210], from = 140, to = 140, dense = false }) => {
      const marks = [0];
      for (let i = 1; i < pts.length; i++) marks.push(marks[i - 1] + distance(pts[i - 1], pts[i]));
      const total = marks[marks.length - 1];
      const frame = (s) => {
        let i = 1;
        while (i < pts.length - 1 && marks[i] < s) i++;
        const h = normalize(subtract(pts[i], pts[i - 1]));
        const k = (s - marks[i - 1]) / (marks[i] - marks[i - 1] || 1);
        return { p: lerp2D(pts[i - 1], pts[i], k), h, n: new Point(-h.y, h.x) };
      };
      for (let u = from; ; ) {
        const len = sizes[Math.floor(rand() * sizes.length)];
        if (u + len > total - to) break;
        const { p, h, n } = frame(u + len / 2);
        const v = edge + (tower ? 78 : 62) + rand() * 14;
        const deep = depth + rand() * 30;
        const corner = (a, b) => add(add(p, scale(h, a - len / 2)), scale(n, b));
        const base = new Polygon([corner(0, v), corner(0, v + deep), corner(len, v + deep), corner(len, v)]);
        // out of town there are fields between the houses
        const mid = average(base.points[0], base.points[2]);
        const away = distance(mid, hub) / far;
        const empty = !dense && (fields(mid) > 0.8 + (1 - away) * 0.25 || rand() > 1.25 - away * 0.45);
        const ok = !empty && free(base, base);
        if (ok) {
          const b = Object.assign(new Building(base, tower ? 170 + rand() * 110 : 200), { tower });
          put(b);
          if (!tower && !dense) this.#garden(b, { corner, len, v, deep, h, n });
        }
        u += ok ? len + 26 + rand() * 30 : empty ? len + 40 : 20;
      }
    };
    const back = (pts) => [...pts].reverse();
    const tall = { tower: true, sizes: [170, 220, 150, 250], from: 190, to: 190, edge: 100, depth: 150, dense: true };
    const inCentre = (p) => Math.abs(p.x - hub.x) < this.size.SX * 1.1 && Math.abs(p.y - hub.y) < this.size.SY * 1.1;
    // first the centre, then the rest
    const streets = [...this.streets].sort((a, b) => distance(average(a.points[0], a.points.at(-1)), hub) - distance(average(b.points[0], b.points.at(-1)), hub));
    for (const s of streets) {
      const pts = s.segments.length ? [s.segments[0].p1, ...s.segments.map((g) => g.p2)] : s.points;
      const mid = average(pts[0], pts[pts.length - 1]);
      if (s.kind == "wide") {
        row(pts, tall);
        row(back(pts), tall);
        row(pts, { ...tall, edge: 300, from: 120, to: 120 }); // and a second row behind those
        row(back(pts), { ...tall, edge: 300, from: 120, to: 120 });
      } else if (inCentre(mid)) {
        row(pts, { ...tall, edge: 50 });
        row(back(pts), { ...tall, edge: 50 });
      } else {
        row(pts, {});
        row(back(pts), {});
      }
    }
    // and along the roads to the motorway, a farm here and there
    for (const x of this.interchanges) {
      const pts = [x.n, x.K1];
      row(pts, { from: 300, to: 500, sizes: [210, 240] });
      row(back(pts), { from: 500, to: 300, sizes: [210, 240] });
    }
    // the stations at either end of the railway need room
    if (rails.length) {
      for (const end of [rails.slice(0, 36), rails.slice(-36)]) {
        w.buildings = w.buildings.filter(({ base: { points: p } }) => p.every((q) => end.every((r) => distance(q, r) > 330)));
      }
    }
    this.houses = houses;
    this.parkPoly = parkPoly;
    this.plazaPoly = plazaPoly;
    this.yards = yards;
  }

  /* ---- 8b. a garden behind a house, and in front a drive with often a car on it ----
     `corner(a, b)`: a point a along the street and b away from its middle; the house stands
     from b = v to v + deep */
  #garden(b, { corner, len, v, deep, h, n }) {
    const rand = this.rand;
    const ok = (pts) =>
      pts.every((q) => this.#roadRoom(q) > 70) &&
      pts.every((q) => !this.yards.some((y) => y.containsPoint(q)) && !this.parkPoly.containsPoint(q) && !this.plazaPoly.containsPoint(q) && !this.nearRails(q, 110)) &&
      !this.rings.some((r) => pts.some((q) => distance(q, r) < r.r + 120));
    // behind: as deep as there is room for, a bit wider than the house
    for (const back of [90 + rand() * 60, 60]) {
      const pts = [corner(-8, v + deep), corner(len + 8, v + deep), corner(len + 8, v + deep + back), corner(-8, v + deep + back)];
      const mid = average(pts[0], pts[2]);
      const plot = new Polygon(pts);
      if (this.gardens.near(mid, 320).some(({ g }) => g.intersectsPoly(plot) || g.containsPoint(mid) || plot.containsPoint(average(g.points[0], g.points[2])))) continue; // (no gardens through each other)
      if (!ok(pts) || this.houses.near(mid, 300).some(({ b: o }) => o != b && pts.some((q) => o.base.containsPoint(q)))) continue;
      const r = rand();
      const poly = new Polygon(pts);
      this.gardens.add({ g: poly }, pts[0], pts[2]);
      b.garden = {
        points: pts,
        // something in it, now and then: a shed, a pool, a trampoline, a vegetable patch
        thing: r < 0.22 ? "shed" : r < 0.3 ? "pool" : r < 0.42 ? "trampoline" : r < 0.55 ? "patch" : null,
        at: corner(len * (0.2 + rand() * 0.6), v + deep + back * (0.45 + rand() * 0.2)),
        h,
      };
      break;
    }
    // in front: the drive, from the pavement to the front door
    const front = v - 82;
    if (front < 26) return;
    const a0 = rand() < 0.5 ? len * 0.08 : len * 0.92 - 62;
    b.front = { at: corner(0, 80), h, n, len, deep: v - 80, a0 };
    b.drive = {
      points: [corner(a0, 80), corner(a0 + 62, 80), corner(a0 + 62, v), corner(a0, v)],
      // where a car stands on it: along the street
      spot: { ...corner(a0 + 31, 80 + front / 2), angle: Math.atan2(-h.x, -h.y) + (rand() < 0.5 ? Math.PI : 0) },
      fits: front >= 32,
    };
  }

  /* ---- 9. trees ---- */

  #trees() {
    const w = this.world;
    const rand = this.rand;
    const trees = [];
    const idx = new SegmentIndex(200);
    const plant = (c) => {
      trees.push(new Tree(c, w.treeSize));
      idx.add({ c }, c, c);
    };
    const spaced = (c, d) => idx.near(c, d).every(({ c: o }) => distance(o, c) > d);
    const rails = this.rails || [];
    const ends = rails.length ? [rails.slice(0, 36), rails.slice(-36)] : [];
    const room = (c, more = 0) =>
      this.#roadRoom(c, 260) > 130 + more &&
      this.houses.near(c, 200).every(({ b }) => !b.base.containsPoint(c) && b.base.distanceToPoint(c) > 60) &&
      this.yards.every((y) => !y.containsPoint(c) && y.distanceToPoint(c) > 60) &&
      !this.plazaPoly.containsPoint(c) && this.plazaPoly.distanceToPoint(c) > 60 &&
      !this.nearRails(c, 150) && ends.every((e) => e.every((r) => distance(c, r) > 340));
    // in the park, round the pond
    const { park, pond } = w.centre;
    for (let i = 0; i < 300; i++) {
      const x0 = Math.min(...park.map((p) => p.x));
      const y0 = Math.min(...park.map((p) => p.y));
      const c = new Point(x0 + rand() * (Math.max(...park.map((p) => p.x)) - x0), y0 + rand() * (Math.max(...park.map((p) => p.y)) - y0));
      if (!this.parkPoly.containsPoint(c) || this.parkPoly.distanceToPoint(c) < 60 || distance(c, pond) < pond.r + 105 || Math.abs(c.x - pond.x) < 60 || Math.abs(c.y - pond.y) < 60) continue;
      if (spaced(c, 125)) plant(c);
    }
    // one in the middle of every roundabout
    for (const r of this.rings) plant(new Point(r.x, r.y));
    // gardens, woods and lonely trees in the fields
    const { box } = this;
    const M = CityGen.MARGIN + 900;
    const land = this.countryside ? this.countryside.line : [];
    const reach = (k, f, off) => f(...land.map((p) => p[k] + off)); // (the woods go on past the country road)
    const [x0, y0] = ["x", "y"].map((k) => Math.min(box[k + "0"] - M, reach(k, Math.min, -1700)));
    const [x1, y1] = ["x", "y"].map((k) => Math.max(box[k + "1"] + M, reach(k, Math.max, 1700)));
    for (let y = y0; y < y1; y += 165) {
      for (let x = x0; x < x1; x += 165) {
        const c = new Point(x + (rand() - 0.5) * 110, y + (rand() - 0.5) * 110);
        const wood = this.fields(c);
        const inTown = c.x > box.x0 && c.x < box.x1 && c.y > box.y0 && c.y < box.y1;
        const chance = wood > 0.66 ? 0.75 : inTown ? 0.14 : 0.05;
        if (rand() > chance) continue;
        if (this.parkPoly.containsPoint(c) || this.parkPoly.distanceToPoint(c) < 40) continue;
        if (!room(c, inTown ? 0 : 20) || !spaced(c, 150)) continue;
        plant(c);
      }
    }
    w.trees = trees;
  }

  /* ---- 10. zebra crossings: near most junctions, and halfway along long streets ---- */

  #crossings() {
    const w = this.world;
    const rand = this.rand;
    const ringNear = (p) => this.rings.some((r) => distance(p, r) < r.r + 260);
    for (const s of this.streets) {
      if (s.kind == "wide" && rand() < 0.3) continue;
      const pts = s.segments.length ? [s.segments[0].p1, ...s.segments.map((g) => g.p2)] : s.points;
      const marks = [0];
      for (let i = 1; i < pts.length; i++) marks.push(marks[i - 1] + distance(pts[i - 1], pts[i]));
      const total = marks[marks.length - 1];
      if (total < 520) continue;
      const at = (d) => {
        let i = 1;
        while (i < pts.length - 1 && marks[i] < d) i++;
        const piece = distance(pts[i - 1], pts[i]);
        const k = (d - marks[i - 1]) / (piece || 1);
        // only on a straight bit: the piece goes on far enough both ways
        const ok = d - marks[i - 1] > 40 && marks[i] - d > 40;
        return ok ? { p: lerp2D(pts[i - 1], pts[i], k), h: normalize(subtract(pts[i], pts[i - 1])) } : null;
      };
      const wide = s.kind == "wide" ? 100 : 0;
      const spots = [];
      for (const [d, chance] of [[175 + wide, 0.75], [total - 175 - wide, 0.75], [total / 2, total > 1000 ? 0.6 : 0]]) {
        if (rand() > chance) continue;
        const place = at(d);
        if (!place || ringNear(place.p)) continue;
        if (this.rails && this.nearRails(place.p, 260)) continue;
        spots.push(place);
      }
      for (const { p, h } of spots) {
        if (w.markings.some((m) => distance(m.center, p) < 240)) continue;
        const crossing = new Crossing(p, h, w.roadWidth + wide, 50);
        crossing.generated = true;
        w.markings.push(crossing);
      }
    }
  }
}

// give way where you drive onto a roundabout (the cars on it go first: Junctions in traffic.js)
function placeRoundaboutSigns(world, map) {
  for (const r of world.roundabouts || []) {
    for (const j of r.entries) {
      for (const a of map.arms.get(j) || []) {
        if (!map.drives(a, j) || map.oneWay.has(a + ">" + j)) continue;
        const h = map.heading(a, j);
        const p = map.lane(a, j, map.length(a, j) - 62);
        world.markings.push(new GiveWay(p, scale(h, -1), world.roadWidth / 2, 20));
      }
    }
  }
}
