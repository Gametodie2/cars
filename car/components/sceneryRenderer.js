/* Draws the countryside (scenery.js) on the map. */
class SceneryRenderer {
  constructor(scenery) {
    this.scenery = scenery;
    // every piece of water goes round the same way, or pieces that overlap would cancel out
    const clockwise = (pts) => {
      const area = pts.reduce((s, p, i) => {
        const q = pts[(i + 1) % pts.length];
        return s + p.x * q.y - q.x * p.y;
      }, 0);
      return area < 0 ? [...pts].reverse() : pts;
    };
    // all the water, `more` px wider, in pieces with the box around each: only those in sight are drawn
    const water = (more) => {
      const pieces = [];
      const piece = (pts) => {
        if (pts.length < 3) return;
        const [xs, ys] = [pts.map((p) => p.x), pts.map((p) => p.y)];
        pieces.push({ points: clockwise(pts), x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
      };
      for (const l of scenery.lakes) piece(Scenery.shore(l, more * (more < 0 ? 2 : 1)));
      const { left, right } = scenery.riverBanks(more);
      // in short pieces: a river that bends a lot can be on both sides of itself
      for (let i = 0; i < left.length - 1; i++) piece([left[i], left[i + 1], right[i + 1], right[i]]);
      return pieces;
    };
    this.layers = [[40, "rgba(58, 104, 48, 0.45)"], [20, "#d8c797"], [8, "#b9b184"], [0, "#4fa7bd"], [-14, "#3f97b4"], [-30, "#3486a8"]].map(
      ([more, color]) => ({ pieces: water(more), color })
    );
    this.water = water(0); // where the waves are
    this.waves = null;
    this.cloud = null;
    // flowers of one colour are drawn together
    this.flowers = new Map();
    for (const f of scenery.flowers) {
      if (!this.flowers.has(f.color)) this.flowers.set(f.color, []);
      this.flowers.get(f.color).push(f);
    }
  }

  static #wavesTile() {
    const S = 256;
    const tile = document.createElement("canvas");
    tile.width = tile.height = S;
    const g = tile.getContext("2d");
    g.strokeStyle = "rgba(255, 255, 255, 0.34)";
    g.lineCap = "round";
    g.lineWidth = 2;
    for (let i = 0; i < 15; i++) {
      const x = TownRenderer.hash(i, 61) * S;
      const y = TownRenderer.hash(i, 62) * S;
      const w = 10 + TownRenderer.hash(i, 63) * 18;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          g.beginPath();
          g.moveTo(x + ox - w, y + oy);
          g.quadraticCurveTo(x + ox - w / 2, y + oy - 5, x + ox, y + oy);
          g.quadraticCurveTo(x + ox + w / 2, y + oy + 5, x + ox + w, y + oy);
          g.stroke();
        }
      }
    }
    return tile;
  }

  // these pieces of water, as far as they are in view, as one path on ctx; and the box around it, or null
  #waterIn(ctx, view, pieces) {
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const w of pieces) {
      if (w.x1 < view.x0 || w.x0 > view.x1 || w.y1 < view.y0 || w.y0 > view.y1) continue;
      if (box.x0 == Infinity) ctx.beginPath();
      w.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      box.x0 = Math.min(box.x0, w.x0);
      box.y0 = Math.min(box.y0, w.y0);
      box.x1 = Math.max(box.x1, w.x1);
      box.y1 = Math.max(box.y1, w.y1);
    }
    if (box.x0 == Infinity) return null;
    return { x0: Math.max(box.x0, view.x0), y0: Math.max(box.y0, view.y0), x1: Math.min(box.x1, view.x1), y1: Math.min(box.y1, view.y1) };
  }

  // ripples, `t` seconds on
  #waves(ctx, view, t) {
    ctx.save();
    const box = this.#waterIn(ctx, view, this.water);
    if (box) {
      this.waves ||= ctx.createPattern(SceneryRenderer.#wavesTile(), "repeat");
      ctx.clip();
      ctx.fillStyle = this.waves;
      // two layers that drift past each other
      for (const [x, y, alpha] of [[t * 9, t * 5 + Math.sin(t) * 4, 0.9], [-t * 6 + 90, t * 8 + 130, 0.6]]) {
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        ctx.fillRect(box.x0 - x, box.y0 - y, box.x1 - box.x0, box.y1 - box.y0);
        ctx.translate(-x, -y);
      }
    }
    ctx.restore();
  }

  /* what never moves, straight after the grass: the water and the flowers (groundCache.js keeps the
     picture). `calm`: the ripples stand still and are part of it, for slower computers */
  drawWater(ctx, view, near, calm) {
    for (const { pieces, color } of this.layers) {
      if (!this.#waterIn(ctx, view, pieces)) continue;
      ctx.fillStyle = color;
      ctx.fill();
    }
    if (calm) this.#waves(ctx, view, 0);
    for (const [color, list] of this.flowers) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const f of list) {
        if (!near(f, 10)) continue;
        ctx.moveTo(f.x + f.size, f.y);
        ctx.arc(f.x, f.y, f.size, 0, 6.3);
      }
      ctx.fill();
    }
  }

  // and what does move, every frame: the roads go over it
  drawGround(ctx, view, near, waves) {
    const { scenery } = this;
    const t = scenery.time;
    if (waves) this.#waves(ctx, view, t);
    ctx.strokeStyle = "#5d7a35";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const r of scenery.reeds) {
      if (!near(r, 20)) continue;
      const sway = r.lean * 10 + Math.sin(t * 1.4 + r.x) * 2;
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x + sway, r.y - 13);
    }
    ctx.stroke();
    for (const b of scenery.boats) if (near(b, 60)) this.#boat(ctx, b);
    for (const d of scenery.ducks) if (near(d, 60)) this.#duck(ctx, d);
  }

  #wake(ctx, length, width) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      ctx.moveTo(0, 0);
      ctx.lineTo(-length, s * width);
    }
    ctx.stroke();
  }

  #boat(ctx, b) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.heading);
    this.#wake(ctx, 75, 22);
    ctx.fillStyle = "#7a4a2b";
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.quadraticCurveTo(12, 17, -24, 11);
    ctx.lineTo(-24, -11);
    ctx.quadraticCurveTo(12, -17, 34, 0);
    ctx.fill();
    ctx.fillStyle = "#c99562";
    ctx.beginPath();
    ctx.ellipse(-3, 0, 19, 7.5, 0, 0, 6.3);
    ctx.fill();
    const puff = 9 + Math.sin(this.scenery.time + b.at) * 3;
    ctx.fillStyle = b.sail;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.quadraticCurveTo(6, puff * 2.4, -22, 16);
    ctx.quadraticCurveTo(2, 4, 26, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  #duck(ctx, d) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.heading);
    this.#wake(ctx, 24, 8);
    ctx.fillStyle = "#f4efe2";
    ctx.beginPath();
    ctx.ellipse(0, 0, 8, 5, 0, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = "#2c6e49";
    ctx.beginPath();
    ctx.arc(8, 0, 3.6, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = "#f5a623";
    ctx.fillRect(11, -1.5, 4, 3);
    ctx.restore();
  }

  // the shadow of a road on the river, drawn before the road itself
  drawBridges(ctx, near) {
    ctx.lineCap = "butt";
    ctx.strokeStyle = "rgba(10, 24, 44, 0.3)";
    ctx.lineWidth = 136;
    for (const b of this.scenery.bridges) {
      if (!near(b, 250)) continue;
      const mid = add(b, new Point(12, 14));
      const along = scale(b.dir, b.half - 16);
      ctx.beginPath();
      ctx.moveTo(mid.x - along.x, mid.y - along.y);
      ctx.lineTo(mid.x + along.x, mid.y + along.y);
      ctx.stroke();
      // the pillars in the water, and the stone where the bridge comes on land
      const n = new Point(-b.dir.y, b.dir.x);
      const half = b.side + 6;
      const at = (u, v) => add(add(b, scale(b.dir, u)), scale(n, v));
      for (const [u, w, c] of [[-b.half * 0.33, 15, "#7f7a70"], [b.half * 0.33, 15, "#7f7a70"], [-b.half + 4, 26, "#a39c8e"], [b.half - 4, 26, "#a39c8e"]]) {
        const [p, q] = [at(u, -half - 9), at(u, half + 9)];
        ctx.save();
        ctx.lineCap = w < 20 ? "round" : "butt";
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  /* over the cars: the railings of the bridges over the river, and on every other one two steel arches
     with their cables */
  drawParapets(ctx, near, eye, raised) {
    this.scenery.bridges.forEach((b, k) => {
      if (!near(b, 400)) return;
      const n = new Point(-b.dir.y, b.dir.x);
      const half = b.side;
      const long = b.half + 34;
      const at = (u, v, up = 0) => raised(add(add(b, scale(b.dir, u)), scale(n, v)), eye, up);
      const line = (points, width, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
      };
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const arch = b.side > 80;
      const steel = ["#4f7f9c", "#8c3b34", "#5c6d62"][k % 3];
      for (const s of [-1, 1]) {
        line([at(-long, s * half), at(long, s * half)], 9, "#8f897d");
        line([at(-long, s * half), at(long, s * half)], 6, "#cbc5b8");
        const posts = [];
        for (let u = -long; u <= long + 1; u += long / 7) posts.push(u);
        ctx.strokeStyle = "#5b646d";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (const u of posts) {
          const [p, q] = [at(u, s * half), at(u, s * half, 14)];
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
        line([at(-long, s * half, 14), at(long, s * half, 14)], 2.6, "#97a1aa");
        if (!arch) continue;
        const top = (u) => 84 * (1 - (u / long) ** 2);
        const curve = Array.from({ length: 19 }, (_, i) => -long + (i * long) / 9);
        ctx.strokeStyle = "rgba(225, 232, 238, 0.8)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (const u of curve) {
          const [p, q] = [at(u, s * half, 4), at(u, s * half, top(u))];
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
        line(curve.map((u) => at(u, s * half, top(u))), 9, "rgba(20, 28, 36, 0.45)");
        line(curve.map((u) => at(u, s * half, top(u))), 7, steel);
        line(curve.map((u) => at(u, s * half, top(u) + 2)), 2, "rgba(255, 255, 255, 0.4)");
      }
      // beams from one arch to the other
      if (arch) for (const u of [-0.36, 0, 0.36]) line([at(u * long, -half, 84 * (1 - u * u)), at(u * long, half, 84 * (1 - u * u))], 4, steel);
    });
  }

  // above everything: shadows of clouds, and birds
  drawSky(ctx, daylight, near) {
    const light = Math.min(1, daylight.sun * 3);
    if (light < 0.05) return;
    if (!this.cloud) {
      this.cloud = document.createElement("canvas");
      this.cloud.width = this.cloud.height = 256;
      const g = this.cloud.getContext("2d");
      for (const [x, y, r] of [[90, 130, 80], [150, 110, 88], [175, 160, 70], [115, 165, 70]]) {
        const soft = g.createRadialGradient(x, y, 0, x, y, r);
        soft.addColorStop(0, "rgba(14, 24, 44, 0.55)");
        soft.addColorStop(1, "rgba(14, 24, 44, 0)");
        g.fillStyle = soft;
        g.fillRect(0, 0, 256, 256);
      }
    }
    ctx.save();
    ctx.globalAlpha = 0.4 * light;
    for (const c of this.scenery.clouds) if (near(c, c.size)) ctx.drawImage(this.cloud, c.x - c.size, c.y - c.size, c.size * 2, c.size * 2);
    ctx.globalAlpha = light;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#2c3038";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const f of this.scenery.birds) {
      if (!near(f, 150)) continue;
      for (let k = -2; k <= 2; k++) {
        const at = add(f, add(scale(new Point(Math.cos(f.way), Math.sin(f.way)), -Math.abs(k) * 26), scale(new Point(-Math.sin(f.way), Math.cos(f.way)), k * 26)));
        const flap = 6 + Math.sin(this.scenery.time * 9 + k * 1.7) * 4;
        for (const s of [-1, 1]) {
          const tip = add(at, add(scale(new Point(-Math.sin(f.way), Math.cos(f.way)), s * (6 + flap)), scale(new Point(Math.cos(f.way), Math.sin(f.way)), -5)));
          ctx.moveTo(at.x, at.y);
          ctx.lineTo(tip.x, tip.y);
        }
      }
    }
    ctx.stroke();
    ctx.restore();
  }
}
