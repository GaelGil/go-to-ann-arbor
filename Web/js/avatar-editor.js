import { AvatarProfiles, BASE_HEIGHT, DEFAULT_LOOK, LOOK_FIELDS, RANGES, editLook, heightLabel, normalizeLook, sameLook } from './avatar-looks.js';
import { illustration } from './avatar-icons.js';
import { AvatarPreview } from './avatar-preview.js';

const sections = {
  face: [
    ['age', 'Age'], ['skin', 'Skin tone'], ['face', 'Face shape'], ['iris', 'Eye color'],
    ['eyes', 'Eye shape'], ['brows', 'Eyebrows'], ['eyewear', 'Glasses'], ['freckles', 'Freckles']
  ],
  details: [
    ['jaw', 'Jaw width'], ['chin', 'Chin length'], ['cheeks', 'Cheek fullness'], ['eyeSize', 'Eye size'], ['eyeSpacing', 'Eye spacing'],
    ['browHeight', 'Brow height'], ['nose', 'Nose width'], ['noseLength', 'Nose length'], ['bridge', 'Nose projection'],
    ['mouth', 'Mouth width'], ['lips', 'Lip fullness']
  ],
  hair: [
    ['hairStyle', 'Haircut'], ['hairColor', 'Hair color'], ['hairline', 'Hairline height'], ['gray', 'Gray hair'], ['facial', 'Facial hair']
  ],
  body: [
    ['shape', 'Frame'], ['height', 'Height'], ['build', 'Build'],
    ['shoulders', 'Shoulder width'], ['waist', 'Waist'], ['hips', 'Hips']
  ],
  style: [
    ['top', 'Jacket'], ['topColor', 'Jacket color'], ['bottom', 'Pants'], ['shoes', 'Shoes'],
    ['headwear', 'Hat'], ['bag', 'Bag'], ['accent', 'Accessory color']
  ]
};

function format(field, n) {
  if (field === 'height') return heightLabel(n) + ' · ' + Math.round(n * BASE_HEIGHT * 100) + ' cm';
  if (field === 'age') return n + ' years';
  if (field === 'freckles' || field === 'gray') return n + '%';
  return n === 0 ? '0' : n > 0 ? '+' + n : '−' + (-n);
}

// The definitions are internal constants. Stored fields only select an existing option.
function control([field, title], saved) {
  // Existing saves can still wear accessories retired from the main collection.
  const items = LOOK_FIELDS[field]?.filter(o => !o.legacy || saved?.[field] === o.id);
  const id = 'av-' + field;
  const header = `<div class="av-row"><span id="${id}-name">${title}</span><span class="av-value"></span></div>`;
  if (!items) {
    const [min, max, step = 1] = RANGES[field];
    return `<label class="av-field" data-field="${field}">${header}
      <input class="av-range" type="range" min="${min}" max="${max}" step="${step}" aria-labelledby="${id}-name"></label>`;
  }

  const color = items[0].hex !== undefined;
  const cols = field === 'hairStyle' ? 6 : field === 'hairColor' ? 7
    : field === 'headwear' && items.length > 4 ? 3 : items.length;
  const options = items.map(opt => {
    const artwork = illustration(field, opt.id);
    const chip = color ? `<span style="background:#${opt.hex.toString(16).padStart(6, '0')}"></span>` : '';
    return `<button type="button" data-value="${opt.id}" title="${opt.name}" aria-label="${opt.name}">
      ${chip || artwork || opt.name}</button>`;
  });
  return `<div class="av-field" data-field="${field}" role="group" aria-labelledby="${id}-name">${header}
    <div class="av-options${color ? ' av-colors' : ''}" style="--cols: ${cols}">${options.join('')}</div></div>`;
}

