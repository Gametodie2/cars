/* The ground hardly ever changes: grass, roads, the motorway, lines on the road. Drawing all of that
   again for every frame is most of the work, so here it is a picture that is a bit bigger than the
   screen. Every frame that picture is put down once, shifted; when the view comes near the edge, the
   picture moves along and only the new strip is drawn.
   - `paint(ctx, view)` draws the piece of the world in `view`; it is called for strips too, so it has
     to draw the same thing for the same place every time
   - `key`: when this changes (graphics settings, a tool that is on) everything is drawn again */
class GroundCache {
  static MARGIN = 192; // canvas pixels around the screen
  static CALM = 140; // ms: the zoom has to stand still this long before it is made sharp again

  // step: how many canvas pixels the view goes before the picture moves along
  constructor(paint, opaque = false, step = 64) {
    this.step = step;
    this.paint = paint;
    this.opaque = opaque;
    this.canvas = null; // the picture
    this.s = 0; // its canvas pixels per world unit
    this.x = this.y = 0; // where its corner is in the world, in canvas pixels
    this.zoomedAt = -1e9; // when the zoom changed last
    this.lastS = 0;
  }

  // put the ground on `ctx`, where its transform says; s: canvas pixels per world unit
  draw(ctx, s, key, now) {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const M = GroundCache.MARGIN;
    if (s != this.lastS) [this.lastS, this.zoomedAt] = [s, now];
    const fresh = this.canvas && this.key == key && this.w == W && this.h == H;
    const k = s / this.s; // how much bigger than the picture it has to be now
    const { e, f } = ctx.getTransform();
    const left = -e;
    const top = -f;
    // while zooming: the picture there is, a bit bigger or smaller, as long as it fills the screen
    const still = now - this.zoomedAt > GroundCache.CALM;
    const covers =
      fresh && k != 1 && !still && k > 0.6 && k < 1.7 &&
      this.x * k <= left && this.y * k <= top && (this.x + W + 2 * M) * k >= left + W && (this.y + H + 2 * M) * k >= top + H;
    if (!covers) {
      // zooming out: a picture of a bit more than the screen, so the next frames can use it too
      const wide = fresh && !still && k < 1 ? 0.72 : 1;
      const x = Math.round((left + W / 2) * wide - W / 2) - M;
      const y = Math.round((top + H / 2) * wide - H / 2) - M;
      const [dx, dy] = [x - this.x, y - this.y];
      if (wide < 1) this.#all(W, H, s * wide, x, y, key);
      else if (!fresh || k != 1 || Math.abs(dx) >= W || Math.abs(dy) >= H) this.#all(W, H, s, x, y, key);
      else if (Math.abs(dx) >= this.step || Math.abs(dy) >= this.step) this.#move(x, y);
    }
    const z = s / this.s;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.canvas, this.x * z - left, this.y * z - top, this.canvas.width * z, this.canvas.height * z);
    ctx.restore();
  }

  #make(w, h) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.g = canvas.getContext("2d", { alpha: !this.opaque });
    canvas.addEventListener("contextrestored", () => (this.key = null)); // the graphics card was reset: it is empty
    return canvas;
  }

  #all(W, H, s, x, y, key) {
    const w = W + 2 * GroundCache.MARGIN;
    const h = H + 2 * GroundCache.MARGIN;
    if (!this.canvas || this.canvas.width != w || this.canvas.height != h) {
      // (give the memory back straight away: these are big)
      for (const c of [this.canvas, this.spare]) if (c) c.width = c.height = 0;
      this.canvas = this.#make(w, h);
      this.spare = this.#make(w, h);
    }
    Object.assign(this, { w: W, h: H, s, x, y, key });
    this.#piece(0, 0, w, h);
  }

  // the picture moves to x, y: keep what is still in it, and draw the strips that are new
  #move(x, y) {
    const { canvas, spare } = this;
    const { width: w, height: h } = canvas;
    const [dx, dy] = [x - this.x, y - this.y];
    const g = spare.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.opaque) g.clearRect(0, 0, w, h);
    g.drawImage(canvas, -dx, -dy);
    Object.assign(this, { canvas: spare, spare: canvas, x, y });
    if (dx > 0) this.#piece(w - dx, 0, dx, h);
    if (dx < 0) this.#piece(0, 0, -dx, h);
    const from = dx < 0 ? -dx : 0; // (not the corner twice)
    if (dy > 0) this.#piece(from, h - dy, w - Math.abs(dx), dy);
    if (dy < 0) this.#piece(from, 0, w - Math.abs(dx), -dy);
  }

  // draw one rectangle (canvas pixels) of the picture
  #piece(px, py, pw, ph) {
    const { s, x, y } = this;
    const { g } = this.canvas;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.beginPath();
    g.rect(px, py, pw, ph);
    g.clip();
    if (!this.opaque) g.clearRect(px, py, pw, ph);
    g.setTransform(s, 0, 0, s, -x, -y);
    this.paint(g, { x0: (x + px) / s, y0: (y + py) / s, x1: (x + px + pw) / s, y1: (y + py + ph) / s });
    g.restore();
  }
}
