/* The railway: two tracks through the fields, a station at both ends, and two trains going to and
   fro. A train is no neural network: it runs on its rails, stops at the stations and brakes for
   anything on the track. The cars meet it at the level crossings, where the lamps flash and the
   barriers come down: for a car that is just a light that turns yellow and red, the same neurons as
   at a junction. The trains look a bit like the white, blue and yellow ones of the Belgian railways. */

// the lamps on one side of a level crossing, for the cars coming from that side
class CrossingLight extends Light {
  constructor(center, directionVector, width, height, crossing) {
    super(center, directionVector, width, height);
    Object.assign(this, { crossing, state: "off" });
  }

  // the line to stop at
  draw(ctx) {
    const side = scale(perpendicular(this.directionVector), this.width / 2 - 1);
    const on = add(this.center, scale(this.directionVector, 26));
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 7;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(on.x + side.x, on.y + side.y);
    ctx.lineTo(on.x - side.x, on.y - side.y);
    ctx.stroke();
  }

  // the post with the cross and the lamps, and the barrier
  drawAbove(ctx) {
    const h = scale(this.directionVector, -1); // the way the cars come
    const right = new Point(-h.y, h.x);
    const post = add(add(this.center, scale(h, -14)), scale(right, 62));
    // the barrier: from the post over the lane, up when it is open
    const down = this.crossing.barrier;
    const arm = 58;
    const tip = add(post, add(scale(right, -arm * down), scale(h, -arm * (1 - down) * 0.35)));
    ctx.lineCap = "round";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#e2e5e8";
    ctx.beginPath();
    ctx.moveTo(post.x, post.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    ctx.lineCap = "butt";
    ctx.strokeStyle = "#d32f2f";
    ctx.setLineDash([9, 9]);
    ctx.stroke();
    ctx.setLineDash([]);
    // the post, with a white cross with a red edge
    ctx.fillStyle = "#2f343b";
    ctx.beginPath();
    ctx.arc(post.x, post.y, 5, 0, 7);
    ctx.fill();
    const c = add(post, scale(h, 16));
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(Math.atan2(h.y, h.x));
    for (const s of [1, -1]) {
      ctx.save();
      ctx.rotate(s * 0.62);
      ctx.fillStyle = "#c62828";
      ctx.fillRect(-14, -3.4, 28, 6.8);
      ctx.fillStyle = "#fff";
      ctx.fillRect(-12.5, -2, 25, 4);
      ctx.restore();
    }
    ctx.restore();
    // two red lamps that flash in turn
    const lit = this.state != "off" ? Math.floor(Date.now() / 450) % 2 : -1;
    [-1, 1].forEach((s, i) => {
      const lamp = add(add(post, scale(h, 5)), scale(right, s * 7));
      ctx.fillStyle = "#15171b";
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 4.6, 0, 7);
      ctx.fill();
      ctx.fillStyle = lit == i ? "#ff3b30" : "#5a1d1d";
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 3.2, 0, 7);
      ctx.fill();
      if (lit == i) {
        ctx.fillStyle = "rgba(255, 60, 40, 0.25)";
        ctx.beginPath();
        ctx.arc(lamp.x, lamp.y, 11, 0, 7);
        ctx.fill();
      }
    });
  }
}

// where the railway crosses a road: lights for both ways
function placeLevelCrossings(world, map) {
  if (!world.railway) return;
  const line = world.railway.points.map(([x, y]) => new Point(x, y));
  const crossings = [];
  for (const [a, b] of map.edges) {
    const [p, q] = [map.points[a], map.points[b]];
    for (let i = 1; i < line.length; i++) {
      const hit = getIntersection(p, q, line[i - 1], line[i]);
      if (!hit) continue;
      const along = distance(p, hit);
      const len = map.length(a, b);
      // not too close to a junction (a bend in the road is fine)
      if ((along < 160 && map.arms.get(a).length > 2) || (len - along < 160 && map.arms.get(b).length > 2)) continue;
      const crossing = { center: new Point(hit.x, hit.y), s: (i - 1) * 20 + distance(line[i - 1], hit), a, b, state: "open", t: 0, barrier: 0, lights: [] };
      for (const [from, to, d] of [[a, b, along], [b, a, len - along]]) {
        const light = new CrossingLight(map.lane(from, to, d - 105), scale(map.heading(from, to), -1), world.roadWidth / 2, 18, crossing);
        crossing.lights.push(light);
      }
      crossings.push(crossing);
    }
  }
  // no other signs on the crossing
  world.markings = world.markings.filter((m) => crossings.every((c) => distance(m.center, c.center) > 170));
  for (const c of crossings) world.markings.push(...c.lights);
  world.levelCrossings = crossings;
}

