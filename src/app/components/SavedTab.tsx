import { useEffect, useState } from 'preact/hooks';
import { useApp, useFormat } from '../state';
import { all, del } from '../../lib/db';
import { fromCustom, type Candidate } from '../../lib/items';
import type { CustomFood } from '../../lib/types';
import { Icon } from './Icon';

export function SavedTab({ onItem, onManual }: { onItem: (c: Candidate) => void; onManual: () => void }) {
  const { announce } = useApp();
  const fmt = useFormat();
  const [foods, setFoods] = useState<CustomFood[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = () => all('customFoods').then((l) => setFoods(l.sort((a, b) => a.name.localeCompare(b.name))));
  useEffect(() => {
    void load();
  }, []);

  const remove = async (f: CustomFood) => {
    await del('customFoods', f.id);
    setConfirm(null);
    announce(`Removed saved food ${f.name}.`);
    void load();
  };

  if (!foods) return <p class="loading">Loading…</p>;
  return (
    <div class="panel">
      {foods.length === 0 ? (
        <>
          <p>No saved foods yet. When you add a food, tick “Also keep as a saved food” to find it here next time.</p>
          <button type="button" class="btn btn--ghost" onClick={onManual}>
            Type in a food
          </button>
        </>
      ) : (
        <ul class="results">
          {foods.map((f) => (
            <li key={f.id} class="saved">
              <button type="button" class="result" onClick={() => onItem(fromCustom(f))}>
                <span class="result__name">{f.name}</span>
                <span class="result__meta">
                  per {f.per.amount} {f.per.unit === 'serving' ? (f.per.amount === 1 ? 'serving' : 'servings') : f.per.unit}
                  {!fmt.hidden && f.nutrients.kcal != null && ` · ${fmt.units.energy === 'kJ' ? Math.round(f.nutrients.kcal * 4.184) : Math.round(f.nutrients.kcal)} ${fmt.units.energy}`}
                </span>
              </button>
              {confirm === f.id ? (
                <span class="confirm" role="group" aria-label={`Confirm removing ${f.name}`}>
                  <button type="button" class="btn btn--danger btn--small" onClick={() => remove(f)}>
                    Remove
                  </button>
                  <button type="button" class="btn btn--quiet btn--small" onClick={() => setConfirm(null)}>
                    Keep
                  </button>
                </span>
              ) : (
                <button type="button" class="icon-btn" aria-label={`Remove saved food ${f.name}`} onClick={() => setConfirm(f.id)}>
                  <Icon name="trash" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
