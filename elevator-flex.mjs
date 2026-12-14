const stripCount = 8;
export const floorGap = .015;
export const bendStep = 5;
export const bendLimit = 60;
const padding = .005;

// Bend across the width along a circular arc. Its angle is the difference
// between the end tangents, with the original width kept as the arc length.
export function bendPoint(x, y, curvature) {
  if (!curvature) return [x, y];
  const angle = x * curvature;
  const radius = 1 / curvature;
  return [(radius - y) * Math.sin(angle), y + (radius - y) * 2 * Math.sin(angle / 2) ** 2];
}

export function bentLeadingEdge(width, bend) {
  return bendPoint(-width / 2, 0, bend * Math.PI / (180 * width));
}

export function atPivot(pivot, heading, bend) {
  const [x, y] = bentLeadingEdge(pivot.width, bend);
  const angle = heading * Math.PI / 180;
  return {
    x: pivot.x + Math.sin(angle) * x + Math.cos(angle) * y,
    z: pivot.z - Math.cos(angle) * x + Math.sin(angle) * y,
    heading, tilt: 90, bend, pivot,
  };
}

export function bendStrips(size, bend) {
  const curvature = bend * Math.PI / (180 * size.width);
  const halfThickness = size.thickness / 2;
  if (!curvature) return [{ x: 0, y: 0, angle: 0, along: size.width / 2, across: halfThickness }];
  const step = size.width / stripCount;
  const radius = 1 / Math.abs(curvature);
  const halfAngle = step * Math.abs(curvature) / 2;
  // Each rectangle encloses an entire arc segment, including its inner and outer faces.
  const inset = (radius - halfThickness) * Math.sin(halfAngle / 2) ** 2;
  const along = (radius + halfThickness) * Math.sin(halfAngle);
  return Array.from({ length: stripCount }, (_, index) => {
    const center = (index + .5) * step - size.width / 2;
    const [x, y] = bendPoint(center, Math.sign(bend) * inset, curvature);
    return { x, y, angle: center * curvature, along, across: halfThickness + inset };
  });
}

export function createLowElevatorCheck(space, size) {
  const active = space.solids.filter(({ position, dimensions }) =>
    position[1] + dimensions[1] / 2 >= floorGap - padding &&
    position[1] - dimensions[1] / 2 <= floorGap + size.length + padding,
  ).map(({ id, label, position, dimensions }) => ({
    id, label, x: position[0], z: position[2], w: dimensions[0] / 2, d: dimensions[2] / 2,
    bottom: position[1] - dimensions[1] / 2, top: position[1] + dimensions[1] / 2,
  }));
  const footprints = new Map();

  function footprint(bend, heading) {
    const key = bend * 1000 + heading;
    const fixedGrid = Number.isInteger(bend) && Number.isInteger(heading * 2);
    if (fixedGrid && footprints.has(key)) return footprints.get(key);
    const h = heading * Math.PI / 180;
    const sin = Math.sin(h);
    const cos = Math.cos(h);
    const strips = bendStrips(size, bend).map(strip => {
      const ux = -Math.sin(h + strip.angle);
      const uz = Math.cos(h + strip.angle);
      const w = strip.along * Math.abs(ux) + strip.across * Math.abs(uz);
      const d = strip.along * Math.abs(uz) + strip.across * Math.abs(ux);
      return { ...strip, ux, uz, w, d, x: -sin * strip.x - cos * strip.y, z: cos * strip.x - sin * strip.y };
    });
    const shape = {
      strips,
      front: Math.min(...strips.map(strip => strip.z - strip.d)),
      rear: Math.max(...strips.map(strip => strip.z + strip.d)),
    };
    if (fixedGrid) footprints.set(key, shape);
    return shape;
  }

  function collision({ x, z, heading, bend = 0 }, point = false) {
    const shape = footprint(bend, heading);
    for (const box of active) {
      if (z + shape.rear + padding * 1.42 < box.z - box.d || z + shape.front - padding * 1.42 > box.z + box.d) continue;
      for (const strip of shape.strips) {
        const dx = box.x - x - strip.x;
        const dz = box.z - z - strip.z;
        if (Math.abs(dx) > box.w + strip.w + padding * 1.42 || Math.abs(dz) > box.d + strip.d + padding * 1.42) continue;
        if (Math.abs(dx * strip.ux + dz * strip.uz) > strip.along + padding + box.w * Math.abs(strip.ux) + box.d * Math.abs(strip.uz)) continue;
        if (Math.abs(dx * strip.uz - dz * strip.ux) > strip.across + padding + box.w * Math.abs(strip.uz) + box.d * Math.abs(strip.ux)) continue;
        if (!point) return box;
        return {
          ...box,
          point: [
            Math.max(box.x - box.w, Math.min(box.x + box.w, x + strip.x)),
            (Math.max(box.bottom, floorGap) + Math.min(box.top, floorGap + size.length)) / 2,
            Math.max(box.z - box.d, Math.min(box.z + box.d, z + strip.z)),
          ],
        };
      }
    }
    return null;
  }

  return { footprint, clear: pose => !collision(pose), collision };
}
