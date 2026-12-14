import { createIcons, Layers, ClipboardList, ZoomOut, ZoomIn, Scan, Play, Pause, RotateCcw, CircleCheck, TriangleAlert, CircleX, Info, Focus, Route, SlidersHorizontal, ChevronDown, Rewind, ArrowUpRight, X, Copy } from 'lucide';
import {
  AmbientLight, BoxGeometry, BufferGeometry, Color, DirectionalLight, EdgesGeometry,
  PCFSoftShadowMap, Group, HemisphereLight, Line, LineBasicMaterial, LineDashedMaterial, LineLoop,
  LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, OrthographicCamera, Scene,
  SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { decorateLift, makeBed, studioFloor } from './studio.mjs';
import { createSimulation, elevatorActions, leadingPoint, sizes, startingOffsets } from './motion.mjs';
import { measurementLines, elevatorSpace, stairSpace } from './spaces.mjs';
import { bendPoint, floorGap } from './elevator-flex.mjs';

createIcons({ icons: { Layers, ClipboardList, ZoomOut, ZoomIn, Scan, Play, Pause, RotateCcw, CircleCheck, TriangleAlert, CircleX, Info, Focus, Route, SlidersHorizontal, ChevronDown, Rewind, ArrowUpRight, X, Copy }, attrs: { width: 18, height: 18 } });

const byId = id => document.getElementById(id);
const stage = byId('stage');
const timeline = byId('timeline');
const play = byId('play');
const rewind = byId('rewind');
const heading = byId('heading');
const tilt = byId('tilt');
const status = byId('status');
const contactLabel = byId('contact-label');
const sizeButtons = Object.entries({ ...sizes, custom: { label: '自己填' } }).map(([id, size]) => {
  const button = document.createElement('button');
  button.className = 'option';
  button.type = 'button';
  button.dataset.size = id;
  button.textContent = size.label;
  if (id !== 'custom') button.title = [size.length, size.width].map(v => Math.round(v * 100)).join(' × ') + ' 公分';
  byId('size-options').append(button);
  return button;
});
const routeButtons = [...document.querySelectorAll('[data-route]')];
const cameraButtons = [...document.querySelectorAll('[data-camera]')];
const spaceButtons = [...document.querySelectorAll('[data-space]')];
const bendDegrees = value => `${Math.round(Math.abs(value) * 10) / 10}°`;
const bendDirection = (bend, pivot) => bend * Math.sign(pivot.x) < 0 ? '朝電梯內凸' : '朝門外凸';

const anglePanel = byId('angle-panel');

function createScene() {
  const scene = new Scene();
  scene.background = new Color('#f5f5f7');
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.toneMapping = NeutralToneMapping;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  stage.prepend(renderer.domElement);

  const camera = new OrthographicCamera(-4, 4, 3, -3, .1, 45);
  scene.add(new AmbientLight('#ffffff', .5));
  scene.add(new HemisphereLight('#ffffff', '#c2c7d2', 1.55));
  const key = new DirectionalLight('#fffaf2', 2.2);
  key.position.set(4, 8, 4);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: .1, far: 25 });
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = .009;
  key.shadow.bias = -.0003;
  scene.add(key);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const ground = studioFloor(scene);
  const colors = { tread: '#d6d6d8', frame: '#b4b8c1', wall: '#d4dce6' };
  const structure = new Group();
  scene.add(structure);
  const objects = new Map();

  const bed = new Group();
  const shapeBed = makeBed(bed);
  const handle = byId('bend-handle');
  const handlePoint = new Vector3();
  const front = new Mesh(new SphereGeometry(.025, 16, 10), new MeshBasicMaterial({ color: '#004aad' }));
  bed.add(front);
  scene.add(bed);

  const trail = new Line(new BufferGeometry(), new LineDashedMaterial({
    color: '#487ea9', dashSize: .065, gapSize: .046, transparent: true, opacity: .65, depthTest: false,
  }));
  trail.renderOrder = 4;
  scene.add(trail);
  const pivotMark = new Mesh(new SphereGeometry(.047, 16, 10), new MeshBasicMaterial({ color: '#ba5a23', depthTest: false }));
  pivotMark.renderOrder = 5;
  pivotMark.visible = false;
  scene.add(pivotMark);

  const mark = new Group();
  mark.add(new Mesh(new SphereGeometry(.056, 16, 10), new MeshBasicMaterial({ color: '#ae3a28', depthTest: false })));
  mark.renderOrder = 6;
  const halo = new LineLoop(new BufferGeometry().setFromPoints(
    Array.from({ length: 36 }, (_, i) => new Vector3(.12 * Math.cos(i * Math.PI / 18), .12 * Math.sin(i * Math.PI / 18), 0)),
  ), new LineBasicMaterial({ color: '#ad3725', depthTest: false }));
  halo.renderOrder = 7;
  mark.add(halo);
  mark.children[0].renderOrder = 6;
  mark.visible = false;
  scene.add(mark);

  const target = new Vector3();
  const ruler = new Group();
  const endpoints = [0, 1].map(() => new Vector3());
  const ink = new LineBasicMaterial({ color: '#004aad', depthTest: false });
  const line = new Line(new BufferGeometry().setFromPoints(endpoints), ink);
  line.frustumCulled = false;
  const caps = endpoints.map(() => new Mesh(new SphereGeometry(.033, 12, 8), new MeshBasicMaterial({ color: '#004aad', depthTest: false })));
  ruler.add(line, ...caps);
  ruler.renderOrder = 10;
  ruler.visible = false;
  scene.add(ruler);
  const measureLabel = document.createElement('span');
  measureLabel.className = 'measurement';
  measureLabel.hidden = true;
  stage.append(measureLabel);
  let measuredSpace;
  function measure(field) {
    const segment = measuredSpace && measurementLines(measuredSpace)[field];
    ruler.visible = !!segment;
    measureLabel.hidden = !segment;
    if (segment) {
      segment.forEach((coords, i) => {
        endpoints[i].fromArray(coords);
        caps[i].position.copy(endpoints[i]);
      });
      line.geometry.setFromPoints(endpoints);
      const input = byId(field);
      measureLabel.textContent = input.labels[0].textContent.trim() + ' ' + input.value + ' cm';
    }
    render();
  }
  const views = {
    angle: { offset: [6.3, 5.2, 7.3], scale: 1 },
    top: { offset: [0, 9, .001], scale: .96 },
    side: { offset: [9, 1.1, 2.8], scale: .96 },
  };
  let viewName = 'angle';
  let span = 5.75;
  let markedObject;
  let mattressSize;
  let mattressTurned;


  function render() {
    renderer.render(scene, camera);
    if (handle.dataset.active === 'true' && bed.visible && !ruler.visible && !mark.visible) {
      const p = handlePoint.clone().applyMatrix4(bed.matrixWorld).project(camera);
      const x = (p.x + 1) * stage.clientWidth / 2, y = (1 - p.y) * stage.clientHeight / 2;
      handle.hidden = x < 12 || y < 60 || x > stage.clientWidth - 12 || y > stage.clientHeight - 12;
      handle.style.left = x + 'px';
      handle.style.top = y + 'px';
    } else handle.hidden = true;
    if (ruler.visible) {
      const p = endpoints[0].clone().lerp(endpoints[1], .5).project(camera);
      const x = (p.x + 1) * stage.clientWidth / 2 - measureLabel.offsetWidth / 2;
      const y = (1 - p.y) * stage.clientHeight / 2 - 37;
      measureLabel.style.left = Math.max(5, Math.min(x, stage.clientWidth - measureLabel.offsetWidth - 5)) + 'px';
      measureLabel.style.top = Math.max(60, Math.min(y, stage.clientHeight - 88)) + 'px';
    }
    if (!mark.visible) return;
    const point = mark.position.clone().project(camera);
    const x = (point.x + 1) * stage.clientWidth / 2;
    const y = (1 - point.y) * stage.clientHeight / 2;
    const labelX = Math.max(6, Math.min(stage.clientWidth - contactLabel.offsetWidth - 6, x + 12));
    const labelY = Math.max(6, Math.min(stage.clientHeight - contactLabel.offsetHeight - 6, y - 28));
    contactLabel.style.transform = `translate(${labelX}px, ${labelY}px)`;
  }

  function resize() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    const compact = width < 560;
    const lift = measuredSpace?.kind === 'elevator';
    const top = lift && viewName === 'top';
    const viewSpan = top ? Math.max(span, (measuredSpace.approachDepth + measuredSpace.cabinDepth + .27) * 1.22) :
      span * views[viewName].scale * (compact && !lift ? 1.18 : 1);
    const halfHeight = Math.max(viewSpan / 2, viewSpan * .55 / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    const shift = halfHeight * 43 / height;
    camera.top = halfHeight + shift;
    camera.bottom = -halfHeight + shift;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  }

  function setView(name) {
    viewName = name;
    camera.zoom = 1;
    for (const button of cameraButtons) button.setAttribute('aria-pressed', String(button.dataset.camera === name));
    if (measuredSpace) {
      target.fromArray(measuredSpace.target);
      if (measuredSpace.kind === 'elevator' && name === 'top') target.z = (measuredSpace.approachDepth - measuredSpace.cabinDepth) / 2;
    }
    camera.position.fromArray(views[name].offset).add(target);
    camera.lookAt(target);
    halo.quaternion.copy(camera.quaternion);
    resize();
  }

  function setSpace(space) {
    measuredSpace = space;
    ruler.visible = false;
    measureLabel.hidden = true;
    structure.traverse(object => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
    ground(space);
    structure.clear();
    objects.clear();
    markedObject = null;
    mark.visible = false;
    pivotMark.visible = false;
    contactLabel.hidden = true;
    structure.visible = bed.visible = trail.visible = Boolean(space);
    if (!space) {
      render();
      return;
    }
    for (const solid of space.solids) {
      const wall = solid.material === 'wall';
      const frame = solid.material === 'frame';
      const dimensions = [...solid.dimensions];
      const position = [...solid.position];
      if (space.kind === 'stairs' && wall) {
        // Draw cutaway walls for visibility. The collision uses the full clear-width boundary.
        dimensions[1] = solid.id.startsWith('inner') ? 2.35 : 3.4;
        position[1] = dimensions[1] / 2 - 1.33;
      }
      const outside = solid.id.startsWith('approach-') && wall;
      const back = solid.id === 'cabin-back' || solid.id === 'cabin-left';
      const color = back ? '#d0d3d9' : solid.id === 'approach-floor' ? '#e5e1da' : colors[solid.material];
      const geometry = new BoxGeometry(...dimensions);
      const mesh = new Mesh(geometry, new MeshStandardMaterial({
        color, roughness: .73, transparent: wall || frame,
        opacity: outside ? .018 : back ? .62 : wall ? .12 : frame ? .82 : 1,
        depthWrite: !wall && !frame,
      }));
      mesh.position.fromArray(position);
      mesh.receiveShadow = !wall && !frame;
      mesh.add(new LineSegments(new EdgesGeometry(geometry), new LineBasicMaterial({
        color: '#798292', transparent: true, opacity: outside ? .075 : wall ? .24 : .29, depthWrite: false,
      })));
      structure.add(mesh);
      objects.set(solid.id, { mesh, color: mesh.material.color.clone() });
    }
    if (space.kind === 'elevator') decorateLift(structure, space);
    target.fromArray(space.target);
    span = space.kind === 'elevator' ? Math.max(space.span, 5.35, 1.2 * Math.max(space.approachWidth, space.cabinWidth),
      space.cabinHeight + 2.65) : Math.max(space.span, 5.8);
    views.angle.offset = space.kind === 'stairs' ? [6.3, 5.2, 7.3] : [7.5, 4.1, 5.5];
    setView(viewName);
  }

  function setSize(size, turned = false) {
    mattressSize = size;
    mattressTurned = turned;
  }

  function setTrail(poseAt, size, end) {
    const points = Array.from({ length: 75 }, (_, i) => {
      const pose = poseAt(end * i / 74);
      return leadingPoint(pose, size).applyQuaternion(pose.rotation).add(pose.position);
    });
    trail.geometry.dispose();
    trail.geometry = new BufferGeometry().setFromPoints(points);
    trail.computeLineDistances();
  }

  function setPivot(pivot) {
    pivotMark.visible = Boolean(pivot);
    if (pivot) pivotMark.position.set(pivot.x, floorGap, pivot.z);
  }

  function showPose(pose, hit) {
    bed.position.copy(pose.position);
    bed.quaternion.copy(pose.rotation);
    const bend = pose.bend ?? 0;
    shapeBed(mattressSize, bend, mattressTurned);
    const { width, thickness, length } = mattressSize;
    const [x, y] = bendPoint(pose.lowEntry ? width * .3 : 0, -thickness / 2, bend * Math.PI / (180 * width));
    handlePoint.set(x, y, pose.lowEntry ? 0 : length * .26);
    front.position.copy(leadingPoint(pose, mattressSize));
    if (markedObject) {
      markedObject.mesh.material.color.copy(markedObject.color);
      markedObject.mesh.material.emissive.setHex(0);
    }
    markedObject = hit && objects.get(hit.id);
    if (markedObject) {
      markedObject.mesh.material.color.set('#b94831');
      markedObject.mesh.material.emissive.set('#6f240c');
    }
    if (hit) {
      mark.position.copy(hit.point);
      contactLabel.textContent = hit.label;
    }
    mark.visible = Boolean(hit);
    contactLabel.hidden = !mark.visible;
    render();
  }

  const surface = renderer.domElement;
  surface.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    byId('stage-error').hidden = false;
  });
  surface.addEventListener('webglcontextrestored', () => {
    byId('stage-error').hidden = true;
    requestAnimationFrame(resize);
  });
  let drag;
  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    surface.setPointerCapture(event.pointerId);
    const offset = camera.position.clone().sub(target);
    drag = { x: event.clientX, y: event.clientY, yaw: Math.atan2(offset.x, offset.z),
      elevation: Math.atan2(offset.y, Math.hypot(offset.x, offset.z)) };
  });
  surface.addEventListener('pointermove', event => {
    if (!drag || !event.isPrimary) return;
    const yaw = drag.yaw - (event.clientX - drag.x) * .011;
    const elevation = Math.min(1.56, Math.max(.03, drag.elevation + (event.clientY - drag.y) * .009));
    const radius = 10 * Math.cos(elevation);
    camera.position.set(radius * Math.sin(yaw), 10 * Math.sin(elevation), radius * Math.cos(yaw)).add(target);
    camera.lookAt(target);
    halo.quaternion.copy(camera.quaternion);
    for (const button of cameraButtons) button.setAttribute('aria-pressed', 'false');
    render();
  });
  surface.addEventListener('lostpointercapture', () => { drag = null; });
  for (const [id, factor] of [['zoom-in', 1.2], ['zoom-out', 1 / 1.2]]) {
    byId(id).addEventListener('click', () => {
      camera.zoom = Math.min(3, Math.max(.65, camera.zoom * factor));
      resize();
    });
  }
  byId('fit').addEventListener('click', () => setView('angle'));
  setView('angle');
  new ResizeObserver(resize).observe(stage);
  return { measure, setView, setSpace, setSize, setTrail, setPivot, showPose };
}

