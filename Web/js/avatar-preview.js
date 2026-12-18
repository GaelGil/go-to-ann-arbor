// A neutral view of the *same* person, even at night, inside a vehicle, or while falling.
// Uses the game's renderer in place of that frame's city draw. No additional 3D context.
import * as THREE from 'three/webgpu';
import { color, dot, fract, length, mix, screenCoordinate, screenUV, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { PersonCrowd, PersonRig, setAvatarLook } from './pedestrians.js';
import { rigLook, resolveLook } from './avatar-looks.js';
import { makeAccessories, place, wear, setTints } from './avatar-accessories.js';
import { headFit } from './avatar-shape.js';

const floor = () => 0;
const PORTRAIT = .49, FULL = 2.16;

export class AvatarPreview {
  constructor(renderer, phoneTarget) {
    this.renderer = renderer;
    this.camera = new THREE.PerspectiveCamera(23, 1, .035, 32);
    this.scene = new THREE.Scene();
    this.rig = new PersonRig();
    this.crowd = new PersonCrowd(1, { farDistance: Infinity, player: true, castShadow: false });
    this.scene.add(...this.crowd.meshes);
    this.pieces = makeAccessories(this.scene, 'preview', 1);
    this.look = {};
    this.rig.leanAt = Infinity;
    this.rig.leanTarget = .32;
    this.rig.portraitPose = true;
    this.focus = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.lights = new THREE.Group();
    const lamp = (hex, power, x, y, z) => {
      const l = new THREE.DirectionalLight(hex, power);
      l.position.set(x, y, z);
      this.lights.add(l);
    };
    lamp(0xfff1df, 2.5, -4.3, 3.6, 3.9);
    lamp(0xd0e2ff, .47, 3, .8, 2);
    lamp(0xc5e1ff, 2.25, 2, 3.5, -3.2);
    this.scene.add(new THREE.HemisphereLight(0xfffafe, 0xffd9c8, .83), this.lights);

    this.backdrop = uniform(new THREE.Vector4());
    const p = screenUV.sub(this.backdrop.xy).mul(this.backdrop.zw);
    const edge = smoothstep(.08, 1.04, length(p));
    const grain = fract(dot(screenCoordinate, vec2(.06711056, .00583715)).fract().mul(52.982)).sub(.5);
    this.scene.backgroundNode = mix(color(0x8a9da8), color(0x26323e), edge)
      .mul(p.y.mul(.19).add(1)).add(grain.mul(.005));
    const shadow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, color: 0x10171e });
    const ground = uv().sub(.5).mul(2);
    shadow.opacityNode = smoothstep(0, 1, length(ground)).oneMinus().mul(.45)
      .add(smoothstep(0, .35, length(ground.abs().sub(vec2(.19, 0)))).oneMinus().mul(.60));
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, .78), shadow);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.z = .045;
    this.scene.add(this.shadow);

    // On phones the canvas itself has no depth buffer. Borrow the city's existing
    // colour/depth target and present it with a plain copy, with no extra full-size targets.
    this.target = phoneTarget;
    if (phoneTarget) this.copy = new THREE.RenderPipeline(renderer, texture(phoneTarget.texture));
    this.reset();
  }

  reset() {
    this.yaw = this.yawGoal = .0;
    this.pitch = this.pitchGoal = .008;
    this.span = this.spanGoal = PORTRAIT;
  }

  faceForward() {
    // Take the short way back even after several turns.
    this.yawGoal = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2;
  }

  showCut(id) {
    // Reveal cuts tied behind the head. A player who has already turned
    // the model by hand keeps their angle when trying other cuts.
    const tied = id === 'bun' || id === 'ponytail';
    const front = Math.round(this.yawGoal / (Math.PI * 2)) * Math.PI * 2;
    const offset = this.yawGoal - front;
    if (Math.abs(offset) < .16 || Math.abs(offset - 1.13) < .001) {
      this.yawGoal = front + (tied ? 1.13 : 0);
    }
  }

  layout(w, h, box) {
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    this.camera.setViewOffset(w, h, w * .5 - x, h * .5 - y, w, h);
    this.ratio = h / Math.max(1, box.height);
    this.widthRatio = h / Math.max(1, box.width);
    this.backdrop.value.set(x / w, y / h, w / box.height, h / box.height);
    if (this.target) this.target.setSize(this.renderer.domElement.width, this.renderer.domElement.height);
  }

  frame(full) {
    this.spanGoal = full ? FULL : PORTRAIT;
    this.pitchGoal = full ? .064 : .008;
  }

  zoom(factor) {
    this.spanGoal = Math.min(FULL, Math.max(.295, this.spanGoal * factor));
  }

  change(look) {
    const r = resolveLook(look, this.look);
    setAvatarLook(r);
    this.rig.applyLook(rigLook(look));
    setTints(r.accent, r.hair, look.gray);
    wear(this.pieces, r);
    this.fit = headFit(r);
    this.shadow.scale.setScalar(this.rig.s);
  }

  // Render a small portrait from the same rig and lighting as the editor.
  // The caller restores layout and the selected look before presenting this frame.
  portrait(look, canvas) {
    const source = this.renderer.domElement;
    const side = Math.min(source.width, source.height);
    const left = (source.width - side) / 2, top = (source.height - side) / 2;
    const { yaw, pitch, span, yawGoal, pitchGoal, spanGoal } = this;
    this.layout(source.width, source.height, { left, top, width: side, height: side });
    this.change(look);
    this.yawGoal = -.19;
    this.pitchGoal = .026;
    this.spanGoal = .396;
    this.draw(1 / 60, true);
    Object.assign(this, { yaw, pitch, span, yawGoal, pitchGoal, spanGoal });
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, left, top, side, side, 0, 0, canvas.width, canvas.height);
    }
  }

  draw(dt, instant) {
    const { camera, crowd, rig, focus, scene, renderer } = this;
    const gain = instant ? 1 : 1 - Math.exp(-15 * dt);
    this.yaw += (this.yawGoal - this.yaw) * gain;
    this.pitch += (this.pitchGoal - this.pitch) * gain;
    this.span += (this.spanGoal - this.span) * gain;
    rig.update(dt, 0, 0, 0, floor);
    rig.showSmile(.34);
    crowd.begin();
    crowd.add(rig);
    crowd.end();
    place(this.pieces, rig, true);
    rig.headTransform(focus, this.rotation);
    const s = rig.s;
    // Interpolate from eye height to the middle of the body. Use the actual
    // unoccluded rectangle, including after phone rotation or a split view resize.
    const body = Math.max(0, (this.span - PORTRAIT) / (FULL - PORTRAIT));
    // Keep the floor and lens fixed in the full-body view. Height must be
    // visible as a change in stature, not cancelled out by automatic zoom.
    const span = this.span * (s * this.fit * (1 - body) + 1.015 * body);
    const size = span * Math.max(this.ratio, this.widthRatio * (.73 - body * .36));
    const distance = size * .5 / Math.tan(camera.fov * Math.PI / 360);
    const dy = .106 * this.fit - .056 * Math.min(1, Math.max(0, (this.span - .295) / .195));
    focus.y = (focus.y + dy * s) * (1 - body) + .96 * body;
    focus.x *= 1 - body;
    focus.z *= 1 - body;
    this.lights.rotation.y = this.yaw;
    camera.position.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(distance).add(focus);
    camera.lookAt(focus);
    renderer.setMRT(null);
    renderer.setRenderTarget(this.target || null);
    renderer.render(scene, camera);
    if (this.target) {
      renderer.setRenderTarget(null);
      this.copy.render();
    }
  }

  dispose() {
    this.copy?.dispose();
    this.shadow.material.dispose();
    this.shadow.geometry.dispose();
    for (const mesh of this.crowd.meshes) mesh.material.dispose();
    // Body geometry, wardrobe materials and portrait are shared with the player's city rigs.
  }
}
