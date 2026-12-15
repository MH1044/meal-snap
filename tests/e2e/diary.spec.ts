import { test, expect, openApp, addManual } from './fixtures';

test('typed-in food appears under its meal with a range and survives reload', async ({ page }) => {
  await addManual(page, { name: 'Cheese sandwich', amount: '1', kcal: '400', meal: 'lunch' });
  const lunch = page.getByRole('region', { name: 'Lunch' });
  await expect(lunch.getByText('Cheese sandwich')).toBeVisible();
  // 400 kcal typed as a guess (±25%) → 300–500 kcal
  await expect(lunch.getByText('300–500 kcal').first()).toBeVisible();
  await expect(page.getByTestId('day-total')).toHaveText('300–500 kcal');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Lunch' }).getByText('Cheese sandwich')).toBeVisible();
});

test('day and meal totals are the sum of item ranges', async ({ page }) => {
  await addManual(page, { name: 'Toast', kcal: '200', meal: 'breakfast' });
  await addManual(page, { name: 'Pasta', kcal: '600', meal: 'dinner' });
  await expect(page.getByRole('region', { name: 'Breakfast' }).getByText('150–250 kcal').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dinner' }).getByText('450–750 kcal').first()).toBeVisible();
  await expect(page.getByTestId('day-total')).toHaveText('600–1,000 kcal');
});

test('edit and delete an entry', async ({ page }) => {
  await addManual(page, { name: 'Banana', amount: '1', kcal: '100', meal: 'snacks' });
  await page.getByRole('button', { name: 'Edit Banana' }).click();
  const dlg = page.getByRole('dialog', { name: 'Edit food' });
  await dlg.getByLabel('Name').fill('Large banana');
  await dlg.getByLabel(/Amount/).fill('2');
  await dlg.getByRole('button', { name: 'Save changes' }).click();
  await expect(dlg).toBeHidden();
  const snacks = page.getByRole('region', { name: 'Snacks' });
  await expect(snacks.getByText('Large banana')).toBeVisible();
  await expect(snacks.getByText('150–250 kcal').first()).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Edit Large banana' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page.getByRole('region', { name: 'Snacks' }).getByText('Nothing logged.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Large banana')).toHaveCount(0);
});

test('date navigation shows entries only on their day', async ({ page }) => {
  await addManual(page, { name: 'Soup today', meal: 'lunch' });
  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Yesterday' })).toBeVisible();
  await expect(page.getByText('Soup today')).toHaveCount(0);
  await page.getByRole('link', { name: 'Add to dinner' }).click();
  await page.getByRole('tab', { name: 'Type it' }).click();
  await page.getByRole('button', { name: 'Start typing a food' }).click();
  await page.getByLabel('Name').fill('Stew yesterday');
  await page.getByRole('button', { name: /Save to diary/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Yesterday' })).toBeVisible();
  await expect(page.getByText('Stew yesterday')).toBeVisible();
  await page.getByRole('button', { name: 'Back to today' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(page.getByText('Soup today')).toBeVisible();
  await expect(page.getByText('Stew yesterday')).toHaveCount(0);
});

test('day notes are saved per date', async ({ page }) => {
  await openApp(page);
  await page.getByLabel('Notes for the day').fill('Felt fine today');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByLabel('Notes for the day')).toHaveValue('Felt fine today');
  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(page.getByLabel('Notes for the day')).toHaveValue('');
});

test('save a food for later and log it again with a different amount', async ({ page }) => {
  await page.goto('/app/#/add?meal=breakfast');
  await page.getByRole('tab', { name: 'Type it' }).click();
  await page.getByRole('button', { name: 'Start typing a food' }).click();
  await page.getByLabel('Name').fill('Granola bowl');
  await page.getByLabel('Energy (kcal)').fill('350');
  await page.getByLabel('Weighed or from the label').check();
  await page.getByLabel('Also keep as a saved food').check();
  await page.getByRole('button', { name: /Save to diary/ }).click();
  // Saving goes back to the diary; leave only once it has.
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(page.getByText('Granola bowl')).toBeVisible();

  await page.goto('/app/#/add?meal=snacks');
  await page.getByRole('tab', { name: 'Saved' }).click();
  await page.getByRole('button', { name: /^Granola bowl/ }).click();
  await page.getByLabel('Amount', { exact: true }).fill('2');
  // 2 × 350 = 700, weighed ±10% → 630–770
  await expect(page.locator('.cand__values .preview')).toHaveText('630–770 kcal');
  await page.getByRole('button', { name: /Save to diary/ }).click();
  await expect(page.getByRole('region', { name: 'Snacks' }).getByText('630–770 kcal').first()).toBeVisible();

  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Saved' }).click();
  await page.getByRole('button', { name: 'Remove saved food Granola bowl' }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('No saved foods yet.', { exact: false })).toBeVisible();
});

test('week view shows a range bar per logged day and no streak language', async ({ page }) => {
  await addManual(page, { name: 'Rice', kcal: '300', meal: 'dinner' });
  await page.getByRole('link', { name: 'Week' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Week' })).toBeVisible();
  const bars = page.locator('.bar');
  await expect(bars).toHaveCount(7);
  await expect(bars.last()).toContainText('230–380 kcal');
  await expect(page.locator('.bar__range')).toHaveCount(1);
  await expect(page.locator('main')).not.toContainText(/streak!|keep it up|goal reached|on track/i);
});
