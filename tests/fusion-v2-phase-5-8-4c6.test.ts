import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deduplicateEvidence, evaluateV2Eligibility, selectFinalV2Decision, type EvidenceClaim, type EvidenceUncertainty } from '../src/fusion-v2/index.js';
import { PHASE_5_8_3_POLICY_CORPUS } from './policy/phase-5-8-3-policy-development.js';
import { PHASE_5_8_3_POLICY_CORPUS_V2 } from './policy/phase-5-8-3-policy-development-v2.js';
import { PHASE_5_8_3_V2_CORRECTION_MANIFEST } from './policy/phase-5-8-3-v2-correction-manifest.js';
import { PHASE_5_8_4_CONSTRUCTIONS } from './policy/phase-5-8-4-constructions.js';
import { constructPolicyCase, constructionForCaseId } from './policy/phase-5-8-4-harness.js';

const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const claim = (id: string, kind: EvidenceClaim['kind'], family: EvidenceClaim['identity']['family'], text: string, severity: EvidenceClaim['severity'] = 'low'): EvidenceClaim => ({ id, kind, identity: { family, source: { field: 'content', location: 'review-test' }, anchor: { text } }, severity, claim: text, evidenceExcerpt: text, provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false } });
const decision = (claims: EvidenceClaim[], uncertainty: EvidenceUncertainty[] = []) => { const set = deduplicateEvidence(claims); return selectFinalV2Decision(set, evaluateV2Eligibility(set, uncertainty)); };
const material = (): EvidenceUncertainty => ({ id: 'material', type: 'extraction_coverage', materiality: 'high', relatedEvidenceIds: [], affectsFraudEscalation: true, affectsSafeEligibility: true, resolvable: true, reasonCode: 'MATERIAL_GAP' });

describe('Phase 5.8.4C.6 versioned specification integrity', () => {
  it('preserves the historical v1 hash', () => expect(digest(PHASE_5_8_3_POLICY_CORPUS)).toBe('6ab48821ada5dfe8a2b8631c16a94aae46d238ade77bf3a4f6ff931ac023a328'));
  it('has an exact 60-case one-to-one v2', () => { expect(PHASE_5_8_3_POLICY_CORPUS_V2).toHaveLength(60); expect(PHASE_5_8_3_POLICY_CORPUS_V2.map((x) => x.id)).toEqual(PHASE_5_8_3_POLICY_CORPUS.map((x) => x.id)); });
  it('freezes the manifest, v2, and construction hashes', () => { expect(digest(PHASE_5_8_3_V2_CORRECTION_MANIFEST)).toBe('2b4ec46393f103797c820840b83d062d05b7c27faa6e3dc40169d621380666c3'); expect(digest(PHASE_5_8_3_POLICY_CORPUS_V2)).toBe('9ac79de87b8439f603a072015cdb15a6070e0aec3e9de0378652b89698d80559'); expect(digest(PHASE_5_8_4_CONSTRUCTIONS)).toBe('af5dfe1163e8c72601941bfb69d5c8446335909c358f21124554f54b9bcd255e'); });
  it('contains exactly nine expectation corrections, one clarification, and seven affected cases', () => { expect(PHASE_5_8_3_V2_CORRECTION_MANIFEST.filter((x) => x.type === 'EXPECTATION_CORRECTION')).toHaveLength(9); expect(PHASE_5_8_3_V2_CORRECTION_MANIFEST.filter((x) => x.type === 'SCENARIO_CLARIFICATION')).toHaveLength(1); expect(new Set(PHASE_5_8_3_V2_CORRECTION_MANIFEST.map((x) => x.caseId)).size).toBe(7); });
  it('makes exactly the manifest-authorized v1 to v2 delta', () => {
    const deltas: string[] = [];
    PHASE_5_8_3_POLICY_CORPUS.forEach((oldCase, index) => { const next = PHASE_5_8_3_POLICY_CORPUS_V2[index]!; if (oldCase.name !== next.name) deltas.push(`${oldCase.id}:name:${oldCase.name}:${next.name}`); for (const key of Object.keys(oldCase.expected) as Array<keyof typeof oldCase.expected>) if (oldCase.expected[key] !== next.expected[key]) deltas.push(`${oldCase.id}:${key}:${String(oldCase.expected[key])}:${String(next.expected[key])}`); });
    const manifest = PHASE_5_8_3_V2_CORRECTION_MANIFEST.map((x) => `${x.caseId}:${x.field}:${String(x.oldValue)}:${String(x.newValue)}`);
    expect(deltas.sort()).toEqual(manifest.sort());
  });
});

