import {
  BufferAttribute,
  BufferGeometry,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { PlayerSkin, playerModelReady } from './PlayerModel';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Original procedural cricketer: a jointed skeleton with smooth, properly proportioned
 * body parts (about 1.82 m tall). Each bone carries ONE merged, vertex-coloured mesh and
 * every character shares a single material, so a full fielding side costs ~170 draw calls.
 *
 * The rig faces +Z. Left is +X. Limbs hang along -Y, so a negative X rotation swings a
 * limb forwards and a positive X rotation on a knee bends it.
 */

export type JointName =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'shL'
  | 'elL'
  | 'shR'
  | 'elR'
  | 'hipL'
  | 'knL'
  | 'anL'
  | 'hipR'
  | 'knR'
  | 'anR';

export const JOINTS: JointName[] = ['hips', 'spine', 'chest', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR'];

export type Pose = Partial<Record<JointName, [number, number, number]>>;

export interface Kit {
  jersey: number;
  trim: number;
  trousers: number;
  skin: number;
  shoes: number;
  cap?: number | null;
  hair?: number;
  helmet?: number | null;
  pads?: boolean;
  gloves?: 'none' | 'keeper' | 'batting';
  hat?: boolean; // wide-brimmed umpire hat
  build?: number; // 0.9 slim .. 1.1 broad
  height?: number;
  number?: number;
  name?: string;
  sponsor?: string;
  /** 'high' for characters the camera gets close to */
  detail?: 'high' | 'low';
}

export const SHARED_BODY_MATERIAL = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });

// matched to the skinned model so IK on the joints lands where the model's hands are
const UPPER = 0.27;
const FORE = 0.285;
const THIGH = 0.46;
const SHIN = 0.438;

function tint(g: BufferGeometry, hex: number): BufferGeometry {
  const c = new Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new BufferAttribute(arr, 3));
  return g;
}

/** tapered limb segment hanging from the origin down to -len, with rounded ends */
function limb(rTop: number, rBot: number, len: number, hex: number, seg = 10): BufferGeometry[] {
  const c = new CylinderGeometry(rTop, rBot, len, seg, 1);
  c.translate(0, -len / 2, 0);
  const s1 = new SphereGeometry(rTop, seg, 6);
  const s2 = new SphereGeometry(rBot, seg, 6);
  s2.translate(0, -len, 0);
  return [tint(c, hex), tint(s1, hex), tint(s2, hex)];
}

function ell(r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, hex: number, seg = 14): BufferGeometry {
  const s = new SphereGeometry(r, seg, 10);
  s.scale(sx, sy, sz);
  s.translate(x, y, z);
  return tint(s, hex);
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number): BufferGeometry {
  const b = new BoxGeometry(w, h, d);
  b.translate(x, y, z);
  return tint(b, hex);
}

function bake(parts: BufferGeometry[]): Mesh {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  const m = new Mesh(g, SHARED_BODY_MATERIAL);
  m.castShadow = true;
  m.receiveShadow = false;
  return m;
}

const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _v4 = new Vector3();
const _q1 = new Quaternion();
const _q2 = new Quaternion();
const DOWN = new Vector3(0, -1, 0);

export class CharacterRig {
  root = new Group();
  j = {} as Record<JointName, Object3D>;
  head = new Object3D();
  handR = new Object3D();
  handL = new Object3D();
  /** auto-plant the lower foot on the ground after posing */
  grounded = true;
  private cur: Record<JointName, [number, number, number]> = {} as any;
  private kit: Kit;
  skin: PlayerSkin | null = null;
  /** world-space handle grips for this frame (set by holdBat, cleared by apply) */
  hold: { left: Vector3; right: Vector3; axis: Vector3 } | null = null;
  private holdBuf = { left: new Vector3(), right: new Vector3(), axis: new Vector3() };

