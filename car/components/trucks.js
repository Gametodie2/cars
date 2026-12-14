/* Trucks: the same car, brain and senses, only bigger. The sat nav works out the shortest way to a
   depot with Dijkstra's algorithm (Route); the neural network drives there, and stops because it
   senses the loading bay coming closer. */
class Route {
  /* The shortest way over the roads, for something that drives from a to b now: the points after b,
     up to and including both ends of the piece of road p-q. Dijkstra over pieces of road with a
     direction instead of over points, because you can't turn round on the spot: which way you may
     leave a junction depends on where you came from. */
  static shortest(map, a, b, { p, q, exact = false }) {
    const yard = new Set(); // you may drive into this one yard, not through the others
    const grow = (i) => {
      for (const n of map.arms.get(i) || []) {
        const key = RoadMap.key(i, n);
        if (map.yards.has(key) && !yard.has(key)) {
          yard.add(key);
          grow(n);
        }
      }
    };
    grow(p);

    const start = a + ">" + b;
    const best = new Map([[start, { cost: 0, a, b, from: null }]]);
    const todo = new Heap();
    todo.push(0, start);
    while (todo.size) {
      const [cost, key] = todo.pop();
      const here = best.get(key);
      if (cost > here.cost) continue; // an old one: a shorter way turned up since
      if (here.from && ((here.a == p && here.b == q) || (!exact && here.a == q && here.b == p))) {
        const way = [];
        for (let k = key; best.get(k).from; k = best.get(k).from) way.unshift(best.get(k).b);
        return { way, length: cost };
      }
      for (const c of map.exits(here.a, here.b, yard)) {
        const next = here.b + ">" + c;
        const far = cost + map.length(here.b, c);
        if (best.has(next) && best.get(next).cost <= far) continue;
        best.set(next, { cost: far, a: here.b, b: c, from: key });
        todo.push(far, next);
      }
    }
    return null;
  }
}

// the smallest one comes out first
class Heap {
  constructor() {
    this.list = [];
  }

  get size() {
    return this.list.length;
  }

  push(cost, value) {
    const { list } = this;
    let i = list.push([cost, value]) - 1;
    while (i && list[(i - 1) >> 1][0] > list[i][0]) {
      const up = (i - 1) >> 1;
      [list[i], list[up]] = [list[up], list[i]];
      i = up;
    }
  }

  pop() {
    const { list } = this;
    const top = list[0];
    const last = list.pop();
    if (list.length) {
      list[0] = last;
      for (let i = 0; ; ) {
        let least = i;
        for (const k of [2 * i + 1, 2 * i + 2]) if (k < list.length && list[k][0] < list[least][0]) least = k;
        if (least == i) break;
        [list[i], list[least]] = [list[least], list[i]];
        i = least;
      }
    }
    return top;
  }
}

/* The trailer behind a truck. It hangs on a hinge and rolls after it: its wheels, at the back, always
   move towards the hinge, so it cuts the corners a little like a real one. */
class Trailer {
  static WIDTH = 32;
  static LENGTH = 74;
  static HINGE = 20; // behind the middle of the cab
  static WHEELS = 58; // behind the hinge

  constructor(truck) {
    this.truck = truck;
    this.angle = truck.angle;
    this.update();
  }

  get color() {
    return this.truck.color;
  }

  get speed() {
    return this.truck.speed;
  }

  get fast() {
    return this.truck.fast;
  }

  update() {
    const { truck } = this;
    const hinge = { x: truck.x + Math.sin(truck.angle) * Trailer.HINGE, y: truck.y + Math.cos(truck.angle) * Trailer.HINGE };
    if (this.wheels) {
      const turn = Math.atan2(this.wheels.x - hinge.x, this.wheels.y - hinge.y) - this.angle;
      this.angle += Math.atan2(Math.sin(turn), Math.cos(turn)); // (never a whole turn round)
    }
    const sin = Math.sin(this.angle);
    const cos = Math.cos(this.angle);
    this.wheels = { x: hinge.x + sin * Trailer.WHEELS, y: hinge.y + cos * Trailer.WHEELS };
    // it starts a little in front of the hinge
    const { WIDTH: w, LENGTH: l } = Trailer;
    this.x = hinge.x + sin * (l / 2 - 5);
    this.y = hinge.y + cos * (l / 2 - 5);
    this.polygon = [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]].map(([x, y]) => ({ x: this.x + x * cos + y * sin, y: this.y - x * sin + y * cos }));
  }
}

