import { z } from 'zod';
import {
  telegraphAdapterResponseSchema,
  telegraphAnalysisRequestSchema,
  type TelegraphAdapterResponse,
  type TelegraphAnalysisRequest,
} from './contracts.js';

export const TELEGRAPH_TRANSPORT_CONTRACT_VERSION = '5.8.4D.19' as const;
export const TELEGRAPH_TRANSPORT_BODY_MAX_BYTES = 32_768 as const;
export const TELEGRAPH_RUNTIME_FIREWALL_FIELDS = [
  'requesterWallet', 'minerWallet', 'paymentAmount', 'paymentAsset', 'paymentNetwork', 'paymentProof',
  'paymentStatus', 'settlementStatus', 'minerReward', 'jobBudget', 'jobId', 'lifecycleState',
  'requesterIdentity', 'providerIdentity', 'evaluatorIdentity', 'minerId', 'registrationId', 'requestId',
  'nonce', 'authTimestamp', 'signature', 'authorization', 'internalSecret', 'retryCount', 'cacheStatus',
  'routingScore', 'telegraphRanking',
] as const;

const requestIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

export const telegraphTransportMetadataSchema = z.object({
  requestId: requestIdSchema.optional(),
  minerId: z.number().int().nonnegative().optional(),
  route: z.string().min(1).max(256).startsWith('/').optional(),
}).strict();
export type TelegraphTransportMetadata = z.infer<typeof telegraphTransportMetadataSchema>;

export const telegraphTransportRequestEnvelopeSchema = z.object({
  transport: telegraphTransportMetadataSchema.optional(),
  input: telegraphAnalysisRequestSchema,
}).strict();
export type TelegraphTransportRequestEnvelope = z.infer<typeof telegraphTransportRequestEnvelopeSchema>;

export function assertTelegraphTransportBodySize(body: string | Uint8Array): void {
  const bytes = typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.byteLength;
  if (bytes > TELEGRAPH_TRANSPORT_BODY_MAX_BYTES) throw new TelegraphTransportContractError('TRANSPORT_TOO_LARGE', 'Transport request exceeds the allowed body size.');
}

export function extractTelegraphAnalysisRequest(envelope: unknown): TelegraphAnalysisRequest {
  const parsed = telegraphTransportRequestEnvelopeSchema.safeParse(envelope);
  if (!parsed.success) throw new TelegraphTransportContractError('TRANSPORT_INVALID_REQUEST', 'Transport request envelope is invalid.');
  const { content, url, context } = parsed.data.input;
  return {
    ...(content === undefined ? {} : { content }),
    ...(url === undefined ? {} : { url }),
    ...(context === undefined ? {} : { context }),
  };
}

export const telegraphTransportResponseEnvelopeSchema = z.object({
  transport: z.object({ requestId: requestIdSchema.optional() }).strict().optional(),
  result: telegraphAdapterResponseSchema,
}).strict();
export type TelegraphTransportResponseEnvelope = z.infer<typeof telegraphTransportResponseEnvelopeSchema>;

export function wrapTelegraphTransportResponse(
  response: TelegraphAdapterResponse,
  metadata: Pick<TelegraphTransportMetadata, 'requestId'> = {},
): TelegraphTransportResponseEnvelope {
  const validatedResponse = telegraphAdapterResponseSchema.parse(response);
  const validatedMetadata = z.object({ requestId: requestIdSchema.optional() }).strict().parse(metadata);
  return {
    ...(validatedMetadata.requestId === undefined ? {} : { transport: { requestId: validatedMetadata.requestId } }),
    result: validatedResponse,
  };
}

export const telegraphTransportFailureCodeSchema = z.enum([
  'TRANSPORT_INVALID_REQUEST',
  'TRANSPORT_UNAUTHORIZED',
  'TRANSPORT_TOO_LARGE',
  'TRANSPORT_RATE_LIMITED',
  'TRANSPORT_TIMEOUT',
  'TRANSPORT_INTERNAL_ERROR',
]);
export type TelegraphTransportFailureCode = z.infer<typeof telegraphTransportFailureCodeSchema>;

export const telegraphTransportFailureSchema = z.object({
  status: z.literal('TRANSPORT_FAILURE'),
  error: z.object({
    code: telegraphTransportFailureCodeSchema,
    message: z.string().min(1).max(180),
  }).strict(),
  transport: z.object({ requestId: requestIdSchema.optional() }).strict().optional(),
}).strict();
export type TelegraphTransportFailure = z.infer<typeof telegraphTransportFailureSchema>;

export class TelegraphTransportContractError extends Error {
  readonly code: TelegraphTransportFailureCode;
  constructor(code: TelegraphTransportFailureCode, message: string) {
    super(message);
    this.name = 'TelegraphTransportContractError';
    this.code = code;
  }
}