  constructor(kit: Kit) {
    this.kit = kit;
    const k = kit;
    const b = k.build ?? 1;
    const J = (name: JointName, parent: Object3D, x: number, y: number, z = 0) => {
      const o = new Object3D();
      o.position.set(x, y, z);
      parent.add(o);
      this.j[name] = o;
      this.cur[name] = [0, 0, 0];
      return o;
    };
    const hips = J('hips', this.root, 0, 0.95);
    const spine = J('spine', hips, 0, 0.1);
    const chest = J('chest', spine, 0, 0.2);
    const neck = J('neck', chest, 0, 0.26);
    this.head.position.set(0, 0.12, 0.01);
    neck.add(this.head);
    const shL = J('shL', chest, 0.19 * b, 0.19);
    const elL = J('elL', shL, 0, -UPPER);
    const shR = J('shR', chest, -0.19 * b, 0.19);
    const elR = J('elR', shR, 0, -UPPER);
    this.handL.position.set(0, -FORE - 0.06, 0);
    elL.add(this.handL);
    this.handR.position.set(0, -FORE - 0.06, 0);
    elR.add(this.handR);
    const hipL = J('hipL', hips, 0.11 * b, -0.02);
    const knL = J('knL', hipL, 0, -THIGH);
    const anL = J('anL', knL, 0, -SHIN);
    const hipR = J('hipR', hips, -0.11 * b, -0.02);
    const knR = J('knR', hipR, 0, -THIGH);
    const anR = J('anR', knR, 0, -SHIN);

    if (playerModelReady()) {
      this.skin = new PlayerSkin(this, k);
    } else {
    // ---- body parts -------------------------------------------------------
    hips.add(bake([ell(0.17, 1.0 * b, 0.72, 0.72, 0, 0.0, 0, k.trousers), ell(0.1, 1, 1, 1, 0.09 * b, -0.06, 0, k.trousers), ell(0.1, 1, 1, 1, -0.09 * b, -0.06, 0, k.trousers)]));
    spine.add(bake([ell(0.155, 1.0 * b, 1.05, 0.72, 0, 0.06, 0, k.jersey)]));
    chest.add(
      bake([
        ell(0.2, 1.02 * b, 1.0, 0.66, 0, 0.07, 0, k.jersey),
        ell(0.09, 1, 1, 1, 0.17 * b, 0.19, 0, k.jersey),
        ell(0.09, 1, 1, 1, -0.17 * b, 0.19, 0, k.jersey),
        // collar and chest stripe give the shirt some design
        ell(0.075, 1, 0.5, 1, 0, 0.25, 0, k.trim),
        box(0.36 * b, 0.035, 0.012, 0, 0.1, 0.128, k.trim),
        ...limb(0.052, 0.048, 0.1, k.skin, 8).map((g) => g.translate(0, 0.35, 0)),
      ]),
    );
    this.head.add(this.buildHead());

    const sleeve = k.jersey;
    const upper = () => bake([...limb(0.058, 0.047, UPPER * 0.62, sleeve), ...limb(0.047, 0.042, UPPER, k.skin).map((g) => g)]);
    shL.add(upper());
    shR.add(upper());
    elL.add(this.buildForearm(1));
    elR.add(this.buildForearm(-1));

    const thigh = () => bake(limb(0.092 * b, 0.064, THIGH, k.trousers, 12));
    hipL.add(thigh());
    hipR.add(thigh());
    const shin = () => {
      const parts = limb(0.062, 0.046, SHIN, k.trousers, 10);
      if (k.pads) {
        // batting / keeping pads: a tall padded shell in front of the shin with knee roll and straps
        parts.push(ell(0.085, 1.0, 2.75, 0.62, 0, -0.2, 0.045, 0xf2f1ea, 12));
        parts.push(ell(0.08, 1.05, 0.9, 0.7, 0, 0.03, 0.05, 0xf2f1ea, 10));
        parts.push(box(0.15, 0.025, 0.1, 0, -0.14, 0.0, 0xd9d6c8));
        parts.push(box(0.15, 0.025, 0.1, 0, -0.3, 0.0, 0xd9d6c8));
      }
      return bake(parts);
    };
    knL.add(shin());
    knR.add(shin());
    const foot = () => bake([ell(0.058, 0.85, 0.62, 2.1, 0, -0.02, 0.055, k.shoes, 10), box(0.095, 0.02, 0.24, 0, -0.05, 0.05, 0x22262b)]);
    anL.add(foot());
    anR.add(foot());

    }
    const h = k.height ?? 1;
    this.root.scale.setScalar(h);
  }

