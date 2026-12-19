import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { publikStatus, type PublikStatus } from '../../lib/ai';
import { native } from '../../lib/native';

const ACTIVE_MS = 30 * 60 * 1000;
/** While the sign-in screen is up, look again this often, so a finished sign-in is picked up. */
const RECHECK_MS = 10 * 1000;
const COUNTED = 'ladlelog.counted';

type Screen = { at: 'checking' | 'signing_in' | 'open' } | { at: 'ask'; status: PublikStatus; problem?: string };

/**
 * The app's first screen: Sign in with publik. A device that publik already knows as signed in
 * opens the diary at once while publik is asked in the background; it goes back to this screen
 * only if publik answers that the device is not signed in.
 */
export function PublikGate({ children }: { children: ComponentChildren }) {
  const [screen, setScreen] = useState<Screen>({ at: 'checking' });
  const heading = useRef<HTMLHeadingElement>(null);
  const busy = useRef(false);

  const check = useCallback(async (quiet = false) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!quiet) setScreen({ at: 'checking' });
      const status = await publikStatus();
      if (status.state === 'claimed') setScreen({ at: 'open' });
      // Only a clear "not signed in" answer closes an open diary; being offline or an error does not.
      else setScreen((now) => (now.at === 'open' && status.state !== 'sign_in' ? now : { at: 'ask', status }));
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const known = await native.known().catch(() => false);
      if (known) {
        setScreen({ at: 'open' });
        void check(true);
      } else void check();
    })();
  }, [check]);

  const open = screen.at === 'open';
  const asking = screen.at === 'ask' && screen.status.state === 'sign_in';

  useEffect(() => {
    if (open) return;
    const stop = native.onPublikClosed(() => void check());
    return () => void stop.then((f) => f());
  }, [open, check]);

  // On the sign-in screen, notice a sign-in that finished while the app was not looking.
  useEffect(() => {
    if (!asking) return;
    const again = () => void check(true);
    const timer = window.setInterval(again, RECHECK_MS);
    window.addEventListener('focus', again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', again);
    };
  }, [asking, check]);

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

  if (screen.at === 'checking') {
    return (
      <main class="gate" id="main">
        <div class="gate__card card">
          <img src="/icons/icon.svg" alt="" width="72" height="72" />
          <p class="gate__name">Ladlelog</p>
          <p role="status">Opening Ladlelog…</p>
        </div>
      </main>
    );
  }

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
        <p class="hint">
          Signing in lets publik count that the app was opened and run the photo estimates you ask for. Nothing in your diary is sent. <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a>
        </p>
      </div>
    </main>
  );
}
