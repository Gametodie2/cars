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
    if (m instanceof Light) {
      const side = scale(perpendicular(m.directionVector), m.width / 2);
      signs.push({ kind: "light", line: [add(m.center, side), subtract(m.center, side)], front, marking: m });
    }
  }
  return signs;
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
    this.unseen = 0; // frames since it last saw a stop line
  }

  look(roadBorders, signs) {
    const { car } = this;
    const heading = { x: -Math.sin(car.angle), y: -Math.cos(car.angle) };
    const inReach = signs.filter(
      (s) => Math.abs(s.line[0].x - car.x) < SIGHT + 60 && Math.abs(s.line[0].y - car.y) < SIGHT + 60 &&
        s.front.x * heading.x + s.front.y * heading.y > 0.7
    );
    this.rays = [];
    this.hits = [];
    for (let i = 0; i < SignSensor.RAYS; i++) {
      const a = car.angle + lerp(SignSensor.SPREAD / 2, -SignSensor.SPREAD / 2, i / (SignSensor.RAYS - 1));
      const ray = [
        { x: car.x, y: car.y },
        { x: car.x - Math.sin(a) * SIGHT, y: car.y - Math.cos(a) * SIGHT },
      ];
      this.rays.push(ray);
      if (!inReach.length) continue;
      let wall = 1;
      for (const b of roadBorders) {
        const t = getIntersection(ray[0], ray[1], b[0], b[1]);
        if (t && t.offset < wall) wall = t.offset;
      }
      for (const s of inReach) {
        const t = getIntersection(ray[0], ray[1], s.line[0], s.line[1]);
        if (t && t.offset < wall) this.hits.push({ ray: i, kind: s.kind, color: s.marking ? s.marking.state : null, x: t.x, y: t.y, away: t.offset * SIGHT });
      }
    }
    this.#remember();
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
    const light = this.nearest("light");
    const stop = this.nearest("stop");
    this.lightColor = light ? light.color : null; // for the dashboard
    const close = (hit) => 1 - hit.away / SIGHT;
    return [
      ...["red", "yellow", "green"].map((c) => (light && light.color == c ? close(light) : 0)),
      stop && !this.stopped ? close(stop) : 0, // goes quiet once it has stopped for this line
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
      const color = hit.kind == "stop" ? (this.stopped ? colors.green : colors.red) : colors[hit.color];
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
    ctx.restore();
  }
}

/* The referee, not the car: did it break the rules? Only used to end a run, the network never sees it. */
function brokeRule(car, signs) {
  const hx = -Math.sin(car.angle);
  const hy = -Math.cos(car.angle);
  for (const s of signs) {
    if (Math.abs(s.line[0].x - car.x) > 120 || Math.abs(s.line[0].y - car.y) > 120) continue;
    if (s.front.x * hx + s.front.y * hy < 0.7) continue;
    if (s.kind == "light" && s.marking.state != "red") continue;
    if (s.kind == "stop" && car.eyes.stopped) continue;
    if (polysIntersect(car.polygon, s.line)) return s.kind;
  }
  return null;
}
