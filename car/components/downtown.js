/* Draws what is special about the centre: the lanes of the wide streets, the square, the park and
   the flat roofs of the tall buildings. */
class Downtown {
  static WALLS = [[176, 190, 204], [206, 196, 180], [150, 164, 182], [192, 174, 160], [214, 216, 214]];
  static GLASS = ["#4d7fa8", "#5f8fa0", "#3f6d94", "#6a88a6"];

  static colors(p) {
    const pick = (list, r) => list[Math.floor(r * list.length)];
    const wall = pick(Downtown.WALLS, TownRenderer.hash(p.x, p.y));
    return { wall, roof: wall.map((v) => v * 0.86), glass: pick(Downtown.GLASS, TownRenderer.hash(p.y, p.x)) };
  }

  constructor(world) {
    this.centre = world.centre;
    const { points } = world.graph;
    const wides = world.wides || [];
    const arms = new Map(); // point -> the points it has a road to
    const index = new Map(points.map((p, i) => [p.x + "," + p.y, i]));
    for (const { p1, p2 } of world.graph.segments) {
      const [a, b] = [p1, p2].map((p) => index.get(p.x + "," + p.y));
      for (const [x, y] of [[a, b], [b, a]]) arms.set(x, [...(arms.get(x) || []), y]);
    }
    this.middle = new Path2D(); // two lines between the two directions
    this.between = new Path2D(); // and one between the lanes
    for (const [a, b] of wides) {
      const h = normalize(subtract(points[b], points[a]));
      const n = new Point(-h.y, h.x);
      // not on the junctions, and neatly joined in the bends
      const end = (i, other, way) => {
        if (arms.get(i).length > 2) return (off) => add(add(points[i], scale(h, 128 * way)), scale(n, off));
        const on = points[arms.get(i).find((k) => k != other)];
        const g = scale(normalize(subtract(points[i], on)), way);
        const m = normalize(add(n, new Point(-g.y, g.x)));
        return (off) => add(points[i], scale(m, off / dot(m, n)));
      };
      const from = end(a, b, 1);
      const to = end(b, a, -1);
      for (const [path, offs] of [[this.middle, [-3.5, 3.5]], [this.between, [-50, 50]]]) {
        for (const off of offs) {
          path.moveTo(from(off).x, from(off).y);
          path.lineTo(to(off).x, to(off).y);
        }
      }
    }
    this.exists = wides.length > 0;
  }

  drawLines(ctx) {
    if (!this.exists) return;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 2.5;
    ctx.stroke(this.middle);
    ctx.setLineDash([22, 18]);
    ctx.stroke(this.between);
    ctx.setLineDash([]);
  }

