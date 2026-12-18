// Small, rigid pieces only. Reuse the dog park hardware's vertex-colour
// finish. Each ride needs two meshes, built once on first use.
import { Mesh } from 'three/webgpu';
import { metalwork } from './metalwork.js';

const INK = 0x18232a, EDGE = 0x303d41, TEAL = 0x217979, PIPING = 0x62c1bc;
const ORANGE = 0xec641e, TAPE = 0xede6c8;
const curve = (t,e) => Math.sign(t)*Math.pow(Math.abs(t),e);
function ring(point,n = 20,e = .5) {
  return Array.from({length:n}, (_,i) => {
    const t = i*2*Math.PI/n;
    return point(curve(Math.cos(t),e),curve(Math.sin(t),e));
  });
}

function carrier(b) {
  // +Z is out of the pack, +Y up the rider's back.
  const row = (y,rx,rz,z=.29) => ring((c,s)=>[c*rx,y,z-s*rz]);
  const base = row(-.127,.143,.126), hem = row(-.098,.182,.154);
  const hip = row(-.046,.196,.164), top = row(.223,.209,.181);
  b.cap(base,INK,undefined,true);
  b.skin([base,hem,hip],INK);
  b.skin([hip,row(.122,.196,.177),top],TEAL);
  b.skin([top,row(.236,.21,.182)],PIPING);
  const inner = row(.209,.182,.156);
  b.skin([row(.236,.21,.182),row(.251,.205,.18),row(.257,.193,.166),inner],EDGE);
  b.skin([inner,hem],INK);
  b.cap(hem,INK);
  const pocket = (y,w,d) => row(y,w,d,.467);
  b.skin([pocket(-.062,.117,.018),pocket(-.043,.145,.038),
    pocket(.065,.149,.04),pocket(.092,.147,.033)],0x193f46);
  b.skin([pocket(.092,.147,.033),pocket(.1,.151,.036),pocket(.113,.141,.031),pocket(.119,.137,.003)],INK);
  b.box(.038,.012,.004,0,.104,.505,TAPE);
  for (const s of [-1,1]) {
    // Padded shoulder loops and the narrow lower webbing.
    const loop = (y,z,w=.033) => ring((u,v)=>[s*.132+u*w,y+.009*v,z],8);
    const chest = (y,z) => ring((u,v)=>[s*.132+u*.03,y,z-.012*v],8);
    b.skin([loop(.192,.126),loop(.323,.091),loop(.372,.037),loop(.376,-.041),
      loop(.341,-.098),chest(.253,-.13),chest(.152,-.13)],INK);
    b.rod([s*.132,.152,-.13],[s*.183,-.03,.168],.014,EDGE);
    b.box(.031,.289,.013,s*.158,.082,.443,INK);
    b.box(.041,.041,.026,s*.158,.135,.446,EDGE);
    b.box(.029,.013,.028,s*.158,.143,.45,TAPE);
    b.box(.024,.071,.017,s*.158,.051,.455,0x293437);
    b.rod([s*.199,.16,.206],[s*.199,.151,.369],.006,PIPING);
    b.rod([s*.195,.061,.192],[s*.195,.054,.38],.005,INK);
  }
}

function goggles(b) {
  // Bind-space eye centres. The head transform includes the breed's
  // skull width, wind, glances and the rider's lean.
  b.box(.04,.022,.022,0,.753,.481,INK);
  for (const side of [-1,1]) {
    const lens = (w,h,z) => ring((c,s)=>[side*.055+c*w,.748+s*h+.005*side*c,
      z-.026*side*c-.011*c*c],20,.78);
    const rim = lens(.055,.044,.481);
    b.skin([lens(.052,.041,.451),rim],INK);
    b.skin([rim,lens(.054,.043,.488),lens(.046,.035,.49)],0xdd671f);
    b.skin([lens(.046,.035,.49),lens(.044,.033,.493)],INK);
    const glass = lens(.044,.033,.493);
    for (let i=0; i<glass.length; i++) {
      const a = glass[i], p = glass[(i+1)%glass.length];
      b.cap([a,p,[side*.055,.748,.501]],a[1]>.764 ? 0x326175 : a[1]>.739 ? 0x183244 : 0x0b1723);
    }
    b.rod([side*.055-.018,.765,.498+side*.009],[side*.055+.003,.77,.498],.0019,0xafd0d9);
    b.rod([side*.103,.753,.448],[side*.114,.755,.374],.013,INK);
    b.rod([side*.113,.755,.378],[side*.086,.765,.297],.012,INK);
    b.box(.015,.025,.017,side*.112,.755,.41,0xe77a39);
  }
}

