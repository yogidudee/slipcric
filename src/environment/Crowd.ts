import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, SphereGeometry, Texture } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';
import { CFG } from '../core/Config';
import { standHeight } from '../core/DeliverySim';

// what people actually wear to a ground: a lot of white, pale blue and grey, some team colours
const SHIRTS = ['#e9e6dc', '#dcd8cc', '#f1efe8', '#c9d4e2', '#9fb4cf', '#6f8db3', '#2f4a73', '#1c2f4f', '#8b8f96', '#5b6068', '#2a2d33', '#d6b23a', '#d6b23a', '#b9563f', '#7d8f6a', '#c9a98c', '#e3c9c0'];
const SKIN = ['#d9a57c', '#c28a5c', '#a36b43', '#7c4f31', '#e6bd9b', '#b27a50'];
const HAIR = ['#15100c', '#241811', '#3a2a1c', '#0b0b0d', '#5a4a3a', '#9a9a98'];

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/**
 * One tiling panel of seated spectators: 26 seats x 20 rows, each drawn as a person
 * (shoulders, arms, neck, head, hair or cap, lit from above) in front of a seat.
 * Mip-mapping blends it into a believable crowd at range.
 */
export function crowdTexture(seed: number, fill = 0.9): Texture {
  const S = 1024;
  const [c, g] = makeCanvas(S, S);
  const rnd = prand(seed);
  g.fillStyle = '#141a24';
  g.fillRect(0, 0, S, S);
  const cols = 26;
  const rows = 20;
  const cw = S / cols;
  const rh = S / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // concrete step and the row of seat backs
    g.fillStyle = '#1b222e';
    g.fillRect(0, y0 + rh * 0.78, S, rh * 0.22);
    for (let k = 0; k < cols; k++) {
      const x = k * cw + cw / 2;
      g.fillStyle = '#243a5e';
      g.fillRect(x - cw * 0.36, y0 + rh * 0.3, cw * 0.72, rh * 0.5);
      g.fillStyle = '#2c4772';
      g.fillRect(x - cw * 0.36, y0 + rh * 0.3, cw * 0.72, rh * 0.07);
    }
    for (let k = 0; k < cols; k++) {
      if (rnd() > fill) continue;
      const x = k * cw + cw / 2 + (rnd() - 0.5) * cw * 0.12;
      const lean = (rnd() - 0.5) * cw * 0.1;
      const shirt = SHIRTS[Math.floor(rnd() * SHIRTS.length)];
      const skin = SKIN[Math.floor(rnd() * SKIN.length)];
      const tall = 0.92 + rnd() * 0.16;
      const sh = y0 + rh * (0.5 - 0.06 * (tall - 1) * 5); // shoulder line
      // torso, lit from above: bright shoulders fading into the shade of the row in front
      const grd = g.createLinearGradient(0, sh, 0, y0 + rh * 1.05);
      grd.addColorStop(0, shade(shirt, 1.0));
      grd.addColorStop(0.45, shade(shirt, 0.78));
      grd.addColorStop(1, shade(shirt, 0.42));
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x - cw * 0.4, sh + rh * 0.1);
      g.quadraticCurveTo(x - cw * 0.38, sh, x - cw * 0.16, sh - rh * 0.02);
      g.lineTo(x + cw * 0.16, sh - rh * 0.02);
      g.quadraticCurveTo(x + cw * 0.38, sh, x + cw * 0.4, sh + rh * 0.1);
      g.lineTo(x + cw * 0.36, y0 + rh * 1.02);
      g.lineTo(x - cw * 0.36, y0 + rh * 1.02);
      g.closePath();
      g.fill();
      // arms: a darker edge either side, forearms on the lap for half of them
      g.fillStyle = shade(shirt, 0.62);
      g.fillRect(x - cw * 0.4, sh + rh * 0.12, cw * 0.09, rh * 0.3);
      g.fillRect(x + cw * 0.31, sh + rh * 0.12, cw * 0.09, rh * 0.3);
      if (rnd() < 0.5) {
        g.fillStyle = shade(skin, 0.8);
        g.fillRect(x - cw * 0.22, sh + rh * 0.36, cw * 0.44, rh * 0.07);
      }
      // neck and head
      const hy = sh - rh * 0.2;
      const hr = cw * 0.17;
      g.fillStyle = shade(skin, 0.7);
      g.fillRect(x + lean - hr * 0.45, hy + hr * 0.5, hr * 0.9, rh * 0.12);
      const hg = g.createLinearGradient(0, hy - hr, 0, hy + hr);
      hg.addColorStop(0, shade(skin, 1.08));
      hg.addColorStop(1, shade(skin, 0.72));
      g.fillStyle = hg;
      g.beginPath();
      g.ellipse(x + lean, hy, hr * 0.9, hr * 1.1, 0, 0, Math.PI * 2);
      g.fill();
      const top = rnd();
      if (top < 0.3) {
        // cap or sun hat
        const cap = rnd() < 0.55 ? '#e9e6dc' : SHIRTS[Math.floor(rnd() * SHIRTS.length)];
        g.fillStyle = cap;
        g.beginPath();
        g.ellipse(x + lean, hy - hr * 0.5, hr * 1.0, hr * 0.62, 0, Math.PI, Math.PI * 2);
        g.fill();
        g.fillRect(x + lean - hr * 1.2, hy - hr * 0.55, hr * 2.4, hr * 0.2);
      } else if (top < 0.93) {
        g.fillStyle = HAIR[Math.floor(rnd() * HAIR.length)];
        g.beginPath();
        g.ellipse(x + lean, hy - hr * 0.35, hr * 0.95, hr * 0.85, 0, Math.PI, Math.PI * 2);
        g.fill();
      }
    }
    // each row sits in the shadow of the one behind it
    const sg = g.createLinearGradient(0, y0 + rh * 0.7, 0, y0 + rh);
    sg.addColorStop(0, 'rgba(8,10,16,0)');
    sg.addColorStop(1, 'rgba(8,10,16,0.38)');
    g.fillStyle = sg;
    g.fillRect(0, y0 + rh * 0.7, S, rh * 0.3);
  }
  return canvasTexture(c, true, 8);
}

