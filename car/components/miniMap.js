class MiniMap {
  constructor(canvas, graph, size, dpr = 1) {
    this.canvas = canvas;
    this.graph = graph;
    this.size = size;

    this.dpr = dpr;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    this.ctx = canvas.getContext("2d");
    // the roads never change: one shape, made once
    this.roads = new Path2D();
    for (const { p1, p2 } of graph.segments) {
      this.roads.moveTo(p1.x, p1.y);
      this.roads.lineTo(p2.x, p2.y);
    }
  }

  // lakes and river, in the background
  addWater(scenery) {
    this.water = new Path2D();
    for (const { points } of scenery.lakes) {
      points.forEach((p, i) => (i ? this.water.lineTo(p.x, p.y) : this.water.moveTo(p.x, p.y)));
      this.water.closePath();
    }
    this.river = new Path2D();
    for (const p of scenery.river) this.river.lineTo(p.x, p.y);
    this.picture = null;
  }

  // the railway: grey, with white dashes
  addRails(points) {
    this.rails = new Path2D();
    points.forEach(([x, y], i) => (i ? this.rails.lineTo(x, y) : this.rails.moveTo(x, y)));
    this.picture = null;
  }

  drawRails(ctx, px = 1) {
    if (!this.rails) return;
    ctx.lineCap = "butt";
    ctx.lineWidth = Math.max(70, 5 * px);
    ctx.strokeStyle = "#7d7f84";
    ctx.stroke(this.rails);
    ctx.lineWidth = Math.max(30, 2 * px);
    ctx.strokeStyle = "#fff";
    ctx.setLineDash([Math.max(90, 8 * px), Math.max(90, 8 * px)]);
    ctx.stroke(this.rails);
    ctx.setLineDash([]);
  }

  /* the whole town, small: the water, the railway and the roads never change, so that is one picture
     { canvas, x, y: its corner in the world, w, h, dpr } */
  #town(scaler) {
    const EDGE = 600; // px of the world around the roads: the water goes on a bit
    const xs = this.graph.points.map((p) => p.x);
    const ys = this.graph.points.map((p) => p.y);
    const x = Math.min(...xs) - EDGE - this.size / scaler / 2;
    const y = Math.min(...ys) - EDGE - this.size / scaler / 2;
    const w = Math.max(...xs) + EDGE + this.size / scaler / 2 - x;
    const h = Math.max(...ys) + EDGE + this.size / scaler / 2 - y;
    const canvas = document.createElement("canvas");
    const k = scaler * this.dpr;
    canvas.width = Math.ceil(w * k);
    canvas.height = Math.ceil(h * k);
    canvas.addEventListener("contextrestored", () => (this.picture = null));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(k, 0, 0, k, -x * k, -y * k);
    if (this.water) {
      ctx.fillStyle = ctx.strokeStyle = "#4aa3c7";
      ctx.fill(this.water);
      ctx.lineWidth = 120;
      ctx.stroke(this.river);
    }
    this.drawRails(ctx, 1 / scaler);
    ctx.lineWidth = 3 / scaler;
    ctx.strokeStyle = "white";
    ctx.lineCap = "round";
    ctx.stroke(this.roads);
    return { canvas, x, y, w: canvas.width / k, h: canvas.height / k, dpr: this.dpr };
  }

  update(viewPoint, cars = [], color = "blue", way = null, depots = []) {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.size, this.size);

    const scaler = 0.05;
    const scaledViewPoint = scale(viewPoint, -scaler);
    this.ctx.save();
    this.ctx.translate(
      scaledViewPoint.x + this.size / 2,
      scaledViewPoint.y + this.size / 2
    );
    this.ctx.scale(scaler, scaler);
    if (!this.picture || this.picture.dpr != this.dpr) this.picture = this.#town(scaler);
    const { canvas, x, y, w, h } = this.picture;
    this.ctx.drawImage(canvas, x, y, w, h);
    this.ctx.lineCap = "round";
    if (way) {
      this.ctx.strokeStyle = "#4a8cff";
      this.ctx.lineWidth = 4 / scaler;
      this.ctx.lineJoin = "round";
      this.ctx.beginPath();
      for (const p of way) this.ctx.lineTo(p.x, p.y);
      this.ctx.stroke();
    }
    for (const { door } of depots) {
      this.ctx.fillStyle = "#f2c230";
      this.ctx.fillRect(door.x - 80, door.y - 80, 160, 160);
    }
    for (const car of cars) {
      this.ctx.fillStyle = car.color;
      this.ctx.beginPath();
      this.ctx.arc(car.x, car.y, 3 / scaler, 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();
    new Point(this.size / 2, this.size / 2).draw(this.ctx, {
      color,
      outline: true,
    });
  }
}
