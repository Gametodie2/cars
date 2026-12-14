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
  }

  // the railway: grey, with white dashes
  addRails(points) {
    this.rails = new Path2D();
    points.forEach(([x, y], i) => (i ? this.rails.lineTo(x, y) : this.rails.moveTo(x, y)));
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
    if (this.water) {
      this.ctx.fillStyle = this.ctx.strokeStyle = "#4aa3c7";
      this.ctx.fill(this.water);
      this.ctx.lineWidth = 120;
      this.ctx.stroke(this.river);
    }
    this.drawRails(this.ctx, 1 / scaler);
    this.ctx.lineWidth = 3 / scaler;
    this.ctx.strokeStyle = "white";
    this.ctx.lineCap = "round";
    this.ctx.stroke(this.roads);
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
