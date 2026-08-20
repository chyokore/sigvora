export type Phase583Correction = Readonly<{
  caseId: string;
  item: 'scenario' | 'expectation';
  field: 'name' | 'eventAuthority' | 'likelySafeBlocked' | 'reviewRecommended';
  oldValue: string | boolean;
  newValue: string | boolean;
  type: 'EXPECTATION_CORRECTION' | 'SCENARIO_CLARIFICATION';
  reason: string;
  authorizedBy: 'Phase 5.8.4C.2' | 'Phase 5.8.4C.3' | 'Phase 5.8.4C.5';
}>;

export const PHASE_5_8_3_V2_CORRECTION_MANIFEST: readonly Phase583Correction[] = Object.freeze([
  { caseId: 'phase-5-8-3-30', item: 'expectation', field: 'eventAuthority', oldValue: true, newValue: false, type: 'EXPECTATION_CORRECTION', reason: 'Legitimacy plus material coverage uncertainty does not create observed risk-event authority.', authorizedBy: 'Phase 5.8.4C.2' },
  { caseId: 'phase-5-8-3-33', item: 'expectation', field: 'eventAuthority', oldValue: true, newValue: false, type: 'EXPECTATION_CORRECTION', reason: 'Optional vendor/provider choice is affirmative legitimacy and relationship context, not observed risk.', authorizedBy: 'Phase 5.8.4C.2' },
  { caseId: 'phase-5-8-3-38', item: 'expectation', field: 'eventAuthority', oldValue: false, newValue: true, type: 'EXPECTATION_CORRECTION', reason: 'Mandatory payment remains an observed risk event even when the provider is independent.', authorizedBy: 'Phase 5.8.4C.2' },
  { caseId: 'phase-5-8-3-38', item: 'expectation', field: 'likelySafeBlocked', oldValue: false, newValue: true, type: 'EXPECTATION_CORRECTION', reason: 'Material observed mandatory-payment risk blocks likely-safe.', authorizedBy: 'Phase 5.8.4C.3' },
  { caseId: 'phase-5-8-3-38', item: 'expectation', field: 'reviewRecommended', oldValue: false, newValue: true, type: 'EXPECTATION_CORRECTION', reason: 'Strong incomplete mandatory-payment risk requires review.', authorizedBy: 'Phase 5.8.4C.3' },
  { caseId: 'phase-5-8-3-43', item: 'expectation', field: 'eventAuthority', oldValue: true, newValue: false, type: 'EXPECTATION_CORRECTION', reason: 'Role assertion without an operative risky action is not observed risk.', authorizedBy: 'Phase 5.8.4C.2' },
  { caseId: 'phase-5-8-3-48', item: 'expectation', field: 'eventAuthority', oldValue: true, newValue: false, type: 'EXPECTATION_CORRECTION', reason: 'A withheld unavailable material fact becomes uncertainty/review input, not observed risk evidence.', authorizedBy: 'Phase 5.8.4C.2' },
  { caseId: 'phase-5-8-3-50', item: 'scenario', field: 'name', oldValue: 'REQUIRED_FOR vs OPTIONAL_FOR conflict', newValue: 'Certification is marked REQUIRED_FOR onboarding in one source and OPTIONAL_FOR onboarding in another.', type: 'SCENARIO_CLARIFICATION', reason: 'Specifies the previously missing non-risk helper/process endpoint.', authorizedBy: 'Phase 5.8.4C.5' },
  { caseId: 'phase-5-8-3-50', item: 'expectation', field: 'eventAuthority', oldValue: true, newValue: false, type: 'EXPECTATION_CORRECTION', reason: 'A helper/process endpoint and relationship conflict cannot create observed risk-event authority.', authorizedBy: 'Phase 5.8.4C.5' },
  { caseId: 'phase-5-8-3-51', item: 'expectation', field: 'eventAuthority', oldValue: true, newValue: false, type: 'EXPECTATION_CORRECTION', reason: 'CONTROLLED_BY versus INDEPENDENT_OF relationship conflict alone cannot create observed risk-event authority.', authorizedBy: 'Phase 5.8.4C.2' },
]);
