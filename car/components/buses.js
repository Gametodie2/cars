/* Buses. The same car, brain and senses again, only longer: it drives a line from stop to stop.
   Which way to the next stop is the sat nav's (Dijkstra, as for the trucks); stopping at the stop is
   up to the neural network, which senses the stop coming closer with the same neuron that senses a
   depot. People wait at the stops and get on. */
class BusStop {
  static NAMES = ["Central Park", "Market", "Station", "School", "Library", "Old Mill", "Hospital", "Stadium", "Windmill", "Riverside"];

  constructor(map, a, b, name) {
    Object.assign(this, { a, b, name, type: "busstop", waiting: 1 + Math.floor(Math.random() * 4) });
    const h = map.heading(a, b);
    this.directionVector = scale(h, -1);
    this.out = new Point(-h.y, h.x); // to the right of the road: where the shelter is
    // the middle of the box: the front part stops at BAY past the middle of the road, the back hangs behind it
    this.center = map.lane(a, b, map.length(a, b) / 2 + BusRide.BAY - 40);
    this.along = h;
  }

  // the place to stop, on the road
  draw(ctx) {
    const at = (u, v) => add(add(this.center, scale(this.along, u)), scale(this.out, v));
    ctx.strokeStyle = "rgba(242, 194, 48, 0.9)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const p of [at(-72, -20), at(72, -20), at(72, 22), at(-72, 22)]) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.stroke();
    ctx.save();
    ctx.translate(this.center.x, this.center.y);
    ctx.rotate(Math.atan2(this.along.y, this.along.x) + Math.PI / 2);
    ctx.fillStyle = "rgba(242, 194, 48, 0.9)";
    ctx.font = "800 15px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("BUS", 0, 1);
    ctx.restore();
  }
}

// a few stops spread over the town, and two lines that run past them, both through the centre
function placeBusStops(world, map) {
  const special = (a, b) => ["motorway", "ramps", "bridges", "yards", "wide"].some((k) => map[k] && map[k].has(RoadMap.key(a, b)));
  const tunnels = world.tunnels || [];
  const rails = world.railway ? world.railway.points : [];
  const stations = rails.length ? (world.railway.away ? [rails[0]] : [rails[0], rails.at(-1)]).map(([x, y]) => new Point(x, y)) : [];
  const candidates = [];
  for (const [x, y] of map.edges) {
    if (map.length(x, y) < 480 || special(x, y) || !map.drives(x, y) || !map.drives(y, x)) continue;
    for (const [a, b] of [[x, y], [y, x]]) {
      const stop = new BusStop(map, a, b, "");
      // in front of a station? Then on the side of the entrance
      stop.station = stations.find((s) => distance(s, stop.center) < 420 && distance(s, add(stop.center, stop.out)) < distance(s, stop.center));
      const shelter = add(stop.center, scale(stop.out, 62));
      if (tunnels.some((t) => t.covers(stop.center, 120))) continue;
      if ([...(world.depots || []), ...(world.mall ? [world.mall] : [])].some((d) => distance(d.door, stop.center) < 520)) continue;
      if (world.buildings.some((h) => h.base.containsPoint(shelter) || h.base.distanceToPoint(shelter) < 12)) continue;
      candidates.push(stop);
    }
  }
  if (!candidates.length) return [];
  const centre = world.centre ? (world.centre.hub ? new Point(world.centre.hub.x, world.centre.hub.y) : new Point(5300, 7900)) : average(map.points[0], map.points[1]);
  const first = candidates.reduce((s, c) => (distance(c.center, centre) < distance(s.center, centre) ? c : s));
  const stops = [first];
  // the others as far from each other as can be, but not out in the country
  const middle = scale(map.points.reduce((s, p) => add(s, p), new Point(0, 0)), 1 / map.points.length);
  for (const s of stations) {
    const stop = candidates.find((c) => c.station == s);
    if (stop && !stops.includes(stop)) stops.push(stop);
  }
  while (stops.length < 9) {
    let best = null;
    for (const c of candidates) {
      const away = Math.min(...stops.map((s) => distance(s.center, c.center)));
      const score = away - distance(c.center, middle) * 0.35;
      if (away > 1300 && (!best || score > best.score)) best = { c, score };
    }
    if (!best) break;
    stops.push(best.c);
  }
  const names = BusStop.NAMES.filter((n) => n != "Station");
  stops.forEach((s, i) => (s.name = s.station ? `Station ${s.station == stations[0] ? "Hilltop" : "South"}` : names[i % names.length]));
  // two lines: the stops on one side of the first, and on the other, in a round
  const around = (s) => Math.atan2(s.center.y - first.center.y, s.center.x - first.center.x);
  const rest = stops.slice(1).sort((p, q) => around(p) - around(q));
  const half = Math.ceil(rest.length / 2);
  // each line goes to the nearest stop it hasn't been to yet
  const round = (todo) => {
    const way = [first];
    while (todo.length) {
      const last = way.at(-1);
      todo.sort((p, q) => distance(p.center, last.center) - distance(q.center, last.center));
      way.push(todo.shift());
    }
    return way;
  };
  world.markings.push(...stops);
  return [
    { number: 1, color: "#d7262e", stops: round(rest.slice(0, half)) },
    { number: 2, color: "#2f7de1", stops: round(rest.slice(half)) },
  ];
}

