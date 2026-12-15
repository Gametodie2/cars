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
        if (road.slice(1).some((b, i) => map.yards.has(RoadMap.key(road[i], b)))) continue;
        if (seen.has(key) || !road.slice(1).every((b, i) => (next.get(road[i]) || []).includes(b))) continue;
        seen.add(key);
        Tunnel.#along(world, road.map((i) => points[i]), found);
      }
    }
    found.sort((a, b) => b.score - a.score);
    const chosen = [];
    const busy = (p) => [...[...(world.motorways || []), ...(world.ramps || [])].flat().map((i) => points[i]), ...(world.depots || []).map((d) => d.door)].some((q) => distance(p, q) < 650);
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
      // from the ground up: rock, then grass that gets lighter
      t.layers = [0, 9, 18, 27, 36].map((up, i) => ({ up, points: t.foot, color: `rgb(${112 + i * 7}, ${104 + i * 7}, ${92 + i * 6})` }));
      for (let i = 0; i < 9; i++) {
        const k = i / 8;
        t.layers.push({ up: 44 + k * 78, points: t.slice(k * 0.92 + 0.001), color: `rgb(${lerp(70, 132, k)}, ${lerp(116, 178, k)}, ${lerp(58, 88, k)})` });
      }
      t.bushes = Array.from({ length: 26 }, (_, i) => {
        const r = (n) => TownRenderer.hash(i + t.middle.x, n);
        const k = r(1) * 0.8;
        const edge = t.slice(k);
        const p = edge[Math.floor(r(2) * edge.length)];
        return { p: lerp2D(p, t.middle, 0.12), up: 46 + k * 70, size: 12 + r(3) * 14, rock: r(4) > 0.75 };
      });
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

  // under the cars: the dark inside, with lamps
  drawInside(ctx, seen, glow) {
    for (const t of this.tunnels) {
      if (!seen(t, 90)) continue;
      ctx.fillStyle = "rgba(10, 12, 22, 0.62)";
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, t.floor);
      ctx.fill();
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.5;
      const lamp = glow("255, 190, 110");
      for (let i = 2; i < t.line.length; i += 4) ctx.drawImage(lamp, t.line[i].x - 80, t.line[i].y - 80, 160, 160);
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
      for (const { up, points, color } of layers) {
        ctx.fillStyle = color;
        ctx.beginPath();
        TunnelRenderer.#trace(ctx, points.map((p) => this.raised(p, eye, up)));
        ctx.fill();
      }
      ctx.globalAlpha = lerp(1, 0.1, t.lit);
      for (const b of t.bushes) {
        const p = this.raised(b.p, eye, b.up);
        for (const [k, color] of b.rock ? [[1, "#7b776e"], [0.65, "#99948a"]] : [[1, "#3c6a33"], [0.72, "#467a3a"]]) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, b.size * k, 0, 7);
          ctx.fill();
        }
      }
      ctx.globalAlpha = lerp(1, 0.6, t.lit);
      for (const m of t.mouths) this.#mouth(ctx, m, eye);
      ctx.restore();
    }
  }

  // the stone wall around the opening
  #mouth(ctx, { p, out }, eye) {
    const side = perpendicular(out);
    const at = (x, up) => this.raised(add(p, scale(side, x)), eye, up);
    const { MOUTH: W, HEIGHT: H } = Tunnel;
    if (dot(out, subtract(eye, p)) > 0) {
      ctx.fillStyle = "#a8a093";
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, [at(-W, 0), at(W, 0), at(W, H), at(-W, H)]);
      ctx.fill();
      // the opening: round at the top
      ctx.fillStyle = "#14151b";
      ctx.beginPath();
      const arch = [at(-62, 0)];
      for (let a = 0; a <= 10; a++) arch.push(at(-62 * Math.cos((a / 10) * Math.PI), 18 + 19 * Math.sin((a / 10) * Math.PI)));
      arch.push(at(62, 0));
      TunnelRenderer.#trace(ctx, arch);
      ctx.fill();
    }
    // the top of the wall
    const [a, b] = [at(-W, H), at(W, H)];
    ctx.lineCap = "round";
    for (const [width, color] of [[17, "#6d675d"], [13, "#b9b1a3"], [5, "#d3ccbf"]]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
}
