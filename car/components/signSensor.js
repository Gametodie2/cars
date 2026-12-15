/* The car's eyes. A narrow fan of rays from the front of the car, next to the ones that feel the
   road sides. A ray reports the first thing it hits: a stop line, a traffic light (and its colour),
   or a road side, which blocks the view. That is all the car knows about signs: it has no map of
   them, so they can be anywhere. New kinds of signs only need a new entry in `signsOf`. */
const SIGHT = 350;

// everything the eyes could see: a line on the road, readable from the front only
function signsOf(world) {
  const signs = [];
  for (const m of world.markings) {
    const front = scale(m.directionVector, -1); // the way you drive when you can read it
    if (m instanceof Stop) signs.push({ kind: "stop", line: [m.border.p1, m.border.p2], front });
    if (m instanceof SpeedLimit) signs.push({ kind: "limit", line: m.board, front, limit: m.limit, pieces: m.pieces });
    if (m instanceof LaneArrow) signs.push({ kind: "arrow", line: m.board, front, marking: m });
    if (m instanceof Light) {
      const side = scale(perpendicular(m.directionVector), m.width / 2);
      signs.push({ kind: "light", line: [add(m.center, side), subtract(m.center, side)], front, marking: m });
    }
  }
  return signs;
}

/* The signs that may be near a place, in the same order as in the list: they never move, so they are
   sorted into squares once. Everything up to SIGNS_NEAR px away is in it (and some that are further) */
const SIGNS_NEAR = SIGHT + 60;
const signSquares = new WeakMap(); // list of signs -> square -> signs
const NO_SIGNS = [];
function signsNear(signs, p) {
  let squares = signSquares.get(signs);
  if (!squares) {
    squares = new Map();
    for (const s of signs) {
      const x = Math.floor(s.line[0].x / SIGNS_NEAR);
      const y = Math.floor(s.line[0].y / SIGNS_NEAR);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const key = (x + i) * 65536 + (y + j);
          if (!squares.has(key)) squares.set(key, []);
          squares.get(key).push(s);
        }
      }
    }
    signSquares.set(signs, squares);
  }
  return squares.get(Math.floor(p.x / SIGNS_NEAR) * 65536 + Math.floor(p.y / SIGNS_NEAR)) || NO_SIGNS;
}

class SignSensor {
  static RAYS = 5;
  static SPREAD = 0.3; // rad

  static STOP_ZONE = 80; // a stop only counts this close to the line (the nose is 25 px ahead of the middle)
  static STOP_FRAMES = 60; // stand still this long: one second

  constructor(car) {
    this.car = car;
    this.rays = [];
    this.hits = [];
    this.stood = 0; // frames it has been standing at the stop line it sees
    this.stopped = false; // its memory: "I have already stopped for the line I see"
    this.limit = 50; // its memory too: the last speed limit it saw (in town it is 50)
    this.unseen = 0; // frames since it last saw a stop line
  }

  // where it looks from
  get from() {
    return { x: this.car.x, y: this.car.y };
  }

  static CAR_SPREAD = 0.8; // it watches for other cars a bit wider than for signs...
  static CAR_SIDE = 170; // ...but not as far to the sides

