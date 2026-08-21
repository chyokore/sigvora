import { analyzeTelegraphRequest } from './adapter.js';
import type { TelegraphAdapterResponse, TelegraphAnalysisRequest } from './contracts.js';
import {
  assertTelegraphTransportBodySize,
  createTelegraphTransportFailure,
  extractTelegraphAnalysisRequest,
  telegraphTransportRequestEnvelopeSchema,
  wrapTelegraphTransportResponse,
  type TelegraphAuthMode,
  type TelegraphTransportFailure,
  type TelegraphTransportMetadata,
  type TelegraphTransportResponseEnvelope,
} from './transport-contracts.js';

export const TELEGRAPH_MINER_HANDLER_VERSION = '5.8.4D.20' as const;
export const TELEGRAPH_TIMEOUT_SEMANTICS = 'RESERVED_FOR_FUTURE_ISOLATED_OR_HTTP_EXECUTION' as const;

export type TelegraphAuthorizationDecision = 'AUTHORIZED' | 'UNAUTHORIZED';
export type TelegraphAdmissionDecision = 'ADMITTED' | 'RATE_LIMITED';

export interface TelegraphAuthorizationContext {
  mode: TelegraphAuthMode;
  transport: Readonly<TelegraphTransportMetadata>;
}

export interface TelegraphAdmissionContext {
  transport: Readonly<TelegraphTransportMetadata>;
}

export interface TelegraphMinerHandlerDependencies {
  authMode?: TelegraphAuthMode;
  authorize?: (context: TelegraphAuthorizationContext) => TelegraphAuthorizationDecision;
  admit?: (context: TelegraphAdmissionContext) => TelegraphAdmissionDecision;
  analyze?: (request: TelegraphAnalysisRequest) => TelegraphAdapterResponse;
}

export type TelegraphMinerHandlerResult =
  | { kind: 'ANALYSIS'; response: TelegraphTransportResponseEnvelope }
  | { kind: 'TRANSPORT_FAILURE'; failure: TelegraphTransportFailure };

const defaultAuthorize = ({ mode }: TelegraphAuthorizationContext): TelegraphAuthorizationDecision => mode === 'none' ? 'AUTHORIZED' : 'UNAUTHORIZED';
const defaultAdmit = (): TelegraphAdmissionDecision => 'ADMITTED';

export function handleTelegraphMinerRequest(
  request: unknown,
  dependencies: TelegraphMinerHandlerDependencies = {},
): TelegraphMinerHandlerResult {
  let requestId: string | undefined;
  try {
    const parsed = telegraphTransportRequestEnvelopeSchema.safeParse(request);
    if (!parsed.success) return transportFailure('TRANSPORT_INVALID_REQUEST', 'Transport request envelope is invalid.');

    requestId = parsed.data.transport?.requestId;
    assertTelegraphTransportBodySize(JSON.stringify(parsed.data));
    const transport = parsed.data.transport ?? {};

    const authMode = dependencies.authMode ?? 'none';
    const authorize = dependencies.authorize ?? defaultAuthorize;
    if (authorize({ mode: authMode, transport }) !== 'AUTHORIZED') {
      return transportFailure('TRANSPORT_UNAUTHORIZED', 'Transport authorization failed.', requestId);
    }

    const admit = dependencies.admit ?? defaultAdmit;
    if (admit({ transport }) !== 'ADMITTED') {
      return transportFailure('TRANSPORT_RATE_LIMITED', 'Transport request was not admitted.', requestId);
    }

    const analyticalRequest = extractTelegraphAnalysisRequest(parsed.data);
    const analyze = dependencies.analyze ?? analyzeTelegraphRequest;
    const analyticalResponse = analyze(analyticalRequest);
    return {
      kind: 'ANALYSIS',
      response: wrapTelegraphTransportResponse(analyticalResponse, requestId === undefined ? {} : { requestId }),
    };
  } catch (error: unknown) {
    if (isTooLarge(error)) return transportFailure('TRANSPORT_TOO_LARGE', 'Transport request exceeds the allowed body size.', requestId);
    return transportFailure('TRANSPORT_INTERNAL_ERROR', 'Transport request could not be completed.', requestId);
  }
}

function transportFailure(
  code: Parameters<typeof createTelegraphTransportFailure>[0],
  message: string,
  requestId?: string,
): TelegraphMinerHandlerResult {
  return {
    kind: 'TRANSPORT_FAILURE',
    failure: createTelegraphTransportFailure(code, message, requestId),
  };
}

function isTooLarge(error: unknown): error is { code: 'TRANSPORT_TOO_LARGE' } {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'TRANSPORT_TOO_LARGE';
}

// The handler intentionally exposes no timer: a timer cannot cancel synchronous Runtime V2 CPU work.
// Future HTTP/worker isolation may enforce a real deadline and use TRANSPORT_TIMEOUT before returning here.
