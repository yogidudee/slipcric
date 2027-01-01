import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  EllipseCurve,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { CFG, Hand } from '../core/Config';
import { BatPose } from '../physics/BatCollision';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';
import { applySurface } from '../animation/Surface';
import { smoothstep } from '../core/Rng';

const B = CFG.bat;
/** drawn half-width: the legal maximum is 10.8 cm across. The hit test keeps its slightly wider blade (CFG.bat.halfWidth). */
const VW = 0.054;

/** blade outline: half-width at height fraction v (rounded toe, sloping shoulders) */
function halfWidthAt(v: number): number {
  let w = VW;
  if (v < 0.07) {
    const u = 1 - v / 0.07;
    w *= Math.sqrt(Math.max(0.05, 1 - u * u * 0.62));
  }
  if (v > 0.9) w = VW + (0.021 - VW) * smoothstep(0.9, 1, v);
  return w;
}
/** edge thickness */
function edgeAt(v: number): number {
  return 0.014 + 0.024 * Math.exp(-Math.pow((v - 0.33) / 0.34, 2));
}
/** spine height: the swell sits behind the sweet spot */
function spineAt(v: number): number {
  return 0.02 + 0.045 * Math.exp(-Math.pow((v - 0.32) / 0.27, 2));
}
/** gentle bow of the blade */
function bowAt(v: number): number {
  return 0.014 * Math.pow(v - 0.5, 2) * 4 - 0.006;
}

