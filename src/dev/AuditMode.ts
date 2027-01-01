/**
 * Visual audit: five fixed cameras, a screenshot and a frame-time reading from each.
 * Open the game with ?audit=1 (or run scripts/audit.mjs). It freezes one delivery in
 * mid-flight so every run shows the same moment, and changes nothing about the game.
 */
import { Vector3 } from 'three';

export interface AuditShot {
  name: string;
  /** mean and 95th-percentile time between displayed frames, ms */
  frameMs: number;
  frameP95: number;
  /** time for one render call including GPU completion, ms */
  renderMs: number;
  drawCalls: number;
  triangles: number;
  width: number;
  height: number;
  png: string;
}

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));

export async function runAudit(game: any, save = true): Promise<AuditShot[]> {
  game.startMode('practice');
  // wait for a ball to be about half way down, then stop game time
  const t0 = performance.now();
  while (performance.now() - t0 < 20000) {
    await frame();
    if (game.dstate === 'live' && game.ball.mesh.position.z > -11) break;
  }
  game.dev.slow = 0;

  // the deepest fielder stands in for "a fielder on the boundary"
  let deep = game.fielders[0];
  for (const f of game.fielders) if (f.rig.root.position.length() > deep.rig.root.position.length()) deep = f;
  const fp: Vector3 = deep.rig.root.position;
  const inward = fp.clone().setY(0).normalize().multiplyScalar(-4.5);
  const cams: [string, number[], number[]][] = [
    ['1_behind_bowler', [0.9, 2.2, -27.5], [0, 1.0, 0]],
    ['2_behind_batsman', [0.5, 1.9, 3.4], [0, 1.0, -20]],
    ['3_side_on_crease', [9, 1.4, -0.8], [0, 1.0, -0.8]],
    ['4_boundary_fielder', [fp.x + inward.x, 1.5, fp.z + inward.z], [fp.x, 1.05, fp.z]],
    ['5_crowd', [40, 2.6, -50], [56, 6.5, -66]],
  ];
  const canvas: HTMLCanvasElement = game.renderer.domElement;
  const gl = game.renderer.getContext();
  const out: AuditShot[] = [];
  for (const [name, p, l] of cams) {
    const c = game.cams;
    c.mode = 'stumps';
    c.blend = 1;
    c.fovTarget = 40;
    c.anchor.set(p[0], p[1], p[2]);
    c.focus.set(l[0], l[1], l[2]);
    for (let i = 0; i < 30; i++) await frame(); // let the lens settle and shaders compile
    const dts: number[] = [];
    let last = await frame();
    for (let i = 0; i < 60; i++) {
      const now = await frame();
      dts.push(now - last);
      last = now;
    }
    dts.sort((a, b) => a - b);
    // an explicit render, timed to GPU completion, then read back in the same task
    const r0 = performance.now();
    game.renderer.render(game.scene, c.camera);
    gl.finish();
    const renderMs = performance.now() - r0;
    const info = game.renderer.info.render;
    out.push({
      name,
      frameMs: +(dts.reduce((a, b) => a + b, 0) / dts.length).toFixed(2),
      frameP95: +dts[Math.floor(dts.length * 0.95)].toFixed(2),
      renderMs: +renderMs.toFixed(2),
      drawCalls: info.calls,
      triangles: info.triangles,
      width: canvas.width,
      height: canvas.height,
      png: canvas.toDataURL('image/png'),
    });
  }
  if (save) {
    // in a browser: download the five pictures and show the timings
    for (const s of out) {
      const a = document.createElement('a');
      a.href = s.png;
      a.download = `audit_${s.name}.png`;
      a.click();
    }
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99;background:rgba(0,0,0,.8);color:#fff;padding:10px;font:12px monospace;border-radius:8px';
    box.textContent = out.map((s) => `${s.name.padEnd(20)} ${s.frameMs} ms/frame (p95 ${s.frameP95})  render ${s.renderMs} ms  ${s.drawCalls} draws  ${s.triangles} tris`).join('\n');
    document.body.appendChild(box);
  }
  return out;
}
