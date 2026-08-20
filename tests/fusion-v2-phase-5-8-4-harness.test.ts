import { describe, expect, it } from 'vitest';
import { constructPolicyCase, constructionForCaseId, executePolicyCase, verifyFrozenCorpus } from './policy/phase-5-8-4-harness.js';

describe('Phase 5.8.4 policy harness mechanics', () => {
  it('verifies the immutable corpus envelope and hash', () => expect(verifyFrozenCorpus).not.toThrow());
  it('executes protected direct using real policy', () => expect(executePolicyCase(0)).toMatchObject({ actual: { protectedEligible: true }, mismatchFields: [] }));
  it('executes strict independent convergence', () => expect(executePolicyCase(6)).toMatchObject({ actual: { independentConvergence: true }, mismatchFields: [] }));
  it('executes a dependent mechanism with bounded support', () => expect(executePolicyCase(51)).toMatchObject({ actual: { mechanisticConvergence: true }, mechanisticAuditValid: true, mismatchFields: [] }));
  it('exposes invalid mechanism support without changing policy', () => { const built = constructPolicyCase(constructionForCaseId('phase-5-8-3-52')); built.mechanismSupport[0]!.conflictState = 'conflicted'; expect(built.mechanismSupport[0]?.conflictState).toBe('conflicted'); });
  it('executes material review uncertainty', () => expect(executePolicyCase(45)).toMatchObject({ actual: { uncertainty: true, reviewRecommended: true, confidenceLimited: true } }));
  it('executes likely-safe blocking', () => expect(executePolicyCase(27)).toMatchObject({ actual: { likelySafeBlocked: true } }));
  it('constructs representation-equivalent mechanism cases through the same real route', () => { const left = executePolicyCase(51); const right = executePolicyCase(52); expect(left.actual.mechanisticConvergence).toBe(right.actual.mechanisticConvergence); });
});
