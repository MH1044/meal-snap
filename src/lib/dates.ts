/** Local calendar date as YYYY-MM-DD. */
export function isoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
}

export function addDays(s: string, n: number): string {
  const d = parseIsoDate(s);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return isoDate(parseIsoDate(s)) === s;
}

export function friendlyDate(s: string, today: string = isoDate()): string {
  if (s === today) return 'Today';
  if (s === addDays(today, -1)) return 'Yesterday';
  if (s === addDays(today, 1)) return 'Tomorrow';
  const d = parseIsoDate(s);
  const sameYear = d.getFullYear() === parseIsoDate(today).getFullYear();
  const base = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return sameYear ? base : `${base} ${d.getFullYear()}`;
}

export function shortDay(s: string): string {
  return parseIsoDate(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
}

/** The 7 dates ending on `end`, oldest first. */
export function lastSevenDays(end: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(end, i - 6));
}
