import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CanonicalExtractionGraph } from '../src/extraction-v2/canonical-types.js';
import type { ExtractionToFusionHandoff } from '../src/extraction-v2/handoff.js';
import type { EvidenceClaim } from '../src/fusion-v2/evidence.js';
import type { MechanismSupportFact } from '../src/fusion-v2/mechanisms.js';
import type { EvidenceUncertainty } from '../src/fusion-v2/uncertainty.js';
import { assertNoSilentV1Fallback, assessCanonicalGraphIntegrity, validateRuntimeAuthorityFirewall, zeroEvidenceOutcome } from '../src/runtime-v2/authority-firewall.js';
import { FUSION_V2_REFREEZE_BASELINE_5_8_4D8 } from './policy/fusion-v2-refreeze-baseline-5-8-4d8.js';
import {
  RUNTIME_V2_CONTRACT_VERSION, RUNTIME_V2_REASON_CLASS, RUNTIME_V2_STAGE_ORDER, RUNTIME_V2_VERSIONS,
  adaptAnalyzeInputToRuntimeV2, assertNeverRuntimeV2Result, composeFusionUncertainty,
  type RuntimeV2Result,
} from '../src/runtime-v2/contracts.js';

const uncertainty = (id: string, materiality: EvidenceUncertainty['materiality'] = 'medium'): EvidenceUncertainty => ({
  id, type: 'extraction_coverage', materiality, relatedEvidenceIds: [], affectsFraudEscalation: false,
  affectsSafeEligibility: materiality !== 'low', resolvable: true, reasonCode: `TEST_${id.toUpperCase()}`,
});

const claim = (overrides: Partial<EvidenceClaim> = {}): EvidenceClaim => ({
  id: 'claim-1', kind: 'OBSERVED_RISK_EVIDENCE', identity: {
    family: 'credential_request', action: 'share', target: 'password', source: { field: 'content', location: 'segment:content:sentence:0' },
    anchor: { text: 'share password', start: 0, end: 14, occurrence: 0 },
  }, severity: 'high', claim: 'Share password.', evidenceExcerpt: 'share password',
  provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false },
  ...overrides,
});

const graph = (): CanonicalExtractionGraph => ({
  events: [], relationships: [], compositeGroups: [], identityDecisions: [], conflicts: [], sourceEvents: [], sourceRelationships: [],
  sourceObservationCount: 0, canonicalEventCount: 0, sourceRelationshipCount: 0, canonicalRelationshipCount: 0,
  integrity: { danglingReferenceCount: 0, duplicateAssignmentCount: 0, integrityFailureCount: 0, issues: [] },
});

const handoff = (overrides: Partial<ExtractionToFusionHandoff> = {}): ExtractionToFusionHandoff => ({
  claims: [], uncertainty: [], materialReviewUncertainty: [], mechanismSupport: [],
  diagnostics: { mappedEventIds: [], withheldEvents: [], mappedRelationshipIds: [], unmappedRelationships: [], authorityWarnings: [], taxonomyWarnings: [], framingWarnings: [], conflictWarnings: [], unmappedUncertainty: [], materialLimitations: [], compositeGroups: [] },
  ...overrides,
});

const firewall = (claims: EvidenceClaim[], overrides: Partial<Parameters<typeof validateRuntimeAuthorityFirewall>[0]> = {}) => validateRuntimeAuthorityFirewall({
  graph: graph(), claims, composedUncertainty: [], materialReviewUncertainty: [], mechanismSupport: [], ...overrides,
});

