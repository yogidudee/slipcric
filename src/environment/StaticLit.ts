import { Color, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D } from 'three';
import { SUN_DIR } from './Sky';

/**
 * Cheap shading for everything in the ground that never moves (stands, roof, walls, rails).
 * The light on it never changes during a match, so instead of full per-pixel physically based
 * shading it is worked out once per corner (vertex) from a fixed sun and sky and simply
 * multiplied into the colour: no environment lookups, no specular, no shadow-map reads.
 */
const U = {
  uSLSun: { value: SUN_DIR.clone() },
  uSLSunCol: { value: new Color() },
  uSLSky: { value: new Color() },
  uSLGround: { value: new Color() },
};

export function setStaticLight(night: boolean) {
  if (night) {
    // floodlights from all four corners: mostly from above, cool white
    U.uSLSun.value.set(0, 1, 0);
    U.uSLSunCol.value.setRGB(0.62, 0.64, 0.68);
    U.uSLSky.value.setRGB(0.3, 0.31, 0.34);
    U.uSLGround.value.setRGB(0.1, 0.12, 0.1);
  } else {
    U.uSLSun.value.copy(SUN_DIR);
    U.uSLSunCol.value.setRGB(1.25, 1.16, 1.02);
    U.uSLSky.value.setRGB(0.52, 0.6, 0.74);
    U.uSLGround.value.setRGB(0.3, 0.32, 0.26);
  }
}
setStaticLight(false);

const cache = new Map<string, MeshBasicMaterial>();
function convert(src: MeshStandardMaterial): MeshBasicMaterial {
  let m = cache.get(src.uuid);
  if (m) return m;
  m = new MeshBasicMaterial({ color: src.color, map: src.map, side: src.side, transparent: src.transparent, opacity: src.opacity, vertexColors: src.vertexColors });
  // metals have no diffuse colour of their own: stand in a mid grey of their tint
  if (src.metalness > 0.4) m.color = src.color.clone().multiplyScalar(0.55);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSLSun;\nuniform vec3 uSLSunCol;\nuniform vec3 uSLSky;\nuniform vec3 uSLGround;\nvarying vec3 vSLFront;\nvarying vec3 vSLBack;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          mat3 nm = mat3( modelMatrix );
          #ifdef USE_INSTANCING
            nm = nm * mat3( instanceMatrix );
          #endif
          vec3 wn = normalize( nm * normal );
          vSLFront = mix( uSLGround, uSLSky, wn.y * 0.5 + 0.5 ) + uSLSunCol * max( dot( wn, uSLSun ), 0.0 );
          vSLBack = mix( uSLGround, uSLSky, -wn.y * 0.5 + 0.5 ) + uSLSunCol * max( dot( -wn, uSLSun ), 0.0 );
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSLFront;\nvarying vec3 vSLBack;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n\tdiffuseColor.rgb *= gl_FrontFacing ? vSLFront : vSLBack;');
  };
  m.customProgramCacheKey = () => 'static-lit';
  cache.set(src.uuid, m);
  return m;
}

/** swap the materials of every static mesh under `root` (except `skip` and anything glowing or glassy) */
export function makeStatic(root: Object3D, skip: Object3D[]): number {
  let n = 0;
  const walk = (o: Object3D) => {
    if (skip.includes(o)) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material)) {
      const mt = mesh.material as Material as MeshStandardMaterial;
      const glows = mt.emissiveMap || (mt.emissive && mt.emissive.getHex() !== 0);
      if (mt.isMeshStandardMaterial && !glows && mt.metalness < 0.8 && !mt.transparent) {
        mesh.material = convert(mt);
        mesh.receiveShadow = false;
        n++;
      }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return n;
}
