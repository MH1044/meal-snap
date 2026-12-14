import { test, expect, openApp, makeJpeg, aiReply } from './fixtures';

const ITEMS = [
  { name: 'Lentil soup', portion: '1 bowl', grams_low: 250, grams_high: 350, kcal_low: 220, kcal_high: 300, protein_g: 14, carbs_g: 35, fat_g: 6, confidence: 'medium', search_term: 'lentil soup' },
  { name: 'Bread roll', portion: '1 roll', grams_low: 55, grams_high: 70, kcal_low: 140, kcal_high: 190, protein_g: 6, carbs_g: 28, fat_g: 2, confidence: 'high', search_term: 'bread roll' },
  { name: 'Butter', portion: '1 pat', grams_low: 8, grams_high: 12, kcal_low: 55, kcal_high: 90, protein_g: 0, carbs_g: 0, fat_g: 8, confidence: 'low', search_term: 'butter' },
];

async function useOpenRouterKey(page: import('@playwright/test').Page) {
  await openApp(page, '#/settings');
  await page.getByLabel(/Your own key: OpenRouter/).check();
  await page.getByLabel('Or paste an OpenRouter key').fill('sk-or-test-key');
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByText('A key is saved in this browser.')).toBeVisible();
}

test('first photo use offers four equal choices and saves the choice', async ({ page }) => {
  await openApp(page, '#/add');
  await expect(page.getByRole('heading', { name: 'How should photos be estimated?' })).toBeVisible();
  for (const t of ['publik: no setup, pay as you go', 'Your own key', 'Local', 'Off']) await expect(page.getByRole('heading', { name: t, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose off' }).click();
  await expect(page.getByText('AI is off, so photos are not estimated.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('AI is off, so photos are not estimated.')).toBeVisible();
  await page.getByRole('button', { name: 'Scan a barcode' }).click();
  await expect(page.getByRole('tab', { name: 'Barcode', selected: true })).toBeVisible();
});

test('photo is downscaled, the notice is shown first, and only confirmed items are saved', async ({ page }) => {
  await useOpenRouterKey(page);
  const sent: { auth?: string; body: { model: string; messages: { content: { type: string; image_url?: { url: string } }[] }[] } }[] = [];
  await page.route('https://openrouter.ai/api/v1/chat/completions', async (r) => {
    sent.push({ auth: r.request().headers()['authorization'], body: r.request().postDataJSON() });
    await r.fulfill({ json: { choices: [{ message: { content: aiReply(ITEMS) } }] } });
  });
  await page.goto('/app/#/add?meal=lunch');
  await page.getByTestId('photo-file').setInputFiles({ name: 'plate.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 2400, 1800) });
  await expect(page.getByTestId('photo-size')).toContainText('768×576 JPEG');

  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  const notice = page.getByRole('dialog', { name: 'Before your first photo is sent' });
  await expect(notice).toContainText('768×576');
  await expect(notice).toContainText('OpenRouter (openrouter.ai)');
  await expect(notice).toContainText('Your diary, notes, saved foods, other photos and settings');
  await notice.getByRole('button', { name: 'Cancel' }).click();
  expect(sent).toHaveLength(0); // cancel sends nothing

  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.auth).toBe('Bearer sk-or-test-key');
  expect(sent[0]!.body.model).toBe('google/gemini-2.5-flash-lite');
  const img = sent[0]!.body.messages[0]!.content.find((c) => c.type === 'image_url')!.image_url!.url;
  expect(img.startsWith('data:image/jpeg;base64,')).toBe(true);

  // "Estimates can be wrong" sits beside every AI result
  await expect(page.locator('.cand--ai')).toHaveCount(3);
  for (const card of await page.locator('.cand--ai').all()) await expect(card).toContainText('Estimates can be wrong.');
  await expect(page.locator('.cand--ai').first()).toContainText('medium confidence');

  // edit one, remove another
  const soup = page.locator('.cand').filter({ hasText: 'Lentil soup' });
  await soup.getByLabel('Name').fill('Red lentil soup');
  await soup.getByLabel('Amount', { exact: true }).fill('150');
  // AI range 220–300 is widened to at least ±20% (208–312); half the amount → 104–156
  await expect(soup.locator('.preview')).toHaveText('100–160 kcal');
  await page.getByRole('button', { name: 'Remove Butter' }).click();
  await expect(page.locator('.cand')).toHaveCount(2);
  await page.getByRole('button', { name: /Save to diary/ }).click();

  const lunch = page.getByRole('region', { name: 'Lunch' });
  await expect(lunch.getByText('Red lentil soup')).toBeVisible();
  await expect(lunch.getByText('Bread roll')).toBeVisible();
  await expect(page.getByText('Butter')).toHaveCount(0);
  await expect(lunch.locator('.thumb')).toHaveCount(2); // photo kept by default

  // second photo: no notice again for the same provider
  await page.goto('/app/#/add?meal=dinner');
  await page.getByTestId('photo-file').setInputFiles({ name: 'plate2.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 800, 600) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
});

test('with photo keeping off, no photo is stored', async ({ page }) => {
  await useOpenRouterKey(page);
  await page.getByLabel(/Keep photos in the diary/).uncheck();
  await page.route('https://openrouter.ai/api/v1/chat/completions', (r) => r.fulfill({ json: { choices: [{ message: { content: aiReply(ITEMS.slice(0, 1)) } }] } }));
  await page.goto('/app/#/add?meal=lunch');
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await page.getByRole('button', { name: /Save to diary/ }).click();
  await expect(page.getByText('Lentil soup')).toBeVisible();
  await expect(page.locator('.thumb')).toHaveCount(0);
  const photos = await page.evaluate(
    () =>
      new Promise<number>((res) => {
        const q = indexedDB.open('ladlelog');
        q.onsuccess = () => {
          const c = q.result.transaction('photos').objectStore('photos').count();
          c.onsuccess = () => res(c.result);
        };
      }),
  );
  expect(photos).toBe(0);
});

test('look up an AI item in Open Food Facts to replace its values', async ({ page }) => {
  await useOpenRouterKey(page);
  await page.route('https://openrouter.ai/api/v1/chat/completions', (r) => r.fulfill({ json: { choices: [{ message: { content: aiReply(ITEMS.slice(1, 2)) } }] } }));
  await page.route('https://search.openfoodfacts.org/search**', (r) => r.fulfill({ json: { hits: [{ code: '9', product_name: 'White roll', brands: ['bakery'], nutriments: { 'energy-kcal_100g': 260 } }] } }));
  await page.goto('/app/#/add');
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await page.getByRole('button', { name: 'Look up in Open Food Facts' }).click();
  await expect(page.getByLabel('Search Open Food Facts')).toHaveValue('bread roll');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: /White roll/ }).click();
  await expect(page.getByLabel('Name')).toHaveValue('White roll (bakery)');
  // keeps the estimated 63 g (midpoint of 55–70) as a guess: 47–79 g × 2.6 → 120–200 kcal
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('63');
  await expect(page.locator('.cand__values .preview')).toHaveText('120–200 kcal');
});

test('AI errors are explained: bad key, no food found, network', async ({ page, guard }) => {
  // The browser itself logs the failed requests this test provokes on purpose.
  guard.allowConsole.push(/status of 401/, /ERR_INTERNET_DISCONNECTED|Failed to load resource: net::/);
  await useOpenRouterKey(page);
  let mode = 'auth';
  await page.route('https://openrouter.ai/api/v1/chat/completions', (r) => {
    if (mode === 'auth') return r.fulfill({ status: 401, json: { error: { message: 'No auth' } } });
    if (mode === 'empty') return r.fulfill({ json: { choices: [{ message: { content: '{"items":[]}' } }] } });
    return r.abort('internetdisconnected');
  });
  await page.goto('/app/#/add');
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await expect(page.getByRole('alert')).toContainText('did not accept the key');
  mode = 'empty';
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await expect(page.getByRole('alert')).toContainText('No food was found');
  mode = 'net';
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not reach OpenRouter');
});

test('publik shows "not available yet" when the site route is not set up', async ({ page }) => {
  await openApp(page, '#/settings');
  await page.getByLabel('publik: no setup, pay as you go').check();
  await expect(page.getByText('publik is not available yet on this site.')).toBeVisible();
  await page.goto('/app/#/add');
  await expect(page.getByRole('note')).toContainText('publik is not available yet on this site.');
});

test('model IDs are editable and used in the request; Forget key removes the key', async ({ page }) => {
  await useOpenRouterKey(page);
  await page.getByLabel('Model ID').fill('qwen/qwen3-vl-30b-a3b-instruct');
  await page.getByRole('button', { name: 'Save model' }).click();
  let model = '';
  await page.route('https://openrouter.ai/api/v1/chat/completions', (r) => {
    model = r.request().postDataJSON().model;
    return r.fulfill({ json: { choices: [{ message: { content: aiReply(ITEMS.slice(0, 1)) } }] } });
  });
  await page.goto('/app/#/add');
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
  expect(model).toBe('qwen/qwen3-vl-30b-a3b-instruct');

  await page.goto('/app/#/settings');
  await page.getByRole('button', { name: 'Forget key' }).click();
  await expect(page.getByLabel('Or paste an OpenRouter key')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('ladlelog.key.openrouter'))).toBeNull();
});

test('OpenRouter Connect uses PKCE and stores the returned key', async ({ page }) => {
  await openApp(page, '#/settings');
  await page.getByLabel(/Your own key: OpenRouter/).check();
  await page.route('https://openrouter.ai/auth**', (r) => r.fulfill({ body: '<p>auth</p>', contentType: 'text/html' }));
  await page.getByRole('button', { name: 'Connect OpenRouter' }).click();
  await page.waitForURL(/openrouter\.ai\/auth/);
  const u = new URL(page.url());
  expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  expect(u.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(u.searchParams.get('callback_url')).toBe('http://127.0.0.1:8787/app/?connect=openrouter');
  let exchange: { code: string; code_verifier: string } | null = null;
  await page.route('https://openrouter.ai/api/v1/auth/keys', (r) => {
    exchange = r.request().postDataJSON();
    return r.fulfill({ json: { key: 'sk-or-v1-connected' } });
  });
  await page.goto('/app/?connect=openrouter&code=abc123');
  await expect(page.getByText('A key is saved in this browser.')).toBeVisible();
  expect(exchange!.code).toBe('abc123');
  expect(exchange!.code_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(await page.evaluate(() => localStorage.getItem('ladlelog.key.openrouter'))).toBe('sk-or-v1-connected');
  expect(page.url()).not.toContain('code=');
});

test('Anthropic and OpenAI keys call their own endpoints with the right headers', async ({ page }) => {
  await openApp(page, '#/settings');
  await page.getByLabel('Your own key: Anthropic').check();
  await page.getByLabel('Anthropic API key').fill('sk-ant-test');
  await page.getByRole('button', { name: 'Save key' }).click();
  let headers: Record<string, string> = {};
  await page.route('https://api.anthropic.com/v1/messages', (r) => {
    headers = r.request().headers();
    return r.fulfill({ json: { content: [{ type: 'text', text: aiReply(ITEMS.slice(0, 1)) }] } });
  });
  await page.goto('/app/#/add');
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await expect(page.getByRole('dialog')).toContainText('Anthropic (api.anthropic.com)');
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
  expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');
  expect(headers['x-api-key']).toBe('sk-ant-test');

  await page.goto('/app/#/settings');
  await page.getByLabel('Your own key: OpenAI').check();
  await page.getByLabel('OpenAI API key').fill('sk-openai-test');
  await page.getByRole('button', { name: 'Save key' }).click();
  let auth = '';
  await page.route('https://api.openai.com/v1/chat/completions', (r) => {
    auth = r.request().headers()['authorization'] ?? '';
    return r.fulfill({ json: { choices: [{ message: { content: aiReply(ITEMS.slice(0, 1)) } }] } });
  });
  await page.goto('/app/#/add');
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
  expect(auth).toBe('Bearer sk-openai-test');
});

test('Ollama settings explain OLLAMA_ORIGINS', async ({ page }) => {
  await openApp(page, '#/settings');
  await page.getByLabel('Local: Ollama (on your computer)').check();
  await expect(page.getByText('OLLAMA_ORIGINS=http://127.0.0.1:8787')).toBeVisible();
  await expect(page.getByLabel('Ollama address')).toHaveValue('http://localhost:11434');
});
