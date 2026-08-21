import type { EvidenceClaim, EvidenceUncertainty, MechanismSupportFact } from '../../src/fusion-v2/index.js';
import { PHASE_5_8_4_CONSTRUCTIONS, type DeclarativeEvidence, type PolicyCaseConstruction } from './phase-5-8-4-constructions.js';
import { PHASE_5_8_4D5_CONSTRUCTION_CORRECTIONS } from './phase-5-8-4d5-construction-manifest.js';

export interface V3DeclarativeEvidence extends DeclarativeEvidence { anchorOccurrence?: number }
export interface V3PolicyCaseConstruction extends Omit<PolicyCaseConstruction, 'evidence'> { evidence: V3DeclarativeEvidence[] }
export interface V3PolicyConstruction { claims: EvidenceClaim[]; uncertainty: EvidenceUncertainty[]; mechanismSupport: MechanismSupportFact[] }

const clone = (source: PolicyCaseConstruction): V3PolicyCaseConstruction => ({
  caseId: source.caseId,
  evidence: source.evidence.map((entry) => ({ ...entry })),
  relationships: source.relationships.map((entry) => ({ ...entry })),
  uncertainty: source.uncertainty.map((entry) => ({ ...entry, relatedEvidenceRefs: [...entry.relatedEvidenceRefs] })),
  context: [...source.context],
});

function applyAuthorizedCorrection(source: PolicyCaseConstruction): V3PolicyCaseConstruction {
  const result = clone(source);
  if (!PHASE_5_8_4D5_CONSTRUCTION_CORRECTIONS.some((entry) => entry.caseId === source.caseId)) return result;
  if (source.caseId === 'phase-5-8-3-09') {
    result.evidence = result.evidence.map((entry) => entry.id === 'return-a'
      ? { ...entry, anchorOccurrence: 0 }
      : entry.id === 'return-b'
        ? { ...entry, anchorOccurrence: 0, independence: 'duplicates_existing' }
        : entry);
  } else if (source.caseId === 'phase-5-8-3-20') {
    result.uncertainty.push({ type:'claim_verifiability', reasonCode:'CAUSAL_SUPPORT_MISSING', relatedEvidenceRefs:['return','payment'], materiality:'high', affectsFraudEscalation:true, affectsSafeEligibility:true, resolvable:true });
  } else if (source.caseId === 'phase-5-8-3-21') {
    result.uncertainty.push({ type:'claim_verifiability', reasonCode:'CAUSAL_SUPPORT_CONFLICTED', relatedEvidenceRefs:['return','payment'], materiality:'high', affectsFraudEscalation:true, affectsSafeEligibility:true, resolvable:true });
  } else if (source.caseId === 'phase-5-8-3-32') {
    result.evidence = result.evidence.map((entry) => entry.id === 'job' ? { ...entry, text:'You must buy equipment from our recruiter-controlled vendor before employment onboarding begins.' } : entry);
  }
  return result;
}

export const PHASE_5_8_4_CONSTRUCTIONS_V3: readonly V3PolicyCaseConstruction[] = Object.freeze(PHASE_5_8_4_CONSTRUCTIONS.map(applyAuthorizedCorrection));

export function constructPolicyCaseV3(construction: V3PolicyCaseConstruction): V3PolicyConstruction {
  const byGroup = new Map<string, string[]>();
  for (const evidence of construction.evidence) if (evidence.compositeGroup) byGroup.set(evidence.compositeGroup, [...(byGroup.get(evidence.compositeGroup) ?? []), evidence.id]);
  const claims: EvidenceClaim[] = construction.evidence.map((evidence, index) => ({
    id: `${construction.caseId}:${evidence.id}`, kind:evidence.kind,
    identity:{ family:evidence.family, ...(evidence.action?{action:evidence.action}:{}), ...(evidence.target?{target:evidence.target}:{}), source:{field:'content',location:construction.caseId}, anchor:{text:evidence.text,start:(evidence.anchorOccurrence??index)*100,end:(evidence.anchorOccurrence??index)*100+evidence.text.length,occurrence:evidence.anchorOccurrence??index} },
    severity:evidence.severity, claim:evidence.text, evidenceExcerpt:evidence.text,
    provenance:{ origin:'deterministic_rule', explicitness:'explicit', independence:evidence.independence, relatedEvidenceIds:evidence.compositeGroup?(byGroup.get(evidence.compositeGroup)??[]).filter((id)=>id!==evidence.id).map((id)=>`${construction.caseId}:${id}`):[], sourceField:'content', reliability:'high', protected:false },
  }));
  const claimId=(ref:string):string=>`${construction.caseId}:${ref}`;
  const uncertainty: EvidenceUncertainty[] = construction.uncertainty.map((entry,index)=>({ ...entry,id:`${construction.caseId}:uncertainty:${index}`,relatedEvidenceIds:entry.relatedEvidenceRefs.map(claimId) }));
  const mechanismSupport: MechanismSupportFact[] = construction.relationships.filter((entry)=>entry.mechanismSupport).map((entry,index)=>({ relationshipType:entry.type,constituentEvidenceIds:[claimId(entry.subject),claimId(entry.object)].map((id)=>`event:${id}`),sourceSpan:{field:'content',start:index*100,end:index*100+80},sourceOccurrence:index,explicitness:'explicit',framingOperative:true,conflictState:entry.conflictState,origin:'deterministic_rule',reliability:'high',extractionRelationshipIds:[`${construction.caseId}:relationship:${index}`] }));
  return { claims, uncertainty, mechanismSupport };
}

export function constructionV3ForCaseId(caseId: string): V3PolicyCaseConstruction {
  const found=PHASE_5_8_4_CONSTRUCTIONS_V3.find((entry)=>entry.caseId===caseId);
  if(!found)throw new Error(`Missing v3 construction for ${caseId}`);
  return found;
}

