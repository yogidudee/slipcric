// Browser smoke test. Needs a built game being served (npm run build && npm run preview)
// and Playwright available:  NODE_PATH=$(npm root -g) node scripts/e2e.mjs [url]
// Emulates a phone in landscape, feeds synthetic device-orientation samples through the
// real motion pipeline, then plays a 12 Ball Challenge to the results screen.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] || 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
const errors = [];
const fails = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto(url + '?quality=low');
await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
await page.waitForTimeout(800);
await page.screenshot({ path: 'shots/e2e-menu.png' });

// ---- motion pipeline: calibrate at a held pose, then tilt
const m = await page.evaluate(async () => {
  const g = window.__game;
  const mo = g.input.motion;
  g.input.scheme = 'motion';
  mo.status = 'active';
  const hold = { beta: 5, gamma: -55 }; // phone held in landscape, tilted back a little
  await new Promise((res) => { mo.calibrate(res); const id = setInterval(() => { if (mo.calibration.calibrated) clearInterval(id); else mo.inject(hold.beta, hold.gamma); }, 5); });
  const feed = async (b, gm) => { for (let i = 0; i < 40; i++) { mo.inject(b, gm); await new Promise((r) => setTimeout(r, 8)); } return { u: mo.u, v: mo.v }; };
  const neutral = await feed(hold.beta, hold.gamma);
  const a = await feed(hold.beta + 12, hold.gamma);
  const b = await feed(hold.beta - 12, hold.gamma);
  const c = await feed(hold.beta, hold.gamma + 12);
  const d = await feed(hold.beta, hold.gamma - 12);
  await feed(hold.beta, hold.gamma);
  return { neutral, a, b, c, d };
});
console.log('motion', JSON.stringify(m));
check(Math.abs(m.neutral.u) < 0.05 && Math.abs(m.neutral.v) < 0.05, 'neutral pose gives a centred bat');
check(Math.abs(m.a.u - m.b.u) > 0.5 || Math.abs(m.a.v - m.b.v) > 0.5, 'beta tilt moves the bat');
check(Math.abs(m.c.u - m.d.u) > 0.5 || Math.abs(m.c.v - m.d.v) > 0.5, 'gamma tilt moves the bat');
check(Math.sign(m.a.u - m.b.u) !== 0 && Math.abs(m.a.u) + Math.abs(m.a.v) > 0.3, 'opposite tilts give opposite commands');

// ---- 12 Ball Challenge: miss three straight ones -> three wickets -> results
await page.evaluate(() => { const g = window.__game; g.dev.forceType = 'straight'; g.dev.auto = 'miss'; g.startMode('challenge'); });
await page.waitForFunction(() => window.__game.dstate === 'live', null, { timeout: 30000 });
await page.screenshot({ path: 'shots/e2e-play.png' });
await page.waitForFunction(() => window.__game.state === 'results', null, { timeout: 120000, polling: 100 });
await page.waitForTimeout(600);
await page.screenshot({ path: 'shots/e2e-results.png' });
const r = await page.evaluate(() => { const g = window.__game; return { wickets: g.score.wickets, balls: g.score.balls, runs: g.score.runs }; });
console.log('result', JSON.stringify(r));
check(r.wickets === 3, 'challenge ends after three wickets');
check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
await browser.close();
process.exit(fails.length ? 1 : 0);
