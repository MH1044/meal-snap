import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { DEFAULT_MODELS, keyStore, mergeSettings, validReference, type ProviderId, type Settings } from '../../lib/settings';
import { all, bulkPut, clear, clearAll, closeDb, count, DB_NAME } from '../../lib/db';
import { parseImport, toCsv, toJson } from '../../lib/export';
import { chromeAvailability, formatMicros, providerInfo, PROVIDERS, publikStatus, useLeft, type PublikStatus } from '../../lib/ai';
import { startConnect } from '../../lib/ai/openrouter-oauth';
import { isoDate } from '../../lib/dates';
import { IS_APP, isPhone, native } from '../../lib/native';
import { NumberField } from '../components/Fields';
import { BeatSupport } from '../components/BeatSupport';

const HERE = IS_APP ? 'on this device' : 'in this browser';

/** Saves an export. False when the person cancelled; throws when the file could not be saved. */
async function download(name: string, type: string, text: string): Promise<boolean> {
  if (IS_APP) return native.saveExport(name, text);
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function SettingsView() {
  const { settings, updateSettings, announce, bump } = useApp();
  const set = (fn: (s: Settings) => Settings) => void updateSettings(fn);

  return (
    <section class="view settings">
      <h1>Settings</h1>

      <section class="card" aria-labelledby="s-display">
        <h2 id="s-display">Display</h2>
        <label class="switch">
          <input type="checkbox" checked={settings.hideNumbers} onChange={(e) => set((s) => ({ ...s, hideNumbers: (e.target as HTMLInputElement).checked }))} />
          <span>
            <strong>Hide numbers</strong>
            <br />
            Log foods without seeing energy or nutrient numbers anywhere in the app.
          </span>
        </label>
        <div class="row">
          <label class="field">
            <span>Portion weights</span>
            <select value={settings.massUnit} onChange={(e) => set((s) => ({ ...s, massUnit: (e.target as HTMLSelectElement).value === 'oz' ? 'oz' : 'g' }))}>
              <option value="g">Grams (g)</option>
              <option value="oz">Ounces (oz)</option>
            </select>
          </label>
          <label class="field">
            <span>Energy</span>
            <select value={settings.energyUnit} onChange={(e) => set((s) => ({ ...s, energyUnit: (e.target as HTMLSelectElement).value === 'kJ' ? 'kJ' : 'kcal' }))}>
              <option value="kcal">Kilocalories (kcal)</option>
              <option value="kJ">Kilojoules (kJ)</option>
            </select>
          </label>
        </div>
        <label class="switch">
          <input type="checkbox" checked={settings.reference.enabled} onChange={(e) => set((s) => ({ ...s, reference: { ...s.reference, enabled: (e.target as HTMLInputElement).checked } }))} />
          <span>
            <strong>Show daily reference values</strong>
            <br />
            Off by default. When on, the day total also shows a rough share of a general adult reference intake. These are labelling reference values, not targets or advice.
          </span>
        </label>
        {settings.reference.enabled && (
          <div class="grid4">
            <NumberField label="Energy (kcal)" value={settings.reference.kcal} min={1} onChange={(v) => validReference('kcal', v) && set((s) => ({ ...s, reference: { ...s.reference, kcal: v } }))} />
            <NumberField label="Protein (g)" value={settings.reference.protein} min={1} onChange={(v) => validReference('protein', v) && set((s) => ({ ...s, reference: { ...s.reference, protein: v } }))} />
            <NumberField label="Carbs (g)" value={settings.reference.carbs} min={1} onChange={(v) => validReference('carbs', v) && set((s) => ({ ...s, reference: { ...s.reference, carbs: v } }))} />
            <NumberField label="Fat (g)" value={settings.reference.fat} min={1} onChange={(v) => validReference('fat', v) && set((s) => ({ ...s, reference: { ...s.reference, fat: v } }))} />
          </div>
        )}
        {settings.reference.enabled && <p class="hint">Only positive numbers are used; anything else keeps the previous value.</p>}
      </section>

      <PhotoSettings />
      <AiSettings />

      <DataSettings
        onImported={(msg) => {
          bump();
          announce(msg);
        }}
      />

      <section class="card" aria-labelledby="s-support">
        <h2 id="s-support">Support</h2>
        <BeatSupport hideNumbersHint />
        <p>
          <a href="#/about">About Ladlelog</a> · {!IS_APP && <><a href="/support/">Pricing and support</a> · </>}<a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a>
        </p>
      </section>
    </section>
  );
}

function PhotoSettings() {
  const { settings, updateSettings, announce, version, bump } = useApp();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    void count('photos').then(setN);
  }, [version]);
  return (
    <section class="card" aria-labelledby="s-photos">
      <h2 id="s-photos">Photos</h2>
      <label class="switch">
        <input type="checkbox" checked={settings.keepPhotos} onChange={(e) => void updateSettings((s) => ({ ...s, keepPhotos: (e.target as HTMLInputElement).checked }))} />
        <span>
          <strong>Keep photos in the diary</strong>
          <br />
          When off, photos are used for the estimate and then thrown away. Kept photos are small copies stored only on this device.
        </span>
      </label>
      <p class="hint">{n == null ? '' : `${n} ${n === 1 ? 'photo' : 'photos'} stored on this device.`}</p>
      {!!n && (
        <button
          type="button"
          class="btn btn--ghost btn--small"
          onClick={async () => {
            await clear('photos');
            bump();
            announce('Stored photos deleted.');
          }}
        >
          Delete stored photos
        </button>
      )}
    </section>
  );
}

