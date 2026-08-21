import type { TelegraphAdmissionDecision } from './miner-handler.js';
import type { TelegraphTransportMetadata } from './transport-contracts.js';

export const TELEGRAPH_HTTP_VERSION = '5.8.4D.21.7' as const;
export const TELEGRAPH_HTTP_ROUTE = '/analyze' as const;
export const TELEGRAPH_HTTP_BODY_LIMIT_BYTES = 32_768 as const;

export type TelegraphHttpAuthConfig =
  | { mode: 'none' }
  | { mode: 'bearer'; secret: string }
  | { mode: 'header'; headerName: string; secret: string };

export interface TelegraphHttpConfig {
  auth: TelegraphHttpAuthConfig;
  admit?: (transport: Readonly<TelegraphTransportMetadata>) => TelegraphAdmissionDecision;
}

export const TELEGRAPH_HTTP_DEFAULT_CONFIG: TelegraphHttpConfig = Object.freeze({ auth: Object.freeze({ mode: 'none' }) });
