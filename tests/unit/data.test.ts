import { beforeEach, describe, expect, it } from 'vitest';
import { all, bulkPut, clearAll, count, del, entriesOn, entriesBetween, get, put, closeDb } from '../../src/lib/db';
import { CSV_HEADER, parseImport, toCsv, toJson } from '../../src/lib/export';
import { defaultSettings, loadSettings, saveSettings } from '../../src/lib/settings';
import { lookupBarcode, parseNutriments, parseProduct, searchFoods, OffError, CACHE_MS } from '../../src/lib/off';
import type { Entry } from '../../src/lib/types';

const entry = (over: Partial<Entry> = {}): Entry => ({
  id: 'e1',
  date: '2026-12-14',
  meal: 'lunch',
  name: 'Soup',
  amount: 300,
  unit: 'g',
  grams: { low: 270, high: 330 },
  nutrients: { kcal: { low: 200, high: 300 }, protein: { low: 8, high: 12 }, carbs: null, fat: null },
  source: 'ai',
  confidence: 'medium',
  offCode: null,
  photoId: null,
  createdAt: 1,
  ...over,
});

beforeEach(async () => {
  await clearAll();
});

describe('IndexedDB stores', () => {
  it('puts, gets, lists and deletes entries by date', async () => {
    await put('entries', entry());
    await put('entries', entry({ id: 'e2', date: '2026-12-13', createdAt: 2 }));
    expect((await get('entries', 'e1'))?.name).toBe('Soup');
    expect((await entriesOn('2026-12-14')).map((e) => e.id)).toEqual(['e1']);
    expect(await entriesBetween('2026-12-01', '2026-12-31')).toHaveLength(2);
    await del('entries', 'e1');
    expect(await count('entries')).toBe(1);
  });

  it('stores notes, custom foods, photos, cache and settings', async () => {
    await put('dayNotes', { date: '2026-12-14', text: 'hi', updatedAt: 1 });
    await put('customFoods', { id: 'c1', name: 'Flapjack', per: { amount: 1, unit: 'serving' }, nutrients: { kcal: 300, protein: null, carbs: null, fat: null }, createdAt: 1 });
    await put('photos', { id: 'p1', blob: new Blob(['x']), createdAt: 1 });
    await put('offCache', { key: 'bc:1', data: { a: 1 }, fetchedAt: 1 });
    const s = { ...defaultSettings(), hideNumbers: true };
    await saveSettings(s);
    expect((await loadSettings()).hideNumbers).toBe(true);
    expect(await count('dayNotes')).toBe(1);
    expect(await count('customFoods')).toBe(1);
    expect(await count('photos')).toBe(1);
    await clearAll();
    for (const st of ['entries', 'dayNotes', 'customFoods', 'photos', 'offCache', 'kv'] as const) expect(await count(st)).toBe(0);
  });

  it('bulk writes in one transaction and reconnects after close', async () => {
    await bulkPut('entries', [entry(), entry({ id: 'e2' }), entry({ id: 'e3' })]);
    await closeDb();
    expect(await all('entries')).toHaveLength(3);
  });
});

