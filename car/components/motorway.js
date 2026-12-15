/* Draws the motorway: two carriageways of two lanes, with a crash barrier, slip roads and bridges. */
class MotorwayRenderer {
  constructor(world) {
    const { points } = world.graph;
    const get = (list) => (list || []).map(([a, b]) => [points[a], points[b]]);
    const key = (p) => p.x + "," + p.y;
    const oneWay = new Set((world.oneWay || []).map((e) => [...e].sort((a, b) => a - b).join()));
    const motorways = get(world.motorways);
    const slips = get([...(world.ramps || []), ...(world.yards || []).filter((e) => oneWay.has([...e].sort((a, b) => a - b).join()))]);
    const fast = new Set(motorways.flat().map(key));
    // where a slip road meets an ordinary road: the first bit of that road, to cover the lines of the slip road
    const index = new Map(points.map((p, i) => [key(p), i]));
    const roads = [...world.envelopes.map(({ skeleton: s }) => [s.p1, s.p2]), ...get(world.bridges)].filter(
      ([p, q]) => !oneWay.has([index.get(key(p)), index.get(key(q))].sort((a, b) => a - b).join())
    );
    const ends = new Set(slips.flat().map(key).filter((k) => !fast.has(k)));
    this.patches = roads
      .flatMap(([p, q]) => [[p, q], [q, p]])
      .filter(([p]) => ends.has(key(p)))
      .map(([p, q]) => [p, add(p, scale(normalize(subtract(q, p)), 62))]);
    // where it turns into an ordinary road: a short piece of that, to cover the end
    this.ends = (world.motorwayEnds || []).map((i) => {
      const p = points[i];
      const { skeleton: s } = world.envelopes.find(({ skeleton: s }) => key(s.p1) == key(p) || key(s.p2) == key(p));
      const q = key(s.p1) == key(p) ? s.p2 : s.p1;
      const h = normalize(subtract(q, p));
      return [add(p, scale(h, 72)), subtract(p, scale(h, 50))];
    });
    // every piece with the box around it, to draw only those in sight
    const boxed = (list) => list.map(([a, b]) => ({ a, b, x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }));
    this.main = boxed(motorways);
    this.slips = boxed(slips);
    this.bridges = get(world.bridges);
    this.signs = this.#findSigns(points, world, motorways);
    this.exists = motorways.length > 0;
  }

  // a blue sign before every exit, next to the right-hand lane
  #findSigns(points, world, motorways) {
    const signs = [];
    const before = new Map((world.oneWay || []).map(([a, b]) => [b, a]));
    const yards = new Set((world.yards || []).flat());
    const fast = new Set((world.motorways || []).flat());
    for (const [a, b] of world.oneWay || []) {
      if (!fast.has(a) || fast.has(b)) continue;
      const on = before.get(a);
      if (on === undefined) continue;
      const h = normalize(subtract(points[a], points[on]));
      const right = new Point(-h.y, h.x);
      const p = add(subtract(points[a], scale(h, 300)), scale(right, 92));
      signs.push({ p, turn: Math.atan2(h.y, h.x) + Math.PI / 2, text: yards.has(b) ? "DEPOT" : "EXIT" });
    }
    return signs;
  }

  draw(ctx, seen) {
    if (!this.exists) return;
    const shape = (list) => {
      const path = new Path2D();
      for (const o of list) {
        if (!seen(o, 80)) continue;
        path.moveTo(o.a.x, o.a.y);
        path.lineTo(o.b.x, o.b.y);
      }
      return path;
    };
    const all = shape(this.main);
    const ramps = shape(this.slips);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const line = (main, slips, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = main;
      ctx.stroke(all);
      ctx.lineWidth = slips;
      ctx.stroke(ramps);
    };
    line(142, 108, "#7e8a6a"); // the verge
    line(136, 100, "#b9bfc6"); // the crash barrier
    line(131, 95, "#4f545c"); // the hard shoulder
    line(105, 88, "#f2f2f2"); // the white lines at the sides
    line(99, 82, "#565b64"); // the lanes
    ctx.lineCap = "butt";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 3;
    ctx.setLineDash([46, 34]);
    ctx.stroke(all);
    ctx.setLineDash([]);
    ctx.fillStyle = "#6d7178"; // the crossroads at the end of a slip road
    for (const [a, b] of this.ends) {
      for (const [width, color] of [[105, "#f2f2f2"], [97, "#6d7178"]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = "#565b64";
    ctx.lineWidth = 97;
    for (const [a, b] of this.patches) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const { p, turn, text } of this.signs) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(turn);
      ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
      ctx.beginPath();
      ctx.roundRect(-34, -15, 76, 38, 5);
      ctx.fill();
      ctx.fillStyle = "#1a56b0";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-38, -19, 76, 38, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = "800 15px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text + " \u2197", 0, 1);
      ctx.restore();
    }
  }

  // over the cars on the motorway
  drawBridges(ctx, near) {
    ctx.lineCap = "butt";
    for (const [from, to] of this.bridges) {
      const h = scale(normalize(subtract(to, from)), 54);
      const [a, b] = [subtract(from, h), add(to, h)];
      if (!near(average(a, b), 500)) continue;
      const stroke = (width, color, dx = 0, dy = 0, a0 = a, b0 = b) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a0.x + dx, a0.y + dy);
        ctx.lineTo(b0.x + dx, b0.y + dy);
        ctx.stroke();
      };
      stroke(124, "rgba(10, 14, 24, 0.35)", 14, 16, from, to);
      stroke(126, "#9aa1a9");
      stroke(118, "#c9c5ba");
      stroke(104, "#f2f2f2");
      stroke(98, "#6d7178");
      ctx.setLineDash([18, 16]);
      stroke(3, "rgba(255, 255, 255, 0.85)");
      ctx.setLineDash([]);
    }
  }
}
