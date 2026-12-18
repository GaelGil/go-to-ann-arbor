// Three reflecting surfaces share one view out the back. Small
// devices retain the traffic and sky without a second scene pass.
import * as THREE from 'three/webgpu';
import {
  Fn, If, cameraPosition, color, dot, float, length, max, mix, modelWorldMatrix,
  normalize, positionGeometry, positionWorld, smoothstep, step, texture, uniform, uv, vec2, vec3, vec4
} from 'three/tsl';
import { TIER } from './device-tier.js';
import { cityUniforms as u } from './tsl-materials.js';
import { localReflections, streetRadiance, groundSky } from './street-reflections.js';
import { skylineRadiance } from './skyline-reflections.js';
import { laneWearAt, paintAt } from './lane-wear.js';
import { reflectedTraffic, trafficInGlass } from './reflected-traffic.js';

function mirrorFaces(spec, shape, l) {
  const positions = [], tex = [], index = [];
  const panel = (x, y, z, w, h, a) => {
    const n = positions.length / 3;
    for (const [i, j] of [[1,-1], [-1,-1], [-1,1], [1,1]]) {
      positions.push(x + i * w * Math.cos(a), y + j * h, z - i * w * Math.sin(a));
      tex.push((1 - i) * .5, (1 - j) * .5);
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  if (l.mirror) panel(0, l.mirror.y, l.mirror.z - .014, .111, .0275, 0);
  const [sx, sy, sz] = spec.mirrorScale || [1, 1, 1];
  const z = spec.cabin.cowl - .17, c = shape.cabin(z);
  const d = .0425 * sz + .0018;
  for (const sign of [-1, 1]) {
    const a = sign * .12;
    panel(sign * (c.beltX + .15) - d * Math.sin(a), c.beltY + .085,
      z - .02 - d * Math.cos(a), .0852 * sx, .045 * sy, a);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.computeVertexNormals();
  return g;
}

const W = 832, H = 272, span = .84;
const halfHeight = span*H/W;

function rearView() {
  const camera = new THREE.PerspectiveCamera(2*Math.atan(halfHeight)*180/Math.PI,W/H,.28,142);
  // Match scenePass so the first glance uses the pipelines compiled
  // at startup. We only read back color, never the multisample buffers.
  const target = new THREE.RenderTarget(1,1,{type:THREE.HalfFloatType});
  target.texture.name = 'output';
  target.storeMultisampledColorBuffer = false;
  target.storeMultisampledDepthBuffer = false;
  target.resolveDepthBuffer = false;
  const active = uniform(0);
  const scale = new THREE.Vector3();
  let next = 0, lastCar;
  return {
    active, target, span, far: camera.far,
    render(renderer, scene, car, shadow, now) {
      const frame = car.chassisPivot.matrixWorld;
      const moved = camera.position.distanceToSquared(car.position) > 64;
      if (active.value && now < next && car === lastCar && !moved) return;
      target.samples = renderer.samples;
      target.setSize(W,H);
      frame.decompose(camera.position,camera.quaternion,scale);
      const eye = car.cockpit.layout.eye;
      camera.position.set(0,eye.y+.055,eye.z-.47).applyMatrix4(frame);
      // +Z points down the bonnet, so the camera's native -Z looks
      // back. Leave the sun cascades fitted to the main camera.
      const visible = car.mesh.visible, auto = shadow.autoUpdate, pending = shadow.needsUpdate;
      const old = renderer.getRenderTarget();
      try {
        car.mesh.visible = shadow.autoUpdate = shadow.needsUpdate = false;
        renderer.setRenderTarget(target);
        renderer.render(scene,camera);
        active.value = 1;
        lastCar = car;
        next = now + (Math.abs(car.speed) < .3 ? 72 : 38);
      } finally {
        renderer.setRenderTarget(old);
        shadow.autoUpdate = auto;
        shadow.needsUpdate = pending;
        car.mesh.visible = visible;
      }
    }
  };
}

export function mirrorKit() {
  const rear = TIER.name === 'full' || TIER.name === 'light' ? rearView() : null;
  const { rows, gather } = reflectedTraffic();
  const m = new THREE.MeshBasicNodeMaterial();
  const p = positionGeometry;
  const lateral = step(.37, p.x.abs()), sign = lateral.mul(p.x.sign());
  const f = vec2(.5).sub(uv());
  const edge = f.abs().sub(vec2(.408, .339));
  m.maskNode = length(max(edge, vec2(0)).mul(vec2(1.76, 1))).lessThan(.161);
  m.colorNode = Fn(() => {
    // The outside mirrors point into the adjacent lanes. Preserve
    // handedness and give the glass a little convexity at the edges.
    const plane = mix(vec2(.986, .25), vec2(.776, .442), lateral);
    const slope = f.mul(plane).mul(dot(f, f).mul(.14).add(1));
    const dir = vec3(slope.x.add(sign.mul(.31)), slope.y.sub(.036), -1);
    const ray = modelWorldMatrix.mul(vec4(dir, 0)).xyz;
    const r = normalize(ray);
    const night = smoothstep(.41, 1.37, u.uInteriorGlow);
    const wall = float(69).toVar();
    const scene = mix(mix(vec3(.13), vec3(.009), night), u.uSkyHorizonColor, smoothstep(-.061, .018, r.y)).toVar();
    if (localReflections) {
      // The block field covers the first 66 m. Behind it, keep the
      // silhouette of the neighbouring blocks in the distant haze.
      const level = normalize(vec3(ray.x, dir.y, ray.z));
      const far = skylineRadiance(u, positionWorld, level, p.y);
      scene.assign(streetRadiance(u, positionWorld, level, p.y, wall, far));
      // Use the car's tangent plane, so a grade or a bank doesn't
      // tip the road out from under the reflected traffic. Keep the
      // sky and the walls above this horizon.
      const t = p.y.div(dir.y.negate().max(.009));
      const road = positionWorld.add(ray.mul(t)).toVar();
      const lane = laneWearAt(road.xz), paint = paintAt(road.xz);
      if (lane && paint) {
        const wet = u.uRoadWetness, snow = u.uSnow;
        const wear = lane.g.mul(.74).sub(lane.r.mul(.33));
        const base = vec3(.144, .138, .137).mul(wear.add(1)).mul(wet.mul(-.56).add(1));
        const dirt = snow.mul(lane.r.mul(-.48).add(.92)).clamp();
        const lined = mix(base, vec3(.81, .52, .064), paint.r.mul(.84));
        const surface = mix(mix(lined, vec3(.601, .59, .54), paint.g.mul(.82)), vec3(.72, .76, .83), dirt);
        const shade = groundSky(u, road).mul(night.mul(-.9).add(1));
        const shine = wet.mul(.22).mul(snow.oneMinus()).mul(smoothstep(.31, .041, dir.y.negate()));
        const ground = surface.mul(shade).add(u.uSkyHorizonColor.mul(shine));
        const range = t.mul(length(dir.xz));
        const floor = smoothstep(47, 17, range).mul(smoothstep(-.6, .42, wall.sub(range)));
        scene.assign(mix(scene, ground, floor));
      }
    }
    const depth = wall.div(length(dir.xz)).toVar();
    If(length(positionWorld.sub(cameraPosition)).lessThan(4), () => {
      trafficInGlass(rows, scene, depth, dir, night);
    });
    if (rear) {
      const sample = vec2(.5).add(dir.xy.mul(vec2(.5/span,-.5/halfHeight)));
      scene.assign(mix(scene,texture(rear.target.texture,sample).rgb,rear.active));
    }
    const edge = smoothstep(.19, .48, dot(f, f));
    const strip = smoothstep(.011, .17, dir.y);
    const glare = mix(vec3(.66, .735, .802), vec3(.48, .542, .61), strip);
    return scene.mul(glare).mul(edge.mul(-.29).add(1)).add(color(0x0c151a));
  })();
  return {
    material: m, rows, rear,
    update(cm, traffic) {
      const inside = cm.viewInside && cm.activeMode === 'car';
      if (!inside && rear) rear.active.value = 0;
      rows.count.value = inside && !rear ? gather(cm, traffic) : 0;
    }
  };
}

export { mirrorFaces };
