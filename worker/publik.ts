/**
 * Ladlelog Worker. Static assets are served first by Workers Static Assets; this script only
 * handles /api/*. Its one job is the publik route described in the privacy notice:
 *
 *   GET  /api/publik/status   sign-in state for this device
 *   POST /api/publik/chat     forwards one chat completion to publik for the signed-in person
 *   POST /api/publik/signout  forgets the publik session on this device
 *
 * It stores nothing on the server. The person's publik install key (pk_…) lives only in an
 * AES-GCM encrypted, HttpOnly cookie on their device. Request and response bodies are never
 * logged. Only documented publik endpoints are called: /installs, /wallet, /telemetry and
 * /chat/completions.
 */

export interface Env {
  ASSETS?: { fetch(req: Request): Promise<Response> };
  PUBLIK_APP_TOKEN?: string;
  PUBLIK_INSTALL_SECRET?: string;
  PUBLIK_COOKIE_KEY?: string;
  PUBLIK_APP_SLUG?: string;
  PUBLIK_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}

export const PUBLIK_API = 'https://publikhq.com/api/v1';
const INSTALLS_URL = 'https://publikhq.com/api/v1/installs';
const TELEMETRY_URL = 'https://publikhq.com/api/v1/telemetry';
const WALLET_URL = 'https://publikhq.com/api/v1/wallet';
const CHAT_URL = 'https://publikhq.com/api/v1/chat/completions';
// publik's listing scan looks for this exact line.
export const APP_SLUG = "ladlelog";
export const APP_VERSION = '1.0.0';
export const COOKIE = '__Host-ll_publik';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 180;
const MAX_BODY = 3 * 1024 * 1024;
const SESSION_MS = 30 * 60 * 1000;
const RATE = { limit: 20, windowMs: 60_000 };

interface Session {
  d: string; // random device id
  g: number; // install generation (bumped if publik revokes the key)
  k?: string; // publik install key, pk_…
  e?: number; // last telemetry event time
}

type Fetch = typeof fetch;

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra },
  });

/* ---------- crypto helpers ---------- */

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) throw new Error('PUBLIK_COOKIE_KEY must be 64 hex characters');
  return Uint8Array.from(clean.match(/../g)!.map((h) => parseInt(h, 16)));
}

async function aesKey(hex: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', hexToBytes(hex) as Uint8Array<ArrayBuffer>, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealSession(s: Session, keyHex: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyHex), enc.encode(JSON.stringify(s))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64url(out);
}

export async function openSession(token: string, keyHex: string): Promise<Session | null> {
  try {
    const raw = fromB64url(token);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await aesKey(keyHex), raw.slice(12));
    const s = JSON.parse(dec.decode(pt)) as Session;
    return typeof s.d === 'string' && typeof s.g === 'number' ? s : null;
  } catch {
    return null;
  }
}

export async function installId(secret: string, device: string, gen: number): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(`${device}:${gen}`)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function readCookie(req: Request, name: string): string | null {
  const h = req.headers.get('cookie') ?? '';
  for (const part of h.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

function cookieHeader(value: string | null): string {
  if (value === null) return `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
  return `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_MAX_AGE}`;
}

/* ---------- rate limit ---------- */

const hits = new Map<string, number[]>();

/** Per-IP limit: the Workers Rate Limiting binding when configured, else a per-isolate window. */
export async function allowed(env: Env, ip: string, now = Date.now()): Promise<boolean> {
  if (env.PUBLIK_LIMITER) {
    try {
      return (await env.PUBLIK_LIMITER.limit({ key: ip })).success;
    } catch {
      /* fall back to the local window */
    }
  }
  const list = (hits.get(ip) ?? []).filter((t) => now - t < RATE.windowMs);
  if (list.length >= RATE.limit) {
    hits.set(ip, list);
    return false;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return true;
}

/* ---------- publik calls ---------- */

function configured(env: Env): env is Env & { PUBLIK_APP_TOKEN: string; PUBLIK_INSTALL_SECRET: string; PUBLIK_COOKIE_KEY: string } {
  return !!(env.PUBLIK_APP_TOKEN && env.PUBLIK_INSTALL_SECRET && env.PUBLIK_COOKIE_KEY && /^[0-9a-fA-F]{64}$/.test(env.PUBLIK_COOKIE_KEY.trim()));
}

async function provision(env: Env & { PUBLIK_APP_TOKEN: string; PUBLIK_INSTALL_SECRET: string }, s: Session, f: Fetch): Promise<Session | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const install_id = await installId(env.PUBLIK_INSTALL_SECRET, s.d, s.g);
    const res = await f(INSTALLS_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        app_token: env.PUBLIK_APP_TOKEN,
        app_slug: env.PUBLIK_APP_SLUG || APP_SLUG,
        app_version: APP_VERSION,
        os: 'web',
        install_id,
        disclosure_version: 1,
        dialects: ['chat_completions'],
      }),
    });
    if (res.status === 201) {
      const j = (await res.json().catch(() => ({}))) as { key?: string };
      if (typeof j.key === 'string' && j.key.startsWith('pk_')) return { ...s, k: j.key };
      return null;
    }
    // 200 is a replay: the key is not shown again, so start a fresh generation.
    if (res.status === 200) {
      s = { ...s, g: s.g + 1, k: undefined };
      continue;
    }
    return null;
  }
  return null;
}

interface Wallet {
  claim_state?: string;
  claim_url?: string;
  embed_url?: string;
  balance_micros?: number;
  top_up_url?: string;
}

async function wallet(key: string, f: Fetch): Promise<{ status: number; w: Wallet }> {
  const res = await f(WALLET_URL, { headers: { authorization: `Bearer ${key}` } });
  const w = res.ok ? ((await res.json().catch(() => ({}))) as Wallet) : {};
  return { status: res.status, w };
}

function telemetry(env: Env, s: Session, id: string, event: 'app_opened' | 'active_session', f: Fetch): Promise<unknown> {
  return f(TELEMETRY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${s.k}` },
    body: JSON.stringify({ v: 1, app: env.PUBLIK_APP_SLUG || APP_SLUG, install_id: id, event, app_version: APP_VERSION, os: 'web' }),
  }).catch(() => undefined);
}

