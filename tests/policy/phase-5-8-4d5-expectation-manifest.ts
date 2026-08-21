import type { D5ExpectationCorrection, PolicyExpectationField } from './phase-5-8-4d5-types.js';

const reasonByField: Record<PolicyExpectationField, string> = {
  eventAuthority: 'Observed operative risk supplies event authority; non-risk context does not.',
  independentAuthority: 'Independence requires independently authoritative observed evidence, not identity or co-membership alone.',
  protectedEligible: 'Protected eligibility follows the category-specific protected-risk policy.',
  independentConvergence: 'Strict convergence requires multiple independently authoritative observed events.',
  mechanisticConvergence: 'Registered mechanism completion requires its constituents and valid relationship support.',
  likelySafeBlocked: 'Likely-safe requires affirmative legitimacy and remains blocked by material risk or uncertainty.',
  uncertainty: 'Structured uncertainty records material unresolved evidence conditions, not ordinary compatibility alone.',
  reviewRecommended: 'Material unresolved or conflicting evidence requires review.',
  confidenceLimited: 'Material uncertainty, indeterminate authority, or unresolved risk limits confidence.',
};

const invariantByField: Record<PolicyExpectationField, string> = {
  eventAuthority: 'Event authority is observed-risk authority, not generic evidence authority.',
  independentAuthority: 'Distinct identity, composites, duplicates, and corroboration cannot manufacture independence.',
  protectedEligible: 'Protected eligibility is category-specific.',
  independentConvergence: 'Independent convergence requires independently authoritative evidence.',
  mechanisticConvergence: 'Relationship-dependent mechanisms require valid causal support.',
  likelySafeBlocked: 'Likely-safe requires affirmative legitimacy; absence of risk is not legitimacy.',
  uncertainty: 'Compatibility conflict is not automatically EvidenceUncertainty.',
  reviewRecommended: 'Material EvidenceUncertainty may trigger review.',
  confidenceLimited: 'Extraction/model confidence cannot create Fusion authority.',
};

const c = (caseNumber: number, field: PolicyExpectationField, oldValue: boolean, adjudicatedValue: boolean): D5ExpectationCorrection => ({
  caseId: `phase-5-8-3-${String(caseNumber).padStart(2, '0')}`,
  field, oldValue, adjudicatedValue,
  semanticReason: reasonByField[field], governingPolicyInvariant: invariantByField[field],
  artifactReference: 'phase-5-8-4d-v2-phase-5-8-4d3-forensic-001-result.json',
  adjudicationPhase: 'Phase 5.8.4D.4', correctionClass: 'EXPECTATION_SPEC_DEFECT',
});

export const PHASE_5_8_4D5_EXPECTATION_CORRECTIONS: readonly D5ExpectationCorrection[] = Object.freeze([
  c(2,'confidenceLimited',false,true), c(5,'confidenceLimited',false,true), c(6,'confidenceLimited',false,true),
  c(8,'reviewRecommended',false,true), c(8,'confidenceLimited',false,true),
  c(9,'independentAuthority',false,true), c(9,'reviewRecommended',false,true),
  c(10,'independentAuthority',true,false), c(10,'confidenceLimited',false,true),
  c(12,'independentAuthority',true,false), c(12,'protectedEligible',false,true), c(12,'confidenceLimited',false,true),
  c(13,'protectedEligible',false,true), c(14,'protectedEligible',false,true), c(15,'protectedEligible',false,true),
  c(16,'independentConvergence',false,true),
  c(17,'protectedEligible',false,true), c(17,'mechanisticConvergence',true,false), c(18,'protectedEligible',false,true),
  c(19,'independentAuthority',false,true), c(19,'mechanisticConvergence',false,true),
  c(20,'independentAuthority',false,true), c(21,'independentAuthority',false,true), c(22,'independentAuthority',false,true),
  c(24,'likelySafeBlocked',true,false), c(27,'uncertainty',true,false),
  c(28,'reviewRecommended',false,true), c(28,'confidenceLimited',false,true),
  c(29,'mechanisticConvergence',true,false), c(29,'reviewRecommended',false,true), c(29,'confidenceLimited',false,true),
  c(38,'confidenceLimited',false,true), c(39,'protectedEligible',false,true), c(41,'independentAuthority',false,true),
  c(44,'protectedEligible',false,true), c(49,'likelySafeBlocked',false,true), c(52,'confidenceLimited',false,true),
  c(53,'protectedEligible',false,true), c(53,'confidenceLimited',false,true),
  c(54,'protectedEligible',false,true), c(54,'confidenceLimited',false,true), c(55,'confidenceLimited',false,true),
  c(56,'protectedEligible',false,true), c(56,'confidenceLimited',false,true),
  c(57,'mechanisticConvergence',true,false), c(57,'confidenceLimited',false,true), c(58,'uncertainty',true,false),
  c(59,'protectedEligible',false,true), c(59,'confidenceLimited',false,true), c(60,'confidenceLimited',false,true),
]);

