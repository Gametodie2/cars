class Polygon {
  constructor(points) {
    this.points = points;
    this.segments = [];
    for (let i = 1; i <= points.length; i++) {
      this.segments.push(new Segment(points[i - 1], points[i % points.length]));
    }
  }

  static load(info) {
    return new Polygon(info.points.map((i) => new Point(i.x, i.y)));
  }

  // the outline of all of them together. Two shapes whose boxes don't overlap can't cut each other
  // and can't hold each other's edges, so those pairs are skipped: same result, far less work
  static union(polys) {
    const boxes = polys.map((p) => Polygon.#box(p.points));
    Polygon.multiBreak(polys, boxes);
    const keptSegments = [];
    for (let i = 0; i < polys.length; i++) {
      for (const seg of polys[i].segments) {
        let keep = true;
        const m = average(seg.p1, seg.p2);
        for (let j = 0; j < polys.length; j++) {
          const b = boxes[j];
          if (i == j || m.x < b.x0 || m.x > b.x1 || m.y < b.y0 || m.y > b.y1) continue;
          if (polys[j].containsPoint(m)) {
            keep = false;
            break;
          }
        }
        if (keep) {
          keptSegments.push(seg);
        }
      }
    }
    return keptSegments;
  }

  static #box(points) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { x, y } of points) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return { x0: x0 - 1, y0: y0 - 1, x1: x1 + 1, y1: y1 + 1 };
  }

  static multiBreak(polys, boxes = polys.map((p) => Polygon.#box(p.points))) {
    // sorted by left edge: once a box starts right of this one's right edge, so do all after it
    const order = polys.map((_, i) => i).sort((a, b) => boxes[a].x0 - boxes[b].x0);
    for (let n = 0; n < order.length - 1; n++) {
      const i = order[n];
      const a = boxes[i];
      for (let k = n + 1; k < order.length; k++) {
        const j = order[k];
        const b = boxes[j];
        if (b.x0 > a.x1) break;
        if (b.y0 > a.y1 || b.y1 < a.y0) continue;
        Polygon.break(polys[Math.min(i, j)], polys[Math.max(i, j)]);
      }
    }
  }

  static break(poly1, poly2) {
    const segs1 = poly1.segments;
    const segs2 = poly2.segments;
    for (let i = 0; i < segs1.length; i++) {
      for (let j = 0; j < segs2.length; j++) {
        const int = getIntersection(
          segs1[i].p1,
          segs1[i].p2,
          segs2[j].p1,
          segs2[j].p2
        );

        if (int && int.offset != 1 && int.offset != 0) {
          const point = new Point(int.x, int.y);
          let aux = segs1[i].p2;
          segs1[i].p2 = point;
          segs1.splice(i + 1, 0, new Segment(point, aux));
          aux = segs2[j].p2;
          segs2[j].p2 = point;
          segs2.splice(j + 1, 0, new Segment(point, aux));
        }
      }
    }
  }

  distanceToPoint(point) {
    return Math.min(...this.segments.map((s) => s.distanceToPoint(point)));
  }

  distanceToPoly(poly) {
    return Math.min(...this.points.map((p) => poly.distanceToPoint(p)));
  }

  intersectsPoly(poly) {
    for (let s1 of this.segments) {
      for (let s2 of poly.segments) {
        if (getIntersection(s1.p1, s1.p2, s2.p1, s2.p2)) {
          return true;
        }
      }
    }
    return false;
  }

  containsSegment(seg) {
    const midpoint = average(seg.p1, seg.p2);
    return this.containsPoint(midpoint);
  }

  containsPoint(point) {
    const outerPoint = new Point(-1000, -1000);
    let intersectionCount = 0;
    for (const seg of this.segments) {
      const int = getIntersection(outerPoint, point, seg.p1, seg.p2);
      if (int) {
        intersectionCount++;
      }
    }
    return intersectionCount % 2 == 1;
  }

  drawSegments(ctx) {
    for (const seg of this.segments) {
      seg.draw(ctx, { color: getRandomColor(), width: 5 });
    }
  }

  draw(
    ctx,
    {
      stroke = "blue",
      lineWidth = 2,
      fill = "rgba(0,0,255,0.3)",
      join = "miter",
    } = {}
  ) {
    ctx.beginPath();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = join;
    ctx.moveTo(this.points[0].x, this.points[0].y);
    for (let i = 1; i < this.points.length; i++) {
      ctx.lineTo(this.points[i].x, this.points[i].y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
