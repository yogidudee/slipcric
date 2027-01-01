import { Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three';
import { CFG } from '../core/Config';
import { applySurface } from '../animation/Surface';
import { blobTexture, canvasTexture, makeCanvas, prand } from '../core/TextureUtils';
import type { BallState } from '../physics/BallPhysics';
import { clamp } from '../core/Rng';

function ballTexture() {
  const W = 512;
  const H = 256;
  const [c, g] = makeCanvas(W, H);
  const rnd = prand(5);
  g.fillStyle = '#a5141b';
  g.fillRect(0, 0, W, H);
  // leather mottling and a little wear on one side
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(${60 + rnd() * 60},0,0,${0.05 + rnd() * 0.08})`;
    g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 5, 2 + rnd() * 4);
  }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(210,150,130,${0.03 + rnd() * 0.06})`;
    g.fillRect(rnd() * W * 0.5, H * 0.1 + rnd() * H * 0.25, 3 + rnd() * 14, 1 + rnd() * 2);
  }
  // seam: raised centre line with three rows of stitching either side
  const mid = H / 2;
  g.fillStyle = '#7d0d12';
  g.fillRect(0, mid - 13, W, 26);
  g.fillStyle = '#e9e2cf';
  g.fillRect(0, mid - 1, W, 2);
  for (const off of [-9, -5, 5, 9]) {
    for (let x = 0; x < W; x += 7) {
      g.save();
      g.translate(x + 3, mid + off);
      g.rotate(off > 0 ? 0.6 : -0.6);
      g.fillRect(-2.5, -0.9, 5, 1.8);
      g.restore();
    }
  }
  // gold stamp
  g.fillStyle = 'rgba(214,178,94,0.8)';
  g.font = 'italic 700 15px system-ui, sans-serif';
  g.fillText('SWEET SPOT · 156g', 40, mid + 52);
  return canvasTexture(c, false, 4);
}

const _q = new Quaternion();
const _ax = new Vector3();

/** Red leather ball with seam and stitching, real spin, and a soft ground shadow. */
export class CricketBall {
  group = new Group();
  mesh: Mesh;
  shadow: Mesh;
  private shadowMat: MeshBasicMaterial;

  constructor() {
    // lacquered leather: a raised, stitched seam, one side kept polished and the other scuffed
    const mat = applySurface(new MeshStandardMaterial({ map: ballTexture(), roughness: 0.75, metalness: 0, emissive: 0x3a0306, emissiveIntensity: 0.35 }), { tex: './textures/pbr/ball_nr.jpg', scale: 1, strength: 1.4, uv: true });
    this.mesh = new Mesh(new SphereGeometry(CFG.world.ballRadius, 28, 18), mat);
    this.mesh.castShadow = true;
    // seam upright, pointing down the pitch
    this.mesh.rotation.set(0, 0, Math.PI / 2);
    this.group.add(this.mesh);
    this.shadowMat = new MeshBasicMaterial({ map: blobTexture(64), transparent: true, depthWrite: false, opacity: 0.8 });
    this.shadow = new Mesh(new PlaneGeometry(1, 1), this.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 2;
    this.group.add(this.shadow);
  }

  /** copy physics state to the visuals. `alpha` interpolates between the last two physics steps */
  sync(b: BallState, alpha: number, dt: number, eye: Vector3) {
    const m = this.mesh;
    if (b.held) m.position.copy(b.pos);
    else m.position.lerpVectors(b.prev, b.pos, alpha);
    if (!b.held && b.spinRate > 0) {
      _ax.copy(b.spinAxis);
      if (_ax.lengthSq() < 0.5) _ax.set(1, 0, 0);
      _q.setFromAxisAngle(_ax, b.spinRate * dt);
      m.quaternion.premultiply(_q);
    }
    // far away the ball is only a pixel or two wide on a phone: keep it readable, true size up close
    const d = m.position.distanceTo(eye);
    m.scale.setScalar(clamp(d * 0.12, 1, 2.3));
    const h = Math.max(0, m.position.y - CFG.world.ballRadius);
    const s = 0.11 + h * 0.14;
    this.shadow.position.set(m.position.x, 0.012, m.position.z);
    this.shadow.scale.set(s * m.scale.x, s * m.scale.x, 1);
    this.shadowMat.opacity = clamp(0.85 - h * 0.25, 0.12, 0.85);
  }

  resetSeam() {
    this.mesh.rotation.set(0, 0, Math.PI / 2);
  }
}
