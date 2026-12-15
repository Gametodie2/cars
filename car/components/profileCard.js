/* A card about whoever you follow: for somebody on foot their name, age, job, mood and where they
   are going; for a car its driver and its trip. Next to the brain, which shows how they decide. */
class ProfileCard {
  constructor(card) {
    this.card = card;
    this.face = card.querySelector("canvas");
    this.name = card.querySelector("h2");
    this.about = card.querySelector(".about");
    this.rows = card.querySelector("dl");
    this.last = 0;
    this.closed = false;
    card.querySelector(".hide").addEventListener("click", () => this.show(this.closed));
    this.show(false); // only the name, until you open it
  }

  show(open) {
    this.closed = !open;
    this.card.classList.toggle("closed", this.closed);
    this.card.querySelector(".hide").setAttribute("aria-expanded", open);
  }

  static #words = { f: "woman", m: "man" };
  static #kids = { f: "girl", m: "boy" };

  // a driver for a car, made up the first time somebody looks
  static driverOf(car) {
    car.driver ||= Citizens.make(Math.random() < 0.85 ? "adult" : "senior");
    if (car.truck || car.bus) car.driver.job = car.bus ? "Bus driver" : "Truck driver";
    if (car.emergency) car.driver.job = { ambulance: "Paramedic", police: "Police officer", fire: "Firefighter" }[car.emergency.kind];
    return car.driver;
  }

  update(subject, time) {
    if (!subject) return;
    // only a few times a second: the words don't change that fast
    if (subject == this.subject && time - this.last < 250) return;
    this.last = time;
    const fresh = subject != this.subject;
    this.subject = subject;
    const person = subject instanceof Person;
    const who = person ? subject.who : ProfileCard.driverOf(subject);
    const kid = who.group == "child" || who.group == "teen";
    const sex = (kid ? ProfileCard.#kids : ProfileCard.#words)[who.gender];
    const rows = [];
    if (person) {
      const kmh = subject.walking && !subject.inside ? Math.round(subject.pace / Person.KMH * 10) / 10 : 0;
      rows.push(["Now", subject.doing]);
      if (subject.resident && subject.inside) rows.push(["Leaves", town.life.leaves(subject.resident)]);
      if (subject.builder) rows.push(["Site", `${subject.builder.phase.name}, ${Math.round(subject.builder.phase.k * 100)}%`]);
      rows.push(["Mood", who.mood]);
      rows.push(["Speed", kmh ? `${kmh} km/h` : "standing still"]);
      const family = subject.leader ? [subject.leader] : town.people.filter((p) => p.leader == subject);
      if (family.length) rows.push([subject.leader ? "With" : "Children", family.map((p) => `${p.who.first} (${p.who.age})`).join(", ")]);
    } else {
      const kind = subject.bus ? `Bus, line ${subject.bus.number}` : subject.truck ? "Truck" : subject.towTruck ? "Tow truck" : subject.siteTruck ? { mixer: "Concrete mixer", milk: "Milk lorry", supply: "Lorry with bricks", supplyEmpty: "Lorry" }[subject.model] || "Dump truck" : subject.model == "farmTractor" ? "Tractor" : subject == world.player ? "Your car" : subject.emergency ? Town.EMERGENCY[subject.emergency.kind].name : "Car";
      rows.push(["Vehicle", kind]);
      if (subject.emergency) rows.push(["Siren", subject.emergency.siren ? "On: the others make way" : "Off"]);
      if (subject.style) rows.push(["Drives", { calm: "Calmly", normal: "Normally", sporty: "Sporty: overtakes sooner" }[subject.style]]);
      if (subject.purpose) rows.push(["Trip", subject.purpose]);
      rows.push(["Now", BrainPanel.says(subject)]);
      rows.push(["Speed", `${Math.round(Math.abs(subject.speed) * 36)} km/h`]);
      if (!subject.bus && !subject.truck && !subject.player && !subject.emergency) rows.push(["Mood", who.mood]);
    }
    this.name.textContent = subject.player ? "You" : `${who.first} ${who.last}`;
    this.about.textContent = subject.player ? (matchMedia("(pointer: coarse)").matches ? "Drive with the buttons below" : "W A S D or the arrow keys to drive") : `${who.age} · ${sex} · ${who.job}`;
    const html = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${ProfileCard.#safe(v)}</dd></div>`).join("");
    if (this.rows.innerHTML != html) this.rows.innerHTML = html;
    if (fresh) this.#paint(subject, person);
  }

  static #safe(text) {
    return String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  }

  // a small picture: the person seen from above, or the colour of the car
  #paint(subject, person) {
    const c = this.face;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = c.height = 52 * dpr;
    const g = c.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#2a2e38";
    g.beginPath();
    g.arc(26, 26, 26, 0, 7);
    g.fill();
    if (person) {
      const copy = Object.assign(Object.create(Object.getPrototypeOf(subject)), subject, { x: 0, y: 0, heading: -Math.PI / 2, facing: -Math.PI / 2, stride: 0, look: 0, state: "path" });
      g.translate(26, 28);
      g.scale(2.6 / copy.size * 0.52, 2.6 / copy.size * 0.52);
      copy.draw(g);
    } else if (subject.model && !subject.truck && !subject.bus) {
      // its own model (vehicles.js), as big as fits in the circle
      const pic = Vehicles.picture(subject.model, subject.color);
      const k = 44 / Math.max(pic.h, pic.w);
      g.drawImage(pic.canvas, 26 - (pic.w * k) / 2, 26 - (pic.h * k) / 2, pic.w * k, pic.h * k);
    } else {
      g.fillStyle = subject.color || "#ccc";
      g.beginPath();
      g.roundRect(17, 9, 18, 34, 5);
      g.fill();
      g.fillStyle = "rgba(20, 30, 45, 0.75)";
      g.fillRect(19, 15, 14, 7);
      g.fillRect(19, 32, 14, 5);
    }
  }
}
