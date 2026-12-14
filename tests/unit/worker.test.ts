import { describe, expect, it } from 'vitest';
import { allowed, handle, installId, openSession, sealSession, COOKIE, PUBLIK_API, type Env } from '../../worker/publik';

const KEY = 'a'.repeat(64);
const env: Env = { PUBLIK_APP_TOKEN: 'pat_test', PUBLIK_INSTALL_SECRET: 's'.repeat(40), PUBLIK_COOKIE_KEY: KEY, PUBLIK_APP_SLUG: 'ladlelog' };
const ctx = { tasks: [] as Promise<unknown>[], waitUntil(p: Promise<unknown>) { this.tasks.push(p); } };

function upstream(routes: Record<string, (init: RequestInit) => Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const key = `${init.method ?? 'GET'} ${url.replace(PUBLIK_API, '')}`;
    const h = routes[key];
    if (!h) throw new Error(`unexpected ${key}`);
    return h(init);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const j = (b: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', ...headers } });
const req = (path: string, init: RequestInit & { cookie?: string; ip?: string } = {}) =>
  new Request(`https://ladlelog.example${path}`, {
    ...init,
    headers: { ...(init.cookie ? { cookie: `${COOKIE}=${init.cookie}` } : {}), 'cf-connecting-ip': init.ip ?? `10.0.0.${Math.floor(Math.random() * 250)}`, ...(init.headers as Record<string, string>) },
  });
const cookieFrom = (res: Response) => res.headers.get('set-cookie')!.match(new RegExp(`${COOKIE}=([^;]*)`))![1]!;

describe('worker crypto', () => {
  it('seals and opens sessions, and rejects tampering or the wrong key', async () => {
    const t = await sealSession({ d: 'dev', g: 1, k: 'pk_x' }, KEY);
    expect(await openSession(t, KEY)).toEqual({ d: 'dev', g: 1, k: 'pk_x' });
    expect(await openSession(t, 'b'.repeat(64))).toBeNull();
    expect(await openSession(t.slice(0, -2) + 'AA', KEY)).toBeNull();
    expect(await openSession('garbage', KEY)).toBeNull();
  });
  it('derives stable install ids per device and generation', async () => {
    const a = await installId('secret', 'dev', 0);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(await installId('secret', 'dev', 0)).toBe(a);
    expect(await installId('secret', 'dev', 1)).not.toBe(a);
  });
});

describe('worker routes', () => {
  it('reports unconfigured when secrets are missing, and 503 for chat', async () => {
    const r = await handle(req('/api/publik/status'), {}, ctx);
    expect(await r.json()).toEqual({ state: 'unconfigured' });
    expect((await handle(req('/api/publik/chat', { method: 'POST', body: '{}' }), {}, ctx)).status).toBe(503);
  });

  it('404s unknown api paths and refuses cross-site requests', async () => {
    expect((await handle(req('/api/other'), env, ctx)).status).toBe(404);
    expect((await handle(req('/api/publik/status', { headers: { origin: 'https://evil.example' } }), env, ctx)).status).toBe(403);
  });

  it('provisions an install, asks for sign-in with a publik URL, and sets an encrypted cookie', async () => {
    const { f, calls } = upstream({
      'POST /installs': () => j({ key: 'pk_live_abc' }, 201),
      'GET /wallet': () => j({ claim_state: 'anonymous', claim_url: 'https://publikhq.com/claim/xyz' }),
    });
    const r = await handle(req('/api/publik/status'), env, ctx, f);
    const body = (await r.json()) as { state: string; signInUrl: string };
    expect(body.state).toBe('sign_in');
    expect(body.signInUrl).toMatch(/^https:\/\/publikhq\.com\/claim\/xyz\?return_to=/);
    const install = JSON.parse(calls[0]!.init.body as string);
    expect(install).toMatchObject({ app_token: 'pat_test', app_slug: 'ladlelog', os: 'web', disclosure_version: 1, dialects: ['chat_completions'] });
    const sc = r.headers.get('set-cookie')!;
    expect(sc).toContain('HttpOnly');
    expect(sc).toContain('Secure');
    expect(sc).toContain('SameSite=Strict');
    expect(sc).not.toContain('pk_live_abc');
    const s = await openSession(cookieFrom(r), KEY);
    expect(s?.k).toBe('pk_live_abc');
    // never echoes the key to the browser
    expect(JSON.stringify(body)).not.toContain('pk_');
  });

  it('reports claimed with balance and sends app_opened telemetry once per session', async () => {
    const cookie = await sealSession({ d: 'dev1', g: 0, k: 'pk_live_abc' }, KEY);
    const { f, calls } = upstream({
      'GET /wallet': () => j({ claim_state: 'claimed', balance_micros: 4200000 }),
      'POST /telemetry': () => j({ ok: true }),
    });
    const r = await handle(req('/api/publik/status', { cookie }), env, ctx, f);
    expect(await r.json()).toEqual({ state: 'claimed', balanceMicros: 4200000 });
    await Promise.all(ctx.tasks);
    const t = calls.find((c) => c.url.endsWith('/telemetry'))!;
    expect(JSON.parse(t.init.body as string)).toMatchObject({ v: 1, app: 'ladlelog', event: 'app_opened', os: 'web' });
    const again = await handle(req('/api/publik/status', { cookie: cookieFrom(r) }), env, ctx, f);
    expect(again.status).toBe(200);
    expect(calls.filter((c) => c.url.endsWith('/telemetry'))).toHaveLength(1);
  });

  it('re-provisions when publik revokes the key', async () => {
    const cookie = await sealSession({ d: 'dev2', g: 0, k: 'pk_old' }, KEY);
    let n = 0;
    const { f } = upstream({
      'GET /wallet': () => (n++ === 0 ? j({}, 401) : j({ claim_state: 'anonymous', claim_url: 'https://publikhq.com/claim/new' })),
      'POST /installs': () => j({ key: 'pk_new' }, 201),
    });
    const r = await handle(req('/api/publik/status', { cookie }), env, ctx, f);
    expect(((await r.json()) as { state: string }).state).toBe('sign_in');
    expect((await openSession(cookieFrom(r), KEY))).toMatchObject({ g: 1, k: 'pk_new' });
  });

  it('chat requires sign-in, validates input and forwards only allowed fields with the user key', async () => {
    expect((await handle(req('/api/publik/chat', { method: 'POST', body: '{}' }), env, ctx)).status).toBe(401);
    const cookie = await sealSession({ d: 'dev3', g: 0, k: 'pk_user' }, KEY);
    const { f, calls } = upstream({
      'POST /chat/completions': () => j({ choices: [{ message: { content: '{}' } }] }, 200, { 'x-publik-charge-micros': '900', 'x-publik-balance': '1000', 'x-secret-internal': 'no' }),
    });
    expect((await handle(req('/api/publik/chat', { method: 'POST', cookie, body: 'nope' }), env, ctx, f)).status).toBe(400);
    expect((await handle(req('/api/publik/chat', { method: 'POST', cookie, body: JSON.stringify({ model: 'bad model!', messages: [{}] }) }), env, ctx, f)).status).toBe(400);
    const r = await handle(req('/api/publik/chat', { method: 'POST', cookie, body: JSON.stringify({ model: 'publik-fast', messages: [{ role: 'user', content: 'x' }], max_tokens: 99999, stream: true, tools: [1] }) }), env, ctx, f);
    expect(r.status).toBe(200);
    expect(r.headers.get('x-publik-charge-micros')).toBe('900');
    expect(r.headers.get('x-publik-balance')).toBe('1000');
    expect(r.headers.get('x-secret-internal')).toBeNull();
    const sent = calls[0]!;
    expect((sent.init.headers as Record<string, string>).authorization).toBe('Bearer pk_user');
    const fwd = JSON.parse(sent.init.body as string);
    expect(fwd).toEqual({ model: 'publik-fast', messages: [{ role: 'user', content: 'x' }], max_tokens: 2000 });
  });

  it('passes a 402 with its top-up link through to the browser', async () => {
    const cookie = await sealSession({ d: 'dev4', g: 0, k: 'pk_user' }, KEY);
    const { f } = upstream({ 'POST /chat/completions': () => j({ error: { type: 'insufficient_credit', message: 'Out', top_up_url: 'https://publikhq.com/top-up' } }, 402) });
    const r = await handle(req('/api/publik/chat', { method: 'POST', cookie, body: JSON.stringify({ model: 'publik-fast', messages: [{ role: 'user', content: 'x' }] }) }), env, ctx, f);
    expect(r.status).toBe(402);
    expect(((await r.json()) as { error: { top_up_url: string } }).error.top_up_url).toBe('https://publikhq.com/top-up');
  });

  it('signs out by clearing the cookie', async () => {
    const r = await handle(req('/api/publik/signout', { method: 'POST' }), env, ctx);
    expect(r.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('rate-limits per IP', async () => {
    const e: Env = {};
    let ok = 0;
    for (let i = 0; i < 25; i++) if (await allowed(e, '192.0.2.1', 1000)) ok++;
    expect(ok).toBe(20);
    expect(await allowed(e, '192.0.2.1', 1000 + 61_000)).toBe(true);
    expect(await allowed({ PUBLIK_LIMITER: { limit: async () => ({ success: false }) } }, '192.0.2.9')).toBe(false);
  });
});
