/* Tunnels: the road goes down between two walls, on under the ground and up again. On top it is just
   grass, with a path and some bushes. Where they are depends on the map: on a long piece of road
   without junctions or zebra crossings. Only for show, the cars just drive on.
   The railway to another town goes under the ground the same way (rails.js). */
class Tunnel {
  static RAMP = 8; // how long the road goes down, in steps of 20 px
  static COVER = 15; // and how long it is under the ground
  static DEEP = 46; // how deep the road is there

  constructor(all, wide = false) {
    this.all = all; // points along the middle of the road, 20 px apart, with the ramps
    this.half = wide ? 134 : 84; // half the width of the cutting: the road with its pavements
    const n = all.length;
    const { RAMP } = Tunnel;
    this.line = all.slice(RAMP, n - RAMP); // the part under the ground
    this.ramps = [all.slice(0, RAMP + 1).reverse(), all.slice(n - RAMP - 1)]; // from the mouth outwards
    this.lit = 0; // how far you can look inside: 0 not at all, 1 completely
    this.mouths = this.ramps.map((r) => ({ p: r[0], out: normalize(subtract(r[2], r[0])) }));
    this.middle = all[n >> 1];
    this.foot = this.strip(this.half);
  }

  // a strip along the road under the ground
  strip(half, line = this.line) {
    return Tunnel.strip(line, half);
  }

  static side(line, i) {
    return perpendicular(normalize(subtract(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)])));
  }

  static strip(line, half) {
    const sides = [half, -half].map((w) => line.map((p, i) => add(p, scale(Tunnel.side(line, i), w))));
    return [...sides[0], ...sides[1].reverse()];
  }

  // is p above it or in the cutting, or closer to that than `margin`?
  covers(p, margin = 0) {
    return distance(p, this.middle) < 900 && Math.min(...this.all.map((q) => distance(p, q))) < this.half + margin;
  }

  // is p on the road inside?
  holds(p, margin = 0) {
    return distance(p, this.middle) < 600 && Math.min(...this.line.map((q) => distance(p, q))) < (this.half > 100 ? 110 : 60) + margin;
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
        Tunnel.#along(world, road.map((i) => points[i]), found, map.wide && road.slice(1).some((b, i) => map.wide.has(RoadMap.key(road[i], b))));
      }
    }
    found.sort((a, b) => b.score - a.score);
    const chosen = [];
    const busy = (p) => [...[...(world.motorways || []), ...(world.ramps || [])].flat().map((i) => points[i]), ...[...(world.depots || []), ...(world.mall ? [world.mall] : [])].map((d) => d.door)].some((q) => distance(p, q) < 650);
    for (const { line, wide } of found) {
      if (busy(line[line.length >> 1])) continue;
      const tunnel = new Tunnel(line, !!wide);
      if (chosen.some((t) => distance(t.middle, tunnel.middle) < 1300)) continue;
      chosen.push(tunnel);
      if (chosen.length == 4) break;
    }
    return chosen;
  }

  // all the places along one road where a tunnel would fit
  static #along(world, road, found, wide) {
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
        others.every((s) => s.distanceToPoint(p) > 190) &&
        world.markings.every((m) => m instanceof Stop || m instanceof Light || m instanceof Yield || distance(m.center, p) > 170)
    );
    const SIZE = Tunnel.RAMP * 2 + Tunnel.COVER; // dots long
    for (let i = 8; i + SIZE + 8 < dots.length; i += 2) {
      if (!clear.slice(i, i + SIZE).every(Boolean)) continue;
      const line = dots.slice(i, i + SIZE);
      const bend = dot(normalize(subtract(line[3], line[0])), normalize(subtract(line.at(-1), line.at(-4))));
      if (bend < 0.75) continue;
      found.push({ line, wide, score: 2 * bend - distance(line[SIZE >> 1], bounds) / 4000 });
    }
  }
}

