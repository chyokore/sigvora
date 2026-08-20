export type FraudLabel = 'fraud' | 'suspicious' | 'likely_safe' | 'insufficient_evidence';
export type Severity = 'low' | 'medium' | 'high';
export type RecommendedAction = 'block' | 'review' | 'allow';

export interface AnalyzeInput { content?: string | undefined; url?: string | undefined; context?: string | undefined }
export interface NormalizedInput { content: string; url: string; context: string; text: string }
export interface Signal {
  code: string;
  category: string;
  severity: Severity;
  description: string;
  evidence: string;
}
export interface WeightedSignal extends Signal { weight: number }
export interface AnalysisResponse {
  label: FraudLabel;
  confidence: number;
  risk_score: number;
  reason: string;
  signals: Signal[];
  counter_signals: Signal[];
  uncertainty: string[];
  recommended_action: RecommendedAction;
  metadata: {
    engine_version: string;
    analysis_mode: string;
    provider_used?: string;
    model?: string;
    fallback_used?: boolean;
    latency_ms?: number;
  };
}
export interface ModelAssessment {
  suggested_label: FraudLabel;
  confidence: number;
  concise_reason: string;
  additional_signals: Signal[];
  counter_signals: Signal[];
  uncertainty: string[];
}
export type AnalysisMode = 'deterministic' | 'llm' | 'hybrid';
