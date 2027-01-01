import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, NearestFilter, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, Texture, Vector4, WebGLRenderTarget, WebGLRenderer } from 'three';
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


/* ------------------------------------------------------------------------------------------
 * The crowd: every seat is an instance, drawn at one of three levels of detail by row.
 *   level 0  rows by the rope      a 3D person with head, hair, arms and legs
 *   level 1  the rows behind       a simpler 3D person
 *   level 2  everything further    a flat picture of the level-0 person (rendered once into an atlas)
 * All movement happens in the vertex shader from one mood value, so a frame costs no CPU work
 * beyond setting a few uniforms.
 * ---------------------------------------------------------------------------------------- */

/** parts: 0 shirt, 1 skin, 2 arms (shirt sleeve), 3 legs, 4 hair, 5 forearm/hand (skin) */
function personGeometry(detail: boolean): BufferGeometry {
  const part = (g: BufferGeometry, p: number) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.setAttribute('aPart', new BufferAttribute(new Float32Array(ng.attributes.position.count).fill(p), 1));
    ng.deleteAttribute('uv');
    return ng;
  };
  const seg = detail ? 6 : 4;
  const torso = new CylinderGeometry(0.19, 0.165, 0.56, seg, 1, !detail);
  torso.scale(1, 1, 0.6);
  const head = new SphereGeometry(0.1, detail ? 6 : 4, detail ? 4 : 2);
  head.scale(0.9, 1.12, 1);
  head.translate(0, 0.42, 0.01);
  const parts = [part(torso, 0), part(head, 1)];
  for (const sd of [1, -1]) {
    const up = new CylinderGeometry(0.05, 0.045, detail ? 0.26 : 0.42, detail ? 4 : 3, 1, true);
    up.translate(sd * 0.235, detail ? 0.11 : 0.02, 0.02);
    parts.push(part(up, 2));
    if (detail) {
      const fore = new CylinderGeometry(0.04, 0.035, 0.24, 4, 1, true);
      fore.rotateX(-1.0);
      fore.translate(sd * 0.225, -0.07, 0.11);
      parts.push(part(fore, 5));
    }
  }
  if (detail) {
    const hair = new SphereGeometry(0.104, 6, 2, 0, Math.PI * 2, 0, Math.PI * 0.52);
    hair.scale(0.93, 1.1, 1.03);
    hair.translate(0, 0.435, -0.005);
    parts.push(part(hair, 4));
    for (const sd of [1, -1]) {
      const thigh = new BoxGeometry(0.13, 0.12, 0.4);
      thigh.translate(sd * 0.095, -0.28, 0.2);
      parts.push(part(thigh, 3));
    }
  }
  return mergeGeometries(parts, false)!;
}

export interface CrowdOptions {
  /** rows (counted from the rope) drawn as detailed 3D people */
  rows0: number;
  /** further rows drawn as simple 3D people */
  rows1: number;
  /** tiers (0..3) filled with instances; the rest keep the painted crowd */
  tiers: number;
}

export interface CrowdSystem {
  group: Group;
  people: number;
  /** tiers that are covered by instances (their seat texture must be empty) */
  tiers: number;
  /** @param mood 0 silent .. 1 on their feet */
  update(time: number, mood: number): void;
  /** sharp intake of breath: hands to heads for a moment */
  gasp(): void;
  /** everybody jumps, starting at this angle round the ground and running both ways */
  wave(angle: number): void;
}

