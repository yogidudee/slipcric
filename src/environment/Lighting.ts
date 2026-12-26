import { AmbientLight, DirectionalLight, Fog, HemisphereLight, Scene } from 'three';
import { SUN_DIR } from './Sky';

export interface LightRig {
  sun: DirectionalLight;
  setShadows(size: number): void;
}

/** Warm key light with one tightly-fitted shadow map over the square, cool sky fill, floodlight kick. */
export function createLighting(scene: Scene): LightRig {
  scene.fog = new Fog(0xdccdb4, 140, 620);
  const hemi = new HemisphereLight(0xbfd6ff, 0x4d5c34, 0.78);
  scene.add(hemi);
  scene.add(new AmbientLight(0xffffff, 0.05));

  const sun = new DirectionalLight(0xffd9a6, 3.7);
  sun.position.copy(SUN_DIR).multiplyScalar(90).add(sun.target.position.set(0, 0, -8));
  scene.add(sun, sun.target);
  const cam = sun.shadow.camera;
  cam.left = -24;
  cam.right = 24;
  cam.top = 30;
  cam.bottom = -30;
  cam.near = 20;
  cam.far = 180;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;

  // the floodlights are just coming on: a faint cool fill from the far side
  const flood = new DirectionalLight(0xdfeaff, 0.5);
  flood.position.set(-60, 55, -70);
  scene.add(flood);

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
