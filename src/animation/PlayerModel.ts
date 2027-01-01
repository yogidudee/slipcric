import { Bone, CanvasTexture, Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, SRGBColorSpace, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { SURFACES, applySurface } from './Surface';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CharacterRig, JointName, Kit } from './CharacterRig';

/**
 * The skinned cricketer (public/models/player.glb, built by tools/blender/build_player.py).
 *
 * Gameplay keeps animating the small logical skeleton in CharacterRig. Every frame the
 * model's bones are driven from those joints in world space, then the arms are re-solved
 * on the real bones so both gloves sit exactly on the bat handle.
 */

interface Template {
  scene: Object3D;
  /** bone rest orientation / position in model space */
  bindQ: Record<string, Quaternion>;
  bindP: Record<string, Vector3>;
  /** joint world rotation -> bone world rotation */
  corr: Record<string, Quaternion>;
  /** palm centre and knuckle line (index -> little finger) in hand-bone space */
  grip: Record<'l' | 'r', Vector3>;
  knuckle: Record<'l' | 'r', Vector3>;
}

let TPL: Template | null = null;
/** lighter copy for characters that are never seen close up */
let TPL_LOD: Template | null = null;

export function playerModelReady(): boolean {
  return TPL !== null;
}

const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'];
/** bone, joint that drives it, optional second joint to blend half-way with, parent bone */
const MAP: [string, JointName, JointName | null, string][] = [
  ['pelvis', 'hips', null, 'Root'],
  ['spine_01', 'spine', null, 'pelvis'],
  ['spine_02', 'spine', 'chest', 'spine_01'],
  ['spine_03', 'chest', null, 'spine_02'],
  ['neck_01', 'chest', 'neck', 'spine_03'],
  ['head', 'neck', null, 'neck_01'],
  ['clavicle_l', 'chest', null, 'spine_03'],
  ['upperarm_l', 'shL', null, 'clavicle_l'],
  ['lowerarm_l', 'elL', null, 'upperarm_l'],
  ['hand_l', 'elL', null, 'lowerarm_l'],
  ['clavicle_r', 'chest', null, 'spine_03'],
  ['upperarm_r', 'shR', null, 'clavicle_r'],
  ['lowerarm_r', 'elR', null, 'upperarm_r'],
  ['hand_r', 'elR', null, 'lowerarm_r'],
  ['thigh_l', 'hipL', null, 'pelvis'],
  ['calf_l', 'knL', null, 'thigh_l'],
  ['foot_l', 'anL', null, 'calf_l'],
  ['thigh_r', 'hipR', null, 'pelvis'],
  ['calf_r', 'knR', null, 'thigh_r'],
  ['foot_r', 'anR', null, 'calf_r'],
];
/** limbs hang straight down in the logical rig; the model is modelled in an A-pose */
const ALIGN_TO: Record<string, string> = {
  upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', hand_l: 'middle_01_l',
  upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', hand_r: 'middle_01_r',
  thigh_l: 'calf_l', calf_l: 'foot_l', thigh_r: 'calf_r', calf_r: 'foot_r',
};
const DOWN = new Vector3(0, -1, 0);
const CURL_SIGN = 1; // printed by build_player.py

function curlFingers(root: Object3D, amount: (side: 'l' | 'r') => number) {
  root.traverse((o) => {
    const m = /^(index|middle|ring|pinky|thumb)_0(\d)_(l|r)$/.exec(o.name);
    if (!m) return;
    const a = amount(m[3] as 'l' | 'r');
    const k = m[1] === 'thumb' ? 0.35 : m[2] === '1' ? 0.9 : 1.0;
    o.rotateX(CURL_SIGN * a * k);
  });
}

export async function loadPlayerModel(url: string): Promise<boolean> {
  const [a, b] = await Promise.all([loadOne(url), loadOne(url.replace('.glb', '_lod.glb'))]);
  TPL = a ?? b;
  TPL_LOD = b ?? a;
  return TPL !== null;
}