/* What a truck has to do: load at one depot, unload at the next, and so on. Which ones is random. */
class Delivery {
  static TIME = 300; // frames it takes to load or unload
  static REACH = 75; // this close to the bay (px) it can start

  constructor(depots, others = []) {
    this.depots = depots;
    this.others = others; // the deliveries of the other trucks, so they don't all go to the same place
    this.trips = []; // [{ depot, load }]: where it is going now, and maybe after that
    this.loaded = Math.random() < 0.5;
    this.busy = 0; // frames it has been loading for
  }

  // the next depot, and the way there from the road a -> b
  plan(map, a, b) {
    if (this.again) {
      const { depot, load } = this.again;
      this.again = null;
      const found = Route.shortest(map, a, b, depot);
      if (found) {
        this.trips.push({ depot, load, a: found.way.at(-2) ?? b, b: found.way.at(-1) });
        return found.way;
      }
    }
    const last = this.trips.at(-1);
    const load = last ? !last.load : !this.loaded;
    const taken = this.others.map((o) => o.trips[0] && o.trips[0].depot);
    const left = this.depots.filter((d) => !last || d != last.depot);
    const free = left.filter((d) => !taken.includes(d));
    for (const list of [free, left]) {
      for (const depot of [...list].sort(() => Math.random() - 0.5)) {
        const found = Route.shortest(map, a, b, depot);
        if (!found) continue;
        this.trips.push({ depot, load, a: found.way.at(-2) ?? b, b: found.way.at(-1) });
        return found.way;
      }
    }
    return null;
  }

  // the way it was going is off: to the same depot, but along another road
  replan() {
    this.again = this.trips[0];
    this.trips = [];
  }

  // standing at the bay: load or unload. True while it is busy
  update(truck, away) {
    const there = away != null && away < Delivery.REACH && away > -60;
    if (!there || Math.abs(truck.speed) > 0.05) return;
    if (++this.busy < Delivery.TIME) return;
    this.busy = 0;
    this.loaded = this.trips[0].load;
    this.trips.shift();
  }
}

// draws trucks, the depots and the way there
class TruckRenderer {
  constructor(depots, raised) {
    this.depots = depots;
    this.raised = raised;
    this.pictures = new Map();
  }

