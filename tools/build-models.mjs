// Generates the rigged, low-poly character models used on the 3D board.
//   node build-models.mjs  ->  ../assets/models/{student,cougar}.glb  and  ../js/vendor/models.js (base64, for file:// use)
// Both models share one bone hierarchy and the same named clips:
//   Idle, Walk, TossDice, PlantFlag, Build, Celebrate
// Customizable parts are separate named meshes with named materials (Skin, Fur, Hair, Outfit, Trim, Pants,
// Shoes, Sole, Pack, ...) so the game can recolor or toggle them per player.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFileSync, mkdirSync } from 'node:fs';

// Minimal browser shims GLTFExporter needs in Node.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend && this.onloadend(); this.onload && this.onload({ target: this }); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((b) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(b).toString('base64'); this.onloadend && this.onloadend(); this.onload && this.onload({ target: this }); }); }
};

const D2R = Math.PI / 180;
const mats = {};
function mat(name, color, opts = {}) {
  if (!mats[name]) mats[name] = new THREE.MeshStandardMaterial(Object.assign({ name, color, roughness: 0.7, metalness: 0 }, opts));
  return mats[name];
}
function mesh(name, geo, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, material);
  m.name = name;
  m.position.set(...pos);
  m.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R);
  m.scale.set(...scale);
  return m;
}
function bone(name, parent, pos) {
  const b = new THREE.Bone();
  b.name = name;
  b.position.set(...pos);
  if (parent) parent.add(b);
  return b;
}
const capsule = (r, len, seg = 8) => new THREE.CapsuleGeometry(r, len, 4, seg);