describe('export and import', () => {
  it('writes CSV with a header, ranges and formula-safe cells', () => {
    const csv = toCsv([entry({ name: '=HYPERLINK("x")' }), entry({ id: 'e2', meal: 'breakfast', name: 'Toast, buttered' })], [{ date: '2026-12-14', text: 'Busy day', updatedAt: 1 }]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe(CSV_HEADER.join(','));
    expect(lines[1]).toContain('breakfast');
    expect(lines[1]).toContain('"Toast, buttered"');
    expect(lines[2]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines[2]).toContain('200,300');
    expect(lines[2]).toContain('Busy day');
  });

  it('round-trips JSON without AI settings or keys', () => {
    const json = toJson({ entries: [entry()], dayNotes: [], customFoods: [], settings: defaultSettings() });
    expect(JSON.parse(json).settings.ai).toBeUndefined();
    expect(json).not.toMatch(/key|sk-/i);
    const back = parseImport(json);
    expect(back.entries).toHaveLength(1);
    expect(back.entries[0]!.photoId).toBeNull();
    expect(back.skipped).toBe(0);
  });

  it('skips invalid records and rejects other files', () => {
    const json = JSON.stringify({ format: 'ladlelog-export', version: 1, entries: [entry(), { id: 'bad' }, entry({ id: 'x', date: '2026-02-31' })], dayNotes: [{ date: 'nope' }], customFoods: [] });
    const back = parseImport(json);
    expect(back.entries).toHaveLength(1);
    expect(back.skipped).toBe(3);
    expect(() => parseImport('not json')).toThrow(/not valid JSON/);
    expect(() => parseImport('{"format":"other"}')).toThrow(/not a Ladlelog export/);
    expect(() => parseImport('{"format":"ladlelog-export","version":99}')).toThrow(/newer version/);
  });
});

function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { f, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('Open Food Facts', () => {
  it('parses nutriments and converts kJ when kcal is missing', () => {
    expect(parseNutriments({ 'energy-kcal_100g': 450, proteins_100g: '5' })).toEqual({ kcal: 450, protein: 5, carbs: null, fat: null });
    expect(parseNutriments({ 'energy-kj_100g': 418.4 }).kcal).toBeCloseTo(100);
    expect(parseNutriments(null)).toEqual({ kcal: null, protein: null, carbs: null, fat: null });
  });

  it('parses products with brand arrays from search', () => {
    const p = parseProduct({ code: '1', product_name: 'Beans', brands: ['xx:heinz'], serving_quantity: 150, serving_size: '150g', nutriments: {} })!;
    expect(p.brand).toBe('heinz');
    expect(p.servingGrams).toBe(150);
    expect(p.url).toBe('https://world.openfoodfacts.org/product/1');
  });

  it('looks up a barcode with the product API, sends an app identifier and caches the result', async () => {
    const { f, calls } = fakeFetch(() => json({ product: { code: '5000159407236', product_name: 'Mars', brands: 'Mars', nutriments: { 'energy-kcal_100g': 450 } }, status: 1 }));
    const r = await lookupBarcode('5000159407236', f, 1000);
    expect(r.name).toBe('Mars');
    expect(calls[0]!.url).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/5000159407236\.json\?fields=/);
    expect((calls[0]!.init!.headers as Record<string, string>)['X-User-Agent']).toMatch(/^Ladlelog\//);
    await lookupBarcode('5000159407236', f, 2000);
    expect(calls).toHaveLength(1); // cached
    await lookupBarcode('5000159407236', f, 1000 + CACHE_MS + 1);
    expect(calls).toHaveLength(2); // expired
  });

  it('reports not found, rate limits and network failures', async () => {
    await expect(lookupBarcode('123', fakeFetch(() => json({ status: 0, status_verbose: 'product not found' })).f)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(lookupBarcode('124', fakeFetch(() => new Response('', { status: 429 })).f)).rejects.toMatchObject({ kind: 'rate_limited' });
    await expect(
      lookupBarcode(
        '125',
        fakeFetch(() => {
          throw new TypeError('offline');
        }).f,
      ),
    ).rejects.toBeInstanceOf(OffError);
  });

  it('searches search-a-licious and caches by normalised query', async () => {
    const { f, calls } = fakeFetch(() => json({ hits: [{ code: '1', product_name: 'Beans', brands: ['heinz'], nutriments: { 'energy-kcal_100g': 85 } }, { code: '2' }] }));
    const list = await searchFoods('  Baked   Beans ', f, 1);
    expect(list).toHaveLength(2);
    expect(calls[0]!.url).toContain('https://search.openfoodfacts.org/search?q=Baked%20Beans');
    await searchFoods('baked beans', f, 2);
    expect(calls).toHaveLength(1);
    expect(await searchFoods('a', f)).toEqual([]);
  });
});
