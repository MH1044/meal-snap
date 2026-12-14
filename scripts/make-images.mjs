// Renders the PNG icons and the 1200x630 social image from the SVG sources with Chromium.
// Run: npm run icons
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const icon = readFileSync(resolve(root, 'public/icons/icon.svg'), 'utf8');
const maskable = readFileSync(resolve(root, 'public/icons/maskable.svg'), 'utf8');
const fraunces = resolve(root, 'node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2');
const atkinson = resolve(root, 'node_modules/@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-700-normal.woff2');
const b64 = (p) => readFileSync(p).toString('base64');

const browser = await chromium.launch();
const page = await browser.newPage();

async function svgToPng(svg, size, out, transparent = true) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: resolve(root, out), omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
}

await svgToPng(icon, 32, 'public/icons/icon-32.png');
await svgToPng(icon, 192, 'public/icons/icon-192.png');
await svgToPng(icon, 512, 'public/icons/icon-512.png');
await svgToPng(maskable, 180, 'public/icons/apple-touch-icon.png', false);
await svgToPng(maskable, 512, 'public/icons/maskable-512.png', false);

await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<!doctype html><html><head><style>
@font-face{font-family:F;src:url(data:font/woff2;base64,${b64(fraunces)}) format('woff2');font-weight:100 900}
@font-face{font-family:A;src:url(data:font/woff2;base64,${b64(atkinson)}) format('woff2');font-weight:700}
body{margin:0;width:1200px;height:630px;background:#f4ecdc;color:#1d2a22;font-family:A;position:relative;overflow:hidden}
.lines{position:absolute;inset:0;background:repeating-linear-gradient(to bottom,transparent 0 47px,rgba(214,200,171,.55) 47px 48px)}
.wrap{position:absolute;left:80px;top:90px;width:620px}
h1{font-family:F;font-weight:700;font-size:66px;line-height:1.05;margin:24px 0 20px;letter-spacing:-1px}
p{font-size:30px;line-height:1.35;margin:0;color:#3c463b}
.brand{display:flex;align-items:center;gap:18px;font-family:F;font-weight:700;font-size:44px}
.card{position:absolute;right:70px;top:120px;width:330px;background:#fffaf0;border:2px solid #d6c8ab;border-radius:22px;padding:28px;box-shadow:0 20px 40px -20px rgba(0,0,0,.35)}
.card h2{font-family:F;margin:0 0 10px;font-size:30px}.row{display:flex;justify-content:space-between;font-size:24px;padding:10px 0;border-bottom:2px dotted #d6c8ab}
.tag{display:inline-block;margin-top:16px;background:#a8361a;color:#fff;border-radius:999px;padding:8px 18px;font-size:22px}
</style></head><body><div class="lines"></div>
<div class="wrap"><div class="brand">${icon.replace('<svg ', '<svg width="64" height="64" ')} Ladlelog</div>
<h1>A food diary that stays on your device.</h1><p>Snap, scan or type. Check every estimate. No account, no subscription.</p></div>
<div class="card"><h2>Lunch <span style="font-family:A;font-size:20px;color:#545d51">kcal, estimated</span></h2><div class="row"><span>Lentil soup</span><span>220–300</span></div><div class="row"><span>Bread roll</span><span>140–190</span></div><div class="row"><span>Apple</span><span>70–100</span></div><span class="tag">Estimates can be wrong</span></div>
</body></html>`);
await page.screenshot({ path: resolve(root, 'public/og/og-1200x630.png') });
await browser.close();
console.log('Images written.');