/** the movement every level shares: fills `stand` (0 sitting .. 1 up), `arms` (0 down .. 1 thrown up), `lean` */
const MOOD_GLSL = /* glsl */ `
uniform float uTime;
uniform float uMood;
uniform vec4 uGasp;   // x: seconds since the gasp
uniform vec4 uWave;   // x: origin angle, y: seconds since it started
attribute vec3 aWho;  // x,y: two random numbers of this person, z: angle round the ground
varying vec3 vWho;
void crowdMove( out float stand, out float arms, out float lean, out float bob ) {
	float ph = aWho.x;
	float ph2 = aWho.y;
	float delay = ph * 0.45;                       // everybody reacts in their own time
	float beat = sin( uTime * ( 4.0 + ph * 5.0 ) + ph * 6.2831 );
	// the keen ones are up first, the rest follow as the mood climbs
	float keen = smoothstep( 0.5, 0.95, uMood * ( 0.62 + ph2 * 0.55 ) );
	lean = smoothstep( 0.18, 0.55, uMood ) * ( 0.5 + 0.5 * ph );
	// the wave: a front travelling round the ground at 1.7 rad/s
	float d = abs( aWho.z - uWave.x );
	d = min( d, 6.2831853 - d );
	float wx = uWave.y * 1.7 - d - delay * 0.6;
	float wv = smoothstep( 0.0, 0.22, wx ) * ( 1.0 - smoothstep( 0.8, 1.5, wx ) );
	float jump = wv * abs( sin( wx * 7.0 ) );
	// the gasp
	float gx = uGasp.x - delay;
	float gs = smoothstep( 0.0, 0.1, gx ) * ( 1.0 - smoothstep( 0.55, 1.3, gx ) ) * step( 0.35, ph2 );
	stand = max( keen * ( 0.8 + 0.2 * max( 0.0, beat ) ), wv );
	arms = max( max( keen * step( 0.45, ph2 ) * ( 0.8 + 0.2 * beat ), wv ), gs * 0.75 );
	bob = 0.012 * sin( uTime * ( 0.7 + ph2 ) + ph * 20.0 ) + jump * 0.16 + gs * 0.03;
}
`;

