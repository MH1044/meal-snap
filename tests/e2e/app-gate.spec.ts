import type { Page } from '@playwright/test';
import { test, expect, aiReply } from './fixtures';

/** The downloaded app's pages, with the app shell's commands played by the test. */
type Reply = Record<string, unknown> | string;
interface Shell {
  status: Reply[];
  chat?: { status: number; body: string };
  signInFails?: string;
}

async function shell(page: Page, s: Shell) {
  await page.addInitScript((given) => {
    const calls: { cmd: string; args: Record<string, unknown> }[] = [];
    const callbacks = new Map<number, (e: unknown) => void>();
    let next = 1;
    let closed = 0;
    const statuses = [...given.status];
    const w = window as unknown as Record<string, unknown>;
    w.calls = calls;
    w.closePublik = () => callbacks.get(closed)?.({ event: 'publik-closed', id: 1, payload: null });
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    w.__TAURI_INTERNALS__ = {
      transformCallback: (f: (e: unknown) => void) => {
        callbacks.set(next, f);
        return next++;
      },
      invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
        calls.push({ cmd, args });
        if (cmd === 'plugin:event|listen') {
          closed = args.handler as number;
          return 1;
        }
        if (cmd === 'publik_status') {
          const r = statuses.length > 1 ? statuses.shift() : statuses[0];
          if (typeof r === 'string') throw r;
          return r;
        }
        if (cmd === 'publik_sign_in' && given.signInFails) throw given.signInFails;
        if (cmd === 'publik_chat') return given.chat;
        if (cmd === 'save_export') return true;
        return null;
      },
    };
  }, s);
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: { cmd: string; args: Record<string, unknown> }[] }).calls.filter((c) => !c.cmd.startsWith('plugin:')));
const signedIn = { state: 'claimed', message: null, offline: false, planLeft: 82, prepaidLeft: null, countUse: true };
const signIn = { state: 'sign_in', message: null, offline: false, countUse: true };

test('the first screen is Sign in with publik, and the diary opens after it', async ({ page }) => {
  await shell(page, { status: [signIn, signIn, signedIn] });
  await page.goto('/app/index.html');
  await expect(page.getByRole('heading', { name: 'Sign in with publik' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'App' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Sign in with publik' }).click();
  await expect(page.getByText('Finish signing in on publik’s page.')).toBeVisible();

  // Closing publik's page without signing in comes back to the same screen.
  await page.evaluate(() => (window as unknown as { closePublik(): void }).closePublik());
  await expect(page.getByRole('button', { name: 'Sign in with publik' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign in with publik' }).click();
  await page.evaluate(() => (window as unknown as { closePublik(): void }).closePublik());
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  expect((await calls(page)).filter((c) => c.cmd === 'publik_count')).toEqual([{ cmd: 'publik_count', args: { first: true } }]);
});

test('without a connection the sign-in screen says so and offers Retry', async ({ page }) => {
  await shell(page, { status: [{ state: 'unreachable', message: 'publik is not reachable. Check your connection.' }, signedIn] });
  await page.goto('/app/index.html');
  await expect(page.getByRole('alert')).toHaveText('publik is not reachable. Check your connection.');
  await expect(page.getByRole('button', { name: 'Sign in with publik' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

test('a sign-in page that cannot open is explained', async ({ page }) => {
  await shell(page, { status: [signIn], signInFails: 'Ladlelog could not open publik’s page. Try again.' });
  await page.goto('/app/index.html');
  await page.getByRole('button', { name: 'Sign in with publik' }).click();
  await expect(page.getByRole('alert')).toHaveText('Ladlelog could not open publik’s page. Try again.');
  await expect(page.getByRole('button', { name: 'Sign in with publik' })).toBeVisible();
});

async function choosePhoto(page: Page) {
  await page.goto('/app/index.html#/add');
  const photo = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    c.getContext('2d')!.fillRect(80, 80, 300, 300);
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/jpeg'));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  await page.getByTestId('photo-file').setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo) });
  await page.getByRole('button', { name: 'Estimate this photo' }).click();
  await page.getByRole('button', { name: 'Send this photo' }).click();
}

test('a photo is estimated through publik with no set-up and no money shown', async ({ page }) => {
  const reply = aiReply([{ name: 'Rice', portion: '1 cup', grams: { low: 150, high: 200 }, kcal: { low: 190, high: 260 }, confidence: 'medium' }]);
  await shell(page, { status: [signedIn], chat: { status: 200, body: JSON.stringify({ choices: [{ message: { content: reply } }] }) } });
  await choosePhoto(page);
  await expect(page.getByRole('heading', { name: 'Check before saving' })).toBeVisible();
  const chat = (await calls(page)).filter((c) => c.cmd === 'publik_chat');
  expect(chat).toHaveLength(1);
  const body = JSON.parse(chat[0]!.args.body as string);
  expect(body.model).toBe('publik-fast');
  expect(JSON.stringify(body.messages)).toContain('data:image/jpeg;base64,');
  await expect(page.locator('body')).not.toContainText('US$');
});

test('when no use is left: a plan on a computer, only the own key on a phone', async ({ page, isMobile }) => {
  await shell(page, { status: [signedIn], chat: { status: 402, body: JSON.stringify({ error: { message: 'You have no use left.' } }) } });
  await choosePhoto(page);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('You have no use left.');
  await expect(alert.getByRole('link', { name: 'Use my own key' })).toBeVisible();
  const plan = alert.getByRole('button', { name: 'Get a plan' });
  if (isMobile) return expect(plan).toHaveCount(0);
  await plan.click();
  expect((await calls(page)).some((c) => c.cmd === 'publik_plan')).toBe(true);
});

test('Settings shows what is left as a share, saves exports and opens links outside', async ({ page, isMobile }) => {
  await shell(page, { status: [signedIn] });
  await page.goto('/app/index.html#/settings');
  await expect(page.getByText('Signed in with publik.')).toBeVisible();
  await expect(page.getByText('82% of your plan left.')).toHaveCount(isMobile ? 0 : 1);
  await expect(page.getByText('Chrome built-in AI')).toHaveCount(0);
  await expect(page.getByText(/Ollama/)).toHaveCount(isMobile ? 0 : 1);
  await page.getByRole('checkbox', { name: /Count my use for publik/ }).uncheck();
  await page.getByRole('button', { name: 'Export JSON' }).click();
  await expect(page.getByText('Exported 0 entries as JSON.')).toBeVisible();
  await page.locator('a[href^="tel:"]').first().click();
  const made = await calls(page);
  expect(made.find((c) => c.cmd === 'publik_count_use')?.args).toEqual({ on: false });
  expect(made.find((c) => c.cmd === 'save_export')?.args.name).toMatch(/^ladlelog-.*\.json$/);
  expect(made.find((c) => c.cmd === 'open_link')?.args.url).toMatch(/^tel:/);
});

test('the privacy page in the app describes the app, not the website', async ({ page }) => {
  await shell(page, { status: [signedIn] });
  await page.goto('/privacy/index.html');
  await expect(page.getByRole('heading', { name: '1. Signing in with publik' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/Cloudflare|Connect OpenRouter|Chrome built-in/);
  await page.getByRole('link', { name: 'Back to Ladlelog' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});