function AiSettings() {
  const { settings, updateSettings, announce } = useApp();
  const p = settings.ai.provider;
  const [chrome, setChrome] = useState('unsupported');
  useEffect(() => {
    void chromeAvailability().then(setChrome);
  }, []);

  const choose = (id: ProviderId) => void updateSettings((s) => ({ ...s, ai: { ...s.ai, provider: id } }));

  return (
    <section class="card" aria-labelledby="s-ai">
      <h2 id="s-ai">AI for photo estimates</h2>
      <p>One AI request is made per photo, only when you press “Estimate”. With AI off, barcode, search, saved foods and typing all still work.</p>
      <fieldset class="fieldset">
        <legend>Provider</legend>
        {PROVIDERS.filter((x) => (x.id === 'chrome' ? !IS_APP && chrome !== 'unsupported' && chrome !== 'unavailable' : x.id !== 'ollama' || !IS_APP || !isPhone())).map((x) => (
          <label class="check" key={x.id}>
            <input type="radio" name="provider" checked={p === x.id} onChange={() => choose(x.id)} />
            <span>
              {x.group === 'publik' ? (IS_APP ? 'publik' : 'publik: no setup, pay as you go') : x.group === 'own-key' ? `Your own key: ${x.label}` : x.group === 'local' ? `Local: ${x.label}` : 'Off'}
            </span>
          </label>
        ))}
      </fieldset>
      {p && p !== 'off' && <ProviderConfig id={p} chrome={chrome} />}
      {Object.keys(settings.ai.noticeAccepted).length > 0 && (
        <button
          type="button"
          class="btn btn--quiet btn--small"
          onClick={async () => {
            await updateSettings((s) => ({ ...s, ai: { ...s.ai, noticeAccepted: {} } }));
            announce('The notice will be shown again before the next photo is sent.');
          }}
        >
          Show the “what is sent” notice again
        </button>
      )}
    </section>
  );
}