async function loadOne(url: string): Promise<Template | null> {
  try {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const bindQ: Record<string, Quaternion> = {};
    const bindP: Record<string, Vector3> = {};
    scene.traverse((o) => {
      if ((o as Bone).isBone) {
        bindQ[o.name] = o.getWorldQuaternion(new Quaternion());
        bindP[o.name] = o.getWorldPosition(new Vector3());
      }
    });
    const corr: Record<string, Quaternion> = {};
    for (const [bone] of MAP) {
      const q = bindQ[bone].clone();
      const child = ALIGN_TO[bone];
      if (child) {
        const dir = bindP[child].clone().sub(bindP[bone]).normalize();
        q.premultiply(new Quaternion().setFromUnitVectors(dir, DOWN));
      }
      corr[bone] = q;
    }
    // where the handle sits in a closed hand: measured on a copy with the fingers curled
    const probe = cloneSkinned(scene);
    curlFingers(probe, () => 1.15);
    probe.updateMatrixWorld(true);
    const grip = {} as Template['grip'];
    const knuckle = {} as Template['knuckle'];
    for (const s of ['l', 'r'] as const) {
      const hand = probe.getObjectByName('hand_' + s)!;
      const k1 = probe.getObjectByName('middle_01_' + s)!.getWorldPosition(new Vector3());
      const tip = probe.getObjectByName('middle_03_' + s)!.getWorldPosition(new Vector3());
      const wrist = hand.getWorldPosition(new Vector3());
      // centre of the tunnel formed by palm, knuckles and curled fingertips
      const c = wrist.clone().multiplyScalar(0.2).addScaledVector(k1, 0.45).addScaledVector(tip, 0.35);
      grip[s] = hand.worldToLocal(c);
      const a = probe.getObjectByName('index_01_' + s)!.getWorldPosition(new Vector3());
      const b = probe.getObjectByName('pinky_01_' + s)!.getWorldPosition(new Vector3());
      knuckle[s] = b.sub(a).normalize().applyQuaternion(hand.getWorldQuaternion(new Quaternion()).invert());
    }
    return { scene, bindQ, bindP, corr, grip, knuckle };
  } catch (err) {
    console.warn('player model not loaded', url, err);
    return null;
  }
}

