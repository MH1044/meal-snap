import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp, useFormat } from '../state';
import { addDays, friendlyDate, isValidIsoDate, isoDate } from '../../lib/dates';
import { del, entriesOn, get, put } from '../../lib/db';
import { sumNutrients } from '../../lib/range';
import { MEALS, MEAL_LABELS, type Entry, type Meal } from '../../lib/types';
import { Icon } from '../components/Icon';
import { EntryEditor } from '../components/EntryEditor';
import { NutrientLine } from '../components/NutrientLine';
import { PhotoThumb } from '../components/PhotoThumb';

const SOURCE_LABEL: Record<Entry['source'], string> = {
  ai: 'AI estimate',
  barcode: 'Barcode',
  search: 'Open Food Facts',
  custom: 'Saved food',
  manual: 'Typed in',
};

const NOTE_DRAFT = 'ladlelog.noteDraft';

export function amountLabel(e: Pick<Entry, 'amount' | 'unit'>, grams: (r: Entry['grams']) => string | null, g: Entry['grams']): string {
  if (e.unit === 'serving') {
    const s = `${e.amount} ${e.amount === 1 ? 'serving' : 'servings'}`;
    const w = grams(g);
    return w ? `${s} (${w})` : s;
  }
  return e.unit === 'ml' ? `${e.amount} ml` : (grams(g) ?? `${e.amount} g`);
}

export function Today({ params }: { params: URLSearchParams }) {
  const { version, bump, settings, announce } = useApp();
  const fmt = useFormat();
  const today = isoDate();
  const pd = params.get('d');
  const date = pd && isValidIsoDate(pd) ? pd : today;
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<Entry | null>(null);
  const noteTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let live = true;
    Promise.all([entriesOn(date), get('dayNotes', date)]).then(([list, n]) => {
      if (!live) return;
      setEntries(list);
      let draft: { date: string; text: string } | null = null;
      try {
        draft = JSON.parse(localStorage.getItem(NOTE_DRAFT) ?? 'null');
      } catch {
        draft = null;
      }
      if (draft && draft.date === date && typeof draft.text === 'string' && draft.text !== (n?.text ?? '')) {
        // Recover text typed just before the page was closed or reloaded.
        setNote(draft.text);
        void saveNote(draft.text);
      } else setNote(n?.text ?? '');
    });
    return () => {
      live = false;
    };
  }, [date, version]);

  const saveNote = async (text: string) => {
    if (text.trim()) await put('dayNotes', { date, text: text.slice(0, 2000), updatedAt: Date.now() });
    else await del('dayNotes', date);
    try {
      const d = JSON.parse(localStorage.getItem(NOTE_DRAFT) ?? 'null') as { date: string; text: string } | null;
      if (d && d.date === date && d.text === text) localStorage.removeItem(NOTE_DRAFT);
    } catch {
      /* storage unavailable */
    }
  };

  const pending = useRef<string | null>(null);
  const flushNote = () => {
    window.clearTimeout(noteTimer.current);
    if (pending.current !== null) {
      const t = pending.current;
      pending.current = null;
      void saveNote(t);
    }
  };
  const onNote = (text: string) => {
    setNote(text);
    pending.current = text;
    // A synchronous draft survives an immediate reload, before the database write finishes.
    try {
      localStorage.setItem(NOTE_DRAFT, JSON.stringify({ date, text }));
    } catch {
      /* storage unavailable */
    }
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(flushNote, 400);
  };
  // Save the latest note when leaving the day or closing the page.
  useEffect(() => {
    const onHide = () => flushNote();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      flushNote();
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [date]);

  const go = (d: string) => (location.hash = d === today ? '#/' : `#/?d=${d}`);

  const byMeal = (m: Meal) => (entries ?? []).filter((e) => e.meal === m);
  const total = sumNutrients((entries ?? []).map((e) => e.nutrients));
  const ref = settings.reference;

  return (
    <section class="view today">
      <div class="daybar">
        <button type="button" class="icon-btn" onClick={() => go(addDays(date, -1))} aria-label="Previous day">
          <Icon name="chevronLeft" />
        </button>
        <div class="daybar__title">
          <h1>{friendlyDate(date, today)}</h1>
          {date !== today && (
            <button type="button" class="btn btn--quiet btn--small" onClick={() => go(today)}>
              Back to today
            </button>
          )}
        </div>
        <button type="button" class="icon-btn" onClick={() => go(addDays(date, 1))} aria-label="Next day">
          <Icon name="chevronRight" />
        </button>
      </div>

      {entries && entries.length > 0 && (
        <div class="summary card" aria-label="Day total">
          {fmt.hidden ? (
            <p class="summary__big">
              {entries.length} {entries.length === 1 ? 'food' : 'foods'} logged
            </p>
          ) : (
            <>
              <p class="summary__label">Day total, estimated</p>
              <p class="summary__big" data-testid="day-total">{fmt.nutrient(total.kcal, 'kcal')}</p>
              <NutrientLine n={total} />
              {ref.enabled && total.kcal && (
                <p class="summary__ref">
                  Roughly {Math.round((total.kcal.low / ref.kcal) * 100)}–{Math.round((total.kcal.high / ref.kcal) * 100)}% of the reference intake for energy ({ref.kcal} kcal). Reference values are a general guide, not a target.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {entries === null ? (
        <p class="loading">Loading…</p>
      ) : (
        MEALS.map((m) => {
          const list = byMeal(m);
          const mealTotal = sumNutrients(list.map((e) => e.nutrients));
          return (
            <section class="meal card" key={m} aria-labelledby={`meal-${m}`}>
              <div class="meal__head">
                <h2 id={`meal-${m}`}>{MEAL_LABELS[m]}</h2>
                {list.length > 0 && !fmt.hidden && <span class="meal__total">{fmt.nutrient(mealTotal.kcal, 'kcal')}</span>}
              </div>
              {list.length === 0 ? (
                <p class="meal__empty">Nothing logged.</p>
              ) : (
                <ul class="items">
                  {list.map((e) => (
                    <li key={e.id} class="item">
                      {e.photoId && <PhotoThumb id={e.photoId} />}
                      <div class="item__main">
                        <p class="item__name">{e.name}</p>
                        <p class="item__meta">
                          {amountLabel(e, fmt.grams, e.grams)} · <span class={`badge badge--${e.source}`}>{SOURCE_LABEL[e.source]}</span>
                          {e.confidence && <span class="item__conf"> · {e.confidence} confidence</span>}
                        </p>
                      </div>
                      {!fmt.hidden && <p class="item__kcal">{fmt.nutrient(e.nutrients.kcal, 'kcal')}</p>}
                      <button type="button" class="icon-btn" onClick={() => setEditing(e)} aria-label={`Edit ${e.name}`}>
                        <Icon name="pencil" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <a class="btn btn--ghost btn--small meal__add" href={`#/add?meal=${m}&date=${date}`}>
                <Icon name="add" size={18} /> Add to {MEAL_LABELS[m].toLowerCase()}
              </a>
            </section>
          );
        })
      )}

      <section class="card note">
        <label for="day-note">
          <h2>Notes for the day</h2>
        </label>
        <textarea id="day-note" rows={3} maxLength={2000} value={note} onInput={(e) => onNote((e.target as HTMLTextAreaElement).value)} onBlur={flushNote} placeholder="Anything you want to remember about today" />
      </section>

      {editing && (
        <EntryEditor
          entry={editing}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            bump();
            announce(msg);
          }}
        />
      )}
    </section>
  );
}
