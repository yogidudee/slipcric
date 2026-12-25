import { Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { CFG } from '../core/Config';

/** Marker on the batting plane showing where the current delivery will arrive. */
export function createArrivalMarker(): Mesh {
  const m = new Mesh(
    new RingGeometry(CFG.world.ballRadius * 1.05, CFG.world.ballRadius * 1.45, 28),
    new MeshBasicMaterial({ color: 0xc8f31d, transparent: true, opacity: 0.9, depthTest: false }),
  );
  m.renderOrder = 30;
  m.visible = false;
  return m;
}
