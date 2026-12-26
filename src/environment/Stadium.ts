import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Scene,
  TorusGeometry,
  Vector2,
} from 'three';
import { CFG } from '../core/Config';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';
import { createGrass } from './Grass';
import { createPitch } from './Pitch';
import { CrowdLayer, createCrowdLayer, crowdTexture } from './Crowd';
import { standHeight } from '../core/DeliverySim';

const BRANDS = ['VOLTA ENERGY', 'KESTREL AIR', 'NIMBUS COLA', 'ORBITAL BANK', 'PEAK SPORTS', 'LUMEN MOBILE', 'SWEET SPOT', 'HALCYON TYRES', 'NORTHWIND', 'TERRA FOODS'];
const BRAND_BG = ['#0c1a33', '#f4f4f0', '#c8f31d', '#102a52', '#111318', '#f4f4f0', '#0c1a33', '#c9342c', '#f4f4f0', '#1c6b4a'];
const BRAND_FG = ['#c8f31d', '#0c1a33', '#0c1a33', '#ffffff', '#c8f31d', '#c9342c', '#ffffff', '#ffffff', '#15335f', '#f4f4f0'];

function boardsTexture() {
  const W = 4096;
  const H = 64;
  const [c, g] = makeCanvas(W, H);
  const n = BRANDS.length;
  const w = W / n;
  for (let i = 0; i < n; i++) {
    g.fillStyle = BRAND_BG[i];
    g.fillRect(i * w, 0, w, H);
    g.fillStyle = BRAND_FG[i];
    g.font = 'italic 900 40px system-ui, "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(BRANDS[i], i * w + w / 2, H / 2 + 2);
    g.fillRect(i * w + 14, H / 2 - 4, 26, 8);
    g.fillRect((i + 1) * w - 40, H / 2 - 4, 26, 8);
  }
  return canvasTexture(c, true, 8);
}

function windowsTexture(lit: number, seed: number, wall = '#5d6a7c', pane = '#3c4758') {
  const [c, g] = makeCanvas(64, 128);
  const rnd = prand(seed);
  g.fillStyle = wall;
  g.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 128; y += 8) for (let x = 4; x < 64; x += 8) {
    g.fillStyle = rnd() < lit ? '#ffe2a6' : pane;
    g.fillRect(x, y, 5, 5);
  }
  return canvasTexture(c, true, 2);
}

function lampTexture() {
  const [c, g] = makeCanvas(128, 64);
  g.fillStyle = '#1b1f27';
  g.fillRect(0, 0, 128, 64);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
    const gr = g.createRadialGradient(x * 16 + 8, y * 16 + 8, 0, x * 16 + 8, y * 16 + 8, 7);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.6, '#fff3d2');
    gr.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = gr;
    g.fillRect(x * 16, y * 16, 16, 16);
  }
  return canvasTexture(c);
}

export interface StadiumOptions {
  crowdInstances: number;
}

/**
 * International ground built procedurally: striped outfield, worn pitch, rope, LED boards,
 * two seating tiers full of spectators, roof, floodlight towers, big screens, sight screens,
 * pavilion, flags and a hazy skyline.
 */
export class Stadium {
  group = new Group();
  private crowd: CrowdLayer | null = null;
  private flags: Mesh[] = [];
  private flagTime = { value: 0 };
  private screenCanvas: HTMLCanvasElement;
  private screenCtx: CanvasRenderingContext2D;
  private screenTex: CanvasTexture;
  private boardsTex = boardsTexture();
  private excite = 0;
  private exciteTarget = 0;
  private time = 0;

