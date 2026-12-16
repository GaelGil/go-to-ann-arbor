// Window openings, room light and reflections still come from facadeCell. Only
// the parts which stand proud of the wall need triangles on the way past.
import * as THREE from 'three/webgpu';
import { SHOP_FLOOR, MAX_SHOP_STEPS, LANDING, STEP_RUN, stepWidth } from './entry-grade.js';
import { attribute, cameraPosition, dot, length, positionLocal, smoothstep, step, vec3 } from 'three/tsl';

// A piece is a run of material with a slightly darker underside and returns
// back into the wall. Local X spans the opening, Y rises from its sill and
// +Z points out of the building. Depth is always in metres.
function profile(build) {
  const positions = [], colors = [], indices = [];
  const tint = new THREE.Color();
  function quad(a, b, c, d, shade) {
    const i = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function stone(rgb, l, r, bottom, top, z, flare = 0, back = -.012) {
    tint.setHex(rgb);
    const a = [l, bottom, z], b = [r, bottom, z], c = [r + flare, top, z], d = [l - flare, top, z];
    const e = [l, bottom, back], f = [r, bottom, back], g = [r + flare, top, back], h = [l - flare, top, back];
    quad(a, b, c, d, 1);
    quad(b, f, g, c, .78);
    quad(e, a, d, h, .78);
    quad(d, c, g, h, 1);
    quad(e, f, b, a, .55);
    if (back > 0) quad(f, e, h, g, .75);
  }
  build(stone);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function sash(stone, casing) {
  stone(casing, -.54, -.496, 0, 1, .055);
  stone(casing, .496, .54, 0, 1, .055);
}

function limestone(stone) {
  sash(stone, 0x584f45);
  stone(0x968672, -.556, .556, -.076, -.036, .088);
  stone(0xd7c9b0, -.603, .603, -.036, .004, .176);
  // Splayed stone lintel and slightly proud keystone.
  stone(0xc1ae90, -.544, .544, .998, 1.078, .092, .064);
  stone(0xe2d4bb, -.639, .639, 1.078, 1.103, .152);
  stone(0xdfceb0, -.061, .061, .985, 1.079, .122, .036);
}

function brick(stone) {
  sash(stone, 0x473c34);
  stone(0xcac0ad, -.58, .58, -.053, .002, .151);
  stone(0x794834, -.555, .555, 1, 1.092, .052, .04);
  stone(0xa16950, -.604, .604, 1.092, 1.116, .104);
}

function metal(stone) {
  sash(stone, 0x3f4346);
  stone(0x686d70, -.552, .552, -.04, .003, .125);
  stone(0x474c50, -.543, .543, 1, 1.042, .081);
}

function belt(stone) {
  stone(0x847969, -.5, .5, 0, .35, .085);
  stone(0xd2c4ac, -.5, .5, .35, .83, .152);
  stone(0xefe0c8, -.5, .5, .83, 1, .207);
}

function pier(stone) {
  stone(0xaa927b, -.39, .39, 0, .956, .072);
  stone(0xbda78f, -.29, .29, .034, .94, .102);
  stone(0xae9982, -.43, .43, .956, .974, .132);
  stone(0xd4c2a9, -.5, .5, .974, 1, .184);
}

function rail(stone) {
  stone(0x4c5256, -.5, .5, 0, 1, .096);
  stone(0x83898b, -.32, .32, 0, 1, .129);
}

// A cornice is streamed in the same frame as the parapet. Carry
// the cut stone round both returns, regardless of the ring winding.
export function corniceGeometry() {
  const run = [[.365, -.5], [.38, -.39], [.326, -.345], [.333, .065],
    [.422, .157], [.425, .247], [.5, .294], [.5, .5]];
  const section = new THREE.Shape([...run, ...run.slice().reverse().map(([r, y]) => [-r, y])]
    .map(([r, y]) => new THREE.Vector2(r, y)));
  const g = new THREE.ExtrudeGeometry(section, { depth: 1, steps: 1, bevelEnabled: false });
  g.rotateY(Math.PI / 2).translate(-.5, 0, 0);
  const { position, normal } = g.attributes;
  const c = new THREE.Color(), shade = new THREE.Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i), down = Math.max(0, -normal.getY(i));
    c.setHex(y > .28 ? 0xdccfb7 : y > .12 || y < -.37 ? 0xcabca4 : 0xb29f89);
    c.multiplyScalar(1 - down * .28);
    shade.setXYZ(i, c.r, c.g, c.b);
  }
  g.setAttribute('color', shade);
  return g;
}

