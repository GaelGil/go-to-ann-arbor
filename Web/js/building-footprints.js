import * as THREE from 'three/webgpu';
import { WALL_KINDS } from './tsl-materials.js';
import { polygonContains } from './building-collision.js';
import { entryGrade, lowerFloors, upperStorey } from './entry-grade.js';
import { namedFront, shopEntries, shopWallRow, wallKey } from './shop-types.js';
import { facadeSeed } from './facade-data.js';

const whole = [{ end: 1, depth: 0 }];

function partyWallHeight(record, a, b, neighbours) {
  const dx = b.x - a.x, dz = b.y - a.y, length = Math.hypot(dx, dz);
  let height = -Infinity;
  // Sample along the wall so a single touching corner does not blank the entire facade.
  for (const t of [0.15, 0.5, 0.85]) {
    const x = a.x + dx * t - dz / length, z = a.y + dz * t + dx / length;
    let roof = -Infinity;
    for (const n of neighbours) {
      if (n.polygons === record.polygons || n.height <= 0 ||
        x < n.x0 || x > n.x1 || z < n.z0 || z > n.z1) continue;
      // Neighbour heights in the reserve index are relative to their
      // own site. Compare their roofs in metres above the same datum.
      if (n.polygons.some(p => polygonContains(p, x, z))) {
        roof = Math.max(roof, n.height + (n.site?.ground ?? record.ground ?? 0));
      }
    }
    if (roof === -Infinity) return null;
    height = Math.max(height, roof);
  }
  return height;
}

