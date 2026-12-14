import { useState } from 'preact/hooks';
import { Dialog } from './Dialog';
import { useApp, useFormat } from '../state';
import { del, put } from '../../lib/db';
import { overrideEntry, rescaleEntry, type Certainty } from '../../lib/items';
import { KJ_PER_KCAL } from '../../lib/range';
import { LIMITS } from '../../lib/items';
import { MEALS, MEAL_LABELS, type Entry, type Meal, type Nutrients } from '../../lib/types';
import { NutrientLine } from './NutrientLine';
import { NumberField } from './Fields';

export function EntryEditor({ entry, onClose, onSaved }: { entry: Entry; onClose: () => void; onSaved: (msg: string) => void }) {
  const { settings } = useApp();
  const fmt = useFormat();
  const [name, setName] = useState(entry.name);
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const [amount, setAmount] = useState<number | null>(entry.amount);
  const [override, setOverride] = useState(false);
  const [vals, setVals] = useState<Nutrients<number>>({ kcal: null, protein: null, carbs: null, fat: null });
  const [certainty, setCertainty] = useState<Certainty>('estimated');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  const preview = (() => {
    let e = amount && amount > 0 ? rescaleEntry(entry, amount) : entry;
    if (override) e = overrideEntry(e, vals, certainty);
    return e;
  })();

  const save = async (ev: Event) => {
    ev.preventDefault();
    if (!name.trim()) return setError('Give the food a name.');
    if (!amount || amount <= 0 || amount > LIMITS.amount) return setError(`Enter an amount between 0 and ${LIMITS.amount.toLocaleString('en-GB')}.`);
    if (override && Object.entries(vals).some(([k, v]) => v != null && (!(v >= 0) || v > (k === 'kcal' ? LIMITS.kcal : LIMITS.macro)))) return setError('Energy and nutrients must be zero or more, and not impossibly large.');
    await put('entries', { ...preview, name: name.trim().slice(0, 200), meal });
    onSaved(`Updated ${name.trim()}.`);
  };

  const remove = async () => {
    await del('entries', entry.id);
    if (entry.photoId) await del('photos', entry.photoId);
    onSaved(`Removed ${entry.name}.`);
  };

  const unitLabel = entry.unit === 'serving' ? 'servings' : entry.unit;

  return (
    <Dialog open title="Edit food" onClose={onClose}>
      <form onSubmit={save} class="form">
        <label class="field">
          <span>Name</span>
          <input type="text" value={name} maxLength={200} required onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <div class="row">
          <label class="field">
            <span>Meal</span>
            <select value={meal} onChange={(e) => setMeal((e.target as HTMLSelectElement).value as Meal)}>
              {MEALS.map((m) => (
                <option key={m} value={m}>
                  {MEAL_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
          <NumberField label={`Amount (${unitLabel})`} value={amount} onChange={setAmount} min={0} />
        </div>
        {!settings.hideNumbers && (
          <>
            <p class="hint">Estimated values scale with the amount.</p>
            <p class="preview">{fmt.nutrient(preview.nutrients.kcal, 'kcal')}</p>
            <NutrientLine n={preview.nutrients} />
            <label class="check">
              <input type="checkbox" checked={override} onChange={(e) => setOverride((e.target as HTMLInputElement).checked)} />
              <span>Type in my own values for this amount</span>
            </label>
            {override && (
              <fieldset class="fieldset">
                <legend>
                  Your values for {amount ?? entry.amount} {unitLabel}
                </legend>
                <div class="grid4">
                  <NumberField
                    label={`Energy (${settings.energyUnit})`}
                    value={vals.kcal == null ? null : settings.energyUnit === 'kJ' ? Math.round(vals.kcal * KJ_PER_KCAL * 10) / 10 : vals.kcal}
                    onChange={(v) => setVals({ ...vals, kcal: v == null ? null : settings.energyUnit === 'kJ' ? v / KJ_PER_KCAL : v })}
                    min={0}
                  />
                  <NumberField label="Protein (g)" value={vals.protein} onChange={(v) => setVals({ ...vals, protein: v })} min={0} />
                  <NumberField label="Carbs (g)" value={vals.carbs} onChange={(v) => setVals({ ...vals, carbs: v })} min={0} />
                  <NumberField label="Fat (g)" value={vals.fat} onChange={(v) => setVals({ ...vals, fat: v })} min={0} />
                </div>
                <CertaintyField value={certainty} onChange={setCertainty} name="edit-certainty" />
              </fieldset>
            )}
          </>
        )}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <div class="actions">
          <button type="submit" class="btn">
            Save changes
          </button>
          {!confirmDelete ? (
            <button type="button" class="btn btn--ghost" onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
          ) : (
            <span class="confirm" role="group" aria-label="Confirm delete">
              <button type="button" class="btn btn--danger" onClick={remove}>
                Yes, delete it
              </button>
              <button type="button" class="btn btn--quiet" onClick={() => setConfirmDelete(false)}>
                Keep it
              </button>
            </span>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function CertaintyField({ value, onChange, name }: { value: Certainty; onChange: (c: Certainty) => void; name: string }) {
  return (
    <fieldset class="fieldset fieldset--inline">
      <legend>How sure is the amount?</legend>
      <label class="check">
        <input type="radio" name={name} checked={value === 'weighed'} onChange={() => onChange('weighed')} />
        <span>Weighed or from the label</span>
      </label>
      <label class="check">
        <input type="radio" name={name} checked={value === 'estimated'} onChange={() => onChange('estimated')} />
        <span>A guess</span>
      </label>
    </fieldset>
  );
}
