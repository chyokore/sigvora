import { z } from 'zod';
import type { ModelAssessment, NormalizedInput, Signal } from '../types.js';

const signalSchema = z.object({
  code: z.string().min(1).max(80),
  category: z.string().min(1).max(80),
  severity: z.enum(['low', 'medium', 'high']),
  description: z.string().min(1).max(240),
  evidence: z.string().min(1).max(240),
}).strict();

export const modelAssessmentSchema = z.object({
  suggested_label: z.enum(['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence']),
  confidence: z.number().min(0).max(1),
  concise_reason: z.string().min(1).max(500),
  additional_signals: z.array(signalSchema).max(10),
  counter_signals: z.array(signalSchema).max(10),
  uncertainty: z.array(z.string().min(1).max(240)).max(10),
}).strict();

export interface EvidenceSnapshot { signals: Signal[]; counterSignals: Signal[]; riskScore: number }
export interface AnalysisProvider {
  readonly name: string;
  readonly model?: string;
  assess(input: NormalizedInput, evidence: EvidenceSnapshot): Promise<unknown>;
}

export async function getValidatedAssessment(provider: AnalysisProvider, input: NormalizedInput, evidence: EvidenceSnapshot): Promise<ModelAssessment> {
  return modelAssessmentSchema.parse(await provider.assess(input, evidence));
}
