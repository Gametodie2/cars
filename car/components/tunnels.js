/* Tunnels: hills that some of the roads go under. Where they are depends on the map: on a long
   piece of road without junctions or zebra crossings. Only for show, the cars just drive on. */
class Tunnel {
  static MOUTH = 92; // half the width of the hill where the road goes in
  static HILL = 150; // and how much wider it gets
  static HEIGHT = 46; // of the wall around the opening

  constructor(line) {
    this.line = line; // points along the middle of the road, 20 px apart
    this.lit = 0; // how far you can look inside: 0 not at all, 1 completely
    const n = line.length;
    const out = (a, b) => normalize(subtract(line[a], line[b]));
    this.mouths = [
      { p: line[0], out: out(0, 2) },
      { p: line[n - 1], out: out(n - 1, n - 3) },
    ];
    this.middle = line[n >> 1];
    this.foot = this.slice(0);
  }

  // half the width of the hill, t: 0 at one end, 1 at the other
  #width(t) {
    const bulge = Math.sin(Math.PI * Math.max(0, Math.min(1, t))) ** 0.45;
    return Tunnel.MOUTH + Tunnel.HILL * bulge * (1 + 0.1 * Math.sin(t * 11 + this.line[0].x));
  }

  #across(t) {
    const n = this.line.length - 1;
    const i = Math.min(n - 1, Math.floor(t * n));
    const p = lerp2D(this.line[i], this.line[i + 1], t * n - i);
    const d = normalize(subtract(this.line[Math.min(n, i + 2)], this.line[Math.max(0, i - 1)]));
    return { p, side: perpendicular(d) };
  }

  // the outline of the hill, at the bottom (k = 0) or nearer to the top (k = 1)
  slice(k) {
    const left = [];
    const right = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const t = lerp(0.26 * k, 1 - 0.26 * k, u);
      const { p, side } = this.#across(t);
      const round = k ? Math.sin(Math.PI * Math.max(0.01, Math.min(0.99, u))) ** 0.4 : 1;
      const w = this.#width(t) * (1 - 0.7 * k) * lerp(1, round, Math.min(1, k * 5));
      left.push(add(p, scale(side, w)));
      right.push(subtract(p, scale(side, w)));
    }
    return [...left, ...right.reverse()];
  }

  // a strip along the road
  strip(half) {
    const n = this.line.length - 1;
    const sides = [half, -half].map((w) => this.line.map((_, i) => {
      const { p, side } = this.#across(i / n);
      return add(p, scale(side, w));
    }));
    return [...sides[0], ...sides[1].reverse()];
  }

  // how far p is from the road in the tunnel, and where along it
  #near(p) {
    let best = { away: Infinity, t: 0 };
    this.line.forEach((q, i) => {
      const away = distance(p, q);
      if (away < best.away) best = { away, t: i / (this.line.length - 1) };
    });
    return best;
  }

  // is p under the hill, or closer to it than `margin`?
  covers(p, margin = 0) {
    if (distance(p, this.middle) > 900) return false;
    const { away, t } = this.#near(p);
    return away < this.#width(t) + margin;
  }

  // is p on the road inside?
  holds(p, margin = 0) {
    return distance(p, this.middle) < 900 && this.#near(p).away < 60 + margin;
  }

  static find(world, map) {
    const { arms, points, next } = map;
    const found = [];
    const seen = new Set();
    const junctions = [...arms.keys()].filter((i) => arms.get(i).length != 2);
    for (const j of junctions) {
      for (const first of arms.get(j)) {
        const road = [j, first];
        while (arms.get(road.at(-1)).length == 2) {
          const on = arms.get(road.at(-1)).find((p) => p != road.at(-2));
          if (on === undefined || road.includes(on)) break;
          road.push(on);
        }
        const key = [...road].sort((a, b) => a - b).join();
        // only where cars come
        if (road.slice(1).some((b, i) => map.yards.has(RoadMap.key(road[i], b)) || map.country.has(RoadMap.key(road[i], b)))) continue;
        if (seen.has(key) || !road.slice(1).every((b, i) => (next.get(road[i]) || []).includes(b))) continue;
        seen.add(key);
        Tunnel.#along(world, road.map((i) => points[i]), found);
      }
    }
    found.sort((a, b) => b.score - a.score);
    const chosen = [];
    const busy = (p) => [...[...(world.motorways || []), ...(world.ramps || [])].flat().map((i) => points[i]), ...[...(world.depots || []), ...(world.mall ? [world.mall] : [])].map((d) => d.door)].some((q) => distance(p, q) < 650);
    for (const { line } of found) {
      if (busy(line[line.length >> 1])) continue;
      const tunnel = new Tunnel(line);
      if (chosen.some((t) => distance(t.middle, tunnel.middle) < 1300)) continue;
      chosen.push(tunnel);
      if (chosen.length == 4) break;
    }
    return chosen;
  }

  // all the places along one road where a tunnel would fit
  static #along(world, road, found) {
    const STEP = 20;
    const dots = [];
    let left = 0;
    for (let i = 0; i < road.length - 1; i++) {
      const len = distance(road[i], road[i + 1]);
      for (; left < len; left += STEP) dots.push(lerp2D(road[i], road[i + 1], left / len));
      left -= len;
    }
    const own = (p) => road.some((q) => q.x == p.x && q.y == p.y);
    const others = world.graph.segments.filter((s) => !(own(s.p1) && own(s.p2)));
    const bounds = world.graph.points.reduce((s, p) => add(s, scale(p, 1 / world.graph.points.length)), new Point(0, 0));
    const clear = dots.map(
      (p) =>
        others.every((s) => s.distanceToPoint(p) > 265) &&
        world.markings.every((m) => m instanceof Stop || m instanceof Light || m instanceof Yield || distance(m.center, p) > 170)
    );
    const SIZE = 23; // dots long
    for (let i = 12; i + SIZE + 12 < dots.length; i += 2) {
      if (!clear.slice(i, i + SIZE).every(Boolean)) continue;
      const line = dots.slice(i, i + SIZE);
      const bend = dot(normalize(subtract(line[3], line[0])), normalize(subtract(line.at(-1), line.at(-4))));
      if (bend < 0.75) continue;
      found.push({ line, score: 2 * bend - distance(line[SIZE >> 1], bounds) / 4000 });
    }
  }
}

