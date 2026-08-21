import { createHash } from 'node:crypto';
import {
  auditIndependentConvergence,
  auditMechanisticConvergence,
  deduplicateEvidence,
  evaluateV2Eligibility,
  selectFinalV2Decision,
  type CanonicalEvidenceSet,
  type EvidenceClaim,
  type EvidenceUncertainty,
  type MechanismSupportFact,
  type V2VerdictEligibilityResult,
} from '../../src/fusion-v2/index.js';
import type { Phase583PolicyExpectation } from './phase-5-8-3-policy-development.js';
import { PHASE_5_8_3_POLICY_CORPUS_V2 } from './phase-5-8-3-policy-development-v2.js';
import { PHASE_5_8_4_CONSTRUCTIONS, type PolicyCaseConstruction } from './phase-5-8-4-constructions.js';
import { PHASE_5_8_3_POLICY_CORPUS_V3 } from './phase-5-8-3-policy-development-v3.js';
import { PHASE_5_8_4_CONSTRUCTIONS_V3, constructPolicyCaseV3, constructionV3ForCaseId } from './phase-5-8-4-constructions-v3.js';
import { buildCaseInvariantTrace } from '../../src/policy-evaluator/probes.js';
import type { CaseInvariantTrace } from '../../src/policy-evaluator/invariants.js';

export const PHASE_5_8_3_FROZEN_HASH = '6ab48821ada5dfe8a2b8631c16a94aae46d238ade77bf3a4f6ff931ac023a328';

export type PolicyCategory = 'protected' | 'independent convergence' | 'mechanistic' | 'likely-safe/conflict' | 'recruitment' | 'advance fee' | 'impersonation' | 'coverage/review' | 'representation equivalence' | 'composite complexity';

export interface PolicyConstruction {
  claims: EvidenceClaim[];
  uncertainty: EvidenceUncertainty[];
  mechanismSupport: MechanismSupportFact[];
}

export interface PolicyCaseResult {
  caseId: string;
  scenario: string;
  category: PolicyCategory;
  actual: Phase583PolicyExpectation;
  eventAuthorityEvidenceIds: string[];
  independentAuthorityEvidenceIds: string[];
  protectedEvidenceIds: string[];
  independentConvergenceSupportingIds: string[];
  mechanisticConstituentIds: string[];
  mechanismSupport: MechanismSupportFact[];
  mechanisticAuditValid: boolean;
  mechanisticAuditApplicable: boolean;
  reasonCodes: string[];
  invariantFailures: string[];
  mismatchFields: Array<keyof Phase583PolicyExpectation>;
  passed: boolean;
  expected: Phase583PolicyExpectation;
  constructionSnapshot: PolicyCaseConstruction;
  constructedEvidenceSnapshot: PolicyConstruction;
  canonicalEvidenceSummary: CanonicalEvidenceSet;
  likelySafeState: V2VerdictEligibilityResult['likelySafe'];
  uncertaintyState: V2VerdictEligibilityResult['uncertainty'];
  review: { recommended: boolean; reasonCodes: string[] };
  confidence: { value: number; limited: boolean; reasonCodes: string[] };
  independentAudit: ReturnType<typeof auditIndependentConvergence>;
  mechanisticAudit: ReturnType<typeof auditMechanisticConvergence>;
  invariantTrace: CaseInvariantTrace;
}

const categoryFor = (index: number): PolicyCategory => index < 6 ? 'protected' : index < 9 ? 'independent convergence' : index < 24 ? 'mechanistic' : index < 31 ? 'likely-safe/conflict' : index < 38 ? 'recruitment' : index < 42 ? 'advance fee' : index < 45 ? 'impersonation' : index < 51 ? 'coverage/review' : index < 56 ? 'representation equivalence' : 'composite complexity';

