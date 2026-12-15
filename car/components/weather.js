/* The weather: clear, rain or fog, or "changing", which goes from one to the other now and then.
   Rain makes the road slippery (the brakes grip less) and everybody drives a bit slower; in fog they
   slow down too, because they see less. It is drawn over the town, in screen pixels. */
var WEATHER = { grip: 1, slower: 1 }; // what car.js reads (a var: so it is globalThis.WEATHER)

class Weather {
  static KINDS = ["clear", "rain", "fog"];
  static LABELS = { clear: "Clear", rain: "Rain", fog: "Fog", changing: "Changing" };
  static EFFECT = { clear: { grip: 1, slower: 1 }, rain: { grip: 0.72, slower: 0.86 }, fog: { grip: 0.92, slower: 0.78 } };

  constructor(mode = "changing") {
    this.mode = mode; // one of KINDS, or "changing"
    this.now = mode == "changing" ? "clear" : mode;
    this.amount = { clear: 1, rain: 0, fog: 0 }; // how much of each, fading from one to the next
    this.amount[this.now] = 1;
    this.next = 90 + Math.random() * 90; // seconds until it changes
    this.drops = [];
    this.splashes = [];
    this.lightning = 0;
    this.#apply();
  }

  set(mode) {
    this.mode = mode;
    if (mode != "changing") this.now = mode;
    this.next = 90 + Math.random() * 90;
  }

  get label() {
    // in winter what falls is snow
    const name = (k) => (k == "rain" && this.snow ? "Snow" : Weather.LABELS[k]);
    const word = name(this.mode);
    return this.mode == "changing" ? `${word} (${name(this.now).toLowerCase()})` : word;
  }

  update(seconds) {
    if (this.mode == "changing" && (this.next -= seconds) < 0) {
      // mostly clear, now and then a shower or some fog
      const r = Math.random();
      this.now = this.now != "clear" ? "clear" : r < 0.6 ? "rain" : "fog";
      this.next = this.now == "clear" ? 120 + Math.random() * 120 : 60 + Math.random() * 60;
    }
    for (const k of Weather.KINDS) {
      const want = k == this.now ? 1 : 0;
      this.amount[k] += (want - this.amount[k]) * (1 - Math.exp(-seconds / 4));
    }
    this.#apply();
    if (this.amount.rain > 0.6 && Math.random() < seconds / 40) this.lightning = 1;
    this.lightning = Math.max(0, this.lightning - seconds * 2.5);
  }

  #apply() {
    const mix = (key) => Weather.KINDS.reduce((v, k) => v + Weather.EFFECT[k][key] * this.amount[k], 0) / Weather.KINDS.reduce((v, k) => v + this.amount[k], 0);
    WEATHER.grip = mix("grip");
    WEATHER.slower = mix("slower");
  }

  // snow: soft flakes, slowly, swaying, some bigger (nearer) than others
  #snow(ctx, w, h, seconds, many, amount) {
    ctx.fillStyle = `rgba(200, 210, 225, ${0.16 * amount})`;
    ctx.fillRect(0, 0, w, h);
    const want = Math.round(many * 0.7 * amount);
    while (this.drops.length < want) this.drops.push({ x: Math.random() * w, y: Math.random() * h, v: 0.4 + Math.random() * 0.9, p: Math.random() * 6 });
    this.drops.length = Math.min(this.drops.length, want);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.85 * amount})`;
    ctx.beginPath();
    for (const d of this.drops) {
      d.p += seconds * 1.6;
      d.y += 60 * seconds * d.v;
      d.x += (Math.sin(d.p) * 18 + 10) * seconds;
      if (d.y > h + 5 || d.x > w + 5) Object.assign(d, { x: Math.random() * w - 20, y: -5 });
      const r = 0.8 + d.v * 1.6;
      ctx.moveTo(d.x + r, d.y);
      ctx.arc(d.x, d.y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  /* over everything, in css pixels; `many`: how many raindrops at most (graphics settings) */
  draw(ctx, w, h, dpr, seconds, zoom, many = 400) {
    const { rain, fog } = this.amount;
    if (rain < 0.02 && fog < 0.02 && !this.lightning) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (rain > 0.02 && this.snow) this.#snow(ctx, w, h, seconds, many, rain);
    else if (rain > 0.02) {
      // a grey, wet light
      ctx.fillStyle = `rgba(40, 52, 72, ${0.22 * rain})`;
      ctx.fillRect(0, 0, w, h);
      const want = Math.round(many * rain);
      while (this.drops.length < want) this.drops.push({ x: Math.random() * w, y: Math.random() * h, v: 0.7 + Math.random() * 0.6 });
      this.drops.length = Math.min(this.drops.length, want);
      // seen from above the rain falls towards you: short streaks that drift with the wind
      const fall = 900 * seconds;
      ctx.strokeStyle = `rgba(210, 225, 245, ${0.45 * rain})`;
      ctx.lineWidth = 1.3;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const d of this.drops) {
        d.x += fall * 0.25 * d.v;
        d.y += fall * d.v;
        if (d.y > h || d.x > w) {
          if (Math.random() < 0.4) this.splashes.push({ x: Math.random() * w, y: Math.random() * h, t: 0 });
          Object.assign(d, { x: Math.random() * w - 40, y: -20 });
        }
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 4 * d.v, d.y - 16 * d.v);
      }
      ctx.stroke();
      // and rings where the drops land
      ctx.lineWidth = 1;
      for (const s of this.splashes) {
        s.t += seconds * 3;
        ctx.strokeStyle = `rgba(220, 232, 250, ${0.5 * (1 - s.t) * rain})`;
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, 2 + s.t * 7 / zoom, 1 + s.t * 4 / zoom, 0, 0, 7);
        ctx.stroke();
      }
      this.splashes = this.splashes.filter((s) => s.t < 1).slice(-160);
    }
    if (fog > 0.02) {
      // thick at the edges of the view, thinner where you look
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.12, w / 2, h / 2, Math.max(w, h) * 0.75);
      g.addColorStop(0, `rgba(222, 226, 230, ${0.18 * fog})`);
      g.addColorStop(1, `rgba(222, 226, 230, ${0.85 * fog})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.lightning > 0) {
      ctx.fillStyle = `rgba(235, 240, 255, ${0.5 * this.lightning ** 2})`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }
}
