import { atPivot, bendStep } from './elevator-flex.mjs';

const radians = degrees => degrees * Math.PI / 180;
const grid = .04;
const turn = 5;

function halfDepth(size, tilt, heading = 0) {
  const pitch = radians(tilt);
  const yaw = radians(heading);
  return ((size.length * Math.cos(pitch) + size.width * Math.sin(pitch)) * Math.abs(Math.cos(yaw)) +
    size.thickness * Math.abs(Math.sin(yaw))) / 2;
}

function interpolate(from, to, t) {
  const heading = from.heading + (to.heading - from.heading) * t;
  const bend = (from.bend ?? 0) + ((to.bend ?? 0) - (from.bend ?? 0)) * t;
  if (from.pivot && from.pivot === to.pivot) return atPivot(from.pivot, heading, bend);
  return {
    x: from.x + (to.x - from.x) * t,
    z: from.z + (to.z - from.z) * t,
    tilt: from.tilt + (to.tilt - from.tilt) * t,
    heading, bend,
  };
}

function sweep(from, to, clear, radius) {
  const distance = Math.hypot(to.x - from.x, to.z - from.z) +
    radians(Math.abs(to.heading - from.heading) + 2 * Math.abs(to.tilt - from.tilt) +
      Math.abs((to.bend ?? 0) - (from.bend ?? 0))) * radius;
  // The nearest sample is at most 4 mm of motion away, within the 5 mm collision padding.
  const samples = Math.max(1, Math.ceil(distance / .008));
  for (let i = 1; i <= samples; i++) {
    if (!clear(interpolate(from, to, i / samples))) return false;
  }
  return true;
}

class Queue {
  items = [];

  push(item) {
    let i = this.items.length;
    this.items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].priority <= item.priority) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }

  pop() {
    const first = this.items[0];
    const last = this.items.pop();
    if (!this.items.length) return first;
    let i = 0;
    while (i * 2 + 1 < this.items.length) {
      let child = i * 2 + 1;
      if (this.items[child + 1]?.priority < this.items[child].priority) child++;
      if (last.priority <= this.items[child].priority) break;
      this.items[i] = this.items[child];
      i = child;
    }
    this.items[i] = last;
    return first;
  }
}

const neighbors = [
  [0, -1, 0], [0, -1, 1], [0, -1, -1],
  [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0],
  [1, -1, 0], [-1, -1, 0], [0, 1, 0],
];

function search(space, start, clear, canMove, rearEdge, direction = -1, budget = 4500) {
  const depthAt = Array.from({ length: 37 }, (_, i) => rearEdge((i - 18) * turn));
  const across = Math.ceil(Math.max(space.cabinWidth, space.approachWidth) / (2 * grid));
  const farther = Math.ceil(space.approachDepth / grid);
  const nearer = -Math.ceil(space.cabinDepth / grid);
  const key = (i, j, k) => (i + across) * (farther - nearer + 1) * 37 + (j - nearer) * 37 + k + 18;
  const queue = new Queue();
  const first = { i: Math.round(start.x / grid), j: Math.round(start.z / grid),
    k: Math.round(start.heading / turn), cost: 0, priority: 0, pose: start };
  const toPose = (i, j, k) => ({
    ...start, x: start.x + (i - first.i) * grid, z: start.z + (j - first.j) * grid, heading: k * turn,
  });
  const remaining = (pose, k) => -direction * pose.z + depthAt[k + 18] + .069;
  const visited = new Map([[key(first.i, first.j, first.k), first]]);
  const blocked = new Set();
  queue.push(first);

  for (let inspected = 0; queue.items.length && inspected < budget; inspected++) {
    const current = queue.pop();
    if (visited.get(key(current.i, current.j, current.k)) !== current) continue;
    if (remaining(current.pose, current.k) <= 0) {
      const path = [];
      for (let node = current; node; node = node.parent) path.push(node.pose);
      return path.reverse();
    }
    for (const [dx, dz, da] of neighbors) {
      const i = current.i + dx;
      const j = current.j - direction * dz;
      const k = current.k + da;
      if (i < -across || i > across || j < nearer || j > farther || Math.abs(k) > 18) continue;
      const id = key(i, j, k);
      const cost = current.cost + Math.hypot(dx, dz) * grid + Math.abs(da) * .028 + (dz > 0 ? .032 : 0);
      if (blocked.has(id) || (visited.get(id)?.cost ?? Infinity) <= cost) continue;
      const pose = toPose(i, j, k);
      if (!clear(pose)) {
        blocked.add(id);
        continue;
      }
      if (!canMove(current.pose, pose)) continue;
      const distanceToDoor = Math.max(0, remaining(pose, k));
      const next = { i, j, k, cost, priority: cost + 2.1 * distanceToDoor, pose, parent: current };
      visited.set(id, next);
      queue.push(next);
    }
  }
  return null;
}