class TunnelRenderer {
  constructor(tunnels, raised) {
    this.tunnels = tunnels;
    this.raised = raised; // where something high up seems to be (renderer.js)
    this.before = performance.now();
    for (const t of tunnels) {
      t.floor = t.strip(80);
      // the box around the hill: it leans away from the middle of the screen, so outside this there
      // is nothing to see of it, but for its shadow
      const all = [...t.foot, ...t.floor];
      const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
      Object.assign(t, { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
      t.shades = [20, 40, 60, 80].map((up) => ({ up, points: t.slice(0.12 + up / 200) }));
      // from the ground up: a rocky foot, then grass. Every slice is as rough as a real hill, and
      // lit from the north west (the gradient goes on when it is drawn)
      const { hash } = TownRenderer;
      const rough = (k, much) => t.slice(k).map((p, i, all) => {
        const a = i / all.length;
        const bump = Math.sin(a * 25 + t.middle.x) * 0.5 + Math.sin(a * 47 + t.middle.y + k * 3) * 0.3 + (hash(i, Math.round(k * 20)) - 0.5) * 0.5;
        // (not where the road goes in)
        const calm = Math.min(1, Math.min(...t.mouths.map((m) => distance(m.p, p))) / 150 - 0.6);
        return lerp2D(p, t.middle, -bump * much * Math.max(0, calm));
      });
      t.layers = [];
      const ROCK = 3;
      for (let i = 0; i < ROCK; i++) t.layers.push({ up: i * 11, points: rough(0.001 + i * 0.012, 0.035), color: [118 + i * 10, 108 + i * 9, 92 + i * 8] });
      const N = 13;
      for (let i = 0; i < N; i++) {
        const k = i / (N - 1);
        t.layers.push({ up: 33 + 92 * Math.sin(k * 1.5), points: rough(0.04 + k * 0.9, 0.05 * (1 - k * 0.5)), grass: lerp(0.7, 1.12, k) });
      }
      t.trees = Array.from({ length: 34 }, (_, i) => {
        const r = (n) => hash(i + t.middle.x, n);
        const k = r(1) ** 0.7 * 0.8;
        const edge = t.slice(0.05 + k);
        const p = lerp2D(edge[Math.floor(r(2) * edge.length)], t.middle, 0.1);
        return { p, up: 33 + 92 * Math.sin(k * 1.5), size: 13 + r(3) * 15, kind: r(4) > 0.86 ? "rock" : r(4) > 0.45 ? "leaf" : "pine", tone: r(5) };
      }).filter((b) => t.mouths.every((m) => distance(m.p, b.p) > 75));
    }
  }

  static #trace(ctx, points) {
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }

  // fade the hill over the car you follow, so you can see it
  look(car) {
    const now = performance.now();
    const step = Math.min(0.1, (now - this.before) / 1000);
    this.before = now;
    for (const t of this.tunnels) t.lit += ((t.holds(car, 25) ? 1 : 0) - t.lit) * (1 - Math.exp(-step * 6));
  }

  // under the cars: the dark inside, with two rows of lamps, reflectors and escape signs along the walls
  drawInside(ctx, seen, glow) {
    for (const t of this.tunnels) {
      if (!seen(t, 90)) continue;
      ctx.fillStyle = "rgba(12, 14, 24, 0.58)";
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, t.floor);
      ctx.fill();
      const n = t.line.length - 1;
      const side = (i) => perpendicular(normalize(subtract(t.line[Math.min(n, i + 1)], t.line[Math.max(0, i - 1)])));
      // the walls: concrete, with a light band
      ctx.lineJoin = "round";
      for (const s of [-1, 1]) {
        for (const [off, w, c] of [[79, 12, "#4a4b50"], [75, 4, "#c9b48a"], [72, 1.5, "#f2dfb4"]]) {
          ctx.strokeStyle = c;
          ctx.lineWidth = w;
          ctx.lineCap = "butt";
          ctx.beginPath();
          t.line.forEach((p, i) => {
            const q = add(p, scale(side(i), s * off));
            i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
          });
          ctx.stroke();
        }
        for (let i = 1; i < n; i += 2) {
          const q = add(t.line[i], scale(side(i), s * 54));
          ctx.fillStyle = s > 0 ? "#ffe9b0" : "#ff9c5a";
          ctx.fillRect(q.x - 1.2, q.y - 1.2, 2.4, 2.4);
          if (i % 10 != 5) continue;
          const g = add(t.line[i], scale(side(i), s * 73));
          ctx.fillStyle = "#1fbf6b";
          ctx.fillRect(g.x - 5, g.y - 3.5, 10, 7);
          ctx.fillStyle = "#eafff3";
          ctx.fillRect(g.x - 2.5, g.y - 1, 5, 2);
        }
      }
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const lamp = glow("255, 196, 120");
      for (let i = 1; i < t.line.length; i += 3) {
        for (const s of [-1, 1]) {
          const q = add(t.line[i], scale(side(i), s * 27));
          ctx.globalAlpha = 0.34;
          ctx.drawImage(lamp, q.x - 62, q.y - 62, 124, 124);
          ctx.globalAlpha = 0.9;
          ctx.drawImage(lamp, q.x - 7, q.y - 7, 14, 14);
        }
      }
      ctx.restore();
    }
  }

