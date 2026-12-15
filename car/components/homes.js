/* Around the houses. Behind: a garden with a terrace against the house, a lawn, flower beds and shrubs
   along a hedge or a fence, and now and then a shed, a pool, a trampoline or a vegetable patch. In
   front: a bit of lawn with flowers under the windows, a path to the door, and the drive with the car
   of who lives there (life.js). The places come from the town (cityGen.js, #garden).

   Everything is drawn in the garden's own frame: x along the street, y away from the house. It all
   stays the same for the same garden (TownRenderer.hash), and is kept as a picture (groundCache.js),
   so it may be detailed. */
class HomeRenderer {
  static COLORS = ["#c62828", "#1565c0", "#2e7d32", "#f9a825", "#6a1b9a", "#ececec", "#37474f", "#8d6e63", "#00838f", "#d84315", "#9e9e9e", "#212121"];
  static PAVING = [["#c9bfae", "#b6ab98"], ["#b8b4ad", "#a29d95"], ["#c79f80", "#b1886a"]];

  constructor(world) {
    const box = (o, pts) => Object.assign(o, {
      x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)),
      y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)),
    });
    const homes = world.buildings.filter((b) => b.garden || b.drive);
    this.gardens = homes.filter((b) => b.garden).map((b) => {
      const { points: p } = b.garden;
      return box({ ...b.garden, w: distance(p[0], p[1]), d: distance(p[0], p[3]), hx: normalize(subtract(p[1], p[0])), hy: normalize(subtract(p[3], p[0])) }, p);
    });
    this.fronts = homes.filter((b) => b.front).map((b) => {
      const { at, h, n, len, deep } = b.front;
      const far = add(add(at, scale(h, len)), scale(n, deep));
      return box({ ...b.front }, [at, far, add(at, scale(h, len)), add(at, scale(n, deep))]);
    });
    this.drives = homes.filter((b) => b.drive).map((b) => box(b.drive, b.drive.points));
    // until somebody lives there (life.js): a car on about half of the drives
    for (const d of this.drives) {
      const r = TownRenderer.hash(d.spot.x, d.spot.y);
      if (d.fits && r < 0.5 && d.car === undefined) d.car = { model: Vehicles.pick(r < 0.15 ? "calm" : "normal"), color: HomeRenderer.COLORS[Math.floor(r * 24) % HomeRenderer.COLORS.length] };
    }
  }

  /* ---- small things ---- */

  static #dot(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  }

  static #box(ctx, x, y, w, h, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  // a shrub: a few round tufts, lighter where the sun falls
  static #shrub(ctx, x, y, r, dark, light, rand) {
    const { hash } = TownRenderer;
    HomeRenderer.#dot(ctx, x + r * 0.22, y + r * 0.28, r * 1.08, "rgba(16, 26, 20, 0.22)");
    for (let k = 0; k < 6; k++) {
      const a = k * 1.05 + rand;
      HomeRenderer.#dot(ctx, x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * (0.48 + 0.14 * hash(k, rand)), dark);
    }
    HomeRenderer.#dot(ctx, x, y, r * 0.72, dark);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.26 + rand * 2;
      HomeRenderer.#dot(ctx, x - r * 0.14 + Math.cos(a) * r * 0.36, y - r * 0.18 + Math.sin(a) * r * 0.36, r * 0.27, light);
    }
  }

  // a trimmed hedge along a line: rounded tufts next to each other, with a light top
  static #hedge(ctx, x0, y0, x1, y1, tint, seed) {
    const { hash } = TownRenderer;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(2, Math.round(len / 7));
    const at = (k) => [x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n];
    ctx.lineCap = "round";
    ctx.lineWidth = 11;
    ctx.strokeStyle = "rgba(16, 26, 20, 0.2)";
    ctx.beginPath();
    ctx.moveTo(x0 + 3, y0 + 3.5);
    ctx.lineTo(x1 + 3, y1 + 3.5);
    ctx.stroke();
    ctx.fillStyle = tint.hedge;
    ctx.beginPath();
    for (let k = 0; k <= n; k++) {
      const [x, y] = at(k);
      const r = 5 + hash(k, seed) * 1.5;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, 7);
    }
    ctx.fill();
    ctx.fillStyle = tint.hedgeTop;
    ctx.beginPath();
    for (let k = 0; k <= n; k++) {
      const [x, y] = at(k);
      const r = 2.4 + hash(k, seed + 1) * 1.3;
      ctx.moveTo(x - 1 + r, y - 1);
      ctx.arc(x - 1, y - 1, r, 0, 7);
    }
    ctx.fill();
  }

  // a wooden fence: a line of planks with posts
  static #fence(ctx, x0, y0, x1, y1) {
    ctx.lineCap = "butt";
    for (const [w, c, o] of [[4, "rgba(16, 26, 20, 0.2)", 2.5], [4, "#8a6a4a", 0], [1.6, "#b08b63", -0.6]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(x0 + o, y0 + o);
      ctx.lineTo(x1 + o, y1 + o);
      ctx.stroke();
    }
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 24));
    for (let k = 0; k <= n; k++) HomeRenderer.#box(ctx, x0 + ((x1 - x0) * k) / n - 2.4, y0 + ((y1 - y0) * k) / n - 2.4, 4.8, 4.8, 1, "#6d5238");
  }

  // a flower bed: dark earth with a soft edge, green and flowers in it
  static #bed(ctx, x, y, w, h, season, tint, seed) {
    const { hash } = TownRenderer;
    HomeRenderer.#box(ctx, x, y, w, h, Math.min(w, h) / 2, season.snow ? "#b9b4ac" : "#6b5138");
    const n = Math.round((w * h) / 38);
    for (let k = 0; k < n; k++) {
      const px = x + 3 + hash(k, seed) * (w - 6);
      const py = y + 3 + hash(k + 9, seed * 2) * (h - 6);
      HomeRenderer.#dot(ctx, px, py, 2.2 + hash(k, seed + 3) * 1.6, k % 3 ? tint.hedge : tint.hedgeTop);
    }
    if (season.snow) return;
    const colors = [["#e2574c", "#f6a5a0"], ["#f4c542", "#fff1b8"], ["#9b6dd7", "#d9c2f2"], ["#f08fc0", "#ffffff"], ["#ffffff", "#f4c542"]][Math.floor(hash(seed, 5) * 5)];
    for (let k = 0; k < n * 0.8; k++) HomeRenderer.#dot(ctx, x + 3 + hash(k + 3, seed * 3) * (w - 6), y + 3 + hash(k + 5, seed * 4) * (h - 6), 1.1 + hash(k, 2) * 0.7, colors[k % 2]);
  }

  static #paving(ctx, x, y, w, h, [color, line], T = 9) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = line;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i * T < h; i++) {
      ctx.moveTo(x, y + i * T);
      ctx.lineTo(x + w, y + i * T);
      for (let k = (i % 2) * (T / 2); k < w; k += T) {
        ctx.moveTo(x + k, y + i * T);
        ctx.lineTo(x + k, y + Math.min(h, (i + 1) * T));
      }
    }
    ctx.stroke();
  }

  // a table with chairs, and a parasol over it
  static #table(ctx, x, y, seed) {
    const { hash } = TownRenderer;
    HomeRenderer.#dot(ctx, x + 4, y + 5, 12, "rgba(16, 22, 30, 0.2)");
    if (hash(seed, 8) < 0.55) {
      const color = ["#d8564b", "#3f7fb5", "#e7b93f", "#4f9a6b"][Math.floor(hash(seed, 9) * 4)];
      for (let k = 0; k < 8; k++) {
        ctx.fillStyle = k % 2 ? "#f6f1e6" : color;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, 13, (k * Math.PI) / 4, ((k + 1) * Math.PI) / 4);
        ctx.fill();
      }
      HomeRenderer.#dot(ctx, x, y, 1.4, "#8a8578");
      return;
    }
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + 0.5;
      HomeRenderer.#box(ctx, x + Math.cos(a) * 9 - 2.6, y + Math.sin(a) * 9 - 2.6, 5.2, 5.2, 1.6, "#5c6670");
    }
    HomeRenderer.#dot(ctx, x, y, 6, "#a5764c");
    HomeRenderer.#dot(ctx, x - 1, y - 1, 4.4, "#bd8d60");
  }

  static #thing(ctx, thing, x, y, season) {
    ctx.save();
    ctx.translate(x, y);
    const { hash } = TownRenderer;
    if (thing == "shed") {
      ctx.fillStyle = "rgba(16, 22, 30, 0.24)";
      ctx.fillRect(-13, -9, 36, 27);
      // two slopes, the far one darker, with shingles
      ctx.fillStyle = season.snow ? "#dfe6ec" : "#7d4f3a";
      ctx.fillRect(-18, -14, 36, 14);
      ctx.fillStyle = season.snow ? "#f2f5f8" : "#97634a";
      ctx.fillRect(-18, 0, 36, 13);
      ctx.strokeStyle = "rgba(40, 22, 14, 0.3)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const l of [-9.5, -5, 4.5, 9]) {
        ctx.moveTo(-18, l);
        ctx.lineTo(18, l);
      }
      ctx.stroke();
      HomeRenderer.#box(ctx, -18.5, -1, 37, 2, 1, "#5b3526");
    } else if (thing == "pool") {
      HomeRenderer.#box(ctx, -31, -19, 62, 38, 6, "#e9e2d2");
      const water = ctx.createLinearGradient(-25, -13, 25, 13);
      water.addColorStop(0, season.snow ? "#b9dbe6" : "#7fdcf0");
      water.addColorStop(1, season.snow ? "#93bdcc" : "#2e9fcb");
      HomeRenderer.#box(ctx, -25, -13, 50, 26, 8, water);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const [a, b] = [-18 + hash(k, 1) * 30, -9 + hash(k, 2) * 17];
        ctx.moveTo(a, b);
        ctx.quadraticCurveTo(a + 3, b - 2.4, a + 7, b);
      }
      ctx.stroke();
      for (const k of [-6, 7]) HomeRenderer.#box(ctx, k - 4, 21.5, 8, 15, 2, "#f3efe4"); // sunbeds
    } else if (thing == "trampoline") {
      HomeRenderer.#dot(ctx, 4, 5, 17, "rgba(16, 22, 30, 0.2)");
      HomeRenderer.#dot(ctx, 0, 0, 17, "#2c5f9e");
      HomeRenderer.#dot(ctx, 0, 0, 15, "#4a86cc");
      HomeRenderer.#dot(ctx, 0, 0, 12.4, "#23262b");
      HomeRenderer.#dot(ctx, -2, -2, 8.5, "#31353b");
      for (let k = 0; k < 6; k++) HomeRenderer.#dot(ctx, Math.cos(k * 1.047) * 17, Math.sin(k * 1.047) * 17, 1.5, "#d5dade");
    } else if (thing == "patch") {
      for (const r of [-12, 0, 12]) {
        HomeRenderer.#box(ctx, -27, r - 4.6, 54, 9.2, 2, "#8a6a4a");
        HomeRenderer.#box(ctx, -25.6, r - 3.4, 51.2, 6.8, 1.4, season.snow ? "#d9dde0" : "#5d4330");
        if (season.snow) continue;
        for (let k = 0; k < 9; k++) {
          const px = -22 + k * 5.5;
          HomeRenderer.#dot(ctx, px, r, 2.5, r ? "#4f8f3c" : "#6fae4a");
          HomeRenderer.#dot(ctx, px - 0.5, r - 0.6, 1.3, r < 0 ? "#e5573f" : r ? "#8cc667" : "#b7dd8a");
        }
      }
    }
    ctx.restore();
  }

  // the drawing frame of a garden: from corner `o`, x along the street and y away from the house
  static #frame(ctx, o, h, n, paint) {
    ctx.save();
    ctx.transform(h.x, h.y, n.x, n.y, o.x, o.y);
    paint();
    ctx.restore();
  }

  static #lawn(ctx, x, y, w, h, tint, seed) {
    const { hash } = TownRenderer;
    ctx.fillStyle = tint.lawn;
    ctx.fillRect(x, y, w, h);
    // mown in strips, not quite straight and not quite the same
    for (let k = 0, at = 0; at < w; k++) {
      const wide = 12 + hash(k, seed) * 3;
      if (k % 2) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = tint.stripe;
        ctx.fillRect(x + at, y, Math.min(wide, w - at), h);
        ctx.globalAlpha = 1;
      }
      at += wide;
    }
    // and a few tufts and daisies
    for (let k = 0; k < (w * h) / 260; k++) {
      ctx.fillStyle = k % 5 ? "rgba(40, 80, 36, 0.18)" : "rgba(255, 255, 255, 0.5)";
      ctx.fillRect(x + hash(k, seed + 4) * w, y + hash(k, seed + 6) * h, 1.4, k % 5 ? 3 : 1.4);
    }
  }

  #garden(ctx, g, season, tint) {
    const { hash } = TownRenderer;
    const { w, d } = g;
    const seed = hash(g.points[0].x, g.points[0].y) * 50;
    const r = (k) => hash(k, seed);
    HomeRenderer.#frame(ctx, g.points[0], g.hx, g.hy, () => {
      HomeRenderer.#lawn(ctx, 0, 0, w, d, tint, seed);
      // the terrace, against the house
      const paving = HomeRenderer.PAVING[Math.floor(r(1) * 3)];
      const tw = w * (0.4 + r(2) * 0.25);
      const tx = r(3) < 0.5 ? 10 : w - tw - 10;
      const td = Math.min(34, d * 0.36);
      HomeRenderer.#paving(ctx, tx, 0, tw, td, paving);
      HomeRenderer.#table(ctx, tx + tw * (0.35 + r(4) * 0.3), td * 0.52, seed);
      for (const k of [0, 1]) if (r(5 + k) < 0.7) HomeRenderer.#shrub(ctx, tx + (k ? tw - 4 : 4), td - 3, 4.4, "#3f7a3a", "#79b566", seed + k); // pots
      // beds along the back and one side
      HomeRenderer.#bed(ctx, 9, d - 19, w * (0.45 + r(7) * 0.4), 11, season, tint, seed + 1);
      const right = tx < w / 2;
      HomeRenderer.#bed(ctx, right ? w - 19 : 8, td * 0.4, 11, d * 0.42, season, tint, seed + 2);
      // the special thing, with stepping stones to it
      if (g.thing && d > 70) {
        const half = { shed: 20, pool: 34, trampoline: 20, patch: 30 }[g.thing];
        const x = Math.max(half + 12, Math.min(w - half - 22, w * (0.25 + r(8) * 0.5)));
        const y = Math.min(d - 40, td + (d - td) * 0.52);
        const from = { x: tx + tw / 2, y: td + 4 };
        const n = Math.max(1, Math.floor((y - 16 - from.y) / 8));
        for (let k = 0; k < n; k++) HomeRenderer.#box(ctx, lerp(from.x, x, k / n) - 3.4, lerp(from.y, y - 16, k / n) - 2.6, 6.8, 5.2, 2.2, paving[0]);
        HomeRenderer.#thing(ctx, g.thing, x, y, season);
      }
      // shrubs and a small tree in the corners
      const leaf = season.bare ? ["#75695c", "#9a8f83"] : season.leaf ? [0.72, 1.05].map((k) => `rgb(${season.leaf(r(9)).map((v) => Math.round(v * k))})`) : ["#3f7a3a", "#79b566"];
      HomeRenderer.#shrub(ctx, right ? w - 20 : 20, d - 22, 12 + r(10) * 5, ...leaf, seed);
      if (r(11) < 0.6) HomeRenderer.#shrub(ctx, right ? 18 : w - 18, d - 20, 8 + r(12) * 4, tint.hedge, tint.hedgeTop, seed + 5);
      if (season.snow) {
        // the snow lies thick where nobody walks
        ctx.globalAlpha = 0.5;
        for (let k = 0; k < 7; k++) HomeRenderer.#dot(ctx, 16 + r(20 + k) * (w - 32), td + 10 + r(30 + k) * (d - td - 26), 7 + r(40 + k) * 9, "#ffffff");
        ctx.globalAlpha = 1;
      }
      // the hedge or the fence round it, open at the house
      const line = r(13) < 0.68 ? (...a) => HomeRenderer.#hedge(ctx, ...a, tint, seed) : (...a) => HomeRenderer.#fence(ctx, ...a);
      line(0, 2, 0, d);
      line(w, 2, w, d);
      line(0, d, w, d);
    });
  }

  #front(ctx, f, season, tint) {
    const { hash } = TownRenderer;
    const seed = hash(f.at.x, f.at.y) * 50;
    const { len, deep, a0 } = f;
    HomeRenderer.#frame(ctx, f.at, f.h, f.n, () => {
      const left = a0 > len / 2; // the part next to the drive
      const [x0, x1] = left ? [2, a0 - 4] : [a0 + 66, len - 2];
      if (x1 - x0 < 24) return;
      HomeRenderer.#lawn(ctx, x0, 2, x1 - x0, deep - 2, tint, seed);
      // the path to the door, and flowers under the windows
      const door = left ? x1 - 22 : x0 + 8;
      HomeRenderer.#paving(ctx, door, 0, 14, deep, HomeRenderer.PAVING[Math.floor(hash(seed, 1) * 3)], 7);
      const [b0, b1] = left ? [x0 + 3, door - 4] : [door + 18, x1 - 3];
      if (b1 - b0 > 16) {
        HomeRenderer.#bed(ctx, b0, deep - 11, b1 - b0, 10, season, tint, seed + 3);
        if (hash(seed, 2) < 0.55) HomeRenderer.#hedge(ctx, b0 + 3, 4, b1 - 3, 4, tint, seed);
        if (hash(seed, 3) < 0.6) HomeRenderer.#shrub(ctx, lerp(b0, b1, 0.2 + hash(seed, 4) * 0.6), deep * 0.5, 6 + hash(seed, 5) * 3, tint.hedge, tint.hedgeTop, seed);
      }
    });
  }

  // on the grass, before the roads
  drawGardens(ctx, seen, tint, season) {
    for (const g of this.gardens) if (seen(g, 20)) this.#garden(ctx, g, season, tint);
    for (const f of this.fronts) if (seen(f, 10)) this.#front(ctx, f, season, tint);
  }

  // the drives: after the roads
  drawDrives(ctx, seen) {
    for (const d of this.drives) {
      if (!seen(d, 10)) continue;
      const [p, q, , s] = d.points;
      const seed = TownRenderer.hash(p.x, p.y);
      HomeRenderer.#frame(ctx, p, normalize(subtract(q, p)), normalize(subtract(s, p)), () => {
        const [w, h] = [distance(p, q), distance(p, s)];
        HomeRenderer.#paving(ctx, 0, 0, w, h, HomeRenderer.PAVING[Math.floor(seed * 3)], 7);
        ctx.strokeStyle = "rgba(90, 84, 72, 0.5)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, h);
        ctx.moveTo(w, 0);
        ctx.lineTo(w, h);
        ctx.stroke();
        if (seed > 0.6) HomeRenderer.#dot(ctx, w * 0.5, h * 0.5, 5, "rgba(30, 30, 34, 0.12)"); // a drop of oil
      });
    }
  }

  // and the cars on them
  drawParked(ctx, seen, shadow) {
    for (const d of this.drives) {
      if (!d.car || !seen(d, 40)) continue;
      const pic = Vehicles.picture(d.car.model, d.car.color);
      ctx.save();
      ctx.translate(d.spot.x, d.spot.y);
      // its shadow, the way the sun shines
      if (shadow && shadow.alpha > 0.02) {
        ctx.fillStyle = `rgba(0, 0, 0, ${shadow.alpha})`;
        ctx.save();
        ctx.translate(shadow.x * 14, shadow.y * 14);
        ctx.rotate(-d.spot.angle);
        ctx.beginPath();
        ctx.roundRect(-pic.wid / 2, -pic.len / 2, pic.wid, pic.len, 6);
        ctx.fill();
        ctx.restore();
      }
      ctx.rotate(-d.spot.angle);
      ctx.drawImage(pic.canvas, -pic.w / 2, -pic.h / 2, pic.w, pic.h);
      ctx.restore();
    }
  }
}
