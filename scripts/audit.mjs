// Runs the in-game audit (src/dev/AuditMode.ts) headlessly and writes audit/<name>.png + audit/audit.json
// usage: node scripts/audit.mjs [baseUrl] [quality]     e.g. node scripts/audit.mjs http://localhost:4173/ high
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] || 'http://localhost:4173/';
const q = process.argv[3] || 'high';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url + (url.includes('?') ? '&' : '?') + 'audit=manual&dev=1&quality=' + q);
await page.waitForFunction(() => window.__game && window.__audit, null, { timeout: 30000 });
const gpu = await page.evaluate(() => { const gl = window.__game.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
const shots = await page.evaluate(() => window.__audit(false));
fs.mkdirSync('audit', { recursive: true });
for (const s of shots) { fs.writeFileSync(`audit/${s.name}.png`, Buffer.from(s.png.split(',')[1], 'base64')); delete s.png; }
fs.writeFileSync('audit/audit.json', JSON.stringify({ when: new Date().toISOString(), quality: q, gpu, shots }, null, 2));
console.log('gpu:', gpu);
console.table(shots);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
