/* The people in town. They walk along the footpaths and now and then cross at a zebra crossing.
   Each has a small neural network of its own (4 inputs, 5 hidden, 3 outputs), bred with the same
   kind of evolution as the cars (train-people.js):
     in:  path bends left, path bends right, standing at the kerb, a car coming
     out: turn left, turn right, walk */

// the edge of every block of houses, as a closed line you can walk along
class Footpath {
  static OUT = 14; // from the edge of the road

  // the road borders are loose segments: chain them into loops and shift those off the road
  static all(world) {
    const key = (p) => Math.round(p.x * 10) + "," + Math.round(p.y * 10);
    const from = new Map();
    for (const s of world.roadBorders) {
      const k = key(s.p1);
      if (!from.has(k)) from.set(k, []);
      from.get(k).push(s);
    }
    const used = new Set();
    const paths = [];
    for (const first of world.roadBorders) {
      const loop = [];
      for (let s = first; s && !used.has(s); ) {
        used.add(s);
        loop.push(s);
        s = (from.get(key(s.p2)) || []).find((n) => !used.has(n));
      }
      const path = new Footpath(loop, world);
      if (path.length > 400) paths.push(path);
    }
    return paths;
  }

  constructor(loop, world) {
    const pieces = loop.filter((s) => s.length() > 0.5);
    this.points = [];
    this.length = 0;
    if (!pieces.length) return;
    const normal = (s) => {
      const d = s.directionVector();
      return new Point(-d.y, d.x);
    };
    // which side is the road on?
    const long = pieces.reduce((a, s) => (s.length() > a.length() ? s : a));
    const middle = average(long.p1, long.p2);
    const toRoad = (p) => Math.min(...world.graph.segments.map((g) => g.distanceToPoint(p)));
    const out = toRoad(add(middle, scale(normal(long), 5))) > toRoad(middle) ? Footpath.OUT : -Footpath.OUT;
    pieces.forEach((s, i) => {
      const before = pieces[(i + pieces.length - 1) % pieces.length];
      const n = add(normal(before), normal(s));
      const unit = magnitude(n) > 0.2 ? normalize(n) : normal(s);
      this.points.push(add(s.p1, scale(unit, out)));
    });
    this.marks = [0]; // how far along each point is
    this.points.forEach((p, i) => {
      this.marks.push(this.marks[i] + distance(p, this.points[(i + 1) % this.points.length]));
    });
    this.length = this.marks[this.points.length];
  }

  at(s) {
    s = ((s % this.length) + this.length) % this.length;
    let lo = 0;
    let hi = this.points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.marks[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    const a = this.points[lo];
    const b = this.points[(lo + 1) % this.points.length];
    return lerp2D(a, b, (s - this.marks[lo]) / (this.marks[lo + 1] - this.marks[lo] || 1));
  }

  // the place on this path nearest to p
  nearest(p) {
    let best = { away: Infinity, s: 0 };
    this.points.forEach((a, i) => {
      const b = this.points[(i + 1) % this.points.length];
      const len = distance(a, b) || 1;
      const t = Math.max(0, Math.min(1, dot(subtract(p, a), subtract(b, a)) / (len * len)));
      const away = distance(p, lerp2D(a, b, t));
      if (away < best.away) best = { away, s: this.marks[i] + t * len };
    });
    return best;
  }
}

// the footpaths, and where the zebra crossings join them
class Footpaths {
  constructor(world) {
    this.paths = Footpath.all(world);
    this.doors = []; // { path, s, kerb, other: the one on the other side }
    for (const c of world.markings.filter((m) => m instanceof Crossing)) {
      const across = perpendicular(normalize(c.directionVector));
      const ends = [1, -1].map((side) => {
        const kerb = add(c.center, scale(across, side * 64));
        const spots = this.paths.map((path) => ({ path, kerb, crossing: c, ...path.nearest(kerb) }));
        return spots.sort((a, b) => a.away - b.away)[0];
      });
      if (ends.some((e) => !e || e.away > 30)) continue;
      ends[0].other = ends[1];
      ends[1].other = ends[0];
      this.doors.push(...ends);
    }
  }
}

class Person {
  static COLORS = ["#ff7043", "#5c6bc0", "#26a69a", "#ec407a", "#8d6e63", "#ffee58", "#ab47bc", "#eeeeee"];
  static HAIR = ["#3e2723", "#5d4037", "#212121", "#c9a15a", "#8d4a2b", "#9e9e9e"];

