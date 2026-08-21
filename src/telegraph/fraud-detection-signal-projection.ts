import { z } from 'zod';
import { telegraphAdapterResponseSchema } from './contracts.js';
import {
  telegraphTransportFailureSchema,
  telegraphTransportResponseEnvelopeSchema,
} from './transport-contracts.js';
import type { TelegraphMinerHandlerResult } from './miner-handler.js';

export const TELEGRAPH_FRAUD_DETECTION_SIGNAL_PROJECTION_VERSION = '5.8.4D.21.4' as const;
export const TELEGRAPH_FRAUD_DETECTION_SIGNAL_MAPPING = Object.freeze({
  label_field: 'label',
  confidence_field: 'confidence',
  reason_field: 'reason',
} as const);

const labelSchema = z.enum(['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence']);
const reasonSchema = z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/);

const analysisWithDecisionSchema = telegraphTransportResponseEnvelopeSchema.refine(
  (value) => value.result.status !== 'FAILURE' && value.result.verdict !== undefined && value.result.confidence !== undefined,
  'The analytical response must contain an existing decision.',
);
const analysisWithoutDecisionSchema = telegraphTransportResponseEnvelopeSchema.refine(
  (value) => value.result.status === 'DEGRADED' && value.result.verdict === undefined && value.result.confidence === undefined,
  'The degraded analytical response must not contain a decision.',
);
const analyticalFailureSchema = telegraphTransportResponseEnvelopeSchema.refine(
  (value) => value.result.status === 'FAILURE',
  'The analytical response must be a failure.',
);

export const telegraphFraudDetectionSignalProjectionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ANALYSIS_WITH_DECISION'),
    label: labelSchema,
    confidence: z.number().min(0).max(1),
    reason: reasonSchema.optional(),
    analysis: analysisWithDecisionSchema,
  }).strict(),
  z.object({
    kind: z.literal('ANALYSIS_WITHOUT_DECISION'),
    analysis: analysisWithoutDecisionSchema,
  }).strict(),
  z.object({
    kind: z.literal('ANALYTICAL_FAILURE'),
    analysis: analyticalFailureSchema,
  }).strict(),
  z.object({
    kind: z.literal('TRANSPORT_FAILURE'),
    failure: telegraphTransportFailureSchema,
  }).strict(),
]);
export type TelegraphFraudDetectionSignalProjection = z.infer<typeof telegraphFraudDetectionSignalProjectionSchema>;

/** Presentation-only projection. The first D.17 public reason code is selected in its existing order. */
export function projectFraudDetectionSignals(
  result: TelegraphMinerHandlerResult,
): TelegraphFraudDetectionSignalProjection {
  if (result.kind === 'TRANSPORT_FAILURE') {
    return parseProjection({ kind: 'TRANSPORT_FAILURE', failure: result.failure });
  }

  const analytical = telegraphTransportResponseEnvelopeSchema.parse(result.response);
  const response = telegraphAdapterResponseSchema.parse(analytical.result);
  if (response.status === 'FAILURE') {
    return parseProjection({ kind: 'ANALYTICAL_FAILURE', analysis: analytical });
  }
  if (response.verdict === undefined || response.confidence === undefined) {
    return parseProjection({ kind: 'ANALYSIS_WITHOUT_DECISION', analysis: analytical });
  }

  const reason = response.reasonCodes[0];
  return parseProjection({
    kind: 'ANALYSIS_WITH_DECISION',
    label: response.verdict,
    confidence: response.confidence,
    ...(reason === undefined ? {} : { reason }),
    analysis: analytical,
  });
}

function parseProjection(value: unknown): TelegraphFraudDetectionSignalProjection {
  return telegraphFraudDetectionSignalProjectionSchema.parse(value);
}