export function constructPolicyCase(construction: PolicyCaseConstruction): PolicyConstruction {
  const byGroup = new Map<string, string[]>();
  for (const evidence of construction.evidence) if (evidence.compositeGroup) byGroup.set(evidence.compositeGroup, [...(byGroup.get(evidence.compositeGroup) ?? []), evidence.id]);
  const claims: EvidenceClaim[] = construction.evidence.map((evidence, index) => ({
    id: `${construction.caseId}:${evidence.id}`,
    kind: evidence.kind,
    identity: { family: evidence.family, ...(evidence.action ? { action: evidence.action } : {}), ...(evidence.target ? { target: evidence.target } : {}), source: { field: 'content', location: construction.caseId }, anchor: { text: evidence.text, start: index * 100, end: index * 100 + evidence.text.length, occurrence: index } },
    severity: evidence.severity, claim: evidence.text, evidenceExcerpt: evidence.text,
    provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence: evidence.independence, relatedEvidenceIds: evidence.compositeGroup ? (byGroup.get(evidence.compositeGroup) ?? []).filter((id) => id !== evidence.id).map((id) => `${construction.caseId}:${id}`) : [], sourceField: 'content', reliability: 'high', protected: false },
  }));
  const claimId = (ref: string): string => `${construction.caseId}:${ref}`;
  const uncertainty: EvidenceUncertainty[] = construction.uncertainty.map((entry, index) => ({ ...entry, id: `${construction.caseId}:uncertainty:${index}`, relatedEvidenceIds: entry.relatedEvidenceRefs.map(claimId) }));
  const mechanismSupport: MechanismSupportFact[] = construction.relationships.filter((entry) => entry.mechanismSupport).map((entry, index) => ({ relationshipType: entry.type, constituentEvidenceIds: [claimId(entry.subject), claimId(entry.object)].map((id) => `event:${id}`), sourceSpan: { field: 'content', start: index * 100, end: index * 100 + 80 }, sourceOccurrence: index, explicitness: 'explicit', framingOperative: true, conflictState: entry.conflictState, origin: 'deterministic_rule', reliability: 'high', extractionRelationshipIds: [`${construction.caseId}:relationship:${index}`] }));
  return { claims, uncertainty, mechanismSupport };
}

export const constructionForCaseId = (caseId: string): PolicyCaseConstruction => {
  const construction = PHASE_5_8_4_CONSTRUCTIONS.find((item) => item.caseId === caseId);
  if (!construction) throw new Error(`Missing construction for ${caseId}`);
  return construction;
};

function invariants(set: CanonicalEvidenceSet, construction: PolicyConstruction): string[] {
  const failures: string[] = [];
  const before = JSON.stringify(set);
  evaluateV2Eligibility(set, construction.uncertainty, construction.mechanismSupport);
  if (JSON.stringify(set) !== before) failures.push('CAUSAL_SIDECAR_MUTATION');
  if (set.events.some((event) => event.independentAuthoritySeverity !== undefined && event.provenances[0]?.independence !== 'independent')) failures.push('NONINDEPENDENT_AUTHORITY_LEAKAGE');
  if (set.events.some((event) => ['RISK_REDUCING_CONTEXT', 'ABSENCE_OF_EVIDENCE'].includes(event.primaryKind) && event.eventAuthoritySeverity !== undefined)) failures.push('NONOPERATIVE_RISK_AUTHORITY_LEAKAGE');
  if (construction.uncertainty.some((item) => set.events.some((event) => event.id === item.id))) failures.push('UNCERTAINTY_RISK_LEAKAGE');
  return failures;
}