// One merged facade/roof mesh per 1 km cell. Explicit wall coordinates keep window bays metre-sized on any angle.
function createBuildingFootprints(material, records, getNeighbours, groundHeight, signBands) {
  const cells = new Map();
  records.forEach(record => {
    if (!(record.height > 0)) return;
    const key = Math.floor(record.cx / 1000) + ',' + Math.floor(record.cz / 1000);
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { positions: [], normals: [], indices: [], boxes: [], walls: [], ground: [], entries: [], maxH: 0, records: [] }));
    cell.records.push(record);
    // Lamp: the building stands on `record.ground` (terrain.js); its storeys count from there, while `base` reaches
    // down below `record.minGround` on hillsides
    const g = record.ground ?? 0, minG = record.minGround ?? g;
    const height = record.height, base = Math.min(minG, g) - 0.4, top = g + height + 0.22, spanY = top - base;
    const pitch = upperStorey(height, material.facadeFloorHeight);
    if (height > cell.maxH) cell.maxH = height;
    const seed = Math.floor(record.seed ?? facadeSeed(record.cx, record.cz)) % 1000 + 0.1 + 0.8 * (record.tone ?? 0.5);
    const neighbours = getNeighbours(record);
    const canShareWall = height <= 60 && !material.facadeFrame && neighbours.length;

    for (const polygon of record.polygons) {
      const rings = [polygon.outer, ...(polygon.holes || [])].map((ring, i) => {
        const points = ring.map(p => new THREE.Vector2(p.x, p.z));
        if (points.length > 1 && points[0].equals(points[points.length - 1])) points.pop();
        // Clockwise outer walls face away from the building; courtyard walls face into their holes.
        if (THREE.ShapeUtils.isClockWise(points) !== (i === 0)) points.reverse();
        return points;
      });
      if (rings[0].length < 3) continue;
      rings.forEach((ring, i) => {
        for (let j = 0; j < ring.length; j++) {
          const a = ring[j], b = ring[(j + 1) % ring.length];
          const dx = b.x - a.x, dz = b.y - a.y, width = Math.hypot(dx, dz);
          if (width === 0) continue;
          const adjacentHeight = !i && canShareWall ? partyWallHeight(record, a, b, neighbours) : null;
          const shared = adjacentHeight != null;
          // Lamp: a shop wall carries its shopfront's look (createStorefront) under the next kind: display windows and
          // frame color, (windows * 16 + frame) / 128
          const look = record.shopLook || 0;
          // less the wall's row among the named businesses' bays (shop-types.js), which says what kind each bay is
          // (a wall of another building becomes a shop wall where a named business's sign hangs on it: `signFronts`)
          // (a shopping centre's or strip mall's front onto its parking lot is a row of shops, each bay one: `fronts`,
          // shop-types.js stripFronts; a shopping centre's block has shopfronts nowhere else but under a sign)
          const front = !i && !shared && record.fronts ? record.fronts.get(wallKey(a, b)) : null;
          const signRow = !i && !shared && (record.storefronts || record.signFronts || front) ? shopWallRow(a, b, record, polygon, front) : 0;
          const shopWall = record.frontsOnly ? front || signRow : record.storefronts || signRow || front;
          const kind = i ? WALL_KINDS.rear : shared ? WALL_KINDS.lotLine
            : shopWall ? WALL_KINDS.shop + ((look >> 5 & 3) * 16 + (look >> 7 & 15)) / 128 - signRow : WALL_KINDS.front;
          // Offices and campus buildings have ordinary windows. A
          // tenant name fits on the spandrel at the first floor line.
          if (signBands && !record.signFronts && kind === WALL_KINDS.front && width > 2.4 && height >= 3) {
            const x = (a.x + b.x) / 2, z = (a.y + b.y) / 2, nx = -dz / width, nz = dx / width;
            // Two campus POIs lie on the join between wings. Use
            // the facing courses on the outside of the same wings.
            const tenant = record.kind === 5 && nz > .98 && (
              a.x === 1598 && a.y === -100.5 ? 'Markley Dining Hall' :
              a.x === 1599.5 && a.y === 4851 ? 'UM Research Museums Center' : null);
            if (tenant || namedFront(x, z, nx, nz, width / 2)) {
              const stone = material.facadeStone;
              const light = stone && stone.r * .213 + stone.g * .715 + stone.b * .072 > .20;
              // Stay below the projecting string course on masonry
              // (facade-trim.js) and clear the fins on glazed walls.
              const clear = material.facadeFrame ? .13 : 0;
              const level = material.facadeFloorHeight - (clear ? 0 : .37);
              const band = { x: x + nx * clear, z: z + nz * clear, nx, nz,
                y: g + Math.min(level, height - .42), width: width - .36,
                height: clear ? .55 : .445, continuous: true, light };
              if (tenant) band.tenant = tenant;
              signBands.push(band);
            }
          }
          const exposedHeight = shared ? Math.max(0, top - adjacentHeight) : height;
          const foyer = kind === WALL_KINDS.front ? entryGrade(a.x, a.y, -dz / width, dx / width,
            width, g, top, material.facadePier ?? 0, material.facadeWindowWidth, neighbours, groundHeight) : null;
          const centre = foyer ? Math.round(32767 * foyer.u / width) * (foyer.double ? -1 : 1) : 0;
          // Shop walls have no foyer. Use its otherwise empty level
          // to orient the anonymous doors toward the high end of the
          // street. Named rooms always retain their original layout.
          const slope = !i && !shared && shopWall ? (groundHeight(a.x, a.y) - groundHeight(b.x, b.y)) / width : 0;
          const uphill = Math.abs(slope) > .012 ? Math.sign(slope) : 0;
          const level = foyer ? Math.round(32767 * foyer.level / 32) : uphill * 32767;
          // Keep the actual clockwise wall, after party-wall and shop tests. The
          // near detail stream uses the same datum and bay spacing as the glass.
          if (record.frontages && !i && !shared && width > 2.4) {
            const f = { x: a.x, z: a.y, nx: -dz / width, nz: dx / width,
              width, ground: g, height, pitch, shop: !!shopWall, uphill, foyer };
            if (f.shop) f.doors = shopEntries(f, signRow, seed, groundHeight);
            record.frontages.push(f);
          }
          // Match the positive-world-axis tangent used by the shared interior-map view ray.
          const reverse = (Math.abs(dz) >= Math.abs(dx) ? dz : dx) < 0;
          const courses = kind === WALL_KINDS.front && record.facade !== 15
            ? lowerFloors(a.x, a.y, -dz / width, dx / width, width, g, base, material, groundHeight) : null;
          let start = 0;
          for (const { end, depth } of courses ?? whole) {
            const offset = cell.positions.length / 3;
            for (let k = 0; k < 4; k++) {
              const s = k % 2 ? end : start;
              cell.positions.push(a.x + dx * s, k < 2 ? base : top, a.y + dz * s);
              cell.normals.push(-dz / width, 0, dx / width);
              // Box height counts full courses, including downhill ones.
              // Its depth measures exposure above an adjoining roof.
              cell.boxes.push(width, height + depth, exposedHeight, seed);
              cell.walls.push(reverse ? 1 - s : s, k < 2 ? spanY : 0, kind, pitch);
              cell.ground.push(g);
              cell.entries.push(centre, level);
            }
            cell.indices.push(offset, offset + 1, offset + 2, offset + 2, offset + 1, offset + 3);
            start = end;
          }
        }
      });
      // Turn the rolled roofing with the long side of the building,
      // including on the diagonal blocks and the punched-out courtyards.
      let cs = 1, sn = 0, longest = 0;
      for (let j = 0; j < rings[0].length; j++) {
        const a = rings[0][j], b = rings[0][(j + 1) % rings[0].length];
        const d = a.distanceTo(b);
        if (d > longest) { longest = d; cs = (b.x - a.x) / d; sn = (b.y - a.y) / d; }
      }
      const triangles = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
      const points = rings.flat(), offset = cell.positions.length / 3;
      for (const p of points) {
        cell.positions.push(p.x, top, p.y);
        cell.normals.push(0, 1, 0);
        cell.boxes.push(1, height, height, seed);
        const x = p.x - record.cx, z = p.y - record.cz;
        cell.walls.push(x * cs + z * sn, z * cs - x * sn, WALL_KINDS.front, pitch);
        cell.ground.push(g);
        cell.entries.push(0, 0);
      }
      for (const [a, b, c] of triangles) cell.indices.push(offset + a, offset + c, offset + b);
    }
  });

  const group = new THREE.Group();
  group.name = 'SurveyedBuildings';
  let first;
  for (const cell of cells.values()) {
    if (cell.indices.length === 0) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(cell.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(cell.normals, 3));
    geometry.setAttribute('box', new THREE.Float32BufferAttribute(cell.boxes, 4));
    geometry.setAttribute('facadeWall', new THREE.Float32BufferAttribute(cell.walls, 4));
    geometry.setAttribute('ground', new THREE.Float32BufferAttribute(cell.ground, 1));
    // Normalized distance along the wall (negative for a pair of doors,
    // zero if none), then signed threshold in units of 32 metres.
    geometry.setAttribute('entry', new THREE.Int16BufferAttribute(cell.entries, 2, true));
    geometry.setIndex(cell.indices);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'SurveyedBuildingChunk';
    mesh.castShadow = mesh.receiveShadow = true;
    // Most cells are too small for scene-culling.js to pick them as big casters on its own: opt in to its stand-ins.
    mesh.userData.shadowStandIn = true;
    mesh.userData.cullDistance = cell.maxH > 35 ? 3500 : 1600;
    // Lamp: each building knows the mesh it's drawn in, so the far city's block for it shows only while that's hidden
    for (const r of cell.records) r.detailChunk = mesh;
    if (first) mesh.userData.sharesPipelineWith = first;
    else first = mesh;
    group.add(mesh);
  }
  return group;
}

export { createBuildingFootprints };
