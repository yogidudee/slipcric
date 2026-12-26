import { Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, TextureLoader, Vector2 } from 'three';
import { CFG } from '../core/Config';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';

const LEN = 24.4;

/** The 22-yard strip: dry straw-coloured clay, wear at both ends, cracks, and accurate white creases. */
export function createPitch(): Mesh {
  const W = 384;
  const H = 3072;
  const [c, g] = makeCanvas(W, H);
  const w = CFG.world;
  const halfW = w.pitchHalfWidth;
  const zMin = w.fieldCenterZ - LEN / 2;
  const px = (x: number) => ((x + halfW) / (halfW * 2)) * W;
  const py = (z: number) => ((z - zMin) / LEN) * H;
  const sx = W / (halfW * 2);
  const sy = H / LEN;
  const rnd = prand(42);

  const base = g.createLinearGradient(0, 0, W, 0);
  base.addColorStop(0, '#ab9668');
  base.addColorStop(0.5, '#bda977');
  base.addColorStop(1, '#a89365');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  // rolled-in mottling
  for (let i = 0; i < 16000; i++) {
    const l = rnd();
    g.fillStyle = l < 0.5 ? `rgba(120,100,60,${0.03 + rnd() * 0.05})` : `rgba(240,228,190,${0.03 + rnd() * 0.05})`;
    g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 5, 1 + rnd() * 9);
  }
  // roller lanes
  for (let i = 0; i < 7; i++) {
    g.fillStyle = `rgba(255,245,210,${0.035 + rnd() * 0.03})`;
    g.fillRect((i / 7) * W + rnd() * 10, 0, W / 16, H);
  }
  // wear: bowlers' footmarks and batting-crease scuffing at both ends, and a good-length rough
  const wear = (x: number, z: number, rx: number, rz: number, a: number, tone = '112,92,58') => {
    g.save();
    g.translate(px(x), py(z));
    g.scale(rx * sx, rz * sy);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${tone},${a})`);
    gr.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = gr;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  for (const end of [0, -w.pitchLength]) {
    const dir = end === 0 ? -1 : 1;
    wear(0.0, end + dir * 1.1, 0.7, 0.9, 0.5);
    wear(0.55, end + dir * 1.3, 0.35, 0.8, 0.45);
    wear(-0.55, end + dir * 1.3, 0.35, 0.8, 0.45);
    wear(0, end + dir * 5.5, 0.6, 2.4, 0.22, '150,128,84');
    for (let i = 0; i < 26; i++) wear((rnd() - 0.5) * 1.6, end + dir * (0.5 + rnd() * 2.2), 0.05 + rnd() * 0.09, 0.06 + rnd() * 0.16, 0.25 + rnd() * 0.3, '96,78,48');
  }
  // cracks
  g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    let x = rnd() * W;
    let y = rnd() * H;
    g.strokeStyle = `rgba(74,60,36,${0.35 + rnd() * 0.3})`;
    g.lineWidth = 0.6 + rnd() * 1.1;
    g.beginPath();
    g.moveTo(x, y);
    const steps = 4 + Math.floor(rnd() * 9);
    let ang = rnd() * Math.PI * 2;
    for (let k = 0; k < steps; k++) {
      ang += (rnd() - 0.5) * 1.4;
      x += Math.cos(ang) * (6 + rnd() * 16);
      y += Math.sin(ang) * (10 + rnd() * 34);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // creases (5 cm whitewash, slightly worn)
  const line = (x0: number, z0: number, x1: number, z1: number) => {
    const t = 0.05;
    const ax = Math.min(x0, x1);
    const az = Math.min(z0, z1);
    const lw = Math.max(Math.abs(x1 - x0), t);
    const lh = Math.max(Math.abs(z1 - z0), t);
    g.fillStyle = 'rgba(250,250,244,0.95)';
    g.fillRect(px(ax - (lw === t ? t / 2 : 0)), py(az - (lh === t ? t / 2 : 0)), lw * sx, lh * sy);
  };
  for (const end of [0, -w.pitchLength]) {
    const dir = end === 0 ? -1 : 1;
    line(-1.32, end, 1.32, end); // bowling crease
    line(-halfW, end + dir * w.creaseDist, halfW, end + dir * w.creaseDist); // popping crease
    for (const x of [-1.32, 1.32]) line(x, end + dir * w.creaseDist, x, end - dir * 1.22); // return creases
  }
  // scuff the whitewash where feet land
  for (let i = 0; i < 500; i++) {
    const end = rnd() < 0.5 ? 0 : -w.pitchLength;
    const dir = end === 0 ? -1 : 1;
    g.fillStyle = `rgba(190,172,128,${0.2 + rnd() * 0.4})`;
    g.fillRect(px((rnd() - 0.5) * 1.6), py(end + dir * (w.creaseDist + (rnd() - 0.5) * 0.1)), 1 + rnd() * 4, 1 + rnd() * 3);
  }
  // soft blend into the outfield at the edges
  for (const [x0, x1] of [[0, 10], [W, W - 10]] as const) {
    const gr = g.createLinearGradient(x0, 0, x1, 0);
    gr.addColorStop(0, 'rgba(88,140,62,0.9)');
    gr.addColorStop(1, 'rgba(88,140,62,0)');
    g.fillStyle = gr;
    g.fillRect(Math.min(x0, x1), 0, 10, H);
  }

  const tex = canvasTexture(c, false, 16);
  // scanned dry ground (Poly Haven "dry_ground_01", CC0): fine cracks as relief and as grain
  const loader = new TextureLoader();
  const nor = loader.load('./textures/pitch_normal.jpg');
  nor.wrapS = nor.wrapT = RepeatWrapping;
  nor.repeat.set(2.5, 20);
  nor.anisotropy = 8;
  const det = loader.load('./textures/pitch_detail.jpg');
  det.wrapS = det.wrapT = RepeatWrapping;
  det.anisotropy = 8;
  const mat = new MeshStandardMaterial({ map: tex, normalMap: nor, normalScale: new Vector2(0.7, 0.7), roughness: 0.95, color: 0xd6c9b4 });
  const uDet = { value: det };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDet = uDet;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uDet;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(vec3(1.0), texture2D(uDet, vMapUv * vec2(2.5, 20.0)).rgb * 2.0, 0.75);');
  };
  const mesh = new Mesh(new PlaneGeometry(halfW * 2, LEN), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.006, w.fieldCenterZ);
  mesh.receiveShadow = true;
  return mesh;
}
