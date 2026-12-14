import { describe, expect, it } from 'vitest';
import { parseImport } from '../../src/lib/export';
import { blankManual, candidateProblem, fromAi, gramsFor, nutrientsFor, setAmount, withTypedValues } from '../../src/lib/items';
import { parseEstimate } from '../../src/lib/ai/prompt';
import { mergeSettings, validReference } from '../../src/lib/settings';
import { friendlyDate } from '../../src/lib/dates';

const good = { id: 'a', date: '2026-12-14', meal: 'lunch', name: 'Soup', amount: 1, unit: 'serving', grams: null, nutrients: { kcal: { low: 100, high: 150 }, protein: null, carbs: null, fat: null }, source: 'manual', confidence: null, offCode: null, photoId: null, createdAt: 1 };

describe('import rejects impossible values', () => {
  it('skips huge, negative, inverted, empty-name and zero-amount entries and bad saved foods', () => {
    const file = {
      format: 'ladlelog-export',
      version: 1,
      entries: [
        good,
        { ...good, id: 'b', amount: 1e300 },
        { ...good, id: 'c', nutrients: { ...good.nutrients, kcal: { low: 1e300, high: 1e308 } } },
        { ...good, id: 'd', nutrients: { ...good.nutrients, kcal: { low: -5, high: 10 } } },
        { ...good, id: 'e', nutrients: { ...good.nutrients, kcal: { low: 20, high: 10 } } },
        { ...good, id: 'f', name: '   ' },
        { ...good, id: 'g', amount: 0 },
      ],
      dayNotes: [],
      customFoods: [
        { id: 'c1', name: 'ok', per: { amount: 1, unit: 'serving' }, nutrients: { kcal: 10, protein: null, carbs: null, fat: null }, createdAt: 1 },
        { id: 'c2', name: 'x'.repeat(5000), per: { amount: 1, unit: 'serving' }, nutrients: { kcal: 10, protein: null, carbs: null, fat: null }, createdAt: 1 },
        { id: 'c3', name: 'neg', per: { amount: -10, unit: 'parsec' }, nutrients: { kcal: -5, protein: null, carbs: null, fat: null }, createdAt: 1 },
      ],
    };
    const r = parseImport(JSON.stringify(file));
    expect(r.entries.map((e) => e.id)).toEqual(['a']);
    expect(r.customFoods.map((c) => c.id)).toEqual(['c1']);
    expect(r.skipped).toBe(8);
  });
});

describe('reference values', () => {
  it('only accepts positive, sensible numbers', () => {
    expect(validReference('kcal', -100)).toBe(false);
    expect(validReference('kcal', 0)).toBe(false);
    expect(validReference('kcal', 1800)).toBe(true);
    const s = mergeSettings({ reference: { enabled: true, kcal: 'abc', fat: -1, protein: 60 } });
    expect(s.reference).toEqual({ enabled: true, kcal: 2000, protein: 60, carbs: 260, fat: 70 });
  });
});

describe('typed values follow the amount', () => {
  it('keeps typed energy for the new amount instead of rescaling, and allows changing unit', () => {
    let c = withTypedValues({ ...blankManual(), name: 'Rice', amount: 200, unit: 'g' }, { kcal: 260, protein: null, carbs: null, fat: null });
    c = setAmount(c, 400);
    expect(c.basis.kind === 'perAmount' && c.basis.values.kcal).toBe(260);
    expect(nutrientsFor(c).kcal!.low).toBeCloseTo(195);
    c = setAmount(c, 1, 'serving');
    expect(nutrientsFor(c).kcal!.low).toBeCloseTo(195);
  });
  it('reports problems with names, amounts and values', () => {
    expect(candidateProblem({ ...blankManual(), name: '' })).toMatch(/name/);
    expect(candidateProblem({ ...blankManual(), name: 'x', amount: 1e9 })).toMatch(/amount/);
    expect(candidateProblem(withTypedValues({ ...blankManual(), name: 'x' }, { kcal: -200, protein: null, carbs: null, fat: null }))).toMatch(/between 0/);
    expect(candidateProblem(withTypedValues({ ...blankManual(), name: 'x' }, { kcal: 1e12, protein: null, carbs: null, fat: null }))).toMatch(/between 0/);
    expect(candidateProblem({ ...blankManual(), name: 'x' })).toBeNull();
  });
});

describe('AI gram ranges', () => {
  it('keeps the model range (100–200 g) rather than narrowing it', () => {
    const [item] = parseEstimate('{"items":[{"name":"Rice","grams_low":100,"grams_high":200,"kcal_low":130,"kcal_high":260}]}');
    const c = fromAi(item!);
    expect(gramsFor(c)).toEqual({ low: 100, high: 200 });
  });
  it('ignores negative or wordy gram strings and zero ranges', () => {
    const [a, b] = parseEstimate('{"items":[{"name":"A","grams_low":"-50","grams_high":"lots"},{"name":"B","grams_low":0,"grams_high":0}]}');
    expect(a!.grams).toBeNull();
    expect(b!.grams).toBeNull();
    expect(fromAi(a!).unit).toBe('serving');
  });
});

describe('dates show the year when it is not this year', () => {
  it('adds the year', () => {
    expect(friendlyDate('2027-01-01', '2026-12-14')).toBe('Friday 1 January 2027');
    expect(friendlyDate('2026-12-01', '2026-12-14')).toBe('Tuesday 1 December');
  });
});
