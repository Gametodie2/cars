/* The big map: the whole town in a window, opened by clicking the minimap. Drag to move, scroll
   or pinch to zoom. The town drives on underneath. */
class BigMap {
  static LAND = { wheat: "#e3c766", maize: "#9dbb58", rape: "#e8d94a", sunflower: "#ecc94b", cabbage: "#a6c98f", potato: "#b4b06a", sprouts: "#a9c4a0", yard: "#cbb48c", solar: "#5d7fa8", glass: "#cfe6ec", pigs: "#b99a76" };
  static NAMES = { yard: "Farm", solar: "Solar farm", glass: "Greenhouses" };
  constructor(world, miniMap) {
    this.tunnels = world.tunnels;
    this.miniMap = miniMap; // has the shapes of the roads and the water
    this.points = world.graph.points;
    this.depots = world.depots || [];
    this.farms = world.farms || { plots: [], turbines: [] };
    this.dialog = document.getElementById("bigMap");
    this.canvas = this.dialog.querySelector("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.view = null; // { x, y: what is in the middle, zoom: screen px per px of the world }

    this.houses = new Path2D();
    for (const { base } of world.buildings) {
      base.points.forEach((p, i) => (i ? this.houses.lineTo(p.x, p.y) : this.houses.moveTo(p.x, p.y)));
      this.houses.closePath();
    }
    this.trees = new Path2D();
    for (const { center: c } of world.trees) {
      this.trees.moveTo(c.x + 50, c.y);
      this.trees.arc(c.x, c.y, 50, 0, 7);
    }
    this.#listen();
  }

  get isOpen() {
    return this.dialog.open;
  }

  open() {
    if (this.isOpen) return;
    this.dialog.showModal();
    this.view = null; // the whole town again
    this.resize();
  }

  toggle() {
    if (this.isOpen) this.dialog.close();
    else this.open();
  }

  resize() {
    if (!this.isOpen) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.dpr = dpr;
    if (this.view) return;
    const xs = this.points.map((p) => p.x);
    const ys = this.points.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.least = Math.min(this.width / (x1 - x0 + 900), this.height / (y1 - y0 + 900));
    this.view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: this.least };
    this.edges = { x0, x1, y0, y1 };
  }

  // zoom in or out; what is at (px, py) on the canvas stays there
  zoom(by, px = this.width / 2, py = this.height / 2) {
    const v = this.view;
    const zoom = Math.max(this.least * 0.8, Math.min(1, v.zoom * by));
    const k = 1 / v.zoom - 1 / zoom;
    v.zoom = zoom;
    this.#move((px - this.width / 2) * k, (py - this.height / 2) * k);
  }