  drawShadows(ctx, seen, shadow) {
    if (shadow.alpha < 0.02) return;
    for (const t of this.tunnels) {
      if (!seen(t, 90)) continue;
      ctx.fillStyle = `rgba(16, 22, 48, ${shadow.alpha * (1 - 0.85 * t.lit)})`;
      ctx.beginPath();
      // swept along the ground, a step at a time
      for (const { up, points } of t.shades) TunnelRenderer.#trace(ctx, points.map((p) => ({ x: p.x + shadow.x * up, y: p.y + shadow.y * up })));
      ctx.fill();
    }
  }

  // over the cars
  drawHills(ctx, seen, eye, simple = false) { // simple: half the layers, for slower computers
    for (const t of this.tunnels) {
      if (!seen(t, 30)) continue;
      ctx.save();
      const solid = lerp(1, 0.38, t.lit);
      // there are many layers on top of each other: all together they should be this solid
      const layers = simple ? (t.few ||= t.layers.filter((_, i) => i % 2 == 0 || i == t.layers.length - 1)) : t.layers;
      ctx.globalAlpha = t.lit < 0.01 ? 1 : 1 - (1 - solid) ** (1 / layers.length);
      for (const layer of layers) {
        const { up, points } = layer;
        // the side of the sun is lighter. The gradient is in the world: it can stay
        if (!layer.paint) {
          const { base } = (this.season || Seasons.ALL.summer).grass; // the grass (or snow) of the season
          const color = layer.color || [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16) * layer.grass);
          const shade = (k) => `rgb(${color.map((v) => Math.max(0, Math.min(255, Math.round(v * k))))})`;
          layer.paint = ctx.createLinearGradient(t.middle.x - 190, t.middle.y - 230, t.middle.x + 190, t.middle.y + 230);
          layer.paint.addColorStop(0, shade(1.16));
          layer.paint.addColorStop(0.5, shade(1));
          layer.paint.addColorStop(1, shade(0.74));
        }
        ctx.fillStyle = layer.paint;
        ctx.beginPath();
        TunnelRenderer.#trace(ctx, points.map((p) => this.raised(p, eye, up)));
        ctx.fill();
      }
      ctx.globalAlpha = lerp(1, 0.08, t.lit);
      const season = this.season || Seasons.ALL.summer;
      for (const b of t.trees) {
        const at = (h) => this.raised(b.p, eye, b.up + h);
        const dot = (p, r, c) => {
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, 7);
          ctx.fill();
        };
        const foot = at(0);
        dot({ x: foot.x + b.size * 0.35, y: foot.y + b.size * 0.35 }, b.size * 0.95, "rgba(18, 34, 16, 0.25)");
        if (b.kind == "rock") {
          dot(foot, b.size * 0.8, "#77726a");
          dot({ x: foot.x - 2, y: foot.y - 2.5 }, b.size * 0.55, "#98928a");
          dot({ x: foot.x - 3.5, y: foot.y - 4 }, b.size * 0.26, "#b3ada4");
          continue;
        }
        const base = b.kind == "pine" ? [44, 92, 54] : season.leaf(b.tone);
        const c = (k) => `rgb(${base.map((v) => Math.min(255, Math.round(v * k)))})`;
        for (let l = 0; l < 4; l++) {
          const p = at(l * (b.kind == "pine" ? 16 : 9));
          const r = b.size * (b.kind == "pine" ? 1 - l * 0.24 : 1.05 - l * 0.22);
          ctx.fillStyle = c(0.72 + l * 0.15);
          ctx.beginPath();
          for (let a = 0; a < 7; a++) {
            const g = a * 0.9 + l + b.tone * 6;
            const q = { x: p.x + Math.cos(g) * r * 0.48, y: p.y + Math.sin(g) * r * 0.48 };
            ctx.moveTo(q.x + r * 0.55, q.y);
            ctx.arc(q.x, q.y, r * 0.55, 0, 7);
          }
          ctx.fill();
        }
      }
      ctx.globalAlpha = lerp(1, 0.6, t.lit);
      for (const m of t.mouths) this.#mouth(ctx, m, eye);
      ctx.restore();
    }
  }

  // the portal: a concrete wall with an arch, wings along the road, a cornice, and signs over the lanes
  #mouth(ctx, { p, out }, eye) {
    const side = perpendicular(out);
    const at = (x, up, o = 0) => this.raised(add(add(p, scale(side, x)), scale(out, o)), eye, up);
    const { MOUTH: W, HEIGHT: H } = Tunnel;
    const fill = (color, pts) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, pts);
      ctx.fill();
    };
    // the wings: low walls that hold back the slope, going down away from the portal
    for (const s of [-1, 1]) {
      const a = [s * W, 0];
      const b = [s * (W + 34), 62];
      fill(s > 0 ? "#8f897d" : "#a39c8f", [at(a[0], 0), at(b[0], 0, b[1]), at(b[0], 10, b[1]), at(a[0], H)]);
      const [c, d] = [at(a[0], H), at(b[0], 10, b[1])];
      ctx.lineCap = "round";
      for (const [w, color] of [[9, "#77716699"], [6, "#c3bcae"]]) {
        ctx.lineWidth = w;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
      }
    }
    if (dot(out, subtract(eye, p)) > 0) {
      fill("#aaa296", [at(-W, 0), at(W, 0), at(W, H), at(-W, H)]);
      // the joints between the stones
      ctx.strokeStyle = "rgba(70, 64, 54, 0.28)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let z = 9, r = 0; z < H; z += 9, r++) {
        const [a, b] = [at(-W, z), at(W, z)];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        for (let x = -W + (r % 2) * 9; x < W; x += 18) {
          const [c, d] = [at(x, z - 9), at(x, z)];
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(d.x, d.y);
        }
      }
      ctx.stroke();
      const arch = (r, low, high) => {
        const pts = [at(-r, 0)];
        for (let a = 0; a <= 14; a++) pts.push(at(-r * Math.cos((a / 14) * Math.PI), low + high * Math.sin((a / 14) * Math.PI)));
        pts.push(at(r, 0));
        return pts;
      };
      fill("#d8d0c1", arch(82, 15, 27)); // the lining
      fill("#11131a", arch(76, 13, 24));
      // the lamps you see going in
      for (const x of [-27, 27]) {
        const q = at(x, 30);
        ctx.fillStyle = "#ffdf9c";
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, 4, 2, 0, 0, 7);
        ctx.fill();
      }
    }
    // the cornice, and the planting on it
    const line = (z, o, w, color) => {
      const [a, b] = [at(-W - 3, z, o), at(W + 3, z, o)];
      ctx.lineCap = "butt";
      ctx.lineWidth = w;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };
    line(H, 0, 19, "#6f695f");
    line(H + 1, 0, 16, "#bdb5a7");
    line(H + 2, 3, 5, "#ddd6c9");
    // over the lanes: the sign for a tunnel, and a green arrow or a red cross
    const lane = (x, paint) => {
      const q = at(x, H + 3, 2);
      ctx.save();
      ctx.translate(q.x, q.y);
      ctx.rotate(Math.atan2(side.y, side.x));
      paint();
      ctx.restore();
    };
    const right = -25; // (the lane that goes in, seen from outside)
    lane(right, () => {
      ctx.fillStyle = "#14161b";
      ctx.beginPath();
      ctx.roundRect(-8, -8, 16, 16, 2);
      ctx.fill();
      ctx.strokeStyle = "#35f07c";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(0, 5);
      ctx.moveTo(-4, 1);
      ctx.lineTo(0, 5);
      ctx.lineTo(4, 1);
      ctx.stroke();
    });
    lane(-right, () => {
      ctx.fillStyle = "#14161b";
      ctx.beginPath();
      ctx.roundRect(-8, -8, 16, 16, 2);
      ctx.fill();
      ctx.strokeStyle = "#ff4238";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-4.5, -4.5);
      ctx.lineTo(4.5, 4.5);
      ctx.moveTo(4.5, -4.5);
      ctx.lineTo(-4.5, 4.5);
      ctx.stroke();
    });
    lane(0, () => {
      ctx.fillStyle = "#1e5bb8";
      ctx.beginPath();
      ctx.roundRect(-9, -8, 18, 16, 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(0, 1, 6, Math.PI, 0);
      ctx.lineTo(6, 6);
      ctx.lineTo(-6, 6);
      ctx.fill();
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.arc(0, 2, 4, Math.PI, 0);
      ctx.lineTo(4, 6);
      ctx.lineTo(-4, 6);
      ctx.fill();
    });
  }
}