function buildBladeGeometry(): BufferGeometry {
  const L = B.bladeLength;
  const N = 34;
  const RING = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i <= N; i++) {
    const v = i / N;
    const y = v * L;
    const w = halfWidthAt(v);
    const te = edgeAt(v);
    const ts = Math.max(te + 0.002, spineAt(v));
    const z0 = bowAt(v);
    const push = (x: number, z: number, back: boolean) => {
      pos.push(x, y, z + z0);
      const u = (x / VW) * 0.5 + 0.5;
      uv.push(back ? 0.5 + u * 0.5 : u * 0.5, v);
    };
    // face (slightly convex), 5 points
    for (let k = 0; k < 5; k++) {
      const x = -w + (2 * w * k) / 4;
      push(x, 0.0035 * (1 - Math.pow(x / w, 2)), false);
    }
    // right edge
    push(w, 0, true);
    push(w, -te, true);
    // back with the spine ridge
    for (let k = 0; k < 5; k++) {
      const x = w - (2 * w * k) / 4;
      const t = 1 - Math.abs(x) / w;
      push(x, -te - (ts - te) * Math.pow(t, 0.85), true);
    }
    // left edge
    push(-w, -te, true);
    push(-w, 0, true);
  }
  const idx: number[] = [];
  const segs = [
    [0, 1], [1, 2], [2, 3], [3, 4], // face
    [5, 6], // right edge
    [7, 8], [8, 9], [9, 10], [10, 11], // back
    [12, 13], // left edge
  ];
  for (let i = 0; i < N; i++) {
    const a = i * RING;
    const b = (i + 1) * RING;
    for (const [p, q] of segs) idx.push(a + p, a + q, b + q, a + p, b + q, b + p);
  }
  // toe cap
  const c = pos.length / 3;
  pos.push(0, 0.002, -0.012 + bowAt(0));
  uv.push(0.75, 0);
  for (let k = 0; k < RING; k++) idx.push(c, k, (k + 1) % RING);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function paintWood(g: CanvasRenderingContext2D, x0: number, w: number, h: number, seed: number) {
  const rnd = prand(seed);
  const grd = g.createLinearGradient(x0, 0, x0 + w, 0);
  grd.addColorStop(0, '#c9a567');
  grd.addColorStop(0.5, '#e2c68c');
  grd.addColorStop(1, '#cdaa6d');
  g.fillStyle = grd;
  g.fillRect(x0, 0, w, h);
  // straight English-willow grain: 8-11 lines running the length of the blade
  const lines = 8 + Math.floor(rnd() * 4);
  for (let i = 0; i < lines; i++) {
    const bx = x0 + ((i + 0.5 + (rnd() - 0.5) * 0.5) / lines) * w;
    g.strokeStyle = `rgba(150,108,58,${0.22 + rnd() * 0.25})`;
    g.lineWidth = 1 + rnd() * 1.8;
    g.beginPath();
    for (let y = 0; y <= h; y += 16) {
      const x = bx + Math.sin(y * 0.006 + i) * 2.5 + (rnd() - 0.5) * 1.2;
      if (y === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  // fine fibres
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${120 + rnd() * 60},${90 + rnd() * 40},50,${0.03 + rnd() * 0.06})`;
    g.fillRect(x0 + rnd() * w, rnd() * h, 1, 6 + rnd() * 40);
  }
}

function buildBatTexture() {
  const W = 512;
  const H = 1024;
  const [c, g] = makeCanvas(W, H);
  const half = W / 2;
  const rnd = prand(77);
  paintWood(g, 0, half, H, 3);
  paintWood(g, half, half, H, 9);
  const yOf = (v: number) => (1 - v) * H;

  // ---- face (left half) ----
  // ball marks ("cherries") clustered around the middle, scuffing at the toe
  for (let i = 0; i < 26; i++) {
    const x = half * (0.5 + (rnd() - 0.5) * 0.7);
    const y = yOf(0.2 + rnd() * 0.32);
    const r = 14 + rnd() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(168,44,30,${0.1 + rnd() * 0.14})`);
    gr.addColorStop(1, 'rgba(168,44,30,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 220; i++) {
    g.fillStyle = `rgba(90,70,40,${0.05 + rnd() * 0.1})`;
    g.fillRect(rnd() * half, yOf(rnd() * 0.07), 2 + rnd() * 10, 1 + rnd() * 2);
  }
  // edge darkening on the face
  for (const x of [0, half - 10]) {
    const gr = g.createLinearGradient(x, 0, x + 10, 0);
    gr.addColorStop(x === 0 ? 0 : 1, 'rgba(110,80,40,0.35)');
    gr.addColorStop(x === 0 ? 1 : 0, 'rgba(110,80,40,0)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 10, H);
  }
  const sticker = (cx: number, top: number, hgt: number, wid: number) => {
    g.fillStyle = '#0c1a33';
    g.beginPath();
    (g as any).roundRect(cx - wid / 2, top, wid, hgt, 10);
    g.fill();
    g.fillStyle = '#c8f31d';
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      const y = top + 16 + i * 13;
      g.moveTo(cx - wid * 0.32, y);
      g.lineTo(cx, y + 11);
      g.lineTo(cx + wid * 0.32, y);
      g.lineTo(cx + wid * 0.32, y + 6);
      g.lineTo(cx, y + 17);
      g.lineTo(cx - wid * 0.32, y + 6);
      g.fill();
    }
    g.fillStyle = '#ffffff';
    g.font = 'italic 900 21px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('SWEET', cx, top + hgt - 34);
    g.fillStyle = '#c8f31d';
    g.fillText('SPOT', cx, top + hgt - 12);
  };
  sticker(half / 2, yOf(0.86), 118, 150);
  // splice V
  g.strokeStyle = 'rgba(96,66,30,0.7)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(half * 0.5 - 46, yOf(1));
  g.lineTo(half * 0.5, yOf(0.885));
  g.lineTo(half * 0.5 + 46, yOf(1));
  g.stroke();

  // ---- back (right half) ----
  const bx = half + half / 2;
  const sg = g.createLinearGradient(half, 0, W, 0);
  sg.addColorStop(0, 'rgba(60,40,15,0.28)');
  sg.addColorStop(0.5, 'rgba(255,245,215,0.16)');
  sg.addColorStop(1, 'rgba(60,40,15,0.28)');
  g.fillStyle = sg;
  g.fillRect(half, 0, half, H);
  // bold decal down the back: this is the side the behind-the-batsman camera sees
  g.fillStyle = '#0c1a33';
  g.beginPath();
  g.moveTo(bx - 26, yOf(0.9)); g.lineTo(bx + 26, yOf(0.9)); g.lineTo(bx + 44, yOf(0.3)); g.lineTo(bx, yOf(0.16)); g.lineTo(bx - 44, yOf(0.3));
  g.fill();
  g.fillStyle = '#c8f31d';
  g.beginPath();
  g.moveTo(bx - 10, yOf(0.88)); g.lineTo(bx + 10, yOf(0.88)); g.lineTo(bx + 20, yOf(0.34)); g.lineTo(bx, yOf(0.24)); g.lineTo(bx - 20, yOf(0.34));
  g.fill();
  g.fillStyle = '#c8f31d';
  g.fillRect(half, yOf(0.045), half, 14); // toe guard stripe
  g.fillRect(0, yOf(0.045), half, 14);
  sticker(bx, yOf(0.72), 118, 120);
  g.fillStyle = '#0c1a33';
  g.font = 'italic 800 15px system-ui, sans-serif';
  g.fillText('GRADE 1 · ENGLISH WILLOW', bx, yOf(0.47));
  g.fillStyle = 'rgba(200,243,29,0.85)';
  g.fillRect(bx - 50, yOf(0.455), 100, 4);
  return canvasTexture(c, false, 8);
}

function buildGripTexture() {
  const [c, g] = makeCanvas(64, 256);
  g.fillStyle = '#101826';
  g.fillRect(0, 0, 64, 256);
  for (let y = 0; y < 256; y += 8) {
    g.fillStyle = y % 48 < 8 ? '#c8f31d' : '#1c2a44';
    g.fillRect(0, y, 64, 3);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, y + 3, 64, 1);
  }
  return canvasTexture(c);
}

