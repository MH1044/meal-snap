import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../state';
import { chromeAvailability } from '../../lib/ai';
import type { ProviderId } from '../../lib/settings';

const CHOICES: { id: 'publik' | 'own-key' | 'local' | 'off'; title: string; body: string; provider: ProviderId }[] = [
  {
    id: 'publik',
    title: 'publik: no setup, pay as you go',
    body: 'Sign in with publik and pay a small amount per photo from your publik balance. The cost of each estimate is shown.',
    provider: 'publik',
  },
  {
    id: 'own-key',
    title: 'Your own key',
    body: 'Connect OpenRouter, or paste a key for OpenRouter, OpenAI or Anthropic. You pay the provider directly; usually a fraction of a penny per photo.',
    provider: 'openrouter',
  },
  {
    id: 'local',
    title: 'Local',
    body: 'Use Ollama on your own computer, or the AI built into Chrome where available. Free, and the photo stays on your machine.',
    provider: 'ollama',
  },
  {
    id: 'off',
    title: 'Off',
    body: 'No AI. Log by barcode, search, saved foods or typing. You can change this at any time.',
    provider: 'off',
  },
];

/** Equal-choice picker shown before the first photo estimate. */
export function ProviderPicker({ onChosen }: { onChosen?: (p: ProviderId) => void }) {
  const { updateSettings } = useApp();
  const [chrome, setChrome] = useState('unsupported');
  useEffect(() => {
    void chromeAvailability().then(setChrome);
  }, []);

  const choose = async (p: ProviderId) => {
    await updateSettings((s) => ({ ...s, ai: { ...s.ai, provider: p } }));
    onChosen?.(p);
  };

  return (
    <section class="picker" aria-labelledby="picker-h">
      <h2 id="picker-h">How should photos be estimated?</h2>
      <p>Photo estimates need an AI model. Pick one. Each option is equal; nothing is sent until you take or choose a photo and confirm.</p>
      <ul class="picker__grid">
        {CHOICES.map((c) => (
          <li key={c.id}>
            <div class="choice card">
              <h3>{c.title}</h3>
              <p>{c.body}</p>
              {c.id === 'local' && chrome !== 'unsupported' && chrome !== 'unavailable' && (
                <button type="button" class="btn btn--ghost btn--small" onClick={() => choose('chrome')}>
                  Use Chrome built-in AI
                </button>
              )}
              <button type="button" class="btn btn--ghost" onClick={() => choose(c.provider)}>
                Choose {c.id === 'own-key' ? 'own key' : c.id === 'local' ? 'Ollama' : c.id}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p class="hint">
        Keys and settings are kept only in this browser. See the <a href="/privacy/">privacy page</a> for exactly what is sent.
      </p>
    </section>
  );
}