describe('Phase 5.8.4D.10 runtime-v2 contract', () => {
  it('adapts existing textual input without implying URL resolution', () => {
    expect(adaptAnalyzeInputToRuntimeV2({ content: 'text', url: 'https://example.test' })).toMatchObject({ inputVersion: 'runtime-v2-text-input-v1', sourceSemantics: 'submitted_text_only' });
  });

  it('freezes the mandatory stage order with the firewall before deduplication', () => {
    expect(RUNTIME_V2_STAGE_ORDER).toEqual(['runtime_input', 'extraction_v2', 'canonical_extraction_graph', 'graph_integrity_gate', 'extraction_to_fusion_handoff', 'uncertainty_composition', 'runtime_authority_firewall', 'evidence_deduplication', 'v2_eligibility', 'final_v2_decision', 'runtime_v2_result']);
  });

  it('retains both uncertainty channels without mutating either', () => {
    const ordinary = uncertainty('ordinary'); const material = uncertainty('material', 'high');
    const result = composeFusionUncertainty(handoff({ uncertainty: [ordinary], materialReviewUncertainty: [material] }));
    expect(result.map((item) => item.id)).toEqual(['ordinary', 'material']);
    expect(result[1]).toMatchObject({ materiality: 'high', reasonCode: 'TEST_MATERIAL' });
    expect(result[0]).not.toBe(ordinary);
  });

  it('does not reinterpret uncertainty as risk or legitimacy evidence', () => {
    const result = composeFusionUncertainty(handoff({ uncertainty: [uncertainty('u')] }));
    expect(result[0]).not.toHaveProperty('kind'); expect(result[0]).not.toHaveProperty('provenance');
  });

  it('fails globally when material review uncertainty is discarded', () => {
    const report = firewall([], { materialReviewUncertainty: [uncertainty('material', 'high')], composedUncertainty: [] });
    expect(report).toMatchObject({ globallySafe: false }); expect(report.issues).toContainEqual(expect.objectContaining({ code: 'MATERIAL_REVIEW_UNCERTAINTY_DISCARDED', scope: 'global' }));
  });

  it('rejects malformed authoritative provenance without repairing it', () => {
    const malformed = claim({ identity: { family: 'credential_request', source: { field: 'content' }, anchor: { start: 4, end: 2 } } });
    expect(firewall([malformed]).rejectedClaimIds).toContain(malformed.id);
  });

  it('rejects helper and unsupported-family leakage at claim scope', () => {
    const helper = claim({ id: 'helper' }); const unsupported = claim({ id: 'unsupported', identity: { family: 'other', source: { field: 'content', location: 's' }, anchor: { start: 0, end: 1 } } });
    const report = firewall([helper, unsupported], { helperClaimIds: new Set(['helper']) });
    expect(report.rejectedClaimIds).toEqual(expect.arrayContaining(['helper', 'unsupported']));
  });

  it('rejects extraction/model confidence as authority', () => {
    const confident = claim({ semanticConfidence: 1 });
    expect(firewall([confident]).issues).toContainEqual(expect.objectContaining({ code: 'CONFIDENCE_AUTHORITY_LEAKAGE' }));
  });

  it('rejects semantic claims masquerading as deterministic independent observations', () => {
    const semantic = claim({ provenance: { ...claim().provenance, origin: 'semantic_model' } });
    expect(firewall([semantic]).issues).toContainEqual(expect.objectContaining({ code: 'SEMANTIC_AUTHORITY_MASQUERADE' }));
  });

  it('rejects authority manufactured by relationships, unresolved identity, or composites', () => {
    const a = claim({ id: 'relationship' }); const b = claim({ id: 'unresolved' }); const c = claim({ id: 'composite' });
    const report = firewall([a, b, c], { relationshipDerivedClaimIds: new Set(['relationship']), unresolvedIdentityClaimIds: new Set(['unresolved']), compositeClaimIds: new Set(['composite']) });
    expect(report.rejectedClaimIds).toEqual(expect.arrayContaining(['relationship', 'unresolved', 'composite']));
  });

  it('rejects absence of evidence represented as affirmative legitimacy', () => {
    const absence = claim({ kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', identity: { family: 'absence_of_risk_indicator', source: { field: 'content', location: 's' }, anchor: { start: 0, end: 1 } } });
    expect(firewall([absence]).issues).toContainEqual(expect.objectContaining({ code: 'ABSENCE_OF_EVIDENCE_AS_LEGITIMACY' }));
  });

  it('rejects sidecar mutation fields and unresolved mechanism constituents globally', () => {
    const evidence = claim();
    const sidecar = { relationshipType: 'REQUIRED_FOR', constituentEvidenceIds: ['event:missing'], sourceSpan: { field: 'content', start: 0, end: 2 }, sourceOccurrence: 0, explicitness: 'explicit', framingOperative: true, conflictState: 'none', origin: 'deterministic_rule', reliability: 'high', extractionRelationshipIds: ['r'], severity: 'high' } as unknown as MechanismSupportFact;
    const report = firewall([evidence], { mechanismSupport: [sidecar] });
    expect(report.globallySafe).toBe(false);
    expect(report.issues.map((item) => item.code)).toEqual(expect.arrayContaining(['MECHANISM_SIDECAR_MUTATION_FIELD', 'UNRESOLVED_MECHANISM_CONSTITUENT']));
  });

  it('keeps zero evidence distinct from legitimacy and preserves partial uncertainty', () => {
    expect(zeroEvidenceOutcome(handoff())).toBe('insufficient_evidence');
    expect(zeroEvidenceOutcome(handoff({ materialReviewUncertainty: [uncertainty('partial', 'high')] }))).toBe('material_uncertainty');
    expect(zeroEvidenceOutcome(handoff({ claims: [claim({ kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' })] }))).toBe('affirmative_legitimacy_present');
  });

  it('treats graph integrity failures as global and closed', () => {
    const invalid = graph(); invalid.integrity.integrityFailureCount = 1;
    expect(assessCanonicalGraphIntegrity(invalid)).toContainEqual(expect.objectContaining({ scope: 'global', code: 'GRAPH_REPORTED_INTEGRITY_FAILURE' }));
  });

  it('treats canonical count and provenance/source mismatches as global failures', () => {
    const invalid = graph();
    invalid.events.push({ canonicalEventId: 'canonical:1', family: 'credential_request', primitiveTypes: ['credential'], actions: ['share'], targets: ['password'], actors: [], actorRoles: [], recipients: [], mechanisms: [], sourceObservationIds: [], sourceOccurrences: [{ field: 'content', segmentId: 's', originalStart: 0, originalEnd: 2, normalizedStart: 0, normalizedEnd: 2, evidenceText: 'pw' }], framingProfiles: [], extractorObservations: [], relationshipIds: [], composite: false, identityStatus: 'single', mergeHistory: [], diagnostics: [] });
    expect(assessCanonicalGraphIntegrity(invalid).map((item) => item.code)).toEqual(expect.arrayContaining(['PROVENANCE_SOURCE_MISMATCH', 'GRAPH_COUNT_MISMATCH']));
  });

  it('requires any future V1 fallback to be explicit', () => {
    expect(() => assertNoSilentV1Fallback({ requestedMode: 'fusion_v2', executedMode: 'deterministic_v1', fallbackUsed: false })).toThrow('explicit');
    expect(() => assertNoSilentV1Fallback({ requestedMode: 'fusion_v2', executedMode: 'deterministic_v1', fallbackUsed: true, fallbackReason: 'operator_requested' })).not.toThrow();
  });

  it('classifies the closed failure/degraded taxonomy', () => {
    expect(RUNTIME_V2_REASON_CLASS).toEqual({ invalid_input: 'fatal', extraction_failure: 'fatal', graph_integrity_failure: 'fatal', authority_firewall_failure: 'fatal', unsupported_evidence: 'degraded', insufficient_evidence: 'analytical_outcome', material_uncertainty: 'degraded', internal_processing_failure: 'fatal' });
  });

  it('requires complete version metadata and exhaustively discriminates result states', () => {
    expect(RUNTIME_V2_VERSIONS).toMatchObject({ runtimeContract: RUNTIME_V2_CONTRACT_VERSION, extractionBoundary: expect.any(String), handoffBoundary: expect.any(String), fusionPolicyBaseline: 'fusion-v2-refreeze-5.8.4D.8' });
    const consume = (result: RuntimeV2Result): string => {
      switch (result.status) { case 'success': return result.decision.label; case 'degraded': return result.reasonCodes[0] ?? 'degraded'; case 'failure': return result.safeError.code; default: return assertNeverRuntimeV2Result(result); }
    };
    expect(typeof consume).toBe('function');
  });

  it('keeps every D.8-pinned Fusion V2 source hash unchanged', () => {
    for (const [path, expected] of Object.entries(FUSION_V2_REFREEZE_BASELINE_5_8_4D8.fusionSourceSha256)) {
      expect(createHash('sha256').update(readFileSync(path)).digest('hex'), path).toBe(expected);
    }
  });
});
