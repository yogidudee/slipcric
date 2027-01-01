import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blobTexture, canvasTexture, makeCanvas, prand } from '../core/TextureUtils';
import type { LightRig } from './Lighting';

/** playing box, metres: side nets at +-HW, nets behind the batsman at Z0 and behind the bowler at Z1 */
export const TURF = { HW: 14, Z0: 9, Z1: -42, H: 8 };

type P = [number, number, number];

/** a flat quad with UVs in metres divided by `cell`, so textures keep their real-world size */
function quad(a: P, b: P, c: P, d: P, cell = 1): BufferGeometry {
  const g = new BufferGeometry();
  const u = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / cell;
  const v = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / cell;
  g.setAttribute('position', new BufferAttribute(new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, u, 0, u, v, 0, 0, u, v, 0, v]), 2));
  g.computeVertexNormals();
  return g;
}

const _o = new Object3D();
/** a square steel section from a to b */
function beam(a: P, b: P, t = 0.08): BufferGeometry {
  const va = new Vector3(...a);
  const vb = new Vector3(...b);
  const g = new BoxGeometry(t, t, va.distanceTo(vb));
  _o.position.copy(va).add(vb).multiplyScalar(0.5);
  _o.lookAt(vb);
  _o.updateMatrix();
  return g.applyMatrix4(_o.matrix);
}

function tile(url: string, srgb: boolean): Texture {
  const t = new TextureLoader().load(url);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

/** knotted sports netting: a square mesh of cord on a transparent ground */
function netTexture() {
  const [c, g] = makeCanvas(64, 64);
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 11;
  g.strokeRect(0, 0, 64, 64);
  const t = canvasTexture(c, true, 8);
  return t;
}

/** shade cloth with weave, seams, eyelets and a printed venue name */
function clothTexture() {
  const [c, g] = makeCanvas(1024, 256);
  g.fillStyle = '#17604c';
  g.fillRect(0, 0, 1024, 256);
  const r = prand(9);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.035)';
    g.fillRect(r() * 1024, r() * 256, 1 + r() * 3, 1);
  }
  // sagging folds between ties
  for (let x = 0; x < 1024; x += 64) {
    const gr = g.createLinearGradient(x, 0, x + 64, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.22)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.05)');
    gr.addColorStop(1, 'rgba(0,0,0,0.22)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 64, 256);
  }
  g.fillStyle = 'rgba(255,255,255,0.82)';
  g.font = 'italic 900 78px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('SWEET SPOT TURF', 512, 150);
  g.font = '700 26px system-ui, sans-serif';
  g.fillText('BOX CRICKET  ·  OPEN TILL LATE', 512, 196);
  return canvasTexture(c, false, 8);
}

/**
 * Night box-cricket arena: striped synthetic turf, a rubber mat pitch, nylon nets on steel
 * posts, shade cloth, a and LED floodlights on poles under an open sky.
 */
export class TurfArena {
  group = new Group();

  constructor(scene: Scene) {
    const g = this.group;
    scene.add(g);
    const { HW, Z0, Z1, H } = TURF;
    const steel = new MeshStandardMaterial({ color: 0x7c848e, roughness: 0.6, metalness: 0.4, emissive: 0x1c2026 });

    // ---- synthetic turf in mown-look bands running the length of the box
    const tc = tile('./textures/grass_color.jpg', true);
    const tn = tile('./textures/grass_normal.jpg', false);
    const turf = (tint: Color) => new MeshStandardMaterial({ map: tc, normalMap: tn, normalScale: new Vector2(0.6, 0.6), color: tint, roughness: 0.85 });
    const light: BufferGeometry[] = [];
    const dark: BufferGeometry[] = [];
    const widths = [2.2, 1.6, 2.6, 1.8, 2.2, 1.4, 2.4, 2.4, 1.4, 2.2, 1.8, 2.6, 1.6, 1.8];
    let x = -HW;
    widths.forEach((w, i) => {
      (i % 2 ? light : dark).push(quad([x, 0, Z0], [x + w, 0, Z0], [x + w, 0, Z1], [x, 0, Z1], 1.3));
      x += w;
    });
    for (const [geo, tint] of [[light, new Color().setRGB(0.78, 1.5, 0.42)], [dark, new Color().setRGB(0.36, 0.78, 0.36)]] as [BufferGeometry[], Color][]) {
      const m = new Mesh(mergeGeometries(geo), turf(tint));
      m.receiveShadow = true;
      g.add(m);
    }
    // concrete apron and dark ground outside the nets
    const apron = new Mesh(new PlaneGeometry(140, 150), new MeshStandardMaterial({ color: 0x22262b, roughness: 0.95 }));
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, -0.02, (Z0 + Z1) / 2);
    apron.receiveShadow = true;
    g.add(apron);