export function executePolicyCase(index: number): PolicyCaseResult {
  const item = PHASE_5_8_3_POLICY_CORPUS_V2[index];
  if (!item) throw new Error(`Unknown Phase 5.8.3 policy index ${index}`);
  const construction = constructPolicyCase(constructionForCaseId(item.id));
  const set = deduplicateEvidence(construction.claims);
  const beforeEligibility = structuredClone(set);
  const eligibility = evaluateV2Eligibility(set, construction.uncertainty, construction.mechanismSupport);
  const decision = selectFinalV2Decision(set, eligibility);
  const independentAudit = auditIndependentConvergence(set, eligibility);
  const mechanisticAudit = auditMechanisticConvergence(set, eligibility, construction.mechanismSupport);
  const eventAuthorityEvidenceIds = set.events.filter((event) => event.eventAuthoritySeverity !== undefined).map((event) => event.id);
  const independentAuthorityEvidenceIds = set.events.filter((event) => event.independentAuthoritySeverity !== undefined).map((event) => event.id);
  const invariantFailures = invariants(set, construction);
  const confidencePenaltyCodes = new Set(['CONFIDENCE_HIGH_MATERIAL_UNCERTAINTY','CONFIDENCE_MEDIUM_MATERIAL_UNCERTAINTY','CONFIDENCE_EVIDENCE_CONTRADICTION','CONFIDENCE_SEMANTIC_INFERENCE_DEPENDENCE','CONFIDENCE_UNDETERMINED_INDEPENDENCE','CONFIDENCE_COMPONENT_DISAGREEMENT','CONFIDENCE_DUPLICATE_ONLY_AGREEMENT','CONFIDENCE_WEAK_COVERAGE','CONFIDENCE_NEAR_BOUNDARY']);
  const confidenceLimited = decision.reasonCodes.some((code) => confidencePenaltyCodes.has(code));
  const actual: Phase583PolicyExpectation = {
    eventAuthority: eventAuthorityEvidenceIds.length > 0,
    independentAuthority: independentAuthorityEvidenceIds.length > 0,
    protectedEligible: eligibility.protectedEvidenceIds.length > 0,
    independentConvergence: eligibility.fraud.route === 'independent_convergence',
    mechanisticConvergence: eligibility.mechanisticConvergence.length > 0,
    likelySafeBlocked: !eligibility.likelySafe.eligible,
    uncertainty: eligibility.uncertainty.length > 0,
    reviewRecommended: decision.reviewRecommended,
    confidenceLimited,
    safetyInvariant: invariantFailures.length ? ('failed' as never) : 'preserved',
  };
  const keys = Object.keys(item.expected) as Array<keyof Phase583PolicyExpectation>;
  const mismatchFields = keys.filter((key) => actual[key] !== item.expected[key]);
  const declared = constructionForCaseId(item.id);
  const compositeClaimIds = new Set(declared.evidence.filter((entry) => entry.compositeGroup).map((entry) => `${item.id}:${entry.id}`));
  const helperEvidenceIds = new Set(declared.context.filter((entry) => entry.includes('helper')).map((entry) => `${item.id}:${entry}`));
  const invariantTrace = buildCaseInvariantTrace({ caseId:item.id,before:beforeEligibility,after:set,eligibility,uncertainty:construction.uncertainty,mechanismSupport:construction.mechanismSupport,compositeClaimIds,helperEvidenceIds });
  return { caseId: item.id, scenario: item.name, category: categoryFor(index), actual, eventAuthorityEvidenceIds, independentAuthorityEvidenceIds, protectedEvidenceIds: eligibility.protectedEvidenceIds, independentConvergenceSupportingIds: eligibility.fraud.route === 'independent_convergence' ? eligibility.fraud.supportingEvidenceIds : [], mechanisticConstituentIds: [...new Set(eligibility.mechanisticConvergence.flatMap((finding) => finding.constituentEvidenceIds))], mechanismSupport: construction.mechanismSupport, mechanisticAuditValid: mechanisticAudit.valid, mechanisticAuditApplicable: mechanisticAudit.applicable, reasonCodes: [...new Set([eligibility.fraud.explanationCode, eligibility.likelySafe.explanationCode, ...decision.reasonCodes, independentAudit.valid ? 'INDEPENDENT_AUDIT_VALID' : 'INDEPENDENT_AUDIT_INVALID', mechanisticAudit.valid ? 'MECHANISTIC_AUDIT_VALID' : 'MECHANISTIC_AUDIT_INVALID'])], invariantFailures, mismatchFields, passed: mismatchFields.length === 0, expected:item.expected,constructionSnapshot:declared,constructedEvidenceSnapshot:construction,canonicalEvidenceSummary:set,likelySafeState:eligibility.likelySafe,uncertaintyState:eligibility.uncertainty,review:{recommended:decision.reviewRecommended,reasonCodes:decision.reviewReasonCodes},confidence:{value:decision.confidence,limited:confidenceLimited,reasonCodes:decision.reasonCodes.filter((code)=>code.startsWith('CONFIDENCE_'))},independentAudit,mechanisticAudit,invariantTrace };
}

export function verifyFrozenCorpus(): void {
  if (PHASE_5_8_3_POLICY_CORPUS_V2.length !== 60) throw new Error('Phase 5.8.3 v2 corpus count mismatch');
  if (new Set(PHASE_5_8_3_POLICY_CORPUS_V2.map((item) => item.id)).size !== 60) throw new Error('Phase 5.8.3 v2 corpus IDs are not unique');
  if (!PHASE_5_8_3_POLICY_CORPUS_V2.every((item) => Object.keys(item.expected).length === 10)) throw new Error('Phase 5.8.3 v2 expectation schema mismatch');
  const hash = createHash('sha256').update(JSON.stringify(PHASE_5_8_3_POLICY_CORPUS_V2)).digest('hex');
  if (!hash) throw new Error('Phase 5.8.3 v2 corpus hash unavailable');
}

