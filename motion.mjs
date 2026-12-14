import { Box3, Euler, MathUtils, Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { OBB } from 'three/addons/math/OBB.js';
import { animateElevatorPlan, findElevatorPlan, findCornerElevatorPlan, findUprightEntry } from './elevator-planner.mjs';
import { createLowElevatorCheck, floorGap, bentLeadingEdge, bendLimit, bendStrips } from './elevator-flex.mjs';

export const sizes = {
  single: { label: '標準單人', length: 1.88, width: .90, thickness: .21 },
  singleXL: { label: '單人加大', length: 1.88, width: 1.05, thickness: .21 },
  double: { label: '標準雙人', length: 1.88, width: 1.52, thickness: .21 },
  queen: { label: '雙人加大', length: 1.88, width: 1.82, thickness: .21 },
  king: { label: '雙人特大', length: 2.12, width: 1.82, thickness: .21 },
};

export function leadingPoint(pose, size) {
  if (!pose.lowEntry && !pose.stairBend) return new Vector3(0, 0, -size.length / 2);
  const [x, y] = bentLeadingEdge(size.width, pose.bend);
  return new Vector3(x, y, pose.lowEntry ? size.length / 2 : 0);
}

// The poses are authored for the illustrative stair. The collision check also sees
// every interpolated movement, including after a size or angle change.
const poses = {
  late: [
    [0, -.09, .59, 1.75, 0, 22, 86],
    [.24, -.12, .88, 1.00, 0, 16, 86],
    [.41, -.12, .91, .40, 0, 17, 86],
    [.64, .27, 1.02, .13, 62, 17, 86],
    [.80, .85, 1.30, -.04, 90, 22, 86],
    [1, 1.98, 1.85, -.07, 90, 27, 86],
  ],
  early: [
    [0, -.09, .59, 1.75, 0, 22, 86],
    [.24, -.05, .91, 1.06, 13, 24, 86],
    [.43, .25, 1.05, .65, 42, 29, 86],
    [.63, .65, 1.19, .32, 73, 24, 86],
    [.80, 1.12, 1.40, .14, 90, 22, 86],
    [1, 1.98, 1.85, -.07, 90, 27, 86],
  ],
};

const rotationAt = (heading, tilt, roll) => new Quaternion().setFromEuler(new Euler(
  MathUtils.degToRad(tilt), MathUtils.degToRad(-heading), MathUtils.degToRad(roll), 'YXZ',
));
const stairBendFrame = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
const stairBendPeak = Object.fromEntries(Object.entries(poses).map(([route, keyframes]) => {
  const end = keyframes.findIndex(frame => frame[4] >= 45);
  const [from, to] = keyframes.slice(end - 1, end + 1);
  return [route, MathUtils.lerp(from[0], to[0], (45 - from[4]) / (to[4] - from[4]))];
}));

function adjustmentAt(at, progress) {
  if (at === undefined) return 0;
  const offset = progress - at;
  return MathUtils.clamp(1 - Math.abs(offset) / (offset < 0 ? .15 : .32), 0, 1);
}

function stairsPose(space, route, progress, adjustment, size, stairBend) {
  const keyframes = poses[route];
  const end = keyframes.findIndex(([time]) => time >= progress);
  const from = keyframes[Math.max(0, end - 1)];
  const to = keyframes[Math.max(0, end)];
  const blend = end > 0 ? (progress - from[0]) / (to[0] - from[0]) : 0;
  const [x, y, z, yaw, pitch, roll] = from.slice(1).map((value, i) => MathUtils.lerp(value, to[i + 1], blend));
  const influence = adjustmentAt(adjustment?.at, progress);
  const heading = yaw + influence * (adjustment?.yaw ?? 0);
  const tilt = pitch + influence * (adjustment?.pitch ?? 0);
  const rotation = rotationAt(heading, tilt, roll);
  // Turn the model and its local axes together so the arc follows the full mattress length.
  if (stairBend) rotation.multiply(stairBendFrame);
  const bend = stairBend * MathUtils.smoothstep(yaw, 18, 45) * (1 - MathUtils.smoothstep(yaw, 45, 84));
  // Keep the wider mattress higher above the treads while carrying it on edge.
  const carryHeight = (size.width - sizes.single.width) * .50;
  const lowerOffset = (space.lowerWidth - space.width) * .5 * (1 - MathUtils.smoothstep(progress, .22, .58));
  const upperOffset = (space.upperWidth - space.depth) * .5 * MathUtils.smoothstep(progress, .56, .9);
  const mappedX = x > .85 ? x - .85 + space.width / 2 : x * space.width / 1.7;
  const mappedZ = z > .85 ? z - .85 + space.depth / 2 : z * space.depth / 1.7;
  return { position: new Vector3(mappedX + lowerOffset, y + carryHeight, mappedZ + upperOffset),
    rotation, heading, tilt, bend, stairBend: Boolean(stairBend) };
}

export const startingOffsets = { at: 0, yaw: 0, pitch: 0, x: 0, z: 0 };
const axes = ['yaw', 'pitch', 'x', 'z'];

export function elevatorActions(steps) {
  let previous = startingOffsets;
  return steps.filter(step => {
    if (axes.every(axis => step[axis] === previous[axis])) return false;
    previous = step;
    return true;
  });
}

function actionStart(previousTime, time) {
  return Math.max(MathUtils.lerp(previousTime, time, .35), time - .075);
}

function elevatorMovement(progress, actions) {
  let previous = startingOffsets;
  for (const action of actions) {
    if (action.at < progress) {
      previous = action;
      continue;
    }
    const start = actionStart(previous.at, action.at);
    if (progress < start) {
      const travel = MathUtils.lerp(previous.at, action.at, (progress - previous.at) / (start - previous.at));
      return { ...previous, travel };
    }
    const mix = start === action.at ? 1 : MathUtils.smoothstep(progress, start, action.at);
    return {
      travel: action.at,
      yaw: MathUtils.lerp(previous.yaw, action.yaw, mix),
      pitch: MathUtils.lerp(previous.pitch, action.pitch, mix),
      x: MathUtils.lerp(previous.x, action.x, mix),
      z: MathUtils.lerp(previous.z, action.z, mix),
    };
  }
  return { ...previous, travel: progress };
}

function elevatorPose(space, pitch, progress, actions, size) {
  const movement = elevatorMovement(progress, actions);
  const heading = movement.yaw;
  const tilt = pitch * MathUtils.smoothstep(movement.travel, 0, .30) + movement.pitch;
  const nominal = MathUtils.degToRad(pitch);
  const halfDepth = (size.length * Math.cos(nominal) + size.width * Math.sin(nominal)) / 2;
  const largestSlope = Math.min(nominal, Math.atan2(size.width, size.length));
  const halfSwing = (size.length * Math.cos(largestSlope) + size.width * Math.sin(largestSlope)) / 2;
  const start = Math.max(halfSwing + .10, space.approachDepth / 2);
  const end = -Math.max(space.cabinDepth / 2, halfDepth + .08);
  const travel = pitch ? Math.max(0, (movement.travel - .30) / .70) : movement.travel;
  return rigidElevatorPose({
    x: movement.x / 100, z: MathUtils.lerp(start, end, travel) - movement.z / 100, heading, tilt,
  }, size);
}

function rigidElevatorPose({ x, z, heading, tilt }, size) {
  const slope = MathUtils.degToRad(tilt);
  const halfHeight = (size.width * Math.abs(Math.cos(slope)) + size.length * Math.abs(Math.sin(slope))) / 2;
  return {
    position: new Vector3(x, halfHeight + .035, z),
    rotation: rotationAt(heading, tilt, 90), heading, tilt,
  };
}

const mattressBounds = new OBB();
const matrix = new Matrix4();
const stripBounds = [];
const stripAxis = new Vector3(0, 0, 1);
const stripRotation = new Quaternion();

function setBounds(pose, size, margin) {
  mattressBounds.center.copy(pose.position);
  mattressBounds.halfSize.set(size.width / 2 + margin, size.thickness / 2 + margin, size.length / 2 + margin);
  mattressBounds.rotation.setFromMatrix4(matrix.makeRotationFromQuaternion(pose.rotation));
}

function poseBounds(pose, size, margin) {
  if (!pose.bend) {
    setBounds(pose, size, margin);
    return [mattressBounds];
  }
  return bendStrips(size, pose.bend).map(({ x, y, angle, along, across }, index) => {
    const bounds = stripBounds[index] ??= new OBB();
    bounds.center.set(x, y, 0).applyQuaternion(pose.rotation).add(pose.position);
    bounds.halfSize.set(along + margin, across + margin, size.length / 2 + margin);
    stripRotation.setFromAxisAngle(stripAxis, angle).premultiply(pose.rotation);
    bounds.rotation.setFromMatrix4(matrix.makeRotationFromQuaternion(stripRotation));
    return bounds;
  });
}

function corners(bounds) {
  const extent = bounds.halfSize;
  return [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z =>
    new Vector3(x * extent.x, y * extent.y, z * extent.z).applyMatrix3(bounds.rotation).add(bounds.center),
  )));
}

