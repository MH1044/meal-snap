import { test, expect, openApp, makeJpeg } from './fixtures';

/**
 * Live provider checks from a real browser. They run only when test keys are present in the
 * environment, in a project with traces, screenshots and video turned off, and each makes at most
 * one small vision request (well under US$0.01 in total). Keys are injected into the page only.
 */

const OR_KEY = process.env.OPENROUTER_TEST_KEY;
const PUBLIK_KEY = process.env.PUBLIK_TEST_KEY;

test('OpenRouter: a real estimate from the browser', async ({ page, guard }) => {
  test.skip(!OR_KEY, 'OPENROUTER_TEST_KEY not set');
  guard.unexpectedHosts.length = 0;
  await page.unroute(/^https?:\/\//);
  await page.addInitScript((k) => localStorage.setItem('ladlelog.key.openrouter', k), OR_KEY!);
  await openApp(page, '#/settings');
  await page.getByLabel(/Your own key: OpenRouter/).check();
  await page.goto('/app/#/add');
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page, 640, 480) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  // A plain drawn circle may or may not be read as food; either outcome proves the call worked.
  await expect(page.getByRole('heading', { name: 'Check before saving' }).or(page.getByText('No food was found'))).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.error')).toHaveCount(0);
});

test('publik: can the browser call publik directly? (records the answer)', async ({ page }) => {
  test.skip(!PUBLIK_KEY, 'PUBLIK_TEST_KEY not set');
  await page.unroute(/^https?:\/\//);
  await openApp(page);
  const result = await page.evaluate(async (k) => {
    try {
      const r = await fetch('https://publikhq.com/api/v1/models', { headers: { Authorization: `Bearer ${k}` } });
      return { ok: r.ok, status: r.status };
    } catch {
      return { ok: false, status: 0 }; // CORS or network refusal
    }
  }, PUBLIK_KEY!);
  test.info().annotations.push({ type: 'publik-direct-browser', description: result.status === 0 ? 'blocked (CORS)' : `HTTP ${result.status}` });
  expect(typeof result.status).toBe('number');
});
