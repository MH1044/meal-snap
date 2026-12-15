import { PROMPT, parseEstimate } from './prompt';
import { AiError, type CreditReason, type EstimateInput, type EstimateResult, type ProviderInfo, type VisionProvider } from './types';
import { DEFAULT_MODELS, type ProviderId } from '../settings';
import { IS_APP, native, nativeChat } from '../native';

type Fetch = typeof fetch;

export const PROVIDERS: ProviderInfo[] = [
  { id: 'publik', label: 'publik', group: 'publik', recipient: IS_APP ? 'publik (publikhq.com), which passes it to an AI model' : 'publik (publikhq.com), through this site’s own server route', host: 'publikhq.com', needsKey: false, defaultModel: DEFAULT_MODELS.publik },
  { id: 'openrouter', label: 'OpenRouter', group: 'own-key', recipient: 'OpenRouter (openrouter.ai), which passes it to the model you chose', host: 'openrouter.ai', needsKey: true, defaultModel: DEFAULT_MODELS.openrouter },
  { id: 'openai', label: 'OpenAI', group: 'own-key', recipient: 'OpenAI (api.openai.com)', host: 'api.openai.com', needsKey: true, defaultModel: DEFAULT_MODELS.openai },
  { id: 'anthropic', label: 'Anthropic', group: 'own-key', recipient: 'Anthropic (api.anthropic.com)', host: 'api.anthropic.com', needsKey: true, defaultModel: DEFAULT_MODELS.anthropic },
  { id: 'ollama', label: 'Ollama (on your computer)', group: 'local', recipient: 'Ollama running on your own computer', host: 'localhost', needsKey: false, defaultModel: DEFAULT_MODELS.ollama },
  { id: 'chrome', label: 'Chrome built-in AI', group: 'local', recipient: 'the AI model built into your browser, on this device', host: null, needsKey: false, defaultModel: null },
  { id: 'off', label: 'Off', group: 'off', recipient: 'nobody', host: null, needsKey: false, defaultModel: null },
];

export function providerInfo(id: ProviderId): ProviderInfo {
  return PROVIDERS.find((p) => p.id === id)!;
}

function micros(h: Headers, name: string): number | null {
  const v = h.get(name);
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function errorBody(res: Response): Promise<{ message?: string; type?: string; top_up_url?: string; code?: string; why?: unknown; features?: unknown }> {
  try {
    const j = (await res.json()) as { error?: unknown; message?: string };
    if (j && typeof j.error === 'object' && j.error) return j.error as never;
    if (j && typeof j.error === 'string') return { message: j.error };
    return { message: j?.message };
  } catch {
    return {};
  }
}

/** publik's `error.why` and `error.features` (the app's credit reason), when both are usable. */
export function creditReason(body: { why?: unknown; features?: unknown }): CreditReason | undefined {
  const why = typeof body.why === 'string' ? body.why.trim().slice(0, 240) : '';
  const features = Array.isArray(body.features) ? body.features.filter((f): f is string => typeof f === 'string' && !!f.trim()).slice(0, 5).map((f) => f.trim().slice(0, 80)) : [];
  return why && features.length ? { why, features } : undefined;
}

/** Maps HTTP failures to friendly, typed errors. */
export async function toAiError(res: Response, providerLabel: string): Promise<AiError> {
  const body = await errorBody(res);
  if (res.status === 402) {
    const link = typeof body.top_up_url === 'string' && /^https:\/\//.test(body.top_up_url) ? body.top_up_url : undefined;
    if (IS_APP && providerLabel === 'publik') return new AiError(body.message || 'You have no publik use left.', 'credit', undefined, creditReason(body));
    return new AiError(`Your ${providerLabel} balance has run out. Add credit, then try again.`, 'credit', link);
  }
  if (res.status === 401 || res.status === 403) return new AiError(`${providerLabel} did not accept the key or sign-in. Check it in Settings.`, 'auth');
  if (res.status === 429) return new AiError(`${providerLabel} is rate-limiting requests. Wait a moment and try again.`, 'rate_limited');
  if (res.status === 404 && /model/i.test(body.message ?? '')) return new AiError(`${providerLabel} does not know that model ID. Check the model in Settings.`, 'bad_response');
  return new AiError(`${providerLabel} returned an error (${res.status}). Try again later.`, 'bad_response');
}

async function send(f: Fetch, url: string, init: RequestInit, label: string): Promise<Response> {
  try {
    return await f(url, init);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new AiError(`Could not reach ${label}. Check your connection${label.startsWith('Ollama') ? ' and that Ollama is running with this site in OLLAMA_ORIGINS' : ''}.`, 'network');
  }
}

function chatBody(model: string, dataUrl: string, extra: Record<string, unknown> = {}) {
  return {
    model,
    max_tokens: 1200,
    temperature: 0.2,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: PROMPT },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
    ...extra,
  };
}

