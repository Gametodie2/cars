/* The time of day: one day lasts four minutes. Everything that depends on it (the colour of the
   light, shadows, whether the lamps are on) is worked out here, for the 2D and the 3D view alike. */
class Daylight {
  static DAY = 240; // seconds
  // hour -> colour of the light
  static TINT = [
    [0, 58, 66, 118], [5, 58, 66, 118], [6.5, 232, 172, 150], [8, 255, 244, 226], [10, 255, 255, 255],
    [16, 255, 255, 255], [18.5, 255, 206, 150], [20, 130, 108, 152], [21.5, 58, 66, 118], [24, 58, 66, 118],
  ];

  constructor(hour = 14, frozen = false) {
    this.frozen = frozen;
    this.set(hour);
  }

  set(hour) {
    this.hour = ((hour % 24) + 24) % 24;
    const h = this.hour;
    const i = Daylight.TINT.findIndex((t) => t[0] > h);
    const [a, b] = [Daylight.TINT[i - 1], Daylight.TINT[i]];
    const t = (h - a[0]) / (b[0] - a[0]);
    this.tint = [1, 2, 3].map((k) => Math.round(lerp(a[k], b[k], t)));
    const ramp = (from, to) => Math.max(0, Math.min(1, (h - from) / (to - from)));
    this.dark = 1 - ramp(5.5, 7.5) + ramp(18.5, 20.5); // 0 by day, 1 at night
    const noon = (Math.PI * (h - 6)) / 13; // 0 at sunrise, half a turn at sunset
    this.sun = h > 6 && h < 19 ? Math.sin(noon) : 0; // how high it is
    // which way a shadow falls on the map, per px of height: west in the morning, east in the evening
    this.shadow = { x: -Math.cos(noon) * 0.75, y: -0.22 - 0.1 * this.sun, alpha: 0.3 * Math.min(1, this.sun * 4) };
  }

  update(seconds) {
    if (!this.frozen) this.set(this.hour + (seconds * 24) / Daylight.DAY);
  }

  // day <-> night
  toggle() {
    this.set(this.dark > 0.5 ? 11 : 22);
  }
}
