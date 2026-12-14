import { useState } from 'preact/hooks';
import { useApp } from '../state';
import { friendlyDate, isValidIsoDate, isoDate } from '../../lib/dates';
import { bulkPut, newId, put } from '../../lib/db';
import { blankManual, defaultMeal, toCustomFood, toEntry, type Candidate } from '../../lib/items';
import { MEALS, MEAL_LABELS, type Meal } from '../../lib/types';
import { Icon } from '../components/Icon';
import { PhotoTab } from '../components/PhotoTab';
import { BarcodeTab } from '../components/BarcodeTab';
import { SearchTab } from '../components/SearchTab';
import { SavedTab } from '../components/SavedTab';
import { Review } from '../components/Review';

type Tab = 'photo' | 'barcode' | 'search' | 'saved' | 'manual';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'photo', label: 'Photo', icon: 'camera' },
  { id: 'barcode', label: 'Barcode', icon: 'barcode' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'saved', label: 'Saved', icon: 'star' },
  { id: 'manual', label: 'Type it', icon: 'pencil' },
];

export function Add({ params }: { params: URLSearchParams }) {
  const { settings, bump, announce } = useApp();
  const pm = params.get('meal') as Meal | null;
  const pd = params.get('date');
  const pt = params.get('tab') as Tab | null;
  const [meal, setMeal] = useState<Meal>(pm && MEALS.includes(pm) ? pm : defaultMeal());
  const [date] = useState(pd && isValidIsoDate(pd) ? pd : isoDate());
  const [tab, setTab] = useState<Tab>(pt && TABS.some((t) => t.id === pt) ? pt : 'photo');
  const [tray, setTray] = useState<Candidate[]>([]);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  const addCandidates = (list: Candidate[], fromPhoto?: Blob) => {
    setTray((t) => [...t, ...list]);
    if (fromPhoto) setPhoto(fromPhoto);
    setReviewing(true);
  };

  const startManual = () => addCandidates([blankManual()]);

  const save = async () => {
    const ready = tray.filter((c) => c.name.trim() && c.amount > 0);
    if (!ready.length) return;
    setSaving(true);
    try {
      let photoId: string | null = null;
      if (photo && settings.keepPhotos && ready.some((c) => c.source === 'ai')) {
        photoId = newId();
        await put('photos', { id: photoId, blob: photo, createdAt: Date.now() });
      }
      const now = Date.now();
      const entries = ready.map((c, i) => toEntry(c, date, meal, newId(), c.source === 'ai' ? photoId : null, now + i));
      await bulkPut('entries', entries);
      const customs = ready.filter((c) => c.saveAsCustom).map((c) => toCustomFood(c, newId()));
      if (customs.length) await bulkPut('customFoods', customs);
      bump();
      announce(`Saved ${entries.length} ${entries.length === 1 ? 'food' : 'foods'} to ${MEAL_LABELS[meal].toLowerCase()}.`);
      location.hash = date === isoDate() ? '#/' : `#/?d=${date}`;
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setTray([]);
    setPhoto(null);
    setReviewing(false);
  };

  return (
    <section class="view add">
      <h1>Add food</h1>
      <div class="add__context">
        <label class="field field--inline">
          <span>Meal</span>
          <select value={meal} onChange={(e) => setMeal((e.target as HTMLSelectElement).value as Meal)}>
            {MEALS.map((m) => (
              <option key={m} value={m}>
                {MEAL_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <span class="add__date">{friendlyDate(date)}</span>
      </div>

      {reviewing && tray.length > 0 ? (
        <Review
          tray={tray}
          setTray={setTray}
          meal={meal}
          saving={saving}
          onSave={save}
          onAddMore={() => setReviewing(false)}
          onDiscard={discard}
        />
      ) : (
        <>
          {tray.length > 0 && (
            <p class="tray-note">
              {tray.length} {tray.length === 1 ? 'food' : 'foods'} waiting to be saved.{' '}
              <button type="button" class="btn btn--quiet btn--small" onClick={() => setReviewing(true)}>
                Review and save
              </button>
            </p>
          )}
          <div class="tabs" role="tablist" aria-label="Ways to add food">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                class={tab === t.id ? 'is-active' : ''}
                onClick={() => setTab(t.id)}
                onKeyDown={(e) => {
                  const i = TABS.findIndex((x) => x.id === tab);
                  const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                  if (!d) return;
                  e.preventDefault();
                  const next = TABS[(i + d + TABS.length) % TABS.length]!;
                  setTab(next.id);
                  document.getElementById(`tab-${next.id}`)?.focus();
                }}
              >
                <Icon name={t.icon} size={20} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
          <div class="tabpanel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'photo' && <PhotoTab onItems={addCandidates} onSwitch={(t) => setTab(t)} onManual={startManual} />}
            {tab === 'barcode' && <BarcodeTab onItem={(c) => addCandidates([c])} onManual={startManual} />}
            {tab === 'search' && <SearchTab onItem={(c) => addCandidates([c])} onManual={startManual} />}
            {tab === 'saved' && <SavedTab onItem={(c) => addCandidates([c])} onManual={startManual} />}
            {tab === 'manual' && (
              <div class="panel">
                <p>Type in any food. Energy and nutrients are optional.</p>
                <button type="button" class="btn" onClick={startManual}>
                  Start typing a food
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
