// Opens the Windows development build against a stand-in publik on this computer and walks through
// the sign-in, a photo estimate, a restart and signing out. Nothing leaves the computer.
//   npm run build:app
//   PUBLIK_APP_TOKEN=pat_test cargo build --manifest-path src-tauri/Cargo.toml
//   node scripts/try-app.mjs [folder for screenshots]
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const shots = process.argv[2];
const data = mkdtempSync(join(tmpdir(), 'ladlelog-app-'));
const DEBUG_PORT = 9347;
const seen = [];
let claimed = false;

const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const wallet = { claim_state: claimed ? 'claimed' : 'anonymous', embed_url: `${origin}/embed/claim/test`, remaining_percent: claimed ? 82.5 : null };
    const send = (status, v) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    seen.push({ path: req.url, auth: req.headers.authorization, body });
    if (req.url === '/api/v1/installs') return send(201, { key: 'pk_live_test', ...wallet });
    if (req.url === '/api/v1/wallet') return send(200, wallet);
    if (req.url === '/api/v1/chat/completions') {
      const items = [{ name: 'Baked beans', portion: 'half a tin', grams: { low: 180, high: 220 }, kcal: { low: 150, high: 190 }, confidence: 'medium' }];
      return send(200, { choices: [{ message: { content: JSON.stringify({ items }) } }] });
    }
    if (req.url.startsWith('/embed/')) {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<h1>Stand-in publik</h1><button onclick="fetch(\'/claim\',{method:\'POST\'}).then(()=>history.pushState(null,\'\',\'/embed/done\'))">Finish</button>');
    }
    if (req.url === '/claim') claimed = true;
    return send(200, {});
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

async function open() {
  const app = spawn('src-tauri/target/debug/ladlelog.exe', {
    stdio: 'inherit',
    env: {
      ...process.env,
      LADLELOG_TEST_DATA: data,
      LADLELOG_TEST_PUBLIK: `http://127.0.0.1:${server.address().port}`,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${DEBUG_PORT}`,
    },
  });
  let browser;
  for (let i = 0; !browser; i++) {
    await new Promise((r) => setTimeout(r, 500));
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`).catch((e) => {
      if (i > 40) throw e;
    });
  }
  return { app, browser, close: async () => (await browser.close(), app.kill(), new Promise((r) => setTimeout(r, 1500))) };
}
const page = async (browser, match) => {
  for (let i = 0; i < 40; i++) {
    const p = browser.contexts().flatMap((c) => c.pages()).find((x) => match(x.url()));
    if (p) return p;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('the window did not open');
};
const diary = (b) => page(b, (u) => u.includes('tauri.localhost'));
const shot = async (p, name) => shots && (await p.screenshot({ path: join(shots, `${name}.png`) }));
const step = (s) => console.log(`ok  ${s}`);

let run = await open();
try {
  let p = await diary(run.browser);
  const signIn = p.getByRole('button', { name: 'Sign in with publik' });
  await signIn.waitFor();
  await shot(p, '1-sign-in');
  step('the app opens on Sign in with publik');

  await signIn.click();
  const publik = await page(run.browser, (u) => u.includes('/embed/claim/'));
  await publik.getByRole('heading', { name: 'Stand-in publik' }).waitFor();
  const reach = await publik.evaluate(() => window.__TAURI_INTERNALS__?.invoke('publik_status').then(() => 'allowed', () => 'refused') ?? 'refused');
  assert.equal(reach, 'refused');
  step('publik’s page opens in the app and cannot call the app’s commands');

  await publik.getByRole('button', { name: 'Finish' }).click();
  await p.getByRole('heading', { level: 1, name: 'Today' }).waitFor();
  await shot(p, '2-diary');
  step('finishing the sign-in closes publik’s page and opens the diary');

  await p.getByRole('link', { name: 'Add', exact: true }).click();
  const photo = await p.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
    c.getContext('2d').fillRect(100, 100, 400, 300);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  await p.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo) });
  await p.getByRole('button', { name: 'Estimate this photo' }).click();
  await p.getByRole('button', { name: 'Send this photo' }).click();
  await p.getByRole('heading', { name: 'Check before saving' }).waitFor();
  await shot(p, '3-estimate');
  await p.getByRole('button', { name: /Save to diary/ }).click();
  await p.getByText('Baked beans').waitFor();
  step('a photo is estimated through publik and saved');

  const chat = seen.filter((s) => s.path.endsWith('/chat/completions'));
  assert.equal(chat.length, 1);
  assert.equal(chat[0].auth, 'Bearer pk_live_test');
  assert.equal(await p.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('pk_')), false);
  const counted = seen.filter((s) => s.path.endsWith('/telemetry')).map((s) => JSON.parse(s.body).event);
  assert.deepEqual(counted, process.env.DO_NOT_TRACK ? [] : ['app_opened']);
  step('the key stays out of the page, and one opening is counted');

  await run.close();
  run = await open();
  p = await diary(run.browser);
  await p.getByText('Baked beans').waitFor();
  step('after a restart the diary opens signed in, with the food still there');

  await p.getByRole('link', { name: 'Settings' }).click();
  await p.getByText('82% of your plan left.').waitFor();
  await p.evaluate(() => scrollTo(0, 700));
  await shot(p, '4-settings');
  claimed = false;
  await p.getByRole('button', { name: 'Sign out' }).click();
  await p.getByRole('button', { name: 'Sign in with publik' }).waitFor();
  step('signing out goes back to Sign in with publik');
} finally {
  await run.close();
  server.close();
}
