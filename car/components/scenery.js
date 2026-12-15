/* The countryside: a river with bridges, lakes with ducks and boats, flowers and clouds. It looks
   for places where there is room, so roads and houses stay where they are, and it is the same on
   every visit. Only for show: the cars know nothing about it. */
class Scenery {
  static CELL = 60;
  static EDGE = 1600; // the countryside goes on this far outside the town
  static RIVER = 62; // half the width of the river

  constructor(world) {
    this.world = world;
    this.time = 0;
    this.#survey();
    this.lakes = this.#findLakes();
    this.river = this.#findRiver();
    this.banks = this.river.length ? Scenery.#strip(this.river, (i) => this.#riverWidth(i)) : [];
    this.bridges = this.#findBridges();
    world.trees = world.trees.filter((t) => !this.wet(t.center, 75) && !world.tunnels.some((h) => h.covers(t.center, 70)));
    const spared = world.buildings.filter(({ base: { points: p } }) =>
      [...p, average(p[0], p[2]), ...p.map((q, i) => average(q, p[(i + 1) % 4]))].every((q) => !this.wet(q, 35) && !world.tunnels.some((h) => h.covers(q, 25)))
    );
    this.rehoused = world.buildings.length - spared.length;
    world.buildings = spared;
    this.flowers = this.#plantFlowers();
    this.reeds = this.#plantReeds();
    this.#addLife();
  }

  /* ---- where is there room? ---- */

  static #away(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }

  // a grid over the map: which squares have a house or a road, and how far it is to the nearest one
  #survey() {
    const { CELL, EDGE } = Scenery;
    const { points, segments } = this.world.graph;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    this.x0 = Math.min(...xs) - EDGE;
    this.y0 = Math.min(...ys) - EDGE;
    this.x1 = Math.max(...xs) + EDGE;
    this.y1 = Math.max(...ys) + EDGE;
    this.cols = Math.ceil((this.x1 - this.x0) / CELL);
    this.rows = Math.ceil((this.y1 - this.y0) / CELL);
    const size = this.cols * this.rows;
    this.house = new Uint8Array(size);
    this.road = new Uint8Array(size);
    const stamp = (grid, a, b, r) => {
      const [c0, c1] = [Math.min(a.x, b.x) - r, Math.max(a.x, b.x) + r].map((x) => Math.floor((x - this.x0) / CELL));
      const [r0, r1] = [Math.min(a.y, b.y) - r, Math.max(a.y, b.y) + r].map((y) => Math.floor((y - this.y0) / CELL));
      for (let y = Math.max(0, r0); y <= Math.min(this.rows - 1, r1); y++) {
        for (let x = Math.max(0, c0); x <= Math.min(this.cols - 1, c1); x++) {
          const i = y * this.cols + x;
          if (!grid[i] && Scenery.#away(this.#place(i), a, b) < r) grid[i] = 1;
        }
      }
    };
    for (const s of segments) stamp(this.road, s.p1, s.p2, 125);
    const yards = [...(this.world.depots || []), ...(this.world.mall ? [this.world.mall] : [])].map((d) => ({ base: { points: d.yard } }));
    for (const { base } of [...this.world.buildings, ...yards]) {
      const p = base.points;
      for (let i = 0; i < 4; i++) stamp(this.house, p[i], p[(i + 1) % 4], 125);
      stamp(this.house, p[0], p[2], 125);
    }
    const { points: all } = this.world.graph;
    for (const [a, b] of this.world.countrys || []) stamp(this.house, all[a], all[b], 620); // the land of the farms
    this.hill = new Uint8Array(size);
    for (const { all: line } of this.world.tunnels) {
      for (let i = 0; i < line.length - 1; i++) stamp(this.hill, line[i], line[i + 1], 240);
    }
    // two sweeps over the grid: steps to the nearest house or road
    const room = (this.room = new Float32Array(size).fill(1e6));
    for (let i = 0; i < size; i++) if (this.house[i] || this.road[i] || this.hill[i]) room[i] = 0;
    const look = (i, x, y, ox, oy) => {
      const [nx, ny] = [x + ox, y + oy];
      if (nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) return;
      room[i] = Math.min(room[i], room[ny * this.cols + nx] + Math.hypot(ox, oy) * CELL);
    };
    const sweep = (i, d) => {
      const x = i % this.cols;
      const y = Math.floor(i / this.cols);
      for (const [ox, oy] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) look(i, x, y, ox * d, oy * d);
    };
    for (let i = 0; i < size; i++) sweep(i, 1);
    for (let i = size - 1; i >= 0; i--) sweep(i, -1);
  }

