class Car {
  constructor(
    x,
    y,
    width,
    height,
    controlType,
    angle = 0,
    maxSpeed = 3,
    color = "blue"
  ) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;

    this.speed = 0;
    this.acceleration = 0.2;
    this.maxSpeed = maxSpeed;
    this.friction = 0.05;
    this.angle = angle;
    this.damaged = false;

    this.fittness = 0;

    this.useBrain = controlType == "AI";

    if (controlType != "DUMMY") {
      this.sensor = new Sensor(this);
      this.eyes = new SignSensor(this);
      this.brain = new NeuralNetwork([this.sensor.rayCount, 6, 4]);
    }
    this.controls = new Controls(controlType);

    this.img = new Image();
    this.img.src = "./assets/images/car.png";

    this.mask = document.createElement("canvas");
    this.mask.width = width;
    this.mask.height = height;

    const maskCtx = this.mask.getContext("2d");
    this.img.onload = () => {
      maskCtx.fillStyle = color;
      maskCtx.rect(0, 0, this.width, this.height);
      maskCtx.fill();

      maskCtx.globalCompositeOperation = "destination-atop";
      maskCtx.drawImage(this.img, 0, 0, this.width, this.height);
    };
  }

  load(info) {
    this.brain = info.brain;
    this.maxSpeed = info.maxSpeed;
    this.friction = info.friction;
    this.acceleration = info.acceleration;
    this.sensor.rayCount = info.sensor.rayCount;
    this.sensor.rayLength = info.sensor.rayLength;
    this.sensor.rayOffset = info.sensor.rayOffset;
    this.sensor.raySpread = info.sensor.raySpread;
  }

  update(allBorders, traffic, signs = [], people = []) {
    // the road sides it can feel or see from here (it moves a few px at most before it looks)
    const reach = Math.max(this.sensor ? this.sensor.rayLength : 0, SIGHT) + 20;
    const { x, y } = this;
    const roadBorders = allBorders.filter(
      ([p, q]) => (p.x < x + reach || q.x < x + reach) && (p.x > x - reach || q.x > x - reach) && (p.y < y + reach || q.y < y + reach) && (p.y > y - reach || q.y > y - reach)
    );
    if (!this.damaged) {
      this.#move();
      this.fittness += this.speed;
      this.polygon = this.#createPolygon();
      this.damaged = this.#assessDamage(roadBorders, traffic);
      if (!this.damaged && Math.abs(this.speed) > 0.3 && people.some((p) => p.state == "walks" && distance(p, this) < 60 && inPolygon(p, this.polygon))) {
        this.damaged = this.hitPerson = true;
      }
      // driving through red, or past a stop line without stopping, ends the run like hitting a wall
      if (!this.damaged && signs.length && !this.player) { // (you may break the rules yourself)
        this.ran = brokeRule(this, signs) && !this.emergency; // (those may)
        if (this.ran) this.damaged = true;
      }
    }
    if (this.sensor) {
      this.sensor.update(roadBorders, []); // these two only feel the road sides
      const offsets = this.sensor.readings
        .map((s) => (s == null ? 0 : 1 - s.offset))
        .concat([this.speed / this.maxSpeed]);
      // what its eyes see of lights and stop signs (components/signSensor.js)
      this.eyes.look(roadBorders, signs);
      this.eyes.lookForCars(traffic);
      this.eyes.lookForPeople(people);
      if (this.brain.levels[0].inputs.length > offsets.length) offsets.push(...this.eyes.inputs());
      const outputs = NeuralNetwork.feedForward(offsets, this.brain);

      if (this.useBrain) {
        this.controls.forward = outputs[0];
        this.controls.left = outputs[1];
        this.controls.right = outputs[2];
        this.controls.reverse = outputs[3];
        this.controls.laneLeft = outputs[4];
        this.controls.laneRight = outputs[5];
        // it taps the brake all the time to hold its speed: only show the brake lights when it means it
        this.offGas = outputs[0] ? 0 : (this.offGas || 0) + 1;
      }
    }
  }

  #assessDamage(roadBorders, traffic) {
    const r = Math.hypot(this.width, this.height) / 2 + 10;
    for (let i = 0; i < roadBorders.length; i++) {
      // a wall whose box is nowhere near the car can be skipped
      const [p, q] = roadBorders[i];
      if (Math.min(p.x, q.x) > this.x + r || Math.max(p.x, q.x) < this.x - r) continue;
      if (Math.min(p.y, q.y) > this.y + r || Math.max(p.y, q.y) < this.y - r) continue;
      if (polysIntersect(this.polygon, roadBorders[i])) {
        return true;
      }
    }
    for (let i = 0; i < traffic.length; i++) {
      // (nobody is longer than that)
      if (Math.abs(traffic[i].x - this.x) > 150 || Math.abs(traffic[i].y - this.y) > 150) continue;
      if (traffic[i].polygon && polysIntersect(this.polygon, traffic[i].polygon)) {
        this.hitCar = true;
        return true;
      }
    }
    return false;
  }

  #createPolygon() {
    const points = [];
    const rad = Math.hypot(this.width, this.height) / 2;
    const alpha = Math.atan2(this.width, this.height);
    points.push({
      x: this.x - Math.sin(this.angle - alpha) * rad,
      y: this.y - Math.cos(this.angle - alpha) * rad,
    });
    points.push({
      x: this.x - Math.sin(this.angle + alpha) * rad,
      y: this.y - Math.cos(this.angle + alpha) * rad,
    });
    points.push({
      x: this.x - Math.sin(Math.PI + this.angle - alpha) * rad,
      y: this.y - Math.cos(Math.PI + this.angle - alpha) * rad,
    });
    points.push({
      x: this.x - Math.sin(Math.PI + this.angle + alpha) * rad,
      y: this.y - Math.cos(Math.PI + this.angle + alpha) * rad,
    });
    return points;
  }

  #move() {
    // on a wet road the brakes grip less, and in rain or fog everybody drives a bit slower (weather.js)
    const { grip = 1, slower = 1 } = globalThis.WEATHER || {};
    const maxSpeed = this.maxSpeed * slower;
    if (this.controls.forward) {
      this.speed += this.acceleration;
    }
    if (this.controls.reverse) {
      this.speed -= this.acceleration * (this.speed > 0 ? grip : 1);
    }

    if (this.speed > maxSpeed) {
      this.speed = Math.max(maxSpeed, this.speed - this.acceleration);
    }
    if (this.speed < -this.maxSpeed / 2) {
      this.speed = -this.maxSpeed / 2;
    }

    if (this.speed > 0) {
      this.speed -= this.friction;
    }
    if (this.speed < 0) {
      this.speed += this.friction;
    }
    if (Math.abs(this.speed) < this.friction) {
      this.speed = 0;
    }

    if (this.speed != 0) {
      const flip = this.speed > 0 ? 1 : -1;
      // it turns slower when it drives slower, so a bend has the same shape at any speed
      const turn = 0.03 * Math.max(0.4, Math.min(1.3, Math.abs(this.speed) / 1.58));
      if (this.controls.left) {
        this.angle += turn * flip;
      }
      if (this.controls.right) {
        this.angle -= turn * flip;
      }
      if (this.controls.steer) this.angle += turn * flip * this.controls.steer; // a tilted phone: any bit of it (game.js)
    }

    this.x -= Math.sin(this.angle) * this.speed;
    this.y -= Math.cos(this.angle) * this.speed;
  }

  draw(ctx, drawSensor = false) {
    if (this.sensor && drawSensor) {
      this.sensor.draw(ctx, "yellow", true);
      this.eyes.draw(ctx);
    }

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(-this.angle);
    if (!this.damaged) {
      ctx.drawImage(
        this.mask,
        -this.width / 2,
        -this.height / 2,
        this.width,
        this.height
      );
      ctx.globalCompositeOperation = "multiply";
    }
    ctx.drawImage(
      this.img,
      -this.width / 2,
      -this.height / 2,
      this.width,
      this.height
    );
    ctx.restore();
    this.#drawLamps(ctx);
  }

  // indicators at the corners, and brake lights while it slows down or stands still
  #drawLamps(ctx) {
    const w = this.width / 2;
    const h = this.height / 2;
    const lamp = (x, y, color) => {
      ctx.fillStyle = ctx.shadowColor = color;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    };
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(-this.angle);
    ctx.shadowBlur = 14;
    if (this.offGas > 5) {
      lamp(-w + 7, h - 2, "#ff2a2a");
      lamp(w - 7, h - 2, "#ff2a2a");
    }
    if (this.signal && Car.blink()) {
      const x = this.signal == "left" ? -w + 4 : w - 4;
      lamp(x, -h + 5, "#ffb300");
      lamp(x, h - 5, "#ffb300");
    }
    ctx.restore();
  }

  // on and off, about 1.5 times a second
  static blink() {
    return performance.now() % 660 < 360;
  }
}
