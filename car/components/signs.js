/* Puts the traffic lights and stop signs where you would expect them: at junctions, in the right
   lane, just before the crossroads (or before the zebra crossing). Which junction gets what is
   different on every visit, and the network never learns where they are: it only sees what its
   eyes see.
     - traffic lights: on every side of the junction
     - stop signs: a T-junction's side road stops for the through road; a crossroads is an all-way stop */
class SpeedLimit {
  constructor(center, directionVector, limit, road = null) {
    Object.assign(this, { center, directionVector, limit, type: "limit" });
    // the pieces of road it is for: next to the motorway you can see signs of the exit, too
    this.pieces = road && new Set(road.slice(1).map((p, i) => RoadMap.key(road[i], p)));
    const side = scale(perpendicular(directionVector), 16);
    this.board = [add(center, side), subtract(center, side)];
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.center.x, this.center.y);
    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.beginPath();
    ctx.arc(3, 4, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d52b1e";
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#111";
    ctx.font = `800 ${this.limit > 99 ? 13 : 15}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.limit, 0, 1);
    ctx.restore();
  }
}

function placeSigns(world, map) {
  world.markings = world.markings.filter((m) => !(m instanceof Stop || m instanceof Light || m instanceof Yield || m instanceof SpeedLimit || m.extra));
  const crossings = world.markings.filter((m) => m instanceof Crossing);
  const BACK = 85; // how far before the middle of the junction you stop

  const junctions = [...map.arms.keys()].filter((j) => map.arms.get(j).length > 2 && !map.free.has(j) && !map.merges.has(j));
  const lonely = (j) => junctions.every((k) => k == j || distance(map.points[k], map.points[j]) > 350);

  // the place to stop on the road from `arm` to junction `j`; null when you'd see it too late
  const stopPlace = (arm, j) => {
    if (!map.drives(arm, j)) return null;
    const along = map.heading(arm, j);
    let back = BACK;
    for (const c of crossings) {
      const v = subtract(map.points[j], c.center);
      const d = dot(v, along);
      if (d > 20 && d < 200 && Math.abs(v.x * along.y - v.y * along.x) < 50) back = Math.max(back, d + 45);
    }
    // walk that far back from the junction, around bends if the road has any
    let [a, b] = [arm, j];
    let left = back;
    while (map.length(a, b) < left + 5) {
      const before = map.arms.get(a).filter((c) => c != b);
      if (before.length != 1) return null;
      left -= map.length(a, b);
      [a, b] = [before[0], a];
    }
    const place = { a, b, back: Math.max(left, 2) };
    // and straight for long enough before that, to see it in time to stop
    const here = map.heading(a, b);
    let room = map.length(a, b) - left;
    while (room < 230) {
      const before = map.arms.get(a).filter((c) => c != b);
      if (before.length != 1 || dot(map.heading(before[0], a), here) < 0.94) return null;
      [a, b] = [before[0], a];
      room += map.length(a, b);
    }
    return place;
  };
  const put = (Kind, { a, b, back }) => {
    const p = map.lane(a, b, map.length(a, b) - back);
    const along = map.heading(a, b);
    // a stop sign's line is painted 25 px in front of its middle
    const center = Kind == Stop ? subtract(p, scale(along, 25)) : p;
    world.markings.push(new Kind(center, scale(along, -1), world.roadWidth / 2, 50));
  };

  // lights at a random half of the junctions that have room for them, signs at the others
  const fast = (j) => map.arms.get(j).some((a) => !map.drives(a, j));
  const suited = junctions.filter((j) => !fast(j) && map.arms.get(j).length == 3 && lonely(j) && map.arms.get(j).every((a) => stopPlace(a, j)));
  suited.sort(() => Math.random() - 0.5);
  const withLights = new Set(suited.slice(0, Math.ceil(suited.length * 0.6)));

  for (const j of junctions) {
    const arms = map.arms.get(j);
    const places = arms.map((a) => stopPlace(a, j));

    if (withLights.has(j)) {
      places.forEach((s) => put(Light, s));
      continue;
    }
    let side = arms;
    if (arms.length == 3) {
      // the two arms that line up best are the through road, the other one is the side road
      const bend = (k) => {
        const [x, y] = arms.filter((_, i) => i != k).map((a) => map.heading(j, a));
        return dot(x, y); // -1: a straight line
      };
      const k = [0, 1, 2].sort((x, y) => bend(x) - bend(y))[0];
      side = [arms[k]];
    }
    for (const a of side) {
      const s = places[arms.indexOf(a)];
      if (s) put(Stop, s);
    }
  }

  const farFrom = (p, r) => junctions.every((j) => distance(map.points[j], p) > r);
  for (const c of crossings) c.atJunction = !farFrom(c.center, 260);

  // every road between two junctions gets a speed limit, with a sign on the right where you drive in
  const done = new Set();
  const ends = new Set([...junctions, ...map.free, ...map.merges]); // where one road stops and the next begins
  for (const j of ends) {
    for (const first of map.arms.get(j)) {
      if (done.has(j + ">" + first)) continue;
      const road = [j, first];
      while (!ends.has(road.at(-1)) && map.arms.get(road.at(-1)).length == 2) {
        const on = map.arms.get(road.at(-1)).find((p) => p != road.at(-2));
        if (on === undefined || road.includes(on)) break;
        road.push(on);
      }
      const back = [...road].reverse();
      done.add(j + ">" + first).add(back[0] + ">" + back[1]);
      let length = 0;
      let turns = 0; // the sharpest bend
      for (let i = 0; i < road.length - 1; i++) {
        length += map.length(road[i], road[i + 1]);
        if (i) turns = Math.max(turns, Math.acos(Math.min(1, dot(map.heading(road[i - 1], road[i]), map.heading(road[i], road[i + 1])))));
      }
      if (length < 350) continue;
      const choices = length > 900 && turns < 0.6 ? [70, 70, 50, 30] : [50, 50, 30];
      const key = RoadMap.key(road[0], road[1]);
      const limit = map.motorway.has(key) ? 120 : map.ramps.has(key) ? 50 : map.yards.has(key) ? 30 : choices[Math.floor(Math.random() * choices.length)];
      for (const way of [road, back]) {
        if (!ends.has(way[0]) || !map.drives(way[0], way[1])) continue; // a dead end, or no entry
        if (limit == 120 && map.free.has(way[0]) && !map.motorwayEnds.includes(way[0])) continue; // you are on it already
        let left = map.ramps.has(key) ? 100 : 150; // this far after the junction
        for (let i = 0; i < way.length - 1; i++) {
          const len = map.length(way[i], way[i + 1]);
          if (left < len) {
            const h = map.heading(way[i], way[i + 1]);
            const p = add(map.lane(way[i], way[i + 1], left), scale(new Point(-h.y, h.x), 50));
            world.markings.push(new SpeedLimit(p, scale(h, -1), limit, way));
            break;
          }
          left -= len;
        }
      }
      if (limit == 120 || map.ramps.has(key)) continue;
      // and on a long straight piece there may be a zebra crossing
      for (let i = 0; i < road.length - 1; i++) {
        const len = map.length(road[i], road[i + 1]);
        if (len < 420 || Math.random() < 0.25) continue;
        const h = map.heading(road[i], road[i + 1]);
        const center = add(map.points[road[i]], scale(h, len * (0.4 + Math.random() * 0.2)));
        if (!farFrom(center, 330) || world.markings.some((m) => distance(m.center, center) < 260 && !(m instanceof SpeedLimit))) continue;
        const crossing = new Crossing(center, h, world.roadWidth, 50);
        crossing.extra = true;
        world.markings.push(crossing);
      }
    }
  }
}