function simplify(path, canMove) {
  const result = [path[0]];
  for (let from = 0; from < path.length - 1;) {
    let to = path.length - 1;
    while (to > from + 1 && !canMove(path[from], path[to])) to--;
    result.push(path[to]);
    from = to;
  }
  return result;
}

export function findElevatorPlan(space, size, clear) {
  if (Math.min(size.length, size.width, size.thickness) > Math.min(space.doorWidth, space.doorHeight)) return null;
  const radius = Math.hypot(size.length, size.width, size.thickness) / 2;
  const canMove = (from, to) => sweep(from, to, clear, radius);
  const starts = [];
  for (const tilt of [0, 90, 70, 55, 35]) {
    const maximumSwing = Math.min(tilt, Math.atan2(size.width, size.length) * 180 / Math.PI);
    const z = Math.ceil(Math.max(halfDepth(size, maximumSwing) + .08, space.approachDepth / 2) / grid) * grid;
    const rest = { x: 0, z, heading: 0, tilt: 0 };
    const start = { ...rest, tilt };
    if (!clear(rest) || !canMove(rest, start)) continue;
    const end = { ...start, z: -Math.max(halfDepth(size, tilt) + .075, space.cabinDepth / 2) };
    const prefix = tilt ? [rest] : [];
    if (canMove(start, end)) return [...prefix, start, end];
    starts.push({ prefix, start });
  }
  for (const { prefix, start } of starts.sort((a, b) => b.start.tilt - a.start.tilt)) {
    const path = search(space, start, clear, canMove, heading => halfDepth(size, start.tilt, heading));
    if (path) return [...prefix, ...simplify(path, canMove)];
  }
  return null;
}

const pivotTurn = 2.5;
const pivotMoves = [
  [pivotTurn, 0], [-pivotTurn, 0], [0, bendStep], [0, -bendStep],
  [pivotTurn, bendStep], [pivotTurn, -bendStep], [-pivotTurn, bendStep], [-pivotTurn, -bendStep],
];

function rotateAtCorner(pivot, starts, clear, canMove, inside, maxBend, direction, angle) {
  const queue = new Queue();
  const visited = new Map();
  const key = ({ pose: { heading, bend }, peak }) => `${heading}:${bend}:${angle !== null && peak === angle}`;
  for (const start of starts) {
    const node = { pose: start.pose, start, peak: 0, cost: 0, priority: 0 };
    queue.push(node);
    visited.set(key(node), node);
  }
  while (queue.items.length) {
    const current = queue.pop();
    const { heading, bend } = current.pose;
    if (visited.get(key(current)) !== current) continue;
    if (inside(current.pose)) {
      const rotations = [];
      for (let node = current; node; node = node.parent) rotations.push(node.pose);
      return { rotations: rotations.reverse(), approach: current.start.approach, peak: current.peak };
    }
    for (const [dh, db] of pivotMoves) {
      const nextHeading = heading + dh;
      const nextBend = angle === null ? bend + db : db > 0
        ? Math.min(angle, (Math.floor(bend / bendStep) + 1) * bendStep)
        : db < 0 ? Math.max(-angle, (Math.ceil(bend / bendStep) - 1) * bendStep) : bend;
      if (nextHeading < 0 || nextHeading > 90 || Math.abs(nextBend) > maxBend || nextBend * direction < 0) continue;
      const peak = Math.max(current.peak, Math.abs(nextBend));
      const cost = current.cost + Math.abs(dh) + Math.abs(db);
      const priority = peak * 1000 + cost;
      const pose = atPivot(pivot, nextHeading, nextBend);
      if (angle !== null && peak < angle && inside(pose)) continue;
      const next = { pose, start: current.start, peak, cost, priority, parent: current };
      const id = key(next);
      if ((visited.get(id)?.priority ?? Infinity) <= priority || !clear(pose) || !canMove(current.pose, pose)) continue;
      visited.set(id, next);
      queue.push(next);
    }
  }
  return null;
}