  constructor(footpaths, brain) {
    this.brain = JSON.parse(JSON.stringify(brain));
    this.footpaths = footpaths;
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    this.color = pick(Person.COLORS);
    this.hair = pick(Person.HAIR);
    this.pace = 0.55 + Math.random() * 0.35; // everybody their own speed
    this.way = Math.random() < 0.5 ? 1 : -1;
    // near a crossing, so there is something to see
    const door = pick(footpaths.doors);
    this.path = door.path;
    this.s = door.s + (Math.random() - 0.5) * 900;
    this.state = "path"; // -> "kerb" (about to cross) -> "walks" (on the zebra) -> "path"
    Object.assign(this, this.path.at(this.s));
    this.heading = Math.random() * 6.28;
    this.walking = false;
    this.step = Math.random() * 9;
    this.out = [0, 0, 0];
  }

  // what cars have to stop for
  get onRoad() {
    return this.state != "path";
  }

  #target() {
    if (this.state != "path") return this.door.other.kerb;
    const here = this.path.at(this.s + this.way * 24);
    return here;
  }

  // the closest car that is coming towards the crossing: 0 none, 1 here
  #carComing(cars) {
    let most = 0;
    const { center } = this.door.crossing;
    for (const c of cars) {
      const d = distance(c, center);
      if (d > 330) continue;
      const coming = dot(subtract(center, c), new Point(-Math.sin(c.angle), -Math.cos(c.angle))) > 0;
      if (d < 55 || (coming && Math.abs(c.speed) > 0.15)) most = Math.max(most, 1 - d / 330);
    }
    return most;
  }

  update(cars) {
    const goal = this.#target();
    const turn = Math.atan2(goal.y - this.y, goal.x - this.x) - this.heading;
    const bend = Math.atan2(Math.sin(turn), Math.cos(turn)) / Math.PI; // -1 left .. 1 right
    const kerb = this.state == "kerb" ? 1 : 0;
    this.inputs = [Math.max(0, -bend), Math.max(0, bend), kerb, kerb ? this.#carComing(cars) : 0];
    this.out = NeuralNetwork.feedForward(this.inputs, this.brain);
    const [left, right, walk] = this.out;
    if (left) this.heading -= 0.09;
    if (right) this.heading += 0.09;
    this.walking = !!walk;
    if (walk) {
      this.x += Math.cos(this.heading) * this.pace;
      this.y += Math.sin(this.heading) * this.pace;
      this.step += 0.16;
    }
    this.#where(goal);
  }

  #where(goal) {
    if (this.state == "path") {
      // move the target along as the person gets nearer to it
      while (distance(this, this.path.at(this.s + this.way * 24)) < 20) {
        const before = this.s;
        this.s += this.way * 2;
        this.#atDoor(before);
        if (this.state != "path") return;
      }
      return;
    }
    const { kerb, other } = this.door;
    const done = distance(this, kerb);
    if (this.state == "kerb" && done > 18) this.state = "walks";
    if (this.state == "walks" && distance(this, other.kerb) < 12) {
      this.state = "path";
      this.path = other.path;
      this.s = other.s;
      this.way = Math.random() < 0.5 ? 1 : -1;
      this.lastDoor = this.door.crossing;
    }
  }

  // does this step pass a zebra crossing, and does the person feel like crossing?
  #atDoor(before) {
    const { length } = this.path;
    const wrap = (s) => ((s % length) + length) % length;
    for (const d of this.footpaths.doors) {
      if (d.path != this.path) continue;
      const gap = wrap(d.s - before + length / 2) - length / 2;
      const passed = this.way > 0 ? gap > 0 && gap <= 2 : gap < 0 && gap >= -2;
      if (!passed || d.crossing == this.lastDoor) continue;
      this.lastDoor = d.crossing;
      if (distance(this, d.kerb) < 40 && Math.random() < 0.6) {
        this.door = d;
        this.state = "kerb";
      }
      return;
    }
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.heading);
    const swing = this.walking ? Math.sin(this.step * 1.6) * 5 : 0;
    ctx.fillStyle = "#2b2b33"; // feet
    ctx.fillRect(swing - 3, -6, 7, 4);
    ctx.fillRect(-swing - 3, 2, 7, 4);
    ctx.fillStyle = this.color; // shoulders
    ctx.beginPath();
    ctx.ellipse(0, 0, 5, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.hair;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
