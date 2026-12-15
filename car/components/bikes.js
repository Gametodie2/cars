/* People on a bicycle. They are people like the others (people.js), with the same small neural
   network that keeps them on their path and tells them when to cross, but on a path of their own:
   the red strip along the kerb, next to the pavement. */
class Cyclist extends Person {
  static OUT = 5; // how far from the edge of the road they ride
  static COLORS = ["#2b2d33", "#c0392b", "#1f6fb5", "#2e8b57", "#e0a51b", "#7d3c98"];

  constructor(footpaths, brain) {
    let who = Citizens.make(Math.random() < 0.2 ? "teen" : Math.random() < 0.85 ? "adult" : "senior");
    who = { ...who, jogger: false, kmh: { teen: 15, adult: 16, senior: 12 }[who.group] * (0.9 + Math.random() * 0.25) };
    super(footpaths, brain, who);
    this.bike = Cyclist.COLORS[Math.floor(Math.random() * Cyclist.COLORS.length)];
    this.helmet = Math.random() < 0.45 ? Person.COLORS[Math.floor(Math.random() * Person.COLORS.length)] : null;
    if (this.extra == "stick" || this.extra == "bag") this.extra = null;
    this.basket = Math.random() < 0.4;
  }

  get doing() {
    return super.doing
      .replace("On the way", "Cycling")
      .replace("Taking a stroll", "Out for a ride")
      .replace("Crossing the road", "Cycling across the road");
  }

