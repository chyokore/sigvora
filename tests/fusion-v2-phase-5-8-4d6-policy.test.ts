import { describe, expect, it } from 'vitest';
import { assessCompatibility, auditMechanisticConvergence, deduplicateEvidence, evaluateMechanisticConvergence, evaluateV2Eligibility, selectFinalV2Decision, type EvidenceClaim, type MechanismSupportFact } from '../src/fusion-v2/index.js';
import { buildCaseInvariantTrace } from '../src/policy-evaluator/probes.js';
import { NAMED_INVARIANT_IDS } from '../src/policy-evaluator/invariants.js';

const claim=(id:string,family:EvidenceClaim['identity']['family'],severity:EvidenceClaim['severity'],text:string,independence:EvidenceClaim['provenance']['independence']='independent',kind:EvidenceClaim['kind']='OBSERVED_RISK_EVIDENCE'):EvidenceClaim=>({ id,kind,identity:{family,source:{field:'content',location:'d6-synthetic'},anchor:{text,start:id.length*10,end:id.length*10+text.length,occurrence:id.length}},severity,claim:text,evidenceExcerpt:text,provenance:{origin:'deterministic_rule',explicitness:'explicit',independence,relatedEvidenceIds:[],sourceField:'content',reliability:'high',protected:false} });
const mechanismSet=(actionText='Invest now.')=>deduplicateEvidence([claim('return','unrealistic_return','high','Guaranteed return.'),claim('payment','investment_pressure','medium',actionText)]);
const support=(ids:string[],extras:Partial<MechanismSupportFact>={}):MechanismSupportFact=>({relationshipType:'PAYMENT_FOR',constituentEvidenceIds:ids,sourceSpan:{field:'content',start:0,end:40},sourceOccurrence:0,explicitness:'explicit',framingOperative:true,conflictState:'none',origin:'deterministic_rule',reliability:'high',extractionRelationshipIds:['relationship:valid'],...extras});

describe('Phase 5.8.4D.6 refund credential vocabulary',()=>{
  const refundResult=(text:string)=>{const set=deduplicateEvidence([claim('refund','advance_payment','high','A refund is available.'),claim('action','credential_request','high',text)]);return {set,findings:evaluateMechanisticConvergence(set,[support(set.events.map((event)=>event.id),{relationshipType:'REQUIRED_FOR'})])};};
  it.each(['Share your OTP to receive the refund.','Send the one-time password to receive the refund.','Provide the authentication code to process the refund.','Share the verification code to receive the refund.'])('recognizes explicit sensitive code request: %s',(text)=>expect(refundResult(text).findings.map((entry)=>entry.mechanism)).toContain('REFUND_EXTRACTION'));
  it.each(['Verify your account for the refund.','Complete KYC for the refund.'])('does not treat generic verification as credential extraction: %s',(text)=>expect(refundResult(text).findings).toHaveLength(0));
  it('retains OTP protected status',()=>{const {set}=refundResult('Share your OTP to receive the refund.');expect(evaluateV2Eligibility(set).protectedFindings).toContainEqual(expect.objectContaining({category:'SUSPICIOUS_CREDENTIAL_REQUEST'}));});
});

describe('Phase 5.8.4D.6 causal support runtime and audit alignment',()=>{
  const outcome=(facts:MechanismSupportFact[])=>{const set=mechanismSet();const eligibility=evaluateV2Eligibility(set,[],facts);return {set,eligibility,audit:auditMechanisticConvergence(set,eligibility,facts)};};
  it('accepts valid causal support',()=>{const set=mechanismSet();const x=outcome([support(set.events.map((event)=>event.id))]);expect(x.eligibility.mechanisticConvergence).toHaveLength(1);expect(x.audit).toMatchObject({applicable:true,valid:true,causalSupportValid:true});});
  it('rejects missing required causal support',()=>expect(outcome([])).toMatchObject({eligibility:{mechanisticConvergence:[]},audit:{applicable:false,valid:true}}));
  it.each([
    ['conflicted',(ids:string[])=>support(ids,{conflictState:'conflicted'})],
    ['malformed',(ids:string[])=>support(ids,{sourceSpan:{field:'content',start:4,end:4}})],
    ['non-traceable',(ids:string[])=>support(ids,{extractionRelationshipIds:[]})],
    ['relationship-incompatible',(ids:string[])=>support(ids,{relationshipType:'OPTIONAL_FOR'})],
  ])('rejects %s required support',(_name,make)=>{const set=mechanismSet();const x=outcome([make(set.events.map((event)=>event.id))]);expect(x.eligibility.mechanisticConvergence).toHaveLength(0);expect(x.audit).toMatchObject({applicable:false,valid:true});});
  it('does not let an unrelated conflict suppress valid support',()=>{const set=mechanismSet();const ids=set.events.map((event)=>event.id);const unrelated=support(['event:unrelated-a','event:unrelated-b'],{conflictState:'conflicted',extractionRelationshipIds:['unrelated']});const x=outcome([support(ids),unrelated]);expect(x.eligibility.mechanisticConvergence).toHaveLength(1);expect(x.audit.valid).toBe(true);});
  it('retains an explicitly established constituent-text route',()=>{const set=mechanismSet('Invest now to activate the return.');expect(evaluateMechanisticConvergence(set)).toHaveLength(1);});
  it('keeps audit rejection for removing support from an already established supported finding',()=>{const set=mechanismSet();const fact=support(set.events.map((event)=>event.id));const eligibility=evaluateV2Eligibility(set,[],[fact]);expect(auditMechanisticConvergence(set,eligibility,[])).toMatchObject({applicable:true,valid:false,causalSupportValid:false});});
  it('prevents relationship conflict from creating mechanism completion without changing all 18 probes',()=>{const set=mechanismSet();const fact=support(set.events.map((event)=>event.id),{conflictState:'conflicted'});const eligibility=evaluateV2Eligibility(set,[],[fact]);const trace=buildCaseInvariantTrace({caseId:'d6-conflict',before:structuredClone(set),after:set,eligibility,uncertainty:[],mechanismSupport:[fact],compositeClaimIds:new Set(),helperEvidenceIds:new Set()});expect(trace.probes).toHaveLength(NAMED_INVARIANT_IDS.length);expect(trace.probes.find((probe)=>probe.invariantId==='relationship-conflict-created-mechanism-completion')?.violated).toBe(false);expect(trace.probes.every((probe)=>!probe.violated)).toBe(true);});
});

