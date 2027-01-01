import { BufferAttribute, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from 'three';
import type { CharacterRig } from '../animation/CharacterRig';

const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _m = new Matrix4();
const UP = new Vector3(0, 1, 0);

/**
 * A small dark patch under every shoe of every player: the contact shadow that pins a figure
 * to the turf. One instanced draw call; each patch fades and spreads as its foot leaves the ground.
 */
export class ContactShadows {
  mesh: InstancedMesh;
  private fade: InstancedBufferAttribute;
  constructor(private rigs: CharacterRig[]) {
    const geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.fade = new InstancedBufferAttribute(new Float32Array(rigs.length * 2), 1);
    geo.setAttribute('aFade', this.fade);
    geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2));
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: 'attribute float aFade; varying float vF; varying vec2 vU; void main(){ vF = aFade; vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vF; varying vec2 vU; void main(){ float a = smoothstep(1.0, 0.0, length(vU)); gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * vF); }',
    });
    this.mesh = new InstancedMesh(geo, mat, rigs.length * 2);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** @param strength overall darkness (day sun vs. four overlapping floodlights) */
  update(strength: number) {
    let i = 0;
    for (const rig of this.rigs) {
      const root = rig.root;
      const yaw = root.rotation.y;
      for (const name of ['anL', 'anR'] as const) {
        _p.setFromMatrixPosition(rig.j[name].matrixWorld);
        const lift = Math.max(0, _p.y - 0.11);
        const f = root.visible ? Math.max(0, 1 - lift / 0.28) : 0;
        // the shoe points forward of the ankle
        _p.x += Math.sin(yaw) * 0.07;
        _p.z += Math.cos(yaw) * 0.07;
        _p.y = 0.013;
        _q.setFromAxisAngle(UP, yaw);
        _s.set(0.21 + lift * 0.5, 1, 0.4 + lift * 0.5);
        this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
        this.fade.setX(i, f * strength);
        i++;
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fade.needsUpdate = true;
  }
}
