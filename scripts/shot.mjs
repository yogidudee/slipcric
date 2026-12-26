// Dev helper: load the game, drive it via window.__game and save screenshots.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] || 'http://localhost:4173/';
const steps = (process.argv[3] || 'menu').split(',');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: process.env.VP ? { width: +process.env.VP.split('x')[0], height: +process.env.VP.split('x')[1] } : { width: 1280, height: 600 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto(url + (url.includes('?') ? '&' : '?') + 'quality=medium');
await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
await page.waitForTimeout(1500);
for (const s of steps) {
  const [name, arg] = s.split(':');
  if (name === 'menu') await page.screenshot({ path: 'shots/menu.png' });
  else if (name === 'start') { await page.evaluate((m) => window.__game.startMode(m), arg || 'practice'); }
  else if (name === 'auto') await page.evaluate((a) => { window.__game.dev.auto = a; }, arg);
  else if (name === 'type') await page.evaluate((a) => { window.__game.dev.forceType = a; }, arg);
  else if (name === 'force') await page.evaluate((a) => { window.__game.sim.forceCatch = a; }, arg);
  else if (name === 'eval') await page.evaluate(arg);
  else if (name === 'wait') await page.waitForTimeout(Number(arg));
  else if (name === 'mouse') { const [x, y] = arg.split('x').map(Number); await page.mouse.move(x, y); }
  else if (name === 'until') await page.waitForFunction((a) => eval(a), arg, { timeout: 30000, polling: 16 });
  else if (name === 'shot') await page.screenshot({ path: `shots/${arg}.png` });
  else if (name === 'info') console.log(await page.evaluate(() => { const g = window.__game; return JSON.stringify({ state: g.state, d: g.dstate, fps: g.perf.fps, draws: g.perf.drawCalls, tris: g.perf.triangles, out: g.sim.outcome, runs: g.score.runs }); }));
}
console.log('errors:', errors.length ? errors.slice(0, 8) : 'none');
await browser.close();