  static #trace(ctx, points) {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.closePath();
  }

  // a picture, made once, K times as sharp as the world
  #picture(key, w, h, paint) {
    if (!this.pictures.has(key)) {
      const K = 4;
      const c = document.createElement("canvas");
      c.width = w * K;
      c.height = h * K;
      const g = c.getContext("2d");
      g.scale(K, K);
      paint((x, y, bw, bh, r, fill) => {
        g.fillStyle = fill;
        g.beginPath();
        g.roundRect(x, y, bw, bh, r);
        g.fill();
      });
      this.pictures.set(key, c);
    }
    return this.pictures.get(key);
  }

  // from above, nose up
  #cab(color) {
    return this.#picture("cab" + color, 32, 50, (box) => {
      box(5, 22, 22, 26, 2, "#24272d"); // chassis
      for (const y of [7, 30, 39]) for (const x of [1, 27]) box(x, y, 4, 9, 1.5, "#15171b"); // wheels
      box(10, 32, 12, 12, 6, "#3b4048"); // the hinge
      box(2, 1, 28, 25, 5, color);
      box(4, 3.5, 24, 6.5, 3, "#1d2a38"); // windscreen
      box(6, 4.5, 8, 2.5, 1, "rgba(255, 255, 255, 0.25)");
      box(6, 12, 20, 11, 2, "rgba(255, 255, 255, 0.16)"); // air deflector
      box(0, 6, 3, 4, 1, "#15171b");
      box(29, 6, 3, 4, 1, "#15171b");
    });
  }

  #load(color, loaded) {
    const { WIDTH: w, LENGTH: h } = Trailer;
    return this.#picture("load" + color + loaded, w, h, (box) => {
      for (const y of [h - 33, h - 22, h - 11]) for (const x of [0, w - 4]) box(x, y, 4, 9, 1.5, "#15171b");
      if (loaded) {
        box(0.5, 0, w - 1, h, 2, "#eef0f2");
        for (let y = 8; y < h - 3; y += 8) box(0.5, y, w - 1, 0.8, 0, "rgba(0, 0, 0, 0.14)");
        box(0.5, 18, w - 1, 10, 0, color);
        box(0.5, 0, 3, h, 1, "rgba(255, 255, 255, 0.8)");
      } else {
        // empty: an open flatbed
        box(0.5, 0, w - 1, h, 2, "#6d737c");
        box(2.5, 2, w - 5, h - 4, 1, "#8a6f4d");
        for (let y = 8; y < h - 4; y += 6) box(2.5, y, w - 5, 0.7, 0, "rgba(0, 0, 0, 0.3)");
      }
    });
  }

  drawTruck(ctx, truck) {
    const color = truck.damaged ? "#777" : truck.color;
    const put = (o, picture, w, h) => {
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.rotate(-o.angle);
      ctx.drawImage(picture, -w / 2, -h / 2, w, h);
      ctx.restore();
    };
    put(truck, this.#cab(color), 32, 50);
    put(truck.trailer, this.#load(color, truck.nav.delivery.loaded), Trailer.WIDTH, Trailer.LENGTH);
  }

  // how far the loading is
  drawBusy(ctx, truck) {
    const { busy } = truck.nav.delivery;
    if (!busy) return;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(10, 14, 22, 0.75)";
    ctx.beginPath();
    ctx.arc(truck.x, truck.y, 20, 0, 7);
    ctx.stroke();
    ctx.strokeStyle = "#ffc21a";
    ctx.beginPath();
    ctx.arc(truck.x, truck.y, 20, -Math.PI / 2, -Math.PI / 2 + (busy / Delivery.TIME) * Math.PI * 2);
    ctx.stroke();
  }

  // the yards, before the roads are drawn over them
  drawYards(ctx, near) {
    for (const d of this.depots) {
      if (!near(d.door, 500)) continue;
      ctx.fillStyle = "#8b8f95";
      ctx.strokeStyle = "#cfc9bb";
      ctx.lineJoin = "round";
      ctx.lineWidth = 16;
      TruckRenderer.#trace(ctx, d.yard);
      ctx.stroke();
      ctx.fill();
      // containers and spare trailers, at both ends of the warehouse
      const along = normalize(subtract(d.base[1], d.base[0]));
      const turn = Math.atan2(along.y, along.x);
      const put = (u, v, w, h, color) => {
        const p = add(add(d.door, scale(along, u)), scale(d.out, v));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(turn);
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.fillRect(-w / 2 + 4, -h / 2 + 5, w, h);
        ctx.fillStyle = color;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
        for (let k = -h / 2 + 4; k < h / 2; k += 8) ctx.fillRect(-w / 2, k, w, 2);
        ctx.restore();
      };
      ["#c0392b", "#2b5fb3", "#d98a1f"].forEach((c, i) => put(200, 20 + i * 52, 24, 46, c));
      ["#2f8f5b", "#eef0f2", "#eef0f2"].forEach((c, i) => put(-200, 20 + i * 52, 24, 46, c));
    }
  }

  // the bays, on the road
  drawBays(ctx, near) {
    for (const d of this.depots) {
      if (!near(d.door, 500)) continue;
      const along = normalize(subtract(d.base[1], d.base[0]));
      const at = (u, v) => add(add(d.door, scale(along, u)), scale(d.out, v));
      ctx.strokeStyle = "#f2c230";
      ctx.lineWidth = 4;
      ctx.setLineDash([]);
      for (const u of [-120, -60, 0, 60, 120]) {
        ctx.beginPath();
        ctx.moveTo(at(u, -8).x, at(u, -8).y);
        ctx.lineTo(at(u, -50 + 34).x, at(u, -50 + 34).y);
        ctx.stroke();
      }
      // where the trucks stop: a box in both lanes
      for (const v of [-95, -45]) {
        ctx.strokeStyle = "rgba(242, 194, 48, 0.85)";
        ctx.lineWidth = 3;
        TruckRenderer.#trace(ctx, [at(-66, v - 21), at(66, v - 21), at(66, v + 21), at(-66, v + 21)]);
        ctx.stroke();
      }
    }
  }

  // the warehouse itself
  drawDepots(ctx, near, eye) {
    for (const d of this.depots) {
      if (!near(d.door, 600)) continue;
      const up = (p, k = 62) => this.raised(p, eye, k);
      const roof = d.base.map((p) => up(p));
      const middle = average(d.base[0], d.base[2]);
      const sides = d.base.map((p, i) => ({ p, q: d.base[(i + 1) % 4], i })).filter(({ p, q }) => {
        const m = average(p, q);
        return dot(subtract(m, middle), subtract(eye, m)) > 0;
      });
      for (const { p, q, i } of sides) {
        ctx.fillStyle = i % 2 ? "#a9b3bd" : "#bcc6cf";
        TruckRenderer.#trace(ctx, [p, q, up(q), up(p)]);
        ctx.fill();
        if (i) continue;
        ctx.fillStyle = "#39424d"; // the doors
        for (const u of [0.1, 0.3, 0.5, 0.7]) {
          const [a, b] = [lerp2D(p, q, u), lerp2D(p, q, u + 0.14)];
          TruckRenderer.#trace(ctx, [a, b, up(b, 38), up(a, 38)]);
          ctx.fill();
        }
      }
      ctx.fillStyle = "#d5dbe0";
      ctx.strokeStyle = "#8c96a1";
      ctx.lineWidth = 5;
      TruckRenderer.#trace(ctx, roof);
      ctx.fill();
      ctx.stroke();
      // windows in the roof
      ctx.fillStyle = "rgba(120, 165, 200, 0.75)";
      for (const u of [0.06, 0.86]) {
        for (const v of [0.14, 0.42, 0.7]) {
          const at = (x, y) => lerp2D(lerp2D(roof[0], roof[1], x), lerp2D(roof[3], roof[2], x), y);
          TruckRenderer.#trace(ctx, [at(u, v), at(u + 0.08, v), at(u + 0.08, v + 0.16), at(u, v + 0.16)]);
          ctx.fill();
        }
      }
      const h = subtract(roof[1], roof[0]);
      let turn = Math.atan2(h.y, h.x);
      if (Math.cos(turn) < 0) turn += Math.PI;
      const c = average(roof[0], roof[2]);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(turn);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#2b5fb3";
      ctx.font = "800 20px system-ui, sans-serif";
      ctx.fillText("DEPOT", 0, -22);
      ctx.fillStyle = "#333b45";
      ctx.font = "800 34px system-ui, sans-serif";
      ctx.fillText(d.name, 0, 10);
      ctx.restore();
    }
  }

  // the way to the depot, for the truck you follow
  drawRoute(ctx, truck) {
    const path = truck.nav.path();
    if (path.length < 2) return;
    const { map } = truck.nav;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(38, 110, 255, 0.45)";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(truck.x, truck.y);
    const near = distance(truck, map.points[path[1]]);
    for (let i = 0; i < path.length - 1; i++) {
      const [a, b] = [path[i], path[i + 1]];
      const len = map.length(a, b);
      const r = Math.min(26, len / 3); // round the corners a little
      const last = i == path.length - 2;
      const from = i ? r : len - near + r;
      const p = map.lane(a, b, Math.min(from, len - r));
      const q = map.lane(a, b, last ? len / 2 : len - r);
      if (!i || dot(subtract(p, truck), map.heading(a, b)) > 0 || i > 1) ctx.lineTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
  }
}
