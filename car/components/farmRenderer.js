/* Draws the countryside (farms.js): the ground of every plot goes in the picture of the ground
   (groundCache.js); crops, machines and animals are drawn per frame, and what stands up (barns, silos,
   greenhouses, solar panels, wind turbines) leans away from the middle of the screen like the houses. */
class FarmRenderer {
  constructor(farms, season, daylight, raised) {
    Object.assign(this, { plots: farms.plots, turbines: farms.turbines, season, daylight, raised });
    this.tiles = new Map();
    for (const p of this.plots) p.parts = FarmRenderer.#parts(p);
  }

  /* ---- what stands on a plot ---- */

  static #parts(p) {
    const part = (type, x, y, w, d, high, more = {}) => ({ type, x, y, w, d, high, base: p.rect(x, y, w, d), middle: p.at(x + w / 2, y + d / 2), ...more });
    const tank = (x, y, r, high, more) => ({ type: "tank", x, y, r, high, middle: p.at(x, y), ...more });
    const { w, d } = p;
    if (p.kind == "yard") {
      return [
        part("gable", -320, 66, 130, 92, 58, { wall: [238, 228, 206], roof: [176, 74, 54], windows: true, chimney: true }),
        part("gable", -120, 270, 250, 126, 66, { wall: [168, 62, 46], roof: [112, 118, 126], door: true, solar: true, boards: true }),
        part("gable", 130, 66, 196, 96, 46, { wall: [232, 234, 230], roof: [74, 110, 82], door: true, vents: true }),
        part("gable", -318, 290, 120, 84, 44, { wall: [150, 112, 74], roof: [128, 84, 58], door: true, boards: true }),
        tank(190, 222, 22, 128, { color: [206, 212, 218], dome: true }),
        tank(240, 222, 22, 128, { color: [206, 212, 218], dome: true }),
        tank(290, 222, 22, 112, { color: [74, 120, 84], dome: true }),
        tank(200, 340, 38, 40, { color: [92, 132, 160], open: true }),
        tank(288, 338, 24, 62, { color: [62, 98, 74], drop: true }),
        part("box", -160, 206, 44, 24, 24, { color: [236, 240, 244], top: "#f7f9fb", sign: "battery" }),
      ];
    }
    if (p.kind == "glass") {
      const list = [];
      for (let k = 0; k < 3; k++) list.push(part("glass", -w / 2 + 24, 22 + k * 108, w - 150, 90, 30, { crop: k }));
      list.push(tank(w / 2 - 66, 80, 34, 46, { color: [92, 132, 160], open: true }), tank(w / 2 - 66, 170, 34, 46, { color: [92, 132, 160], open: true }), part("box", w / 2 - 102, 240, 72, 60, 34, { color: [214, 220, 224], top: "#c3cacf" }));
      return list;
    }
    const hut = { cows: [110, 60, [150, 112, 74], [122, 70, 52]], sheep: [80, 46, [158, 122, 84], [112, 118, 126]], horses: [130, 56, [142, 96, 62], [70, 78, 92]], goats: [70, 44, [158, 122, 84], [160, 74, 54]], chickens: [70, 46, [190, 70, 52], [236, 238, 240]], ducks: [44, 34, [158, 122, 84], [112, 118, 126]] }[p.kind];
    if (hut) return [part("gable", -w / 2 + 20, d - 20 - hut[1], hut[0], hut[1], 30, { wall: hut[2], roof: hut[3], door: true, boards: true, low: true })];
    if (p.kind == "pigs") return [0, 1, 2].map((k) => part("ark", -w / 2 + 14 + k * 60, d - 56, 46, 40, 22));
    if (p.kind == "solar") {
      const list = [];
      for (let y = 30; y < d - 50; y += 54) for (let x = -w / 2 + 26; x < w / 2 - 110; x += 104) if (!(x > w / 2 - 150 && y > d - 110)) list.push(part("panel", x, y, 94, 34, 14));
      list.push(part("box", w / 2 - 64, d - 60, 40, 30, 26, { color: [226, 232, 236], top: "#f3f6f8", sign: "battery" }));
      return list;
    }
    if (p.kind == "orchard") {
      const list = [];
      const { hash } = TownRenderer;
      for (let y = 46, r = 0; y < d - 30; y += 62, r++) for (let x = -w / 2 + 42; x < w / 2 - 30; x += 58) list.push({ type: "fruit", x, y, r: 19 + hash(x, y + p.o.x) * 6, high: 34, pear: r % 3 == 2, middle: p.at(x, y) });
      return list;
    }
    return [];
  }

  /* ---- little helpers ---- */

  static #rr(ctx, x, y, w, h, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  static #dot(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  }

  static #fill(ctx, points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }

  static #rgb(c, k = 1) {
    return `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))))})`;
  }

  static #frame(ctx, p, paint) {
    ctx.save();
    ctx.transform(p.h.x, p.h.y, p.n.x, p.n.y, p.corner.x, p.corner.y);
    paint();
    ctx.restore();
  }

  // a picture of 64 x 64 that goes on and on: rows of something, along x
  #tile(ctx, name) {
    if (!this.tiles.has(name)) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d");
      g.scale(2, 2);
      FarmRenderer.#paintTile(g, name, this.season.snow);
      const pattern = ctx.createPattern(c, "repeat");
      pattern.setTransform(new DOMMatrix().scale(0.5));
      this.tiles.set(name, pattern);
    }
    return this.tiles.get(name);
  }

  static #paintTile(g, name, snow) {
    const { hash } = TownRenderer;
    const base = (c) => {
      g.fillStyle = c;
      g.fillRect(0, 0, 64, 64);
    };
    // (everything twice when it sticks out, so that the picture joins up with itself)
    const dots = (n, seed, size, colors, row = 0) => {
      for (let i = 0; i < n; i++) {
        const y = row ? Math.floor(hash(i, seed) * (64 / row)) * row + row / 2 + (hash(i, seed + 3) - 0.5) * 2 : hash(i, seed) * 64;
        const x = hash(i, seed + 1) * 64;
        const r = size * (0.7 + hash(i, seed + 2) * 0.6);
        for (const [a, b] of [[0, 0], [64, 0], [-64, 0], [0, 64], [0, -64]]) {
          if (x + a < -r || x + a > 64 + r || y + b < -r || y + b > 64 + r) continue;
          g.fillStyle = colors[i % colors.length];
          g.beginPath();
          g.arc(x + a, y + b, r, 0, 7);
          g.fill();
        }
      }
    };
    const lines = (step, width, color, off = 0) => {
      g.fillStyle = color;
      for (let y = off; y < 64; y += step) g.fillRect(0, y, 64, width);
    };
    // plants in straight rows: [space between them, radius, colours from under to top]
    const plants = (row, step, rings) => {
      for (let y = row / 2; y < 64; y += row) {
        for (let x = step / 2; x < 64; x += step) {
          const [dx, dy] = [(hash(x, y) - 0.5) * 1.6, (hash(y, x) - 0.5) * 1.6];
          for (const [r, c, up = 0] of rings) {
            g.fillStyle = c;
            g.beginPath();
            g.arc(x + dx - up, y + dy - up, r, 0, 7);
            g.fill();
          }
        }
      }
    };
    const earth = () => {
      base(snow ? "#d9d4cc" : "#86623f");
      dots(150, 5, 1, snow ? ["#e9e6e0", "#c9c2b6"] : ["#795738", "#94704b", "#6d4d30"]);
    };
    if (name == "earth" || name == "ploughed") {
      base(snow ? "#cfc8bd" : "#6f4f32");
      lines(8, 3, snow ? "#e9e6e0" : "#5b3f27");
      lines(8, 1.5, snow ? "#f6f4f0" : "#8d6945", 4);
      dots(120, 2, 0.9, ["rgba(50, 32, 18, 0.35)", "rgba(170, 130, 90, 0.35)"]);
    } else if (name == "sown") {
      base("#8a6745");
      lines(8, 1.4, "#775637", 3);
      dots(130, 4, 0.7, ["rgba(60, 40, 22, 0.35)", "rgba(190, 154, 112, 0.4)"]);
    } else if (name == "stubble") {
      base("#d9bf7c");
      lines(8, 2.4, "#c5a760", 3);
      dots(260, 6, 0.8, ["#efdca4", "#b7974f", "#e6cf90"], 8);
    } else if (name == "wheat") {
      base("#cf9f36");
      lines(8, 1.6, "#b98728");
      dots(420, 1, 1.15, ["#e9c25a", "#f4d679", "#c8962f", "#dcae43"], 4);
    } else if (name == "wheatYoung") {
      earth();
      lines(4, 2.5, "#6f9c3f", 1);
      dots(300, 8, 0.9, ["#84b34d", "#5d8a35"], 4);
    } else if (name == "maize") {
      base("#466b2a");
      plants(9.14, 5.33, [[4.2, "#3c6424"], [3, "#5f8f35", 0.4], [1.5, "#86b34b", 0.8], [0.8, "#e0c765", 1]]);
    } else if (name == "maizeYoung") {
      earth();
      plants(9.14, 5.33, [[2.1, "#5c8c36"], [1, "#82b04c", 0.3]]);
    } else if (name == "rape") {
      base("#c9b21f");
      dots(480, 1, 1.3, ["#f5dc33", "#ffe94d", "#d8c024", "#8fa83a"], 5.33);
    } else if (name == "rapeYoung") {
      earth();
      lines(5.33, 3.4, "#5f9140", 1);
      dots(240, 8, 1.1, ["#79ab4f", "#4f7f35"], 5.33);
    } else if (name == "sunflower") {
      base("#55772d");
      plants(10.67, 10.67, [[5, "#4a6c28"], [4.1, "#f0b81c", 0.7], [3.2, "#ffd23d", 0.7], [1.8, "#5b3b1c", 0.7]]);
    } else if (name == "sunflowerYoung") {
      earth();
      plants(10.67, 10.67, [[3.4, "#5a8a34"], [1.8, "#7fae4a", 0.4]]);
    } else if (name == "cabbage") {
      earth();
      plants(10.67, 9.14, [[4.4, "#5d8f57"], [3.4, "#83b877", 0.3], [2, "#b2d99a", 0.5], [0.9, "#d8f0c0", 0.6]]);
    } else if (name == "cabbageYoung" || name == "potatoYoung") {
      earth();
      plants(10.67, 9.14, [[2, "#6b9f55"], [1, "#94c478", 0.3]]);
    } else if (name == "potato") {
      earth();
      lines(10.67, 4, "#76552f", 8.5);
      plants(10.67, 8, [[4.3, "#42692f"], [3.2, "#5a8640", 0.4], [1.1, "#f3effa", 0.8]]);
    } else if (name == "sprouts" || name == "sproutsYoung") {
      base(snow ? "#eceae6" : "#86623f");
      plants(10.67, 8, [[3.8, "#4d7553"], [2.7, "#6b9668", 0.4], [1.4, snow ? "#f7fafa" : "#9cc48c", 0.7]]);
    }
  }

  /* ---- the ground, in the picture of the ground ---- */

  drawGround(ctx, near) {
    const { snow } = this.season;
    const { hash } = TownRenderer;
    const [rr, dot] = [FarmRenderer.#rr, FarmRenderer.#dot];
    const grass = this.season.grass.base;
    for (const p of this.plots) {
      if (!near(p.middle, p.reach + 40)) continue;
      const { w, d, kind } = p;
      FarmRenderer.#frame(ctx, p, () => {
        // a gate to the road, and the track to it
        const track = (x, y, long, wide = 30) => {
          rr(ctx, x - wide / 2, y, wide, long, 3, snow ? "#d5cdc0" : "#a5906c");
          rr(ctx, x - wide * 0.3, y, 5, long, 2, "rgba(80, 62, 40, 0.28)");
          rr(ctx, x + wide * 0.3 - 5, y, 5, long, 2, "rgba(80, 62, 40, 0.28)");
        };
        if (p.away < 110 && kind != "yard") track(kind == "field" ? -w / 2 + 40 : 0, -18, kind == "field" ? 40 : 30, 34);
        if (kind == "field") {
          rr(ctx, -w / 2, 0, w, d, 10, snow ? "#e2ded6" : "rgba(146, 158, 84, 0.75)");
          ctx.strokeStyle = "rgba(96, 78, 46, 0.22)"; // where the machines turn
          ctx.lineWidth = 9;
          ctx.strokeRect(-w / 2 + 16, 16, w - 32, d - 32);
          return;
        }
        if (kind == "yard") {
          rr(ctx, -w / 2 - 4, -2, w + 8, d + 8, 8, "rgba(80, 66, 44, 0.4)");
          rr(ctx, -w / 2, 0, w, d, 6, snow ? "#cfc8bc" : "#b3a284");
          for (let i = 0; i < 900; i++) {
            ctx.fillStyle = i % 2 ? "rgba(88, 72, 48, 0.2)" : "rgba(240, 228, 204, 0.3)";
            ctx.fillRect(-w / 2 + hash(i, 1) * (w - 4), hash(i, 2) * (d - 4), 2.5, 2.5);
          }
          rr(ctx, -w / 2 + 6, -14, w - 12, 58, 4, "#a8a49b"); // concrete, where the lorry stops
          rr(ctx, -110, 176, 400, 84, 4, "#aca79d");
          ctx.strokeStyle = "rgba(70, 66, 58, 0.25)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let x = -w / 2 + 60; x < w / 2; x += 60) ctx.moveTo(x, -14), ctx.lineTo(x, 44);
          for (let x = -50; x < 290; x += 60) ctx.moveTo(x, 176), ctx.lineTo(x, 260);
          ctx.stroke();
          // the garden of the farmhouse
          rr(ctx, -w / 2 + 8, 50, 152, 128, 6, grass);
          for (let i = 0; i < 26; i++) dot(ctx, -w / 2 + 14 + hash(i, 7) * 140, 166 + hash(i, 8) * 8, 2.6, ["#d8574b", "#f2c230", "#f5f5f5", "#b25fc0"][i % 4]);
          // manure, with straw in it
          for (const [r, c] of [[30, "#4c3722"], [24, "#5d452b"], [15, "#73563a"]]) dot(ctx, 300, 392, r * 0.8, c);
          for (let i = 0; i < 30; i++) rr(ctx, 282 + hash(i, 3) * 34, 376 + hash(i, 4) * 30, 5, 1.2, 0, "#c9ab62");
          // round bales, in plastic and without
          for (let i = 0; i < 9; i++) this.#bale(ctx, -180 + (i % 3) * 20, 300 + Math.floor(i / 3) * 24, i > 4);
          return;
        }
        if (kind == "glass") {
          rr(ctx, -w / 2, 0, w, d, 6, snow ? "#d8d4cb" : "#c3b89d");
          for (let i = 0; i < 500; i++) {
            ctx.fillStyle = i % 2 ? "rgba(100, 86, 60, 0.18)" : "rgba(250, 244, 226, 0.3)";
            ctx.fillRect(-w / 2 + hash(i, 1) * (w - 4), hash(i, 2) * (d - 4), 2.5, 2.5);
          }
          return this.#fence(ctx, p, "#8f9aa0", 46);
        }
        if (kind == "solar") {
          rr(ctx, -w / 2, 0, w, d, 4, grass);
          rr(ctx, -w / 2 + 8, 8, w - 16, d - 16, 3, snow ? "rgba(255, 255, 255, 0.3)" : "rgba(190, 200, 120, 0.3)");
          for (let y = 30; y < d - 50; y += 54) rr(ctx, -w / 2 + 22, y + 8, w - 60, 30, 3, "rgba(40, 60, 30, 0.2)");
          return this.#fence(ctx, p, "#8f9aa0", 46);
        }
        if (kind == "orchard") {
          rr(ctx, -w / 2, 0, w, d, 8, grass);
          for (let y = 46; y < d - 30; y += 62) rr(ctx, -w / 2 + 20, y - 8, w - 40, 16, 8, "rgba(120, 92, 56, 0.3)");
          for (let i = 0; i < 4; i++) { // bees
            rr(ctx, w / 2 - 24, 40 + i * 22, 13, 13, 1.5, "rgba(0, 0, 0, 0.2)");
            rr(ctx, w / 2 - 26, 38 + i * 22, 13, 13, 1.5, ["#f2c230", "#f5f5f5", "#8fbcd6", "#e58a4a"][i]);
          }
          return this.#fence(ctx, p);
        }
        // the pens
        const mud = kind == "pigs";
        rr(ctx, -w / 2, 0, w, d, 6, mud ? (snow ? "#b7a68e" : "#8a6a47") : grass);
        const paint = mud ? ["rgba(60, 42, 24, 0.3)", "rgba(170, 138, 98, 0.3)"] : snow ? ["rgba(170, 184, 194, 0.12)", "rgba(255, 255, 255, 0.3)"] : ["rgba(52, 96, 40, 0.08)", "rgba(206, 226, 140, 0.1)"];
        for (let i = 0; i < w * 1.1; i++) {
          ctx.fillStyle = paint[i % 2];
          const size = 5 + hash(i, 5) * 22;
          ctx.beginPath();
          ctx.ellipse(-w / 2 + 14 + hash(i, 1) * (w - 28), 12 + hash(i, 2) * (d - 24), size, size * 0.5, hash(i, 3) * 3, 0, 7);
          ctx.fill();
        }
        if (mud) {
          for (const [x, y, r] of [[-w * 0.2, d * 0.35, 40], [w * 0.26, d * 0.3, 30]]) { // a good place to roll
            ctx.fillStyle = "#4f3a24";
            ctx.beginPath();
            ctx.ellipse(x, y, r, r * 0.62, 0.3, 0, 7);
            ctx.fill();
            ctx.fillStyle = "rgba(160, 180, 200, 0.25)";
            ctx.beginPath();
            ctx.ellipse(x - 5, y - 4, r * 0.6, r * 0.3, 0.3, 0, 7);
            ctx.fill();
          }
        } else if (kind != "ducks") rr(ctx, -20, 0, 40, 34, 10, "rgba(124, 98, 62, 0.4)"); // trodden by the gate
        if (kind == "ducks") {
          for (const [r, c] of [[74, "#b59d6c"], [66, snow ? "#a9cbd8" : "#5aa3bd"], [50, snow ? "#8fbccd" : "#4790ad"]]) {
            ctx.fillStyle = c;
            ctx.beginPath();
            for (let a = 0; a < 26; a++) {
              const g = (a / 26) * 6.283;
              const far = r * (1 + 0.09 * Math.sin(g * 3 + 1) + 0.05 * Math.sin(g * 5));
              ctx.lineTo(Math.cos(g) * far, d * 0.45 + Math.sin(g) * far * 0.82);
            }
            ctx.fill();
          }
        }
        // a rack with hay, and a trough with water
        const [fx, fy] = [w * 0.22, d * 0.72];
        rr(ctx, fx - 27, fy - 6, 58, 17, 2, "rgba(0, 0, 0, 0.2)");
        rr(ctx, fx - 30, fy - 8, 58, 16, 2, "#6f5233");
        rr(ctx, fx - 28, fy - 6, 54, 12, 2, "#d9bf6a");
        for (let i = 0; i < 46; i++) rr(ctx, fx - 27 + hash(i, 21) * 48, fy - 6 + hash(i, 22) * 11, 5, 1, 0, i % 2 ? "#efdc9a" : "#b99a48");
        rr(ctx, w / 2 - 50, 30, 34, 14, 3, "#7d858c");
        rr(ctx, w / 2 - 48, 32, 30, 10, 2, "#6fb3cf");
        this.#fence(ctx, p);
      });
    }
    for (const t of this.turbines) {
      if (!near(t, 90)) continue;
      dot(ctx, t.x, t.y, 30, snow ? "#cfcac0" : "#b5a685");
      dot(ctx, t.x, t.y, 17, "#b9bcbe");
      dot(ctx, t.x, t.y, 13, "#d2d5d7");
    }
  }

  // posts and rails round a plot, with a gate in the middle at the road
  #fence(ctx, { w, d }, color = "#8a6b47", step = 34) {
    const gate = 26;
    const line = () => {
      ctx.beginPath();
      ctx.moveTo(-gate, 2);
      ctx.lineTo(-w / 2 + 2, 2);
      ctx.lineTo(-w / 2 + 2, d - 2);
      ctx.lineTo(w / 2 - 2, d - 2);
      ctx.lineTo(w / 2 - 2, 2);
      ctx.lineTo(gate, 2);
      ctx.stroke();
    };
    ctx.save();
    ctx.translate(3, 4);
    ctx.strokeStyle = "rgba(20, 30, 20, 0.22)";
    ctx.lineWidth = 4;
    line();
    ctx.restore();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.4;
    line();
    ctx.strokeStyle = "rgba(255, 244, 220, 0.4)";
    ctx.lineWidth = 1;
    line();
    const post = (x, y) => FarmRenderer.#rr(ctx, x - 3, y - 3, 6, 6, 1, color);
    for (let x = -w / 2 + 2; x <= w / 2; x += step) {
      if (Math.abs(x) > gate) post(x, 2);
      post(x, d - 2);
    }
    for (let y = 2; y < d; y += step) post(-w / 2 + 2, y), post(w / 2 - 2, y);
    // the gate stands open
    ctx.strokeStyle = "#b7bcc0";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-gate, 2);
    ctx.lineTo(-gate + 9, 40);
    ctx.stroke();
  }

  #bale(ctx, x, y, wrapped = false) {
    const [rr, dot] = [FarmRenderer.#rr, FarmRenderer.#dot];
    rr(ctx, x - 6, y - 6, 18, 17, 3, "rgba(30, 24, 10, 0.25)");
    rr(ctx, x - 9, y - 9, 18, 17, 3, wrapped ? "#eef2ee" : "#cfa94e");
    rr(ctx, x - 9, y - 5, 18, 7, 2, wrapped ? "#ffffff" : "#e6c672");
    if (!wrapped) for (const q of [-5, 0, 5]) rr(ctx, x + q, y - 9, 1, 17, 0, "rgba(130, 96, 30, 0.45)");
    else dot(ctx, x + 5, y - 5, 1.6, "#cfd8cf");
  }

  /* ---- per frame: what lies flat or is low ---- */

  drawFlat(ctx, near, fine) {
    for (const p of this.plots) {
      if (!near(p.middle, p.reach + 60)) continue;
      FarmRenderer.#frame(ctx, p, () => {
        if (p.kind == "field") this.#field(ctx, p, fine);
        if (p.kind == "glass") this.#beds(ctx, p);
        if (p.kind == "yard") {
          ctx.save();
          ctx.translate(-30, 216);
          FarmRenderer.#tractor(ctx, "#c0392b");
          ctx.restore();
        }
        if (p.animals) for (const a of p.animals) this.#animal(ctx, a, fine);
      });
      const { stop } = p;
      if (stop && stop.truck) {
        const pic = Vehicles.picture("milk", "#ffffff", { brake: true, blink: Car.blink() ? "right" : null });
        ctx.save();
        ctx.translate(stop.lay.x, stop.lay.y);
        ctx.rotate(-stop.angle);
        FarmRenderer.#rr(ctx, -pic.wid / 2 + 4, -pic.len / 2 + 5, pic.wid, pic.len, 5, "rgba(16, 22, 48, 0.25)");
        ctx.drawImage(pic.canvas, -pic.w / 2, -pic.h / 2, pic.w, pic.h);
        ctx.restore();
      }
    }
  }

  #field(ctx, f, fine) {
    const { cw, cd, job, crop, rows } = f;
    const { ROW, EDGE } = Field;
    const { straw, machine, water } = Field.CROPS[crop];
    ctx.translate(0, EDGE);
    const x0 = -cw / 2;
    const fill = (tile, x, y, w, h, alpha = 1) => {
      if (w <= 0 || h <= 0) return;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = this.#tile(ctx, tile);
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    };
    const after = straw || machine == "combine" ? "stubble" : "ploughed";
    // what lies there, and what it turns into behind the machine
    const [old, fresh] = { grow: [null], harvest: [crop, after], wait: [f.step == 2 ? after : "ploughed"], plough: [after, "ploughed"], sow: ["ploughed", "sown"] }[job];
    if (job == "grow") {
      const k = Math.min(1, f.t / 170);
      if (k < 0.3) fill("sown", x0, 0, cw, cd);
      fill(crop + "Young", x0, 0, cw, cd, Math.min(1, k / 0.3));
      if (k > 0.45) fill(crop, x0, 0, cw, cd, Math.min(1, (k - 0.45) / 0.5));
    } else fill(old, x0, 0, cw, cd);
    const at = f.busy ? f.pose(f.s) : null;
    if (at) {
      fill(fresh, x0, 0, cw, at.r * ROW);
      // the row it is in, up to just in front of it
      const part = Math.min(cw, at.part * cw + 18);
      fill(fresh, at.dir > 0 ? x0 : x0 + cw - part, at.r * ROW, part, ROW);
      if (job == "harvest") {
        // the crop stands higher than what is cut
        ctx.strokeStyle = "rgba(40, 30, 8, 0.3)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        const edge = at.dir > 0 ? x0 + part : x0 + cw - part;
        ctx.moveTo(at.dir > 0 ? x0 : x0 + cw, (at.r + 1) * ROW);
        ctx.lineTo(edge, (at.r + 1) * ROW);
        ctx.lineTo(edge, at.r * ROW);
        ctx.lineTo(at.dir > 0 ? x0 + cw : x0, at.r * ROW);
        ctx.stroke();
      }
    }
    if (straw && (job == "harvest" || f.step == 2 || job == "plough")) {
      for (const s of f.bales) {
        if (job == "harvest" ? s > f.s - 70 : job == "plough" && s < f.s + 60) continue;
        const b = f.pose(s);
        this.#bale(ctx, b.x, b.y);
      }
    }
    if (water && job == "grow" && this.daylight.dark < 0.5 && !this.season.snow) this.#sprinkler(ctx, f);
    if (!at) return;
    const put = (pose, paint) => {
      ctx.save();
      ctx.translate(pose.x, pose.y);
      ctx.rotate(pose.a);
      paint();
      ctx.restore();
    };
    if (job == "harvest") {
      // a tractor with a trailer comes along, on the part that is done
      if (at.r > 0 && at.part > 0.04 && at.part < 1) {
        const side = { x: at.x - at.dir * 6, y: at.y - 42, a: at.a };
        put(side, () => {
          ctx.translate(-34, 0);
          FarmRenderer.#trailer(ctx, f.load, machine == "combine" ? "#e0b347" : "#8fb86f");
          ctx.translate(52, 0);
          FarmRenderer.#tractor(ctx, "#2b5fb3");
        });
      }
      if (fine && straw !== undefined) this.#dust(ctx, at, "rgba(230, 204, 140, 0.35)");
      put(at, () => {
        ctx.scale(1, at.dir); // its pipe on the side of the trailer
        if (machine == "combine") FarmRenderer.#combine(ctx, performance.now() / 90);
        else FarmRenderer.#harvester(ctx);
      });
    } else {
      if (fine) this.#dust(ctx, at, "rgba(150, 120, 86, 0.3)");
      put(at, () => {
        ctx.translate(14, 0);
        if (job == "plough") FarmRenderer.#plough(ctx);
        else FarmRenderer.#drill(ctx);
        FarmRenderer.#tractor(ctx, job == "plough" ? "#2f7d32" : "#c0392b");
      });
      // gulls come to see what the plough turns up
      if (job == "plough" && fine) {
        for (let i = 0; i < 7; i++) {
          const t = performance.now() / 1000 + i * 2.3;
          const [x, y] = [at.x - Math.cos(at.a) * 55 + Math.sin(t * 0.9 + i) * 46, at.y + Math.cos(t * 0.7 + i * 2) * 30];
          const flap = Math.sin(t * 9) * 2.4;
          ctx.strokeStyle = "#fdfdfd";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x - 6, y - flap);
          ctx.quadraticCurveTo(x - 2, y - 2, x, y);
          ctx.quadraticCurveTo(x + 2, y - 2, x + 6, y - flap);
          ctx.stroke();
        }
      }
    }
  }

  #dust(ctx, at, color) {
    const t = performance.now() / 1000;
    for (let i = 0; i < 6; i++) {
      const k = (t * 0.7 + i / 6) % 1;
      ctx.globalAlpha = 1 - k;
      FarmRenderer.#dot(ctx, at.x - Math.cos(at.a) * (30 + k * 46) + Math.sin(i * 7) * 12, at.y - Math.sin(at.a) * (30 + k * 46) + Math.cos(i * 5) * 12, 7 + k * 15, color);
    }
    ctx.globalAlpha = 1;
  }

  // big sprinklers: a jet that goes round, and drops where it lands
  #sprinkler(ctx, f) {
    const t = performance.now() / 1000;
    for (const x of [-0.27, 0.27]) {
      const [cx, cy] = [x * f.cw, f.cd / 2];
      const a = t * 0.5 + x * 9;
      const far = Math.min(f.cd * 0.46, 130);
      for (let i = 0; i < 9; i++) {
        const b = a - i * 0.06;
        ctx.strokeStyle = `rgba(226, 244, 255, ${0.42 - i * 0.045})`;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([9, 5]);
        ctx.lineDashOffset = -t * 160 - i * 5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(b) * far, cy + Math.sin(b) * far);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      FarmRenderer.#dot(ctx, cx + Math.cos(a - 0.2) * far, cy + Math.sin(a - 0.2) * far, 20, "rgba(220, 240, 255, 0.22)");
      FarmRenderer.#dot(ctx, cx, cy, 5, "#5b6168");
      FarmRenderer.#dot(ctx, cx, cy, 2.6, "#c9d0d6");
    }
  }

  // what grows in the greenhouses: the glass goes over it later
  #beds(ctx, p) {
    const rr = FarmRenderer.#rr;
    const { hash } = TownRenderer;
    for (const g of p.parts) {
      if (g.type != "glass") continue;
      rr(ctx, g.x, g.y, g.w, g.d, 2, "#8d7a5c");
      for (let r = 0; r < 5; r++) {
        const y = g.y + 10 + r * 16;
        rr(ctx, g.x + 8, y, g.w - 16, 10, 4, "#3f7a35");
        for (let x = 4; x < g.w - 22; x += 9) {
          const c = [["#d8382c", "#e8584a", "#4f9a42"], ["#e45fa0", "#f2c230", "#ffffff"], ["#5fa84c", "#7cc064", "#f29a2e"]][g.crop][Math.floor(hash(x, r) * 3)];
          FarmRenderer.#dot(ctx, g.x + 12 + x, y + 5 + (hash(r, x) - 0.5) * 4, 2.7, c);
        }
      }
    }
  }

  /* ---- the machines; the front is +x ---- */

  static #wheel(ctx, x, y, len, wid) {
    FarmRenderer.#rr(ctx, x - len / 2, y - wid / 2, len, wid, 2, "#1b1d21");
    ctx.fillStyle = "#34383f";
    for (let k = x - len / 2 + 1.5; k < x + len / 2 - 1; k += 3.2) ctx.fillRect(k, y - wid / 2 + 0.6, 1.3, wid - 1.2);
  }

  static #tractor(ctx, color) {
    const rr = FarmRenderer.#rr;
    rr(ctx, -15, -11, 42, 27, 5, "rgba(16, 22, 30, 0.22)");
    for (const s of [-1, 1]) FarmRenderer.#wheel(ctx, -7, s * 10.5, 19, 7), FarmRenderer.#wheel(ctx, 17, s * 8.5, 11, 4.6);
    rr(ctx, -15, -6, 12, 12, 2, "#2c3036");
    rr(ctx, 3, -5.2, 23, 10.4, 3, color); // the bonnet
    rr(ctx, 5, -2, 19, 4, 2, "rgba(255, 255, 255, 0.25)");
    rr(ctx, 24.5, -4, 2, 8, 1, "#e9e6d8");
    rr(ctx, 11, 3.6, 3, 3, 1.5, "#2c3036"); // the exhaust
    for (const s of [-1, 1]) rr(ctx, -15, s > 0 ? 7 : -12, 15, 5, 2, color);
    rr(ctx, -11, -8, 15, 16, 2.5, "#1d2a38");
    rr(ctx, -9.5, -6.5, 11, 13, 2, color);
    rr(ctx, -8, -5, 6, 10, 1.5, "rgba(255, 255, 255, 0.22)");
  }

  static #trailer(ctx, load, color) {
    const rr = FarmRenderer.#rr;
    rr(ctx, -23, -10, 50, 26, 3, "rgba(16, 22, 30, 0.22)");
    for (const x of [-12, 0]) for (const s of [-1, 1]) FarmRenderer.#wheel(ctx, x, s * 11.5, 10, 4);
    rr(ctx, 20, -1.2, 16, 2.4, 1, "#2c3036");
    rr(ctx, -25, -12, 47, 24, 2, "#b23a2c");
    rr(ctx, -23, -10, 43, 20, 1, "#6d3026");
    if (load > 0.04) rr(ctx, -22, -9.4, 41 * Math.min(1, 0.35 + load), 18.8, 5, color);
    if (load > 0.4) rr(ctx, -16, -5, 26 * load, 10, 5, "rgba(255, 255, 255, 0.2)");
  }

  static #combine(ctx, turn) {
    const rr = FarmRenderer.#rr;
    rr(ctx, -30, -14, 64, 34, 5, "rgba(16, 22, 30, 0.25)");
    // the reel in front
    rr(ctx, 23, -23, 14, 46, 2, "#a8281e");
    rr(ctx, 33, -23, 4, 46, 1, "#d8dde0");
    ctx.fillStyle = "#f0c23a";
    for (let k = 0; k < 4; k++) ctx.fillRect(24 + ((k * 3.4 + turn) % 13.5), -22, 1.5, 44);
    rr(ctx, 12, -6, 12, 12, 1, "#7c1f18");
    for (const s of [-1, 1]) FarmRenderer.#wheel(ctx, 8, s * 14, 20, 7), FarmRenderer.#wheel(ctx, -23, s * 11, 11, 4.6);
    rr(ctx, -31, -12, 44, 24, 3, "#c8321f");
    rr(ctx, -29, -10, 26, 20, 2, "#e04a34");
    rr(ctx, -20, -8, 18, 16, 2, "#8d2418"); // the tank, with grain
    rr(ctx, -19, -7, 16, 14, 2, "#e0b347");
    for (let y = -8; y < 9; y += 3) rr(ctx, -30, y, 7, 1.2, 0, "#7c1f18");
    rr(ctx, 4, -8, 13, 16, 2.5, "#1d2a38");
    rr(ctx, 5.5, -6.5, 8, 13, 2, "#f2f2ee");
    rr(ctx, -13, -27, 4, 17, 2, "#f0c23a"); // the pipe to the trailer
  }

  static #harvester(ctx) {
    ctx.translate(-30, 0);
    const rr = FarmRenderer.#rr;
    rr(ctx, -20, -20, 34, 42, 3, "rgba(16, 22, 30, 0.22)");
    for (const s of [-1, 1]) FarmRenderer.#wheel(ctx, -4, s * 20, 13, 5);
    rr(ctx, -20, -19, 32, 38, 2, "#e0a21b");
    rr(ctx, -16, -16, 10, 32, 1, "#3a3f46");
    ctx.fillStyle = "#8fb86f";
    for (let y = -14; y < 15; y += 5) ctx.fillRect(-14, y, 6, 3);
    rr(ctx, 0, -15, 9, 30, 1, "#f2c84c");
    rr(ctx, 12, -1.2, 12, 2.4, 1, "#2c3036");
    ctx.translate(40, 0);
    FarmRenderer.#tractor(ctx, "#2f7d32");
  }

  static #plough(ctx) {
    const rr = FarmRenderer.#rr;
    ctx.strokeStyle = "#b23a2c";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-15, 0);
    ctx.lineTo(-24, -18);
    ctx.lineTo(-46, 18);
    ctx.stroke();
    for (let k = 0; k < 5; k++) rr(ctx, -30 - k * 5, -17 + k * 8, 10, 4.5, 2, "#c9ced2");
  }

  static #drill(ctx) {
    const rr = FarmRenderer.#rr;
    rr(ctx, -27, -1.2, 12, 2.4, 1, "#2c3036");
    rr(ctx, -38, -22, 12, 44, 2, "#2b5fb3");
    rr(ctx, -36, -20, 7, 40, 1, "#c9a55a");
    ctx.fillStyle = "#3a3f46";
    for (let y = -21; y < 22; y += 4) ctx.fillRect(-44, y, 7, 1.4);
  }

  /* ---- the animals, from above; the head is +x ---- */

  #animal(ctx, a, fine) {
    const [rr, dot] = [FarmRenderer.#rr, FarmRenderer.#dot];
    const { kind, len, wid, look } = a;
    const oval = (x, y, rx, ry, c, turn = 0) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, turn, 0, 7);
      ctx.fill();
    };
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.a);
    const L = len / 2;
    const W = wid / 2;
    const lies = a.state == "lie";
    oval(1.5, 2, L, W * 1.05, "rgba(16, 26, 16, 0.25)");
    const steps = a.state == "walk" ? Math.sin(a.walk * 3) : 0;
    const nod = a.state == "eat" ? Math.sin(performance.now() / 330 + look * 20) * len * 0.025 : 0;
    const legs = (c, at = 0.55) => {
      if (lies || !fine) return;
      for (const [x, y, k] of [[at, -1, 1], [at, 1, -1], [-at, -1, -1], [-at, 1, 1]]) oval(x * L + steps * k * L * 0.2, y * W * 0.82, len * 0.07, len * 0.05, c);
    };
    if (["cow", "calf"].includes(kind)) {
      const [coat, spots, brown] = look < 0.55 ? ["#f4f2ec", "#26231f"] : look < 0.8 ? ["#8f5a34", "#f1e8da"] : ["#efe6d6", "#a5673a"];
      legs("#3a332c");
      ctx.strokeStyle = coat; // the tail
      ctx.lineWidth = len * 0.045;
      ctx.beginPath();
      ctx.moveTo(-L * 0.9, 0);
      ctx.quadraticCurveTo(-L * 1.2, steps * 2, -L * 1.25, W * 0.5 * Math.sin(performance.now() / 500 + look * 9));
      ctx.stroke();
      oval(-L * 0.08, 0, L * 0.86, W, coat);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(-L * 0.08, 0, L * 0.86, W, 0, 0, 7);
      ctx.clip();
      for (let i = 0; i < 4; i++) oval((TownRenderer.hash(look * 90, i) - 0.5) * len * 0.8, (TownRenderer.hash(i, look * 70) - 0.5) * wid, len * 0.13, wid * 0.24, spots, i);
      ctx.restore();
      oval(-L * 0.1, -W * 0.1, L * 0.62, W * 0.2, "rgba(255, 255, 255, 0.16)");
      const hx = L * (lies ? 0.8 : 0.95) + nod;
      for (const s of [-1, 1]) oval(hx - L * 0.1, s * W * 0.62, len * 0.07, len * 0.035, spots, s * 0.5);
      oval(hx, 0, len * 0.145, wid * 0.24, coat);
      oval(hx + len * 0.09, 0, len * 0.05, wid * 0.17, "#e0a99a");
      if (kind == "cow") for (const s of [-1, 1]) oval(hx - len * 0.02, s * wid * 0.24, len * 0.035, len * 0.014, "#f7efd9", s * 1.1);
    } else if (["sheep", "lamb", "alpaca"].includes(kind)) {
      const wool = kind == "alpaca" ? ["#c99a63", "#f0e6d4", "#8a5f3b"][Math.floor(look * 3)] : look < 0.1 ? "#4b4540" : "#f3efe4";
      const face = kind == "alpaca" ? wool : look < 0.1 || look > 0.6 ? "#2e2a27" : "#e6d8c2";
      legs("#2e2a27");
      for (let i = 0; i < 7; i++) dot(ctx, Math.cos(i * 0.9) * L * 0.5 - L * 0.1, Math.sin(i * 0.9) * W * 0.55, W * 0.58, wool);
      oval(-L * 0.1, 0, L * 0.62, W * 0.7, wool);
      for (let i = 0; i < 5; i++) dot(ctx, -L * 0.45 + i * L * 0.2, (i % 2 ? 1 : -1) * W * 0.25, W * 0.3, "rgba(255, 255, 255, 0.28)");
      const hx = L * (kind == "alpaca" ? 1.05 : 0.8) + nod;
      if (kind == "alpaca") oval(L * 0.65, 0, L * 0.4, W * 0.3, wool);
      for (const s of [-1, 1]) oval(hx - len * 0.04, s * W * 0.42, len * 0.07, len * 0.035, face, s * 0.7);
      oval(hx, 0, len * 0.125, W * 0.36, face);
      if (kind == "alpaca") dot(ctx, hx - 1, 0, W * 0.3, "rgba(255, 255, 255, 0.35)");
    } else if (["pig", "piglet"].includes(kind)) {
      const skin = look < 0.8 ? "#eda9a4" : "#6b5149";
      legs("#c98680");
      oval(-L * 0.08, 0, L * 0.86, W, skin);
      if (look < 0.8 && look > 0.6) oval(-L * 0.1, 0, L * 0.3, W, "#4f3f3a");
      oval(-L * 0.1, -W * 0.15, L * 0.6, W * 0.3, "rgba(255, 255, 255, 0.2)");
      ctx.strokeStyle = skin; // a curl
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(-L * 1.02, 0, 1.6, 0, 5);
      ctx.stroke();
      const hx = L * 0.82 + nod;
      oval(hx, 0, len * 0.16, W * 0.55, skin);
      for (const s of [-1, 1]) oval(hx - len * 0.03, s * W * 0.46, len * 0.07, len * 0.05, "#d98d88", s * 0.6);
      oval(hx + len * 0.14, 0, len * 0.035, W * 0.26, "#d17f7b");
    } else if (["chicken", "rooster", "duck"].includes(kind)) {
      const coat = kind == "duck" ? (look < 0.5 ? "#f7f5ee" : "#8a7458") : kind == "rooster" ? "#a3421f" : ["#f5efe2", "#b5642d", "#3a332e", "#d9a05c"][Math.floor(look * 4)];
      const peck = a.state == "eat" ? Math.max(0, Math.sin(performance.now() / 190 + look * 30)) * 1.4 : 0;
      FarmRenderer.#fill(ctx, [{ x: -L * 0.5, y: -W * 0.5 }, { x: -L * 1.15, y: -W * 0.6 }, { x: -L * 1.15, y: W * 0.6 }, { x: -L * 0.5, y: W * 0.5 }], kind == "rooster" ? "#1f5a4a" : coat);
      oval(-L * 0.1, 0, L * 0.72, W * 0.85, coat);
      for (const s of [-1, 1]) oval(-L * 0.15, s * W * 0.5, L * 0.5, W * 0.32, "rgba(0, 0, 0, 0.13)");
      const hx = L * 0.72 + peck;
      dot(ctx, hx, 0, W * 0.48, kind == "duck" && look >= 0.5 ? "#1f6b4a" : coat);
      if (kind == "duck") rr(ctx, hx + W * 0.3, -1, 2.6, 2, 0.8, "#eda52e");
      else {
        rr(ctx, hx - 1.4, -0.6, 2.6, 1.2, 0.6, "#d8281e");
        rr(ctx, hx + W * 0.4, -0.5, 1.5, 1, 0.3, "#eda52e");
      }
    } else if (["horse", "goat"].includes(kind)) {
      const horse = kind == "horse";
      const coat = horse ? ["#7a4526", "#3b2a20", "#b98a52", "#e9e4da"][Math.floor(look * 4)] : ["#f2ece0", "#8c6a4a", "#4a423c"][Math.floor(look * 3)];
      const mane = horse ? (look > 0.75 ? "#c9c2b4" : look > 0.5 ? "#efe3c4" : "#1f1712") : "#d9cbb2";
      legs(horse ? "#241a14" : "#5a4a3c", 0.5);
      ctx.strokeStyle = mane;
      ctx.lineWidth = horse ? 3 : 1.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-L * 0.72, 0);
      ctx.quadraticCurveTo(-L * 0.95, 0, -L * (horse ? 1.12 : 0.95), Math.sin(performance.now() / 450 + look * 9) * W * 0.5);
      ctx.stroke();
      oval(-L * 0.2, 0, L * 0.62, W * 0.92, coat);
      const hx = L * 0.9 + nod;
      oval(L * 0.5, 0, L * 0.36, W * 0.42, coat);
      oval(hx, 0, L * 0.24, W * 0.36, coat);
      oval(hx + L * 0.17, 0, L * 0.09, W * 0.26, horse ? "rgba(30, 20, 16, 0.5)" : "#e9dcc8");
      if (horse) rr(ctx, L * 0.25, -1.1, L * 0.6, 2.2, 1, mane);
      oval(-L * 0.2, -W * 0.15, L * 0.42, W * 0.25, "rgba(255, 255, 255, 0.15)");
      for (const s of [-1, 1]) oval(hx - L * 0.16, s * W * 0.34, len * 0.045, len * 0.022, horse ? coat : "#cdbf9f", horse ? s * 0.4 : s * 2.6);
    } else {
      // the dog and the cats
      const coat = kind == "dog" ? "#2b2826" : ["#e08b3a", "#8c8c8c", "#2b2826"][Math.floor(look * 3)];
      legs(coat);
      ctx.strokeStyle = coat;
      ctx.lineWidth = wid * 0.3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-L * 0.7, 0);
      ctx.quadraticCurveTo(-L, 0, -L * 1.25, Math.sin(performance.now() / (kind == "dog" ? 90 : 420)) * W * 0.8);
      ctx.stroke();
      oval(-L * 0.1, 0, L * 0.72, W * 0.8, coat);
      if (kind == "dog") oval(L * 0.3, 0, L * 0.2, W * 0.82, "#f5f1e8");
      oval(L * 0.75, 0, L * 0.28, W * 0.6, coat);
      for (const s of [-1, 1]) oval(L * 0.6, s * W * 0.5, len * 0.06, len * 0.04, coat, s * 0.6);
      if (kind == "dog") oval(L * 1, 0, L * 0.1, W * 0.28, "#f5f1e8");
    }
    ctx.restore();
  }

  /* ---- shadows ---- */

  drawShadows(ctx, near, energy) {
    const { shadow } = this.daylight;
    if (shadow.alpha < 0.02) return;
    ctx.fillStyle = `rgba(16, 22, 48, ${shadow.alpha})`;
    const fall = (p, up) => ({ x: p.x + shadow.x * up, y: p.y + shadow.y * up });
    ctx.beginPath();
    for (const p of this.plots) {
      if (!near(p.middle, p.reach + 130)) continue;
      for (const o of p.parts) {
        if (o.type == "tank" || o.type == "fruit") {
          const top = fall(o.middle, o.high);
          const a = Math.atan2(top.y - o.middle.y, top.x - o.middle.x);
          ctx.moveTo(o.middle.x + Math.cos(a + 1.57) * o.r, o.middle.y + Math.sin(a + 1.57) * o.r);
          ctx.arc(o.middle.x, o.middle.y, o.r, a + 1.57, a + 4.71);
          ctx.arc(top.x, top.y, o.r, a - 1.57, a + 1.57);
          ctx.closePath();
          continue;
        }
        const high = o.type == "gable" ? o.high * 1.2 : o.high;
        const hull = FarmRenderer.#hull([...o.base, ...o.base.map((q) => fall(q, high))]);
        hull.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
      }
    }
    ctx.fill();
    // the blades go round on the grass too
    ctx.strokeStyle = `rgba(16, 22, 48, ${shadow.alpha * 0.8})`;
    ctx.lineCap = "round";
    for (const t of this.turbines) {
      if (!near(t, 600)) continue;
      const top = fall(t, FarmRenderer.HIGH);
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(top.x, top.y);
      for (const tip of this.#tips(t, energy)) {
        const q = fall(tip, tip.up);
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
    }
  }

  static #hull(points) {
    const list = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    const half = (l) => {
      const out = [];
      for (const p of l) {
        while (out.length > 1 && (out.at(-1).x - out.at(-2).x) * (p.y - out.at(-2).y) - (out.at(-1).y - out.at(-2).y) * (p.x - out.at(-2).x) <= 0) out.pop();
        out.push(p);
      }
      out.pop();
      return out;
    };
    return [...half(list), ...half(list.reverse())];
  }

  /* ---- what stands up ---- */

  drawTall(ctx, near, eye, energy) {
    for (const p of this.plots) {
      if (!p.parts.length || !near(p.middle, p.reach + 90)) continue;
      for (const o of p.parts) o.away = (o.middle.x - eye.x) ** 2 + (o.middle.y - eye.y) ** 2;
      for (const o of [...p.parts].sort((a, b) => b.away - a.away)) {
        if (o.type == "gable") this.#gable(ctx, o, eye, p);
        else if (o.type == "tank") this.#tank(ctx, o, eye, energy);
        else if (o.type == "box") this.#box(ctx, o, eye, energy);
        else if (o.type == "glass") this.#glass(ctx, o, eye);
        else if (o.type == "panel") this.#panel(ctx, o, eye);
        else if (o.type == "ark") this.#ark(ctx, o, eye);
        else this.#fruit(ctx, o, eye);
      }
    }
  }

  // the walls that face you: paint(p, q, i) for every one
  #walls(base, middle, eye, paint) {
    base.forEach((p, i) => {
      const q = base[(i + 1) % 4];
      const m = average(p, q);
      if ((m.x - middle.x) * (eye.x - m.x) + (m.y - middle.y) * (eye.y - m.y) > 0) paint(p, q, i);
    });
  }

  #gable(ctx, o, eye) {
    const [fill, rgb] = [FarmRenderer.#fill, FarmRenderer.#rgb];
    const up = (p, k) => this.raised(p, eye, k);
    const { base, high, wall, roof } = o;
    const top = high * (o.low ? 1.35 : 1.55);
    const long = o.w >= o.d; // the ridge runs along the long side
    const ends = long ? [average(base[3], base[0]), average(base[1], base[2])] : [average(base[0], base[1]), average(base[2], base[3])];
    this.#walls(base, o.middle, eye, (p, q, i) => {
      const gable = long ? i % 2 == 1 : i % 2 == 0;
      const k = [1, 0.9, 0.8, 0.94][i];
      const m = average(p, q);
      fill(ctx, gable ? [p, q, up(q, high), up(m, top), up(p, high)] : [p, q, up(q, high), up(p, high)], rgb(wall, k));
      const l = (u) => lerp2D(p, q, u);
      const slab = (u0, u1, z0, z1, c) => fill(ctx, [up(l(u0), z0), up(l(u1), z0), up(l(u1), z1), up(l(u0), z1)], c);
      if (o.boards) {
        ctx.strokeStyle = "rgba(0, 0, 0, 0.14)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        const n = Math.round(distance(p, q) / 10);
        for (let k = 1; k < n; k++) {
          const [a, b] = [l(k / n), up(l(k / n), high)];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
      }
      if (o.door && gable) {
        slab(0.3, 0.7, 0, high * 0.8, "#f3efe4");
        slab(0.33, 0.49, 2, high * 0.74, o.boards ? "#7d2c20" : "#5b6a60");
        slab(0.51, 0.67, 2, high * 0.74, o.boards ? "#7d2c20" : "#5b6a60");
      }
      if (o.windows) for (const u of [0.18, 0.42, 0.66]) slab(u, u + 0.15, high * 0.42, high * 0.78, this.daylight.dark > 0.3 ? "#ffd27a" : "#4d6577");
      if (o.vents && !gable) for (let u = 0.06; u < 0.9; u += 0.12) slab(u, u + 0.08, high * 0.5, high * 0.8, "rgba(60, 74, 84, 0.65)");
    });
    // the two sides of the roof, a bit wider than the walls; the one further away first
    const ridge = ends.map((p) => up(p, top));
    const eaves = base.map((p) => {
      const d = subtract(p, o.middle);
      return up(add(p, scale(normalize(d), 5)), high - 3);
    });
    const halves = long ? [[eaves[0], eaves[1], ridge[1], ridge[0]], [eaves[3], eaves[2], ridge[1], ridge[0]]] : [[eaves[1], eaves[2], ridge[1], ridge[0]], [eaves[0], eaves[3], ridge[1], ridge[0]]];
    const snow = this.season.snow;
    halves.forEach((h, i) => {
      const light = [1.08, 0.84][i];
      fill(ctx, h, snow ? rgb([232, 238, 244], light * 0.95) : rgb(roof, light));
      const at = (u, v) => lerp2D(lerp2D(h[0], h[1], u), lerp2D(h[3], h[2], u), v);
      ctx.strokeStyle = "rgba(0, 0, 0, 0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      const n = Math.round(Math.max(o.w, o.d) / 14);
      for (let k = 1; k < n; k++) {
        const [a, b] = [at(k / n, 0), at(k / n, 1)];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      if (o.solar) FarmRenderer.panels(ctx, at, 0.06, 0.94, 0.16, 0.86, 10, 3, this.daylight.sun);
    });
    ctx.strokeStyle = snow ? "#ffffff" : rgb(roof, 1.3);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ridge[0].x, ridge[0].y);
    ctx.lineTo(ridge[1].x, ridge[1].y);
    ctx.stroke();
    if (o.chimney) {
      const c = lerp2D(ends[0], ends[1], 0.75);
      const [a, b] = [up(c, top - 6), up(c, top + 16)];
      ctx.strokeStyle = "#8d4a38";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      FarmRenderer.#dot(ctx, b.x, b.y, 3.4, "#2c2622");
      for (let i = 0; i < 4; i++) {
        const k = (performance.now() / 3800 + i / 4) % 1;
        FarmRenderer.#dot(ctx, b.x + k * 34 + Math.sin(k * 8 + i) * 4, b.y - k * 26, 4 + k * 10, `rgba(236, 236, 236, ${0.3 * (1 - k)})`);
      }
    }
  }

  /* solar panels on a sloping surface: at(u, v) gives the place; also for the houses in town */
  static panels(ctx, at, u0, u1, v0, v1, nu, nv, sun) {
    const quad = (a, b, c, d) => [at(a, c), at(b, c), at(b, d), at(a, d)];
    FarmRenderer.#fill(ctx, quad(u0 - 0.008, u1 + 0.008, v0 - 0.02, v1 + 0.02), "#c3cdd6");
    const path = (points) => points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.fillStyle = "#1d3a68";
    ctx.beginPath();
    for (let i = 0; i < nu; i++) {
      for (let k = 0; k < nv; k++) {
        const [a, b] = [lerp(u0, u1, (i + 0.05) / nu), lerp(u0, u1, (i + 0.95) / nu)];
        const [c, d] = [lerp(v0, v1, (k + 0.05) / nv), lerp(v0, v1, (k + 0.95) / nv)];
        path(quad(a, b, c, d));
      }
    }
    ctx.fill();
    // the sky in the glass
    if (sun > 0.05) FarmRenderer.#fill(ctx, quad(lerp(u0, u1, 0.12), lerp(u0, u1, 0.42), v0, v1), `rgba(160, 205, 255, ${0.28 * sun})`);
  }

  #tank(ctx, o, eye, energy) {
    const { middle: c, r, high, color } = o;
    const rgb = FarmRenderer.#rgb;
    const top = this.raised(c, eye, high);
    const [dx, dy] = [top.x - c.x, top.y - c.y];
    const a = Math.atan2(dy, dx);
    const side = (k0, k1, shade) => {
      // a strip of the side, from k0 to k1 across
      const [sx, sy] = [-Math.sin(a) * r, Math.cos(a) * r];
      FarmRenderer.#fill(ctx, [{ x: c.x + sx * k0, y: c.y + sy * k0 }, { x: c.x + sx * k1, y: c.y + sy * k1 }, { x: top.x + sx * k1, y: top.y + sy * k1 }, { x: top.x + sx * k0, y: top.y + sy * k0 }], rgb(color, shade));
    };
    FarmRenderer.#dot(ctx, c.x, c.y, r, rgb(color, 0.75));
    side(-1, 1, 0.8);
    side(-0.6, 0.35, 0.98);
    side(-0.35, 0, 1.14);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.16)";
    ctx.lineWidth = 1;
    for (let k = 0.2; k < 1; k += 0.2) {
      ctx.beginPath();
      ctx.arc(lerp(c.x, top.x, k), lerp(c.y, top.y, k), r, a + 1.57, a + 4.71);
      ctx.stroke();
    }
    FarmRenderer.#dot(ctx, top.x, top.y, r, rgb(color, 1.02));
    if (o.open) {
      // rainwater: how full it is (Energy.water)
      const full = energy ? energy.water : 0.6;
      const low = this.raised(c, eye, high * (0.25 + 0.7 * full));
      FarmRenderer.#dot(ctx, top.x, top.y, r - 3, "#3f5a68");
      ctx.save();
      ctx.beginPath();
      ctx.arc(top.x, top.y, r - 3, 0, 7);
      ctx.clip();
      FarmRenderer.#dot(ctx, low.x, low.y, r - 3, this.season.snow ? "#b9d6e0" : "#4f9dc0");
      const t = performance.now() / 900;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.arc(low.x - 5, low.y - 4, ((t + i * 0.5) % 1) * r * 0.8, 0, 7);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = rgb(color, 1.3);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(top.x, top.y, r - 1.5, 0, 7);
      ctx.stroke();
      return;
    }
    if (o.dome) {
      FarmRenderer.#dot(ctx, top.x - r * 0.08, top.y - r * 0.08, r * 0.78, rgb(color, 1.1));
      ctx.strokeStyle = "rgba(0, 0, 0, 0.14)";
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(top.x + Math.cos(k * 0.785) * r, top.y + Math.sin(k * 0.785) * r);
      }
      ctx.stroke();
      FarmRenderer.#dot(ctx, top.x - r * 0.1, top.y - r * 0.1, r * 0.22, rgb(color, 1.25));
    }
    if (o.drop) {
      ctx.fillStyle = "#d5ecf7"; // a drop: water
      ctx.beginPath();
      ctx.moveTo(top.x, top.y - r * 0.6);
      ctx.bezierCurveTo(top.x + r * 0.6, top.y + r * 0.1, top.x + r * 0.35, top.y + r * 0.55, top.x, top.y + r * 0.55);
      ctx.bezierCurveTo(top.x - r * 0.35, top.y + r * 0.55, top.x - r * 0.6, top.y + r * 0.1, top.x, top.y - r * 0.6);
      ctx.fill();
    }
  }

  #box(ctx, o, eye, energy) {
    const up = (p, k) => this.raised(p, eye, k);
    this.#walls(o.base, o.middle, eye, (p, q, i) => FarmRenderer.#fill(ctx, [p, q, up(q, o.high), up(p, o.high)], FarmRenderer.#rgb(o.color, i % 2 ? 0.8 : 0.9)));
    const top = o.base.map((p) => up(p, o.high));
    FarmRenderer.#fill(ctx, top, o.top);
    if (o.sign != "battery") return;
    // a battery: how full it is
    const at = (u, v) => lerp2D(lerp2D(top[0], top[1], u), lerp2D(top[3], top[2], u), v);
    const quad = (a, b, c, d) => [at(a, c), at(b, c), at(b, d), at(a, d)];
    FarmRenderer.#fill(ctx, quad(0.14, 0.82, 0.24, 0.76), "#3a424a");
    FarmRenderer.#fill(ctx, quad(0.82, 0.88, 0.4, 0.6), "#3a424a");
    const full = energy ? energy.store : 0.5;
    FarmRenderer.#fill(ctx, quad(0.18, 0.18 + 0.6 * Math.max(0.04, full), 0.32, 0.68), full > 0.25 ? "#3fce73" : "#f0a02c");
  }

  #glass(ctx, o, eye) {
    const up = (p, k) => this.raised(p, eye, k);
    const { base, high } = o;
    const top = high * 1.6;
    const dark = this.daylight.dark;
    this.#walls(base, o.middle, eye, (p, q, i) => {
      const m = average(p, q);
      FarmRenderer.#fill(ctx, i % 2 ? [p, q, up(q, high), up(m, top), up(p, high)] : [p, q, up(q, high), up(p, high)], `rgba(206, 232, 240, ${0.4 - dark * 0.15})`);
    });
    const ridge = [up(average(base[3], base[0]), top), up(average(base[1], base[2]), top)];
    const e = base.map((p) => up(p, high));
    [[e[0], e[1], ridge[1], ridge[0]], [e[3], e[2], ridge[1], ridge[0]]].forEach((h, i) => {
      const snowy = this.season.snow ? 0.25 : 0;
      FarmRenderer.#fill(ctx, h, `rgba(${i ? "186, 216, 228" : "222, 242, 248"}, ${0.34 + snowy - dark * 0.16})`);
      const at = (u, v) => lerp2D(lerp2D(h[0], h[1], u), lerp2D(h[3], h[2], u), v);
      ctx.strokeStyle = "rgba(250, 253, 255, 0.75)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const n = Math.round(o.w / 22);
      for (let k = 0; k <= n; k++) {
        const [a, b] = [at(k / n, 0), at(k / n, 1)];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      for (const v of [0, 0.5, 1]) {
        const [a, b] = [at(0, v), at(1, v)];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      // some windows are open
      for (let k = 1 + i; k < n - 1; k += 4) FarmRenderer.#fill(ctx, [at(k / n, 0.62), at((k + 1) / n, 0.62), at((k + 1) / n, 0.95), at(k / n, 0.95)], "rgba(255, 255, 255, 0.42)");
      if (this.daylight.sun > 0.1) FarmRenderer.#fill(ctx, (i ? [at(0.36, 1), at(0.44, 1), at(0.52, 0), at(0.44, 0)] : [at(0.28, 0), at(0.36, 0), at(0.44, 1), at(0.36, 1)]), `rgba(255, 255, 255, ${0.28 * this.daylight.sun})`);
    });
  }

  // a table of solar panels: it tips over to the sun in the course of the day
  #panel(ctx, o, eye) {
    const { base, high } = o;
    const { sun, shadow } = this.daylight;
    const n = normalize(subtract(base[3], base[0]));
    const lean = sun > 0 ? Math.max(-1, Math.min(1, (shadow.x * n.x + shadow.y * n.y) * 1.5)) : 0.3;
    const up = [high - lean * 9, high - lean * 9, high + lean * 9, high + lean * 9];
    const top = base.map((p, i) => this.raised(p, eye, up[i]));
    const at = (u, v) => lerp2D(lerp2D(top[0], top[1], u), lerp2D(top[3], top[2], u), v);
    ctx.strokeStyle = "#767f88";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (const u of [0.15, 0.85]) {
      const p = lerp2D(average(base[0], base[3]), average(base[1], base[2]), u);
      const q = at(u, 0.5);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
    FarmRenderer.panels(ctx, at, 0.01, 0.99, 0.03, 0.97, 6, 2, sun);
    if (this.season.snow) FarmRenderer.#fill(ctx, [at(0, 0.8), at(1, 0.8), at(1, 1), at(0, 1)], "rgba(250, 252, 255, 0.7)");
  }

  // the huts of the pigs: round iron sheets
  #ark(ctx, o, eye) {
    const { base, high } = o;
    const up = (p, k) => this.raised(p, eye, k);
    const strip = (v, z) => [up(lerp2D(base[0], base[3], v), z), up(lerp2D(base[1], base[2], v), z)];
    let before = strip(0, 0);
    for (let k = 1; k <= 8; k++) {
      const g = (k / 8) * Math.PI;
      const now = strip(0.5 - Math.cos(g) / 2, Math.sin(g) * high);
      FarmRenderer.#fill(ctx, [before[0], before[1], now[1], now[0]], FarmRenderer.#rgb(this.season.snow ? [236, 240, 244] : [158, 166, 172], 0.72 + 0.4 * Math.sin(g * 0.8 + 0.5)));
      before = now;
    }
  }

  #fruit(ctx, o, eye) {
    const { middle: c, r, high, pear } = o;
    const { hash } = TownRenderer;
    const { season } = this;
    const look = hash(o.x, o.y);
    const trunk = this.raised(c, eye, high * 0.5);
    ctx.strokeStyle = "#6b4c33";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(trunk.x, trunk.y);
    ctx.stroke();
    const bloom = season.blossom > 0.2;
    const base = season.bare ? [150, 138, 124] : season.snow ? [220, 226, 230] : bloom ? [240, 208, 220] : season.leaf(look * 0.7);
    for (let l = 0; l < 3; l++) {
      const p = this.raised(c, eye, high * (0.5 + l * 0.28));
      const R = r * [1, 0.8, 0.5][l];
      ctx.fillStyle = season.bare ? `rgba(${base.map((v) => Math.round(v * (0.75 + l * 0.2)))}, 0.5)` : FarmRenderer.#rgb(base, 0.78 + l * 0.2);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const g = k * 1.05 + look * 6 + l;
        const [x, y] = [p.x + Math.cos(g) * R * 0.5, p.y + Math.sin(g) * R * 0.5];
        ctx.moveTo(x + R * 0.55, y);
        ctx.arc(x, y, R * 0.55, 0, 7);
      }
      ctx.fill();
      if (season.bare || bloom || !l) continue;
      for (let k = 0; k < 6; k++) {
        const g = k * 1.4 + look * 9 + l * 2;
        FarmRenderer.#dot(ctx, p.x + Math.cos(g) * R * 0.75, p.y + Math.sin(g) * R * 0.75, 2, pear ? "#d8d04a" : "#d8281e");
      }
    }
  }

  /* ---- the wind turbines: over everything, they are the highest ---- */

  static HIGH = 290;
  static BLADE = 112;

  // where the tips of the blades are: a place, and how high
  #tips(t, energy) {
    const dir = energy ? energy.dir : 0.6;
    const turn = (energy ? energy.turn : performance.now() / 900) + t.start;
    const side = { x: -Math.sin(dir), y: Math.cos(dir) };
    return [0, 1, 2].map((k) => {
      const a = turn + (k * Math.PI * 2) / 3;
      const out = Math.cos(a) * FarmRenderer.BLADE;
      return { x: t.x + side.x * out + Math.cos(dir) * 12, y: t.y + side.y * out + Math.sin(dir) * 12, up: FarmRenderer.HIGH + Math.sin(a) * FarmRenderer.BLADE };
    });
  }

  drawTurbines(ctx, near, eye, energy) {
    const { HIGH } = FarmRenderer;
    const dir = energy ? energy.dir : 0.6;
    for (const t of [...this.turbines].sort((a, b) => distance(b, eye) - distance(a, eye))) {
      if (!near(t, 420)) continue;
      const top = this.raised(t, eye, HIGH);
      const a = Math.atan2(top.y - t.y, top.x - t.x);
      const [sx, sy] = [-Math.sin(a), Math.cos(a)];
      const mast = (k0, k1, c) => FarmRenderer.#fill(ctx, [{ x: t.x + sx * 9 * k0, y: t.y + sy * 9 * k0 }, { x: t.x + sx * 9 * k1, y: t.y + sy * 9 * k1 }, { x: top.x + sx * 4.5 * k1, y: top.y + sy * 4.5 * k1 }, { x: top.x + sx * 4.5 * k0, y: top.y + sy * 4.5 * k0 }], c);
      FarmRenderer.#dot(ctx, t.x, t.y, 9, "#c3c9cd");
      mast(-1, 1, "#c6cccf");
      mast(-0.65, 0.4, "#eef1f2");
      // the house on top, pointing into the wind
      const f = { x: Math.cos(dir), y: Math.sin(dir) };
      const at = (d, up = HIGH) => this.raised({ x: t.x + f.x * d, y: t.y + f.y * d }, eye, up);
      const [back, front] = [at(-15), at(10)];
      ctx.lineCap = "round";
      for (const [w, c] of [[13, "#b9c0c4"], [10, "#f4f6f7"]]) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(back.x, back.y);
        ctx.lineTo(front.x, front.y);
        ctx.stroke();
      }
      const hub = at(13);
      for (const tip of this.#tips(t, energy)) {
        const q = this.raised(tip, eye, tip.up);
        const b = Math.atan2(q.y - hub.y, q.x - hub.x);
        const [nx, ny] = [-Math.sin(b), Math.cos(b)];
        const far = (k, w) => ({ x: lerp(hub.x, q.x, k) + nx * w, y: lerp(hub.y, q.y, k) + ny * w });
        FarmRenderer.#fill(ctx, [far(0, -2.5), far(0.22, -5), far(1, -0.8), far(1, 0.8), far(0.22, 3), far(0, 2.5)], "#fbfcfc");
        ctx.strokeStyle = "rgba(120, 132, 140, 0.55)";
        ctx.lineWidth = 0.9;
        ctx.stroke();
        FarmRenderer.#fill(ctx, [far(0.86, -1.6), far(1, -0.9), far(1, 0.9), far(0.86, 1.2)], "#d8453a");
      }
      FarmRenderer.#dot(ctx, hub.x, hub.y, 5.5, "#dfe4e6");
      FarmRenderer.#dot(ctx, hub.x - 1, hub.y - 1, 3, "#ffffff");
    }
  }

  // at night: spot(ctx, place, colour, size)
  drawLights(ctx, near, eye, spot, energy) {
    for (const p of this.plots) {
      if (!near(p.middle, p.reach + 60)) continue;
      if (p.kind == "glass") for (const g of p.parts) if (g.type == "glass") for (let k = 0.1; k < 1; k += 0.2) spot(p.at(g.x + g.w * k, g.y + g.d / 2), g.crop == 1 ? "255, 120, 220" : "255, 196, 120", 62);
      if (p.kind == "yard") for (const [x, y] of [[-60, 180], [120, 180], [-250, 60], [250, 60]]) spot(p.at(x, y), "255, 214, 150", 70);
      if (p.kind == "field" && p.busy) {
        const q = p.pose(p.s);
        const [x, y] = [q.x + Math.cos(q.a) * 60, q.y + Math.sin(q.a) * 60 + Field.EDGE];
        spot(p.at(x, y), "255, 240, 200", 70);
      }
    }
    // a red light on every turbine, that blinks
    if (performance.now() % 2400 > 900) return;
    for (const t of this.turbines) if (near(t, 400)) spot(this.raised(t, eye, FarmRenderer.HIGH + 8), "255, 50, 40", 26);
  }
}