function mat(b) {
  const rim = (y,w,l) => ring((x,z)=>[x*w*(1+.21*z),y,.875-z*l]);
  const lo = rim(.236,.163,.322), top = rim(.35,.181,.339);
  b.skin([lo,rim(.309,.195,.35),rim(.34,.193,.349),top],INK);
  b.cap(top,0x33414a);
  for(const z of [.595,.659,.723,.787,.851,.915,.979,1.043,1.107,1.171]) {
    const w = .16-(z-.61)*.104;
    b.rod([-w,.35,z],[w,.35,z],.0035,0x4d5c60);
  }
}

// Closed-cell flotation vest with a short grab loop and two belly bands.
// The straps run around the rib cage, clear of the legs and collar.
function vest(b) {
  const rib = (z,w,h) => ring((x,y)=>[w*x,.482+y*h,z],18,.85);
  const tail = rib(-.173,.132,.125), mid = rib(-.04,.144,.159);
  const chest = rib(.135,.16,.186), neck = rib(.235,.143,.16);
  b.skin([rib(-.18,.122,.117),tail,mid,chest,neck,rib(.241,.128,.142)],ORANGE);
  for (const [z,w,h] of [[-.118,.145,.151],[.058,.159,.183]]) {
    b.skin([rib(z-.018,w-.003,h-.003),rib(z,w,h),rib(z+.018,w+.003,h+.003)],INK);
    for (const s of [-1,1]) b.box(.019,.04,.046,s*w,.488,z,EDGE);
  }
  for (const side of [-1,1]) {
    b.rod([side*.091,.594,-.11],[side*.109,.624,.134],.009,TAPE);
    b.rod([side*.109,.624,.134],[side*.096,.613,.193],.009,TAPE);
  }
  b.rod([0,.614,-.088],[0,.692,-.046],.011,INK);
  b.rod([0,.692,-.046],[0,.697,.041],.012,INK);
  b.rod([0,.697,.041],[0,.643,.091],.011,INK);
}

// Two webbing bands, a padded saddle and bright risers over the
// shoulder blades. The shrouds meet the two loops on the saddle.
function harness(b) {
  const band = (z,w,h) => ring((x,y)=>[w*x,.485+h*y,z],18,.85);
  for (const [z,w,h] of [[-.092,.144,.155],[.134,.162,.188]]) {
    b.skin([band(z-.026,w-.005,h-.008),band(z-.02,w,h),band(z+.02,w,h),band(z+.026,w-.005,h-.008)],INK);
    for (const s of [-1,1]) b.box(.011,.042,.052,s*w,.49,z,EDGE);
  }
  const row = (y,w,l) => ring((x,z)=>[x*w,y,.017-z*l]);
  const top = row(.708,.087,.11);
  b.skin([row(.58,.12,.15),row(.669,.133,.133),top],TEAL);
  b.cap(top,EDGE);
  for (const s of [-1,1]) {
    b.rod([s*.125,.607,-.101],[s*.084,.71,.017],.014,ORANGE);
    b.rod([s*.084,.71,.017],[s*.133,.628,.142],.014,ORANGE);
    b.box(.024,.023,.038,s*.084,.719,.017,TAPE);
  }
}

export function dogGear(scene,material,mode) {
  function piece(build,name) {
    const b = metalwork();
    build(b);
    const m = new Mesh(b.geometry(),material);
    // The pocket faces out behind the rider. The dog uses chest-forward axes.
    if (build === carrier) m.geometry.rotateY(Math.PI);
    m.name = name;
    m.castShadow = m.receiveShadow = true;
    m.visible = m.matrixAutoUpdate = false;
    scene.add(m);
    return m;
  }
  if (mode === 'helicopter') return { base:piece(harness,'Dog parachute harness'), wear:piece(goggles,'Dog flight goggles') };
  return mode === 'kayak' ? { base:piece(mat,'Kayak pad'), wear:piece(vest,'Dog life jacket') }
    : { base:piece(carrier,'Dog carrier'), wear:piece(goggles,'Dog goggles') };
}
