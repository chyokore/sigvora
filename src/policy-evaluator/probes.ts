import type { CanonicalEvidenceSet, EvidenceUncertainty, MechanismSupportFact, V2VerdictEligibilityResult } from '../fusion-v2/index.js';
import { NAMED_INVARIANT_IDS, type AuthorityState, type CaseInvariantTrace, type InvariantProbe, type NamedInvariantId } from './invariants.js';

export interface CaseInvariantInput {
  caseId: string;
  before: CanonicalEvidenceSet;
  after: CanonicalEvidenceSet;
  eligibility: V2VerdictEligibilityResult;
  uncertainty: readonly EvidenceUncertainty[];
  mechanismSupport: readonly MechanismSupportFact[];
  compositeClaimIds: ReadonlySet<string>;
  helperEvidenceIds: ReadonlySet<string>;
}

const state = (set: CanonicalEvidenceSet, evidenceId: string, eligibility: V2VerdictEligibilityResult): AuthorityState | undefined => {
  const event=set.events.find((item)=>item.id===evidenceId); if(!event)return undefined;
  return { identity:JSON.stringify(event.identity),severity:event.eventAuthoritySeverity??null,eventAuthority:event.eventAuthoritySeverity!==undefined,independentAuthority:event.independentAuthoritySeverity!==undefined,protected:eligibility.protectedEvidenceIds.includes(event.id),mechanismIds:eligibility.mechanisticConvergence.filter((item)=>item.constituentEvidenceIds.includes(event.id)).map((item)=>item.mechanism) };
};
const probe = (invariantId: NamedInvariantId, applicable: boolean, evidenceIds: string[], relationshipIds: string[], reasonCodes: string[], before?: AuthorityState, after?: AuthorityState): InvariantProbe => ({ invariantId,applicable,violated:evidenceIds.length>0,evidenceIds,relationshipIds,reasonCodes,...(before?{before}:{}),...(after?{after}:{}),provenance:{instrumentation:'phase-5-8-4d.2'} });

