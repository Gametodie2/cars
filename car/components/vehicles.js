/* The cars of the town, seen from above: drawn in code as in the "Voertuigen" prototype, lights and
   all, once per model, colour and state of the lights, into a small picture the renderer turns and
   places. In a model the front is +x and 1 unit is 10 cm; in the picture the front is up, as for
   every car in town.
   The state `o`: brake (true/false), blink ("left", "right" or null: only while the indicator is
   lit), siren (0 off, 1 or 2: which half of the light bar is lit). */
const Vehicles = (() => {
  const GLASS = "#1d2a38";
  const TYRE = "#15171b";
  const mix = (a, b, t) => a + (b - a) * t;
  const rgb = (c, k = 1) => `rgb(${c.map((v) => Math.min(255, Math.round(v * k)))})`;
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const tone = (h, k) => rgb(hexRgb(h), k);
  function glow(g, x, y, r, c, a) {
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, `rgba(${c},${a})`);
    s.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = s;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // the side the indicator is on: left of the driver is -y (front is +x)
  const side = (o) => (o.blink == "right" ? 1 : -1);
  function rr(g, x, y, w, h, r, c) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = c;
    g.fill();
  }

  /* ---- the shapes every vehicle is made of ---- */

  // seen from above a car is narrower and rounder at the nose than at the tail
  function outline(g, L, W, p = {}) {
    const { nose = 7, tail = 5, pinch = 1.4 } = p;
    const l = -L / 2, r = L / 2, w = W / 2, f = w - pinch;
    g.beginPath();
    g.moveTo(l + tail, -w);
    g.lineTo(r - nose * 1.5, -w);
    g.bezierCurveTo(r - nose * 0.4, -w, r, -f + nose * 0.2, r, -f + nose);
    g.lineTo(r, f - nose);
    g.bezierCurveTo(r, f - nose * 0.2, r - nose * 0.4, w, r - nose * 1.5, w);
    g.lineTo(l + tail, w);
    g.quadraticCurveTo(l, w, l, w - tail);
    g.lineTo(l, -w + tail);
    g.quadraticCurveTo(l, -w, l + tail, -w);
    g.closePath();
  }
  // the paint: darker where the body curves away, a soft shine along the middle
  function paint(g, L, W, col, p) {
    outline(g, L, W, p);
    g.fillStyle = col;
    g.fill();
    g.strokeStyle = tone(col, 0.66);
    g.lineWidth = 0.6;
    g.stroke();
    g.save();
    g.clip();
    const s = g.createLinearGradient(0, -W / 2, 0, W / 2);
    s.addColorStop(0, "rgba(0,0,0,.3)");
    s.addColorStop(0.16, "rgba(0,0,0,0)");
    s.addColorStop(0.38, "rgba(255,255,255,.13)");
    s.addColorStop(0.62, "rgba(255,255,255,.13)");
    s.addColorStop(0.84, "rgba(0,0,0,0)");
    s.addColorStop(1, "rgba(0,0,0,.34)");
    g.fillStyle = s;
    g.fillRect(-L / 2, -W / 2, L, W);
    g.restore();
  }
  // tyres only just show under the wheel arches
  function tyres(g, W, axles, size = 7) {
    for (const x of axles) for (const y of [-1, 1]) rr(g, x - size / 2, y > 0 ? W / 2 - 2.3 : -W / 2 - 0.9, size, 3.2, 1.4, TYRE);
  }
  // glass: dark, with a bit of sky in it
  function glass(g, x0, x1) {
    const s = g.createLinearGradient(x0, 0, x1, 0);
    s.addColorStop(0, "#0f1720");
    s.addColorStop(0.55, "#21364a");
    s.addColorStop(1, "#30495f");
    return s;
  }
  // a curved pane from x0 to x1, half as wide as a and b, bulging k towards x1
  function pane(g, x0, x1, a, b, k) {
    g.beginPath();
    g.moveTo(x0, -a);
    g.lineTo(x1, -b);
    g.quadraticCurveTo(x1 + k, 0, x1, b);
    g.lineTo(x0, a);
    g.quadraticCurveTo(x0 + k * 0.6, 0, x0, -a);
    g.closePath();
    g.fillStyle = glass(g, x0, x1);
    g.fill();
    g.strokeStyle = "rgba(255,255,255,.18)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(mix(x0, x1, 0.25), -a * 0.55);
    g.lineTo(mix(x0, x1, 0.75), -a * 0.2);
    g.stroke();
  }
  function roofOf(g, x, y, w, h, col, k = 1.12, r = 2.5) {
    const s = g.createLinearGradient(0, y, 0, y + h);
    s.addColorStop(0, tone(col, 0.86));
    s.addColorStop(0.5, tone(col, k));
    s.addColorStop(1, tone(col, 0.8));
    rr(g, x, y, w, h, r, s);
  }
  function mirrors(g, x, w, col, big = 1) {
    for (const y of [-1, 1]) {
      g.beginPath();
      g.moveTo(x, y * (w - 0.5));
      g.lineTo(x + 2.6 * big, y * (w + 2 * big));
      g.lineTo(x + 0.6, y * (w + 2.2 * big));
      g.closePath();
      g.fillStyle = col;
      g.fill();
    }
  }
  // head- and taillights shaped to the corners; brake lights and the indicator when on
  function lamps(g, L, W, o, p = {}) {
    const { pinch = 1.4, nose = 7, tail = 5 } = p;
    const r = L / 2, l = -L / 2, f = W / 2 - pinch, w = W / 2;
    for (const y of [-1, 1]) {
      g.beginPath();
      g.moveTo(r - nose * 0.8, y * (f - 0.6));
      g.quadraticCurveTo(r - 0.9, y * (f - 1.1), r - 0.8, y * (f - 2.9));
      g.lineTo(r - 2.3, y * (f - 2.7));
      g.closePath();
      g.fillStyle = "#eef0e6";
      g.fill();
    }
    for (const y of [-1, 1]) {
      g.beginPath();
      g.moveTo(l + 0.4, y * (w - tail));
      g.quadraticCurveTo(l + 0.4, y * (w - 0.5), l + tail + 0.6, y * (w - 0.35));
      g.lineTo(l + tail + 0.6, y * (w - 1.5));
      g.lineTo(l + 1.7, y * (w - tail));
      g.closePath();
      g.fillStyle = o.brake ? "#ff3b30" : "#9b1c1c";
      g.fill();
    }
    if (o.brake) {
      glow(g, l, -w + 2, W * 0.5, "255,40,30", 0.45);
      glow(g, l, w - 2, W * 0.5, "255,40,30", 0.45);
    }
    if (o.blink) {
      const y = side(o);
      for (const x of [r - nose * 0.9, l + tail * 0.7]) {
        rr(g, x - 1.6, y < 0 ? -w - 0.4 : w - 1.4, 3.2, 1.8, 0.8, "#ffae1a");
        glow(g, x, y * w, 4.5, "255,170,30", 0.6);
      }
    }
  }
  // a light bar: one half lit, then the other
  function lightbar(g, x, W, o, colors = ["#2f6bff", "#2f6bff"], d = 4) {
    rr(g, x, -W / 2 + 3, d, W - 6, 1.5, "#2a2d33");
    const on = o.siren > 0, a = o.siren == 1;
    rr(g, x + 0.5, -W / 2 + 3.6, d - 1, W / 2 - 4.2, 1, on && a ? colors[0] : tone(colors[0], 0.42));
    rr(g, x + 0.5, 0.6, d - 1, W / 2 - 4.2, 1, on && !a ? colors[1] : tone(colors[1], 0.42));
    if (on) glow(g, x + d / 2, a ? -W / 4 : W / 4, W * 1.2, a || colors[1] != "#ff3030" ? "60,110,255" : "255,50,40", 0.5);
  }
  function tailLamps(g, x, W, o) {
    const red = o.brake ? "#ff3b30" : "#9b1c1c";
    rr(g, x, -W / 2 + 1, 2.4, 4, 1, red);
    rr(g, x, W / 2 - 5, 2.4, 4, 1, red);
    if (o.brake) {
      glow(g, x, -W / 2 + 3, W * 0.6, "255,40,30", 0.45);
      glow(g, x, W / 2 - 3, W * 0.6, "255,40,30", 0.45);
    }
  }
  function blinkers(g, o, xs, W) {
    if (!o.blink) return;
    const y = side(o);
    for (const x of xs) {
      rr(g, x - 2, y < 0 ? -W / 2 - 0.6 : W / 2 - 1.4, 4, 2, 0.8, "#ffae1a");
      glow(g, x, (y * W) / 2, 5, "255,170,30", 0.6);
    }
  }

  // bonnet, windscreen, roof, rear window, boot; side windows show round the roof
  function car(g, o, L, W, col, p = {}) {
    const { hood = 12, wsh = 8, roof = 15, rear = 6, pinch = 1.4, nose = 7, tail = 5 } = p;
    const sh = { pinch, nose, tail }, w = W / 2;
    tyres(g, W, [L / 2 - 8.5, -L / 2 + 8.5]);
    paint(g, L, W, col, sh);
    const x1 = L / 2 - hood, x0 = x1 - wsh, xr = x0 - roof, xb = xr - rear;
    g.strokeStyle = "rgba(0,0,0,.18)"; // creases in the bonnet
    g.lineWidth = 0.6;
    g.beginPath();
    for (const y of [-1, 1]) {
      g.moveTo(x1 + 1, y * (w - 3.4));
      g.quadraticCurveTo(L / 2 - 5, y * (w - 3.8), L / 2 - 2.6, y * (w - 4.8));
    }
    g.stroke();
    if (p.open) {
      rr(g, xb, -w + 2, x0 - xb + 1, W - 4, 3, "#232327");
      pane(g, x0, x1, w - 2.4, w - 3.4, 1.6);
      for (const [x, y, s] of [[x0 - 5.5, -w / 2, 1], [x0 - 5.5, w / 2, 1], [xb + 4.5, -w / 2, 0.85], [xb + 4.5, w / 2, 0.85]]) {
        rr(g, x - 3.4 * s, y - 3 * s, 6.4 * s, 6 * s, 2, "#cbb894");
        rr(g, x - 3.8 * s, y - 2 * s, 1.8 * s, 4 * s, 1, "#a8946f");
      }
      g.strokeStyle = "#3b3b40";
      g.lineWidth = 1;
      g.beginPath();
      g.arc(x0 - 1.8, -w / 2, 2.3, 0, 7);
      g.stroke();
      g.beginPath();
      g.arc(x0 - 6.6, -w / 2, 2.2, 0, 7); // the driver
      g.fillStyle = "#6b4f3a";
      g.fill();
      rr(g, xb - 4, -w + 2.6, 4, W - 5.2, 1.5, tone(col, 0.8)); // the folded roof
    } else {
      rr(g, xb + 0.3, -w + 1.4, x1 - xb - 0.6, W - 2.8, 3.5, "#141d27");
      pane(g, x0, x1, w - 2.5, w - 3.5, 2.4);
      pane(g, xr, xb, w - 2.6, w - 3.4, -1.6);
      roofOf(g, xr, -w + 2.6, roof, W - 5.2, col, p.roofTone || 1.12);
      g.fillStyle = tone(col, 0.85);
      const bx = xr + roof * 0.48;
      g.fillRect(bx, -w + 1.4, 1.3, 1.3); // B-pillars
      g.fillRect(bx, w - 2.7, 1.3, 1.3);
    }
    mirrors(g, x0 + 0.4, w, tone(col, 0.85));
    if (p.rails) {
      g.strokeStyle = "#2b2e33";
      g.lineWidth = 1.2;
      g.beginPath();
      for (const y of [-1, 1]) {
        g.moveTo(xr + 1, y * (w - 3.4));
        g.lineTo(x0 - 1, y * (w - 3.4));
      }
      g.stroke();
    }
    if (p.stripes) {
      g.save();
      outline(g, L, W, sh);
      g.clip();
      g.fillStyle = p.stripes;
      g.globalAlpha = 0.9;
      g.fillRect(-L / 2, -2.7, L, 1.9);
      g.fillRect(-L / 2, 0.8, L, 1.9);
      g.restore();
    }
    if (p.spoiler) rr(g, -L / 2 + 0.6, -w + 1.2, 2.6, W - 2.4, 1, "#1c1c1e");
    lamps(g, L, W, o, sh);
    return { x0, xr, roof };
  }
  // vans and anything with one long flat roof
  function van(g, o, L, W, col, p = {}) {
    const sh = { pinch: 1.6, nose: 6, tail: 3 }, w = W / 2;
    tyres(g, W, [L / 2 - 8, -L / 2 + 9]);
    paint(g, L, W, col, sh);
    const x1 = L / 2 - (p.hood ?? 6), x0 = x1 - 7;
    rr(g, x0 - 1.5, -w + 1.4, x1 - x0 + 2, W - 2.8, 3, "#141d27");
    pane(g, x0, x1, w - 2.5, w - 3.6, 2.2);
    roofOf(g, -L / 2 + 1.4, -w + 2, x0 - 1 + L / 2 - 1.4, W - 4, col, 1.08, 2);
    if (p.ribs !== false) {
      g.strokeStyle = tone(col, 0.86);
      g.lineWidth = 0.7;
      g.beginPath();
      for (let x = -L / 2 + 6; x < x0 - 4; x += 5) {
        g.moveTo(x, -w + 3);
        g.lineTo(x, w - 3);
      }
      g.stroke();
    }
    mirrors(g, x0 + 0.4, w, "#2a2d33", 1.3);
    lamps(g, L, W, o, sh);
    return { x0 };
  }
  // a lorry's cab, its front at x
  // a lorry with an open floor, and `n` pallets of bricks on it
  function flatbed(g, o, c, n) {
    tyres(g, 25, [-25, -15, 25], 8);
    rr(g, -35, -12.5, 50, 25, 1, "#555b63");
    rr(g, -33.5, -11.3, 46, 22.6, 0.5, "#95744d");
    for (let x = -28; x < 12; x += 5.5) rr(g, x, -11.3, 0.6, 22.6, 0, "rgba(50, 34, 18, 0.35)");
    rr(g, 12, -12.5, 3, 25, 0.8, c);
    for (let k = 0; k < n; k++) rr(g, 0.5 - k * 11.3, -8.5, 10.5, 17, 1, "#b5542f");
    cab(g, 35, 18, 25, c);
    tailLamps(g, -35, 25, o);
    blinkers(g, o, [33, -33], 25);
  }

  function cab(g, x, L, W, col) {
    const w = W / 2;
    g.save();
    g.translate(x - L / 2, 0);
    const sh = { pinch: 1, nose: 4, tail: 2 };
    tyres(g, W, [L / 2 - 8], 9);
    paint(g, L, W, col, sh);
    rr(g, L / 2 - 7.5, -w + 1.6, 6, W - 3.2, 2.5, "#141d27");
    pane(g, L / 2 - 7, L / 2 - 2.4, w - 2.4, w - 3, 1.4);
    roofOf(g, -L / 2 + 1.5, -w + 2.4, L - 10, W - 4.8, col, 1.15, 3);
    rr(g, -L / 2 + 5, -w + 5, L - 16, W - 10, 2, tone(col, 0.92)); // the wind deflector
    mirrors(g, L / 2 - 6, w, "#2a2d33", 1.6);
    for (const y of [-1, 1]) rr(g, L / 2 - 2.4, y > 0 ? w - 5 : -w + 1.6, 2.2, 3.4, 1, "#f4f1e6");
    g.restore();
  }
  // a lorry body behind a cab: flat roof, a bit of shine
  function body(g, x0, x1, W, col) {
    rr(g, x0, -W / 2, x1 - x0, W, 2, tone(col, 0.8));
    const s = g.createLinearGradient(0, -W / 2, 0, W / 2);
    s.addColorStop(0, tone(col, 0.88));
    s.addColorStop(0.45, tone(col, 1.06));
    s.addColorStop(1, tone(col, 0.84));
    rr(g, x0 + 0.6, -W / 2 + 0.6, x1 - x0 - 1.2, W - 1.2, 2, s);
  }

  // the body of a bus, or of one half of it: the windows along both sides, a light roof, a blue line
  function busPart(g, L, W, axles, first) {
    const sh = first ? { pinch: 0.8, nose: 4, tail: 1 } : { pinch: 0.4, nose: 1, tail: 4 };
    const w = W / 2;
    tyres(g, W, axles, 9);
    paint(g, L, W, "#eceff2", sh);
    g.save();
    outline(g, L, W, sh);
    g.clip();
    g.fillStyle = "#141d27";
    const [x0, x1] = first ? [-L / 2, L / 2 - 9] : [-L / 2 + 6, L / 2];
    for (const y of [-w + 0.9, w - 3.5]) g.fillRect(x0, y, x1 - x0, 2.6);
    g.fillStyle = "#eceff2";
    for (let x = x0 + 10; x < x1 - 4; x += 10) for (const y of [-w + 0.9, w - 3.5]) g.fillRect(x, y, 1.2, 2.6);
    g.fillStyle = "#1f5fae";
    g.fillRect(-L / 2, -w, L, 1);
    g.fillRect(-L / 2, w - 1, L, 1);
    g.restore();
    roofOf(g, x0 + 1, -w + 3.8, x1 - x0 - 2, W - 7.6, "#dfe3e7", 1.06, 2.5);
  }
  // the air conditioning on the roof of a bus
  function vent(g, x, d) {
    rr(g, x + 0.8, -6.6, d, 14.4, 2, "rgba(20, 26, 34, 0.2)");
    rr(g, x, -7.5, d, 14.4, 2, "#b9c0c8");
    g.strokeStyle = "#98a0a9";
    g.lineWidth = 0.8;
    g.beginPath();
    for (let k = x + 2.5; k < x + d - 1; k += 2.6) {
      g.moveTo(k, -5.6);
      g.lineTo(k, 5);
    }
    g.stroke();
  }

  /* ---- the models. len and wid in units; bars: where the light bars are (x, from the middle) ---- */

  const MODELS = {
    saloon: { len: 46, wid: 18, draw: (g, o, c) => car(g, o, 46, 18, c) },
    hatchback: { len: 39, wid: 17, draw: (g, o, c) => car(g, o, 39, 17, c, { hood: 10, wsh: 7, roof: 14, rear: 4.5, tail: 4, nose: 6 }) },
    estate: { len: 48, wid: 18, draw: (g, o, c) => car(g, o, 48, 18, c, { roof: 21, rear: 4, rails: true, tail: 3.5 }) },
    suv: { len: 48, wid: 20, draw: (g, o, c) => car(g, o, 48, 20, c, { hood: 12.5, roof: 19, rear: 4, rails: true, roofTone: 1.5, tail: 3.5, nose: 5.5, pinch: 1 }) },
    convertible: { len: 44, wid: 18, draw: (g, o, c) => car(g, o, 44, 18, c, { hood: 14, wsh: 4, roof: 12, rear: 5, open: true, nose: 8 }) },
    sports: { len: 44, wid: 19, draw: (g, o, c) => car(g, o, 44, 19, c, { hood: 16, wsh: 8, roof: 8, rear: 5, stripes: "#f5f5f5", spoiler: true, nose: 9, pinch: 2.2 }) },
    taxi: {
      len: 46,
      wid: 18,
      color: "#1c1c1e",
      draw: (g, o, c) => {
        const { xr, roof } = car(g, o, 46, 18, c, { roofTone: 1.45 });
        rr(g, xr + roof / 2 - 3, -5.5, 6, 11, 1.5, "#c99712");
        rr(g, xr + roof / 2 - 2.4, -4.9, 4.8, 9.8, 1.2, "#ffc21a");
      },
    },
    van: { len: 52, wid: 20, draw: (g, o, c) => van(g, o, 52, 20, c) },
    // a tow truck: an open flatbed behind the cab, and orange lights
    tow: {
      len: 72,
      wid: 23,
      color: "#f39c12",
      draw: (g, o, c) => {
        tyres(g, 23, [-24, -14, 25], 8);
        rr(g, -36, -11.5, 50, 23, 2, "#4d535b");
        rr(g, -34.5, -10, 47, 20, 1, "#7b828b");
        g.fillStyle = "#5a6068";
        for (const y of [-6.5, 3.5]) g.fillRect(-34, y, 46, 3);
        cab(g, 36, 20, 23, c);
        rr(g, 19, -7, 3.5, 14, 1.2, "#2a2d33");
        const lit = o.siren;
        for (const [y, on] of [[-5.4, lit == 1], [1.4, lit == 2]]) {
          rr(g, 19.6, y, 2.4, 4, 0.8, on ? "#ffb02e" : "#8a5a12");
          if (on) glow(g, 20.8, y + 2, 20, "255,170,40", 0.55);
        }
        tailLamps(g, -36, 23, o);
        blinkers(g, o, [33, -33], 23);
      },
    },
    // a bendy city bus in two parts (buses.js): white with blue, windows all along the sides
    busFront: {
      len: 58,
      wid: 26,
      draw: (g, o, c) => {
        busPart(g, 58, 26, [18], true);
        pane(g, 21.5, 28, 11.2, 10.6, 1.4);
        rr(g, 19.4, -8.5, 2.2, 17, 1, "#15181d"); // the board with the line on it
        rr(g, 19.9, -6.5, 1.2, 13, 0.5, "#ffb02e");
        vent(g, -20, 18);
        mirrors(g, 26, 13, "#2a2d33", 1.8);
        for (const y of [-1, 1]) rr(g, 26.6, y > 0 ? 6.4 : -10.6, 2, 4.2, 1, "#f4f1e6");
        blinkers(g, o, [24], 26);
      },
    },
    busBack: {
      len: 74,
      wid: 26,
      draw: (g, o, c) => {
        busPart(g, 74, 26, [-12], false);
        vent(g, 4, 18);
        vent(g, -26, 9);
        g.strokeStyle = "#8f979f"; // the engine grille
        g.lineWidth = 0.7;
        g.beginPath();
        for (let y = -7; y <= 7; y += 2) {
          g.moveTo(-35.5, y);
          g.lineTo(-32, y);
        }
        g.stroke();
        tailLamps(g, -37, 26, o);
        blinkers(g, o, [-34], 26);
      },
    },
    // a lorry: the tractor, and its trailer (trucks.js)
    tractor: {
      len: 50,
      wid: 27,
      draw: (g, o, c) => {
        rr(g, -25, -7, 34, 14, 1.5, "#2b2f35"); // the chassis
        tyres(g, 27, [-17, -7], 9);
        for (const y of [-1, 1]) rr(g, -2, y > 0 ? 7.5 : -11.5, 9, 4, 1.4, "#8d949c"); // tanks
        rr(g, -17, -5.5, 11, 11, 5.5, "#4d535b"); // the hinge
        rr(g, -14, -1.4, 8, 2.8, 1, "#1b1d21");
        cab(g, 25, 27, 26, c);
        blinkers(g, o, [22], 26);
      },
    },
    trailer: {
      len: 74,
      wid: 28,
      draw: (g, o, c) => {
        tyres(g, 28, [-27, -17, -7], 9);
        body(g, -37, 37, 28, "#eef0f2");
        g.strokeStyle = "rgba(90, 96, 104, 0.35)";
        g.lineWidth = 0.8;
        g.beginPath();
        for (let x = -30; x < 36; x += 7) {
          g.moveTo(x, -12.4);
          g.lineTo(x, 12.4);
        }
        g.stroke();
        rr(g, 6, -14, 12, 28, 0.5, c); // a band in the colour of the firm
        rr(g, 34.6, -11, 1.8, 22, 0.8, "#c9ced4"); // the cooling unit
        tailLamps(g, -37, 28, o);
        blinkers(g, o, [-34], 28);
      },
    },
    flatbed: {
      len: 74,
      wid: 28,
      draw: (g, o, c) => {
        tyres(g, 28, [-27, -17, -7], 9);
        rr(g, -37, -14, 74, 28, 1.5, "#555b63");
        rr(g, -35, -12.4, 70, 24.8, 0.8, "#95744d");
        g.strokeStyle = "rgba(50, 34, 18, 0.4)";
        g.lineWidth = 0.7;
        g.beginPath();
        for (let y = -9; y < 12; y += 3.5) {
          g.moveTo(-35, y);
          g.lineTo(35, y);
        }
        g.stroke();
        rr(g, 34, -14, 3, 28, 0.8, c); // the headboard
        tailLamps(g, -37, 28, o);
        blinkers(g, o, [-34], 28);
      },
    },
    // for the farms (farms.js)
    milk: {
      len: 72,
      wid: 25,
      draw: (g, o, c) => {
        tyres(g, 25, [-26, -16, 26], 8);
        rr(g, -36, -8, 56, 16, 2, "#3b4048");
        const s = g.createLinearGradient(0, -12, 0, 12);
        s.addColorStop(0, "#98a1a9");
        s.addColorStop(0.35, "#ffffff");
        s.addColorStop(0.6, "#e6ebef");
        s.addColorStop(1, "#8b949c");
        rr(g, -35, -11.6, 51, 23.2, 10, s);
        for (const x of [-22, -9, 4]) rr(g, x, -11.6, 1, 23.2, 0, "rgba(90, 100, 110, 0.4)");
        for (const x of [-24, -9, 6]) {
          g.beginPath();
          g.arc(x, 0, 3, 0, 7);
          g.fillStyle = "#7d868e";
          g.fill();
        }
        for (const y of [-1, 1]) rr(g, -30, y > 0 ? 7 : -9.5, 40, 2.5, 1, "#2f7fc4");
        cab(g, 36, 19, 25, "#2f7fc4");
        tailLamps(g, -36, 25, o);
        blinkers(g, o, [34, -34], 25);
      },
    },
    farmTractor: {
      len: 42,
      wid: 25,
      draw: (g, o, c) => {
        for (const y of [-1, 1]) {
          rr(g, -20, y * 10 - 3.6, 20, 7.2, 2, TYRE);
          rr(g, 9, y * 8.6 - 2.4, 11, 4.8, 1.6, TYRE);
        }
        rr(g, -18, -6, 12, 12, 2, "#2c3036");
        rr(g, 1, -5.4, 20, 10.8, 3, c);
        rr(g, 3, -1.8, 16, 3.6, 1.6, "rgba(255, 255, 255, 0.28)");
        rr(g, 9, 4.4, 3, 3, 1.5, "#2c3036");
        for (const y of [-1, 1]) rr(g, -17, y > 0 ? 6.8 : -11.8, 15, 5, 2, c);
        rr(g, -13, -8, 15, 16, 2.5, GLASS);
        rr(g, -11.4, -6.5, 11, 13, 2, c);
        rr(g, -6.5, -2, 4, 4, 2, "#ffa21f"); // the orange light
        blinkers(g, o, [19, -19], 22);
      },
    },
    // for the building site (sites.js)
    supply: { len: 70, wid: 25, draw: (g, o, c) => flatbed(g, o, c, 4) },
    supplyEmpty: { len: 70, wid: 25, draw: (g, o, c) => flatbed(g, o, c, 0) },
    tipper: {
      len: 64,
      wid: 25,
      draw: (g, o, c) => {
        tyres(g, 25, [-20, -10, 22], 8);
        body(g, -32, 13, 25, "#f0b51e");
        rr(g, -29, -9.6, 39, 19.2, 2, "#b98a12");
        if (o.brake !== null && c != "#ffffff") {
          const d = g.createRadialGradient(-10, -2, 1, -10, 0, 16);
          d.addColorStop(0, "#a3865c");
          d.addColorStop(1, "#7a5f3e");
          g.beginPath();
          g.ellipse(-10, 0, 16, 8, 0, 0, 7);
          g.fillStyle = d;
          g.fill();
        }
        rr(g, 9, -11.5, 4, 23, 1, "#b07f0c");
        cab(g, 32, 19, 25, "#e9e6df");
        tailLamps(g, -32, 25, o);
        blinkers(g, o, [30, -30], 25);
      },
    },
    mixer: {
      len: 70,
      wid: 25,
      draw: (g, o, c) => {
        tyres(g, 25, [-24, -14, 24], 8);
        body(g, -35, 15, 25, "#3b4048");
        g.save();
        g.beginPath();
        g.ellipse(-11, 0, 23, 11, 0, 0, 7);
        g.clip();
        const d = g.createLinearGradient(0, -11, 0, 11);
        d.addColorStop(0, "#b9bec4");
        d.addColorStop(0.45, "#ffffff");
        d.addColorStop(1, "#9ea4ab");
        g.fillStyle = d;
        g.fillRect(-35, -12, 48, 24);
        g.strokeStyle = "rgba(230, 126, 34, 0.9)";
        g.lineWidth = 4;
        g.beginPath();
        for (let x = -50; x < 20; x += 12) {
          g.moveTo(x - 6, -12);
          g.lineTo(x + 6, 12);
        }
        g.stroke();
        g.restore();
        rr(g, -37, -2.5, 6, 5, 1, "#8b8f95");
        cab(g, 35, 20, 25, "#2b5fb3");
        tailLamps(g, -35, 25, o);
        blinkers(g, o, [33, -33], 25);
      },
    },
    police: {
      len: 47,
      wid: 18,
      color: "#f5f5f5",
      draw: (g, o, c) => {
        const { xr, roof } = car(g, o, 47, 18, c, { roofTone: 1 });
        g.save();
        outline(g, 47, 18, { pinch: 1.4, nose: 7, tail: 5 });
        g.clip();
        g.fillStyle = "#2b5fb3";
        g.fillRect(-24, -9, 48, 2.2);
        g.fillRect(-24, 6.8, 48, 2.2);
        g.fillStyle = "#f2c230";
        g.fillRect(-24, -9, 48, 0.6);
        g.fillRect(-24, 8.4, 48, 0.6);
        g.restore();
        lightbar(g, xr + roof / 2 - 2, 18, o);
      },
    },
    ambulance: {
      len: 56,
      wid: 21,
      color: "#f2d21b",
      draw: (g, o, c) => {
        const { x0 } = van(g, o, 56, 21, c, { ribs: false });
        g.save();
        outline(g, 56, 21, { pinch: 1.6, nose: 6, tail: 3 }); // the checks along both sides
        g.clip();
        for (let x = -28, i = 0; x < 28; x += 3, i++) {
          for (const [y, j] of [[-10.5, 0], [-7.5, 1], [7.5, 0], [4.5, 1]]) {
            g.fillStyle = (i + j) % 2 ? "#1b9e5a" : "#f2d21b";
            g.fillRect(x, y, 3, 3);
          }
        }
        g.restore();
        roofOf(g, -26, -4.5, 24, 9, "#f5f5f5", 1, 2);
        g.fillStyle = "#2b5fb3";
        g.fillRect(-16, -3.5, 4, 7);
        g.fillRect(-17.5, -2, 7, 4);
        lightbar(g, x0 - 5, 21, o);
        lightbar(g, -27, 21, o, ["#2f6bff", "#2f6bff"], 3);
      },
    },
    fire: {
      len: 95,
      wid: 25,
      color: "#c0392b",
      // a real one is 9.5 m: on a car's body (5 m) that would stick out far, so a bit smaller, the
      // same shape
      scale: 0.76,
      draw: (g, o, c) => {
        tyres(g, 25, [-30, -20, 30], 9);
        body(g, -47.5, 26, 25, c);
        cab(g, 47.5, 22, 25, c);
        g.fillStyle = "#f5f5f5";
        g.fillRect(-46, -12.5, 92, 1.2);
        g.fillRect(-46, 11.3, 92, 1.2);
        rr(g, 16, -8, 12, 16, 3, "#7d8288"); // the turntable
        const rail = g.createLinearGradient(0, -6, 0, 6);
        rail.addColorStop(0, "#9aa1a8");
        rail.addColorStop(0.5, "#e3e7ea");
        rail.addColorStop(1, "#9aa1a8");
        g.fillStyle = rail; // the ladder
        g.fillRect(-46, -6, 66, 2.2);
        g.fillRect(-46, 3.8, 66, 2.2);
        g.strokeStyle = "#cfd5db";
        g.lineWidth = 1.1;
        g.beginPath();
        for (let x = -44; x < 20; x += 4.5) {
          g.moveTo(x, -4);
          g.lineTo(x, 4);
        }
        g.stroke();
        lightbar(g, 32, 25, o, ["#2f6bff", "#2f6bff"], 3.5);
        tailLamps(g, -47.5, 25, o);
        blinkers(g, o, [45, -45], 25);
      },
    },
  };

  // how ordinary drivers pick a car: a sporty driver more often a sports car or a convertible
  const CHOICE = {
    calm: { saloon: 3, estate: 3, suv: 2, hatchback: 2, van: 1 },
    normal: { saloon: 4, hatchback: 3, estate: 2, suv: 2, van: 1.2, taxi: 0.5, convertible: 0.5, sports: 0.4 },
    sporty: { sports: 3, convertible: 2, hatchback: 2, saloon: 1, suv: 1 },
  };
  function pick(style = "normal") {
    const odds = Object.entries(CHOICE[style] || CHOICE.normal);
    let r = Math.random() * odds.reduce((s, [, w]) => s + w, 0);
    for (const [name, w] of odds) if ((r -= w) <= 0) return name;
    return odds[0][0];
  }

  // town units per model unit: a car about as long as the town's cars (50)
  const SCALE = 1.06;
  const SHARP = 3; // pictures drawn 3x as fine as a town unit, for zooming in
  const WRECK = "#5d5f63";
  const pictures = new Map();
  const reader = document.createElement("canvas").getContext("2d");
  // the picture of a model in a colour, with its lights as in `o`, front up; sizes in town units
  function picture(name, color, o = {}) {
    const m = MODELS[name];
    if (!m) throw new Error("no such vehicle: " + name);
    // any CSS colour ("blue") as #rrggbb, which the shading works with
    reader.fillStyle = "#000";
    reader.fillStyle = color;
    color = /^#[0-9a-f]{6}$/i.test(reader.fillStyle) ? reader.fillStyle : "#7f8c8d";
    const state = { brake: !!o.brake, blink: o.blink || null, siren: o.siren || 0 };
    const key = [name, color, state.brake, state.blink, state.siren].join();
    if (!pictures.has(key)) {
      const k = SCALE * (m.scale || 1);
      // room for the mirrors, and for the glow of the lights
      const pad = state.siren ? m.wid * 1.2 + 2 : state.brake ? m.wid * 0.6 + 2 : state.blink ? 7 : 3;
      const w = (m.wid + pad * 2) * k;
      const h = (m.len + pad * 2) * k;
      const c = document.createElement("canvas");
      c.width = Math.ceil(w * SHARP);
      c.height = Math.ceil(h * SHARP);
      const g = c.getContext("2d");
      g.translate(c.width / 2, c.height / 2);
      g.scale(k * SHARP, k * SHARP);
      g.rotate(-Math.PI / 2); // the model's front (+x) goes up, its left (-y) to the left
      m.draw(g, state, color);
      if (color == WRECK) {
        // burnt out: grey, dark
        g.globalCompositeOperation = "source-atop";
        g.fillStyle = "rgba(20, 20, 22, 0.55)";
        g.fillRect(-m.len, -m.wid, m.len * 2, m.wid * 2);
      }
      pictures.set(key, { canvas: c, w, h, len: m.len * k, wid: m.wid * k });
    }
    return pictures.get(key);
  }

  return { MODELS, pick, picture, SCALE, WRECK };
})();