export function createTelegraphTransportFailure(
  code: TelegraphTransportFailureCode,
  message: string,
  requestId?: string,
): TelegraphTransportFailure {
  return telegraphTransportFailureSchema.parse({
    status: 'TRANSPORT_FAILURE',
    error: { code, message },
    ...(requestId === undefined ? {} : { transport: { requestId } }),
  });
}

export const telegraphAuthModeSchema = z.enum(['none', 'bearer', 'header']);
export type TelegraphAuthMode = z.infer<typeof telegraphAuthModeSchema>;

const envVarNameSchema = z.string().min(1).max(128).regex(/^[A-Z][A-Z0-9_]*$/);
const authHeaderNameSchema = z.string().min(1).max(128);
export const telegraphYamlAuthSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }).strict(),
  z.object({ type: z.literal('bearer'), env_var: envVarNameSchema, header_name: authHeaderNameSchema.optional(), value_prefix: z.string().max(64).optional() }).strict(),
  z.object({ type: z.literal('header'), env_var: envVarNameSchema, header_name: authHeaderNameSchema.optional(), value_prefix: z.string().max(64).optional() }).strict(),
]);

export const TELEGRAPH_CANONICAL_INTENTS = [
  'STOCK_PRICE', 'CRYPTO_PRICE', 'FINANCIAL_DATA', 'CURRENCY_EXCHANGE',
  'WALLET_BALANCE_CHECK', 'GAS_PRICE', 'TOKEN_HOLDER_COUNT', 'TVL_LOOKUP', 'ONCHAIN_TX_LOOKUP',
  'WEATHER_CHECK', 'STORM_ALERT', 'WEATHER_FORECAST', 'SPORTS_SCORE', 'GAME_RESULT',
  'SSL_VERIFICATION', 'CVE_LOOKUP', 'IP_GEOLOCATION', 'URL_SCAN',
  'WEB_SEARCH', 'NEWS_HEADLINES', 'NEWS_SEARCH', 'RESEARCH_SYNTHESIS', 'RESEARCH_QUERY',
  'ACADEMIC_SEARCH', 'FACT_CHECK', 'TWITTER_SEARCH',
  'LANGUAGE_GENERATION', 'CHAT_COMPLETION', 'TEXT_GENERATION', 'TASK_COMPLETION', 'AGENT_TASK',
  'SENTIMENT_ANALYSIS', 'TEXT_CLASSIFICATION', 'CONTENT_MODERATION', 'CONTENT_VERIFICATION',
  'AI_TEXT_DETECTION', 'TEXT_AUTHENTICITY_CHECK', 'CONTENT_EXTRACTION', 'LANGUAGE_TRANSLATION',
  'FRAUD_DETECTION',
] as const;
export const telegraphCanonicalIntentSchema = z.enum(TELEGRAPH_CANONICAL_INTENTS);

export const telegraphIntentPlanningSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('UNRESOLVED'), requestedIntent: z.string().min(1).max(120), blocker: z.literal('SUPPORTED_INTENT_NOT_CONFIRMED') }).strict(),
  z.object({ state: z.literal('RESOLVED'), supportedIntents: z.array(telegraphCanonicalIntentSchema).min(1) }).strict(),
]);

const signalMappingSchema = z.object({
  label_field: z.string().min(1).max(128).regex(/^[A-Za-z_][A-Za-z0-9_-]*$/).optional(),
  confidence_field: z.string().min(1).max(128).regex(/^[A-Za-z_][A-Za-z0-9_-]*$/).optional(),
  reason_field: z.string().min(1).max(128).regex(/^[A-Za-z_][A-Za-z0-9_-]*$/).optional(),
}).strict();

const directOnChainFieldSchema = z.object({
  index: z.number().int().nonnegative(),
  name: z.string().min(1).max(128),
  source_path: z.string().min(1).max(256),
  multiplier: z.number().finite().optional(),
  transform_rule: z.string().min(1).max(128).optional(),
}).strict();

const llmOnChainFieldSchema = z.object({
  index: z.number().int().nonnegative(),
  name: z.string().min(1).max(128),
  source_path: z.string().min(1).max(256).optional(),
  multiplier: z.number().finite().optional(),
  transform_rule: z.string().min(1).max(128).optional(),
  description: z.string().min(1).max(500).optional(),
}).strict();

