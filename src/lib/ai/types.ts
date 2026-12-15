import type { AiItem } from './prompt';
import type { ProviderId } from '../settings';

export type AiErrorKind = 'auth' | 'credit' | 'unavailable' | 'network' | 'bad_response' | 'rate_limited' | 'sign_in';

/** The app's credit reason, as publik sends it with a 402. */
export interface CreditReason {
  why: string;
  features: string[];
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: AiErrorKind,
    readonly link?: string,
    readonly reason?: CreditReason,
  ) {
    super(message);
  }
}

export interface EstimateInput {
  image: Blob; // downscaled JPEG
  dataUrl: string; // same image as a data: URL
  model: string;
  signal?: AbortSignal;
}

export interface EstimateResult {
  items: AiItem[];
  model: string;
  chargeMicros: number | null;
  balanceMicros: number | null;
}

export interface VisionProvider {
  id: ProviderId;
  estimate(input: EstimateInput): Promise<EstimateResult>;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  group: 'publik' | 'own-key' | 'local' | 'off';
  /** Who receives the photo, for the notice shown before the first send. */
  recipient: string;
  host: string | null;
  needsKey: boolean;
  defaultModel: string | null;
}
