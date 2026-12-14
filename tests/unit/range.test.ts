import { describe, expect, it } from 'vitest';
import { addRanges, around, displayRange, formatRange, nutrientsFromExact, nutrientsFromPer100, range, scaleRange, sumNutrients, widen } from '../../src/lib/range';

const units = { energy: 'kcal' as const, mass: 'g' as const };

describe('range maths', () => {
  it('orders and clamps ranges', () => {
    expect(range(10, 5)).toEqual({ low: 5, high: 10 });
    expect(range(-3, 4)).toEqual({ low: 0, high: 4 });
    expect(range(NaN, 4)).toEqual({ low: 0, high: 4 });
  });

  it('builds symmetric uncertainty', () => {
    const r = around(200, 0.1);
    expect(r.low).toBeCloseTo(180);
    expect(r.high).toBeCloseTo(220);
  });

  it('widens narrow ranges to a minimum uncertainty but keeps wide ones', () => {
    const narrow = widen({ low: 100, high: 100 }, 0.2);
    expect(narrow.low).toBeCloseTo(80);
    expect(narrow.high).toBeCloseTo(120);
    expect(widen({ low: 50, high: 200 }, 0.2)).toEqual({ low: 50, high: 200 });
  });

  it('adds ranges and treats null as unknown', () => {
    expect(addRanges({ low: 1, high: 2 }, { low: 3, high: 4 })).toEqual({ low: 4, high: 6 });
    expect(addRanges(null, { low: 3, high: 4 })).toEqual({ low: 3, high: 4 });
    expect(addRanges(null, null)).toBeNull();
  });

  it('sums nutrients across entries', () => {
    const total = sumNutrients([
      { kcal: { low: 100, high: 150 }, protein: null, carbs: { low: 10, high: 12 }, fat: null },
      { kcal: { low: 200, high: 260 }, protein: { low: 5, high: 6 }, carbs: null, fat: null },
    ]);
    expect(total.kcal).toEqual({ low: 300, high: 410 });
    expect(total.protein).toEqual({ low: 5, high: 6 });
    expect(total.carbs).toEqual({ low: 10, high: 12 });
    expect(total.fat).toBeNull();
  });

  it('scales per-100 g values by a gram range and keeps unknowns null', () => {
    const n = nutrientsFromPer100({ kcal: 85, protein: 5.4, carbs: null, fat: 0.2 }, { low: 135, high: 165 });
    expect(n.kcal!.low).toBeCloseTo(114.75);
    expect(n.kcal!.high).toBeCloseTo(140.25);
    expect(n.carbs).toBeNull();
  });

  it('scales exact values with uncertainty', () => {
    const n = nutrientsFromExact({ kcal: 100, protein: null, carbs: null, fat: null }, 2, 0.1);
    expect(n.kcal!.low).toBeCloseTo(180);
    expect(n.kcal!.high).toBeCloseTo(220);
  });

  it('scaleRange multiplies both ends', () => {
    expect(scaleRange({ low: 10, high: 20 }, 1.5)).toEqual({ low: 15, high: 30 });
  });
});

describe('display without false precision', () => {
  it('rounds energy to the nearest 10 kcal', () => {
    expect(displayRange({ low: 453, high: 557 }, 'kcal', units)).toEqual([450, 560]);
    expect(formatRange({ low: 453, high: 557 }, 'kcal', units)).toBe('450–560 kcal');
  });

  it('says "about" when both ends round together', () => {
    expect(formatRange({ low: 101, high: 104 }, 'kcal', units)).toBe('about 100 kcal');
  });

  it('converts to kJ rounded to 50', () => {
    expect(formatRange({ low: 100, high: 120 }, 'kcal', { energy: 'kJ', mass: 'g' })).toBe('400–500 kJ');
  });

  it('keeps macros in grams even when portions use ounces', () => {
    expect(formatRange({ low: 10.4, high: 12.6 }, 'protein', { energy: 'kcal', mass: 'oz' })).toBe('10–13 g');
    expect(formatRange({ low: 100, high: 120 }, 'grams', { energy: 'kcal', mass: 'oz' })).toBe('3.5–4 oz');
  });

  it('shows unknown for null', () => {
    expect(formatRange(null, 'kcal', units)).toBe('unknown');
  });
});
