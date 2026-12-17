import * as THREE from 'three/webgpu';
import { Fn, If, floor, fract, mix, texture, vec2, vec3, vec4 } from 'three/tsl';
import { hot } from '../lamp-game.js';
import { localSurface, moveSurface, sampleSurface } from './local-surface.js';
import { soleField, STRIDE_MAP, SPAN } from './sole-field.js';

// No texture or tracking work until snow actually coats the ground.
// Keep the binding for the lifetime of snow-dressed materials.
const state = hot(import.meta).keep('snowPrints', () => ({}));

// A cubic B-spline keeps the snow normal continuous over individual
// texel edges. Four bilinear taps, only inside the active patch.
const tread = Fn(([uv, fade]) => {
  const out = vec4(0).toVar();
  If(fade.greaterThan(0), () => {
    const p = uv.mul(STRIDE_MAP).sub(.5);
    const cell = floor(p).add(.5), f = fract(p), g = f.oneMinus();
    const w0 = g.mul(g).mul(g).div(6);
    const w3 = f.mul(f).mul(f).div(6);
    const a = w0.add(f.mul(3).sub(6).mul(f).mul(f).add(4).div(6));
    const b = a.oneMinus();
    const lo = cell.sub(w0.div(a)).div(STRIDE_MAP);
    const hi = cell.add(1).add(w3.div(b)).div(STRIDE_MAP);
    const read = (u, v) => texture(state.patch.map, vec2(u, v)).level(0);
    out.assign(mix(mix(read(lo.x, lo.y), read(hi.x, lo.y), b.x),
      mix(read(lo.x, hi.y), read(hi.x, hi.y), b.x), b.y));
  });
  // A normal tread can already reach 1. Store impact separately so
  // the deeper grooves survive filtering without clipping the tread.
  return vec3(out.r.add(out.b.mul(.58)), out.g, out.a);
});

export function printsAt(p) {
  state.patch ??= localSurface('Footprints in fresh snow', STRIDE_MAP);
  return sampleSurface(state.patch, p, SPAN, SPAN * .40, SPAN * .49, tread);
}

export function createSnowPrints() {
  let trails, raster, eye, lastUpload = -1, active = false;
  function clear() {
    if (!trails) return;
    state.patch.center.value.set(1e5, 1e5);
    trails = raster = null;
    active = false;
  }
  function start() {
    trails = soleField();
    raster = moveSurface(state.patch, 1, (data, channel, x, z) => {
      data.fill(0);
      trails.paint(data, channel, x, z);
    });
  }
  function inside(foot, center) {
    return Math.max(Math.abs(foot.px - center.x), Math.abs(foot.pz - center.z)) < SPAN;
  }
  function stamp(foot, scale, y, impact = 0) {
    // Only on the terrain, never from an upper level onto the ground
    // below it. The receiving shader clips each tread to actual snow.
    if (active && Math.abs(foot.py - y) < .3 && inside(foot, eye) && trails.add(foot, scale, impact)) {
      raster.invalidate();
      // Paint both soles together on the landing frame. Ordinary
      // steps still share the 15 Hz upload budget.
      if (impact) lastUpload = -1;
    }
  }
  return {
    begin(now, cover, at) {
      if (!state.patch || cover < .06) { clear(); return; }
      if (!trails) start();
      eye = at;
      active = true;
      if (trails.advance(now)) raster.invalidate();
    },
    stamp,
    end(now) {
      if (!active || now - lastUpload < 1 / 15) return;
      // In a car or in flight, don't upload a blank field every metre.
      if (!trails.near(eye)) {
        state.patch.center.value.set(1e5, 1e5);
        return;
      }
      raster.update(eye);
      lastUpload = now;
    },
    dispose: clear
  };
}

// On the smallest tiers there is no local snow texture. Share one
// feathered disc across all four paws, toe pads and the patch by a
// hydrant. No new render target, sampler or material per imprint.
export function simplePawPrints(scene, cover, ground) {
  const cap = 72, count = cap*5+3;
  const geo = new THREE.CircleGeometry(1,12).rotateX(-Math.PI/2);
  const rgba = new Float32Array(geo.attributes.position.count*4).fill(1);
  for (let i = 7; i < rgba.length; i += 4) rgba[i] = 0;
  geo.setAttribute('color', new THREE.BufferAttribute(rgba,4));
  const mat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const mesh = new THREE.InstancedMesh(geo,mat,count);
  mesh.frustumCulled = mesh.visible = false;
  mesh.name = 'Paw prints';
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const gray = new THREE.Color(0x435371), gold = new THREE.Color(0xe3b324);
  mesh.setColorAt(0,gray);
  scene.add(mesh);
  const m = new THREE.Matrix4();
  const marks = Array.from({length:cap+1}, () => ({until:-1}));
  let index = 0, next = 0, end = 0;
  function set(mark,x,y,z,a,s,now) {
    mark.x = x; mark.y = y+.016; mark.z = z;
    mark.sn = Math.sin(a); mark.cs = Math.cos(a);
    mark.s = s; mark.until = now + (mark === marks[cap] ? 42 : 19);
    end = Math.max(end,mark.until);
    next = 0;
  }
  function disc(mark,x,z,w,h,k,color) {
    const { sn,cs,s } = mark;
    w *= s*k; h *= s*k;
    m.set(cs*w,0,sn*h,mark.x+(cs*x+sn*z)*s, 0,1,0,mark.y, -sn*w,0,cs*h,mark.z+(-sn*x+cs*z)*s, 0,0,0,1);
    mesh.setColorAt(mesh.count,color);
    mesh.setMatrixAt(mesh.count++,m);
  }
  function update(cm,people,eye,now) {
    const d = cm.dog, active = cm.activeMode === 'dog';
    if (cover.value < .15) {
      if (end) for (let i = 0; i <= cap; i++) marks[i].until = -1;
      end = 0;
      if (d) d.stain.pending = false;
      mesh.visible = false;
      return;
    }
    if (active && !d.airborne && !d.swim) {
      const r = d.rig;
      for (let i = 0; i < 4; i++) {
        const f = r.paws[i], p = f.p;
        if (!f.plant || Math.abs(ground(p.x,p.z)-p.y) > .31) continue;
        set(marks[index],p.x,p.y,p.z,r.yaw,r.breed.scale,now);
        index = (index+1)%cap;
      }
      const q = d.stain;
      if (q.pending) {
        q.pending = false;
        set(marks[cap],q.px,q.py,q.pz,q.yaw,1.07+.35*r.breed.scale,now);
      }
    }
    if (now >= end) { mesh.visible = false; return; }
    if (now < next) return;
    next = now+.24;
    mesh.count = 0;
    for (let i = 0; i <= cap; i++) {
      const a = marks[i];
      if (a.until <= now || (eye.x-a.x)**2 + (eye.z-a.z)**2 > 196) continue;
      const k = Math.min(1,(a.until-now)*.3);
      if (i === cap) {
        disc(a,0,0,.18,.235,k,gold);
        disc(a,-.08,.06,.092,.113,k,gold);
        disc(a,.048,-.082,.106,.13,k,gold);
      } else {
        disc(a,0,.007,.042,.037,k,gray);
        for (let side = -1; side <= 1; side += 2) {
          disc(a,.014*side,.067,.016,.026,k,gray);
          disc(a,.036*side,.045,.016,.023,k,gray);
        }
      }
    }
    mesh.visible = mesh.count > 0;
    if (mesh.visible) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }
  return { update, marksOnly: true, dispose() {
    scene.remove(mesh); mesh.dispose(); geo.dispose(); mat.dispose();
  } };
}