    // ---- rubber mat pitch with painted creases
    const mc = tile('./textures/mat_color.jpg', true);
    const mat = new Mesh(
      quad([-1.6, 0.012, 2.4], [1.6, 0.012, 2.4], [1.6, 0.012, -22.6], [-1.6, 0.012, -22.6], 1.6),
      new MeshStandardMaterial({ map: mc, normalMap: tile('./textures/mat_normal.jpg', false), color: new Color().setRGB(1.5, 1.45, 0.95), roughness: 0.9 }),
    );
    mat.receiveShadow = true;
    g.add(mat);
    const paint: BufferGeometry[] = [];
    const line = (x0: number, z0: number, x1: number, z1: number, y = 0.016) => paint.push(quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]));
    for (const [zs, dir] of [[0, -1], [-20.12, 1]] as [number, number][]) {
      line(-1.32, zs - 0.025, 1.32, zs + 0.025); // bowling crease
      line(-1.6, zs + dir * 1.22 - 0.025, 1.6, zs + dir * 1.22 + 0.025); // popping crease
      for (const s of [-1, 1]) line(s * 1.32 - 0.025, zs - dir * 1.2, s * 1.32 + 0.025, zs + dir * 1.22); // return creases
    }
    // the chalk line across the whole box at each crease, as on a real turf
    line(-HW, -1.22 - 0.04, -1.6, -1.22 + 0.04, 0.006);
    line(1.6, -1.22 - 0.04, HW, -1.22 + 0.04, 0.006);
    line(-HW, -18.9 - 0.04, -1.6, -18.9 + 0.04, 0.006);
    line(1.6, -18.9 - 0.04, HW, -18.9 + 0.04, 0.006);
    g.add(new Mesh(mergeGeometries(paint), new MeshStandardMaterial({ color: 0xe9ece6, roughness: 0.8, side: DoubleSide })));

    // ---- nets
    const net = new MeshBasicMaterial({ map: netTexture(), color: 0xaab3bc, transparent: true, side: DoubleSide, depthWrite: false, opacity: 0.7 });
    const C = 0.11;
    const nets = mergeGeometries([
      quad([-HW, 0, Z0], [-HW, 0, Z1], [-HW, H, Z1], [-HW, H, Z0], C),
      quad([HW, 0, Z0], [HW, 0, Z1], [HW, H, Z1], [HW, H, Z0], C),
      quad([-HW, 0, Z1], [HW, 0, Z1], [HW, H, Z1], [-HW, H, Z1], C),
      quad([-HW, 0, Z0], [HW, 0, Z0], [HW, H, Z0], [-HW, H, Z0], C),
    ]);
    const netMesh = new Mesh(nets, net);
    netMesh.renderOrder = 2;
    g.add(netMesh);

    // ---- shade cloth along the bowler's end and part of each side
    const clothMat = new MeshStandardMaterial({ map: clothTexture(), roughness: 1, side: DoubleSide });
    const cloth = new Mesh(new PlaneGeometry(HW * 2 - 0.4, 3.6), clothMat);
    cloth.position.set(0, 1.85, Z1 + 0.12);
    g.add(cloth);
    const plain = new MeshStandardMaterial({ color: 0x17604c, roughness: 1, side: DoubleSide });
    for (const s of [-1, 1]) {
      const side = new Mesh(new PlaneGeometry(16, 2.6), plain);
      side.rotation.y = Math.PI / 2;
      side.position.set(s * (HW - 0.12), 1.35, Z1 + 8.2);
      g.add(side);
    }

    // ---- posts with padded bases, cables along the net edges
    const posts: P[] = [];
    for (let z = Z0; z >= Z1 - 0.01; z -= (Z0 - Z1) / 6) posts.push([-HW, 0, z], [HW, 0, z]);
    for (const px of [-7, 0, 7]) posts.push([px, 0, Z1], [px, 0, Z0]);
    const post = new InstancedMesh(new CylinderGeometry(0.07, 0.07, H + 0.15, 10), steel, posts.length);
    const pad = new InstancedMesh(new CylinderGeometry(0.16, 0.16, 1.8, 12), new MeshStandardMaterial({ color: 0xe0621f, roughness: 0.7 }), posts.length);
    const m4 = new Matrix4();
    posts.forEach((p, i) => {
      post.setMatrixAt(i, m4.makeTranslation(p[0], (H + 0.15) / 2, p[2]));
      pad.setMatrixAt(i, m4.makeTranslation(p[0], 0.9, p[2]));
    });
    post.castShadow = true;
    g.add(post, pad);

    // ---- open to the night sky: LED floodlights on tall poles outside the side nets
    const EAVE = 13;
    const lampGeo: BufferGeometry[] = [];
    const glowGeo: BufferGeometry[] = [];
    const housing: BufferGeometry[] = [];
    for (const lz of [4, -16, -37]) {
      for (const lx of [-(HW + 1.2), HW + 1.2]) {
        const s = Math.sign(lx);
        housing.push(new CylinderGeometry(0.1, 0.14, EAVE, 10).translate(lx, EAVE / 2, lz), beam([lx - s * 0.1, EAVE - 0.1, lz], [lx - s * 1.1, EAVE - 0.1, lz], 0.08));
        for (const dz of [-0.75, 0.75]) {
          const lamp = new BoxGeometry(1.0, 0.05, 0.62).rotateZ(s * 0.75).translate(lx - s * 0.75, EAVE - 0.38, lz + dz);
          lampGeo.push(lamp);
          housing.push(new BoxGeometry(1.08, 0.14, 0.7).rotateZ(s * 0.75).translate(lx - s * 0.7, EAVE - 0.31, lz + dz));
        }
        glowGeo.push(new PlaneGeometry(4.2, 4.2).translate(lx - s * 0.75, EAVE - 0.4, lz));
      }
    }
    const lampMat = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    g.add(new Mesh(mergeGeometries(lampGeo), lampMat), new Mesh(mergeGeometries(housing), new MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.5 })));
    const glow = new Mesh(mergeGeometries(glowGeo), new MeshBasicMaterial({ map: blobTexture(128, 'rgba(255,255,255,0.85)', 'rgba(255,255,255,0)'), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.rotation.y = 0;
    glow.renderOrder = 3;
    g.add(glow);

    // ---- kit on the ground: weighted stump bases, marker cones, a bench with bottles
    const yellow = new MeshStandardMaterial({ color: 0xd9b21a, roughness: 0.6 });
    for (const zs of [0, -20.12]) {
      const base = new Mesh(new BoxGeometry(0.32, 0.07, 0.16), yellow);
      base.position.set(0, 0.045, zs);
      base.castShadow = true;
      g.add(base);
    }
    const cone = new InstancedMesh(new ConeGeometry(0.085, 0.24, 14), new MeshStandardMaterial({ color: 0xf3f3ee, roughness: 0.6 }), 6);
    [[-1.9, 1.3], [1.9, 1.3], [-1.9, -21.4], [1.9, -21.4], [-HW + 1.2, -10], [HW - 1.2, -10]].forEach(([cx, cz], i) => cone.setMatrixAt(i, m4.makeTranslation(cx, 0.12, cz)));
    cone.castShadow = true;
    g.add(cone);
    const wood = new MeshStandardMaterial({ color: 0x6d4b2f, roughness: 0.8 });
    const bench = new Mesh(mergeGeometries([new BoxGeometry(2.4, 0.06, 0.42).translate(0, 0.46, 0), new BoxGeometry(0.07, 0.46, 0.4).translate(-1, 0.23, 0), new BoxGeometry(0.07, 0.46, 0.4).translate(1, 0.23, 0)]), wood);
    bench.position.set(HW - 1, 0, -6);
    bench.rotation.y = Math.PI / 2;
    bench.castShadow = true;
    g.add(bench);
  }

  setScreen(_title: string, _big: string, _small: string) {}
  cheer(_amount: number) {}
  mood = 0.05;
  people = 0;
  setMoodBase(_v: number) {}
  gasp() {}
  wave(_x: number, _z: number) {}
  update(_dt: number) {}
}

/** LED floodlighting at night: one shadow-casting key from the lamp bank, cool bounce off the turf, warm fill */
export function createTurfLighting(scene: Scene): LightRig {
  scene.fog = new Fog(0x05070a, 70, 260);
  scene.add(new HemisphereLight(0xdfe9ff, 0x3d7a34, 0.55));
  const sun = new DirectionalLight(0xf3f7ff, 2.4);
  sun.position.set(7, 34, -2);
  sun.target.position.set(0, 0, -9);
  scene.add(sun, sun.target);
  const cam = sun.shadow.camera;
  cam.left = -18;
  cam.right = 18;
  cam.top = 26;
  cam.bottom = -26;
  cam.near = 6;
  cam.far = 70;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 5;
  // the opposite bank softens the shadows, as overlapping floodlights do
  const fill = new DirectionalLight(0xf3f7ff, 1.2);
  fill.position.set(-9, 20, -16);
  scene.add(fill);
  const warm = new PointLight(0xffd9a8, 40, 40, 2);
  warm.position.set(0, 6, 6);
  scene.add(warm);
  return {
    sun,
    setShadows(size: number) {
      sun.castShadow = size > 0;
      if (size > 0 && sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        sun.shadow.map?.dispose();
        (sun.shadow as any).map = null;
      }
    },
  };
}