function chatText(j: unknown): string {
  const c = (j as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]?.message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === 'object' && p && 'text' in p ? String((p as { text: unknown }).text) : '')).join('');
  throw new AiError('The AI reply was empty. Try again.', 'bad_response');
}

/** OpenAI-compatible chat completions (OpenRouter, OpenAI, Ollama). */
export function chatCompletionsProvider(opts: {
  id: ProviderId;
  label: string;
  url: string;
  headers: () => Record<string, string>;
  extra?: Record<string, unknown>;
  fetch?: Fetch;
}): VisionProvider {
  return {
    id: opts.id,
    async estimate(input: EstimateInput): Promise<EstimateResult> {
      const f = opts.fetch ?? fetch;
      const res = await send(
        f,
        opts.url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...opts.headers() },
          body: JSON.stringify(chatBody(input.model, input.dataUrl, opts.extra)),
          signal: input.signal,
        },
        opts.label,
      );
      if (!res.ok) throw await toAiError(res, opts.label);
      const j = await res.json().catch(() => null);
      return { items: parseEstimate(chatText(j)), model: input.model, chargeMicros: null, balanceMicros: null };
    },
  };
}

export function openRouterProvider(key: string, f?: Fetch): VisionProvider {
  return chatCompletionsProvider({
    id: 'openrouter',
    label: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    headers: () => ({ Authorization: `Bearer ${key}`, 'X-Title': 'Ladlelog' }),
    fetch: f,
  });
}

export function openAiProvider(key: string, f?: Fetch): VisionProvider {
  return chatCompletionsProvider({
    id: 'openai',
    label: 'OpenAI',
    url: 'https://api.openai.com/v1/chat/completions',
    headers: () => ({ Authorization: `Bearer ${key}` }),
    extra: { response_format: { type: 'json_object' }, max_tokens: undefined, max_completion_tokens: 1200, temperature: undefined },
    fetch: f,
  });
}

export function ollamaProvider(baseUrl: string, f?: Fetch): VisionProvider {
  return chatCompletionsProvider({
    id: 'ollama',
    label: 'Ollama',
    url: `${baseUrl.replace(/\/$/, '')}/v1/chat/completions`,
    headers: () => ({}),
    fetch: f,
  });
}

export const ANTHROPIC_VERSION = '2023-06-01';

export function anthropicProvider(key: string, f?: Fetch): VisionProvider {
  return {
    id: 'anthropic',
    async estimate(input) {
      const data = input.dataUrl.replace(/^data:[^,]+,/, '');
      const res = await send(
        f ?? fetch,
        'https://api.anthropic.com/v1/messages',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': key,
            'anthropic-version': ANTHROPIC_VERSION,
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: input.model,
            max_tokens: 1200,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
                  { type: 'text', text: PROMPT },
                ],
              },
            ],
          }),
          signal: input.signal,
        },
        'Anthropic',
      );
      if (!res.ok) throw await toAiError(res, 'Anthropic');
      const j = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[] } | null;
      const text = (j?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
      if (!text) throw new AiError('The AI reply was empty. Try again.', 'bad_response');
      return { items: parseEstimate(text), model: input.model, chargeMicros: null, balanceMicros: null };
    },
  };
}

/**
 * publik, through this site's /api/publik route or, in the downloaded app, through the app itself.
 * The page never holds a publik key.
 */
