import { test, expect, ean13Svg, svgToPng } from './fixtures';

const MARS = {
  code: '5000159407236',
  product: { code: '5000159407236', product_name: 'Mars bar', brands: 'Mars', serving_quantity: 51, serving_size: '1 bar (51 g)', nutriments: { 'energy-kcal_100g': 449, proteins_100g: 4.2, carbohydrates_100g: 70, fat_100g: 17 } },
  status: 1,
};

test('look up a typed barcode in Open Food Facts and log one serving', async ({ page }) => {
  let ua = '';
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', (r) => {
    ua = r.request().headers()['x-user-agent'] ?? '';
    return r.fulfill({ json: MARS, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('/app/#/add?meal=snacks');
  await page.getByRole('tab', { name: 'Barcode' }).click();
  await page.getByLabel('Or type the barcode number').fill('5000159407237');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('alert')).toContainText('does not look like a valid barcode');
  await page.getByLabel('Or type the barcode number').fill('5000 1594 07236');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
  expect(ua).toMatch(/^Ladlelog\//);
  await expect(page.getByLabel('Name')).toHaveValue('Mars bar (Mars)');
  await expect(page.getByLabel('Unit')).toHaveValue('serving');
  // 51 g × 449/100 = 229 kcal, label serving ±10% → 210–250
  await expect(page.locator('.cand__values .preview')).toHaveText('210–250 kcal');
  await expect(page.getByRole('link', { name: 'this Open Food Facts product page' })).toHaveAttribute('href', 'https://world.openfoodfacts.org/product/5000159407236');
  await page.getByRole('button', { name: /Save to diary/ }).click();
  await expect(page.getByRole('region', { name: 'Snacks' }).getByText('Mars bar (Mars)')).toBeVisible();
});

test('unknown barcode offers typing the food in', async ({ page }) => {
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', (r) => r.fulfill({ json: { code: '96385074', status: 0, status_verbose: 'product not found' } }));
  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Barcode' }).click();
  await page.getByLabel('Or type the barcode number').fill('96385074');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByRole('alert')).toContainText('not in Open Food Facts yet');
  await page.getByRole('button', { name: 'Type the food in' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
});

test('scan a barcode from a photo with the self-hosted decoder', async ({ page }) => {
  await page.route('https://world.openfoodfacts.org/api/v2/product/**', (r) => r.fulfill({ json: MARS }));
  const wasm: string[] = [];
  page.on('request', (r) => r.url().endsWith('.wasm') && wasm.push(r.url()));
  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Barcode' }).click();
  const png = await svgToPng(page, ean13Svg('5000159407236'));
  await page.getByTestId('barcode-file').setInputFiles({ name: 'barcode.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel('Name')).toHaveValue('Mars bar (Mars)');
  // Either the browser's own detector was used, or the WASM came from this origin.
  for (const u of wasm) expect(new URL(u).host).toBe('127.0.0.1:8787');
});

test('camera scanning can be opened and stopped, and a refusal is explained', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Barcode' }).click();
  // No camera permission granted → friendly message, no crash.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) }, configurable: true });
  });
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByRole('alert')).toContainText('Camera permission was refused');
  await context.grantPermissions(['camera']);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          const c = document.createElement('canvas');
          c.width = 320;
          c.height = 240;
          c.getContext('2d')!.fillRect(0, 0, 320, 240);
          return c.captureStream(5);
        },
      },
      configurable: true,
    });
  });
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByLabel('Camera preview for barcode scanning')).toBeVisible();
  await page.getByRole('button', { name: 'Stop camera' }).click();
  await expect(page.getByLabel('Camera preview for barcode scanning')).toHaveCount(0);
});

test('search Open Food Facts on submit, pick a result and see attribution', async ({ page }) => {
  let calls = 0;
  await page.route('https://search.openfoodfacts.org/search**', (r) => {
    calls++;
    return r.fulfill({
      json: { hits: [{ code: '1', product_name: 'Baked beans', brands: ['heinz'], serving_quantity: 207, nutriments: { 'energy-kcal_100g': 78, proteins_100g: 4.7 } }, { code: '2', product_name: 'Baked beans reduced sugar', brands: ['xx:own-brand'], nutriments: { 'energy-kj_100g': 280 } }] },
    });
  });
  await page.goto('/app/#/add?meal=lunch');
  await page.getByRole('tab', { name: 'Search' }).click();
  await page.getByLabel('Food or product name').fill('baked beans');
  expect(calls).toBe(0); // never search-as-you-type
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('button', { name: /Baked beans heinz/ })).toBeVisible();
  await expect(page.getByText('78 kcal per 100 g')).toBeVisible();
  await expect(page.getByText('67 kcal per 100 g')).toBeVisible(); // converted from kJ
  await expect(page.getByRole('link', { name: 'Open Food Facts' }).first()).toBeVisible();
  await page.getByRole('button', { name: /Baked beans heinz/ }).click();
  await page.getByLabel('Unit').selectOption('g');
  await page.getByLabel('Amount', { exact: true }).fill('200');
  await page.getByLabel('A guess').check();
  // 200 g guess ±25% → 150–250 g × 0.78 = 117–195 → 120–200 kcal (rounded to 10)
  await expect(page.locator('.cand__values .preview')).toHaveText('120–200 kcal');
  await page.getByRole('button', { name: /Save to diary/ }).click();
  await expect(page.getByRole('region', { name: 'Lunch' }).getByText('Baked beans (heinz)')).toBeVisible();
  // Repeat search is served from the local cache.
  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Search' }).click();
  await page.getByLabel('Food or product name').fill('Baked Beans');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('button', { name: /Baked beans heinz/ })).toBeVisible();
  expect(calls).toBe(1);
});
