/* The instrument cluster: a speedometer plus what the network sees (lights, stop signs)
   and what it does (its four outputs). Laid out on a 240 x 240 grid, drawn at screen resolution. */
class Dashboard {
  constructor(canvas, car) {
    this.canvas = canvas;
    this.car = car;
    this.ctx = canvas.getContext("2d");
    canvas.addEventListener("contextrestored", () => ([this.face, canvas.empty] = [null, true]));
    this.shown = 0; // the speed on the dial, trails the real one so the needle moves smoothly
  }

  static SIZE = 240;
  static MAX = 140; // km/h on the dial
  static FROM = Math.PI * 0.75;
  static SWEEP = Math.PI * 1.5;
  static FONT = 'system-ui, "Segoe UI", sans-serif';

  static #at(speed) {
    return Dashboard.FROM + (Math.min(Math.max(speed, 0), Dashboard.MAX) / Dashboard.MAX) * Dashboard.SWEEP;
  }

  static #color(speed) {
    return speed < 55 ? "#3ddc84" : speed < 100 ? "#ffc21a" : "#ff4d4d";
  }

  update(seconds = 1 / 60) {
    const car = this.car;
    const kmh = Math.abs(isNaN(car.speed) ? 0 : car.speed) * 36;
    this.shown += (kmh - this.shown) * (1 - 0.85 ** (seconds * 60)); // as fast on any screen
    const scale = this.canvas.width / Dashboard.SIZE;

    // the face never changes, so paint it once per size
    if (!this.face || this.face.width != this.canvas.width) this.face = this.#paintFace(scale);

    // nothing on it changed since the last frame: leave it as it is
    const { eyes, controls: c } = car;
    const stop = eyes.nearest("stop");
    const look = [
      this.canvas.width, Math.round(this.shown * 8), eyes.lightColor, !!stop, eyes.stopped, stop ? eyes.stood : 0, eyes.limit,
      c.forward, c.left, c.reverse, c.right, car.signal && Car.blink() ? car.signal : "",
    ].join();
    if (look == this.look && !this.canvas.empty) return;
    this.look = look;
    this.canvas.empty = false;

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.face, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, this.canvas.width / 2, this.canvas.height / 2);

    this.#drawSpeed(ctx);
    this.#drawSigns(ctx);
    this.#drawPedals(ctx);
    this.#drawIndicators(ctx);
    this.#drawLimit(ctx);
  }

  #paintFace(scale) {
    const face = document.createElement("canvas");
    face.width = face.height = this.canvas.width;
    const ctx = face.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, face.width / 2, face.height / 2);

    const glass = ctx.createRadialGradient(0, -50, 10, 0, 0, 118);
    glass.addColorStop(0, "rgba(44, 46, 52, 0.96)");
    glass.addColorStop(1, "rgba(14, 15, 18, 0.96)");
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.arc(0, 0, 116, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // empty track
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, 101, Dashboard.FROM, Dashboard.FROM + Dashboard.SWEEP);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let v = 0; v <= Dashboard.MAX; v += 10) {
      const a = Dashboard.#at(v);
      const major = v % 20 == 0;
      ctx.strokeStyle = major ? "#fff" : "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = major ? 2.5 : 1.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 91, Math.sin(a) * 91);
      ctx.lineTo(Math.cos(a) * (major ? 82 : 86), Math.sin(a) * (major ? 82 : 86));
      ctx.stroke();
      if (major) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
        ctx.font = `600 13px ${Dashboard.FONT}`;
        ctx.fillText(v, Math.cos(a) * 69, Math.sin(a) * 69);
      }
    }
    return face;
  }

  #drawSpeed(ctx) {
    const a = Dashboard.#at(this.shown);
    const color = Dashboard.#color(this.shown);

    if (this.shown > 0.5) {
      ctx.lineCap = "round";
      ctx.strokeStyle = color;
      ctx.lineWidth = 9;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(0, 0, 101, Dashboard.FROM, a);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // the needle only lives on the rim, so it never crosses the number
    ctx.strokeStyle = "#fff";
    ctx.lineCap = "round";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 80, Math.sin(a) * 80);
    ctx.lineTo(Math.cos(a) * 108, Math.sin(a) * 108);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#fff";
    ctx.font = `800 50px ${Dashboard.FONT}`;
    ctx.fillText(Math.round(this.shown), 0, 12);
    ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
    ctx.font = `600 13px ${Dashboard.FONT}`;
    ctx.fillText("km/h", 0, 28);
  }

  /* what the network sees: the traffic light and the stop sign ahead */
  #drawSigns(ctx) {
    const { eyes } = this.car;
    const light = eyes.lightColor;
    const stop = eyes.nearest("stop");
    const todo = !eyes.stopped;

    // traffic light
    const on = !!light;
    ctx.fillStyle = on ? "#000" : "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    ctx.roundRect(-45, 37, 38, 16, 8);
    ctx.fill();
    [
      ["#ff4d4d", light == "red"],
      ["#ffc21a", light == "yellow"],
      ["#3ddc84", light == "green"],
    ].forEach(([c, lit], i) => {
      ctx.fillStyle = lit ? c : "rgba(255, 255, 255, 0.13)";
      ctx.beginPath();
      ctx.arc(-37 + i * 11, 45, 4.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // stop sign: grey when there is none, red while it has to stop, green once it has
    const x = 26;
    const y = 45;
    const seen = !!stop;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      ctx.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
    }
    ctx.closePath();
    ctx.fillStyle = !seen ? "rgba(255, 255, 255, 0.1)" : todo ? "#d52b1e" : "#1e8a4c";
    ctx.fill();
    ctx.fillStyle = seen ? "#fff" : "rgba(255, 255, 255, 0.3)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `800 8px ${Dashboard.FONT}`;
    ctx.fillText(seen && !todo ? "GO" : "STOP", x, y + 0.5);
    // the second it stands still, ticking away
    if (seen && todo && eyes.stood) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 18, -Math.PI / 2, -Math.PI / 2 + (eyes.stood / SignSensor.STOP_FRAMES) * Math.PI * 2);
      ctx.stroke();
    }
  }

  // the speed limit it remembers: a small sign, and a mark on the dial
  #drawLimit(ctx) {
    const { limit } = this.car.eyes;
    const a = Dashboard.#at(limit);
    ctx.strokeStyle = "#ff4d4d";
    ctx.lineWidth = 4;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 95, Math.sin(a) * 95);
    ctx.lineTo(Math.cos(a) * 112, Math.sin(a) * 112);
    ctx.stroke();
    ctx.fillStyle = "#d52b1e";
    ctx.beginPath();
    ctx.arc(0, -47, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(0, -47, 9.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#111";
    ctx.font = `800 10px ${Dashboard.FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(limit, 0, -46.5);
  }

  #drawIndicators(ctx) {
    for (const [side, s] of [["left", -1], ["right", 1]]) {
      const lit = this.car.signal == side && Car.blink();
      ctx.fillStyle = lit ? "#3ddc84" : "rgba(255, 255, 255, 0.12)";
      ctx.shadowColor = "#3ddc84";
      ctx.shadowBlur = lit ? 12 : 0;
      ctx.beginPath();
      ctx.moveTo(s * 40, -46);
      ctx.lineTo(s * 28, -55);
      ctx.lineTo(s * 28, -50);
      ctx.lineTo(s * 17, -50);
      ctx.lineTo(s * 17, -42);
      ctx.lineTo(s * 28, -42);
      ctx.lineTo(s * 28, -37);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  /* what the network does: its outputs, in the gap at the bottom of the dial */
  #drawPedals(ctx) {
    const c = this.car.controls;
    const key = (x, y, turn, lit) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = lit ? "#ffc21a" : "rgba(255, 255, 255, 0.12)";
      ctx.beginPath();
      ctx.roundRect(-9, -9, 18, 18, 5);
      ctx.fill();
      ctx.rotate(turn);
      ctx.fillStyle = lit ? "#111" : "rgba(255, 255, 255, 0.45)";
      ctx.beginPath();
      ctx.moveTo(0, -4.5);
      ctx.lineTo(4.5, 3.5);
      ctx.lineTo(-4.5, 3.5);
      ctx.fill();
      ctx.restore();
    };
    key(0, 71, 0, c.forward);
    key(-21, 92, -Math.PI / 2, c.left);
    key(0, 92, Math.PI, c.reverse);
    key(21, 92, Math.PI / 2, c.right);
  }
}
