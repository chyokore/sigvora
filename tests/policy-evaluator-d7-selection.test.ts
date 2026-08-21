import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHASE_5_8_3_POLICY_CORPUS_V3 } from './policy/phase-5-8-3-policy-development-v3.js';
import { PHASE_5_8_4_CONSTRUCTIONS_V3 } from './policy/phase-5-8-4-constructions-v3.js';
import { PHASE_5_8_4D5_EXPECTATION_CORRECTIONS } from './policy/phase-5-8-4d5-expectation-manifest.js';

const digest=(value:unknown):string=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('Phase 5.8.4D.7 mechanical evaluator selection',()=>{
  it('selects only the frozen v3 corpus, construction, and D.5 expectation manifest hashes',()=>{
    expect(digest(PHASE_5_8_3_POLICY_CORPUS_V3)).toBe('140dcfd0d9da8a99c5219124ce1385199b293977650b2901b66ac4a63f1cf60d');
    expect(digest(PHASE_5_8_4_CONSTRUCTIONS_V3)).toBe('e0a9e4a7bba67227f2d5c325b565325e51b8501ef9bfe516e7cb5ae235d93493');
    expect(digest(PHASE_5_8_4D5_EXPECTATION_CORRECTIONS)).toBe('1760b12003d1e5d6e83a6f1dae8fef95801d35dbed1468e6ef7291f29e4effb2');
  });
  it('retains all durable evaluator gates and changes metadata to D.7 v3',()=>{
    const source=readFileSync(new URL('../scripts/evaluate-policy-phase-5-8-4d7.ts',import.meta.url),'utf8');
    for(const required of ['acquireRunLock','persistArtifactAtomically','persistFailedMarker','assertCompleteInvariantTrace','evaluateNamedInvariants','freezeDecision','validateArtifact','executePolicyCaseV3','prePostSourceHashesMatch','5.8.4D.7-v3'])expect(source).toContain(required);
    expect(source).not.toContain('executePolicyCase(index)');
  });
});

