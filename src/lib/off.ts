import { get, put } from './db';
import { KJ_PER_KCAL } from './range';
import type { FoodRecord, Nutrients } from './types';

/**
 * Open Food Facts client.
 * Data: Open Database Licence (ODbL); attribution "Open Food Facts" with a link is shown wherever data appears.
 * Limits from OFF docs: 15 product reads/min/IP and 10 searches/min/IP, so search runs only on submit
 * and every result is cached locally for 30 days.
 */
export const OFF_PRODUCT_BASE = 'https://world.openfoodfacts.org';
export const OFF_SEARCH_BASE = 'https://search.openfoodfacts.org';
export const CACHE_MS = 30 * 24 * 60 * 60 * 1000;
const APP_UA = 'Ladlelog/1.0 (https://github.com/MH1044/meal-snap)';
const FIELDS = 'code,product_name,product_name_en,generic_name,brands,nutriments,serving_size,serving_quantity';

type Fetch = typeof fetch;

export class OffError extends Error {
  constructor(
    message: string,
    readonly kind: 'not_found' | 'network' | 'rate_limited' | 'bad_response',
  ) {
    super(message);
  }
}

function numOrNull(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

/** Reads per-100 g nutrients, converting kJ to kcal when only kJ is present. */
export function parseNutriments(n: Record<string, unknown> | undefined | null): Nutrients<number> {
  const src = n ?? {};
  let kcal = numOrNull(src['energy-kcal_100g']);
  if (kcal == null) {
    const kj = numOrNull(src['energy-kj_100g']) ?? (src['energy_unit'] === 'kJ' || src['energy_unit'] == null ? numOrNull(src['energy_100g']) : null);
    if (kj != null) kcal = Math.round((kj / KJ_PER_KCAL) * 10) / 10;
  }
  return {
    kcal,
    protein: numOrNull(src['proteins_100g']),
    carbs: numOrNull(src['carbohydrates_100g']),
    fat: numOrNull(src['fat_100g']),
  };
}

function firstBrand(b: unknown): string | null {
  if (Array.isArray(b)) {
    const s = b.find((x) => typeof x === 'string');
    return s ? String(s).replace(/^[a-z]{2}:/, '').replace(/-/g, ' ') : null;
  }
  if (typeof b === 'string' && b.trim()) return b.split(',')[0]!.trim();
  return null;
}

export function parseProduct(p: Record<string, unknown>, fallbackCode: string | null = null): FoodRecord | null {
  const name = [p['product_name'], p['product_name_en'], p['generic_name']].find((x) => typeof x === 'string' && x.trim()) as string | undefined;
  const code = typeof p['code'] === 'string' ? (p['code'] as string) : fallbackCode;
  if (!name && !code) return null;
  const per100 = parseNutriments(p['nutriments'] as Record<string, unknown> | undefined);
  const servingGrams = numOrNull(p['serving_quantity']);
  return {
    code,
    name: (name ?? `Product ${code}`).trim(),
    brand: firstBrand(p['brands']),
    per100,
    servingGrams: servingGrams && servingGrams > 0 ? servingGrams : null,
    servingLabel: typeof p['serving_size'] === 'string' ? (p['serving_size'] as string) : null,
    url: code ? `${OFF_PRODUCT_BASE}/product/${encodeURIComponent(code)}` : null,
  };
}

async function cached<T>(key: string, now: number): Promise<T | undefined> {
  try {
    const hit = await get('offCache', key);
    if (hit && now - hit.fetchedAt < CACHE_MS) return hit.data as T;
  } catch {
    /* cache is best effort */
  }
  return undefined;
}

async function remember(key: string, data: unknown, now: number) {
  try {
    await put('offCache', { key, data, fetchedAt: now });
  } catch {
    /* cache is best effort */
  }
}

async function getJson(url: string, f: Fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await f(url, { headers: { Accept: 'application/json', 'X-User-Agent': APP_UA } });
  } catch {
    throw new OffError('Could not reach Open Food Facts. Check your connection.', 'network');
  }
  if (res.status === 429) throw new OffError('Open Food Facts is busy. Wait a minute and try again.', 'rate_limited');
  if (res.status === 404) return { status: 'failure', result: { id: 'product_not_found' } };
  if (!res.ok) throw new OffError(`Open Food Facts returned an error (${res.status}).`, 'bad_response');
  try {
    return await res.json();
  } catch {
    throw new OffError('Open Food Facts sent an unreadable reply.', 'bad_response');
  }
}

export async function lookupBarcode(code: string, f: Fetch = fetch, now = Date.now()): Promise<FoodRecord> {
  const key = `bc:${code}`;
  const hit = await cached<FoodRecord | null>(key, now);
  if (hit) return hit;
  // The v2 product endpoint is used because it answers unknown barcodes with HTTP 200 and
  // `status: 0`; v3 answers with HTTP 404, which browsers report as a console error.
  const data = (await getJson(`${OFF_PRODUCT_BASE}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, f)) as {
    product?: Record<string, unknown>;
    status?: number | string;
  };
  const found = data.status === 1 || data.status === 'success' || (data.status == null && !!data.product);
  const rec = found && data.product ? parseProduct(data.product, code) : null;
  if (!rec) throw new OffError('That barcode is not in Open Food Facts yet. You can enter it manually.', 'not_found');
  await remember(key, rec, now);
  return rec;
}

export async function searchFoods(query: string, f: Fetch = fetch, now = Date.now()): Promise<FoodRecord[]> {
  const q = query.trim().replace(/\s+/g, ' ');
  if (q.length < 2) return [];
  const key = `q:${q.toLowerCase()}`;
  const hit = await cached<FoodRecord[]>(key, now);
  if (hit) return hit;
  const url = `${OFF_SEARCH_BASE}/search?q=${encodeURIComponent(q)}&page_size=20&langs=en&fields=${FIELDS}`;
  const data = (await getJson(url, f)) as { hits?: Record<string, unknown>[] };
  const list = (data.hits ?? []).map((h) => parseProduct(h)).filter((x): x is FoodRecord => !!x && !!x.name);
  await remember(key, list, now);
  return list;
}