  private buildHead(): Mesh {
    const k = this.kit;
    const parts: BufferGeometry[] = [];
    parts.push(ell(0.105, 0.92, 1.12, 1.0, 0, 0.03, 0, k.skin, 16));
    parts.push(ell(0.018, 1, 1.2, 1, 0, 0.01, 0.1, k.skin, 6)); // nose
    parts.push(ell(0.022, 0.5, 1.2, 0.8, 0.098, 0.03, 0, k.skin, 6));
    parts.push(ell(0.022, 0.5, 1.2, 0.8, -0.098, 0.03, 0, k.skin, 6));
    const hair = k.hair ?? 0x1b1410;
    if (k.helmet != null) {
      parts.push(ell(0.125, 1.0, 1.0, 1.08, 0, 0.065, -0.005, k.helmet, 16));
      parts.push(box(0.2, 0.018, 0.1, 0, 0.055, 0.14, k.helmet)); // peak
      for (let i = -1; i <= 1; i++) parts.push(box(0.19, 0.008, 0.008, 0, -0.005 + i * 0.03, 0.135, 0x9aa0a6)); // grille
      parts.push(box(0.008, 0.11, 0.008, 0.09, 0.0, 0.125, 0x9aa0a6));
      parts.push(box(0.008, 0.11, 0.008, -0.09, 0.0, 0.125, 0x9aa0a6));
    } else if (k.hat) {
      parts.push(ell(0.112, 1, 0.62, 1.05, 0, 0.115, 0, 0xf3efe2, 14));
      const brim = new CylinderGeometry(0.2, 0.21, 0.012, 20);
      brim.translate(0, 0.085, 0);
      parts.push(tint(brim, 0xf3efe2));
      parts.push(ell(0.108, 1, 0.75, 1, 0, 0.05, -0.02, hair, 12));
    } else if (k.cap != null) {
      parts.push(ell(0.11, 0.96, 0.7, 1.04, 0, 0.1, -0.004, k.cap, 14));
      parts.push(box(0.15, 0.012, 0.1, 0, 0.085, 0.13, k.cap));
      parts.push(ell(0.106, 0.95, 0.8, 0.95, 0, 0.04, -0.025, hair, 12));
    } else {
      parts.push(ell(0.11, 0.95, 0.95, 1.0, 0, 0.065, -0.018, hair, 14));
    }
    return bake(parts);
  }

  private buildForearm(side: number): Mesh {
    const k = this.kit;
    const parts = limb(0.043, 0.034, FORE, k.skin, 10);
    const y = -FORE - 0.055;
    if (k.gloves === 'keeper') {
      // big webbed keeping gloves
      parts.push(ell(0.062, 1.15, 1.3, 0.55, 0, y - 0.01, 0.01, 0xc9342c, 12));
      parts.push(ell(0.03, 1, 1.5, 0.8, 0.05 * side, y, 0.02, 0xc9342c, 8));
      parts.push(ell(0.05, 1.0, 0.5, 0.9, 0, y + 0.075, 0, 0xf1efe6, 10));
    } else if (k.gloves === 'batting') {
      parts.push(ell(0.05, 1.0, 1.25, 0.8, 0, y, 0, 0xf4f3ee, 10));
      for (let i = 0; i < 3; i++) parts.push(box(0.085, 0.02, 0.03, 0, y - 0.03 + i * 0.03, 0.04, 0xc8f31d));
    } else {
      parts.push(ell(0.04, 0.95, 1.3, 0.55, 0, y, 0, k.skin, 10));
      parts.push(ell(0.016, 1, 1.6, 1, 0.034 * side, y + 0.01, 0.015, k.skin, 6));
    }
    // wristband
    parts.push(...limb(0.039, 0.037, 0.035, k.trim, 10).map((g) => g.translate(0, -FORE + 0.03, 0)));
    return bake(parts);
  }

  /** set a pose directly */
  setPose(p: Pose) {
    for (const n of JOINTS) {
      const t = p[n];
      const c = this.cur[n];
      c[0] = t ? t[0] : 0;
      c[1] = t ? t[1] : 0;
      c[2] = t ? t[2] : 0;
    }
  }

  /** move the current pose a fraction `a` towards `p` (missing joints head to zero) */
  blendTo(p: Pose, a: number) {
    for (const n of JOINTS) {
      const t = p[n];
      const c = this.cur[n];
      c[0] += ((t ? t[0] : 0) - c[0]) * a;
      c[1] += ((t ? t[1] : 0) - c[1]) * a;
      c[2] += ((t ? t[2] : 0) - c[2]) * a;
    }
  }

  /** add offsets on top of the current pose for one frame (used for run cycles, breathing) */
  add(n: JointName, x: number, y = 0, z = 0) {
    const c = this.cur[n];
    c[0] += x;
    c[1] += y;
    c[2] += z;
  }

