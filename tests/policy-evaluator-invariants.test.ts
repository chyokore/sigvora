import { describe, expect, it } from 'vitest';
import { NAMED_INVARIANT_IDS, assertCompleteInvariantTrace, evaluateNamedInvariants, type CaseInvariantTrace, type NamedInvariantId } from '../src/policy-evaluator/invariants.js';

const probe = (invariantId: NamedInvariantId, violated = false) => ({ invariantId, applicable: true, violated, evidenceIds: violated ? [`${invariantId}:evidence`] : [], relationshipIds: violated ? [`${invariantId}:relationship`] : [], reasonCodes: violated ? [`${invariantId.toUpperCase()}_VIOLATION`] : [], provenance: { synthetic: true } });
const complete = (caseId: string, violation?: NamedInvariantId): CaseInvariantTrace => ({ caseId, probes: NAMED_INVARIANT_IDS.map((id) => probe(id,id === violation)) });

describe('Phase 5.8.4D.2 named invariant instrumentation', () => {
  it('defines exactly 18 stable invariant IDs', () => expect(NAMED_INVARIANT_IDS).toHaveLength(18));

  it.each(NAMED_INVARIANT_IDS)('%s reports an explicit clean zero', (id) => {
    const result = evaluateNamedInvariants([complete('clean')])[id];
    expect(result).toMatchObject({ invariantId:id,applicableCaseCount:1,violationCount:0,affectedCaseIds:[] });
  });

  it.each(NAMED_INVARIANT_IDS)('%s reports exactly its deliberate violation', (id) => {
    const result = evaluateNamedInvariants([complete(`bad:${id}`,id)]);
    expect(result[id]).toMatchObject({ violationCount:1,affectedCaseIds:[`bad:${id}`],affectedEvidenceIds:[`${id}:evidence`],relevantRelationshipIds:[`${id}:relationship`] });
    for (const unrelated of NAMED_INVARIANT_IDS.filter((value) => value !== id)) expect(result[unrelated].violationCount).toBe(0);
  });

  it.each(NAMED_INVARIANT_IDS)('%s does not fire from an unrelated malformed probe', (id) => {
    const other = NAMED_INVARIANT_IDS.find((value) => value !== id)!;
    expect(evaluateNamedInvariants([complete('unrelated',other)])[id].violationCount).toBe(0);
  });

  it('rejects incomplete case traces', () => expect(() => assertCompleteInvariantTrace({ caseId:'partial',probes:[probe(NAMED_INVARIANT_IDS[0])] })).toThrow('INCOMPLETE_INVARIANT_TRACE'));
  it('accepts a complete case trace', () => expect(() => assertCompleteInvariantTrace(complete('complete'))).not.toThrow());
});
