export const TELEGRAPH_PRODUCTION_OBSERVABILITY_VERSION = '5.8.4D.24' as const;

export const TELEGRAPH_PRODUCTION_EVENT_NAMES = [
  'JOB_ADMITTED', 'JOB_REJECTED', 'JOB_STARTED', 'JOB_COMPLETED', 'JOB_TIMED_OUT',
  'WORKER_FAILED', 'WORKER_REPLACED', 'SHUTDOWN_STARTED', 'SHUTDOWN_COMPLETED',
] as const;
export type TelegraphProductionEventName = typeof TELEGRAPH_PRODUCTION_EVENT_NAMES[number];

export interface TelegraphProductionEvent {
  event: TelegraphProductionEventName;
  correlationId: string;
  active: number;
  queued: number;
  durationBucket?: 'LT_10_MS' | 'LT_100_MS' | 'LT_1_S' | 'GTE_1_S';
  transportStatus?: 200 | 429 | 500 | 503;
  analyticalStatus?: 'SUCCESS' | 'INSUFFICIENT' | 'DEGRADED' | 'FAILURE';
  degraded?: boolean;
  contractVersion: typeof TELEGRAPH_PRODUCTION_OBSERVABILITY_VERSION;
}

export type TelegraphProductionEventSink = (event: Readonly<TelegraphProductionEvent>) => void;

export function durationBucket(durationMs: number): NonNullable<TelegraphProductionEvent['durationBucket']> {
  if (durationMs < 10) return 'LT_10_MS';
  if (durationMs < 100) return 'LT_100_MS';
  if (durationMs < 1_000) return 'LT_1_S';
  return 'GTE_1_S';
}
