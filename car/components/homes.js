/* Around the houses: a garden behind, with a hedge round it and now and then a shed, a pool, a
   trampoline or a vegetable patch; a drive in front, often with a car on it (whose car, and
   whether it is at home: residents.js). The places come from the town (cityGen.js, #garden). */
class HomeRenderer {
  static COLORS = ["#c62828", "#1565c0", "#2e7d32", "#f9a825", "#6a1b9a", "#ececec", "#37474f", "#8d6e63", "#00838f", "#d84315", "#9e9e9e", "#212121"];

  constructor(world) {
    const box = (o, pts) => Object.assign(o, {
      x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)),
      y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)),
    });
    const homes = world.buildings.filter((b) => b.garden || b.drive);
    this.gardens = homes.filter((b) => b.garden).map((b) => box({ ...b.garden }, b.garden.points));
    this.drives = homes.filter((b) => b.drive).map((b) => box(b.drive, b.drive.points));
    // until somebody lives there (residents.js): a car on about half of the drives
    for (const d of this.drives) {
      const r = TownRenderer.hash(d.spot.x, d.spot.y);
      if (d.fits && r < 0.5 && d.car === undefined) d.car = { model: Vehicles.pick(r < 0.15 ? "calm" : "normal"), color: HomeRenderer.COLORS[Math.floor(r * 24) % HomeRenderer.COLORS.length] };
    }
    this.lawn = null;
    this.season = world.season || null;
  }

  // a lawn with stripes from the mower
  static #lawnTile(tint) {
    const S = 64;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d");
    g.fillStyle = tint.lawn;
    g.fillRect(0, 0, S, S);
    g.fillStyle = tint.stripe;
    g.fillRect(0, 0, S / 2, S);
    return c;
  }

  #thing(ctx, { thing, at, h }) {
    if (!thing) return;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(Math.atan2(h.y, h.x));
    if (thing == "shed") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
      ctx.fillRect(-16, -11, 42, 32);
      ctx.fillStyle = "#8d6748";
      ctx.fillRect(-21, -16, 42, 32);
      ctx.fillStyle = "#a47a57";
      ctx.fillRect(-21, -16, 42, 16);
      ctx.strokeStyle = "#5d4330";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-21, -16, 42, 32);
      ctx.beginPath();
      ctx.moveTo(-21, 0);
      ctx.lineTo(21, 0);
      ctx.stroke();
    } else if (thing == "pool") {
      ctx.fillStyle = "#e8e4da";
      HomeRenderer.#round(ctx, -27, -15, 54, 30, 7);
      ctx.fill();
      const water = ctx.createLinearGradient(-22, -10, 22, 10);
      water.addColorStop(0, "#5fd0ea");
      water.addColorStop(1, "#2a9fd0");
      ctx.fillStyle = water;
      HomeRenderer.#round(ctx, -22, -10, 44, 20, 5);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-14, -3);
      ctx.quadraticCurveTo(-8, -6, -2, -3);
      ctx.moveTo(4, 4);
      ctx.quadraticCurveTo(10, 1, 16, 4);
      ctx.stroke();
    } else if (thing == "trampoline") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.15)";
      ctx.beginPath();
      ctx.arc(4, 4, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2f6db3";
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#222";
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
    } else if (thing == "patch") {
      ctx.fillStyle = "#7a5634";
      ctx.fillRect(-26, -14, 52, 28);
      ctx.fillStyle = "#4f9a3a";
      for (let r = -9; r <= 9; r += 6) for (let k = -22; k <= 22; k += 6) {
        ctx.beginPath();
        ctx.arc(k, r, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  static #round(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  static #path(ctx, pts) {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
  }

  // the gardens: on the grass, before the roads
  drawGardens(ctx, seen, tint) {
    const list = this.gardens.filter((g) => seen(g, 20));
    if (!list.length) return;
    if (!this.lawn || this.lawnTint != tint.lawn) {
      this.lawn = ctx.createPattern(HomeRenderer.#lawnTile(tint), "repeat");
      this.lawnTint = tint.lawn;
    }
    ctx.beginPath();
    for (const g of list) HomeRenderer.#path(ctx, g.points);
    ctx.fillStyle = this.lawn;
    ctx.fill();
    // the hedge: dark, with a lighter top
    ctx.lineJoin = "round";
    ctx.lineWidth = 8;
    ctx.strokeStyle = tint.hedge;
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = tint.hedgeTop;
    ctx.stroke();
    for (const g of list) this.#thing(ctx, g);
  }

  // the drives: after the roads
  drawDrives(ctx, seen) {
    const list = this.drives.filter((d) => seen(d, 40));
    if (!list.length) return;
    ctx.beginPath();
    for (const d of list) HomeRenderer.#path(ctx, d.points);
    ctx.fillStyle = "#b9b3a6";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(90, 84, 72, 0.35)";
    ctx.stroke();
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
