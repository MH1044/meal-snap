import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp, useFormat } from '../state';
import { candidateProblem, nutrientsFor, replaceWithFood, setAmount, withTypedValues, type Candidate } from '../../lib/items';
import { KJ_PER_KCAL } from '../../lib/range';
import { sumNutrients } from '../../lib/range';
import { MEAL_LABELS, type Meal, type Nutrients, type Unit } from '../../lib/types';
import { searchFoods } from '../../lib/off';
import type { FoodRecord } from '../../lib/types';
import { NumberField } from './Fields';
import { NutrientLine } from './NutrientLine';
import { CertaintyField } from './EntryEditor';
import { Icon } from './Icon';
import { OffAttribution } from './OffAttribution';

export function allowedUnits(c: Candidate): Unit[] {
  const b = c.basis;
  switch (b.kind) {
    case 'per100':
      return b.servingGrams ? ['g', 'ml', 'serving'] : ['g', 'ml'];
    case 'perAmount':
      return c.source === 'manual' ? ['serving', 'g', 'ml'] : [b.unit];
    case 'scaled':
      return [b.grams ? 'g' : 'serving'];
    case 'none':
      return ['serving', 'g', 'ml'];
  }
}

const UNIT_LABEL: Record<Unit, string> = { g: 'grams', ml: 'millilitres', serving: 'servings' };

export function Review(props: {
  tray: Candidate[];
  setTray: (fn: (t: Candidate[]) => Candidate[]) => void;
  meal: Meal;
  saving: boolean;
  onSave: () => void;
  onAddMore: () => void;
  onDiscard: () => void;
}) {
  const fmt = useFormat();
  const update = (key: string, fn: (c: Candidate) => Candidate) => props.setTray((t) => t.map((c) => (c.key === key ? fn(c) : c)));
  const remove = (key: string) => props.setTray((t) => t.filter((c) => c.key !== key));
  const total = sumNutrients(props.tray.map(nutrientsFor));
  const hasAi = props.tray.some((c) => c.source === 'ai');
  const problem = props.tray.map(candidateProblem).find((x) => x) ?? null;
  const invalid = !!problem;
  const saving = useRef(false);
  const save = () => {
    if (saving.current || invalid) return;
    saving.current = true;
    props.onSave();
    setTimeout(() => (saving.current = false), 1500);
  };

  return (
    <section class="review" aria-labelledby="review-h">
      <h2 id="review-h">Check before saving</h2>
      {hasAi && (
        <p class="estimate-warning" role="note">
          <strong>Estimates can be wrong.</strong> Check each food and its amount. Nothing is saved until you press “Save to diary”.
        </p>
      )}
      <ol class="review__list">
        {props.tray.map((c, i) => (
          <li key={c.key}>
            <CandidateCard c={c} index={i} onChange={(fn) => update(c.key, fn)} onRemove={() => remove(c.key)} />
          </li>
        ))}
      </ol>
      {!fmt.hidden && props.tray.length > 1 && (
        <p class="review__total">
          Total: <strong>{fmt.nutrient(total.kcal, 'kcal')}</strong>
        </p>
      )}
      <div class="actions actions--sticky">
        {problem && (
          <p class="actions__problem" role="status">
            {problem}
          </p>
        )}
        <button type="button" class="btn" onClick={save} disabled={props.saving || invalid}>
          {props.saving ? 'Saving…' : `Save to diary (${MEAL_LABELS[props.meal].toLowerCase()})`}
        </button>
        <button type="button" class="btn btn--ghost" onClick={props.onAddMore}>
          Add another food
        </button>
        <button type="button" class="btn btn--quiet" onClick={props.onDiscard}>
          Discard all
        </button>
      </div>
    </section>
  );
}

