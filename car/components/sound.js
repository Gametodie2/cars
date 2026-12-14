/* The sound of the town, made on the spot (Web Audio, no sound files).

   What you hear, from far to near:
   - the town far away: a soft wash of traffic that swells now and then, as cars go by somewhere
   - the cars near the camera: tyres on the road. Each one has its own voice: louder as it comes
     closer, left or right as it is on screen, and a little higher coming at you than going away
     (Doppler), so a car goes "whoosh" past
   - the car you follow or drive: its engine, through the gears, louder when it speeds up
   - horns, sirens (two tones for the ambulance and the fire engine, a wail for the police), crashes
   - by day birds, at night crickets, rain when it rains
   Everything goes through a small room (a reverb) and a gentle compressor.

   Browsers only play sound once you have clicked, tapped or pressed a key: so it starts then, if
   you want it (`want`, on unless you switched it off). Phone and laptop speakers play hardly
   anything under ~150 Hz: every sound here has most of its body above that. */
class CitySound {
  static VOICES = 6; // cars you hear up close at once

  constructor(want = true) {
    this.want = want;
    this.on = false;
    this.ctx = null;
  }

  // call from a click, tap or key: starts the sound if wanted, or wakes it up again
  wake() {
    if (!this.want) return;
    if (!this.ctx) this.#start();
    if (this.ctx.state != "running") this.ctx.resume();
    this.on = true;
  }

  // must be called from a click; returns whether you want sound now
  toggle() {
    this.want = !this.want;
    if (this.want) this.wake();
    else {
      this.on = false;
      if (this.ctx) this.ctx.suspend();
    }
    return this.want;
  }

  /* ---- building blocks ---- */

  // pink noise: softer than white, like wind or a far road; one buffer, played from anywhere in it
  #pinkBuffer(seconds) {
    const { ctx } = this;
    const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let [b0, b1, b2, b3, b4, b5, b6] = [0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < data.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    return buffer;
  }

