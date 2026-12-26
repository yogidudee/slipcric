import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { CameraManager } from '../src/camera/CameraManager';

/** the screenshot case: ball held by a fielder, another fielder's back right in front of the lens */
function run(blockers: Vector3[], avoid: boolean) {
  const cams = new CameraManager() as any;
  cams.blockers = blockers.map((position) => ({ position }));
  if (!avoid) cams.unblock = () => {};
  const ball = new Vector3(6, 1, -30);
  cams.set('follow', { anchor: new Vector3(0, 0.4, 4), ball, followK: 0.4, duration: 0.2 });
  for (let i = 0; i < 180; i++) cams.update(1 / 60, ball);
  return { clear: cams.clear(cams.camera.position, cams.curLook) as boolean, cams };
}

describe('broadcast camera obstruction', () => {
  // a fielder standing 2 m in front of where the follow camera settles, on its line to the ball
  const inTheWay = () => {
    const probe = run([], false).cams;
    const p = probe.camera.position.clone();
    const d = probe.curLook.clone().sub(p).setY(0).normalize();
    return new Vector3(p.x + d.x * 2, 0, p.z + d.z * 2);
  };

  it('is obstructed without avoidance (the reported bug)', () => {
    expect(run([inTheWay()], false).clear).toBe(false);
  });
  it('moves to a clear view of the ball', () => {
    expect(run([inTheWay()], true).clear).toBe(true);
  });
  it('leaves an unobstructed camera where it was', () => {
    const a = run([new Vector3(-30, 0, -40)], true).cams.camera.position;
    const b = run([], false).cams.camera.position;
    expect(a.distanceTo(b)).toBeLessThan(1e-6);
  });
  it('keeps the batting camera untouched', () => {
    const cams = new CameraManager() as any;
    cams.blockers = [{ position: new Vector3(0, 0, 1) }];
    cams.set('first', { duration: 0 });
    cams.update(1 / 60, new Vector3(0, 1, -10));
    const before = cams.camera.position.clone();
    for (let i = 0; i < 60; i++) cams.update(1 / 60, new Vector3(0, 1, -10));
    expect(cams.camera.position.distanceTo(before)).toBeLessThan(0.02);
  });
});
