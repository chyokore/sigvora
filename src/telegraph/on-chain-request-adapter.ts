import { telegraphAnalysisRequestSchema } from './contracts.js';
import {
  telegraphTransportRequestEnvelopeSchema,
  type TelegraphTransportRequestEnvelope,
} from './transport-contracts.js';

export const TELEGRAPH_ON_CHAIN_REQUEST_ADAPTER_VERSION = '5.8.4D.29.2A' as const;
export const TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE = '/analyze/on-chain' as const;

// Telegraph's on-chain request mapper emits top-level fields only. Reuse the
// canonical analytical input schema so this boundary cannot widen those fields.
export const telegraphOnChainFlatRequestSchema = telegraphAnalysisRequestSchema;

export function adaptTelegraphOnChainRequest(input: unknown): TelegraphTransportRequestEnvelope {
  const flat = telegraphOnChainFlatRequestSchema.parse(input);
  return telegraphTransportRequestEnvelopeSchema.parse({ input: flat });
}