/* What a bus has to do: on to the next stop of its line, wait there while people get on and off. */
class BusRide {
  static TIME = 200; // frames at a stop
  static BAY = Navigator.BAY; // the front part stops this far past the middle of its piece of road, like a truck

  constructor(line) {
    this.line = line;
    this.next = Math.floor(Math.random() * line.stops.length);
    this.trips = [];
    this.busy = 0;
    this.passengers = 4 + Math.floor(Math.random() * 10);
    this.bay = BusRide.BAY;
  }

  // the way to the next stop, from the road a -> b
  plan(map, a, b) {
    const { stops } = this.line;
    for (let k = 0; k < stops.length; k++) {
      const stop = stops[this.next];
      this.next = (this.next + 1) % stops.length;
      const found = Route.shortest(map, a, b, { p: stop.a, q: stop.b, exact: true });
      if (!found) continue;
      this.trips.push({ depot: stop, a: found.way.at(-2) ?? b, b: found.way.at(-1) });
      return found.way;
    }
    return null;
  }

  replan() {
    if (this.trips.length) this.next = this.line.stops.indexOf(this.trips[0].depot);
    this.trips = [];
  }

  // standing at the stop: people get off, and on
  update(bus, away) {
    const there = away != null && away < Delivery.REACH && away > -60;
    if (!there || Math.abs(bus.speed) > 0.05) return;
    const stop = this.trips[0].depot;
    if (this.busy++ == 0) this.passengers -= Math.floor(Math.random() * (this.passengers + 1) * 0.6);
    if (this.busy % 25 == 0 && stop.waiting > 0) {
      stop.waiting--;
      this.passengers = Math.min(60, this.passengers + 1);
    }
    if (this.busy < BusRide.TIME) return;
    this.busy = 0;
    this.trips.shift();
  }
}

// draws buses and the stops
class BusRenderer {
  constructor() {
    this.pictures = new Map();
  }

  static W = 34;
  static FRONT = 50; // the front part, nose up: it has the brain
  static BACK = Trailer.LENGTH; // and the part behind the hinge

  drawBus(ctx, bus) {
    const { W } = BusRenderer;
    const on = !bus.damaged;
    const lights = { brake: on && bus.offGas > 5, blink: on && bus.signal && Car.blink() ? bus.signal : null };
    const put = (o, model, y0) => {
      const pic = Vehicles.picture(model, "#eceff2", lights);
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.rotate(-o.angle);
      ctx.drawImage(pic.canvas, -pic.w / 2, -pic.h / 2 + y0, pic.w, pic.h);
      ctx.restore();
    };
    const { trailer } = bus;
    put(trailer, "busBack", 0);
    // the bellows over the hinge: half way between how both parts point
    const hinge = { x: bus.x + Math.sin(bus.angle) * Trailer.HINGE, y: bus.y + Math.cos(bus.angle) * Trailer.HINGE };
    const turn = Math.atan2(Math.sin(trailer.angle - bus.angle), Math.cos(trailer.angle - bus.angle));
    ctx.save();
    ctx.translate(hinge.x, hinge.y);
    ctx.rotate(-(bus.angle + turn / 2));
    ctx.fillStyle = "#2b2f35";
    ctx.beginPath();
    ctx.roundRect(-W / 2 + 2.5, -6, W - 5, 12, 2);
    ctx.fill();
    ctx.fillStyle = "#454b53";
    for (let y = -4.5; y < 5; y += 3) ctx.fillRect(-W / 2 + 3.5, y, W - 7, 1.2);
    ctx.restore();
    put(bus, "busFront", -5);
    // the number of the line, in a round badge on the roof
    ctx.save();
    ctx.translate(bus.x, bus.y);
    ctx.rotate(-bus.angle);
    ctx.fillStyle = bus.color;
    ctx.beginPath();
    ctx.arc(0, -8, 7, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "800 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(bus.nav.delivery.line.number, 0, -7.5);
    ctx.restore();
  }

  // the shelters, with the people waiting there
  drawStops(ctx, stops, near) {
    for (const s of stops) {
      if (!near(s.center, 200)) continue;
      const at = (u, v) => add(add(s.center, scale(s.along, u)), scale(s.out, v));
      const turn = Math.atan2(s.along.y, s.along.x);
      const roof = at(0, 84);
      ctx.save();
      ctx.translate(roof.x, roof.y);
      ctx.rotate(turn);
      ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
      ctx.fillRect(-26, -6, 56, 18);
      ctx.fillStyle = "rgba(150, 200, 230, 0.8)";
      ctx.strokeStyle = "#4b5563";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-28, -9, 56, 18, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // the sign: a pole with a round head
      const pole = at(-40, 66);
      ctx.fillStyle = "#2f7de1";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pole.x, pole.y, 9, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = "800 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("H", pole.x, pole.y + 0.5);
      // the people waiting
      for (let k = 0; k < s.waiting; k++) {
        const p = at(-18 + (k % 4) * 12, 66 + Math.floor(k / 4) * 9);
        ctx.fillStyle = Person.COLORS[(k * 3 + s.name.length) % Person.COLORS.length];
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 5.5, 4, turn, 0, 7);
        ctx.fill();
        ctx.fillStyle = Person.HAIR[(k + s.name.length) % Person.HAIR.length];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6, 0, 7);
        ctx.fill();
      }
    }
  }
}
