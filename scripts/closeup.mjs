// Dev helper: park the camera at fixed positions around the batsman / bowler and save screenshots.
// usage: node scripts/closeup.mjs <prefix> [url]
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const prefix = process.argv[2] || 'close';
const url = process.argv[3] || 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto(url + (url.includes('?') ? '&' : '?') + 'quality=' + (process.env.Q || 'high'));
await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
await page.evaluate(() => window.__game.startMode('practice'));
await page.waitForTimeout(1500);
const views = {
  bat_front: [[1.6, 1.25, -2.6], [-0.3, 0.95, -0.9]],
  bat_side: [[2.4, 1.1, -0.7], [-0.3, 0.95, -0.9]],
  bat_hands: [[0.55, 1.05, -1.75], [-0.15, 0.85, -0.95]],
  bat_back: [[0.5, 1.85, 2.6], [0.3, 0.9, -6]],
  keeper: [[1.5, 1.2, 4.5], [0, 0.8, 7.5]],
  bowler: [[1.8, 1.5, -16.5], [0, 1.1, -20]],
  bat_rear: [[-0.5, 1.3, 1.6], [-0.45, 1.1, -1]],
  wide: [[30, 22, 55], [0, 6, -30]],
  crowd: [[20, 3, -40], [60, 9, -75]],
  stands: [[0, 1.8, 30], [0, 14, -90]],
  grass: [[6, 0.5, 6], [0, 0.3, -6]],
};
const only = process.env.VIEWS ? process.env.VIEWS.split(',') : Object.keys(views);
for (const name of only) {
  const [p, l] = views[name];
  await page.evaluate(([p, l]) => {
    const c = window.__game.cams;
    c.mode = 'stumps'; c.blend = 1; c.fovTarget = 40;
    c.anchor.set(p[0], p[1], p[2]); c.focus.set(l[0], l[1], l[2]);
  }, [p, l]);
  await page.waitForTimeout(700);
  await page.evaluate(() => { for (const id of ['hud', 'banner']) { const e = document.getElementById(id); if (e) e.style.opacity = '0'; } });
  await page.screenshot({ path: `shots/${prefix}_${name}.png` });
}
console.log('errors:', errors.length ? errors.slice(0, 6) : 'none');
await browser.close();