  #place(i) {
    const { CELL } = Scenery;
    return new Point(this.x0 + ((i % this.cols) + 0.5) * CELL, this.y0 + (Math.floor(i / this.cols) + 0.5) * CELL);
  }

  #cell(p) {
    const { CELL } = Scenery;
    return Math.floor((p.y - this.y0) / CELL) * this.cols + Math.floor((p.x - this.x0) / CELL);
  }

  /* ---- water ---- */

  // in open spots close to the town, so you pass them
  #findLakes() {
    const { hash } = TownRenderer;
    const { points } = this.world.graph;
    this.middle = scale(points.reduce((s, p) => add(s, p), new Point(0, 0)), 1 / points.length);
    const spots = [];
    for (let i = 0; i < this.room.length; i++) {
      const d = this.room[i];
      if (d >= 170 && d <= 460) spots.push({ i, score: Math.min(d, 300) - distance(this.#place(i), this.middle) * 0.06 + hash(i, 3) * 40 });
    }
    // the middle of town first
    spots.sort((a, b) => b.score - a.score);
    const lakes = [];
    for (const { i } of spots) {
      const center = this.#place(i);
      const { centre } = this.world;
      if (centre && center.x > centre.x0 - 300 && center.x < centre.x1 + 300 && center.y > centre.y0 - 200 && center.y < centre.y1 + 300) continue;
      if (lakes.some((l) => distance(l.center, center) < 1300)) continue;
      if (this.onRails(center, Math.min(this.room[i], 400) + 60)) continue;
      const r = Math.min(this.room[i], 400);
      const s = hash(i, 9) * 6.28;
      const wave = (a) => 0.8 + 0.1 * Math.sin(2 * a + s) + 0.07 * Math.sin(3 * a + s * 2) + 0.03 * Math.sin(7 * a + s * 3);
      const points = Array.from({ length: 56 }, (_, k) => translate(center, (k / 56) * Math.PI * 2, r * wave((k / 56) * Math.PI * 2)));
      lakes.push({ center, r: r * 0.7, points });
      if (lakes.length == 10) break;
    }
    return lakes;
  }

  // the way for the river from the north to the south, through a lake in town. A few houses have to
  // make way, but not many: going round is cheaper
  #findRiver() {
    if (!this.lakes.length) return [];
    const start = this.#cell(this.lakes[0].center);
    const north = this.#route(start, (i) => i < this.cols);
    const south = this.#route(start, (i) => i >= this.cols * (this.rows - 1), new Set(north));
    if (!north.length || !south.length) return [];
    let path = [...north.reverse(), ...south.slice(1)].map((i) => this.#place(i));
    // fewer points, then round off the corners
    path = path.filter((_, i) => i % 3 == 0 || i == path.length - 1);
    for (let k = 0; k < 3; k++) {
      const round = [path[0]];
      for (let i = 0; i < path.length - 1; i++) round.push(lerp2D(path[i], path[i + 1], 0.25), lerp2D(path[i], path[i + 1], 0.75));
      round.push(path.at(-1));
      path = round;
    }
    return path;
  }

  // the cheapest way over the grid (Dijkstra, with a heap)
  #route(start, there, taken = new Set()) {
    const size = this.cols * this.rows;
    const cost = new Float32Array(size).fill(Infinity);
    const from = new Int32Array(size).fill(-1);
    const heap = [[0, start]];
    const push = (e) => {
      let i = heap.push(e) - 1;
      while (i && heap[(i - 1) >> 1][0] > heap[i][0]) {
        const up = (i - 1) >> 1;
        [heap[i], heap[up]] = [heap[up], heap[i]];
        i = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const end = heap.pop();
      if (heap.length) {
        heap[0] = end;
        for (let i = 0; ; ) {
          let least = i;
          for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && heap[k][0] < heap[least][0]) least = k;
          if (least == i) break;
          [heap[i], heap[least]] = [heap[least], heap[i]];
          i = least;
        }
      }
      return top;
    };
    cost[start] = 0;
    while (heap.length) {
      const [c, i] = pop();
      if (c > cost[i]) continue;
      if (there(i)) {
        const way = [];
        for (let k = i; k >= 0; k = from[k]) way.push(k);
        return way.reverse();
      }
      const x = i % this.cols;
      const y = Math.floor(i / this.cols);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const [nx, ny] = [x + ox, y + oy];
          if ((!ox && !oy) || nx < 0 || ny < 0 || nx >= this.cols || ny >= this.rows) continue;
          const k = ny * this.cols + nx;
          // some ground is softer than other: that makes it wind
          const soft = 1 + 1.6 * (1 + Math.sin(nx * 0.21 + 1.3 * Math.sin(ny * 0.16)) * Math.cos(ny * 0.19));
          const step = Math.hypot(ox, oy) * (soft + (this.road[k] ? 5 : 0) + (this.house[k] ? 5 : 0) + (this.hill[k] ? 100 : 0) + (taken.has(k) ? 30 : 0));
          if (c + step >= cost[k]) continue;
          cost[k] = c + step;
          from[k] = i;
          push([cost[k], k]);
        }
      }
    }
    return [];
  }

  #riverWidth(i) {
    return Scenery.RIVER * (1 + 0.14 * Math.sin(i * 0.23) + 0.08 * Math.sin(i * 0.61));
  }

  // the outline of a line with a width
  static #strip(line, width) {
    const left = [];
    const right = [];
    line.forEach((p, i) => {
      const d = normalize(subtract(line[Math.min(i + 1, line.length - 1)], line[Math.max(i - 1, 0)]));
      const n = scale(perpendicular(d), width(i));
      left.push(add(p, n));
      right.push(subtract(p, n));
    });
    return { left, right };
  }

  // the river as left and right bank, `more` px wider (or narrower)
  riverBanks(more = 0) {
    return this.river.length ? Scenery.#strip(this.river, (i) => this.#riverWidth(i) + more) : { left: [], right: [] };
  }

  // the shore of a lake, `more` px further out
  static shore(lake, more = 0) {
    return lake.points.map((p) => add(p, scale(normalize(subtract(p, lake.center)), more)));
  }

  // is p in the water, or closer to it than `margin`?
  wet(p, margin = 0) {
    for (const l of this.lakes) if (distance(p, l.center) < l.r * 1.43 + margin && distance(p, l.center) < this.#shoreAt(l, p) + margin) return true;
    for (let i = 0; i < this.river.length; i++) if (distance(p, this.river[i]) < Scenery.RIVER * 1.2 + margin) return true;
    return false;
  }

  #shoreAt(l, p) {
    const n = l.points.length;
    const k = Math.round((Math.atan2(p.y - l.center.y, p.x - l.center.x) / (Math.PI * 2)) * n);
    return distance(l.points[((k % n) + n) % n], l.center);
  }

  #findBridges() {
    const bridges = [];
    const { points } = this.world.graph;
    // how wide the bridge is, from the middle to the railing
    const { wides = [], motorways = [], ramps = [], countrys = [] } = this.world;
    const set = (list) => new Set(list.map(([a, b]) => points[a].x + "," + points[a].y + "," + points[b].x + "," + points[b].y));
    const sizes = [[set(wides), 136], [set([...motorways, ...ramps]), 59], [set(countrys), 62]];
    const halfOf = (s) => (sizes.find(([list]) => list.has([s.p1.x, s.p1.y, s.p2.x, s.p2.y].join())) || [0, 86])[1];
    for (const s of this.world.graph.segments) {
      for (let i = 0; i < this.river.length - 1; i++) {
        const hit = getIntersection(this.river[i], this.river[i + 1], s.p1, s.p2);
        if (!hit || bridges.some((b) => distance(b, hit) < 90)) continue;
        const dir = s.directionVector();
        const flow = normalize(subtract(this.river[i + 1], this.river[i]));
        const slant = Math.max(0.5, Math.abs(dir.x * flow.y - dir.y * flow.x)); // 1: straight across
        bridges.push({ side: halfOf(s), x: hit.x, y: hit.y, dir, half: Math.min(150, (Scenery.RIVER + 26) / slant) });
      }
    }
    return bridges;
  }

  /* ---- plants and animals ---- */

  #free(p, margin) {
    const i = this.#cell(p);
    return this.room[i] > 0 && !this.wet(p, margin) && !this.onRails(p, margin + 40);
  }

  // on or next to the railway?
  onRails(p, margin) {
    const rails = this.world.railway;
    if (!rails) return false;
    return rails.points.some(([x, y]) => Math.abs(x - p.x) < margin + 20 && Math.abs(y - p.y) < margin + 20 && Math.hypot(x - p.x, y - p.y) < margin + 20);
  }

  #plantFlowers() {
    const { hash } = TownRenderer;
    const colors = ["#ffffff", "#ffe066", "#ff8fab", "#c59bff", "#ff7b54"];
    const flowers = [];
    for (let i = 0; i < 520; i++) {
      // a patch of one colour
      const c = new Point(lerp(this.x0, this.x1, hash(i, 11)), lerp(this.y0, this.y1, hash(i, 12)));
      if (this.room[this.#cell(c)] > 700) continue; // nobody comes there
      for (let k = 0; k < 9; k++) {
        const p = translate(c, hash(i, k + 20) * 6.28, 12 + hash(k, i + 40) * 80);
        if (this.#free(p, 30)) flowers.push({ x: p.x, y: p.y, color: colors[i % colors.length], size: 2.5 + hash(i * k, 5) * 2 });
      }
    }
    return flowers;
  }

  #plantReeds() {
    const { hash } = TownRenderer;
    const reeds = [];
    const plant = (p, i) => {
      if (hash(p.x, i) < 0.5) return;
      for (let k = 0; k < 4; k++) {
        const q = translate(p, hash(i, k) * 6.28, 4 + hash(k, i + 7) * 16);
        if (!this.road[this.#cell(q)]) reeds.push({ x: q.x, y: q.y, lean: hash(i + k, 3) - 0.5 });
      }
    };
    for (const l of this.lakes) Scenery.shore(l, 2).forEach(plant);
    const { left, right } = this.riverBanks(2);
    [...left, ...right].forEach((p, i) => this.lakes.some((l) => distance(p, l.center) < l.r * 1.3) || plant(p, i));
    return reeds;
  }

  #addLife() {
    const { hash } = TownRenderer;
    this.boats = this.lakes
      .filter((l) => l.r > 170)
      .map((l, i) => ({ lake: l, at: hash(i, 1) * 6.28, sail: ["#fff", "#ffd9d2", "#d8ecff"][i % 3], x: 0, y: 0, heading: 0 }));
    this.ducks = this.lakes.flatMap((l, i) =>
      Array.from({ length: 4 }, (_, k) => ({ lake: l, at: hash(i, 2) * 6.28 - k * 0.19, far: 0.82 + 0.02 * (k % 2), x: 0, y: 0, heading: 0 }))
    );
    this.clouds = Array.from({ length: 26 }, (_, i) => ({
      x: lerp(this.x0, this.x1, hash(i, 31)),
      y: lerp(this.y0, this.y1, hash(i, 32)),
      size: 260 + hash(i, 33) * 330,
    }));
    this.birds = Array.from({ length: 4 }, (_, i) => ({ x: lerp(this.x0, this.x1, hash(i, 51)), y: lerp(this.y0, this.y1, hash(i, 52)), way: hash(i, 53) * 6.28 }));
    this.update(0);
  }

  update(seconds) {
    this.time += seconds;
    for (const [list, speed, wide] of [[this.boats, 20, 0.6], [this.ducks, 11, 1]]) {
      for (const o of list) {
        const { center, r } = o.lake;
        const far = r * (o.far || wide);
        o.at += (speed * seconds) / far;
        o.x = center.x + Math.cos(o.at) * far;
        o.y = center.y + Math.sin(o.at) * far;
        o.heading = o.at + Math.PI / 2;
      }
    }
    const around = (v, a, b) => (v > b ? a : v < a ? b : v);
    for (const c of this.clouds) {
      c.x = around(c.x + 22 * seconds, this.x0, this.x1);
      c.y = around(c.y + 6 * seconds, this.y0, this.y1);
    }
    for (const b of this.birds) {
      b.way += Math.sin(this.time * 0.3 + b.y * 0.001) * 0.2 * seconds;
      b.x = around(b.x + Math.cos(b.way) * 95 * seconds, this.x0, this.x1);
      b.y = around(b.y + Math.sin(b.way) * 95 * seconds, this.y0, this.y1);
    }
  }
}