describe('Phase 5.8.4D.6 Level-1 urgency compatibility boundary',()=>{
  const compatibility=(risk:EvidenceClaim,legitimacy=claim('legit','standard_process','low','Use the documented official process.','independent','AFFIRMATIVE_LEGITIMACY_EVIDENCE'))=>{const set=deduplicateEvidence([risk,legitimacy]);return assessCompatibility(set.events.find((event)=>event.identity.family===risk.identity.family)!,set.events.find((event)=>event.identity.family==='standard_process')!);};
  it.each(['Applications close at the ordinary published deadline.','The normal onboarding deadline is Friday.','Standard promotional timing ends Friday.'])('allows benign ordinary timing: %s',(text)=>expect(compatibility(claim('urgency','urgency','low',text))).toMatchObject({compatibility:'coexists',reasonCode:'ORDINARY_LEVEL_1_URGENCY_COMPATIBLE_WITH_STANDARD_PROCESS'}));
  it.each([
    claim('urgency','urgency','medium','Act urgently before access closes.'),
    claim('payment','advance_payment','medium','Pay now before the deadline.'),
    claim('credential','credential_request','high','Send your password now.'),
    claim('investment','investment_pressure','medium','Invest now before the offer closes.'),
  ])('preserves material conflict for $identity.family',(risk)=>expect(compatibility(risk).compatibility).toBe('contradicts'));
  it('does not let benign urgency erase unrelated payment risk',()=>{const set=deduplicateEvidence([claim('urgency','urgency','low','Ordinary published deadline.'),claim('payment','advance_payment','medium','Pay the processing fee now.'),claim('legit','standard_process','low','Use the official process.','independent','AFFIRMATIVE_LEGITIMACY_EVIDENCE')]);const eligibility=evaluateV2Eligibility(set);expect(eligibility.conflicts.find((entry)=>entry.riskEvidenceId.includes('payment'))?.compatibility).toBe('contradicts');expect(eligibility.likelySafe.eligible).toBe(false);});
});

describe('Phase 5.8.4D.6 preserved authority, uncertainty, and confidence boundaries',()=>{
  it('keeps duplicate/composite evidence from manufacturing independence',()=>{const first=claim('a','unrealistic_return','high','Guaranteed return.','independent');const duplicate={...claim('b','unrealistic_return','high','Guaranteed return.','independent'),identity:{...first.identity,anchor:{...first.identity.anchor}}};const set=deduplicateEvidence([first,duplicate]);expect(set.events).toHaveLength(1);expect(set.events[0]?.claims[1]?.provenance.independence).toBe('duplicates_existing');});
  it('preserves confidence penalties for undetermined independence, contradiction, and material uncertainty',()=>{const uncertain=claim('risk','advance_payment','medium','Pay a fee.','undetermined');const legitimacy=claim('legit','standard_process','low','Use the official process.','independent','AFFIRMATIVE_LEGITIMACY_EVIDENCE');const gap={id:'gap',type:'claim_verifiability' as const,materiality:'high' as const,relatedEvidenceIds:[],affectsFraudEscalation:true,affectsSafeEligibility:true,resolvable:true,reasonCode:'MATERIAL_GAP'};const set=deduplicateEvidence([uncertain,legitimacy]);const decision=selectFinalV2Decision(set,evaluateV2Eligibility(set,[gap]));expect(decision.reasonCodes).toEqual(expect.arrayContaining(['CONFIDENCE_UNDETERMINED_INDEPENDENCE','CONFIDENCE_EVIDENCE_CONTRADICTION','CONFIDENCE_HIGH_MATERIAL_UNCERTAINTY']));});
  it('does not redefine compatibility conflict as structured uncertainty',()=>{const set=deduplicateEvidence([claim('risk','advance_payment','medium','Pay a fee.'),claim('legit','standard_process','low','Use the official process.','independent','AFFIRMATIVE_LEGITIMACY_EVIDENCE')]);const eligibility=evaluateV2Eligibility(set);expect(eligibility.conflicts).not.toHaveLength(0);expect(eligibility.uncertainty).toHaveLength(0);});
});

