// Stand-ins for the Lamp import map and canvas for the offline checks.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const web = new URL('../../Web/', import.meta.url);
globalThis.fetch = async address => {
  const url = new URL(address, web);
  if (!url.href.startsWith(web.href)) throw new Error('Only bundled data is available offline');
  return new Response(readFileSync(url));
};
const lamp = `import { readFileSync } from 'node:fs';
export default {};
export const asset = path => readFileSync(new URL(path, ${JSON.stringify(web.href)}));
export const random = () => .5;
export const input = () => ({ kind: 'keyboard' });
export function rumble() {} export function texture() {} export function sound() {} export function save() {}
export const hot = () => ({ data: {}, keep: (key, make) => make(), dispose() {}, accept() {} });
export function log() {} export function load() {}
// Let terrain.js run the same in-process fallback as a failed drape worker.
export async function work() { throw new Error('No workers in offline-scene'); }`;
registerHooks({
  resolve(name, context, next) {
    if (name.endsWith('/lamp-game.js') || name.endsWith('/lamp-device.js')) {
      return { url: 'data:text/javascript,' + encodeURIComponent(lamp), shortCircuit: true };
    }
    const path = name === 'three' || name === 'three/webgpu' ? 'three-fork/three.webgpu.js'
      : name === 'three/tsl' ? 'three-fork/three.tsl.js' : name.startsWith('three/addons/') ? name : null;
    return path ? { url: new URL(path, web).href, shortCircuit: true } : next(name, context);
  }
});

// Procedural texture painters need a canvas. No browser is needed for the geometry or shader checks.
export const noop = () => {};
const gradient = () => ({ addColorStop: noop });
const context = new Proxy({ createLinearGradient: gradient, createRadialGradient: gradient,
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
  measureText: text => ({ width: 6 * text.length }) }, { get: (o, k) => o[k] ?? noop });
globalThis.window = globalThis;
globalThis.Path2D = class { moveTo() {} lineTo() {} };
globalThis.document = { createElement: () => ({ getContext: () => context }) };
// Most offline geometry tools exercise the Ann Arbor source package; city
// checks that need another world set this explicitly after importing us.
globalThis.location = { search: '?world=ann-arbor&season=12-15&tier=full' };