  draw(ctx, tiny = false) {
    this.stride += ((this.walking ? 1 : 0) - this.stride) * 0.12;
    this.facing = this.facing ?? this.heading;
    const turn = Math.atan2(Math.sin(this.heading - this.facing), Math.cos(this.heading - this.facing));
    this.facing += turn * 0.12;
    ctx.save();
    ctx.translate(this.x, this.y);
    const blob = (x, y, rx, ry, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, 7);
      ctx.fill();
    };
    const line = (width, color, ...pts) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    };
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.rotate(this.facing);
    ctx.scale(0.5, 0.5);
    blob(2, 5, 18, 6, "rgba(0, 0, 0, 0.2)");
    // the wheels; the front one turns with the handlebars
    const steer = Math.max(-0.5, Math.min(0.5, turn * 2));
    line(2.6, "#17181c", [-17, 0], [-6, 0]);
    ctx.save();
    ctx.translate(11, 0);
    ctx.rotate(steer);
    line(2.6, "#17181c", [-4, 0], [7, 0]);
    if (this.basket) {
      ctx.fillStyle = "#9b7346";
      ctx.fillRect(1, -4, 6, 8);
    }
    line(1.8, "#3a3d44", [-3.5, -7], [-1.5, 0], [-3.5, 7]);
    ctx.restore();
    line(2.4, this.bike, [-10, 0], [10, 0]);
    if (!tiny) {
      // the feet go round on the pedals
      const leg = Math.sin(this.step * 1.1) * 4 * this.stride;
      for (const s of [-1, 1]) {
        line(4, this.trousers, [-6, s * 2.8], [1 + leg * s, s * 3.6]);
        blob(3 + leg * s, s * 3.8, 3, 1.8, "#26262b");
        line(3.4, this.color, [-2, s * 6.4], [7, s * 6.6]);
        blob(8, s * 6.6, 1.8, 1.8, this.skin);
      }
    }
    blob(-3, 0, 5.4, 7.8, this.color);
    if (this.extra == "backpack") blob(-7, 0, 3.6, 5, "#37474f");
    blob(1.4, 0, 4.6, 4.3, this.skin);
    blob(0.4, 0, 4.5, 4.6, this.helmet || this.hair);
    if (this.helmet) line(1, "rgba(0, 0, 0, 0.35)", [-3, -1.6], [3.4, -1.2]), line(1, "rgba(0, 0, 0, 0.35)", [-3, 1.6], [3.4, 1.2]);
    ctx.restore();
  }

  // the strips they ride on: painted on the pavement, not along the motorway
  static drawLanes(ctx, lanes, seen) {
    for (const lane of lanes || []) {
      if (!seen(lane, 10)) continue;
      for (const [width, color] of [[11, "rgba(120, 66, 52, 0.55)"], [9, "#b86a56"]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = "butt";
        ctx.lineJoin = "round";
        ctx.stroke(lane.path);
      }
      ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      ctx.lineWidth = 0.9;
      ctx.setLineDash([10, 9]);
      ctx.stroke(lane.path);
      ctx.setLineDash([]);
      // now and then a bicycle painted on it
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 1;
      for (const { x, y, a } of lane.signs) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.fillStyle = "#b86a56";
        ctx.fillRect(-9, -4.2, 18, 8.4);
        ctx.beginPath();
        ctx.arc(-4, 1, 2.4, 0, 7);
        ctx.moveTo(6.4, 1);
        ctx.arc(4, 1, 2.4, 0, 7);
        ctx.moveTo(-4, 1);
        ctx.lineTo(-1.6, -2.4);
        ctx.lineTo(2.8, -2.4);
        ctx.lineTo(0, 1);
        ctx.lineTo(-1.6, -2.4);
        ctx.moveTo(4, 1);
        ctx.lineTo(2.6, -3.4);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // the strips as pieces to draw: { path, signs, x0, y0, x1, y1 }
  static lanesOf(footpaths) {
    const lanes = [];
    const { graph, countrys = [] } = footpaths.world;
    const land = countrys.map(([a, b]) => new Segment(graph.points[a], graph.points[b]));
    for (const { points } of footpaths.paths) {
      const n = points.length;
      for (let i = 0; i < n; i += 60) {
        const piece = [];
        for (let k = i; k <= Math.min(n, i + 60); k++) piece.push(points[k % n]);
        const ok = piece.map((p) => !footpaths.isMotorway(p) && !land.some((s) => s.distanceToPoint(p) < 75)); // (no strip out in the country)
        if (!ok.some(Boolean)) continue;
        const path = new Path2D();
        piece.forEach((p, k) => ok[k] && (k && ok[k - 1] ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
        const signs = [];
        const [p, q] = [piece[20], piece[23]];
        if (q && ok[20] && ok[23]) signs.push({ x: p.x, y: p.y, a: Math.atan2(q.y - p.y, q.x - p.x) });
        const [xs, ys] = [piece.map((p) => p.x), piece.map((p) => p.y)];
        lanes.push({ path, signs, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
      }
    }
    return lanes;
  }
}

/* The little lights for people on foot or on a bicycle, at both ends of a zebra crossing. `crossing.man`
   is "red", "green" or "blink" (don't start any more); traffic.js (SmartLights) sets it. */
class WalkLight {
  static on(crossing) {
    crossing.man = "red";
    crossing.drawAbove = function (ctx) {
      const across = perpendicular(normalize(this.directionVector));
      const along = normalize(this.directionVector);
      for (const side of [1, -1]) {
        const p = add(add(this.center, scale(across, side * (this.width / 2 + 9))), scale(along, side * (this.height / 2 + 7)));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
        ctx.fillRect(-2.5, -5.5, 11, 18);
        ctx.fillStyle = "#16181d";
        ctx.beginPath();
        ctx.roundRect(-5.5, -9, 11, 18, 2.5);
        ctx.fill();
        const blink = this.man == "blink" && performance.now() % 600 > 300;
        const lamp = (y, on, color, off) => {
          ctx.fillStyle = on ? color : off;
          ctx.beginPath();
          ctx.arc(0, y - 1.8, 1.4, 0, 7); // a head, and a body
          ctx.fill();
          ctx.fillRect(-1.3, y - 0.4, 2.6, 3.8);
        };
        lamp(-4.2, this.man == "red", "#ff4238", "#3d1512");
        lamp(4, this.man == "green" || blink, "#35f07c", "#103b20");
        ctx.restore();
      }
    };
  }
}
