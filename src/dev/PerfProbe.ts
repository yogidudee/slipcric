/**
 * On-device frame profiler. Open the game with ?perf=1 on the device you care about and
 * wait about half a minute: it plays one ball to time the game logic, then freezes a
 * frame and times the picture with one part of the scene switched off at a time. The
 * table stays on screen; the same numbers are on window.__perfResult.
 *
 * "Graphics" times are measured by drawing the frame and forcing the graphics chip to
 * finish (a one-pixel read-back), so they do not depend on the display's refresh rate.
 */
import { Light, Object3D } from 'three';

export interface PerfReport {
  device: string;
  quality: string;
  pixels: string;
  /** milliseconds per frame while a ball is in play */
  cpu: { logicMean: number; logicMax: number; renderSubmitMean: number; frames: number };
  /** milliseconds to draw one frozen frame and finish it */
  gpuFull: number;
  /** what each part costs: full frame minus the frame without it */
  parts: { name: string; ms: number; share: number }[];
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
}

const raf = () => new Promise<number>((r) => requestAnimationFrame(r));
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

export async function runPerf(game: any): Promise<PerfReport> {
  const renderer = game.renderer;
  const gl: WebGL2RenderingContext = renderer.getContext();
  const px = new Uint8Array(4);

  // ---- 1. game logic and render submission, during a live ball ----
  game.perf.adaptive = false;
  game.perf.scale = 1;
  game.perf.applyBase();
  game.startMode('practice');
  const logic: number[] = [];
  const submit: number[] = [];
  const origFrame = game.frame.bind(game);
  const origRender = renderer.render.bind(renderer);
  let rMs = 0;
  renderer.render = (s: unknown, c: unknown) => {
    const t = performance.now();
    origRender(s, c);
    rMs += performance.now() - t;
  };
  let live = false;
  game.frame = (dt: number) => {
    rMs = 0;
    const t = performance.now();
    origFrame(dt);
    const total = performance.now() - t;
    if (live) {
      logic.push(total - rMs);
      submit.push(rMs);
    }
  };
  const t0 = performance.now();
  while (performance.now() - t0 < 25000) {
    await raf();
    live = game.dstate === 'runup' || game.dstate === 'live';
    if (game.dstate === 'live' && game.ball.mesh.position.z > -9) break;
  }
  live = false;
  game.frame = origFrame;
  renderer.render = origRender;
  game.dev.slow = 0;
  await raf();

  // ---- 2. the picture, one part at a time ----
  const draw = () => {
    const t = performance.now();
    renderer.render(game.scene, game.cams.camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return performance.now() - t;
  };
  const timed = () => {
    for (let i = 0; i < 4; i++) draw();
    const a: number[] = [];
    for (let i = 0; i < 12; i++) a.push(draw());
    return median(a);
  };
  const full = timed();
  const info = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };

  const hide = (objs: (Object3D | null | undefined)[]) => {
    const list = objs.filter(Boolean) as Object3D[];
    const was = list.map((o) => o.visible);
    list.forEach((o) => (o.visible = false));
    return () => list.forEach((o, i) => (o.visible = was[i]));
  };
  const players: Object3D[] = [game.bowler, game.umpire, game.striker, game.nonStriker, ...game.fielders].filter(Boolean).map((p: any) => p.rig.root);
  const stadium = game.stadium;
  const crowd: Object3D | null = stadium.crowd?.group ?? null;
  const lights: Light[] = [];
  game.scene.traverse((o: Object3D) => {
    if ((o as Light).isLight && (o as Light).castShadow) lights.push(o as Light);
  });
  const tests: [string, () => () => void][] = [
    ['players (models + skinning)', () => hide(players)],
    ['crowd', () => hide([crowd])],
    ['stadium, grass and pitch (without crowd)', () => {
      const back = hide((stadium.group.children as Object3D[]).filter((c) => c !== crowd));
      return back;
    }],
    ['shadow maps', () => {
      lights.forEach((l) => (l.castShadow = false));
      return () => lights.forEach((l) => (l.castShadow = true));
    }],
    ['pixels (cost of the other half of the resolution)', () => {
      const pr = renderer.getPixelRatio();
      renderer.setPixelRatio(pr * 0.7071);
      return () => renderer.setPixelRatio(pr);
    }],
  ];
  const parts: PerfReport['parts'] = [];
  for (const [name, off] of tests) {
    const back = off();
    const t = timed();
    back();
    parts.push({ name, ms: Math.max(0, full - t), share: Math.max(0, (full - t) / full) });
  }
  timed();
  parts.sort((a, b) => b.ms - a.ms);

  const size = { x: gl.drawingBufferWidth, y: gl.drawingBufferHeight };
  const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const report: PerfReport = {
    device: navigator.userAgent,
    quality: game.settings.quality,
    pixels: `${size.x}x${size.y}`,
    cpu: { logicMean: avg(logic), logicMax: Math.max(0, ...logic), renderSubmitMean: avg(submit), frames: logic.length },
    gpuFull: full,
    parts,
    drawCalls: info.calls,
    triangles: info.tris,
    textures: renderer.info.memory.textures,
    geometries: renderer.info.memory.geometries,
  };
  (window as any).__perfResult = report;

  const f = (n: number) => n.toFixed(2).padStart(7);
  const lines = [
    `SWEET SPOT frame profile - quality ${report.quality}, ${report.pixels}`,
    ``,
    `PROCESSOR (per frame, ball in play, ${report.cpu.frames} frames)`,
    `${f(report.cpu.logicMean)} ms  game logic: input, physics, animation, skinning set-up (worst ${report.cpu.logicMax.toFixed(1)})`,
    `${f(report.cpu.renderSubmitMean)} ms  preparing and sending draw calls (${report.drawCalls} calls)`,
    ``,
    `GRAPHICS CHIP (one frame drawn and finished): ${report.gpuFull.toFixed(2)} ms, ${report.triangles} triangles`,
    ...parts.map((p) => `${f(p.ms)} ms  ${(p.share * 100).toFixed(0).padStart(3)}%  ${p.name}`),
    ``,
    `textures ${report.textures}, geometries ${report.geometries}`,
  ];
  const pre = document.createElement('pre');
  pre.id = 'perf-report';
  pre.textContent = lines.join('\n');
  pre.style.cssText = 'position:fixed;left:0;top:0;right:0;margin:0;padding:10px;z-index:99999;background:rgba(0,0,0,.86);color:#d8ffb0;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;max-height:100%;overflow:auto';
  document.body.appendChild(pre);
  console.log(lines.join('\n'));
  return report;
}
