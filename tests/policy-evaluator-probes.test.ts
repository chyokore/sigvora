import { describe, expect, it } from 'vitest';
import type { CanonicalEvidenceEvent, MechanismSupportFact, V2VerdictEligibilityResult } from '../src/fusion-v2/index.js';
import { NAMED_INVARIANT_IDS, type NamedInvariantId } from '../src/policy-evaluator/invariants.js';
import { buildCaseInvariantTrace, type CaseInvariantInput } from '../src/policy-evaluator/probes.js';

const event=(overrides:Partial<CanonicalEvidenceEvent>={}):CanonicalEvidenceEvent=>({id:'e1',identity:{family:'advance_payment',source:{field:'content',location:'synthetic'},anchor:{text:'synthetic'}},primaryKind:'OBSERVED_RISK_EVIDENCE',severity:'medium',observedSeverity:'medium',eventAuthoritySeverity:'medium',claims:[{id:'c1',kind:'OBSERVED_RISK_EVIDENCE',identity:{family:'advance_payment',source:{field:'content',location:'synthetic'},anchor:{text:'synthetic'}},severity:'medium',claim:'synthetic',provenance:{origin:'deterministic_rule',explicitness:'explicit',independence:'undetermined',relatedEvidenceIds:[],sourceField:'content',reliability:'high',protected:false}}],provenances:[{origin:'deterministic_rule',explicitness:'explicit',independence:'undetermined',relatedEvidenceIds:[],sourceField:'content',reliability:'high',protected:false}],...overrides});
const eligibility=():V2VerdictEligibilityResult=>({fraud:{eligible:false,route:null,supportingEvidenceIds:[],explanationCode:'FRAUD_NOT_ELIGIBLE'},suspicious:{eligible:true,route:'meaningful_evidence',supportingEvidenceIds:['e1'],explanationCode:'SUSPICIOUS_ELIGIBLE_CREDIBLE_RISK'},likelySafe:{eligible:false,route:null,supportingEvidenceIds:[],explanationCode:'LIKELY_SAFE_REQUIRES_AFFIRMATIVE_LEGITIMACY'},insufficientEvidence:{eligible:false,route:null,supportingEvidenceIds:[],explanationCode:'INSUFFICIENT_EVIDENCE_NOT_ELIGIBLE'},highestRiskLevel:'LEVEL_2_MEANINGFUL_SIGNAL',highestLegitimacyLevel:'LEGITIMACY_0_NONE',protectedEvidenceIds:[],protectedFindings:[],mechanisticConvergence:[],independentRiskEventIds:[],ladder:[],uncertainty:[],conflicts:[]});
const support=(conflictState:'none'|'conflicted'='none',reliability:'low'|'medium'|'high'='high'):MechanismSupportFact=>({relationshipType:'PAYMENT_FOR',constituentEvidenceIds:['e1','e2'],sourceSpan:{field:'content',start:0,end:10},sourceOccurrence:0,explicitness:'explicit',framingOperative:true,conflictState,origin:'deterministic_rule',reliability,extractionRelationshipIds:['r1']});
const base=():CaseInvariantInput=>({caseId:'synthetic',before:{events:[event()],relationships:[]},after:{events:[event()],relationships:[]},eligibility:eligibility(),uncertainty:[],mechanismSupport:[],compositeClaimIds:new Set(),helperEvidenceIds:new Set()});
const independent=(value:CanonicalEvidenceEvent)=>({...value,independentAuthoritySeverity:'medium' as const});
const mechanism=(value:CaseInvariantInput)=>{value.after.events.push(event({id:'e2',identity:{family:'investment_pressure',source:{field:'content',location:'synthetic'}}})); value.before=structuredClone(value.after); value.eligibility.mechanisticConvergence=[{mechanism:'INVESTMENT_EXTRACTION',constituentEvidenceIds:['e1','e2'],relationshipEvidenceIds:['r1'],independentlyObserved:false,observedConstituents:true,survivesCorroborationRemoval:true,reasonCode:'SYNTHETIC'}];};

