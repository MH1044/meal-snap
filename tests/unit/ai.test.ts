import { describe, expect, it, beforeEach } from 'vitest';
import { anthropicProvider, formatMicros, ollamaProvider, openAiProvider, openRouterProvider, publikProvider, publikStatus, toAiError, ANTHROPIC_VERSION } from '../../src/lib/ai/providers';
import { AiError } from '../../src/lib/ai/types';
import { base64url, buildAuthUrl, challengeFor, completeConnect, createVerifier, OR_KEYS_URL } from '../../src/lib/ai/openrouter-oauth';
import { PROMPT } from '../../src/lib/ai/prompt';

const reply = '{"items":[{"name":"Toast","grams_low":30,"grams_high":40,"kcal_low":80,"kcal_high":110,"confidence":"high"}]}';
const input = { image: new Blob(['x'], { type: 'image/jpeg' }), dataUrl: 'data:image/jpeg;base64,eA==', model: 'test-model' };

function capture(res: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return res();
  }) as unknown as typeof fetch;
  return { f, calls };
}
const chatOk = (headers: Record<string, string> = {}) => new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), { status: 200, headers: { 'content-type': 'application/json', ...headers } });

describe('OpenAI-compatible providers', () => {
  it('OpenRouter sends the image as a data URL content part with the chosen model', async () => {
    const { f, calls } = capture(() => chatOk());
    const r = await openRouterProvider('sk-or-test', f).estimate(input);
    expect(r.items[0]!.name).toBe('Toast');
    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h.Authorization).toBe('Bearer sk-or-test');
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.model).toBe('test-model');
    expect(body.messages[0].content[0]).toEqual({ type: 'text', text: PROMPT });
    expect(body.messages[0].content[1]).toEqual({ type: 'image_url', image_url: { url: input.dataUrl } });
  });

  it('OpenAI asks for JSON output and uses max_completion_tokens', async () => {
    const { f, calls } = capture(() => chatOk());
    await openAiProvider('sk-test', f).estimate(input);
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_completion_tokens).toBe(1200);
    expect(body.max_tokens).toBeUndefined();
  });

  it('Ollama posts to the local OpenAI-compatible endpoint', async () => {
    const { f, calls } = capture(() => chatOk());
    await ollamaProvider('http://localhost:11434/', f).estimate(input);
    expect(calls[0]!.url).toBe('http://localhost:11434/v1/chat/completions');
  });

  it('maps HTTP errors to friendly typed errors', async () => {
    await expect(openRouterProvider('k', capture(() => new Response('{}', { status: 401 })).f).estimate(input)).rejects.toMatchObject({ kind: 'auth' });
    await expect(openRouterProvider('k', capture(() => new Response('{}', { status: 429 })).f).estimate(input)).rejects.toMatchObject({ kind: 'rate_limited' });
    const net = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(ollamaProvider('http://localhost:11434', net).estimate(input)).rejects.toThrow(/OLLAMA_ORIGINS/);
  });
});

describe('Anthropic', () => {
  it('sends the direct browser access header and a base64 image block', async () => {
    const { f, calls } = capture(() => new Response(JSON.stringify({ content: [{ type: 'text', text: reply }] }), { status: 200 }));
    const r = await anthropicProvider('sk-ant-test', f).estimate(input);
    expect(r.items).toHaveLength(1);
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(h['x-api-key']).toBe('sk-ant-test');
    expect(h['anthropic-version']).toBe(ANTHROPIC_VERSION);
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'eA==' } });
  });
});