  /* the nearest car in front of it: a fan of rays again. Oncoming and crossing cars don't count: they have their own
     lane, and junctions decide who goes first */
  lookForCars(cars) {
    const { car } = this;
    this.carHit = null;
    const [fx, fy] = [-Math.sin(car.angle), -Math.cos(car.angle)];
    const inFront = cars.filter((c) => {
      // too far away, or behind it: no ray gets there
      const [dx, dy] = [c.x - car.x, c.y - car.y];
      if (dx * dx + dy * dy > (SIGHT + 70) ** 2 || dx * fx + dy * fy < -70) return false;
      if (!c.polygon || Math.cos(c.angle - car.angle) <= 0.4) return false;
      // on the motorway and on wide roads: only those in its own lane
      return !((car.fast && c.fast) || (car.wide && c.wide)) || Math.abs((c.x - car.x) * Math.cos(car.angle) - (c.y - car.y) * Math.sin(car.angle)) < 36;
    });
    if (!inFront.length) return;
    for (let i = 0; i < 11; i++) {
      const turn = lerp(SignSensor.CAR_SPREAD / 2, -SignSensor.CAR_SPREAD / 2, i / 10);
      const reach = Math.abs(turn) < 0.1 ? SIGHT : SignSensor.CAR_SIDE;
      const a = car.angle + turn;
      const from = this.from;
      const to = { x: from.x - Math.sin(a) * reach, y: from.y - Math.cos(a) * reach };
      for (const c of inFront) {
        for (let k = 0; k < c.polygon.length; k++) {
          const t = hitOffset(from, to, c.polygon[k], c.polygon[(k + 1) % 4]);
          const away = t * reach;
          if (t >= 0 && (!this.carHit || away < this.carHit.away)) this.carHit = { x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t), away };
        }
      }
    }
  }

  look(roadBorders, signs) {
    const { car } = this;
    const heading = { x: -Math.sin(car.angle), y: -Math.cos(car.angle) };
    const inReach = signsNear(signs, car).filter(
      (s) => Math.abs(s.line[0].x - car.x) < SIGHT + 60 && Math.abs(s.line[0].y - car.y) < SIGHT + 60 &&
        s.front.x * heading.x + s.front.y * heading.y > 0.7
    );
    this.#lookAside(inReach);
    this.rays = [];
    this.hits = [];
    const { from } = this;
    for (let i = 0; i < SignSensor.RAYS; i++) {
      const a = car.angle + lerp(SignSensor.SPREAD / 2, -SignSensor.SPREAD / 2, i / (SignSensor.RAYS - 1));
      const ray = [
        from,
        { x: from.x - Math.sin(a) * SIGHT, y: from.y - Math.cos(a) * SIGHT },
      ];
      this.rays.push(ray);
      if (!inReach.length) continue;
      let wall = 1;
      for (const b of roadBorders) {
        const t = hitOffset(ray[0], ray[1], b[0], b[1]);
        if (t >= 0 && t < wall) wall = t;
      }
      for (const s of inReach) {
        if (s.kind == "limit") continue;
        const t = getIntersection(ray[0], ray[1], s.line[0], s.line[1]);
        if (t && t.offset < wall) this.hits.push({ ray: i, kind: s.kind, color: s.kind == "light" ? s.marking.state : null, sign: s, x: t.x, y: t.y, away: t.offset * SIGHT });
      }
    }
    this.#remember();
    this.#readArrows();
  }

  // the arrow on its own lane, remembered until the junction
  #readArrows() {
    const { car } = this;
    if (!car.wide) return (this.arrows = null);
    const hits = this.hits.filter((h) => h.kind == "arrow");
    // (one of its own lane: not of the lane next to it)
    const own = hits.filter(({ sign: { marking: m } }) => Math.abs((m.center.x - car.x) * Math.cos(car.angle) - (m.center.y - car.y) * Math.sin(car.angle)) < 24);
    if (own.length) this.arrows = own.reduce((a, b) => (b.away < a.away ? b : a)).sign.marking.ways;
  }

  // speed limits stand next to the road, so for those it has a few rays to the right
  #lookAside(signs) {
    const { car } = this;
    this.limitHit = null;
    for (let i = 0; i < 6; i++) {
      const a = car.angle - lerp(0.18, 0.7, i / 5);
      const from = this.from;
      const to = { x: from.x - Math.sin(a) * 230, y: from.y - Math.cos(a) * 230 };
      for (const s of signs) {
        if (s.kind != "limit") continue;
        if (s.pieces && car.nav && !s.pieces.has(car.nav.piece) && !s.pieces.has(car.nav.nextPiece)) continue; // it is for another road
        const t = getIntersection(from, to, s.line[0], s.line[1]);
        if (t && (!this.limitHit || t.offset < this.limitHit.offset)) this.limitHit = { ...t, limit: s.limit };
      }
    }
    // 120 is for cars: a truck keeps to 70 there
    if (this.limitHit) this.limit = car.truck || car.bus ? Math.min(70, this.limitHit.limit) : this.limitHit.limit;
  }

  /* people on (or about to step onto) the road in front of it: how far ahead they are */
  lookForPeople(people) {
    const { car } = this;
    const fx = -Math.sin(car.angle);
    const fy = -Math.cos(car.angle);
    this.person = null;
    for (const p of people) {
      if (!p.onRoad) continue;
      const ahead = (p.x - car.x) * fx + (p.y - car.y) * fy;
      const aside = Math.abs((p.x - car.x) * fy - (p.y - car.y) * fx);
      if (ahead < 10 || ahead > SIGHT || aside > 110) continue;
      // still at the kerb, and too close to stop for anyway: drive on, they'll wait
      if (p.state == "kerb" && ahead < (car.speed > 0.4 ? 110 : 45)) continue;
      if (!this.person || ahead < this.person.away) this.person = { x: p.x, y: p.y, away: ahead };
    }
  }

  nearest(kind) {
    let best = null;
    for (const h of this.hits) if (h.kind == kind && (!best || h.away < best.away)) best = h;
    return best;
  }

  #remember() {
    const stop = this.nearest("stop");
    if (!stop) {
      this.stood = 0;
      // out of sight for a while: that line is behind it, the next one is a new one
      if (++this.unseen > 30) this.stopped = false;
      return;
    }
    this.unseen = 0;
    const still = stop.away < SignSensor.STOP_ZONE && Math.abs(this.car.speed) < 0.05;
    this.stood = still ? this.stood + 1 : 0;
    if (this.stood >= SignSensor.STOP_FRAMES) this.stopped = true;
  }

  /* what the neural network gets: one sensor per colour of light and one for the stop line.
     Each is 0 when it sees nothing, rising to 1 as the thing it sees gets close. */
  inputs() {
    const { car } = this;
    const light = this.nearest("light");
    const stop = this.nearest("stop");
    this.lightColor = light ? light.color : null; // for the dashboard
    const close = (hit) => 1 - hit.away / SIGHT;
    return [
      ...["red", "yellow", "green"].map((c) => (light && light.color == c ? close(light) : 0)),
      stop && !this.stopped ? close(stop) : 0, // goes quiet once it has stopped for this line
      this.carHit ? close(this.carHit) : 0, // a car in front of it
      car.wait == null ? 0 : close({ away: Math.max(0, car.wait) }), // someone else has the junction: how close its waiting line is
      ...[30, 50, 70].map((l) => (this.limit == l ? 1 : 0)), // the speed limit, from the last sign it saw
      this.person ? close(this.person) : 0, // somebody crossing the road
      this.limit == 120 ? 1 : 0, // the motorway
      // a wide road: what the arrow on its lane says, and where the sat nav wants to go
      ...["left", "straight", "right"].map((w) => (this.arrows && this.arrows.includes(w) ? 1 : 0)),
      ...["left", "straight", "right"].map((w) => (car.goal == w ? 1 : 0)),
      // (trucks) the bay of the depot it has to stop at
      car.bay != null && car.bay > -60 ? Math.max(0, close({ away: Math.max(0, car.bay) })) : 0,
    ];
  }

  /* rays in the colour of what they see, each ending in a dot. A dot sits against the near edge of
     a traffic light instead of on top of it, so you can always see which lamp is lit */
  draw(ctx) {
    const colors = { red: "#ff4d4d", yellow: "#ffc21a", green: "#3ddc84" };
    ctx.save();
    for (const [i, ray] of this.rays.entries()) {
      const hit = this.hits.filter((h) => h.ray == i).sort((a, b) => a.away - b.away)[0];
      if (!hit) continue;
      const k = Math.max(0, hit.away - (hit.kind == "light" ? 14 : 0)) / hit.away;
      const end = [lerp(ray[0].x, hit.x, k), lerp(ray[0].y, hit.y, k)];
      const color = hit.kind == "arrow" ? "#fff" : hit.kind == "stop" ? (this.stopped ? colors.green : colors.red) : colors[hit.color];
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ray[0].x, ray[0].y);
      ctx.lineTo(...end);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(...end, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const hit of [this.carHit, this.person, this.limitHit]) {
      if (!hit) continue;
      ctx.strokeStyle = ctx.fillStyle = "#fff";
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this.from.x, this.from.y);
      ctx.lineTo(hit.x, hit.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hit.x, hit.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/* The referee, not the car: did it break the rules? Only used to end a run, the network never sees it. */
function brokeRule(car, signs) {
  let onLine = null;
  const hx = -Math.sin(car.angle);
  const hy = -Math.cos(car.angle);
  for (const s of signsNear(signs, car)) {
    if (Math.abs(s.line[0].x - car.x) > 120 || Math.abs(s.line[0].y - car.y) > 120) continue;
    if (s.kind == "arrow" || s.kind == "limit") continue;
    if (s.front.x * hx + s.front.y * hy < 0.7) continue;
    if (!polysIntersect(car.polygon, s.line)) continue;
    onLine = s;
    if (s == car.onLine) continue; // it was already crossing: a light may turn red behind its nose
    if (s.kind == "light" && s.marking.state != "red") continue;
    if (s.kind == "stop" && car.eyes.stopped) continue;
    return s.kind;
  }
  car.onLine = onLine;
  return null;
}
