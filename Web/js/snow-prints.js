import * as THREE from 'three/webgpu';
import { Fn, If, abs, floor, fract, length, max, mix, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { hot } from '../lamp-game.js';
import { localSurface, moveSurface } from './local-surface.js';
import { soleField, STRIDE_MAP, SPAN, PAW_SPAN, PRESSURE } from './sole-field.js';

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
  return vec3(out.r.mul(PRESSURE), out.g, out.a);
});

export function printsAt(p) {
  state.patch ??= localSurface('Footprints in fresh snow', STRIDE_MAP);
  if (!state.patch) return null;
  const patch = state.patch;
  patch.focus ??= uniform(new THREE.Vector3(1e5, 1e5, 0));
  return Fn(() => {
    // Both scales snap to whole texels. Fade about the moving player,
    // independent of the metre grid on which the texture is refreshed.
    const xy = p.sub(patch.center);
    const offset = abs(p.sub(patch.focus.xy));
    const range = max(offset.x, offset.y);
    // A fast turn or teleport can outrun one upload. Never read past
    // the last painted edge, where clamped texels would leave streaks.
    const edge = max(abs(xy.x), abs(xy.y));
    const close = smoothstep(3.1, 4.15, max(range, edge.sub(.5))).oneMinus();
    const fine = tread(xy.div(SPAN).add(.5), close).mul(close);
    const mark = fine.toVar();
    const wide = smoothstep(13, 18, max(length(offset), edge)).oneMinus().mul(close.oneMinus()).mul(patch.focus.z);
    If(wide.greaterThan(0), () => {
      mark.x.addAssign(texture(patch.map, xy.div(PAW_SPAN).add(.5)).level(0).b.mul(wide));
    });
    return mark;
  })();
}

export function createSnowPrints() {
  let trails, raster, eye, lastUpload = -1, active = false, visible = false;
  function clear() {
    if (!trails) return;
    state.patch.center.value.set(1e5, 1e5);
    state.patch.focus.value.set(1e5, 1e5, 0);
    trails = raster = null;
    active = visible = false;
    lastUpload = -1;
  }
  function start() {
    trails = soleField();
    raster = moveSurface(state.patch, 1, (data, channel, x, z) => {
      data.fill(0);
      trails.paint(data, channel, x, z);
    });
  }
  function inside(foot, center) {
    return Math.max(Math.abs(foot.px - center.x), Math.abs(foot.pz - center.z)) < (foot.paw ? 22 : SPAN);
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
      if (!active) return;
      const { center, focus } = state.patch;
      if (now - lastUpload >= 1 / 15) {
        // In a car or in flight, don't upload a blank field every metre.
        visible = trails.near(eye);
        if (visible) raster.update(eye);
        else center.value.set(1e5, 1e5);
        lastUpload = now;
      }
      if (visible) focus.value.set(eye.x, eye.z, trails.hasPaws ? 1 : 0);
      else focus.value.set(1e5, 1e5, 0);
    },
    dispose: clear
  };
}

// On the smallest tiers there is no local snow texture. Share one
// feathered disc across all four paws, toe pads and the patch by a
// hydrant. No new render target, sampler or material per imprint.
export function simplePawPrints(scene, cover, ground) {
  const own = 84, cap = own + 208, count = cap*5+3;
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
  let index = 0, other = own, next = 0, end = 0;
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
  function paws(r, player, now) {
    for (let i = 0; i < 4; i++) {
      const f = r.paws[i], p = f.p;
      if (!f.plant || Math.abs(ground(p.x,p.z)-p.y) > .31) continue;
      set(marks[player ? index : other],p.x,p.y,p.z,r.yaw,r.breed.scale,now);
      if (player) index = (index + 1) % own;
      else if (++other === cap) other = own;
    }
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
      paws(r, true, now);
      const q = d.stain;
      if (q.pending) {
        q.pending = false;
        set(marks[cap],q.px,q.py,q.pz,q.yaw,1.07+.35*r.breed.scale,now);
      }
    }
    const pack = d?.friends?.pack;
    if (pack) for (let i = 0; i < pack.length; i++) {
      const r = pack[i];
      if (r !== d.friends.away && r.show && r.range < 22) paws(r, false, now);
    }
    if (now >= end) { mesh.visible = false; return; }
    if (now < next) return;
    next = now+.24;
    mesh.count = 0;
    for (let i = 0; i <= cap; i++) {
      const a = marks[i];
      if (a.until <= now) continue;
      const distance = Math.hypot(eye.x - a.x, eye.z - a.z);
      if (distance >= 20) continue;
      const k = Math.min(1,(a.until-now)*.3,(20-distance)/5);
      if (i === cap) {
        disc(a,0,0,.18,.235,k,gold);
        disc(a,-.08,.06,.092,.113,k,gold);
        disc(a,.048,-.082,.106,.13,k,gold);
      } else if (distance > 6) {
        disc(a,0,.032,.079,.092,k,gray);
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
