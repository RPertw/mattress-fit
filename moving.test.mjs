import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, leadingPoint, sizes } from './motion.mjs';
import { createLowElevatorCheck } from './elevator-flex.mjs';
import { elevatorSpace, measurementLines, stairSpace } from './spaces.mjs';

const elevator = {
  doorWidth: .9, doorHeight: 2.1, cabinWidth: 1.6, cabinDepth: 1.75, cabinHeight: 2.2,
  approachWidth: 2.2, approachDepth: 2.6,
};
const stairs = { lowerWidth: 1.25, upperWidth: 1.15, platformWidth: 1.4, platformDepth: 1.4 };

test('rulers span the measured distance on every axis', () => {
  for (const [dimensions, space] of [[stairs, stairSpace(stairs)], [elevator, elevatorSpace(elevator)]]) {
    const lines = measurementLines(space);
    for (const [key, value] of Object.entries(dimensions)) {
      const [a, b] = lines[key];
      assert.ok(Math.abs(Math.hypot(...a.map((x, i) => x - b[i])) - value) < 1e-8, key);
    }
  }
});

test('double bed needs an earlier turn on the sample landing', () => {
  const sim = createSimulation(stairSpace(stairs), sizes.double);
  const early = sim.test('early');
  assert.equal(early.hit, null);
  assert.ok(sim.margin(early) < 5);
  assert.equal(sim.test('late').hit.id, 'outer-upper');
});

test('bending along the mattress length changes clearance only during the stair turn', () => {
  const sim = createSimulation(stairSpace(stairs), sizes.queen);
  const straight = sim.test('early');
  const inward = sim.test('early', null, undefined, -15);
  const outward = sim.test('early', null, undefined, 15);
  assert.equal(straight.hit.id, 'outer-lower');
  assert.equal(inward.hit, null);
  assert.equal(outward.hit.id, 'outer-lower');
  assert.ok(outward.hit.at < straight.hit.at);
  assert.ok(Math.abs(inward.pose(inward.bendAt).bend + 15) < 1e-8);
  for (const progress of [0, .24, .8, 1]) {
    const bentPose = inward.pose(progress);
    const straightPose = straight.pose(progress);
    assert.equal(Math.abs(bentPose.bend), 0);
    const front = leadingPoint(bentPose, inward.displaySize).applyQuaternion(bentPose.rotation).add(bentPose.position);
    const original = leadingPoint(straightPose, sizes.queen).applyQuaternion(straightPose.rotation).add(straightPose.position);
    assert.ok(front.distanceTo(original) < 1e-8);
  }
});

test('the elevator plan ends completely inside with a small margin', () => {
  const sim = createSimulation(elevatorSpace(elevator), sizes.double);
  const result = sim.planElevator();
  assert.equal(result.hit, null);
  assert.equal(result.elevatorPhase(0), 'outside');
  assert.equal(result.elevatorPhase(1), 'inside');
  assert.equal(sim.margin(result), 4);
});

test('a doorway narrower than the mattress thickness blocks both routes', () => {
  const sim = createSimulation(elevatorSpace({ ...elevator, doorWidth: .2 }), sizes.double);
  assert.equal(sim.planElevator(), null);
  for (const route of ['late', 'early']) assert.match(sim.test(route).hit.id, /^door-/);
});

test('the flex example requires a bend and never counts as a rigid route', () => {
  const sim = createSimulation(elevatorSpace({ ...elevator, cabinDepth: 1.61 }), sizes.queen);
  const result = sim.planElevator({ cornerOnly: true });
  assert.ok(result.lowEntry && result.bend > 0 && !result.preview);
  assert.equal(result.elevatorPhase(1), 'inside');
});

