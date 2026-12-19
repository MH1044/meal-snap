import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** True in the downloaded app (Windows, Mac, Android, iPhone); false on the website. */
export const IS_APP = import.meta.env.MODE === 'app';

/** True on a phone or tablet. iPads report themselves as Macs, but Macs have no touch screen. */
export function isPhone(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean {
  return /Android|iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

export const native = {
  /** Whether this device was signed in last time, read on the device with no network call. */
  known: () => invoke<boolean>('publik_known'),
  status: () => invoke<unknown>('publik_status'),
  signIn: () => invoke<void>('publik_sign_in'),
  plan: () => invoke<void>('publik_plan'),
  signOut: () => invoke<void>('publik_sign_out'),
  count: (first: boolean) => invoke<void>('publik_count', { first }),
  countUse: (on: boolean) => invoke<void>('publik_count_use', { on }),
  saveExport: (name: string, text: string) => invoke<boolean>('save_export', { name, text }),
  openLink: (url: string) => invoke<void>('open_link', { url }),
  /** Runs `then` each time publik's window closes. On a phone the app reloads instead. */
  onPublikClosed: (then: () => void) => listen('publik-closed', then),
};

/** Sends one estimate through the app, which adds the publik key. The key never reaches this page. */
export async function nativeChat(_url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const signal = init?.signal;
  const stopped = () => new DOMException('Cancelled', 'AbortError');
  if (signal?.aborted) throw stopped();
  const answer = invoke<{ status: number; body: string }>('publik_chat', { body: String(init?.body ?? '') });
  const abort = new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(stopped()), { once: true }));
  const a = await Promise.race([answer, abort]);
  return new Response(a.body, { status: a.status, headers: { 'content-type': 'application/json' } });
}

/** Opens web links and helpline numbers outside the app, which shows only its own pages. */
export function openLinksOutside(): void {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !/^(https:|tel:)/.test(a.href) || a.origin === location.origin) return;
    e.preventDefault();
    void native.openLink(a.href).catch((err: unknown) => console.warn(String(err)));
  });
}