/** which scanned surface each named part of the model wears */
const PART_SURFACE: Record<string, string> = { skin: 'skin', hands: 'skin', trousers: 'trousers', shoes: 'shoes', pads: 'pads', straps: 'cap', gloves: 'gloves', cap: 'cap', hat: 'cap' };
const matCache = new Map<string, MeshStandardMaterial>();
function material(color: number, roughness: number, metalness = 0, surface = ''): MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}|${surface}`;
  let m = matCache.get(key);
  if (!m) {
    m = new MeshStandardMaterial({ color: new Color(color), roughness, metalness, vertexColors: true });
    if (SURFACES[surface]) applySurface(m, SURFACES[surface]);
    matCache.set(key, m);
  }
  return m;
}

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/**
 * Printed shirt. The model maps the front of the jersey to the left half of the texture and
 * the back to the right half (1 m across each half, 0.75 m tall, shoulders at the top).
 */
function jerseyMaterial(kit: Kit): MeshStandardMaterial {
  const key = `jersey|${kit.jersey}|${kit.trim}|${kit.number}|${kit.name}|${kit.sponsor}|${kit.detail}`;
  let m = matCache.get(key);
  if (m) return m;
  const hi = kit.detail === 'high';
  const W = hi ? 1024 : 512;
  const H = W / 2;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const k = W / 1024;
  g.scale(k, k);
  const base = hex(kit.jersey);
  const trim = hex(kit.trim);
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 512);
  for (const cx of [256, 768]) {
    // slim piping down each side seam
    g.fillStyle = trim;
    for (const s of [-1, 1]) g.fillRect(cx + s * 150 - 3, 150, 6, 362);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // front: sponsor across the chest, crest over the heart, small number
  g.fillStyle = trim;
  g.font = 'italic 900 40px system-ui, "Segoe UI", sans-serif';
  g.fillText(kit.sponsor ?? 'OVENTRA', 256, 206);
  g.fillRect(256 - 58, 228, 116, 4);
  g.beginPath();
  g.moveTo(296, 132);
  g.lineTo(326, 132);
  g.lineTo(326, 152);
  g.quadraticCurveTo(311, 172, 296, 152);
  g.closePath();
  g.fill();
  g.fillStyle = base;
  g.font = '900 16px system-ui, sans-serif';
  g.fillText('SS', 311, 146);
  g.fillStyle = trim;
  g.font = '900 30px system-ui, sans-serif';
  g.fillText(String(kit.number ?? 7), 212, 148);
  // back: name over a large number
  g.font = '800 30px system-ui, "Segoe UI", sans-serif';
  g.fillText(kit.name ?? '', 768, 150);
  g.font = '900 150px system-ui, "Segoe UI", sans-serif';
  g.fillText(String(kit.number ?? 7), 768, 262);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 1024;
    const y = rnd() * 512;
    const r = 14 + rnd() * 50;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rnd() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new CanvasTexture(c);
  tex.flipY = false;
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  m = applySurface(new MeshStandardMaterial({ map: tex, roughness: 0.85, vertexColors: true }), SURFACES.shirt);
  matCache.set(key, m);
  return m;
}

const SKINS: PlayerSkin[] = [];
/** call once per frame after all animation and before rendering */
export function syncPlayerModels() {
  for (const s of SKINS) s.sync();
}

const _q = new Quaternion();
const _q2 = new Quaternion();
const _qi = new Quaternion();
const _rootQ = new Quaternion();
const _v = new Vector3();
const _S = new Vector3();
const _E = new Vector3();
const _G = new Vector3();
const _d = new Vector3();
const _p = new Vector3();
const _e = new Vector3();
const _f = new Vector3();
const _a = new Vector3();
const _b = new Vector3();

export class PlayerSkin {
  scene: Object3D;
  private bones: Record<string, Bone> = {};
  private world: Record<string, Quaternion> = {};
  private jointQ = {} as Record<JointName, Quaternion>;
  private gripObj = {} as Record<'l' | 'r', Object3D>;
  private rootBone!: Bone;
  private meshes: Mesh[] = [];
  private casting = true;
  /** far from the pitch the shadow map does not reach, so the player is left out of the shadow pass */
  setCasting(on: boolean) {
    if (on === this.casting) return;
    this.casting = on;
    for (const m of this.meshes) m.castShadow = on;
  }

  private t: Template;

  constructor(private rig: CharacterRig, kit: Kit) {
    const t = (this.t = kit.detail === 'high' ? TPL! : TPL_LOD!);
    this.scene = cloneSkinned(t.scene);
    const holding = kit.gloves === 'batting';
    curlFingers(this.scene, () => (kit.gloves && kit.gloves !== 'none' ? 1.15 : 0.3));
    this.scene.traverse((o) => {
      if ((o as Bone).isBone) {
        this.bones[o.name] = o as Bone;
        this.world[o.name] = new Quaternion();
      }
    });
    this.rootBone = this.bones.Root;
    // the base mesh has a long neck for someone in a helmet: seat the head a little lower
    this.bones.head.position.multiplyScalar(0.7);
    for (const s of ['l', 'r'] as const) {
      const g = new Object3D();
      g.position.copy(t.grip[s]);
      this.bones['hand_' + s].add(g);
      this.gripObj[s] = g;
    }
    void holding;

    const gloves = kit.gloves && kit.gloves !== 'none';
    const head = kit.helmet != null ? 'helmet' : kit.hat ? 'hat' : kit.cap != null ? 'cap' : 'none';
    const look: Record<string, [number, number, number?] | null> = {
      skin: [kit.skin, 0.62],
      hands: gloves ? null : [kit.skin, 0.62],
      eyes: [0x120c0a, 0.25],
      jersey: [kit.jersey, 0.86],
      trousers: [kit.trousers, 0.88],
      shoes: [kit.shoes, 0.55],
      pads: kit.pads ? [0xf1efe6, 0.68] : null,
      straps: kit.pads ? [0xcfccc0, 0.8] : null,
      gloves: gloves ? [kit.gloves === 'keeper' ? 0xb8322a : 0xf2f1ec, 0.7] : null,
      helmet: head === 'helmet' ? [kit.helmet!, 0.3] : null,
      grille: head === 'helmet' ? [0xb9bdc4, 0.28, 1] : null,
      cap: head === 'cap' ? [kit.cap!, 0.9] : null,
      hat: head === 'hat' ? [0xf0ecdf, 0.9] : null,
      hair: [kit.hair ?? 0x17110d, 0.78],
      vents: head === 'helmet' ? [0x08090b, 0.9] : null,
      buckles: kit.pads ? [0xc9ccd2, 0.3, 1] : null,
      soles: [0x15171b, 0.8],
    };
    const drop: Object3D[] = [];
    this.scene.traverse((o) => {
      const m = o as SkinnedMesh;
      if (!m.isSkinnedMesh && !(o as Mesh).isMesh) return;
      const l = look[o.name];
      if (!l) {
        drop.push(o);
        return;
      }
      // an authored model may ship relief, roughness and occlusion maps: keep them, the kit only sets colour and print
      const src = m.material as MeshStandardMaterial;
      let mat = o.name === 'jersey' ? jerseyMaterial(kit) : material(l[0], l[1], l[2] ?? 0, PART_SURFACE[o.name] ?? '');
      if (src && (src.normalMap || src.roughnessMap || src.aoMap)) {
        mat = mat.clone();
        mat.normalMap = src.normalMap;
        mat.roughnessMap = src.roughnessMap;
        mat.aoMap = src.aoMap;
        if (src.roughnessMap) mat.roughness = 1;
      }
      m.material = mat;
      m.castShadow = true;
      this.meshes.push(m as Mesh);
      m.receiveShadow = false;
      m.frustumCulled = false; // bounds are for the bind pose, and the pose moves a long way
    });
    for (const o of drop) o.removeFromParent();
    rig.root.add(this.scene);
    SKINS.push(this);
  }

  dispose() {
    const i = SKINS.indexOf(this);
    if (i >= 0) SKINS.splice(i, 1);
    this.scene.removeFromParent();
  }

  sync() {
    const t = this.t;
    const rig = this.rig;
    if (!rig.root.parent && !rig.root.visible) return;
    rig.root.updateWorldMatrix(true, false);
    rig.j.hips.updateWorldMatrix(false, true);
    for (const n in rig.j) {
      const name = n as JointName;
      (this.jointQ[name] ??= new Quaternion());
      rig.j[name].getWorldQuaternion(this.jointQ[name]);
    }
    rig.root.getWorldQuaternion(_rootQ);
    this.rootBone.updateWorldMatrix(true, false);
    this.world.Root.copy(_rootQ).multiply(t.bindQ.Root);

    // pelvis position: hip joints of model and logical rig coincide
    rig.j.hips.getWorldPosition(_v);
    this.rootBone.worldToLocal(_v);
    this.bones.pelvis.position.copy(_v);

    for (const [bone, j1, j2, parent] of MAP) {
      _q.copy(this.jointQ[j1]);
      if (j2) _q.slerp(this.jointQ[j2], 0.5);
      const w = this.world[bone].copy(_q).multiply(t.corr[bone]);
      _qi.copy(this.world[parent]).invert();
      this.bones[bone].quaternion.copy(_qi).multiply(w);
    }

    const hold = rig.hold;
    if (hold) {
      this.bones.pelvis.updateWorldMatrix(false, true);
      this.solveArm('l', hold.left, hold.axis);
      this.solveArm('r', hold.right, hold.axis);
    }
  }

  /** two-bone IK on the real arm so the closed hand sits on the target, knuckles along the handle */
  private solveArm(s: 'l' | 'r', target: Vector3, axis: Vector3) {
    const up = this.bones['upperarm_' + s];
    const lo = this.bones['lowerarm_' + s];
    const side = s === 'l' ? 1 : -1;
    _S.setFromMatrixPosition(up.matrixWorld);
    _E.setFromMatrixPosition(lo.matrixWorld);
    this.gripObj[s].updateWorldMatrix(false, false);
    _G.setFromMatrixPosition(this.gripObj[s].matrixWorld);
    const L1 = _S.distanceTo(_E);
    const L2 = _E.distanceTo(_G);
    _d.copy(target).sub(_S);
    let D = _d.length();
    if (D < 1e-4) return;
    _d.multiplyScalar(1 / D);
    D = Math.min(Math.max(D, Math.abs(L1 - L2) + 0.02), L1 + L2 - 0.004);
    const a = (L1 * L1 - L2 * L2 + D * D) / (2 * D);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    // elbows out, down and a little back, relative to the chest
    _p.set(side * 0.55, -0.8, -0.25).applyQuaternion(this.jointQ.chest);
    _p.addScaledVector(_d, -_p.dot(_d)).normalize();
    _e.copy(_d).multiplyScalar(a).addScaledVector(_p, h).normalize();
    // upper arm
    _a.copy(_E).sub(_S).normalize();
    _q.setFromUnitVectors(_a, _e);
    // forearm: its current direction after the upper arm has turned
    _b.copy(_G).sub(_E).normalize().applyQuaternion(_q);
    _f.copy(_d).multiplyScalar(D).addScaledVector(_e, -L1).normalize();
    _q2.setFromUnitVectors(_b, _f);

    const wUp = this.world['upperarm_' + s].premultiply(_q);
    const wLo = this.world['lowerarm_' + s].premultiply(_q).premultiply(_q2);
    const wHand = this.world['hand_' + s].premultiply(_q).premultiply(_q2);

    // roll the forearm so the knuckle line lies along the handle (little finger towards the top)
    _a.copy(this.t.knuckle[s]).applyQuaternion(wHand);
    _a.addScaledVector(_f, -_a.dot(_f));
    _b.copy(axis).addScaledVector(_f, -axis.dot(_f));
    if (_a.lengthSq() > 1e-5 && _b.lengthSq() > 1e-5) {
      _a.normalize();
      _b.normalize();
      // a forearm only rolls so far before the wrist would have to break
      const ang = Math.max(-1.1, Math.min(1.1, Math.atan2(_v.crossVectors(_a, _b).dot(_f), _a.dot(_b))));
      _q.setFromAxisAngle(_f, ang);
      wLo.premultiply(_q);
      wHand.premultiply(_q);
    }
    up.quaternion.copy(_qi.copy(this.world['clavicle_' + s]).invert()).multiply(wUp);
    lo.quaternion.copy(_qi.copy(wUp).invert()).multiply(wLo);
    this.bones['hand_' + s].quaternion.copy(_qi.copy(wLo).invert()).multiply(wHand);
  }
}