export function publikProvider(f?: Fetch): VisionProvider {
  return {
    id: 'publik',
    async estimate(input) {
      const res = await send(
        f ?? (IS_APP ? nativeChat : fetch),
        '/api/publik/chat',
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(chatBody(input.model, input.dataUrl)),
          signal: input.signal,
        },
        'publik',
      );
      if (res.status === 401) {
        const b = await errorBody(res);
        if (b.code === 'sign_in' || b.type === 'sign_in') throw new AiError('Sign in with publik first.', 'sign_in');
        throw new AiError('publik did not accept the sign-in. Sign in again in Settings.', 'auth');
      }
      if (res.status === 503) throw new AiError('publik is not available yet on this site.', 'unavailable');
      if (!res.ok) throw await toAiError(res, 'publik');
      const j = await res.json().catch(() => null);
      return {
        items: parseEstimate(chatText(j)),
        model: input.model,
        chargeMicros: micros(res.headers, 'x-publik-charge-micros'),
        balanceMicros: micros(res.headers, 'x-publik-balance'),
      };
    },
  };
}

export interface PublikStatus {
  state: 'unconfigured' | 'sign_in' | 'claimed' | 'unreachable' | 'error';
  signInUrl?: string;
  balanceMicros?: number | null;
  /** The rest is for the downloaded app only. */
  message?: string | null;
  offline?: boolean;
  planLeft?: number | null;
  prepaidLeft?: number | null;
  countUse?: boolean;
}

/** "82% of your plan left": a share, never an amount of money. */
export function useLeft(s: PublikStatus): string | null {
  const parts = [s.planLeft != null && `${s.planLeft}% of your plan left`, s.prepaidLeft != null && `${s.prepaidLeft}% prepaid left`].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export async function publikStatus(f: Fetch = fetch): Promise<PublikStatus> {
  try {
    if (IS_APP) return (await native.status()) as PublikStatus;
    const res = await f('/api/publik/status', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (res.status === 404 || res.status === 503) return { state: 'unconfigured' };
    if (!res.ok) return { state: 'error' };
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('json')) return { state: 'unconfigured' }; // static host without the Worker route
    const j = (await res.json()) as PublikStatus;
    if (!['unconfigured', 'sign_in', 'claimed'].includes(j.state)) return { state: 'error' };
    const signInUrl = typeof j.signInUrl === 'string' && /^https:\/\/publikhq\.com\//.test(j.signInUrl) ? j.signInUrl : undefined;
    return { state: j.state, signInUrl, balanceMicros: typeof j.balanceMicros === 'number' ? j.balanceMicros : null };
  } catch {
    return { state: 'error' };
  }
}

export function formatMicros(m: number): string {
  const usd = m / 1_000_000;
  if (usd < 0.01) return `US$${usd.toFixed(4)}`;
  return `US$${usd.toFixed(2)}`;
}

interface LanguageModelLike {
  availability(o?: unknown): Promise<string>;
  create(o?: unknown): Promise<{ prompt(input: unknown, o?: unknown): Promise<string>; destroy(): void }>;
}

const CHROME_OPTS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

function languageModel(): LanguageModelLike | null {
  return (globalThis as unknown as { LanguageModel?: LanguageModelLike }).LanguageModel ?? null;
}

/** 'unavailable' | 'downloadable' | 'downloading' | 'available', or 'unsupported' when the API is missing. */
export async function chromeAvailability(): Promise<string> {
  const lm = languageModel();
  if (!lm) return 'unsupported';
  try {
    return await lm.availability(CHROME_OPTS);
  } catch {
    return 'unavailable';
  }
}

export function chromeProvider(): VisionProvider {
  return {
    id: 'chrome',
    async estimate(input) {
      const lm = languageModel();
      if (!lm) throw new AiError('This browser does not offer built-in AI.', 'unavailable');
      let session;
      try {
        session = await lm.create(CHROME_OPTS);
      } catch {
        throw new AiError('The browser’s built-in AI could not start. It may still be downloading.', 'unavailable');
      }
      try {
        const text = await session.prompt(
          [{ role: 'user', content: [{ type: 'text', value: PROMPT }, { type: 'image', value: input.image }] }],
          { signal: input.signal },
        );
        return { items: parseEstimate(text), model: 'chrome-built-in', chargeMicros: null, balanceMicros: null };
      } finally {
        session.destroy();
      }
    },
  };
}
