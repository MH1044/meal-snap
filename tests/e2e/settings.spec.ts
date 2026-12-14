import { readFileSync } from 'node:fs';
import { test, expect, openApp, addManual } from './fixtures';

test('hide numbers mode removes energy and nutrient numbers everywhere', async ({ page }) => {
  await addManual(page, { name: 'Porridge', kcal: '300', meal: 'breakfast' });
  await page.goto('/app/#/settings');
  await page.getByLabel(/Hide numbers/).check();
  await page.goto('/app/#/');
  await expect(page.getByText('Porridge')).toBeVisible();
  await expect(page.getByText('1 food logged')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/kcal|kJ|Protein/);
  await page.goto('/app/#/week');
  await expect(page.locator('.bar').last()).toContainText('1 food');
  await expect(page.locator('main')).not.toContainText(/kcal|kJ/);
  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Type it' }).click();
  await page.getByRole('button', { name: 'Start typing a food' }).click();
  await expect(page.getByLabel('Energy (kcal)')).toHaveCount(0);
  await page.getByLabel('Name').fill('Tea');
  await page.getByRole('button', { name: /Save to diary/ }).click();
  await expect(page.getByText('Tea', { exact: true })).toBeVisible();
});

test('units switch between g/oz and kcal/kJ', async ({ page }) => {
  await addManual(page, { name: 'Rice', amount: '200', unit: 'g', kcal: '260', meal: 'dinner' });
  await page.goto('/app/#/settings');
  await page.getByRole('combobox', { name: /^Energy/ }).selectOption('kJ');
  await page.getByLabel('Portion weights').selectOption('oz');
  await page.goto('/app/#/');
  const dinner = page.getByRole('region', { name: 'Dinner' });
  // 260 kcal ±25% = 195–325 kcal = 816–1360 kJ → 800–1,350 kJ; 150–250 g → 5.5–9 oz
  await expect(dinner.getByText('800–1,350 kJ').first()).toBeVisible();
  await expect(dinner.getByText(/5\.5–9 oz/)).toBeVisible();
});

test('reference values are off by default and neutral when turned on', async ({ page }) => {
  await addManual(page, { name: 'Lunch box', kcal: '600', meal: 'lunch' });
  await expect(page.getByText(/reference intake/)).toHaveCount(0);
  await page.goto('/app/#/settings');
  await expect(page.getByLabel(/Show daily reference values/)).not.toBeChecked();
  await page.getByLabel(/Show daily reference values/).check();
  await expect(page.getByLabel('Energy (kcal)')).toHaveValue('2000');
  await page.goto('/app/#/');
  await expect(page.getByText(/Roughly 23–38% of the reference intake for energy/)).toBeVisible();
  await expect(page.getByText(/not a target/)).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/remaining|left today|over your|under your|goal/i);
});

test('export CSV and JSON, delete everything, then import the JSON back', async ({ page }) => {
  await addManual(page, { name: 'Omelette, two eggs', kcal: '250', meal: 'breakfast' });
  await page.getByLabel('Notes for the day').fill('Slept well');
  await page.waitForTimeout(700);
  await page.goto('/app/#/settings');

  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(csvDl.suggestedFilename()).toMatch(/^ladlelog-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = readFileSync(await csvDl.path(), 'utf8');
  expect(csv).toContain('date,meal,food,amount,unit');
  expect(csv).toContain('"Omelette, two eggs"');
  expect(csv).toContain('187.5,312.5');
  expect(csv).toContain('Slept well');

  const [jsonDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export JSON' }).click()]);
  const jsonPath = await jsonDl.path();
  const data = JSON.parse(readFileSync(jsonPath, 'utf8'));
  expect(data.format).toBe('ladlelog-export');
  expect(data.entries).toHaveLength(1);

  await page.evaluate(() => localStorage.setItem('ladlelog.key.openai', 'sk-should-go'));
  await page.getByRole('button', { name: 'Delete all my data' }).click();
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(page.getByText('All your Ladlelog data on this device has been deleted.')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ladlelog.')))).toEqual([]);
  await page.goto('/app/#/');
  await expect(page.getByText('Omelette, two eggs')).toHaveCount(0);

  await page.goto('/app/#/settings');
  await page.getByTestId('import-file').setInputFiles(jsonPath);
  await expect(page.getByText(/Imported 1 entries, 1 notes and 0 saved foods/)).toBeVisible();
  await page.goto('/app/#/');
  await expect(page.getByText('Omelette, two eggs')).toBeVisible();
  await expect(page.getByLabel('Notes for the day')).toHaveValue('Slept well');
});

test('importing a file that is not an export shows an error', async ({ page }) => {
  await openApp(page, '#/settings');
  await page.getByTestId('import-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByRole('alert')).toContainText('not a Ladlelog export');
});

test('Beat support link appears on About and Settings', async ({ page }) => {
  for (const hash of ['#/about', '#/settings']) {
    await openApp(page, hash);
    const beat = page.getByTestId('beat-support');
    await expect(beat).toContainText('0808 801 0677');
    await expect(beat.getByRole('link', { name: 'beateatingdisorders.org.uk' })).toHaveAttribute('href', 'https://www.beateatingdisorders.org.uk/get-information-and-support/get-help-for-myself/');
  }
});

test('dialogs trap focus, close on Escape and return focus', async ({ page }) => {
  await addManual(page, { name: 'Yoghurt', meal: 'snacks' });
  const opener = page.getByRole('button', { name: 'Edit Yoghurt' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('dialog', { name: 'Edit food' });
  await expect(dlg).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(opener).toBeFocused();
});

test('tabs in Add food work with arrow keys', async ({ page }) => {
  await openApp(page, '#/add');
  await page.getByRole('tab', { name: 'Photo' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Barcode' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Barcode' })).toHaveAttribute('aria-selected', 'true');
});

test('a day note typed just before a reload is kept', async ({ page }) => {
  await openApp(page);
  await page.getByLabel('Notes for the day').fill('Quick note');
  await page.reload();
  await expect(page.getByLabel('Notes for the day')).toHaveValue('Quick note');
  await page.reload();
  await expect(page.getByLabel('Notes for the day')).toHaveValue('Quick note');
});

test('the reason Save is disabled is shown next to the button', async ({ page }) => {
  await page.goto('/app/#/add');
  await page.getByRole('tab', { name: 'Type it' }).click();
  await page.getByRole('button', { name: 'Start typing a food' }).click();
  await expect(page.getByLabel('Name')).toBeFocused();
  await page.getByLabel('Name').fill('X');
  await page.getByLabel('Energy (kcal)').fill('-200');
  await expect(page.getByRole('button', { name: /Save to diary/ })).toBeDisabled();
  await expect(page.locator('.actions--sticky .actions__problem')).toBeInViewport();
});