function orbit(view, stage, zoom) {
  const points = new Map();
  const distance = () => {
    const [a, b] = points.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  view.onpointerdown = e => {
    if (e.button !== 0 || points.size >= 2) return;
    view.setPointerCapture(e.pointerId);
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  view.onpointermove = e => {
    const p = points.get(e.pointerId);
    if (!p) return;
    if (points.size === 1) {
      stage.yawGoal -= (e.clientX - p.x) * Math.PI * 1.55 / view.clientWidth;
      stage.pitchGoal = Math.max(-.19, Math.min(.42, stage.pitchGoal + (e.clientY - p.y) / view.clientHeight));
      p.x = e.clientX;
      p.y = e.clientY;
    } else {
      const d = distance();
      p.x = e.clientX;
      p.y = e.clientY;
      if (d > 6) zoom(d / Math.max(6, distance()));
    }
  };
  view.onlostpointercapture = view.onpointercancel = view.onpointerup = e => points.delete(e.pointerId);
  view.onwheel = e => {
    e.preventDefault();
    e.stopPropagation();
    zoom(Math.exp(Math.max(-.32, Math.min(.32, e.deltaY * (e.deltaMode ? .04 : .0018)))));
  };
  return points;
}

export function createAvatarEditor({ renderer, phoneTarget, controllerManager, onActive, showNotice }) {
  const el = id => document.getElementById('av-' + id);
  const editor = document.getElementById('avatar-editor');
  const trigger = document.getElementById('btn-avatar');
  const tabs = Object.keys(sections);
  const panels = el('panels'), view = el('viewport');
  const undo = [], redo = [];
  const saves = new AvatarProfiles(), photos = new WeakMap(), portraits = [];
  const name = el('name'), library = el('library'), grid = el('grid'), confirm = el('confirm');
  let draft, selected, returnToPicker, editing, stage, points, resize;
  let pending = false, instant = false;
  controllerManager.applyAvatar(saves.look);

  function refresh() {
    for (const row of panels.querySelectorAll('[data-field]')) {
      const field = row.dataset.field, value = draft[field];
      const output = row.querySelector('.av-value');
      if (RANGES[field]) {
        const input = row.querySelector('input');
        input.value = value;
        input.setAttribute('aria-valuetext', format(field, value));
        const fill = 100 * (value - input.min) / (input.max - input.min);
        const base = input.min < 0 ? 50 : 0;
        input.style.setProperty('--from', Math.min(base, fill) + '%');
        input.style.setProperty('--to', Math.max(base, fill) + '%');
        output.textContent = format(field, value);
      } else {
        const options = row.querySelectorAll('button');
        for (const b of options) b.setAttribute('aria-pressed', b.dataset.value === value);
        output.textContent = LOOK_FIELDS[field].find(o => o.id === value).name;
      }
      row.hidden = (field === 'accent' && draft.headwear === 'none' && draft.bag === 'none')
        || (field === 'hairline' && draft.hairStyle === 'none');
    }
    el('undo').disabled = !undo.length;
    el('redo').disabled = !redo.length;
    pending = true;
  }

  function edit(field, value, drag) {
    if (draft[field] === value) return;
    if (!drag || editing !== field) {
      undo.push({ ...draft });
      if (undo.length > 80) undo.shift();
      redo.length = 0;
    }
    editing = drag ? field : null;
    editLook(draft, field, value);
    if (field === 'hairStyle') stage.showCut(value);
    if (field === 'facial') stage.faceForward();
    refresh();
  }

  function history(from, to) {
    if (!from.length) return;
    editing = null;
    to.push(draft);
    const previous = draft;
    draft = from.pop();
    if (previous.hairStyle !== draft.hairStyle && !el('hair-panel').hidden) stage.showCut(draft.hairStyle);
    refresh();
  }

  function frame(full) {
    stage.frame(full);
    el('portrait').setAttribute('aria-pressed', !full);
    el('full').setAttribute('aria-pressed', full);
  }

  function zoom(factor) {
    stage.zoom(factor);
    const full = stage.spanGoal > 1.22;
    el('portrait').setAttribute('aria-pressed', !full);
    el('full').setAttribute('aria-pressed', full);
  }

  function tab(section) {
    for (const key of tabs) {
      const current = key === section;
      el(key).tabIndex = current ? 0 : -1;
      el(key).setAttribute('aria-selected', current);
      el(key + '-panel').hidden = !current;
    }
    frame(section === 'body' || section === 'style');
    if (section === 'face' || section === 'details') stage.faceForward();
    if (section === 'hair') stage.showCut(draft.hairStyle);
  }

  function customize(index, fromPicker = true) {
    selected = index;
    returnToPicker = fromPicker;
    portraits.length = undo.length = redo.length = 0;
    editing = null;
    const profile = saves.profiles[index];
    draft = normalizeLook(profile?.look);
    name.value = profile?.name ?? '';
    name.placeholder = saves.profiles.length ? saves.nextName() : 'Your name';
    library.hidden = true;
    el('customize').hidden = false;
    // Retired pieces belong only to the save that already wears them.
    panels.innerHTML = tabs.map(key =>
      `<div id="av-${key}-panel" role="tabpanel" aria-labelledby="av-${key}" hidden>${sections[key].map(field => control(field, draft)).join('')}</div>`).join('');
    stage.reset();
    tab('face');
    refresh();
    instant = true;
    if (editor.open) el('face').focus();
  }

  function choose(index) {
    selected = index;
    const profile = saves.profiles[index];
    for (const b of grid.querySelectorAll('[data-profile]')) {
      b.setAttribute('aria-pressed', Number(b.dataset.profile) === index);
    }
    draft = profile?.look ?? DEFAULT_LOOK;
    el('actions').hidden = !profile;
    el('play').firstElementChild.textContent = profile ? 'Play as ' + profile.name : '';
    stage.reset();
    frame(false);
    pending = instant = true;
  }

  function picker(index = saves.active) {
    el('customize').hidden = true;
    library.hidden = false;
    el('location').textContent = !saves.saved ? 'This session only'
      : saves.profiles.length ? 'Saved in this browser' : 'Create an avatar for each player';
    portraits.length = 0;
    const add = el('new');
    grid.replaceChildren(add);
    for (const [i, profile] of saves.profiles.entries()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.profile = i;
      const label = document.createElement('span');
      label.textContent = profile.name;
      b.title = profile.name;
      let picture = photos.get(profile);
      if (!picture) {
        picture = document.createElement('canvas');
        picture.width = picture.height = 208;
        picture.setAttribute('aria-hidden', 'true');
        portraits.push({ profile, picture });
      }
      b.append(picture, label);
      grid.insertBefore(b, add);
    }
    choose(index);
    if (editor.open) focusSelection();
  }

  function focusSelection() {
    const button = grid.querySelector('[aria-pressed="true"]') ?? el('new');
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest' });
  }

  function confirmChange(remove) {
    const profile = saves.profiles[selected];
    const label = name.value.trim() || profile?.name || saves.nextName();
    if (!remove && (name.value.trim() === (profile?.name ?? '') && sameLook(draft, profile?.look ?? DEFAULT_LOOK))) {
      picker(profile ? selected : saves.active);
      return;
    }
    el('question').textContent = remove ? 'Delete ' + profile.name + '?' : 'Save changes to ' + label + '?';
    el('explain').textContent = remove ? 'This removes the saved avatar from this browser. You can’t undo this.'
      : 'Save before choosing another avatar, or discard these edits.';
    el('discard').hidden = remove;
    el('accept').textContent = remove ? 'Delete avatar' : 'Save and continue';
    el('accept').classList.toggle('danger', remove);
    el('accept').onclick = () => {
      dismiss();
      if (remove) saves.remove(selected);
      else saves.save(selected, name.value, draft);
      picker();
    };
    confirm.hidden = false;
    el('stage').inert = el('sheet').inert = true;
    el('back').focus();
  }

  function dismiss() {
    confirm.hidden = true;
    el('stage').inert = el('sheet').inert = false;
    el(library.hidden ? 'avatars' : 'remove').focus();
  }

  function cancel() {
    if (!confirm.hidden) dismiss();
    else if (library.hidden && returnToPicker) picker(selected < 0 ? saves.active : selected);
    else finish();
  }

  function finish() {
    if (!editor.open) return;
    // The studio borrows the player's material and head pieces. Restore the
    // active save even after merely browsing other players' portraits.
    controllerManager.applyAvatar(saves.look);
    portraits.length = 0;
    points.clear();
    resize.disconnect();
    editor.close();
    document.body.classList.remove('avatar-open');
    onActive(false);
    if (!saves.saved) showNotice('Avatar changes are for this session only. Browser storage is unavailable.', 4);
  }

  function prepare() {
    stage = new AvatarPreview(renderer, phoneTarget);
    resize = new ResizeObserver(layout);
    points = orbit(view, stage, zoom);
    el('left').onclick = () => stage.yawGoal -= Math.PI / 4;
    el('right').onclick = () => stage.yawGoal += Math.PI / 4;
    el('full').onclick = () => frame(true);
    el('portrait').onclick = () => { frame(false); stage.faceForward(); };
    el('in').onclick = () => zoom(.78);
    el('out').onclick = () => zoom(1/.78);
    el('undo').onclick = () => history(undo, redo);
    el('redo').onclick = () => history(redo, undo);
    el('cancel').onclick = cancel;
    el('save').onclick = () => {
      saves.save(selected, name.value, draft);
      finish();
    };
    el('avatars').onclick = () => confirmChange(false);
    el('close').onclick = finish;
    el('new').onclick = () => customize(-1);
    el('edit').onclick = () => customize(selected);
    el('play').onclick = () => {
      if (selected !== saves.active || !saves.saved) saves.select(selected);
      finish();
    };
    el('remove').onclick = () => confirmChange(true);
    el('back').onclick = dismiss;
    el('discard').onclick = () => { dismiss(); picker(); };
    grid.onclick = e => {
      const b = e.target.closest('[data-profile]');
      if (b) choose(Number(b.dataset.profile));
    };
    name.onfocus = () => name.select();
    for (const key of tabs) el(key).onclick = () => tab(key);
    panels.onclick = e => {
      const choice = e.target.closest('[data-value]');
      if (choice) edit(choice.closest('[data-field]').dataset.field, choice.dataset.value, false);
    };
    panels.oninput = e => edit(e.target.closest('[data-field]').dataset.field, e.target.valueAsNumber, true);
    panels.onchange = () => { editing = null; };
    editor.oncancel = e => {
      e.preventDefault();
      cancel();
    };
    editor.onkeyup = e => e.stopPropagation();
    editor.onkeydown = e => {
      e.stopPropagation();
      if (e.target === name) {
        if (e.key === 'Enter' && !e.isComposing) el('tabs').querySelector('[aria-selected="true"]').focus();
        return;
      }
      if (!library.hidden || !confirm.hidden) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) history(redo, undo);
        else history(undo, redo);
      } else if (e.target.getAttribute('role') === 'tab') {
        const i = tabs.indexOf(e.target.id.slice(3));
        const key = ({ ArrowLeft: tabs[(i + tabs.length - 1) % tabs.length], ArrowRight: tabs[(i+1) % tabs.length],
          Home: tabs[0], End: tabs.at(-1) })[e.code];
        if (key) {
          e.preventDefault();
          tab(key);
          el(key).focus();
        }
      }
    };
  }

  function layout() {
    if (editor.open) stage.layout(innerWidth, innerHeight, view.getBoundingClientRect());
  }

  trigger.onclick = () => {
    if (editor.open) return;
    if (!stage) prepare();
    if (saves.profiles.length > 1) picker();
    else customize(saves.active, false);
    onActive(true);
    document.body.classList.add('avatar-open');
    editor.showModal();
    if (!library.hidden) focusSelection();
    resize.observe(view);
    layout();
    instant = true;
  };

  return {
    get open() { return editor.open; },
    draw(dt) {
      // One missing thumbnail at a time. The next draw puts the selected
      // model back before the browser presents the frame.
      if (portraits.length) {
        const { profile, picture } = portraits.shift();
        stage.portrait(profile.look, picture);
        photos.set(profile, picture);
        layout();
        pending = true;
      }
      if (pending) stage.change(draft);
      stage.draw(dt, instant);
      pending = instant = false;
    },
    dispose() {
      if (editor.open) {
        if (!confirm.hidden) dismiss();
        finish();
      }
      trigger.onclick = null;
      stage?.dispose();
    }
  };
}
