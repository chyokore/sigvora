import type { RuntimeV2Result, RuntimeV2Versions } from '../runtime-v2/contracts.js';
import { adaptAnalyzeInputToRuntimeV2, RUNTIME_V2_VERSIONS } from '../runtime-v2/contracts.js';
import { runOfflineRuntimeV2 } from '../runtime-v2/orchestrator.js';
import { formatRuntimeV2Response, toTelegraphAnalysisSummary } from '../runtime-v2/response.js';
import {
  TELEGRAPH_ADAPTER_CONTRACT_VERSION, telegraphAdapterResponseSchema, telegraphAnalysisRequestSchema,
  type TelegraphAdapterResponse,
} from './contracts.js';

export interface TelegraphAdapterDependencies { run(input: ReturnType<typeof adaptAnalyzeInputToRuntimeV2>): RuntimeV2Result }
const defaults: TelegraphAdapterDependencies = { run: runOfflineRuntimeV2 };

const versions = (runtimeVersions: RuntimeV2Versions = RUNTIME_V2_VERSIONS) => ({ telegraphAdapter: TELEGRAPH_ADAPTER_CONTRACT_VERSION, ...runtimeVersions });
const failure = (code: string, message: string): TelegraphAdapterResponse => telegraphAdapterResponseSchema.parse({
  status: 'FAILURE', degraded: false, reasonCodes: [code], evidenceSummary: [], uncertainty: [], reviewRecommended: false,
  recommendedActions: [], degradationReasons: [], versions: versions(), safeFailure: { code, message },
});

/** Transport, payment, wallet, and job state are deliberately absent from this analytical authority boundary. */
export function analyzeTelegraphRequest(value: unknown, dependencies: TelegraphAdapterDependencies = defaults): TelegraphAdapterResponse {
  const parsed = telegraphAnalysisRequestSchema.safeParse(value);
  if (!parsed.success) return failure('invalid_telegraph_request', 'The Telegraph analysis request is invalid or unsupported.');
  try {
    const runtimeResult = dependencies.run(adaptAnalyzeInputToRuntimeV2(parsed.data));
    const response = formatRuntimeV2Response(runtimeResult);
    if (response.status === 'failure') return telegraphAdapterResponseSchema.parse({
      status: 'FAILURE', degraded: false, reasonCodes: response.reasonCodes.slice(0, 6), evidenceSummary: [], uncertainty: [],
      reviewRecommended: false, recommendedActions: [], degradationReasons: [], versions: versions(response.versions),
      safeFailure: { code: response.safeError.code, message: 'Sigvora could not complete the analysis safely.' },
    });
    const summary = toTelegraphAnalysisSummary(response);
    if (response.status === 'degraded') return telegraphAdapterResponseSchema.parse({
      status: 'DEGRADED', degraded: true,
      ...(summary === undefined ? {} : { verdict: summary.verdict, confidence: summary.confidence, confidenceMeaning: 'decision_confidence_under_current_evidence' as const, evidenceStrength: summary.evidenceStrength }),
      reasonCodes: response.reasonCodes.slice(0, 6), evidenceSummary: summary?.evidenceSummary ?? [], uncertainty: summary?.uncertainty ?? [],
      reviewRecommended: response.reviewRecommended, recommendedActions: response.recommendedActions.slice(0, 3),
      degradationReasons: response.degradationReasons.slice(0, 6), versions: versions(response.versions),
    });
    if (summary === undefined) return failure('telegraph_projection_failure', 'Sigvora could not produce a safe analysis summary.');
    const status = summary.verdict === 'insufficient_evidence' ? 'INSUFFICIENT' as const : 'SUCCESS' as const;
    return telegraphAdapterResponseSchema.parse({
      status, degraded: false, verdict: summary.verdict, confidence: summary.confidence,
      confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: summary.evidenceStrength,
      reasonCodes: summary.reasonCodes, evidenceSummary: summary.evidenceSummary, uncertainty: summary.uncertainty,
      reviewRecommended: summary.reviewRecommended, recommendedActions: response.recommendedActions.slice(0, 3), degradationReasons: [], versions: versions(summary.versions),
    });
  } catch {
    return failure('telegraph_adapter_failure', 'Sigvora could not complete the analysis safely.');
  }
}
