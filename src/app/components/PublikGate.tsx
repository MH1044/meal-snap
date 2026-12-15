import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { publikStatus, type PublikStatus } from '../../lib/ai';
import { native } from '../../lib/native';

const ACTIVE_MS = 30 * 60 * 1000;
const COUNTED = 'ladlelog.counted';

type Screen = { at: 'checking' | 'signing_in' | 'open' } | { at: 'ask'; status: PublikStatus; problem?: string };

/** The app's first screen: Sign in with publik. The diary opens once the person has signed in. */
export function PublikGate({ children }: { children: ComponentChildren }) {
  const [screen, setScreen] = useState<Screen>({ at: 'checking' });
  const heading = useRef<HTMLHeadingElement>(null);

  const check = useCallback(async () => {
    setScreen({ at: 'checking' });
    const status = await publikStatus();
    setScreen(status.state === 'claimed' ? { at: 'open' } : { at: 'ask', status });
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const open = screen.at === 'open';
  useEffect(() => {
    if (open) return;
    const stop = native.onPublikClosed(() => void check());
    return () => void stop.then((f) => f());
  }, [open, check]);

  // publik counts people who use the app: once when it opens, then every half hour in use.
  useEffect(() => {
    if (!open) return;
    if (!sessionStorage.getItem(COUNTED)) {
      sessionStorage.setItem(COUNTED, '1');
      void native.count(true).catch(() => undefined);
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void native.count(false).catch(() => undefined);
    }, ACTIVE_MS);
    return () => window.clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (screen.at === 'ask') heading.current?.focus();
  }, [screen.at]);

  if (open) return <>{children}</>;

  const signIn = async (status: PublikStatus) => {
    setScreen({ at: 'signing_in' });
    try {
      await native.signIn();
    } catch (e) {
      setScreen({ at: 'ask', status, problem: String(e) });
    }
  };

  const status = screen.at === 'ask' ? screen.status : null;
  const problem = screen.at === 'ask' ? (screen.problem ?? (status?.state === 'sign_in' ? null : status?.message || 'publik is not reachable. Check your connection.')) : null;

  return (
    <main class="gate" id="main">
      <div class="gate__card card">
        <img src="/icons/icon.svg" alt="" width="72" height="72" />
        <p class="gate__name">Ladlelog</p>
        <h1 ref={heading} tabIndex={-1}>
          Sign in with publik
        </h1>
        <p>A private food diary that estimates from photos. Your diary stays on this device.</p>
        {screen.at === 'checking' && <p role="status">Connecting to publik…</p>}
        {screen.at === 'signing_in' && <p role="status">Finish signing in on publik’s page.</p>}
        {problem && (
          <p class="error" role="alert">
            {problem}
          </p>
        )}
        {status?.state === 'sign_in' && (
          <button type="button" class="btn" onClick={() => void signIn(status)}>
            Sign in with publik
          </button>
        )}
        {status && status.state !== 'sign_in' && status.state !== 'unconfigured' && (
          <button type="button" class="btn" onClick={() => void check()}>
            Retry
          </button>
        )}
        {status?.state === 'unconfigured' && (
          <button type="button" class="btn btn--ghost" onClick={() => setScreen({ at: 'open' })}>
            Continue without signing in
          </button>
        )}
        <p class="hint">
          Signing in lets publik count that the app was opened and run the photo estimates you ask for. Nothing in your diary is sent. <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a>
        </p>
      </div>
    </main>
  );
}
