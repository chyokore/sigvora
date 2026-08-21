export type PolicyExpectationField = 'eventAuthority' | 'independentAuthority' | 'protectedEligible' | 'independentConvergence' | 'mechanisticConvergence' | 'likelySafeBlocked' | 'uncertainty' | 'reviewRecommended' | 'confidenceLimited';

export interface D5ExpectationCorrection {
  caseId: string;
  field: PolicyExpectationField;
  oldValue: boolean;
  adjudicatedValue: boolean;
  semanticReason: string;
  governingPolicyInvariant: string;
  artifactReference: 'phase-5-8-4d-v2-phase-5-8-4d3-forensic-001-result.json';
  adjudicationPhase: 'Phase 5.8.4D.4';
  correctionClass: 'EXPECTATION_SPEC_DEFECT';
}

export interface D5ConstructionCorrection {
  caseId: string;
  currentDefect: string;
  authorizedSemanticChange: string;
  fieldsPermittedToChange: readonly string[];
  fieldsProhibitedFromChanging: readonly string[];
  expectedAuthorityConsequence: string;
  expectedProtectionConsequence: string;
  correctionClass: 'CONSTRUCTION_FIDELITY_DEFECT';
}

