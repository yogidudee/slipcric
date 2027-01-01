import { Color, MeshStandardMaterial, RepeatWrapping, Texture, TextureLoader, Vector3, Vector4 } from 'three';

/**
 * Fine surface detail for a standard material: a tiling texture holding a tangent-space
 * normal in red/green and roughness in blue (scanned cloth, leather, wood - see sources.txt).
 * Meshes without useful UVs are mapped by box projection of their rest-pose position, so the
 * weave stays glued to a skinned garment. Optional wear: two height bands where dirt builds up.
 */
export interface SurfaceSpec {
  tex: string;
  /** repeats per metre (box projection) or per UV unit */
  scale: number;
  /** how strongly the scanned relief tilts the normal */
  strength: number;
  /** use the mesh UVs instead of box projection */
  uv?: boolean;
  /** [height m, half-range m, amount] x2, and the colour dirt pulls towards */
  wear?: [number, number, number, number, number, number];
  wearTint?: number;
}

const cache = new Map<string, Texture>();
function load(url: string): Texture {
  let t = cache.get(url);
  if (!t) {
    t = new TextureLoader().load(url);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 4;
    cache.set(url, t);
  }
  return t;
}

export function applySurface<T extends MeshStandardMaterial>(mat: T, s: SurfaceSpec): T {
  const u = {
    uDetail: { value: load(s.tex) },
    uDetailK: { value: new Vector3(s.scale, s.strength, s.uv ? 1 : 0) },
    uWearA: { value: new Vector4(s.wear?.[0] ?? 0, s.wear?.[1] ?? 1, s.wear?.[2] ?? 0, 0) },
    uWearB: { value: new Vector4(s.wear?.[3] ?? 0, s.wear?.[4] ?? 1, s.wear?.[5] ?? 0, 0) },
    uWearTint: { value: new Color(s.wearTint ?? 0x8a7d55) },
  };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRestP;\nvarying vec3 vRestN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestP = position;\nvRestN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRestP;
varying vec3 vRestN;
uniform sampler2D uDetail;
uniform vec3 uDetailK;
uniform vec4 uWearA;
uniform vec4 uWearB;
uniform vec3 uWearTint;`,
      )
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
vec2 detailUv() {
	#ifdef USE_MAP
		if ( uDetailK.z > 0.5 ) return vMapUv * uDetailK.x;
	#endif
	vec3 a = abs( vRestN );
	vec2 p = a.x > a.y && a.x > a.z ? vRestP.zy : ( a.y > a.z ? vRestP.xz : vRestP.xy );
	return p * uDetailK.x;
}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
	vec2 dUv = detailUv();
	vec3 dTex = texture2D( uDetail, dUv ).rgb;
	{
		// dirt gathers in bands (knees, hems, toes) and breaks up with the scan's own grain
		float blotch = texture2D( uDetail, dUv * 0.11 ).b * 0.7 + dTex.b * 0.3;
		float wa = uWearA.z * smoothstep( uWearA.y, 0.0, abs( vRestP.y - uWearA.x ) );
		float wb = uWearB.z * smoothstep( uWearB.y, 0.0, abs( vRestP.y - uWearB.x ) );
		float w = clamp( ( wa + wb ) * smoothstep( 0.25, 0.75, blotch ) * 1.6, 0.0, 0.85 );
		diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uWearTint, w );
	}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
	{
		vec2 dn = ( dTex.rg * 2.0 - 1.0 ) * uDetailK.y;
		vec3 q0 = dFdx( - vViewPosition );
		vec3 q1 = dFdy( - vViewPosition );
		vec2 st0 = dFdx( dUv );
		vec2 st1 = dFdy( dUv );
		vec3 q1p = cross( q1, normal );
		vec3 q0p = cross( normal, q0 );
		vec3 T = q1p * st0.x + q0p * st1.x;
		vec3 B = q1p * st0.y + q0p * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float sc = det == 0.0 ? 0.0 : inversesqrt( det );
		normal = normalize( T * ( dn.x * sc ) + B * ( dn.y * sc ) + normal );
		roughnessFactor = clamp( roughnessFactor * mix( 0.7, 1.3, dTex.b ), 0.05, 1.0 );
	}`,
      );
  };
  mat.customProgramCacheKey = () => 'surf|' + s.tex + '|' + (s.uv ? 1 : 0);
  return mat;
}

const P = './textures/pbr/';
/** what each kind of surface on a player is made of */
export const SURFACES: Record<string, SurfaceSpec> = {
  shirt: { tex: P + 'cloth_nr.jpg', scale: 55, strength: 2.6 },
  trousers: { tex: P + 'twill_nr.jpg', scale: 50, strength: 2.6, wear: [0.5, 0.1, 0.4, 0.1, 0.12, 0.35], wearTint: 0x8f8a5c },
  cap: { tex: P + 'twill_nr.jpg', scale: 60, strength: 2.2 },
  pads: { tex: P + 'leather_nr.jpg', scale: 9, strength: 3.0, wear: [0.13, 0.16, 0.6, 0.5, 0.08, 0.4], wearTint: 0x8a7a4e },
  gloves: { tex: P + 'leather_nr.jpg', scale: 16, strength: 3.0, wear: [1.08, 0.12, 0.3, 0, 1, 0], wearTint: 0xa3977a },
  shoes: { tex: P + 'leather_nr.jpg', scale: 14, strength: 2.5, wear: [0.03, 0.09, 0.55, 0, 1, 0], wearTint: 0x7d7a4c },
  skin: { tex: P + 'skin_nr.jpg', scale: 14, strength: 0.5 },
  wood: { tex: P + 'wood_nr.jpg', scale: 6, strength: 1.6 },
};