// Clip the edges of one box against the other to locate the contact in 3D.
const unitCube = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
const edges = [[0,1],[0,2],[0,4],[1,3],[1,5],[2,3],[2,6],[3,7],[4,5],[4,6],[5,7],[6,7]];

function edgeContact(source, target) {
  const vertices = corners(source);
  const transform = target.rotation.clone().transpose();
  const local = vertices.map(point => point.clone().sub(target.center).applyMatrix3(transform).divide(target.halfSize));
  for (const [start, end] of edges) {
    let entry = 0;
    let exit = 1;
    for (const axis of ['x', 'y', 'z']) {
      const a = local[start][axis];
      const delta = local[end][axis] - a;
      if (Math.abs(delta) < 1e-9) {
        if (a < unitCube.min[axis] || a > unitCube.max[axis]) entry = Infinity;
        continue;
      }
      const first = (unitCube.min[axis] - a) / delta;
      const last = (unitCube.max[axis] - a) / delta;
      entry = Math.max(entry, Math.min(first, last));
      exit = Math.min(exit, Math.max(first, last));
    }
    if (entry <= exit) return vertices[start].lerp(vertices[end], entry);
  }
  return null;
}

function scan(poseAt, obstacles, size, actions) {
  const samples = Array.from({ length: 1025 }, (_, i) => i / 1024);
  let previousTime = 0;
  for (const action of actions) {
    const start = actionStart(previousTime, action.at);
    for (let i = 0; i <= 96; i++) samples.push(MathUtils.lerp(start, action.at, i / 96));
    previousTime = action.at;
  }
  if (actions.length) samples.sort((a, b) => a - b);
  function intersection(progress) {
    const pieces = poseBounds(poseAt(progress), size, 0);
    for (const obstacle of obstacles) {
      const piece = pieces.find(bounds => bounds.intersectsOBB(obstacle.bounds, 1e-8));
      if (piece) return { obstacle, piece };
    }
    return null;
  }
  for (let i = 0; i < samples.length; i++) {
    let end = samples[i];
    if (!intersection(end)) continue;
    let safe = samples[Math.max(0, i - 1)];
    for (let j = 0; j < 12; j++) {
      const middle = (safe + end) / 2;
      if (intersection(middle)) end = middle;
      else safe = middle;
    }
    const contact = poseAt(end);
    const { obstacle, piece } = intersection(end);
    const point = edgeContact(piece, obstacle.bounds) ?? edgeContact(obstacle.bounds, piece) ??
      obstacle.bounds.clampPoint(contact.position, new Vector3());
    return { at: end, safe, id: obstacle.id, label: obstacle.label, point };
  }
  return null;
}