const HIPS = 0.34;
function buildCharacter(kind) {
  for (const k of Object.keys(mats)) delete mats[k];
  const root = new THREE.Group();
  root.name = kind === 'animal' ? 'Animal' : 'Student';
  // Chibi proportions: a big round head on a short bean-shaped body with stubby limbs.
  const skeletonRoot = bone('Root', null, [0, 0, 0]);
  root.add(skeletonRoot);
  const hips = bone('Hips', skeletonRoot, [0, HIPS, 0]);
  const spine = bone('Spine', hips, [0, 0.05, 0]);
  const chest = bone('Chest', spine, [0, 0.1, 0]);
  const neck = bone('Neck', chest, [0, 0.1, 0]);
  const head = bone('Head', neck, [0, 0.03, 0]);
  const arm = {}, leg = {};
  for (const [s, x] of [['L', -1], ['R', 1]]) {
    const sh = bone('Shoulder' + s, chest, [0.14 * x, 0.06, 0]);
    const ua = bone('UpperArm' + s, sh, [0.02 * x, 0, 0]);
    const la = bone('LowerArm' + s, ua, [0, -0.11, 0]);
    const hand = bone('Hand' + s, la, [0, -0.1, 0]);
    arm[s] = { ua, la, hand };
    const ul = bone('UpperLeg' + s, hips, [0.07 * x, -0.02, 0]);
    const ll = bone('LowerLeg' + s, ul, [0, -0.15, 0]);
    const ft = bone('Foot' + s, ll, [0, -0.15, 0]);
    leg[s] = { ul, ll, ft };
  }
  const tail = bone('Tail', hips, [0, 0.02, -0.12]);

  const cougar = kind === 'animal';
  const skinMat = cougar ? mat('Fur', 0xc08a4a) : mat('Skin', 0xd9a77a);
  const outfit = mat('Outfit', 0xc8102e), pants = mat('Pants', 0x2f3a4f), trim = mat('Trim', 0xffffff);
  // bean body
  spine.add(mesh('Torso', capsule(0.155, 0.08, 14), outfit, [0, 0.07, 0], [0, 0, 0], [1, 1, 0.86]));
  hips.add(mesh('Pelvis', capsule(0.13, 0.02, 14), pants, [0, 0, 0], [0, 0, 0], [1, 0.9, 0.86]));
  chest.add(mesh('Hood', new THREE.TorusGeometry(0.1, 0.045, 8, 14, Math.PI), outfit, [0, 0.08, -0.09], [-60, 0, 0]));
  chest.add(mesh('Patch', new THREE.BoxGeometry(0.07, 0.07, 0.01), trim, [-0.065, -0.01, 0.132]));
  chest.add(mesh('Collar', new THREE.TorusGeometry(0.08, 0.022, 8, 16), trim, [0, 0.1, 0], [90, 0, 0]));
  // stubby arms with round mitten hands; short legs with big round sneakers
  for (const s of ['L', 'R']) {
    arm[s].ua.add(mesh('Sleeve' + s, capsule(0.048, 0.05), outfit, [0, -0.055, 0]));
    arm[s].la.add(mesh('Forearm' + s, capsule(0.043, 0.04), outfit, [0, -0.045, 0]));
    arm[s].la.add(mesh('Cuff' + s, new THREE.TorusGeometry(0.044, 0.012, 6, 12), trim, [0, -0.085, 0], [90, 0, 0]));
    arm[s].hand.add(mesh('Hand' + s, new THREE.SphereGeometry(0.058, 12, 10), skinMat, [0, -0.02, 0]));
    leg[s].ul.add(mesh('Thigh' + s, capsule(0.062, 0.06), pants, [0, -0.07, 0]));
    leg[s].ll.add(mesh('Shin' + s, capsule(0.056, 0.05), pants, [0, -0.07, 0]));
    leg[s].ft.add(mesh('Shoe' + s, new THREE.SphereGeometry(0.075, 14, 10), mat('Shoes', 0xf2f2f2), [0, 0, 0.03], [0, 0, 0], [1, 0.62, 1.38]));
    leg[s].ft.add(mesh('Sole' + s, new THREE.SphereGeometry(0.075, 14, 8), mat('Sole', 0x8a1020), [0, -0.03, 0.03], [0, 0, 0], [1.06, 0.26, 1.42]));
  }
  // head: everything on the head lives in one group scaled up 1.4× for the chibi look
  const hr = new THREE.Group(); hr.name = 'HeadRig'; hr.scale.setScalar(1.4);
  head.add(hr);
  hr.add(mesh('Head', new THREE.SphereGeometry(0.17, 24, 18), skinMat, [0, 0.15, 0], [0, 0, 0], [1.03, 0.95, 0.97]));
  // big sparkly eyes (separate groups so the clips can blink and squint them)
  for (const [s, x] of [['L', -1], ['R', 1]]) {
    const eye = new THREE.Group(); eye.name = 'Eye' + s; eye.position.set(0.064 * x, 0.152, 0.138);
    eye.add(mesh('EyeWhite' + s, new THREE.SphereGeometry(0.042, 14, 12), mat('EyeWhite', 0xffffff, { roughness: 0.3 }), [0, 0, 0], [0, 0, 0], [0.92, 1.12, 0.5]));
    eye.add(mesh('Pupil' + s, new THREE.SphereGeometry(0.031, 14, 12), mat('Eye', 0x1c1917, { roughness: 0.25 }), [0, -0.004, 0.015], [0, 0, 0], [0.95, 1.15, 0.5]));
    eye.add(mesh('Shine' + s, new THREE.SphereGeometry(0.011, 8, 6), mat('Shine', 0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.8 }), [0.011, 0.014, 0.03]));
    eye.add(mesh('Shine2' + s, new THREE.SphereGeometry(0.006, 6, 5), mat('Shine', 0xffffff), [-0.01, -0.013, 0.03]));
    hr.add(eye);
    hr.add(mesh('Cheek' + s, new THREE.SphereGeometry(0.03, 10, 8), mat('Blush', 0xff8a9b, { roughness: 0.9 }), [0.104 * x, 0.1, 0.126], [0, 0, 0], [1.2, 0.62, 0.4]));
  }
  if (cougar) {
    // One animal model, five kinds. Each kind's ears, snout and tail are a named group the game shows or hides:
    //   Ears_<kind>, Snout_<kind>, Tail_<kind>  for kind in cougar, bunny, puppy, bear, fox
    const fur = mat('Fur', 0xc08a4a), light = mat('FurLight', 0xf3e2c8), dark = mat('FurDark', 0x4a2e18);
    const ink = mat('Eye', 0x1c1917), pink = mat('EarPink', 0xffb3c1), noseDark = mat('NoseDark', 0x2a1d17, { roughness: 0.3 });
    const group = (name, parent) => { const g = new THREE.Group(); g.name = name; parent.add(g); return g; };
    const twoSides = (fn) => { for (const [s, x] of [['L', -1], ['R', 1]]) fn(s, x); };
    const smile = (g, y, z, w) => g.add(mesh('Smile' + g.name, new THREE.TorusGeometry(w || 0.022, 0.0065, 5, 10, Math.PI), ink, [0, y, z], [0, 0, 180]));
    const whiskers = (g, z0) => twoSides((s, x) => { for (const k of [0, 1, 2]) g.add(mesh(`Whisker${g.name}${s}${k}`, new THREE.SphereGeometry(0.0065, 6, 4), dark, [x * (0.042 + k * 0.012), 0.108 - (k % 2) * 0.012, z0 - k * 0.006])); });

    // cougar: round ears, pink nose, "w" mouth with one goofy fang, whisker dots, curly tail with a dark tip
    let e = group('Ears_cougar', hr), sn = group('Snout_cougar', hr), tl = group('Tail_cougar', tail);
    twoSides((s, x) => {
      e.add(mesh('EarC' + s, new THREE.SphereGeometry(0.062, 14, 10), fur, [0.118 * x, 0.285, -0.01], [0, 0, -22 * x], [1, 1, 0.45]));
      e.add(mesh('EarCIn' + s, new THREE.SphereGeometry(0.04, 12, 8), pink, [0.118 * x, 0.282, 0.014], [0, 0, -22 * x], [1, 1, 0.3]));
      sn.add(mesh('MouthW' + s, new THREE.TorusGeometry(0.016, 0.0055, 5, 10, Math.PI), ink, [0.016 * x, 0.086, 0.176], [0, 0, 180]));
    });
    whiskers(sn, 0.172);
    sn.add(mesh('MuzzleC', new THREE.SphereGeometry(0.07, 16, 12), light, [0, 0.095, 0.122], [0, 0, 0], [1.25, 0.8, 0.75]));
    sn.add(mesh('NoseC', new THREE.SphereGeometry(0.024, 10, 8), mat('Nose', 0xe0707f, { roughness: 0.35 }), [0, 0.12, 0.172], [0, 0, 0], [1.45, 0.9, 0.9]));
    sn.add(mesh('Fang', new THREE.ConeGeometry(0.0085, 0.022, 6), trim, [0.026, 0.07, 0.186], [180, 0, 0]));
    const curl = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.06, -0.1), new THREE.Vector3(0, 0.03, -0.2), new THREE.Vector3(0, 0.15, -0.2), new THREE.Vector3(0, 0.17, -0.12)]);
    tl.add(mesh('TailC', new THREE.TubeGeometry(curl, 20, 0.032, 8), fur));
    tl.add(mesh('TailCTip', new THREE.SphereGeometry(0.048, 10, 8), dark, [0, 0.17, -0.12]));

    // bunny: tall ears (one flopped over), buck teeth, twitchy pink nose, cotton-ball tail
    e = group('Ears_bunny', hr); sn = group('Snout_bunny', hr); tl = group('Tail_bunny', tail);
    twoSides((s, x) => {
      const ear = new THREE.Group(); ear.name = 'EarB' + s; ear.position.set(0.06 * x, 0.29, -0.02); ear.rotation.set(0, 0, (x < 0 ? 12 : -38) * D2R);
      ear.add(mesh('EarBOut' + s, capsule(0.038, 0.16, 10), fur, [0, 0.1, 0], [0, 0, 0], [1, 1, 0.55]));
      ear.add(mesh('EarBIn' + s, capsule(0.022, 0.13, 8), pink, [0, 0.1, 0.016], [0, 0, 0], [1, 1, 0.3]));
      e.add(ear);
    });
    sn.add(mesh('MuzzleB', new THREE.SphereGeometry(0.058, 14, 10), light, [0, 0.1, 0.13], [0, 0, 0], [1.2, 0.8, 0.7]));
    sn.add(mesh('NoseB', new THREE.SphereGeometry(0.018, 10, 8), mat('Nose', 0xe0707f), [0, 0.122, 0.17], [0, 0, 0], [1.4, 1, 1]));
    twoSides((s, x) => sn.add(mesh('Tooth' + s, new THREE.BoxGeometry(0.016, 0.022, 0.008), trim, [0.009 * x, 0.073, 0.168])));
    smile(sn, 0.094, 0.168, 0.016);
    tl.add(mesh('TailB', new THREE.SphereGeometry(0.06, 12, 10), mat('Cotton', 0xffffff, { roughness: 1 }), [0, 0.0, -0.03]));

    // puppy: floppy ears, big round snout with a tongue sticking out, happy stubby tail
    e = group('Ears_puppy', hr); sn = group('Snout_puppy', hr); tl = group('Tail_puppy', tail);
    twoSides((s, x) => e.add(mesh('EarP' + s, capsule(0.05, 0.1, 10), dark, [0.165 * x, 0.19, -0.01], [0, 0, 14 * x], [0.7, 1, 0.45])));
    sn.add(mesh('MuzzleP', new THREE.SphereGeometry(0.075, 16, 12), light, [0, 0.092, 0.125], [0, 0, 0], [1.25, 0.82, 0.8]));
    sn.add(mesh('NoseP', new THREE.SphereGeometry(0.03, 12, 10), noseDark, [0, 0.12, 0.18], [0, 0, 0], [1.4, 1, 1]));
    sn.add(mesh('Tongue', new THREE.SphereGeometry(0.022, 10, 8), mat('Tongue', 0xff6f8a), [0.012, 0.062, 0.175], [20, 0, 0], [1, 1.4, 0.5]));
    smile(sn, 0.088, 0.18, 0.026);
    sn.add(mesh('Spot', new THREE.SphereGeometry(0.05, 12, 10), dark, [-0.085, 0.2, 0.11], [0, 0, 0], [1, 0.9, 0.35]));
    tl.add(mesh('TailP', capsule(0.026, 0.09, 8), fur, [0, 0.05, -0.04], [-40, 0, 0]));

    // bear: round ears high on the head, a light button muzzle and a little smile, tiny round tail
    e = group('Ears_bear', hr); sn = group('Snout_bear', hr); tl = group('Tail_bear', tail);
    twoSides((s, x) => {
      e.add(mesh('EarR' + s, new THREE.SphereGeometry(0.058, 14, 10), fur, [0.105 * x, 0.3, -0.03], [0, 0, 0], [1, 1, 0.6]));
      e.add(mesh('EarRIn' + s, new THREE.SphereGeometry(0.034, 12, 8), light, [0.105 * x, 0.298, -0.002], [0, 0, 0], [1, 1, 0.35]));
    });
    sn.add(mesh('MuzzleR', new THREE.SphereGeometry(0.065, 16, 12), light, [0, 0.092, 0.13], [0, 0, 0], [1.15, 0.85, 0.75]));
    sn.add(mesh('NoseR', new THREE.SphereGeometry(0.026, 12, 8), noseDark, [0, 0.118, 0.176], [0, 0, 0], [1.5, 0.9, 1]));
    smile(sn, 0.088, 0.177, 0.02);
    tl.add(mesh('TailR', new THREE.SphereGeometry(0.045, 10, 8), fur, [0, 0, -0.02]));

    // fox: tall pointed ears with dark tips, a white pointed snout, a huge fluffy tail with a white tip
    e = group('Ears_fox', hr); sn = group('Snout_fox', hr); tl = group('Tail_fox', tail);
    twoSides((s, x) => {
      e.add(mesh('EarF' + s, new THREE.ConeGeometry(0.06, 0.15, 10), fur, [0.105 * x, 0.32, -0.02], [0, 0, -16 * x], [1, 1, 0.5]));
      e.add(mesh('EarFIn' + s, new THREE.ConeGeometry(0.034, 0.1, 8), light, [0.103 * x, 0.31, 0.003], [0, 0, -16 * x], [1, 1, 0.3]));
      e.add(mesh('EarFTip' + s, new THREE.ConeGeometry(0.03, 0.05, 8), dark, [0.118 * x + 0.004 * x, 0.38, -0.02], [0, 0, -16 * x], [1, 1, 0.5]));
    });
    sn.add(mesh('MuzzleF', new THREE.SphereGeometry(0.07, 16, 12), mat('Cotton', 0xffffff, { roughness: 1 }), [0, 0.09, 0.13], [0, 0, 0], [1.3, 0.72, 0.9]));
    sn.add(mesh('NoseF', new THREE.SphereGeometry(0.02, 10, 8), noseDark, [0, 0.105, 0.195], [0, 0, 0], [1.3, 1, 1]));
    smile(sn, 0.078, 0.188, 0.018);
    tl.add(mesh('TailF', new THREE.SphereGeometry(0.09, 14, 12), fur, [0, 0.07, -0.13], [30, 0, 0], [0.75, 0.75, 1.5]));
    tl.add(mesh('TailFTip', new THREE.SphereGeometry(0.06, 12, 10), mat('Cotton', 0xffffff, { roughness: 1 }), [0, 0.13, -0.24], [30, 0, 0], [0.8, 0.8, 1.1]));
  } else {
    hr.add(mesh('Mouth', new THREE.TorusGeometry(0.025, 0.0085, 6, 12, Math.PI), mat('Eye', 0x1c1917), [0, 0.094, 0.158], [0, 0, 180]));
    const hair = mat('Hair', 0x2b1d14);
    const fit = (o) => { o.scale.set(1.04, 1, 1.03); return o; };
    const short = fit(mesh('Hair_short', new THREE.SphereGeometry(0.178, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hair, [0, 0.16, -0.01]));
    // a little cowlick sticking up, for some silliness
    short.add(mesh('Cowlick', new THREE.TorusGeometry(0.035, 0.01, 6, 10, Math.PI * 1.2), hair, [0.01, 0.185, 0.02], [0, 70, 30]));
    hr.add(short);
    const long = new THREE.Group(); long.name = 'Hair_long';
    long.add(mesh('HairLongCap', new THREE.SphereGeometry(0.18, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), hair, [0, 0.16, -0.01]));
    long.add(mesh('HairLongBack', capsule(0.13, 0.08, 12), hair, [0, 0.07, -0.08], [0, 0, 0], [1.15, 1, 0.55]));
    hr.add(fit(long));
    const bun = new THREE.Group(); bun.name = 'Hair_bun';
    bun.add(mesh('HairBunCap', new THREE.SphereGeometry(0.178, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hair, [0, 0.16, -0.01]));
    bun.add(mesh('HairBunKnot', new THREE.SphereGeometry(0.075, 12, 10), hair, [0, 0.34, -0.05]));
    hr.add(fit(bun));
    const curly = new THREE.Group(); curly.name = 'Hair_curly';
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      curly.add(mesh('Curl' + k, new THREE.SphereGeometry(0.06, 10, 8), hair, [Math.cos(a) * 0.135, 0.25 + (k % 2) * 0.04, Math.sin(a) * 0.125 - 0.02]));
    }
    curly.add(mesh('CurlTop', new THREE.SphereGeometry(0.12, 12, 10), hair, [0, 0.3, -0.01]));
    hr.add(fit(curly));
    hr.add(fit(mesh('Hair_buzz', new THREE.SphereGeometry(0.173, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.38), hair, [0, 0.155, -0.005])));
  }
  // accessories (toggled per player)
  const pack = new THREE.Group(); pack.name = 'Acc_Backpack';
  pack.add(mesh('PackBody', capsule(0.08, 0.08, 10), mat('Pack', 0x1f3f8f), [0, 0.0, -0.18], [0, 0, 0], [1.25, 1, 0.6]));
  pack.add(mesh('PackPocket', new THREE.BoxGeometry(0.13, 0.08, 0.04), mat('PackTrim', 0x172f6b), [0, -0.04, -0.235]));
  for (const x of [-1, 1]) pack.add(mesh('Strap' + x, new THREE.BoxGeometry(0.03, 0.2, 0.02), mat('PackTrim', 0x172f6b), [0.075 * x, 0.0, 0.13]));
  chest.add(pack);
  const glasses = new THREE.Group(); glasses.name = 'Acc_Glasses';
  for (const x of [-1, 1]) glasses.add(mesh('Lens' + x, new THREE.TorusGeometry(0.047, 0.0075, 6, 16), mat('Frames', 0x1c1917), [0.064 * x, 0.152, 0.166]));
  glasses.add(mesh('Bridge', new THREE.BoxGeometry(0.035, 0.008, 0.008), mat('Frames', 0x1c1917), [0, 0.16, 0.172]));
  hr.add(glasses);
  const cap = new THREE.Group(); cap.name = 'Acc_GradCap';
  cap.add(mesh('CapBase', new THREE.CylinderGeometry(0.13, 0.14, 0.07, 16), mat('Cap', 0x1c1917), [0, 0.3, 0]));
  cap.add(mesh('CapBoard', new THREE.BoxGeometry(0.34, 0.015, 0.34), mat('Cap', 0x1c1917), [0, 0.345, 0], [0, 45, 0]));
  cap.add(mesh('Tassel', new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5), mat('Tassel', 0xf6be00), [0.14, 0.29, 0.06]));
  hr.add(cap);
  // props carried during clips
  const flag = new THREE.Group(); flag.name = 'Prop_Flag';
  flag.add(mesh('FlagPole', new THREE.CylinderGeometry(0.01, 0.01, 0.5, 6), mat('Pole', 0xdddddd, { metalness: 0.6, roughness: 0.3 }), [0, -0.05, 0]));
  flag.add(mesh('FlagCloth', new THREE.PlaneGeometry(0.18, 0.12), mat('FlagCloth', 0xc8102e, { side: THREE.DoubleSide }), [0.09, 0.14, 0]));
  arm.R.hand.add(flag);
  return root;
}