function trialAtCorner(start, canMove, direction, limit) {
  let last = start.pose;
  while (Math.abs(last.bend) < limit) {
    const next = atPivot(last.pivot, last.heading, Math.min(limit, Math.abs(last.bend) + bendStep) * direction);
    if (!canMove(last, next)) return { start, last: next, reached: Math.abs(last.bend) };
    last = next;
  }
  return { start, last, reached: limit };
}

function mirrorCorner(path) {
  const right = path.at(-1).pivot;
  const left = { ...right, x: -right.x };
  return path.map(state => ({
    ...state, x: -state.x, heading: -state.heading, bend: -state.bend, pivot: state.pivot ? left : undefined,
  }));
}

export function findCornerElevatorPlan(space, size, { clear, footprint }, { maxBend, direction = 0, left = false, preview = false, angle = null }) {
  if (space.doorWidth < size.thickness) return null;
  const radius = Math.hypot(size.width, size.thickness);
  const canMove = (from, to) => sweep(from, to, clear, radius);
  const rear = heading => footprint(0, heading).rear;
  const inside = pose => pose.z + footprint(pose.bend, pose.heading).rear <= -.073;
  let best;
  let trial;
  for (const dx of [0, .04, .08]) {
    const inset = size.thickness / 2 + .012;
    const pivot = { x: space.cabinWidth / 2 - inset - dx, z: -space.cabinDepth + inset, width: size.width };
    if (pivot.x <= 0 || pivot.z >= -.073) continue;
    const starts = [];
    for (let heading = 0; heading <= 90; heading += turn) {
      const pose = atPivot(pivot, heading, 0);
      if (inside(pose) || !clear(pose)) continue;
      // Trace the straight mattress back out to verify that it can actually reach the pivot.
      const reversed = search(space, { ...pose, pivot: undefined }, clear, canMove, rear, 1, 1100);
      if (reversed) starts.push({ pose, approach: reversed.reverse() });
    }
    const candidate = rotateAtCorner(pivot, starts, clear, canMove, inside, angle ?? (best ? best.peak - bendStep : maxBend), direction, angle);
    if (candidate) best = candidate;
    if (best && (best.peak === 0 || angle !== null)) break;
    if (preview && angle !== 0 && !best) {
      for (const start of starts) {
        for (const sign of direction ? [direction] : [-1, 1]) {
          const attempt = trialAtCorner(start, canMove, sign, angle ?? maxBend);
          if (!trial || attempt.reached > trial.reached) trial = attempt;
        }
      }
    }
    // The experiment keeps the first reachable pivot when the bend direction changes.
    if (preview && starts.length) break;
  }
  if (!best) {
    if (!trial) return null;
    const approach = simplify(trial.start.approach, canMove);
    const path = [...approach.slice(0, -1), trial.start.pose, trial.last];
    return { path: left ? mirrorCorner(path) : path, preview: true };
  }
  const approach = simplify(best.approach, canMove);
  const peakIndex = best.rotations.findIndex(pose => Math.abs(pose.bend) === best.peak);
  const rotation = [...simplify(best.rotations.slice(0, peakIndex + 1), canMove),
    ...simplify(best.rotations.slice(peakIndex), canMove).slice(1)];
  const last = rotation.at(-1);
  const straight = atPivot(last.pivot, last.heading, 0);
  if (last.bend && inside(straight) && canMove(last, straight)) rotation.push(straight);
  const path = [...approach.slice(0, -1), ...rotation];
  return { path: left ? mirrorCorner(path) : path, preview: false };
}