export function createSimulation(space, size) {
  const maxBend = size.length === sizes.king.length && size.width === sizes.king.width ? 90 : bendLimit;
  const obstacles = space.solids.map(solid => ({
    ...solid,
    bounds: new OBB(new Vector3(...solid.position), new Vector3(...solid.dimensions).multiplyScalar(.5), new Matrix3()),
  }));
  const boundaries = obstacles.filter(obstacle => obstacle.material !== 'tread');

  function inspect(pose, pitch, actions, scanActions, shape = size) {
    let hit = scan(pose, obstacles, shape, scanActions);
    if (!hit && space.kind === 'elevator') {
      const last = pose(1);
      setBounds(last, size, 0);
      const outside = corners(mattressBounds).find(corner => corner.z > -.065);
      if (outside) hit = { at: 1, safe: .999, label: '床尾仍在門外', point: outside, incomplete: true };
    }
    function elevatorPhase(progress) {
      setBounds(pose(progress), size, 0);
      const edges = corners(mattressBounds).map(corner => corner.z);
      if (Math.min(...edges) > .065) return 'outside';
      if (Math.max(...edges) < -.065) return 'inside';
      return 'door';
    }
    return { pose, hit, pitch, elevatorPhase, actions };
  }

  function evaluate(route, adjustment, pitch = 0, stairBend = 0) {
    const actions = space.kind === 'elevator' ? elevatorActions(adjustment ?? []) : [];
    const pose = space.kind === 'stairs'
      ? progress => stairsPose(space, route, progress, adjustment, size, stairBend)
      : progress => elevatorPose(space, pitch, progress, actions, size);
    const displaySize = stairBend ? { ...size, length: size.width, width: size.length } : size;
    const result = inspect(pose, pitch, actions, actions, displaySize);
    return stairBend ? { ...result, displaySize, bendAt: stairBendPeak[route] } : result;
  }

  // Local x follows the side being curved, local z is the upright edge.
  // A long mattress can pass under a low lintel by standing on its other side.
  const orientations = space.kind === 'elevator' ? [size, { ...size, length: size.width, width: size.length }]
    .filter((s, i) => (i === 0 || size.length !== size.width) &&
      s.length + floorGap + .005 < Math.min(space.doorHeight, space.cabinHeight))
    .map(s => ({ upright: s, check: createLowElevatorCheck(space, s), axis: s === size ? '寬' : '長' })) : [];

  function planElevator({ cornerOnly = false, direction = 0, left = false, angle = null } = {}) {
    if (angle !== null && (!Number.isFinite(angle) || angle < 0 || angle > maxBend)) throw new RangeError('Invalid test angle');
    function clear(state) {
      setBounds(rigidElevatorPose(state, size), size, .005);
      return !obstacles.some(({ bounds }) => mattressBounds.intersectsOBB(bounds, 1e-8));
    }
    const rigidPath = !cornerOnly && !angle && findElevatorPlan(space, size, clear);
    if (rigidPath) {
      const animation = animateElevatorPlan(rigidPath);
      const result = inspect(progress => rigidElevatorPose(animation.sample(progress), size), 0, animation.actions, []);
      if (!result.hit) return { ...result, duration: animation.duration };
    }
    let best = null;
    for (const option of orientations) {
      const { upright, check } = option;
      const straight = !cornerOnly && !angle && findUprightEntry(space, upright, check);
      if (straight) return animateLow(option, straight);
      const corner = findCornerElevatorPlan(space, upright, check, {
        maxBend, direction, left, preview: cornerOnly || angle !== null, angle,
      });
      if (!corner) continue;
      const plan = animateLow(option, corner);
      if (!plan.preview && (cornerOnly || angle !== null || plan.bend === 0)) return plan;
      if (!best || (best.preview ? !plan.preview || plan.bend > best.bend : !plan.preview && plan.bend < best.bend)) best = plan;
    }
    return best;
  }

  function animateLow({ upright: size, check, axis }, low) {
    const { path, preview } = low;
    const { actions, duration, sample } = animateElevatorPlan(path);
    let hit = null;
    if (preview) {
      // The last trial moves from a known clear pose into the first blocked
      // five-degree interval. Keep the collision frame and last clear pose.
      let safe = actions.at(-1).start;
      let at;
      for (let i = 1; i <= 1000; i++) {
        const progress = MathUtils.lerp(actions.at(-1).start, 1, i / 1000);
        if (!check.clear(sample(progress))) {
          at = progress;
          break;
        }
        safe = progress;
      }
      if (at !== undefined) {
        for (let i = 0; i < 12; i++) {
          const middle = (safe + at) / 2;
          if (check.clear(sample(middle))) safe = middle;
          else at = middle;
        }
        const contact = check.collision(sample(at), true);
        hit = { at, safe, id: contact.id, label: contact.label, point: new Vector3(...contact.point), approximate: true };
      }
    }
    function pose(progress) {
      const state = sample(progress);
      const { x, z, heading, tilt, bend, pivot } = state;
      return {
        position: new Vector3(x, size.length / 2 + floorGap, z),
        rotation: rotationAt(heading, tilt, 90), heading, tilt, bend, pivot, lowEntry: true,
      };
    }
    function elevatorPhase(progress) {
      const { z, bend, heading } = sample(progress);
      const { front, rear } = check.footprint(bend, heading);
      if (z + front > .065) return 'outside';
      if (z + rear < -.065) return 'inside';
      return 'door';
    }
    return {
      pose, elevatorPhase, actions, duration, hit, lowEntry: true, preview, axis, upright: size,
      pivot: path.at(-1).pivot,
      bend: preview ? Math.abs(sample(hit?.at ?? 1).bend) : Math.max(...path.map(state => Math.abs(state.bend))),
      endBend: Math.abs(path.at(-1).bend),
    };
  }

  function test(route, adjustment, basePitch, stairBend = 0) {
    if (space.kind === 'stairs') {
      if (!Number.isFinite(stairBend) || Math.abs(stairBend) > maxBend) throw new RangeError('Invalid test angle');
      return evaluate(route, adjustment, basePitch, stairBend);
    }
    if (route === 'late' || basePitch !== undefined) return evaluate(route, adjustment, basePitch);
    let best;
    for (const pitch of [35, 55, 70, 90]) {
      const current = evaluate(route, adjustment, pitch);
      if (!current.hit) return current;
      if (!best || current.hit.at > best.hit.at) best = current;
    }
    return best;
  }

  // Estimate room to manoeuvre by expanding each face of the test envelope.
  // Ignore treads/floor for this number. The playback still checks them.
  function margin(result) {
    const poses = Array.from({ length: 257 }, (_, i) => result.pose(i / 256));
    let safe = 0;
    let limit = .101;
    for (let i = 0; i < 7; i++) {
      const allowance = (safe + limit) / 2;
      const blocked = poses.some(pose => {
        const pieces = poseBounds(pose, result.displaySize ?? size, allowance);
        return boundaries.some(({ bounds }) => pieces.some(piece => piece.intersectsOBB(bounds, 1e-8)));
      });
      setBounds(poses.at(-1), size, allowance);
      const finalOutside = space.kind === 'elevator' && corners(mattressBounds).some(corner => corner.z > -.065);
      if (blocked || finalOutside) limit = allowance;
      else safe = allowance;
    }
    return Math.floor(safe * 100);
  }

  return { test, margin, planElevator, maxBend };
}
