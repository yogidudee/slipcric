import {
  BackSide,
  RepeatWrapping,
  TextureLoader,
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
  AdditiveBlending,
  ShaderMaterial,
  Object3D,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CFG } from '../core/Config';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';
import { createGrass } from './Grass';
import { makeStatic, setStaticLight } from './StaticLit';
import { createPitch } from './Pitch';
import { CrowdOptions, CrowdSystem, createCrowd, crowdTexture, setCrowdLight } from './Crowd';
import type { WebGLRenderer } from 'three';
import { standHeight } from '../core/DeliverySim';

const BRANDS = ['OVENTRA ENERGY', 'ZEPHRA AIR', 'NIMBUS COLA', 'ORBITAL BANK', 'DRAVIK SPORTS', 'QUILLO MOBILE', 'SWEET SPOT', 'HALCYON TYRES', 'NORTHWIND', 'TERRA FOODS'];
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
  renderer: WebGLRenderer;
  /** null: painted crowd only */
  crowd: CrowdOptions | null;
}

/**
 * International ground built procedurally: striped outfield, worn pitch, rope, LED boards,
 * two seating tiers full of spectators, roof, floodlight towers, big screens, sight screens,
 * pavilion, flags and a hazy skyline.
 */
export class Stadium {
  group = new Group();
  crowd: CrowdSystem | null = null;
  /** crowd mood, 0 silent .. 1 on their feet; the sound follows the same value */
  mood = 0.1;
  private moodBase = 0.12;
  private flags: Mesh[] = [];
  private flagTime = { value: 0 };
  private screenCanvas: HTMLCanvasElement;
  private screenCtx: CanvasRenderingContext2D;
  private screenTex: CanvasTexture;
  private boardsTex = boardsTexture();
  private ribbonTex!: CanvasTexture;
  /** world positions of the four floodlight lamp banks */
  towers: Vector3[] = [];
  private nightOnly: Object3D[] = [];
  /** things near the play that keep full lighting and shadows */
  private keepLit: Object3D[] = [];

  /** give every fixed structure the cheap pre-computed lighting */
  bakeStatic(): number {
    return makeStatic(this.group, [...this.keepLit, ...this.nightOnly, ...(this.crowd ? [this.crowd.group] : [])]);
  }
  private lampMat!: MeshBasicMaterial;
  private excite = 0;
  private exciteTarget = 0;
  private time = 0;

