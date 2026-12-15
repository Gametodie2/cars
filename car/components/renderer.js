/* Draws the town. Same world, same cars as World.draw, but it
     - only draws what is on screen
     - works out each distance once instead of on every comparison of a sort
     - keeps the shapes of trees and the pictures of cars instead of making them again every frame
   and it adds shadows, a day and a night. */
class TownRenderer {
  static WALLS = [[246, 238, 222], [233, 214, 190], [214, 222, 226], [226, 196, 172], [240, 240, 236], [205, 212, 196]];
  static ROOFS = [[190, 74, 58], [164, 62, 52], [124, 78, 66], [92, 98, 112], [176, 96, 62]];
  static LAMPS = { red: "255, 50, 40", yellow: "255, 200, 40", green: "50, 255, 110" };

  constructor(world, daylight, scenery) {
    this.season = Seasons.of(world);
    this.tint = this.season.lawn;
    this.scenery = new SceneryRenderer(scenery);
    this.daylight = daylight;
    const boxed = TownRenderer.#boxed;
    this.roads = world.envelopes.map((e) => boxed({ points: e.poly.points, country: !!e.skeleton && e.skeleton.kind == "country" }, e.poly.points));
    const ordinary = TownRenderer.ordinaryRoads(world); // (the motorway is drawn on its own: motorway.js)
    this.motorway = new MotorwayRenderer(world);
    this.buses = new BusRenderer();
    this.rails = new RailRenderer(TownRenderer.#raised);
    this.rails.season = Seasons.of(world);
    this.stops = (world.busLines || []).flatMap((l) => l.stops).filter((s, i, all) => all.indexOf(s) == i);
    this.trucks = new TruckRenderer(world.depots || [], TownRenderer.#raised);
    this.lanes = TownRenderer.#without(ordinary, world, world.oneWay, world.wides).map((s) => boxed({ points: [s.p1, s.p2] }, [s.p1, s.p2]));
    this.downtown = new Downtown(world);
    this.homes = new HomeRenderer(world);
    this.life = new LifeRenderer(world, TownRenderer.#raised);
    this.mall = world.mall;
    this.sites = new SiteRenderer(world.sites || [], TownRenderer.#raised);
    this.farms = new FarmRenderer(world.farms || { plots: [], turbines: [] }, this.season, daylight, TownRenderer.#raised);
    this.world = world;
    this.islands = world.roundabouts || [];
    // what the graphics settings switch off on slower computers (settings.js)
    this.quality = { shadows: true, detail: 2, windows: true, sky: true };
    this.borders = world.roadBorders.map((s) => boxed({ points: [s.p1, s.p2] }, [s.p1, s.p2]));
    this.markings = world.markings
      .filter((m) => !(m instanceof Start))
      // (lamp: a light painted on the road, that changes; all other markings always look the same)
      .map((m) => boxed({ marking: m, lamp: m.draw == Light.prototype.draw }, m.poly ? m.poly.points : [m.center]));
    this.items = [...world.buildings.map((b) => this.#house(b)), ...world.trees.map((t) => this.#tree(t))];
    for (const i of this.items) if (i.site) i.site.item = i;
    this.lamps = TownRenderer.lampsOf(world);
    this.tunnels = new TunnelRenderer(world.tunnels, TownRenderer.#raised);
    this.tunnels.season = this.season;
    this.lightMap = document.createElement("canvas");
    this.carImage = new Image();
    this.carImage.src = "./assets/images/car.png";
    this.carPictures = new Map(); // colour -> picture
    this.glows = new Map(); // colour -> picture
    this.grass = null;
    this.beam = null;
    // what never moves is kept as a picture (groundCache.js): the grass with the water and the
    // flowers, and on top of what floats there the roads and everything painted on them
    this.grassLayer = new GroundCache((ctx, view) => this.#paintGrass(ctx, view), true);
    this.roadLayer = new GroundCache((ctx, view) => this.#paintRoads(ctx, view), false, 88); // (not in the same frame as the grass)
  }

  // which things are in (or at most m px next to) this piece of the world
  static #inside(view) {
    return {
      seen: (o, m) => o.x1 > view.x0 - m && o.x0 < view.x1 + m && o.y1 > view.y0 - m && o.y0 < view.y1 + m,
      near: (p, m) => p.x > view.x0 - m && p.x < view.x1 + m && p.y > view.y0 - m && p.y < view.y1 + m,
    };
  }

  #paintGrass(ctx, view) {
    const { near } = TownRenderer.#inside(view);
    this.#drawGround(ctx, view);
    this.scenery.drawWater(ctx, view, near, !this.quality.detail);
  }

  #paintRoads(ctx, view) {
    const { seen, near } = TownRenderer.#inside(view);
    const { railway } = this;
    this.downtown.drawGround(ctx, near);
    this.homes.drawGardens(ctx, seen, this.tint || TownRenderer.TINT, this.season);
    this.farms.drawGround(ctx, near);
    this.scenery.drawBridges(ctx, near);
    this.trucks.drawYards(ctx, near);
    this.life.drawGround(ctx, near);
    if (railway) this.rails.drawTracks(ctx, railway, seen);
    this.#drawRoads(ctx, seen);
    Cyclist.drawLanes(ctx, this.bikeLanes, seen);
    this.#drawIslands(ctx, near);
    this.homes.drawDrives(ctx, seen);
    this.motorway.draw(ctx, seen);
    if (railway) this.rails.drawCrossings(ctx, railway, near);
    this.trucks.drawBays(ctx, near);
    this.sites.drawGround(ctx, near);
    this.life.drawLines(ctx, near);
    if (this.flat) for (const m of this.markings) if (!m.lamp && seen(m, 60)) m.marking.draw(ctx);
  }

  // the colours of the season (seasons.js can change them)
  static TINT = { lawn: "#78b45a", stripe: "#7fbb61", hedge: "#2f5f2a", hedgeTop: "#4f8a3f" };

  // a number between 0 and 1 that is always the same for the same place
  static hash(x, y) {
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return n - Math.floor(n);
  }

  static #boxed(o, points) {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return Object.assign(o, { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
  }

  static #trace(ctx, points) {
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
  }

  /* the same for something that is only filled: that closes a shape by itself. closePath gets slower
     and slower in a path with many shapes (all lit windows in town...), so not there */
  static #outline(ctx, points) {
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  }

  /* ---- what is in town ---- */

  static houseColors(b) {
    const c = b.base.points[0];
    const pick = (list, r) => list[Math.floor(r * list.length)];
    return {
      wall: pick(TownRenderer.WALLS, TownRenderer.hash(c.x, c.y)),
      roof: pick(TownRenderer.ROOFS, TownRenderer.hash(c.y, c.x)),
    };
  }

  #house(b) {
    const points = b.base.points;
    const middle = average(points[0], points[2]);
    // which way every wall faces
    const normals = points.map((p, i) => {
      const q = points[(i + 1) % 4];
      const n = normalize(new Point(q.y - p.y, p.x - q.x));
      return dot(n, subtract(p, middle)) < 0 ? scale(n, -1) : n;
    });
    const lengths = points.map((p, i) => distance(p, points[(i + 1) % 4]));
    const ridge = [average(points[0], points[1]), average(points[2], points[3])];
    const item = { house: true, points, middle, normals, lengths, ridge, height: b.height, tower: b.tower, site: b.site, solar: Farms.roofPanels(b), ...TownRenderer.houseColors(b), ...(b.tower ? Downtown.colors(points[0]) : {}) };
    return TownRenderer.#boxed(item, points);
  }

  // what kind of tree stands there
  static treeKind(t) {
    const r = TownRenderer.hash(t.center.y, t.center.x);
    return r < 0.45 ? "pine" : r < 0.88 ? "leaf" : "blossom";
  }

  // a round tree: every level is a few overlapping circles, lighter towards the top
  #leafTree(t, kind) {
    const { hash } = TownRenderer;
    const tone = hash(t.center.x, t.center.y);
    const { season } = this;
    const bare = season.bare && kind != "blossom";
    const base = kind == "blossom" ? [214, 132, 158] : season.leaf(tone);
    const levels = [{ path: new Path2D(), color: "#5b4130", k: 0 }];
    levels[0].path.arc(0, 0, 13, 0, 7);
    for (let i = 0; i < 4; i++) {
      const r = [60, 55, 43, 25][i];
      const path = new Path2D();
      const n = i == 3 ? 5 : 8;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 6.283 + tone * 6 + i;
        const size = r * (0.42 + 0.16 * hash(k + t.center.x, i));
        const x = Math.cos(a) * r * 0.62;
        const y = Math.sin(a) * r * 0.62;
        path.moveTo(x + size, y);
        path.arc(x, y, size, 0, 7);
      }
      path.moveTo(r * 0.7, 0);
      path.arc(0, 0, r * 0.7, 0, 7);
      const light = 0.68 + i * 0.16;
      // in winter: thin twigs, and snow on top
      const color = bare ? (i == 3 ? "rgba(244, 247, 250, 0.85)" : `rgba(${base.map((v) => Math.round(v * light))}, ${0.32 + i * 0.08})`) : `rgb(${base.map((v) => Math.min(255, v * light))})`;
      levels.push({ path, color, k: 0.36 + i * 0.11 });
    }
    return TownRenderer.#boxed({ center: t.center, size: t.size, height: t.height * 0.85, levels, round: true }, t.base.points);
  }

  #tree(t) {
    let kind = TownRenderer.treeKind(t);
    // blossom only in its season, and more of it in spring
    if (kind == "blossom" && TownRenderer.hash(t.center.x * 3, t.center.y) > this.season.blossom * 4) kind = "leaf";
    if (kind == "leaf" && this.season.blossom > 0.2 && TownRenderer.hash(t.center.x, t.center.y * 3) < this.season.blossom) kind = "blossom";
    if (kind != "pine") return this.#leafTree(t, kind);
    const tone = TownRenderer.hash(t.center.x, t.center.y);
    const levels = [];
    for (let i = 0; i < 7; i++) {
      const k = i / 6;
      const size = lerp(t.size, 40, k);
      // the same wobbly outline as Tree draws, around 0,0, made once
      const path = new Path2D();
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) {
        const wobble = Math.cos(((a + t.center.x) * size) % 17) ** 2;
        const r = (size / 2) * lerp(0.5, 1, wobble);
        path.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      let color = `rgb(${lerp(24, 92, k) + tone * 34}, ${lerp(66, 176, k) + tone * 10}, ${lerp(52, 72, k) - tone * 18})`;
      if (this.season.snow && k > 0.45) color = `rgb(${[232, 238, 244].map((v) => Math.round(v * (0.86 + k * 0.14)))})`; // snow on the branches
      levels.push({ path, color, k });
    }
    return TownRenderer.#boxed({ center: t.center, size: t.size, height: t.height, levels }, t.base.points);
  }