// Search for a straight route in the alternate upright orientation.
export function findUprightEntry(space, size, { clear, footprint }) {
  if (space.doorWidth <= size.thickness || space.approachDepth < size.width + .08) return null;
  const radius = Math.hypot(size.width, size.thickness);
  const canMove = (a, b) => sweep(a, b, clear, radius);
  const rest = { x: 0, z: (space.approachDepth + .065) / 2, tilt: 90, heading: 0, bend: 0 };
  if (!clear(rest)) return null;
  const outsideEdge = heading => -footprint(0, heading).front;
  const candidates = [];
  for (let heading = -90; heading <= 90; heading += turn) {
    const shape = footprint(0, heading);
    const left = Math.min(...shape.strips.map(s => s.x - s.w));
    const right = Math.max(...shape.strips.map(s => s.x + s.w));
    const room = Math.min(space.cabinWidth - right + left, space.cabinDepth - .08 - shape.rear + shape.front);
    if (room < .01) continue;
    const pose = { x: -(left + right) / 2, z: -(space.cabinDepth + .08 + shape.front + shape.rear) / 2, tilt: 90, heading, bend: 0 };
    if (clear(pose)) candidates.push({ pose, room });
  }
  candidates.sort((a, b) => b.room - a.room);
  for (const { pose } of candidates.slice(0, 4)) {
    const reversed = search(space, pose, clear, canMove, outsideEdge, 1, 600);
    if (!reversed) continue;
    const path = simplify(reversed.reverse(), canMove);
    if (canMove(rest, path[0])) return { path: [rest, ...path], preview: false };
  }
  return null;
}

function actionLabel(a, b) {
  const options = [];
  const pitch = Math.round(b.tilt - a.tilt);
  const yaw = b.heading - a.heading;
  const across = Math.round((b.x - a.x) * 100);
  const advance = Math.round((a.z - b.z) * 100);
  const bend = b.bend ?? 0;
  const pivotSide = b.pivot?.x < 0 ? '左' : '右';
  const freeSide = pivotSide === '左' ? '右' : '左';
  if (a.pivot && a.pivot === b.pivot) {
    if (bend !== (a.bend ?? 0)) options.push(bend ? `固定支點，${freeSide}側彎至 ${Math.abs(bend)}°` : '固定支點回直');
    if (yaw) options.push(`繞支點${yaw > 0 ? '右轉' : '左轉'} ${Math.abs(yaw)}°`);
    return options.join('、');
  }
  if (b.pivot) options.push(`先進側抵達${pivotSide}後角支點`);
  if (pitch) options.push(`${pitch > 0 ? '抬前端' : '放低前端'} ${Math.abs(pitch)}°`);
  if (yaw) options.push(`${yaw > 0 ? '右轉' : '左轉'} ${Math.abs(yaw)}°`);
  if (across) options.push(`${across > 0 ? '右移' : '左移'} ${Math.abs(across)} cm`);
  if (advance) options.push(`${advance > 0 ? '前推' : '後退'} ${Math.abs(advance)} cm`);
  return options.join('、');
}

export function animateElevatorPlan(path) {
  const segments = path.slice(1).map((to, i) => {
    const from = path[i];
    const seconds = Math.max(.70, Math.hypot(to.x - from.x, to.z - from.z) * 2.2,
      Math.abs(to.heading - from.heading) * .032, Math.abs(to.tilt - from.tilt) * .026,
      Math.abs((to.bend ?? 0) - (from.bend ?? 0)) * .04);
    return { from, to, seconds, label: actionLabel(from, to) };
  });
  const duration = segments.reduce((sum, segment) => sum + segment.seconds, 0);
  let elapsed = 0;
  for (const segment of segments) {
    segment.start = elapsed / duration;
    elapsed += segment.seconds;
    segment.at = elapsed / duration;
  }
  function sample(progress) {
    const segment = segments.find(segment => progress <= segment.at) ?? segments.at(-1);
    if (progress >= segment.at) return segment.to;
    if (progress <= segment.start) return segment.from;
    const mix = Math.min(1, Math.max(0, (progress - segment.start) / (segment.at - segment.start)));
    return interpolate(segment.from, segment.to, mix * mix * (3 - 2 * mix));
  }
  return { actions: segments, duration: duration * 1000, sample };
}
