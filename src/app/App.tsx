import { useEffect, useRef, useState } from 'preact/hooks';
import { AppStateProvider, useApp } from './state';
import { Today } from './views/Today';
import { Add } from './views/Add';
import { Week } from './views/Week';
import { SettingsView } from './views/Settings';
import { About } from './views/About';
import { completeConnect } from '../lib/ai/openrouter-oauth';
import { keyStore } from '../lib/settings';
import { Icon } from './components/Icon';
import { PublikGate } from './components/PublikGate';
import { IS_APP } from '../lib/native';

export interface Route {
  path: string;
  params: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, '') || '/';
  const [path, query] = h.split('?');
  return { path: path || '/', params: new URLSearchParams(query ?? '') };
}

export function navigate(to: string): void {
  location.hash = to;
}

function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

const NAV = [
  { path: '/', label: 'Today', icon: 'today' },
  { path: '/add', label: 'Add', icon: 'add' },
  { path: '/week', label: 'Week', icon: 'week' },
  { path: '/settings', label: 'Settings', icon: 'settings' },
] as const;

const TITLES: Record<string, string> = {
  '/': 'Today',
  '/add': 'Add food',
  '/week': 'Week',
  '/settings': 'Settings',
  '/about': 'About',
};

function Shell() {
  const route = useRoute();
  const { ready, settings, updateSettings, announce, bump } = useApp();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);

  // In the downloaded app the person has signed in with publik, so photos start with publik.
  useEffect(() => {
    if (IS_APP && ready && settings.ai.provider === null) void updateSettings((s) => ({ ...s, ai: { ...s.ai, provider: 'publik' } }));
  }, [ready, settings.ai.provider]);

  // Finish OpenRouter "Connect" when we come back with ?code=…
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const code = q.get('code');
    if (q.get('connect') !== 'openrouter' || !code) return;
    // Drop the one-time code from the address bar, then show Settings.
    history.replaceState(null, '', '/app/#/settings');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    completeConnect(code)
      .then(async (key) => {
        keyStore.set('openrouter', key);
        await updateSettings((s) => ({ ...s, ai: { ...s.ai, provider: 'openrouter' } }));
        announce('OpenRouter is connected. Your key is stored only in this browser.');
        bump();
      })
      .catch((e: Error) => announce(e.message));
  }, []);

  useEffect(() => {
    document.title = `${TITLES[route.path] ?? 'Ladlelog'} · Ladlelog`;
    if (first.current) {
      first.current = false;
      return;
    }
    // Move focus to the new view's heading for keyboard and screen-reader users.
    const h = main.current?.querySelector('h1');
    if (h) {
      h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: false });
    }
  }, [route.path]);

  let view;
  switch (route.path) {
    case '/':
      view = <Today params={route.params} />;
      break;
    case '/add':
      view = <Add key={route.params.toString()} params={route.params} />;
      break;
    case '/week':
      view = <Week />;
      break;
    case '/settings':
      view = <SettingsView />;
      break;
    case '/about':
      view = <About />;
      break;
    default:
      view = (
        <section class="view">
          <h1>Page not found</h1>
          <p>
            <a href="#/">Go to today’s diary</a>
          </p>
        </section>
      );
  }

  return (
    <div class="shell">
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>
        Skip to content
      </a>
      <header class="topbar">
        <a class="topbar__brand" href={IS_APP ? '#/' : '/'} aria-label={IS_APP ? 'Ladlelog, today’s diary' : 'Ladlelog home page'}>
          <img src="/icons/icon.svg" alt="" width="28" height="28" />
          <span>Ladlelog</span>
        </a>
        <a class="topbar__about" href="#/about">About</a>
      </header>
      <main id="main" ref={main} tabIndex={-1} class="main">
        {ready ? view : <p class="loading">Opening your diary…</p>}
      </main>
      <nav class="tabbar" aria-label="App">
        <ul>
          {NAV.map((n) => {
            const active = route.path === n.path;
            return (
              <li key={n.path}>
                <a href={`#${n.path}`} aria-current={active ? 'page' : undefined} class={active ? 'is-active' : ''}>
                  <Icon name={n.icon} />
                  <span>{n.label}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

export function App() {
  const diary = (
    <AppStateProvider>
      <Shell />
    </AppStateProvider>
  );
  return IS_APP ? <PublikGate>{diary}</PublikGate> : diary;
}
