// Headless run of the on-device profiler: node scripts/perf.mjs [baseUrl] [quality]
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:4173/';
const q = process.argv[3] || 'high';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(base + (base.includes('?') ? '&' : '?') + 'perf&quality=' + q);
await p.waitForFunction(() => window.__perf && window.__game, null, { timeout: 60000 });
await p.waitForTimeout(2500);
const r = await p.evaluate(() => window.__perf());
console.log(await p.evaluate(() => document.getElementById('perf-report').textContent));
console.log('errors:', errs.length ? errs : 'none');
await b.close();