  static #trace(ctx, points) {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.closePath();
  }

  static #dot(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  }

  #inSight(near) {
    const { centre } = this;
    return centre && near(centre.hub || { x: 4400, y: 7900 }, centre.hub ? 1700 : 1100);
  }

  // what moves in the centre, every frame: the rings in the fountain and the ducks in the pond
  drawAlive(ctx, near) {
    if (!this.#inSight(near)) return;
    const { plaza, pond } = this.centre;
    const time = performance.now() / 1000;
    const [p0, p2] = [plaza[0], plaza[2]];
    const mid = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
    if (near(mid, 80)) {
      for (let k = 0; k < 3; k++) {
        const t = (time * 0.5 + k / 3) % 1;
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.6 * (1 - t)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(mid.x, mid.y, 12 + t * 42, 0, 7);
        ctx.stroke();
      }
      Downtown.#dot(ctx, mid.x, mid.y, 15, "#b9b2a2");
      Downtown.#dot(ctx, mid.x, mid.y, 8, "#eef8ff");
    }
    if (!near(pond, 120)) return;
    for (let k = 0; k < 5; k++) {
      const a = time * 0.12 + k * 1.25;
      const r = 46 + (k % 3) * 18;
      ctx.save();
      ctx.translate(pond.x + Math.cos(a) * r, pond.y + Math.sin(a) * r * 0.85);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = k % 2 ? "#8a6a45" : "#f3efe4";
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 5, 0, 0, 7);
      ctx.fill();
      Downtown.#dot(ctx, 7, 0, 3.4, k % 2 ? "#2c6e49" : "#f3efe4");
      ctx.restore();
    }
  }

  // the square and the park: what never moves (groundCache.js keeps the picture)
  drawGround(ctx, near) {
    if (!this.#inSight(near)) return;
    const { park, plaza, pond } = this.centre;

    // the square: paving stones, a fountain, benches and flowers
    ctx.save();
    Downtown.#trace(ctx, plaza);
    ctx.fillStyle = "#cdbfa8";
    ctx.fill();
    ctx.strokeStyle = "#a8987e";
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.clip();
    ctx.strokeStyle = "rgba(120, 100, 76, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const [p0, p2] = [plaza[0], plaza[2]];
    for (let x = p0.x; x < p2.x; x += 26) ctx.moveTo(x, p0.y), ctx.lineTo(x, p2.y);
    for (let y = p0.y; y < p2.y; y += 26) ctx.moveTo(p0.x, y), ctx.lineTo(p2.x, y);
    ctx.stroke();
    const mid = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
    for (const [r, color] of [[104, "rgba(150, 128, 98, 0.35)"], [72, "#8e8778"], [66, "#b9b2a2"], [58, "#4aa3cf"]]) Downtown.#dot(ctx, mid.x, mid.y, r, color);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 6.283 + 0.39;
      ctx.save();
      ctx.translate(mid.x + Math.cos(a) * 128, mid.y + Math.sin(a) * 128);
      ctx.rotate(a);
      ctx.fillStyle = "#7a5436";
      ctx.fillRect(-6, -19, 12, 38);
      ctx.fillStyle = "#93683f";
      ctx.fillRect(-6, -19, 8, 38);
      ctx.restore();
    }
    for (const sx of [0.12, 0.88]) {
      for (const sy of [0.15, 0.5, 0.85]) {
        const [x, y] = [lerp(p0.x, p2.x, sx), lerp(p0.y, p2.y, sy)];
        Downtown.#dot(ctx, x, y, 24, "#7b6a55");
        Downtown.#dot(ctx, x, y, 20, "#4f8a3f");
        for (let k = 0; k < 9; k++) Downtown.#dot(ctx, x + Math.cos(k * 2.4) * (4 + k * 1.4), y + Math.sin(k * 2.4) * (4 + k * 1.4), 3, ["#f25f5c", "#ffe066", "#f7a8d8"][k % 3]);
      }
    }
    ctx.restore();

    // the park: mown grass, sandy paths and a pond with ducks
    ctx.save();
    ctx.lineJoin = "round";
    Downtown.#trace(ctx, park);
    ctx.fillStyle = "#7fbf5c";
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
    for (let x = park[0].x; x < park[2].x + 40; x += 64) ctx.fillRect(x, park[0].y, 32, Math.max(700, park[2].y - park[0].y + 40));
    ctx.strokeStyle = "#d9c79c";
    ctx.lineWidth = 30;
    ctx.beginPath();
    ctx.moveTo(pond.x, park[0].y);
    ctx.lineTo(pond.x, park[2].y);
    ctx.moveTo(park[0].x, pond.y);
    ctx.lineTo(park[2].x, pond.y);
    ctx.moveTo(pond.x + pond.r + 34, pond.y);
    ctx.arc(pond.x, pond.y, pond.r + 34, 0, 7);
    ctx.stroke();
    for (const [r, color] of [[pond.r + 8, "#c9b98c"], [pond.r, "#3f93c4"], [pond.r - 22, "#3684b5"]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(pond.x, pond.y, r, r * 0.92, 0.3, 0, 7);
      ctx.fill();
    }
    ctx.restore();
    Downtown.#trace(ctx, park);
    ctx.strokeStyle = "#4e8a3c";
    ctx.lineWidth = 9;
    ctx.stroke();
  }

  // a flat roof with an edge, and what stands on it
  static drawRoof(ctx, b) {
    const { quad } = b.shape.roof[0];
    const rgb = (k) => `rgb(${b.roof.map((v) => Math.min(255, Math.round(v * k)))})`;
    Downtown.#trace(ctx, quad);
    ctx.fillStyle = rgb(1.12);
    ctx.fill();
    const c = average(quad[0], quad[2]);
    const inner = quad.map((p) => lerp2D(p, c, 0.1));
    Downtown.#trace(ctx, inner);
    ctx.fillStyle = rgb(0.82);
    ctx.fill();
    const at = (u, v) => lerp2D(lerp2D(inner[0], inner[3], u), lerp2D(inner[1], inner[2], u), v);
    const box = (u0, v0, u1, v1, color) => {
      Downtown.#trace(ctx, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]);
      ctx.fillStyle = color;
      ctx.fill();
    };
    const r = TownRenderer.hash(b.middle.x, b.middle.y);
    if (r < 0.35) {
      // a roof garden
      box(0.08, 0.1, 0.6, 0.9, "#6fa354");
      box(0.68, 0.2, 0.92, 0.6, rgb(1));
    } else if (r < 0.65) {
      // solar panels
      for (let k = 0; k < 3; k++) box(0.1 + k * 0.29, 0.15, 0.32 + k * 0.29, 0.6, "#27446b");
      box(0.4, 0.7, 0.6, 0.92, rgb(1.05));
    } else {
      box(0.12, 0.15, 0.4, 0.55, rgb(1.08));
      box(0.55, 0.5, 0.88, 0.85, rgb(0.66));
    }
  }
}
