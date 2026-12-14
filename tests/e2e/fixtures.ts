import { test as base, expect, type Page } from '@playwright/test';

/** Hosts the app may contact during tests (all mocked unless a live test says otherwise). */
export const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', 'world.openfoodfacts.org', 'search.openfoodfacts.org', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', 'publikhq.com']);

interface Fixtures {
  guard: { consoleErrors: string[]; unexpectedHosts: string[]; allowConsole: RegExp[] };
}

/**
 * Every test fails on console errors, uncaught exceptions or requests to unexpected hosts.
 * Third-party requests are aborted unless a test routes them to a mock.
 */
export const test = base.extend<Fixtures>({
  guard: [
    async ({ page }, use) => {
      const g = { consoleErrors: [] as string[], unexpectedHosts: [] as string[], allowConsole: [] as RegExp[] };
      page.on('console', (m) => {
        if (m.type() === 'error') g.consoleErrors.push(m.text());
      });
      page.on('pageerror', (e) => g.consoleErrors.push(`pageerror: ${e.message}`));
      await page.route(/^https?:\/\//, async (route) => {
        const host = new URL(route.request().url()).hostname;
        if (host === '127.0.0.1' || host === 'localhost') return route.fallback();
        if (!ALLOWED_HOSTS.has(host)) g.unexpectedHosts.push(host);
        return route.abort('blockedbyclient');
      });
      await use(g);
      const errors = g.consoleErrors.filter((e) => !g.allowConsole.some((r) => r.test(e)));
      expect(errors, 'console errors').toEqual([]);
      expect(g.unexpectedHosts, 'unexpected hosts').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function openApp(page: Page, hash = '') {
  await page.goto(`/app/${hash}`);
  await expect(page.locator('main h1').first()).toBeVisible();
}

/** Adds a typed-in food through the real UI. */
export async function addManual(page: Page, opts: { name: string; amount?: string; unit?: string; kcal?: string; meal?: string; save?: boolean }) {
  await page.goto(`/app/#/add${opts.meal ? `?meal=${opts.meal}` : ''}`);
  await page.getByRole('tab', { name: 'Type it' }).click();
  await page.getByRole('button', { name: 'Start typing a food' }).click();
  await page.getByLabel('Name').fill(opts.name);
  if (opts.amount) await page.getByLabel('Amount', { exact: true }).fill(opts.amount);
  if (opts.unit) await page.getByLabel('Unit').selectOption(opts.unit);
  if (opts.kcal) await page.getByLabel('Energy (kcal)').fill(opts.kcal);
  if (opts.save !== false) {
    await page.getByRole('button', { name: /Save to diary/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Today|day/i })).toBeVisible();
  }
}

export const aiReply = (items: unknown[]) => JSON.stringify({ items });

/** A real JPEG produced by the browser's canvas, larger than the 768 px limit. */
export async function makeJpeg(page: Page, width = 2000, height = 1500): Promise<Buffer> {
  const b64 = await page.evaluate(
    async ([w, h]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const x = c.getContext('2d')!;
      x.fillStyle = '#e9d3a8';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#b5532a';
      x.beginPath();
      x.arc(w / 2, h / 2, Math.min(w, h) / 3, 0, Math.PI * 2);
      x.fill();
      const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (const b of buf) s += String.fromCharCode(b);
      return btoa(s);
    },
    [width, height] as const,
  );
  return Buffer.from(b64, 'base64');
}

/** EAN-13 barcode as an SVG string (for scanning tests). */
export function ean13Svg(code: string): string {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
  const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
  const P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const d = code.split('').map(Number);
  const parity = P[d[0]!]!;
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (parity[i - 1] === 'L' ? L : G)[d[i]!];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[d[i]!];
  bits += '101';
  const m = 4;
  const quiet = 12 * m;
  const rects = bits
    .split('')
    .map((b, i) => (b === '1' ? `<rect x="${quiet + i * m}" y="20" width="${m}" height="200"/>` : ''))
    .join('');
  const w = bits.length * m + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="240" viewBox="0 0 ${w} 240"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}

export async function svgToPng(page: Page, svg: string): Promise<Buffer> {
  const p = await page.context().newPage();
  await p.setContent(`<html><body style="margin:0;background:#fff">${svg}</body></html>`);
  const buf = await p.locator('svg').screenshot();
  await p.close();
  return buf;
}
