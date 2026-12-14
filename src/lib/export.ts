import type { CustomFood, DayNote, Entry, Range } from './types';
import { MEALS, NUTRIENT_KEYS } from './types';
import { isValidIsoDate } from './dates';
import type { Settings } from './settings';

export const EXPORT_FORMAT = 'ladlelog-export';
export const EXPORT_VERSION = 1;

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  entries: Entry[];
  dayNotes: DayNote[];
  customFoods: CustomFood[];
  settings?: Omit<Settings, 'ai'> & { ai?: unknown };
}

function csvCell(v: unknown): string {
  if (v == null) return '';
  const s = String(v);
  // Neutralise spreadsheet formula injection, then quote.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const r1 = (r: Range | null, k: 'low' | 'high') => (r ? Math.round(r[k] * 10) / 10 : null);

export const CSV_HEADER = [
  'date', 'meal', 'food', 'amount', 'unit', 'grams_low', 'grams_high',
  'kcal_low', 'kcal_high', 'protein_g_low', 'protein_g_high', 'carbs_g_low', 'carbs_g_high',
  'fat_g_low', 'fat_g_high', 'source', 'confidence', 'note_for_day',
];

export function toCsv(entries: Entry[], notes: DayNote[]): string {
  const noteBy = new Map(notes.map((n) => [n.date, n.text]));
  const rows = [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.createdAt - b.createdAt)
    .map((e) => [
      e.date, e.meal, e.name, e.amount, e.unit, r1(e.grams, 'low'), r1(e.grams, 'high'),
      ...NUTRIENT_KEYS.flatMap((k) => [r1(e.nutrients[k], 'low'), r1(e.nutrients[k], 'high')]),
      e.source, e.confidence, noteBy.get(e.date) ?? '',
    ]);
  return [CSV_HEADER, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function toJson(data: { entries: Entry[]; dayNotes: DayNote[]; customFoods: CustomFood[]; settings: Settings }): string {
  // AI settings are left out on purpose: they are device choices, and keys are never exported.
  const { ai: _ai, ...settings } = data.settings;
  const file: ExportFile = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    entries: data.entries,
    dayNotes: data.dayNotes,
    customFoods: data.customFoods,
    settings,
  };
  return JSON.stringify(file, null, 2);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRange = (v: unknown, max = 100_000): v is Range =>
  !!v && typeof v === 'object' && isNum((v as Range).low) && isNum((v as Range).high) && (v as Range).low >= 0 && (v as Range).low <= (v as Range).high && (v as Range).high <= max;
const isRangeOrNull = (v: unknown, max?: number) => v === null || isRange(v, max);
const MAX = { amount: 100_000, kcal: 50_000, macro: 5_000, grams: 100_000 };
const goodName = (n: unknown) => typeof n === 'string' && n.trim().length > 0 && n.length <= 200;

function validEntry(e: unknown): e is Entry {
  if (!e || typeof e !== 'object') return false;
  const x = e as Entry;
  return (
    typeof x.id === 'string' && x.id.length > 0 && x.id.length < 100 &&
    typeof x.date === 'string' && isValidIsoDate(x.date) &&
    MEALS.includes(x.meal) &&
    goodName(x.name) &&
    isNum(x.amount) && x.amount > 0 && x.amount <= MAX.amount && ['g', 'ml', 'serving'].includes(x.unit) &&
    isRangeOrNull(x.grams, MAX.grams) &&
    !!x.nutrients && NUTRIENT_KEYS.every((k) => isRangeOrNull(x.nutrients[k], k === 'kcal' ? MAX.kcal : MAX.macro)) &&
    ['ai', 'barcode', 'search', 'custom', 'manual'].includes(x.source) &&
    isNum(x.createdAt)
  );
}

function validNote(n: unknown): n is DayNote {
  return !!n && typeof n === 'object' && isValidIsoDate((n as DayNote).date) && typeof (n as DayNote).text === 'string' && (n as DayNote).text.length <= 2000;
}

function validCustom(c: unknown): c is CustomFood {
  if (!c || typeof c !== 'object') return false;
  const x = c as CustomFood;
  return (
    typeof x.id === 'string' && goodName(x.name) && !!x.per && isNum(x.per.amount) && x.per.amount > 0 && x.per.amount <= MAX.amount &&
    ['g', 'ml', 'serving'].includes(x.per.unit) &&
    !!x.nutrients && NUTRIENT_KEYS.every((k) => x.nutrients[k] === null || (isNum(x.nutrients[k]) && x.nutrients[k]! >= 0 && x.nutrients[k]! <= (k === 'kcal' ? MAX.kcal : MAX.macro)))
  );
}

export interface ParsedImport {
  entries: Entry[];
  dayNotes: DayNote[];
  customFoods: CustomFood[];
  settings: unknown;
  skipped: number;
}

/** Parses and validates an export file. Throws with a readable message if it is not one. */
export function parseImport(text: string): ParsedImport {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const f = data as Partial<ExportFile>;
  if (!f || f.format !== EXPORT_FORMAT) throw new Error('That file is not a Ladlelog export.');
  if (typeof f.version !== 'number' || f.version > EXPORT_VERSION) throw new Error('That export is from a newer version of Ladlelog.');
  const rawE = Array.isArray(f.entries) ? f.entries : [];
  const rawN = Array.isArray(f.dayNotes) ? f.dayNotes : [];
  const rawC = Array.isArray(f.customFoods) ? f.customFoods : [];
  const entries = rawE.filter(validEntry).map((e) => ({
    ...e,
    confidence: e.confidence ?? null,
    offCode: e.offCode ?? null,
    photoId: null, // photos are not exported
  }));
  const dayNotes = rawN.filter(validNote);
  const customFoods = rawC.filter(validCustom);
  const skipped = rawE.length - entries.length + (rawN.length - dayNotes.length) + (rawC.length - customFoods.length);
  return { entries, dayNotes, customFoods, settings: f.settings ?? null, skipped };
}