  constructor(scene: Scene, opts: StadiumOptions) {
    const cz = CFG.world.fieldCenterZ;
    const R = CFG.world.boundaryRadius;
    const g = this.group;
    scene.add(g);
    g.add(createGrass(), createPitch());

    // boundary rope
    const rope = new Mesh(new TorusGeometry(R, 0.11, 6, 180), new MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.7 }));
    rope.rotation.x = Math.PI / 2;
    rope.position.set(0, 0.09, cz);
    g.add(rope);

    // LED advertising boards
    const boards = new Mesh(
      new CylinderGeometry(67.6, 67.6, 1.0, 120, 1, true),
      new MeshStandardMaterial({ map: this.boardsTex, emissiveMap: this.boardsTex, emissive: 0xffffff, emissiveIntensity: 0.45, side: BackSide, roughness: 0.6 }),
    );
    this.boardsTex.repeat.set(-3, 1);
    boards.position.set(0, 0.5, cz);
    g.add(boards);

    // ---- stands (lathe profiles around the ground) ----
    const concrete = new MeshStandardMaterial({ color: 0x8e9299, roughness: 0.9, side: DoubleSide });
    const dark = new MeshStandardMaterial({ color: 0x1b2333, roughness: 0.85, side: DoubleSide });
    const lathe = (pts: [number, number][], mat: MeshStandardMaterial | MeshLambertMaterial, seg = 96) => {
      const m = new Mesh(new LatheGeometry(pts.map((p) => new Vector2(p[0], p[1])), seg), mat);
      m.position.set(0, 0, cz);
      g.add(m);
      return m;
    };
    lathe([[67.9, 0], [69.5, 0], [69.5, 2.2], [71, 2.2]], dark);
    const crowdA = crowdTexture(3);
    crowdA.repeat.set(46, 1);
    const crowdB = crowdTexture(17, 0.82);
    crowdB.repeat.set(56, 1);
    lathe([[71, standHeight(71)], [90, standHeight(89.99)]], new MeshLambertMaterial({ map: crowdA, side: DoubleSide }));
    lathe([[90, standHeight(89.99)], [90, 15]], new MeshStandardMaterial({ color: 0x0f1a30, emissive: 0xc8f31d, emissiveIntensity: 0.05, side: DoubleSide }));
    lathe([[90, 15], [107, standHeight(106.99)]], new MeshLambertMaterial({ map: crowdB, side: DoubleSide }));
    lathe([[107, standHeight(106.99)], [107, 36]], concrete);
    // cantilever roof
    lathe([[92, 33.5], [109, 37.5], [110, 36.8], [92.5, 33]], new MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.5, metalness: 0.2, side: DoubleSide }));
    // roof trusses
    const truss = new InstancedMesh(new BoxGeometry(0.5, 0.5, 18), new MeshStandardMaterial({ color: 0x3a4250, roughness: 0.6 }), 48);
    const m4 = new Matrix4();
    const tilt = new Matrix4().makeRotationX(-0.23);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      m4.makeRotationY(a).multiply(tilt);
      m4.setPosition(Math.sin(a) * 100.5, 35, cz + Math.cos(a) * 100.5);
      truss.setMatrixAt(i, m4);
    }
    g.add(truss);

    // instanced front-row spectators
    if (opts.crowdInstances > 0) {
      this.crowd = createCrowdLayer(opts.crowdInstances);
      g.add(this.crowd.mesh);
    }

    // ---- sight screens (white, so the red ball stands out) ----
    for (const s of [-1, 1]) {
      const scr = new Mesh(new BoxGeometry(22, 8.5, 0.5), new MeshStandardMaterial({ color: 0xf7f7f4, roughness: 0.85 }));
      scr.position.set(0, 4.25, cz + s * 68.6);
      g.add(scr);
      const frame = new Mesh(new BoxGeometry(23, 0.5, 0.7), new MeshStandardMaterial({ color: 0x2a303a }));
      frame.position.set(0, 8.7, cz + s * 68.6);
      g.add(frame);
    }

    // ---- pavilion behind the bowler's arm ----
    const pav = new Group();
    const glassTex = windowsTexture(0.5, 4);
    glassTex.repeat.set(7, 1.2);
    const body = new Mesh(new BoxGeometry(46, 13, 16), new MeshStandardMaterial({ color: 0xf1ede2, roughness: 0.8 }));
    body.position.y = 6.5;
    const glass = new Mesh(new PlaneGeometry(42, 8), new MeshStandardMaterial({ map: glassTex, emissiveMap: glassTex, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.2, metalness: 0.4 }));
    glass.position.set(0, 7, 8.05);
    const roofP = new Mesh(new CylinderGeometry(0.1, 13, 6, 4, 1), new MeshStandardMaterial({ color: 0x7a2f22, roughness: 0.8 }));
    roofP.scale.set(2.6, 1, 1);
    roofP.rotation.y = Math.PI / 4;
    roofP.position.y = 16;
    const clock = new Mesh(new CylinderGeometry(1.6, 1.6, 0.3, 24), new MeshStandardMaterial({ color: 0xfbfaf3, emissive: 0xfff2c4, emissiveIntensity: 0.4 }));
    clock.rotation.x = Math.PI / 2;
    clock.position.set(0, 14.6, 8.2);
    pav.add(body, glass, roofP, clock);
    pav.position.set(0, 12.5, cz - 97);
    g.add(pav);

    // ---- floodlight towers ----
    const lampTex = lampTexture();
    const poleMat = new MeshStandardMaterial({ color: 0x4a5160, roughness: 0.5, metalness: 0.6 });
    const lampMat = new MeshBasicMaterial({ map: lampTex, color: 0xfff6dd });
    const glowTex = (() => {
      const [c, x] = makeCanvas(128, 128);
      const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,246,220,0.55)');
      gr.addColorStop(0.3, 'rgba(255,240,205,0.16)');
      gr.addColorStop(1, 'rgba(255,240,205,0)');
      x.fillStyle = gr;
      x.fillRect(0, 0, 128, 128);
      return canvasTexture(c);
    })();
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const x = Math.sin(a) * 116;
      const z = cz + Math.cos(a) * 116;
      const pole = new Mesh(new CylinderGeometry(0.7, 1.3, 58, 8), poleMat);
      pole.position.set(x, 29, z);
      const head = new Mesh(new BoxGeometry(17, 8.5, 1), lampMat);
      head.position.set(x, 60, z);
      head.lookAt(0, 0, cz);
      const glow = new Mesh(new PlaneGeometry(46, 46), new MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, fog: false }));
      glow.position.copy(head.position).multiplyScalar(0.985);
      glow.lookAt(0, 20, cz);
      g.add(pole, head, glow);
    }

    // ---- big screens ----
    [this.screenCanvas, this.screenCtx] = makeCanvas(512, 256);
    this.screenTex = canvasTexture(this.screenCanvas);
    const screenMat = new MeshBasicMaterial({ map: this.screenTex });
    for (const s of [-1, 1]) {
      const a = Math.PI + s * 0.62;
      const x = Math.sin(a) * 104;
      const z = cz + Math.cos(a) * 104;
      const frame = new Mesh(new BoxGeometry(27, 14.5, 1.2), new MeshStandardMaterial({ color: 0x0c0f15, roughness: 0.6 }));
      frame.position.set(x, 44.5, z);
      frame.lookAt(0, 10, cz);
      const scr = new Mesh(new PlaneGeometry(25.5, 12.75), screenMat);
      scr.position.set(x, 44.5, z);
      scr.lookAt(0, 10, cz);
      scr.translateZ(0.7);
      g.add(frame, scr);
    }
    this.setScreen('SWEET SPOT', 'MATCH DAY', '');

    // ---- flags ----
    const flagMat = (color: number) => {
      const mat = new MeshLambertMaterial({ color, side: DoubleSide });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.flagTime;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n float fw = (position.x + 2.2) / 4.4;\n transformed.z += sin(position.x * 1.7 - uTime * 5.5 + position.y) * 0.42 * fw;\n transformed.y += sin(position.x * 1.1 - uTime * 4.0) * 0.12 * fw;');
      };
      return mat;
    };
    const flagColors = [0x15335f, 0xc8f31d, 0xd97a12, 0xf4f4f0, 0xc9342c, 0x15335f, 0xc8f31d, 0xf4f4f0];
    const poleG = new CylinderGeometry(0.09, 0.09, 9, 6);
    for (let i = 0; i < 16; i++) {
      const a = ((i + 0.5) / 16) * Math.PI * 2;
      const x = Math.sin(a) * 108.5;
      const z = cz + Math.cos(a) * 108.5;
      const pole = new Mesh(poleG, poleMat);
      pole.position.set(x, 41.5, z);
      const flag = new Mesh(new PlaneGeometry(4.4, 2.6, 10, 3), flagMat(flagColors[i % flagColors.length]));
      flag.position.set(x, 44.4, z);
      flag.rotation.y = 0.6;
      flag.translateX(2.25);
      this.flags.push(flag);
      g.add(pole, flag);
    }

    // ---- hazy skyline ----
    const rnd = prand(33);
    const winA = windowsTexture(0.04, 1, '#c3cad3', '#93a0b2');
    const skyline = new Group();
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2;
      const rad = 170 + rnd() * 150;
      const h = 45 + rnd() * 95;
      const w = 14 + rnd() * 22;
      const tex = winA.clone();
      tex.needsUpdate = true;
      tex.repeat.set(Math.round(w / 5), Math.round(h / 9));
      // far enough away to sit in the haze: pale, low contrast
      const col = new Color().setHSL(0.58, 0.12, 0.72 + rnd() * 0.12);
      const b = new Mesh(new BoxGeometry(w, h, w * (0.6 + rnd() * 0.6)), new MeshLambertMaterial({ map: tex, color: col }));
      b.position.set(Math.sin(a) * rad, h / 2, cz + Math.cos(a) * rad);
      b.rotation.y = rnd() * Math.PI;
      skyline.add(b);
    }
    g.add(skyline);

    g.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
  }

  /** broadcast-style scoreboard on the big screens */
  setScreen(title: string, big: string, small: string) {
    const g = this.screenCtx;
    g.fillStyle = '#0a1224';
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#c8f31d';
    g.fillRect(0, 0, 512, 10);
    g.fillRect(28, 76, 60, 6);
    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = 'italic 900 40px system-ui, sans-serif';
    g.fillText(title, 28, 62);
    g.font = 'italic 900 96px system-ui, sans-serif';
    g.fillStyle = '#ffffff';
    g.fillText(big, 26, 178);
    g.font = '700 30px system-ui, sans-serif';
    g.fillStyle = '#c8f31d';
    g.fillText(small, 28, 228);
    this.screenTex.needsUpdate = true;
  }

  /** crowd reaction: 1 = roar, decays by itself */
  cheer(amount: number) {
    this.exciteTarget = Math.max(this.exciteTarget, amount);
  }

  update(dt: number) {
    this.time += dt;
    this.flagTime.value = this.time;
    this.excite += (this.exciteTarget - this.excite) * Math.min(1, dt * 5);
    this.exciteTarget = Math.max(0, this.exciteTarget - dt * 0.33);
    this.crowd?.setExcitement(this.excite, this.time);
    // LED boards scroll slowly
    this.boardsTex.offset.x = (this.time * 0.004) % 1;
  }
}
