/* The countryside (components/scenery.js) and the sky, for the 3D view (view3d.js). */
import * as THREE from "./vendor/three-0.170.module.min.js";

const VERTEX = `
  varying vec3 at;
  void main() {
    vec4 p = modelMatrix * vec4(position, 1.0);
    at = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;

// water: ripples bend the light, the sky is reflected more the flatter you look at it
const WATER = `
  uniform float time;
  uniform vec3 sky, deep, shine, sunAt;
  uniform float near, far;
  varying vec3 at;
  vec2 wave(vec2 p, vec2 d, float len, float speed, float steep) {
    return d * cos(dot(p, d) / len + time * speed) * steep;
  }
  void main() {
    vec2 p = at.xz + 6.0 * sin(at.zx * 0.021 + time * 0.4);
    vec2 n = wave(p, vec2(0.8, 0.6), 13.0, 1.3, 0.085) + wave(p, vec2(-0.5, 0.86), 8.0, 1.7, 0.065)
           + wave(p, vec2(0.2, -0.98), 4.6, 2.3, 0.05) + wave(p, vec2(-0.95, -0.3), 2.9, 2.9, 0.035);
    vec3 normal = normalize(vec3(n.x, 1.0, n.y));
    vec3 toEye = normalize(cameraPosition - at);
    float flatness = pow(1.0 - max(dot(normal, toEye), 0.0), 3.0);
    vec3 color = mix(deep, sky, 0.12 + 0.8 * flatness);
    float glint = pow(max(dot(normal, normalize(toEye + sunAt)), 0.0), 220.0);
    color += shine * glint * 1.6;
    color = mix(color, sky, smoothstep(near, far, distance(cameraPosition, at)));
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }`;

const SKY = `
  uniform vec3 low, high;
  varying vec3 at;
  void main() {
    float up = max(0.0, normalize(at - cameraPosition).y);
    gl_FragColor = vec4(mix(low, high, pow(up, 0.6)), 1.0);
    #include <colorspace_fragment>
  }`;

export class Scenery3D {
  constructor(scene, scenery, far) {
    this.scene = scene;
    this.scenery = scenery;
    this.far = far;
    this.#addSky();
    this.#addWater();
    this.#addBridges();
    this.#addPlants();
    this.#addLife();
  }

  // the same thing in many places; place(dummy, item, i) puts one where it belongs
  #many(geometry, material, list, place, color) {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length));
    mesh.count = list.length;
    const dummy = new THREE.Object3D();
    list.forEach((o, i) => {
      place(dummy, o, i);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (color) mesh.setColorAt(i, new THREE.Color(color(o, i)));
    });
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  #addSky() {
    this.skyColors = { low: { value: new THREE.Color() }, high: { value: new THREE.Color() } };
    const material = new THREE.ShaderMaterial({ uniforms: this.skyColors, vertexShader: VERTEX, fragmentShader: SKY, side: THREE.BackSide, depthWrite: false, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(this.far, 24, 16), material);
    this.dome.renderOrder = -3;
    this.dome.frustumCulled = false;

    const at = [];
    for (let i = 0; i < 700; i++) {
      const a = TownRenderer.hash(i, 71) * 6.28;
      const y = 0.06 + TownRenderer.hash(i, 72) * 0.94;
      const r = Math.sqrt(1 - y * y);
      at.push(Math.cos(a) * r * this.far * 0.95, y * this.far * 0.95, Math.sin(a) * r * this.far * 0.95);
    }
    const stars = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    this.starLight = new THREE.PointsMaterial({ color: "#fff", size: 2, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false });
    this.stars = new THREE.Points(stars, this.starLight);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -2;

    // sun and moon: pictures that always face you
    const ball = (inner, outer, r) => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d");
      const soft = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      soft.addColorStop(0, inner);
      soft.addColorStop(r, inner);
      soft.addColorStop(r + 0.06, outer);
      soft.addColorStop(1, "rgba(255, 255, 255, 0)");
      g.fillStyle = soft;
      g.fillRect(0, 0, 128, 128);
      const map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
      s.renderOrder = -1;
      return s;
    };
    this.sunBall = ball("#fff8dc", "rgba(255, 236, 170, 0.45)", 0.3);
    this.sunBall.scale.setScalar(520);
    this.moonBall = ball("#f1f3ff", "rgba(190, 205, 255, 0.28)", 0.32);
    this.moonBall.scale.setScalar(300);
    this.moonBall.position.set(-0.55, 0.42, -0.72).multiplyScalar(this.far * 0.9);
    this.heaven = new THREE.Group(); // moves along with the camera
    this.heaven.add(this.dome, this.stars, this.sunBall, this.moonBall);
    this.scene.add(this.heaven);
    this.moonlight = new THREE.DirectionalLight("#8fa8ff", 0);
    this.moonlight.position.set(-0.55, 0.6, -0.72);
    this.scene.add(this.moonlight);
  }

  // flat shapes on the ground: the lakes as fans, the river as a strip
  #surface(more, up) {
    const at = [];
    const tri = (...pts) => pts.forEach((p) => at.push(p.x, up, p.y));
    for (const l of this.scenery.lakes) {
      const pts = Scenery.shore(l, more);
      pts.forEach((p, i) => tri(l.center, pts[(i + 1) % pts.length], p));
    }
    const { left, right } = this.scenery.riverBanks(more);
    for (let i = 0; i < left.length - 1; i++) {
      tri(left[i], left[i + 1], right[i]);
      tri(right[i], left[i + 1], right[i + 1]);
    }
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 == 1 ? 1 : 0)), 3));
    return g;
  }

  #addWater() {
    const shore = new THREE.Mesh(this.#surface(18, 0.12), new THREE.MeshLambertMaterial({ color: "#cdbb8b", side: THREE.DoubleSide }));
    this.uniforms = {
      time: { value: 0 },
      sky: { value: new THREE.Color() },
      deep: { value: new THREE.Color() },
      shine: { value: new THREE.Color() },
      sunAt: { value: new THREE.Vector3(0, 1, 0) },
      near: { value: 900 },
      far: { value: this.far },
    };
    const material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: WATER, side: THREE.DoubleSide });
    const water = new THREE.Mesh(this.#surface(0, 0.28), material);
    for (const m of [shore, water]) {
      m.frustumCulled = false;
      this.scene.add(m);
    }
  }

  #addBridges() {
    const walls = this.scenery.bridges.flatMap((b) => [-1, 1].map((s) => ({ b, s })));
    const stone = new THREE.MeshLambertMaterial({ color: "#aaa294" });
    const place = (up, high, deep, longer) => (d, { b, s }) => {
      const mid = add(b, scale(perpendicular(b.dir), s * 79));
      d.position.set(mid.x, up, mid.y);
      d.rotation.y = -Math.atan2(b.dir.y, b.dir.x);
      d.scale.set(b.half * 2 + longer, high, deep);
    };
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.#many(box, stone, walls, place(9, 18, 7, 0)).castShadow = true;
    this.#many(box, new THREE.MeshLambertMaterial({ color: "#c9c1b2" }), walls, place(19, 3, 10, 4));
  }

  #addPlants() {
    const { flowers, reeds } = this.scenery;
    const petals = new THREE.OctahedronGeometry(1, 0);
    this.#many(petals, new THREE.MeshLambertMaterial({ color: "#fff" }), flowers, (d, f) => {
      d.position.set(f.x, 4.5, f.y);
      d.scale.setScalar(f.size * 0.8);
    }, (f) => f.color);
    const blade = new THREE.ConeGeometry(0.8, 1, 4).translate(0, 0.5, 0);
    const green = new THREE.MeshLambertMaterial({ color: "#5d8038" });
    this.#many(blade, green, flowers, (d, f) => {
      d.position.set(f.x, 0, f.y);
      d.scale.set(0.8, 5, 0.8);
    });
    this.#many(blade, new THREE.MeshLambertMaterial({ color: "#6f8f3e" }), reeds, (d, r) => {
      d.position.set(r.x, 0, r.y);
      d.rotation.set(r.lean * 0.5, 0, r.lean * 0.6);
      d.scale.set(1.6, 13 + r.lean * 9, 1.6);
    });
  }

  #addLife() {
    const lambert = (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, flatShading: true });
    const wood = lambert("#8a5a36");
    const pole = lambert("#d9c7a5");
    const hull = new THREE.BoxGeometry(58, 10, 22, 4, 1, 1);
    const p = hull.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const front = Math.max(0, p.getX(i) / 29); // pointed at the front, narrower below
      p.setZ(i, p.getZ(i) * (1 - front * front * 0.95) * (p.getY(i) < 0 ? 0.7 : 1));
    }
    hull.computeVertexNormals();
    const sail = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([5, 12, 0, 5, 78, 0, -24, 14, 9, 8, 12, 0, 8, 66, 0, 28, 14, 5], 3));
    sail.computeVertexNormals();
    this.boats = this.scenery.boats.map((b) => {
      const g = new THREE.Group();
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 80, 6).translate(6, 42, 0), pole);
      g.add(new THREE.Mesh(hull, wood).translateY(4), mast, new THREE.Mesh(sail, lambert(b.sail)));
      this.scene.add(g);
      return g;
    });
    const white = lambert("#f4efe2");
    const green = lambert("#2c6e49");
    const orange = lambert("#f5a623");
    const ball = new THREE.SphereGeometry(1, 8, 6);
    this.ducks = this.scenery.ducks.map(() => {
      const g = new THREE.Group();
      const part = (m, x, y, sx, sy, sz) => {
        const b = new THREE.Mesh(ball, m);
        b.position.set(x, y, 0);
        b.scale.set(sx, sy, sz);
        g.add(b);
      };
      part(white, 0, 2, 7, 3.6, 4.4);
      part(green, 6, 7, 2.6, 3, 2.5);
      part(orange, 9, 6.6, 2, 0.8, 1.2);
      this.scene.add(g);
      return g;
    });

    // a cloud is a handful of puffs
    this.puffs = this.scenery.clouds.flatMap((c, i) =>
      Array.from({ length: 6 }, (_, k) => {
        const r = (n) => TownRenderer.hash(i * 7 + k, n);
        return { i, x: (k - 2.5) * 62 + r(81) * 30, y: r(82) * 34, z: (r(83) - 0.5) * 110, s: 58 + r(84) * 46 - Math.abs(k - 2.5) * 12 };
      })
    );
    this.cloudPaint = new THREE.MeshLambertMaterial({ color: "#fff", emissive: "#fff", emissiveIntensity: 0.4, fog: false, transparent: true, opacity: 0.92 });
    this.cloudMesh = this.#many(new THREE.IcosahedronGeometry(1, 2), this.cloudPaint, this.puffs, () => {});
  }

  // sky: the colour at the horizon. sunAt: which way the sun is
  draw({ sky, dark, sun, sunAt, tint, camera }) {
    const { scenery, uniforms } = this;
    const t = scenery.time;
    this.heaven.position.copy(camera.position);
    this.skyColors.low.value.copy(sky);
    this.skyColors.high.value.copy(sky).lerp(new THREE.Color(dark > 0.5 ? "#050817" : "#2f7fd6"), 0.75);
    this.starLight.opacity = dark;
    this.sunBall.visible = sun > 0.01;
    this.sunBall.position.copy(sunAt).multiplyScalar(this.far * 0.9);
    this.sunBall.material.color.setRGB(tint[0] / 255, tint[1] / 255, tint[2] / 255, THREE.SRGBColorSpace);
    this.moonBall.material.opacity = dark;
    this.moonlight.intensity = dark * 0.55;

    uniforms.time.value = t;
    uniforms.sky.value.copy(sky);
    uniforms.deep.value.set("#1f6f8c").lerp(new THREE.Color("#081428"), dark * 0.9);
    uniforms.shine.value.set(dark > 0.5 ? "#93a6e0" : "#fff2cc");
    uniforms.sunAt.value.copy(dark > 0.5 ? this.moonlight.position : sunAt).normalize();

    for (const [models, things, bob] of [[this.boats, scenery.boats, 1.2], [this.ducks, scenery.ducks, 0.4]]) {
      models.forEach((m, i) => {
        const o = things[i];
        m.position.set(o.x, Math.sin(t * 1.6 + i) * bob, o.y);
        m.rotation.set(Math.sin(t * 1.1 + i) * 0.04, -o.heading, 0);
      });
    }

    // clouds far away are brought round to the other side, so there are always some around
    const wide = this.far * 1.7;
    const wrap = (v) => ((((v + wide / 2) % wide) + wide) % wide) - wide / 2;
    const dummy = new THREE.Object3D();
    this.puffs.forEach((p, n) => {
      const c = scenery.clouds[p.i];
      const k = c.size / 400;
      dummy.position.set(camera.position.x + wrap(c.x - camera.position.x) + p.x * k, 400 + (p.i % 4) * 60 + p.y * k, camera.position.z + wrap(c.y - camera.position.z) + p.z * k);
      dummy.scale.set(p.s * k * 1.25, p.s * k * 0.62, p.s * k);
      dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(n, dummy.matrix);
    });
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    this.cloudPaint.color.setRGB(tint[0] / 255, tint[1] / 255, tint[2] / 255, THREE.SRGBColorSpace);
    this.cloudPaint.emissive.copy(this.cloudPaint.color);
    this.cloudPaint.emissiveIntensity = lerp(0.5, 0.12, dark);
    this.cloudPaint.opacity = lerp(0.92, 0.5, dark);
  }
}
