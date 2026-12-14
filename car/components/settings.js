/* The settings: graphics (Auto, Low, Medium, High), weather and sound. Kept in the browser, so they
   are the same next time. "Auto" starts high and steps down by itself when the screen can't keep up,
   so a slower computer still gets a smooth picture. */
class Settings {
  static PRESETS = {
    // resolution (canvas pixels per screen pixel, at most), shadows, detail of trees and houses,
    // lit windows at night, clouds and birds, how blurry the light at night may be, raindrops, and
    // how many cars and people there are
    low: { dpr: 0.75, shadows: false, detail: 0, windows: false, sky: false, light: 5, rain: 120, cars: 16, people: 45 },
    medium: { dpr: 1, shadows: true, detail: 1, windows: true, sky: true, light: 4, rain: 240, cars: 22, people: 80 },
    high: { dpr: 2, shadows: true, detail: 2, windows: true, sky: true, light: 3, rain: 400, cars: 26, people: 120 },
  };
  static ORDER = ["low", "medium", "high"];

  constructor() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem("town-settings") || "{}");
    } catch {}
    this.graphics = saved.graphics || "auto";
    this.weather = saved.weather || "changing";
    // Auto starts where this computer ended up last time, or at the top
    const guess = navigator.hardwareConcurrency >= 6 && !/Mobi|Android/i.test(navigator.userAgent) ? "high" : "medium";
    this.auto = Settings.ORDER.includes(saved.auto) ? saved.auto : guess;
    this.frames = { from: 0, count: 0, slow: 0 };
  }

  save() {
    try {
      localStorage.setItem("town-settings", JSON.stringify({ graphics: this.graphics, weather: this.weather, auto: this.auto }));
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
    return Math.min(window.devicePixelRatio || 1, this.preset.dpr);
  }

  /* call every frame with the time and how long the frame took to work out (ms); on Auto, returns
     the new level when it had to step down: fewer than ~45 frames a second for 3 seconds in a row.
     (Very few frames while hardly working means the browser holds the page back, in a window
     out of sight: that is not slow.) */
  measure(time, work) {
    if (this.graphics != "auto" || document.hidden) return null;
    const f = this.frames;
    if (!f.from) Object.assign(f, { from: time, work: 0 });
    f.count++;
    f.work += work;
    if (time - f.from < 1000) return null;
    const fps = (f.count * 1000) / (time - f.from);
    const busy = f.work / f.count;
    Object.assign(f, { from: time, count: 0, work: 0 });
    const held = fps < 12 && busy < 8;
    f.slow = fps < 45 && !held ? f.slow + 1 : 0;
    const i = Settings.ORDER.indexOf(this.auto);
    if (f.slow < 3 || i == 0) return null;
    f.slow = 0;
    this.auto = Settings.ORDER[i - 1];
    this.save();
    return this.auto;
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
