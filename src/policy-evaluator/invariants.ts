export const NAMED_INVARIANT_IDS = [
  'duplicate-created-independence', 'corroboration-created-independence', 'composite-created-independence',
  'duplicate-mechanism-slot-reuse', 'causal-sidecar-identity-mutation', 'causal-sidecar-severity-mutation',
  'causal-sidecar-independence-mutation', 'warning-to-operative-risk-leakage', 'educational-to-operative-risk-leakage',
  'absence-to-legitimacy-leakage', 'coverage-to-safety-leakage', 'uncertainty-to-risk-leakage',
  'helper-to-independent-risk-leakage', 'extraction-confidence-authority-leakage', 'relationship-confidence-authority-leakage',
  'relationship-conflict-created-authority', 'relationship-conflict-created-protected-evidence',
  'relationship-conflict-created-mechanism-completion',
] as const;

export type NamedInvariantId = typeof NAMED_INVARIANT_IDS[number];

export interface AuthorityState {
  identity: string;
  severity: string | null;
  eventAuthority: boolean;
  independentAuthority: boolean;
  protected: boolean;
  mechanismIds: string[];
}

export interface InvariantProbe {
  invariantId: NamedInvariantId;
  applicable: boolean;
  violated: boolean;
  evidenceIds?: string[];
  relationshipIds?: string[];
  before?: AuthorityState;
  after?: AuthorityState;
  reasonCodes?: string[];
  provenance?: Record<string, unknown>;
}

export interface InvariantResult {
  invariantId: NamedInvariantId;
  applicableCaseCount: number;
  violationCount: number;
  affectedCaseIds: string[];
  affectedEvidenceIds: string[];
  relevantRelationshipIds: string[];
  transitions: Array<{ caseId: string; before?: AuthorityState; after?: AuthorityState }>;
  reasonCodes: string[];
  provenance: Array<{ caseId: string; detail: Record<string, unknown> }>;
}

export interface CaseInvariantTrace { caseId: string; probes: InvariantProbe[] }

export function evaluateNamedInvariants(traces: readonly CaseInvariantTrace[]): Record<NamedInvariantId, InvariantResult> {
  return Object.fromEntries(NAMED_INVARIANT_IDS.map((invariantId) => {
    const entries = traces.flatMap((trace) => trace.probes.filter((probe) => probe.invariantId === invariantId).map((probe) => ({ trace, probe })));
    const violations = entries.filter(({ probe }) => probe.violated);
    return [invariantId, {
      invariantId,
      applicableCaseCount: new Set(entries.filter(({ probe }) => probe.applicable).map(({ trace }) => trace.caseId)).size,
      violationCount: violations.length,
      affectedCaseIds: [...new Set(violations.map(({ trace }) => trace.caseId))],
      affectedEvidenceIds: [...new Set(violations.flatMap(({ probe }) => probe.evidenceIds ?? []))],
      relevantRelationshipIds: [...new Set(violations.flatMap(({ probe }) => probe.relationshipIds ?? []))],
      transitions: violations.map(({ trace, probe }) => ({ caseId: trace.caseId, ...(probe.before ? { before: probe.before } : {}), ...(probe.after ? { after: probe.after } : {}) })),
      reasonCodes: [...new Set(violations.flatMap(({ probe }) => probe.reasonCodes ?? []))],
      provenance: violations.flatMap(({ trace, probe }) => probe.provenance ? [{ caseId: trace.caseId, detail: probe.provenance }] : []),
    } satisfies InvariantResult];
  })) as Record<NamedInvariantId, InvariantResult>;
}

export function assertCompleteInvariantTrace(trace: CaseInvariantTrace): void {
  const ids = trace.probes.map((probe) => probe.invariantId);
  if (ids.length !== NAMED_INVARIANT_IDS.length || new Set(ids).size !== NAMED_INVARIANT_IDS.length
    || NAMED_INVARIANT_IDS.some((id) => !ids.includes(id))) throw new Error(`INCOMPLETE_INVARIANT_TRACE:${trace.caseId}`);
}