describe('publik via the site route', () => {
  it('reads charge and balance headers', async () => {
    const { f, calls } = capture(() => chatOk({ 'x-publik-charge-micros': '1200', 'x-publik-balance': '4200000' }));
    const r = await publikProvider(f).estimate({ ...input, model: 'publik-fast' });
    expect(calls[0]!.url).toBe('/api/publik/chat');
    expect(calls[0]!.init.credentials).toBe('same-origin');
    expect(r.chargeMicros).toBe(1200);
    expect(r.balanceMicros).toBe(4200000);
    expect(formatMicros(1200)).toBe('US$0.0012');
    expect(formatMicros(4200000)).toBe('US$4.20');
  });

  it('surfaces the top-up link on 402 insufficient credit', async () => {
    const body = { error: { type: 'insufficient_credit', message: 'Out of credit', top_up_url: 'https://publikhq.com/topup/abc' } };
    const { f } = capture(() => new Response(JSON.stringify(body), { status: 402 }));
    const err = (await publikProvider(f)
      .estimate(input)
      .catch((e) => e)) as AiError;
    expect(err.kind).toBe('credit');
    expect(err.link).toBe('https://publikhq.com/topup/abc');
  });

  it('ignores non-https top-up links', async () => {
    const e = await toAiError(new Response(JSON.stringify({ error: { top_up_url: 'javascript:alert(1)' } }), { status: 402 }), 'publik');
    expect(e.link).toBeUndefined();
  });

  it('asks for sign-in and reports an unconfigured route', async () => {
    await expect(publikProvider(capture(() => new Response(JSON.stringify({ error: { code: 'sign_in' } }), { status: 401 })).f).estimate(input)).rejects.toMatchObject({ kind: 'sign_in' });
    await expect(publikProvider(capture(() => new Response('', { status: 503 })).f).estimate(input)).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('status treats a missing route or HTML fallback as unconfigured and only trusts publik sign-in URLs', async () => {
    expect((await publikStatus(capture(() => new Response('', { status: 404 })).f)).state).toBe('unconfigured');
    expect((await publikStatus(capture(() => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })).f)).state).toBe('unconfigured');
    const ok = await publikStatus(capture(() => new Response(JSON.stringify({ state: 'sign_in', signInUrl: 'https://publikhq.com/embed/claim/x' }), { headers: { 'content-type': 'application/json' } })).f);
    expect(ok).toMatchObject({ state: 'sign_in', signInUrl: 'https://publikhq.com/embed/claim/x' });
    const evil = await publikStatus(capture(() => new Response(JSON.stringify({ state: 'sign_in', signInUrl: 'https://evil.example/' }), { headers: { 'content-type': 'application/json' } })).f);
    expect(evil.signInUrl).toBeUndefined();
  });
});

describe('OpenRouter Connect (PKCE)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { sessionStorage: Storage }).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;
  });

  it('makes an RFC 7636 S256 challenge', async () => {
    // Test vector from RFC 7636 appendix B.
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(createVerifier()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(base64url(new Uint8Array([251, 255]))).toBe('-_8');
  });

  it('builds the auth URL with callback and challenge', async () => {
    const u = new URL(await buildAuthUrl('https://ladlelog.example', 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'));
    expect(u.origin + u.pathname).toBe('https://openrouter.ai/auth');
    expect(u.searchParams.get('callback_url')).toBe('https://ladlelog.example/app/?connect=openrouter');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('code_challenge')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('exchanges the code with the stored verifier exactly once', async () => {
    sessionStorage.setItem('ladlelog.or_verifier', 'v123');
    const { f, calls } = capture(() => new Response(JSON.stringify({ key: 'sk-or-new' }), { status: 200 }));
    expect(await completeConnect('code1', f)).toBe('sk-or-new');
    expect(calls[0]!.url).toBe(OR_KEYS_URL);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ code: 'code1', code_verifier: 'v123', code_challenge_method: 'S256' });
    await expect(completeConnect('code1', f)).rejects.toThrow(/expired/);
  });
});

describe('publik credit reason on a 402', () => {
  it('keeps a usable why and up to five features, and drops anything else', async () => {
    const { creditReason } = await import('../../src/lib/ai/providers');
    expect(creditReason({ why: 'Each photo estimate runs on a paid model.', features: ['Photo estimates', 3, ' ', 'Look-ups'] })).toEqual({ why: 'Each photo estimate runs on a paid model.', features: ['Photo estimates', 'Look-ups'] });
    expect(creditReason({ why: 'x'.repeat(500), features: ['a'] })!.why).toHaveLength(240);
    expect(creditReason({ why: '', features: ['a'] })).toBeUndefined();
    expect(creditReason({ why: 'Why', features: [] })).toBeUndefined();
    expect(creditReason({})).toBeUndefined();
  });
});
