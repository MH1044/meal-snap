import { useState } from 'preact/hooks';
import { useFormat } from '../state';
import { searchFoods } from '../../lib/off';
import { fromFood, type Candidate } from '../../lib/items';
import type { FoodRecord } from '../../lib/types';
import { OffAttribution } from './OffAttribution';

export function SearchTab({ onItem, onManual }: { onItem: (c: Candidate) => void; onManual: () => void }) {
  const fmt = useFormat();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<FoodRecord[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (e: Event) => {
    e.preventDefault();
    if (q.trim().length < 2) return;
    setBusy(true);
    setError('');
    try {
      setResults(await searchFoods(q));
    } catch (err) {
      setResults(null);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="panel">
      <form onSubmit={run} class="searchbar" role="search">
        <label class="field">
          <span>Food or product name</span>
          <input type="search" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} placeholder="e.g. baked beans" autoComplete="off" />
        </label>
        <button type="submit" class="btn" disabled={busy || q.trim().length < 2}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>
      <p class="hint">Search needs an internet connection. Results you have seen before are kept on this device.</p>
      {error && (
        <p class="error" role="alert">
          {error}{' '}
          <button type="button" class="btn btn--quiet btn--small" onClick={onManual}>
            Type it in instead
          </button>
        </p>
      )}
      <div aria-live="polite">
        {results && results.length === 0 && (
          <p>
            No matches.{' '}
            <button type="button" class="btn btn--quiet btn--small" onClick={onManual}>
              Type it in instead
            </button>
          </p>
        )}
        {results && results.length > 0 && <p class="visually-hidden">{results.length} results</p>}
      </div>
      {results && results.length > 0 && (
        <ul class="results">
          {results.map((r, i) => (
            <li key={`${r.code}-${i}`}>
              <button type="button" class="result" onClick={() => onItem(fromFood(r, 'search'))}>
                <span class="result__name">{r.name}</span>
                <span class="result__meta">
                  {r.brand ?? 'No brand'}
                  {fmt.per100(r.per100.kcal) && ` · ${fmt.per100(r.per100.kcal)}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <OffAttribution />
    </div>
  );
}
