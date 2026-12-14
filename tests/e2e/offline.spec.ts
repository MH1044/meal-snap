import { test, expect, openApp, addManual } from './fixtures';

test('after the first visit the app reloads offline and typed-in logging still works', async ({ page, context, guard }) => {
  // Offline reloads make the browser log failed network requests; that is the point of the test.
  guard.allowConsole.push(/ERR_INTERNET_DISCONNECTED|Failed to load resource/);
  await openApp(page);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    return reg.active?.state;
  });
  await addManual(page, { name: 'Online soup', meal: 'lunch' });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(page.getByText('Online soup')).toBeVisible();

  await addManual(page, { name: 'Offline sandwich', kcal: '350', meal: 'dinner' });
  await expect(page.getByRole('region', { name: 'Dinner' }).getByText('Offline sandwich')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Offline sandwich')).toBeVisible();

  // Other pages were precached too.
  await page.goto('/privacy/');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();

  // Search explains it needs a connection instead of failing silently.
  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Search' }).click();
  await page.getByLabel('Food or product name').fill('apple');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Could not reach Open Food Facts');
  await context.setOffline(false);
});

test('manifest is valid with standard and maskable icons', async ({ page, request }) => {
  await page.goto('/app/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const m = await (await request.get(href!)).json();
  expect(m.start_url).toBe('/app/');
  expect(m.display).toBe('standalone');
  const sizes = m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`);
  expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
  for (const i of m.icons) expect((await request.get(i.src)).status()).toBe(200);
});