function signInUrl(w: Wallet, origin: string): string | undefined {
  const raw = w.claim_url ? w.claim_url : w.embed_url;
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.hostname !== 'publikhq.com') return undefined;
    u.searchParams.set('return_to', `${origin}/app/#/settings`);
    return u.toString();
  } catch {
    return undefined;
  }
}

async function status(req: Request, env: Env, ctx: Ctx, f: Fetch): Promise<Response> {
  if (!configured(env)) return json({ state: 'unconfigured' });
  const origin = new URL(req.url).origin;
  const cookie = readCookie(req, COOKIE);
  let s: Session = (cookie && (await openSession(cookie, env.PUBLIK_COOKIE_KEY))) || { d: crypto.randomUUID(), g: 0 };

  for (let attempt = 0; attempt < 2; attempt++) {
    if (!s.k) {
      const p = await provision(env, s, f);
      if (!p) return json({ state: 'error' }, 502);
      s = p;
    }
    const { status: st, w } = await wallet(s.k!, f);
    if (st === 401 || st === 403) {
      s = { d: s.d, g: s.g + 1 }; // revoked: provision the next generation
      continue;
    }
    if (st !== 200) return json({ state: 'error' }, 502, { 'set-cookie': cookieHeader(await sealSession(s, env.PUBLIK_COOKIE_KEY)) });
    if (w.claim_state === 'claimed') {
      const now = Date.now();
      if (!s.e || now - s.e > SESSION_MS) {
        const id = await installId(env.PUBLIK_INSTALL_SECRET, s.d, s.g);
        ctx.waitUntil(telemetry(env, s, id, s.e ? 'active_session' : 'app_opened', f));
        s = { ...s, e: now };
      }
      return json(
        { state: 'claimed', balanceMicros: typeof w.balance_micros === 'number' ? w.balance_micros : null },
        200,
        { 'set-cookie': cookieHeader(await sealSession(s, env.PUBLIK_COOKIE_KEY)) },
      );
    }
    return json({ state: 'sign_in', signInUrl: signInUrl(w, origin) }, 200, { 'set-cookie': cookieHeader(await sealSession(s, env.PUBLIK_COOKIE_KEY)) });
  }
  return json({ state: 'error' }, 502);
}

const MODEL_RE = /^[A-Za-z0-9._:/-]{1,100}$/;

async function chat(req: Request, env: Env, f: Fetch): Promise<Response> {
  if (!configured(env)) return json({ error: { code: 'unconfigured', message: 'publik is not set up on this site.' } }, 503);
  const cookie = readCookie(req, COOKIE);
  const s = cookie ? await openSession(cookie, env.PUBLIK_COOKIE_KEY) : null;
  if (!s?.k) return json({ error: { code: 'sign_in', message: 'Sign in with publik first.' } }, 401);

  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > MAX_BODY) return json({ error: { code: 'too_large', message: 'Request too large.' } }, 413);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: { code: 'too_large', message: 'Request too large.' } }, 413);
  let body: { model?: unknown; messages?: unknown; max_tokens?: unknown; temperature?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: { code: 'bad_request', message: 'Invalid JSON.' } }, 400);
  }
  if (typeof body.model !== 'string' || !MODEL_RE.test(body.model) || !Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 4) {
    return json({ error: { code: 'bad_request', message: 'Invalid request.' } }, 400);
  }
  const forward = {
    model: body.model,
    messages: body.messages,
    max_tokens: typeof body.max_tokens === 'number' ? Math.min(2000, Math.max(1, body.max_tokens)) : 1200,
    ...(typeof body.temperature === 'number' ? { temperature: Math.min(1, Math.max(0, body.temperature)) } : {}),
  };
  let upstream: Response;
  try {
    upstream = await f(CHAT_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${s.k}` },
      body: JSON.stringify(forward),
    });
  } catch {
    return json({ error: { code: 'upstream', message: 'Could not reach publik.' } }, 502);
  }
  const headers: Record<string, string> = { 'content-type': upstream.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  for (const h of ['x-publik-charge-micros', 'x-publik-balance', 'x-publik-request-id', 'x-publik-model']) {
    const v = upstream.headers.get(h);
    if (v) headers[h] = v;
  }
  if (upstream.status === 401 || upstream.status === 403) {
    headers['set-cookie'] = cookieHeader(await sealSession({ d: s.d, g: s.g + 1 }, env.PUBLIK_COOKIE_KEY));
    return json({ error: { code: 'auth', message: 'publik sign-in expired. Sign in again.' } }, 401, headers);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

export async function handle(req: Request, env: Env, ctx: Ctx, f: Fetch = fetch): Promise<Response> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith('/api/')) {
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
  }
  if (url.pathname.startsWith('/api/publik/')) {
    // Same-origin only: refuse cross-site requests.
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: { code: 'forbidden' } }, 403);
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
    if (!(await allowed(env, ip))) return json({ error: { code: 'rate_limited', message: 'Too many requests. Wait a minute.' } }, 429, { 'retry-after': '60' });
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/publik/status') return status(req, env, ctx, f);
    if (route === 'POST /api/publik/chat') return chat(req, env, f);
    if (route === 'POST /api/publik/signout') return json({ ok: true }, 200, { 'set-cookie': cookieHeader(null) });
  }
  return json({ error: { code: 'not_found' } }, 404);
}