/* ---------- animation clips ---------- */
function qArr(x, y, z) { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D2R, y * D2R, z * D2R)); return [q.x, q.y, q.z, q.w]; }
function rot(boneName, times, eulers) {
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, eulers.flatMap((e) => qArr(...e)));
}
function pos(boneName, times, vals) {
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, vals.flat());
}
function scl(node, times, vals) {
  return new THREE.VectorKeyframeTrack(`${node}.scale`, times, vals.flat());
}
const eyes = (times, ys) => ['EyeL', 'EyeR'].map((e) => scl(e, times, ys.map((y) => [1, y, 1])));
function clips() {
  const idle = new THREE.AnimationClip('Idle', 2.4, [
    rot('Chest', [0, 1.2, 2.4], [[0, 0, 0], [3, 0, 0], [0, 0, 0]]),
    rot('Head', [0, 0.6, 1.2, 1.8, 2.4], [[0, 0, 0], [0, 8, 6], [0, 0, 0], [0, -8, -6], [0, 0, 0]]),
    rot('UpperArmL', [0, 1.2, 2.4], [[0, 0, -8], [0, 0, -14], [0, 0, -8]]),
    rot('UpperArmR', [0, 1.2, 2.4], [[0, 0, 8], [0, 0, 14], [0, 0, 8]]),
    pos('Hips', [0, 1.2, 2.4], [[0, HIPS, 0], [0, HIPS - 0.008, 0], [0, HIPS, 0]]),
    // squishy breathing and a blink
    scl('Spine', [0, 1.2, 2.4], [[1, 1, 1], [1.025, 0.975, 1.025], [1, 1, 1]]),
    ...eyes([0, 1.7, 1.76, 1.82, 2.4], [1, 1, 0.1, 1, 1]),
    rot('Tail', [0, 1.2, 2.4], [[0, -18, 0], [0, 18, 0], [0, -18, 0]]),
  ]);
  // a bouncy waddle: two hops per stride with a side-to-side sway
  const t = [0, 0.15, 0.3, 0.45, 0.6];
  const walk = new THREE.AnimationClip('Walk', 0.6, [
    rot('UpperLegL', t, [[-32, 0, 0], [0, 0, 0], [32, 0, 0], [0, 0, 0], [-32, 0, 0]]),
    rot('UpperLegR', t, [[32, 0, 0], [0, 0, 0], [-32, 0, 0], [0, 0, 0], [32, 0, 0]]),
    rot('LowerLegL', t, [[0, 0, 0], [0, 0, 0], [30, 0, 0], [10, 0, 0], [0, 0, 0]]),
    rot('LowerLegR', t, [[30, 0, 0], [10, 0, 0], [0, 0, 0], [0, 0, 0], [30, 0, 0]]),
    rot('UpperArmL', t, [[34, 0, -14], [0, 0, -20], [-34, 0, -14], [0, 0, -20], [34, 0, -14]]),
    rot('UpperArmR', t, [[-34, 0, 14], [0, 0, 20], [34, 0, 14], [0, 0, 20], [-34, 0, 14]]),
    rot('Chest', t, [[0, 0, 6], [0, 0, 0], [0, 0, -6], [0, 0, 0], [0, 0, 6]]),
    rot('Head', t, [[0, 0, -4], [4, 0, 0], [0, 0, 4], [4, 0, 0], [0, 0, -4]]),
    pos('Hips', t, [[0, HIPS, 0], [0, HIPS + 0.045, 0], [0, HIPS, 0], [0, HIPS + 0.045, 0], [0, HIPS, 0]]),
    scl('Spine', t, [[1.04, 0.96, 1.04], [0.98, 1.03, 0.98], [1.04, 0.96, 1.04], [0.98, 1.03, 0.98], [1.04, 0.96, 1.04]]),
    rot('Tail', t, [[0, -24, 0], [0, 0, 0], [0, 24, 0], [0, 0, 0], [0, -24, 0]]),
  ]);
  const toss = new THREE.AnimationClip('TossDice', 0.9, [
    rot('UpperArmR', [0, 0.35, 0.55, 0.9], [[0, 0, 8], [45, 0, 10], [-130, 0, 6], [0, 0, 8]]),
    rot('LowerArmR', [0, 0.35, 0.55, 0.9], [[0, 0, 0], [-40, 0, 0], [-10, 0, 0], [0, 0, 0]]),
    rot('Chest', [0, 0.35, 0.55, 0.9], [[0, 0, 0], [0, -20, 0], [8, 18, 0], [0, 0, 0]]),
    rot('UpperArmL', [0, 0.45, 0.9], [[0, 0, -8], [-30, 0, -30], [0, 0, -8]]),
    pos('Hips', [0, 0.45, 0.6, 0.9], [[0, HIPS, 0], [0, HIPS, 0], [0, HIPS + 0.06, 0], [0, HIPS, 0]]),
    ...eyes([0, 0.4, 0.5, 0.8, 0.9], [1, 1, 0.35, 0.35, 1]),
  ]);
  const plant = new THREE.AnimationClip('PlantFlag', 1.3, [
    rot('UpperArmR', [0, 0.4, 0.6, 0.8, 1.0, 1.3], [[0, 0, 8], [-165, 0, 8], [-165, 0, 8], [-55, 0, 8], [-55, 0, 8], [0, 0, 8]]),
    rot('LowerArmR', [0, 0.4, 0.8, 1.3], [[0, 0, 0], [-10, 0, 0], [-35, 0, 0], [0, 0, 0]]),
    rot('Chest', [0, 0.6, 0.8, 1.0, 1.3], [[0, 0, 0], [-6, 0, 0], [18, 0, 0], [18, 0, 0], [0, 0, 0]]),
    rot('UpperLegR', [0, 0.6, 0.8, 1.3], [[0, 0, 0], [0, 0, 0], [-25, 0, 0], [0, 0, 0]]),
    scl('Spine', [0, 0.6, 0.8, 0.95, 1.3], [[1, 1, 1], [0.97, 1.05, 0.97], [1.06, 0.92, 1.06], [1, 1, 1], [1, 1, 1]]),
  ]);
  const build = new THREE.AnimationClip('Build', 1.2, [
    rot('UpperArmR', [0, 0.2, 0.45, 0.7, 0.95, 1.2], [[0, 0, 8], [0, 0, 150], [0, 0, 128], [0, 0, 158], [0, 0, 128], [0, 0, 8]]),
    rot('LowerArmR', [0, 0.45, 0.7, 0.95, 1.2], [[0, 0, 0], [0, 0, 25], [0, 0, -15], [0, 0, 25], [0, 0, 0]]),
    rot('UpperArmL', [0, 0.25, 0.95, 1.2], [[0, 0, -8], [-80, 0, -30], [-80, 0, -30], [0, 0, -8]]),
    rot('Head', [0, 0.3, 0.95, 1.2], [[0, 0, 0], [-12, 0, 8], [-12, 0, -8], [0, 0, 0]]),
  ]);
  // victory: a spinning jump, then a second hop with happy squinting eyes (^ ^)
  const ct = [0, 0.15, 0.3, 0.45, 0.6, 0.85, 1.2];
  const celebrate = new THREE.AnimationClip('Celebrate', 1.2, [
    pos('Hips', ct, [[0, HIPS, 0], [0, HIPS + 0.14, 0], [0, HIPS + 0.2, 0], [0, HIPS + 0.12, 0], [0, HIPS, 0], [0, HIPS + 0.13, 0], [0, HIPS, 0]]),
    rot('Hips', ct, [[0, 0, 0], [0, 120, 0], [0, 240, 0], [0, 359, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]),
    scl('Spine', ct, [[1.08, 0.9, 1.08], [0.95, 1.07, 0.95], [1, 1, 1], [1, 1, 1], [1.08, 0.9, 1.08], [0.96, 1.05, 0.96], [1, 1, 1]]),
    rot('UpperArmL', ct, [[0, 0, -8], [0, 0, -150], [0, 0, -165], [0, 0, -150], [0, 0, -140], [0, 0, -165], [0, 0, -8]]),
    rot('UpperArmR', ct, [[0, 0, 8], [0, 0, 150], [0, 0, 165], [0, 0, 150], [0, 0, 140], [0, 0, 165], [0, 0, 8]]),
    rot('UpperLegL', ct, [[0, 0, 0], [-30, 0, 0], [-35, 0, 0], [-20, 0, 0], [0, 0, 0], [-30, 0, 0], [0, 0, 0]]),
    rot('UpperLegR', ct, [[0, 0, 0], [-30, 0, 0], [-35, 0, 0], [-20, 0, 0], [0, 0, 0], [-30, 0, 0], [0, 0, 0]]),
    rot('LowerLegL', ct, [[0, 0, 0], [50, 0, 0], [55, 0, 0], [30, 0, 0], [0, 0, 0], [45, 0, 0], [0, 0, 0]]),
    rot('LowerLegR', ct, [[0, 0, 0], [50, 0, 0], [55, 0, 0], [30, 0, 0], [0, 0, 0], [45, 0, 0], [0, 0, 0]]),
    ...eyes([0, 0.1, 1.05, 1.2], [1, 0.3, 0.3, 1]),
    rot('Tail', ct, [[0, 0, 0], [-30, 0, 0], [-30, 0, 0], [0, 0, 0], [0, 0, 0], [-30, 0, 0], [0, 0, 0]]),
  ]);
  return [idle, walk, toss, plant, build, celebrate];
}

async function exportGLB(obj, animations) {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => exporter.parse(obj, resolve, reject, { binary: true, animations, onlyVisible: false }));
}

mkdirSync('../assets/models', { recursive: true });
const out = {};
for (const kind of ['student', 'animal']) {
  const scene = new THREE.Scene();
  const ch = buildCharacter(kind);
  scene.add(ch);
  const glb = await exportGLB(scene, clips());
  const buf = Buffer.from(glb);
  writeFileSync(`../assets/models/${kind}.glb`, buf);
  out[kind] = buf.toString('base64');
  console.log(`${kind}.glb  ${(buf.length / 1024).toFixed(1)} KB`);
}
writeFileSync('../js/vendor/models.js', `/* Generated by tools/build-models.mjs — rigged character models (glTF binary, base64) so the game runs from file:// */\nwindow.COOG_MODELS = ${JSON.stringify(out)};\n`);
console.log('wrote js/vendor/models.js');
