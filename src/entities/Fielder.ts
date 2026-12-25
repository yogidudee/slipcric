import { Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { CharacterRig } from '../animation/CharacterRig';
import { poseFielder, yawTowards } from '../animation/FieldingAnimation';
import type { FielderState } from '../systems/CatchingSystem';
import { blobTexture } from '../core/TextureUtils';
import { fielderKit } from './Kits';
import { CFG } from '../core/Config';

let shadowMat: MeshBasicMaterial | null = null;
export function blobShadow(size = 1.1): Mesh {
  if (!shadowMat) shadowMat = new MeshBasicMaterial({ map: blobTexture(64, 'rgba(0,0,0,0.5)'), transparent: true, depthWrite: false });
  const m = new Mesh(new PlaneGeometry(size, size), shadowMat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.011;
  m.renderOrder = 1;
  return m;
}

/** Visual for one fielder (keeper, slips, gully, ring fielders). */
export class Fielder {
  rig: CharacterRig;
  shadow = blobShadow();
  private seed: number;

  constructor(public state: FielderState, index: number) {
    const keeper = state.role === 'keeper';
    this.rig = new CharacterRig(fielderKit(index, keeper ? { gloves: 'keeper', pads: true, cap: 0x0f2445 } : {}));
    this.seed = index * 1.7;
  }

  update(dt: number, alert: number) {
    const f = this.state;
    const root = this.rig.root;
    if (f.action !== 'chasing' && f.action !== 'holding') {
      // watch the batsman
      root.rotation.y = yawTowards(f.pos.x, f.pos.z, 0, CFG.bat.planeZ);
    }
    poseFielder(this.rig, f, dt, alert, this.seed);
    this.shadow.position.x = root.position.x;
    this.shadow.position.z = root.position.z;
  }

  handsWorld(out: Vector3): Vector3 {
    this.rig.root.updateMatrixWorld(true);
    const a = this.rig.getHandWorld(true, out);
    const b = this.rig.getHandWorld(false, _tmp);
    return a.add(b).multiplyScalar(0.5);
  }
}
const _tmp = new Vector3();
