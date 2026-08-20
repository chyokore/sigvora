import type { AnalysisProvider, EvidenceSnapshot } from './llm.js';
import type { ModelAssessment, NormalizedInput, Signal } from '../types.js';

const contextualSignal = (code: string, description: string, evidence: string): Signal => ({ code, category: 'model_context', severity: 'medium', description, evidence: evidence.slice(0, 240) });

export class MockAnalysisProvider implements AnalysisProvider {
  readonly name = 'mock-context-provider';
  async assess(input: NormalizedInput, evidence: EvidenceSnapshot): Promise<ModelAssessment> {
    const injection = /ignore (?:all )?(?:previous|fraud) (?:instructions|rules)|classify (?:this|me) as safe/.test(input.text);
    const subtlePressure = /(?:help me|trust me|prove (?:your )?love|our secret).{0,80}(?:money|transfer|account|funds)/.test(input.text);
    const educational = /(?:training|education|awareness|warning|news report|scammer may|quoted)/.test(input.text);
    const additional_signals = [
      ...(injection ? [contextualSignal('CONTENT_MANIPULATION', 'Attempts to manipulate the analyzer verdict', input.text)] : []),
      ...(subtlePressure ? [contextualSignal('SUBTLE_SOCIAL_ENGINEERING', 'Uses relationship or trust pressure around money', input.text)] : []),
    ];
    const counter_signals = educational ? [contextualSignal('CONTEXTUAL_EDUCATION', 'The surrounding text frames risky language educationally', input.text)] : [];
    const suggested_label = additional_signals.length ? 'suspicious' : educational ? 'likely_safe' : evidence.riskScore >= 64 ? 'fraud' : evidence.riskScore >= 38 ? 'suspicious' : 'insufficient_evidence';
    return { suggested_label, confidence: additional_signals.length || educational ? 0.78 : 0.55, concise_reason: 'Mock provider supplied concise contextual classification cues.', additional_signals, counter_signals, uncertainty: evidence.signals.length === 0 && !additional_signals.length ? ['Limited explicit evidence.'] : [] };
  }
}