class Railway {
  static GAP = 26; // from the middle of the line to a track
  static SINGLE = 720; // the last bit at either end has one track, along the platform
  static MERGE = 300; // and over this length the two tracks come together

  constructor(world) {
    this.line = world.railway.points.map(([x, y]) => new Point(x, y));
    this.length = (this.line.length - 1) * 20;
    this.crossings = world.levelCrossings || [];
    this.stations = [
      { name: "Hilltop", end: 0 },
      { name: "South", end: 1 },
    ].map((s) => ({ ...this.#station(s), away: !!world.railway.away && s.end == 1 })); // `away`: the line goes on to another town, through a tunnel
    // the two tracks, drawn once
    this.tracks = [-1, 1].map((side) => this.#track(side));
    this.trains = [new Train(this, 0), new Train(this, 1)];
  }

  // where on the line, s px from the start; `side` -1 or 1 is a track, 0 the middle
  at(s, side = 0) {
    s = Math.max(0, Math.min(this.length - 0.01, s));
    const i = Math.floor(s / 20);
    const [p, q] = [this.line[i], this.line[i + 1]];
    const u = s / 20 - i;
    const h = normalize(subtract(q, p));
    const off = side * Railway.GAP * this.spread(s);
    return { x: p.x + (q.x - p.x) * u - h.y * off, y: p.y + (q.y - p.y) * u + h.x * off, h };
  }

  // 0 where there is one track, 1 where there are two
  spread(s) {
    const { SINGLE, MERGE } = Railway;
    const e = Math.min(s, this.length - s);
    const u = Math.max(0, Math.min(1, (e - SINGLE) / MERGE));
    return u * u * (3 - 2 * u);
  }

  #track(side) {
    const points = [];
    for (let s = 0; s <= this.length; s += 20) points.push(this.at(s, side));
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return { points, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }

  // the platform along the single track at one end, and the station across the end of it, at the street
  #station({ name, end }) {
    const [s0, s1] = end ? [this.length - Railway.SINGLE, this.length - 20] : [20, Railway.SINGLE];
    const tip = this.at(end ? this.length : 0);
    const h = scale(tip.h, end ? 1 : -1); // to the street
    const n = new Point(-h.y, h.x);
    return { name, end, s0, s1, side: end ? 1 : -1, tip, h, n, waiting: 3 + Math.floor(Math.random() * 6) };
  }

  update(cars, people) {
    for (const t of this.trains) t.update(cars, people);
    // the crossings: closed while a train comes near, until it is past
    for (const c of this.crossings) {
      const near = this.trains.some((t) => t.near(c.s));
      if (near && c.state == "open") [c.state, c.t] = ["closing", 0];
      if (c.state == "closing" && ++c.t > 100) c.state = "closed";
      if (!near && c.state != "open") c.state = "open";
      const down = c.state == "closed" ? 1 : 0;
      c.barrier += Math.max(-0.02, Math.min(0.02, down - c.barrier));
      for (const l of c.lights) l.state = { open: "off", closing: "yellow", closed: "red" }[c.state];
    }
    for (const s of this.stations) if (s.waiting < 12 && Math.random() < 1 / 300) s.waiting++;
  }
}

class Train {
  static CARS = 3;
  static CAR = 190; // px, one car
  static JOINT = 6;
  static LENGTH = Train.CARS * Train.CAR + (Train.CARS - 1) * Train.JOINT;
  static TOP = 3.2; // px a frame: about 115 km/h
  static PULL = 0.012;
  static BRAKE = 0.02;
  static DWELL = 720; // frames at a station

  // it starts standing at one end, ready to go to the other
  constructor(railway, end) {
    Object.assign(this, { railway, speed: 0, wait: Math.floor(Math.random() * 200) });
    this.dir = end ? -1 : 1;
    this.s = end ? railway.length - 40 - Train.LENGTH : 40 + Train.LENGTH; // the front
    this.cars = [];
    this.place();
  }

  get back() {
    return this.s - this.dir * Train.LENGTH;
  }

  // the part of the line it is on
  get span() {
    return [Math.min(this.s, this.back), Math.max(this.s, this.back)];
  }

  // close enough to a crossing at s to close it: coming, or on it
  near(s) {
    const [lo, hi] = this.span;
    if (s > lo - 60 && s < hi + 60) return true;
    const ahead = (s - this.s) * this.dir;
    return this.wait == 0 && ahead > 0 && ahead < 1500;
  }

  // the side it drives on: on the left, like trains in Belgium
  get side() {
    return -this.dir;
  }

  update(cars, people) {
    const { railway } = this;
    if (this.wait > 0) {
      if (++this.wait < Train.DWELL) return;
      this.wait = 0;
      const station = railway.stations[this.dir > 0 ? 0 : 1];
      station.waiting = 0;
    }
    // how far it can still go: to the end of the line, or to something on the track
    const end = this.dir > 0 ? railway.length - 40 - this.s : this.s - 40;
    let room = end;
    const look = (this.speed * this.speed) / (2 * Train.BRAKE) + 160;
    for (const c of railway.crossings) {
      const ahead = (c.s - this.s) * this.dir;
      if (ahead < -40 || ahead > look) continue;
      const p = railway.at(c.s, this.side);
      const blocked = cars.some((o) => distance(o, p) < 70 && Train.#onTrack(o, p, railway.at(c.s).h)) || people.some((o) => distance(o, p) < 34);
      if (blocked) room = Math.min(room, ahead - 50);
    }
    // and a train standing at the end it goes to
    const other = railway.trains.find((t) => t != this);
    if (other.wait > 0 || other.dir != this.dir) {
      const entry = this.dir > 0 ? railway.length - Railway.SINGLE - Railway.MERGE : Railway.SINGLE + Railway.MERGE;
      const [lo, hi] = other.span;
      const there = this.dir > 0 ? hi > entry : lo < entry;
      const before = (entry - this.s) * this.dir;
      if (there && before > 0) room = Math.min(room, before - 20);
    }
    const most = Math.sqrt(2 * Train.BRAKE * Math.max(0, room));
    this.speed = Math.max(0, Math.min(this.speed + Train.PULL, Train.TOP, most));
    if (room < 1 && end > 2) this.speed = 0;
    this.s += this.dir * this.speed;
    // at the end: people get off and on, then it goes back
    if (end < 1.5 && this.speed < 0.05) {
      this.s = this.back;
      this.dir *= -1;
      this.speed = 0;
      this.wait = 1;
    }
    this.place();
    // what it runs into is wrecked
    for (const o of cars) {
      if (o.damaged || Math.abs(o.x - this.cars[0].x) > 700 || Math.abs(o.y - this.cars[0].y) > 700) continue;
      for (const part of o.trailer ? [o, o.trailer] : [o]) {
        if (part.polygon && this.cars.some((c) => polysIntersect(c.polygon, part.polygon))) {
          o.damaged = true;
          o.hitCar = true;
          o.hitTrain = true;
        }
      }
    }
  }

  // is it standing across the track, not along the road next to it?
  static #onTrack(o, p, h) {
    const n = new Point(-h.y, h.x);
    return Math.abs(dot(subtract(o, p), n)) < 40;
  }

  // the cars, each on two bogies on the track
  place() {
    const { railway, dir } = this;
    this.cars = [];
    for (let k = 0; k < Train.CARS; k++) {
      const from = this.s - dir * k * (Train.CAR + Train.JOINT);
      const a = railway.at(from - dir * 30, this.side);
      const b = railway.at(from - dir * (Train.CAR - 30), this.side);
      const h = normalize(subtract(a, b));
      const c = average(a, b);
      const middle = new Point(c.x + h.x * 0, c.y + h.y * 0);
      const angle = Math.atan2(h.y, h.x);
      const [l, w] = [Train.CAR / 2, 18];
      const polygon = [[l, -w], [l, w], [-l, w], [-l, -w]].map(([x, y]) => ({ x: middle.x + x * h.x - y * h.y, y: middle.y + x * h.y + y * h.x }));
      this.cars.push({ x: middle.x, y: middle.y, angle, polygon, first: k == 0, last: k == Train.CARS - 1, k });
    }
  }
}

// draws the railway, the stations and the trains
class RailRenderer {
  constructor(raised) {
    this.raised = raised;
    this.pictures = new Map();
  }

  static #path(ctx, points) {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  }

  static #offset(points, k) {
    return points.map((p, i) => {
      const q = points[Math.min(points.length - 1, i + 1)];
      const o = points[Math.max(0, i - 1)];
      const h = normalize(subtract(q, o));
      return { x: p.x - h.y * k, y: p.y + h.x * k };
    });
  }

  /* the part of a track in sight, with a few points more at both ends, and how far along the line it
     starts (`from`), so the sleepers stay in the same place; null: none of it */
  static #part(t, seen) {
    const { points } = t;
    if (!t.marks) {
      t.marks = [0];
      for (let i = 1; i < points.length; i++) t.marks.push(t.marks[i - 1] + distance(points[i - 1], points[i]));
    }
    const visible = (p) => seen({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }, 80);
    const first = points.findIndex(visible);
    if (first < 0) return null;
    const start = Math.max(0, first - 3);
    return { points: points.slice(start, points.findLastIndex(visible) + 4), from: t.marks[start] };
  }

  // the ballast, the sleepers and the rails: before the roads, which go over them
  drawTracks(ctx, railway, seen) {
    const tracks = railway.tracks.filter((t) => seen(t, 200)).map((t) => RailRenderer.#part(t, seen)).filter(Boolean);
    ctx.lineJoin = ctx.lineCap = "round";
    for (const [width, color] of [[74, "#a39b8f"], [62, "#b5ad9f"]]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      for (const t of tracks) {
        RailRenderer.#path(ctx, t.points);
        ctx.stroke();
      }
    }
    this.#rails(ctx, tracks);
    // the platforms and the stations
    for (const s of railway.stations) {
      if (s.away) continue;
      const { x, y } = railway.at((s.s0 + s.s1) / 2);
      if (seen({ x0: x, y0: y, x1: x, y1: y }, 500)) this.#platform(ctx, railway, s);
    }
    // a buffer stop at both ends
    for (const s of railway.stations[1].away ? [8] : [8, railway.length - 8]) {
      const p = railway.at(s);
      const n = new Point(-p.h.y, p.h.x);
      ctx.lineCap = "butt";
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#c62828";
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(p.x - n.x * 18, p.y - n.y * 18);
      ctx.lineTo(p.x + n.x * 18, p.y + n.y * 18);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  #rails(ctx, lines) {
    ctx.lineCap = "butt";
    ctx.lineWidth = 30;
    ctx.strokeStyle = "#8a8278";
    ctx.setLineDash([5, 8]);
    for (const { points, from } of lines) {
      ctx.lineDashOffset = from;
      RailRenderer.#path(ctx, points);
      ctx.stroke();
    }
    ctx.lineDashOffset = 0;
    ctx.setLineDash([]);
    for (const [w, c] of [[3.4, "#5b6068"], [1.3, "#d6dade"]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      for (const { points } of lines) {
        for (const k of [-8, 8]) {
          RailRenderer.#path(ctx, RailRenderer.#offset(points, k));
          ctx.stroke();
        }
      }
    }
  }

  // over the road: the crossing panels and the rails
  drawCrossings(ctx, railway, near) {
    for (const c of railway.crossings) {
      if (!near(c.center, 300)) continue;
      const lines = [-1, 1].map((side) => {
        const pts = [];
        for (let s = c.s - 110; s <= c.s + 110; s += 10) pts.push(railway.at(s, side));
        return pts;
      });
      ctx.lineCap = "butt";
      ctx.lineWidth = 34;
      ctx.strokeStyle = "#575c63";
      for (const p of lines) {
        RailRenderer.#path(ctx, p);
        ctx.stroke();
      }
      for (const [w, col] of [[3.4, "#4a4f56"], [1.3, "#c7ccd1"]]) {
        ctx.lineWidth = w;
        ctx.strokeStyle = col;
        for (const p of lines) {
          for (const k of [-8, 8]) {
            RailRenderer.#path(ctx, RailRenderer.#offset(p, k));
            ctx.stroke();
          }
        }
      }
    }
  }

  #platform(ctx, railway, st) {
    const { s0, s1, side } = st;
    const along = [];
    for (let s = s0; s <= s1; s += 20) along.push(railway.at(s));
    const edge = RailRenderer.#offset(along, side * 24);
    const out = RailRenderer.#offset(along, side * 78);
    // the square in front, up to the pavement
    const at = (u, v) => add(add(st.tip, scale(st.h, u)), scale(st.n, v));
    ctx.fillStyle = "#c9c3b7";
    RailRenderer.#path(ctx, [at(14, -190), at(14, 190), at(200, 190), at(200, -190)]);
    ctx.fill();
    ctx.strokeStyle = "rgba(90, 84, 74, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let v = -190; v <= 190; v += 19) {
      const [p, q] = [at(14, v), at(200, v)];
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    for (let u = 33; u < 200; u += 19) {
      const [p, q] = [at(u, -190), at(u, 190)];
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
    // bicycles next to the door
    for (let k = 0; k < 9; k++) {
      const [p, q] = [at(152, 112 + k * 8), at(176, 112 + k * 8)];
      ctx.strokeStyle = ["#2b5fb3", "#c0392b", "#2c3036", "#2f7d32"][k % 4];
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
    ctx.fillStyle = "#cfcac0";
    RailRenderer.#path(ctx, [...edge, ...out.reverse()]);
    ctx.fill();
    // the white edge and the yellow line not to cross
    ctx.lineCap = "butt";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#f4f1ea";
    RailRenderer.#path(ctx, edge);
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#f2c230";
    RailRenderer.#path(ctx, RailRenderer.#offset(along, side * 32));
    ctx.stroke();
  }

  // the roof over the platform and the station building, and the people waiting
  drawStations(ctx, railway, near, eye) {
    for (const st of railway.stations) {
      if (st.away) {
        this.#hill(ctx, st, near, eye);
        continue;
      }
      const mid = railway.at((st.s0 + st.s1) / 2);
      if (!near(mid, 700)) continue;
      const n = new Point(-mid.h.y * st.side, mid.h.x * st.side);
      const at = (u, v) => add(add(mid, scale(mid.h, u)), scale(n, v));
      // people on the platform
      for (let k = 0; k < st.waiting; k++) {
        const p = at(-150 + ((k * 53) % 300), 50 + ((k * 17) % 20));
        ctx.fillStyle = Person.COLORS[(k * 5 + st.end) % Person.COLORS.length];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, 7);
        ctx.fill();
        ctx.fillStyle = Person.HAIR[(k * 3) % Person.HAIR.length];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6, 0, 7);
        ctx.fill();
      }
      // the canopy over the platform
      this.#block(ctx, eye, [at(-170, 36), at(170, 36), at(170, 72), at(-170, 72)], 22, "#8f98a3", "#b8c0c8");
      // the station: across the end of the track, with the doors to the street
      const by = (u, v) => add(add(st.tip, scale(st.h, u)), scale(st.n, v));
      const base = [by(38, -150), by(38, 150), by(140, 150), by(140, -150)];
      this.#block(ctx, eye, base, 46, "#b9876a", "#e6e1d8", st.name);
    }
  }

  // the hill the line goes into: over the trains, so they drive in and are gone
  #hill(ctx, st, near, eye) {
    const { tip, h, n } = st;
    const at = (u, v) => add(add(tip, scale(h, u)), scale(n, v));
    const mid = at(-330, 0);
    if (!near(mid, 900)) return;
    const { hash } = TownRenderer;
    const grass = this.season.grass.base;
    const ring = (k, up) =>
      Array.from({ length: 34 }, (_, i) => {
        const a = (i / 34) * 6.283;
        const wob = 1 + 0.06 * Math.sin(a * 3 + 1) + 0.04 * Math.sin(a * 5 + 2);
        // straight at the mouth, where the track goes in
        const u = Math.max(-372, Math.cos(a) * 470 * wob);
        return this.raised(at(-330 + u * k, Math.sin(a) * 300 * wob * k), eye, up);
      });
    const shape = (points, color) => {
      ctx.fillStyle = color;
      RailRenderer.#path(ctx, points);
      ctx.closePath();
      ctx.fill();
    };
    shape(ring(1.03, 0), "rgba(20, 40, 20, 0.25)");
    for (const [k, up, light] of [[1, 0, 0.18], [0.94, 30, 0.1], [0.84, 60, 0], [0.7, 84, -0.06], [0.52, 102, -0.12], [0.3, 112, -0.18]]) {
      shape(ring(k, up), grass);
      shape(ring(k, up), light > 0 ? `rgba(16, 40, 20, ${light})` : `rgba(240, 255, 200, ${-light})`);
    }
    // the mouth, in a wall of stone
    const wall = (v0, v1, z0, z1, color) => shape([this.raised(at(-704, v0), eye, z0), this.raised(at(-704, v1), eye, z0), this.raised(at(-704, v1), eye, z1), this.raised(at(-704, v0), eye, z1)], color);
    ctx.lineCap = "butt";
    const [p, q] = [at(-708, -74), at(-708, 74)].map((p) => this.raised(p, eye, 52));
    wall(-74, 74, 0, 52, "#8f8a80");
    wall(-30, 30, 0, 40, "#15181c");
    ctx.strokeStyle = "#d6d0c4";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
    // trees on it
    for (let i = 0; i < 16; i++) {
      const a = hash(i, 3) * 6.28;
      const k = 0.25 + hash(i, 4) * 0.6;
      const c = this.raised(at(-330 + Math.cos(a) * 340 * k, Math.sin(a) * 270 * k), eye, 108 - k * 60);
      const r = 17 + hash(i, 5) * 16;
      for (const [f, d] of [[1, 0.5], [0.75, 0.68], [0.45, 0.85]]) {
        ctx.fillStyle = `rgb(${this.season.leaf(hash(i, 6) * 0.7).map((x) => Math.round(x * d))})`;
        ctx.beginPath();
        ctx.arc(c.x - r * (1 - f) * 0.4, c.y - r * (1 - f) * 0.4, r * f, 0, 7);
        ctx.fill();
      }
    }
  }

  #block(ctx, eye, base, height, wall, roof, name) {
    const up = (p) => this.raised(p, eye, height);
    const top = base.map(up);
    const middle = average(base[0], base[2]);
    for (let i = 0; i < 4; i++) {
      const [p, q] = [base[i], base[(i + 1) % 4]];
      const m = average(p, q);
      if (dot(subtract(m, middle), subtract(eye, m)) <= 0) continue;
      ctx.fillStyle = wall;
      RailRenderer.#path(ctx, [p, q, up(q), up(p)]);
      ctx.fill();
    }
    ctx.fillStyle = roof;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.18)";
    ctx.lineWidth = 2;
    RailRenderer.#path(ctx, top);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (!name) return;
    const h = subtract(top[1], top[0]);
    let turn = Math.atan2(h.y, h.x);
    if (Math.cos(turn) < 0) turn += Math.PI;
    const c = average(top[0], top[2]);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(turn);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#1f4e9c";
    ctx.font = "800 16px system-ui, sans-serif";
    ctx.fillText("STATION", 0, -16);
    ctx.fillStyle = "#333b45";
    ctx.font = "800 30px system-ui, sans-serif";
    ctx.fillText(name.toUpperCase(), 0, 12);
    ctx.restore();
  }