function CandidateCard({ c, index, onChange, onRemove }: { c: Candidate; index: number; onChange: (fn: (c: Candidate) => Candidate) => void; onRemove: () => void }) {
  const { settings } = useApp();
  const fmt = useFormat();
  const [lookup, setLookup] = useState(false);
  const n = nutrientsFor(c);
  const units = allowedUnits(c);
  const id = `cand-${c.key}`;
  const typed = c.basis.kind === 'perAmount' && c.source === 'manual' ? c.basis.values : null;
  const editableValues = c.source === 'manual' && (c.basis.kind === 'none' || c.basis.kind === 'perAmount');
  const kj = settings.energyUnit === 'kJ';
  const energyShown = typed?.kcal == null ? null : kj ? Math.round(typed.kcal * KJ_PER_KCAL * 10) / 10 : typed.kcal;
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // A blank typed-in food starts with the cursor in its name.
    if (c.source === 'manual' && !c.name) nameRef.current?.focus();
  }, []);

  const setTyped = (patch: Partial<Nutrients<number>>) =>
    onChange((x) => {
      const cur: Nutrients<number> = x.basis.kind === 'perAmount' ? x.basis.values : { kcal: null, protein: null, carbs: null, fat: null };
      return withTypedValues(x, { ...cur, ...patch });
    });

  return (
    <article class={`cand card${c.source === 'ai' ? ' cand--ai' : ''}`} aria-labelledby={`${id}-h`}>
      <div class="cand__head">
        <h3 id={`${id}-h`}>{c.name.trim() || `Food ${index + 1}`}</h3>
        {c.confidence && <span class={`conf conf--${c.confidence}`}>{c.confidence} confidence</span>}
        <button type="button" class="icon-btn" onClick={onRemove} aria-label={`Remove ${c.name || `food ${index + 1}`}`}>
          <Icon name="trash" />
        </button>
      </div>
      {c.source === 'ai' && (
        <p class="cand__ai">
          AI estimate{c.portionNote ? `: ${c.portionNote}` : ''}. <em>Estimates can be wrong.</em>
        </p>
      )}
      {c.portionNote && c.source !== 'ai' && <p class="hint">{c.portionNote}</p>}
      <div class="form">
        <label class="field">
          <span>Name</span>
          <input ref={nameRef} type="text" value={c.name} maxLength={200} required onInput={(e) => onChange((x) => ({ ...x, name: (e.target as HTMLInputElement).value }))} />
        </label>
        <div class="row">
          <NumberField label="Amount" value={c.amount} min={0} onChange={(v) => onChange((x) => setAmount(x, v ?? 0))} />
          <label class="field">
            <span>Unit</span>
            <select value={c.unit} disabled={units.length === 1} onChange={(e) => onChange((x) => setAmount(x, x.amount, (e.target as HTMLSelectElement).value as Unit))}>
              {units.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <CertaintyField value={c.certainty} onChange={(v) => onChange((x) => ({ ...x, certainty: v }))} name={`${id}-cert`} />
        {editableValues && !settings.hideNumbers && (
          <fieldset class="fieldset">
            <legend>Values for this amount (optional)</legend>
            <div class="grid4">
              <NumberField label={`Energy (${settings.energyUnit})`} value={energyShown} min={0} onChange={(v) => setTyped({ kcal: v == null ? null : kj ? v / KJ_PER_KCAL : v })} />
              <NumberField label="Protein (g)" value={typed?.protein ?? null} min={0} onChange={(v) => setTyped({ protein: v })} />
              <NumberField label="Carbs (g)" value={typed?.carbs ?? null} min={0} onChange={(v) => setTyped({ carbs: v })} />
              <NumberField label="Fat (g)" value={typed?.fat ?? null} min={0} onChange={(v) => setTyped({ fat: v })} />
            </div>
          </fieldset>
        )}
        {!fmt.hidden && (
          <div class="cand__values" aria-live="polite">
            <p class="preview">{n.kcal ? fmt.nutrient(n.kcal, 'kcal') : 'Energy not known'}</p>
            <NutrientLine n={n} />
          </div>
        )}
        {(c.source === 'ai' || c.source === 'manual') && (
          <div>
            <button type="button" class="btn btn--ghost btn--small" onClick={() => setLookup((v) => !v)} aria-expanded={lookup}>
              <Icon name="search" size={18} /> {lookup ? 'Close lookup' : 'Look up in Open Food Facts'}
            </button>
          </div>
        )}
        {lookup && (
          <InlineLookup
            initial={c.searchTerm || c.name}
            onPick={(food) => {
              onChange((x) => replaceWithFood(x, food));
              setLookup(false);
            }}
          />
        )}
        {c.offUrl && (
          <p class="hint">
            Values from <a href={c.offUrl}>this Open Food Facts product page</a> (ODbL).
          </p>
        )}
        {c.source !== 'custom' && (
          <label class="check">
            <input type="checkbox" checked={c.saveAsCustom} onChange={(e) => onChange((x) => ({ ...x, saveAsCustom: (e.target as HTMLInputElement).checked }))} />
            <span>Also keep as a saved food</span>
          </label>
        )}
      </div>
    </article>
  );
}

function InlineLookup({ initial, onPick }: { initial: string; onPick: (f: FoodRecord) => void }) {
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<FoodRecord[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fmt = useFormat();
  const run = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setResults(await searchFoods(q));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="lookup">
      <form onSubmit={run} class="searchbar" role="search">
        <label class="field">
          <span>Search Open Food Facts</span>
          <input type="search" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        </label>
        <button type="submit" class="btn btn--small" disabled={busy || q.trim().length < 2}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>
      {error && <p class="error" role="alert">{error}</p>}
      {results && results.length === 0 && <p>No matches. Try a simpler name.</p>}
      {results && results.length > 0 && (
        <ul class="results">
          {results.slice(0, 8).map((r, i) => (
            <li key={`${r.code}-${i}`}>
              <button type="button" class="result" onClick={() => onPick(r)}>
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