  #move(dx, dy) {
    const { view: v, edges: e } = this;
    v.x = Math.max(e.x0, Math.min(e.x1, v.x + dx));
    v.y = Math.max(e.y0, Math.min(e.y1, v.y + dy));
  }

  #listen() {
    const { canvas, dialog } = this;
    const button = this.miniMap.canvas;
    Object.assign(button, { tabIndex: 0, title: "Open the map (key M)" });
    button.setAttribute("role", "button");
    button.setAttribute("aria-label", "Open the map");
    button.addEventListener("click", () => this.open());
    button.addEventListener("keydown", (e) => {
      if (e.key != "Enter" && e.key != " ") return;
      e.preventDefault();
      this.open();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() == "m" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) this.toggle();
    });
    window.addEventListener("resize", () => this.resize());
    dialog.querySelector(".zoomIn").addEventListener("click", () => this.zoom(1.5));
    dialog.querySelector(".zoomOut").addEventListener("click", () => this.zoom(1 / 1.5));
    dialog.querySelector(".close").addEventListener("click", () => dialog.close());
    // next to the map
    dialog.addEventListener("click", (e) => e.target == dialog && dialog.close());

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.zoom(Math.exp(-Math.sign(e.deltaY) * 0.18), e.offsetX, e.offsetY);
    }, { passive: false });
    // click a car to ride along with it (and not when you were dragging the map)
    let press = null;
    canvas.addEventListener("click", (e) => {
      if (!press || distance(press, { x: e.offsetX, y: e.offsetY }) > 6) return;
      const { x, y, zoom } = this.view;
      const place = new Point(x + (e.offsetX - this.width / 2) / zoom, y + (e.offsetY - this.height / 2) / zoom);
      follow(carAt(place, Math.max(45, 16 / zoom)));
    });
    const fingers = new Map();
    canvas.addEventListener("pointerdown", (e) => {
      press = { x: e.offsetX, y: e.offsetY };
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    });
    canvas.addEventListener("pointermove", (e) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const now = { x: e.offsetX, y: e.offsetY };
      const other = [...fingers].find(([id]) => id != e.pointerId)?.[1];
      fingers.set(e.pointerId, now);
      const share = other ? 2 : 1; // two fingers each move the map half
      this.#move((was.x - now.x) / this.view.zoom / share, (was.y - now.y) / this.view.zoom / share);
      if (other) this.zoom(distance(now, other) / (distance(was, other) || 1), (now.x + other.x) / 2, (now.y + other.y) / 2);
    });
    for (const end of ["pointerup", "pointercancel"]) canvas.addEventListener(end, (e) => fingers.delete(e.pointerId));
  }

  // every frame, while it is open
  draw(cars, bestCar) {
    if (!this.isOpen) return;
    const { ctx, view: v, miniMap, dpr } = this;
    const px = 1 / v.zoom; // one pixel on the screen
    const road = (width, color, least) => {
      ctx.lineWidth = Math.max(width, least * px);
      ctx.strokeStyle = color;
      ctx.stroke(miniMap.roads);
    };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#a9cf8f";
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(v.zoom, v.zoom);
    ctx.translate(-v.x, -v.y);
    ctx.lineCap = ctx.lineJoin = "round";

    for (const p of this.farms.plots) {
      ctx.fillStyle = BigMap.LAND[p.crop] || BigMap.LAND[p.kind] || "#98c878";
      ctx.beginPath();
      for (const q of p.rect(-p.w / 2, 0, p.w, p.d)) ctx.lineTo(q.x, q.y);
      ctx.fill();
    }
    ctx.fillStyle = "#86b86d";
    ctx.fill(this.trees);
    ctx.fillStyle = ctx.strokeStyle = "#6cb6d9";
    ctx.fill(miniMap.water);
    ctx.lineWidth = 130;
    ctx.stroke(miniMap.river);
    ctx.fillStyle = "#e3d8c6";
    ctx.strokeStyle = "#b9aa93";
    ctx.lineWidth = px;
    ctx.fill(this.houses);
    ctx.stroke(this.houses);
    miniMap.drawRails(ctx, px);
    ctx.lineCap = "round";
    road(132, "#8d9299", 6);
    road(100, "#ffffff", 4);

    for (const t of this.tunnels) {
      const hill = new Path2D();
      t.foot.forEach((p) => hill.lineTo(p.x, p.y));
      ctx.fillStyle = "#b5d79c";
      ctx.fill(hill);
      ctx.setLineDash([60, 50]);
      ctx.lineCap = "butt";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = 70;
      ctx.beginPath();
      for (const p of t.line) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineCap = "round";
    }

    ctx.font = `700 ${12 * px}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    const name = (text, p) => {
      ctx.lineWidth = 3 * px;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.strokeText(text, p.x, p.y);
      ctx.fillStyle = "#33421f";
      ctx.fillText(text, p.x, p.y);
    };
    for (const t of this.farms.turbines) {
      ctx.strokeStyle = "#4b5a66";
      ctx.lineWidth = 2 * px;
      const r = Math.max(60, 7 * px);
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.x + Math.sin(k * 2.094) * r, t.y - Math.cos(k * 2.094) * r);
      }
      ctx.stroke();
    }
    for (const p of this.farms.plots) if (BigMap.NAMES[p.kind]) name(BigMap.NAMES[p.kind], p.middle);
    // where your car is going
    for (const d of this.depots) {
      ctx.fillStyle = "#f2c230";
      ctx.strokeStyle = "#5b4700";
      ctx.lineWidth = 1.5 * px;
      const s = Math.max(90, 7 * px);
      ctx.fillRect(d.door.x - s, d.door.y - s, s * 2, s * 2);
      ctx.strokeRect(d.door.x - s, d.door.y - s, s * 2, s * 2);
      ctx.fillStyle = "#222";
      ctx.font = `700 ${12 * px}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(d.name, d.door.x, d.door.y - s - 5 * px);
    }
    const way = bestCar.nav ? bestCar.nav.path().slice(1) : [];
    const line = new Path2D();
    line.moveTo(bestCar.x, bestCar.y);
    for (const i of way) line.lineTo(this.points[i].x, this.points[i].y);
    ctx.strokeStyle = "rgba(38, 110, 255, 0.75)";
    ctx.lineWidth = Math.max(26, 3.5 * px);
    ctx.stroke(line);

    for (const c of cars) if (c != bestCar) this.#car(ctx, c, Math.max(30, 7 * px), px);
    // a ring that keeps going out, so you find yourself at once
    const pulse = (performance.now() % 1600) / 1600;
    ctx.fillStyle = `rgba(38, 110, 255, ${0.4 * (1 - pulse)})`;
    ctx.beginPath();
    ctx.arc(bestCar.x, bestCar.y, Math.max(45, 9 * px) + pulse * 22 * px, 0, 7);
    ctx.fill();
    this.#car(ctx, bestCar, Math.max(45, 9 * px), px);
  }

  // an arrow that points the way it drives
  #car(ctx, car, size, px) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle === undefined ? car.heading + Math.PI / 2 : -car.angle);
    ctx.fillStyle = car.color;
    ctx.strokeStyle = car.color == "#f5f5f5" ? "#333" : "#fff";
    ctx.lineWidth = 1.5 * px;
    ctx.beginPath();
    ctx.moveTo(0, -size * 1.25);
    ctx.lineTo(size * 0.85, size);
    ctx.lineTo(0, size * 0.55);
    ctx.lineTo(-size * 0.85, size);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
