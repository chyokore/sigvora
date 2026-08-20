export type UncertaintyType =
  | 'source_identity'
  | 'destination'
  | 'recipient'
  | 'conversation_context'
  | 'transaction_purpose'
  | 'claim_verifiability'
  | 'semantic_ambiguity'
  | 'evidence_conflict'
  | 'extraction_coverage'
  | 'policy_input_unavailable';

export interface EvidenceUncertainty {
  id: string;
  type: UncertaintyType;
  materiality: 'low' | 'medium' | 'high';
  relatedEvidenceIds: string[];
  affectsFraudEscalation: boolean;
  affectsSafeEligibility: boolean;
  resolvable: boolean;
  reasonCode: string;
}

export const hasMaterialFraudUncertainty = (items: readonly EvidenceUncertainty[]): boolean => items.some((item) => item.affectsFraudEscalation && item.materiality === 'high');
export const hasMaterialSafeUncertainty = (items: readonly EvidenceUncertainty[]): boolean => items.some((item) => item.affectsSafeEligibility && item.materiality !== 'low');
