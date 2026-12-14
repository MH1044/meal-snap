import { describe, expect, it } from 'vitest';
import { cleanBarcode, isValidGtin } from '../../src/lib/barcode';
import { addDays, friendlyDate, isValidIsoDate, lastSevenDays } from '../../src/lib/dates';
import { fitWithin } from '../../src/lib/image';
import { type Candidate, blankManual, defaultMeal, fromAi, fromCustom, fromFood, gramsFor, nutrientsFor, overrideEntry, replaceWithFood, rescaleEntry, toCustomFood, toEntry, withTypedValues } from '../../src/lib/items';
import { parseEstimate } from '../../src/lib/ai/prompt';
import type { FoodRecord } from '../../src/lib/types';
import { mergeSettings, defaultSettings } from '../../src/lib/settings';
import { summariseWeek } from '../../src/app/views/Week';

describe('barcodes', () => {
  it('validates GTIN check digits', () => {
    expect(isValidGtin('5000159407236')).toBe(true); // EAN-13
    expect(isValidGtin('5000159407237')).toBe(false);
    expect(isValidGtin('96385074')).toBe(true); // EAN-8
    expect(isValidGtin('036000291452')).toBe(true); // UPC-A
    expect(isValidGtin('12345')).toBe(false);
    expect(isValidGtin('abcdefghijklm')).toBe(false);
  });
  it('cleans spaces and dashes', () => {
    expect(cleanBarcode(' 5000 1594-07236 ')).toBe('5000159407236');
  });
});

describe('dates', () => {
  it('adds days across month ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('validates dates', () => {
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-12-14')).toBe(true);
    expect(isValidIsoDate('x')).toBe(false);
  });
  it('names nearby days', () => {
    expect(friendlyDate('2026-12-14', '2026-12-14')).toBe('Today');
    expect(friendlyDate('2026-12-13', '2026-12-14')).toBe('Yesterday');
  });
  it('lists seven days oldest first', () => {
    expect(lastSevenDays('2026-12-14')).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
  });
});

describe('image sizing', () => {
  it('fits the longest edge within 768 without upscaling', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 768, height: 576 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 576, height: 768 });
    expect(fitWithin(400, 300)).toEqual({ width: 400, height: 300 });
    expect(() => fitWithin(0, 10)).toThrow();
  });
});

const beans: FoodRecord = {
  code: '5000157024671',
  name: 'Baked beans',
  brand: 'Heinz',
  per100: { kcal: 78, protein: 4.7, carbs: 12.5, fat: 0.2 },
  servingGrams: 207,
  servingLabel: '1/2 can (207g)',
  url: 'https://world.openfoodfacts.org/product/5000157024671',
};

