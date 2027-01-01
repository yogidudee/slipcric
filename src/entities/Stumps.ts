import { SURFACES, applySurface } from '../animation/Surface';
import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry } from 'three';
import { CFG } from '../core/Config';
import { StumpsState, stumpX } from '../physics/WicketPhysics';

const wood = applySurface(new MeshStandardMaterial({ color: 0xe9d8a6, roughness: 0.6 }), { ...SURFACES.wood, scale: 14, wear: [0.04, 0.1, 0.5, 0, 1, 0], wearTint: 0x8d7a52 });
const band = new MeshStandardMaterial({ color: 0xc8f31d, roughness: 0.5, emissive: 0x2a3305 });
const bailMat = applySurface(new MeshStandardMaterial({ color: 0xf0e2b6, roughness: 0.55 }), { ...SURFACES.wood, scale: 30 });

/** Three stumps and two separate bails. Driven by StumpsState so a hit sends them flying. */
export class Stumps {
  group = new Group();
  private stumps: Group[] = [];
  private bails: Group[] = [];

  constructor(z: number) {
    const w = CFG.world;
    this.group.position.z = z;
    for (let i = 0; i < 3; i++) {
      const s = new Group();
      const shaft = new Mesh(new CylinderGeometry(w.stumpRadius, w.stumpRadius, w.stumpHeight, 14), wood);
      shaft.position.y = w.stumpHeight / 2;
      shaft.castShadow = true;
      const top = new Mesh(new SphereGeometry(w.stumpRadius, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), wood);
      top.position.y = w.stumpHeight;
      top.scale.y = 0.5;
      const ring = new Mesh(new CylinderGeometry(w.stumpRadius * 1.04, w.stumpRadius * 1.04, 0.07, 14), band);
      ring.position.y = w.stumpHeight * 0.72;
      s.add(shaft, top, ring);
      s.position.x = stumpX(i);
      this.stumps.push(s);
      this.group.add(s);
    }
    for (let i = 0; i < 2; i++) {
      const b = new Group();
      const barrel = new Mesh(new CylinderGeometry(0.0085, 0.0085, 0.062, 10), bailMat);
      barrel.rotation.z = Math.PI / 2;
      const mid = new Mesh(new SphereGeometry(0.011, 10, 8), bailMat);
      mid.scale.x = 1.5;
      const sp1 = new Mesh(new CylinderGeometry(0.005, 0.005, 0.11, 8), bailMat);
      sp1.rotation.z = Math.PI / 2;
      b.add(barrel, mid, sp1);
      b.traverse((o) => ((o as Mesh).castShadow = true));
      this.bails.push(b);
      this.group.add(b);
    }
  }

  sync(s: StumpsState) {
    for (let i = 0; i < 3; i++) this.stumps[i].rotation.set(s.tiltX[i], 0, s.tiltZ[i]);
    for (let i = 0; i < 2; i++) {
      const b = s.bails[i];
      this.bails[i].position.set(b.pos.x, b.pos.y, b.pos.z - s.z);
      this.bails[i].rotation.set(b.rot.x, b.rot.y, b.rot.z);
    }
  }
}