  private lay: Partial<Record<JointName, [number, number, number]>> = {};
  /** an offset shown this frame only, on top of the pose; it does not build up (idles, breathing) */
  layer(n: JointName, x: number, y = 0, z = 0) {
    const l = (this.lay[n] ??= [0, 0, 0]);
    l[0] += x;
    l[1] += y;
    l[2] += z;
  }

  get(n: JointName) {
    return this.cur[n];
  }

  /** write the pose to the skeleton and plant the feet */
  apply(extraY = 0) {
    this.hold = null;
    for (const n of JOINTS) {
      const c = this.cur[n];
      const l = this.lay[n];
      if (l) {
        this.j[n].rotation.set(c[0] + l[0], c[1] + l[1], c[2] + l[2]);
        l[0] = l[1] = l[2] = 0;
      } else this.j[n].rotation.set(c[0], c[1], c[2]);
    }
    if (this.grounded) {
      // forward kinematics for both ankles in root space (sagittal + frontal lean of the hip chain)
      const hy = Math.min(this.ankleDrop('hipL', 'knL'), this.ankleDrop('hipR', 'knR'));
      // hy is the lowest ankle relative to the hips joint (negative); keep the sole on the ground
      this.j.hips.position.y = -hy + 0.075 + extraY;
    } else {
      this.j.hips.position.y = 0.95 + extraY;
    }
  }

  private ankleDrop(hip: 'hipL' | 'hipR', knee: 'knL' | 'knR'): number {
    const h = this.cur.hips;
    const a = this.cur[hip];
    const k = this.cur[knee];
    // direction of the thigh in hips space after X then Z rotation (YXZ subtleties ignored: small)
    _v1.set(0, -THIGH, 0);
    _v2.set(0, -SHIN, 0).applyAxisAngle(_v3.set(1, 0, 0), k[0]);
    _v1.add(_v2);
    _v1.applyAxisAngle(_v3.set(1, 0, 0), a[0]);
    _v1.applyAxisAngle(_v3.set(0, 0, 1), a[2]);
    _v1.y -= 0.02;
    _v1.applyAxisAngle(_v3.set(1, 0, 0), h[0]);
    _v1.applyAxisAngle(_v3.set(0, 0, 1), h[2]);
    return _v1.y;
  }

  /**
   * Two-bone IK: put both hands at a world-space target (cupped together), blended by weight.
   * Call after apply() and after the root transform for this frame is final.
   */
  reachHands(target: Vector3, weight: number, spread = 0.07) {
    if (weight <= 0) return;
    const chest = this.j.chest;
    chest.updateWorldMatrix(true, false);
    _v4.copy(target);
    chest.worldToLocal(_v4);
    this.solveArm('shL', 'elL', _v4, 1, weight, spread);
    this.solveArm('shR', 'elR', _v4, -1, weight, spread);
  }

  /**
   * Both hands on a bat handle: each hand gets its own point on the handle, and the skinned
   * model wraps the fingers round the handle axis. Call after apply().
   */
  holdBat(top: Vector3, bottom: Vector3, axis: Vector3, leftIsTop: boolean) {
    this.reachHand(false, leftIsTop ? top : bottom, 1);
    this.reachHand(true, leftIsTop ? bottom : top, 1);
    const h = this.holdBuf;
    h.left.copy(leftIsTop ? top : bottom);
    h.right.copy(leftIsTop ? bottom : top);
    h.axis.copy(axis);
    this.hold = h;
  }

  /** one arm only (bowler's appeal, umpire's finger...) to a world target */
  reachHand(right: boolean, target: Vector3, weight: number) {
    const chest = this.j.chest;
    chest.updateWorldMatrix(true, false);
    _v4.copy(target);
    chest.worldToLocal(_v4);
    if (right) this.solveArm('shR', 'elR', _v4, -1, weight, 0);
    else this.solveArm('shL', 'elL', _v4, 1, weight, 0);
  }

