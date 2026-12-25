import { BufferAttribute, BufferGeometry, Line, LineBasicMaterial, Vector3 } from 'three';

/**
 * Records the ball's path for the current delivery. Today it feeds the trajectory trail
 * (practice aid and developer view); the same buffer is the hook for a full replay later.
 */
export class ReplaySystem {
  line: Line;
  private pos: Float32Array;
  private n = 0;
  private readonly max = 900;
  private last = new Vector3(1e9, 0, 0);

  constructor() {
    this.pos = new Float32Array(this.max * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setDrawRange(0, 0);
    this.line = new Line(g, new LineBasicMaterial({ color: 0xc8f31d, transparent: true, opacity: 0.75 }));
    this.line.frustumCulled = false;
    this.line.visible = false;
  }

  clear() {
    this.n = 0;
    this.last.set(1e9, 0, 0);
    this.line.geometry.setDrawRange(0, 0);
  }

  record(p: Vector3) {
    if (this.n >= this.max || p.distanceToSquared(this.last) < 0.0225) return;
    this.last.copy(p);
    this.pos[this.n * 3] = p.x;
    this.pos[this.n * 3 + 1] = p.y;
    this.pos[this.n * 3 + 2] = p.z;
    this.n++;
    this.line.geometry.attributes.position.needsUpdate = true;
    this.line.geometry.setDrawRange(0, this.n);
  }
}
