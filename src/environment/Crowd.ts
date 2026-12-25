import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshLambertMaterial, Texture } from 'three';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';
import { CFG } from '../core/Config';
import { standHeight } from '../core/DeliverySim';

const SHIRTS = ['#f4f4f0', '#e9e9e2', '#15335f', '#1f4d8f', '#c8f31d', '#d97a12', '#c9342c', '#8a8f98', '#2c2f36', '#f0c53a', '#6fb7e8', '#ffffff'];
const SKIN = ['#e0ac7e', '#c68642', '#8d5524', '#f1c9a5', '#a86e3c'];

/** One tiling panel of seated spectators: 26 seats x 20 rows. Mip-mapping turns it into crowd "noise" at range. */
export function crowdTexture(seed: number, fill = 0.9): Texture {
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  const rnd = prand(seed);
  g.fillStyle = '#18202e';
  g.fillRect(0, 0, S, S);
  const cols = 26;
  const rows = 20;
  const cw = S / cols;
  const rh = S / rows;
  for (let r = 0; r < rows; r++) {
    // seat row shading: step riser dark, seats lighter
    g.fillStyle = '#222c3f';
    g.fillRect(0, r * rh + rh * 0.55, S, rh * 0.45);
    for (let k = 0; k < cols; k++) {
      const x = k * cw + cw / 2;
      const y = r * rh;
      if (rnd() > fill) {
        g.fillStyle = '#2b4f86';
        g.fillRect(x - cw * 0.32, y + rh * 0.4, cw * 0.64, rh * 0.5);
        continue;
      }
      g.fillStyle = SHIRTS[Math.floor(rnd() * SHIRTS.length)];
      g.beginPath();
      (g as any).roundRect(x - cw * 0.36, y + rh * 0.42, cw * 0.72, rh * 0.62, 3);
      g.fill();
      g.fillStyle = SKIN[Math.floor(rnd() * SKIN.length)];
      g.beginPath();
      g.arc(x + (rnd() - 0.5) * 2, y + rh * 0.3, cw * 0.2, 0, Math.PI * 2);
      g.fill();
      if (rnd() < 0.35) {
        g.fillStyle = rnd() < 0.5 ? '#f4f4f0' : '#15335f';
        g.fillRect(x - cw * 0.2, y + rh * 0.13, cw * 0.4, rh * 0.12); // cap / hat
      }
    }
  }
  return canvasTexture(c, true, 8);
}

export interface CrowdLayer {
  mesh: InstancedMesh;
  /** 0 calm .. 1 on their feet */
  setExcitement(v: number, time: number): void;
}

/**
 * A few thousand instanced spectators in the front rows. They add parallax up close and
 * bounce in the vertex shader when the crowd goes up - no per-frame CPU work.
 */
export function createCrowdLayer(count: number): CrowdLayer {
  const geo = new BoxGeometry(0.46, 0.72, 0.3);
  const mat = new MeshLambertMaterial();
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uExcite = uniforms.uExcite;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uExcite;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          float wave = max(0.0, sin(uTime * (5.0 + ph * 4.0) + ph * 6.2831));
          transformed.y += (0.03 * sin(uTime * 1.3 + ph * 20.0) + wave * (0.25 + ph * 0.35) * uExcite);
        #endif`,
      );
  };
  const mesh = new InstancedMesh(geo, mat, count);
  const rnd = prand(8);
  const m = new Matrix4();
  const col = new Color();
  const cz = CFG.world.fieldCenterZ;
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    // skip the sight-screen gaps at both ends
    const rad = 71.6 + Math.floor(rnd() * 14) * 1.25;
    const y = standHeight(rad) + 0.55;
    m.makeRotationY(a + Math.PI);
    m.setPosition(Math.sin(a) * rad, y, cz + Math.cos(a) * rad);
    mesh.setMatrixAt(i, m);
    col.set(SHIRTS[Math.floor(rnd() * SHIRTS.length)]);
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return {
    mesh,
    setExcitement(v, time) {
      uniforms.uExcite.value = v;
      uniforms.uTime.value = time;
    },
  };
}
