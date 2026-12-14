import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, openApp, makeJpeg, aiReply } from './fixtures';
import { seedDiary, todayIso } from './seed';

async function noSeriousViolations(page: Page, label: string) {
  const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${label}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test('site pages', async ({ page, guard }) => {
      guard.allowConsole.push(/status of 404/);
      for (const p of ['/', '/alternatives/cal-ai/', '/alternatives/myfitnesspal/', '/privacy/', '/support/', '/terms/', '/nope/']) {
        await page.goto(p);
        await noSeriousViolations(page, p);
      }
    });

    test('app screens', async ({ page }) => {
      await openApp(page);
      await seedDiary(page, todayIso());
      await page.reload();
      await expect(page.getByText('Lentil soup')).toBeVisible();
      await noSeriousViolations(page, 'today');
      await page.getByRole('button', { name: 'Edit Lentil soup' }).click();
      await noSeriousViolations(page, 'edit dialog');
      await page.keyboard.press('Escape');
      for (const hash of ['#/week', '#/settings', '#/about']) {
        await page.goto(`/app/${hash}`);
        await expect(page.locator('main h1')).toBeVisible();
        await noSeriousViolations(page, hash);
      }
      await page.goto('/app/#/add');
      await noSeriousViolations(page, 'provider picker');
      for (const t of ['Barcode', 'Search', 'Saved', 'Type it']) {
        await page.getByRole('tab', { name: t }).click();
        await noSeriousViolations(page, `tab ${t}`);
      }
    });

    test('photo review', async ({ page }) => {
      await openApp(page);
      await page.evaluate(() => localStorage.setItem('ladlelog.key.openrouter', 'sk-or-x'));
      await page.goto('/app/#/settings');
      await page.getByLabel(/Your own key: OpenRouter/).check();
      await page.route('https://openrouter.ai/api/v1/chat/completions', (r) =>
        r.fulfill({ json: { choices: [{ message: { content: aiReply([{ name: 'Soup', grams_low: 200, grams_high: 300, kcal_low: 150, kcal_high: 250, confidence: 'low' }]) } }] } }),
      );
      await page.goto('/app/#/add');
      await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
      await noSeriousViolations(page, 'photo ready');
      await page.getByRole('button', { name: 'Estimate this photo' }).click();
      await noSeriousViolations(page, 'notice dialog');
      await page.getByRole('button', { name: 'Send this photo' }).click();
      await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
      await page.getByRole('button', { name: 'Look up in Open Food Facts' }).click();
      await noSeriousViolations(page, 'review');
    });
  });
}
