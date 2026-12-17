// A common bind pose for the dogs, facing +Z. Lofted sections keep
// the brisket low, the waist tucked up and the head narrower behind
// the jaw. The far shape keeps the same silhouette and joint positions.
import * as THREE from 'three/webgpu';
import { BODY, HEAD, JAW, EAR, TAIL, LEG, EYES, legs } from './dog-stride.js';

const tau = 2 * Math.PI, sides = [1, -1], max = Math.max, min = Math.min;
const ink = (hex, rough = .53) => {
  const { r, g, b } = new THREE.Color(hex);
  return { rgb: [r, g, b, rough] };
};
const fur = (base, bib = 0, back = 0, soft = 1) => ({ mix: [base, bib, back, 0], soft });
const hair = fur(1), ear = fur(.38, 0, .48);
const piping = ink(0x52514c,.63);
const leather = { mix: [0, 0, 0, 1], rgb: [0, 0, 0, .45] };
const steel = ink(0xaeb4ab, .26), gold = ink(0xb88847, .34);
const lip = ink(0x20161a, .56), tongue = ink(0xbe606d, .44);
const liner = ink(0x211a19,.42), darkIris = ink(0x361f15,.29);
const walnut = ink(0x432714,.25), irisLight = ink(0xb7956c,.26);
const nose = ink(0x242225, .41), nostril = ink(0x0c0a0a, .67);
const iris = ink(0x633b22, .26), pupil = ink(0x0b0b0d, .19), glint = ink(0xefeae0, .12);
const bind = (a, b = a, w = 0) => [a, b, w];
const body = bind(BODY), head = bind(HEAD), jaw = bind(JAW), eyes = bind(EYES);
const unit = n => max(0, min(1, n));
const empty = [0, 0, 0, 0], matte = [0, 0, 0, .89];
const lerp = (a, b, r) => a + (b - a) * r;

