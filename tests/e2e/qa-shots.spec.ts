import { test, expect, openApp } from './fixtures';
import { seedDiary, todayIso } from './seed';

// Saves a screenshot of every main screen at desktop and mobile sizes into qa/ for review.
test('capture QA screenshots of every main screen', async ({ page }, info) => {
  const shot = (name: string) => page.screenshot({ path: `qa/${info.project.name}-${name}.png`, fullPage: true });
  await page.goto('/');
  await shot('landing');
  for (const [p, n] of [['/privacy/', 'privacy'], ['/support/', 'support'], ['/terms/', 'terms'], ['/alternatives/cal-ai/', 'alt-cal-ai'], ['/alternatives/myfitnesspal/', 'alt-mfp']] as const) {
    await page.goto(p);
    await shot(n);
  }
  await openApp(page);
  await seedDiary(page, todayIso());
  await page.reload();
  await expect(page.getByText('Lentil soup')).toBeVisible();
  await shot('app-today');
  for (const [h, n] of [['#/week', 'app-week'], ['#/settings', 'app-settings'], ['#/about', 'app-about'], ['#/add', 'app-add']] as const) {
    await page.goto(`/app/${h}`);
    await expect(page.locator('main h1')).toBeVisible();
    await shot(n);
  }
});
