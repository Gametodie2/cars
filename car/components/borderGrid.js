/* Spatial index for road borders. A car's rays only reach a few hundred px, so it only needs
   the borders near it instead of all ~1500 of them: far fewer intersection tests per frame,
   which is what makes 100 cars cheap enough for phones and fast enough to train with. */
class BorderGrid {
  constructor(borders, cell = 400) {
    this.cell = cell;
    this.map = new Map();
    for (const b of borders) {
      const [p1, p2] = b;
      const x0 = Math.floor(Math.min(p1.x, p2.x) / cell);
      const x1 = Math.floor(Math.max(p1.x, p2.x) / cell);
      const y0 = Math.floor(Math.min(p1.y, p2.y) / cell);
      const y1 = Math.floor(Math.max(p1.y, p2.y) / cell);
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const k = x + "," + y;
          if (!this.map.has(k)) this.map.set(k, []);
          this.map.get(k).push(b);
        }
      }
    }
  }

  near(x, y) {
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    const out = new Set();
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = this.map.get(cx + i + "," + (cy + j));
        if (list) for (const b of list) out.add(b);
      }
    }
    return [...out];
  }
}