/** a padded batting glove wrapped round the handle; its back faces the camera (-Z) */
function buildGlove(white: MeshStandardMaterial, accent: MeshStandardMaterial, dark: MeshStandardMaterial): Group {
  const grp = new Group();
  const palm = new Mesh(new SphereGeometry(0.047, 14, 10), white);
  palm.scale.set(1.05, 1.0, 0.95);
  grp.add(palm);
  // segmented finger rolls across the back of the hand
  for (let i = 0; i < 4; i++) {
    const roll = new Mesh(new CylinderGeometry(0.0135, 0.0135, 0.082, 8), i % 2 ? accent : white);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, -0.03 + i * 0.022, -0.04 + Math.abs(i - 1.5) * -0.002);
    grp.add(roll);
    const tip = new Mesh(new SphereGeometry(0.0135, 8, 6), white);
    tip.position.set(0.041, -0.03 + i * 0.022, -0.04);
    grp.add(tip);
    const tip2 = tip.clone();
    tip2.position.x = -0.041;
    grp.add(tip2);
  }
  const thumb = new Mesh(new CylinderGeometry(0.014, 0.012, 0.06, 8), white);
  thumb.position.set(0.045, 0.035, 0.01);
  thumb.rotation.z = 0.6;
  grp.add(thumb);
  const cuff = new Mesh(new CylinderGeometry(0.04, 0.046, 0.06, 12), dark);
  cuff.name = 'cuff';
  grp.add(cuff);
  grp.traverse((o) => ((o as Mesh).castShadow = true));
  return grp;
}

const _m = new Matrix4();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const UP = new Vector3(0, 1, 0);

class ArmSegment {
  mesh: Mesh;
  constructor(mat: MeshStandardMaterial, r0: number, r1: number) {
    const g = new CylinderGeometry(r1, r0, 1, 12, 1);
    this.mesh = new Mesh(g, mat);
    this.mesh.castShadow = true;
  }
  set(from: Vector3, to: Vector3) {
    _d.subVectors(to, from);
    const len = _d.length();
    this.mesh.position.copy(from).addScaledVector(_d, 0.5);
    this.mesh.quaternion.setFromUnitVectors(UP, _d.multiplyScalar(1 / len));
    this.mesh.scale.set(1, len, 1);
  }
}