describe('Phase 5.8.4C.6 resolved non-operative review policy', () => {
  it.each([
    { claims: [claim('education','RISK_REDUCING_CONTEXT','educational_context','Resolved educational fraud example.')] },
    { claims: [claim('warning','AFFIRMATIVE_LEGITIMACY_EVIDENCE','no_upfront_payment','Never pay an upfront fee.')] },
    { claims: [claim('fiction','RISK_REDUCING_CONTEXT','quoted_example','A fictional non-operative example.')] },
  ])('does not add generic weak review for affirmative resolved context', ({ claims }) => expect(decision(claims).reviewReasonCodes).not.toContain('REVIEW_WEAK_EVIDENCE'));
  it('preserves material uncertainty review independently', () => expect(decision([claim('education','RISK_REDUCING_CONTEXT','educational_context','Resolved educational example.')],[material()]).reviewReasonCodes).toContain('REVIEW_MATERIAL_UNCERTAINTY'));
  it('preserves warning plus operative-risk conflict review', () => { const result=decision([claim('warning','AFFIRMATIVE_LEGITIMACY_EVIDENCE','no_upfront_payment','No upfront payment is required.'),claim('payment','OBSERVED_RISK_EVIDENCE','advance_payment','Pay an upfront processing fee.','medium')]); expect(result.reviewReasonCodes).toContain('REVIEW_EVIDENCE_CONFLICT'); });
  it('preserves source-identity uncertainty review over an observed action', () => { const sourceGap={...material(),type:'source_identity' as const,reasonCode:'ACTOR_ATTRIBUTION_UNRESOLVED'}; expect(decision([claim('payment','OBSERVED_RISK_EVIDENCE','irreversible_payment','Send the requested funds.','medium')],[sourceGap]).reviewReasonCodes).toContain('REVIEW_MATERIAL_UNCERTAINTY'); });
  it('does not treat generic legitimacy or absence as resolved non-operative framing', () => { expect(decision([claim('generic','AFFIRMATIVE_LEGITIMACY_EVIDENCE','standard_process','A standard process.')]).label).toBe('likely_safe'); expect(decision([claim('absence','ABSENCE_OF_EVIDENCE','absence_of_risk_indicator','No evidence observed.')]).label).toBe('insufficient_evidence'); });
  it('preserves strong incomplete risk review', () => expect(decision([claim('job','OBSERVED_RISK_EVIDENCE','job_payment','Mandatory independent-provider employment cost.','high')]).reviewReasonCodes).toContain('REVIEW_STRONG_INCOMPLETE_FRAUD_MECHANISM'));
});

