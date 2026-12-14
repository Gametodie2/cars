/* Traffic lights as an input to the neural network.
   The network gets two extra numbers next to its rays and speed:
     lightNear: 0 when there is no light ahead in its lane, rising to 1 right at the stop line
     lightRed:  1 when it is red, or yellow with enough room left to stop; 0 otherwise
   It is never told what to do with them. Driving through a red light counts as a crash,
   so during training only the brains that learned to stop survive. */
const LIGHT_RANGE = 350; // how far ahead (px) the light sensor looks: as far as the rays, and past the car's braking distance

function prepareLights(world) {
  return world.markings
    .filter((m) => m instanceof Light)
    .map((l) => {
      const perp = perpendicular(l.directionVector);
      return {
        light: l,
        // the stop line across the lane, the same line Light.draw paints
        stop: [add(l.center, scale(perp, l.width / 2)), add(l.center, scale(perp, -l.width / 2))],
      };
    });
}

function lightAhead(car, lights) {
  const fx = -Math.sin(car.angle);
  const fy = -Math.cos(car.angle);
  let best = null;
  for (const entry of lights) {
    const l = entry.light;
    const dx = l.center.x - car.x;
    const dy = l.center.y - car.y;
    const ahead = dx * fx + dy * fy; // distance along the car's heading
    if (ahead < 0 || ahead > LIGHT_RANGE) continue;
    const side = Math.abs(dx * fy - dy * fx); // sideways: is it in this lane?
    if (side > l.width / 2) continue;
    const facing = Math.abs(l.directionVector.x * fx + l.directionVector.y * fy);
    if (facing < 0.7) continue; // a light for crossing traffic
    if (!best || ahead < best.ahead) best = { entry, ahead };
  }
  return best;
}

function lightInputs(car, lights) {
  const hit = lightAhead(car, lights);
  if (!hit) return [0, 0];
  const state = hit.entry.light.state;
  // yellow: is there still room to roll to a stop, or is it safer to drive on?
  const room = hit.ahead - car.height / 2 - (car.speed * car.speed) / (2 * car.friction);
  const red = state == "red" || (state == "yellow" && room > 5) ? 1 : 0;
  return [1 - hit.ahead / LIGHT_RANGE, red];
}

function ranRedLight(car, lights) {
  for (const entry of lights) {
    if (entry.light.state != "red") continue;
    if (polysIntersect(car.polygon, entry.stop)) return true;
  }
  return false;
}