/**
 * The first-person bat: English-willow blade with a curved profile, thick edges, rounded
 * toe and a spine, rubber grip, twine binding, gloves and forearms. It is posed from the
 * same BatPose the collision code uses, then swung about the hands.
 */
export class CricketBat {
  /** everything that moves with the bat (add to scene) */
  root = new Group();
  /** forearms live in world space */
  arms = new Group();
  private swing = new Group();
  private model = new Group();
  private gloveTop: Group;
  private gloveBottom: Group;
  private fore: ArmSegment[] = [];
  private upper: ArmSegment[] = [];
  sweetViz = new Group();
  boxViz = new Group();
  private bladeMat: MeshStandardMaterial;

  constructor() {
    this.root.matrixAutoUpdate = false;
    this.root.add(this.swing);
    this.swing.add(this.model);
    this.model.position.y = -B.pivotLocalY;

    // willow: scanned grain relief and roughness under the painted face
    this.bladeMat = applySurface(new MeshStandardMaterial({ map: buildBatTexture(), roughness: 0.5, metalness: 0, side: DoubleSide }), { tex: './textures/pbr/wood_nr.jpg', scale: 2, strength: 1.5, uv: true });
    const blade = new Mesh(buildBladeGeometry(), this.bladeMat);
    blade.castShadow = true;
    this.model.add(blade);

    const L = B.bladeLength;
    const handle = new Mesh(
      new CylinderGeometry(B.handleRadius, B.handleRadius * 1.08, B.handleLength, 16),
      new MeshStandardMaterial({ map: buildGripTexture(), roughness: 0.9 }),
    );
    handle.position.set(0, L + B.handleLength / 2 - 0.012, -0.012);
    handle.castShadow = true;
    this.model.add(handle);
    const twine = new Mesh(new CylinderGeometry(B.handleRadius * 1.06, B.handleRadius * 1.2, 0.05, 14), new MeshStandardMaterial({ color: 0xe8e2d0, roughness: 1 }));
    twine.position.set(0, L + 0.012, -0.012);
    this.model.add(twine);
    const cap = new Mesh(new SphereGeometry(B.handleRadius * 1.15, 12, 8), new MeshStandardMaterial({ color: 0x0c1322, roughness: 0.8 }));
    cap.scale.y = 0.5;
    cap.position.set(0, L + B.handleLength - 0.012, -0.012);
    this.model.add(cap);

    const white = new MeshStandardMaterial({ color: 0xf2f1ec, roughness: 0.75 });
    const accent = new MeshStandardMaterial({ color: 0xc8f31d, roughness: 0.7 });
    const dark = new MeshStandardMaterial({ color: 0x14233f, roughness: 0.8 });
    this.gloveBottom = buildGlove(white, accent, dark);
    this.gloveBottom.position.set(0, L + 0.085, -0.012);
    this.gloveTop = buildGlove(white, accent, dark);
    this.gloveTop.position.set(0, L + 0.2, -0.012);
    this.model.add(this.gloveBottom, this.gloveTop);
    // bare bat: floating gloves without arms looked wrong in first person
    this.gloveBottom.visible = this.gloveTop.visible = false;

    const skin = new MeshStandardMaterial({ color: 0xc68642, roughness: 0.75 });
    const sleeve = new MeshStandardMaterial({ color: 0xd97a12, roughness: 0.85 });
    for (let i = 0; i < 2; i++) {
      const f = new ArmSegment(skin, 0.03, 0.038);
      const u = new ArmSegment(sleeve, 0.04, 0.047);
      this.fore.push(f);
      this.upper.push(u);
      this.arms.add(f.mesh, u.mesh);
    }

    // sweet-spot overlay (practice aid / debug): six, four and scoring ellipses on the face
    const ring = (k: number, color: number) => {
      const up = new EllipseCurve(0, 0, B.sweetAx * k, 1, 0, Math.PI * 2);
      const pts = up.getPoints(48).map((p) => new Vector3(p.x, p.y * (p.y >= 0 ? B.sweetByUp : B.sweetByDown) * k, 0));
      const g = new BufferGeometry().setFromPoints(pts);
      const l = new Line(g, new LineBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false }));
      l.position.set(0, B.sweetY, 0.006);
      l.renderOrder = 20;
      return l;
    };
    this.sweetViz.add(ring(0.316, 0xc8f31d), ring(0.632, 0xffffff));
    this.sweetViz.visible = false;
    this.model.add(this.sweetViz);

    // collision outline (debug)
    const hw = B.halfWidth;
    const outline = [
      new Vector3(-hw, 0, 0), new Vector3(hw, 0, 0), new Vector3(hw, L, 0), new Vector3(B.handleRadius, L, 0),
      new Vector3(B.handleRadius, L + B.handleLength, 0), new Vector3(-B.handleRadius, L + B.handleLength, 0),
      new Vector3(-B.handleRadius, L, 0), new Vector3(-hw, L, 0), new Vector3(-hw, 0, 0),
    ];
    const ol = new Line(new BufferGeometry().setFromPoints(outline), new LineBasicMaterial({ color: 0xff3b6b, depthTest: false }));
    ol.renderOrder = 21;
    this.boxViz.add(ol);
    this.boxViz.visible = false;
    this.model.add(this.boxViz);
  }

  /**
   * @param pose   aim pose shared with the collision system
   * @param swing  rotation about the hands (rad): + backswing, - follow-through
   * @param twist  roll of the blade about its long axis during the follow-through
   */
  /** top hand on the handle, and the handle direction (towards the top of the bat) */
  gripTopWorld(out: Vector3): Vector3 {
    return out.setFromMatrixPosition(this.gloveTop.matrixWorld);
  }
  handleAxisWorld(out: Vector3): Vector3 {
    out.setFromMatrixPosition(this.gloveTop.matrixWorld);
    return out.sub(_a.setFromMatrixPosition(this.gloveBottom.matrixWorld)).normalize();
  }

  /** world position of the hands on the handle */
  gripWorld(out: Vector3): Vector3 {
    return out.setFromMatrixPosition(this.gloveBottom.matrixWorld);
  }

  update(pose: BatPose, swing: number, twist: number, hand: Hand, eye: Vector3, roll = 0) {
    const k = B.pivotLocalY - B.sweetY;
    _a.copy(pose.origin).addScaledVector(pose.Y, k);
    _m.makeBasis(pose.X, pose.Y, pose.Z);
    _m.setPosition(_a);
    this.root.matrix.copy(_m);
    this.root.matrixWorldNeedsUpdate = true;
    this.swing.rotation.set(swing, twist, roll);
    this.root.updateMatrixWorld(true);

    // forearms: from each glove's cuff back towards the batsman's shoulders (below the camera)
    const gloves = [this.gloveBottom, this.gloveTop];
    for (let i = 0; i < 2; i++) {
      const gl = gloves[i];
      // bottom hand = dominant hand (right for a right-hander)
      const side = (i === 0 ? 1 : -1) * hand;
      _a.setFromMatrixPosition(gl.matrixWorld);
      // only a short forearm is ever seen: it heads back towards the body below the view
      _b.set(eye.x + (0.2 + side * 0.12) * hand, eye.y - 0.75, eye.z - 0.3);
      _c.subVectors(_b, _a);
      const d = _c.length();
      _c.multiplyScalar(Math.min(0.24, d * 0.6) / d);
      const ex = _a.x + _c.x;
      const ey = _a.y + _c.y;
      const ez = _a.z + _c.z;
      const cuff = gl.getObjectByName('cuff')!;
      cuff.visible = false;
      _c.set(ex, ey, ez);
      // point the cuff down the forearm
      gl.worldToLocal(_c);
      cuff.position.copy(_c).normalize().multiplyScalar(0.055);
      cuff.quaternion.setFromUnitVectors(UP, _c.normalize());
      _c.set(ex, ey, ez);
      this.fore[i].mesh.visible = false; // gloves only: bare stub arms read as sticks
      this.upper[i].mesh.visible = false;
    }
  }
}
