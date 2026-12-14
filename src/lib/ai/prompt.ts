import { AI_MIN_UNCERTAINTY, range, widen } from '../range';
import type { Confidence, Range } from '../types';

export const PROMPT = `You help a person keep a food diary. Look at the photo and list each distinct food or drink you can see.
For each item estimate the portion and its energy and macronutrients. Be honest about uncertainty: give a low and high
estimate for grams and kcal, and a confidence of "low", "medium" or "high". If the photo shows no food, return an empty list.
Do not give advice, judgements or health comments.
Reply with JSON only, no prose, in exactly this shape:
{"items":[{"name":"string","portion":"short description, e.g. 1 medium bowl","grams_low":0,"grams_high":0,"kcal_low":0,"kcal_high":0,"protein_g":0,"carbs_g":0,"fat_g":0,"confidence":"low|medium|high","search_term":"generic food name for a database search"}]}`;

export interface AiItem {
  name: string;
  portion: string;
  grams: Range | null;
  kcal: Range | null;
  protein: Range | null;
  carbs: Range | null;
  fat: Range | null;
  confidence: Confidence;
  searchTerm: string;
}

const MAX_ITEMS = 20;
const LIMITS = { grams: 5000, kcal: 5000, macro: 500 };

function num(v: unknown, max: number): number | null {
  const n = typeof v === 'string' ? (/^\s*\d/.test(v) ? parseFloat(v) : NaN) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}

function pair(lo: unknown, hi: unknown, max: number): Range | null {
  const a = num(lo, max);
  const b = num(hi, max);
  if (a == null && b == null) return null;
  if ((a ?? 0) <= 0 && (b ?? 0) <= 0) return null;
  return widen(range(a ?? b!, b ?? a!), AI_MIN_UNCERTAINTY);
}

function single(v: unknown, max: number): Range | null {
  const n = num(v, max);
  return n == null ? null : widen(range(n, n), AI_MIN_UNCERTAINTY);
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '';
}

/** Pulls the first JSON object out of a model reply (handles code fences and stray prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no json');
  return JSON.parse(body.slice(start, end + 1));
}

/** Validates a model reply into review items. Throws if the reply cannot be understood. */
export function parseEstimate(text: string): AiItem[] {
  let data: unknown;
  try {
    data = extractJson(text);
  } catch {
    throw new Error('The AI reply could not be read. Try again, or add the food another way.');
  }
  const raw = Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : null;
  if (!raw) throw new Error('The AI reply could not be read. Try again, or add the food another way.');
  const out: AiItem[] = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const name = str(o.name, 120);
    if (!name) continue;
    const c = str(o.confidence, 10).toLowerCase();
    out.push({
      name,
      portion: str(o.portion, 120),
      grams: pair(o.grams_low, o.grams_high, LIMITS.grams),
      kcal: pair(o.kcal_low, o.kcal_high, LIMITS.kcal),
      protein: single(o.protein_g, LIMITS.macro),
      carbs: single(o.carbs_g, LIMITS.macro),
      fat: single(o.fat_g, LIMITS.macro),
      confidence: c === 'high' || c === 'medium' ? c : 'low',
      searchTerm: str(o.search_term, 80) || name,
    });
  }
  return out;
}
