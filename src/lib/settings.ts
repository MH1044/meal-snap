import { get, put } from './db';
import type { EnergyUnit, MassUnit } from './range';

export type ProviderId = 'publik' | 'openrouter' | 'openai' | 'anthropic' | 'ollama' | 'chrome' | 'off';

export const DEFAULT_MODELS: Record<Exclude<ProviderId, 'off' | 'chrome'>, string> = {
  publik: 'publik-fast',
  openrouter: 'google/gemini-2.5-flash-lite',
  openai: 'gpt-6-luna',
  anthropic: 'claude-haiku-5-5',
  ollama: 'llava',
};

export interface Settings {
  hideNumbers: boolean;
  massUnit: MassUnit;
  energyUnit: EnergyUnit;
  keepPhotos: boolean;
  reference: { enabled: boolean; kcal: number; protein: number; carbs: number; fat: number };
  ai: {
    provider: ProviderId | null; // null = not chosen yet
    models: Record<string, string>;
    noticeAccepted: Record<string, boolean>;
    ollamaUrl: string;
  };
}

/** UK reference intakes for an adult (Regulation (EU) 1169/2011 Annex XIII, retained in UK law). */
export const UK_REFERENCE_INTAKES = { kcal: 2000, protein: 50, carbs: 260, fat: 70 };

export function defaultSettings(): Settings {
  return {
    hideNumbers: false,
    massUnit: 'g',
    energyUnit: 'kcal',
    keepPhotos: true,
    reference: { enabled: false, ...UK_REFERENCE_INTAKES },
    ai: { provider: null, models: { ...DEFAULT_MODELS }, noticeAccepted: {}, ollamaUrl: 'http://localhost:11434' },
  };
}

/** Merges stored settings over defaults so new fields get sensible values. */
export function mergeSettings(stored: unknown): Settings {
  const d = defaultSettings();
  if (!stored || typeof stored !== 'object') return d;
  const s = stored as Partial<Settings>;
  return {
    hideNumbers: typeof s.hideNumbers === 'boolean' ? s.hideNumbers : d.hideNumbers,
    massUnit: s.massUnit === 'oz' ? 'oz' : 'g',
    energyUnit: s.energyUnit === 'kJ' ? 'kJ' : 'kcal',
    keepPhotos: typeof s.keepPhotos === 'boolean' ? s.keepPhotos : d.keepPhotos,
    reference: cleanReference(s.reference, d.reference),
    ai: {
      provider: s.ai?.provider ?? null,
      models: { ...d.ai.models, ...(s.ai?.models ?? {}) },
      noticeAccepted: { ...(s.ai?.noticeAccepted ?? {}) },
      ollamaUrl: s.ai?.ollamaUrl || d.ai.ollamaUrl,
    },
  };
}

const REF_MAX = { kcal: 10_000, protein: 1_000, carbs: 2_000, fat: 1_000 };

function cleanReference(r: unknown, d: Settings['reference']): Settings['reference'] {
  const o = (r && typeof r === 'object' ? r : {}) as Partial<Settings['reference']>;
  const pick = (k: keyof typeof REF_MAX) => {
    const v = o[k];
    return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= REF_MAX[k] ? v : d[k];
  };
  return { enabled: o.enabled === true, kcal: pick('kcal'), protein: pick('protein'), carbs: pick('carbs'), fat: pick('fat') };
}

export function validReference(k: keyof typeof REF_MAX, v: number | null): v is number {
  return v != null && Number.isFinite(v) && v > 0 && v <= REF_MAX[k];
}

export async function loadSettings(): Promise<Settings> {
  const rec = await get('kv', 'settings');
  return mergeSettings(rec?.value);
}

export async function saveSettings(s: Settings): Promise<void> {
  await put('kv', { key: 'settings', value: s });
}

const KEY_PREFIX = 'ladlelog.key.';

/** API keys live only in this origin's localStorage, one item per provider. */
export const keyStore = {
  get(provider: string): string | null {
    try {
      return localStorage.getItem(KEY_PREFIX + provider);
    } catch {
      return null;
    }
  },
  set(provider: string, key: string): void {
    localStorage.setItem(KEY_PREFIX + provider, key.trim());
  },
  forget(provider: string): void {
    try {
      localStorage.removeItem(KEY_PREFIX + provider);
    } catch {
      /* storage unavailable: nothing stored */
    }
  },
  forgetAll(): void {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('ladlelog.')) localStorage.removeItem(k);
    } catch {
      /* storage unavailable */
    }
  },
};