function personMaterial(uniforms: Record<string, { value: unknown }>): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 1 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nvarying float vPart;\n' + MOOD_GLSL)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPart = aPart;
        vWho = aWho;
        float stand, arms, lean, bob;
        crowdMove( stand, arms, lean, bob );
        bool isArm = aPart > 1.5 && aPart < 2.5 || aPart > 4.5;
        if ( aPart < 2.5 || aPart > 3.5 ) {
          // upper body: lean in, get up
          transformed.z += max( 0.0, transformed.y + 0.25 ) * lean * 0.22 * ( 1.0 - stand );
          transformed.y += stand * 0.36 + bob;
        } else {
          // thighs swing down to standing legs
          float c = cos( stand * 1.45 ), s = sin( stand * 1.45 );
          vec2 p = vec2( transformed.z, transformed.y + 0.28 );
          transformed.z = p.x * c + p.y * s;
          transformed.y = -p.x * s + p.y * c - 0.28 + stand * 0.3;
        }
        if ( isArm ) {
          // arms go up past the head, or come together to clap for the ones who stay down
          transformed.y += arms * ( aPart > 4.5 ? 0.62 : 0.4 );
          transformed.z -= arms * ( aPart > 4.5 ? 0.1 : 0.0 );
          float clap = ( 1.0 - arms ) * smoothstep( 0.4, 0.7, uMood ) * step( aWho.y, 0.45 );
          transformed.x *= 1.0 - clap * ( 0.4 + 0.35 * max( 0.0, sin( uTime * 9.0 + aWho.x * 6.0 ) ) );
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPart;\nvarying vec3 vWho;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 skinTone = mix( vec3( 0.78, 0.56, 0.42 ), vec3( 0.27, 0.17, 0.11 ), fract( vWho.x * 7.13 ) );
        vec3 hairTone = mix( vec3( 0.03, 0.025, 0.02 ), vec3( 0.32, 0.25, 0.18 ), pow( fract( vWho.y * 3.7 ), 3.0 ) );
        vec3 legTone = mix( vec3( 0.08, 0.1, 0.16 ), vec3( 0.42, 0.4, 0.36 ), fract( vWho.y * 11.3 ) );
        if ( vPart > 4.5 ) diffuseColor.rgb = mix( skinTone, diffuseColor.rgb, step( 0.6, fract( vWho.x * 3.1 ) ) ); // bare or sleeved forearm
        else if ( vPart > 3.5 ) diffuseColor.rgb = hairTone;
        else if ( vPart > 2.5 ) diffuseColor.rgb = legTone;
        else if ( vPart > 0.5 && vPart < 1.5 ) diffuseColor.rgb = skinTone;`,
      );
  };
  mat.customProgramCacheKey = () => 'crowd-person';
  return mat;
}

/**
 * Render the detailed person into an atlas: two frames (sitting, standing with arms up).
 * Red = shirt, green = skin, blue = hair / legs, each already shaded; alpha = coverage.
 */
function bakeAtlas(renderer: WebGLRenderer, geo: BufferGeometry): Texture {
  const W = 128;
  const H = 192;
  const rt = new WebGLRenderTarget(W * 2, H, { depthBuffer: true });
  rt.texture.magFilter = NearestFilter;
  rt.texture.generateMipmaps = false;
  const mat = new ShaderMaterial({
    uniforms: { uUp: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aPart; uniform float uUp; varying float vPart; varying vec3 vN;
      void main() {
        vec3 p = position; vPart = aPart; vN = normal;
        bool arm = aPart > 1.5 && aPart < 2.5 || aPart > 4.5;
        if ( aPart < 2.5 || aPart > 3.5 ) p.y += uUp * 0.36;
        else { float c = cos( uUp * 1.45 ), s = sin( uUp * 1.45 ); vec2 q = vec2( p.z, p.y + 0.28 ); p.z = q.x * c + q.y * s; p.y = -q.x * s + q.y * c - 0.28 + uUp * 0.3; }
        if ( arm ) p.y += uUp * ( aPart > 4.5 ? 0.62 : 0.4 );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      varying float vPart; varying vec3 vN;
      void main() {
        float sh = 0.55 + 0.45 * clamp( dot( normalize( vN ), normalize( vec3( 0.3, 0.8, 0.5 ) ) ), 0.0, 1.0 );
        vec3 c = vec3( 0.0 );
        if ( vPart > 2.5 && vPart < 4.5 ) c.b = sh * ( vPart > 3.5 ? 0.5 : 1.0 );
        else if ( vPart > 0.5 && vPart < 1.5 || vPart > 4.5 ) c.g = sh;
        else c.r = sh;
        gl_FragColor = vec4( c, 1.0 );
      }`,
  });
  const scene = new Scene();
  const mesh = new Mesh(geo, mat);
  scene.add(mesh);
  // the billboard shows 0.7 m x 1.05 m, feet of the seat at the bottom
  const cam = new OrthographicCamera(-0.35, 0.35, 0.98, -0.42, 0.1, 5);
  cam.position.set(0, 0, 2);
  const prevTarget = renderer.getRenderTarget();
  const prevClear = new Color();
  renderer.getClearColor(prevClear);
  const prevAlpha = renderer.getClearAlpha();
  const vp = new Vector4();
  renderer.getViewport(vp);
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  const auto = renderer.autoClear;
  renderer.autoClear = false;
  for (let f = 0; f < 2; f++) {
    mat.uniforms.uUp.value = f;
    rt.viewport.set(f * W, 0, W, H);
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
  }
  renderer.autoClear = auto;
  rt.viewport.set(0, 0, W * 2, H);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClear, prevAlpha);
  mat.dispose();
  return rt.texture;
}

