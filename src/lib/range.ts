import type { Nutrients, NutrientKey, Range } from './types';
import { NUTRIENT_KEYS } from './types';

export const KJ_PER_KCAL = 4.184;
export const G_PER_OZ = 28.349523125;

/** Uncertainty used when a portion is weighed or comes from a label serving. */
export const WEIGHED_UNCERTAINTY = 0.1;
/** Uncertainty used when a person estimates a portion by eye. */
export const ESTIMATED_UNCERTAINTY = 0.25;
/** Minimum uncertainty applied to AI estimates, whatever the model returns. */
export const AI_MIN_UNCERTAINTY = 0.2;

export function range(low: number, high: number): Range {
  const a = Number.isFinite(low) ? Math.max(0, low) : 0;
  const b = Number.isFinite(high) ? Math.max(0, high) : 0;
  return a <= b ? { low: a, high: b } : { low: b, high: a };
}

/** A value with symmetric relative uncertainty, e.g. around(100, 0.1) = 90–110. */
export function around(value: number, uncertainty: number): Range {
  return range(value * (1 - uncertainty), value * (1 + uncertainty));
}

/** Widens a range so it spans at least ±minUncertainty around its midpoint. */
export function widen(r: Range, minUncertainty: number): Range {
  const mid = (r.low + r.high) / 2;
  const min = around(mid, minUncertainty);
  return range(Math.min(r.low, min.low), Math.max(r.high, min.high));
}

export function addRanges(a: Range | null, b: Range | null): Range | null {
  if (!a) return b ? { ...b } : null;
  if (!b) return { ...a };
  return { low: a.low + b.low, high: a.high + b.high };
}

export function scaleRange(r: Range, factor: number): Range {
  return range(r.low * factor, r.high * factor);
}

export function emptyNutrients(): Nutrients {
  return { kcal: null, protein: null, carbs: null, fat: null };
}

export function sumNutrients(list: Nutrients[]): Nutrients {
  const out = emptyNutrients();
  for (const n of list) for (const k of NUTRIENT_KEYS) out[k] = addRanges(out[k], n[k]);
  return out;
}

/**
 * Nutrients for `grams` of a food given its per-100 g values.
 * Missing per-100 values stay null (unknown), never zero.
 */
export function nutrientsFromPer100(per100: Nutrients<number>, grams: Range): Nutrients {
  const out = emptyNutrients();
  for (const k of NUTRIENT_KEYS) {
    const v = per100[k];
    out[k] = v == null || !Number.isFinite(v) ? null : range((v * grams.low) / 100, (v * grams.high) / 100);
  }
  return out;
}

/** Exact per-amount values (e.g. a custom food) scaled to a new amount with uncertainty. */
export function nutrientsFromExact(per: Nutrients<number>, factor: number, uncertainty: number): Nutrients {
  const out = emptyNutrients();
  for (const k of NUTRIENT_KEYS) {
    const v = per[k];
    out[k] = v == null || !Number.isFinite(v) ? null : around(v * factor, uncertainty);
  }
  return out;
}

function roundTo(n: number, step: number): number {
  return Math.round(n / step) * step;
}

export type EnergyUnit = 'kcal' | 'kJ';
export type MassUnit = 'g' | 'oz';

/** Rounds a range outward-safe for display: energy to 10 kcal / 50 kJ, macros to 1 g. */
export function displayRange(r: Range, key: NutrientKey | 'grams', units: { energy: EnergyUnit; mass: MassUnit }): [number, number] {
  if (key === 'kcal') {
    if (units.energy === 'kJ') return [roundTo(r.low * KJ_PER_KCAL, 50), roundTo(r.high * KJ_PER_KCAL, 50)];
    return [roundTo(r.low, 10), roundTo(r.high, 10)];
  }
  if (key === 'grams' && units.mass === 'oz') {
    const step = 0.5;
    return [roundTo(r.low / G_PER_OZ, step), roundTo(r.high / G_PER_OZ, step)];
  }
  return [Math.round(r.low), Math.round(r.high)];
}

function num(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString('en-GB') : n.toLocaleString('en-GB', { maximumFractionDigits: 1 });
}

/** "about 450–560 kcal", or "about 450 kcal" when both ends round to the same value. */
export function formatRange(r: Range | null, key: NutrientKey | 'grams', units: { energy: EnergyUnit; mass: MassUnit }): string {
  if (!r) return 'unknown';
  const [lo, hi] = displayRange(r, key, units);
  const unit = key === 'kcal' ? units.energy : key === 'grams' && units.mass === 'oz' ? 'oz' : 'g';
  if (lo === hi) return `about ${num(lo)} ${unit}`;
  return `${num(lo)}–${num(hi)} ${unit}`;
}