  // one car from above, nose to the right: white, a blue band along the sides, yellow doors and noses
  #car(kind) {
    if (!this.pictures.has(kind)) {
      const K = 3;
      const [L, W] = [Train.CAR, 38];
      const c = document.createElement("canvas");
      c.width = L * K;
      c.height = W * K;
      const g = c.getContext("2d");
      g.scale(K, K);
      const box = (x, y, w, h, r, fill) => {
        g.fillStyle = fill;
        g.beginPath();
        g.roundRect(x, y, w, h, r);
        g.fill();
      };
      const nose = kind != "middle";
      const r = nose ? [16, 4, 4, 16] : 4; // the front of a first car is to the right
      const flip = kind == "back";
      if (flip) {
        g.translate(L, W);
        g.rotate(Math.PI);
      }
      box(1, 1, L - 2, W - 2, nose ? [4, 16, 16, 4] : 4, "#1d4f9c"); // the sides: blue
      box(1, 4.5, L - 2, W - 9, nose ? [3, 14, 14, 3] : 3, "#f7f8f6"); // the white roof
      // windows along the sides
      for (let x = 14; x < L - 22; x += 15) {
        box(x, 1.6, 11, 2.2, 0.8, "#2a3a4c");
        box(x, W - 3.8, 11, 2.2, 0.8, "#2a3a4c");
      }
      // yellow doors
      for (const x of [L * 0.22, L * 0.62]) {
        box(x, 0.8, 9, 3.6, 0.8, "#f5c400");
        box(x, W - 4.4, 9, 3.6, 0.8, "#f5c400");
      }
      // on the roof
      box(24, 11, 34, 16, 3, "#d3d8dd");
      box(L - 70, 11, 34, 16, 3, "#d3d8dd");
      for (let x = 27; x < 56; x += 4) box(x, 13, 1.5, 12, 0.5, "#aeb5bc");
      if (kind == "middle") {
        // the pantograph
        g.strokeStyle = "#3b4048";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(L / 2 - 20, W / 2);
        g.lineTo(L / 2, W / 2 - 9);
        g.lineTo(L / 2 + 20, W / 2);
        g.lineTo(L / 2, W / 2 + 9);
        g.closePath();
        g.stroke();
        box(L / 2 - 2, W / 2 - 12, 4, 24, 1, "#3b4048");
      }
      if (nose) {
        box(L - 26, 4.5, 24, W - 9, [3, 14, 14, 3], "#f5c400"); // the yellow nose
        box(L - 18, 7, 13, W - 14, [2, 9, 9, 2], "#1c2733"); // and its windscreen
        box(L - 15, 9, 4, 5, 1, "rgba(255, 255, 255, 0.3)");
      }
      this.pictures.set(kind, c);
    }
    return this.pictures.get(kind);
  }

  drawTrains(ctx, railway, near) {
    for (const t of railway.trains) {
      for (const c of t.cars) {
        if (!near(c, 250)) continue;
        const kind = c.first ? "front" : c.last ? "back" : "middle";
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.angle);
        // its shadow
        ctx.fillStyle = "rgba(16, 22, 48, 0.25)";
        ctx.fillRect(-Train.CAR / 2 + 6, -15, Train.CAR, 38);
        ctx.drawImage(this.#car(kind), -Train.CAR / 2, -19, Train.CAR, 38);
        ctx.restore();
      }
      // the joints between the cars
      for (let k = 1; k < t.cars.length; k++) {
        const [a, b] = [t.cars[k - 1], t.cars[k]];
        const p = average(a.polygon[2], a.polygon[3]);
        const q = average(b.polygon[0], b.polygon[1]);
        const m = average(p, q);
        if (!near(m, 100)) continue;
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate((a.angle + b.angle) / 2 + (Math.abs(a.angle - b.angle) > Math.PI ? Math.PI : 0));
        ctx.fillStyle = "#2b2f35";
        ctx.fillRect(-6, -14, 12, 28);
        ctx.restore();
      }
    }
  }
}