function billboardMaterial(atlas: Texture, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...uniforms, uAtlas: { value: atlas }, uLight: { value: 1 } },
    vertexShader: /* glsl */ `
      ${MOOD_GLSL}
      attribute vec3 aShirt;
      varying vec2 vUv; varying vec3 vShirt; varying float vFog;
      void main() {
        vWho = aWho; vShirt = aShirt;
        float stand, arms, lean, bob;
        crowdMove( stand, arms, lean, bob );
        float frame = step( 0.5, max( stand, arms ) );
        vUv = vec2( ( uv.x + frame ) * 0.5, uv.y );
        vec3 p = position;
        p.y += bob;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4( p, 1.0 );
        vFog = smoothstep( 260.0, 1100.0, -mv.z );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas; uniform float uLight;
      varying vec2 vUv; varying vec3 vShirt; varying vec3 vWho; varying float vFog;
      void main() {
        vec4 t = texture2D( uAtlas, vUv );
        if ( t.a < 0.5 ) discard;
        vec3 skinTone = mix( vec3( 0.78, 0.56, 0.42 ), vec3( 0.27, 0.17, 0.11 ), fract( vWho.x * 7.13 ) );
        vec3 dark = mix( vec3( 0.05, 0.05, 0.06 ), vec3( 0.3, 0.27, 0.22 ), fract( vWho.y * 3.7 ) * 0.6 );
        vec3 c = vShirt * t.r + skinTone * t.g + dark * t.b;
        gl_FragColor = vec4( c * uLight, 1.0 );
        #include <colorspace_fragment>
      }`,
  });
}

const HOME = ['#e9b824', '#e2b01f', '#f0c33a', '#d9a514'];

/**
 * Lay out every seat of the bowl and fill it. Stairs, tunnel mouths, the sheeting behind the
 * sight screens and about one seat in eight stay empty; two thirds wear the home gold.
 */
