// node Assets/Tools/check-avatar.mjs (Node 22.15+). The avatar creator's looks on the real rigs, material and head
// pieces, offline: saved and edited looks on the person, cyclist and kayak rigs and through JSON, seed -1 keeping
// every other person as they were, feet on the ground and seated hands on their grips at the shortest and tallest
// heights, head pieces under helmets and hidden rigs, and no new shader programs, textures or materials per change.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { PersonRig, PersonCrowd, PERSON_BONES, AVATAR_SEED, AVATAR_FACE_SEED, avatarLook, setAvatarLook, buildPersonGeometry, createPersonMaterial } =
  await import('../../Web/js/pedestrians.js');
const L = await import('../../Web/js/avatar-looks.js');
const A = await import('../../Web/js/avatar-accessories.js');
const { BODY_SPECS } = await import('../../Web/js/cars.js');
const { outfitCar, driverMaterials } = await import('../../Web/js/cockpit.js');
const { motoRiderPose } = await import('../../Web/js/motorcycles.js');
globalThis.__menorahWatch?.unref();

const near = (a, b, e, what) => assert.ok(Math.abs(a - b) <= e, `${what}: ${a} vs ${b}`);
const INFO = 34 * 4; // the look vec4 at the end of a rig's pose (STRIDE - 1)

// A manager with the player's three rigs and their head pieces, as controllers.js makes them
function player() {
  const scene = new THREE.Group();
  const rig = () => new PersonRig(L.PLAYER_LOOK);
  const cm = Object.create(ThirdPersonControllerManager.prototype);
  cm.scene = scene;
  cm.entities = {
    person: { rig: rig(), avatar: A.makeAccessories(scene, 'person', 1) },
    cyclist: { riderRig: rig(), avatar: A.makeAccessories(scene, 'cyclist', 1) },
    kayak: { paddlerRig: rig(), avatar: A.makeAccessories(scene, 'kayak', 1) }
  };
  const rigs = () => [cm.entities.person.rig, cm.entities.cyclist.riderRig, cm.entities.kayak.paddlerRig];
  return { cm, scene, rigs };
}

const looks = Array.from({ length: 32 }, (_, i) => L.normalizeLook({
  ...Object.fromEntries(Object.entries(L.LOOK_FIELDS).map(([key, items]) => [key, items[i % items.length].id])),
  height: i % 2 ? .81 : 1.06, age: 8 + i * 2, nose: i - 13, eyeSpacing: i, gray: i * 3, hips: i - 15, freckles: 50
}));