class TunnelRenderer {
  constructor(tunnels, raised) {
    this.tunnels = tunnels;
    this.raised = raised; // where something high up (or deep down) seems to be (renderer.js)
    this.before = performance.now();
    const { hash } = TownRenderer;
    for (const t of tunnels) {
      const all = t.strip(t.half + 20, t.all);
      const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
      Object.assign(t, { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
      // what grows on top, not on the path that runs across
      const n = t.line.length - 1;
      t.plants = Array.from({ length: 26 }, (_, k) => {
        const r = (m) => hash(k + t.middle.x, m);
        const i = Math.round(1.5 + r(1) * (n - 3));
        return { p: add(t.line[i], scale(Tunnel.side(t.line, i), (r(2) - 0.5) * 2 * (t.half - 16))), i, r: 7 + r(3) * 9, tone: r(4) };
      }).filter((b) => Math.abs(b.i - n / 2) > 1.6);
    }
  }

  static #trace(ctx, points, close = true) {
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (close) ctx.closePath();
  }

  // look inside when the car you follow is in there
  look(car) {
    const now = performance.now();
    const step = Math.min(0.1, (now - this.before) / 1000);
    this.before = now;
    for (const t of this.tunnels) t.lit += ((t.holds(car, 10) ? 1 : 0) - t.lit) * (1 - Math.exp(-step * 6));
  }

  /* a cutting: the ground goes down from the far end of `ramp` to the mouth (ramp[0]). Under the cars:
     the shade on the road and the walls you can see, so those on the other side from where you look */
  static cutting(ctx, ramp, half, raised, eye, shadow = null) {
    const { DEEP } = Tunnel;
    const n = ramp.length - 1;
    const deep = (i) => DEEP * (1 - i / n) ** 0.8;
    const edge = (s, i, more = 0) => add(ramp[i], scale(Tunnel.side(ramp, i), s * (half + more)));
    ctx.save();
    ctx.beginPath();
    TunnelRenderer.#trace(ctx, Tunnel.strip(ramp, half));
    ctx.clip();
    // darker the further down
    const [a, b] = [ramp[0], ramp[n]];
    const shade = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    shade.addColorStop(0, "rgba(10, 13, 22, 0.62)");
    shade.addColorStop(0.3, "rgba(10, 13, 22, 0.34)");
    shade.addColorStop(1, "rgba(10, 13, 22, 0)");
    ctx.fillStyle = shade;
    ctx.fillRect(Math.min(a.x, b.x) - 400, Math.min(a.y, b.y) - 400, Math.abs(a.x - b.x) + 800, Math.abs(a.y - b.y) + 800);
    for (const s of [-1, 1]) {
      const top = ramp.map((_, i) => edge(s, i));
      // how deep it looks: at least a little wall on both sides, more on the side that faces you
      const down = ramp.map((_, i) => {
        const p = raised(top[i], eye, -deep(i) * 1.5);
        const q = edge(s, i, -deep(i) * 0.16);
        const out = scale(Tunnel.side(ramp, i), s);
        return dot(subtract(p, q), out) < 0 ? p : q;
      });
      // the shadow of the wall on the road
      if (shadow && shadow.alpha > 0.02) {
        ctx.fillStyle = `rgba(10, 14, 30, ${shadow.alpha * 0.8})`;
        ctx.beginPath();
        TunnelRenderer.#trace(ctx, [...top, ...top.map((p, i) => ({ x: p.x + shadow.x * deep(i), y: p.y + shadow.y * deep(i) })).reverse()]);
        ctx.fill();
      }
      const light = dot(Tunnel.side(ramp, 0), { x: 0.6, y: 0.8 }) * s; // the sun comes from the north west
      ctx.fillStyle = light > 0 ? "#b9b4a9" : "#98948b";
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, [...top, ...down.reverse()]);
      ctx.fill();
      down.reverse();
      // the joints in the concrete
      ctx.strokeStyle = "rgba(60, 58, 52, 0.4)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 1; i < n; i += 2) {
        ctx.moveTo(top[i].x, top[i].y);
        ctx.lineTo(down[i].x, down[i].y);
      }
      TunnelRenderer.#trace(ctx, down, false);
      ctx.stroke();
    }
    ctx.restore();
  }

  // over the cars: the dark mouth with its beam, and the edge with a railing round the cutting
  static portal(ctx, ramp, half, raised, eye) {
    const { DEEP } = Tunnel;
    const n = ramp.length - 1;
    const out = normalize(subtract(ramp[2], ramp[0]));
    const side = Tunnel.side(ramp, 0);
    const at = (x, o, up = 0) => raised(add(add(ramp[0], scale(side, x)), scale(out, o)), eye, up);
    const quad = (points, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, points);
      ctx.fill();
    };
    // the dark under the beam: deep when you look into it, a strip when you are above it
    const low = [at(-half, 0, -DEEP * 1.5), at(half, 0, -DEEP * 1.5)];
    const reach = Math.max(9, dot(subtract(low[0], at(-half, 0)), out));
    const dark = ctx.createLinearGradient(ramp[0].x, ramp[0].y, ramp[0].x + out.x * (reach + 30), ramp[0].y + out.y * (reach + 30));
    dark.addColorStop(0, "rgba(6, 8, 14, 0.95)");
    dark.addColorStop(reach / (reach + 30), "rgba(6, 8, 14, 0.75)");
    dark.addColorStop(1, "rgba(6, 8, 14, 0)");
    quad([at(-half, 0), at(half, 0), at(half, reach + 30), at(-half, reach + 30)], dark);
    const line = (points, width, color, dash = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "butt";
      ctx.lineJoin = "round";
      ctx.setLineDash(dash);
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, points, false);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    // the edge, all the way round in one go
    const along = (s) => ramp.map((p, i) => add(p, scale(Tunnel.side(ramp, i), s * (half + 3))));
    const rim = [...along(-1).reverse(), ...along(1)];
    line(rim.map((p) => ({ x: p.x + 2.5, y: p.y + 3.5 })), 10, "rgba(16, 24, 16, 0.28)");
    line(rim, 10, "#a8a397");
    line(rim, 7, "#d3cec2");
    const rail = rim.map((p) => raised(p, eye, 13));
    ctx.strokeStyle = "#59626b";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    rim.forEach((p, i) => (ctx.moveTo(p.x, p.y), ctx.lineTo(rail[i].x, rail[i].y)));
    ctx.stroke();
    line(rail, 2.4, "#7b858f");
    line(rail, 1, "#c4ccd3");
    // how high you can be
    const c = at(0, 2, 4);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(Math.atan2(side.y, side.x) + (side.x < 0 ? Math.PI : 0));
    for (const x of half > 70 ? [-25, 25] : []) {
      ctx.fillStyle = "#d8281e";
      ctx.beginPath();
      ctx.arc(x, 0, 7, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(x, 0, 5.2, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#15181c";
      ctx.font = "800 5.4px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("4,5", x, 0.3);
    }
    ctx.restore();
  }

  // under the cars: the ramps, and inside the dark with two rows of lamps and escape signs
  drawInside(ctx, seen, glow, eye, shadow) {
    for (const t of this.tunnels) {
      if (!seen(t, 90)) continue;
      for (const r of t.ramps) TunnelRenderer.cutting(ctx, r, t.half, this.raised, eye, shadow);
      if (t.lit < 0.02) continue;
      ctx.fillStyle = "rgba(12, 14, 24, 0.62)";
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, t.foot);
      ctx.fill();
      const n = t.line.length - 1;
      ctx.lineJoin = "round";
      for (const s of [-1, 1]) {
        for (const [off, w, c] of [[5, 10, "#4a4b50"], [9, 4, "#c9b48a"], [12, 1.5, "#f2dfb4"]]) {
          ctx.strokeStyle = c;
          ctx.lineWidth = w;
          ctx.lineCap = "butt";
          ctx.beginPath();
          TunnelRenderer.#trace(ctx, t.line.map((p, i) => add(p, scale(Tunnel.side(t.line, i), s * (t.half - off)))), false);
          ctx.stroke();
        }
        for (let i = 3; i < n; i += 5) {
          const g = add(t.line[i], scale(Tunnel.side(t.line, i), s * (t.half - 11)));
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
          const q = add(t.line[i], scale(Tunnel.side(t.line, i), s * 27));
          ctx.globalAlpha = 0.34;
          ctx.drawImage(lamp, q.x - 62, q.y - 62, 124, 124);
          ctx.globalAlpha = 0.9;
          ctx.drawImage(lamp, q.x - 7, q.y - 7, 14, 14);
        }
      }
      ctx.restore();
    }
  }

  /* over the cars: the ground on top, with the same grass as around it (`grass` draws that), a path
     and bushes, and the mouths */
  drawTops(ctx, seen, eye, grass) {
    const { season } = this;
    for (const t of this.tunnels) {
      if (!seen(t, 60)) continue;
      ctx.save();
      ctx.globalAlpha = lerp(1, 0.16, t.lit);
      ctx.save();
      ctx.beginPath();
      TunnelRenderer.#trace(ctx, t.strip(t.half + 1));
      ctx.clip();
      grass();
      // a path across, for a walk in the green
      const mid = t.line.length >> 1;
      const side = Tunnel.side(t.line, mid);
      const [a, b] = [-1, 1].map((s) => add(t.line[mid], scale(side, s * (t.half + 8))));
      for (const [w, c] of [[26, "rgba(90, 80, 56, 0.3)"], [21, season.snow ? "#d9d4c8" : "#cfc09a"]]) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
      for (const { p, r, tone } of t.plants) {
        const base = season.snow ? [214, 224, 226] : season.leaf(tone * 0.7);
        for (const [k, up, light] of [[1.05, 0, 0.5], [1, 5, 0.8], [0.7, 11, 1], [0.38, 15, 1.2]]) {
          const q = this.raised(p, eye, up);
          ctx.fillStyle = up ? `rgb(${base.map((v) => Math.min(255, Math.round(v * light)))})` : "rgba(16, 30, 16, 0.3)";
          ctx.beginPath();
          for (let g = 0; g < 5; g++) {
            const [x, y] = [q.x + Math.cos(g * 1.26 + tone * 6) * r * k * 0.45 + (up ? 0 : 3), q.y + Math.sin(g * 1.26 + tone * 6) * r * k * 0.45 + (up ? 0 : 4)];
            ctx.moveTo(x + r * k * 0.6, y);
            ctx.arc(x, y, r * k * 0.6, 0, 7);
          }
          ctx.fill();
        }
      }
      ctx.globalAlpha = lerp(1, 0.7, t.lit);
      for (const r of t.ramps) TunnelRenderer.portal(ctx, r, t.half, this.raised, eye);
      ctx.restore();
    }
  }
}
