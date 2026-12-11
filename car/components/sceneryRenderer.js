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
    const water = (more) => {
      const path = new Path2D();
      const piece = (pts) => {
        if (pts.length < 3) return;
        clockwise(pts).forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
        path.closePath();
      };
      for (const l of scenery.lakes) piece(Scenery.shore(l, more * (more < 0 ? 2 : 1)));
      const { left, right } = scenery.riverBanks(more);
      // in short pieces: a river that bends a lot can be on both sides of itself
      for (let i = 0; i < left.length - 1; i++) piece([left[i], left[i + 1], right[i + 1], right[i]]);
      return path;
    };
    this.layers = [[40, "rgba(58, 104, 48, 0.45)"], [20, "#d8c797"], [8, "#b9b184"], [0, "#4fa7bd"], [-14, "#3f97b4"], [-30, "#3486a8"]].map(
      ([more, color]) => ({ path: water(more), color })
    );
    this.water = water(0);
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

  // straight after the grass, so the roads go over it
  drawGround(ctx, view, near) {
    const { scenery } = this;
    for (const { path, color } of this.layers) {
      ctx.fillStyle = color;
      ctx.fill(path);
    }
    if (!this.waves) this.waves = ctx.createPattern(SceneryRenderer.#wavesTile(), "repeat");
    ctx.save();
    ctx.clip(this.water);
    ctx.fillStyle = this.waves;
    const t = scenery.time;
    // two layers of ripples that drift past each other
    for (const [x, y, alpha] of [[t * 9, t * 5 + Math.sin(t) * 4, 0.9], [-t * 6 + 90, t * 8 + 130, 0.6]]) {
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.fillRect(view.x0 - x, view.y0 - y, view.x1 - view.x0, view.y1 - view.y0);
      ctx.translate(-x, -y);
    }
    ctx.restore();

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

  // on top of the roads: a stone wall along both sides of a bridge
  drawBridges(ctx, near) {
    ctx.lineCap = "round";
    for (const b of this.scenery.bridges) {
      if (!near(b, 200)) continue;
      for (const s of [-1, 1]) {
        const mid = add(b, scale(perpendicular(b.dir), s * 79));
        const ends = [add(mid, scale(b.dir, b.half)), subtract(mid, scale(b.dir, b.half))];
        for (const [width, color] of [[13, "#5f5b54"], [9, "#b5ada0"], [4, "#cfc8bb"]]) {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(ends[0].x, ends[0].y);
          ctx.lineTo(ends[1].x, ends[1].y);
          ctx.stroke();
        }
      }
    }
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