  private solveArm(sh: 'shL' | 'shR', el: 'elL' | 'elR', tLocal: Vector3, side: number, w: number, spread: number) {
    const S = this.j[sh].position;
    const total = UPPER + FORE + 0.06;
    _v1.copy(tLocal);
    _v1.x += side * spread;
    _v1.sub(S);
    let D = _v1.length();
    if (D < 1e-4) return;
    _v1.multiplyScalar(1 / D); // unit direction shoulder -> target
    D = Math.min(Math.max(D, 0.12), total - 0.012);
    const L2 = FORE + 0.06;
    const a = (UPPER * UPPER - L2 * L2 + D * D) / (2 * D);
    const h = Math.sqrt(Math.max(0, UPPER * UPPER - a * a));
    // pole vector: elbows out, down and slightly back
    _v2.set(side * 0.6, -0.75, -0.3);
    _v2.addScaledVector(_v1, -_v2.dot(_v1)).normalize();
    // elbow direction from the shoulder
    _v3.copy(_v1).multiplyScalar(a).addScaledVector(_v2, h);
    const elbowLen = _v3.length();
    _q1.setFromUnitVectors(DOWN, _v3.multiplyScalar(1 / elbowLen));
    // forearm direction in chest space, then in upper-arm space
    _v2.copy(_v1).multiplyScalar(D).addScaledVector(_v3, -elbowLen).normalize();
    _q2.copy(_q1).invert();
    _v2.applyQuaternion(_q2);
    _q2.setFromUnitVectors(DOWN, _v2);
    this.j[sh].quaternion.slerp(_q1, w);
    this.j[el].quaternion.slerp(_q2, w);
  }

  getHandWorld(right: boolean, out: Vector3): Vector3 {
    const h = right ? this.handR : this.handL;
    h.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(h.matrixWorld);
  }

  getHeadWorld(out: Vector3): Vector3 {
    this.head.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(this.head.matrixWorld);
  }
}

// ---------------------------------------------------------------------------
// Shared poses
// ---------------------------------------------------------------------------

export const POSE = {
  stand: { shL: [0.05, 0, 0.1], shR: [0.05, 0, -0.1], elL: [-0.15, 0, 0], elR: [-0.15, 0, 0] } as Pose,
  /** hands on knees, waiting */
  wait: {
    spine: [0.32, 0, 0],
    chest: [0.18, 0, 0],
    neck: [-0.35, 0, 0],
    hipL: [-0.5, 0, 0.16],
    hipR: [-0.5, 0, -0.16],
    knL: [0.62, 0, 0],
    knR: [0.62, 0, 0],
    anL: [-0.12, 0, 0],
    anR: [-0.12, 0, 0],
    shL: [-0.75, 0, 0.12],
    shR: [-0.75, 0, -0.12],
    elL: [-0.1, 0, 0],
    elR: [-0.1, 0, 0],
  } as Pose,
  /** slip cordon: low crouch, hands cupped in front */
  slip: {
    spine: [0.5, 0, 0],
    chest: [0.25, 0, 0],
    neck: [-0.6, 0, 0],
    hipL: [-1.15, 0, 0.28],
    hipR: [-1.15, 0, -0.28],
    knL: [1.5, 0, 0],
    knR: [1.5, 0, 0],
    anL: [-0.35, 0, 0],
    anR: [-0.35, 0, 0],
    shL: [-0.55, 0, -0.18],
    shR: [-0.55, 0, 0.18],
    elL: [-0.75, 0, 0],
    elR: [-0.75, 0, 0],
  } as Pose,
  /** wicketkeeper: full squat */
  keeper: {
    spine: [0.42, 0, 0],
    chest: [0.2, 0, 0],
    neck: [-0.55, 0, 0],
    hipL: [-1.75, 0, 0.42],
    hipR: [-1.75, 0, -0.42],
    knL: [2.25, 0, 0],
    knR: [2.25, 0, 0],
    anL: [-0.5, 0, 0],
    anR: [-0.5, 0, 0],
    shL: [-0.5, 0, -0.2],
    shR: [-0.5, 0, 0.2],
    elL: [-0.5, 0, 0],
    elR: [-0.5, 0, 0],
  } as Pose,
  /** athletic ready position used while moving to a catch */
  ready: {
    spine: [0.3, 0, 0],
    chest: [0.15, 0, 0],
    neck: [-0.4, 0, 0],
    hipL: [-0.7, 0, 0.22],
    hipR: [-0.7, 0, -0.22],
    knL: [0.95, 0, 0],
    knR: [0.95, 0, 0],
    anL: [-0.25, 0, 0],
    anR: [-0.25, 0, 0],
    shL: [-0.7, 0, 0.1],
    shR: [-0.7, 0, -0.1],
    elL: [-0.9, 0, 0],
    elR: [-0.9, 0, 0],
  } as Pose,
  celebrate: {
    spine: [-0.12, 0, 0],
    neck: [-0.2, 0, 0],
    shL: [-2.7, 0, 0.35],
    shR: [-2.7, 0, -0.35],
    elL: [-0.25, 0, 0],
    elR: [-0.25, 0, 0],
    hipL: [-0.1, 0, 0.1],
    hipR: [-0.1, 0, -0.1],
    knL: [0.15, 0, 0],
    knR: [0.15, 0, 0],
  } as Pose,
  /** hands on head */
  dejected: {
    spine: [0.12, 0, 0],
    neck: [0.3, 0, 0],
    shL: [-2.3, 0, 0.55],
    shR: [-2.3, 0, -0.55],
    elL: [-2.2, 0, 0],
    elR: [-2.2, 0, 0],
  } as Pose,
  /** both arms thrown up, leaning back: HOWZAT */
  appeal: {
    spine: [-0.2, 0, 0],
    neck: [-0.15, 0, 0],
    shL: [-2.85, 0, 0.3],
    shR: [-2.85, 0, -0.3],
    elL: [-0.05, 0, 0],
    elR: [-0.05, 0, 0],
    hipL: [-0.25, 0, 0.18],
    hipR: [-0.25, 0, -0.18],
    knL: [0.35, 0, 0],
    knR: [0.35, 0, 0],
  } as Pose,
  /** stretched out mid-dive (root is rolled sideways by the caller) */
  dive: {
    spine: [-0.12, 0, 0],
    neck: [-0.3, 0, 0],
    hipL: [0.1, 0, 0.12],
    hipR: [0.25, 0, -0.05],
    knL: [0.2, 0, 0],
    knR: [0.5, 0, 0],
    shL: [-2.6, 0, 0.3],
    shR: [-2.6, 0, -0.3],
  } as Pose,
  umpire: { shL: [0.25, 0, 0.12], shR: [0.25, 0, -0.12], elL: [-0.5, 0, -0.5], elR: [-0.5, 0, 0.5], spine: [0.08, 0, 0] } as Pose,
  umpireOut: { shR: [-2.75, 0, -0.1], elR: [-0.08, 0, 0], shL: [0.1, 0, 0.1], elL: [-0.15, 0, 0] } as Pose,
  umpireSix: { shL: [-3.0, 0, 0.12], shR: [-3.0, 0, -0.12] } as Pose,
  umpireFour: { shR: [-1.45, 0, -0.2], elR: [-0.1, 0, 0], shL: [0.1, 0, 0.1] } as Pose,
  nonStriker: {
    spine: [0.2, 0, 0],
    hipL: [-0.3, 0, 0.12],
    hipR: [-0.3, 0, -0.12],
    knL: [0.4, 0, 0],
    knR: [0.4, 0, 0],
    anL: [-0.1, 0, 0],
    anR: [-0.1, 0, 0],
    shL: [-0.35, 0, -0.25],
    shR: [-0.45, 0, 0.3],
    elL: [-0.7, 0, 0],
    elR: [-0.6, 0, 0],
  } as Pose,
};

