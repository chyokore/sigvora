import type { Signal } from '../types.js';
import type { EvidenceClaim, EvidenceIdentity, EvidenceKind, EvidenceSourceField } from './evidence.js';
import { mapDeterministicSignalFamily } from './taxonomy.js';

const AFFIRMATIVE_CODES = new Set(['NO_SECRET_REQUEST', 'NO_UPFRONT_PAYMENT', 'OFFICIAL_CHANNEL_GUIDANCE', 'EDUCATIONAL_CONTEXT', 'QUOTED_EXAMPLE', 'STANDARD_PROCESS']);

export interface DeterministicEvidenceOptions {
  id: string;
  sourceField?: EvidenceSourceField;
  location?: string;
  anchor?: EvidenceIdentity['anchor'];
  action?: string;
  target?: string;
  mechanism?: string;
  actorRole?: string;
  counter?: boolean;
  protected?: boolean;
}

export function deterministicSignalToEvidence(signal: Signal, options: DeterministicEvidenceOptions): EvidenceClaim {
  const sourceField = options.sourceField ?? 'content';
  let kind: EvidenceKind = 'OBSERVED_RISK_EVIDENCE';
  if (options.counter) kind = AFFIRMATIVE_CODES.has(signal.code) ? 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' : 'RISK_REDUCING_CONTEXT';
  return {
    id: options.id,
    kind,
    identity: {
      family: mapDeterministicSignalFamily(signal.code),
      ...(options.action ? { action: options.action } : {}),
      ...(options.target ? { target: options.target } : {}),
      ...(options.mechanism ? { mechanism: options.mechanism } : {}),
      ...(options.actorRole ? { actorRole: options.actorRole } : {}),
      source: { field: sourceField, ...(options.location ? { location: options.location } : {}) },
      ...(options.anchor ? { anchor: options.anchor } : {}),
    },
    severity: signal.severity,
    claim: signal.description,
    evidenceExcerpt: signal.evidence,
    provenance: {
      origin: 'deterministic_rule',
      explicitness: 'explicit',
      independence: 'independent',
      relatedEvidenceIds: [],
      sourceField,
      reliability: 'high',
      protected: options.protected ?? false,
    },
  };
}