/** low-poly seated spectator: torso, head and two arms. aPart: 0 shirt, 1 skin, 2 arm */
function spectatorGeometry(): BufferGeometry {
  const part = (g: BufferGeometry, p: number) => {
    g.setAttribute('aPart', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(p), 1));
    return g;
  };
  const torso = new CylinderGeometry(0.2, 0.17, 0.56, 5, 1);
  torso.scale(1, 1, 0.62);
  torso.translate(0, 0.0, 0);
  const head = new SphereGeometry(0.105, 5, 3);
  head.scale(0.92, 1.12, 1);
  head.translate(0, 0.42, 0.01);
  const arm = (s: number) => {
    const a = new CylinderGeometry(0.05, 0.045, 0.42, 3, 1);
    a.translate(s * 0.24, 0.02, 0.03);
    return a;
  };
  const g = mergeGeometries([part(torso, 0), part(head, 1), part(arm(1), 2), part(arm(-1), 2)], false)!;
  return g;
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
  const geo = spectatorGeometry();
  const mat = new MeshStandardMaterial({ roughness: 1 });
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uExcite = uniforms.uExcite;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uExcite;\nattribute float aPart;\nvarying float vPart;\nvarying float vPh;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPart = aPart;
        vPh = 0.0;
        #ifdef USE_INSTANCING
          float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          float ph2 = fract(ph * 57.31);
          vPh = ph;
          // everybody has their own rhythm, and only some of them get up at all
          float keen = smoothstep(0.15, 0.6, uExcite * (0.55 + ph2));
          float beat = sin(uTime * (4.0 + ph * 5.0) + ph * 6.2831);
          float up = keen * (0.3 + 0.12 * max(0.0, beat));
          transformed.y += 0.012 * sin(uTime * (0.7 + ph2) + ph * 20.0) + up;
          if (aPart > 1.5) {
            // arms: thrown up when celebrating, or clapping in front of the chest
            float raise = keen * step(0.45, ph2);
            float clap = keen * (1.0 - step(0.45, ph2));
            transformed.y += raise * (0.42 + 0.08 * beat);
            transformed.x *= 1.0 - clap * (0.45 + 0.4 * max(0.0, beat));
            transformed.z += clap * 0.14;
          }
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPart;\nvarying float vPh;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 skinTone = mix(vec3(0.72, 0.5, 0.36), vec3(0.3, 0.19, 0.12), fract(vPh * 7.13));
        float isSkin = step(0.5, vPart) * (1.0 - step(1.5, vPart));
        diffuseColor.rgb = mix(diffuseColor.rgb, skinTone, isSkin);`,
      );
  };
  const mesh = new InstancedMesh(geo, mat, count);
  const rnd = prand(8);
  const m = new Matrix4();
  const sc = new Matrix4();
  const col = new Color();
  const cz = CFG.world.fieldCenterZ;
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    // fill the rows nearest the rope properly rather than dotting people over the whole tier
    const rad = 71.5 + Math.floor(rnd() * rnd() * 7) * 1.0;
    const y = standHeight(rad) + 0.5;
    const h = 0.9 + rnd() * 0.22;
    m.makeRotationY(a + Math.PI + (rnd() - 0.5) * 0.5);
    m.multiply(sc.makeScale(0.92 + rnd() * 0.2, h, 0.95 + rnd() * 0.15));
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