/** layer a run cycle on top of the current pose. phase in radians, k = 0..1 effort */
export function addRunCycle(rig: CharacterRig, phase: number, k: number) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  rig.add('hipL', (-0.85 * s - 0.2) * k);
  rig.add('hipR', (0.85 * s - 0.2) * k);
  rig.add('knL', (0.3 + 1.25 * Math.max(0, c)) * k);
  rig.add('knR', (0.3 + 1.25 * Math.max(0, -c)) * k);
  rig.add('anL', 0.25 * s * k);
  rig.add('anR', -0.25 * s * k);
  rig.add('shL', 0.9 * s * k, 0, 0.08 * k);
  rig.add('shR', -0.9 * s * k, 0, -0.08 * k);
  rig.add('elL', -1.35 * k);
  rig.add('elR', -1.35 * k);
  rig.add('spine', 0.2 * k);
  rig.add('chest', 0, 0.22 * s * k, 0);
  rig.add('hips', 0, -0.12 * s * k, 0);
  rig.add('neck', -0.15 * k);
}

/** linear pose-to-pose blend into `out` */
export function mixPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  for (const n of JOINTS) {
    const pa = a[n];
    const pb = b[n];
    let o = out[n];
    if (!o) o = out[n] = [0, 0, 0];
    for (let i = 0; i < 3; i++) o[i] = (pa ? pa[i] : 0) + ((pb ? pb[i] : 0) - (pa ? pa[i] : 0)) * t;
  }
  return out;
}
