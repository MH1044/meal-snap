import { test, expect, openApp, makeJpeg, aiReply } from './fixtures';
import { seedDiary, todayIso } from './seed';

// Captures the landing-page screenshots from the real app. Run: SCREENSHOTS=1 npx playwright test screenshots --project=desktop
test.skip(!process.env.SCREENSHOTS, 'only when refreshing marketing screenshots');

const OUT = 'public/screenshots';

async function prepare(page: import('@playwright/test').Page) {
  await openApp(page);
  await seedDiary(page, todayIso());
  await page.reload();
  await expect(page.getByText('Lentil soup')).toBeVisible();
}

test('today on a phone', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await ctx.newPage();
  await prepare(page);
  await page.screenshot({ path: `${OUT}/today-mobile.png` });
  await ctx.close();
});

test('week, settings and review on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await prepare(page);
  await page.goto('/app/#/week');
  await expect(page.locator('.bar').first()).toBeVisible();
  await page.screenshot({ path: `${OUT}/week-desktop.png` });

  await page.goto('/app/#/settings');
  await expect(page.getByRole('heading', { name: 'Display' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/settings-desktop.png` });

  await page.route('https://openrouter.ai/api/v1/chat/completions', (r) =>
    r.fulfill({
      json: {
        choices: [
          {
            message: {
              content: aiReply([
                { name: 'Lentil soup', portion: '1 bowl', grams_low: 250, grams_high: 350, kcal_low: 220, kcal_high: 300, protein_g: 14, carbs_g: 35, fat_g: 6, confidence: 'medium', search_term: 'lentil soup' },
                { name: 'Bread roll', portion: '1 roll', grams_low: 55, grams_high: 70, kcal_low: 140, kcal_high: 190, protein_g: 6, carbs_g: 28, fat_g: 2, confidence: 'high', search_term: 'bread roll' },
              ]),
            },
          },
        ],
      },
    }),
  );
  await page.evaluate(() => localStorage.setItem('ladlelog.key.openrouter', 'sk-or-demo'));
  await page.goto('/app/#/settings');
  await page.getByLabel(/Your own key: OpenRouter/).check();
  await page.goto('/app/#/add?meal=lunch');
  await page.getByTestId('photo-file').setInputFiles({ name: 'lunch.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/review-desktop.png` });
});
