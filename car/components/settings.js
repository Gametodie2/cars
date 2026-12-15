/* The settings: graphics (Auto, Low, Medium, High), weather and sound. Kept in the browser, so they
   are the same next time. "Auto" starts high and steps down by itself when the screen can't keep up,
   so a slower computer still gets a smooth picture; and up again when there is room. */
class Settings {
  static PRESETS = {
    // resolution (canvas pixels per screen pixel, at most), shadows, detail of trees and houses,
    // lit windows at night, clouds and birds, how blurry the light at night may be, raindrops, and
    // how many cars and people there are.
    low: { dpr: 0.75, shadows: false, detail: 0, windows: false, sky: false, light: 5, rain: 120, cars: 16, people: 45 },
    medium: { dpr: 1, shadows: true, detail: 1, windows: true, sky: true, light: 4, rain: 240, cars: 22, people: 80 },
    high: { dpr: 2, shadows: true, detail: 2, windows: true, sky: true, light: 3, rain: 400, cars: 26, people: 120 },
  };
  static ORDER = ["low", "medium", "high"];

  // does the browser draw without the graphics card (hardware acceleration off)? Asked once
  static withoutCard() {
    if (this.noCard === undefined) {
      const gl = document.createElement("canvas").getContext("webgl");
      const info = gl && gl.getExtension("WEBGL_debug_renderer_info");
      this.noCard = !gl || /swiftshader|basic render|llvmpipe|software/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
      gl?.getExtension("WEBGL_lose_context")?.loseContext(); // (only needed for the question)
    }
    return this.noCard;
  }

  constructor() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem("town-settings") || "{}");
    } catch {}
    this.graphics = saved.graphics || "auto";
    this.weather = saved.weather || "changing";
    this.sound = saved.sound !== false; // on, unless you switched it off
    // Auto starts where this computer ended up last time, or at the top
    const guess = navigator.hardwareConcurrency >= 6 && !/Mobi|Android/i.test(navigator.userAgent) ? "high" : "medium";
    this.auto = Settings.ORDER.includes(saved.auto) ? saved.auto : guess;
    this.frames = { from: 0, count: 0, slow: 0, fast: 0, prev: 0, calmFrom: 0 };
  }

  save() {
    try {
      localStorage.setItem("town-settings", JSON.stringify({ graphics: this.graphics, weather: this.weather, auto: this.auto, sound: this.sound }));
    } catch {}
  }

  // the level in use now
  get level() {
    return this.graphics == "auto" ? this.auto : this.graphics;
  }

  get preset() {
    return Settings.PRESETS[this.level];
  }

  // canvas pixels per css pixel
  dpr() {
    // without a graphics card, stretching a smaller picture over the screen costs the browser more than
    // the smaller picture saves: then never less than one to one
    const most = Settings.withoutCard() ? Math.max(1, this.preset.dpr) : this.preset.dpr;
    return Math.min(window.devicePixelRatio || 1, most);
  }

  /* call every frame with the time and how long the frame took to work out (ms). On Auto it returns
     { level, up } when it changed the level:
     - down: fewer than ~45 frames a second for 3 seconds in a row;
     - up again: 55 frames or more with time to spare, for 10 seconds in a row (not within a minute
       of going down, so it doesn't keep going back and forth).
     A single long frame (a tab coming back, a page busy with something else for a moment) is no
     reason: that second doesn't count. Nor are very few frames while hardly working, which means
     the browser holds the page back, in a window out of sight. */
  measure(time, work) {
    if (this.graphics != "auto" || document.hidden) return null;
    const f = this.frames;
    const gap = f.prev ? time - f.prev : 0;
    f.prev = time;
    if (gap > 250) return Object.assign(f, { from: 0, count: 0, work: 0 }), null; // a hitch
    if (!f.from) Object.assign(f, { from: time, count: 0, work: 0 });
    f.count++;
    f.work += work;
    if (time - f.from < 1000) return null;
    const fps = (f.count * 1000) / (time - f.from);
    const busy = f.work / f.count;
    Object.assign(f, { from: time, count: 0, work: 0 });
    const held = fps < 12 && busy < 8;
    f.slow = fps < 45 && !held ? f.slow + 1 : 0;
    f.fast = fps >= 55 && busy < 6 ? f.fast + 1 : 0;
    const i = Settings.ORDER.indexOf(this.auto);
    if (f.slow >= 3 && i > 0) {
      Object.assign(f, { slow: 0, fast: 0, calmFrom: time + 60000 });
      this.auto = Settings.ORDER[i - 1];
      this.save();
      return { level: this.auto, up: false };
    }
    if (f.fast >= 10 && i < Settings.ORDER.length - 1 && time > f.calmFrom) {
      Object.assign(f, { slow: 0, fast: 0 });
      this.auto = Settings.ORDER[i + 1];
      this.save();
      return { level: this.auto, up: true };
    }
    return null;
  }
}

/* The panel with the settings, and the bar of buttons at the top */
class SettingsPanel {
  constructor(settings, { onGraphics, onWeather, onTown, link }) {
    Object.assign(this, { settings, onGraphics, onWeather, onTown, link });
    this.dialog = document.getElementById("settings");
    const $ = (s) => this.dialog.querySelector(s);
    this.$ = $;
    for (const input of this.dialog.querySelectorAll("input[name=graphics]")) {
      input.checked = input.value == settings.graphics;
      input.addEventListener("change", () => {
        settings.graphics = input.value;
        settings.save();
        this.onGraphics();
        this.refresh();
      });
    }
    $("#weatherPick").value = settings.weather;
    $("#weatherPick").addEventListener("change", (e) => {
      settings.weather = e.target.value;
      settings.save();
      this.onWeather(settings.weather);
    });
    $("#newTown").addEventListener("click", () => this.onTown(null));
    $("#seedForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const seed = parseInt($("#seedInput").value, 10);
      if (Number.isFinite(seed) && seed >= 0) this.onTown(seed);
    });
    $("#copyLink").addEventListener("click", async () => {
      const url = this.link();
      try {
        await navigator.clipboard.writeText(url);
        toast("Link copied: share it and the town is the same for them");
      } catch {
        $("#seedInput").select();
        toast("Copy the address in the address bar to share this town");
      }
    });
    $(".close").addEventListener("click", () => this.dialog.close());
    this.dialog.addEventListener("click", (e) => e.target == this.dialog && this.dialog.close());
    document.getElementById("openSettings").addEventListener("click", () => this.open());
  }

  open() {
    this.refresh();
    this.dialog.showModal();
  }

  refresh() {
    const { settings } = this;
    const now = this.$("#graphicsNow");
    now.textContent = settings.graphics == "auto" ? `Now: ${settings.auto}` : "";
  }

  showSeed(seed, classic) {
    this.$("#seedInput").value = classic ? "" : seed;
    this.$("#seedInput").placeholder = classic ? "hand-made town" : "";
  }
}

// a short message at the bottom of the screen
function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("on"), 3200);
}