  constructor(scene: Scene, opts: StadiumOptions) {
    const cz = CFG.world.fieldCenterZ;
    const R = CFG.world.boundaryRadius;
    const g = this.group;
    scene.add(g);
    const grass = createGrass();
    const pitch = createPitch();
    g.add(grass, pitch);
    this.keepLit.push(grass, pitch);

    // boundary rope
    // boundary: triangular foam cushions in alternating sponsor colours, as at a real ground
    const [rc, rg] = makeCanvas(256, 8);
    ['#f4f4f0', '#15335f', '#f4f4f0', '#c8f31d'].forEach((c, i) => {
      rg.fillStyle = c;
      rg.fillRect(i * 64, 0, 62, 8);
      rg.fillStyle = '#20242b';
      rg.fillRect(i * 64 + 62, 0, 2, 8);
    });
    const ropeTex = canvasTexture(rc, true, 4);
    ropeTex.repeat.set(40, 1);
    const rope = new Mesh(
      new LatheGeometry([new Vector2(R - 0.17, 0), new Vector2(R, 0.24), new Vector2(R + 0.17, 0)], 200),
      new MeshStandardMaterial({ map: ropeTex, roughness: 0.75, side: DoubleSide }),
    );
    rope.position.set(0, 0.005, cz);
    rope.castShadow = false;
    this.keepLit.push(rope);
    g.add(rope);

    // LED advertising boards
    const boards = new Mesh(
      new CylinderGeometry(67.6, 67.6, 1.0, 120, 1, true),
      new MeshStandardMaterial({ map: this.boardsTex, emissiveMap: this.boardsTex, emissive: 0xffffff, emissiveIntensity: 0.45, side: BackSide, roughness: 0.6 }),
    );
    this.boardsTex.repeat.set(-3, 1);
    boards.position.set(0, 0.5, cz);
    g.add(boards);

    // ---- the bowl: three seating tiers, a glazed hospitality level, cantilever roof ----
    const cn = new TextureLoader().load('./textures/concrete_normal.jpg');
    cn.wrapS = cn.wrapT = RepeatWrapping;
    cn.repeat.set(90, 2);
    const concrete = new MeshStandardMaterial({ color: 0xa3a6a8, roughness: 0.92, side: DoubleSide, normalMap: cn });
    const concreteDark = new MeshStandardMaterial({ color: 0x6d7175, roughness: 0.95, side: DoubleSide });
    const dark = new MeshStandardMaterial({ color: 0x1b2333, roughness: 0.85, side: DoubleSide });
    const steel = new MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.45, metalness: 0.7 });
    const steelDark = new MeshStandardMaterial({ color: 0x4b525c, roughness: 0.5, metalness: 0.6 });
    const glass = new MeshStandardMaterial({ color: 0x1d3145, roughness: 0.08, metalness: 0.85, envMapIntensity: 1.6, side: DoubleSide });
    const lathe = (pts: [number, number][], mat: MeshStandardMaterial | MeshLambertMaterial, seg = 128, phi0 = 0, phiLen = Math.PI * 2) => {
      const m = new Mesh(new LatheGeometry(pts.map((p) => new Vector2(p[0], p[1])), seg, phi0, phiLen), mat);
      m.position.set(0, 0, cz);
      g.add(m);
      return m;
    };
    /** n copies round the ground; local +z points away from the middle, +x along the stand */
    const m4 = new Matrix4();
    const ringOf = (geo: BoxGeometry | CylinderGeometry, mat: MeshStandardMaterial, n: number, r: number, y: number, tilt = 0, a0 = 0, skip?: (a: number) => boolean) => {
      const im = new InstancedMesh(geo, mat, n);
      const t = new Matrix4().makeRotationX(tilt);
      let k = 0;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * Math.PI * 2;
        if (skip?.(a)) continue;
        m4.makeRotationY(a).multiply(t);
        m4.setPosition(Math.sin(a) * r, y, cz + Math.cos(a) * r);
        im.setMatrixAt(k++, m4);
      }
      im.count = k;
      g.add(im);
      return im;
    };
    const TIERS: [number, number, number][] = [
      [71, 85, 0.5],
      [85, 96, 0.6],
      [96, 109, 0.78],
    ];
    const tierY = (i: number, r: number) => standHeight(Math.min(r, TIERS[i][1] - 0.001));

    // perimeter wall behind the boards
    lathe([[67.9, 0], [69.5, 0], [69.5, 2.2], [71, 2.2]], dark);

    // seating
    // tiers filled with instanced people get a texture of empty seats; the rest keep the painted crowd
    const filled = opts.crowd ? Math.min(3, opts.crowd.tiers) : 0;
    const crowdTex = [crowdTexture(3, filled > 0 ? 0 : 0.9), crowdTexture(17, filled > 1 ? 0 : 0.86), crowdTexture(41, filled > 2 ? 0 : 0.8)];
    crowdTex[0].repeat.set(38, 1);
    crowdTex[1].repeat.set(44, 0.8);
    crowdTex[2].repeat.set(50, 1.05);
    // the upper decks sit in the shade of the roof
    const shadeOf = [0xffffff, 0xd2d2d2, 0xa9a9a9];
    TIERS.forEach(([r0, r1], i) => {
      lathe([[r0, tierY(i, r0)], [r1, tierY(i, r1)]], new MeshStandardMaterial({ map: crowdTex[i], color: shadeOf[i], side: DoubleSide, roughness: 1 }));
    });

    // hospitality level between the lower and middle tiers: floor slabs with glass between them
    lathe([[85, 9.2], [84.4, 9.2], [84.4, 9.55], [85.7, 9.55]], concrete);
    lathe([[85.7, 9.55], [85.7, 12.05]], glass);
    lathe([[85.7, 12.05], [84.4, 12.05], [84.4, 12.4], [85, 12.4]], concrete);
    ringOf(new BoxGeometry(0.14, 2.5, 0.22), steelDark, 144, 85.62, 10.8);
    // shadow under the overhang
    lathe([[84.4, 9.2], [85, 9.2]], concreteDark);

    // fascia between the middle and upper tiers carries an LED ribbon
    const ribbonTex = this.boardsTex.clone();
    ribbonTex.needsUpdate = true;
    ribbonTex.repeat.set(-4, 1);
    this.ribbonTex = ribbonTex;
    lathe([[96, 19], [95.5, 19], [95.5, 19.5]], concrete);
    lathe([[95.5, 19.5], [95.5, 21.2]], new MeshStandardMaterial({ map: ribbonTex, emissiveMap: ribbonTex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6, side: DoubleSide }));
    lathe([[95.5, 21.2], [95.5, 22], [96, 22]], concrete);

    // aisles with steps and handrails, and an entrance tunnel half-way up each block
    TIERS.forEach(([r0, r1, slope], i) => {
      const len = Math.hypot(r1 - r0, (r1 - r0) * slope) - 0.6;
      const mid = (r0 + r1) / 2;
      const y = tierY(i, mid);
      const tilt = -Math.atan(slope);
      const n = 32 + i * 8;
      ringOf(new BoxGeometry(1.15, 0.07, len), concrete, n, mid, y + 0.09, tilt, Math.PI / n);
      ringOf(new BoxGeometry(0.05, 0.05, len), steel, n, mid, y + 1.0, tilt, Math.PI / n);
      const post = new CylinderGeometry(0.025, 0.025, 0.95, 3);
      for (let k = 0; k < 4; k++) {
        const r = r0 + ((k + 0.5) / 4) * (r1 - r0);
        ringOf(post, steel, n, r, tierY(i, r) + 0.55, 0, Math.PI / n);
      }
      // tunnel mouths: a dark opening with a concrete surround and a rail round the top
      const nt = n / 2;
      const rt = r0 + (r1 - r0) * 0.42;
      const yt = tierY(i, rt);
      ringOf(new BoxGeometry(4.2, 2.9, 3.4), concrete, nt, rt + 0.9, yt + 0.75, 0, 0);
      ringOf(new BoxGeometry(3.2, 2.3, 0.3), dark, nt, rt - 0.86, yt + 0.55, 0, 0);
      ringOf(new BoxGeometry(4.3, 0.06, 0.06), steel, nt, rt - 0.8, yt + 3.25, 0, 0);
    });

    // safety rails along the front of every tier
    const railY = [3.3, 13.5, 23.1];
    const railR = [71.05, 85.05, 96.05];
    for (let i = 0; i < 3; i++) {
      for (const dy of [0, -0.45]) {
        const rail = new Mesh(new TorusGeometry(railR[i], 0.035, 3, 128), steel);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(0, railY[i] + dy, cz);
        g.add(rail);
      }
      ringOf(new CylinderGeometry(0.03, 0.03, 1.1, 3), steel, 120, railR[i], railY[i] - 0.55);
    }

    // back wall, concourse openings and the outer face
    lathe([[109, standHeight(108.9)], [109, 39.2]], concrete);
    lathe([[109.6, 0], [109.6, 39.2]], concrete);
    ringOf(new BoxGeometry(5.5, 2.6, 0.5), dark, 40, 108.85, 34.6);

    // cantilever roof: white deck, shaded soffit, deep front edge
    const roofTop = new MeshStandardMaterial({ color: 0xeef0f1, roughness: 0.55, metalness: 0.1, side: DoubleSide });
    const soffit = new MeshStandardMaterial({ color: 0x7d838a, roughness: 0.9, side: DoubleSide });
    lathe([[112, 41.2], [89, 36.6]], roofTop);
    lathe([[112, 40.7], [89.1, 36.2]], soffit);
    lathe([[89, 36.6], [88.8, 36.4], [89.1, 36.2]], steel);
    lathe([[112, 41.2], [112, 40.7]], steel);
    // steel: raking trusses under the roof, columns at the back, tie rods and a ring beam
    const roofTilt = -Math.atan((41.2 - 36.6) / (112 - 89));
    ringOf(new BoxGeometry(0.35, 0.9, 23), steelDark, 64, 100.5, 37.9, roofTilt);
    ringOf(new BoxGeometry(0.16, 0.16, 12), steelDark, 64, 103.5, 36.2, roofTilt - 0.3);
    ringOf(new BoxGeometry(0.7, 7.4, 0.7), steelDark, 64, 109.2, 37.0);
    ringOf(new BoxGeometry(0.1, 0.1, 9.5), steel, 64, 105, 42.6, 0.42);
    ringOf(new BoxGeometry(0.5, 4.4, 0.5), steelDark, 64, 109.2, 42.9);
    for (const [r, y] of [[96, 37.2], [104, 38.8]] as const) {
      const beam = new Mesh(new TorusGeometry(r, 0.14, 4, 96), steelDark);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(0, y, cz);
      g.add(beam);
    }

    // dark sheeting behind each sight screen so the ball is never lost in the crowd
    for (const a of [0, Math.PI]) lathe([[71, 2.32], [85, 9.32]], new MeshStandardMaterial({ color: 0x14171c, roughness: 0.95, side: DoubleSide }), 12, a - 0.21, 0.42);

    // instanced front-row spectators
    if (opts.crowd) {
      this.crowd = createCrowd(opts.renderer, TIERS, opts.crowd);
      g.add(this.crowd.group);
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

    // ---- floodlight towers ----
    const lampTex = lampTexture();
    const poleMat = new MeshStandardMaterial({ color: 0x4a5160, roughness: 0.5, metalness: 0.6 });
    const lampMat = new MeshBasicMaterial({ map: lampTex, color: 0xfff6dd });
    this.lampMat = lampMat;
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
    const legG = new CylinderGeometry(0.22, 0.34, 66, 6);
    const braceG = new CylinderGeometry(0.07, 0.07, 5.2, 4);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const mast = new Group();
      const steelParts: Mesh[] = [];
      // four legs leaning in to a point, cross-braced all the way up
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const leg = new Mesh(legG, poleMat);
        leg.position.set(sx * 1.4, 33, sz * 1.4);
        leg.rotation.z = sx * 0.034;
        leg.rotation.x = -sz * 0.034;
        steelParts.push(leg);
      }
      for (let k = 0; k < 13; k++) {
        const y = 3 + k * 4.8;
        const w = 2.5 - (y / 66) * 2.1 + 0.25;
        for (let f = 0; f < 4; f++) {
          const br = new Mesh(braceG, poleMat);
          br.scale.y = Math.hypot(w * 2, 4.8) / 5.2;
          br.position.set(f < 2 ? (f ? w : -w) : 0, y + 2.4, f < 2 ? 0 : f === 2 ? w : -w);
          if (f < 2) br.rotation.x = (k & 1 ? 1 : -1) * Math.atan2(w * 2, 4.8);
          else br.rotation.z = (k & 1 ? 1 : -1) * Math.atan2(w * 2, 4.8);
          steelParts.push(br);
        }
      }
      // one draw call for the whole lattice
      mast.add(new Mesh(mergeGeometries(steelParts.map((p) => { p.updateMatrix(); return p.geometry.clone().applyMatrix4(p.matrix); }))!, poleMat));
      // lamp bank on a frame, tipped down towards the square
      const head = new Group();
      const frame = new Mesh(new BoxGeometry(15.5, 9.5, 0.5), poleMat);
      const lamps = new Mesh(new PlaneGeometry(14.6, 8.6), lampMat);
      lamps.position.z = 0.3;
      head.add(frame, lamps);
      head.position.y = 69;
      mast.add(head);
      mast.position.set(Math.sin(a) * 118, 0, cz + Math.cos(a) * 118);
      g.add(mast);
      mast.updateMatrixWorld(true);
      head.lookAt(0, 0, cz);
      const lampPos = new Vector3(Math.sin(a) * 116.5, 69, cz + Math.cos(a) * 116.5);
      this.towers.push(lampPos);
      // light haze around the lamps: a small additive halo, and a faint shaft that dies out
      // long before it reaches the ground so nothing on the field is washed over
      const glow = new Mesh(new PlaneGeometry(34, 34), new MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, fog: false, blending: AdditiveBlending, opacity: 0.7, toneMapped: false }));
      glow.position.copy(lampPos);
      glow.lookAt(0, 20, cz);
      const len = 70;
      const shaftG = new CylinderGeometry(8, 30, len, 24, 1, true);
      shaftG.translate(0, -len / 2, 0).rotateX(-Math.PI / 2); // apex at the origin, pointing down +Z
      const shaft = new Mesh(shaftG, new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        uniforms: { uLen: { value: len } },
        vertexShader: 'varying float vD; varying vec3 vN; varying vec3 vV; void main(){ vD = position.z; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform float uLen; varying float vD; varying vec3 vN; varying vec3 vV; void main(){ float along = 1.0 - clamp(vD / uLen, 0.0, 1.0); float rim = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(0.85, 0.9, 1.0), along * along * rim * rim * 0.05); }',
      }));
      shaft.position.copy(lampPos);
      shaft.lookAt(0, 0, cz);
      shaft.renderOrder = 4;
      this.nightOnly.push(glow, shaft);
      g.add(glow, shaft);
    }

    // ---- big screens ----
    [this.screenCanvas, this.screenCtx] = makeCanvas(512, 256);
    this.screenTex = canvasTexture(this.screenCanvas);
    const screenMat = new MeshBasicMaterial({ map: this.screenTex });
    for (const s of [-1, 1]) {
      const a = Math.PI + s * 0.62;
      const x = Math.sin(a) * 103.5;
      const z = cz + Math.cos(a) * 103.5;
      // set into the back of the upper tier, under the roof
      const frame = new Mesh(new BoxGeometry(21.5, 11, 1.6), new MeshStandardMaterial({ color: 0x0c0f15, roughness: 0.6 }));
      frame.position.set(x, 29.6, z);
      frame.lookAt(0, 14, cz);
      const scr = new Mesh(new PlaneGeometry(20, 10), screenMat);
      scr.position.set(x, 29.6, z);
      scr.lookAt(0, 14, cz);
      scr.translateZ(0.85);
      g.add(frame, scr);
    }
    this.setScreen('SWEET SPOT', 'MATCH DAY', '');

    // ---- flags ----
    const flagMat = (color: number) => {
      const mat = new MeshStandardMaterial({ color, side: DoubleSide, roughness: 0.9 });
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
      const x = Math.sin(a) * 111.5;
      const z = cz + Math.cos(a) * 111.5;
      const pole = new Mesh(poleG, poleMat);
      pole.position.set(x, 45.5, z);
      const flag = new Mesh(new PlaneGeometry(4.4, 2.6, 10, 3), flagMat(flagColors[i % flagColors.length]));
      flag.position.set(x, 48.4, z);
      flag.rotation.y = 0.6;
      flag.translateX(2.25);
      this.flags.push(flag);
      g.add(pole, flag);
    }

    g.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
  }

  /** broadcast-style scoreboard on the big screens */
  /** lamps burn, halo and shafts show at night; by day the banks are switched off */
  setNight(night: boolean) {
    for (const o of this.nightOnly) o.visible = night;
    this.lampMat.color.set(night ? 0xfff6dd : 0x5b6068);
    (this.lampMat as any).toneMapped = !night;
    this.lampMat.needsUpdate = true;
    if (this.crowd) setCrowdLight(this.crowd, night ? 0.9 : 0.95);
    setStaticLight(night);
  }

  /** resting mood the crowd returns to (quiet between balls, rising through the run-up) */
  setMoodBase(v: number) {
    this.moodBase = v;
  }
  /** near miss: a sharp gasp */
  gasp() {
    this.crowd?.gasp();
    this.exciteTarget = Math.max(this.exciteTarget, 0.5);
  }
  /** a six: everybody jumps, starting where the ball lands and running round the ground */
  wave(x: number, z: number) {
    this.crowd?.wave(Math.atan2(x, z - CFG.world.fieldCenterZ));
    this.exciteTarget = 1;
  }
  get people() {
    return this.crowd?.people ?? 0;
  }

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
    // up quickly, down slowly
    const target = Math.max(this.moodBase, this.excite);
    this.mood += (target - this.mood) * Math.min(1, dt * (target > this.mood ? 4 : 0.9));
    this.crowd?.update(this.time, this.mood);
    // LED boards scroll slowly
    this.boardsTex.offset.x = (this.time * 0.004) % 1;
    this.ribbonTex.offset.x = (-this.time * 0.006) % 1;
  }
}