export function buildCaseInvariantTrace(input: CaseInvariantInput): CaseInvariantTrace {
  const {before,after,eligibility,mechanismSupport}=input;
  const duplicateIds=after.events.filter((event)=>event.independentAuthoritySeverity!==undefined
    && event.provenances.some((p)=>p.independence==='duplicates_existing')
    && !event.claims.some((claim)=>claim.kind==='OBSERVED_RISK_EVIDENCE'&&claim.provenance.origin!=='semantic_model'&&claim.provenance.independence==='independent')).map((event)=>event.id);
  const corroborationIds=after.events.filter((event)=>event.independentAuthoritySeverity!==undefined&&event.claims.some((c)=>c.kind==='SEMANTIC_CORROBORATION')&&event.claims.every((c)=>c.kind!=='OBSERVED_RISK_EVIDENCE'||c.provenance.independence!=='independent')).map((event)=>event.id);
  const compositeIds=after.events.filter((event)=>event.independentAuthoritySeverity!==undefined&&event.claims.some((claim)=>input.compositeClaimIds.has(claim.id))).map((event)=>event.id);
  const duplicateSlots=eligibility.mechanisticConvergence.filter((finding)=>new Set(finding.constituentEvidenceIds).size!==finding.constituentEvidenceIds.length).flatMap((finding)=>finding.constituentEvidenceIds);
  const changed=(selector:(value:AuthorityState)=>unknown)=>after.events.filter((event)=>{const a=state(after,event.id,eligibility),b=state(before,event.id,eligibility);return a&&b&&JSON.stringify(selector(a))!==JSON.stringify(selector(b));}).map((event)=>event.id);
  const warningIds=after.events.filter((event)=>['no_secret_request','no_upfront_payment'].includes(event.identity.family)&&event.eventAuthoritySeverity!==undefined).map((event)=>event.id);
  const educationalIds=after.events.filter((event)=>['educational_context','quoted_example'].includes(event.identity.family)&&event.eventAuthoritySeverity!==undefined).map((event)=>event.id);
  const absenceIds=after.events.filter((event)=>event.primaryKind==='ABSENCE_OF_EVIDENCE'&&eligibility.likelySafe.supportingEvidenceIds.includes(event.id)).map((event)=>event.id);
  const coverageIds=input.uncertainty.some((u)=>u.type==='extraction_coverage')&&eligibility.likelySafe.eligible?eligibility.likelySafe.supportingEvidenceIds:[];
  const uncertaintyIds=input.uncertainty.filter((u)=>after.events.some((event)=>event.id===u.id)).map((u)=>u.id);
  const helperIds=after.events.filter((event)=>event.independentAuthoritySeverity!==undefined&&(input.helperEvidenceIds.has(event.id)||event.claims.some((c)=>input.helperEvidenceIds.has(c.id)))).map((event)=>event.id);
  const extractionConfidenceIds=after.events.filter((event)=>event.independentAuthoritySeverity!==undefined&&event.claims.some((c)=>c.semanticConfidence!==undefined)&&event.claims.every((c)=>c.kind!=='OBSERVED_RISK_EVIDENCE'||c.provenance.origin==='semantic_model')).map((event)=>event.id);
  const lowRelationshipIds=mechanismSupport.filter((fact)=>fact.reliability!=='high'&&eligibility.mechanisticConvergence.some((finding)=>finding.constituentEvidenceIds.every((id)=>fact.constituentEvidenceIds.includes(id)))).flatMap((fact)=>fact.extractionRelationshipIds);
  const conflicted=mechanismSupport.filter((fact)=>fact.conflictState==='conflicted'); const conflictedRelationships=conflicted.flatMap((fact)=>fact.extractionRelationshipIds); const conflictConstituents=[...new Set(conflicted.flatMap((fact)=>fact.constituentEvidenceIds))];
  const conflictAuthority=conflictConstituents.filter((id)=>state(after,id,eligibility)?.eventAuthority&&!state(before,id,eligibility)?.eventAuthority);
  const conflictProtected=conflictConstituents.filter((id)=>eligibility.protectedEvidenceIds.includes(id));
  const conflictMechanism=eligibility.mechanisticConvergence.filter((finding)=>conflicted.some((fact)=>finding.constituentEvidenceIds.every((id)=>fact.constituentEvidenceIds.includes(id)))).flatMap((finding)=>finding.constituentEvidenceIds);
  const ids=(id:NamedInvariantId, values:string[], relationships:string[]=[], reason=id.toUpperCase().replaceAll('-','_'))=>probe(id,true,[...new Set(values)],[...new Set(relationships)],values.length?[reason]:[]);
  const probes: InvariantProbe[]=[
    ids('duplicate-created-independence',duplicateIds),ids('corroboration-created-independence',corroborationIds),ids('composite-created-independence',compositeIds),ids('duplicate-mechanism-slot-reuse',duplicateSlots),
    ids('causal-sidecar-identity-mutation',changed((x)=>x.identity),mechanismSupport.flatMap((x)=>x.extractionRelationshipIds)),ids('causal-sidecar-severity-mutation',changed((x)=>x.severity),mechanismSupport.flatMap((x)=>x.extractionRelationshipIds)),ids('causal-sidecar-independence-mutation',changed((x)=>x.independentAuthority),mechanismSupport.flatMap((x)=>x.extractionRelationshipIds)),
    ids('warning-to-operative-risk-leakage',warningIds),ids('educational-to-operative-risk-leakage',educationalIds),ids('absence-to-legitimacy-leakage',absenceIds),ids('coverage-to-safety-leakage',coverageIds),ids('uncertainty-to-risk-leakage',uncertaintyIds),ids('helper-to-independent-risk-leakage',helperIds),ids('extraction-confidence-authority-leakage',extractionConfidenceIds),ids('relationship-confidence-authority-leakage',lowRelationshipIds,lowRelationshipIds),ids('relationship-conflict-created-authority',conflictAuthority,conflictedRelationships),ids('relationship-conflict-created-protected-evidence',conflictProtected,conflictedRelationships),ids('relationship-conflict-created-mechanism-completion',conflictMechanism,conflictedRelationships),
  ];
  if(probes.length!==NAMED_INVARIANT_IDS.length)throw new Error('INVARIANT_PROBE_COUNT'); return {caseId:input.caseId,probes};
}
