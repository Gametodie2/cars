/* The sound of the town, made on the spot (Web Audio, no sound files): a low hum of traffic, the
   engines of the cars nearest to where you look (left or right, as they are on screen), a horn now
   and then, rain, and birds by day. Zoomed in it is loud and close, zoomed out it fades.
   Browsers only play sound once you have clicked, tapped or pressed a key: so it starts then, if
   you want it (`want`, on unless you switched it off).
   Everything you hear sits above ~120 Hz as well: laptop and phone speakers hardly play anything
   lower, and a town that only rumbles is a silent town there. */
class CitySound {
  static VOICES = 4; // engines you hear at once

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

  #noise(seconds, brown) {
    const { ctx } = this;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = brown ? (last + 0.02 * white) / 1.02 : white;
      data[i] = brown ? last * 3.5 : white;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    return src;
  }

  #start() {
    // an iPhone plays web sound with the silent switch on only when the page asks for it
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch {}
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    // everything through a compressor: louder on small speakers, never too loud
    const squeeze = ctx.createDynamicsCompressor();
    squeeze.threshold.value = -24;
    squeeze.ratio.value = 4;
    squeeze.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 1.4;
    this.master.connect(squeeze);
    // the town far away: a low rumble, and the roar of tyres on the road you hear on any speaker
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    this.hum.connect(this.master);
    const rumble = this.#noise(4, true);
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 380;
    rumble.connect(low).connect(this.hum);
    rumble.start();
    const roar = this.#noise(3, false);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 650;
    band.Q.value = 0.7;
    const roarGain = ctx.createGain();
    roarGain.gain.value = 0.35;
    roar.connect(band).connect(roarGain).connect(this.hum);
    roar.start();
    // rain: hiss
    const rain = this.#noise(3, false);
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 2600;
    rainFilter.Q.value = 0.4;
    this.rain = ctx.createGain();
    this.rain.gain.value = 0;
    rain.connect(rainFilter).connect(this.rain).connect(this.master);
    rain.start();
    // engines: a low buzz each, that goes up with the speed
    this.voices = Array.from({ length: CitySound.VOICES }, () => {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      const sub = ctx.createOscillator();
      sub.type = "triangle";
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 260;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(pan).connect(this.master);
      osc.start();
      sub.start();
      return { osc, sub, filter, gain, pan };
    });
    this.nextBird = 2;
  }

  #at(param, value, smooth = 0.15) {
    param.setTargetAtTime(value, this.ctx.currentTime, smooth);
  }

  // a horn: two notes at once, short
  honk(pan = 0, loud = 1) {
    if (!this.on || !this.ctx) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    out.connect(panner).connect(this.master);
    const long = 0.18 + Math.random() * 0.3;
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.11 * loud, t + 0.02);
    out.gain.setValueAtTime(0.11 * loud, t + long);
    out.gain.linearRampToValueAtTime(0, t + long + 0.05);
    for (const f of [392, 494]) {
      const o = ctx.createOscillator();
      o.type = "square";
      o.frequency.value = f * (0.9 + Math.random() * 0.2);
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = 1800;
      o.connect(lp).connect(out);
      o.start(t);
      o.stop(t + long + 0.1);
    }
  }

  // a crash: a thud and some glass
  crash(pan = 0, loud = 1) {
    if (!this.on || !this.ctx) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const src = this.#noise(1, false);
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = 900;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(lp).connect(g).connect(panner).connect(this.master);
    g.gain.setValueAtTime(0.5 * loud, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    src.start(t);
    src.stop(t + 0.7);
  }

  #bird() {
    const { ctx } = this;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 2 - 1;
    o.connect(g).connect(p).connect(this.master);
    const base = 2600 + Math.random() * 1800;
    for (let k = 0; k < 3; k++) {
      const s = t + k * 0.13;
      o.frequency.setValueAtTime(base, s);
      o.frequency.exponentialRampToValueAtTime(base * 1.4, s + 0.08);
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.025, s + 0.02);
      g.gain.linearRampToValueAtTime(0, s + 0.1);
    }
    o.start(t);
    o.stop(t + 0.45);
  }

  /* every frame: `eye` where the camera is, `zoom` how far out (1 close .. 6 far), `width` of the
     view in world px, the cars, and how much rain and daylight there is */
  update(seconds, { eye, zoom, width, cars, rain, day }) {
    if (!this.on || !this.ctx) return;
    const near = Math.max(0, Math.min(1, 1.6 - zoom * 0.35)); // zoomed in: louder
    const close = cars
      .map((c) => ({ c, d: Math.hypot(c.x - eye.x, c.y - eye.y) }))
      .filter((o) => o.d < width * 0.8)
      .sort((a, b) => a.d - b.d);
    this.#at(this.hum.gain, 0.12 + 0.25 * Math.min(1, close.length / 8) * (0.4 + near * 0.6));
    this.#at(this.rain.gain, 0.22 * rain);
    this.voices.forEach((v, i) => {
      const o = close[i];
      if (!o) return this.#at(v.gain.gain, 0);
      const speed = Math.abs(o.c.speed || 0);
      const loud = (0.05 + speed * 0.018) * Math.max(0, 1 - o.d / (width * 0.8)) * (0.3 + near * 0.7) * (o.c.truck || o.c.bus ? 1.5 : 1);
      this.#at(v.gain.gain, loud);
      // the engine's note goes up with the speed; its overtones (let through up to ~1 kHz) are
      // what a small speaker plays
      const heavy = o.c.truck || o.c.bus;
      this.#at(v.osc.frequency, (heavy ? 55 : 75) + speed * 32);
      this.#at(v.sub.frequency, ((heavy ? 55 : 75) + speed * 32) / 2);
      this.#at(v.filter.frequency, 550 + speed * 260);
      this.#at(v.pan.pan, Math.max(-1, Math.min(1, (o.c.x - eye.x) / (width / 2))), 0.1);
    });
    // a siren: the nearest emergency vehicle with its siren on, two tones going up and down
    const siren = close.find((o) => o.c.emergency && o.c.emergency.siren && !o.c.damaged);
    if (siren && !this.siren) {
      const o = this.ctx.createOscillator();
      o.type = "triangle";
      const g = this.ctx.createGain();
      g.gain.value = 0;
      const p = this.ctx.createStereoPanner();
      o.connect(g).connect(p).connect(this.master);
      o.start();
      this.siren = { o, g, p, t: 0 };
    }
    if (this.siren) {
      const s = this.siren;
      s.t += seconds;
      const loud = siren ? 0.07 * Math.max(0, 1 - siren.d / (width * 0.8)) * (0.4 + near * 0.6) : 0;
      this.#at(s.g.gain, loud, 0.3);
      if (siren) {
        const police = siren.c.emergency.kind == "police";
        const f = police ? 700 + 350 * (0.5 + 0.5 * Math.sin(s.t * 5)) : Math.floor(s.t / 0.6) % 2 ? 660 : 880;
        this.#at(s.o.frequency, f, 0.03);
        this.#at(s.p.pan, Math.max(-1, Math.min(1, (siren.c.x - eye.x) / (width / 2))), 0.1);
      }
    }
    // a horn when somebody has been stuck behind another car for a while, near you
    for (const { c, d } of close.slice(0, 8)) {
      if (c.still == 400 && c.eyes && c.eyes.carHit && Math.random() < 0.5) this.honk((c.x - eye.x) / (width / 2), Math.max(0.2, 1 - d / width) * near);
      if (c.damaged && !c.heard) {
        c.heard = true;
        this.crash((c.x - eye.x) / (width / 2), Math.max(0.2, 1 - d / width));
      }
    }
    if (day > 0.5 && rain < 0.3 && (this.nextBird -= seconds) < 0) {
      this.nextBird = 3 + Math.random() * 9;
      if (near > 0.2) this.#bird();
    }
  }
}
