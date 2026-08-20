import type { CanonicalEvidenceFamily } from './taxonomy.js';

export type EvidenceKind =
  | 'OBSERVED_RISK_EVIDENCE'
  | 'SEMANTIC_CORROBORATION'
  | 'SEMANTIC_INFERENCE'
  | 'AFFIRMATIVE_LEGITIMACY_EVIDENCE'
  | 'RISK_REDUCING_CONTEXT'
  | 'UNCERTAINTY'
  | 'ABSENCE_OF_EVIDENCE';

export type EvidenceOrigin = 'deterministic_rule' | 'semantic_model' | 'trusted_metadata' | 'external_verification';
export type Explicitness = 'explicit' | 'strongly_implied' | 'inferred';
export type EvidenceIndependence = 'independent' | 'corroborates_existing' | 'duplicates_existing' | 'contradicts_existing' | 'undetermined';
export type EvidenceReliability = 'low' | 'medium' | 'high';
export type EvidenceSourceField = 'content' | 'url' | 'context' | 'metadata';

export interface EvidenceAnchor {
  text?: string;
  start?: number;
  end?: number;
  occurrence?: number;
}

export interface EvidenceIdentity {
  family: CanonicalEvidenceFamily;
  action?: string;
  target?: string;
  mechanism?: string;
  actorRole?: string;
  source: {
    field: EvidenceSourceField;
    location?: string;
  };
  anchor?: EvidenceAnchor;
}

export interface EvidenceProvenance {
  origin: EvidenceOrigin;
  explicitness: Explicitness;
  independence: EvidenceIndependence;
  relatedEvidenceIds: string[];
  sourceField: EvidenceSourceField;
  reliability: EvidenceReliability;
  protected: boolean;
}

export interface EvidenceClaim {
  id: string;
  kind: EvidenceKind;
  identity: EvidenceIdentity;
  severity: 'low' | 'medium' | 'high';
  claim: string;
  evidenceExcerpt?: string;
  provenance: EvidenceProvenance;
  semanticConfidence?: number;
}

export interface CanonicalEvidenceEvent {
  id: string;
  identity: EvidenceIdentity;
  primaryKind: EvidenceKind;
  /** Highest severity reported by any attached claim; display/diagnostic only. */
  severity: EvidenceClaim['severity'];
  /** Highest severity carried by explicit independently observed evidence. */
  observedSeverity?: EvidenceClaim['severity'];
  /** Highest severity carried by directly observed evidence, regardless of independence. */
  eventAuthoritySeverity?: EvidenceClaim['severity'];
  /** Highest severity allowed to contribute independent decision authority. */
  independentAuthoritySeverity?: EvidenceClaim['severity'];
  /** Highest semantic corroboration severity; never independent authority. */
  corroboratingSeverity?: EvidenceClaim['severity'];
  /** Highest semantic inference severity retained for diagnostics. */
  inferredSeverity?: EvidenceClaim['severity'];
  claims: EvidenceClaim[];
  provenances: EvidenceProvenance[];
}

export interface CanonicalEvidenceSet {
  events: CanonicalEvidenceEvent[];
  relationships: EvidenceRelationship[];
}

export type EvidenceRelationshipType = 'duplicate' | 'corroboration' | 'containment' | 'independent' | 'undetermined';

export interface EvidenceRelationship {
  leftId: string;
  rightId: string;
  type: EvidenceRelationshipType;
  canonicalEventId?: string;
}

export const isAffirmativeLegitimacy = (kind: EvidenceKind): boolean => kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE';
export const isCounterEvidence = (kind: EvidenceKind): boolean => kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' || kind === 'RISK_REDUCING_CONTEXT';