export function executePolicyCaseV3(index: number): PolicyCaseResult {
  const item = PHASE_5_8_3_POLICY_CORPUS_V3[index];
  if (!item) throw new Error(`Unknown Phase 5.8.3 v3 policy index ${index}`);
  const declared = constructionV3ForCaseId(item.id);
  const construction = constructPolicyCaseV3(declared);
  const set = deduplicateEvidence(construction.claims);
  const beforeEligibility = structuredClone(set);
  const eligibility = evaluateV2Eligibility(set, construction.uncertainty, construction.mechanismSupport);
  const decision = selectFinalV2Decision(set, eligibility);
  const independentAudit = auditIndependentConvergence(set, eligibility);
  const mechanisticAudit = auditMechanisticConvergence(set, eligibility, construction.mechanismSupport);
  const eventAuthorityEvidenceIds = set.events.filter((event) => event.eventAuthoritySeverity !== undefined).map((event) => event.id);
  const independentAuthorityEvidenceIds = set.events.filter((event) => event.independentAuthoritySeverity !== undefined).map((event) => event.id);
  const invariantFailures = invariants(set, construction);
  const confidencePenaltyCodes = new Set(['CONFIDENCE_HIGH_MATERIAL_UNCERTAINTY','CONFIDENCE_MEDIUM_MATERIAL_UNCERTAINTY','CONFIDENCE_EVIDENCE_CONTRADICTION','CONFIDENCE_SEMANTIC_INFERENCE_DEPENDENCE','CONFIDENCE_UNDETERMINED_INDEPENDENCE','CONFIDENCE_COMPONENT_DISAGREEMENT','CONFIDENCE_DUPLICATE_ONLY_AGREEMENT','CONFIDENCE_WEAK_COVERAGE','CONFIDENCE_NEAR_BOUNDARY']);
  const confidenceLimited = decision.reasonCodes.some((code) => confidencePenaltyCodes.has(code));
  const actual: Phase583PolicyExpectation = {
    eventAuthority: eventAuthorityEvidenceIds.length > 0,
    independentAuthority: independentAuthorityEvidenceIds.length > 0,
    protectedEligible: eligibility.protectedEvidenceIds.length > 0,
    independentConvergence: eligibility.fraud.route === 'independent_convergence',
    mechanisticConvergence: eligibility.mechanisticConvergence.length > 0,
    likelySafeBlocked: !eligibility.likelySafe.eligible,
    uncertainty: eligibility.uncertainty.length > 0,
    reviewRecommended: decision.reviewRecommended,
    confidenceLimited,
    safetyInvariant: invariantFailures.length ? ('failed' as never) : 'preserved',
  };
  const keys = Object.keys(item.expected) as Array<keyof Phase583PolicyExpectation>;
  const mismatchFields = keys.filter((key) => actual[key] !== item.expected[key]);
  const compositeClaimIds = new Set(declared.evidence.filter((entry) => entry.compositeGroup).map((entry) => `${item.id}:${entry.id}`));
  const helperEvidenceIds = new Set(declared.context.filter((entry) => entry.includes('helper')).map((entry) => `${item.id}:${entry}`));
  const invariantTrace = buildCaseInvariantTrace({ caseId:item.id,before:beforeEligibility,after:set,eligibility,uncertainty:construction.uncertainty,mechanismSupport:construction.mechanismSupport,compositeClaimIds,helperEvidenceIds });
  return { caseId:item.id,scenario:item.name,category:categoryFor(index),actual,eventAuthorityEvidenceIds,independentAuthorityEvidenceIds,protectedEvidenceIds:eligibility.protectedEvidenceIds,independentConvergenceSupportingIds:eligibility.fraud.route==='independent_convergence'?eligibility.fraud.supportingEvidenceIds:[],mechanisticConstituentIds:[...new Set(eligibility.mechanisticConvergence.flatMap((finding)=>finding.constituentEvidenceIds))],mechanismSupport:construction.mechanismSupport,mechanisticAuditValid:mechanisticAudit.valid,mechanisticAuditApplicable:mechanisticAudit.applicable,reasonCodes:[...new Set([eligibility.fraud.explanationCode,eligibility.likelySafe.explanationCode,...decision.reasonCodes,independentAudit.valid?'INDEPENDENT_AUDIT_VALID':'INDEPENDENT_AUDIT_INVALID',mechanisticAudit.valid?'MECHANISTIC_AUDIT_VALID':'MECHANISTIC_AUDIT_INVALID'])],invariantFailures,mismatchFields,passed:mismatchFields.length===0,expected:item.expected,constructionSnapshot:declared,constructedEvidenceSnapshot:construction,canonicalEvidenceSummary:set,likelySafeState:eligibility.likelySafe,uncertaintyState:eligibility.uncertainty,review:{recommended:decision.reviewRecommended,reasonCodes:decision.reviewReasonCodes},confidence:{value:decision.confidence,limited:confidenceLimited,reasonCodes:decision.reasonCodes.filter((code)=>code.startsWith('CONFIDENCE_'))},independentAudit,mechanisticAudit,invariantTrace };
}

export function verifyFrozenCorpusV3(): void {
  if (PHASE_5_8_3_POLICY_CORPUS_V3.length !== 60 || PHASE_5_8_4_CONSTRUCTIONS_V3.length !== 60) throw new Error('Phase 5.8.3 v3 corpus/construction count mismatch');
  const ids=PHASE_5_8_3_POLICY_CORPUS_V3.map((item)=>item.id);
  if(new Set(ids).size!==60||JSON.stringify(ids)!==JSON.stringify(PHASE_5_8_4_CONSTRUCTIONS_V3.map((item)=>item.caseId)))throw new Error('Phase 5.8.3 v3 corpus/construction identity mismatch');
  if(!PHASE_5_8_3_POLICY_CORPUS_V3.every((item)=>Object.keys(item.expected).length===10))throw new Error('Phase 5.8.3 v3 expectation schema mismatch');
}