function verifyCurve(space, result) {
  assert.equal(result.elevatorPhase(0), 'outside');
  if (!result.preview) {
    assert.equal(result.hit, null);
    assert.equal(result.elevatorPhase(1), 'inside');
  }
  const arrival = result.actions.find(action => action.to.pivot);
  assert.equal(Math.abs(arrival.to.bend), 0);
  assert.equal(result.elevatorPhase(arrival.at), 'door');
  const check = createLowElevatorCheck(space, result.upright);
  for (let i = 0; i <= 1000; i++) {
    const progress = i / 1000 * (result.hit?.safe ?? 1);
    const pose = result.pose(progress);
    const { position, heading, bend } = pose;
    if (progress < arrival.at) assert.equal(Math.abs(bend), 0, 'bending before reaching the corner');
    else {
      const point = leadingPoint(pose, result.upright).applyQuaternion(pose.rotation).add(position);
      assert.ok(Math.hypot(point.x - result.pivot.x, point.z - result.pivot.z) < 1e-9, 'pivot moved while bending');
    }
    assert.ok(check.clear({ x: position.x, z: position.z, heading, bend }), 'collision at sample ' + i);
  }
}

test('automatic and selected bend angles require a straight approach to the corner', () => {
  const space = elevatorSpace({ ...elevator, cabinDepth: 1.61 });
  const sim = createSimulation(space, sizes.queen);
  const plan = sim.planElevator();
  assert.equal(plan.axis, '寬');
  assert.equal(plan.bend, 50);
  verifyCurve(space, plan);
  for (const options of [{ angle: 53 }, { angle: 50, cornerOnly: true, left: true, direction: 1 }]) {
    const adjusted = sim.planElevator(options);
    assert.equal(adjusted.bend, options.angle);
    assert.equal(adjusted.preview, false);
    verifyCurve(space, adjusted);
  }
  const trial = sim.planElevator({ angle: 35 });
  assert.equal(trial.bend, 35);
  assert.equal(trial.preview, true);
  assert.notEqual(trial.elevatorPhase(1), 'inside');
  verifyCurve(space, trial);
  assert.equal(sim.planElevator({angle: 0}), null);
});

test('king turns onto its short edge to clear a 210 cm door', () => {
  const space = elevatorSpace({ ...elevator, cabinWidth: 1.85, cabinDepth: 1.85 });
  const sim = createSimulation(space, sizes.king);
  const plan = sim.planElevator();
  assert.equal(plan.axis, '長');
  assert.equal(plan.upright.length, sizes.king.width);
  assert.ok(plan.bend > 0);
  verifyCurve(space, plan);
});

test('king can try up to 90 degrees after reaching the corner', () => {
  const sample = elevatorSpace({ ...elevator, cabinDepth: 1.61 });
  const sim = createSimulation(sample, sizes.king);
  const trial = sim.planElevator({ cornerOnly: true });
  assert.equal(trial.bend, 90);
  assert.equal(trial.preview, true);
  assert.equal(trial.elevatorPhase(1), 'door');
  verifyCurve(sample, trial);
  const blocked = sim.planElevator({ cornerOnly: true, angle: 90, direction: 1 });
  assert.ok(blocked.hit && blocked.bend > 60 && blocked.bend < 90);
  verifyCurve(sample, blocked);
  assert.throws(() => sim.planElevator({ angle: 91 }), RangeError);

  const wider = elevatorSpace({ ...elevator, cabinWidth: 1.8, cabinDepth: 1.8 });
  const plan = createSimulation(wider, sizes.king).planElevator();
  assert.ok(!plan.preview && plan.bend > 60 && plan.bend <= 90);
  verifyCurve(wider, plan);
});

test('a blocked bend never implies a completed path', () => {
  const narrow = createSimulation(elevatorSpace({ ...elevator, doorWidth: .20 }), sizes.queen);
  assert.equal(narrow.planElevator({ angle: 45 }), null);
  assert.throws(() => narrow.planElevator({ angle: 61 }), RangeError);
  const low = createSimulation(elevatorSpace({ ...elevator, doorHeight: 1.8 }), sizes.king);
  assert.equal(low.planElevator({ angle: 30 }), null);
});

test('large mattresses stay straight if the cabin is spacious', () => {
  const sim = createSimulation(elevatorSpace({ ...elevator, cabinDepth: 2.5 }), sizes.king);
  const plan = sim.planElevator();
  assert.ok(plan && !plan.bend && !plan.hit);
  assert.equal(plan.elevatorPhase(1), 'inside');
});
