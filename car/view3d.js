/* The same town in 3D, seen from behind the car. Only looks at the world and the cars, it changes
   nothing: driving, traffic and lights all happen where they always did. Loaded when somebody asks
   for 3D (main.js), so without that nobody downloads three.js.
   The map's x and y are x and z here; y is up. */
import * as THREE from "./vendor/three-0.170.module.min.js";
import { Scenery3D } from "./scenery3d.js";

const WALL = 85; // how high the walls of a house are
const RIDGE = 135;
const FAR = 2600;

// collects triangles for one big mesh: the town hardly moves, so it can be a few draw calls
class Triangles {
  constructor() {
    this.at = [];
    this.colors = [];
  }

  // a flat convex shape; points are [x, y, z]
  // seen from the side that is away from `inside`, if given
  add(points, color, inside = null) {
    const c = new THREE.Color(color);
    for (let i = 1; i < points.length - 1; i++) {
      const corners = [points[0], points[i], points[i + 1]];
      if (inside) {
        const [a, b, d] = corners.map((p) => new THREE.Vector3(...p));
        const out = b.clone().sub(a).cross(d.sub(a));
        if (out.dot(a.sub(inside)) < 0) corners.reverse();
      }
      for (const p of corners) {
        this.at.push(...p);
        this.colors.push(c.r, c.g, c.b);
      }
    }
  }

  // lying on the ground, `up` px above it
  flat(points, up, color) {
    this.add(points.map((p) => [p.x, up, p.y]), color);
  }

  // a line on the road
  line(a, b, width, up, color) {
    const n = scale(perpendicular(normalize(subtract(b, a))), width / 2);
    this.flat([add(a, n), add(b, n), subtract(b, n), subtract(a, n)], up, color);
  }

  mesh(options = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...options }));
    mesh.receiveShadow = true;
    return mesh;
  }
}

