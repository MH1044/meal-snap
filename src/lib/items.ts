import type { AiItem } from './ai/prompt';
import { ESTIMATED_UNCERTAINTY, WEIGHED_UNCERTAINTY, around, emptyNutrients, nutrientsFromExact, nutrientsFromPer100, range, scaleRange } from './range';
import type { Confidence, CustomFood, Entry, FoodRecord, Meal, Nutrients, Range, Source, Unit } from './types';
import { NUTRIENT_KEYS } from './types';

/** How nutrients for a candidate are worked out from its amount. */
export type Basis =
  | { kind: 'per100'; per100: Nutrients<number>; servingGrams: number | null }
  | { kind: 'perAmount'; amount: number; unit: Unit; values: Nutrients<number> }
  | { kind: 'scaled'; amount: number; nutrients: Nutrients; grams: Range | null }
  | { kind: 'none' };

export type Certainty = 'weighed' | 'estimated';

export interface Candidate {
  key: string;
  name: string;
  amount: number;
  unit: Unit;
  certainty: Certainty;
  basis: Basis;
  source: Source;
  confidence: Confidence | null;
  offCode: string | null;
  offUrl: string | null;
  portionNote: string;
  searchTerm: string;
  saveAsCustom: boolean;
}

let seq = 0;
const key = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;

export function uncertaintyFor(c: Certainty): number {
  return c === 'weighed' ? WEIGHED_UNCERTAINTY : ESTIMATED_UNCERTAINTY;
}

/** Portion weight in grams (ml treated as g) for a candidate, or null if unknown. */
export function gramsFor(c: Pick<Candidate, 'amount' | 'unit' | 'certainty' | 'basis'>): Range | null {
  if (!(c.amount > 0)) return null;
  const u = uncertaintyFor(c.certainty);
  // AI estimates keep the model's own gram range (already widened), scaled to the chosen amount.
  if (c.basis.kind === 'scaled' && c.basis.grams && c.basis.amount > 0) return scaleRange(c.basis.grams, c.amount / c.basis.amount);
  if (c.unit === 'g' || c.unit === 'ml') return around(c.amount, u);
  if (c.basis.kind === 'per100' && c.basis.servingGrams) return around(c.amount * c.basis.servingGrams, u);
  return null;
}

export function nutrientsFor(c: Candidate): Nutrients {
  if (!(c.amount > 0)) return emptyNutrients();
  const u = uncertaintyFor(c.certainty);
  const b = c.basis;
  switch (b.kind) {
    case 'per100': {
      const g = gramsFor(c);
      return g ? nutrientsFromPer100(b.per100, g) : emptyNutrients();
    }
    case 'perAmount':
      return b.amount > 0 && b.unit === c.unit ? nutrientsFromExact(b.values, c.amount / b.amount, u) : emptyNutrients();
    case 'scaled': {
      const f = b.amount > 0 ? c.amount / b.amount : 1;
      const out = emptyNutrients();
      for (const k of NUTRIENT_KEYS) out[k] = b.nutrients[k] ? scaleRange(b.nutrients[k]!, f) : null;
      return out;
    }
    case 'none':
      return emptyNutrients();
  }
}

export function fromAi(item: AiItem): Candidate {
  const mid = item.grams ? Math.round((item.grams.low + item.grams.high) / 2) : 0;
  return {
    key: key(),
    name: item.name,
    amount: mid > 0 ? mid : 1,
    unit: mid > 0 ? 'g' : 'serving',
    certainty: 'estimated',
    basis: {
      kind: 'scaled',
      amount: mid > 0 ? mid : 1,
      grams: item.grams,
      nutrients: { kcal: item.kcal, protein: item.protein, carbs: item.carbs, fat: item.fat },
    },
    source: 'ai',
    confidence: item.confidence,
    offCode: null,
    offUrl: null,
    portionNote: item.portion,
    searchTerm: item.searchTerm,
    saveAsCustom: false,
  };
}

export function fromFood(food: FoodRecord, source: 'barcode' | 'search', keep?: Partial<Candidate>): Candidate {
  const useServing = !!food.servingGrams && !keep?.amount;
  return {
    key: keep?.key ?? key(),
    name: [food.name, food.brand ? `(${food.brand})` : ''].filter(Boolean).join(' '),
    amount: keep?.amount ?? (useServing ? 1 : 100),
    unit: keep?.unit ?? (useServing ? 'serving' : 'g'),
    certainty: keep?.certainty ?? (useServing ? 'weighed' : 'estimated'),
    basis: { kind: 'per100', per100: food.per100, servingGrams: food.servingGrams },
    source,
    confidence: null,
    offCode: food.code,
    offUrl: food.url,
    portionNote: food.servingLabel ? `Label serving: ${food.servingLabel}` : '',
    searchTerm: food.name,
    saveAsCustom: false,
  };
}

export function fromCustom(f: CustomFood): Candidate {
  return {
    key: key(),
    name: f.name,
    amount: f.per.amount,
    unit: f.per.unit,
    certainty: 'weighed',
    basis: { kind: 'perAmount', amount: f.per.amount, unit: f.per.unit, values: f.nutrients },
    source: 'custom',
    confidence: null,
    offCode: null,
    offUrl: null,
    portionNote: '',
    searchTerm: f.name,
    saveAsCustom: false,
  };
}