export function dogModel(family, fine = true) {
  const curly = family === 'curly', pointed = family === 'pointed';
  const pos = [], skin = [], mask = [], surface = [], flow = [], index = [], seams = [];
  // A sweep is a sequence of horizontal or vertical sections.
  // Sections may share a skin blend or specify one along the ring.
  const level = n => fine ? n : max(5, Math.round(n * .49));
  function loft(vertical, n, rows, joint, finish, fuzz = 0, caps = true, shape = null) {
    const first = pos.length / 3, stride = n + 1;
    // Unwrap the coat along each section. An integral number of
    // repeats closes the ring, without a mirrored stripe down the back.
    const wraps = max(1, Math.round(tau * 4.21 * max(...rows.map(row => (row[3] + row[4]) * .5))));
    const distance = new Float32Array(n + 1);
    let j = 0;
    for (const [x, y, z, rx, h, bone = joint, f = finish, slope = 0] of rows) {
      const firstInRow = first + j * stride;
      seams.push(firstInRow);
      seams.push(firstInRow + n);
      for (let k = 0; k <= n; k++) {
        const i = k % n, t = tau * i / n, c = Math.cos(t), s = Math.sin(t);
        const tuft = fine ? fuzz * (Math.cos(5.31 * i + j * 4.78) * .59 + Math.cos(i * 2.11 - j * 3.3) * .41) : 0;
        const r = h * (1 + tuft) * s;
        let u = x + rx * (1 + tuft) * c;
        let v = vertical ? y + slope * r : y + r;
        let w = vertical ? z - r : z + slope * r;
        if (shape) [u,v,w] = shape(u,v,w,c,s,j);
        const paint = typeof f === 'function' ? f(c, s, u, v, w) : f;
        const b = typeof bone === 'function' ? bone(c, s, u, v, w) : bone;
        pos.push(u, v, w);
        // The joint identifiers, blend and fur response fit in four
        // normalized bytes. Leave room for softer curls above 1.
        skin.push(b[0],b[1],Math.round(b[2]*255),Math.round((paint.soft ?? 0)*160));
        mask.push(...(paint.mix ?? empty));
        surface.push(...(paint.rgb ?? matte));
        if (j) {
          const id = firstInRow + k - stride, l = id * 3;
          distance[k] += Math.hypot(u - pos[l], v - pos[l + 1], w - pos[l + 2]);
          if (k < n) index.push(id, id + 1, id + stride, id + 1, id + stride + 1, id + stride);
        }
        if (fine) flow.push(Math.round(k*wraps/n*8192), Math.round((distance[k]*4.17 + first%41*.0163)*8192));
      }
      j++;
    }
    if (!caps) return;
    const last = first + (rows.length - 1) * stride;
    for (let i = 1; i < n - 1; i++) index.push(first, first + i + 1, first + i, last, last + i, last + i + 1);
  }

  function oval(x, y, z, rx, ry, rz, bone, paint, n = 8, steps = 5, slope = 0, fuzz = 0) {
    const rows = [];
    for (let i = 0; i <= steps; i++) {
      const f = Math.PI * (i / steps - .5) * .95;
      const r = Math.cos(f), d = Math.sin(f);
      rows.push([x, y + ry * d, z + d * slope, rx * r, rz * r]);
    }
    loft(true, n, rows, bone, paint, fuzz);
  }

  // Give the independently moving neck, body and upper legs the
  // same coat pattern in bind space. Narrow the bib at the breast.
  function mantle(c, s, x, y, z) {
    const chest = unit((z - .101) * 5.7);
    const bib = .938 * unit((.473 - y + .36 * z - Math.abs(x) * (.53 + .464 * chest)) * 12);
    const saddle = min(1 - bib, .917 * unit((y - .429 - z * .238 - .07 * chest) * 8.55));
    const tint = min(1.094, .817 + (y - .389) * 1.09 + .047 * Math.cos(z * 23));
    return fur(tint * (1 - bib - saddle), bib, saddle);
  }

  const blends = [];
  function torso() {
    const fluff = curly ? 1.155 : 1, frizz = curly ? .103 : .019;
    loft(false, level(20), [
      [0, .485, -.32, .022, .032],
      [0, .479, -.298, .073, .077],
      [0, .476, -.245, .122, .115],
      [0, .483, -.194, .126, .121],
      [0, .492, -.113, .099, .108],
      [0, .487, -.058, .096, .111],
      [0, .475, .015, .11, .135],
      [0, .467, .091, .121, .15],
      [0, .474, .168, .134, .157],
      [0, .484, .226, .121, .145],
      [0, .498, .289, .093, .114],
      [0, .517, .323, .055, .066],
      [0, .524, .342, .023, .022]
    ].map(([x, y, z, rx, ry]) => [x, y, z, rx * fluff, ry * fluff]), body, mantle, frizz);
    const neck = (c, s, x, y, z) => {
      const m = mantle(c, s, x, y, z);
      const t = unit((y - .591 + .27 * (z - .3)) * 12);
      const bib = min(.81, unit((.701 - y + (z - .338) * .73) * 10));
      const tint = [.789 - .743 * bib, .758 * bib, .077];
      for (let i = 0; i < 3; i++) m.mix[i] = lerp(m.mix[i], tint[i], t);
      return m;
    };
    loft(true, level(16), [
      [0, .423, .203, .079, .089],
      [0, .493, .218, .122 * fluff, .133],
      [0, .542, .223, .119 * fluff, .123],
      [0, .578, .233, .113 * fluff, .122, bind(BODY, HEAD, .04)],
      [0, .618, .255, .107, .121, bind(BODY, HEAD, .12)],
      [0, .662, .292, .091, .116, bind(BODY, HEAD, .47)],
      [0, .704, .321, .09, .111, bind(BODY, HEAD, .92)],
      [0, .738, .351, .064, .078, head],
      [0, .754, .36, .041, .054, head]
    ], body, neck, frizz);
    blends.push([0, pos.length / 3]);
    // The brass ring sits at the nape. A leather band slopes down
    // toward the chest with a keeper and a small enamel licence.
    const band = (y, z, w, pad, paint) => loft(true, level(20), [
      [0, y - w, z - w * .63, .111 + pad, .095 + pad, body, paint, .607],
      [0, y + w, z + w * .63, .104 + pad, .094 + pad, body, paint, .624]
    ], body, paint, 0, false);
    band(.633, .274, .017, .0005, leather);
    if (!fine) return;
    band(.62, .266, .0012, .004, piping);
    band(.646, .282, .0012, .002, piping);
    for (const side of sides) {
      oval(side * .107, .634, .264, .0056, .021, .013, body, gold, 7, 3, .012);
      oval(side * .101, .612, .296, .004, .004, .004, body, steel, 6, 3);
    }
    oval(0, .571, .367, .009, .019, .009, body, steel, 7, 4);
    oval(0, .547, .369, .024, .025, .005, body, gold, 10, 6);
    oval(0, .546, .374, .0175, .0185, .002, body, ink(0x81dbd7, .31), 8, 5);
    oval(0, .697, .192, .008, .013, .014, body, steel, 7, 4);
  }

  // Round, dark irises are set into the plane of the face. A raised
  // upper lid shades the cornea. Keep the outer corners relaxed even
  // viewed from above, where the curvature of the head foreshortens them.
  function eye(side) {
    const x = side*(curly ? .056 : pointed ? .053 : .052), y = .742, z = curly ? .459 : .4575;
    const crease = bind(HEAD,EYES,.26), rim = bind(HEAD,EYES,.87);
    const fold = (c,s) => s > 0 ? fur(.62,.037,.246) : fur(.53,.189,.106);
    const edge = (c,s) => s > 0 ? fur(.17,.02,.067) : fur(.26,.086,.081);
    const amber = (c,s) => s > .24 ? darkIris : s < -.17 ? iris : walnut;
    const rows = [
      [x,y,z-.025,.044,.036,head,fold],
      [x,y,z-.006,.032,.025,head,fold],
      [x,y,z+.002,.021,.015,crease,edge],
      [x,y,z+.003,.0185,.0126,rim,liner]
    ];
    if (fine) rows.push(
      [x,y,z+.003,.0165,.0119,eyes,darkIris],
      [x,y,z+.004,.0146,.0117,eyes,amber],
      [x,y,z+.0053,.0126,.0117,eyes,amber],
      [x,y,z+.006,.011,.0106,eyes,amber]
    );
    rows.push([x,y,z+.0066,.0107,.0101,eyes,pupil],[x,y,z+.0073,.004,.004,eyes,pupil]);
    loft(false, fine ? 20 : 10, rows, head, liner, 0, true, (u,v,w,c,s,j) => {
      const outer = (u-x)*side;
      const tilt = j<5 ? (pointed ? -.029 : -.102) : 0;
      return [u-side*.00132*unit((j-4)*.27),y+(v-y)*(j<7 ? (s<0 ? .863 : .981)*(1-.192*c*c) : 1)+tilt*outer,
        w - .536*outer - 4.6*outer*outer - .438*(v-y) + (j <= 2 ? .004*s : 0)];
    });
    if (fine) {
      oval(x-.004,y+.005,z+.0064+.0023*side,.00253,.00185,.00165,eyes,glint,8,4,-.0007);
      oval(x+.0048,y-.0053,z+.0094-.002*side,.00122,.00091,.00083,eyes,irisLight,6,3);
    }
  }

  function muzzle(noseZ) {
    const muzzleWidth = curly ? 1.14 : pointed ? .9 : 1;
    // The nose tucks into the bridge. A flat saddle, flared wings and a
    // small central groove catch the light separately from the hair.
    loft(false,level(22),[
      [0,.707,noseZ-.029,.023,.014],
      [0,.707,noseZ-.008,.038,.023],
      [0,.706,noseZ+.009,.037,.022],
      [0,.706,noseZ+.019,.033,.021],
      [0,.705,noseZ+.023,.026,.016],
      [0,.705,noseZ+.024,.014,.008]
    ],head,nose,0,true,(x,y,z,c,s) => {
      const fold = Math.exp(-x*x*49000)*unit(.28-s);
      return [x*(.908+.166*s),y-.0017*unit(-s)**3,z+.004*s-.002*fold-2.33*x*x];
    });
    if (!fine) return;
    for (const sign of sides) {
      const x = .0162*sign;
      loft(false,12,[
        [x,.707,noseZ+.015,.0148,.012],
        [x,.707,noseZ+.024,.012,.0094],
        [x,.707,noseZ+.025,.0094,.007,head,nostril],
        [x,.707,noseZ+.0245,.0058,.004,head,nostril]
      ],head,nose,0,true,(u,v,w,c,s) => {
        const wing = (u-x)*sign;
        return [u, v + wing*(.22-34*wing), w-.227*wing+.0011*s];
      });
      const dapple = fur(.097,.017,.038,0);
      for (let i = 0; i < 8; i++) {
        const z = .495+(i%4)*.012, y = .687 - Math.floor(i/4)*.011-.002*Math.sin(i*2);
        const x = .0694 - (z-.495)*.103 - .0025*((i%4)/3)**3 + (i>=4?.0021:0);
        oval(sign*x*muzzleWidth,y,z,.00121,.0009,.00164,head,dapple,5,2);
      }
    }
  }

  function mouth(end) {
    // The lip is largely hidden under the flews. The inside of the
    // cheeks spans the hinge so there's no daylight through the smile.
    const chin = fur(.46,.387);
    loft(false,level(16),[
      [0,.669,.425,.063,.012],[0,.659,.448,.08,.012],[0,.65,.473,.075,.01],
      [0,.644,.494,.071,.011],[0,.637,end-.04,.061,.01],
      [0,.634,end-.018,.052,.009],[0,.636,end-.003,.037,.009],[0,.644,end+.005,.013,.008]
    ],head,lip,0,true,(x,y,z,c,s) => [x*(pointed?.9:1),y+.005*(1-Math.abs(c)),z]);
    loft(false,level(14),[
      [0,.664,.378,.067,.042],[0,.649,.411,.076,.04],[0,.638,.45,.068,.037],[0,.628,.478,.058,.029],
      [0,.626,.499,.051,.024],[0,.622,end-.036,.044,.02],
      [0,.624,end-.017,.039,.017],[0,.626,end-.005,.028,.014],[0,.628,end-.001,.011,.008]
    ],jaw,chin);
    loft(false,level(14),[
      [0,.658,.41,.057,.014],[0,.653,.444,.07,.014],[0,.642,.473,.062,.013],
      [0,.637,.501,.053,.012],[0,.634,end-.034,.046,.012],[0,.635,end-.01,.039,.01],
      [0,.635,end-.002,.019,.008]
    ],jaw,lip);
    if (!fine) return;
    loft(false,12,[
      [0,.653,.413,.062,.03],[0,.652,.444,.074,.034],[0,.647,.471,.062,.029],
      [0,.644,.495,.049,.021],[0,.639,.523,.031,.012]
    ],bind(HEAD,JAW,.54),ink(0x26131b,.78));
    const root = ink(0x883b47,.56), tip = ink(0xcf757b,.37);
    loft(false,16,[
      [0,.644,.45,.031,.01,jaw,root],[0,.645,.496,.042,.013,jaw,root],
      [0,.65,end-.04,.036,.012],[0,.653,end-.013,.036,.011],
      [0,.653,end+.009,.034,.0095],[0,.647,end+.024,.031,.009,jaw,tip],
      [0,.637,end+.034,.023,.007,jaw,tip],[0,.634,end+.038,.011,.004,jaw,tip]
    ],jaw,tongue,0,true,(x,y,z,c,s) => [x,y-.0046*unit(s)*Math.exp(-x*x*11800),z]);
  }

  function pinna(side) {
    const ix = EAR+(side<0 ? 1 : 0), flap = bind(ix), base = bind(HEAD,ix,.3);
    if (pointed) {
      // Concave pinna with a fine pale helix and a folded dark base.
      const inner = (c,s) => s < -.49 ? (s < -.81 ? fur(.122,.049,.057) : fur(.29,.11,.09)) :
        s < -.1 ? fur(.34,.47,.04) : ear;
      loft(true,level(18),[
        [side*.083,.74,.344,.038,.046,head],
        [side*.087,.774,.354,.045,.054,base],
        [side*.092,.807,.349,.042,.048,bind(HEAD,ix,.79),inner],
        [side*.097,.84,.342,.035,.039,flap,inner],
        [side*.101,.873,.333,.026,.028,flap,inner],
        [side*.104,.907,.327,.013,.016,flap,inner],
        [side*.105,.923,.327,.004,.005,flap]
      ],flap,ear,.027,true,(x,y,z,c,s) => [x,y,z-.035*unit(-s)**4*unit((y-.765)*24)*unit((.919-y)*24)]);
      return;
    }
    const l = curly ? 1.16 : 1;
    const fold = (c,s) => c*side < -.5 ? fur(.24,.046,.155) : s < -.52 ? fur(.59,.007,.35) : ear;
    // A travelling fold runs down from the top, thinning to a soft tip.
    loft(true,level(16),[
      [side*.133,.791-.192*l,.385,.005,.008],
      [side*.134,.791-.181*l,.382,.011*l,.029],
      [side*.139,.791-.158*l,.374,.016*l,.046],
      [side*.142,.791-.122*l,.368,.018*l,.059],
      [side*.138,.708,.364,.019*l,.064],
      [side*.131,.745,.358,.021*l,.064,bind(HEAD,ix,.88)],
      [side*.119,.778,.353,.026*l,.057,bind(HEAD,ix,.56)],
      [side*.101,.798,.346,.028,.049,base],
      [side*.083,.804,.338,.019,.03,head]
    ],flap,fold,curly?.125:.014,true,(x,y,z,c,s) => {
      const roll = Math.sin(s*3.8+(y-.694)*11);
      const h = unit((.799-y)*22);
      return [x + side*h*(.014*roll-.007*s*s), y + .018*s*h,z + .009*c*side];
    });
  }

  function face() {
    const end = curly ? .564 : pointed ? .59 : .574;
    // Carry a single surface from the occiput to the nose. The stop
    // falls away between the eyes. The cheeks narrow into the bridge and
    // the upper lips hang a little lower either side of the jaw.
    const width = curly ? 1.068 : pointed ? .969 : 1;
    const pad = curly ? 1.127 : pointed ? .884 : 1;
    const coat = (c,s,x,y,z) => {
      const bridge = unit((z-.422)*16);
      const chin = unit((.687-y)*19);
      const brow = unit((y-.736+x*x*3.1)*13);
      const blaze = pointed ? unit(.965 - Math.abs(x)*23+(z-.426)*6) : 0;
      const bib = max(chin*.82,blaze);
      const crown = min(brow*(1-bridge),1-bib);
      const socket = Math.hypot(Math.abs(x)-.052,y-.742,z-.462);
      const light = (.94+.05*s-.106*bridge)*(1-.53*unit((.044-socket)*39));
      return fur((1-bib-crown)*light,bib*light,crown*light);
    };
    loft(false,level(32),[
      [0,.708,.24,.035,.046],
      [0,.711,.265,.069,.077],
      [0,.716,.299,.098,.094],
      [0,.72,.33,.112,.102],
      [0,.718,.362,.117,.105],
      [0,.716,.386,.115,.103],
      [0,.714,.405,.109,.097],
      [0,.712,.423,.104,.09],
      [0,.708,.44,.098,.083],
      [0,.707,.453,.089,.071],
      [0,.701,.463,.081,.061],
      [0,.697,.474,.074,.05],
      [0,.694,.487,.069,.046],
      [0,.691,.509,.065,.045],
      [0,.689,end-.044,.062,.044],
      [0,.685,end-.022,.059,.045],
      [0,.684,end-.006,.05,.043],
      [0,.685,end+.005,.036,.036],
      [0,.687,end+.011,.021,.026],
      [0,.69,end+.012,.006,.012]
    ],head,coat,curly?.026:.004,true,(x,y,z,c,s) => {
      const ax = Math.abs(x), bridge = unit((z-.428)*15);
      const orbit = Math.exp(-((ax-.051)**2*1490+(y-.742)**2*2260))*unit((z-.401)*19);
      const stop = Math.exp(-x*x*1150-((z-.464)**2*2750))*unit(s*3);
      const tip = unit((z-.466)*12), low = unit(-s*2.2)*bridge;
      const groove = Math.exp(-x*x*4300)*tip;
      return [x*lerp(width,pad,bridge)*(1+.10*low-.035*orbit),
        y-.007*stop-.005*orbit+low*(.006*groove-.012*Math.abs(c))-.002*s*groove,
        z-.012*orbit-.004*groove];
    });
    muzzle(end);
    mouth(end);
    for (const side of sides) {
      eye(side);
      pinna(side);
    }
    if (curly) {
      // Break up the outline at the crown, under the ears, and on the
      // moustache. Each lock grows into the coat at its base.
      const curl = (c,s,x,y,z) => fur(.81+.14*s,.064,.035,1.28);
      oval(0,.81,.342,.112,.06,.106,head,curl,level(20),fine?8:4,.004,.136);
      for (const side of sides) {
        oval(.05*side,.674,.503,.034,.042,.057,head,curl,level(11),5,-.009,.149);
        if (!fine) continue;
        for (let j=0; j<7; j++) {
          const t = j*1.29+side*.38;
          const x = side*(.02+.061*(j%4)/3), y = .79+.032*Math.sin(t)**2;
          const z = .407+.011*Math.cos(t)-.049*(j>3);
          oval(x,y,z,.037,.034+.01*Math.cos(t),.04,head,curl,8,4,.009,.23);
        }
      }
    }
  }

  function limb(i) {
    const j = LEG + i * 4, [root, knee, ankle, tip] = legs[i];
    const thigh = bind(j), calf = bind(j + 1), wrist = bind(j + 2), paw = bind(j + 3);
    const front = i < 2, wool = curly ? 1.24 : 1;
    const elbow = bind(j, j + 1, .49), hock = bind(j + 1, j + 2, .432);
    const toe = bind(j + 2, j + 3, .76), shoulder = bind(BODY, j, .49);
    const shin = fur(.794, .13), sock = fur(.64, .288), toeCap = fur(.455, .423);
    const join = (a, b, t, w, d, m, rgb, gap = 0) =>
      [lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t) + gap, w, d, m, rgb];
    const first = pos.length / 3;
    // Broad haunches and tapered forelegs. Closely spaced sections
    // on either side of each joint carry progressively more weight.
    loft(true, level(12), [
      [tip.x, .021, tip.z, .024 * wool, .03, paw, toeCap],
      [tip.x, .045, tip.z, .036 * wool, .035, toe, sock],
      join(tip, ankle, .49, .024 * wool, .027 * wool, wrist, sock),
      join(tip, ankle, .84, .026 * wool, .03 * wool, bind(j + 1, j + 2, .899), shin),
      [ankle.x, ankle.y, ankle.z, .028 * wool, .032 * wool, hock, shin, front ? .18 : -.21],
      join(ankle, knee, .16, .026 * wool, (front ? .029 : .04)*wool, bind(j + 1, j + 2, .138), shin),
      join(ankle, knee, .55, .029 * wool, (front ? .036 : .061) * wool, calf, shin, front ? 0 : -.006),
      join(ankle, knee, .84, .038 * wool, front ? .046 : .071, bind(j, j + 1, .81), hair, front ? 0 : -.018),
      [knee.x, knee.y, knee.z-(front ? 0 : .024), (front ? .041 : .047) * wool, front ? .054 : .074, elbow, hair, front ? -.132 : .24],
      join(knee, root, .2, front ? .047 : .055, front ? .067 : .089, bind(j, j + 1, .204), hair, front ? .01 : -.014),
      join(knee, root, .43, front ? .052 : .066, front ? .086 : .114, thigh, mantle, front ? .009 : -.004),
      join(knee, root, .73, front ? .048 : .062, front ? .082 : .108, bind(BODY, j, .71), mantle),
      [root.x, root.y, root.z, front ? .044 : .055, front ? .079 : .099, shoulder, mantle],
      [root.x * .68, root.y + .055, root.z, .04, .066, bind(BODY, j, .113), mantle],
      [root.x * .59, root.y + .089, root.z, .024, .034, body, mantle]
    ], thigh, hair, curly ? .12 : .014);
    blends.push([first, pos.length / 3]);
    oval(tip.x, .033, tip.z + .018, .045, .033, .061, paw, sock, level(10), 5);
    if (curly) oval(ankle.x, ankle.y + .015, ankle.z, .042, .047, .046, hock, shin, level(11), 5, 0, .185);
    if (fine) for (let k = -1; k <= 1; k++) {
      const x = tip.x + .0235 * k, z = tip.z + .058 - Math.abs(k) * .006;
      oval(x, .0223, z, .017, .021, .03, paw, toeCap, 7, 4);
      oval(x, .012, z + .026, .006, .006, .009, paw, ink(0x392d27, .61), 6, 3, -.004);
    }
  }

  // A snug webbing band and a short back strap for the black Lab.
  // Its vertices collapse inside the body on the other hounds.
  function harness() {
    const trim = ink(0x444748,.7), strap = ink(0x191c20,.67);
    loft(false,level(24),[
      [0,.479,.009,.11,.136,body,trim],
      [0,.479,.011,.115,.143,body,strap],
      [0,.475,.016,.117,.145,body,strap],
      [0,.472,.044,.122,.151,body,strap],
      [0,.472,.047,.122,.152,body,trim],
      [0,.472,.049,.116,.143,body,trim]
    ],body,strap,0,false,(x,y,z,c,s) => [x,y,z+.017*s]);
    if (!fine) return;
    loft(false,10,[
      [0,.611,.033,.017,.005],[0,.62,.056,.02,.008],[0,.626,.114,.02,.008],
      [0,.633,.152,.019,.009],[0,.668,.18,.018,.009]
    ],body,strap);
    for (const side of sides) {
      oval(.118*side,.5,.031,.008,.026,.027,body,trim,8,4);
      oval(.119*side,.5,.031,.009,.018,.018,body,strap,8,4);
    }
  }

  function brush() {
    const rows = [];
    for (let i = 0; i <= 13; i++) {
      const t = 1 - i / 13, j = min(3, Math.floor(4 * t));
      const id = TAIL + j, weight = t * 4 - j;
      const skin = weight > .5 ? bind(id, min(id + 1, TAIL + 3), weight - .5)
        : bind(id, max(id - 1, TAIL), .5 - weight);
      const width = (.045 - .036 * t) * (pointed || curly ? 1 + .82 * Math.sin(t * Math.PI) : 1);
      const plume = (c, s) => s < -.2 || t > .83 ? fur(.46, .482) : fur(.474, 0, .391);
      rows.push([0, .547, -.266 - t * .412, width, width * (pointed ? 1.28 : 1.04), skin, plume]);
    }
    loft(false, level(10), rows, body, hair, curly ? .129 : .051);
    if (curly) oval(0, .547, -.63, .057, .055, .071, bind(TAIL + 3), hair, level(11), 6, 0, .164);
  }

  // A short displacement and a signed marking per vertex. This keeps a
  // retriever's feathering, the poodle trim and the long terrier whiskers
  // on the same three skinned meshes as the smooth-coated dogs. At rest
  // and at speed the patches follow the same joints as the coat.
  function coatCuts(g) {
    const cut = new Int8Array(skin.length);
    const normal = g.attributes.normal;
    for (let i = 0; i < normal.count; i++) {
      const k = i*4, id = skin[k];
      if (i >= strapStart && i < strapEnd) { cut[k+3] = -127; continue; }
      if (skin[k+3] === 0) continue;
      const x = pos[i*3], ax = Math.abs(x), y = pos[i*3+1], z = pos[i*3+2];
      // Seed each tuft from position so it closes at the UV seam.
      const wave = Math.cos(133*x+89*y-53*z)*.65 + Math.sin(91*x-137*y+157*z)*.35;
      let length = 0, fall = 0, white = 0, dark = 0;
      if (id >= LEG && id < EYES) {
        white = unit((.226 - y + wave*.031)*18);
        length = unit((y-.075)*11)*unit((.44-y)*7)*(curly ? .014 : .009);
        fall = length;
      } else if (id >= TAIL && id < LEG) {
        const tip = unit((-z-.525)*14);
        white = tip;
        length = .011*unit((-z-.299)*11)*(1-tip);
        fall = length*unit((.557-y)*23)*3.1;
      } else if (id === BODY) {
        const breast = unit((z-.163)*9);
        const neck = unit((y-.486)*9);
        white = unit((.59-y-ax*1.4+wave*.017)*18)*breast;
        length = (.006+.012*breast+.013*neck)*unit((.702-y)*16);
        fall = length*1.21;
      } else if (id === EAR || id === EAR+1) {
        dark = .893;
        length = curly ? .014 : .006;
        fall = pointed ? 0 : length*1.12;
      } else if (id === HEAD || id === JAW) {
        const chin = unit((.699-y)*20);
        const blaze = unit((.029-ax + .007*wave - (y-.733)*.167)*71);
        const snout = unit((z-.448)*22);
        const eyes = Math.hypot(ax-.052, y-.742, z-.456);
        const clear = unit((eyes-.028)*49);
        const cheeks = unit((ax-.064)*31)*unit((.766-y)*22);
        const snoutMask = unit((.79-y)*21)*unit((z-.408)*15);
        white = max(chin,blaze,snout,pointed ? unit((.048-eyes)*73) : 0)*unit((z-.335)*8);
        dark = max(snoutMask,.807*unit((.049-eyes)*64));
        length = clear*(.008 + .021*cheeks)*(1-.92*snout);
        fall = length*(.59 + chin*.65);
        if (curly && y > .778) {
          length = .006;
          fall = .022*unit((y-.778)*20);
        }
      }
      const rise = (1+.38*wave)*length;
      cut[k] = Math.round(normal.getX(i)*rise*1510);
      cut[k+1] = Math.round((normal.getY(i)*rise-fall*(1+.27*wave))*1510);
      cut[k+2] = Math.round(normal.getZ(i)*rise*1510);
      cut[k+3] = Math.round(white*127);
      // When a mask and a blaze share a location on the mesh the breed
      // palette chooses which one to display.
      if (dark > 0) g.attributes.coat.array[k+3] = Math.round(dark*224);
    }
    g.setAttribute('cut', new THREE.Int8BufferAttribute(cut,4,true));
  }

  torso(); face(); brush();
  for (let i = 0; i < 4; i++) limb(i);
  const strapStart = pos.length / 3;
  if (!pointed && !curly) harness();
  const strapEnd = pos.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skin', new THREE.Uint8BufferAttribute(skin, 4, true));
  g.setAttribute('coat', new THREE.Uint8BufferAttribute(mask.map(n => min(255, max(0, Math.round(n * 224)))), 4, true));
  g.setAttribute('surface', new THREE.Uint8BufferAttribute(surface.map(n => Math.round(n * 255)), 4, true));
  if (fine) g.setAttribute('flow', new THREE.Uint16BufferAttribute(flow, 2, true));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < seams.length; i += 2) {
    a.fromBufferAttribute(normal, seams[i]).add(b.fromBufferAttribute(normal, seams[i + 1])).normalize();
    normal.setXYZ(seams[i], a.x, a.y, a.z);
    normal.setXYZ(seams[i + 1], a.x, a.y, a.z);
  }
  // Blend the normals near overlapping joints along the gradient of
  // the rib cage, neck and hip. This prevents a hard circular seam in
  // side light, without welding vertices that need to move apart.
  const sections = [
    [.466, .162, .138, .16, .185],
    [.549, .229, .122, .131, .132],
    [.484, -.205, .131, .123, .15]
  ];
  for (const [first, last] of blends) for (let i = first; i < last; i++) {
    const [x, y, z] = a.fromBufferAttribute(g.attributes.position, i);
    const strength = unit((y - .34) / .117) * unit((.671 - y) / .09) * unit((Math.abs(z) - .021) * 13);
    if (!strength) continue;
    b.setScalar(0);
    for (const [cy, cz, rx, ry, rz] of sections) {
      const u = x / rx, v = (y - cy) / ry, w = (z - cz) / rz;
      const k = Math.exp(-3.7 * (u * u + v * v + w * w));
      b.x += k * u / rx; b.y += k * v / ry; b.z += k * w / rz;
    }
    a.fromBufferAttribute(normal, i).lerp(b.normalize(), .829 * strength).normalize();
    normal.setXYZ(i, a.x, a.y, a.z);
  }
  coatCuts(g);
  // Pack only after smoothing and seam repair.
  g.setAttribute('normal',new THREE.Int16BufferAttribute(normal.array.map(v => Math.round(v*32767)),3,true));
  return g;
}
