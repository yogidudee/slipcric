import { DirectionalLight, Fog, HemisphereLight, Scene, ShaderChunk, Vector3 } from 'three';
import { SUN_DIR } from './Sky';

export type MatchTime = 'day' | 'night';

export interface LightRig {
  sun: DirectionalLight;
  setShadows(size: number): void;
  /** present on rigs that can switch between day and night */
  setTime?(t: MatchTime): void;
}

/** centre of the shadowed area: the square and its surrounds */
const FOCUS = new Vector3(0, 0, -9);

/**
 * Shadows whose edges widen with the distance between the thing casting them and the ground
 * (percentage-closer soft shadows): crisp at the boot, soft at the shoulder. Replaces the
 * soft-PCF filter inside three's shadow chunk. `shadowRadius` carries, per light,
 * (depth range x tan of the light's angular size / shadow frustum width).
 */
let patched = false;
function patchShadows() {
  if (patched) return;
  patched = true;
  const helper = /* glsl */ `
	const vec2 PCSS_DISK[12] = vec2[12](
		vec2( -0.326, -0.406 ), vec2( -0.840, -0.074 ), vec2( -0.696, 0.457 ), vec2( -0.203, 0.621 ),
		vec2( 0.962, -0.195 ), vec2( 0.473, -0.480 ), vec2( 0.519, 0.767 ), vec2( 0.185, -0.893 ),
		vec2( 0.507, 0.064 ), vec2( 0.896, 0.412 ), vec2( -0.322, -0.933 ), vec2( -0.792, -0.598 ) );
	float pcssShadow( sampler2D map, vec2 mapSize, vec4 coord, float k ) {
		float texel = 1.0 / mapSize.x;
		// a different rotation of the sample disc at every pixel turns banding into fine grain
		float a = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
		mat2 rot = mat2( cos( a ), -sin( a ), sin( a ), cos( a ) );
		float zr = coord.z;
		float search = clamp( k * 0.03, 1.5 * texel, 0.02 );
		float sum = 0.0;
		float n = 0.0;
		for ( int i = 0; i < 8; i ++ ) {
			float d = unpackRGBAToDepth( texture2D( map, coord.xy + rot * PCSS_DISK[ i ] * search ) );
			if ( d < zr ) { sum += d; n += 1.0; }
		}
		if ( n < 0.5 ) return 1.0;
		float pen = clamp( ( zr - sum / n ) * k, 0.9 * texel, 0.02 );
		float s = 0.0;
		for ( int i = 0; i < 12; i ++ ) s += texture2DCompare( map, coord.xy + rot * PCSS_DISK[ i ] * pen, zr );
		return s / 12.0;
	}
`;
  let c = ShaderChunk.shadowmap_pars_fragment;
  c = c.replace('\tfloat getShadow(', helper + '\tfloat getShadow(');
  c = c.replace('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )\n\t\t\tshadow = pcssShadow( shadowMap, shadowMapSize, shadowCoord, shadowRadius );\n\t\t#elif defined( SHADOWMAP_TYPE_PCF_SOFT_STOCK )');
  ShaderChunk.shadowmap_pars_fragment = c;
}

/** an orthographic shadow box over the square for a light at `from`, and its softness from the light's angular size */
function fitShadow(light: DirectionalLight, from: Vector3, halfW: number, halfL: number, tanAngle: number) {
  light.position.copy(from);
  light.target.position.copy(FOCUS);
  const dist = from.distanceTo(FOCUS);
  const cam = light.shadow.camera;
  cam.left = -halfW;
  cam.right = halfW;
  cam.top = halfL;
  cam.bottom = -halfL;
  cam.near = Math.max(1, dist - 45);
  cam.far = dist + 45;
  cam.updateProjectionMatrix();
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.035;
  light.shadow.radius = ((cam.far - cam.near) * tanAngle) / (halfW * 2);
}

/**
 * Day: one sun; all fill light comes from the HDRI sky (scene.environment).
 * Night: four floodlight towers, each a shadow-casting light, over a dim night sky.
 * Real shadow maps cover the square only - players further out keep their cheap blobs.
 */
export function createLighting(scene: Scene, towers: Vector3[] = []): LightRig {
  patchShadows();
  const fog = new Fog(0xc9d6e6, 260, 1100);
  scene.fog = fog;

  const sun = new DirectionalLight(0xfff1dd, 5.0);
  fitShadow(sun, SUN_DIR.clone().multiplyScalar(90).add(FOCUS), 24, 30, 0.02);
  scene.add(sun, sun.target);

  // a whisper of ground bounce at night so the underside of a player is not pure black
  const bounce = new HemisphereLight(0x1a2233, 0x27401f, 0);
  scene.add(bounce);

  const floods = towers.map((p) => {
    const l = new DirectionalLight(0xfffaf0, 0);
    // a 14 m lamp bank seen from ~135 m
    fitShadow(l, p, 26, 32, 0.03);
    l.visible = false;
    scene.add(l, l.target);
    return l;
  });

  let size = 0;
  let time: MatchTime = 'day';
  const apply = () => {
    const night = time === 'night' && floods.length > 0;
    sun.visible = !night;
    sun.castShadow = !night && size > 0;
    bounce.intensity = night ? 0.15 : 0;
    fog.color.set(night ? 0x070a10 : 0xc9d6e6);
    fog.near = night ? 200 : 260;
    fog.far = night ? 900 : 1100;
    // every tower casts on the top quality level; on the middle one two opposite towers do,
    // the other two still light the scene
    const casters = size >= 2048 ? 4 : size > 0 ? 2 : 0;
    const mapSize = size >= 2048 ? 1024 : 512;
    floods.forEach((l, i) => {
      l.visible = night;
      // the towers are not equally bright from the middle: one is the key, which gives figures some shape
      l.intensity = night ? [2.6, 1.9, 1.5, 1.9][i % 4] : 0;
      l.castShadow = night && (i === 0 || i === 2 ? casters >= 2 : casters >= 4);
      if (l.castShadow && l.shadow.mapSize.x !== mapSize) {
        l.shadow.mapSize.set(mapSize, mapSize);
        l.shadow.map?.dispose();
        (l.shadow as any).map = null;
      }
    });
    if (sun.castShadow && sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      (sun.shadow as any).map = null;
    }
  };
  apply();
  return {
    sun,
    setShadows(s: number) {
      size = s;
      apply();
    },
    setTime(t: MatchTime) {
      time = t;
      apply();
    },
  };
}
