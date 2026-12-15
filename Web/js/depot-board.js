import * as THREE from 'three/webgpu';
import { localTime } from './theride.js';
import { stationGeometry, signs, X, Z } from './depot-site.js';

// Follow the simulation's service calendar, including the last schedule
// repeating on its normal weekdays once the bundled feed expires.
export function runsOn(trip, now, last) {
  const [, , , , , days, from, to] = trip;
  return days[now.weekday] === '1' && (now.date > last ? to === last : now.date >= from && now.date <= to);
}
function clock(sec) {
  return (Math.floor(sec / 3600) % 12 || 12) + ':' + String(Math.floor(sec / 60) % 60).padStart(2, '0')
    + (sec < 43200 ? ' AM' : ' PM');
}
function draw(c, t, now) {
  const today = t.timetable.filter(row => runsOn(row, now, t.lastDay)).sort((a, b) => a[4] - b[4]);
  const next = today.findIndex(row => row[4] > now.sec);
  const text = (s, x, y, size, col, weight = 'bold') => {
    c.font = weight + ' ' + size + 'px Arial';
    c.fillStyle = col;
    c.fillText(s, x, y);
  };
  const white = '#f8fbff', gold = '#ffcd62', blue = '#a9d3f5';
  c.fillStyle = '#0a1926'; c.fillRect(0, 0, 768, 432);
  c.fillStyle = '#164977'; c.fillRect(0, 0, 768, 77);
  c.fillStyle = gold; c.fillRect(0, 74, 768, 3);
  text('Departures', 22, 52, 42, white);
  text('ANN ARBOR', 294, 49, 20, blue);
  text(clock(now.sec), 586, 50, 32, white);
  for (const [x, s] of [[22, 'TIME'], [223, 'TRAIN'], [344, 'TO'], [619, 'TRACK']]) text(s, x, 111, 20, blue);
  for (let i = 0; i < Math.min(today.length, 6); i++) {
    const [number, , destination, , dep] = today[i];
    const line = 125 + i * 50, upcoming = dep > now.sec;
    c.fillStyle = i === next ? '#174250' : (i & 1) ? '#102538' : '#0c1c2c';
    c.fillRect(0, line, 768, 49);
    if (i === next) { c.fillStyle = gold; c.fillRect(0, line, 6, 49); }
    const ink = upcoming ? white : '#7794a9';
    text(clock(dep), 22, line + 36, 31, upcoming ? gold : ink);
    text(number, 222, line + 35, 29, ink, 'normal');
    text(destination, 344, line + 36, 32, ink);
    text('1', 645, line + 35, 30, ink);
  }
}

// Both faces use one live texture. Only repaint when the player can see
// the clock change. Never claim boarding status for a player-driven run.
export function departureBoard(group, train) {
  const canvas = document.createElement('canvas');
  canvas.width = 768; canvas.height = 432;
  const ctx = canvas.getContext('2d'), map = new THREE.CanvasTexture(canvas);
  map.name = 'Depot departures';
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 2;
  const points = [], uv = [];
  for (const [x, y, z, dir] of signs) {
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      points.push(x + dir * (u - .5) * 2.08, y + (v - .5) * 1.17, z);
      uv.push(u, v);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(stationGeometry(geo), new THREE.MeshBasicNodeMaterial({ map, toneMapped: false }));
  mesh.name = 'DepartureBoard';
  mesh.userData.cullDistance = 105;
  group.add(mesh);
  let minute = -1;
  return near => {
    if (!near || Math.abs(near.x - X) > 130 || Math.abs(near.z - Z) > 130) return;
    const stamp = Date.now(), m = Math.floor(stamp / 60000);
    if (m === minute) return;
    minute = m;
    draw(ctx, train, localTime(stamp));
    map.needsUpdate = true;
  };
}