  // lamp posts along the pavement: { x, y, tip: where the light hangs, over the road }
  // these pieces of road, but not those in the lists (pairs of points of the graph)
  static #without(segments, world, ...lists) {
    const key = (a, b) => (a < b ? a + "," + b : b + "," + a);
    const not = new Set(lists.flatMap((l) => l || []).map(([a, b]) => key(a, b)));
    const index = new Map(world.graph.points.map((p, i) => [p, i]));
    return segments.filter((s) => !not.has(key(index.get(s.p1), index.get(s.p2))));
  }

  static #isWide(world, s) {
    const { points } = world.graph;
    const key = (a, b) => [a, b].map((p) => p.x + " " + p.y).sort().join();
    world.wideOnes ||= new Set((world.wides || []).map(([a, b]) => key(points[a], points[b])));
    return world.wideOnes.has(key(s.p1, s.p2));
  }

  static ordinaryRoads(world) {
    return TownRenderer.#without(world.graph.segments, world, world.motorways, world.ramps, world.bridges);
  }

  static lampsOf(world) {
    return TownRenderer.lampPosts(world, TownRenderer.#without(world.graph.segments, world, world.motorways, world.ramps, world.bridges, world.countrys)).filter(
      (l) =>
        ![...(world.depots || []), ...(world.mall ? [world.mall] : [])].some((d) => distance(l, d.door) < 330) &&
        !(world.tunnels || []).some((t) => t.covers(l, 25)) &&
        !(world.railway ? world.railway.points : []).some(([x, y]) => Math.hypot(x - l.x, y - l.y) < 90)
    );
  }

  static lampPosts(world, along = world.graph.segments) {
    const posts = [];
    const { segments } = world.graph;
    along.forEach((s, i) => {
      const len = s.length();
      if (len < 90) return;
      const d = s.directionVector();
      const n = perpendicular(d);
      const count = Math.max(1, Math.round(len / 300));
      for (let k = 0; k < count; k++) {
        const side = (k + i) % 2 ? 1 : -1;
        const on = add(s.p1, scale(d, (len * (k + 0.5)) / count));
        const wide = TownRenderer.#isWide(world, s) ? 50 : 0;
      const p = add(on, scale(n, side * (78 + wide)));
        if (posts.some((q) => distance(p, q) < 190)) continue;
        if (segments.some((o) => o.distanceToPoint(p) < (along.includes(o) ? 74 + (TownRenderer.#isWide(world, o) ? 50 : 0) : 110))) continue;
        posts.push({ x: p.x, y: p.y, tip: add(on, scale(n, side * (40 + wide))) });
      }
    });
    return posts;
  }

  /* ---- every frame ---- */

  // ctx is already set up by the viewport: 1 unit = 1 px of the world
  draw(ctx, viewport, { cars, people, bestCar, dpr, railway, senses = true }) {
    const { zoom } = viewport;
    this.zoom = zoom;
    const eye = (this.eye = scale(viewport.getOffset(), -1));
    const w = (ctx.canvas.width / dpr / 2) * zoom;
    const h = (ctx.canvas.height / dpr / 2) * zoom;
    const view = (this.view = { x0: eye.x - w, y0: eye.y - h, x1: eye.x + w, y1: eye.y + h });
    const { seen, near } = TownRenderer.#inside(view);

    // things that stand up lean away from the middle of the screen, so what is outside it stays
    // outside; only its shadow can fall into view
    const shady = this.items.filter((i) => seen(i, 200));
    const items = shady.filter((i) => seen(i, 40));
    for (const i of items) i.away = i.house ? TownRenderer.#away(i.points, eye) : distance(i.center, eye) - i.size / 3;
    items.sort((a, b) => b.away - a.away); // far to near
    const visible = {
      items,
      shady,
      markings: this.markings.filter((m) => seen(m, 60)),
      lamps: this.lamps.filter((l) => near(l, 260)),
      cars: cars.filter((c) => near(c, 350)),
      people: people.filter((p) => !p.inside && p.place != "deck" && near(p, 30)),
    };

    // the colours of the traffic flow and the blue line of a truck go under what is painted on the road
    const route = bestCar.truck || bestCar.bus;
    this.flat = !this.heat && !route;
    this.railway = railway;
    const now = performance.now();
    const sharp = dpr / zoom;
    const { detail } = this.quality;
    this.grassLayer.draw(ctx, sharp, "" + detail, now);
    this.scenery.drawGround(ctx, view, near, detail > 0);
    this.roadLayer.draw(ctx, sharp, detail + "," + this.flat, now);
    this.downtown.drawAlive(ctx, near);
    this.sites.drawFlat(ctx, near, eye);
    this.farms.drawFlat(ctx, near, detail > 0 && zoom / dpr < 2.6);
    this.homes.drawParked(ctx, seen, this.quality.shadows ? this.daylight.shadow : null);
    this.life.drawParked(ctx, near);
    if (this.heat) this.#drawHeat(ctx, near);
    this.tunnels.look(bestCar);
    this.tunnels.drawInside(ctx, seen, (c) => this.#glow(c), eye, this.daylight.shadow);
    if (railway) this.rails.drawCutting(ctx, railway, near, eye, this.daylight.shadow);
    if (route) this.trucks.drawRoute(ctx, bestCar);
    for (const m of visible.markings) if (m.lamp || !this.flat) m.marking.draw(ctx);
    if (this.game) this.game.drawUnder(ctx);
    this.#drawShadows(ctx, visible);
    if (this.quality.shadows) this.sites.drawShadows(ctx, near, this.daylight.shadow);
    if (this.quality.shadows) this.farms.drawShadows(ctx, near, this.world.energy);
    const tiny = zoom / dpr > 2.4; // from this far away people are a few pixels: no arms and legs
    for (const p of visible.people) p.draw(ctx, tiny);
    if (senses) this.#drawSenses(ctx, bestCar);
    else this.#drawMark(ctx, bestCar);
    for (const c of visible.cars) if (!c.above) this.#drawCar(ctx, c);
    if (railway) this.rails.drawTrains(ctx, railway, near);
    const grass = () => this.grassLayer.draw(ctx, sharp, "" + detail, now);
    this.tunnels.drawTops(ctx, seen, eye, grass);
    if (railway) this.rails.drawTop(ctx, railway, near, eye, grass);
    this.scenery.drawParapets(ctx, near, eye, TownRenderer.#raised);
    this.motorway.drawBridges(ctx, near);
    for (const c of visible.cars) if (c.above) this.#drawCar(ctx, c);
    for (const m of visible.markings) if (m.marking.drawAbove) m.marking.drawAbove(ctx);
    if (this.map && this.map.closed.size) this.#drawRoadworks(ctx, near);
    for (const c of visible.cars) if (c.truck) this.trucks.drawBusy(ctx, c);
    this.buses.drawStops(ctx, this.stops, near);
    this.trucks.drawDepots(ctx, near, eye);
    this.life.drawMall(ctx, near, eye);
    this.sites.drawFence(ctx, near, eye);
    this.farms.drawTall(ctx, near, eye, this.world.energy);
    if (railway) this.rails.drawStations(ctx, railway, near, eye);
    this.#drawLampPosts(ctx, visible.lamps, eye);
    for (const i of items) {
      if (i.site && i.site.phase.i < 3) this.sites.drawBuilding(ctx, i.site, eye);
      else if (i.house) this.#drawHouse(ctx, i, eye);
      else this.#drawTree(ctx, i, eye);
      if (i.site) this.sites.drawFinish(ctx, i.site, eye);
    }
    this.sites.drawCranes(ctx, near, eye);
    this.farms.drawTurbines(ctx, near, eye, this.world.energy);
    if (this.quality.sky) this.scenery.drawSky(ctx, this.daylight, near);
    this.#drawLight(ctx, visible, eye, zoom, dpr);
    if (this.game) this.game.drawOver(ctx);
    if (this.quality.detail) this.#grade(ctx, dpr);
  }

  /* the finish: the light a little warmer in the middle and darker towards the corners, like a
     photo. On the whole screen, after everything else */
  #grade(ctx, dpr) {
    const { width, height } = ctx.canvas;
    if (!this.vignette || this.vignette.w != width || this.vignette.h != height) {
      const v = document.createElement("canvas");
      v.width = Math.max(1, Math.round(width / 4));
      v.height = Math.max(1, Math.round(height / 4));
      const g = v.getContext("2d");
      const r = Math.hypot(v.width, v.height) / 2;
      const soft = g.createRadialGradient(v.width / 2, v.height / 2, r * 0.35, v.width / 2, v.height / 2, r);
      soft.addColorStop(0, "rgba(255, 236, 200, 0.05)");
      soft.addColorStop(0.55, "rgba(255, 236, 200, 0)");
      soft.addColorStop(1, "rgba(18, 28, 40, 0.32)");
      g.fillStyle = soft;
      g.fillRect(0, 0, v.width, v.height);
      // kept as big as the screen: putting that down is much less work than stretching it every time
      const full = document.createElement("canvas");
      full.width = width;
      full.height = height;
      const big = full.getContext("2d");
      big.drawImage(v, 0, 0, width, height);
      full.addEventListener("contextrestored", () => (this.vignette = null));
      if (this.vignette) this.vignette.canvas.width = 0;
      this.vignette = { canvas: full, w: width, h: height };
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.vignette.canvas, 0, 0);
    ctx.restore();
  }

  // the one you follow, when the brain is closed: a soft ring on the road under it
  #drawMark(ctx, car) {
    if (!car || car.damaged || car.inside) return;
    const r = car instanceof Person ? 15 : car.truck || car.bus ? 60 : 38;
    ctx.save();
    const glow = ctx.createRadialGradient(car.x, car.y, r * 0.55, car.x, car.y, r);
    glow.addColorStop(0, "rgba(255, 255, 255, 0)");
    glow.addColorStop(0.8, "rgba(255, 255, 255, 0.22)");
    glow.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(car.x, car.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // how far p is from the edge of a polygon, without making any objects
  static #away(points, p) {
    let best = Infinity;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
    }
    return best;
  }

  // a square of grass that fits next to itself
  static #grassTile(season) {
    const { grass, flowers } = season;
    const S = 512;
    const tile = document.createElement("canvas");
    tile.width = tile.height = S;
    const g = tile.getContext("2d");
    const r = (i, k) => TownRenderer.hash(i * 1.37, k * 7.91);
    g.fillStyle = grass.base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) {
      const rad = 50 + r(i, 3) * 90;
      const c = i % 2 ? grass.light : grass.dark;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const x = r(i, 1) * S + ox;
          const y = r(i, 2) * S + oy;
          const soft = g.createRadialGradient(x, y, 0, x, y, rad);
          soft.addColorStop(0, `rgba(${c}, 0.4)`);
          soft.addColorStop(1, `rgba(${c}, 0)`);
          g.fillStyle = soft;
          g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
      }
    }
    for (let i = 0; i < 2400; i++) {
      g.fillStyle = grass.blade[i % 2];
      g.save();
      g.translate(r(i, 5) * S, r(i, 6) * S);
      g.rotate((r(i, 8) - 0.5) * 0.9);
      g.fillRect(0, 0, 1.6, 3 + r(i, 7) * 5);
      g.restore();
    }
    // a few small flowers
    for (let i = 0; i < flowers.count; i++) {
      g.fillStyle = flowers.colors[i % 3];
      g.beginPath();
      g.arc(r(i, 11) * S, r(i, 12) * S, 1.6, 0, Math.PI * 2);
      g.fill();
    }
    return tile;
  }

  // asphalt: grey with grit, light and dark, and patches where it was mended
  static #asphaltTile() {
    const S = 256;
    const tile = document.createElement("canvas");
    tile.width = tile.height = S;
    const g = tile.getContext("2d");
    const r = (i, k) => TownRenderer.hash(i * 2.13, k * 5.37);
    g.fillStyle = "#6b6f76";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 14; i++) {
      const rad = 30 + r(i, 3) * 70;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const x = r(i, 1) * S + ox;
          const y = r(i, 2) * S + oy;
          const soft = g.createRadialGradient(x, y, 0, x, y, rad);
          const c = i % 3 ? "60, 63, 70" : "128, 130, 134";
          soft.addColorStop(0, `rgba(${c}, 0.16)`);
          soft.addColorStop(1, `rgba(${c}, 0)`);
          g.fillStyle = soft;
          g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
      }
    }
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = i % 3 ? "rgba(30, 32, 38, 0.22)" : "rgba(200, 200, 205, 0.18)";
      const s = 1 + r(i, 9) * 1.6;
      g.fillRect(r(i, 5) * S, r(i, 6) * S, s, s);
    }
    return tile;
  }

  // the pavement: square tiles, a few a bit darker
  static #pavingTile() {
    const S = 96;
    const T = 24;
    const tile = document.createElement("canvas");
    tile.width = tile.height = S;
    const g = tile.getContext("2d");
    const r = (i, k) => TownRenderer.hash(i * 3.71, k * 1.93);
    g.fillStyle = "#d3cdbf";
    g.fillRect(0, 0, S, S);
    for (let y = 0, i = 0; y < S; y += T) {
      for (let x = 0; x < S; x += T, i++) {
        const v = r(i, 1);
        if (v < 0.25) {
          g.fillStyle = "rgba(120, 110, 95, 0.12)";
          g.fillRect(x, y, T, T);
        } else if (v > 0.85) {
          g.fillStyle = "rgba(255, 255, 255, 0.18)";
          g.fillRect(x, y, T, T);
        }
      }
    }
    g.strokeStyle = "rgba(110, 102, 88, 0.35)";
    g.lineWidth = 1.2;
    g.beginPath();
    for (let k = 0; k <= S; k += T) {
      g.moveTo(k, 0);
      g.lineTo(k, S);
      g.moveTo(0, k);
      g.lineTo(S, k);
    }
    g.stroke();
    return tile;
  }

  #drawGround(ctx, view) {
    if (!this.grass) this.grass = ctx.createPattern(TownRenderer.#grassTile(this.season), "repeat");
    const { x0, y0, x1, y1 } = view;
    ctx.fillStyle = this.grass;
    ctx.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4);
  }

  // every road in one go: pavement, kerb, asphalt, then the lines
  #drawRoads(ctx, seen) {
    const lines = (list) => {
      ctx.beginPath();
      for (const o of list) {
        if (!seen(o, 10)) continue;
        ctx.moveTo(o.points[0].x, o.points[0].y);
        ctx.lineTo(o.points[1].x, o.points[1].y);
      }
      ctx.stroke();
    };
    ctx.lineJoin = "round";
    ctx.lineCap = "butt";
    // out in the country: no pavement, a verge of grass and grit
    ctx.beginPath();
    for (const o of this.roads) if (o.country && seen(o, 60)) TownRenderer.#trace(ctx, o.points);
    for (const [width, color] of this.season.snow ? [[58, "#dcdcd6"], [26, "#c9c3b7"]] : [[58, "rgba(150, 156, 92, 0.55)"], [26, "#a89c78"], [9, "#8d8467"]]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    ctx.beginPath();
    for (const o of this.roads) if (!o.country && seen(o, 60)) TownRenderer.#trace(ctx, o.points);
    // the grit and the tiles only close up: from far away you do not see them, and they cost time
    const fine = this.quality.detail > 0 && this.zoom < 2.2;
    if (fine && !this.asphalt) {
      this.asphalt = ctx.createPattern(TownRenderer.#asphaltTile(), "repeat");
      this.paving = ctx.createPattern(TownRenderer.#pavingTile(), "repeat");
    }
    // a soft shadow on the grass along the edge of the pavement
    if (fine) {
      ctx.lineWidth = 70;
      ctx.strokeStyle = "rgba(30, 50, 20, 0.12)";
      ctx.stroke();
    }
    for (const [width, color] of [[60, "#8f8b80"], [54, fine ? this.paving : "#cfc9bb"], [10, "#a39e92"]]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    for (const o of this.roads) if (o.country && seen(o, 60)) TownRenderer.#trace(ctx, o.points);
    ctx.fillStyle = fine ? this.asphalt : "#6d7178";
    ctx.fill();
    if (fine) {
      // the kerb throws a little shadow on the road
      ctx.save();
      ctx.clip();
      ctx.lineWidth = 9;
      ctx.strokeStyle = "rgba(20, 22, 28, 0.28)";
      lines(this.borders); // the outline of all roads together: the pieces overlap
      ctx.restore();
    }
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 3;
    lines(this.borders);
    ctx.setLineDash([18, 16]);
    lines(this.lanes);
    ctx.setLineDash([]);
    this.downtown.drawLines(ctx);
  }

  /* the traffic flow over the roads: green where the cars drive as fast as they may, red where
     they stand still. `this.heat`: piece of road -> { flow } (Town) */
  #drawHeat(ctx, near) {
    const { map, heat } = this;
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(24, 9 * (this.zoom || 1)); // still easy to see from far away
    ctx.globalAlpha = 0.6;
    for (const [key, { flow }] of heat) {
      const [a, b] = key.split(",").map(Number);
      const p = map.points[a];
      const q = map.points[b];
      if (!p || !q || (!near(p, 400) && !near(q, 400))) continue;
      const f = Math.max(0, Math.min(1, flow));
      ctx.strokeStyle = `hsl(${Math.round(f * 120)}, 85%, 48%)`;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // a closed road: red and white barriers across both ends, and cones along it
  #drawRoadworks(ctx, near) {
    const { map } = this;
    for (const key of map.closed) {
      const [a, b] = key.split(",").map(Number);
      const p = map.points[a];
      const q = map.points[b];
      if (!near(p, 300) && !near(q, 300)) continue;
      const h = normalize(subtract(q, p));
      const n = { x: -h.y, y: h.x };
      const len = distance(p, q);
      for (const [o, s] of [[p, 1], [q, -1]]) {
        const c = add(o, scale(h, s * Math.min(70, len / 3)));
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(Math.atan2(n.y, n.x));
        ctx.fillStyle = "#fff";
        ctx.fillRect(-46, -5, 92, 10);
        ctx.fillStyle = "#e0261b";
        for (let x = -46; x < 46; x += 23) ctx.fillRect(x, -5, 11.5, 10);
        ctx.restore();
      }
      ctx.fillStyle = "#ff7a1a";
      for (let d = 110; d < len - 100; d += 70) {
        const c = add(add(p, scale(h, d)), scale(n, 22));
        ctx.beginPath();
        ctx.arc(c.x, c.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // the middle of a roundabout: a kerb, grass and a ring of flowers
  #drawIslands(ctx, near) {
    for (const { x, y, r } of this.islands) {
      if (!near({ x, y }, r + 60)) continue;
      const disc = (radius, color) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, 7);
        ctx.fill();
      };
      disc(r - 50, "#a39e92");
      disc(r - 58, "#cfc9bb");
      disc(r - 72, "#77b35a");
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2;
        const color = ["#f25f5c", "#ffe066", "#f7a8d8", "#ffffff"][k % 4];
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * (r - 92), y + Math.sin(a) * (r - 92), 5, 0, 7);
        ctx.fill();
      }
    }
  }

  /* ---- shadows ---- */

  static #hull(points) {
    const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    const half = (list) => {
      const out = [];
      for (const q of list) {
        while (out.length > 1) {
          const a = out[out.length - 2];
          const b = out[out.length - 1];
          if ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x) > 0) break;
          out.pop();
        }
        out.push(q);
      }
      out.pop();
      return out;
    };
    return [...half(p), ...half(p.reverse())];
  }

  // the outline of a shadow on the ground; kept until the sun has moved on a bit
  #shadowOf(i, { x, y }) {
    const key = Math.round(x * 60) + "," + Math.round(y * 60) + (i.site ? "," + Math.round(i.site.high / 4) : "");
    if (i.shadowKey == key) return i.shadow;
    const at = (p, up) => ({ x: p.x + x * up, y: p.y + y * up });
    const ring = (c, r, n) => Array.from({ length: n }, (_, k) => translate(c, (k / n) * Math.PI * 2, r));
    const points = i.house
      ? [...i.points, ...i.points.map((p) => at(p, i.site ? i.site.high : i.tower ? 190 : 75)), ...(i.tower ? [] : i.ridge.map((p) => at(p, 120)))]
      : [...ring(i.center, 58, 12), ...ring(at(i.center, i.round ? 75 : 170), i.round ? 55 : 14, i.round ? 12 : 6)];
    i.shadowKey = key;
    return (i.shadow = TownRenderer.#hull(points));
  }

  #drawShadows(ctx, { shady, cars, people }) {
    const { shadow } = this.daylight;
    if (shadow.alpha < 0.02 || !this.quality.shadows) return;
    const color = `rgba(16, 22, 48, ${shadow.alpha})`;
    ctx.fillStyle = color;
    ctx.beginPath(); // all in one path, so overlapping shadows don't get darker
    for (const i of shady) TownRenderer.#outline(ctx, this.#shadowOf(i, shadow));
    for (const c of cars.flatMap((c) => (c.trailer ? [c, c.trailer] : [c]))) {
      const sin = Math.sin(c.angle);
      const cos = Math.cos(c.angle);
      const pts = [];
      for (const up of [0, 22]) {
        const m = c.model && !c.truck && !c.bus && Vehicles.MODELS[c.model];
        const [mw, ml] = m ? [(m.wid / 2) * Vehicles.SCALE * (m.scale || 1), (m.len / 2) * Vehicles.SCALE * (m.scale || 1)] : [13, 24]; // as big as the model
        for (const [x, y] of c.truck === true ? [[-15, -36], [15, -36], [15, 36], [-15, 36]] : c.bus ? [[-15, -28], [15, -28], [15, 24], [-15, 24]] : [[-mw, -ml], [mw, -ml], [mw, ml], [-mw, ml]]) {
          pts.push({ x: c.x + x * cos + y * sin + shadow.x * up, y: c.y - x * sin + y * cos + shadow.y * up });
        }
      }
      TownRenderer.#outline(ctx, TownRenderer.#hull(pts));
    }
    ctx.fill();
    ctx.lineCap = "round";
    ctx.strokeStyle = color;
    ctx.lineWidth = 9;
    ctx.beginPath();
    for (const p of people) {
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + shadow.x * 24, p.y + shadow.y * 24);
    }
    ctx.stroke();
  }

  /* ---- cars ---- */

  // the rays, shifted along with a car that is drawn halfway between two steps
  #drawSenses(ctx, car) {
    if (car instanceof Person) {
      // a ring around the one you follow
      ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(car.x, car.y, 15, 0, Math.PI * 2);
      ctx.stroke();
      car.drawSenses(ctx);
      return;
    }
    const from = car.sensor.rays[0] && car.sensor.rays[0][0];
    if (!from) return;
    ctx.save();
    if (distance(from, car) < 20) ctx.translate(car.x - from.x, car.y - from.y);
    ctx.lineWidth = 3;
    ctx.lineCap = "butt";
    car.sensor.draw(ctx, "yellow", true);
    car.eyes.draw(ctx);
    ctx.restore();
  }

  #carPicture(color) {
    const img = this.carImage;
    if (!img.complete || !img.naturalWidth) return null;
    if (!this.carPictures.has(color)) {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      if (color) {
        g.globalCompositeOperation = "multiply";
        g.fillStyle = color;
        g.fillRect(0, 0, c.width, c.height);
        g.globalCompositeOperation = "destination-in";
        g.drawImage(img, 0, 0);
      }
      this.carPictures.set(color, c);
    }
    return this.carPictures.get(color);
  }

  #drawCar(ctx, car) {
    if (car.truck) this.trucks.drawTruck(ctx, car);
    if (car.bus) this.buses.drawBus(ctx, car);
    // a car of its own model (vehicles.js), with its own brake lights, indicators and light bar;
    // trucks and buses draw themselves
    if (!car.truck && !car.bus && car.model) {
      const on = !car.damaged;
      const loud = car.emergency && (car.emergency.siren || car.scene);
      const model = Vehicles.picture(car.model, car.damaged && !car.handled ? Vehicles.WRECK : car.color, {
        brake: on && car.offGas > 5,
        blink: on && car.signal && Car.blink() ? car.signal : null,
        siren: on && (loud || (car.towTruck && car.call)) ? (Math.floor(performance.now() / 200) % 2 ? 1 : 2) : 0,
      });
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(-car.angle);
      // into (or out of) an underground garage
      if (car.glide && car.fade) ctx.globalAlpha = Math.max(0, Math.min(1, 4 * (car.fade < 0 ? 1 - car.glide.t : car.glide.t)));
      ctx.drawImage(model.canvas, -model.w / 2, -model.h / 2, model.w, model.h);
      if (car.cargo) {
        // the wreck on the back of the tow truck
        const wreck = Vehicles.picture(car.cargo.model, car.cargo.color);
        ctx.drawImage(wreck.canvas, -wreck.w / 2, -wreck.h / 2 + 12, wreck.w, wreck.h);
      }
      if (car.handled) {
        // hazard lights, and a bit of smoke
        if (Car.blink()) {
          ctx.globalCompositeOperation = "lighter";
          for (const s of [-1, 1]) for (const e of [-1, 1]) ctx.drawImage(this.#glow("255, 170, 0"), s * (model.wid / 2 - 2) - 10, e * (model.len / 2 - 4) - 10, 20, 20);
          ctx.globalCompositeOperation = "source-over";
        }
        for (let k = 0; k < 4; k++) {
          const t = (performance.now() / 2600 + k / 4) % 1;
          ctx.fillStyle = `rgba(90, 92, 98, ${0.3 * (1 - t)})`;
          ctx.beginPath();
          ctx.arc(Math.sin(k * 2 + t * 3) * 5, -model.len / 2 + 6 - t * 22, 4 + t * 12, 0, 7);
          ctx.fill();
        }
      }
      if (this.daylight.dark > 0.3 && on) {
        // headlights at night, at the front corners
        ctx.globalCompositeOperation = "lighter";
        for (const s of [-1, 1]) ctx.drawImage(this.#glow("255, 244, 214"), s * (model.wid / 2 - 3) - 8, -model.len / 2 - 6, 16, 16);
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.restore();
      return;
    }
    const picture = car.trailer || this.#carPicture(car.damaged ? null : car.color);
    if (!picture) return;
    const w = car.width / 2;
    const h = car.height / 2;
    const lamp = (x, y, color, size) => {
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(this.#glow(color), x - size, y - size, size * 2, size * 2);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = `rgb(${color})`;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    };
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(-car.angle);
    if (!car.truck && !car.bus) ctx.drawImage(picture, -w, -h, w * 2, h * 2);
    for (const s of [-1, 1]) {
      if (car.offGas > 5 && !car.trailer) lamp(s * (w - 7), h - 2, "255, 42, 42", 15);
      if (this.daylight.dark > 0.3 && !car.damaged) lamp(s * (w - 7), -h + 4, "255, 244, 214", 10);
    }
    if (car.signal && Car.blink() && !car.trailer) {
      const x = car.signal == "left" ? -w + 4 : w - 4;
      for (const y of car.trailer ? [-h + 5] : [-h + 5, h - 5]) lamp(x, y, "255, 170, 0", 15);
    }
    ctx.restore();
  }

  /* ---- things that stand up ---- */

  // where something `up` px above the ground seems to be, seen from above the car
  static #raised(p, eye, up) {
    const dx = p.x - eye.x;
    const dy = p.y - eye.y;
    const d = Math.hypot(dx, dy) || 1;
    const k = (up * Math.atan(d / 300)) / (Math.PI / 2) / d;
    return { x: p.x + dx * k, y: p.y + dy * k };
  }

  #drawLampPosts(ctx, lamps, eye) {
    ctx.lineCap = "round";
    ctx.strokeStyle = "#3b4048";
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const l of lamps) {
      const top = TownRenderer.#raised(l, eye, 90);
      l.head = TownRenderer.#raised(l.tip, eye, 95);
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(top.x, top.y);
      ctx.lineTo(l.head.x, l.head.y);
    }
    ctx.stroke();
    ctx.fillStyle = this.daylight.dark > 0.3 ? "#ffe9b0" : "#d9dde2";
    for (const l of lamps) {
      ctx.beginPath();
      ctx.arc(l.head.x, l.head.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  #drawTree(ctx, t, eye) {
    const top = TownRenderer.#raised(t.center, eye, t.height);
    const few = this.quality.detail < 2;
    t.levels.forEach((level, i) => {
      if (few && i % 2 && i != t.levels.length - 1) return; // fewer layers: looks nearly the same
      const x = lerp(t.center.x, top.x, level.k);
      const y = lerp(t.center.y, top.y, level.k);
      ctx.translate(x, y);
      ctx.fillStyle = level.color;
      ctx.fill(level.path);
      ctx.translate(-x, -y);
    });
  }

  // the outside of a house as seen from here: the walls that face you, and the roof
  #shape(b, eye) {
    const top = b.points.map((p) => TownRenderer.#raised(p, eye, b.height * (b.tower ? 1 : 0.6)));
    const ridge = b.ridge.map((p) => TownRenderer.#raised(p, eye, b.height));
    const walls = [];
    b.points.forEach((p, i) => {
      if (dot(b.normals[i], subtract(eye, p)) <= 0) return;
      const j = (i + 1) % 4;
      const gable = b.tower ? null : i == 0 ? ridge[0] : i == 2 ? ridge[1] : null;
      walls.push({ i, quad: [p, b.points[j], top[j], top[i]], gable });
    });
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const list of [b.points, top, ridge]) {
      for (const p of list) {
        box.x0 = Math.min(box.x0, p.x);
        box.y0 = Math.min(box.y0, p.y);
        box.x1 = Math.max(box.x1, p.x);
        box.y1 = Math.max(box.y1, p.y);
      }
    }
    if (b.tower) return { walls, box, roof: [{ quad: top, n: new Point(0, 0) }] };
    const roof = [
      { quad: [top[0], top[3], ridge[1], ridge[0]], i: 3, n: b.normals[3] },
      { quad: [top[1], top[2], ridge[1], ridge[0]], i: 1, n: b.normals[1] },
    ];
    // the slope on the far side goes first
    const facing = (r) => dot(r.n, subtract(eye, b.middle));
    roof.sort((p, q) => facing(p) - facing(q));
    return { walls, box, roof };
  }

  // two rows of windows in a wall
  static #windows(b, { i, quad }) {
    const [a, c, d, e] = quad;
    const at = (u, v) => {
      const x = a.x + (c.x - a.x) * u;
      const y = a.y + (c.y - a.y) * u;
      return { x: x + (e.x + (d.x - e.x) * u - x) * v, y: y + (e.y + (d.y - e.y) * u - y) * v };
    };
    const count = Math.max(1, Math.round(b.lengths[i] / (b.tower ? 34 : 50)));
    const du = (b.tower ? 0.36 : 0.24) / count;
    const out = [];
    const floors = b.tower ? Math.round(b.height / 42) : 0;
    const rows = b.tower ? Array.from({ length: floors }, (_, k) => (k + 0.2) / floors) : [0.14, 0.59];
    const high = b.tower ? 0.6 / floors : 0.27;
    for (const [row, v] of rows.entries()) {
      for (let k = 0; k < count; k++) {
        const u = (k + 0.5) / count;
        out.push({ quad: [at(u - du, v), at(u + du, v), at(u + du, v + high), at(u - du, v + high)], id: i * 31 + row * (b.tower ? 13 : 7) + k });
      }
    }
    return out;
  }

  // the colours of a house in this light; kept until the sun has moved on a bit
  #houseLight(b) {
    const { shadow } = this.daylight;
    const key = Math.round(shadow.x * 200) * 1000 + Math.round(shadow.y * 200);
    if (b.light && b.light.key == key) return b.light;
    const sun = normalize(new Point(-shadow.x, -shadow.y)); // towards the sun
    const rgb = (c, k) => `rgb(${c.map((v) => Math.min(255, Math.round(v * k)))})`;
    const lit = (n, low, high) => lerp(low, high, (dot(n, sun) + 1) / 2);
    const snow = this.season.snow;
    const roof = snow ? [228, 234, 240] : b.roof; // snow on it
    return (b.light = {
      key,
      walls: b.normals.map((n) => rgb(b.wall, lit(n, 0.72, 1.05))),
      roofs: b.normals.map((n) => {
        const k = lit(n, 0.74, 1.1);
        return { fill: rgb(roof, k), edge: snow ? rgb(b.roof, k * 0.84) : rgb(roof, k * 0.84) };
      }),
    });
  }

  #drawHouse(ctx, b, eye) {
    b.shape = this.#shape(b, eye);
    const light = this.#houseLight(b);
    const { detail, windows } = this.quality;
    ctx.lineJoin = "round";
    for (const wall of b.shape.walls) {
      const [p, q, r, s] = wall.quad;
      ctx.fillStyle = ctx.strokeStyle = light.walls[wall.i];
      ctx.lineWidth = 1;
      ctx.beginPath();
      TownRenderer.#trace(ctx, wall.gable ? [p, q, r, wall.gable, s] : wall.quad);
      ctx.fill();
      ctx.stroke();
      wall.windows = detail || (windows && this.daylight.dark > 0.05) ? TownRenderer.#windows(b, wall) : [];
      if (!detail) continue;
      ctx.fillStyle = b.glass || "#5c7386";
      ctx.strokeStyle = b.tower ? "rgba(255, 255, 255, 0.22)" : "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = b.tower ? 1 : 2;
      ctx.beginPath();
      for (const win of wall.windows) TownRenderer.#trace(ctx, win.quad);
      ctx.stroke();
      ctx.fill();
    }
    if (b.tower) return Downtown.drawRoof(ctx, b);
    for (const { quad, i } of b.shape.roof) {
      ctx.fillStyle = light.roofs[i].fill;
      ctx.strokeStyle = light.roofs[i].edge;
      ctx.lineWidth = 5;
      ctx.beginPath();
      TownRenderer.#trace(ctx, quad);
      ctx.fill();
      ctx.stroke();
      // some houses make their own power
      if (b.solar && i == 0) {
        const at = (u, v) => lerp2D(lerp2D(quad[0], quad[1], u), lerp2D(quad[3], quad[2], u), v);
        FarmRenderer.panels(ctx, at, 0.2, 0.8, 0.2, 0.78, 5, 2, this.daylight.sun);
        continue;
      }
      // rows of tiles
      if (!detail) continue;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let t = 0.2; t < 0.95; t += 0.2) {
        ctx.moveTo(lerp(quad[0].x, quad[3].x, t), lerp(quad[0].y, quad[3].y, t));
        ctx.lineTo(lerp(quad[1].x, quad[2].x, t), lerp(quad[1].y, quad[2].y, t));
      }
      ctx.stroke();
    }
  }

  /* ---- light ---- */

  // a soft round spot of light
  #glow(color) {
    if (!this.glows.has(color)) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      soft.addColorStop(0, `rgba(${color}, 0.9)`);
      soft.addColorStop(0.4, `rgba(${color}, 0.35)`);
      soft.addColorStop(1, `rgba(${color}, 0)`);
      g.fillStyle = soft;
      g.fillRect(0, 0, 64, 64);
      this.glows.set(color, c);
    }
    return this.glows.get(color);
  }

  // what two headlights shine on: they are at the bottom, pointing up
  #headlights() {
    if (this.beam) return this.beam;
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    g.filter = "blur(7px)";
    for (const x of [116, 140]) {
      const soft = g.createRadialGradient(x, 246, 0, x, 246, 240);
      soft.addColorStop(0, "rgba(255, 240, 205, 1)");
      soft.addColorStop(0.5, "rgba(255, 236, 195, 0.6)");
      soft.addColorStop(1, "rgba(255, 236, 195, 0)");
      g.fillStyle = soft;
      g.beginPath();
      g.moveTo(x, 246);
      g.arc(x, 246, 240, -Math.PI / 2 - 0.36, -Math.PI / 2 + 0.36);
      g.fill();
    }
    return (this.beam = c);
  }

  /* The light on everything: the colour of the sky plus a spot for every lamp. It is multiplied with
     what is already drawn. Normally a small picture (a third of the size: it is blurry anyway) that the
     graphics card stretches. Without a card that stretching is the slowest thing of all, so then, once
     the night stays the same, the light of the lamps is kept as a picture as big as the screen */
  #drawLight(ctx, visible, eye, zoom, dpr) {
    const { tint, dark } = this.daylight;
    if (Math.min(...tint) > 250) return;
    const sky = `rgb(${tint})`;
    const key = sky + dark;
    const now = performance.now();
    if (key != this.nightKey) [this.nightKey, this.nightFrom] = [key, now];
    if (dark > 0.02 && now - this.nightFrom > 400 && Settings.withoutCard()) this.#keptLight(ctx, visible, dpr / zoom, sky, dark, key, now);
    else this.#smallLight(ctx, visible, eye, zoom, dpr, sky, dark);
    if (dark > 0.05) this.#drawLitThings(ctx, visible, dark);
  }

  #smallLight(ctx, visible, eye, zoom, dpr, sky, dark) {
    const SMALL = this.quality.light || 3; // (bigger: a smaller picture, for slower computers)
    const w = Math.ceil(ctx.canvas.width / dpr / SMALL);
    const h = Math.ceil(ctx.canvas.height / dpr / SMALL);
    const map = this.lightMap;
    if (map.width != w || map.height != h) Object.assign(map, { width: w, height: h });
    const g = map.getContext("2d");
    const s = 1 / zoom / SMALL;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    if (dark > 0.02) {
      g.setTransform(s, 0, 0, s, (ctx.canvas.width / dpr / SMALL) / 2 - eye.x * s, (ctx.canvas.height / dpr / SMALL) / 2 - eye.y * s);
      this.#lampLight(g, visible.lamps, dark);
      this.#movingLight(g, visible, dark, sky);
    }
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(map, 0, 0, w * SMALL, h * SMALL);
    ctx.restore();
  }

  #keptLight(ctx, visible, s, sky, dark, key, now) {
    const { width, height } = ctx.canvas;
    this.lampLayer ||= new GroundCache((g, view) => {
      const { near } = TownRenderer.#inside(view);
      g.fillStyle = this.night.sky;
      g.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
      this.#lampLight(g, this.lamps.filter((l) => near(l.tip, 215)), this.night.dark);
    }, true, 104);
    this.night = { sky, dark };
    const map = (this.nightMap ||= document.createElement("canvas"));
    if (map.width != width || map.height != height) Object.assign(map, { width, height });
    const g = map.getContext("2d", { alpha: false });
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
    g.setTransform(ctx.getTransform());
    this.lampLayer.draw(g, s, key, now);
    this.#movingLight(g, visible, dark, sky);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(map, 0, 0);
    ctx.restore();
  }

  #lampLight(g, lamps, dark) {
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = dark;
    for (const l of lamps) this.#spot(g, l.tip, "255, 205, 130", 215);
  }

  // headlights and tunnels, and the roofs that stay dark
  #movingLight(g, visible, dark, sky) {
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = dark;
    for (const c of visible.cars) {
      if (c.damaged || this.tunnels.tunnels.some((t) => t.lit < 0.5 && t.holds(c))) continue;
      g.save();
      g.translate(c.x, c.y);
      g.rotate(-c.angle);
      g.drawImage(this.#headlights(), -180, -368, 360, 360);
      g.restore();
      this.#spot(g, c, "150, 160, 190", 55); // or you would lose the car itself in the dark
    }
    for (const t of this.tunnels.tunnels) {
      g.globalAlpha = dark * t.lit;
      if (t.lit > 0.05) for (let i = 2; i < t.line.length; i += 4) this.#spot(g, t.line[i], "255, 190, 110", 130);
    }
    // lamps shine on the ground, not on the roofs
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = dark * 0.85;
    g.fillStyle = sky;
    // (nor do headlights shine on the grass over a tunnel)
    for (const t of this.tunnels.tunnels) {
      if (t.lit > 0.3) continue;
      g.beginPath();
      TownRenderer.#outline(g, t.foot);
      g.fill();
    }
    for (const b of visible.items) {
      if (!b.house) continue;
      g.beginPath();
      if (b.site && b.site.phase.i < 3) continue;
      for (const { quad } of [...b.shape.walls, ...b.shape.roof]) TownRenderer.#outline(g, quad);
      g.fill();
    }
  }

  #spot(ctx, p, color, r) {
    ctx.drawImage(this.#glow(color), p.x - r, p.y - r, r * 2, r * 2);
  }

  // things that give light themselves go on top of the dark
  #drawLitThings(ctx, { items, lamps, markings }, dark) {
    ctx.save();
    ctx.globalAlpha = dark;
    ctx.fillStyle = "#ffd27a";
    ctx.beginPath();
    for (let n = 0; n < items.length && this.quality.windows; n++) {
      const b = items[n];
      if (!b.house || (b.site && b.site.phase.i < 4)) continue;
      // a house or tree closer by may stand in front of a window
      const M = 170;
      const others = [];
      for (let k = n + 1; k < items.length; k++) {
        const o = items[k];
        if (o.x0 < b.x1 + M && o.x1 > b.x0 - M && o.y0 < b.y1 + M && o.y1 > b.y0 - M) others.push(o);
      }
      for (const wall of b.shape.walls) {
        for (const { quad, id } of wall.windows) {
          if (TownRenderer.hash(b.middle.x + id, b.middle.y) > 0.5) continue; // nobody home
          const x = (quad[0].x + quad[2].x) / 2;
          const y = (quad[0].y + quad[2].y) / 2;
          let hidden = false;
          for (let k = 0; k < others.length && !hidden; k++) hidden = TownRenderer.#covers(others[k], x, y);
          if (!hidden) TownRenderer.#outline(ctx, quad);
        }
      }
    }
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    for (const l of lamps) this.#spot(ctx, l.head, "255, 215, 150", 26);
    this.farms.drawLights(ctx, (p, m) => p.x > this.view.x0 - m && p.x < this.view.x1 + m && p.y > this.view.y0 - m && p.y < this.view.y1 + m, this.eye, (p, c, r) => this.#spot(ctx, p, c, r), this.world.energy);
    // the shopping centre: light from the shop fronts over the car park, lamps between the bays
    const { mall } = this;
    if (mall) {
      const [A, B] = mall.base;
      const out = normalize(mall.out);
      const way = dot(out, subtract(average(A, B), average(mall.base[2], mall.base[3]))) > 0 ? 1 : -1;
      for (let k = 0; k < 5; k++) this.#spot(ctx, add(lerp2D(A, B, 0.1 + k * 0.2), scale(out, way * 24)), k % 2 ? "255, 214, 150" : "200, 225, 255", 74);
      for (const k of [0.02, 0.5, 0.98]) this.#spot(ctx, add(lerp2D(A, B, k), scale(out, way * 82)), "255, 240, 210", 60);
      this.#spot(ctx, average(average(A, B), lerp2D(average(A, B), average(mall.base[2], mall.base[3]), 0.45)), "255, 90, 70", 120);
    }
    for (const { marking: m } of markings) {
      if (!(m instanceof Light) || !TownRenderer.LAMPS[m.state]) continue;
      const t = { green: 0.2, yellow: 0.5, red: 0.8 }[m.state]; // where Light.draw puts it
      const p = add(m.center, scale(perpendicular(m.directionVector), m.width * (0.5 - t)));
      this.#spot(ctx, p, TownRenderer.LAMPS[m.state], 34);
    }
    ctx.restore();
  }

  // is point x, y behind this house or tree?
  static #covers(o, x, y) {
    if (o.site && o.site.phase.i < 3) return false;
    if (!o.house) return (o.center.x - x) ** 2 + (o.center.y - y) ** 2 < 3600;
    const { box } = o.shape;
    if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) return false;
    const p = { x, y };
    return o.shape.walls.some((w) => inPolygon(p, w.quad)) || o.shape.roof.some((r) => inPolygon(p, r.quad));
  }
}