function setup(canvas) {
  const bedFields = ['length', 'width', 'thickness'];
  const spaceFields = {
    stairs: ['lowerWidth', 'upperWidth', 'platformWidth', 'platformDepth'],
    elevator: ['doorWidth', 'doorHeight', 'cabinWidth', 'cabinDepth', 'cabinHeight', 'approachWidth', 'approachDepth'],
  };
  const routeLabels = {
    stairs: { late: '到平台再轉', early: '提早轉、抬床頭' },
    elevator: { late: '側著直走', early: '抬高再進門' },
  };
  const moveInputs = [[heading, 'yaw'], [tilt, 'pitch'], [byId('slide-x'), 'x'], [byId('slide-z'), 'z']];
  const addMoveButtons = ['add-door', 'add-inside', 'add-here'].map(byId);
  const stepList = byId('step-list');
  const moveTicks = byId('move-ticks');
  const phaseLabels = { outside: '門外', door: '過門框', inside: '電梯內' };
  const manualToggle = byId('manual-toggle');
  const pivotMode = byId('pivot-mode');
  const pivotSide = byId('pivot-side');
  const direction = byId('bend-direction');
  const productBend = byId('product-bend');
  let kind = 'elevator';
  let manual = false;
  let cornerOnly = false;
  let size;
  let simulation;
  let route = 'late';
  let progress = 0;
  let adjustment = null;
  let steps = [];
  let selectedStep = null;
  let originalResults = {};
  let planned;
  let showingExampleBend = false;
  let customBend = null;
  let stairBend = 0;
  let bendTimer;
  const angle = byId('bend-angle');
  const stairBendDirection = byId('stair-bend-direction');
  const handle = byId('bend-handle');
  const flexPanel = byId('bend-control');
  const manualBend = () => automatic() && customBend !== null;
  const noPath = () => automatic() && !planned && !hit;
  function setAngle(value) {
    angle.value = String(value);
    angle.style.setProperty('--played', (value / simulation.maxBend * 100) + '%');
    byId('bend-value').value = bendDegrees(value);
  }
  function clearBend() {
    clearTimeout(bendTimer);
    customBend = null;
    flexPanel.hidden = true;
    handle.dataset.active = 'false';
    handle.hidden = true;
  }
  let dimensionTimer;
  let result;
  let hit;
  let running = false;
  let frame;
  let startedAt;
  let lastStatus = '';
  let duration = 5900;
  const returnDistance = .055;
  const automatic = () => kind === 'elevator' && !manual;

  const touched = new Set();
  const activeFields = () => [...bedFields, ...spaceFields[kind]];
  const remaining = () => activeFields().filter(id => !touched.has(id) && !byId(id).disabled);
  const fieldName = id => byId(id).labels[0].textContent.trim();
  function updateMode() {
    const elevator = kind === 'elevator';
    manualToggle.hidden = !elevator;
    manualToggle.textContent = manual ? '回到自動試搬' : '自己調整搬法';
    byId('route-panel').hidden = anglePanel.hidden = automatic();
    byId('manual-moves').hidden = !manual;
    byId('experiment-actions').hidden = !automatic();
    byId('corner-options').hidden = !automatic() || !cornerOnly;
    pivotMode.setAttribute('aria-pressed', String(cornerOnly));
    byId('mode').textContent = !elevator ? '調整角度' : manual ? '手動中' : cornerOnly ? '只試對角' : '自動';
    byId('space-heading').textContent = elevator ? '電梯尺寸' : 'L 型樓梯尺寸';
    byId('space-hint').textContent = elevator ? '量最窄的地方，記得扣掉扶手。' : '只算 90° 轉角。每階高 16、深 30 公分，沒算上方的梁。';
    byId('guide-stairs').hidden = elevator;
    byId('guide-elevator').hidden = !elevator;
    byId('help-title').textContent = elevator ? '電梯怎麼量？' : 'L 型樓梯怎麼量？';
    byId('stair-bend-options').hidden = elevator;
    byId('bend-motion-hint').textContent = elevator ? '床墊先平直推到電梯後方對角，再固定床角試彎。'
      : '床墊在轉彎時沿長邊彎曲，轉過後恢復平直。';
  }

  function show() {
    const atHit = hit && progress >= hit.at;
    const pose = result.pose(progress);
    handle.dataset.active = String(!flexPanel.hidden && !running && !atHit && Boolean(pose.pivot));
    canvas.showPose(pose, atHit ? hit : null);
    const percent = progress * 100;
    timeline.value = String(Math.round(progress * 1000));
    timeline.style.setProperty('--played', percent + '%');
    timeline.setAttribute('aria-valuetext', `${Math.round(percent)}%`);
    byId('time').value = `${Math.round(percent)}%`;
    const phase = kind === 'elevator' ? `${phaseLabels[result.elevatorPhase(progress)]}　` : '';
    const turn = `轉向 ${Math.round(pose.heading * 10) / 10}°`;
    const curve = pose.bend && pose.pivot ? `${bendDirection(pose.bend, pose.pivot)} ` : '';
    byId('pose-reading').textContent = pose.lowEntry
      ? `${phase}${pose.pivot ? '支點固定　' : ''}${turn}　彎折 ${curve}${bendDegrees(pose.bend)} ／ 峰值 ${bendDegrees(result.bend)}`
      : `${phase}${turn}　前端傾角 ${Math.round(pose.tilt)}°${kind === 'stairs' ? '　彎曲 ' + bendDegrees(pose.bend) : ''}`;
    const currentStatus = atHit ? hit.incomplete ? hit.label : `${hit.approximate ? '接近' : '碰到'}${hit.label}，已停下`
      : automatic() && !planned && !hit ? '尚無自動走法'
      : showingExampleBend ? '彎曲預覽'
      : running ? '正在播放'
      : progress >= 1 ? kind === 'stairs' ? '此走法通過轉角'
        : result.preview ? '試彎結束，尚無完整走法' : '床墊已完全進入電梯'
      : progress > 0 ? '已暫停' : '準備播放';
    if (currentStatus !== lastStatus) {
      lastStatus = currentStatus;
      status.textContent = currentStatus;
      status.dataset.tone = atHit ? 'hit' : progress >= 1 && !result.preview ? 'clear' : '';
    }
    if (kind === 'elevator') {
      const complete = result.actions.filter(action => action.at <= progress).length;
      const text = automatic()
        ? planned ? `自動規劃 ${result.actions.length} 個動作 · 已完成 ${complete} 個` : '尚無自動動作序列'
        : `自訂調整 ${result.actions.length} 次 · 已完成 ${complete} 次`;
      if (byId('move-count').textContent !== text) byId('move-count').textContent = text;
      if (planned && automatic()) {
        const active = result.actions.findIndex(action => progress <= action.at);
        for (const [index, button] of [...stepList.children].entries()) {
          const current = index === active ? 'step' : 'false';
          if (button.getAttribute('aria-current') !== current) button.setAttribute('aria-current', current);
        }
      }
    }
    play.dataset.running = String(running);
    play.querySelector('span').textContent = showingExampleBend ? '從頭試搬'
      : running ? '先暫停' : atHit || progress >= 1 ? '再看一次' : progress > 0 ? '繼續試搬'
      : automatic() && planned?.preview ? '看試彎' : hit ? '看怎麼卡住' : '試搬看看';
    play.disabled = noPath() || hit?.at === 0;
    if (noPath()) play.querySelector('span').textContent = '無法試搬';
    rewind.hidden = !hit;
    rewind.disabled = !hit || running || hit.at === 0;
    for (const [input] of moveInputs) input.disabled = running || (kind === 'stairs' && Boolean(atHit && !adjustment));
    for (const button of addMoveButtons) button.disabled = running;
    byId('remove-move').disabled = !selectedStep || running;
    byId('clear-angles').disabled = (kind === 'elevator' ? !steps.length : !adjustment) || running;
  }

  function stop() {
    cancelAnimationFrame(frame);
    running = false;
    startedAt = undefined;
  }

  function advance(now) {
    startedAt ??= now - progress * duration;
    const limit = hit?.at ?? 1;
    progress = Math.min(limit, (now - startedAt) / duration);
    if (progress >= limit) stop();
    show();
    if (running) frame = requestAnimationFrame(advance);
  }

  function angles() {
    if (kind === 'elevator') {
      const step = selectedStep ?? steps.findLast(move => move.at <= progress) ?? startingOffsets;
      for (const [input, axis] of moveInputs) input.value = step[axis];
      byId('slide-x-value').value = signed(step.x, ' cm');
      byId('slide-z-value').value = signed(step.z, ' cm');
    }
    byId('heading-value').value = signed(heading.value);
    byId('tilt-value').value = signed(tilt.value);
    byId('angle-hint').textContent = kind === 'elevator'
      ? selectedStep
        ? selectedStep.at > (hit?.at ?? 1)
          ? `正在編輯 ${Math.round(selectedStep.at * 100)}% 的姿勢。播放會先停在前面的卡點。`
          : `正在編輯 ${Math.round(selectedStep.at * 100)}% 的姿勢。正值向右／向電梯內移，傾斜以示範角度為基準。`
        : '拖動時間軸選位置，再加動作或直接調角。姿勢會維持到下一步。'
      : adjustment
      ? `正在調整 ${Math.round(adjustment.at * 100)}% 附近的姿勢。播放時會重新檢查這段。`
      : '先停在要調整的位置。調角後按播放，重試這段。';
  }

  function signed(value, unit = '°') {
    return `${Number(value) > 0 ? '+' : ''}${value}${unit}`;
  }

  function renderMoves(actions) {
    stepList.replaceChildren();
    moveTicks.replaceChildren();
    if (kind !== 'elevator') return;
    const moves = automatic() ? actions : steps;
    for (const [index, step] of moves.entries()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'option';
      button.dataset.move = String(step.at);
      const blocked = automatic() && hit && step.at > hit.at;
      const end = blocked ? hit.at : step.at;
      const phase = phaseLabels[result.elevatorPhase(end)];
      if (automatic()) {
        const from = phaseLabels[result.elevatorPhase(step.start)];
        const span = from === phase ? phase : `${from} → ${phase}`;
        const label = blocked ? `試彎至 ${bendDegrees(result.pose(end).bend)} 時停下` : step.label;
        button.textContent = `${index + 1}. ${label} · ${span}`;
        button.addEventListener('click', () => {
          stop();
          showingExampleBend = false;
          progress = end;
          show();
        });
      } else {
        button.setAttribute('aria-pressed', String(selectedStep === step));
        button.textContent = `步驟 ${index + 1} · ${phase} · ${Math.round(step.at * 100)}%`;
        button.addEventListener('click', () => selectMove(step));
      }
      stepList.append(button);
    }
    for (const step of actions) {
      if (hit && step.at > hit.at) continue;
      const tick = document.createElement('span');
      tick.className = 'tick';
      tick.style.left = `calc(8px + (100% - 16px) * ${step.at})`;
      moveTicks.append(tick);
    }
  }

  function syncMoveSelection() {
    for (const button of stepList.children) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.move) === selectedStep?.at));
    }
  }

  function selectMove(step) {
    if (!simulation) return;
    stop();
    selectedStep = step;
    progress = Math.min(step.at, hit?.at ?? 1);
    syncMoveSelection();
    angles();
    show();
  }

  function addMove(at) {
    const time = Math.round(at * 1000) / 1000;
    const existing = steps.find(step => step.at === time);
    if (existing) return existing;
    const previous = steps.findLast(step => step.at < time) ?? startingOffsets;
    const step = { ...previous, at: time };
    steps.push(step);
    steps.sort((a, b) => a.at - b.at);
    return step;
  }

  function suggestedMove(inside) {
    const phaseAt = result.elevatorPhase;
    if (inside) {
      for (let i = 1; i <= 100; i++) if (phaseAt(i / 100) === 'inside') return Math.min(1, i / 100 + .025);
      return .98;
    }
    for (let i = 1; i <= 100; i++) if (phaseAt(i / 100) !== 'outside') return Math.max(0, (i - 4) / 100);
    return .4;
  }

  function refresh(previewStairBend = false) {
    if (!simulation) return;
    const results = { ...originalResults };
    const actions = kind === 'elevator' && manual ? elevatorActions(steps) : [];
    if (actions.length) {
      for (const id of Object.keys(results)) results[id] = simulation.test(id, actions, originalResults[id].pitch);
    } else if (kind === 'stairs' && stairBend) {
      const bend = stairBend * Number(stairBendDirection.value);
      for (const id of Object.keys(results)) {
        results[id] = simulation.test(id, id === route ? adjustment : null, undefined, bend);
      }
    } else if (kind === 'stairs' && adjustment) {
      results[route] = simulation.test(route, adjustment);
    }
    result = results[route];
    if (automatic()) {
      // Keep a blocked demonstration available when the search cannot find a route.
      planned = planned === undefined ? simulation.planElevator({
        cornerOnly, angle: customBend, direction: cornerOnly ? Number(direction.value) : 0, left: cornerOnly && pivotSide.value === 'left',
      }) : planned;
      const previews = Object.values(results).filter(candidate => candidate.hit);
      const preview = previews.sort((a, b) => b.hit.at - a.hit.at)[0];
      result = planned ?? preview ?? result;
    }
    const missingTrial = manualBend() && !planned;
    const displaySize = result.displaySize ?? result.upright ?? size;
    canvas.setSize(displaySize, Boolean(result.displaySize) || result.axis === '長');
    flexPanel.hidden = kind !== 'stairs' && !automatic();
    byId('auto-bend').hidden = !manualBend();
    setAngle(kind === 'stairs' ? stairBend : customBend ?? planned?.bend ?? 0);
    duration = result.duration ?? 5900 + actions.length * 500;
    hit = automatic() && (cornerOnly || missingTrial) && !planned ? null : result.hit;
    timeline.disabled = byId('reset').disabled = noPath();
    const tick = byId('hit-tick');
    tick.hidden = !hit;
    if (hit) tick.style.left = `calc(8px + (100% - 16px) * ${hit.at})`;
    for (const button of routeButtons) {
      const id = button.dataset.route;
      const hit = results[id].hit;
      const label = button.querySelector('small');
      label.textContent = hit ? '會卡住' : '能通過';
      button.setAttribute('aria-pressed', String(id === route));
      label.dataset.hit = String(Boolean(hit));
    }
    if (previewStairBend) {
      showingExampleBend = Boolean(result.bendAt);
      if (result.bendAt) progress = result.bendAt;
    }
    progress = Math.min(progress, hit?.at ?? 1);
    canvas.setTrail(result.pose, displaySize, automatic() && !planned && !hit ? 0 : hit?.at ?? 1);
    const pivot = automatic() ? planned?.pivot : null;
    canvas.setPivot(pivot);
    byId('stage-note').textContent = pivot ? '橘點是固定的床角' : '拖曳旋轉 · 虛線是搬運路線';
    byId('jump-hit').hidden = !hit;
    const alternative = byId('alternative');
    const next = route === 'late' ? 'early' : 'late';
    alternative.hidden = automatic() || !hit || !!results[next].hit;
    byId('report').disabled = false;
    byId('see-result').disabled = false;
    updateAssessment(results[route === 'late' ? 'early' : 'late']);
    renderMoves(automatic() ? planned?.actions ?? [] : actions);
    angles();
    show();
  }

  function clearAdjustment() {
    adjustment = null;
    heading.value = tilt.value = '0';
  }

  function restart() {
    stop();
    showingExampleBend = false;
    progress = 0;
    refresh();
  }

  function showBendPreview() {
    if (!automatic() || !planned?.bend) return;
    const bent = planned.actions.find(action => Math.abs(action.to.bend) === planned.bend);
    showingExampleBend = true;
    progress = planned.preview ? hit?.at ?? 1 : bent.at;
    show();
  }

  function reset() {
    clearAdjustment();
    restart();
  }

  function explain(title, detail, bend, tone = '') {
    const summary = byId('assessment-title');
    summary.textContent = title;
    summary.closest('.assessment').dataset.tone = tone;
    const context = byId('sample-label');
    context.textContent = remaining().length ? '含範例尺寸' : kind === 'stairs' && byId('follow-stairs').checked ? '平台為估算' : '';
    context.hidden = !context.textContent || !tone;
    byId('assessment-detail').textContent = detail;
    byId('bend-detail').textContent = bend;
  }

  function updateAssessment(other) {
    const elevator = kind === 'elevator';
    const routeName = routeLabels[kind][route];
    if (automatic() && !planned) {
      if (manualBend()) {
        explain('還沒找到這個角度的搬法', '床墊須保持平直抵達對角，固定後才能試彎。', '', 'warn');
        return;
      }
      if (cornerOnly) {
        const tooLow = Math.min(size.width, size.length) + floorGap + .005 > Math.min(byId('doorHeight').valueAsNumber, byId('cabinHeight').valueAsNumber) / 100;
        explain('這次沒找到對角搬法', tooLow ? '門或電梯不夠高，床墊沒辦法整張立起來。' : '試著換另一個角，或關掉「只試對角搬法」。', '', 'warn');
        return;
      }
      const problem = hit ? hit.incomplete ? hit.label : '床墊會碰到' + hit.label : '空間可能不夠';
      explain('目前沒找到能進電梯的搬法', '這次示範中，' + problem + '。', '請再量一次，或切換到「走樓梯」試試。', 'hit');
      return;
    }
    if (automatic() && planned.lowEntry) {
      if (planned.preview) {
        explain('彎到 ' + bendDegrees(planned.bend) + '，還沒找到完整搬法',
          hit ? '固定對角後，試彎時床墊接近' + hit.label + '。' : '已在對角固定支點試彎，床墊還沒完全進去。',
          '請先跟原廠確認允許的彎度。', 'warn');
        return;
      }
      const side = planned.pivot?.x < 0 ? '左' : '右';
      if (!planned.bend) {
        explain('斜著搬，模擬能進電梯', planned.pivot ? '一端先靠近' + side + '後角，再轉進去，不用彎床墊。' : '這個角度不用彎床墊。', '請師傅確認角落的空間。', 'warn');
        return;
      }
      const upper = productBend.valueAsNumber;
      const known = productBend.validity.valid && Number.isFinite(upper);
      const over = known && planned.bend > upper;
      const peak = planned.actions.find(action => Math.abs(action.to.bend) === planned.bend);
      const note = known ? '填寫的上限是 ' + upper + '°。' : '實際可彎角度，請先跟原廠確認。';
      const how = '床墊先平直抵達' + side + '後角，固定支點後' + bendDirection(peak.to.bend, planned.pivot);
      explain(over ? '超過床墊的彎曲上限' : '沿床' + planned.axis + '彎 ' + bendDegrees(planned.bend) + '，模擬能進電梯',
        how + '。' + (planned.endBend ? '進去後仍要彎著。' : ''),
        note + (over ? '請換個搬法。' : ''), over ? 'hit' : 'warn');
      return;
    }
    const stairCurve = kind === 'stairs' && stairBend
      ? '設定彎曲 ' + bendDegrees(stairBend) + '，兩端朝' + stairBendDirection.selectedOptions[0].textContent + '。' : '';
    if (hit) {
      const issue = hit.incomplete ? hit.label : '床墊會碰到' + hit.label;
      const reached = stairCurve ? '停下前最多彎到 ' +
        bendDegrees(result.pose(Math.min(hit.safe, result.bendAt)).bend) + '。' : '';
      explain(other.hit ? '兩種搬法都會卡住' : '這樣搬會卡住', routeName + '時，' + issue + '。',
        stairCurve + reached + (other.hit ? '再量一次最窄的地方，拍張照片請師傅評估。' : '另一種搬法可以通過。'), 'hit');
      return;
    }
    const allowance = result.allowance ??= simulation.margin(result);
    const tight = allowance < 5;
    const title = elevator ? '模擬能進電梯' : '模擬能轉過樓梯';
    const method = !automatic() ? routeName : result.actions.some(a => a.to.tilt === 90) ? '把床墊立起來' : '把床墊側過來';
    const movement = automatic() && result.actions.some(a => a.to.heading) ? '再斜著進門' : '';
    const extra = allowance === 0 ? '不到 1' : (allowance >= 10 ? '至少 ' : '約 ') + allowance;
    explain(tight ? title + '，空間很緊' : title, method + movement + '，不用彎床墊。' +
      (tight ? '請再確認包裝厚度和師傅抓握的空間。' : '實際搬運還要留位置讓師傅抓握。'),
      stairCurve + (elevator ? '可預留的空間（不含地板）' : '側邊可預留的空間') + extra + ' 公分。', tight ? 'warn' : 'clear');
  }

  function rejectDimensions(message) {
    clearBend();
    simulation = null;
    planned = undefined;
    byId('field-error').hidden = false;
    byId('field-error').textContent = message;
    for (const id of ['jump-hit', 'alternative']) byId(id).hidden = true;
    byId('report').disabled = byId('see-result').disabled = true;
    play.dataset.running = 'false';
    play.querySelector('span').textContent = '請填尺寸';
    stop();
    canvas.setSpace(null);
    byId('stage-note').textContent = '補齊尺寸後顯示試搬';
    timeline.value = 0;
    timeline.style.setProperty('--played', '0%');
    byId('time').value = '0%';
    byId('hit-tick').hidden = true;
    moveTicks.replaceChildren();
    stepList.replaceChildren();
    byId('move-count').textContent = '等待有效尺寸';
    byId('pose-reading').textContent = '';
    explain('尺寸待確認', message, '');
    status.textContent = '等待有效尺寸';
    status.dataset.tone = '';
    lastStatus = '';
    for (const button of routeButtons) button.querySelector('small').textContent = '';

    for (const control of [play, rewind, timeline, ...moveInputs.map(([input]) => input), ...addMoveButtons,
      byId('remove-move'), byId('clear-angles'), byId('reset')]) control.disabled = true;
  }

  function readDimensions(fields) {
    const inputs = fields.map(byId);
    const invalid = inputs.find(input => input.value === '' || !input.validity.valid);
    if (invalid) {
      if (invalid.closest('#hallway')) byId('hallway').open = true;
      const label = invalid.labels[0].textContent.trim();
      rejectDimensions(`請填寫${label}（${invalid.min}–${invalid.max} cm）。`);
      return null;
    }
    return Object.fromEntries(inputs.map(input => [input.id, input.valueAsNumber / 100]));
  }

  function recalculate() {
    clearBend();
    showingExampleBend = false;
    clearTimeout(dimensionTimer);
    dimensionTimer = undefined;
    byId('field-error').hidden = true;
    const follow = byId('follow-stairs').checked;
    byId('platformWidth').disabled = byId('platformDepth').disabled = follow;
    if (follow) {
      byId('platformWidth').value = byId('lowerWidth').value;
      byId('platformDepth').value = byId('upperWidth').value;
    }
    const count = remaining().length;
    const missingHall = ['approachWidth', 'approachDepth'].filter(id => !touched.has(id)).length;
    byId('hallway-info').textContent = (missingHall === 2 ? '預設 ' : missingHall ? '部分預設 ' : '') +
      byId('approachWidth').value + ' × ' + byId('approachDepth').value + ' 公分';

    byId('source-note').textContent = count === activeFields().length ? '目前使用範例尺寸' :
      count ? '還有 ' + count + ' 項是範例' : kind === 'stairs' && follow ? '平台尺寸為估算' : '已填入尺寸';
    size = readDimensions(bedFields);
    if (!size) return;
    const dimensions = readDimensions(spaceFields[kind]);
    if (!dimensions) return;
    if (kind === 'stairs' && dimensions.platformWidth < dimensions.lowerWidth && dimensions.platformDepth < dimensions.upperWidth) {
      rejectDimensions('平台比兩段樓梯都窄，這個模型無法判斷。請確認平台的寬和深。');
      return;
    }
    if (kind === 'elevator' && (dimensions.doorWidth > Math.min(dimensions.cabinWidth, dimensions.approachWidth) ||
      dimensions.doorHeight > dimensions.cabinHeight)) {
      if (dimensions.doorWidth > dimensions.approachWidth) byId('hallway').open = true;
      rejectDimensions('門不能比電梯裡面或門外走道寬，門高也不能超過電梯裡面的高度。');
      return;
    }
    const space = kind === 'stairs' ? stairSpace(dimensions) : elevatorSpace(dimensions);
    simulation = createSimulation(space, size);
    angle.max = String(simulation.maxBend);
    byId('bend-max').textContent = angle.max + '°';
    if (kind === 'stairs') stairBend = Math.min(stairBend, simulation.maxBend);
    planned = undefined;
    byId('stage-note').textContent = '虛線為床墊前端路線';
    timeline.disabled = byId('reset').disabled = false;
    originalResults = Object.fromEntries(Object.keys(routeLabels[kind]).map(name => [name, simulation.test(name)]));
    if (kind === 'stairs') {
      // Prefer a complete route. If both work, favour the one with more clearance.
      for (const candidate of Object.values(originalResults)) {
        if (!candidate.hit) candidate.allowance = simulation.margin(candidate);
      }
      const score = candidate => candidate.allowance ?? candidate.hit.at - 1;
      route = score(originalResults.early) > score(originalResults.late) ? 'early' : 'late';
    }
    canvas.setSpace(space);
    canvas.measure(document.activeElement?.id);
    if (kind === 'elevator') restart();
    else reset();
  }

  function updateSizeSelection(custom = false) {
    const match = !custom && Object.keys(sizes).find(key => ['length', 'width'].every(id =>
      byId(id).valueAsNumber === Math.round(sizes[key][id] * 100)));
    for (const button of sizeButtons) button.setAttribute('aria-pressed', String(button.dataset.size === (match || 'custom')));
  }

  function applySize(id) {
    for (const field of ['length', 'width']) {
      byId(field).value = Math.round(sizes[id][field] * 100);
      touched.add(field);
    }
    productBend.value = '';
    updateSizeSelection();
  }

  function queueCalculation() {
    clearBend();
    if (!automatic()) {
      recalculate();
      return;
    }
    stop();
    clearTimeout(dimensionTimer);
    byId('report').disabled = byId('see-result').disabled = true;
    byId('jump-hit').hidden = byId('alternative').hidden = true;
    explain('重新試搬中…', '', '');
    play.disabled = rewind.disabled = timeline.disabled = byId('reset').disabled = true;
    stepList.replaceChildren();
    moveTicks.replaceChildren();
    byId('move-count').textContent = '正在計算動作';
    status.textContent = '正在更新走法';
    status.dataset.tone = '';
    lastStatus = '';
    dimensionTimer = setTimeout(recalculate, 160);
  }

  let measuredLanding = [byId('platformWidth').value, byId('platformDepth').value];
  function updateLanding() {
    const fields = [byId('platformWidth'), byId('platformDepth')];
    if (byId('follow-stairs').checked) measuredLanding = fields.map(field => field.value);
    else fields.forEach((field, index) => { field.value = measuredLanding[index]; });
    recalculate();
  }

  for (const button of sizeButtons) button.addEventListener('click', () => {
    if (button.dataset.size === 'custom') {
      updateSizeSelection(true);
      byId('length').focus();
      byId('length').select();
      return;
    }
    applySize(button.dataset.size);
    queueCalculation();
  });
  for (const id of [...bedFields, ...spaceFields.stairs, ...spaceFields.elevator]) byId(id).addEventListener('input', () => {
    touched.add(id);
    if (bedFields.includes(id)) productBend.value = '';
    updateSizeSelection();
    queueCalculation();
  });
  function adjustBend(value) {
    if (!simulation || flexPanel.hidden) return;
    stop();
    showingExampleBend = false;
    const requested = Math.min(simulation.maxBend, Math.max(0, Math.round(value)));
    if (kind === 'stairs') {
      stairBend = requested;
      refresh(true);
      return;
    }
    clearTimeout(bendTimer);
    customBend = requested;
    setAngle(customBend);
    byId('auto-bend').hidden = false;
    timeline.disabled = play.disabled = rewind.disabled = byId('reset').disabled = true;
    byId('jump-hit').hidden = true;
    byId('report').disabled = byId('see-result').disabled = true;
    stepList.replaceChildren();
    explain('試算 ' + customBend + '°', '正在檢查床墊到對角後的試彎空間。', '');
    bendTimer = setTimeout(() => {
      planned = undefined;
      progress = 0;
      refresh();
      showBendPreview();
    }, 160);
  }
  angle.addEventListener('input', () => adjustBend(angle.valueAsNumber));
  stairBendDirection.addEventListener('change', () => adjustBend(stairBend));
  let hold;
  handle.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    hold = { x: event.clientX, value: angle.valueAsNumber };
    stop();
  });
  handle.addEventListener('pointermove', event => {
    if (hold && event.isPrimary) adjustBend(hold.value + (event.clientX - hold.x) * .4);
  });
  handle.addEventListener('lostpointercapture', () => { hold = null; });
  byId('auto-bend').addEventListener('click', () => {
    clearBend();
    planned = undefined;
    restart();
  });
  productBend.addEventListener('input', () => {
    if (automatic() && planned?.bend && dimensionTimer === undefined && !byId('report').disabled) updateAssessment();
  });
  pivotMode.addEventListener('click', () => {
    cornerOnly = !cornerOnly;
    productBend.value = '';
    updateMode();
    queueCalculation();
  });
  for (const field of [pivotSide, direction]) field.addEventListener('change', () => {
    productBend.value = '';
    queueCalculation();
  });
  byId('load-bend-example').addEventListener('click', () => {
    cornerOnly = true;
    pivotSide.value = 'right';
    direction.value = '0';
    updateMode();
    const example = { doorWidth: 90, doorHeight: 210, cabinWidth: 160, cabinDepth: 161,
      cabinHeight: 220, approachWidth: 220, approachDepth: 260 };
    for (const [id, value] of Object.entries(example)) {
      byId(id).value = value;
      touched.delete(id);
    }
    queueCalculation();
  });
  byId('follow-stairs').addEventListener('change', updateLanding);
  for (const button of spaceButtons) button.addEventListener('click', () => {
    if (simulation && button.dataset.space === kind) return;
    if (button.dataset.space !== kind) {
      manual = false;
      route = 'late';
      cornerOnly = false;
      selectedStep = null;
      clearAdjustment();
    }
    kind = button.dataset.space;

    byId('stair-panel').hidden = kind !== 'stairs';
    byId('elevator-panel').hidden = kind !== 'elevator';
    for (const id of ['move-editor', 'move-ticks', 'translation-controls', 'remove-move']) byId(id).hidden = kind !== 'elevator';
    byId('angle-heading').textContent = kind === 'elevator' ? '調整這一步的姿勢' : '微調床墊角度';
    byId('clear-angles').textContent = kind === 'elevator' ? '清除全部動作' : '恢復原角度';
    heading.min = kind === 'elevator' ? '-90' : '-35';
    heading.max = kind === 'elevator' ? '90' : '35';
    for (const option of spaceButtons) option.setAttribute('aria-pressed', String(option === button));
    for (const option of routeButtons) option.querySelector('strong').textContent = routeLabels[kind][option.dataset.route];
    updateMode();
    recalculate();
  });
  manualToggle.addEventListener('click', () => {
    clearBend();
    manual = !manual;
    if (!manual) planned = undefined;
    selectedStep = null;
    updateMode();
    if (!simulation || dimensionTimer !== undefined) recalculate();
    else restart();
  });
  for (const button of routeButtons) button.addEventListener('click', () => {
    route = button.dataset.route;
    for (const option of routeButtons) option.setAttribute('aria-pressed', String(option === button));
    if (kind === 'elevator') restart();
    else reset();
  });
  for (const button of cameraButtons) button.addEventListener('click', () => {
    for (const option of cameraButtons) option.setAttribute('aria-pressed', String(option === button));
    canvas.setView(button.dataset.camera);
  });

  play.addEventListener('click', () => {
    if (running) {
      stop();
    } else {
      if (showingExampleBend || progress >= (hit?.at ?? 1)) progress = 0;
      showingExampleBend = false;
      running = true;
      frame = requestAnimationFrame(advance);
    }
    show();
  });
  timeline.addEventListener('input', () => {
    stop();
    showingExampleBend = false;
    progress = Math.min(Number(timeline.value) / 1000, hit?.at ?? 1);
    if (kind === 'elevator' && manual) {
      selectedStep = steps.find(step => Math.abs(step.at - progress) < .0006) ?? null;
      syncMoveSelection();
      angles();
    }
    show();
  });
  rewind.addEventListener('click', () => {
    if (!hit) return;
    stop();
    if (kind === 'elevator') {
      progress = Math.max(0, hit.safe - returnDistance);
      selectedStep = null;
    } else if (adjustment && adjustment.at < hit.safe) {
      progress = adjustment.at;
    } else {
      progress = Math.max(0, Math.min(hit.safe, originalResults[route].hit?.safe ?? 1) - returnDistance);
      clearAdjustment();
      adjustment = { at: progress, yaw: 0, pitch: 0 };
    }
    refresh();
    if (!automatic()) tilt.focus({ preventScroll: true });
  });
  for (const [input, axis] of moveInputs) input.addEventListener('input', () => {
    stop();
    if (kind === 'elevator') {
      selectedStep ??= addMove(progress);
      selectedStep[axis] = Number(input.value);
      progress = selectedStep.at;
    } else {
      const at = adjustment?.at ?? Math.min(progress, .99);
      adjustment = { at, yaw: Number(heading.value), pitch: Number(tilt.value) };
      progress = at;
    }
    refresh();
  });
  for (const [index, button] of addMoveButtons.entries()) button.addEventListener('click', () => {
    const at = index === 2 ? progress : suggestedMove(index === 1);
    const step = addMove(at);
    selectMove(step);
    renderMoves(elevatorActions(steps));
    heading.focus({ preventScroll: true });
  });
  byId('remove-move').addEventListener('click', () => {
    steps = steps.filter(step => step !== selectedStep);
    selectedStep = null;
    refresh();
  });
  byId('clear-angles').addEventListener('click', () => {
    if (kind === 'elevator') {
      steps = [];
      selectedStep = null;
    } else clearAdjustment();
    refresh();
  });
  byId('reset').addEventListener('click', restart);
  for (const id of [...spaceFields.stairs, ...spaceFields.elevator]) {
    byId(id).addEventListener('focus', () => canvas.measure(id));
    byId(id).addEventListener('blur', () => canvas.measure(null));
  }
  byId('jump-hit').addEventListener('click', () => {
    if (!simulation || !hit) return;
    stop();
    progress = hit.at;
    show();
    stage.scrollIntoView({ block: 'nearest' });
  });
  byId('alternative').addEventListener('click', () => routeButtons.find(b => b.dataset.route !== route).click());
  byId('see-result').addEventListener('click', () => byId('workbench').scrollIntoView({ block: 'start' }));
  byId('guide').addEventListener('click', () => byId('help-dialog').showModal());
  byId('restore').addEventListener('click', () => {
    for (const id of activeFields()) {
      byId(id).value = byId(id).defaultValue;
      touched.delete(id);
    }
    if (kind === 'stairs') {
      byId('follow-stairs').checked = false;
      stairBend = 0;
      stairBendDirection.value = '-1';
    } else byId('hallway').open = false;
    manual = cornerOnly = false;
    steps = [];
    selectedStep = null;
    productBend.value = '';
    pivotSide.value = 'right';
    direction.value = '0';
    updateMode();
    updateSizeSelection();
    recalculate();
    showBendPreview();
    canvas.setView('angle');
  });

  function reportText() {
    const elevator = kind === 'elevator';
    const dimension = (...fields) => fields.map(id => byId(id).value).join(' × ');
    const lines = [
      'Mattress Fit｜' + (elevator ? '電梯' : 'L 型樓梯') + '搬運試算（公分）',
      '床墊長 × 寬 × 厚　' + dimension(...bedFields),
      ...(elevator ? [
        '電梯門寬 × 高　' + dimension('doorWidth', 'doorHeight'),
        '電梯內寬 × 深 × 高　' + dimension('cabinWidth', 'cabinDepth', 'cabinHeight'),
        '門外寬 × 到對牆距離　' + dimension('approachWidth', 'approachDepth'),
      ] : [
        '轉彎前、後梯寬　' + byId('lowerWidth').value + '、' + byId('upperWidth').value,
        '平台寬 × 深　' + dimension('platformWidth', 'platformDepth') + (byId('follow-stairs').checked ? '（依梯寬估算）' : ''),
      ]),
    ];
    if (elevator && ['approachWidth', 'approachDepth'].some(id => !touched.has(id))) lines.push('門外走廊尚未完整核對。');
    if (remaining().length) lines.push('仍用範例，請核對　' + remaining().map(fieldName).join('、'));
    lines.push('', byId('assessment-title').textContent, byId('assessment-detail').textContent + byId('bend-detail').textContent);
    if (automatic() && planned) {
      if (planned.bend) lines.push('沿床' + planned.axis + '彎曲，最大角度 ' + bendDegrees(planned.bend));
      lines.push(...planned.actions.filter(step => !hit || step.at <= hit.at).map((step, i) => (i + 1) + '. ' + step.label));
    } else if (!automatic()) {
      lines.push('搬法　' + routeLabels[kind][route]);
      for (const step of elevator ? result.actions : adjustment ? [adjustment] : []) {
        lines.push(Math.round(step.at * 100) + '%　轉向 ' + signed(step.yaw) + '，抬高 ' + signed(step.pitch) +
          (elevator ? '，向右 ' + signed(step.x, ' cm') + '，向內 ' + signed(step.z, ' cm') : ''));
      }
    }
    lines.push('', elevator ? '假設門在正中間，門外上方無障礙。' : '只算一次直角轉彎，階高 16、深 30，未計上方的梁。',
      '只供估算，請師傅確認現場動線和搬運空間。');
    return lines.join('\n');
  }
  byId('report').addEventListener('click', () => {
    stop();
    show();
    byId('report-text').value = reportText();
    byId('copy-note').textContent = '複製後就能貼到 LINE，請師傅幫忙確認。';
    byId('report-dialog').showModal();
  });
  byId('copy').addEventListener('click', async () => {
    const field = byId('report-text');
    try {
      await navigator.clipboard.writeText(field.value);
      byId('copy-note').textContent = '已複製，可以貼到 LINE 了。';
    } catch {
      field.focus();
      field.select();
      byId('copy-note').textContent = '已選取內容，請手動複製。';
    }
  });
  spaceButtons.find(button => button.dataset.space === kind).click();
  updateSizeSelection();
  showBendPreview();
}

let canvas;
try {
  canvas = createScene();
} catch (error) {
  stage.querySelector('canvas')?.remove();
  byId('stage-error').hidden = false;
  for (const selector of ['.toolbar', '.controls']) document.querySelector(selector).hidden = true;
  document.body.classList.add('no-webgl');
  const noop = () => {};
  canvas = { measure: noop, setView: noop, setSpace: noop, setSize: noop, setTrail: noop, setPivot: noop, showPose: noop };
  console.warn('3D unavailable', error);
}
setup(canvas);
