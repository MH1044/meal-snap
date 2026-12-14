import { anthropicProvider, chromeProvider, ollamaProvider, openAiProvider, openRouterProvider, publikProvider } from './providers';
import { AiError, type VisionProvider } from './types';
import { keyStore, type ProviderId, type Settings } from '../settings';

export * from './types';
export * from './prompt';
export * from './providers';

/** Builds the chosen provider, or throws a friendly error if it is not set up. */
export function makeProvider(id: ProviderId, settings: Settings): VisionProvider {
  const need = (p: string) => {
    const k = keyStore.get(p);
    if (!k) throw new AiError('Add your key in Settings first.', 'auth');
    return k;
  };
  switch (id) {
    case 'publik':
      return publikProvider();
    case 'openrouter':
      return openRouterProvider(need('openrouter'));
    case 'openai':
      return openAiProvider(need('openai'));
    case 'anthropic':
      return anthropicProvider(need('anthropic'));
    case 'ollama':
      return ollamaProvider(settings.ai.ollamaUrl);
    case 'chrome':
      return chromeProvider();
    case 'off':
      throw new AiError('AI is off. Turn it on in Settings, or add food another way.', 'unavailable');
  }
}

export function modelFor(id: ProviderId, settings: Settings): string {
  return settings.ai.models[id] || '';
}
