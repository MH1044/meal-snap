import { test, expect } from './fixtures';

const PAGES = ['/', '/app/', '/alternatives/cal-ai/', '/alternatives/myfitnesspal/', '/privacy/', '/support/', '/terms/'];

test('every page has a unique title and description, canonical, Open Graph and Twitter cards', async ({ page, request }) => {
  const titles = new Set<string>();
  const descs = new Set<string>();
  for (const p of PAGES) {
    await page.goto(p);
    const title = await page.title();
    const desc = await page.locator('meta[name="description"]').getAttribute('content');
    expect(title.length, p).toBeGreaterThan(10);
    expect(desc!.length, p).toBeGreaterThan(50);
    titles.add(title);
    descs.add(desc!);
    expect(await page.locator('link[rel="canonical"]').getAttribute('href'), p).toMatch(new RegExp(`${p.replace(/\//g, '\\/')}$`));
    for (const prop of ['og:title', 'og:description', 'og:url', 'og:image']) await expect(page.locator(`meta[property="${prop}"]`), `${p} ${prop}`).toHaveCount(1);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
  }
  expect(titles.size).toBe(PAGES.length);
  expect(descs.size).toBe(PAGES.length);
  const og = await request.get('/og/og-1200x630.png');
  expect(og.status()).toBe(200);
  expect(og.headers()['content-type']).toContain('image/png');
});

test('home page has SoftwareApplication JSON-LD priced at 0 GBP', async ({ page }) => {
  await page.goto('/');
  const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(ld['@type']).toBe('SoftwareApplication');
  expect(ld.offers).toMatchObject({ price: '0', priceCurrency: 'GBP' });
});

test('sitemap and robots are served', async ({ request }) => {
  const sm = await (await request.get('/sitemap.xml')).text();
  for (const p of PAGES) expect(sm).toContain(`${p}</loc>`);
  expect(sm).not.toContain('404');
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Sitemap: ');
});

test('landing page is readable without JavaScript and ships under 100 KB of JS', async ({ browser, page }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const p = await ctx.newPage();
  await p.goto('/');
  await expect(p.getByRole('heading', { level: 1 })).toHaveText('A food diary that stays on your device.');
  await expect(p.getByRole('heading', { name: 'The privacy promise' })).toBeVisible();
  await expect(p.getByText('Is this a diet or weight-loss app?')).toBeVisible();
  await ctx.close();

  let js = 0;
  page.on('response', async (r) => {
    if (r.request().resourceType() === 'script') js += (await r.body()).length;
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  expect(js).toBeLessThan(100 * 1024);
});

test('security headers are sent', async ({ request }) => {
  const r = await request.get('/app/');
  const h = r.headers();
  expect(h['content-security-policy']).toContain("default-src 'self'");
  expect(h['content-security-policy']).toContain('connect-src');
  expect(h['referrer-policy']).toBe('no-referrer');
  expect(h['permissions-policy']).toContain('camera=(self)');
  expect(h['x-content-type-options']).toBe('nosniff');
});

test('site wording avoids forbidden claims', async ({ page }) => {
  const forbidden = /\b(accurate to|guarantee(d)?|clinically|proven to|lose weight fast|burn fat|weight[- ]loss results|reach your goal|daily streak|calorie deficit|insulin dose|diabetes management|for kids|for teens)\b/i;
  for (const p of [...PAGES, '/app/#/about', '/app/#/settings']) {
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    const text = await page.locator('body').innerText();
    expect(text, p).not.toMatch(forbidden);
  }
  await page.goto('/terms/');
  await expect(page.getByText('Ladlelog is for adults aged 18 and over.')).toBeVisible();
});

test('comparison pages are dated, cite sources and use no images', async ({ page }) => {
  for (const p of ['/alternatives/cal-ai/', '/alternatives/myfitnesspal/']) {
    await page.goto(p);
    await expect(page.getByText(/Last checked: \d+ \w+ \d{4}/)).toBeVisible();
    await expect(page.locator('table')).toHaveCount(1);
    expect(await page.locator('#sources + ol li a').count()).toBeGreaterThanOrEqual(2);
    await expect(page.locator('main img')).toHaveCount(0);
  }
});
