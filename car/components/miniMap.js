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

  update(viewPoint, cars = []) {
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
    this.ctx.lineWidth = 3 / scaler;
    this.ctx.strokeStyle = "white";
    this.ctx.lineCap = "round";
    this.ctx.stroke(this.roads);
    for (const car of cars) {
      this.ctx.fillStyle = car.color;
      this.ctx.beginPath();
      this.ctx.arc(car.x, car.y, 3 / scaler, 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();
    new Point(this.size / 2, this.size / 2).draw(this.ctx, {
      color: "blue",
      outline: true,
    });
  }
}
