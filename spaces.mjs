const box = (id, label, position, dimensions, material = 'wall') => ({ id, label, position, dimensions, material });

export function stairSpace({ lowerWidth, upperWidth, platformWidth = lowerWidth, platformDepth = upperWidth }) {
  const width = platformWidth;
  const depth = platformDepth;
  const left = -width / 2;
  const right = width / 2;
  const back = -depth / 2;
  const front = depth / 2;
  const lowerEdge = left + lowerWidth;
  const upperEdge = back + upperWidth;
  const rise = .16;
  const tread = .30;
  const steps = 8;
  const reach = steps * tread;
  const wall = .10;
  const xWall = (id, label, x, from, to) => box(id, label, [x, 1, (from + to) / 2], [wall, 5, to - from]);
  const zWall = (id, label, z, from, to) => box(id, label, [(from + to) / 2, 1, z], [to - from, 5, wall]);

  const solids = [
    box('landing', '平台踏面', [0, -.12, 0], [width, .24, depth], 'tread'),
    ...Array.from({ length: steps }, (_, i) => box(
      'lower-' + i, '下段踏階', [left + lowerWidth / 2, -(i + 1) * rise - .12, front + (i + .5) * tread],
      [lowerWidth, .24, tread], 'tread',
    )),
    ...Array.from({ length: steps }, (_, i) => box(
      'upper-' + i, '上段踏階', [right + (i + .5) * tread, (i + 1) * rise - .12, back + upperWidth / 2],
      [tread, .24, upperWidth], 'tread',
    )),
    xWall('outer-lower', '轉角外側牆面', left - wall / 2, back, front + reach),
    zWall('outer-upper', '平台後牆', back - wall / 2, left, right + reach),
    xWall('inner-lower', '下段樓梯內側', lowerEdge + wall / 2, front, front + reach),
    zWall('inner-upper', '上段樓梯內側', upperEdge + wall / 2, right, right + reach),
  ];
  if (Math.abs(right - lowerEdge) > .001) {
    solids.push(zWall('platform-width', '平台側邊',
      front + (lowerEdge < right ? 1 : -1) * wall / 2, Math.min(lowerEdge, right), Math.max(lowerEdge, right)));
  }
  if (Math.abs(front - upperEdge) > .001) {
    solids.push(xWall('platform-depth', '平台邊緣',
      right + (upperEdge < front ? 1 : -1) * wall / 2, Math.min(upperEdge, front), Math.max(upperEdge, front)));
  }

  return {
    kind: 'stairs',
    solids: solids.filter(solid => solid.dimensions.every(value => value > .001)),
    width, depth, lowerWidth, upperWidth,
    target: [right * .55 + .50, .70, front * .55 + .52],
    span: Math.max(5.55, width + 3.2, depth + 3.2),
  };
}

export function elevatorSpace({ doorWidth, doorHeight, cabinWidth, cabinDepth, cabinHeight, approachWidth, approachDepth }) {
  const panel = .13;
  const halfDoor = doorWidth / 2;
  const halfCabin = cabinWidth / 2;
  const halfApproach = approachWidth / 2;
  const jambEnd = Math.max(halfCabin, halfApproach);
  const jamb = jambEnd - halfDoor;
  const roofEnd = Math.max(doorHeight, cabinHeight, 2.6) + .1;
  const solids = [
    box('cabin-floor', '電梯地板', [0, -.07, -cabinDepth / 2], [cabinWidth, .14, cabinDepth], 'tread'),
    box('approach-floor', '門外地板', [0, -.07, approachDepth / 2], [approachWidth, .14, approachDepth], 'tread'),
    box('cabin-left', '電梯側壁', [-halfCabin - panel / 2, cabinHeight / 2, -cabinDepth / 2], [panel, cabinHeight, cabinDepth]),
    box('cabin-right', '電梯側壁', [halfCabin + panel / 2, cabinHeight / 2, -cabinDepth / 2], [panel, cabinHeight, cabinDepth]),
    box('cabin-back', '電梯後壁', [0, cabinHeight / 2, -cabinDepth - panel / 2], [cabinWidth, cabinHeight, panel]),
    box('cabin-roof', '電梯頂板', [0, cabinHeight + panel / 2, -cabinDepth / 2], [cabinWidth, panel, cabinDepth]),
    box('door-left', '電梯門框', [-halfDoor - jamb / 2, roofEnd / 2, 0], [jamb, roofEnd, panel], 'frame'),
    box('door-right', '電梯門框', [halfDoor + jamb / 2, roofEnd / 2, 0], [jamb, roofEnd, panel], 'frame'),
    box('door-top', '電梯門框上緣', [0, (doorHeight + roofEnd) / 2, 0], [doorWidth, roofEnd - doorHeight, panel], 'frame'),
    box('approach-left', '門外側牆', [-halfApproach - panel / 2, 1.5, approachDepth / 2], [panel, 3, approachDepth]),
    box('approach-right', '門外側牆', [halfApproach + panel / 2, 1.5, approachDepth / 2], [panel, 3, approachDepth]),
    box('approach-back', '門前對牆', [0, 1.5, approachDepth + panel / 2], [approachWidth, 3, panel]),
  ];
  return {
    kind: 'elevator',
    solids: solids.filter(solid => solid.dimensions.every(value => value > .001)),
    doorWidth, doorHeight, cabinWidth, cabinDepth, cabinHeight, approachWidth, approachDepth,
    target: [0, 1, (approachDepth - cabinDepth) * .22],
    span: Math.max(4.1, (cabinDepth + approachDepth) * 1.22, approachWidth * 1.1),
  };
}

// Measurement endpoints use the same clear boundaries as the collision model.
export function measurementLines(space) {
  if (space.kind === 'stairs') {
    const { width, depth, lowerWidth, upperWidth } = space;
    const x = width / 2, z = depth / 2;
    return {
      lowerWidth: [[-x, -.14, z + .44], [lowerWidth - x, -.14, z + .44]],
      upperWidth: [[x + .44, .45, -z], [x + .44, .45, upperWidth - z]],
      platformWidth: [[-x, .06, 0], [x, .06, 0]],
      platformDepth: [[0, .06, -z], [0, .06, z]],
    };
  }
  const { doorWidth, doorHeight, cabinWidth, cabinDepth, cabinHeight, approachWidth, approachDepth } = space;
  const across = (width, z) => [[-width / 2, .12, z], [width / 2, .12, z]];
  return {
    doorWidth: across(doorWidth, 0),
    doorHeight: [[doorWidth / 2, 0, 0], [doorWidth / 2, doorHeight, 0]],
    cabinWidth: across(cabinWidth, -cabinDepth * .8),
    cabinDepth: [[0, .12, 0], [0, .12, -cabinDepth]],
    cabinHeight: [[0, 0, -cabinDepth], [0, cabinHeight, -cabinDepth]],
    approachWidth: across(approachWidth, approachDepth * .85),
    approachDepth: [[0, .12, 0], [0, .12, approachDepth]],
  };
}
