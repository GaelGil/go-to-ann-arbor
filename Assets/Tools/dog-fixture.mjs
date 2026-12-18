// Real actors on a flat surface without generating the whole city.
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { PersonRig } = await import('../../Web/js/pedestrians.js');
const { PlayerDog } = await import('../../Web/js/player-dog.js');

export const v = (x,y,z) => new THREE.Vector3(x,y,z);
export function setup() {
  const scene = new THREE.Group();
  const p = { type:'person', position:v(), mesh:new THREE.Group(), shadow:new THREE.Mesh(),
    rig:new PersonRig(), heading:0, speed:0, crowd:{begin(){},add(){},end(){}}, grounded:true };
  const car = { type:'car', position:v(20,0,30), mesh:new THREE.Group(), chassisPivot:new THREE.Group(),
    heading:0, speed:0, boxW:.94, boxL:2.4, leftEmpty:true };
  car.mesh.add(car.chassisPivot);
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    activeMode:'person', _pressedCodes:new Set(), scene, entities:{person:p,car}, keys:{forward:0,backward:0,left:0,right:0,boost:0,up:0},
    getGroundHeight:()=>0, personFloor:()=>0, nearColliders:()=>[], groundShadow(){}, _personStanding:new Set()
  });
  const traffic = { dogs:{}, peds:[], dogService:{vehicles:[],edges:[]}, laneFree:()=>true, inView:()=>false };
  const notices = [];
  const dog = new PlayerDog({ scene, cm, traffic, camera:{resetForTeleport(){}},
    notice:(...a)=>notices.push(a), sound(){}, select:mode=>cm.setMode(mode),
    animals:{}, findScent:()=>null });
  return { dog, cm, p, car, notices };
}
