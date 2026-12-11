/* Puts the traffic lights and stop signs where you would expect them: at junctions, in the right
   lane, just before the crossroads (or before the zebra crossing). Which junction gets what is
   different on every visit, and the network never learns where they are: it only sees what its
   eyes see.
     - traffic lights: on every side of the junction
     - stop signs: a T-junction's side road stops for the through road; a crossroads is an all-way stop */
function placeSigns(world, map) {
  world.markings = world.markings.filter((m) => !(m instanceof Stop || m instanceof Light || m instanceof Yield));
  const crossings = world.markings.filter((m) => m instanceof Crossing);
  const BACK = 85; // how far before the middle of the junction you stop

  const junctions = [...map.arms.keys()].filter((j) => map.arms.get(j).length > 2);
  const lonely = (j) => junctions.every((k) => k == j || distance(map.points[k], map.points[j]) > 350);

  // the place to stop on the road from `arm` to junction `j`; null when you'd see it too late
  const stopPlace = (arm, j) => {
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
  const suited = junctions.filter((j) => lonely(j) && map.arms.get(j).every((a) => stopPlace(a, j)));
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
}