// 1. Round trips, including actual first-version fields and partially corrupted data
{
  assert.ok(!('PRESETS' in L));
  const { cm, rigs } = player();
  // Default is the player exactly as before: PLAYER_LOOK, no override, nothing worn
  cm.applyAvatar(null);
  for (const r of rigs()) {
    assert.deepEqual([...r.pose.slice(INFO, INFO + 4)].map((v) => +v.toFixed(5)), [4.2, 0, 1.02, 0.18]);
    assert.equal(r.s, 1);
    assert.equal(r.female, 0);
  }
  assert.equal(L.isCustom(null), false);
  assert.equal(L.isCustom(L.DEFAULT_LOOK), true);
  assert.deepEqual(L.rigLook(null), { ...L.PLAYER_LOOK, female: false });

  const storage = new Map();
  const store = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) };
  for (const [i, look] of [L.DEFAULT_LOOK, ...looks].entries()) {
    const note = 'look ' + i;
    cm.applyAvatar(look);
    const want = L.rigLook(look);
    for (const r of rigs()) {
      assert.equal(r.seed, want.seed, note);
      assert.equal(r.pose[INFO], Math.fround(want.seed), note);
      assert.equal(r.pose[INFO + 1] % 2, want.female ? 1 : 0, note);
      near(r.pose[INFO + 2], want.girth, 1e-6, note + ' girth');
      near(r.pose[INFO + 3], want.hair, 1e-6, note + ' hair');
      assert.equal(r.s, want.scale);
      assert.equal(r.bind, new PersonRig({ female: want.female }).bind, note + ' bind');
    }
    {
      assert.equal(want.seed, AVATAR_SEED);
      const r = L.resolveLook(look);
      assert.equal(avatarLook.top.value.getHex(), new THREE.Color().setHex(r.top).getHex());
      assert.deepEqual(avatarLook.cut.value.toArray(), [r.bald, r.tailored, r.hood, r.quilt]);
      assert.deepEqual(avatarLook.wear.value.toArray(), [r.maizeBlue, r.sneaker, r.hasPack, r.stubble]);
      // worn by every rig's set
      for (const set of [cm.entities.person.avatar, cm.entities.cyclist.avatar, cm.entities.kayak.avatar]) {
        assert.equal(set.worn.headwear, r.headwear === 'none' ? null : r.headwear);
        assert.equal(set.worn.eyes, r.eyewear === 'none' ? null : r.eyewear);
        assert.equal(set.worn.hair, r.hairAddOn === 'none' ? null : r.hairAddOn);
      }
    }
    assert.ok(L.saveLook(look, store));
    assert.ok(L.sameLook(L.loadLook(store), look), note + ' round trip');
  }
  const old = { height: .77, shape: 'narrow', hairStyle: 'wavy', hairColor: 'lavender', headwear: 'catEars',
    top: 'hoodie', topColor: 'rose', bottom: 'denim', shoes: 'white', bag: 'backpack', accent: 'teal' };
  storage.set(L.AVATAR_KEY, JSON.stringify({ v: 1, look: old }));
  assert.deepEqual(L.loadLook(store), { ...L.DEFAULT_LOOK, ...old });
  assert.equal(L.heightLabel(L.HEIGHT_MIN), `4'5"`);
  assert.equal(L.heightLabel(L.HEIGHT_MAX), `6'3"`);
  assert.equal(L.resolveLook({ shoes: 'chestnut' }).sneaker, 0);
  assert.equal(L.resolveLook({ shoes: 'maize' }).sneaker, 1);
  assert.equal(L.growth(8), .78);
  assert.equal(L.growth(65), 1);
  const draft = L.normalizeLook(null);
  L.editLook(draft, 'age', 8);
  assert.equal(draft.height, L.growth(8));
  L.editLook(draft, 'height', L.growth(12));
  L.editLook(draft, 'gray', L.graying(50));
  L.editLook(draft, 'age', 12);
  L.saveLook(draft, store);
  const resumed = L.loadLook(store);
  L.editLook(resumed, 'age', 50);
  L.editLook(resumed, 'age', 72);
  assert.equal(resumed.height, L.growth(12), 'keep chosen height when crossing the same suggested value');
  assert.equal(resumed.gray, L.graying(50), 'keep chosen gray amount through age changes');
  assert.deepEqual(L.normalizeLook({ ...old, age: 190, nose: NaN, gray: -1, iris: 'constructor' }),
    { ...L.DEFAULT_LOOK, ...old, age: 85 });
  // stale or broken saves fall back without throwing
  storage.set(L.AVATAR_KEY, '{not json');
  assert.equal(L.loadLook(store), null);
  storage.set(L.AVATAR_KEY, JSON.stringify({ v: 1, look: { skin: 'plaid', height: 9, headwear: 'cap' } }));
  const stale = L.loadLook(store);
  assert.equal(stale.skin, L.DEFAULT_LOOK.skin);
  assert.equal(stale.height, L.HEIGHT_MAX);
  assert.equal(stale.headwear, 'cap');
  L.saveLook(null, store);
  assert.equal(storage.has(L.AVATAR_KEY), false);
  const full = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(L.saveLook(old, full), false);
  assert.equal(L.loadLook(full), null);

  // The first save stays put on upgrade and new players get independent slots.
  for (const v of [1, 2]) {
    const original = JSON.stringify({ v, look: old });
    storage.set(L.AVATAR_KEY, original);
    const family = new L.AvatarProfiles(store);
    assert.equal(storage.get(L.AVATAR_KEY), original, 'opening the editor preserves the original save');
    assert.equal(family.active, 0);
    assert.deepEqual(family.profiles[0], { name: 'Player 1', look: L.normalizeLook(old) });
    const draft = { ...looks[0] };
    assert.ok(family.save(-1, '  Alex   J. ', draft));
    draft.hairStyle = 'different';
    assert.ok(family.save(-1, '', looks[1]));
    assert.ok(family.select(1));
    const copy = new L.AvatarProfiles(store);
    assert.deepEqual(copy.profiles.map(p => p.name), ['Player 1', 'Alex J.', 'Player 3']);
    assert.deepEqual(copy.look, looks[0]);
    assert.deepEqual(JSON.parse(storage.get(L.AVATAR_KEY)).look, copy.look);
    assert.ok(copy.save(1, 'Riley', looks[2]));
    assert.deepEqual(copy.profiles[0].look, L.normalizeLook(old));
    assert.deepEqual(copy.profiles[2].look, looks[1]);
    assert.equal(copy.select(-1), false);
    assert.equal(copy.remove(9), false);
    assert.ok(copy.remove(0));
    assert.equal(copy.active, 0);
    assert.deepEqual(L.loadLook(store), looks[2]);
    assert.ok(copy.remove(0));
    assert.deepEqual(L.loadLook(store), looks[1]);
    assert.ok(copy.remove(0));
    assert.equal(copy.active, -1);
    assert.equal(copy.look, null);
    assert.equal(storage.has(L.AVATAR_KEY), false);
  }
  const guest = new L.AvatarProfiles(full);
  assert.equal(guest.save(-1, 'Sam', looks[3]), false);
  assert.equal(guest.saved, false);
  assert.equal(guest.save(-1, 'Sam', looks[4]), false);
  guest.select(0);
  assert.deepEqual(guest.look, looks[3], 'even without storage, same-name players have independent slots');
  storage.set(L.AVATAR_KEY, JSON.stringify({ v: 3, active: 2, profiles: [
    { name: 'A', look: looks[0] }, null, { name: 'B', look: looks[1] }, { look: 'broken' }
  ] }));
  const recovered = new L.AvatarProfiles(store);
  assert.deepEqual(recovered.profiles.map(p => p.name), ['A', 'B']);
  assert.deepEqual(recovered.look, looks[1], 'a corrupt sibling does not change the active player');
}

