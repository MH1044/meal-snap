/** GTIN check digit validation for EAN-8, UPC-A (12), EAN-13 and GTIN-14. */
export function isValidGtin(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  let sum = 0;
  // Weights alternate 3,1 starting from the digit next to the check digit.
  for (let i = digits.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += digits[i]! * w;
  return (10 - (sum % 10)) % 10 === check;
}

/** Normalises user input: strips spaces and dashes. */
export function cleanBarcode(input: string): string {
  return input.replace(/[\s-]/g, '');
}

export const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

interface Detector {
  detect(source: ImageBitmapSource): Promise<{ rawValue: string; format: string }[]>;
}

let detectorPromise: Promise<{ detector: Detector; native: boolean }> | null = null;

/**
 * Returns a BarcodeDetector: the browser's own when it supports retail formats, otherwise the
 * zxing-wasm ponyfill with its WASM file served from this site (no CDN).
 */
export function getDetector(): Promise<{ detector: Detector; native: boolean }> {
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    const G = globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> } };
    if (G.BarcodeDetector) {
      try {
        const supported = await G.BarcodeDetector.getSupportedFormats();
        const formats = BARCODE_FORMATS.filter((f) => supported.includes(f));
        if (formats.length) return { detector: new G.BarcodeDetector({ formats }), native: true };
      } catch {
        /* fall through to WASM */
      }
    }
    const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
    prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    });
    return { detector: new BarcodeDetector({ formats: [...BARCODE_FORMATS] }) as unknown as Detector, native: false };
  })();
  detectorPromise.catch(() => (detectorPromise = null));
  return detectorPromise;
}

/** Detects the first valid retail barcode in an image source. */
export async function detectBarcode(source: ImageBitmapSource): Promise<string | null> {
  const { detector } = await getDetector();
  const found = await detector.detect(source);
  for (const f of found) {
    const v = cleanBarcode(f.rawValue);
    if (isValidGtin(v)) return v;
    // UPC-E is 8 digits with its own check; accept it as read.
    if (f.format === 'upc_e' && /^\d{8}$/.test(v)) return v;
  }
  return null;
}