export function createCrowd(renderer: WebGLRenderer, tiers: [number, number, number][], opts: CrowdOptions): CrowdSystem {
  const group = new Group();
  const cz = CFG.world.fieldCenterZ;
  const uniforms = { uTime: { value: 0 }, uMood: { value: 0 }, uGasp: { value: new Vector4(99, 0, 0, 0) }, uWave: { value: new Vector4(0, 99, 0, 0) } };
  const geo0 = personGeometry(true);
  const geo1 = personGeometry(false);
  const quad = new PlaneGeometry(0.7, 1.4);
  quad.translate(0, 0.28, 0);
  const SECTORS = 8;
  type Seat = { x: number; y: number; z: number; a: number; h: number; w: number; r1: number; r2: number; shirt: string; yaw: number };
  const buckets: Seat[][][] = [0, 1, 2].map(() => Array.from({ length: SECTORS }, () => [] as Seat[]));
  const rnd = prand(8);
  const TAU = Math.PI * 2;
  let rowIndex = 0;
  for (let ti = 0; ti < Math.min(opts.tiers, tiers.length); ti++) {
    const [r0, r1] = tiers[ti];
    const aisles = 32 + ti * 8;
    const tunnels = aisles / 2;
    const rt = r0 + (r1 - r0) * 0.42;
    const rows = Math.floor((r1 - r0 - 0.7) / 0.9);
    for (let k = 0; k < rows; k++, rowIndex++) {
      const r = r0 + 0.6 + k * 0.9;
      const y = standHeight(r) + 0.47;
      const n = Math.floor((TAU * r) / 0.56);
      const lod = ti === 0 && k < opts.rows0 ? 0 : ti === 0 && k < opts.rows0 + opts.rows1 ? 1 : 2;
      let prevShirt = '';
      for (let j = 0; j < n; j++) {
        const a = (j / n) * TAU;
        // stairs
        const da = ((a - Math.PI / aisles) % (TAU / aisles) + TAU / aisles) % (TAU / aisles);
        if (Math.min(da, TAU / aisles - da) * r < 0.86) continue;
        // tunnel mouths and their surrounds
        const dt = (a % (TAU / tunnels) + TAU / tunnels) % (TAU / tunnels);
        if (Math.min(dt, TAU / tunnels - dt) * r < 2.5 && r > rt - 1.4 && r < rt + 3.0) continue;
        // sheeting behind the sight screens
        if (ti === 0 && (Math.min(a, TAU - a) < 0.22 || Math.abs(a - Math.PI) < 0.22)) continue;
        const c1 = rnd();
        const c2 = rnd();
        const c3 = rnd();
        if (c1 < 0.12 + ti * 0.04) continue; // an empty seat
        // two in three wear the home colour; neighbours never wear quite the same
        let shirt = c2 < 0.667 ? HOME[Math.floor(c3 * HOME.length)] : SHIRTS[Math.floor(c3 * SHIRTS.length)];
        if (shirt === prevShirt) shirt = c2 < 0.667 ? HOME[(HOME.indexOf(shirt) + 1) % HOME.length] : SHIRTS[(SHIRTS.indexOf(shirt) + 3) % SHIRTS.length];
        prevShirt = shirt;
        const aj = a + (rnd() - 0.5) * 0.12 / r;
        buckets[lod][Math.min(SECTORS - 1, Math.floor((a / TAU) * SECTORS))].push({
          x: Math.sin(aj) * r, y, z: cz + Math.cos(aj) * r, a,
          h: 0.88 + rnd() * 0.26, w: 0.9 + rnd() * 0.22, r1: rnd(), r2: rnd(), shirt, yaw: (rnd() - 0.5) * 0.5,
        });
      }
    }
  }

  const atlas = bakeAtlas(renderer, geo0);
  const mat3d = personMaterial(uniforms);
  const matFlat = billboardMaterial(atlas, uniforms);
  const m = new Matrix4();
  const sc = new Matrix4();
  const col = new Color();
  let people = 0;
  for (let lod = 0; lod < 3; lod++) {
    for (let s = 0; s < SECTORS; s++) {
      const seats = buckets[lod][s];
      if (!seats.length) continue;
      people += seats.length;
      const geo = (lod === 0 ? geo0 : lod === 1 ? geo1 : quad).clone();
      const mesh = new InstancedMesh(geo, lod === 2 ? matFlat : mat3d, seats.length);
      const who = new Float32Array(seats.length * 3);
      const shirt = lod === 2 ? new Float32Array(seats.length * 3) : null;
      let cx = 0, cy = 0, czz = 0;
      seats.forEach((p, i) => {
        // everybody faces the middle; the flat ones face it squarely so the picture is never seen edge-on
        m.makeRotationY(p.a + Math.PI + (lod === 2 ? 0 : p.yaw));
        m.multiply(sc.makeScale(p.w, p.h, p.w));
        m.setPosition(p.x, p.y, p.z);
        mesh.setMatrixAt(i, m);
        col.set(p.shirt);
        if (shirt) {
          col.convertSRGBToLinear();
          shirt.set([col.r, col.g, col.b], i * 3);
        } else mesh.setColorAt(i, col);
        who.set([p.r1, p.r2, p.a], i * 3);
        cx += p.x; cy += p.y; czz += p.z;
      });
      geo.setAttribute('aWho', new InstancedBufferAttribute(who, 3));
      if (shirt) geo.setAttribute('aShirt', new InstancedBufferAttribute(shirt, 3));
      mesh.instanceMatrix.needsUpdate = true;
      // one bounding sphere per sector so whole blocks outside the picture are skipped
      mesh.computeBoundingSphere();
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 1.5;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  let gaspAt = -99;
  let waveAt = -99;
  return {
    group,
    people,
    tiers: Math.min(opts.tiers, tiers.length),
    update(time, mood) {
      uniforms.uTime.value = time;
      uniforms.uMood.value = mood;
      uniforms.uGasp.value.x = time - gaspAt;
      uniforms.uWave.value.y = time - waveAt;
      (this as CrowdSystem & { _t: number })._t = time;
    },
    gasp() {
      gaspAt = (this as CrowdSystem & { _t?: number })._t ?? 0;
    },
    wave(angle) {
      waveAt = (this as CrowdSystem & { _t?: number })._t ?? 0;
      uniforms.uWave.value.x = ((angle % TAU) + TAU) % TAU;
    },
  };
}

/** light level for the flat people (they are unlit pictures): call when day/night changes */
export function setCrowdLight(c: CrowdSystem, k: number) {
  c.group.traverse((o) => {
    const mt = (o as Mesh).material as ShaderMaterial | undefined;
    if (mt && (mt as ShaderMaterial).uniforms?.uLight) (mt as ShaderMaterial).uniforms.uLight.value = k;
  });
}