function ProviderConfig({ id, chrome }: { id: ProviderId; chrome: string }) {
  const { settings, updateSettings, announce, version } = useApp();
  const info = providerInfo(id);
  const [model, setModel] = useState(settings.ai.models[id] ?? '');
  const [keyInput, setKeyInput] = useState('');
  const [hasKey, setHasKey] = useState(() => !!keyStore.get(id));
  const [publik, setPublik] = useState<PublikStatus | null>(null);
  const [ollamaUrl, setOllamaUrl] = useState(settings.ai.ollamaUrl);

  useEffect(() => {
    setModel(settings.ai.models[id] ?? '');
    setHasKey(!!keyStore.get(id));
    setKeyInput('');
    if (id === 'publik') void publikStatus().then(setPublik);
  }, [id]);
  useEffect(() => setHasKey(!!keyStore.get(id)), [version]);

  const saveModel = (e: Event) => {
    e.preventDefault();
    const m = model.trim() || DEFAULT_MODELS[id as keyof typeof DEFAULT_MODELS] || '';
    setModel(m);
    void updateSettings((s) => ({ ...s, ai: { ...s.ai, models: { ...s.ai.models, [id]: m } } }));
    announce(`Model set to ${m}.`);
  };

  const saveKey = (e: Event) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    keyStore.set(id, keyInput);
    setKeyInput('');
    setHasKey(true);
    announce(`${info.label} key saved only ${HERE}.`);
  };

  const forget = () => {
    keyStore.forget(id);
    setHasKey(false);
    announce(`${info.label} key forgotten.`);
  };

  return (
    <div class="provider">
      <h3>{info.label}</h3>
      {id === 'publik' && (
        <div>
          {publik == null && <p>Checking publik…</p>}
          {!IS_APP && publik?.state === 'unconfigured' && (
            <p class="warning" role="note">
              publik is not available yet on this site. It needs this site’s small publik route to be set up. Choose another option for now.
            </p>
          )}
          {(publik?.state === 'error' || publik?.state === 'unreachable') && <p class="warning">Could not reach publik. Try again later.</p>}
          {!IS_APP && publik?.state === 'sign_in' && (
            <p>
              {publik.signInUrl ? (
                <a class="btn" href={publik.signInUrl}>
                  Sign in with publik
                </a>
              ) : (
                'Sign-in is not available right now.'
              )}
            </p>
          )}
          {!IS_APP && publik?.state === 'claimed' && (
            <p>
              Signed in with publik.{publik.balanceMicros != null && ` Balance: ${formatMicros(publik.balanceMicros)}.`}{' '}
              <button
                type="button"
                class="btn btn--quiet btn--small"
                onClick={async () => {
                  await fetch('/api/publik/signout', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
                  setPublik(await publikStatus());
                  announce('Signed out of publik on this device.');
                }}
              >
                Sign out
              </button>
            </p>
          )}
          {IS_APP && publik && <PublikInApp status={publik} />}
          {!IS_APP && <p class="hint">
            publik bills your own publik balance for each photo. Ladlelog never sees or stores card details. Your publik sign-in is kept in a secure, encrypted cookie for this site.
          </p>}
        </div>
      )}

      {info.needsKey && (
        <div>
          {id === 'openrouter' && !IS_APP && (
            <p>
              <button type="button" class="btn" onClick={() => void startConnect()}>
                Connect OpenRouter
              </button>{' '}
              <span class="hint">You approve on openrouter.ai and can set a spending limit there.</span>
            </p>
          )}
          {hasKey ? (
            <p>
              A key is saved {HERE}.{' '}
              <button type="button" class="btn btn--ghost btn--small" onClick={forget}>
                Forget key
              </button>
            </p>
          ) : (
            <form class="searchbar" onSubmit={saveKey}>
              <label class="field">
                <span>{id === 'openrouter' && !IS_APP ? 'Or paste an OpenRouter key' : `${info.label} API key`}</span>
                <input type="password" autoComplete="off" spellcheck={false} value={keyInput} onInput={(e) => setKeyInput((e.target as HTMLInputElement).value)} />
              </label>
              <button type="submit" class="btn btn--small" disabled={!keyInput.trim()}>
                Save key
              </button>
            </form>
          )}
          <p class="hint">The key is stored only {HERE} and sent only to {info.host}. Set a spending limit with the provider.</p>
        </div>
      )}

      {id === 'ollama' && (
        <form
          class="searchbar"
          onSubmit={(e) => {
            e.preventDefault();
            const u = (ollamaUrl.trim() || 'http://localhost:11434').replace(/\/$/, '');
            if (!/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(u)) {
              announce('Use an address like http://localhost:11434. Only this computer is allowed.');
              return;
            }
            void updateSettings((s) => ({ ...s, ai: { ...s.ai, ollamaUrl: u } }));
            announce('Ollama address saved.');
          }}
        >
          <label class="field">
            <span>Ollama address</span>
            <input type="url" value={ollamaUrl} onInput={(e) => setOllamaUrl((e.target as HTMLInputElement).value)} />
          </label>
          <button type="submit" class="btn btn--small">
            Save
          </button>
        </form>
      )}
      {id === 'ollama' && (
        <p class="hint">
          Ollama must allow this site: set the environment variable <code>OLLAMA_ORIGINS={location.origin}</code> and restart Ollama, then pull a vision model such as <code>llava</code>. Only <code>localhost</code> and <code>127.0.0.1</code> addresses are allowed by this site’s security policy.
        </p>
      )}

      {id === 'chrome' && <p>Chrome built-in AI: {chrome === 'available' ? 'ready on this device.' : chrome === 'downloadable' || chrome === 'downloading' ? 'the model downloads on first use (it is large).' : 'not available in this browser.'}</p>}

      {info.defaultModel && (
        <form class="searchbar" onSubmit={saveModel}>
          <label class="field">
            <span>Model ID</span>
            <input type="text" value={model} spellcheck={false} onInput={(e) => setModel((e.target as HTMLInputElement).value)} />
          </label>
          <button type="submit" class="btn btn--small">
            Save model
          </button>
        </form>
      )}
      {info.defaultModel && <p class="hint">Default: {info.defaultModel} (a low-cost model that can read images). Any model that accepts images works.</p>}
    </div>
  );
}

