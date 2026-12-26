import { DoubleSide, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2, BufferAttribute, BufferGeometry, CircleGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { CFG } from '../core/Config';
import { canvasTexture, makeCanvas, prand } from '../core/TextureUtils';

/**
 * Mowing pattern for the whole outfield as a brightness map: broad straight stripes one way,
 * fainter ones across them, with patchy growth, a paler worn square and lusher edges.
 */
function mowTexture(extent: number) {
  const S = 1024;
  const [c, g] = makeCanvas(S, S);
  const rnd = prand(29);
  const px = S / extent; // pixels per metre
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, S, S);
  const stripe = 5.5 * px;
  for (let i = 0; i * stripe < S; i++) {
    g.fillStyle = i & 1 ? 'rgba(255,255,255,0.085)' : 'rgba(0,0,0,0.075)';
    g.fillRect(0, i * stripe, S, stripe);
  }
  for (let i = 0; i * stripe < S; i++) {
    g.fillStyle = i & 1 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.035)';
    g.fillRect(i * stripe, 0, stripe, S);
  }
  for (let i = 0; i < 700; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = (1.5 + rnd() * 7) * px;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rnd() < 0.5 ? 'rgba(255,250,215,0.07)' : 'rgba(10,30,0,0.07)');
    gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // the square is cut shorter and gets more wear
  const sq = g.createRadialGradient(S / 2, S / 2, 4 * px, S / 2, S / 2, 20 * px);
  sq.addColorStop(0, 'rgba(255,245,200,0.16)');
  sq.addColorStop(1, 'rgba(255,245,200,0)');
  g.fillStyle = sq;
  g.fillRect(0, 0, S, S);
  const t = canvasTexture(c, false, 8);
  return t;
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
  const cA = new Color(0xffffff);
  const cB = new Color(0x448a33);
  const cOut = new Color(0xcfd6cc);
  const tmp = new Color();
  for (let i = -N; i < N; i++) {
    for (let j = -N; j < N; j++) {
      const x0 = i * CELL;
      const z0 = cz + j * CELL;
      const mid = Math.hypot(x0 + CELL / 2, j * CELL + CELL / 2);
      tmp.copy(cA);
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
  // scanned turf (Poly Haven "leafy_grass", CC0, recoloured) with its normal map
  const loader = new TextureLoader();
  const tile = (url: string, srgb: boolean) => {
    const t = loader.load(url);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = SRGBColorSpace;
    return t;
  };
  const mat = new MeshStandardMaterial({ map: tile('./textures/grass_color.jpg', true), normalMap: tile('./textures/grass_normal.jpg', false), normalScale: new Vector2(0.9, 0.9), vertexColors: true, roughness: 0.92, metalness: 0 });
  const extent = N * CELL * 2;
  const mow = { value: mowTexture(extent) };
  const mowXf = { value: [3.2 / extent, -cz / extent + 0.5] };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMow = mow;
    shader.uniforms.uMowXf = mowXf;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMow;\nuniform vec2 uMowXf;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 mowUv = vec2(vMapUv.x * uMowXf.x + 0.5, vMapUv.y * uMowXf.x + uMowXf.y);
        diffuseColor.rgb *= texture2D(uMow, mowUv).rgb * 2.0;`,
      );
  };
  const mesh = new Mesh(g, mat);
  mesh.receiveShadow = true;
  grp.add(mesh);

  // individual blades on the square's surrounds, where the play camera sits
  const blade = new BufferGeometry();
  blade.setAttribute('position', new BufferAttribute(new Float32Array([-0.004, 0, 0, 0.004, 0, 0, 0.0025, 0.022, 0, -0.004, 0, 0, 0.0025, 0.022, 0, -0.0025, 0.022, 0, -0.0025, 0.022, 0, 0.0025, 0.022, 0, 0, 0.042, 0]), 3));
  blade.setAttribute('normal', new BufferAttribute(new Float32Array(27).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const NB = 9000;
  // unlit and close to the turf colour: the blades break up the ground's flat silhouette, nothing more
  const bladeMat = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
  const uT = { value: 0 };
  bladeMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uT;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n float h = position.y / 0.042;\n vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);\n transformed.x += sin(uTime * 1.7 + wp.x * 1.3 + wp.z * 0.7) * 0.006 * h * h;');
  };
  const blades = new InstancedMesh(blade, bladeMat, NB);
  blades.onBeforeRender = () => { uT.value = performance.now() / 1000; };
  const br = prand(77);
  const bm = new Matrix4();
  const bs = new Matrix4();
  const bc = new Color();
  for (let i = 0; i < NB; i++) {
    // either side of the batting end, thinning out with distance
    const side = br() < 0.5 ? -1 : 1;
    const x = side * (1.62 + br() * br() * 3.2);
    const z = 3.6 - br() * 8;
    bm.makeRotationY(br() * Math.PI);
    bm.multiply(bs.makeRotationX((br() - 0.5) * 0.5));
    bm.multiply(bs.makeScale(1, 0.6 + br() * 0.7, 1));
    bm.setPosition(x, 0.004, z);
    blades.setMatrixAt(i, bm);
    const l = 0.75 + br() * 0.4;
    blades.setColorAt(i, bc.setRGB(0.2 * l, 0.36 * l, 0.1 * l));
  }
  blades.frustumCulled = false;
  blades.receiveShadow = true;
  grp.add(blades);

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