describe('candidates', () => {
  it('uses the label serving by default for database foods', () => {
    const c = fromFood(beans, 'barcode');
    expect(c.unit).toBe('serving');
    expect(c.certainty).toBe('weighed');
    const g = gramsFor(c)!;
    expect(g.low).toBeCloseTo(186.3);
    expect(g.high).toBeCloseTo(227.7);
    const n = nutrientsFor(c);
    expect(n.kcal!.low).toBeCloseTo(145.3, 0);
    expect(n.kcal!.high).toBeCloseTo(177.6, 0);
  });

  it('scales with grams and widens for guesses', () => {
    const c = { ...fromFood(beans, 'search'), amount: 100, unit: 'g' as const, certainty: 'estimated' as const };
    const n = nutrientsFor(c);
    expect(n.kcal!.low).toBeCloseTo(58.5);
    expect(n.kcal!.high).toBeCloseTo(97.5);
  });

  it('turns AI items into editable candidates that scale with amount', () => {
    const [item] = parseEstimate('{"items":[{"name":"Soup","portion":"1 bowl","grams_low":250,"grams_high":350,"kcal_low":200,"kcal_high":300,"protein_g":10,"carbs_g":30,"fat_g":8,"confidence":"medium","search_term":"lentil soup"}]}');
    const c = fromAi(item!);
    expect(c.amount).toBe(300);
    expect(c.source).toBe('ai');
    const n1 = nutrientsFor(c);
    expect(n1.kcal).toEqual({ low: 200, high: 300 });
    const n2 = nutrientsFor({ ...c, amount: 150 });
    expect(n2.kcal).toEqual({ low: 100, high: 150 });
  });

  it('replaces an AI estimate with database values, keeping the weight', () => {
    const [item] = parseEstimate('{"items":[{"name":"Beans","grams_low":180,"grams_high":220,"kcal_low":100,"kcal_high":200,"confidence":"low"}]}');
    const c = replaceWithFood(fromAi(item!), beans);
    expect(c.amount).toBe(200);
    expect(c.unit).toBe('g');
    expect(c.source).toBe('ai');
    expect(c.basis.kind).toBe('per100');
  });

  it('handles typed manual values and saving as a custom food', () => {
    let c: Candidate = { ...blankManual(), name: 'Flapjack', amount: 1, unit: 'serving', certainty: 'weighed' };
    expect(nutrientsFor(c).kcal).toBeNull();
    c = withTypedValues(c, { kcal: 300, protein: 4, carbs: null, fat: null });
    expect(nutrientsFor(c).kcal!.low).toBeCloseTo(270);
    const custom = toCustomFood(c, 'id1', 1);
    expect(custom.nutrients.kcal).toBe(300);
    expect(custom.per).toEqual({ amount: 1, unit: 'serving' });
    const again = fromCustom(custom);
    expect(nutrientsFor({ ...again, amount: 2 }).kcal!.low).toBeCloseTo(540);
  });

  it('builds entries and rescales them', () => {
    const e = toEntry(fromFood(beans, 'barcode'), '2026-12-14', 'lunch', 'e1', null, 5);
    expect(e.name).toBe('Baked beans (Heinz)');
    expect(e.meal).toBe('lunch');
    const half = rescaleEntry(e, 0.5);
    expect(half.nutrients.kcal!.low).toBeCloseTo(e.nutrients.kcal!.low / 2);
    const o = overrideEntry(e, { kcal: 160, protein: null, carbs: null, fat: null }, 'weighed');
    expect(o.nutrients.kcal!.low).toBeCloseTo(144);
    expect(o.nutrients.protein).toEqual(e.nutrients.protein);
  });

  it('picks a meal from the time of day', () => {
    expect(defaultMeal(new Date(2026, 0, 1, 8))).toBe('breakfast');
    expect(defaultMeal(new Date(2026, 0, 1, 12))).toBe('lunch');
    expect(defaultMeal(new Date(2026, 0, 1, 19))).toBe('dinner');
    expect(defaultMeal(new Date(2026, 0, 1, 16))).toBe('snacks');
  });
});

describe('AI reply parsing', () => {
  it('reads fenced JSON with prose around it', () => {
    const items = parseEstimate('Here you go:\n```json\n{"items":[{"name":"Apple","grams_low":150,"grams_high":180,"kcal_low":75,"kcal_high":90,"confidence":"high"}]}\n```');
    expect(items).toHaveLength(1);
    expect(items[0]!.confidence).toBe('high');
    // widened to at least ±20% around the midpoint
    expect(items[0]!.kcal!.low).toBeLessThanOrEqual(66);
  });
  it('rejects junk', () => {
    expect(() => parseEstimate('I cannot see any food')).toThrow(/could not be read/);
    expect(() => parseEstimate('{"foods":[]}')).toThrow();
  });
  it('drops items without names, clamps silly numbers and defaults confidence to low', () => {
    const items = parseEstimate('{"items":[{"portion":"x"},{"name":"Cake","kcal_low":-5,"kcal_high":99999,"grams_low":"120g","confidence":"certain"}]}');
    expect(items).toHaveLength(1);
    expect(items[0]!.kcal).toBeNull();
    expect(items[0]!.grams!.low).toBeLessThanOrEqual(96);
    expect(items[0]!.confidence).toBe('low');
  });
  it('returns an empty list when there is no food', () => {
    expect(parseEstimate('{"items":[]}')).toEqual([]);
  });
});

describe('settings', () => {
  it('defaults keep reference values off and AI unchosen', () => {
    const s = defaultSettings();
    expect(s.reference.enabled).toBe(false);
    expect(s.ai.provider).toBeNull();
    expect(s.hideNumbers).toBe(false);
  });
  it('merges stored values over defaults safely', () => {
    const s = mergeSettings({ hideNumbers: true, massUnit: 'stone', ai: { provider: 'openai', models: { openai: 'x' } } });
    expect(s.hideNumbers).toBe(true);
    expect(s.massUnit).toBe('g');
    expect(s.ai.models.openai).toBe('x');
    expect(s.ai.models.openrouter).toBeTruthy();
  });
});

describe('week summary', () => {
  it('summarises entries per day', () => {
    const e = toEntry(fromFood(beans, 'barcode'), '2026-12-10', 'lunch', 'a', null);
    const days = summariseWeek(lastSevenDays('2026-12-14'), [e, { ...e, id: 'b', meal: 'dinner' }]);
    const d = days.find((x) => x.date === '2026-12-10')!;
    expect(d.count).toBe(2);
    expect(d.meals).toBe(2);
    expect(days.filter((x) => x.count === 0)).toHaveLength(6);
  });
});
