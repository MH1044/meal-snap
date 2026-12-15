import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../state';
import { downscale, blobToDataUrl, formatBytes, type Downscaled } from '../../lib/image';
import { AiError, formatMicros, makeProvider, modelFor, providerInfo, publikStatus, type CreditReason, type PublikStatus } from '../../lib/ai';
import { PROMPT } from '../../lib/ai/prompt';
import { fromAi, type Candidate } from '../../lib/items';
import type { ProviderId } from '../../lib/settings';
import { ProviderPicker } from './ProviderPicker';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { IS_APP, isPhone, native } from '../../lib/native';

type Phase = 'idle' | 'processing' | 'ready' | 'estimating' | 'empty';

export function PhotoTab({ onItems, onSwitch, onManual }: { onItems: (c: Candidate[], photo: Blob) => void; onSwitch: (t: 'barcode' | 'search' | 'saved') => void; onManual: () => void }) {
  const { settings, updateSettings, announce } = useApp();
  const provider = settings.ai.provider;
  const [phase, setPhase] = useState<Phase>('idle');
  const [img, setImg] = useState<Downscaled | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<{ msg: string; link?: string; linkText?: string; plan?: boolean; reason?: CreditReason } | null>(null);
  const [notice, setNotice] = useState(false);
  const [publik, setPublik] = useState<PublikStatus | null>(null);
  const abort = useRef<AbortController | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLInputElement>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  useEffect(() => {
    if (provider === 'publik') void publikStatus().then(setPublik);
  }, [provider]);

  if (!provider) return <ProviderPicker />;

  if (provider === 'off') {
    return (
      <div class="panel">
        <p>AI is off, so photos are not estimated. You can still log food these ways:</p>
        <div class="button-row">
          <button type="button" class="btn btn--ghost" onClick={() => onSwitch('barcode')}>
            <Icon name="barcode" size={20} /> Scan a barcode
          </button>
          <button type="button" class="btn btn--ghost" onClick={() => onSwitch('search')}>
            <Icon name="search" size={20} /> Search foods
          </button>
          <button type="button" class="btn btn--ghost" onClick={onManual}>
            <Icon name="pencil" size={20} /> Type it in
          </button>
        </div>
        <p class="hint">
          To estimate from photos, choose an AI option in <a href="#/settings">Settings</a>.
        </p>
      </div>
    );
  }

  const info = providerInfo(provider);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPhase('processing');
    try {
      const d = await downscale(file);
      setImg(d);
      setPreview(URL.createObjectURL(d.blob));
      setPhase('ready');
    } catch (e) {
      setPhase('idle');
      setError({ msg: (e as Error).message });
    }
  };

  const send = async () => {
    if (!img) return;
    setError(null);
    setPhase('estimating');
    abort.current = new AbortController();
    try {
      const p = makeProvider(provider, settings);
      const result = await p.estimate({ image: img.blob, dataUrl: await blobToDataUrl(img.blob), model: modelFor(provider, settings), signal: abort.current.signal });
      if (result.chargeMicros != null) {
        announce(`This estimate cost ${formatMicros(result.chargeMicros)}${result.balanceMicros != null ? `. publik balance: ${formatMicros(result.balanceMicros)}` : ''}.`);
      }
      if (!result.items.length) {
        setPhase('empty');
        return;
      }
      onItems(result.items.map(fromAi), img.blob);
    } catch (e) {
      if ((e as Error).name === 'AbortError') {
        setPhase('ready');
        return;
      }
      setPhase('ready');
      if (e instanceof AiError) {
        if (e.kind === 'credit' && IS_APP && provider === 'publik') setError({ msg: e.message, link: '#/settings', linkText: 'Use my own key', plan: !isPhone(), reason: e.reason });
        else if (e.kind === 'credit') setError({ msg: e.message, link: e.link, linkText: 'Add publik credit' });
        else if (e.kind === 'sign_in' || e.kind === 'auth') setError({ msg: e.message, link: '#/settings', linkText: 'Open Settings' });
        else if (e.kind === 'unavailable') setError({ msg: `${info.label} is not available yet. ${e.message}`, link: '#/settings', linkText: 'Choose another option' });
        else setError({ msg: e.message });
      } else setError({ msg: (e as Error).message || 'Something went wrong.' });
    }
  };

  const estimate = () => {
    if (!settings.ai.noticeAccepted[provider]) setNotice(true);
    else void send();
  };

  const acceptNotice = async () => {
    await updateSettings((s) => ({ ...s, ai: { ...s.ai, noticeAccepted: { ...s.ai.noticeAccepted, [provider]: true } } }));
    setNotice(false);
    void send();
  };

  const reset = () => {
    setImg(null);
    setPreview(null);
    setPhase('idle');
    setError(null);
  };

  const publikBlocked = provider === 'publik' && publik && publik.state !== 'claimed';

  const getPlan = () => native.plan().catch((e: unknown) => setError({ msg: String(e) }));

  return (
    <div class="panel photo">
      <p class="hint">
        Estimates use <strong>{info.label}</strong>
        {modelFor(provider, settings) ? ` (${modelFor(provider, settings)})` : ''}. <a href="#/settings">Change</a>
      </p>
      {provider === 'publik' && publik?.state === 'unconfigured' && (
        <p class="warning" role="note">
          publik is not available yet {IS_APP ? 'in this build' : 'on this site'}. Choose another option in <a href="#/settings">Settings</a>, or log food another way.
        </p>
      )}
      {provider === 'publik' && publik?.state === 'sign_in' && (
        <p class="warning" role="note">
          Sign in with publik first. {publik.signInUrl ? <a href={publik.signInUrl}>Sign in with publik</a> : <a href="#/settings">Open Settings</a>}
        </p>
      )}

      {phase === 'idle' || phase === 'processing' ? (
        <div class="capture">
          <button type="button" class="btn" onClick={() => camera.current?.click()} disabled={phase === 'processing'}>
            <Icon name="camera" size={20} /> Take a photo
          </button>
          <button type="button" class="btn btn--ghost" onClick={() => upload.current?.click()} disabled={phase === 'processing'}>
            <Icon name="upload" size={20} /> Upload a photo
          </button>
          <input ref={camera} type="file" accept="image/*" capture="environment" class="visually-hidden" tabIndex={-1} aria-label="Take a photo" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; void pick(f); }} />
          <input ref={upload} type="file" accept="image/*" class="visually-hidden" tabIndex={-1} aria-label="Upload a photo" data-testid="photo-file" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; void pick(f); }} />
          {phase === 'processing' && <p class="status" role="status">Shrinking the photo on your device…</p>}
          <p class="hint">The photo is shrunk on your device (to at most 768 pixels, with location and camera data removed) before anything is sent.</p>
        </div>
      ) : (
        <div class="photo__ready">
          {preview && <img class="photo__preview" src={preview} alt="Your photo, ready to estimate" />}
          {img && (
            <p class="hint" data-testid="photo-size">
              Ready to send: {img.width}×{img.height} JPEG, {formatBytes(img.blob.size)} (original {formatBytes(img.originalBytes)}).
            </p>
          )}
          {phase === 'estimating' ? (
            <div class="status" role="status">
              <span class="spinner" aria-hidden="true" /> Estimating with {info.label}…{' '}
              <button type="button" class="btn btn--quiet btn--small" onClick={() => abort.current?.abort()}>
                Cancel
              </button>
            </div>
          ) : (
            <div class="button-row">
              <button type="button" class="btn" onClick={estimate} disabled={!!publikBlocked}>
                Estimate this photo
              </button>
              <button type="button" class="btn btn--ghost" onClick={reset}>
                Choose a different photo
              </button>
            </div>
          )}
          {phase === 'empty' && (
            <p class="warning" role="alert">
              No food was found in that photo. Try another photo, or{' '}
              <button type="button" class="btn btn--quiet btn--small" onClick={onManual}>
                type it in
              </button>
              .
            </p>
          )}
        </div>
      )}

      {error?.reason && (
        <div class="credit-reason">
          <p>
            <strong>Why you may need credit</strong>
          </p>
          <p>{error.reason.why}</p>
          <p>Credit powers these features:</p>
          <ul>
            {error.reason.features.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p class="error" role="alert">
          {error.msg}{' '}
          {error.plan && (
            <button type="button" class="btn btn--small" onClick={() => void getPlan()}>
              Get a plan
            </button>
          )}{' '}
          {error.link && <a href={error.link}>{error.linkText}</a>}
        </p>
      )}

      <Dialog open={notice} title="Before your first photo is sent" onClose={() => setNotice(false)}>
        <AiNoticeBody provider={provider} bytes={img?.blob.size ?? 0} size={img ? `${img.width}×${img.height}` : ''} />
        <div class="actions">
          <button type="button" class="btn" onClick={acceptNotice}>
            Send this photo
          </button>
          <button type="button" class="btn btn--ghost" onClick={() => setNotice(false)}>
            Cancel
          </button>
        </div>
      </Dialog>
    </div>
  );
}

