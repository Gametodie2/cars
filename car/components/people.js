/* The people in town. They walk along the footpaths and now and then cross at a zebra crossing.
   Each has a small neural network of its own (6 inputs, 8 hidden, 3 outputs), bred with the same
   kind of evolution as the cars (train-people.js):
     in:  path bends left, path bends right, standing at the kerb, a car coming,
          something in the way on the left, or on the right (posts, signs, other people)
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
    this.#smoothen();
    this.marks = [0]; // how far along each point is
    this.points.forEach((p, i) => {
      this.marks.push(this.marks[i] + distance(p, this.points[(i + 1) % this.points.length]));
    });
    this.length = this.marks[this.points.length];
  }

  // points 10 px apart, and no kinks in the corners
  #smoothen() {
    const even = [];
    this.points.forEach((p, i) => {
      const q = this.points[(i + 1) % this.points.length];
      const n = Math.max(1, Math.round(distance(p, q) / 10));
      for (let k = 0; k < n; k++) even.push(lerp2D(p, q, k / n));
    });
    let { length: n } = even;
    for (let round = 0; round < 8; round++) {
      const was = even.map((p) => ({ x: p.x, y: p.y }));
      for (let i = 0; i < n; i++) {
        const [a, b, c] = [was[(i + n - 1) % n], was[i], was[(i + 1) % n]];
        even[i] = new Point((a.x + 2 * b.x + c.x) / 4, (a.y + 2 * b.y + c.y) / 4);
      }
    }
    this.points = even;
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
  // is this next to the motorway? Worked out once per square of 20 px
  isMotorway(p) {
    const key = Math.round(p.x / 20) + "," + Math.round(p.y / 20);
    this.known ||= new Map();
    if (!this.known.has(key)) this.known.set(key, this.motorway.some((m) => m.distanceToPoint(p) < 110));
    return this.known.get(key);
  }

  // the posts around p: they are sorted into squares of 100 px
  near(p) {
    if (!this.squares) {
      this.squares = new Map();
      for (const post of this.posts || []) {
        const [x, y] = [Math.floor(post.x / 100), Math.floor(post.y / 100)];
        for (const i of [-1, 0, 1]) {
          for (const j of [-1, 0, 1]) {
            const key = x + i + "," + (y + j);
            if (!this.squares.has(key)) this.squares.set(key, []);
            this.squares.get(key).push(post);
          }
        }
      }
    }
    return this.squares.get(Math.floor(p.x / 100) + "," + Math.floor(p.y / 100)) || [];
  }

  constructor(world) {
    this.motorway = [...(world.motorways || []), ...(world.ramps || []), ...(world.bridges || [])].map(([a, b]) => new Segment(world.graph.points[a], world.graph.points[b]));
    this.paths = Footpath.all(world);
    this.doors = []; // { path, s, kerb, other: the one on the other side }
    for (const c of world.markings.filter((m) => m instanceof Crossing)) {
      const across = perpendicular(normalize(c.directionVector));
      const ends = [1, -1].map((side) => {
        const kerb = add(c.center, scale(across, side * (c.width / 2 + 14)));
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
  static INPUTS = ["Path bends left", "Path bends right", "At the kerb", "Car coming", "In the way, left", "In the way, right"];
  static OUTPUTS = ["Left", "Right", "Walk"];
  static TURN = 0.06; // how fast it turns
  static REACH = 42; // how far ahead it minds posts and people
  static ROOM = 6; // how much room it wants next to them
  static AHEAD = 42; // the point on the path it walks towards

  static COLORS = ["#ff7043", "#5c6bc0", "#26a69a", "#ec407a", "#8d6e63", "#ffee58", "#ab47bc", "#eeeeee"];
  static HAIR = ["#3e2723", "#5d4037", "#212121", "#c9a15a", "#8d4a2b", "#9e9e9e"];
  static SKIN = ["#f6d3b3", "#e8b48c", "#c98d62", "#8d5a3b", "#5f3c28"];
  static TROUSERS = ["#2f3b55", "#3a3a40", "#6b5b4b", "#4a6079", "#7b8087"];
  static STYLES = ["short", "long", "bun", "cap", "bald"];

  constructor(footpaths, brain) {
    this.brain = JSON.parse(JSON.stringify(brain));
    this.footpaths = footpaths;
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    this.color = pick(Person.COLORS);
    this.hair = pick(Person.HAIR);
    // what they look like
    this.skin = pick(Person.SKIN);
    this.trousers = pick(Person.TROUSERS);
    this.style = pick(Person.STYLES);
    this.extra = pick(["backpack", "bag", null, null]);
    this.child = Math.random() < 0.18;
    this.size = this.child ? 0.4 : 0.52 + Math.random() * 0.06; // to scale: shoulders a third of a car
    this.stride = 0; // 0 standing still .. 1 walking, for the drawing
    this.look = Math.random() * 9;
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
    const here = this.path.at(this.s + this.way * Person.AHEAD);
    return here;
  }

  // the closest car that is coming towards the crossing: 0 none, 1 here
  #carComing(cars) {
    let most = 0;
    this.sees = [];
    const { center } = this.door.crossing;
    for (const c of cars) {
      const d = distance(c, center);
      if (d > 330) continue;
      const coming = dot(subtract(center, c), new Point(-Math.sin(c.angle), -Math.cos(c.angle))) > 0;
      if (d > 38 && !(coming && Math.abs(c.speed) > 0.15)) continue;
      most = Math.max(most, 1 - d / 330);
      this.sees.push(c);
    }
    return most;
  }

  /* what is in the way, a few steps ahead: [on the left, on the right], 0 nothing .. 1 here */
  #inTheWay(people, cars) {
    const ahead = [0, 0];
    this.blocks = null;
    const cos = Math.cos(this.heading);
    const sin = Math.sin(this.heading);
    const feel = (o, r) => {
      const dx = o.x - this.x;
      const dy = o.y - this.y;
      if (dx > 50 || dx < -50 || dy > 50 || dy < -50) return;
      const far = dx * cos + dy * sin;
      const aside = dy * cos - dx * sin; // to the right
      if (far < -2 || far > Person.REACH || Math.abs(aside) > r + Person.ROOM) return;
      const side = aside < 1.5 ? 0 : 1; // right in front counts as left, so two people both step to the right
      const near = 1 - Math.max(0, far) / Person.REACH;
      if (near > ahead[side]) ahead[side] = near;
      if (!this.blocks || near > this.blocks.near) this.blocks = { x: o.x, y: o.y, near };
    };
    if (this.state == "path") for (const p of this.footpaths.near(this)) feel(p, p.r);
    // people who come towards you or stand still, not those who walk along with you; and once you are
    // crossing you just go on
    if (this.state == "path") for (const p of people) if (p != this && (!p.walking || Math.cos(p.heading - this.heading) < 0.3)) feel(p, 5);
    if (this.state != "path") for (const c of cars) if (Math.abs(c.speed) < 0.1) feel(c, 18);
    return ahead;
  }

  update(cars, people = []) {
    const goal = (this.goal = this.#target());
    this.sees = [];
    const turn = Math.atan2(goal.y - this.y, goal.x - this.x) - this.heading;
    const bend = Math.atan2(Math.sin(turn), Math.cos(turn)) / Math.PI; // -1 left .. 1 right
    const kerb = this.state == "kerb" ? 1 : 0;
    this.inputs = [Math.max(0, -bend), Math.max(0, bend), kerb, kerb ? this.#carComing(cars) : 0, ...this.#inTheWay(people, cars)];
    this.out = NeuralNetwork.feedForward(this.inputs, this.brain);
    const [left, right, walk] = this.out;
    if (left) this.heading -= Person.TURN;
    if (right) this.heading += Person.TURN;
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
      while (distance(this, this.path.at(this.s + this.way * Person.AHEAD)) < 34) {
        const before = this.s;
        this.s += this.way * 2;
        // nobody walks along the motorway: turn round
        const next = this.path.at(this.s + this.way * Person.AHEAD);
        if (this.footpaths.isMotorway(next)) {
          this.way = -this.way;
          this.s = before + this.way * 60;
          break;
        }
        this.#atDoor(before);
        if (this.state != "path") return;
      }
      return;
    }
    const { kerb, other } = this.door;
    const done = distance(this, kerb);
    if (this.state == "kerb" && done > 18) this.state = "walks";
    if (this.state == "walks" && distance(this, other.kerb) < 16) {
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

  // what it senses: where the path goes, and at the kerb the cars that are coming
  drawSenses(ctx) {
    if (!this.goal) return;
    const line = (to, color) => {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(to.x, to.y, 3, 0, Math.PI * 2);
      ctx.fill();
    };
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    if (this.state == "kerb") {
      // how far it looks
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      ctx.arc(this.door.crossing.center.x, this.door.crossing.center.y, 330, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const car of this.sees) line(car, "#ff4d4d");
    if (this.blocks) line(this.blocks, "#fff");
    line(this.goal, "#ffe14d");
    ctx.restore();
  }

  draw(ctx) {
    // ease in and out of walking and turning: the brain only knows on and off
    this.stride += ((this.walking ? 1 : 0) - this.stride) * 0.12;
    this.facing = this.facing ?? this.heading;
    this.facing += (this.heading - this.facing) * 0.15;
    this.look += 0.045;
    const leg = Math.sin(this.step * (this.child ? 2.4 : 1.8)) * this.stride;
    const twist = leg * 0.16; // shoulders turn against the hips
    // at the kerb: look left and right before crossing
    const glance = this.state == "kerb" ? Math.sin(this.look * 1.6) * 0.9 : Math.sin(this.look * 0.4) * 0.15;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.lineCap = "round";
    const blob = (x, y, rx, ry, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    const limb = (x1, y1, x2, y2, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    blob(3, 4, 10 * this.size, 9 * this.size, "rgba(0,0,0,0.22)");
    ctx.rotate(this.facing);
    ctx.scale(this.size, this.size);

    for (const side of [-1, 1]) {
      const foot = leg * side * 8;
      limb(0, side * 3.2, foot, side * 3.2, 4.2, this.trousers);
      blob(foot + 2, side * 3.2, 3.6, 2.2, "#26262b");
    }

    ctx.rotate(twist);
    for (const side of [-1, 1]) {
      const hand = -leg * side * 7 + 1.5; // arms swing against the legs
      limb(0, side * 8, hand, side * 9.2, 3.8, this.color);
      blob(hand + 1.8, side * 9.2, 2, 2, this.skin);
      if (this.extra == "bag" && side > 0) blob(hand + 1, 12.2, 3.8, 2.2, "#7a4a2a");
    }
    blob(0, 0, 4.8, 8.8, this.color);
    blob(-1.6, 0, 3, 7.4, "rgba(0,0,0,0.12)");
    if (this.extra == "backpack") {
      blob(-5, 0, 3.6, 5.2, "#37474f");
      blob(-6, 0, 1.8, 3.2, "#546e7a");
    }

    ctx.rotate(glance - twist);
    if (this.style == "long") blob(-3.2, 0, 4.2, 4.6, this.hair);
    if (this.style == "bun") blob(-5.6, 0, 2.5, 2.5, this.hair);
    blob(0.8, 0, 4.8, 4.5, this.skin);
    blob(5.4, 0, 1.2, 1, this.skin); // nose
    if (this.style == "cap") {
      blob(3.6, 0, 3.8, 3.4, "rgba(0,0,0,0.75)");
      blob(-0.4, 0, 4.7, 4.6, this.hair);
      blob(-0.4, 0, 1, 1, "rgba(255,255,255,0.6)");
    } else if (this.style == "bald") {
      blob(-3, 0, 1.8, 4, this.hair);
      blob(1, -1, 1.3, 1, "rgba(255,255,255,0.35)");
    } else {
      blob(-0.9, 0, 4.4, 4.7, this.hair);
      blob(-0.6, -1.6, 1.5, 0.9, "rgba(255,255,255,0.16)");
    }
    ctx.restore();
  }
}
