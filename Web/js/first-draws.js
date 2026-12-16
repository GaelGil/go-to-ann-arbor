// WebGL drivers can defer most of the work of compiling a program until
// its first draw. Submitting every new program together can block Chrome
// for many seconds even after compileAsync has finished. Draw one of each
// layout into the real scene target in small groups behind the loader.
import * as THREE from 'three/webgpu';

export function firstDraws({ renderer, scene, camera, target, mrt, keyOf, shadows, progress }) {
  const gl = renderer.backend.gl;
  const meshes = [], samples = [], seen = new Set();
  // On smaller devices we only prepare the view the player will see.
  // The shadowed tiers already warm the whole scene on the first frame.
  let frustum;
  if (!shadows) {
    camera.updateMatrixWorld();
    const clip = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum = new THREE.Frustum().setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
  }
  scene.traverseVisible(o => {
    if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
    const index = meshes.push(o) - 1;
    if (!o.layers.mask || !o.geometry?.attributes || !o.material || o.count === 0) return;
    if (frustum && (!o.layers.test(camera.layers) || (o.frustumCulled &&
      !(o.isSprite ? frustum.intersectsSprite(o) : frustum.intersectsObject(o))))) return;
    const key = o.userData.warmKey ?? keyOf(o);
    if (seen.has(key)) return;
    seen.add(key);
    samples.push(index);
  });

  const masks = new Int32Array(meshes.length);
  const culled = [];
  function draw(start, end) {
    const oldTarget = renderer.getRenderTarget(), oldMRT = renderer.getMRT();
    // Layer masks leave children and lights alone. Never leave a
    // temporary mask, render target or culling change across a yield.
    for (let i = 0; i < meshes.length; i++) {
      masks[i] = meshes[i].layers.mask;
      meshes[i].layers.mask = 0;
    }
    try {
      for (let i = start; i < end; i++) {
        const index = samples[i], o = meshes[index];
        o.layers.mask = masks[index];
        if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); }
      }
      renderer.setRenderTarget(target);
      renderer.setMRT(mrt);
      renderer.render(scene, camera);
    } finally {
      for (let i = 0; i < meshes.length; i++) meshes[i].layers.mask = masks[i];
      for (const o of culled) o.frustumCulled = true;
      culled.length = 0;
      renderer.setMRT(oldMRT);
      renderer.setRenderTarget(oldTarget);
    }
  }

  // Check the fence once per animation frame, without blocking on the
  // driver. Cached programs quickly work up to larger batches.
  let fence = null, start = 0, batch = 8, submitted;
  function dispose() {
    if (fence) gl.deleteSync(fence);
    fence = null;
  }
  function ready() {
    if (gl.isContextLost()) { dispose(); return true; }
    if (fence) {
      if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return false;
      dispose();
      const ms = performance.now() - submitted;
      batch = Math.min(64, Math.max(4, Math.round(batch * Math.min(2, 350 / ms))));
    }
    if (start === samples.length) return true;
    const end = Math.min(start + batch, samples.length);
    submitted = performance.now();
    draw(start, end);
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    start = end;
    progress(end / samples.length);
    return false;
  }
  return { ready, dispose };
}