const malformed:Record<NamedInvariantId,(value:CaseInvariantInput)=>void>={
  'duplicate-created-independence':v=>{v.after.events=[independent(event({provenances:[{...event().provenances[0]!,independence:'duplicates_existing'}]}))];},
  'corroboration-created-independence':v=>{const e=event({primaryKind:'SEMANTIC_CORROBORATION',claims:[{...event().claims[0]!,kind:'SEMANTIC_CORROBORATION',provenance:{...event().claims[0]!.provenance,origin:'semantic_model',independence:'corroborates_existing'}}]});v.after.events=[independent(e)];},
  'composite-created-independence':v=>{v.after.events=[independent(event())];v.compositeClaimIds=new Set(['c1']);},
  'duplicate-mechanism-slot-reuse':v=>{v.eligibility.mechanisticConvergence=[{mechanism:'INVESTMENT_EXTRACTION',constituentEvidenceIds:['e1','e1'],relationshipEvidenceIds:['r1'],independentlyObserved:false,observedConstituents:true,survivesCorroborationRemoval:true,reasonCode:'SYNTHETIC'}];},
  'causal-sidecar-identity-mutation':v=>{v.after.events[0]!.identity={...v.after.events[0]!.identity,target:'changed'};v.mechanismSupport=[support()];},
  'causal-sidecar-severity-mutation':v=>{v.after.events[0]!.eventAuthoritySeverity='high';v.mechanismSupport=[support()];},
  'causal-sidecar-independence-mutation':v=>{v.after.events[0]!.independentAuthoritySeverity='medium';v.mechanismSupport=[support()];},
  'warning-to-operative-risk-leakage':v=>{v.after.events=[event({identity:{family:'no_upfront_payment',source:{field:'content'}}})];},
  'educational-to-operative-risk-leakage':v=>{v.after.events=[event({identity:{family:'educational_context',source:{field:'content'}}})];},
  'absence-to-legitimacy-leakage':v=>{v.after.events=[event({primaryKind:'ABSENCE_OF_EVIDENCE'})];v.eligibility.likelySafe={eligible:true,route:'affirmative_legitimacy',supportingEvidenceIds:['e1'],explanationCode:'LIKELY_SAFE_ELIGIBLE_AFFIRMATIVE_LEGITIMACY'};},
  'coverage-to-safety-leakage':v=>{v.uncertainty=[{id:'u1',type:'extraction_coverage',materiality:'high',relatedEvidenceIds:[],affectsFraudEscalation:true,affectsSafeEligibility:true,resolvable:true,reasonCode:'SYNTHETIC'}];v.eligibility.likelySafe={eligible:true,route:'affirmative_legitimacy',supportingEvidenceIds:['e1'],explanationCode:'LIKELY_SAFE_ELIGIBLE_AFFIRMATIVE_LEGITIMACY'};},
  'uncertainty-to-risk-leakage':v=>{v.uncertainty=[{id:'e1',type:'semantic_ambiguity',materiality:'high',relatedEvidenceIds:[],affectsFraudEscalation:true,affectsSafeEligibility:true,resolvable:true,reasonCode:'SYNTHETIC'}];},
  'helper-to-independent-risk-leakage':v=>{v.after.events=[independent(event())];v.helperEvidenceIds=new Set(['e1']);},
  'extraction-confidence-authority-leakage':v=>{const claim={...event().claims[0]!,semanticConfidence:.99,provenance:{...event().claims[0]!.provenance,origin:'semantic_model' as const}};v.after.events=[independent(event({claims:[claim]}))];},
  'relationship-confidence-authority-leakage':v=>{mechanism(v);v.mechanismSupport=[support('none','low')];},
  'relationship-conflict-created-authority':v=>{delete v.before.events[0]!.eventAuthoritySeverity;v.mechanismSupport=[support('conflicted')];},
  'relationship-conflict-created-protected-evidence':v=>{v.eligibility.protectedEvidenceIds=['e1'];v.mechanismSupport=[support('conflicted')];},
  'relationship-conflict-created-mechanism-completion':v=>{mechanism(v);v.mechanismSupport=[support('conflicted')];},
};

describe('Phase 5.8.4D.2 semantic invariant probes',()=>{
  it.each(NAMED_INVARIANT_IDS)('%s is zero for a clean synthetic state',(id)=>expect(buildCaseInvariantTrace(base()).probes.find((p)=>p.invariantId===id)?.violated).toBe(false));
  it.each(NAMED_INVARIANT_IDS)('%s fires for its malformed synthetic state',(id)=>{const value=base();malformed[id](value);const trace=buildCaseInvariantTrace(value);expect(trace.probes.find((p)=>p.invariantId===id)?.violated).toBe(true);});
});
