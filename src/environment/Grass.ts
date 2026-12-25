import { BufferAttribute, BufferGeometry, CircleGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { CFG } from '../core/Config';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';

function grassDetail() {
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  const rnd = prand(11);
  g.fillStyle = '#e4ebe0';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const l = 190 + rnd() * 65;
    g.fillStyle = `rgba(${l * 0.86},${l},${l * 0.78},${0.25 + rnd() * 0.4})`;
    g.fillRect(rnd() * S, rnd() * S, 1, 1 + rnd() * 3);
  }
  for (let i = 0; i < 60; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 6 + rnd() * 18;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rnd() < 0.5 ? '120,140,90' : '255,255,235'},0.12)`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return canvasTexture(c, true, 8);
}

/**
 * Outfield with mown stripes. The stripes are baked into vertex colours on a coarse grid
 * (no extra texture lookups), and a small tiling detail map adds blade-level texture up close.
 */
export function createGrass(): Group {
  const grp = new Group();
  const cz = CFG.world.fieldCenterZ;
  const CELL = 6.5;
  const N = 24; // cells each way from the centre
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const cA = new Color(0x4f9a3c);
  const cB = new Color(0x448a33);
  const cOut = new Color(0x3f7a2d);
  const tmp = new Color();
  for (let i = -N; i < N; i++) {
    for (let j = -N; j < N; j++) {
      const x0 = i * CELL;
      const z0 = cz + j * CELL;
      const mid = Math.hypot(x0 + CELL / 2, j * CELL + CELL / 2);
      // chequerboard mowing inside the rope, plain grass outside
      tmp.copy((i + j) & 1 ? cA : cB);
      if (mid > CFG.world.boundaryRadius + 2) tmp.copy(cOut);
      const quad = [
        [x0, z0], [x0, z0 + CELL], [x0 + CELL, z0 + CELL],
        [x0, z0], [x0 + CELL, z0 + CELL], [x0 + CELL, z0],
      ];
      for (const [x, z] of quad) {
        pos.push(x, 0, z);
        col.push(tmp.r, tmp.g, tmp.b);
        uv.push(x / 3.2, z / 3.2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  const mat = new MeshStandardMaterial({ map: grassDetail(), vertexColors: true, roughness: 0.95, metalness: 0 });
  const mesh = new Mesh(g, mat);
  mesh.receiveShadow = true;
  grp.add(mesh);

  // 30-yard circle markers
  const dots = new InstancedMesh(new CircleGeometry(0.11, 10), new MeshBasicMaterial({ color: 0xf4f4f0 }), 72);
  const m = new Matrix4();
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    m.makeRotationX(-Math.PI / 2);
    m.setPosition(Math.sin(a) * 27.4, 0.012, cz + Math.cos(a) * 27.4);
    dots.setMatrixAt(i, m);
  }
  grp.add(dots);
  return grp;
}