  #noise(rate = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.pink;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(0, Math.random() * this.pink.duration);
    return src;
  }

  #filter(type, frequency, Q = 0.7, gain = 0) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = Q;
    f.gain.value = gain;
    return f;
  }

  #gain(value = 0) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return g;
  }

  // a room: a short tail of noise that dies away
  #room(seconds = 1.8) {
    const { ctx } = this;
    const n = ctx.sampleRate * seconds;
    const ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        low += 0.25 * (Math.random() * 2 - 1 - low); // a bit dull: outdoors, walls far away
        d[i] = low * Math.pow(1 - t, 3.2) * (i < ctx.sampleRate * 0.012 ? i / (ctx.sampleRate * 0.012) : 1);
      }
    }
    const c = ctx.createConvolver();
    c.buffer = ir;
    return c;
  }

  // a soft curve that rounds the tops: adds overtones, so an engine has body on a small speaker
  static #curve(k) {
    const c = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      c[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return c;
  }

  #start() {
    // an iPhone plays web sound with the silent switch on only when the page asks for it
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch {}
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.pink = this.#pinkBuffer(6);

    // the end of the line: a gentle compressor, so small speakers get enough and nothing is harsh
    const squeeze = ctx.createDynamicsCompressor();
    squeeze.threshold.value = -20;
    squeeze.knee.value = 12;
    squeeze.ratio.value = 3;
    squeeze.attack.value = 0.01;
    squeeze.release.value = 0.25;
    squeeze.connect(ctx.destination);
    this.master = this.#gain(2);
    this.master.connect(squeeze);
    // everything goes to `dry`; some of it also through the room
    this.dry = this.#gain(1);
    this.dry.connect(this.master);
    const room = this.#room();
    this.wet = this.#gain(0.22);
    this.dry.connect(this.wet).connect(room).connect(this.master);

    // the town far away: pink noise, no deep rumble and no hiss, that swells as cars go by
    this.far = this.#gain(0);
    this.#noise().connect(this.#filter("highpass", 140)).connect(this.#filter("lowpass", 1100)).connect(this.far).connect(this.dry);
    this.swell = this.#gain(0);
    this.#noise(0.8).connect(this.#filter("bandpass", 420, 0.9)).connect(this.swell).connect(this.dry);
    this.nextSwell = 0;

    // rain: a soft hiss and drops
    this.rain = this.#gain(0);
    this.#noise(1.3).connect(this.#filter("highpass", 900)).connect(this.#filter("lowpass", 7000)).connect(this.rain).connect(this.dry);
    this.nextDrop = 0;

    // the cars near you: tyres on the road
    this.voices = Array.from({ length: CitySound.VOICES }, () => {
      const src = this.#noise();
      const band = this.#filter("bandpass", 500, 0.9);
      const air = this.#filter("highshelf", 2500, 0.7, -6);
      const gain = this.#gain(0);
      const pan = ctx.createStereoPanner();
      src.connect(band).connect(air).connect(gain).connect(pan).connect(this.dry);
      return { src, band, gain, pan, car: null, freeAt: 0 };
    });

    // the engine of the car you are with
    this.engine = this.#makeEngine();

    this.nextBird = 2;
    this.nextCricket = 0;
    this.last = { x: 0, y: 0 };
  }

  /* an engine: a few waves at the firing rate and its overtones, rounded off, through two
     resonances (the "body" of the car) and a filter that opens when you give gas; and the
     intake, a breath of noise that also comes with the gas */
  #makeEngine() {
    const { ctx } = this;
    const out = this.#gain(0);
    const shape = ctx.createWaveShaper();
    shape.curve = CitySound.#curve(2.2);
    shape.oversample = "2x";
    const mix = this.#gain(0.35);
    const oscs = [
      { type: "sawtooth", mul: 1, gain: 0.6 },
      { type: "sawtooth", mul: 2.01, gain: 0.35 },
      { type: "square", mul: 0.5, gain: 0.25 }, // the lope of a four-cylinder
      { type: "triangle", mul: 3, gain: 0.15 },
    ].map(({ type, mul, gain }) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = this.#gain(gain);
      o.connect(g).connect(mix);
      o.start();
      return { o, mul };
    });
    const body1 = this.#filter("peaking", 220, 1.4, 7);
    const body2 = this.#filter("peaking", 750, 1.8, 5);
    const tone = this.#filter("lowpass", 900, 0.8);
    const cut = this.#filter("highpass", 110, 0.7);
    mix.connect(shape).connect(body1).connect(body2).connect(tone).connect(cut).connect(out);
    const breath = this.#gain(0);
    const intake = this.#filter("bandpass", 600, 1.2);
    this.#noise().connect(intake).connect(breath).connect(out);
    out.connect(this.dry);
    return { out, oscs, tone, intake, breath, rpm: 850, gear: 1, gas: 0, last: null, lastSpeed: 0, shiftUntil: 0 };
  }

  #at(param, value, smooth = 0.12) {
    param.setTargetAtTime(value, this.ctx.currentTime, smooth);
  }

  #pan(x) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, x));
    return p;
  }

  /* ---- things that happen ---- */

  // a horn: two notes a third apart, a bit brassy
  honk(pan = 0, loud = 1) {
    if (!this.on || !this.ctx) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const out = this.#gain(0);
    const band = this.#filter("bandpass", 1100, 0.8);
    const shape = ctx.createWaveShaper();
    shape.curve = CitySound.#curve(3);
    out.connect(this.#pan(pan)).connect(this.dry);
    band.connect(shape).connect(out);
    const long = 0.16 + Math.random() * 0.35;
    const twice = Math.random() < 0.3;
    const peak = 0.13 * loud;
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(peak, t + 0.015);
    if (twice) {
      out.gain.setValueAtTime(peak, t + 0.12);
      out.gain.linearRampToValueAtTime(0, t + 0.14);
      out.gain.setValueAtTime(0, t + 0.22);
      out.gain.linearRampToValueAtTime(peak, t + 0.235);
    }
    const end = t + (twice ? 0.22 : 0) + long;
    out.gain.setValueAtTime(peak, end);
    out.gain.linearRampToValueAtTime(0, end + 0.04);
    const base = 400 + Math.random() * 80;
    for (const f of [base, base * 1.26]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.connect(band);
      o.start(t);
      o.stop(end + 0.1);
    }
  }

  // a crash: a thump, crumpling metal, and glass
  crash(pan = 0, loud = 1) {
    if (!this.on || !this.ctx) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const out = this.#gain(0.9 * loud);
    out.connect(this.#pan(pan)).connect(this.dry);
    // the thump
    const thump = ctx.createOscillator();
    thump.frequency.setValueAtTime(160, t);
    thump.frequency.exponentialRampToValueAtTime(45, t + 0.25);
    const tg = this.#gain(0);
    tg.gain.setValueAtTime(0.7, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    thump.connect(tg).connect(out);
    thump.start(t);
    thump.stop(t + 0.4);
    // the crunch: noise, dark, fast down
    const crunch = this.#noise(0.7);
    const cg = this.#gain(0);
    cg.gain.setValueAtTime(0.6, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    crunch.connect(this.#filter("bandpass", 900, 0.6)).connect(cg).connect(out);
    crunch.stop(t + 0.6);
    // the metal: a few tones that do not fit together, ringing a moment
    for (let k = 0; k < 4; k++) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = 300 + Math.random() * 1400;
      const g = this.#gain(0);
      g.gain.setValueAtTime(0.06, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3 + Math.random() * 0.5);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.9);
    }
    // the glass: little bright ticks, falling a moment later
    for (let k = 0; k < 9; k++) {
      const s = t + 0.08 + Math.random() * 0.45;
      const o = ctx.createOscillator();
      o.frequency.value = 3000 + Math.random() * 4000;
      const g = this.#gain(0);
      g.gain.setValueAtTime(0.035, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.07);
      o.connect(g).connect(out);
      o.start(s);
      o.stop(s + 0.1);
    }
  }

  // a bird: one of a few songs, somewhere left or right
  #bird() {
    const { ctx } = this;
    const t = ctx.currentTime;
    const out = this.#gain(0.5);
    out.connect(this.#pan(Math.random() * 1.6 - 0.8)).connect(this.dry);
    const o = ctx.createOscillator();
    const g = this.#gain(0);
    o.connect(g).connect(out);
    const base = 2400 + Math.random() * 1600;
    const song = Math.floor(Math.random() * 4);
    let end = t;
    const note = (s, f0, f1, len, loud = 0.05) => {
      o.frequency.setValueAtTime(f0, s);
      o.frequency.exponentialRampToValueAtTime(f1, s + len);
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(loud, s + Math.min(0.015, len / 3));
      g.gain.linearRampToValueAtTime(0, s + len);
      end = Math.max(end, s + len);
    };
    if (song == 0) {
      // a trill
      const n = 6 + Math.floor(Math.random() * 6);
      for (let k = 0; k < n; k++) note(t + k * 0.055, base, base * 1.15, 0.04, 0.04);
    } else if (song == 1) {
      // two whistles, down
      note(t, base * 1.1, base * 0.95, 0.22);
      note(t + 0.32, base * 0.9, base * 0.75, 0.28);
    } else if (song == 2) {
      // chirps going up
      for (let k = 0; k < 3; k++) note(t + k * 0.14, base * (1 + k * 0.08), base * (1.35 + k * 0.08), 0.08);
    } else {
      // a little phrase
      const steps = [1, 1.25, 1.12, 1.5, 1.33];
      steps.forEach((m, k) => note(t + k * 0.11, base * m, base * m * 1.04, 0.09, 0.035));
    }
    o.start(t);
    o.stop(end + 0.05);
  }

  // crickets: a fast, bright pulse in bursts
  #cricket() {
    const { ctx } = this;
    const t = ctx.currentTime;
    const out = this.#gain(0);
    out.connect(this.#pan(Math.random() * 1.6 - 0.8)).connect(this.dry);
    const o = ctx.createOscillator();
    o.frequency.value = 4200 + Math.random() * 900;
    o.connect(out);
    const bursts = 2 + Math.floor(Math.random() * 3);
    for (let b = 0; b < bursts; b++) {
      const s = t + b * 0.45;
      for (let k = 0; k < 5; k++) {
        const p = s + k * 0.035;
        out.gain.setValueAtTime(0, p);
        out.gain.linearRampToValueAtTime(0.012, p + 0.008);
        out.gain.linearRampToValueAtTime(0, p + 0.025);
      }
    }
    o.start(t);
    o.stop(t + bursts * 0.45 + 0.1);
  }

  // a raindrop on something: a tiny tick
  #drop(loud) {
    const { ctx } = this;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(1800 + Math.random() * 2500, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.03);
    const g = this.#gain(0);
    g.gain.setValueAtTime(0.02 * loud, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.04);
    o.connect(g).connect(this.#pan(Math.random() * 2 - 1)).connect(this.dry);
    o.start(t);
    o.stop(t + 0.05);
  }

  // the siren, made the first time one is near
  #makeSiren() {
    const { ctx } = this;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    const o2 = ctx.createOscillator();
    o2.type = "square";
    const g2 = this.#gain(0.3);
    const tone = this.#filter("lowpass", 2400, 0.7);
    const body = this.#filter("peaking", 1200, 1, 4);
    const g = this.#gain(0);
    const p = ctx.createStereoPanner();
    o.connect(tone);
    o2.connect(g2).connect(tone);
    tone.connect(body).connect(g).connect(p).connect(this.dry);
    o.start();
    o2.start();
    return { o, o2, g, p, t: 0 };
  }

  /* ---- every frame ----
     `eye` where the camera is, `zoom` how far out (1 close .. 6 far), `width` of the view in world
     px, the cars, the car you are with (`follow`, or null), whether time stands still, and how
     much rain and daylight there is */
  update(seconds, { eye, zoom, width, cars, rain, day, follow = null, paused = false }) {
    if (!this.on || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dt = Math.max(1 / 240, Math.min(0.1, seconds || 1 / 60));
    // how the camera moves, for the Doppler shift (world px per frame, like a car's speed)
    const ev = { x: (eye.x - this.last.x) / (dt * 60), y: (eye.y - this.last.y) / (dt * 60) };
    const jump = Math.hypot(ev.x, ev.y) > 40; // a new place: no Doppler from that
    this.last = { x: eye.x, y: eye.y };
    // the listener hangs above the town: higher when zoomed out
    const height = 70 * zoom;
    const hear = (d) => 1 / (1 + (d * d + height * height) / (170 * 170));
    const panOf = (x) => Math.max(-0.9, Math.min(0.9, ((x - eye.x) / (width / 2)) * 0.9));
    const still = paused;

    // what moves near you
    const around = [];
    let busy = 0;
    for (const c of cars) {
      if (c.damaged) continue;
      const d = Math.hypot(c.x - eye.x, c.y - eye.y);
      const speed = Math.abs(c.speed || 0);
      if (d < width * 1.5 && speed > 0.2) busy += speed / 3;
      if (c != follow && d < width * 0.9 && speed > 0.3) around.push({ c, d, speed });
    }
    around.sort((a, b) => a.d - b.d);

    // the town far away
    const farLoud = still ? 0 : Math.min(1, busy / 14) * 0.16 + 0.03;
    this.#at(this.far.gain, farLoud, 0.6);
    if ((this.nextSwell -= dt) < 0 && !still) {
      // a car going by somewhere: a slow swell and back
      this.nextSwell = 1.5 + (Math.random() * 4) / Math.max(0.3, Math.min(2, busy / 6));
      const g = this.swell.gain;
      const top = (0.05 + Math.random() * 0.08) * Math.min(1, 0.3 + busy / 10);
      g.cancelScheduledValues(now);
      g.setTargetAtTime(top, now, 0.7);
      g.setTargetAtTime(0, now + 1.2 + Math.random(), 0.9);
    }
    this.#at(this.rain.gain, 0.2 * rain, 0.8);
    if (rain > 0.1 && (this.nextDrop -= dt) < 0) {
      this.nextDrop = (0.02 + Math.random() * 0.12) / rain;
      this.#drop(Math.min(1, rain) * (0.4 + Math.random() * 0.6));
    }

    // the cars up close: keep a voice on the same car as long as it is near, so it does not jump
    const wanted = new Set(still ? [] : around.slice(0, CitySound.VOICES).map((o) => o.c));
    for (const v of this.voices) {
      if (v.car && !wanted.has(v.car)) {
        v.car = null;
        v.freeAt = now + 0.35;
        this.#at(v.gain.gain, 0, 0.08);
      }
    }
    for (const c of wanted) {
      if (this.voices.some((v) => v.car == c)) continue;
      const v = this.voices.find((v) => !v.car && v.freeAt <= now);
      if (!v) break;
      v.car = c;
      v.pan.pan.setValueAtTime(panOf(c.x), now); // start where it is
    }
    for (const v of this.voices) {
      if (!v.car) continue;
      const o = around.find((x) => x.c == v.car);
      if (!o) continue;
      const { c, d, speed } = o;
      const heading = { x: -Math.sin(c.angle), y: -Math.cos(c.angle) };
      const to = { x: (c.x - eye.x) / (d || 1), y: (c.y - eye.y) / (d || 1) };
      // positive: going away. Sound is "slow" here (12 px a frame), so you hear it well
      const away = jump ? 0 : (heading.x * c.speed - ev.x) * to.x + (heading.y * c.speed - ev.y) * to.y;
      const shift = Math.max(0.7, Math.min(1.4, 12 / (12 + away)));
      const heavy = c.truck || c.bus;
      const loud = Math.min(1, (speed / 3.2) ** 1.4) * hear(d) * (heavy ? 0.55 : 0.4);
      this.#at(v.gain.gain, loud, 0.06);
      this.#at(v.band.frequency, (heavy ? 260 : 380 + speed * 95) * shift, 0.06);
      v.src.playbackRate.setTargetAtTime(shift * (heavy ? 0.7 : 1), now, 0.06);
      this.#at(v.pan.pan, panOf(c.x), 0.06);
    }

    // the engine of the car you are with
    this.#runEngine(dt, follow, still, zoom);

    // a siren: the nearest emergency vehicle with its siren on
    const siren = still
      ? null
      : cars
          .filter((c) => c.emergency && c.emergency.siren && !c.damaged)
          .map((c) => ({ c, d: Math.hypot(c.x - eye.x, c.y - eye.y) }))
          .filter((o) => o.d < width * 1.4)
          .sort((a, b) => a.d - b.d)[0];
    if (siren && !this.siren) this.siren = this.#makeSiren();
    if (this.siren) {
      const s = this.siren;
      s.t += dt;
      const loud = siren ? 0.16 * (0.25 + 0.75 * hear(siren.d)) : 0;
      this.#at(s.g.gain, loud, 0.25);
      if (siren) {
        const c = siren.c;
        const heading = { x: -Math.sin(c.angle), y: -Math.cos(c.angle) };
        const d = siren.d || 1;
        const away = jump ? 0 : (heading.x * c.speed - ev.x) * ((c.x - eye.x) / d) + (heading.y * c.speed - ev.y) * ((c.y - eye.y) / d);
        const shift = Math.max(0.8, Math.min(1.25, 14 / (14 + away)));
        const kind = c.emergency.kind;
        // a wail going up and down for the police, high-low for the others
        const f = kind == "police" ? 650 + 650 * (0.5 - 0.5 * Math.cos(s.t * 1.6)) : Math.floor(s.t / 0.65) % 2 ? 435 : 580;
        this.#at(s.o.frequency, f * shift, kind == "police" ? 0.05 : 0.012);
        this.#at(s.o2.frequency, f * shift * 1.002, kind == "police" ? 0.05 : 0.012);
        this.#at(s.p.pan, panOf(c.x), 0.1);
      }
    }

    // a horn when somebody has been stuck behind another car for a while, near you; and crashes
    if (!still) {
      for (const { c, d } of around.slice(0, 10)) {
        if (c.still == 400 && c.eyes && c.eyes.carHit && Math.random() < 0.5) this.honk(panOf(c.x), Math.max(0.25, hear(d) * 1.6));
      }
      for (const c of cars) {
        if (!c.damaged || c.heard) continue;
        c.heard = true;
        const d = Math.hypot(c.x - eye.x, c.y - eye.y);
        if (d < width) this.crash(panOf(c.x), Math.max(0.2, hear(d) * 1.5));
      }
    }

    // birds by day, crickets at night: only when you are close enough to the ground
    const ground = Math.max(0, Math.min(1, 1.5 - zoom * 0.3));
    if (day > 0.5 && rain < 0.3 && (this.nextBird -= dt) < 0) {
      this.nextBird = 2 + Math.random() * 7;
      if (ground > 0.2 && !still) this.#bird();
    }
    if (day < 0.35 && rain < 0.3 && (this.nextCricket -= dt) < 0) {
      this.nextCricket = 0.6 + Math.random() * 2.5;
      if (ground > 0.2 && !still) this.#cricket();
    }
  }

  /* the engine: from the speed a gear and the revs; the gas from how fast the speed goes up */
  #runEngine(dt, car, still, zoom) {
    const e = this.engine;
    const on = car && !still && !car.damaged && car.speed !== undefined;
    if (!on || e.last != car) {
      e.last = car;
      e.lastSpeed = on ? Math.abs(car.speed) : 0;
    }
    if (!on) return this.#at(e.out.gain, 0, 0.2);
    const heavy = car.truck || car.bus;
    const speed = Math.abs(car.speed);
    const kmh = speed * 36;
    // gas: the speed going up, and a little to keep a steady speed
    const up = (speed - e.lastSpeed) / dt;
    e.lastSpeed = speed;
    const gas = Math.max(0, Math.min(1, up * 1.4 + (speed > 0.3 ? 0.15 : 0)));
    e.gas += (gas - e.gas) * Math.min(1, dt * 6);
    // gears: change up near the top of each, down near the bottom of the one below
    const tops = heavy ? [18, 32, 48, 66, 90, 200] : [22, 42, 66, 92, 125, 300];
    while (e.gear < tops.length && kmh > tops[e.gear - 1] + 2) e.gear++, (e.shiftUntil = this.ctx.currentTime + 0.18);
    while (e.gear > 1 && kmh < tops[e.gear - 2] * 0.72) e.gear--;
    const lo = e.gear > 1 ? tops[e.gear - 2] * 0.72 : 0;
    const hi = tops[e.gear - 1];
    const idle = heavy ? 600 : 850;
    const top = heavy ? 2200 : 4800;
    let rpm = idle + (top * 0.85 - idle) * Math.max(0, Math.min(1, (kmh - lo) / (hi - lo || 1)));
    if (e.gear == 1) rpm = idle + (top * 0.8 - idle) * Math.min(1, kmh / hi);
    if (this.ctx.currentTime < e.shiftUntil) rpm *= 0.92; // the clutch, a moment
    e.rpm += (rpm - e.rpm) * Math.min(1, dt * 7);
    // a four-cylinder fires twice a turn; a six-cylinder diesel three times
    const fire = (e.rpm / 60) * (heavy ? 3 : 2);
    for (const { o, mul } of e.oscs) this.#at(o.frequency, fire * mul, 0.03);
    this.#at(e.tone.frequency, (heavy ? 500 : 700) + e.gas * 1600 + e.rpm * 0.15, 0.05);
    this.#at(e.intake.frequency, Math.min(3000, fire * 4), 0.05);
    this.#at(e.breath.gain, 0.05 + e.gas * 0.25, 0.08);
    const near = Math.max(0.15, Math.min(1, 1.4 - zoom * 0.3));
    this.#at(e.out.gain, (0.05 + e.gas * 0.09 + (e.rpm / top) * 0.04) * near * (heavy ? 1.3 : 1), 0.08);
  }
}