const onChainRequestSchema = z.array(z.object({
    endpoint: z.string().min(1).max(128),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
    query_params: z.record(z.string(), z.object({
      source: z.string().regex(/^(strings|numbers|bools)\.\d+$/),
      format: z.literal('chat_messages').optional(), type: z.enum(['float', 'int']).optional(), optional: z.boolean().optional(),
    }).strict()).optional(),
    body: z.record(z.string(), z.object({
      source: z.string().regex(/^(strings|numbers|bools)\.\d+$/),
      format: z.literal('chat_messages').optional(), type: z.enum(['float', 'int']).optional(), optional: z.boolean().optional(),
    }).strict()).optional(),
    content_type: z.string().min(1).max(128).optional(),
  }).strict()).min(1).optional();

const onChainCommon = {
  min_price_usdc: z.number().nonnegative().optional(),
  request: onChainRequestSchema,
};

export const telegraphOnChainSchema = z.discriminatedUnion('transform', [
  z.object({
    transform: z.literal('direct'),
    ...onChainCommon,
    fields: z.object({
      strings: z.array(directOnChainFieldSchema).optional(),
      integers: z.array(directOnChainFieldSchema).optional(),
      bools: z.array(directOnChainFieldSchema).optional(),
    }).strict().optional(),
  }).strict(),
  z.object({
    transform: z.literal('llm'),
    ...onChainCommon,
    prompt_template: z.string().min(1).optional(),
    fields: z.object({
      strings: z.array(llmOnChainFieldSchema).optional(),
      integers: z.array(llmOnChainFieldSchema).optional(),
      bools: z.array(llmOnChainFieldSchema).optional(),
    }).strict().optional(),
  }).strict(),
]);

const httpsUrlSchema = z.url().refine((value) => value.startsWith('https://') && !value.toUpperCase().includes('TODO'), 'A non-placeholder HTTPS URL is required.');
const slugSchema = z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const endpointSchema = z.object({
  path: z.string().min(1).max(256).startsWith('/'),
  external_path: z.string().min(1).max(256).startsWith('/'),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  description: z.string().min(1).max(500).optional(),
  endpoint_base_url: httpsUrlSchema.optional(),
  content_type: z.string().min(1).max(128).optional(),
  multipart_fields: z.array(z.string().min(1).max(128)).optional(),
  param_map: z.record(z.string(), z.string()).optional(),
}).strict();

const docsSchema = z.object({
  website: z.url().optional(), documentation: z.url().optional(), repository: z.url().optional(),
  twitter: z.url().optional(), discord: z.url().optional(),
}).strict();

const limitationSchema = z.object({
  code: z.enum(['MAX_BODY_SIZE', 'MAX_PARAM_SIZE', 'MAX_PARAM_VALUE', 'MAX_PARAM_COUNT']),
  message: z.string().min(1).max(500), param: z.string().min(1).max(128).optional(),
  property: z.enum(['size_bytes', 'value', 'length', 'count']).optional(),
  value_bytes: z.number().int().nonnegative().optional(), value_num: z.number().finite().optional(),
  operator: z.enum(['lte', 'gte', 'lt', 'gt', 'eq']).optional(),
}).strict();

const genericMinerFields = {
  version: z.literal('1'), kind: z.literal('miner'), protocol: z.literal('generic'),
  name: z.string().min(1).max(160), description: z.string().min(1).max(1_000).optional(),
  auth: telegraphYamlAuthSchema, endpoints: z.array(endpointSchema).min(1),
  on_chain: telegraphOnChainSchema, docs: docsSchema.optional(), limitations: z.array(limitationSchema).optional(),
  rate_limit_per_sec: z.number().nonnegative().optional(), cache_ttl_sec: z.number().int().nonnegative().optional(),
  circuit_threshold: z.number().int().nonnegative().optional(), circuit_cooldown_seconds: z.number().int().nonnegative().optional(),
};

export const telegraphGenericMinerDraftSchema = z.object({
  status: z.literal('DRAFT'), ...genericMinerFields,
  id: z.number().int().nonnegative().optional(), slug: slugSchema.optional(), base_url: httpsUrlSchema.optional(),
  intent_resolution: telegraphIntentPlanningSchema,
}).strict();
export type TelegraphGenericMinerDraft = z.infer<typeof telegraphGenericMinerDraftSchema>;

export const telegraphGenericMinerDeployableSchema = z.object({
  ...genericMinerFields,
  id: z.number().int().nonnegative(), slug: slugSchema, base_url: httpsUrlSchema,
  semantics: z.object({ supported_intents: z.array(telegraphCanonicalIntentSchema).min(1), signal_mapping: signalMappingSchema.optional() }).strict(),
}).strict();
export type TelegraphGenericMinerDeployable = z.infer<typeof telegraphGenericMinerDeployableSchema>;

// Future x402 and ERC-8183 layers may authorize invocation and produce a D.17 request.
// Payment proofs, wallets, job identities, lifecycle state, and OnChainData never enter Runtime V2.
