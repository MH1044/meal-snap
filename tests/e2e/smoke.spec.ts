import { test, expect, openApp } from './fixtures';

test('landing page and app shell load without errors', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('A food diary that stays on your device.');
  await page.getByRole('link', { name: 'Open the app' }).first().click();
  await expect(page).toHaveURL(/\/app\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'App' });
  for (const n of ['Today', 'Add', 'Week', 'Settings']) await expect(nav.getByRole('link', { name: n })).toBeVisible();
});

test('unknown pages return the 404 page', async ({ page, guard }) => {
  guard.allowConsole.push(/status of 404/); // the document itself is the expected 404
  const res = await page.goto('/no-such-page/');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
});

test('the app has no horizontal scroll', async ({ page }) => {
  await openApp(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