// 2. Seed -1 alone wears the uniforms: no NPC, rider, shop or bus person, nor the Animal Control officer, has a seed
// that low. Every PersonRig the town makes takes a seed of i * k + c from positive numbers.
{
  const isCustom = (seed) => (seed <= AVATAR_SEED + 0.5 ? 1 : 0); // the material's step(info.x, -0.5)
  assert.equal(isCustom(-1), 1);
  assert.equal(isCustom(0), 0); // the crowd's warm-up zeros
  assert.equal(isCustom(0.437), 0); // the officer (dog-control.js)
  assert.equal(isCustom(L.PLAYER_LOOK.seed), 0);
  assert.equal(AVATAR_FACE_SEED, L.PLAYER_LOOK.seed);
  const web = new URL('../../Web/js/', import.meta.url);
  for (const f of readdirSync(web).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(new URL(f, web), 'utf8');
    for (const m of src.matchAll(/new PersonRig\(\{\s*seed:\s*([^,}]+)/g)) assert.ok(!/^\s*-/.test(m[1]), `${f}: a negative seed ${m[1]}`);
  }
  const officer = readFileSync(new URL('dog-control.js', web), 'utf8').match(/officer = new PersonRig\(\{ seed: ([\d.]+)/);
  assert.equal(Number(officer[1]), 0.437);
}

// 3. Feet on the ground at the shortest and tallest, standing and walking; hands on their grips seated
{
  const ground = () => 0;
  const at = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const scale of [L.HEIGHT_MIN, L.HEIGHT_MAX]) {
    const rig = new PersonRig(L.PLAYER_LOOK);
    rig.update(1 / 60, 0, 0, 0, ground);
    rig.applyLook({ ...L.rigLook({ ...L.DEFAULT_LOOK, height: scale, headwear: 'cap' }) });
    assert.equal(rig.placed, false, 'a new height stands them again');
    let z = 0;
    for (let i = 0; i < 240; i++) rig.update(1 / 60, 0, 0, 0, ground);
    for (const bone of [PERSON_BONES.FOOT_L, PERSON_BONES.FOOT_R]) {
      rig.boneTransform(bone, at, q);
      near(at.y, 0.08 * scale, 0.012, `standing ankle at ${scale}`);
    }
    let lowest = Infinity, highest = -Infinity;
    for (let i = 0; i < 300; i++) {
      z += 1.3 / 60;
      rig.update(1 / 60, 0, z, 0, ground);
      for (const bone of [PERSON_BONES.TOE_L, PERSON_BONES.TOE_R]) {
        rig.boneTransform(bone, at, q);
        lowest = Math.min(lowest, at.y);
      }
      rig.boneTransform(PERSON_BONES.FOOT_L, at, q);
      highest = Math.max(highest, at.y);
    }
    assert.ok(lowest > -0.01 && lowest < 0.04, `walking toes reach the ground at ${scale}: ${lowest}`);
    assert.ok(highest < 0.3 * scale + 0.08, `a walking foot stays low at ${scale}`);
    // the head joint scales with them (what the head pieces sit on)
    rig.headTransform(at, q);
    near(rig.pose[2 * 8 + 7], scale, 1e-6, 'head scale');
  }

  // where a fitted rig's hand is: at its forearm's end, its grip 7 cm (scaled) on along the palm
  const handGap = (rig, i) => {
    const grip = (15 + i) * 8, fore = (4 + 2 * i) * 8, a = rig.pose;
    if (!(a[grip + 7] > 0)) return 0;
    const qf = new THREE.Quaternion(a[fore], a[fore + 1], a[fore + 2], a[fore + 3]);
    const side = i ? -1 : 1, j = rig.bind[4 + 2 * i];
    const wrist = new THREE.Vector3(j.x + side * Math.sin(0.14) * 0.255, j.y - Math.cos(0.14) * 0.255, j.z)
      .applyQuaternion(qf).multiplyScalar(a[fore + 7]).add(new THREE.Vector3(a[fore + 4], a[fore + 5], a[fore + 6]));
    const qg = new THREE.Quaternion(a[grip], a[grip + 1], a[grip + 2], a[grip + 3]);
    const palm = new THREE.Vector3(0, 0.07 * rig.s, 0).applyQuaternion(qg).add(new THREE.Vector3(a[grip + 4], a[grip + 5], a[grip + 6]));
    return wrist.distanceTo(palm);
  };
  const pelvis = (rig) => rig.boneTransform(PERSON_BONES.PELVIS, new THREE.Vector3(), new THREE.Quaternion());
  const materials = driverMaterials();
  for (const shape of ['narrow', 'classic']) for (const scale of [L.HEIGHT_MIN, 0.86, 1, L.HEIGHT_MAX]) {
    const look = L.rigLook({ ...L.DEFAULT_LOOK, height: scale, shape, bag: 'backpack' });
    // at the wheel of a sedan and a pickup
    for (const name of ['sedan', 'pickup']) {
      const pivot = new THREE.Group();
      const cp = outfitCar(pivot, BODY_SPECS[name], materials);
      cp.update({ steerAngle: 0.2, speed: 4 }, 0.1, true);
      const rig = new PersonRig();
      rig.applyLook(look);
      rig.perch(cp.seat, cp.driver());
      for (let i = 0; i < 2; i++) assert.ok(handGap(rig, i) < 0.01, `${name} hand ${i} off the forearm at ${scale}: ${handGap(rig, i)}`);
      const seat = cp.seat.getWorldPosition(new THREE.Vector3());
      assert.ok(pelvis(rig).distanceTo(seat) < 0.75, `${name} hips left the seat at ${scale}`);
      if (scale >= 1) {
        const ref = new PersonRig({ ...L.PLAYER_LOOK, scale, female: look.female });
        ref.perch(cp.seat, cp.driver());
        near(pelvis(rig).distanceTo(pelvis(ref)), 0, 1e-6, 'a tall driver sits as before');
      }
    }
    // on a scooter and a sport bike's saddle
    for (const kind of ['scooter', 'sportbike']) {
      const root = new THREE.Group();
      const rig = new PersonRig();
      rig.applyLook(look);
      rig.perch(root, motoRiderPose(kind));
      for (let i = 0; i < 2; i++) assert.ok(handGap(rig, i) < 0.01, `${kind} hand ${i} at ${scale}`);
    }
    // the player's road bike: on the saddle, hands at the bars
    {
      const frame = new THREE.Group();
      const bike = { seat: new THREE.Vector3(0, 0.98, -0.28), bars: new THREE.Vector3(0, 0.98, 0.4), gripHalf: 0.22, bracket: new THREE.Vector3(0, 0.34, -0.145), crankLength: 0.17 };
      const rig = new PersonRig();
      rig.applyLook(look);
      rig.ride(frame, 0.4, bike);
      for (let i = 0; i < 2; i++) assert.ok(handGap(rig, i) < 0.01, `bike hand ${i} at ${scale}`);
      const p = pelvis(rig);
      assert.ok(Math.abs(p.z - (bike.seat.z + 0.03)) < 0.11 && p.y > bike.seat.y, `bike hips at ${scale}`);
    }
    // in the kayak, hands on the shaft
    {
      const root = new THREE.Group();
      const hands = [new THREE.Vector3(0.36, 0.55, 0.2), new THREE.Vector3(-0.36, 0.55, 0.2)];
      const rig = new PersonRig();
      rig.applyLook(look);
      rig.paddle(root, new THREE.Vector3(0, 0.02, -0.14), hands, 0.2, false, true);
      for (let i = 0; i < 2; i++) assert.ok(handGap(rig, i) < 0.01, `kayak hand ${i} at ${scale}`);
      // the shaft within the short paddler's reach once they've slid forward
      const grip = new THREE.Vector3(rig.pose[15 * 8 + 4], rig.pose[15 * 8 + 5], rig.pose[15 * 8 + 6]);
      assert.ok(grip.distanceTo(hands[0]) < 0.06, `kayak grip short of the shaft at ${scale}: ${grip.distanceTo(hands[0])}`);
    }
  }
}

// 4. Head pieces: under a helmet only the glasses, none on a hidden rig or from inside the head, scaled with the rig
{
  const scene = new THREE.Group();
  const set = A.makeAccessories(scene, 'test', 7);
  A.wear(set, L.resolveLook({ headwear: 'cap', hairStyle: 'ponytail', eyewear: 'round' }));
  const rig = new PersonRig();
  rig.applyLook(L.rigLook({ ...L.DEFAULT_LOOK, height: 0.8 }));
  rig.update(1 / 60, 0, 0, 0, () => 0);
  A.place(set, rig, true);
  assert.deepEqual([set.headwear.visible, set.hair.visible, set.eyes.visible], [true, true, true]);
  near(set.headwear.scale.x / 0.8, 1, 1e-6, 'cap scales with the skull');
  // a cap or beanie presses the hair flat under it (style.w), so its crown isn't buried in a full head of hair
  for (const [id, flat] of [['none', 0], ['cap', 1], ['beanie', 1], ['catEars', 0.6]]) {
    assert.equal(L.resolveLook({ ...looks[0], headwear: id }).flat, flat, id + ' flat');
  }
  const head = new THREE.Vector3(), q = new THREE.Quaternion();
  rig.headTransform(head, q);
  assert.ok(set.eyes.position.distanceTo(head) < 1e-6, 'pieces sit on the head joint');
  A.place(set, rig, true, false); // a helmet on
  assert.deepEqual([set.headwear.visible, set.hair.visible, set.eyes.visible], [false, false, true]);
  A.place(set, rig, false); // hidden, or the view from inside the head
  assert.deepEqual([set.headwear.visible, set.hair.visible, set.eyes.visible], [false, false, false]);
  const empty = new PersonRig(); // never posed: its head's scale is 0
  empty.pose.fill(0);
  A.place(set, empty, true);
  assert.equal(set.headwear.visible || set.eyes.visible, false);
  A.wear(set, { headwear: 'none', hairAddOn: 'none', eyewear: 'none' });
  A.place(set, rig, true);
  assert.deepEqual([set.headwear.visible, set.hair.visible, set.eyes.visible], [false, false, false]);
  A.hideAccessories(set);
  // a run of the code after takes the set a previous run left away
  assert.equal(scene.children.filter((c) => c.name.startsWith('PlayerAvatar-test-')).length, 3, 'one mesh per piece worn');
  A.makeAccessories(scene, 'test', 8);
  assert.equal(scene.children.filter((c) => c.name.startsWith('PlayerAvatar-test-')).length, 0);
  // controllers.js passes the helmets and the inside view on every path that places them
  const src = readFileSync(new URL('../../Web/js/controllers.js', import.meta.url), 'utf8');
  assert.ok(src.includes('placeAccessories(p.avatar, p.rig, !this.viewInside, !h.isMesh)'));
  assert.ok(src.includes("placeAccessories(b.avatar, b.riderRig, !(this.viewInside && this.activeMode === 'cyclist'), !b.helmet.visible)"));
  assert.ok(src.includes('!helmet?.visible && !thrown'));
  assert.equal((src.match(/hideAccessories\(/g) || []).length, 4);
  // every piece builds, from the two shared materials, with no textures
  for (const id of ['catEars', 'cap', 'beanie', 'headband', 'crown', 'round', 'shades', 'frames', 'ponytail', 'puffs', 'bun']) {
    const kind = ['round', 'shades', 'frames'].includes(id) ? 'eyewear' : ['ponytail', 'puffs', 'bun'].includes(id) ? 'hairAddOn' : 'headwear';
    A.wear(set, { headwear: 'none', hairAddOn: 'none', eyewear: 'none', [kind]: id });
    const m = set[kind === 'eyewear' ? 'eyes' : kind === 'hairAddOn' ? 'hair' : 'headwear'];
    assert.ok(A.ACCESSORY_MATERIALS.includes(m.material), id);
    const g = m.geometry, n = g.attributes.position.count;
    assert.ok(n > 30 && g.attributes.color.itemSize === 3 && !g.attributes.uv, id);
    assert.ok(g.attributes.position.array.every(Number.isFinite), id + ' has a bad vertex');
    if (id === 'frames' || id === 'ponytail') {
      // Closed tubes must point outwards for lighting and back-face culling.
      const pos = g.attributes.position, a = new THREE.Vector3(), b = a.clone(), c = a.clone();
      let volume = 0;
      for (let i = 0; i < n; i += 3) {
        a.fromBufferAttribute(pos, i);
        b.fromBufferAttribute(pos, i + 1);
        c.fromBufferAttribute(pos, i + 2);
        volume += a.dot(b.cross(c));
      }
      assert.ok(volume > 0, id + ' is inside out');
    }
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.y < 0.3 && g.boundingBox.min.y > -0.12, `${id} sits on the head (${g.boundingBox.min.y}..${g.boundingBox.max.y})`);
  }
  for (const m of A.ACCESSORY_MATERIALS) {
    assert.equal(m.vertexColors, true);
    for (const v of Object.values(m)) assert.ok(!v?.isTexture);
  }
  // From underneath, the returned edge must meet the skull all the way
  // around. A bare shell and a separate floating band leave sky visible.
  for (const headwear of ['cap', 'beanie']) {
    for (const [age, shape] of [[8, 'narrow'], [35, 'classic'], [85, 'narrow']]) {
      A.wear(set, L.resolveLook({ headwear, age, shape, eyewear: 'frames' }));
      A.place(set, rig, true);
      near(set.headwear.scale.x, set.eyes.scale.x, 1e-6, 'headgear fit');
      assert.ok(set.headwear.position.distanceTo(head) < 1e-6);
    }
    const g = set.headwear.geometry;
    const mesh = new THREE.Mesh(g, set.headwear.material);
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    for (let i = 0; i < 36; ++i) {
      const a = 2 * Math.PI * (i + .31) / 36;
      ray.ray.origin.set(.09 * Math.sin(a), 0, .101 * Math.cos(a));
      assert.ok(ray.intersectObject(mesh).length, headwear + ' has a gap at ' + i);
    }
    // Even the bill, button and underside change with Accessory color.
    for (const accent of [0xff0000, 0x0000ff]) {
      A.setTints(accent, 0x00ff00);
      const c = g.attributes.color;
      for (let i = 0; i < c.count; ++i) {
        assert.equal(c.getY(i), 0);
        assert.ok(accent === 0xff0000 ? c.getX(i) > 0 && c.getZ(i) === 0 : c.getZ(i) > 0 && c.getX(i) === 0);
      }
    }
  }
  // glasses at the eyes: about 1.627 m up, the bridge about 95 mm ahead of the head's axis
  A.wear(set, { headwear: 'none', hairAddOn: 'none', eyewear: 'round' });
  const eyes = set.eyes.geometry;
  eyes.computeBoundingBox();
  near(eyes.boundingBox.max.z + -0.012, 0.099, 0.008, 'lens plane');
  near((eyes.boundingBox.max.y + eyes.boundingBox.min.y) / 2 + 1.52, 1.62, 0.02, 'eye line');
}

// 5. No new programs, textures or materials per change, and nothing allocated per frame
{
  for (const forceWebGL of [true, false]) {
    const renderer = new THREE.WebGPURenderer({ forceWebGL, canvas: { width: 64, height: 64, style: {} } });
    renderer.hasFeature = () => false;
    renderer._bindings = { getSharedBindGroup: (group) => group };
    renderer.hasCompatibility = () => true;
    renderer.backend.renderer = renderer;
    const Builder = forceWebGL ? THREE.GLSLNodeBuilder : THREE.WGSLNodeBuilder;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const build = (mesh) => {
      const b = new Builder(mesh, renderer);
      b.scene = scene;
      b.camera = camera;
      b.material = b.context.material = mesh.material;
      b.build();
      return b.vertexShader + '\n//--\n' + b.fragmentShader;
    };
    // the crowd's near and far materials read the uniforms; an edit changes values only, not either program
    const crowd = new PersonCrowd(4);
    const [nearMesh, , farMesh] = crowd.meshes;
    const [playerMesh] = new PersonCrowd(1, { player: true, farDistance: Infinity }).meshes;
    const before = [build(nearMesh), build(farMesh), build(playerMesh)];
    assert.ok(before[2].includes('avatarShape') && before[2].includes('avatarNormal'));
    assert.ok(!before[0].includes('avatarShape'));
    for (const src of before) {
      for (const name of ['avatar_skin', 'avatar_top', 'avatar_cut', 'avatar_wear', 'avatar_style', 'avatar_pack']) assert.ok(src.includes(name), `${name} in both paths`);
    }
    setAvatarLook(L.resolveLook(looks[0]));
    setAvatarLook(L.resolveLook(looks[2]));
    assert.deepEqual([build(nearMesh), build(farMesh), build(playerMesh)], before, 'a new look made a new program');
    // the head pieces' materials make the same program as the town's plain vertex-coloured standard materials
    const geo = new THREE.BoxGeometry().toNonIndexed();
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
    const town = build(new THREE.Mesh(geo, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.62 })));
    for (const m of A.ACCESSORY_MATERIALS) assert.equal(build(new THREE.Mesh(geo, m)), town, m.name + ' made a program of its own');
  }

  // changing the look over and over makes no textures and no materials, and no more geometry than the pieces
  const { cm, scene } = player();
  const texture0 = new THREE.Texture().id, material0 = new THREE.Material().id;
  // every piece on once: each rig's set then holds its one mesh per piece, and no edit after adds another
  for (const id of ['catEars', 'cap', 'beanie', 'headband', 'crown']) cm.applyAvatar(L.normalizeLook({ ...L.DEFAULT_LOOK, headwear: id, eyewear: id === 'cap' ? 'shades' : 'round', hairStyle: id === 'cap' ? 'ponytail' : 'puffs' }));
  cm.applyAvatar({ hairStyle: 'bun', eyewear: 'frames' });
  const meshes0 = scene.children.length;
  assert.equal(scene.children.filter((c) => c.name.startsWith('PlayerAvatar-')).length, 3 * 11, 'one mesh per piece per rig');
  for (let k = 0; k < 3; k++) for (const look of looks) cm.applyAvatar(L.isCustom(look) ? L.normalizeLook(look) : null);
  assert.equal(new THREE.Texture().id, texture0 + 1, 'an edit made a texture');
  assert.equal(new THREE.Material().id, material0 + 1, 'an edit made a material');
  assert.equal(scene.children.length, meshes0, 'an edit added meshes');
  const geometries = new Set(scene.children.map((m) => m.geometry));
  assert.ok(geometries.size === 11, 'one geometry per piece, shared by the rigs');

  // what runs every frame: placing the pieces and framing the preview, written without `new`, literals or closures
  const bodies = [A.place.toString(), (await import('../../Web/js/avatar-preview.js')).AvatarPreview.prototype.draw.toString()];
  for (const body of bodies) {
    assert.ok(!/\bnew\b|=>|\[\s*\]|\{\s*[a-z]+:/.test(body.replace(/^[^{]*\{/, '')), 'per-frame allocation in ' + body.slice(0, 40));
  }
  const rig = new PersonRig();
  rig.update(1 / 60, 0, 0, 0, () => 0);
  const set = cm.entities.person.avatar;
  A.wear(set, { headwear: 'beanie', hairAddOn: 'puffs', eyewear: 'shades' });
  const pos = set.headwear.position, quat = set.headwear.quaternion;
  A.place(set, rig, true);
  assert.equal(set.headwear.position, pos);
  assert.equal(set.headwear.quaternion, quat);
}

// 6. An edit has to reach the actual vertices, including a driver created after
// the edit. Keep the same buffers and leave unrelated parts and the crowd alone.
{
  const npc = buildPersonGeometry(1);
  const apply = fields => setAvatarLook(L.resolveLook(fields));
  const walking = buildPersonGeometry(1, false, true);
  apply({ age: 68, face: 'heart', hairStyle: 'ringlets' });
  const driving = buildPersonGeometry(1, true, true);
  assert.ok(!npc.attributes.avatarShape && !npc.attributes.avatarNormal);
  const part = (geo, first, last = first) => {
    const { skin, avatarShape } = geo.attributes;
    const values = [];
    for (let i = 0; i < skin.count; ++i) {
      if (skin.getW(i) < first || skin.getW(i) > last) continue;
      values.push(avatarShape.getX(i), avatarShape.getY(i), avatarShape.getZ(i));
    }
    assert.ok(values.length);
    return new Float32Array(values);
  };
  assert.deepEqual(part(walking, 5, 7), part(driving, 5, 7));
  apply({});
  const { avatarShape: shape, avatarNormal: normal } = walking.attributes;
  const neutral = shape.array.slice(), head = part(walking, 5), torso = part(walking, 0);
  const grips = part(driving, 4);
  const version = shape.version;
  apply({ skin: 'fair', hairColor: 'blonde', freckles: 71, iris: 'hazel', brows: 'thick' });
  assert.equal(shape.version, version, 'pigment alone changed the geometry');
  const faceVersion = normal.version;
  for (const f of ['waist', 'hips', 'shoulders']) {
    apply({ [f]: 44 });
    assert.notDeepEqual(part(walking, 0), torso, f);
    assert.deepEqual(part(walking, 5), head);
    assert.deepEqual(part(driving, 4), grips);
  }
  assert.equal(normal.version, faceVersion, 'body edits recomputed face normals');
  for (const f of ['jaw', 'chin', 'cheeks', 'nose', 'noseLength', 'bridge', 'browHeight', 'eyeSpacing', 'mouth', 'lips']) {
    apply({ [f]: 36 });
    assert.notDeepEqual(part(walking, 5), head, f);
    assert.deepEqual(part(walking, 0), torso);
  }
  apply({});
  // The iris uses the original texture coordinates. Track its real surface
  // at both lids as well as its normal, including under a full child's cheek.
  const { position, skin } = walking.attributes;
  const irises = [];
  for (let i = 0; i < position.count; ++i) {
    if (skin.getW(i) === 5 && position.getZ(i) > .06 && Math.abs(Math.abs(position.getX(i)) - .0316) < .001
      && Math.abs(position.getY(i) - 1.6275) < .0067) irises.push(i);
  }
  assert.ok(irises.length >= 10);
  for (const face of L.FACES) for (const age of [8, 13, 36, 85]) for (const shift of [-50, 0, 50]) {
    apply({ face: face.id, shape: age < 12 ? 'narrow' : 'classic', age,
      eyeSpacing: shift, cheeks: shift, browHeight: -shift, bridge: -shift });
    const depth = irises.map(i => shape.getZ(i));
    assert.ok(Math.max(...depth) - Math.min(...depth) < .0016, 'iris tilts from one lid to the other');
    for (const i of irises) assert.ok(normal.getZ(i) > .91, 'iris should face forward in three-quarter views');
  }
  apply({});
  const scalp = part(walking, 6);
  apply({ hairStyle: 'ringlets', headwear: 'cap' });
  const tucked = part(walking, 7);
  apply({ hairStyle: 'ringlets', headwear: 'beanie' });
  assert.notDeepEqual(part(walking, 7), tucked, 'long hair follows the lower edge of each hat');
  apply({});
  apply({ hairline: 40 });
  assert.notDeepEqual(part(walking, 6), scalp, 'raised hairline');
  assert.deepEqual(part(walking, 5), head, 'hairline changes the scalp only');
  // The locks sit farther back over the hood, then farther still over the pack.
  const fall = look => {
    apply({ hairStyle: 'straight', ...look });
    assert.deepEqual(part(walking, 7), part(driving, 7));
    const vertices = part(walking, 7);
    let back = 0;
    for (let i = 2; i < vertices.length; i += 3) back = Math.min(back, vertices[i]);
    return back;
  };
  const bare = fall({}), hood = fall({ top: 'hoodie' }), pack = fall({ top: 'hoodie', bag: 'backpack' });
  assert.ok(hood < bare - .02 && pack < hood - .025, 'long hair must clear the hood and backpack');
  assert.equal(fall({}), bare, 'removing the outer layers restores the drape');
  function unique(field, first, last, styles) {
    const previous = [];
    for (const { id } of styles) {
      apply({ [field]: id });
      const vertices = part(walking, first, last);
      for (const other of previous) assert.notDeepEqual(vertices, other, id + ' duplicates another silhouette');
      previous.push(vertices);
    }
  }
  unique('face', 5, 5, L.FACES);
  unique('hairStyle', 6, 7, L.HAIR_STYLES.filter(h => !h.addOn && !h.bald));
  for (const [i, hair] of L.HAIR_STYLES.entries()) {
    for (const sign of [1, -1]) {
      const delta = 50 * sign;
      apply({ age: sign < 0 ? 8 : 85, shape: sign < 0 ? 'narrow' : 'classic', hairStyle: hair.id,
        face: L.FACES[i % L.FACES.length].id, headwear: sign < 0 ? 'beanie' : 'none',
        jaw: delta, chin: delta, cheeks: delta, nose: delta, noseLength: delta, bridge: delta,
        browHeight: delta, hairline: delta, lips: delta, eyeSpacing: delta,
        waist: delta, hips: delta, shoulders: delta, build: sign < 0 ? 'slim' : 'full' });
      assert.ok(shape.array.every(Number.isFinite) && normal.array.every(Number.isFinite), hair.id);
      assert.deepEqual(part(walking, 5, 7), part(driving, 5, 7));
      assert.deepEqual(part(driving, 4), grips);
    }
  }
  apply({});
  assert.equal(walking.attributes.avatarShape, shape);
  assert.equal(walking.attributes.avatarNormal, normal);
  assert.deepEqual(shape.array, neutral, 'edits accumulated when returning to the same face');
}

console.log('avatar: ok');
