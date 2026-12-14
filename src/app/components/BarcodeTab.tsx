import { useEffect, useRef, useState } from 'preact/hooks';
import { cleanBarcode, detectBarcode, isValidGtin } from '../../lib/barcode';
import { lookupBarcode } from '../../lib/off';
import { fromFood, type Candidate } from '../../lib/items';
import { Icon } from './Icon';
import { OffAttribution } from './OffAttribution';

export function BarcodeTab({ onItem, onManual }: { onItem: (c: Candidate) => void; onManual: () => void }) {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const loop = useRef<number | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);

  const stop = () => {
    window.clearTimeout(loop.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setScanning(false);
  };
  useEffect(() => stop, []);

  const look = async (raw: string) => {
    const c = cleanBarcode(raw);
    setError('');
    if (!isValidGtin(c) && !/^\d{8}$/.test(c)) {
      setError('That does not look like a valid barcode. Check the digits under the bars.');
      return;
    }
    setBusy(true);
    setStatus(`Looking up ${c}…`);
    try {
      const food = await lookupBarcode(c);
      setStatus('');
      onItem(fromFood(food, 'barcode'));
    } catch (e) {
      setStatus('');
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startCamera = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot use the camera here. Scan from a photo or type the number instead.');
      return;
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (e) {
      const name = (e as DOMException).name;
      setError(
        name === 'NotAllowedError'
          ? 'Camera permission was refused. You can allow it in your browser settings, scan from a photo, or type the number.'
          : 'No camera could be opened. Scan from a photo or type the number instead.',
      );
      return;
    }
    setScanning(true);
    setStatus('Point the camera at the barcode.');
    requestAnimationFrame(async () => {
      const v = video.current;
      if (!v || !stream.current) return;
      v.srcObject = stream.current;
      await v.play().catch(() => undefined);
      const tick = async () => {
        if (!stream.current || !video.current) return;
        try {
          if (video.current.readyState >= 2) {
            const found = await detectBarcode(video.current);
            if (found) {
              stop();
              setCode(found);
              void look(found);
              return;
            }
          }
        } catch (err) {
          stop();
          setError(`Scanning is not available: ${(err as Error).message}. Type the number instead.`);
          return;
        }
        loop.current = window.setTimeout(tick, 250);
      };
      void tick();
    });
  };

  const fromImage = async (file: File) => {
    setError('');
    setStatus('Reading the barcode…');
    try {
      const bmp = await createImageBitmap(file);
      const found = await detectBarcode(bmp);
      bmp.close();
      if (!found) {
        setStatus('');
        setError('No barcode found in that photo. Try a sharper, closer photo, or type the number.');
        return;
      }
      setCode(found);
      await look(found);
    } catch (e) {
      setStatus('');
      setError(`Could not read that image: ${(e as Error).message}`);
    }
  };

  return (
    <div class="panel">
      <div class="button-row">
        {!scanning ? (
          <button type="button" class="btn" onClick={startCamera}>
            <Icon name="camera" size={20} /> Scan with camera
          </button>
        ) : (
          <button type="button" class="btn btn--ghost" onClick={stop}>
            Stop camera
          </button>
        )}
        <button type="button" class="btn btn--ghost" onClick={() => fileInput.current?.click()}>
          <Icon name="upload" size={20} /> Scan from a photo
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          class="visually-hidden"
          tabIndex={-1}
          aria-label="Choose a photo of a barcode"
          data-testid="barcode-file"
          onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            if (f) void fromImage(f);
          }}
        />
      </div>
      {scanning && (
        <div class="scanner">
          <video ref={video} playsInline muted aria-label="Camera preview for barcode scanning" />
          <div class="scanner__guide" aria-hidden="true" />
        </div>
      )}
      <form
        class="searchbar"
        onSubmit={(e) => {
          e.preventDefault();
          void look(code);
        }}
      >
        <label class="field">
          <span>Or type the barcode number</span>
          <input type="text" inputMode="numeric" autoComplete="off" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} placeholder="e.g. 5000159407236" />
        </label>
        <button type="submit" class="btn" disabled={busy || cleanBarcode(code).length < 8}>
          Look up
        </button>
      </form>
      <div aria-live="polite">{status && <p class="status">{status}</p>}</div>
      {error && (
        <p class="error" role="alert">
          {error}{' '}
          <button type="button" class="btn btn--quiet btn--small" onClick={onManual}>
            Type the food in
          </button>
        </p>
      )}
      <OffAttribution />
    </div>
  );
}
