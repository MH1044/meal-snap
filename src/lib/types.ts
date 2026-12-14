export interface Range {
  low: number;
  high: number;
}

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snacks';
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snacks'];
export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snacks: 'Snacks',
};

export type Unit = 'g' | 'ml' | 'serving';
export type Source = 'ai' | 'barcode' | 'search' | 'custom' | 'manual';
export type Confidence = 'low' | 'medium' | 'high';

export interface Nutrients<T = Range> {
  kcal: T | null;
  protein: T | null;
  carbs: T | null;
  fat: T | null;
}

export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export interface Entry {
  id: string;
  date: string; // YYYY-MM-DD (local)
  meal: Meal;
  name: string;
  amount: number;
  unit: Unit;
  grams: Range | null;
  nutrients: Nutrients;
  source: Source;
  confidence: Confidence | null;
  offCode: string | null;
  photoId: string | null;
  createdAt: number;
}

export interface DayNote {
  date: string;
  text: string;
  updatedAt: number;
}

export interface CustomFood {
  id: string;
  name: string;
  per: { amount: number; unit: Unit };
  nutrients: Nutrients<number>;
  createdAt: number;
}

export interface PhotoRecord {
  id: string;
  blob: Blob;
  createdAt: number;
}

/** Per-100 g (or ml) values from Open Food Facts. */
export interface FoodRecord {
  code: string | null;
  name: string;
  brand: string | null;
  per100: Nutrients<number>;
  servingGrams: number | null;
  servingLabel: string | null;
  url: string | null;
}
