// A small irradiance volume for each of the shop layouts, built on
// first use. One filtered sample lights all the objects in a room, even
// in a whole street of them. The day, opening hours, colour of the bulbs
// and daylight through the glass remain live.
import * as THREE from 'three/webgpu';
import { vec3, floor, mod, varying, texture3D, dot, max } from 'three/tsl';
import { KIT_NAMES, kitVariants, H0, D0, HT } from './shop-kits.js';

const X = 24, Y = 12, Z = 18, COLUMNS = 8;
const TILES = KIT_NAMES.reduce((sum, name) => sum + kitVariants(name), 0);
const W = X * COLUMNS, D = Z * Math.ceil(TILES / COLUMNS);

// Gather the actual light-emitting, downward-facing triangles. Combine
// the many triangles of a bulb or diffuser before integrating the light.
function fixtures(g) {
  const lamps = [];
  const { position, normal, aux } = g.attributes;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 3) {
    if (aux.getW(i) < 0.75 || normal.getY(i) > -0.42 || position.getY(i) < 1.55) continue;
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
    const area = Math.abs(b.sub(a).cross(c.sub(a)).y) * 0.5;
    if (area < 0.00001) continue;
    let lamp = lamps.find(l => (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2 < 0.3);
    if (!lamp) {
      lamp = { x, y, z, area: 0 };
      lamps.push(lamp);
    }
    lamp.area += area;
    lamp.x += (x - lamp.x) * area / lamp.area;
    lamp.y += (y - lamp.y) * area / lamp.area;
    lamp.z += (z - lamp.z) * area / lamp.area;
  }
  for (const l of lamps) l.power = 0.74 + Math.min(2.5, Math.sqrt(l.area) * 2.85);
  return lamps;
}

function bake(data, tile, lamps) {
  const start = tile % COLUMNS * X + Math.floor(tile / COLUMNS) * Z * W * Y;
  for (let iz = 0; iz < Z; iz++) {
    const z = iz * D0 / (Z - 1);
    for (let iy = 0; iy < Y; iy++) {
      const y = iy * HT / (Y - 1);
      let p = (start + (iz * Y + iy) * W) * 4;
      for (let ix = 0; ix < X; ix++, p += 4) {
        const x = ix * 2 * H0 / (X - 1) - H0;
        let sum = 0, dx = 0, dy = 0, dz = 0;
        for (let j = 0; j < lamps.length; j++) {
          const l = lamps[j], u = l.x - x, v = l.y - y, w = l.z - z;
          const d2 = u * u + v * v + w * w;
          const inv = 1 / Math.sqrt(0.035 + d2);
          const cone = Math.max(0, v * inv);
          const e = l.power * (0.11 + cone * cone) / (0.34 + d2);
          sum += e;
          dx += e * u * inv;
          dy += e * v * inv;
          dz += e * w * inv;
        }
        // R holds the irradiance, GBA its first directional moment.
        const k = 127 / Math.max(sum, 0.001);
        data[p] = Math.min(255, Math.round(sum * 56));
        data[p + 1] = Math.round(128 + dx * k);
        data[p + 2] = Math.round(128 + dy * k);
        data[p + 3] = Math.round(128 + dz * k);
      }
    }
  }
}

export function shopLighting() {
  const data = new Uint8Array(W * Y * D * 4);
  const field = new THREE.Data3DTexture(data, W, Y, D);
  field.minFilter = field.magFilter = THREE.LinearFilter;
  field.name = 'ShopLights';
  let next = 0;
  return {
    add(g) {
      const tile = next++;
      bake(data, tile, fixtures(g));
      field.needsUpdate = true;
      return tile;
    },
    sample(p, tile, normal) {
      // Kit coordinates, before fitting to the bay and mirroring it.
      // Clamp to the texel centres so adjacent layouts never bleed.
      const pos = p.add(vec3(H0, 0, 0)).div(vec3(H0 * 2, HT, D0)).clamp().mul(vec3(X - 1, Y - 1, Z - 1));
      const base = vec3(mod(tile, COLUMNS).mul(X), 0, floor(tile.div(COLUMNS)).mul(Z));
      const uvw = varying(pos.add(base).add(0.5).div(vec3(W, Y, D)), 'vShopLights');
      const probe = texture3D(field, uvw).level(0).toVar();
      const incident = dot(normal, probe.gba.mul(255 / 127).sub(128 / 127));
      return probe.r.mul(255 / 56).mul(max(0, incident).mul(0.83).add(0.17));
    },
    dispose() { field.dispose(); }
  };
}