// something drawn on a canvas, to stick on a sign or on the road
function picture(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const rgb = (c) => `rgb(${c})`;

export class View3D {
  constructor({ world, daylight, lamps, scenery }) {
    this.world = world;
    this.daylight = daylight;
    this.canvas = document.createElement("canvas");
    this.canvas.id = "view3dCanvas";
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog("#fff", 900, FAR);
    this.scene.background = new THREE.Color();
    this.camera = new THREE.PerspectiveCamera(58, 1, 5, FAR + 400);
    this.back = 150; // how far the camera is behind the car
    this.canvas.addEventListener("wheel", (e) => {
      this.back = Math.max(90, Math.min(420, this.back + Math.sign(e.deltaY) * 20));
      e.preventDefault();
    }, { passive: false });

    this.scenery = new Scenery3D(this.scene, scenery, FAR);
    this.#addSunlight();
    this.#addGround();
    this.#addRoads();
    this.#addHouses();
    this.#addTrees();
    this.#addLampPosts(lamps);
    this.#addSigns();
    this.#prepareCars();
    this.#preparePeople();
    this.#addRays();
  }

  resize(left, w, h, dpr) {
    this.canvas.style.left = left + "px";
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /* ---- building the town ---- */

  #addSunlight() {
    this.sky = new THREE.HemisphereLight("#cfe4ff", "#5d7a45", 1.5);
    this.sun = new THREE.DirectionalLight("#fff", 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0015;
    this.sun.shadow.normalBias = 3;
    Object.assign(this.sun.shadow.camera, { left: -750, right: 750, top: 750, bottom: -750, near: 10, far: 2600 });
    this.scene.add(this.sky, this.sun, this.sun.target);
    // the headlights of the car you follow are real lamps; those of the others are painted on the road
    this.headlight = new THREE.SpotLight("#fff0cf", 0, 520, 0.5, 0.7, 0.6);
    this.scene.add(this.headlight, this.headlight.target);
  }

  #addGround() {
    const points = this.world.graph.points;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const M = 3500;
    const [x0, x1, y0, y1] = [Math.min(...xs) - M, Math.max(...xs) + M, Math.min(...ys) - M, Math.max(...ys) + M];
    const grass = picture(256, 256, (g, w, h) => {
      g.fillStyle = "#74a558";
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 1500; i++) {
        g.fillStyle = i % 2 ? "rgba(48, 92, 40, 0.22)" : "rgba(176, 208, 120, 0.2)";
        g.fillRect(TownRenderer.hash(i, 1) * w, TownRenderer.hash(i, 2) * h, 3, 3);
      }
    });
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    grass.repeat.set((x1 - x0) / 260, (y1 - y0) / 260);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), new THREE.MeshLambertMaterial({ map: grass }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((x0 + x1) / 2, 0, (y0 + y1) / 2);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  #addRoads() {
    const { world } = this;
    const t = new Triangles();
    for (const { skeleton: s } of world.envelopes) {
      const road = new Segment(new Point(s.p1.x, s.p1.y), new Point(s.p2.x, s.p2.y));
      t.flat(new Envelope(road, world.roadWidth + 60, 10).poly.points, 0.4, "#8f8b80");
      t.flat(new Envelope(road, world.roadWidth + 54, 10).poly.points, 0.8, "#cfc9bb");
      t.flat(new Envelope(road, world.roadWidth, 10).poly.points, 1.2, "#62666d");
      // the dashes down the middle
      const len = road.length();
      const d = road.directionVector();
      for (let k = 8; k + 18 < len; k += 36) t.line(add(road.p1, scale(d, k)), add(road.p1, scale(d, k + 18)), 3, 1.6, "#eee");
    }
    for (const s of world.roadBorders) if (s.length() > 0.1) t.line(s.p1, s.p2, 3, 1.6, "#eee");
    for (const m of world.markings) {
      if (m instanceof Crossing) {
        const across = perpendicular(m.directionVector);
        for (let k = -m.width / 2; k < m.width / 2; k += 22) {
          t.line(add(m.center, scale(across, k)), add(m.center, scale(across, k + 11)), m.height, 1.7, "#f4f4f4");
        }
      } else if (m instanceof Stop) {
        t.line(m.border.p1, m.border.p2, 5, 1.7, "#f4f4f4");
        this.stopText ||= new THREE.MeshLambertMaterial({
          transparent: true,
          depthWrite: false,
          map: picture(128, 128, (g) => {
            g.fillStyle = "white";
            g.font = "bold 44px Arial";
            g.textAlign = "center";
            g.textBaseline = "middle";
            g.translate(64, 64);
            g.scale(1, 2.4);
            g.fillText("STOP", 0, 0);
          }),
        });
        const text = new THREE.Mesh(new THREE.PlaneGeometry(44, 44), this.stopText);
        text.rotation.set(-Math.PI / 2, 0, -(angle(m.directionVector) - Math.PI / 2));
        text.position.set(m.center.x, 1.9, m.center.y);
        this.scene.add(text);
      } else if (m instanceof Parking) {
        for (const b of m.borders) t.line(b.p1, b.p2, 5, 0.9, "#f4f4f4");
      }
    }
    this.scene.add(t.mesh());
  }

  #addHouses() {
    const town = new Triangles();
    const dark = new Triangles();
    const lit = new Triangles();
    const at = (p, up) => [p.x, up, p.y];
    for (const b of this.world.buildings) {
      const pts = b.base.points;
      const middle = average(pts[0], pts[2]);
      const { wall, roof } = TownRenderer.houseColors(b);
      // the roof sticks out a little, with the ridge from side 0-1 to side 2-3
      const out = (p, k) => add(middle, scale(subtract(p, middle), k));
      const eaves = pts.map((p) => at(out(p, 1.06), WALL - 4));
      const inside = new THREE.Vector3(middle.x, 40, middle.y);
      const ridge = [at(out(average(pts[0], pts[1]), 1.06), RIDGE), at(out(average(pts[2], pts[3]), 1.06), RIDGE)];
      town.add([eaves[0], eaves[3], ridge[1], ridge[0]], rgb(roof), inside);
      town.add([eaves[1], eaves[2], ridge[1], ridge[0]], rgb(roof), inside);
      // a chimney
      const c = lerp2D(middle, average(pts[0], pts[1]), 0.5);
      const base = [[-7, -7], [7, -7], [7, 7], [-7, 7]].map(([x, y]) => new Point(c.x + x, c.y + y));
      base.forEach((p, i) => {
        const q = base[(i + 1) % 4];
        town.add([at(p, RIDGE - 30), at(q, RIDGE - 30), at(q, RIDGE + 18), at(p, RIDGE + 18)], "#8d5a4a", new THREE.Vector3(c.x, RIDGE, c.y));
      });
      town.add(base.map((p) => at(p, RIDGE + 18)), "#3a2f2c", new THREE.Vector3(c.x, RIDGE, c.y));
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % 4];
        const gable = i % 2 ? [] : [at(average(p, q), RIDGE - 4)];
        town.add([at(p, 0), at(q, 0), at(q, WALL), ...gable, at(p, WALL)], rgb(wall), inside);
        // two rows of windows, a hair in front of the wall
        let n = perpendicular(normalize(subtract(q, p)));
        if (dot(n, subtract(p, middle)) < 0) n = scale(n, -1);
        const spot = (u, up, off) => at(add(lerp2D(p, q, u), scale(n, off)), up);
        const pane = (list, u, half, low, high, off, color) =>
          list.add([spot(u - half, low, off), spot(u + half, low, off), spot(u + half, high, off), spot(u - half, high, off)], color);
        const len = distance(p, q);
        const count = Math.max(1, Math.round(len / 50));
        for (let row = 0; row < 2; row++) {
          for (let k = 0; k < count; k++) {
            const u = (k + 0.5) / count;
            const low = 14 + row * 37;
            pane(town, u, 12 / len, low - 2, low + 24, 0.6, "#f2efe8");
            const home = TownRenderer.hash(middle.x + i * 31 + row * 7 + k, middle.y) <= 0.5;
            pane(home ? lit : dark, u, 10 / len, low, low + 22, 1.4, "#54697b");
          }
        }
      });
    }
    const mesh = town.mesh({ side: THREE.FrontSide });
    mesh.castShadow = true;
    this.homes = lit.mesh({ emissive: "#ffc766", emissiveIntensity: 0 });
    this.scene.add(mesh, dark.mesh(), this.homes);
  }

  #addTrees() {
    const all = this.world.trees;
    const pines = all.filter((t) => TownRenderer.treeKind(t) == "pine");
    const round = all.filter((t) => TownRenderer.treeKind(t) != "pine");
    const add3 = (geometry, color, trees) => {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ color: "#fff", flatShading: true }), trees.length);
      const dummy = new THREE.Object3D();
      trees.forEach((t, i) => {
        const r = TownRenderer.hash(t.center.x, t.center.y);
        dummy.position.set(t.center.x, 0, t.center.y);
        dummy.rotation.y = r * 6.28;
        dummy.scale.setScalar(0.8 + r * 0.45);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, color(r, t));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    };
    const green = (light) => (r) => new THREE.Color().setHSL(0.27 + r * 0.1, 0.42, light);
    add3(new THREE.CylinderGeometry(6, 9, 34, 7).translate(0, 17, 0), () => new THREE.Color("#6b4a32"), all);
    add3(new THREE.ConeGeometry(58, 80, 9).translate(0, 66, 0), green(0.2), pines);
    add3(new THREE.ConeGeometry(45, 70, 9).translate(0, 106, 0), green(0.25), pines);
    add3(new THREE.ConeGeometry(30, 58, 9).translate(0, 146, 0), green(0.3), pines);
    const leaf = (light) => (r, t) =>
      TownRenderer.treeKind(t) == "blossom" ? new THREE.Color().setHSL(0.94, 0.55, light + 0.4) : new THREE.Color().setHSL(0.2 + r * 0.1, 0.46, light);
    add3(new THREE.IcosahedronGeometry(47, 1).translate(0, 78, 0), leaf(0.24), round);
    add3(new THREE.IcosahedronGeometry(34, 1).translate(27, 66, 12), leaf(0.22), round);
    add3(new THREE.IcosahedronGeometry(32, 1).translate(-22, 70, -20), leaf(0.23), round);
    add3(new THREE.IcosahedronGeometry(30, 1).translate(-4, 112, 4), leaf(0.3), round);
  }

  #addLampPosts(lamps) {
    const steel = new THREE.MeshLambertMaterial({ color: "#444a52" });
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.5, 2.2, 95, 6).translate(0, 47.5, 0), steel, lamps.length);
    const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(32, 2, 2), steel, lamps.length);
    this.bulbs = new THREE.MeshBasicMaterial({ color: "#fff" });
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(12, 3, 6), this.bulbs, lamps.length);
    // the light they throw on the road
    this.pools = this.#lightOnGround("255, 214, 150");
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(330, 330).rotateX(-Math.PI / 2), this.pools, lamps.length);
    const dummy = new THREE.Object3D();
    const put = (mesh, i, x, y, z) => {
      dummy.position.set(x, y, z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    };
    lamps.forEach((l, i) => {
      dummy.rotation.y = -Math.atan2(l.tip.y - l.y, l.tip.x - l.x);
      put(poles, i, l.x, 0, l.y);
      put(arms, i, (l.x + l.tip.x) / 2, 95, (l.y + l.tip.y) / 2);
      put(heads, i, l.tip.x, 93, l.tip.y);
      put(pools, i, l.tip.x, 2.2, l.tip.y);
    });
    poles.castShadow = true;
    for (const m of [poles, arms, heads, pools]) {
      m.frustumCulled = false;
      this.scene.add(m);
    }
  }

  #lightOnGround(color, beam = false) {
    const map = picture(128, 128, (g) => {
      const soft = beam ? g.createRadialGradient(64, 122, 0, 64, 122, 118) : g.createRadialGradient(64, 64, 0, 64, 64, 64);
      soft.addColorStop(0, `rgba(${color}, 0.75)`);
      soft.addColorStop(0.4, `rgba(${color}, 0.3)`);
      soft.addColorStop(1, `rgba(${color}, 0)`);
      g.fillStyle = soft;
      g.beginPath();
      if (beam) {
        g.filter = "blur(4px)";
        g.moveTo(58, 122);
        g.lineTo(18, 8);
        g.lineTo(110, 8);
        g.lineTo(70, 122);
      } else g.arc(64, 64, 64, 0, 7);
      g.fill();
    });
    return new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  }

  #addSigns() {
    const steel = new THREE.MeshLambertMaterial({ color: "#8b9097" });
    const black = new THREE.MeshLambertMaterial({ color: "#1d1f22" });
    const pole = new THREE.CylinderGeometry(1.2, 1.2, 1, 6).translate(0, 0.5, 0);
    const disc = new THREE.CircleGeometry(11, 24);
    const backplate = new THREE.CircleGeometry(11, 24).rotateY(Math.PI);
    const box = new THREE.BoxGeometry(13, 36, 9);
    const bulb = new THREE.CircleGeometry(4.3, 16);
    const octagon = new THREE.CircleGeometry(13, 8, Math.PI / 8);
    const faces = {};
    const face = (key, paint) => {
      if (faces[key]) return faces[key];
      const map = picture(128, 128, paint);
      // a little light of its own, so you can read it at night
      return (faces[key] = new THREE.MeshLambertMaterial({ map, emissive: "#fff", emissiveMap: map, emissiveIntensity: 0.25 }));
    };
    const write = (g, text, size, color) => {
      g.fillStyle = color;
      g.font = `800 ${size}px system-ui, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, 64, 68);
    };
    // a group that stands at p, facing the cars it is for
    const stand = (p, facing, height) => {
      const g = new THREE.Group();
      g.position.set(p.x, 0, p.y);
      g.rotation.y = Math.atan2(facing.x, facing.y);
      const stick = new THREE.Mesh(pole, steel);
      stick.scale.y = height;
      stick.castShadow = true;
      g.add(stick);
      this.scene.add(g);
      return g;
    };
    const board = (g, geometry, material, y) => {
      const front = new THREE.Mesh(geometry, material);
      front.position.set(0, y, 1.6);
      const back = new THREE.Mesh(backplate, steel);
      back.position.set(0, y, 1.4);
      g.add(front, back);
    };
    this.lights = [];
    for (const m of this.world.markings) {
      const h = scale(m.directionVector, -1); // the way the cars drive
      const right = new Point(-h.y, h.x);
      if (m instanceof SpeedLimit) {
        const material = face("limit" + m.limit, (g) => {
          g.fillStyle = "#d52b1e";
          g.fillRect(0, 0, 128, 128);
          g.fillStyle = "#fff";
          g.beginPath();
          g.arc(64, 64, 47, 0, 7);
          g.fill();
          write(g, m.limit, 58, "#111");
        });
        board(stand(m.center, m.directionVector, 52), disc, material, 52);
      } else if (m instanceof Stop) {
        const material = face("stop", (g) => {
          g.fillStyle = "#c9241a";
          g.fillRect(0, 0, 128, 128);
          write(g, "STOP", 42, "#fff");
        });
        board(stand(add(m.center, scale(right, 38)), m.directionVector, 52), octagon, material, 52);
      } else if (m instanceof Light) {
        const g = stand(add(m.center, scale(right, 38)), m.directionVector, 48);
        const housing = new THREE.Mesh(box, black);
        housing.position.y = 62;
        housing.castShadow = true;
        g.add(housing);
        const lamps = {};
        ["red", "yellow", "green"].forEach((c, i) => {
          lamps[c] = new THREE.Mesh(bulb, new THREE.MeshBasicMaterial());
          lamps[c].position.set(0, 73 - i * 11, 4.8);
          g.add(lamps[c]);
        });
        this.lights.push({ marking: m, lamps });
      }
    }
  }

  #prepareCars() {
    // a body that gets narrower towards the roof
    const taper = (w, h, d, k, kd) => {
      const g = new THREE.BoxGeometry(w, h, d);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * kd);
      }
      g.computeVertexNormals();
      return g;
    };
    this.parts = {
      body: taper(27, 9, 49, 0.94, 0.97).translate(0, 8.5, 0),
      glass: taper(23.5, 8, 29, 0.8, 0.66).translate(0, 17, 3),
      roof: new THREE.BoxGeometry(18, 1.2, 18).translate(0, 21.2, 3),
      wheel: new THREE.CylinderGeometry(4.6, 4.6, 4, 14).rotateZ(Math.PI / 2),
      lamp: new THREE.BoxGeometry(5.5, 2.6, 1.2),
      blinker: new THREE.BoxGeometry(2.4, 2.6, 2.4),
      beam: new THREE.PlaneGeometry(190, 230).rotateX(-Math.PI / 2).translate(0, 2.4, -135),
    };
    const basic = (color) => new THREE.MeshBasicMaterial({ color });
    this.paint = {
      glass: new THREE.MeshLambertMaterial({ color: "#232c36" }),
      tyre: new THREE.MeshLambertMaterial({ color: "#1a1a1c" }),
      wreck: new THREE.MeshLambertMaterial({ color: "#55514d" }),
      white: basic("#fff6dd"),
      red: basic("#ff2a20"),
      darkRed: basic("#5a1210"),
      amber: basic("#ffa000"),
      beam: this.#lightOnGround("255, 236, 195", true),
    };
    this.bodies = new Map(); // colour -> material
    this.models = new Map(); // car -> its model
  }

  #carModel(car) {
    const { parts, paint } = this;
    if (!this.bodies.has(car.color)) this.bodies.set(car.color, new THREE.MeshPhongMaterial({ color: car.color, shininess: 70, specular: "#555" }));
    const group = new THREE.Group();
    const part = (geometry, material, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    };
    const model = { group, color: this.bodies.get(car.color), wheels: [], brakes: [], left: [], right: [] };
    model.painted = [part(parts.body, model.color), part(parts.roof, model.color)];
    model.painted[0].castShadow = true;
    part(parts.glass, paint.glass).castShadow = true;
    for (const s of [-1, 1]) {
      for (const z of [-15, 15]) model.wheels.push(part(parts.wheel, paint.tyre, s * 12.2, 4.6, z));
      part(parts.lamp, paint.white, s * 8.5, 10, -24.2);
      model.brakes.push(part(parts.lamp, paint.darkRed, s * 8.5, 10.5, 24.2));
      for (const z of [-23, 23]) model[s < 0 ? "left" : "right"].push(part(parts.blinker, paint.amber, s * 12.6, 10, z));
    }
    model.beam = part(parts.beam, paint.beam);
    this.scene.add(group);
    return model;
  }

  #preparePeople() {
    this.body = new THREE.CylinderGeometry(3.6, 4.6, 15, 8).translate(0, 14, 0);
    this.leg = new THREE.BoxGeometry(2.8, 9, 2.8).translate(0, -4.5, 0);
    this.head = new THREE.SphereGeometry(3.8, 10, 8).translate(0, 25, 0);
    this.trousers = new THREE.MeshLambertMaterial({ color: "#2b2b33" });
    this.folk = new Map(); // person -> model
  }

  #personModel(p) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.body, new THREE.MeshLambertMaterial({ color: p.color }));
    const head = new THREE.Mesh(this.head, new THREE.MeshLambertMaterial({ color: p.hair }));
    body.castShadow = true;
    const legs = [-1, 1].map((s) => {
      const leg = new THREE.Mesh(this.leg, this.trousers);
      leg.position.set(s * 2, 9, 0);
      return leg;
    });
    group.add(body, head, ...legs);
    this.scene.add(group);
    return { group, legs };
  }

  // what the car senses: the same rays as on the map
  #addRays() {
    this.rayGeometry = new THREE.BufferGeometry();
    this.rayGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(64 * 6), 3));
    this.rayGeometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(64 * 6), 3));
    const rays = new THREE.LineSegments(this.rayGeometry, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 }));
    rays.frustumCulled = false;
    this.scene.add(rays);
  }

  /* ---- every frame ---- */

  draw({ cars, people, bestCar, seconds }) {
    this.#moveCars(cars, bestCar, seconds);
    this.#movePeople(people, bestCar);
    this.#switchLights();
    this.#drawRays(bestCar);
    this.#follow(bestCar, seconds);
    this.#shine(bestCar);
    this.renderer.render(this.scene, this.camera);
  }

  #moveCars(cars, bestCar, seconds) {
    for (const [car, { group }] of this.models) {
      if (cars.includes(car)) continue;
      this.scene.remove(group);
      this.models.delete(car);
    }
    const on = Car.blink();
    for (const car of cars) {
      if (!this.models.has(car)) this.models.set(car, this.#carModel(car));
      const m = this.models.get(car);
      m.group.position.set(car.x, 1.2, car.y);
      m.group.rotation.y = car.angle;
      m.group.visible = distance(car, bestCar) < FAR;
      for (const w of m.wheels) w.rotation.x -= (car.speed * seconds * 60) / 4.6;
      for (const p of m.painted) p.material = car.damaged ? this.paint.wreck : m.color;
      for (const b of m.brakes) b.material = car.offGas > 5 ? this.paint.red : this.paint.darkRed;
      for (const side of ["left", "right"]) for (const l of m[side]) l.visible = car.signal == side && on;
      m.beam.visible = car != bestCar && !car.damaged && this.daylight.dark > 0.05;
    }
  }

  #movePeople(people, bestCar) {
    for (const p of people) {
      if (!this.folk.has(p)) this.folk.set(p, this.#personModel(p));
      const { group, legs } = this.folk.get(p);
      group.visible = distance(p, bestCar) < 1200;
      group.position.set(p.x, 1, p.y);
      group.rotation.y = Math.PI / 2 - p.heading;
      const swing = p.walking ? Math.sin(p.step * 1.6) * 0.7 : 0;
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
    }
  }

  static BULBS = { red: ["#ff3b30", "#3d0d0a"], yellow: ["#ffc81e", "#3a2f08"], green: ["#39ff7a", "#0a3316"] };

  #switchLights() {
    for (const { marking, lamps } of this.lights) {
      for (const [c, [on, off]] of Object.entries(View3D.BULBS)) lamps[c].material.color.set(marking.state == c ? on : off);
    }
  }

  #drawRays(car) {
    const at = this.rayGeometry.attributes.position;
    const tint = this.rayGeometry.attributes.color;
    let n = 0;
    const ray = (from, to, color) => {
      if (n > 126) return;
      const c = new THREE.Color(color);
      for (const p of [from, to]) {
        at.setXYZ(n, p.x, 9, p.y);
        tint.setXYZ(n++, c.r, c.g, c.b);
      }
    };
    car.sensor.rays.forEach(([, to], i) => ray(car, car.sensor.readings[i] || to, "#ffe23d"));
    const colors = { red: "#ff4d4d", yellow: "#ffc21a", green: "#3ddc84" };
    for (const h of car.eyes.hits) ray(car, h, h.kind == "stop" ? (car.eyes.stopped ? colors.green : colors.red) : colors[h.color]);
    for (const h of [car.eyes.carHit, car.eyes.person, car.eyes.limitHit]) if (h) ray(car, h, "#fff");
    this.rayGeometry.setDrawRange(0, n);
    at.needsUpdate = tint.needsUpdate = true;
  }

  // the camera trails behind the car, so it swings out a little in bends
  #follow(car, seconds) {
    if (this.heading === undefined || distance(car, this.lastPlace) > 300) this.heading = car.angle;
    else this.heading += (car.angle - this.heading) * (1 - Math.exp(-seconds * 2.6));
    this.lastPlace = { x: car.x, y: car.y };
    const [fx, fz] = [-Math.sin(this.heading), -Math.cos(this.heading)];
    this.camera.position.set(car.x - fx * this.back, 30 + this.back * 0.36, car.y - fz * this.back);
    this.camera.lookAt(car.x + fx * 110, 12, car.y + fz * 110);
  }

  #shine(car) {
    const { tint, dark, sun, shadow } = this.daylight;
    const sky = this.scene.background;
    // the light's colour with a bit of blue in it
    sky.setRGB((tint[0] / 255) * 0.66, (tint[1] / 255) * 0.82, (tint[2] / 255) * 0.95, THREE.SRGBColorSpace);
    // red skies at dawn and dusk
    sky.lerp(new THREE.Color("#ff8f52"), Math.min(0.75, Math.max(0, (tint[0] - tint[2]) / 255) * 1.5) * (1 - dark));
    if (dark > 0) sky.lerp(new THREE.Color("#0c1228"), dark * 0.8);
    this.scene.fog.color.copy(sky);
    this.sky.intensity = lerp(1.5, 0.42, dark);
    this.sky.color.set(dark > 0.5 ? "#7f95d8" : "#cfe4ff");
    this.sun.intensity = 2.4 * Math.min(1, sun * 3);
    this.sun.color.setRGB(tint[0] / 255, tint[1] / 255, tint[2] / 255, THREE.SRGBColorSpace);
    // shadows fall the same way as on the map; moved in steps, or their edges would crawl
    const x = Math.round(car.x / 40) * 40;
    const z = Math.round(car.y / 40) * 40;
    const d = new THREE.Vector3(-shadow.x, 0.35 + sun * 0.75, -shadow.y).normalize().multiplyScalar(1200);
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x + d.x, d.y, z + d.z);
    this.sun.visible = sun > 0.02;
    this.scenery.draw({ sky, dark, sun, sunAt: d.clone().normalize(), tint, camera: this.camera });

    this.bulbs.color.set(dark > 0.3 ? "#ffe9b8" : "#c9ced4");
    this.pools.opacity = dark * 0.5;
    this.paint.beam.opacity = dark * 0.6;
    this.homes.material.emissiveIntensity = dark * 1.1;
    const [fx, fz] = [-Math.sin(car.angle), -Math.cos(car.angle)];
    this.headlight.intensity = car.damaged ? 0 : dark * 90;
    this.headlight.position.set(car.x + fx * 20, 16, car.y + fz * 20);
    this.headlight.target.position.set(car.x + fx * 160, 0, car.y + fz * 160);
  }
}