/** publik in the downloaded app: what is left, as a share and never an amount, and signing out. */
function PublikInApp({ status }: { status: PublikStatus }) {
  const { announce } = useApp();
  const [countUse, setCountUse] = useState(status.countUse !== false);
  const signOut = async () => {
    try {
      await native.signOut();
      location.reload();
    } catch (e) {
      announce(String(e));
    }
  };
  const left = isPhone() ? null : useLeft(status);
  if (status.state !== 'claimed') return status.message ? <p class="warning">{status.message}</p> : null;
  return (
    <>
      <p>
        {status.offline ? 'You are signed in. publik is not reachable right now.' : 'Signed in with publik.'}
        {left && ` ${left}.`}{' '}
        <button type="button" class="btn btn--quiet btn--small" onClick={() => void signOut()}>
          Sign out
        </button>
      </p>
      <label class="switch">
        <input
          type="checkbox"
          checked={countUse}
          onChange={(e) => {
            const on = (e.target as HTMLInputElement).checked;
            setCountUse(on);
            native.countUse(on).catch((err: unknown) => {
              setCountUse(!on);
              announce(String(err));
            });
          }}
        />
        <span>
          <strong>Count my use for publik</strong>
          <br />
          Tells publik that the app was opened. Nothing from your diary is included.
        </span>
      </label>
      <p class="hint">Each photo estimate uses your own publik account. Ladlelog never sees card details.</p>
    </>
  );
}

function DataSettings({ onImported }: { onImported: (msg: string) => void }) {
  const { settings, updateSettings, bump, announce } = useApp();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const save = async (name: string, type: string, text: string, done: string) => {
    setError('');
    try {
      if (await download(name, type, text)) announce(done);
    } catch (e) {
      setError(String(e));
    }
  };

  const exportCsv = async () => {
    const [e, n] = await Promise.all([all('entries'), all('dayNotes')]);
    await save(`ladlelog-${isoDate()}.csv`, 'text/csv;charset=utf-8', '﻿' + toCsv(e, n), `Exported ${e.length} entries as CSV.`);
  };

  const exportJson = async () => {
    const [entries, dayNotes, customFoods] = await Promise.all([all('entries'), all('dayNotes'), all('customFoods')]);
    await save(`ladlelog-${isoDate()}.json`, 'application/json', toJson({ entries, dayNotes, customFoods, settings }), `Exported ${entries.length} entries as JSON.`);
  };

  const importJson = async (f: File) => {
    setError('');
    try {
      const data = parseImport(await f.text());
      await bulkPut('entries', data.entries);
      await bulkPut('dayNotes', data.dayNotes);
      await bulkPut('customFoods', data.customFoods);
      if (data.settings && typeof data.settings === 'object') {
        await updateSettings((s) => ({ ...mergeSettings({ ...(data.settings as object), ai: s.ai }) }));
      }
      onImported(`Imported ${data.entries.length} entries, ${data.dayNotes.length} notes and ${data.customFoods.length} saved foods${data.skipped ? ` (${data.skipped} invalid records skipped)` : ''}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const deleteAll = async () => {
    await clearAll();
    keyStore.forgetAll();
    try {
      sessionStorage.clear();
    } catch {
      /* ignore */
    }
    if (IS_APP) await native.signOut().catch(() => undefined);
    else await fetch('/api/publik/signout', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
    await closeDb();
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(DB_NAME);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    });
    if (IS_APP) {
      location.reload();
      return;
    }
    await updateSettings(() => mergeSettings(null));
    setConfirm(false);
    bump();
    announce('All your Ladlelog data on this device has been deleted.');
  };

  return (
    <section class="card" aria-labelledby="s-data">
      <h2 id="s-data">Your data</h2>
      <p>Your diary is stored only {IS_APP ? 'in this app' : 'in this browser'} on this device. Export it to keep a copy or move it.</p>
      <div class="button-row">
        <button type="button" class="btn btn--ghost" onClick={exportCsv}>
          Export CSV
        </button>
        <button type="button" class="btn btn--ghost" onClick={exportJson}>
          Export JSON
        </button>
        <button type="button" class="btn btn--ghost" onClick={() => file.current?.click()}>
          Import JSON
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          class="visually-hidden"
          tabIndex={-1}
          aria-label="Choose a Ladlelog JSON export to import"
          data-testid="import-file"
          onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            if (f) void importJson(f);
          }}
        />
      </div>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <p class="hint">Exports do not include photos or API keys. Importing adds to what is already here.</p>
      <h3>Delete all my data</h3>
      <p>Removes every entry, note, saved food, photo, setting and key from this device. This cannot be undone.</p>
      {!confirm ? (
        <button type="button" class="btn btn--danger" onClick={() => setConfirm(true)}>
          Delete all my data
        </button>
      ) : (
        <div class="confirm" role="group" aria-label="Confirm deleting all data">
          <button type="button" class="btn btn--danger" onClick={deleteAll}>
            Yes, delete everything
          </button>
          <button type="button" class="btn btn--ghost" onClick={() => setConfirm(false)}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