export function blankManual(): Candidate {
  return {
    key: key(),
    name: '',
    amount: 1,
    unit: 'serving',
    certainty: 'estimated',
    basis: { kind: 'none' },
    source: 'manual',
    confidence: null,
    offCode: null,
    offUrl: null,
    portionNote: '',
    searchTerm: '',
    saveAsCustom: false,
  };
}

/** Sets exact typed values for the current amount (manual entry or override). */
export function withTypedValues(c: Candidate, values: Nutrients<number>): Candidate {
  const any = NUTRIENT_KEYS.some((k) => values[k] != null);
  return { ...c, basis: any ? { kind: 'perAmount', amount: c.amount, unit: c.unit, values } : { kind: 'none' } };
}

/**
 * Changes amount or unit. Typed-in values are "for this amount", so they follow the amount
 * instead of being rescaled; everything else rescales.
 */
export function setAmount(c: Candidate, amount: number, unit: Unit = c.unit): Candidate {
  if (c.source === 'manual' && c.basis.kind === 'perAmount') return { ...c, amount, unit, basis: { ...c.basis, amount, unit } };
  return { ...c, amount, unit };
}

export const LIMITS = { amount: 100_000, kcal: 50_000, macro: 5_000, grams: 100_000 } as const;

/** Why a candidate cannot be saved yet, or null if it can. */
export function candidateProblem(c: Candidate): string | null {
  if (!c.name.trim()) return 'Each food needs a name.';
  if (!(c.amount > 0) || c.amount > LIMITS.amount) return `Enter an amount between 0 and ${LIMITS.amount.toLocaleString('en-GB')}.`;
  if (c.basis.kind === 'perAmount') {
    for (const k of NUTRIENT_KEYS) {
      const v = c.basis.values[k];
      if (v == null) continue;
      const max = k === 'kcal' ? LIMITS.kcal : LIMITS.macro;
      if (!(v >= 0) || v > max) return `Energy and nutrients must be between 0 and ${max.toLocaleString('en-GB')}.`;
    }
  }
  return null;
}

/** Replaces an AI estimate with database values, keeping the estimated weight. */
export function replaceWithFood(c: Candidate, food: FoodRecord): Candidate {
  const g = gramsFor(c);
  const grams = g ? Math.round((g.low + g.high) / 2) : 100;
  return { ...fromFood(food, 'search', { key: c.key, amount: grams, unit: 'g', certainty: 'estimated' }), source: c.source === 'ai' ? 'ai' : 'search', confidence: c.confidence };
}

export function toEntry(c: Candidate, date: string, meal: Meal, id: string, photoId: string | null, now = Date.now()): Entry {
  return {
    id,
    date,
    meal,
    name: c.name.trim().slice(0, 200) || 'Food',
    amount: c.amount,
    unit: c.unit,
    grams: gramsFor(c),
    nutrients: nutrientsFor(c),
    source: c.source,
    confidence: c.confidence,
    offCode: c.offCode,
    photoId,
    createdAt: now,
  };
}

/** Custom food from a candidate: exact values at its current amount (midpoints of ranges). */
export function toCustomFood(c: Candidate, id: string, now = Date.now()): CustomFood {
  const n = nutrientsFor({ ...c, certainty: 'weighed' });
  const values: Nutrients<number> = { kcal: null, protein: null, carbs: null, fat: null };
  for (const k of NUTRIENT_KEYS) {
    const r = n[k];
    values[k] = r ? Math.round(((r.low + r.high) / 2) * 10) / 10 : null;
  }
  return { id, name: c.name.trim().slice(0, 200) || 'Food', per: { amount: c.amount, unit: c.unit }, nutrients: values, createdAt: now };
}

/** Edit an existing entry's amount: ranges scale linearly. */
export function rescaleEntry(e: Entry, amount: number): Entry {
  if (!(amount > 0) || !(e.amount > 0)) return e;
  const f = amount / e.amount;
  const nutrients = emptyNutrients();
  for (const k of NUTRIENT_KEYS) nutrients[k] = e.nutrients[k] ? scaleRange(e.nutrients[k]!, f) : null;
  return { ...e, amount, grams: e.grams ? scaleRange(e.grams, f) : null, nutrients };
}

/** Replace an entry's values with exact typed numbers (with the chosen certainty). */
export function overrideEntry(e: Entry, values: Nutrients<number>, certainty: Certainty): Entry {
  const n = emptyNutrients();
  const u = uncertaintyFor(certainty);
  for (const k of NUTRIENT_KEYS) {
    const v = values[k];
    n[k] = v == null ? e.nutrients[k] : around(v, u);
  }
  return { ...e, nutrients: n };
}

export function defaultMeal(d: Date = new Date()): Meal {
  const h = d.getHours();
  if (h >= 4 && h < 11) return 'breakfast';
  if (h >= 11 && h < 15) return 'lunch';
  if (h >= 17 && h < 22) return 'dinner';
  return 'snacks';
}

export { range };
