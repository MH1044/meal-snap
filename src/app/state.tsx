import { createContext, type ComponentChildren } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { defaultSettings, loadSettings, saveSettings, type Settings } from '../lib/settings';
import { KJ_PER_KCAL, formatRange } from '../lib/range';
import type { NutrientKey, Range } from '../lib/types';

interface AppState {
  settings: Settings;
  ready: boolean;
  updateSettings(patch: (s: Settings) => Settings): Promise<void>;
  /** Bumps whenever diary data changes, so views can reload. */
  version: number;
  bump(): void;
  announce(msg: string): void;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ComponentChildren }) {
  const [settings, setSettings] = useState<Settings>(defaultSettings());
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState('');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    loadSettings()
      .then(setSettings)
      .catch((e: unknown) => console.error('Could not load settings', e))
      .finally(() => setReady(true));
  }, []);

  const current = useRef(settings);
  current.current = settings;
  const updateSettings = useCallback(async (patch: (s: Settings) => Settings) => {
    const next = patch(current.current);
    current.current = next;
    setSettings(next);
    await saveSettings(next);
  }, []);

  const announce = useCallback((msg: string) => {
    setMessage('');
    window.clearTimeout(timer.current);
    // Clear then set so screen readers re-announce identical messages.
    window.setTimeout(() => setMessage(msg), 30);
    timer.current = window.setTimeout(() => setMessage(''), 6000);
  }, []);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  return (
    <Ctx.Provider value={{ settings, ready, updateSettings, version, bump, announce }}>
      {children}
      <div class="toast" role="status" aria-live="polite">
        {message && <p>{message}</p>}
      </div>
    </Ctx.Provider>
  );
}

export function useApp(): AppState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

/** Formats a range with the user's units; returns null when numbers are hidden. */
export function useFormat() {
  const { settings } = useApp();
  const units = { energy: settings.energyUnit, mass: settings.massUnit };
  return {
    hidden: settings.hideNumbers,
    nutrient(r: Range | null, key: NutrientKey): string | null {
      if (settings.hideNumbers) return null;
      return formatRange(r, key, units);
    },
    /** "85 kcal per 100 g" in the chosen energy unit, or null when hidden or unknown. */
    per100(kcal: number | null): string | null {
      if (settings.hideNumbers || kcal == null) return null;
      const v = settings.energyUnit === 'kJ' ? Math.round(kcal * KJ_PER_KCAL) : Math.round(kcal);
      return `${v} ${settings.energyUnit} per 100 g`;
    },
    grams(r: Range | null): string | null {
      return r ? formatRange(r, 'grams', units) : null;
    },
    units,
  };
}
