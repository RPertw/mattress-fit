import {
  Box3, BoxGeometry, CanvasTexture, Color, DoubleSide, DynamicDrawUsage, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from 'three';
import { bendPoint } from './elevator-flex.mjs';

function paint(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function makeBed(parent) {
  // Subdivided panels let all seams follow the same bending arc.
  const showroom = new Group();
  for (const [y, h, color] of [[0, .15, 0x5579a3], [.09, .03, 0xfffaf0], [-.09, .03, 0xfffaf0], [.06, .008, 0xf4bd56]]) {
    const panel = new Mesh(new BoxGeometry(1.5, h, 2, 32, 1, 32), new MeshStandardMaterial({color}));
    panel.position.y = y;
    showroom.add(panel);
  }
  showroom.updateMatrixWorld(true);
  const bounds = new Box3();
  const exterior = [];
  showroom.traverseVisible(part => {
    if (!part.isMesh) return;
    const geometry = part.geometry.clone().applyMatrix4(part.matrixWorld);
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox);
    exterior.push({ geometry, material: part.material, name: part.name });
  });
  const center = bounds.getCenter(new Vector3());
  const dimensions = bounds.getSize(new Vector3());
  const orientations = new Map();

  function prepare(turned) {
    const width = turned ? dimensions.z : dimensions.x;
    const length = turned ? dimensions.x : dimensions.z;
    const group = new Group();
    parent.add(group);
    const parts = exterior.map(part => {
      const geometry = part.geometry.clone().translate(-center.x, -center.y, -center.z);
      if (turned) geometry.rotateY(Math.PI / 2);
      geometry.scale(1 / width, 1 / dimensions.y, 1 / length);
      const mesh = new Mesh(geometry, part.material);
      mesh.name = part.name;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
      const position = geometry.attributes.position.setUsage(DynamicDrawUsage);
      const normal = geometry.attributes.normal.setUsage(DynamicDrawUsage);
      return { position, normal, rest: position.clone(), restNormal: normal.clone() };
    });
    const orientation = { group, parts };
    orientations.set(turned, orientation);
    return orientation;
  }

  const direction = new Vector3();
  let lastSize, lastBend, active;
  return (size, bend, turned = false) => {
    const orientation = orientations.get(turned) ?? prepare(turned);
    if (orientation !== active) {
      if (active) active.group.visible = false;
      active = orientation;
      active.group.visible = true;
    } else if (lastSize === size && lastBend === bend) return;
    const { width, length, thickness } = size;
    const curvature = bend * Math.PI / (180 * width);
    for (const { position, normal, rest, restNormal } of active.parts) {
      for (let i = 0; i < position.count; i++) {
        const x = rest.getX(i) * width;
        const y = rest.getY(i) * thickness;
        const [bentX, bentY] = bendPoint(x, y, curvature);
        position.setXYZ(i, bentX, bentY, rest.getZ(i) * length);
        // Transform the surface normal through the size scale and arc.
        const sin = Math.sin(x * curvature);
        const cos = Math.cos(x * curvature);
        const nx = restNormal.getX(i) / (width * (1 - y * curvature));
        const ny = restNormal.getY(i) / thickness;
        direction.set(nx * cos - ny * sin, nx * sin + ny * cos, restNormal.getZ(i) / length).normalize();
        normal.setXYZ(i, direction.x, direction.y, direction.z);
      }
      position.needsUpdate = normal.needsUpdate = true;
    }
    lastSize = size;
    lastBend = bend;
  };
}

export function studioFloor(scene) {
  const diffuse = paint(128, 128, ctx => {
    const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    shade.addColorStop(0, '#1f273e4d');
    shade.addColorStop(.58, '#1f273e22');
    shade.addColorStop(1, '#1f273e00');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 128, 128);
  });
  const shadow = new Mesh(new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: diffuse, transparent: true, depthWrite: false, side: DoubleSide }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);
  return space => {
    shadow.visible = !!space;
    if (!space) return;
    if (space.kind === 'stairs') {
      shadow.scale.set(space.width + 5, space.depth + 5, 1);
      shadow.position.set(.6, -1.54, .7);
    } else {
      shadow.scale.set(Math.max(space.cabinWidth, space.approachWidth) * 2.2,
        (space.cabinDepth + space.approachDepth) * 1.54, 1);
      shadow.position.set(0, -.145, (space.approachDepth - space.cabinDepth) / 2);
    }
  };
}

export function decorateLift(group, space) {
  const { doorWidth: w, doorHeight: h, cabinWidth, cabinDepth, cabinHeight, approachWidth } = space;
  function part(x, y, z, width, height, depth, color) {
    const item = new Mesh(new BoxGeometry(width, height, depth),
      new MeshStandardMaterial({ color: new Color(color), roughness: .46 }));
    item.position.set(x, y, z);
    group.add(item);
    return item;
  }
  for (const sign of [-1, 1]) {
    const edge = sign * (w / 2 + .022);
    part(edge, h / 2, .066, .044, h, .01, '#676f79');
    part(edge + sign * .035, h / 2, .069, .012, h, .009, '#e1e4e9');
  }
  part(0, h + .022, .065, w + .09, .044, .014, '#696f77');
  part(0, .002, 0, w, .004, .13, '#80858b');
  for (const z of [-.03, .03]) part(0, .005, z, w, .003, .01, '#454b52');
  if (Math.max(approachWidth, cabinWidth) > w + .32 && h > 1.3) {
    const x = -w / 2 - .132;
    part(x, 1.09, .069, .091, .29, .012, '#414652');
    for (const y of [1.03, 1.13]) part(x, y, .078, .042, .042, .009, '#eef4fb');
  }
  if (cabinHeight > h + .09 || h < 2.46) {
    part(0, h + .127, .069, .28, .104, .01, '#323943');
    for (const x of [-.025,.025]) part(x, h + .127, .08, .012, .056, .008, '#ffcc74');
  }
  // Shallow seams at the back distinguish the cabin from the open landing.
  for (const x of [-.25,.25]) part(cabinWidth * x, cabinHeight / 2, -cabinDepth,
    .006, cabinHeight, .003, '#a7aab0');
}
