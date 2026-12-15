/* The car's neural network in a small panel: what it senses on the left, what it does on the
   right. Bright lines carry a signal right now: amber pushes the next neuron on, blue holds it back. */
class BrainPanel {
  static INPUTS = ["Road ahead", "Road right", "Speed", "Red light", "Yellow light", "Green light", "Stop sign", "Car ahead", "Give way", "Limit 30", "Limit 50", "Limit 70", "Person", "Motorway", "Arrow left", "Arrow ahead", "Arrow right", "Must go left", "Must go ahead", "Must go right", "Depot / stop"];
  static OUTPUTS = ["Gas", "Left", "Right", "Brake", "Left lane", "Right lane"];
  static WIDTH = 330;
  static HEIGHT = 290;
  static ON = "255, 196, 84";
  static OFF = "92, 160, 255";

  constructor(panel, open) {
    this.panel = panel;
    this.canvas = panel.querySelector("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.says = panel.querySelector("p");
    this.button = panel.querySelector("button");
    this.button.addEventListener("click", () => this.show(panel.classList.contains("closed")));
    window.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() == "b" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) this.show(panel.classList.contains("closed"));
    });
    this.glow = new Map(); // neurons light up and fade out instead of flickering
    this.show(open);
  }

  show(open) {
    this.panel.classList.toggle("closed", !open);
    this.button.setAttribute("aria-expanded", open);
  }

  static says(car) {
    return BrainPanel.#sees(car);
  }

  // one line about what is going on
  static #sees(car) {
    if (car instanceof Person) {
      if (car.leader && !car.inside) return "Holding " + (car.leader.who.gender == "f" ? "mum's" : "dad's") + " hand";
      if (car.state == "kerb") return car.walking ? "Safe: starts to cross" : "Waiting for a car";
      return car.doing;
    }
    if (car == world.player) return "You are driving";
    if (car.emergency && car.emergency.siren) return car.emergency.passing ? "Siren on: passing the others" : "Siren on: on its way";
    if (car.yields) return "Making way for the " + Town.EMERGENCY[car.yields.emergency.kind].name.toLowerCase();
    const { eyes } = car;
    const ride = car.bus && car.nav.delivery;
    if (ride && ride.busy) return `Line ${ride.line.number} at ${ride.trips[0].depot.name}: people get on`;
    if (car.truck && car.nav.delivery.busy) return (car.nav.delivery.trips[0].load ? "Loading" : "Unloading") + " at depot " + car.nav.delivery.trips[0].depot.name;
    const light = eyes.nearest("light");
    const stop = eyes.nearest("stop");
    if (car.damaged) return car.handled ? "Crashed: waiting for help" : "Crashed";
    if (car.glide) return car.glide.free ? "Pulling out" : car.glide.t > 0 && car.purpose ? "Parking" : "Back to its lane";
    if (eyes.person) return "Sees someone crossing";
    if (light && light.color != "green") return `Sees a ${light.color} light`;
    if (stop) return eyes.stopped ? "Has stopped, may go on" : "Sees a stop sign";
    if (car.wait != null) return "Others go first";
    if (eyes.carHit) return "Car in front of it";
    if (car.nav.pass && car.nav.pass.on) return "Overtaking";
    if (ride && ride.trips[0]) return `Line ${ride.line.number} to ${ride.trips[0].depot.name}, ${ride.passengers} on board`;
    if (car.truck && car.nav.delivery.trips[0]) {
      const { depot, load } = car.nav.delivery.trips[0];
      return `${load ? "Going to load" : "Delivering"} at depot ${depot.name}`;
    }
    if (car.signal) return `Going ${car.signal}`;
    return light ? "Sees a green light" : car.purpose || "Open road";
  }

  #level(key, value, seconds) {
    const was = this.glow.get(key) || 0;
    const now = was + (value - was) * (1 - Math.exp(-seconds * 9));
    this.glow.set(key, now);
    return now;
  }

  draw(car, seconds) {
    if (this.panel.classList.contains("closed")) return;
    const says = BrainPanel.#sees(car);
    if (this.says.textContent != says) this.says.textContent = says;
    const person = car instanceof Person;
    const { WIDTH: W, HEIGHT: H, ON, OFF } = BrainPanel;
    const { INPUTS, OUTPUTS } = person ? Person : BrainPanel;
    if (this.owner != car) {
      this.owner = car;
      this.glow.clear();
      this.button.firstElementChild.textContent = `The ${person ? "pedestrian" : car.truck ? "truck" : car.bus ? "bus" : "car"}'s brain`;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width != W * dpr) {
      this.canvas.width = W * dpr;
      this.canvas.height = H * dpr;
    }
    const { ctx } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const levels = car.brain.levels;
    const start = person ? 108 : 88;
    const layers = [levels[0].inputs, ...levels.map((l) => l.outputs)].map((values, n, all) => {
      const x = lerp(start, W - (person ? 62 : 82), n / (all.length - 1));
      const few = n == all.length - 1;
      return values.map((v, i) => ({
        x,
        y: lerp(few ? 46 : 11, few ? H - 46 : H - 11, values.length == 1 ? 0.5 : i / (values.length - 1)),
        on: this.#level(n + ":" + i, Math.max(0, Math.min(1, Math.abs(v || 0))), seconds),
      }));
    });

    // the connections: all of them faint, those in use bright
    const curve = (a, b) => {
      const mid = (a.x + b.x) / 2;
      ctx.moveTo(a.x, a.y);
      ctx.bezierCurveTo(mid, a.y, mid, b.y, b.x, b.y);
    };
    const along = (a, b, t) => {
      const s = 1 - t;
      const mid = (a.x + b.x) / 2;
      const mix = (p, q, r, z) => s * s * s * p + 3 * s * s * t * q + 3 * s * t * t * r + t * t * t * z;
      return { x: mix(a.x, mid, mid, b.x), y: mix(a.y, a.y, b.y, b.y) };
    };
    ctx.lineWidth = 1;
    const time = performance.now() / 900;
    levels.forEach(({ weights }, n) => {
      const most = Math.max(...weights.flat().map(Math.abs)) || 1;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
      ctx.beginPath();
      for (const a of layers[n]) for (const b of layers[n + 1]) curve(a, b);
      ctx.stroke();
      layers[n].forEach((a, i) => {
        if (a.on < 0.03) return;
        layers[n + 1].forEach((b, j) => {
          const strength = (Math.abs(weights[i][j]) / most) ** 0.6 * a.on;
          if (strength < 0.12) return;
          const color = weights[i][j] > 0 ? ON : OFF;
          ctx.strokeStyle = `rgba(${color}, ${0.12 + strength * 0.55})`;
          ctx.lineWidth = 0.6 + strength * 1.4;
          ctx.beginPath();
          curve(a, b);
          ctx.stroke();
          if (strength < 0.35) return;
          const p = along(a, b, (time + i * 0.37 + j * 0.21) % 1);
          ctx.fillStyle = `rgba(${color}, 0.95)`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1.7, 0, 7);
          ctx.fill();
        });
      });
    });

    // the neurons
    layers.forEach((layer, n) => {
      const last = n == layers.length - 1;
      layer.forEach((p, i) => {
        const r = last ? 8 : 4;
        if (p.on > 0.05) {
          ctx.fillStyle = `rgba(${ON}, ${0.22 * p.on})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 2.1, 0, 7);
          ctx.fill();
        }
        ctx.fillStyle = "#23262e";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = `rgba(${ON}, ${p.on})`;
        ctx.fill();
        const name = last ? OUTPUTS[i] : n == 0 ? INPUTS[i] : null;
        if (!name) return;
        ctx.font = `${last ? 600 : 500} ${last ? 12 : 11}px system-ui, sans-serif`;
        ctx.textBaseline = "middle";
        ctx.textAlign = last ? "left" : "right";
        ctx.fillStyle = `rgba(255, 255, 255, ${0.55 + 0.45 * p.on})`;
        ctx.fillText(name, last ? p.x + 15 : p.x - 10, p.y + 0.5);
      });
    });
  }
}