// On low commercial fronts the space above the sign may be too
// short for another storey. Keep the wall itself as the sunken field.
function frieze(stone) {
  stone(0xcaba9e, -.49, .49, .04, .117, .077);
  stone(0xb09e82, -.49, .49, .835, .885, .079);
  stone(0xd8c8ab, -.5, .5, .885, .952, .119);
  for (const side of [-1, 1]) {
    const x = side * .465;
    stone(0xbdaa8c, x - .019, x + .019, .117, .835, .065);
    for (let i = 1; i < 4; i++) {
      const u = side * i * .118;
      stone(0xcdbd9e, u - .019, u + .019, .76, .848, .116, .004);
    }
  }
  // Relief lozenge with a raised centre.
  stone(0xc7b292, -.012, .012, .245, .47, .085, .091);
  stone(0xe3d5bb, -.103, .103, .47, .695, .085, -.091);
  stone(0x967654, -.035, .035, .396, .544, .103);
}

// Local origin is the middle of the door at the height of the room
// floor. The trim returns to the jamb. Leave the glass unobstructed.
function shopDoor(part) {
  for (const x of [-.55, .55]) {
    part(0x252629, x - .043, x + .043, .008, 2.476 - SHOP_FLOOR, .054);
    part(0x656865, x - .014, x + .014, .018, 2.47 - SHOP_FLOOR, .063);
  }
  part(0x333639, -.608, .608, 2.465 - SHOP_FLOOR, 2.522 - SHOP_FLOOR, .093);
  part(0x86867e, -.58, .58, -.009, .012, .114);
  part(0x656966, -.5, .5, .013, .314 - SHOP_FLOOR, .035);
  for (const y of [1.084, 1.42]) part(0x666963, .283, .337, y - .023 - SHOP_FLOOR, y + .023 - SHOP_FLOOR, .105);
  part(0xcbc8b6, .294, .326, 1.036 - SHOP_FLOOR, 1.468 - SHOP_FLOOR, .125, 0, .093);
}

function tread(part) {
  part(0x837f77, -.493, .493, 0, .79, .967);
  part(0x53504b, -.495, .495, .79, .84, .976);
  part(0xb5afa3, -.5, .5, .84, 1, 1);
}

function tube() {
  const g = new THREE.CylinderGeometry(.5, .5, 1, 8);
  const { position } = g.attributes;
  const c = new THREE.Color(0x383f41), rgb = new THREE.Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) rgb.setXYZ(i, c.r, c.g, c.b);
  g.setAttribute('color', rgb);
  return g;
}