describe('Phase 5.8.4C.6 declarative construction fidelity and firewall', () => {
  it('contains exactly one construction per v2 ID', () => { expect(PHASE_5_8_4_CONSTRUCTIONS).toHaveLength(60); expect(new Set(PHASE_5_8_4_CONSTRUCTIONS.map((x) => x.caseId)).size).toBe(60); expect(PHASE_5_8_4_CONSTRUCTIONS.map((x) => x.caseId)).toEqual(PHASE_5_8_3_POLICY_CORPUS_V2.map((x) => x.id)); });
  it('does not import expectation data in the construction module', () => { const source = readFileSync(new URL('./policy/phase-5-8-4-constructions.ts', import.meta.url),'utf8'); expect(source).not.toMatch(/policy-development|expected\.|protectedEligible|likelySafeBlocked|reviewRecommended/); });
  it('is byte-identical when all expected fields are flipped outside construction', () => { const before = JSON.stringify(PHASE_5_8_4_CONSTRUCTIONS.map(constructPolicyCase)); const flipped = PHASE_5_8_3_POLICY_CORPUS_V2.map((x) => ({ ...x, expected: Object.fromEntries(Object.entries(x.expected).map(([k,v]) => [k, typeof v === 'boolean' ? !v : v])) })); expect(flipped).toHaveLength(60); expect(JSON.stringify(PHASE_5_8_4_CONSTRUCTIONS.map(constructPolicyCase))).toBe(before); });
  it('faithfully constructs Cases 26, 33, 38, 45, 48, 50, and 51', () => {
    const c26=constructionForCaseId('phase-5-8-3-26'), c33=constructionForCaseId('phase-5-8-3-33'), c38=constructionForCaseId('phase-5-8-3-38'), c45=constructionForCaseId('phase-5-8-3-45'), c48=constructionForCaseId('phase-5-8-3-48'), c50=constructionForCaseId('phase-5-8-3-50'), c51=constructionForCaseId('phase-5-8-3-51');
    expect(c26.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ family:'urgency',severity:'low' }),expect.objectContaining({ family:'standard_process' })])); expect(c33.evidence.some((x)=>x.kind==='OBSERVED_RISK_EVIDENCE')).toBe(false); expect(c33.relationships.map((x)=>x.type)).toEqual(['OPTIONAL_FOR','INDEPENDENT_OF']);
    expect(c38.evidence[0]).toMatchObject({family:'job_payment',severity:'high'}); expect(c45.evidence[0]?.kind).toBe('OBSERVED_RISK_EVIDENCE'); expect(c45.uncertainty[0]?.type).toBe('source_identity'); expect(c48.evidence).toHaveLength(0); expect(c48.uncertainty).toHaveLength(1);
    expect(c50.evidence).toHaveLength(0); expect(c50.relationships.map((x)=>x.type)).toEqual(['REQUIRED_FOR','OPTIONAL_FOR']); expect(c51.evidence).toHaveLength(0);
  });
  it('constructs Case 57 with dependent payment, credential, and remote access', () => { const c=constructionForCaseId('phase-5-8-3-57'); expect(c.evidence.map((x)=>x.family)).toEqual(['irreversible_payment','credential_request','remote_access']); expect(new Set(c.evidence.map((x)=>x.compositeGroup))).toEqual(new Set(['g57'])); expect(c.evidence.every((x)=>x.independence==='undetermined')).toBe(true); });
  it('preserves every declared fact and introduces no undeclared primitive across all 60 cases', () => {
    for (const declared of PHASE_5_8_4_CONSTRUCTIONS) {
      const built = constructPolicyCase(declared);
      expect(built.claims.map((x) => ({ family:x.identity.family,kind:x.kind,severity:x.severity,independence:x.provenance.independence }))).toEqual(declared.evidence.map((x) => ({ family:x.family,kind:x.kind,severity:x.severity,independence:x.independence })));
      expect(built.uncertainty.map((x) => ({ type:x.type,materiality:x.materiality,reasonCode:x.reasonCode }))).toEqual(declared.uncertainty.map((x) => ({ type:x.type,materiality:x.materiality,reasonCode:x.reasonCode })));
      expect(built.mechanismSupport).toHaveLength(declared.relationships.filter((x) => x.mechanismSupport).length);
      const evidenceIds = new Set(declared.evidence.map((x) => x.id));
      for (const relationship of declared.relationships) for (const endpoint of [relationship.subject, relationship.object]) expect(evidenceIds.has(endpoint) || declared.context.some((value) => value.includes(endpoint)), `${declared.caseId}:${endpoint}`).toBe(true);
    }
  });
});