export function AiNoticeBody({ provider, bytes, size }: { provider: ProviderId; bytes: number; size: string }) {
  const info = providerInfo(provider);
  const local = info.group === 'local';
  return (
    <div class="notice">
      <p>
        {local ? 'This option uses AI on your own device. ' : 'Ladlelog will send this to a third-party AI service. '}
        Here is exactly what happens:
      </p>
      <dl class="notice__list">
        <dt>What is sent</dt>
        <dd>
          This one photo{size ? `, shrunk to ${size} pixels (${formatBytes(bytes)})` : ''}, as a JPEG with location and camera data removed, plus a fixed instruction asking for a list of foods (about {PROMPT.split(/\s+/).length} words).
        </dd>
        <dt>Who receives it</dt>
        <dd>{info.recipient}.</dd>
        <dt>What is not sent</dt>
        <dd>Your diary, notes, saved foods, other photos and settings.{!IS_APP && ' Ladlelog has no account and no analytics.'}</dd>
        <dt>Cost</dt>
        <dd>
          {provider === 'publik'
            ? IS_APP
              ? 'Uses your own publik account.'
              : 'Taken from your publik balance. The cost is shown after each estimate.'
            : local
              ? 'Free.'
              : 'Charged by the provider to your key, usually a fraction of a penny per photo.'}
        </dd>
      </dl>
      {!local && (
        <p class="hint">
          The provider’s own privacy policy applies to what it receives. Estimates can be wrong. See the <a href="/privacy/">privacy page</a>.
        </p>
      )}
    </div>
  );
}
