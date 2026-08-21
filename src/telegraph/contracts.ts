import { z } from 'zod';
import { INPUT_LIMITS } from '../config.js';

export const TELEGRAPH_ADAPTER_CONTRACT_VERSION = '5.8.4D.17' as const;
export const TELEGRAPH_COMBINED_TEXT_LIMIT = INPUT_LIMITS.content + INPUT_LIMITS.url + INPUT_LIMITS.context;

const optionalText = (maximum: number) => z.string().max(maximum).optional();
export const telegraphAnalysisRequestSchema = z.object({
  content: optionalText(INPUT_LIMITS.content),
  url: optionalText(INPUT_LIMITS.url).refine((value) => {
    if (value === undefined) return true;
    try { return ['http:', 'https:'].includes(new URL(value).protocol); }
    catch { return false; }
  }, 'URL must use valid HTTP or HTTPS syntax.'),
  context: optionalText(INPUT_LIMITS.context),
}).strict().superRefine((value, context) => {
  if (!value.content?.trim() && !value.url?.trim()) context.addIssue({ code: 'custom', message: 'At least content or url must contain usable text.' });
  const combined = (value.content?.length ?? 0) + (value.url?.length ?? 0) + (value.context?.length ?? 0);
  if (combined > TELEGRAPH_COMBINED_TEXT_LIMIT) context.addIssue({ code: 'custom', message: 'Combined submitted text exceeds the allowed limit.' });
});
export type TelegraphAnalysisRequest = z.infer<typeof telegraphAnalysisRequestSchema>;

const safeCode = z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/);
const verdict = z.enum(['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence']);
const evidenceStrength = z.enum(['VERY_LOW', 'LOW', 'MODERATE', 'STRONG', 'VERY_STRONG']);
const action = z.enum(['avoid_action', 'verify_independently', 'do_not_share_credentials', 'revoke_or_review_wallet_permissions', 'stop_payment', 'seek_manual_review', 'insufficient_information', 'proceed_with_caution', 'no_action_required']);
const versions = z.object({
  telegraphAdapter: z.literal(TELEGRAPH_ADAPTER_CONTRACT_VERSION), runtimeContract: z.string().min(1).max(80),
  extractionBoundary: z.string().min(1).max(120), handoffBoundary: z.string().min(1).max(120), fusionPolicyBaseline: z.string().min(1).max(120),
}).strict();
const common = {
  reasonCodes: z.array(safeCode).max(6), evidenceSummary: z.array(z.string().min(1).max(180)).max(4),
  uncertainty: z.array(z.string().min(1).max(180)).max(4), reviewRecommended: z.boolean(),
  recommendedActions: z.array(action).max(3), degradationReasons: z.array(safeCode).max(6), versions,
};
const decision = {
  verdict, confidence: z.number().min(0).max(1), confidenceMeaning: z.literal('decision_confidence_under_current_evidence'), evidenceStrength,
};

export const telegraphAdapterResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('SUCCESS'), degraded: z.literal(false), ...decision, ...common, degradationReasons: z.array(safeCode).max(0) }).strict(),
  z.object({ status: z.literal('INSUFFICIENT'), degraded: z.literal(false), ...decision, verdict: z.literal('insufficient_evidence'), ...common, degradationReasons: z.array(safeCode).max(0) }).strict(),
  z.object({ status: z.literal('DEGRADED'), degraded: z.literal(true), verdict: verdict.optional(), confidence: z.number().min(0).max(1).optional(), confidenceMeaning: z.literal('decision_confidence_under_current_evidence').optional(), evidenceStrength: evidenceStrength.optional(), ...common }).strict(),
  z.object({ status: z.literal('FAILURE'), degraded: z.literal(false), ...common, evidenceSummary: z.array(z.string()).max(0), uncertainty: z.array(z.string()).max(0), recommendedActions: z.array(action).max(0), degradationReasons: z.array(safeCode).max(0), safeFailure: z.object({ code: safeCode, message: z.string().min(1).max(180) }).strict() }).strict(),
]);
export type TelegraphAdapterResponse = z.infer<typeof telegraphAdapterResponseSchema>;