// Update in the same spatial pass as the existing roof details. No per-window
// objects, scene traversals or render callbacks. On a corner the wall itself
// is the distance reference, even for a block hundreds of metres across.
export function facadeTrim(group, materials, flagRange, light) {
  const finish = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .78 });
  // The surveyed walls are one-sided. Hide their fittings from the
  // inside too, including in a cutaway or from the other split camera.
  // Recess the detail continuously before the 18 m stream margin.
  const plane = attribute('wallPlane', 'vec3');
  const range = light ? 95 : 135;
  const facing = step(plane.z, dot(plane.xy, cameraPosition.xz));
  const away = length(positionLocal.xz.sub(cameraPosition.xz));
  const fade = smoothstep(range * .58, range - 19, away);
  const pull = dot(positionLocal.xz, plane.xy).sub(plane.z).add(.035).max(.23);
  finish.positionNode = positionLocal.sub(vec3(plane.x, 0, plane.y).mul(fade.mul(pull))).mul(facing);
  finish.castShadowPositionNode = positionLocal;
  const pools = [];
  function pool(name, build, count, cast) {
    const mesh = new THREE.InstancedMesh(build.isBufferGeometry ? build : profile(build), finish, light ? Math.ceil(count * .6) : count);
    mesh.geometry.setAttribute('wallPlane', new THREE.InstancedBufferAttribute(
      new Float32Array(mesh.instanceMatrix.count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = cast && !light;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    pools.push(mesh);
    group.add(mesh);
    return mesh;
  }
  const stone = pool('StoneLintels', limestone, 2100, true);
  const clay = pool('BrickLintels', brick, 1600, true);
  const steel = pool('WindowCasings', metal, 2100, false);
  const bands = pool('StringCourses', belt, 800, true);
  const piers = pool('MasonryPiers', pier, 700, true);
  const fins = pool('CurtainWallRails', rail, 850, true);
  const panels = pool('ShopFriezes', frieze, 240, true);
  const doors = pool('ShopDoorCasings', shopDoor, 370, false);
  const steps = pool('ShopSteps', tread, 610, true);
  const rails = pool('ShopHandrails', tube(), 240, true);
  const matrix = new THREE.Matrix4();
  function place(mesh, f, u, y, width, height, depth = 1) {
    if (mesh.count >= mesh.instanceMatrix.count || height <= .01 || width <= .01) return;
    const { x, z, nx, nz } = f;
    matrix.set(
      nz * width, 0, nx * depth, x + nz * u,
      0, height, 0, f.ground + y,
      -nx * width, 0, nz * depth, z - nx * u,
      0, 0, 0, 1
    );
    mesh.geometry.attributes.wallPlane.setXYZ(mesh.count, nx, nz, x * nx + z * nz);
    mesh.setMatrixAt(mesh.count++, matrix);
  }
  // Round uprights, foot plates and sloping rails. Run is measured
  // out from the wall and rise is signed, in the same frame as the steps.
  function pipe(f, u, out, y, run, rise, width) {
    if (rails.count >= rails.instanceMatrix.count) return;
    const { x, z, nx, nz } = f;
    const across = width / Math.hypot(run, rise);
    matrix.set(
      nz * width, nx * run, nx * rise * across, x + u * nz + (out + run / 2) * nx,
      0, rise, -run * across, f.ground + y + rise / 2,
      -nx * width, nz * run, nz * rise * across, z - u * nx + (out + run / 2) * nz,
      0, 0, 0, 1
    );
    rails.geometry.attributes.wallPlane.setXYZ(rails.count, nx, nz, x * nx + z * nz);
    rails.setMatrixAt(rails.count++, matrix);
  }
  function distance(f, x, z) {
    const dx = x - f.x, dz = z - f.z;
    // Don't spend the window budget on the back of a wall. Keep a margin
    // for the camera moving up to 18 m before the next spatial update.
    if (dx * f.nx + dz * f.nz < -21) return Infinity;
    const u = Math.min(f.width, Math.max(0, dx * f.nz - dz * f.nx));
    return Math.hypot(dx - u * f.nz, dz + u * f.nx);
  }
  function trimWall(f, m, style) {
    const { width, pitch, shop, foyer } = f;
    if (f.doors) for (const d of f.doors) {
      place(doors, f, d.u, d.level, 1, 1);
      for (let i = 0; i < d.steps; i++) {
        const top = d.level - i * d.rise;
        const bottom = i === d.steps - 1 ? Math.min(top - .055, d.base - .015) : top - d.rise;
        place(steps, f, d.u, bottom, stepWidth(i), top - bottom, LANDING + i * STEP_RUN);
      }
      if (d.steps >= 3) for (const side of [-.603, .603]) {
        const u = d.u + side, last = d.steps - 1;
        for (const k of [0, last]) {
          const out = .18 + k * STEP_RUN, y = d.level - k * d.rise;
          pipe(f, u, out, y, 0, .035, .103);
          pipe(f, u, out, y, 0, .894, .042);
        }
        pipe(f, u, .18, d.level + .36, last * STEP_RUN, -last * d.rise, .032);
        pipe(f, u, .18, d.level + .89, last * STEP_RUN, -last * d.rise, .052);
      }
    }
    if (style === 15) return; // big boxes have no upstairs openings
    const groundFloor = m.facadeFloorHeight, top = f.height + .22;
    const edge = Math.min(m.facadePier ?? 0, width * .2);
    const run = width - 2 * edge, bays = Math.max(1, Math.round(run / m.facadeWindowWidth)), bay = run / bays;
    const start = shop ? groundFloor : 0;
    if (m.facadeFrame) {
      // Cap the joints of the existing metre-spaced panes, leaving the
      // storefront and entrance clear. Fins run to the coping, not into it.
      for (let i = 1; i < bays; i++) {
        if (foyer && Math.abs(i * bay - foyer.u) < 1.15) continue;
        place(fins, f, i * bay, start, .083, top - start - .32);
      }
      return;
    }
    const sashW = bay * (1 - 2 * m.facadeInset.x);
    if (sashW < .54 || top < groundFloor) return;
    const historic = style === 0 || style === 1 || style === 11 || style === 12 || style === 13;
    const older = historic || style === 8 || style === 9;
    const fronts = historic && width >= 11 && f.height <= 22 ? Math.round(width / 7.6) : 1;
    const end = Math.max(1, 1 + Math.floor((top - groundFloor + .05) / pitch));
    const lowShop = end === 1 && historic && shop && top > groundFloor + 1.31;
    // Use the same lot boundaries as the brick and paint in the shader.
    if (older && width >= 5 && (lowShop || top > groundFloor + 2.1)) {
      const foot = groundFloor + .054;
      const cap = top - .607;
      let previous = 0;
      for (let i = 0; i <= fronts; i++) {
        const u = i === 0 ? edge * .54 : i === fronts ? width - edge * .54 :
          edge + bay * Math.round((i * width / fronts - edge) / bay);
        if (u > .35 && u < width - .35) place(piers, f, u, foot, Math.min(.46, bay - sashW - .16), cap - foot);
        if (lowShop && i) {
          const run = u - previous - .54;
          const count = Math.max(1, Math.round(run / 2.68));
          for (let j = 0; j < count; j++) {
            place(panels, f, previous + .27 + run * (j + .5) / count, foot, run / count, cap - foot);
          }
        }
        previous = u;
      }
    }
    if ((older || shop) && top > groundFloor + .65) {
      place(bands, f, width * .5, groundFloor - .163, width - .06, .214);
    }
    const inset = m.facadeInset.y;
    for (let floor = shop ? 1 : 0; floor < end; floor++) {
      const y = floor ? groundFloor + (floor - 1) * pitch : 0;
      const h = floor ? pitch : groundFloor;
      const sill = y + h * inset, opening = h * (1 - 2 * inset);
      if (sill + opening > top - .32 || y + h > top + .05) break;
      for (let i = 0; i < bays; i++) {
        const u = edge + (i + .5) * bay;
        if (foyer && Math.abs(u - foyer.u) < bay * .5 && y + .32 <= foyer.level + 2.68 && foyer.level <= y + h - .3) continue;
        const lot = Math.floor(u * fronts / width);
        const set = older ? ((style === 1 || style === 13) && (lot + Math.floor(f.x + f.z)) % 2 === 0 ? clay : stone) : steel;
        place(set, f, u, sill, sashW, opening);
      }
    }
  }
  const walks = [];
  function stream(nearby, x, z, x2, z2) {
    for (const mesh of pools) mesh.count = 0;
    walks.length = 0;
    const two = Number.isFinite(x2) && Number.isFinite(z2);
    for (const b of nearby) {
      if (!b.frontages) continue;
      for (const f of b.frontages) {
        let dist = distance(f, x, z);
        if (two) dist = Math.min(dist, distance(f, x2, z2));
        if (dist >= range) continue;
        trimWall(f, materials[b.facade], b.facade);
        // Twice the refresh distance. Keep the walkable set small
        // and available on either screen through a stream update.
        if (f.doors?.length && dist < 36) walks.push(f);
      }
    }
    for (const mesh of pools) {
      mesh.visible = mesh.count > 0;
      flagRange(mesh.instanceMatrix, mesh.count);
      flagRange(mesh.geometry.attributes.wallPlane, mesh.count);
    }
  }
  stream.stepTop = (x, z, y = Infinity) => {
    let best = -Infinity;
    for (const f of walks) {
      const dx = x - f.x, dz = z - f.z;
      const out = dx * f.nx + dz * f.nz;
      if (out < 0 || out > LANDING + (MAX_SHOP_STEPS - 1) * STEP_RUN) continue;
      const i = Math.max(0, Math.ceil((out - LANDING) / STEP_RUN - 1e-6));
      const u = dx * f.nz - dz * f.nx;
      for (const d of f.doors) {
        if (i >= d.steps || Math.abs(u - d.u) > stepWidth(i) * .5) continue;
        const height = f.ground + d.level - i * d.rise;
        if (height > best && height <= y + .55) best = height;
      }
    }
    return best;
  };
  return stream;
}
