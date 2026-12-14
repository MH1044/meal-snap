/** OpenRouter "Connect" (OAuth PKCE, S256). The verifier stays in sessionStorage and never in a URL. */
export const OR_AUTH_URL = 'https://openrouter.ai/auth';
export const OR_KEYS_URL = 'https://openrouter.ai/api/v1/auth/keys';
const VERIFIER_KEY = 'ladlelog.or_verifier';

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createVerifier(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

export function callbackUrl(origin: string): string {
  return `${origin}/app/?connect=openrouter`;
}

export async function buildAuthUrl(origin: string, verifier: string): Promise<string> {
  const u = new URL(OR_AUTH_URL);
  u.searchParams.set('callback_url', callbackUrl(origin));
  u.searchParams.set('code_challenge', await challengeFor(verifier));
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

export async function startConnect(): Promise<void> {
  const verifier = createVerifier();
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  location.assign(await buildAuthUrl(location.origin, verifier));
}

/** Exchanges the returned code for a user-controlled key. Returns the key. */
export async function completeConnect(code: string, f: typeof fetch = fetch): Promise<string> {
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  if (!verifier) throw new Error('The OpenRouter connection expired. Start again from Settings.');
  let res: Response;
  try {
    res = await f(OR_KEYS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    });
  } catch {
    throw new Error('Could not reach OpenRouter to finish connecting.');
  }
  if (!res.ok) throw new Error('OpenRouter did not accept the connection. Codes expire after 10 minutes; try again.');
  const j = (await res.json().catch(() => null)) as { key?: string } | null;
  if (!j?.key || typeof j.key !== 'string') throw new Error('OpenRouter did not return a key.');
  return j.key;
}
