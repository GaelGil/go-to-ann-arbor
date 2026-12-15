import * as THREE from 'three/webgpu';

// At street level the second sun cascade ends at 200 m. Allow for a long
// shadow, plus the 12 m a camera can travel between parked-car sorts.
export const SHADE_REACH = 224;

// A view disc fits in a 2 x 2 block of cells, each a diameter across.
// Count each stall in the four blocks that contain its cell. Include decks,
// both players and some room for cars the player has moved or parked.
// In a busy garage a fixed first-come budget skipped whole rows of cars.
export function shadeCapacity(spots, reach, players) {
  const blocks = new Map();
  let peak = 0;
  for (const spot of spots) {
    const key = Math.floor(spot.x / (2 * reach)) * 100000 + Math.floor(spot.z / (2 * reach));
    for (let i = 0; i < 4; i++) {
      const k = key + (i >> 1) * 100000 + (i & 1);
      const n = (blocks.get(k) || 0) + 1;
      blocks.set(k, n);
      peak = Math.max(peak, n);
    }
  }
  return Math.min(spots.length, peak * players) + 64;
}

// Two tapered volumes from the body drawing. Carry the hood, window
// setback, roof height and long van roof through the change in detail.
const profiles = new WeakMap();
const TOP_LENGTH = .82;
function profile(spec) {
  let p = profiles.get(spec);
  if (p) return p;
  const { zFront, zRear, cabin } = spec;
  const width = 2 * Math.max(...spec.halfWidth.map(row => row[1]));
  const mean = rows => rows.reduce((sum, row) => sum + row[1], 0) / rows.length;
  const waist = mean(spec.edge);
  const sill = Math.min(.4, mean(spec.sill));
  const roof = Math.max(...cabin.roofY.map(row => row[1])) +
    (spec.cargo ? Math.max(...spec.cargo.rise.map(row => row[1])) : 0);
  const rear = spec.cargo ? zRear : cabin.deck;
  const box = (w, bottom, top, back, front) => new THREE.Matrix4()
    .makeScale(w, top - bottom, front - back).setPosition(0, bottom, (front + back) / 2);
  const slope = cabin.roofY[0][1] - cabin.roofY.at(-1)[1];
  const setback = spec.cargo ? 0 : (cabin.cowl - rear - (cabin.roofFront - cabin.roofRear)) * .19;
  const cab = box(.88 * width, waist - .06 - Math.abs(slope) * .6, roof - Math.abs(slope) * .5, rear + setback, cabin.cowl - setback);
  // Shear in the model's y-z plane for the roof pitch and windshield rake.
  cab.elements[9] = slope / TOP_LENGTH;
  if (!spec.cargo) cab.elements[6] = (cabin.roofFront + cabin.roofRear - rear - cabin.cowl) * .5;
  p = [box(.98 * width, sill, waist, zRear + .04, zFront - .04), cab];
  profiles.set(spec, p);
  return p;
}

// One depth-only draw per cascade for all distant cars, whatever their
// paint and model. The detailed bodies continue casting their own shadows.
export function carCasters(group, room, layer) {
  const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getY(i) > .5) vertices.setXYZ(i, vertices.getX(i) * .92, 1, vertices.getZ(i) * TOP_LENGTH);
  }
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicNodeMaterial(), room * 2);
  mesh.name = 'DistantCarShadows';
  mesh.layers.set(layer);
  mesh.userData.shadowProxy = true;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.count = 0;
  group.add(mesh);
  const tmp = new THREE.Matrix4(), matrices = mesh.instanceMatrix;
  function put(i, spec, pose) {
    const parts = profile(spec);
    mesh.setMatrixAt(i, tmp.multiplyMatrices(pose, parts[0]));
    mesh.setMatrixAt(i + 1, tmp.multiplyMatrices(pose, parts[1]));
  }
  return {
    begin() { mesh.count = 0; },
    add(spec, pose) {
      const i = mesh.count;
      mesh.count += 2;
      put(i, spec, pose);
      return i;
    },
    move(i, spec, pose) {
      put(i, spec, pose);
      matrices.addUpdateRange(i * 16, 32);
      matrices.needsUpdate = true;
    },
    end() {
      mesh.visible = mesh.count > 0;
      if (!mesh.count) return;
      matrices.clearUpdateRanges();
      matrices.addUpdateRange(0, mesh.count * 16);
      matrices.needsUpdate = true;
    }
  };
}
